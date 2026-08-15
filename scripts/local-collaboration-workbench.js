#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { projectRoot } = require("./agentteams-runtime-env");

const runtimeDir = path.join(projectRoot, "data", "runtime");
const isolatedStateDir = path.join(runtimeDir, "local-collaboration");
const isolatedStateFile = path.join(isolatedStateDir, "workflow-data.json");
const sourceStateFile = path.join(projectRoot, "data", "workflow-data.json");
const runtimeEnvFile = path.join(runtimeDir, "agentteams.env");
const presentationTokenFile = path.join(runtimeDir, "local-presentation.token");
const statusFile = path.join(runtimeDir, "local-collaboration-status.json");
const observerScript = path.join(projectRoot, "scripts", "local-agentteams-observer.js");
const observerPidFile = path.join(runtimeDir, "local-collaboration-observer.pid");
const observerStdoutFile = path.join(runtimeDir, "local-collaboration-observer.stdout.log");
const observerStderrFile = path.join(runtimeDir, "local-collaboration-observer.stderr.log");
const accountId = String(process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams").trim();
const workbenchBaseUrl = "http://127.0.0.1:4179";
const elementUrl = "http://127.0.0.1:18088/";
const matrixVersionsUrl = "http://127.0.0.1:18080/_matrix/client/versions";
const controllerBaseUrl = "http://127.0.0.1:18090";
const controllerStatusUrl = "http://127.0.0.1:18090/api/v1/status";
const aiGatewayPort = 8080;
const fileStoragePort = 9000;
const fileStorageReadyUrl = "http://127.0.0.1:9000/minio/health/ready";
const leakedSchedulerThreshold = 8;
const coreContainers = [
  "hiclaw-controller",
  "hiclaw-manager",
  "lamboo-hiclaw-controller-proxy",
];
let currentStage = "initializing";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function relative(filePath) {
  return path.relative(projectRoot, filePath).replace(/\\/g, "/");
}

function ensurePrivateDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
}

function writeJsonAtomic(filePath, value, mode = 0o600) {
  ensurePrivateDirectory(path.dirname(filePath));
  const part = `${filePath}.${process.pid}.${Date.now()}.part`;
  fs.writeFileSync(part, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode });
  fs.chmodSync(part, mode);
  fs.renameSync(part, filePath);
}

function writeStatus(status, details = {}) {
  writeJsonAtomic(statusFile, {
    status,
    stage: currentStage,
    updatedAt: new Date().toISOString(),
    sourceCommit: sourceCommit(),
    runtimeRef: "v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12",
    accountId,
    workbenchUrl: workbenchBaseUrl,
    collaborationUrl: elementUrl,
    isolatedStateFile: relative(isolatedStateFile),
    secretMaterialIncluded: false,
    ...details,
  });
}

function commandError(command, args, result, label) {
  const error = new Error(
    String(result.stderr || result.stdout || `${command} exited with ${result.status}`)
      .trim()
      .slice(0, 1200),
  );
  error.code = "LOCAL_COLLABORATION_COMMAND_FAILED";
  error.command = [command, ...args].join(" ");
  error.stage = currentStage;
  error.label = label || command;
  error.exitCode = result.status;
  return error;
}

function run(command, args = [], options = {}) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    env: { ...process.env, ...(options.env || {}) },
    encoding: "utf8",
    stdio: options.inherit ? "inherit" : "pipe",
    maxBuffer: 32 * 1024 * 1024,
  });
  if ((result.status !== 0 || result.error) && options.required !== false) {
    if (result.error) {
      const error = result.error;
      error.code = error.code || "LOCAL_COLLABORATION_COMMAND_FAILED";
      error.command = [command, ...args].join(" ");
      error.stage = currentStage;
      throw error;
    }
    throw commandError(command, args, result, options.label);
  }
  return result;
}

function sourceCommit() {
  const result = run("git", ["rev-parse", "HEAD"], { required: false });
  return result.status === 0 ? String(result.stdout || "").trim() : "unavailable";
}

