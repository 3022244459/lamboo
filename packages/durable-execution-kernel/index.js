const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const TOOL_INVOCATION_PROTOCOL = "lamboo.tool-invocation.v1";
const MISSION_WORKSPACE_PROTOCOL = "lamboo.mission-workspace.v1";
const EXECUTION_CHECKPOINT_PROTOCOL = "lamboo.execution-checkpoint.v1";
const EXTERNAL_RECEIPT_PROTOCOL = "lamboo.external-operation-receipt.v1";
const RUNTIME_DIRECTORY = ".lamboo-runtime";
const SECRET_FIELD_PATTERN = /(api.?key|access.?token|refresh.?token|auth.?token|bearer.?token|session.?token|secret|password|private.?key|client.?secret|authorization|cookie|credential|signing.?key)/i;
const WRITE_PERMISSIONS = new Set([
  "account_automation",
  "browser_automation",
  "filesystem_delete",
  "filesystem_write",
  "network_write",
  "payment_write",
  "shell_exec",
]);

function text(value = "") {
  return String(value ?? "").trim();
}

function nowIso(clock = Date) {
  return new clock().toISOString();
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
}

function stableHash(value) {
  return crypto.createHash("sha256").update(JSON.stringify(stableValue(value))).digest("hex");
}

function ensureDir(directory) {
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function readJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

function atomicWriteJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporaryPath, filePath);
  return filePath;
}

function appendJsonLine(filePath, value) {
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, `${JSON.stringify(value)}\n`, { encoding: "utf8", mode: 0o600 });
}

function redactDurableValue(value, key = "") {
  if (Array.isArray(value)) return value.map((item) => redactDurableValue(item));
  if (value && typeof value === "object") {
    if (value.__lambooSecretRef === true) {
      return {
        __lambooSecretRef: true,
        id: text(value.id),
        status: text(value.status || "configured"),
        provider: text(value.provider || "local_secure_store"),
      };
    }
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => {
      const safeReferenceField = /(?:credential|secret).*refs?$/i.test(childKey);
      return [
        childKey,
        SECRET_FIELD_PATTERN.test(childKey) && !safeReferenceField ? (child ? "<redacted>" : child) : redactDurableValue(child, childKey),
      ];
    }));
  }
  if (SECRET_FIELD_PATTERN.test(key) && value) return "<redacted>";
  return value;
}

function workspacePaths(rootDir) {
  if (!text(rootDir)) throw new Error("Mission workspace requires a scoped root directory.");
  const root = path.resolve(text(rootDir));
  if (!root || root === path.parse(root).root) throw new Error("Mission workspace requires a scoped root directory.");
  const runtimeDir = path.join(root, RUNTIME_DIRECTORY);
  return {
    root,
    runtimeDir,
    workspaceFile: path.join(runtimeDir, "workspace.json"),
    queueFile: path.join(runtimeDir, "queue.json"),
    checkpointFile: path.join(runtimeDir, "checkpoint.json"),
    eventsFile: path.join(runtimeDir, "events.jsonl"),
    leaseFile: path.join(runtimeDir, "execution.lease.json"),
    receiptsDir: path.join(runtimeDir, "receipts"),
    logsDir: path.join(runtimeDir, "logs"),
    tempDir: path.join(runtimeDir, "tmp"),
  };
}

