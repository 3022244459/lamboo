const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const {
  createEmailAuthChallenge,
  verifyEmailAuthChallenge,
} = require("../packages/auth-control");
const {
  alipaySignParams,
  applyPaymentNotification,
  buildBillingGatewayState,
  createCheckoutOrder,
  providerStatus,
  queryAlipayOrder,
} = require("../packages/billing-gateway");
const {
  bindCurrentDevice,
  loginAccount,
  publicAccountControlState,
} = require("../packages/account-control");
const {
  applyPaidSubscriptionUpgrade,
  emailLoginPlanPayload,
  ensureLegacyRootOwnerAccountRecord,
  findEmailLoginUser,
  repairConfiguredBillingOrderEmails,
  repairInheritedEmailUserUsageRecords,
  upsertEmailLoginUser,
} = require("../server");

async function assertRejectsCode(fn, code) {
  let rejected = null;
  try {
    await fn();
  } catch (error) {
    rejected = error;
  }
  assert(rejected, `Expected ${code} rejection`);
  assert.strictEqual(rejected.code, code);
}

function createRsaPair() {
  return crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

function signedAlipayResponse(method, result, privateKey) {
  const responseKey = `${method.replace(/\./g, "_")}_response`;
  const signedContent = JSON.stringify(result);
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signedContent, "utf8");
  signer.end();
  const sign = signer.sign(privateKey, "base64");
  const raw = `{${JSON.stringify(responseKey)}:${signedContent},"sign":${JSON.stringify(sign)}}`;
  return {
    ok: true,
    status: 200,
    text: async () => raw,
  };
}

function encryptWechatResource(resource, apiV3Key) {
  const nonce = crypto.randomBytes(12).toString("base64url").slice(0, 12);
  const associatedData = "transaction";
  const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(apiV3Key, "utf8"), nonce);
  cipher.setAAD(Buffer.from(associatedData, "utf8"));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(resource), "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    algorithm: "AEAD_AES_256_GCM",
    associated_data: associatedData,
    nonce,
    ciphertext: Buffer.concat([encrypted, authTag]).toString("base64"),
  };
}

function signWechatNotification(rawBody, privateKey) {
  const timestamp = "1718888888";
  const nonce = "wechat-test-nonce";
  const message = `${timestamp}\n${nonce}\n${rawBody}\n`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(message, "utf8");
  signer.end();
  return {
    "wechatpay-timestamp": timestamp,
    "wechatpay-nonce": nonce,
    "wechatpay-signature": signer.sign(privateKey, "base64"),
  };
}

