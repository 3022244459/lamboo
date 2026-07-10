const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("xlsx");

const {
  ensureCustomerServiceState,
  executeCustomerServiceQuickAction,
  executeSkillCapability,
  ingestCustomerServiceInboundMessage,
  storeAttachmentBuffer,
} = require("../server");
const { assertCustomerServiceProductionShape } = require("../packages/customer-service-core");
const {
  buildCommerceOperationsReport,
  buildLocalServiceDailyList,
  buildManufacturingExceptionReport,
  buildProductOperationsBrief,
  getIndustryPack,
} = require("../packages/industry-packs");

function mustIncludeTypes(items, types, label) {
  const actual = new Set(items.map((item) => item.type));
  for (const type of types) {
    assert(actual.has(type), `${label} should include ${type}`);
  }
}

function makeCustomerServiceData() {
  return {
    customerService: {
      stores: [
        {
          id: "commerce_douyin",
          platform: "douyin",
          platformName: "Douyin",
          name: "\u6296\u97f3\u65d7\u8230\u5e97",
          externalStoreId: "dy_shop_001",
          status: "connected",
          online: true,
          aiMode: "auto",
          aiOn: true,
        },
        { id: "commerce_taobao", platform: "taobao", platformName: "Taobao", name: "\u6dd8\u5b9d\u5e97", status: "needs_auth", online: true, aiMode: "draft", aiOn: true },
        { id: "commerce_jd", platform: "jd", platformName: "JD", name: "\u4eac\u4e1c\u5e97", status: "needs_auth", online: true, aiMode: "draft", aiOn: true },
        { id: "commerce_pdd", platform: "pdd", platformName: "PDD", name: "\u62fc\u591a\u591a\u5e97", status: "needs_auth", online: true, aiMode: "draft", aiOn: true },
        { id: "commerce_kuaishou", platform: "kuaishou", platformName: "Kuaishou", name: "\u5feb\u624b\u5e97", status: "needs_auth", online: true, aiMode: "draft", aiOn: true },
        { id: "commerce_wechat", platform: "wechat", platformName: "WeChat", name: "\u5fae\u4fe1\u5c0f\u5e97", status: "needs_auth", online: true, aiMode: "draft", aiOn: true },
        { id: "service_wechat", platform: "wechat", platformName: "WeChat", name: "\u95e8\u5e97\u9884\u7ea6\u53f7", status: "connected", online: true, aiMode: "auto_high_confidence", aiOn: true },
      ],
      conversations: [],
      messages: [],
      tickets: [],
      aiReplyDrafts: [],
      knowledgeArticles: [
        {
          id: "kb_after_sale",
          categoryId: "afterSale",
          title: "\u552e\u540e\u5de5\u5355\u5904\u7406\u8fb9\u754c",
          question: "\u5546\u54c1\u6709\u95ee\u9898\u600e\u4e48\u529e",
          answer: "\u5148\u5b89\u629a\u5ba2\u6237\u5e76\u6536\u96c6\u8ba2\u5355\u53f7\u3001\u95ee\u9898\u7167\u7247\u6216\u89c6\u9891\u3001\u6536\u8d27\u72b6\u6001\uff0c\u518d\u521b\u5efa\u552e\u540e\u5de5\u5355\u3002\u6d89\u53ca\u8d54\u4ed8\u3001\u6295\u8bc9\u3001\u5dee\u8bc4\u5a01\u80c1\u6216\u5e73\u53f0\u4ecb\u5165\u65f6\u5fc5\u987b\u8f6c\u4eba\u5de5\u3002",
          tags: ["\u5ba2\u670d\u77e5\u8bc6", "\u552e\u540e\u95ee\u9898", "\u5de5\u5355", "cs:afterSale"],
          status: "active",
        },
        {
          id: "kb_logistics",
          categoryId: "logistics",
          title: "\u7269\u6d41\u67e5\u8be2",
          question: "\u8ba2\u5355\u4ec0\u4e48\u65f6\u5019\u53d1\u8d27",
          answer: "\u9700\u6839\u636e\u8ba2\u5355\u53f7\u6216\u6388\u6743\u7684\u7269\u6d41\u6570\u636e\u8fd4\u56de\u8fd0\u5355\u53f7\u3001\u53d1\u8d27\u65f6\u95f4\u548c\u5f53\u524d\u8282\u70b9\uff0c\u4e0d\u80fd\u7f16\u9020\u8fd0\u5355\u3002",
          tags: ["\u7269\u6d41\u95ee\u9898"],
          status: "active",
        },
        {
          id: "kb_order",
          categoryId: "orders",
          title: "\u8ba2\u5355\u67e5\u8be2",
          question: "\u8ba2\u5355\u72b6\u6001",
          answer: "\u6839\u636e\u5e73\u53f0\u8ba2\u5355\u6570\u636e\u67e5\u8be2\u652f\u4ed8\u3001\u51fa\u5e93\u3001\u53d1\u8d27\u3001\u7b7e\u6536\u548c\u552e\u540e\u72b6\u6001\u3002",
          tags: ["\u4e0b\u5355\u54a8\u8be2"],
          status: "active",
        },
        {
          id: "kb_product",
          categoryId: "product",
          title: "\u4e3b\u8425\u5546\u54c1",
          question: "\u4f60\u4eec\u5e97\u4e3b\u8981\u5356\u4ec0\u4e48",
          answer: "\u5e97\u94fa\u4e3b\u8425\u751f\u6d3b\u65e5\u7528\u548c\u5c0f\u5bb6\u7535\uff0c\u5e38\u89c1\u95ee\u9898\u5305\u62ec\u73b0\u8d27\u3001\u89c4\u683c\u3001\u4f18\u60e0\u548c\u552e\u540e\u3002",
          tags: ["\u4ea7\u54c1\u54a8\u8be2"],
          status: "active",
        },
        {
          id: "kb_coupon",
          categoryId: "coupon",
          title: "\u4f18\u60e0\u6d3b\u52a8",
          question: "\u6709\u4f18\u60e0\u5417",
          answer: "\u4f18\u60e0\u4ee5\u5e97\u94fa\u9996\u9875\u548c\u5e73\u53f0\u5238\u4e3a\u51c6\uff0cAI \u53ef\u4ee5\u63d0\u793a\u5ba2\u6237\u53bb\u8ba2\u5355\u9875\u67e5\u770b\u53ef\u7528\u5238\u3002",
          tags: ["\u4f18\u60e0\u6d3b\u52a8"],
          status: "active",
        },
      ],
      orders: [
        { id: "order_1001", storeId: "commerce_douyin", orderNo: "DY20260705001", status: "paid", paidAt: "2026-07-05T10:20:00+08:00", amount: 168 },
      ],
      logistics: [
        { id: "ship_1001", storeId: "commerce_douyin", orderNo: "DY20260705001", trackingNo: "YT9876543210987", carrier: "YTO", status: "in_transit" },
      ],
      settings: { autoReplyCooldownMs: 0 },
    },
  };
}

