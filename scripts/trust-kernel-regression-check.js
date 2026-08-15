const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");

const {
  buildExecutionTrace,
  buildReleaseGate,
  buildTrustAssessment,
  evaluateCanary,
  evaluatePermissionRequest,
  gradeTrustEvidence,
  redactTracePayload,
  scanSensitiveValues,
  verifyEvidenceBundle,
  verifyTraceIntegrity,
} = require("../packages/trust-kernel");
const { executeToolWithPolicy } = require("../packages/universal-agent-runtime");
const { buildSecretAudit, redactSecrets } = require("../packages/local-secret-store");

const generatedAt = "2026-08-14T00:00:00.000Z";

function trustedManifest() {
  return {
    version: "mission-deliverable-manifest.v1",
    missionId: "mission_trust",
    items: [{
      id: "owner_report",
      type: "markdown",
      title: "老板报告",
      status: "verified",
      artifactPath: "/tmp/owner-report.md",
      artifactBytes: 256,
      files: [],
      verification: { exists: true, contentValid: true, traceable: true, manifestPresent: true, summary: "256 bytes" },
    }],
    capabilityEvidence: [{ id: "document_office", status: "completed", validated: true, runId: "tool_run_document" }],
    verification: { passed: true, failureCodes: [] },
  };
}

