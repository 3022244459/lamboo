const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  createToolInvocationEnvelope,
  toolEffect,
} = require("../durable-execution-kernel");
const { evaluatePermissionRequest } = require("../trust-kernel");

const HIGH_RISK_PERMISSIONS = new Set([
  "account_automation",
  "browser_automation",
  "filesystem_delete",
  "native_binary",
  "network_write",
  "payment_write",
  "secret_read",
  "shell_exec",
]);

function normalizeList(value) {
  if (Array.isArray(value)) return value.filter((item) => item !== undefined && item !== null);
  if (value === undefined || value === null || value === "") return [];
  return [value];
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
}

function stableHash(value) {
  return crypto.createHash("sha256").update(JSON.stringify(stableValue(value))).digest("hex");
}

function valueMatchesType(value, type) {
  if (type === "array") return Array.isArray(value);
  if (type === "object") return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "string") return typeof value === "string";
  if (type === "boolean") return typeof value === "boolean";
  if (type === "null") return value === null;
  return true;
}

function validateJsonContract(value, schema = {}, path = "$", issues = []) {
  if (!schema || typeof schema !== "object" || !schema.type) return issues;
  if (!valueMatchesType(value, schema.type)) {
    issues.push({ code: "CONTRACT_TYPE_MISMATCH", path, expected: schema.type, actual: Array.isArray(value) ? "array" : typeof value });
    return issues;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    issues.push({ code: "CONTRACT_ENUM_MISMATCH", path, expected: schema.enum, actual: value });
  }
  if (schema.type === "object") {
    for (const key of normalizeList(schema.required)) {
      if (!Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined || value[key] === null || value[key] === "") {
        issues.push({ code: "CONTRACT_REQUIRED_VALUE_MISSING", path: `${path}.${key}`, expected: "present" });
      }
    }
    for (const [key, childSchema] of Object.entries(schema.properties || {})) {
      if (Object.prototype.hasOwnProperty.call(value, key)) validateJsonContract(value[key], childSchema, `${path}.${key}`, issues);
    }
  }
  if (schema.type === "array") {
    if (Number.isFinite(schema.minItems) && value.length < schema.minItems) {
      issues.push({ code: "CONTRACT_ARRAY_TOO_SHORT", path, expected: schema.minItems, actual: value.length });
    }
    value.forEach((item, index) => validateJsonContract(item, schema.items || {}, `${path}[${index}]`, issues));
  }
  return issues;
}

function normalizePermissions(descriptor = {}) {
  return [...new Set([
    ...normalizeList(descriptor.permissions),
    ...normalizeList(descriptor.runtime?.permissions),
  ].map((item) => String(item || "").trim().toLowerCase()).filter(Boolean))];
}

function invocationNeedsApproval(descriptor = {}, input = {}) {
  const permissions = normalizePermissions(descriptor);
  const highRisk = permissions.some((item) => HIGH_RISK_PERMISSIONS.has(item));
  const riskLevel = String(descriptor.riskLevel || "").toLowerCase();
  const explicitlyRequired = descriptor.requiresExecutionApproval === true || input.requiresApproval === true;
  return explicitlyRequired || highRisk || ["high", "critical", "requires_approval"].includes(riskLevel);
}

function normalizedToolPolicyId(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9_*]+/g, "_").replace(/^_+|_+$/g, "");
}

function evaluateToolAccessPolicy(descriptor = {}, accessPolicy = {}) {
  const toolId = normalizedToolPolicyId(descriptor.id || descriptor.skillId || descriptor.name || "tool");
  const allowedToolIds = normalizeList(accessPolicy.allowedToolIds || accessPolicy.allowed_tool_ids)
    .map(normalizedToolPolicyId)
    .filter(Boolean);
  const deniedToolIds = normalizeList(accessPolicy.deniedToolIds || accessPolicy.denied_tool_ids)
    .map(normalizedToolPolicyId)
    .filter(Boolean);
  const denied = deniedToolIds.includes("*") || deniedToolIds.includes(toolId);
  const allowlistPresent = allowedToolIds.length > 0;
  const allowed = !allowlistPresent || allowedToolIds.includes("*") || allowedToolIds.includes(toolId);
  return {
    toolId,
    allowedToolIds,
    deniedToolIds,
    dataClassifications: normalizeList(accessPolicy.dataClassifications || accessPolicy.data_classifications),
    requiredPermissions: normalizeList(accessPolicy.requiredPermissions || accessPolicy.required_permissions),
    passed: !denied && allowed,
    code: denied ? "TOOL_EXECUTION_DENIED_BY_POLICY" : allowed ? "" : "TOOL_EXECUTION_NOT_ALLOWED_BY_POLICY",
  };
}

