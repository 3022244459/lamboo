const assert = require("node:assert/strict");

const {
  buildSkillCapabilitiesForClient,
  buildSkillCapabilityRegistry,
  buildSkillProductionReadinessReport,
} = require("../server");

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
  "BRAVE_SEARCH_API_KEY",
  "BING_SEARCH_API_KEY",
  "TAVILY_API_KEY",
  "SERPER_API_KEY",
  "WEB_RESEARCH_PROVIDER",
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
    accountControl: {
      subscription: {
        plan: "enterprise",
      },
    },
    ...overrides,
  };
}

function byId(report) {
  return new Map(report.capabilities.map((item) => [item.id, item]));
}

function assertStatus(items, id, expectedStatus, expectedReady) {
  const item = items.get(id);
  assert.ok(item, `Production readiness report should include ${id}`);
  assert.equal(item.productionStatus, expectedStatus, `${id} production status should be ${expectedStatus}`);
  assert.equal(item.productionReady, expectedReady, `${id} productionReady should be ${expectedReady}`);
  assert.ok(item.reason, `${id} should explain its production status`);
  assert.ok(item.nextStep, `${id} should expose a next step`);
}

async function main() {
  const savedEnv = {};
  for (const key of envKeysToIsolate) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }

  try {
    const cleanData = makeData();
    const report = buildSkillProductionReadinessReport(cleanData);
    const registry = buildSkillCapabilityRegistry(cleanData);
    const clientCapabilities = buildSkillCapabilitiesForClient(cleanData);
    const items = byId(report);
    const clientItems = new Map(clientCapabilities.map((item) => [item.id, item]));

    assert.equal(report.summary.total, registry.length, "Readiness report should cover every registered capability");
    assert.ok(report.rules.some((rule) => rule.includes("Mock adapters")), "Report should document that mock adapters are not production-ready");
    assert.ok(report.summary.bestEffort >= 1, "Report should count best-effort providers separately");
    assert.ok(report.summary.needsConfig >= 1, "Report should expose unconfigured external skills");

    assertStatus(items, "document_office", "local_runtime_ready", true);
    assertStatus(items, "webapp_testing", "local_runtime_ready", true);
    assertStatus(items, "remotion_video", "local_runtime_ready", true);
    assertStatus(items, "image_generation", "best_effort", false);

    for (const id of ["document_office", "image_generation", "google_workspace"]) {
      const clientItem = clientItems.get(id);
      assert.ok(clientItem, `Client capability view should include ${id}`);
      assert.ok(clientItem.productionStatus, `${id} client view should include productionStatus`);
      assert.equal(typeof clientItem.productionReady, "boolean", `${id} client view should include productionReady boolean`);
      assert.ok(clientItem.productionStatusLabel, `${id} client view should include owner-facing productionStatusLabel`);
      assert.ok(clientItem.productionNextStep, `${id} client view should include productionNextStep`);
      assert.ok(clientItem.productionReason, `${id} client view should include productionReason`);
      for (const internalField of ["provider", "configSchema", "missingConfig", "adapterModes", "interface", "actions"]) {
        assert.equal(
          Object.prototype.hasOwnProperty.call(clientItem, internalField),
          false,
          `${id} client view must not expose ${internalField}`,
        );
      }
    }

    assert.equal(clientItems.get("document_office").productionReady, true, "local document runtime should be client-visible as production-ready");
    assert.equal(clientItems.get("image_generation").productionReady, false, "best-effort image generation must not be client-visible as production-ready");
    assert.equal(clientItems.get("image_generation").productionStatus, "best_effort", "image generation should remain marked best_effort");

    for (const id of [
      "composio_external_apps",
      "google_workspace",
      "azure_document_intelligence",
      "firecrawl_web_access",
      "cloudflare_runtime",
      "courier_notifications",
      "sentry_observability",
      "typefully_social",
    ]) {
      assertStatus(items, id, "needs_config", false);
    }

    const webBlocked = items.get("web_research");
    assert.ok(webBlocked, "Readiness report should include web_research");
    assert.equal(webBlocked.productionStatus, "needs_config", "web_research should require a configured legal search provider");
    assert.equal(webBlocked.productionReady, false, "unconfigured web_research must not be production-ready");

    const configuredWebData = makeData({
      profile: {
        integrations: {
          web_research: {
            enabled: true,
            mode: "real",
            provider: "tavily",
            apiKey: "test_key_not_called_by_readiness_audit",
          },
        },
      },
    });
    const configuredReport = buildSkillProductionReadinessReport(configuredWebData);
    const configuredWeb = byId(configuredReport).get("web_research");
    assert.equal(configuredWeb.searchProvider, undefined, "Production report should not leak raw client-facing search fields");
    assert.equal(configuredWeb.productionStatus, "system_real_ready", "configured web_research should be server-system ready");
    assert.equal(configuredWeb.productionReady, true, "configured web_research should be production-ready as a system-owned capability");
    assert.ok(configuredWeb.reason.includes("tavily"), "configured web_research should name the selected provider");

    console.log("Skill production readiness audit passed: sellable, needs-config, mock-only, and best-effort states are explicit.");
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
