#!/usr/bin/env node
"use strict";

require("dotenv").config();
require("../../scripts/agentteams-runtime-env").loadAgentTeamsRuntimeEnvironment();

const crypto = require("crypto");
const path = require("path");
const { spawnSync } = require("child_process");
const { loadData } = require("../../server");
const { repoRoot } = require("./lib");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsedJson(text = "") {
  try {
    return JSON.parse(String(text || "").trim());
  } catch {
    return null;
  }
}

function runNode(relativeScript, args = []) {
  const result = spawnSync(process.execPath, [path.join(repoRoot, relativeScript), ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const payload = parsedJson(result.stderr) || parsedJson(result.stdout);
    const error = new Error(payload?.message || `${relativeScript} exited with status ${result.status}`);
    error.code = payload?.code || "COMPETITION_CHILD_COMMAND_FAILED";
    error.details = payload?.details || [];
    throw error;
  }
  return parsedJson(result.stdout) || {};
}

async function requestJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || `HTTP ${response.status}`);
    error.code = payload.code || "COMPETITION_HTTP_REQUEST_FAILED";
    error.details = payload.details || [];
    throw error;
  }
  return payload;
}

function workspaceState(accountId, missionId) {
  const root = loadData();
  const workspace = accountId === "local_account" ? root : root.accountWorkspaces?.[accountId];
  if (!workspace) throw Object.assign(new Error(`Account workspace not found: ${accountId}`), { code: "ACCOUNT_NOT_FOUND" });
  const mission = (workspace.missions || []).find((candidate) => candidate.id === missionId);
  if (!mission) throw Object.assign(new Error(`Mission not found: ${missionId}`), { code: "MISSION_NOT_FOUND" });
  return { workspace, mission };
}

function completedToolRunPackages(workspace, missionId) {
  return new Set((workspace.toolRuns || [])
    .filter((run) => run.missionId === missionId && run.status === "completed")
    .map((run) => String(run.input?.payload?.workPackageId || run.input?.workPackageId || ""))
    .filter(Boolean));
}

function progressSnapshot(workspace, mission) {
  const completed = completedToolRunPackages(workspace, mission.id);
  const tasks = mission.agentTeamsExecution?.bundle?.tasks || [];
  return {
    missionId: mission.id,
    missionStatus: mission.status || "",
    agentTeamsStatus: mission.agentTeamsExecution?.status || "",
    completedToolRunPackages: tasks.map((task) => task.id).filter((id) => completed.has(id)),
    selectedAgentCount: Number(mission.agentTeamsExecution?.dispatch?.team?.selectedAgentCount || 0),
    teamName: mission.agentTeamsExecution?.dispatch?.team?.name || "",
  };
}

