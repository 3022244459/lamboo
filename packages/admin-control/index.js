const crypto = require("crypto");

const { SUBSCRIPTION_PLANS } = require("../hybrid-runtime");
const {
  normalizeAccountControl,
  updateSubscriptionPlan,
} = require("../account-control");
const {
  buildCostControlState,
  estimateModelCostCny,
} = require("../cost-control");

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

function maskSecret(value = "") {
  const text = String(value || "");
  if (!text) return "";
  if (text.length <= 8) return "***";
  return `${text.slice(0, 4)}***${text.slice(-4)}`;
}

function visibleCustomerEmail(...values) {
  for (const value of values) {
    const email = safeString(value, "");
    if (!email || email.toLowerCase() === "<configured>") continue;
    return email;
  }
  return "";
}

function moneyYuan(amountFen = 0) {
  return Number((Number(amountFen || 0) / 100).toFixed(2));
}

function modelUnitCostCny(provider = "") {
  const key = String(provider || "").toLowerCase();
  if (key === "deepseek") return 8;
  if (key === "gemini") return 10;
  if (key === "openai") return 35;
  return 12;
}

function estimateModelCallCost(call = {}) {
  if (Number.isFinite(Number(call.estimatedCostCny))) return Number(call.estimatedCostCny);
  const tokens = Number(call.tokens || 0);
  return estimateModelCostCny(call.provider, tokens).estimatedCostCny;
}

function toPositiveInt(value, fallback = 1) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function normalizeSection(section = "") {
  const key = String(section || "").trim();
  const aliases = {
    usage: "tokenUsage",
    token: "tokenUsage",
    tokens: "tokenUsage",
    calls: "modelCalls",
    costs: "modelCalls",
    logs: "errorLogs",
    errors: "errorLogs",
    grants: "tokenGrants",
    audit: "auditEvents",
  };
  return aliases[key] || key;
}

