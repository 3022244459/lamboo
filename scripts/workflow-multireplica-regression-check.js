const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const compose = read("docker-compose.server.yml");
const caddy = read("deploy/lamboo/Caddyfile");
const server = read("server.js");
const postgres = read("packages/workflow-postgres/index.js");
const outbox = read("packages/workflow-outbox/index.js");
const admin = read("public/admin.js");

assert.match(compose, /^\s{2}app:\s*$/m, "the primary app service must remain addressable as app");
assert.match(compose, /^\s{2}app-replica:\s*$/m, "a second app replica must be declared");
assert.match(compose, /lamboo_app_primary_runtime:\/app\/runtime-state/);
assert.match(compose, /lamboo_app_replica_runtime:\/app\/runtime-state/);
assert.match(compose, /WORKFLOW_EXECUTOR_INSTANCE_ID:\s*app-primary/);
assert.match(compose, /WORKFLOW_EXECUTOR_INSTANCE_ID:\s*app-replica/);
assert.equal(
  (compose.match(/\.\/data:\/app\/data/g) || []).length,
  2,
  "both replicas must share durable user data while keeping runtime projections private",
);
assert.doesNotMatch(
  compose,
  /\.\/data:\/app\/runtime-state/,
  "replicas must never share workflow-data.json through the durable data mount",
);
assert.equal(
  (compose.match(/\/api\/health\/ready/g) || []).length >= 2,
  true,
  "each app replica must have a readiness probe",
);
assert.equal(
  (compose.match(/lamboo-app-cluster/g) || []).length,
  2,
  "both app replicas must register the shared service-discovery alias",
);

assert.match(caddy, /dynamic\s+a\s+lamboo-app-cluster\s+4179/);
assert.match(caddy, /lb_policy\s+cookie\s+lamboo_backend/);
assert.match(caddy, /lb_retries\s+2/);
assert.match(caddy, /refresh\s+2s/);
assert.match(caddy, /lb_try_duration\s+5s/);
assert.match(caddy, /fail_duration\s+30s/);
assert.match(caddy, /max_fails\s+1/);
assert.equal(
  (caddy.match(/import lamboo_backend/g) || []).length,
  4,
  "all public hosts must use the same HA backend policy",
);

assert.match(server, /LAMBOO_RUNTIME_STATE_DIR/);
assert.match(server, /LAMBOO_RUNTIME_DATA_FILE/);
assert.match(server, /\/api\/health\/live/);
assert.match(server, /\/api\/health\/ready/);
assert.match(server, /X-Lamboo-Instance/);
assert.match(server, /!customerServicePersistence\.enabled \|\| customerServicePersistenceReady/);
assert.match(server, /async function ensureCustomerServicePersistenceReady\(\)/);
assert.match(
  server,
  /startupData = loadData\(\);\s*await ensureCustomerServicePersistenceReady\(\);\s*if \(workflowPostgresMirror\.enabled\)/,
  "customer service persistence must become ready before an app replica starts listening",
);
assert.match(server, /heartbeatWorkflowRuntimeInstance/);
assert.match(server, /markRuntimeInstanceDraining/);

assert.match(postgres, /runtimeInstances:\s*"runtime_instances"/);
assert.match(postgres, /async function readiness\(/);
assert.match(postgres, /async function heartbeatRuntimeInstance\(/);
assert.match(postgres, /async function markRuntimeInstanceDraining\(/);
assert.match(postgres, /async function listRuntimeInstances\(/);

assert.match(outbox, /function reclaimStaleClaims\(/);
assert.match(outbox, /function claim\(intent, claimerId\)/);
assert.match(outbox, /fs\.renameSync\(current\.filePath, claimPath\)/);
assert.match(outbox, /claimed_or_superseded/);
assert.match(outbox, /inFlightCount/);

assert.match(admin, /runtime-instance-row/);
assert.match(admin, /heartbeatAgeMs/);

console.log(JSON.stringify({
  ok: true,
  replicas: ["app-primary", "app-replica"],
  privateRuntimeState: true,
  sharedOutboxClaiming: true,
  stickyHealthCheckedProxy: true,
  runtimeRegistry: true,
}));
