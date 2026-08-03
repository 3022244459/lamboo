const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  assertProductionCloudConfig,
  buildRelationalAdminDashboardFromRows,
  buildRelationalAdminSectionFromRows,
  buildRelationalAdminSectionQuery,
  buildRelationalSnapshot,
  cloudControlPlaneTableNames,
  cloudSchemaStatements,
  cloudStorageMode,
  createFileStorage,
  isProductionControlPlane,
} = require("../cloud-control-plane/storage");

async function main() {
  const root = path.resolve(__dirname, "..");
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const appDockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  const dockerfile = fs.readFileSync(path.join(root, "deploy", "control-plane", "Dockerfile"), "utf8");
  const compose = fs.readFileSync(path.join(root, "deploy", "control-plane", "docker-compose.yml"), "utf8");
  const entrypoint = fs.readFileSync(path.join(root, "deploy", "control-plane", "entrypoint.cjs"), "utf8");
  const nginx = fs.readFileSync(path.join(root, "deploy", "control-plane", "nginx.control-plane.conf"), "utf8");
  const envExample = fs.readFileSync(path.join(root, ".env.production.example"), "utf8");
  const dockerignore = fs.readFileSync(path.join(root, ".dockerignore"), "utf8");
  const envAudit = fs.readFileSync(path.join(root, "scripts", "cloud-production-env-audit.cjs"), "utf8");

  assert.equal(packageJson.scripts["check:cloud-env"], "node scripts/cloud-production-env-audit.cjs", "production env audit script should be registered");
  assert.match(packageJson.scripts.build, /cloud-production-env-audit\.cjs/, "build should syntax-check the production env audit");
  assert.match(packageJson.scripts.prebuild, /sync-office-vendors\.js/, "every production build should restore ignored Pixi and Rive runtime assets");
  assert.match(appDockerfile, /npm run build/, "application Docker image should execute the guarded production build");
  assert.match(dockerfile, /entrypoint\.cjs/, "Docker image should start through the production entrypoint");
  assert.match(dockerfile, /HEALTHCHECK/, "Docker image should expose a healthcheck");
  assert.match(entrypoint, /assertProductionCloudConfig\(process\.env\)/, "entrypoint should enforce production config before starting");
  assert.match(entrypoint, /storage\.health\(\)/, "entrypoint should prepare and verify Postgres schema before listening");
  assert.match(entrypoint, /server\.listen\(port,\s*host/, "entrypoint should start the HTTP server after schema preparation");
  assert.match(compose, /POSTGRES_PASSWORD:\s*\$\{POSTGRES_PASSWORD:\?set POSTGRES_PASSWORD\}/, "compose should require explicit Postgres password");
  assert.match(envExample, /POSTGRES_PASSWORD=replace-with-strong-postgres-password/, "production env template should include Postgres password");
  assert.match(nginx, /listen 443 ssl http2/, "Nginx template should terminate HTTPS");
  assert.match(nginx, /proxy_pass http:\/\/lamboo_control_plane/, "Nginx template should proxy to the local control plane");
  assert.match(dockerignore, /uploads/, "Docker build context should exclude uploaded customer files");
  assert.match(dockerignore, /agent-output/, "Docker build context should exclude generated customer outputs");
  assert.match(envAudit, /placeholder_value/, "env audit should detect placeholder values");
  assert.match(envAudit, /https_required/, "env audit should require HTTPS public URLs");

  const tempPath = path.join(__dirname, "..", "data", "cloud-production-storage-test.json");
  fs.rmSync(tempPath, { force: true });

  const fileStorage = createFileStorage({ CLOUD_CONTROL_PLANE_DATA: tempPath });
  await fileStorage.save({ product: "lamboo", users: [{ accountId: "acct_test" }] });
  const loaded = await fileStorage.load();
  assert.equal(loaded.product, "lamboo");
  assert.equal(loaded.users[0].accountId, "acct_test");
  const health = await fileStorage.health();
  assert.equal(health.mode, "file");
  assert.equal(health.ready, true);
  fs.rmSync(tempPath, { force: true });

  assert.equal(cloudStorageMode({}), "file");
  assert.equal(cloudStorageMode({ DATABASE_URL: "postgres://local/test" }), "postgres");
  assert.equal(cloudStorageMode({ CLOUD_CONTROL_PLANE_STORAGE: "file", DATABASE_URL: "postgres://local/test" }), "file");
  assert.equal(isProductionControlPlane({ NODE_ENV: "production" }), true);
  assert.equal(isProductionControlPlane({ CLOUD_CONTROL_PLANE_REQUIRE_PRODUCTION_READY: "1" }), true);

  const tables = cloudControlPlaneTableNames({ CLOUD_CONTROL_PLANE_TABLE_PREFIX: "lamboo_prod" });
  assert.equal(tables.users, "lamboo_prod_users");
  const schema = cloudSchemaStatements(tables).join("\n");
  for (const tableName of [
    tables.state,
    tables.users,
    tables.orders,
    tables.devices,
    tables.modelCalls,
    tables.tokenGrants,
    tables.auditEvents,
    tables.plans,
    tables.costRecords,
    tables.costConfirmations,
    tables.errorLogs,
  ]) {
    assert.ok(schema.includes(`CREATE TABLE IF NOT EXISTS ${tableName}`), `schema should create ${tableName}`);
  }
  assert.match(schema, /JSONB NOT NULL/);

  const snapshot = buildRelationalSnapshot({
    users: [
      {
        accountId: "acct_001",
        email: "owner@example.com",
        displayName: "Owner",
        workspaceName: "Owner Workspace",
        status: "active",
        createdAt: "2026-06-01T00:00:00.000Z",
        updatedAt: "2026-06-02T00:00:00.000Z",
        data: {
          accountControl: {
            account: {
              status: "authenticated",
              accountId: "acct_001",
              email: "owner@example.com",
              displayName: "Owner",
              workspaceName: "Owner Workspace",
            },
            subscription: {
              plan: "pro",
              status: "active",
              monthlyTokens: 3000,
              cycleEnd: "2099-01-01T00:00:00.000Z",
            },
            usage: { monthlyTokensUsed: 900 },
            devices: [{ id: "dev_001", name: "Laptop", platform: "win32", status: "active", boundAt: "2026-06-01T00:00:00.000Z" }],
          },
          billing: { orders: [{ id: "order_001", accountId: "acct_001", provider: "alipay", plan: "pro", amountCny: 79, status: "paid", createdAt: "2026-06-01T01:00:00.000Z" }] },
          modelGateway: { calls: [{ id: "call_001", accountId: "acct_001", provider: "deepseek", model: "deepseek-v4-pro", missionId: "mission_001", tokens: 1200, estimatedCostCny: 0.01, createdAt: "2026-06-01T02:00:00.000Z" }] },
          costControl: {
            records: [{
              id: "cost_001",
              accountId: "acct_001",
              missionId: "mission_001",
              skillId: "remotion_video",
              taskType: "video_generation",
              label: "Product video",
              provider: "deepseek",
              modelTokens: 1200,
              estimatedCostCny: 2.5,
              actualCostCny: 2.2,
              modelCostCny: 0.01,
              taskCostCny: 2.19,
              status: "completed",
              highCost: { required: true, confirmed: true },
              createdAt: "2026-06-01T05:00:00.000Z",
            }],
            confirmations: [{
              id: "confirm_001",
              recordId: "cost_001",
              accountId: "acct_001",
              missionId: "mission_001",
              estimatedCostCny: 2.5,
              createdAt: "2026-06-01T05:01:00.000Z",
            }],
          },
        },
      },
    ],
    adminControl: {
      tokenGrants: [{ id: "grant_001", accountId: "acct_001", tokens: 1000, reason: "manual", createdAt: "2026-06-01T03:00:00.000Z" }],
      auditEvents: [{ id: "audit_001", accountId: "acct_001", actor: "admin", action: "admin_set_plan", createdAt: "2026-06-01T04:00:00.000Z" }],
    },
    cloudAudit: [{ id: "cloud_error_001", status: "failed", error: "SMTP blocked", accountId: "acct_001", missionId: "mission_001", createdAt: "2026-06-01T06:00:00.000Z" }],
  }, { APP_DEVICE_ID: "dev_001" });
  assert.ok(snapshot.plans.length >= 5);
  assert.equal(snapshot.users.length, 1);
  assert.equal(snapshot.users[0].plan, "pro");
  assert.equal(snapshot.users[0].remainingTokens, 2100);
  assert.equal(snapshot.orders[0].status, "paid");
  assert.equal(snapshot.devices[0].id, "dev_001");
  assert.equal(snapshot.modelCalls[0].tokens, 1200);
  assert.equal(snapshot.tokenGrants[0].tokens, 1000);
  assert.equal(snapshot.auditEvents[0].action, "admin_set_plan");
  assert.equal(snapshot.costRecords[0].actualCostCny, 2.2);
  assert.equal(snapshot.costConfirmations[0].recordId, "cost_001");
  assert.equal(snapshot.errorLogs[0].message, "SMTP blocked");

  const relationalQuery = buildRelationalAdminSectionQuery(
    "users",
    { q: "Owner", plan: "pro", page: "2", pageSize: "5" },
    { CLOUD_CONTROL_PLANE_TABLE_PREFIX: "lamboo_prod" },
  );
  assert.equal(relationalQuery.table, "lamboo_prod_users");
  assert.match(relationalQuery.selectSql, /display_name ILIKE \$1/);
  assert.match(relationalQuery.selectSql, /plan = \$2/);
  assert.deepEqual(relationalQuery.countValues, ["%Owner%", "pro"]);
  assert.deepEqual(relationalQuery.selectValues, ["%Owner%", "pro", 5, 5]);

  const relationalSection = buildRelationalAdminSectionFromRows(
    "users",
    [{
      account_id: "acct_001",
      email_masked: "o***@example.com",
      display_name: "Owner",
      workspace_name: "Owner Workspace",
      status: "active",
      plan: "pro",
      subscription_status: "active",
      monthly_tokens: 3000,
      used_tokens: 900,
      remaining_tokens: 2100,
      device_count: 1,
      created_at: "2026-06-01T00:00:00.000Z",
      updated_at: "2026-06-02T00:00:00.000Z",
      data: { email: "owner@example.com" },
    }],
    6,
    { page: "2", pageSize: "5" },
  );
  assert.equal(relationalSection.source, "postgres_relational");
  assert.equal(relationalSection.page, 2);
  assert.equal(relationalSection.totalPages, 2);
  assert.equal(relationalSection.items[0].displayName, "Owner");
  assert.equal(relationalSection.items[0].remainingTokens, 2100);

  const costSectionQuery = buildRelationalAdminSectionQuery(
    "costControl",
    { q: "video", provider: "deepseek", page: "1", pageSize: "10" },
    { CLOUD_CONTROL_PLANE_TABLE_PREFIX: "lamboo_prod" },
  );
  assert.equal(costSectionQuery.table, "lamboo_prod_cost_records");
  assert.match(costSectionQuery.selectSql, /task_type ILIKE \$1/);
  assert.match(costSectionQuery.selectSql, /provider = \$2/);

  const relationalDashboard = buildRelationalAdminDashboardFromRows({
    userStats: { user_count: 1, active_users: 1, banned_users: 0 },
    orderStats: { paid_amount_cny: "79.00", paid_order_count: 1, pending_order_count: 0 },
    modelStats: { model_tokens: "1200", estimated_model_cost_cny: "0.010000" },
    deviceStats: { device_count: 1 },
    planRows: [{ plan: "pro", count: 1 }],
    plans: [{ id: "pro", label: "Pro", monthly_tokens: 3000000, seats: 1, amount_cny: 79, currency: "cny", features: { localRuntime: true } }],
    users: [{
      account_id: "acct_001",
      email_masked: "o***@example.com",
      display_name: "Owner",
      workspace_name: "Owner Workspace",
      status: "active",
      plan: "pro",
      subscription_status: "active",
      monthly_tokens: 3000,
      used_tokens: 900,
      remaining_tokens: 2100,
      device_count: 1,
      paid_amount_cny: 79,
      order_count: 1,
      estimated_model_cost_cny: 0.01,
      model_call_count: 1,
      data: { email: "owner@example.com" },
    }],
    orders: [{
      id: "order_001",
      account_id: "acct_001",
      provider: "alipay",
      plan: "pro",
      amount_cny: 79,
      status: "paid",
      data: { customerEmail: "owner@example.com" },
    }],
    modelCalls: [{ id: "call_001", account_id: "acct_001", provider: "deepseek", model: "deepseek-v4-pro", tokens: 1200, estimated_cost_cny: 0.01 }],
    devices: [{ id: "dev_001", account_id: "acct_001", name: "Laptop", platform: "win32", status: "active" }],
    tokenGrants: [{ id: "grant_001", account_id: "acct_001", tokens: 1000, reason: "manual" }],
    auditEvents: [{ id: "audit_001", account_id: "acct_001", actor: "admin", action: "admin_set_plan" }],
    costStats: { task_cost_cny: 2.2, high_cost_task_count: 1, high_cost_confirmation_count: 1 },
    costRecords: [{ id: "cost_001", account_id: "acct_001", task_type: "video_generation", label: "Product video", actual_cost_cny: 2.2, estimated_cost_cny: 2.5, high_cost_required: true, high_cost_confirmed: true, status: "completed" }],
    errorLogs: [{ id: "cloud_error_001", source: "cloud_audit", account_id: "acct_001", status: "failed", message: "SMTP blocked" }],
  });
  assert.equal(relationalDashboard.source, "postgres_relational");
  assert.equal(relationalDashboard.overview.userCount, 1);
  assert.equal(relationalDashboard.overview.paidAmountCny, 79);
  assert.equal(relationalDashboard.overview.totalTokens, 1200);
  assert.equal(relationalDashboard.overview.planDistribution.pro, 1);
  assert.equal(relationalDashboard.users[0].usagePercent, 30);
  assert.equal(relationalDashboard.users[0].paidAmountCny, 79);
  assert.equal(relationalDashboard.modelCalls[0].provider, "deepseek");
  assert.equal(relationalDashboard.plans[0].id, "pro");
  assert.equal(relationalDashboard.overview.taskCostCny, 2.2);
  assert.equal(relationalDashboard.overview.highCostTaskCount, 1);
  assert.equal(relationalDashboard.overview.highCostConfirmationCount, 1);
  assert.equal(relationalDashboard.errorLogs[0].message, "SMTP blocked");
  assert.equal(relationalDashboard.costControl.records[0].highCost.required, true);

  let incomplete = null;
  try {
    assertProductionCloudConfig({
      NODE_ENV: "production",
      CLOUD_CONTROL_PLANE_STORAGE: "file",
      CLOUD_AUTH_RETURN_CODE: "1",
    });
  } catch (error) {
    incomplete = error;
  }
  assert.equal(incomplete?.code, "CLOUD_CONTROL_PLANE_PRODUCTION_CONFIG_INCOMPLETE");
  assert.ok(incomplete.details.missing.includes("CLOUD_CONTROL_PLANE_STORAGE=postgres"));
  assert.ok(incomplete.details.missing.includes("DATABASE_URL or CLOUD_DATABASE_URL"));
  assert.ok(incomplete.details.missing.includes("CLOUD_AUTH_RETURN_CODE=0"));

  const ready = assertProductionCloudConfig({
    NODE_ENV: "production",
    CLOUD_CONTROL_PLANE_STORAGE: "postgres",
    DATABASE_URL: "postgres://lamboo:password@db:5432/lamboo",
    CLOUD_ADMIN_TOKEN: "admin-token-with-enough-length",
    APP_AUTH_SECRET: "auth-secret-with-more-than-thirty-two-characters",
    CLOUD_AUTH_RETURN_CODE: "0",
    CLOUD_CONTROL_PLANE_CORS_ORIGIN: "https://app.example.com",
    CLOUD_SMTP_HOST: "smtp.example.com",
    CLOUD_SMTP_USERNAME: "noreply@example.com",
    CLOUD_SMTP_PASSWORD: "smtp-password",
    CLOUD_AUTH_EMAIL_FROM: "noreply@example.com",
    BILLING_PROVIDER: "alipay",
    MODEL_GATEWAY_ADAPTER: "real",
    MODEL_GATEWAY_ENFORCEMENT: "strict",
    MODEL_GATEWAY_PROVIDER: "deepseek",
    ALIPAY_APP_ID: "app-id",
    ALIPAY_PRIVATE_KEY: "private-key",
    ALIPAY_PUBLIC_KEY: "public-key",
    ALIPAY_NOTIFY_URL: "https://control.example.com/api/billing/notify/alipay",
    DEEPSEEK_API_KEY: "model-key",
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.mode, "production");

  console.log("Cloud production deployment regression passed: storage and startup gates are wired.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
