const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const JSZip = require("jszip");

const {
  buildFreshExternalAnswerPlan,
  buildFounderIntentDirectReplyPlan,
  buildSkillCapabilityRegistry,
  createMissionShellFromPlan,
  executeCeoCommand,
  executeMissionPlanCapabilityAdapters,
  executeSkillCapability,
  normalizeFounderIntent,
  normalizeMissionPlan,
  storeAttachmentBuffer,
} = require("../server");

const projectRoot = path.resolve(__dirname, "..");

function makeData(overrides = {}) {
  return {
    profile: {},
    messages: [],
    missions: [],
    tickets: [],
    knowledge: [],
    knowledgeDocuments: [],
    evalCases: [],
    evaluationCases: [],
    workflowRuns: [],
    workflowSteps: [],
    deployments: [],
    toolRuns: [],
    agentRuns: [],
    inboxItems: [],
    watchMissions: [],
    watchRuns: [],
    dataSources: [],
    attachments: [],
    documentSources: [],
    artifacts: [],
    ...overrides,
  };
}

function directReplyPlanned(prompt, ownerReply) {
  const missionPlan = buildFounderIntentDirectReplyPlan(prompt, {
    outcomeMode: "answer",
    executionMode: "none",
    userLanguage: "zh-CN",
    requestedOutcome: prompt,
    ownerReply,
    confidence: 0.99,
  });
  return { missionPlan, verification: missionPlan.verification };
}

function assertNoMojibake(value, label) {
  const text = typeof value === "string" ? value : JSON.stringify(value || "");
  const badPatterns = [
    /�/,
    /鑳|闄|鍙|鎺|鐩|涓|绋|浠|鍔|噺/,
    /<\/?(?:button|strong|span|div|h\d)\b/i,
    /escapeHtml\(/i,
  ];
  for (const pattern of badPatterns) {
    assert.equal(pattern.test(text), false, `${label} should not leak mojibake or raw HTML: ${pattern}`);
  }
}

function task(worker, stageKey, goal, requiredCapabilities = []) {
  return {
    worker,
    stageKey,
    goal,
    inputs: ["founder command"],
    expectedOutput: goal,
    acceptanceCriteria: ["Must produce a real artifact or a clear blocked reason", "No fake success"],
    dependsOn: [],
    reason: `${worker} owns this work.`,
    requiredCapabilities,
    accessPolicy: {
      dataClassifications: [],
      requiredPermissions: [],
      allowedToolIds: [...requiredCapabilities],
      deniedToolIds: [],
    },
  };
}

function plan(raw, prompt, context = {}) {
  return normalizeMissionPlan(
    {
      id: `plan_real_user_${Date.now()}`,
      missionTitle: "Real user demand regression",
      missionType: "general_delivery",
      understanding: prompt,
      ceoReply: "I will verify the request, execute real capabilities when available, and block instead of faking success when configuration is missing.",
      priority: "normal",
      shouldCreateNewMission: true,
      requiresUserInput: false,
      tasks: [],
      deliverables: [],
      ...raw,
    },
    prompt,
    context,
  );
}

async function writeDocxFixture(filePath) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    "</Types>",
  ].join(""));
  zip.file("_rels/.rels", [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    "</Relationships>",
  ].join(""));
  zip.file("word/document.xml", [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:body>",
    "<w:p><w:r><w:t>lamboo real document intelligence regression</w:t></w:r></w:p>",
    "<w:p><w:r><w:t>Owner request: summarize refund risk, order delay risk, and missing customer follow-up.</w:t></w:r></w:p>",
    "<w:p><w:r><w:t>Risk item: refund rate increased to 18 percent and three bad reviews were reported.</w:t></w:r></w:p>",
    "</w:body>",
    "</w:document>",
  ].join(""));
  fs.writeFileSync(filePath, await zip.generateAsync({ type: "nodebuffer" }));
}

function withClearedEnv(keys, fn) {
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  const restore = () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  return Promise.resolve()
    .then(fn)
    .finally(restore);
}

