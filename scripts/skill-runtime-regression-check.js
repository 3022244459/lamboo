const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");

const {
  buildCatalogFromManifests,
  buildCapabilityGapReport: buildRawCapabilityGapReport,
  buildSkillMarketplaceIndex,
  buildSkillSecurityReview,
  auditInstalledSkillProductionReadiness,
  buildWebResearchPlan,
  createCapabilityAcquisitionPlan: createRawCapabilityAcquisitionPlan,
  createSkillInstallApprovalRequest,
  executeCapabilityAcquisition: executeRawCapabilityAcquisition,
  executeIsolatedSkillInstall,
  installExternalSkillManifest,
  loadSkillManifests,
  rollbackSkillInstall,
  resolveCapabilitySources: resolveRawCapabilitySources,
  runSkillManifestSmokeTest,
  validateSkillMarketplaceEntry,
  validateSkillInstallApproval,
  validateRealInstallExecutionApproval,
  validateSkillRuntimePolicy,
} = require("../packages/skill-runtime");

const {
  buildCeoContextMemory,
  buildCapabilityGapReport,
  buildSkillCapabilityRegistry,
  buildSkillCapabilitiesForClient,
  buildSkillCapabilitiesForModel,
  createSkillInstallApproval,
  approveSkillInstall,
  executeCapabilityAcquisitionLifecycle,
  executeIsolatedSkillRuntimeInstall,
  executeMissionPlanCapabilityAdapters,
  createCapabilityAcquisitionPlan,
  executeSkillCapability,
  normalizeMissionPlan,
  resolveCapabilitySourcesForMission,
  skillIdsFromMissionPlan,
  testSkillCapability,
  validateSkillCapability,
  verifyMissionPlan,
} = require("../server");

function makeData() {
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
  };
}

