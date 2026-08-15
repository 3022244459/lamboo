const fs = require("node:fs");
const path = require("node:path");

const {
  applyMissionFollowUp,
  bindPlannedCommandToConversation,
  bindPlannedCommandToOwnerInputContext,
  blockedCeoResultFromError,
  buildCeoContextMemory,
  buildMissionFinalArtifactIntegrityReport,
  createMissionFromPlannedCommand,
  createMissionShellFromPlan,
  executePlannedCeoCommand,
  extractOwnerClarificationItems,
  executeCeoCommand,
  executeMissionStage,
  inferDeliveryRequirements,
  missionPlanExecutionBlocker,
  missionPlanNeedsInternalRepair,
  missionPlanHasExecutableWork,
  persistBlockedMissionPlan,
  normalizeMissionPlan,
  normalizeMissionPlanCritique,
  reconcileMissionPlanDeterministicContracts,
  runMissionPipeline,
  stageArtifactSchema,
  storeAttachmentBuffer,
  storeUploadedAttachment,
  updateSkillIntegrationConfig,
  verifyMissionPlan,
} = require("../server");

function assert(name, condition, detail = "") {
  if (!condition) {
    throw new Error(`${name}${detail ? `: ${detail}` : ""}`);
  }
}

function testData() {
  return {
    profile: {
      ownerName: "tester",
      email: { enabled: false },
      deployment: { ready: false },
    },
    tickets: [],
    workflowRuns: [],
    evaluations: [],
    knowledgeDocuments: [],
    missions: [],
    dataSources: [],
    attachments: [],
    documentSources: [],
  };
}

function runDynamicWorkPackageResultSchemaCheck() {
  const schema = stageArtifactSchema("universal", {
    workPackageContext: {
      outputContract: {
        requiredFields: ["layout", "input_fields", "metrics.total"],
      },
    },
  });
  assert("Universal result schema requires declared top-level fields", schema.properties.result.required.includes("layout") && schema.properties.result.required.includes("input_fields"));
  assert("Universal result schema requires declared nested object", schema.properties.result.required.includes("metrics"));
  assert("Universal result schema requires declared nested field", schema.properties.result.properties.metrics.required.includes("total"));
}

function runDeterministicVerifierAuthorityCheck() {
  const rawCritique = {
    status: "invalid",
    shouldReplan: true,
    issues: [
      { code: "SKILL_CAPABILITY_NOT_READY", severity: "blocking", target: "courier_notifications", message: "Courier is missing." },
      { code: "UNJUSTIFIED_NOTIFICATION_CAPABILITY", severity: "replan", target: "requiredCapabilities", message: "Notification is unjustified." },
      { code: "UNAUTHORIZED_EXTERNAL_EMAIL_CHANNEL", severity: "replan", target: "deliverables", message: "Email is unauthorized." },
      { code: "SEMANTIC_SCOPE_MISMATCH", severity: "replan", target: "understanding", message: "The result does not match the founder request." },
    ],
  };
  const critique = normalizeMissionPlanCritique(rawCritique, {
    founderCommand: "制作一个本地网页工具",
    deterministicVerification: { issues: [] },
  });
  assert("Plan Critic cannot invent skill readiness blockers", !critique.issues.some((issue) => issue.code === "SKILL_CAPABILITY_NOT_READY"));
  assert("Plan Critic cannot invent optional notification blockers", !critique.issues.some((issue) => issue.code === "UNJUSTIFIED_NOTIFICATION_CAPABILITY"));
  assert("Plan Critic cannot invent external channel blockers", !critique.issues.some((issue) => issue.code === "UNAUTHORIZED_EXTERNAL_EMAIL_CHANNEL"));
  assert("Plan Critic keeps semantic findings", critique.issues.some((issue) => issue.code === "SEMANTIC_SCOPE_MISMATCH"));

  const dependencyCritique = normalizeMissionPlanCritique({
    status: "invalid",
    shouldReplan: true,
    issues: [{
      code: "MISMATCHED_CAPABILITY",
      severity: "replan",
      target: "tasks.validate-report.dependsOn",
      message: "validate-report should directly depend on synthesize-report instead of research-review.",
    }],
  }, {
    founderCommand: "Validate the final report.",
    deterministicVerification: { issues: [] },
    plan: {
      tasks: [
        { id: "research-review", dependsOn: [] },
        { id: "synthesize-report", dependsOn: [] },
        { id: "validate-report", dependsOn: ["research-review", "synthesize-report"] },
      ],
    },
  });
  assert("Plan Critic cannot reject dependencies that already exist in the current DAG", dependencyCritique.issues.length === 0 && dependencyCritique.shouldReplan === false);

  const concreteContractCritique = normalizeMissionPlanCritique({
    status: "invalid",
    shouldReplan: true,
    issues: [
      {
        code: "CAPABILITY_GAP",
        severity: "replan",
        target: "tasks[0] (develop)",
        message: "The artifact has no declared file format.",
      },
      {
        code: "SEMANTIC_FAKE_COMPLETION",
        severity: "replan",
        target: "missionPlan.ceoReply",
        message: "The planning reply claims completion.",
      },
    ],
  }, {
    founderCommand: "Build a responsive calculator.",
    deterministicVerification: { issues: [] },
    plan: {
      ceoReply: "After completion you will receive a responsive calculator.",
      tasks: [{ id: "develop", outputContract: { artifactRequired: true, formats: ["html"] } }],
    },
  });
  assert("Plan Critic cannot deny a declared concrete output format", !concreteContractCritique.issues.some((issue) => issue.code === "CAPABILITY_GAP"));
  assert("Plan Critic cannot treat future delivery wording as fake completion", !concreteContractCritique.issues.some((issue) => issue.code === "SEMANTIC_FAKE_COMPLETION"));
}

function runDeterministicContractReconciliationCheck() {
  const plan = normalizeMissionPlan({
    missionTitle: "Current product research",
    missionType: "research",
    shouldCreateNewMission: true,
    requiredCapabilities: ["web_research"],
    tasks: [],
    deliverables: [{
      id: "research-data",
      type: "research_data",
      outputLimit: 1,
      researchSpec: {
        query: "AI customer service products",
        requiredFields: ["name", "website"],
        limit: 1,
      },
    }],
  }, "研究当前适合小团队的 4 个 AI 客服产品。", {
    founderCommand: "研究当前适合小团队的 4 个 AI 客服产品。",
  });
  reconcileMissionPlanDeterministicContracts(plan, {
    founderCommand: "研究当前适合小团队的 4 个 AI 客服产品。",
  });
  assert("Explicit research quantity aligns outputLimit", plan.deliverables[0].outputLimit === 4);
  assert("Explicit research quantity aligns researchSpec.limit", plan.deliverables[0].researchSpec.limit === 4);
  assert("Contract reconciliation is auditable", plan.contractReconciliations?.[0]?.code === "EXPLICIT_OUTPUT_LIMIT_ALIGNED");

  const producerPlan = normalizeMissionPlan({
    missionTitle: "Research report producer alignment",
    missionType: "research",
    shouldCreateNewMission: true,
    requiredTools: ["web_research", "file_system_read", "file_system_write"],
    tasks: [
      {
        id: "research-producer",
        executionProtocol: "universal-agent.v1",
        requiredCapabilities: ["web_research", "source_analysis"],
        accessPolicy: { allowedToolIds: ["web_research", "file_system_read", "file_system_write"] },
        outputContract: { type: "research_report", formats: ["markdown"], artifactRequired: true },
      },
      {
        id: "research-reviewer",
        executionProtocol: "universal-agent.v1",
        requiredCapabilities: ["acceptance_testing", "artifact_validation"],
        dependsOn: ["research-producer"],
        outputContract: { type: "research_report", formats: ["markdown"], artifactRequired: true },
      },
    ],
    deliverables: [{
      id: "research-report",
      type: "research_report",
      outputFormat: "markdown",
      producerWorkPackageId: "research-reviewer",
    }],
  }, "Research current products.", { founderCommand: "Research current products." });
  reconcileMissionPlanDeterministicContracts(producerPlan, { founderCommand: "Research current products." });
  assert("Deliverable producer alignment excludes a same-type independent reviewer", producerPlan.deliverables[0].producerWorkPackageId === "research-producer");
  assert("Local file primitives stay out of top-level external tools", !producerPlan.requiredTools.includes("file_system_read") && !producerPlan.requiredTools.includes("file_system_write"));
  assert("External tools remain declared at plan level", producerPlan.requiredTools.includes("web_research"));

  const appPlan = normalizeMissionPlan({
    missionTitle: "Responsive calculator",
    missionType: "app_generation",
    shouldCreateNewMission: true,
    tasks: [{
      id: "develop",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["frontend_development", "web_app"],
      outputContract: { type: "code", formats: ["html"], artifactRequired: true },
      acceptanceContract: { criteria: ["The calculator works."], reviewerCapabilities: ["acceptance_testing"] },
    }],
    deliverables: [{
      id: "calculator",
      type: "code",
      outputFormat: "text/html",
      channel: "workspace",
      producerWorkPackageId: "develop",
    }],
  }, "Build a responsive calculator.", { founderCommand: "Build a responsive calculator." });
  const appVerification = verifyMissionPlan(appPlan, { founderCommand: "Build a responsive calculator." }, testData());
  assert("HTML MIME code delivery satisfies an app mission outcome", !appVerification.issues.some((issue) => issue.code === "MISSION_TYPE_DELIVERABLE_MISMATCH"));

  const qaReportPlan = normalizeMissionPlan({
    missionTitle: "QA report delivery",
    missionType: "document_generation",
    shouldCreateNewMission: true,
    tasks: [{
      id: "qa-review",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["acceptance_testing", "artifact_validation"],
      outputContract: { type: "qa_report", formats: ["text/markdown"], artifactRequired: true },
      acceptanceContract: { criteria: ["Report contains an explicit verdict."], reviewerCapabilities: ["acceptance_testing"] },
    }],
    deliverables: [{
      id: "delivery-report",
      type: "report",
      outputFormat: "text/markdown",
      channel: "workspace",
      producerWorkPackageId: "qa-review",
    }],
  }, "Deliver the QA report.", { founderCommand: "Deliver the QA report." });
  const qaReportVerification = verifyMissionPlan(qaReportPlan, { founderCommand: "Deliver the QA report." }, testData());
  assert("Independent reviewer can materialize its declared QA report", !qaReportVerification.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_PRODUCER"));

  const chineseAcceptancePlan = normalizeMissionPlan({
    missionTitle: "晚餐投票程序",
    missionType: "app_generation",
    shouldCreateNewMission: true,
    tasks: [
      {
        id: "implement-poll",
        executionProtocol: "universal-agent.v1",
        requiredCapabilities: ["frontend_development", "web_app"],
        goal: "实现中餐、西餐和藏餐三个选项的投票页面。",
        outputContract: { type: "web_app", formats: ["html"], artifactRequired: true },
      },
      {
        id: "accept-poll",
        executionProtocol: "universal-agent.v1",
        requiredCapabilities: ["acceptance_testing", "artifact_validation"],
        dependsOn: ["implement-poll"],
        goal: "独立验收投票页面并生成验收报告。",
        expectedOutput: "投票页面验收报告",
        outputContract: { type: "report", formats: ["markdown"], artifactRequired: true },
      },
    ],
    deliverables: [
      { id: "poll-app", type: "web_app", title: "晚餐投票页面", outputFormat: "html", producerWorkPackageId: "implement-poll" },
      { id: "acceptance", type: "report", title: "投票页面验收报告", outputFormat: "markdown", producerWorkPackageId: "implement-poll" },
    ],
  }, "做一个晚餐投票程序，想知道公司员工想吃中餐、西餐还是藏餐", {
    founderCommand: "做一个晚餐投票程序，想知道公司员工想吃中餐、西餐还是藏餐",
  });
  reconcileMissionPlanDeterministicContracts(chineseAcceptancePlan, {
    founderCommand: "做一个晚餐投票程序，想知道公司员工想吃中餐、西餐还是藏餐",
  });
  assert(
    "Chinese acceptance report stays bound to the independent reviewer",
    chineseAcceptancePlan.deliverables.find((item) => item.id === "acceptance")?.producerWorkPackageId === "accept-poll",
  );
  const chineseAcceptanceVerification = verifyMissionPlan(chineseAcceptancePlan, {
    founderCommand: "做一个晚餐投票程序，想知道公司员工想吃中餐、西餐还是藏餐",
  }, testData());
  assert(
    "Chinese acceptance evidence does not trigger producer repair",
    !chineseAcceptanceVerification.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_PRODUCER"),
    JSON.stringify(chineseAcceptanceVerification.issues),
  );

  const unauthorizedEmailPlan = normalizeMissionPlan({
    missionTitle: "Workspace report",
    missionType: "document_generation",
    shouldCreateNewMission: true,
    contextUsed: { recipients: ["invented@example.invalid"] },
    tasks: [],
    deliverables: [{
      id: "report",
      type: "document",
      outputFormat: "markdown",
      channel: "email",
      recipient: "invented@example.invalid",
    }],
  }, "Create a workspace report.", { founderCommand: "Create a workspace report." });
  reconcileMissionPlanDeterministicContracts(unauthorizedEmailPlan, { founderCommand: "Create a workspace report." });
  assert("Unrequested external email channel is reduced to workspace delivery", unauthorizedEmailPlan.deliverables[0].channel === "workspace");
  assert("Unrequested model-invented recipients are removed", unauthorizedEmailPlan.deliverables[0].recipient === "" && unauthorizedEmailPlan.contextUsed.recipients.length === 0);

  const missingInputPlan = normalizeMissionPlan({
    missionTitle: "Contract review",
    missionType: "document_review",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ id: "review", type: "document", outputFormat: "markdown", channel: "workspace" }],
  }, "Review the supplier contract that has not been uploaded.", {
    founderCommand: "Review the supplier contract that has not been uploaded.",
    uploadedAttachments: [],
  });
  reconcileMissionPlanDeterministicContracts(missingInputPlan, {
    founderCommand: "Review the supplier contract that has not been uploaded.",
    uploadedAttachments: [],
  });
  const missingInputVerification = verifyMissionPlan(missingInputPlan, {
    founderCommand: "Review the supplier contract that has not been uploaded.",
  }, testData());
  assert("Explicitly missing referenced input blocks execution", missingInputVerification.status === "blocked" && missingInputVerification.issues.some((issue) => issue.code === "MISSING_REQUIRED_INFORMATION"));

  const partialBusinessFactsPlan = normalizeMissionPlan({
    missionTitle: "售后异常调查与处理草案",
    missionType: "customer_complaint_resolution",
    shouldCreateNewMission: true,
    requiresUserInput: true,
    missingInformation: ["承运商与具体停滞原因", "补偿审批阈值"],
    tasks: [{
      id: "analyze-known-facts",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["business_analysis", "customer_success"],
      goal: "基于老板已提供的订单、金额、客户等级和时间信息形成调查摘要与处理草案。",
      outputContract: { type: "document", formats: ["markdown"], artifactRequired: true },
      accessPolicy: { allowedToolIds: [], requiredPermissions: [] },
      approvalPolicy: { required: false },
    }],
    deliverables: [{
      id: "complaint-draft",
      type: "document",
      outputFormat: "markdown",
      channel: "workspace",
      producerWorkPackageId: "analyze-known-facts",
    }],
  }, "先调查并形成售后处理草案，未知物流事实不要猜。", {
    founderCommand: "先调查并形成售后处理草案，未知物流事实不要猜。",
  });
  reconcileMissionPlanDeterministicContracts(partialBusinessFactsPlan, {
    founderCommand: "先调查并形成售后处理草案，未知物流事实不要猜。",
  });
  assert("Missing business facts do not freeze safe read-only work", partialBusinessFactsPlan.requiresUserInput === false);
  assert(
    "Partial execution records pending facts and no-fabrication acceptance",
    partialBusinessFactsPlan.tasks[0].pendingInformation?.length === 2
      && partialBusinessFactsPlan.tasks[0].acceptanceCriteria?.some((item) => item.includes("待核验")),
  );

  const readOnlyDraftWithInventedPermissions = normalizeMissionPlan({
    missionTitle: "售后异常处理建议与客户回复草稿",
    missionType: "customer_complaint_resolution",
    shouldCreateNewMission: true,
    requiredPermissions: [
      { capabilityId: "better_auth_identity", permission: "customer:read", role: "", requiresTwoFactor: true },
      { capabilityId: "better_auth_identity", permission: "refund:approve", role: "", requiresTwoFactor: true },
    ],
    tasks: [{
      id: "draft-resolution",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["business_analysis", "customer_success"],
      goal: "根据老板提供的事实形成处理建议和客户回复草稿，不执行退款、不联系客户。",
      outputContract: { type: "document", formats: ["markdown"], artifactRequired: true },
      requiredPermissions: [{ capabilityId: "better_auth_identity", permission: "refund:approve" }],
      accessPolicy: { allowedToolIds: [], requiredPermissions: ["refund:approve"] },
      approvalPolicy: { required: false },
    }],
    deliverables: [{
      id: "resolution-draft",
      type: "document",
      outputFormat: "markdown",
      channel: "workspace",
      producerWorkPackageId: "draft-resolution",
    }],
    founderIntent: {
      outcomeMode: "execute",
      executionMode: "one_time",
      dataScope: "none",
      requestedOutcome: "生成售后处理建议和客户回复草稿",
      requestedArtifacts: ["document"],
      requestedSideEffects: [],
      requestedDataSources: [],
      requiresExternalAction: false,
    },
  }, "根据以下事实给我处理建议和客户回复草稿，不要执行退款，也不要联系客户。", {
    founderCommand: "根据以下事实给我处理建议和客户回复草稿，不要执行退款，也不要联系客户。",
  });
  reconcileMissionPlanDeterministicContracts(readOnlyDraftWithInventedPermissions, {
    founderCommand: "根据以下事实给我处理建议和客户回复草稿，不要执行退款，也不要联系客户。",
  });
  const readOnlyDraftVerification = verifyMissionPlan(readOnlyDraftWithInventedPermissions, {
    founderCommand: "根据以下事实给我处理建议和客户回复草稿，不要执行退款，也不要联系客户。",
  }, testData());
  assert(
    "Workspace-only analysis removes model-invented permission approvals",
    readOnlyDraftWithInventedPermissions.requiredPermissions.length === 0
      && readOnlyDraftWithInventedPermissions.tasks.every((task) => (
        (task.requiredPermissions || []).length === 0
        && (task.accessPolicy?.requiredPermissions || []).length === 0
      )),
  );
  assert(
    "Workspace-only analysis is not blocked by fake permission approvals",
    !readOnlyDraftVerification.issues.some((issue) => /PERMISSION|TWO_FACTOR|2FA/.test(issue.code)),
    JSON.stringify(readOnlyDraftVerification.issues),
  );

  const finalReportGatePlan = normalizeMissionPlan({
    missionTitle: "最终售后处理报告",
    missionType: "document_generation",
    shouldCreateNewMission: true,
    tasks: [{
      id: "assemble-final-report",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["document_generation", "delivery_management"],
      goal: "整合已核验材料并生成最终 Markdown 报告。",
      outputContract: { type: "document", formats: ["markdown"], artifactRequired: true },
      accessPolicy: { allowedToolIds: [], requiredPermissions: [] },
      approvalPolicy: { required: false },
    }],
    deliverables: [{
      id: "final-report",
      type: "document",
      outputFormat: "markdown",
      channel: "workspace",
      producerWorkPackageId: "assemble-final-report",
    }],
  }, "生成最终售后处理报告。", { founderCommand: "生成最终售后处理报告。" });
  reconcileMissionPlanDeterministicContracts(finalReportGatePlan, { founderCommand: "生成最终售后处理报告。" });
  const addedGate = finalReportGatePlan.tasks.find((task) => task.id.startsWith("qa_accept_assemble_final_report"));
  assert("A missing final acceptance gate is added deterministically", Boolean(addedGate));
  assert("The acceptance gate depends on the actual final producer", addedGate.dependsOn.includes("assemble-final-report"));
  const finalReportGateVerification = verifyMissionPlan(finalReportGatePlan, { founderCommand: "生成最终售后处理报告。" }, testData());
  assert(
    "The reconciled final report is no longer rejected for missing independent QA",
    !finalReportGateVerification.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_ACCEPTANCE"),
    JSON.stringify(finalReportGateVerification.issues),
  );
}

function runStructuredOwnerReplyIntegrityCheck() {
  const report = buildMissionFinalArtifactIntegrityReport({
    missionPlan: {
      tasks: [{
        id: "return-link",
        outputContract: {
          type: "owner_reply",
          artifactRequired: false,
          requiredFields: ["url"],
        },
      }],
      deliverables: [{
        id: "workspace-link",
        type: "owner_reply",
        title: "投票页面链接",
        channel: "workspace",
        producerWorkPackageId: "return-link",
      }],
    },
    workPackageArtifacts: [{
      workPackageId: "return-link",
      artifact: { result: { url: "/outputs/mission-dinner-poll/" } },
    }],
  });
  assert("Structured link delivery does not require an invented TXT file", report.passed === true, JSON.stringify(report.failed));
  assert("Structured link delivery records result-field evidence", report.checks.some((check) => check.code === "MISSION_DELIVERABLE_STRUCTURED_RESULT" && check.passed));
}

