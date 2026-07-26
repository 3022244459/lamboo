#!/usr/bin/env node
"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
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
      listener.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

async function waitForServer(baseUrl, child, output) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Integration server exited early\n${output.join("")}`);
    try {
      const response = await fetch(`${baseUrl}/api/health/live`);
      if (response.ok) return;
    } catch {
      // The server is still binding.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Integration server did not become ready\n${output.join("")}`);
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

async function closeServer(server) {
  if (!server) return;
  await new Promise((resolve) => server.close(resolve));
}

async function requestJson(baseUrl, pathname, options = {}) {
  const headers = {
    Host: "app.lamboo.work",
    "X-Forwarded-Host": "app.lamboo.work",
    "X-Forwarded-Proto": "https",
    ...(options.token ? { Cookie: `lamboo_session=${encodeURIComponent(options.token)}` } : {}),
    ...(options.headers || {}),
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined
      ? undefined
      : typeof options.body === "string"
        ? options.body
        : JSON.stringify(options.body),
    redirect: "manual",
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

function accountWorkspace(accountControl) {
  const account = accountControl.account;
  return {
    tenant: { name: account.workspaceName },
    profile: {
      ownerName: account.displayName,
      companyName: account.workspaceName,
      contactEmail: account.email,
      integrations: {},
    },
    accountControl: deepClone(accountControl),
    missions: [],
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
    integrationConnectionSessions: [],
    customerService: {
      emptyWorkspace: true,
      stores: [],
      conversations: [],
      messages: [],
      channels: [],
      connectionSessions: [],
    },
  };
}

function collectSecretRefs(value, result = []) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectSecretRefs(item, result));
    return result;
  }
  if (!value || typeof value !== "object") return result;
  if (value.__lambooSecretRef === true && value.id) {
    result.push(value.id);
    return result;
  }
  Object.values(value).forEach((child) => collectSecretRefs(child, result));
  return result;
}

