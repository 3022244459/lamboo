const assert = require("node:assert/strict");

const {
  bindCurrentDevice,
  consumeAccountTokens,
  loginAccount,
  logoutAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("../packages/account-control");

function sampleData() {
  return {
    tenant: { name: "LangWang Team" },
    profile: {
      ownerName: "LangWang",
      email: { username: "owner@example.com" },
    },
    hybrid: {
      subscription: { plan: "free", monthlyTokens: 50000, seats: 1 },
      usage: { monthlyTokensUsed: 0 },
    },
  };
}

function main() {
  const env = {
    APP_DEVICE_ID: "account-control-regression-device",
    APP_DEVICE_NAME: "Regression Laptop",
    DESKTOP_RUNTIME: "1",
  };
  const data = sampleData();

  const isolatedUsageState = publicAccountControlState({
    hybrid: {
      subscription: { plan: "free", monthlyTokens: 50000, seats: 1 },
      usage: { monthlyTokensUsed: 316128 },
    },
    accountControl: {
      subscription: { plan: "free", monthlyTokens: 50000, seats: 1, status: "active" },
      usage: { monthlyTokensUsed: 0 },
    },
  }, { env });
  assert.equal(isolatedUsageState.quota.usedTokens, 0);
  assert.equal(isolatedUsageState.quota.remainingTokens, 50000);

  const renewedFreeState = publicAccountControlState({
    accountControl: {
      subscription: {
        plan: "free",
        monthlyTokens: 50000,
        status: "active",
        cycleStart: "2020-01-01T00:00:00.000Z",
        cycleEnd: "2020-01-31T23:59:59.999Z",
      },
      usage: { monthlyTokensUsed: 50000 },
    },
  }, { env });
  assert.equal(renewedFreeState.subscription.expired, false);
  assert.equal(renewedFreeState.quota.usedTokens, 0);
  assert.equal(renewedFreeState.quota.remainingTokens, 50000);
  assert.ok(Date.parse(renewedFreeState.subscription.cycleEnd) > Date.now());

  let state = publicAccountControlState(data, { env });
  assert.equal(state.account.status, "guest");
  assert.equal(state.device.status, "unbound");
  assert.ok(state.runtimeLicense.blockers.includes("ACCOUNT_LOGIN_REQUIRED"));
  assert.ok(state.runtimeLicense.blockers.includes("DEVICE_BINDING_REQUIRED"));

  state = loginAccount(data, { email: "owner@example.com", displayName: "Owner" }, { env });
  assert.equal(state.account.status, "authenticated");
  assert.equal(state.account.email, "<configured>");
  assert.equal(state.account.emailMasked, "ow***r@example.com");

  state = bindCurrentDevice(data, {}, { env });
  assert.equal(state.device.status, "bound");
  assert.equal(state.device.boundCount, 1);

  const multiDeviceData = sampleData();
  loginAccount(multiDeviceData, {
    email: "devices@example.com",
    plan: "free",
    desktopDeviceLimit: 1,
    mobileDeviceLimit: 1,
  }, { env });
  const desktopState = bindCurrentDevice(multiDeviceData, {}, { env });
  assert.equal(desktopState.device.categoryCounts.desktop, 1);
  const mobileEnv = { ...env, APP_DEVICE_ID: "account-control-mobile", DESKTOP_RUNTIME: "0" };
  const mobileState = bindCurrentDevice(multiDeviceData, {
    deviceId: "account-control-mobile",
    deviceName: "Regression Phone",
    devicePlatform: "android",
    deviceRuntime: "mobile",
  }, { env: mobileEnv });
  assert.equal(mobileState.device.boundCount, 2);
  assert.equal(mobileState.device.categoryCounts.mobile, 1);
  const secondDesktopEnv = { ...env, APP_DEVICE_ID: "account-control-second-desktop" };
  assert.throws(
    () => bindCurrentDevice(multiDeviceData, {
      deviceId: "account-control-second-desktop",
      deviceName: "Second Desktop",
      devicePlatform: "win32",
      deviceRuntime: "desktop",
    }, { env: secondDesktopEnv }),
    /Device limit reached/,
  );

  const switchData = sampleData();
  const firstLogin = loginAccount(switchData, { email: "first@example.com", displayName: "First" }, { env });
  const firstAccountId = firstLogin.account.accountId;
  bindCurrentDevice(switchData, { deviceId: "browser-a", deviceName: "Browser A" }, { env });
  consumeAccountTokens(switchData, { tokens: 1200, reason: "first_account_usage" }, { env });
  assert.equal(switchData.accountControl.usage.monthlyTokensUsed, 1200);
  assert.equal(switchData.accountControl.devices.length, 1);
  const secondLogin = loginAccount(switchData, { email: "second@example.com", displayName: "Second" }, { env });
  assert.notEqual(secondLogin.account.accountId, firstAccountId);
  assert.equal(secondLogin.quota.usedTokens, 0);
  assert.equal(secondLogin.quota.remainingTokens, 50000);
  assert.equal(switchData.accountControl.devices.length, 0);
  const secondBound = bindCurrentDevice(switchData, { deviceId: "browser-b", deviceName: "Browser B" }, { env });
  assert.equal(secondBound.device.status, "bound");
  assert.equal(switchData.accountControl.devices[0].name, "Browser B");
  loginAccount(switchData, {
    email: "second@example.com",
    displayName: "Second",
    sessions: [{ id: "sess_existing", tokenHash: "existing-session", status: "active" }],
    sessionHash: "new-session",
  }, { env });
  assert.equal(switchData.accountControl.devices.length, 1);
  assert.equal(switchData.accountControl.sessions[0].tokenHash, "new-session");
  assert.equal(switchData.accountControl.sessions[1].tokenHash, "existing-session");

  state = updateSubscriptionPlan(data, { plan: "pro" }, { env });
  assert.equal(state.subscription.plan, "pro");
  assert.equal(data.hybrid.subscription.plan, "pro");
  assert.ok(state.subscription.monthlyTokens > 50000);
  assert.equal(state.subscription.entitlements.plan, "pro");
  assert.equal(data.accountControl.subscription.entitlements.plan, "pro");
  assert.equal(data.accountControl.subscription.features.longRunningTasks, true);

  state = consumeAccountTokens(data, { tokens: 1200, reason: "mission_plan", missionId: "mission_test" }, { env });
  assert.equal(state.quota.usedTokens, 1200);
  assert.equal(data.hybrid.usage.monthlyTokensUsed, 1200);
  assert.equal(data.accountControl.usage.events[0].missionId, "mission_test");

  assert.throws(
    () => consumeAccountTokens(data, { tokens: state.quota.remainingTokens + 1, reason: "overflow" }, { env }),
    /Token 额度不足/,
  );

  state = logoutAccount(data, { env });
  assert.equal(state.account.status, "guest");
  assert.equal(state.account.accountId, "");
  assert.equal(state.account.email, "");
  assert.equal(state.account.emailMasked, "");
  assert.equal(data.accountControl.account.accountId, "");
  assert.equal(data.accountControl.account.email, "");
  assert.ok(data.accountControl.sessions.every((session) => session.status === "revoked"));
  assert.ok(state.runtimeLicense.blockers.includes("ACCOUNT_LOGIN_REQUIRED"));

  console.log("Account control regression passed: login, subscription, device binding, and token quota are enforced.");
}

main();
