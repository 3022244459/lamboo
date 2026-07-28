const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  RELEASE_SCHEMA_VERSION,
  currentSourceCommit,
  sourceTreeSha256,
} = require("./desktop-release-metadata.cjs");

const root = path.resolve(__dirname, "..");

function argumentValue(name) {
  const prefix = `${name}=`;
  const item = process.argv.slice(2).find((value) => value.startsWith(prefix));
  return item ? item.slice(prefix.length) : "";
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function main() {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const expectedCommit = String(
    argumentValue("--expected-commit")
    || process.env.LAMBOO_RELEASE_COMMIT
    || currentSourceCommit(root),
  ).trim();
  assert.match(expectedCommit, /^[0-9a-f]{40}$/i, "desktop release gate requires a full Git commit SHA");

  const metadataPath = path.join(root, "dist-desktop", "win-unpacked", "resources", "release-build.json");
  assert.ok(fs.existsSync(metadataPath), "packaged desktop must contain resources/release-build.json");
  const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  assert.equal(metadata.schemaVersion, RELEASE_SCHEMA_VERSION, "desktop release metadata schema must be current");
  assert.equal(metadata.product, "lamboo", "desktop release metadata must identify lamboo");
  assert.equal(metadata.version, packageJson.version, "installer version must match package.json");
  assert.equal(metadata.sourceCommit, expectedCommit, "installer source commit must match the release commit");
  assert.equal(metadata.sourceTreeSha256, sourceTreeSha256(root, expectedCommit), "installer source tree digest must match the release commit");
  assert.equal(metadata.officialRelease, true, "public installers must be built in official release mode");
  assert.equal(metadata.trackedWorktreeClean, true, "public installers must come from a clean tracked worktree");

  const installerName = `lamboo-Setup-${packageJson.version}-x64.exe`;
  const installerPath = path.join(root, "dist-desktop", installerName);
  assert.ok(fs.existsSync(installerPath), `official installer is missing: ${installerName}`);
  const installerStat = fs.statSync(installerPath);
  assert.ok(installerStat.isFile() && installerStat.size > 0, "official installer must be a non-empty file");

  const manifest = {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    product: "lamboo",
    version: packageJson.version,
    sourceCommit: expectedCommit,
    sourceTreeSha256: metadata.sourceTreeSha256,
    installer: installerName,
    installerSize: installerStat.size,
    installerSha256: sha256File(installerPath),
    builtAt: metadata.generatedAt,
    verifiedAt: new Date().toISOString(),
  };
  const manifestPath = path.join(root, "dist-desktop", "desktop-release-manifest.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ ok: true, manifestPath, manifest }, null, 2));
}

main();
