#!/usr/bin/env node
"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

function sessionHash(token, secret) {
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function availablePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      listener.close((error) => {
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
      throw new Error(`Isolation server exited early (${child.exitCode})\n${output.join("")}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health/live`);
      if (response.ok) return;
    } catch {
      // The child is still binding its port.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Isolation server did not become ready\n${output.join("")}`);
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

async function requestJson(baseUrl, pathname, options = {}) {
  const headers = {
    Host: "app.lamboo.work",
    "X-Forwarded-Host": "app.lamboo.work",
    ...(options.token ? { Cookie: `lamboo_session=${encodeURIComponent(options.token)}` } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers || {}),
  };
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || "GET",
    headers,
  });
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }
  return { response, payload, text };
}

function accountWorkspace(accountControl, marker) {
  const account = accountControl.account;
  return {
    tenant: {
      name: account.workspaceName,
      industry: "",
      scenario: "",
    },
    profile: {
      ownerName: account.displayName,
      companyName: account.workspaceName,
      contactEmail: account.email,
    },
    accountControl: deepClone(accountControl),
    missions: [{
      id: `mission_${marker.toLowerCase()}`,
      title: marker,
      summary: `${marker} private workspace proof`,
      status: "completed",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      workers: [],
      deliverables: [],
    }],
    knowledgeDocuments: [],
    agentRuns: [],
    deployments: [],
    toolRuns: [],
    inboxItems: [],
    watchMissions: [],
    watchRuns: [],
    dataSources: [],
    attachments: [],
    documentSources: [],
    evaluations: [],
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
}

async function main() {
  const projectRoot = path.resolve(__dirname, "..");
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-account-isolation-"));
  const secret = `isolation-${crypto.randomBytes(24).toString("hex")}`;
  const tokenA = `session-a-${crypto.randomBytes(24).toString("base64url")}`;
  const tokenB = `session-b-${crypto.randomBytes(24).toString("base64url")}`;
  const accountA = "acct_isolation_a";
  const accountB = "acct_isolation_b";
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const runtimeEnv = {
    ...process.env,
    APP_AUTH_SECRET: secret,
    AI_PROVIDER: "mock",
    CUSTOMER_SERVICE_STORAGE: "json",
    HOST: "127.0.0.1",
    PORT: String(port),
    LAMBOO_DATA_DIR: tempRoot,
    LAMBOO_RUNTIME_STATE_DIR: tempRoot,
    LAMBOO_RUNTIME_DATA_FILE: path.join(tempRoot, "workflow-data.json"),
    WORKFLOW_POSTGRES_URL: "",
    CLOUD_CONTROL_PLANE_URL: "",
  };

  Object.assign(process.env, runtimeEnv);
  const runtime = require("../server");
  const { loginAccount } = require("../packages/account-control");
  const rootData = runtime.loadData();
  rootData.adminControl = {
    ...(rootData.adminControl || {}),
    users: [],
    subscriptions: [],
    auditEvents: [],
  };
  rootData.accountWorkspaces = {};

  loginAccount(rootData, {
    accountId: accountA,
    email: "owner-a@isolation.test",
    displayName: "Owner A",
    workspaceName: "Workspace A",
    loginMethod: "isolation_regression",
    sessionHash: sessionHash(tokenA, secret),
    plan: "free",
  }, { env: runtimeEnv });
  const controlA = deepClone(rootData.accountControl);
  runtime.upsertEmailLoginUser(rootData, "owner-a@isolation.test", null, { accountControl: controlA });
  rootData.accountWorkspaces[accountA] = accountWorkspace(controlA, "A_ONLY_MARKER");

  loginAccount(rootData, {
    accountId: accountB,
    email: "owner-b@isolation.test",
    displayName: "Owner B",
    workspaceName: "Workspace B",
    loginMethod: "isolation_regression",
    sessionHash: sessionHash(tokenB, secret),
    plan: "free",
  }, { env: runtimeEnv });
  const controlB = deepClone(rootData.accountControl);
  runtime.upsertEmailLoginUser(rootData, "owner-b@isolation.test", null, { accountControl: controlB });
  rootData.accountWorkspaces[accountB] = accountWorkspace(controlB, "B_ONLY_MARKER");
  runtime.saveData(rootData);

  const output = [];
  const child = spawn(process.execPath, ["server.js"], {
    cwd: projectRoot,
    env: runtimeEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => output.push(chunk.toString()));
  child.stderr.on("data", (chunk) => output.push(chunk.toString()));

  try {
    await waitForServer(baseUrl, child, output);

    const statusA = await requestJson(baseUrl, "/api/account/status", { token: tokenA });
    const statusB = await requestJson(baseUrl, "/api/account/status", { token: tokenB });
    const statusGuest = await requestJson(baseUrl, "/api/account/status");
    assert.equal(statusA.response.status, 200);
    assert.equal(statusB.response.status, 200);
    assert.equal(statusA.payload.accountControl.account.accountId, accountA);
    assert.equal(statusB.payload.accountControl.account.accountId, accountB);
    assert.equal(statusGuest.payload.accountControl.account.status, "guest");
    assert.equal(statusGuest.payload.accountControl.account.accountId, "");

    const stateA = await requestJson(baseUrl, "/api/state", { token: tokenA });
    const stateB = await requestJson(baseUrl, "/api/state", { token: tokenB });
    const stateGuest = await requestJson(baseUrl, "/api/state");
    assert.equal(stateA.response.status, 200);
    assert.equal(stateB.response.status, 200);
    assert.match(stateA.text, /A_ONLY_MARKER/);
    assert.doesNotMatch(stateA.text, /B_ONLY_MARKER/);
    assert.match(stateB.text, /B_ONLY_MARKER/);
    assert.doesNotMatch(stateB.text, /A_ONLY_MARKER/);
    assert.doesNotMatch(stateGuest.text, /A_ONLY_MARKER|B_ONLY_MARKER/);

    const ambiguousCookie = [
      `lamboo_session=${encodeURIComponent(tokenA)}`,
      `lamboo_session=${encodeURIComponent(tokenB)}`,
    ].join("; ");
    const ambiguousStatus = await requestJson(baseUrl, "/api/account/status", { cookie: ambiguousCookie });
    assert.equal(ambiguousStatus.payload.accountControl.account.status, "guest");
    assert.equal(ambiguousStatus.payload.accountControl.account.accountId, "");
    const ambiguousShare = await requestJson(baseUrl, "/api/auth/share-session", {
      method: "POST",
      cookie: ambiguousCookie,
    });
    assert.equal(ambiguousShare.response.status, 401);
    assert.equal(ambiguousShare.payload.code, "ACCOUNT_LOGIN_REQUIRED");

    const publicOperatorLogin = await requestJson(baseUrl, "/api/account/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.42",
        "X-Real-IP": "203.0.113.42",
      },
    });
    assert.equal(publicOperatorLogin.response.status, 403);
    assert.equal(publicOperatorLogin.payload.code, "LOCAL_OPERATOR_LOGIN_FORBIDDEN");

    const shareA = await requestJson(baseUrl, "/api/auth/share-session", {
      method: "POST",
      token: tokenA,
    });
    assert.equal(shareA.response.status, 200);
    assert.equal(shareA.payload.accountId, accountA);
    const sharedCookie = shareA.response.headers.get("set-cookie") || "";
    assert.match(sharedCookie, /HttpOnly/i);
    assert.match(sharedCookie, /Secure/i);
    assert.match(sharedCookie, /SameSite=Lax/i);
    assert.match(sharedCookie, /Domain=\.lamboo\.work/i);

    const logoutA = await requestJson(baseUrl, "/api/account/logout", {
      method: "POST",
      token: tokenA,
    });
    assert.equal(logoutA.response.status, 200);
    const afterLogoutA = await requestJson(baseUrl, "/api/account/status", { token: tokenA });
    const afterLogoutB = await requestJson(baseUrl, "/api/account/status", { token: tokenB });
    assert.equal(afterLogoutA.payload.accountControl.account.status, "guest");
    assert.equal(afterLogoutB.payload.accountControl.account.accountId, accountB);

    console.log(JSON.stringify({
      ok: true,
      checks: {
        accountAResolvedOnlyToA: true,
        accountBResolvedOnlyToB: true,
        guestSawNoCustomerData: true,
        ambiguousCookiesRejected: true,
        publicOperatorLoginBlocked: true,
        sharedCookieHardened: true,
        logoutARevokedOnlyA: true,
      },
    }, null, 2));
  } finally {
    await stopChild(child);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
