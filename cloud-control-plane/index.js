const crypto = require("crypto");

const {
  bindCurrentDevice,
  consumeAccountTokens,
  loginAccount,
  logoutAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("../packages/account-control");
const {
  createEmailAuthChallenge,
  verifyEmailAuthChallenge,
} = require("../packages/auth-control");
const {
  applyPaymentNotification,
  buildBillingGatewayState,
  createCheckoutOrder,
  getPublicBillingOrder,
  publicOrder,
  queryAlipayOrder,
} = require("../packages/billing-gateway");
const {
  buildAdminDashboard,
  buildAdminSection,
  exportAdminSectionCsv,
  updateAdminPlanConfig,
} = require("../packages/admin-control");
const {
  SUBSCRIPTION_PLANS,
  checkPlanEntitlements,
  estimateMissionTokens,
} = require("../packages/hybrid-runtime");

function nowIso() {
  return new Date().toISOString();
}

function safeString(value = "", fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function modelUnitCostCny(provider = "") {
  const key = String(provider || "").toLowerCase();
  if (key === "deepseek") return 8;
  if (key === "gemini") return 10;
  if (key === "openai") return 35;
  return 12;
}

function estimateModelGatewayTokens(payload = {}) {
  const explicitInput = Number(payload.estimatedInputTokens || payload.inputTokens || 0);
  const explicitOutput = Number(payload.estimatedOutputTokens || payload.outputTokens || 0);
  const hybridEstimate = estimateMissionTokens({
    ...payload,
    prompt: payload.prompt || payload.content || buildModelGatewayPrompt(payload),
  });
  if (explicitInput > 0 || explicitOutput > 0) {
    const promptTokens = Math.max(0, explicitInput);
    const outputReserve = Math.max(1, explicitOutput || hybridEstimate.outputReserve || 800);
    return {
      ...hybridEstimate,
      promptTokens,
      outputReserve,
      estimatedTotalTokens: promptTokens + outputReserve,
      source: "explicit_gateway_estimate",
    };
  }
  return {
    ...hybridEstimate,
    source: "heuristic_gateway_estimate",
  };
}

function estimateModelGatewayCost(provider = "", tokens = 0) {
  const unitCostCnyPerMTok = modelUnitCostCny(provider);
  return {
    unitCostCnyPerMTok,
    estimatedCostCny: Number(((Number(tokens || 0) / 1000000) * unitCostCnyPerMTok).toFixed(4)),
  };
}

function modelGatewayProviderConfig(env = process.env, requestedProvider = "") {
  const provider = String(requestedProvider || env.MODEL_GATEWAY_PROVIDER || env.CEO_DISPATCH_PROVIDER || "deepseek").trim().toLowerCase();
  if (provider === "deepseek") {
    return {
      provider,
      model: env.DEEPSEEK_MODEL || "deepseek-v4-pro",
      apiKey: env.DEEPSEEK_API_KEY || "",
      baseUrl: String(env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, ""),
    };
  }
  if (provider === "openai") {
    return {
      provider,
      model: env.OPENAI_MODEL || "gpt-5.5",
      apiKey: env.OPENAI_API_KEY || "",
      baseUrl: String(env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    };
  }
  if (provider === "gemini") {
    return {
      provider,
      model: env.GEMINI_MODEL || "gemini-3.1-flash-lite",
      apiKey: env.GEMINI_API_KEY || "",
      baseUrl: String(env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, ""),
    };
  }
  return { provider, model: "", apiKey: "", baseUrl: "" };
}

function buildModelGatewayPrompt(payload = {}) {
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  if (messages.length) {
    return messages.map((message) => `${message.role || "user"}: ${message.content || ""}`).join("\n");
  }
  return [
    payload.intent,
    payload.summary || payload.sanitizedSummary,
    payload.prompt,
    payload.content,
  ].filter(Boolean).join("\n\n");
}

function sessionSecret(env = process.env) {
  return env.APP_AUTH_SECRET || env.CLOUD_CONTROL_PLANE_SECRET || env.DEEPSEEK_API_KEY || "lamboo-cloud-control-plane-secret";
}

function hashSessionToken(token = "", env = process.env) {
  return crypto.createHmac("sha256", sessionSecret(env)).update(String(token || "")).digest("hex");
}

function defaultCloudData() {
  return {
    product: "lamboo",
    schemaVersion: 1,
    createdAt: nowIso(),
    auth: { accountControl: { authChallenges: [] } },
    users: [],
    billing: { orders: [] },
    adminControl: { auditEvents: [], tokenGrants: [], tokenUsage: [] },
    cloudAudit: [],
  };
}

function ensureCloudData(data = {}) {
  const next = data && typeof data === "object" ? data : defaultCloudData();
  next.product = next.product || "lamboo";
  next.schemaVersion = Number(next.schemaVersion || 1);
  next.auth = next.auth || { accountControl: { authChallenges: [] } };
  next.auth.accountControl = next.auth.accountControl || { authChallenges: [] };
  next.users = Array.isArray(next.users) ? next.users : [];
  next.billing = next.billing || {};
  next.billing.orders = Array.isArray(next.billing.orders) ? next.billing.orders : [];
  next.adminControl = next.adminControl || {};
  next.adminControl.plans = Array.isArray(next.adminControl.plans) ? next.adminControl.plans : [];
  next.adminControl.auditEvents = Array.isArray(next.adminControl.auditEvents) ? next.adminControl.auditEvents : [];
  next.adminControl.tokenGrants = Array.isArray(next.adminControl.tokenGrants) ? next.adminControl.tokenGrants : [];
  next.adminControl.tokenUsage = Array.isArray(next.adminControl.tokenUsage) ? next.adminControl.tokenUsage : [];
  next.cloudAudit = Array.isArray(next.cloudAudit) ? next.cloudAudit : [];
  return next;
}

function planFor(planId = "") {
  const key = String(planId || "free").trim().toLowerCase();
  return SUBSCRIPTION_PLANS[key] || SUBSCRIPTION_PLANS.free;
}

function positiveNumberOrFallback(values = [], fallback = 0) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0) return number;
  }
  const fallbackNumber = Number(fallback);
  return Number.isFinite(fallbackNumber) && fallbackNumber > 0 ? fallbackNumber : 0;
}

