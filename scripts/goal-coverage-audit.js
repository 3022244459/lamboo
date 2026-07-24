const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  buildCeoContextMemory,
  buildClientState,
  buildSkillCapabilitiesForClient,
  buildSkillCapabilitiesForModel,
  buildSkillCapabilityRegistry,
  executeMissionPlanCapabilityAdapters,
  executeSkillCapability,
  normalizeMissionPlan,
  testSkillCapability,
  verifyMissionPlan,
} = require("../server");

const root = path.resolve(__dirname, "..");

const expectedSkills = [
  ["composio_external_apps", "composiohq/composio"],
  ["google_workspace", "googleworkspace"],
  ["document_office", "anthropics/pdf-docx-xlsx-pptx"],
  ["azure_document_intelligence", "microsoft/azure-ai-document-intelligence-ts + azure-search-documents-ts"],
  ["firecrawl_web_access", "firecrawl/firecrawl-build"],
  ["webapp_testing", "openai/playwright + anthropics/webapp-testing"],
  ["cloudflare_runtime", "cloudflare/agents-sdk + wrangler + durable-objects + email-service"],
  ["courier_notifications", "trycourier/courier-skills"],
  ["sentry_observability", "getsentry/sentry-workflow"],
  ["remotion_video", "remotion-dev/remotion"],
  ["typefully_social", "typefully/typefully"],
  ["better_auth_identity", "better-auth/*"],
];

const envKeysToIsolate = [
  "COMPOSIO_API_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "GOOGLE_SERVICE_ACCOUNT_JSON",
  "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT",
  "AZURE_DOCUMENT_INTELLIGENCE_KEY",
  "AZURE_SEARCH_ENDPOINT",
  "AZURE_SEARCH_KEY",
  "FIRECRAWL_API_KEY",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "COURIER_AUTH_TOKEN",
  "SENTRY_AUTH_TOKEN",
  "SENTRY_ORG",
  "TYPEFULLY_API_KEY",
  "BETTER_AUTH_SECRET",
];

const externalConfigRequiredSkillIds = [
  "composio_external_apps",
  "google_workspace",
  "azure_document_intelligence",
  "firecrawl_web_access",
  "cloudflare_runtime",
  "courier_notifications",
  "sentry_observability",
  "typefully_social",
];

const localRuntimeSkillIds = [
  "document_office",
  "webapp_testing",
  "remotion_video",
  "better_auth_identity",
];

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

function makePlan(requiredCapabilities = []) {
  const usesCourier = requiredCapabilities.includes("courier_notifications");
  return normalizeMissionPlan(
    {
      planVersion: "mission-plan.v1",
      missionTitle: "Goal coverage audit mission",
      missionType: "general_mission",
      understanding: "Verify that CEO can select registered capabilities and executor can run their adapters.",
      relationToPrevious: "new_mission",
      shouldCreateNewMission: true,
      requiresUserInput: false,
      priority: "normal",
      ceoReply: "I will execute the registered capabilities through the MissionPlan executor.",
      requiredCapabilities: [],
      requiredTools: requiredCapabilities,
      blockingConfig: [],
      missingInformation: [],
      contextUsed: {
        currentMissionId: "",
        artifactIds: [],
        dataSourceIds: [],
        recipients: [],
        assumptions: [],
      },
      inputs: [],
      tasks: [
        {
          worker: "Code Agent",
          stageKey: "code",
          goal: "Run capability adapters from MissionPlan.requiredCapabilities.",
          inputs: ["MissionPlan"],
          expectedOutput: "Traceable adapter runs",
          acceptanceCriteria: ["Every referenced capability creates a tool run"],
          dependsOn: [],
          accessPolicy: { allowedToolIds: requiredCapabilities },
          reason: "Code Agent owns connector execution.",
        },
        {
          worker: "QA Agent",
          stageKey: "qa",
          goal: "Verify that adapter runs are explicit and auditable.",
          inputs: ["Tool runs"],
          expectedOutput: "Validation result",
          acceptanceCriteria: ["No fake success when configuration is missing"],
          dependsOn: ["code"],
          reason: "QA Agent owns verification.",
        },
      ],
      deliverables: [
        {
          type: usesCourier ? "notification" : "markdown",
          title: usesCourier ? "Goal coverage audit notification" : "Goal coverage audit report",
          ownerVisibleResult: usesCourier
            ? "A notification describing capability execution coverage."
            : "A Markdown report describing capability execution coverage.",
          outputFormat: usesCourier ? "notification" : "markdown",
          channel: usesCourier ? "notification" : "workspace",
          recipient: usesCourier ? "audit@example.com" : "",
          artifactId: "",
          sourceType: "skills",
          watchRule: "",
          outputLimit: 0,
          cadence: { value: 0, unit: "", timeOfDay: "" },
          status: "planned",
        },
      ],
    },
    "Audit the skill-driven enterprise agent platform.",
    {},
  );
}

