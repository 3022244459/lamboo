const WebSocket = require("ws");

const baseUrl = process.env.LAMBOO_BASE_URL || "http://127.0.0.1:4179";
const wsUrl = baseUrl.replace(/^http/, "ws") + "/ws/customer-service";

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function postJson(pathname, payload) {
  const response = await fetch(baseUrl + pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { status: response.status, body: await readJson(response) };
}

async function patchJson(pathname, payload) {
  const response = await fetch(baseUrl + pathname, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { status: response.status, body: await readJson(response) };
}

async function waitForCustomerServiceEvent(match, action) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error("Timed out waiting for customer service websocket event"));
    }, 12000);
    ws.on("open", async () => {
      try {
        await action();
      } catch (error) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        reject(error);
      }
    });
    ws.on("message", (raw) => {
      const payload = JSON.parse(String(raw));
      if (payload.type === "customer_service_event" && match(payload.event || {})) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        resolve(payload.event);
      }
    });
    ws.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function main() {
  const channelsResponse = await fetch(baseUrl + "/api/customer-service/channels");
  const channels = await readJson(channelsResponse);
  assert(channelsResponse.status === 200, "channels endpoint should return 200");
  assert(Array.isArray(channels.channels) && channels.channels.length >= 6, "expected platform channel catalog");
  assert(channels.customerService?.settings?.websocketReady === true, "customer service websocket should be enabled");

  const blocked = await postJson("/api/customer-service/inbound", {
    platform: "not_configured_platform",
    text: "hello",
  });
  assert(blocked.status === 409, "unknown inbound platform should be blocked");
  assert(blocked.body.code === "CUSTOMER_SERVICE_STORE_NEEDS_CONFIG", "unknown platform should need config");

  const mode = await patchJson("/api/customer-service/stores/douyin_orchid/ai", {
    aiMode: "auto",
    aiOn: true,
  });
  assert(mode.status === 200, "douyin store should switch to auto mode for inbound regression");

  const duplicateMessageId = `cs_duplicate_${Date.now()}`;
  const first = await postJson("/api/customer-service/inbound", {
    platform: "douyin",
    storeId: "douyin_orchid",
    externalConversationId: "cs_regression_duplicate_thread",
    externalCustomerId: "cs_regression_duplicate_customer",
    externalMessageId: duplicateMessageId,
    customerName: "Regression Customer",
    text: "Can I return this order?",
  });
  assert(first.status === 201, "first inbound message should be created");
  assert(first.body.result?.duplicate !== true, "first inbound message must not be duplicate");
  assert(first.body.result?.messages?.length >= 1, "AI-on inbound should persist at least the customer message");
  assert(first.body.result?.decision?.action, "AI-on inbound should include a routing decision");

  const second = await postJson("/api/customer-service/inbound", {
    platform: "douyin",
    storeId: "douyin_orchid",
    externalConversationId: "cs_regression_duplicate_thread",
    externalCustomerId: "cs_regression_duplicate_customer",
    externalMessageId: duplicateMessageId,
    customerName: "Regression Customer",
    text: "Can I return this order?",
  });
  assert(second.status === 200, "duplicate inbound message should be idempotent");
  assert(second.body.result?.duplicate === true, "duplicate inbound message should be flagged");

  const wsMessageId = `cs_ws_${Date.now()}`;
  const event = await waitForCustomerServiceEvent(
    (item) => item.type === "inbound_message_received" && item.payload?.messageIds?.length >= 1,
    () => postJson("/api/customer-service/inbound", {
      platform: "douyin",
      storeId: "douyin_orchid",
      externalConversationId: "cs_regression_ws_thread",
      externalCustomerId: "cs_regression_ws_customer",
      externalMessageId: wsMessageId,
      customerName: "Regression Customer",
      text: "Do you have a coupon?",
    })
  );
  assert(event.payload.route, "AI enabled store should report the actual routing decision");

  console.log(JSON.stringify({
    ok: true,
    channels: channels.channels.length,
    blockedCode: blocked.body.code,
    duplicate: second.body.result.duplicate,
    websocketEvent: event.type,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
