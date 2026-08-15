const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  buildClientState,
  buildMarketplacePluginCatalogForClient,
  buildPluginRuntimeLayers,
  completeIntegrationOAuthCallback,
  createIntegrationConnectionSession,
  executeSkillCapability,
  effectiveWorkspacePluginPolicy,
  installMarketplacePluginForWorkspace,
  integrationOAuthProvider,
  resolveEffectiveCapabilities,
  selectIntegrationConnectionResources,
  updateSkillIntegrationConfig,
  updateWorkspacePluginPolicy,
  verifyIntegrationConnectionSession,
  verifyMissionPlan,
} = require("../server");

const FIRST_PROVIDER_IDS = ["github", "gmail", "google_drive", "google_calendar", "figma", "canva"];

function fixtureData() {
  return {
    profile: { ownerName: "Marketplace QA", companyName: "lamboo QA", industryPackId: "commerce", integrations: {} },
    accountControl: {
      account: { accountId: "acct_marketplace", workspaceId: "workspace_marketplace", status: "active" },
      subscription: { plan: "pro", status: "active" },
    },
    marketplacePluginInstallations: [],
    missions: [], conversations: [], artifacts: [], toolRuns: [], dataSources: [], skillInstallApprovals: [],
  };
}

function pluginPlan(pluginId, capability) {
  return {
    id: `plan_marketplace_${pluginId}`,
    missionTitle: `Use ${pluginId}`,
    missionType: "integration_action",
    understanding: `Use the ${pluginId} provider package.`,
    founderIntent: { outcomeMode: "execute", executionMode: "one_time", requestedOutcome: `Use ${pluginId}` },
    requiredCapabilities: [capability],
    requiredTools: [pluginId],
    requiredPermissions: [],
    blockingConfig: [],
    tasks: [{
      id: `task_${pluginId}`,
      title: `Use ${pluginId}`,
      goal: `Execute ${pluginId}`,
      owner: "Code Agent",
      departmentId: "technology",
      roleId: "backend_engineer",
      requiredCapabilities: [capability],
      expectedOutput: "Provider execution record",
      acceptanceCriteria: ["Provider confirms the operation"],
      accessPolicy: { allowedToolIds: [pluginId] },
    }],
    deliverables: [{ id: `${pluginId}_result`, type: "provider_result", title: `${pluginId} result`, channel: "workspace", status: "planned" }],
  };
}

