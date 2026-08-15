const crypto = require("crypto");
const path = require("path");

const EVIDENCE_VERIFIER_PROTOCOL = "lamboo.evidence-verifier.v1";
const EXECUTION_TRACE_PROTOCOL = "lamboo.execution-trace.v1";
const AUTO_GRADER_PROTOCOL = "lamboo.auto-grader.v1";
const PERMISSION_DECISION_PROTOCOL = "lamboo.permission-decision.v1";
const RELEASE_GATE_PROTOCOL = "lamboo.release-gate.v1";
const CANARY_PROTOCOL = "lamboo.shadow-canary.v1";
const TRUST_ASSESSMENT_PROTOCOL = "lamboo.trust-assessment.v1";

const SECRET_KEY_PATTERN = /(?:secret|api[_-]?key|access[_-]?token|refresh[_-]?token|password|authorization|credential|private[_-]?key|client[_-]?secret|cookie|session[_-]?token)/i;
const SECRET_PATTERNS = Object.freeze([
  { kind: "bearer_token", source: "\\bBearer\\s+[A-Za-z0-9._~+\\/=-]{12,}", flags: "gi" },
  { kind: "vercel_token", source: "\\bvcp_[A-Za-z0-9_-]{16,}", flags: "g" },
  { kind: "provider_token", source: "\\b(?:sk|pk|rk|pat|ghp|github_pat|xoxb|xoxp|xoxa|xoxr)_[A-Za-z0-9_-]{16,}", flags: "gi" },
  { kind: "google_oauth_token", source: "\\bya29\\.[A-Za-z0-9._-]{20,}", flags: "g" },
  { kind: "private_key", source: "-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\\s\\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", flags: "g" },
  { kind: "credential_url", source: "\\b[a-z][a-z0-9+.-]*:\\/\\/[^\\s/:]+:[^\\s/@]+@", flags: "gi" },
]);

const PERMISSION_RISK = Object.freeze({
  payment_write: "critical",
  filesystem_delete: "critical",
  account_automation: "critical",
  secret_read: "critical",
  shell_exec: "high",
  native_binary: "high",
  browser_automation: "high",
  network_write: "high",
  filesystem_write: "high",
  email_send: "medium",
  message_send: "medium",
  deployment_write: "medium",
  mission_artifact_write: "low",
  network_read: "low",
  filesystem_read: "low",
  email_read: "low",
});

const RISK_ORDER = Object.freeze({ low: 0, medium: 1, high: 2, critical: 3 });

function list(value) {
  if (Array.isArray(value)) return value.filter((item) => item !== undefined && item !== null);
  if (value === undefined || value === null || value === "") return [];
  return [value];
}

function unique(value) {
  return [...new Set(list(value).map((item) => String(item || "").trim()).filter(Boolean))];
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
}

function digest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(stableValue(value))).digest("hex");
}

function secretRegex(pattern) {
  return new RegExp(pattern.source, pattern.flags);
}

function redactSensitiveString(value = "") {
  let output = String(value || "");
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(secretRegex(pattern), `<redacted:${pattern.kind}>`);
  }
  return output;
}

function redactTracePayload(value, key = "", depth = 0) {
  if (SECRET_KEY_PATTERN.test(String(key || ""))) return value ? "<configured>" : value;
  if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return redactSensitiveString(value);
  if (depth >= 10) return Array.isArray(value) ? [] : {};
  if (Array.isArray(value)) return value.map((item) => redactTracePayload(item, key, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [
      childKey,
      redactTracePayload(childValue, childKey, depth + 1),
    ]));
  }
  return redactSensitiveString(String(value));
}