function isTransientToolError(error = {}) {
  const code = String(error.code || "").toUpperCase();
  const status = Number(error.statusCode || error.status || 0);
  if ([408, 409, 425, 429, 500, 502, 503, 504].includes(status)) return true;
  return ["ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "TOOL_TIMEOUT"].includes(code);
}

function boundedRetryNumber(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`Tool invocation timed out after ${timeoutMs}ms.`);
        error.code = "TOOL_TIMEOUT";
        error.statusCode = 504;
        reject(error);
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function executeToolWithPolicy({
  descriptor = {},
  input = {},
  accessPolicy = {},
  approval = {},
  execute,
  previousRuns = [],
  timeoutMs = 60000,
  maxAttempts = 2,
  retryPolicy = {},
  mode = "real",
  receiptStore = null,
  tenant = {},
} = {}) {
  if (typeof execute !== "function") throw new TypeError("executeToolWithPolicy requires an execute function.");
  const inputIssues = validateJsonContract(input, descriptor.inputSchema || {});
  const idempotencyKey = String(input.idempotencyKey || stableHash({
    toolId: descriptor.id || descriptor.skillId || descriptor.name || "tool",
    missionId: input.missionId || "",
    action: input.action || "execute",
    payload: input.payload ?? input,
  }));
  const envelope = createToolInvocationEnvelope({
    descriptor,
    input,
    idempotencyKey,
    timeoutMs,
    tenant,
  });
  const effect = toolEffect(descriptor, input);
  const sideEffecting = effect !== "read";
  const providerIdempotencyGuaranteed = descriptor.idempotent === true || input.idempotent === true;
  const requestedMaxAttempts = Math.max(1, Math.min(4, Number(maxAttempts || 2)));
  const effectiveMaxAttempts = sideEffecting && !providerIdempotencyGuaranteed ? 1 : requestedMaxAttempts;
  const contract = {
    protocol: envelope.protocol,
    invocationId: envelope.invocationId,
    missionId: envelope.missionId,
    executionId: envelope.executionId,
    workPackageId: envelope.workPackageId,
    tenant: envelope.tenant,
    toolId: descriptor.id || descriptor.skillId || descriptor.name || "tool",
    family: envelope.family,
    action: envelope.action,
    effect,
    mode,
    idempotencyKey,
    timeoutMs: Math.max(100, Number(timeoutMs || 60000)),
    maxAttempts: effectiveMaxAttempts,
    requestedMaxAttempts,
    providerIdempotencyGuaranteed,
    permissions: normalizePermissions(descriptor),
    inputSchemaValidated: inputIssues.length === 0,
    outputSchemaValidated: false,
  };
  const access = evaluateToolAccessPolicy(descriptor, accessPolicy);
  contract.accessPolicy = access;
  if (!access.passed) {
    return {
      status: "blocked",
      code: access.code,
      contract,
      issues: [{ code: access.code, toolId: access.toolId, allowedToolIds: access.allowedToolIds, deniedToolIds: access.deniedToolIds }],
      attempts: [],
    };
  }
  if (inputIssues.length) {
    return { status: "blocked", code: "TOOL_INPUT_CONTRACT_INVALID", contract, issues: inputIssues, attempts: [] };
  }
  const permissionDecision = evaluatePermissionRequest({
    permissions: contract.permissions,
    riskLevel: descriptor.riskLevel,
    requiresApproval: descriptor.requiresExecutionApproval === true || input.requiresApproval === true,
    approval: input.approved === true ? { ...approval, status: "approved" } : approval,
    approvalMode: accessPolicy.approvalMode || accessPolicy.approval_mode || "request",
    policy: {
      mode: accessPolicy.approvalMode || accessPolicy.approval_mode || "request",
      deniedPermissions: accessPolicy.deniedPermissions || accessPolicy.denied_permissions || [],
    },
    resourceScopes: {
      paths: input.resourcePaths || input.resource_paths || [],
      allowedRoots: accessPolicy.allowedRoots || accessPolicy.allowed_roots || [],
    },
    pluginAudit: descriptor.securityReview || descriptor.pluginAudit || null,
  });
  contract.permissionDecision = permissionDecision;
  if (permissionDecision.status === "blocked") {
    return {
      status: "blocked",
      code: permissionDecision.code,
      contract,
      issues: permissionDecision.issues,
      attempts: [],
    };
  }
  if (permissionDecision.status === "approval_required") {
    return {
      status: "approval_required",
      code: "TOOL_EXECUTION_APPROVAL_REQUIRED",
      contract,
      issues: [{
        code: "TOOL_EXECUTION_APPROVAL_REQUIRED",
        permissions: contract.permissions,
        riskLevel: permissionDecision.riskLevel,
      }],
      attempts: [],
    };
  }
  const reusable = normalizeList(previousRuns).find((run) => (
    run?.status === "completed"
      && run?.invocation?.idempotencyKey === idempotencyKey
      && run?.invocation?.outputSchemaValidated !== false
  ));
  if (reusable) {
    return {
      status: "completed",
      code: "TOOL_RESULT_REUSED",
      output: reusable.output,
      reusedRunId: reusable.id || "",
      contract: { ...contract, outputSchemaValidated: true, reused: true },
      attempts: [],
    };
  }
  let durableReceipt = null;
  if (sideEffecting && receiptStore && typeof receiptStore.read === "function") {
    durableReceipt = receiptStore.read(idempotencyKey);
    if (durableReceipt?.status === "completed" && durableReceipt.outputSchemaValidated !== false) {
      return {
        status: "completed",
        code: "TOOL_RESULT_REUSED_FROM_DURABLE_RECEIPT",
        output: durableReceipt.output,
        reusedReceiptId: durableReceipt.receiptId || "",
        contract: {
          ...contract,
          outputSchemaValidated: true,
          reused: true,
          durableReceipt: true,
          receiptId: durableReceipt.receiptId || "",
          receiptPath: durableReceipt.receiptPath || "",
        },
        attempts: [],
      };
    }
    if (durableReceipt?.status === "completed" && durableReceipt.outputSchemaValidated === false) {
      return {
        status: "blocked",
        code: "TOOL_SIDE_EFFECT_RECEIPT_REQUIRES_REVIEW",
        contract: { ...contract, receiptId: durableReceipt.receiptId || "", durableReceipt: true },
        issues: [{ code: "TOOL_SIDE_EFFECT_RECEIPT_REQUIRES_REVIEW", receiptId: durableReceipt.receiptId || "" }],
        attempts: [],
      };
    }
    if (["pending", "unknown"].includes(durableReceipt?.status)) {
      return {
        status: "blocked",
        code: "TOOL_SIDE_EFFECT_RECONCILIATION_REQUIRED",
        contract: { ...contract, receiptId: durableReceipt.receiptId || "", durableReceipt: true },
        issues: [{
          code: "TOOL_SIDE_EFFECT_RECONCILIATION_REQUIRED",
          receiptId: durableReceipt.receiptId || "",
          receiptStatus: durableReceipt.status,
          remediation: "Check the provider receipt before retrying the external action.",
        }],
        attempts: [],
      };
    }
  }
  const attempts = [];
  let lastError = null;
  const baseDelayMs = boundedRetryNumber(retryPolicy.baseDelayMs, 100, 0, 30000);
  const maxDelayMs = Math.max(baseDelayMs, boundedRetryNumber(retryPolicy.maxDelayMs, 5000, 0, 120000));
  const jitterRatio = boundedRetryNumber(retryPolicy.jitterRatio, 0.2, 0, 1);
  const random = typeof retryPolicy.random === "function" ? retryPolicy.random : Math.random;
  const sleep = typeof retryPolicy.sleep === "function"
    ? retryPolicy.sleep
    : (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs));
  contract.retryPolicy = { baseDelayMs, maxDelayMs, jitterRatio, strategy: "exponential_backoff" };
  if (sideEffecting && receiptStore && typeof receiptStore.begin === "function") {
    durableReceipt = receiptStore.begin(envelope);
    contract.receiptId = durableReceipt?.receiptId || "";
    contract.receiptPath = durableReceipt?.receiptPath || "";
    contract.durableReceipt = true;
  }
  for (let attempt = 1; attempt <= contract.maxAttempts; attempt += 1) {
    const startedAt = new Date().toISOString();
    try {
      const output = await withTimeout(execute({ attempt, idempotencyKey, input }), contract.timeoutMs);
      const outputIssues = validateJsonContract(output, descriptor.outputSchema || {});
      attempts.push({ attempt, status: outputIssues.length ? "invalid_output" : "completed", startedAt, endedAt: new Date().toISOString(), issues: outputIssues });
      if (outputIssues.length) {
        if (sideEffecting && receiptStore && typeof receiptStore.complete === "function") {
          durableReceipt = receiptStore.complete(envelope, output, {
            outputSchemaValidated: false,
            providerReceiptId: output?.providerReceiptId,
          });
        }
        return { status: "blocked", code: "TOOL_OUTPUT_CONTRACT_INVALID", output, contract, issues: outputIssues, attempts };
      }
      if (sideEffecting && receiptStore && typeof receiptStore.complete === "function") {
        durableReceipt = receiptStore.complete(envelope, output, {
          outputSchemaValidated: true,
          providerReceiptId: output?.providerReceiptId,
        });
        contract.receiptId = durableReceipt?.receiptId || contract.receiptId || "";
        contract.receiptPath = durableReceipt?.receiptPath || contract.receiptPath || "";
      }
      return { status: "completed", output, contract: { ...contract, outputSchemaValidated: true }, attempts };
    } catch (error) {
      lastError = error;
      const transient = isTransientToolError(error);
      attempts.push({
        attempt,
        status: "failed",
        transient,
        code: error.code || "TOOL_EXECUTION_FAILED",
        message: error.message || "Tool execution failed.",
        startedAt,
        endedAt: new Date().toISOString(),
      });
      if (!transient || attempt >= contract.maxAttempts) break;
      const exponentialDelayMs = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
      const jitterOffset = exponentialDelayMs * jitterRatio * ((random() * 2) - 1);
      const retryDelayMs = Math.max(0, Math.round(exponentialDelayMs + jitterOffset));
      const retryAt = new Date(Date.now() + retryDelayMs).toISOString();
      attempts[attempts.length - 1].retryDelayMs = retryDelayMs;
      attempts[attempts.length - 1].retryScheduledAt = retryAt;
      if (retryDelayMs > 0) await sleep(retryDelayMs);
    }
  }
  if (sideEffecting && receiptStore && typeof receiptStore.fail === "function") {
    const ambiguous = isTransientToolError(lastError)
      || String(lastError?.code || "").toUpperCase() === "TOOL_TIMEOUT"
      || lastError?.sideEffectMayHaveOccurred === true
      || lastError?.reconciliationRequired === true;
    durableReceipt = receiptStore.fail(envelope, lastError, { ambiguous });
    contract.receiptId = durableReceipt?.receiptId || contract.receiptId || "";
    contract.receiptPath = durableReceipt?.receiptPath || contract.receiptPath || "";
    contract.reconciliationRequired = durableReceipt?.status === "unknown";
  }
  return {
    status: "blocked",
    code: lastError?.code || "TOOL_EXECUTION_FAILED",
    error: lastError?.message || "Tool execution failed.",
    contract,
    issues: [],
    attempts,
  };
}

