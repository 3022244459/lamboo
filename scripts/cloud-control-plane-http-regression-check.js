const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");

const tempDataPath = path.join(__dirname, "..", "data", "cloud-control-plane-http-test.json");
process.env.CLOUD_CONTROL_PLANE_DATA = tempDataPath;
process.env.CLOUD_AUTH_RETURN_CODE = "1";
process.env.APP_AUTH_SECRET = "http-regression-secret";
process.env.APP_DEVICE_LIMIT = "1";
process.env.ADMIN_TOKEN = "http-admin-token";
process.env.MODEL_GATEWAY_ADAPTER = "mock";
process.env.MODEL_GATEWAY_HIGH_COST_TOKEN_THRESHOLD = "1000";

const { handleCloudRequest, server } = require("../cloud-control-plane/server");
const {
  createBillingCheckout,
  defaultCloudData,
  requestLoginCode,
  verifyLoginCode,
} = require("../cloud-control-plane");
const { alipaySignParams } = require("../packages/billing-gateway");

function listen() {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

function close() {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function jsonFetch(baseUrl, pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const error = new Error(payload.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = payload.code;
    error.payload = payload;
    throw error;
  }
  return { response, payload };
}

async function textFetch(baseUrl, pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || "GET",
    headers: {
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(text || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return { response, text };
}

function directJsonRequest(pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const req = new Readable({
      read() {
        this.push(null);
      },
    });
    req.method = options.method || "GET";
    req.url = pathname;
    req.headers = options.headers || {};
    const res = {
      statusCode: 200,
      headers: {},
      writeHead(statusCode, headers = {}) {
        this.statusCode = statusCode;
        this.headers = headers;
      },
      end(body = "") {
        const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
        resolve({
          status: this.statusCode,
          headers: this.headers,
          payload: text ? JSON.parse(text) : {},
        });
      },
    };
    handleCloudRequest(req, res, options).catch(reject);
  });
}

function directTextRequest(pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const body = String(options.body || "");
    let sent = false;
    const req = new Readable({
      read() {
        if (sent) return;
        sent = true;
        if (body) this.push(body);
        this.push(null);
      },
    });
    req.method = options.method || "GET";
    req.url = pathname;
    req.headers = options.headers || {};
    const res = {
      statusCode: 200,
      headers: {},
      writeHead(statusCode, headers = {}) {
        this.statusCode = statusCode;
        this.headers = headers;
      },
      end(responseBody = "") {
        resolve({
          status: this.statusCode,
          headers: this.headers,
          text: Buffer.isBuffer(responseBody) ? responseBody.toString("utf8") : String(responseBody || ""),
        });
      },
    };
    handleCloudRequest(req, res, options).catch(reject);
  });
}