async function run() {
  const data = fixtureData();
  const credentialFor = (id, suffix = "access-token") => ["regression", id, suffix].join("-");
  const catalog = buildMarketplacePluginCatalogForClient(data);
  assert(catalog.length >= 50, `expected a complete catalog, got ${catalog.length}`);
  catalog.forEach((plugin) => {
    assert(plugin.icon?.src, `${plugin.id} should expose a marketplace icon path`);
    assert(plugin.icon?.alt, `${plugin.id} should expose accessible icon text`);
    assert(fs.existsSync(path.join(__dirname, "..", "public", plugin.icon.src)), `${plugin.id} marketplace icon file should exist`);
  });

  for (const id of ["notion", ...FIRST_PROVIDER_IDS, "vercel_runtime", "slack", "google_calendar"]) {
    assert(catalog.some((entry) => entry.id === id), `missing marketplace plugin: ${id}`);
  }

  const notion = catalog.find((entry) => entry.id === "notion");
  assert.equal(notion.status, "discoverable");
  assert.equal(notion.installable, false);
  assert.throws(
    () => installMarketplacePluginForWorkspace(data, "notion", "regression_test"),
    (error) => error?.code === "MARKETPLACE_PLUGIN_NOT_INSTALLABLE",
    "catalog-only plugins must reject fake installation",
  );

  const policyData = fixtureData();
  const disabledPolicy = updateWorkspacePluginPolicy(policyData, "github", {
    effect: "deny",
    installation: "deny",
    approvalMode: "request",
    updatedBy: "regression_test",
  });
  assert.equal(disabledPolicy.enabled, false);
  assert.equal(effectiveWorkspacePluginPolicy(policyData, "github").installAllowed, false);
  const policyBlockedGitHub = buildMarketplacePluginCatalogForClient(policyData).find((entry) => entry.id === "github");
  assert.equal(policyBlockedGitHub.status, "disabled_by_policy");
  assert.equal(policyBlockedGitHub.installAction, "policy_blocked");
  assert.throws(
    () => installMarketplacePluginForWorkspace(policyData, "github", "regression_test"),
    (error) => error?.code === "PLUGIN_DISABLED_BY_POLICY",
    "workspace plugin policy must block installation before any package action",
  );
  updateWorkspacePluginPolicy(policyData, "github", {
    effect: "allow",
    installation: "allow",
    approvalMode: "request",
    updatedBy: "regression_test",
  });
  assert.equal(effectiveWorkspacePluginPolicy(policyData, "github").enabled, true);

  for (const id of FIRST_PROVIDER_IDS) {
    const before = buildMarketplacePluginCatalogForClient(data).find((entry) => entry.id === id);
    assert.equal(before.installed, false, `${id} should not be installed by directory visibility`);
    assert.equal(before.status, "installable", `${id} should expose a verified package`);
    assert.equal(before.installable, true);
    assert.match(before.installPackage?.integrity || "", /^sha256-/);
    assert.equal(before.installPackage?.signatureProvider, "lamboo_bundled_release_lock", `${id} must be pinned by the bundled release lock`);
    assert.equal(before.effective, false);
    assert.equal(before.verified, false);
    const requirement = before.capabilities[0];
    const resolution = resolveEffectiveCapabilities(data, [requirement]).resolutions[0];
    assert.equal(resolution.providerId, id, `${id} should resolve to its own package rather than a similarly named generic connector`);
    assert.equal(resolution.state, "installable");
    assert.equal(resolution.action, "approve_install_then_resume");
    const verification = verifyMissionPlan(pluginPlan(id, requirement), {
      founderCommand: `Use ${id}`,
      founderIntent: pluginPlan(id, requirement).founderIntent,
      organization: { roles: [] },
    }, data);
    assert(verification.issues.some((issue) => issue.code === "MARKETPLACE_PLUGIN_INSTALL_REQUIRED" && issue.target === id));

    const installed = installMarketplacePluginForWorkspace(data, id, "regression_test");
    assert.equal(installed.installation.status, "installed");
    assert.match(installed.installation.integrity, /^sha256-/);
    assert(installed.installation.installRecordId);
    const after = buildMarketplacePluginCatalogForClient(data).find((entry) => entry.id === id);
    assert.equal(after.status, "needs_auth", `${id} install must not fake provider readiness`);
    assert.equal(after.effective, false);
    assert.equal(after.verified, false);
    const postResolution = resolveEffectiveCapabilities(data, [requirement]).resolutions[0];
    assert.equal(postResolution.state, "needs_auth");
    assert.equal(postResolution.action, "connect_and_resume");
  }

  const layers = buildPluginRuntimeLayers(data);
  FIRST_PROVIDER_IDS.forEach((id) => {
    assert(layers.packageRegistry.some((entry) => entry.pluginId === id && entry.integrity.startsWith("sha256-")));
    assert(layers.workspaceInstallations.some((entry) => entry.pluginId === id && !entry.connected));
    assert(!layers.effectiveCapabilities.some((entry) => entry.providerId === id), `${id} must not enter effective capabilities before provider preflight`);
  });
  assert.equal(layers.policy.plannerReadsOnly, "effectiveCapabilities");

  const oauthEnv = {
    LAMBOO_PUBLIC_APP_URL: "http://127.0.0.1:4179",
    LAMBOO_GITHUB_OAUTH_CLIENT_ID: "github_client",
    LAMBOO_GITHUB_OAUTH_CLIENT_SECRET: "github_secret",
    LAMBOO_GMAIL_OAUTH_CLIENT_ID: "gmail_client",
    LAMBOO_GMAIL_OAUTH_CLIENT_SECRET: "gmail_secret",
    LAMBOO_GOOGLE_DRIVE_OAUTH_CLIENT_ID: "drive_client",
    LAMBOO_GOOGLE_DRIVE_OAUTH_CLIENT_SECRET: "drive_secret",
    LAMBOO_GOOGLE_CALENDAR_OAUTH_CLIENT_ID: "calendar_client",
    LAMBOO_GOOGLE_CALENDAR_OAUTH_CLIENT_SECRET: "calendar_secret",
    LAMBOO_FIGMA_OAUTH_CLIENT_ID: "figma_client",
    LAMBOO_FIGMA_OAUTH_CLIENT_SECRET: "figma_secret",
    LAMBOO_CANVA_OAUTH_CLIENT_ID: "canva_client",
    LAMBOO_CANVA_OAUTH_CLIENT_SECRET: "canva_secret",
    APP_AUTH_SECRET: "regression-secret",
  };
  for (const id of FIRST_PROVIDER_IDS) {
    const provider = integrationOAuthProvider(id, oauthEnv, "http://127.0.0.1:4179");
    assert.equal(provider.oauthReady, true, `${id} official OAuth should be constructible`);
    const { session } = createIntegrationConnectionSession(data, { skillId: id }, { env: oauthEnv, origin: "http://127.0.0.1:4179" });
    assert.equal(session.strategy, "official_oauth");
    const url = new URL(session.authorizationUrl);
    assert.equal(url.searchParams.get("state")?.length > 20, true);
    if (id === "canva") {
      assert.equal(url.searchParams.get("code_challenge_method"), "S256");
      assert.equal(url.searchParams.get("code_challenge")?.length > 20, true);
    }
  }

  for (const id of FIRST_PROVIDER_IDS) {
    updateSkillIntegrationConfig(data, id, {
      enabled: true,
      mode: "real",
      accessToken: credentialFor(id),
    });
    const authorizedButUnverified = buildMarketplacePluginCatalogForClient(data).find((entry) => entry.id === id);
    assert.equal(authorizedButUnverified.status, "needs_verification", `${id} must remain unavailable until provider preflight`);
    assert.equal(authorizedButUnverified.effective, false);
    assert(
      resolveEffectiveCapabilities(data, [authorizedButUnverified.capabilities[0]]).resolutions[0].missingConfig.includes(`${id}_provider_preflight`),
      `${id} must expose the exact pending preflight gate`,
    );
  }

  const preflightCheckedData = fixtureData();
  installMarketplacePluginForWorkspace(preflightCheckedData, "github", "regression_test");
  updateSkillIntegrationConfig(preflightCheckedData, "github", {
    enabled: true,
    mode: "real",
    accessToken: credentialFor("github"),
    connectionVerifiedAt: new Date().toISOString(),
    connectionVerificationRunId: "toolrun_github_preflight",
  });
  const verifiedGitHub = buildMarketplacePluginCatalogForClient(preflightCheckedData).find((entry) => entry.id === "github");
  assert.equal(verifiedGitHub.status, "ready", "provider must enter effective capabilities only after a recorded preflight");
  assert.equal(verifiedGitHub.effective, true);
  assert(buildPluginRuntimeLayers(preflightCheckedData).effectiveCapabilities.some((entry) => entry.providerId === "github"));
  updateSkillIntegrationConfig(preflightCheckedData, "github", { accessToken: credentialFor("github", "changed-token") });
  const credentialChangedGitHub = buildMarketplacePluginCatalogForClient(preflightCheckedData).find((entry) => entry.id === "github");
  assert.equal(credentialChangedGitHub.effective, false, "credential changes must invalidate prior provider verification");

  const originalFetch = global.fetch;
  const providerCalls = [];
  global.fetch = async (url, options = {}) => {
    const target = String(url || "");
    providerCalls.push({ target, method: options.method || "GET", body: String(options.body || "") });
    if (
      target === "https://github.com/login/oauth/access_token"
      || target === "https://oauth2.googleapis.com/token"
      || target === "https://api.figma.com/v1/oauth/token"
      || target === "https://api.canva.com/rest/v1/oauth/token"
    ) {
      return new Response(JSON.stringify({ access_token: `live-${providerCalls.length}-access`, refresh_token: `live-${providerCalls.length}-refresh`, expires_in: 3600 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (target === "https://api.github.com/user") {
      return new Response(JSON.stringify({ id: 101, login: "lamboo-qa", html_url: "https://github.com/lamboo-qa" }), { status: 200 });
    }
    if (target.startsWith("https://api.github.com/user/repos?")) {
      return new Response(JSON.stringify([{ id: 201, name: "lamboo-runtime", full_name: "lamboo-qa/lamboo-runtime" }]), { status: 200 });
    }
    if (target === "https://openidconnect.googleapis.com/v1/userinfo") {
      return new Response(JSON.stringify({ sub: "google-qa", email: "qa@lamboo.test", name: "Lamboo QA" }), { status: 200 });
    }
    if (target === "https://gmail.googleapis.com/gmail/v1/users/me/profile") {
      return new Response(JSON.stringify({ emailAddress: "qa@lamboo.test", messagesTotal: 3 }), { status: 200 });
    }
    if (target === "https://www.googleapis.com/drive/v3/about?fields=user") {
      return new Response(JSON.stringify({ user: { emailAddress: "qa@lamboo.test", displayName: "Lamboo QA" } }), { status: 200 });
    }
    if (target === "https://www.googleapis.com/calendar/v3/calendars/primary") {
      return new Response(JSON.stringify({ id: "primary", summary: "Lamboo QA Calendar", timeZone: "Asia/Shanghai" }), { status: 200 });
    }
    if (target === "https://www.googleapis.com/calendar/v3/calendars/primary/events" && String(options.method || "GET").toUpperCase() === "POST") {
      return new Response(JSON.stringify({ id: "calendar-event-qa", summary: "Pilot follow-up", htmlLink: "https://calendar.google.com/event?eid=qa" }), { status: 200 });
    }
    if (target === "https://www.googleapis.com/calendar/v3/calendars/primary/events/calendar-event-qa") {
      if (String(options.method || "GET").toUpperCase() === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ id: "calendar-event-qa", summary: "Pilot follow-up", htmlLink: "https://calendar.google.com/event?eid=qa" }), { status: 200 });
    }
    if (target === "https://api.figma.com/v1/me") {
      return new Response(JSON.stringify({ id: "figma-qa", email: "qa@lamboo.test", handle: "Lamboo QA" }), { status: 200 });
    }
    if (target === "https://api.canva.com/rest/v1/users/me/profile") {
      return new Response(JSON.stringify({ profile: { user_id: "canva-qa", display_name: "Lamboo QA" } }), { status: 200 });
    }
    throw new Error(`Unexpected provider regression request: ${target}`);
  };
  try {
    for (const id of FIRST_PROVIDER_IDS) {
      const providerData = fixtureData();
      installMarketplacePluginForWorkspace(providerData, id, "regression_test");
      const { session } = createIntegrationConnectionSession(providerData, { skillId: id }, { env: oauthEnv, origin: "http://127.0.0.1:4179" });
      const stateValue = new URL(session.authorizationUrl).searchParams.get("state");
      const callbackResult = await completeIntegrationOAuthCallback(providerData, id, { code: `code-${id}`, state: stateValue }, { env: oauthEnv, origin: "http://127.0.0.1:4179" });
      assert.equal(callbackResult.session.status, "select_resource");
      assert.equal(callbackResult.session.verification.connectionVerified, false, `${id} OAuth callback must not substitute for provider preflight`);
      assert.equal(providerData.profile.integrations[id].clientSecret || "", "", `${id} OAuth app secret must remain server configuration, not workspace data`);
      assert.equal(providerData.profile.integrations[id].clientId || "", "", `${id} OAuth app client id need not be copied into workspace data`);
      const beforePreflight = buildMarketplacePluginCatalogForClient(providerData).find((entry) => entry.id === id);
      assert.equal(beforePreflight.status, "needs_verification");
      assert.equal(beforePreflight.ownerStatusLabel, "已授权 · 待验证");
      assert.equal(beforePreflight.effective, false);
      const resourceId = callbackResult.session.resources[0].id;
      selectIntegrationConnectionResources(providerData, session.id, { resourceIds: [resourceId] }, { env: oauthEnv, origin: "http://127.0.0.1:4179" });
      const verified = await verifyIntegrationConnectionSession(providerData, session.id, {}, { env: oauthEnv, origin: "http://127.0.0.1:4179" });
      assert.equal(verified.session.status, "connected", `${id} should become connected after a real provider response`);
      assert.equal(verified.result.connectionVerified, true);
      const afterPreflight = buildMarketplacePluginCatalogForClient(providerData).find((entry) => entry.id === id);
      assert.equal(afterPreflight.status, "ready");
      assert.equal(afterPreflight.effective, true);
      assert(buildPluginRuntimeLayers(providerData).effectiveCapabilities.some((entry) => entry.providerId === id));
      if (id === "github") {
        const readRun = await executeSkillCapability(providerData, "github", { action: "list_repositories", limit: 1 }, { mode: "real" });
        assert.equal(readRun.toolRun.status, "completed", "GitHub read action should execute without a write approval");
        assert.deepEqual(readRun.toolRun.invocation?.permissions, ["network_read"]);
        const providerCallsBeforeWrite = providerCalls.length;
        const writeRun = await executeSkillCapability(providerData, "github", {
          action: "create_issue",
          owner: "lamboo-qa",
          repository: "lamboo-runtime",
          title: "Approval gate regression",
        }, { mode: "real" });
        assert.equal(writeRun.toolRun.status, "approval_required", "GitHub write action must pause for explicit approval");
        assert.deepEqual(writeRun.toolRun.invocation?.permissions, ["network_write"]);
        assert.equal(providerCalls.length, providerCallsBeforeWrite, "write approval must be checked before contacting GitHub");
      }
      if (id === "google_calendar") {
        const writeRun = await executeSkillCapability(providerData, "google_calendar", {
          action: "create_event",
          title: "Pilot follow-up",
          start: "2026-08-15T09:00:00+08:00",
          end: "2026-08-15T09:30:00+08:00",
          approved: true,
        }, { mode: "real" });
        assert.equal(writeRun.toolRun.status, "completed", "approved Google Calendar write should reach the real adapter");
        assert.equal(writeRun.toolRun.output.providerReceiptId, "calendar-event-qa", "calendar write must normalize the provider receipt");
        assert.equal(writeRun.toolRun.output.providerReceiptVerified, true);
        assert.equal(writeRun.toolRun.output.externalProviderContacted, true);
        const readBackRun = await executeSkillCapability(providerData, "google_calendar", {
          action: "get_event",
          eventId: writeRun.toolRun.output.providerReceiptId,
        }, { mode: "real" });
        assert.equal(readBackRun.toolRun.status, "completed", "Google Calendar event should be readable by its provider receipt");
        assert.equal(readBackRun.toolRun.output.event.id, "calendar-event-qa");
        assert.deepEqual(readBackRun.toolRun.invocation?.permissions, ["network_read"]);
        const deleteRun = await executeSkillCapability(providerData, "google_calendar", {
          action: "delete_event",
          eventId: writeRun.toolRun.output.providerReceiptId,
          approved: true,
        }, { mode: "real" });
        assert.equal(deleteRun.toolRun.status, "completed", "approved Google Calendar deletion should reach the real adapter");
        assert.equal(deleteRun.toolRun.output.providerReceiptId, "calendar-event-qa");
        assert.equal(deleteRun.toolRun.output.event.deleted, true);
        assert.equal(deleteRun.toolRun.output.providerReceiptVerified, true);
        assert.deepEqual(deleteRun.toolRun.invocation?.permissions, ["network_write"]);
      }
    }
  } finally {
    global.fetch = originalFetch;
  }
  const canvaTokenCall = providerCalls.find((call) => call.target === "https://api.canva.com/rest/v1/oauth/token");
  assert.match(canvaTokenCall?.body || "", /code_verifier=/, "Canva OAuth token exchange must include its PKCE verifier");

  const client = buildClientState(data);
  assert(FIRST_PROVIDER_IDS.every((id) => client.pluginMarketplaceCatalog.find((entry) => entry.id === id)?.installed));
  assert(FIRST_PROVIDER_IDS.every((id) => client.skillCapabilities.find((entry) => entry.id === id)?.status === "needs_config"));

  const app = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "styles.css"), "utf8");
  assert(app.includes("data-skill-market-query"));
  assert(app.includes("data-marketplace-install"));
  assert(app.includes("renderMarketplacePluginIcon"));
  assert(app.includes("renderIntegrationOAuthAdminSetup"));
  assert(app.includes("/api/plugin-marketplace/${encodeURIComponent(pluginId)}/install"));
  assert(app.includes("data-workspace-plugin-policy"));
  assert(app.includes("工作区已禁用"));
  assert(app.includes("MCP Runtime"));
  assert(css.includes("marketplace-directory-scroll"));
  assert(app.includes('data-scroll-key="skill-marketplace-directory"'), "marketplace rerenders must preserve the directory scroll position after install");

  console.log(`Plugin Marketplace regression passed: ${FIRST_PROVIDER_IDS.join(", ")} have verified packages, honest auth gates, and OAuth transactions.`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
