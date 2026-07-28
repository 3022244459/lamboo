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
assert.equal(packageJson.scripts["desktop:dist"], "node scripts/desktop-builder.cjs --win nsis --x64");
assert.match(builder, /createDesktopReleaseMetadata/, "desktop builder must generate source metadata before packaging");
assert.match(builder, /LAMBOO_OFFICIAL_RELEASE/, "desktop builder must distinguish official releases");
assert.match(metadata, /Official desktop releases require a clean tracked worktree/, "official release metadata must reject tracked changes");
assert.match(metadata, /sourceTreeSha256/, "desktop release metadata must bind a source tree digest");
assert.match(gate, /installerSha256/, "desktop release gate must hash the installer");
assert.match(gate, /metadata\.sourceCommit, expectedCommit/, "desktop release gate must verify the exact source commit");
assert.match(officialRelease, /run\(npmCommand, \["run", "build"\], releaseEnv\);[\s\S]*desktop-builder\.cjs/, "official desktop release must pass the source build gate before packaging");
assert.match(builderConfig, /release-build\.json/, "desktop package must include release metadata");
assert.match(server, /desktop-release-manifest\.json/, "download endpoint must prefer the verified desktop release manifest");
assert.match(server, /X-Lamboo-Release-Commit/, "download response must expose the source commit");
assert.match(server, /X-Lamboo-Installer-SHA256/, "download response must expose the installer SHA-256");

console.log("Desktop release protocol regression passed: public installers are commit-bound, hashed, and manifest-selected.");
