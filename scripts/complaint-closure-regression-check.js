const assert = require("assert");
const fs = require("fs");
const path = require("path");
process.env.CODEX_OUTPUT_ROOT = path.join(__dirname, "..", "data", "complaint-closure-regression-output");
const {
  decideMissionWorkPackageApproval,
  executeAgentTeamsMissionSkill,
  normalizeMissionPlan,
  validateAgentTeamsEvidenceRefs,
} = require("../server");
const { buildAgentTeamsExecutionBundle } = require("../packages/agentteams-adapter");
const {
  buildComplaintClosureMissionPlan,
  buildComplaintClosureSampleWorkspace,
} = require("../packages/industry-packs");

const MAIN_COMPLAINT = "订单 SO-20260721-018 原定 7 月 19 日交付，现在仍未收到。请立即退款并补偿 2000 元，否则我们将公开投诉并终止合作。";

function createScenario({ suffix, complaintText, refundRequested, compensationAmountCny, includeOrder = true }) {
  const missionId = `mission_complaint_${suffix}_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const data = buildComplaintClosureSampleWorkspace({ includeOrder });
  const rawPlan = buildComplaintClosureMissionPlan({
    missionId,
    orderNo: "SO-20260721-018",
    refundRequested,
    compensationAmountCny,
    approvalThresholdCny: 500,
  });
  const plan = normalizeMissionPlan(rawPlan, complaintText, { skillCapabilities: [] });
  const bundle = buildAgentTeamsExecutionBundle(plan, {
    missionId,
    traceId: `trace_${missionId}`,
    organization: data.organizationDirectory || {},
  });
  assert.equal(bundle.validation.status, "ready", "complaint closure MissionPlan should map to AgentTeams without contract errors");
  assert.equal(bundle.identityCatalog.agents.length, 19, "the full 19-role identity pool must remain available");
  assert(bundle.selectedAgents.length >= 5 && bundle.selectedAgents.length <= 7, "dynamic staffing should activate only the roles needed by this Mission");
  const roleIds = new Set(bundle.selectedAgents.map((agent) => agent.roleId));
  for (const roleId of ["ceo", "customer_success_manager", "integration_engineer", "business_analyst", "delivery_manager", "quality_engineer"]) {
    assert(roleIds.has(roleId), `dynamic staffing should activate ${roleId}`);
  }
  const mission = {
    id: missionId,
    title: plan.missionTitle,
    goal: plan.understanding,
    domain: "commerce",
    founderInput: complaintText,
    ceoReply: plan.ceoReply,
    missionPlan: plan,
    status: "running",
    agentTeamsExecution: {
      version: "lamboo-agentteams-mission-execution.v1",
      engine: "agentteams",
      status: "dispatched",
      traceId: `trace_${missionId}`,
      bundle,
      events: [],
      dispatch: {},
    },
    workPackageExecution: { engine: "agentteams", status: "dispatched", completed: false, passed: false },
    workPackageArtifacts: [],
    skillExecutions: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  data.missions.push(mission);
  return { data, mission, plan, bundle, complaintText, compensationAmountCny };
}

function taskAgent(bundle, workPackageId) {
  const task = bundle.tasks.find((item) => item.id === workPackageId);
  assert(task?.assignedAgentId, `work package ${workPackageId} should have a dynamic Agent assignment`);
  return task.assignedAgentId;
}

async function runSkill(scenario, workPackageId, skillId, input = {}) {
  const result = await executeAgentTeamsMissionSkill(scenario.data, {
    missionId: scenario.mission.id,
    workPackageId,
    lambooAgentId: taskAgent(scenario.bundle, workPackageId),
    skillId,
    input,
    idempotencyKey: `${scenario.mission.id}:${workPackageId}:${skillId}:${Date.now()}`,
  });
  return result;
}

function assertConcreteEvidence(scenario, workPackageId, toolRunId) {
  const result = validateAgentTeamsEvidenceRefs(scenario.data, scenario.mission, {
    missionId: scenario.mission.id,
    workPackageId,
    status: "completed",
    evidenceRefs: [`toolrun://${toolRunId}`],
  });
  assert.equal(result.status, "ready", `${workPackageId} must have exact same-Mission ToolRun evidence`);
}

