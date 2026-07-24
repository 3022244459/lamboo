const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  buildAdminDashboard,
  buildAdminSection,
  createAdminUser,
  exportAdminSectionCsv,
  grantAdminUserTokens,
  revokeAdminDevice,
  setAdminUserBan,
  setAdminUserPlan,
  updateAdminPlanConfig,
} = require("../packages/admin-control");
const {
  bindCurrentDevice,
  consumeAccountTokens,
  loginAccount,
  updateSubscriptionPlan,
} = require("../packages/account-control");

function sampleData() {
  return {
    tenant: { name: "lamboo Test Workspace" },
    profile: {
      ownerName: "Owner",
      email: { username: "owner@example.com" },
    },
    billing: {
      orders: [
        {
          id: "bill_paid_1",
          accountId: "",
          provider: "alipay",
          plan: "plus",
          status: "paid",
          amount: 2900,
          currency: "cny",
          customerEmail: "owner@example.com",
          providerOrderId: "202606230001",
          createdAt: "2026-06-23T00:00:00.000Z",
          paidAt: "2026-06-23T00:01:00.000Z",
          updatedAt: "2026-06-23T00:01:00.000Z",
        },
      ],
    },
    modelGateway: {
      calls: [
        {
          id: "model_call_1",
          provider: "deepseek",
          model: "deepseek-v4-pro",
          label: "mission_plan",
          reason: "mission_plan",
          missionId: "mission_1",
          tokens: 2000,
          enforcement: "strict",
          createdAt: "2026-06-23T00:02:00.000Z",
        },
      ],
    },
    agentRuns: [
      {
        id: "run_failed_1",
        missionId: "mission_1",
        status: "failed",
        error: "Synthetic failed run",
        createdAt: "2026-06-23T00:03:00.000Z",
      },
    ],
  };
}

