const { spawn } = require("node:child_process");
const path = require("node:path");

const rootDir = path.join(__dirname, "..");
const node = process.execPath;
const controlPlanePort = String(process.env.CLOUD_CONTROL_PLANE_PORT || "4180");
const runtimePort = String(process.env.PORT || "4179");
const cloudUrl = String(process.env.CLOUD_CONTROL_PLANE_URL || `http://127.0.0.1:${controlPlanePort}`);

function startProcess(label, script, env) {
  const child = spawn(node, [script], {
    cwd: rootDir,
    env,
    stdio: ["inherit", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => {
    process.stdout.write(`[${label}] ${chunk}`);
  });
  child.stderr.on("data", (chunk) => {
    process.stderr.write(`[${label}] ${chunk}`);
  });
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

const cloudEnv = {
  ...process.env,
  CLOUD_CONTROL_PLANE_PORT: controlPlanePort,
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || "lamboo-local-admin-token",
  CLOUD_ADMIN_TOKEN: process.env.CLOUD_ADMIN_TOKEN || process.env.ADMIN_TOKEN || "lamboo-local-admin-token",
  APP_AUTH_SECRET: process.env.APP_AUTH_SECRET || "lamboo-local-auth-secret-change-before-production",
  CLOUD_CONTROL_PLANE_SECRET: process.env.CLOUD_CONTROL_PLANE_SECRET || "lamboo-local-control-secret-change-before-production",
};
const runtimeEnv = {
  ...process.env,
  PORT: runtimePort,
  CLOUD_CONTROL_PLANE_URL: cloudUrl,
  ADMIN_TOKEN: cloudEnv.ADMIN_TOKEN,
  CLOUD_ADMIN_TOKEN: cloudEnv.CLOUD_ADMIN_TOKEN,
  APP_AUTH_SECRET: cloudEnv.APP_AUTH_SECRET,
  CLOUD_CONTROL_PLANE_SECRET: cloudEnv.CLOUD_CONTROL_PLANE_SECRET,
  DESKTOP_RUNTIME: process.env.DESKTOP_RUNTIME || "1",
};

console.log(`Starting lamboo local cloud development shape`);
console.log(`- Control Plane: ${cloudUrl}`);
console.log(`- Local Runtime: http://127.0.0.1:${runtimePort}`);

cloudProcess = startProcess("control-plane", "cloud-control-plane/server.js", cloudEnv);
runtimeProcess = startProcess("runtime", "server.js", runtimeEnv);

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
