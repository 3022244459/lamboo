#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { projectRoot } = require("./agentteams-runtime-env");

const runtimeDir = path.join(projectRoot, "data", "runtime");
const backendTokenFile = path.join(runtimeDir, "agentteams-mcp-backend.token");
const localPresentationTokenFile = path.join(runtimeDir, "local-presentation.token");
const consumerFile = path.join(runtimeDir, "hiclaw-mcp-extra-consumers.json");
const runtimeEnvFile = path.join(runtimeDir, "agentteams.env");
const localCollaborationStateDir = path.join(runtimeDir, "local-collaboration");
const proxyScript = path.join(projectRoot, "scripts", "hiclaw-controller-proxy.py");
const provisionScript = path.join(projectRoot, "scripts", "hiclaw-mcp-provision.py");
const runtimeRef = "v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12";
const backendUrl = String(process.env.LAMBOO_MCP_BACKEND_URL || "http://host.docker.internal:4179/api/mcp/agentteams").trim();
const accountId = String(process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams").trim();

function runDocker(args, options = {}) {
  const result = spawnSync("docker", args, {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: options.inherit ? "inherit" : "pipe",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0 && options.required !== false) {
    const error = new Error(options.label || `docker ${args[0]} failed`);
    error.code = "HICLAW_DOCKER_COMMAND_FAILED";
    error.stderr = String(result.stderr || "").trim().slice(0, 500);
    throw error;
  }
  return result;
}

function requireSecret(args, label) {
  const result = runDocker(args, { label });
  const value = String(result.stdout || "").trim();
  if (!value || value === "null") {
    const error = new Error(`HiClaw credential is unavailable: ${label}`);
    error.code = "HICLAW_CREDENTIAL_UNAVAILABLE";
    throw error;
  }
  return value;
}

function writePrivate(filePath, value) {
  fs.writeFileSync(filePath, value, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

function envLine(key, value) {
  const normalized = String(value || "").replace(/[\r\n]/g, "");
  return `${key}=${normalized}`;
}

function main() {
  if (process.platform !== "darwin" && !process.argv.includes("--allow-non-mac")) {
    throw Object.assign(new Error("This helper is for macOS. Use the PowerShell helper on Windows."), {
      code: "MACOS_REQUIRED",
    });
  }
  for (const filePath of [proxyScript, provisionScript]) {
    if (!fs.existsSync(filePath)) throw Object.assign(new Error(`Missing runtime helper: ${path.basename(filePath)}`), { code: "HICLAW_HELPER_MISSING" });
  }
  fs.mkdirSync(runtimeDir, { recursive: true });

  const ps = runDocker(["ps", "--format", "{{.Names}}"], { label: "Docker Desktop or HiClaw is unavailable" });
  const names = String(ps.stdout || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  for (const required of ["hiclaw-controller", "hiclaw-manager"]) {
    if (!names.includes(required)) throw Object.assign(new Error(`${required} is not running`), { code: "HICLAW_CONTAINER_NOT_RUNNING" });
  }
  const consumers = [
    "manager",
    ...names
      .filter((name) => name.startsWith("hiclaw-worker-"))
      .map((name) => `worker-${name.slice("hiclaw-worker-".length)}`),
  ].sort();
  writePrivate(consumerFile, `${JSON.stringify({ consumers: [...new Set(consumers)] }, null, 2)}\n`);
  if (!fs.existsSync(backendTokenFile) || process.argv.includes("--rotate-backend-token")) {
    writePrivate(backendTokenFile, `${crypto.randomBytes(32).toString("hex")}\n`);
  } else {
    fs.chmodSync(backendTokenFile, 0o600);
  }
  if (!fs.existsSync(localPresentationTokenFile) || process.argv.includes("--rotate-presentation-token")) {
    writePrivate(localPresentationTokenFile, `${crypto.randomBytes(32).toString("hex")}\n`);
  } else {
    fs.chmodSync(localPresentationTokenFile, 0o600);
  }

  const consoleProbe = runDocker(
    ["exec", "hiclaw-manager", "curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "http://127.0.0.1:8001/"],
    { required: false },
  );
  if (String(consoleProbe.stdout || "").trim() !== "200") {
    runDocker(["cp", proxyScript, "hiclaw-manager:/tmp/hiclaw-console-proxy.py"], { label: "Could not stage the HiClaw console proxy" });
    runDocker([
      "exec", "-d",
      "-e", "HICLAW_PROXY_UPSTREAM_HOST=hiclaw-controller",
      "-e", "HICLAW_PROXY_UPSTREAM_PORT=8001",
      "-e", "HICLAW_PROXY_LISTEN_PORT=8001",
      "hiclaw-manager", "python", "/tmp/hiclaw-console-proxy.py",
    ], { label: "Could not start the HiClaw console proxy" });
  }

  runDocker(["cp", provisionScript, "hiclaw-manager:/tmp/hiclaw-mcp-provision.py"], { label: "Could not stage the MCP provisioner" });
  runDocker(["cp", backendTokenFile, "hiclaw-manager:/tmp/lamboo-mcp-backend.token"], { label: "Could not stage the MCP backend token" });
  runDocker(["cp", consumerFile, "hiclaw-manager:/tmp/lamboo-mcp-extra-consumers.json"], { label: "Could not stage the MCP consumer list" });
  runDocker([
    "exec", "hiclaw-manager", "python", "/tmp/hiclaw-mcp-provision.py",
    "--backend-url", backendUrl,
    "--backend-token-file", "/tmp/lamboo-mcp-backend.token",
  ], { inherit: true, label: "HiClaw MCP provisioning failed" });

  const watcher = runDocker([
    "exec", "hiclaw-manager", "sh", "-lc",
    "pgrep -f 'hiclaw-mcp-provision.py --sync-consumers-watch' >/dev/null",
  ], { required: false });
  if (watcher.status !== 0) {
    runDocker([
      "exec", "-d", "hiclaw-manager", "python", "/tmp/hiclaw-mcp-provision.py",
      "--sync-consumers-watch", "--watch-interval", "2",
    ], { label: "Could not start the MCP consumer synchronizer" });
  }

  const controllerToken = requireSecret(
    ["exec", "hiclaw-manager", "printenv", "HICLAW_AUTH_TOKEN"],
    "controller service-account token",
  );
  const matrixToken = requireSecret([
    "exec", "hiclaw-manager", "jq", "-r",
    ".channels.matrix.access_token // empty",
    "/root/manager-workspace/.copaw/workspaces/default/agent.json",
  ], "manager Matrix access token");
  const backendToken = fs.readFileSync(backendTokenFile, "utf8").trim();
  if (!backendToken) throw Object.assign(new Error("MCP backend token file is empty"), { code: "MCP_BACKEND_TOKEN_EMPTY" });
  const localPresentationToken = fs.readFileSync(localPresentationTokenFile, "utf8").trim();
  if (!localPresentationToken) throw Object.assign(new Error("Local presentation token file is empty"), { code: "LOCAL_PRESENTATION_TOKEN_EMPTY" });

  writePrivate(runtimeEnvFile, [
    "# Generated locally by configure-hiclaw-lamboo-mcp-mac.js. Never commit.",
    envLine("HOST", "127.0.0.1"),
    envLine("PORT", process.env.PORT || "4179"),
    envLine("NODE_ENV", "development"),
    envLine("DESKTOP_RUNTIME", "1"),
    envLine("CLOUD_CONTROL_PLANE_URL", ""),
    envLine("LAMBOO_RUNTIME_STATE_DIR", localCollaborationStateDir),
    envLine("LAMBOO_LOCAL_PRESENTATION", "1"),
    envLine("LAMBOO_LOCAL_PRESENTATION_TOKEN", localPresentationToken),
    envLine("LAMBOO_LOCAL_PRESENTATION_ACCOUNT_ID", accountId),
    envLine("LAMBOO_WORK_PACKAGE_EXECUTION_ENGINE", "agentteams"),
    envLine("HICLAW_CONTROLLER_URL", "http://127.0.0.1:18090"),
    envLine("HICLAW_AUTH_TOKEN", controllerToken),
    envLine("HICLAW_MATRIX_URL", "http://127.0.0.1:18080"),
    envLine("HICLAW_MATRIX_ACCESS_TOKEN", matrixToken),
    envLine("HICLAW_RUNTIME_REF", runtimeRef),
    envLine("HICLAW_DEFAULT_MODEL", process.env.HICLAW_DEFAULT_MODEL || "deepseek-v4-pro"),
    envLine("HICLAW_DEFAULT_WORKER_RUNTIME", process.env.HICLAW_DEFAULT_WORKER_RUNTIME || "copaw"),
    envLine("LAMBOO_AGENTTEAMS_MCP_URL", "http://aigw-local.hiclaw.io:8080/mcp-servers/mcp-lamboo-skill-runtime/mcp"),
    envLine("LAMBOO_AGENTTEAMS_MCP_TOKEN", backendToken),
    envLine("LAMBOO_AGENTTEAMS_MCP_REQUIRE_GATEWAY_CONSUMER", "1"),
    envLine("LAMBOO_AGENTTEAMS_MCP_TRUST_HICLAW_TOKENS", "0"),
    envLine("LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID", accountId),
    envLine("LAMBOO_AGENTTEAMS_MCP_PATH_DIAGNOSTICS", "0"),
    "",
  ].join("\n"));

  console.log(JSON.stringify({
    status: "configured",
    platform: process.platform,
    runtimeRef,
    backendUrl,
    gatewayUrl: "http://aigw-local.hiclaw.io:8080/mcp-servers/mcp-lamboo-skill-runtime/mcp",
    authorizedConsumerCount: consumers.length,
    dynamicWorkerAuthorization: "watching",
    runtimeEnvFile: path.relative(projectRoot, runtimeEnvFile).replace(/\\/g, "/"),
    runtimeEnvMode: "0600",
    localStateDir: path.relative(projectRoot, localCollaborationStateDir).replace(/\\/g, "/"),
    localPresentationAccountId: accountId,
    secretMaterialIncluded: false,
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "HICLAW_MAC_CONFIGURATION_FAILED",
    message: error.message,
    details: error.stderr || "",
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
}
