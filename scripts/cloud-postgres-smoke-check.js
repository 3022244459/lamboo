const assert = require("node:assert/strict");
const { Readable } = require("node:stream");

const { defaultCloudData } = require("../cloud-control-plane");
const { handleCloudRequest } = require("../cloud-control-plane/server");
const {
  cloudControlPlaneTableNames,
  createCloudStorage,
} = require("../cloud-control-plane/storage");

function connectionString(env = process.env) {
  return String(env.CLOUD_DATABASE_URL || env.DATABASE_URL || "").trim();
}

function smokePrefix() {
  return `lamboo_smoke_${Date.now().toString(36)}`.replace(/[^\w]/g, "_");
}

function directJsonRequest(pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const req = new Readable({
      read() {
        this.push(null);
      },
    });
    req.method = options.method || "GET";
    req.url = pathname;
    req.headers = options.headers || {};
    const res = {
      statusCode: 200,
      headers: {},
      writeHead(statusCode, headers = {}) {
        this.statusCode = statusCode;
        this.headers = headers;
      },
      end(body = "") {
        const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
        resolve({
          status: this.statusCode,
          headers: this.headers,
          payload: text ? JSON.parse(text) : {},
        });
      },
    };
    handleCloudRequest(req, res, options).catch(reject);
  });
}

function sampleCloudData() {
  const data = defaultCloudData();
  data.users.push({
    accountId: "acct_smoke",
    email: "smoke@example.com",
    displayName: "Smoke Boss",
    workspaceName: "Smoke Workspace",
    status: "active",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T01:00:00.000Z",
    data: {
      accountControl: {
        account: {
          status: "authenticated",
          accountId: "acct_smoke",
          email: "smoke@example.com",
          displayName: "Smoke Boss",
          workspaceName: "Smoke Workspace",
        },
        subscription: {
          plan: "pro",
          label: "Pro",
          status: "active",
          monthlyTokens: 3000000,
          cycleEnd: "2099-01-01T00:00:00.000Z",
        },
        usage: {
          monthlyTokensUsed: 1200,
          events: [{ id: "usage_smoke", accountId: "acct_smoke", tokens: 1200, reason: "smoke", missionId: "mission_smoke", createdAt: "2026-06-01T01:10:00.000Z" }],
        },
        devices: [{ id: "dev_smoke", name: "Smoke Device", platform: "win32", runtime: "desktop", status: "active", boundAt: "2026-06-01T01:05:00.000Z" }],
      },
      billing: {
        orders: [{ id: "order_smoke", accountId: "acct_smoke", provider: "alipay", plan: "pro", amountCny: 79, status: "paid", customerEmail: "smoke@example.com", createdAt: "2026-06-01T01:20:00.000Z", paidAt: "2026-06-01T01:21:00.000Z" }],
      },
      modelGateway: {
        calls: [{ id: "call_smoke", accountId: "acct_smoke", provider: "deepseek", model: "deepseek-v4-pro", missionId: "mission_smoke", label: "Smoke model call", tokens: 1200, estimatedCostCny: 0.01, createdAt: "2026-06-01T01:30:00.000Z" }],
      },
      costControl: {
        records: [{ id: "cost_smoke", accountId: "acct_smoke", missionId: "mission_smoke", skillId: "smoke_skill", taskType: "basic", label: "Smoke task", provider: "deepseek", modelTokens: 1200, estimatedCostCny: 0.05, actualCostCny: 0.04, modelCostCny: 0.01, taskCostCny: 0.03, highCost: { required: false, confirmed: false }, status: "completed", createdAt: "2026-06-01T01:35:00.000Z" }],
        confirmations: [],
      },
    },
  });
  data.adminControl.tokenGrants.push({ id: "grant_smoke", accountId: "acct_smoke", tokens: 1000, reason: "smoke", createdAt: "2026-06-01T01:40:00.000Z" });
  data.adminControl.auditEvents.push({ id: "audit_smoke", accountId: "acct_smoke", actor: "admin", action: "smoke_test", createdAt: "2026-06-01T01:45:00.000Z" });
  data.cloudAudit.push({ id: "error_smoke", source: "smoke", accountId: "acct_smoke", missionId: "mission_smoke", status: "failed", error: "Smoke failed event", createdAt: "2026-06-01T01:50:00.000Z" });
  return data;
}