function observerProcess() {
  if (!fs.existsSync(observerPidFile)) return { running: false, pid: 0, owned: false };
  const pid = Number.parseInt(fs.readFileSync(observerPidFile, "utf8").trim(), 10);
  if (!Number.isInteger(pid) || pid <= 0) return { running: false, pid: 0, owned: false };
  const processInfo = run("ps", ["-p", String(pid), "-o", "command="], { required: false });
  const command = String(processInfo.stdout || "").trim();
  return {
    running: processInfo.status === 0 && command.includes("local-agentteams-observer.js"),
    pid,
    owned: command.includes("local-agentteams-observer.js"),
  };
}

function stopObserver() {
  const observer = observerProcess();
  if (observer.running && observer.owned) {
    try {
      process.kill(observer.pid, "SIGTERM");
    } catch {
      // A process can exit between the ownership check and SIGTERM.
    }
  }
  if (fs.existsSync(observerPidFile)) fs.unlinkSync(observerPidFile);
  return observer;
}

async function startObserver() {
  stopObserver();
  ensurePrivateDirectory(runtimeDir);
  for (const filePath of [observerStdoutFile, observerStderrFile]) {
    if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, "", { mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
  }
  const stdout = fs.openSync(observerStdoutFile, "a");
  const stderr = fs.openSync(observerStderrFile, "a");
  const child = spawn(process.execPath, [observerScript, "--watch", "--watch-interval", "2000"], {
    cwd: projectRoot,
    env: { ...process.env, LAMBOO_RUNTIME_STATE_DIR: isolatedStateDir },
    detached: true,
    stdio: ["ignore", stdout, stderr],
  });
  child.unref();
  fs.closeSync(stdout);
  fs.closeSync(stderr);
  writePrivateText(observerPidFile, `${child.pid}\n`);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await delay(100);
    const observer = observerProcess();
    if (observer.running) return observer;
  }
  throw Object.assign(new Error("Local AgentTeams Element observer did not start."), {
    code: "LOCAL_AGENTTEAMS_OBSERVER_START_FAILED",
  });
}