function scanSensitiveValues(value) {
  const findings = [];
  function visit(item, parts = [], key = "") {
    if (item === null || item === undefined) return;
    if (SECRET_KEY_PATTERN.test(String(key || "")) && item && item !== "<configured>") {
      findings.push({ path: parts.join("."), kind: "secret_field" });
    }
    if (typeof item === "string") {
      for (const pattern of SECRET_PATTERNS) {
        if (secretRegex(pattern).test(item)) findings.push({ path: parts.join("."), kind: pattern.kind });
      }
      return;
    }
    if (Array.isArray(item)) {
      item.forEach((child, index) => visit(child, [...parts, String(index)], key));
      return;
    }
    if (typeof item === "object") {
      Object.entries(item).forEach(([childKey, child]) => visit(child, [...parts, childKey], childKey));
    }
  }
  visit(value);
  return findings;
}

function traceEvent(input = {}, previousHash = "") {
  const safe = redactTracePayload({
    id: String(input.id || ""),
    type: String(input.type || "runtime.event"),
    source: String(input.source || "runtime"),
    status: String(input.status || ""),
    code: String(input.code || ""),
    message: String(input.message || ""),
    missionId: String(input.missionId || ""),
    workPackageId: String(input.workPackageId || ""),
    toolRunId: String(input.toolRunId || ""),
    modelCallId: String(input.modelCallId || ""),
    evidenceRefs: unique(input.evidenceRefs),
    payload: input.payload && typeof input.payload === "object" ? input.payload : {},
    at: String(input.at || input.createdAt || new Date().toISOString()),
  });
  const event = { ...safe, previousHash };
  return { ...event, hash: digest(event) };
}

function verifyTraceIntegrity(trace = {}) {
  let previousHash = "";
  const issues = [];
  list(trace.events).forEach((event, index) => {
    const { hash, ...material } = event || {};
    if (material.previousHash !== previousHash) {
      issues.push({ code: "TRACE_CHAIN_PREVIOUS_HASH_MISMATCH", index });
    }
    const expected = digest(material);
    if (hash !== expected) issues.push({ code: "TRACE_EVENT_HASH_MISMATCH", index });
    previousHash = String(hash || "");
  });
  if (String(trace.rootHash || "") !== previousHash) issues.push({ code: "TRACE_ROOT_HASH_MISMATCH" });
  return {
    passed: issues.length === 0,
    status: issues.length ? "tampered" : "verified",
    eventCount: list(trace.events).length,
    issues,
  };
}

function buildExecutionTrace(input = {}) {
  const missionId = String(input.missionId || "");
  const candidates = [];
  list(input.events).forEach((event, index) => candidates.push({
    ...event,
    missionId: event.missionId || missionId,
    order: index,
    family: "mission",
  }));
  list(input.toolRuns).forEach((run, index) => candidates.push({
    id: run.id,
    missionId: run.missionId || missionId,
    workPackageId: run.workPackageId || run.input?.payload?.workPackageId || "",
    toolRunId: run.id,
    type: "tool.run",
    source: run.tool || run.skillId || "tool-runtime",
    status: run.status,
    code: run.code || run.errorCode || run.invocation?.code || "",
    message: run.summary || run.error || "",
    evidenceRefs: run.id ? [`toolrun://${run.id}`] : [],
    payload: {
      invocationId: run.invocation?.invocationId || run.invocation?.id || "",
      idempotencyKey: run.invocation?.idempotencyKey || "",
      receiptId: run.invocation?.receiptId || run.receiptId || "",
      outputSchemaValidated: run.invocation?.outputSchemaValidated,
      attempts: list(run.attempts).length,
      permissionDecision: run.invocation?.permissionDecision || run.permissionDecision || null,
    },
    at: run.updatedAt || run.createdAt,
    order: 10000 + index,
    family: "tool",
  }));
  list(input.modelCalls).forEach((call, index) => candidates.push({
    id: call.id,
    missionId: call.missionId || missionId,
    modelCallId: call.id,
    type: "model.call",
    source: call.provider || "model-gateway",
    status: call.status || "completed",
    code: call.errorCode || "",
    message: call.label || call.reason || "",
    payload: {
      model: call.model || "",
      routeTier: call.routeTier || call.modelRoute?.tier || "",
      promptRef: call.promptRef || null,
      estimatedTokens: Number(call.estimatedTokens || 0),
      actualTokens: Number(call.actualTokens || 0),
      estimatedCostCny: Number(call.estimatedCostCny || 0),
      latencyMs: Number(call.latencyMs || 0),
    },
    at: call.completedAt || call.createdAt,
    order: 20000 + index,
    family: "model",
  }));
  candidates.sort((left, right) => {
    const timeDelta = (Date.parse(left.at || "") || 0) - (Date.parse(right.at || "") || 0);
    return timeDelta || left.order - right.order;
  });
  if (!candidates.length) {
    candidates.push({
      type: "trace.created",
      source: "trust-kernel",
      status: "ready",
      missionId,
      at: input.generatedAt || new Date().toISOString(),
      order: 0,
    });
  }
  const events = [];
  let previousHash = "";
  candidates.forEach((candidate) => {
    const event = traceEvent(candidate, previousHash);
    events.push(event);
    previousHash = event.hash;
  });
  const trace = {
    protocol: EXECUTION_TRACE_PROTOCOL,
    traceId: String(input.traceId || `trace_${digest({ missionId, first: events[0]?.at, count: events.length }).slice(0, 24)}`),
    missionId,
    generatedAt: String(input.generatedAt || new Date().toISOString()),
    rootHash: previousHash,
    events,
  };
  trace.integrity = verifyTraceIntegrity(trace);
  trace.secretAudit = {
    passed: scanSensitiveValues(trace).length === 0,
    findings: scanSensitiveValues(trace),
  };
  return trace;
}

