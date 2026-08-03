const DEFAULT_TABLE_PREFIX = "lamboo_cs";

const CUSTOMER_SERVICE_PRODUCTION_TABLES = [
  "stores",
  "storeCredentials",
  "customers",
  "conversations",
  "messages",
  "messageEvents",
  "aiReplyDrafts",
  "knowledgeArticles",
  "knowledgeChunks",
  "orders",
  "logistics",
  "tickets",
  "highRiskApprovals",
  "highRiskApprovalDecisions",
  "agentUsers",
  "conversationAssignments",
  "qualityReviews",
  "sentimentEvents",
  "automationRules",
  "webhookEvents",
  "retryQueue",
];

const TABLE_CONFIG = {
  stores: {
    columns: ["id", "platform", "name", "status", "ai_mode", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  storeCredentials: {
    columns: ["id", "store_id", "platform", "status", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  customers: {
    columns: ["id", "store_id", "platform", "external_customer_id", "name", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  conversations: {
    columns: ["id", "store_id", "platform", "customer_id", "external_conversation_id", "status", "ai_mode", "assignee_id", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  messages: {
    columns: ["id", "conversation_id", "store_id", "platform", "sender_type", "direction", "external_message_id", "text", "created_at", "data"],
    conflict: ["id"],
  },
  messageEvents: {
    columns: ["id", "type", "store_id", "conversation_id", "created_at", "data"],
    conflict: ["id"],
  },
  aiReplyDrafts: {
    columns: ["id", "conversation_id", "store_id", "status", "confidence", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  knowledgeArticles: {
    columns: ["id", "category_id", "status", "title", "updated_at", "data"],
    conflict: ["id"],
  },
  knowledgeChunks: {
    columns: ["id", "article_id", "category_id", "updated_at", "data"],
    conflict: ["id"],
  },
  orders: {
    columns: ["id", "store_id", "customer_id", "status", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  logistics: {
    columns: ["id", "store_id", "order_id", "status", "updated_at", "data"],
    conflict: ["id"],
  },
  tickets: {
    columns: ["id", "store_id", "conversation_id", "status", "priority", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  highRiskApprovals: {
    columns: ["id", "ticket_id", "conversation_id", "status", "risk_level", "requested_at", "decided_at", "data"],
    conflict: ["id"],
  },
  highRiskApprovalDecisions: {
    columns: ["id", "approval_id", "decision", "decided_by", "decided_at", "data"],
    conflict: ["id"],
  },
  agentUsers: {
    columns: ["id", "name", "role", "status", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  conversationAssignments: {
    columns: ["id", "conversation_id", "agent_user_id", "status", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  qualityReviews: {
    columns: ["id", "conversation_id", "message_id", "score", "created_at", "data"],
    conflict: ["id"],
  },
  sentimentEvents: {
    columns: ["id", "conversation_id", "message_id", "sentiment", "created_at", "data"],
    conflict: ["id"],
  },
  automationRules: {
    columns: ["id", "store_id", "status", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
  webhookEvents: {
    columns: ["id", "platform", "store_id", "event_type", "external_event_id", "created_at", "data"],
    conflict: ["id"],
  },
  retryQueue: {
    columns: ["id", "status", "attempts", "next_run_at", "created_at", "updated_at", "data"],
    conflict: ["id"],
  },
};

const SECRET_FIELD_PATTERN = /(api.?key|access.?token|refresh.?token|secret|password|private.?key|client.?secret|authorization|smtp.?password|signing.?key)/i;

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function iso(value) {
  if (!value) return new Date().toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function nullableIso(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function text(value, fallback = "") {
  return value === undefined || value === null ? fallback : String(value);
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function slug(value) {
  return text(value, "unknown")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "") || "unknown";
}

function stableId(prefix, parts) {
  return `${prefix}_${parts.map((part) => slug(part)).filter(Boolean).join("_") || "unknown"}`;
}

function sanitizeSqlIdentifier(value) {
  const cleaned = text(value || DEFAULT_TABLE_PREFIX)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || DEFAULT_TABLE_PREFIX;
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

function customerServiceStorageMode(env = process.env) {
  const explicit = text(env.CUSTOMER_SERVICE_STORAGE || "").trim().toLowerCase();
  if (["postgres", "file", "off"].includes(explicit)) return explicit;
  return "file";
}

function customerServiceDatabaseUrl(env = process.env) {
  return env.CUSTOMER_SERVICE_DATABASE_URL || env.DATABASE_URL || "";
}

function customerServiceTableNames(env = process.env) {
  const prefix = sanitizeSqlIdentifier(env.CUSTOMER_SERVICE_TABLE_PREFIX || DEFAULT_TABLE_PREFIX);
  return Object.fromEntries(
    CUSTOMER_SERVICE_PRODUCTION_TABLES.map((key) => [key, `${prefix}_${slug(key)}`]),
  );
}

function customerServiceSchemaStatements(tables = customerServiceTableNames()) {
  return [
    `CREATE TABLE IF NOT EXISTS ${tables.stores} (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      ai_mode TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.storeCredentials} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.customers} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      external_customer_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.conversations} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      external_conversation_id TEXT NOT NULL,
      status TEXT NOT NULL,
      ai_mode TEXT NOT NULL,
      assignee_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.messages} (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      store_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      sender_type TEXT NOT NULL,
      direction TEXT NOT NULL,
      external_message_id TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.messageEvents} (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      store_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.aiReplyDrafts} (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      store_id TEXT NOT NULL,
      status TEXT NOT NULL,
      confidence NUMERIC NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.knowledgeArticles} (
      id TEXT PRIMARY KEY,
      category_id TEXT NOT NULL,
      status TEXT NOT NULL,
      title TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.knowledgeChunks} (
      id TEXT PRIMARY KEY,
      article_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.orders} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.logistics} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.tickets} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.highRiskApprovals} (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      status TEXT NOT NULL,
      risk_level TEXT NOT NULL,
      requested_at TIMESTAMPTZ NOT NULL,
      decided_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.highRiskApprovalDecisions} (
      id TEXT PRIMARY KEY,
      approval_id TEXT NOT NULL,
      decision TEXT NOT NULL,
      decided_by TEXT NOT NULL,
      decided_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.agentUsers} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.conversationAssignments} (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      agent_user_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.qualityReviews} (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      score NUMERIC NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.sentimentEvents} (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      sentiment TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.automationRules} (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.webhookEvents} (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      store_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      external_event_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.retryQueue} (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      next_run_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      data JSONB NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS ${tables.conversations}_store_status_idx ON ${tables.conversations} (store_id, status)`,
    `CREATE INDEX IF NOT EXISTS ${tables.messages}_conversation_created_idx ON ${tables.messages} (conversation_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS ${tables.tickets}_store_status_idx ON ${tables.tickets} (store_id, status)`,
    `CREATE INDEX IF NOT EXISTS ${tables.highRiskApprovals}_ticket_status_idx ON ${tables.highRiskApprovals} (ticket_id, status)`,
    `CREATE INDEX IF NOT EXISTS ${tables.highRiskApprovalDecisions}_approval_idx ON ${tables.highRiskApprovalDecisions} (approval_id, decided_at)`,
    `CREATE INDEX IF NOT EXISTS ${tables.webhookEvents}_external_idx ON ${tables.webhookEvents} (platform, external_event_id)`,
  ].map((statement) => statement.replace(/\s+/g, " ").trim());
}

function mapRows(items, mapper) {
  return asArray(items).map(mapper).filter(Boolean);
}

function isCustomerServiceKnowledgeDocument(doc) {
  if (!doc || typeof doc !== "object") return false;
  const tags = asArray(doc.tags).map((tag) => String(tag).toLowerCase());
  return doc.source === "customer_service" || tags.includes("customer_service") || tags.includes("客服");
}

function buildCustomerServiceRelationalSnapshot(data) {
  const customerService = data?.customerService || {};
  const ts = new Date().toISOString();

  const stores = mapRows(customerService.stores, (store) => ({
    id: text(store.id || stableId("store", [store.platform, store.name])),
    platform: text(store.platform || "unknown"),
    name: text(store.name || store.shopName || store.platform || "未命名店铺"),
    status: text(store.status || (store.connected ? "connected" : "needs_config")),
    ai_mode: text(store.aiMode || (store.aiOn ? "auto" : "off")),
    created_at: iso(store.createdAt || ts),
    updated_at: iso(store.updatedAt || ts),
    data: redactSecretsDeep(store),
  }));

  const storeCredentials = mapRows(customerService.storeCredentials || customerService.credentials, (credential) => ({
    id: text(credential.id || stableId("credential", [credential.storeId, credential.platform])),
    store_id: text(credential.storeId || ""),
    platform: text(credential.platform || ""),
    status: text(credential.status || "needs_config"),
    created_at: iso(credential.createdAt || ts),
    updated_at: iso(credential.updatedAt || ts),
    data: redactSecretsDeep(credential),
  }));

  const customers = mapRows(customerService.customers, (customer) => ({
    id: text(customer.id || stableId("customer", [customer.storeId, customer.externalCustomerId || customer.name])),
    store_id: text(customer.storeId || ""),
    platform: text(customer.platform || ""),
    external_customer_id: text(customer.externalCustomerId || customer.openId || customer.id || ""),
    name: text(customer.name || customer.nickname || "客户"),
    created_at: iso(customer.createdAt || ts),
    updated_at: iso(customer.updatedAt || ts),
    data: redactSecretsDeep(customer),
  }));

  const conversations = mapRows(customerService.conversations, (conversation) => ({
    id: text(conversation.id),
    store_id: text(conversation.storeId || ""),
    platform: text(conversation.platform || ""),
    customer_id: text(conversation.customerId || conversation.externalCustomerId || ""),
    external_conversation_id: text(conversation.externalConversationId || conversation.threadId || conversation.id || ""),
    status: text(conversation.status || "open"),
    ai_mode: text(conversation.aiMode || (conversation.aiManaged ? "auto" : "off")),
    assignee_id: text(conversation.assigneeId || ""),
    created_at: iso(conversation.createdAt || ts),
    updated_at: iso(conversation.updatedAt || ts),
    data: redactSecretsDeep(conversation),
  }));

  const messages = mapRows(customerService.messages, (message) => ({
    id: text(message.id),
    conversation_id: text(message.conversationId || ""),
    store_id: text(message.storeId || ""),
    platform: text(message.platform || ""),
    sender_type: text(message.senderType || message.role || "unknown"),
    direction: text(message.direction || (message.senderType === "customer" ? "inbound" : "outbound")),
    external_message_id: text(message.externalMessageId || ""),
    text: text(message.text || message.content || ""),
    created_at: iso(message.createdAt || message.timestamp || ts),
    data: redactSecretsDeep(message),
  }));

  const messageEvents = mapRows(customerService.events || customerService.messageEvents, (event) => ({
    id: text(event.id || stableId("event", [event.type, event.createdAt || ts, event.conversationId])),
    type: text(event.type || event.eventType || "event"),
    store_id: text(event.storeId || event.payload?.storeId || ""),
    conversation_id: text(event.conversationId || event.payload?.conversationId || ""),
    created_at: iso(event.createdAt || ts),
    data: redactSecretsDeep(event),
  }));

  const aiReplyDrafts = mapRows(customerService.aiReplyDrafts || customerService.drafts, (draft) => ({
    id: text(draft.id || stableId("draft", [draft.conversationId, draft.createdAt || ts])),
    conversation_id: text(draft.conversationId || ""),
    store_id: text(draft.storeId || ""),
    status: text(draft.status || "draft"),
    confidence: number(draft.confidence, 0),
    created_at: iso(draft.createdAt || ts),
    updated_at: iso(draft.updatedAt || draft.createdAt || ts),
    data: redactSecretsDeep(draft),
  }));

  const explicitArticles = mapRows(customerService.knowledgeArticles, (article) => ({
    id: text(article.id || stableId("article", [article.title, article.categoryId])),
    category_id: text(article.categoryId || article.category || ""),
    status: text(article.status || (article.enabled === false ? "disabled" : "enabled")),
    title: text(article.title || article.question || "知识条目"),
    updated_at: iso(article.updatedAt || article.createdAt || ts),
    data: redactSecretsDeep(article),
  }));

  const documentArticles = mapRows(asArray(data?.knowledgeDocuments).filter(isCustomerServiceKnowledgeDocument), (doc) => ({
    id: text(doc.id || stableId("article", [doc.title || doc.question])),
    category_id: text(doc.categoryId || doc.category || asArray(doc.tags)[0] || "customer_service"),
    status: text(doc.status || (doc.enabled === false ? "disabled" : "enabled")),
    title: text(doc.title || doc.question || "客服知识"),
    updated_at: iso(doc.updatedAt || doc.createdAt || ts),
    data: redactSecretsDeep(doc),
  }));

  const knowledgeArticles = [...explicitArticles, ...documentArticles]
    .filter((article, index, list) => list.findIndex((item) => item.id === article.id) === index);

  const knowledgeChunks = [
    ...mapRows(customerService.knowledgeChunks, (chunk) => ({
      id: text(chunk.id || stableId("chunk", [chunk.articleId, chunk.index])),
      article_id: text(chunk.articleId || ""),
      category_id: text(chunk.categoryId || chunk.category || ""),
      updated_at: iso(chunk.updatedAt || ts),
      data: redactSecretsDeep(chunk),
    })),
    ...documentArticles.map((article) => ({
      id: stableId("chunk", [article.id, "body"]),
      article_id: article.id,
      category_id: article.category_id,
      updated_at: article.updated_at,
      data: {
        text: article.data.answer || article.data.content || article.data.description || article.title,
        source: "knowledgeDocuments",
      },
    })),
  ].filter((chunk, index, list) => list.findIndex((item) => item.id === chunk.id) === index);

  const orders = mapRows(customerService.orders, (order) => ({
    id: text(order.id || stableId("order", [order.storeId, order.orderNo])),
    store_id: text(order.storeId || ""),
    customer_id: text(order.customerId || ""),
    status: text(order.status || "unknown"),
    created_at: iso(order.createdAt || ts),
    updated_at: iso(order.updatedAt || ts),
    data: redactSecretsDeep(order),
  }));

  const logistics = mapRows(customerService.logistics, (item) => ({
    id: text(item.id || stableId("logistics", [item.storeId, item.orderId || item.trackingNo])),
    store_id: text(item.storeId || ""),
    order_id: text(item.orderId || ""),
    status: text(item.status || "unknown"),
    updated_at: iso(item.updatedAt || item.createdAt || ts),
    data: redactSecretsDeep(item),
  }));

  const tickets = mapRows(customerService.tickets, (ticket) => ({
    id: text(ticket.id),
    store_id: text(ticket.storeId || ""),
    conversation_id: text(ticket.conversationId || ""),
    status: text(ticket.status || "open"),
    priority: text(ticket.priority || "normal"),
    created_at: iso(ticket.createdAt || ts),
    updated_at: iso(ticket.updatedAt || ts),
    data: redactSecretsDeep(ticket),
  }));

  const highRiskApprovals = mapRows(customerService.highRiskApprovals, (approval) => ({
    id: text(approval.id),
    ticket_id: text(approval.ticketId || ""),
    conversation_id: text(approval.conversationId || ""),
    status: text(approval.status || "pending"),
    risk_level: text(approval.riskLevel || "high"),
    requested_at: iso(approval.requestedAt || approval.createdAt || ts),
    decided_at: nullableIso(approval.decidedAt),
    data: redactSecretsDeep(approval),
  }));

  const highRiskApprovalDecisions = mapRows(customerService.highRiskApprovalDecisions, (decision) => ({
    id: text(decision.id),
    approval_id: text(decision.approvalId || ""),
    decision: text(decision.decision || decision.status || ""),
    decided_by: text(decision.decidedBy || "workspace_owner"),
    decided_at: iso(decision.decidedAt || decision.createdAt || ts),
    data: redactSecretsDeep(decision),
  }));

  const agentUsers = mapRows(customerService.agentUsers, (user) => ({
    id: text(user.id || stableId("agent", [user.email || user.name])),
    name: text(user.name || user.email || "客服"),
    role: text(user.role || "agent"),
    status: text(user.status || "active"),
    created_at: iso(user.createdAt || ts),
    updated_at: iso(user.updatedAt || ts),
    data: redactSecretsDeep(user),
  }));

  const conversationAssignments = mapRows(customerService.conversationAssignments, (assignment) => ({
    id: text(assignment.id || stableId("assignment", [assignment.conversationId, assignment.agentUserId])),
    conversation_id: text(assignment.conversationId || ""),
    agent_user_id: text(assignment.agentUserId || assignment.assigneeId || ""),
    status: text(assignment.status || "active"),
    created_at: iso(assignment.createdAt || ts),
    updated_at: iso(assignment.updatedAt || ts),
    data: redactSecretsDeep(assignment),
  }));

  const qualityReviews = mapRows(customerService.qualityReviews, (review) => ({
    id: text(review.id || stableId("quality", [review.conversationId, review.messageId, review.createdAt])),
    conversation_id: text(review.conversationId || ""),
    message_id: text(review.messageId || ""),
    score: number(review.score, 0),
    created_at: iso(review.createdAt || ts),
    data: redactSecretsDeep(review),
  }));

  const sentimentEvents = mapRows(customerService.sentimentEvents, (event) => ({
    id: text(event.id || stableId("sentiment", [event.conversationId, event.messageId, event.createdAt])),
    conversation_id: text(event.conversationId || ""),
    message_id: text(event.messageId || ""),
    sentiment: text(event.sentiment || event.label || "neutral"),
    created_at: iso(event.createdAt || ts),
    data: redactSecretsDeep(event),
  }));

  const automationRules = mapRows(customerService.automationRules, (rule) => ({
    id: text(rule.id || stableId("rule", [rule.storeId, rule.name])),
    store_id: text(rule.storeId || ""),
    status: text(rule.status || (rule.enabled === false ? "disabled" : "enabled")),
    created_at: iso(rule.createdAt || ts),
    updated_at: iso(rule.updatedAt || ts),
    data: redactSecretsDeep(rule),
  }));

  const webhookEvents = mapRows(customerService.webhookEvents, (event) => ({
    id: text(event.id || stableId("webhook", [event.platform, event.externalEventId || event.createdAt])),
    platform: text(event.platform || ""),
    store_id: text(event.storeId || ""),
    event_type: text(event.eventType || event.type || "webhook"),
    external_event_id: text(event.externalEventId || event.externalMessageId || ""),
    created_at: iso(event.createdAt || ts),
    data: redactSecretsDeep(event),
  }));

  const retryQueue = mapRows(customerService.retryQueue, (job) => ({
    id: text(job.id || stableId("retry", [job.type, job.createdAt])),
    status: text(job.status || "queued"),
    attempts: Math.max(0, Math.floor(number(job.attempts, 0))),
    next_run_at: nullableIso(job.nextRunAt),
    created_at: iso(job.createdAt || ts),
    updated_at: iso(job.updatedAt || ts),
    data: redactSecretsDeep(job),
  }));

  return {
    stores,
    storeCredentials,
    customers,
    conversations,
    messages,
    messageEvents,
    aiReplyDrafts,
    knowledgeArticles,
    knowledgeChunks,
    orders,
    logistics,
    tickets,
    highRiskApprovals,
    highRiskApprovalDecisions,
    agentUsers,
    conversationAssignments,
    qualityReviews,
    sentimentEvents,
    automationRules,
    webhookEvents,
    retryQueue,
  };
}

function rowValues(row, columns) {
  return columns.map((column) => row[column]);
}

async function upsertRows(client, table, config, rows) {
  for (const row of rows) {
    const placeholders = config.columns.map((_, index) => `$${index + 1}`).join(", ");
    const updates = config.columns
      .filter((column) => !config.conflict.includes(column))
      .map((column) => `${column} = EXCLUDED.${column}`)
      .join(", ");
    const sql = `INSERT INTO ${table} (${config.columns.join(", ")}) VALUES (${placeholders}) ON CONFLICT (${config.conflict.join(", ")}) DO UPDATE SET ${updates}`;
    await client.query(sql, rowValues(row, config.columns));
  }
}

function createCustomerServicePostgresStore({ env = process.env, pool, pg } = {}) {
  const tables = customerServiceTableNames(env);
  const statements = customerServiceSchemaStatements(tables);
  let ownedPool = null;

  function getPool() {
    if (pool) return pool;
    if (!ownedPool) {
      const databaseUrl = customerServiceDatabaseUrl(env);
      if (!databaseUrl) {
        const error = new Error("CUSTOMER_SERVICE_DATABASE_URL or DATABASE_URL is required when CUSTOMER_SERVICE_STORAGE=postgres");
        error.code = "CUSTOMER_SERVICE_DATABASE_URL_MISSING";
        throw error;
      }
      const pgModule = pg || require("pg");
      ownedPool = new pgModule.Pool({ connectionString: databaseUrl });
    }
    return ownedPool;
  }

  async function migrate() {
    const activePool = getPool();
    const client = await activePool.connect();
    try {
      for (const statement of statements) await client.query(statement);
    } finally {
      client.release();
    }
    return { ok: true, tables };
  }

  async function saveSnapshot(data, meta = {}) {
    const activePool = getPool();
    const snapshot = buildCustomerServiceRelationalSnapshot(data);
    const client = await activePool.connect();
    try {
      for (const statement of statements) await client.query(statement);
      await client.query("BEGIN");
      for (const key of CUSTOMER_SERVICE_PRODUCTION_TABLES) {
        await upsertRows(client, tables[key], TABLE_CONFIG[key], snapshot[key] || []);
      }
      await client.query("COMMIT");
      const counts = Object.fromEntries(
        CUSTOMER_SERVICE_PRODUCTION_TABLES.map((key) => [key, (snapshot[key] || []).length]),
      );
      return { ok: true, mode: "postgres", counts, meta };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // The original persistence error is more useful.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async function close() {
    if (ownedPool) {
      await ownedPool.end();
      ownedPool = null;
    }
  }

  return { tables, statements, migrate, saveSnapshot, close };
}

function createCustomerServicePersistence({ env = process.env, pool, pg } = {}) {
  const mode = customerServiceStorageMode(env);
  if (mode !== "postgres") {
    return {
      mode,
      enabled: false,
      describe() {
        return {
          mode,
          enabled: false,
          reason: mode === "off" ? "disabled" : "local file fallback",
        };
      },
      async migrate() {
        return { ok: true, skipped: true, mode };
      },
      async saveSnapshot() {
        return { ok: true, skipped: true, mode };
      },
    };
  }

  const store = createCustomerServicePostgresStore({ env, pool, pg });
  return {
    mode,
    enabled: true,
    describe() {
      return {
        mode,
        enabled: true,
        tables: store.tables,
      };
    },
    migrate: store.migrate,
    saveSnapshot: store.saveSnapshot,
    close: store.close,
  };
}

function assertCustomerServiceProductionShape(data) {
  const snapshot = buildCustomerServiceRelationalSnapshot(data);
  const counts = Object.fromEntries(
    CUSTOMER_SERVICE_PRODUCTION_TABLES.map((key) => [key, (snapshot[key] || []).length]),
  );
  const missingCore = [];
  for (const key of ["stores", "conversations", "messages", "tickets", "knowledgeArticles"]) {
    if (!counts[key]) missingCore.push(key);
  }
  return {
    ok: missingCore.length === 0,
    missingCore,
    counts,
    snapshot,
  };
}

module.exports = {
  CUSTOMER_SERVICE_PRODUCTION_TABLES,
  buildCustomerServiceRelationalSnapshot,
  customerServiceDatabaseUrl,
  customerServiceSchemaStatements,
  customerServiceStorageMode,
  customerServiceTableNames,
  createCustomerServicePersistence,
  createCustomerServicePostgresStore,
  assertCustomerServiceProductionShape,
  redactSecretsDeep,
};
