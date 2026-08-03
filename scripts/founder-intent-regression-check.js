const {
  buildFreshExternalAnswerPlan,
  buildFounderIntentDirectReplyPlan,
  missionPlanBlockedOwnerReply,
  missionPlanExecutionBlocker,
  missionPlanHasRecurringContract,
  normalizeFounderIntent,
  normalizeMissionPlan,
  skillIdsFromMissionPlan,
  verifyMissionPlan,
} = require("../server");

function assert(name, condition, detail = "") {
  if (!condition) throw new Error(`${name}${detail ? `: ${detail}` : ""}`);
}

function testData() {
  return {
    profile: {
      ownerName: "测试用户",
      contactEmail: "owner@example.com",
      email: { enabled: false },
      notifications: { enabled: false },
      deployment: { ready: false },
      integrations: {},
    },
    missions: [],
    tickets: [],
    workflowRuns: [],
    evaluations: [],
    knowledgeDocuments: [],
    dataSources: [],
    attachments: [],
    documentSources: [],
    toolRuns: [],
    agentRuns: [],
  };
}

function hasChinese(value = "") {
  return /[\u3400-\u9fff]/u.test(String(value || ""));
}

function hasInternalDiagnostic(value = "") {
  return /This mission|Plan Verifier|\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+){1,}\b|provider diagnostics?/i.test(String(value || ""));
}

function directPlan(intent) {
  return buildFounderIntentDirectReplyPlan(intent.requestedOutcome, intent, {
    founderCommand: intent.requestedOutcome,
  });
}

function runNormalizationChecks() {
  const greeting = normalizeFounderIntent({
    outcomeMode: "answer",
    executionMode: "recurring",
    dataScope: "none",
    requestedDataSources: [],
    recurrenceExplicit: false,
    ownerReply: "你好，我在。",
  }, "你好");
  assert("Chinese input sets Chinese language", greeting.userLanguage === "zh-CN");
  assert("Answer cannot retain execution mode", greeting.executionMode === "none");
  assert("Answer cannot retain external action", greeting.requiresExternalAction === false);
  assert("Stable answer keeps no data scope", greeting.dataScope === "none");
  assert("Stable answer keeps no data sources", greeting.requestedDataSources.length === 0);
  assert("Stable answer does not require fresh external data", greeting.requiresFreshExternalData === false);

  const currentPublicFact = normalizeFounderIntent({
    outcomeMode: "answer",
    executionMode: "none",
    dataScope: "external",
    requestedDataSources: ["configured"],
    requiresFreshExternalData: true,
    requiresExternalAction: false,
    ownerReply: "我需要查询外部数据。",
  }, "日喀则桑珠孜区现在天气怎么样？");
  assert("Fresh public fact is promoted to execution", currentPublicFact.outcomeMode === "execute");
  assert("Fresh public fact is a one-time lookup", currentPublicFact.executionMode === "one_time");
  assert("Fresh public fact preserves external scope", currentPublicFact.dataScope === "external");
  assert("Fresh public fact uses configured generic source", currentPublicFact.requestedDataSources.includes("configured"));
  assert("Fresh public fact is read-only", currentPublicFact.requiresExternalAction === false);

  const oneTime = normalizeFounderIntent({
    outcomeMode: "execute",
    executionMode: "recurring",
    recurrenceExplicit: false,
  }, "生成今天的运营日报");
  assert("Unstated recurrence becomes one-time", oneTime.executionMode === "one_time");

  const recurring = normalizeFounderIntent({
    outcomeMode: "execute",
    executionMode: "recurring",
    dataScope: "workspace",
    requestedDataSources: ["missions"],
    recurrenceExplicit: true,
  }, "每天十八点生成运营日报");
  assert("Explicit recurrence is preserved", recurring.executionMode === "recurring");
  assert("Recurring workspace scope is preserved", recurring.dataScope === "workspace");
  assert("Recurring workspace source is preserved", recurring.requestedDataSources[0] === "missions");
}

