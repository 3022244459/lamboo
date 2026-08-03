"use strict";

function boundedPositiveInteger(value, fallback, maximum = 1024) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.max(1, Math.min(maximum, Math.floor(parsed)));
}

function createExecutionGovernor(options = {}) {
  const globalLimit = boundedPositiveInteger(options.globalLimit, 4, 128);
  const defaultAccountLimit = Math.min(
    globalLimit,
    boundedPositiveInteger(options.defaultAccountLimit, Math.min(2, globalLimit), 128),
  );
  const maxQueueSize = boundedPositiveInteger(options.maxQueueSize, 1000, 10000);
  const activeLeases = new Map();
  const activeByAccount = new Map();
  const queue = [];
  let sequence = 0;

  const accountKey = (value = "") => String(value || "__default_account__").trim() || "__default_account__";
  const accountLimitFor = (request = {}) => Math.min(
    globalLimit,
    boundedPositiveInteger(request.accountLimit, defaultAccountLimit, 128),
  );
  const canAcquire = (request = {}) => (
    activeLeases.size < globalLimit
    && (activeByAccount.get(accountKey(request.accountId)) || 0) < accountLimitFor(request)
  );

  function snapshot() {
    return {
      version: "execution-governor.v1",
      globalLimit,
      defaultAccountLimit,
      activeCount: activeLeases.size,
      queuedCount: queue.length,
      activeByAccount: Object.fromEntries([...activeByAccount.entries()].sort(([left], [right]) => left.localeCompare(right))),
      active: [...activeLeases.values()].map((lease) => ({
        id: lease.id,
        accountId: lease.accountId,
        missionId: lease.missionId,
        workPackageId: lease.workPackageId,
        acquiredAt: lease.acquiredAt,
        waitMs: lease.waitMs,
      })),
      queued: queue.map((entry) => ({
        id: entry.id,
        accountId: entry.request.accountId,
        missionId: entry.request.missionId,
        workPackageId: entry.request.workPackageId,
        queuedAt: entry.queuedAt,
      })),
    };
  }

  function removeQueued(entry) {
    const index = queue.indexOf(entry);
    if (index >= 0) queue.splice(index, 1);
  }

  function drain() {
    for (let index = 0; index < queue.length;) {
      const entry = queue[index];
      if (!canAcquire(entry.request)) {
        index += 1;
        continue;
      }
      queue.splice(index, 1);
      if (entry.timer) clearTimeout(entry.timer);
      grant(entry);
    }
  }

  function grant(entry) {
    const acquiredAtMs = Date.now();
    const normalizedAccountId = accountKey(entry.request.accountId);
    let released = false;
    const record = {
      id: entry.id,
      accountId: normalizedAccountId,
      missionId: String(entry.request.missionId || ""),
      workPackageId: String(entry.request.workPackageId || ""),
      queuedAt: entry.queuedAt,
      acquiredAt: new Date(acquiredAtMs).toISOString(),
      waitMs: Math.max(0, acquiredAtMs - entry.queuedAtMs),
    };
    activeLeases.set(record.id, record);
    activeByAccount.set(normalizedAccountId, (activeByAccount.get(normalizedAccountId) || 0) + 1);
    entry.resolve({
      ...record,
      release() {
        if (released) return false;
        released = true;
        activeLeases.delete(record.id);
        const remaining = Math.max(0, (activeByAccount.get(normalizedAccountId) || 1) - 1);
        if (remaining) activeByAccount.set(normalizedAccountId, remaining);
        else activeByAccount.delete(normalizedAccountId);
        queueMicrotask(drain);
        return true;
      },
    });
  }

  function acquire(request = {}) {
    if (queue.length >= maxQueueSize) {
      return Promise.reject(Object.assign(new Error("Global execution queue is full."), {
        code: "EXECUTION_GOVERNOR_QUEUE_FULL",
        statusCode: 429,
        details: snapshot(),
      }));
    }
    return new Promise((resolve, reject) => {
      const queuedAtMs = Date.now();
      const entry = {
        id: `execution_slot_${(++sequence).toString(36)}`,
        request: {
          ...request,
          accountId: accountKey(request.accountId),
          missionId: String(request.missionId || ""),
          workPackageId: String(request.workPackageId || ""),
        },
        queuedAtMs,
        queuedAt: new Date(queuedAtMs).toISOString(),
        resolve,
        reject,
        timer: null,
      };
      const timeoutMs = Number(request.timeoutMs || 0);
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          removeQueued(entry);
          reject(Object.assign(new Error("Timed out waiting for a global execution slot."), {
            code: "EXECUTION_GOVERNOR_WAIT_TIMEOUT",
            statusCode: 429,
            details: snapshot(),
          }));
        }, Math.min(timeoutMs, 30 * 60 * 1000));
        entry.timer.unref?.();
      }
      if (request.signal?.aborted) {
        if (entry.timer) clearTimeout(entry.timer);
        reject(Object.assign(new Error("Execution slot request was aborted."), { code: "EXECUTION_GOVERNOR_ABORTED" }));
        return;
      }
      if (request.signal?.addEventListener) {
        request.signal.addEventListener("abort", () => {
          if (!queue.includes(entry)) return;
          removeQueued(entry);
          if (entry.timer) clearTimeout(entry.timer);
          reject(Object.assign(new Error("Execution slot request was aborted."), { code: "EXECUTION_GOVERNOR_ABORTED" }));
        }, { once: true });
      }
      if (canAcquire(entry.request)) grant(entry);
      else queue.push(entry);
    });
  }

  return { acquire, snapshot };
}

module.exports = {
  boundedPositiveInteger,
  createExecutionGovernor,
};
