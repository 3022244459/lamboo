const crypto = require("crypto");

const baseUrl = process.env.LAMBOO_BASE_URL || "http://127.0.0.1:4179";
const corpId = "ww_lamboo_regression";
const token = `wecom-token-${Date.now()}`;
const encodingAesKey = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
const openKfid = "kf_lamboo_regression";
let storeId = "";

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

async function requestText(pathname, options = {}) {
  const response = await fetch(baseUrl + pathname, options);
  return {
    status: response.status,
    body: await response.text(),
  };
}

function sha1Signature(values) {
  return crypto.createHash("sha1").update(values.map(String).sort().join("")).digest("hex");
}

function encryptWecomXml(xml) {
  const key = Buffer.from(`${encodingAesKey}=`, "base64");
  const length = Buffer.alloc(4);
  const xmlBuffer = Buffer.from(xml, "utf8");
  length.writeUInt32BE(xmlBuffer.length, 0);
  const plain = Buffer.concat([
    crypto.randomBytes(16),
    length,
    xmlBuffer,
    Buffer.from(corpId, "utf8"),
  ]);
  const cipher = crypto.createCipheriv("aes-256-cbc", key, key.subarray(0, 16));
  return Buffer.concat([cipher.update(plain), cipher.final()]).toString("base64");
}

function callbackPath(encrypted, nonce = "nonce-regression", signatureOverride = "") {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signatureOverride || sha1Signature([token, timestamp, nonce, encrypted]);
  return `/api/customer-service/wecom/callback?storeId=${encodeURIComponent(storeId)}&msg_signature=${signature}&timestamp=${timestamp}&nonce=${nonce}`;
}

async function ensureWecomStore() {
  const state = await requestJson("/api/customer-service/state");
  assert(state.status === 200, "customer service state should be readable before setup");
  const stores = Array.isArray(state.body.customerService?.stores) ? state.body.customerService.stores : [];
  const existing = stores.find((store) => store.platform === "wechat");
  if (existing?.id) {
    storeId = existing.id;
    return existing;
  }

  const created = await requestJson("/api/customer-service/stores", {
    method: "POST",
    body: JSON.stringify({
      platform: "wechat",
      platformName: "Enterprise WeChat",
      name: "WeCom regression store",
      externalStoreId: "wechat_life_regression",
      aiMode: "auto",
      aiOn: true,
    }),
  });
  assert(created.status === 201, "wechat regression store should be created when missing");
  storeId = created.body.store?.id || "";
  assert(storeId, "wechat regression store id should exist");
  return created.body.store;
}

async function main() {
  await ensureWecomStore();

  const config = await requestJson("/api/customer-service/channels/wechat/config", {
    method: "PATCH",
    body: JSON.stringify({
      mode: "wecom_callback",
      enabled: true,
      storeId,
      corpId,
      token,
      encodingAesKey,
      openKfid,
      accountLabel: "WeCom regression service",
    }),
  });
  assert(config.status === 200, "wechat callback config should save");
  assert(config.body.channel?.status === "configured", "wechat callback channel should be configured");

  const test = await requestJson("/api/customer-service/channels/wechat/test", {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert(test.status === 200, "wechat callback local test should pass");
  assert(test.body.result?.code === "WECOM_CALLBACK_CONFIG_READY", "wechat callback test should report native callback ready");

  const invalidEncrypted = encryptWecomXml("<xml><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[bad signature probe]]></Content></xml>");
  const invalid = await requestText(callbackPath(invalidEncrypted, "bad-signature-nonce", "0".repeat(40)), {
    method: "POST",
    headers: { "Content-Type": "text/xml" },
    body: `<xml><ToUserName><![CDATA[${corpId}]]></ToUserName><Encrypt><![CDATA[${invalidEncrypted}]]></Encrypt></xml>`,
  });
  assert(invalid.status === 401, "wechat callback should reject invalid signature");
  const failedState = await requestJson("/api/customer-service/state");
  const failedChannel = (failedState.body.customerService?.channels || []).find((channel) => channel.platform === "wechat");
  assert(failedChannel?.lastCallbackFailureCode === "WECOM_CALLBACK_SIGNATURE_INVALID", "wechat invalid signature should be visible in channel diagnostics");

  const echoPlain = "lamboo-wecom-url-verify";
  const encryptedEcho = encryptWecomXml(echoPlain);
  const verify = await requestText(`${callbackPath(encryptedEcho, "verify-nonce")}&echostr=${encodeURIComponent(encryptedEcho)}`);
  assert(verify.status === 200, "wechat callback GET verification should pass");
  assert(verify.body === echoPlain, "wechat callback GET should return decrypted echostr");

  const messageId = `wecom_msg_${Date.now()}`;
  const messageXml = [
    "<xml>",
    `<ToUserName><![CDATA[${corpId}]]></ToUserName>`,
    "<FromUserName><![CDATA[external_customer_regression]]></FromUserName>",
    `<CreateTime>${Math.floor(Date.now() / 1000)}</CreateTime>`,
    "<MsgType><![CDATA[text]]></MsgType>",
    "<Content><![CDATA[hello, I want to ask about returns]]></Content>",
    `<MsgId>${messageId}</MsgId>`,
    `<OpenKfId><![CDATA[${openKfid}]]></OpenKfId>`,
    "</xml>",
  ].join("");
  const encryptedMessage = encryptWecomXml(messageXml);
  const accepted = await requestText(callbackPath(encryptedMessage, "message-nonce"), {
    method: "POST",
    headers: { "Content-Type": "text/xml" },
    body: `<xml><ToUserName><![CDATA[${corpId}]]></ToUserName><Encrypt><![CDATA[${encryptedMessage}]]></Encrypt></xml>`,
  });
  assert(accepted.status === 200, "wechat callback POST should return success for official platform");
  assert(accepted.body === "success", "wechat callback POST should return success text");

  const state = await requestJson("/api/customer-service/state");
  assert(state.status === 200, "customer service state should be readable after callback");
  const serialized = JSON.stringify(state.body);
  assert(serialized.includes(messageId), "decrypted wechat message should be persisted in customer service state");
  assert(serialized.includes("hello, I want to ask about returns"), "decrypted wechat content should be persisted");
  assert(!serialized.includes(token), "wechat callback token must not leak to client state");
  assert(!serialized.includes(encodingAesKey), "wechat encoding AES key must not leak to client state");
  const channel = (state.body.customerService?.channels || []).find((item) => item.platform === "wechat");
  assert(!channel?.lastCallbackFailureAt, "successful wechat callback should clear previous failure diagnostics");

  console.log(JSON.stringify({
    ok: true,
    platform: "wechat",
    mode: "wecom_callback",
    storeId,
    verification: verify.status,
    post: accepted.body,
    messageId,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
