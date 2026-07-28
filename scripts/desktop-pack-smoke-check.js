const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const unpackedDir = path.join(root, "dist-desktop", "win-unpacked");
const resourcesDir = path.join(unpackedDir, "resources");
const appDir = path.join(resourcesDir, "app");

function read(filePath) {
  assert.ok(fs.existsSync(filePath), `${filePath} should exist`);
  return fs.readFileSync(filePath, "utf8");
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
  assert.ok(!fs.existsSync(path.join(appDir, relativePath)), message);
}

function main() {
  assert.ok(fs.existsSync(unpackedDir), "desktop:pack should create dist-desktop/win-unpacked");
  assert.ok(fs.existsSync(path.join(unpackedDir, "lamboo.exe")), "desktop package should include lamboo.exe");
  assert.ok(fs.existsSync(appDir), "desktop package should include unpacked app resources");

  const appPackage = readJson(path.join(appDir, "package.json"));
  assert.equal(appPackage.name, "lamboo", "packaged app package should keep product name");
  assert.equal(appPackage.main, "desktop/electron/main.cjs", "packaged app should keep Electron main entry");

  const mainSource = read(path.join(appDir, "desktop", "electron", "main.cjs"));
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

  assertMissing("scripts", "desktop package must not include development scripts");
  assertMissing("data", "desktop package must not include local data directory");
  assertMissing("uploads", "desktop package must not include uploaded customer files");
  assertMissing("outputs", "desktop package must not include generated outputs");
  assertMissing("agent-output", "desktop package must not include agent-output directory");

  const appFiles = walkFiles(appDir);
  const forbidden = appFiles.filter((filePath) => /(^|[\\/])\.env(\.|$)|\.env$/.test(filePath));
  assert.deepEqual(forbidden.map((filePath) => path.relative(appDir, filePath)), [], "desktop package must not include env files");

  console.log("Desktop pack smoke passed: unpacked app, resources, production config example, and data exclusions are valid.");
}

main();