function ensureMissionWorkspace(input = {}) {
  const paths = workspacePaths(input.rootDir);
  ensureDir(paths.root);
  ensureDir(paths.runtimeDir);
  ensureDir(paths.receiptsDir);
  ensureDir(paths.logsDir);
  ensureDir(paths.tempDir);
  const timestamp = nowIso();
  const current = readJson(paths.workspaceFile, {}) || {};
  const workspace = {
    protocol: MISSION_WORKSPACE_PROTOCOL,
    missionId: text(input.missionId || current.missionId),
    executionId: text(input.executionId || current.executionId),
    accountId: text(input.accountId || current.accountId || "local_account"),
    rootDir: paths.root,
    runtimeDir: paths.runtimeDir,
    createdAt: current.createdAt || timestamp,
    updatedAt: timestamp,
  };
  if (!workspace.missionId || !workspace.executionId) {
    const error = new Error("Mission workspace requires missionId and executionId.");
    error.code = "MISSION_WORKSPACE_IDENTITY_REQUIRED";
    throw error;
  }
  atomicWriteJson(paths.workspaceFile, workspace);
  return { ...workspace, paths };
}

function queueMissionExecution(workspace, input = {}) {
  const current = readJson(workspace.paths.queueFile, {}) || {};
  if (["completed", "cancelled"].includes(current.status) && input.force !== true) return current;
  const timestamp = nowIso();
  const queue = {
    protocol: EXECUTION_CHECKPOINT_PROTOCOL,
    missionId: workspace.missionId,
    executionId: workspace.executionId,
    accountId: workspace.accountId,
    status: text(input.status || "queued"),
    attempts: Math.max(0, Number(current.attempts || 0)),
    maxAttempts: Math.max(1, Number(input.maxAttempts || current.maxAttempts || 5)),
    availableAt: input.availableAt || current.availableAt || timestamp,
    reason: text(input.reason || current.reason || "mission_accepted"),
    retryable: input.retryable !== false,
    createdAt: current.createdAt || timestamp,
    updatedAt: timestamp,
  };
  atomicWriteJson(workspace.paths.queueFile, queue);
  appendJsonLine(workspace.paths.eventsFile, { type: "execution.queued", at: timestamp, status: queue.status, reason: queue.reason });
  return queue;
}

function checkpointMissionExecution(workspace, input = {}) {
  const timestamp = nowIso();
  const queue = readJson(workspace.paths.queueFile, {}) || {};
  const checkpoint = redactDurableValue({
    protocol: EXECUTION_CHECKPOINT_PROTOCOL,
    missionId: workspace.missionId,
    executionId: workspace.executionId,
    accountId: workspace.accountId,
    sequence: Math.max(1, Number(input.sequence || 0)),
    status: text(input.status || queue.status || "running"),
    workPackageId: text(input.workPackageId),
    workPackageStatus: text(input.workPackageStatus),
    attempts: Math.max(0, Number(input.attempts || 0)),
    completedWorkPackageIds: Array.isArray(input.completedWorkPackageIds) ? input.completedWorkPackageIds.map(text).filter(Boolean) : [],
    receiptRefs: Array.isArray(input.receiptRefs) ? input.receiptRefs.map(text).filter(Boolean) : [],
    credentialRefs: Array.isArray(input.credentialRefs) ? input.credentialRefs.map(text).filter(Boolean) : [],
    error: input.error || null,
    metadata: input.metadata || {},
    createdAt: input.createdAt || timestamp,
    updatedAt: timestamp,
  });
  atomicWriteJson(workspace.paths.checkpointFile, checkpoint);
  atomicWriteJson(workspace.paths.queueFile, {
    ...queue,
    protocol: EXECUTION_CHECKPOINT_PROTOCOL,
    missionId: workspace.missionId,
    executionId: workspace.executionId,
    accountId: workspace.accountId,
    status: checkpoint.status,
    attempts: Math.max(Number(queue.attempts || 0), checkpoint.attempts),
    lastCheckpointAt: timestamp,
    updatedAt: timestamp,
  });
  appendJsonLine(workspace.paths.eventsFile, {
    type: "execution.checkpointed",
    at: timestamp,
    status: checkpoint.status,
    workPackageId: checkpoint.workPackageId,
    workPackageStatus: checkpoint.workPackageStatus,
    sequence: checkpoint.sequence,
  });
  return checkpoint;
}