function runFreshExternalAnswerChecks() {
  const data = testData();
  const prompts = [
    "日喀则桑珠孜区现在天气怎么样？",
    "美元兑人民币现在汇率是多少？",
    "查一下今天北京到上海高铁是否正常运行。",
  ];
  for (const prompt of prompts) {
    const intent = normalizeFounderIntent({
      outcomeMode: "execute",
      executionMode: "one_time",
      userLanguage: "zh-CN",
      requestedOutcome: prompt,
      dataScope: "external",
      requestedDataSources: ["configured"],
      recurrenceExplicit: false,
      requiresExternalAction: false,
      requiresFreshExternalData: true,
      ownerReply: "我来查询最新公开信息。",
      confidence: 0.99,
    }, prompt);
    const plan = buildFreshExternalAnswerPlan(prompt, intent, {
      founderCommand: prompt,
      founderIntent: intent,
    }, data);
    assert("Fresh lookup uses the generic public lookup contract", plan.missionType === "public_lookup", plan.missionType);
    assert("Fresh lookup does not assemble an unnecessary Agent team", plan.tasks.length === 0, String(plan.tasks.length));
    assert("Fresh lookup requires web_research", skillIdsFromMissionPlan(plan).includes("web_research"), JSON.stringify(skillIdsFromMissionPlan(plan)));
    assert("Fresh lookup declares a research query", plan.deliverables[0]?.researchSpec?.query === prompt, JSON.stringify(plan.deliverables[0]));
    assert("Fresh lookup requires traceable URLs", plan.deliverables[0]?.researchSpec?.requiredFields?.includes("url"), JSON.stringify(plan.deliverables[0]));

    const missingResearch = {
      ...plan,
      requiredCapabilities: [],
      requiredTools: [],
      deliverables: plan.deliverables.map((deliverable) => ({
        ...deliverable,
        sourceType: "",
        researchSpec: null,
      })),
    };
    const verification = verifyMissionPlan(missingResearch, {
      founderCommand: prompt,
      founderIntent: intent,
    }, data);
    assert(
      "Fresh lookup cannot fall back to model memory",
      verification.issues.some((issue) => issue.code === "FRESH_EXTERNAL_EVIDENCE_REQUIRED"),
      JSON.stringify(verification.issues),
    );
  }
}

function runDirectReplyChecks() {
  for (const [name, outcomeMode, prompt, reply] of [
    ["greeting", "answer", "你好", "你好，我在。"],
    ["explanation", "answer", "知识库是什么", "知识库用于沉淀可复用的信息。"],
    ["clarify", "clarify", "把那个处理一下", "你指的是哪个对象，需要我完成什么结果？"],
  ]) {
    const plan = directPlan(normalizeFounderIntent({
      outcomeMode,
      executionMode: "none",
      requestedOutcome: prompt,
      ownerReply: reply,
      confidence: 0.95,
    }, prompt));
    assert(`${name} is owner reply`, plan.missionType === "owner_reply");
    assert(`${name} does not create mission`, plan.shouldCreateNewMission === false);
    assert(`${name} has no tasks`, plan.tasks.length === 0);
    assert(`${name} has no tools`, plan.requiredTools.length === 0);
    assert(`${name} has no capabilities`, plan.requiredCapabilities.length === 0);
    assert(`${name} has no blockers`, plan.blockingConfig.length === 0);
    assert(`${name} passes verification`, plan.verification.status === "passed");
    assert(`${name} is executable after passing verification`, missionPlanExecutionBlocker({ missionPlan: plan, verification: plan.verification }) === null);
    assert(`${name} reply is Chinese`, hasChinese(plan.ceoReply), plan.ceoReply);
    assert(`${name} hides internal diagnostics`, !hasInternalDiagnostic(plan.ceoReply), plan.ceoReply);
  }
}