async function runCompleteScenario(scenario, { approve = false, financialAuthorization = false } = {}) {
  const intake = await runSkill(scenario, "complaint_intake", "complaint_intake_normalizer", {
    complaintText: scenario.complaintText,
    orderNo: "SO-20260721-018",
    externalMessageId: `${scenario.mission.id}:complaint`,
    customer: { name: "华东重点客户", tier: "A", complaintCountLast12Months: 0 },
  });
  assert.equal(intake.status, "completed", JSON.stringify(intake, null, 2));
  assertConcreteEvidence(scenario, "complaint_intake", intake.toolRunId);

  const context = await runSkill(scenario, "enterprise_context", "enterprise_context_retrieval");
  assert.equal(context.status, "completed");
  assert.equal(context.output.context.facts.notReceivedVerified, true);
  assertConcreteEvidence(scenario, "enterprise_context", context.toolRunId);

  const policy = await runSkill(scenario, "resolution_policy", "resolution_policy_planner");
  assert.equal(policy.status, "completed");
  assert.equal(policy.output.approvalRequired, approve);
  assertConcreteEvidence(scenario, "resolution_policy", policy.toolRunId);

  const actionTask = scenario.bundle.tasks.find((item) => item.id === "governed_action");
  if (approve) {
    assert.equal(actionTask.approval.state, "pending", "high-risk path must carry a pending approval gate");
    await assert.rejects(
      () => runSkill(scenario, "governed_action", "governed_business_action"),
      (error) => error.code === "LAMBOO_MCP_APPROVAL_REQUIRED",
      "AgentTeams MCP must reject high-risk execution before approval",
    );
    const decision = await decideMissionWorkPackageApproval(
      scenario.data,
      scenario.mission.id,
      "governed_action",
      { action: "approve", decidedBy: "validation_owner", note: "Approve case handling, subject to financial authorization." },
    );
    assert.equal(decision.approvalRecord.decision, "approved");
    assert.equal(actionTask.approval.state, "approved");
  } else {
    assert.equal(actionTask.approval.required, false, "normal path should not invent an approval gate");
  }

  const action = await runSkill(scenario, "governed_action", "governed_business_action", {
    financialAuthorization,
    providerReference: financialAuthorization ? "authorized-provider-test-reference" : "",
  });
  assert.equal(action.status, "completed");
  assertConcreteEvidence(scenario, "governed_action", action.toolRunId);
  if (approve && !financialAuthorization) {
    assert.equal(action.output.actionRecord.financialActionsExecuted, false, "approval alone must not fake a refund");
    assert.equal(action.output.actionRecord.financialExecutionStatus, "needs_financial_authorization");
    assert.match(action.output.ownerVisibleSummary, /not claimed|not configured/i);
  }

  const delivery = await runSkill(scenario, "case_delivery", "case_delivery_packager", {
    outputFormats: ["markdown", "pdf", "json"],
  });
  assert.equal(delivery.status, "completed", JSON.stringify(delivery, null, 2));
  assertConcreteEvidence(scenario, "case_delivery", delivery.toolRunId);
  const files = new Map(delivery.output.files.map((file) => [file.relativePath, file]));
  const markdownFile = [...files.values()].find((file) => file.relativePath.endsWith(".md"));
  const pdfFile = [...files.values()].find((file) => file.relativePath.endsWith(".pdf"));
  const jsonFile = [...files.values()].find((file) => file.relativePath.endsWith(".json"));
  for (const file of [markdownFile, pdfFile, jsonFile]) {
    assert(file?.path && fs.existsSync(file.path) && fs.statSync(file.path).size > 0, "delivery files must exist and be non-empty");
  }
  assert.equal(fs.readFileSync(pdfFile.path).subarray(0, 4).toString("ascii"), "%PDF", "PDF deliverable must be a real PDF");
  const reportText = fs.readFileSync(markdownFile.path, "utf8");
  if (approve && !financialAuthorization) {
    assert.match(reportText, /财务动作是否真实执行：否/);
    assert.match(reportText, /needs_financial_authorization/);
    assert.match(reportText, /审批状态：approved/);
  }
  assert(scenario.data.customerService.knowledgeCases.length >= 1, "delivery must create a reusable knowledge case");

  const qa = await runSkill(scenario, "qa_acceptance", "artifact_verification");
  assert.equal(qa.status, "completed", JSON.stringify(qa.output?.acceptanceReport?.failed || qa, null, 2));
  assertConcreteEvidence(scenario, "qa_acceptance", qa.toolRunId);
  assert.equal(scenario.mission.acceptanceReport?.passed, true, "materialized delivery and all Skills must pass final acceptance");
  return { intake, context, policy, action, delivery, qa };
}