function testSecretRedaction() {
  const vercelToken = ["vcp", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("_");
  const providerToken = ["sk", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("_");
  const raw = {
    message: `Deploy with ${vercelToken} and ${providerToken}`,
    nested: { accessToken: vercelToken },
  };
  const redacted = redactTracePayload(raw);
  assert.equal(scanSensitiveValues(redacted).length, 0);
  assert.match(redacted.message, /<redacted:vercel_token>/);
  assert.equal(redacted.nested.accessToken, "<configured>");
  const localRedacted = redactSecrets(raw);
  assert.equal(buildSecretAudit(localRedacted).plaintextFindings.length, 0);
  assert.match(localRedacted.message, /<redacted:provider_token>/);
  return { trustFindings: scanSensitiveValues(redacted).length, localFindings: buildSecretAudit(localRedacted).plaintextFindings.length };
}

function testTraceAndEvidence() {
  const trace = buildExecutionTrace({
    missionId: "mission_trust",
    generatedAt,
    events: [
      { id: "evt_1", type: "mission.executing", status: "executing", source: "executor", at: "2026-08-14T00:00:01.000Z" },
      { id: "evt_2", type: "mission.verifying", status: "verifying", source: "qa", evidenceRefs: ["toolrun://tool_run_document"], at: "2026-08-14T00:00:02.000Z" },
    ],
    toolRuns: [{
      id: "tool_run_document",
      missionId: "mission_trust",
      tool: "skill:document_office:execute",
      status: "completed",
      invocation: { idempotencyKey: "stable-key", effect: "read", outputSchemaValidated: true },
      createdAt: "2026-08-14T00:00:01.500Z",
    }],
    modelCalls: [{
      id: "model_1",
      missionId: "mission_trust",
      provider: "deepseek",
      model: "deepseek-chat",
      routeTier: "deep",
      promptRef: { id: "worker.qa", version: "2.0.0" },
      createdAt: "2026-08-14T00:00:01.800Z",
    }],
  });
  assert.equal(trace.protocol, "lamboo.execution-trace.v1");
  assert.equal(trace.integrity.passed, true);
  assert.equal(trace.secretAudit.passed, true);
  assert.equal(trace.events.length, 4);
  const tampered = JSON.parse(JSON.stringify(trace));
  tampered.events[1].status = "failed";
  assert.equal(verifyTraceIntegrity(tampered).passed, false);

  const evidence = verifyEvidenceBundle({
    manifest: trustedManifest(),
    acceptanceReport: { passed: true, status: "accepted", summary: "All acceptance checks passed." },
    trace,
    generatedAt,
  });
  assert.equal(evidence.passed, true);
  assert.equal(evidence.score, 100);
  const missingReceipt = verifyEvidenceBundle({
    manifest: trustedManifest(),
    acceptanceReport: { passed: true },
    trace,
    externalReceipts: [{ effect: "write", action: "deploy", status: "completed" }],
  });
  assert.equal(missingReceipt.passed, false);
  assert(missingReceipt.failed.some((check) => check.code === "SIDE_EFFECT_RECEIPT_VERIFIED"));
  return { traceEvents: trace.events.length, evidenceScore: evidence.score };
}

async function testPermissions() {
  const read = evaluatePermissionRequest({ permissions: ["filesystem_read"], approvalMode: "delegate" });
  assert.equal(read.status, "approved");
  const missionArtifactWrite = evaluatePermissionRequest({
    permissions: ["mission_artifact_write"],
    approvalMode: "request",
  });
  assert.equal(missionArtifactWrite.status, "approved");
  assert.equal(missionArtifactWrite.riskLevel, "low");
  const broadFilesystemWrite = evaluatePermissionRequest({
    permissions: ["filesystem_write"],
    approvalMode: "delegate",
  });
  assert.equal(broadFilesystemWrite.status, "approval_required");
  assert.equal(broadFilesystemWrite.riskLevel, "high");
  const shell = evaluatePermissionRequest({ permissions: ["shell_exec"], approvalMode: "full_access" });
  assert.equal(shell.status, "approval_required", "high-risk permissions always require an explicit scoped approval");
  const approved = evaluatePermissionRequest({
    permissions: ["shell_exec"],
    approvalMode: "request",
    approval: { id: "approval_shell", status: "approved", grantedPermissions: ["shell_exec"] },
  });
  assert.equal(approved.status, "approved");
  assert.equal(approved.approvalRecordRef, "approval_shell");
  const sandboxRoot = path.join(os.tmpdir(), "lamboo-trust-sandbox");
  const escaped = evaluatePermissionRequest({
    permissions: ["filesystem_write"],
    requestedPaths: [path.resolve(sandboxRoot, "..", "escaped.txt")],
    allowedRoots: [sandboxRoot],
    approval: { status: "approved" },
  });
  assert.equal(escaped.status, "blocked");
  assert.equal(escaped.code, "SANDBOX_PATH_ESCAPE");

  const policyBlocked = await executeToolWithPolicy({
    descriptor: { id: "shell_tool", permissions: ["shell_exec"], inputSchema: { type: "object" }, outputSchema: { type: "object" } },
    input: {},
    execute: async () => ({ ok: true }),
  });
  assert.equal(policyBlocked.status, "approval_required");
  assert.equal(policyBlocked.contract.permissionDecision.protocol, "lamboo.permission-decision.v1");
  const policyApproved = await executeToolWithPolicy({
    descriptor: { id: "shell_tool", permissions: ["shell_exec"], inputSchema: { type: "object" }, outputSchema: { type: "object" } },
    input: {},
    approval: { id: "approval_runtime", status: "approved" },
    execute: async () => ({ ok: true }),
  });
  assert.equal(policyApproved.status, "completed");
  return {
    read: read.status,
    missionArtifactWrite: missionArtifactWrite.status,
    broadFilesystemWrite: broadFilesystemWrite.status,
    highRisk: shell.status,
    escaped: escaped.status,
  };
}

function testGraderAndAssessment() {
  const trace = buildExecutionTrace({
    missionId: "mission_trust",
    generatedAt,
    events: [{ id: "evt", type: "mission.verifying", status: "verifying", at: generatedAt }],
  });
  const assessment = buildTrustAssessment({
    manifest: trustedManifest(),
    acceptanceReport: { passed: true, status: "accepted", summary: "passed" },
    trace,
    generatedAt,
  });
  assert.equal(assessment.passed, true);
  assert.equal(assessment.grader.score, 100);
  assert.equal(assessment.releaseGate.passed, true);
  const failedGrade = gradeTrustEvidence({
    evidenceVerification: { passed: false, checks: [{ passed: false }] },
    trace,
    secretAudit: { passed: true, findings: [] },
  });
  assert.equal(failedGrade.passed, false);
  assert(failedGrade.hardFailures.includes("EVIDENCE_VERIFICATION_FAILED"));
  return { score: assessment.grader.score, digest: assessment.digest.slice(0, 16) };
}

function testShadowCanaryAndRelease() {
  const canary = evaluateCanary({
    mode: "shadow",
    baseline: { successRate: 0.98, p95LatencyMs: 2000, averageCostCny: 0.08 },
    candidate: {
      sampleCount: 24,
      successRate: 0.99,
      falseSuccessRate: 0,
      stateConflictRate: 0,
      secretLeakCount: 0,
      externalWriteCount: 0,
      p95LatencyMs: 2100,
      averageCostCny: 0.08,
    },
    evaluatedAt: generatedAt,
  });
  assert.equal(canary.passed, true);
  const unsafeCanary = evaluateCanary({
    mode: "shadow",
    baseline: { successRate: 0.98 },
    candidate: { sampleCount: 24, successRate: 0.99, falseSuccessRate: 0.1, secretLeakCount: 1, externalWriteCount: 1 },
  });
  assert.equal(unsafeCanary.passed, false);
  const release = buildReleaseGate({
    regressions: [{ id: "real_user_demands", passed: true }, { id: "platform_safety", passed: true }],
    secretAudit: { findings: [] },
    pluginAudits: [{ id: "plugin_sdk", status: "passed" }],
    pluginAuditRequired: true,
    canary,
    generatedAt,
  });
  assert.equal(release.passed, true);
  const blockedRelease = buildReleaseGate({
    regressions: [{ id: "real_user_demands", passed: true }],
    secretAudit: { findings: [] },
    pluginAudits: [{ id: "unsafe_plugin", status: "blocked" }],
    pluginAuditRequired: true,
    canary,
  });
  assert.equal(blockedRelease.passed, false);
  return { canaryChecks: canary.checks.length, releaseChecks: release.checks.length };
}

(async () => {
  const result = {
    secrets: testSecretRedaction(),
    evidence: testTraceAndEvidence(),
    permissions: await testPermissions(),
    grader: testGraderAndAssessment(),
    release: testShadowCanaryAndRelease(),
  };
  console.log(JSON.stringify({ status: "passed", ...result }, null, 2));
})().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