function cleanupMissionOutput(mission) {
  const outputDir = mission?.codeArtifact?.document?.outputDir || mission?.outputDir || "";
  const resolved = outputDir ? path.resolve(outputDir) : "";
  const workspaceRoot = path.resolve(__dirname, "..", "..");
  const looksLikeCheckOutput = /mission_[a-z0-9]+_/i.test(path.basename(resolved));
  if (!resolved || !resolved.startsWith(workspaceRoot) || !looksLikeCheckOutput) return;
  fs.rmSync(resolved, { recursive: true, force: true });
}

function dataWithBetterAuth(extra = {}) {
  const data = testData();
  updateSkillIntegrationConfig(data, "better_auth_identity", {
    enabled: true,
    mode: "real",
    apiKey: "local-test-secret",
    extra,
  });
  return data;
}

function runPlannerWorkPackageBudgetNormalizationCheck() {
  const plan = normalizeMissionPlan({
    missionTitle: "Planner budget normalization",
    missionType: "data_processing",
    executionBudget: { maxTokens: 1000, maxCostCny: 0.001, maxDurationMs: 120000 },
    tasks: [{
      id: "produce-data",
      worker: "Data Specialist",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["data_processing"],
      goal: "Produce a structured data file.",
      expectedOutput: "A verified data file.",
      acceptanceCriteria: ["The data file matches the source."],
      budget: { estimatedTokens: 5000, maxTokens: 1000, maxCostCny: 0.001, maxDurationMs: 30000 },
    }],
    deliverables: [{ type: "file", title: "Data file", outputFormat: "csv" }],
  }, "Produce a structured data file.", {});
  const budget = plan.tasks[0].budget;
  assert(
    "MissionPlan normalization repairs contradictory planner-owned work-package budgets",
    budget.maxTokens >= budget.estimatedTokens && budget.maxCostCny >= budget.estimatedCostCny,
  );
  assert(
    "MissionPlan normalization repairs contradictory planner-owned aggregate budgets",
    plan.executionBudget.maxTokens >= budget.estimatedTokens
      && plan.executionBudget.maxCostCny >= budget.estimatedCostCny,
  );
  const explicitOwnerBudget = normalizeMissionPlan({
    missionTitle: "Owner budget remains authoritative",
    tasks: [{
      id: "expensive-task",
      worker: "Data Specialist",
      executionProtocol: "universal-agent.v1",
      goal: "Produce a structured file.",
      expectedOutput: "A file.",
      acceptanceCriteria: ["The file is valid."],
      budget: { estimatedTokens: 5000, estimatedCostCny: 0.04 },
    }],
    deliverables: [{ type: "file", title: "Data file", outputFormat: "csv" }],
  }, "完成任务，但成本预算不超过 0.01 元。", { founderCommand: "完成任务，但成本预算不超过 0.01 元。" });
  assert(
    "An explicit founder cost ceiling remains a hard mission budget",
    explicitOwnerBudget.executionBudget.maxCostCny === 0.01,
  );

  const repairedPlan = reconcileMissionPlanDeterministicContracts(normalizeMissionPlan({
    missionTitle: "QA budget reconciliation",
    missionType: "app_build",
    executionBudget: { maxTokens: 5000, maxCostCny: 0.5, maxDurationMs: 120000 },
    tasks: [{
      id: "build-app",
      executionProtocol: "universal-agent.v1",
      requiredCapabilities: ["frontend_development", "web_app"],
      goal: "Build the runnable local app.",
      expectedOutput: "A runnable local app.",
      acceptanceCriteria: ["The app starts locally."],
      outputContract: { type: "web_app", formats: ["html"], artifactRequired: true },
      acceptanceContract: { criteria: ["The app starts locally."], reviewerCapabilities: ["acceptance_testing"] },
      budget: { estimatedTokens: 5000, maxTokens: 5000, maxCostCny: 0.5, maxDurationMs: 120000 },
    }],
    deliverables: [{
      id: "local-app",
      type: "web_app",
      outputFormat: "html",
      producerWorkPackageId: "build-app",
    }],
  }, "Build a runnable local app and verify it.", {
    founderCommand: "Build a runnable local app and verify it.",
  }), {
    founderCommand: "Build a runnable local app and verify it.",
  });
  const repairedEstimatedTokens = repairedPlan.tasks.reduce((sum, task) => sum + Number(task.budget?.estimatedTokens || 0), 0);
  assert(
    "Deterministic QA gates expand planner-owned aggregate budget instead of invalidating the repaired Mission",
    repairedPlan.tasks.length === 2
      && repairedPlan.executionBudget.maxTokens >= repairedEstimatedTokens
      && repairedPlan.workPackageGraph.validation.status === "ready"
      && repairedPlan.staffing.assignments.length === repairedPlan.tasks.length,
    JSON.stringify({
      tasks: repairedPlan.tasks.map((task) => task.id),
      executionBudget: repairedPlan.executionBudget,
      graphBudget: repairedPlan.workPackageGraph.budget,
      staffing: repairedPlan.staffing,
      contractReconciliations: repairedPlan.contractReconciliations,
    }),
  );
}

function runPermissionVerifierCheck() {
  const baseContext = {
    currentMission: null,
    profile: { email: { enabled: false }, deployment: { ready: false } },
  };
  const basePlan = {
    missionTitle: "Permission verifier check",
    missionType: "owner_reply",
    shouldCreateNewMission: true,
    requiredCapabilities: ["better_auth_identity"],
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "Permission check result." }],
  };

  const normalizedSnakeCase = normalizeMissionPlan({
    ...basePlan,
    missionType: "integration_configuration",
    deliverables: [{ type: "configuration", ownerVisibleResult: "Permission check result." }],
    required_permissions: [{
      capability_id: "better_auth_identity",
      required_permission: "integration:manage",
      actor_role: "owner",
      two_factor_enabled: true,
      reason: "Sensitive integration setup.",
    }],
  }, "Check permission", baseContext);
  assert(
    "MissionPlan normalization preserves structured requiredPermissions from snake_case",
    normalizedSnakeCase.requiredPermissions.length === 1
      && normalizedSnakeCase.requiredPermissions[0].permission === "integration:manage"
      && normalizedSnakeCase.requiredPermissions[0].role === "owner",
  );

  const operatorDenied = verifyMissionPlan({
    ...basePlan,
    requiredPermissions: [{
      capabilityId: "better_auth_identity",
      permission: "integration:manage",
      role: "operator",
      requiresTwoFactor: true,
      twoFactorEnabled: true,
    }],
  }, baseContext, dataWithBetterAuth());
  assert(
    "Verifier blocks a declared permission when the role policy does not allow it",
    operatorDenied.status === "blocked"
      && operatorDenied.issues.some((issue) => issue.code === "PERMISSION_NOT_GRANTED" && issue.target === "integration:manage"),
  );

  const missingContext = verifyMissionPlan({
    ...basePlan,
    requiredPermissions: [{
      capabilityId: "better_auth_identity",
      permission: "integration:manage",
      requiresTwoFactor: true,
    }],
  }, baseContext, dataWithBetterAuth());
  assert(
    "Verifier blocks permission checks with no actor role or member context",
    missingContext.status === "blocked"
      && missingContext.issues.some((issue) => issue.code === "PERMISSION_CONTEXT_MISSING"),
  );

  const ownerMissing2fa = verifyMissionPlan({
    ...basePlan,
    requiredPermissions: [{
      capabilityId: "better_auth_identity",
      permission: "integration:manage",
      role: "owner",
      requiresTwoFactor: true,
      twoFactorEnabled: false,
    }],
  }, baseContext, dataWithBetterAuth());
  assert(
    "Verifier blocks privileged permission checks when 2FA is required but not enabled",
    ownerMissing2fa.status === "blocked"
      && ownerMissing2fa.issues.some((issue) => issue.code === "TWO_FACTOR_REQUIRED"),
  );

  const ownerAllowed = verifyMissionPlan({
    ...basePlan,
    requiredPermissions: [{
      capabilityId: "better_auth_identity",
      permission: "integration:manage",
      role: "owner",
      requiresTwoFactor: true,
      twoFactorEnabled: true,
    }],
  }, baseContext, dataWithBetterAuth());
  assert(
    "Verifier allows declared permission when role policy and 2FA satisfy it",
    ownerAllowed.status === "ready"
      && !ownerAllowed.issues.some((issue) => [
        "PERMISSION_NOT_GRANTED",
        "PERMISSION_CONTEXT_MISSING",
        "TWO_FACTOR_REQUIRED",
        "MISSING_PERMISSION_TARGET",
      ].includes(issue.code)),
  );
}

