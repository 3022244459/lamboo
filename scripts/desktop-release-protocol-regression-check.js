const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const packageJson = JSON.parse(read("package.json"));
const builder = read("scripts/desktop-builder.cjs");
const metadata = read("scripts/desktop-release-metadata.cjs");
const gate = read("scripts/desktop-release-gate.cjs");
const officialRelease = read("scripts/desktop-official-release.cjs");
const builderConfig = read("electron-builder.yml");
const server = read("server.js");

assert.equal(packageJson.scripts["desktop:release"], "node scripts/desktop-official-release.cjs");
assert.equal(packageJson.scripts["check:desktop-release"], "node scripts/desktop-release-gate.cjs");
assert.equal(packageJson.scripts["desktop:dist"], "node scripts/desktop-builder.cjs");
assert.equal(packageJson.scripts["desktop:dist:mac"], "node scripts/desktop-builder.cjs --mac dmg --arm64");
assert.equal(packageJson.scripts["desktop:dist:win"], "node scripts/desktop-builder.cjs --win nsis --x64");
assert.match(builder, /createDesktopReleaseMetadata/, "desktop builder must generate source metadata before packaging");
assert.match(builder, /LAMBOO_OFFICIAL_RELEASE/, "desktop builder must distinguish official releases");
assert.match(builder, /Developer ID Application/, "official macOS builds must require a Developer ID Application identity");
assert.match(builder, /hasCompleteNotarizationCredentials/, "official macOS builds must require notarization credentials");
assert.match(builder, /forceCodeSigning=true/, "official macOS builds must fail rather than publish an unsigned app");
assert.match(builder, /notarize=true/, "official macOS builds must enable notarization");
assert.match(metadata, /Official desktop releases require a clean tracked worktree/, "official release metadata must reject tracked changes");
assert.match(metadata, /sourceTreeSha256/, "desktop release metadata must bind a source tree digest");
assert.match(gate, /installerSha256/, "desktop release gate must hash the installer");
assert.match(gate, /codesign[\s\S]*--verify[\s\S]*--deep[\s\S]*--strict/, "desktop release gate must verify the macOS code signature");
assert.match(gate, /Developer ID Application/, "desktop release gate must reject non-distribution macOS certificates");
assert.match(gate, /stapler[\s\S]*validate/, "desktop release gate must validate the stapled notarization ticket");
assert.match(gate, /spctl[\s\S]*--type[\s\S]*execute/, "desktop release gate must pass Gatekeeper assessment");
assert.match(gate, /metadata\.sourceCommit, expectedCommit/, "desktop release gate must verify the exact source commit");
const buildGateIndex = officialRelease.indexOf('run(npmCommand, ["run", "build"], releaseEnv);');
const packageIndex = officialRelease.indexOf("run(process.execPath, targetArgs, releaseEnv);");
assert.ok(buildGateIndex >= 0 && packageIndex > buildGateIndex, "official desktop release must pass the source build gate before packaging");
assert.match(officialRelease, /process\.platform === "darwin"[\s\S]*--mac[\s\S]*dmg/, "official release must build a DMG on macOS");
assert.match(officialRelease, /process\.platform === "win32"[\s\S]*--win[\s\S]*nsis/, "official release must retain the Windows NSIS target");
assert.match(builderConfig, /release-build\.json/, "desktop package must include release metadata");
assert.match(builderConfig, /mac:[\s\S]*artifactName:\s*lamboo-\$\{version\}-\$\{arch\}\.\$\{ext\}/, "macOS release artifacts must have a deterministic name");
assert.match(server, /desktop-release-manifest\.json/, "download endpoint must prefer the verified desktop release manifest");
assert.match(server, /\/downloads\/lamboo-desktop/, "website and API should have a manifest-selected desktop download endpoint");
assert.match(server, /\/downloads\/lamboo-macos-arm64\.dmg/, "server should expose the Apple Silicon DMG route");
assert.match(server, /application\/x-apple-diskimage/, "macOS downloads should use the DMG media type");
assert.match(server, /X-Lamboo-Release-Commit/, "download response must expose the source commit");
assert.match(server, /X-Lamboo-Installer-SHA256/, "download response must expose the installer SHA-256");

console.log("Desktop release protocol regression passed: public installers are commit-bound, hashed, and manifest-selected.");
