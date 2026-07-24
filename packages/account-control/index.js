const crypto = require("crypto");
const os = require("os");

const { SUBSCRIPTION_PLANS, getPlanEntitlements } = require("../hybrid-runtime");

const DEFAULT_PLAN_ID = "pro";
const DEFAULT_DEVICE_LIMITS = {
  free: 2,
  plus: 2,
  pro: 2,
  business: 2,
  enterprise: 2,
};
const DEFAULT_DEVICE_TYPE_LIMITS = { desktop: 1, mobile: 1 };

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function safeString(value = "", fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function addMonths(date = new Date(), months = 1) {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + Number(months || 1));
  return next;
}

function isPastIso(value = "", reference = new Date()) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) && time <= reference.getTime();
}

function maskEmail(email = "") {
  const text = String(email || "").trim();
  if (!text || !text.includes("@")) return "";
  const [name, domain] = text.split("@");
  const visible = name.length <= 2 ? `${name[0] || ""}*` : `${name.slice(0, 2)}***${name.slice(-1)}`;
  return `${visible}@${domain}`;
}

function getPlan(planId) {
  const id = String(planId || DEFAULT_PLAN_ID).trim().toLowerCase();
  return SUBSCRIPTION_PLANS[id] || SUBSCRIPTION_PLANS[DEFAULT_PLAN_ID];
}

function getCurrentDevice(env = process.env) {
  const raw =
    env.APP_DEVICE_ID ||
    `${os.hostname()}|${os.platform()}|${os.arch()}|${env.USERDOMAIN || ""}|${env.USERNAME || env.USER || ""}`;
  const fingerprint = stableHash(raw).slice(0, 20);
  return {
    id: `dev_${fingerprint}`,
    name: env.APP_DEVICE_NAME || os.hostname() || "Local Device",
    platform: env.APP_DEVICE_PLATFORM || os.platform(),
    arch: os.arch(),
    runtime: env.APP_DEVICE_RUNTIME || (env.DESKTOP_RUNTIME === "1" || env.DESKTOP_RUNTIME === "true" ? "desktop" : "browser"),
  };
}

function normalizeDeviceId(value = "") {
  const raw = safeString(value, "");
  if (!raw) return "";
  if (/^dev_[a-f0-9]{8,}$/i.test(raw)) return raw;
  return `dev_${stableHash(raw).slice(0, 20)}`;
}

function deviceCategory(device = {}) {
  const runtime = String(device.runtime || "").trim().toLowerCase();
  const platform = String(device.platform || "").trim().toLowerCase();
  if (runtime === "mobile" || /android|iphone|ipad|ios|mobile/.test(`${runtime} ${platform}`)) return "mobile";
  return "desktop";
}

function normalizeAccountControl(data = {}, options = {}) {
  const env = options.env || process.env;
  const source = data.accountControl || {};
  const hybridSubscription = data.hybrid?.subscription || {};
  const hybridUsage = data.hybrid?.usage || {};
  const account = source.account || {};
  const plan = getPlan(source.subscription?.plan || hybridSubscription.plan || env.APP_SUBSCRIPTION_PLAN);
  const monthlyTokens = Math.max(
    1,
    Number(source.subscription?.monthlyTokens || hybridSubscription.monthlyTokens || env.APP_MONTHLY_TOKEN_LIMIT || plan.monthlyTokens),
  );
  let usedTokens = Math.max(0, Number(
    source.usage?.monthlyTokensUsed ?? hybridUsage.monthlyTokensUsed ?? hybridUsage.tokensUsed ?? 0,
  ));
  const devices = Array.isArray(source.devices) ? source.devices : [];
  const now = new Date();
  let cycleStart = source.subscription?.cycleStart || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  let cycleEnd =
    source.subscription?.cycleEnd ||
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 1).toISOString();
  if (plan.id === "free" && isPastIso(cycleEnd)) {
    cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    cycleEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 1).toISOString();
    usedTokens = 0;
  }

  return {
    account: {
      status: account.status || (account.accountId ? "authenticated" : "guest"),
      accountId: account.accountId || "",
      email: account.email || "",
      displayName: account.displayName || "",
      workspaceId: account.workspaceId || "",
      workspaceName: account.workspaceName || data.tenant?.name || "Founder Workspace",
      loginMethod: account.loginMethod || "local_runtime",
      lastLoginAt: account.lastLoginAt || "",
    },
    subscription: {
      plan: plan.id,
      label: plan.label,
      status: source.subscription?.status || "active",
      monthlyTokens,
      seats: Number(source.subscription?.seats || hybridSubscription.seats || plan.seats || 1),
      desktopDeviceLimit: Math.max(0, Number(source.subscription?.desktopDeviceLimit ?? source.subscription?.deviceLimits?.desktop ?? DEFAULT_DEVICE_TYPE_LIMITS.desktop)),
      mobileDeviceLimit: Math.max(0, Number(source.subscription?.mobileDeviceLimit ?? source.subscription?.deviceLimits?.mobile ?? DEFAULT_DEVICE_TYPE_LIMITS.mobile)),
      cycleStart,
      cycleEnd,
      activatedAt: source.subscription?.activatedAt || "",
      activatedByOrderId: source.subscription?.activatedByOrderId || "",
      paymentProvider: source.subscription?.paymentProvider || "",
      features: {
        localRuntime: Boolean(plan.localRuntime),
        longRunningTasks: Boolean(plan.longRunningTasks),
        enterpriseAudit: Boolean(plan.enterpriseAudit),
        byok: Boolean(plan.byok),
        privateDeployment: Boolean(plan.privateDeployment),
      },
      entitlements: getPlanEntitlements(plan.id),
    },
    usage: {
      monthlyTokensUsed: usedTokens,
      events: Array.isArray(source.usage?.events) ? source.usage.events.slice(0, 200) : [],
    },
    authChallenges: Array.isArray(source.authChallenges) ? source.authChallenges.slice(0, 20) : [],
    devices,
    sessions: Array.isArray(source.sessions) ? source.sessions.slice(0, 20) : [],
    updatedAt: source.updatedAt || "",
  };
}

