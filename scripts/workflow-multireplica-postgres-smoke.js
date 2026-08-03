const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  createWorkflowPostgresMirror,
  workflowPostgresDatabaseUrl,
  workflowPostgresTableNames,
} = require("../packages/workflow-postgres");

const enabled = String(process.env.RUN_WORKFLOW_MULTIREPLICA_SMOKE || "").trim() === "1";
const connectionString = workflowPostgresDatabaseUrl(process.env);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isolatedEnv(prefix) {
  return {
    ...process.env,
    WORKFLOW_POSTGRES_SYNC: "1",
    WORKFLOW_POSTGRES_TABLE_PREFIX: prefix,
  };
}

function workspace(accountId, marker) {
  return {
    accountControl: {
      account: {
        accountId,
        email: `${accountId}@example.com`,
        displayName: accountId,
      },
      subscription: {
        plan: "free",
        status: "active",
        monthlyTokens: 50000,
        seats: 1,
      },
    },
    marker,
  };
}

function singleWinner(results, conflictCode, label) {
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(fulfilled.length, 1, `${label}: exactly one replica must commit`);
  assert.equal(rejected.length, 1, `${label}: exactly one replica must be fenced`);
  assert.equal(rejected[0].reason?.code, conflictCode, `${label}: loser must receive a revision conflict`);
  return { winner: fulfilled[0].value, loser: rejected[0].reason };
}

async function dropTables(prefix) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString });
  const tables = Object.values(workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: prefix }));
  try {
    for (const table of tables.reverse()) {
      await pool.query(`DROP TABLE IF EXISTS ${table} CASCADE`);
    }
  } finally {
    await pool.end();
  }
}

async function expireLease(prefix, accountId, executionId) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString });
  const tables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: prefix });
  try {
    await pool.query(
      `UPDATE ${tables.executionRuns}
       SET lease_expires_at=NOW() - INTERVAL '1 second', heartbeat_at=NOW() - INTERVAL '20 seconds'
       WHERE account_id=$1 AND execution_id=$2`,
      [accountId, executionId],
    );
  } finally {
    await pool.end();
  }
}

async function expireExecutionSlots(prefix) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString });
  const tables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: prefix });
  try {
    await pool.query(
      `UPDATE ${tables.executionSlots}
       SET lease_expires_at=NOW() - INTERVAL '1 second', heartbeat_at=NOW() - INTERVAL '20 seconds'`,
    );
  } finally {
    await pool.end();
  }
}

