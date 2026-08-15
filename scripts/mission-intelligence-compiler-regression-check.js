const assert = require("node:assert/strict");

const {
  applyCompiledMissionPlan,
  compileMissionPlan,
  createContextEnvelope,
  projectRelevantTools,
  resolveConversationBoundary,
  routeModelRequest,
} = require("../packages/mission-compiler");
const { defaultPromptRegistry, renderRegisteredPrompt } = require("../packages/prompt-registry");
const { buildWorkerModelPayload, withModelGateway } = require("../server");

const PASTED_TOKEN_FIXTURE = ["vcp", "1234567890abcdefghijklmnop"].join("_");
const STORED_TOKEN_FIXTURE = ["vcp", "secret", "that", "must", "not", "escape"].join("_");

function runtimeTools() {
  return [
    { id: "web_research", name: "Web Research", provider: "tavily", status: "ready", capabilities: ["web_research", "source_discovery", "url_reading"], permissions: ["network_read"] },
    { id: "gmail_runtime", name: "Gmail", provider: "google", status: "ready", capabilities: ["email_read", "email_send"], permissions: ["email_read", "email_send"] },
    { id: "canva_runtime", name: "Canva", provider: "canva", status: "needs_config", capabilities: ["graphic_design", "design_export"] },
    { id: "payment_runtime", name: "Payment", provider: "alipay", status: "ready", capabilities: ["payment_write"] },
  ];
}

function testConversationBoundary() {
  const waitingMission = {
    id: "mission_waiting",
    status: "waiting_input",
    missionPlan: { requiresUserInput: true, missingInformation: ["是否部署"] },
  };
  const answer = resolveConversationBoundary({ founderCommand: "需要", currentMission: waitingMission, conversationMode: "continue_current" });
  assert.equal(answer.kind, "clarification_response");
  assert.equal(answer.shouldCreateNewMission, false);
  assert.equal(answer.relationToPrevious, "follow_up_clarification");

  const config = resolveConversationBoundary({
    founderCommand: "已经配置好了",
    currentMission: waitingMission,
    conversationMode: "continue_current",
    ownerInputContext: { kind: "capability_config", missionId: waitingMission.id, target: "vercel_runtime" },
  });
  assert.equal(config.kind, "configuration_response");
  assert.equal(config.shouldCreateNewMission, false);

  const fresh = resolveConversationBoundary({ founderCommand: "做一个新的库存看板", currentMission: waitingMission, conversationMode: "new_session" });
  assert.equal(fresh.kind, "new_mission");
  assert.equal(fresh.shouldCreateNewMission, true);
  return { answer: answer.kind, config: config.kind, fresh: fresh.kind };
}

function testToolProjection() {
  const research = projectRelevantTools({ availableTools: runtimeTools(), requiredCapabilities: ["web_research"] });
  assert.deepEqual(research.map((tool) => tool.id), ["web_research"]);
  const design = projectRelevantTools({ availableTools: runtimeTools(), requiredCapabilities: ["graphic_design"] });
  assert.equal(design.length, 0, "needs_config tools must not appear as executable runtime tools");
  const explicitConfig = projectRelevantTools({ availableTools: runtimeTools(), requiredToolIds: ["canva_runtime"] });
  assert.equal(explicitConfig[0].id, "canva_runtime", "an explicitly required blocked tool remains visible for exact configuration planning");
  assert(!research.some((tool) => tool.id === "payment_runtime"), "unrelated high-risk tools must never be exposed");
  return { research: research.map((tool) => tool.id), explicitConfig: explicitConfig.map((tool) => tool.id) };
}

