const assert = require("node:assert/strict");
const crypto = require("crypto");

const {
  bindCurrentDevice,
  consumeAccountTokens,
  loginAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("../packages/account-control");
const {
  alipaySignParams,
  applyPaymentNotification,
  createCheckoutOrder,
} = require("../packages/billing-gateway");
const { buildCommercialLifecycleState } = require("../packages/commercial-loop");
const { preflightModelGateway } = require("../server");

function createRsaPair() {
  return crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

function sampleData() {
  return {
    tenant: { name: "Lamboo Commercial Test" },
    profile: {
      ownerName: "Owner",
      email: { username: "owner@example.com" },
    },
    hybrid: {
      subscription: { plan: "free", monthlyTokens: 50000, seats: 1 },
      usage: { monthlyTokensUsed: 0 },
    },
    billing: { orders: [] },
  };
}

async function main() {
  const keys = createRsaPair();
  const env = {
    MODEL_GATEWAY_ENFORCEMENT: "strict",
    APP_DEVICE_ID: "commercial-loop-regression-device",
    APP_DEVICE_NAME: "Commercial Loop Laptop",
    DESKTOP_RUNTIME: "1",
    BILLING_PROVIDER: "alipay",
    ALIPAY_APP_ID: "2026000000000001",
    ALIPAY_PRIVATE_KEY: keys.privateKey,
    ALIPAY_PUBLIC_KEY: keys.publicKey,
    ALIPAY_SELLER_ID: "2088000000000000",
    ALIPAY_NOTIFY_URL: "https://control.test/api/billing/notify/alipay",
    ALIPAY_GATEWAY_URL: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
    ALIPAY_VERIFY_SYNC_RESPONSES: "0",
  };
  const data = sampleData();

  let lifecycle = buildCommercialLifecycleState(data, { env });
  assert.equal(lifecycle.status, "blocked");
  assert.equal(lifecycle.nextAction.id, "login");

  loginAccount(data, { email: "owner@example.com", displayName: "Owner" }, { env });
  lifecycle = buildCommercialLifecycleState(data, { env });
  assert.equal(lifecycle.nextAction.id, "bind_device");

  bindCurrentDevice(data, {}, { env });
  lifecycle = buildCommercialLifecycleState(data, { env });
  assert.equal(lifecycle.status, "ready");
  assert.equal(lifecycle.nextAction.id, "run_mission");

  const checkout = await createCheckoutOrder(data, { plan: "plus", provider: "alipay", email: "owner@example.com" }, {
    env,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        alipay_trade_precreate_response: {
          code: "10000",
          msg: "Success",
          qr_code: "https://qr.alipay.test/plus",
        },
      }),
    }),
  });
  assert.equal(checkout.publicOrder.status, "pending");
  assert.equal(checkout.publicOrder.checkoutUrl, "https://qr.alipay.test/plus");

  const notify = {
    app_id: env.ALIPAY_APP_ID,
    out_trade_no: checkout.order.id,
    trade_no: "2026062422000000000001",
    trade_status: "TRADE_SUCCESS",
    total_amount: "29.00",
    seller_id: env.ALIPAY_SELLER_ID,
    sign_type: "RSA2",
  };
  notify.sign = alipaySignParams(notify, keys.privateKey);
  const payment = applyPaymentNotification(data, "alipay", notify, { env });
  assert.equal(payment.activated, true);

  updateSubscriptionPlan(data, {
    plan: payment.order.plan,
    activatedByOrderId: payment.order.id,
    paymentProvider: "alipay",
  }, { env });
  let accountState = publicAccountControlState(data, { env });
  assert.equal(accountState.subscription.plan, "plus");
  assert.equal(accountState.subscription.status, "active");
  assert.ok(Date.parse(accountState.subscription.cycleEnd) > Date.now());

  accountState = consumeAccountTokens(data, { tokens: 1234, reason: "ceo_mission_plan", missionId: "mission_paid" }, { env });
  assert.equal(accountState.quota.usedTokens, 1234);

  data.accountControl.subscription.cycleEnd = new Date(Date.now() - 1000).toISOString();
  lifecycle = buildCommercialLifecycleState(data, { env });
  assert.equal(lifecycle.status, "blocked");
  assert.equal(lifecycle.nextAction.id, "renew_subscription");
  assert.throws(
    () => consumeAccountTokens(data, { tokens: 1, reason: "expired" }, { env }),
    /Subscription expired/,
  );
  assert.throws(
    () => preflightModelGateway(data, { provider: "deepseek", model: "deepseek-chat", estimatedTokens: 10 }, { env }),
    /Model gateway blocked/,
  );

  updateSubscriptionPlan(data, {
    plan: "plus",
    activatedByOrderId: "manual_renewal_test",
    paymentProvider: "alipay",
  }, { env });
  lifecycle = buildCommercialLifecycleState(data, { env });
  assert.equal(lifecycle.status, "ready");
  assert.equal(lifecycle.nextAction.id, "run_mission");

  console.log("Commercial loop regression passed: login, device binding, paid activation, token usage, expiration block, and renewal recovery are wired.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