function runUnjustifiedNotificationCapabilityCheck() {
  const verification = verifyMissionPlan({
    missionTitle: "Review uploaded contract",
    missionType: "document_review",
    understanding: "Review an uploaded contract and return a workspace risk report.",
    requiredCapabilities: ["document_office", "courier_notifications"],
    tasks: [
      { worker: "Code Agent", stageKey: "code", goal: "Create the risk report." },
      { worker: "QA Agent", stageKey: "qa", goal: "Verify the report." },
    ],
    deliverables: [{ type: "document", outputFormat: "markdown", channel: "workspace", title: "Risk report" }],
  }, {
    founderCommand: "Review my uploaded contract and return a risk report in the workspace.",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert(
    "Verifier rejects notification capability without a concrete notification deliverable",
    verification.issues.some((issue) => issue.code === "UNJUSTIFIED_NOTIFICATION_CAPABILITY" && issue.severity === "replan"),
  );
}

function runLocalVotingPlanPrunesOptionalExternalCapabilityCheck() {
  const founderCommand = "根据我上传的员工名单，做一个‘本月业绩之星’匿名投票小程序，同时提供老板查看实时票数和排名的后台；其他规则按常见企业投票场景合理决定，不用再问我，先完成一个本地可运行、可验收的版本。";
  const plan = normalizeMissionPlan({
    missionTitle: "本月业绩之星匿名投票",
    missionType: "app_build",
    understanding: founderCommand,
    relationToPrevious: "new",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    requiredCapabilities: ["courier_notifications"],
    requiredTools: ["courier_notifications"],
    blockingConfig: ["COURIER_AUTH_TOKEN"],
    tasks: [
      {
        id: "design-voting-flow",
        stageKey: "design",
        worker: "Design Agent",
        roleId: "ux_designer",
        departmentId: "design",
        goal: "设计匿名投票页和老板实时排名后台。",
        accessPolicy: { allowedToolIds: ["courier_notifications"], requiredPermissions: [] },
        outputContract: { type: "design_spec", formats: ["json"], artifactRequired: true },
        acceptanceContract: { criteria: ["包含投票与后台两条流程"], reviewerCapabilities: ["quality_review"] },
      },
      {
        id: "build-local-voting-app",
        stageKey: "code",
        worker: "Code Agent",
        roleId: "frontend_engineer",
        departmentId: "engineering",
        goal: "读取上传名单并实现本地可运行的匿名投票应用与实时排名后台。",
        dependsOn: ["design-voting-flow"],
        requiredCapabilities: ["courier_notifications"],
        accessPolicy: { allowedToolIds: ["courier_notifications"], requiredPermissions: [] },
        outputContract: { type: "web_app", formats: ["html", "css", "javascript"], artifactRequired: true },
        acceptanceContract: { criteria: ["本地可启动", "匿名投票和排名数据一致"], reviewerCapabilities: ["acceptance_testing"] },
      },
      {
        id: "qa-local-voting-app",
        stageKey: "qa",
        worker: "QA Agent",
        roleId: "qa_engineer",
        departmentId: "quality",
        goal: "验收名单导入、匿名投票、重复投票限制、实时票数和排名。",
        dependsOn: ["build-local-voting-app"],
        accessPolicy: { allowedToolIds: [], requiredPermissions: [] },
        outputContract: { type: "qa_report", formats: ["json"], artifactRequired: true },
        acceptanceContract: { criteria: ["所有核心场景通过"], reviewerCapabilities: ["acceptance_testing"] },
      },
    ],
    deliverables: [{
      id: "local-voting-app",
      type: "web_app",
      channel: "local",
      outputFormat: "html",
      producerWorkPackageId: "build-local-voting-app",
      ownerVisibleResult: "本地可运行的匿名投票页和老板实时排名后台；验收报告证明系统已通过核心场景测试",
    }],
    founderIntent: {
      outcomeMode: "execute",
      executionMode: "one_time",
      userLanguage: "zh-CN",
      requestedOutcome: founderCommand,
      requestedArtifacts: ["web_app"],
      requestedSideEffects: [],
      dataScope: "external",
      requestedDataSources: ["configured"],
      requiresExternalAction: false,
      requiresFreshExternalData: true,
    },
  }, founderCommand, {
    founderCommand,
    uploadedAttachments: [{ id: "attachment_candidates", name: "lamboo-本月业绩之星候选名单.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
  });
  const serializedExecutionContracts = JSON.stringify({
    requiredCapabilities: plan.requiredCapabilities,
    requiredTools: plan.requiredTools,
    requiredPermissions: plan.requiredPermissions,
    blockingConfig: plan.blockingConfig,
    tasks: plan.tasks,
    workPackageGraph: plan.workPackageGraph,
    staffing: plan.staffing,
  });
  const verification = verifyMissionPlan(plan, {
    founderCommand,
    founderIntent: plan.founderIntent,
    uploadedAttachments: [{ id: "attachment_candidates", name: "lamboo-本月业绩之星候选名单.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert(
    "Local voting work removes unrequested Courier from every execution contract",
    !serializedExecutionContracts.includes("courier_notifications") && !serializedExecutionContracts.includes("COURIER_AUTH_TOKEN"),
    serializedExecutionContracts,
  );
  assert(
    "Local voting work records deterministic minimum-tool repair",
    plan.contractReconciliations.some((item) => item.code === "UNJUSTIFIED_OPTIONAL_EXTERNAL_CAPABILITY_REMOVED" && item.skillId === "courier_notifications"),
    JSON.stringify(plan.contractReconciliations),
  );
  assert(
    "Local voting work never reaches the owner as an optional external-capability blocker",
    !verification.issues.some((issue) => ["UNJUSTIFIED_OPTIONAL_EXTERNAL_CAPABILITY", "UNJUSTIFIED_NOTIFICATION_CAPABILITY", "SKILL_CAPABILITY_NOT_READY"].includes(issue.code) && /courier|notification/i.test(`${issue.target || ""} ${issue.message || ""}`)),
    JSON.stringify(verification.issues),
  );
  assert(
    "Internal real-time voting state is not mistaken for a fresh public web ranking",
    !verification.issues.some((issue) => issue.code === "FRESH_EXTERNAL_EVIDENCE_REQUIRED"),
    JSON.stringify(verification.issues),
  );
  assert(
    "Planned acceptance wording is not mistaken for an already-completed CEO claim",
    !verification.issues.some((issue) => issue.code === "PRETENDS_EXECUTION_DONE"),
    JSON.stringify(verification.issues),
  );
  assert("Local voting work remains executable after minimum-tool repair", missionPlanHasExecutableWork(plan));

  const bloatedLocalMvp = JSON.parse(JSON.stringify(plan));
  bloatedLocalMvp.tasks.push({
    id: "write-voting-readme",
    executionProtocol: "universal-agent.v1",
    goal: "Write a separate README for the local voting app.",
    dependsOn: ["build-local-voting-app"],
    requiredCapabilities: ["document_generation"],
    outputContract: { type: "readme", formats: ["markdown"], artifactRequired: true },
    acceptanceContract: { reviewerCapabilities: ["acceptance_testing"] },
    budget: { estimatedTokens: 1200, estimatedCostCny: 0.01 },
  });
  bloatedLocalMvp.deliverables.push(
    {
      id: "voting-design-spec",
      type: "design_spec",
      title: "投票应用 UI/UX 设计说明",
      outputFormat: "json",
      channel: "workspace",
      producerWorkPackageId: "design-voting-flow",
    },
    {
      id: "voting-readme",
      type: "readme",
      title: "本地运行 README",
      outputFormat: "markdown",
      channel: "workspace",
      producerWorkPackageId: "write-voting-readme",
    },
  );
  const compactLocalMvp = reconcileMissionPlanDeterministicContracts(bloatedLocalMvp, { founderCommand });
  assert(
    "A small local MVP internalizes unrequested design and README deliverables",
    compactLocalMvp.deliverables.length === 1
      && compactLocalMvp.deliverables[0].id === "local-voting-app"
      && !compactLocalMvp.tasks.some((task) => task.id === "write-voting-readme")
      && !compactLocalMvp.tasks.some((task) => task.id === "design-voting-flow")
      && compactLocalMvp.tasks.length === 2
      && compactLocalMvp.contractReconciliations.some((item) => (
        item.code === "LOCAL_APP_PREPARATORY_WORK_PACKAGE_INTERNALIZED"
        && item.workPackageId === "design-voting-flow"
      )),
    JSON.stringify({
      tasks: compactLocalMvp.tasks.map((task) => task.id),
      deliverables: compactLocalMvp.deliverables.map((item) => item.id),
      reconciliations: compactLocalMvp.contractReconciliations,
    }),
  );
}

function runFreshResearchEvidenceCheck() {
  const context = {
    founderCommand: "Compare the current prices of six real products and include official URLs.",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  };
  const offlineVerification = verifyMissionPlan({
    missionTitle: "Current product price comparison",
    missionType: "research_report",
    understanding: "Use model memory to compare current product prices.",
    requiredCapabilities: ["document_office"],
    tasks: [
      { worker: "Code Agent", stageKey: "code", goal: "Write the comparison from offline knowledge." },
      { worker: "QA Agent", stageKey: "qa", goal: "Check the table." },
    ],
    deliverables: [{ type: "document", outputFormat: "markdown", channel: "workspace", title: "Comparison" }],
  }, context, testData());
  assert(
    "Verifier rejects model memory for current research",
    offlineVerification.issues.some((issue) => issue.code === "FRESH_EXTERNAL_EVIDENCE_REQUIRED" && issue.severity === "replan"),
  );

  const missingContractVerification = verifyMissionPlan({
    missionTitle: "Current product price comparison",
    missionType: "research_report",
    understanding: "Research and compare current product prices.",
    requiredCapabilities: ["web_research", "document_office"],
    tasks: [
      { worker: "Code Agent", stageKey: "code", goal: "Research and write the comparison." },
      { worker: "QA Agent", stageKey: "qa", goal: "Verify sources and ordering." },
    ],
    deliverables: [{ type: "document", outputFormat: "markdown", channel: "workspace", title: "Comparison" }],
  }, context, testData());
  assert(
    "Verifier requires a structured research contract for current research",
    missingContractVerification.issues.some((issue) => issue.code === "FRESH_RESEARCH_CONTRACT_REQUIRED" && issue.severity === "replan"),
  );

  const contractedVerification = verifyMissionPlan({
    missionTitle: "Current product price comparison",
    missionType: "research_report",
    understanding: "Research and compare current product prices.",
    requiredCapabilities: ["web_research", "document_office"],
    tasks: [
      { worker: "Code Agent", stageKey: "code", goal: "Research and write the comparison." },
      { worker: "QA Agent", stageKey: "qa", goal: "Verify sources and ordering." },
    ],
    deliverables: [{
      type: "research_report",
      outputFormat: "markdown",
      channel: "workspace",
      title: "Comparison",
      outputLimit: 6,
      researchSpec: {
        query: "current product prices",
        sourceType: "product",
        requiredFields: ["title", "url", "price"],
        sortBy: "price",
        sortOrder: "asc",
        limit: 6,
      },
    }],
  }, context, testData());
  assert(
    "Verifier accepts a research_report with a structured fresh research contract",
    !contractedVerification.issues.some((issue) => issue.code === "FRESH_RESEARCH_CONTRACT_REQUIRED"),
  );
}

function runVideoCraftHandoffBoundaryCheck() {
  const basePlan = {
    missionTitle: "Twelve second product video",
    missionType: "video_generation",
    understanding: "Create and verify a twelve second MP4.",
    requiredCapabilities: ["remotion_video"],
    tasks: [
      {
        id: "render-video",
        executionProtocol: "universal-agent.v1",
        roleId: "motion_designer",
        requiredCapabilities: ["remotion_video"],
        goal: "Render the MP4 with Remotion.",
        outputContract: { type: "video", artifactRequired: true, formats: ["mp4"] },
        acceptanceContract: { criteria: ["Duration and playback pass"], reviewerCapabilities: ["artifact_validation"] },
      },
      {
        id: "validate-video",
        executionProtocol: "universal-agent.v1",
        roleId: "quality_engineer",
        requiredCapabilities: ["artifact_validation"],
        dependsOn: ["render-video"],
        goal: "Verify duration and playback.",
      },
      {
        id: "handoff-video",
        executionProtocol: "universal-agent.v1",
        roleId: "delivery_manager",
        requiredCapabilities: ["delivery_management"],
        dependsOn: ["validate-video"],
        goal: "Provide the verified video delivery information to the owner.",
        expectedOutput: "A handoff notice with the MP4 path and usage notes.",
      },
    ],
    deliverables: [{ type: "video_file", outputFormat: "mp4", producerWorkPackageId: "render-video", channel: "workspace", title: "Product video" }],
  };
  const handoffVerification = verifyMissionPlan(basePlan, {
    founderCommand: "Create a twelve second product video and deliver the MP4.",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert(
    "Verifier allows a delivery specialist to hand off an already rendered video",
    !handoffVerification.issues.some((issue) => issue.code === "DELIVERABLE_PRODUCER_CAPABILITY_MISMATCH"),
  );

  const generationVerification = verifyMissionPlan({
    ...basePlan,
    deliverables: [{ ...basePlan.deliverables[0], producerWorkPackageId: "handoff-video" }],
    tasks: basePlan.tasks.map((task) => task.id === "handoff-video"
      ? {
          ...task,
          goal: "Generate and render the MP4 video for delivery.",
          outputContract: { type: "video", artifactRequired: true, formats: ["mp4"] },
        }
      : task),
  }, {
    founderCommand: "Create a twelve second product video and deliver the MP4.",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert(
    "Verifier rejects a video producer without the required rendering capability",
    generationVerification.issues.some((issue) => issue.code === "DELIVERABLE_PRODUCER_CAPABILITY_MISMATCH"),
  );
}

function runOptionalImageCapabilityBoundaryCheck() {
  const verification = verifyMissionPlan({
    missionTitle: "Text-led product video",
    missionType: "video_generation",
    understanding: "Render a text-led product video.",
    requiredCapabilities: ["remotion_video", "image_generation"],
    tasks: [
      { worker: "Design Agent", stageKey: "design", goal: "Create a storyboard." },
      { worker: "Code Agent", stageKey: "code", goal: "Render the MP4." },
      { worker: "QA Agent", stageKey: "qa", goal: "Verify the MP4." },
    ],
    deliverables: [{ type: "video", outputFormat: "mp4", channel: "workspace", title: "Product video" }],
  }, {
    founderCommand: "Create a product video and deliver one MP4.",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert(
    "Verifier rejects image_generation as a hard dependency without an image deliverable",
    verification.issues.some((issue) => issue.code === "UNJUSTIFIED_IMAGE_GENERATION_CAPABILITY" && issue.severity === "replan"),
  );
}

function runUploadedAttachmentLimitCheck() {
  const data = testData();
  const tooLarge = Buffer.alloc(8 * 1024 * 1024 + 1, "x").toString("base64");
  let error = null;
  try {
    storeUploadedAttachment(data, {
      name: "too-large.pdf",
      type: "application/pdf",
      contentBase64: tooLarge,
    });
  } catch (caught) {
    error = caught;
  }
  assert("Uploaded attachment API blocks files larger than 8MB", error?.statusCode === 413);
  assert("Rejected oversized upload is not stored", (data.attachments || []).length === 0);
}

async function runDuplicateCompletedVideoCommandReusesArtifactCheck() {
  const data = testData();
  const prompt = "生成一个介绍我们这个 AI 原生交付工作台的产品宣传视频大概三十秒，输出 MP4，放到交付产物里。";
  const outputDir = path.join(__dirname, "..", "data", "skill-artifacts", "regression-video");
  fs.mkdirSync(outputDir, { recursive: true });
  const videoPath = path.join(outputDir, "product-video.mp4");
  fs.writeFileSync(videoPath, Buffer.from("mock mp4"));
  const mission = {
    id: "mission_video_duplicate",
    title: "AI 原生交付工作台产品宣传视频",
    founderInput: prompt,
    status: "auto_completed",
    missionPlan: normalizeMissionPlan({
      missionTitle: "AI 原生交付工作台产品宣传视频",
      missionType: "video_generation",
      understanding: "Generate a 30 second MP4 product video.",
      shouldCreateNewMission: true,
      requiredCapabilities: ["remotion_video"],
      tasks: [
        { worker: "Code Agent", stageKey: "code", goal: "Render MP4" },
        { worker: "QA Agent", stageKey: "qa", goal: "Validate duration" },
      ],
      deliverables: [{ type: "video", outputFormat: "mp4", sourceType: "remotion_video", title: "30 second MP4" }],
    }, prompt, {}),
    delivery: {
      hasVideo: true,
      artifactHasVideo: true,
      videoPath,
      videoFileName: "product-video.mp4",
      videoUrl: "/outputs/mission_video_duplicate/product-video.mp4",
      videoBytes: 8,
      videoDurationSeconds: 30,
      videoRequestedDurationSeconds: 30,
      generatedAt: new Date().toISOString(),
    },
    codeArtifact: {
      generatedAt: new Date().toISOString(),
      video: {
        outputLocation: videoPath,
        fileName: "product-video.mp4",
        durationSeconds: 30,
        requestedDurationSeconds: 30,
      },
    },
    qaArtifact: {
      generatedAt: new Date().toISOString(),
      videoValidation: { passed: true },
    },
  };
  data.missions.push(mission);
  const result = await executeCeoCommand(data, { prompt, currentMissionId: mission.id, autoRun: false });
  assert("Duplicate completed video command returns a direct reply", result.commandMode === "direct_reply");
  assert("Duplicate completed video command does not create a new mission", data.missions.length === 1);
  assert("Duplicate completed video command points to existing delivery", /已经完成|already/i.test(result.ceoReply || ""));
}

function runDocumentPlanCheck() {
  const plan = {
    missionTitle: "Document behavior check",
    missionType: "document_delivery",
    understanding: "Generate one QA-checkable PDF document.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the PDF file." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the generated PDF." },
    ],
    deliverables: [
      { type: "pdf", ownerVisibleResult: "A PDF file." },
      { type: "markdown", outputFormat: "markdown", ownerVisibleResult: "A readable Markdown companion file." },
    ],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Generate a PDF", plan), testData());
  try {
    assert("Document plan has Code and QA workers", mission.workers.length === 2);
    assert("Document plan creates a document artifact", Boolean(mission.codeArtifact?.document));
    assert("Document plan uses document deliverable handler", mission.codeArtifact.executorHandler === "document_deliverable");
    assert("Document plan uses document QA validation", Boolean(mission.qaArtifact?.documentValidation));
    assert("Document QA uses document deliverable handler", mission.qaArtifact.executorHandler === "document_deliverable");
    assert("Document plan does not invent a design artifact", !mission.designArtifact);
    const markdown = fs.readFileSync(mission.codeArtifact.document.markdownPath, "utf8");
    assert("Document Markdown contains readable Chinese labels", /CEO 理解：/.test(markdown) && /员工任务：/.test(markdown));
    assert("Document Markdown does not leak source placeholders", !/\{plan\.|\{deliverable\.|\{task\./.test(markdown));
    assert("Document Markdown does not contain known mojibake markers", !/锛|銆|鐞嗚В|鍥炲|鑰佹澘/.test(markdown));
  } finally {
    cleanupMissionOutput(mission);
  }
}

function runDocumentDesignPlanCheck() {
  const plan = {
    missionTitle: "Document visual design behavior check",
    missionType: "document_delivery",
    understanding: "Generate a visually structured PDF report with a designed owner-facing layout.",
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design the PDF report structure and owner-facing sections." },
      { stageKey: "code", worker: "Code Agent", goal: "Generate the PDF file." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the generated PDF." },
    ],
    deliverables: [{ type: "pdf", ownerVisibleResult: "A visually structured PDF report." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Generate a designed PDF report", plan), testData());
  try {
    assert("Document design plan has Design, Code, and QA workers", mission.workers.length === 3);
    assert("Document design plan creates a MissionPlan design artifact", /CEO MissionPlan/.test(mission.designArtifact?.summary || ""));
    assert(
      "Document MissionPlan design does not fall back to legacy intake screens",
      !(mission.designArtifact?.screens || []).some((screen) => /Intake Console|Structured Brief|Follow-up Board/.test(screen.name)),
    );
    assert("Document design plan still creates a document artifact", Boolean(mission.codeArtifact?.document));
  } finally {
    cleanupMissionOutput(mission);
  }
}

function runAppPlanCheck() {
  const plan = {
    missionTitle: "App behavior check",
    missionType: "app_build",
    understanding: "Build one reviewable web app.",
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design the user flow." },
      { stageKey: "code", worker: "Code Agent", goal: "Implement the app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the app." },
      { stageKey: "cs", worker: "Craft Agent", goal: "Prepare the customer handoff and feedback loop." },
    ],
    deliverables: [{ type: "web_app", ownerVisibleResult: "A reviewable web app." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Build a web app", plan), testData());
  assert("App plan has Design, Code, QA, and Craft workers", mission.workers.length === 4);
  assert("App plan creates a Craft artifact for delivery loop", Boolean(mission.csArtifact));
  assert("App plan creates a design artifact", Boolean(mission.designArtifact));
  assert("App plan uses generic MissionPlan handler", mission.designArtifact.executorHandler === "generic_mission_plan");
  assert("App plan creates app API/file plan", (mission.codeArtifact?.apiRoutes || []).length > 0);
  assert("App plan creates app QA validation", Boolean(mission.qaArtifact?.deliveryValidation));
  assert("App plan does not create a PDF document", !mission.codeArtifact?.document);
  assert(
    "App MissionPlan design does not fall back to legacy intake screens",
    !(mission.designArtifact?.screens || []).some((screen) => /Intake Console|Structured Brief|Follow-up Board/.test(screen.name)),
  );
}

function runNewAppVerifierCheck() {
  const plan = {
    missionTitle: "Wheel app verifier check",
    missionType: "app_build",
    understanding: "Build a prize wheel web app with 50 prize items.",
    shouldCreateNewMission: true,
    tasks: [
      {
        id: "build-app",
        executionProtocol: "universal-agent.v1",
        roleId: "frontend_engineer",
        requiredCapabilities: ["frontend_development"],
        goal: "Implement the app.",
        outputContract: { type: "web_app", artifactRequired: true, formats: ["html"] },
        acceptanceContract: { criteria: ["Core flow works"], reviewerCapabilities: ["acceptance_testing"] },
      },
      {
        id: "accept-app",
        executionProtocol: "universal-agent.v1",
        roleId: "quality_engineer",
        requiredCapabilities: ["acceptance_testing"],
        dependsOn: ["build-app"],
        goal: "Validate the app.",
      },
    ],
    deliverables: [{ type: "web_app", producerWorkPackageId: "build-app", ownerVisibleResult: "A runnable prize wheel app." }],
  };
  const verification = verifyMissionPlan(plan, {
    founderCommand: "我想弄一个公司抽奖大转盘，内容有1到50元奖金红包，总共50个元素",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert("Capability-complete app plan is ready without fixed carrier names", verification.status === "ready");
  assert(
    "New app verifier does not require a fixed Design Agent carrier",
    !verification.issues.some((issue) => issue.code === "NEW_APP_WITHOUT_DESIGN"),
  );
  assert(
    "New app verifier does not require a fixed Craft Agent carrier",
    !verification.issues.some((issue) => issue.code === "APP_WITHOUT_CRAFT"),
  );
}

function runAppWithoutCraftVerifierCheck() {
  const plan = {
    missionTitle: "App without Craft verifier check",
    missionType: "app_build",
    understanding: "Build a customer-facing web app.",
    shouldCreateNewMission: true,
    tasks: [
      {
        id: "implement-app",
        executionProtocol: "universal-agent.v1",
        roleId: "frontend_engineer",
        requiredCapabilities: ["frontend_development"],
        goal: "Implement the app.",
        outputContract: { type: "web_app", artifactRequired: true, formats: ["html"] },
        acceptanceContract: { criteria: ["App works"], reviewerCapabilities: ["acceptance_testing"] },
      },
      {
        id: "review-app",
        executionProtocol: "universal-agent.v1",
        roleId: "quality_engineer",
        requiredCapabilities: ["acceptance_testing"],
        dependsOn: ["implement-app"],
        goal: "Validate the app.",
      },
    ],
    deliverables: [{ type: "web_app", producerWorkPackageId: "implement-app", ownerVisibleResult: "A runnable app." }],
  };
  const verification = verifyMissionPlan(plan, {
    founderCommand: "Build a runnable customer-facing web app.",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert("New app plan without a fixed Craft carrier can be ready", verification.status === "ready");
  assert(
    "App verifier does not require Craft Agent by name",
    !verification.issues.some((issue) => issue.code === "APP_WITHOUT_CRAFT"),
  );
}

function runWatchVerifierCheck() {
  const plan = {
    missionTitle: "Douyin watch behavior check",
    missionType: "recurring_business_watch",
    understanding: "Every day at 08:00 monitor Douyin merchant backend data and return at most 5 abnormal items.",
    tasks: [
      { stageKey: "cs", worker: "Craft Agent", goal: "Run the recurring scan." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate false positives and missed alerts." },
    ],
    deliverables: [
      {
        type: "watch_mission",
        sourceType: "douyin",
        watchRule: "refund anomaly, new bad reviews, leads not followed",
        ownerVisibleResult: "Daily 08:00 one-screen risk list.",
      },
    ],
  };
  const verification = verifyMissionPlan(plan, {
    founderCommand: "每天早上8点监控我抖音后台的商户数据，最多给我5条异常清单",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert("Douyin watch plan without Douyin source is blocked", verification.status === "blocked");
  assert(
    "Douyin watch plan targets missing Douyin data source",
    verification.issues.some((issue) => issue.code === "DATA_SOURCE_NOT_READY" && issue.target === "douyin"),
  );
}

function runWatchSourceMustBeStructuredCheck() {
  const plan = {
    missionTitle: "缺少结构化数据源的监控",
    missionType: "recurring_business_watch",
    understanding: "每天 08:00 监控抖音商户后台并给老板最多 5 条异常。",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "cs", worker: "Craft Agent", goal: "Run the recurring scan." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate false positives and missed alerts." },
    ],
    deliverables: [{
      type: "watch_mission",
      watchRule: "退款率异常、新增差评、线索未跟进",
      ownerVisibleResult: "每日 08:00 一屏风险清单。",
    }],
  };
  const verification = verifyMissionPlan(plan, {
    founderCommand: "每天早上8点监控我抖音后台的商户数据，最多给我5条异常清单",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert("Watch plan without structured source needs replan", verification.status === "needs_replan");
  assert(
    "Verifier asks CEO to specify watch source structurally instead of inferring from text",
    verification.issues.some((issue) => issue.code === "WATCH_SOURCE_UNSPECIFIED"),
  );
}

function runWatchMissionTypeRequiresWatchDeliverableCheck() {
  const plan = {
    missionTitle: "缺少 watch deliverable 的监控",
    missionType: "recurring_business_watch",
    understanding: "每天 08:00 监控客户流失风险。",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "cs", worker: "Craft Agent", goal: "Run the recurring scan." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate false positives and missed alerts." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "我会为你设置每日监控。" }],
  };
  const verification = verifyMissionPlan(plan, {
    founderCommand: "每天早上8点监控客户流失风险，最多给我5条",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert("Watch mission type without watch deliverable needs replan", verification.status === "needs_replan");
  assert(
    "Verifier requires explicit watch_mission deliverable",
    verification.issues.some((issue) => issue.code === "WATCH_WITHOUT_DELIVERABLE"),
  );
  const mission = runMissionPipeline(createMissionShellFromPlan("每天早上8点监控客户流失风险", plan), testData());
  assert("Executor does not synthesize a Watch Mission from missionType alone", !mission.watchMission && mission.domain === "recurring_business_watch");
}

function runWatchMissionPlanDoesNotGenerateAppCheck() {
  const plan = {
    missionTitle: "客户流失风险监控",
    missionType: "recurring_business_watch",
    understanding: "每天 08:00 监控客户流失信号，最多给老板 5 条异常清单。",
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "定时扫描数据并生成一屏清单。" },
      { stageKey: "qa", worker: "QA Agent", goal: "验证误报、漏报和重复提醒。" },
    ],
    deliverables: [{
      type: "watch_mission",
      title: "每日客户流失风险清单",
      sourceType: "csv_import",
      watchRule: "客户未跟进、成交下降、退款异常",
      ownerVisibleResult: "每日08:00一屏风险清单。",
    }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("每天8点监控客户流失风险", plan), testData());
  assert("Watch MissionPlan uses only QA and CS workers", mission.workers.length === 2);
  assert("Watch MissionPlan preserves CEO worker order", mission.workers.map((worker) => worker.role).join(" > ") === "CS Agent > QA Agent");
  assert("Watch MissionPlan keeps Code Agent out", !mission.workers.some((worker) => worker.role === "Code Agent"));
  assert("Watch MissionPlan does not create design artifact", !mission.designArtifact);
  assert("Watch MissionPlan does not create code app artifact", !mission.codeArtifact);
  assert("Watch MissionPlan creates QA artifact", Boolean(mission.qaArtifact));
  assert("Watch MissionPlan uses watch deliverable handler", mission.qaArtifact.executorHandler === "watch_deliverable");
  assert("Watch MissionPlan creates CS artifact", Boolean(mission.csArtifact));
  assert("Watch CS uses watch deliverable handler", mission.csArtifact.executorHandler === "watch_deliverable");
  assert("Watch MissionPlan does not create delivery app launcher", !mission.delivery);
}

function runSnakeCaseMissionPlanNormalizationCheck() {
  const raw = {
    plan_version: "mission-plan.v1",
    mission_title: "抖音商户数据监控",
    mission_type: "recurring_business_watch",
    understanding: "老板想每天早上 8 点自动监控抖音商户后台，并收到最多 5 条异常清单。",
    relation_to_previous: "new_goal",
    should_create_new_mission: "true",
    requires_user_input: "true",
    priority: "high",
    blocking_config: ["douyin_data_source"],
    missing_information: ["抖音商户后台授权"],
    ceo_reply: "我理解这是一个长期监控任务。我会先确认抖音数据源是否可用，再创建每日 08:00 的异常清单。",
    context_used: {
      current_mission_id: "mission_previous",
      artifact_ids: ["artifact_pdf_1"],
      data_source_ids: [],
      recipients: ["boss@example.com"],
      assumptions: ["默认最多输出 5 条高风险异常。"],
    },
    tasks: [
      {
        worker: "Craft",
        goal: "按固定频率扫描抖音商户数据并生成一屏异常清单。",
        expected_output: "每日一屏异常清单",
        acceptance_criteria: ["每天 08:00 运行", "最多输出 5 条", "记录发送失败"],
        depends_on: [],
        reason: "Craft 负责长期扫描和报告发送。",
      },
      {
        worker: "QA Agent",
        stage_key: "qa",
        goal: "验证误报、漏报和重复提醒。",
        expected_output: "监控验收结果",
        acceptance_criteria: ["检查误报", "检查漏报", "检查重复提醒"],
        depends_on: ["task_cs_1"],
        reason: "QA 负责监控质量验证。",
      },
    ],
    deliverables: [
      {
        type: "watch_mission",
        title: "每日抖音异常清单",
        owner_visible_result: "每日08:00一屏风险清单",
        source_type: "douyin",
        watch_rule: "退款率异常、新增差评、线索未跟进、成交下降",
        output_limit: "5",
        cadence: {
          value: 1,
          unit: "day",
          time_of_day: "08:00",
        },
        status: "planned",
      },
    ],
  };
  const contextMemory = {
    founderCommand: "每天早上8点监控我抖音后台的商户数据，最多给我5条异常清单",
    currentMission: { id: "mission_previous" },
    profile: { email: { enabled: false }, deployment: { ready: false } },
  };
  const plan = normalizeMissionPlan(raw, contextMemory.founderCommand, contextMemory);
  assert("Snake-case MissionPlan preserves title", plan.missionTitle === "抖音商户数据监控");
  assert("Snake-case MissionPlan preserves mission type", plan.missionType === "recurring_business_watch");
  assert("Snake-case MissionPlan parses shouldCreateNewMission", plan.shouldCreateNewMission === true);
  assert("Snake-case MissionPlan parses requiresUserInput", plan.requiresUserInput === true);
  assert("Snake-case MissionPlan preserves CEO reply", /长期监控任务/.test(plan.ceoReply));
  assert("Snake-case MissionPlan normalizes blocking config", plan.blockingConfig.includes("douyin_data_source"));
  assert("Snake-case MissionPlan normalizes context current mission", plan.contextUsed.currentMissionId === "mission_previous");
  assert("Snake-case MissionPlan normalizes context artifact ids", plan.contextUsed.artifactIds.includes("artifact_pdf_1"));
  assert("Snake-case MissionPlan maps Craft to CS stage", plan.tasks[0].stageKey === "cs");
  assert("Snake-case MissionPlan maps QA stage", plan.tasks[1].stageKey === "qa");
  assert("Snake-case MissionPlan preserves acceptance criteria", plan.tasks[0].acceptanceCriteria.includes("每天 08:00 运行"));
  assert("Snake-case MissionPlan normalizes deliverable owner result", plan.deliverables[0].ownerVisibleResult === "每日08:00一屏风险清单");
  assert("Snake-case MissionPlan normalizes watch source type", plan.deliverables[0].sourceType === "douyin");
  assert("Snake-case MissionPlan normalizes watch rule", /退款率异常/.test(plan.deliverables[0].watchRule));
  assert("Snake-case MissionPlan normalizes output limit", plan.deliverables[0].outputLimit === 5);
  assert("Missing output format remains empty instead of becoming an alias name", plan.deliverables[0].outputFormat === "");
  assert("Snake-case MissionPlan normalizes cadence time", plan.deliverables[0].cadence.timeOfDay === "08:00");
  const verification = verifyMissionPlan(plan, contextMemory, testData());
  assert("Snake-case watch plan is blocked by missing Douyin source", verification.status === "blocked");
  assert(
    "Snake-case watch plan does not become app delivery",
    !verification.issues.some((issue) => issue.code === "WATCH_AS_APP_DELIVERY"),
  );
  assert(
    "Snake-case watch plan targets data-source readiness instead of app generation",
    verification.issues.some((issue) => ["MISSING_DOUYIN_SOURCE", "DATA_SOURCE_NOT_READY"].includes(issue.code)),
  );
}

function runExecutablePlanWithoutContextBecomesNewMissionCheck() {
  const plan = normalizeMissionPlan({
    missionTitle: "Fresh executable request",
    missionType: "document_delivery",
    shouldCreateNewMission: false,
    tasks: [{ worker: "Code Agent", stageKey: "code", goal: "Create the requested file." }],
    deliverables: [{ type: "file", outputFormat: "csv", title: "Output" }],
  }, "Create a new CSV", { currentMission: null });
  assert(
    "Executable plan without current context is normalized to a new mission",
    plan.shouldCreateNewMission === true,
  );
}

function runMissionPlanDeliverableTypeNormalizationCheck() {
  const plan = normalizeMissionPlan({
    mission_title: "抖音日报",
    mission_type: "recurring_business_watch",
    understanding: "每天早上输出一屏异常清单。",
    tasks: [
      { stage_key: "cs", worker: "Craft", goal: "定时扫描并发送报告。" },
      { stage_key: "qa", worker: "QA", goal: "验证误报漏报。" },
    ],
    deliverables: [
      { type: "watch_report", owner_visible_result: "每日08:00异常清单" },
      { type: "mini program", owner_visible_result: "一个可运行页面" },
      { type: "ceo_reply", owner_visible_result: "CEO 解释" },
    ],
  }, "每天早上监控抖音数据", { profile: { email: { enabled: false } } });
  assert("Watch report deliverable is canonicalized to watch_mission", plan.deliverables[0].type === "watch_mission");
  assert("Mini program deliverable is canonicalized to web_app", plan.deliverables[1].type === "web_app");
  assert("CEO reply deliverable is canonicalized to owner_reply", plan.deliverables[2].type === "owner_reply");

  const genericArtifactPlan = normalizeMissionPlan({
    mission_title: "Research handoff",
    mission_type: "research_report",
    tasks: [{ stage_key: "code", worker: "Code Agent", goal: "Write the report." }],
    deliverables: [{
      type: "artifact",
      output_format: "artifact",
      title: "Current product comparison",
      owner_visible_result: "A UTF-8 Markdown report with traceable links.",
    }],
  }, "Create a Markdown report", {});
  assert(
    "Generic artifact format is canonicalized from the concrete owner-visible format",
    genericArtifactPlan.deliverables[0].outputFormat === "markdown",
  );
}

function runMissionPlanBlockingConfigNormalizationCheck() {
  const plan = normalizeMissionPlan({
    mission_title: "配置归一化检查",
    mission_type: "configuration_check",
    understanding: "检查 CEO 输出的配置项是否统一成系统可执行 key。",
    requires_user_input: true,
    blocking_config: ["抖音后台授权", "SMTP 授权码", "公网服务器", "Excel 客户表", "Webhook 回调"],
    tasks: [],
    deliverables: [{ type: "owner_reply", owner_visible_result: "提示老板补配置。" }],
  }, "检查配置", { profile: { email: { enabled: false }, deployment: { ready: false } } });
  assert("Blocking config normalizes Douyin source", plan.blockingConfig.includes("douyin_data_source"));
  assert("Blocking config normalizes email config", plan.blockingConfig.includes("email_config"));
  assert("Blocking config normalizes public deployment", plan.blockingConfig.includes("public_deployment"));
  assert("Blocking config normalizes table source", plan.blockingConfig.includes("table_data_source"));
  assert("Blocking config normalizes webhook source", plan.blockingConfig.includes("webhook_data_source"));

  const verification = verifyMissionPlan(plan, {
    founderCommand: "检查配置",
    profile: { email: { enabled: false, hasSmtpPassword: false }, deployment: { ready: false } },
  }, testData());
  assert("Canonical public deployment blocker is rejected when deliverables do not require public access", verification.issues.some((issue) => issue.code === "UNNEEDED_DEPLOYMENT_BLOCKER"));
  assert("Canonical Douyin source blocker maps to missing source issue", verification.issues.some((issue) => issue.code === "MISSING_DOUYIN_SOURCE"));
  assert("Canonical email config blocker maps to email config issue", verification.issues.some((issue) => issue.code === "MISSING_EMAIL_CONFIG"));
}

async function runWatchMissionExecutorQueuesWorkersCheck() {
  const data = testData();
  data.dataSources = [{
    id: "ds_douyin_ready",
    type: "douyin",
    name: "抖音商户 CSV",
    status: "connected",
    mode: "csv_import",
    importedAt: "2026-06-15T07:50:00.000Z",
    records: [{ id: "r1", refundRate: 0.12 }],
    signals: [{ title: "新增差评", severity: "high", summary: "24小时新增4条差评" }],
  }];
  const missionPlan = normalizeMissionPlan({
    mission_title: "抖音商户数据监控",
    mission_type: "recurring_business_watch",
    understanding: "每天早上8点监控抖音商户后台，最多给老板5条异常清单。",
    should_create_new_mission: true,
    tasks: [
      { stage_key: "cs", worker: "Craft", goal: "定时扫描抖音数据并生成一屏报告。" },
      { stage_key: "qa", worker: "QA", goal: "验证误报、漏报和重复提醒。" },
    ],
    deliverables: [{
      type: "watch_report",
      title: "每日抖音异常清单",
      source_type: "douyin",
      watch_rule: "退款率异常、新增差评、线索未跟进、成交下降",
      owner_visible_result: "每日08:00一屏风险清单",
      cadence: { value: 1, unit: "day", time_of_day: "08:00" },
      output_limit: 5,
    }],
  }, "每天早上8点监控抖音商户数据，最多5条", { founderCommand: "每天早上8点监控抖音商户数据，最多5条" });
  missionPlan.verification = verifyMissionPlan(missionPlan, {
    founderCommand: "每天早上8点监控抖音商户数据，最多5条",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, data);
  const result = await createMissionFromPlannedCommand("每天早上8点监控抖音商户数据，最多5条", data, {
    missionPlan,
    verification: missionPlan.verification,
    dispatch: {
      missionTitle: missionPlan.missionTitle,
      intentSummary: missionPlan.understanding,
      domain: missionPlan.missionType,
      priority: "normal",
      workOrders: [],
      inputs: [],
      outputs: missionPlan.deliverables.map((item) => item.ownerVisibleResult),
      acceptanceCriteria: [],
      contextResolution: {},
      blueprint: { missionPlan },
      requiredTools: [],
      reason: missionPlan.understanding,
      provider: "test",
      missionPlan,
    },
  }, false);
  assert("Watch executor creates Watch Mission deliverable", Boolean(result.watchMission?.id));
  assert("Watch executor returns MissionPlan execution stages", result.executionStages.join(" > ") === "cs > qa");
  assert("Watch executor queues worker cards instead of marking them done", result.mission.workers.map((worker) => worker.status).join(" > ") === "waiting > waiting");
  assert("Watch executor creates agent runs for queued stages", (data.agentRuns || []).filter((run) => run.missionId === result.mission.id).length === 2);
  assert("Watch executor stores one watch mission", (data.watchMissions || []).length === 1);
}

function runContextMemoryRecipientCheck() {
  const mission = {
    id: "mission_context_email",
    title: "生日祝福 PDF",
    founderInput: "生成生日祝福 PDF 并发送给 langwang2537@gmail.com",
    csArtifact: {
      emailDelivery: {
        recipients: ["langwang2537@gmail.com"],
      },
    },
  };
  const data = testData();
  data.profile.email = {
    enabled: true,
    username: "owner@example.com",
    smtpHost: "smtp.example.com",
    smtpPassword: "configured",
  };
  data.missions = [mission];
  const contextMemory = buildCeoContextMemory("把刚刚那个 PDF 再发给刚刚那个邮箱", mission, data, "follow_up");
  assert(
    "Context Memory inherits the previous recipient when founder says just-used mailbox",
    contextMemory.recipients.inheritedFromCurrentMission.includes("langwang2537@gmail.com")
      && contextMemory.recipients.lastKnown.includes("langwang2537@gmail.com"),
  );
  const plan = {
    missionTitle: "重发 PDF",
    missionType: "document_delivery",
    understanding: "Resend the previous PDF to the previous mailbox.",
    shouldCreateNewMission: false,
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Send the existing PDF by email." },
      { stageKey: "qa", worker: "QA Agent", goal: "Verify attachment and recipient." },
    ],
    deliverables: [{ type: "pdf", channel: "email", recipient: "", ownerVisibleResult: "Previous PDF resent by email." }],
  };
  const verification = verifyMissionPlan(plan, contextMemory, data);
  assert(
    "Verifier accepts inherited recipient instead of blocking for missing recipient",
    !verification.issues.some((issue) => issue.code === "MISSING_RECIPIENT"),
  );
}

function runPreviousReferenceMustFollowUpCheck() {
  const mission = {
    id: "mission_previous_pdf",
    title: "生日祝福 PDF",
    founderInput: "生成生日祝福 PDF 并发送给 langwang2537@gmail.com",
    codeArtifact: {
      document: {
        pdfFileName: "birthday.pdf",
        recipients: ["langwang2537@gmail.com"],
      },
    },
    csArtifact: {
      emailDelivery: {
        recipients: ["langwang2537@gmail.com"],
      },
    },
  };
  const data = testData();
  data.profile.email = {
    enabled: true,
    username: "owner@example.com",
    smtpHost: "smtp.example.com",
    smtpPassword: "configured",
  };
  data.missions = [mission];
  const contextMemory = buildCeoContextMemory("把刚刚那个 PDF 再发给刚刚那个邮箱", mission, data, "follow_up");
  const wrongNewPlan = {
    missionTitle: "重发 PDF",
    missionType: "document_delivery",
    understanding: "Send the previous PDF to the previous mailbox.",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Send the PDF by email." },
      { stageKey: "qa", worker: "QA Agent", goal: "Verify the send result." },
    ],
    deliverables: [{ type: "pdf", channel: "email", recipient: "langwang2537@gmail.com", ownerVisibleResult: "Previous PDF resent by email." }],
  };
  const verification = verifyMissionPlan(wrongNewPlan, contextMemory, data);
  assert("Previous-context reference marked as new mission needs replan", verification.status === "needs_replan");
  assert(
    "Verifier reports context-reference relation mismatch",
    verification.issues.some((issue) => issue.code === "REFERENCE_CONTEXT_SHOULD_FOLLOW_UP"),
  );
}

function runBlockedCeoResultEnvelopeCheck() {
  const missionPlan = {
    missionTitle: "抖音商户数据监控",
    missionType: "watch_mission",
    ceoReply: "我理解这是长期监控任务，但需要先连接抖音数据源。",
    verification: {
      status: "blocked",
      blocking: [{ code: "DATA_SOURCE_NOT_READY", message: "需要先配置抖音数据源。" }],
      issues: [{ code: "DATA_SOURCE_NOT_READY", message: "需要先配置抖音数据源。" }],
    },
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "扫描并发送报告。" },
      { stageKey: "qa", worker: "QA Agent", goal: "验证误报漏报。" },
    ],
    deliverables: [{ type: "watch_mission", ownerVisibleResult: "每日08:00一屏风险清单。" }],
  };
  const error = new Error("需要先配置抖音数据源。");
  error.statusCode = 409;
  error.code = "DATA_SOURCE_NOT_READY";
  error.missionPlan = missionPlan;
  error.verification = missionPlan.verification;
  const result = blockedCeoResultFromError(error);
  assert("Blocked CEO result exists", Boolean(result));
  assert("Blocked CEO result is marked blocked", result.blocked === true);
  assert("Blocked CEO result uses blocked_plan command mode", result.commandMode === "blocked_plan");
  assert("Blocked CEO result carries MissionPlan", result.missionPlan?.missionTitle === missionPlan.missionTitle);
  assert("Blocked CEO result carries verification", result.verification === missionPlan.verification);
  assert(
    "Blocked CEO result explains verifier state in Chinese",
    /任务尚未开始|执行前检查/.test(result.ceoReply)
      && !/This mission|Plan Verifier/i.test(result.ceoReply),
    result.ceoReply,
  );
  assert("Blocked CEO result overwrites stale plan reply for UI", result.missionPlan?.ceoReply === result.ceoReply);
  assert("Blocked CEO result has no executable stages", Array.isArray(result.executionStages) && result.executionStages.length === 0);
}

function runExecutorRefusesUnreadyMissionPlanCheck() {
  const blockedPlan = {
    missionTitle: "Blocked executor plan",
    missionType: "recurring_business_watch",
    understanding: "Monitor Douyin data, but the data source is missing.",
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Scan Douyin signals." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate watch quality." },
    ],
    deliverables: [{ type: "watch_mission", sourceType: "douyin", ownerVisibleResult: "Daily risk list." }],
    verification: {
      status: "blocked",
      issues: [{ code: "DATA_SOURCE_NOT_READY", message: "Douyin data source is not configured.", severity: "blocking" }],
      blocking: [{ code: "DATA_SOURCE_NOT_READY", message: "Douyin data source is not configured.", severity: "blocking" }],
      replan: [],
    },
  };
  let blockedError = null;
  try {
    runMissionPipeline(createMissionShellFromPlan("Monitor Douyin", blockedPlan), testData());
  } catch (error) {
    blockedError = error;
  }
  assert("Executor refuses blocked MissionPlan before running workers", blockedError?.code === "DATA_SOURCE_NOT_READY");

  const replanPlan = {
    missionTitle: "Needs replan executor plan",
    missionType: "app_build",
    understanding: "Build an app, but the CEO forgot Code Agent.",
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design the app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the app." },
    ],
    deliverables: [{ type: "web_app", ownerVisibleResult: "Runnable app." }],
    verification: {
      status: "needs_replan",
      issues: [{ code: "APP_WITHOUT_CODE", message: "App requires Code Agent.", severity: "replan" }],
      blocking: [],
      replan: [{ code: "APP_WITHOUT_CODE", message: "App requires Code Agent.", severity: "replan" }],
    },
  };
  let replanError = null;
  try {
    runMissionPipeline(createMissionShellFromPlan("Build app", replanPlan), testData());
  } catch (error) {
    replanError = error;
  }
  assert("Executor refuses needs_replan MissionPlan before running workers", replanError?.code === "APP_WITHOUT_CODE");

  const missingInfoPlan = {
    missionTitle: "Missing information executor plan",
    missionType: "document_delivery",
    understanding: "Create a document, but required user input is missing.",
    requiresUserInput: true,
    missingInformation: ["recipient email"],
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the document." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the document." },
    ],
    deliverables: [{ type: "pdf", ownerVisibleResult: "Generated PDF." }],
  };
  missingInfoPlan.verification = verifyMissionPlan(missingInfoPlan, {
    founderCommand: "Create and send a PDF, but no recipient is available.",
    profile: { email: { enabled: true, hasSmtpPassword: true }, deployment: { ready: false } },
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, testData());
  let missingInfoError = null;
  try {
    runMissionPipeline(createMissionShellFromPlan("Create missing info PDF", missingInfoPlan), testData());
  } catch (error) {
    missingInfoError = error;
  }
  assert("Executor refuses missing-information MissionPlan before running workers", missingInfoError?.code === "MISSING_REQUIRED_INFORMATION");
}

function runInternalReplanNeverPersistsAsOwnerBlockerCheck() {
  const data = testData();
  const issue = {
    code: "PLAN_CRITIQUE_REPLAN",
    message: "The plan needs an internal worker or deliverable adjustment.",
    severity: "replan",
    target: "missionPlan",
  };
  const verification = {
    status: "needs_replan",
    issues: [issue],
    blocking: [],
    replan: [issue],
    internalRepair: { status: "exhausted", attempts: 2, history: [] },
  };
  const missionPlan = {
    missionTitle: "Internal repair only",
    missionType: "customer_service_resolution",
    understanding: "The owner supplied all required facts.",
    ceoReply: "The supplied facts are complete.",
    requiresUserInput: false,
    missingInformation: [],
    blockingConfig: [],
    tasks: [{ stageKey: "cs", worker: "Craft Agent", goal: "Prepare the response." }],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "Customer response draft." }],
    verification,
  };
  assert("needs_replan is recognized as internal repair", missionPlanNeedsInternalRepair(verification));
  let repairError = null;
  try {
    persistBlockedMissionPlan(data, "继续当前任务", {
      missionPlan,
      verification,
      dispatch: { missionPlan },
    });
  } catch (error) {
    repairError = error;
  }
  assert(
    "Internal replan exhaustion is not persisted as an owner-visible blocked Mission",
    repairError?.code === "MISSION_PLAN_REPAIR_EXHAUSTED" && data.missions.length === 0,
  );
  assert(
    "Internal replan exhaustion is not converted into a blocked CEO result",
    blockedCeoResultFromError(repairError) === null,
  );
}

function runContextMemoryOperationalProfileCheck() {
  const mission = {
    id: "mission_context_assets",
    title: "客户流失监控日报",
    founderInput: "做一个客户流失监控日报 PDF",
    codeArtifact: {
      title: "客户流失监控日报",
      document: {
        documentTitle: "客户流失监控日报",
        pdfFileName: "retention-report.pdf",
        recipients: ["boss@example.com"],
        generatedAt: "2026-06-15T08:00:00.000Z",
      },
      generatedAt: "2026-06-15T08:00:00.000Z",
    },
    csArtifact: {
      emailDelivery: {
        status: "completed",
        recipients: ["boss@example.com"],
      },
    },
  };
  const data = testData();
  data.profile.email = {
    enabled: true,
    username: "owner@example.com",
    smtpHost: "smtp.example.com",
    smtpPort: 465,
    smtpPassword: "configured",
  };
  data.profile.deployment = {
    enabled: true,
    preferredProvider: "company_server",
    host: "example.com",
    username: "deploy",
    remotePath: "/var/www/app",
    domain: "https://example.com",
  };
  data.dataSources = [{
    id: "ds_douyin_csv",
    type: "douyin",
    name: "抖音商户 CSV",
    mode: "csv_import",
    status: "connected",
    importedAt: "2026-06-15T07:50:00.000Z",
    records: [{ id: "r1", refundRate: 0.12 }],
    signals: [],
  }];
  data.missions = [mission];
  const contextMemory = buildCeoContextMemory("把刚才那个日报发给刚刚邮箱，然后继续监控抖音数据", mission, data, "follow_up");
  assert("Context Memory marks previous-context reference", contextMemory.referenceAnalysis.referencesPreviousContext === true);
  assert("Context Memory exposes current reusable artifacts", contextMemory.reusableContext.currentMissionArtifacts.some((item) => item.type === "pdf"));
  assert("Context Memory exposes last artifact", contextMemory.reusableContext.lastArtifact?.type === "pdf");
  assert("Context Memory marks email send ready", contextMemory.configurationStatus.emailSendReady === true);
  assert("Context Memory marks public deployment ready", contextMemory.configurationStatus.publicDeploymentReady === true);
  assert("Context Memory exposes operational Douyin data source", contextMemory.configurationStatus.operationalDataSourceTypes.includes("douyin"));
}

function runContextMemoryKeepsCurrentMissionPlanCheck() {
  const mission = {
    id: "mission_pdf_context",
    title: "生日祝福 PDF",
    domain: "document_delivery",
    founderInput: "生成生日祝福 PDF 并发给 langwang2537@gmail.com",
    missionPlan: {
      missionTitle: "生日祝福 PDF",
      missionType: "document_delivery",
      understanding: "生成一份生日祝福 PDF 并发送邮件。",
      relationToPrevious: "new_goal",
      shouldCreateNewMission: true,
      tasks: [
        { stageKey: "code", worker: "Code Agent", goal: "生成 PDF。" },
        { stageKey: "qa", worker: "QA Agent", goal: "验收 PDF。" },
        { stageKey: "cs", worker: "CS Agent", goal: "发送邮件。" },
      ],
      deliverables: [{ type: "pdf", title: "生日祝福 PDF", channel: "email", ownerVisibleResult: "PDF 邮件附件。" }],
    },
    codeArtifact: {
      document: {
        pdfFileName: "birthday.pdf",
        recipients: ["langwang2537@gmail.com"],
      },
    },
    csArtifact: {
      emailDelivery: {
        recipients: ["langwang2537@gmail.com"],
      },
    },
  };
  const data = testData();
  data.missions = [mission];
  const contextMemory = buildCeoContextMemory(
    "我想弄一个公司抽奖大转盘，内容有1到50元奖金红包，总共50个元素",
    mission,
    data,
    "follow_up",
  );
  assert("Context Memory carries current mission plan type", contextMemory.currentMission.missionPlan.missionType === "document_delivery");
  assert("Context Memory carries current mission deliverable type", contextMemory.currentMission.missionPlan.deliverables.some((item) => item.type === "pdf"));
  assert("Context Memory carries current artifact records", contextMemory.currentArtifacts.some((item) => item.type === "pdf"));
  assert("Context Memory exposes current artifact types", contextMemory.currentMission.artifactTypes.includes("pdf"));
}

function runNewGoalMarkedAsFollowUpVerifierCheck() {
  const contextMemory = {
    founderCommand: "我想弄一个公司抽奖大转盘，内容有1到50元奖金红包，总共50个元素",
    currentMission: {
      id: "mission_pdf_context",
      title: "生日祝福 PDF",
      missionPlan: { missionType: "document_delivery" },
    },
    referenceAnalysis: {
      referencesPreviousContext: false,
    },
    profile: {
      email: { enabled: true, hasSmtpPassword: true },
      deployment: { ready: false },
    },
    recipients: {
      explicit: [],
      inheritedFromCurrentMission: [],
      lastKnown: ["langwang2537@gmail.com"],
    },
  };
  const wrongFollowUpPlan = {
    missionTitle: "公司抽奖大转盘",
    missionType: "app_build",
    understanding: "为公司活动做一个 1 到 50 元红包奖金的大转盘。",
    relationToPrevious: "new_goal",
    shouldCreateNewMission: false,
    contextUsed: {
      assumptions: ["这是一个独立的新目标，不应复用生日祝福 PDF 的交付流。"],
    },
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "设计抽奖页面和交互。" },
      { stageKey: "code", worker: "Code Agent", goal: "实现抽奖大转盘。" },
      { stageKey: "qa", worker: "QA Agent", goal: "验证抽奖逻辑。" },
    ],
    deliverables: [{ type: "web_app", channel: "local", ownerVisibleResult: "可运行的抽奖大转盘。" }],
  };
  const verification = verifyMissionPlan(wrongFollowUpPlan, contextMemory, testData());
  assert("New goal marked as follow-up needs replan", verification.status === "needs_replan");
  assert(
    "Verifier reports NEW_GOAL_MARKED_AS_FOLLOW_UP",
    verification.issues.some((issue) => issue.code === "NEW_GOAL_MARKED_AS_FOLLOW_UP"),
  );
}

function runFollowUpDeliverableConflictVerifierCheck() {
  const contextMemory = {
    founderCommand: "我想弄一个公司抽奖大转盘，内容有1到50元奖金红包，总共50个元素",
    currentMission: {
      id: "mission_pdf_context",
      title: "生日祝福 PDF",
      missionPlan: {
        missionType: "document_delivery",
        deliverables: [{ type: "pdf", title: "生日祝福 PDF" }],
      },
      artifactTypes: ["pdf", "implementation"],
      hasDocument: true,
    },
    referenceAnalysis: {
      referencesPreviousContext: false,
    },
    profile: {
      email: { enabled: true, hasSmtpPassword: true },
      deployment: { ready: false },
    },
    recipients: {
      explicit: [],
      inheritedFromCurrentMission: [],
      lastKnown: ["langwang2537@gmail.com"],
    },
  };
  const wrongFollowUpPlan = {
    missionTitle: "公司抽奖大转盘",
    missionType: "app_build",
    understanding: "为公司活动做一个 1 到 50 元红包奖金的大转盘。",
    relationToPrevious: "follow_up",
    shouldCreateNewMission: false,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "设计抽奖页面和交互。" },
      { stageKey: "code", worker: "Code Agent", goal: "实现抽奖大转盘。" },
      { stageKey: "qa", worker: "QA Agent", goal: "验证抽奖逻辑。" },
    ],
    deliverables: [{ type: "web_app", channel: "local", ownerVisibleResult: "可运行的抽奖大转盘。" }],
  };
  const verification = verifyMissionPlan(wrongFollowUpPlan, contextMemory, testData());
  assert("Follow-up deliverable family conflict needs replan", verification.status === "needs_replan");
  assert(
    "Verifier reports FOLLOW_UP_DELIVERABLE_CONFLICT",
    verification.issues.some((issue) => issue.code === "FOLLOW_UP_DELIVERABLE_CONFLICT"),
  );

  const sameFamilyFollowUpPlan = {
    missionTitle: "生日祝福 PDF 修改",
    missionType: "document_delivery",
    understanding: "继续修改当前 PDF 的正文。",
    relationToPrevious: "follow_up",
    shouldCreateNewMission: false,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "修改 PDF 正文。" },
      { stageKey: "qa", worker: "QA Agent", goal: "验收 PDF 修改。" },
    ],
    deliverables: [{ type: "pdf", channel: "workspace", ownerVisibleResult: "更新后的 PDF。" }],
  };
  const sameFamilyVerification = verifyMissionPlan(sameFamilyFollowUpPlan, {
    ...contextMemory,
    founderCommand: "把标题改一下",
  }, testData());
  assert(
    "Same deliverable family follow-up is not rejected as conflict",
    !sameFamilyVerification.issues.some((issue) => issue.code === "FOLLOW_UP_DELIVERABLE_CONFLICT"),
  );
}

function runFollowUpWithoutContextVerifierCheck() {
  const plan = {
    missionTitle: "Follow-up without context",
    missionType: "document_delivery",
    understanding: "Reuse the previous artifact.",
    shouldCreateNewMission: false,
    tasks: [],
    deliverables: [],
  };
  const verification = verifyMissionPlan(plan, {
    founderCommand: "继续刚刚那个",
    currentMission: null,
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, testData());
  assert("Follow-up plan without current mission needs replan", verification.status === "needs_replan");
  assert(
    "Verifier reports FOLLOW_UP_WITHOUT_CONTEXT",
    verification.issues.some((issue) => issue.code === "FOLLOW_UP_WITHOUT_CONTEXT"),
  );
}

function runVerifierSelfConsistencyRulesCheck() {
  const baseContext = {
    founderCommand: "老板给了一个具体交付需求",
    currentMission: null,
    profile: {
      email: {
        enabled: true,
        hasSmtpPassword: true,
      },
      deployment: {
        ready: false,
      },
    },
    recipients: {
      explicit: ["boss@example.com"],
      inheritedFromCurrentMission: [],
      lastKnown: ["boss@example.com"],
    },
  };

  const workspaceOnlyPlan = normalizeMissionPlan({
    missionTitle: "Workspace-only web artifact",
    missionType: "app",
    shouldCreateNewMission: true,
    requiredTools: ["courier_notifications"],
    tasks: [{
      id: "build-app",
      executionProtocol: "universal-agent.v1",
      roleId: "frontend_engineer",
      requiredCapabilities: ["frontend_development"],
      accessPolicy: { allowedToolIds: ["courier_notifications"] },
      outputContract: { type: "web_app", formats: ["html"], artifactRequired: true },
      acceptanceContract: { criteria: ["opens"], reviewerCapabilities: ["artifact_validation"] },
    }],
    deliverables: [{
      id: "app-file",
      type: "web_app",
      channel: "workspace",
      outputFormat: "html",
      producerWorkPackageId: "build-app",
    }],
  }, "在工作空间交付一个网页文件", baseContext);
  assert("Workspace-only plans prune unrequested notification tools", !workspaceOnlyPlan.requiredTools.includes("courier_notifications"));
  assert(
    "Workspace-only work packages prune unrequested notification allowlists",
    !workspaceOnlyPlan.tasks.some((task) => (task.accessPolicy?.allowedToolIds || []).includes("courier_notifications")),
  );
  const appQuantityIsNotResearchLimit = verifyMissionPlan({
    missionTitle: "一个响应式网页工具",
    missionType: "web_app",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{
      id: "responsive-tool",
      type: "web_app",
      channel: "workspace",
      outputLimit: 3,
      researchSpec: { query: "responsive patterns", requiredFields: ["pattern"], limit: 3 },
    }],
  }, {
    ...baseContext,
    founderCommand: "制作一个可直接打开使用的响应式网页工具",
  }, testData());
  assert(
    "A requested artifact quantity is not misapplied as a research result limit",
    !appQuantityIsNotResearchLimit.issues.some((issue) => issue.code === "EXPLICIT_OUTPUT_LIMIT_MISMATCH"),
  );
  const appTypeWithOnlyReply = verifyMissionPlan({
    missionTitle: "App type but reply only",
    missionType: "app_build",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "我会解释怎么做应用。" }],
  }, baseContext, testData());
  assert(
    "Verifier rejects app mission type that only returns owner_reply",
    appTypeWithOnlyReply.issues.some((issue) => issue.code === "MISSION_TYPE_DELIVERABLE_MISMATCH"),
  );

  const appTypeWithHtmlArtifact = verifyMissionPlan({
    missionTitle: "HTML app artifact",
    missionType: "app_build",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design the app." },
      { stageKey: "code", worker: "Code Agent", goal: "Build the app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the app." },
      { stageKey: "cs", worker: "CS Agent", goal: "Prepare the verified handoff." },
    ],
    deliverables: [{ type: "artifact", outputFormat: "html", ownerVisibleResult: "Runnable HTML application." }],
  }, baseContext, testData());
  assert(
    "Verifier recognizes generic artifacts by their concrete output format",
    !appTypeWithHtmlArtifact.issues.some((issue) => ["MISSION_TYPE_DELIVERABLE_MISMATCH", "TASKS_WITHOUT_CONCRETE_DELIVERABLE"].includes(issue.code)),
  );

  const documentTypeWithOnlyReply = verifyMissionPlan({
    missionTitle: "Document type but reply only",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "我会解释怎么生成 PDF。" }],
  }, baseContext, testData());
  assert(
    "Verifier rejects document mission type that only returns owner_reply",
    documentTypeWithOnlyReply.issues.some((issue) => issue.code === "MISSION_TYPE_DELIVERABLE_MISMATCH"),
  );

  const documentTypeWithStructuredFile = verifyMissionPlan({
    missionTitle: "Structured document file",
    missionType: "document_generation",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the structured file." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the structured file." },
    ],
    deliverables: [{ type: "file", outputFormat: "csv", ownerVisibleResult: "Downloadable CSV file." }],
  }, baseContext, testData());
  assert(
    "Verifier accepts structured files for document-generation missions",
    !documentTypeWithStructuredFile.issues.some((issue) => issue.code === "MISSION_TYPE_DELIVERABLE_MISMATCH"),
  );

  const fileTypeWithOnlyReply = verifyMissionPlan({
    missionTitle: "File type but reply only",
    missionType: "file_processing",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "我会解释怎么生成文件。" }],
  }, baseContext, testData());
  assert(
    "Verifier rejects file mission type that only returns owner_reply",
    fileTypeWithOnlyReply.issues.some((issue) => issue.code === "MISSION_TYPE_DELIVERABLE_MISMATCH"),
  );

  const validOwnerReplyOnly = verifyMissionPlan({
    missionTitle: "Advice only",
    missionType: "owner_reply",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "只解释方案，不执行交付。" }],
  }, baseContext, testData());
  assert(
    "Verifier still allows true owner_reply-only plans",
    !validOwnerReplyOnly.issues.some((issue) => issue.code === "MISSION_TYPE_DELIVERABLE_MISMATCH"),
  );

  const dynamicWorkerPlan = normalizeMissionPlan({
    missionTitle: "Dynamic specialist plan",
    missionType: "file_processing",
    shouldCreateNewMission: true,
    tasks: [
      {
        execution_protocol: "universal-agent.v1",
        role_id: "backend_engineer",
        department_id: "engineering",
        worker: "Backend Engineer",
        required_capabilities: ["backend_development", "api_development"],
        goal: "Generate a file through a dynamically staffed specialist.",
      },
    ],
    deliverables: [{ type: "file", ownerVisibleResult: "A generated file." }],
  }, "Generate a file", baseContext);
  assert(
    "MissionPlan normalization preserves dynamic specialist contracts",
    dynamicWorkerPlan.tasks.length === 1
      && dynamicWorkerPlan.tasks[0].invalidWorker === false
      && dynamicWorkerPlan.tasks[0].executionProtocol === "universal-agent.v1"
      && dynamicWorkerPlan.tasks[0].roleId === "backend_engineer",
  );
  const dynamicWorkerVerification = verifyMissionPlan(dynamicWorkerPlan, baseContext, testData());
  assert(
    "Verifier accepts dynamic roles and delegates availability to StaffingEngine",
    !dynamicWorkerVerification.issues.some((issue) => issue.code === "UNKNOWN_WORKER"),
  );

  const missingInfoPlan = normalizeMissionPlan({
    missionTitle: "Missing information plan",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    requiresUserInput: true,
    missingInformation: ["recipient email", "watermark text"],
    tasks: [
      { stage_key: "code", worker: "Code Agent", goal: "Generate the requested PDF after all required information is available." },
      { stage_key: "qa", worker: "QA Agent", goal: "Validate the generated PDF." },
    ],
    deliverables: [{ type: "pdf", owner_visible_result: "Generated PDF." }],
  }, "Create a PDF, but key information is missing", baseContext);
  const missingInfoVerification = verifyMissionPlan(missingInfoPlan, baseContext, testData());
  assert("Verifier blocks plans that explicitly require user input", missingInfoVerification.status === "blocked");
  assert(
    "Verifier reports missing required information as a blocking issue",
    missingInfoVerification.issues.some((issue) => issue.code === "MISSING_REQUIRED_INFORMATION" && issue.severity === "blocking"),
  );

  const missingInfoOnlyVerification = verifyMissionPlan({
    missionTitle: "Missing information without boolean flag",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    missingInformation: ["source document"],
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the document." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the document." },
    ],
    deliverables: [{ type: "pdf", ownerVisibleResult: "Generated PDF." }],
  }, baseContext, testData());
  assert(
    "Verifier treats missingInformation as a non-blocking assumption when requiresUserInput is false",
    !missingInfoOnlyVerification.issues.some((issue) => issue.code === "MISSING_REQUIRED_INFORMATION"),
  );

  const staleOptionalConfigPlan = normalizeMissionPlan({
    missionTitle: "Executable local delivery",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    blockingConfig: ["email_config", "public_deployment"],
    tasks: [
      { stageKey: "universal", roleId: "content_operator", goal: "Generate a local Markdown document." },
    ],
    deliverables: [{ type: "document", outputFormat: "markdown", ownerVisibleResult: "Local Markdown document." }],
  }, "Generate a local document without sending or publishing it", baseContext);
  assert(
    "Normalizer discards stale configuration blockers when the plan does not require user input",
    staleOptionalConfigPlan.blockingConfig.length === 0,
  );

  const codeTaskOnlyReply = verifyMissionPlan({
    missionTitle: "Code task but reply only",
    missionType: "general_mission",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Create a concrete output." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "A short confirmation reply." }],
  }, baseContext, testData());
  assert(
    "Verifier rejects Code task when deliverables only contain owner_reply",
    codeTaskOnlyReply.issues.some((issue) => issue.code === "TASKS_WITHOUT_CONCRETE_DELIVERABLE"),
  );

  const designTaskOnlyReply = verifyMissionPlan({
    missionTitle: "Design task but reply only",
    missionType: "general_mission",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design a concrete screen." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "A short confirmation reply." }],
  }, baseContext, testData());
  assert(
    "Verifier rejects Design task when deliverables only contain owner_reply",
    designTaskOnlyReply.issues.some((issue) => issue.code === "TASKS_WITHOUT_CONCRETE_DELIVERABLE"),
  );

  const qaTaskOnlyReply = verifyMissionPlan({
    missionTitle: "QA task reply only",
    missionType: "artifact_validation",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "qa", worker: "QA Agent", goal: "Review the existing artifact and report findings." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "A validation summary for the founder." }],
  }, baseContext, testData());
  assert(
    "Verifier allows QA-only reply plans without forcing a new artifact deliverable",
    !qaTaskOnlyReply.issues.some((issue) => issue.code === "TASKS_WITHOUT_CONCRETE_DELIVERABLE"),
  );

  const craftTaskOnlyReply = verifyMissionPlan({
    missionTitle: "Craft task reply only",
    missionType: "customer_success_followup",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "cs", worker: "Craft Agent", goal: "Follow up with the founder and summarize next steps." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "A follow-up summary for the founder." }],
  }, baseContext, testData());
  assert(
    "Verifier allows Craft-only reply plans without forcing a new artifact deliverable",
    !craftTaskOnlyReply.issues.some((issue) => issue.code === "TASKS_WITHOUT_CONCRETE_DELIVERABLE"),
  );

  const appWithoutCode = verifyMissionPlan({
    missionTitle: "App without code",
    missionType: "app_build",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design the app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the app." },
    ],
    deliverables: [{ type: "web_app", ownerVisibleResult: "A runnable app." }],
  }, baseContext, testData());
  assert("Verifier rejects app deliverable without an artifact producer", appWithoutCode.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_PRODUCER"));

  const pdfWithoutQa = verifyMissionPlan({
    missionTitle: "PDF without QA",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      {
        id: "produce-pdf",
        executionProtocol: "universal-agent.v1",
        roleId: "content_operator",
        requiredCapabilities: ["document_office"],
        goal: "Generate PDF.",
        outputContract: { type: "document", artifactRequired: true, formats: ["pdf"] },
        acceptanceContract: { criteria: ["PDF opens"], reviewerCapabilities: ["artifact_validation"] },
      },
    ],
    deliverables: [{
      type: "pdf",
      artifactId: "new-planned-pdf-id",
      producerWorkPackageId: "produce-pdf",
      ownerVisibleResult: "A generated PDF.",
    }],
  }, baseContext, testData());
  assert("Verifier rejects a newly identified PDF deliverable without independent acceptance", pdfWithoutQa.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_ACCEPTANCE"));

  const pdfWithQaEvidence = verifyMissionPlan({
    missionTitle: "PDF with QA acceptance evidence",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      {
        id: "produce-pdf",
        executionProtocol: "universal-agent.v1",
        roleId: "content_operator",
        requiredCapabilities: ["document_office"],
        goal: "Generate PDF.",
        outputContract: { type: "document", artifactRequired: true, formats: ["pdf"] },
        acceptanceContract: { criteria: ["PDF opens"], reviewerCapabilities: ["artifact_validation"] },
      },
      {
        id: "accept-pdf",
        executionProtocol: "universal-agent.v1",
        roleId: "quality_engineer",
        requiredCapabilities: ["artifact_validation"],
        dependsOn: ["produce-pdf"],
        goal: "Validate the PDF and record acceptance evidence.",
        outputContract: { type: "qa_report", artifactRequired: true, formats: ["json"] },
        acceptanceContract: { criteria: ["Evidence records the verdict"] },
      },
    ],
    deliverables: [
      {
        id: "generated-pdf",
        type: "pdf",
        outputFormat: "pdf",
        producerWorkPackageId: "produce-pdf",
        ownerVisibleResult: "A generated PDF.",
      },
      {
        id: "pdf-acceptance-report",
        type: "document",
        outputFormat: "markdown",
        producerWorkPackageId: "accept-pdf",
        ownerVisibleResult: "Independent PDF acceptance evidence.",
      },
    ],
  }, baseContext, testData());
  assert(
    "Verifier accepts QA reports as terminal acceptance evidence without recursive QA",
    !pdfWithQaEvidence.issues.some((issue) => [
      "DELIVERABLE_WITHOUT_PRODUCER",
      "DELIVERABLE_PRODUCER_CAPABILITY_MISMATCH",
      "DELIVERABLE_WITHOUT_ACCEPTANCE",
    ].includes(issue.code)),
    JSON.stringify(pdfWithQaEvidence.issues),
  );

  const pdfWithQaCertificate = verifyMissionPlan({
    missionTitle: "PDF with terminal QA certificate",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      {
        id: "produce-pdf",
        executionProtocol: "universal-agent.v1",
        roleId: "content_operator",
        requiredCapabilities: ["document_office"],
        goal: "Generate PDF.",
        outputContract: { type: "document", artifactRequired: true, formats: ["pdf"] },
        acceptanceContract: { criteria: ["PDF opens"], reviewerCapabilities: ["artifact_validation"] },
      },
      {
        id: "certify-pdf",
        executionProtocol: "universal-agent.v1",
        roleId: "quality_engineer",
        requiredCapabilities: ["artifact_validation", "acceptance_testing"],
        dependsOn: ["produce-pdf"],
        goal: "Validate the PDF and issue a QA certificate.",
        outputContract: { type: "quality_report_and_certificate", artifactRequired: true, formats: ["json"] },
        acceptanceContract: { criteria: ["Certificate records the verdict"] },
      },
    ],
    deliverables: [
      {
        id: "generated-pdf",
        type: "pdf",
        outputFormat: "pdf",
        producerWorkPackageId: "produce-pdf",
      },
      {
        id: "pdf-qa-certificate",
        type: "quality_document",
        outputFormat: "json",
        producerWorkPackageId: "certify-pdf",
      },
    ],
  }, baseContext, testData());
  assert(
    "Verifier treats QA certificates as terminal acceptance evidence without recursive QA",
    !pdfWithQaCertificate.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_ACCEPTANCE"),
    JSON.stringify(pdfWithQaCertificate.issues),
  );

  const emailWithoutCraft = verifyMissionPlan({
    missionTitle: "Email without Craft",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
    ],
    deliverables: [{ type: "pdf", channel: "email", recipient: "boss@example.com", ownerVisibleResult: "Email the PDF to boss@example.com." }],
  }, baseContext, testData());
  assert("Verifier rejects email delivery without outbound capability", emailWithoutCraft.issues.some((issue) => issue.code === "OUTBOUND_WITHOUT_DELIVERY_CAPABILITY"));

  const chineseEmailWithoutCraft = verifyMissionPlan({
    missionTitle: "中文邮箱交付缺 Craft",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
    ],
    deliverables: [{ type: "pdf", recipient: "boss@example.com", ownerVisibleResult: "把 PDF 发到老板邮箱 boss@example.com。" }],
  }, baseContext, testData());
  assert("Verifier recognizes structured recipient email delivery without explicit channel", chineseEmailWithoutCraft.issues.some((issue) => issue.code === "OUTBOUND_WITHOUT_DELIVERY_CAPABILITY"));

  const chineseEmailMissingSmtp = verifyMissionPlan({
    missionTitle: "中文邮箱交付缺 SMTP",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
      { stageKey: "cs", worker: "CS Agent", goal: "Send email." },
    ],
    deliverables: [{ type: "pdf", recipient: "boss@example.com", ownerVisibleResult: "生成 PDF 后通过邮箱发送给 boss@example.com。" }],
  }, {
    ...baseContext,
    profile: { ...baseContext.profile, email: { enabled: false, hasSmtpPassword: false } },
  }, testData());
  assert("Verifier blocks Chinese email delivery when SMTP is missing", chineseEmailMissingSmtp.issues.some((issue) => issue.code === "MISSING_SMTP_CONFIG"));

  const publicWithoutServer = verifyMissionPlan({
    missionTitle: "Public app without server",
    missionType: "app_build",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design app." },
      { stageKey: "code", worker: "Code Agent", goal: "Build app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate app." },
    ],
    deliverables: [{ type: "web_app", channel: "public", ownerVisibleResult: "公网链接给客户访问。" }],
  }, baseContext, testData());
  assert("Verifier asks the owner to choose a public deployment target", publicWithoutServer.issues.some((issue) => issue.code === "DEPLOYMENT_TARGET_SELECTION_REQUIRED"));

  const chineseShareWithoutServer = verifyMissionPlan({
    missionTitle: "微信群分享链接缺服务器",
    missionType: "app_build",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design app." },
      { stageKey: "code", worker: "Code Agent", goal: "Build app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate app." },
    ],
    deliverables: [{ type: "web_app", channel: "wechat_group", ownerVisibleResult: "生成一个可以发到公司微信群的投票链接。" }],
  }, baseContext, testData());
  assert("Verifier treats structured group-share channel as public deployment", chineseShareWithoutServer.issues.some((issue) => issue.code === "DEPLOYMENT_TARGET_SELECTION_REQUIRED"));

  const textOnlyPublicWithoutServer = verifyMissionPlan({
    missionTitle: "文本提到公网但未声明发布",
    missionType: "app_build",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design app." },
      { stageKey: "code", worker: "Code Agent", goal: "Build app." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate app." },
    ],
    deliverables: [{ type: "web_app", channel: "workspace", ownerVisibleResult: "先生成工作台预览，后续可以再讨论公网链接。" }],
  }, baseContext, testData());
  assert(
    "Verifier ignores free-text public wording when structured channel is workspace",
    !textOnlyPublicWithoutServer.issues.some((issue) => issue.code === "MISSING_DEPLOYMENT_CONFIG"),
  );

  const ownerReplyMentionsGroupShare = verifyMissionPlan({
    missionTitle: "解释群分享方式",
    missionType: "owner_reply",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "解释如何把小程序链接发到公司微信群，但不要执行发布。" }],
  }, baseContext, testData());
  assert(
    "Verifier does not require deployment for owner_reply that only explains group sharing",
    !ownerReplyMentionsGroupShare.issues.some((issue) => issue.code === "MISSING_DEPLOYMENT_CONFIG"),
  );

  const localPdfNoEmail = verifyMissionPlan({
    missionTitle: "本地 PDF",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
    ],
    deliverables: [{ type: "pdf", ownerVisibleResult: "生成 PDF，本轮仅在工作台查看，暂时不要通过邮箱发送。" }],
  }, {
    ...baseContext,
    profile: { ...baseContext.profile, email: { enabled: false, hasSmtpPassword: false } },
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, testData());
  assert(
    "Verifier does not require SMTP for explicitly local PDF delivery",
    !localPdfNoEmail.issues.some((issue) => ["MISSING_SMTP_CONFIG", "MISSING_RECIPIENT", "EMAIL_WITHOUT_CRAFT"].includes(issue.code)),
  );

  const markdownPromiseButPdfDeliverable = verifyMissionPlan({
    missionTitle: "Document summary mismatch",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    ceoReply: "I will summarize the uploaded document and deliver a Markdown file.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the Markdown summary." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the Markdown summary." },
    ],
    deliverables: [{ type: "pdf", ownerVisibleResult: "A generated PDF summary." }],
  }, baseContext, testData());
  assert(
    "Verifier rejects CEO promise Markdown but deliverable PDF mismatch",
    markdownPromiseButPdfDeliverable.issues.some((issue) => issue.code === "DOCUMENT_FORMAT_PROMISE_MISMATCH"),
  );

  const markdownPromiseAndDeliverableMatch = verifyMissionPlan({
    missionTitle: "Document summary Markdown",
    missionType: "file_generation",
    shouldCreateNewMission: true,
    ceoReply: "I will summarize the uploaded document and deliver a Markdown file.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the Markdown summary." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the Markdown summary." },
    ],
    deliverables: [{ type: "markdown", outputFormat: "markdown", ownerVisibleResult: "A Markdown summary." }],
  }, baseContext, testData());
  assert(
    "Verifier accepts matching Markdown promise and deliverable",
    !markdownPromiseAndDeliverableMatch.issues.some((issue) => issue.code === "DOCUMENT_FORMAT_PROMISE_MISMATCH"),
  );

  const fakeCompletedEmailClaim = verifyMissionPlan({
    missionTitle: "Fake completed email claim",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    ceoReply: "I have already sent the PDF to the customer.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
      { stageKey: "cs", worker: "CS Agent", goal: "Send email." },
    ],
    deliverables: [{ type: "pdf", channel: "email", recipient: "customer@example.com", ownerVisibleResult: "PDF delivery by email." }],
  }, baseContext, testData());
  assert(
    "Verifier rejects CEO planning reply that pretends email was already sent",
    fakeCompletedEmailClaim.issues.some((issue) => issue.code === "PRETENDS_EXECUTION_DONE"),
  );

  const futureEmailClaim = verifyMissionPlan({
    missionTitle: "Future email delivery",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    ceoReply: "I will generate the PDF, QA will verify it, and Craft will send it after execution.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
      { stageKey: "cs", worker: "CS Agent", goal: "Send email." },
    ],
    deliverables: [{ type: "pdf", channel: "email", recipient: "customer@example.com", ownerVisibleResult: "PDF email delivery after execution." }],
  }, baseContext, testData());
  assert(
    "Verifier allows future-tense email delivery promise",
    !futureEmailClaim.issues.some((issue) => issue.code === "PRETENDS_EXECUTION_DONE"),
  );

  const conditionalQaDeliveryClaim = verifyMissionPlan({
    missionTitle: "Conditional QA delivery",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    ceoReply: "待 QA 验收通过后将签发质检证书并交付报告。",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF and issue a certificate." },
    ],
    deliverables: [{ type: "pdf", channel: "workspace", ownerVisibleResult: "验收通过后交付 PDF。" }],
  }, baseContext, testData());
  assert(
    "Verifier allows delivery promises that are explicitly conditional on future QA acceptance",
    !conditionalQaDeliveryClaim.issues.some((issue) => issue.code === "PRETENDS_EXECUTION_DONE"),
  );

  const textOnlyEmailNoChannel = verifyMissionPlan({
    missionTitle: "文本提到邮箱但未声明发送",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
    ],
    deliverables: [{ type: "pdf", channel: "workspace", ownerVisibleResult: "先生成 PDF，后续可以通过邮箱发送给客户。" }],
  }, {
    ...baseContext,
    profile: { ...baseContext.profile, email: { enabled: false, hasSmtpPassword: false } },
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, testData());
  assert(
    "Verifier ignores free-text email wording without structured channel or recipient",
    !textOnlyEmailNoChannel.issues.some((issue) => ["MISSING_SMTP_CONFIG", "MISSING_RECIPIENT", "EMAIL_WITHOUT_CRAFT"].includes(issue.code)),
  );

  const emailChannelNoRecipient = verifyMissionPlan({
    missionTitle: "邮箱 channel 缺收件人",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
      { stageKey: "cs", worker: "CS Agent", goal: "Send email." },
    ],
    deliverables: [{ type: "pdf", channel: "email", ownerVisibleResult: "Send the PDF." }],
  }, {
    ...baseContext,
    founderCommand: "请通过邮件发送这份 PDF，收件人稍后补充。",
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, testData());
  assert("Verifier blocks structured email channel without recipient", emailChannelNoRecipient.issues.some((issue) => issue.code === "MISSING_RECIPIENT"));

  const emailPlaceholderRecipient = verifyMissionPlan({
    missionTitle: "邮件 channel 占位收件人",
    missionType: "document_delivery",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate PDF." },
      { stageKey: "cs", worker: "CS Agent", goal: "Send email." },
    ],
    deliverables: [{ type: "pdf", channel: "email", recipient: "刚刚那个邮箱", ownerVisibleResult: "Send the PDF." }],
  }, {
    ...baseContext,
    founderCommand: "请通过邮件把 PDF 发给刚刚那个邮箱。",
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, testData());
  assert("Verifier blocks placeholder email recipient without context", emailPlaceholderRecipient.issues.some((issue) => issue.code === "MISSING_RECIPIENT"));

  const notificationMissingRecipientData = testData();
  notificationMissingRecipientData.profile.integrations = {
    courier_notifications: { enabled: true, mode: "mock", apiKey: "mock-courier" },
  };
  const notificationPlaceholderRecipient = verifyMissionPlan({
    missionTitle: "通知占位接收人",
    missionType: "product_launch",
    shouldCreateNewMission: true,
    requiredCapabilities: ["courier_notifications"],
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Notify owner." },
    ],
    deliverables: [{ type: "notification", channel: "notification", recipient: "owner", ownerVisibleResult: "Notify the owner." }],
  }, {
    ...baseContext,
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, notificationMissingRecipientData);
  assert("Verifier blocks placeholder notification recipient without a default recipient", notificationPlaceholderRecipient.issues.some((issue) => issue.code === "MISSING_RECIPIENT"));

  const notificationResolvedRecipientData = testData();
  notificationResolvedRecipientData.profile.notifications = {
    enabled: true,
    provider: "generic",
    webhookUrl: "https://example.com/notify",
    defaultRecipient: "owner@example.com",
  };
  notificationResolvedRecipientData.profile.integrations = {
    courier_notifications: { enabled: true, mode: "mock", apiKey: "mock-courier" },
  };
  const notificationDefaultRecipient = verifyMissionPlan({
    missionTitle: "通知默认接收人",
    missionType: "product_launch",
    shouldCreateNewMission: true,
    requiredCapabilities: ["courier_notifications"],
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Notify owner." },
    ],
    deliverables: [{ type: "notification", channel: "notification", recipient: "owner", ownerVisibleResult: "Notify the owner." }],
  }, {
    ...baseContext,
    recipients: { explicit: [], inheritedFromCurrentMission: [], lastKnown: [] },
  }, notificationResolvedRecipientData);
  assert("Verifier resolves notification recipient only from explicit notification configuration", !notificationDefaultRecipient.issues.some((issue) => issue.code === "MISSING_RECIPIENT"));
}

