const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const OUTBOX_VERSION = 1;

function text(value = "") {
  return value === undefined || value === null ? "" : String(value).trim();
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value || {}));
}

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true });
}

function fsyncDirectory(directory) {
  let descriptor = null;
  try {
    descriptor = fs.openSync(directory, "r");
    fs.fsyncSync(descriptor);
  } catch {
    // Directory fsync is unavailable on some Windows filesystems.
  } finally {
    if (descriptor !== null) fs.closeSync(descriptor);
  }
}

function writeJsonAtomicSync(filePath, value) {
  const directory = path.dirname(filePath);
  ensureDirectory(directory);
  const temporaryPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`,
  );
  let descriptor = null;
  try {
    descriptor = fs.openSync(temporaryPath, "wx", 0o600);
    fs.writeFileSync(descriptor, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = null;
    fs.renameSync(temporaryPath, filePath);
    fsyncDirectory(directory);
  } catch (error) {
    if (descriptor !== null) fs.closeSync(descriptor);
    try {
      fs.unlinkSync(temporaryPath);
    } catch {
      // Best-effort temporary-file cleanup.
    }
    throw error;
  }
  return filePath;
}

function writeJsonExclusiveSync(filePath, value) {
  const directory = path.dirname(filePath);
  ensureDirectory(directory);
  const stagedPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.staged`,
  );
  writeJsonAtomicSync(stagedPath, value);
  try {
    fs.linkSync(stagedPath, filePath);
    fsyncDirectory(directory);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  } finally {
    try {
      fs.unlinkSync(stagedPath);
    } catch {
      // Best-effort staged-file cleanup.
    }
  }
}

function operationKey(accountId, sourceInstanceId) {
  return stableHash(`${text(accountId)}\u0000${text(sourceInstanceId)}`).slice(0, 32);
}

function normalizeIntent(value = {}, filePath = "") {
  const accountId = text(value.accountId);
  const sourceInstanceId = text(value.sourceInstanceId);
  const operationId = text(value.operationId);
  if (!accountId || !sourceInstanceId || !operationId || !value.data || typeof value.data !== "object") {
    return null;
  }
  const expectedRevision = value.expectedRevision === null || value.expectedRevision === undefined
    ? null
    : Math.max(0, number(value.expectedRevision));
  return {
    version: OUTBOX_VERSION,
    key: text(value.key) || operationKey(accountId, sourceInstanceId),
    operationId,
    accountId,
    sourceInstanceId,
    expectedRevision,
    contentHash: text(value.contentHash),
    reason: text(value.reason),
    status: ["pending", "retry", "conflict"].includes(text(value.status)) ? text(value.status) : "pending",
    attempts: Math.max(0, number(value.attempts)),
    lastErrorCode: text(value.lastErrorCode),
    lastErrorMessage: text(value.lastErrorMessage).slice(0, 500),
    createdAt: text(value.createdAt) || new Date().toISOString(),
    updatedAt: text(value.updatedAt) || new Date().toISOString(),
    data: cloneJson(value.data),
    filePath,
  };
}

