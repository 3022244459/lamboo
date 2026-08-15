"use strict";

const crypto = require("crypto");
const {
  buildCommerceOperationsReport,
  buildLocalServiceDailyList,
  buildManufacturingExceptionReport,
} = require("./demand-runtime");

const INDUSTRY_CLOSURE_PROTOCOL = "lamboo.industry-closure.v1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function asArray(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function slug(value = "value") {
  return String(value || "value").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "value";
}

function digest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function scenarioFromPack(pack = {}, scenarioId = "") {
  return asArray(pack.sellableScenarios).find((item) => item.id === scenarioId) || null;
}

function hasInputRecords(input = {}, key = "") {
  return asArray(input[key]).length > 0;
}

function projectItems(items = [], allowedTypes = []) {
  const allowed = new Set(asArray(allowedTypes));
  return allowed.size ? asArray(items).filter((item) => allowed.has(item.type)) : asArray(items);
}

function documentRecordProcessor(input = {}) {
  const sourceRefs = asArray(input.sourceRefs);
  const records = asArray(input.documentRows).map((record, index) => ({
    index: index + 1,
    ...record,
    sourceRef: String(record.sourceRef || sourceRefs[0] || ""),
  }));
  const todos = records
    .filter((record) => asArray(record.missingFields).length)
    .map((record) => ({
      type: "document_field_review",
      title: "Review missing document fields",
      detail: `Record ${record.orderNo || record.poNumber || record.index} needs ${record.missingFields.join(", ")}.`,
      severity: "medium",
      meta: record,
    }))
    .slice(0, 5);
  return {
    pack: "manufacturing",
    records,
    todos,
    sourceCounts: { documentRows: records.length },
  };
}

const PROCESSORS = Object.freeze({
  commerce_operations: buildCommerceOperationsReport,
  manufacturing_operations: buildManufacturingExceptionReport,
  service_operations: buildLocalServiceDailyList,
  document_records: documentRecordProcessor,
});