function contextFixture() {
  const duplicateMission = { id: "mission_old", title: "旧任务", status: "done", summary: "x".repeat(9000) };
  return {
    mode: "follow_up",
    founderCommand: `请继续，并使用最新资料完成研究。${PASTED_TOKEN_FIXTURE}`,
    ownerInputContext: { kind: "mission_clarification", missionId: "mission_current", label: "补充信息" },
    sessionBoundary: resolveConversationBoundary({ founderCommand: "请继续", currentMission: { id: "mission_current", status: "waiting_input" }, conversationMode: "continue_current" }),
    founderIntent: { outcomeMode: "execute", executionMode: "one_time", requiresFreshExternalData: true, requestedDataSources: ["configured"] },
    runtimeClock: { localDateTime: "2026-08-14T12:00:00+08:00" },
    currentMission: { id: "mission_current", title: "当前研究", status: "waiting_input" },
    currentArtifacts: [],
    recentMissions: [duplicateMission, duplicateMission, ...Array.from({ length: 40 }, (_, index) => ({ id: `m_${index}`, title: `任务 ${index}` }))],
    artifacts: Array.from({ length: 30 }, (_, index) => ({ id: `a_${index}`, title: `产物 ${index}`, content: "a".repeat(5000) })),
    profile: { ownerName: "老板", integrations: { vercel_runtime: { accessToken: STORED_TOKEN_FIXTURE } } },
    industryPack: { id: "commerce", editionName: "Lamboo Commerce" },
    configurationStatus: {},
    dataSources: [],
    organization: { version: "organization.v3", roles: Array.from({ length: 19 }, (_, index) => ({ id: `role_${index}`, capabilities: [`cap_${index}`] })) },
    skillCapabilities: runtimeTools(),
    accountControl: { subscription: { plan: "pro", remainingTokens: 100000 } },
    billingGateway: { status: "ready" },
    executionPolicy: { plannerRule: "MissionPlan first" },
  };
}

function testContextEnvelope() {
  const envelope = createContextEnvelope(contextFixture(), { budgets: { turn: 4000, mission: 5000, workspace: 6000, runtime: 7000, total: 18000 } });
  assert.equal(envelope.protocol, "lamboo.context-envelope.v1");
  assert.equal(envelope.layers.mission.currentMission.id, "mission_current");
  assert.deepEqual(envelope.runtimeToolProjection.map((tool) => tool.id), ["web_research"]);
  assert(!Object.prototype.hasOwnProperty.call(envelope.modelContext, "skillCapabilities"));
  assert(!Object.prototype.hasOwnProperty.call(envelope.modelContext, "pluginMarketplace"));
  assert(envelope.metrics.total.usedCharacters <= envelope.metrics.total.budgetCharacters);
  const serialized = JSON.stringify(envelope);
  assert(!serialized.includes(PASTED_TOKEN_FIXTURE));
  assert(!serialized.includes(STORED_TOKEN_FIXTURE));
  assert(serialized.includes("<redacted>") || serialized.includes("<configured>"));
  return { digest: envelope.digest, characters: envelope.metrics.total.usedCharacters, tools: envelope.runtimeToolProjection.map((tool) => tool.id) };
}

