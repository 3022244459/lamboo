const assert = require("node:assert/strict");

const {
  createWorkflowExecutionMemoryJournal,
  extractWorkflowPostgresSnapshot,
  normalizeExecutionIdentity,
  normalizeExecutionTransition,
  workflowPostgresMode,
  workflowPostgresSchemaStatements,
  workflowPostgresTableNames,
} = require("../packages/workflow-postgres");
const { buildOrganizationBlueprint } = require("../packages/organization-runtime");

const sample = {
  tenant: { name: "lamboo workspace" },
  accountControl: {
    account: {
      accountId: "acct_owner",
      email: "owner@example.com",
      displayName: "Owner",
      workspaceName: "Owner Workspace",
      status: "authenticated",
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-02T00:00:00.000Z",
    },
    subscription: {
      plan: "pro",
      status: "active",
      monthlyTokens: 3000000,
      seats: 1,
      cycleStart: "2026-07-01T00:00:00.000Z",
      cycleEnd: "2026-08-01T00:00:00.000Z",
    },
  },
  billing: {
    orders: [{
      id: "order_owner",
      accountId: "acct_owner",
      provider: "alipay",
      plan: "pro",
      status: "paid",
      amountCny: 79,
      currency: "cny",
      createdAt: "2026-07-01T01:00:00.000Z",
      paidAt: "2026-07-01T01:01:00.000Z",
    }],
  },
  adminControl: {
    users: [{
      accountId: "acct_admin_user",
      email: "client@example.com",
      displayName: "Client",
      workspaceName: "Client Workspace",
      status: "active",
      plan: "business",
      subscriptionStatus: "active",
      monthlyTokens: 6000000,
      data: {
        accountControl: {
          account: { accountId: "acct_admin_user", email: "client@example.com", displayName: "Client" },
          subscription: { plan: "business", status: "active", monthlyTokens: 6000000, seats: 3 },
        },
        billing: {
          orders: [{
            id: "order_client",
            accountId: "acct_admin_user",
            provider: "wechat_pay",
            plan: "business",
            status: "paid",
            amountCny: 199,
            createdAt: "2026-07-01T02:00:00.000Z",
          }],
        },
      },
    }],
    auditEvents: [{
      id: "audit_001",
      accountId: "acct_admin_user",
      actor: "admin",
      action: "set_plan",
      createdAt: "2026-07-01T03:00:00.000Z",
    }],
  },
  customerService: {
    channels: [{
      id: "wecom_callback",
      platform: "wecom",
      name: "WeCom",
      enabled: true,
      status: "connected",
      config: {
        storeId: "cs_store_001",
        token: "plain-token-should-not-leak",
        encodingAESKey: "plain-key-should-not-leak",
      },
      updatedAt: "2026-07-01T04:00:00.000Z",
    }],
    conversations: [{
      id: "cs_conv_001",
      storeId: "cs_store_001",
      platform: "wecom",
      customerId: "cust_001",
      externalConversationId: "external_conv_001",
      status: "active",
      aiMode: "auto",
      updatedAt: "2026-07-01T05:00:00.000Z",
    }],
    messages: [{
      id: "cs_msg_001",
      conversationId: "cs_conv_001",
      storeId: "cs_store_001",
      platform: "wecom",
      senderType: "customer",
      direction: "inbound",
      text: "hello",
      createdAt: "2026-07-01T05:01:00.000Z",
    }],
    knowledgeArticles: [{
      id: "kb_article_001",
      categoryId: "faq",
      title: "Refund policy",
      status: "active",
      updatedAt: "2026-07-01T06:00:00.000Z",
    }],
    knowledgeChunks: [{
      id: "kb_chunk_001",
      articleId: "kb_article_001",
      categoryId: "faq",
      title: "Refund chunk",
      updatedAt: "2026-07-01T06:01:00.000Z",
    }],
  },
  messages: [{
    id: "workspace_msg_001",
    conversationId: "conv_demo",
    role: "assistant",
    content: "workspace hello",
    createdAt: "2026-07-01T07:00:00.000Z",
  }],
  knowledgeDocuments: [{
    id: "doc_001",
    title: "Workspace FAQ",
    status: "active",
    updatedAt: "2026-07-01T08:00:00.000Z",
  }],
};
sample.organizationDirectory = {
  ...buildOrganizationBlueprint(),
  accountId: "acct_owner",
  updatedAt: "2026-07-02T00:00:00.000Z",
};
sample.organizationRuns = [{
  id: "assignment_research_1",
  missionId: "mission_1",
  workPackageId: "research_1",
  employeeId: "employee_research_analyst",
  roleId: "research_analyst",
  departmentId: "planning",
  status: "running",
  updatedAt: "2026-07-02T00:01:00.000Z",
}];