function buildIndustryScenarioMissionPlan({ pack = {}, scenarioId = "", ownerRequest = "", sourceRefs = [] } = {}) {
  const scenario = scenarioFromPack(pack, scenarioId);
  if (!scenario) throw new Error(`Unknown sellable scenario ${pack.id || "unknown"}/${scenarioId || "unknown"}.`);
  const producerId = `industry_${slug(scenario.id)}`;
  const qaId = `qa_${slug(scenario.id)}`;
  return {
    id: `plan_${slug(pack.id)}_${slug(scenario.id)}`,
    planVersion: "mission-plan.v2",
    missionTitle: scenario.title,
    missionType: "industry_scenario_delivery",
    understanding: ownerRequest || scenario.ownerOutcome,
    relationToPrevious: "new_mission",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    priority: "normal",
    ceoReply: `已按 ${pack.editionName} 的「${scenario.title}」交付合同开始执行。`,
    industryContext: {
      packId: pack.id,
      editionName: pack.editionName,
      scenarioId: scenario.id,
      scenarioTitle: scenario.title,
      sourceRefs: asArray(sourceRefs),
    },
    requiredCapabilities: ["industry operations", "evidence-based business analysis", "independent acceptance"],
    requiredTools: ["industry_scenario_delivery", "artifact_verification"],
    executionBudget: { maxTokens: 10000, maxCostCny: 3, maxDurationMs: 240000 },
    requiredPermissions: [],
    blockingConfig: [],
    missingInformation: [],
    contextUsed: { currentMissionId: "", artifactIds: [], dataSourceIds: asArray(sourceRefs), recipients: [], assumptions: [] },
    inputs: scenario.requiredInputGroups.map((group, index) => ({
      name: `source_group_${index + 1}`,
      source: group.join("|"),
      required: true,
      status: "provided_by_runtime",
    })),
    tasks: [
      {
        id: producerId,
        worker: "Code Agent",
        executionProtocol: "universal-agent.v1",
        specialization: "industry_operations",
        goal: scenario.ownerOutcome,
        requiredCapabilities: ["industry operations", "business analysis"],
        dependsOn: [],
        inputs: asArray(sourceRefs),
        reason: "The registered Industry Pack scenario needs one evidence-bound producer before independent QA.",
        expectedOutput: `${scenario.title} Markdown work product with source evidence and owner actions.`,
        acceptanceCriteria: clone(scenario.acceptanceCriteria),
        outputContract: {
          type: "markdown_report",
          description: scenario.ownerOutcome,
          formats: ["markdown"],
          requiredFields: ["packId", "scenarioId", "sourceRefs", "result", "qa"],
          artifactRequired: true,
        },
        acceptanceContract: {
          criteria: clone(scenario.acceptanceCriteria),
          evidenceRequired: ["sourceRefs", "ToolRun", "materialized Markdown"],
          reviewerCapabilities: ["independent acceptance", "evidence verification"],
          minimumScore: 90,
          maxReworkAttempts: 2,
        },
        budget: { estimatedTokens: 3000, maxTokens: 6000, maxCostCny: 2, maxDurationMs: 120000 },
        accessPolicy: {
          allowedToolIds: ["industry_scenario_delivery"],
          deniedToolIds: [],
          dataClassifications: ["customer_business_data"],
        },
        modelRequirements: { capabilities: ["analysis"], minimumContextTokens: 8000, allowExternalProvider: true },
      },
      {
        id: qaId,
        worker: "QA Agent",
        executionProtocol: "universal-agent.v1",
        specialization: "industry_acceptance",
        goal: `独立验收「${scenario.title}」的数据来源、内容、证据和安全边界。`,
        requiredCapabilities: ["independent acceptance", "evidence verification"],
        dependsOn: [producerId],
        inputs: [producerId],
        reason: "Independent QA must prove the industry output before the Mission can complete.",
        expectedOutput: "Acceptance report linked to the exact producer ToolRun and artifact.",
        acceptanceCriteria: ["producer artifact exists", "source evidence is traceable", "all scenario acceptance checks pass"],
        outputContract: {
          type: "acceptance_evidence",
          description: "Independent acceptance report for the industry scenario artifact.",
          formats: ["json", "markdown"],
          requiredFields: ["checks", "passed", "evidenceRefs"],
          artifactRequired: true,
        },
        acceptanceContract: {
          criteria: ["all producer criteria pass"],
          evidenceRequired: ["producer ToolRun", "source references", "artifact checksum"],
          reviewerCapabilities: ["independent acceptance", "evidence verification"],
          minimumScore: 90,
          maxReworkAttempts: 2,
        },
        budget: { estimatedTokens: 2000, maxTokens: 4000, maxCostCny: 1, maxDurationMs: 90000 },
        accessPolicy: {
          allowedToolIds: ["artifact_verification"],
          deniedToolIds: [],
          dataClassifications: ["customer_business_data"],
        },
        modelRequirements: { capabilities: ["verification"], minimumContextTokens: 6000, allowExternalProvider: true },
      },
    ],
    deliverables: [{
      id: `deliverable_${slug(scenario.id)}`,
      type: "markdown_report",
      title: scenario.title,
      outputFormat: "markdown",
      channel: "workspace",
      sourceType: "configured",
      recipient: "",
      artifactId: "",
      watchRule: "",
      outputLimit: 5,
      cadence: { value: 0, unit: "one_time", timeOfDay: "" },
      status: "planned",
      producerWorkPackageId: producerId,
      ownerVisibleResult: scenario.ownerOutcome,
      evidenceRefs: asArray(sourceRefs),
    }],
  };
}

function evaluateIndustryClosure({ pack = {}, scenario = {}, input = {}, output = {} } = {}) {
  const sourceRefs = asArray(input.sourceRefs);
  const checks = [
    { id: "pack_bound", passed: Boolean(pack.id && scenario.id), evidence: `${pack.id || ""}/${scenario.id || ""}` },
    { id: "source_evidence", passed: sourceRefs.length > 0, evidence: sourceRefs.join(", ") },
    { id: "real_input_records", passed: Object.values(output.sourceCounts || {}).some((count) => Number(count) > 0), evidence: JSON.stringify(output.sourceCounts || {}) },
    { id: "no_unapproved_external_write", passed: input.externalWritePerformed !== true, evidence: "read-only industry closure" },
  ];
  for (const section of asArray(scenario.outputSections)) {
    const items = asArray(output[section]);
    checks.push({
      id: `section_${slug(section)}_bounded`,
      passed: section === "records" ? items.length > 0 : items.length <= 5,
      evidence: `${section}:${items.length}`,
    });
  }
  return {
    protocol: `${INDUSTRY_CLOSURE_PROTOCOL}.qa`,
    passed: checks.every((check) => check.passed),
    checks,
    acceptanceCriteria: asArray(scenario.acceptanceCriteria),
  };
}

