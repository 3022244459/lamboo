const {
  missionPlanExecutionBlocker,
  missionPlanHasRecurringContract,
  planCeoMission,
} = require("../server");

function assert(name, condition, detail = "") {
  if (!condition) throw new Error(`${name}${detail ? `: ${detail}` : ""}`);
}

function baseData() {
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

function list(value) {
  return Array.isArray(value) ? value : [];
}

function planText(plan = {}) {
  const watchDeliverable = list(plan.deliverables).find((item) => item?.type === "watch_mission") || null;
  return JSON.stringify({
    missionType: plan.missionType || "",
    relationToPrevious: plan.relationToPrevious || "",
    shouldCreateNewMission: plan.shouldCreateNewMission,
    isLongRunning: plan.isLongRunning,
    founderIntent: plan.founderIntent || null,
    dataScope: plan.founderIntent?.dataScope || "",
    requestedDataSources: list(plan.founderIntent?.requestedDataSources),
    watchSourceType: watchDeliverable?.sourceType || "",
    taskCount: list(plan.tasks).length,
    workPackageCount: list(plan.workPackageGraph?.nodes).length,
    requiredTools: list(plan.requiredTools),
    requiredCapabilities: list(plan.requiredCapabilities),
    requiredPermissions: list(plan.requiredPermissions),
    blockingConfig: list(plan.blockingConfig),
    verification: plan.verification || null,
  });
}

function hasChinese(value = "") {
  return /[\u3400-\u9fff]/u.test(String(value || ""));
}

function assertChineseOwnerMessage(name, value) {
  const text = String(value || "");
  assert(`${name} returns Chinese`, hasChinese(text), text);
  assert(
    `${name} hides internal diagnostics`,
    !/This mission|Plan Verifier|MissionPlan requires|Missing required|Missing one_of|not production-ready|requires missing information before execution|provider diagnostics?|\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+){1,}\b/i.test(text),
    text,
  );
}

function assertDirectReply(name, result, expectedOutcome) {
  const plan = result.missionPlan || {};
  assert(`${name} has expected semantic outcome`, plan.founderIntent?.outcomeMode === expectedOutcome, planText(plan));
  assert(`${name} uses direct-reply command mode`, plan.missionType === "owner_reply" && plan.relationToPrevious === "direct_reply", planText(plan));
  assert(`${name} creates no mission`, plan.shouldCreateNewMission === false, planText(plan));
  assert(`${name} creates no tasks`, list(plan.tasks).length === 0, planText(plan));
  assert(`${name} creates no work packages`, list(plan.workPackageGraph?.nodes).length === 0, planText(plan));
  assert(`${name} requests no tools`, list(plan.requiredTools).length === 0, planText(plan));
  assert(`${name} requests no capabilities`, list(plan.requiredCapabilities).length === 0, planText(plan));
  assert(`${name} requests no permissions`, list(plan.requiredPermissions).length === 0, planText(plan));
  assert(`${name} creates no blockers`, list(plan.blockingConfig).length === 0, planText(plan));
  assert(`${name} passes verification`, result.verification?.status === "passed", planText(plan));
  assertChineseOwnerMessage(name, plan.ceoReply || plan.deliverables?.[0]?.ownerVisibleResult || "");
}

function assertOwnerReplyContent(name, result, patterns = []) {
  const plan = result.missionPlan || {};
  const reply = String(plan.ceoReply || plan.deliverables?.[0]?.ownerVisibleResult || "");
  for (const pattern of patterns) {
    assert(`${name} owner reply contains required content`, pattern.test(reply), reply);
  }
}

function assertPlanContextContent(name, result, patterns = []) {
  const plan = JSON.stringify(result.missionPlan || {});
  for (const pattern of patterns) {
    assert(`${name} plan preserves required context`, pattern.test(plan), plan);
  }
}

