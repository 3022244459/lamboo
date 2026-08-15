const crypto = require("crypto");
const fs = require("fs");
const AlipaySdkModule = require("alipay-sdk");

const { SUBSCRIPTION_PLANS, getPlanEntitlements } = require("../hybrid-runtime");

const AlipaySdk = AlipaySdkModule.default || AlipaySdkModule.AlipaySdk || AlipaySdkModule;

const PLAN_PRICES = {
  free: { amount: 0, currency: "cny", interval: "month" },
  plus: { amount: 2900, currency: "cny", interval: "month" },
  pro: { amount: 7900, currency: "cny", interval: "month" },
  business: { amount: 19900, currency: "cny", interval: "month" },
};

const PROVIDER_DOCS = {
  alipay: "https://opendocs.alipay.com/open/194/105072",
  wechat_pay: "https://pay.weixin.qq.com/doc/v3/merchant/4012791857",
  stripe: "https://docs.stripe.com/checkout/quickstart",
};

function safeString(value = "", fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function usableCustomerEmail(...values) {
  for (const value of values) {
    const email = safeString(value, "").toLowerCase();
    if (!email || email === "<configured>") continue;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
  }
  return "";
}

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function nowIso() {
  return new Date().toISOString();
}

function formatYuan(amountFen = 0) {
  return (Number(amountFen || 0) / 100).toFixed(2);
}

function planFor(planId = "") {
  const id = String(planId || "pro").trim().toLowerCase();
  return SUBSCRIPTION_PLANS[id] || SUBSCRIPTION_PLANS.pro;
}

function priceFor(planId = "") {
  return PLAN_PRICES[String(planId || "").toLowerCase()] || null;
}

function configuredPlans(data = {}) {
  return Array.isArray(data.adminControl?.plans) ? data.adminControl.plans : [];
}

function configuredPlanFor(data = {}, planId = "") {
  const plan = planFor(planId);
  const configured = configuredPlans(data).find((item) => item.id === plan.id) || {};
  return {
    ...plan,
    ...configured,
    label: configured.label || plan.label,
    monthlyTokens: Number(configured.monthlyTokens ?? plan.monthlyTokens),
    seats: Number(configured.seats ?? plan.seats ?? 1),
  };
}

function priceForData(data = {}, planId = "") {
  const plan = configuredPlans(data).find((item) => item.id === String(planId || "").toLowerCase());
  if (plan && Number.isFinite(Number(plan.amountCny))) {
    return {
      amount: Math.max(0, Math.round(Number(plan.amountCny || 0) * 100)),
      currency: plan.currency || "cny",
      interval: plan.interval || "month",
    };
  }
  return priceFor(planId);
}

function billingProvider(env = process.env, requestedProvider = "") {
  return String(requestedProvider || env.BILLING_PROVIDER || "alipay").trim().toLowerCase();
}

function firstEnvValue(env = {}, keys = []) {
  for (const key of keys) {
    const value = safeString(env[key], "");
    if (value) return value;
  }
  return "";
}

function secretFromEnvOrFile(env = {}, valueKeys = [], fileKeys = []) {
  const inline = firstEnvValue(env, valueKeys);
  if (inline) return inline;
  const filePath = firstEnvValue(env, fileKeys);
  if (!filePath) return "";
  try {
    return fs.readFileSync(filePath, "utf8").trim();
  } catch (error) {
    const configError = new Error(`Unable to read payment key file: ${filePath}`);
    configError.statusCode = 500;
    configError.code = "PAYMENT_KEY_FILE_UNREADABLE";
    configError.details = { filePath, cause: error.code || "read_failed" };
    throw configError;
  }
}

function resolveAlipayConfig(env = process.env) {
  const gatewayUrl = firstEnvValue(env, ["AIPAY_GATEWAY_URL", "ALIPAY_GATEWAY_URL"])
    || "https://openapi.alipay.com/gateway.do";
  const privateKey = secretFromEnvOrFile(
    env,
    ["AIPAY_PRIVATE_PKCS_KEY", "AIPAY_PRIVATE_KEY", "ALIPAY_PRIVATE_KEY"],
    ["AIPAY_PRIVATE_KEY_FILE", "ALIPAY_PRIVATE_KEY_FILE"],
  );
  return {
    appId: firstEnvValue(env, ["AIPAY_APP_ID", "ALIPAY_APP_ID"]),
    privateKey,
    keyType: resolveAlipayPrivateKeyType(privateKey, firstEnvValue(env, ["AIPAY_KEY_TYPE", "ALIPAY_KEY_TYPE"])),
    alipayPublicKey: secretFromEnvOrFile(
      env,
      ["AIPAY_ALIPAY_PUBLIC_KEY", "ALIPAY_PUBLIC_KEY"],
      ["AIPAY_ALIPAY_PUBLIC_KEY_FILE", "ALIPAY_PUBLIC_KEY_FILE"],
    ),
    sellerId: firstEnvValue(env, ["AIPAY_SELLER_ID", "ALIPAY_SELLER_ID"]),
    sellerEmail: firstEnvValue(env, ["AIPAY_SELLER_EMAIL", "ALIPAY_SELLER_EMAIL"]),
    notifyUrl: firstEnvValue(env, ["AIPAY_NOTIFY_URL", "ALIPAY_NOTIFY_URL"]),
    gatewayUrl,
    timeoutExpress: firstEnvValue(env, ["AIPAY_TIMEOUT_EXPRESS", "ALIPAY_TIMEOUT_EXPRESS"]) || "30m",
    verifySyncResponses: !/^(0|false|no|off)$/i.test(firstEnvValue(env, ["AIPAY_VERIFY_SYNC_RESPONSES", "ALIPAY_VERIFY_SYNC_RESPONSES"]) || "1"),
    mode: gatewayUrl.includes("openapi-sandbox") ? "sandbox" : "merchant",
  };
}

function normalizePrivateKey(value = "", keyType = "PKCS8") {
  const raw = safeString(value, "").replace(/\\n/g, "\n");
  if (!raw) return "";
  if (/BEGIN [A-Z ]*PRIVATE KEY/.test(raw)) return raw;
  const label = String(keyType || "PKCS8").toUpperCase() === "PKCS1" ? "RSA PRIVATE KEY" : "PRIVATE KEY";
  return `-----BEGIN ${label}-----\n${raw.match(/.{1,64}/g)?.join("\n") || raw}\n-----END ${label}-----`;
}

function resolveAlipayPrivateKeyType(value = "", configuredType = "") {
  const explicit = safeString(configuredType, "").toUpperCase();
  if (explicit === "PKCS1" || explicit === "PKCS8") return explicit;
  const raw = safeString(value, "").replace(/\\n/g, "\n");
  if (/BEGIN RSA PRIVATE KEY/.test(raw)) return "PKCS1";
  if (/BEGIN PRIVATE KEY/.test(raw)) return "PKCS8";
  for (const keyType of ["PKCS8", "PKCS1"]) {
    try {
      crypto.createPrivateKey(normalizePrivateKey(raw, keyType));
      return keyType;
    } catch {
      // Try the other supported RSA private-key container.
    }
  }
  return "PKCS8";
}

function normalizePublicKey(value = "") {
  const raw = safeString(value, "").replace(/\\n/g, "\n");
  if (!raw) return "";
  if (/BEGIN [A-Z ]*PUBLIC KEY/.test(raw)) return raw;
  return `-----BEGIN PUBLIC KEY-----\n${raw.match(/.{1,64}/g)?.join("\n") || raw}\n-----END PUBLIC KEY-----`;
}

function providerStatus(env = process.env, requestedProvider = "") {
  const provider = billingProvider(env, requestedProvider);
  if (provider === "alipay") {
    const config = resolveAlipayConfig(env);
    const missing = [];
    if (!config.appId) missing.push("AIPAY_APP_ID");
    if (!config.privateKey) missing.push("AIPAY_PRIVATE_PKCS_KEY");
    if (!config.alipayPublicKey) missing.push("AIPAY_ALIPAY_PUBLIC_KEY");
    if (!config.notifyUrl) missing.push("AIPAY_NOTIFY_URL");
    return {
      provider,
      status: missing.length ? "needs_config" : "ready",
      missing,
      docsUrl: PROVIDER_DOCS.alipay,
      mode: config.mode,
      checkoutModes: ["qr_code", "page_pay"],
    };
  }
  if (provider === "wechat_pay") {
    const missing = [
      "WECHAT_PAY_MCH_ID",
      "WECHAT_PAY_APP_ID",
      "WECHAT_PAY_API_V3_KEY",
      "WECHAT_PAY_MERCHANT_PRIVATE_KEY",
      "WECHAT_PAY_MERCHANT_CERT_SERIAL_NO",
      "WECHAT_PAY_NOTIFY_URL",
    ].filter((key) => !env[key]);
    return {
      provider,
      status: missing.length ? "needs_config" : "ready",
      missing,
      docsUrl: PROVIDER_DOCS.wechat_pay,
      mode: "merchant",
      checkoutModes: ["native_qr"],
    };
  }
  if (provider === "stripe") {
    const missing = [];
    if (!env.STRIPE_SECRET_KEY) missing.push("STRIPE_SECRET_KEY");
    if (!env.STRIPE_SUCCESS_URL) missing.push("STRIPE_SUCCESS_URL");
    if (!env.STRIPE_CANCEL_URL) missing.push("STRIPE_CANCEL_URL");
    return {
      provider,
      status: missing.length ? "needs_config" : "ready",
      missing,
      docsUrl: PROVIDER_DOCS.stripe,
      mode: env.STRIPE_SECRET_KEY?.startsWith("sk_live_") ? "live" : "test",
      checkoutModes: ["hosted_checkout"],
    };
  }
  return {
    provider,
    status: "unsupported",
    missing: ["BILLING_PROVIDER"],
    docsUrl: "",
    mode: "unknown",
    checkoutModes: [],
  };
}

function buildBillingGatewayState(data = {}, options = {}) {
  const env = options.env || process.env;
  const preferredProvider = billingProvider(env);
  const providers = ["alipay", "wechat_pay"].map((provider) => providerStatus(env, provider));
  if (env.STRIPE_SECRET_KEY) providers.push(providerStatus(env, "stripe"));
  const activeProvider = providerStatus(env, preferredProvider);
  const billing = data.billing || {};
  const orders = Array.isArray(billing.orders) ? billing.orders.slice(0, 20) : [];
  return {
    status: activeProvider.status === "ready" ? "ready" : "needs_config",
    provider: activeProvider,
    providers,
    currency: "cny",
    mainlandPayments: {
      preferred: preferredProvider,
      supported: ["alipay", "wechat_pay"],
      ownerVisibleFlow: "扫码支付 -> 支付回调验签 -> 自动开通套餐",
    },
    plans: Object.entries(SUBSCRIPTION_PLANS).map(([id]) => {
      const plan = configuredPlanFor(data, id);
      const price = priceForData(data, id);
      return {
        id,
        label: plan.label,
        monthlyTokens: plan.monthlyTokens,
        seats: plan.seats,
        entitlements: getPlanEntitlements(id),
        amount: price?.amount || 0,
        currency: price?.currency || "cny",
        interval: price?.interval || "month",
      };
    }),
    recentOrders: orders.map(publicOrder),
  };
}

function ensureBillingStore(data = {}) {
  data.billing = data.billing || {};
  data.billing.orders = Array.isArray(data.billing.orders) ? data.billing.orders : [];
  return data.billing;
}

function publicOrder(order = {}) {
  return {
    id: order.id,
    provider: order.provider,
    plan: order.plan,
    status: order.status,
    amount: order.amount,
    currency: order.currency,
    interval: order.interval,
    productType: order.productType || "subscription",
    pluginId: order.pluginId || "",
    pluginQuoteId: order.pluginQuoteId || "",
    checkoutMode: order.checkoutMode,
    checkoutUrl: order.checkoutUrl ? "<created>" : "",
    qrCode: order.qrCode ? "<created>" : "",
    providerOrderId: order.providerOrderId ? "<created>" : "",
    subscriptionAppliedAt: order.subscriptionAppliedAt || "",
    paidAt: order.paidAt || "",
    providerCheckedAt: order.providerCheckedAt || "",
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function publicCheckoutOrder(order = {}) {
  return {
    ...publicOrder(order),
    checkoutUrl: order.checkoutUrl || "",
    qrCode: order.qrCode || "",
  };
}

function getPublicBillingOrder(data = {}, orderId = "") {
  const order = (data.billing?.orders || []).find((item) => item.id === orderId);
  return order ? publicOrder(order) : null;
}

function blockedOrder(reason, details = {}) {
  const error = new Error(reason);
  error.statusCode = details.statusCode || 400;
  error.code = details.code || "BILLING_BLOCKED";
  error.details = details;
  throw error;
}

function createBaseOrder(data, payload, provider, plan, price) {
  const customerEmail = usableCustomerEmail(
    payload.email,
    data.accountControl?.account?.email,
    data.profile?.contactEmail,
    data.profile?.email?.username,
  );
  const accountId = safeString(payload.accountId || data.accountControl?.account?.accountId, "");
  const timestamp = nowIso();
  return {
    id: `bill_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
    accountId,
    provider: provider.provider,
    plan: plan.id,
    status: "pending",
    amount: price.amount,
    currency: price.currency,
    interval: price.interval,
    customerEmail,
    checkoutMode: provider.provider === "wechat_pay" ? "native_qr" : "qr_code",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function pluginQuoteCheckoutSpec(payload = {}) {
  const quote = payload.pluginQuote;
  if (!quote || typeof quote !== "object") return null;
  const pluginId = safeString(quote.pluginId, "");
  const quoteId = safeString(quote.id, "");
  const workspaceId = safeString(quote.workspaceId, "");
  const currency = safeString(quote.currency, "CNY").toUpperCase();
  const amount = Math.max(0, Math.round(Number(quote.subtotalMinor || 0)));
  if (!pluginId || !quoteId || !workspaceId || quote.status !== "approval_required" || !/^[A-Z]{3}$/.test(currency) || amount <= 0) {
    blockedOrder("Plugin quote is incomplete or cannot be checked out.", {
      code: "PLUGIN_QUOTE_CHECKOUT_INVALID",
      statusCode: 409,
    });
  }
  return {
    quote,
    pluginId,
    quoteId,
    workspaceId,
    amount,
    currency,
    pluginName: safeString(quote.pluginName, pluginId),
  };
}

function alipaySignParams(params = {}, privateKey = "") {
  const content = Object.keys(params)
    .filter((key) => key !== "sign" && key !== "sign_type" && params[key] !== undefined && params[key] !== "")
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  const sign = crypto.createSign("RSA-SHA256");
  sign.update(content, "utf8");
  sign.end();
  return sign.sign(normalizePrivateKey(privateKey, resolveAlipayPrivateKeyType(privateKey)), "base64");
}

function verifyAlipaySignature(params = {}, publicKey = "") {
  const signature = safeString(params.sign, "");
  if (!signature) return false;
  const content = Object.keys(params)
    .filter((key) => key !== "sign" && key !== "sign_type" && params[key] !== undefined && params[key] !== "")
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(content, "utf8");
  verifier.end();
  return verifier.verify(normalizePublicKey(publicKey), signature, "base64");
}

function fetchBackedUrllib(fetchImpl) {
  return {
    async request(url, options = {}) {
      const requestUrl = new URL(url);
      const body = new URLSearchParams(requestUrl.searchParams);
      Object.entries(options.data || {}).forEach(([key, value]) => {
        if (value !== undefined && value !== null) body.set(key, String(value));
      });
      requestUrl.search = "";
      const response = await fetchImpl(requestUrl.toString(), {
        method: options.method || "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
          ...(options.headers || {}),
        },
        body: body.toString(),
      });
      const data = typeof response.text === "function"
        ? await response.text()
        : JSON.stringify(await response.json().catch(() => ({})));
      return {
        status: Number(response.status || (response.ok ? 200 : 500)),
        data,
        headers: response.headers || {},
      };
    },
  };
}

function parseAlipaySdkFailure(error = {}, method = "") {
  const serverResult = error.serverResult || {};
  const rawPayload = typeof serverResult === "string"
    ? serverResult
    : safeString(serverResult.data, "");
  if (!rawPayload) return null;
  try {
    const payload = JSON.parse(rawPayload);
    const responseKey = `${method.replace(/\./g, "_")}_response`;
    const result = payload[responseKey] || payload.error_response || payload.response || null;
    if (!result) return null;
    const status = Number(serverResult.status || serverResult.statusCode || 502);
    return {
      response: { ok: status >= 200 && status < 300, status },
      payload,
      result,
    };
  } catch {
    return null;
  }
}

async function invokeAlipayApi({ method, bizContent, config, fetchImpl, includeNotifyUrl = false }) {
  const sdk = new AlipaySdk({
    appId: config.appId,
    privateKey: normalizePrivateKey(config.privateKey, config.keyType),
    alipayPublicKey: normalizePublicKey(config.alipayPublicKey),
    gateway: config.gatewayUrl,
    signType: "RSA2",
    keyType: config.keyType,
    timeout: 15000,
    camelcase: false,
    ...(fetchImpl ? { urllib: fetchBackedUrllib(fetchImpl) } : {}),
  });
  const params = { bizContent: bizContent || {} };
  if (includeNotifyUrl) params.notify_url = config.notifyUrl;
  const maximumAttempts = 2;
  let lastSdkError = null;
  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    try {
      const result = await sdk.exec(method, params, { validateSign: config.verifySyncResponses });
      return {
        response: { ok: true, status: 200 },
        payload: {},
        result,
      };
    } catch (sdkError) {
      const providerFailure = parseAlipaySdkFailure(sdkError, method);
      if (providerFailure) return providerFailure;
      lastSdkError = sdkError;
      if (attempt < maximumAttempts) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const error = new Error("Alipay API request failed");
  error.statusCode = 502;
  error.code = "ALIPAY_API_REQUEST_FAILED";
  error.details = {
    method,
    attempts: maximumAttempts,
    cause: safeString(lastSdkError?.code || lastSdkError?.message || lastSdkError?.errorMessage, "request_failed"),
  };
  throw error;
}

async function createAlipayCheckoutOrder({ order, plan, env, fetchImpl }) {
  const config = resolveAlipayConfig(env);
  const { response, result } = await invokeAlipayApi({
    method: "alipay.trade.precreate",
    bizContent: {
      out_trade_no: order.id,
      total_amount: formatYuan(order.amount),
      subject: order.description || `lamboo ${plan.label} 月度套餐升级`,
      timeout_express: config.timeoutExpress,
    },
    config,
    fetchImpl,
    includeNotifyUrl: true,
  });
  if (!response.ok || result.code !== "10000") {
    const error = new Error(result.sub_msg || result.msg || `Alipay precreate failed with HTTP ${response.status}`);
    error.statusCode = 502;
    error.code = "ALIPAY_PRECREATE_FAILED";
    error.details = { statusCode: response.status, alipayCode: result.code || "", alipaySubCode: result.sub_code || "" };
    throw error;
  }
  return {
    providerOrderId: result.trade_no || "",
    qrCode: result.qr_code || "",
    checkoutUrl: result.qr_code || "",
    rawStatus: result.code || "",
  };
}

function assertAlipayMerchant(config = {}, values = {}, options = {}) {
  const sellerId = safeString(values.seller_id, "");
  const sellerEmail = safeString(values.seller_email, "").toLowerCase();
  const requireIdentity = options.requireIdentity === true;
  if (requireIdentity && (config.sellerId || config.sellerEmail) && !sellerId && !sellerEmail) {
    const error = new Error("支付宝支付通知缺少收款方身份");
    error.statusCode = 400;
    error.code = "ALIPAY_SELLER_IDENTITY_MISSING";
    throw error;
  }
  if (config.sellerId && sellerId && sellerId !== config.sellerId) {
    const error = new Error("支付宝收款方与服务端配置不一致");
    error.statusCode = 500;
    error.code = "ALIPAY_SELLER_ID_MISMATCH";
    throw error;
  }
  if (!config.sellerId && config.sellerEmail && sellerEmail && sellerEmail !== config.sellerEmail.toLowerCase()) {
    const error = new Error("支付宝收款邮箱与服务端配置不一致");
    error.statusCode = 500;
    error.code = "ALIPAY_SELLER_EMAIL_MISMATCH";
    throw error;
  }
}

function updatePendingOrderProviderState(data = {}, orderId = "", providerStatusValue = "") {
  const { orders, index, order } = findOrder(data, orderId);
  if (!order) return null;
  const checkedAt = nowIso();
  orders[index] = {
    ...order,
    providerStatus: providerStatusValue || order.providerStatus || "",
    providerCheckedAt: checkedAt,
    updatedAt: checkedAt,
  };
  return orders[index];
}

async function queryAlipayOrder(data = {}, orderId = "", options = {}) {
  const env = options.env || process.env;
  const config = resolveAlipayConfig(env);
  const provider = providerStatus(env, "alipay");
  if (provider.status !== "ready") {
    blockedOrder("Payment provider is not configured", {
      code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
      statusCode: 400,
      provider: "alipay",
      missing: provider.missing,
    });
  }
  const { order } = findOrder(data, orderId);
  if (!order) {
    const error = new Error("Billing order not found");
    error.statusCode = 404;
    error.code = "BILLING_ORDER_NOT_FOUND";
    throw error;
  }
  if (order.provider !== "alipay") return { order, activated: false, providerStatus: order.providerStatus || "" };
  if (order.status === "paid") return { order, activated: false, idempotent: true, providerStatus: order.providerStatus || "TRADE_SUCCESS" };
  const minimumIntervalMs = Math.max(0, Number(options.minimumIntervalMs ?? 2500));
  const previousCheck = Date.parse(order.providerCheckedAt || "");
  if (Number.isFinite(previousCheck) && Date.now() - previousCheck < minimumIntervalMs) {
    return { order, activated: false, throttled: true, providerStatus: order.providerStatus || "" };
  }
  const { response, result } = await invokeAlipayApi({
    method: "alipay.trade.query",
    bizContent: { out_trade_no: order.id },
    config,
    fetchImpl: options.fetchImpl,
  });
  if (!response.ok || result.code !== "10000") {
    if (result.sub_code === "ACQ.TRADE_NOT_EXIST") {
      const pendingOrder = updatePendingOrderProviderState(data, order.id, "TRADE_NOT_EXIST");
      return { order: pendingOrder, activated: false, providerStatus: "TRADE_NOT_EXIST" };
    }
    const error = new Error(result.sub_msg || result.msg || `Alipay query failed with HTTP ${response.status}`);
    error.statusCode = 502;
    error.code = "ALIPAY_QUERY_FAILED";
    error.details = { statusCode: response.status, alipayCode: result.code || "", alipaySubCode: result.sub_code || "" };
    throw error;
  }
  if (safeString(result.out_trade_no, "") !== order.id) {
    const error = new Error("Alipay query order number does not match");
    error.statusCode = 400;
    error.code = "ALIPAY_QUERY_ORDER_MISMATCH";
    throw error;
  }
  assertOrderAmount(order, Math.round(Number(result.total_amount || 0) * 100));
  assertAlipayMerchant(config, result);
  const status = safeString(result.trade_status, "");
  if (status === "TRADE_SUCCESS" || status === "TRADE_FINISHED") {
    const wasPaid = order.status === "paid";
    const paidOrder = markOrderPaid(data, order.id, {
      providerStatus: status,
      providerOrderId: result.trade_no,
    });
    paidOrder.providerCheckedAt = nowIso();
    return { order: paidOrder, activated: !wasPaid, idempotent: wasPaid, providerStatus: status };
  }
  if (status === "TRADE_CLOSED") {
    const { orders, index } = findOrder(data, order.id);
    const closedAt = nowIso();
    orders[index] = { ...orders[index], status: "closed", providerStatus: status, providerCheckedAt: closedAt, updatedAt: closedAt };
    return { order: orders[index], activated: false, providerStatus: status };
  }
  const pendingOrder = updatePendingOrderProviderState(data, order.id, status || "WAIT_BUYER_PAY");
  return { order: pendingOrder, activated: false, providerStatus: pendingOrder.providerStatus };
}

function buildWechatAuthorization({ method, urlPath, body, env, timestamp = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(16).toString("hex") }) {
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(message, "utf8");
  signer.end();
  const signature = signer.sign(normalizePrivateKey(env.WECHAT_PAY_MERCHANT_PRIVATE_KEY), "base64");
  return {
    timestamp,
    nonce,
    signature,
    header: `WECHATPAY2-SHA256-RSA2048 mchid="${env.WECHAT_PAY_MCH_ID}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${env.WECHAT_PAY_MERCHANT_CERT_SERIAL_NO}"`,
  };
}

async function createWechatNativeCheckoutOrder({ order, plan, env, fetchImpl = fetch }) {
  const url = "https://api.mch.weixin.qq.com/v3/pay/transactions/native";
  const urlPath = "/v3/pay/transactions/native";
  const body = JSON.stringify({
    mchid: env.WECHAT_PAY_MCH_ID,
    appid: env.WECHAT_PAY_APP_ID,
    description: order.description || `lamboo ${plan.label} 月度套餐升级`,
    out_trade_no: order.id,
    notify_url: env.WECHAT_PAY_NOTIFY_URL,
    amount: {
      total: order.amount,
      currency: "CNY",
    },
  });
  const auth = buildWechatAuthorization({ method: "POST", urlPath, body, env });
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: auth.header,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.code_url) {
    const error = new Error(payload.message || `WeChat Pay native order failed with HTTP ${response.status}`);
    error.statusCode = 502;
    error.code = "WECHAT_NATIVE_ORDER_FAILED";
    error.details = { statusCode: response.status, wechatCode: payload.code || "" };
    throw error;
  }
  return {
    providerOrderId: payload.prepay_id || "",
    qrCode: payload.code_url || "",
    checkoutUrl: payload.code_url || "",
    rawStatus: "code_url_created",
  };
}

async function createStripeCheckoutSession({ order, plan, price, customerEmail, successUrl, cancelUrl, env, fetchImpl = fetch }) {
  const form = new URLSearchParams();
  const recurring = price.interval !== "one_time";
  form.set("mode", recurring ? "subscription" : "payment");
  form.set("success_url", successUrl);
  form.set("cancel_url", cancelUrl);
  if (customerEmail) form.set("customer_email", customerEmail);
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", price.currency);
  if (recurring) form.set("line_items[0][price_data][recurring][interval]", price.interval);
  form.set("line_items[0][price_data][product_data][name]", order?.description || `lamboo ${plan.label}`);
  form.set("line_items[0][price_data][unit_amount]", String(price.amount));
  form.set("metadata[plan]", plan.id);
  form.set("metadata[product]", "lamboo");

  const response = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error?.message || `Stripe checkout failed with HTTP ${response.status}`);
    error.statusCode = 502;
    error.code = "STRIPE_CHECKOUT_FAILED";
    error.details = { statusCode: response.status, stripeError: payload.error?.type || "" };
    throw error;
  }
  return {
    providerOrderId: payload.id || "",
    checkoutUrl: payload.url || "",
    rawStatus: payload.status || "",
  };
}

async function createCheckoutOrder(data = {}, payload = {}, options = {}) {
  const env = options.env || process.env;
  const pluginCheckout = pluginQuoteCheckoutSpec(payload);
  const pluginQuote = pluginCheckout?.quote || null;
  const plan = pluginCheckout
    ? { id: `plugin_${pluginCheckout.pluginId}`, label: pluginCheckout.pluginName }
    : configuredPlanFor(data, payload.plan || payload.planId);
  const price = pluginCheckout
    ? {
        amount: pluginCheckout.amount,
        currency: pluginCheckout.currency.toLowerCase(),
        interval: "one_time",
      }
    : priceForData(data, plan.id);
  if (!price || price.amount <= 0) {
    blockedOrder("This plan does not require checkout", {
      code: "CHECKOUT_NOT_REQUIRED",
      statusCode: 400,
      plan: plan.id,
    });
  }
  if (!pluginCheckout && plan.id === "enterprise") {
    blockedOrder("Enterprise plan requires sales confirmation", {
      code: "CONTACT_SALES_REQUIRED",
      statusCode: 400,
      plan: plan.id,
    });
  }
  const provider = providerStatus(env, payload.provider || payload.paymentProvider);
  if (provider.status !== "ready") {
    blockedOrder("Payment provider is not configured", {
      code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
      statusCode: 400,
      provider: provider.provider,
      missing: provider.missing,
      docsUrl: provider.docsUrl,
    });
  }

  const order = createBaseOrder(data, payload, provider, plan, price);
  if (pluginCheckout) {
    order.productType = "plugin";
    order.pluginId = pluginCheckout.pluginId;
    order.pluginQuoteId = pluginCheckout.quoteId;
    order.workspaceId = pluginCheckout.workspaceId;
    order.description = `lamboo 插件权益：${pluginCheckout.pluginName}`;
    order.metadata = {
      pluginQuoteId: order.pluginQuoteId,
      pluginId: order.pluginId,
      workspaceId: order.workspaceId,
    };
  }
  let checkout;
  if (provider.provider === "alipay") {
    checkout = await createAlipayCheckoutOrder({ order, plan, env, fetchImpl: options.fetchImpl });
  } else if (provider.provider === "wechat_pay") {
    checkout = await createWechatNativeCheckoutOrder({ order, plan, env, fetchImpl: options.fetchImpl });
  } else if (provider.provider === "stripe") {
    checkout = await createStripeCheckoutSession({
      order,
      plan,
      price,
      customerEmail: order.customerEmail,
      successUrl: env.STRIPE_SUCCESS_URL,
      cancelUrl: env.STRIPE_CANCEL_URL,
      env,
      fetchImpl: options.fetchImpl,
    });
  } else {
    blockedOrder("Unsupported payment provider", {
      code: "PAYMENT_PROVIDER_UNSUPPORTED",
      statusCode: 400,
      provider: provider.provider,
    });
  }

  order.providerOrderId = checkout.providerOrderId;
  order.checkoutUrl = checkout.checkoutUrl;
  order.qrCode = checkout.qrCode || "";
  order.providerStatus = checkout.rawStatus;
  ensureBillingStore(data).orders.unshift(order);
  data.billing.orders = data.billing.orders.slice(0, 100);
  return {
    order,
    publicOrder: publicCheckoutOrder(order),
  };
}

function findOrder(data = {}, orderId = "") {
  const orders = ensureBillingStore(data).orders;
  const index = orders.findIndex((order) => order.id === orderId);
  return { orders, index, order: index >= 0 ? orders[index] : null };
}

function assertOrderAmount(order, paidAmountFen) {
  if (Number(order.amount) !== Number(paidAmountFen)) {
    const error = new Error("Payment amount does not match order amount");
    error.statusCode = 400;
    error.code = "PAYMENT_AMOUNT_MISMATCH";
    error.details = { orderAmount: order.amount, paidAmount: paidAmountFen };
    throw error;
  }
}

function markOrderPaid(data = {}, orderId = "", details = {}) {
  const { orders, index, order } = findOrder(data, orderId);
  if (!order) {
    const error = new Error("Billing order not found");
    error.statusCode = 404;
    error.code = "BILLING_ORDER_NOT_FOUND";
    throw error;
  }
  if (order.status === "paid") return order;
  const paidAt = nowIso();
  orders[index] = {
    ...order,
    status: "paid",
    providerStatus: details.providerStatus || "paid",
    providerOrderId: details.providerOrderId || order.providerOrderId || "",
    paidAt,
    updatedAt: paidAt,
    paymentNotification: {
      receivedAt: paidAt,
      provider: order.provider,
      transactionId: details.providerOrderId || "",
      rawStatus: details.providerStatus || "",
    },
  };
  return orders[index];
}

function applyAlipayNotification(data = {}, params = {}, options = {}) {
  const env = options.env || process.env;
  const config = resolveAlipayConfig(env);
  if (!verifyAlipaySignature(params, config.alipayPublicKey)) {
    const error = new Error("Alipay notification signature verification failed");
    error.statusCode = 401;
    error.code = "ALIPAY_NOTIFY_SIGNATURE_INVALID";
    throw error;
  }
  if (safeString(params.app_id, "") !== config.appId) {
    const error = new Error("Alipay app_id does not match");
    error.statusCode = 400;
    error.code = "ALIPAY_NOTIFY_APP_ID_MISMATCH";
    throw error;
  }
  assertAlipayMerchant(config, params, { requireIdentity: true });
  const orderId = safeString(params.out_trade_no, "");
  const { order } = findOrder(data, orderId);
  if (!order) {
    const error = new Error("Alipay order not found");
    error.statusCode = 404;
    error.code = "ALIPAY_ORDER_NOT_FOUND";
    throw error;
  }
  assertOrderAmount(order, Math.round(Number(params.total_amount || 0) * 100));
  const status = safeString(params.trade_status, "");
  if (status !== "TRADE_SUCCESS" && status !== "TRADE_FINISHED") {
    return { order, activated: false, providerStatus: status };
  }
  const wasPaid = order.status === "paid";
  const paidOrder = markOrderPaid(data, orderId, {
    providerStatus: status,
    providerOrderId: params.trade_no,
  });
  return { order: paidOrder, activated: !wasPaid, idempotent: wasPaid, providerStatus: status };
}

function verifyWechatNotificationSignature({ headers = {}, rawBody = "", env = process.env }) {
  const publicKey = normalizePublicKey(env.WECHAT_PAY_PLATFORM_PUBLIC_KEY || env.WECHAT_PAY_PLATFORM_CERTIFICATE || "");
  if (!publicKey) {
    const error = new Error("WeChat Pay platform public key is required for notification verification");
    error.statusCode = 400;
    error.code = "WECHAT_PLATFORM_PUBLIC_KEY_REQUIRED";
    throw error;
  }
  const timestamp = headers["wechatpay-timestamp"] || headers["Wechatpay-Timestamp"];
  const nonce = headers["wechatpay-nonce"] || headers["Wechatpay-Nonce"];
  const signature = headers["wechatpay-signature"] || headers["Wechatpay-Signature"];
  const message = `${timestamp}\n${nonce}\n${rawBody}\n`;
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(message, "utf8");
  verifier.end();
  return verifier.verify(publicKey, signature, "base64");
}

function decryptWechatResource(resource = {}, apiV3Key = "") {
  const key = Buffer.from(apiV3Key, "utf8");
  if (key.length !== 32) {
    const error = new Error("WECHAT_PAY_API_V3_KEY must be 32 bytes for AES-256-GCM");
    error.statusCode = 400;
    error.code = "WECHAT_API_V3_KEY_INVALID";
    throw error;
  }
  const ciphertext = Buffer.from(resource.ciphertext || "", "base64");
  const authTag = ciphertext.subarray(ciphertext.length - 16);
  const encrypted = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, resource.nonce || "");
  if (resource.associated_data) decipher.setAAD(Buffer.from(resource.associated_data, "utf8"));
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  return JSON.parse(decrypted);
}

function applyWechatNotification(data = {}, payload = {}, options = {}) {
  const env = options.env || process.env;
  const rawBody = options.rawBody || JSON.stringify(payload);
  if (!options.skipSignatureVerification && !verifyWechatNotificationSignature({ headers: options.headers || {}, rawBody, env })) {
    const error = new Error("WeChat Pay notification signature verification failed");
    error.statusCode = 401;
    error.code = "WECHAT_NOTIFY_SIGNATURE_INVALID";
    throw error;
  }
  const decrypted = payload.resource?.ciphertext
    ? decryptWechatResource(payload.resource, env.WECHAT_PAY_API_V3_KEY)
    : payload.resource || payload;
  const orderId = safeString(decrypted.out_trade_no, "");
  const { order } = findOrder(data, orderId);
  if (!order) {
    const error = new Error("WeChat Pay order not found");
    error.statusCode = 404;
    error.code = "WECHAT_ORDER_NOT_FOUND";
    throw error;
  }
  const paidAmount = Number(decrypted.amount?.payer_total ?? decrypted.amount?.total ?? 0);
  assertOrderAmount(order, paidAmount);
  const status = safeString(decrypted.trade_state, "");
  if (status !== "SUCCESS") {
    return { order, activated: false, providerStatus: status };
  }
  const wasPaid = order.status === "paid";
  const paidOrder = markOrderPaid(data, orderId, {
    providerStatus: status,
    providerOrderId: decrypted.transaction_id,
  });
  return { order: paidOrder, activated: !wasPaid, idempotent: wasPaid, providerStatus: status };
}

function applyPaymentNotification(data = {}, provider = "", payload = {}, options = {}) {
  const normalizedProvider = billingProvider(options.env || process.env, provider);
  if (normalizedProvider === "alipay") return applyAlipayNotification(data, payload, options);
  if (normalizedProvider === "wechat_pay") return applyWechatNotification(data, payload, options);
  const error = new Error("Payment notification provider is unsupported");
  error.statusCode = 400;
  error.code = "PAYMENT_NOTIFY_PROVIDER_UNSUPPORTED";
  throw error;
}

module.exports = {
  PLAN_PRICES,
  alipaySignParams,
  applyPaymentNotification,
  buildBillingGatewayState,
  buildWechatAuthorization,
  createCheckoutOrder,
  decryptWechatResource,
  getPublicBillingOrder,
  planFor,
  priceFor,
  providerStatus,
  publicCheckoutOrder,
  publicOrder,
  queryAlipayOrder,
  resolveAlipayConfig,
  verifyAlipaySignature,
  verifyWechatNotificationSignature,
};