function runCodeOnlyMissionPlanDoesNotInventDesignCheck() {
  const plan = {
    missionTitle: "Script behavior check",
    missionType: "file_processing",
    understanding: "Generate one simple script file.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the script." },
    ],
    deliverables: [{ type: "script", ownerVisibleResult: "One generated script." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Generate a script", plan), testData());
  assert("Code-only MissionPlan has one worker", mission.workers.length === 1);
  assert("Code-only MissionPlan creates Code artifact", Boolean(mission.codeArtifact));
  assert("Code-only MissionPlan uses generic MissionPlan handler", mission.codeArtifact.executorHandler === "generic_mission_plan");
  assert("Code-only MissionPlan does not synthesize Design artifact", !mission.designArtifact);
  assert(
    "Code-only MissionPlan code artifact is derived from MissionPlan, not legacy intake APIs",
    !JSON.stringify(mission.codeArtifact).includes("/api/intake")
      && /MissionPlan/.test(`${mission.codeArtifact.summary} ${mission.codeArtifact.architecture.join(" ")}`),
  );
}

function runGenericFileVerifierUsesDeliverableFamilyCheck() {
  const baseContext = {
    currentMission: null,
    profile: { email: { enabled: false }, deployment: { ready: false } },
  };
  const scriptWithoutQa = verifyMissionPlan({
    missionTitle: "Script verifier behavior check",
    missionType: "file_processing",
    understanding: "Generate one script file.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the script file." },
    ],
    deliverables: [{ type: "script", ownerVisibleResult: "One generated script." }],
  }, baseContext, testData());
  assert(
    "Generic script deliverable is treated as a concrete artifact requiring independent acceptance",
    scriptWithoutQa.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_ACCEPTANCE"),
  );
  assert(
    "Generic script deliverable is not tied to a fixed document carrier",
    !scriptWithoutQa.issues.some((issue) => issue.code === "DOCUMENT_WITHOUT_CODE"),
  );

  const csvWithoutCode = verifyMissionPlan({
    missionTitle: "CSV verifier behavior check",
    missionType: "file_processing",
    understanding: "Generate one CSV export file.",
    tasks: [
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the CSV file." },
    ],
    deliverables: [{ type: "csv", ownerVisibleResult: "One CSV export." }],
  }, baseContext, testData());
  assert(
    "Generic CSV deliverable requires a concrete artifact producer",
    csvWithoutCode.issues.some((issue) => issue.code === "DELIVERABLE_WITHOUT_PRODUCER"),
  );
  assert(
    "Generic CSV deliverable does not trigger PDF/document code blocker",
    !csvWithoutCode.issues.some((issue) => issue.code === "DOCUMENT_WITHOUT_CODE"),
  );
}