async function testCommercePack() {
  const pack = getIndustryPack("commerce");
  assert(pack, "commerce pack should exist");
  const data = makeCustomerServiceData();
  const customerService = ensureCustomerServiceState(data);
  const platforms = new Set(customerService.stores.map((store) => store.platform));
  for (const platform of ["douyin", "taobao", "jd", "pdd", "kuaishou", "wechat"]) {
    assert(platforms.has(platform), `commerce pack should cover ${platform}`);
  }

  const highRisk = await ingestCustomerServiceInboundMessage(data, {
    storeId: "commerce_douyin",
    platform: "douyin",
    externalConversationId: "commerce-risk-thread",
    externalCustomerId: "commerce-risk-customer",
    externalMessageId: `commerce-risk-${Date.now()}`,
    customerName: "\u6295\u8bc9\u5ba2\u6237",
    text: "\u6211\u8981\u6295\u8bc9\uff0c\u5fc5\u987b\u8d54\u507f 1000 \u5143\uff0c\u4e0d\u7136\u6211\u7ed9\u5dee\u8bc4",
  });
  assert.equal(highRisk.duplicate, undefined, "first high-risk message should not be duplicate");
  assert.equal(highRisk.decision.riskLevel, "high", "complaint and compensation threat should be high risk");
  assert.equal(highRisk.decision.action, "ticket", "high risk should create a ticket");
  assert(highRisk.ticket, "high risk conversation should have a ticket");
  assert(highRisk.qualityReview, "high risk conversation should have a quality review");
  assert(highRisk.customerService.sentimentEvents.length >= 1, "sentiment event should be recorded");
  assert(
    highRisk.messages.some((message) => message.source === "ai_guarded_handoff"),
    "high risk AI-on conversation should send a guarded handoff reply",
  );

  const conversationId = highRisk.conversation.id;
  const orderQuery = await executeCustomerServiceQuickAction(data, "order-query", { storeId: "commerce_douyin", conversationId });
  assert.equal(orderQuery.status, "completed", "order query should complete when order data exists");
  assert.equal(orderQuery.orders[0].orderNo, "DY20260705001", "order query should return real stored order");
  const logisticsQuery = await executeCustomerServiceQuickAction(data, "logistics-query", { storeId: "commerce_douyin", conversationId });
  assert.equal(logisticsQuery.status, "completed", "logistics query should complete when logistics data exists");
  assert.equal(logisticsQuery.logistics[0].trackingNo, "YT9876543210987", "logistics query should return stored tracking number");
  const afterSales = await executeCustomerServiceQuickAction(data, "after-sales-ticket", { storeId: "commerce_douyin", conversationId });
  assert.equal(afterSales.status, "completed", "after-sales action should create ticket");
  assert(afterSales.ticket, "after-sales quick action should produce ticket");
  const recommend = await executeCustomerServiceQuickAction(data, "recommend-reply", { storeId: "commerce_douyin", conversationId });
  assert.equal(recommend.status, "completed", "recommend reply should produce draft");
  assert(recommend.draft?.reply, "recommend reply should include AI draft text");

  const lowRisk = await ingestCustomerServiceInboundMessage(data, {
    storeId: "commerce_douyin",
    platform: "douyin",
    externalConversationId: "commerce-product-thread",
    externalCustomerId: "commerce-product-customer",
    externalMessageId: `commerce-product-${Date.now()}`,
    customerName: "\u54a8\u8be2\u5ba2\u6237",
    text: "\u4f60\u597d\uff0c\u4f60\u4eec\u5e97\u4e3b\u8981\u5356\u4ec0\u4e48",
  });
  assert.equal(lowRisk.decision.riskLevel, "low", "general product question should be low risk");
  assert(["auto_reply", "draft"].includes(lowRisk.decision.action), "low-risk AI-on question should create reply or draft");
  assert(lowRisk.decision.knowledgeHits.length >= 1, "product question should hit knowledge base");

  const report = buildCommerceOperationsReport({
    inventoryRows: [
      { sku: "SKU-RED", available: 0, reserved: 8, dailySales: 6, daysInStock: 3 },
      { sku: "SKU-SLOW", available: 220, reserved: 1, dailySales: 1, daysInStock: 78 },
    ],
    orderRows: [{ orderNo: "DY20260705001", refundRate: 0.22, abnormalOrders: 2 }],
    reviewRows: [{ productName: "\u4fdd\u6e29\u676f", badReviews: 2 }],
    leadRows: [{ customerName: "\u738b\u5148\u751f", unfollowedHours: 30 }],
    productRows: [{ name: "\u4fdd\u6e29\u676f", price: 99, competitorPrice: 89, campaign: "\u590f\u5b63\u6ee1\u51cf" }],
  });
  assert(report.risks.length <= 5, "commerce daily report should cap risks at 5");
  assert(report.opportunities.length <= 5, "commerce daily report should cap opportunities at 5");
  assert(report.todos.length <= 5, "commerce daily report should cap todos at 5");
  mustIncludeTypes(report.risks, ["oversell_risk", "refund_rate", "bad_review", "unfollowed_lead"], "commerce risks");

  const productBrief = buildProductOperationsBrief({
    product: { name: "\u4fdd\u6e29\u676f", price: 99, sellingPoint: "\u5927\u5bb9\u91cf\u4fdd\u6e29", audience: "\u529e\u516c\u4eba\u7fa4", campaign: "\u9650\u65f6\u7acb\u51cf", afterSalePolicy: "7 \u5929\u65e0\u7406\u7531" },
    competitor: { price: 89 },
  });
  assert.equal(productBrief.productName, "\u4fdd\u6e29\u676f", "product operation brief should use product name");
  assert(productBrief.priceWatch.gap > 0, "product operation brief should detect competitor price gap");
  assert(productBrief.campaignTalkTracks.length >= 2, "product operation brief should produce campaign talk tracks");

  const blockedTaobao = await executeSkillCapability(data, "composio_external_apps", { action: "taobao_messages" }, { mode: "real" });
  assert.equal(blockedTaobao.toolRun.status, "blocked", "unauthorized external platform must block in real mode");
  assert.equal(blockedTaobao.toolRun.output.code, "REAL_ADAPTER_CONFIG_REQUIRED", "blocked platform should report missing config");

  const productionShape = assertCustomerServiceProductionShape(data);
  assert.equal(productionShape.ok, true, `customer service production shape should be complete: ${productionShape.missingCore.join(", ")}`);

  return {
    risks: report.risks.length,
    opportunities: report.opportunities.length,
    tickets: data.customerService.tickets.length,
    unauthorizedPlatform: blockedTaobao.toolRun.status,
  };
}

