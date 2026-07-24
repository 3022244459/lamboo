#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const {
  evidenceRoot,
  latestRunDirectory,
  portableRelative,
  readJson,
  sha256File,
  writeJson,
} = require("./lib");

function evidence(fileName) {
  const filePath = path.join(evidenceRoot, fileName);
  if (!fs.existsSync(filePath)) return { fileName, exists: false, status: "missing", file: portableRelative(filePath) };
  try {
    const value = readJson(filePath);
    return {
      fileName,
      exists: true,
      status: value.status || "unknown",
      file: portableRelative(filePath),
      sha256: sha256File(filePath),
      value,
    };
  } catch {
    return { fileName, exists: true, status: "invalid_json", file: portableRelative(filePath) };
  }
}

const successDirectory = latestRunDirectory("complaint-success");
const reworkDirectory = latestRunDirectory("complaint-rework");
const approvalDirectory = latestRunDirectory("complaint-approval-blocked");
const coreIssues = [];
for (const [caseId, directory] of [
  ["complaint-success", successDirectory],
  ["complaint-rework", reworkDirectory],
  ["complaint-approval-blocked", approvalDirectory],
]) {
  if (!directory || !fs.existsSync(path.join(directory, "competition-run-report.json"))) {
    coreIssues.push(`${caseId}:missing`);
  }
}

const liveAgentTeams = evidence("agentteams-live.json");
const alibabaCloud = evidence("alibaba-cloud-skills.json");
const connector = evidence("enterprise-connector.json");
const businessValue = evidence("business-value.json");
const disclosedBlockers = [
  liveAgentTeams.status !== "passed" && `AgentTeams live evidence: ${liveAgentTeams.status}`,
  alibabaCloud.status !== "passed" && `Alibaba Cloud live evidence: ${alibabaCloud.status}`,
  connector.status !== "passed" && `Enterprise connector live evidence: ${connector.status}`,
  businessValue.status !== "passed" && `Business value evidence: ${businessValue.status}`,
].filter(Boolean);
const coreReady = coreIssues.length === 0 && businessValue.status === "passed";
const fullyLive = coreReady && disclosedBlockers.length === 0;
const report = {
  schemaVersion: "competition-demo-readiness.v1",
  generatedAt: new Date().toISOString(),
  status: fullyLive ? "ready" : coreReady ? "ready_with_disclosed_blockers" : "blocked",
  coreReady,
  fullyLive,
  coreIssues,
  disclosedBlockers,
  stageRoute: [
    { step: 1, title: "老板一句话与 CEO MissionPlan", source: "desktop_workbench" },
    { step: 2, title: "19 身份池与 6 人动态 Team", source: "competition/agentteams/identities/identity-catalog.json" },
    { step: 3, title: "HiClaw Team / Matrix / ToolRun 证据", source: liveAgentTeams.file },
    { step: 4, title: "QA 返工与高风险审批边界", source: reworkDirectory ? portableRelative(reworkDirectory) : "" },
    { step: 5, title: "PDF/JSON 产物哈希与量化价值", source: businessValue.file },
  ],
  fallback: {
    status: coreReady ? "ready" : "blocked",
    networkIndependent: true,
    claim: "deterministic replay only; never represented as a live provider call",
    successRun: successDirectory ? portableRelative(successDirectory) : "",
    reworkRun: reworkDirectory ? portableRelative(reworkDirectory) : "",
    approvalRun: approvalDirectory ? portableRelative(approvalDirectory) : "",
  },
  evidence: {
    liveAgentTeams: { status: liveAgentTeams.status, file: liveAgentTeams.file, sha256: liveAgentTeams.sha256 || "" },
    alibabaCloud: { status: alibabaCloud.status, file: alibabaCloud.file, sha256: alibabaCloud.sha256 || "" },
    connector: { status: connector.status, file: connector.file, sha256: connector.sha256 || "" },
    businessValue: { status: businessValue.status, file: businessValue.file, sha256: businessValue.sha256 || "" },
  },
  secretMaterialIncluded: false,
};
const outputPath = path.join(evidenceRoot, "demo-readiness.json");
writeJson(outputPath, report);
console.log(JSON.stringify({
  status: report.status,
  coreReady,
  fullyLive,
  disclosedBlockers,
  stageRoute: report.stageRoute,
  outputPath: portableRelative(outputPath),
  secretMaterialIncluded: false,
}, null, 2));
if (!coreReady) process.exitCode = 1;
