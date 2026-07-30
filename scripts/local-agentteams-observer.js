#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  loadAgentTeamsRuntimeEnvironment,
  projectRoot,
} = require("./agentteams-runtime-env");

loadAgentTeamsRuntimeEnvironment();

const runtimeDir = path.join(projectRoot, "data", "runtime");
const statusFile = path.join(runtimeDir, "local-collaboration-observer-status.json");
const controllerUrl = String(process.env.HICLAW_CONTROLLER_URL || "").trim().replace(/\/+$/g, "");
const controllerToken = String(process.env.HICLAW_AUTH_TOKEN || "").trim();
const matrixUrl = String(process.env.HICLAW_MATRIX_URL || "").trim().replace(/\/+$/g, "");
const matrixToken = String(process.env.HICLAW_MATRIX_ACCESS_TOKEN || "").trim();
const watchMode = process.argv.includes("--watch");
const watchIntervalMs = Math.max(1000, Number(argumentValue("--watch-interval", "2000")) || 2000);
let stopped = false;

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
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
    pid: process.pid,
    watchMode,
    updatedAt: new Date().toISOString(),
    controllerUrl,
    matrixUrl,
    ...details,
    secretMaterialIncluded: false,
  });
}

function assertLoopbackRuntime() {
  const urls = [controllerUrl, matrixUrl];
  if (!controllerToken || !matrixToken) {
    throw Object.assign(new Error("Local AgentTeams observer credentials are unavailable."), {
      code: "LOCAL_AGENTTEAMS_OBSERVER_CREDENTIALS_REQUIRED",
    });
  }
  for (const value of urls) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw Object.assign(new Error(`Invalid local AgentTeams observer URL: ${value}`), {
        code: "LOCAL_AGENTTEAMS_OBSERVER_URL_INVALID",
      });
    }
    if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
      throw Object.assign(new Error("The Element observer is restricted to the loopback presentation runtime."), {
        code: "LOCAL_AGENTTEAMS_OBSERVER_LOOPBACK_REQUIRED",
      });
    }
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: options.headers || {},
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(options.timeoutMs || 10_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || `HTTP ${response.status}`);
    error.code = payload.errcode || "LOCAL_AGENTTEAMS_OBSERVER_REQUEST_FAILED";
    error.statusCode = response.status;
    throw error;
  }
  return payload;
}

function bearerHeaders(token, includeJson = false) {
  return {
    Authorization: `Bearer ${token}`,
    ...(includeJson ? { "Content-Type": "application/json" } : {}),
  };
}

async function matrixObserverUserId() {
  const whoami = await requestJson(`${matrixUrl}/_matrix/client/v3/account/whoami`, {
    headers: bearerHeaders(matrixToken),
  });
  const userId = String(whoami.user_id || "").trim();
  if (!userId) {
    throw Object.assign(new Error("Matrix observer identity is unavailable."), {
      code: "LOCAL_AGENTTEAMS_OBSERVER_IDENTITY_REQUIRED",
    });
  }
  return userId;
}

async function joinedRoomIds() {
  const payload = await requestJson(`${matrixUrl}/_matrix/client/v3/joined_rooms`, {
    headers: bearerHeaders(matrixToken),
  });
  return new Set(Array.isArray(payload.joined_rooms) ? payload.joined_rooms : []);
}

async function listLambooTeams() {
  const payload = await requestJson(`${controllerUrl}/api/v1/teams`, {
    headers: bearerHeaders(controllerToken),
  });
  return (Array.isArray(payload.teams) ? payload.teams : [])
    .filter((team) => String(team?.name || team?.teamName || "").startsWith("lamboo-mission-"))
    .filter((team) => String(team?.teamRoomID || "").trim() && String(team?.leaderName || "").trim());
}

function validLeaderName(value = "") {
  const name = String(value || "").trim();
  return /^[A-Za-z0-9._-]+$/.test(name) ? name : "";
}

