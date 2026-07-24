#!/usr/bin/env node
"use strict";

require("dotenv").config();
require("./agentteams-runtime-env").loadAgentTeamsRuntimeEnvironment();

const { loadData } = require("../server");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function redact(value = "") {
  return String(value)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [REDACTED]")
    .replace(/((?:api[_-]?key|access[_-]?token|gateway[_-]?key|secret)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]")
    .slice(0, 1200);
}

function missionFromWorkspace(root, accountId, missionId) {
  const workspace = accountId === "local_account" ? root : root.accountWorkspaces?.[accountId];
  if (!workspace) throw Object.assign(new Error(`Account workspace not found: ${accountId}`), { code: "ACCOUNT_NOT_FOUND" });
  const mission = (workspace.missions || []).find((candidate) => candidate.id === missionId);
  if (!mission) throw Object.assign(new Error(`Mission not found: ${missionId}`), { code: "MISSION_NOT_FOUND" });
  return mission;
}

async function main() {
  const missionId = argumentValue("--mission-id", process.argv[2] || "").trim();
  if (!missionId || missionId.startsWith("--")) {
    throw new Error("Usage: node scripts/inspect-agentteams-room.js --mission-id <mission-id>");
  }
  const accountId = argumentValue(
    "--account-id",
    process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams",
  );
  const mission = missionFromWorkspace(loadData(), accountId, missionId);
  const roomId = argumentValue(
    "--room-id",
    mission.agentTeamsExecution?.dispatch?.team?.leaderRoomId || "",
  ).trim();
  if (!roomId) throw Object.assign(new Error("Mission has no AgentTeams Leader Room"), { code: "LEADER_ROOM_REQUIRED" });
  const matrixUrl = String(process.env.HICLAW_MATRIX_URL || "").replace(/\/$/, "");
  const matrixAccessToken = String(process.env.HICLAW_MATRIX_ACCESS_TOKEN || "");
  if (!matrixUrl || !matrixAccessToken) throw Object.assign(new Error("Matrix runtime configuration is missing"), { code: "MATRIX_CONFIG_REQUIRED" });
  const limit = Math.max(1, Math.min(100, Number(argumentValue("--limit", "30")) || 30));
  const url = `${matrixUrl}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=${limit}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${matrixAccessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(`Matrix HTTP ${response.status}`), { code: "MATRIX_MESSAGES_FAILED" });
  const events = (payload.chunk || [])
    .filter((event) => event.type === "m.room.message")
    .map((event) => ({
      eventId: String(event.event_id || ""),
      sender: String(event.sender || ""),
      timestamp: Number(event.origin_server_ts || 0),
      body: redact(event.content?.body || ""),
    }));
  console.log(JSON.stringify({
    status: "ready",
    missionId,
    roomId,
    messageCount: events.length,
    events,
    secretMaterialIncluded: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "AGENTTEAMS_ROOM_INSPECTION_FAILED",
    message: error.message,
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
});