function publicAccountControlState(data = {}, options = {}) {
  const env = options.env || process.env;
  const normalized = normalizeAccountControl(data, options);
  const currentDevice = options.currentDevice || getCurrentDevice(env);
  const plan = getPlan(normalized.subscription.plan);
  const usedTokens = normalized.usage.monthlyTokensUsed;
  const monthlyTokens = normalized.subscription.monthlyTokens;
  const remainingTokens = Math.max(0, monthlyTokens - usedTokens);
  const subscriptionExpired = isPastIso(normalized.subscription.cycleEnd);
  const subscriptionInactive = normalized.subscription.status !== "active";
  const effectiveSubscriptionStatus = subscriptionExpired ? "expired" : normalized.subscription.status;
  const desktopLimit = Math.max(0, Number(env.APP_DESKTOP_DEVICE_LIMIT || normalized.subscription.desktopDeviceLimit || DEFAULT_DEVICE_TYPE_LIMITS.desktop));
  const mobileLimit = Math.max(0, Number(env.APP_MOBILE_DEVICE_LIMIT || normalized.subscription.mobileDeviceLimit || DEFAULT_DEVICE_TYPE_LIMITS.mobile));
  const deviceLimit = Number(env.APP_DEVICE_LIMIT || desktopLimit + mobileLimit || DEFAULT_DEVICE_LIMITS[plan.id] || 2);
  const boundDevices = normalized.devices.filter((device) => device.status !== "revoked");
  const currentBinding = boundDevices.find((device) => device.id === currentDevice.id);
  const currentCategory = deviceCategory(currentDevice);
  const categoryCounts = boundDevices.reduce((counts, device) => {
    counts[deviceCategory(device)] += 1;
    return counts;
  }, { desktop: 0, mobile: 0 });
  const categoryLimits = { desktop: desktopLimit, mobile: mobileLimit };
  const blockers = [];
  if (normalized.account.status !== "authenticated") blockers.push("ACCOUNT_LOGIN_REQUIRED");
  if (!currentBinding) blockers.push("DEVICE_BINDING_REQUIRED");
  if (subscriptionExpired) blockers.push("SUBSCRIPTION_EXPIRED");
  if (subscriptionInactive && !subscriptionExpired) blockers.push("SUBSCRIPTION_INACTIVE");
  if (remainingTokens <= 0) blockers.push("TOKEN_QUOTA_EXHAUSTED");

  return {
    account: {
      ...normalized.account,
      emailMasked: maskEmail(normalized.account.email),
      email: normalized.account.email ? "<configured>" : "",
    },
    subscription: {
      ...normalized.subscription,
      status: effectiveSubscriptionStatus,
      usedTokens,
      remainingTokens,
      usagePercent: Math.min(100, Math.round((usedTokens / monthlyTokens) * 100)),
      expired: subscriptionExpired,
    },
    quota: {
      canConsume: remainingTokens > 0 && !subscriptionExpired && !subscriptionInactive,
      remainingTokens,
      monthlyTokens,
      usedTokens,
      resetAt: normalized.subscription.cycleEnd,
      enforcement: "preflight_and_post_usage_record",
    },
    device: {
      current: currentDevice,
      status: currentBinding ? "bound" : "unbound",
      currentBinding: currentBinding || null,
      boundCount: boundDevices.length,
      limit: deviceLimit,
      category: currentCategory,
      categoryCounts,
      categoryLimits,
      canBind: Boolean(currentBinding || (
        boundDevices.length < deviceLimit
        && categoryCounts[currentCategory] < categoryLimits[currentCategory]
      )),
      devices: boundDevices.map((device) => ({
        id: device.id,
        name: device.name,
        platform: device.platform,
        runtime: device.runtime,
        status: device.status || "active",
        boundAt: device.boundAt || "",
        lastSeenAt: device.lastSeenAt || "",
      })),
    },
    runtimeLicense: {
      status: blockers.length ? "needs_attention" : "active",
      blockers,
      desktopRuntimeRequiredForSensitiveData: true,
      cloudControlPlaneOwns: ["login", "subscription", "quota", "device_license", "billing"],
    },
  };
}