function markMissionExecutionRunning(workspace, input = {}) {
  const queue = readJson(workspace.paths.queueFile, {}) || queueMissionExecution(workspace);
  const timestamp = nowIso();
  const next = {
    ...queue,
    status: "running",
    attempts: Math.max(1, Number(queue.attempts || 0) + (input.incrementAttempt === false ? 0 : 1)),
    ownerId: text(input.ownerId),
    startedAt: queue.startedAt || timestamp,
    lastStartedAt: timestamp,
    updatedAt: timestamp,
  };
  atomicWriteJson(workspace.paths.queueFile, next);
  appendJsonLine(workspace.paths.eventsFile, { type: "execution.started", at: timestamp, ownerId: next.ownerId, attempts: next.attempts });
  return next;
}

function completeMissionExecution(workspace, input = {}) {
  const queue = readJson(workspace.paths.queueFile, {}) || {};
  const timestamp = nowIso();
  const status = text(input.status || "completed");
  const next = redactDurableValue({
    ...queue,
    status,
    retryable: false,
    result: input.result || null,
    completedAt: timestamp,
    updatedAt: timestamp,
  });
  atomicWriteJson(workspace.paths.queueFile, next);
  appendJsonLine(workspace.paths.eventsFile, { type: `execution.${status}`, at: timestamp, status });
  return next;
}

function credentialFailure(error = {}) {
  const code = text(error.code).toUpperCase();
  const status = Number(error.statusCode || error.status || 0);
  return status === 401
    || ["CREDENTIAL_REQUIRED", "CREDENTIAL_EXPIRED", "AUTH_REQUIRED", "TOKEN_EXPIRED", "NEEDS_CONFIG", "PROVIDER_CONFIG_REQUIRED"].includes(code)
    || /(?:^|_)(?:CREDENTIAL|AUTH|TOKEN)_(?:REQUIRED|EXPIRED|INVALID|REVOKED)(?:$|_)/.test(code);
}

function retryableFailure(error = {}) {
  if (error.retryable === true) return true;
  const code = text(error.code).toUpperCase();
  const status = Number(error.statusCode || error.status || 0);
  return [408, 409, 425, 429, 500, 502, 503, 504].includes(status)
    || /LEASE|TIMEOUT|TEMPORARY|UNAVAILABLE|CONNECTION|ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT/.test(code);
}

function retryDelayMs(attempt = 1, policy = {}) {
  const base = Math.max(100, Number(policy.baseDelayMs || 1000));
  const maximum = Math.max(base, Number(policy.maxDelayMs || 60000));
  return Math.min(maximum, base * (2 ** Math.max(0, Number(attempt || 1) - 1)));
}

function failMissionExecution(workspace, error = {}, input = {}) {
  const queue = readJson(workspace.paths.queueFile, {}) || {};
  const timestamp = nowIso();
  const needsConfig = credentialFailure(error);
  const retryable = !needsConfig && input.retryable !== false && retryableFailure(error);
  const attempts = Math.max(0, Number(queue.attempts || 0));
  const canRetry = retryable && attempts < Math.max(1, Number(queue.maxAttempts || 5));
  const delayMs = canRetry ? retryDelayMs(attempts, input.retryPolicy) : 0;
  const status = needsConfig ? "waiting_config" : canRetry ? "retry_wait" : "failed";
  const next = redactDurableValue({
    ...queue,
    status,
    retryable: canRetry,
    availableAt: canRetry ? new Date(Date.now() + delayMs).toISOString() : null,
    error: {
      code: text(error.code || "MISSION_EXECUTION_FAILED"),
      message: text(error.message || error),
      statusCode: Number(error.statusCode || error.status || 0) || undefined,
    },
    recovery: needsConfig ? {
      action: "restore_credential_and_resume_original_mission",
      continuedOriginalMission: false,
      checkpointPreserved: true,
    } : canRetry ? {
      action: "resume_original_mission",
      continuedOriginalMission: false,
      checkpointPreserved: true,
      retryDelayMs: delayMs,
    } : null,
    failedAt: timestamp,
    updatedAt: timestamp,
  });
  atomicWriteJson(workspace.paths.queueFile, next);
  appendJsonLine(workspace.paths.eventsFile, { type: `execution.${status}`, at: timestamp, status, code: next.error.code });
  return next;
}

