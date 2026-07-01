const assert = require("node:assert/strict");

const {
  bindCurrentDevice,
  loginAccount,
  updateSubscriptionPlan,
} = require("../packages/account-control");
const {
  preflightModelGateway,
  recordModelGatewayUsage,
  withModelGateway,
} = require("../server");

function sampleData() {
  return {
    tenant: { name: "LangWang Team" },
    profile: { ownerName: "LangWang", email: { username: "owner@example.com" } },
    hybrid: {
      subscription: { plan: "free", monthlyTokens: 1000, seats: 1 },
      usage: { monthlyTokensUsed: 0 },
    },
  };
}

async function main() {
  const advisoryEnv = {
    MODEL_GATEWAY_ENFORCEMENT: "advisory",
    APP_DEVICE_ID: "model-gateway-regression-device",
    APP_DEVICE_NAME: "Regression Laptop",
    DESKTOP_RUNTIME: "1",
  };
  const strictEnv = { ...advisoryEnv, MODEL_GATEWAY_ENFORCEMENT: "strict" };

  const guestData = sampleData();
  const advisoryPreflight = preflightModelGateway(guestData, {
    provider: "deepseek",
    model: "deepseek-v4-pro",
    label: "ceo_mission_plan",
    estimatedTokens: 100,
  }, { env: advisoryEnv });
  assert.equal(advisoryPreflight.mode, "advisory");
  assert.ok(advisoryPreflight.blockers.includes("ACCOUNT_LOGIN_REQUIRED"));

  const advisoryUsage = recordModelGatewayUsage(guestData, {
    provider: "deepseek",
    model: "deepseek-v4-pro",
    label: "ceo_mission_plan",
    reason: "ceo_mission_plan",
    estimatedTokens: 100,
  }, { env: advisoryEnv });
  assert.equal(advisoryUsage.tokens, 100);
  assert.equal(guestData.hybrid.usage.monthlyTokensUsed, 100);
  assert.equal(guestData.modelGateway.calls[0].provider, "deepseek");

  assert.throws(
    () => preflightModelGateway(sampleData(), {
      provider: "deepseek",
      model: "deepseek-v4-pro",
      label: "strict_guest",
      estimatedTokens: 100,
    }, { env: strictEnv }),
    /Model gateway blocked/,
  );

  const authedData = sampleData();
  loginAccount(authedData, { email: "owner@example.com", displayName: "Owner" }, { env: strictEnv });
  bindCurrentDevice(authedData, {}, { env: strictEnv });
  updateSubscriptionPlan(authedData, { plan: "plus", monthlyTokens: 2000 }, { env: strictEnv });

  const output = await withModelGateway(authedData, {
    provider: "deepseek",
    model: "deepseek-v4-pro",
    label: "strict_success",
    reason: "strict_success",
    missionId: "mission_model_gateway",
    estimatedTokens: 250,
  }, async () => ({ ok: true, text: "model result" }), { env: strictEnv });
  assert.equal(output.ok, true);
  assert.equal(authedData.hybrid.usage.monthlyTokensUsed, 250);
  assert.equal(authedData.accountControl.usage.events[0].missionId, "mission_model_gateway");
  assert.equal(authedData.modelGateway.calls[0].enforcement, "cloud_gateway");
  assert.equal(authedData.modelGateway.calls[0].providerSource, "lamboo_cloud_model_gateway");

  assert.throws(
    () => preflightModelGateway(authedData, {
      provider: "deepseek",
      model: "deepseek-v4-pro",
      label: "quota_overflow",
      estimatedTokens: 5000,
    }, { env: strictEnv }),
    /Token quota exhausted/,
  );

  console.log("Model gateway regression passed: advisory usage, strict preflight, device/account checks, and quota accounting are wired.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