function syncHybridSubscription(data, accountControl) {
  data.hybrid = data.hybrid || {};
  data.hybrid.subscription = {
    ...(data.hybrid.subscription || {}),
    plan: accountControl.subscription.plan,
    monthlyTokens: accountControl.subscription.monthlyTokens,
    seats: accountControl.subscription.seats,
    desktopDeviceLimit: accountControl.subscription.desktopDeviceLimit,
    mobileDeviceLimit: accountControl.subscription.mobileDeviceLimit,
  };
  data.hybrid.usage = {
    ...(data.hybrid.usage || {}),
    monthlyTokensUsed: accountControl.usage.monthlyTokensUsed,
  };
}

function persistAccountControl(data, accountControl) {
  data.accountControl = {
    ...accountControl,
    updatedAt: new Date().toISOString(),
  };
  syncHybridSubscription(data, data.accountControl);
  return data.accountControl;
}

function loginAccount(data = {}, payload = {}, options = {}) {
  const normalized = normalizeAccountControl(data, options);
  const email = safeString(payload.email || data.profile?.email?.username || process.env.APP_OWNER_EMAIL, "owner@local.runtime");
  const displayName = safeString(payload.displayName || data.profile?.ownerName || data.tenant?.name, "Owner");
  const workspaceName = safeString(payload.workspaceName || data.tenant?.name || normalized.account.workspaceName, "Founder Workspace");
  const timestamp = new Date().toISOString();
  const previousEmail = String(normalized.account.email || "").trim().toLowerCase();
  const nextEmail = String(email || "").trim().toLowerCase();
  const requestedAccountId = safeString(payload.accountId, "");
  const nextAccountId = requestedAccountId ||
    (previousEmail && previousEmail === nextEmail && normalized.account.accountId
      ? normalized.account.accountId
      : `acct_${stableHash(email).slice(0, 12)}`);
  const accountChanged = Boolean(normalized.account.accountId && normalized.account.accountId !== nextAccountId);
  if (Array.isArray(payload.devices)) {
    normalized.devices = payload.devices;
  } else if (accountChanged) {
    normalized.devices = [];
  }
  if (Array.isArray(payload.sessions)) {
    normalized.sessions = payload.sessions;
  } else if (accountChanged) {
    normalized.sessions = [];
  }
  const requestedPlanId = safeString(payload.plan || payload.planId, "");
  if (requestedPlanId) {
    const plan = getPlan(requestedPlanId);
    normalized.subscription = {
      ...normalized.subscription,
      plan: plan.id,
      label: safeString(payload.planLabel, plan.label),
      status: safeString(payload.subscriptionStatus, normalized.subscription.status || "active"),
      monthlyTokens: Number(payload.monthlyTokens || plan.monthlyTokens),
      seats: Number(payload.seats || plan.seats || 1),
      desktopDeviceLimit: Math.max(0, Number(payload.desktopDeviceLimit ?? payload.deviceLimits?.desktop ?? normalized.subscription.desktopDeviceLimit ?? DEFAULT_DEVICE_TYPE_LIMITS.desktop)),
      mobileDeviceLimit: Math.max(0, Number(payload.mobileDeviceLimit ?? payload.deviceLimits?.mobile ?? normalized.subscription.mobileDeviceLimit ?? DEFAULT_DEVICE_TYPE_LIMITS.mobile)),
      features: {
        localRuntime: Boolean(plan.localRuntime),
        longRunningTasks: Boolean(plan.longRunningTasks),
        enterpriseAudit: Boolean(plan.enterpriseAudit),
        byok: Boolean(plan.byok),
        privateDeployment: Boolean(plan.privateDeployment),
      },
      entitlements: getPlanEntitlements(plan.id),
    };
  }
  const requestedUsedTokens = payload.usedTokens ?? payload.monthlyTokensUsed;
  if (requestedUsedTokens !== undefined && requestedUsedTokens !== null && Number.isFinite(Number(requestedUsedTokens))) {
    normalized.usage = {
      monthlyTokensUsed: Math.max(0, Number(requestedUsedTokens)),
      events: Array.isArray(payload.usageEvents) ? payload.usageEvents.slice(0, 200) : [],
    };
  } else if (accountChanged) {
    normalized.usage = {
      monthlyTokensUsed: 0,
      events: [],
    };
  }
  normalized.account = {
    ...normalized.account,
    status: "authenticated",
    accountId: nextAccountId,
    email,
    displayName,
    workspaceId: accountChanged || !normalized.account.workspaceId ? `wk_${stableHash(workspaceName).slice(0, 12)}` : normalized.account.workspaceId,
    workspaceName,
    loginMethod: safeString(payload.loginMethod, "local_runtime"),
    lastLoginAt: timestamp,
  };
  normalized.sessions = [
    {
      id: `sess_${stableHash(`${email}|${timestamp}`).slice(0, 16)}`,
      tokenHash: safeString(payload.sessionHash, ""),
      createdAt: timestamp,
      method: safeString(payload.loginMethod, "local_runtime"),
      status: "active",
    },
    ...normalized.sessions.filter((session) => session.status === "active").slice(0, 9),
  ];
  persistAccountControl(data, normalized);
  return publicAccountControlState(data, options);
}

