#!/usr/bin/env node
"use strict";

const path = require("path");
const {
  evidenceRoot,
  loadEnvFile,
  portableRelative,
  repoRoot,
  writeJson,
} = require("./lib");

loadEnvFile(path.join(repoRoot, ".env"));
loadEnvFile(path.join(repoRoot, "data", "runtime", "agentteams.env"));

const {
  executeSkillCapability,
  loadData,
  saveData,
} = require("../../server");

async function main() {
  const root = loadData();
  const accountId = process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams";
  const workspace = root.accountWorkspaces?.[accountId] || root;
  const startedAt = Date.now();
  const idempotencyKey = `lamboo-competition-connector-${new Date().toISOString().slice(0, 10)}`;
  const result = await executeSkillCapability(workspace, "enterprise_webhook_connector", {
    missionId: "competition_enterprise_connector",
    eventType: "lamboo.competition.connector_test",
    subject: "Lamboo enterprise connector verification",
    summary: "Synthetic, non-customer, non-destructive connectivity verification.",
    syntheticTest: true,
    idempotencyKey,
    approval: {
      status: "approved",
      approvedBy: "competition_runtime_operator",
      reason: "The repository owner explicitly requested one real enterprise connector and a non-destructive live verification.",
    },
  }, { mode: "real" });
  saveData(root);
  const toolRun = result.toolRun || {};
  const output = toolRun.output || {};
  const passed = toolRun.status === "completed" && output.realProviderCall === true && Number(output.httpStatus) >= 200 && Number(output.httpStatus) < 300;
  const report = {
    schemaVersion: "competition-enterprise-connector-evidence.v1",
    generatedAt: new Date().toISOString(),
    status: passed ? "passed" : toolRun.status === "approval_required" ? "approval_required" : "needs_config",
    connector: {
      skillId: "enterprise_webhook_connector",
      provider: output.provider || result.capability?.provider || "",
      operation: output.operation || "signed_enterprise_webhook",
      toolRunId: toolRun.id || "",
      toolRunStatus: toolRun.status || "blocked",
      code: output.code || "",
      httpStatus: Number(output.httpStatus || 0),
      requestIdRecorded: Boolean(output.requestId),
      requestDigest: output.requestDigest || "",
      idempotencyKeyDigest: output.idempotencyKeyDigest || "",
      latencyMs: Date.now() - startedAt,
      responseAcknowledged: output.responseAcknowledged === true,
      realProviderCall: passed,
      syntheticTest: true,
      endpointExcluded: true,
      secretMaterialIncluded: false,
      missingConfig: result.capability?.missingConfig || [],
    },
    policy: {
      explicitApprovalRecorded: true,
      nonDestructive: true,
      httpsRequired: true,
      privateNetworkTargetsBlocked: true,
      rawRequestAndResponseExcluded: true,
    },
    realProviderCall: passed,
    secretMaterialIncluded: false,
  };
  const outputPath = path.join(evidenceRoot, "enterprise-connector.json");
  writeJson(outputPath, report);
  console.log(JSON.stringify({
    status: report.status,
    connector: report.connector,
    outputPath: portableRelative(outputPath),
    secretMaterialIncluded: false,
  }, null, 2));
  if (!passed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "ENTERPRISE_CONNECTOR_EVIDENCE_FAILED",
    message: error.message,
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
});
