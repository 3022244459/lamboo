"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.CODEX_OUTPUT_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-industry-closure-regression-"));

const {
  executeAgentTeamsMissionSkill,
  executeMissionWorkPackages,
  verifyMissionPlan,
} = require("../server");
const {
  buildIndustryScenarioMissionPlan,
  executeIndustryClosure,
  getIndustryPack,
  getIndustryPacks,
} = require("../packages/industry-packs");
const {
  buildMissionDeliverableManifest,
  ensureMissionLifecycle,
  transitionMissionLifecycle,
} = require("../packages/mission-kernel");

const demandSet = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "validation", "industry-closure-demand-set.json"), "utf8"));

const CASES = [
  {
    packId: "commerce",
    scenarioId: "multi_channel_customer_service",
    input: {
      conversationRows: [{ conversationId: "conv-1", customerName: "王女士", riskLevel: "high", sentiment: "angry", requiresHuman: true }],
      sourceRefs: ["conversation://douyin/conv-1"],
    },
    expectedType: "customer_service_risk",
  },
  {
    packId: "commerce",
    scenarioId: "after_sales_risk_escalation",
    input: {
      afterSalesRows: [{ orderNo: "DY-1001", riskLevel: "critical", compensationThreat: true, badReviewThreat: true }],
      sourceRefs: ["order://douyin/DY-1001", "conversation://douyin/after-sales-1"],
    },
    expectedType: "after_sales_escalation",
  },
  {
    packId: "commerce",
    scenarioId: "owner_daily_risk_report",
    input: {
      inventoryRows: [{ sku: "SKU-RED", available: 0, reserved: 8, dailySales: 6 }],
      orderRows: [{ orderNo: "DY-1002", refundRate: 0.22 }],
      reviewRows: [{ productName: "保温杯", badReviews: 2 }],
      leadRows: [{ customerName: "张先生", unfollowedHours: 30 }],
      sourceRefs: ["table://commerce/daily-2026-08-14"],
    },
    expectedType: "oversell_risk",
  },
  {
    packId: "manufacturing",
    scenarioId: "document_order_extraction",
    input: {
      documentRows: [{ orderNo: "PO-1001", product: "零件 A", quantity: 1200, dueAt: "2026-08-30", sourceRef: "attachment://po-1001.xlsx#orders!A2:D2" }],
      sourceRefs: ["attachment://po-1001.xlsx"],
    },
    expectedSection: "records",
  },
  {
    packId: "manufacturing",
    scenarioId: "production_exception_monitor",
    input: {
      materials: [{ materialCode: "MAT-A", onHand: 5, required: 30 }],
      equipment: [{ id: "EQ-01", status: "down" }],
      quality: [{ batchNo: "B-1001", failed: 3 }],
      sourceRefs: ["table://factory/shift-2"],
    },
    expectedType: "material_shortage",
  },
  {
    packId: "manufacturing",
    scenarioId: "delivery_risk_report",
    input: {
      orders: [{ orderNo: "MO-1001", progress: 60, dueAt: "2026-08-01", status: "delayed" }],
      reconciliation: [{ billNo: "REC-01", invoiceAmount: 12000, orderAmount: 11800 }],
      sourceRefs: ["erp://orders/MO-1001", "table://finance/REC-01"],
    },
    expectedType: "late_delivery",
  },
  {
    packId: "local_service",
    scenarioId: "lead_followup",
    input: {
      customers: [{ id: "lead-1", name: "陈女士", intent: "lead", lastFollowupAt: "2026-08-01T09:00:00+08:00" }],
      sourceRefs: ["crm://leads/lead-1"],
    },
    expectedType: "missed_lead",
  },
  {
    packId: "local_service",
    scenarioId: "appointment_followup",
    input: {
      appointments: [{ id: "appt-1", customerName: "李女士", status: "unconfirmed", date: "2026-08-15" }],
      sourceRefs: ["calendar://appointments/appt-1"],
    },
    expectedType: "appointment_risk",
  },
  {
    packId: "local_service",
    scenarioId: "owner_daily_action_list",
    input: {
      appointments: [{ id: "appt-2", customerName: "赵女士", status: "reschedule_requested" }],
      customers: [{ id: "lead-2", name: "周先生", intent: "lead", lastFollowupAt: "2026-08-01T09:00:00+08:00" }],
      reviews: [{ id: "review-1", customerName: "孙女士", rating: 1, sentiment: "negative" }],
      staffShifts: [{ staffName: "A", date: "2026-08-15", slot: "morning" }, { staffName: "B", date: "2026-08-15", slot: "morning" }],
      sourceRefs: ["workspace://service/daily-2026-08-14"],
    },
    expectedType: "appointment_risk",
  },
];