function csvEscape(value = "") {
  const text = String(value ?? "");
  if (!/[",\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(columns = [], rows = []) {
  const header = columns.map((column) => csvEscape(column.label)).join(",");
  const body = rows.map((row) => columns.map((column) => {
    const raw = typeof column.value === "function" ? column.value(row) : row[column.key];
    return csvEscape(raw);
  }).join(","));
  return [header, ...body].join("\r\n");
}

function compactSearchText(item = {}) {
  return Object.values(item)
    .filter((value) => value !== null && value !== undefined && typeof value !== "object")
    .join(" ")
    .toLowerCase();
}

function filterRows(rows = [], query = {}) {
  let next = [...rows];
  const keyword = String(query.q || query.keyword || query.search || "").trim().toLowerCase();
  if (keyword) {
    next = next.filter((row) => compactSearchText(row).includes(keyword));
  }
  if (query.status) {
    const status = String(query.status).toLowerCase();
    next = next.filter((row) => String(row.status || "").toLowerCase() === status);
  }
  if (query.plan) {
    const plan = String(query.plan).toLowerCase();
    next = next.filter((row) => String(row.plan || "").toLowerCase() === plan);
  }
  if (query.provider) {
    const provider = String(query.provider).toLowerCase();
    next = next.filter((row) => String(row.provider || "").toLowerCase() === provider);
  }
  if (query.accountId) {
    const accountId = String(query.accountId);
    next = next.filter((row) => String(row.accountId || "") === accountId);
  }
  return next;
}

function paginateRows(rows = [], query = {}) {
  const page = toPositiveInt(query.page, 1);
  const pageSize = Math.min(100, toPositiveInt(query.pageSize || query.limit, 10));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  return {
    page: currentPage,
    pageSize,
    total,
    totalPages,
    items: rows.slice(start, start + pageSize),
  };
}

function planFor(planId = "") {
  const id = String(planId || "pro").trim().toLowerCase();
  return SUBSCRIPTION_PLANS[id] || SUBSCRIPTION_PLANS.pro;
}

function knownPlanIds() {
  return Object.keys(SUBSCRIPTION_PLANS);
}

function normalizePlanFeatures(features = {}, base = {}) {
  return {
    localRuntime: Boolean(features.localRuntime ?? base.localRuntime),
    longRunningTasks: Boolean(features.longRunningTasks ?? base.longRunningTasks),
    enterpriseAudit: Boolean(features.enterpriseAudit ?? base.enterpriseAudit),
    byok: Boolean(features.byok ?? base.byok),
    privateDeployment: Boolean(features.privateDeployment ?? base.privateDeployment),
  };
}

function normalizePlanConfig(id = "", payload = {}) {
  const base = planFor(id);
  const features = normalizePlanFeatures(payload.features || payload, base);
  return {
    id: base.id,
    label: safeString(payload.label, base.label),
    monthlyTokens: Math.max(0, Math.floor(Number(payload.monthlyTokens ?? base.monthlyTokens ?? 0))),
    seats: Math.max(1, Math.floor(Number(payload.seats ?? base.seats ?? 1))),
    desktopDeviceLimit: Math.max(0, Math.floor(Number(payload.desktopDeviceLimit ?? payload.deviceLimits?.desktop ?? 1))),
    mobileDeviceLimit: Math.max(0, Math.floor(Number(payload.mobileDeviceLimit ?? payload.deviceLimits?.mobile ?? 1))),
    amountCny: Math.max(0, Number(Number(payload.amountCny ?? payload.amount ?? 0).toFixed(2))),
    currency: safeString(payload.currency, "cny").toLowerCase(),
    features,
    localRuntime: features.localRuntime,
    longRunningTasks: features.longRunningTasks,
    enterpriseAudit: features.enterpriseAudit,
    byok: features.byok,
    privateDeployment: features.privateDeployment,
  };
}

function planOverrides(data = {}) {
  const admin = ensureAdminControl(data);
  admin.plans = Array.isArray(admin.plans) ? admin.plans : [];
  return admin.plans;
}

function adminPlanFor(data = {}, planId = "", options = {}) {
  const id = String(planId || "pro").trim().toLowerCase();
  const base = planFor(id);
  const dashboardPlan = Array.isArray(options.plans) ? options.plans.find((plan) => plan.id === base.id) : null;
  const override = planOverrides(data).find((plan) => plan.id === base.id) || dashboardPlan || {};
  return normalizePlanConfig(base.id, {
    ...base,
    ...override,
    features: {
      ...normalizePlanFeatures(base, base),
      ...(override.features || {}),
    },
    amountCny: override.amountCny ?? (override.amount ? moneyYuan(override.amount) : 0),
  });
}

function inferAccountId(payload = {}) {
  const raw =
    payload.accountId ||
    payload.email ||
    `${payload.displayName || "user"}|${payload.workspaceName || "workspace"}`;
  return `acct_${stableHash(raw).slice(0, 16)}`;
}

function ensureAdminControl(data = {}) {
  data.adminControl = data.adminControl || {};
  data.adminControl.users = Array.isArray(data.adminControl.users) ? data.adminControl.users : [];
  data.adminControl.subscriptions = Array.isArray(data.adminControl.subscriptions) ? data.adminControl.subscriptions : [];
  data.adminControl.plans = Array.isArray(data.adminControl.plans) ? data.adminControl.plans : [];
  data.adminControl.auditEvents = Array.isArray(data.adminControl.auditEvents) ? data.adminControl.auditEvents : [];
  data.adminControl.tokenGrants = Array.isArray(data.adminControl.tokenGrants) ? data.adminControl.tokenGrants : [];
  data.adminControl.tokenUsage = Array.isArray(data.adminControl.tokenUsage) ? data.adminControl.tokenUsage : [];
  return data.adminControl;
}

function currentAccount(data = {}, options = {}) {
  return normalizeAccountControl(data, options);
}

function currentAccountId(data = {}, options = {}) {
  const normalized = currentAccount(data, options);
  return safeString(normalized.account.accountId, "local_guest");
}

function currentUserBase(data = {}, options = {}) {
  const normalized = currentAccount(data, options);
  const account = normalized.account || {};
  const subscription = normalized.subscription || {};
  const accountId = currentAccountId(data, options);
  const plan = adminPlanFor(data, subscription.plan || "pro", options);
  return {
    accountId,
    email: account.email || data.profile?.email?.username || data.profile?.contactEmail || "",
    displayName: account.displayName || data.profile?.ownerName || "Owner",
    workspaceName: account.workspaceName || data.tenant?.name || "Founder Workspace",
    status: account.status || "guest",
    plan: subscription.plan || "pro",
    planLabel: plan.label,
    subscriptionStatus: subscription.status || "active",
    monthlyTokens: Number(subscription.monthlyTokens || plan.monthlyTokens || 0),
    usedTokens: Number(normalized.usage?.monthlyTokensUsed || 0),
    devices: Array.isArray(normalized.devices) ? normalized.devices : [],
    lastLoginAt: account.lastLoginAt || "",
    updatedAt: data.accountControl?.updatedAt || "",
    source: "current_runtime",
  };
}

function adminStoredUsers(data = {}) {
  const admin = ensureAdminControl(data);
  return admin.users.map((user) => {
    const plan = adminPlanFor(data, user.plan);
    return {
      accountId: safeString(user.accountId, inferAccountId(user)),
      email: user.email || "",
      displayName: user.displayName || user.email || "Customer",
      workspaceName: user.workspaceName || "Customer Workspace",
      status: user.status || "active",
      plan: user.plan || "free",
      planLabel: user.planLabel || plan.label,
      subscriptionStatus: user.subscriptionStatus || "active",
      monthlyTokens: Number(user.monthlyTokens || plan.monthlyTokens || 0),
      usedTokens: Number(user.usedTokens || 0),
      devices: Array.isArray(user.devices) ? user.devices : [],
      lastLoginAt: user.lastLoginAt || "",
      updatedAt: user.updatedAt || user.createdAt || "",
      source: "admin_control",
      banReason: user.banReason || "",
      createdAt: user.createdAt || "",
    };
  });
}

function adminUserBases(data = {}, options = {}) {
  const current = currentUserBase(data, options);
  const users = adminStoredUsers(data);
  const normalizeEmail = (value = "") => String(value || "").trim().toLowerCase();
  const currentEmail = normalizeEmail(current.email);
  const currentOverlay = users.find((user) => user.accountId === current.accountId)
    || users.find((user) => currentEmail && normalizeEmail(user.email) === currentEmail);
  const mergedCurrent = {
    ...current,
    ...(currentOverlay || {}),
    email: currentOverlay?.email || current.email,
    displayName: currentOverlay?.displayName || current.displayName,
    workspaceName: currentOverlay?.workspaceName || current.workspaceName,
    accountId: currentOverlay?.accountId || current.accountId,
    plan: current.accountId === "local_guest" && currentOverlay ? currentOverlay.plan : current.plan,
    planLabel: current.accountId === "local_guest" && currentOverlay ? currentOverlay.planLabel : current.planLabel,
    subscriptionStatus: current.accountId === "local_guest" && currentOverlay ? currentOverlay.subscriptionStatus : current.subscriptionStatus,
    monthlyTokens: current.accountId === "local_guest" && currentOverlay ? currentOverlay.monthlyTokens : current.monthlyTokens,
    usedTokens: Math.max(Number(current.usedTokens || 0), Number(currentOverlay?.usedTokens || 0)),
    devices: current.devices?.length ? current.devices : currentOverlay?.devices || [],
    source: "current_runtime",
  };
  const others = users.filter((user) => (
    user.accountId !== mergedCurrent.accountId
    && (!currentEmail || normalizeEmail(user.email) !== currentEmail)
  ));
  return [mergedCurrent, ...others];
}

function allTokenEvents(data = {}, currentId = "") {
  const currentEvents = Array.isArray(data.accountControl?.usage?.events) ? data.accountControl.usage.events : [];
  const adminEvents = Array.isArray(data.adminControl?.tokenUsage) ? data.adminControl.tokenUsage : [];
  return [...currentEvents, ...adminEvents].map((event) => ({
    ...event,
    accountId: event.accountId || currentId,
  }));
}

function orderBelongsToUser(order = {}, user = {}) {
  if (order.accountId && order.accountId === user.accountId) return true;
  if (!order.accountId && user.email && String(order.customerEmail || "").toLowerCase() === String(user.email).toLowerCase()) return true;
  return false;
}

function callBelongsToUser(call = {}, user = {}, currentId = "") {
  if (call.accountId && call.accountId === user.accountId) return true;
  if (!call.accountId && user.accountId === currentId) return true;
  return false;
}

function decorateUser(data = {}, user = {}, options = {}) {
  const currentId = currentAccountId(data, options);
  const tokenEvents = allTokenEvents(data, currentId).filter((event) => event.accountId === user.accountId);
  const usedTokens = user.source === "current_runtime"
    ? Number(user.usedTokens || 0)
    : tokenEvents.reduce((sum, event) => sum + Number(event.tokens || 0), Number(user.usedTokens || 0));
  const monthlyTokens = Number(user.monthlyTokens || 0);
  const paidOrders = (data.billing?.orders || [])
    .filter((order) => order.status === "paid" && orderBelongsToUser(order, user));
  const modelCalls = (data.modelGateway?.calls || [])
    .filter((call) => callBelongsToUser(call, user, currentId));
  const modelCost = modelCalls.reduce((sum, call) => sum + estimateModelCallCost(call), 0);
  const banned = user.status === "banned";
  return {
    ...user,
    emailMasked: user.email ? maskSecret(user.email) : "",
    banned,
    status: banned ? "banned" : user.status || "active",
    banReason: user.banReason || "",
    usedTokens,
    remainingTokens: Math.max(0, monthlyTokens - usedTokens),
    usagePercent: monthlyTokens ? Math.min(100, Math.round((usedTokens / monthlyTokens) * 100)) : 0,
    paidAmountCny: moneyYuan(paidOrders.reduce((sum, order) => sum + Number(order.amount || 0), 0)),
    orderCount: paidOrders.length,
    modelCallCount: modelCalls.length,
    estimatedModelCostCny: Number(modelCost.toFixed(4)),
    deviceCount: (user.devices || []).filter((device) => device.status !== "revoked").length,
  };
}

function adminUsers(data = {}, options = {}) {
  return adminUserBases(data, options).map((user) => decorateUser(data, user, options));
}

function adminPlans(data = {}, options = {}) {
  const billingPlans = options.billingGateway?.plans || [];
  return Object.entries(SUBSCRIPTION_PLANS).map(([id, plan]) => {
    const configured = adminPlanFor(data, id, { ...options, plans: billingPlans });
    const billing = billingPlans.find((item) => item.id === id) || {};
    const amountCny = Number(configured.amountCny ?? 0) || moneyYuan(billing.amount || 0);
    return {
      id,
      label: configured.label || plan.label,
      monthlyTokens: configured.monthlyTokens,
      seats: configured.seats,
      desktopDeviceLimit: configured.desktopDeviceLimit,
      mobileDeviceLimit: configured.mobileDeviceLimit,
      amount: Math.round(amountCny * 100),
      amountCny,
      currency: configured.currency || billing.currency || "cny",
      features: normalizePlanFeatures(configured.features, plan),
    };
  });
}

function adminOrders(data = {}, users = []) {
  return (data.billing?.orders || []).map((order) => {
    const user = users.find((item) => orderBelongsToUser(order, item)) || {};
    return {
      id: order.id,
      accountId: order.accountId || user.accountId || "",
      provider: order.provider,
      plan: order.plan,
      status: order.status,
      amount: Number(order.amount || 0),
      amountCny: moneyYuan(order.amount || 0),
      currency: order.currency || "cny",
      customerEmail: visibleCustomerEmail(order.customerEmail, user.email),
      customerName: user.displayName || "",
      providerOrderId: order.providerOrderId ? maskSecret(order.providerOrderId) : "",
      createdAt: order.createdAt || "",
      paidAt: order.paidAt || "",
      updatedAt: order.updatedAt || "",
    };
  });
}

function adminTokenUsage(data = {}, currentId = "") {
  const events = allTokenEvents(data, currentId);
  const calls = Array.isArray(data.modelGateway?.calls) ? data.modelGateway.calls : [];
  const totalTokens = events.reduce((sum, event) => sum + Number(event.tokens || 0), 0);
  const modelTokens = calls.reduce((sum, call) => sum + Number(call.tokens || 0), 0);
  const estimatedModelCostCny = calls.reduce((sum, call) => sum + estimateModelCallCost(call), 0);
  return {
    totalTokens,
    modelTokens,
    estimatedModelCostCny: Number(estimatedModelCostCny.toFixed(4)),
    events: events.slice(0, 100).map((event) => ({
      id: event.id,
      accountId: event.accountId || currentId,
      tokens: Number(event.tokens || 0),
      reason: event.reason || "",
      missionId: event.missionId || "",
      createdAt: event.createdAt || "",
    })),
  };
}

function adminModelCalls(data = {}, currentId = "") {
  return (data.modelGateway?.calls || []).slice(0, 200).map((call) => ({
    id: call.id,
    accountId: call.accountId || currentId,
    provider: call.provider,
    model: call.model,
    label: call.label,
    reason: call.reason,
    missionId: call.missionId,
    tokens: Number(call.tokens || 0),
    estimatedCostCny: estimateModelCallCost(call),
    enforcement: call.enforcement || "",
    createdAt: call.createdAt || "",
  }));
}

function adminDevices(users = []) {
  return users.flatMap((user) => (user.devices || []).map((device) => ({
    id: device.id,
    accountId: user.accountId,
    user: user.displayName,
    name: device.name,
    platform: device.platform,
    runtime: device.runtime,
    status: device.status || "active",
    boundAt: device.boundAt || "",
    lastSeenAt: device.lastSeenAt || "",
    revokedAt: device.revokedAt || "",
    revokeReason: device.revokeReason || "",
  })));
}

function adminErrorLogs(data = {}) {
  const failedAgentRuns = (data.agentRuns || [])
    .filter((run) => run.status === "failed" || run.error)
    .map((run) => ({
      source: "agent_run",
      id: run.id,
      accountId: run.accountId || "",
      missionId: run.missionId || "",
      status: run.status,
      message: run.error || "",
      createdAt: run.updatedAt || run.createdAt || "",
    }));
  const failedToolRuns = (data.toolRuns || [])
    .filter((run) => run.status === "failed" || run.error)
    .map((run) => ({
      source: "tool_run",
      id: run.id,
      accountId: run.accountId || "",
      missionId: run.missionId || "",
      status: run.status,
      message: run.error || "",
      createdAt: run.updatedAt || run.createdAt || "",
    }));
  const failedWatchRuns = (data.watchRuns || [])
    .filter((run) => run.status === "failed" || run.error)
    .map((run) => ({
      source: "watch_run",
      id: run.id,
      accountId: run.accountId || "",
      missionId: run.watchMissionId || "",
      status: run.status,
      message: run.error || "",
      createdAt: run.endedAt || run.startedAt || "",
    }));
  return [...failedAgentRuns, ...failedToolRuns, ...failedWatchRuns]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 100);
}

function buildAdminDashboard(data = {}, options = {}) {
  ensureAdminControl(data);
  const users = adminUsers(data, options);
  const currentId = currentAccountId(data, options);
  const orders = adminOrders(data, users);
  const tokenUsage = adminTokenUsage(data, currentId);
  const modelCalls = adminModelCalls(data, currentId);
  const errorLogs = adminErrorLogs(data);
  const costControl = buildCostControlState(data);
  const paidAmountCny = orders.filter((order) => order.status === "paid").reduce((sum, order) => sum + order.amountCny, 0);
  const pendingOrderCount = orders.filter((order) => order.status === "pending").length;
  const paidOrderCount = orders.filter((order) => order.status === "paid").length;
  const activeUsers = users.filter((user) => !user.banned && user.status !== "revoked").length;
  const estimatedModelCostCny = Number((costControl.modelCostCny || tokenUsage.estimatedModelCostCny || 0).toFixed(4));
  const taskCostCny = Number((costControl.taskCostCny || 0).toFixed(4));
  const totalCostCny = Number((estimatedModelCostCny + taskCostCny).toFixed(4));
  const grossProfitCny = Number((paidAmountCny - totalCostCny).toFixed(2));
  const grossMarginPercent = paidAmountCny > 0 ? Math.round((grossProfitCny / paidAmountCny) * 100) : 0;
  const planDistribution = users.reduce((map, user) => {
    const plan = user.plan || "free";
    map[plan] = (map[plan] || 0) + 1;
    return map;
  }, {});
  return {
    generatedAt: nowIso(),
    overview: {
      userCount: users.length,
      activeUsers,
      bannedUsers: users.filter((user) => user.banned).length,
      paidAmountCny: Number(paidAmountCny.toFixed(2)),
      paidOrderCount,
      pendingOrderCount,
      totalTokens: tokenUsage.totalTokens,
      estimatedModelCostCny,
      taskCostCny,
      totalCostCny,
      grossProfitCny,
      grossMarginPercent,
      highCostTaskCount: costControl.highCostTaskCount,
      highCostConfirmationCount: costControl.confirmationCount,
      deviceCount: users.reduce((sum, user) => sum + Number(user.deviceCount || 0), 0),
      failedLogCount: errorLogs.length,
      planDistribution,
    },
    users,
    plans: adminPlans(data, options),
    orders,
    tokenUsage,
    modelCalls,
    devices: adminDevices(users),
    errorLogs,
    costControl,
    tokenGrants: (data.adminControl.tokenGrants || []).slice(0, 100),
    auditEvents: (data.adminControl.auditEvents || []).slice(0, 100),
  };
}

function adminSectionRows(dashboard = {}, section = "") {
  const key = normalizeSection(section);
  const rows = {
    users: dashboard.users || [],
    plans: dashboard.plans || [],
    orders: dashboard.orders || [],
    tokenUsage: dashboard.tokenUsage?.events || [],
    modelCalls: dashboard.modelCalls || [],
    devices: dashboard.devices || [],
    errorLogs: dashboard.errorLogs || [],
    costControl: dashboard.costControl?.records || [],
    tokenGrants: dashboard.tokenGrants || [],
    auditEvents: dashboard.auditEvents || [],
  }[key];
  if (!rows) {
    const error = new Error("Unknown admin section");
    error.statusCode = 404;
    error.code = "ADMIN_SECTION_NOT_FOUND";
    throw error;
  }
  return { key, rows };
}

function adminSectionSummary(dashboard = {}, section = "") {
  const key = normalizeSection(section);
  if (key === "orders") {
    return {
      paidAmountCny: dashboard.overview?.paidAmountCny || 0,
      paidOrderCount: dashboard.overview?.paidOrderCount || 0,
      pendingOrderCount: dashboard.overview?.pendingOrderCount || 0,
    };
  }
  if (key === "modelCalls") {
    return {
      totalCalls: dashboard.modelCalls?.length || 0,
      estimatedModelCostCny: dashboard.overview?.estimatedModelCostCny || 0,
    };
  }
  if (key === "costControl") {
    return {
      taskCostCny: dashboard.overview?.taskCostCny || 0,
      totalCostCny: dashboard.overview?.totalCostCny || 0,
      highCostTaskCount: dashboard.overview?.highCostTaskCount || 0,
      highCostConfirmationCount: dashboard.overview?.highCostConfirmationCount || 0,
    };
  }
  if (key === "users") {
    return {
      userCount: dashboard.overview?.userCount || 0,
      activeUsers: dashboard.overview?.activeUsers || 0,
      bannedUsers: dashboard.overview?.bannedUsers || 0,
    };
  }
  return {};
}

function buildAdminSection(data = {}, section = "", query = {}, options = {}) {
  const dashboard = buildAdminDashboard(data, options);
  const { key, rows } = adminSectionRows(dashboard, section);
  const filtered = filterRows(rows, query);
  return {
    section: key,
    generatedAt: dashboard.generatedAt,
    summary: adminSectionSummary(dashboard, key),
    ...paginateRows(filtered, query),
  };
}

function csvColumnsForSection(section = "") {
  const key = normalizeSection(section);
  const common = {
    users: [
      { label: "accountId", key: "accountId" },
      { label: "email", key: "email" },
      { label: "displayName", key: "displayName" },
      { label: "workspaceName", key: "workspaceName" },
      { label: "status", key: "status" },
      { label: "plan", key: "plan" },
      { label: "monthlyTokens", key: "monthlyTokens" },
      { label: "usedTokens", key: "usedTokens" },
      { label: "paidAmountCny", key: "paidAmountCny" },
      { label: "estimatedModelCostCny", key: "estimatedModelCostCny" },
      { label: "deviceCount", key: "deviceCount" },
    ],
    plans: [
      { label: "id", key: "id" },
      { label: "label", key: "label" },
      { label: "monthlyTokens", key: "monthlyTokens" },
      { label: "seats", key: "seats" },
      { label: "amountCny", key: "amountCny" },
    ],
    orders: [
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "provider", key: "provider" },
      { label: "plan", key: "plan" },
      { label: "status", key: "status" },
      { label: "amountCny", key: "amountCny" },
      { label: "customerEmail", key: "customerEmail" },
      { label: "paidAt", key: "paidAt" },
      { label: "createdAt", key: "createdAt" },
    ],
    tokenUsage: [
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "tokens", key: "tokens" },
      { label: "reason", key: "reason" },
      { label: "missionId", key: "missionId" },
      { label: "createdAt", key: "createdAt" },
    ],
    modelCalls: [
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "provider", key: "provider" },
      { label: "model", key: "model" },
      { label: "label", key: "label" },
      { label: "tokens", key: "tokens" },
      { label: "estimatedCostCny", key: "estimatedCostCny" },
      { label: "createdAt", key: "createdAt" },
    ],
    costControl: [
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "missionId", key: "missionId" },
      { label: "skillId", key: "skillId" },
      { label: "taskType", key: "taskType" },
      { label: "label", key: "label" },
      { label: "provider", key: "provider" },
      { label: "modelTokens", key: "modelTokens" },
      { label: "estimatedCostCny", key: "estimatedCostCny" },
      { label: "actualCostCny", key: "actualCostCny" },
      { label: "taskCostCny", key: "taskCostCny" },
      { label: "highCost", value: (row) => row.highCost?.required ? "yes" : "no" },
      { label: "status", key: "status" },
      { label: "createdAt", key: "createdAt" },
    ],
    devices: [
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "user", key: "user" },
      { label: "name", key: "name" },
      { label: "platform", key: "platform" },
      { label: "runtime", key: "runtime" },
      { label: "status", key: "status" },
      { label: "boundAt", key: "boundAt" },
      { label: "lastSeenAt", key: "lastSeenAt" },
    ],
    errorLogs: [
      { label: "source", key: "source" },
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "status", key: "status" },
      { label: "message", key: "message" },
      { label: "createdAt", key: "createdAt" },
    ],
    tokenGrants: [
      { label: "id", key: "id" },
      { label: "accountId", key: "accountId" },
      { label: "tokens", key: "tokens" },
      { label: "reason", key: "reason" },
      { label: "createdAt", key: "createdAt" },
    ],
    auditEvents: [
      { label: "id", key: "id" },
      { label: "actor", key: "actor" },
      { label: "action", key: "action" },
      { label: "accountId", key: "accountId" },
      { label: "detail", value: (row) => JSON.stringify(row.detail || {}) },
      { label: "createdAt", key: "createdAt" },
    ],
  };
  return common[key] || null;
}

