const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");

let electron;
try {
  electron = require("electron");
} catch (error) {
  console.error("Electron is not installed. Run `npm install --save-dev electron` before `npm run desktop:dev`.");
  process.exit(1);
}

const { app, BrowserWindow, shell } = electron;

const PROJECT_ROOT = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, "..", "..");
const SERVER_ENTRY = path.join(PROJECT_ROOT, "server.js");
const LOCAL_CLOUD_STACK_ENTRY = path.join(PROJECT_ROOT, "scripts", "local-cloud-postgres-dev.cjs");
const PRELOAD_ENTRY = path.join(__dirname, "preload.cjs");
const APP_ICON = path.join(PROJECT_ROOT, "public", "assets", "brand", "lamboo-app-icon-256.png");
const DEFAULT_PORT = Number(process.env.PORT || 4179);
const DEFAULT_CONTROL_PLANE_PORT = Number(process.env.CLOUD_CONTROL_PLANE_PORT || 4180);

let serverProcess = null;
let mainWindow = null;
let runtimePort = DEFAULT_PORT;
let runtimeRestartCount = 0;
let runtimeRestartTimer = null;
let isQuitting = false;
let desktopConfigCache = null;
let hasLoadedRuntimePage = false;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRuntime(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${url}/api/state`, { cache: "no-store" });
      if (response.ok) return true;
    } catch {
      await wait(350);
    }
  }
  return false;
}

async function runtimeHealthy(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/state`, { cache: "no-store" });
    return response.ok;
  } catch {
    return false;
  }
}

function canListen(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.once("listening", () => {
      probe.close(() => resolve(true));
    });
    probe.listen(port, "127.0.0.1");
  });
}

async function findAvailableRuntimePort(preferredPort) {
  if (await runtimeHealthy(preferredPort)) return preferredPort;
  if (await canListen(preferredPort)) return preferredPort;
  for (let candidate = preferredPort + 1; candidate <= preferredPort + 30; candidate += 1) {
    if (await canListen(candidate)) return candidate;
  }
  throw new Error("No available local runtime port found between 4179 and 4209.");
}

function ensureDesktopDeviceId() {
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  const devicePath = path.join(userDataDir, "device-id.txt");
  if (fs.existsSync(devicePath)) {
    const existing = fs.readFileSync(devicePath, "utf8").trim();
    if (existing) return existing;
  }
  const deviceId = `desktop_${Buffer.from(`${Date.now()}|${Math.random()}|${osSafeHostname()}`).toString("base64url").slice(0, 24)}`;
  fs.writeFileSync(devicePath, deviceId, "utf8");
  return deviceId;
}

function osSafeHostname() {
  try {
    return require("os").hostname() || "lamboo-desktop";
  } catch {
    return "lamboo-desktop";
  }
}

function runtimeUrl() {
  return `http://127.0.0.1:${runtimePort}`;
}

function uniqueExistingCandidates(candidates) {
  return [...new Set(candidates.filter(Boolean))];
}

function desktopConfigPaths() {
  const candidates = [];
  if (process.env.LAMBOO_DESKTOP_CONFIG) candidates.push(path.resolve(process.env.LAMBOO_DESKTOP_CONFIG));
  try {
    candidates.push(path.join(app.getPath("userData"), "desktop-config.json"));
  } catch {}
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, "desktop-config.json"));
  candidates.push(path.join(PROJECT_ROOT, "desktop-config.json"));
  candidates.push(path.join(PROJECT_ROOT, "desktop", "desktop-config.json"));
  return uniqueExistingCandidates(candidates);
}

function loadDesktopConfig() {
  if (desktopConfigCache) return desktopConfigCache;
  for (const filePath of desktopConfigPaths()) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
      desktopConfigCache = { source: filePath, config };
      return desktopConfigCache;
    } catch (error) {
      throw new Error(`Invalid lamboo desktop config JSON at ${filePath}: ${error.message}`);
    }
  }
  desktopConfigCache = { source: null, config: {} };
  return desktopConfigCache;
}

function configuredControlPlaneUrl() {
  const envUrl = process.env.CLOUD_CONTROL_PLANE_URL || process.env.LAMBOO_CLOUD_CONTROL_PLANE_URL;
  if (envUrl) return { value: envUrl, source: "environment" };
  const loaded = loadDesktopConfig();
  const configUrl = loaded.config.cloudControlPlaneUrl || loaded.config.controlPlaneUrl || loaded.config.CLOUD_CONTROL_PLANE_URL;
  if (configUrl) return { value: configUrl, source: loaded.source };
  return { value: "", source: "" };
}

function normalizeUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function isLocalControlPlaneUrl(value) {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(String(value || ""));
}

function controlPlaneUrl() {
  const configured = configuredControlPlaneUrl();
  if (configured.value) return normalizeUrl(configured.value);
  if (app.isPackaged) {
    throw new Error("Packaged lamboo desktop requires CLOUD_CONTROL_PLANE_URL or desktop-config.json with cloudControlPlaneUrl.");
  }
  return `http://127.0.0.1:${DEFAULT_CONTROL_PLANE_PORT}`;
}

function assertDesktopControlPlaneConfig() {
  const url = controlPlaneUrl();
  if (app.isPackaged && process.env.LAMBOO_DESKTOP_ALLOW_INSECURE_CONTROL_PLANE !== "1") {
    if (isLocalControlPlaneUrl(url)) {
      throw new Error("Packaged lamboo desktop cannot point to localhost Control Plane. Configure a real HTTPS cloudControlPlaneUrl.");
    }
    if (!url.startsWith("https://")) {
      throw new Error("Packaged lamboo desktop requires an HTTPS cloudControlPlaneUrl.");
    }
  }
  return url;
}

function modelGatewayEnforcement() {
  const loaded = loadDesktopConfig();
  return process.env.MODEL_GATEWAY_ENFORCEMENT || loaded.config.modelGatewayEnforcement || "strict";
}

function desktopRuntimePaths() {
  const userDataDir = app.getPath("userData");
  return {
    cwd: app.isPackaged ? userDataDir : PROJECT_ROOT,
    dataDir: path.join(userDataDir, "runtime-data"),
    runtimeStateDir: path.join(userDataDir, "runtime-state"),
    outputRoot: path.join(userDataDir, "agent-output"),
    tmpDir: path.join(userDataDir, "tmp"),
  };
}

function shouldStartLocalCloudStack() {
  if (process.env.LAMBOO_DESKTOP_LOCAL_CLOUD === "0") return false;
  if (app.isPackaged) return false;
  if (!fs.existsSync(LOCAL_CLOUD_STACK_ENTRY)) return false;
  const configuredCloud = configuredControlPlaneUrl().value || "";
  if (configuredCloud && !isLocalControlPlaneUrl(configuredCloud)) return false;
  return true;
}

function clearRuntimeRestartTimer() {
  if (runtimeRestartTimer) clearTimeout(runtimeRestartTimer);
  runtimeRestartTimer = null;
}