function writePrivateText(filePath, value) {
  ensurePrivateDirectory(path.dirname(filePath));
  fs.writeFileSync(filePath, value, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const values = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    values[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return values;
}

function filteredAdminControl(root = {}) {
  const admin = root.adminControl && typeof root.adminControl === "object" ? root.adminControl : {};
  const belongsToAccount = (item = {}) => String(
    item.accountId
      || item.data?.accountControl?.account?.accountId
      || item.account?.accountId
      || "",
  ).trim() === accountId;
  return {
    ...admin,
    users: Array.isArray(admin.users) ? admin.users.filter(belongsToAccount) : [],
    subscriptions: Array.isArray(admin.subscriptions) ? admin.subscriptions.filter(belongsToAccount) : [],
    auditLogs: Array.isArray(admin.auditLogs) ? admin.auditLogs.filter(belongsToAccount) : [],
  };
}

function currentUtcBillingCycle(now = new Date()) {
  const cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const cycleEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 1);
  return {
    cycleStart: cycleStart.toISOString(),
    cycleEnd: cycleEnd.toISOString(),
  };
}

function renewLocalPresentationSubscription(root = {}, now = new Date()) {
  const cycle = currentUtcBillingCycle(now);
  let renewed = false;
  const renewAccountControl = (accountControl = {}) => {
    if (String(accountControl.account?.accountId || "").trim() !== accountId) return;
    const expiresAt = Date.parse(String(accountControl.subscription?.cycleEnd || ""));
    if (Number.isFinite(expiresAt) && expiresAt >= now.getTime()) return;
    accountControl.subscription = {
      ...(accountControl.subscription || {}),
      status: "active",
      cycleStart: cycle.cycleStart,
      cycleEnd: cycle.cycleEnd,
    };
    accountControl.usage = {
      ...(accountControl.usage || {}),
      monthlyTokensUsed: 0,
    };
    renewed = true;
  };

  renewAccountControl(root.accountControl);
  renewAccountControl(root.accountWorkspaces?.[accountId]?.accountControl);

  for (const user of root.adminControl?.users || []) {
    if (String(user.accountId || "").trim() !== accountId) continue;
    user.subscriptionStatus = "active";
    user.usedTokens = 0;
    renewAccountControl(user.data?.accountControl);
  }
  for (const subscription of root.adminControl?.subscriptions || []) {
    if (String(subscription.accountId || "").trim() !== accountId) continue;
    const expiresAt = Date.parse(String(subscription.cycleEnd || ""));
    if (!Number.isFinite(expiresAt) || expiresAt < now.getTime()) {
      subscription.status = "active";
      subscription.cycleStart = cycle.cycleStart;
      subscription.cycleEnd = cycle.cycleEnd;
      renewed = true;
    }
    renewAccountControl(subscription.data?.accountControl);
  }

  return { renewed, ...cycle };
}

function prepareIsolatedState(options = {}) {
  ensurePrivateDirectory(isolatedStateDir);
  if (fs.existsSync(isolatedStateFile) && !options.refresh) {
    fs.chmodSync(isolatedStateFile, 0o600);
    const isolated = JSON.parse(fs.readFileSync(isolatedStateFile, "utf8").replace(/^\uFEFF/, "") || "{}");
    const subscriptionRenewal = renewLocalPresentationSubscription(isolated);
    if (subscriptionRenewal.renewed) writeJsonAtomic(isolatedStateFile, isolated);
    return { created: false, importedHistory: false, subscriptionRenewal };
  }
  let source = {};
  if (fs.existsSync(sourceStateFile)) {
    source = JSON.parse(fs.readFileSync(sourceStateFile, "utf8").replace(/^\uFEFF/, "") || "{}");
  }
  const workspace = source.accountWorkspaces?.[accountId];
  const isolated = {
    tenant: { name: "lamboo 本地协作工作台", industry: "", scenario: "" },
    profile: {},
    accountWorkspaces: workspace ? { [accountId]: workspace } : {},
    adminControl: filteredAdminControl(source),
    billing: { orders: [] },
    costControl: {},
    modelGateway: { calls: [] },
    missions: [],
    knowledgeDocuments: [],
    customerService: {
      emptyWorkspace: true,
      stores: [],
      conversations: [],
      messages: [],
      channels: [],
      storeCredentials: [],
      customers: [],
      knowledgeArticles: [],
      knowledgeChunks: [],
      knowledgeCategories: [],
      orders: [],
      logistics: [],
      tickets: [],
    },
  };
  const subscriptionRenewal = renewLocalPresentationSubscription(isolated);
  writeJsonAtomic(isolatedStateFile, isolated);
  return { created: true, importedHistory: Boolean(workspace), subscriptionRenewal };
}

function dockerReady() {
  return run("docker", ["info", "--format", "{{.ServerVersion}}"], { required: false }).status === 0;
}

async function ensureDockerReady() {
  if (dockerReady()) return;
  if (process.platform !== "darwin") {
    throw Object.assign(new Error("Docker is not running."), { code: "DOCKER_NOT_RUNNING" });
  }
  run("open", ["-a", "Docker"], { required: false });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await delay(1000);
    if (dockerReady()) return;
  }
  throw Object.assign(new Error("Docker Desktop did not become ready within 60 seconds."), {
    code: "DOCKER_START_TIMEOUT",
  });
}

function containerExists(name) {
  return run("docker", ["inspect", name], { required: false }).status === 0;
}

function containerRunning(name) {
  const result = run("docker", ["inspect", "--format", "{{.State.Running}}", name], { required: false });
  return result.status === 0 && String(result.stdout || "").trim() === "true";
}

function ensureCoreContainers() {
  for (const name of coreContainers) {
    if (!containerExists(name)) {
      throw Object.assign(new Error(`Required local collaboration container is missing: ${name}`), {
        code: "LOCAL_COLLABORATION_CONTAINER_MISSING",
      });
    }
    if (!containerRunning(name)) run("docker", ["start", name], { inherit: true });
  }
}

function containerProcessCount(containerName, processName) {
  const result = run("docker", ["exec", containerName, "pgrep", "-c", processName], {
    required: false,
  });
  const count = Number.parseInt(String(result.stdout || "").trim(), 10);
  return Number.isFinite(count) ? count : 0;
}

function restartControllerIfSchedulersLeaked() {
  const schedulerCount = containerProcessCount("hiclaw-controller", "supercronic");
  if (schedulerCount <= leakedSchedulerThreshold) {
    return { restarted: false, schedulerCountBefore: schedulerCount };
  }
  run("docker", ["restart", "--timeout", "30", "hiclaw-controller"], {
    inherit: true,
    label: "HiClaw controller process cleanup failed",
  });
  return {
    restarted: true,
    schedulerCountBefore: schedulerCount,
    reason: "stale_scheduler_processes",
    preservedVolumes: true,
    preservedMissionState: true,
  };
}