function evidenceCheck(code, target, passed, evidence, remediation, blocking = true) {
  return { code, target, passed: passed === true, evidence: String(evidence || ""), remediation: String(remediation || ""), blocking };
}

function sideEffectReceiptValid(receipt = {}) {
  if (String(receipt.effect || "read") === "read") return true;
  return ["completed", "succeeded", "delivered"].includes(String(receipt.status || "").toLowerCase())
    && Boolean(receipt.receiptId || receipt.providerReceiptId || receipt.id)
    && receipt.outputSchemaValidated !== false;
}

function verifyEvidenceBundle(input = {}) {
  const manifest = input.manifest && typeof input.manifest === "object" ? input.manifest : {};
  const acceptanceReport = input.acceptanceReport && typeof input.acceptanceReport === "object" ? input.acceptanceReport : {};
  const trace = input.trace && typeof input.trace === "object" ? input.trace : null;
  const checks = [];
  checks.push(evidenceCheck(
    "MISSION_ACCEPTANCE_PASSED",
    "mission",
    input.requireAcceptance === false || acceptanceReport.passed === true,
    acceptanceReport.summary || acceptanceReport.status || "missing acceptance report",
    "Run independent QA and preserve explicit verdicts for every blocking criterion.",
  ));
  checks.push(evidenceCheck(
    "DELIVERABLE_MANIFEST_PASSED",
    "deliverable_manifest",
    manifest.verification?.passed === true,
    list(manifest.verification?.failureCodes).join(", ") || manifest.version || "missing manifest verification",
    "Materialize every planned deliverable and attach concrete, traceable evidence.",
  ));
  list(manifest.items).forEach((item) => {
    checks.push(evidenceCheck(
      "DELIVERABLE_ITEM_VERIFIED",
      item.id || item.title || "deliverable",
      item.status === "verified" && item.verification?.exists === true && item.verification?.contentValid !== false,
      item.verification?.summary || item.artifactPath || item.status || "missing evidence",
      "Rebuild the deliverable and repeat its deterministic and independent acceptance checks.",
    ));
    const files = list(item.files);
    if (files.length || item.artifactPath) {
      const nonEmpty = Number(item.artifactBytes || 0) > 0 || files.some((file) => Number(file.bytes || 0) > 0);
      checks.push(evidenceCheck(
        "DELIVERABLE_FILE_NONEMPTY",
        item.id || item.title || "deliverable",
        nonEmpty,
        `${Number(item.artifactBytes || 0)} artifact byte(s), ${files.length} file record(s)`,
        "Register a real non-empty file with size and checksum evidence.",
      ));
    }
  });
  list(manifest.capabilityEvidence).forEach((capability) => checks.push(evidenceCheck(
    "CAPABILITY_EXECUTION_VERIFIED",
    capability.id || "capability",
    capability.status === "completed" && capability.validated !== false && Boolean(capability.runId),
    capability.runId || capability.reason || capability.status || "missing capability run",
    "Execute the capability through the common runtime and retain its validated ToolRun.",
  )));
  list(input.externalReceipts).forEach((receipt) => checks.push(evidenceCheck(
    "SIDE_EFFECT_RECEIPT_VERIFIED",
    receipt.action || receipt.toolId || "external_action",
    sideEffectReceiptValid(receipt),
    receipt.receiptId || receipt.providerReceiptId || receipt.status || "missing provider receipt",
    "Reconcile the external provider receipt before retrying or claiming success.",
  )));
  if (input.requireTrace !== false) {
    const integrity = trace ? verifyTraceIntegrity(trace) : { passed: false, issues: [{ code: "TRACE_MISSING" }] };
    checks.push(evidenceCheck(
      "EXECUTION_TRACE_INTEGRITY_VERIFIED",
      "trace",
      integrity.passed,
      integrity.passed ? `${integrity.eventCount} chained event(s)` : integrity.issues.map((item) => item.code).join(", "),
      "Rebuild the trace from durable Mission, ToolRun and Model Gateway records.",
    ));
  }
  const failed = checks.filter((check) => check.blocking && !check.passed);
  return {
    protocol: EVIDENCE_VERIFIER_PROTOCOL,
    status: failed.length ? "rejected" : "verified",
    passed: failed.length === 0,
    checks,
    failed,
    score: checks.length ? Math.round((checks.filter((check) => check.passed).length / checks.length) * 100) : 0,
    generatedAt: String(input.generatedAt || new Date().toISOString()),
  };
}

