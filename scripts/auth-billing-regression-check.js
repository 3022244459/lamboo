const assert = require("assert");
const crypto = require("crypto");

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
} = require("../packages/billing-gateway");
const {
  loginAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("../packages/account-control");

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
    ALIPAY_APP_ID: "2026000000000001",
    ALIPAY_PRIVATE_KEY: alipayKeys.privateKey,
    ALIPAY_PUBLIC_KEY: alipayKeys.publicKey,
    ALIPAY_NOTIFY_URL: "https://control.test/api/billing/notify/alipay",
    ALIPAY_GATEWAY_URL: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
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

  const accountControl = loginAccount(data, {
    email: verified.email,
    sessionHash: verified.sessionHash,
    loginMethod: "email_otp",
  }, { env });
  assert.strictEqual(accountControl.account.status, "authenticated");
  assert.strictEqual(accountControl.account.loginMethod, "email_otp");
  assert.strictEqual(data.accountControl.sessions[0].method, "email_otp");
  assert.strictEqual(data.accountControl.sessions[0].tokenHash, verified.sessionHash);

  const publicState = publicAccountControlState(data, { env });
  assert(publicState.runtimeLicense.blockers.includes("DEVICE_BINDING_REQUIRED"));

  const missingBilling = buildBillingGatewayState(data, { env: { BILLING_PROVIDER: "alipay" } });
  assert.strictEqual(missingBilling.provider.status, "needs_config");
  assert(missingBilling.provider.missing.includes("ALIPAY_APP_ID"));
  assert.strictEqual(providerStatus(env).status, "ready");
  assert.strictEqual(providerStatus(env, "wechat_pay").status, "ready");

  await assertRejectsCode(() => createCheckoutOrder(data, { plan: "free" }, { env }), "CHECKOUT_NOT_REQUIRED");

  let alipayCalled = false;
  const alipayCheckout = await createCheckoutOrder(data, { plan: "plus", email: "boss@example.com", provider: "alipay" }, {
    env,
    fetchImpl: async (url, request) => {
      alipayCalled = true;
      assert.strictEqual(url, env.ALIPAY_GATEWAY_URL);
      assert.strictEqual(request.method, "POST");
      const params = Object.fromEntries(new URLSearchParams(request.body));
      assert.strictEqual(params.method, "alipay.trade.precreate");
      assert.strictEqual(params.app_id, env.ALIPAY_APP_ID);
      assert(params.sign);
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
  assert.strictEqual(alipayCheckout.publicOrder.provider, "alipay");
  assert.strictEqual(alipayCheckout.publicOrder.plan, "plus");
  assert.strictEqual(alipayCheckout.publicOrder.checkoutUrl, "https://qr.alipay.test/plus");
  assert.strictEqual(alipayCheckout.order.qrCode, "https://qr.alipay.test/plus");

  const alipayNotify = {
    app_id: env.ALIPAY_APP_ID,
    out_trade_no: alipayCheckout.order.id,
    trade_no: "2026062322000000000001",
    trade_status: "TRADE_SUCCESS",
    total_amount: "29.00",
    seller_id: "2088000000000000",
    sign_type: "RSA2",
  };
  alipayNotify.sign = alipaySignParams(alipayNotify, alipayKeys.privateKey);
  const alipayResult = applyPaymentNotification(data, "alipay", alipayNotify, { env });
  assert.strictEqual(alipayResult.activated, true);
  const duplicateAlipayResult = applyPaymentNotification(data, "alipay", alipayNotify, { env });
  assert.strictEqual(duplicateAlipayResult.activated, false);
  assert.strictEqual(duplicateAlipayResult.idempotent, true);
  updateSubscriptionPlan(data, {
    plan: alipayResult.order.plan,
    activatedByOrderId: alipayResult.order.id,
    paymentProvider: "alipay",
  }, { env });
  assert.strictEqual(data.accountControl.subscription.plan, "plus");
  assert.strictEqual(data.accountControl.subscription.paymentProvider, "alipay");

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
  const duplicateWechatResult = applyPaymentNotification(data, "wechat_pay", wechatPayload, {
    env,
    rawBody: rawWechatBody,
    headers: signWechatNotification(rawWechatBody, wechatPlatformKeys.privateKey),
  });
  assert.strictEqual(duplicateWechatResult.activated, false);
  assert.strictEqual(duplicateWechatResult.idempotent, true);
  updateSubscriptionPlan(data, {
    plan: wechatResult.order.plan,
    activatedByOrderId: wechatResult.order.id,
    paymentProvider: "wechat_pay",
  }, { env });
  assert.strictEqual(data.accountControl.subscription.plan, "pro");
  assert.strictEqual(data.accountControl.subscription.paymentProvider, "wechat_pay");

  console.log("auth-billing regression checks passed: email OTP, Alipay, WeChat Pay, and subscription activation are wired.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
