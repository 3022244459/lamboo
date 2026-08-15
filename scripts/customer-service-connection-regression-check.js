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
    if (child.exitCode !== null) throw new Error(`Connection server exited early\n${output.join("")}`);
    try {
      const response = await fetch(`${baseUrl}/api/health/live`);
      if (response.ok) return;
    } catch {
      // The server is still binding.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Connection server did not become ready\n${output.join("")}`);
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

function accountWorkspace(accountControl, marker) {
  const account = accountControl.account;
  const timestamp = new Date().toISOString();
  return {
    tenant: { name: account.workspaceName },
    profile: {
      ownerName: account.displayName,
      companyName: account.workspaceName,
      contactEmail: account.email,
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
    customerService: {
      emptyWorkspace: true,
      stores: [
        {
          id: `${marker}_wechat_store`,
          platform: "wechat",
          platformName: "企业微信 / 微信客服",
          name: `${marker} 企业微信客服`,
          externalStoreId: "",
          online: false,
          aiMode: "off",
          aiOn: false,
          conversations: 0,
          status: "needs_auth",
          updatedAt: timestamp,
        },
        {
          id: `${marker}_douyin_store`,
          platform: "douyin",
          platformName: "抖音 / 抖店",
          name: `${marker} 抖音店`,
          externalStoreId: "",
          online: false,
          aiMode: "off",
          aiOn: false,
          conversations: 0,
          status: "needs_auth",
          updatedAt: timestamp,
        },
      ],
      conversations: [],
      messages: [],
      channels: [],
      connectionSessions: [],
    },
  };
}

async function main() {
  const projectRoot = path.resolve(__dirname, "..");
  const clientSource = fs.readFileSync(path.join(projectRoot, "public", "app.js"), "utf8");
  assert.match(
    clientSource,
    /<details class="cs-connect-advanced" data-detail-id="customer-service-channel:\$\{escapeHtml\(platform\)\}:advanced">/,
    "高级手动接入必须声明稳定 data-detail-id，才能在实时状态轮询重绘后保留展开状态",
  );
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-cs-connection-"));
  const authSecret = `connection-${crypto.randomBytes(24).toString("hex")}`;
  const tokenA = `session-a-${crypto.randomBytes(24).toString("base64url")}`;
  const tokenB = `session-b-${crypto.randomBytes(24).toString("base64url")}`;
  const port = await availablePort();
  const oauthPort = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const oauthBaseUrl = `http://127.0.0.1:${oauthPort}`;
  const oauthServer = http.createServer((req, res) => {
    if (req.url === "/token" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        access_token: "oauth-regression-access-token",
        refresh_token: "oauth-regression-refresh-token",
        expires_in: 3600,
      }));
      return;
    }
    if (req.url === "/stores" && req.method === "GET" && req.headers.authorization === "Bearer oauth-regression-access-token") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        stores: [
          { id: "taobao-remote-a", name: "淘宝授权店 A" },
          { id: "taobao-remote-b", name: "淘宝授权店 B" },
        ],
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
    LAMBOO_PUBLIC_APP_URL: "https://app.lamboo.work",
    WORKFLOW_POSTGRES_URL: "",
    CLOUD_CONTROL_PLANE_URL: "",
    LAMBOO_CS_TAOBAO_OAUTH_CLIENT_ID: "taobao-regression-client",
    LAMBOO_CS_TAOBAO_OAUTH_CLIENT_SECRET: "taobao-regression-secret",
    LAMBOO_CS_TAOBAO_OAUTH_AUTHORIZE_URL: `${oauthBaseUrl}/authorize`,
    LAMBOO_CS_TAOBAO_OAUTH_TOKEN_URL: `${oauthBaseUrl}/token`,
    LAMBOO_CS_TAOBAO_OAUTH_REDIRECT_URI: `${baseUrl}/api/customer-service/connections/oauth/callback/taobao`,
    LAMBOO_CS_TAOBAO_OAUTH_STORES_URL: `${oauthBaseUrl}/stores`,
  };
  Object.assign(process.env, runtimeEnv);
  const runtime = require("../server");
  const { loginAccount } = require("../packages/account-control");
  const rootData = runtime.loadData();
  rootData.adminControl = { users: [], subscriptions: [], auditEvents: [] };
  rootData.accountWorkspaces = {};

  const createAccount = (accountId, email, displayName, workspaceName, token, marker) => {
    loginAccount(rootData, {
      accountId,
      email,
      displayName,
      workspaceName,
      loginMethod: "connection_regression",
      sessionHash: sessionHash(token, authSecret),
      plan: "free",
    }, { env: runtimeEnv });
    const control = deepClone(rootData.accountControl);
    runtime.upsertEmailLoginUser(rootData, email, null, { accountControl: control });
    rootData.accountWorkspaces[accountId] = accountWorkspace(control, marker);
  };
  createAccount("acct_connection_a", "owner-a@connection.test", "Owner A", "Workspace A", tokenA, "A");
  createAccount("acct_connection_b", "owner-b@connection.test", "Owner B", "Workspace B", tokenB, "B");
  rootData.accountWorkspaces.acct_connection_b.customerService.stores = [];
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

    const wechatStart = await requestJson(baseUrl, "/api/customer-service/connections/start", {
      method: "POST",
      token: tokenA,
      body: { platform: "wechat", storeId: "A_wechat_store" },
    });
    assert.equal(wechatStart.response.status, 201);
    assert.equal(wechatStart.payload.session.strategy, "guided_setup");
    assert.equal(wechatStart.payload.session.status, "guided_setup");
    assert.equal(wechatStart.payload.credentials.token.length, 24);
    assert.equal(wechatStart.payload.credentials.encodingAesKey.length, 43);
    assert.match(wechatStart.payload.session.callbackUrl, /^https:\/\/app\.lamboo\.work\/api\/customer-service\/wecom\/callback\?storeId=A_wechat_store$/);
    const wechatSessionId = wechatStart.payload.session.id;

    const stateA = await requestJson(baseUrl, "/api/state", { token: tokenA });
    assert.equal(stateA.response.status, 200);
    assert.match(stateA.text, new RegExp(wechatSessionId));
    assert.doesNotMatch(stateA.text, /"binding":/);
    assert.doesNotMatch(stateA.text, new RegExp(wechatStart.payload.credentials.token));
    assert.doesNotMatch(stateA.text, new RegExp(wechatStart.payload.credentials.encodingAesKey));

    const crossTenantRead = await requestJson(baseUrl, `/api/customer-service/connections/${encodeURIComponent(wechatSessionId)}`, {
      token: tokenB,
    });
    assert.equal(crossTenantRead.response.status, 404);
    assert.equal(crossTenantRead.payload.code, "CUSTOMER_SERVICE_CONNECTION_NOT_FOUND");

    const emptyWorkspaceStart = await requestJson(baseUrl, "/api/customer-service/connections/start", {
      method: "POST",
      token: tokenB,
      body: { platform: "douyin" },
    });
    assert.equal(emptyWorkspaceStart.response.status, 201);
    assert.equal(emptyWorkspaceStart.payload.session.stores.length, 0);
    const emptyWorkspaceVerify = await requestJson(
      baseUrl,
      `/api/customer-service/connections/${encodeURIComponent(emptyWorkspaceStart.payload.session.id)}/verify`,
      {
        method: "POST",
        token: tokenB,
        body: { configuration: { storeName: "新客户官方店" } },
      },
    );
    assert.equal(emptyWorkspaceVerify.response.status, 200, emptyWorkspaceVerify.text);
    assert.equal(emptyWorkspaceVerify.payload.session.status, "waiting_platform");
    assert.equal(emptyWorkspaceVerify.payload.session.stores.length, 1);
    assert.equal(emptyWorkspaceVerify.payload.session.stores[0].name, "新客户官方店");
    assert.equal(emptyWorkspaceVerify.payload.session.selectedStoreIds.length, 1);

    const wechatVerify = await requestJson(baseUrl, `/api/customer-service/connections/${encodeURIComponent(wechatSessionId)}/verify`, {
      method: "POST",
      token: tokenA,
      body: { configuration: { storeId: "A_wechat_store", corpId: "ww_connection_a" } },
    });
    assert.equal(wechatVerify.response.status, 200, wechatVerify.text);
    assert.equal(wechatVerify.payload.session.status, "waiting_platform");
    assert.equal(wechatVerify.payload.session.verification.localConfigReady, true);
    assert.equal(wechatVerify.payload.session.verification.platformVerified, false);

    const douyinStart = await requestJson(baseUrl, "/api/customer-service/connections/start", {
      method: "POST",
      token: tokenA,
      body: { platform: "douyin", storeId: "A_douyin_store" },
    });
    assert.equal(douyinStart.response.status, 201);
    assert.equal(douyinStart.payload.session.strategy, "guided_setup");
    assert.equal(douyinStart.payload.credentials.secret.length, 64);
    const douyinSessionId = douyinStart.payload.session.id;

    const preHandshake = await requestJson(baseUrl, `/api/customer-service/connections/${encodeURIComponent(douyinSessionId)}/verify`, {
      method: "POST",
      token: tokenA,
      body: {},
    });
    assert.equal(preHandshake.response.status, 200);
    assert.equal(preHandshake.payload.session.status, "waiting_platform");
    assert.equal(preHandshake.payload.session.verification.platformVerified, false);

    const webhookBody = JSON.stringify({
      eventType: "message.received",
      storeId: "A_douyin_store",
      externalConversationId: "connection-regression-conversation",
      externalCustomerId: "connection-regression-customer",
      externalMessageId: "connection-regression-message",
      customerName: "连接验收客户",
      text: "请问订单什么时候发货？",
    });
    const signature = crypto.createHmac("sha256", douyinStart.payload.credentials.secret).update(webhookBody).digest("hex");
    const webhook = await requestJson(baseUrl, "/api/customer-service/webhooks/douyin", {
      method: "POST",
      token: tokenA,
      headers: {
        "Content-Type": "application/json",
        "X-Lamboo-Signature": signature,
      },
      body: webhookBody,
    });
    assert.equal(webhook.response.status, 202);

    const postHandshake = await requestJson(baseUrl, `/api/customer-service/connections/${encodeURIComponent(douyinSessionId)}/verify`, {
      method: "POST",
      token: tokenA,
      body: {},
    });
    assert.equal(postHandshake.response.status, 200);
    assert.equal(postHandshake.payload.session.status, "connected");
    assert.equal(postHandshake.payload.session.verification.platformVerified, true);

    const taobaoStart = await requestJson(baseUrl, "/api/customer-service/connections/start", {
      method: "POST",
      token: tokenA,
      body: { platform: "taobao" },
    });
    assert.equal(taobaoStart.response.status, 201);
    assert.equal(taobaoStart.payload.session.strategy, "official_oauth");
    assert.equal(taobaoStart.payload.session.status, "awaiting_authorization");
    const authorizationUrl = new URL(taobaoStart.payload.session.authorizationUrl);
    assert.equal(authorizationUrl.origin, oauthBaseUrl);
    assert.equal(authorizationUrl.searchParams.get("client_id"), "taobao-regression-client");
    const oauthState = authorizationUrl.searchParams.get("state");
    assert(oauthState);

    const crossTenantCallback = await requestJson(
      baseUrl,
      `/api/customer-service/connections/oauth/callback/taobao?code=wrong-account&state=${encodeURIComponent(oauthState)}`,
      { token: tokenB },
    );
    assert.equal(crossTenantCallback.response.status, 403);
    assert.equal(crossTenantCallback.payload.code, "CUSTOMER_SERVICE_AUTH_TENANT_MISMATCH");

    const oauthCallback = await requestJson(
      baseUrl,
      `/api/customer-service/connections/oauth/callback/taobao?code=authorized&state=${encodeURIComponent(oauthState)}`,
      { token: tokenA },
    );
    assert.equal(oauthCallback.response.status, 302);
    assert.match(String(oauthCallback.response.headers.get("location") || ""), /csConnection=/);

    const taobaoSession = await requestJson(
      baseUrl,
      `/api/customer-service/connections/${encodeURIComponent(taobaoStart.payload.session.id)}`,
      { token: tokenA },
    );
    assert.equal(taobaoSession.response.status, 200);
    assert.equal(taobaoSession.payload.session.status, "select_store");
    assert.equal(taobaoSession.payload.session.stores.length, 2);

    const oauthReplay = await requestJson(
      baseUrl,
      `/api/customer-service/connections/oauth/callback/taobao?code=replay&state=${encodeURIComponent(oauthState)}`,
      { token: tokenA },
    );
    assert.equal(oauthReplay.response.status, 409);
    assert.equal(oauthReplay.payload.code, "CUSTOMER_SERVICE_AUTH_STATE_ALREADY_USED");

    const taobaoSelect = await requestJson(
      baseUrl,
      `/api/customer-service/connections/${encodeURIComponent(taobaoStart.payload.session.id)}/stores`,
      {
        method: "POST",
        token: tokenA,
        body: { storeIds: [taobaoSession.payload.session.stores[0].id] },
      },
    );
    assert.equal(taobaoSelect.response.status, 200);
    assert.equal(taobaoSelect.payload.session.status, "connected");

    console.log(JSON.stringify({
      ok: true,
      guidedConnection: true,
      officialOAuthConnection: true,
      accountIsolation: true,
      oauthStateOneTimeUse: true,
      oneTimeSecretRedaction: true,
      emptyWorkspaceConnection: true,
      preHandshakeStatus: preHandshake.payload.session.status,
      postHandshakeStatus: postHandshake.payload.session.status,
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