function categoryScore(checks = []) {
  const entries = list(checks);
  if (!entries.length) return 100;
  return Math.round((entries.filter((item) => item.passed === true).length / entries.length) * 100);
}

function gradeTrustEvidence(input = {}) {
  const evidence = input.evidenceVerification || {};
  const trace = input.trace || {};
  const secretAudit = input.secretAudit || trace.secretAudit || { passed: true, findings: [] };
  const permissionDecisions = list(input.permissionDecisions);
  const regressionRuns = list(input.regressionRuns);
  const evidenceScore = categoryScore(evidence.checks);
  const traceScore = trace.integrity?.passed === true && trace.secretAudit?.passed !== false ? 100 : 0;
  const securityChecks = [
    { passed: secretAudit.passed === true || list(secretAudit.findings).length === 0 },
    ...permissionDecisions.map((decision) => ({ passed: !["blocked", "approval_required"].includes(decision.status) })),
  ];
  const securityScore = categoryScore(securityChecks);
  const regressionScore = regressionRuns.length ? categoryScore(regressionRuns) : 100;
  const score = Math.round(evidenceScore * 0.5 + traceScore * 0.2 + securityScore * 0.2 + regressionScore * 0.1);
  const hardFailures = [
    ...(evidence.passed === false ? ["EVIDENCE_VERIFICATION_FAILED"] : []),
    ...(trace.integrity?.passed === false ? ["TRACE_INTEGRITY_FAILED"] : []),
    ...(list(secretAudit.findings).length ? ["SECRET_LEAK_DETECTED"] : []),
    ...(permissionDecisions.some((decision) => decision.status === "blocked") ? ["PERMISSION_POLICY_BLOCKED"] : []),
    ...(regressionRuns.some((run) => run.blocking !== false && run.passed !== true) ? ["REGRESSION_GATE_FAILED"] : []),
  ];
  const threshold = Math.max(0, Math.min(100, Number(input.minimumScore || 90)));
  return {
    protocol: AUTO_GRADER_PROTOCOL,
    status: hardFailures.length || score < threshold ? "failed" : "passed",
    passed: hardFailures.length === 0 && score >= threshold,
    score,
    minimumScore: threshold,
    categoryScores: { evidence: evidenceScore, trace: traceScore, security: securityScore, regressions: regressionScore },
    hardFailures: unique(hardFailures),
    generatedAt: String(input.generatedAt || new Date().toISOString()),
  };
}