async function dropSmokeTables(env = {}) {
  const { Pool } = require("pg");
  const pool = new Pool({
    connectionString: connectionString(env),
    ssl: env.CLOUD_DATABASE_SSL === "1" || env.CLOUD_DATABASE_SSL === "true"
      ? { rejectUnauthorized: env.CLOUD_DATABASE_SSL_REJECT_UNAUTHORIZED !== "0" }
      : undefined,
  });
  const tables = cloudControlPlaneTableNames(env);
  try {
    const tableNames = [
      tables.errorLogs,
      tables.costConfirmations,
      tables.costRecords,
      tables.plans,
      tables.auditEvents,
      tables.tokenGrants,
      tables.modelCalls,
      tables.devices,
      tables.orders,
      tables.users,
      tables.state,
    ];
    for (const tableName of tableNames) {
      await pool.query(`DROP TABLE IF EXISTS ${tableName}`);
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const requireDb = process.argv.includes("--require-db");
  const keepTables = process.argv.includes("--keep-tables");
  if (!connectionString()) {
    const result = {
      ok: !requireDb,
      skipped: true,
      reason: "DATABASE_URL or CLOUD_DATABASE_URL is not configured",
      run: "DATABASE_URL=postgres://user:pass@host:5432/db npm run check:cloud-postgres-smoke -- --require-db",
    };
    console.log(JSON.stringify(result, null, 2));
    if (requireDb) process.exit(1);
    return;
  }

  const prefix = smokePrefix();
  const env = {
    ...process.env,
    CLOUD_CONTROL_PLANE_STORAGE: "postgres",
    CLOUD_CONTROL_PLANE_TABLE: `${prefix}_state`,
    CLOUD_CONTROL_PLANE_TABLE_PREFIX: prefix,
    ADMIN_TOKEN: "smoke-admin-token",
    APP_AUTH_SECRET: "smoke-auth-secret-with-more-than-thirty-two-characters",
    CLOUD_AUTH_RETURN_CODE: "1",
    MODEL_GATEWAY_ADAPTER: "mock",
  };
  const storage = createCloudStorage(env);
  try {
    const health = await storage.health();
    assert.equal(health.mode, "postgres");
    assert.equal(health.ready, true);

    await storage.save(sampleCloudData());
    const section = await storage.queryAdminSection("users", { q: "Smoke", page: "1", pageSize: "10" });
    assert.equal(section.source, "postgres_relational");
    assert.equal(section.total, 1);
    assert.equal(section.items[0].displayName, "Smoke Boss");

    const costSection = await storage.queryAdminSection("costControl", { q: "Smoke", page: "1", pageSize: "10" });
    assert.equal(costSection.items[0].label, "Smoke task");

    const dashboard = await storage.queryAdminDashboard();
    assert.equal(dashboard.source, "postgres_relational");
    assert.equal(dashboard.overview.userCount, 1);
    assert.equal(dashboard.overview.paidAmountCny, 79);
    assert.equal(dashboard.overview.failedLogCount, 1);
    assert.equal(dashboard.users[0].displayName, "Smoke Boss");

    const httpDashboard = await directJsonRequest("/api/admin/dashboard", {
      env,
      storage,
      headers: { "x-admin-token": env.ADMIN_TOKEN },
    });
    assert.equal(httpDashboard.status, 200);
    assert.equal(httpDashboard.payload.source, "postgres_relational");
    assert.equal(httpDashboard.payload.overview.userCount, 1);

    console.log(JSON.stringify({
      ok: true,
      service: "lamboo-cloud-control-plane",
      smoke: "postgres-relational-admin",
      storage: health,
      dashboard: {
        source: dashboard.source,
        userCount: dashboard.overview.userCount,
        paidAmountCny: dashboard.overview.paidAmountCny,
        failedLogCount: dashboard.overview.failedLogCount,
      },
      cleanup: keepTables ? "kept" : "dropped",
      tablePrefix: prefix,
    }, null, 2));
  } finally {
    await storage.close();
    if (!keepTables) await dropSmokeTables(env);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
