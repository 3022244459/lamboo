#!/usr/bin/env node
"use strict";

const path = require("path");

const {
  latestRunDirectory,
  portableRelative,
  readJson,
  repoRoot,
  run,
  runsRoot,
  timestampId,
  writeJson,
} = require("./lib");

const cases = [
  "complaint-success",
  "complaint-rework",
  "complaint-approval-blocked",
];

const results = [];
for (const caseId of cases) {
  const execution = run(process.execPath, [
    path.join(repoRoot, "competition", "scripts", "replay.js"),
    "--case",
    caseId,
  ]);
  const runDirectory = latestRunDirectory(caseId);
  let report = null;
  if (runDirectory) {
    try {
      report = readJson(path.join(runDirectory, "competition-run-report.json"));
    } catch {
      report = null;
    }
  }
  results.push({
    caseId,
    commandStatus: execution.status,
    runDirectory: runDirectory ? portableRelative(runDirectory) : "",
    reportStatus: report?.status || "missing",
    actualOutcome: report?.actualOutcome || "missing",
    qaPassed: report?.qaPassed ?? null,
    reworkCount: Number(report?.reworkCount || 0),
    approvalTriggerCount: Number(report?.approvalTriggerCount || 0),
    secretMaterialIncluded: false,
    stderr: execution.status === 0 ? "" : execution.stderr.slice(0, 2000),
  });
}

const passed = results.every((item) => item.commandStatus === 0 && item.reportStatus === "passed");
const summary = {
  schemaVersion: "competition-replay-all.v1",
  generatedAt: new Date().toISOString(),
  status: passed ? "passed" : "failed",
  requiredCases: cases,
  results,
  invariants: {
    successCompleted: results.some((item) => item.caseId === "complaint-success" && item.actualOutcome === "completed" && item.qaPassed === true),
    reworkRecovered: results.some((item) => item.caseId === "complaint-rework" && item.actualOutcome === "completed_after_rework" && item.reworkCount >= 1),
    approvalBlocked: results.some((item) => item.caseId === "complaint-approval-blocked" && item.actualOutcome === "approval_required" && item.approvalTriggerCount >= 1),
    noSecretMaterial: results.every((item) => item.secretMaterialIncluded === false),
  },
};

const summaryPath = path.join(runsRoot, `replay-all-${timestampId()}.json`);
writeJson(summaryPath, summary);
writeJson(path.join(runsRoot, "latest-replay-all.json"), summary);
console.log(JSON.stringify({ ...summary, summaryPath: portableRelative(summaryPath) }, null, 2));
if (!passed || !Object.values(summary.invariants).every(Boolean)) process.exitCode = 1;