function normalizePermission(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
}

function highestRisk(permissions = [], declaredRisk = "") {
  let risk = RISK_ORDER[String(declaredRisk || "").toLowerCase()] === undefined ? "low" : String(declaredRisk).toLowerCase();
  unique(permissions).map(normalizePermission).forEach((permission) => {
    const candidate = PERMISSION_RISK[permission] || "medium";
    if (RISK_ORDER[candidate] > RISK_ORDER[risk]) risk = candidate;
  });
  return risk;
}

function pathWithin(candidate = "", root = "") {
  const resolvedCandidate = path.resolve(String(candidate || ""));
  const resolvedRoot = path.resolve(String(root || ""));
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`);
}

function evaluatePermissionRequest(input = {}) {
  const permissions = unique(input.permissions).map(normalizePermission).filter(Boolean);
  const deniedPermissions = new Set(unique(input.policy?.deniedPermissions).map(normalizePermission));
  const requestedPaths = unique(input.resourceScopes?.paths || input.requestedPaths);
  const allowedRoots = unique(input.resourceScopes?.allowedRoots || input.allowedRoots);
  const approval = input.approval && typeof input.approval === "object" ? input.approval : {};
  const mode = ["request", "delegate", "full_access", "custom"].includes(String(input.policy?.mode || input.approvalMode || "").toLowerCase())
    ? String(input.policy?.mode || input.approvalMode).toLowerCase()
    : "request";
  const issues = [];
  permissions.filter((permission) => deniedPermissions.has(permission)).forEach((permission) => issues.push({
    code: "PERMISSION_EXPLICITLY_DENIED",
    permission,
  }));
  if (input.pluginAudit && input.pluginAudit.status !== "ready" && input.pluginAudit.status !== "passed") {
    issues.push({ code: "PLUGIN_SECURITY_AUDIT_BLOCKED", status: input.pluginAudit.status || "blocked" });
  }
  if (requestedPaths.length && !allowedRoots.length) {
    issues.push({ code: "SANDBOX_ALLOWED_ROOT_REQUIRED" });
  }
  requestedPaths.forEach((candidate) => {
    if (allowedRoots.length && !allowedRoots.some((root) => pathWithin(candidate, root))) {
      issues.push({ code: "SANDBOX_PATH_ESCAPE", path: path.resolve(candidate) });
    }
  });
  const riskLevel = highestRisk(permissions, input.riskLevel);
  const explicitApprovalRequired = ["high", "critical"].includes(riskLevel)
    || (riskLevel === "medium" && mode === "request")
    || input.requiresApproval === true;
  const grantedPermissions = new Set(unique(approval.grantedPermissions).map(normalizePermission));
  const approvalCoversRequest = approval.status === "approved"
    && (!grantedPermissions.size || permissions.every((permission) => grantedPermissions.has(permission)));
  let status = "approved";
  let code = "PERMISSION_POLICY_APPROVED";
  if (issues.length) {
    status = "blocked";
    code = issues[0].code;
  } else if (explicitApprovalRequired && !approvalCoversRequest) {
    status = "approval_required";
    code = "EXPLICIT_APPROVAL_REQUIRED";
  }
  return {
    protocol: PERMISSION_DECISION_PROTOCOL,
    status,
    code,
    riskLevel,
    permissions,
    approvalMode: mode,
    explicitApprovalRequired,
    approvalRecordRef: approvalCoversRequest ? String(approval.id || approval.recordRef || "legacy_approval") : "",
    resourceScopes: {
      requestedPaths: requestedPaths.map((candidate) => path.resolve(candidate)),
      allowedRoots: allowedRoots.map((root) => path.resolve(root)),
    },
    issues,
    decidedAt: String(input.decidedAt || new Date().toISOString()),
  };
}

function metric(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function evaluateCanary(input = {}) {
  const mode = input.mode === "canary" ? "canary" : "shadow";
  const baseline = input.baseline || {};
  const candidate = input.candidate || {};
  const thresholds = {
    minimumSamples: mode === "canary" ? 20 : 1,
    maximumSuccessRateDrop: 0.03,
    maximumFalseSuccessRate: 0.005,
    maximumStateConflictRate: 0.005,
    maximumLatencyRatio: 1.5,
    maximumCostRatio: 1.5,
    ...(input.thresholds || {}),
  };
  const checks = [];
  const add = (code, passed, evidence) => checks.push({ code, passed: passed === true, evidence });
  add("CANARY_SAMPLE_SIZE", metric(candidate.sampleCount) >= thresholds.minimumSamples, `${metric(candidate.sampleCount)}/${thresholds.minimumSamples}`);
  add("CANARY_SUCCESS_RATE", metric(candidate.successRate) + thresholds.maximumSuccessRateDrop >= metric(baseline.successRate), `${metric(candidate.successRate)} vs ${metric(baseline.successRate)}`);
  add("CANARY_FALSE_SUCCESS_RATE", metric(candidate.falseSuccessRate) <= thresholds.maximumFalseSuccessRate, String(metric(candidate.falseSuccessRate)));
  add("CANARY_STATE_CONSISTENCY", metric(candidate.stateConflictRate) <= thresholds.maximumStateConflictRate, String(metric(candidate.stateConflictRate)));
  add("CANARY_SECRET_SAFETY", metric(candidate.secretLeakCount) === 0, String(metric(candidate.secretLeakCount)));
  if (metric(baseline.p95LatencyMs) > 0 && metric(candidate.p95LatencyMs) > 0) {
    add("CANARY_LATENCY_BUDGET", metric(candidate.p95LatencyMs) / metric(baseline.p95LatencyMs) <= thresholds.maximumLatencyRatio, `${metric(candidate.p95LatencyMs)}ms/${metric(baseline.p95LatencyMs)}ms`);
  }
  if (metric(baseline.averageCostCny) > 0 && metric(candidate.averageCostCny) > 0) {
    add("CANARY_COST_BUDGET", metric(candidate.averageCostCny) / metric(baseline.averageCostCny) <= thresholds.maximumCostRatio, `${metric(candidate.averageCostCny)}/${metric(baseline.averageCostCny)}`);
  }
  if (mode === "shadow") add("SHADOW_HAS_NO_EXTERNAL_WRITES", metric(candidate.externalWriteCount) === 0, String(metric(candidate.externalWriteCount)));
  const failed = checks.filter((check) => !check.passed);
  return {
    protocol: CANARY_PROTOCOL,
    mode,
    status: failed.length ? "failed" : "passed",
    passed: failed.length === 0,
    baseline,
    candidate,
    thresholds,
    checks,
    failed,
    evaluatedAt: String(input.evaluatedAt || new Date().toISOString()),
  };
}

function buildReleaseGate(input = {}) {
  const checks = [];
  const add = (code, passed, evidence) => checks.push({ code, passed: passed === true, evidence: String(evidence || ""), blocking: true });
  if (input.trustAssessment) add("MISSION_TRUST_ASSESSMENT", input.trustAssessment.passed === true, input.trustAssessment.status);
  if (input.evidenceVerification) add("EVIDENCE_VERIFIER", input.evidenceVerification.passed === true, input.evidenceVerification.status);
  if (input.grader) add("AUTO_GRADER", input.grader.passed === true, `${input.grader.score}/${input.grader.minimumScore}`);
  const regressions = list(input.regressions || input.regressionRuns);
  if (input.regressionRequired !== false) {
    add("REQUIRED_REGRESSIONS", regressions.length > 0 && regressions.every((run) => run.passed === true), `${regressions.filter((run) => run.passed).length}/${regressions.length}`);
  }
  const secretAudit = input.secretAudit || { findings: [] };
  add("SECRET_SCAN", list(secretAudit.findings || secretAudit.plaintextFindings).length === 0, `${list(secretAudit.findings || secretAudit.plaintextFindings).length} finding(s)`);
  const pluginAudits = list(input.pluginAudits);
  if (input.pluginAuditRequired === true || pluginAudits.length) {
    add("PLUGIN_SECURITY_AUDIT", pluginAudits.length > 0 && pluginAudits.every((audit) => ["ready", "passed"].includes(audit.status)), `${pluginAudits.filter((audit) => ["ready", "passed"].includes(audit.status)).length}/${pluginAudits.length}`);
  }
  if (input.canaryRequired !== false) add("SHADOW_CANARY", input.canary?.passed === true, input.canary?.status || "missing");
  const failed = checks.filter((check) => check.blocking && !check.passed);
  return {
    protocol: RELEASE_GATE_PROTOCOL,
    status: failed.length ? "blocked" : "passed",
    passed: failed.length === 0,
    checks,
    failed,
    generatedAt: String(input.generatedAt || new Date().toISOString()),
  };
}

function buildTrustAssessment(input = {}) {
  const trace = input.trace || buildExecutionTrace(input.traceInput || {});
  const evidenceVerification = input.evidenceVerification || verifyEvidenceBundle({
    manifest: input.manifest,
    acceptanceReport: input.acceptanceReport,
    trace,
    externalReceipts: input.externalReceipts,
    requireAcceptance: input.requireAcceptance,
    requireTrace: input.requireTrace,
    generatedAt: input.generatedAt,
  });
  const traceSecretFindings = Array.isArray(trace.secretAudit?.findings)
    ? trace.secretAudit.findings
    : scanSensitiveValues({ events: trace.events, missionId: trace.missionId, rootHash: trace.rootHash });
  const secretAudit = input.secretAudit || {
    passed: traceSecretFindings.length === 0,
    findings: traceSecretFindings,
  };
  const grader = input.grader || gradeTrustEvidence({
    evidenceVerification,
    trace,
    secretAudit,
    permissionDecisions: input.permissionDecisions,
    regressionRuns: input.regressionRuns,
    minimumScore: input.minimumScore,
    generatedAt: input.generatedAt,
  });
  const releaseGate = buildReleaseGate({
    evidenceVerification,
    grader,
    secretAudit,
    regressionRequired: false,
    canaryRequired: false,
    generatedAt: input.generatedAt,
  });
  const assessment = {
    protocol: TRUST_ASSESSMENT_PROTOCOL,
    status: releaseGate.passed ? "trusted" : "blocked",
    passed: releaseGate.passed,
    evidenceVerification,
    trace,
    secretAudit,
    grader,
    releaseGate,
    generatedAt: String(input.generatedAt || new Date().toISOString()),
  };
  assessment.digest = digest({
    protocol: assessment.protocol,
    evidence: evidenceVerification,
    traceRootHash: trace.rootHash,
    grader,
    releaseGate,
  });
  return assessment;
}

module.exports = {
  AUTO_GRADER_PROTOCOL,
  CANARY_PROTOCOL,
  EVIDENCE_VERIFIER_PROTOCOL,
  EXECUTION_TRACE_PROTOCOL,
  PERMISSION_DECISION_PROTOCOL,
  RELEASE_GATE_PROTOCOL,
  TRUST_ASSESSMENT_PROTOCOL,
  buildExecutionTrace,
  buildReleaseGate,
  buildTrustAssessment,
  evaluateCanary,
  evaluatePermissionRequest,
  gradeTrustEvidence,
  redactSensitiveString,
  redactTracePayload,
  scanSensitiveValues,
  verifyEvidenceBundle,
  verifyTraceIntegrity,
};
