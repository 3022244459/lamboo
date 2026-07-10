const assert = require("node:assert/strict");

const {
  extractWorkflowPostgresSnapshot,
  workflowPostgresMode,
  workflowPostgresSchemaStatements,
  workflowPostgresTableNames,
} = require("../packages/workflow-postgres");

const sample = {
  tenant: { name: "lamboo workspace" },
  accountControl: {
    account: {
      accountId: "acct_owner",
      email: "owner@example.com",
      displayName: "Owner",
      workspaceName: "Owner Workspace",
      status: "authenticated",
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-02T00:00:00.000Z",
    },
    subscription: {
      plan: "pro",
      status: "active",
      monthlyTokens: 3000000,
      seats: 1,
      cycleStart: "2026-07-01T00:00:00.000Z",
      cycleEnd: "2026-08-01T00:00:00.000Z",
    },
  },
  billing: {
    orders: [{
      id: "order_owner",
      accountId: "acct_owner",
      provider: "alipay",
      plan: "pro",
      status: "paid",
      amountCny: 79,
      currency: "cny",
      createdAt: "2026-07-01T01:00:00.000Z",
      paidAt: "2026-07-01T01:01:00.000Z",
    }],
  },
  adminControl: {
    users: [{
      accountId: "acct_admin_user",
      email: "client@example.com",
      displayName: "Client",
      workspaceName: "Client Workspace",
      status: "active",
      plan: "business",
      subscriptionStatus: "active",
      monthlyTokens: 6000000,
      data: {
        accountControl: {
          account: { accountId: "acct_admin_user", email: "client@example.com", displayName: "Client" },
          subscription: { plan: "business", status: "active", monthlyTokens: 6000000, seats: 3 },
        },
        billing: {
          orders: [{
            id: "order_client",
            accountId: "acct_admin_user",
            provider: "wechat_pay",
            plan: "business",
            status: "paid",
            amountCny: 199,
            createdAt: "2026-07-01T02:00:00.000Z",
          }],
        },
      },
    }],
    auditEvents: [{
      id: "audit_001",
      accountId: "acct_admin_user",
      actor: "admin",
      action: "set_plan",
      createdAt: "2026-07-01T03:00:00.000Z",
    }],
  },
  customerService: {
    channels: [{
      id: "wecom_callback",
      platform: "wecom",
      name: "WeCom",
      enabled: true,
      status: "connected",
      config: {
        storeId: "cs_store_001",
        token: "plain-token-should-not-leak",
        encodingAESKey: "plain-key-should-not-leak",
      },
      updatedAt: "2026-07-01T04:00:00.000Z",
    }],
    conversations: [{
      id: "cs_conv_001",
      storeId: "cs_store_001",
      platform: "wecom",
      customerId: "cust_001",
      externalConversationId: "external_conv_001",
      status: "active",
      aiMode: "auto",
      updatedAt: "2026-07-01T05:00:00.000Z",
    }],
    messages: [{
      id: "cs_msg_001",
      conversationId: "cs_conv_001",
      storeId: "cs_store_001",
      platform: "wecom",
      senderType: "customer",
      direction: "inbound",
      text: "hello",
      createdAt: "2026-07-01T05:01:00.000Z",
    }],
    knowledgeArticles: [{
      id: "kb_article_001",
      categoryId: "faq",
      title: "Refund policy",
      status: "active",
      updatedAt: "2026-07-01T06:00:00.000Z",
    }],
    knowledgeChunks: [{
      id: "kb_chunk_001",
      articleId: "kb_article_001",
      categoryId: "faq",
      title: "Refund chunk",
      updatedAt: "2026-07-01T06:01:00.000Z",
    }],
  },
  messages: [{
    id: "workspace_msg_001",
    conversationId: "conv_demo",
    role: "assistant",
    content: "workspace hello",
    createdAt: "2026-07-01T07:00:00.000Z",
  }],
  knowledgeDocuments: [{
    id: "doc_001",
    title: "Workspace FAQ",
    status: "active",
    updatedAt: "2026-07-01T08:00:00.000Z",
  }],
};

const tables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: "lamboo_test" });
assert.equal(tables.billingOrders, "lamboo_test_billing_orders");
const schema = workflowPostgresSchemaStatements(tables).join("\n");
for (const tableName of Object.values(tables)) {
  assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${tableName}`));
}

assert.equal(workflowPostgresMode({}), "off");
assert.equal(workflowPostgresMode({ WORKFLOW_POSTGRES_SYNC: "1", CUSTOMER_SERVICE_DATABASE_URL: "postgres://user:pass@host/db" }), "postgres");
assert.equal(workflowPostgresMode({ WORKFLOW_POSTGRES_SYNC: "0", CUSTOMER_SERVICE_DATABASE_URL: "postgres://user:pass@host/db" }), "off");

const snapshot = extractWorkflowPostgresSnapshot(sample);
assert.equal(snapshot.users.length, 2);
assert.equal(snapshot.subscriptions.length, 2);
assert.equal(snapshot.billingOrders.length, 2);
assert.equal(snapshot.adminAuditLogs.length, 1);
assert.equal(snapshot.channelConfigs.length, 1);
assert.equal(snapshot.customerServiceConversations.length, 1);
assert.equal(snapshot.messages.length, 2);
assert.equal(snapshot.knowledgeBase.length, 3);

const channelConfig = JSON.stringify(snapshot.channelConfigs[0].data);
assert.doesNotMatch(channelConfig, /plain-token-should-not-leak/);
assert.doesNotMatch(channelConfig, /plain-key-should-not-leak/);
assert.match(channelConfig, /\[secret-ref\]/);

console.log("Workflow Postgres mirror regression passed: users, subscriptions, billing orders, audits, channel configs, customer service conversations, messages, and knowledge base snapshots are extracted safely.");