function runSemanticVerifierChecks() {
  const data = testData();
  const accidentalExecution = normalizeMissionPlan({
    missionTitle: "错误的通知计划",
    missionType: "watch",
    understanding: "你好",
    relationToPrevious: "new",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    requiredCapabilities: ["courier_notifications"],
    requiredTools: ["courier"],
    requiredPermissions: ["external_send"],
    blockingConfig: ["COURIER_AUTH_TOKEN"],
    tasks: [{
      id: "notify",
      stageKey: "craft",
      worker: "Craft Agent",
      goal: "发送通知",
      expectedOutput: "通知结果",
      requiredCapabilities: ["courier_notifications"],
      requiredTools: ["courier"],
      requiredPermissions: ["external_send"],
      outputContract: { type: "notification_result", formats: ["json"], artifactRequired: false },
      acceptanceContract: { criteria: ["通知已发送"], reviewerCapabilities: ["acceptance_testing"] },
    }],
    deliverables: [{
      id: "notification",
      type: "notification_result",
      title: "通知",
      channel: "workspace",
      producerWorkPackageId: "notify",
    }],
    founderIntent: {
      outcomeMode: "answer",
      executionMode: "none",
      userLanguage: "zh-CN",
      requestedOutcome: "你好",
      ownerReply: "你好，我在。",
      recurrenceExplicit: false,
    },
  }, "你好", { founderCommand: "你好" });
  const greetingVerification = verifyMissionPlan(accidentalExecution, {
    founderCommand: "你好",
    founderIntent: accidentalExecution.founderIntent,
  }, data);
  assert(
    "Greeting execution is rejected semantically",
    greetingVerification.issues.some((issue) => issue.code === "FOUNDER_INTENT_REQUIRES_DIRECT_REPLY"),
    JSON.stringify(greetingVerification.issues),
  );

  const visibleMessage = missionPlanBlockedOwnerReply(accidentalExecution, {
    status: "blocked",
    blocking: [{
      code: "SKILL_CAPABILITY_NOT_READY",
      target: "courier_notifications",
      message: "Missing one_of:COURIER_AUTH_TOKEN.",
    }],
  });
  assert("Blocked notification is explained in Chinese", hasChinese(visibleMessage), visibleMessage);
  assert("Blocked notification hides English diagnostics", !hasInternalDiagnostic(visibleMessage), visibleMessage);

  const oneTimeWatch = normalizeMissionPlan({
    ...accidentalExecution,
    understanding: "生成今天的运营日报",
    founderIntent: {
      outcomeMode: "execute",
      executionMode: "one_time",
      userLanguage: "zh-CN",
      requestedOutcome: "生成今天的运营日报",
      recurrenceExplicit: false,
    },
  }, "生成今天的运营日报", { founderCommand: "生成今天的运营日报" });
  const oneTimeVerification = verifyMissionPlan(oneTimeWatch, {
    founderCommand: "生成今天的运营日报",
    founderIntent: oneTimeWatch.founderIntent,
  }, data);
  assert(
    "One-time work cannot become a watch mission",
    oneTimeVerification.issues.some((issue) => issue.code === "FOUNDER_INTENT_ONE_TIME_ONLY"),
    JSON.stringify(oneTimeVerification.issues),
  );

  const recurringWorkspace = normalizeMissionPlan({
    missionTitle: "Recurring workspace summary",
    missionType: "recurring_business_watch",
    understanding: "Generate a mission summary every day at 18:00.",
    relationToPrevious: "new",
    shouldCreateNewMission: true,
    isLongRunning: true,
    requiresUserInput: false,
    requiredCapabilities: ["data_processing"],
    requiredTools: [],
    requiredPermissions: [],
    blockingConfig: [],
    tasks: [{
      id: "summarize-missions",
      stageKey: "analysis",
      worker: "Operations Analyst",
      goal: "Summarize current workspace missions",
      expectedOutput: "Mission summary",
      requiredCapabilities: ["data_processing"],
      requiredTools: [],
      requiredPermissions: [],
      outputContract: { type: "scheduled_report", formats: ["markdown"], artifactRequired: true },
      acceptanceContract: { criteria: ["Uses current workspace missions"], reviewerCapabilities: ["acceptance_testing"] },
    }],
    deliverables: [{
      id: "daily-mission-summary",
      type: "watch_mission",
      title: "Daily mission summary",
      channel: "workspace",
      producerWorkPackageId: "summarize-missions",
      cadence: { type: "daily", hour: 18, minute: 0, timezone: "Asia/Shanghai" },
    }],
    founderIntent: {
      outcomeMode: "execute",
      executionMode: "recurring",
      userLanguage: "zh-CN",
      requestedOutcome: "\u6bcf\u5929\u5341\u516b\u70b9\u751f\u6210\u4efb\u52a1\u6458\u8981\u3002",
      dataScope: "workspace",
      requestedDataSources: ["missions"],
      recurrenceExplicit: true,
    },
  }, "\u6bcf\u5929\u5341\u516b\u70b9\u751f\u6210\u4efb\u52a1\u6458\u8981\u3002", {
    founderCommand: "\u6bcf\u5929\u5341\u516b\u70b9\u751f\u6210\u4efb\u52a1\u6458\u8981\u3002",
  });
  const workspaceWatch = recurringWorkspace.deliverables.find((item) => item.type === "watch_mission");
  assert("Workspace recurrence inherits mission source", workspaceWatch?.sourceType === "missions", JSON.stringify(workspaceWatch));
  const recurringWorkspaceVerification = verifyMissionPlan(recurringWorkspace, {
    founderCommand: "\u6bcf\u5929\u5341\u516b\u70b9\u751f\u6210\u4efb\u52a1\u6458\u8981\u3002",
    founderIntent: recurringWorkspace.founderIntent,
  }, data);
  assert(
    "Workspace recurrence does not require an invented external source",
    !recurringWorkspaceVerification.issues.some((issue) => issue.code === "WATCH_SOURCE_UNSPECIFIED"),
    JSON.stringify(recurringWorkspaceVerification.issues),
  );

  const recurringExternal = normalizeMissionPlan({
    ...recurringWorkspace,
    missionTitle: "Recurring external watch",
    founderIntent: {
      ...recurringWorkspace.founderIntent,
      requestedOutcome: "\u6bcf\u5929\u76d1\u63a7\u5916\u90e8\u7f51\u7ad9\u4ef7\u683c\u3002",
      dataScope: "external",
      requestedDataSources: [],
    },
    deliverables: [{ ...workspaceWatch, sourceType: "" }],
  }, "\u6bcf\u5929\u76d1\u63a7\u5916\u90e8\u7f51\u7ad9\u4ef7\u683c\u3002", {
    founderCommand: "\u6bcf\u5929\u76d1\u63a7\u5916\u90e8\u7f51\u7ad9\u4ef7\u683c\u3002",
  });
  const recurringExternalVerification = verifyMissionPlan(recurringExternal, {
    founderCommand: "\u6bcf\u5929\u76d1\u63a7\u5916\u90e8\u7f51\u7ad9\u4ef7\u683c\u3002",
    founderIntent: recurringExternal.founderIntent,
  }, data);
  assert(
    "External recurrence never invents a source",
    recurringExternalVerification.issues.some((issue) => issue.code === "WATCH_SOURCE_UNSPECIFIED"),
    JSON.stringify(recurringExternalVerification.issues),
  );
  const externalBlockedMessage = missionPlanBlockedOwnerReply(recurringExternal, {
    status: "blocked",
    blocking: recurringExternalVerification.issues,
  });
  assert("Missing external source is explained in Chinese", hasChinese(externalBlockedMessage), externalBlockedMessage);
  assert("Missing external source hides internal diagnostics", !hasInternalDiagnostic(externalBlockedMessage), externalBlockedMessage);
}

