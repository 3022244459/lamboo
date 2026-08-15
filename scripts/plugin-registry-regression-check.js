const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  createPluginPackage,
  createPluginSigningKeyPair,
  scaffoldPluginProject,
} = require("../packages/plugin-sdk");
const {
  activatePluginUpdate,
  catalogForTenant,
  ensurePluginRegistryStore,
  installPublishedPlugin,
  planPluginUpdate,
  publishPluginSubmission,
  registerPluginPublisher,
  reviewPluginSubmission,
  rollbackPluginInstallation,
  submitPluginPackage,
} = require("../packages/plugin-registry");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-plugin-registry-"));
const projectDir = path.join(tempRoot, "private-erp");
scaffoldPluginProject({
  projectDir,
  id: "tibet_enterprise_erp",
  name: "Tibet Enterprise ERP",
  publisher: "Tibet ERP Team",
});
const keys = createPluginSigningKeyPair();
const store = ensurePluginRegistryStore({});
registerPluginPublisher(store, {
  id: "tibet_erp_team",
  name: "Tibet ERP Team",
  type: "private_enterprise",
  status: "verified",
  publicKeys: [{ keyId: keys.keyId, publicKeyPem: keys.publicKeyPem }],
  organizationIds: ["tibet_company"],
}, "lamboo_admin");

const tenant = {
  organizationId: "tibet_company",
  workspaceId: "erp_workspace",
  userId: "owner",
  roles: ["owner"],
};
const outsider = {
  organizationId: "other_company",
  workspaceId: "other_workspace",
  userId: "outsider",
  roles: ["owner"],
};
const runtime = { lambooVersion: "0.1.4", platform: process.platform, arch: process.arch };

function publishCurrentVersion(version) {
  const manifestPath = path.join(projectDir, "plugin.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.version = version;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const envelope = createPluginPackage({
    projectDir,
    privateKeyPem: keys.privateKeyPem,
    publicKeyPem: keys.publicKeyPem,
    visibility: "workspace",
    createdAt: `2026-08-14T00:00:0${version.endsWith("1") ? 1 : 2}.000Z`,
  });
  const submission = submitPluginPackage(store, envelope, {
    publisherId: "tibet_erp_team",
    visibility: "workspace",
    acl: {
      organizationIds: ["tibet_company"],
      workspaceIds: ["erp_workspace"],
      roles: ["owner", "admin"],
    },
    artifactRef: `private://tibet-enterprise-erp/${version}`,
    actor: "owner",
  });
  assert.strictEqual(submission.status, "review_pending");
  const reviewed = reviewPluginSubmission(store, submission.id, {
    decision: "approved",
    reviewedBy: "enterprise_security_admin",
  });
  assert.strictEqual(reviewed.status, "approved");
  return publishPluginSubmission(store, submission.id, "enterprise_registry").release;
}

const releaseV1 = publishCurrentVersion("0.1.0");
assert.strictEqual(releaseV1.securityReview.status, "passed");
assert.strictEqual(catalogForTenant(store, outsider, runtime).length, 0);
const privateCatalog = catalogForTenant(store, tenant, runtime);
assert.strictEqual(privateCatalog.length, 1);
assert.strictEqual(privateCatalog[0].installable, true);

const installations = [];
const installV1 = installPublishedPlugin({
  store,
  installations,
  pluginId: "tibet_enterprise_erp",
  context: tenant,
  runtime,
  smokeTest: { status: "passed", mode: "mock", runtimeRegistered: true },
  actor: "owner",
});
assert.strictEqual(installV1.status, "installed");
assert.strictEqual(installV1.installation.currentRelease.version, "0.1.0");

publishCurrentVersion("0.2.0");
const updatePlan = planPluginUpdate({
  store,
  installations,
  pluginId: "tibet_enterprise_erp",
  context: tenant,
  runtime,
});
assert.strictEqual(updatePlan.status, "update_available");
assert.strictEqual(updatePlan.fromVersion, "0.1.0");
assert.strictEqual(updatePlan.toVersion, "0.2.0");
assert.strictEqual(updatePlan.rollbackWillBeCreated, true);

const failedActivation = activatePluginUpdate({
  store,
  installations,
  pluginId: "tibet_enterprise_erp",
  context: tenant,
  runtime,
  smokeTest: { status: "passed", mode: "mock", runtimeRegistered: false },
  actor: "owner",
});
assert.strictEqual(failedActivation.status, "blocked");
assert.strictEqual(failedActivation.code, "PLUGIN_UPDATE_RUNTIME_REGISTRATION_REQUIRED");
assert.strictEqual(failedActivation.installation.currentRelease.version, "0.1.0");
assert.strictEqual(failedActivation.installation.rollbackHistory.length, 0);

const updated = activatePluginUpdate({
  store,
  installations,
  pluginId: "tibet_enterprise_erp",
  context: tenant,
  runtime,
  smokeTest: { status: "passed", mode: "mock", runtimeRegistered: true },
  actor: "owner",
});
assert.strictEqual(updated.status, "installed");
assert.strictEqual(updated.installation.currentRelease.version, "0.2.0");
assert.strictEqual(updated.installation.rollbackHistory.length, 1);

const rollback = rollbackPluginInstallation({
  store,
  installations,
  pluginId: "tibet_enterprise_erp",
  context: tenant,
  smokeTest: { status: "passed", mode: "mock", runtimeRegistered: true },
  actor: "owner",
});
assert.strictEqual(rollback.status, "rolled_back");
assert.strictEqual(rollback.installation.currentRelease.version, "0.1.0");
assert.ok(store.auditEvents.some((event) => event.type === "installation.release_rolled_back"));

const outsiderInstall = installPublishedPlugin({
  store,
  installations,
  pluginId: "tibet_enterprise_erp",
  context: outsider,
  runtime,
  smokeTest: { status: "passed" },
});
assert.strictEqual(outsiderInstall.status, "blocked");
assert.strictEqual(outsiderInstall.code, "PLUGIN_NOT_VISIBLE_TO_TENANT");

console.log("Plugin Registry regression check passed.");
