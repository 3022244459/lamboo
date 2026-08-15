const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const mainPath = path.join(root, "desktop", "electron", "main.cjs");
const preloadPath = path.join(root, "desktop", "electron", "preload.cjs");

function read(filePath) {
  assert.ok(fs.existsSync(filePath), `${filePath} should exist`);
  return fs.readFileSync(filePath, "utf8");
}

function main() {
  const mainSource = read(mainPath);
  const preloadSource = read(preloadPath);

  assert.match(mainSource, /DESKTOP_RUNTIME:\s*"1"/, "desktop shell should boot server in desktop runtime mode");
  assert.match(mainSource, /desktopConfigPaths/, "desktop shell should search desktop-config.json locations");
  assert.match(mainSource, /configuredControlPlaneUrl/, "desktop shell should resolve Control Plane URL from env or config");
  assert.match(mainSource, /assertDesktopControlPlaneConfig/, "desktop shell should validate production Control Plane URL before spawning runtime");
  assert.match(mainSource, /async function startLocalRuntimeIfNeeded\(\) \{\s*assertDesktopControlPlaneConfig\(\);/s, "desktop shell should validate Control Plane config before reusing an already-running runtime");
  assert.match(mainSource, /Packaged lamboo desktop requires CLOUD_CONTROL_PLANE_URL or desktop-config\.json/, "packaged shell should not silently default to localhost cloud");
  assert.match(mainSource, /local-cloud-postgres-dev\.cjs/, "desktop shell should be able to boot the local cloud control plane stack in development");
  assert.match(mainSource, /shouldStartLocalCloudStack/, "desktop shell should gate local cloud startup to development/local control plane mode");
  assert.match(mainSource, /CLOUD_CONTROL_PLANE_URL:\s*cloudUrl/, "desktop shell should pass the validated cloud control plane URL into the Local Runtime");
  assert.match(mainSource, /if \(await runtimeHealthy\(runtimePort\)\) return "reused"/, "desktop shell should reuse an already-running Local Runtime instead of spawning a duplicate server");
  assert.match(mainSource, /mode === "local-cloud" \? 120000 : 25000/, "desktop shell should wait longer when booting Docker/Postgres-backed local cloud stack");
  assert.match(mainSource, /requestSingleInstanceLock/, "desktop shell should enforce a single app instance");
  assert.match(mainSource, /ensureDesktopDeviceId/, "desktop shell should persist a stable device id");
  assert.match(mainSource, /APP_DEVICE_ID:\s*desktopDeviceId/, "desktop shell should pass device id into Local Runtime");
  assert.match(mainSource, /function desktopRuntimePaths\(\)/, "desktop shell should resolve writable runtime paths outside the installed app bundle");
  assert.match(mainSource, /LAMBOO_DATA_DIR:\s*process\.env\.LAMBOO_DATA_DIR \|\| runtimePaths\.dataDir/, "desktop shell should store mutable runtime data under userData");
  assert.match(mainSource, /LAMBOO_RUNTIME_STATE_DIR:\s*process\.env\.LAMBOO_RUNTIME_STATE_DIR \|\| runtimePaths\.runtimeStateDir/, "desktop shell should store checkpoints under userData");
  assert.match(mainSource, /CODEX_OUTPUT_ROOT:\s*process\.env\.CODEX_OUTPUT_ROOT \|\| runtimePaths\.outputRoot/, "desktop shell should store deliverables under userData");
  assert.match(mainSource, /LAMBOO_TMP_DIR:\s*process\.env\.LAMBOO_TMP_DIR \|\| runtimePaths\.tmpDir/, "desktop shell should store temporary files under userData");
  assert.match(mainSource, /contextIsolation:\s*true/, "Electron window must enable context isolation");
  assert.match(mainSource, /nodeIntegration:\s*false/, "Electron window must disable nodeIntegration");
  assert.match(mainSource, /sandbox:\s*true/, "Electron window should use renderer sandbox");
  assert.match(mainSource, /\/api\/state/, "desktop shell should wait for Local Runtime health");
  assert.match(preloadSource, /contextBridge\.exposeInMainWorld/, "preload should expose a narrow bridge");
  assert.match(preloadSource, /product:\s*"lamboo"/, "preload should expose lamboo product identity");
  assert.match(preloadSource, /isDesktop:\s*true/, "preload should expose desktop runtime mode");
  assert.doesNotMatch(preloadSource, /require\(["']fs["']\)/, "preload must not expose filesystem access");

  console.log("Desktop shell regression passed: Electron shell files and security defaults are present.");
}

main();
