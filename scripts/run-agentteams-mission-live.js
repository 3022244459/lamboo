#!/usr/bin/env node
"use strict";

require("dotenv").config();
require("./agentteams-runtime-env").loadAgentTeamsRuntimeEnvironment();

const crypto = require("crypto");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || `HTTP ${response.status}`);
    error.code = payload.code || "HTTP_REQUEST_FAILED";
    error.statusCode = response.status;
    error.details = payload.details || [];
    throw error;
  }
  return payload;
}

async function main() {
  const missionId = argumentValue("--mission-id", process.argv[2] || "").trim();
  if (!missionId || missionId.startsWith("--")) {
    throw new Error("Usage: node scripts/run-agentteams-mission-live.js --mission-id <mission-id>");
  }
  const baseUrl = argumentValue("--base-url", "http://127.0.0.1:4179").replace(/\/$/, "");
  const accountId = argumentValue(
    "--account-id",
    process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams",
  );
  const syncOnly = process.argv.includes("--sync-only");
  const nudgeLeader = process.argv.includes("--nudge-leader");
  const mcpRecovered = process.argv.includes("--mcp-recovered");
  const approveWorkPackage = argumentValue("--approve-work-package", "").trim();
  const rejectWorkPackage = argumentValue("--reject-work-package", "").trim();
  const longPollMs = Math.max(0, Number(argumentValue("--long-poll-ms", "0")) || 0);
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const authSecret = process.env.APP_AUTH_SECRET
    || process.env.DEEPSEEK_API_KEY
    || process.env.GEMINI_API_KEY
    || "lamboo-local-auth-secret";
  const sessionHash = crypto.createHmac("sha256", authSecret).update(sessionToken).digest("hex");

  await postJson(`${baseUrl}/api/account/login`, {
    accountId,
    email: "agentteams-demo@local.runtime",
    displayName: "AgentTeams Demo Owner",
    workspaceName: "Lamboo AgentTeams Live",
    loginMethod: "local_runtime_operator",
    sessionHash,
    plan: "enterprise",
    subscriptionStatus: "active",
  });

  const approvalWorkPackage = approveWorkPackage || rejectWorkPackage;
  if (approvalWorkPackage) {
    const decision = approveWorkPackage ? "approve" : "reject";
    const result = await postJson(
      `${baseUrl}/api/missions/${encodeURIComponent(missionId)}/work-packages/${encodeURIComponent(approvalWorkPackage)}/approval`,
      {
        action: decision,
        reason: argumentValue("--decision-reason", "Owner reviewed the verified complaint context and policy plan."),
        decidedBy: "agentteams-demo-owner",
      },
      { "X-Session-Token": sessionToken },
    );
    console.log(JSON.stringify({
      status: result.approvalRecord?.decision || "unknown",
      missionId,
      workPackageId: approvalWorkPackage,
      approvalRecordId: result.approvalRecord?.id || "",
      leaderDispatchStatus: result.agentTeamsDispatch?.status || "",
      missionStatus: result.mission?.status || "",
      secretMaterialIncluded: false,
    }, null, 2));
    return;
  }

  const result = syncOnly
    ? await postJson(
      `${baseUrl}/api/missions/${encodeURIComponent(missionId)}/agentteams/sync`,
      {
        longPollMs,
        nudgeLeader,
        infrastructureRecovery: mcpRecovered
          ? {
              code: "MCP_AUTHORIZATION_RESTORED",
              verified: true,
              detail: "The assigned HiClaw Worker can discover the configured lamboo-skill-runtime MCP tools.",
            }
          : null,
      },
      { "X-Session-Token": sessionToken },
    )
    : await postJson(
      `${baseUrl}/api/missions/${encodeURIComponent(missionId)}/work-packages/run`,
      { executionEngine: "agentteams" },
      { "X-Session-Token": sessionToken },
    );
  if (syncOnly) {
    console.log(JSON.stringify({
      status: result.agentTeamsSync?.status || result.mission?.agentTeamsExecution?.status || "unknown",
      missionId,
      matrixEventCount: Number(result.agentTeamsSync?.matrixEventCount || 0),
      eventCount: Array.isArray(result.events) ? result.events.length : 0,
      events: (result.events || []).map((event) => ({
        workPackageId: event.workPackageId || "",
        status: event.status || "",
        evidenceRefs: event.evidenceRefs || [],
        sender: event.sender || event.senderId || "",
      })),
      missionStatus: result.mission?.status || "",
      leaderReconcileStatus: result.mission?.agentTeamsExecution?.lastReconcileDispatch?.status || "",
      infrastructureRecoveryCode: result.mission?.agentTeamsExecution?.lastInfrastructureRecovery?.code || "",
      secretMaterialIncluded: false,
    }, null, 2));
    return;
  }
  const execution = result.agentTeamsExecution || {};
  const selected = execution.bundle?.selectedAgents
    || execution.bundle?.staffing?.selectedAgents
    || execution.bundle?.staffing?.assignments
    || [];
  console.log(JSON.stringify({
    status: execution.status || result.workPackageExecution?.status || "unknown",
    missionId,
    engine: result.workPackageExecution?.engine || "agentteams",
    runtimeRef: execution.runtimeRef || "",
    teamName: execution.dispatch?.team?.name || "",
    selectedAgentCount: execution.dispatch?.team?.selectedAgentCount ?? selected.length,
    selectedAgentIds: selected.map((item) => item.agentId || item.lambooAgentId || item.id).filter(Boolean),
    handoffEventRecorded: Boolean(execution.dispatch?.handoff?.matrixEventId),
    secretMaterialIncluded: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "AGENTTEAMS_LIVE_RUN_FAILED",
    message: error.message,
    statusCode: error.statusCode || 0,
    details: error.details || [],
  }, null, 2));
  process.exitCode = 1;
});