function logoutAccount(data = {}, options = {}) {
  const normalized = normalizeAccountControl(data, options);
  normalized.account = {
    status: "guest",
    accountId: "",
    email: "",
    displayName: "",
    workspaceId: "",
    workspaceName: data.tenant?.name || "Founder Workspace",
    loginMethod: "local_runtime",
    lastLoginAt: "",
  };
  normalized.sessions = normalized.sessions.map((session) => ({ ...session, status: "revoked" }));
  persistAccountControl(data, normalized);
  return publicAccountControlState(data, options);
}

function bindCurrentDevice(data = {}, payload = {}, options = {}) {
  const env = options.env || process.env;
  const normalized = normalizeAccountControl(data, options);
  const stateBefore = publicAccountControlState(data, options);
  const baseDevice = getCurrentDevice(env);
  const payloadDeviceId = normalizeDeviceId(payload.deviceId || payload.id || "");
  const currentDevice = {
    ...baseDevice,
    id: payloadDeviceId || baseDevice.id,
    name: safeString(payload.deviceName || payload.name || baseDevice.name, "Local Device"),
    platform: safeString(payload.devicePlatform || payload.platform || baseDevice.platform, baseDevice.platform),
    arch: safeString(payload.deviceArch || payload.arch || baseDevice.arch, baseDevice.arch),
    runtime: safeString(payload.deviceRuntime || payload.runtime || baseDevice.runtime, baseDevice.runtime),
  };
  const devices = normalized.devices.filter((device) => device.id !== currentDevice.id && device.status !== "revoked");
  const category = deviceCategory(currentDevice);
  const categoryCount = devices.filter((device) => deviceCategory(device) === category).length;
  const categoryLimit = Number(stateBefore.device.categoryLimits?.[category] ?? 0);
  if (!stateBefore.device.currentBinding && (devices.length >= stateBefore.device.limit || categoryCount >= categoryLimit)) {
    const error = new Error("Device limit reached for current subscription");
    error.statusCode = 409;
    error.code = "DEVICE_LIMIT_REACHED";
    throw error;
  }
  const timestamp = new Date().toISOString();
  normalized.devices = [
    {
      ...currentDevice,
      status: "active",
      boundAt: stateBefore.device.currentBinding?.boundAt || timestamp,
      lastSeenAt: timestamp,
    },
    ...devices,
  ];
  persistAccountControl(data, normalized);
  return publicAccountControlState(data, { ...options, currentDevice });
}