function exportAdminSectionCsv(data = {}, section = "", query = {}, options = {}) {
  const key = normalizeSection(section);
  const columns = csvColumnsForSection(key);
  if (!columns) {
    const error = new Error("Unknown admin section");
    error.statusCode = 404;
    error.code = "ADMIN_SECTION_NOT_FOUND";
    throw error;
  }
  const dashboard = buildAdminDashboard(data, options);
  const { rows } = adminSectionRows(dashboard, key);
  const items = filterRows(rows, query);
  return {
    filename: `lamboo-admin-${key}-${new Date().toISOString().slice(0, 10)}.csv`,
    contentType: "text/csv; charset=utf-8",
    content: `\uFEFF${toCsv(columns, items)}`,
  };
}

function writeAdminAudit(data = {}, event = {}) {
  const admin = ensureAdminControl(data);
  admin.auditEvents.unshift({
    id: `admin_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    actor: event.actor || "operator",
    action: event.action || "admin_action",
    accountId: event.accountId || "",
    detail: event.detail || {},
    createdAt: nowIso(),
  });
  admin.auditEvents = admin.auditEvents.slice(0, 300);
}

function findStoredUserIndex(data = {}, accountId = "") {
  const admin = ensureAdminControl(data);
  return admin.users.findIndex((user) => user.accountId === accountId);
}

function assertKnownUser(data = {}, accountId = "", options = {}) {
  const id = safeString(accountId, "");
  const users = adminUsers(data, options);
  const user = users.find((item) => item.accountId === id);
  if (!user) {
    const error = new Error("Admin user not found");
    error.statusCode = 404;
    error.code = "ADMIN_USER_NOT_FOUND";
    throw error;
  }
  return user;
}

function createAdminUser(data = {}, payload = {}, options = {}) {
  const admin = ensureAdminControl(data);
  const email = safeString(payload.email, "");
  const accountId = safeString(payload.accountId, inferAccountId(payload));
  if (admin.users.some((user) => user.accountId === accountId || (email && user.email === email))) {
    const error = new Error("Admin user already exists");
    error.statusCode = 409;
    error.code = "ADMIN_USER_EXISTS";
    throw error;
  }
  const plan = adminPlanFor(data, payload.plan || "free", options);
  const timestamp = nowIso();
  const user = {
    accountId,
    email,
    displayName: safeString(payload.displayName, email || "Customer"),
    workspaceName: safeString(payload.workspaceName, "Customer Workspace"),
    status: "active",
    plan: plan.id,
    planLabel: plan.label,
    subscriptionStatus: "active",
    monthlyTokens: Number(payload.monthlyTokens || plan.monthlyTokens || 0),
    usedTokens: 0,
    devices: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  admin.users.unshift(user);
  writeAdminAudit(data, {
    action: "create_user",
    accountId,
    detail: { email, plan: plan.id },
  });
  return { user, dashboard: buildAdminDashboard(data, options) };
}

function setAdminUserPlan(data = {}, accountId = "", payload = {}, options = {}) {
  const target = assertKnownUser(data, accountId, options);
  const plan = adminPlanFor(data, payload.plan || payload.planId || target.plan || "pro", options);
  const currentId = currentAccountId(data, options);
  if (target.accountId === currentId) {
    const accountControl = updateSubscriptionPlan(data, {
      plan: plan.id,
      label: plan.label,
      monthlyTokens: plan.monthlyTokens,
      seats: plan.seats,
      desktopDeviceLimit: plan.desktopDeviceLimit,
      mobileDeviceLimit: plan.mobileDeviceLimit,
      activatedByOrderId: "admin_manual",
      paymentProvider: "admin",
    }, options);
    writeAdminAudit(data, {
      action: "set_plan",
      accountId: target.accountId,
      detail: { plan: plan.id },
    });
    return { accountControl, dashboard: buildAdminDashboard(data, options) };
  }
  const admin = ensureAdminControl(data);
  const index = findStoredUserIndex(data, target.accountId);
  if (index < 0) throw new Error("Stored admin user not found");
  admin.users[index] = {
    ...admin.users[index],
    plan: plan.id,
    planLabel: plan.label,
    monthlyTokens: Number(payload.monthlyTokens || plan.monthlyTokens || 0),
    subscriptionStatus: "active",
    updatedAt: nowIso(),
  };
  writeAdminAudit(data, {
    action: "set_plan",
    accountId: target.accountId,
    detail: { plan: plan.id },
  });
  return { user: admin.users[index], dashboard: buildAdminDashboard(data, options) };
}

function updateAdminPlanConfig(data = {}, planId = "", payload = {}, options = {}) {
  const id = String(planId || payload.id || "").trim().toLowerCase();
  if (!knownPlanIds().includes(id)) {
    const error = new Error("Unknown subscription plan");
    error.statusCode = 404;
    error.code = "ADMIN_PLAN_NOT_FOUND";
    throw error;
  }
  const admin = ensureAdminControl(data);
  const current = adminPlanFor(data, id, options);
  const next = {
    ...normalizePlanConfig(id, {
      ...current,
      ...payload,
      features: {
        ...(current.features || {}),
        ...(payload.features || {}),
      },
    }),
    updatedAt: nowIso(),
  };
  const index = admin.plans.findIndex((plan) => plan.id === id);
  if (index >= 0) admin.plans[index] = next;
  else admin.plans.push(next);
  admin.plans.sort((a, b) => knownPlanIds().indexOf(a.id) - knownPlanIds().indexOf(b.id));
  writeAdminAudit(data, {
    action: "update_plan_config",
    accountId: "",
    detail: {
      plan: next.id,
      amountCny: next.amountCny,
      monthlyTokens: next.monthlyTokens,
      seats: next.seats,
      desktopDeviceLimit: next.desktopDeviceLimit,
      mobileDeviceLimit: next.mobileDeviceLimit,
    },
  });
  return { plan: next, dashboard: buildAdminDashboard(data, options) };
}

function setAdminUserBan(data = {}, accountId = "", payload = {}, options = {}) {
  const target = assertKnownUser(data, accountId, options);
  const admin = ensureAdminControl(data);
  const index = findStoredUserIndex(data, target.accountId);
  const stored = index >= 0 ? admin.users[index] : {
    accountId: target.accountId,
    email: target.email,
    displayName: target.displayName,
    workspaceName: target.workspaceName,
    plan: target.plan,
    planLabel: target.planLabel,
    monthlyTokens: target.monthlyTokens,
  };
  const banned = payload.banned !== false;
  const next = {
    ...stored,
    status: banned ? "banned" : "active",
    banReason: banned ? safeString(payload.reason, "manual_admin_ban") : "",
    updatedAt: nowIso(),
  };
  if (index >= 0) admin.users[index] = next;
  else admin.users.unshift(next);
  writeAdminAudit(data, {
    action: banned ? "ban_user" : "unban_user",
    accountId: target.accountId,
    detail: { reason: next.banReason },
  });
  return { user: decorateUser(data, next, options), dashboard: buildAdminDashboard(data, options) };
}

function grantAdminUserTokens(data = {}, accountId = "", payload = {}, options = {}) {
  const target = assertKnownUser(data, accountId, options);
  const tokens = Math.max(1, Math.ceil(Number(payload.tokens || payload.amount || 0)));
  const reason = safeString(payload.reason, "manual_quota_topup");
  const currentId = currentAccountId(data, options);
  if (target.accountId === currentId) {
    const normalized = normalizeAccountControl(data, options);
    normalized.subscription.monthlyTokens = Number(normalized.subscription.monthlyTokens || 0) + tokens;
    data.accountControl = {
      ...normalized,
      updatedAt: nowIso(),
    };
    data.hybrid = data.hybrid || {};
    data.hybrid.subscription = {
      ...(data.hybrid.subscription || {}),
      plan: normalized.subscription.plan,
      monthlyTokens: normalized.subscription.monthlyTokens,
      seats: normalized.subscription.seats,
    };
  } else {
    const admin = ensureAdminControl(data);
    const index = findStoredUserIndex(data, target.accountId);
    if (index < 0) throw new Error("Stored admin user not found");
    admin.users[index] = {
      ...admin.users[index],
      monthlyTokens: Number(admin.users[index].monthlyTokens || 0) + tokens,
      updatedAt: nowIso(),
    };
  }
  const admin = ensureAdminControl(data);
  admin.tokenGrants.unshift({
    id: `grant_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    accountId: target.accountId,
    tokens,
    reason,
    createdAt: nowIso(),
  });
  admin.tokenGrants = admin.tokenGrants.slice(0, 200);
  writeAdminAudit(data, {
    action: "grant_tokens",
    accountId: target.accountId,
    detail: { tokens, reason },
  });
  return { dashboard: buildAdminDashboard(data, options) };
}