async function main() {
  fs.rmSync(tempDataPath, { force: true });
  const baseUrl = await listen();
  try {
    const health = await jsonFetch(baseUrl, "/api/control-plane/health");
    assert.equal(health.payload.status, "ready");

    const challenge = await jsonFetch(baseUrl, "/api/auth/request-code", {
      method: "POST",
      body: { email: "http-boss@example.com", displayName: "HTTP Boss", workspaceName: "HTTP Studio" },
    });
    assert.ok(challenge.payload.challenge.id);
    assert.ok(challenge.payload.devCode);
    assert.equal(challenge.payload.deliveryCode, undefined);

    const verified = await jsonFetch(baseUrl, "/api/auth/verify-code", {
      method: "POST",
      headers: { "X-Forwarded-Host": "app.lamboo.work" },
      body: { challengeId: challenge.payload.challenge.id, code: challenge.payload.devCode, displayName: "HTTP Boss", workspaceName: "HTTP Studio" },
    });
    const cookie = verified.response.headers.get("set-cookie");
    assert.match(cookie, /lamboo_cloud_session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Domain=\.lamboo\.work/i);
    assert.equal(verified.payload.accountControl.account.status, "authenticated");

    const sharedSession = await jsonFetch(baseUrl, "/api/auth/share-session", {
      method: "POST",
      cookie,
      headers: { "X-Forwarded-Host": "lamboo.work" },
    });
    assert.equal(sharedSession.payload.authenticated, true);
    assert.equal(sharedSession.payload.accountId, verified.payload.accountControl.account.accountId);
    assert.match(sharedSession.response.headers.get("set-cookie") || "", /Domain=\.lamboo\.work/i);

    const status = await jsonFetch(baseUrl, "/api/account/status", { cookie });
    assert.equal(status.payload.accountControl.account.status, "authenticated");
    assert.equal(status.payload.user.displayName, "HTTP Boss");

    const bound = await jsonFetch(baseUrl, "/api/account/device/bind", {
      method: "POST",
      cookie,
      body: { deviceId: "http-device", deviceName: "HTTP Desktop" },
    });
    assert.equal(bound.payload.accountControl.device.status, "bound");

    const preflight = await jsonFetch(baseUrl, "/api/model-gateway/preflight", {
      method: "POST",
      cookie,
      body: {
        missionId: "mission_http",
        summary: "safe minimum context",
        estimatedInputTokens: 20,
        estimatedOutputTokens: 20,
        deviceId: "http-device",
      },
    });
    assert.equal(preflight.payload.privacy.storesFullDocument, false);

    let highCostError = null;
    try {
      await jsonFetch(baseUrl, "/api/model-gateway/invoke", {
        method: "POST",
        cookie,
        body: {
          missionId: "mission_http_high_cost",
          summary: "safe high cost context",
          estimatedInputTokens: 700,
          estimatedOutputTokens: 400,
          provider: "deepseek",
          deviceId: "http-device",
        },
      });
    } catch (error) {
      highCostError = error;
    }
    assert.equal(highCostError?.status, 409);
    assert.equal(highCostError?.code, "MODEL_GATEWAY_HIGH_COST_CONFIRMATION_REQUIRED");

    const invoke = await jsonFetch(baseUrl, "/api/model-gateway/invoke", {
      method: "POST",
      cookie,
      body: {
        missionId: "mission_http_high_cost",
        summary: "safe high cost context",
        estimatedInputTokens: 700,
        estimatedOutputTokens: 400,
        provider: "deepseek",
        deviceId: "http-device",
        confirmHighCost: true,
      },
    });
    assert.match(invoke.payload.text, /Mock deepseek response/);
    assert.equal(invoke.payload.usage.totalTokens, 1100);

    const alipayKeys = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const paymentEnv = {
      APP_AUTH_SECRET: "payment-http-secret",
      CLOUD_AUTH_RETURN_CODE: "1",
      BILLING_PROVIDER: "alipay",
      AIPAY_APP_ID: "2026000000000001",
      AIPAY_PRIVATE_PKCS_KEY: alipayKeys.privateKey,
      AIPAY_ALIPAY_PUBLIC_KEY: alipayKeys.publicKey,
      AIPAY_SELLER_ID: "2088000000000000",
      AIPAY_NOTIFY_URL: "https://api.lamboo.test/api/billing/notify/alipay",
      AIPAY_GATEWAY_URL: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
      AIPAY_VERIFY_SYNC_RESPONSES: "0",
    };
    const paymentData = defaultCloudData();
    const paymentChallenge = requestLoginCode(paymentData, { email: "payment-http@example.com" }, { env: paymentEnv });
    const paymentLogin = verifyLoginCode(paymentData, {
      challengeId: paymentChallenge.challenge.id,
      code: paymentChallenge.devCode,
    }, { env: paymentEnv });
    const paymentHeaders = { authorization: `Bearer ${paymentLogin.sessionToken}` };
    const paymentCheckout = await createBillingCheckout(paymentData, paymentHeaders, {
      plan: "plus",
      provider: "alipay",
    }, {
      env: paymentEnv,
      fetchImpl: async (url, request) => {
        assert.equal(url, paymentEnv.AIPAY_GATEWAY_URL);
        const params = Object.fromEntries(new URLSearchParams(request.body));
        const biz = JSON.parse(params.biz_content);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            alipay_trade_precreate_response: {
              code: "10000",
              msg: "Success",
              out_trade_no: biz.out_trade_no,
              qr_code: "https://qr.alipay.test/http",
            },
          }),
        };
      },
    });
    const alipayNotify = {
      app_id: paymentEnv.AIPAY_APP_ID,
      out_trade_no: paymentCheckout.checkout.id,
      trade_no: "2026071722000000000001",
      trade_status: "TRADE_SUCCESS",
      total_amount: "29.00",
      seller_id: paymentEnv.AIPAY_SELLER_ID,
      sign_type: "RSA2",
    };
    alipayNotify.sign = alipaySignParams(alipayNotify, alipayKeys.privateKey);
    const notifyResponse = await directTextRequest("/api/billing/notify/alipay", {
      method: "POST",
      body: new URLSearchParams(alipayNotify).toString(),
      env: paymentEnv,
      storage: {
        async load() { return paymentData; },
        async save(nextData) { Object.assign(paymentData, nextData); },
      },
    });
    assert.equal(notifyResponse.status, 200);
    assert.equal(notifyResponse.text, "success");
    assert.match(String(notifyResponse.headers["Content-Type"] || ""), /^text\/plain/);
    assert.equal(paymentData.users[0].data.accountControl.subscription.plan, "plus");

    const adminHeaders = { "x-admin-token": process.env.ADMIN_TOKEN };
    const adminDashboard = await jsonFetch(baseUrl, "/api/admin/dashboard", { headers: adminHeaders });
    assert.ok(adminDashboard.payload.users || adminDashboard.payload.overview);
    const adminHttpUser = (adminDashboard.payload.users || []).find((user) => user.displayName === "HTTP Boss");
    assert.ok(adminHttpUser);
    const adminHttpDevice = (adminDashboard.payload.devices || []).find((device) => device.accountId === adminHttpUser.accountId);
    assert.ok(adminHttpDevice);

    const adminUsersPage = await jsonFetch(baseUrl, "/api/admin/sections/users?q=HTTP&page=1&pageSize=1", { headers: adminHeaders });
    assert.equal(adminUsersPage.payload.adminSection.total, 1);
    assert.equal(adminUsersPage.payload.adminSection.items[0].displayName, "HTTP Boss");

    let relationalQueryUsed = false;
    const directSection = await directJsonRequest("/api/admin/sections/users?q=Relational&page=1&pageSize=10", {
      env: {
        ADMIN_TOKEN: "direct-admin-token",
        APP_AUTH_SECRET: "direct-http-regression-secret",
      },
      headers: { "x-admin-token": "direct-admin-token" },
      storage: {
        async load() {
          return { users: [] };
        },
        async queryAdminSection(section, query) {
          relationalQueryUsed = true;
          assert.equal(section, "users");
          assert.equal(query.q, "Relational");
          return {
            section: "users",
            source: "postgres_relational",
            generatedAt: "2026-06-01T00:00:00.000Z",
            summary: {},
            page: 1,
            pageSize: 10,
            total: 1,
            totalPages: 1,
            items: [{ accountId: "acct_rel", displayName: "Relational User" }],
          };
        },
      },
    });
    assert.equal(relationalQueryUsed, true);
    assert.equal(directSection.status, 200);
    assert.equal(directSection.payload.adminSection.source, "postgres_relational");
    assert.equal(directSection.payload.adminSection.items[0].displayName, "Relational User");

    let relationalDashboardUsed = false;
    const directDashboard = await directJsonRequest("/api/admin/dashboard", {
      env: {
        ADMIN_TOKEN: "direct-admin-token",
        APP_AUTH_SECRET: "direct-http-regression-secret",
      },
      headers: { "x-admin-token": "direct-admin-token" },
      storage: {
        async load() {
          return { users: [], billing: { orders: [] }, modelGateway: { calls: [] } };
        },
        async queryAdminDashboard() {
          relationalDashboardUsed = true;
          return {
            generatedAt: "2026-06-01T00:00:00.000Z",
            source: "postgres_relational",
            overview: {
              userCount: 1,
              activeUsers: 1,
              bannedUsers: 0,
              paidAmountCny: 79,
              paidOrderCount: 1,
              pendingOrderCount: 0,
              totalTokens: 1200,
              estimatedModelCostCny: 0.01,
              taskCostCny: 0,
              totalCostCny: 0.01,
              grossProfitCny: 78.99,
              grossMarginPercent: 100,
              deviceCount: 1,
              planDistribution: { pro: 1 },
            },
            users: [{ accountId: "acct_rel", displayName: "Relational User" }],
            orders: [{ id: "order_rel", status: "paid", amountCny: 79 }],
            tokenUsage: { totalTokens: 1200, modelTokens: 1200, estimatedModelCostCny: 0.01, events: [] },
            modelCalls: [{ id: "call_rel", provider: "deepseek", tokens: 1200 }],
            devices: [{ id: "dev_rel", accountId: "acct_rel", status: "active" }],
            tokenGrants: [],
            auditEvents: [],
          };
        },
      },
    });
    assert.equal(relationalDashboardUsed, true);
    assert.equal(directDashboard.status, 200);
    assert.equal(directDashboard.payload.source, "postgres_relational");
    assert.equal(directDashboard.payload.overview.userCount, 1);
    assert.equal(directDashboard.payload.users[0].displayName, "Relational User");

    const exportedUsers = await textFetch(baseUrl, "/api/admin/export/users?q=HTTP", { headers: adminHeaders });
    assert.match(exportedUsers.text, /http-boss@example.com/);

    const accountId = adminHttpUser.accountId;
    const revoked = await jsonFetch(baseUrl, `/api/admin/users/${encodeURIComponent(accountId)}/devices/${encodeURIComponent(adminHttpDevice.id)}/revoke`, {
      method: "POST",
      headers: adminHeaders,
      body: { reason: "http_regression" },
    });
    assert.equal(revoked.payload.admin.devices.find((device) => device.id === adminHttpDevice.id).status, "revoked");

    const logout = await jsonFetch(baseUrl, "/api/account/logout", {
      method: "POST",
      cookie,
      headers: { "X-Forwarded-Host": "app.lamboo.work" },
    });
    assert.equal(logout.payload.accountControl.account.status, "guest");
    assert.equal(logout.payload.accountControl.account.accountId, "");
    const logoutCookie = logout.response.headers.get("set-cookie") || "";
    assert.match(logoutCookie, /lamboo_cloud_session=;/);
    assert.match(logoutCookie, /Max-Age=0/i);
    assert.match(logoutCookie, /Domain=\.lamboo\.work/i);

    let loggedOutStatusError = null;
    try {
      await jsonFetch(baseUrl, "/api/account/status", { cookie });
    } catch (error) {
      loggedOutStatusError = error;
    }
    assert.equal(loggedOutStatusError?.status, 401);
    assert.equal(loggedOutStatusError?.code, "ACCOUNT_LOGIN_REQUIRED");

    process.env.CLOUD_AUTH_RETURN_CODE = "0";
    delete process.env.CLOUD_SMTP_HOST;
    delete process.env.CLOUD_SMTP_USERNAME;
    delete process.env.CLOUD_SMTP_PASSWORD;
    let missingSmtpError = null;
    try {
      await jsonFetch(baseUrl, "/api/auth/request-code", {
        method: "POST",
        body: { email: "prod-boss@example.com" },
      });
    } catch (error) {
      missingSmtpError = error;
    }
    assert.equal(missingSmtpError?.status, 400);
    assert.equal(missingSmtpError?.code, "CLOUD_AUTH_EMAIL_NOT_CONFIGURED");
    assert.ok(missingSmtpError.payload.details.missing.includes("CLOUD_SMTP_HOST"));

    console.log("Cloud control plane HTTP regression passed: login, device binding, model preflight, signed Alipay notification, paid upgrade, and production email blocking work.");
  } finally {
    await close();
    fs.rmSync(tempDataPath, { force: true });
  }
}

main().catch(async (error) => {
  try {
    await close();
  } catch {}
  console.error(error);
  process.exit(1);
});