async function run() {
  assert(connectionString, "A PostgreSQL URL is required for the multi-replica smoke test.");
  const prefix = `lamboo_ha_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  assert.notEqual(prefix, "lamboo_workflow", "the smoke test must never use production tables");
  const env = isolatedEnv(prefix);
  const mirrorA = createWorkflowPostgresMirror({ env });
  const mirrorB = createWorkflowPostgresMirror({ env });
  let unsubscribe = null;

  try {
    const readiness = await Promise.all([mirrorA.readiness(), mirrorB.readiness()]);
    assert.equal(readiness.every((entry) => entry.ok && entry.enabled), true);

    const rootInitial = await mirrorA.saveRootControlState({
      scopeKey: "primary",
      data: { marker: "initial" },
      expectedRevision: 0,
      sourceInstanceId: "app-primary",
      reason: "ha-smoke-initial",
    });
    assert.equal(rootInitial.state.revision, 1);
    const rootRace = await Promise.allSettled([
      mirrorA.saveRootControlState({
        scopeKey: "primary",
        data: { marker: "root-a" },
        expectedRevision: 1,
        sourceInstanceId: "app-primary",
        reason: "ha-smoke-race-a",
      }),
      mirrorB.saveRootControlState({
        scopeKey: "primary",
        data: { marker: "root-b" },
        expectedRevision: 1,
        sourceInstanceId: "app-replica",
        reason: "ha-smoke-race-b",
      }),
    ]);
    singleWinner(rootRace, "WORKFLOW_ROOT_CONTROL_REVISION_CONFLICT", "root control race");
    const rootAfterRace = await mirrorB.loadRootControlState({ scopeKey: "primary" });
    assert.equal(rootAfterRace.state.revision, 2);
    assert.match(rootAfterRace.state.data.marker, /^root-[ab]$/);
    const rootRebased = await mirrorB.saveRootControlState({
      scopeKey: "primary",
      data: { marker: "root-rebased" },
      expectedRevision: 2,
      sourceInstanceId: "app-replica",
      reason: "ha-smoke-rebase",
    });
    assert.equal(rootRebased.state.revision, 3);

    const accountId = "acct_shared_revision";
    const workspaceInitial = await mirrorA.saveAccountWorkspace({
      accountId,
      data: workspace(accountId, "initial"),
      expectedRevision: 0,
      sourceInstanceId: "app-primary",
      reason: "ha-smoke-initial",
    });
    assert.equal(workspaceInitial.workspace.revision, 1);
    const workspaceRace = await Promise.allSettled([
      mirrorA.saveAccountWorkspace({
        accountId,
        data: workspace(accountId, "workspace-a"),
        expectedRevision: 1,
        sourceInstanceId: "app-primary",
        reason: "ha-smoke-race-a",
      }),
      mirrorB.saveAccountWorkspace({
        accountId,
        data: workspace(accountId, "workspace-b"),
        expectedRevision: 1,
        sourceInstanceId: "app-replica",
        reason: "ha-smoke-race-b",
      }),
    ]);
    singleWinner(workspaceRace, "WORKFLOW_WORKSPACE_REVISION_CONFLICT", "workspace race");
    const workspaceAfterRace = await mirrorB.loadAccountWorkspace({ accountId });
    assert.equal(workspaceAfterRace.workspace.revision, 2);
    assert.match(workspaceAfterRace.workspace.data.marker, /^workspace-[ab]$/);
    const workspaceRebased = await mirrorB.saveAccountWorkspace({
      accountId,
      data: workspace(accountId, "workspace-rebased"),
      expectedRevision: 2,
      sourceInstanceId: "app-replica",
      reason: "ha-smoke-rebase",
    });
    assert.equal(workspaceRebased.workspace.revision, 3);

    const parallelTenants = await Promise.all([
      mirrorA.saveAccountWorkspace({
        accountId: "acct_parallel_a",
        data: workspace("acct_parallel_a", "tenant-a"),
        expectedRevision: 0,
        sourceInstanceId: "app-primary",
        reason: "ha-smoke-parallel-a",
      }),
      mirrorB.saveAccountWorkspace({
        accountId: "acct_parallel_b",
        data: workspace("acct_parallel_b", "tenant-b"),
        expectedRevision: 0,
        sourceInstanceId: "app-replica",
        reason: "ha-smoke-parallel-b",
      }),
    ]);
    assert.deepEqual(parallelTenants.map((result) => result.workspace.revision), [1, 1]);

    const execution = {
      accountId: "acct_lease_race",
      missionId: "mission_lease_race",
      executionId: "execution_lease_race",
    };
    const leaseRace = await Promise.all([
      mirrorA.acquireExecutionLease({ ...execution, ownerId: "app-primary", ttlMs: 15000 }),
      mirrorB.acquireExecutionLease({ ...execution, ownerId: "app-replica", ttlMs: 15000 }),
    ]);
    assert.equal(leaseRace.filter((lease) => lease.acquired).length, 1, "only one executor may own a live execution");
    const firstLease = leaseRace.find((lease) => lease.acquired);
    const firstOwnerMirror = firstLease.ownerId === "app-primary" ? mirrorA : mirrorB;
    const takeoverMirror = firstLease.ownerId === "app-primary" ? mirrorB : mirrorA;
    const takeoverOwner = firstLease.ownerId === "app-primary" ? "app-replica" : "app-primary";
    await expireLease(prefix, execution.accountId, execution.executionId);
    const takeover = await takeoverMirror.acquireExecutionLease({ ...execution, ownerId: takeoverOwner, ttlMs: 15000 });
    assert.equal(takeover.acquired, true, "the standby replica must acquire an expired execution");
    await assert.rejects(
      firstOwnerMirror.appendExecutionTransition({
        ...execution,
        leaseToken: firstLease.leaseToken,
        workPackageId: "stale-writer",
        status: "running",
      }),
      (error) => error.code === "WORKFLOW_EXECUTION_LEASE_LOST",
      "the old executor token must be fenced after takeover",
    );
    await takeoverMirror.completeExecutionLease({ ...execution, leaseToken: takeover.leaseToken, status: "completed" });

    const slotRace = await Promise.all([
      mirrorA.acquireExecutionSlot({
        slotId: "slot-account-a-primary",
        accountId: "acct_slot_a",
        missionId: "mission_slot_a",
        workPackageId: "package_slot_a",
        ownerId: "app-primary",
        globalLimit: 2,
        accountLimit: 1,
        ttlMs: 15000,
      }),
      mirrorB.acquireExecutionSlot({
        slotId: "slot-account-a-replica",
        accountId: "acct_slot_a",
        missionId: "mission_slot_a_other",
        workPackageId: "package_slot_a_other",
        ownerId: "app-replica",
        globalLimit: 2,
        accountLimit: 1,
        ttlMs: 15000,
      }),
    ]);
    assert.equal(slotRace.filter((slot) => slot.acquired).length, 1, "the account quota must be shared across replicas");
    const accountSlot = slotRace.find((slot) => slot.acquired);
    const accountSlotMirror = accountSlot.ownerId === "app-primary" ? mirrorA : mirrorB;
    const accountSlotStandby = accountSlot.ownerId === "app-primary" ? mirrorB : mirrorA;
    const secondAccountSlot = await accountSlotStandby.acquireExecutionSlot({
      slotId: "slot-account-b",
      accountId: "acct_slot_b",
      missionId: "mission_slot_b",
      workPackageId: "package_slot_b",
      ownerId: accountSlot.ownerId === "app-primary" ? "app-replica" : "app-primary",
      globalLimit: 2,
      accountLimit: 1,
      ttlMs: 15000,
    });
    assert.equal(secondAccountSlot.acquired, true);
    const globalQuotaBlocked = await mirrorA.acquireExecutionSlot({
      slotId: "slot-account-c",
      accountId: "acct_slot_c",
      missionId: "mission_slot_c",
      workPackageId: "package_slot_c",
      ownerId: "app-primary",
      globalLimit: 2,
      accountLimit: 1,
      ttlMs: 15000,
    });
    assert.equal(globalQuotaBlocked.acquired, false, "the global quota must be shared across replicas");
    assert.equal(globalQuotaBlocked.globalActiveCount, 2);
    const slotHeartbeat = await accountSlotMirror.heartbeatExecutionSlot({
      slotId: accountSlot.slotId,
      accountId: accountSlot.accountId,
      missionId: accountSlot.missionId,
      workPackageId: accountSlot.workPackageId,
      ownerId: accountSlot.ownerId,
      leaseToken: accountSlot.leaseToken,
      ttlMs: 15000,
    });
    assert.equal(slotHeartbeat.renewed, true);
    const slotRelease = await accountSlotMirror.releaseExecutionSlot({
      slotId: accountSlot.slotId,
      accountId: accountSlot.accountId,
      missionId: accountSlot.missionId,
      workPackageId: accountSlot.workPackageId,
      ownerId: accountSlot.ownerId,
      leaseToken: accountSlot.leaseToken,
    });
    assert.equal(slotRelease.released, true);
    const promotedAccountSlot = await accountSlotStandby.acquireExecutionSlot({
      slotId: "slot-account-a-promoted",
      accountId: "acct_slot_a",
      missionId: "mission_slot_a_promoted",
      workPackageId: "package_slot_a_promoted",
      ownerId: accountSlot.ownerId === "app-primary" ? "app-replica" : "app-primary",
      globalLimit: 2,
      accountLimit: 1,
      ttlMs: 15000,
    });
    assert.equal(promotedAccountSlot.acquired, true);
    await expireExecutionSlots(prefix);
    const recoveredSlots = await mirrorA.executionSlotHealth();
    assert.equal(recoveredSlots.globalActiveCount, 0);
    assert.equal(recoveredSlots.expiredReclaimedCount, 2);

    const notifications = [];
    unsubscribe = await mirrorB.subscribeWorkspaceUpdates((event) => notifications.push(event));
    await mirrorA.publishWorkspaceUpdate({
      accountId,
      revision: "3",
      reason: "ha-smoke-notification",
      sourceInstanceId: "app-primary",
    });
    const deadline = Date.now() + 5000;
    while (!notifications.length && Date.now() < deadline) await sleep(25);
    assert.equal(notifications.length, 1, "the second replica must receive PostgreSQL notifications");
    assert.equal(notifications[0].sourceInstanceId, "app-primary");

    const startedAt = "2026-07-13T00:00:00.000Z";
    await Promise.all([
      mirrorA.heartbeatRuntimeInstance({
        instanceId: "app-primary",
        role: "primary",
        hostname: "primary-host",
        processId: 101,
        startedAt,
        metadata: { smoke: true },
      }),
      mirrorB.heartbeatRuntimeInstance({
        instanceId: "app-replica",
        role: "replica",
        hostname: "replica-host",
        processId: 202,
        startedAt,
        metadata: { smoke: true },
      }),
    ]);
    const activeInstances = await mirrorA.listRuntimeInstances({ staleAfterMs: 30000 });
    assert.equal(activeInstances.instances.length, 2);
    assert.equal(activeInstances.instances.every((instance) => instance.status === "active"), true);
    await mirrorB.markRuntimeInstanceDraining({ instanceId: "app-replica" });
    const drainingInstances = await mirrorA.listRuntimeInstances({ staleAfterMs: 30000 });
    assert.equal(drainingInstances.instances.find((instance) => instance.instanceId === "app-replica")?.status, "draining");

    console.log(JSON.stringify({
      ok: true,
      prefix,
      rootRevisions: [1, 2, 3],
      workspaceRevisions: [1, 2, 3],
      isolatedTenantWrites: 2,
      leaseOwner: firstLease.ownerId,
      takeoverOwner,
      staleExecutorFenced: true,
      distributedSlotQuota: { globalLimit: 2, accountLimit: 1 },
      expiredSlotsReclaimed: 2,
      notificationReceived: true,
      runtimeInstances: ["app-primary:active", "app-replica:draining"],
    }));
  } finally {
    if (unsubscribe) await unsubscribe().catch(() => {});
    await mirrorA.close().catch(() => {});
    await mirrorB.close().catch(() => {});
    await dropTables(prefix).catch((error) => console.warn("Failed to drop isolated HA smoke tables", error.message));
  }
}

if (!enabled) {
  console.log("Workflow multi-replica smoke skipped. Set RUN_WORKFLOW_MULTIREPLICA_SMOKE=1 to use an isolated PostgreSQL table prefix.");
} else {
  run().catch((error) => {
    console.error(error.stack || error.message || error);
    process.exitCode = 1;
  });
}