function runQaOnlyMissionPlanDoesNotInventCodeOrDesignCheck() {
  const plan = {
    missionTitle: "QA-only behavior check",
    missionType: "artifact_validation",
    understanding: "Validate an existing artifact referenced by CEO context.",
    tasks: [
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the existing artifact." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "QA validation summary." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Validate the existing artifact", plan), testData());
  assert("QA-only MissionPlan has one worker", mission.workers.length === 1);
  assert("QA-only MissionPlan creates QA artifact", Boolean(mission.qaArtifact));
  assert("QA-only MissionPlan does not synthesize Code artifact", !mission.codeArtifact);
  assert("QA-only MissionPlan does not synthesize Design artifact", !mission.designArtifact);
}

function runDeliveryRequirementsPreferMissionPlanCheck() {
  const localPlan = {
    missionTitle: "Local app review",
    missionType: "app_build",
    understanding: "Build a local review app.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the local app." },
    ],
    deliverables: [{ type: "web_app", channel: "local", ownerVisibleResult: "A local review app." }],
  };
  const localMission = createMissionShellFromPlan("Build an app and publish public url", localPlan);
  const localRequirements = inferDeliveryRequirements(localMission);
  assert("MissionPlan local delivery overrides legacy public keyword scan", localRequirements.mode === "local_review");
  assert("MissionPlan delivery requirements record their source", localRequirements.source === "mission_plan");

  const textOnlyPublicPlan = {
    ...localPlan,
    missionTitle: "Workspace app with public wording",
    deliverables: [{ type: "web_app", channel: "workspace", ownerVisibleResult: "A public share link may be discussed later, but this run is workspace review." }],
  };
  const textOnlyRequirements = inferDeliveryRequirements(createMissionShellFromPlan("Build an app and publish public url", textOnlyPublicPlan));
  assert(
    "MissionPlan delivery requirements ignore free-text public wording when channel is workspace",
    textOnlyRequirements.mode === "local_review",
  );

  const publicPlan = {
    ...localPlan,
    missionTitle: "Public app delivery",
    deliverables: [{ type: "web_app", channel: "public", ownerVisibleResult: "A public share link for the team." }],
  };
  const publicRequirements = inferDeliveryRequirements(createMissionShellFromPlan("Build an app", publicPlan));
  assert("MissionPlan public deliverable requests online collection", publicRequirements.mode === "online_collection");

  const wechatGroupPlan = {
    ...localPlan,
    missionTitle: "Wechat group app delivery",
    deliverables: [{ type: "web_app", channel: "wechat_group", ownerVisibleResult: "公司微信群内使用的链接。" }],
  };
  const wechatRequirements = inferDeliveryRequirements(createMissionShellFromPlan("Build an app", wechatGroupPlan));
  assert("MissionPlan channel aliases normalize to public online collection", wechatRequirements.mode === "online_collection");

  const noPlanRequirements = inferDeliveryRequirements({
    founderInput: "做一个投票小程序，发到公司群里在线收集结果并生成公网链接",
    goal: "Legacy prompt without CEO MissionPlan.",
  });
  assert("No-plan delivery requirements do not infer online collection from keywords", noPlanRequirements.mode === "local_review");
  assert("No-plan delivery requirements identify missing MissionPlan source", noPlanRequirements.source === "missing_mission_plan");
}

