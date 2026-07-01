const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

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

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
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