function acquireMissionWorkspaceLease(workspace, input = {}) {
  const ownerId = text(input.ownerId || `runtime_${process.pid}`);
  const ttlMs = Math.max(5000, Number(input.ttlMs || 90000));
  const timestamp = Date.now();
  const existing = readJson(workspace.paths.leaseFile, null);
  if (existing && Date.parse(existing.expiresAt || 0) > timestamp && existing.ownerId !== ownerId) {
    return { acquired: false, ownerId, current: existing };
  }
  const leaseToken = crypto.randomUUID();
  const record = {
    protocol: "lamboo.execution-lease.v1",
    missionId: workspace.missionId,
    executionId: workspace.executionId,
    ownerId,
    leaseToken,
    acquiredAt: nowIso(),
    heartbeatAt: nowIso(),
    expiresAt: new Date(timestamp + ttlMs).toISOString(),
  };
  atomicWriteJson(workspace.paths.leaseFile, record);
  return { acquired: true, ownerId, leaseToken, ttlMs, record };
}

function heartbeatMissionWorkspaceLease(workspace, lease = {}) {
  const current = readJson(workspace.paths.leaseFile, null);
  if (!current || current.leaseToken !== lease.leaseToken || Date.parse(current.expiresAt || 0) <= Date.now()) {
    return { renewed: false, current };
  }
  const timestamp = Date.now();
  const next = {
    ...current,
    heartbeatAt: nowIso(),
    expiresAt: new Date(timestamp + Math.max(5000, Number(lease.ttlMs || 90000))).toISOString(),
  };
  atomicWriteJson(workspace.paths.leaseFile, next);
  return { renewed: true, record: next };
}

function releaseMissionWorkspaceLease(workspace, lease = {}) {
  const current = readJson(workspace.paths.leaseFile, null);
  if (!current || (lease.leaseToken && current.leaseToken !== lease.leaseToken)) return false;
  try {
    fs.unlinkSync(workspace.paths.leaseFile);
    return true;
  } catch {
    return false;
  }
}

function normalizeToolFamily(descriptor = {}, input = {}) {
  const declared = text(descriptor.family || descriptor.runtime?.family || input.toolFamily).toLowerCase();
  if (["browser", "terminal", "file", "external", "internal"].includes(declared)) return declared;
  const permissions = [...(descriptor.permissions || []), ...(descriptor.runtime?.permissions || [])]
    .map((item) => text(item).toLowerCase());
  if (permissions.includes("browser_automation")) return "browser";
  if (permissions.includes("shell_exec") || permissions.includes("native_binary")) return "terminal";
  if (permissions.some((item) => item.startsWith("filesystem_"))) return "file";
  if (permissions.some((item) => item.startsWith("network_") || item === "account_automation" || item === "payment_write")) return "external";
  return "internal";
}

function toolEffect(descriptor = {}, input = {}) {
  const declared = text(input.effect || descriptor.effect).toLowerCase();
  if (["read", "write", "destructive", "payment"].includes(declared)) return declared;
  const permissions = [...(descriptor.permissions || []), ...(descriptor.runtime?.permissions || [])]
    .map((item) => text(item).toLowerCase());
  if (permissions.includes("payment_write")) return "payment";
  if (permissions.includes("filesystem_delete")) return "destructive";
  if (permissions.some((item) => WRITE_PERMISSIONS.has(item))) return "write";
  return "read";
}