async function main() {
  const baseUrl = argumentValue("--base-url", "http://127.0.0.1:4179").replace(/\/$/, "");
  const accountId = argumentValue(
    "--account-id",
    process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams",
  );
  const approve = process.argv.includes("--approve");
  const timeoutMs = Math.max(60000, Number(argumentValue("--timeout-ms", "900000")) || 900000);
  let missionId = argumentValue("--mission-id", "").trim();

  const health = await fetch(`${baseUrl}/api/health/ready`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!health?.ok) {
    throw Object.assign(new Error("Lamboo competition server is not ready. Run competition:hiclaw:configure and competition:server:start first."), {
      code: "LAMBOO_COMPETITION_SERVER_NOT_READY",
    });
  }

  if (!missionId) {
    const seeded = runNode("scripts/seed-complaint-closure-replay.js", ["--account-id", accountId]);
    missionId = String(seeded.missionId || "").trim();
    if (!missionId) throw Object.assign(new Error("Replay seed did not return a mission id"), { code: "MISSION_SEED_FAILED" });
  }

  const sessionToken = crypto.randomBytes(32).toString("hex");
  const authSecret = process.env.APP_AUTH_SECRET
    || process.env.DEEPSEEK_API_KEY
    || process.env.GEMINI_API_KEY
    || "lamboo-local-auth-secret";
  const sessionHash = crypto.createHmac("sha256", authSecret).update(sessionToken).digest("hex");
  await requestJson(`${baseUrl}/api/account/login`, {
    accountId,
    email: "agentteams-demo@local.runtime",
    displayName: "AgentTeams Demo Owner",
    workspaceName: "Lamboo AgentTeams Live",
    loginMethod: "local_runtime_operator",
    sessionHash,
    plan: "enterprise",
    subscriptionStatus: "active",
  });
  const headers = { "X-Session-Token": sessionToken };

  let snapshot = workspaceState(accountId, missionId);
  if (!snapshot.mission.agentTeamsExecution?.dispatch?.team?.leaderRoomId) {
    await requestJson(
      `${baseUrl}/api/missions/${encodeURIComponent(missionId)}/work-packages/run`,
      { executionEngine: "agentteams" },
      headers,
    );
  }

  const startedAt = Date.now();
  let pollCount = 0;
  let approvalRecorded = Boolean(
    workspaceState(accountId, missionId).mission.agentTeamsExecution?.approvalDecisions
      ?.some((record) => record.workPackageId === "governed_action" && record.decision === "approve"),
  );
  let lastProgress = "";
  while (Date.now() - startedAt < timeoutMs) {
    pollCount += 1;
    await requestJson(
      `${baseUrl}/api/missions/${encodeURIComponent(missionId)}/agentteams/sync`,
      {
        longPollMs: 1000,
        nudgeLeader: pollCount === 1 || pollCount % 6 === 0,
      },
      headers,
    );
    snapshot = workspaceState(accountId, missionId);
    const progress = progressSnapshot(snapshot.workspace, snapshot.mission);
    const progressKey = JSON.stringify(progress);
    if (progressKey !== lastProgress) {
      process.stderr.write(`${JSON.stringify({ status: "progress", ...progress, secretMaterialIncluded: false })}\n`);
      lastProgress = progressKey;
    }

    if (snapshot.mission.status === "completed" && snapshot.mission.acceptanceReport?.passed === true) break;

    const completed = completedToolRunPackages(snapshot.workspace, missionId);
    const approvalPrerequisitesReady = ["complaint_intake", "enterprise_context", "resolution_policy"]
      .every((workPackageId) => completed.has(workPackageId));
    if (
      approve
      && !approvalRecorded
      && approvalPrerequisitesReady
      && snapshot.mission.agentTeamsExecution?.status === "approval_required"
    ) {
      await requestJson(
        `${baseUrl}/api/missions/${encodeURIComponent(missionId)}/work-packages/governed_action/approval`,
        {
          action: "approve",
          reason: "Competition replay owner approved the synthetic policy plan. This does not authorize or claim a real refund or financial transfer.",
          decidedBy: "competition-replay-owner",
        },
        headers,
      );
      approvalRecorded = true;
      process.stderr.write(`${JSON.stringify({
        status: "approval_recorded",
        missionId,
        workPackageId: "governed_action",
        externalFinancialAuthorization: false,
        secretMaterialIncluded: false,
      })}\n`);
    }

    if (
      !approve
      && approvalPrerequisitesReady
      && snapshot.mission.agentTeamsExecution?.status === "approval_required"
    ) {
      console.log(JSON.stringify({
        status: "approval_required",
        missionId,
        workPackageId: "governed_action",
        nextCommand: `npm run competition:agentteams:live -- --mission-id ${missionId} --approve`,
        secretMaterialIncluded: false,
      }, null, 2));
      return;
    }
    await delay(5000);
  }

  snapshot = workspaceState(accountId, missionId);
  if (!(snapshot.mission.status === "completed" && snapshot.mission.acceptanceReport?.passed === true)) {
    throw Object.assign(new Error(`AgentTeams mission did not reach verified completion within ${timeoutMs} ms`), {
      code: "AGENTTEAMS_LIVE_TIMEOUT",
      details: [progressSnapshot(snapshot.workspace, snapshot.mission)],
    });
  }
  const exported = runNode("competition/scripts/export-live-evidence.js", ["--mission-id", missionId]);
  console.log(JSON.stringify({
    status: exported.status,
    missionId,
    teamName: snapshot.mission.agentTeamsExecution?.dispatch?.team?.name || "",
    selectedAgentCount: Number(snapshot.mission.agentTeamsExecution?.dispatch?.team?.selectedAgentCount || 0),
    approvalRecorded,
    liveRuntimeClaim: exported.liveRuntimeClaim === true,
    evidencePath: exported.outputPath || "competition/evidence/agentteams-live.json",
    secretMaterialIncluded: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "COMPETITION_AGENTTEAMS_LIVE_FAILED",
    message: error.message,
    details: error.details || [],
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
});
