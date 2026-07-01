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

  state = updateSubscriptionPlan(data, { plan: "pro" }, { env });
  assert.equal(state.subscription.plan, "pro");
  assert.equal(data.hybrid.subscription.plan, "pro");
  assert.ok(state.subscription.monthlyTokens > 50000);

  state = consumeAccountTokens(data, { tokens: 1200, reason: "mission_plan", missionId: "mission_test" }, { env });
  assert.equal(state.quota.usedTokens, 1200);
  assert.equal(data.hybrid.usage.monthlyTokensUsed, 1200);
  assert.equal(data.accountControl.usage.events[0].missionId, "mission_test");

  assert.throws(
    () => consumeAccountTokens(data, { tokens: state.quota.remainingTokens + 1, reason: "overflow" }, { env }),
    /Token quota exhausted/,
  );

  state = logoutAccount(data, { env });
  assert.equal(state.account.status, "guest");
  assert.ok(state.runtimeLicense.blockers.includes("ACCOUNT_LOGIN_REQUIRED"));

  console.log("Account control regression passed: login, subscription, device binding, and token quota are enforced.");
}

main();
