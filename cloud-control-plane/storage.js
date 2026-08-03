const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { defaultCloudData } = require("./index");
const { normalizeAccountControl, maskEmail } = require("../packages/account-control");
const { buildAdminDashboard } = require("../packages/admin-control");
const { buildBillingGatewayState } = require("../packages/billing-gateway");

const DEFAULT_DATA_PATH = path.join(__dirname, "data", "cloud-control-plane.json");
const STATE_KEY = "primary";
const DEFAULT_TABLE_PREFIX = "lamboo_cp";

function portableConfiguredPath(value, fallback) {
  const configured = String(value || "").trim();
  const fallbackPath = path.resolve(fallback);
  if (!configured) return fallbackPath;
  if (process.platform !== "win32" && /^[a-zA-Z]:[\\/]/.test(configured)) {
    return fallbackPath;
  }
  return path.resolve(configured);
}

function cloudDataPath(env = process.env) {
  return portableConfiguredPath(env.CLOUD_CONTROL_PLANE_DATA, DEFAULT_DATA_PATH);
}

function cloudStorageMode(env = process.env) {
  const explicit = String(env.CLOUD_CONTROL_PLANE_STORAGE || "").trim().toLowerCase();
  if (explicit) return explicit;
  return env.DATABASE_URL || env.CLOUD_DATABASE_URL ? "postgres" : "file";
}

function loadFileCloudData(env = process.env) {
  const file = cloudDataPath(env);
  if (!fs.existsSync(file)) return defaultCloudData();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : defaultCloudData();
  } catch {
    return defaultCloudData();
  }
}

