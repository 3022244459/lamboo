const crypto = require("crypto");

const DEFAULT_TABLE_PREFIX = "lamboo_workflow";

const ENTITY_TABLE_KEYS = {
  users: "users",
  subscriptions: "subscriptions",
  billingOrders: "billing_orders",
  adminAuditLogs: "admin_audit_logs",
  channelConfigs: "channel_configs",
  customerServiceConversations: "customer_service_conversations",
  messages: "messages",
  knowledgeBase: "knowledge_base",
};

const SECRET_FIELD_PATTERN = /(api.?key|access.?token|refresh.?token|secret|password|private.?key|client.?secret|authorization|encodingaeskey|aes.?key|token|smtp.?password|signing.?key)/i;

function requirePg() {
  try {
    return require("pg");
  } catch (error) {
    const missing = new Error("Workflow Postgres mirror requires the pg package.");
    missing.code = "WORKFLOW_POSTGRES_DRIVER_MISSING";
    missing.cause = error;
    throw missing;
  }
}

function text(value = "", fallback = "") {
  const raw = value === undefined || value === null ? "" : String(value);
  return raw.trim() || fallback;
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function sanitizeSqlIdentifier(value = "", fallback = DEFAULT_TABLE_PREFIX) {
  const cleaned = text(value, fallback)
    .replace(/[^\w]/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

function workflowPostgresDatabaseUrl(env = process.env) {
  return text(
    env.WORKFLOW_DATABASE_URL
      || env.WORKFLOW_POSTGRES_URL
      || env.CUSTOMER_SERVICE_DATABASE_URL
      || env.DATABASE_URL,
  );
}

function workflowPostgresMode(env = process.env) {
  const explicit = text(env.WORKFLOW_POSTGRES_SYNC || env.WORKFLOW_POSTGRES_STORAGE).toLowerCase();
  if (["0", "false", "off", "file", "disabled"].includes(explicit)) return "off";
  if (["1", "true", "postgres", "on", "mirror"].includes(explicit)) return "postgres";
  return workflowPostgresDatabaseUrl(env) ? "postgres" : "off";
}

function workflowPostgresTableNames(env = process.env) {
  const prefix = sanitizeSqlIdentifier(env.WORKFLOW_POSTGRES_TABLE_PREFIX || DEFAULT_TABLE_PREFIX);
  return Object.fromEntries(Object.entries(ENTITY_TABLE_KEYS).map(([key, suffix]) => [key, `${prefix}_${suffix}`]));
}

function workflowPostgresSchemaStatements(tables = workflowPostgresTableNames()) {
  return [
    `CREATE TABLE IF NOT EXISTS ${tables.users} (
      account_id TEXT PRIMARY KEY,
      email_hash TEXT NOT NULL DEFAULT '',
      email_masked TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      workspace_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.subscriptions} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      monthly_tokens BIGINT NOT NULL DEFAULT 0,
      seats INTEGER NOT NULL DEFAULT 1,
      cycle_start TIMESTAMPTZ,
      cycle_end TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.billingOrders} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      amount_cny NUMERIC(12, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'cny',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      source TEXT NOT NULL DEFAULT '',
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.adminAuditLogs} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.channelConfigs} (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL DEFAULT '',
      store_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.customerServiceConversations} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      customer_id TEXT NOT NULL DEFAULT '',
      external_conversation_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      ai_mode TEXT NOT NULL DEFAULT '',
      assignee_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.messages} (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL DEFAULT '',
      store_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      sender_type TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.knowledgeBase} (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT '',
      category_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS ${tables.users}_status_idx ON ${tables.users} (status)`,
    `CREATE INDEX IF NOT EXISTS ${tables.subscriptions}_account_idx ON ${tables.subscriptions} (account_id, plan)`,
    `CREATE INDEX IF NOT EXISTS ${tables.billingOrders}_account_idx ON ${tables.billingOrders} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.adminAuditLogs}_account_idx ON ${tables.adminAuditLogs} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.channelConfigs}_platform_idx ON ${tables.channelConfigs} (platform, store_id)`,
    `CREATE INDEX IF NOT EXISTS ${tables.customerServiceConversations}_store_idx ON ${tables.customerServiceConversations} (store_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.messages}_conversation_idx ON ${tables.messages} (conversation_id, created_at ASC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.knowledgeBase}_source_idx ON ${tables.knowledgeBase} (source, kind, updated_at DESC)`,
  ];
}

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function stableId(prefix, parts = []) {
  const material = parts.map((part) => text(part)).filter(Boolean).join("|");
  return `${prefix}_${stableHash(material || prefix).slice(0, 20)}`;
}

function isoOrNull(value = "") {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function maskEmail(email = "") {
  const raw = text(email).toLowerCase();
  if (!raw.includes("@")) return "";
  const [name, domain] = raw.split("@");
  const visible = name.length <= 2 ? `${name[0] || ""}*` : `${name.slice(0, 2)}***${name.slice(-1)}`;
  return `${visible}@${domain}`;
}

function cloneJson(value) {
  if (value === undefined) return {};
  return JSON.parse(JSON.stringify(value));
}

function redactSecretsDeep(value) {
  if (Array.isArray(value)) return value.map((item) => redactSecretsDeep(item));
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_FIELD_PATTERN.test(key)) {
      result[key] = child ? "[secret-ref]" : child;
    } else {
      result[key] = redactSecretsDeep(child);
    }
  }
  return result;
}

function safeData(value) {
  return redactSecretsDeep(cloneJson(value || {}));
}

function pushUnique(map, row) {
  if (!row?.id && !row?.accountId) return;
  const key = row.id || row.accountId;
  map.set(key, row);
}

function extractWorkflowPostgresSnapshot(data = {}) {
  const rows = {
    users: [],
    subscriptions: [],
    billingOrders: [],
    adminAuditLogs: [],
    channelConfigs: [],
    customerServiceConversations: [],
    messages: [],
    knowledgeBase: [],
  };
  const userRows = new Map();
  const subscriptionRows = new Map();
  const orderRows = new Map();
  const messageRows = new Map();
  const knowledgeRows = new Map();

  const currentAccount = data.accountControl?.account || {};
  const currentAccountId = text(currentAccount.accountId || data.accountControl?.accountId);
  if (currentAccountId) {
    const email = text(currentAccount.email);
    pushUnique(userRows, {
      accountId: currentAccountId,
      emailHash: email ? stableHash(email.toLowerCase()) : "",
      emailMasked: maskEmail(email),
      displayName: text(currentAccount.displayName || data.profile?.ownerName || data.tenant?.name),
      workspaceName: text(currentAccount.workspaceName || data.tenant?.name),
      status: text(currentAccount.status || "active"),
      source: "accountControl",
      createdAt: isoOrNull(currentAccount.createdAt || data.accountControl?.createdAt),
      updatedAt: isoOrNull(currentAccount.updatedAt || data.accountControl?.updatedAt),
      data: safeData({ account: currentAccount, accountControl: data.accountControl || {} }),
    });
  }

  for (const user of Array.isArray(data.adminControl?.users) ? data.adminControl.users : []) {
    const accountId = text(user.accountId || user.data?.accountControl?.account?.accountId);
    if (!accountId) continue;
    const email = text(user.email || user.data?.accountControl?.account?.email);
    pushUnique(userRows, {
      accountId,
      emailHash: email ? stableHash(email.toLowerCase()) : "",
      emailMasked: maskEmail(email),
      displayName: text(user.displayName || user.data?.accountControl?.account?.displayName),
      workspaceName: text(user.workspaceName || user.data?.accountControl?.account?.workspaceName),
      status: text(user.status || user.data?.accountControl?.account?.status || "active"),
      source: "adminControl",
      createdAt: isoOrNull(user.createdAt),
      updatedAt: isoOrNull(user.updatedAt || user.data?.accountControl?.updatedAt),
      data: safeData(user),
    });
  }

  function addSubscription(accountId, source, subscription = {}) {
    const id = accountId ? `sub_${accountId}` : stableId("sub", [source, JSON.stringify(subscription || {})]);
    if (!subscription || typeof subscription !== "object") return;
    pushUnique(subscriptionRows, {
      id,
      accountId: text(accountId),
      plan: text(subscription.plan || data.hybrid?.subscription?.plan),
      status: text(subscription.status || "active"),
      monthlyTokens: number(subscription.monthlyTokens),
      seats: Math.max(1, number(subscription.seats, 1)),
      cycleStart: isoOrNull(subscription.cycleStart),
      cycleEnd: isoOrNull(subscription.cycleEnd),
      updatedAt: isoOrNull(subscription.updatedAt || subscription.activatedAt),
      data: safeData({ source, subscription }),
    });
  }

  addSubscription(currentAccountId || "local_account", "accountControl", data.accountControl?.subscription || data.hybrid?.subscription || {});
  for (const subscription of Array.isArray(data.adminControl?.subscriptions) ? data.adminControl.subscriptions : []) {
    addSubscription(subscription.accountId, "adminControl.subscriptions", subscription);
  }
  for (const user of Array.isArray(data.adminControl?.users) ? data.adminControl.users : []) {
    addSubscription(user.accountId || user.data?.accountControl?.account?.accountId, "adminControl", user.data?.accountControl?.subscription || {
      plan: user.plan,
      status: user.subscriptionStatus,
      monthlyTokens: user.monthlyTokens,
      seats: user.seats,
    });
  }

  function addOrder(order, source, fallbackAccountId = "") {
    if (!order || typeof order !== "object") return;
    const id = text(order.id || order.orderId || order.providerOrderId || stableId("order", [source, fallbackAccountId, JSON.stringify(order)]));
    pushUnique(orderRows, {
      id,
      accountId: text(order.accountId || fallbackAccountId),
      provider: text(order.provider || order.paymentProvider),
      plan: text(order.plan || order.planId),
      status: text(order.status),
      amountCny: number(order.amountCny || order.totalAmount || order.amount),
      currency: text(order.currency || "cny"),
      createdAt: isoOrNull(order.createdAt),
      updatedAt: isoOrNull(order.updatedAt),
      paidAt: isoOrNull(order.paidAt || order.subscriptionAppliedAt),
      source,
      data: safeData(order),
    });
  }

  for (const order of Array.isArray(data.billing?.orders) ? data.billing.orders : []) addOrder(order, "billing", currentAccountId);
  for (const user of Array.isArray(data.adminControl?.users) ? data.adminControl.users : []) {
    for (const order of Array.isArray(user.data?.billing?.orders) ? user.data.billing.orders : []) addOrder(order, "adminControl", user.accountId);
  }

  for (const event of Array.isArray(data.adminControl?.auditEvents) ? data.adminControl.auditEvents : []) {
    const id = text(event.id || stableId("audit", [event.accountId, event.action, event.createdAt, JSON.stringify(event)]));
    rows.adminAuditLogs.push({
      id,
      accountId: text(event.accountId),
      actor: text(event.actor),
      action: text(event.action),
      createdAt: isoOrNull(event.createdAt),
      data: safeData(event),
    });
  }

  const customerService = data.customerService || {};
  for (const channel of Array.isArray(customerService.channels) ? customerService.channels : []) {
    rows.channelConfigs.push({
      id: text(channel.id || channel.platform || stableId("channel", [channel.platform, channel.name])),
      platform: text(channel.platform || channel.id),
      storeId: text(channel.storeId || channel.config?.storeId || channel.config?.openKfid),
      name: text(channel.name || channel.label || channel.config?.remark),
      status: text(channel.status || channel.connectionStatus),
      enabled: Boolean(channel.enabled ?? channel.config?.enabled),
      updatedAt: isoOrNull(channel.updatedAt),
      data: safeData(channel),
    });
  }
  for (const credential of Array.isArray(customerService.storeCredentials) ? customerService.storeCredentials : []) {
    rows.channelConfigs.push({
      id: text(credential.id || stableId("credential", [credential.storeId, credential.platform])),
      platform: text(credential.platform),
      storeId: text(credential.storeId),
      name: text(credential.name || credential.accountName),
      status: text(credential.status),
      enabled: credential.status !== "disabled",
      updatedAt: isoOrNull(credential.updatedAt),
      data: safeData({ source: "storeCredentials", ...credential }),
    });
  }

  for (const conversation of Array.isArray(customerService.conversations) ? customerService.conversations : []) {
    rows.customerServiceConversations.push({
      id: text(conversation.id || stableId("cs_conv", [conversation.storeId, conversation.externalConversationId, conversation.customerId])),
      storeId: text(conversation.storeId),
      platform: text(conversation.platform),
      customerId: text(conversation.customerId),
      externalConversationId: text(conversation.externalConversationId || conversation.externalId),
      status: text(conversation.status),
      aiMode: text(conversation.aiMode || conversation.ai_mode),
      assigneeId: text(conversation.assigneeId),
      createdAt: isoOrNull(conversation.createdAt),
      updatedAt: isoOrNull(conversation.updatedAt || conversation.lastMessageAt),
      data: safeData(conversation),
    });
  }

  for (const message of Array.isArray(customerService.messages) ? customerService.messages : []) {
    const id = text(message.id || stableId("cs_msg", [message.conversationId, message.externalMessageId, message.createdAt, message.text]));
    pushUnique(messageRows, {
      id,
      conversationId: text(message.conversationId),
      storeId: text(message.storeId),
      platform: text(message.platform),
      source: "customerService",
      senderType: text(message.senderType),
      direction: text(message.direction),
      role: text(message.role),
      text: text(message.text || message.content),
      createdAt: isoOrNull(message.createdAt),
      data: safeData(message),
    });
  }
  for (const message of Array.isArray(data.messages) ? data.messages : []) {
    const id = text(message.id || stableId("msg", [message.conversationId, message.createdAt, message.content || message.text]));
    pushUnique(messageRows, {
      id,
      conversationId: text(message.conversationId),
      storeId: "",
      platform: text(message.channel || "workspace"),
      source: "workspace",
      senderType: text(message.senderType),
      direction: text(message.direction),
      role: text(message.role),
      text: text(message.text || message.content),
      createdAt: isoOrNull(message.createdAt),
      data: safeData(message),
    });
  }

  function addKnowledge(item, source, kind) {
    if (!item || typeof item !== "object") return;
    const id = text(item.id || stableId("kb", [source, kind, item.title, item.question, item.answer, item.updatedAt]));
    pushUnique(knowledgeRows, {
      id,
      source,
      kind,
      categoryId: text(item.categoryId || item.category_id),
      status: text(item.status || "active"),
      title: text(item.title || item.question || item.heading),
      updatedAt: isoOrNull(item.updatedAt || item.createdAt),
      data: safeData(item),
    });
  }
  for (const article of Array.isArray(customerService.knowledgeArticles) ? customerService.knowledgeArticles : []) addKnowledge(article, "customerService", "article");
  for (const chunk of Array.isArray(customerService.knowledgeChunks) ? customerService.knowledgeChunks : []) addKnowledge(chunk, "customerService", "chunk");
  for (const category of Array.isArray(customerService.knowledgeCategories) ? customerService.knowledgeCategories : []) addKnowledge(category, "customerService", "category");
  for (const doc of Array.isArray(data.knowledgeDocuments) ? data.knowledgeDocuments : []) addKnowledge(doc, "workspace", "document");

  rows.users = [...userRows.values()];
  rows.subscriptions = [...subscriptionRows.values()];
  rows.billingOrders = [...orderRows.values()];
  rows.messages = [...messageRows.values()];
  rows.knowledgeBase = [...knowledgeRows.values()];
  return rows;
}

function createWorkflowPostgresMirror({ env = process.env, logger = console } = {}) {
  const mode = workflowPostgresMode(env);
  const connectionString = workflowPostgresDatabaseUrl(env);
  const enabled = mode === "postgres" && Boolean(connectionString);
  const tables = workflowPostgresTableNames(env);
  let pool = null;
  let ready = false;
  let queued = null;
  let flushing = false;

  function getPool() {
    if (!pool) {
      const { Pool } = requirePg();
      pool = new Pool({
        connectionString,
        ssl: env.WORKFLOW_DATABASE_SSL === "1" || env.WORKFLOW_DATABASE_SSL === "true"
          ? { rejectUnauthorized: env.WORKFLOW_DATABASE_SSL_REJECT_UNAUTHORIZED !== "0" }
          : undefined,
      });
    }
    return pool;
  }

  async function ensureSchema() {
    if (!enabled || ready) return;
    for (const statement of workflowPostgresSchemaStatements(tables)) {
      await getPool().query(statement);
    }
    ready = true;
  }

  async function replaceTable(client, tableName, insertSql, rows, mapRow) {
    await client.query(`DELETE FROM ${tableName}`);
    for (const row of rows) {
      await client.query(insertSql, mapRow(row));
    }
  }

  async function saveSnapshot(data = {}, options = {}) {
    if (!enabled) return { ok: true, enabled: false, mode };
    await ensureSchema();
    const snapshot = extractWorkflowPostgresSnapshot(data);
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await replaceTable(
        client,
        tables.users,
        `INSERT INTO ${tables.users}
         (account_id, email_hash, email_masked, display_name, workspace_name, status, source, created_at, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        snapshot.users,
        (row) => [row.accountId, row.emailHash, row.emailMasked, row.displayName, row.workspaceName, row.status, row.source, row.createdAt, row.updatedAt, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.subscriptions,
        `INSERT INTO ${tables.subscriptions}
         (id, account_id, plan, status, monthly_tokens, seats, cycle_start, cycle_end, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        snapshot.subscriptions,
        (row) => [row.id, row.accountId, row.plan, row.status, row.monthlyTokens, row.seats, row.cycleStart, row.cycleEnd, row.updatedAt, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.billingOrders,
        `INSERT INTO ${tables.billingOrders}
         (id, account_id, provider, plan, status, amount_cny, currency, created_at, updated_at, paid_at, source, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
        snapshot.billingOrders,
        (row) => [row.id, row.accountId, row.provider, row.plan, row.status, row.amountCny, row.currency, row.createdAt, row.updatedAt, row.paidAt, row.source, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.adminAuditLogs,
        `INSERT INTO ${tables.adminAuditLogs}
         (id, account_id, actor, action, created_at, data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
        snapshot.adminAuditLogs,
        (row) => [row.id, row.accountId, row.actor, row.action, row.createdAt, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.channelConfigs,
        `INSERT INTO ${tables.channelConfigs}
         (id, platform, store_id, name, status, enabled, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        snapshot.channelConfigs,
        (row) => [row.id, row.platform, row.storeId, row.name, row.status, row.enabled, row.updatedAt, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.customerServiceConversations,
        `INSERT INTO ${tables.customerServiceConversations}
         (id, store_id, platform, customer_id, external_conversation_id, status, ai_mode, assignee_id, created_at, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
        snapshot.customerServiceConversations,
        (row) => [row.id, row.storeId, row.platform, row.customerId, row.externalConversationId, row.status, row.aiMode, row.assigneeId, row.createdAt, row.updatedAt, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.messages,
        `INSERT INTO ${tables.messages}
         (id, conversation_id, store_id, platform, source, sender_type, direction, role, text, created_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
        snapshot.messages,
        (row) => [row.id, row.conversationId, row.storeId, row.platform, row.source, row.senderType, row.direction, row.role, row.text, row.createdAt, JSON.stringify(row.data)],
      );
      await replaceTable(
        client,
        tables.knowledgeBase,
        `INSERT INTO ${tables.knowledgeBase}
         (id, source, kind, category_id, status, title, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        snapshot.knowledgeBase,
        (row) => [row.id, row.source, row.kind, row.categoryId, row.status, row.title, row.updatedAt, JSON.stringify(row.data)],
      );
      await client.query("COMMIT");
      return {
        ok: true,
        enabled: true,
        mode,
        reason: options.reason || "",
        counts: Object.fromEntries(Object.entries(snapshot).map(([key, rows]) => [key, rows.length])),
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  function schedule(data = {}, options = {}) {
    if (!enabled) return;
    queued = { data: cloneJson(data), options };
    if (flushing) return;
    flushing = true;
    setImmediate(async () => {
      try {
        while (queued) {
          const job = queued;
          queued = null;
          await saveSnapshot(job.data, job.options);
        }
      } catch (error) {
        logger.warn?.("Workflow Postgres mirror sync failed", error);
      } finally {
        flushing = false;
        if (queued) schedule(queued.data, queued.options);
      }
    });
  }

  async function health() {
    if (!enabled) return { ok: true, enabled: false, mode };
    await ensureSchema();
    const counts = {};
    for (const [key, table] of Object.entries(tables)) {
      const result = await getPool().query(`SELECT COUNT(*)::int AS count FROM ${table}`);
      counts[key] = Number(result.rows[0]?.count || 0);
    }
    return { ok: true, enabled: true, mode, counts };
  }

  async function close() {
    if (pool) await pool.end();
    pool = null;
    ready = false;
  }

  return {
    enabled,
    mode,
    tables,
    saveSnapshot,
    schedule,
    health,
    close,
  };
}

module.exports = {
  createWorkflowPostgresMirror,
  extractWorkflowPostgresSnapshot,
  workflowPostgresDatabaseUrl,
  workflowPostgresMode,
  workflowPostgresSchemaStatements,
  workflowPostgresTableNames,
};