function createWorkflowWorkspaceOutbox({
  directory,
  clock = () => new Date(),
  logger = console,
  claimTtlMs = 30000,
} = {}) {
  const root = path.resolve(directory || path.join(process.cwd(), "data", "workflow-postgres-outbox"));
  const boundedClaimTtlMs = Math.max(5000, number(claimTtlMs, 30000));

  function filePathForKey(key) {
    return path.join(root, `${key}.json`);
  }

  function readFile(filePath) {
    try {
      const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
      return normalizeIntent(JSON.parse(raw), filePath);
    } catch (error) {
      logger.warn?.("Workflow outbox entry could not be read", { filePath, code: error.code || "OUTBOX_READ_FAILED" });
      return null;
    }
  }

  function readByKey(key) {
    const filePath = filePathForKey(key);
    return fs.existsSync(filePath) ? readFile(filePath) : null;
  }

  function currentForIntent(intent = {}) {
    const intentPath = text(intent.filePath);
    if (intentPath && fs.existsSync(intentPath)) {
      const current = readFile(intentPath);
      if (current?.operationId === text(intent.operationId)) return current;
    }
    const current = readByKey(text(intent.key));
    return current?.operationId === text(intent.operationId) ? current : null;
  }

  function claimPathFor(intent, claimerId) {
    const claimer = text(claimerId, "dispatcher").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
    return path.join(root, `${intent.key}.${claimer}.${clock().getTime()}.${crypto.randomUUID()}.claim`);
  }

  function reclaimStaleClaims() {
    ensureDirectory(root);
    const cutoff = clock().getTime() - boundedClaimTtlMs;
    for (const name of fs.readdirSync(root).filter((entry) => entry.endsWith(".claim"))) {
      const claimPath = path.join(root, name);
      let stats;
      try {
        stats = fs.statSync(claimPath);
      } catch {
        continue;
      }
      if (stats.mtimeMs > cutoff) continue;
      const intent = readFile(claimPath);
      if (!intent) continue;
      const canonicalPath = filePathForKey(intent.key);
      try {
        if (fs.existsSync(canonicalPath)) {
          fs.unlinkSync(claimPath);
        } else {
          fs.renameSync(claimPath, canonicalPath);
        }
        fsyncDirectory(root);
      } catch {
        // Another process may be reclaiming or replacing the same intent.
      }
    }
  }

  function claim(intent, claimerId) {
    const current = readByKey(text(intent?.key));
    if (!current || current.operationId !== text(intent?.operationId)) return null;
    const claimPath = claimPathFor(current, claimerId);
    try {
      fs.renameSync(current.filePath, claimPath);
      fsyncDirectory(root);
    } catch (error) {
      if (["ENOENT", "EEXIST", "EPERM"].includes(error.code)) return null;
      throw error;
    }
    return readFile(claimPath);
  }

  function put(input = {}) {
    const accountId = text(input.accountId);
    const sourceInstanceId = text(input.sourceInstanceId);
    if (!accountId || !sourceInstanceId) {
      const error = new Error("Workflow outbox requires accountId and sourceInstanceId.");
      error.code = "WORKFLOW_OUTBOX_IDENTITY_REQUIRED";
      throw error;
    }
    const key = operationKey(accountId, sourceInstanceId);
    const previous = readByKey(key);
    const timestamp = clock().toISOString();
    const intent = normalizeIntent({
      version: OUTBOX_VERSION,
      key,
      operationId: text(input.operationId) || crypto.randomUUID(),
      accountId,
      sourceInstanceId,
      expectedRevision: input.expectedRevision,
      contentHash: text(input.contentHash),
      reason: text(input.reason),
      status: "pending",
      attempts: 0,
      createdAt: previous?.createdAt || timestamp,
      updatedAt: timestamp,
      data: cloneJson(input.data),
    }, filePathForKey(key));
    writeJsonAtomicSync(intent.filePath, { ...intent, filePath: undefined });
    return intent;
  }

  function update(intent, patch = {}) {
    const current = currentForIntent(intent);
    if (!current) return null;
    const next = normalizeIntent({
      ...current,
      ...patch,
      key: current.key,
      operationId: current.operationId,
      accountId: current.accountId,
      sourceInstanceId: current.sourceInstanceId,
      data: patch.data && typeof patch.data === "object" ? patch.data : current.data,
      updatedAt: clock().toISOString(),
    }, current.filePath);
    writeJsonAtomicSync(current.filePath, { ...next, filePath: undefined });
    return next;
  }

  function release(intent, patch = {}) {
    const current = currentForIntent(intent);
    if (!current) return null;
    if (!current.filePath.endsWith(".claim")) return update(current, patch);
    const canonicalPath = filePathForKey(current.key);
    const next = normalizeIntent({
      ...current,
      ...patch,
      key: current.key,
      operationId: current.operationId,
      accountId: current.accountId,
      sourceInstanceId: current.sourceInstanceId,
      data: patch.data && typeof patch.data === "object" ? patch.data : current.data,
      updatedAt: clock().toISOString(),
    }, canonicalPath);
    const existing = readByKey(current.key);
    if (existing && existing.operationId !== current.operationId) {
      try {
        fs.unlinkSync(current.filePath);
        fsyncDirectory(root);
      } catch {
        // The claim may already have been reclaimed.
      }
      return existing;
    }
    const serialized = { ...next, filePath: undefined };
    const written = existing
      ? (writeJsonAtomicSync(canonicalPath, serialized), true)
      : writeJsonExclusiveSync(canonicalPath, serialized);
    try {
      fs.unlinkSync(current.filePath);
      fsyncDirectory(root);
    } catch {
      // The claim may already have been reclaimed.
    }
    return written ? next : readByKey(current.key);
  }

  function markFailure(intent, error = {}, options = {}) {
    return update(intent, {
      status: options.conflict === true ? "conflict" : "retry",
      attempts: Math.max(0, number(intent?.attempts)) + 1,
      lastErrorCode: text(error.code || options.code || "WORKFLOW_OUTBOX_COMMIT_FAILED"),
      lastErrorMessage: text(error.message || error).slice(0, 500),
    });
  }

  function rebase(intent, expectedRevision) {
    return update(intent, {
      expectedRevision: Math.max(0, number(expectedRevision)),
      status: "pending",
      lastErrorCode: "",
      lastErrorMessage: "",
    });
  }

  function acknowledge(intent) {
    const current = currentForIntent(intent);
    if (!current) return false;
    fs.unlinkSync(current.filePath);
    fsyncDirectory(root);
    return true;
  }

  function list() {
    ensureDirectory(root);
    reclaimStaleClaims();
    for (const name of fs.readdirSync(root)) {
      if (name.endsWith(".tmp")) {
        let stats;
        try {
          stats = fs.statSync(path.join(root, name));
        } catch {
          continue;
        }
        if (stats.mtimeMs > clock().getTime() - boundedClaimTtlMs) continue;
        try {
          fs.unlinkSync(path.join(root, name));
        } catch {
          // A live writer may still own the temporary file.
        }
      }
    }
    return fs.readdirSync(root)
      .filter((name) => name.endsWith(".json"))
      .map((name) => readFile(path.join(root, name)))
      .filter(Boolean)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  function health() {
    const entries = list();
    const inFlightCount = fs.readdirSync(root).filter((name) => name.endsWith(".claim")).length;
    const nowMs = clock().getTime();
    const oldestMs = entries.reduce((value, entry) => {
      const createdMs = Date.parse(entry.createdAt);
      return Number.isFinite(createdMs) ? Math.min(value, createdMs) : value;
    }, nowMs);
    return {
      ok: entries.every((entry) => entry.status !== "conflict"),
      pendingCount: entries.length,
      retryCount: entries.filter((entry) => entry.status === "retry").length,
      conflictCount: entries.filter((entry) => entry.status === "conflict").length,
      inFlightCount,
      oldestAgeMs: entries.length ? Math.max(0, nowMs - oldestMs) : 0,
    };
  }

  ensureDirectory(root);
  return {
    directory: root,
    put,
    update,
    claim,
    release,
    rebase,
    markFailure,
    acknowledge,
    readByKey,
    list,
    health,
  };
}

function createWorkflowWorkspaceOutboxDispatcher({
  outbox,
  mirror,
  logger = console,
  retryDelayMs = 1000,
  onRevision = () => {},
  dispatcherId = `dispatcher_${process.pid}_${crypto.randomUUID().slice(0, 8)}`,
} = {}) {
  if (!outbox || !mirror) throw new Error("Workflow outbox dispatcher requires outbox and mirror.");
  const queuedKeys = new Set();
  let flushing = false;
  let flushPromise = null;
  let retryTimer = null;
  let closed = false;

  async function publishCommitted(intent, result) {
    if (!result.workspace?.changed) return;
    try {
      await mirror.publishWorkspaceUpdate({
        accountId: intent.accountId,
        revision: String(result.workspace.revision),
        reason: intent.reason,
        sourceInstanceId: intent.sourceInstanceId,
      });
    } catch (error) {
      logger.warn?.("Workflow outbox commit notification failed", error);
    }
  }

  async function commit(inputIntent, options = {}) {
    let intent = options.claimed === true ? inputIntent : outbox.claim(inputIntent, dispatcherId);
    if (!intent || intent.operationId !== inputIntent.operationId) return { status: "claimed_or_superseded" };
    const loaded = await mirror.loadAccountWorkspace({ accountId: intent.accountId });
    const current = loaded.workspace || null;
    if (current && intent.contentHash && current.contentHash === intent.contentHash) {
      onRevision(intent.accountId, current.revision);
      outbox.acknowledge(intent);
      return { status: "already_committed", workspace: current };
    }

    const actualRevision = current ? Math.max(0, number(current.revision)) : 0;
    const expectedRevision = intent.expectedRevision === null ? 0 : Math.max(0, number(intent.expectedRevision));
    if (actualRevision !== expectedRevision) {
      if (current && current.sourceInstanceId === intent.sourceInstanceId) {
        intent = outbox.rebase(intent, actualRevision);
        if (!intent) return { status: "superseded" };
      } else {
        const error = new Error("Workflow outbox encountered an external workspace revision conflict.");
        error.code = "WORKFLOW_OUTBOX_EXTERNAL_REVISION_CONFLICT";
        error.expectedRevision = expectedRevision;
        error.actualRevision = actualRevision;
        const failed = outbox.markFailure(intent, error, { conflict: true });
        if (failed) outbox.release(failed);
        return { status: "conflict", error };
      }
    }

    try {
      const result = await mirror.saveAccountWorkspace({
        accountId: intent.accountId,
        data: intent.data,
        reason: intent.reason,
        sourceInstanceId: intent.sourceInstanceId,
        expectedRevision: intent.expectedRevision === null ? 0 : intent.expectedRevision,
      });
      onRevision(intent.accountId, result.workspace.revision);
      await publishCommitted(intent, result);
      outbox.acknowledge(intent);
      return { status: result.workspace.changed ? "committed" : "unchanged", workspace: result.workspace };
    } catch (error) {
      if (error.code === "WORKFLOW_WORKSPACE_REVISION_CONFLICT" && options.allowReconcile !== false) {
        const latest = await mirror.loadAccountWorkspace({ accountId: intent.accountId });
        if (latest.workspace?.contentHash === intent.contentHash) {
          onRevision(intent.accountId, latest.workspace.revision);
          outbox.acknowledge(intent);
          return { status: "already_committed", workspace: latest.workspace };
        }
        if (latest.workspace?.sourceInstanceId === intent.sourceInstanceId) {
          const rebased = outbox.rebase(intent, latest.workspace.revision);
          if (!rebased) return { status: "superseded" };
          return commit(rebased, { allowReconcile: false, claimed: true });
        }
        const failed = outbox.markFailure(intent, error, { conflict: true });
        if (failed) outbox.release(failed);
        return { status: "conflict", error };
      }
      const failed = outbox.markFailure(intent, error);
      if (failed) outbox.release(failed);
      throw error;
    }
  }

  function scheduleRetry(keys = []) {
    if (closed) return;
    for (const key of keys) queuedKeys.add(key);
    if (retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      flush().catch((error) => logger.warn?.("Workflow outbox retry failed", error));
    }, Math.max(100, number(retryDelayMs, 1000)));
    retryTimer.unref?.();
  }

  async function flush() {
    if (flushing) return flushPromise;
    flushing = true;
    flushPromise = (async () => {
      const retryKeys = [];
      while (queuedKeys.size) {
        const key = queuedKeys.values().next().value;
        queuedKeys.delete(key);
        const intent = outbox.readByKey(key);
        if (!intent || intent.status === "conflict") continue;
        try {
          await commit(intent);
        } catch (error) {
          logger.warn?.("Workflow outbox commit failed", error);
          retryKeys.push(key);
        }
      }
      if (retryKeys.length) scheduleRetry(retryKeys);
    })().finally(() => {
      flushing = false;
      flushPromise = null;
      if (queuedKeys.size && !retryTimer) queueMicrotask(() => flush().catch((error) => logger.warn?.("Workflow outbox flush failed", error)));
    });
    return flushPromise;
  }

  function enqueue(intent) {
    if (closed || !intent?.key) return;
    queuedKeys.add(intent.key);
    queueMicrotask(() => flush().catch((error) => logger.warn?.("Workflow outbox flush failed", error)));
  }

  async function replay() {
    const results = [];
    for (const intent of outbox.list()) {
      if (intent.status === "conflict") {
        results.push({ key: intent.key, status: "conflict" });
        continue;
      }
      results.push({ key: intent.key, ...(await commit(intent)) });
    }
    return {
      total: results.length,
      committed: results.filter((item) => ["committed", "unchanged", "already_committed"].includes(item.status)).length,
      conflicts: results.filter((item) => item.status === "conflict").length,
      results,
    };
  }

  async function drain({ timeoutMs = 8000 } = {}) {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
      for (const intent of outbox.list()) {
        if (intent.status !== "conflict") queuedKeys.add(intent.key);
      }
    }
    let timeoutId = null;
    const timeout = new Promise((resolve) => {
      timeoutId = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
      timeoutId.unref?.();
    });
    const result = await Promise.race([flush().then(() => ({ timedOut: false })), timeout]);
    if (timeoutId) clearTimeout(timeoutId);
    return result;
  }

  async function close(options = {}) {
    const result = await drain(options);
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    return result;
  }

  return { enqueue, flush, replay, drain, close, commit };
}

module.exports = {
  OUTBOX_VERSION,
  createWorkflowWorkspaceOutbox,
  createWorkflowWorkspaceOutboxDispatcher,
  writeJsonAtomicSync,
};
