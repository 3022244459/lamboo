"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createFileReceiptStore, ensureMissionWorkspace } = require("../packages/durable-execution-kernel");
const { buildProviderReconciliationPlan, normalizeProviderOperationResult } = require("../packages/provider-operation-runtime");
const { executeToolWithPolicy } = require("../packages/universal-agent-runtime");

async function run() {
  const gmail = normalizeProviderOperationResult({
    output: { result: "gmail_message_sent", message: { id: "gmail-provider-id" } },
    skillId: "gmail",
    action: "send_message",
    effect: "write",
    idempotencyKey: "gmail-operation",
  });
  assert.equal(gmail.providerReceiptId, "gmail-provider-id");
  assert.equal(gmail.providerReceiptSource, "message.id");
  assert.equal(gmail.externalProviderContacted, true);

  const github = normalizeProviderOperationResult({
    output: { result: "github_issue_created", issue: { id: 101, node_id: "issue-node-id", html_url: "https://github.test/issues/1" } },
    skillId: "github",
    action: "create_issue",
    effect: "write",
    idempotencyKey: "github-operation",
  });
  assert.equal(github.providerReceiptId, "issue-node-id");
  assert.equal(github.providerResourceUrl, "https://github.test/issues/1");

  const calendarDeletion = normalizeProviderOperationResult({
    output: { result: "google_calendar_event_deleted", event: { id: "calendar-event-id", status: "cancelled", deleted: true } },
    skillId: "google_calendar",
    action: "delete_event",
    effect: "write",
    idempotencyKey: "calendar-delete-operation",
  });
  assert.equal(calendarDeletion.providerReceiptId, "calendar-event-id");
  assert.equal(calendarDeletion.providerReceiptSource, "event.id");
  assert.equal(calendarDeletion.providerReceiptVerified, true);
  assert.equal(
    buildProviderReconciliationPlan({
      toolRun: {
        input: { skillId: "google_calendar", payload: { action: "delete_event" } },
        invocation: { toolId: "google_calendar", action: "delete_event" },
      },
    }).strategy,
    "google_calendar_event_absence_lookup",
  );

  assert.throws(
    () => normalizeProviderOperationResult({
      output: { result: "provider_claimed_success" },
      skillId: "enterprise_webhook_connector",
      action: "emit",
      effect: "write",
      idempotencyKey: "missing-receipt-operation",
    }),
    (error) => error?.code === "PROVIDER_WRITE_RECEIPT_MISSING"
      && error?.sideEffectMayHaveOccurred === true
      && error?.reconciliationRequired === true,
  );

  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-provider-operation-"));
  try {
    const workspace = ensureMissionWorkspace({
      rootDir: temporaryRoot,
      missionId: "mission_provider_operation",
      executionId: "execution_provider_operation",
      accountId: "account_provider_operation",
    });
    const receiptStore = createFileReceiptStore(workspace);
    const execution = await executeToolWithPolicy({
      descriptor: { id: "enterprise_webhook_connector", effect: "write", idempotent: true },
      input: { missionId: "mission_provider_operation", action: "emit", idempotencyKey: "ambiguous-write" },
      tenant: { accountId: "account_provider_operation", workspaceId: "workspace_provider_operation", organizationId: "organization_provider_operation" },
      receiptStore,
      maxAttempts: 1,
      execute: async () => normalizeProviderOperationResult({
        output: { result: "provider_claimed_success" },
        skillId: "enterprise_webhook_connector",
        action: "emit",
        effect: "write",
        idempotencyKey: "ambiguous-write",
      }),
    });
    assert.equal(execution.status, "blocked");
    assert.equal(execution.contract.reconciliationRequired, true);
    const unknownReceipt = receiptStore.read("ambiguous-write");
    assert.equal(unknownReceipt.status, "unknown");
    assert.equal(unknownReceipt.reconciliationRequired, true);

    const plan = buildProviderReconciliationPlan({
      toolRun: { input: { skillId: "gmail", payload: { action: "send_message" } }, invocation: { ...unknownReceipt.invocation, toolId: "gmail", action: "send_message" } },
      receipt: { ...unknownReceipt, invocation: { ...unknownReceipt.invocation, toolId: "gmail", action: "send_message" } },
    });
    assert.equal(plan.required, true);
    assert.equal(plan.strategy, "gmail_message_id_lookup");
    assert.equal(plan.retryAllowed, false);

    const confirmed = receiptStore.reconcile("ambiguous-write", {
      status: "confirmed",
      providerReceiptId: "provider-confirmed-id",
      output: { result: "provider_reconciled", providerReceiptId: "provider-confirmed-id" },
    });
    assert.equal(confirmed.status, "completed");
    assert.equal(confirmed.providerReceiptId, "provider-confirmed-id");
    assert.equal(confirmed.reconciliationRequired, false);
    assert.equal(confirmed.retryPermitted, false);

    receiptStore.begin({
      protocol: "lamboo.tool-invocation.v1",
      idempotencyKey: "confirmed-absent-write",
      toolId: "gmail",
      action: "send_message",
      tenant: { accountId: "account_provider_operation" },
    });
    const absent = receiptStore.reconcile("confirmed-absent-write", { status: "absent", evidence: "provider confirmed no operation" });
    assert.equal(absent.status, "failed");
    assert.equal(absent.retryPermitted, true);
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }

  console.log("provider operation runtime regression passed");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
