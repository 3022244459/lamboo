const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { validatePluginManifest } = require("../plugin-runtime");

const PROVIDER_PACKAGE_ROOT = __dirname;
const PROVIDER_RELEASE_LOCK_PATH = path.join(PROVIDER_PACKAGE_ROOT, "release-lock.json");
const PROVIDER_RELEASE_LOCK = Object.freeze(JSON.parse(fs.readFileSync(PROVIDER_RELEASE_LOCK_PATH, "utf8")));

function packageFiles(packageDir) {
  const files = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else files.push(absolute);
    }
  };
  visit(packageDir);
  return files.sort((left, right) => left.localeCompare(right));
}

function bundledPackageIntegrity(packageDir) {
  const hash = crypto.createHash("sha256");
  for (const filePath of packageFiles(packageDir)) {
    hash.update(path.relative(packageDir, filePath).replaceAll(path.sep, "/"));
    hash.update("\0");
    hash.update(fs.readFileSync(filePath));
    hash.update("\0");
  }
  return `sha256-${hash.digest("base64")}`;
}

function loadBundledProviderPackage(packageDir) {
  const manifestPath = path.join(packageDir, "plugin.json");
  const rawManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const integrity = bundledPackageIntegrity(packageDir);
  const releaseLock = PROVIDER_RELEASE_LOCK.packages?.[rawManifest.id] || null;
  if (!releaseLock) throw new Error(`Bundled provider package ${rawManifest.id || packageDir} is missing from the release lock.`);
  if (releaseLock.version !== rawManifest.version || releaseLock.integrity !== integrity) {
    throw new Error(`Bundled provider package ${rawManifest.id} does not match the pinned release lock.`);
  }
  const manifest = {
    ...rawManifest,
    availability: "installable",
    publisher: {
      ...(rawManifest.publisher || {}),
      verified: true,
    },
    source: {
      ...(rawManifest.source || {}),
      type: "first_party",
      packageUrl: `lamboo-bundled://${rawManifest.id}@${rawManifest.version}`,
      integrity,
      signature: `release-lock:${rawManifest.id}@${rawManifest.version}`,
      signatureProvider: "lamboo_bundled_release_lock",
      exactVersion: rawManifest.version,
    },
  };
  const validation = validatePluginManifest(manifest, { requireActionLevelPermissions: true });
  if (!validation.valid) {
    const details = validation.errors.map((item) => item.code).join(", ");
    throw new Error(`Bundled provider package ${rawManifest.id || packageDir} is invalid: ${details}`);
  }
  return Object.freeze({
    id: validation.manifest.id,
    packageDir,
    manifestPath,
    integrity,
    manifest: Object.freeze(validation.manifest),
  });
}

function loadBundledProviderPackages() {
  const packages = fs.readdirSync(PROVIDER_PACKAGE_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(PROVIDER_PACKAGE_ROOT, entry.name, "plugin.json")))
    .map((entry) => loadBundledProviderPackage(path.join(PROVIDER_PACKAGE_ROOT, entry.name)));
  return Object.freeze(Object.fromEntries(packages.map((item) => [item.id, item])));
}

const BUNDLED_PROVIDER_PACKAGES = loadBundledProviderPackages();

function getBundledProviderPackage(pluginId = "") {
  return BUNDLED_PROVIDER_PACKAGES[String(pluginId || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")] || null;
}

function verifyBundledProviderPackage(pluginId = "") {
  const bundled = getBundledProviderPackage(pluginId);
  if (!bundled) return { valid: false, code: "BUNDLED_PROVIDER_PACKAGE_NOT_FOUND" };
  const currentIntegrity = bundledPackageIntegrity(bundled.packageDir);
  const releaseLock = PROVIDER_RELEASE_LOCK.packages?.[bundled.id] || null;
  if (!releaseLock || releaseLock.version !== bundled.manifest.version || currentIntegrity !== releaseLock.integrity) {
    return {
      valid: false,
      code: "BUNDLED_PROVIDER_PACKAGE_INTEGRITY_MISMATCH",
      expected: releaseLock?.integrity || "",
      actual: currentIntegrity,
    };
  }
  return {
    valid: true,
    code: "BUNDLED_PROVIDER_PACKAGE_VERIFIED",
    integrity: currentIntegrity,
    manifest: bundled.manifest,
    manifestPath: bundled.manifestPath,
  };
}

function marketplaceOptionsForBundledProvider(pluginId = "") {
  const bundled = getBundledProviderPackage(pluginId);
  if (!bundled) return {};
  const manifest = bundled.manifest;
  return {
    capabilities: manifest.capabilities,
    runtimeSkillId: manifest.id,
    configSkillId: manifest.id,
    connectionMode: "direct_runtime",
    publisherVerified: true,
    sourceType: "first_party",
    docsUrl: manifest.docsUrl,
    permissions: manifest.permissions.map((permission) => permission.id),
    requiresApproval: true,
    installPackage: {
      sourceType: "first_party",
      packageUrl: manifest.source.packageUrl,
      version: manifest.version,
      integrity: manifest.source.integrity,
      signature: manifest.source.signature,
      signatureProvider: manifest.source.signatureProvider,
      manifestPath: bundled.manifestPath,
    },
  };
}

module.exports = {
  PROVIDER_PACKAGE_ROOT,
  PROVIDER_RELEASE_LOCK_PATH,
  PROVIDER_RELEASE_LOCK,
  BUNDLED_PROVIDER_PACKAGES,
  bundledPackageIntegrity,
  getBundledProviderPackage,
  marketplaceOptionsForBundledProvider,
  verifyBundledProviderPackage,
};