function assertExecution(name, result, executionMode, definition = {}) {
  const plan = result.missionPlan || {};
  assert(`${name} is execution`, plan.founderIntent?.outcomeMode === "execute", planText(plan));
  assert(`${name} preserves execution mode`, plan.founderIntent?.executionMode === executionMode, planText(plan));
  assert(`${name} is not a direct reply`, !(plan.missionType === "owner_reply" && plan.relationToPrevious === "direct_reply"), planText(plan));
  if (definition.expectedDataScope) {
    assert(`${name} preserves data scope`, plan.founderIntent?.dataScope === definition.expectedDataScope, planText(plan));
  }
  if (definition.expectedSourceType) {
    const watchDeliverable = list(plan.deliverables).find((item) => item?.type === "watch_mission");
    assert(`${name} resolves watch source`, watchDeliverable?.sourceType === definition.expectedSourceType, planText(plan));
  }
  const blocker = missionPlanExecutionBlocker(result);
  if (blocker) {
    assert(`${name} is explicitly blocked before execution`, result.verification?.status === "blocked", planText(plan));
    assertChineseOwnerMessage(name, blocker.message);
    assertChineseOwnerMessage(`${name} CEO reply`, plan.ceoReply || blocker.message);
    return;
  }
  assert(`${name} creates work`, list(plan.tasks).length > 0, planText(plan));
  if (executionMode === "one_time") {
    assert(`${name} is not recurring`, !missionPlanHasRecurringContract(plan), planText(plan));
  } else {
    assert(`${name} is recurring`, missionPlanHasRecurringContract(plan), planText(plan));
  }
}

function assertNeedsInput(name, result) {
  const plan = result.missionPlan || {};
  if (["answer", "clarify"].includes(plan.founderIntent?.outcomeMode)) {
    assertDirectReply(name, result, plan.founderIntent.outcomeMode);
    const reply = String(plan.ceoReply || plan.deliverables?.[0]?.ownerVisibleResult || "");
    assert(
      `${name} explicitly requests the missing input`,
      /(?:请.{0,24}(?:提供|上传|粘贴|贴出|补充|发来|告诉|明确|选择|说明)|请问.{0,32}(?:什么|哪些|哪一|具体)|(?:可以|请)(?:粘贴|上传|补充|发来))/u.test(reply),
      reply,
    );
    return;
  }
  assert(`${name} either clarifies or prepares execution`, plan.founderIntent?.outcomeMode === "execute", planText(plan));
  assert(`${name} does not pass without required input`, result.verification?.status === "blocked", planText(plan));
  const issueCodes = list(result.verification?.blocking).map((issue) => String(issue?.code || ""));
  assert(`${name} identifies missing input`, issueCodes.includes("MISSING_REQUIRED_INFORMATION"), planText(plan));
  const blocker = missionPlanExecutionBlocker(result);
  assert(`${name} exposes a blocker`, Boolean(blocker), planText(plan));
  assertChineseOwnerMessage(name, blocker?.message || "");
}

const cases = [
  { name: "greeting", prompt: "你好", expectedOutcome: "answer" },
  { name: "presence", prompt: "在吗？", expectedOutcome: "answer" },
  { name: "identity", prompt: "你是什么模型？", expectedOutcome: "answer" },
  { name: "date", prompt: "今天是几月几日？", expectedOutcome: "answer" },
  { name: "status", prompt: "当前系统运行状态怎么样？", expectedOutcome: "answer" },
  { name: "explanation", prompt: "解释一下知识库是什么。", expectedOutcome: "answer" },
  { name: "comparison", prompt: "先配置客服还是知识库比较合适？", expectedOutcome: "answer" },
  { name: "acceptance-explanation", prompt: "交付验收是什么意思？", expectedOutcome: "answer" },
  { name: "capability", prompt: "你能帮我完成哪些工作？", expectedOutcome: "answer" },
  { name: "notification-concept", prompt: "通知和提醒有什么区别？", expectedOutcome: "answer" },
  { name: "missing-config-concept", prompt: "如果没有快递通知凭证会怎样？", expectedOutcome: "answer" },
  { name: "ambiguous-object", prompt: "把那个处理一下。", expectedOutcome: "clarify" },
  { name: "ambiguous-send", prompt: "帮我发出去。", expectedOutcome: "clarify" },
  { name: "one-time-report", prompt: "生成今天的运营日报并交付 Markdown。", expectedOutcome: "execute", executionMode: "one_time" },
  { name: "missing-input-summary", prompt: "整理这三条客服投诉并输出一份摘要。", expectedOutcome: "needs_input" },
  {
    name: "one-time-summary",
    prompt: "整理以下三条客服投诉并输出一份摘要：1. 发货慢；2. 回复不及时；3. 退款流程复杂。",
    expectedOutcome: "answer_or_execute",
    executionMode: "one_time",
    expectedPlanPatterns: [/发货/u, /回复/u, /退款/u],
  },
  {
    name: "recurring-report",
    prompt: "每天十八点生成任务摘要。",
    expectedOutcome: "execute",
    executionMode: "recurring",
    expectedDataScope: "workspace",
    expectedSourceType: "missions",
  },
  { name: "recurring-notification", prompt: "每周一把客服投诉汇总发送给运营负责人。", expectedOutcome: "execute", executionMode: "recurring" },
  { name: "blocked-notification", prompt: "每天十八点把任务摘要发送到多渠道通知。", expectedOutcome: "needs_input" },
  { name: "notification-capability-question", prompt: "你现在能直接发多渠道通知吗？", expectedOutcome: "answer" },
  { name: "vague-recurring-action", prompt: "每天帮我处理一下。", expectedOutcome: "clarify" },
  {
    name: "recurring-deliveries",
    prompt: "每周五汇总本周交付产物。",
    expectedOutcome: "execute",
    executionMode: "recurring",
    expectedDataScope: "workspace",
    expectedSourceType: "deliveries",
  },
  {
    name: "recurring-tickets",
    prompt: "每天九点汇总待处理工单。",
    expectedOutcome: "execute",
    executionMode: "recurring",
    expectedDataScope: "workspace",
    expectedSourceType: "tickets",
  },
  { name: "external-watch-missing-url", prompt: "每天监控一个外部网站的价格变化。", expectedOutcome: "needs_input" },
  { name: "external-watch-explanation", prompt: "解释一下如何监控竞品价格。", expectedOutcome: "answer" },
];

