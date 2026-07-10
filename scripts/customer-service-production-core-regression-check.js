const baseUrl = process.env.LAMBOO_BASE_URL || "http://127.0.0.1:4179";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function requestJson(pathname, options = {}) {
  const response = await fetch(baseUrl + pathname, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  return {
    status: response.status,
    body: await readJson(response),
  };
}

async function setAiMode(storeId, aiMode) {
  return requestJson(`/api/customer-service/stores/${encodeURIComponent(storeId)}/ai`, {
    method: "PATCH",
    body: JSON.stringify({ aiMode, aiOn: aiMode !== "off" }),
  });
}

async function inbound(text, extra = {}) {
  return requestJson("/api/customer-service/inbound", {
    method: "POST",
    body: JSON.stringify({
      platform: "douyin",
      storeId: "douyin_orchid",
      externalConversationId: `production_core_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      externalCustomerId: `customer_${Date.now()}`,
      externalMessageId: `message_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      customerName: "Production Core Customer",
      text,
      ...extra,
    }),
  });
}

async function quickAction(action) {
  return requestJson(`/api/customer-service/actions/${encodeURIComponent(action)}`, {
    method: "POST",
    body: JSON.stringify({
      storeId: "douyin_orchid",
      source: "production_core_regression",
    }),
  });
}

async function main() {
  const off = await setAiMode("douyin_orchid", "off");
  assert(off.status === 200, "AI mode off should save");
  assert(off.body.store?.aiMode === "off", "store should report off mode");

  const offInbound = await inbound("你好，今天几月几号？");
  assert(offInbound.status === 201, "manual mode inbound should still persist customer message");
  assert(["human", "ticket"].includes(offInbound.body.result?.decision?.action), "off mode should hand off to human or ticket");
  assert(offInbound.body.result?.messages?.length === 1, "off mode must not auto-send AI reply");
  assert(offInbound.body.result?.ticket, "off mode should create a handoff ticket for operator follow-up");

  const draftMode = await setAiMode("douyin_orchid", "draft");
  assert(draftMode.status === 200, "AI draft mode should save");
  const draftInbound = await inbound("你好，你们店主要卖什么？");
  assert(draftInbound.status === 201, "draft mode inbound should be accepted");
  assert(draftInbound.body.result?.decision?.action === "draft", "draft mode should create AI draft");
  assert(draftInbound.body.result?.draft?.reply, "draft mode should return draft reply text");

  const autoMode = await setAiMode("douyin_orchid", "auto");
  assert(autoMode.status === 200, "AI auto mode should save");
  const risky = await inbound("我要投诉，必须赔偿 1000 元，不然我给差评");
  assert(risky.status === 201, "high-risk inbound should be accepted");
  assert(["human_handoff", "ticket"].includes(risky.body.result?.decision?.action), "high-risk message must not auto-send");
  assert(risky.body.result?.ticket, "high-risk message should create a ticket");
  const riskyTicketTitle = String(risky.body.result.ticket.title || "");
  assert(/^客服介入：/.test(riskyTicketTitle), "high-risk ticket title should use the human handoff title");
  assert(
    !riskyTicketTitle.includes("�") &&
      !riskyTicketTitle.includes("瀹㈡湇") &&
      !riskyTicketTitle.includes("楂橀") &&
      !riskyTicketTitle.includes("String(message"),
    "high-risk ticket title must not leak mojibake or template text",
  );
  const guardedReply = (risky.body.result?.messages || []).find((message) => message.role === "agent" && message.source === "ai_guarded_handoff");
  assert(guardedReply?.text, "high-risk handoff should still show a visible AI guarded reply");
  assert(/人工|核查|订单|凭证|处理方案/.test(guardedReply.text), "guarded reply should calm the customer and explain human follow-up");
  assert(!/赔偿\s*1000|赔付\s*1000|补偿\s*1000|保证赔|一定赔/.test(guardedReply.text), "guarded reply must not promise a compensation amount");

  const order = await quickAction("order-query");
  assert(order.status === 409, "order query without order connector should be blocked");
  assert(order.body.code === "ORDER_CONTEXT_MISSING" || order.body.result?.code === "ORDER_CONTEXT_MISSING", "order block should explain missing order context");

  const logistics = await quickAction("logistics-query");
  assert(logistics.status === 409, "logistics query without logistics connector should be blocked");
  assert(logistics.body.code === "LOGISTICS_CONTEXT_MISSING" || logistics.body.result?.code === "LOGISTICS_CONTEXT_MISSING", "logistics block should explain missing logistics context");

  const recommend = await quickAction("recommend-reply");
  assert(recommend.status === 200, "recommend reply should generate a draft");
  assert(recommend.body.result?.draft?.reply, "recommend reply should return draft reply");

  console.log(JSON.stringify({
    ok: true,
    aiModes: ["off", "draft", "auto"],
    riskyAction: risky.body.result.decision.action,
    orderBlocked: order.status,
    logisticsBlocked: logistics.status,
    recommendDraft: Boolean(recommend.body.result.draft?.reply),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