function assertExpectedOutput(closure, testCase) {
  if (testCase.expectedSection) {
    assert(closure.result[testCase.expectedSection]?.length > 0, `${testCase.scenarioId} should produce ${testCase.expectedSection}`);
    return;
  }
  const types = [
    ...(closure.result.risks || []),
    ...(closure.result.opportunities || []),
    ...(closure.result.todos || []),
  ].map((item) => item.type);
  assert(types.includes(testCase.expectedType), `${testCase.scenarioId} should produce ${testCase.expectedType}`);
}

async function runThroughMissionKernel(testCase, index) {
  const pack = getIndustryPack(testCase.packId);
  const demand = demandSet.cases.find((entry) => entry.industryPackId === testCase.packId && entry.scenarioId === testCase.scenarioId);
  assert(demand, `${testCase.packId}/${testCase.scenarioId} needs a real owner demand case`);
  const plan = buildIndustryScenarioMissionPlan({
    pack,
    scenarioId: testCase.scenarioId,
    ownerRequest: demand.ownerPhrase,
    sourceRefs: testCase.input.sourceRefs,
  });
  plan.id = `plan_industry_closure_${index + 1}`;
  const mission = {
    id: `mission_industry_closure_${index + 1}`,
    title: plan.missionTitle,
    status: "ready",
    founderInput: plan.understanding,
    missionPlan: plan,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  ensureMissionLifecycle(mission);
  transitionMissionLifecycle(mission, "executing", { type: "mission.industry_scenario.started", source: "industry-closure-regression" });
  const data = {
    profile: { industryPackId: testCase.packId },
    missions: [mission],
    organizationRuns: [],
    toolRuns: [],
  };
  const dispatch = await executeMissionWorkPackages(data, 0, {
    executionEngine: "agentteams",
    persistTransitions: false,
    agentTeamsConfig: { runtimeConfig: {}, mcpUrl: "", mcpToken: "", accountId: "" },
  });
  dispatch.mission.agentTeamsExecution.status = "blocked";
  data.missions[0] = dispatch.mission;
  const activeMission = dispatch.mission;
  transitionMissionLifecycle(activeMission, "executing", { type: "mission.industry_scenario.started", source: "industry-closure-regression" });
  const producer = plan.tasks[0];
  const projectedProducer = activeMission.agentTeamsExecution.bundle.tasks.find((task) => task.id === producer.id);
  const producerRun = await executeAgentTeamsMissionSkill(data, {
    missionId: activeMission.id,
    workPackageId: producer.id,
    lambooAgentId: projectedProducer.assignedAgentId,
    skillId: "industry_scenario_delivery",
    input: {
    industryPackId: testCase.packId,
    scenarioId: testCase.scenarioId,
    scenarioInput: testCase.input,
    },
  });
  assert.equal(
    producerRun.status,
    "completed",
    `${testCase.scenarioId} producer should complete (${producerRun.code || producerRun.error?.code || producerRun.output?.code || "no_code"})`,
  );
  assert.equal(producerRun.output.result, "industry_scenario_delivered");
  assert.equal(producerRun.output.qa.passed, true);
  assert(producerRun.output.files[0]?.sha256, "producer artifact needs a checksum");

  transitionMissionLifecycle(activeMission, "verifying", { type: "mission.industry_scenario.verifying", source: "industry-closure-regression" });
  const qa = plan.tasks[1];
  const projectedQa = activeMission.agentTeamsExecution.bundle.tasks.find((task) => task.id === qa.id);
  const qaRun = await executeAgentTeamsMissionSkill(data, {
    missionId: activeMission.id,
    workPackageId: qa.id,
    lambooAgentId: projectedQa.assignedAgentId,
    skillId: "artifact_verification",
    input: { inputRefs: [producer.id] },
  });
  assert.equal(qaRun.status, "completed", `${testCase.scenarioId} QA should complete`);
  assert.equal(qaRun.output.acceptanceReport.passed, true);
  const acceptedProducer = activeMission.workPackageArtifacts.find((entry) => entry.workPackageId === producer.id);
  assert.equal(acceptedProducer.status, "accepted");

  activeMission.acceptanceReport = { status: "accepted", passed: true, summary: "Industry scenario accepted." };
  const producerToolRun = data.toolRuns.find((run) => run.id === producerRun.toolRunId);
  const qaToolRun = data.toolRuns.find((run) => run.id === qaRun.toolRunId);
  activeMission.deliverableManifest = buildMissionDeliverableManifest({
    mission: activeMission,
    capabilityEvidence: [producerToolRun, qaToolRun].map((run) => ({ id: run.id, status: run.status, validated: true })),
    finalIntegrityReport: { passed: true },
  });
  assert.equal(activeMission.deliverableManifest.verification.passed, true);
  transitionMissionLifecycle(activeMission, "completed", { type: "mission.industry_scenario.completed", source: "industry-closure-regression" });
  assert.equal(activeMission.lifecycle.status, "completed");
  return {
    packId: testCase.packId,
    scenarioId: testCase.scenarioId,
    producerToolRunId: producerRun.toolRunId,
    qaToolRunId: qaRun.toolRunId,
    lifecycleEvents: activeMission.events.length,
    manifestPassed: activeMission.deliverableManifest.verification.passed,
  };
}

async function main() {
  const packs = getIndustryPacks();
  assert.equal(packs.length, 3);
  assert(packs.every((pack) => pack.sellableScenarios.length === 3), "each Industry Pack must expose exactly three sellable scenarios");
  assert.equal(demandSet.protocol, "lamboo.industry-closure-demand-set.v1");
  assert.equal(demandSet.cases.length, 9, "industry closure demand set must cover exactly nine sellable scenarios");
  assert.equal(new Set(demandSet.cases.map((entry) => entry.id)).size, 9, "industry closure demand ids must be unique");
  for (const demand of demandSet.cases) {
    assert(String(demand.ownerPhrase || "").trim(), `${demand.id} needs an owner phrase`);
    assert(Array.isArray(demand.requiredEvidence) && demand.requiredEvidence.length >= 4, `${demand.id} needs release evidence`);
    assert(Array.isArray(demand.invariants) && demand.invariants.length >= 2, `${demand.id} needs honest-execution invariants`);
    const pack = getIndustryPack(demand.industryPackId);
    assert(pack?.sellableScenarios?.some((scenario) => scenario.id === demand.scenarioId), `${demand.id} must reference a registered scenario`);
  }

  const blocked = executeIndustryClosure({
    pack: getIndustryPack("commerce"),
    scenarioId: "owner_daily_risk_report",
    input: { sourceRefs: [] },
  });
  assert.equal(blocked.status, "needs_config");
  assert.equal(blocked.code, "INDUSTRY_SCENARIO_INPUT_REQUIRED");

  const noEvidence = executeIndustryClosure({
    pack: getIndustryPack("commerce"),
    scenarioId: "owner_daily_risk_report",
    input: { inventoryRows: [{ sku: "SKU", available: 0 }] },
  });
  assert.equal(noEvidence.status, "blocked");
  assert.equal(noEvidence.code, "INDUSTRY_SCENARIO_EVIDENCE_REQUIRED");

  const results = [];
  for (let index = 0; index < CASES.length; index += 1) {
    const testCase = CASES[index];
    const closure = executeIndustryClosure({ pack: getIndustryPack(testCase.packId), scenarioId: testCase.scenarioId, input: testCase.input });
    assert.equal(closure.status, "completed");
    assert.equal(closure.qa.passed, true);
    assertExpectedOutput(closure, testCase);
    results.push(await runThroughMissionKernel(testCase, index));
  }

  const crossPackPlan = buildIndustryScenarioMissionPlan({
    pack: getIndustryPack("commerce"),
    scenarioId: "owner_daily_risk_report",
    sourceRefs: ["table://commerce/daily"],
  });
  const crossPackVerification = verifyMissionPlan(crossPackPlan, {
    founderCommand: crossPackPlan.understanding,
    industryPack: { id: "manufacturing" },
  }, { profile: { industryPackId: "manufacturing" }, organizationDirectory: {} });
  assert(crossPackVerification.issues.some((issue) => issue.code === "INDUSTRY_PACK_ENTITLEMENT_MISMATCH"));

  console.log(JSON.stringify({
    status: "passed",
    packs: packs.map((pack) => ({ id: pack.id, scenarios: pack.sellableScenarios.length })),
    missionClosures: results.length,
    missionKernelCompleted: results.filter((item) => item.manifestPassed).length,
    realOwnerDemandCases: demandSet.cases.length,
    honestBlockedStates: [blocked.code, noEvidence.code],
    crossPackGate: "INDUSTRY_PACK_ENTITLEMENT_MISMATCH",
    results,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