async function main() {
  const projectRoot = path.resolve(__dirname, "..");
  const clientSource = fs.readFileSync(path.join(projectRoot, "public", "app.js"), "utf8");
  assert.match(clientSource, /data-integration-connect-start=/);
  assert.match(clientSource, /data-detail-id="integration:\$\{escapeHtml\(skillId\)\}:advanced"/);
  assert.match(clientSource, /只绑定当前 lamboo 账号与工作区/);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-integration-connection-"));
  const authSecret = `integration-${crypto.randomBytes(24).toString("hex")}`;
  const tokenA = `session-a-${crypto.randomBytes(24).toString("base64url")}`;
  const tokenB = `session-b-${crypto.randomBytes(24).toString("base64url")}`;
  const apiKeyA = `composio-a-${crypto.randomBytes(18).toString("hex")}`;
  const apiKeyB = `composio-b-${crypto.randomBytes(18).toString("hex")}`;
  const oauthAccessToken = `google-access-${crypto.randomBytes(18).toString("hex")}`;
  const oauthRefreshToken = `google-refresh-${crypto.randomBytes(18).toString("hex")}`;
  const port = await availablePort();
  const oauthPort = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const oauthBaseUrl = `http://127.0.0.1:${oauthPort}`;
  const oauthServer = http.createServer((req, res) => {
    if (req.url === "/token" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        access_token: oauthAccessToken,
        refresh_token: oauthRefreshToken,
        expires_in: 3600,
      }));
      return;
    }
    if (req.url === "/userinfo" && req.method === "GET" && req.headers.authorization === `Bearer ${oauthAccessToken}`) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        sub: "google-owner-a",
        email: "owner-a@workspace.test",
        name: "Owner A",
      }));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
  await new Promise((resolve, reject) => {
    oauthServer.once("error", reject);
    oauthServer.listen(oauthPort, "127.0.0.1", resolve);
  });

  const runtimeEnv = {
    ...process.env,
    APP_AUTH_SECRET: authSecret,
    AI_PROVIDER: "mock",
    CUSTOMER_SERVICE_STORAGE: "json",
    HOST: "127.0.0.1",
    PORT: String(port),
    LAMBOO_DATA_DIR: tempRoot,
    LAMBOO_RUNTIME_STATE_DIR: tempRoot,
    LAMBOO_RUNTIME_DATA_FILE: path.join(tempRoot, "workflow-data.json"),
    WORKFLOW_POSTGRES_URL: "",
    CLOUD_CONTROL_PLANE_URL: "",
    LAMBOO_GOOGLE_OAUTH_CLIENT_ID: "google-integration-client",
    LAMBOO_GOOGLE_OAUTH_CLIENT_SECRET: "google-integration-secret",
    LAMBOO_GOOGLE_OAUTH_AUTHORIZE_URL: `${oauthBaseUrl}/authorize`,
    LAMBOO_GOOGLE_OAUTH_TOKEN_URL: `${oauthBaseUrl}/token`,
    LAMBOO_GOOGLE_OAUTH_RESOURCE_URL: `${oauthBaseUrl}/userinfo`,
    LAMBOO_GOOGLE_OAUTH_REDIRECT_URI: `${baseUrl}/api/integrations/connections/oauth/callback/google_workspace`,
  };
  Object.assign(process.env, runtimeEnv);
  const runtime = require("../server");
  const { loginAccount } = require("../packages/account-control");
  const rootData = runtime.loadData();
  rootData.adminControl = { users: [], subscriptions: [], auditEvents: [] };
  rootData.accountWorkspaces = {};

  const createAccount = (accountId, email, displayName, workspaceName, token) => {
    loginAccount(rootData, {
      accountId,
      email,
      displayName,
      workspaceName,
      loginMethod: "integration_connection_regression",
      sessionHash: sessionHash(token, authSecret),
      plan: "free",
    }, { env: runtimeEnv });
    const control = deepClone(rootData.accountControl);
    runtime.upsertEmailLoginUser(rootData, email, null, { accountControl: control });
    rootData.accountWorkspaces[accountId] = accountWorkspace(control);
  };
  createAccount("acct_integration_a", "owner-a@workspace.test", "Owner A", "Workspace A", tokenA);
  createAccount("acct_integration_b", "owner-b@workspace.test", "Owner B", "Workspace B", tokenB);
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

    const startA = await requestJson(baseUrl, "/api/integrations/connections/start", {
      method: "POST",
      token: tokenA,
      body: {
        skillId: "composio_external_apps",
        accountId: "acct_integration_b",
        workspaceId: "acct_integration_b",
      },
    });
    assert.equal(startA.response.status, 201, startA.text);
    assert.equal(startA.payload.session.strategy, "guided_setup");
    assert.equal(startA.payload.session.status, "guided_setup");
    assert.doesNotMatch(startA.text, /"binding":/);
    const sessionA = startA.payload.session.id;

    const beforeB = await requestJson(baseUrl, "/api/skills/composio_external_apps/test", {
      method: "POST",
      token: tokenB,
      body: { mode: "real" },
    });
    assert.equal(beforeB.response.status, 200, beforeB.text);
    assert.equal(beforeB.payload.toolRun.status, "blocked");

    const crossRead = await requestJson(baseUrl, `/api/integrations/connections/${encodeURIComponent(sessionA)}`, {
      token: tokenB,
    });
    assert.equal(crossRead.response.status, 404);
    assert.equal(crossRead.payload.code, "INTEGRATION_CONNECTION_NOT_FOUND");

    const crossWrite = await requestJson(baseUrl, `/api/integrations/connections/${encodeURIComponent(sessionA)}/configuration`, {
      method: "PATCH",
      token: tokenB,
      body: { apiKey: apiKeyB },
    });
    assert.equal(crossWrite.response.status, 404);
    assert.equal(crossWrite.payload.code, "INTEGRATION_CONNECTION_NOT_FOUND");

    const configureA = await requestJson(baseUrl, `/api/integrations/connections/${encodeURIComponent(sessionA)}/configuration`, {
      method: "PATCH",
      token: tokenA,
      body: {
        apiKey: apiKeyA,
        accountLabel: "Owner A Composio",
        workspaceId: "acct_integration_b",
        tenantAccountId: "acct_integration_b",
      },
    });
    assert.equal(configureA.response.status, 200, configureA.text);
    assert.equal(configureA.payload.session.status, "select_resource");
    assert.equal(configureA.payload.session.resources.length, 1);
    assert.doesNotMatch(configureA.text, new RegExp(apiKeyA));
    const resourceA = configureA.payload.session.resources[0].id;

    const stateA = await requestJson(baseUrl, "/api/state", { token: tokenA });
    const stateB = await requestJson(baseUrl, "/api/state", { token: tokenB });
    assert.equal(stateA.payload.profile.integrations.composio_external_apps.apiKey, "<configured>");
    assert(!stateB.payload.profile.integrations.composio_external_apps);
    assert.doesNotMatch(stateA.text, new RegExp(apiKeyA));
    assert.doesNotMatch(stateB.text, new RegExp(apiKeyA));

    const selectA = await requestJson(baseUrl, `/api/integrations/connections/${encodeURIComponent(sessionA)}/resources`, {
      method: "POST",
      token: tokenA,
      body: { resourceIds: [resourceA] },
    });
    assert.equal(selectA.response.status, 200, selectA.text);
    const verifyA = await requestJson(baseUrl, `/api/integrations/connections/${encodeURIComponent(sessionA)}/verify`, {
      method: "POST",
      token: tokenA,
      body: {},
    });
    assert.equal(verifyA.response.status, 200, verifyA.text);
    assert.equal(verifyA.payload.session.status, "connected");

    const stillBeforeB = await requestJson(baseUrl, "/api/skills/composio_external_apps/test", {
      method: "POST",
      token: tokenB,
      body: { mode: "real" },
    });
    assert.equal(stillBeforeB.payload.toolRun.status, "blocked", "Owner B must not inherit Owner A's plugin authorization");

    const startB = await requestJson(baseUrl, "/api/integrations/connections/start", {
      method: "POST",
      token: tokenB,
      body: { skillId: "composio_external_apps" },
    });
    assert.equal(startB.response.status, 201, startB.text);
    const sessionB = startB.payload.session.id;
    const configureB = await requestJson(baseUrl, `/api/integrations/connections/${encodeURIComponent(sessionB)}/configuration`, {
      method: "PATCH",
      token: tokenB,
      body: { apiKey: apiKeyB, accountLabel: "Owner B Composio" },
    });
    assert.equal(configureB.response.status, 200, configureB.text);
    assert.doesNotMatch(configureB.text, new RegExp(apiKeyB));

    const googleStart = await requestJson(baseUrl, "/api/integrations/connections/start", {
      method: "POST",
      token: tokenA,
      body: { skillId: "google_workspace" },
    });
    assert.equal(googleStart.response.status, 201, googleStart.text);
    assert.equal(googleStart.payload.session.strategy, "official_oauth");
    const authorizationUrl = new URL(googleStart.payload.session.authorizationUrl);
    assert.equal(authorizationUrl.origin, oauthBaseUrl);
    const oauthState = authorizationUrl.searchParams.get("state");
    assert(oauthState);

    const crossCallback = await requestJson(
      baseUrl,
      `/api/integrations/connections/oauth/callback/google_workspace?code=wrong-account&state=${encodeURIComponent(oauthState)}`,
      { token: tokenB },
    );
    assert.equal(crossCallback.response.status, 403);
    assert.equal(crossCallback.payload.code, "INTEGRATION_AUTH_TENANT_MISMATCH");

    const callback = await requestJson(
      baseUrl,
      `/api/integrations/connections/oauth/callback/google_workspace?code=authorized&state=${encodeURIComponent(oauthState)}`,
      { token: tokenA },
    );
    assert.equal(callback.response.status, 302, callback.text);
    assert.match(String(callback.response.headers.get("location") || ""), /integrationConnection=/);

    const replay = await requestJson(
      baseUrl,
      `/api/integrations/connections/oauth/callback/google_workspace?code=replay&state=${encodeURIComponent(oauthState)}`,
      { token: tokenA },
    );
    assert.equal(replay.response.status, 409);
    assert.equal(replay.payload.code, "INTEGRATION_AUTH_STATE_ALREADY_USED");

    const googleSession = await requestJson(
      baseUrl,
      `/api/integrations/connections/${encodeURIComponent(googleStart.payload.session.id)}`,
      { token: tokenA },
    );
    assert.equal(googleSession.response.status, 200, googleSession.text);
    assert.equal(googleSession.payload.session.status, "select_resource");
    assert.equal(googleSession.payload.session.resources[0].name, "owner-a@workspace.test");
    assert.doesNotMatch(googleSession.text, new RegExp(oauthAccessToken));
    assert.doesNotMatch(googleSession.text, new RegExp(oauthRefreshToken));

    const persisted = JSON.parse(fs.readFileSync(path.join(tempRoot, "workflow-data.json"), "utf8"));
    const refsA = collectSecretRefs(persisted.accountWorkspaces.acct_integration_a);
    const refsB = collectSecretRefs(persisted.accountWorkspaces.acct_integration_b);
    assert(refsA.length >= 3, "Owner A should have isolated encrypted plugin and OAuth references");
    assert(refsB.length >= 1, "Owner B should have its own encrypted plugin reference");
    assert.equal(refsA.some((ref) => refsB.includes(ref)), false, "Different account secrets must never share vault references");
    const persistedText = JSON.stringify(persisted);
    assert.doesNotMatch(persistedText, new RegExp(apiKeyA));
    assert.doesNotMatch(persistedText, new RegExp(apiKeyB));
    assert.doesNotMatch(persistedText, new RegExp(oauthAccessToken));
    assert.doesNotMatch(persistedText, new RegExp(oauthRefreshToken));

    console.log(JSON.stringify({
      ok: true,
      guidedConnection: true,
      officialOAuthConnection: true,
      accountWorkspaceIsolation: true,
      crossTenantReadBlocked: true,
      crossTenantWriteBlocked: true,
      crossTenantOAuthBlocked: true,
      oauthStateOneTimeUse: true,
      browserSecretRedaction: true,
      accountScopedVaultReferences: true,
      frontendCannotOverrideTenant: true,
    }, null, 2));
  } finally {
    await stopChild(child);
    await closeServer(oauthServer);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