async function assertDirectCeoReply() {
  const data = makeData();
  const capabilityPrompt = "你好，你能做什么？";
  const capabilityReply = await executeCeoCommand(data, {
    prompt: capabilityPrompt,
    attachments: [],
    autoRun: true,
    plannedOverride: directReplyPlanned(
      capabilityPrompt,
      "我可以直接回答问题，也可以在你给出明确目标后组织调研、设计、开发和验收，并把真实结果交付给你。",
    ),
  });
  assert.equal(capabilityReply.commandMode, "direct_reply");
  assert.equal(capabilityReply.mission, null);
  assert.equal(capabilityReply.missionPlan.shouldCreateNewMission, false);
  assert.equal(capabilityReply.missionPlan.tasks.length, 0);
  assert.equal(data.missions.length, 0);
  assert.equal(data.agentRuns.length, 0);
  assert.equal(data.toolRuns.length, 0);
  assertNoMojibake(capabilityReply.ceoReply, "CEO capability reply");

  const modelPrompt = "你是什么模型？";
  const modelReply = await executeCeoCommand(data, {
    prompt: modelPrompt,
    attachments: [],
    autoRun: true,
    plannedOverride: directReplyPlanned(
      modelPrompt,
      "我是 lamboo 的 CEO Brain，当前由 deepseek / deepseek-v4-pro 提供模型能力。",
    ),
  });
  assert.match(modelReply.ceoReply, /deepseek-v4-pro|deepseek/i, "CEO model reply should report the configured DeepSeek brain");
  assert.equal(/claude/i.test(modelReply.ceoReply), false, "CEO model reply must not claim Claude when the configured brain is DeepSeek");
  assertNoMojibake(modelReply.ceoReply, "CEO model reply");
}

async function assertRealSvgGraphicDelivery() {
  const data = makeData();
  const prompt = "用 Jobs 给我设计一个可爱的茶杯卡通图标，输出 SVG 文件。";
  const missionPlan = plan({
    missionTitle: "可爱茶杯卡通图标",
    missionType: "visual_asset_generation",
    requiredCapabilities: ["image_generation"],
    tasks: [
      task("Design Agent", "design", "Define the cute teacup icon visual spec.", ["visual_asset_generation"]),
      task("Code Agent", "code", "Generate the SVG through the registered image_generation capability.", ["image_generation"]),
      task("QA Agent", "qa", "Verify that the SVG file exists, opens, and matches the requested format.", ["image_generation"]),
      task("Craft Agent", "cs", "Only describe the deliverable after QA proves it exists."),
    ],
    deliverables: [
      {
        type: "graphic",
        title: "可爱茶杯卡通图标",
        ownerVisibleResult: "SVG 图标文件",
        outputFormat: "svg",
        channel: "workspace",
        recipient: "founder",
        sourceType: "image_generation",
        requiredCapabilities: ["image_generation"],
        status: "planned",
      },
    ],
  }, prompt);
  const mission = createMissionShellFromPlan(prompt, missionPlan);
  const runs = await executeMissionPlanCapabilityAdapters(data, mission, missionPlan, { mode: "real", prompt });
  const imageRun = runs.find((run) => run.tool === "skill:image_generation:execute");
  assert.ok(imageRun, "graphic request should execute the generic image_generation capability");
  assert.equal(
    imageRun.status,
    "completed",
    `SVG generation must complete in real mode: ${JSON.stringify(imageRun.error || imageRun.output || {})}`,
  );
  assert.equal(imageRun.output.adapterMode, "real", "SVG generation must not use mock mode");
  assert.equal(imageRun.output.image?.provider, "local_svg", "SVG generation should use the deterministic local SVG renderer");
  const svgPath = imageRun.output.deliverableManifest?.artifactPath;
  assert.ok(svgPath && fs.existsSync(svgPath), "SVG artifact must exist on disk");
  assert.ok(fs.readFileSync(svgPath, "utf8").includes("<svg"), "SVG artifact must be a readable SVG file");
  assert.ok(imageRun.output.deliverableManifest?.manifestPath && fs.existsSync(imageRun.output.deliverableManifest.manifestPath), "deliverable manifest must exist");
  assert.equal(mission.delivery?.artifactHasGraphic, true, "mission delivery must expose a graphic artifact");
  assert.equal(mission.missionPlan.deliverables[0].status, "completed", "mission deliverable status must be completed after real artifact generation");
  assertNoMojibake(mission.codeArtifact?.summary, "graphic artifact summary");
}

async function assertExternalPlatformsBlockWithoutAuthorization() {
  const keys = [
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REFRESH_TOKEN",
    "GOOGLE_SERVICE_ACCOUNT_JSON",
    "COMPOSIO_API_KEY",
    "FIRECRAWL_API_KEY",
  ];
  await withClearedEnv(keys, async () => {
    const data = makeData();
    const registry = buildSkillCapabilityRegistry(data);
    const google = registry.find((item) => item.id === "google_workspace");
    assert.equal(google?.status, "needs_config", "Google Workspace should need authorization when credentials are absent");
    const run = await executeSkillCapability(data, "google_workspace", {
      action: "gmail_read",
      label: "read customer emails",
    }, { mode: "real" });
    assert.equal(run.toolRun.status, "blocked", "external platforms must block instead of faking real execution without authorization");
    assert.equal(run.toolRun.output.result, "real_execution_blocked_before_provider_call");
    assert.ok(run.toolRun.output.missingConfig?.length, "blocked platform run should expose missing configuration");
    assertNoMojibake(run.toolRun.error, "external platform blocked reason");
  });
}

