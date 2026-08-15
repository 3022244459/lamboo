"use strict";

const crypto = require("node:crypto");

const PROVIDER_OPERATION_EVIDENCE_PROTOCOL = "lamboo.provider-operation-evidence.v1";
const PROVIDER_RECONCILIATION_PROTOCOL = "lamboo.provider-operation-reconciliation.v1";

function text(value = "") {
  return String(value ?? "").trim();
}

function normalizeId(value = "") {
  return text(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function valueAtPath(value, fieldPath = "") {
  return String(fieldPath || "").split(".").filter(Boolean).reduce((current, key) => {
    if (current === undefined || current === null) return undefined;
    return current[key];
  }, value);
}

function firstValueAtPaths(value, paths = []) {
  for (const path of paths) {
    const found = valueAtPath(value, path);
    if (found !== undefined && found !== null && text(found)) return { path, value: text(found) };
  }
  return { path: "", value: "" };
}

function stableDigest(value = "") {
  return crypto.createHash("sha256").update(text(value)).digest("hex");
}

const RECEIPT_PATHS = Object.freeze([
  "providerReceiptId",
  "provider_receipt_id",
  "receiptId",
  "requestId",
  "request_id",
  "message.id",
  "issue.node_id",
  "issue.id",
  "design.design.id",
  "design.id",
  "event.id",
  "deployment.id",
  "response.requestId",
  "response.request_id",
  "response.id",
]);

const RESOURCE_URL_PATHS = Object.freeze([
  "providerResourceUrl",
  "resourceUrl",
  "message.webViewLink",
  "issue.html_url",
  "design.design.urls.edit_url",
  "design.design.urls.view_url",
  "design.urls.edit_url",
  "event.htmlLink",
  "deployment.url",
  "response.url",
]);

const PROVIDER_RECONCILIATION_STRATEGIES = Object.freeze({
  gmail: Object.freeze({ send_message: "gmail_message_id_lookup", send_email: "gmail_message_id_lookup" }),
  google_workspace: Object.freeze({
    send_message: "gmail_message_id_lookup",
    send_email: "gmail_message_id_lookup",
    create_calendar_event: "google_calendar_private_property_lookup",
    delete_calendar_event: "google_calendar_event_absence_lookup",
  }),
  github: Object.freeze({ create_issue: "github_issue_marker_lookup" }),
  google_calendar: Object.freeze({
    create_event: "google_calendar_private_property_lookup",
    delete_event: "google_calendar_event_absence_lookup",
  }),
});

function extractProviderOperationEvidence(output = {}) {
  const receipt = firstValueAtPaths(output, RECEIPT_PATHS);
  const resource = firstValueAtPaths(output, RESOURCE_URL_PATHS);
  return {
    providerReceiptId: receipt.value,
    providerReceiptSource: receipt.path,
    providerResourceUrl: resource.value,
    providerResourceUrlSource: resource.path,
  };
}

function providerReceiptMissingError({ skillId = "", action = "", idempotencyKey = "" } = {}) {
  const error = new Error(`Provider ${skillId || "operation"}/${action || "write"} returned success without a traceable provider receipt.`);
  error.code = "PROVIDER_WRITE_RECEIPT_MISSING";
  error.statusCode = 502;
  error.sideEffectMayHaveOccurred = true;
  error.reconciliationRequired = true;
  error.output = {
    protocol: PROVIDER_OPERATION_EVIDENCE_PROTOCOL,
    skillId: normalizeId(skillId),
    action: normalizeId(action),
    idempotencyKeyDigest: idempotencyKey ? stableDigest(idempotencyKey) : "",
    code: error.code,
    sideEffectMayHaveOccurred: true,
    reconciliationRequired: true,
  };
  return error;
}

function normalizeProviderOperationResult({
  output = {},
  skillId = "",
  action = "",
  effect = "read",
  idempotencyKey = "",
} = {}) {
  if (!output || typeof output !== "object" || Array.isArray(output)) return output;
  const normalizedEffect = normalizeId(effect || "read");
  const write = ["write", "payment", "destructive"].includes(normalizedEffect);
  const evidence = extractProviderOperationEvidence(output);
  if (write && !evidence.providerReceiptId) {
    throw providerReceiptMissingError({ skillId, action, idempotencyKey });
  }
  return {
    ...output,
    protocol: output.protocol || PROVIDER_OPERATION_EVIDENCE_PROTOCOL,
    externalProviderContacted: true,
    providerOperation: {
      skillId: normalizeId(skillId),
      action: normalizeId(action || "execute"),
      effect: normalizedEffect,
    },
    ...(write ? {
      providerReceiptId: evidence.providerReceiptId,
      providerReceiptSource: evidence.providerReceiptSource,
      providerResourceUrl: evidence.providerResourceUrl,
      providerReceiptVerified: true,
      idempotencyKeyDigest: idempotencyKey ? stableDigest(idempotencyKey) : "",
    } : {}),
  };
}

function reconciliationStrategyFor(skillId = "", action = "") {
  return PROVIDER_RECONCILIATION_STRATEGIES[normalizeId(skillId)]?.[normalizeId(action)] || "manual_provider_review";
}

function buildProviderReconciliationPlan({ toolRun = {}, receipt = {} } = {}) {
  const invocation = toolRun.invocation || receipt.invocation || {};
  const skillId = normalizeId(
    invocation.toolId
    || toolRun.input?.skillId
    || toolRun.input?.payload?.skillId
    || toolRun.output?.providerOperation?.skillId,
  );
  const action = normalizeId(
    invocation.action
    || toolRun.input?.payload?.action
    || toolRun.output?.providerOperation?.action,
  );
  const receiptStatus = normalizeId(receipt.status);
  const strategy = reconciliationStrategyFor(skillId, action);
  const required = ["pending", "unknown"].includes(receiptStatus) || receipt.reconciliationRequired === true;
  return {
    protocol: PROVIDER_RECONCILIATION_PROTOCOL,
    status: required ? "required" : "not_required",
    required,
    skillId,
    action,
    strategy,
    automatic: strategy !== "manual_provider_review",
    receiptId: text(receipt.receiptId),
    idempotencyKeyDigest: text(receipt.idempotencyKeyDigest),
    retryAllowed: receiptStatus === "failed" && receipt.retryPermitted === true,
    rule: "Never retry an unknown external write until provider reconciliation proves the first attempt absent.",
  };
}

module.exports = {
  PROVIDER_OPERATION_EVIDENCE_PROTOCOL,
  PROVIDER_RECONCILIATION_PROTOCOL,
  PROVIDER_RECONCILIATION_STRATEGIES,
  buildProviderReconciliationPlan,
  extractProviderOperationEvidence,
  normalizeProviderOperationResult,
  providerReceiptMissingError,
  reconciliationStrategyFor,
};