function spawnManagedRuntime(label, entry, extraEnv = {}) {
  if (!fs.existsSync(entry)) throw new Error(`${label} entry missing: ${entry}`);
  if (serverProcess) return;
  const desktopDeviceId = process.env.APP_DEVICE_ID || ensureDesktopDeviceId();
  const cloudUrl = assertDesktopControlPlaneConfig();
  const runtimePaths = desktopRuntimePaths();
  for (const directory of [runtimePaths.cwd, runtimePaths.dataDir, runtimePaths.runtimeStateDir, runtimePaths.outputRoot, runtimePaths.tmpDir]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  serverProcess = spawn(process.execPath, [entry], {
    cwd: runtimePaths.cwd,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      DESKTOP_RUNTIME: "1",
      APP_DEVICE_ID: desktopDeviceId,
      APP_DEVICE_NAME: process.env.APP_DEVICE_NAME || "lamboo Desktop",
      LAMBOO_DESKTOP_USER_DATA: app.getPath("userData"),
      LAMBOO_DATA_DIR: process.env.LAMBOO_DATA_DIR || runtimePaths.dataDir,
      LAMBOO_RUNTIME_STATE_DIR: process.env.LAMBOO_RUNTIME_STATE_DIR || runtimePaths.runtimeStateDir,
      CODEX_OUTPUT_ROOT: process.env.CODEX_OUTPUT_ROOT || runtimePaths.outputRoot,
      LAMBOO_TMP_DIR: process.env.LAMBOO_TMP_DIR || runtimePaths.tmpDir,
      PORT: String(runtimePort),
      CLOUD_CONTROL_PLANE_PORT: String(DEFAULT_CONTROL_PLANE_PORT),
      CLOUD_CONTROL_PLANE_URL: cloudUrl,
      MODEL_GATEWAY_ENFORCEMENT: modelGatewayEnforcement(),
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  serverProcess.stdout.on("data", (chunk) => console.log(`[${label}] ${chunk}`.trim()));
  serverProcess.stderr.on("data", (chunk) => console.error(`[${label}] ${chunk}`.trim()));
  serverProcess.on("exit", (code) => {
    if (code && code !== 0) console.error(`${label} exited with code ${code}`);
    serverProcess = null;
    if (!isQuitting) scheduleRuntimeRestart();
  });
}

async function startLocalRuntimeIfNeeded() {
  assertDesktopControlPlaneConfig();
  if (await runtimeHealthy(runtimePort)) return "reused";
  if (shouldStartLocalCloudStack()) {
    spawnManagedRuntime("local-cloud", LOCAL_CLOUD_STACK_ENTRY);
    return "local-cloud";
  }
  spawnManagedRuntime("runtime", SERVER_ENTRY);
  return "runtime";
}

function scheduleRuntimeRestart() {
  if (runtimeRestartTimer || !mainWindow || mainWindow.isDestroyed()) return;
  const delayMs = Math.min(1000 * (runtimeRestartCount + 1), 8000);
  runtimeRestartCount += 1;
  runtimeRestartTimer = setTimeout(async () => {
    runtimeRestartTimer = null;
    try {
      runtimePort = await findAvailableRuntimePort(runtimePort);
      const mode = await startLocalRuntimeIfNeeded();
      const ok = await waitForRuntime(runtimeUrl(), mode === "local-cloud" ? 120000 : 25000);
      if (ok && mainWindow && !mainWindow.isDestroyed()) {
        runtimeRestartCount = 0;
        const currentUrl = mainWindow.webContents.getURL() || "";
        if (!hasLoadedRuntimePage || !currentUrl.startsWith(runtimeUrl())) {
          await mainWindow.loadURL(runtimeUrl());
          hasLoadedRuntimePage = true;
        }
      }
    } catch (error) {
      console.error(error);
      if (!hasLoadedRuntimePage) loadRuntimeErrorPage(error);
    }
  }, delayMs);
}

function loadRuntimeErrorPage(error) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const message = String(error?.message || error || "Local Runtime failed to start.");
  const escaped = message.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[char]));
  mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>lamboo Runtime</title>
        <style>
          body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: Inter, "Segoe UI", sans-serif; background: #f8fafc; color: #0f172a; }
          main { width: min(560px, calc(100vw - 48px)); border: 1px solid #dbe4f0; border-radius: 18px; background: white; box-shadow: 0 24px 80px rgba(15, 23, 42, .12); padding: 28px; }
          h1 { margin: 0 0 10px; font-size: 24px; }
          p { color: #64748b; line-height: 1.6; }
          code { display: block; padding: 14px; border-radius: 12px; background: #f1f5f9; color: #334155; white-space: pre-wrap; }
        </style>
      </head>
      <body>
        <main>
          <h1>本地 Runtime 启动失败</h1>
          <p>lamboo 桌面端没有成功启动本地服务。请重启应用；如果仍然失败，把下面错误发给支持人员。</p>
          <code>${escaped}</code>
        </main>
      </body>
    </html>
  `)}`);
  hasLoadedRuntimePage = false;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    show: false,
    title: "lamboo",
    icon: APP_ICON,
    backgroundColor: "#f8fafc",
    webPreferences: {
      preload: PRELOAD_ENTRY,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.session.setPermissionRequestHandler((_, __, callback) => callback(false));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(runtimeUrl())) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("render-process-gone", () => {
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
  });

  try {
    runtimePort = await findAvailableRuntimePort(DEFAULT_PORT);
    const bootMode = await startLocalRuntimeIfNeeded();
    const runtimeStarted = await waitForRuntime(runtimeUrl(), bootMode === "local-cloud" ? 120000 : 25000);
    if (!runtimeStarted) {
      throw new Error(`Local Runtime did not respond on ${runtimeUrl()} within ${bootMode === "local-cloud" ? "120s" : "25s"}.`);
    }
    await mainWindow.loadURL(runtimeUrl());
    hasLoadedRuntimePage = true;
  } catch (error) {
    console.error(error);
    loadRuntimeErrorPage(error);
  }
}

if (gotSingleInstanceLock) {
  app.whenReady().then(createWindow).catch((error) => {
    console.error(error);
    app.quit();
  });
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on("window-all-closed", () => {
  isQuitting = true;
  clearRuntimeRestartTimer();
  if (serverProcess) serverProcess.kill();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  isQuitting = true;
  clearRuntimeRestartTimer();
  if (serverProcess) serverProcess.kill();
});
