const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  buildCatalogFromManifests,
  buildCapabilityGapReport: buildRawCapabilityGapReport,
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
  validateSkillInstallApproval,
} = require("../packages/skill-runtime");

const {
  buildCeoContextMemory,
  buildCapabilityGapReport,
  buildSkillCapabilityRegistry,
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
  assert.equal(webCapability.status, "ready", "URL-fetch-capable web_research should be ready even without a search API key");
  assert.ok(webCapability.capabilities.includes("web search"), "web_research manifest should preserve web search capability");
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
    !webVerification.issues.some((issue) => issue.code === "UNKNOWN_SKILL_CAPABILITY" || issue.target === "web_research"),
    "registered web_research skill should not be treated as unknown or blocked",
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
  const searchEnvKeys = ["BRAVE_SEARCH_API_KEY", "BING_SEARCH_API_KEY", "TAVILY_API_KEY", "SERPER_API_KEY"];
  const savedSearchEnv = Object.fromEntries(searchEnvKeys.map((key) => [key, process.env[key]]));
  for (const key of searchEnvKeys) delete process.env[key];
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
  for (const key of searchEnvKeys) {
    if (savedSearchEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedSearchEnv[key];
  }

  const unknownPlan = normalizeMissionPlan(
    {
      missionTitle: "Unknown 3D model export",
      missionType: "asset_generation",
      understanding: "Create a GLB 3D model, but no such capability is registered yet.",
      ceoReply: "I need to acquire the missing 3D model capability before execution.",
      requiredCapabilities: ["three_d_model_generation"],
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

  const installRoot = path.join(projectRoot, "tmp", `skill-runtime-${Date.now()}`);
  assert.ok(
    path.resolve(installRoot).startsWith(path.resolve(projectRoot, "tmp") + path.sep),
    "regression cleanup root must stay inside project tmp directory",
  );
  fs.mkdirSync(installRoot, { recursive: true });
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
  assert.ok(
    lifecycleResult.lifecycle.policy.noBusinessSpecificHandlers,
    "lifecycle must preserve the no business-specific handler policy",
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
    tasks: [
      {
        worker: "Code Agent",
        stageKey: "code",
        goal: "Use the dynamically acquired regression capability.",
        requiredCapabilities: [dynamicCapability],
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
    const dynamicRuns = await executeMissionPlanCapabilityAdapters(dynamicData, dynamicMission, dynamicPlan, { mode: "mock" });
    assert.ok(
      dynamicRuns.some((run) => run.tool === "skill_runtime:capability_acquisition_lifecycle" && run.status === "completed"),
      "Mission executor should acquire missing capabilities before executing the original plan",
    );
    assert.ok(
      dynamicRuns.some((run) => run.tool === `skill:${dynamicCapability}:execute` && run.status === "completed"),
      "Mission executor should continue to execute the newly registered capability",
    );
    assert.equal(dynamicMission.capabilityAcquisition?.status, "completed", "mission should retain capability acquisition status");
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
  fs.rmSync(installRoot, { recursive: true, force: true });

  const unknownVerification = verifyMissionPlan(unknownPlan, buildCeoContextMemory("", null, data), data);
  assert.ok(
    unknownVerification.issues.some((issue) => issue.code === "UNKNOWN_SKILL_CAPABILITY" && issue.severity === "acquire_capability"),
    "Plan Verifier should route unknown capabilities to acquisition instead of business handler branching",
  );

  console.log("Skill runtime regression passed: manifest loading, image/web research, source resolution, local acquisition install, approval-gated external acquisition, isolated install planning, lock files, and rollback are covered.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
