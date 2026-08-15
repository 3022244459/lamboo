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

function runVerification(command, args, label) {
  const result = require("node:child_process").spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: false,
  });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`.trim();
  assert.equal(result.status, 0, `${label} failed${output ? `: ${output}` : ""}`);
  return output;
}

function releaseLayout(platform, arch, version) {
  if (platform === "darwin") {
    const candidates = [
      path.join(root, "dist-desktop", `mac-${arch}`),
      path.join(root, "dist-desktop", "mac"),
    ];
    const unpackedDir = candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
    const appName = fs.existsSync(unpackedDir)
      ? fs.readdirSync(unpackedDir).find((name) => name.endsWith(".app"))
      : "";
    const bundleDir = path.join(unpackedDir, appName || "lamboo.app");
    return {
      bundleDir,
      metadataPath: path.join(bundleDir, "Contents", "Resources", "release-build.json"),
      installerName: `lamboo-${version}-${arch}.dmg`,
    };
  }
  if (platform === "win32") {
    return {
      metadataPath: path.join(root, "dist-desktop", "win-unpacked", "resources", "release-build.json"),
      installerName: `lamboo-Setup-${version}-${arch}.exe`,
    };
  }
  throw new Error(`Desktop release gate is not configured for ${platform}.`);
}

function main() {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const expectedCommit = String(
    argumentValue("--expected-commit")
    || process.env.LAMBOO_RELEASE_COMMIT
    || currentSourceCommit(root),
  ).trim();
  assert.match(expectedCommit, /^[0-9a-f]{40}$/i, "desktop release gate requires a full Git commit SHA");
  const platform = String(argumentValue("--platform") || process.platform).trim();
  const arch = String(argumentValue("--arch") || (platform === "win32" ? "x64" : process.arch)).trim();
  const layout = releaseLayout(platform, arch, packageJson.version);

  const metadataPath = layout.metadataPath;
  assert.ok(fs.existsSync(metadataPath), "packaged desktop must contain resources/release-build.json");
  const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  assert.equal(metadata.schemaVersion, RELEASE_SCHEMA_VERSION, "desktop release metadata schema must be current");
  assert.equal(metadata.product, "lamboo", "desktop release metadata must identify lamboo");
  assert.equal(metadata.version, packageJson.version, "installer version must match package.json");
  assert.equal(metadata.sourceCommit, expectedCommit, "installer source commit must match the release commit");
  assert.equal(metadata.sourceTreeSha256, sourceTreeSha256(root, expectedCommit), "installer source tree digest must match the release commit");
  assert.equal(metadata.officialRelease, true, "public installers must be built in official release mode");
  assert.equal(metadata.trackedWorktreeClean, true, "public installers must come from a clean tracked worktree");

  const installerName = layout.installerName;
  const installerPath = path.join(root, "dist-desktop", installerName);
  assert.ok(fs.existsSync(installerPath), `official installer is missing: ${installerName}`);
  const installerStat = fs.statSync(installerPath);
  assert.ok(installerStat.isFile() && installerStat.size > 0, "official installer must be a non-empty file");

  let signingVerified = false;
  let notarizationTicketVerified = false;
  if (platform === "darwin") {
    runVerification("codesign", ["--verify", "--deep", "--strict", layout.bundleDir], "macOS code signature verification");
    const signature = runVerification("codesign", ["-dv", "--verbose=4", layout.bundleDir], "macOS signature inspection");
    assert.match(signature, /Authority=Developer ID Application:/i, "macOS public app must be signed with Developer ID Application");
    assert.match(signature, /TeamIdentifier=[A-Z0-9]+/i, "macOS public app signature must include an Apple TeamIdentifier");
    runVerification("spctl", ["-a", "-vv", "--type", "execute", layout.bundleDir], "macOS Gatekeeper assessment");
    runVerification("xcrun", ["stapler", "validate", layout.bundleDir], "macOS notarization ticket validation");
    runVerification("hdiutil", ["verify", installerPath], "macOS DMG checksum verification");
    signingVerified = true;
    notarizationTicketVerified = true;
  }

  const manifest = {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    product: "lamboo",
    version: packageJson.version,
    platform,
    arch,
    sourceCommit: expectedCommit,
    sourceTreeSha256: metadata.sourceTreeSha256,
    installer: installerName,
    installerSize: installerStat.size,
    installerSha256: sha256File(installerPath),
    signingVerified,
    notarizationTicketVerified,
    builtAt: metadata.generatedAt,
    verifiedAt: new Date().toISOString(),
  };
  const manifestPath = path.join(root, "dist-desktop", "desktop-release-manifest.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ ok: true, manifestPath, manifest }, null, 2));
}

main();
