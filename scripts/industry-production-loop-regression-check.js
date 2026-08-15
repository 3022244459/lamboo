"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  INDUSTRY_PRODUCTION_LOOP_PROTOCOL,
  buildIndustryProductionLoopMissionPlan,
  evaluateIndustryProductionLoop,
  getIndustryPack,
  productionLoopBlueprint,
  selectProductionLoopWrite,
} = require("../packages/industry-packs");
const {
  auditExternalOperationReceipts,
  auditTenantIsolation,
} = require("../packages/production-operations-kernel");

const demandSet = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "validation", "industry-production-loop-demand-set.json"),
  "utf8",
));
const tenant = { accountId: "account_loop", workspaceId: "workspace_loop", organizationId: "organization_loop" };

function taskRun(task, index, output = {}) {
  return {
    id: `tool_${task.id}_${index}`,
    toolRunId: `tool_${task.id}_${index}`,
    missionId: `mission_loop_${index}`,
    workPackageId: task.id,
    status: "completed",
    ...tenant,
    input: { payload: { workPackageId: task.id } },
    output,
  };
}

function completedEvidence(plan, index) {
  const sourceTask = plan.tasks.find((task) => task.specialization === "authorized_source_retrieval");
  const producerTask = plan.tasks.find((task) => task.specialization === "industry_operations");
  const writeTask = plan.tasks.find((task) => task.specialization === "provider_write_delivery");
  const qaTask = plan.tasks.find((task) => task.specialization === "industry_acceptance");
  const externalSource = plan.industryContext.productionLoop.source.externalProviderRequired;
  const source = taskRun(sourceTask, index, externalSource
    ? { result: "provider_records_read", externalProviderContacted: true, citations: [`provider://source/${index}`] }
    : { result: "document_parsed", citations: [`attachment://factory-${index}.xlsx#Sheet1!A1:F8`] });
  const producer = taskRun(producerTask, index, {
    result: "industry_scenario_delivered",
    sourceEvidenceRefs: [source.id],
    files: [{ path: `/tmp/industry-loop-${index}.md`, sha256: `sha_${index}` }],
  });
  const providerReceiptId = `provider_receipt_${index}`;
  const receiptId = `receipt_${index}`;
  const idempotencyKey = `industry_loop_${index}`;
  const write = taskRun(writeTask, index, {
    result: "provider_write_completed",
    externalProviderContacted: true,
    realProviderCall: true,
    providerReceiptId,
  });
  write.invocation = { effect: "write", receiptId, idempotencyKey };
  const qa = taskRun(qaTask, index, { result: "artifact_verification_passed", status: "passed" });
  const receipt = {
    receiptId,
    idempotencyKey,
    providerReceiptId,
    status: "completed",
    outputSchemaValidated: true,
    ...tenant,
  };
  const toolRuns = [source, producer, write, qa];
  return { toolRuns, receipts: [receipt], write };
}

function main() {
  assert.equal(demandSet.protocol, "lamboo.industry-production-loop-demand-set.v1");
  assert.equal(demandSet.cases.length, 3);
  assert.equal(new Set(demandSet.cases.map((item) => item.industryPackId)).size, 3);

  demandSet.cases.forEach((demand, index) => {
    const pack = getIndustryPack(demand.industryPackId);
    const blueprint = productionLoopBlueprint(pack);
    assert(blueprint, `${demand.industryPackId} needs a production loop blueprint`);
    assert.equal(blueprint.source.skillId, demand.sourceCapability);
    assert.equal(blueprint.write.skillId, demand.writeCapability);
    const plan = buildIndustryProductionLoopMissionPlan({
      pack,
      scenarioId: demand.scenarioId,
      ownerRequest: demand.ownerPhrase,
      sourceRefs: [`source://${demand.id}`],
    });
    assert.equal(plan.missionType, "industry_production_loop");
    assert.equal(plan.industryContext.productionLoop.protocol, INDUSTRY_PRODUCTION_LOOP_PROTOCOL);
    assert.equal(plan.tasks.length, 4);
    assert.deepEqual(
      plan.tasks.map((task) => task.specialization),
      ["authorized_source_retrieval", "industry_operations", "provider_write_delivery", "industry_acceptance"],
    );
    assert.equal(plan.tasks[2].outputContract.requiredFields.includes("providerReceiptId"), true);
    assert.equal(plan.tasks[3].dependsOn.includes(plan.tasks[2].id), true);
    assert.equal(plan.deliverables.some((item) => item.type === "external_operation_receipt"), true);

    if (["commerce", "manufacturing"].includes(demand.industryPackId)) {
      const fallback = selectProductionLoopWrite(blueprint, "google_workspace");
      assert.equal(fallback.skillId, "google_workspace");
      assert.equal(fallback.deliveryMode, "connected_account_self_test");
      const pilotPlan = buildIndustryProductionLoopMissionPlan({
        pack,
        scenarioId: demand.scenarioId,
        ownerRequest: demand.ownerPhrase,
        sourceRefs: [`source://${demand.id}/pilot`],
        writeSkillId: "google_workspace",
      });
      assert.equal(pilotPlan.industryContext.productionLoop.write.skillId, "google_workspace");
      assert.equal(pilotPlan.tasks[2].invocation.action, "send_email");
    }

    const evidence = completedEvidence(plan, index + 1);
    const receiptAudit = auditExternalOperationReceipts({ toolRuns: evidence.toolRuns, receipts: evidence.receipts });
    const tenantAudit = auditTenantIsolation({ tenant, toolRuns: evidence.toolRuns, receipts: evidence.receipts });
    const accepted = evaluateIndustryProductionLoop({ plan, toolRuns: evidence.toolRuns, receiptAudit, tenantAudit });
    assert.equal(accepted.status, "completed");
    assert.equal(accepted.completionClaimAllowed, true);
    assert.equal(accepted.providerReceiptId, `provider_receipt_${index + 1}`);

    const noReceiptRuns = evidence.toolRuns.map((run) => ({
      ...run,
      output: run.id === evidence.write.id ? { ...run.output, providerReceiptId: "" } : run.output,
    }));
    const noReceiptAudit = auditExternalOperationReceipts({ toolRuns: noReceiptRuns, receipts: [] });
    const rejected = evaluateIndustryProductionLoop({ plan, toolRuns: noReceiptRuns, receiptAudit: noReceiptAudit, tenantAudit });
    assert.equal(rejected.status, "blocked");
    assert.equal(rejected.completionClaimAllowed, false);
    assert(rejected.checks.some((check) => check.code === "PRODUCTION_LOOP_PROVIDER_RECEIPT" && !check.passed));
  });

  console.log(JSON.stringify({
    status: "passed",
    protocol: INDUSTRY_PRODUCTION_LOOP_PROTOCOL,
    loops: demandSet.cases.map((item) => `${item.industryPackId}:${item.sourceCapability}->${item.writeCapability}`),
    invariant: "No provider receipt, no completion claim; pilot fallbacks must be explicitly registered.",
  }, null, 2));
}

main();