function buildMinimumCapabilityPlan({ explicitGoogle = false } = {}) {
  const command = explicitGoogle
    ? "\u8bf7\u5728 Google Docs \u91cc\u521b\u5efa\u4eca\u65e5\u8fd0\u8425\u6458\u8981"
    : "\u8bf7\u7528\u5f53\u524d\u5de5\u4f5c\u533a\u6570\u636e\u751f\u6210\u4eca\u65e5\u8fd0\u8425\u6458\u8981";
  return {
    command,
    plan: {
      missionTitle: explicitGoogle ? "Google Docs report" : "Local workspace report",
      missionType: "document_creation",
      understanding: command,
      relationToPrevious: "new",
      shouldCreateNewMission: true,
      requiresUserInput: false,
      requiredCapabilities: ["data_processing", "document_office", "google_workspace"],
      requiredTools: ["document_office", "google_workspace"],
      requiredPermissions: [{ capabilityId: "google_workspace", permission: "documents.write" }],
      blockingConfig: ["google_workspace_oauth"],
      tasks: [{
        id: "build-report",
        stageKey: "analysis",
        worker: "Operations Analyst",
        goal: command,
        expectedOutput: "Operations report",
        requiredCapabilities: ["data_processing", "document_office", "google_workspace"],
        requiredTools: ["document_office", "google_workspace"],
        requiredPermissions: [{ capabilityId: "google_workspace", permission: "documents.write" }],
        accessPolicy: { allowedToolIds: ["document_office", "google_workspace"] },
        modelRequirements: { capabilities: ["reasoning", "google_workspace"] },
        outputContract: { type: "document", formats: ["markdown"], artifactRequired: true },
        acceptanceContract: { criteria: ["Report is complete"], reviewerCapabilities: ["acceptance_testing"] },
      }],
      deliverables: [{
        id: "operations-report",
        type: "document",
        title: "Operations report",
        outputFormat: "markdown",
        channel: "workspace",
        sourceType: explicitGoogle ? "google_docs" : "missions",
        producerWorkPackageId: "build-report",
      }],
      founderIntent: {
        outcomeMode: "execute",
        executionMode: "one_time",
        userLanguage: "zh-CN",
        requestedOutcome: command,
        requestedArtifacts: ["document"],
        requestedSideEffects: explicitGoogle ? ["google_docs"] : [],
        dataScope: explicitGoogle ? "external" : "workspace",
        requestedDataSources: explicitGoogle ? ["configured"] : ["missions"],
        recurrenceExplicit: false,
      },
    },
  };
}