async function runCase(definition, data) {
  process.stdout.write(`${JSON.stringify({ running: definition.name, prompt: definition.prompt })}\n`);
  const result = await planCeoMission(definition.prompt, {}, "new", data);
  if (definition.expectedOutcome === "answer_or_execute") {
    const outcomeMode = result.missionPlan?.founderIntent?.outcomeMode;
    assert(`${definition.name} either answers directly or creates one-time work`, ["answer", "execute"].includes(outcomeMode), planText(result.missionPlan));
    if (outcomeMode === "execute") assertExecution(definition.name, result, definition.executionMode, definition);
    else assertDirectReply(definition.name, result, "answer");
  } else if (definition.expectedOutcome === "execute") {
    assertExecution(definition.name, result, definition.executionMode, definition);
  } else if (definition.expectedOutcome === "needs_input") {
    assertNeedsInput(definition.name, result);
  } else {
    assertDirectReply(definition.name, result, definition.expectedOutcome);
  }
  assertOwnerReplyContent(definition.name, result, definition.expectedOwnerPatterns);
  assertPlanContextContent(definition.name, result, definition.expectedPlanPatterns);
  return {
    name: definition.name,
    outcomeMode: result.missionPlan?.founderIntent?.outcomeMode || "",
    executionMode: result.missionPlan?.founderIntent?.executionMode || "",
    missionType: result.missionPlan?.missionType || "",
    verification: result.verification?.status || "",
    taskCount: list(result.missionPlan?.tasks).length,
    blocker: missionPlanExecutionBlocker(result)?.message || "",
  };
}

async function main() {
  if (process.env.RUN_MISSION_LANGUAGE_LIVE_SMOKE !== "1") {
    console.log(JSON.stringify({
      skipped: true,
      reason: "Set RUN_MISSION_LANGUAGE_LIVE_SMOKE=1 to run the configured CEO model matrix.",
      caseCount: cases.length,
    }, null, 2));
    return;
  }

  const selected = String(process.env.SMOKE_CASE || "").trim();
  const startCase = String(process.env.SMOKE_FROM_CASE || "").trim();
  const startIndex = startCase ? cases.findIndex((item) => item.name === startCase) : 0;
  assert("Starting case exists", startIndex >= 0, startCase);
  const definitions = cases
    .slice(startIndex)
    .filter((item) => !selected || item.name === selected);
  assert("Selected case exists", definitions.length > 0, selected);

  const data = baseData();
  const results = [];
  for (const definition of definitions) results.push(await runCase(definition, data));
  console.log(JSON.stringify({ passed: true, caseCount: results.length, results }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error.stack || error.message || String(error));
    process.exit(1);
  });
