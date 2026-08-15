const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  acquireMissionWorkspaceLease,
  checkpointMissionExecution,
  createFileReceiptStore,
  createToolInvocationEnvelope,
  ensureMissionWorkspace,
  failMissionExecution,
  listRecoverableMissionWorkspaces,
  markMissionExecutionRunning,
  queueMissionExecution,
  releaseMissionWorkspaceLease,
} = require("../packages/durable-execution-kernel");
const { executeToolWithPolicy } = require("../packages/universal-agent-runtime");
const { protectSecrets, resolveSecretsWithAudit } = require("../packages/local-secret-store");

async function main() {
  const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-durable-kernel-"));
  const fixtureCredential = ["credential", "value"].join("-");
  const persistedTokenFixture = ["must", "not", "be", "persisted"].join("-");
  const receiptTokenFixture = ["never", "persist", "this"].join("-");
  const missionRoot = path.join(outputRoot, "mission_restart_demo");
  const workspace = ensureMissionWorkspace({
    rootDir: missionRoot,
    accountId: "local_account",
    missionId: "mission_restart",
    executionId: "work_exec_mission_restart",
  });
  assert.equal(workspace.protocol, "lamboo.mission-workspace.v1");
  assert(fs.existsSync(workspace.paths.workspaceFile));

  const queued = queueMissionExecution(workspace, { maxAttempts: 3 });
  assert.equal(queued.status, "queued");
  const lease = acquireMissionWorkspaceLease(workspace, { ownerId: "desktop_a", ttlMs: 5000 });
  assert.equal(lease.acquired, true);
  markMissionExecutionRunning(workspace, { ownerId: "desktop_a" });
  const checkpoint = checkpointMissionExecution(workspace, {
    sequence: 1,
    status: "running",
    workPackageId: "wp_code",
    workPackageStatus: "done",
    completedWorkPackageIds: ["wp_code"],
    credentialRefs: ["secret_ref_only"],
    metadata: { accessToken: persistedTokenFixture },
  });
  assert.equal(checkpoint.metadata.accessToken, "<redacted>");
  assert.equal(listRecoverableMissionWorkspaces(outputRoot).length, 0, "an active lease must suppress duplicate recovery");
  releaseMissionWorkspaceLease(workspace, lease);
  assert.equal(listRecoverableMissionWorkspaces(outputRoot).length, 1, "a running checkpoint without an active lease must be recoverable");

  const browserInvocation = createToolInvocationEnvelope({
    descriptor: { id: "browser_tool", permissions: ["browser_automation"] },
    input: { missionId: "mission_restart", action: "navigate", url: "https://example.com" },
  });
  const terminalInvocation = createToolInvocationEnvelope({
    descriptor: { id: "terminal_tool", permissions: ["shell_exec"] },
    input: { missionId: "mission_restart", action: "exec", command: "node --version" },
  });
  const fileInvocation = createToolInvocationEnvelope({
    descriptor: { id: "file_tool", permissions: ["filesystem_write"] },
    input: { missionId: "mission_restart", action: "write", path: "artifact.txt" },
  });
  assert.equal(browserInvocation.family, "browser");
  assert.equal(terminalInvocation.family, "terminal");
  assert.equal(fileInvocation.family, "file");
  assert.equal(fileInvocation.protocol, "lamboo.tool-invocation.v1");

  const receiptStore = createFileReceiptStore(workspace);
  let providerCalls = 0;
  const firstWrite = await executeToolWithPolicy({
    descriptor: { id: "provider_write", permissions: ["network_write"], idempotent: true },
    input: { missionId: "mission_restart", action: "publish", idempotent: true, idempotencyKey: "publish-once" },
    tenant: { accountId: "account_restart", workspaceId: "workspace_restart", organizationId: "organization_restart" },
    approval: { status: "approved" },
    receiptStore,
    execute: async () => {
      providerCalls += 1;
      return { id: "provider_receipt_1", status: "published", accessToken: receiptTokenFixture };
    },
  });
  assert.equal(firstWrite.status, "completed");
  assert(firstWrite.contract.receiptId);
  const secondWrite = await executeToolWithPolicy({
    descriptor: { id: "provider_write", permissions: ["network_write"], idempotent: true },
    input: { missionId: "mission_restart", action: "publish", idempotent: true, idempotencyKey: "publish-once" },
    tenant: { accountId: "account_restart", workspaceId: "workspace_restart", organizationId: "organization_restart" },
    approval: { status: "approved" },
    receiptStore,
    execute: async () => {
      providerCalls += 1;
      return { status: "duplicated" };
    },
  });
  assert.equal(secondWrite.code, "TOOL_RESULT_REUSED_FROM_DURABLE_RECEIPT");
  assert.equal(providerCalls, 1, "a completed external receipt must prevent a duplicate provider call after restart");
  assert.equal(secondWrite.output.accessToken, "<redacted>");
  assert.deepEqual(secondWrite.contract.tenant, {
    accountId: "account_restart",
    workspaceId: "workspace_restart",
    organizationId: "organization_restart",
  }, "a reused durable receipt must preserve tenant scope in the ToolRun invocation contract");

  const uncertainEnvelope = createToolInvocationEnvelope({
    descriptor: { id: "provider_write", permissions: ["network_write"] },
    input: { missionId: "mission_restart", action: "send", idempotencyKey: "uncertain-send" },
    idempotencyKey: "uncertain-send",
  });
  receiptStore.begin(uncertainEnvelope);
  let uncertainCalls = 0;
  const uncertainRetry = await executeToolWithPolicy({
    descriptor: { id: "provider_write", permissions: ["network_write"] },
    input: { missionId: "mission_restart", action: "send", idempotencyKey: "uncertain-send" },
    approval: { status: "approved" },
    receiptStore,
    execute: async () => {
      uncertainCalls += 1;
      return { status: "sent" };
    },
  });
  assert.equal(uncertainRetry.code, "TOOL_SIDE_EFFECT_RECONCILIATION_REQUIRED");
  assert.equal(uncertainCalls, 0, "an uncertain external write must be reconciled instead of blindly retried");

  let ambiguousProviderCalls = 0;
  const ambiguousWrite = await executeToolWithPolicy({
    descriptor: { id: "non_idempotent_provider_write", permissions: ["network_write"] },
    input: { missionId: "mission_restart", action: "send", idempotencyKey: "ambiguous-provider-send" },
    approval: { status: "approved" },
    receiptStore,
    maxAttempts: 3,
    execute: async () => {
      ambiguousProviderCalls += 1;
      const error = new Error("provider connection disappeared after submission");
      error.statusCode = 503;
      throw error;
    },
  });
  assert.equal(ambiguousWrite.contract.requestedMaxAttempts, 3);
  assert.equal(ambiguousWrite.contract.maxAttempts, 1, "non-idempotent writes must not be blindly retried even when the generic retry budget is larger");
  assert.equal(ambiguousProviderCalls, 1);
  assert.equal(ambiguousWrite.contract.reconciliationRequired, true);

  const configFailure = failMissionExecution(workspace, Object.assign(new Error("OAuth token expired"), {
    code: "TOKEN_EXPIRED",
    statusCode: 401,
  }));
  assert.equal(configFailure.status, "waiting_config");
  assert.equal(configFailure.recovery.action, "restore_credential_and_resume_original_mission");
  assert.equal(configFailure.recovery.checkpointPreserved, true);

  const vaultRoot = path.join(outputRoot, "vault");
  const protectedValue = protectSecrets({ integrations: { demo: { accessToken: fixtureCredential } } }, { baseDir: vaultRoot, scope: "test" });
  const healthy = resolveSecretsWithAudit(protectedValue, { baseDir: vaultRoot });
  assert.equal(healthy.audit.status, "healthy");
  assert.equal(healthy.value.integrations.demo.accessToken, fixtureCredential);
  fs.unlinkSync(path.join(vaultRoot, "local-secret-vault.json"));
  const missing = resolveSecretsWithAudit(protectedValue, { baseDir: vaultRoot });
  assert.equal(missing.audit.status, "needs_recovery");
  assert.equal(missing.value.integrations.demo.accessToken, "");
  assert.equal(JSON.stringify(missing.audit).includes(fixtureCredential), false);

  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(serverSource, /enqueueBackgroundMissionExecution/);
  assert.match(serverSource, /resumeRecoverableWorkflowExecutions\(startupData, \{ background: true \}\)/);
  assert.match(serverSource, /persistBackgroundMissionSnapshot/);
  assert.match(serverSource, /createFileReceiptStore\(durableMissionWorkspace/);

  const runtimeDataRoot = path.join(outputRoot, "background-runtime-data");
  process.env.LAMBOO_DATA_DIR = runtimeDataRoot;
  process.env.LAMBOO_RUNTIME_STATE_DIR = runtimeDataRoot;
  process.env.LAMBOO_RUNTIME_DATA_FILE = path.join(runtimeDataRoot, "workflow-data.json");
  process.env.CODEX_OUTPUT_ROOT = path.join(outputRoot, "background-output");
  process.env.WORKFLOW_POSTGRES_SYNC = "0";
  const {
    createMissionShellFromPlan,
    enqueueBackgroundMissionExecution,
    loadData,
    normalizeMissionPlan,
    resumeRecoverableWorkflowExecutions,
    saveData,
  } = require("../server");
  const backgroundPlan = normalizeMissionPlan({
    id: "plan_background_execution",
    missionTitle: "Background execution regression",
    missionType: "operational_plan",
    understanding: "Run one work package without holding the request open.",
    tasks: [{
      id: "background_task",
      stageKey: "code",
      goal: "Produce a durable background result",
      expectedOutput: "A text result",
      acceptanceCriteria: ["Result exists"],
      dependsOn: [],
      requiredCapabilities: ["backend_development"],
      outputContract: { type: "structured_text", formats: ["text"], artifactRequired: false },
      acceptanceContract: { criteria: ["Result exists"], evidenceRequired: ["artifact"], maxReworkAttempts: 0 },
    }],
    deliverables: [],
  });
  backgroundPlan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const backgroundMission = createMissionShellFromPlan("Run in background", backgroundPlan);
  backgroundMission.status = "queued";
  const backgroundData = loadData();
  backgroundData.missions = [backgroundMission];
  backgroundData.organizationRuns = [];
  backgroundData.agentRuns = [];
  saveData(backgroundData);
  const accepted = enqueueBackgroundMissionExecution(backgroundData, 0, {
    executionOwnerId: "background_regression",
    maxConcurrency: 1,
    packageExecutor: async ({ node }) => ({ id: `artifact_${node.id}`, title: node.id, summary: "background complete", result: "done" }),
    packageAcceptor: async () => ({ passed: true, status: "accepted", failed: [] }),
  });
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.job.background, true);
  assert.equal(accepted.job.status, "queued");
  const deadline = Date.now() + 5000;
  let persistedMission = null;
  while (Date.now() < deadline) {
    persistedMission = loadData().missions.find((item) => item.id === backgroundMission.id) || null;
    if (persistedMission?.workPackageExecution?.status === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(persistedMission?.workPackageExecution?.status, "completed", "background execution must persist completion without holding the caller open");
  assert.equal(persistedMission?.lifecycle?.status, "completed");

  const restartMission = createMissionShellFromPlan("Recover after desktop restart", {
    ...backgroundPlan,
    id: "plan_restart_recovery",
    missionTitle: "Desktop restart recovery regression",
  });
  restartMission.status = "queued";
  restartMission.outputDir = path.join(process.env.CODEX_OUTPUT_ROOT, `${restartMission.id}_restart-recovery`);
  const restartExecutionId = `work_exec_${restartMission.id}`;
  restartMission.workPackageExecution = { executionId: restartExecutionId, status: "queued", background: true };
  const restartWorkspace = ensureMissionWorkspace({
    rootDir: restartMission.outputDir,
    accountId: "local_account",
    missionId: restartMission.id,
    executionId: restartExecutionId,
  });
  queueMissionExecution(restartWorkspace, { status: "queued", reason: "simulated_desktop_exit" });
  const restartData = loadData();
  restartData.missions.unshift(restartMission);
  saveData(restartData);
  const recovery = await resumeRecoverableWorkflowExecutions(restartData, {
    background: true,
    outputRoot: process.env.CODEX_OUTPUT_ROOT,
    packageExecutor: async ({ node }) => ({ id: `artifact_${node.id}`, title: node.id, summary: "restart recovery complete", result: "done" }),
    packageAcceptor: async () => ({ passed: true, status: "accepted", failed: [] }),
  });
  assert(recovery.resumed.some((item) => item.missionId === restartMission.id && item.background === true));
  const recoveryDeadline = Date.now() + 5000;
  let recoveredMission = null;
  while (Date.now() < recoveryDeadline) {
    recoveredMission = loadData().missions.find((item) => item.id === restartMission.id) || null;
    if (recoveredMission?.workPackageExecution?.status === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(recoveredMission?.workPackageExecution?.status, "completed", "a queued local Mission must resume from disk after a simulated desktop restart");

  console.log("durable execution kernel regression check passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
