#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { buildAgentTeamsExecutionBundle } = require("../../packages/agentteams-adapter");

const inputPath = path.join(__dirname, "sample-input.json");
const missionPlan = JSON.parse(fs.readFileSync(inputPath, "utf8"));
const bundle = buildAgentTeamsExecutionBundle(missionPlan, {
  generatedAt: "2026-08-15T00:00:00.000Z",
  traceId: "trace_sample_customer_response",
  contextRefs: ["request://mission_sample_customer_response"],
});

const publicOutput = {
  schemaVersion: "lamboo-agentteams-sample.v1",
  status: bundle.status,
  missionId: bundle.missionId,
  traceId: bundle.traceId,
  generatedAt: bundle.generatedAt,
  runtime: {
    status: bundle.runtime.status,
    externalDispatchExecuted: false,
  },
  team: {
    formationMode: bundle.team.formationMode,
    availableAgentCount: bundle.team.availableAgentCount,
    selectedAgentCount: bundle.team.selectedAgentCount,
    taskCount: bundle.team.taskCount,
  },
  workPackages: bundle.tasks.map((task) => ({
    id: task.id,
    assignedRoleId: task.assignedRoleId,
    dependsOn: task.dependsOn,
    initialState: task.initialState,
    evidenceRequired: task.trace.evidenceRequired,
  })),
  executionSummary: bundle.executionSummary,
  validation: {
    status: bundle.validation.status,
    issueCount: bundle.validation.issues.length,
  },
  privacy: {
    syntheticDataOnly: true,
    credentialsIncluded: false,
    accountIdentifiersIncluded: false,
  },
  secretMaterialIncluded: false,
};

process.stdout.write(`${JSON.stringify(publicOutput, null, 2)}\n`);