function normalizeQaResult(test = {}) {
  if (typeof test.passed === "boolean") return test.passed;
  const value = String(test.result || test.expected || "").trim().toLowerCase();
  if (["pass", "passed", "ok", "true", "通过", "成功"].includes(value)) return true;
  if (["fail", "failed", "false", "失败", "不通过"].includes(value)) return false;
  return null;
}

function valueAtPath(value, fieldPath = "") {
  return String(fieldPath || "").split(".").filter(Boolean).reduce((current, key) => {
    if (current === undefined || current === null) return undefined;
    return current[key];
  }, value);
}

function hasPath(value, fieldPath = "") {
  const parts = String(fieldPath || "").split(".").filter(Boolean);
  if (!parts.length) return false;
  let current = value;
  for (const key of parts) {
    if (!current || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, key)) return false;
    current = current[key];
  }
  return current !== undefined;
}

function requiredFieldEvidence(artifact = {}, field = "", workPackage = {}) {
  const structuredCandidates = [
    { label: "artifact", value: artifact },
    { label: "artifact.result", value: artifact?.result },
    { label: "artifact.content", value: artifact?.content && typeof artifact.content === "object" ? artifact.content : null },
  ];
  for (const candidate of structuredCandidates) {
    if (!hasPath(candidate.value, field)) continue;
    const direct = valueAtPath(candidate.value, field);
    return {
      passed: true,
      evidence: Array.isArray(direct)
        ? `${candidate.label}.${field}: ${direct.length} item(s)`
        : `${candidate.label}.${field}: ${String(direct).slice(0, 160)}`,
    };
  }
  const files = normalizeList(artifact?.generatedFiles || artifact?.files);
  const formats = new Set(normalizeList(workPackage.outputContract?.formats).map((format) => String(format || "").trim().toLowerCase()));
  const normalizedField = String(field || "").trim().toLowerCase();
  for (const file of files) {
    const content = String(file.content || "").replace(/^\uFEFF/, "");
    const relativePath = String(file.relativePath || file.path || "");
    const mediaType = String(file.mediaType || "").toLowerCase();
    const isCsv = formats.has("csv") || /\.csv$/i.test(relativePath) || /text\/csv/.test(mediaType);
    const isTsv = formats.has("tsv") || /\.tsv$/i.test(relativePath) || /tab-separated/.test(mediaType);
    if (content && (isCsv || isTsv)) {
      const delimiter = isTsv ? "\t" : ",";
      const headers = String(content.split(/\r?\n/, 1)[0] || "")
        .split(delimiter)
        .map((header) => header.trim().replace(/^"|"$/g, "").toLowerCase());
      if (headers.includes(normalizedField)) {
        return { passed: true, evidence: `${relativePath || "structured file"} header: ${headers.join(delimiter)}` };
      }
    }
    const isJson = formats.has("json") || /\.json$/i.test(relativePath) || /application\/json/.test(mediaType);
    if (content && isJson) {
      try {
        const parsed = JSON.parse(content);
        const value = valueAtPath(parsed, field);
        if (value !== undefined && value !== null && value !== "") {
          return { passed: true, evidence: `${relativePath || "JSON file"} contains ${field}` };
        }
      } catch {
        // Invalid JSON is handled by the file or schema acceptance checks.
      }
    }
  }
  return { passed: false, evidence: "missing" };
}

