const {
  CUSTOMER_SERVICE_PRODUCTION_TABLES,
  assertCustomerServiceProductionShape,
  buildCustomerServiceRelationalSnapshot,
  createCustomerServicePostgresStore,
  customerServiceSchemaStatements,
  customerServiceStorageMode,
  customerServiceTableNames,
} = require("../packages/customer-service-core");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sampleData() {
  const ts = "2026-06-28T08:00:00.000Z";
  return {
    knowledgeDocuments: [
      {
        id: "doc_cs_refund",
        source: "customer_service",
        title: "退货规则",
        category: "refund",
        tags: ["customer_service"],
        answer: "7 天无理由退货，拆封影响二次销售时需人工确认。",
        updatedAt: ts,
      },
    ],
    customerService: {
      stores: [
        {
          id: "douyin_orchid",
          platform: "douyin",
          name: "抖音小店",
          status: "connected",
          aiMode: "auto",
          aiOn: true,
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      storeCredentials: [
        {
          id: "credential_douyin_orchid",
          storeId: "douyin_orchid",
          platform: "douyin",
          status: "connected",
          accessToken: "dummy-access-token",
          refreshToken: "refresh-token-without-client",
          clientSecret: "configured-for-smoke",
          updatedAt: ts,
        },
      ],
      customers: [
        {
          id: "customer_001",
          storeId: "douyin_orchid",
          platform: "douyin",
          externalCustomerId: "open_001",
          name: "兰博客户",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      conversations: [
        {
          id: "conversation_001",
          storeId: "douyin_orchid",
          platform: "douyin",
          customerId: "customer_001",
          externalConversationId: "thread_001",
          status: "open",
          aiMode: "auto",
          assigneeId: "",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      messages: [
        {
          id: "message_001",
          conversationId: "conversation_001",
          storeId: "douyin_orchid",
          platform: "douyin",
          senderType: "customer",
          direction: "inbound",
          externalMessageId: "external_message_001",
          text: "可以退货吗？",
          createdAt: ts,
        },
        {
          id: "message_002",
          conversationId: "conversation_001",
          storeId: "douyin_orchid",
          platform: "douyin",
          senderType: "ai",
          direction: "outbound",
          text: "可以，符合 7 天规则即可申请。",
          createdAt: ts,
        },
      ],
      events: [
        {
          id: "event_001",
          type: "inbound_message_received",
          storeId: "douyin_orchid",
          conversationId: "conversation_001",
          createdAt: ts,
        },
      ],
      aiReplyDrafts: [
        {
          id: "draft_001",
          conversationId: "conversation_001",
          storeId: "douyin_orchid",
          status: "approved",
          confidence: 0.91,
          reply: "可以退货。",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      orders: [
        {
          id: "order_001",
          storeId: "douyin_orchid",
          customerId: "customer_001",
          status: "paid",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      logistics: [
        {
          id: "logistics_001",
          storeId: "douyin_orchid",
          orderId: "order_001",
          status: "shipping",
          updatedAt: ts,
        },
      ],
      tickets: [
        {
          id: "ticket_001",
          storeId: "douyin_orchid",
          conversationId: "conversation_001",
          status: "open",
          priority: "high",
          title: "退货争议",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      highRiskApprovals: [
        {
          id: "approval_001",
          ticketId: "ticket_001",
          conversationId: "conversation_001",
          status: "approved",
          riskLevel: "high",
          requestedAt: ts,
          decidedAt: ts,
        },
      ],
      highRiskApprovalDecisions: [
        {
          id: "approval_decision_001",
          approvalId: "approval_001",
          decision: "approved",
          decidedBy: "owner@example.com",
          decidedAt: ts,
        },
      ],
      agentUsers: [
        {
          id: "agent_001",
          name: "客服 A",
          role: "agent",
          status: "active",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      conversationAssignments: [
        {
          id: "assignment_001",
          conversationId: "conversation_001",
          agentUserId: "agent_001",
          status: "active",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      qualityReviews: [
        {
          id: "quality_001",
          conversationId: "conversation_001",
          messageId: "message_002",
          score: 92,
          createdAt: ts,
        },
      ],
      sentimentEvents: [
        {
          id: "sentiment_001",
          conversationId: "conversation_001",
          messageId: "message_001",
          sentiment: "neutral",
          createdAt: ts,
        },
      ],
      automationRules: [
        {
          id: "rule_001",
          storeId: "douyin_orchid",
          status: "enabled",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      webhookEvents: [
        {
          id: "webhook_001",
          platform: "douyin",
          storeId: "douyin_orchid",
          eventType: "message",
          externalEventId: "evt_001",
          createdAt: ts,
        },
      ],
      retryQueue: [
        {
          id: "retry_001",
          status: "queued",
          attempts: 1,
          nextRunAt: "2026-06-28T08:05:00.000Z",
          createdAt: ts,
          updatedAt: ts,
        },
      ],
    },
  };
}

function createMockPool() {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
    release() {
      queries.push({ sql: "__release__", params: [] });
    },
  };
  return {
    queries,
    async connect() {
      queries.push({ sql: "__connect__", params: [] });
      return client;
    },
  };
}

async function main() {
  assert(customerServiceStorageMode({}) === "file", "default customer service storage should remain local file");
  assert(
    customerServiceStorageMode({ CUSTOMER_SERVICE_STORAGE: "postgres" }) === "postgres",
    "explicit postgres storage should be honored",
  );

  const tables = customerServiceTableNames({ CUSTOMER_SERVICE_TABLE_PREFIX: "tenantA-cs" });
  assert(tables.stores === "tenanta_cs_stores", "table prefix should be sanitized");
  const statements = customerServiceSchemaStatements(tables);
  for (const key of CUSTOMER_SERVICE_PRODUCTION_TABLES) {
    assert(statements.some((statement) => statement.includes(tables[key])), `schema should include ${key}`);
  }

  const data = sampleData();
  const shape = assertCustomerServiceProductionShape(data);
  assert(shape.ok, `production shape should include core rows: ${shape.missingCore.join(", ")}`);
  assert(shape.counts.stores === 1, "snapshot should include stores");
  assert(shape.counts.messages === 2, "snapshot should include messages");
  assert(shape.counts.knowledgeArticles === 1, "snapshot should include customer service knowledge articles");
  assert(shape.counts.highRiskApprovals === 1, "snapshot should include high-risk approval requests");
  assert(shape.counts.highRiskApprovalDecisions === 1, "snapshot should include immutable high-risk approval decisions");

  const snapshot = buildCustomerServiceRelationalSnapshot(data);
  const credentialJson = JSON.stringify(snapshot.storeCredentials[0].data);
  assert(!credentialJson.includes("raw-access-token"), "access tokens must be redacted before relational persistence");
  assert(!credentialJson.includes("raw-refresh-token"), "refresh tokens must be redacted before relational persistence");
  assert(!credentialJson.includes("raw-client-secret"), "client secrets must be redacted before relational persistence");

  const pool = createMockPool();
  const store = createCustomerServicePostgresStore({
    env: { CUSTOMER_SERVICE_STORAGE: "postgres", CUSTOMER_SERVICE_TABLE_PREFIX: "lamboo_cs_test" },
    pool,
  });
  const result = await store.saveSnapshot(data, { reason: "regression" });
  assert(result.ok, "saveSnapshot should complete");
  assert(result.counts.tickets === 1, "saveSnapshot should report ticket count");
  assert(pool.queries.some((query) => query.sql === "BEGIN"), "saveSnapshot should start a transaction");
  assert(pool.queries.some((query) => query.sql === "COMMIT"), "saveSnapshot should commit a transaction");
  assert(pool.queries.some((query) => /INSERT INTO lamboo_cs_test_stores/.test(query.sql)), "stores should be upserted");
  assert(pool.queries.some((query) => /INSERT INTO lamboo_cs_test_messages/.test(query.sql)), "messages should be upserted");
  assert(pool.queries.some((query) => /INSERT INTO lamboo_cs_test_tickets/.test(query.sql)), "tickets should be upserted");
  assert(pool.queries.some((query) => /INSERT INTO lamboo_cs_test_highriskapprovals/.test(query.sql)), "high-risk approvals should be upserted");
  assert(pool.queries.some((query) => /INSERT INTO lamboo_cs_test_highriskapprovaldecisions/.test(query.sql)), "high-risk approval decisions should be upserted");

  console.log(JSON.stringify({
    ok: true,
    storageModes: ["file", "postgres"],
    tableCount: CUSTOMER_SERVICE_PRODUCTION_TABLES.length,
    queryCount: pool.queries.length,
    counts: result.counts,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