function updateSubscriptionPlan(data = {}, payload = {}, options = {}) {
  const normalized = normalizeAccountControl(data, options);
  const plan = getPlan(payload.plan || payload.planId || normalized.subscription.plan);
  const activatedAt = new Date();
  const cycleStart = safeString(payload.cycleStart || activatedAt.toISOString(), activatedAt.toISOString());
  const cycleEnd = safeString(
    payload.cycleEnd || addMonths(activatedAt, Number(payload.intervalMonths || 1)).toISOString(),
    addMonths(activatedAt, 1).toISOString(),
  );
  normalized.subscription = {
    ...normalized.subscription,
    plan: plan.id,
    label: safeString(payload.label, plan.label),
    monthlyTokens: Number(payload.monthlyTokens || plan.monthlyTokens),
    seats: Number(payload.seats || plan.seats || 1),
    desktopDeviceLimit: Math.max(0, Number(payload.desktopDeviceLimit ?? payload.deviceLimits?.desktop ?? normalized.subscription.desktopDeviceLimit ?? DEFAULT_DEVICE_TYPE_LIMITS.desktop)),
    mobileDeviceLimit: Math.max(0, Number(payload.mobileDeviceLimit ?? payload.deviceLimits?.mobile ?? normalized.subscription.mobileDeviceLimit ?? DEFAULT_DEVICE_TYPE_LIMITS.mobile)),
    status: "active",
    activatedAt: activatedAt.toISOString(),
    cycleStart,
    cycleEnd,
    activatedByOrderId: safeString(payload.activatedByOrderId || normalized.subscription.activatedByOrderId, ""),
    paymentProvider: safeString(payload.paymentProvider || normalized.subscription.paymentProvider, ""),
    features: {
      localRuntime: Boolean(plan.localRuntime),
      longRunningTasks: Boolean(plan.longRunningTasks),
      enterpriseAudit: Boolean(plan.enterpriseAudit),
      byok: Boolean(plan.byok),
      privateDeployment: Boolean(plan.privateDeployment),
    },
    entitlements: getPlanEntitlements(plan.id),
  };
  if (normalized.usage.monthlyTokensUsed > normalized.subscription.monthlyTokens) {
    normalized.usage.monthlyTokensUsed = normalized.subscription.monthlyTokens;
  }
  persistAccountControl(data, normalized);
  return publicAccountControlState(data, options);
}

function consumeAccountTokens(data = {}, payload = {}, options = {}) {
  const normalized = normalizeAccountControl(data, options);
  const tokens = Math.max(0, Math.ceil(Number(payload.tokens || payload.estimatedTokens || 0)));
  const stateBefore = publicAccountControlState(data, options);
  if (stateBefore.subscription.expired || stateBefore.runtimeLicense.blockers.includes("SUBSCRIPTION_EXPIRED")) {
    const error = new Error("Subscription expired");
    error.statusCode = 402;
    error.code = "SUBSCRIPTION_EXPIRED";
    error.details = {
      cycleEnd: stateBefore.subscription.cycleEnd,
      plan: stateBefore.subscription.plan,
    };
    throw error;
  }
  if (stateBefore.runtimeLicense.blockers.includes("SUBSCRIPTION_INACTIVE")) {
    const error = new Error("Subscription is inactive");
    error.statusCode = 402;
    error.code = "SUBSCRIPTION_INACTIVE";
    error.details = {
      status: stateBefore.subscription.status,
      plan: stateBefore.subscription.plan,
    };
    throw error;
  }
  if (tokens > stateBefore.quota.remainingTokens) {
    const error = new Error("当前套餐 Token 额度不足，升级或补充额度后才能继续调用模型。");
    error.statusCode = 402;
    error.code = "TOKEN_QUOTA_EXHAUSTED";
    error.details = {
      requestedTokens: tokens,
      remainingTokens: stateBefore.quota.remainingTokens,
    };
    throw error;
  }
  const timestamp = new Date().toISOString();
  normalized.usage.monthlyTokensUsed += tokens;
  normalized.usage.events = [
    {
      id: `usage_${stableHash(`${timestamp}|${payload.reason || "mission"}|${tokens}`).slice(0, 14)}`,
      accountId: normalized.account.accountId || "",
      tokens,
      reason: safeString(payload.reason, "mission"),
      missionId: safeString(payload.missionId, ""),
      createdAt: timestamp,
    },
    ...normalized.usage.events,
  ].slice(0, 200);
  persistAccountControl(data, normalized);
  return publicAccountControlState(data, options);
}

module.exports = {
  DEFAULT_DEVICE_LIMITS,
  DEFAULT_DEVICE_TYPE_LIMITS,
  bindCurrentDevice,
  consumeAccountTokens,
  getCurrentDevice,
  loginAccount,
  logoutAccount,
  maskEmail,
  normalizeAccountControl,
  publicAccountControlState,
  updateSubscriptionPlan,
};