async function main() {
  const projectRoot = path.join(__dirname, "..");
  const serverSource = fs.readFileSync(path.join(projectRoot, "server.js"), "utf8");
  const searchEnvKeys = ["BRAVE_SEARCH_API_KEY", "BING_SEARCH_API_KEY", "TAVILY_API_KEY", "SERPER_API_KEY", "WEB_RESEARCH_PROVIDER"];
  const savedSearchEnv = Object.fromEntries(searchEnvKeys.map((key) => [key, process.env[key]]));
  for (const key of searchEnvKeys) delete process.env[key];
  assert.ok(
    serverSource.includes("https://api.search.brave.com/res/v1/web/search?${params.toString()}"),
    "Brave web_research adapter should build a valid query URL",
  );
  assert.ok(
    !serverSource.includes("web/search?\"${params.toString()}"),
    "Brave web_research adapter must not include a stray quote before query params",
  );
  assert.ok(
    serverSource.includes("https://api.bing.microsoft.com/v7.0/search?${params.toString()}"),
    "Bing web_research adapter should build a valid query URL",
  );
  assert.ok(
    !serverSource.includes("v7.0/search?\"${params.toString()}"),
    "Bing web_research adapter must not include a stray quote before query params",
  );
  assert.ok(
    serverSource.includes("match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i)"),
    "URL fetch title extraction should parse normal HTML title tags",
  );
  assert.ok(
    !serverSource.includes("([\\s\\S]*?\")<\\/title>"),
    "URL fetch title extraction must not require a stray quote before </title>",
  );
  assert.ok(
    serverSource.includes("function bufferHasPngSignature"),
    "image_generation real adapter should verify PNG magic bytes before delivery",
  );
  assert.ok(
    serverSource.includes("REAL_ADAPTER_INVALID_OUTPUT"),
    "image_generation real adapter should block non-image or invalid image provider output",
  );
  assert.ok(
    serverSource.includes("function buildImageGenerationUsageAudit"),
    "image_generation real adapter should produce auditable provider usage and cost fields",
  );
  assert.ok(
    serverSource.includes("function buildImageGenerationProviderHealth"),
    "image_generation real adapter should expose provider health and SLA caveats",
  );
  assert.ok(
    serverSource.includes("Free public provider, no commercial SLA"),
    "free image providers must not be represented as commercial SLA",
  );
  assert.ok(
    serverSource.includes("function webResearchProviderConfigState"),
    "web_research should have a dedicated provider configuration state helper",
  );
  assert.ok(
    serverSource.includes("provider_smoke_test"),
    "web_research real test should contact the configured search provider instead of only doing local preflight",
  );
  assert.ok(
    serverSource.includes("function buildWebResearchUsageAudit"),
    "web_research real adapter should produce auditable provider usage and cost fields",
  );
  assert.ok(
    serverSource.includes("providerHealth"),
    "web_research real adapter should expose provider health in execution output",
  );

  const manifestCatalog = buildCatalogFromManifests({ rootDir: path.join(projectRoot, "skills") });
  assert.ok(manifestCatalog.some((item) => item.id === "image_generation"), "skill runtime should load image_generation manifest");
  assert.ok(manifestCatalog.some((item) => item.id === "web_research"), "skill runtime should load web_research manifest");

  const data = makeData();
  const registry = buildSkillCapabilityRegistry(data);
  const imageCapability = registry.find((item) => item.id === "image_generation");
  assert.ok(imageCapability, "server registry should expose manifest skill image_generation");
  assert.equal(imageCapability.status, "ready", "config-free manifest skill should be ready");
  assert.equal(imageCapability.isManifestSkill, true, "manifest skill should be marked as manifest-backed");
  assert.ok(imageCapability.capabilities.includes("prompt to image"), "manifest skill capabilities should be preserved");

  const imagePlan = normalizeMissionPlan(
    {
      missionTitle: "Cartoon teacup icon",
      missionType: "visual_asset_generation",
      understanding: "Create a cute teacup cartoon icon as an owner-visible image asset.",
      ceoReply: "I will generate a real image asset and verify the output file.",
      requiredCapabilities: ["image generation"],
      tasks: [
        { stageKey: "design", worker: "Design Agent", goal: "Define the icon visual direction." },
        { stageKey: "code", worker: "Code Agent", goal: "Generate the image artifact through the registered image capability." },
        { stageKey: "qa", worker: "QA Agent", goal: "Verify the file exists and format matches the manifest." },
      ],
      deliverables: [
        {
          type: "image",
          title: "Cute teacup icon",
          outputFormat: "png",
          ownerVisibleResult: "A downloadable PNG image asset.",
          requiredCapabilities: ["image_generation"],
        },
      ],
    },
    "Use Jobs to design a cute cartoon teacup icon.",
    {},
  );
  const imageSkillIds = skillIdsFromMissionPlan(imagePlan);
  assert.ok(imageSkillIds.includes("image_generation"), "image deliverables should infer image_generation capability");
  const imageVerification = verifyMissionPlan(imagePlan, buildCeoContextMemory("", null, data), data);
  assert.ok(
    !imageVerification.issues.some((issue) => issue.code === "UNKNOWN_SKILL_CAPABILITY" || issue.target === "image_generation"),
    "registered image_generation skill should not be treated as unknown or blocked",
  );

  const mockTest = await testSkillCapability(data, "image_generation", { mode: "mock" });
  assert.equal(mockTest.toolRun.status, "completed", "image_generation mock test should complete");
  const mockExecute = await executeSkillCapability(data, "image_generation", {
    prompt: "A friendly teacup cartoon icon",
    outputFormat: "png",
  }, { mode: "mock" });
  assert.equal(mockExecute.toolRun.status, "completed", "image_generation mock execute should complete");
  assert.equal(mockExecute.toolRun.output.image.status, "generated", "image_generation mock should return generated image status");
  const mockValidate = validateSkillCapability(data, "image_generation", { mode: "mock" });
  assert.equal(mockValidate.validation.status, "ready", "image_generation mock validation should be ready");

  const webCapability = registry.find((item) => item.id === "web_research");
  assert.ok(webCapability, "server registry should expose manifest skill web_research");
  assert.equal(webCapability.status, "needs_config", "web_research search should require a configured legal provider");
  assert.equal(webCapability.urlFetchAvailable, true, "web_research should still declare direct public URL fetch availability");
  assert.equal(webCapability.searchProviderConfigured, false, "web_research should expose missing search provider state");
  assert.ok(webCapability.capabilities.includes("web search"), "web_research manifest should preserve web search capability");
  assert.ok(
    buildSkillCapabilitiesForModel(data).some((item) => item.id === "web_research"),
    "CEO model context should see server-owned web_research capability",
  );
  assert.ok(
    !buildSkillCapabilitiesForClient(data).some((item) => item.id === "web_research"),
    "client integration center should hide server-owned web_research capability",
  );
  const webPlan = normalizeMissionPlan(
    {
      missionTitle: "Research current SaaS pricing pages",
      missionType: "web_research",
      understanding: "Search the web and return cited sources before CEO makes a recommendation.",
      ceoReply: "I will research current public sources and cite them.",
      requiredCapabilities: ["web research"],
      tasks: [
        { stageKey: "code", worker: "Code Agent", goal: "Run the registered web research capability." },
        { stageKey: "qa", worker: "QA Agent", goal: "Verify citations are URLs and the result is traceable." },
      ],
      deliverables: [
        {
          type: "research_brief",
          title: "Current SaaS pricing research",
          outputFormat: "citation_report",
          requiredCapabilities: ["web_research"],
        },
      ],
    },
    "Search current SaaS pricing examples and cite sources.",
    {},
  );
  const webSkillIds = skillIdsFromMissionPlan(webPlan);
  assert.ok(webSkillIds.includes("web_research"), "web research deliverables should infer web_research capability");
  const webVerification = verifyMissionPlan(webPlan, buildCeoContextMemory("", null, data), data);
  assert.ok(
    !webVerification.issues.some((issue) => issue.code === "UNKNOWN_SKILL_CAPABILITY"),
    "registered web_research skill should not be treated as unknown",
  );
  const webMockExecute = await executeSkillCapability(data, "web_research", {
    query: "AI-native delivery workbench",
  }, { mode: "mock" });
  assert.equal(webMockExecute.toolRun.status, "completed", "web_research mock execute should complete");
  assert.ok(webMockExecute.toolRun.output.researchPlan?.providerPolicy?.modelProviderIsNotSearchProvider, "web_research should expose that LLM provider is not a search provider");
  assert.equal(webMockExecute.toolRun.output.researchPlan.requiredCapability, "web_research", "web_research should expose its plan capability");
  assert.ok(webMockExecute.toolRun.output.research.citations.length >= 2, "web_research mock should return citations");
  const directResearchPlan = buildWebResearchPlan({
    capability: "three_d_model_generation",
    missionPlan: webPlan,
    query: "3D model generation agent skill",
    urls: ["https://developer.example.com/docs/models"],
  });
  assert.equal(directResearchPlan.safety.blockLocalhost, true, "web research plan should block localhost targets");
  assert.equal(directResearchPlan.providerPolicy.searchRequiresConfiguredProvider, true, "web search should require a configured legal provider");
  for (const key of searchEnvKeys) delete process.env[key];
  const realSearchTestWithoutConfig = await testSkillCapability(data, "web_research", { mode: "real" });
  assert.equal(realSearchTestWithoutConfig.toolRun.status, "blocked", "web_research real connection test must block without a search provider");
  assert.equal(realSearchTestWithoutConfig.toolRun.output.code, "REAL_ADAPTER_CONFIG_REQUIRED", "web_research test should expose missing provider configuration");
  const realSearchWithoutConfig = await executeSkillCapability(data, "web_research", {
    query: "AI-native delivery workbench",
  }, { mode: "real" });
  assert.equal(realSearchWithoutConfig.toolRun.status, "blocked", "real web search must block when no legal search provider is configured");
  assert.equal(realSearchWithoutConfig.toolRun.output.code, "REAL_ADAPTER_CONFIG_REQUIRED", "web search block should name missing provider configuration");
  const unsafeUrlFetch = await executeSkillCapability(data, "web_research", {
    url: "http://127.0.0.1:4179/api/state",
  }, { mode: "real" });
  assert.equal(unsafeUrlFetch.toolRun.status, "blocked", "web_research URL fetch must block localhost/private-network targets");
  assert.equal(unsafeUrlFetch.toolRun.output.code, "REAL_ADAPTER_UNSAFE_URL", "unsafe URL fetch should return explicit safety code");
  const dataWithConfiguredSearch = makeData();
  dataWithConfiguredSearch.profile = {
    integrations: {
      web_research: {
        enabled: true,
        mode: "real",
        provider: "brave",
        apiKey: "test_key_not_called_by_registry",
      },
    },
  };
  const configuredWebCapability = buildSkillCapabilityRegistry(dataWithConfiguredSearch).find((item) => item.id === "web_research");
  assert.equal(configuredWebCapability.status, "ready", "profile-configured web_research provider should make search capability ready");
  assert.equal(configuredWebCapability.searchProvider, "brave", "profile-configured web_research should preserve selected provider");
  for (const key of searchEnvKeys) {
    if (savedSearchEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedSearchEnv[key];
  }

  const researchChainedPlan = normalizeMissionPlan(
    {
      missionTitle: "Research first visual asset mission",
      missionType: "visual_asset_generation",
      understanding: "Search sources for current visual references before generating a reusable graphic.",
      ceoReply: "I will research sources first, then generate the asset.",
      requiredCapabilities: ["image_generation", "web_research"],
      requiredTools: ["image_generation", "web_research"],
      tasks: [
        {
          stageKey: "code",
          worker: "Code Agent",
          goal: "Research references, then generate the image through registered capabilities.",
          requiredCapabilities: ["web_research", "image_generation"],
          accessPolicy: {
            allowedToolIds: ["web_research", "image_generation"],
            deniedToolIds: [],
            requiredPermissions: [],
            dataClassifications: [],
          },
        },
        {
          stageKey: "qa",
          worker: "QA Agent",
          goal: "Verify citations and generated artifact manifest.",
        },
      ],
      deliverables: [
        {
          type: "research_brief",
          title: "Visual references",
          outputFormat: "citation_report",
          requiredCapabilities: ["web_research"],
        },
        {
          type: "image",
          title: "Referenced visual asset",
          outputFormat: "png",
          requiredCapabilities: ["image_generation"],
        },
      ],
    },
    "Search current visual references and generate a simple image.",
    {},
  );
  const researchChainedData = makeData();
  const researchChainedMission = {
    id: `mission_research_chain_${Date.now()}`,
    title: "Research-first skill execution",
    founderInput: "Search current visual references and generate a simple image.",
  };
  const researchChainedRuns = await executeMissionPlanCapabilityAdapters(
    researchChainedData,
    researchChainedMission,
    researchChainedPlan,
    { mode: "mock" },
  );
  assert.equal(
    researchChainedRuns[0]?.tool,
    "skill:web_research:execute",
    "Mission executor should run web_research before downstream skills",
  );
  const imageRunAfterResearch = researchChainedRuns.find((run) => run.tool === "skill:image_generation:execute");
  assert.ok(
    imageRunAfterResearch?.input?.payload?.researchContext?.citations?.length >= 1,
    "Downstream skill payload should receive web research citations",
  );
  assert.ok(
    researchChainedMission.researchArtifact?.citations?.length >= 1,
    "Mission should retain web research artifact for CEO/QA/UI",
  );
  assert.ok(
    (researchChainedMission.missionPlan?.deliverables || []).some((item) => item.type === "research_brief" && item.status === "completed"),
    "Research deliverable should be marked completed after web_research run",
  );

  const unknownPlan = normalizeMissionPlan(
    {
      missionTitle: "Unknown 3D model export",
      missionType: "asset_generation",
      understanding: "Create a GLB 3D model, but no such capability is registered yet.",
      ceoReply: "I need to acquire the missing 3D model capability before execution.",
      requiredCapabilities: ["three_d_model_generation"],
      requiredTools: ["three_d_model_generation"],
      deliverables: [
        {
          type: "glb_model",
          title: "3D model",
          outputFormat: "glb",
          ownerVisibleResult: "A downloadable GLB model.",
          requiredCapabilities: ["three_d_model_generation"],
        },
      ],
    },
    "Generate a 3D product model.",
    {},
  );
  const gap = buildCapabilityGapReport(unknownPlan, registry);
  assert.equal(gap.status, "missing_capability", "unknown capability should produce a capability gap report");
  assert.ok(gap.missing.includes("three_d_model_generation"), "gap report should name the missing capability");
  const rawGap = buildRawCapabilityGapReport(unknownPlan, registry);
  assert.deepEqual(rawGap.missing, gap.missing, "server and raw runtime gap reports should agree");

  const acquisition = createCapabilityAcquisitionPlan({
    missionPlan: unknownPlan,
    missingCapabilities: gap.missing,
    registry,
  });
  assert.equal(acquisition.missionType, "capability_acquisition", "missing capability should create acquisition plan");
  assert.ok(acquisition.tasks.some((task) => task.worker === "Code Agent"), "acquisition plan should assign Code Agent");
  assert.ok(acquisition.tasks.some((task) => task.worker === "QA Agent"), "acquisition plan should assign QA Agent");
  assert.ok(
    acquisition.tasks.every((task) => !/pdf|miniapp|watch|icon/i.test(task.goal)),
    "acquisition plan should not create a business-specific handler",
  );
  const rawAcquisition = createRawCapabilityAcquisitionPlan({
    missionPlan: unknownPlan,
    missingCapabilities: gap.missing,
    registry,
  });
  assert.equal(rawAcquisition.missionType, acquisition.missionType, "server and raw runtime acquisition plans should agree");

  const rawSourceResolution = resolveRawCapabilitySources({
    capability: "three_d_model_generation",
    missionPlan: unknownPlan,
    webResearchResult: {
      research: {
        sources: [
          {
            title: "Example GitHub 3D model agent skill",
            url: "https://github.com/example/three-d-model-agent-skill",
            snippet: "Reusable 3D model generation adapter.",
          },
          {
            title: "Example official 3D API docs",
            url: "https://developer.example.com/docs/3d-generation",
            snippet: "Official API documentation for 3D generation.",
          },
        ],
      },
    },
  });
  assert.equal(rawSourceResolution.status, "resolved", "source resolver should use web research results");
  assert.ok(rawSourceResolution.query.includes("Three D Model Generation"), "source resolver should create a readable search query");
  assert.ok(
    rawSourceResolution.candidates.some((candidate) => candidate.sourceType === "github_repo" && candidate.requiresApproval),
    "GitHub source candidates should require approval",
  );
  assert.ok(
    rawSourceResolution.candidates.some((candidate) => candidate.sourceType === "official_docs" && !candidate.requiresApproval),
    "Official docs candidates should be read-only adapter-authoring sources",
  );

  const serverSourceResolution = await resolveCapabilitySourcesForMission(data, {
    missionPlan: unknownPlan,
    missingCapabilities: ["three_d_model_generation"],
    researchMode: "mock",
  });
  assert.equal(serverSourceResolution.toolRun.status, "completed", "server source resolver should complete with mock web research");
  assert.equal(serverSourceResolution.toolRun.input.researchMode, "mock", "source resolver should preserve selected research mode");
  assert.ok(serverSourceResolution.toolRun.output.researchRequests[0]?.providerPolicy?.modelProviderIsNotSearchProvider, "source resolver should not treat DeepSeek as a search provider");
  assert.equal(serverSourceResolution.resolutions.length, 1, "server source resolver should resolve requested missing capability");
  assert.ok(
    serverSourceResolution.resolutions[0].candidates.length > 1,
    "server source resolver should include web-research-backed candidates",
  );
  const envBeforeBlockedSourceResolution = Object.fromEntries(searchEnvKeys.map((key) => [key, process.env[key]]));
  for (const key of searchEnvKeys) delete process.env[key];
  const blockedSourceResolution = await resolveCapabilitySourcesForMission(makeData(), {
    missionPlan: unknownPlan,
    missingCapabilities: ["three_d_model_generation"],
  });
  assert.equal(blockedSourceResolution.toolRun.status, "blocked", "source resolver should block by default when no real web provider is configured");
  assert.equal(blockedSourceResolution.toolRun.input.researchMode, "blocked", "source resolver should not silently downgrade to mock mode");
  assert.equal(
    blockedSourceResolution.toolRun.output.code,
    "WEB_RESEARCH_PROVIDER_REQUIRED_FOR_SOURCE_DISCOVERY",
    "blocked source discovery should identify the missing real search provider",
  );
  for (const key of searchEnvKeys) {
    if (envBeforeBlockedSourceResolution[key] === undefined) delete process.env[key];
    else process.env[key] = envBeforeBlockedSourceResolution[key];
  }

  const installRoot = path.join(projectRoot, "tmp", `skill-runtime-${Date.now()}`);
  assert.ok(
    path.resolve(installRoot).startsWith(path.resolve(projectRoot, "tmp") + path.sep),
    "regression cleanup root must stay inside project tmp directory",
  );
  fs.mkdirSync(installRoot, { recursive: true });

  const marketplaceReady = validateSkillMarketplaceEntry({
    id: "visual_asset_generation",
    name: "Visual Asset Generation",
    provider: "first-party",
    category: "media",
    capabilities: ["visual_asset_generation", "image_generation"],
    adapterModes: ["mock", "real"],
    actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest", files: ["png", "svg"] },
    source: { type: "api_provider", docsUrl: "https://example.com/docs" },
  });
  assert.equal(marketplaceReady.status, "ready", "valid marketplace entry should pass protocol validation");
  const marketplaceBlocked = validateSkillMarketplaceEntry({
    id: "birthday_pdf_handler",
    name: "Birthday PDF Handler",
    capabilities: ["birthday_pdf_handler"],
    adapterModes: ["real"],
    actions: { execute: "skill:execute" },
    source: { type: "npm_package", packageName: "@example/birthday", version: "latest" },
  });
  assert.equal(marketplaceBlocked.status, "blocked", "business-specific and unpinned marketplace entries should be blocked");
  assert.ok(
    marketplaceBlocked.issues.some((issue) => issue.code === "BUSINESS_SPECIFIC_HANDLER_FORBIDDEN"),
    "marketplace should reject request-specific handlers",
  );
  assert.ok(
    marketplaceBlocked.issues.some((issue) => issue.code === "MARKETPLACE_NPM_VERSION_PIN_REQUIRED"),
    "marketplace should require exact npm version pinning",
  );
  const marketplaceIndex = buildSkillMarketplaceIndex({
    entries: [marketplaceReady.entry, marketplaceBlocked.entry],
    registry,
  });
  assert.equal(marketplaceIndex.summary.total, 2, "marketplace index should summarize registered entries");
  assert.equal(marketplaceIndex.summary.blocked, 1, "marketplace index should preserve blocked entries for operator review");
  const packageManifest = {
    id: "visual_asset_generation_package",
    name: "Visual Asset Generation Package",
    provider: "lamboo-labs",
    category: "media",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "QA Agent"],
    capabilities: ["visual_asset_generation"],
    adapterModes: ["mock"],
    actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest", files: ["png"] },
    deliverableTypes: ["image"],
    riskLevel: "requires_approval",
  };
  const packageBundlePath = path.join(installRoot, "_fixtures", "visual-asset-generation.skill-package.json");
  fs.mkdirSync(path.dirname(packageBundlePath), { recursive: true });
  fs.writeFileSync(packageBundlePath, `${JSON.stringify({ manifest: packageManifest }, null, 2)}\n`, "utf8");
  const packageBundleSha256 = crypto.createHash("sha256").update(fs.readFileSync(packageBundlePath)).digest("hex");
  const validPackageSource = {
    type: "skill_package",
    packageUrl: pathToFileURL(packageBundlePath).href,
    sha256: packageBundleSha256,
    signature: "sigstore:test-signature",
    signatureProvider: "sigstore",
    publisher: "lamboo-labs",
    packageFormat: "skill-bundle-json",
  };
  const packageMarketplaceReady = validateSkillMarketplaceEntry({
    id: "visual_asset_package",
    name: "Visual Asset Package",
    provider: "lamboo-labs",
    category: "media",
    capabilities: ["visual_asset_generation"],
    adapterModes: ["mock", "real"],
    actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest", files: ["png"] },
    source: validPackageSource,
  });
  assert.equal(packageMarketplaceReady.status, "ready", "signed skill_package entries should pass marketplace validation");
  const packageMarketplaceUnsupportedFormat = validateSkillMarketplaceEntry({
    id: "unsupported_visual_asset_package",
    name: "Unsupported Visual Asset Package",
    provider: "lamboo-labs",
    category: "media",
    capabilities: ["visual_asset_generation"],
    adapterModes: ["mock", "real"],
    actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest", files: ["png"] },
    source: {
      ...validPackageSource,
      packageFormat: "skill-tarball",
    },
  });
  assert.equal(packageMarketplaceUnsupportedFormat.status, "blocked", "unsupported skill_package formats should be blocked");
  assert.ok(
    packageMarketplaceUnsupportedFormat.issues.some((issue) => issue.code === "MARKETPLACE_SKILL_PACKAGE_FORMAT_UNSUPPORTED"),
    "skill_package marketplace validation should reject unsupported package formats",
  );
  const packageMarketplaceBlocked = validateSkillMarketplaceEntry({
    id: "unsigned_visual_asset_package",
    name: "Unsigned Visual Asset Package",
    provider: "unknown",
    category: "media",
    capabilities: ["visual_asset_generation"],
    adapterModes: ["mock", "real"],
    actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest", files: ["png"] },
    source: {
      type: "skill_package",
      packageUrl: "https://skills.example.com/unsigned.skill.tgz",
    },
  });
  assert.equal(packageMarketplaceBlocked.status, "blocked", "unsigned skill_package entries should be blocked");
  assert.ok(
    packageMarketplaceBlocked.issues.some((issue) => issue.code === "MARKETPLACE_SKILL_PACKAGE_DIGEST_REQUIRED"),
    "skill_package marketplace validation should require a digest",
  );
  assert.ok(
    packageMarketplaceBlocked.issues.some((issue) => issue.code === "MARKETPLACE_SKILL_PACKAGE_SIGNATURE_REQUIRED"),
    "skill_package marketplace validation should require a signature",
  );

  const executedAcquisition = executeRawCapabilityAcquisition({
    rootDir: installRoot,
    missionPlan: unknownPlan,
    missingCapabilities: gap.missing,
    registry,
  });
  assert.equal(executedAcquisition.status, "completed", "local capability acquisition should complete");
  assert.equal(executedAcquisition.installed.length, gap.missing.length, "local capability acquisition should install each missing capability manifest");
  assert.ok(
    executedAcquisition.installed.some((item) => item.skillId === "three_d_model_generation"),
    "installed skills should include the requested reusable capability id",
  );
  assert.ok(
    executedAcquisition.installed.every((item) => item.smoke.status === "passed" && fs.existsSync(item.manifestPath)),
    "installed skill manifests should exist on disk and pass smoke tests",
  );
  const acquiredManifests = loadSkillManifests({ rootDir: installRoot });
  assert.equal(acquiredManifests.length, gap.missing.length, "installed skill directory should be discoverable by manifest loader");
  for (const manifest of acquiredManifests) {
    const acquiredSmoke = runSkillManifestSmokeTest(manifest);
    assert.equal(acquiredSmoke.status, "passed", "loaded installed manifest should pass smoke test");
  }
  const acquiredCatalog = buildCatalogFromManifests({ rootDir: installRoot });
  const postAcquisitionGap = buildRawCapabilityGapReport(unknownPlan, [...registry, ...acquiredCatalog]);
  assert.equal(postAcquisitionGap.status, "ready", "registry plus installed manifest should satisfy the original capability gap");
  const externalBlocked = executeRawCapabilityAcquisition({
    rootDir: installRoot,
    missionPlan: unknownPlan,
    missingCapabilities: ["browser_rpa_desktop_control"],
    registry,
    mode: "github_repo",
  });
  assert.equal(externalBlocked.status, "blocked", "external skill acquisition should require explicit approval");
  assert.equal(externalBlocked.code, "EXTERNAL_SKILL_INSTALL_REQUIRES_APPROVAL", "external block should use approval code");

  const lifecycleRoot = path.join(projectRoot, "tmp", `skill-runtime-lifecycle-${Date.now()}`);
  assert.ok(
    path.resolve(lifecycleRoot).startsWith(path.resolve(projectRoot, "tmp") + path.sep),
    "capability lifecycle cleanup root must stay inside project tmp directory",
  );
  fs.mkdirSync(lifecycleRoot, { recursive: true });
  const lifecycleData = makeData();
  const lifecycleResult = await executeCapabilityAcquisitionLifecycle(lifecycleData, {
    rootDir: lifecycleRoot,
    missionPlan: unknownPlan,
    missingCapabilities: gap.missing,
    researchMode: "mock",
    mode: "local_scaffold",
  });
  assert.equal(lifecycleResult.toolRun.status, "completed", "capability acquisition lifecycle should complete after registry promotion");
  assert.equal(lifecycleResult.gap.status, "missing_capability", "lifecycle should start from a real capability gap");
  assert.equal(lifecycleResult.acquisitionPlan.missionType, "capability_acquisition", "lifecycle should create a capability acquisition mission plan");
  assert.equal(lifecycleResult.sourceResolution.toolRun.status, "completed", "lifecycle should resolve candidate sources before installing");
  assert.equal(lifecycleResult.acquisition.status, "completed", "lifecycle should install the missing capability locally");
  assert.equal(lifecycleResult.postGap.status, "ready", "lifecycle should re-check the original mission against the installed capability");
  assert.equal(
    lifecycleResult.lifecycle.originalMissionResume?.status,
    "ready_to_resume",
    "lifecycle should expose an explicit original mission resume state",
  );
  assert.equal(
    lifecycleResult.lifecycle.originalMissionResume?.shouldResumeOriginalMission,
    true,
    "lifecycle should mark the original mission as resumable only after the post-acquisition gap is ready",
  );
  assert.ok(
    lifecycleResult.lifecycle.policy.noBusinessSpecificHandlers,
    "lifecycle must preserve the no business-specific handler policy",
  );
  assert.ok(lifecycleResult.lifecycle.resolutionReportPath, "lifecycle should expose a persisted resolution report path");
  assert.ok(fs.existsSync(lifecycleResult.lifecycle.resolutionReportPath), "resolution report should be written to disk");
  const resolutionReport = JSON.parse(fs.readFileSync(lifecycleResult.lifecycle.resolutionReportPath, "utf8"));
  assert.equal(resolutionReport.policy.noBusinessSpecificHandlers, true, "resolution report must preserve the no business-specific handler policy");
  assert.equal(resolutionReport.policy.retryOriginalMissionWhenReady, true, "resolution report should say the original mission can retry after postGap is ready");
  assert.equal(resolutionReport.postGap.status, "ready", "resolution report should include the ready post-acquisition gap");
  assert.equal(
    resolutionReport.originalMissionResume?.nextAction,
    "executor_continue_original_mission",
    "resolution report should declare the executor continuation action for the original mission",
  );
  assert.ok(
    resolutionReport.sourceResolution.resolutions[0]?.candidates?.length > 0,
    "resolution report should include candidate sources used by the acquisition",
  );
  assert.ok(
    resolutionReport.acquisition.installed[0]?.smoke?.status === "passed",
    "resolution report should include QA smoke-test proof for the installed skill",
  );
  assert.ok(
    lifecycleData.toolRuns.some((run) => run.tool === "skill_runtime:capability_acquisition_lifecycle"),
    "lifecycle should persist an auditable tool run",
  );
  fs.rmSync(lifecycleRoot, { recursive: true, force: true });

  const dynamicCapability = `regression_dynamic_skill_${Date.now()}`;
  const dynamicInstallDir = path.join(projectRoot, "data", "skill-runtime", "installed", dynamicCapability);
  const dynamicPlan = {
    id: `plan_${dynamicCapability}`,
    missionTitle: "Dynamic capability acquisition regression",
    missionType: "capability_regression",
    requiredCapabilities: [dynamicCapability],
    requiredTools: [dynamicCapability],
    tasks: [
      {
        worker: "Code Agent",
        stageKey: "code",
        goal: "Use the dynamically acquired regression capability.",
        requiredCapabilities: [dynamicCapability],
        accessPolicy: { allowedToolIds: [dynamicCapability] },
        acceptanceCriteria: ["Capability is installed, registered, and executed through the common skill adapter."],
      },
    ],
    deliverables: [
      {
        type: "capability_manifest",
        title: "Dynamic regression capability manifest",
        requiredCapabilities: [dynamicCapability],
      },
    ],
  };
  const dynamicData = makeData();
  const dynamicMission = { id: `mission_${dynamicCapability}`, title: "Dynamic capability acquisition regression" };
  try {
    const dynamicRuns = await executeMissionPlanCapabilityAdapters(dynamicData, dynamicMission, dynamicPlan, { mode: "mock", researchMode: "mock" });
    assert.ok(
      dynamicRuns.some((run) => run.tool === "skill_runtime:capability_acquisition_lifecycle" && run.status === "completed"),
      "Mission executor should acquire missing capabilities before executing the original plan",
    );
    assert.ok(
      dynamicRuns.some((run) => run.tool === `skill:${dynamicCapability}:execute` && run.status === "completed"),
      "Mission executor should continue to execute the newly registered capability",
    );
    assert.equal(dynamicMission.capabilityAcquisition?.status, "completed", "mission should retain capability acquisition status");
    assert.equal(
      dynamicMission.capabilityAcquisition?.continuedOriginalMission,
      true,
      "mission should record that the original task continued after capability acquisition",
    );
    assert.equal(
      dynamicMission.capabilityAcquisition?.originalMissionResume?.status,
      "resumed",
      "mission should update the resume audit after executing the original plan",
    );
    assert.ok(
      dynamicMission.capabilityAcquisition?.originalMissionResume?.continuedToolRunIds?.length > 0,
      "mission should record the tool runs that continued the original plan",
    );
    assert.ok(fs.existsSync(path.join(dynamicInstallDir, "skill-manifest.json")), "dynamic capability manifest should be installed in the runtime registry");
  } finally {
    fs.rmSync(dynamicInstallDir, { recursive: true, force: true });
  }

  const unpinnedNpmCandidate = {
    capability: "browser_rpa_desktop_control",
    sourceType: "npm_package",
    packageName: "@example/browser-rpa-skill",
    version: "latest",
  };
  const unpinnedApprovalRequest = createSkillInstallApprovalRequest({
    capability: "browser_rpa_desktop_control",
    candidate: unpinnedNpmCandidate,
    missionPlan: unknownPlan,
  });
  assert.ok(
    unpinnedApprovalRequest.missing.includes("NPM_EXACT_VERSION_REQUIRED"),
    "approval request should require exact npm version pinning",
  );
  const unpinnedValidation = validateSkillInstallApproval({
    approval: { ...unpinnedApprovalRequest, status: "approved" },
    candidate: unpinnedNpmCandidate,
  });
  assert.equal(unpinnedValidation.status, "blocked", "approved but unpinned npm source must still block");

  const pinnedNpmCandidate = {
    capability: "browser_rpa_desktop_control",
    sourceType: "npm_package",
    packageName: "@example/browser-rpa-skill",
    version: "1.2.3",
  };
  const pinnedApprovalRequest = createSkillInstallApprovalRequest({
    capability: "browser_rpa_desktop_control",
    candidate: pinnedNpmCandidate,
    missionPlan: unknownPlan,
  });
  assert.deepEqual(pinnedApprovalRequest.missing, [], "pinned npm source should not have approval pinning gaps");
  const approvedPinnedApproval = {
    ...pinnedApprovalRequest,
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: "operator",
  };
  const externalManifestV1 = {
    id: "browser_rpa_desktop_control",
    name: "Browser RPA Control Skill",
    provider: "test/npm",
    category: "browser",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "QA Agent"],
    capabilities: ["browser_rpa_desktop_control"],
    adapterModes: ["mock"],
    actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest", status: "completed | blocked" },
    deliverableTypes: ["browser_automation"],
    riskLevel: "requires_approval",
  };
  const dangerousManifest = {
    ...externalManifestV1,
    id: "browser_rpa_dangerous_control",
    capabilities: ["browser_rpa_dangerous_control"],
    runtime: { permissions: ["browser_automation", "secret_read"] },
  };
  const dangerousReview = buildSkillSecurityReview({
    manifest: dangerousManifest,
    candidate: { capability: "browser_rpa_dangerous_control", sourceType: "api_provider" },
    approval: {},
  });
  assert.equal(dangerousReview.status, "blocked", "dangerous runtime permissions should require approval");
  assert.ok(
    dangerousReview.issues.some((issue) => issue.code === "DANGEROUS_PERMISSION_APPROVAL_REQUIRED"),
    "security review should identify dangerous permissions",
  );
  const dangerousPolicy = validateSkillRuntimePolicy({
    manifest: dangerousManifest,
    candidate: { capability: "browser_rpa_dangerous_control", sourceType: "api_provider" },
    approval: { status: "approved" },
  });
  assert.equal(dangerousPolicy.status, "ready", "approved dangerous permission manifest should still pass schema and smoke policy");
  const directInstallBlocked = installExternalSkillManifest({
    rootDir: installRoot,
    capability: "browser_rpa_desktop_control",
    candidate: pinnedNpmCandidate,
    approval: {},
    manifest: externalManifestV1,
  });
  assert.equal(directInstallBlocked.status, "blocked", "direct external install should block without approved approval");
  const directInstall = installExternalSkillManifest({
    rootDir: installRoot,
    capability: "browser_rpa_desktop_control",
    candidate: pinnedNpmCandidate,
    approval: approvedPinnedApproval,
    manifest: externalManifestV1,
  });
  assert.equal(directInstall.status, "installed", "approved pinned external manifest install should complete");
  assert.ok(fs.existsSync(directInstall.lockPath), "external install should write a skill lock file");
  assert.ok(fs.existsSync(directInstall.recordPath), "external install should write an install record");
  const directLock = JSON.parse(fs.readFileSync(directInstall.lockPath, "utf8"));
  assert.equal(directLock.version, "1.2.3", "skill lock should record exact npm version");
  assert.equal(directLock.approvalId, approvedPinnedApproval.id, "skill lock should record approval id");
  const directReadiness = auditInstalledSkillProductionReadiness({
    rootDir: installRoot,
    skillId: directInstall.manifest.id,
  });
  assert.equal(directReadiness.status, "ready", "approved pinned external install should pass production readiness audit");

  const packageCandidate = {
    capability: "visual_asset_generation",
    sourceType: "skill_package",
    title: "Visual Asset Generation Skill Package",
    packageUrl: validPackageSource.packageUrl,
    sha256: validPackageSource.sha256,
    signature: validPackageSource.signature,
    signatureProvider: validPackageSource.signatureProvider,
    publisher: validPackageSource.publisher,
    packageFormat: validPackageSource.packageFormat,
  };
  const packageApprovalRequest = createSkillInstallApprovalRequest({
    capability: "visual_asset_generation",
    candidate: packageCandidate,
    missionPlan: unknownPlan,
  });
  assert.deepEqual(packageApprovalRequest.missing, [], "signed skill_package source should not have protocol gaps");
  const unsupportedPackageCandidate = {
    ...packageCandidate,
    packageFormat: "skill-tarball",
  };
  const unsupportedPackageApprovalRequest = createSkillInstallApprovalRequest({
    capability: "visual_asset_generation",
    candidate: unsupportedPackageCandidate,
    missionPlan: unknownPlan,
  });
  assert.ok(
    unsupportedPackageApprovalRequest.missing.includes("SKILL_PACKAGE_FORMAT_UNSUPPORTED"),
    "unsupported package formats should be visible in approval protocol gaps",
  );
  const approvedPackageApproval = {
    ...packageApprovalRequest,
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: "operator",
    realInstallApproved: true,
    realInstallApprovedAt: new Date().toISOString(),
    realInstallApprovedBy: "operator",
  };
  const unsupportedPackageInstall = executeIsolatedSkillInstall({
    rootDir: installRoot,
    capability: "visual_asset_generation",
    candidate: unsupportedPackageCandidate,
    approval: {
      ...unsupportedPackageApprovalRequest,
      status: "approved",
      approvedAt: new Date().toISOString(),
      approvedBy: "operator",
      realInstallApproved: true,
      realInstallApprovedAt: new Date().toISOString(),
      realInstallApprovedBy: "operator",
    },
    executeRealInstall: true,
  });
  assert.equal(unsupportedPackageInstall.status, "blocked", "unsupported skill_package formats should not build an install plan");
  assert.equal(unsupportedPackageInstall.code, "SKILL_INSTALL_APPROVAL_BLOCKED", "unsupported package format should block before install execution");
  assert.ok(
    unsupportedPackageInstall.issues.some((issue) => issue.code === "SKILL_PACKAGE_FORMAT_UNSUPPORTED"),
    "blocked isolated install should report the unsupported package format",
  );
  const packageInstallWithoutArtifact = installExternalSkillManifest({
    rootDir: installRoot,
    capability: "visual_asset_generation",
    candidate: packageCandidate,
    approval: approvedPackageApproval,
    manifest: packageManifest,
  });
  assert.equal(packageInstallWithoutArtifact.status, "blocked", "skill_package promotion should block without a verified package artifact");
  assert.equal(packageInstallWithoutArtifact.code, "SKILL_PACKAGE_ARTIFACT_MISSING", "skill_package promotion should require a package artifact");
  const packageInstall = executeIsolatedSkillInstall({
    rootDir: installRoot,
    capability: "visual_asset_generation",
    candidate: packageCandidate,
    approval: approvedPackageApproval,
    executeRealInstall: true,
  });
  assert.equal(packageInstall.status, "installed", "approved signed skill_package isolated install should complete");
  assert.equal(packageInstall.installLog.packageVerification.status, "verified", "skill_package install should verify artifact digest before promotion");
  const packageLock = JSON.parse(fs.readFileSync(packageInstall.installResult.lockPath, "utf8"));
  assert.equal(packageLock.sourceType, "skill_package", "skill lock should record skill_package source type");
  assert.equal(packageLock.packageProtocol.sha256, validPackageSource.sha256, "skill lock should record package digest");
  assert.equal(packageLock.packageProtocol.signature, validPackageSource.signature, "skill lock should record package signature");
  assert.equal(packageLock.packageVerification.actualSha256, validPackageSource.sha256, "skill lock should record verified package digest");
  const packageReadiness = auditInstalledSkillProductionReadiness({
    rootDir: installRoot,
    skillId: packageInstall.installResult.manifest.id,
  });
  assert.equal(packageReadiness.status, "ready", "verified signed skill_package install should pass production readiness audit");

  const externalManifestV2 = {
    ...externalManifestV1,
    name: "Browser RPA Control Skill v2",
    outputSchema: { manifest: "deliverable_manifest", status: "completed | blocked", files: "audit log" },
  };
  const directOverwrite = installExternalSkillManifest({
    rootDir: installRoot,
    capability: "browser_rpa_desktop_control",
    candidate: pinnedNpmCandidate,
    approval: approvedPinnedApproval,
    manifest: externalManifestV2,
    overwrite: true,
  });
  assert.equal(directOverwrite.status, "installed", "overwrite should install approved external manifest");
  assert.ok(directOverwrite.rollback?.id, "overwrite should create rollback snapshot");
  const manifestAfterOverwrite = JSON.parse(fs.readFileSync(directOverwrite.manifestPath, "utf8"));
  assert.equal(manifestAfterOverwrite.name, "Browser RPA Control Skill v2", "overwrite should update manifest");
  const rollback = rollbackSkillInstall({
    rootDir: installRoot,
    skillId: "browser_rpa_desktop_control",
    rollbackId: directOverwrite.rollback.id,
  });
  assert.equal(rollback.status, "rolled_back", "rollback should restore previous manifest files");
  const manifestAfterRollback = JSON.parse(fs.readFileSync(directOverwrite.manifestPath, "utf8"));
  assert.equal(manifestAfterRollback.name, "Browser RPA Control Skill", "rollback should restore previous manifest");

  const brokenSkillDir = path.join(installRoot, "manifest_only_broken_skill");
  fs.mkdirSync(brokenSkillDir, { recursive: true });
  fs.writeFileSync(path.join(brokenSkillDir, "skill-manifest.json"), JSON.stringify({
    id: "manifest_only_broken_skill",
    name: "Manifest Only Broken Skill",
    provider: "test",
    category: "test",
    owner: "Code Agent",
    capabilities: ["manifest_only_broken_skill"],
    adapterModes: ["mock"],
    actions: { execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest" },
  }, null, 2), "utf8");
  const brokenReadiness = auditInstalledSkillProductionReadiness({
    rootDir: installRoot,
    skillId: "manifest_only_broken_skill",
  });
  assert.equal(brokenReadiness.status, "blocked", "manifest-only skills must not be production-ready");
  assert.ok(
    brokenReadiness.skills[0].issues.some((issue) => issue.code === "SKILL_LOCK_MISSING"),
    "production audit should require a lock file",
  );
  assert.ok(
    brokenReadiness.skills[0].issues.some((issue) => issue.code === "SKILL_INSTALL_RECORD_MISSING"),
    "production audit should require an install record",
  );

  const unpinnedSkillDir = path.join(installRoot, "unpinned_external_skill");
  const unpinnedManifest = {
    id: "unpinned_external_skill",
    name: "Unpinned External Skill",
    provider: "test/npm",
    category: "test",
    owner: "Code Agent",
    capabilities: ["unpinned_external_skill"],
    adapterModes: ["mock"],
    actions: { execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest" },
  };
  fs.mkdirSync(unpinnedSkillDir, { recursive: true });
  fs.writeFileSync(path.join(unpinnedSkillDir, "skill-manifest.json"), JSON.stringify(unpinnedManifest, null, 2), "utf8");
  fs.writeFileSync(path.join(unpinnedSkillDir, "skill-lock.json"), JSON.stringify({
    skillId: "unpinned_external_skill",
    capability: "unpinned_external_skill",
    sourceType: "npm_package",
    packageName: "@example/unpinned",
    version: "latest",
    approvalId: "approval_unpinned",
    rollbackId: "",
    securityReview: { status: "passed", issues: [] },
  }, null, 2), "utf8");
  fs.writeFileSync(path.join(unpinnedSkillDir, "skill-install-record.json"), JSON.stringify({
    installId: "skill_install_unpinned",
    status: "installed",
    approval: { id: "approval_unpinned" },
    candidate: {
      capability: "unpinned_external_skill",
      sourceType: "npm_package",
      packageName: "@example/unpinned",
      version: "latest",
    },
    securityReview: { status: "passed", issues: [] },
    rollback: null,
  }, null, 2), "utf8");
  const unpinnedReadiness = auditInstalledSkillProductionReadiness({
    rootDir: installRoot,
    skillId: "unpinned_external_skill",
  });
  assert.equal(unpinnedReadiness.status, "blocked", "unpinned external skills must not pass production readiness");
  assert.ok(
    unpinnedReadiness.skills[0].issues.some((issue) => issue.code === "SKILL_EXTERNAL_NPM_EXACT_VERSION_REQUIRED"),
    "production audit should require pinned npm versions",
  );

  const mismatchSkillDir = path.join(installRoot, "mismatched_package_skill");
  const mismatchManifest = {
    id: "mismatched_package_skill",
    name: "Mismatched Package Skill",
    provider: "test/package",
    category: "test",
    owner: "Code Agent",
    capabilities: ["mismatched_package_skill"],
    adapterModes: ["mock"],
    actions: { execute: "skill:execute", validate: "skill:validate" },
    outputSchema: { manifest: "deliverable_manifest" },
  };
  fs.mkdirSync(mismatchSkillDir, { recursive: true });
  fs.writeFileSync(path.join(mismatchSkillDir, "skill-manifest.json"), JSON.stringify(mismatchManifest, null, 2), "utf8");
  fs.writeFileSync(path.join(mismatchSkillDir, "skill-lock.json"), JSON.stringify({
    skillId: "mismatched_package_skill",
    capability: "mismatched_package_skill",
    sourceType: "skill_package",
    approvalId: "approval_package_mismatch",
    rollbackId: "",
    packageProtocol: {
      packageUrl: "file:///tmp/mismatch.skill.zip",
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      signature: "sig-test",
      publisher: "test-publisher",
      packageFormat: "zip",
    },
    packageVerification: {
      status: "verified",
      expectedSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      actualSha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    },
    securityReview: { status: "passed", issues: [] },
  }, null, 2), "utf8");
  fs.writeFileSync(path.join(mismatchSkillDir, "skill-install-record.json"), JSON.stringify({
    installId: "skill_install_package_mismatch",
    status: "installed",
    approval: { id: "approval_package_mismatch" },
    candidate: {
      capability: "mismatched_package_skill",
      sourceType: "skill_package",
      packageUrl: "file:///tmp/mismatch.skill.zip",
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      signature: "sig-test",
      publisher: "test-publisher",
      packageFormat: "zip",
    },
    packageProtocol: {
      packageUrl: "file:///tmp/mismatch.skill.zip",
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      signature: "sig-test",
      publisher: "test-publisher",
      packageFormat: "zip",
    },
    packageVerification: {
      status: "verified",
      expectedSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      actualSha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    },
    securityReview: { status: "passed", issues: [] },
    rollback: null,
  }, null, 2), "utf8");
  const mismatchReadiness = auditInstalledSkillProductionReadiness({
    rootDir: installRoot,
    skillId: "mismatched_package_skill",
  });
  assert.equal(mismatchReadiness.status, "blocked", "digest-mismatched skill_package installs must not pass production readiness");
  assert.ok(
    mismatchReadiness.skills[0].issues.some((issue) => issue.code === "SKILL_PACKAGE_VERIFICATION_MISMATCH"),
    "production audit should reject mismatched package verification records",
  );

  const externalAcquireCandidate = {
    capability: "spreadsheet_ai",
    sourceType: "npm_package",
    packageName: "@example/spreadsheet-ai",
    version: "2.0.0",
  };
  const externalAcquireApproval = {
    ...createSkillInstallApprovalRequest({
      capability: "spreadsheet_ai",
      candidate: externalAcquireCandidate,
      missionPlan: unknownPlan,
    }),
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: "operator",
  };
  const externalAcquire = executeRawCapabilityAcquisition({
    rootDir: installRoot,
    missionPlan: unknownPlan,
    missingCapabilities: ["spreadsheet_ai"],
    registry,
    mode: "npm_package",
    allowExternalInstall: true,
    sourceCandidates: { spreadsheet_ai: externalAcquireCandidate },
    approvals: { spreadsheet_ai: externalAcquireApproval },
    manifests: {
      spreadsheet_ai: {
        id: "spreadsheet_ai",
        name: "Spreadsheet AI Skill",
        provider: "test/npm",
        category: "document",
        owner: "Code Agent",
        ownedBy: ["Code Agent", "QA Agent"],
        capabilities: ["spreadsheet_ai"],
        adapterModes: ["mock"],
        actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
        outputSchema: { manifest: "deliverable_manifest", status: "completed | blocked" },
      },
    },
  });
  assert.equal(externalAcquire.status, "completed", "approved pinned external acquisition should complete through runtime");
  assert.ok(externalAcquire.installed[0].lockPath && fs.existsSync(externalAcquire.installed[0].lockPath), "runtime external acquisition should expose lock path");

  const isolatedBlocked = executeIsolatedSkillInstall({
    rootDir: installRoot,
    capability: "browser_extension_control",
    candidate: {
      capability: "browser_extension_control",
      sourceType: "npm_package",
      packageName: "@example/browser-extension-control",
      version: "1.0.0",
    },
    approval: {},
  });
  assert.equal(isolatedBlocked.status, "blocked", "isolated installer should block without approved approval");

  const isolatedCandidate = {
    capability: "browser_extension_control",
    sourceType: "npm_package",
    packageName: "@example/browser-extension-control",
    version: "1.0.0",
  };
  const isolatedApproval = {
    ...createSkillInstallApprovalRequest({
      capability: "browser_extension_control",
      candidate: isolatedCandidate,
      missionPlan: unknownPlan,
    }),
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: "operator",
  };
  const isolatedPlan = executeIsolatedSkillInstall({
    rootDir: installRoot,
    capability: "browser_extension_control",
    candidate: isolatedCandidate,
    approval: isolatedApproval,
    executeRealInstall: false,
  });
  assert.equal(isolatedPlan.status, "planned", "isolated installer should default to dry-run planning");
  assert.ok(fs.existsSync(isolatedPlan.plan.planPath), "isolated dry-run should write install plan");
  assert.ok(fs.existsSync(isolatedPlan.plan.logPath), "isolated dry-run should write install log");
  assert.ok(
    isolatedPlan.plan.commands.some((command) => command.id === "npm_pack_pinned_package"),
    "isolated npm plan should use pinned npm pack command",
  );
  assert.equal(isolatedPlan.installLog.commandResults[0].status, "dry_run", "isolated install should not execute commands unless requested");

  const realInstallWithoutPermission = executeIsolatedSkillInstall({
    rootDir: installRoot,
    capability: "browser_extension_control",
    candidate: isolatedCandidate,
    approval: isolatedApproval,
    executeRealInstall: true,
  });
  assert.equal(realInstallWithoutPermission.status, "blocked", "real isolated install should require explicit real-install approval");
  assert.equal(realInstallWithoutPermission.code, "SKILL_REAL_INSTALL_APPROVAL_BLOCKED", "real install block should use the real approval code");
  assert.equal(
    validateRealInstallExecutionApproval({
      approval: isolatedApproval,
      candidate: isolatedCandidate,
      capability: "browser_extension_control",
    }).status,
    "blocked",
    "real install approval validator should block plain approval records",
  );

  const localInstallCandidate = {
    capability: "safe_local_formatter",
    sourceType: "local_scaffold",
  };
  const localRealInstallApproval = {
    ...createSkillInstallApprovalRequest({
      capability: "safe_local_formatter",
      candidate: localInstallCandidate,
      missionPlan: unknownPlan,
    }),
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: "operator",
    realInstallApproved: true,
    realInstallApprovedAt: new Date().toISOString(),
    realInstallApprovedBy: "operator",
  };
  const localRealInstall = executeIsolatedSkillInstall({
    rootDir: installRoot,
    capability: "safe_local_formatter",
    candidate: localInstallCandidate,
    approval: localRealInstallApproval,
    executeRealInstall: true,
    manifest: {
      id: "safe_local_formatter",
      name: "Safe Local Formatter Skill",
      provider: "test/local",
      category: "document",
      owner: "Code Agent",
      ownedBy: ["Code Agent", "QA Agent"],
      capabilities: ["safe_local_formatter"],
      adapterModes: ["mock"],
      actions: { testConnection: "skill:test", execute: "skill:execute", validate: "skill:validate" },
      outputSchema: { manifest: "deliverable_manifest", status: "completed | blocked" },
    },
  });
  assert.equal(localRealInstall.status, "installed", "real approved local scaffold install should promote a manifest");
  assert.ok(localRealInstall.installResult.lockPath && fs.existsSync(localRealInstall.installResult.lockPath), "real approved install should write a lock file");
  assert.ok(localRealInstall.installResult.recordPath && fs.existsSync(localRealInstall.installResult.recordPath), "real approved install should write an install record");

  const serverIsolatedPlan = executeIsolatedSkillRuntimeInstall(data, {
    capability: "browser_extension_control",
    candidate: isolatedCandidate,
    approval: isolatedApproval,
    executeRealInstall: false,
  });
  assert.equal(serverIsolatedPlan.isolatedInstall.status, "planned", "server isolated installer should expose dry-run plan");
  assert.equal(data.toolRuns[0].tool, "skill_runtime:isolated_install", "server isolated installer should record a tool run");

  const serverApproval = createSkillInstallApproval(data, {
    capability: "crm_sync",
    candidate: {
      capability: "crm_sync",
      sourceType: "npm_package",
      packageName: "@example/crm-sync",
      version: "1.0.0",
    },
    missionPlan: unknownPlan,
  });
  assert.equal(serverApproval.approval.status, "pending", "server approval creation should start pending");
  const serverApproved = approveSkillInstall(data, {
    approvalId: serverApproval.approval.id,
    approvedBy: "operator",
  });
  assert.equal(serverApproved.approval.status, "approved", "server approval should be approvable");
  const serverRealApproved = approveSkillInstall(data, {
    approvalId: serverApproval.approval.id,
    approvedBy: "operator",
    realInstallApproved: true,
  });
  assert.equal(serverRealApproved.approval.realInstallApproved, true, "server approval should separately record real-install permission");
  fs.rmSync(installRoot, { recursive: true, force: true });

  const verifierOnlyTool = `verifier_only_tool_${Date.now()}`;
  const verifierOnlyPlan = normalizeMissionPlan({
    missionTitle: "Explicit external tool acquisition verification",
    missionType: "capability_regression",
    understanding: "Verify that an explicitly requested external tool enters capability acquisition.",
    ceoReply: "I will acquire the declared tool before execution.",
    requiredCapabilities: ["business_analysis"],
    requiredTools: [verifierOnlyTool],
    tasks: [{
      worker: "Research Agent",
      goal: "Use the explicit external tool.",
      requiredCapabilities: ["business_analysis"],
      accessPolicy: { allowedToolIds: [verifierOnlyTool] },
    }],
    deliverables: [{ type: "report", title: "Verification report", outputFormat: "markdown" }],
  }, "Verify explicit external tool acquisition.", {});
  const unknownVerification = verifyMissionPlan(verifierOnlyPlan, buildCeoContextMemory("", null, data), data);
  assert.ok(
    unknownVerification.issues.some((issue) => issue.code === "UNKNOWN_SKILL_CAPABILITY" && issue.severity === "acquire_capability" && issue.message.includes(verifierOnlyTool)),
    "Plan Verifier should route unknown capabilities to acquisition instead of business handler branching",
  );
  const employeeCapabilityOnlyPlan = normalizeMissionPlan({
    missionTitle: "Employee capability namespace verification",
    missionType: "capability_regression",
    understanding: "Verify that employee capabilities are handled by staffing, not tool acquisition.",
    ceoReply: "I will staff the work from the employee capability pool.",
    requiredCapabilities: ["business_analysis", "artifact_validation"],
    tasks: [{
      worker: "Research Agent",
      goal: "Analyze and validate the result.",
      requiredCapabilities: ["business_analysis", "artifact_validation"],
    }],
    deliverables: [{ type: "report", title: "Employee capability report", outputFormat: "markdown" }],
  }, "Verify employee capability staffing.", {});
  const employeeCapabilityVerification = verifyMissionPlan(employeeCapabilityOnlyPlan, buildCeoContextMemory("", null, data), data);
  assert.ok(
    !employeeCapabilityVerification.issues.some((issue) => issue.code === "UNKNOWN_SKILL_CAPABILITY" && /business_analysis|artifact_validation/.test(issue.message)),
    "Employee capabilities must remain staffing requirements instead of installable external tools",
  );

  console.log("Skill runtime regression passed: manifest loading, image/web research, source resolution, marketplace validation, runtime security review, local acquisition install, approval-gated external acquisition, isolated install planning, production readiness audit, lock files, and rollback are covered.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
