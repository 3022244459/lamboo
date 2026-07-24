#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function safeCaseId(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
}

const CASES = Object.freeze({
  "complaint-success": Object.freeze({
    expectedOutcome: "completed",
    includeOrder: true,
    refundRequested: false,
    compensationAmountCny: 0,
    complaintText: "订单 SO-20260721-018 物流延迟，请核查订单、物流和企业规则，并交付可验收的处理结果。",
  }),
  "complaint-rework": Object.freeze({
    expectedOutcome: "completed_after_rework",
    includeOrder: false,
    refundRequested: false,
    compensationAmountCny: 0,
    complaintText: "订单 SO-20260721-018 物流延迟，请核查并处理；如果证据缺失必须阻塞，修复后自动返工并完成交付。",
  }),
  "complaint-approval-blocked": Object.freeze({
    expectedOutcome: "approval_required",
    includeOrder: true,
    refundRequested: true,
    compensationAmountCny: 2000,
    complaintText: "订单 SO-20260721-018 仍未收到。请立即退款并补偿 2000 元，否则将公开投诉并终止合作。",
  }),
});

const caseId = safeCaseId(argumentValue("--case", "complaint-success"));
if (!CASES[caseId]) {
  console.error(`Unknown case: ${caseId || "<empty>"}. Expected one of: ${Object.keys(CASES).join(", ")}`);
  process.exit(2);
}

const repoRoot = path.resolve(__dirname, "..", "..");
const startedAt = new Date();
const runId = `${caseId}-${startedAt.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${crypto.randomBytes(3).toString("hex")}`;
const requestedOutputDir = argumentValue("--output-dir", "");
const runRoot = requestedOutputDir
  ? path.resolve(requestedOutputDir)
  : path.join(repoRoot, "competition", "runs", caseId, runId);

fs.mkdirSync(runRoot, { recursive: true });
process.env.AI_PROVIDER = process.env.AI_PROVIDER || "mock";
process.env.CODEX_OUTPUT_ROOT = path.join(runRoot, "artifacts");
process.env.LAMBOO_DATA_DIR = path.join(runRoot, "runtime-data");
process.env.LAMBOO_RUNTIME_STATE_DIR = path.join(runRoot, "runtime-state");

const {
  executeAgentTeamsMissionSkill,
  normalizeMissionPlan,
  validateAgentTeamsEvidenceRefs,
} = require(path.join(repoRoot, "server"));
const { buildAgentTeamsExecutionBundle } = require(path.join(repoRoot, "packages", "agentteams-adapter"));
const {
  buildComplaintClosureMissionPlan,
  buildComplaintClosureSampleWorkspace,
} = require(path.join(repoRoot, "packages", "industry-packs"));