function cloudPlanFor(data = {}, planId = "") {
  const cloud = ensureCloudData(data);
  const base = planFor(planId);
  const configured = cloud.adminControl.plans.find((plan) => plan.id === base.id) || {};
  return {
    ...base,
    ...configured,
    label: configured.label || base.label,
    monthlyTokens: Number(configured.monthlyTokens ?? base.monthlyTokens),
    seats: Number(configured.seats ?? base.seats ?? 1),
    desktopDeviceLimit: Math.max(0, Number(configured.desktopDeviceLimit ?? configured.deviceLimits?.desktop ?? 1)),
    mobileDeviceLimit: Math.max(0, Number(configured.mobileDeviceLimit ?? configured.deviceLimits?.mobile ?? 1)),
  };
}

function accountIdForEmail(email = "") {
  return `acct_${stableHash(String(email || "").toLowerCase()).slice(0, 16)}`;
}

function workspaceIdForName(name = "") {
  return `wk_${stableHash(name || "workspace").slice(0, 12)}`;
}

function createUserRecord(payload = {}) {
  const email = safeString(payload.email, "");
  const displayName = safeString(payload.displayName, email.split("@")[0] || "Customer");
  const workspaceName = safeString(payload.workspaceName, `${displayName} Workspace`);
  const plan = planFor(payload.plan || "free");
  const accountId = safeString(payload.accountId, accountIdForEmail(email || displayName));
  const userData = {
    tenant: { name: workspaceName },
    profile: {
      ownerName: displayName,
      email: { username: email },
    },
    accountControl: {
      account: {
        status: "guest",
        accountId,
        email,
        displayName,
        workspaceId: workspaceIdForName(workspaceName),
        workspaceName,
        loginMethod: "",
        lastLoginAt: "",
      },
      subscription: {
        plan: plan.id,
        label: plan.label,
        status: "active",
        monthlyTokens: Number(payload.monthlyTokens || plan.monthlyTokens),
        seats: Number(payload.seats || plan.seats || 1),
      },
      usage: {
        monthlyTokensUsed: 0,
        events: [],
      },
      devices: [],
      sessions: [],
    },
    billing: { orders: [] },
    modelGateway: { calls: [] },
  };
  return {
    accountId,
    email,
    displayName,
    workspaceName,
    status: "active",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    data: userData,
  };
}

function findUserByEmail(data = {}, email = "") {
  const target = String(email || "").toLowerCase();
  return ensureCloudData(data).users.find((user) => String(user.email || "").toLowerCase() === target) || null;
}

function findUserByAccountId(data = {}, accountId = "") {
  return ensureCloudData(data).users.find((user) => user.accountId === accountId) || null;
}

function ensureUser(data = {}, payload = {}) {
  const cloud = ensureCloudData(data);
  const email = safeString(payload.email, "");
  let user = email ? findUserByEmail(cloud, email) : null;
  if (!user && payload.accountId) user = findUserByAccountId(cloud, payload.accountId);
  if (user) return user;
  user = createUserRecord(payload);
  cloud.users.unshift(user);
  writeCloudAudit(cloud, {
    action: "create_user",
    accountId: user.accountId,
    detail: { email: user.email, plan: user.data.accountControl.subscription.plan },
  });
  return user;
}

function publicUser(user = {}, env = process.env) {
  const accountControl = publicAccountControlState(user.data || {}, { env });
  return {
    accountId: user.accountId,
    email: user.email ? "<configured>" : "",
    emailMasked: accountControl.account.emailMasked,
    displayName: user.displayName,
    workspaceName: user.workspaceName,
    status: user.status || "active",
    accountControl,
  };
}

