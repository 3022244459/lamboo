const assert = require("node:assert/strict");

const {
  buildEnterpriseSecurityState,
  routeModelGatewayAccounting,
  validateEnterpriseModelRequest,
} = require("../packages/enterprise-security");
const {
  buildClientState,
  preflightModelGateway,
  recordModelGatewayUsage,
} = require("../server");
const {
  bindCurrentDevice,
  loginAccount,
  updateSubscriptionPlan,
} = require("../packages/account-control");

function sampleData(overrides = {}) {
  return {
    tenant: { name: "Lamboo Enterprise" },
    hybrid: {
      subscription: { plan: "pro", monthlyTokens: 1000, seats: 1 },
      usage: { monthlyTokensUsed: 0 },
    },
    modelGateway: { calls: [] },
    missions: [],
    messages: [],
    conversations: [],
    workflowRuns: [],
    workflowSteps: [],
    tickets: [],
    evaluations: [],
    agentRuns: [],
    deployments: [],
    toolRuns: [],
    inboxItems: [],
    watchMissions: [],
    watchRuns: [],
    attachments: [],
    documentSources: [],
    dataSources: [],
    knowledgeDocuments: [],
    ...overrides,
  };
}

function fakeCredential(label = "credential") {
  return `test_${label}_${Date.now().toString(36)}`;
}

function assertThrowsCode(fn, code) {
  try {
    fn();
  } catch (error) {
    assert.equal(error.code, code);
    return error;
  }
  assert.fail(`Expected ${code}`);
}

function activateEnterpriseAccount(data, env) {
  loginAccount(data, { email: "owner@enterprise.test", displayName: "Owner" }, { env });
  bindCurrentDevice(data, {}, { env });
  updateSubscriptionPlan(data, { plan: "enterprise", monthlyTokens: 1000, seats: 5 }, { env });
}

function main() {
  const strictEnv = {
    MODEL_GATEWAY_ENFORCEMENT: "strict",
    APP_DEVICE_ID: "enterprise-security-regression-device",
    APP_DEVICE_NAME: "Enterprise Regression Laptop",
    DESKTOP_RUNTIME: "1",
  };

  const standard = sampleData();
  const standardState = buildEnterpriseSecurityState(standard, { env: strictEnv });
  assert.equal(standardState.mode, "standard");
  assert.equal(standardState.status, "ready");
  assert.equal(routeModelGatewayAccounting(standardState).shouldConsumePlatformTokens, true);

  const underPlanByok = sampleData({
    enterpriseSecurity: {
      mode: "byok",
      byok: {
        providers: {
          deepseek: { apiKey: fakeCredential("customer_deepseek"), model: "deepseek-chat" },
        },
      },
    },
  });
  const underPlanState = buildEnterpriseSecurityState(underPlanByok, { env: strictEnv });
  assert.equal(underPlanState.status, "blocked");
  assert.ok(underPlanState.blockers.some((item) => item.code === "ENTERPRISE_SECURITY_PLAN_REQUIRED"));
  assertThrowsCode(
    () => validateEnterpriseModelRequest(underPlanByok, { provider: "deepseek" }, { env: strictEnv }),
    "ENTERPRISE_SECURITY_NOT_READY",
  );

  const byok = sampleData({
    hybrid: {
      subscription: { plan: "enterprise", monthlyTokens: 1000, seats: 5 },
      usage: { monthlyTokensUsed: 0 },
    },
    enterpriseSecurity: {
      mode: "byok",
      byok: {
        providers: {
          deepseek: {
            apiKey: fakeCredential("customer_deepseek"),
            baseUrl: "https://api.deepseek.com",
            model: "deepseek-chat",
          },
        },
      },
    },
  });
  activateEnterpriseAccount(byok, strictEnv);
  const byokState = buildEnterpriseSecurityState(byok, { env: strictEnv });
  assert.equal(byokState.status, "ready");
  assert.equal(byokState.byok.configuredCount, 1);
  assert.equal(routeModelGatewayAccounting(byokState).shouldConsumePlatformTokens, false);

  const byokPreflight = preflightModelGateway(byok, {
    provider: "deepseek",
    model: "deepseek-chat",
    label: "ceo_mission_plan",
    estimatedTokens: 100000,
  }, { env: strictEnv });
  assert.equal(byokPreflight.accounting.shouldConsumePlatformTokens, false);
  assert.equal(byokPreflight.cost.estimatedCostCny, 0);

  const usage = recordModelGatewayUsage(byok, {
    provider: "deepseek",
    model: "deepseek-chat",
    label: "ceo_mission_plan",
    estimatedTokens: 900,
  }, { env: strictEnv });
  assert.equal(usage.accounting.shouldConsumePlatformTokens, false);
  assert.equal(byok.hybrid.usage.monthlyTokensUsed, 0);
  assert.equal(byok.modelGateway.calls[0].providerSource, "customer_local_byok");
  assert.equal(byok.modelGateway.calls[0].billableToLamboo, false);

  assertThrowsCode(
    () => preflightModelGateway(byok, {
      provider: "gemini",
      model: "gemini-2.5-flash",
      label: "unconfigured_provider",
      estimatedTokens: 10,
    }, { env: strictEnv }),
    "ENTERPRISE_BYOK_PROVIDER_NOT_CONFIGURED",
  );

  const privateMissing = sampleData({
    hybrid: { subscription: { plan: "enterprise" }, usage: { monthlyTokensUsed: 0 } },
    enterpriseSecurity: { mode: "private_gateway", privateGateway: { endpoint: "", apiKey: "" } },
  });
  const privateMissingState = buildEnterpriseSecurityState(privateMissing, { env: strictEnv });
  assert.equal(privateMissingState.status, "blocked");
  assert.ok(privateMissingState.blockers.some((item) => item.code === "PRIVATE_MODEL_GATEWAY_MISSING"));

  const privateReady = sampleData({
    hybrid: { subscription: { plan: "enterprise" }, usage: { monthlyTokensUsed: 0 } },
    enterpriseSecurity: {
      mode: "private_gateway",
      privateGateway: {
        endpoint: "https://llm.company.test/v1/chat/completions",
        apiKey: fakeCredential("private_gateway"),
        provider: "openai",
        model: "gpt-compatible",
      },
    },
  });
  const privateState = buildEnterpriseSecurityState(privateReady, { env: strictEnv });
  assert.equal(privateState.status, "ready");
  assert.equal(routeModelGatewayAccounting(privateState).shouldConsumePlatformTokens, false);

  const client = buildClientState(byok);
  assert.equal(client.enterpriseSecurityConfig.byok.providers.deepseek.apiKey, "<configured>");
  assert.equal(client.hybridRuntime.enterpriseSecurity.mode, "byok");
  assert.equal(client.hybridRuntime.ceoPlanningContext.canUseEnterpriseByok, true);

  console.log("Enterprise security regression passed: standard, BYOK, private gateway, blocker, accounting, and redaction paths are wired.");
}

main();