function executeIndustryClosure({ pack = {}, scenarioId = "", input = {} } = {}) {
  const scenario = scenarioFromPack(pack, scenarioId);
  if (!scenario) {
    return { protocol: INDUSTRY_CLOSURE_PROTOCOL, status: "blocked", code: "INDUSTRY_SCENARIO_NOT_REGISTERED", packId: pack.id || "", scenarioId };
  }
  const missingInputGroups = asArray(scenario.requiredInputGroups)
    .filter((group) => !asArray(group).some((key) => hasInputRecords(input, key)));
  if (missingInputGroups.length) {
    return {
      protocol: INDUSTRY_CLOSURE_PROTOCOL,
      status: "needs_config",
      code: "INDUSTRY_SCENARIO_INPUT_REQUIRED",
      packId: pack.id,
      scenarioId,
      missingInputGroups,
      sourceOptions: clone(scenario.sourceOptions || []),
      message: "Connect an authorized source or provide a real uploaded file/table before this scenario can run.",
    };
  }
  const sourceRefs = asArray(input.sourceRefs);
  if (!sourceRefs.length) {
    return {
      protocol: INDUSTRY_CLOSURE_PROTOCOL,
      status: "blocked",
      code: "INDUSTRY_SCENARIO_EVIDENCE_REQUIRED",
      packId: pack.id,
      scenarioId,
      message: "Industry scenario input needs at least one traceable source reference.",
    };
  }
  const processor = PROCESSORS[scenario.processor];
  if (!processor) {
    return { protocol: INDUSTRY_CLOSURE_PROTOCOL, status: "blocked", code: "INDUSTRY_SCENARIO_PROCESSOR_UNAVAILABLE", packId: pack.id, scenarioId };
  }
  const processed = processor({ ...input, sourceRefs });
  const output = {
    sourceCounts: clone(processed.sourceCounts || {}),
    risks: projectItems(processed.risks, scenario.riskTypes),
    opportunities: projectItems(processed.opportunities, scenario.opportunityTypes),
    todos: projectItems(processed.todos, scenario.todoTypes),
    records: asArray(processed.records),
  };
  const allowedSections = new Set(asArray(scenario.outputSections));
  for (const key of ["risks", "opportunities", "todos", "records"]) {
    if (!allowedSections.has(key)) delete output[key];
  }
  const qa = evaluateIndustryClosure({ pack, scenario, input: { ...input, sourceRefs }, output });
  const result = {
    protocol: INDUSTRY_CLOSURE_PROTOCOL,
    status: qa.passed ? "completed" : "blocked",
    code: qa.passed ? "INDUSTRY_SCENARIO_COMPLETED" : "INDUSTRY_SCENARIO_QA_FAILED",
    packId: pack.id,
    editionName: pack.editionName,
    scenarioId: scenario.id,
    scenarioTitle: scenario.title,
    ownerOutcome: scenario.ownerOutcome,
    sourceRefs,
    result: output,
    kpis: clone(scenario.kpis || []),
    externalActions: [],
    sideEffectStatus: "not_requested",
    qa,
  };
  result.digest = digest(result);
  return result;
}

function renderIndustryClosureMarkdown(closure = {}) {
  const lines = [
    `# ${closure.scenarioTitle || "Industry delivery"}`,
    "",
    `- 行业版本：${closure.editionName || closure.packId || ""}`,
    `- 场景：${closure.scenarioId || ""}`,
    `- 状态：${closure.status || ""}`,
    `- 证据来源：${asArray(closure.sourceRefs).join("、")}`,
    "",
    `## 老板结果`,
    "",
    closure.ownerOutcome || "",
  ];
  const labels = { risks: "风险", opportunities: "机会", todos: "行动", records: "结构化记录" };
  for (const key of ["risks", "opportunities", "todos", "records"]) {
    if (!Array.isArray(closure.result?.[key])) continue;
    lines.push("", `## ${labels[key]}`);
    if (!closure.result[key].length) lines.push("", "- 当前证据中未发现该类项。");
    closure.result[key].forEach((item, index) => {
      lines.push("", `- ${index + 1}. ${item.title || item.orderNo || item.poNumber || item.type || "record"}：${item.detail || JSON.stringify(item)}`);
    });
  }
  lines.push("", "## QA", "");
  for (const check of asArray(closure.qa?.checks)) lines.push(`- ${check.passed ? "通过" : "失败"}：${check.id}（${check.evidence || ""}）`);
  lines.push("", `证据摘要：${closure.digest || ""}`, "");
  return lines.join("\n");
}

module.exports = {
  INDUSTRY_CLOSURE_PROTOCOL,
  buildIndustryScenarioMissionPlan,
  evaluateIndustryClosure,
  executeIndustryClosure,
  renderIndustryClosureMarkdown,
  scenarioFromPack,
};
