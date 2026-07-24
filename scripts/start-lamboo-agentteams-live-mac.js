#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { loadAgentTeamsRuntimeEnvironment, projectRoot } = require("./agentteams-runtime-env");

const runtimeDir = path.join(projectRoot, "data", "runtime");
const pidFile = path.join(runtimeDir, "lamboo-agentteams.pid");
const stdoutPath = path.join(runtimeDir, "lamboo-agentteams.stdout.log");
const stderrPath = path.join(runtimeDir, "lamboo-agentteams.stderr.log");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readTrackedPid() {
  if (!fs.existsSync(pidFile)) return 0;
  return Number(fs.readFileSync(pidFile, "utf8").trim()) || 0;
}

function processExists(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function health(baseUrl) {
  try {
    const response = await fetch(`${baseUrl}/api/health/ready`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function main() {
  fs.mkdirSync(runtimeDir, { recursive: true });
  if (process.argv.includes("--stop")) {
    const trackedPid = readTrackedPid();
    if (!processExists(trackedPid)) {
      if (fs.existsSync(pidFile)) fs.unlinkSync(pidFile);
      console.log(JSON.stringify({ status: "stopped", alreadyStopped: true }, null, 2));
      return;
    }
    process.kill(trackedPid, "SIGTERM");
    for (let attempt = 0; attempt < 20 && processExists(trackedPid); attempt += 1) await delay(100);
    if (processExists(trackedPid)) throw Object.assign(new Error("Tracked Lamboo process did not stop after SIGTERM"), { code: "LAMBOO_STOP_TIMEOUT" });
    fs.unlinkSync(pidFile);
    console.log(JSON.stringify({ status: "stopped", pid: trackedPid }, null, 2));
    return;
  }

  const loaded = loadAgentTeamsRuntimeEnvironment({ override: true });
  if (!loaded.runtimeEnv.loaded) throw Object.assign(new Error("Run npm run competition:hiclaw:configure first"), { code: "AGENTTEAMS_RUNTIME_ENV_MISSING" });
  const port = Math.max(1, Number(process.env.PORT || 4179));
  const baseUrl = `http://127.0.0.1:${port}`;
  const trackedPid = readTrackedPid();
  if (processExists(trackedPid) && await health(baseUrl)) {
    console.log(JSON.stringify({ status: "ready", pid: trackedPid, port, reused: true, secretMaterialIncluded: false }, null, 2));
    return;
  }
  if (await health(baseUrl)) {
    throw Object.assign(new Error(`Port ${port} is already serving an untracked process; refusing to stop or replace it`), { code: "UNTRACKED_SERVER_ALREADY_RUNNING" });
  }
  if (fs.existsSync(pidFile)) fs.unlinkSync(pidFile);

  const stdout = fs.openSync(stdoutPath, "a", 0o600);
  const stderr = fs.openSync(stderrPath, "a", 0o600);
  const child = spawn(process.execPath, ["server.js"], {
    cwd: projectRoot,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      LAMBOO_ENV_FILE: path.join(runtimeDir, "agentteams.env"),
      LAMBOO_WORK_PACKAGE_EXECUTION_ENGINE: "agentteams",
    },
    detached: true,
    stdio: ["ignore", stdout, stderr],
  });
  child.unref();
  fs.closeSync(stdout);
  fs.closeSync(stderr);
  fs.writeFileSync(pidFile, `${child.pid}\n`, { encoding: "utf8", mode: 0o600 });

  for (let attempt = 0; attempt < 40; attempt += 1) {
    await delay(500);
    if (!processExists(child.pid)) break;
    if (await health(baseUrl)) {
      console.log(JSON.stringify({
        status: "ready",
        pid: child.pid,
        port,
        executionEngine: "agentteams",
        stdout: path.relative(projectRoot, stdoutPath).replace(/\\/g, "/"),
        stderr: path.relative(projectRoot, stderrPath).replace(/\\/g, "/"),
        secretMaterialIncluded: false,
      }, null, 2));
      return;
    }
  }
  if (processExists(child.pid)) process.kill(child.pid, "SIGTERM");
  throw Object.assign(new Error(`Lamboo did not become ready; inspect ${path.relative(projectRoot, stderrPath)}`), { code: "LAMBOO_START_TIMEOUT" });
}

main().catch((error) => {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "LAMBOO_AGENTTEAMS_START_FAILED",
    message: error.message,
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
});