function inviteObserverViaLeader(team = {}, observerUserId = "") {
  const leaderName = validLeaderName(team.leaderName);
  const roomId = String(team.teamRoomID || "").trim();
  if (!leaderName || !roomId || !observerUserId) {
    throw Object.assign(new Error("Team observer invitation inputs are incomplete."), {
      code: "LOCAL_AGENTTEAMS_OBSERVER_TEAM_INVALID",
    });
  }
  const python = [
    "import json,os,sys,urllib.error,urllib.parse,urllib.request",
    "base=os.environ['HICLAW_MATRIX_URL'].rstrip('/')",
    "token=os.environ['HICLAW_WORKER_MATRIX_TOKEN']",
    "room=sys.argv[1]",
    "user=sys.argv[2]",
    "url=base+'/_matrix/client/v3/rooms/'+urllib.parse.quote(room,safe='')+'/invite'",
    "req=urllib.request.Request(url,data=json.dumps({'user_id':user}).encode(),headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'},method='POST')",
    "try:",
    "  response=urllib.request.urlopen(req,timeout=10)",
    "  print(json.dumps({'status':'invited','httpStatus':response.status,'secretMaterialIncluded':False}))",
    "except urllib.error.HTTPError as error:",
    "  body=error.read().decode('utf8','replace')",
    "  payload=json.loads(body or '{}')",
    "  message=str(payload.get('error') or '')",
    "  if error.code in (400,403) and ('already' in message.lower() or payload.get('errcode') == 'M_BAD_STATE'):",
    "    print(json.dumps({'status':'already_invited','httpStatus':error.code,'secretMaterialIncluded':False}))",
    "  else:",
    "    raise",
  ].join("\n");
  const containerName = `hiclaw-worker-${leaderName}`;
  const result = spawnSync("docker", [
    "exec",
    containerName,
    "python",
    "-c",
    python,
    roomId,
    observerUserId,
  ], {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0 || result.error) {
    const error = result.error || new Error(
      String(result.stderr || result.stdout || `docker exec exited with ${result.status}`).trim().slice(0, 600),
    );
    error.code = error.code || "LOCAL_AGENTTEAMS_OBSERVER_INVITE_FAILED";
    throw error;
  }
}

async function joinObserver(roomId = "") {
  await requestJson(`${matrixUrl}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {
    method: "POST",
    headers: bearerHeaders(matrixToken, true),
    body: {},
  });
}

async function reconcile() {
  const observerUserId = await matrixObserverUserId();
  const [teams, joined] = await Promise.all([listLambooTeams(), joinedRoomIds()]);
  const observed = [];
  const pending = [];
  for (const team of teams) {
    const roomId = String(team.teamRoomID || "").trim();
    const teamName = String(team.name || team.teamName || "").trim();
    if (joined.has(roomId)) {
      observed.push({ teamName, roomId, state: "joined" });
      continue;
    }
    try {
      inviteObserverViaLeader(team, observerUserId);
      await joinObserver(roomId);
      joined.add(roomId);
      observed.push({ teamName, roomId, state: "joined" });
    } catch (error) {
      pending.push({
        teamName,
        roomId,
        state: "pending",
        code: error.code || "LOCAL_AGENTTEAMS_OBSERVER_JOIN_PENDING",
        message: String(error.message || error).slice(0, 300),
      });
    }
  }
  writeStatus(pending.length ? "waiting" : "ready", {
    observerUserId,
    teamCount: teams.length,
    observed,
    pending,
  });
  return { observerUserId, teams, observed, pending };
}

async function main() {
  assertLoopbackRuntime();
  let lastResult = await reconcile();
  if (!watchMode) {
    console.log(JSON.stringify({
      status: lastResult.pending.length ? "waiting" : "ready",
      observerUserId: lastResult.observerUserId,
      teamCount: lastResult.teams.length,
      observed: lastResult.observed,
      pending: lastResult.pending,
      secretMaterialIncluded: false,
    }, null, 2));
    if (lastResult.pending.length) process.exitCode = 1;
    return;
  }
  process.on("SIGTERM", () => {
    stopped = true;
  });
  process.on("SIGINT", () => {
    stopped = true;
  });
  while (!stopped) {
    await delay(watchIntervalMs);
    try {
      lastResult = await reconcile();
    } catch (error) {
      writeStatus("waiting", {
        code: error.code || "LOCAL_AGENTTEAMS_OBSERVER_RECONCILE_FAILED",
        message: String(error.message || error).slice(0, 400),
      });
    }
  }
  writeStatus("stopped", {
    observerUserId: lastResult.observerUserId,
    teamCount: lastResult.teams.length,
    observed: lastResult.observed,
    pending: lastResult.pending,
  });
}

main().catch((error) => {
  writeStatus("failed", {
    code: error.code || "LOCAL_AGENTTEAMS_OBSERVER_FAILED",
    message: String(error.message || error).slice(0, 400),
  });
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "LOCAL_AGENTTEAMS_OBSERVER_FAILED",
    message: error.message || String(error),
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
});