async function main() {
  const alipayKeys = createRsaPair();
  const merchantKeys = createRsaPair();
  const wechatPlatformKeys = createRsaPair();
  const env = {
    APP_AUTH_SECRET: "test-secret",
    APP_MONTHLY_TOKEN_LIMIT: "3000000",
    BILLING_PROVIDER: "alipay",
    AIPAY_APP_ID: "2026000000000001",
    AIPAY_PRIVATE_PKCS_KEY: alipayKeys.privateKey,
    AIPAY_ALIPAY_PUBLIC_KEY: alipayKeys.publicKey,
    AIPAY_SELLER_ID: "2088000000000000",
    AIPAY_NOTIFY_URL: "https://control.test/api/billing/notify/alipay",
    AIPAY_GATEWAY_URL: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
    WECHAT_PAY_MCH_ID: "1900000001",
    WECHAT_PAY_APP_ID: "wx1234567890abcdef",
    WECHAT_PAY_API_V3_KEY: "12345678901234567890123456789012",
    WECHAT_PAY_MERCHANT_PRIVATE_KEY: merchantKeys.privateKey,
    WECHAT_PAY_MERCHANT_CERT_SERIAL_NO: "TESTSERIALNO",
    WECHAT_PAY_PLATFORM_PUBLIC_KEY: wechatPlatformKeys.publicKey,
    WECHAT_PAY_NOTIFY_URL: "https://control.test/api/billing/notify/wechat",
  };
  const data = {
    tenant: { name: "Lamboo Test" },
    profile: {
      ownerName: "Tester",
      email: {
        enabled: true,
        smtpHost: "smtp.test",
        smtpPort: 465,
        username: "tester@example.com",
        smtpPassword: "secret",
      },
    },
  };

  const challengeResult = createEmailAuthChallenge(data, {
    email: "boss@example.com",
    code: "123456",
  }, { env });
  assert.strictEqual(challengeResult.publicChallenge.status, "pending");
  assert.strictEqual(data.accountControl.authChallenges.length, 1);

  await assertRejectsCode(() => verifyEmailAuthChallenge(data, {
    challengeId: challengeResult.publicChallenge.id,
    code: "000000",
  }, { env }), "INVALID_AUTH_CODE");

  const verified = verifyEmailAuthChallenge(data, {
    challengeId: challengeResult.publicChallenge.id,
    code: "123456",
  }, { env });
  assert.strictEqual(verified.email, "boss@example.com");
  assert(verified.sessionToken);
  assert(verified.sessionHash);

  const existingBeforeLogin = findEmailLoginUser(data, verified.email);
  assert.strictEqual(existingBeforeLogin, null);
  const accountControl = loginAccount(data, {
    email: verified.email,
    sessionHash: verified.sessionHash,
    loginMethod: "email_otp",
    ...emailLoginPlanPayload(existingBeforeLogin),
  }, { env });
  assert.strictEqual(accountControl.account.status, "authenticated");
  assert.strictEqual(accountControl.account.loginMethod, "email_otp");
  assert.strictEqual(accountControl.subscription.plan, "free");
  assert.strictEqual(accountControl.subscription.monthlyTokens, 50000);
  assert.strictEqual(accountControl.quota.remainingTokens, 50000);
  assert.strictEqual(data.accountControl.sessions[0].method, "email_otp");
  assert.strictEqual(data.accountControl.sessions[0].tokenHash, verified.sessionHash);
  const registered = upsertEmailLoginUser(data, verified.email, existingBeforeLogin);
  assert.strictEqual(registered.isNew, true);
  assert.strictEqual(data.adminControl.users.length, 1);
  assert.strictEqual(data.adminControl.users[0].email, "boss@example.com");
  assert.strictEqual(data.adminControl.users[0].plan, "free");
  assert.strictEqual(data.adminControl.users[0].devices.length, 0);
  assert.strictEqual(data.adminControl.users[0].subscriptionId, `sub_${data.accountControl.account.accountId}`);
  assert.strictEqual(data.adminControl.subscriptions.length, 1);
  assert.strictEqual(data.adminControl.subscriptions[0].accountId, data.accountControl.account.accountId);
  assert.strictEqual(data.adminControl.subscriptions[0].plan, "free");
  assert.strictEqual(data.adminControl.auditEvents[0].action, "email_signup");
  const boundAccountControl = bindCurrentDevice(data, {
    deviceId: "browser-login-device",
    deviceName: "Browser Login",
    devicePlatform: "Win32",
    deviceRuntime: "browser",
  }, { env });
  assert.strictEqual(boundAccountControl.device.status, "bound");
  assert.strictEqual(data.accountControl.devices.length, 1);
  assert.strictEqual(data.accountControl.devices[0].name, "Browser Login");
  const deviceSyncedRegistration = upsertEmailLoginUser(data, verified.email, findEmailLoginUser(data, verified.email), {
    auditAction: "device_bind",
    auditDetail: { deviceId: "browser-login-device" },
  });
  assert.strictEqual(deviceSyncedRegistration.isNew, false);
  assert.strictEqual(data.adminControl.users[0].devices.length, 1);
  assert.strictEqual(data.adminControl.auditEvents[0].action, "device_bind");

  const existingAfterSignup = findEmailLoginUser(data, verified.email);
  existingAfterSignup.user.monthlyTokens = 0;
  existingAfterSignup.user.data.accountControl.subscription.monthlyTokens = 0;
  const repeatedLogin = loginAccount(data, {
    email: verified.email,
    sessionHash: "repeat-session-hash",
    loginMethod: "email_otp",
    ...emailLoginPlanPayload(existingAfterSignup),
  }, { env });
  assert.strictEqual(repeatedLogin.subscription.plan, "free");
  assert.strictEqual(repeatedLogin.subscription.monthlyTokens, 50000);
  assert.strictEqual(repeatedLogin.quota.remainingTokens, 50000);
  const repeatedRegistration = upsertEmailLoginUser(data, verified.email, existingAfterSignup);
  assert.strictEqual(repeatedRegistration.isNew, false);
  assert.strictEqual(repeatedRegistration.user.monthlyTokens, 50000);
  assert.strictEqual(data.adminControl.users.length, 1);
  assert.strictEqual(data.adminControl.subscriptions.length, 1);
  assert.strictEqual(data.adminControl.auditEvents[0].action, "email_login");

  const migratedUser = data.adminControl.users[0];
  migratedUser.createdAt = "2026-07-09T00:00:00.000Z";
  migratedUser.usedTokens = 316128;
  migratedUser.data.accountControl.usage = {
    monthlyTokensUsed: 316128,
    events: [{
      id: "legacy_usage",
      accountId: "",
      tokens: 316128,
      createdAt: "2026-06-30T00:00:00.000Z",
    }],
  };
  data.profile.contactEmail = "tester@example.com";
  data.accountWorkspaces = {
    [migratedUser.accountId]: {
      accountControl: { usage: { monthlyTokensUsed: 316128, events: migratedUser.data.accountControl.usage.events } },
      hybrid: { usage: { monthlyTokensUsed: 316128 } },
    },
  };
  assert.strictEqual(repairInheritedEmailUserUsageRecords(data), 1);
  assert.strictEqual(migratedUser.usedTokens, 0);
  assert.strictEqual(migratedUser.data.accountControl.usage.monthlyTokensUsed, 0);
  assert.strictEqual(data.accountWorkspaces[migratedUser.accountId].accountControl.usage.monthlyTokensUsed, 0);
  assert.strictEqual(data.accountWorkspaces[migratedUser.accountId].hybrid.usage.monthlyTokensUsed, 0);

  const legacyRoot = {
    tenant: { name: "Legacy Company" },
    profile: {
      ownerName: "Legacy Owner",
      companyName: "Legacy Company",
      contactEmail: "legacy@example.com",
    },
    accountControl: {
      account: {
        status: "authenticated",
        accountId: "acct_current_customer",
        email: "customer@example.com",
        displayName: "Customer",
        workspaceName: "Customer Workspace",
      },
      subscription: { plan: "free", status: "active", monthlyTokens: 50000, seats: 1 },
      usage: { monthlyTokensUsed: 0, events: [] },
    },
    adminControl: {
      users: [{ accountId: "acct_current_customer", email: "customer@example.com", plan: "free" }],
      subscriptions: [],
    },
    accountWorkspaces: {
      acct_current_customer: {
        profile: { ownerName: "Customer", companyName: "Customer Workspace", contactEmail: "customer@example.com" },
        missions: [],
        knowledgeDocuments: [],
        watchMissions: [],
        customerService: { stores: [], conversations: [], messages: [], channels: [] },
      },
    },
    missions: [{ id: "legacy_mission", title: "Legacy Mission" }],
    knowledgeDocuments: [{ id: "legacy_doc", title: "Legacy Knowledge" }],
    watchMissions: [{ id: "legacy_watch", title: "Legacy Watch" }],
    customerService: { stores: [{ id: "legacy_store" }], conversations: [], messages: [], channels: [] },
  };
  const legacyMigration = ensureLegacyRootOwnerAccountRecord(legacyRoot);
  assert.strictEqual(legacyMigration.created, true);
  assert.strictEqual(legacyRoot.adminControl.users.length, 2);
  assert.strictEqual(legacyRoot.adminControl.users.some((user) => user.email === "legacy@example.com"), true);
  assert.strictEqual(legacyRoot.accountWorkspaces[legacyMigration.accountId].missions.length, 1);
  assert.strictEqual(legacyRoot.accountWorkspaces[legacyMigration.accountId].knowledgeDocuments.length, 1);
  assert.strictEqual(legacyRoot.accountWorkspaces[legacyMigration.accountId].watchMissions.length, 1);
  assert.strictEqual(legacyRoot.accountWorkspaces[legacyMigration.accountId].customerService.stores.length, 1);
  assert.strictEqual(legacyRoot.accountWorkspaces.acct_current_customer.missions.length, 0);
  assert.strictEqual(ensureLegacyRootOwnerAccountRecord(legacyRoot).created, false);

  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const verifyCodeBlock = serverSource.slice(
    serverSource.indexOf('pathname === "/api/auth/verify-code"'),
    serverSource.indexOf('pathname === "/api/account/login"'),
  );
  assert(!verifyCodeBlock.includes("bindCurrentDevice"), "verify-code must create/login the user before any device binding");
  assert(verifyCodeBlock.includes("ensureAccountWorkspaceData"), "verify-code must create or load an account-scoped workspace");
  assert(verifyCodeBlock.includes("emailAccountIdentity"), "email login must not reuse inherited legacy profile names for another account");
  assert(!verifyCodeBlock.includes("data.profile?.ownerName"), "new email signups must not inherit the previous workspace owner name");
  const resolveLocalRequestBlock = serverSource.slice(
    serverSource.indexOf("function resolveLocalRequestAccount"),
    serverSource.indexOf("function revokeLocalSessionForRequest"),
  );
  assert(!resolveLocalRequestBlock.includes("current.status === \"authenticated\""), "requests without a valid session must not inherit the last global account");
  const bindDeviceBlock = serverSource.slice(
    serverSource.indexOf('pathname === "/api/account/device/bind"'),
    serverSource.indexOf('pathname === "/api/account/plan"'),
  );
  assert(bindDeviceBlock.includes("resolveRequestWorkspaceData(data, req"), "device binding must resolve the current account workspace from the request session");
  assert(!bindDeviceBlock.includes("bindCurrentDevice(data"), "device binding must not mutate the global root accountControl");
  assert(bindDeviceBlock.includes("accountControl: scopedData.accountControl"), "device binding must sync the scoped accountControl back to admin users");
  assert(bindDeviceBlock.includes("upsertEmailLoginUser"), "device bind endpoint must sync devices back to admin users");
  const upsertUserBlock = serverSource.slice(
    serverSource.indexOf("function upsertEmailLoginUser"),
    serverSource.indexOf("function applyPaidSubscriptionUpgrade"),
  );
  assert(upsertUserBlock.includes("options.accountControl || data.accountControl"), "admin user sync must accept explicit scoped accountControl");
  assert(serverSource.includes("function workspaceIdentityLooksInheritedFromAnotherAccount"), "empty account workspaces must self-heal when they inherited another email identity");
  assert(serverSource.includes("hasAccountWorkspaceBusinessContent"), "workspace identity self-heal must avoid deleting real business content");
  assert(serverSource.includes("function resolveRequestWorkspaceData"), "API state must resolve a workspace from the logged-in account");
  assert(serverSource.includes("accountWorkspaces"), "runtime data must persist business data under per-account workspaces");
  assert(serverSource.includes("workspaceAccountId(data)"), "saveData must detect account workspace payloads");
  assert(serverSource.includes("emptyWorkspace"), "new account workspaces must avoid demo customer-service data");

  const publicState = publicAccountControlState(data, { env });
  assert(publicState.runtimeLicense.blockers.includes("DEVICE_BINDING_REQUIRED"));
  assert.strictEqual(data.adminControl.users[0].devices[0].name, "Browser Login");

  const missingBilling = buildBillingGatewayState(data, { env: { BILLING_PROVIDER: "alipay" } });
  assert.strictEqual(missingBilling.provider.status, "needs_config");
  assert(missingBilling.provider.missing.includes("AIPAY_APP_ID"));
  assert.strictEqual(providerStatus(env).status, "ready");
  const alipayEnvWithoutSeller = { ...env };
  delete alipayEnvWithoutSeller.AIPAY_SELLER_ID;
  assert.strictEqual(providerStatus(alipayEnvWithoutSeller).status, "ready");
  assert.strictEqual(providerStatus(env, "wechat_pay").status, "ready");

  await assertRejectsCode(() => createCheckoutOrder(data, { plan: "free" }, { env }), "CHECKOUT_NOT_REQUIRED");

  let alipayCalled = false;
  const alipayCheckout = await createCheckoutOrder(data, { plan: "plus", email: "<configured>", provider: "alipay" }, {
    env,
    fetchImpl: async (url, request) => {
      alipayCalled = true;
      assert.strictEqual(url, env.AIPAY_GATEWAY_URL);
      assert.strictEqual(request.method, "POST");
      const params = Object.fromEntries(new URLSearchParams(request.body));
      assert.strictEqual(params.method, "alipay.trade.precreate");
      assert.strictEqual(params.app_id, env.AIPAY_APP_ID);
      assert(params.sign);
      const biz = JSON.parse(params.biz_content);
      assert.strictEqual(biz.total_amount, "29.00");
      assert.strictEqual(biz.subject, "lamboo Plus 月度套餐升级");
      return signedAlipayResponse("alipay.trade.precreate", {
        code: "10000",
        msg: "Success",
        out_trade_no: biz.out_trade_no,
        qr_code: "https://qr.alipay.test/plus",
      }, alipayKeys.privateKey);
    },
  });
  assert(alipayCalled);
  assert.strictEqual(alipayCheckout.publicOrder.provider, "alipay");
  assert.strictEqual(alipayCheckout.publicOrder.plan, "plus");
  assert.strictEqual(alipayCheckout.publicOrder.checkoutUrl, "https://qr.alipay.test/plus");
  assert.strictEqual(alipayCheckout.order.qrCode, "https://qr.alipay.test/plus");
  assert.strictEqual(alipayCheckout.order.customerEmail, "boss@example.com");

  alipayCheckout.order.customerEmail = "<configured>";
  assert.strictEqual(repairConfiguredBillingOrderEmails(data), 1);
  assert.strictEqual(alipayCheckout.order.customerEmail, "boss@example.com");

  let alipayRetryCalls = 0;
  const retriedAlipayCheckout = await createCheckoutOrder(data, { plan: "pro", email: "boss@example.com", provider: "alipay" }, {
    env,
    fetchImpl: async (url, request) => {
      alipayRetryCalls += 1;
      if (alipayRetryCalls === 1) {
        const transportError = new Error("socket hang up");
        transportError.code = "ECONNRESET";
        throw transportError;
      }
      const params = Object.fromEntries(new URLSearchParams(request.body));
      const biz = JSON.parse(params.biz_content);
      return signedAlipayResponse("alipay.trade.precreate", {
        code: "10000",
        msg: "Success",
        out_trade_no: biz.out_trade_no,
        qr_code: "https://qr.alipay.test/pro-after-retry",
      }, alipayKeys.privateKey);
    },
  });
  assert.strictEqual(alipayRetryCalls, 2);
  assert.strictEqual(retriedAlipayCheckout.publicOrder.checkoutUrl, "https://qr.alipay.test/pro-after-retry");

  let alipayQueryCalled = false;
  const pendingQuery = await queryAlipayOrder(data, alipayCheckout.order.id, {
    env,
    minimumIntervalMs: 0,
    fetchImpl: async (url, request) => {
      alipayQueryCalled = true;
      assert.strictEqual(url, env.AIPAY_GATEWAY_URL);
      const params = Object.fromEntries(new URLSearchParams(request.body));
      assert.strictEqual(params.method, "alipay.trade.query");
      const biz = JSON.parse(params.biz_content);
      assert.strictEqual(biz.out_trade_no, alipayCheckout.order.id);
      return signedAlipayResponse("alipay.trade.query", {
        code: "10000",
        msg: "Success",
        out_trade_no: biz.out_trade_no,
        trade_status: "WAIT_BUYER_PAY",
        total_amount: "29.00",
        seller_id: env.AIPAY_SELLER_ID,
      }, alipayKeys.privateKey);
    },
  });
  assert(alipayQueryCalled);
  assert.strictEqual(pendingQuery.activated, false);
  assert.strictEqual(pendingQuery.providerStatus, "WAIT_BUYER_PAY");
  assert(pendingQuery.order.providerCheckedAt);

  const pendingQueryWithoutSellerIdentity = await queryAlipayOrder(data, alipayCheckout.order.id, {
    env,
    minimumIntervalMs: 0,
    fetchImpl: async (url, request) => {
      assert.strictEqual(url, env.AIPAY_GATEWAY_URL);
      const params = Object.fromEntries(new URLSearchParams(request.body));
      const biz = JSON.parse(params.biz_content);
      return signedAlipayResponse("alipay.trade.query", {
        code: "10000",
        msg: "Success",
        out_trade_no: biz.out_trade_no,
        trade_status: "WAIT_BUYER_PAY",
        total_amount: "29.00",
      }, alipayKeys.privateKey);
    },
  });
  assert.strictEqual(pendingQueryWithoutSellerIdentity.providerStatus, "WAIT_BUYER_PAY");

  const alipayNotifyWithoutSellerIdentity = {
    app_id: env.AIPAY_APP_ID,
    out_trade_no: alipayCheckout.order.id,
    trade_no: "2026062322000000000000",
    trade_status: "TRADE_SUCCESS",
    total_amount: "29.00",
    sign_type: "RSA2",
  };
  alipayNotifyWithoutSellerIdentity.sign = alipaySignParams(alipayNotifyWithoutSellerIdentity, alipayKeys.privateKey);
  await assertRejectsCode(
    () => Promise.resolve(applyPaymentNotification(data, "alipay", alipayNotifyWithoutSellerIdentity, { env })),
    "ALIPAY_SELLER_IDENTITY_MISSING",
  );

  const alipayNotify = {
    app_id: env.AIPAY_APP_ID,
    out_trade_no: alipayCheckout.order.id,
    trade_no: "2026062322000000000001",
    trade_status: "TRADE_SUCCESS",
    total_amount: "29.00",
    seller_id: env.AIPAY_SELLER_ID,
    sign_type: "RSA2",
  };
  alipayNotify.sign = alipaySignParams(alipayNotify, alipayKeys.privateKey);
  const alipayResult = applyPaymentNotification(data, "alipay", alipayNotify, { env });
  assert.strictEqual(alipayResult.activated, true);
  const alipayUpgrade = applyPaidSubscriptionUpgrade(data, alipayResult, "alipay", { env });
  assert.strictEqual(alipayUpgrade.accountControl.subscription.plan, "plus");
  assert.strictEqual(alipayUpgrade.accountControl.subscription.entitlements.plan, "plus");
  assert.strictEqual(alipayUpgrade.accountControl.subscription.features.longRunningTasks, false);
  assert.strictEqual(alipayUpgrade.accountControl.subscription.paymentProvider, "alipay");
  assert.strictEqual(data.accountControl.subscription.plan, "plus");
  assert.strictEqual(data.accountControl.subscription.paymentProvider, "alipay");
  assert.strictEqual(data.adminControl.users[0].plan, "plus");
  assert.strictEqual(data.adminControl.subscriptions[0].plan, "plus");
  assert.strictEqual(data.adminControl.subscriptions[0].paymentProvider, "alipay");
  assert.strictEqual(data.adminControl.auditEvents[0].action, "subscription_upgraded");
  const duplicateAlipayResult = applyPaymentNotification(data, "alipay", alipayNotify, { env });
  assert.strictEqual(duplicateAlipayResult.activated, false);
  assert.strictEqual(duplicateAlipayResult.idempotent, true);
  applyPaidSubscriptionUpgrade(data, duplicateAlipayResult, "alipay", { env });
  assert.strictEqual(data.adminControl.subscriptions.length, 1);

  let wechatCalled = false;
  const wechatCheckout = await createCheckoutOrder(data, { plan: "pro", email: "boss@example.com", provider: "wechat_pay" }, {
    env,
    fetchImpl: async (url, request) => {
      wechatCalled = true;
      assert.strictEqual(url, "https://api.mch.weixin.qq.com/v3/pay/transactions/native");
      assert.strictEqual(request.method, "POST");
      assert(String(request.headers.Authorization).includes("WECHATPAY2-SHA256-RSA2048"));
      const body = JSON.parse(request.body);
      assert.strictEqual(body.amount.total, 7900);
      assert.strictEqual(body.mchid, env.WECHAT_PAY_MCH_ID);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code_url: "weixin://wxpay/bizpayurl?pr=test",
        }),
      };
    },
  });
  assert(wechatCalled);
  assert.strictEqual(wechatCheckout.publicOrder.provider, "wechat_pay");
  assert.strictEqual(wechatCheckout.publicOrder.checkoutUrl, "weixin://wxpay/bizpayurl?pr=test");
  assert.strictEqual(wechatCheckout.order.qrCode, "weixin://wxpay/bizpayurl?pr=test");

  const wechatResource = encryptWechatResource({
    out_trade_no: wechatCheckout.order.id,
    transaction_id: "4200000000202606230000000001",
    trade_state: "SUCCESS",
    amount: {
      total: 7900,
      payer_total: 7900,
      currency: "CNY",
    },
  }, env.WECHAT_PAY_API_V3_KEY);
  const wechatPayload = {
    id: "notify_test",
    create_time: new Date().toISOString(),
    event_type: "TRANSACTION.SUCCESS",
    resource_type: "encrypt-resource",
    resource: wechatResource,
  };
  const rawWechatBody = JSON.stringify(wechatPayload);
  const wechatResult = applyPaymentNotification(data, "wechat_pay", wechatPayload, {
    env,
    rawBody: rawWechatBody,
    headers: signWechatNotification(rawWechatBody, wechatPlatformKeys.privateKey),
  });
  assert.strictEqual(wechatResult.activated, true);
  const wechatUpgrade = applyPaidSubscriptionUpgrade(data, wechatResult, "wechat_pay", { env });
  assert.strictEqual(wechatUpgrade.accountControl.subscription.plan, "pro");
  assert.strictEqual(wechatUpgrade.accountControl.subscription.entitlements.plan, "pro");
  assert.strictEqual(wechatUpgrade.accountControl.subscription.features.longRunningTasks, true);
  assert.strictEqual(wechatUpgrade.accountControl.subscription.paymentProvider, "wechat_pay");
  assert.strictEqual(data.accountControl.subscription.plan, "pro");
  assert.strictEqual(data.accountControl.subscription.paymentProvider, "wechat_pay");
  assert.strictEqual(data.adminControl.users[0].plan, "pro");
  assert.strictEqual(data.adminControl.subscriptions[0].plan, "pro");
  assert.strictEqual(data.adminControl.subscriptions[0].paymentProvider, "wechat_pay");
  assert.strictEqual(data.adminControl.auditEvents[0].action, "subscription_upgraded");
  const duplicateWechatResult = applyPaymentNotification(data, "wechat_pay", wechatPayload, {
    env,
    rawBody: rawWechatBody,
    headers: signWechatNotification(rawWechatBody, wechatPlatformKeys.privateKey),
  });
  assert.strictEqual(duplicateWechatResult.activated, false);
  assert.strictEqual(duplicateWechatResult.idempotent, true);
  applyPaidSubscriptionUpgrade(data, duplicateWechatResult, "wechat_pay", { env });
  assert.strictEqual(data.adminControl.subscriptions.length, 1);

  console.log("auth-billing regression checks passed: email OTP creates users/subscriptions/devices/audits, and paid orders upgrade subscriptions.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