function saveFileCloudData(data, env = process.env) {
  const file = cloudDataPath(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function requirePg() {
  try {
    return require("pg");
  } catch (error) {
    const missing = new Error("Postgres storage requires the pg package. Run npm install pg before production deployment.");
    missing.code = "POSTGRES_DRIVER_MISSING";
    missing.cause = error;
    throw missing;
  }
}

function postgresConnectionString(env = process.env) {
  return String(env.CLOUD_DATABASE_URL || env.DATABASE_URL || "").trim();
}

function sanitizeSqlIdentifier(value = "", fallback = "lamboo_cp") {
  const text = String(value || "").replace(/[^\w]/g, "_").replace(/^_+|_+$/g, "");
  return text || fallback;
}

function cloudControlPlaneTableNames(env = process.env) {
  const prefix = sanitizeSqlIdentifier(env.CLOUD_CONTROL_PLANE_TABLE_PREFIX || DEFAULT_TABLE_PREFIX, DEFAULT_TABLE_PREFIX);
  return {
    state: sanitizeSqlIdentifier(env.CLOUD_CONTROL_PLANE_TABLE || "lamboo_control_plane_state", "lamboo_control_plane_state"),
    users: `${prefix}_users`,
    orders: `${prefix}_orders`,
    devices: `${prefix}_devices`,
    modelCalls: `${prefix}_model_calls`,
    tokenGrants: `${prefix}_token_grants`,
    auditEvents: `${prefix}_audit_events`,
    plans: `${prefix}_plans`,
    costRecords: `${prefix}_cost_records`,
    costConfirmations: `${prefix}_cost_confirmations`,
    errorLogs: `${prefix}_error_logs`,
  };
}

function cloudSchemaStatements(tables = cloudControlPlaneTableNames()) {
  return [
    `CREATE TABLE IF NOT EXISTS ${tables.state} (
      key TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.users} (
      account_id TEXT PRIMARY KEY,
      email_hash TEXT NOT NULL DEFAULT '',
      email_masked TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      workspace_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      plan TEXT NOT NULL DEFAULT 'free',
      subscription_status TEXT NOT NULL DEFAULT 'active',
      monthly_tokens BIGINT NOT NULL DEFAULT 0,
      used_tokens BIGINT NOT NULL DEFAULT 0,
      remaining_tokens BIGINT NOT NULL DEFAULT 0,
      device_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.orders} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT '',
      amount_cny NUMERIC(12, 2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.devices} (
      account_id TEXT NOT NULL,
      id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      bound_at TIMESTAMPTZ,
      last_seen_at TIMESTAMPTZ,
      data JSONB NOT NULL,
      PRIMARY KEY (account_id, id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.modelCalls} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      mission_id TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      tokens BIGINT NOT NULL DEFAULT 0,
      estimated_cost_cny NUMERIC(12, 6) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.tokenGrants} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      tokens BIGINT NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.auditEvents} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.plans} (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL DEFAULT '',
      monthly_tokens BIGINT NOT NULL DEFAULT 0,
      seats INTEGER NOT NULL DEFAULT 1,
      amount_cny NUMERIC(12, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'cny',
      features JSONB NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.costRecords} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      mission_id TEXT NOT NULL DEFAULT '',
      skill_id TEXT NOT NULL DEFAULT '',
      task_type TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      model_tokens BIGINT NOT NULL DEFAULT 0,
      estimated_cost_cny NUMERIC(12, 6) NOT NULL DEFAULT 0,
      actual_cost_cny NUMERIC(12, 6) NOT NULL DEFAULT 0,
      model_cost_cny NUMERIC(12, 6) NOT NULL DEFAULT 0,
      task_cost_cny NUMERIC(12, 6) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '',
      high_cost_required BOOLEAN NOT NULL DEFAULT FALSE,
      high_cost_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.costConfirmations} (
      id TEXT PRIMARY KEY,
      record_id TEXT NOT NULL DEFAULT '',
      account_id TEXT NOT NULL DEFAULT '',
      mission_id TEXT NOT NULL DEFAULT '',
      estimated_cost_cny NUMERIC(12, 6) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.errorLogs} (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL DEFAULT '',
      account_id TEXT NOT NULL DEFAULT '',
      mission_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS ${tables.users}_plan_idx ON ${tables.users} (plan)`,
    `CREATE INDEX IF NOT EXISTS ${tables.orders}_account_idx ON ${tables.orders} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.modelCalls}_account_idx ON ${tables.modelCalls} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.auditEvents}_account_idx ON ${tables.auditEvents} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.costRecords}_account_idx ON ${tables.costRecords} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.errorLogs}_account_idx ON ${tables.errorLogs} (account_id, created_at DESC)`,
  ];
}

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function isoOrNull(value = "") {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function buildRelationalSnapshot(data = {}, env = process.env) {
  const users = Array.isArray(data.users) ? data.users : [];
  const auditEvents = Array.isArray(data.adminControl?.auditEvents) ? data.adminControl.auditEvents : [];
  const tokenGrants = Array.isArray(data.adminControl?.tokenGrants) ? data.adminControl.tokenGrants : [];
  const rows = {
    plans: [],
    users: [],
    orders: [],
    devices: [],
    modelCalls: [],
    tokenGrants: [],
    auditEvents: [],
    costRecords: [],
    costConfirmations: [],
    errorLogs: [],
  };

  const billingGateway = buildBillingGatewayState(data, { env });
  const dashboardPlans = buildAdminDashboard(data, { env, billingGateway }).plans || [];
  for (const plan of dashboardPlans) {
    rows.plans.push({
      id: plan.id,
      label: plan.label || plan.id,
      monthlyTokens: Number(plan.monthlyTokens || 0),
      seats: Number(plan.seats || 1),
      amountCny: Number(plan.amountCny || 0),
      currency: plan.currency || "cny",
      features: {
        localRuntime: Boolean(plan.features?.localRuntime),
        longRunningTasks: Boolean(plan.features?.longRunningTasks),
        enterpriseAudit: Boolean(plan.features?.enterpriseAudit),
        byok: Boolean(plan.features?.byok),
        privateDeployment: Boolean(plan.features?.privateDeployment),
      },
      data: plan,
    });
  }

  for (const user of users) {
    const accountControl = normalizeAccountControl(user.data || {}, { env });
    const email = String(user.email || accountControl.account.email || "");
    const devices = Array.isArray(accountControl.devices) ? accountControl.devices : [];
    rows.users.push({
      accountId: user.accountId || accountControl.account.accountId || "",
      emailHash: email ? stableHash(email.toLowerCase()) : "",
      emailMasked: maskEmail(email),
      displayName: user.displayName || accountControl.account.displayName || "",
      workspaceName: user.workspaceName || accountControl.account.workspaceName || "",
      status: user.status || "active",
      plan: accountControl.subscription?.plan || "free",
      subscriptionStatus: accountControl.subscription?.status || "unknown",
      monthlyTokens: Number(accountControl.subscription?.monthlyTokens || 0),
      usedTokens: Number(accountControl.usage?.monthlyTokensUsed || 0),
      remainingTokens: Math.max(0, Number(accountControl.subscription?.monthlyTokens || 0) - Number(accountControl.usage?.monthlyTokensUsed || 0)),
      deviceCount: devices.filter((device) => device.status !== "revoked").length,
      createdAt: isoOrNull(user.createdAt),
      updatedAt: isoOrNull(user.updatedAt || accountControl.updatedAt),
      data: user,
    });

    for (const order of Array.isArray(user.data?.billing?.orders) ? user.data.billing.orders : []) {
      rows.orders.push({
        id: order.id || "",
        accountId: order.accountId || user.accountId || "",
        provider: order.provider || "",
        plan: order.plan || "",
        amountCny: Number(order.amountCny || order.totalAmount || order.amount || 0),
        status: order.status || "",
        createdAt: isoOrNull(order.createdAt),
        updatedAt: isoOrNull(order.updatedAt),
        paidAt: isoOrNull(order.paidAt || order.subscriptionAppliedAt),
        data: order,
      });
    }

    for (const device of devices) {
      rows.devices.push({
        accountId: user.accountId || accountControl.account.accountId || "",
        id: device.id || "",
        name: device.name || "",
        platform: device.platform || "",
        status: device.status || "",
        boundAt: isoOrNull(device.boundAt),
        lastSeenAt: isoOrNull(device.lastSeenAt),
        data: device,
      });
    }

    for (const call of Array.isArray(user.data?.modelGateway?.calls) ? user.data.modelGateway.calls : []) {
      rows.modelCalls.push({
        id: call.id || "",
        accountId: call.accountId || user.accountId || "",
        provider: call.provider || "",
        model: call.model || "",
        missionId: call.missionId || "",
        label: call.label || call.reason || "",
        tokens: Number(call.tokens || call.totalTokens || 0),
        estimatedCostCny: Number(call.estimatedCostCny || 0),
        createdAt: isoOrNull(call.createdAt),
        data: call,
      });
    }

    for (const record of Array.isArray(user.data?.costControl?.records) ? user.data.costControl.records : []) {
      rows.costRecords.push({
        id: record.id || "",
        accountId: record.accountId || user.accountId || "",
        missionId: record.missionId || "",
        skillId: record.skillId || "",
        taskType: record.taskType || "",
        label: record.label || record.taskType || "",
        provider: record.provider || "",
        modelTokens: Number(record.modelTokens || 0),
        estimatedCostCny: Number(record.estimatedCostCny || 0),
        actualCostCny: Number(record.actualCostCny || record.estimatedCostCny || 0),
        modelCostCny: Number(record.modelCostCny || 0),
        taskCostCny: Number(record.taskCostCny || 0),
        status: record.status || "",
        highCostRequired: Boolean(record.highCost?.required),
        highCostConfirmed: Boolean(record.highCost?.confirmed),
        createdAt: isoOrNull(record.createdAt),
        data: record,
      });
    }

    for (const confirmation of Array.isArray(user.data?.costControl?.confirmations) ? user.data.costControl.confirmations : []) {
      rows.costConfirmations.push({
        id: confirmation.id || "",
        recordId: confirmation.recordId || "",
        accountId: confirmation.accountId || user.accountId || "",
        missionId: confirmation.missionId || "",
        estimatedCostCny: Number(confirmation.estimatedCostCny || 0),
        createdAt: isoOrNull(confirmation.createdAt),
        data: confirmation,
      });
    }
  }

  for (const grant of tokenGrants) {
    rows.tokenGrants.push({
      id: grant.id || "",
      accountId: grant.accountId || "",
      tokens: Number(grant.tokens || 0),
      reason: grant.reason || "",
      createdAt: isoOrNull(grant.createdAt),
      data: grant,
    });
  }

  for (const event of auditEvents) {
    rows.auditEvents.push({
      id: event.id || "",
      accountId: event.accountId || "",
      actor: event.actor || "",
      action: event.action || "",
      createdAt: isoOrNull(event.createdAt),
      data: event,
    });
  }

  for (const event of Array.isArray(data.cloudAudit) ? data.cloudAudit : []) {
    if (!(event.status === "failed" || event.error)) continue;
    rows.errorLogs.push({
      id: event.id || `error_${stableHash(JSON.stringify(event)).slice(0, 16)}`,
      source: event.source || "cloud_audit",
      accountId: event.accountId || "",
      missionId: event.missionId || "",
      status: event.status || "failed",
      message: event.error || event.message || "",
      createdAt: isoOrNull(event.createdAt),
      data: event,
    });
  }

  return rows;
}

function positiveInt(value, fallback = 1) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeRelationalAdminSection(section = "") {
  const raw = String(section || "").trim();
  const compact = raw.replace(/[-_\s]/g, "").toLowerCase();
  const aliases = {
    users: "users",
    orders: "orders",
    devices: "devices",
    modelcalls: "modelCalls",
    modelcall: "modelCalls",
    tokenusage: "tokenGrants",
    tokengrants: "tokenGrants",
    tokengrant: "tokenGrants",
    auditevents: "auditEvents",
    auditevent: "auditEvents",
    costcontrol: "costControl",
    errorlogs: "errorLogs",
    logs: "errorLogs",
    errors: "errorLogs",
  };
  return aliases[compact] || raw;
}

function relationalAdminSectionConfig(section = "", env = process.env) {
  const tables = cloudControlPlaneTableNames(env);
  const key = normalizeRelationalAdminSection(section);
  return {
    plans: {
      key: "plans",
      table: tables.plans,
      searchable: ["id", "label", "currency"],
      filters: {},
      orderBy: "monthly_tokens ASC, id ASC",
    },
    users: {
      key: "users",
      table: tables.users,
      searchable: ["account_id", "email_masked", "display_name", "workspace_name", "status", "plan", "subscription_status"],
      filters: { status: "status", plan: "plan", accountId: "account_id" },
      orderBy: "updated_at DESC NULLS LAST, created_at DESC NULLS LAST, account_id ASC",
    },
    orders: {
      key: "orders",
      table: tables.orders,
      searchable: ["id", "account_id", "provider", "plan", "status"],
      filters: { status: "status", plan: "plan", provider: "provider", accountId: "account_id" },
      orderBy: "created_at DESC NULLS LAST, id ASC",
    },
    devices: {
      key: "devices",
      table: tables.devices,
      searchable: ["id", "account_id", "name", "platform", "status"],
      filters: { status: "status", accountId: "account_id" },
      orderBy: "last_seen_at DESC NULLS LAST, bound_at DESC NULLS LAST, id ASC",
    },
    modelCalls: {
      key: "modelCalls",
      table: tables.modelCalls,
      searchable: ["id", "account_id", "provider", "model", "mission_id", "label"],
      filters: { provider: "provider", accountId: "account_id" },
      orderBy: "created_at DESC NULLS LAST, id ASC",
    },
    tokenGrants: {
      key: "tokenGrants",
      table: tables.tokenGrants,
      searchable: ["id", "account_id", "reason"],
      filters: { accountId: "account_id" },
      orderBy: "created_at DESC NULLS LAST, id ASC",
    },
    auditEvents: {
      key: "auditEvents",
      table: tables.auditEvents,
      searchable: ["id", "account_id", "actor", "action"],
      filters: { accountId: "account_id" },
      orderBy: "created_at DESC NULLS LAST, id ASC",
    },
    costControl: {
      key: "costControl",
      table: tables.costRecords,
      searchable: ["id", "account_id", "mission_id", "skill_id", "task_type", "label", "provider", "status"],
      filters: { status: "status", provider: "provider", accountId: "account_id" },
      orderBy: "created_at DESC NULLS LAST, id ASC",
    },
    errorLogs: {
      key: "errorLogs",
      table: tables.errorLogs,
      searchable: ["id", "source", "account_id", "mission_id", "status", "message"],
      filters: { status: "status", accountId: "account_id" },
      orderBy: "created_at DESC NULLS LAST, id ASC",
    },
  }[key] || null;
}

function buildRelationalAdminSectionQuery(section = "", query = {}, env = process.env) {
  const config = relationalAdminSectionConfig(section, env);
  if (!config) return null;

  const page = positiveInt(query.page, 1);
  const pageSize = Math.min(100, positiveInt(query.pageSize || query.limit, 10));
  const offset = (page - 1) * pageSize;
  const where = [];
  const values = [];
  const keyword = String(query.q || query.keyword || query.search || "").trim();
  if (keyword) {
    values.push(`%${keyword}%`);
    const placeholder = `$${values.length}`;
    where.push(`(${config.searchable.map((column) => `${column} ILIKE ${placeholder}`).join(" OR ")})`);
  }
  for (const [queryKey, column] of Object.entries(config.filters)) {
    if (query[queryKey] === undefined || query[queryKey] === null || String(query[queryKey]).trim() === "") continue;
    values.push(String(query[queryKey]).trim());
    where.push(`${column} = $${values.length}`);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const countValues = [...values];
  const selectValues = [...values, pageSize, offset];
  return {
    key: config.key,
    table: config.table,
    page,
    pageSize,
    countSql: `SELECT COUNT(*)::int AS total FROM ${config.table} ${whereSql}`,
    countValues,
    selectSql: `SELECT * FROM ${config.table} ${whereSql} ORDER BY ${config.orderBy} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    selectValues,
  };
}

function numberFromRow(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatRelationalAdminRow(section = "", row = {}) {
  const key = normalizeRelationalAdminSection(section);
  if (key === "plans") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    const amountCny = numberFromRow(row.amount_cny);
    return {
      id: row.id || "",
      label: row.label || "",
      monthlyTokens: numberFromRow(row.monthly_tokens),
      seats: numberFromRow(row.seats, 1),
      amount: Math.round(amountCny * 100),
      amountCny,
      currency: row.currency || "cny",
      features: row.features && typeof row.features === "object" ? row.features : {},
      data,
    };
  }
  if (key === "users") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    const monthlyTokens = numberFromRow(row.monthly_tokens);
    const usedTokens = numberFromRow(row.used_tokens);
    return {
      accountId: row.account_id || "",
      email: data.email || row.email_masked || "",
      emailMasked: row.email_masked || "",
      displayName: row.display_name || "",
      workspaceName: row.workspace_name || "",
      status: row.status || "",
      plan: row.plan || "",
      planLabel: row.plan || "",
      subscriptionStatus: row.subscription_status || "",
      monthlyTokens,
      usedTokens,
      remainingTokens: numberFromRow(row.remaining_tokens),
      deviceCount: numberFromRow(row.device_count),
      usagePercent: monthlyTokens > 0 ? Math.round((usedTokens / monthlyTokens) * 100) : 0,
      banned: row.status === "banned" || row.status === "revoked",
      paidAmountCny: numberFromRow(row.paid_amount_cny),
      orderCount: numberFromRow(row.order_count),
      estimatedModelCostCny: numberFromRow(row.estimated_model_cost_cny),
      modelCallCount: numberFromRow(row.model_call_count),
      createdAt: row.created_at || "",
      updatedAt: row.updated_at || "",
    };
  }
  if (key === "orders") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    return {
      id: row.id || "",
      accountId: row.account_id || "",
      provider: row.provider || "",
      plan: row.plan || "",
      status: row.status || "",
      amount: numberFromRow(data.amount || row.amount_cny),
      amountCny: numberFromRow(row.amount_cny),
      currency: data.currency || "cny",
      customerEmail: data.customerEmail || "",
      customerName: data.customerName || "",
      providerOrderId: data.providerOrderId || "",
      createdAt: row.created_at || "",
      paidAt: row.paid_at || "",
      updatedAt: row.updated_at || "",
    };
  }
  if (key === "devices") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    return {
      id: row.id || "",
      accountId: row.account_id || "",
      user: data.user || "",
      name: row.name || "",
      platform: row.platform || "",
      runtime: data.runtime || "",
      status: row.status || "",
      boundAt: row.bound_at || "",
      lastSeenAt: row.last_seen_at || "",
      revokedAt: data.revokedAt || "",
      revokeReason: data.revokeReason || "",
    };
  }
  if (key === "modelCalls") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    return {
      id: row.id || "",
      accountId: row.account_id || "",
      provider: row.provider || "",
      model: row.model || "",
      label: row.label || data.label || "",
      reason: data.reason || "",
      missionId: row.mission_id || "",
      tokens: numberFromRow(row.tokens),
      estimatedCostCny: numberFromRow(row.estimated_cost_cny),
      enforcement: data.enforcement || "",
      createdAt: row.created_at || "",
    };
  }
  if (key === "tokenGrants") {
    return {
      id: row.id || "",
      accountId: row.account_id || "",
      tokens: numberFromRow(row.tokens),
      reason: row.reason || "",
      createdAt: row.created_at || "",
    };
  }
  if (key === "auditEvents") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    return {
      id: row.id || "",
      accountId: row.account_id || "",
      actor: row.actor || "",
      action: row.action || "",
      detail: data.detail || data.details || {},
      createdAt: row.created_at || "",
    };
  }
  if (key === "costControl") {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    return {
      id: row.id || "",
      accountId: row.account_id || "",
      missionId: row.mission_id || "",
      skillId: row.skill_id || "",
      taskType: row.task_type || "",
      label: row.label || "",
      provider: row.provider || "",
      modelTokens: numberFromRow(row.model_tokens),
      estimatedCostCny: numberFromRow(row.estimated_cost_cny),
      actualCostCny: numberFromRow(row.actual_cost_cny),
      modelCostCny: numberFromRow(row.model_cost_cny),
      taskCostCny: numberFromRow(row.task_cost_cny),
      units: data.units || {},
      highCost: {
        ...(data.highCost || {}),
        required: Boolean(row.high_cost_required),
        confirmed: Boolean(row.high_cost_confirmed),
      },
      status: row.status || "",
      createdAt: row.created_at || "",
    };
  }
  if (key === "errorLogs") {
    return {
      source: row.source || "",
      id: row.id || "",
      accountId: row.account_id || "",
      missionId: row.mission_id || "",
      status: row.status || "",
      message: row.message || "",
      createdAt: row.created_at || "",
    };
  }
  return row;
}

function buildRelationalAdminDashboardFromRows(input = {}) {
  const userStats = input.userStats || {};
  const orderStats = input.orderStats || {};
  const modelStats = input.modelStats || {};
  const deviceStats = input.deviceStats || {};
  const users = (input.users || []).map((row) => formatRelationalAdminRow("users", row));
  const orders = (input.orders || []).map((row) => formatRelationalAdminRow("orders", row));
  const modelCalls = (input.modelCalls || []).map((row) => formatRelationalAdminRow("modelCalls", row));
  const devices = (input.devices || []).map((row) => formatRelationalAdminRow("devices", row));
  const tokenGrants = (input.tokenGrants || []).map((row) => formatRelationalAdminRow("tokenGrants", row));
  const auditEvents = (input.auditEvents || []).map((row) => formatRelationalAdminRow("auditEvents", row));
  const plans = (input.plans || []).map((row) => formatRelationalAdminRow("plans", row));
  const costRecords = (input.costRecords || []).map((row) => formatRelationalAdminRow("costControl", row));
  const errorLogs = (input.errorLogs || []).map((row) => formatRelationalAdminRow("errorLogs", row));
  const planDistribution = {};
  for (const row of input.planRows || []) {
    if (!row.plan) continue;
    planDistribution[row.plan] = numberFromRow(row.count);
  }
  const paidAmountCny = numberFromRow(orderStats.paid_amount_cny);
  const estimatedModelCostCny = Number(numberFromRow(modelStats.estimated_model_cost_cny).toFixed(4));
  const taskCostCny = Number(numberFromRow(input.costStats?.task_cost_cny).toFixed(4));
  const totalCostCny = Number((estimatedModelCostCny + taskCostCny).toFixed(4));
  const grossProfitCny = Number((paidAmountCny - totalCostCny).toFixed(2));
  const grossMarginPercent = paidAmountCny > 0 ? Math.round((grossProfitCny / paidAmountCny) * 100) : 0;

  return {
    generatedAt: new Date().toISOString(),
    source: "postgres_relational",
    overview: {
      userCount: numberFromRow(userStats.user_count),
      activeUsers: numberFromRow(userStats.active_users),
      bannedUsers: numberFromRow(userStats.banned_users),
      paidAmountCny,
      paidOrderCount: numberFromRow(orderStats.paid_order_count),
      pendingOrderCount: numberFromRow(orderStats.pending_order_count),
      totalTokens: numberFromRow(modelStats.model_tokens),
      estimatedModelCostCny,
      taskCostCny,
      totalCostCny,
      grossProfitCny,
      grossMarginPercent,
      highCostTaskCount: numberFromRow(input.costStats?.high_cost_task_count),
      highCostConfirmationCount: numberFromRow(input.costStats?.high_cost_confirmation_count),
      deviceCount: numberFromRow(deviceStats.device_count),
      failedLogCount: errorLogs.length,
      planDistribution,
    },
    users,
    plans,
    orders,
    tokenUsage: {
      totalTokens: numberFromRow(modelStats.model_tokens),
      modelTokens: numberFromRow(modelStats.model_tokens),
      estimatedModelCostCny,
      events: tokenGrants,
    },
    modelCalls,
    devices,
    errorLogs,
    costControl: {
      generatedAt: new Date().toISOString(),
      revenueCny: paidAmountCny,
      modelCostCny: estimatedModelCostCny,
      taskCostCny,
      totalCostCny,
      grossProfitCny,
      grossMarginPercent,
      highCostTaskCount: numberFromRow(input.costStats?.high_cost_task_count),
      confirmationCount: numberFromRow(input.costStats?.high_cost_confirmation_count),
      records: costRecords,
    },
    tokenGrants,
    auditEvents,
  };
}

function buildRelationalAdminSectionFromRows(section = "", rows = [], total = 0, query = {}, env = process.env) {
  const built = buildRelationalAdminSectionQuery(section, query, env);
  if (!built) return null;
  const pageCount = Math.max(1, Math.ceil(Number(total || 0) / built.pageSize));
  return {
    section: built.key,
    generatedAt: new Date().toISOString(),
    source: "postgres_relational",
    summary: {},
    page: Math.min(built.page, pageCount),
    pageSize: built.pageSize,
    total: Number(total || 0),
    totalPages: pageCount,
    items: rows.map((row) => formatRelationalAdminRow(built.key, row)),
  };
}

function createPostgresStorage(env = process.env) {
  const { Pool } = requirePg();
  const connectionString = postgresConnectionString(env);
  if (!connectionString) {
    const error = new Error("DATABASE_URL or CLOUD_DATABASE_URL is required for Postgres control plane storage");
    error.code = "POSTGRES_DATABASE_URL_MISSING";
    throw error;
  }
  const tables = cloudControlPlaneTableNames(env);
  const pool = new Pool({
    connectionString,
    ssl: env.CLOUD_DATABASE_SSL === "1" || env.CLOUD_DATABASE_SSL === "true"
      ? { rejectUnauthorized: env.CLOUD_DATABASE_SSL_REJECT_UNAUTHORIZED !== "0" }
      : undefined,
  });
  let ready = false;

  async function ensureTable() {
    if (ready) return;
    for (const statement of cloudSchemaStatements(tables)) {
      await pool.query(statement);
    }
    ready = true;
  }

  async function replaceTable(client, tableName, insertSql, rows, mapRow) {
    await client.query(`DELETE FROM ${tableName}`);
    for (const row of rows) {
      await client.query(insertSql, mapRow(row));
    }
  }

  async function syncRelationalSnapshot(client, data) {
    const snapshot = buildRelationalSnapshot(data, env);
    await replaceTable(
      client,
      tables.plans,
      `INSERT INTO ${tables.plans}
       (id, label, monthly_tokens, seats, amount_cny, currency, features, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
      snapshot.plans,
      (row) => [row.id, row.label, row.monthlyTokens, row.seats, row.amountCny, row.currency, JSON.stringify(row.features), JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.users,
      `INSERT INTO ${tables.users}
       (account_id, email_hash, email_masked, display_name, workspace_name, status, plan, subscription_status, monthly_tokens, used_tokens, remaining_tokens, device_count, created_at, updated_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb)`,
      snapshot.users,
      (row) => [row.accountId, row.emailHash, row.emailMasked, row.displayName, row.workspaceName, row.status, row.plan, row.subscriptionStatus, row.monthlyTokens, row.usedTokens, row.remainingTokens, row.deviceCount, row.createdAt, row.updatedAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.orders,
      `INSERT INTO ${tables.orders}
       (id, account_id, provider, plan, amount_cny, status, created_at, updated_at, paid_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      snapshot.orders.filter((row) => row.id),
      (row) => [row.id, row.accountId, row.provider, row.plan, row.amountCny, row.status, row.createdAt, row.updatedAt, row.paidAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.devices,
      `INSERT INTO ${tables.devices}
       (account_id, id, name, platform, status, bound_at, last_seen_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      snapshot.devices.filter((row) => row.accountId && row.id),
      (row) => [row.accountId, row.id, row.name, row.platform, row.status, row.boundAt, row.lastSeenAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.modelCalls,
      `INSERT INTO ${tables.modelCalls}
       (id, account_id, provider, model, mission_id, label, tokens, estimated_cost_cny, created_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      snapshot.modelCalls.filter((row) => row.id),
      (row) => [row.id, row.accountId, row.provider, row.model, row.missionId, row.label, row.tokens, row.estimatedCostCny, row.createdAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.tokenGrants,
      `INSERT INTO ${tables.tokenGrants}
       (id, account_id, tokens, reason, created_at, data)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      snapshot.tokenGrants.filter((row) => row.id),
      (row) => [row.id, row.accountId, row.tokens, row.reason, row.createdAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.auditEvents,
      `INSERT INTO ${tables.auditEvents}
       (id, account_id, actor, action, created_at, data)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      snapshot.auditEvents.filter((row) => row.id),
      (row) => [row.id, row.accountId, row.actor, row.action, row.createdAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.costRecords,
      `INSERT INTO ${tables.costRecords}
       (id, account_id, mission_id, skill_id, task_type, label, provider, model_tokens, estimated_cost_cny, actual_cost_cny, model_cost_cny, task_cost_cny, status, high_cost_required, high_cost_confirmed, created_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)`,
      snapshot.costRecords.filter((row) => row.id),
      (row) => [row.id, row.accountId, row.missionId, row.skillId, row.taskType, row.label, row.provider, row.modelTokens, row.estimatedCostCny, row.actualCostCny, row.modelCostCny, row.taskCostCny, row.status, row.highCostRequired, row.highCostConfirmed, row.createdAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.costConfirmations,
      `INSERT INTO ${tables.costConfirmations}
       (id, record_id, account_id, mission_id, estimated_cost_cny, created_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      snapshot.costConfirmations.filter((row) => row.id),
      (row) => [row.id, row.recordId, row.accountId, row.missionId, row.estimatedCostCny, row.createdAt, JSON.stringify(row.data)],
    );
    await replaceTable(
      client,
      tables.errorLogs,
      `INSERT INTO ${tables.errorLogs}
       (id, source, account_id, mission_id, status, message, created_at, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      snapshot.errorLogs.filter((row) => row.id),
      (row) => [row.id, row.source, row.accountId, row.missionId, row.status, row.message, row.createdAt, JSON.stringify(row.data)],
    );
    return snapshot;
  }

  return {
    mode: "postgres",
    async load() {
      await ensureTable();
      const result = await pool.query(`SELECT data FROM ${tables.state} WHERE key = $1`, [STATE_KEY]);
      const row = result.rows[0];
      return row?.data && typeof row.data === "object" ? row.data : defaultCloudData();
    },
    async save(data) {
      await ensureTable();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `INSERT INTO ${tables.state} (key, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (key)
           DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          [STATE_KEY, JSON.stringify(data || defaultCloudData())],
        );
        await syncRelationalSnapshot(client, data || defaultCloudData());
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async queryAdminSection(section, query = {}) {
      await ensureTable();
      const built = buildRelationalAdminSectionQuery(section, query, env);
      if (!built) return null;
      const countResult = await pool.query(built.countSql, built.countValues);
      const total = Number(countResult.rows[0]?.total || 0);
      const result = await pool.query(built.selectSql, built.selectValues);
      return buildRelationalAdminSectionFromRows(built.key, result.rows, total, query, env);
    },
    async queryAdminDashboard() {
      await ensureTable();
      const [
        userStats,
        orderStats,
        modelStats,
        deviceStats,
        planRows,
        plans,
        users,
        orders,
        modelCalls,
        devices,
        tokenGrants,
        auditEvents,
        costStats,
        costRecords,
        errorLogs,
      ] = await Promise.all([
        pool.query(`
          SELECT
            COUNT(*)::int AS user_count,
            COUNT(*) FILTER (WHERE status NOT IN ('banned', 'revoked'))::int AS active_users,
            COUNT(*) FILTER (WHERE status IN ('banned', 'revoked'))::int AS banned_users
          FROM ${tables.users}
        `),
        pool.query(`
          SELECT
            COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cny ELSE 0 END), 0) AS paid_amount_cny,
            COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_order_count,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_order_count
          FROM ${tables.orders}
        `),
        pool.query(`
          SELECT
            COALESCE(SUM(tokens), 0) AS model_tokens,
            COALESCE(SUM(estimated_cost_cny), 0) AS estimated_model_cost_cny
          FROM ${tables.modelCalls}
        `),
        pool.query(`
          SELECT COUNT(*) FILTER (WHERE status <> 'revoked')::int AS device_count
          FROM ${tables.devices}
        `),
        pool.query(`
          SELECT plan, COUNT(*)::int AS count
          FROM ${tables.users}
          GROUP BY plan
          ORDER BY count DESC, plan ASC
        `),
        pool.query(`SELECT * FROM ${tables.plans} ORDER BY monthly_tokens ASC, id ASC`),
        pool.query(`
          SELECT
            u.*,
            COALESCE(o.order_count, 0) AS order_count,
            COALESCE(o.paid_amount_cny, 0) AS paid_amount_cny,
            COALESCE(m.model_call_count, 0) AS model_call_count,
            COALESCE(m.estimated_model_cost_cny, 0) AS estimated_model_cost_cny
          FROM ${tables.users} u
          LEFT JOIN (
            SELECT
              account_id,
              COUNT(*)::int AS order_count,
              COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cny ELSE 0 END), 0) AS paid_amount_cny
            FROM ${tables.orders}
            GROUP BY account_id
          ) o ON o.account_id = u.account_id
          LEFT JOIN (
            SELECT
              account_id,
              COUNT(*)::int AS model_call_count,
              COALESCE(SUM(estimated_cost_cny), 0) AS estimated_model_cost_cny
            FROM ${tables.modelCalls}
            GROUP BY account_id
          ) m ON m.account_id = u.account_id
          ORDER BY u.updated_at DESC NULLS LAST, u.created_at DESC NULLS LAST, u.account_id ASC
          LIMIT 100
        `),
        pool.query(`SELECT * FROM ${tables.orders} ORDER BY created_at DESC NULLS LAST, id ASC LIMIT 100`),
        pool.query(`SELECT * FROM ${tables.modelCalls} ORDER BY created_at DESC NULLS LAST, id ASC LIMIT 200`),
        pool.query(`SELECT * FROM ${tables.devices} ORDER BY last_seen_at DESC NULLS LAST, bound_at DESC NULLS LAST, id ASC LIMIT 200`),
        pool.query(`SELECT * FROM ${tables.tokenGrants} ORDER BY created_at DESC NULLS LAST, id ASC LIMIT 100`),
        pool.query(`SELECT * FROM ${tables.auditEvents} ORDER BY created_at DESC NULLS LAST, id ASC LIMIT 100`),
        pool.query(`
          SELECT
            COALESCE(SUM(actual_cost_cny), 0) AS task_cost_cny,
            COUNT(*) FILTER (WHERE high_cost_required)::int AS high_cost_task_count,
            (SELECT COUNT(*)::int FROM ${tables.costConfirmations}) AS high_cost_confirmation_count
          FROM ${tables.costRecords}
        `),
        pool.query(`SELECT * FROM ${tables.costRecords} ORDER BY created_at DESC NULLS LAST, id ASC LIMIT 200`),
        pool.query(`SELECT * FROM ${tables.errorLogs} ORDER BY created_at DESC NULLS LAST, id ASC LIMIT 100`),
      ]);
      return buildRelationalAdminDashboardFromRows({
        userStats: userStats.rows[0] || {},
        orderStats: orderStats.rows[0] || {},
        modelStats: modelStats.rows[0] || {},
        deviceStats: deviceStats.rows[0] || {},
        planRows: planRows.rows,
        plans: plans.rows,
        users: users.rows,
        orders: orders.rows,
        modelCalls: modelCalls.rows,
        devices: devices.rows,
        tokenGrants: tokenGrants.rows,
        auditEvents: auditEvents.rows,
        costStats: costStats.rows[0] || {},
        costRecords: costRecords.rows,
        errorLogs: errorLogs.rows,
      });
    },
    async health() {
      await ensureTable();
      await pool.query("SELECT 1");
      return { mode: "postgres", ready: true, table: tables.state, relationalTables: tables };
    },
    async close() {
      await pool.end();
    },
  };
}

function createFileStorage(env = process.env) {
  return {
    mode: "file",
    async load() {
      return loadFileCloudData(env);
    },
    async save(data) {
      saveFileCloudData(data, env);
    },
    async health() {
      return { mode: "file", ready: true, path: cloudDataPath(env) };
    },
    async close() {},
  };
}

function createCloudStorage(env = process.env) {
  const mode = cloudStorageMode(env);
  if (mode === "postgres") return createPostgresStorage(env);
  if (mode === "file") return createFileStorage(env);
  const error = new Error(`Unsupported cloud control plane storage mode: ${mode}`);
  error.code = "UNSUPPORTED_CONTROL_PLANE_STORAGE";
  throw error;
}

function isProductionControlPlane(env = process.env) {
  return env.NODE_ENV === "production" || env.CLOUD_CONTROL_PLANE_REQUIRE_PRODUCTION_READY === "1";
}

function missingValue(env = process.env, key = "") {
  return !String(env[key] || "").trim();
}

function assertProductionCloudConfig(env = process.env) {
  if (!isProductionControlPlane(env)) return { ready: false, mode: "development", missing: [] };

  const missing = [];
  const weak = [];
  const mode = cloudStorageMode(env);
  if (mode !== "postgres") missing.push("CLOUD_CONTROL_PLANE_STORAGE=postgres");
  if (!postgresConnectionString(env)) missing.push("DATABASE_URL or CLOUD_DATABASE_URL");
  if (missingValue(env, "ADMIN_TOKEN") && missingValue(env, "CLOUD_ADMIN_TOKEN")) missing.push("ADMIN_TOKEN or CLOUD_ADMIN_TOKEN");
  if (missingValue(env, "APP_AUTH_SECRET") && missingValue(env, "CLOUD_CONTROL_PLANE_SECRET")) missing.push("APP_AUTH_SECRET or CLOUD_CONTROL_PLANE_SECRET");
  const authSecret = String(env.APP_AUTH_SECRET || env.CLOUD_CONTROL_PLANE_SECRET || "");
  if (authSecret && authSecret.length < 32) weak.push("APP_AUTH_SECRET/CLOUD_CONTROL_PLANE_SECRET should be at least 32 characters");

  if (env.CLOUD_AUTH_RETURN_CODE !== "0") {
    missing.push("CLOUD_AUTH_RETURN_CODE=0");
  }
  for (const key of ["CLOUD_SMTP_HOST", "CLOUD_SMTP_USERNAME", "CLOUD_SMTP_PASSWORD", "CLOUD_AUTH_EMAIL_FROM"]) {
    if (missingValue(env, key)) missing.push(key);
  }

  const billingProvider = String(env.BILLING_PROVIDER || "alipay").toLowerCase();
  if (!["alipay", "wechat_pay", "wechat"].includes(billingProvider)) {
    missing.push("BILLING_PROVIDER=alipay or wechat_pay");
  }
  if (billingProvider === "alipay") {
    for (const key of ["ALIPAY_APP_ID", "ALIPAY_PRIVATE_KEY", "ALIPAY_PUBLIC_KEY", "ALIPAY_NOTIFY_URL"]) {
      if (missingValue(env, key)) missing.push(key);
    }
    if (String(env.ALIPAY_NOTIFY_URL || "").startsWith("http://")) weak.push("ALIPAY_NOTIFY_URL should use https");
  }
  if (billingProvider === "wechat_pay" || billingProvider === "wechat") {
    for (const key of ["WECHAT_PAY_MCH_ID", "WECHAT_PAY_APP_ID", "WECHAT_PAY_API_V3_KEY", "WECHAT_PAY_MERCHANT_PRIVATE_KEY", "WECHAT_PAY_MERCHANT_CERT_SERIAL_NO", "WECHAT_PAY_NOTIFY_URL"]) {
      if (missingValue(env, key)) missing.push(key);
    }
    if (String(env.WECHAT_PAY_NOTIFY_URL || "").startsWith("http://")) weak.push("WECHAT_PAY_NOTIFY_URL should use https");
  }

  if (missingValue(env, "DEEPSEEK_API_KEY") && missingValue(env, "OPENAI_API_KEY") && missingValue(env, "GEMINI_API_KEY")) {
    missing.push("at least one model provider API key");
  }
  const modelProvider = String(env.MODEL_GATEWAY_PROVIDER || "deepseek").toLowerCase();
  if (["mock", "fake", "test"].includes(modelProvider)) missing.push("MODEL_GATEWAY_PROVIDER must be real");
  if (String(env.MODEL_GATEWAY_ADAPTER || "").toLowerCase() !== "real") missing.push("MODEL_GATEWAY_ADAPTER=real");
  if (String(env.MODEL_GATEWAY_ENFORCEMENT || "").toLowerCase() !== "strict") missing.push("MODEL_GATEWAY_ENFORCEMENT=strict");
  const corsOrigin = String(env.CLOUD_CONTROL_PLANE_CORS_ORIGIN || "").trim();
  if (!corsOrigin) missing.push("CLOUD_CONTROL_PLANE_CORS_ORIGIN");
  else if (!corsOrigin.startsWith("https://")) weak.push("CLOUD_CONTROL_PLANE_CORS_ORIGIN should use https");

  if (missing.length || weak.length) {
    const error = new Error("Cloud control plane production configuration is incomplete");
    error.code = "CLOUD_CONTROL_PLANE_PRODUCTION_CONFIG_INCOMPLETE";
    error.details = { missing, weak };
    throw error;
  }

  return { ready: true, mode: "production", missing, weak };
}

module.exports = {
  assertProductionCloudConfig,
  buildRelationalAdminDashboardFromRows,
  buildRelationalAdminSectionFromRows,
  buildRelationalAdminSectionQuery,
  buildRelationalSnapshot,
  cloudDataPath,
  cloudControlPlaneTableNames,
  cloudSchemaStatements,
  cloudStorageMode,
  createCloudStorage,
  createFileStorage,
  isProductionControlPlane,
  loadFileCloudData,
  saveFileCloudData,
};
