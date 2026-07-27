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
  console.log(JSON.stringify({
    ok: true,
    checks: {
      freshWorkspaceIsBlank: true,
      knowledgeHasNoMojibake: true,
      customerServiceHasNoMojibake: true,
      evaluationCasesHaveNoMojibake: true,
    },
  }, null, 2));
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
