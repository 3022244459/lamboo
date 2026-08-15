const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-plugin-phase4-"));
process.env.LAMBOO_DATA_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_STATE_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_DATA_FILE = path.join(tempRoot, "workflow-data.json");

const {
  buildPluginOrchestrationState,
  buildPluginRuntimeLayers,
  activatePluginEntitlementFromPaidOrder,
  prepareMissionPluginCapabilities,
  resolveMissionPluginCapabilities,
} = require("../server");

function fixtureData() {
  return {
    profile: { ownerName: "Phase 4 QA", companyName: "lamboo", integrations: {} },
    accountControl: {
      account: {
        accountId: "owner_phase4",
        organizationId: "org_phase4",
        workspaceId: "workspace_phase4",
        roles: ["owner"],
      },
    },
    marketplacePluginInstallations: [],
    pluginReleaseInstallations: [],
    pluginPackageManifests: [],
    pluginMcpRegistrations: [],
    pluginProviderTelemetry: [],
    pluginQuotes: [],
    pluginEntitlements: [],
    pluginUsageLedger: [],
    integrationConnectionSessions: [],
    missions: [],
    conversations: [],
    artifacts: [],
    toolRuns: [],
    skillInstallApprovals: [],
  };
}

function githubPlan() {
  return {
    id: "plan_phase4_github",
    missionTitle: "Read repository metadata",
    missionType: "integration_action",
    requiredCapabilities: ["github_repositories"],
    requiredTools: ["github"],
    requiredPermissions: [],
    blockingConfig: [],
    tasks: [{
      id: "task_phase4_github",
      goal: "Read repository metadata",
      owner: "Code Agent",
      requiredCapabilities: ["github_repositories"],
      accessPolicy: { allowedToolIds: ["github"] },
    }],
    deliverables: [{ id: "github_result", type: "provider_result", title: "Repository result", status: "planned" }],
  };
}

async function run() {
  const data = fixtureData();
  const mission = {
    id: "mission_phase4_github",
    status: "queued",
    title: "Read repository metadata",
    missionPlan: githubPlan(),
  };
  data.missions.push(mission);

  const resolution = resolveMissionPluginCapabilities(githubPlan(), data);
  assert.equal(resolution.status, "setup_required");
  assert.equal(resolution.resolutions[0].providerId, "github");
  assert.equal(resolution.resolutions.some((item) => item.requirement === "github" && item.providerPinned === true), true);
  assert.equal(resolution.resolutions[0].action, "approve_install_then_resume");

  const prepared = await prepareMissionPluginCapabilities(data, mission, githubPlan(), { mode: "mock" });
  assert.equal(prepared.status, "waiting_capability");
  assert.equal(mission.status, "waiting_capability");
  assert.equal(mission.pluginResolution.action, "approve_install_then_resume");
  assert.equal(mission.pluginResolution.continuedOriginalMission, false);
  assert.equal(mission.pluginResolution.checkpoint.resumeStrategy, "resume_exact_mission_plan_after_capability_ready_event");
  assert(data.toolRuns.some((run) => run.tool === "plugin_orchestrator:resolve" && run.status === "blocked"));

  const orchestration = buildPluginOrchestrationState(data, ["github_repositories"]);
  const githubRecommendation = orchestration.recommendations.find((item) => item.pluginId === "github");
  assert(githubRecommendation);
  assert.equal(githubRecommendation.action, "approve_install_then_resume");
  assert.equal(orchestration.policy.plannerReadsOnly, "effectiveCapabilities");
  assert.equal(orchestration.policy.fallback, "read_only_or_explicit_idempotent_write_only");

  const layers = buildPluginRuntimeLayers(data);
  assert.equal(layers.orchestration.protocolVersion, "lamboo.plugin-orchestrator.v1");
  assert.equal(layers.policy.missingCapabilityAction, "resolve_then_resume");

  const paidQuote = {
    id: "plugin_quote_paid_1",
    pluginId: "paid_provider",
    pluginName: "Paid Provider",
    workspaceId: "workspace_phase4",
    status: "approval_required",
    pricing: { model: "one_time", currency: "CNY", unit: "license", unitPriceMinor: 9900, requiresCheckout: true },
    subtotalMinor: 9900,
    currency: "CNY",
  };
  data.pluginQuotes.push(paidQuote);
  data.billing = {
    orders: [{
      id: "billing_plugin_paid_1",
      productType: "plugin",
      pluginId: "paid_provider",
      pluginQuoteId: paidQuote.id,
      workspaceId: "workspace_phase4",
      accountId: "owner_phase4",
      provider: "alipay",
      providerOrderId: "alipay_trade_1",
      amount: 9900,
      currency: "cny",
      status: "paid",
      paidAt: new Date().toISOString(),
    }],
  };
  const entitlement = activatePluginEntitlementFromPaidOrder(data, data.billing.orders[0]);
  assert.equal(entitlement.status, "active");
  assert.equal(entitlement.pluginId, "paid_provider");
  assert.equal(paidQuote.status, "converted");
  data.billing.orders[0].amount = 1;
  assert.throws(
    () => activatePluginEntitlementFromPaidOrder(data, data.billing.orders[0]),
    (error) => error.code === "PLUGIN_BILLING_ORDER_VERIFICATION_REQUIRED",
  );

  const appSource = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(appSource, /data-marketplace-quote/);
  assert.match(appSource, /Provider 健康/);
  assert.match(appSource, /失败时备用/);
  assert.match(serverSource, /PLUGIN_ACTIVE_ENTITLEMENT_REQUIRED/);
  assert.match(serverSource, /PLUGIN_BILLING_ORDER_VERIFICATION_REQUIRED/);
  assert.match(serverSource, /pluginCheckoutMatch/);
  assert.match(serverSource, /resumeMissionsWaitingForPlugin/);
  assert.match(serverSource, /INTERNAL_PROVIDER_FALLBACK/);
  assert.match(serverSource, /continuedOriginalMission/);

  console.log("Plugin phase 4 server integration regression check passed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
