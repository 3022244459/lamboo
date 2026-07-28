const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { createDesktopReleaseMetadata } = require("./desktop-release-metadata.cjs");

const root = path.resolve(__dirname, "..");
const cacheRoot = path.join(root, ".cache", "electron-builder");
const electronCache = path.join(cacheRoot, "electron");
const builderCache = path.join(cacheRoot, "builder");
const localAppData = path.join(cacheRoot, "local-app-data");
const cli = path.join(root, "node_modules", "electron-builder", "cli.js");

fs.mkdirSync(electronCache, { recursive: true });
fs.mkdirSync(builderCache, { recursive: true });
fs.mkdirSync(localAppData, { recursive: true });

if (!fs.existsSync(cli)) {
  console.error("electron-builder is not installed. Run npm install first.");
  process.exit(1);
}

const builderArgs = process.argv.slice(2);
const officialRelease = process.env.LAMBOO_OFFICIAL_RELEASE === "1"
  || builderArgs.includes("--win");
try {
  const release = createDesktopReleaseMetadata({
    root,
    officialRelease,
    expectedCommit: process.env.LAMBOO_RELEASE_COMMIT,
  });
  console.log(`Desktop release metadata: ${release.outputPath}`);
  console.log(`Desktop source commit: ${release.metadata.sourceCommit}`);
} catch (error) {
  console.error(error?.stack || error);
  process.exit(1);
}

const result = spawnSync(process.execPath, [cli, ...builderArgs], {
  cwd: root,
  env: {
    ...process.env,
    ELECTRON_CACHE: electronCache,
    ELECTRON_BUILDER_CACHE: builderCache,
    LOCALAPPDATA: localAppData,
  },
  stdio: "inherit",
  shell: false,
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(typeof result.status === "number" ? result.status : 1);
