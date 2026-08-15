const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  buildCeoContextMemory,
  buildFounderIntentDirectReplyPlan,
  buildWebResearchRequirement,
  createMissionShellFromPlan,
  executeCeoCommand,
  executeMissionPlanCapabilityAdapters,
  installMarketplacePluginForWorkspace,
  missionPlanExecutionBlocker,
  normalizeMissionPlan,
  runMissionPipeline,
  selectWebResearchAdapter,
  skillIdsFromMissionPlan,
  verifyMissionPlan,
} = require("../server");

const projectRoot = path.resolve(__dirname, "..");
const serverSource = fs.readFileSync(path.join(projectRoot, "server.js"), "utf8");
const appSource = fs.readFileSync(path.join(projectRoot, "public", "app.js"), "utf8");

function makeData(overrides = {}) {
  return {
    profile: {},
    messages: [],
    missions: [],
    tickets: [],
    knowledge: [],
    evalCases: [],
    toolRuns: [],
    agentRuns: [],
    watchMissions: [],
    watchRuns: [],
    dataSources: [],
    attachments: [],
    documentSources: [],
    artifacts: [],
    ...overrides,
  };
}

function baseContext(data = makeData(), prompt = "", deploymentTarget = "") {
  return buildCeoContextMemory(prompt, null, data, "new", deploymentTarget ? {
    deploymentDecision: {
      provider: deploymentTarget,
      explicitlyConfirmed: true,
      confirmedAt: "2026-07-25T10:00:00.000Z",
    },
  } : {});
}

function directReplyPlanned(prompt, ownerReply) {
  const missionPlan = buildFounderIntentDirectReplyPlan(prompt, {
    outcomeMode: "answer",
    executionMode: "none",
    userLanguage: /[\u3400-\u9fff]/.test(prompt) ? "zh-CN" : "other",
    requestedOutcome: prompt,
    ownerReply,
    confidence: 0.99,
  });
  return { missionPlan, verification: missionPlan.verification };
}

function task(worker, stageKey, goal, allowedToolIds = []) {
  return {
    worker,
    stageKey,
    goal,
    inputs: ["founder command"],
    expectedOutput: goal,
    acceptanceCriteria: ["Result is traceable", "No fake success"],
    dependsOn: [],
    ...(allowedToolIds.length ? {
      accessPolicy: {
        allowedToolIds,
        deniedToolIds: [],
      },
    } : {}),
    reason: `${worker} owns this part of the work.`,
  };
}

function plan(raw, prompt, context = {}) {
  const sourceTasks = (raw.tasks || []).map((item, index) => ({
    ...item,
    id: item.id || `task_${item.stageKey || "dynamic"}_${index + 1}`,
  }));
  const producer = sourceTasks.find((item) => item.stageKey === "code")
    || sourceTasks.find((item) => !["qa", "cs"].includes(item.stageKey));
  const reviewer = sourceTasks.find((item) => item.stageKey === "qa");
  const deliverables = (raw.deliverables || []).map((item) => ({
    ...item,
    producerWorkPackageId: item.producerWorkPackageId || producer?.id || "",
  }));
  const deliverableCapabilities = deliverables.flatMap((item) => [
    item.type,
    item.outputFormat,
    item.sourceType,
  ]).filter(Boolean);
  const tasks = sourceTasks.map((item) => {
    if (producer && item.id === producer.id) {
      return {
        ...item,
        requiredCapabilities: [...new Set([
          ...(item.requiredCapabilities || []),
          ...(raw.requiredCapabilities || []),
          ...deliverableCapabilities,
          "artifact_materialization",
        ])],
        outputContract: item.outputContract || {
          type: deliverables[0]?.type || "artifact",
          formats: deliverables.map((deliverable) => deliverable.outputFormat).filter(Boolean),
          artifactRequired: true,
          description: item.expectedOutput || item.goal,
        },
        acceptanceContract: item.acceptanceContract || {
          reviewerCapabilities: ["artifact_validation"],
          criteria: item.acceptanceCriteria || ["Result is traceable", "No fake success"],
        },
      };
    }
    if (reviewer && item.id === reviewer.id) {
      return {
        ...item,
        requiredCapabilities: [...new Set([...(item.requiredCapabilities || []), "artifact_validation"])],
        dependsOn: [...new Set([...(item.dependsOn || []), producer?.id].filter(Boolean))],
        acceptanceContract: item.acceptanceContract || {
          criteria: item.acceptanceCriteria || ["Result is traceable", "No fake success"],
        },
      };
    }
    if (item.stageKey === "cs" && reviewer) {
      return {
        ...item,
        dependsOn: [...new Set([...(item.dependsOn || []), reviewer.id])],
      };
    }
    return item;
  });
  return normalizeMissionPlan(
    {
      planVersion: "mission-plan.v1",
      relationToPrevious: "new_mission",
      shouldCreateNewMission: true,
      requiresUserInput: false,
      priority: "normal",
      missingInformation: [],
      contextUsed: {
        currentMissionId: "",
        artifactIds: [],
        dataSourceIds: [],
        recipients: [],
        assumptions: [],
      },
      inputs: [],
      tasks,
      deliverables,
      ...raw,
      tasks,
      deliverables,
    },
    prompt,
    context,
  );
}