async function assertWebResearchPolicy() {
  const searchKeys = ["BRAVE_SEARCH_API_KEY", "BING_SEARCH_API_KEY", "TAVILY_API_KEY", "SERPER_API_KEY", "WEB_RESEARCH_PROVIDER"];
  await withClearedEnv(searchKeys, async () => {
    const data = makeData();
    const blocked = await executeSkillCapability(data, "web_research", {
      action: "search",
      query: "latest CRM pricing",
    }, { mode: "real" });
    assert.equal(blocked.toolRun.status, "blocked", "web search without a provider must block");
    assert.equal(blocked.toolRun.output.result, "real_execution_blocked_before_provider_call");

    const unsafe = await executeSkillCapability(data, "web_research", {
      action: "fetch_url",
      urls: ["http://127.0.0.1:4179/internal"],
    }, { mode: "real" });
    assert.equal(unsafe.toolRun.status, "blocked", "web research must block private/local URL fetches");
    assert.equal(unsafe.toolRun.output.code, "REAL_ADAPTER_UNSAFE_URL");
  });
}

async function assertCurrentPublicFactUsesGenericResearch() {
  const data = makeData();
  const prompt = "日喀则桑珠孜区现在天气怎么样？";
  const founderIntent = normalizeFounderIntent({
    outcomeMode: "answer",
    executionMode: "none",
    userLanguage: "zh-CN",
    requestedOutcome: prompt,
    dataScope: "external",
    requestedDataSources: ["configured"],
    recurrenceExplicit: false,
    requiresExternalAction: false,
    requiresFreshExternalData: true,
    ownerReply: "我需要查询外部数据。",
    confidence: 0.99,
  }, prompt);
  const missionPlan = buildFreshExternalAnswerPlan(prompt, founderIntent, {
    founderCommand: prompt,
    founderIntent,
  }, data);
  const mission = createMissionShellFromPlan(prompt, missionPlan);
  const runs = await executeMissionPlanCapabilityAdapters(data, mission, missionPlan, {
    mode: "mock",
    prompt,
  });
  const researchRun = runs.find((run) => run.tool === "skill:web_research:execute");
  assert.ok(researchRun, "current public facts must execute the generic web_research capability");
  assert.equal(
    researchRun.status,
    "completed",
    `generic web research should complete in mock mode: ${JSON.stringify(researchRun.error || researchRun.output || {})}`,
  );
  assert.equal(mission.missionPlan.tasks.length, 0, "small factual lookups should not assemble an unnecessary Agent team");
  assert.equal(mission.status, "answered");
  assert.match(mission.ceoReply || "", /https?:\/\//, "the owner reply must include traceable source URLs");
  assert.equal(/未配置.{0,16}天气|无法提供实时/.test(mission.ceoReply || ""), false, "CEO must not invent a missing weather source after generic research succeeds");
  assert.equal(mission.missionPlan.deliverables[0]?.status, "completed");
  assert.ok(mission.researchArtifact?.citations?.length, "the lookup must retain audited research citations");
  assertNoMojibake(mission.ceoReply, "current public fact reply");
}

async function assertDocumentOfficeReadsRealUploadedDocument() {
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-real-user-document-"));
  const filePath = path.join(fixtureDir, "real-user-demand.docx");
  try {
    await writeDocxFixture(filePath);
    const data = makeData();
    const attachment = storeAttachmentBuffer(data, {
      buffer: fs.readFileSync(filePath),
      name: "real-user-demand.docx",
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      origin: "regression",
      source: "real_user_demand",
    });
    const result = await executeSkillCapability(data, "document_office", {
      action: "parse_document",
      attachmentId: attachment.id,
    }, { mode: "real" });
    assert.equal(result.toolRun.status, "completed", "document_office should parse an uploaded DOCX in real mode");
    assert.equal(result.toolRun.output.result, "document_parsed");
    assert.equal(result.toolRun.output.adapterMode, "real");
    assert.ok(result.toolRun.output.citations?.length, "document parser must return traceable citations");
    assert.match(result.toolRun.output.documentSource?.textPreview || "", /refund rate|lamboo/i, "document parser must read the actual document body");
    assertNoMojibake(result.toolRun.output.ownerVisibleSummary, "document parser summary");
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
}

async function main() {
  await assertDirectCeoReply();
  await assertRealSvgGraphicDelivery();
  await assertExternalPlatformsBlockWithoutAuthorization();
  await assertWebResearchPolicy();
  await assertCurrentPublicFactUsesGenericResearch();
  await assertDocumentOfficeReadsRealUploadedDocument();

  console.log("real-user-demand regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
