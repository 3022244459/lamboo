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
  const serverSource = fs.readFileSync(path.join(projectRoot, "server.js"), "utf8");
  const officeVisualSource = fs.readFileSync(path.join(projectRoot, "scripts", "organization-office-visual-check.js"), "utf8");
  assert.match(clientSource, /data-integration-connect-start=/);
  assert.match(clientSource, /authorizationLink\.click\(\)/, "ready OAuth providers must jump directly to the official authorization page through a real same-page link");
  assert.match(clientSource, /integrationConnectionError/, "OAuth callback failures must return to the product instead of exposing raw API JSON");
  assert.match(clientSource, /pack = pack && typeof pack === "object" \? pack : \{\};/, "OAuth restore must tolerate an unavailable Industry Pack while state refresh is in flight");
  assert.match(serverSource, /fetchIntegrationOAuthResponse/, "OAuth token and profile requests must tolerate transient network failures");
  assert.match(serverSource, /normalizeSkillId\(skill\.id\) === "google_workspace"/, "Google Workspace must not be ready before a real provider preflight");
  assert.match(clientSource, /getIntegrationConnectionSessionForManagement/, "connected plugins must reopen their existing connection session for management");
  assert.match(clientSource, /if \(integrationPlugin && !integrationPlugin\.systemFoundation && !integrationPlugin\.ready\)/, "only unconnected Integration Center plugins may start a new connection transaction in one click");
  assert.match(clientSource, /plugin\.ready[\s\S]*?getIntegrationConnectionSessionForManagement\(skillId\)/, "the Manage action must show existing connection details instead of restarting OAuth");
  assert.match(clientSource, /这不是你的账号问题，也不需要你提供 Token/, "missing platform OAuth must not be presented as a customer credential problem");
  assert.match(clientSource, /void startIntegrationConnection\(skillId\)/, "Plugin Marketplace connect must start the connection transaction in one click");
  assert.match(clientSource, /step === "provider_setup" \|\| session\.strategy === "oauth_admin_setup"/, "provider setup must not fake three completed customer authorization steps");
  assert.match(clientSource, /data-detail-id="integration:\$\{escapeHtml\(skillId\)\}:advanced"/);
  assert.match(clientSource, /只绑定当前 lamboo 账号与工作区/);
  assert.match(clientSource, /skillModule\("vercel_runtime"/);
  assert.match(clientSource, /name: "Vercel Deployment"/);
  assert.match(clientSource, /handleMissionCredentialReply/);
  assert(clientSource.includes('setupUrl: "https://vercel.com/account/tokens"'), "Vercel must expose a real configuration entry");
  assert(clientSource.includes('vercel_runtime: /\\bvcp_[A-Za-z0-9_-]{20,}\\b/'), "Vercel vcp_ tokens must be recognized before CEO planning");
  assert(clientSource.includes('stage: "configuring"'), "credential submission must expose a configuring state");
  assert(clientSource.includes('stage: "deploying"'), "same-Mission continuation must expose a deploying state");
  assert(clientSource.includes("await runMissionSequentially(mission.id)"), "credential setup must continue the exact same Mission id");
  assert(serverSource.includes('status: resumeReady ? "ready_to_resume" : "reverified"'), "server must preserve an auditable same-Mission resume state");
  assert.doesNotMatch(clientSource, /正在判断目标(?:与|和本次)任务边界/);
  assert.doesNotMatch(serverSource, /正在判断目标(?:与|和本次)任务边界/);
  assert.doesNotMatch(officeVisualSource, /正在判断目标(?:与|和本次)任务边界/);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-integration-connection-"));
  const authSecret = `integration-${crypto.randomBytes(24).toString("hex")}`;
  const tokenA = `session-a-${crypto.randomBytes(24).toString("base64url")}`;
  const tokenB = `session-b-${crypto.randomBytes(24).toString("base64url")}`;
  const vercelTokenA = `vcp_${crypto.randomBytes(24).toString("base64url")}`;
  const apiKeyA = `composio-a-${crypto.randomBytes(18).toString("hex")}`;
  const apiKeyB = `composio-b-${crypto.randomBytes(18).toString("hex")}`;
  const oauthAccessToken = `google-access-${crypto.randomBytes(18).toString("hex")}`;
  const oauthRefreshToken = `google-refresh-${crypto.randomBytes(18).toString("hex")}`;
  let oauthTokenAttempts = 0;
  let gmailProfileAttempts = 0;
  const port = await availablePort();
  const oauthPort = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const oauthBaseUrl = `http://127.0.0.1:${oauthPort}`;
  const oauthServer = http.createServer((req, res) => {
    if (req.url === "/v2/user" && req.method === "GET" && req.headers.authorization === `Bearer ${vercelTokenA}`) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ user: { id: "vercel-owner-a", username: "owner-a" } }));
      return;
    }
    if (req.url === "/token" && req.method === "POST") {
      oauthTokenAttempts += 1;
      if (oauthTokenAttempts === 1) {
        req.socket.destroy();
        return;
      }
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
    if (req.url === "/gmail/v1/users/me/profile" && req.method === "GET" && req.headers.authorization === `Bearer ${oauthAccessToken}`) {
      gmailProfileAttempts += 1;
      if (gmailProfileAttempts === 1) {
        req.socket.destroy();
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        emailAddress: "owner-a@workspace.test",
        messagesTotal: 12,
        threadsTotal: 7,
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
    GOOGLE_GMAIL_API_BASE_URL: oauthBaseUrl,
    VERCEL_API_BASE_URL: oauthBaseUrl,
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
  rootData.accountWorkspaces.acct_integration_a.missions.push({
    id: "mission_vercel_credential",
    title: "发布投票网页",
    founderInput: "把已经完成的投票网页发布到 Vercel",
    goal: "发布投票网页",
    status: "blocked",
    missionPlan: {
      id: "plan_vercel_credential",
      missionTitle: "发布投票网页",
      missionType: "app_deployment",
      understanding: "把已经完成的投票网页发布到 Vercel",
      shouldCreateNewMission: false,
      requiresUserInput: false,
      requiredCapabilities: ["vercel_runtime", "artifact_validation"],
      requiredTools: ["vercel_runtime"],
      requiredPermissions: [],
      blockingConfig: [],
      tasks: [{
        id: "task_deploy_vercel",
        stageKey: "code",
        worker: "Code Agent",
        agent: "Code Agent",
        goal: "将已验收的投票网页发布到 Vercel",
        requiredCapabilities: ["vercel_runtime"],
        requiredTools: ["vercel_runtime"],
        expectedOutput: "经过可达性检查的公网地址",
        acceptanceCriteria: ["公网地址可以访问", "原 Mission 保留部署记录"],
        executionProtocol: "universal-agent.v1",
        outputContract: { type: "web_app", artifactRequired: true, formats: ["url"] },
        acceptanceContract: { criteria: ["公网地址可以访问"], reviewerCapabilities: ["artifact_validation"] },
      }, {
        id: "task_verify_vercel",
        stageKey: "qa",
        worker: "QA Agent",
        agent: "QA Agent",
        goal: "独立检查公网地址、投票交互和部署记录",
        requiredCapabilities: ["artifact_validation"],
        requiredTools: [],
        dependsOn: ["task_deploy_vercel"],
        expectedOutput: "部署验收报告",
        acceptanceCriteria: ["公网地址可以访问", "验收结论有证据"],
        executionProtocol: "universal-agent.v1",
        outputContract: { type: "qa_report", artifactRequired: true, formats: ["json"] },
        acceptanceContract: { criteria: ["验收结论有证据"] },
      }],
      deliverables: [{
        id: "public_app",
        type: "web_app",
        title: "投票网页公网地址",
        ownerVisibleResult: "可分享的 Vercel 链接",
        channel: "public",
        deploymentTarget: "vercel_runtime",
        producerWorkPackageId: "task_deploy_vercel",
        status: "planned",
      }],
      verification: {
        status: "blocked",
        issues: [{
          code: "DEPLOYMENT_PROVIDER_CONFIG_REQUIRED",
          severity: "blocking",
          target: "vercel_runtime",
          message: "Vercel needs configuration",
        }],
      },
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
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

    const crossMissionCredential = await requestJson(baseUrl, "/api/missions/mission_vercel_credential/integration-credential", {
      method: "POST",
      token: tokenB,
      body: { skillId: "vercel_runtime", field: "accessToken", credential: apiKeyB },
    });
    assert.equal(crossMissionCredential.response.status, 404, crossMissionCredential.text);

    const missionCredential = await requestJson(baseUrl, "/api/missions/mission_vercel_credential/integration-credential", {
      method: "POST",
      token: tokenA,
      body: { skillId: "vercel_runtime", field: "accessToken", credential: vercelTokenA },
    });
    assert.equal(missionCredential.response.status, 200, missionCredential.text);
    assert.equal(missionCredential.payload.connected, true);
    assert.equal(
      missionCredential.payload.resumeReady,
      true,
      `valid Vercel credentials must make the original Mission ready to resume: ${JSON.stringify(missionCredential.payload.verification || {})}`,
    );
    assert.equal(missionCredential.payload.mission.id, "mission_vercel_credential", "credential setup must not create or switch to another Mission");
    assert.equal(missionCredential.payload.mission.status, "queued");
    assert.equal(missionCredential.payload.mission.integrationResume.status, "ready_to_resume");
    assert.equal(missionCredential.payload.mission.integrationResume.continuedOriginalMission, false);
    assert.equal(missionCredential.payload.toolRun.output.connectionVerified, true);
    assert.doesNotMatch(missionCredential.text, new RegExp(vercelTokenA));
    assert.equal(missionCredential.payload.state.profile.integrations.vercel_runtime.accessToken, "<configured>");

    const disallowedMissionCredentialField = await requestJson(baseUrl, "/api/missions/mission_vercel_credential/integration-credential", {
      method: "POST",
      token: tokenA,
      body: { skillId: "vercel_runtime", field: "accountLabel", credential: apiKeyA },
    });
    assert.equal(disallowedMissionCredentialField.response.status, 400);
    assert.equal(disallowedMissionCredentialField.payload.code, "MISSION_INTEGRATION_CREDENTIAL_FIELD_NOT_ALLOWED");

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
    assert.equal(oauthTokenAttempts, 2, "OAuth token exchange must retry one transient network failure in place");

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

    const googleStateBeforeVerification = await requestJson(baseUrl, "/api/state", { token: tokenA });
    const googleCapabilityBeforeVerification = googleStateBeforeVerification.payload.skillCapabilities
      .find((item) => item.id === "google_workspace");
    assert.equal(googleCapabilityBeforeVerification.status, "needs_config");
    assert.equal(googleCapabilityBeforeVerification.configured, false, "OAuth token storage alone must not make Google Workspace ready");
    assert.equal(googleCapabilityBeforeVerification.productionStatus, "needs_config");

    const googleResourceId = googleSession.payload.session.resources[0].id;
    const googleSelect = await requestJson(
      baseUrl,
      `/api/integrations/connections/${encodeURIComponent(googleStart.payload.session.id)}/resources`,
      {
        method: "POST",
        token: tokenA,
        body: { resourceIds: [googleResourceId] },
      },
    );
    assert.equal(googleSelect.response.status, 200, googleSelect.text);
    const googleVerify = await requestJson(
      baseUrl,
      `/api/integrations/connections/${encodeURIComponent(googleStart.payload.session.id)}/verify`,
      { method: "POST", token: tokenA, body: {} },
    );
    assert.equal(googleVerify.response.status, 200, googleVerify.text);
    assert.equal(googleVerify.payload.session.status, "connected");
    assert.equal(googleVerify.payload.result.connectionVerified, true);
    assert.equal(gmailProfileAttempts, 2, "Read-only Google provider preflight must retry one transient network failure in place");

    const googleStateAfterVerification = await requestJson(baseUrl, "/api/state", { token: tokenA });
    const googleCapabilityAfterVerification = googleStateAfterVerification.payload.skillCapabilities
      .find((item) => item.id === "google_workspace");
    assert.equal(googleCapabilityAfterVerification.status, "ready");

    const persisted = JSON.parse(fs.readFileSync(path.join(tempRoot, "workflow-data.json"), "utf8"));
    const refsA = collectSecretRefs(persisted.accountWorkspaces.acct_integration_a);
    const refsB = collectSecretRefs(persisted.accountWorkspaces.acct_integration_b);
    assert(refsA.length >= 3, "Owner A should have isolated encrypted plugin and OAuth references");
    assert(refsB.length >= 1, "Owner B should have its own encrypted plugin reference");
    assert.equal(refsA.some((ref) => refsB.includes(ref)), false, "Different account secrets must never share vault references");
    const persistedText = JSON.stringify(persisted);
    assert.doesNotMatch(persistedText, new RegExp(vercelTokenA));
    assert.doesNotMatch(persistedText, new RegExp(apiKeyA));
    assert.doesNotMatch(persistedText, new RegExp(apiKeyB));
    assert.doesNotMatch(persistedText, new RegExp(oauthAccessToken));
    assert.doesNotMatch(persistedText, new RegExp(oauthRefreshToken));

    console.log(JSON.stringify({
      ok: true,
      guidedConnection: true,
      officialOAuthConnection: true,
      oauthTransientNetworkRetry: true,
      providerPreflightTransientNetworkRetry: true,
      oauthFailureReturnsToProduct: true,
      accountWorkspaceIsolation: true,
      crossTenantReadBlocked: true,
      crossTenantWriteBlocked: true,
      crossTenantOAuthBlocked: true,
      oauthStateOneTimeUse: true,
      browserSecretRedaction: true,
      accountScopedVaultReferences: true,
      frontendCannotOverrideTenant: true,
      missionCredentialBypassesPlanner: true,
      vercelVcpTokenRecognized: true,
      sameMissionReadyToResume: true,
      configuringAndDeployingStatesVisible: true,
      vercelProviderVerifiedReadOnly: true,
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