function main() {
  const env = {
    APP_DEVICE_ID: "admin-regression-device",
    APP_DEVICE_NAME: "Admin Regression Laptop",
    DESKTOP_RUNTIME: "1",
  };
  const data = sampleData();
  loginAccount(data, { email: "owner@example.com", displayName: "Owner" }, { env });
  bindCurrentDevice(data, {}, { env });
  updateSubscriptionPlan(data, { plan: "plus" }, { env });
  consumeAccountTokens(data, { tokens: 2000, reason: "mission_plan", missionId: "mission_1" }, { env });

  let dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users.length, 1);
  assert.equal(dashboard.users[0].paidAmountCny, 29);
  assert.equal(dashboard.overview.paidOrderCount, 1);
  assert.equal(dashboard.overview.grossProfitCny, 28.98);
  assert.ok(dashboard.overview.grossMarginPercent > 99);
  assert.equal(dashboard.tokenUsage.totalTokens, 2000);
  assert.equal(dashboard.modelCalls[0].estimatedCostCny, 0.016);
  assert.equal(dashboard.errorLogs.length, 1);
  assert.equal(dashboard.devices.length, 1);

  const duplicateData = sampleData();
  createAdminUser(duplicateData, {
    email: "owner@example.com",
    displayName: "Canonical Owner",
    workspaceName: "Canonical Workspace",
    plan: "plus",
  }, { env });
  const duplicateDashboard = buildAdminDashboard(duplicateData, { env });
  assert.equal(duplicateDashboard.users.length, 1, "local guest/runtime identity must merge with the canonical user sharing the same email");
  assert.notEqual(duplicateDashboard.users[0].accountId, "local_guest");

  const configuredPro = updateAdminPlanConfig(data, "pro", {
    label: "Pro Custom",
    amountCny: 129,
    monthlyTokens: 4200000,
    seats: 2,
    desktopDeviceLimit: 2,
    mobileDeviceLimit: 3,
    features: {
      localRuntime: true,
      longRunningTasks: true,
      enterpriseAudit: false,
      byok: false,
      privateDeployment: false,
    },
  }, { env });
  assert.equal(configuredPro.plan.amountCny, 129);
  assert.equal(configuredPro.plan.monthlyTokens, 4200000);
  assert.equal(configuredPro.plan.seats, 2);
  assert.equal(configuredPro.plan.desktopDeviceLimit, 2);
  assert.equal(configuredPro.plan.mobileDeviceLimit, 3);
  dashboard = buildAdminDashboard(data, { env });
  const proPlan = dashboard.plans.find((plan) => plan.id === "pro");
  assert.equal(proPlan.label, "Pro Custom");
  assert.equal(proPlan.amountCny, 129);
  assert.equal(proPlan.monthlyTokens, 4200000);
  assert.equal(proPlan.seats, 2);
  assert.equal(proPlan.desktopDeviceLimit, 2);
  assert.equal(proPlan.mobileDeviceLimit, 3);

  const created = createAdminUser(data, {
    email: "client@example.com",
    displayName: "Client Owner",
    workspaceName: "Client Workspace",
    plan: "plus",
  }, { env });
  const clientAccountId = created.user.accountId;
  data.adminControl.users.find((user) => user.accountId === clientAccountId).devices = [
    {
      id: "client-device-1",
      name: "Client Laptop",
      platform: "win32",
      runtime: "desktop",
      status: "active",
      boundAt: "2026-06-23T00:03:30.000Z",
      lastSeenAt: "2026-06-23T00:04:30.000Z",
    },
  ];
  data.billing.orders.push({
    id: "bill_paid_2",
    accountId: clientAccountId,
    provider: "wechat_pay",
    plan: "pro",
    status: "paid",
    amount: 7900,
    currency: "cny",
    customerEmail: "<configured>",
    providerOrderId: "202606230002",
    createdAt: "2026-06-23T00:04:00.000Z",
    paidAt: "2026-06-23T00:05:00.000Z",
    updatedAt: "2026-06-23T00:05:00.000Z",
  });
  data.adminControl.tokenUsage.unshift({
    id: "usage_client_1",
    accountId: clientAccountId,
    tokens: 3500,
    reason: "client_mission",
    missionId: "mission_2",
    createdAt: "2026-06-23T00:06:00.000Z",
  });
  data.modelGateway.calls.unshift({
    id: "model_call_2",
    accountId: clientAccountId,
    provider: "gemini",
    model: "gemini-2.5-pro",
    label: "client_plan",
    reason: "mission_plan",
    missionId: "mission_2",
    tokens: 5000,
    enforcement: "strict",
    createdAt: "2026-06-23T00:07:00.000Z",
  });

  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users.length, 2);
  assert.equal(dashboard.overview.paidAmountCny, 108);
  assert.equal(dashboard.overview.paidOrderCount, 2);
  assert.equal(dashboard.overview.grossProfitCny, 107.93);
  assert.equal(dashboard.overview.planDistribution.plus, 2);
  const clientUser = dashboard.users.find((user) => user.accountId === clientAccountId);
  assert.equal(clientUser.paidAmountCny, 79);
  assert.equal(clientUser.usedTokens, 3500);
  assert.equal(clientUser.estimatedModelCostCny, 0.05);
  assert.equal(dashboard.orders.find((order) => order.id === "bill_paid_2").accountId, clientAccountId);
  assert.equal(dashboard.orders.find((order) => order.id === "bill_paid_2").customerEmail, "client@example.com");

  data.costControl = {
    records: [
      {
        id: "cost_task_video_1",
        accountId: clientAccountId,
        missionId: "mission_2",
        skillId: "remotion_video",
        taskType: "video_generation",
        label: "客户宣传视频",
        provider: "deepseek",
        modelTokens: 1000,
        estimatedCostCny: 2,
        actualCostCny: 2,
        taskCostCny: 2,
        highCost: { required: false },
        status: "completed",
        createdAt: "2026-06-23T00:08:00.000Z",
      },
    ],
    confirmations: [],
  };
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.overview.taskCostCny, 2);
  assert.equal(dashboard.overview.totalCostCny, 2.066);
  assert.equal(dashboard.costControl.records[0].taskType, "video_generation");
  const costPage = buildAdminSection(data, "costControl", { q: "video", page: 1, pageSize: 10 }, { env });
  assert.equal(costPage.total, 1);
  const costCsv = exportAdminSectionCsv(data, "costControl", { q: "video" }, { env });
  assert.match(costCsv.content, /cost_task_video_1/);
  assert.match(costCsv.content, /video_generation/);

  const usersPage = buildAdminSection(data, "users", { q: "client", page: 1, pageSize: 1 }, { env });
  assert.equal(usersPage.section, "users");
  assert.equal(usersPage.total, 1);
  assert.equal(usersPage.items[0].accountId, clientAccountId);

  const ordersCsv = exportAdminSectionCsv(data, "orders", { provider: "wechat_pay" }, { env });
  assert.match(ordersCsv.content, /bill_paid_2/);
  assert.match(ordersCsv.content, /wechat_pay/);

  revokeAdminDevice(data, clientAccountId, "client-device-1", { reason: "client_device_lost" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  const revokedDevice = dashboard.devices.find((device) => device.id === "client-device-1");
  assert.equal(revokedDevice.status, "revoked");
  assert.equal(revokedDevice.revokeReason, "client_device_lost");

  const accountId = dashboard.users[0].accountId;
  setAdminUserPlan(data, accountId, { plan: "pro" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users[0].plan, "pro");
  assert.equal(dashboard.users[0].planLabel, "Pro Custom");
  assert.equal(dashboard.users[0].monthlyTokens, 4200000);

  const beforeGrant = dashboard.users[0].monthlyTokens;
  grantAdminUserTokens(data, accountId, { tokens: 100000, reason: "manual_test" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users[0].monthlyTokens, beforeGrant + 100000);

  setAdminUserBan(data, accountId, { banned: true, reason: "abnormal_usage" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users[0].banned, true);
  assert.equal(dashboard.overview.bannedUsers, 1);

  setAdminUserBan(data, accountId, { banned: false }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users[0].banned, false);

  setAdminUserPlan(data, clientAccountId, { plan: "business" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users.find((user) => user.accountId === clientAccountId).plan, "business");

  const clientBeforeGrant = dashboard.users.find((user) => user.accountId === clientAccountId).monthlyTokens;
  grantAdminUserTokens(data, clientAccountId, { tokens: 50000, reason: "client_manual_test" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users.find((user) => user.accountId === clientAccountId).monthlyTokens, clientBeforeGrant + 50000);

  setAdminUserBan(data, clientAccountId, { banned: true, reason: "client_abnormal_usage" }, { env });
  dashboard = buildAdminDashboard(data, { env });
  assert.equal(dashboard.users.find((user) => user.accountId === clientAccountId).banned, true);
  assert.equal(dashboard.overview.bannedUsers, 1);

  assert.ok(dashboard.auditEvents.some((event) => event.action === "set_plan"));
  assert.ok(dashboard.auditEvents.some((event) => event.action === "grant_tokens"));
  assert.ok(dashboard.auditEvents.some((event) => event.action === "ban_user"));
  assert.ok(dashboard.auditEvents.some((event) => event.action === "revoke_device"));

  const adminJs = fs.readFileSync(path.join(__dirname, "..", "public", "admin.js"), "utf8");
  assert.match(
    adminJs,
    /state\.admin = payload\.admin \|\| payload;/,
    "admin UI must accept direct Cloud Control Plane dashboard payloads as well as legacy { admin } payloads",
  );
  assert.match(adminJs, /state\.admin\?\.generatedAt/, "admin UI should validate dashboard payload shape before rendering");
  assert.match(adminJs, /data-action="adjust-plan"/, "user table must offer a generic plan adjustment action, not a hard-coded Pro action");
  assert.match(adminJs, /data-action="save-plan"/, "plans page must save editable plan configuration");
  assert.match(adminJs, /\/api\/admin\/plans\/\$\{encodeURIComponent\(planId\)\}/, "plans page must call the admin plan configuration API");
  assert.doesNotMatch(adminJs, /data-action="set-pro"[^>]*>开 Pro/, "admin UI should not expose a hard-coded Pro-only upgrade button");

  console.log("Admin control regression passed: users, plans, orders, token usage, devices, bans, quota grants, exports, paging, audits, and model costs are wired.");
}

main();
