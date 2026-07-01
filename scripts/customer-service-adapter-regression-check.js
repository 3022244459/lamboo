const crypto = require("crypto");

const baseUrl = process.env.LAMBOO_BASE_URL || "http://127.0.0.1:4179";
const webhookSecret = `unit-secret-${Date.now()}`;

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

function sign(raw) {
  return crypto.createHmac("sha256", webhookSecret).update(raw).digest("hex");
}

function assertNoSecretLeak(payload, message) {
  const serialized = JSON.stringify(payload);
  assert(!serialized.includes(webhookSecret), message);
  assert(serialized.includes("<configured>"), "redacted customer service config should show configured placeholder");
}

async function main() {
  const config = await requestJson("/api/customer-service/channels/douyin/config", {
    method: "PATCH",
    body: JSON.stringify({
      mode: "webhook",
      enabled: true,
      storeId: "douyin_orchid",
      accountLabel: "adapter-regression",
      secret: webhookSecret,
    }),
  });
  assert(config.status === 200, "douyin adapter config should save");
  assert(config.body.channel?.status === "configured", "configured adapter should be ready");
  assert(config.body.channel?.config?.secret === "<configured>", "adapter secret should be redacted");
  assertNoSecretLeak(config.body, "config response must not leak webhook secret");

  const channels = await requestJson("/api/customer-service/channels");
  assert(channels.status === 200, "channels endpoint should still work after config save");
  assertNoSecretLeak(channels.body, "channels response must not leak webhook secret");

  const test = await requestJson("/api/customer-service/channels/douyin/test", {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert(test.status === 200, "configured adapter test should pass");
  assert(test.body.result?.code === "CUSTOMER_SERVICE_CHANNEL_CONFIG_READY", "adapter test should report local ready");

  const mode = await requestJson("/api/customer-service/stores/douyin_orchid/ai", {
    method: "PATCH",
    body: JSON.stringify({ aiMode: "auto", aiOn: true }),
  });
  assert(mode.status === 200, "douyin store should switch to auto mode for adapter regression");

  const externalMessageId = `webhook_msg_${Date.now()}`;
  const rawPayload = JSON.stringify({
    eventType: "message.received",
    storeId: "douyin_orchid",
    externalConversationId: "webhook_thread_regression",
    externalCustomerId: "webhook_customer_regression",
    externalMessageId,
    customerName: "Webhook Customer",
    text: "Where is my order?",
  });

  const rejected = await requestJson("/api/customer-service/webhooks/douyin", {
    method: "POST",
    headers: { "x-lamboo-signature": "bad-signature" },
    body: rawPayload,
  });
  assert(rejected.status === 401, "bad webhook signature should be rejected");
  assert(rejected.body.code === "CUSTOMER_SERVICE_WEBHOOK_SIGNATURE_INVALID", "bad webhook should return signature code");

  const accepted = await requestJson("/api/customer-service/webhooks/douyin", {
    method: "POST",
    headers: { "x-lamboo-signature": sign(rawPayload) },
    body: rawPayload,
  });
  assert(accepted.status === 202, "valid webhook should be accepted");
  assert(accepted.body.result?.messages?.length >= 1, "valid webhook should persist at least the customer message");
  assert(accepted.body.result?.decision?.action, "valid webhook should include an AI routing decision");
  assert(accepted.body.result?.customerService?.channels?.some((channel) => (
    channel.platform === "douyin" && channel.config?.secret === "<configured>"
  )), "webhook response should keep redacted channel config");
  assertNoSecretLeak(accepted.body, "webhook response must not leak webhook secret");

  const duplicate = await requestJson("/api/customer-service/webhooks/douyin", {
    method: "POST",
    headers: { "x-lamboo-signature": sign(rawPayload) },
    body: rawPayload,
  });
  assert(duplicate.status === 200, "duplicate webhook should be idempotent");
  assert(duplicate.body.result?.duplicate === true, "duplicate webhook should be flagged");
  assertNoSecretLeak(duplicate.body, "duplicate webhook response must not leak webhook secret");

  console.log(JSON.stringify({
    ok: true,
    platform: "douyin",
    configStatus: config.body.channel.status,
    adapterTest: test.body.result.code,
    webhookStatus: accepted.status,
    duplicate: duplicate.body.result.duplicate,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