function runDuplicateWorkerTasksCollapseCheck() {
  const plan = {
    missionTitle: "Duplicate worker plan",
    missionType: "implementation",
    understanding: "CEO assigned two implementation sub-tasks to the same worker.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate PDF file.", expectedOutput: "PDF", acceptanceCriteria: ["PDF exists"] },
      { stageKey: "code", worker: "Code Agent", goal: "Generate manifest file.", expectedOutput: "Manifest", acceptanceCriteria: ["Manifest exists"] },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate both files.", expectedOutput: "QA result" },
    ],
    deliverables: [{ type: "file", ownerVisibleResult: "Two generated files." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Generate PDF and manifest", plan), testData());
  const codeWorkers = mission.workers.filter((worker) => worker.role === "Code Agent");
  assert("Duplicate MissionPlan tasks collapse to one Code Agent worker", codeWorkers.length === 1);
  assert("Collapsed Code Agent worker keeps both goals", /PDF/.test(codeWorkers[0].taskGoal) && /manifest/i.test(codeWorkers[0].taskGoal));
  assert("Mission still has only one worker card per employee role", mission.workers.length === 2);
}

function runMissionPlanWorkerOrderFollowsCeoPlanCheck() {
  const plan = {
    missionTitle: "Craft first behavior check",
    missionType: "ops_follow_up",
    understanding: "CEO wants Craft to collect/send the owner-facing result first, then QA validates it.",
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Collect owner-facing delivery state and send the result." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the completed delivery state." },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "Craft summary followed by QA validation." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("先让 Craft 跟进，再让 QA 验证", plan), testData());
  assert(
    "MissionPlan worker cards preserve CEO order",
    mission.workers.map((worker) => worker.role).join(" > ") === "CS Agent > QA Agent",
  );
  assert("MissionPlan executes Craft artifact", Boolean(mission.csArtifact));
  assert("MissionPlan executes QA artifact", Boolean(mission.qaArtifact));
  assert("MissionPlan does not invent Code artifact", !mission.codeArtifact);
  assert("MissionPlan does not invent Design artifact", !mission.designArtifact);
}

function runMissionPlanDuplicateWorkerOrderPreservesFirstOccurrenceCheck() {
  const plan = {
    missionTitle: "Mixed duplicate order plan",
    missionType: "ops_delivery",
    understanding: "CEO intentionally starts with Craft, then assigns two Code subtasks, then QA.",
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Prepare customer-facing delivery context." },
      { stageKey: "code", worker: "Code Agent", goal: "Generate the PDF file.", expectedOutput: "PDF", acceptanceCriteria: ["PDF exists"] },
      { stageKey: "code", worker: "Code Agent", goal: "Generate the manifest file.", expectedOutput: "Manifest", acceptanceCriteria: ["Manifest exists"] },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the generated files." },
    ],
    deliverables: [{ type: "file", ownerVisibleResult: "Generated file package." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("先准备交付上下文，再生成文件并验收", plan), testData());
  assert(
    "Duplicate worker collapse preserves first occurrence order",
    mission.workers.map((worker) => worker.role).join(" > ") === "CS Agent > Code Agent > QA Agent",
  );
  assert("Collapsed Code Agent still keeps both goals", /PDF/.test(mission.workers[1].taskGoal) && /manifest/i.test(mission.workers[1].taskGoal));
  assert("Generic file deliverable does not become PDF document artifact", !mission.codeArtifact?.document);
  assert("Generic file deliverable does not trigger email delivery artifact", !mission.csArtifact?.emailDelivery);
}

async function runMissionPlanIgnoresLegacyDispatchFieldsCheck() {
  const data = testData();
  const plan = {
    missionTitle: "Legacy dispatch isolation check",
    missionType: "file_processing",
    understanding: "Generate one script from the MissionPlan only.",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the script file." },
    ],
    deliverables: [{ type: "script", ownerVisibleResult: "One generated script." }],
  };
  const result = await createMissionFromPlannedCommand("Generate one script", data, {
    missionPlan: plan,
    dispatch: {
      missionTitle: "Legacy dispatch isolation check",
      domain: "legacy_app_build",
      missionPlan: plan,
      workOrders: [
        { stageKey: "design", worker: "Design Agent", goal: "Wrong legacy design task." },
        { stageKey: "code", worker: "Code Agent", goal: "Wrong legacy code task." },
        { stageKey: "qa", worker: "QA Agent", goal: "Wrong legacy QA task." },
        { stageKey: "cs", worker: "CS Agent", goal: "Wrong legacy CS task." },
      ],
      dispatchStages: ["design", "code", "qa", "cs"],
      toolAction: "document_delivery",
      taskType: "app_build",
    },
    verification: { status: "ready", issues: [], blocking: [], replan: [] },
  }, false);
  const mission = result.mission;
  assert(
    "MissionPlan creation ignores legacy dispatchStages when MissionPlan exists",
    mission.workers.map((worker) => worker.role).join(" > ") === "Code Agent",
  );
  assert("MissionPlan record does not store legacy dispatchStages", !Object.prototype.hasOwnProperty.call(mission.ceoDispatch || {}, "dispatchStages"));
  assert("MissionPlan record does not store legacy toolAction", !Object.prototype.hasOwnProperty.call(mission.ceoDispatch || {}, "toolAction"));
  assert("MissionPlan record does not store legacy taskType", !Object.prototype.hasOwnProperty.call(mission.ceoDispatch || {}, "taskType"));
}

