const assert = require("node:assert/strict");

const {
  activatePluginEntitlement,
  buildFallbackDecision,
  buildPluginRecommendations,
  buildProviderHealthSnapshot,
  createPluginQuote,
  rankCapabilityProviders,
  recordPluginUsage,
  resolveInstallAction,
  validatePluginPricing,
} = require("../packages/plugin-orchestrator");

const recent = new Date().toISOString();
const telemetry = [
  { providerId: "provider_a", capabilityId: "web_research", status: "failed", retryable: true, providerContacted: true, failureCode: "RATE_LIMITED", recordedAt: recent },
  { providerId: "provider_a", capabilityId: "web_research", status: "failed", retryable: true, providerContacted: true, failureCode: "UPSTREAM_UNAVAILABLE", recordedAt: recent },
  { providerId: "provider_a", capabilityId: "web_research", status: "failed", retryable: true, providerContacted: true, failureCode: "HTTP_503", recordedAt: recent },
  { providerId: "provider_b", capabilityId: "web_research", status: "completed", providerContacted: true, latencyMs: 420, recordedAt: recent },
];

const unhealthy = buildProviderHealthSnapshot(telemetry, "provider_a", "web_research");
assert.equal(unhealthy.status, "circuit_open");
assert.equal(unhealthy.consecutiveRetryableFailures, 3);

const competition = rankCapabilityProviders({
  requirement: "web_research",
  telemetry,
  candidates: [
    { id: "provider_a", providerId: "provider_a", runtimeSkillId: "provider_a", state: "ready", effective: true, verified: true, matchScore: 100 },
    { id: "provider_b", providerId: "provider_b", runtimeSkillId: "provider_b", state: "ready", effective: true, verified: true, matchScore: 100 },
  ],
});
assert.equal(competition.status, "ready");
assert.equal(competition.selectedProvider.providerId, "provider_b");

const readFallback = buildFallbackDecision({
  failure: { code: "RATE_LIMITED" },
  currentProvider: { providerId: "provider_a" },
  fallbackProviders: competition.evaluatedProviders.filter((item) => item.providerId === "provider_b"),
  operation: { effect: "read" },
});
assert.equal(readFallback.allowed, true);
assert.equal(readFallback.nextProvider.providerId, "provider_b");

const unsafeWriteFallback = buildFallbackDecision({
  failure: { code: "HTTP_503" },
  currentProvider: { providerId: "provider_a" },
  fallbackProviders: competition.evaluatedProviders.filter((item) => item.providerId === "provider_b"),
  operation: { effect: "write", idempotent: false, allowWriteFallback: true },
});
assert.equal(unsafeWriteFallback.allowed, false);

const safeWriteFallback = buildFallbackDecision({
  failure: { code: "HTTP_503" },
  currentProvider: { providerId: "provider_a" },
  fallbackProviders: competition.evaluatedProviders.filter((item) => item.providerId === "provider_b"),
  operation: {
    effect: "write",
    idempotent: true,
    idempotencyKey: "mission_123:send_once",
    semanticCompatibility: "equivalent",
    allowWriteFallback: true,
  },
});
assert.equal(safeWriteFallback.allowed, true);

const freeInstallable = {
  id: "signed_read_tool",
  name: "Signed Read Tool",
  status: "installable",
  installable: true,
  publisherVerified: true,
  requiresApproval: false,
  authRequired: false,
  permissions: ["network_read"],
  pricing: { model: "free" },
};
assert.equal(resolveInstallAction(freeInstallable, { approvalMode: "delegate" }), "auto_install_then_resume");
assert.equal(resolveInstallAction({ ...freeInstallable, authRequired: true }), "approve_install_then_resume");
assert.equal(resolveInstallAction({ ...freeInstallable, pricing: { model: "usage", unitPriceMinor: 50 } }), "quote_and_approve_then_resume");

const recommendations = buildPluginRecommendations({
  requirements: ["design_create"],
  catalog: [
    { id: "future_design", name: "Future Design", status: "discoverable", installable: false, installed: false, capabilities: ["design_create"] },
    { ...freeInstallable, id: "verified_design", name: "Verified Design", capabilities: ["design_create"] },
  ],
  effectiveCapabilities: [],
});
assert.equal(recommendations.find((item) => item.pluginId === "future_design").recommended, false);
assert.equal(recommendations.find((item) => item.pluginId === "future_design").directoryOnly, true);
assert.equal(recommendations.find((item) => item.pluginId === "verified_design").recommended, true);

assert.equal(validatePluginPricing({ model: "usage", unitPriceMinor: 0 }).valid, false);
const paidPlugin = {
  id: "paid_provider",
  name: "Paid Provider",
  pricing: { model: "usage", currency: "CNY", unit: "tool_run", unitPriceMinor: 88 },
};
const quote = createPluginQuote({ plugin: paidPlugin, workspaceId: "workspace_1", quantity: 2 });
assert.equal(quote.status, "approval_required");
assert.equal(quote.subtotalMinor, 176);
assert.throws(
  () => activatePluginEntitlement({ quote, paymentEvidence: {} }),
  (error) => error.code === "PLUGIN_ENTITLEMENT_PAYMENT_REQUIRED",
);
const entitlement = activatePluginEntitlement({
  quote,
  paymentEvidence: { status: "paid", provider: "test_gateway", providerReference: "order_1" },
  activatedBy: "owner",
});
assert.equal(entitlement.status, "active");
assert.equal(recordPluginUsage({ plugin: paidPlugin, entitlement: null, toolRun: { id: "run_1", status: "completed", output: { externalProviderContacted: true } } }).recorded, false);
const usage = recordPluginUsage({ plugin: paidPlugin, entitlement, toolRun: { id: "run_2", status: "completed", output: { externalProviderContacted: true } } });
assert.equal(usage.recorded, true);
assert.equal(usage.record.chargeMinor, 88);
assert.equal(recordPluginUsage({ plugin: paidPlugin, entitlement, toolRun: { id: "run_3", status: "blocked" } }).recorded, false);

console.log("Plugin orchestrator regression check passed.");
