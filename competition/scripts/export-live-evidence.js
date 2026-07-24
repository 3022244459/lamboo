#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const {
  evidenceRoot,
  portableRelative,
  repoRoot,
  writeJson,
} = require("./lib");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function allMissions(root) {
  const missions = [...(root.missions || [])];
  for (const [accountId, workspace] of Object.entries(root.accountWorkspaces || {})) {
    for (const mission of workspace.missions || []) missions.push({ ...mission, __accountId: accountId });
  }
  return missions;
}

function countBy(items, selector) {
  const counts = {};
  for (const item of items || []) {
    const key = String(selector(item) || "unknown");
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

function safeArtifactRecord(item = {}) {
  const filePath = String(item.path || item.filePath || "").trim();
  const exists = Boolean(filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile());
  return {
    type: item.type || item.kind || item.mediaType || "",
    label: item.label || item.name || item.relativePath || "",
    fileName: filePath ? path.basename(filePath) : "",
    exists,
    bytes: exists ? fs.statSync(filePath).size : 0,
    sha256: exists ? crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex") : "",
    status: item.status || (exists ? "completed" : ""),
  };
}

const dataFile = path.resolve(argumentValue("--data-file", path.join(repoRoot, "data", "workflow-data.json")));
if (!fs.existsSync(dataFile)) {
  console.error(JSON.stringify({ status: "failed", code: "WORKFLOW_DATA_NOT_FOUND", dataFile: portableRelative(dataFile) }, null, 2));
  process.exit(1);
}

const root = JSON.parse(fs.readFileSync(dataFile, "utf8"));
const requestedMissionId = argumentValue("--mission-id", "").trim();
const candidates = allMissions(root)
  .filter((mission) => mission.agentTeamsExecution)
  .sort((left, right) => String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")));
const mission = requestedMissionId
  ? candidates.find((candidate) => candidate.id === requestedMissionId)
  : candidates.find((candidate) => candidate.status === "completed" && candidate.acceptanceReport?.passed === true);

if (!mission) {
  console.error(JSON.stringify({ status: "failed", code: "LIVE_AGENTTEAMS_MISSION_NOT_FOUND", requestedMissionId }, null, 2));
  process.exit(1);
}

const agentTeams = mission.agentTeamsExecution || {};
const dispatch = agentTeams.dispatch || {};
const events = Array.isArray(agentTeams.events) ? agentTeams.events : [];
const skillExecutions = Array.isArray(mission.skillExecutions) ? mission.skillExecutions : [];
const workspace = mission.__accountId ? root.accountWorkspaces?.[mission.__accountId] : root;
const missionToolRuns = (workspace?.toolRuns || []).filter((toolRun) => toolRun.missionId === mission.id);
const latestCompletedToolRun = (workPackageId) => missionToolRuns
  .filter((toolRun) => (
    toolRun.status === "completed"
    && String(toolRun.input?.payload?.workPackageId || "") === workPackageId
  ))
  .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")))[0] || null;
const governedActionRun = latestCompletedToolRun("governed_action");
const caseDeliveryRun = latestCompletedToolRun("case_delivery");
const approvalRecords = Array.isArray(mission.approvalRecords) ? mission.approvalRecords : [];
const governedAction = governedActionRun?.output?.actionRecord || {};
const recordedApproval = approvalRecords.find((record) => (
  record.workPackageId === "governed_action" && record.decision === "approved"
)) || null;
const checks = {
  engineIsAgentTeams: agentTeams.engine === "agentteams",
  teamWasActive: dispatch.team?.phase === "Active",
  controllerReceiptRecorded: (dispatch.receipts || []).some((receipt) => ["create_team", "update_team"].includes(receipt.operation) && receipt.httpStatus >= 200 && receipt.httpStatus < 300),
  matrixHandoffRecorded: Boolean(dispatch.handoff?.matrixEventId),
  runtimeEventsRecorded: events.length > 0,
  workPackagesEvidenceReady: mission.workPackageExecution?.evidenceReady === true,
  independentAcceptancePassed: mission.acceptanceReport?.passed === true,
  missionCompleted: mission.status === "completed" && agentTeams.status === "completed",
  governedApprovalBoundary: Boolean(
    events.some((event) => event.workPackageId === "governed_action" && event.status === "approval_required")
    && recordedApproval
    && governedActionRun
    && governedAction.financialActionsExecuted === false
    && governedAction.financialExecutionStatus === "needs_financial_authorization"
  ),
};
const liveRuntimeClaim = Object.values(checks).every(Boolean);
const artifactCandidates = [
  ...(mission.workPackageArtifacts || []),
  ...((caseDeliveryRun?.output?.files || []).map((file) => ({ ...file, status: "completed" }))),
];

const report = {
  schemaVersion: "competition-agentteams-live-evidence.v1",
  generatedAt: new Date().toISOString(),
  source: "persisted_lamboo_runtime_state",
  status: liveRuntimeClaim ? "passed" : "failed",
  liveRuntimeClaim,
  accountId: mission.__accountId || "local_account",
  mission: {
    id: mission.id,
    title: mission.title,
    status: mission.status,
    createdAt: mission.createdAt,
    updatedAt: mission.updatedAt,
    traceId: agentTeams.traceId || "",
  },
  runtime: {
    engine: agentTeams.engine || "",
    runtimeRef: dispatch.runtimeRef || mission.workPackageExecution?.runtimeRef || "",
    agentTeamsStatus: agentTeams.status || "",
    team: {
      name: dispatch.team?.name || "",
      phase: dispatch.team?.phase || "",
      leaderName: dispatch.team?.leaderName || "",
      selectedAgentCount: Number(dispatch.team?.selectedAgentCount || agentTeams.bundle?.selectedAgents?.length || 0),
    },
    dispatch: {
      status: dispatch.status || "",
      code: dispatch.code || "",
      completed: Boolean(dispatch.completed),
      handoffRecorded: Boolean(dispatch.handoff?.matrixEventId),
      receipts: (dispatch.receipts || []).map((receipt) => ({
        operation: receipt.operation || "",
        httpStatus: Number(receipt.httpStatus || 0),
        teamName: receipt.teamName || "",
        phase: receipt.phase || "",
      })),
    },
  },
  collaboration: {
    eventCount: events.length,
    eventTypeCounts: countBy(events, (event) => event.type),
    eventStatusCounts: countBy(events, (event) => event.status),
    workPackageExecution: {
      status: mission.workPackageExecution?.status || "",
      passed: Boolean(mission.workPackageExecution?.passed),
      completed: Boolean(mission.workPackageExecution?.completed),
      evidenceReady: Boolean(mission.workPackageExecution?.evidenceReady),
      taskCount: Number(mission.workPackageExecution?.taskCount || 0),
      selectedAgentCount: Number(mission.workPackageExecution?.selectedAgentCount || 0),
    },
  },
  skills: skillExecutions.map((execution) => ({
    toolRunId: execution.id || execution.toolRunId || "",
    skillId: execution.skillId || "",
    workPackageId: execution.workPackageId || "",
    status: execution.status || "",
  })),
  acceptance: {
    passed: Boolean(mission.acceptanceReport?.passed),
    score: mission.acceptanceReport?.score ?? null,
    failedCount: Array.isArray(mission.acceptanceReport?.failed) ? mission.acceptanceReport.failed.length : 0,
  },
  governance: {
    approvalRequiredObserved: events.some((event) => (
      event.workPackageId === "governed_action" && event.status === "approval_required"
    )),
    approvalRecorded: Boolean(recordedApproval),
    approvalRecord: recordedApproval ? {
      id: recordedApproval.id || "",
      workPackageId: recordedApproval.workPackageId || "",
      decision: recordedApproval.decision || "",
      riskLevel: recordedApproval.riskLevel || "",
      source: recordedApproval.source || "",
      leaderDispatchRecorded: recordedApproval.agentTeamsDispatch?.status === "sent",
    } : null,
    externalFinancialAuthorization: governedAction.financialExecutionStatus === "executed",
    financialActionsExecuted: governedAction.financialActionsExecuted === true,
    financialExecutionStatus: governedAction.financialExecutionStatus || "",
  },
  artifacts: artifactCandidates
    .map(safeArtifactRecord)
    .filter((artifact) => artifact.fileName || artifact.label || artifact.type || artifact.exists),
  checks,
  secretMaterialIncluded: false,
};

const outputPath = path.resolve(argumentValue("--output", path.join(evidenceRoot, "agentteams-live.json")));
writeJson(outputPath, report);
console.log(JSON.stringify({
  status: report.status,
  missionId: report.mission.id,
  liveRuntimeClaim,
  selectedAgentCount: report.runtime.team.selectedAgentCount,
  eventCount: report.collaboration.eventCount,
  skillExecutionCount: report.skills.length,
  outputPath: portableRelative(outputPath),
  secretMaterialIncluded: false,
}, null, 2));
if (!liveRuntimeClaim) process.exitCode = 1;