async function runNewGoalInExistingConversationCreatesNewMissionCheck() {
  const data = testData();
  const currentMission = {
    id: "mission_existing_pdf",
    title: "Birthday PDF delivery",
    domain: "document_delivery",
    status: "auto_completed",
    founderInput: "Generate a birthday PDF and email it.",
    goal: "Generate and send a PDF.",
    workers: [
      { id: "w_code_pdf", agent: "Linus", role: "Code Agent", status: "done", taskGoal: "Generate PDF.", output: [] },
      { id: "w_qa_pdf", agent: "Turing", role: "QA Agent", status: "done", taskGoal: "Validate PDF.", output: [] },
      { id: "w_cs_pdf", agent: "Craft", role: "CS Agent", status: "done", taskGoal: "Send PDF.", output: [] },
    ],
    codeArtifact: { id: "code_pdf", document: { pdfFileName: "birthday.pdf", recipients: ["boss@example.com"] } },
    qaArtifact: { id: "qa_pdf", documentValidation: { passed: true } },
    csArtifact: { id: "cs_pdf", emailDelivery: { status: "completed", recipients: ["boss@example.com"] } },
    missionPlan: normalizeMissionPlan({
      mission_title: "Birthday PDF delivery",
      mission_type: "document_delivery",
      understanding: "Generate and send a birthday PDF.",
      should_create_new_mission: true,
      tasks: [
        { stage_key: "code", worker: "Code Agent", goal: "Generate PDF." },
        { stage_key: "qa", worker: "QA Agent", goal: "Validate PDF." },
        { stage_key: "cs", worker: "Craft", goal: "Send PDF." },
      ],
      deliverables: [{ type: "pdf", channel: "email", recipient: "boss@example.com", owner_visible_result: "Birthday PDF sent." }],
    }, "Generate a birthday PDF and email it.", {}),
    createdAt: "2026-06-12T00:00:00.000Z",
    updatedAt: "2026-06-12T00:00:00.000Z",
  };
  data.missions = [currentMission];
  const plan = normalizeMissionPlan({
    mission_title: "Prize wheel app",
    mission_type: "app_build",
    understanding: "Build a company prize wheel app with 50 red-packet prize items.",
    should_create_new_mission: true,
    relation_to_previous: "new_goal",
    tasks: [
      { stage_key: "design", worker: "Design Agent", goal: "Design the prize wheel screen, draw flow, and result states." },
      { stage_key: "code", worker: "Code Agent", goal: "Implement a runnable prize wheel web app with 50 prize items." },
      { stage_key: "qa", worker: "QA Agent", goal: "Validate draw behavior, prize range, and repeat edge cases." },
    ],
    deliverables: [{ type: "web_app", owner_visible_result: "Runnable prize wheel app." }],
  }, "I want a prize wheel app with 50 red-packet items.", { currentMission });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const result = await executePlannedCeoCommand(data, {
    prompt: "I want a prize wheel app with 50 red-packet items.",
    currentMission,
    currentIndex: 0,
    planned: {
      missionPlan: plan,
      verification: plan.verification,
      dispatch: {
        missionTitle: plan.missionTitle,
        domain: plan.missionType,
        intentSummary: plan.understanding,
        missionPlan: plan,
        workOrders: [],
        dispatchStages: ["code", "qa", "cs"],
        toolAction: "document_delivery",
        taskType: "document_delivery",
        contextResolution: {},
        requiredTools: [],
        reason: "Legacy fields are intentionally wrong and must be ignored.",
        provider: "test",
        error: "",
      },
    },
    autoRun: false,
  });
  assert("New goal in existing conversation creates a new mission", result.commandMode === "new_mission");
  assert("New goal prepends a second mission instead of overwriting current PDF mission", data.missions.length === 2 && data.missions[0].id !== currentMission.id && data.missions[1].id === currentMission.id);
  assert("New app mission workers come only from MissionPlan tasks", result.mission.workers.map((worker) => worker.role).join(" > ") === "Design Agent > Code Agent > QA Agent");
  assert("New app mission ignores legacy PDF dispatch fields", !Object.prototype.hasOwnProperty.call(result.mission.ceoDispatch || {}, "toolAction"));
  assert("New app mission does not inherit old PDF artifacts", !result.mission.codeArtifact?.document && !result.mission.csArtifact?.emailDelivery);
  assert("Existing PDF mission keeps its delivery artifacts", data.missions[1].codeArtifact?.document?.pdfFileName === "birthday.pdf" && data.missions[1].csArtifact?.emailDelivery?.status === "completed");
}

async function runOwnerReplyFollowUpIgnoresLegacyDispatchStagesCheck() {
  const data = testData();
  const currentMission = {
    id: "mission_existing_app",
    title: "Existing app mission",
    domain: "app_build",
    status: "auto_completed",
    founderInput: "Build the existing app.",
    goal: "Existing app already delivered.",
    inputs: ["original requirement"],
    outputs: ["existing app"],
    acceptanceCriteria: ["app exists"],
    workers: [
      { id: "w_design", agent: "Jobs", role: "Design Agent", status: "done", toolHint: "UI", taskGoal: "Old design", output: [] },
      { id: "w_code", agent: "Linus", role: "Code Agent", status: "done", toolHint: "Code", taskGoal: "Old code", output: [] },
    ],
    designArtifact: { id: "design_existing", title: "Existing design", generatedAt: "2026-06-12T00:00:00.000Z" },
    codeArtifact: { id: "code_existing", title: "Existing code", generatedAt: "2026-06-12T00:00:00.000Z" },
    createdAt: "2026-06-12T00:00:00.000Z",
    updatedAt: "2026-06-12T00:00:00.000Z",
  };
  data.missions = [currentMission];
  const plan = normalizeMissionPlan({
    missionTitle: "CEO direct answer follow-up",
    missionType: "owner_reply",
    understanding: "The founder asks a clarification question about the existing app and only needs a CEO answer.",
    shouldCreateNewMission: false,
    ceoReply: "这是 CEO 对刚才问题的直接回复，不需要重新派发 worker。",
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "CEO direct answer." }],
  }, "Explain the previous app without changing it", {
    founderCommand: "Explain the previous app without changing it",
    currentMission,
  });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const result = await applyMissionFollowUp(currentMission, "Explain the previous app without changing it", data, {
    missionPlan: plan,
    verification: plan.verification,
    dispatch: {
      missionTitle: plan.missionTitle,
      domain: plan.missionType,
      missionPlan: plan,
      workOrders: [
        { stageKey: "design", worker: "Design Agent", goal: "Wrong legacy design reset." },
        { stageKey: "code", worker: "Code Agent", goal: "Wrong legacy code reset." },
      ],
      dispatchStages: ["design", "code", "qa", "cs"],
      toolAction: "document_delivery",
      taskType: "app_build",
      contextResolution: {},
      requiredTools: [],
      reason: plan.understanding,
      provider: "test",
      error: "",
    },
  });
  assert("Owner-reply follow-up is answered, not left running", result.mission.status === "answered");
  assert("Owner-reply follow-up has no execution stages", result.executionStages.length === 0);
  assert("Owner-reply follow-up preserves existing design artifact", result.mission.designArtifact?.id === "design_existing");
  assert("Owner-reply follow-up preserves existing code artifact", result.mission.codeArtifact?.id === "code_existing");
  assert(
    "Owner-reply follow-up does not reset workers from legacy dispatchStages",
    result.mission.workers.every((worker) => worker.status === "done"),
  );
}

async function runOwnerClarificationReplacesStaleMissionBlockersCheck() {
  const data = testData();
  const currentMission = {
    id: "mission_clarification_state",
    title: "售后异常处理",
    domain: "customer_complaint",
    status: "waiting_input",
    founderInput: "处理订单投诉",
    missionPlan: {
      requiresUserInput: true,
      missingInformation: ["旧问题：请补充订单详情", "旧问题：请补充物流原因"],
      verification: { status: "blocked" },
    },
    codeArtifact: { id: "existing_artifact", title: "已完成的事实摘要" },
    createdAt: "2026-08-04T01:00:00.000Z",
    updatedAt: "2026-08-04T01:00:00.000Z",
  };
  data.missions = [currentMission];
  const ceoReply = `为确保处理方案完整，请确认以下关键点：
1. 客户要求退款并补偿 2000 元，我们是否需要按此诉求评估，还是你有其他赔付方案？
2. 关于未收货退款和补偿审批，是否需要我同步跟进审批流程，还是等你通知再启动？
3. 内部建议和客户回复草案是否需要考虑客户公开投诉的风险，并据此调整策略？`;
  const parsed = extractOwnerClarificationItems(ceoReply);
  assert("CEO clarification parser extracts every numbered decision", parsed.length === 3, JSON.stringify(parsed));
  const plan = normalizeMissionPlan({
    missionTitle: "售后处理关键确认",
    missionType: "owner_reply",
    shouldCreateNewMission: false,
    ceoReply,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: ceoReply }],
  }, "补充信息：8 月 6 日送达，退款需财务审批", { currentMission });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const result = await executePlannedCeoCommand(data, {
    prompt: "补充信息：8 月 6 日送达，退款需财务审批",
    currentMission,
    currentIndex: 0,
    planned: {
      missionPlan: plan,
      verification: plan.verification,
      dispatch: { missionPlan: plan, provider: "test", reason: "Need owner decisions before continuing." },
    },
  });
  assert("Clarification stays attached to the current mission", result.commandMode === "follow_up" && result.mission.id === currentMission.id);
  assert("Clarification pauses the current mission", result.mission.status === "waiting_input");
  assert("Latest clarification replaces stale blocker questions", result.mission.followUps[0].missionPlan.missingInformation.length === 3 && !result.mission.followUps[0].missionPlan.missingInformation.some((item) => /旧问题/.test(item)));
  assert("Clarification never dispatches workers", result.executionStages.length === 0);
  assert("Clarification preserves completed artifacts", result.mission.codeArtifact?.id === "existing_artifact");
  assert("Workspace mission record is updated atomically", data.missions[0].followUps[0].missionPlan.missingInformation.length === 3);
}

async function runOwnerClarificationResumesGenericWorkPackagesCheck() {
  const data = testData();
  const currentMission = {
    id: "mission_generic_clarification_resume",
    title: "售后异常闭环",
    domain: "customer_complaint",
    status: "waiting_input",
    founderInput: "处理订单售后异常并交付报告",
    goal: "完成事实核验、处理建议和独立验收。",
    missionPlan: {
      requiresUserInput: true,
      missingInformation: ["客户联系人"],
      tasks: [],
      verification: { status: "blocked" },
    },
    createdAt: "2026-08-04T01:00:00.000Z",
    updatedAt: "2026-08-04T01:00:00.000Z",
  };
  data.missions = [currentMission];
  const plan = normalizeMissionPlan({
    missionTitle: "售后异常闭环",
    missionType: "business_operation",
    understanding: "把补充事实并入原任务，然后生成状态摘要并独立验收。",
    shouldCreateNewMission: true,
    relationToPrevious: "new_goal",
    tasks: [
      {
        id: "update-record",
        worker: "Data Operations Specialist",
        roleId: "data_operations_specialist",
        departmentId: "engineering",
        executionProtocol: "universal-agent.v1",
        goal: "更新当前 Mission 的订单记录并生成状态摘要。",
        outputContract: { type: "document", formats: ["markdown"], artifactRequired: true },
        acceptanceContract: { criteria: ["联系人仅用于内部存档。"], reviewerCapabilities: ["acceptance_testing"] },
      },
      {
        id: "verify-record",
        worker: "Release Verification Manager",
        roleId: "release_verification_manager",
        departmentId: "quality",
        executionProtocol: "universal-agent.v1",
        dependsOn: ["update-record"],
        goal: "独立核验更新后的状态摘要。",
        outputContract: { type: "qa_report", formats: ["markdown"], artifactRequired: true },
        acceptanceContract: { criteria: ["状态摘要与补充事实一致。"], reviewerCapabilities: ["acceptance_testing"] },
      },
    ],
    deliverables: [{
      id: "updated-status",
      type: "document",
      outputFormat: "markdown",
      channel: "workspace",
      producerWorkPackageId: "update-record",
      ownerVisibleResult: "订单补充联系人信息后的状态摘要。",
    }],
  }, "联系人是李经理，电话 13800000000。", { currentMission });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const planned = {
    missionPlan: plan,
    verification: plan.verification,
    dispatch: {
      missionTitle: plan.missionTitle,
      domain: plan.missionType,
      intentSummary: plan.understanding,
      missionPlan: plan,
      contextResolution: {},
      requiredTools: [],
      reason: "Resume the current Mission after owner clarification.",
      provider: "test",
    },
  };
  const bound = bindPlannedCommandToOwnerInputContext(planned, currentMission, {
    kind: "mission_clarification",
    missionId: currentMission.id,
    label: "补充信息",
    target: "客户联系人",
  });
  assert("Clarification context forces the planner back onto the original Mission", bound.missionPlan.shouldCreateNewMission === false && bound.missionPlan.contextUsed.currentMissionId === currentMission.id);
  assert("Stage-less universal work is recognized as executable", missionPlanHasExecutableWork(bound.missionPlan) === true);
  const result = await executePlannedCeoCommand(data, {
    prompt: "联系人是李经理，电话 13800000000。",
    currentMission,
    currentIndex: 0,
    planned: bound,
    autoRun: false,
  });
  assert("Clarification resumes the original Mission instead of creating a data-update Mission", result.commandMode === "follow_up" && result.mission.id === currentMission.id && data.missions.length === 1);
  assert("Generic work packages are queued even without legacy stages", result.executionReady === true && result.executionStages.length === 0 && result.mission.status === "queued");
}

async function runManualStageEndpointRespectsMissionPlanTasksCheck() {
  const data = testData();
  const plan = {
    missionTitle: "Code-only script delivery",
    missionType: "file_processing",
    understanding: "Generate a script without design work.",
    shouldCreateNewMission: true,
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the script." },
    ],
    deliverables: [{ type: "script", ownerVisibleResult: "One generated script." }],
  };
  const result = await createMissionFromPlannedCommand("Generate a script", data, {
    missionPlan: plan,
    dispatch: {
      missionTitle: plan.missionTitle,
      domain: plan.missionType,
      missionPlan: plan,
      workOrders: [{ stageKey: "code", worker: "Code Agent", goal: "Generate the script." }],
      dispatchStages: ["design", "code", "qa", "cs"],
      contextResolution: {},
      requiredTools: [],
      reason: plan.understanding,
      provider: "test",
      error: "",
    },
    verification: { status: "ready", issues: [], blocking: [], replan: [] },
  }, false);
  const index = data.missions.findIndex((mission) => mission.id === result.mission.id);
  let error = null;
  try {
    await executeMissionStage(data, index, "design");
  } catch (stageError) {
    error = stageError;
  }
  assert("Manual stage endpoint rejects workers not in MissionPlan tasks", error?.code === "STAGE_NOT_IN_MISSION_PLAN");
  assert("Rejected manual stage does not create design artifact", !data.missions[index].designArtifact);
  assert(
    "Only MissionPlan task stage is queued",
    data.agentRuns.filter((run) => run.missionId === result.mission.id).map((run) => run.stageKey).join(",") === "code",
  );
}

function runExplicitMissionConversationBindingCheck() {
  const currentMission = { id: "mission_conversation_1", title: "订单投诉处理", status: "waiting_input" };
  const plan = {
    missionTitle: "被模型误判的新任务",
    missionType: "customer_service_resolution",
    understanding: "补充当前订单信息。",
    shouldCreateNewMission: true,
    relationToPrevious: "new",
    tasks: [],
    deliverables: [],
    verification: { status: "ready", issues: [], blocking: [], replan: [] },
  };
  const planned = {
    missionPlan: plan,
    verification: plan.verification,
    dispatch: { missionTitle: plan.missionTitle, missionPlan: plan },
  };
  const continued = bindPlannedCommandToConversation(planned, currentMission, "continue_current", null);
  assert(
    "Explicit current conversation overrides planner new-Mission guess",
    continued.missionPlan.shouldCreateNewMission === false
      && continued.missionPlan.relationToPrevious === "follow_up"
      && continued.missionPlan.contextUsed.currentMissionId === currentMission.id,
  );
  const newSession = bindPlannedCommandToConversation({
    ...planned,
    missionPlan: { ...plan, shouldCreateNewMission: false, relationToPrevious: "follow_up" },
  }, null, "new_session", null);
  assert(
    "Explicit new conversation overrides planner follow-up guess",
    newSession.missionPlan.shouldCreateNewMission === true
      && newSession.missionPlan.relationToPrevious === "new"
      && newSession.missionPlan.contextUsed.conversationMode === "new_session",
  );
}

async function runBlockedPlanPersistsConversationCheck() {
  const data = testData();
  const issue = {
    code: "MISSING_REQUIRED_INFORMATION",
    severity: "blocking",
    target: "order.logisticsStatus",
    message: "请补充订单当前物流状态。",
  };
  const verification = { status: "blocked", issues: [issue], blocking: [issue], replan: [] };
  const plan = {
    missionTitle: "订单投诉处理",
    missionType: "customer_service_resolution",
    understanding: "核验订单投诉并生成处理建议。",
    ceoReply: "请补充订单当前物流状态。",
    shouldCreateNewMission: true,
    relationToPrevious: "new",
    requiresUserInput: true,
    missingInformation: ["订单当前物流状态"],
    blockingConfig: [],
    tasks: [],
    deliverables: [],
    verification,
  };
  const result = await createMissionFromPlannedCommand("处理订单投诉", data, {
    missionPlan: plan,
    verification,
    dispatch: {
      missionTitle: plan.missionTitle,
      domain: plan.missionType,
      missionPlan: plan,
      contextResolution: {},
      requiredTools: [],
      reason: "Wait for owner facts.",
      provider: "test",
    },
  }, false);
  assert(
    "Blocked first turn is persisted as a resumable Mission conversation",
    result.blocked === true
      && result.mission?.id
      && result.mission.status === "waiting_input"
      && data.missions.some((mission) => mission.id === result.mission.id),
  );
  const followUp = persistBlockedMissionPlan(data, "物流仍在中转仓", {
    missionPlan: { ...plan, shouldCreateNewMission: false, relationToPrevious: "follow_up" },
    verification,
    dispatch: { missionTitle: plan.missionTitle, missionPlan: plan, contextResolution: {} },
  }, result.mission, 0);
  assert(
    "Blocked follow-up remains attached to the selected Mission",
    followUp.mission.id === result.mission.id
      && data.missions.length === 1
      && followUp.mission.followUps?.[0]?.prompt === "物流仍在中转仓",
  );
}

function runMissionPlanCsArtifactCheck() {
  const plan = {
    missionTitle: "CEO reply delivery",
    missionType: "owner_reply",
    understanding: "Reply to the founder with a concise decision and no file delivery.",
    tasks: [
      { stageKey: "cs", worker: "CS Agent", goal: "Record the owner-visible CEO reply and wait for feedback.", expectedOutput: "CS follow-up state" },
    ],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "A direct CEO answer." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("Tell the founder the decision", plan), testData());
  assert("CS-only MissionPlan has one worker", mission.workers.length === 1);
  assert("CS-only MissionPlan creates CS artifact", Boolean(mission.csArtifact));
  assert(
    "CS-only MissionPlan artifact reflects MissionPlan instead of support-ticket template",
    /MissionPlan/.test(`${mission.csArtifact.title} ${mission.csArtifact.summary}`)
      && (mission.csArtifact.feedbackSignals || []).some((signal) => signal.label === "CEO Plan"),
  );
}