function runMinimumCapabilityContractChecks() {
  const data = testData();
  const localInput = buildMinimumCapabilityPlan();
  const rawVerification = verifyMissionPlan(localInput.plan, {
    founderCommand: localInput.command,
    founderIntent: localInput.plan.founderIntent,
  }, data);
  assert(
    "Verifier fallback rejects an unrequested external capability before normalization",
    rawVerification.issues.some((issue) => issue.code === "UNJUSTIFIED_OPTIONAL_EXTERNAL_CAPABILITY" && issue.target === "google_workspace"),
    JSON.stringify(rawVerification.issues),
  );
  assert(
    "Verifier fallback never exposes an unrequested provider configuration blocker",
    !rawVerification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_NOT_READY" && issue.target === "google_workspace"),
    JSON.stringify(rawVerification.issues),
  );
  const localPlan = normalizeMissionPlan(localInput.plan, localInput.command, {
    founderCommand: localInput.command,
  });
  const localContractText = JSON.stringify({
    requiredCapabilities: localPlan.requiredCapabilities,
    requiredTools: localPlan.requiredTools,
    requiredPermissions: localPlan.requiredPermissions,
    blockingConfig: localPlan.blockingConfig,
    tasks: localPlan.tasks,
  });
  assert("Unrequested Google capability is removed from local work", !localContractText.includes("google_workspace"), localContractText);
  assert(
    "Removed external capability is recorded",
    localPlan.contractReconciliations.some((item) => item.code === "UNJUSTIFIED_OPTIONAL_EXTERNAL_CAPABILITY_REMOVED" && item.skillId === "google_workspace"),
    JSON.stringify(localPlan.contractReconciliations),
  );
  const localVerification = verifyMissionPlan(localPlan, {
    founderCommand: localInput.command,
    founderIntent: localPlan.founderIntent,
  }, data);
  assert(
    "Local work is never blocked by unrequested Google configuration",
    !localVerification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_NOT_READY" && issue.target === "google_workspace"),
    JSON.stringify(localVerification.issues),
  );

  const googleInput = buildMinimumCapabilityPlan({ explicitGoogle: true });
  const googlePlan = normalizeMissionPlan(googleInput.plan, googleInput.command, {
    founderCommand: googleInput.command,
  });
  assert(
    "Explicit Google deliverable keeps Google capability",
    JSON.stringify(googlePlan).includes("google_workspace"),
    JSON.stringify(googlePlan),
  );
}