function assertBlocked(planObject, data, expectedCode, expectedExecutionCode = expectedCode) {
  const context = baseContext(data, planObject.understanding);
  const verification = verifyMissionPlan(planObject, context, data);
  assert.equal(verification.status, "blocked", `${expectedCode} scenario should be blocked`);
  assert.ok(
    verification.issues.some((issue) => issue.code === expectedCode),
    `expected verifier issue ${expectedCode}`,
  );
  const blocker = missionPlanExecutionBlocker({ missionPlan: planObject, verification });
  assert.equal(blocker.code, expectedExecutionCode, `${expectedExecutionCode} should become the execution blocker`);
  return { context, verification, blocker };
}

async function main() {
  assert.ok(
    serverSource.includes('pathname === "/api/skills/resolution-report"'),
    "Skill acquisition audit reports should be readable through a dedicated API route",
  );
  assert.ok(
    serverSource.includes("isAllowedCapabilityResolutionReportPath"),
    "Capability report API must enforce a path whitelist",
  );
  assert.ok(
    appSource.includes("data-open-capability-report") && appSource.includes("openCapabilityReportModal"),
    "Capability acquisition panel should open the persisted audit JSON in an in-page modal",
  );
  assert.ok(
    appSource.includes("capability-report-summary") && appSource.includes("capability-report-readable"),
    "Capability report modal should show an owner-readable summary before the raw JSON",
  );
  assert.ok(
    appSource.includes("/api/skills/resolution-report"),
    "Capability report modal should read the persisted report from the backend API",
  );

  const directReplyCases = [
    ["\u4f60\u597d\uff0c\u4f60\u80fd\u505a\u4ec0\u4e48", "我可以理解你的目标、读取当前工作区上下文，并根据需要组织员工完成调研、设计、开发、验证和交付；如果只是咨询，我会直接用中文回答。"],
    ["\u4f60\u80fd\u505a\u4ec0\u4e48\uff1f", "我可以直接回答问题，也可以把明确的交付目标规划成工作包，按能力选择员工并在验收通过后把真实产物交付给你。"],
    ["\u4f60\u6709\u54ea\u4e9b\u80fd\u529b", "我的能力包括理解业务目标、调研与分析、内容和视觉设计、代码实现、质量验收、自动化流程以及多渠道交付。"],
    ["what can you do", "I can answer questions directly or organize research, design, implementation, quality review, and delivery when you request a concrete outcome."],
  ];
  for (const [prompt, ownerReply] of directReplyCases) {
    const data = makeData();
    const result = await executeCeoCommand(data, {
      prompt,
      attachments: [],
      autoRun: true,
      plannedOverride: directReplyPlanned(prompt, ownerReply),
    });
    assert.ok(result.ceoReply && result.ceoReply.length > 30, "semantic direct reply should include a useful answer");
    assert.equal(result.commandMode, "direct_reply", "executeCeoCommand should return direct reply mode");
    assert.equal(result.mission, null, "semantic direct reply should not create a mission");
    assert.equal(data.missions.length, 0, "semantic direct reply should not mutate missions");
    assert.equal(data.agentRuns.length, 0, "semantic direct reply should not dispatch worker runs");
    assert.equal(data.toolRuns.length, 0, "semantic direct reply should not create meaningless tool runs");
  }

  const blockedDigestMission = {
    id: "mission_blocked_group_digest",
    title: "Douyin group daily digest",
    domain: "group_digest",
    status: "blocked",
    founderInput: "Create a Douyin group daily digest.",
    missionPlan: {
      missionTitle: "Douyin group daily digest",
      missionType: "group_digest",
      requiredCapabilities: ["douyin_group_digest"],
      blockingConfig: ["GROUP_DIGEST_NATIVE_RUNTIME_MISSING"],
      tasks: [
        { stageKey: "code", worker: "Code Agent", goal: "Run the digest extractor." },
        { stageKey: "qa", worker: "QA Agent", goal: "Verify message counts and deduplication." },
        { stageKey: "cs", worker: "CS Agent", goal: "Deliver the daily report." },
      ],
      deliverables: [{ type: "markdown", channel: "workspace", ownerVisibleResult: "Daily digest report." }],
    },
    createdAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
  };
  const contextHeavyData = makeData({
    missions: [blockedDigestMission],
    toolRuns: [
      {
        id: "toolrun_blocked_digest",
        tool: "skill:douyin_group_digest:execute",
        status: "blocked",
        error: "GROUP_DIGEST_NATIVE_RUNTIME_MISSING",
        createdAt: "2026-06-20T00:00:00.000Z",
      },
    ],
  });
  const contextToolRunCount = contextHeavyData.toolRuns.length;
  const contextFastReply = await executeCeoCommand(contextHeavyData, {
    prompt: "\u4f60\u597d\uff0c\u4f60\u80fd\u505a\u4ec0\u4e48",
    currentMissionId: blockedDigestMission.id,
    attachments: [],
    autoRun: true,
    plannedOverride: directReplyPlanned(
      "\u4f60\u597d\uff0c\u4f60\u80fd\u505a\u4ec0\u4e48",
      "我可以直接回答问题，也可以在你给出明确目标后组织合适的员工完成任务；当前这次提问不需要沿用之前被阻塞的任务。",
    ),
  });
  assert.equal(contextFastReply.commandMode, "direct_reply", "capability question inside a blocked mission should still return direct reply mode");
  assert.equal(contextFastReply.mission, null, "context-heavy fast reply should not reuse the blocked mission as work");
  assert.equal(contextHeavyData.missions.length, 1, "context-heavy fast reply should not create another mission");
  assert.equal(contextHeavyData.agentRuns.length, 0, "context-heavy fast reply should not dispatch workers from previous context");
  assert.equal(contextHeavyData.toolRuns.length, contextToolRunCount, "context-heavy fast reply should not add blocked skill tool runs");
  assert.deepEqual(contextFastReply.executionStages, [], "context-heavy fast reply should not expose execution stages");
  assert.deepEqual(contextFastReply.missionPlan.requiredCapabilities, [], "context-heavy fast reply should not inherit stale required capabilities");
  assert.equal(contextFastReply.missionPlan.deliverables[0]?.type, "owner_reply", "context-heavy fast reply should remain an owner reply deliverable");

  assert.doesNotMatch(
    serverSource,
    /function\s+buildCeoFastReplyResult|function\s+isCeoFastReplyPrompt/,
    "production routing must not reintroduce keyword-based fast reply branches",
  );

  const savedDeepSeekApiKey = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  try {
    const concreteCommandWithoutBrain = makeData();
    await assert.rejects(
      () => executeCeoCommand(concreteCommandWithoutBrain, {
        prompt: "\u751f\u6210\u4e00\u4e2a\u4ea7\u54c1\u5ba3\u4f20\u89c6\u9891",
        attachments: [],
        autoRun: true,
      }),
      /CEO 模型尚未配置/,
      "concrete commands must not fall back to legacy keyword dispatch when CEO Brain is unavailable",
    );
    assert.equal(concreteCommandWithoutBrain.missions.length, 0, "missing CEO Brain must not create a fake mission");
    assert.equal(concreteCommandWithoutBrain.agentRuns.length, 0, "missing CEO Brain must not dispatch fake worker runs");
  } finally {
    if (savedDeepSeekApiKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = savedDeepSeekApiKey;
  }

  const gmailWatchPlan = plan(
    {
      missionTitle: "Gmail customer complaint watch",
      missionType: "recurring_business_watch",
      understanding: "Every morning at 8, monitor Gmail complaints and give at most five items.",
      ceoReply: "I will create this watch mission after Gmail authorization is ready.",
      requiredCapabilities: ["google_workspace"],
      deliverables: [
        {
          type: "watch_mission",
          title: "Gmail complaint watch",
          ownerVisibleResult: "One-screen complaint list with up to five items.",
          outputFormat: "dashboard",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "gmail",
          watchRule: "Find complaint emails.",
          outputLimit: 5,
          cadence: { value: 1, unit: "day", timeOfDay: "08:00" },
          status: "planned",
        },
      ],
    },
    "每天早上 8 点监控 Gmail 里的客户投诉，最多给我 5 条",
  );
  assertBlocked(gmailWatchPlan, makeData(), "SKILL_CAPABILITY_NOT_READY", "MARKETPLACE_PLUGIN_INSTALL_REQUIRED");

  const webWatchPlan = plan(
    {
      missionTitle: "Price page watch",
      missionType: "recurring_business_watch",
      understanding: "Monitor a public pricing page for changes.",
      ceoReply: "I will monitor the page after web access authorization is ready.",
      requiredCapabilities: ["firecrawl_web_access"],
      deliverables: [
        {
          type: "watch_mission",
          title: "Price watch",
          ownerVisibleResult: "A short list of price changes.",
          outputFormat: "dashboard",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "web",
          watchRule: "Detect price changes.",
          outputLimit: 5,
          cadence: { value: 1, unit: "day", timeOfDay: "09:00" },
          status: "planned",
        },
      ],
    },
    "监控某网页价格变化",
  );
  assertBlocked(webWatchPlan, makeData(), "SKILL_CAPABILITY_NOT_READY");

  const repositoryResearchPlan = plan(
    {
      missionTitle: "GitHub daily popular Agent Skills",
      missionType: "web_research",
      understanding: "Research GitHub and return today's top ten public Agent Skill repositories.",
      ceoReply: "I will search public GitHub repositories and return a cited top-ten list.",
      requiredCapabilities: ["web_research"],
      tasks: [task("Code Agent", "code", "Research public repositories")],
      deliverables: [{
        type: "source_list",
        sourceType: "repository",
        ownerVisibleResult: "A cited list of ten public GitHub Agent Skill repositories.",
        outputLimit: 10,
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
    },
    "GitHub今日前十热门Skill清单",
  );
  const repositorySkillIds = skillIdsFromMissionPlan(repositoryResearchPlan);
  assert.ok(repositorySkillIds.includes("web_research"), "Structured repository research should retain web_research");
  assert.ok(!repositorySkillIds.includes("firecrawl_web_access"), "Research contracts should not silently inject Firecrawl");
  const repositoryRequirement = buildWebResearchRequirement({
    missionPlan: repositoryResearchPlan,
    deliverables: repositoryResearchPlan.deliverables,
    researchSpec: repositoryResearchPlan.deliverables[0].researchSpec,
  });
  const repositorySelection = selectWebResearchAdapter({}, {
    missionPlan: repositoryResearchPlan,
    deliverables: repositoryResearchPlan.deliverables,
    researchSpec: repositoryResearchPlan.deliverables[0].researchSpec,
  });
  assert.equal(repositoryRequirement.sourceType, "repository");
  assert.equal(repositorySelection.adapter.id, "github_repository_search", "Adapter selection should follow the output contract, not prompt keywords");
  const defaultSearchSelection = selectWebResearchAdapter({ tavilyApiKey: "test-key" }, {
    query: "GitHub Agent Skill ranking",
    limit: 10,
  });
  assert.equal(defaultSearchSelection.adapter.id, "configured_web_search", "A GitHub word in free text must not force a specialized adapter");
  assert.throws(
    () => selectWebResearchAdapter({ tavilyApiKey: "test-key" }, {
      researchSpec: {
        query: "rank repositories",
        sourceType: "repository",
        requiredFields: ["title", "url", "unregistered_business_metric"],
        sortBy: "stars",
        sortOrder: "desc",
        limit: 10,
      },
    }),
    (error) => error.code === "RESEARCH_TOOL_CONTRACT_UNSATISFIED",
    "Configured general search must not bypass an incompatible structured research contract",
  );
  const repositoryVerification = verifyMissionPlan(repositoryResearchPlan, {
    founderCommand: "GitHub今日前十热门Skill清单",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, makeData());
  assert.ok(
    !repositoryVerification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_NOT_READY" && issue.target === "web_research"),
    "A ready adapter that satisfies the research contract should pass capability verification",
  );
  const wrongLimitPlan = JSON.parse(JSON.stringify(repositoryResearchPlan));
  wrongLimitPlan.deliverables[0].outputLimit = 15;
  wrongLimitPlan.deliverables[0].researchSpec.limit = 15;
  const wrongLimitVerification = verifyMissionPlan(wrongLimitPlan, {
    founderCommand: "Research the top ten public repositories",
    profile: { email: { enabled: false }, deployment: { ready: false } },
  }, makeData());
  assert.ok(
    wrongLimitVerification.issues.some((issue) => issue.code === "EXPLICIT_OUTPUT_LIMIT_MISMATCH"),
    "Plan Verifier should reject research limits that contradict an explicit founder quantity",
  );

  const emailDocumentPlan = plan(
    {
      missionTitle: "Watermark Word and send email",
      missionType: "document_delivery",
      understanding: "Add a watermark to a Word file and send it by email.",
      ceoReply: "I will generate the watermarked document, verify it, and send it after SMTP is configured.",
      requiredCapabilities: ["document_office"],
      tasks: [
        task("Code Agent", "code", "Add watermark and create the document deliverable"),
        task("QA Agent", "qa", "Verify the document"),
        task("CS Agent", "cs", "Send the email"),
      ],
      deliverables: [
        {
          type: "docx",
          title: "Watermarked Word",
          ownerVisibleResult: "A watermarked Word document sent by email.",
          outputFormat: "docx",
          channel: "email",
          recipient: "customer@example.com",
          artifactId: "",
          sourceType: "document",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "把这个 Word 加水印并发给 customer@example.com",
  );
  assertBlocked(emailDocumentPlan, makeData(), "MISSING_SMTP_CONFIG");

  const missingRecipientPlan = plan(
    {
      missionTitle: "Send generated PDF",
      missionType: "document_delivery",
      understanding: "Send a PDF by email but no recipient was provided.",
      ceoReply: "I need a recipient before sending.",
      requiredCapabilities: ["document_office"],
      tasks: [
        task("Code Agent", "code", "Generate the PDF"),
        task("QA Agent", "qa", "Verify the PDF"),
        task("CS Agent", "cs", "Send the email"),
      ],
      deliverables: [
        {
          type: "pdf",
          title: "Generated PDF",
          ownerVisibleResult: "PDF sent by email.",
          outputFormat: "pdf",
          channel: "email",
          recipient: "",
          artifactId: "",
          sourceType: "document",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "把这个 PDF 通过邮件发出去",
  );
  assertBlocked(missingRecipientPlan, makeData(), "MISSING_RECIPIENT");

  const priceClauseData = makeData({
    profile: {
      integrations: {
        azure_document_intelligence: { enabled: true, mode: "mock", apiKey: "mock-azure-doc-intel", endpoint: "https://example.test/doc-intel" },
      },
    },
  });
  const priceClausePlan = plan(
    {
      missionTitle: "PDF price clause extraction",
      missionType: "document_extraction",
      understanding: "Read the uploaded PDF, extract every price clause, and deliver a traceable Markdown report.",
      ceoReply: "I will parse the PDF through document capabilities, extract price clauses with citations, and deliver Markdown.",
      requiredCapabilities: ["document_office", "azure_document_intelligence"],
      requiredTools: ["document_office", "azure_document_intelligence"],
      tasks: [
        task(
          "Code Agent",
          "code",
          "Parse the PDF and extract price clauses with citations",
          ["document_office", "azure_document_intelligence"],
        ),
        task("QA Agent", "qa", "Validate extraction coverage and citation traceability"),
      ],
      deliverables: [
        {
          type: "document",
          title: "price-clauses.md",
          ownerVisibleResult: "A Markdown report listing every extracted price clause with references.",
          outputFormat: "markdown",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "document_intelligence",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "Read this PDF, extract every price clause, and deliver Markdown.",
  );
  const priceClauseVerification = verifyMissionPlan(priceClausePlan, baseContext(priceClauseData, priceClausePlan.understanding), priceClauseData);
  assert.equal(priceClauseVerification.status, "ready", "configured PDF price clause extraction plan should pass verifier");
  for (const id of ["document_office", "azure_document_intelligence"]) {
    assert.ok(skillIdsFromMissionPlan(priceClausePlan).includes(id), `PDF price clause extraction should require ${id}`);
  }
  const priceClauseMission = { id: "mission_e2e_price_clause", title: priceClausePlan.missionTitle, founderInput: priceClausePlan.understanding };
  const priceClauseRuns = await executeMissionPlanCapabilityAdapters(priceClauseData, priceClauseMission, priceClausePlan, { mode: "mock" });
  assert.deepEqual(
    priceClauseRuns.map((run) => run.tool).sort(),
    ["skill:azure_document_intelligence:execute", "skill:document_office:execute"].sort(),
    "PDF price clause extraction E2E should execute document and Azure adapters",
  );
  assert.ok(priceClauseRuns.every((run) => run.status === "completed"), "PDF price clause extraction mock adapters should complete");
  assert.ok(
    priceClauseMission.skillExecutions.every((item) => item.plannedDeliverables?.some((deliverable) => deliverable.outputFormat === "markdown")),
    "PDF price clause extraction should retain Markdown deliverable audit data",
  );

  const appPlan = plan(
    {
      missionTitle: "Reviewable mini app",
      missionType: "app_build",
      understanding: "Build a customer-reviewable mini app.",
      ceoReply: "I will design, implement, validate, and prepare the handoff for the app.",
      requiredTools: ["webapp_testing"],
      tasks: [
        task("Design Agent", "design", "Design the app flow and screens"),
        task("Code Agent", "code", "Implement the local review app"),
        task("QA Agent", "qa", "Validate the app before launch", ["webapp_testing"]),
        task("CS Agent", "cs", "Prepare handoff notes and feedback loop"),
      ],
      deliverables: [
        {
          type: "web_app",
          title: "Reviewable mini app",
          ownerVisibleResult: "A runnable app that appears only after Design/Code/QA/Craft finish.",
          outputFormat: "web_app",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "生成一个可验收的小程序",
  );
  const appData = makeData();
  const appVerification = verifyMissionPlan(appPlan, baseContext(appData, appPlan.understanding), appData);
  assert.equal(appVerification.status, "ready", "complete app plan should pass verifier");
  assert.ok(
    skillIdsFromMissionPlan(appPlan).includes("webapp_testing"),
    "complete app plan should expose Web App QA testing capability to the executor",
  );
  const appSkillMission = { id: "mission_app_skill_e2e", title: appPlan.missionTitle, founderInput: appPlan.understanding };
  const appSkillRuns = await executeMissionPlanCapabilityAdapters(makeData(), appSkillMission, appPlan, { mode: "mock" });
  assert.ok(
    appSkillRuns.some((run) => run.tool === "skill:webapp_testing:execute" && run.status === "completed"),
    "complete app plan should execute Web App QA testing mock adapter",
  );
  const appMission = runMissionPipeline(createMissionShellFromPlan("生成一个可验收的小程序", appPlan), appData);
  const publicAppHandoffData = makeData({
    profile: {
      deployment: {
        enabled: true,
        preferredProvider: "cloudflare_runtime",
        host: "deploy.example.com",
        username: "deployer",
        remotePath: "/var/www/agent-delivery",
      },
      integrations: {
        cloudflare_runtime: { enabled: true, mode: "mock", apiKey: "mock-cf", accountId: "mock-account" },
        courier_notifications: { enabled: true, mode: "mock", apiKey: "mock-courier" },
      },
    },
  });
  const publicAppHandoffPlan = plan(
    {
      missionTitle: "Public app customer handoff",
      missionType: "app_creation",
      understanding: "Build a reviewable app, publish it publicly, and send the link to customer@example.com.",
      ceoReply: "I will coordinate Design, Code, QA, and Craft; after verification, Craft will prepare the customer notification with the public link.",
      requiredTools: ["cloudflare_runtime", "courier_notifications", "webapp_testing"],
      tasks: [
        task("Design Agent", "design", "Design the customer app"),
        task("Code Agent", "code", "Implement and package the customer app", ["cloudflare_runtime"]),
        task("QA Agent", "qa", "Validate the app before launch", ["webapp_testing"]),
        task("CS Agent", "cs", "Notify the customer with the public link", ["courier_notifications"]),
      ],
      deliverables: [
        {
          type: "web_app",
          title: "Customer review app",
          ownerVisibleResult: "A verified public app link and customer notification plan for customer@example.com.",
          outputFormat: "web_app",
          channel: "public",
          deploymentTarget: "cloudflare_runtime",
          recipient: "customer@example.com",
          artifactId: "",
          sourceType: "",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "deploy public app and send the link to customer@example.com",
  );
  const publicAppHandoffVerification = verifyMissionPlan(
    publicAppHandoffPlan,
    baseContext(publicAppHandoffData, publicAppHandoffPlan.understanding, "cloudflare_runtime"),
    publicAppHandoffData,
  );
  assert.equal(publicAppHandoffVerification.status, "ready", "public app handoff should pass when Cloudflare and Courier mocks are configured");
  const publicAppHandoffIds = skillIdsFromMissionPlan(publicAppHandoffPlan);
  for (const id of ["cloudflare_runtime", "courier_notifications", "webapp_testing"]) {
    assert.ok(publicAppHandoffIds.includes(id), `public app handoff should infer ${id}`);
  }
  const publicAppHandoffMission = { id: "mission_public_app_handoff", title: publicAppHandoffPlan.missionTitle, founderInput: publicAppHandoffPlan.understanding };
  const publicAppHandoffRuns = await executeMissionPlanCapabilityAdapters(publicAppHandoffData, publicAppHandoffMission, publicAppHandoffPlan, { mode: "mock" });
  assert.deepEqual(
    publicAppHandoffMission.skillExecutions.map((item) => item.skillId).sort(),
    ["cloudflare_runtime", "courier_notifications", "webapp_testing"].sort(),
    "public app handoff should execute deploy, notification, and browser QA skills",
  );
  assert.ok(publicAppHandoffRuns.every((run) => run.status === "completed"), "public app handoff mock skills should complete");
  assert.equal(appMission.workers.map((worker) => worker.role).join(" > "), "Design Agent > Code Agent > QA Agent > CS Agent", "app delivery should keep the full worker chain");
  assert.ok(appMission.designArtifact, "app E2E should create design artifact");
  assert.ok(appMission.codeArtifact && !appMission.codeArtifact.document, "app E2E should create app code artifact, not a document");
  assert.equal(appMission.qaArtifact?.deliveryValidation?.passed, false, "app E2E should block launch before Code writes real app files");
  const appOutputDir = appMission.qaArtifact.deliveryValidation.outputDir;
  fs.mkdirSync(appOutputDir, { recursive: true });
  fs.writeFileSync(
    path.join(appOutputDir, "index.html"),
    '<!doctype html><html><head><meta charset="utf-8"><title>Reviewable mini app</title><link rel="stylesheet" href="styles.css"></head><body><main><h1>Reviewable mini app</h1><button id="primary">Run</button><p id="result">Ready</p><script src="app.js"></script></main></body></html>',
    "utf8",
  );
  fs.writeFileSync(path.join(appOutputDir, "styles.css"), "body{font-family:sans-serif}main{max-width:720px;margin:40px auto}", "utf8");
  fs.writeFileSync(path.join(appOutputDir, "app.js"), "document.getElementById('primary').addEventListener('click',()=>{document.getElementById('result').textContent='Completed';});", "utf8");
  fs.writeFileSync(path.join(appOutputDir, "README.md"), "# Reviewable mini app\n\nDesign, Code, QA, and Craft handoff are required before launch.\n", "utf8");
  appData.missions.unshift(appMission);
  const rerunMission = runMissionPipeline(appMission, appData);
  assert.equal(rerunMission.qaArtifact?.deliveryValidation?.passed, true, "app E2E should pass QA after real app files exist");
  assert.ok(rerunMission.csArtifact, "app E2E should create Craft/CS handoff artifact after QA passes");

  const appWithoutCraftPlan = plan(
    {
      missionTitle: "Incomplete app plan",
      missionType: "app_build",
      understanding: "Build an app but forget Craft handoff.",
      ceoReply: "I will design, implement, and validate the app.",
      tasks: [
        task("Design Agent", "design", "Design the app"),
        task("Code Agent", "code", "Implement the app"),
        task("QA Agent", "qa", "Validate the app"),
      ],
      deliverables: [
        {
          type: "web_app",
          title: "Incomplete app",
          ownerVisibleResult: "A runnable app.",
          outputFormat: "web_app",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "生成一个可验收的小程序",
  );
  const appWithoutCraftVerification = verifyMissionPlan(appWithoutCraftPlan, baseContext(makeData(), appWithoutCraftPlan.understanding), makeData());
  assert.equal(
    appWithoutCraftVerification.status,
    "ready",
    "dynamic staffing should accept an app plan with a concrete producer and independent QA without forcing a fixed Craft carrier",
  );
  assert.ok(
    !appWithoutCraftVerification.issues.some((issue) => issue.code === "APP_WITHOUT_CRAFT"),
    "dynamic staffing must not reintroduce the retired four-carrier requirement",
  );

  const configuredData = makeData({
    profile: {
      integrations: {
        google_workspace: { enabled: true, mode: "mock", refreshToken: "mock-refresh-token" },
        gmail: { enabled: true, mode: "mock", refreshToken: "mock-refresh-token" },
        firecrawl_web_access: { enabled: true, mode: "mock", apiKey: "mock-firecrawl-key" },
      },
    },
  });
  installMarketplacePluginForWorkspace(configuredData, "gmail", "skill-platform-e2e-regression");
  const readyPlan = plan(
    {
      missionTitle: "Gmail and price signal report",
      missionType: "general_mission",
      understanding: "Monitor Gmail and web price changes, then create a Markdown report.",
      ceoReply: "I will run the connected capabilities and produce a Markdown report.",
      requiredCapabilities: ["google_workspace", "firecrawl_web_access", "document_office"],
      requiredTools: ["google_workspace", "firecrawl_web_access", "document_office"],
      tasks: [
        task(
          "Code Agent",
          "code",
          "Run connectors and produce Markdown",
          ["google_workspace", "firecrawl_web_access", "document_office"],
        ),
        task("QA Agent", "qa", "Validate citations and connector outputs"),
      ],
      deliverables: [
        {
          type: "markdown",
          title: "Daily signal report",
          ownerVisibleResult: "Markdown report with Gmail complaints and web price changes.",
          outputFormat: "markdown",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "gmail",
          watchRule: "Summarize complaints and page changes.",
          outputLimit: 5,
          cadence: { value: 1, unit: "day", timeOfDay: "08:00" },
          status: "planned",
        },
      ],
    },
    "读取 Gmail 和价格网页，生成 Markdown 报告",
  );
  const readyVerification = verifyMissionPlan(readyPlan, baseContext(configuredData, readyPlan.understanding), configuredData);
  assert.equal(
    readyVerification.status,
    "blocked",
    `mock credentials must not make an external provider production-ready: ${JSON.stringify(readyVerification.issues || [])}`,
  );
  assert.ok(
    readyVerification.issues.some((issue) => issue.code === "MARKETPLACE_PLUGIN_CONNECTION_REQUIRED" && issue.target === "gmail"),
    "installed Gmail should remain blocked until real provider preflight passes",
  );
  const mission = { id: "mission_e2e_ready", title: readyPlan.missionTitle, founderInput: readyPlan.understanding };
  const runs = await executeMissionPlanCapabilityAdapters(configuredData, mission, readyPlan, { mode: "mock" });
  assert.equal(runs.length, 3, `isolated E2E mock mode should execute three skill adapters: ${runs.map((run) => run.tool).join(", ")}`);
  assert.ok(runs.every((run) => run.status === "completed"), "isolated E2E mock adapters should complete");
  assert.ok(mission.skillExecutions?.length === 3, "mission should retain skill execution summaries");

  const launchData = makeData({
    profile: {
      contactEmail: "owner@example.com",
      deployment: { enabled: true, preferredProvider: "cloudflare_runtime" },
      notifications: {
        enabled: true,
        provider: "generic",
        webhookUrl: "https://example.com/notify",
        defaultRecipient: "owner@example.com",
      },
      integrations: {
        cloudflare_runtime: { enabled: true, mode: "mock", apiKey: "mock-cf", accountId: "mock-account" },
        remotion_video: { enabled: true, mode: "mock" },
        typefully_social: { enabled: true, mode: "mock", apiKey: "mock-typefully" },
        courier_notifications: { enabled: true, mode: "mock", apiKey: "mock-courier" },
        sentry_observability: { enabled: true, mode: "mock", apiKey: "mock-sentry", orgId: "mock-org" },
        better_auth_identity: { enabled: true, mode: "mock" },
        composio_external_apps: { enabled: true, mode: "mock", apiKey: "mock-composio" },
      },
    },
  });
  const launchPlan = plan(
    {
      missionTitle: "Product launch operating mission",
      missionType: "product_launch",
      understanding: "Generate a product explainer video, prepare public launch, schedule social posts, notify the owner, protect workspace permissions, and route production issues.",
      ceoReply: "I will coordinate the launch skills, generate the owner-visible artifacts, and keep each external action auditable.",
      requiredCapabilities: [
        "remotion_video",
        "cloudflare_runtime",
        "typefully_social",
        "courier_notifications",
        "sentry_observability",
        "better_auth_identity",
        "composio_external_apps",
      ],
      requiredTools: [
        "remotion_video",
        "cloudflare_runtime",
        "typefully_social",
        "courier_notifications",
        "sentry_observability",
        "better_auth_identity",
        "composio_external_apps",
      ],
      requiredPermissions: [
        {
          capabilityId: "better_auth_identity",
          permission: "integration:manage",
          role: "owner",
          requiresTwoFactor: false,
          reason: "Owner authorizes launch integrations.",
        },
      ],
      tasks: [
        task(
          "Code Agent",
          "code",
          "Generate video, deployment, identity, and external app action artifacts through registered capabilities",
          ["remotion_video", "cloudflare_runtime", "better_auth_identity", "composio_external_apps"],
        ),
        task(
          "QA Agent",
          "qa",
          "Validate all launch artifacts and keep external calls auditable",
          ["sentry_observability"],
        ),
        task(
          "CS Agent",
          "cs",
          "Prepare owner notification, social publishing plan, and production feedback loop",
          ["typefully_social", "courier_notifications"],
        ),
      ],
      deliverables: [
        {
          type: "video",
          title: "Product explainer video",
          ownerVisibleResult: "A product explainer video render task and artifact record.",
          outputFormat: "mp4",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "remotion_video",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
        {
          type: "deployment",
          title: "Public launch package",
          ownerVisibleResult: "A Cloudflare public launch package with worker and schedule plan.",
          outputFormat: "deployment_plan",
          channel: "public",
          deploymentTarget: "cloudflare_runtime",
          recipient: "",
          artifactId: "",
          sourceType: "cloudflare_runtime",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
        {
          type: "notification",
          title: "Owner launch notification",
          ownerVisibleResult: "A multi-channel launch notification plan with fallback.",
          outputFormat: "notification_plan",
          channel: "notification",
          recipient: "owner",
          artifactId: "",
          sourceType: "courier_notifications",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
        {
          type: "social_post",
          title: "Social launch posts",
          ownerVisibleResult: "A social publishing plan for the launch.",
          outputFormat: "social_plan",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "typefully_social",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "生成一个产品宣传视频，准备公网发布，排程社媒，并通知我",
  );
  const launchVerification = verifyMissionPlan(launchPlan, baseContext(launchData, launchPlan.understanding), launchData);
  assert.equal(launchVerification.status, "ready", "multi-skill launch MissionPlan should pass when mock capabilities are configured");
  const launchMission = { id: "mission_e2e_launch", title: launchPlan.missionTitle, founderInput: launchPlan.understanding };
  const launchRuns = await executeMissionPlanCapabilityAdapters(launchData, launchMission, launchPlan, { mode: "mock" });
  assert.equal(launchRuns.length, 7, "multi-skill launch E2E should execute seven skill adapters");
  assert.deepEqual(
    launchMission.skillExecutions.map((item) => item.skillId).sort(),
    [
      "cloudflare_runtime",
      "composio_external_apps",
      "courier_notifications",
      "better_auth_identity",
      "remotion_video",
      "sentry_observability",
      "typefully_social",
    ].sort(),
    "multi-skill launch E2E should retain every launch skill execution",
  );
  assert.ok(launchRuns.every((run) => run.status === "completed"), "multi-skill launch mock adapters should complete");

  const previousMission = {
    id: "mission_previous_app",
    title: "客户跟进小程序",
    founderInput: "做一个客户跟进小程序并发给 langwang2537@gmail.com",
    goal: "客户跟进小程序",
    delivery: { hasApp: true, appUrl: "/outputs/mission_previous_app/index.html" },
    codeArtifact: {
      title: "客户跟进小程序",
      filePlan: [{ file: "index.html" }],
    },
    csArtifact: {
      emailDelivery: {
        status: "completed",
        recipients: ["langwang2537@gmail.com"],
      },
    },
    createdAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
  };
  const followUpContext = buildCeoContextMemory(
    "把刚才的小程序链接发给刚刚那个邮箱",
    previousMission,
    makeData({ missions: [previousMission] }),
    "follow_up",
  );
  assert.ok(
    followUpContext.recipients.lastKnown.includes("langwang2537@gmail.com"),
    "context memory should resolve the previous recipient for follow-up commands",
  );
  assert.ok(
    followUpContext.currentArtifacts.some((artifact) => artifact.type === "app"),
    "context memory should expose the previous app artifact",
  );

  console.log("Skill platform E2E regression passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
