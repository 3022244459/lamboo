const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  createWorkflowPostgresMirror,
  workflowWorkspaceContentHash,
  workflowPostgresDatabaseUrl,
  workflowPostgresTableNames,
} = require("../packages/workflow-postgres");
const {
  createWorkflowWorkspaceOutbox,
  createWorkflowWorkspaceOutboxDispatcher,
} = require("../packages/workflow-outbox");

const enabled = String(process.env.RUN_WORKFLOW_POSTGRES_INTEGRATION || "").trim() === "1";
const connectionString = workflowPostgresDatabaseUrl(process.env);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function integrationEnv(prefix) {
  return {
    ...process.env,
    WORKFLOW_POSTGRES_SYNC: "1",
    WORKFLOW_POSTGRES_TABLE_PREFIX: prefix,
  };
}

async function runCrashWorker(prefix) {
  const mirror = createWorkflowPostgresMirror({ env: integrationEnv(prefix) });
  const identity = {
    accountId: "acct_recovery_drill",
    missionId: "mission_recovery_drill",
    executionId: "execution_recovery_drill",
  };
  const lease = await mirror.acquireExecutionLease({
    ...identity,
    ownerId: "drill_crashed_executor",
    ttlMs: 15000,
    graphVersion: "work-package-execution.v2",
  });
  assert.equal(lease.acquired, true);
  await mirror.appendExecutionTransition({
    ...identity,
    leaseToken: lease.leaseToken,
    workPackage: { id: "research", stageKey: "research", dependsOn: [] },
    run: { workPackageId: "research", status: "done", attempts: 1 },
    status: "done",
    artifact: { id: "artifact_research", generatedFiles: [{ relativePath: "research.md", bytes: 32 }] },
    acceptanceReport: { status: "accepted", passed: true, score: 100, failed: [] },
  });
  fs.writeSync(1, JSON.stringify({ leaseToken: lease.leaseToken }));
  process.exit(73);
}

function runOutboxCrashWorker(outboxDirectory) {
  const outbox = createWorkflowWorkspaceOutbox({ directory: outboxDirectory });
  const data = {
    accountControl: {
      account: { accountId: "acct_outbox_recovery_drill", email: "outbox-recovery@example.com" },
      subscription: { plan: "free", status: "active", monthlyTokens: 50000, seats: 1 },
    },
    recoveryMarker: "durable-before-postgres",
  };
  const intent = outbox.put({
    accountId: "acct_outbox_recovery_drill",
    sourceInstanceId: "crashed_outbox_writer",
    expectedRevision: 0,
    reason: "integration-process-kill",
    contentHash: workflowWorkspaceContentHash(data),
    data,
  });
  fs.writeSync(1, JSON.stringify({ operationId: intent.operationId }));
  process.kill(process.pid, "SIGKILL");
}

async function dropDrillTables(prefix) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString });
  const tables = Object.values(workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: prefix }));
  try {
    for (const table of tables.reverse()) {
      await pool.query(`DROP TABLE IF EXISTS ${table}`);
    }
  } finally {
    await pool.end();
  }
}

