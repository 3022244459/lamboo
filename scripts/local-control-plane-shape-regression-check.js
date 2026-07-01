const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  buildClientState,
  buildClientStateWithControlPlane,
  shouldProxyToCloudControlPlane,
} = require("../server");
const {
  bindCurrentDevice,
  loginAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("../packages/account-control");
const {
  buildBillingGatewayState,
} = require("../packages/billing-gateway");

function jsonResponse(payload = {}, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createAuthenticatedData(email, plan, env) {
  const data = {
    tenant: { name: `${plan} Workspace` },
    conversations: [],
    workflowRuns: [],
    workflowSteps: [],
    agentRuns: [],
    missions: [],
    tickets: [],
  };
  loginAccount(data, {
    email,
    displayName: `${plan} Owner`,
    workspaceName: `${plan} Workspace`,
    sessionHash: `${plan}-session-hash`,
    loginMethod: "email_otp",
  }, { env });
  updateSubscriptionPlan(data, { plan, paymentProvider: "regression" }, { env });
  bindCurrentDevice(data, { name: `${plan} Laptop` }, { env });
  return data;
}

async function main() {
  const previousEnv = { ...process.env };
  const env = {
    ...process.env,
    CLOUD_CONTROL_PLANE_URL: "https://control.lamboo.test",
    APP_DEVICE_ID: "local-control-plane-shape-device",
    APP_DEVICE_LIMIT: "2",
    BILLING_PROVIDER: "alipay",
  };
  Object.assign(process.env, env);

  try {
    assert.equal(shouldProxyToCloudControlPlane("/api/auth/request-code", env), true);
    assert.equal(shouldProxyToCloudControlPlane("/api/account/status", env), true);
    assert.equal(shouldProxyToCloudControlPlane("/api/billing/checkout", env), true);
    assert.equal(shouldProxyToCloudControlPlane("/api/model-gateway/preflight", env), true);
    assert.equal(shouldProxyToCloudControlPlane("/api/control-plane/health", env), true);
    assert.equal(shouldProxyToCloudControlPlane("/api/state", env), false);
    assert.equal(shouldProxyToCloudControlPlane("/api/missions", env), false);
    const postgresDevScript = fs.readFileSync(path.join(__dirname, "local-cloud-postgres-dev.cjs"), "utf8");
    const memoryDevScript = fs.readFileSync(path.join(__dirname, "local-cloud-dev.cjs"), "utf8");
    for (const source of [postgresDevScript, memoryDevScript]) {
      assert.match(source, /ADMIN_TOKEN:\s*cloudEnv\.ADMIN_TOKEN/, "local runtime must inherit the dev admin token");
      assert.match(source, /CLOUD_ADMIN_TOKEN:\s*cloudEnv\.CLOUD_ADMIN_TOKEN/, "local runtime must inherit the cloud admin token");
      assert.match(source, /DESKTOP_RUNTIME:\s*process\.env\.DESKTOP_RUNTIME \|\| "1"/, "local runtime should run in desktop dev mode");
    }

    const localData = createAuthenticatedData("local-only@example.com", "business", env);
    const localOnlyState = buildClientState(localData);
    assert.equal(localOnlyState.cloudControlPlaneRuntime.external, true);
    assert.equal(localOnlyState.cloudControlPlaneRuntime.syncStatus, "local_state_only");
    assert.equal(localOnlyState.accountControl.account.status, "guest");
    assert.notEqual(localOnlyState.accountControl.subscription.plan, "business");
    assert.ok(localOnlyState.accountControl.runtimeLicense.blockers.includes("ACCOUNT_LOGIN_REQUIRED"));

    const cloudData = createAuthenticatedData("cloud-boss@example.com", "plus", env);
    const cloudAccountControl = publicAccountControlState(cloudData, { env });
    const cloudBillingGateway = buildBillingGatewayState(cloudData, { env });
    const requested = [];
    const syncedState = await buildClientStateWithControlPlane(localData, {
      headers: { cookie: "lamboo_cloud_session=fake-session" },
    }, {
      env,
      fetchImpl: async (url) => {
        requested.push(String(url));
        if (String(url).endsWith("/api/account/status")) {
          return jsonResponse({
            user: { accountId: "cloud-account", displayName: "Cloud Boss" },
            accountControl: cloudAccountControl,
          });
        }
        if (String(url).endsWith("/api/billing/status")) {
          return jsonResponse({
            accountControl: cloudAccountControl,
            billingGateway: cloudBillingGateway,
          });
        }
        return jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404);
      },
    });
    assert.deepEqual(requested, [
      "https://control.lamboo.test/api/account/status",
      "https://control.lamboo.test/api/billing/status",
    ]);
    assert.equal(syncedState.cloudControlPlaneRuntime.syncStatus, "synced");
    assert.equal(syncedState.accountControl.account.accountId, cloudAccountControl.account.accountId);
    assert.equal(syncedState.accountControl.subscription.plan, "plus");
    assert.equal(syncedState.cloudUser.displayName, "Cloud Boss");

    const unauthenticatedState = await buildClientStateWithControlPlane(localData, { headers: {} }, {
      env,
      fetchImpl: async () => jsonResponse({ error: "Login required", code: "ACCOUNT_LOGIN_REQUIRED" }, 401),
    });
    assert.equal(unauthenticatedState.cloudControlPlaneRuntime.syncStatus, "unauthenticated");
    assert.equal(unauthenticatedState.accountControl.account.status, "guest");
    assert.ok(unauthenticatedState.accountControl.runtimeLicense.blockers.includes("ACCOUNT_LOGIN_REQUIRED"));

    console.log("Local control plane shape regression passed: runtime state now respects external cloud authority.");
  } finally {
    process.env = previousEnv;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