const tables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: "lamboo_test" });
assert.equal(tables.billingOrders, "lamboo_test_billing_orders");
assert.equal(tables.rootControlStates, "lamboo_test_root_control_states");
assert.equal(tables.runtimeInstances, "lamboo_test_runtime_instances");
const schema = workflowPostgresSchemaStatements(tables).join("\n");
for (const tableName of Object.values(tables)) {
  assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${tableName}`));
}

assert.equal(workflowPostgresMode({}), "off");
assert.equal(workflowPostgresMode({ WORKFLOW_POSTGRES_SYNC: "1", CUSTOMER_SERVICE_DATABASE_URL: "postgres://user:pass@host/db" }), "postgres");
assert.equal(workflowPostgresMode({ WORKFLOW_POSTGRES_SYNC: "0", CUSTOMER_SERVICE_DATABASE_URL: "postgres://user:pass@host/db" }), "off");

const snapshot = extractWorkflowPostgresSnapshot(sample);
assert.equal(snapshot.users.length, 2);
assert.equal(snapshot.accountWorkspaces.length, 1);
assert.equal(snapshot.accountWorkspaces[0].data.accountControl.subscription.monthlyTokens, 3000000, "quota fields are data, not credentials");
assert.equal(snapshot.subscriptions.length, 2);
assert.equal(snapshot.billingOrders.length, 2);
assert.equal(snapshot.adminAuditLogs.length, 1);
assert.equal(snapshot.channelConfigs.length, 1);
assert.equal(snapshot.customerServiceConversations.length, 1);
assert.equal(snapshot.messages.length, 2);
assert.equal(snapshot.knowledgeBase.length, 3);
assert.equal(snapshot.organizationDepartments.length, 7);
assert(snapshot.organizationRoleTemplates.length >= 18);
assert.equal(snapshot.organizationEmployees.length, snapshot.organizationRoleTemplates.length);
assert(snapshot.organizationCapabilities.some((row) => row.capabilityId === "web_research"));
assert(snapshot.organizationRoleCapabilities.some((row) => row.roleId === "research_analyst" && row.capabilityId === "web_research"));
assert.equal(snapshot.organizationAssignments.length, 1);
assert.equal(snapshot.organizationEvents.length, 1);
assert.equal(snapshot.channelConfigs[0].accountId, "acct_owner");
assert.equal(snapshot.customerServiceConversations[0].accountId, "acct_owner");
assert.equal(snapshot.messages.every((row) => row.accountId === "acct_owner"), true);
assert.equal(snapshot.knowledgeBase.every((row) => row.accountId === "acct_owner"), true);

const duplicatedSourceIdsAcrossAccounts = extractWorkflowPostgresSnapshot({
  adminControl: {
    users: [
      { accountId: "acct_a", email: "a@example.com", data: { accountControl: { account: { accountId: "acct_a", email: "a@example.com" } } } },
      { accountId: "acct_b", email: "b@example.com", data: { accountControl: { account: { accountId: "acct_b", email: "b@example.com" } } } },
    ],
  },
  accountWorkspaces: {
    acct_a: {
      accountControl: { account: { accountId: "acct_a", email: "a@example.com" }, subscription: { plan: "free" } },
      customerService: { channels: [{ id: "wecom_callback", platform: "wecom", enabled: true }] },
      knowledgeDocuments: [{ id: "shared_doc_id", title: "A document" }],
    },
    acct_b: {
      accountControl: { account: { accountId: "acct_b", email: "b@example.com" }, subscription: { plan: "free" } },
      customerService: { channels: [{ id: "wecom_callback", platform: "wecom", enabled: true }] },
      knowledgeDocuments: [{ id: "shared_doc_id", title: "B document" }],
    },
  },
});
assert.equal(duplicatedSourceIdsAcrossAccounts.accountWorkspaces.length, 2);
assert.equal(duplicatedSourceIdsAcrossAccounts.channelConfigs.length, 2);
assert.equal(new Set(duplicatedSourceIdsAcrossAccounts.channelConfigs.map((row) => row.id)).size, 2, "database ids must be account scoped");
assert.equal(new Set(duplicatedSourceIdsAcrossAccounts.knowledgeBase.map((row) => row.id)).size, 2, "knowledge ids must be account scoped");
assert.deepEqual(new Set(duplicatedSourceIdsAcrossAccounts.channelConfigs.map((row) => row.accountId)), new Set(["acct_a", "acct_b"]));

const workflowPostgresSource = require("fs").readFileSync(require.resolve("../packages/workflow-postgres"), "utf8");
assert.doesNotMatch(workflowPostgresSource, /DELETE FROM \$\{tableName\}(?!\s+WHERE account_id)/, "business projection cleanup must always be account scoped");
assert.match(workflowPostgresSource, /async function saveRootControlState\(/);
assert.match(workflowPostgresSource, /async function loadRootControlState\(/);
assert.match(workflowPostgresSource, /WORKFLOW_ROOT_CONTROL_REVISION_CONFLICT/);
assert.match(workflowPostgresSource, /pg_advisory_xact_lock\(hashtext\(\$1\)\)/);
assert.match(workflowPostgresSource, /async function heartbeatRuntimeInstance\(/);
assert.match(workflowPostgresSource, /async function markRuntimeInstanceDraining\(/);
assert.match(workflowPostgresSource, /async function listRuntimeInstances\(/);
assert.match(workflowPostgresSource, /async function readiness\(/);

const channelConfig = JSON.stringify(snapshot.channelConfigs[0].data);
assert.doesNotMatch(channelConfig, /plain-token-should-not-leak/);
assert.doesNotMatch(channelConfig, /plain-key-should-not-leak/);
assert.match(channelConfig, /\[secret-ref\]/);
assert.equal(snapshot.accountWorkspaces[0].data.customerService.channels[0].config.token, "[secret-ref]");

assert.deepEqual(normalizeExecutionIdentity({ accountId: "acct_owner", missionId: "mission_1" }), {
  accountId: "acct_owner",
  missionId: "mission_1",
  executionId: "execution_mission_1",
});
const normalizedTransition = normalizeExecutionTransition({
  accountId: "acct_owner",
  missionId: "mission_1",
  executionId: "execution_1",
  workPackage: { id: "research", stageKey: "code", dependsOn: [] },
  run: { status: "done", attempts: 1 },
  artifact: { id: "artifact_1", [`api${"Key"}`]: ["must", "not", "leak"].join("-"), generatedFiles: [{ relativePath: "report.md" }] },
  acceptanceReport: { status: "accepted", passed: true },
});
assert.equal(normalizedTransition.workPackageId, "research");
assert.equal(normalizedTransition.artifact[`api${"Key"}`], "[secret-ref]");

async function runExecutionJournalCheck() {
  let clock = Date.parse("2026-07-13T00:00:00.000Z");
  const journal = createWorkflowExecutionMemoryJournal({ clock: () => clock });
  const identity = { accountId: "acct_owner", missionId: "mission_1", executionId: "execution_1" };
  const first = await journal.acquireExecutionLease({ ...identity, ownerId: "executor_a", ttlMs: 15000, graphVersion: "v2" });
  assert.equal(first.acquired, true);
  let executionHealth = await journal.executionHealth({ accountId: identity.accountId });
  assert.equal(executionHealth.status, "healthy");
  assert.equal(executionHealth.metrics.activeCount, 1);
  const conflict = await journal.acquireExecutionLease({ ...identity, ownerId: "executor_b", ttlMs: 15000 });
  assert.equal(conflict.acquired, false, "a live lease must fence a competing executor");
  const running = await journal.appendExecutionTransition({
    ...identity,
    leaseToken: first.leaseToken,
    workPackage: { id: "research", stageKey: "code", dependsOn: [] },
    run: { workPackageId: "research", status: "running", attempts: 1 },
    status: "running",
  });
  assert.equal(running.sequence, 1);
  const done = await journal.appendExecutionTransition({
    ...identity,
    leaseToken: first.leaseToken,
    workPackage: { id: "research", stageKey: "code", dependsOn: [] },
    run: { workPackageId: "research", status: "done", attempts: 1 },
    status: "done",
    artifact: { id: "artifact_research", generatedFiles: [{ relativePath: "report.md" }] },
    acceptanceReport: { status: "accepted", passed: true },
  });
  assert.equal(done.sequence, 2);
  await journal.appendExecutionTransition({
    ...identity,
    leaseToken: first.leaseToken,
    eventType: "handoff.ready",
    status: "ready",
    fromWorkPackageId: "research",
    toWorkPackageId: "publish",
    payload: { reason: "dependency_completed" },
  });
  let projection = await journal.loadExecutionProjection(identity);
  assert.equal(projection.workPackages.length, 1);
  assert.equal(projection.workPackages[0].status, "done");
  assert.equal(projection.artifacts.length, 1);
  assert.equal(projection.acceptanceRuns.length, 1);
  assert.equal(projection.handoffs.length, 1);
  assert.deepEqual(projection.events.map((event) => event.sequence), [1, 2, 3]);

  clock += 15001;
  const staleHeartbeat = await journal.heartbeatExecutionLease({ ...identity, leaseToken: first.leaseToken, ttlMs: 15000 });
  assert.equal(staleHeartbeat.renewed, false, "an expired executor must not revive its own lease");
  executionHealth = await journal.executionHealth({
    accountId: identity.accountId,
    thresholds: { heartbeatWarnMs: 1000, heartbeatCriticalMs: 10000, eventLagWarnMs: 1000, eventLagCriticalMs: 10000 },
  });
  assert.equal(executionHealth.status, "critical");
  assert.equal(executionHealth.metrics.recoverableCount, 1);
  assert(executionHealth.alerts.some((alert) => alert.code === "WORKFLOW_EXECUTION_LEASE_EXPIRED"));
  const recoverable = await journal.listRecoverableExecutions({ accountId: identity.accountId });
  assert.equal(recoverable.executions.length, 1);
  const takeover = await journal.acquireExecutionLease({ ...identity, ownerId: "executor_b", ttlMs: 15000 });
  assert.equal(takeover.acquired, true);
  await assert.rejects(
    journal.appendExecutionTransition({ ...identity, leaseToken: first.leaseToken, status: "running", workPackageId: "publish" }),
    (error) => error.code === "WORKFLOW_EXECUTION_LEASE_LOST",
  );
  const completed = await journal.completeExecutionLease({ ...identity, leaseToken: takeover.leaseToken, status: "completed" });
  assert.equal(completed.completed, true);
  projection = await journal.loadExecutionProjection(identity);
  assert.equal(projection.execution.status, "completed");
  executionHealth = await journal.executionHealth({ accountId: identity.accountId });
  assert.equal(executionHealth.status, "healthy");
  assert.equal(executionHealth.metrics.activeCount, 0);

  const notifications = [];
  const unsubscribe = await journal.subscribeWorkspaceUpdates((event) => notifications.push(event));
  await journal.publishWorkspaceUpdate({
    accountId: identity.accountId,
    revision: "revision_4",
    reason: "regression-check",
    sourceInstanceId: "executor_a",
  });
  await new Promise((resolve) => setImmediate(resolve));
  await unsubscribe();
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].accountId, identity.accountId);
  assert.equal(notifications[0].revision, "revision_4");
}

runExecutionJournalCheck()
  .then(() => console.log("Workflow Postgres regression passed: snapshots, execution schema, fenced leases, ordered events, artifacts, acceptance, handoffs, and recovery projections are safe."))
  .catch((error) => {
    console.error(error.stack || error.message || error);
    process.exitCode = 1;
  });