function runDataSourceAndCadenceContractChecks() {
  const command = "\u6574\u7406\u4ee5\u4e0b\u4e09\u6761\u5ba2\u670d\u6295\u8bc9\u5e76\u8f93\u51fa\u4e00\u4efd\u6458\u8981\uff1a1. \u53d1\u8d27\u6162\uff1b2. \u56de\u590d\u4e0d\u53ca\u65f6\uff1b3. \u9000\u6b3e\u6d41\u7a0b\u590d\u6742\u3002";
  const plan = normalizeMissionPlan({
    missionTitle: "\u5ba2\u670d\u6295\u8bc9\u6458\u8981",
    missionType: "document_creation",
    understanding: command,
    relationToPrevious: "new",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    requiredCapabilities: ["data_processing", "document_office"],
    requiredTools: ["document_office"],
    requiredPermissions: [],
    blockingConfig: [],
    tasks: [{
      id: "summarize-complaints",
      executionProtocol: "universal-agent.v1",
      goal: command,
      expectedOutput: "\u4e2d\u6587\u6295\u8bc9\u6458\u8981",
      requiredCapabilities: ["data_processing", "document_office"],
      requiredTools: ["document_office"],
      requiredPermissions: [],
      outputContract: { type: "document", formats: ["markdown"], artifactRequired: true },
      acceptanceContract: { criteria: ["\u5b8c\u6574\u8986\u76d6\u4e09\u6761\u6295\u8bc9"], reviewerCapabilities: ["acceptance_testing"] },
    }],
    deliverables: [{
      id: "complaint-summary",
      type: "document",
      title: "\u5ba2\u670d\u6295\u8bc9\u6458\u8981",
      outputFormat: "markdown",
      channel: "workspace",
      sourceType: "workspace",
      producerWorkPackageId: "summarize-complaints",
    }],
    founderIntent: {
      outcomeMode: "execute",
      executionMode: "one_time",
      userLanguage: "zh-CN",
      requestedOutcome: command,
      requestedArtifacts: ["document"],
      requestedSideEffects: [],
      dataScope: "none",
      requestedDataSources: [],
      recurrenceExplicit: false,
    },
  }, command, { founderCommand: command });
  assert(
    "Founder-provided content is normalized to founder_input",
    plan.deliverables[0]?.sourceType === "founder_input",
    JSON.stringify(plan.deliverables),
  );
  assert(
    "Generic workspace never enables Google Workspace",
    !skillIdsFromMissionPlan(plan).includes("google_workspace"),
    JSON.stringify(skillIdsFromMissionPlan(plan)),
  );
  assert(
    "A once cadence is not recurring",
    !missionPlanHasRecurringContract({
      missionType: "document_creation",
      deliverables: [{ type: "document", cadence: { value: 1, unit: "once" } }],
    }),
  );
  assert(
    "A daily cadence is recurring",
    missionPlanHasRecurringContract({
      missionType: "document_creation",
      deliverables: [{ type: "document", cadence: { value: 1, unit: "day" } }],
    }),
  );
  const recurringCommand = "\u6bcf\u5929\u5341\u516b\u70b9\u751f\u6210\u4efb\u52a1\u6458\u8981\u3002";
  const recurringPlan = normalizeMissionPlan({
    missionTitle: "\u6bcf\u65e5\u4efb\u52a1\u6458\u8981",
    missionType: "recurring_business_watch",
    understanding: recurringCommand,
    relationToPrevious: "new",
    shouldCreateNewMission: true,
    tasks: [{
      id: "summarize-missions",
      executionProtocol: "universal-agent.v1",
      goal: recurringCommand,
      expectedOutput: "\u4efb\u52a1\u6458\u8981",
      requiredCapabilities: ["business_watch"],
      requiredTools: [],
      requiredPermissions: [],
    }],
    deliverables: [{
      id: "mission-summary-watch",
      type: "watch_mission",
      sourceType: "workspace",
      cadence: { value: 1, unit: "day" },
    }],
    founderIntent: {
      outcomeMode: "execute",
      executionMode: "recurring",
      userLanguage: "zh-CN",
      requestedOutcome: recurringCommand,
      requestedArtifacts: ["summary"],
      requestedSideEffects: ["schedule"],
      dataScope: "workspace",
      requestedDataSources: ["missions"],
      recurrenceExplicit: true,
    },
  }, recurringCommand, { founderCommand: recurringCommand });
  assert(
    "Explicit founder data source overrides a generic workspace source",
    recurringPlan.deliverables[0]?.sourceType === "missions",
    JSON.stringify(recurringPlan.deliverables),
  );
}

runNormalizationChecks();
runFreshExternalAnswerChecks();
runDirectReplyChecks();
runSemanticVerifierChecks();
runMinimumCapabilityContractChecks();
runDataSourceAndCadenceContractChecks();
console.log("Founder intent regression checks passed.");
process.exit(0);