async function runIntegration() {
  assert(connectionString, "A workflow/customer-service Postgres URL is required for the integration drill.");
  const prefix = `lamboo_drill_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const env = integrationEnv(prefix);
  const mirrorA = createWorkflowPostgresMirror({ env });
  const mirrorB = createWorkflowPostgresMirror({ env });
  const outboxDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-postgres-outbox-drill-"));
  let unsubscribe = null;
  try {
    const [schemaHealthA, schemaHealthB] = await Promise.all([mirrorA.health(), mirrorB.health()]);
    assert.equal(schemaHealthA.enabled, true);
    assert.equal(schemaHealthB.enabled, true);

    const workspaceA = {
      accountControl: {
        account: { accountId: "acct_workspace_a", email: "a@example.com", displayName: "Workspace A" },
        subscription: { plan: "free", status: "active", monthlyTokens: 50000, seats: 1 },
      },
      profile: { ownerName: "Owner A" },
      customerService: {
        channels: [{ id: "shared_channel", platform: "wecom", enabled: true, config: { token: "must-not-leak" } }],
        messages: [{ id: "shared_message", conversationId: "conversation_a", text: "message a" }],
      },
      knowledgeDocuments: [{ id: "shared_document", title: "Account A document" }],
    };
    const firstWorkspaceWrite = await mirrorA.saveAccountWorkspace({
      accountId: "acct_workspace_a",
      data: workspaceA,
      expectedRevision: 0,
      reason: "integration-create",
      sourceInstanceId: "mirror_a",
    });
    assert.equal(firstWorkspaceWrite.workspace.revision, 1);
    await assert.rejects(
      mirrorB.saveAccountWorkspace({
        accountId: "acct_workspace_a",
        data: { ...workspaceA, profile: { ownerName: "stale writer" } },
        expectedRevision: 0,
        reason: "integration-stale-write",
      }),
      (error) => error.code === "WORKFLOW_WORKSPACE_REVISION_CONFLICT" && error.actualRevision === 1,
      "a stale replica must not overwrite a newer account workspace revision",
    );
    const loadedBySecondReplica = await mirrorB.loadAccountWorkspace({ accountId: "acct_workspace_a" });
    assert.equal(loadedBySecondReplica.workspace.revision, 1);
    assert.equal(loadedBySecondReplica.workspace.data.profile.ownerName, "Owner A");
    const secondWorkspaceWrite = await mirrorB.saveAccountWorkspace({
      accountId: "acct_workspace_a",
      data: { ...workspaceA, profile: { ownerName: "Owner A updated" } },
      expectedRevision: 1,
      reason: "integration-update",
      sourceInstanceId: "mirror_b",
    });
    assert.equal(secondWorkspaceWrite.workspace.revision, 2);
    await mirrorA.saveAccountWorkspace({
      accountId: "acct_workspace_b",
      data: {
        accountControl: {
          account: { accountId: "acct_workspace_b", email: "b@example.com", displayName: "Workspace B" },
          subscription: { plan: "free", status: "active", monthlyTokens: 50000, seats: 1 },
        },
        customerService: {
          channels: [{ id: "shared_channel", platform: "wecom", enabled: false }],
          messages: [{ id: "shared_message", conversationId: "conversation_b", text: "message b" }],
        },
        knowledgeDocuments: [{ id: "shared_document", title: "Account B document" }],
      },
      expectedRevision: 0,
      reason: "integration-isolation",
      sourceInstanceId: "mirror_a",
    });
    const workspaceList = await mirrorB.listAccountWorkspaces();
    assert.equal(workspaceList.workspaces.length, 2);
    assert.deepEqual(workspaceList.workspaces.map((row) => row.accountId), ["acct_workspace_a", "acct_workspace_b"]);

    const rootControlData = {
      accountControl: {
        account: { accountId: "acct_root_owner", email: "root@example.com", displayName: "Root Owner" },
        subscription: { plan: "business", status: "active", monthlyTokens: 6000000, seats: 3 },
      },
      adminControl: {
        users: [{
          accountId: "acct_root_owner",
          email: "root@example.com",
          displayName: "Root Owner",
          status: "active",
          plan: "business",
          subscriptionStatus: "active",
          monthlyTokens: 6000000,
        }],
        auditEvents: [{ id: "root_audit_1", accountId: "acct_root_owner", actor: "system", action: "root_drill" }],
      },
      billing: { orders: [] },
      costControl: { weeklyBudgetCny: 500 },
      modelGateway: { provider: "deepseek", model: "deepseek-v4-pro" },
    };
    const firstRootWrite = await mirrorA.saveRootControlState({
      scopeKey: "primary",
      data: rootControlData,
      expectedRevision: 0,
      reason: "integration-root-create",
      sourceInstanceId: "mirror_a",
    });
    assert.equal(firstRootWrite.state.revision, 1);
    const loadedRoot = await mirrorB.loadRootControlState({ scopeKey: "primary" });
    assert.equal(loadedRoot.state.revision, 1);
    assert.equal(loadedRoot.state.data.modelGateway.model, "deepseek-v4-pro");
    const unchangedRoot = await mirrorB.saveRootControlState({
      scopeKey: "primary",
      data: rootControlData,
      expectedRevision: 1,
      reason: "integration-root-idempotent",
      sourceInstanceId: "mirror_b",
    });
    assert.equal(unchangedRoot.state.revision, 1, "an identical root state must not create a new revision");
    assert.equal(unchangedRoot.state.changed, false);
    await assert.rejects(
      mirrorB.saveRootControlState({
        scopeKey: "primary",
        data: { ...rootControlData, costControl: { weeklyBudgetCny: 999 } },
        expectedRevision: 0,
        reason: "integration-root-stale-write",
        sourceInstanceId: "mirror_b",
      }),
      (error) => error.code === "WORKFLOW_ROOT_CONTROL_REVISION_CONFLICT" && error.actualRevision === 1,
      "a stale root control writer must not overwrite the database authority",
    );

    const outboxCrash = spawnSync(process.execPath, [__filename, "--outbox-crash-worker", outboxDirectory], {
      env,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(outboxCrash.signal, "SIGKILL", `outbox crash worker must be killed after fsync: ${outboxCrash.stderr || outboxCrash.stdout}`);
    assert(JSON.parse(outboxCrash.stdout || "{}").operationId, "outbox crash worker did not persist an operation");
    const recoveryOutbox = createWorkflowWorkspaceOutbox({ directory: outboxDirectory });
    assert.equal(recoveryOutbox.health().pendingCount, 1, "the killed process must leave one durable intent");
    const recoveryDispatcher = createWorkflowWorkspaceOutboxDispatcher({ outbox: recoveryOutbox, mirror: mirrorA });
    const outboxReplay = await recoveryDispatcher.replay();
    assert.equal(outboxReplay.committed, 1);
    const recoveredWorkspace = await mirrorB.loadAccountWorkspace({ accountId: "acct_outbox_recovery_drill" });
    assert.equal(recoveredWorkspace.workspace.revision, 1);
    assert.equal(recoveredWorkspace.workspace.data.recoveryMarker, "durable-before-postgres");
    assert.equal(recoveryOutbox.health().pendingCount, 0);
    assert.equal((await recoveryDispatcher.replay()).total, 0, "restarting replay must be idempotent");
    await recoveryDispatcher.close({ timeoutMs: 1000 });

    const { Pool: IsolationPool } = require("pg");
    const isolationPool = new IsolationPool({ connectionString });
    const isolationTables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: prefix });
    try {
      const channelRows = await isolationPool.query(
        `SELECT account_id, COUNT(*)::int AS count FROM ${isolationTables.channelConfigs} GROUP BY account_id ORDER BY account_id`,
      );
      assert.deepEqual(channelRows.rows, [
        { account_id: "acct_workspace_a", count: 1 },
        { account_id: "acct_workspace_b", count: 1 },
      ]);
      const leakedSecrets = await isolationPool.query(
        `SELECT COUNT(*)::int AS count FROM ${isolationTables.accountWorkspaces} WHERE data::text LIKE '%must-not-leak%'`,
      );
      assert.equal(leakedSecrets.rows[0].count, 0, "workspace authority must store secret references instead of plaintext secrets");
    } finally {
      await isolationPool.end();
    }

    const child = spawnSync(process.execPath, [__filename, "--crash-worker", prefix], {
      env,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(child.status, 73, `crash worker must exit abruptly after durable writes: ${child.stderr || child.stdout}`);
    const childResult = JSON.parse(child.stdout || "{}");
    assert(childResult.leaseToken, "crash worker did not return its fenced lease token");

    const received = [];
    unsubscribe = await mirrorB.subscribeWorkspaceUpdates((event) => received.push(event));
    await mirrorA.publishWorkspaceUpdate({
      accountId: "acct_recovery_drill",
      revision: "revision_1",
      reason: "cross-instance-integration",
      sourceInstanceId: "drill_publisher",
    });
    const notificationDeadline = Date.now() + 5000;
    while (!received.length && Date.now() < notificationDeadline) await sleep(25);
    assert.equal(received.length, 1, "a second Postgres connection must receive the workspace notification");
    assert.equal(received[0].accountId, "acct_recovery_drill");
    assert.equal(Object.prototype.hasOwnProperty.call(received[0], "data"), false, "notifications must not carry workspace payloads");

    const { Pool } = require("pg");
    const pool = new Pool({ connectionString });
    const tables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: prefix });
    try {
      await pool.query(
        `UPDATE ${tables.executionRuns}
         SET lease_expires_at=NOW() - INTERVAL '1 second', heartbeat_at=NOW() - INTERVAL '20 seconds'
         WHERE account_id=$1 AND execution_id=$2`,
        ["acct_recovery_drill", "execution_recovery_drill"],
      );
    } finally {
      await pool.end();
    }

    const identity = {
      accountId: "acct_recovery_drill",
      missionId: "mission_recovery_drill",
      executionId: "execution_recovery_drill",
    };
    const health = await mirrorB.executionHealth({
      accountId: identity.accountId,
      thresholds: { heartbeatWarnMs: 1000, heartbeatCriticalMs: 10000, eventLagWarnMs: 60000, eventLagCriticalMs: 120000 },
    });
    assert.equal(health.status, "critical");
    assert.equal(health.metrics.recoverableCount, 1);

    const recoverable = await mirrorB.listRecoverableExecutions({ accountId: identity.accountId });
    assert.equal(recoverable.executions.length, 1);
    const takeover = await mirrorB.acquireExecutionLease({ ...identity, ownerId: "drill_recovery_executor", ttlMs: 15000 });
    assert.equal(takeover.acquired, true);
    await assert.rejects(
      mirrorA.appendExecutionTransition({ ...identity, leaseToken: childResult.leaseToken, workPackageId: "publish", status: "running" }),
      (error) => error.code === "WORKFLOW_EXECUTION_LEASE_LOST",
    );

    const projectionBefore = await mirrorB.loadExecutionProjection(identity);
    assert.equal(projectionBefore.workPackages.length, 1);
    assert.equal(projectionBefore.workPackages[0].work_package_id, "research");
    assert.equal(projectionBefore.workPackages[0].status, "done");
    await mirrorB.appendExecutionTransition({
      ...identity,
      leaseToken: takeover.leaseToken,
      workPackage: { id: "publish", stageKey: "craft", dependsOn: ["research"] },
      run: { workPackageId: "publish", status: "done", attempts: 1 },
      status: "done",
      artifact: { id: "artifact_publish", generatedFiles: [{ relativePath: "delivery.md", bytes: 64 }] },
      acceptanceReport: { status: "accepted", passed: true, score: 100, failed: [] },
    });
    await mirrorB.completeExecutionLease({ ...identity, leaseToken: takeover.leaseToken, status: "completed" });
    const projectionAfter = await mirrorB.loadExecutionProjection(identity);
    assert.deepEqual(
      projectionAfter.workPackages.map((row) => row.work_package_id).sort(),
      ["publish", "research"],
      "recovery must preserve the accepted package and execute only the unfinished package",
    );
    const healthy = await mirrorB.executionHealth({ accountId: identity.accountId });
    assert.equal(healthy.status, "healthy");
    console.log(JSON.stringify({
      ok: true,
      prefix,
      notificationChannel: mirrorB.notificationChannel,
      recoveredExecution: identity.executionId,
      preservedPackages: ["research"],
      resumedPackages: ["publish"],
      workspaceAuthority: { revisions: [1, 2], isolatedAccounts: 2, staleWriteRejected: true },
      rootControlAuthority: { revision: 1, staleWriteRejected: true, idempotent: true },
      outboxRecovery: { processKilled: true, replayed: 1, revision: 1, idempotent: true },
    }));
  } finally {
    if (unsubscribe) await unsubscribe().catch(() => {});
    await mirrorA.close().catch(() => {});
    await mirrorB.close().catch(() => {});
    await dropDrillTables(prefix).catch((error) => console.warn("Failed to drop isolated workflow drill tables", error.message));
    fs.rmSync(outboxDirectory, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--outbox-crash-worker") {
  runOutboxCrashWorker(process.argv[3]);
} else if (process.argv[2] === "--crash-worker") {
  runCrashWorker(process.argv[3]).catch((error) => {
    console.error(error.stack || error.message || error);
    process.exit(1);
  });
} else if (!enabled) {
  console.log("Workflow Postgres integration drill skipped. Set RUN_WORKFLOW_POSTGRES_INTEGRATION=1 to run it against an isolated table prefix.");
} else {
  runIntegration().catch((error) => {
    console.error(error.stack || error.message || error);
    process.exitCode = 1;
  });
}
