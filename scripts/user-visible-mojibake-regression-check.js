#!/usr/bin/env node
"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-mojibake-gate-"));
process.env.LAMBOO_DATA_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_STATE_DIR = tempRoot;
process.env.LAMBOO_RUNTIME_DATA_FILE = path.join(tempRoot, "workflow-data.json");
process.env.WORKFLOW_POSTGRES_URL = "";
process.env.CLOUD_CONTROL_PLANE_URL = "";
process.env.AI_PROVIDER = "mock";

try {
  const runtime = require("../server");
  const rootData = runtime.loadData();
  const accountId = `acct_${crypto.randomBytes(8).toString("hex")}`;
  const email = "fresh-owner@mojibake-gate.test";
  const accountControl = {
    account: {
      status: "authenticated",
      accountId,
      email,
      displayName: "新客户",
      workspaceName: "新客户工作区",
    },
    subscription: { plan: "free", status: "active", monthlyTokens: 50000, seats: 1 },
    usage: { monthlyTokensUsed: 0, events: [] },
    devices: [],
    sessions: [],
  };
  const workspaceResult = runtime.ensureAccountWorkspaceData(rootData, accountId, accountControl, {
    accountId,
    email,
    displayName: "新客户",
    workspaceName: "新客户工作区",
  });
  assert.equal(workspaceResult.created, true);
  const state = runtime.buildClientState(workspaceResult.data);
  const ownerVisibleCriticalState = {
    tenant: state.tenant,
    profile: state.profile,
    knowledgeDocuments: state.knowledgeDocuments,
    customerService: state.customerService,
    evalCases: state.evalCases,
    summary: state.summary,
  };
  assert.equal(
    runtime.userVisibleValueHasMojibake(ownerVisibleCriticalState),
    false,
    "a fresh account must never receive mojibake in owner-visible state",
  );
  assert.deepEqual(state.knowledgeDocuments, []);
  assert.deepEqual(state.customerService.stores, []);
  assert.deepEqual(state.customerService.knowledgeArticles, []);

  const knowledgeFixture = {
    knowledgeDocuments: [
      {
        id: "kb_refund_policy",
        title: "退款与售后政策",
        type: "FAQ",
        tags: ["退款", "售后"],
        question: "开课后还能退款吗？",
        answer: "请提交订单号，由人工按照合同和实际履约情况审核。",
        content: "问题：开课后还能退款吗？\n答案：请提交订单号，由人工按照合同和实际履约情况审核。",
        status: "active",
      },
      {
        id: "kb_invoice_policy",
        title: "企业发票与合同",
        type: "FAQ",
        tags: ["发票", "合同"],
        content: "企业客户可以申请合同与合规发票。",
        status: "active",
      },
    ],
  };
  const refundIntent = runtime.classifyIntent("课程开始后我想申请退款，该怎么办？");
  assert.equal(refundIntent.intent, "refund", "Chinese refund requests must be classified correctly");
  const refundResults = runtime.searchKnowledge(knowledgeFixture, "课程开始后如何退款？", refundIntent, 3);
  assert.equal(refundResults[0]?.id, "kb_refund_policy", "Chinese knowledge search must rank the matching policy first");
  assert.equal(
    runtime.userVisibleValueHasMojibake(refundResults),
    false,
    "knowledge search results must remain free of mojibake",
  );
  console.log(JSON.stringify({
    ok: true,
    checks: {
      freshWorkspaceIsBlank: true,
      knowledgeHasNoMojibake: true,
      chineseKnowledgeSearchWorks: true,
      customerServiceHasNoMojibake: true,
      evaluationCasesHaveNoMojibake: true,
    },
  }, null, 2));
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
