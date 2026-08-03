require("./agentteams-runtime-env").loadAgentTeamsRuntimeEnvironment();

const {
  HICLAW_RUNTIME_REF,
  applyHiClawExecutionBundle,
  buildAgentTeamsExecutionBundle,
  preflightHiClawRuntime,
} = require("../packages/agentteams-adapter");

function flag(name) {
  return process.argv.slice(2).includes(name);
}

function enabled(value) {
  return ["1", "true", "yes", "on"].includes(String(value || "").trim().toLowerCase());
}

function runtimeConfigFromEnvironment() {
  return {
    controllerUrl: process.env.HICLAW_CONTROLLER_URL || "",
    controllerToken: process.env.HICLAW_AUTH_TOKEN || "",
    allowUnauthenticatedController: enabled(process.env.HICLAW_ALLOW_UNAUTHENTICATED_CONTROLLER),
    matrixUrl: process.env.HICLAW_MATRIX_URL || "",
    matrixAccessToken: process.env.HICLAW_MATRIX_ACCESS_TOKEN || "",
    matrixE2EE: enabled(process.env.HICLAW_MATRIX_E2EE),
    matrixCryptoAdapter: enabled(process.env.HICLAW_MATRIX_CRYPTO_ADAPTER_CONFIGURED) ? { configured: true } : null,
    runtimeRef: process.env.HICLAW_RUNTIME_REF || HICLAW_RUNTIME_REF,
  };
}

function mcpConfigFromEnvironment() {
  const url = String(process.env.LAMBOO_AGENTTEAMS_MCP_URL || "").trim();
  const tokenConfigured = Boolean(process.env.LAMBOO_AGENTTEAMS_MCP_TOKEN || process.env.HICLAW_GATEWAY_KEY);
  const hiclawTokenReviewConfigured = enabled(process.env.LAMBOO_AGENTTEAMS_MCP_TRUST_HICLAW_TOKENS);
  const accountIdConfigured = Boolean(process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID);
  const missing = [];
  if (!url) missing.push("LAMBOO_AGENTTEAMS_MCP_URL_REQUIRED");
  if (!tokenConfigured && !hiclawTokenReviewConfigured) missing.push("LAMBOO_AGENTTEAMS_MCP_AUTH_REQUIRED");
  if (!accountIdConfigured) missing.push("LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID_REQUIRED");
  return {
    status: missing.length ? "needs_config" : "ready",
    url,
    tokenConfigured,
    hiclawTokenReviewConfigured,
    accountIdConfigured,
    missing,
    secretMaterialIncluded: false,
  };
}

function smokeMissionPlan(options = {}) {
  const largeTransportSuffix = options.largeTransport
    ? `\n\nTransport integrity fixture: ${"任务合同必须完整重组、校验摘要后才能执行。".repeat(3200)}`
    : "";
  return {
    id: process.env.HICLAW_SMOKE_MISSION_ID || (options.largeTransport ? "agentteams_live_large_smoke" : "agentteams_live_smoke"),
    title: "AgentTeams live smoke",
    planVersion: "mission-plan.v2",
    tasks: [
      {
        id: "research",
        executionProtocol: "universal-agent.v1",
        goal: `整理一份带来源的 AgentTeams Runtime 联调状态摘要${largeTransportSuffix}`,
        requiredCapabilities: ["web_research", "evidence_synthesis"],
        inputs: ["context://agentteams-live-smoke"],
        expectedOutput: "带证据引用的 Markdown 状态摘要",
        acceptanceCriteria: ["摘要包含运行时版本、Team 状态和可追溯证据"],
      },
      {
        id: "qa",
        executionProtocol: "universal-agent.v1",
        goal: "核验联调摘要和 AgentTeams 调度证据",
        requiredCapabilities: ["artifact_validation", "regression_testing"],
        dependsOn: ["research"],
        inputs: ["work-package://research"],
        expectedOutput: "QA 验收结论和证据清单",
        acceptanceCriteria: ["不得把 dispatched 状态误报为 completed"],
        reworkTargets: ["research"],
      },
    ],
  };
}

async function main() {
  const largeTransport = flag("--large");
  const runtimeConfig = runtimeConfigFromEnvironment();
  const preflight = await preflightHiClawRuntime(runtimeConfig);
  const mcp = mcpConfigFromEnvironment();
  console.log(JSON.stringify({ hiclaw: preflight, lambooSkillRuntimeMcp: mcp }, null, 2));
  if (preflight.status !== "ready" || mcp.status !== "ready") {
    process.exitCode = 1;
    return;
  }
  if (!flag("--apply")) {
    console.log("HiClaw preflight passed. Re-run with --apply to create/update the smoke Team and dispatch the mission.");
    return;
  }

  const bundle = buildAgentTeamsExecutionBundle(smokeMissionPlan({ largeTransport }), {
    runtimeConfig,
    hiclaw: {
      model: process.env.HICLAW_DEFAULT_MODEL || "",
      workerRuntime: process.env.HICLAW_DEFAULT_WORKER_RUNTIME || "",
      mcpServers: [{ name: "lamboo-skill-runtime", url: mcp.url, transport: "http" }],
      leaderMcpServers: [{ name: "lamboo-skill-runtime", url: mcp.url, transport: "http" }],
      humanMembers: process.env.HICLAW_COORDINATOR_MATRIX_USER_ID
        ? [{
          name: process.env.HICLAW_COORDINATOR_NAME || "lamboo-approver",
          matrixUserId: process.env.HICLAW_COORDINATOR_MATRIX_USER_ID,
          role: "coordinator",
        }]
        : [],
    },
  });
  if (bundle.validation.status !== "ready") {
    console.error(JSON.stringify(bundle.validation, null, 2));
    process.exitCode = 1;
    return;
  }
  const result = await applyHiClawExecutionBundle(bundle, runtimeConfig, {
    maxPollAttempts: Number(process.env.HICLAW_APPLY_POLL_ATTEMPTS || 30),
    pollIntervalMs: Number(process.env.HICLAW_APPLY_POLL_INTERVAL_MS || 2000),
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== "dispatched") process.exitCode = 1;
  if (largeTransport && !(result.handoff?.transportMode === "matrix_chunks" && result.handoff?.chunkCount > 1)) {
    console.error("Large transport smoke did not use traceable Matrix chunks.");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
