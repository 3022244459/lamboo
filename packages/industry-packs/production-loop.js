"use strict";

const crypto = require("node:crypto");
const { buildIndustryScenarioMissionPlan, scenarioFromPack } = require("./closure-runtime");

const INDUSTRY_PRODUCTION_LOOP_PROTOCOL = "lamboo.industry-production-loop.v1";

const INDUSTRY_PRODUCTION_LOOP_BLUEPRINTS = Object.freeze({
  commerce: Object.freeze({
    packId: "commerce",
    scenarioId: "multi_channel_customer_service",
    source: Object.freeze({
      skillId: "google_workspace",
      action: "list_messages",
      externalProviderRequired: true,
      description: "Read authorized customer-service messages from a connected business mailbox.",
    }),
    write: Object.freeze({
      skillId: "enterprise_webhook_connector",
      action: "send_notification",
      effect: "write",
      eventType: "lamboo.commerce.risk_escalation",
      description: "Create an idempotent risk escalation in the authorized enterprise gateway.",
    }),
    writeFallbacks: Object.freeze([
      Object.freeze({
        skillId: "google_workspace",
        action: "send_email",
        effect: "write",
        eventType: "lamboo.commerce.risk_escalation",
        deliveryMode: "connected_account_self_test",
        description: "Send the verified risk escalation to the connected Google account during an explicitly approved pilot test.",
      }),
    ]),
  }),
  manufacturing: Object.freeze({
    packId: "manufacturing",
    scenarioId: "document_order_extraction",
    source: Object.freeze({
      skillId: "document_office",
      action: "parse_document",
      externalProviderRequired: false,
      description: "Parse a real uploaded Excel, PDF, Word, or PowerPoint document with source citations.",
    }),
    write: Object.freeze({
      skillId: "enterprise_webhook_connector",
      action: "send_notification",
      effect: "write",
      eventType: "lamboo.factory.exception_escalation",
      description: "Send the verified production exception to an authorized enterprise gateway.",
    }),
    writeFallbacks: Object.freeze([
      Object.freeze({
        skillId: "google_workspace",
        action: "send_email",
        effect: "write",
        eventType: "lamboo.factory.exception_escalation",
        deliveryMode: "connected_account_self_test",
        description: "Send the verified production exception to the connected Google account during an explicitly approved pilot test.",
      }),
    ]),
  }),
  local_service: Object.freeze({
    packId: "local_service",
    scenarioId: "appointment_followup",
    source: Object.freeze({
      skillId: "google_workspace",
      action: "list_calendar_events",
      externalProviderRequired: true,
      description: "Read real appointments from the connected Google Calendar account.",
    }),
    write: Object.freeze({
      skillId: "google_workspace",
      action: "create_calendar_event",
      effect: "write",
      eventType: "lamboo.service.followup_scheduled",
      description: "Create the approved follow-up event in Google Calendar with an idempotency marker.",
    }),
  }),
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function list(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function text(value = "") {
  return String(value ?? "").trim();
}

function stableDigest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function productionLoopBlueprint(packOrId = "") {
  const packId = text(typeof packOrId === "string" ? packOrId : packOrId?.id);
  const blueprint = INDUSTRY_PRODUCTION_LOOP_BLUEPRINTS[packId];
  return blueprint ? clone(blueprint) : null;
}

function selectProductionLoopWrite(blueprint = {}, skillId = "") {
  const candidates = [blueprint.write, ...list(blueprint.writeFallbacks)].filter(Boolean);
  if (!skillId) return candidates[0] ? clone(candidates[0]) : null;
  const selected = candidates.find((candidate) => text(candidate.skillId) === text(skillId));
  return selected ? clone(selected) : null;
}

function productionLoopSourceTask(blueprint = {}, sourceRefs = []) {
  const source = blueprint.source || {};
  return {
    id: `source_${blueprint.packId}`,
    worker: "Code Agent",
    executionProtocol: "universal-agent.v1",
    specialization: "authorized_source_retrieval",
    goal: source.description,
    requiredCapabilities: ["authorized data retrieval", "source evidence"],
    dependsOn: [],
    inputs: list(sourceRefs),
    expectedOutput: "A completed ToolRun with traceable source records and no invented provider state.",
    acceptanceCriteria: [
      "the configured source returns concrete records or an exact needs_config state",
      "every record keeps a provider, file, message, event, or cell reference",
      "mock output is forbidden in a production loop",
    ],
    outputContract: {
      type: "source_evidence",
      formats: ["json"],
      requiredFields: source.externalProviderRequired
        ? ["externalProviderContacted", "result"]
        : ["result", "citations"],
      artifactRequired: false,
    },
    invocation: {
      skillId: source.skillId,
      action: source.action,
      mode: "real",
      sourceRefs: list(sourceRefs),
    },
    accessPolicy: {
      allowedToolIds: [source.skillId],
      deniedToolIds: [],
      dataClassifications: ["customer_business_data"],
    },
  };
}

function productionLoopWriteTask(blueprint = {}, producerTaskId = "", selectedWrite = null) {
  const write = selectedWrite || blueprint.write || {};
  return {
    id: `write_${blueprint.packId}`,
    worker: "CS Agent",
    executionProtocol: "universal-agent.v1",
    specialization: "provider_write_delivery",
    goal: write.description,
    requiredCapabilities: ["external business operation", "idempotent delivery", "provider receipt"],
    dependsOn: [producerTaskId],
    inputs: [producerTaskId],
    expectedOutput: "A durable external-operation receipt containing the provider receipt id.",
    acceptanceCriteria: [
      "the provider was contacted by the real adapter",
      "the operation has a deterministic idempotency key",
      "the completed result contains a provider receipt id",
      "an ambiguous provider response pauses for reconciliation and is never blindly retried",
    ],
    outputContract: {
      type: "external_operation_receipt",
      formats: ["json"],
      requiredFields: ["providerReceiptId", "externalProviderContacted", "realProviderCall"],
      artifactRequired: true,
    },
    invocation: {
      skillId: write.skillId,
      action: write.action,
      mode: "real",
      effect: "write",
      eventType: write.eventType,
      deliveryMode: write.deliveryMode || "authorized_enterprise_channel",
      idempotencyKeySource: "missionId+workPackageId+inputDigest",
      payloadFrom: producerTaskId,
    },
    acceptanceContract: {
      criteria: ["provider receipt persisted", "receipt audit passed", "tenant scope preserved"],
      evidenceRequired: ["ToolRun", "durable receipt", "provider receipt id"],
      reviewerCapabilities: ["external operation verification"],
      minimumScore: 100,
      maxReworkAttempts: 0,
    },
    accessPolicy: {
      allowedToolIds: [write.skillId],
      deniedToolIds: [],
      approvalMode: "request",
      dataClassifications: ["customer_business_data"],
    },
    requiredPermissions: ["network_write"],
  };
}

function buildIndustryProductionLoopMissionPlan({
  pack = {},
  scenarioId = "",
  ownerRequest = "",
  sourceRefs = [],
  writeSkillId = "",
} = {}) {
  const blueprint = productionLoopBlueprint(pack);
  if (!blueprint) throw new Error(`Industry production loop is not registered for ${pack.id || "unknown"}.`);
  const selectedScenarioId = text(scenarioId || blueprint.scenarioId);
  if (!scenarioFromPack(pack, selectedScenarioId)) {
    throw new Error(`Unknown sellable scenario ${pack.id || "unknown"}/${selectedScenarioId || "unknown"}.`);
  }
  const plan = buildIndustryScenarioMissionPlan({
    pack,
    scenarioId: selectedScenarioId,
    ownerRequest,
    sourceRefs,
  });
  const producer = plan.tasks[0];
  const qa = plan.tasks[1];
  const sourceTask = productionLoopSourceTask(blueprint, sourceRefs);
  const selectedWrite = selectProductionLoopWrite(blueprint, writeSkillId);
  if (!selectedWrite) {
    const error = new Error(`Industry production loop write capability ${writeSkillId || "unknown"} is not registered for ${pack.id || "unknown"}.`);
    error.code = "INDUSTRY_PRODUCTION_LOOP_WRITE_NOT_REGISTERED";
    throw error;
  }
  const writeTask = productionLoopWriteTask(blueprint, producer.id, selectedWrite);
  producer.dependsOn = [sourceTask.id];
  producer.inputs = [sourceTask.id];
  producer.inputBindings = {
    sourceToolRun: sourceTask.id,
    scenarioInput: "project source records into the registered scenario.requiredInputGroups without inventing fields",
    preserveSourceRefs: true,
  };
  qa.dependsOn = [producer.id, writeTask.id];
  qa.inputs = [producer.id, writeTask.id];
  qa.acceptanceCriteria = [
    "source ToolRun proves real records or a real uploaded document",
    "producer artifact exists and preserves source references",
    "external write has a durable completed receipt and provider receipt id",
    "tenant isolation audit passes",
  ];
  qa.acceptanceContract.criteria = [...qa.acceptanceCriteria];
  qa.acceptanceContract.evidenceRequired = [
    "source ToolRun",
    "producer ToolRun",
    "external write ToolRun",
    "durable provider receipt",
    "tenant isolation audit",
  ];
  plan.id = `plan_${pack.id}_${selectedScenarioId}_production_loop`;
  plan.missionType = "industry_production_loop";
  plan.requiredCapabilities = [...new Set([
    ...(plan.requiredCapabilities || []),
    "authorized source retrieval",
    "external business operation",
    "provider receipt reconciliation",
  ])];
  plan.requiredTools = [...new Set([
    blueprint.source.skillId,
    "industry_scenario_delivery",
    blueprint.write.skillId,
    "artifact_verification",
  ])];
  plan.requiredPermissions = ["network_write"];
  plan.tasks = [sourceTask, producer, writeTask, qa];
  plan.industryContext.productionLoop = {
    protocol: INDUSTRY_PRODUCTION_LOOP_PROTOCOL,
    source: clone(blueprint.source),
    write: clone(selectedWrite),
    writeCandidates: [blueprint.write, ...list(blueprint.writeFallbacks)].filter(Boolean).map(clone),
    completionRule: "source+analysis+provider_write_receipt+independent_qa",
    falseSuccessForbidden: true,
  };
  plan.deliverables.push({
    id: `deliverable_${pack.id}_provider_receipt`,
    type: "external_operation_receipt",
    title: `${pack.editionName} 外部执行回执`,
    outputFormat: "json",
    channel: "workspace",
    sourceType: "provider_receipt",
    recipient: "",
    status: "planned",
    producerWorkPackageId: writeTask.id,
    ownerVisibleResult: "显示真实服务商回执、幂等键摘要和失败/对账状态。",
    evidenceRefs: [],
  });
  plan.productionLoopDigest = stableDigest({
    packId: pack.id,
    scenarioId: selectedScenarioId,
    source: blueprint.source,
    write: selectedWrite,
    tasks: plan.tasks.map((task) => ({ id: task.id, dependsOn: task.dependsOn, invocation: task.invocation })),
  });
  return plan;
}

function runByTaskId(toolRuns = [], taskId = "") {
  return list(toolRuns)
    .filter((run) => text(run.workPackageId || run.input?.payload?.workPackageId || run.input?.workPackageId) === taskId)
    .sort((left, right) => text(right.updatedAt || right.createdAt).localeCompare(text(left.updatedAt || left.createdAt)))[0] || null;
}

function evaluateIndustryProductionLoop({ plan = {}, toolRuns = [], receiptAudit = {}, tenantAudit = {} } = {}) {
  const loop = plan.industryContext?.productionLoop || {};
  const sourceTask = list(plan.tasks).find((task) => task.specialization === "authorized_source_retrieval");
  const producerTask = list(plan.tasks).find((task) => task.specialization === "industry_operations");
  const writeTask = list(plan.tasks).find((task) => task.specialization === "provider_write_delivery");
  const qaTask = list(plan.tasks).find((task) => task.specialization === "industry_acceptance");
  const sourceRun = runByTaskId(toolRuns, sourceTask?.id);
  const producerRun = runByTaskId(toolRuns, producerTask?.id);
  const writeRun = runByTaskId(toolRuns, writeTask?.id);
  const qaRun = runByTaskId(toolRuns, qaTask?.id);
  const writeOperation = list(receiptAudit.operations).find((operation) => (
    text(operation.toolRunId) === text(writeRun?.id || writeRun?.toolRunId)
  ));
  const externalSource = loop.source?.externalProviderRequired === true;
  const sourceEvidence = externalSource
    ? sourceRun?.output?.externalProviderContacted === true
    : Boolean(
      list(sourceRun?.output?.citations).length
      || sourceRun?.output?.documentSource?.id
      || sourceRun?.output?.file?.sha256
      || list(sourceRun?.output?.files).some((file) => file.sha256),
    );
  const providerReceiptId = text(writeRun?.output?.providerReceiptId || writeOperation?.providerReceiptId);
  const checks = [
    { code: "PRODUCTION_LOOP_REGISTERED", passed: loop.protocol === INDUSTRY_PRODUCTION_LOOP_PROTOCOL },
    { code: "PRODUCTION_LOOP_SOURCE_COMPLETED", passed: sourceRun?.status === "completed" },
    { code: "PRODUCTION_LOOP_REAL_SOURCE_EVIDENCE", passed: sourceEvidence },
    { code: "PRODUCTION_LOOP_ANALYSIS_COMPLETED", passed: producerRun?.status === "completed" },
    { code: "PRODUCTION_LOOP_EXTERNAL_WRITE_COMPLETED", passed: writeRun?.status === "completed" },
    { code: "PRODUCTION_LOOP_PROVIDER_CONTACTED", passed: writeRun?.output?.externalProviderContacted === true },
    { code: "PRODUCTION_LOOP_PROVIDER_RECEIPT", passed: Boolean(providerReceiptId), evidence: providerReceiptId },
    { code: "PRODUCTION_LOOP_DURABLE_RECEIPT_AUDIT", passed: writeOperation?.verified === true },
    { code: "PRODUCTION_LOOP_TENANT_ISOLATION", passed: tenantAudit.status === "passed" },
    {
      code: "PRODUCTION_LOOP_INDEPENDENT_QA",
      passed: qaRun?.status === "completed" && (
        qaRun?.output?.status === "passed"
        || qaRun?.output?.acceptanceReport?.passed === true
        || qaRun?.output?.result === "artifact_verification_passed"
      ),
    },
  ];
  const reconciliationRequired = receiptAudit.status === "needs_reconciliation"
    || writeOperation?.reconciliationRequired === true;
  const passed = checks.every((check) => check.passed);
  return {
    protocol: `${INDUSTRY_PRODUCTION_LOOP_PROTOCOL}.acceptance`,
    status: passed ? "completed" : reconciliationRequired ? "needs_reconciliation" : "blocked",
    passed,
    packId: text(plan.industryContext?.packId),
    scenarioId: text(plan.industryContext?.scenarioId),
    sourceToolRunId: text(sourceRun?.id || sourceRun?.toolRunId),
    producerToolRunId: text(producerRun?.id || producerRun?.toolRunId),
    writeToolRunId: text(writeRun?.id || writeRun?.toolRunId),
    qaToolRunId: text(qaRun?.id || qaRun?.toolRunId),
    providerReceiptId,
    reconciliationRequired,
    checks,
    completionClaimAllowed: passed,
  };
}

module.exports = {
  INDUSTRY_PRODUCTION_LOOP_PROTOCOL,
  INDUSTRY_PRODUCTION_LOOP_BLUEPRINTS,
  buildIndustryProductionLoopMissionPlan,
  evaluateIndustryProductionLoop,
  productionLoopBlueprint,
  selectProductionLoopWrite,
};
