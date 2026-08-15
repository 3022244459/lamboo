const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const asar = require("@electron/asar");

const root = path.resolve(__dirname, "..");

function desktopPackageLayout() {
  if (process.platform === "darwin") {
    const candidates = [
      path.join(root, "dist-desktop", `mac-${process.arch}`),
      path.join(root, "dist-desktop", "mac"),
    ];
    const unpackedDir = candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
    const appBundle = fs.existsSync(unpackedDir)
      ? fs.readdirSync(unpackedDir).find((name) => name.endsWith(".app"))
      : "";
    const bundleDir = appBundle ? path.join(unpackedDir, appBundle) : path.join(unpackedDir, "lamboo.app");
    const resourcesDir = path.join(bundleDir, "Contents", "Resources");
    return {
      platform: "darwin",
      unpackedDir,
      resourcesDir,
      appDir: path.join(resourcesDir, "app"),
      appArchive: path.join(resourcesDir, "app.asar"),
      executable: path.join(bundleDir, "Contents", "MacOS", "lamboo"),
    };
  }
  const unpackedDir = path.join(root, "dist-desktop", "win-unpacked");
  const resourcesDir = path.join(unpackedDir, "resources");
  return {
    platform: "win32",
    unpackedDir,
    resourcesDir,
    appDir: path.join(resourcesDir, "app"),
    appArchive: path.join(resourcesDir, "app.asar"),
    executable: path.join(unpackedDir, "lamboo.exe"),
  };
}

const layout = desktopPackageLayout();
const { unpackedDir, resourcesDir, appDir, appArchive } = layout;

function hasAsarPackage() {
  return fs.existsSync(appArchive);
}

function packagedFileExists(relativePath) {
  if (!hasAsarPackage()) return fs.existsSync(path.join(appDir, relativePath));
  try {
    asar.statFile(appArchive, relativePath.replaceAll(path.sep, "/"));
    return true;
  } catch {
    return false;
  }
}

function read(filePath) {
  assert.ok(fs.existsSync(filePath), `${filePath} should exist`);
  return fs.readFileSync(filePath, "utf8");
}

function readPackaged(relativePath) {
  if (!hasAsarPackage()) return read(path.join(appDir, relativePath));
  return asar.extractFile(appArchive, relativePath.replaceAll(path.sep, "/")).toString("utf8");
}

function readJson(filePath) {
  return JSON.parse(read(filePath));
}

function walkFiles(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      walkFiles(fullPath, results);
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

function assertMissing(relativePath, message) {
  assert.ok(!packagedFileExists(relativePath), message);
}

function main() {
  assert.ok(fs.existsSync(unpackedDir), "desktop:pack should create the platform-specific unpacked directory");
  assert.ok(fs.existsSync(layout.executable), "desktop package should include its platform executable");
  assert.ok(fs.existsSync(appDir) || hasAsarPackage(), "desktop package should include app resources in an ASAR archive or unpacked directory");

  const appPackage = JSON.parse(readPackaged("package.json"));
  assert.equal(appPackage.name, "lamboo", "packaged app package should keep product name");
  assert.equal(appPackage.main, "desktop/electron/main.cjs", "packaged app should keep Electron main entry");

  const mainSource = readPackaged(path.join("desktop", "electron", "main.cjs"));
  assert.match(mainSource, /assertDesktopControlPlaneConfig/, "packaged app should validate Control Plane config");
  assert.match(mainSource, /Packaged lamboo desktop requires CLOUD_CONTROL_PLANE_URL or desktop-config\.json/, "packaged app should fail clearly when cloud URL is missing");

  const productionConfig = readJson(path.join(resourcesDir, "desktop-config.json"));
  assert.equal(productionConfig.cloudControlPlaneUrl, "https://api.lamboo.work", "production desktop config should point to lamboo cloud API");
  assert.equal(productionConfig.modelGatewayEnforcement, "strict", "production desktop config should keep strict gateway mode");

  const configExample = readJson(path.join(resourcesDir, "desktop-config.production.example.json"));
  assert.equal(configExample.cloudControlPlaneUrl, "https://control.your-domain.example", "production config example should ship next to resources");
  assert.equal(configExample.modelGatewayEnforcement, "strict", "production config example should keep strict gateway mode");

  const releaseBuild = readJson(path.join(resourcesDir, "release-build.json"));
  assert.equal(releaseBuild.schemaVersion, "lamboo.desktop-release.v1", "desktop package must include release metadata");
  assert.equal(releaseBuild.product, "lamboo", "desktop release metadata must identify lamboo");
  assert.equal(releaseBuild.version, appPackage.version, "desktop release metadata version must match the packaged app");
  assert.match(releaseBuild.sourceCommit, /^[0-9a-f]{40}$/i, "desktop release metadata must contain the full source commit");
  assert.match(releaseBuild.sourceTreeSha256, /^[0-9a-f]{64}$/i, "desktop release metadata must contain the source tree digest");

  assertMissing("data", "desktop package must not include local data directory");
  assertMissing("uploads", "desktop package must not include uploaded customer files");
  assertMissing("outputs", "desktop package must not include generated outputs");
  assertMissing("agent-output", "desktop package must not include agent-output directory");

  const appFiles = hasAsarPackage()
    ? asar.listPackage(appArchive).map((item) => item.replace(/^\//, ""))
    : walkFiles(appDir).map((filePath) => path.relative(appDir, filePath));
  const forbidden = appFiles.filter((filePath) => /(^|[\\/])\.env(\.|$)|\.env$/.test(filePath));
  assert.deepEqual(forbidden, [], "desktop package must not include env files");
  const packagedScripts = appFiles.filter((filePath) => filePath.startsWith("scripts/") && filePath !== "scripts/render-pdf.js");
  assert.deepEqual(packagedScripts, [], "desktop package must not include development scripts beyond the runtime PDF renderer");
  assert.ok(packagedFileExists(path.join("skills", "artifact-verification", "skill-manifest.json")), "desktop package should include bundled skill manifests");
  assert.ok(packagedFileExists(path.join("scripts", "render-pdf.js")), "desktop package should include the runtime PDF renderer");

  console.log(`Desktop pack smoke passed for ${layout.platform}/${process.arch}: unpacked app, resources, production config example, and data exclusions are valid.`);
}

main();
