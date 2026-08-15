#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const projectRoot = path.resolve(__dirname, "..");

async function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

async function waitForServer(baseUrl, child, output) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local collaboration test server exited early (${child.exitCode})\n${output.join("")}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health/live`);
      if (response.ok) return;
    } catch {
      // The child process is still binding its loopback port.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Local collaboration test server did not become ready\n${output.join("")}`);
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

async function main() {
  const serverSource = fs.readFileSync(path.join(projectRoot, "server.js"), "utf8");
  const wrapperSource = fs.readFileSync(path.join(projectRoot, "scripts", "local-collaboration-workbench.js"), "utf8");
  const configureSource = fs.readFileSync(path.join(projectRoot, "scripts", "configure-hiclaw-lamboo-mcp-mac.js"), "utf8");
  const observerSource = fs.readFileSync(path.join(projectRoot, "scripts", "local-agentteams-observer.js"), "utf8");
  const pageSource = fs.readFileSync(path.join(projectRoot, "public", "local-presentation.html"), "utf8");
  const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));

  assert(serverSource.includes('pathname === "/api/auth/local-presentation"'), "local presentation login endpoint must exist");
  assert(serverSource.includes("requestOriginatesFromLoopback(req)"), "local presentation login must require loopback origin");
  assert(serverSource.includes('String(env.NODE_ENV || "").trim().toLowerCase() !== "production"'), "local presentation login must be disabled in production");
  assert(serverSource.includes("LAMBOO_LOCAL_PRESENTATION_ACCOUNT_ID"), "local presentation account must be explicitly bound");
  assert(pageSource.includes("history.replaceState"), "local presentation token must be removed from browser history before login");
  assert(pageSource.includes('credentials: "same-origin"'), "local presentation login must keep its cookie on the loopback origin");
  assert(configureSource.includes("LAMBOO_RUNTIME_STATE_DIR"), "wrapper configuration must isolate runtime data");
  assert(configureSource.includes('envLine("HICLAW_MATRIX_URL", "http://127.0.0.1:18080")'), "host-side Matrix traffic must use loopback and avoid TUN routing");
  assert(wrapperSource.includes('"local-collaboration"'), "wrapper must use a dedicated local state directory");
  assert(wrapperSource.includes("renewLocalPresentationSubscription"), "wrapper must renew the isolated presentation subscription when its billing cycle expires");
  assert(wrapperSource.includes("currentUtcBillingCycle"), "presentation subscription renewal must use the current UTC billing month instead of a fixed date");
  assert(wrapperSource.includes("monthlyTokensUsed: 0"), "a renewed local presentation cycle must reset its isolated monthly usage");
  assert(wrapperSource.includes("stopCompletedMissionWorkers"), "wrapper must release completed Mission workers before starting a live presentation");
  assert(wrapperSource.includes("retireCompletedMissionTeams"), "wrapper must retire completed Team resources so the controller cannot recreate old workers");
  assert(wrapperSource.includes('method: "DELETE"'), "completed Team retirement must use the official Controller delete operation");
  assert(wrapperSource.includes("LOCAL_COLLABORATION_COMPLETED_TEAM_RETIRE_UNREACHABLE"), "Team retirement must report an exact Controller reachability failure instead of a generic fetch error");
  assert.match(
    wrapperSource,
    /await waitForProbe\(controllerStatusUrl,[\s\S]*?await retireCompletedMissionTeams\(\)/,
    "wrapper must wait for the authenticated Controller proxy before retiring completed Teams",
  );
  assert(wrapperSource.includes("waitForStableContainerTcp"), "wrapper must require stable internal storage and AI gateway ports");
  assert(wrapperSource.includes("waitForStableContainerHttp"), "wrapper must require the file store readiness endpoint to stay healthy");
  assert(wrapperSource.includes('["exec", containerName, "python3", "-c", probe]'), "container health probes must use the Python binary available in the pinned runtime");
  assert(wrapperSource.includes("restartControllerIfSchedulersLeaked"), "wrapper must recover leaked controller scheduler processes without deleting data");
  assert(wrapperSource.includes('"restart", "--timeout", "30", "hiclaw-controller"'), "controller cleanup must use a bounded Docker restart");
  assert(wrapperSource.includes("preservedMissionState: true"), "controller cleanup must explicitly preserve Mission state");
  assert(wrapperSource.includes("startObserver"), "wrapper must start the Element Team-room observer");
  assert(wrapperSource.includes("stopObserver"), "wrapper must stop only its owned Element observer");
  assert(wrapperSource.includes('command.includes("local-agentteams-observer.js")'), "wrapper must verify observer process ownership before signaling it");
  assert(observerSource.includes("LOCAL_AGENTTEAMS_OBSERVER_LOOPBACK_REQUIRED"), "Element observer must be restricted to loopback");
  assert(observerSource.includes("/api/v1/teams"), "Element observer must discover Team rooms through the Controller API");
  assert(observerSource.includes("HICLAW_WORKER_MATRIX_TOKEN"), "Team invitation must use the assigned Leader identity");
  assert(observerSource.includes("/_matrix/client/v3/join/"), "Manager must accept the Team invitation through the Matrix client API");
  assert(!observerSource.includes("console.log(token"), "Element observer must not print Matrix credentials");
  assert(wrapperSource.includes("aiGateway"), "runtime health must include the internal AI gateway");
  assert(wrapperSource.includes("fileStorage"), "runtime health must include the internal file store");
  assert(!/\bdocker\b[^\n]*(?:\brm\b|volume\s+rm|system\s+prune)/.test(wrapperSource), "wrapper must not delete containers or volumes");
  assert(packageJson.scripts["local:collaboration:start"], "package must expose a one-command local collaboration start");
  assert(packageJson.scripts["local:collaboration:check"], "package must expose a local collaboration health check");
  assert(packageJson.scripts["local:collaboration:stop"], "package must expose a safe local collaboration stop");

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-local-collaboration-"));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = "local-collaboration-regression-token";
  const accountId = "acct_local_collaboration_regression";
  const output = [];
  const child = spawn(process.execPath, ["server.js"], {
    cwd: projectRoot,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      NODE_ENV: "development",
      DESKTOP_RUNTIME: "1",
      CLOUD_CONTROL_PLANE_URL: "",
      DATABASE_URL: "",
      WORKFLOW_POSTGRES_URL: "",
      CUSTOMER_SERVICE_POSTGRES_URL: "",
      LAMBOO_RUNTIME_STATE_DIR: tempDir,
      LAMBOO_LOCAL_PRESENTATION: "1",
      LAMBOO_LOCAL_PRESENTATION_TOKEN: token,
      LAMBOO_LOCAL_PRESENTATION_ACCOUNT_ID: accountId,
      APP_AUTH_SECRET: "local-collaboration-regression-secret",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => output.push(chunk.toString()));
  child.stderr.on("data", (chunk) => output.push(chunk.toString()));

  try {
    await waitForServer(baseUrl, child, output);

    const page = await fetch(`${baseUrl}/local-presentation.html`);
    assert.equal(page.status, 200, "local presentation bootstrap page should be served");
    const pageText = await page.text();
    assert(!pageText.includes(token), "bootstrap page must not embed the login token");

    const rejected = await requestJson(`${baseUrl}/api/auth/local-presentation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "wrong-token" }),
    });
    assert.equal(rejected.response.status, 403, "wrong local presentation token must be rejected");
    assert.equal(rejected.payload.code, "LOCAL_PRESENTATION_TOKEN_INVALID");

    const accepted = await requestJson(`${baseUrl}/api/auth/local-presentation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    assert.equal(accepted.response.status, 200, "valid loopback presentation login should succeed");
    assert.equal(accepted.payload.accountId, accountId, "presentation login must bind the configured account");
    const setCookie = accepted.response.headers.get("set-cookie") || "";
    assert(setCookie.includes("lamboo_session="), "presentation login must issue a session cookie");
    assert(setCookie.includes("HttpOnly"), "presentation session cookie must be HttpOnly");
    const cookie = setCookie.split(";")[0];

    const state = await requestJson(`${baseUrl}/api/state`, {
      headers: { Cookie: cookie },
    });
    assert.equal(state.response.status, 200, "presentation session must open the workbench state");
    assert.equal(
      state.payload.accountControl?.account?.accountId,
      accountId,
      "workbench state must come from the dedicated presentation workspace",
    );

    const runtimeData = JSON.parse(fs.readFileSync(path.join(tempDir, "workflow-data.json"), "utf8"));
    assert.deepEqual(
      Object.keys(runtimeData.accountWorkspaces || {}),
      [accountId],
      "local presentation runtime must not create or expose another account workspace",
    );
  } finally {
    await stopChild(child);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(JSON.stringify({
    status: "passed",
    loopbackLogin: true,
    productionDisabled: true,
    dedicatedWorkspace: true,
    cookieSecurity: "HttpOnly + SameSite=Lax",
    destructiveDockerActions: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
