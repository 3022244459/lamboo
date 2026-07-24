#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const {
  evidenceRoot,
  latestRunDirectory,
  portableRelative,
  readJson,
  reportsRoot,
  sha256File,
  writeJson,
} = require("./lib");

const expected = {
  "complaint-success": "completed",
  "complaint-rework": "completed_after_rework",
  "complaint-approval-blocked": "approval_required",
};

function verification(id, passed, evidence = {}, blocking = true) {
  return { id, passed: Boolean(passed), blocking, evidence };
}

function verifyRun(caseId, expectedOutcome) {
  const directory = latestRunDirectory(caseId);
  if (!directory) return { caseId, status: "missing", passed: false, issues: ["RUN_DIRECTORY_MISSING"] };
  const reportPath = path.join(directory, "competition-run-report.json");
  const report = readJson(reportPath);
  const issues = [];
  if (report.status !== "passed") issues.push("RUN_REPORT_NOT_PASSED");
  if (report.actualOutcome !== expectedOutcome) issues.push("OUTCOME_MISMATCH");
  if (report.fullIdentityPoolSize !== 19) issues.push("IDENTITY_POOL_MISMATCH");
  if (Number(report.selectedAgentCount || 0) < 3) issues.push("TOO_FEW_SELECTED_AGENTS");
  if (report.secretMaterialIncluded !== false) issues.push("SECRET_MATERIAL_FLAG_INVALID");
  if (expectedOutcome === "completed" && report.qaPassed !== true) issues.push("QA_NOT_PASSED");
  if (expectedOutcome === "completed_after_rework" && !(report.qaPassed === true && report.reworkCount >= 1)) issues.push("REWORK_RECOVERY_NOT_PROVEN");
  if (expectedOutcome === "approval_required" && !(report.approvalTriggerCount >= 1 && report.qaPassed === null)) issues.push("APPROVAL_BLOCK_NOT_PROVEN");

  for (const relative of [
    "mission-plan.json",
    "agent-identities.json",
    "work-package-dag.json",
    "trace.json",
    "metrics.json",
    "qa-report.json",
    "delivery-manifest.json",
  ]) {
    if (!fs.existsSync(path.join(directory, relative))) issues.push(`MISSING_${relative.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`);
  }
  const manifestPath = path.join(directory, "delivery-manifest.json");
  if (fs.existsSync(manifestPath)) {
    const manifest = readJson(manifestPath);
    for (const artifact of manifest.files || []) {
      const artifactPath = path.join(directory, artifact.relativePath || "");
      if (!fs.existsSync(artifactPath)) {
        issues.push(`ARTIFACT_MISSING:${artifact.relativePath}`);
        continue;
      }
      if (fs.statSync(artifactPath).size !== artifact.bytes) issues.push(`ARTIFACT_SIZE_MISMATCH:${artifact.relativePath}`);
      if (sha256File(artifactPath) !== artifact.sha256) issues.push(`ARTIFACT_SHA256_MISMATCH:${artifact.relativePath}`);
    }
  }
  return {
    caseId,
    status: issues.length ? "failed" : "passed",
    passed: issues.length === 0,
    directory: portableRelative(directory),
    missionId: report.missionId || "",
    traceId: report.traceId || "",
    actualOutcome: report.actualOutcome || "",
    issues,
  };
}

function evidenceStatus(fileName, predicate) {
  const filePath = path.join(evidenceRoot, fileName);
  if (!fs.existsSync(filePath)) return { passed: false, status: "missing", file: portableRelative(filePath) };
  try {
    const report = readJson(filePath);
    return {
      passed: Boolean(predicate(report)),
      status: report.status || "unknown",
      file: portableRelative(filePath),
      code: report.code || "",
    };
  } catch (error) {
    return { passed: false, status: "invalid_json", file: portableRelative(filePath), error: error.message };
  }
}

const runs = Object.entries(expected).map(([caseId, outcome]) => verifyRun(caseId, outcome));
const liveAgentTeams = evidenceStatus("agentteams-live.json", (report) => report.status === "passed" && report.liveRuntimeClaim === true);
const alibabaSkills = evidenceStatus("alibaba-cloud-skills.json", (report) => (
  report.status === "passed"
  && Array.isArray(report.skills)
  && report.skills.length === 3
  && report.skills.every((skill) => skill.status === "completed" && skill.realProviderCall === true)
));
const enterpriseConnector = evidenceStatus("enterprise-connector.json", (report) => report.status === "passed" && report.realProviderCall === true);
const businessValue = evidenceStatus("business-value.json", (report) => report.status === "passed" && report.observed && report.modeled);
const secretScanPath = path.join(reportsRoot, "secret-scan-latest.json");
const secretScan = fs.existsSync(secretScanPath)
  ? (() => {
      const report = readJson(secretScanPath);
      return { passed: report.status === "passed", status: report.status, file: portableRelative(secretScanPath) };
    })()
  : { passed: false, status: "missing", file: portableRelative(secretScanPath) };

const checks = [
  verification("all_replay_cases", runs.every((run) => run.passed), { runs }),
  verification("live_agentteams", liveAgentTeams.passed, liveAgentTeams),
  verification("three_real_alibaba_cloud_skills", alibabaSkills.passed, alibabaSkills),
  verification("real_enterprise_connector", enterpriseConnector.passed, enterpriseConnector),
  verification("business_value_quantified", businessValue.passed, businessValue),
  verification("secret_scan_passed", secretScan.passed, secretScan),
];
const failures = checks.filter((item) => item.blocking && !item.passed);
const report = {
  schemaVersion: "competition-verification.v1",
  generatedAt: new Date().toISOString(),
  status: failures.length ? "failed" : "passed",
  checks,
  blockingFailureIds: failures.map((item) => item.id),
  secretMaterialIncluded: false,
};
const outputPath = path.join(reportsRoot, "verification-latest.json");
writeJson(outputPath, report);
console.log(JSON.stringify({ ...report, reportPath: portableRelative(outputPath) }, null, 2));
if (failures.length) process.exitCode = 1;
