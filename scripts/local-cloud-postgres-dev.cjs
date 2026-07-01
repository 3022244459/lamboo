const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const rootDir = path.join(__dirname, "..");
const node = process.execPath;
const postgresPassword = process.env.POSTGRES_PASSWORD || "lamboo-local-dev-password";
const databaseUrl = process.env.DATABASE_URL || `postgres://lamboo:${postgresPassword}@127.0.0.1:5432/lamboo_control_plane`;
const controlPlanePort = String(process.env.CLOUD_CONTROL_PLANE_PORT || "4180");
const runtimePort = String(process.env.PORT || "4179");
const cloudUrl = process.env.CLOUD_CONTROL_PLANE_URL || `http://127.0.0.1:${controlPlanePort}`;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || rootDir,
    env: options.env || process.env,
    stdio: options.stdio || "inherit",
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`${command} ${args.join(" ")} exited with ${result.status}`);
    error.status = result.status;
    throw error;
  }
  return result;
}

function waitForTcp(host, port, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    function attempt() {
      const socket = net.connect({ host, port });
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for ${host}:${port}`));
          return;
        }
        setTimeout(attempt, 1500);
      });
    }
    attempt();
  });
}

function isTcpOpen(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function startProcess(label, script, env) {
  const child = spawn(node, [script], {
    cwd: rootDir,
    env,
    stdio: ["inherit", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => process.stdout.write(`[${label}] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[${label}] ${chunk}`));
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.error(`[${label}] exited with ${signal || code}`);
    shutdown(code || 1);
  });
  return child;
}

let shuttingDown = false;
let cloudProcess = null;
let runtimeProcess = null;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of [runtimeProcess, cloudProcess]) {
    if (child && !child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 100);
}

async function main() {
  const dockerArgs = [
    "--context",
    process.env.DOCKER_CONTEXT || "desktop-linux",
    "compose",
    "-f",
    "docker-compose.postgres-dev.yml",
    "up",
    "-d",
  ];
  if (await isTcpOpen("127.0.0.1", 5432)) {
    console.log("Local Postgres is already listening on 127.0.0.1:5432; reusing it.");
  } else {
    console.log("Starting local Postgres with Docker Compose...");
    run("docker", dockerArgs, { cwd: path.join(rootDir, "deploy", "control-plane") });
  }
  await waitForTcp("127.0.0.1", 5432);

  const cloudEnv = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    CLOUD_CONTROL_PLANE_STORAGE: "postgres",
    CLOUD_CONTROL_PLANE_HOST: "127.0.0.1",
    CLOUD_CONTROL_PLANE_PORT: controlPlanePort,
    CLOUD_CONTROL_PLANE_REQUIRE_PRODUCTION_READY: "0",
    ADMIN_TOKEN: process.env.ADMIN_TOKEN || "lamboo-local-admin-token",
    CLOUD_ADMIN_TOKEN: process.env.CLOUD_ADMIN_TOKEN || process.env.ADMIN_TOKEN || "lamboo-local-admin-token",
    APP_AUTH_SECRET: process.env.APP_AUTH_SECRET || "lamboo-local-auth-secret-change-before-production",
    CLOUD_CONTROL_PLANE_SECRET: process.env.CLOUD_CONTROL_PLANE_SECRET || "lamboo-local-control-secret-change-before-production",
    CLOUD_AUTH_RETURN_CODE: process.env.CLOUD_AUTH_RETURN_CODE || "1",
    MODEL_GATEWAY_ADAPTER: process.env.MODEL_GATEWAY_ADAPTER || "mock",
    MODEL_GATEWAY_PROVIDER: process.env.MODEL_GATEWAY_PROVIDER || "mock",
  };
  const runtimeEnv = {
    ...process.env,
    PORT: runtimePort,
    CLOUD_CONTROL_PLANE_URL: cloudUrl,
    ADMIN_TOKEN: cloudEnv.ADMIN_TOKEN,
    CLOUD_ADMIN_TOKEN: cloudEnv.CLOUD_ADMIN_TOKEN,
    APP_AUTH_SECRET: cloudEnv.APP_AUTH_SECRET,
    CLOUD_CONTROL_PLANE_SECRET: cloudEnv.CLOUD_CONTROL_PLANE_SECRET,
    MODEL_GATEWAY_ENFORCEMENT: process.env.MODEL_GATEWAY_ENFORCEMENT || "strict",
    DESKTOP_RUNTIME: process.env.DESKTOP_RUNTIME || "1",
  };

  console.log("Migrating Cloud Control Plane schema...");
  run(node, ["scripts/cloud-control-plane-migrate.cjs"], { env: cloudEnv });

  console.log("Starting lamboo local cloud + runtime development shape");
  console.log(`- Postgres: ${databaseUrl.replace(/:[^:@/]+@/, ":***@")}`);
  console.log(`- Control Plane: ${cloudUrl}`);
  console.log(`- Local Runtime: http://127.0.0.1:${runtimePort}`);

  cloudProcess = startProcess("control-plane", "cloud-control-plane/server.js", cloudEnv);
  runtimeProcess = startProcess("runtime", "server.js", runtimeEnv);

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(error.status || 1);
});