function revokeAdminDevice(data = {}, accountId = "", deviceId = "", payload = {}, options = {}) {
  const target = assertKnownUser(data, accountId, options);
  const id = safeString(deviceId, "");
  if (!id) {
    const error = new Error("Admin device id is required");
    error.statusCode = 400;
    error.code = "ADMIN_DEVICE_ID_REQUIRED";
    throw error;
  }
  const reason = safeString(payload.reason, "manual_device_revoke");
  const currentId = currentAccountId(data, options);
  if (target.accountId === currentId) {
    const normalized = normalizeAccountControl(data, options);
    const devices = Array.isArray(normalized.devices) ? normalized.devices : [];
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
      revokeReason: reason,
    };
    data.accountControl = {
      ...normalized,
      devices,
      updatedAt: nowIso(),
    };
  } else {
    const admin = ensureAdminControl(data);
    const userIndex = findStoredUserIndex(data, target.accountId);
    if (userIndex < 0) {
      const error = new Error("Stored admin user not found");
      error.statusCode = 404;
      error.code = "ADMIN_USER_NOT_FOUND";
      throw error;
    }
    const devices = Array.isArray(admin.users[userIndex].devices) ? admin.users[userIndex].devices : [];
    const deviceIndex = devices.findIndex((device) => device.id === id);
    if (deviceIndex < 0) {
      const error = new Error("Admin device not found");
      error.statusCode = 404;
      error.code = "ADMIN_DEVICE_NOT_FOUND";
      throw error;
    }
    devices[deviceIndex] = {
      ...devices[deviceIndex],
      status: "revoked",
      revokedAt: nowIso(),
      revokeReason: reason,
    };
    admin.users[userIndex] = {
      ...admin.users[userIndex],
      devices,
      updatedAt: nowIso(),
    };
  }
  writeAdminAudit(data, {
    action: "revoke_device",
    accountId: target.accountId,
    detail: { deviceId: id, reason },
  });
  return { dashboard: buildAdminDashboard(data, options) };
}

module.exports = {
  buildAdminDashboard,
  buildAdminSection,
  createAdminUser,
  exportAdminSectionCsv,
  grantAdminUserTokens,
  revokeAdminDevice,
  setAdminUserBan,
  setAdminUserPlan,
  updateAdminPlanConfig,
};
