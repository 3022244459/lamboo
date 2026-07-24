const assert = require("assert");
const crypto = require("crypto");

const {
  applyBillingNotification,
  bindDevice,
  buildCloudAdminSection,
  buildCloudAdminDashboard,
  createAdminUser,
  createBillingCheckout,
  defaultCloudData,
  exportCloudAdminSectionCsv,
  getAccountStatus,
  grantAdminTokens,
  invokeModelGateway,
  preflightModelGateway,
  recordModelGatewayUsage,
  requestLoginCode,
  revokeAdminDevice,
  setAdminBan,
  setAdminPlan,
  verifyLoginCode,
} = require("../cloud-control-plane");
const {
  alipaySignParams,
} = require("../packages/billing-gateway");
const {
  assertMinimumContextPayload,
  createCloudControlPlaneClient,
} = require("../packages/cloud-control-plane-client");

function createRsaPair() {
  return crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

async function assertRejectsCode(fn, code) {
  let rejected = null;
  try {
    await fn();
  } catch (error) {
    rejected = error;
  }
  assert(rejected, `Expected ${code} rejection`);
  assert.strictEqual(rejected.code, code);
  return rejected;
}

async function main() {
  const alipayKeys = createRsaPair();
  const env = {
    ADMIN_TOKEN: "admin-test-token",
    APP_AUTH_SECRET: "cloud-test-secret",
    APP_DEVICE_LIMIT: "1",
    BILLING_PROVIDER: "alipay",
    CLOUD_AUTH_RETURN_CODE: "1",
    ALIPAY_APP_ID: "2026000000000001",
    ALIPAY_PRIVATE_KEY: alipayKeys.privateKey,
    ALIPAY_PUBLIC_KEY: alipayKeys.publicKey,
    ALIPAY_SELLER_ID: "2088000000000000",
    ALIPAY_NOTIFY_URL: "https://control.lamboo.test/api/billing/notify/alipay",
    ALIPAY_GATEWAY_URL: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
    ALIPAY_VERIFY_SYNC_RESPONSES: "0",
    MODEL_GATEWAY_ADAPTER: "mock",
    MODEL_GATEWAY_HIGH_COST_TOKEN_THRESHOLD: "1000",
  };
  const data = defaultCloudData();

  await assertRejectsCode(() => getAccountStatus(data, {}, { env }), "ACCOUNT_LOGIN_REQUIRED");

  const login = requestLoginCode(data, {
    email: "boss@example.com",
    displayName: "Boss",
    workspaceName: "Boss Studio",
  }, { env });
  assert(login.challenge.id);
  assert(login.devCode, "dev code should be returned in regression env");

  const verified = verifyLoginCode(data, {
    challengeId: login.challenge.id,
    code: login.devCode,
    displayName: "Boss",
    workspaceName: "Boss Studio",
  }, { env });
  assert(verified.sessionToken);
  assert.strictEqual(verified.user.email, "<configured>");
  const headers = { authorization: `Bearer ${verified.sessionToken}` };

  const status = getAccountStatus(data, headers, { env });
  assert.strictEqual(status.user.displayName, "Boss");
  assert.strictEqual(status.user.workspaceName, "Boss Studio");
  assert.strictEqual(status.accountControl.account.status, "authenticated");

  await assertRejectsCode(() => preflightModelGateway(data, headers, {
    missionId: "mission_raw",
    fullDocumentText: "this raw document body must never leave the local runtime",
  }, { env }), "RAW_LOCAL_DATA_FORBIDDEN");
  assert(!JSON.stringify(data).includes("this raw document body"), "forbidden raw document text must not be stored");

  await assertRejectsCode(() => preflightModelGateway(data, headers, {
    missionId: "mission_unbound",
    summary: "safe minimum context",
    estimatedInputTokens: 100,
    estimatedOutputTokens: 100,
    deviceId: "device-a",
  }, { env }), "MODEL_GATEWAY_PREFLIGHT_BLOCKED");

  const bound = bindDevice(data, headers, {
    deviceId: "device-a",
    deviceName: "Lamboo Desktop A",
  }, { env });
  assert.strictEqual(bound.accountControl.device.status, "bound");

  const preflight = preflightModelGateway(data, headers, {
    missionId: "mission_safe",
    missionType: "document_summary",
    summary: "safe minimum context only",
    estimatedInputTokens: 500,
    estimatedOutputTokens: 200,
    deviceId: "device-a",
  }, { env });
  assert.strictEqual(preflight.privacy.storesFullDocument, false);
  assert.strictEqual(preflight.privacy.acceptedPayload, "sanitized_minimum_context");
  assert.strictEqual(preflight.cost.unitCostCnyPerMTok, 8);

  await assertRejectsCode(() => invokeModelGateway(data, headers, {
    missionId: "mission_high_cost",
    summary: "safe high cost context",
    estimatedInputTokens: 700,
    estimatedOutputTokens: 400,
    provider: "deepseek",
    deviceId: "device-a",
  }, { env }), "MODEL_GATEWAY_HIGH_COST_CONFIRMATION_REQUIRED");

  const invoked = await invokeModelGateway(data, headers, {
    missionId: "mission_high_cost",
    label: "ceo_mission_plan",
    summary: "safe high cost context",
    estimatedInputTokens: 700,
    estimatedOutputTokens: 400,
    provider: "deepseek",
    deviceId: "device-a",
    confirmHighCost: true,
  }, { env });
  assert.strictEqual(invoked.provider, "deepseek");
  assert.match(invoked.text, /Mock deepseek response/);
  assert.strictEqual(invoked.usage.totalTokens, 1100);
  assert(invoked.usage.cost.estimatedCostCny > 0);
  assert.strictEqual(data.users[0].data.modelGateway.calls[0].missionId, "mission_high_cost");
  assert.strictEqual(data.users[0].data.modelGateway.calls[0].estimatedCostCny, invoked.usage.cost.estimatedCostCny);

  const usage = recordModelGatewayUsage(data, headers, {
    missionId: "mission_safe",
    missionType: "document_summary",
    summary: "safe minimum context only",
    tokens: 700,
    provider: "deepseek",
    model: "deepseek-v4-pro",
    deviceId: "device-a",
  }, { env });
  assert.strictEqual(usage.tokens, 700);
  assert(usage.accountControl.quota.usedTokens >= 700);

  let alipayCalled = false;
  const checkout = await createBillingCheckout(data, headers, { plan: "plus", provider: "alipay" }, {
    env,
    fetchImpl: async (url, request) => {
      alipayCalled = true;
      assert.strictEqual(url, env.ALIPAY_GATEWAY_URL);
      const params = Object.fromEntries(new URLSearchParams(request.body));
      const biz = JSON.parse(params.biz_content);
      assert.strictEqual(biz.total_amount, "29.00");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          alipay_trade_precreate_response: {
            code: "10000",
            msg: "Success",
            out_trade_no: biz.out_trade_no,
            qr_code: "https://qr.alipay.test/plus",
          },
        }),
      };
    },
  });
  assert(alipayCalled);
  assert.strictEqual(checkout.checkout.plan, "plus");
  assert.strictEqual(checkout.checkout.status, "pending");

  const alipayNotify = {
    app_id: env.ALIPAY_APP_ID,
    out_trade_no: checkout.checkout.id,
    trade_no: "2026062322000000000001",
    trade_status: "TRADE_SUCCESS",
    total_amount: "29.00",
    seller_id: env.ALIPAY_SELLER_ID,
    sign_type: "RSA2",
  };
  alipayNotify.sign = alipaySignParams(alipayNotify, alipayKeys.privateKey);
  const notifyResult = applyBillingNotification(data, "alipay", alipayNotify, { env });
  assert.strictEqual(notifyResult.result.activated, true);
  assert.strictEqual(notifyResult.accountControl.subscription.plan, "plus");
  assert(notifyResult.result.order.subscriptionAppliedAt);
  const activatedAt = notifyResult.accountControl.subscription.activatedAt;
  const secondNotifyResult = applyBillingNotification(data, "alipay", alipayNotify, { env });
  assert.strictEqual(secondNotifyResult.result.activated, false);
  assert.strictEqual(secondNotifyResult.result.idempotent, true);
  assert.strictEqual(secondNotifyResult.accountControl.subscription.plan, "plus");
  assert.strictEqual(secondNotifyResult.accountControl.subscription.activatedAt, activatedAt);

  const adminHeaders = { "x-admin-token": env.ADMIN_TOKEN };
  const created = createAdminUser(data, {
    email: "second@example.com",
    displayName: "Second Boss",
    workspaceName: "Second Studio",
  }, { env, headers: adminHeaders });
  assert.strictEqual(created.user.status, "active");
  const secondAccountId = created.user.accountId;
  const secondUserRecord = data.users.find((user) => user.accountId === secondAccountId);
  secondUserRecord.data.accountControl.devices.push({
    id: "second-device",
    name: "Second Desktop",
    platform: "win32",
    runtime: "desktop",
    status: "active",
    boundAt: "2026-06-23T08:00:00.000Z",
    lastSeenAt: "2026-06-23T08:05:00.000Z",
  });

  const adminPlan = setAdminPlan(data, secondAccountId, { plan: "pro" }, { env, headers: adminHeaders });
  assert.strictEqual(adminPlan.accountControl.subscription.plan, "pro");

  grantAdminTokens(data, secondAccountId, { tokens: 12345, reason: "manual_test_topup" }, { env, headers: adminHeaders });
  const dashboardBeforeBan = buildCloudAdminDashboard(data, { env, headers: adminHeaders });
  assert(dashboardBeforeBan.users.some((user) => user.accountId === secondAccountId));
  assert(dashboardBeforeBan.tokenGrants.some((grant) => grant.tokens === 12345));
  assert(dashboardBeforeBan.overview.userCount >= 2);
  assert(dashboardBeforeBan.overview.estimatedModelCostCny >= 0);
  assert(dashboardBeforeBan.overview.grossProfitCny >= 0);

  const userSection = buildCloudAdminSection(data, "users", { q: "Second", page: 1, pageSize: 1 }, { env, headers: adminHeaders });
  assert.strictEqual(userSection.total, 1);
  assert.strictEqual(userSection.items[0].accountId, secondAccountId);

  const exportedUsers = exportCloudAdminSectionCsv(data, "users", { q: "Second" }, { env, headers: adminHeaders });
  assert.match(exportedUsers.content, /second@example.com/);

  revokeAdminDevice(data, secondAccountId, "second-device", { reason: "regression_revoke" }, { env, headers: adminHeaders });
  const dashboardAfterDeviceRevoke = buildCloudAdminDashboard(data, { env, headers: adminHeaders });
  const revokedDevice = dashboardAfterDeviceRevoke.devices.find((device) => device.id === "second-device");
  assert.strictEqual(revokedDevice.status, "revoked");
  assert(dashboardAfterDeviceRevoke.auditEvents.some((event) => event.action === "admin_revoke_device"));

  setAdminBan(data, verified.user.accountId, { banned: true, reason: "regression" }, { env, headers: adminHeaders });
  await assertRejectsCode(() => preflightModelGateway(data, headers, {
    missionId: "mission_banned",
    summary: "safe",
    estimatedInputTokens: 10,
    estimatedOutputTokens: 10,
    deviceId: "device-a",
  }, { env }), "ACCOUNT_BANNED");
  setAdminBan(data, verified.user.accountId, { banned: false }, { env, headers: adminHeaders });

  await assertRejectsCode(() => Promise.resolve(assertMinimumContextPayload({ apiKey: "secret" })), "LOCAL_PRIVACY_BOUNDARY_VIOLATION");

  const requests = [];
  const client = createCloudControlPlaneClient({
    baseUrl: "https://control.lamboo.test",
    fetchImpl: async (url, request) => {
      requests.push({ url, request });
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, url, body: request.body ? JSON.parse(request.body) : null }),
      };
    },
  });
  await client.modelPreflight({
    missionId: "mission_client",
    summary: "sanitized",
    estimatedInputTokens: 10,
    estimatedOutputTokens: 10,
  });
  assert.strictEqual(requests[0].url, "https://control.lamboo.test/api/model-gateway/preflight");
  assert.strictEqual(requests[0].request.method, "POST");
  assert.strictEqual(JSON.parse(requests[0].request.body).summary, "sanitized");
  await client.invokeModel({
    missionId: "mission_client_invoke",
    sanitizedPrompt: "safe cloud prompt",
    estimatedInputTokens: 10,
    estimatedOutputTokens: 10,
    confirmHighCost: true,
  });
  assert.strictEqual(requests[1].url, "https://control.lamboo.test/api/model-gateway/invoke");
  assert.strictEqual(JSON.parse(requests[1].request.body).prompt, "safe cloud prompt");
  assert.strictEqual(JSON.parse(requests[1].request.body).confirmHighCost, true);
  await assertRejectsCode(() => client.modelPreflight({ rawFileText: "no" }), "LOCAL_PRIVACY_BOUNDARY_VIOLATION");

  console.log("cloud control plane regression ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