function sessionTokenFromHeaders(headers = {}) {
  const auth = String(headers.authorization || headers.Authorization || "").trim();
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  const direct = String(headers["x-session-token"] || headers["X-Session-Token"] || "").trim();
  if (direct) return direct;
  const cookie = String(headers.cookie || headers.Cookie || "");
  const match = cookie.match(/(?:^|;\s*)lamboo_cloud_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function findUserBySession(data = {}, token = "", env = process.env) {
  if (!token) return null;
  const hash = hashSessionToken(token, env);
  return ensureCloudData(data).users.find((user) => {
    const sessions = user.data?.accountControl?.sessions || [];
    return sessions.some((session) => session.status === "active" && session.tokenHash === hash);
  }) || null;
}

function requireSession(data = {}, headers = {}, env = process.env) {
  const token = sessionTokenFromHeaders(headers);
  const user = findUserBySession(data, token, env);
  if (!user) {
    const error = new Error("Login required");
    error.statusCode = 401;
    error.code = "ACCOUNT_LOGIN_REQUIRED";
    throw error;
  }
  if (user.status === "banned") {
    const error = new Error("Account is banned");
    error.statusCode = 403;
    error.code = "ACCOUNT_BANNED";
    throw error;
  }
  return { user, sessionToken: token };
}

function deviceEnvFromPayload(payload = {}, env = process.env) {
  return {
    ...env,
    DESKTOP_RUNTIME: payload.desktopRuntime === false ? "0" : "1",
    APP_DEVICE_ID: payload.deviceId || payload.device?.id || env.APP_DEVICE_ID || "",
    APP_DEVICE_NAME: payload.deviceName || payload.device?.name || env.APP_DEVICE_NAME || "",
  };
}

function deviceEnvFromHeaders(headers = {}, env = process.env) {
  const value = (name) => String(headers[name] || headers[name.toLowerCase()] || "").trim();
  const runtime = value("x-lamboo-device-runtime").toLowerCase();
  return {
    ...env,
    DESKTOP_RUNTIME: runtime === "desktop" ? "1" : "0",
    APP_DEVICE_ID: value("x-lamboo-device-id") || env.APP_DEVICE_ID || "",
    APP_DEVICE_NAME: value("x-lamboo-device-name") || env.APP_DEVICE_NAME || "",
    APP_DEVICE_PLATFORM: value("x-lamboo-device-platform") || env.APP_DEVICE_PLATFORM || "",
    APP_DEVICE_RUNTIME: runtime || env.APP_DEVICE_RUNTIME || "",
  };
}

function requestLoginCode(data = {}, payload = {}, options = {}) {
  const cloud = ensureCloudData(data);
  const result = createEmailAuthChallenge(cloud.auth, payload, options);
  writeCloudAudit(cloud, {
    action: "request_login_code",
    detail: { emailMasked: result.publicChallenge.emailMasked },
  });
  return {
    challenge: result.publicChallenge,
    devCode: options.env?.CLOUD_AUTH_RETURN_CODE === "1" ? result.code : "",
    deliveryCode: options.includeDeliveryCode ? result.code : "",
  };
}

function verifyLoginCode(data = {}, payload = {}, options = {}) {
  const cloud = ensureCloudData(data);
  const verified = verifyEmailAuthChallenge(cloud.auth, payload, options);
  const user = ensureUser(cloud, {
    email: verified.email,
    displayName: payload.displayName || verified.email.split("@")[0],
    workspaceName: payload.workspaceName || `${verified.email.split("@")[0]} Workspace`,
    plan: payload.plan || "free",
  });
  const activePlan = cloudPlanFor(cloud, user.data?.accountControl?.subscription?.plan || "free");
  const accountControl = loginAccount(user.data, {
    email: verified.email,
    displayName: user.displayName,
    workspaceName: user.workspaceName,
    sessionHash: verified.sessionHash,
    loginMethod: "email_otp",
    plan: activePlan.id,
    monthlyTokens: positiveNumberOrFallback([
      user.data?.accountControl?.subscription?.monthlyTokens,
    ], activePlan.monthlyTokens),
    seats: activePlan.seats,
    desktopDeviceLimit: activePlan.desktopDeviceLimit,
    mobileDeviceLimit: activePlan.mobileDeviceLimit,
  }, options);
  user.status = user.status === "banned" ? "banned" : "active";
  user.updatedAt = nowIso();
  writeCloudAudit(cloud, {
    action: "verify_login_code",
    accountId: user.accountId,
    detail: { method: "email_otp" },
  });
  return {
    challenge: verified.challenge,
    sessionToken: verified.sessionToken,
    accountControl,
    user: publicUser(user, options.env || process.env),
  };
}

function getAccountStatus(data = {}, headers = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const env = deviceEnvFromHeaders(headers, options.env || process.env);
  return {
    user: publicUser(user, env),
    accountControl: publicAccountControlState(user.data, { ...options, env }),
  };
}

function bindDevice(data = {}, headers = {}, payload = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const env = deviceEnvFromPayload(payload, options.env || process.env);
  const accountControl = bindCurrentDevice(user.data, payload, { env });
  user.updatedAt = nowIso();
  writeCloudAudit(data, {
    action: "bind_device",
    accountId: user.accountId,
    detail: { deviceId: payload.deviceId || "" },
  });
  return {
    user: publicUser(user, env),
    accountControl,
  };
}

function logoutSession(data = {}, headers = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const accountControl = logoutAccount(user.data, options);
  user.updatedAt = nowIso();
  writeCloudAudit(data, { action: "logout", accountId: user.accountId });
  return { accountControl };
}

function getBillingStatus(data = {}, headers = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const env = deviceEnvFromHeaders(headers, options.env || process.env);
  return {
    billingGateway: buildBillingGatewayState(user.data, options),
    accountControl: publicAccountControlState(user.data, { ...options, env }),
  };
}

async function createBillingCheckout(data = {}, headers = {}, payload = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const checkout = await createCheckoutOrder(user.data, {
    ...(payload || {}),
    email: user.email,
    accountId: user.accountId,
  }, options);
  syncBillingOrders(data);
  writeCloudAudit(data, {
    action: "create_checkout",
    accountId: user.accountId,
    detail: { orderId: checkout.order.id, plan: checkout.order.plan, provider: checkout.order.provider },
  });
  return {
    checkout: checkout.publicOrder,
    billingGateway: buildBillingGatewayState(user.data, options),
    accountControl: publicAccountControlState(user.data, options),
  };
}

async function getBillingOrder(data = {}, headers = {}, orderId = "", options = {}) {
  const { user } = requireSession(data, headers, options.env);
  let order = getPublicBillingOrder(user.data, orderId);
  if (!order) {
    const error = new Error("Billing order not found");
    error.statusCode = 404;
    error.code = "BILLING_ORDER_NOT_FOUND";
    throw error;
  }
  let accountControl = publicAccountControlState(user.data, options);
  if (order.provider === "alipay" && order.status === "pending") {
    const result = await queryAlipayOrder(user.data, orderId, options);
    accountControl = applyBillingResultToCloudUser(data, user, result, "alipay", options);
    syncBillingOrders(data);
    order = getPublicBillingOrder(user.data, orderId);
    writeCloudAudit(data, {
      action: "payment_query",
      accountId: user.accountId,
      detail: { orderId, provider: "alipay", providerStatus: result.providerStatus || "", activated: Boolean(result.activated) },
    });
  }
  return {
    order,
    billingGateway: buildBillingGatewayState(user.data, options),
    accountControl,
  };
}

function syncBillingOrders(data = {}) {
  const cloud = ensureCloudData(data);
  const orders = [];
  for (const user of cloud.users) {
    const userOrders = Array.isArray(user.data?.billing?.orders) ? user.data.billing.orders : [];
    for (const order of userOrders) {
      orders.push({
        ...order,
        accountId: order.accountId || user.accountId,
        customerEmail: order.customerEmail || user.email,
      });
    }
  }
  cloud.billing.orders = orders.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 500);
}

function applyBillingResultToCloudUser(data = {}, user = {}, result = {}, provider = "", options = {}) {
  const cloud = ensureCloudData(data);
  let accountControl = publicAccountControlState(user.data, options);
  const alreadyApplied = Boolean(result.order?.subscriptionAppliedAt);
  if (result.activated && !alreadyApplied) {
    const activePlan = cloudPlanFor(cloud, result.order.plan);
    accountControl = updateSubscriptionPlan(user.data, {
      plan: activePlan.id,
      monthlyTokens: activePlan.monthlyTokens,
      seats: activePlan.seats,
      desktopDeviceLimit: activePlan.desktopDeviceLimit,
      mobileDeviceLimit: activePlan.mobileDeviceLimit,
      activatedByOrderId: result.order.id,
      paymentProvider: provider,
    }, options);
    const appliedAt = nowIso();
    result.order.subscriptionAppliedAt = appliedAt;
    result.order.updatedAt = appliedAt;
    user.updatedAt = appliedAt;
  } else if (result.activated && alreadyApplied) {
    result.idempotent = true;
    result.activated = false;
  }
  return accountControl;
}

function applyBillingNotification(data = {}, provider = "", payload = {}, options = {}) {
  const cloud = ensureCloudData(data);
  syncBillingOrders(cloud);
  const orderId = provider === "alipay" ? payload.out_trade_no : (payload.resource?.out_trade_no || payload.out_trade_no || "");
  const order = cloud.billing.orders.find((item) => item.id === orderId);
  if (!order) {
    const error = new Error("Billing order not found");
    error.statusCode = 404;
    error.code = "BILLING_ORDER_NOT_FOUND";
    throw error;
  }
  const user = findUserByAccountId(cloud, order.accountId);
  if (!user) {
    const error = new Error("Billing account not found");
    error.statusCode = 404;
    error.code = "BILLING_ACCOUNT_NOT_FOUND";
    throw error;
  }
  const result = applyPaymentNotification(user.data, provider, payload, options);
  const accountControl = applyBillingResultToCloudUser(cloud, user, result, provider, options);
  syncBillingOrders(cloud);
  writeCloudAudit(cloud, {
    action: "payment_notify",
    accountId: user.accountId,
    detail: { provider, orderId, activated: Boolean(result.activated), idempotent: Boolean(result.idempotent) },
  });
  return { result, accountControl };
}

function forbiddenCloudPayloadKeys(payload = {}) {
  const blocked = [
    "rawAttachment",
    "rawFile",
    "rawFileText",
    "fullDocumentText",
    "mailboxArchive",
    "rawCrmDatabase",
    "fullCustomerTable",
    "oauthRefreshToken",
    "smtpPassword",
    "apiKey",
    "privateKey",
  ];
  return blocked.filter((key) => payload[key]);
}

function preflightModelGateway(data = {}, headers = {}, payload = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const env = deviceEnvFromPayload(payload, options.env || process.env);
  const forbidden = forbiddenCloudPayloadKeys(payload || {});
  if (forbidden.length) {
    const error = new Error("Cloud model gateway received forbidden raw local data fields");
    error.statusCode = 400;
    error.code = "RAW_LOCAL_DATA_FORBIDDEN";
    error.details = { forbidden };
    throw error;
  }
  if (user.status === "banned") {
    const error = new Error("Account is banned");
    error.statusCode = 403;
    error.code = "ACCOUNT_BANNED";
    throw error;
  }
  const accountControl = publicAccountControlState(user.data, { env });
  const blockers = [...(accountControl.runtimeLicense?.blockers || [])];
  if (accountControl.subscription.status !== "active") blockers.push("SUBSCRIPTION_INACTIVE");
  const providerConfig = modelGatewayProviderConfig(env, payload.provider);
  const estimate = estimateModelGatewayTokens(payload);
  const cost = estimateModelGatewayCost(providerConfig.provider, estimate.estimatedTotalTokens);
  if (estimate.estimatedTotalTokens > accountControl.quota.remainingTokens) blockers.push("TOKEN_QUOTA_EXHAUSTED");
  const entitlementCheck = checkPlanEntitlements(accountControl.subscription?.plan || "free", {
    skillIds: payload.requiredCapabilities || payload.skillIds || [],
    features: payload.features || [],
    attachmentBytes: payload.attachmentBytes || 0,
    attachmentCount: payload.attachmentCount || 0,
    createsWatchMission: payload.createsWatchMission,
    watchMissionCount: payload.watchMissionCount || 0,
    videoSeconds: payload.videoSeconds || 0,
  });
  for (const issue of entitlementCheck.issues) {
    blockers.push(issue.code);
  }
  if (blockers.length) {
    const error = new Error(blockers.includes("TOKEN_QUOTA_EXHAUSTED")
      ? "当前套餐 Token 额度不足，升级或补充额度后才能继续调用模型。"
      : "模型调用被账号、设备或套餐策略拦截。");
    error.statusCode = blockers.includes("TOKEN_QUOTA_EXHAUSTED") ? 402 : 403;
    error.code = "MODEL_GATEWAY_PREFLIGHT_BLOCKED";
    error.details = {
      blockers,
      entitlementIssues: entitlementCheck.issues,
      estimate,
      cost,
      remainingTokens: accountControl.quota.remainingTokens,
    };
    throw error;
  }
  const highCostTokenThreshold = Math.max(1, Number(env.MODEL_GATEWAY_HIGH_COST_TOKEN_THRESHOLD || 80000));
  const highCostCnyThreshold = Math.max(0.01, Number(env.MODEL_GATEWAY_HIGH_COST_CNY_THRESHOLD || 1));
  const highCost = estimate.estimatedTotalTokens >= highCostTokenThreshold || cost.estimatedCostCny >= highCostCnyThreshold;
  return {
    mode: "cloud_control_plane",
    accountId: user.accountId,
    provider: providerConfig.provider,
    model: payload.model || providerConfig.model,
    estimate,
    cost,
    highCost: {
      required: highCost,
      confirmed: Boolean(payload.confirmHighCost),
      tokenThreshold: highCostTokenThreshold,
      costCnyThreshold: highCostCnyThreshold,
    },
    accountControl,
    privacy: {
      storesRawPrompt: false,
      storesRawAttachment: false,
      storesFullDocument: false,
      acceptedPayload: "sanitized_minimum_context",
    },
  };
}

function recordModelGatewayUsage(data = {}, headers = {}, payload = {}, options = {}) {
  const { user } = requireSession(data, headers, options.env);
  const env = deviceEnvFromPayload(payload, options.env || process.env);
  preflightModelGateway(data, headers, payload, { ...options, env });
  const estimate = estimateModelGatewayTokens(payload);
  const tokens = Math.max(1, Number(payload.tokens || payload.actualTokens || estimate.estimatedTotalTokens));
  const providerConfig = modelGatewayProviderConfig(env, payload.provider);
  const provider = payload.provider || providerConfig.provider;
  const model = payload.model || providerConfig.model;
  const cost = estimateModelGatewayCost(provider, tokens);
  const accountControl = consumeAccountTokens(user.data, {
    tokens,
    reason: payload.reason || payload.label || "model_call",
    missionId: payload.missionId || "",
  }, { env });
  user.data.modelGateway = user.data.modelGateway || {};
  user.data.modelGateway.calls = [
    {
      id: `model_call_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
      accountId: user.accountId,
      provider,
      model,
      label: payload.label || "",
      reason: payload.reason || payload.label || "model_call",
      missionId: payload.missionId || "",
      inputTokens: Number(payload.inputTokens || payload.estimatedInputTokens || estimate.promptTokens || 0),
      outputTokens: Number(payload.outputTokens || payload.estimatedOutputTokens || estimate.outputReserve || 0),
      tokens,
      estimatedCostCny: cost.estimatedCostCny,
      unitCostCnyPerMTok: cost.unitCostCnyPerMTok,
      createdAt: nowIso(),
    },
    ...(Array.isArray(user.data.modelGateway.calls) ? user.data.modelGateway.calls : []),
  ].slice(0, 500);
  writeCloudAudit(data, {
    action: "model_usage",
    accountId: user.accountId,
    detail: {
      missionId: payload.missionId || "",
      tokens,
      provider,
      model,
      estimatedCostCny: cost.estimatedCostCny,
      storesRawPrompt: false,
    },
  });
  return { estimate, tokens, cost, accountControl };
}

function shouldUseMockModelGateway(env = process.env, options = {}) {
  if (options.adapter === "mock" || options.mock === true) return true;
  return env.MODEL_GATEWAY_ADAPTER === "mock" || env.CLOUD_MODEL_GATEWAY_MOCK === "1";
}

function normalizeModelUsage(usage = {}, estimate = {}) {
  const inputTokens = Number(
    usage.input_tokens
      || usage.prompt_tokens
      || usage.inputTokens
      || usage.promptTokens
      || estimate.promptTokens
      || 0,
  );
  const outputTokens = Number(
    usage.output_tokens
      || usage.completion_tokens
      || usage.outputTokens
      || usage.completionTokens
      || estimate.outputReserve
      || 0,
  );
  const totalTokens = Number(usage.total_tokens || usage.totalTokens || inputTokens + outputTokens || estimate.estimatedTotalTokens || 0);
  return { inputTokens, outputTokens, totalTokens };
}

async function invokeMockModel(payload = {}, providerConfig = {}, estimate = {}) {
  const prompt = buildModelGatewayPrompt(payload);
  const preview = prompt ? prompt.slice(0, 160) : "minimum context";
  return {
    text: `Mock ${providerConfig.provider || "model"} response for ${payload.label || payload.reason || "model_call"}: ${preview}`,
    provider: providerConfig.provider || "mock",
    model: payload.model || providerConfig.model || "mock-model",
    usage: {
      inputTokens: estimate.promptTokens || Number(payload.estimatedInputTokens || 0) || 50,
      outputTokens: estimate.outputReserve || Number(payload.estimatedOutputTokens || 0) || 50,
      totalTokens: estimate.estimatedTotalTokens || 100,
    },
    rawStatus: "mock_completed",
  };
}

async function invokeOpenAiCompatibleModel(payload = {}, providerConfig = {}, options = {}) {
  if (!providerConfig.apiKey) {
    const error = new Error(`${providerConfig.provider} API key is not configured on cloud model gateway`);
    error.statusCode = 400;
    error.code = "MODEL_PROVIDER_NOT_CONFIGURED";
    error.details = { provider: providerConfig.provider, missing: [`${providerConfig.provider.toUpperCase()}_API_KEY`] };
    throw error;
  }
  const fetchImpl = options.fetchImpl || global.fetch;
  if (!fetchImpl) {
    const error = new Error("fetch is required for cloud model gateway provider calls");
    error.statusCode = 500;
    error.code = "MODEL_GATEWAY_FETCH_UNAVAILABLE";
    throw error;
  }
  const prompt = buildModelGatewayPrompt(payload);
  const messages = Array.isArray(payload.messages) && payload.messages.length
    ? payload.messages.map((message) => ({ role: message.role || "user", content: String(message.content || "") }))
    : [{ role: "user", content: prompt }];
  const response = await fetchImpl(`${providerConfig.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${providerConfig.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: payload.model || providerConfig.model,
      messages,
      temperature: Number(payload.temperature ?? 0.2),
      max_tokens: Number(payload.maxTokens || payload.maxOutputTokens || 2048),
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error?.message || `${providerConfig.provider} model call failed with HTTP ${response.status}`);
    error.statusCode = response.status || 502;
    error.code = "MODEL_PROVIDER_CALL_FAILED";
    error.details = { provider: providerConfig.provider, model: payload.model || providerConfig.model };
    throw error;
  }
  return {
    text: body.choices?.[0]?.message?.content || body.output_text || "",
    provider: providerConfig.provider,
    model: body.model || payload.model || providerConfig.model,
    usage: body.usage || {},
    rawStatus: "completed",
  };
}

async function invokeGeminiModel(payload = {}, providerConfig = {}, options = {}) {
  if (!providerConfig.apiKey) {
    const error = new Error("Gemini API key is not configured on cloud model gateway");
    error.statusCode = 400;
    error.code = "MODEL_PROVIDER_NOT_CONFIGURED";
    error.details = { provider: "gemini", missing: ["GEMINI_API_KEY"] };
    throw error;
  }
  const fetchImpl = options.fetchImpl || global.fetch;
  if (!fetchImpl) {
    const error = new Error("fetch is required for cloud model gateway provider calls");
    error.statusCode = 500;
    error.code = "MODEL_GATEWAY_FETCH_UNAVAILABLE";
    throw error;
  }
  const prompt = buildModelGatewayPrompt(payload);
  const model = payload.model || providerConfig.model;
  const response = await fetchImpl(`${providerConfig.baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(providerConfig.apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: Number(payload.temperature ?? 0.2) },
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error?.message || `Gemini model call failed with HTTP ${response.status}`);
    error.statusCode = response.status || 502;
    error.code = "MODEL_PROVIDER_CALL_FAILED";
    error.details = { provider: "gemini", model };
    throw error;
  }
  const text = (body.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("").trim();
  return {
    text,
    provider: "gemini",
    model,
    usage: body.usageMetadata ? {
      inputTokens: body.usageMetadata.promptTokenCount,
      outputTokens: body.usageMetadata.candidatesTokenCount,
      totalTokens: body.usageMetadata.totalTokenCount,
    } : {},
    rawStatus: "completed",
  };
}

async function invokeConfiguredModel(payload = {}, providerConfig = {}, estimate = {}, options = {}) {
  if (shouldUseMockModelGateway(options.env || process.env, options)) {
    return invokeMockModel(payload, providerConfig, estimate);
  }
  if (providerConfig.provider === "deepseek" || providerConfig.provider === "openai") {
    return invokeOpenAiCompatibleModel(payload, providerConfig, options);
  }
  if (providerConfig.provider === "gemini") {
    return invokeGeminiModel(payload, providerConfig, options);
  }
  const error = new Error("Model provider is unsupported");
  error.statusCode = 400;
  error.code = "MODEL_PROVIDER_UNSUPPORTED";
  error.details = { provider: providerConfig.provider };
  throw error;
}

async function invokeModelGateway(data = {}, headers = {}, payload = {}, options = {}) {
  const env = deviceEnvFromPayload(payload, options.env || process.env);
  const preflight = preflightModelGateway(data, headers, payload, { ...options, env });
  if (preflight.highCost.required && !payload.confirmHighCost) {
    const error = new Error("High cost model task requires confirmation");
    error.statusCode = 409;
    error.code = "MODEL_GATEWAY_HIGH_COST_CONFIRMATION_REQUIRED";
    error.details = {
      estimate: preflight.estimate,
      cost: preflight.cost,
      highCost: preflight.highCost,
    };
    throw error;
  }
  const providerConfig = modelGatewayProviderConfig(env, payload.provider);
  const startedAt = Date.now();
  const providerResult = await invokeConfiguredModel(payload, providerConfig, preflight.estimate, { ...options, env });
  const usage = normalizeModelUsage(providerResult.usage, preflight.estimate);
  const usageResult = recordModelGatewayUsage(data, headers, {
    ...payload,
    provider: providerResult.provider || providerConfig.provider,
    model: providerResult.model || payload.model || providerConfig.model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    tokens: usage.totalTokens,
  }, { ...options, env });
  return {
    mode: "cloud_control_plane",
    provider: providerResult.provider || providerConfig.provider,
    model: providerResult.model || payload.model || providerConfig.model,
    text: providerResult.text || "",
    usage: {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      cost: usageResult.cost,
      latencyMs: Date.now() - startedAt,
    },
    accountControl: usageResult.accountControl,
    privacy: preflight.privacy,
  };
}

function aggregateAdminData(data = {}) {
  const cloud = ensureCloudData(data);
  syncBillingOrders(cloud);
  const first = cloud.users[0] || createUserRecord({ email: "admin-placeholder@example.com", displayName: "Admin Placeholder" });
  return {
    accountControl: first.data.accountControl,
    billing: cloud.billing,
    adminControl: {
      plans: cloud.adminControl.plans,
      users: cloud.users.map((user) => {
        const subscription = user.data.accountControl?.subscription || {};
        return {
          accountId: user.accountId,
          email: user.email,
          displayName: user.displayName,
          workspaceName: user.workspaceName,
          status: user.status || "active",
          plan: subscription.plan || "free",
          planLabel: subscription.label || planFor(subscription.plan).label,
          subscriptionStatus: subscription.status || "active",
          monthlyTokens: positiveNumberOrFallback([subscription.monthlyTokens], planFor(subscription.plan || "free").monthlyTokens),
          devices: user.data.accountControl?.devices || [],
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          banReason: user.banReason || "",
        };
      }),
      auditEvents: cloud.adminControl.auditEvents,
      tokenGrants: cloud.adminControl.tokenGrants,
      tokenUsage: cloud.adminControl.tokenUsage,
    },
    modelGateway: {
      calls: cloud.users.flatMap((user) => (user.data.modelGateway?.calls || []).map((call) => ({
        ...call,
        accountId: call.accountId || user.accountId,
      }))),
    },
    costControl: {
      records: cloud.users.flatMap((user) => (user.data.costControl?.records || []).map((record) => ({
        ...record,
        accountId: record.accountId || user.accountId,
      }))),
      confirmations: cloud.users.flatMap((user) => (user.data.costControl?.confirmations || []).map((record) => ({
        ...record,
        accountId: record.accountId || user.accountId,
      }))),
    },
    agentRuns: cloud.cloudAudit
      .filter((event) => event.status === "failed" || event.error)
      .map((event) => ({
        id: event.id,
        accountId: event.accountId || "",
        status: "failed",
        error: event.error || event.message || "",
        createdAt: event.createdAt,
      })),
  };
}

function buildCloudAdminDashboard(data = {}, options = {}) {
  return buildAdminDashboard(aggregateAdminData(data), options);
}

function buildCloudAdminSection(data = {}, section = "", query = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  return buildAdminSection(aggregateAdminData(data), section, query, options);
}

function exportCloudAdminSectionCsv(data = {}, section = "", query = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  return exportAdminSectionCsv(aggregateAdminData(data), section, query, options);
}

function writeCloudAudit(data = {}, event = {}) {
  const cloud = ensureCloudData(data);
  cloud.adminControl.auditEvents.unshift({
    id: `cloud_audit_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    actor: event.actor || "cloud_control_plane",
    action: event.action || "cloud_action",
    accountId: event.accountId || "",
    detail: event.detail || {},
    createdAt: nowIso(),
  });
  cloud.adminControl.auditEvents = cloud.adminControl.auditEvents.slice(0, 500);
}

function requireAdmin(headers = {}, env = process.env) {
  const configured = env.ADMIN_TOKEN || env.CLOUD_ADMIN_TOKEN || "";
  if (!configured) return { actor: "local_admin" };
  const headerToken = String(headers["x-admin-token"] || headers["X-Admin-Token"] || "").trim();
  const auth = String(headers.authorization || headers.Authorization || "").trim();
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (headerToken === configured || bearer === configured) return { actor: "admin" };
  const error = new Error("Admin access denied");
  error.statusCode = 403;
  error.code = "ADMIN_ACCESS_DENIED";
  throw error;
}

function createAdminUser(data = {}, payload = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  const user = ensureUser(data, payload);
  writeCloudAudit(data, { action: "admin_create_user", accountId: user.accountId, detail: { email: user.email } });
  return { user: publicUser(user, options.env || process.env), admin: buildCloudAdminDashboard(data, options) };
}

function setAdminPlan(data = {}, accountId = "", payload = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  const user = findUserByAccountId(data, accountId);
  if (!user) {
    const error = new Error("Admin user not found");
    error.statusCode = 404;
    error.code = "ADMIN_USER_NOT_FOUND";
    throw error;
  }
  const plan = cloudPlanFor(data, payload.plan || payload.planId || "pro");
  const accountControl = updateSubscriptionPlan(user.data, {
    plan: plan.id,
    monthlyTokens: plan.monthlyTokens,
    seats: plan.seats,
    desktopDeviceLimit: plan.desktopDeviceLimit,
    mobileDeviceLimit: plan.mobileDeviceLimit,
    activatedByOrderId: "admin_manual",
    paymentProvider: "admin",
  }, options);
  user.status = user.status === "banned" ? "banned" : "active";
  user.updatedAt = nowIso();
  writeCloudAudit(data, { action: "admin_set_plan", accountId, detail: { plan: plan.id } });
  return { accountControl, admin: buildCloudAdminDashboard(data, options) };
}

function updateCloudPlanConfig(data = {}, planId = "", payload = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  const result = updateAdminPlanConfig(data, planId, payload, options);
  const cloud = ensureCloudData(data);
  for (const user of cloud.users) {
    const subscription = user.data?.accountControl?.subscription || {};
    if (subscription.plan !== result.plan.id) continue;
    subscription.desktopDeviceLimit = result.plan.desktopDeviceLimit;
    subscription.mobileDeviceLimit = result.plan.mobileDeviceLimit;
    subscription.seats = result.plan.seats;
    user.updatedAt = nowIso();
  }
  writeCloudAudit(data, {
    action: "admin_update_plan_config",
    accountId: "",
    detail: {
      plan: result.plan.id,
      amountCny: result.plan.amountCny,
      monthlyTokens: result.plan.monthlyTokens,
      seats: result.plan.seats,
      desktopDeviceLimit: result.plan.desktopDeviceLimit,
      mobileDeviceLimit: result.plan.mobileDeviceLimit,
    },
  });
  return { plan: result.plan, admin: buildCloudAdminDashboard(data, options) };
}

function setAdminBan(data = {}, accountId = "", payload = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  const user = findUserByAccountId(data, accountId);
  if (!user) {
    const error = new Error("Admin user not found");
    error.statusCode = 404;
    error.code = "ADMIN_USER_NOT_FOUND";
    throw error;
  }
  const banned = payload.banned !== false;
  user.status = banned ? "banned" : "active";
  user.banReason = banned ? safeString(payload.reason, "manual_admin_ban") : "";
  user.updatedAt = nowIso();
  writeCloudAudit(data, { action: banned ? "admin_ban_user" : "admin_unban_user", accountId, detail: { reason: user.banReason } });
  return { user: publicUser(user, options.env || process.env), admin: buildCloudAdminDashboard(data, options) };
}

function grantAdminTokens(data = {}, accountId = "", payload = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  const user = findUserByAccountId(data, accountId);
  if (!user) {
    const error = new Error("Admin user not found");
    error.statusCode = 404;
    error.code = "ADMIN_USER_NOT_FOUND";
    throw error;
  }
  const tokens = Math.max(1, Math.ceil(Number(payload.tokens || payload.amount || 0)));
  const normalized = user.data.accountControl;
  normalized.subscription.monthlyTokens = Number(normalized.subscription.monthlyTokens || 0) + tokens;
  normalized.updatedAt = nowIso();
  user.updatedAt = nowIso();
  data.adminControl.tokenGrants.unshift({
    id: `grant_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    accountId,
    tokens,
    reason: safeString(payload.reason, "manual_quota_topup"),
    createdAt: nowIso(),
  });
  data.adminControl.tokenGrants = data.adminControl.tokenGrants.slice(0, 300);
  writeCloudAudit(data, { action: "admin_grant_tokens", accountId, detail: { tokens } });
  return { admin: buildCloudAdminDashboard(data, options) };
}

function revokeAdminDevice(data = {}, accountId = "", deviceId = "", payload = {}, options = {}) {
  requireAdmin(options.headers || {}, options.env || process.env);
  const user = findUserByAccountId(data, accountId);
  if (!user) {
    const error = new Error("Admin user not found");
    error.statusCode = 404;
    error.code = "ADMIN_USER_NOT_FOUND";
    throw error;
  }
  const id = safeString(deviceId, "");
  const devices = Array.isArray(user.data.accountControl?.devices) ? user.data.accountControl.devices : [];
  const index = devices.findIndex((device) => device.id === id);
  if (index < 0) {
    const error = new Error("Admin device not found");
    error.statusCode = 404;
    error.code = "ADMIN_DEVICE_NOT_FOUND";
    throw error;
  }
  devices[index] = {
    ...devices[index],
    status: "revoked",
    revokedAt: nowIso(),
    revokeReason: safeString(payload.reason, "manual_device_revoke"),
  };
  user.data.accountControl.devices = devices;
  user.updatedAt = nowIso();
  writeCloudAudit(data, {
    action: "admin_revoke_device",
    accountId,
    detail: { deviceId: id, reason: devices[index].revokeReason },
  });
  return { admin: buildCloudAdminDashboard(data, options) };
}

module.exports = {
  aggregateAdminData,
  applyBillingNotification,
  bindDevice,
  buildCloudAdminSection,
  buildCloudAdminDashboard,
  createAdminUser,
  createBillingCheckout,
  defaultCloudData,
  ensureCloudData,
  forbiddenCloudPayloadKeys,
  getAccountStatus,
  getBillingOrder,
  getBillingStatus,
  exportCloudAdminSectionCsv,
  grantAdminTokens,
  hashSessionToken,
  invokeModelGateway,
  logoutSession,
  preflightModelGateway,
  publicUser,
  recordModelGatewayUsage,
  requestLoginCode,
  requireAdmin,
  requireSession,
  revokeAdminDevice,
  setAdminBan,
  setAdminPlan,
  updateCloudPlanConfig,
  syncBillingOrders,
  verifyLoginCode,
};
