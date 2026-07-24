"use strict";

const crypto = require("crypto");

function normalizedHeaders(headers = {}) {
  return Object.fromEntries(
    Object.entries(headers || {}).map(([key, value]) => [String(key).toLowerCase(), String(value)]),
  );
}

function response(statusCode, payload) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  };
}

function safeEqualHex(left = "", right = "") {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  return crypto.timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

exports.handler = async function handler(event, context) {
  const request = JSON.parse(Buffer.isBuffer(event) ? event.toString("utf8") : String(event || "{}"));
  const headers = normalizedHeaders(request.headers);
  const timestamp = headers["x-lamboo-timestamp"] || "";
  const nonce = headers["x-lamboo-nonce"] || "";
  const suppliedSignature = String(headers["x-lamboo-signature"] || "").replace(/^sha256=/i, "");
  const signingSecret = String(process.env.LAMBOO_WEBHOOK_SIGNING_SECRET || "");
  let body = String(request.body || "");
  if (request.isBase64Encoded === true) body = Buffer.from(body, "base64").toString("utf8");

  if (!signingSecret || !timestamp || !nonce || !suppliedSignature) {
    return response(401, { accepted: false, code: "WEBHOOK_AUTH_REQUIRED" });
  }
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(ageSeconds) || ageSeconds > 300) {
    return response(401, { accepted: false, code: "WEBHOOK_TIMESTAMP_EXPIRED" });
  }
  const expectedSignature = crypto
    .createHmac("sha256", signingSecret)
    .update(`${timestamp}.${nonce}.${body}`)
    .digest("hex");
  if (!safeEqualHex(suppliedSignature, expectedSignature)) {
    return response(401, { accepted: false, code: "WEBHOOK_SIGNATURE_INVALID" });
  }

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return response(400, { accepted: false, code: "WEBHOOK_JSON_REQUIRED" });
  }
  if (payload.schemaVersion !== "lamboo-enterprise-event.v1" || payload.syntheticTest !== true) {
    return response(422, { accepted: false, code: "COMPETITION_TEST_EVENT_REQUIRED" });
  }

  return response(200, {
    accepted: true,
    requestId: context?.requestId || context?.request_id || crypto.randomUUID(),
    eventType: payload.eventType,
    syntheticTest: true,
  });
};