async function main() {
  const savedEnv = {};
  for (const key of envKeysToIsolate) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }

  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const appSource = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");
  const serverSource = fs.readFileSync(path.join(root, "server.js"), "utf8");
  const runtimeSource = fs.readFileSync(path.join(root, "packages", "skill-runtime", "index.js"), "utf8");
  const e2eSource = fs.readFileSync(path.join(root, "scripts", "skill-platform-e2e-regression-check.js"), "utf8");
  const missionPlanBehaviorSource = fs.readFileSync(path.join(root, "scripts", "mission-plan-behavior-check.js"), "utf8");
  const skillRegressionSource = fs.readFileSync(path.join(root, "scripts", "skill-capability-regression-check.js"), "utf8");
  const skillRuntimeTestSource = fs.readFileSync(path.join(root, "scripts", "skill-runtime-regression-check.js"), "utf8");
  const imageVisionAuditSource = fs.readFileSync(path.join(root, "scripts", "docreader-image-vision-audit.js"), "utf8");

  try {
    const data = makeData();
    const registry = buildSkillCapabilityRegistry(data);
    const registryById = new Map(registry.map((item) => [item.id, item]));
    assert.ok(registry.length >= expectedSkills.length, "Capability Registry must expose the requested skill groups and may include manifest skills");

    for (const [id, provider] of expectedSkills) {
      const capability = registryById.get(id);
      assert.ok(capability, `Capability Registry missing ${id}`);
      assert.equal(capability.provider, provider, `${id} provider should match the requested skill source`);
      assert.ok(capability.name, `${id} should have a display name`);
      assert.ok(capability.category, `${id} should have a category`);
      assert.ok(Array.isArray(capability.capabilities) && capability.capabilities.length, `${id} should describe usable capabilities`);
      assert.deepEqual(capability.adapterModes, ["mock", "real"], `${id} should expose mock and real adapters`);
      assert.deepEqual(capability.interface, ["testConnection", "execute", "validate"], `${id} should expose the standard skill interface`);
      assert.ok(capability.actions?.testConnection, `${id} should expose testConnection endpoint`);
      assert.ok(capability.actions?.execute, `${id} should expose execute endpoint`);
      assert.ok(capability.actions?.validate, `${id} should expose validate endpoint`);
    }

    const modelCapabilities = buildSkillCapabilitiesForModel(data);
    for (const [id] of expectedSkills) {
      assert.ok(modelCapabilities.some((item) => item.id === id), `CEO context memory should see ${id}`);
    }
    assert.ok(
      modelCapabilities.every((item) => Object.prototype.hasOwnProperty.call(item, "status")
        && Object.prototype.hasOwnProperty.call(item, "enabled")
        && Object.prototype.hasOwnProperty.call(item, "missingConfig")),
      "CEO model capability context should include status, enabled, and missingConfig fields",
    );

    const clientCapabilities = buildSkillCapabilitiesForClient(data);
    assert.ok(clientCapabilities.length >= expectedSkills.length, "Client skill capability view should expose all requested skill groups and manifest skills");
    for (const capability of clientCapabilities) {
      for (const internalField of ["provider", "configSchema", "missingConfig", "adapterModes", "interface", "actions"]) {
        assert.ok(
          !Object.prototype.hasOwnProperty.call(capability, internalField),
          `Client skill capability view should not expose ${internalField}`,
        );
      }
      assert.ok(capability.ownerVisibleSummary, "Client skill capability view should include owner-visible summary");
      assert.ok(capability.ownerNextStep, "Client skill capability view should include owner-visible next step");
      assert.ok(capability.ownerStatusLabel, "Client skill capability view should include owner-visible status");
      assert.ok(capability.productionStatus, "Client skill capability view should include production readiness status");
      assert.equal(typeof capability.productionReady, "boolean", "Client skill capability view should include production readiness boolean");
      assert.ok(capability.productionStatusLabel, "Client skill capability view should include owner-facing production readiness label");
      assert.ok(capability.productionNextStep, "Client skill capability view should include production readiness next step");
    }
    const clientStateCapabilities = buildClientState(data).skillCapabilities;
    assert.ok(Array.isArray(clientStateCapabilities), "Client state should expose skill capabilities as a list");
    for (const [id] of expectedSkills) {
      assert.ok(
        clientStateCapabilities.some((capability) => capability.id === id),
        `Client state owner-facing capability view should include ${id}`,
      );
    }
    for (const capability of clientStateCapabilities) {
      for (const internalField of ["provider", "configSchema", "missingConfig", "adapterModes", "interface", "actions"]) {
        assert.ok(
          !Object.prototype.hasOwnProperty.call(capability, internalField),
          `Client state owner-facing capability view should not expose ${internalField}`,
        );
      }
      assert.ok(capability.ownerVisibleSummary, "Client state owner-facing capability view should include summary");
      assert.ok(capability.ownerNextStep, "Client state owner-facing capability view should include next step");
      assert.ok(capability.ownerStatusLabel, "Client state owner-facing capability view should include status label");
    }

    for (const [id] of expectedSkills) {
      const result = await executeSkillCapability(makeData(), id, { audit: true }, { mode: "mock" });
      assert.equal(result.toolRun.status, "completed", `${id} mock adapter should execute without external accounts`);
      assert.equal(result.toolRun.output.adapterMode, "mock", `${id} mock adapter should declare adapterMode`);
      assert.ok(result.toolRun.output.ownerVisibleSummary, `${id} mock adapter should return owner-visible summary`);
    }

    for (const id of externalConfigRequiredSkillIds) {
      const result = await testSkillCapability(makeData(), id, { mode: "real" });
      assert.equal(result.toolRun.status, "blocked", `${id} real preflight must block without configuration`);
      assert.equal(result.toolRun.output.adapterMode, "real", `${id} real preflight should identify real mode`);
      assert.ok(result.toolRun.output.missingConfig?.length, `${id} real preflight should expose missing configuration`);
    }

    for (const id of localRuntimeSkillIds) {
      const result = await testSkillCapability(makeData(), id, { mode: "real" });
      assert.equal(result.toolRun.status, "completed", `${id} local real preflight should complete`);
      assert.equal(result.toolRun.output.preflightType, "local_runtime", `${id} should identify local runtime preflight`);
      assert.equal(result.toolRun.output.runtimeVerified, true, `${id} should verify local runtime availability`);
      assert.equal(result.toolRun.output.connectionVerified, false, `${id} local runtime preflight must not claim external connectivity`);
      assert.equal(result.toolRun.output.safeToExecute, true, `${id} local runtime preflight should be safe to execute`);
      assert.equal(result.toolRun.output.requiresLiveAction, false, `${id} local runtime preflight should not require external live action`);
    }

    const disabledData = makeData({
      profile: {
        integrations: Object.fromEntries(expectedSkills.map(([id]) => [id, { enabled: false, mode: "real" }])),
      },
    });
    for (const [id] of expectedSkills) {
      const plan = makePlan([id]);
      const verification = verifyMissionPlan(plan, buildCeoContextMemory(plan.understanding, null, disabledData), disabledData);
      assert.equal(verification.status, "blocked", `${id} disabled capability should block MissionPlan execution`);
      assert.ok(
        verification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_DISABLED" && issue.target === id),
        `${id} should be blocked by Plan Verifier when disabled`,
      );
    }

    const executablePlan = makePlan(["google_workspace", "firecrawl_web_access", "document_office", "remotion_video"]);
    const executableData = makeData();
    const mission = { id: "mission_goal_coverage", title: executablePlan.missionTitle, founderInput: executablePlan.understanding };
    const adapterRuns = await executeMissionPlanCapabilityAdapters(executableData, mission, executablePlan, { mode: "mock" });
    assert.equal(adapterRuns.length, 4, "Executor should dynamically run every capability referenced by MissionPlan.requiredCapabilities");
    assert.ok(adapterRuns.every((run) => run.status === "completed"), "Executor mock adapter runs should complete");
    assert.equal(mission.skillExecutions.length, 4, "Mission should retain auditable skill execution summaries");
    assert.ok(mission.skillExecutions.every((item) => item.skillId && item.capabilityId), "Mission skill execution summaries should retain skillId/capabilityId for auditability");
    assert.ok(mission.skillExecutions.every((item) => item.plannedDeliverables?.length), "Mission skill execution summaries should retain planned deliverables for CEO promise audit");
    assert.ok(mission.skillExecutions.every((item) => item.acceptanceCriteria?.length), "Mission skill execution summaries should retain acceptance criteria for QA audit");

    for (const dependency of ["playwright", "remotion", "better-auth", "pdf-parse", "mammoth", "xlsx", "jszip", "mailparser"]) {
      assert.ok(packageJson.dependencies?.[dependency], `package.json should include ${dependency}`);
    }

    assert.ok(/function renderIntegrations/.test(appSource), "Frontend should render the Integration Center");
    assert.ok(/state\.skillCapabilities/.test(appSource), "Integration Center should read skillCapabilities from API state");
    assert.ok(serverSource.includes("function compactSkillCapabilityForClient"), "Server should compact skill capabilities before sending them to the client");
    assert.ok(serverSource.includes("function buildSkillCapabilitiesForClient"), "Server should expose an owner-facing skill capability builder");
    assert.ok(serverSource.includes("clientState.skillCapabilities = buildSkillCapabilitiesForClient"), "Client state should not expose raw capability registry internals");
    assert.ok(serverSource.includes("skills: buildSkillCapabilitiesForClient(data)"), "/api/skills should return owner-facing capability records");
    assert.ok(serverSource.includes("function buildSkillExecutionAuditSummary"), "Executor should retain task and deliverable audit summaries for each skill run");
    assert.ok(serverSource.includes('return "real";'), "MissionPlan executor should default to real adapter mode unless mock is explicitly requested");
    assert.ok(serverSource.includes("mappedFromStructure"), "Executor should infer capabilities from structured MissionPlan deliverables");
    assert.ok(serverSource.includes('"social_post"'), "MissionPlan deliverable inference should cover social publishing skills");
    assert.ok(serverSource.includes('"deployment_plan"'), "MissionPlan deliverable inference should cover public deployment skills");
    assert.ok(serverSource.includes("const skillConfigMatch = pathname.match"), "Server should expose a unified Skill configuration endpoint");
    assert.ok(serverSource.includes("method === \"PATCH\" && skillConfigMatch"), "Skill configuration endpoint should support PATCH updates");
    assert.ok(serverSource.includes("updateSkillIntegrationConfig(data, skillConfigMatch[1], body)"), "Skill configuration endpoint should save updates through the registry helper");
    assert.ok(serverSource.includes("capability: compactSkillCapabilityForClient(capability)"), "Skill configuration endpoint should return owner-facing capability records");
    assert.ok(appSource.includes("item.ownerVisibleSummary"), "Integration Center should prefer backend owner-visible summaries");
    assert.ok(appSource.includes("item.ownerNextStep"), "Integration Center should prefer backend owner-visible next steps");
    assert.ok(appSource.includes("item.ownerStatusLabel"), "Integration Center should prefer backend owner-visible status labels");
    assert.ok(appSource.includes("plugin.productionStatusLabel"), "Integration Center should render production readiness labels");
    assert.ok(appSource.includes("plugin-production-pill"), "Integration Center should style production readiness status pills");
    assert.ok(appSource.includes("skillMarketplaceNotice"), "Skill Marketplace should show in-page runtime notices instead of browser alerts");
    assert.ok(appSource.includes("marketplace-governance"), "Skill Marketplace should render approval/install/smoke/rollback governance state");
    assert.ok(appSource.includes("marketplaceApprovalForEntry(entry, \"approved\")"), "Isolated install actions should require an approved skill install request");
    assert.ok(appSource.includes("data-marketplace-real-approval"), "Skill Marketplace should require explicit permission before real install execution");
    assert.ok(appSource.includes("data-marketplace-real-install"), "Skill Marketplace should expose a real install action separate from dry-run planning");
    assert.ok(appSource.includes("/api/skills/rollback"), "Skill Marketplace rollback action should call the runtime rollback API");
    assert.ok(appSource.includes("function marketplaceRollbackSnapshotId"), "Skill Marketplace should resolve rollback snapshot ids from isolated install records");
    assert.ok(appSource.includes("data-marketplace-rollback-id"), "Skill Marketplace rollback buttons should carry the selected rollback snapshot id");
    assert.ok(appSource.includes("rollbackId: button.dataset.marketplaceRollbackId"), "Skill Marketplace rollback calls should submit rollbackId to the runtime API");
    assert.ok(appSource.includes("function marketplacePackageProtocolText"), "Skill Marketplace should display signed skill_package protocol status");
    assert.ok(appSource.includes("function marketplacePackageFormatText"), "Skill Marketplace should display supported skill_package format status");
    assert.ok(appSource.includes("function marketplaceSecurityText"), "Skill Marketplace should show permission/security review status");
    assert.ok(appSource.includes("function marketplaceInstallStageText"), "Skill Marketplace should show install stage instead of a vague ready state");
    assert.ok(appSource.includes("function marketplaceRiskChecklist"), "Skill Marketplace should render a production admission checklist");
    assert.ok(appSource.includes("marketplace-risk-list"), "Skill Marketplace should style production admission checks");
    assert.ok(serverSource.includes("function buildWebResearchUsageAudit"), "Built-in web_research should record provider usage and estimated cost");
    assert.ok(serverSource.includes("function buildWebResearchProviderHealth"), "Built-in web_research should record provider health for system-owned search");
    assert.ok(serverSource.includes("function buildOriginalMissionResumePlan"), "Capability acquisition lifecycle should build a reusable original mission resume plan");
    assert.ok(serverSource.includes("continuedOriginalMission"), "Executor should record whether the original mission continued after acquisition");
    assert.ok(runtimeSource.includes("originalMissionResume"), "Skill Runtime resolution reports should persist original mission resume metadata");
    assert.ok(serverSource.includes("function buildImageGenerationUsageAudit"), "Image generation should record provider usage and estimated cost");
    assert.ok(serverSource.includes("function buildImageGenerationProviderHealth"), "Image generation should expose provider health and commercial SLA caveats");
    assert.ok(appSource.includes("包格式"), "Skill Marketplace detail should expose package format");
    assert.ok(appSource.includes("安装阶段"), "Skill Marketplace detail should expose install stage");
    assert.ok(appSource.includes("安全审查"), "Skill Marketplace detail should expose security review");
    assert.ok(appSource.includes("回滚快照"), "Skill Marketplace detail should expose rollback snapshots");
    assert.ok(!appSource.includes("回滚入口已就绪"), "Skill Marketplace must not show fake rollback-ready alerts");
    assert.ok(serverSource.includes("sanitizeSkillInstallApprovalForClient"), "Server should sanitize skill install approvals for the frontend");
    assert.ok(serverSource.includes("realInstallApproved"), "Server should persist explicit real-install approval separately from dry-run approval");
    assert.ok(serverSource.includes("SKILL_ROLLBACK_ID_REQUIRED"), "Server should block rollback requests that do not name an explicit rollback snapshot id");
    assert.ok(serverSource.includes("clientState.skillInstallApprovals"), "Client state should include skill install approval status");
    assert.ok(serverSource.includes("productionStatusLabel"), "Server should expose owner-facing production readiness labels");
    assert.ok(serverSource.includes("productionReady: readiness.productionReady"), "Server should expose productionReady separately from ready/configured");
    assert.ok(runtimeSource.includes("function validateSkillPackageProtocol"), "Skill Runtime should validate third-party skill_package protocol metadata");
    assert.ok(runtimeSource.includes("function verifySkillPackageArtifact"), "Skill Runtime should verify real skill_package artifacts before promotion");
    assert.ok(runtimeSource.includes("DOWNLOAD_SKILL_PACKAGE_SCRIPT"), "Skill Runtime should download or copy skill_package artifacts inside isolated runtime");
    assert.ok(runtimeSource.includes("EXTRACT_SKILL_PACKAGE_MANIFEST_SCRIPT"), "Skill Runtime should extract skill manifests from skill_package artifacts");
    assert.ok(runtimeSource.includes("SKILL_PACKAGE_ARTIFACT_MISSING"), "Skill Runtime should block skill_package promotion when the artifact is missing");
    assert.ok(runtimeSource.includes("SKILL_PACKAGE_DIGEST_MISMATCH"), "Skill Runtime should block skill_package promotion when the digest does not match");
    assert.ok(runtimeSource.includes("SUPPORTED_SKILL_PACKAGE_FORMATS"), "Skill Runtime should restrict skill_package promotion to supported package formats");
    assert.ok(runtimeSource.includes("SKILL_PACKAGE_FORMAT_UNSUPPORTED"), "Skill Runtime should block unsupported skill_package formats");
    assert.ok(runtimeSource.includes("packageProtocolRequired"), "Skill Runtime approvals should mark skill_package protocol metadata as required");
    assert.ok(runtimeSource.includes("packageProtocol:"), "Skill Runtime install records should persist skill_package protocol metadata");
    assert.ok(runtimeSource.includes("packageVerification"), "Skill Runtime lock and install records should persist package verification evidence");
    assert.ok(runtimeSource.includes("function auditInstalledSkillProductionReadiness"), "Skill Runtime should audit installed skills before marking them production-ready");
    assert.ok(runtimeSource.includes("SKILL_LOCK_MISSING"), "Installed skill audit should block skills without a lock file");
    assert.ok(runtimeSource.includes("SKILL_INSTALL_RECORD_MISSING"), "Installed skill audit should block skills without an install record");
    assert.ok(runtimeSource.includes("SKILL_MANIFEST_LOCK_MISMATCH"), "Installed skill audit should detect manifest/lock mismatches");
    assert.ok(runtimeSource.includes("SKILL_SECURITY_REVIEW_MISSING"), "Installed skill audit should require security review evidence");
    assert.ok(skillRuntimeTestSource.includes("auditInstalledSkillProductionReadiness"), "Skill runtime regression should cover installed skill production readiness audit");
    assert.ok(skillRuntimeTestSource.includes("manifest-only skills must not be production-ready"), "Regression should block manifest-only fake skills");
    assert.ok(skillRuntimeTestSource.includes("unpinned external skills must not pass production readiness"), "Regression should block unpinned external skills");
    assert.ok(skillRuntimeTestSource.includes("digest-mismatched skill_package installs must not pass production readiness"), "Regression should block digest-mismatched skill packages");
    assert.ok(serverSource.includes("auditInstalledSkillProductionReadiness"), "Server registry should enforce installed skill production audit");
    assert.ok(serverSource.includes("installedSkillAuditStatus"), "Server registry should expose installed skill audit status to CEO/UI readiness");
    assert.ok(serverSource.includes("installed_audit_blocked"), "Production readiness should block installed skills that fail audit");
    for (const selector of ["data-test-skill", "data-config-skill", "data-validate-skill", "data-skill-toggle"]) {
      assert.ok(appSource.includes(selector), `Integration Center should expose ${selector} actions`);
    }
    assert.ok(appSource.includes("function openDocumentMarkdownModal"), "Frontend should provide an in-page Markdown preview modal");
    assert.ok(appSource.includes("data-document-markdown-mission"), "Markdown deliverables should use a modal trigger instead of a direct file link");
    assert.ok(appSource.includes("renderMarkdownContent(readmeModal.content)"), "Markdown preview modal should render Markdown content inside the workbench");
    assert.ok(appSource.includes("function openManifestModal"), "Delivery manifests should open in an in-page modal");
    assert.ok(appSource.includes("data-manifest-mission"), "Delivery manifest actions should use a modal trigger");
    assert.ok(appSource.includes("function openReadmeModal"), "README delivery notes should open in an in-page modal");
    assert.ok(appSource.includes("function repairMojibakeText"), "Frontend should repair legacy mojibake text before owner-visible rendering");
    assert.ok(appSource.includes("app.innerHTML = repairRenderedHtml(html)"), "Frontend shell should run owner-visible HTML through the text repair layer");
    for (const [broken, fixed] of [
      ["CEO 宸ヤ綔鍙?", "CEO 工作台"],
      ["浜や粯浜х墿", "交付产物"],
      ["鏁版嵁婧?", "数据源"],
      ["闆嗘垚涓績", "集成中心"],
    ]) {
      assert.ok(appSource.includes(`["${broken}", "${fixed}"]`), `Frontend should repair ${broken} to ${fixed}`);
    }

    for (const requiredScript of [
      "scripts/platform-safety-regression-check.js",
      "scripts/skill-capability-regression-check.js",
      "scripts/skill-platform-e2e-regression-check.js",
      "scripts/skill-production-readiness-check.js",
      "scripts/mission-plan-architecture-check.js",
      "scripts/mission-plan-behavior-check.js",
      "scripts/docreader-production-audit.js",
      "scripts/docreader-image-vision-audit.js",
      "scripts/goal-coverage-audit.js",
    ]) {
      assert.ok(packageJson.scripts.test.includes(requiredScript), `npm test should run ${requiredScript}`);
    }

    for (const evidence of [
      "semantic direct reply should not create a mission",
      "semantic direct reply should not dispatch worker runs",
      "semantic direct reply should not create meaningless tool runs",
      "production routing must not reintroduce keyword-based fast reply branches",
      "concrete commands must not fall back to legacy keyword dispatch when CEO Brain is unavailable",
      "SKILL_CAPABILITY_NOT_READY",
      "MISSING_SMTP_CONFIG",
      "MISSING_RECIPIENT",
      "executeMissionPlanCapabilityAdapters",
      "PDF price clause extraction E2E should execute document and Azure adapters",
      "multi-skill launch E2E should execute seven skill adapters",
      "app E2E should pass QA after real app files exist",
      "context memory should resolve the previous recipient",
    ]) {
      assert.ok(e2eSource.includes(evidence), `E2E regression should cover: ${evidence}`);
    }

    for (const [id] of expectedSkills) {
      assert.ok(skillRegressionSource.includes(id), `skill regression should mention ${id}`);
    }
    assert.ok(skillRegressionSource.includes('mode: "real"'), "skill regression should cover real adapter paths");
    assert.ok(
      missionPlanBehaviorSource.includes("Verifier rejects CEO planning reply that pretends email was already sent"),
      "mission-plan behavior regression should reject CEO fake email-sent claims",
    );
    assert.ok(
      missionPlanBehaviorSource.includes("Verifier allows future-tense email delivery promise"),
      "mission-plan behavior regression should allow future-tense delivery promises",
    );
    assert.ok(
      missionPlanBehaviorSource.includes("Markdown deliverable records markdown as primary format")
        && missionPlanBehaviorSource.includes("CS keeps Markdown as delivery attachment"),
      "mission-plan behavior regression should prove CEO Markdown promises stay Markdown through Code/QA/CS",
    );
    assert.ok(
      missionPlanBehaviorSource.includes("Uploaded PDF summary Markdown contains parsed PDF content")
        && missionPlanBehaviorSource.includes("Uploaded PDF summary Markdown does not contain placeholder text"),
      "mission-plan behavior regression should prove uploaded PDF summaries use parsed content and no placeholders",
    );
    assert.ok(imageVisionAuditSource.includes("DOC_VISION_OCR_MOCK"), "image vision audit should use deterministic mock vision by default");
    assert.ok(!/GEMINI_API_KEY is required for image vision audit/.test(imageVisionAuditSource), "image vision audit must not require live Gemini/network credentials");

    console.log("Goal coverage audit passed.");
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
