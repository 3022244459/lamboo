const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  createDesktopReleaseMetadata,
  currentSourceCommit,
} = require("./desktop-release-metadata.cjs");

const root = path.resolve(__dirname, "..");

function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "inherit",
    shell: false,
  });
  if (result.error || result.status !== 0) {
    throw result.error || new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

function main() {
  const sourceCommit = currentSourceCommit(root);
  createDesktopReleaseMetadata({
    root,
    officialRelease: true,
    expectedCommit: sourceCommit,
  });
  const releaseEnv = {
    LAMBOO_OFFICIAL_RELEASE: "1",
    LAMBOO_RELEASE_COMMIT: sourceCommit,
  };
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const targetArgs = process.platform === "darwin"
    ? ["scripts/desktop-builder.cjs", "--mac", "dmg", process.arch === "arm64" ? "--arm64" : "--x64"]
    : process.platform === "win32"
      ? ["scripts/desktop-builder.cjs", "--win", "nsis", "--x64"]
      : null;
  if (!targetArgs) throw new Error(`Official desktop release is not configured for ${process.platform}.`);
  run(npmCommand, ["run", "build"], releaseEnv);
  run(process.execPath, targetArgs, releaseEnv);
  run(process.execPath, ["scripts/desktop-pack-smoke-check.js"], releaseEnv);
  run(process.execPath, [
    "scripts/desktop-release-gate.cjs",
    `--expected-commit=${sourceCommit}`,
    `--platform=${process.platform}`,
    `--arch=${process.platform === "win32" ? "x64" : process.arch}`,
  ], releaseEnv);
}

try {
  main();
} catch (error) {
  console.error(error?.stack || error);
  process.exit(1);
}
