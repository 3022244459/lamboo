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
  run(npmCommand, ["run", "build"], releaseEnv);
  run(process.execPath, ["scripts/desktop-builder.cjs", "--win", "nsis", "--x64"], releaseEnv);
  run(process.execPath, ["scripts/desktop-pack-smoke-check.js"], releaseEnv);
  run(process.execPath, ["scripts/desktop-release-gate.cjs", `--expected-commit=${sourceCommit}`], releaseEnv);
}

try {
  main();
} catch (error) {
  console.error(error?.stack || error);
  process.exit(1);
}