function workPackageIsIndependentReviewer(workPackage = {}) {
  return normalizeList(workPackage.requiredCapabilities)
    .map((capability) => String(capability || "").trim().toLowerCase())
    .some((capability) => /acceptance|quality|validation|review|release_gate|security_audit/.test(capability));
}

const CONCRETE_FILE_FORMAT_ALIASES = new Map([
  ["md", "md"],
  ["markdown", "md"],
  ["text/markdown", "md"],
  ["pdf", "pdf"],
  ["application/pdf", "pdf"],
  ["html", "html"],
  ["htm", "html"],
  ["text/html", "html"],
  ["json", "json"],
  ["application/json", "json"],
  ["csv", "csv"],
  ["text/csv", "csv"],
  ["tsv", "tsv"],
  ["text/tab-separated-values", "tsv"],
  ["txt", "txt"],
  ["text", "txt"],
  ["text/plain", "txt"],
  ["xml", "xml"],
  ["application/xml", "xml"],
  ["text/xml", "xml"],
  ["yaml", "yaml"],
  ["yml", "yaml"],
  ["application/yaml", "yaml"],
  ["text/yaml", "yaml"],
  ["js", "js"],
  ["javascript", "js"],
  ["text/javascript", "js"],
  ["css", "css"],
  ["text/css", "css"],
  ["py", "py"],
  ["python", "py"],
  ["text/x-python", "py"],
  ["db", "db"],
  ["sqlite", "db"],
  ["sqlite3", "db"],
  ["application/vnd.sqlite3", "db"],
  ["sql", "sql"],
  ["application/sql", "sql"],
  ["toml", "toml"],
  ["application/toml", "toml"],
  ["svg", "svg"],
  ["image/svg+xml", "svg"],
  ["png", "png"],
  ["image/png", "png"],
  ["jpg", "jpg"],
  ["jpeg", "jpg"],
  ["image/jpeg", "jpg"],
  ["docx", "docx"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"],
  ["xlsx", "xlsx"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"],
  ["pptx", "pptx"],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx"],
  ["zip", "zip"],
  ["application/zip", "zip"],
]);

function normalizeConcreteFileFormat(value = "") {
  const normalized = String(value || "").trim().toLowerCase().replace(/^\./, "");
  return CONCRETE_FILE_FORMAT_ALIASES.get(normalized) || "";
}

function generatedFilePath(file = {}) {
  return String(file.relativePath || file.filePath || file.path || "").trim().replace(/\\/g, "/");
}

function generatedFileByteLength(file = {}) {
  const declared = Number(file.bytes || file.size || 0);
  if (declared > 0) return declared;
  const filePath = String(file.path || file.filePath || "").trim();
  if (filePath && fs.existsSync(filePath)) {
    try {
      return fs.statSync(filePath).size;
    } catch {
      return 0;
    }
  }
  const content = String(file.content || "");
  if (!content) return 0;
  return Buffer.byteLength(content, String(file.encoding || "").toLowerCase() === "base64" ? "base64" : "utf8");
}

function generatedFileFormat(file = {}) {
  const mediaType = normalizeConcreteFileFormat(file.mediaType);
  if (mediaType) return mediaType;
  const extension = path.extname(generatedFilePath(file)).slice(1);
  return normalizeConcreteFileFormat(extension);
}

function generatedFileHasValidSignature(file = {}, format = generatedFileFormat(file)) {
  if (format !== "pdf") return true;
  const filePath = String(file.path || file.filePath || "").trim();
  if (filePath && fs.existsSync(filePath)) {
    try {
      const descriptor = fs.openSync(filePath, "r");
      const signature = Buffer.alloc(5);
      fs.readSync(descriptor, signature, 0, 5, 0);
      fs.closeSync(descriptor);
      return signature.toString("ascii") === "%PDF-";
    } catch {
      return false;
    }
  }
  const content = String(file.content || "");
  if (!content) return false;
  const buffer = Buffer.from(content, String(file.encoding || "").toLowerCase() === "base64" ? "base64" : "utf8");
  return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
}

function workPackageRequiresRunnableProject(workPackage = {}) {
  const text = [
    workPackage.outputContract?.type,
    workPackage.outputContract?.description,
    workPackage.goal,
    workPackage.expectedOutput,
    ...normalizeList(workPackage.acceptanceContract?.criteria),
    ...normalizeList(workPackage.acceptanceCriteria),
  ].filter(Boolean).join(" ").toLowerCase();
  return /web[_\s-]?app|app[_\s-]?bundle|code[_\s-]?project|runnable[_\s-]?(?:app|application|project)|本地可运行|可运行(?:应用|项目|小程序)|小程序|网站应用/.test(text);
}

function generatedTextContent(file = {}) {
  if (typeof file.content === "string" && file.content) return file.content;
  const filePath = String(file.path || file.filePath || "").trim();
  if (!filePath || !fs.existsSync(filePath)) return "";
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

function runnableProjectReferenceAudit(files = []) {
  const paths = new Set(files.map((file) => generatedFilePath(file).replace(/^\/+/, "")).filter(Boolean));
  const refs = [];
  for (const file of files) {
    const sourcePath = generatedFilePath(file).replace(/^\/+/, "");
    const content = generatedTextContent(file);
    if (!sourcePath || !content) continue;
    const candidates = [];
    if (/\.html?$/i.test(sourcePath)) {
      for (const match of content.matchAll(/(?:src|href)\s*=\s*["']([^"'#?]+)["']/gi)) candidates.push(match[1]);
    }
    if (/\.(?:m?js|cjs|ts|tsx)$/i.test(sourcePath)) {
      for (const match of content.matchAll(/(?:from\s*|import\s*\(|require\s*\()\s*["'](\.{1,2}\/[^"']+)["']/g)) candidates.push(match[1]);
    }
    for (const rawRef of candidates) {
      if (/^(?:https?:|data:|mailto:|javascript:|#)/i.test(rawRef)) continue;
      const withoutQuery = rawRef.split(/[?#]/)[0];
      const rootResolved = withoutQuery.replace(/^\/+/, "");
      const relativeResolved = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), rootResolved));
      const resolvedCandidates = withoutQuery.startsWith("/")
        ? [rootResolved, relativeResolved]
        : [relativeResolved];
      const resolved = resolvedCandidates.find((candidate) => paths.has(candidate)) || resolvedCandidates[0];
      refs.push({ sourcePath, reference: rawRef, resolved, exists: resolvedCandidates.some((candidate) => paths.has(candidate)) });
    }
  }
  return { refs, missing: refs.filter((ref) => !ref.exists) };
}

function buildWorkPackageAcceptanceReport({
  workPackage = {},
  artifact = null,
  missionAcceptanceReport = null,
} = {}) {
  const checks = [];
  const addCheck = (entry) => checks.push({ blocking: entry.blocking !== false, ...entry, passed: entry.passed === true });
  const artifactExists = Boolean(artifact && typeof artifact === "object" && Object.keys(artifact).length);
  addCheck({
    code: "WORK_PACKAGE_ARTIFACT_EXISTS",
    target: workPackage.id || "work_package",
    passed: artifactExists,
    evidence: artifactExists ? artifact.id || artifact.title || artifact.summary || "structured artifact" : "No artifact was returned.",
    remediation: "Execute the assigned work and return a concrete structured artifact.",
  });

  const requiredFields = normalizeList(workPackage.outputContract?.requiredFields);
  for (const field of requiredFields) {
    const fieldEvidence = requiredFieldEvidence(artifact, field, workPackage);
    addCheck({
      code: "WORK_PACKAGE_REQUIRED_FIELD_PRESENT",
      target: field,
      passed: fieldEvidence.passed,
      evidence: fieldEvidence.evidence,
      remediation: `Return the required output field ${field}.`,
    });
  }

  if (workPackage.outputContract?.schema) {
    const schemaIssues = validateJsonContract(artifact, workPackage.outputContract.schema);
    addCheck({
      code: "WORK_PACKAGE_OUTPUT_SCHEMA_VALID",
      target: workPackage.id || "work_package",
      passed: schemaIssues.length === 0,
      evidence: schemaIssues.length ? JSON.stringify(schemaIssues.slice(0, 5)) : "Output schema passed.",
      remediation: "Return output that matches the declared JSON schema.",
    });
  }

  const generatedFiles = normalizeList(artifact?.generatedFiles || artifact?.files);
  const sources = normalizeList(artifact?.sources || artifact?.research?.sources);
  const citations = normalizeList(artifact?.citations || artifact?.research?.citations);
  const authoritativeQaTests = normalizeList(artifact?.authoritativeAcceptanceTests);
  const qaTests = authoritativeQaTests.length ? authoritativeQaTests : normalizeList(artifact?.acceptanceTests);
  if (workPackage.outputContract?.artifactRequired === true) {
    const declaredFormats = [...new Set(normalizeList(workPackage.outputContract?.formats)
      .map(normalizeConcreteFileFormat)
      .filter(Boolean))];
    const concreteFiles = generatedFiles.filter((file) => generatedFilePath(file) && generatedFileByteLength(file) > 0);
    addCheck({
      code: "WORK_PACKAGE_CONCRETE_FILE_REQUIRED",
      target: workPackage.id,
      passed: concreteFiles.length > 0,
      evidence: concreteFiles.length
        ? concreteFiles.map((file) => `${generatedFilePath(file)} (${generatedFileByteLength(file)} bytes)`).join(", ")
        : "No non-empty generated file with a concrete path was returned.",
      remediation: "Generate and register the real non-empty delivery file instead of returning a plan, expected path, or prose claim.",
    });
    generatedFiles.forEach((file, index) => {
      const relativePath = generatedFilePath(file);
      const bytes = generatedFileByteLength(file);
      addCheck({
        code: "WORK_PACKAGE_GENERATED_FILE_VALID",
        target: relativePath || `file_${index + 1}`,
        passed: Boolean(relativePath) && bytes > 0,
        evidence: `${relativePath || "missing path"} (${bytes} bytes)`,
        remediation: "Every generated file must have a safe concrete path and non-empty content.",
      });
    });
    for (const format of declaredFormats) {
      const matching = concreteFiles.filter((file) => generatedFileFormat(file) === format);
      addCheck({
        code: "WORK_PACKAGE_REQUIRED_FILE_FORMAT_PRESENT",
        target: format,
        passed: matching.length > 0,
        evidence: matching.length
          ? matching.map((file) => generatedFilePath(file)).join(", ")
          : `No concrete ${format} file was generated.`,
        remediation: `Generate the declared ${format} delivery file and register its path, bytes, media type, and checksum.`,
      });
      if (format === "pdf" && matching.length) {
        addCheck({
          code: "WORK_PACKAGE_PDF_SIGNATURE_VALID",
          target: format,
          passed: matching.every((file) => generatedFileHasValidSignature(file, format)),
          evidence: matching.map((file) => generatedFilePath(file)).join(", "),
          remediation: "Render a real PDF whose bytes begin with a valid %PDF- signature; renamed plain text is not a PDF.",
        });
      }
    }
    if (workPackageRequiresRunnableProject(workPackage)) {
      const projectPaths = concreteFiles.map((file) => generatedFilePath(file).replace(/^\/+/, ""));
      const hasReadme = projectPaths.some((filePath) => /(?:^|\/)readme\.md$/i.test(filePath));
      const entrypoint = projectPaths.find((filePath) => /(?:^|\/)(?:index\.html|server\.(?:m?js|cjs)|app\.(?:m?js|cjs|py)|main\.(?:m?js|cjs|py))$/i.test(filePath));
      const backendEntrypoint = entrypoint && /(?:server\.(?:m?js|cjs)|app\.(?:m?js|cjs|py)|main\.(?:m?js|cjs|py))$/i.test(entrypoint);
      const runtimeDescriptor = projectPaths.find((filePath) => /(?:^|\/)(?:package\.json|requirements\.txt|pyproject\.toml)$/i.test(filePath));
      const referenceAudit = runnableProjectReferenceAudit(concreteFiles);
      addCheck({
        code: "WORK_PACKAGE_RUNNABLE_PROJECT_ENTRYPOINT",
        target: workPackage.id,
        passed: Boolean(entrypoint),
        evidence: entrypoint || "No runnable HTML, Node.js, or Python entrypoint was materialized.",
        remediation: "Return the real runnable entrypoint, not only UI fragments or an implementation summary.",
      });
      addCheck({
        code: "WORK_PACKAGE_RUNTIME_INSTRUCTIONS_PRESENT",
        target: workPackage.id,
        passed: hasReadme,
        evidence: hasReadme ? projectPaths.find((filePath) => /(?:^|\/)readme\.md$/i.test(filePath)) : "README.md is missing.",
        remediation: "Include README.md with exact local start, access, test, and administrator-login instructions.",
      });
      if (backendEntrypoint) {
        addCheck({
          code: "WORK_PACKAGE_RUNTIME_DESCRIPTOR_PRESENT",
          target: workPackage.id,
          passed: Boolean(runtimeDescriptor),
          evidence: runtimeDescriptor || `Backend entrypoint ${entrypoint} has no dependency/runtime descriptor.`,
          remediation: "Include package.json, requirements.txt, or pyproject.toml matching the backend entrypoint.",
        });
      }
      addCheck({
        code: "WORK_PACKAGE_LOCAL_REFERENCES_RESOLVE",
        target: workPackage.id,
        passed: referenceAudit.missing.length === 0,
        evidence: referenceAudit.missing.length
          ? referenceAudit.missing.map((item) => `${item.sourcePath} -> ${item.reference}`).join(", ")
          : `${referenceAudit.refs.length} local asset/module reference(s) resolve to materialized files.`,
        remediation: "Generate every local script, stylesheet, image, or imported module referenced by the delivered project files.",
      });
    }
  }
  if (workPackageIsIndependentReviewer(workPackage)) {
    const verdicts = qaTests.map(normalizeQaResult);
    const criteria = normalizeList(workPackage.acceptanceContract?.criteria);
    addCheck({
      code: "WORK_PACKAGE_REVIEW_COVERAGE",
      target: workPackage.id,
      passed: qaTests.length > 0 && qaTests.length >= Math.max(1, criteria.length),
      evidence: `${qaTests.length} verdict(s) for ${criteria.length} acceptance criterion/criteria`,
      remediation: "Inspect the dependency artifacts and return at least one evidence-backed verdict for every acceptance criterion.",
    });
    addCheck({
      code: "WORK_PACKAGE_REVIEW_VERDICTS_EXPLICIT",
      target: workPackage.id,
      passed: verdicts.length > 0 && verdicts.every((passed) => passed !== null),
      evidence: `${verdicts.filter((passed) => passed !== null).length}/${verdicts.length} verdict(s) are explicit`,
      remediation: "Every reviewer verdict must include an explicit boolean passed value and concrete evidence.",
    });
    qaTests.forEach((test, index) => {
      const passed = verdicts[index];
      addCheck({
        code: "WORK_PACKAGE_REVIEW_VERDICT",
        target: test.title || test.criterion || `review_${index + 1}`,
        passed: passed === true && Boolean(String(test.evidence || test.actual || "").trim()),
        evidence: test.evidence || test.actual || "No concrete review evidence.",
        remediation: test.remediation || "Rework the producing package and repeat independent review with concrete evidence.",
      });
    });
  }
  for (const evidenceType of normalizeList(workPackage.acceptanceContract?.evidenceRequired)) {
    const key = String(evidenceType || "").trim().toLowerCase();
    if (key === "artifact") continue;
    if (["file", "generated_file", "generated_files"].includes(key)) {
      addCheck({
        code: "WORK_PACKAGE_FILE_EVIDENCE",
        target: workPackage.id,
        passed: generatedFiles.length > 0 && generatedFiles.every((file) => Number(file.bytes || file.size || Buffer.byteLength(String(file.content || ""), "utf8")) > 0),
        evidence: `${generatedFiles.length} generated file(s)`,
        remediation: "Generate and register non-empty files for this work package.",
      });
    } else if (["source", "sources", "source_evidence", "citations"].includes(key)) {
      addCheck({
        code: "WORK_PACKAGE_SOURCE_EVIDENCE",
        target: workPackage.id,
        passed: sources.length > 0 && sources.every((source) => /^https?:\/\//i.test(String(source.url || ""))) && citations.length > 0,
        evidence: `${sources.length} source(s), ${citations.length} citation(s)`,
        remediation: "Attach traceable source URLs and citations.",
      });
    } else if (["qa", "qa_verdict", "acceptance_tests"].includes(key)) {
      const verdicts = qaTests.map(normalizeQaResult);
      addCheck({
        code: "WORK_PACKAGE_QA_EVIDENCE",
        target: workPackage.id,
        passed: verdicts.length > 0 && verdicts.every((passed) => passed !== null),
        evidence: `${verdicts.filter((passed) => passed !== null).length}/${verdicts.length} QA verdict(s) are explicit`,
        remediation: "Return an explicit passed value, actual result, evidence, and remediation for every QA criterion.",
      });
      qaTests.forEach((test, index) => {
        const passed = verdicts[index];
        addCheck({
          code: "WORK_PACKAGE_QA_VERDICT",
          target: test.title || test.criterion || `qa_${index + 1}`,
          passed: passed === true,
          evidence: test.evidence || test.actual || test.given || (passed === null ? "No explicit QA verdict." : "QA criterion failed."),
          remediation: test.remediation || "Rework the producing package until this QA criterion passes with concrete evidence.",
        });
      });
    }
  }

  if (missionAcceptanceReport) {
    addCheck({
      code: "MISSION_ACCEPTANCE_GATE",
      target: workPackage.id,
      passed: missionAcceptanceReport.passed === true,
      evidence: missionAcceptanceReport.summary || "Mission acceptance report unavailable.",
      remediation: "Rework the producing dependencies identified by the mission acceptance report.",
    });
    for (const failure of normalizeList(missionAcceptanceReport.failed)) {
      addCheck({
        code: `MISSION_${failure.code || "ACCEPTANCE_FAILED"}`,
        target: failure.target || workPackage.id,
        passed: false,
        evidence: failure.evidence || "Mission acceptance evidence failed.",
        remediation: failure.remediation || "Rework the producing package and repeat independent QA.",
      });
    }
  }

  const failed = checks.filter((check) => check.blocking && !check.passed);
  const passedChecks = checks.filter((check) => check.passed).length;
  const score = checks.length ? Math.round((passedChecks / checks.length) * 100) : 0;
  const minimumScore = Math.max(0, Math.min(100, Number(workPackage.acceptanceContract?.minimumScore || 0)));
  if (!failed.length && minimumScore && score < minimumScore) {
    failed.push({
      code: "WORK_PACKAGE_MINIMUM_SCORE_NOT_MET",
      target: workPackage.id,
      evidence: `${score}/${minimumScore}`,
      remediation: "Add the missing contract evidence before accepting this work package.",
      blocking: true,
      passed: false,
    });
  }
  return {
    status: failed.length ? "rejected" : "accepted",
    passed: failed.length === 0,
    score,
    minimumScore,
    checks,
    failed,
    summary: failed.length ? `${failed.length} work-package acceptance check(s) failed.` : `${checks.length} work-package acceptance check(s) passed.`,
    generatedAt: new Date().toISOString(),
  };
}

function buildDeliveryAcceptanceReport({
  plan = {},
  deliverableEvidence = [],
  capabilityEvidence = [],
  qaArtifact = {},
  requireStructuredQa = false,
} = {}) {
  const checks = [];
  const addCheck = (check) => checks.push({ blocking: check.blocking !== false, ...check, passed: Boolean(check.passed) });
  const evidenceById = new Map(normalizeList(deliverableEvidence).map((item) => [String(item.id || ""), item]));
  normalizeList(plan.deliverables).forEach((deliverable, index) => {
    const id = String(deliverable.id || `deliverable_${index + 1}`);
    const evidence = evidenceById.get(id) || normalizeList(deliverableEvidence)[index] || {};
    addCheck({
      code: "DELIVERABLE_EVIDENCE_EXISTS",
      target: id,
      passed: evidence.exists === true,
      evidence: evidence.summary || evidence.path || evidence.url || "No concrete artifact or action evidence was recorded.",
      remediation: `Produce and register the concrete ${deliverable.outputFormat || deliverable.type || "deliverable"}.`,
    });
    if (evidence.fileExpected) {
      addCheck({
        code: "DELIVERABLE_FILE_NONEMPTY",
        target: id,
        passed: Number(evidence.bytes || 0) > 0,
        evidence: `${Number(evidence.bytes || 0)} bytes`,
        remediation: "Generate a non-empty file and register its absolute path in the deliverable manifest.",
      });
    }
    if (evidence.manifestRequired) {
      addCheck({
        code: "DELIVERABLE_MANIFEST_EXISTS",
        target: id,
        passed: evidence.manifestExists === true,
        evidence: evidence.manifestPath || "No manifest path.",
        remediation: "Write a deliverable manifest containing files, formats, checksums, and validation requirements.",
      });
    }
    if (evidence.contentValid !== undefined) {
      addCheck({
        code: "DELIVERABLE_CONTENT_MATCHES_CONTRACT",
        target: id,
        passed: evidence.contentValid === true,
        evidence: evidence.contentEvidence || "Content validation did not pass.",
        remediation: "Rebuild the deliverable from the failed acceptance criteria, not from the previous prose response.",
      });
    }
    if (evidence.traceabilityRequired) {
      addCheck({
        code: "DELIVERABLE_TRACEABLE",
        target: id,
        passed: evidence.traceable === true,
        evidence: evidence.traceabilityEvidence || "No traceable sources or tool run ids.",
        remediation: "Attach source URLs, citations, and originating tool run ids.",
      });
    }
  });
  for (const capability of normalizeList(capabilityEvidence)) {
    addCheck({
      code: "CAPABILITY_EXECUTION_COMPLETED",
      target: capability.id || capability.requested || "capability",
      passed: capability.status === "completed" && capability.validated !== false,
      evidence: capability.runId || capability.reason || capability.status || "missing execution",
      remediation: "Acquire/configure the capability, execute it through the common tool runtime, and validate its output contract.",
    });
  }
  const qaTests = normalizeList(qaArtifact.acceptanceTests);
  const structured = qaTests.map((test) => ({ test, passed: normalizeQaResult(test) }));
  if (requireStructuredQa) {
    addCheck({
      code: "QA_STRUCTURED_VERDICT_PRESENT",
      target: "qa",
      passed: structured.length > 0 && structured.every((item) => item.passed !== null),
      evidence: `${structured.filter((item) => item.passed !== null).length}/${structured.length} QA checks have explicit verdicts.`,
      remediation: "QA must inspect real evidence and return passed, actual, evidence, and remediation for every acceptance test.",
    });
  }
  structured.filter((item) => item.passed !== null).forEach(({ test, passed }, index) => {
    addCheck({
      code: "QA_ACCEPTANCE_CRITERION",
      target: test.title || `qa_${index + 1}`,
      passed,
      evidence: test.evidence || test.actual || test.given || "No QA evidence.",
      remediation: test.remediation || "Rework the artifact until this acceptance criterion passes.",
    });
  });
  const failed = checks.filter((check) => check.blocking && !check.passed);
  return {
    status: failed.length ? "rejected" : "accepted",
    passed: failed.length === 0,
    checks,
    failed,
    summary: failed.length ? `${failed.length} blocking acceptance check(s) failed.` : `${checks.length} acceptance check(s) passed.`,
    generatedAt: new Date().toISOString(),
  };
}

function decideRework({ report = {}, previous = {}, maxAttempts = 2 } = {}) {
  if (report.passed) {
    return { status: "accepted", attempt: Number(previous.attempt || 0), maxAttempts, failed: [], failureSignature: "", nextStage: "" };
  }
  const failed = normalizeList(report.failed).map((item) => ({
    code: item.code || "ACCEPTANCE_FAILED",
    target: item.target || "deliverable",
    evidence: item.evidence || "",
    remediation: item.remediation || "",
  }));
  const failureSignature = stableHash(failed.map((item) => ({ code: item.code, target: item.target, evidence: item.evidence })));
  const attempt = Number(previous.attempt || 0) + 1;
  const repeatedFailures = previous.failureSignature === failureSignature ? Number(previous.repeatedFailures || 1) + 1 : 1;
  const exhausted = attempt > Math.max(0, Number(maxAttempts || 2)) || repeatedFailures > Math.max(1, Number(maxAttempts || 2));
  const capabilityFailure = failed.some((item) => item.code === "CAPABILITY_EXECUTION_COMPLETED");
  return {
    status: exhausted ? "blocked" : "rework_required",
    attempt,
    maxAttempts: Math.max(0, Number(maxAttempts || 2)),
    repeatedFailures,
    failureSignature,
    failed,
    nextStage: exhausted ? "" : capabilityFailure ? "capability" : "code",
    reason: exhausted
      ? "The bounded rework loop was exhausted without satisfying the acceptance contract."
      : "Concrete acceptance failures were returned to the producing stage for rework.",
  };
}

module.exports = {
  HIGH_RISK_PERMISSIONS,
  buildDeliveryAcceptanceReport,
  buildWorkPackageAcceptanceReport,
  decideRework,
  executeToolWithPolicy,
  evaluateToolAccessPolicy,
  invocationNeedsApproval,
  isTransientToolError,
  stableHash,
  validateJsonContract,
};