function createToolInvocationEnvelope(input = {}) {
  const descriptor = input.descriptor || {};
  const payload = input.input || {};
  const toolId = text(descriptor.id || descriptor.skillId || descriptor.name || input.toolId || "tool");
  const action = text(payload.action || input.action || "execute");
  const idempotencyKey = text(input.idempotencyKey || payload.idempotencyKey || stableHash({
    toolId,
    missionId: payload.missionId || input.missionId || "",
    workPackageId: payload.workPackageId || input.workPackageId || "",
    action,
    payload,
  }));
  const tenantSource = input.tenant && typeof input.tenant === "object" ? input.tenant : {};
  const tenant = {
    accountId: text(tenantSource.accountId || payload.accountId),
    workspaceId: text(tenantSource.workspaceId || payload.workspaceId),
    organizationId: text(tenantSource.organizationId || payload.organizationId),
  };
  return {
    protocol: TOOL_INVOCATION_PROTOCOL,
    invocationId: text(input.invocationId || `tool_inv_${crypto.randomUUID()}`),
    missionId: text(payload.missionId || input.missionId),
    executionId: text(payload.executionId || input.executionId),
    workPackageId: text(payload.workPackageId || input.workPackageId),
    toolId,
    family: normalizeToolFamily(descriptor, payload),
    action,
    effect: toolEffect(descriptor, payload),
    idempotencyKey,
    inputDigest: stableHash(redactDurableValue(payload)),
    inputRefs: Array.isArray(payload.inputRefs) ? payload.inputRefs.map(text).filter(Boolean) : [],
    credentialRefs: Array.isArray(payload.credentialRefs) ? payload.credentialRefs.map(text).filter(Boolean) : [],
    tenant,
    timeoutMs: Math.max(100, Number(input.timeoutMs || 60000)),
    createdAt: nowIso(),
  };
}