async function checkApprovalBlockedAndAuditedPath() {
  const scenario = createScenario({
    suffix: "approval",
    complaintText: MAIN_COMPLAINT,
    refundRequested: true,
    compensationAmountCny: 2000,
  });
  await runCompleteScenario(scenario, { approve: true, financialAuthorization: false });
  assert.equal(scenario.data.missionApprovals.length, 1, "human approval must have a durable mission audit record");
  assert.equal(scenario.data.customerService.businessActionRecords[0].financialActionsExecuted, false);
}

async function checkResolvedInputReferenceHydration() {
  const complaintText = "Order SO-20260721-018 was not received. Refund immediately and provide compensation CNY 2000, or we will make a public complaint and terminate the relationship.";
  const scenario = createScenario({
    suffix: "resolved_ref",
    complaintText,
    refundRequested: true,
    compensationAmountCny: 2000,
  });
  const intake = await runSkill(scenario, "complaint_intake", "complaint_intake_normalizer", {
    complaintText: "request://customer-complaint",
    inputRefs: ["request://customer-complaint"],
  });
  assert.equal(intake.status, "completed", JSON.stringify(intake, null, 2));
  assert.equal(intake.output.orderNo, "SO-20260721-018");
  assert.equal(intake.output.risk.level, "high");
  assert.equal(intake.output.risk.refundRequested, true);
  assert.equal(intake.output.risk.compensationRequested, true);
  assert.equal(intake.output.compensationAmountCny, 2000);

  const legacyToolRun = {
    id: "tool_unresolved_reference_fixture",
    missionId: scenario.mission.id,
    status: "completed",
    createdAt: new Date().toISOString(),
    input: {
      payload: {
        missionId: scenario.mission.id,
        workPackageId: "complaint_intake",
        complaintText: "request://customer-complaint",
        inputRefs: ["request://customer-complaint"],
      },
    },
    output: { result: "complaint_intake_normalized" },
  };
  scenario.data.toolRuns.push(legacyToolRun);
  const rejected = validateAgentTeamsEvidenceRefs(scenario.data, scenario.mission, {
    missionId: scenario.mission.id,
    workPackageId: "complaint_intake",
    status: "completed",
    evidenceRefs: [`toolrun://${legacyToolRun.id}`],
  });
  assert.equal(rejected.status, "invalid");
  assert.equal(rejected.results[0].code, "AGENTTEAMS_TOOL_RUN_INPUT_REFERENCE_UNRESOLVED");
}

async function checkSuccessPath() {
  const scenario = createScenario({
    suffix: "success",
    complaintText: "订单 SO-20260721-018 物流延迟，请帮我核查并尽快给出处理结果。",
    refundRequested: false,
    compensationAmountCny: 0,
  });
  const result = await runCompleteScenario(scenario, { approve: false, financialAuthorization: false });
  assert.equal(result.action.output.actionRecord.financialExecutionStatus, "not_requested");
  assert.equal(scenario.mission.acceptanceReport.passed, true);
}

async function checkFailureAndReworkPath() {
  const scenario = createScenario({
    suffix: "rework",
    complaintText: MAIN_COMPLAINT,
    refundRequested: true,
    compensationAmountCny: 2000,
    includeOrder: false,
  });
  const intake = await runSkill(scenario, "complaint_intake", "complaint_intake_normalizer", {
    complaintText: scenario.complaintText,
    orderNo: "SO-20260721-018",
  });
  assert.equal(intake.status, "completed");
  const failed = await runSkill(scenario, "enterprise_context", "enterprise_context_retrieval");
  assert.equal(failed.status, "blocked", "missing order evidence must block instead of fabricating context");
  assert(failed.attempts.some((attempt) => attempt.code === "ENTERPRISE_ORDER_EVIDENCE_MISSING"));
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
  const retried = await runSkill(scenario, "enterprise_context", "enterprise_context_retrieval");
  assert.equal(retried.status, "completed", "same work package should recover after evidence repair");
  assert.equal(retried.output.context.facts.notReceivedVerified, true);
  assertConcreteEvidence(scenario, "enterprise_context", retried.toolRunId);
}

async function main() {
  await checkResolvedInputReferenceHydration();
  await checkSuccessPath();
  await checkFailureAndReworkPath();
  await checkApprovalBlockedAndAuditedPath();
  console.log("complaint closure regression check passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