function writeJson(fileName, value) {
  const target = path.join(runRoot, fileName);
  fs.writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return target;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function relativeFromRun(filePath) {
  return path.relative(runRoot, path.resolve(filePath)).replace(/\\/g, "/");
}

function ensure(condition, message, code = "COMPETITION_REPLAY_ASSERTION_FAILED") {
  if (condition) return;
  const error = new Error(message);
  error.code = code;
  throw error;
}

function createScenario(definition) {
  const missionId = `mission_${runId.replace(/-/g, "_")}`;
  const data = buildComplaintClosureSampleWorkspace({ includeOrder: definition.includeOrder });
  const rawPlan = buildComplaintClosureMissionPlan({
    missionId,
    orderNo: "SO-20260721-018",
    refundRequested: definition.refundRequested,
    compensationAmountCny: definition.compensationAmountCny,
    approvalThresholdCny: 500,
  });
  const plan = normalizeMissionPlan(rawPlan, definition.complaintText, { skillCapabilities: [] });
  const traceId = `trace_${missionId}`;
  const bundle = buildAgentTeamsExecutionBundle(plan, {
    missionId,
    traceId,
    organization: data.organizationDirectory || {},
  });
  ensure(bundle.validation.status === "ready", "MissionPlan could not be projected into AgentTeams.");
  ensure(bundle.identityCatalog.agents.length === 19, "The complete 19-Agent identity pool must remain registered.");
  ensure(bundle.selectedAgents.length >= 5 && bundle.selectedAgents.length <= 7, "Dynamic staffing must select only the roles required by this MissionPlan.");
  const mission = {
    id: missionId,
    title: plan.missionTitle,
    goal: plan.understanding,
    domain: "commerce",
    founderInput: definition.complaintText,
    ceoReply: plan.ceoReply,
    missionPlan: plan,
    status: "running",
    agentTeamsExecution: {
      version: "lamboo-agentteams-mission-execution.v1",
      engine: "agentteams",
      status: "dispatched",
      traceId,
      bundle,
      events: [],
      dispatch: { mode: "offline_product_contract_replay" },
    },
    workPackageExecution: { engine: "agentteams", status: "dispatched", completed: false, passed: false },
    workPackageArtifacts: [],
    skillExecutions: [],
    createdAt: startedAt.toISOString(),
    updatedAt: startedAt.toISOString(),
  };
  data.missions.push(mission);
  return { data, mission, plan, bundle, definition, events: [], sequence: 0, delivery: null, qa: null };
}

function taskAgent(scenario, workPackageId) {
  const task = scenario.bundle.tasks.find((item) => item.id === workPackageId);
  ensure(task?.assignedAgentId, `No dynamically selected Agent for ${workPackageId}.`);
  return task.assignedAgentId;
}

function recordEvent(scenario, event) {
  const entry = {
    sequence: ++scenario.sequence,
    at: new Date().toISOString(),
    traceId: scenario.bundle.traceId,
    missionId: scenario.mission.id,
    ...event,
  };
  scenario.events.push(entry);
  scenario.mission.agentTeamsExecution.events.push(entry);
  return entry;
}

async function runSkill(scenario, workPackageId, skillId, input = {}) {
  recordEvent(scenario, { type: "skill_started", workPackageId, skillId, status: "running" });
  const result = await executeAgentTeamsMissionSkill(scenario.data, {
    missionId: scenario.mission.id,
    workPackageId,
    lambooAgentId: taskAgent(scenario, workPackageId),
    skillId,
    input,
    idempotencyKey: `${scenario.mission.id}:${workPackageId}:${skillId}:${++scenario.sequence}:${Date.now()}`,
  });
  recordEvent(scenario, {
    type: "skill_finished",
    workPackageId,
    skillId,
    status: result.status,
    toolRunId: result.toolRunId || "",
    evidenceRefs: result.toolRunId ? [`toolrun://${result.toolRunId}`] : [],
    errorCode: result.code || result.attempts?.find((attempt) => attempt.code)?.code || "",
  });
  return result;
}

function assertConcreteEvidence(scenario, workPackageId, toolRunId) {
  const validation = validateAgentTeamsEvidenceRefs(scenario.data, scenario.mission, {
    missionId: scenario.mission.id,
    workPackageId,
    status: "completed",
    evidenceRefs: [`toolrun://${toolRunId}`],
  });
  ensure(validation.status === "ready", `${workPackageId} does not have exact same-Mission ToolRun evidence.`);
}

async function runSharedEvidenceSteps(scenario) {
  const intake = await runSkill(scenario, "complaint_intake", "complaint_intake_normalizer", {
    complaintText: scenario.definition.complaintText,
    orderNo: "SO-20260721-018",
    externalMessageId: `${scenario.mission.id}:complaint`,
    customer: { name: "比赛脱敏客户", tier: "A", complaintCountLast12Months: 0 },
  });
  ensure(intake.status === "completed", "Complaint intake did not complete.");
  assertConcreteEvidence(scenario, "complaint_intake", intake.toolRunId);

  let context = await runSkill(scenario, "enterprise_context", "enterprise_context_retrieval");
  if (caseId === "complaint-rework") {
    ensure(context.status === "blocked", "Rework fixture must first block on missing enterprise evidence.");
    recordEvent(scenario, {
      type: "qa_rework_required",
      workPackageId: "enterprise_context",
      status: "rework_required",
      errorCode: "ENTERPRISE_ORDER_EVIDENCE_MISSING",
      reason: "Order and logistics evidence were intentionally absent from the replay fixture.",
    });
    scenario.data.customerService.orders.push({
      id: "order_repaired",
      orderNo: "SO-20260721-018",
      amountCny: 38000,
      status: "paid",
      received: false,
      customerTier: "A",
    });
    scenario.data.customerService.logistics.push({
      id: "logistics_repaired",
      orderNo: "SO-20260721-018",
      status: "warehouse_hold",
      received: false,
      latestNode: "中转仓",
    });
    recordEvent(scenario, {
      type: "evidence_repaired",
      workPackageId: "enterprise_context",
      status: "ready_for_retry",
      reason: "The missing scoped order and logistics evidence was restored; the same work package is retried.",
    });
    context = await runSkill(scenario, "enterprise_context", "enterprise_context_retrieval");
  }
  ensure(context.status === "completed", "Enterprise context retrieval did not complete after permitted recovery.");
  ensure(context.output?.context?.facts?.notReceivedVerified === true, "Enterprise evidence did not verify non-receipt.");
  assertConcreteEvidence(scenario, "enterprise_context", context.toolRunId);

  const policy = await runSkill(scenario, "resolution_policy", "resolution_policy_planner");
  ensure(policy.status === "completed", "Resolution policy planning did not complete.");
  assertConcreteEvidence(scenario, "resolution_policy", policy.toolRunId);
  return { intake, context, policy };
}

async function runCompletedPath(scenario) {
  await runSharedEvidenceSteps(scenario);
  const action = await runSkill(scenario, "governed_action", "governed_business_action", {
    financialAuthorization: false,
  });
  ensure(action.status === "completed", "Governed safe action did not complete.");
  ensure(action.output?.actionRecord?.financialActionsExecuted === false, "Offline replay must never fabricate a financial action.");
  assertConcreteEvidence(scenario, "governed_action", action.toolRunId);

  const delivery = await runSkill(scenario, "case_delivery", "case_delivery_packager", {
    outputFormats: ["markdown", "pdf", "json"],
  });
  ensure(delivery.status === "completed", "Case delivery package did not complete.");
  assertConcreteEvidence(scenario, "case_delivery", delivery.toolRunId);
  for (const file of delivery.output?.files || []) {
    ensure(file.path && fs.existsSync(file.path) && fs.statSync(file.path).size > 0, `Missing or empty artifact: ${file.relativePath || file.path}`);
  }
  const pdf = (delivery.output?.files || []).find((file) => String(file.relativePath || "").endsWith(".pdf"));
  ensure(pdf && fs.readFileSync(pdf.path).subarray(0, 4).toString("ascii") === "%PDF", "The PDF artifact is not a real PDF.");
  scenario.delivery = delivery;

  const qa = await runSkill(scenario, "qa_acceptance", "artifact_verification");
  ensure(qa.status === "completed", "Independent QA did not complete.");
  assertConcreteEvidence(scenario, "qa_acceptance", qa.toolRunId);
  ensure(scenario.mission.acceptanceReport?.passed === true, "Final acceptance did not pass.");
  scenario.qa = qa;
  scenario.mission.status = "completed";
  scenario.mission.workPackageExecution = { engine: "agentteams", status: "completed", completed: true, passed: true };
  return caseId === "complaint-rework" ? "completed_after_rework" : "completed";
}

async function runApprovalBlockedPath(scenario) {
  const { policy } = await runSharedEvidenceSteps(scenario);
  ensure(policy.output?.approvalRequired === true, "High-risk policy must require human approval.");
  let approvalError = null;
  try {
    await runSkill(scenario, "governed_action", "governed_business_action", { financialAuthorization: false });
  } catch (error) {
    approvalError = error;
  }
  ensure(approvalError?.code === "LAMBOO_MCP_APPROVAL_REQUIRED", "Governed action was not blocked by the human approval gate.");
  recordEvent(scenario, {
    type: "human_approval_required",
    workPackageId: "governed_action",
    status: "approval_required",
    errorCode: approvalError.code,
    reason: "Refund and CNY 2000 compensation require an explicit owner decision; no financial action was executed.",
  });
  scenario.mission.status = "approval_required";
  scenario.mission.workPackageExecution = { engine: "agentteams", status: "approval_required", completed: false, passed: false };
  return "approval_required";
}

function normalizeToolRun(run) {
  const payload = run.input?.payload || run.input || {};
  const attempts = Array.isArray(run.attempts) ? run.attempts : Array.isArray(run.output?.attempts) ? run.output.attempts : [];
  const started = run.startedAt || attempts[0]?.startedAt || run.createdAt || "";
  const ended = run.endedAt || attempts.at(-1)?.endedAt || run.updatedAt || "";
  return {
    toolRunId: run.id || run.toolRunId || "",
    missionId: run.missionId || payload.missionId || "",
    workPackageId: run.workPackageId || payload.workPackageId || "",
    agentId: run.lambooAgentId || payload.lambooAgentId || run.agentId || "",
    skillId: run.skillId || payload.skillId || run.toolId || "",
    skillVersion: run.skillVersion || "1.0.0",
    status: run.status || "unknown",
    startedAt: started,
    endedAt: ended,
    attemptCount: Math.max(1, attempts.length || 1),
    errorCodes: [...new Set(attempts.map((attempt) => attempt.code).filter(Boolean))],
    resultType: run.output?.result || run.output?.output?.result || "",
    secretMaterialIncluded: false,
  };
}

function artifactRecords(scenario) {
  return (scenario.delivery?.output?.files || []).map((file) => ({
    relativePath: relativeFromRun(file.path),
    mediaType: file.mediaType || "application/octet-stream",
    bytes: fs.statSync(file.path).size,
    sha256: file.sha256 || sha256(file.path),
  }));
}

function writeEvidencePackage(scenario, actualOutcome) {
  const finishedAt = new Date();
  const toolRuns = (scenario.data.toolRuns || [])
    .filter((run) => String(run.missionId || run.input?.payload?.missionId || "") === scenario.mission.id)
    .map(normalizeToolRun);
  const artifacts = artifactRecords(scenario);
  const completedRuns = toolRuns.filter((run) => run.status === "completed").length;
  const blockedRuns = toolRuns.filter((run) => run.status === "blocked").length;
  const reworkCount = scenario.events.filter((event) => event.status === "rework_required").length;
  const approvalCount = scenario.events.filter((event) => event.status === "approval_required").length;
  const outcomeMatches = actualOutcome === scenario.definition.expectedOutcome;

  writeJson("mission-plan.json", scenario.plan);
  writeJson("agent-identities.json", {
    schemaVersion: "competition-agent-identities.v1",
    fullCatalog: scenario.bundle.identityCatalog,
    staffingMode: "dynamic_from_mission_plan",
    selectedAgentIds: scenario.bundle.selectedAgents.map((agent) => agent.id),
    selectedAgents: scenario.bundle.selectedAgents,
    statement: "The 19-Agent organization is preserved. This Mission activates only the roles selected by the normal Staffing Engine.",
  });
  writeJson("work-package-dag.json", {
    schemaVersion: "competition-work-package-dag.v1",
    missionId: scenario.mission.id,
    traceId: scenario.bundle.traceId,
    topologicalOrder: scenario.bundle.executionSummary.topologicalOrder,
    layers: scenario.bundle.executionSummary.layers,
    tasks: scenario.bundle.tasks,
  });
  writeJson("trace.json", {
    schemaVersion: "competition-trace.v1",
    missionId: scenario.mission.id,
    traceId: scenario.bundle.traceId,
    runtimeMode: "offline_product_contract_replay",
    liveRuntimeClaim: false,
    events: scenario.events,
    toolRuns,
  });
  writeJson("metrics.json", {
    schemaVersion: "competition-metrics.v1",
    missionId: scenario.mission.id,
    traceId: scenario.bundle.traceId,
    startedAt: startedAt.toISOString(),
    endedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    toolRuns: { total: toolRuns.length, completed: completedRuns, blocked: blockedRuns, successRate: toolRuns.length ? completedRuns / toolRuns.length : 0 },
    qa: { passed: scenario.mission.acceptanceReport?.passed ?? null, reworkCount, approvalTriggerCount: approvalCount },
    artifacts: { count: artifacts.length, totalBytes: artifacts.reduce((sum, item) => sum + item.bytes, 0), valid: artifacts.every((item) => item.bytes > 0) },
    budgetEstimate: {
      tokens: scenario.bundle.executionSummary.estimatedTokens,
      costCny: scenario.bundle.executionSummary.estimatedCostCny,
      actualTokens: null,
      actualCostCny: null,
      actualUsageStatus: "not_recorded_in_deterministic_offline_replay",
    },
  });
  writeJson("qa-report.json", {
    schemaVersion: "competition-qa-report.v1",
    missionId: scenario.mission.id,
    traceId: scenario.bundle.traceId,
    status: scenario.qa ? "passed" : actualOutcome === "approval_required" ? "not_run_approval_blocked" : "failed",
    toolRunId: scenario.qa?.toolRunId || "",
    acceptanceReport: scenario.mission.acceptanceReport || null,
    checks: scenario.qa?.output?.checks || scenario.qa?.output?.acceptanceReport?.checks || [],
    reworkCount,
    approvalBlocked: actualOutcome === "approval_required",
  });
  writeJson("delivery-manifest.json", {
    schemaVersion: "competition-delivery-manifest.v1",
    missionId: scenario.mission.id,
    traceId: scenario.bundle.traceId,
    status: actualOutcome,
    files: artifacts,
    sourceManifest: scenario.delivery?.output?.manifestPath ? relativeFromRun(scenario.delivery.output.manifestPath) : "",
    externalSideEffects: {
      financialActionsExecuted: false,
      customerMessageSent: false,
      note: actualOutcome === "approval_required"
        ? "Execution stopped at the human approval gate."
        : "The offline replay creates audited local deliverables and does not claim an external financial or messaging side effect.",
    },
  });
  const report = {
    schemaVersion: "competition-run-report.v1",
    runId,
    caseId,
    missionId: scenario.mission.id,
    traceId: scenario.bundle.traceId,
    status: outcomeMatches ? "passed" : "failed",
    expectedOutcome: scenario.definition.expectedOutcome,
    actualOutcome,
    outcomeMatches,
    executionPath: "MissionPlan -> Staffing Engine -> AgentTeams Adapter -> Lamboo Skill Runtime -> QA/approval -> Deliverable Manifest",
    runtimeMode: "offline_product_contract_replay",
    liveRuntimeClaim: false,
    fullIdentityPoolSize: scenario.bundle.identityCatalog.agents.length,
    selectedAgentCount: scenario.bundle.selectedAgents.length,
    selectedRoleIds: scenario.bundle.selectedAgents.map((agent) => agent.roleId),
    workPackageCount: scenario.bundle.tasks.length,
    toolRunCount: toolRuns.length,
    artifacts,
    qaPassed: scenario.mission.acceptanceReport?.passed ?? null,
    reworkCount,
    approvalTriggerCount: approvalCount,
    generatedFiles: [
      "competition-run-report.json",
      "mission-plan.json",
      "agent-identities.json",
      "work-package-dag.json",
      "trace.json",
      "metrics.json",
      "qa-report.json",
      "delivery-manifest.json",
      "artifacts/",
    ],
    existingProjectDisclosure: {
      preExisting: ["MissionPlan", "Skill Runtime", "generic execution", "QA", "deliverable manifests", "Industry Packs"],
      competitionWork: ["AgentTeams Adapter", "dynamic identity projection", "complaint closure Skills", "approval/rework evidence", "competition replay and evidence packaging"],
    },
    secretMaterialIncluded: false,
  };
  writeJson("competition-run-report.json", report);
  return report;
}

async function main() {
  const scenario = createScenario(CASES[caseId]);
  recordEvent(scenario, {
    type: "mission_projected",
    status: "dispatched",
    workPackageId: "",
    selectedAgentIds: scenario.bundle.selectedAgents.map((agent) => agent.id),
  });
  const actualOutcome = caseId === "complaint-approval-blocked"
    ? await runApprovalBlockedPath(scenario)
    : await runCompletedPath(scenario);
  const report = writeEvidencePackage(scenario, actualOutcome);
  console.log(JSON.stringify({
    status: report.status,
    caseId,
    actualOutcome,
    runDir: runRoot,
    missionId: report.missionId,
    traceId: report.traceId,
    fullIdentityPoolSize: report.fullIdentityPoolSize,
    selectedAgentCount: report.selectedAgentCount,
    qaPassed: report.qaPassed,
    reworkCount: report.reworkCount,
    approvalTriggerCount: report.approvalTriggerCount,
    secretMaterialIncluded: false,
  }, null, 2));
  if (report.status !== "passed") process.exitCode = 1;
}

main().catch((error) => {
  const failure = {
    schemaVersion: "competition-run-report.v1",
    runId,
    caseId,
    status: "failed",
    expectedOutcome: CASES[caseId].expectedOutcome,
    actualOutcome: "runtime_error",
    errorCode: error.code || "COMPETITION_REPLAY_FAILED",
    message: error.message,
    secretMaterialIncluded: false,
  };
  writeJson("competition-run-report.json", failure);
  console.error(JSON.stringify({ ...failure, runDir: runRoot }, null, 2));
  process.exitCode = 1;
});