async function testManufacturingPack() {
  assert(getIndustryPack("manufacturing"), "manufacturing pack should exist");
  const rows = {
    orders: [{ orderNo: "MO-1001", progress: 60, dueAt: "2026-01-01T00:00:00+08:00", status: "delayed" }],
    materials: [{ materialCode: "MAT-A", onHand: 5, required: 30 }],
    equipment: [{ id: "EQ-01", name: "\u6ce8\u5851\u673a 1", status: "down" }],
    quality: [{ batchNo: "B-20260705", failed: 3, status: "failed" }],
    reconciliation: [{ billNo: "REC-01", invoiceAmount: 12000, orderAmount: 11800, status: "mismatch" }],
  };
  const report = buildManufacturingExceptionReport(rows);
  assert(report.risks.length <= 5, "manufacturing daily report should cap risks at 5");
  mustIncludeTypes(report.risks, ["late_delivery", "material_shortage", "equipment_exception", "quality_issue", "reconciliation_mismatch"], "manufacturing risks");

  const fixtureDir = path.join(__dirname, "..", "data", "industry-demand-fixtures");
  fs.mkdirSync(fixtureDir, { recursive: true });
  const workbook = XLSX.utils.book_new();
  for (const [sheetName, sheetRows] of Object.entries(rows)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows), sheetName);
  }
  const fixturePath = path.join(fixtureDir, "factory-ops.xlsx");
  XLSX.writeFile(workbook, fixturePath);

  const data = {};
  const attachment = storeAttachmentBuffer(data, {
    buffer: fs.readFileSync(fixturePath),
    name: "factory-ops.xlsx",
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    origin: "regression",
  });
  const parsed = await executeSkillCapability(data, "document_office", {
    action: "parse_document",
    attachmentId: attachment.id,
  }, { mode: "real" });
  assert.equal(parsed.toolRun.status, "completed", "document office should parse XLSX fixture in real mode");
  assert.equal(parsed.toolRun.output.result, "document_parsed", "XLSX fixture should be parsed");
  assert(parsed.toolRun.output.documentSource?.preview?.includes("MO-1001") || parsed.toolRun.output.documentSource?.preview?.includes("MAT-A"), "parsed document preview should include real table content");
  assert(parsed.toolRun.output.citations.length >= 1, "parsed document should return citations");

  return {
    risks: report.risks.length,
    documentStatus: parsed.toolRun.status,
    parser: parsed.toolRun.output.parser,
  };
}

