const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-plugin-server-"));
process.env.LAMBOO_DATA_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_STATE_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_DATA_FILE = path.join(tempRoot, "workflow-data.json");

const {
  buildEffectiveCapabilityRegistry,
  buildMarketplacePluginCatalogForClient,
  buildPluginRuntimeLayers,
  currentPluginTenantContext,
  pluginRegistryStateForClient,
  registerPluginPublisherForWorkspace,
} = require("../server");
const {
  createPluginPackage,
  createPluginSigningKeyPair,
  scaffoldPluginProject,
} = require("../packages/plugin-sdk");
const {
  ensurePluginRegistryStore,
  installPublishedPlugin,
  publishPluginSubmission,
  registerPluginPublisher,
  reviewPluginSubmission,
  submitPluginPackage,
} = require("../packages/plugin-registry");

const data = {
  accountControl: {
    account: {
      accountId: "owner",
      organizationId: "tibet_company",
      workspaceId: "erp_workspace",
      roles: ["owner"],
    },
  },
  organizationRuntime: {},
  marketplacePluginInstallations: [],
  pluginReleaseInstallations: [],
  pluginPackageManifests: [],
  pluginMcpRegistrations: [],
  toolRuns: [],
  profile: { integrations: {} },
};

const tenant = currentPluginTenantContext(data);
assert.strictEqual(tenant.organizationId, "tibet_company");
assert.strictEqual(tenant.workspaceId, "erp_workspace");

const projectDir = path.join(tempRoot, "private-erp");
scaffoldPluginProject({
  projectDir,
  id: "tibet_enterprise_erp",
  name: "Tibet Enterprise ERP",
  publisher: "Tibet ERP Team",
});
const manifestPath = path.join(projectDir, "plugin.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
manifest.runtime.type = "mcp";
manifest.components.mcpServers = [{
  id: "erp_mcp",
  transport: "streamable_http",
  endpoint: "https://erp.example.com/mcp",
}];
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
const keys = createPluginSigningKeyPair();
const envelope = createPluginPackage({
  projectDir,
  privateKeyPem: keys.privateKeyPem,
  publicKeyPem: keys.publicKeyPem,
  visibility: "workspace",
  createdAt: "2026-08-14T00:00:00.000Z",
});

const store = ensurePluginRegistryStore(data);
registerPluginPublisher(store, {
  id: "tibet_erp_team",
  name: "Tibet ERP Team",
  type: "private_enterprise",
  status: "verified",
  organizationIds: [tenant.organizationId],
  publicKeys: [{ keyId: keys.keyId, publicKeyPem: keys.publicKeyPem }],
});
const submission = submitPluginPackage(store, envelope, {
  publisherId: "tibet_erp_team",
  visibility: "workspace",
  acl: { organizationIds: [tenant.organizationId], workspaceIds: [tenant.workspaceId] },
  artifactRef: "private://tibet-enterprise-erp/0.1.0",
  actor: tenant.userId,
});
reviewPluginSubmission(store, submission.id, { decision: "approved", reviewedBy: "security_admin" });
publishPluginSubmission(store, submission.id, "private_registry");

let marketEntry = buildMarketplacePluginCatalogForClient(data).find((item) => item.id === "tibet_enterprise_erp");
assert.ok(marketEntry);
assert.strictEqual(marketEntry.privatePlugin, true);
assert.strictEqual(marketEntry.installable, true);
assert.strictEqual(marketEntry.status, "installable");

const installationResult = installPublishedPlugin({
  store,
  installations: data.pluginReleaseInstallations,
  pluginId: "tibet_enterprise_erp",
  context: tenant,
  runtime: { lambooVersion: "0.1.4", platform: process.platform, arch: process.arch },
  smokeTest: { status: "passed", mode: "package_extracted", runtimeRegistered: false },
  actor: tenant.userId,
});
assert.strictEqual(installationResult.status, "installed_pending_runtime");

marketEntry = buildMarketplacePluginCatalogForClient(data).find((item) => item.id === "tibet_enterprise_erp");
assert.strictEqual(marketEntry.status, "needs_verification");
assert.strictEqual(marketEntry.realStatus, "runtime_registration_required");
assert.strictEqual(marketEntry.effective, false);
assert.ok(!buildEffectiveCapabilityRegistry(data).some((item) => item.providerId === "tibet_enterprise_erp"));

const layers = buildPluginRuntimeLayers(data);
assert.ok(layers.publishingRegistry.catalog.some((item) => item.pluginId === "tibet_enterprise_erp"));
assert.strictEqual(pluginRegistryStateForClient(data).installations[0].status, "installed_pending_runtime");

assert.throws(
  () => registerPluginPublisherForWorkspace(data, {
    id: "self_verified_partner",
    name: "Self Verified Partner",
    type: "verified_partner",
    status: "verified",
  }),
  (error) => error.code === "PLUGIN_REGISTRY_AUTHORITY_REQUIRED",
);

const appSource = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
assert.match(appSource, /data-published-plugin-install/);
assert.match(appSource, /data-published-plugin-update/);
assert.match(appSource, /data-published-plugin-rollback/);
assert.match(appSource, /企业私有插件/);

console.log("Plugin phase 3 server integration regression check passed.");