function testCompilerAndWorkerProjection() {
  const plan = {
    id: "plan_compiler",
    provider: "deepseek",
    requiredCapabilities: ["web_research", "artifact_validation"],
    requiredTools: ["web_research"],
    executionBudget: { maxTokens: 28000, maxDurationMs: 180000 },
    tasks: [
      {
        id: "research",
        roleId: "research_analyst",
        assignedAgentId: "employee_research_analyst",
        specialization: "research_analyst",
        requiredCapabilities: ["web_research", "source_analysis"],
        budget: { estimatedTokens: 5000, maxTokens: 7000, maxDurationMs: 60000 },
        accessPolicy: { allowedToolIds: ["web_research"], deniedToolIds: ["payment_runtime"] },
      },
      {
        id: "qa",
        roleId: "quality_engineer",
        assignedAgentId: "employee_quality_engineer",
        specialization: "quality_engineer",
        requiredCapabilities: ["artifact_validation", "evidence_validation"],
        budget: { estimatedTokens: 4000, maxTokens: 6000 },
        accessPolicy: { allowedToolIds: [] },
      },
    ],
  };
  const compilation = compileMissionPlan(plan, contextFixture(), { generatedAt: "2026-08-14T00:00:00.000Z" });
  const compiledPlan = applyCompiledMissionPlan(plan, compilation);
  assert.equal(compilation.protocol, "lamboo.mission-compiler.v1");
  assert.equal(compilation.tasks[0].employeeId, "employee_research_analyst");
  assert.deepEqual(compilation.tasks[0].toolProjection.map((tool) => tool.id), ["web_research"]);
  assert.equal(compilation.tasks[1].prompt.id, "worker.qa");
  assert.equal(compilation.tasks[1].modelRoute.tier, "deep");
  assert.equal(compiledPlan.tasks[0].executionProfile.compilerDigest, compilation.digest);

  const workerPayload = buildWorkerModelPayload("universal", {
    id: "mission_compiler",
    workPackageContext: {
      executionProtocol: "universal-agent.v1",
      specialization: "research_analyst",
      executionProfile: compiledPlan.tasks[0].executionProfile,
    },
  }, {});
  assert.deepEqual(workerPayload.runtimeToolProjection.map((tool) => tool.id), ["web_research"]);
  assert.equal(workerPayload.promptRef.id, "worker.universal");
  assert.equal(workerPayload.modelRoute.tier, "balanced");
  return { compilerDigest: compilation.digest, researchTools: compilation.tasks[0].toolProjection.map((tool) => tool.id), qaRoute: compilation.tasks[1].modelRoute.tier };
}

function testPromptRegistryAndRouting() {
  const catalog = defaultPromptRegistry.catalog();
  assert(catalog.length >= 7);
  assert(catalog.every((prompt) => prompt.version && prompt.digest && prompt.characters > 20));
  const rendered = renderRegisteredPrompt("ceo.mission_plan");
  assert.equal(rendered.promptVersion, "3.0.0");
  assert.match(rendered.text, /smallest complete MissionPlan/);
  assert.equal(routeModelRequest({ purpose: "founder_intent" }).tier, "fast");
  assert.equal(routeModelRequest({ purpose: "mission_plan", complexity: "medium" }).tier, "balanced");
  assert.equal(routeModelRequest({ purpose: "mission_plan_critique" }).tier, "deep");
  return { prompts: catalog.length, plannerVersion: rendered.promptVersion };
}

async function testGatewayAudit() {
  const data = { tenant: { name: "Compiler Test" }, profile: { ownerName: "Owner" }, hybrid: { subscription: { plan: "free", monthlyTokens: 1000, seats: 1 }, usage: { monthlyTokensUsed: 0 } } };
  const prompt = renderRegisteredPrompt("ceo.founder_intent");
  const result = await withModelGateway(data, {
    provider: "deepseek",
    model: "deepseek-chat",
    label: "founder_intent",
    reason: "founder_intent",
    estimatedTokens: 120,
    promptRef: { id: prompt.promptId, version: prompt.promptVersion, digest: prompt.promptDigest },
  }, async () => ({ outcomeMode: "answer" }), {
    env: { MODEL_GATEWAY_ENFORCEMENT: "advisory", APP_DEVICE_ID: "mission-compiler-test", APP_DEVICE_NAME: "Mission Compiler Test", DESKTOP_RUNTIME: "1" },
  });
  assert.equal(result.outcomeMode, "answer");
  assert.equal(data.modelGateway.calls[0].routeTier, "fast");
  assert.equal(data.modelGateway.calls[0].promptRef.id, "ceo.founder_intent");
  assert(data.modelGateway.calls[0].targetLatencyMs > 0);
  return { route: data.modelGateway.calls[0].routeTier, prompt: data.modelGateway.calls[0].promptRef.id };
}

(async () => {
  const result = {
    boundary: testConversationBoundary(),
    tools: testToolProjection(),
    context: testContextEnvelope(),
    compilation: testCompilerAndWorkerProjection(),
    prompts: testPromptRegistryAndRouting(),
    gateway: await testGatewayAudit(),
  };
  console.log(JSON.stringify({ status: "passed", ...result }, null, 2));
})().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
