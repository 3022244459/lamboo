#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-knowledge-governance-"));
process.env.LAMBOO_DATA_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_STATE_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_DATA_FILE = path.join(tempRoot, "workflow-data.json");
process.env.WORKFLOW_POSTGRES_URL = "";
process.env.CLOUD_CONTROL_PLANE_URL = "";
process.env.AI_PROVIDER = "mock";

const {
  applyKnowledgeRetentionPolicy,
  assertKnowledgeSafeToPersist,
  assertKnowledgeWorkspaceAccess,
  governKnowledgeDocument,
  recordKnowledgeMutation,
} = require("../packages/knowledge-governance");

try {
  const runtime = require("../server");
  const data = {
    accountControl: {
      account: { accountId: "account_a", email: "owner-a@lamboo.test" },
      subscription: { plan: "enterprise", status: "active" },
      usage: { monthlyTokensUsed: 0, events: [] },
      devices: [],
    },
    knowledgeDocuments: [],
    knowledgeDocumentVersions: [],
    knowledgeAuditEvents: [],
    customerService: { emptyWorkspace: true },
  };

  const versionOne = governKnowledgeDocument({
    id: "knowledge_refund",
    title: "退款政策",
    content: "退款申请需要订单号并由人工审核。",
    status: "active",
  }, {
    accountId: "account_a",
    actorId: "owner-a@lamboo.test",
    version: 1,
  });
  recordKnowledgeMutation(data, versionOne, { action: "create", accountId: "account_a", actorId: versionOne.updatedBy });
  const versionTwo = governKnowledgeDocument({
    ...versionOne,
    content: "退款申请需要订单号、付款凭证并由人工审核。",
  }, {
    accountId: "account_a",
    actorId: "owner-a@lamboo.test",
    version: 2,
  });
  recordKnowledgeMutation(data, versionTwo, { action: "update", accountId: "account_a", actorId: versionTwo.updatedBy });
  data.knowledgeDocuments.push(versionTwo);

  const foreignDocument = governKnowledgeDocument({
    id: "knowledge_foreign",
    title: "另一个租户的退款政策",
    content: "该内容不得被 account_a 检索。",
  }, { accountId: "account_b", actorId: "owner-b", version: 1 });
  data.knowledgeDocuments.push(foreignDocument);

  assert.equal(data.knowledgeDocumentVersions.length, 2);
  assert.deepEqual(data.knowledgeDocumentVersions.map((entry) => entry.version), [2, 1]);
  assert.notEqual(data.knowledgeDocumentVersions[0].contentHash, data.knowledgeDocumentVersions[1].contentHash);
  assert.equal(data.knowledgeAuditEvents.length, 2);
  assert.throws(
    () => assertKnowledgeWorkspaceAccess(foreignDocument, "account_a"),
    (error) => error.code === "KNOWLEDGE_WORKSPACE_ACCESS_DENIED",
  );

  const retentionData = {
    knowledgeDocumentVersions: [
      { id: "old-v1", documentId: "doc-old", version: 1, contentHash: "hash-v1", createdAt: "2024-01-01T00:00:00.000Z", snapshot: { content: "expired private snapshot" } },
      { id: "old-v2", documentId: "doc-old", version: 2, contentHash: "hash-v2", createdAt: "2024-02-01T00:00:00.000Z", snapshot: { content: "latest baseline" } },
      { id: "recent-v1", documentId: "doc-recent", version: 1, contentHash: "hash-recent", createdAt: "2026-07-20T00:00:00.000Z", snapshot: { content: "recent" } },
    ],
    knowledgeAuditEvents: [
      { id: "audit-old", documentId: "doc-old", version: 1, contentHash: "hash-v1", action: "create", createdAt: "2024-01-01T00:00:00.000Z" },
      { id: "audit-recent", documentId: "doc-recent", version: 1, contentHash: "hash-recent", action: "create", createdAt: "2026-07-20T00:00:00.000Z" },
    ],
  };
  const retention = applyKnowledgeRetentionPolicy(retentionData, {
    appliedAt: "2026-08-02T00:00:00.000Z",
    versionRetentionDays: 30,
    auditRetentionDays: 90,
  });
  assert.deepEqual(retentionData.knowledgeDocumentVersions.map((entry) => entry.id).sort(), ["old-v2", "recent-v1"]);
  assert.deepEqual(retentionData.knowledgeAuditEvents.map((entry) => entry.id), ["audit-recent"]);
  assert.equal(retention.lastPurgedVersionCount, 1);
  assert.equal(retention.lastPurgedAuditCount, 1);
  assert.equal(retention.retainedLatestDocumentCount, 2);
  assert.match(retention.purgeEvidenceDigest, /^[a-f0-9]{64}$/);
  const syntheticRawCredential = ["api", "_key = ", "s", "k-", "secret-value-", "1234567890"].join("");
  assert.throws(
    () => assertKnowledgeSafeToPersist({ content: syntheticRawCredential }),
    (error) => error.code === "KNOWLEDGE_SECRET_MATERIAL_REJECTED",
  );

  const results = runtime.searchKnowledge(data, "退款需要什么？", "refund", 5);
  assert.equal(results.length, 1);
  assert.equal(results[0].id, "knowledge_refund");
  const clientState = runtime.buildClientState(data);
  assert.equal(Object.prototype.hasOwnProperty.call(clientState, "knowledgeDocumentVersions"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(clientState, "knowledgeAuditEvents"), false);
  assert.equal(clientState.knowledgeGovernance.versionCount, 2);
  assert.equal(clientState.knowledgeGovernance.recentAuditEvents.length, 2);
  assert.equal(clientState.knowledgeDocuments.some((document) => document.id === "knowledge_foreign"), false);

  console.log(JSON.stringify({
    ok: true,
    versionCount: data.knowledgeDocumentVersions.length,
    auditCount: data.knowledgeAuditEvents.length,
    foreignWorkspaceFiltered: true,
    rawSecretRejected: true,
    expiredSnapshotsPurged: true,
    latestVersionRetained: true,
    retentionEvidenceRecorded: true,
  }, null, 2));
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