async function testLocalServicePack() {
  assert(getIndustryPack("local_service"), "local service pack should exist");
  const report = buildLocalServiceDailyList({
    appointments: [{ customerName: "\u674e\u5973\u58eb", status: "unconfirmed", date: "2026-07-06" }],
    customers: [
      { name: "\u5f20\u5148\u751f", intent: "lead", lastFollowupAt: "2026-06-30T10:00:00+08:00" },
      { name: "\u8001\u4f1a\u5458\u738b", lastVisitAt: "2026-05-01T10:00:00+08:00" },
    ],
    reviews: [{ customerName: "\u8d75\u5973\u58eb", rating: 1, sentiment: "negative" }],
    staffShifts: [
      { staffName: "\u5c0f\u9648", date: "2026-07-06", slot: "morning" },
      { staffName: "\u5c0f\u5468", date: "2026-07-06", slot: "morning" },
    ],
  });
  assert(report.risks.length <= 5, "local service daily list should cap risks at 5");
  assert(report.opportunities.length <= 5, "local service daily list should cap opportunities at 5");
  mustIncludeTypes(report.risks, ["appointment_risk", "missed_lead", "negative_review", "shift_conflict"], "local service risks");
  mustIncludeTypes(report.opportunities, ["member_reactivation"], "local service opportunities");

  const data = makeCustomerServiceData();
  const inbound = await ingestCustomerServiceInboundMessage(data, {
    storeId: "service_wechat",
    platform: "wechat",
    externalConversationId: "service-appointment-thread",
    externalCustomerId: "service-appointment-customer",
    externalMessageId: `service-appointment-${Date.now()}`,
    customerName: "\u95e8\u5e97\u5ba2\u6237",
    text: "\u4f60\u597d\uff0c\u6211\u60f3\u6539\u4e00\u4e0b\u660e\u5929\u7684\u9884\u7ea6\u65f6\u95f4",
  });
  assert(inbound.decision, "local service inbound should go through AI reply engine");
  assert(["auto_reply", "draft", "ticket"].includes(inbound.decision.action), "local service inbound should produce a route");

  return {
    risks: report.risks.length,
    opportunities: report.opportunities.length,
    route: inbound.decision.action,
  };
}

async function main() {
  const commerce = await testCommercePack();
  const manufacturing = await testManufacturingPack();
  const localService = await testLocalServicePack();
  console.log(JSON.stringify({
    ok: true,
    commerce,
    manufacturing,
    localService,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
