const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createWorkflowWorkspaceOutbox,
  createWorkflowWorkspaceOutboxDispatcher,
} = require("../packages/workflow-outbox");
const { workflowWorkspaceContentHash } = require("../packages/workflow-postgres");

function makeDirectory(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `lamboo-${label}-`));
}

function createFakeMirror(initial = []) {
  const workspaces = new Map(initial.map((workspace) => [workspace.accountId, { ...workspace }]));
  const published = [];
  let failNextSave = false;
  return {
    workspaces,
    published,
    failOnce() {
      failNextSave = true;
    },
    async loadAccountWorkspace({ accountId }) {
      return { workspace: workspaces.get(accountId) || null };
    },
    async saveAccountWorkspace(input) {
      if (failNextSave) {
        failNextSave = false;
        const error = new Error("temporary database outage");
        error.code = "ECONNRESET";
        throw error;
      }
      const current = workspaces.get(input.accountId) || null;
      const actualRevision = current?.revision || 0;
      if (Number(input.expectedRevision || 0) !== actualRevision) {
        const error = new Error("stale workspace revision");
        error.code = "WORKFLOW_WORKSPACE_REVISION_CONFLICT";
        error.expectedRevision = Number(input.expectedRevision || 0);
        error.actualRevision = actualRevision;
        throw error;
      }
      const contentHash = workflowWorkspaceContentHash(input.data);
      const changed = !current || current.contentHash !== contentHash;
      const workspace = {
        accountId: input.accountId,
        revision: changed ? actualRevision + 1 : actualRevision,
        contentHash,
        sourceInstanceId: input.sourceInstanceId,
        reason: input.reason,
        changed,
        data: input.data,
      };
      workspaces.set(input.accountId, workspace);
      return { workspace };
    },
    async publishWorkspaceUpdate(event) {
      published.push(event);
      return { published: true };
    },
  };
}

function put(outbox, input = {}) {
  const data = input.data || { accountControl: { account: { accountId: input.accountId } }, marker: input.marker };
  return outbox.put({
    accountId: input.accountId,
    sourceInstanceId: input.sourceInstanceId || "instance-a",
    expectedRevision: input.expectedRevision ?? 0,
    reason: input.reason || "regression",
    contentHash: workflowWorkspaceContentHash(data),
    data,
  });
}

