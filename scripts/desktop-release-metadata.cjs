const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const RELEASE_SCHEMA_VERSION = "lamboo.desktop-release.v1";
const RELEASE_SOURCE_PATHS = [
  "server.js",
  "package.json",
  "package-lock.json",
  "electron-builder.yml",
  "desktop",
  "public",
  "packages",
  "cloud-control-plane",
];

function runGit(root, args, options = {}) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: options.encoding || "utf8",
    stdio: options.stdio || ["ignore", "pipe", "pipe"],
    shell: false,
  });
  if (result.error || result.status !== 0) {
    const message = String(result.stderr || result.error?.message || "git command failed").trim();
    throw new Error(message);
  }
  return String(result.stdout || "").trim();
}

function currentSourceCommit(root) {
  return runGit(root, ["rev-parse", "HEAD"]);
}

function trackedWorktreeChanges(root) {
  return runGit(root, ["status", "--short", "--untracked-files=no"])
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function sourceTreeSha256(root, commit) {
  const tree = runGit(root, [
    "ls-tree",
    "-r",
    "--full-tree",
    commit,
    "--",
    ...RELEASE_SOURCE_PATHS,
  ]);
  return crypto.createHash("sha256").update(`${tree}\n`, "utf8").digest("hex");
}

function createDesktopReleaseMetadata(options = {}) {
  const root = path.resolve(options.root || path.join(__dirname, ".."));
  const officialRelease = options.officialRelease === true;
  const sourceCommit = currentSourceCommit(root);
  const expectedCommit = String(options.expectedCommit || process.env.LAMBOO_RELEASE_COMMIT || sourceCommit).trim();
  if (!/^[0-9a-f]{40}$/i.test(expectedCommit)) {
    throw new Error("LAMBOO_RELEASE_COMMIT must be a full 40-character Git commit SHA");
  }
  if (sourceCommit !== expectedCommit) {
    throw new Error(`Desktop release commit mismatch: HEAD=${sourceCommit}, expected=${expectedCommit}`);
  }

  const trackedChanges = trackedWorktreeChanges(root);
  if (officialRelease && trackedChanges.length) {
    throw new Error(`Official desktop releases require a clean tracked worktree:\n${trackedChanges.join("\n")}`);
  }

  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const metadata = {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    product: "lamboo",
    version: String(packageJson.version || ""),
    sourceCommit,
    sourceTreeSha256: sourceTreeSha256(root, sourceCommit),
    officialRelease,
    trackedWorktreeClean: trackedChanges.length === 0,
    generatedAt: new Date().toISOString(),
  };
  const outputPath = path.join(root, ".cache", "desktop-release", "release-build.json");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
  return { metadata, outputPath };
}

module.exports = {
  RELEASE_SCHEMA_VERSION,
  RELEASE_SOURCE_PATHS,
  createDesktopReleaseMetadata,
  currentSourceCommit,
  sourceTreeSha256,
  trackedWorktreeChanges,
};