function isolatedWorkspace() {
  if (!fs.existsSync(isolatedStateFile)) return {};
  try {
    const root = JSON.parse(fs.readFileSync(isolatedStateFile, "utf8").replace(/^\uFEFF/, "") || "{}");
    return root.accountWorkspaces?.[accountId] || {};
  } catch {
    return {};
  }
}

function missionWorkerContainerNames(mission = {}) {
  const spec = mission.agentTeamsExecution?.bundle?.projection?.hiclaw?.resource?.spec || {};
  return [
    spec.leader?.name,
    ...(Array.isArray(spec.workers) ? spec.workers.map((worker) => worker?.name) : []),
  ]
    .map((name) => String(name || "").trim())
    .filter(Boolean)
    .map((name) => `hiclaw-worker-${name}`);
}

function completedMissionWorkerContainerNames() {
  const workspace = isolatedWorkspace();
  const missions = Array.isArray(workspace.missions) ? workspace.missions : [];
  return [...new Set(
    missions
      .filter((mission) => {
        const missionStatus = String(mission.status || "").trim().toLowerCase();
        const executionStatus = String(mission.agentTeamsExecution?.status || "").trim().toLowerCase();
        return missionStatus === "completed" || executionStatus === "completed";
      })
      .flatMap(missionWorkerContainerNames),
  )];
}

function completedMissionTeamNames() {
  const workspace = isolatedWorkspace();
  const missions = Array.isArray(workspace.missions) ? workspace.missions : [];
  return [...new Set(
    missions
      .filter((mission) => {
        const missionStatus = String(mission.status || "").trim().toLowerCase();
        const executionStatus = String(mission.agentTeamsExecution?.status || "").trim().toLowerCase();
        return missionStatus === "completed" || executionStatus === "completed";
      })
      .map((mission) => String(
        mission.agentTeamsExecution?.bundle?.projection?.hiclaw?.resource?.metadata?.name
          || mission.agentTeamsExecution?.dispatch?.team?.name
          || "",
      ).trim())
      .filter(Boolean),
  )];
}

function controllerToken() {
  const env = parseEnvFile(runtimeEnvFile);
  if (env.HICLAW_AUTH_TOKEN) return env.HICLAW_AUTH_TOKEN;
  const result = run("docker", ["exec", "hiclaw-manager", "printenv", "HICLAW_AUTH_TOKEN"], {
    required: false,
  });
  return result.status === 0 ? String(result.stdout || "").trim() : "";
}

