const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const JSZip = require("jszip");

const {
  buildClientState,
  buildCeoContextMemory,
  buildSkillCapabilityRegistry,
  buildSkillCapabilitiesForModel,
  blockedCeoResultFromError,
  buildRemotionEntrySource,
  executeMissionPlanCapabilityAdapters,
  executeSkillCapability,
  normalizeMissionPlan,
  skillIdsFromMissionPlan,
  testSkillCapability,
  updateSkillIntegrationConfig,
  validateSkillCapability,
  verifyMissionPlan,
} = require("../server");

const expectedSkillIds = [
  "composio_external_apps",
  "google_workspace",
  "document_office",
  "azure_document_intelligence",
  "firecrawl_web_access",
  "web_research",
  "webapp_testing",
  "cloudflare_runtime",
  "vercel_runtime",
  "netlify_runtime",
  "courier_notifications",
  "sentry_observability",
  "remotion_video",
  "image_generation",
  "typefully_social",
  "better_auth_identity",
];

const clientHiddenSystemSkillIds = new Set([
  "web_research",
]);

const expectedClientVisibleSkillIds = expectedSkillIds.filter((id) => !clientHiddenSystemSkillIds.has(id));

const externalConfigRequiredSkillIds = [
  "composio_external_apps",
  "google_workspace",
  "azure_document_intelligence",
  "firecrawl_web_access",
  "cloudflare_runtime",
  "vercel_runtime",
  "netlify_runtime",
  "courier_notifications",
  "sentry_observability",
  "typefully_social",
];