function runMissionPlanDocumentUsesPlanContentCheck() {
  const plan = {
    missionTitle: "客户流失风险说明 PDF",
    missionType: "document_delivery",
    understanding: "Generate a PDF that explains the customer churn watch workflow.",
    ceoReply: "我会生成一份客户流失风险说明 PDF，并交给 QA 验收。",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the PDF from the CEO MissionPlan.", acceptanceCriteria: ["PDF title follows the MissionPlan deliverable"] },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the PDF and manifest." },
    ],
    deliverables: [
      {
        type: "pdf",
        title: "客户流失风险说明 PDF",
        ownerVisibleResult: "一份说明每日客户流失监控方法的 PDF。",
      },
    ],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan("写一个生日快乐歌完整歌词 PDF，但 CEO 已重规划为客户流失说明", plan), testData());
  try {
    const documentTitle = mission.codeArtifact?.document?.documentTitle || "";
    assert("MissionPlan PDF title comes from deliverable title", /客户流失风险说明/.test(documentTitle));
    assert("MissionPlan PDF title does not fall back to birthday keyword template", !/生日祝福/.test(documentTitle));
    assert("MissionPlan document artifact still gets QA validation", Boolean(mission.qaArtifact?.documentValidation));
  } finally {
    cleanupMissionOutput(mission);
  }
}

async function runMissionPlanMarkdownDeliverableMatchesCeoPromiseCheck() {
  const data = testData();
  data.profile.email = {
    enabled: true,
    smtpHost: "smtp.example.test",
    smtpPort: "465",
    username: "sender@example.test",
    smtpPassword: "mock-password",
  };
  const plan = {
    missionTitle: "Uploaded document summary Markdown",
    missionType: "document_summary",
    understanding: "Generate a Markdown summary for the founder.",
    ceoReply: "I will produce a Markdown deliverable and keep it previewable in the workbench.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Generate the Markdown document from the CEO MissionPlan.", acceptanceCriteria: ["Markdown file exists"] },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate the Markdown deliverable." },
      { stageKey: "cs", worker: "CS Agent", goal: "Prepare the Markdown delivery attachment." },
    ],
    deliverables: [
      {
        type: "markdown",
        title: "Founder summary.md",
        outputFormat: "markdown",
        channel: "email",
        recipient: "boss@example.com",
        ownerVisibleResult: "A Markdown summary file.",
      },
    ],
  };
  let mission = createMissionShellFromPlan("Summarize this into Markdown and email it.", plan);
  data.missions = [mission];
  mission = await executeMissionStage(data, 0, "code").then((result) => result.mission);
  try {
    assert("Markdown deliverable uses document artifact path", Boolean(mission.codeArtifact?.document));
    assert("Markdown deliverable creates markdown file", Boolean(mission.codeArtifact?.document?.markdownPath && fs.existsSync(mission.codeArtifact.document.markdownPath)));
    assert("Markdown deliverable records markdown as primary format", mission.codeArtifact.document.primaryFormat === "markdown");
    assert("Markdown deliverable still creates optional PDF preview", Boolean(mission.codeArtifact?.document?.pdfPath && fs.existsSync(mission.codeArtifact.document.pdfPath)));

    const qaResult = await executeMissionStage(data, 0, "qa");
    mission = qaResult.mission;
    assert("QA validates expected Markdown format", mission.qaArtifact?.documentValidation?.expectsMarkdown === true);
    assert("QA passes Markdown deliverable", mission.qaArtifact?.documentValidation?.passed === true);

    const csResult = await executeMissionStage(data, 0, "cs");
    mission = csResult.mission;
    assert("CS keeps Markdown as delivery attachment", /\.md$/i.test(mission.csArtifact?.emailDelivery?.attachment || ""));
    assert("CS records Markdown attachment format", mission.csArtifact?.emailDelivery?.attachmentFormat === "markdown");
    assert("CS resolves MissionPlan recipient for Markdown email delivery", (mission.csArtifact?.emailDelivery?.recipients || []).includes("boss@example.com"));
    assert("CS does not block Markdown email delivery on missing recipient when MissionPlan has one", !(mission.csArtifact?.emailDelivery?.missing || []).includes("recipient email"));
    assert("CS owner summary says Markdown for Markdown deliverables", /Markdown/.test(mission.csArtifact?.summary || ""));
    assert("CS owner summary does not call Markdown deliverables PDF", !/PDF 附件/.test(mission.csArtifact?.summary || ""));
  } finally {
    cleanupMissionOutput(mission);
  }
}

async function runUploadedPdfSummaryMarkdownUsesParsedContentCheck() {
  const data = testData();
  const pdfPath = path.resolve(__dirname, "..", "..", "resume-danzeng-luobu.pdf");
  assert("PDF summary fixture exists", fs.existsSync(pdfPath), pdfPath);
  const attachment = storeAttachmentBuffer(data, {
    buffer: fs.readFileSync(pdfPath),
    name: "resume-danzeng-luobu.pdf",
    type: "application/pdf",
    origin: "upload",
    source: "regression",
  });
  const plan = {
    missionTitle: "Uploaded PDF summary Markdown",
    missionType: "document_summary",
    understanding: "Read the uploaded PDF and produce a Markdown summary with citations.",
    ceoReply: "I will read the uploaded PDF and deliver a Markdown summary previewable in the workbench.",
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "Use DocReader to parse the uploaded PDF and generate Markdown.", acceptanceCriteria: ["Markdown uses parsed PDF content", "No placeholder text"] },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate extraction, citations, and placeholder-free Markdown." },
    ],
    deliverables: [
      {
        type: "markdown",
        title: "resume-summary.md",
        outputFormat: "markdown",
        channel: "workspace",
        recipient: "",
        ownerVisibleResult: "A Markdown summary of the uploaded PDF with traceable citations.",
      },
    ],
  };
  let mission = createMissionShellFromPlan("总结这个上传的简历 PDF，输出 Markdown。", plan);
  mission.attachments = [attachment];
  data.missions = [mission];
  mission = await executeMissionStage(data, 0, "code").then((result) => result.mission);
  try {
    const document = mission.codeArtifact?.document || {};
    assert("Uploaded PDF summary uses Document Intelligence artifact", document.documentKind === "document_intelligence");
    assert("Uploaded PDF summary records Markdown as primary format", document.primaryFormat === "markdown");
    assert("Uploaded PDF summary creates Markdown file", Boolean(document.markdownPath && fs.existsSync(document.markdownPath)));
    const markdown = fs.readFileSync(document.markdownPath, "utf8");
    assert(
      "Uploaded PDF summary Markdown contains parsed PDF content",
      /Tenzin Luobu|旦增罗布|天津大学|Forward-Deployed|AI application/i.test(markdown),
      markdown.slice(0, 600),
    );
    assert(
      "Uploaded PDF summary Markdown does not contain placeholder text",
      !/在此插入|\[[^\]]*总结[^\]]*正文[^\]]*\]|placeholder|todo|待填写|填充主要章节/i.test(markdown),
      markdown.slice(0, 600),
    );
    assert(
      "Uploaded PDF summary Markdown is not just CEO plan prose",
      !/CEO 理解|CEO 回复|员工任务|老板可见结果|交付渠道/.test(markdown),
      markdown.slice(0, 600),
    );
    const qaResult = await executeMissionStage(data, 0, "qa");
    mission = qaResult.mission;
    assert("QA passes uploaded PDF Markdown summary", mission.qaArtifact?.documentValidation?.passed === true);
    assert("QA confirms parsed source text", mission.qaArtifact?.documentValidation?.sourceParsed === true);
    assert("QA confirms traceable citations", mission.qaArtifact?.documentValidation?.citationsOk === true);
    assert("QA confirms no placeholder text", mission.qaArtifact?.documentValidation?.noPlaceholder === true);
  } finally {
    cleanupMissionOutput(mission);
  }
}

async function runResearchDeliverableContentQaCheck() {
  const makePlan = () => ({
    missionTitle: "GitHub 今日前十收藏 Skill 清单",
    missionType: "research_document",
    understanding: "检索 GitHub 并交付包含真实项目名称、Stars 和链接的前十清单。",
    ceoReply: "我会检索真实项目并生成 Markdown 和 PDF。",
    requiredCapabilities: ["web_research"],
    tasks: [
      { stageKey: "code", worker: "Code Agent", goal: "把真实研究结果写入 Markdown 和 PDF。" },
      { stageKey: "qa", worker: "QA Agent", goal: "核对十条项目、Stars 和链接。" },
    ],
    deliverables: [{
      type: "markdown",
      title: "GitHub 今日前十收藏 Skill 清单.md",
      outputFormat: "markdown",
      outputLimit: 10,
      ownerVisibleResult: "包含十个真实 GitHub 项目的清单。",
      requiredCapabilities: ["web_research"],
      researchSpec: {
        query: "agent skill",
        sourceType: "repository",
        requiredFields: ["title", "url", "stars", "language", "updated_at"],
        sortBy: "stars",
        sortOrder: "desc",
        timeRange: "today",
        updatedAfter: "",
        limit: 10,
      },
    }],
  });
  const makeSource = (index) => ({
    rank: index,
    title: `owner/agent-skill-${index}`,
    stars: 10000 - index,
    snippet: `Agent Skill ${index} | Stars: ${10000 - index}`,
    url: `https://github.com/owner/agent-skill-${index}`,
    language: "TypeScript",
    updatedAt: "2026-07-11T00:00:00.000Z",
  });

  const passingData = testData();
  let passingMission = createMissionShellFromPlan("研究 GitHub 今日收藏量前十的 Agent Skill 项目。", makePlan());
  passingMission.researchArtifact = {
    type: "web_research",
    provider: "github_public_api",
    query: "skill in:name,description,readme",
    rankingMethod: "GitHub repository search sorted by stars",
    requirement: makePlan().deliverables[0].researchSpec,
    sources: Array.from({ length: 10 }, (_, index) => makeSource(index + 1)),
  };
  passingData.missions = [passingMission];
  passingMission = await executeMissionStage(passingData, 0, "code").then((result) => result.mission);
  try {
    const markdown = fs.readFileSync(passingMission.codeArtifact.document.markdownPath, "utf8");
    assert("Research Markdown contains actual result titles", markdown.includes("owner/agent-skill-1"));
    assert("Research Markdown contains Stars", markdown.includes("Stars：9,999"));
    assert("Research Markdown contains traceable URLs", markdown.includes("https://github.com/owner/agent-skill-10"));
    passingMission = await executeMissionStage(passingData, 0, "qa").then((result) => result.mission);
    assert("QA passes complete ten-item research deliverable", passingMission.qaArtifact.documentValidation.passed === true);
    assert("QA records ten research sources", passingMission.qaArtifact.documentValidation.researchSourceCount === 10);
  } finally {
    cleanupMissionOutput(passingMission);
  }

  const failingData = testData();
  let failingMission = createMissionShellFromPlan("研究 GitHub 今日收藏量前十的 Agent Skill 项目。", makePlan());
  failingMission.researchArtifact = {
    type: "web_research",
    provider: "github_public_api",
    requirement: makePlan().deliverables[0].researchSpec,
    sources: [makeSource(1), makeSource(2)],
  };
  failingData.missions = [failingMission];
  failingMission = await executeMissionStage(failingData, 0, "code").then((result) => result.mission);
  try {
    const qaResult = await executeMissionStage(failingData, 0, "qa");
    failingMission = qaResult.mission;
    assert("QA rejects an incomplete top-ten shell", failingMission.qaArtifact.documentValidation.passed === false);
    assert("Rejected research mission enters bounded rework", failingMission.status === "rework_required");
    assert("Rejected research mission records concrete rework failures", failingMission.rework?.failed?.length > 0);
    assert("Rejected QA run is failed", qaResult.agentRun?.status === "failed");
  } finally {
    cleanupMissionOutput(failingMission);
  }
}

function runOwnerReplyMissionPlanDoesNotFallBackToLegacyWorkersCheck() {
  const plan = {
    missionTitle: "CEO-only answer",
    missionType: "owner_reply",
    understanding: "The founder is only asking for an explanation, not for a delivered artifact.",
    shouldCreateNewMission: true,
    tasks: [],
    deliverables: [{ type: "owner_reply", ownerVisibleResult: "A direct CEO explanation." }],
  };
  const mission = runMissionPipeline(createMissionShellFromPlan(
    "解释一下每天8点监控抖音后台的小程序 PDF 应该怎么做，但不要执行",
    plan,
  ), testData());
  assert("CEO-only MissionPlan creates no workers", mission.workers.length === 0);
  assert("CEO-only MissionPlan does not create design artifact from keywords", !mission.designArtifact);
  assert("CEO-only MissionPlan does not create code artifact from keywords", !mission.codeArtifact);
  assert("CEO-only MissionPlan does not create QA artifact from keywords", !mission.qaArtifact);
  assert("CEO-only MissionPlan does not create CS artifact from keywords", !mission.csArtifact);
}

function runLegacyKeywordsWithoutMissionPlanDoNotRouteCheck() {
  const legacyRequests = [
    {
      id: "legacy_keyword_checkin",
      title: "员工签到小程序",
      founderInput: "做一个员工签到小程序，员工签到，管理员看统计，异常补签要审批。",
      goal: "老板自然语言里提到了签到，但没有 CEO MissionPlan。",
    },
    {
      id: "legacy_keyword_watch",
      title: "每天8点监控抖音后台",
      founderInput: "每天早上8点监控抖音后台商户数据，最多给我5条异常清单。",
      goal: "老板自然语言里提到了监控，但没有 CEO MissionPlan。",
    },
  ];
  for (const request of legacyRequests) {
    let error = null;
    try {
      runMissionPipeline({
        ...request,
        domain: "中小企业业务流程",
        inputs: ["客户原始需求"],
        outputs: ["结构化客户需求"],
        acceptanceCriteria: ["必须先由 CEO 生成 MissionPlan"],
      }, testData());
    } catch (caught) {
      error = caught;
    }
    assert(`${request.id} cannot execute without MissionPlan`, error?.code === "MISSION_PLAN_REQUIRED");
  }
}

function runDirectReplyContractAndLocalizationMatrixCheck() {
  const directReplyCases = [
    ["你好", "greeting"],
    ["在吗", "conversation"],
    ["今天系统状态怎么样", "status_question"],
    ["你是什么模型", "identity_question"],
    ["解释一下知识库是什么", "explanation"],
    ["我应该先做哪个功能", "advice"],
    ["这句话是什么意思", "clarification"],
    ["现在有哪些能力可用", "capability_question"],
  ];

  for (const [prompt, missionType] of directReplyCases) {
    const plan = normalizeMissionPlan({
      missionTitle: `${prompt}的直接答复`,
      missionType,
      shouldCreateNewMission: true,
      ceoReply: `这是对“${prompt}”的直接答复。`,
      requiredCapabilities: ["courier_notifications"],
      requiredTools: ["courier_notifications"],
      blockingConfig: ["COURIER_AUTH_TOKEN"],
      tasks: [{
        id: "invented-reply-worker",
        worker: "Chief of Staff",
        roleId: "chief_of_staff",
        departmentId: "executive_office",
        requiredCapabilities: ["courier_notifications"],
        goal: "误挂载的问候执行任务",
        expectedOutput: "问候回复",
      }],
      deliverables: [
        { type: "owner_reply", channel: "workspace", ownerVisibleResult: `回答：${prompt}` },
        { type: "notification", channel: "notification", ownerVisibleResult: "误挂载的通知交付" },
      ],
    }, prompt, { founderCommand: prompt });
    const verification = verifyMissionPlan(plan, { founderCommand: prompt }, testData());
    assert(`${prompt}: direct reply is canonicalized`, plan.missionType === "owner_reply" && plan.shouldCreateNewMission === false);
    assert(`${prompt}: execution dependencies are removed`, !plan.requiredCapabilities.length && !plan.requiredTools.length && !plan.blockingConfig.length);
    assert(`${prompt}: only owner reply remains`, plan.deliverables.length === 1 && plan.deliverables[0].type === "owner_reply");
    assert(`${prompt}: invented work graph is removed`, !plan.workPackageGraph.nodes.length && !plan.workPackageGraph.edges.length);
    assert(`${prompt}: invented staffing is removed`, !plan.staffing.assignments.length && !plan.staffing.activeAgentIds.length);
    assert(`${prompt}: verifier is ready`, verification.status === "ready", JSON.stringify(verification.issues));
  }

  const notificationPlan = normalizeMissionPlan({
    missionTitle: "发送每日经营日报",
    missionType: "notification_delivery",
    shouldCreateNewMission: true,
    requiredCapabilities: ["courier_notifications"],
    requiredTools: ["courier_notifications"],
    tasks: [{
      worker: "Operations Specialist",
      roleId: "operations_specialist",
      departmentId: "operations",
      requiredCapabilities: ["courier_notifications"],
      goal: "把日报发送给负责人",
      expectedOutput: "发送结果",
    }],
    deliverables: [{ type: "notification", channel: "notification", recipient: "负责人", ownerVisibleResult: "日报通知" }],
  }, "每天下午把日报推送给负责人", { founderCommand: "每天下午把日报推送给负责人" });
  const notificationVerification = verifyMissionPlan(notificationPlan, { founderCommand: "每天下午把日报推送给负责人" }, testData());
  assert("Real notification task remains executable work", notificationPlan.tasks.length === 1 && notificationPlan.requiredCapabilities.includes("courier_notifications"));
  assert("Real notification task is blocked without credentials", notificationVerification.status === "blocked");
  const blocker = missionPlanExecutionBlocker({ missionPlan: notificationPlan, verification: notificationVerification });
  assert("Blocked notification explanation is Chinese", /任务尚未开始|执行前检查/.test(blocker?.message || "") && !/This mission|Plan Verifier/i.test(blocker?.message || ""), blocker?.message);
}

async function main() {
  runExplicitMissionConversationBindingCheck();
  runDynamicWorkPackageResultSchemaCheck();
  runDeterministicVerifierAuthorityCheck();
  runDeterministicContractReconciliationCheck();
  runStructuredOwnerReplyIntegrityCheck();
  runDocumentPlanCheck();
  runDocumentDesignPlanCheck();
  runAppPlanCheck();
  runNewAppVerifierCheck();
  runAppWithoutCraftVerifierCheck();
  runWatchVerifierCheck();
  runWatchSourceMustBeStructuredCheck();
  runWatchMissionTypeRequiresWatchDeliverableCheck();
  runWatchMissionPlanDoesNotGenerateAppCheck();
  runPermissionVerifierCheck();
  runPlannerWorkPackageBudgetNormalizationCheck();
  runUnjustifiedNotificationCapabilityCheck();
  runLocalVotingPlanPrunesOptionalExternalCapabilityCheck();
  runFreshResearchEvidenceCheck();
  runVideoCraftHandoffBoundaryCheck();
  runOptionalImageCapabilityBoundaryCheck();
  runUploadedAttachmentLimitCheck();
  await runDuplicateCompletedVideoCommandReusesArtifactCheck();
  runSnakeCaseMissionPlanNormalizationCheck();
  runExecutablePlanWithoutContextBecomesNewMissionCheck();
  runMissionPlanDeliverableTypeNormalizationCheck();
  runMissionPlanBlockingConfigNormalizationCheck();
  await runWatchMissionExecutorQueuesWorkersCheck();
  runContextMemoryRecipientCheck();
  runPreviousReferenceMustFollowUpCheck();
  runBlockedCeoResultEnvelopeCheck();
  runExecutorRefusesUnreadyMissionPlanCheck();
  runInternalReplanNeverPersistsAsOwnerBlockerCheck();
  runContextMemoryOperationalProfileCheck();
  runContextMemoryKeepsCurrentMissionPlanCheck();
  runNewGoalMarkedAsFollowUpVerifierCheck();
  runFollowUpDeliverableConflictVerifierCheck();
  runFollowUpWithoutContextVerifierCheck();
  runVerifierSelfConsistencyRulesCheck();
  runCodeOnlyMissionPlanDoesNotInventDesignCheck();
  runGenericFileVerifierUsesDeliverableFamilyCheck();
  runQaOnlyMissionPlanDoesNotInventCodeOrDesignCheck();
  runDeliveryRequirementsPreferMissionPlanCheck();
  runDuplicateWorkerTasksCollapseCheck();
  runMissionPlanWorkerOrderFollowsCeoPlanCheck();
  runMissionPlanDuplicateWorkerOrderPreservesFirstOccurrenceCheck();
  await runMissionPlanIgnoresLegacyDispatchFieldsCheck();
  await runNewGoalInExistingConversationCreatesNewMissionCheck();
  await runOwnerReplyFollowUpIgnoresLegacyDispatchStagesCheck();
  await runOwnerClarificationReplacesStaleMissionBlockersCheck();
  await runOwnerClarificationResumesGenericWorkPackagesCheck();
  await runManualStageEndpointRespectsMissionPlanTasksCheck();
  await runBlockedPlanPersistsConversationCheck();
  runMissionPlanCsArtifactCheck();
  runMissionPlanDocumentUsesPlanContentCheck();
  await runMissionPlanMarkdownDeliverableMatchesCeoPromiseCheck();
  await runUploadedPdfSummaryMarkdownUsesParsedContentCheck();
  await runResearchDeliverableContentQaCheck();
  runOwnerReplyMissionPlanDoesNotFallBackToLegacyWorkersCheck();
  runDirectReplyContractAndLocalizationMatrixCheck();
  runLegacyKeywordsWithoutMissionPlanDoNotRouteCheck();
  console.log("MissionPlan behavior check passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
