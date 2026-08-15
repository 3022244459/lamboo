const assert = require("assert");

const {
  PLUGIN_LIFECYCLE_STATE,
  validatePluginManifest,
  transitionPluginState,
  resolvePluginInstallDecision,
  buildEffectiveCapabilities,
  resolvePluginPolicy,
} = require("../packages/plugin-runtime");

const catalogOnlyCanva = {
  id: "canva",
  name: "Canva",
  version: "0.0.0",
  availability: "discoverable",
  publisher: { name: "Canva", verified: true },
  capabilities: ["design.create", "design.export"],
  runtime: { type: "oauth_api" },
  auth: { type: "oauth2", required: true },
  permissions: [
    { id: "network_write", actions: ["design.create"], scopes: ["design:write"], risk: "high" },
  ],
};

const catalogValidation = validatePluginManifest(catalogOnlyCanva, { requireActionLevelPermissions: true });
assert.equal(catalogValidation.valid, true, "A catalog-only entry must be valid for discovery.");
assert(catalogValidation.warnings.some((warning) => warning.code === "PLUGIN_CATALOG_ONLY"));
const catalogDecision = resolvePluginInstallDecision({ manifest: catalogOnlyCanva });
assert.equal(catalogDecision.action, "unavailable", "Catalog-only entries must never become fake installs.");

const verifiedLocalPlugin = {
  protocolVersion: "lamboo.plugin.v1",
  id: "document-renderer",
  name: "Document Renderer",
  version: "1.0.0",
  availability: "installable",
  publisher: { name: "lamboo", verified: true },
  capabilities: ["document.render"],
  components: { skills: ["skills/render.md"], tools: ["tools/render.js"] },
  runtime: { type: "native", entry: "tools/render.js" },
  auth: { type: "none", required: false },
  permissions: [{ id: "filesystem_write", actions: ["document.render"], scopes: ["workspace"], risk: "high" }],
  source: {
    type: "skill_package",
    packageUrl: "https://packages.lamboo.ai/document-renderer-1.0.0.tgz",
    integrity: "sha256-ZXhhbXBsZQ==",
    signature: "test-signature",
    exactVersion: "1.0.0"
  },
  smokeTest: { mode: "mock", action: "document.render" },
};

const installValidation = validatePluginManifest(verifiedLocalPlugin, { requireActionLevelPermissions: true });
assert.equal(installValidation.valid, true, JSON.stringify(installValidation.errors));
const installDecision = resolvePluginInstallDecision({
  manifest: verifiedLocalPlugin,
  userSettings: { approvalMode: "delegate" },
  workspacePolicy: { autoInstallLowRisk: true },
});
assert.equal(installDecision.action, "request_approval", "Dangerous write permissions always require approval.");

const installing = transitionPluginState(
  { pluginId: "document-renderer", state: PLUGIN_LIFECYCLE_STATE.NOT_INSTALLED },
  PLUGIN_LIFECYCLE_STATE.INSTALLING,
  { approvalId: "approval_1" },
);
const installed = transitionPluginState(
  installing.record,
  PLUGIN_LIFECYCLE_STATE.AVAILABLE,
  { smokeTest: "passed", packageDigest: installValidation.digest },
);
assert.equal(installed.event.type, "plugin.available");
assert.equal(installed.record.lifecycleEvents.length, 2);
assert.throws(
  () => transitionPluginState(installed.record, PLUGIN_LIFECYCLE_STATE.INSTALLING),
  (error) => error.code === "PLUGIN_STATE_TRANSITION_INVALID",
);

const effective = buildEffectiveCapabilities({
  manifest: { ...verifiedLocalPlugin, availability: "installed" },
  installation: installed.record,
  connection: { status: "verified" },
  health: { status: "passed" },
});
assert.equal(effective[0].effective, true);
assert.equal(effective[0].status, "ready");

const inheritedPolicy = resolvePluginPolicy({
  pluginId: "document-renderer",
  action: "document.render",
  roles: ["operator"],
  policies: {
    system: { default: { effect: "allow", installation: "allow", approvalMode: "delegate" } },
    organization: {},
    workspace: { plugins: { "document-renderer": { approvalMode: "request" } } },
    roles: { operator: { plugins: { "document-renderer": { allowedActions: ["document.render"] } } } },
    user: {},
  },
});
assert.equal(inheritedPolicy.enabled, true);
assert.equal(inheritedPolicy.actionAllowed, true);
assert.equal(inheritedPolicy.approvalMode, "request");

const missionCannotElevate = resolvePluginPolicy({
  pluginId: "document-renderer",
  action: "document.render",
  policies: {
    system: { default: { effect: "allow" } },
    organization: { plugins: { "document-renderer": { effect: "deny" } } },
    workspace: {},
    roles: {},
    user: {},
  },
  missionPolicy: { plugins: { "document-renderer": { effect: "allow" } } },
});
assert.equal(missionCannotElevate.enabled, false, "Mission policy must not elevate a plugin denied above it.");

console.log("plugin-runtime-foundation-check: passed");