const mockOutputAssertions = {
  composio_external_apps(output) {
    assert.equal(output.appAction?.status, "completed", "Composio mock should return a completed app action");
  },
  google_workspace(output) {
    assert.ok(output.gmail?.read?.[0]?.attachments?.length, "Google Workspace mock should read Gmail attachments");
    assert.equal(output.gmail?.sent?.status, "sent", "Google Workspace mock should send mail");
    assert.ok(output.drive?.files?.length, "Google Workspace mock should expose Drive files");
    assert.ok(output.sheets?.rowsWritten > 0, "Google Workspace mock should write Sheets rows");
    assert.ok(output.calendar?.eventId, "Google Workspace mock should create a Calendar event");
    assert.ok(output.docs?.documentId, "Google Workspace mock should write a Docs document");
  },
  document_office(output) {
    const types = (output.documents || []).map((item) => item.type);
    for (const type of ["pdf", "docx", "xlsx", "pptx"]) {
      assert.ok(types.includes(type), `Document Office mock should parse ${type}`);
    }
    assert.equal(output.deliverable?.type, "markdown", "Document Office mock should produce a Markdown deliverable by default");
  },
  azure_document_intelligence(output) {
    assert.ok(output.layout?.tables?.length, "Azure Document Intelligence mock should extract tables");
    assert.ok(output.search?.retrieval?.[0]?.citation, "Azure Document Intelligence mock should return traceable citations");
    assert.equal(output.search?.reranked, true, "Azure Document Intelligence mock should cover rerank");
  },
  firecrawl_web_access(output) {
    assert.ok(output.scrape?.markdown?.includes("Pricing"), "Firecrawl mock should return page markdown");
    assert.equal(output.changeDetection?.changed, true, "Firecrawl mock should detect page changes");
  },
  web_research(output) {
    assert.ok(output.research?.sources?.length >= 2, "Web research mock should return traceable sources");
    assert.ok(output.research?.citations?.every((item) => /^https?:\/\//.test(item)), "Web research mock should expose URL citations");
  },
  webapp_testing(output) {
    assert.ok(output.qa?.assertions?.every((item) => item.status === "passed"), "Webapp QA mock should pass assertions");
  },
  cloudflare_runtime(output) {
    assert.ok(output.deployment?.publicUrl, "Cloudflare mock should produce a public URL");
    assert.ok(output.deployment?.durableObjects?.length, "Cloudflare mock should include Durable Objects");
    assert.ok(output.deployment?.schedules?.length, "Cloudflare mock should include schedules");
  },
  vercel_runtime(output) {
    assert.ok(output.deployment?.publicUrl, "Vercel mock should produce a public URL");
    assert.equal(output.deployment?.provider, "vercel", "Vercel mock should identify its provider");
  },
  netlify_runtime(output) {
    assert.ok(output.deployment?.publicUrl, "Netlify mock should produce a public URL");
    assert.equal(output.deployment?.provider, "netlify", "Netlify mock should identify its provider");
  },
  courier_notifications(output) {
    assert.ok(output.notification?.channels?.includes("email"), "Courier mock should include email channel");
    assert.ok(output.notification?.fallback?.length, "Courier mock should include fallback channels");
  },
  sentry_observability(output) {
    assert.ok(output.issue?.assignedTo?.includes("QA Agent"), "Sentry mock should route errors to QA");
    assert.equal(output.issue?.regressionCandidate, true, "Sentry mock should create regression candidates");
  },
  remotion_video(output) {
    assert.equal(output.video?.format, "mp4", "Remotion mock should produce an MP4 artifact");
    assert.equal(output.video?.status, "rendered", "Remotion mock should render a video task");
  },
  image_generation(output) {
    assert.equal(output.image?.status, "generated", "Image generation mock should produce an image artifact");
    assert.ok(["png", "svg"].includes(output.image?.format), "Image generation mock should expose a supported image format");
  },
  typefully_social(output) {
    assert.ok(output.social?.posts?.length >= 2, "Typefully mock should draft social posts");
    assert.equal(output.social?.status, "scheduled", "Typefully mock should schedule posts");
  },
  better_auth_identity(output) {
    assert.ok(output.auth?.organizationId, "Better Auth mock should create an organization");
    assert.ok(output.auth?.roles?.includes("owner"), "Better Auth mock should include owner role");
    assert.equal(output.auth?.twoFactorRequired, true, "Better Auth mock should enforce 2FA");
  },
};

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
  "BRAVE_SEARCH_API_KEY",
  "BING_SEARCH_API_KEY",
  "TAVILY_API_KEY",
  "SERPER_API_KEY",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "VERCEL_TOKEN",
  "VERCEL_TEAM_ID",
  "NETLIFY_AUTH_TOKEN",
  "NETLIFY_SITE_ID",
  "COURIER_AUTH_TOKEN",
  "SENTRY_AUTH_TOKEN",
  "SENTRY_ORG",
  "TYPEFULLY_API_KEY",
  "BETTER_AUTH_SECRET",
];

function makeData(profile = {}) {
  return {
    profile,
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

const realPreflightConfigBySkillId = {
  composio_external_apps: { apiKey: "test-composio-key" },
  google_workspace: { accessToken: "test-google-access-token", connectionVerifiedAt: "2026-08-15T00:00:00.000Z" },
  azure_document_intelligence: {
    endpoint: "https://example-document-intelligence.cognitiveservices.azure.com",
    apiKey: "test-azure-document-key",
    searchEndpoint: "https://example-search.search.windows.net",
    searchKey: "test-azure-search-key",
  },
  firecrawl_web_access: { apiKey: "test-firecrawl-key" },
  cloudflare_runtime: { apiKey: "test-cloudflare-token", accountId: "test-cloudflare-account" },
  vercel_runtime: { accessToken: "test-vercel-token" },
  netlify_runtime: { accessToken: "test-netlify-token" },
  courier_notifications: { apiKey: "test-courier-token" },
  sentry_observability: { apiKey: "test-sentry-token", orgId: "test-sentry-org" },
  typefully_social: { apiKey: "test-typefully-token" },
};

async function writePptxFixture(filePath) {
  const zip = new JSZip();
  zip.file("ppt/slides/slide1.xml", [
    '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">',
    "<p:cSld><p:spTree><p:sp><p:txBody>",
    "<a:p><a:r><a:t>Document Office Adapter PPTX Fixture</a:t></a:r></a:p>",
    "<a:p><a:r><a:t>CEO can parse slide text through the real skill adapter.</a:t></a:r></a:p>",
    "</p:txBody></p:sp></p:spTree></p:cSld>",
    "</p:sld>",
  ].join(""));
  fs.writeFileSync(filePath, await zip.generateAsync({ type: "nodebuffer" }));
}

function makeWatchPlan(requiredCapabilities = []) {
  return normalizeMissionPlan(
    {
      planVersion: "mission-plan.v1",
      missionTitle: "Web price watch",
      missionType: "recurring_business_watch",
      understanding: "Monitor a public web page and produce a short daily list.",
      relationToPrevious: "new_mission",
      shouldCreateNewMission: true,
      requiresUserInput: false,
      priority: "normal",
      ceoReply: "I will create the watch mission and report blockers before running it.",
      requiredCapabilities,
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
      tasks: [],
      deliverables: [
        {
          id: "deliverable_watch",
          type: "watch_mission",
          title: "Daily price watch",
          ownerVisibleResult: "A one-screen list with up to five changed prices.",
          outputFormat: "dashboard",
          channel: "workspace",
          recipient: "",
          artifactId: "",
          sourceType: "web",
          watchRule: "Check price changes every morning.",
          outputLimit: 5,
          cadence: { value: 1, unit: "day", timeOfDay: "08:00" },
          status: "planned",
        },
      ],
    },
    "Every morning at 8, monitor a web price page and give me at most five changes.",
    {},
  );
}

async function main() {
  const savedEnv = {};
  for (const key of envKeysToIsolate) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }

  try {
    const data = makeData();
    const registry = buildSkillCapabilityRegistry(data);
    const ids = registry.map((item) => item.id);

    assert.ok(registry.length >= expectedSkillIds.length, "registry should expose the requested skill groups plus manifest skills");
    for (const id of expectedSkillIds) {
      assert.ok(ids.includes(id), `missing skill capability: ${id}`);
    }

    for (const capability of registry) {
      assert.ok(capability.name, `${capability.id} should have a name`);
      assert.ok(capability.provider, `${capability.id} should have a provider`);
      assert.ok(capability.category, `${capability.id} should have a category`);
      assert.ok(Array.isArray(capability.capabilities) && capability.capabilities.length, `${capability.id} should list capabilities`);
      assert.deepEqual(capability.adapterModes, ["mock", "real"], `${capability.id} should expose mock and real adapter modes`);
      assert.deepEqual(capability.interface, ["testConnection", "execute", "validate"], `${capability.id} should expose the standard connector interface`);
      assert.ok(capability.actions?.testConnection && capability.actions?.execute && capability.actions?.validate, `${capability.id} should expose action endpoints`);
      assert.equal(capability.mockStatus, "ready", `${capability.id} mock adapter should be ready`);
      assert.equal(typeof capability.enabled, "boolean", `${capability.id} should expose whether the skill is enabled`);
      assert.equal(capability.disabled, !capability.enabled, `${capability.id} disabled should be the inverse of enabled`);
    }

    for (const id of expectedSkillIds) {
      const testResult = await testSkillCapability(data, id, { mode: "mock" });
      assert.equal(testResult.toolRun.status, "completed", `${id} mock testConnection should complete`);
      const executeResult = await executeSkillCapability(data, id, { sample: true }, { mode: "mock" });
      assert.equal(executeResult.toolRun.status, "completed", `${id} mock execute should complete`);
      assert.equal(executeResult.toolRun.output.adapterMode, "mock", `${id} mock execute should identify adapter mode`);
      assert.ok(executeResult.toolRun.output.ownerVisibleSummary, `${id} mock execute should return owner-visible summary`);
      mockOutputAssertions[id](executeResult.toolRun.output);
      const validateResult = validateSkillCapability(data, id, { mode: "mock" });
      assert.equal(validateResult.validation.status, "ready", `${id} mock validate should be ready`);
    }

    const realBlocked = await testSkillCapability(makeData(), "firecrawl_web_access", { mode: "real" });
    assert.equal(realBlocked.toolRun.status, "blocked", "Firecrawl real preflight must block without API key");
    assert.match(realBlocked.toolRun.error, /Missing configuration/i, "blocked preflight should explain missing configuration");
    const validateBlocked = validateSkillCapability(makeData(), "firecrawl_web_access", { mode: "real" });
    assert.equal(validateBlocked.validation.status, "blocked", "Firecrawl real validation must block without API key");

    for (const id of externalConfigRequiredSkillIds) {
      const emptyRealPreflight = await testSkillCapability(makeData(), id, { mode: "real" });
      assert.equal(emptyRealPreflight.toolRun.status, "blocked", `${id} real testConnection must block without configuration`);
      assert.ok(emptyRealPreflight.toolRun.output?.missingConfig?.length, `${id} blocked preflight should list missing configuration`);
      assert.equal(emptyRealPreflight.toolRun.output?.safeToExecute, false, `${id} blocked preflight should not be safe to execute`);
      assert.equal(emptyRealPreflight.toolRun.output?.connectionVerified, false, `${id} blocked preflight should not claim provider connectivity`);
      assert.equal(emptyRealPreflight.toolRun.output?.externalProviderContacted, false, `${id} blocked preflight should not contact a provider`);
    }

    for (const id of externalConfigRequiredSkillIds) {
      const configuredRemote = makeData();
      const capability = updateSkillIntegrationConfig(configuredRemote, id, {
        enabled: true,
        mode: "real",
        ...realPreflightConfigBySkillId[id],
      });
      assert.equal(capability.status, "ready", `${id} should be ready when required configuration is present`);
      const preflight = await testSkillCapability(configuredRemote, id, { mode: "real" });
      if (id === "google_workspace") {
        assert.equal(preflight.toolRun.status, "blocked", "A placeholder Google token must fail the mandatory live provider preflight");
        assert.equal(preflight.toolRun.output?.connectionVerified, false, "A rejected Google token must not be marked verified");
        assert.equal(preflight.toolRun.output?.externalProviderContacted, true, "Google preflight should record the attempted provider contact");
        continue;
      }
      assert.equal(preflight.toolRun.status, "completed", `${id} real preflight should complete after configuration is present`);
      assert.equal(preflight.toolRun.output?.adapterMode, "real", `${id} preflight should identify real adapter mode`);
      assert.equal(preflight.toolRun.output?.preflightType, "configuration", `${id} remote preflight should only verify configuration by default`);
      assert.equal(preflight.toolRun.output?.verifiedScope, "configuration_present_only", `${id} remote preflight should declare configuration-only scope`);
      assert.equal(preflight.toolRun.output?.connectionVerified, false, `${id} preflight must not claim live provider connectivity`);
      assert.equal(preflight.toolRun.output?.runtimeVerified, false, `${id} remote preflight should not be reported as a local runtime check`);
      assert.equal(preflight.toolRun.output?.externalProviderContacted, false, `${id} remote preflight should not contact provider by default`);
      assert.equal(preflight.toolRun.output?.safeToExecute, true, `${id} configured remote preflight should be eligible for concrete execution`);
      assert.equal(preflight.toolRun.output?.requiresLiveAction, true, `${id} configured remote preflight should require a later live action for provider verification`);
      assert.ok(preflight.toolRun.output?.evidence?.requiredConfig?.length, `${id} preflight should include non-secret configuration evidence`);
      assert.doesNotMatch(
        JSON.stringify(preflight.toolRun.output),
        /test-(composio|google|azure|firecrawl|cloudflare|courier|sentry|typefully)/i,
        `${id} preflight output must not leak configured test credentials`,
      );
      assert.doesNotMatch(
        preflight.toolRun.output?.message || "",
        /production preflight passed|connection verified|provider connected|live connection/i,
        `${id} preflight wording must not imply a live provider connection`,
      );
    }

    const labelOnly = makeData();
    const labelOnlyCapability = updateSkillIntegrationConfig(labelOnly, "firecrawl_web_access", {
      enabled: true,
      accountLabel: "Display name only",
    });
    assert.equal(labelOnlyCapability.status, "needs_config", "display-only account labels must not fake a production connection");

    const composioData = makeData();
    updateSkillIntegrationConfig(composioData, "composio_external_apps", {
      enabled: true,
      mode: "real",
      apiKey: "composio-test-token",
    });
    const composioPlan = await executeSkillCapability(composioData, "composio_external_apps", {
      action: "generate_action_plan",
      app: "hubspot",
      appAction: "create_follow_up_task",
      payload: { customer: "Acme", due: "tomorrow" },
    }, { mode: "real" });
    assert.equal(composioPlan.toolRun.status, "completed", "Composio should generate an auditable external-app action plan without hitting the provider");
    assert.equal(composioPlan.toolRun.output.result, "composio_action_plan_ready", "Composio action plan should be explicit");
    assert.equal(composioPlan.toolRun.output.appActionPlan?.app, "hubspot", "Composio action plan should preserve target app");
    assert.equal(composioPlan.toolRun.output.appActionPlan?.action, "create_follow_up_task", "Composio action plan should preserve target app action");
    assert.ok(fs.existsSync(composioPlan.toolRun.output.appActionPlan?.planPath), "Composio action plan should be written to disk");
    const composioMissingEndpoint = await executeSkillCapability(composioData, "composio_external_apps", {
      app: "hubspot",
      payload: { customer: "Acme" },
    }, { mode: "real" });
    assert.equal(composioMissingEndpoint.toolRun.status, "blocked", "Composio real execution must block without an execution endpoint");
    assert.equal(composioMissingEndpoint.toolRun.output.code, "REAL_ADAPTER_ENDPOINT_REQUIRED", "Composio execution block should identify missing endpoint");

    const googleRefreshOnly = makeData();
    const googleRefreshOnlyCapability = updateSkillIntegrationConfig(googleRefreshOnly, "google_workspace", {
      enabled: true,
      refreshToken: "refresh-token-without-client",
    });
    assert.equal(googleRefreshOnlyCapability.status, "needs_config", "Google refresh token alone must not fake a production connection");
    const googleRefreshOnlyReal = await executeSkillCapability(googleRefreshOnly, "google_workspace", {}, { mode: "real" });
    assert.equal(googleRefreshOnlyReal.toolRun.status, "blocked", "Google real adapter should block when refresh-token client credentials are missing");

    const googleActionData = makeData();
    updateSkillIntegrationConfig(googleActionData, "google_workspace", {
      enabled: true,
      accessToken: "dummy-access-token",
      connectionVerifiedAt: "2026-08-15T00:00:00.000Z",
    });
    const googleEmailApproval = await executeSkillCapability(googleActionData, "google_workspace", {
      action: "send_email",
      to: "owner@example.test",
      subject: "Approval gate",
      body: "This call must stop before contacting Google.",
    }, { mode: "real" });
    assert.equal(googleEmailApproval.toolRun.status, "approval_required", "Google Workspace email writes must require explicit approval");
    assert.deepEqual(googleEmailApproval.toolRun.invocation?.permissions, ["network_write"], "Google Workspace writes must request only the action-specific write permission");
    const googleDriveMissing = await executeSkillCapability(googleActionData, "google_workspace", { action: "get_drive_file" }, { mode: "real" });
    assert.equal(googleDriveMissing.toolRun.status, "blocked", "Drive file action should block without fileId");
    assert.equal(googleDriveMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Drive file block should identify missing business input");
    const googleSheetMissing = await executeSkillCapability(googleActionData, "google_workspace", { action: "append_sheet", values: [["lead", "risk"]], approved: true }, { mode: "real" });
    assert.equal(googleSheetMissing.toolRun.status, "blocked", "Sheets append action should block without spreadsheetId");
    assert.equal(googleSheetMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Sheets block should identify missing business input");
    const googleCalendarMissing = await executeSkillCapability(googleActionData, "google_workspace", { action: "create_calendar_event", approved: true }, { mode: "real" });
    assert.equal(googleCalendarMissing.toolRun.status, "blocked", "Calendar event action should block without event fields");
    assert.equal(googleCalendarMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Calendar block should identify missing business input");
    const googleDocMissing = await executeSkillCapability(googleActionData, "google_workspace", { action: "create_doc", approved: true }, { mode: "real" });
    assert.equal(googleDocMissing.toolRun.status, "blocked", "Docs create action should block without title");
    assert.equal(googleDocMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Docs block should identify missing business input");

    const cloudflareLabelOnly = makeData();
    const cloudflareLabelOnlyCapability = updateSkillIntegrationConfig(cloudflareLabelOnly, "cloudflare_runtime", {
      enabled: true,
      apiKey: "cf-token",
      accountLabel: "Display only account",
    });
    assert.equal(cloudflareLabelOnlyCapability.status, "needs_config", "Cloudflare display labels must not replace account id");
    const cloudflarePlanData = makeData();
    updateSkillIntegrationConfig(cloudflarePlanData, "cloudflare_runtime", {
      enabled: true,
      mode: "real",
      apiKey: "cf-token",
      accountId: "cf-account-id",
    });
    const cloudflarePlan = await executeSkillCapability(cloudflarePlanData, "cloudflare_runtime", {
      action: "generate_deployment_plan",
      workerName: "owner-watch-worker",
      cron: "0 8 * * *",
      ownerVisibleSummary: "Daily owner watch mission runtime.",
    }, { mode: "real" });
    assert.equal(cloudflarePlan.toolRun.status, "completed", "Cloudflare real adapter should generate a deployment package without network deployment");
    assert.equal(cloudflarePlan.toolRun.output.result, "cloudflare_deployment_plan_generated", "Cloudflare plan action should be explicit");
    assert.ok(fs.existsSync(cloudflarePlan.toolRun.output.deploymentPlan?.files?.worker), "Cloudflare plan should write worker.js");
    assert.ok(fs.existsSync(cloudflarePlan.toolRun.output.deploymentPlan?.files?.wrangler), "Cloudflare plan should write wrangler.toml");
    assert.ok(cloudflarePlan.toolRun.output.deploymentPlan?.capabilities?.durableObjects?.includes("MissionState"), "Cloudflare plan should include Durable Object");
    assert.ok(cloudflarePlan.toolRun.output.deploymentPlan?.capabilities?.scheduledJobs?.includes("0 8 * * *"), "Cloudflare plan should include scheduled job");
    assert.equal(cloudflarePlan.toolRun.output.deploymentPlan?.capabilities?.emailWorkerHandler, true, "Cloudflare plan should include email worker handler");

    const sentryLabelOnly = makeData();
    const sentryLabelOnlyCapability = updateSkillIntegrationConfig(sentryLabelOnly, "sentry_observability", {
      enabled: true,
      apiKey: "sentry-token",
      accountLabel: "Display only org",
    });
    assert.equal(sentryLabelOnlyCapability.status, "needs_config", "Sentry display labels must not replace org id");
    const sentryData = makeData();
    updateSkillIntegrationConfig(sentryData, "sentry_observability", {
      enabled: true,
      mode: "real",
      apiKey: "sentry-token",
      orgId: "owner-org",
    });
    const sentryTriage = await executeSkillCapability(sentryData, "sentry_observability", {
      action: "triage_events",
      events: [
        {
          id: "evt_checkout",
          title: "Checkout page TypeError",
          level: "error",
          count: 12,
          userCount: 5,
          culprit: "/checkout",
          tags: [["workflow", "payment"]],
        },
        {
          id: "evt_llm",
          title: "DeepSeek timeout in CEO planner",
          level: "warning",
          count: 7,
          userCount: 0,
          tags: [["ai_call", "deepseek"], ["worker", "CEO"]],
        },
      ],
    }, { mode: "real" });
    assert.equal(sentryTriage.toolRun.status, "completed", "Sentry triage should complete from local event payloads");
    assert.equal(sentryTriage.toolRun.output.result, "sentry_triage_plan_generated", "Sentry triage should be an explicit local plan action");
    assert.ok(fs.existsSync(sentryTriage.toolRun.output.triagePlan?.planPath), "Sentry triage plan should be written to disk");
    assert.ok(sentryTriage.toolRun.output.triagePlan?.qaBacklog?.length, "Sentry triage should create QA regression backlog items");
    assert.ok(sentryTriage.toolRun.output.triagePlan?.csFollowUps?.length, "Sentry triage should create CS follow-up items for impacted users");
    assert.ok(sentryTriage.toolRun.output.triagePlan?.aiObservability?.detectedAiEvents?.includes("evt_llm"), "Sentry triage should detect AI call events");
    const sentrySetup = await executeSkillCapability(sentryData, "sentry_observability", {
      action: "setup_monitoring_plan",
      project: "ai-workbench",
    }, { mode: "real" });
    assert.equal(sentrySetup.toolRun.status, "completed", "Sentry setup plan should complete without network deployment");
    assert.equal(sentrySetup.toolRun.output.result, "sentry_monitoring_plan_generated", "Sentry setup should be an explicit monitoring plan action");
    assert.ok(fs.existsSync(sentrySetup.toolRun.output.monitoringPlan?.planPath), "Sentry monitoring setup plan should be written to disk");
    assert.ok(sentrySetup.toolRun.output.monitoringPlan?.requiredTags?.includes("mission_id"), "Sentry setup should require mission correlation tags");

    const courierWebhook = makeData({
      notifications: {
        enabled: true,
        webhookUrl: "https://example.test/notify",
        defaultRecipient: "Ops group",
      },
    });
    const courierWebhookValidation = validateSkillCapability(courierWebhook, "courier_notifications", { mode: "real" });
    assert.equal(courierWebhookValidation.validation.status, "ready", "Courier real adapter should allow configured notification webhook fallback");
    const courierChatPlan = await executeSkillCapability(courierWebhook, "courier_notifications", {
      action: "generate_notification_plan",
      channels: ["chat"],
      body: "Daily watch report is ready.",
    }, { mode: "real" });
    assert.equal(courierChatPlan.toolRun.status, "completed", "Courier chat plan should complete with configured webhook");
    assert.equal(courierChatPlan.toolRun.output.result, "notification_plan_ready", "Courier chat-only plan should be ready");
    assert.ok(fs.existsSync(courierChatPlan.toolRun.output.notificationPlan?.planPath), "Courier notification plan should be written to disk");
    assert.equal(courierChatPlan.toolRun.output.notificationPlan?.channels?.[0]?.transport, "webhook", "Courier chat plan should use webhook transport");
    const courierFallbackPlan = await executeSkillCapability(courierWebhook, "courier_notifications", {
      action: "generate_notification_plan",
      channels: ["email", "chat", "sms"],
      primaryChannel: "email",
      to: "owner@example.com",
      body: "A risk signal needs owner review.",
    }, { mode: "real" });
    assert.equal(courierFallbackPlan.toolRun.status, "completed", "Courier fallback plan should complete as a plan even when some channels need config");
    assert.equal(courierFallbackPlan.toolRun.output.result, "notification_plan_needs_config", "Courier fallback plan should expose missing channel config");
    assert.ok(courierFallbackPlan.toolRun.output.notificationPlan?.fallback?.includes("chat"), "Courier fallback plan should include chat fallback");
    assert.ok(courierFallbackPlan.toolRun.output.notificationPlan?.missingConfig?.includes("courier.authToken"), "Courier fallback plan should require Courier token for email/sms when no token exists");

    const typefullyData = makeData();
    updateSkillIntegrationConfig(typefullyData, "typefully_social", {
      enabled: true,
      mode: "real",
      apiKey: "typefully-test-token",
    });
    const typefullyPlan = await executeSkillCapability(typefullyData, "typefully_social", {
      action: "generate_social_plan",
      campaign: "AI delivery launch",
      platforms: ["x", "linkedin"],
      text: "AI CEO turns founder commands into verified delivery missions.",
      scheduledAt: "2026-06-22T09:00:00.000Z",
    }, { mode: "real" });
    assert.equal(typefullyPlan.toolRun.status, "completed", "Typefully should generate a local publishing plan without posting");
    assert.equal(typefullyPlan.toolRun.output.result, "social_plan_ready", "Typefully publishing plan should be explicit");
    assert.equal(typefullyPlan.toolRun.output.socialPlan?.posts?.length, 2, "Typefully plan should create one post per platform");
    assert.ok(fs.existsSync(typefullyPlan.toolRun.output.socialPlan?.planPath), "Typefully social plan should be written to disk");
    const typefullyNeedsText = await executeSkillCapability(typefullyData, "typefully_social", {
      action: "generate_social_plan",
      platforms: ["x"],
    }, { mode: "real" });
    assert.equal(typefullyNeedsText.toolRun.status, "completed", "Typefully plan generation should complete with explicit missing content");
    assert.equal(typefullyNeedsText.toolRun.output.result, "social_plan_needs_input", "Typefully plan should expose missing post text");
    assert.ok(typefullyNeedsText.toolRun.output.socialPlan?.missingInput?.includes("text"), "Typefully plan should identify missing text");
    const typefullyDraftMissingText = await executeSkillCapability(typefullyData, "typefully_social", {
      action: "create_draft",
    }, { mode: "real" });
    assert.equal(typefullyDraftMissingText.toolRun.status, "blocked", "Typefully real draft creation must block without post text");
    assert.equal(typefullyDraftMissingText.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Typefully draft block should identify missing text");

    const azureData = makeData();
    updateSkillIntegrationConfig(azureData, "azure_document_intelligence", {
      enabled: true,
      endpoint: "https://example.cognitiveservices.azure.com",
      apiKey: "azure-doc-key",
      searchEndpoint: "https://example.search.windows.net",
      searchKey: "azure-search-key",
    });
    const azureAnalyzeMissing = await executeSkillCapability(azureData, "azure_document_intelligence", { action: "analyze_document" }, { mode: "real" });
    assert.equal(azureAnalyzeMissing.toolRun.status, "blocked", "Azure Document Intelligence should block without documentUrl/base64Source");
    assert.equal(azureAnalyzeMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Azure analyze block should identify missing document input");
    const azureSearchMissing = await executeSkillCapability(azureData, "azure_document_intelligence", { action: "search_documents", query: "price clause" }, { mode: "real" });
    assert.equal(azureSearchMissing.toolRun.status, "blocked", "Azure Search should block without indexName");
    assert.equal(azureSearchMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Azure Search block should identify missing index input");

    const configured = makeData();
    let firecrawl = updateSkillIntegrationConfig(configured, "firecrawl_web_access", {
      enabled: true,
      mode: "real",
      apiKey: "test-firecrawl-key",
    });
    assert.equal(firecrawl.status, "ready", "profile integration API key should make Firecrawl ready");
    const firecrawlRealPreflight = await testSkillCapability(configured, "firecrawl_web_access", { mode: "real" });
    assert.equal(firecrawlRealPreflight.toolRun.status, "completed", "configured Firecrawl real preflight should complete without calling provider");
    assert.equal(firecrawlRealPreflight.toolRun.output.preflightType, "configuration", "external preflight should be configuration-level by default");
    assert.equal(firecrawlRealPreflight.toolRun.output.connectionVerified, false, "configuration preflight must not claim provider connectivity");
    assert.doesNotMatch(firecrawlRealPreflight.toolRun.output.message, /production preflight passed/i, "preflight wording must not imply a live provider check");

    firecrawl = updateSkillIntegrationConfig(configured, "firecrawl_web_access", { enabled: false });
    assert.equal(firecrawl.status, "needs_config", "disabled integration should no longer be ready");
    assert.equal(firecrawl.enabled, false, "disabled integration should expose enabled=false");
    assert.equal(firecrawl.disabled, true, "disabled integration should expose disabled=true");
    assert.ok(firecrawl.missingConfig.includes("disabled"), "disabled integration should explain status");

    firecrawl = updateSkillIntegrationConfig(configured, "firecrawl_web_access", { enabled: true });
    assert.equal(firecrawl.status, "ready", "re-enabled integration should reuse stored secret without exposing it");
    const firecrawlRealMissingInput = await executeSkillCapability(configured, "firecrawl_web_access", {}, { mode: "real" });
    assert.equal(firecrawlRealMissingInput.toolRun.status, "blocked", "configured Firecrawl real execute should block when target URL is missing");
    assert.equal(firecrawlRealMissingInput.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "real Firecrawl block should identify missing business input");
    const firecrawlSearchMissing = await executeSkillCapability(configured, "firecrawl_web_access", { action: "search" }, { mode: "real" });
    assert.equal(firecrawlSearchMissing.toolRun.status, "blocked", "Firecrawl search should block without query");
    assert.equal(firecrawlSearchMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Firecrawl search block should identify missing query");
    const firecrawlCrawlMissing = await executeSkillCapability(configured, "firecrawl_web_access", { action: "crawl" }, { mode: "real" });
    assert.equal(firecrawlCrawlMissing.toolRun.status, "blocked", "Firecrawl crawl should block without target URL");
    assert.equal(firecrawlCrawlMissing.toolRun.output.code, "REAL_ADAPTER_INPUT_REQUIRED", "Firecrawl crawl block should identify missing URL");
    const firecrawlChange = await executeSkillCapability(configured, "firecrawl_web_access", {
      action: "change_detection",
      previousMarkdown: "# Pricing\nStarter 199\nPro 499",
      currentMarkdown: "# Pricing\nStarter 199\nPro 599",
    }, { mode: "real" });
    assert.equal(firecrawlChange.toolRun.status, "completed", "Firecrawl change detection should compare supplied snapshots without fake network success");
    assert.equal(firecrawlChange.toolRun.output.result, "page_change_checked", "Firecrawl change detection result should be explicit");
    assert.equal(firecrawlChange.toolRun.output.changeDetection?.changed, true, "Firecrawl change detection should report changed snapshots");
    const firecrawlInteractionPlan = await executeSkillCapability(configured, "firecrawl_web_access", {
      action: "interact_plan",
      url: "https://merchant.example.test/dashboard",
      selector: "[data-table='orders']",
    }, { mode: "real" });
    assert.equal(firecrawlInteractionPlan.toolRun.status, "completed", "Firecrawl interaction plan should be generated for authorized pages");
    assert.equal(firecrawlInteractionPlan.toolRun.output.result, "authorized_interaction_plan_generated", "Firecrawl interaction plan result should be explicit");
    assert.ok(fs.existsSync(firecrawlInteractionPlan.toolRun.output.interactionPlan?.planPath), "Firecrawl interaction plan should be written to disk");
    const documentReal = await executeSkillCapability(makeData(), "document_office", {}, { mode: "real" });
    assert.equal(documentReal.toolRun.status, "completed", "built-in document runtime should support real local preflight");
    assert.equal(documentReal.toolRun.output.result, "local_document_runtime_ready", "document real adapter should identify local runtime readiness");
    assert.equal(documentReal.toolRun.output.runtime?.jszip, true, "document real adapter should include PPTX JSZip runtime");
    const documentRealPreflight = await testSkillCapability(makeData(), "document_office", { mode: "real" });
    assert.equal(documentRealPreflight.toolRun.status, "completed", "document real testConnection should complete for local runtime");
    assert.equal(documentRealPreflight.toolRun.output.preflightType, "local_runtime", "document preflight should identify local runtime scope");
    assert.equal(documentRealPreflight.toolRun.output.runtimeVerified, true, "document local runtime should be verified");
    assert.equal(documentRealPreflight.toolRun.output.connectionVerified, false, "local runtime preflight should not claim an external connection");
    assert.equal(documentRealPreflight.toolRun.output.safeToExecute, true, "document local runtime preflight should be safe to execute");
    assert.equal(documentRealPreflight.toolRun.output.requiresLiveAction, false, "document local runtime preflight should not require provider live action");
    const documentAdapterDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-doc-adapter-"));
    const pptxFixturePath = path.join(documentAdapterDir, "adapter-brief.pptx");
    await writePptxFixture(pptxFixturePath);
    const parsedDocument = await executeSkillCapability(makeData(), "document_office", {
      action: "parse_document",
      filePath: pptxFixturePath,
      mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }, { mode: "real" });
    assert.equal(parsedDocument.toolRun.status, "completed", "document real adapter should parse local PPTX input");
    assert.equal(parsedDocument.toolRun.output.result, "document_parsed", "document real adapter should report parsed result");
    assert.equal(parsedDocument.toolRun.output.documentSource?.kind, "pptx", "document real adapter should return a PPTX document source");
    assert.ok(parsedDocument.toolRun.output.citations?.length, "document real adapter should return traceable citations");
    const qaFixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-webapp-qa-"));
    const qaFixturePath = path.join(qaFixtureDir, "index.html");
    fs.writeFileSync(qaFixturePath, `<!doctype html>
<html><head><title>Skill QA Fixture</title></head>
<body>
  <h1>Ready for QA</h1>
  <button id="run" onclick="document.querySelector('#status').textContent='Clicked and verified'">Run</button>
  <p id="status">Waiting</p>
</body></html>`, "utf8");
    const qaFixtureUrl = pathToFileURL(qaFixturePath).href;
    const webappQaReal = await executeSkillCapability(makeData(), "webapp_testing", {
      url: qaFixtureUrl,
      expectedTitle: "Skill QA Fixture",
      expectText: "Ready for QA",
      expectSelector: "#status",
      steps: [{ action: "click", selector: "#run" }],
      assertions: [{ type: "text", value: "Clicked and verified" }],
    }, { mode: "real" });
    assert.equal(
      webappQaReal.toolRun.status,
      "completed",
      `Playwright real adapter should open a local page and pass assertions: ${JSON.stringify(webappQaReal.toolRun.error || webappQaReal.toolRun.output || {})}`,
    );
    assert.equal(webappQaReal.toolRun.output.result, "playwright_qa_passed", "Playwright real adapter should report a completed QA run");
    assert.ok(webappQaReal.toolRun.output.qa.assertions.every((item) => item.status === "passed"), "Playwright real adapter should return passed assertions");
    const webappQaFailure = await executeSkillCapability(makeData(), "webapp_testing", {
      url: qaFixtureUrl,
      expectText: "This text does not exist",
    }, { mode: "real" });
    assert.equal(webappQaFailure.toolRun.status, "blocked", "Playwright real adapter should not fake success when assertions fail");
    assert.equal(webappQaFailure.toolRun.output.code, "REAL_ADAPTER_ASSERTION_FAILED", "Playwright assertion failure should be explicit");
    const remotionReal = await executeSkillCapability(makeData(), "remotion_video", {
      composition: "ProductDemo",
      title: "Skill Platform Demo",
      subtitle: "Real Remotion render regression",
      bullets: ["CEO plan", "Worker execution", "Verified delivery"],
      width: 320,
      height: 180,
      fps: 12,
      durationInFrames: 8,
    }, { mode: "real" });
    assert.equal(remotionReal.toolRun.status, "completed", "Remotion real adapter should render a local video artifact");
    assert.equal(remotionReal.toolRun.output.result, "remotion_video_rendered", "Remotion real adapter should report rendered video");
    assert.ok(fs.existsSync(remotionReal.toolRun.output.video.outputLocation), "Remotion rendered MP4 should exist on disk");
    assert.ok(remotionReal.toolRun.output.video.bytes > 0, "Remotion rendered MP4 should have bytes");
    const remotionStoryboardSource = buildRemotionEntrySource({
      videoBrief: {
        subject: "AI 原生交付工作台",
        audience: "中小企业老板",
        style: "enterprise SaaS explainer",
        tone: "confident",
        mustInclude: ["CEO Brain", "Worker Agents"],
        mustNotInclude: ["手机影像"],
        storyboard: [
          {
            kicker: "01 / CEO Brain",
            title: "CEO 先理解结果",
            body: "CEO 把创始人的一句话转成可验证的 Mission Plan。",
            cards: ["CEO Brain", "Mission Plan", "Worker Agents"],
            visualType: "timeline",
            motion: "sequence reveal",
            imagePrompt: "",
            accent: "#2563eb",
          },
        ],
      },
      title: "AI 原生交付工作台产品宣传视频",
      prompt: "生成一个介绍我们这个 AI 原生交付工作台的产品宣传视频大概三十秒，输出 MP4，放到交付产物里。",
      fps: 12,
    });
    assert.ok(remotionStoryboardSource.includes("data.scenes.length"), "Remotion template should render multiple storyboard scenes");
    assert.ok(remotionStoryboardSource.includes("Worker Agents"), "Workbench video should use the workbench storyboard content");
    assert.ok(!remotionStoryboardSource.includes("生成一个介绍我们这个 AI 原生交付工作台"), "Remotion template should not dump raw founder prompts into the video");
    const remotionPhoneStoryboardSource = buildRemotionEntrySource({
      videoBrief: {
        subject: "苹果手机",
        audience: "手机购买者",
        style: "premium product launch",
        tone: "minimal",
        mustInclude: ["影像", "续航"],
        mustNotInclude: [],
        storyboard: [
          {
            kicker: "01 / Hero",
            title: "苹果手机",
            body: "展示手机外观、影像系统和日常体验。",
            cards: ["Camera", "续航", "屏幕"],
            visualType: "product_showcase",
            motion: "product orbit",
            imagePrompt: "",
            accent: "#111827",
          },
        ],
      },
      title: "生成一段十秒的苹果手机的宣传视频",
      prompt: "生成一段十秒的苹果手机的宣传视频，输出 MP4，放到交付产物里。",
      fps: 12,
    });
    assert.ok(remotionPhoneStoryboardSource.includes("苹果手机"), "Phone video should keep the requested product subject");
    assert.ok(remotionPhoneStoryboardSource.includes("影像") || remotionPhoneStoryboardSource.includes("Camera"), "Phone video should use phone-specific storyboard scenes");
    assert.ok(!remotionPhoneStoryboardSource.includes("AI 原生交付工作台"), "Phone video should not reuse the previous workbench topic");
    assert.ok(!remotionPhoneStoryboardSource.includes("Worker Agents"), "Phone video should not reuse workbench worker-agent scenes");
    const remotionThirtySecondMock = await executeSkillCapability(makeData(), "remotion_video", {
      prompt: "Generate a product video about this workbench, around 30 seconds, output MP4.",
      fps: 12,
    }, { mode: "mock" });
    assert.equal(remotionThirtySecondMock.toolRun.output.video.requestedDurationSeconds, 30, "Remotion adapter should parse requested 30 second duration from founder text");
    const remotionTenSecondMock = await executeSkillCapability(makeData(), "remotion_video", {
      prompt: "生成一段十秒的苹果手机的宣传视频，输出 MP4。",
      fps: 12,
    }, { mode: "mock" });
    assert.equal(remotionTenSecondMock.toolRun.output.video.requestedDurationSeconds, 10, "Remotion adapter should parse Chinese ten-second duration from founder text");
    const remotionDeliveryData = makeData();
    const remotionDeliveryMission = {
      id: "mission_remotion_delivery_regression",
      title: "Product video delivery",
      founderInput: "Generate a 3 second product video and put the MP4 in deliverables.",
    };
    const remotionDeliveryPlan = normalizeMissionPlan({
      planVersion: "mission-plan.v1",
      missionTitle: "Product video delivery",
      missionType: "video_generation",
      understanding: "Render a 3 second MP4 product explainer.",
      relationToPrevious: "new_mission",
      shouldCreateNewMission: true,
      requiresUserInput: false,
      priority: "normal",
      ceoReply: "I will generate a 3 second MP4 and expose it in deliverables.",
      requiredCapabilities: ["remotion_video"],
      requiredTools: ["remotion_video"],
      blockingConfig: [],
      missingInformation: [],
      contextUsed: {},
      inputs: [],
      tasks: [
        {
          id: "task_video_code",
          worker: "Code Agent",
          stageKey: "code",
          goal: "Render the MP4 through the Remotion capability.",
          expectedOutput: "Local MP4 file",
          acceptanceCriteria: ["MP4 exists", "Mission delivery points to the MP4"],
          accessPolicy: {
            allowedToolIds: ["remotion_video"],
            deniedToolIds: [],
            requiredPermissions: [],
            dataClassifications: [],
          },
          status: "planned",
        },
      ],
      deliverables: [
        {
          id: "deliverable_video",
          type: "video",
          title: "Product explainer MP4",
          ownerVisibleResult: "A local 3 second MP4 product video available in deliverables.",
          outputFormat: "mp4",
          channel: "workspace",
          sourceType: "remotion_video",
          status: "planned",
        },
      ],
    });
    const wrongVideoWorkerPlan = normalizeMissionPlan({
      planVersion: "mission-plan.v1",
      missionTitle: "Thirty second product video",
      missionType: "video_generation",
      understanding: "Render a 30 second MP4 product video and put it in deliverables.",
      relationToPrevious: "new_mission",
      shouldCreateNewMission: true,
      ceoReply: "I will render an MP4 and put it in deliverables.",
      requiredCapabilities: ["remotion_video"],
      tasks: [
        {
          id: "cs_deliver_01",
          worker: "CS Agent",
          stageKey: "cs",
          goal: "Generate the verified MP4 and place it into deliverables.",
          expectedOutput: "MP4 deliverable",
          acceptanceCriteria: ["MP4 is visible in deliverables"],
        },
      ],
      deliverables: [
        {
          id: "deliverable_video",
          type: "video",
          title: "Product promo MP4",
          outputFormat: "mp4",
          channel: "workspace",
          sourceType: "remotion_video",
          ownerVisibleResult: "A 30 second MP4 product video.",
        },
      ],
    });
    const wrongVideoWorkerVerification = verifyMissionPlan(wrongVideoWorkerPlan, {}, remotionDeliveryData);
    assert.equal(wrongVideoWorkerVerification.status, "needs_replan", "Video generation assigned without the rendering capability should trigger replan, not final blocking");
    assert.ok(
      wrongVideoWorkerVerification.issues.some((issue) => issue.code === "DELIVERABLE_PRODUCER_CAPABILITY_MISMATCH"),
      "Verifier should catch MP4 materialization when the selected dynamic producer lacks the rendering capability",
    );
    const blockedVideoReply = blockedCeoResultFromError({
      statusCode: 409,
      code: "DELIVERABLE_PRODUCER_CAPABILITY_MISMATCH",
      message: "Wrong worker for MP4 generation.",
      missionPlan: { ...wrongVideoWorkerPlan, verification: wrongVideoWorkerVerification },
      verification: wrongVideoWorkerVerification,
    });
    assert.equal(
      blockedVideoReply,
      null,
      "Internal needs_replan feedback must stay inside the planner repair loop instead of becoming an owner-visible blocker",
    );
    await executeMissionPlanCapabilityAdapters(remotionDeliveryData, remotionDeliveryMission, remotionDeliveryPlan, {
      mode: "real",
      prompt: "Generate a 3 second product video and put the MP4 in deliverables.",
    });
    assert.equal(remotionDeliveryMission.delivery?.hasVideo, true, "Remotion mission execution should materialize a video delivery");
    assert.ok(remotionDeliveryMission.delivery?.videoUrl?.includes("/outputs/mission_remotion_delivery_regression/"), "Video delivery should expose an /outputs URL");
    assert.ok(remotionDeliveryMission.codeArtifact?.video?.url, "Video delivery should be mirrored in codeArtifact.video for the UI");
    assert.equal(remotionDeliveryMission.delivery?.videoRequestedDurationSeconds, 3, "Video delivery should preserve the requested duration");
    assert.ok(Math.abs(remotionDeliveryMission.delivery?.videoDurationSeconds - 3) <= 1, "Video delivery should preserve the actual rendered duration");
    assert.equal(remotionDeliveryMission.missionPlan?.deliverables?.[0]?.status, "completed", "Video deliverable should be marked completed after render");
    remotionDeliveryData.missions.push(remotionDeliveryMission);
    const remotionClientMission = buildClientState(remotionDeliveryData).missions.find((item) => item.id === remotionDeliveryMission.id);
    assert.equal(remotionClientMission.delivery?.hasVideo, true, "Client state should preserve video delivery instead of replacing it with app delivery");
    assert.ok(remotionClientMission.delivery?.videoUrl?.endsWith(".mp4"), "Client state should expose the MP4 delivery URL");
    const authData = makeData();
    updateSkillIntegrationConfig(authData, "better_auth_identity", {
      enabled: true,
      mode: "real",
      apiKey: "local-test-secret",
    });
    const authReal = await executeSkillCapability(authData, "better_auth_identity", { organizationId: "org_test" }, { mode: "real" });
    assert.equal(authReal.toolRun.status, "completed", "Better Auth real adapter should complete with configured local secret");
    assert.equal(authReal.toolRun.output.result, "identity_workspace_ready", "Better Auth real adapter should generate a workspace policy");
    assert.equal(authReal.toolRun.output.auth.organizationId, "org_test", "Better Auth real adapter should preserve organization id");
    assert.ok(fs.existsSync(authReal.toolRun.output.auth.planPath), "Better Auth real adapter should write an auditable identity plan");
    assert.ok(authReal.toolRun.output.auth.rolePolicies.owner.includes("*"), "Better Auth identity plan should include owner permissions");
    assert.ok(authReal.toolRun.output.auth.auditPolicy.recordPermissionChecks, "Better Auth identity plan should include audit policy");
    const authPermissionDenied = await executeSkillCapability(authData, "better_auth_identity", {
      action: "check_permission",
      organizationId: "org_test",
      email: "operator@example.com",
      members: [{ email: "operator@example.com", role: "operator", twoFactorEnabled: true }],
      permission: "integration:manage",
    }, { mode: "real" });
    assert.equal(authPermissionDenied.toolRun.status, "completed", "Better Auth permission check should complete locally");
    assert.equal(authPermissionDenied.toolRun.output.result, "authorization_checked", "Better Auth permission check should be explicit");
    assert.equal(authPermissionDenied.toolRun.output.auth.decision.allowed, false, "Operator should not be allowed to manage integrations by default");
    const authNeeds2fa = await executeSkillCapability(authData, "better_auth_identity", {
      organizationId: "org_needs_2fa",
      members: [{ email: "boss@example.com", role: "owner", twoFactorEnabled: false }],
    }, { mode: "real" });
    assert.equal(authNeeds2fa.toolRun.status, "completed", "Better Auth 2FA policy generation should complete");
    assert.equal(authNeeds2fa.toolRun.output.result, "identity_workspace_needs_attention", "Better Auth should not silently pass privileged users without 2FA");
    assert.ok(authNeeds2fa.toolRun.output.auth.blockers.some((item) => item.code === "TWO_FACTOR_ENROLLMENT_REQUIRED"), "Better Auth should report missing 2FA blocker");

    const modelCapabilities = buildSkillCapabilitiesForModel(configured);
    const serializedModelCapabilities = JSON.stringify(modelCapabilities);
    assert.ok(serializedModelCapabilities.includes("firecrawl_web_access"), "CEO model context should include skill ids");
    assert.ok(!serializedModelCapabilities.includes("test-firecrawl-key"), "CEO model context must not leak integration secrets");

    const clientSecretData = makeData({
      deployment: {
        enabled: true,
        webhookUrl: "https://example.test/deploy-hook?token=test-deploy-secret",
      },
      email: {
        enabled: true,
        scanEnabled: true,
        imapHost: "imap.example.test",
        smtpHost: "smtp.example.test",
        username: "boss@example.test",
        smtpPassword: "test-client-state-smtp-secret",
      },
      notifications: {
        enabled: true,
        provider: "feishu",
        webhookUrl: "https://example.test/notify?token=test-notify-secret",
        secret: "test-notification-signing-secret",
      },
      integrations: {
        firecrawl_web_access: {
          enabled: true,
          mode: "real",
          apiKey: "test-client-state-firecrawl-key",
          accessToken: "test-client-state-access-token",
          refreshToken: "test-client-state-refresh-token",
          clientSecret: "test-client-state-client-secret",
          searchKey: "test-client-state-search-key",
          serviceAccountJson: "test-client-state-service-account-json",
        },
      },
    });
    clientSecretData.dataSources = [
      {
        type: "douyin",
        status: "connected",
        mode: "official_api",
        accessToken: "test-client-state-douyin-access-token",
        refreshToken: "test-client-state-douyin-refresh-token",
        secret: "test-client-state-douyin-webhook-secret",
      },
    ];
    const clientState = buildClientState(clientSecretData);
    const serializedClientState = JSON.stringify(clientState);
    for (const secret of [
      "test-deploy-secret",
      "test-client-state-smtp-secret",
      "test-notify-secret",
      "test-notification-signing-secret",
      "test-client-state-firecrawl-key",
      "test-client-state-access-token",
      "test-client-state-refresh-token",
      "test-client-state-client-secret",
      "test-client-state-search-key",
      "test-client-state-service-account-json",
      "test-client-state-douyin-access-token",
      "test-client-state-douyin-refresh-token",
      "test-client-state-douyin-webhook-secret",
    ]) {
      assert.ok(!serializedClientState.includes(secret), `client state must not leak raw secret: ${secret}`);
    }
    assert.equal(clientState.profile.email.smtpPassword, "<configured>", "client state should preserve email configured status");
    assert.equal(clientState.profile.notifications.secret, "<configured>", "client state should preserve notification secret configured status");
    assert.ok(
      clientState.skillCapabilities.length >= expectedClientVisibleSkillIds.length,
      "client state should expose all customer-configurable skill groups to Integration Center",
    );
    for (const id of expectedClientVisibleSkillIds) {
      assert.ok(
        clientState.skillCapabilities.some((capability) => capability.id === id),
        `${id} client-visible capability should be available in Integration Center`,
      );
    }
    for (const id of clientHiddenSystemSkillIds) {
      assert.ok(
        !clientState.skillCapabilities.some((capability) => capability.id === id),
        `${id} is a server-owned capability and should be hidden from Integration Center`,
      );
    }
    for (const capability of clientState.skillCapabilities) {
      for (const internalField of ["provider", "configSchema", "missingConfig", "adapterModes", "interface", "actions"]) {
        assert.ok(
          !Object.prototype.hasOwnProperty.call(capability, internalField),
          `client skill capability ${capability.id} should not expose internal field ${internalField}`,
        );
      }
      assert.equal(typeof capability.ownerVisibleSummary, "string", `${capability.id} should expose an owner-readable summary`);
      assert.equal(typeof capability.ownerNextStep, "string", `${capability.id} should expose an owner-readable next step`);
      assert.equal(typeof capability.ownerStatusLabel, "string", `${capability.id} should expose an owner-readable status label`);
    }
    assert.equal(clientState.profile.integrations.firecrawl_web_access.apiKey, "<configured>", "client state should mask integration API keys");
    assert.equal(clientState.dataSources[0].accessToken, "<configured>", "client state should mask data source access tokens");

    const configCoverageData = makeData();
    for (const id of expectedSkillIds) {
      const capability = updateSkillIntegrationConfig(configCoverageData, id, {
        enabled: true,
        mode: "real",
        apiKey: `test-${id}-api-key`,
        endpoint: `https://example.test/${id}`,
        accountLabel: `${id} owner account`,
      });
      assert.equal(capability.id, id, `${id} configuration update should return the configured capability`);
      assert.equal(capability.enabled, true, `${id} configuration update should enable the capability`);
      assert.ok(configCoverageData.profile.integrations[id], `${id} configuration should be saved in profile.integrations`);
    }
    const configuredClientState = buildClientState(configCoverageData);
    const configuredClientJson = JSON.stringify(configuredClientState);
    for (const id of expectedClientVisibleSkillIds) {
      assert.ok(configuredClientState.profile.integrations[id], `${id} client state should expose a masked configuration record`);
      assert.equal(configuredClientState.profile.integrations[id].apiKey, "<configured>", `${id} client state should mask configured API key`);
      assert.ok(
        configuredClientState.skillCapabilities.some((capability) => capability.id === id),
        `${id} configured capability should still be visible in Integration Center`,
      );
      assert.ok(!configuredClientJson.includes(`test-${id}-api-key`), `${id} configured client state must not leak raw API key`);
    }
    for (const id of clientHiddenSystemSkillIds) {
      assert.ok(configuredClientState.profile.integrations[id], `${id} server-side configuration should still be saved`);
      assert.equal(configuredClientState.profile.integrations[id].apiKey, "<configured>", `${id} client state should mask server-side configured API key`);
      assert.ok(
        !configuredClientState.skillCapabilities.some((capability) => capability.id === id),
        `${id} configured server-owned capability should remain hidden from Integration Center`,
      );
      assert.ok(!configuredClientJson.includes(`test-${id}-api-key`), `${id} configured client state must not leak raw API key`);
    }

    const normalizedPlan = makeWatchPlan(["firecrawl_web_access"]);
    assert.ok(skillIdsFromMissionPlan(normalizedPlan).includes("firecrawl_web_access"), "requiredCapabilities should map into skill ids");

    const inferredCapabilityPlan = normalizeMissionPlan(
      {
        missionTitle: "Launch pack without explicit capabilities",
        missionType: "product_launch",
        understanding: "Generate a product video, deploy it publicly, schedule social posts, and notify the owner.",
        ceoReply: "I will derive the needed capabilities from the structured deliverables.",
        tasks: [
          { worker: "Code Agent", stageKey: "code", goal: "Generate launch artifacts.", acceptanceCriteria: ["Artifacts are traceable"] },
          { worker: "QA Agent", stageKey: "qa", goal: "Validate launch artifacts.", acceptanceCriteria: ["No fake success"] },
          { worker: "CS Agent", stageKey: "cs", goal: "Notify owner.", acceptanceCriteria: ["Notification status is auditable"] },
        ],
        deliverables: [
          { type: "video", title: "Product explainer", outputFormat: "mp4", channel: "workspace", sourceType: "remotion_video", status: "planned" },
          { type: "deployment", title: "Public worker", outputFormat: "deployment_plan", channel: "public", sourceType: "cloudflare_runtime", status: "planned" },
          { type: "social_post", title: "Launch posts", outputFormat: "social_plan", channel: "workspace", sourceType: "typefully_social", status: "planned" },
          { type: "notification", title: "Owner notice", outputFormat: "notification_plan", channel: "notification", sourceType: "courier_notifications", status: "planned" },
        ],
      },
      "Launch pack without explicit requiredCapabilities.",
      {},
    );
    const inferredIds = skillIdsFromMissionPlan(inferredCapabilityPlan).sort();
    for (const id of ["cloudflare_runtime", "courier_notifications", "remotion_video", "typefully_social"]) {
      assert.ok(inferredIds.includes(id), `structured deliverables should infer ${id}`);
    }
    assert.ok(
      !inferredIds.includes("image_generation"),
      "a video deliverable must not infer image_generation without a separate concrete image deliverable",
    );
    const webAppQaInferredPlan = normalizeMissionPlan(
      {
        missionTitle: "Owner-facing web app",
        missionType: "app_creation",
        understanding: "Build a small web app and verify it before handoff.",
        ceoReply: "I will coordinate design, code, QA, and handoff.",
        tasks: [
          { stageKey: "design", worker: "Design Agent", goal: "Design the app flow." },
          { stageKey: "code", worker: "Code Agent", goal: "Implement the web app." },
          { stageKey: "qa", worker: "QA Agent", goal: "Open the app and verify the core flow." },
          { stageKey: "cs", worker: "CS Agent", goal: "Prepare handoff notes." },
        ],
        deliverables: [
          { type: "web_app", title: "Owner app", outputFormat: "web_app", channel: "workspace", ownerVisibleResult: "A verified app." },
        ],
      },
      "Build a small app and verify it before handoff.",
      {},
    );
    assert.ok(
      skillIdsFromMissionPlan(webAppQaInferredPlan).includes("webapp_testing"),
      "web app plans with QA work should infer the Web App QA testing capability",
    );
    const publicAppHandoffPlan = normalizeMissionPlan(
      {
        missionTitle: "Public customer app handoff",
        missionType: "app_creation",
        understanding: "Build a customer app, publish it publicly, and send the public link to the customer.",
        ceoReply: "I will create, verify, publish, and notify the customer with an auditable handoff.",
        tasks: [
          { stageKey: "design", worker: "Design Agent", goal: "Design the customer app flow." },
          { stageKey: "code", worker: "Code Agent", goal: "Implement and package the customer app." },
          { stageKey: "qa", worker: "QA Agent", goal: "Verify the app before public handoff." },
          { stageKey: "cs", worker: "CS Agent", goal: "Send the verified public link to the customer." },
        ],
        deliverables: [
          {
            type: "web_app",
            title: "Customer app",
            outputFormat: "web_app",
            channel: "public",
            deploymentTarget: "cloudflare_runtime",
            recipient: "customer@example.com",
            ownerVisibleResult: "A public app link sent to customer@example.com.",
          },
        ],
      },
      "Build a web app, deploy it publicly, and send the link to customer@example.com.",
      {
        deploymentDecision: {
          provider: "cloudflare_runtime",
          explicitlyConfirmed: true,
        },
      },
    );
    const publicAppHandoffIds = skillIdsFromMissionPlan(publicAppHandoffPlan);
    for (const id of ["cloudflare_runtime", "courier_notifications", "webapp_testing"]) {
      assert.ok(
        publicAppHandoffIds.includes(id),
        `public app handoff plans should infer ${id}`,
      );
    }
    const inferredVerification = verifyMissionPlan(inferredCapabilityPlan, buildCeoContextMemory("", null, makeData()), makeData());
    assert.ok(
      inferredVerification.issues.some((issue) => (
        ["SKILL_CAPABILITY_NOT_READY", "MARKETPLACE_PLUGIN_CONNECTION_REQUIRED"].includes(issue.code)
        && issue.target === "cloudflare_runtime"
      )),
      "Plan Verifier should block inferred unconfigured Cloudflare deployment capability",
    );

    const missingVerification = verifyMissionPlan(normalizedPlan, buildCeoContextMemory("", null, makeData()), makeData());
    assert.equal(missingVerification.status, "blocked", "plan requiring unconfigured Firecrawl should be blocked");
    assert.ok(
      missingVerification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_NOT_READY" && issue.target === "firecrawl_web_access"),
      "Plan Verifier should identify the missing skill capability",
    );

    const disabledConfigured = makeData();
    updateSkillIntegrationConfig(disabledConfigured, "firecrawl_web_access", {
      enabled: false,
      mode: "real",
      apiKey: "test-firecrawl-key",
    });
    const disabledVerification = verifyMissionPlan(normalizedPlan, buildCeoContextMemory("", null, disabledConfigured), disabledConfigured);
    assert.equal(disabledVerification.status, "blocked", "plan requiring a disabled Firecrawl capability should be blocked");
    assert.ok(
      disabledVerification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_DISABLED" && issue.target === "firecrawl_web_access"),
      "Plan Verifier should distinguish disabled capabilities from missing configuration",
    );

    const readyVerification = verifyMissionPlan(normalizedPlan, buildCeoContextMemory("", null, configured), configured);
    assert.ok(
      !readyVerification.issues.some((issue) => issue.code === "SKILL_CAPABILITY_NOT_READY" && issue.target === "firecrawl_web_access"),
      "Plan Verifier should not block a configured capability",
    );

    const gmailPlan = normalizeMissionPlan(
      {
        missionTitle: "Gmail complaints watch",
        missionType: "recurring_business_watch",
        understanding: "Monitor Gmail complaints daily.",
        ceoReply: "I will check Gmail authorization before starting.",
        requiredCapabilities: ["gmail"],
        deliverables: [
          {
            type: "watch_mission",
            title: "Gmail complaints",
            ownerVisibleResult: "Daily complaint list",
            channel: "workspace",
            recipient: "",
            artifactId: "",
            sourceType: "gmail",
            watchRule: "Find complaints.",
            outputLimit: 5,
            cadence: { value: 1, unit: "day", timeOfDay: "08:00" },
            status: "planned",
          },
        ],
      },
      "Every morning monitor Gmail complaints.",
      {},
    );
    assert.ok(skillIdsFromMissionPlan(gmailPlan).includes("gmail"), "Gmail plans should resolve to the least-privilege Gmail provider package");
    assert.ok(!skillIdsFromMissionPlan(gmailPlan).includes("google_workspace"), "Gmail-only work must not request the legacy broad Google Workspace capability");

    const executorData = makeData();
    const multiSkillPlan = normalizeMissionPlan(
      {
        missionTitle: "Gmail and web document monitor",
        missionType: "recurring_business_watch",
        understanding: "Monitor Gmail and a public web page, then generate a Markdown report.",
        ceoReply: "I will run the configured capabilities and report results.",
        requiredCapabilities: ["gmail", "firecrawl", "document_office"],
        requiredTools: ["gmail", "firecrawl_web_access", "document_office"],
        tasks: [
          {
            worker: "Code Agent",
            stageKey: "code",
            goal: "Run data connectors and write the report",
            inputs: ["Gmail", "web page"],
            expectedOutput: "Markdown report",
            acceptanceCriteria: ["Contains citations", "Includes changed prices"],
            dependsOn: [],
            reason: "Code Agent owns connectors and document output",
            accessPolicy: {
              allowedToolIds: ["gmail", "firecrawl_web_access", "document_office"],
              deniedToolIds: [],
              requiredPermissions: [],
              dataClassifications: [],
            },
          },
          {
            worker: "QA Agent",
            stageKey: "qa",
            goal: "Validate connector outputs",
            inputs: ["tool runs"],
            expectedOutput: "QA checks",
            acceptanceCriteria: ["All tool runs completed"],
            dependsOn: ["code"],
            reason: "QA Agent owns validation",
          },
        ],
        deliverables: [
          {
            type: "markdown",
            title: "Daily external signal report",
            ownerVisibleResult: "Markdown report with Gmail complaints and web price changes.",
            channel: "workspace",
            recipient: "",
            artifactId: "",
            sourceType: "gmail",
            watchRule: "",
            outputLimit: 5,
            cadence: { value: 1, unit: "day", timeOfDay: "08:00" },
            status: "planned",
          },
        ],
      },
      "Monitor Gmail and a web page, then create a Markdown report.",
      {},
    );
    const mission = { id: "mission_skill_executor", title: multiSkillPlan.missionTitle, founderInput: "Monitor Gmail and web page" };
    const skillRuns = await executeMissionPlanCapabilityAdapters(executorData, mission, multiSkillPlan, { mode: "mock" });
    const executedTools = skillRuns.map((run) => run.tool).sort();
    assert.deepEqual(
      executedTools,
      [
        "skill:document_office:execute",
        "skill:firecrawl_web_access:execute",
        "skill:gmail:execute",
      ],
      "Mission Plan executor should dynamically call the required skill adapters",
    );
    assert.equal(mission.skillExecutions.length, 3, "mission should retain owner-visible skill execution summaries");
    assert.ok(mission.skillExecutions.every((item) => item.adapterMode === "mock"), "default regression executor should use mock adapters");
    assert.ok(mission.skillExecutions.every((item) => item.plannedDeliverables?.some((deliverable) => deliverable.type === "markdown")), "skill execution audit summaries should retain planned deliverables");
    assert.ok(mission.skillExecutions.every((item) => item.acceptanceCriteria?.length), "skill execution audit summaries should retain acceptance criteria");

    const unconfiguredMission = { id: "mission_unconfigured_real_guard", title: "Unconfigured web watch", founderInput: "Monitor a web page price." };
    const unconfiguredRuns = await executeMissionPlanCapabilityAdapters(makeData(), unconfiguredMission, makeWatchPlan(["firecrawl_web_access"]));
    assert.ok(unconfiguredRuns.length >= 1, "production default should still attempt the required capability");
    const firecrawlGuardRun = unconfiguredRuns.find((run) => run.tool === "plugin_orchestrator:resolve");
    assert.ok(firecrawlGuardRun, "production guard should resolve the explicitly required Firecrawl capability before execution");
    assert.equal(firecrawlGuardRun.status, "blocked", "production default must pause for unconfigured external capabilities instead of silently using mock");
    assert.equal(unconfiguredMission.status, "waiting_capability", "the original Mission should be checkpointed while capability setup is pending");
    assert.equal(unconfiguredMission.pluginResolution?.continuedOriginalMission, false, "the Mission cannot be marked continued before provider setup succeeds");
    assert.equal(unconfiguredMission.pluginResolution?.checkpoint?.resumeStrategy, "resume_exact_mission_plan_after_capability_ready_event");
    assert.ok(
      unconfiguredMission.pluginResolution?.resolution?.requested?.includes("firecrawl_web_access"),
      "blocked production execution should retain the exact missing provider requirement",
    );

    const context = buildCeoContextMemory(
      "Read this PDF, extract every price clause, and send the result to the customer.",
      null,
      configured,
      "new",
      { attachments: [] },
    );
    assert.ok(Array.isArray(context.skillCapabilities), "CEO context should include skillCapabilities");
    assert.ok(context.skillCapabilities.length >= expectedSkillIds.length, "CEO context should include all requested skills");
    assert.ok(context.skillCapabilities.some((item) => item.id === "document_office"), "CEO context should include document capability");
    assert.ok(context.skillCapabilities.some((item) => item.id === "google_workspace"), "CEO context should include Google Workspace capability");
    for (const capability of context.skillCapabilities) {
      assert.equal(typeof capability.enabled, "boolean", `${capability.id} should expose enabled state to CEO Brain`);
      assert.equal(capability.disabled, !capability.enabled, `${capability.id} should expose disabled inverse to CEO Brain`);
    }

    const appSource = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
    assert.ok(appSource.includes("data-skill-toggle"), "Integration Center should expose skill enable/disable controls");
    assert.ok(appSource.includes('const enabled = item.enabled !== false;'), "Skill cards should render enablement separately from readiness");
    assert.ok(appSource.includes('data-enabled="${enabled ? "false" : "true"}"'), "Skill toggle should use enabled state, not ready status");
    const skillCardMatch = appSource.match(/function renderSkillCapabilityCard\(item = \{\}\) \{[\s\S]*?\n\}/);
    assert.ok(skillCardMatch, "Integration Center should define renderSkillCapabilityCard");
    const skillCardBody = skillCardMatch[0];
    assert.ok(skillCardBody.includes("ownerSkillSummary(item)"), "Skill card should use owner-readable capability summaries");
    assert.ok(skillCardBody.includes("ownerSkillNextStep(item)"), "Skill card should use owner-readable next steps");
    assert.ok(!skillCardBody.includes("missingConfig"), "Skill card should not render raw config keys");
    assert.equal((skillCardBody.match(/skill-next-clean/g) || []).length, 1, "Skill card should show one concise next-step line");
    assert.ok(appSource.includes("function ownerToolRunSummary"), "Integration Center should sanitize tool run summaries for owner view");
    assert.ok(appSource.includes("function ownerSkillActionMessage"), "Integration Center should use owner-facing blocked/authorization prompts");
    assert.ok(appSource.includes("function ownerPreflightStatusMessage"), "Integration Center should translate preflight audit fields into owner-facing status");
    assert.ok(appSource.includes('output.verifiedScope === "configuration_present_only"'), "Integration Center should distinguish configuration-only preflight from live provider connection");
    assert.ok(appSource.includes("output.externalProviderContacted === false"), "Integration Center should show that provider was not contacted during configuration preflight");
    assert.ok(!appSource.includes("alert(payload.toolRun.error"), "Skill test alerts must not expose raw backend error text");
    assert.ok(!appSource.includes("payload.validation.issues?.[0]?.message"), "Skill validation alerts must not expose raw verifier issue text");
    assert.ok(!appSource.includes("truncateText(run.summary || run.action || run.error"), "Integration Center table must not render raw tool run errors directly");
    assert.ok(!appSource.includes("escapeHtml(run.output?.preflightType"), "Integration Center must not render raw preflight field names");
    assert.ok(appSource.includes("function renderVideoModal"), "Video deliverables should have an in-page playback modal");
    assert.ok(appSource.includes("data-open-video-mission"), "Video deliverable actions should open the modal instead of a new page");
    assert.ok(/if \(action\.action\)[\s\S]*?if \(action\.href\)/.test(appSource), "Deliverable controls should prefer modal/action handlers before target=_blank links");

    console.log(`Skill capability regression passed: ${expectedSkillIds.length} expected skills, ${data.toolRuns.length} mock tool runs.`);
  } finally {
    for (const key of envKeysToIsolate) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