function createFileReceiptStore(workspace) {
  const fileForKey = (idempotencyKey) => path.join(workspace.paths.receiptsDir, `${stableHash(text(idempotencyKey))}.json`);
  const read = (idempotencyKey) => {
    const filePath = fileForKey(idempotencyKey);
    const value = readJson(filePath, null);
    return value ? { ...value, receiptPath: filePath } : null;
  };
  const write = (idempotencyKey, value) => {
    const filePath = fileForKey(idempotencyKey);
    atomicWriteJson(filePath, redactDurableValue(value));
    return { ...value, receiptPath: filePath };
  };
  return {
    read,
    begin(envelope) {
      const current = read(envelope.idempotencyKey);
      if (current) return { ...current, receiptPath: fileForKey(envelope.idempotencyKey) };
      const timestamp = nowIso();
      return write(envelope.idempotencyKey, {
        protocol: EXTERNAL_RECEIPT_PROTOCOL,
        receiptId: `receipt_${stableHash(envelope.idempotencyKey).slice(0, 24)}`,
        idempotencyKey: envelope.idempotencyKey,
        idempotencyKeyDigest: stableHash(envelope.idempotencyKey),
        invocation: envelope,
        status: "pending",
        outputSchemaValidated: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    },
    complete(envelope, output, metadata = {}) {
      const current = read(envelope.idempotencyKey) || this.begin(envelope);
      return write(envelope.idempotencyKey, {
        ...current,
        status: "completed",
        output: redactDurableValue(output),
        outputSchemaValidated: metadata.outputSchemaValidated !== false,
        providerReceiptId: text(metadata.providerReceiptId || output?.receiptId || output?.id),
        completedAt: nowIso(),
        updatedAt: nowIso(),
      });
    },
    fail(envelope, error, metadata = {}) {
      const current = read(envelope.idempotencyKey) || this.begin(envelope);
      const ambiguous = metadata.ambiguous === true;
      return write(envelope.idempotencyKey, {
        ...current,
        status: ambiguous ? "unknown" : "failed",
        error: { code: text(error?.code || "TOOL_EXECUTION_FAILED"), message: text(error?.message || error) },
        providerErrorEvidence: redactDurableValue(error?.output || null),
        reconciliationRequired: ambiguous,
        failedAt: nowIso(),
        updatedAt: nowIso(),
      });
    },
    reconcile(idempotencyKey, resolution = {}) {
      const current = read(idempotencyKey);
      if (!current) {
        const error = new Error("External operation receipt was not found for reconciliation.");
        error.code = "EXTERNAL_RECEIPT_NOT_FOUND";
        throw error;
      }
      const status = text(resolution.status).toLowerCase();
      const timestamp = nowIso();
      if (status === "confirmed") {
        return write(idempotencyKey, {
          ...current,
          status: "completed",
          output: redactDurableValue(resolution.output || current.output || {}),
          outputSchemaValidated: resolution.outputSchemaValidated !== false,
          providerReceiptId: text(resolution.providerReceiptId || current.providerReceiptId),
          reconciliationRequired: false,
          retryPermitted: false,
          reconciledAt: timestamp,
          reconciliation: redactDurableValue(resolution),
          updatedAt: timestamp,
        });
      }
      if (status === "absent") {
        return write(idempotencyKey, {
          ...current,
          status: "failed",
          reconciliationRequired: false,
          retryPermitted: true,
          reconciledAt: timestamp,
          reconciliation: redactDurableValue(resolution),
          updatedAt: timestamp,
        });
      }
      return write(idempotencyKey, {
        ...current,
        status: "unknown",
        reconciliationRequired: true,
        retryPermitted: false,
        reconciledAt: timestamp,
        reconciliation: redactDurableValue(resolution),
        updatedAt: timestamp,
      });
    },
  };
}

function listRecoverableMissionWorkspaces(outputRoot, options = {}) {
  const root = path.resolve(text(outputRoot));
  if (!root || !fs.existsSync(root)) return [];
  const timestamp = Number(options.now || Date.now());
  const results = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const missionRoot = path.join(root, entry.name);
    const paths = workspacePaths(missionRoot);
    const workspace = readJson(paths.workspaceFile, null);
    const queue = readJson(paths.queueFile, null);
    if (!workspace || !queue) continue;
    const lease = readJson(paths.leaseFile, null);
    const leaseActive = lease && Date.parse(lease.expiresAt || 0) > timestamp;
    const available = !queue.availableAt || Date.parse(queue.availableAt) <= timestamp;
    const recoverableStatus = ["queued", "running", "resuming", "retry_wait"].includes(queue.status);
    if (!recoverableStatus || !available || leaseActive) continue;
    results.push({
      accountId: text(workspace.accountId || queue.accountId || "local_account"),
      missionId: text(workspace.missionId || queue.missionId),
      executionId: text(workspace.executionId || queue.executionId),
      status: queue.status,
      attempts: Number(queue.attempts || 0),
      outputDir: workspace.rootDir || missionRoot,
      checkpoint: readJson(paths.checkpointFile, null),
      source: "mission_workspace",
    });
  }
  return results;
}

module.exports = {
  EXECUTION_CHECKPOINT_PROTOCOL,
  EXTERNAL_RECEIPT_PROTOCOL,
  MISSION_WORKSPACE_PROTOCOL,
  RUNTIME_DIRECTORY,
  TOOL_INVOCATION_PROTOCOL,
  acquireMissionWorkspaceLease,
  checkpointMissionExecution,
  completeMissionExecution,
  createFileReceiptStore,
  createToolInvocationEnvelope,
  credentialFailure,
  ensureMissionWorkspace,
  failMissionExecution,
  heartbeatMissionWorkspaceLease,
  listRecoverableMissionWorkspaces,
  markMissionExecutionRunning,
  normalizeToolFamily,
  queueMissionExecution,
  redactDurableValue,
  releaseMissionWorkspaceLease,
  retryableFailure,
  stableHash,
  toolEffect,
  workspacePaths,
};