async function retireCompletedMissionTeams() {
  const teamNames = completedMissionTeamNames();
  if (!teamNames.length) return [];
  const token = controllerToken();
  if (!token) {
    throw Object.assign(new Error("Controller token is unavailable for completed Team retirement."), {
      code: "LOCAL_COLLABORATION_CONTROLLER_TOKEN_UNAVAILABLE",
    });
  }
  const retired = [];
  for (const teamName of teamNames) {
    let response;
    try {
      response = await fetch(
        `${controllerBaseUrl}/api/v1/teams/${encodeURIComponent(teamName)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch (cause) {
      throw Object.assign(
        new Error(`Could not reach the AgentTeams Controller while retiring completed Team ${teamName}: ${cause.message || cause}`),
        {
          code: "LOCAL_COLLABORATION_COMPLETED_TEAM_RETIRE_UNREACHABLE",
          stage: currentStage,
          cause,
        },
      );
    }
    if (![200, 202, 204, 404].includes(response.status)) {
      throw Object.assign(new Error(`Could not retire completed AgentTeams Team ${teamName}: HTTP ${response.status}`), {
        code: "LOCAL_COLLABORATION_COMPLETED_TEAM_RETIRE_FAILED",
      });
    }
    if (response.status !== 404) retired.push(teamName);
  }
  return retired;
}

function stopCompletedMissionWorkers() {
  const stopped = [];
  for (const name of completedMissionWorkerContainerNames()) {
    if (!containerRunning(name)) continue;
    const result = run("docker", ["stop", "--timeout", "20", name], { required: false });
    if (result.status === 0) stopped.push(name);
  }
  return stopped;
}

function containerTcpProbe(containerName, host, port) {
  const probe = [
    "import socket,sys",
    `sock=socket.socket(); sock.settimeout(2); code=sock.connect_ex((${JSON.stringify(host)},${Number(port)})); sock.close(); sys.exit(0 if code == 0 else 1)`,
  ].join("; ");
  return run("docker", ["exec", containerName, "python3", "-c", probe], { required: false }).status === 0;
}

function containerHttpProbe(containerName, url) {
  const probe = [
    "import sys,urllib.request",
    `response=urllib.request.urlopen(${JSON.stringify(url)},timeout=3)`,
    "sys.exit(0 if 200 <= response.status < 300 else 1)",
  ].join("; ");
  return run("docker", ["exec", containerName, "python3", "-c", probe], { required: false }).status === 0;
}

async function waitForStableContainerTcp(containerName, host, port, options = {}) {
  const attempts = Math.max(1, Number(options.attempts || 60));
  const stablePasses = Math.max(1, Number(options.stablePasses || 3));
  const intervalMs = Math.max(100, Number(options.intervalMs || 1000));
  let consecutive = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (containerTcpProbe(containerName, host, port)) {
      consecutive += 1;
      if (consecutive >= stablePasses) return true;
    } else {
      consecutive = 0;
    }
    await delay(intervalMs);
  }
  throw Object.assign(
    new Error(`Container service did not become stable: ${containerName} ${host}:${port}`),
    { code: "LOCAL_COLLABORATION_CONTAINER_SERVICE_UNSTABLE" },
  );
}

async function waitForStableContainerHttp(containerName, url, options = {}) {
  const attempts = Math.max(1, Number(options.attempts || 120));
  const stablePasses = Math.max(1, Number(options.stablePasses || 3));
  const intervalMs = Math.max(100, Number(options.intervalMs || 1000));
  let consecutive = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (containerHttpProbe(containerName, url)) {
      consecutive += 1;
      if (consecutive >= stablePasses) return true;
    } else {
      consecutive = 0;
    }
    await delay(intervalMs);
  }
  throw Object.assign(
    new Error(`Container HTTP service did not become stable: ${containerName} ${url}`),
    { code: "LOCAL_COLLABORATION_CONTAINER_HTTP_SERVICE_UNSTABLE" },
  );
}

function runningHiClawContainers() {
  const result = run("docker", ["ps", "--format", "{{.Names}}"], { required: false });
  if (result.status !== 0) return [];
  return String(result.stdout || "")
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter((name) => name.startsWith("hiclaw-worker-") || coreContainers.includes(name));
}

async function httpProbe(url, options = {}) {
  try {
    const response = await fetch(url, {
      method: options.method || "GET",
      headers: options.headers || {},
      signal: AbortSignal.timeout(options.timeoutMs || 3000),
    });
    return {
      ok: options.acceptStatus
        ? options.acceptStatus.includes(response.status)
        : response.ok,
      status: response.status,
    };
  } catch (error) {
    return { ok: false, status: 0, error: error.code || error.name || "FETCH_FAILED" };
  }
}

async function waitForProbe(url, options = {}) {
  const attempts = Math.max(1, Number(options.attempts || 30));
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const probe = await httpProbe(url, options);
    if (probe.ok) return probe;
    await delay(Number(options.intervalMs || 500));
  }
  throw Object.assign(new Error(`Health check failed: ${url}`), {
    code: "LOCAL_COLLABORATION_HEALTH_FAILED",
  });
}

async function checkRuntime() {
  const env = parseEnvFile(runtimeEnvFile);
  const checks = {
    docker: dockerReady(),
    containers: Object.fromEntries(coreContainers.map((name) => [name, containerRunning(name)])),
    workbench: await httpProbe(`${workbenchBaseUrl}/api/health/ready`),
    element: await httpProbe(elementUrl),
    matrix: await httpProbe(matrixVersionsUrl),
    controller: await httpProbe(controllerStatusUrl, {
      headers: env.HICLAW_AUTH_TOKEN ? { Authorization: `Bearer ${env.HICLAW_AUTH_TOKEN}` } : {},
    }),
    aiGateway: {
      ok: checksContainerService("hiclaw-controller", "127.0.0.1", aiGatewayPort),
      container: "hiclaw-controller",
      port: aiGatewayPort,
    },
    fileStorage: {
      ok: checksContainerHttpService("hiclaw-controller", fileStorageReadyUrl),
      container: "hiclaw-controller",
      port: fileStoragePort,
      healthUrl: fileStorageReadyUrl,
    },
    isolatedState: fs.existsSync(isolatedStateFile),
    runtimeEnv: fs.existsSync(runtimeEnvFile),
    observer: observerProcess(),
  };
  const ready = checks.docker
    && Object.values(checks.containers).every(Boolean)
    && checks.workbench.ok
    && checks.element.ok
    && checks.matrix.ok
    && checks.controller.ok
    && checks.aiGateway.ok
    && checks.fileStorage.ok
    && checks.isolatedState
    && checks.runtimeEnv;
  checks.observer.ok = checks.observer.running;
  const fullyReady = ready && checks.observer.ok;
  return { ready: fullyReady, checks };
}

function checksContainerService(containerName, host, port) {
  return dockerReady()
    && containerRunning(containerName)
    && containerTcpProbe(containerName, host, port);
}

function checksContainerHttpService(containerName, url) {
  return dockerReady()
    && containerRunning(containerName)
    && containerHttpProbe(containerName, url);
}

function openUrl(url) {
  if (process.platform !== "darwin") return;
  const child = spawn("open", [url], {
    cwd: projectRoot,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

function stopLamboo() {
  return run(process.execPath, ["scripts/start-lamboo-agentteams-live-mac.js", "--stop"], {
    required: false,
  });
}

async function start(options = {}) {
  currentStage = "isolated_state";
  writeStatus("starting");
  const statePreparation = prepareIsolatedState({ refresh: options.refreshData });

  currentStage = "docker";
  writeStatus("starting", { statePreparation });
  await ensureDockerReady();
  ensureCoreContainers();
  const controllerAuthToken = controllerToken();
  if (!controllerAuthToken) {
    throw Object.assign(new Error("Controller token is unavailable before local collaboration preflight."), {
      code: "LOCAL_COLLABORATION_CONTROLLER_TOKEN_UNAVAILABLE",
    });
  }
  await waitForProbe(controllerStatusUrl, {
    attempts: 120,
    intervalMs: 1000,
    headers: { Authorization: `Bearer ${controllerAuthToken}` },
  });
  const retiredCompletedTeams = await retireCompletedMissionTeams();
  const stoppedCompletedWorkers = stopCompletedMissionWorkers();
  const controllerProcessCleanup = restartControllerIfSchedulersLeaked();
  writeStatus("starting", {
    statePreparation,
    retiredCompletedTeams,
    stoppedCompletedWorkers,
    controllerProcessCleanup,
  });
  await waitForProbe(elementUrl, { attempts: 120, intervalMs: 1000 });
  await waitForProbe(matrixVersionsUrl, { attempts: 120, intervalMs: 1000 });
  await waitForStableContainerHttp("hiclaw-controller", fileStorageReadyUrl, {
    attempts: 120,
    stablePasses: 3,
  });
  await waitForStableContainerTcp("hiclaw-controller", "127.0.0.1", aiGatewayPort, {
    attempts: 120,
    stablePasses: 4,
  });

  currentStage = "source_validation";
  writeStatus("starting", {
    statePreparation,
    retiredCompletedTeams,
    stoppedCompletedWorkers,
    controllerProcessCleanup,
  });
  if (!options.skipBuild) {
    run("npm", ["run", "build"], { inherit: true, label: "Latest local source validation failed" });
  }

  currentStage = "runtime_configuration";
  stopLamboo();
  run(process.execPath, [
    "scripts/configure-hiclaw-lamboo-mcp-mac.js",
    "--rotate-presentation-token",
  ], {
    inherit: true,
    env: {
      LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID: accountId,
    },
  });

  currentStage = "lamboo_start";
  run(process.execPath, ["scripts/start-lamboo-agentteams-live-mac.js"], {
    inherit: true,
  });
  await waitForProbe(`${workbenchBaseUrl}/api/health/ready`, { attempts: 40 });

  currentStage = "agentteams_preflight";
  run(process.execPath, ["scripts/agentteams-adapter-live-smoke.js"], {
    inherit: true,
  });
  const observer = await startObserver();
  const runtime = await checkRuntime();
  if (!runtime.ready) {
    throw Object.assign(new Error("Local collaboration runtime did not pass all health checks."), {
      code: "LOCAL_COLLABORATION_NOT_READY",
      details: runtime.checks,
    });
  }

  const presentationToken = fs.readFileSync(presentationTokenFile, "utf8").trim();
  if (!presentationToken) {
    throw Object.assign(new Error("Local presentation token is unavailable."), {
      code: "LOCAL_PRESENTATION_TOKEN_MISSING",
    });
  }
  const presentationUrl = `${workbenchBaseUrl}/local-presentation.html#${encodeURIComponent(presentationToken)}`;
  currentStage = "ready";
  writeStatus("ready", {
    statePreparation,
    retiredCompletedTeams,
    stoppedCompletedWorkers,
    controllerProcessCleanup,
    observer,
    checks: runtime.checks,
    startedContainers: runningHiClawContainers(),
  });
  if (!options.noOpen) {
    openUrl(presentationUrl);
    openUrl(elementUrl);
  }
  console.log(JSON.stringify({
    status: "ready",
    source: "latest_local_source",
    sourceCommit: sourceCommit(),
    runtimeRef: "v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12",
    workbenchUrl: workbenchBaseUrl,
    collaborationUrl: elementUrl,
    autoLogin: "loopback_only",
    accountIsolation: "dedicated_local_runtime_state",
    retiredCompletedTeams,
    stoppedCompletedWorkers,
    controllerProcessCleanup,
    observer,
    isolatedStateFile: relative(isolatedStateFile),
    statusFile: relative(statusFile),
    opened: !options.noOpen,
    secretMaterialIncluded: false,
  }, null, 2));
}

async function check() {
  currentStage = "health_check";
  const runtime = await checkRuntime();
  writeStatus(runtime.ready ? "ready" : "not_ready", { checks: runtime.checks });
  console.log(JSON.stringify({
    status: runtime.ready ? "ready" : "not_ready",
    ...runtime,
    sourceCommit: sourceCommit(),
    runtimeRef: "v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12",
    statusFile: relative(statusFile),
    secretMaterialIncluded: false,
  }, null, 2));
  if (!runtime.ready) process.exitCode = 1;
}

async function stop(options = {}) {
  currentStage = "stop";
  const observer = stopObserver();
  const lamboo = stopLamboo();
  const stoppedContainers = [];
  if (options.all && dockerReady()) {
    const names = runningHiClawContainers()
      .sort((left, right) => {
        const leftCore = coreContainers.includes(left) ? 1 : 0;
        const rightCore = coreContainers.includes(right) ? 1 : 0;
        return leftCore - rightCore;
      });
    for (const name of names) {
      run("docker", ["stop", name], { required: false });
      stoppedContainers.push(name);
    }
  }
  writeStatus("stopped", {
    stoppedLamboo: true,
    stoppedContainers,
    stoppedObserver: observer.running,
  });
  console.log(JSON.stringify({
    status: "stopped",
    lamboo: String(lamboo.stdout || "").trim() || "stopped",
    runtimeStopped: Boolean(options.all),
    stoppedContainers,
    stoppedObserver: observer.running,
    preservedVolumes: true,
    preservedLocalData: true,
    secretMaterialIncluded: false,
  }, null, 2));
}

async function main() {
  const action = String(process.argv[2] || "start").trim().toLowerCase();
  const options = {
    noOpen: process.argv.includes("--no-open"),
    skipBuild: process.argv.includes("--skip-build"),
    refreshData: process.argv.includes("--refresh-data"),
    all: process.argv.includes("--all"),
  };
  if (action === "start") return start(options);
  if (action === "check") return check();
  if (action === "stop") return stop(options);
  throw Object.assign(new Error("Usage: local-collaboration-workbench.js [start|check|stop] [--no-open] [--skip-build] [--refresh-data] [--all]"), {
    code: "LOCAL_COLLABORATION_ACTION_INVALID",
  });
}

main().catch((error) => {
  const failure = {
    status: "failed",
    stage: error.stage || currentStage,
    code: error.code || "LOCAL_COLLABORATION_FAILED",
    message: error.message || String(error),
    command: error.command || "",
    exitCode: Number(error.exitCode || 0),
    details: error.details || null,
    secretMaterialIncluded: false,
  };
  try {
    writeStatus("failed", { failure });
  } catch {
    // A failure report should not hide the original startup error.
  }
  console.error(JSON.stringify(failure, null, 2));
  process.exitCode = 1;
});
