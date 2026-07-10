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
      platform: "wechat",
      storeId: "cs_store_da1d0de6",
      customerName: "\u5386\u53f2\u4fdd\u7559\u5ba2\u6237",
      text,
      ...extra,
    }),
  });
}

async function main() {
  const mode = await setAiMode("cs_store_da1d0de6", "auto");
  assert(mode.status === 200, "test store should allow AI auto mode");

  const threadId = `history_preserve_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const customerId = `history_customer_${Date.now()}`;
  const refundText = "\u4f60\u597d\uff0c\u6211\u60f3\u95ee\u4e00\u4e0b\u8fd9\u4e2a\u5546\u54c1\u53ef\u4ee5\u9000\u8d27\u5417\uff1f";
  const highRiskText = "\u6211\u8981\u6295\u8bc9\uff0c\u5fc5\u987b\u8d54\u507f1000\u5143\uff0c\u4e0d\u7136\u6211\u9a6c\u4e0a\u7ed9\u5dee\u8bc4\u5e76\u66dd\u5149\u4f60\u4eec\u3002";

  const first = await inbound(refundText, {
    externalConversationId: threadId,
    externalCustomerId: customerId,
    externalMessageId: `history_refund_${Date.now()}_${Math.random().toString(16).slice(2)}`,
  });
  assert(first.status === 201, "first inbound message should be accepted");

  const second = await inbound(highRiskText, {
    externalConversationId: threadId,
    externalCustomerId: customerId,
    externalMessageId: `history_risk_${Date.now()}_${Math.random().toString(16).slice(2)}`,
  });
  assert(second.status === 201, "second inbound message should be accepted");

  const firstConversationId = first.body.result?.conversation?.id;
  const secondConversationId = second.body.result?.conversation?.id;
  assert(firstConversationId && firstConversationId === secondConversationId, "same external thread must append to one conversation");

  const state = await requestJson("/api/customer-service/state");
  assert(state.status === 200, "customer service state should be readable");
  const service = state.body.customerService || state.body.state?.customerService || {};
  const messages = (service.messages || []).filter((message) => message.conversationId === secondConversationId);
  assert(messages.some((message) => message.role === "customer" && message.text === refundText), "refund customer message must remain visible in history");
  assert(messages.some((message) => message.role === "customer" && message.text === highRiskText), "high-risk customer message must append without replacing history");
  assert(messages.filter((message) => message.role === "customer").length >= 2, "conversation should keep multiple customer turns");
  assert(second.body.result?.ticket, "high-risk message should still create a human handoff ticket");

  console.log(JSON.stringify({
    ok: true,
    conversationId: secondConversationId,
    customerTurns: messages.filter((message) => message.role === "customer").length,
    totalMessages: messages.length,
    ticketTitle: second.body.result.ticket.title,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