async function run() {
  const directories = [];
  try {
    const primitiveDirectory = makeDirectory("workflow-outbox-primitives");
    directories.push(primitiveDirectory);
    let currentTime = new Date("2026-07-13T00:00:00.000Z");
    const primitive = createWorkflowWorkspaceOutbox({ directory: primitiveDirectory, clock: () => currentTime });
    const first = put(primitive, { accountId: "acct-a", marker: "first" });
    currentTime = new Date("2026-07-13T00:00:01.000Z");
    const replacement = put(primitive, { accountId: "acct-a", marker: "replacement" });
    assert.equal(first.key, replacement.key, "one writer/account pair must use one coalescing outbox slot");
    assert.notEqual(first.operationId, replacement.operationId);
    assert.equal(primitive.acknowledge(first), false, "an older commit must not delete a newer intent");
    assert.equal(primitive.readByKey(replacement.key).data.marker, "replacement");
    const retry = primitive.markFailure(replacement, Object.assign(new Error("offline"), { code: "ECONNRESET" }));
    assert.equal(retry.status, "retry");
    assert.equal(retry.attempts, 1);
    const rebased = primitive.rebase(retry, 7);
    assert.equal(rebased.expectedRevision, 7);
    assert.equal(rebased.status, "pending");
    assert.equal(primitive.acknowledge(rebased), true);
    assert.equal(primitive.health().pendingCount, 0);
    assert.equal(Object.prototype.hasOwnProperty.call(primitive.health(), "directory"), false, "health must not disclose host paths");

    const claimDirectory = makeDirectory("workflow-outbox-claims");
    directories.push(claimDirectory);
    const claimOutbox = createWorkflowWorkspaceOutbox({ directory: claimDirectory, claimTtlMs: 5000 });
    const claimIntent = put(claimOutbox, { accountId: "acct-claim", marker: "claimed" });
    const claimed = claimOutbox.claim(claimIntent, "replica-a");
    assert(claimed?.filePath.endsWith(".claim"), "the first replica must atomically claim the intent");
    assert.equal(claimOutbox.claim(claimIntent, "replica-b"), null, "a second replica must not claim the same intent");
    assert.equal(claimOutbox.health().inFlightCount, 1);
    const staleTime = new Date(Date.now() - 10000);
    fs.utimesSync(claimed.filePath, staleTime, staleTime);
    assert.equal(claimOutbox.list().length, 1, "a stale claim must return to the durable queue after a crashed dispatcher");
    assert.equal(claimOutbox.health().inFlightCount, 0);

    const commitDirectory = makeDirectory("workflow-outbox-commit");
    directories.push(commitDirectory);
    const revisions = new Map();
    const mirror = createFakeMirror();
    const outbox = createWorkflowWorkspaceOutbox({ directory: commitDirectory });
    const dispatcher = createWorkflowWorkspaceOutboxDispatcher({
      outbox,
      mirror,
      retryDelayMs: 60000,
      onRevision: (accountId, revision) => revisions.set(accountId, revision),
    });
    const created = put(outbox, { accountId: "acct-created", marker: "v1" });
    const createdResult = await dispatcher.commit(created);
    assert.equal(createdResult.status, "committed");
    assert.equal(mirror.workspaces.get("acct-created").revision, 1);
    assert.equal(revisions.get("acct-created"), 1);
    assert.equal(outbox.list().length, 0);

    const duplicate = put(outbox, { accountId: "acct-created", marker: "v1", expectedRevision: 0 });
    const duplicateResult = await dispatcher.commit(duplicate);
    assert.equal(duplicateResult.status, "already_committed");
    assert.equal(mirror.workspaces.get("acct-created").revision, 1, "idempotent replay must not increment revision");

    const staleSameWriter = put(outbox, { accountId: "acct-created", marker: "v2", expectedRevision: 0 });
    const rebasedResult = await dispatcher.commit(staleSameWriter);
    assert.equal(rebasedResult.status, "committed");
    assert.equal(mirror.workspaces.get("acct-created").revision, 2, "same-writer coalesced writes must rebase safely");

    const externalData = { accountControl: { account: { accountId: "acct-conflict" } }, marker: "external" };
    mirror.workspaces.set("acct-conflict", {
      accountId: "acct-conflict",
      revision: 1,
      sourceInstanceId: "instance-b",
      contentHash: workflowWorkspaceContentHash(externalData),
      data: externalData,
    });
    const conflicting = put(outbox, { accountId: "acct-conflict", marker: "local", expectedRevision: 0 });
    const conflictResult = await dispatcher.commit(conflicting);
    assert.equal(conflictResult.status, "conflict");
    assert.equal(outbox.readByKey(conflicting.key).status, "conflict", "external conflicts must remain durable for operators");
    assert.equal(mirror.workspaces.get("acct-conflict").data.marker, "external");

    const transient = put(outbox, { accountId: "acct-retry", marker: "retry" });
    mirror.failOnce();
    await assert.rejects(dispatcher.commit(transient), /temporary database outage/);
    const retryIntent = outbox.readByKey(transient.key);
    assert.equal(retryIntent.status, "retry");
    const retryResult = await dispatcher.commit(retryIntent);
    assert.equal(retryResult.status, "committed");
    assert.equal(outbox.readByKey(transient.key), null);
    await dispatcher.close({ timeoutMs: 1000 });

    const sharedDirectory = makeDirectory("workflow-outbox-multi-replica");
    directories.push(sharedDirectory);
    const sharedMirror = createFakeMirror();
    const sharedOutboxA = createWorkflowWorkspaceOutbox({ directory: sharedDirectory });
    const sharedOutboxB = createWorkflowWorkspaceOutbox({ directory: sharedDirectory });
    const sharedDispatcherA = createWorkflowWorkspaceOutboxDispatcher({
      outbox: sharedOutboxA,
      mirror: sharedMirror,
      dispatcherId: "replica-a",
    });
    const sharedDispatcherB = createWorkflowWorkspaceOutboxDispatcher({
      outbox: sharedOutboxB,
      mirror: sharedMirror,
      dispatcherId: "replica-b",
    });
    const sharedIntent = put(sharedOutboxA, { accountId: "acct-multi-replica", marker: "once" });
    const sharedResults = await Promise.all([
      sharedDispatcherA.commit(sharedIntent),
      sharedDispatcherB.commit(sharedIntent),
    ]);
    assert.deepEqual(
      sharedResults.map((result) => result.status).sort(),
      ["claimed_or_superseded", "committed"],
      "exactly one replica must commit a shared durable intent",
    );
    assert.equal(sharedMirror.workspaces.get("acct-multi-replica").revision, 1);
    assert.equal(sharedOutboxA.health().pendingCount, 0);
    await sharedDispatcherA.close({ timeoutMs: 1000 });
    await sharedDispatcherB.close({ timeoutMs: 1000 });

    const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    const putIndex = serverSource.indexOf("outboxIntent = workflowWorkspaceOutbox.put");
    const localWriteIndex = serverSource.indexOf("writeJsonAtomicSync(DATA_FILE", putIndex);
    assert(putIndex >= 0 && localWriteIndex > putIndex, "durable intent must be written before the compatibility JSON");
    assert.match(serverSource, /data:\s*protectedWorkspace/);
    const replayIndex = serverSource.indexOf("workflowWorkspaceOutboxDispatcher.replay()");
    const restoreIndex = serverSource.indexOf("restoreWorkflowPostgresAuthority(startupData)", replayIndex);
    assert(replayIndex >= 0 && restoreIndex > replayIndex, "startup must replay before Postgres authority restores the local projection");
    const rootPutIndex = serverSource.indexOf("rootControlOutboxIntent = workflowRootControlOutbox.put");
    const rootLocalWriteIndex = serverSource.indexOf("writeJsonAtomicSync(DATA_FILE", rootPutIndex);
    assert(rootPutIndex >= 0 && rootLocalWriteIndex > rootPutIndex, "root control intent must be durable before the compatibility JSON");
    const rootReplayIndex = serverSource.indexOf("workflowRootControlOutboxDispatcher.replay()");
    const rootRestoreIndex = serverSource.indexOf("restoreWorkflowRootControlAuthority(startupData)", rootReplayIndex);
    const accountRestoreIndex = serverSource.indexOf("restoreWorkflowPostgresAuthority(startupData)", rootRestoreIndex);
    assert(rootReplayIndex >= 0 && rootRestoreIndex > rootReplayIndex, "root control replay must precede root authority restore");
    assert(accountRestoreIndex > rootRestoreIndex, "root control authority must restore before account workspaces");
    assert.match(serverSource, /GET" && pathname === "\/api\/admin\/workflow-conflicts"/);
    assert.match(serverSource, /workflowConflictResolveMatch = pathname\.match/);
    assert.match(serverSource, /api\\\/admin\\\/workflow-conflicts/);
    assert.match(serverSource, /\["keep_database", "apply_local"\]/);
    const conflictSummarySource = serverSource.slice(
      serverSource.indexOf("function workflowConflictSummary"),
      serverSource.indexOf("function listWorkflowConflicts"),
    );
    assert.doesNotMatch(conflictSummarySource, /data\s*:/, "conflict summaries must not disclose workspace or root payloads");

    const adminSource = fs.readFileSync(path.join(__dirname, "..", "public", "admin.js"), "utf8");
    assert.match(adminSource, /保留数据库版本/);
    assert.match(adminSource, /应用本地版本/);
    assert.match(adminSource, /resolve-workflow-conflict/);

    console.log("workflow outbox regression passed", {
      idempotentReplay: true,
      sameWriterRebase: true,
      externalConflictRetained: true,
      transientRetry: true,
      crossReplicaClaim: true,
      writeAheadOrder: true,
      rootControlWriteAheadOrder: true,
      operatorConflictResolution: true,
    });
  } finally {
    for (const directory of directories) fs.rmSync(directory, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
