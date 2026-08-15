const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  createPluginPackage,
  createPluginSigningKeyPair,
  extractPluginPackage,
  scaffoldPluginProject,
  validatePluginProject,
  verifyPluginPackage,
} = require("../packages/plugin-sdk");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-plugin-sdk-"));
const projectDir = path.join(tempRoot, "inventory-plugin");

const scaffold = scaffoldPluginProject({
  projectDir,
  id: "inventory_connector",
  name: "Inventory Connector",
  publisher: "Acme Enterprise",
});
assert.strictEqual(scaffold.status, "created");
assert.ok(fs.existsSync(path.join(projectDir, "plugin.json")));

const projectValidation = validatePluginProject(projectDir, { visibility: "workspace" });
assert.strictEqual(projectValidation.valid, true);
assert.strictEqual(projectValidation.securityReview.status, "passed");
assert.ok(projectValidation.files.some((file) => file.path === "tools/index.js"));

const keyPair = createPluginSigningKeyPair();
const packageEnvelope = createPluginPackage({
  projectDir,
  privateKeyPem: keyPair.privateKeyPem,
  publicKeyPem: keyPair.publicKeyPem,
  visibility: "workspace",
  createdAt: "2026-08-14T00:00:00.000Z",
});
assert.strictEqual(packageEnvelope.signature.algorithm, "ed25519");
assert.strictEqual(packageEnvelope.signature.keyId, keyPair.keyId);
assert.ok(packageEnvelope.integrity.startsWith("sha256-"));

const trustedVerification = verifyPluginPackage(packageEnvelope, {
  trustStore: {
    [keyPair.keyId]: {
      publicKeyPem: keyPair.publicKeyPem,
      trustLevel: "enterprise_trusted",
    },
  },
});
assert.strictEqual(trustedVerification.valid, true);
assert.strictEqual(trustedVerification.trustLevel, "enterprise_trusted");

const untrustedVerification = verifyPluginPackage(packageEnvelope);
assert.strictEqual(untrustedVerification.valid, false);
assert.ok(untrustedVerification.issues.some((issue) => issue.code === "PLUGIN_PACKAGE_PUBLISHER_KEY_UNTRUSTED"));

const tamperedPackage = JSON.parse(JSON.stringify(packageEnvelope));
tamperedPackage.files.find((file) => file.path === "tools/index.js").contentBase64 = Buffer.from("module.exports = {};\n").toString("base64");
const tamperedVerification = verifyPluginPackage(tamperedPackage, { publicKeyPem: keyPair.publicKeyPem });
assert.strictEqual(tamperedVerification.valid, false);
assert.ok(tamperedVerification.issues.some((issue) => issue.code === "PLUGIN_PACKAGE_FILE_DIGEST_MISMATCH"));

const extractedDir = path.join(tempRoot, "extracted");
const extracted = extractPluginPackage(packageEnvelope, extractedDir, { publicKeyPem: keyPair.publicKeyPem });
assert.strictEqual(extracted.status, "extracted");
assert.strictEqual(
  fs.readFileSync(path.join(extractedDir, "plugin.json"), "utf8"),
  fs.readFileSync(path.join(projectDir, "plugin.json"), "utf8"),
);

fs.writeFileSync(path.join(projectDir, "tools", "private.key"), "not-a-real-key");
const unsafeValidation = validatePluginProject(projectDir, { visibility: "workspace" });
assert.strictEqual(unsafeValidation.valid, false);
assert.ok(unsafeValidation.issues.some((issue) => issue.code === "PLUGIN_PACKAGE_SECRET_FILE_FORBIDDEN"));

console.log("Plugin SDK regression check passed.");
