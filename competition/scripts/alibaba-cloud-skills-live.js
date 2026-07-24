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

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function workspaceFor(root, accountId) {
  if (accountId === "local_account") return root;
  return root.accountWorkspaces?.[accountId] || root;
}

function compactResult(skillId, result = {}) {
  const toolRun = result.toolRun || {};
  const output = toolRun.output || {};
  const sources = Array.isArray(output.sources) ? output.sources : [];
  const knowledgeBases = Array.isArray(output.knowledgeBases) ? output.knowledgeBases : [];
  const logs = output.logs && typeof output.logs === "object" ? output.logs : {};
  const resultCount = sources.length
    || knowledgeBases.length
    || Number(logs.count || logs.total || logs.lineCount || (Array.isArray(logs) ? logs.length : 0));
  return {
    skillId,
    status: toolRun.status || "blocked",
    code: output.code || "",
    result: output.result || "",
    operation: output.operation || "",
    toolRunId: toolRun.id || "",
    provider: output.provider || result.capability?.provider || "",
    requestIdRecorded: Boolean(output.requestId),
    resultCount,
    realProviderCall: toolRun.status === "completed" && output.realProviderCall === true,
    adapterMode: output.adapterMode || "real",
    missingConfig: result.capability?.missingConfig || output.missingConfig || [],
    secretMaterialIncluded: false,
  };
}

async function main() {
  const root = loadData();
  const accountId = argumentValue(
    "--account-id",
    process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams",
  );
  const workspace = workspaceFor(root, accountId);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const definitions = [
    {
      skillId: "alibabacloud_sls_query",
      input: {
        missionId: "competition_alibaba_cloud_skills",
        query: process.env.COMPETITION_SLS_QUERY || "* | SELECT count(*) AS request_count",
        from: nowSeconds - 900,
        to: nowSeconds,
        line: 20,
        reverse: true,
      },
    },
    {
      skillId: "alibabacloud_tablestore_agent_storage",
      input: {
        missionId: "competition_alibaba_cloud_skills",
        action: "list_knowledge_bases",
        maxResults: 10,
      },
    },
    {
      skillId: "alibabacloud_iqs_search",
      input: {
        missionId: "competition_alibaba_cloud_skills",
        query: process.env.COMPETITION_IQS_QUERY || "Alibaba Cloud Agent Infra",
        numResults: 3,
        timeRange: "OneMonth",
      },
    },
  ];
  const skills = [];
  for (const definition of definitions) {
    try {
      const result = await executeSkillCapability(workspace, definition.skillId, definition.input, { mode: "real" });
      skills.push(compactResult(definition.skillId, result));
    } catch (error) {
      skills.push({
        skillId: definition.skillId,
        status: "blocked",
        code: error.code || "ALIBABA_CLOUD_SKILL_RUNNER_FAILED",
        result: "",
        operation: "",
        toolRunId: "",
        provider: "Alibaba Cloud",
        requestIdRecorded: false,
        resultCount: 0,
        realProviderCall: false,
        adapterMode: "real",
        missingConfig: error.output?.missingConfig || [],
        secretMaterialIncluded: false,
      });
    }
  }
  saveData(root);
  const passed = skills.length === 3 && skills.every((skill) => skill.status === "completed" && skill.realProviderCall);
  const report = {
    schemaVersion: "competition-alibaba-cloud-skills-evidence.v1",
    generatedAt: new Date().toISOString(),
    status: passed ? "passed" : "needs_config",
    accountId,
    skills,
    policy: {
      officialSkillsOnly: true,
      realProviderCallRequired: true,
      readOnly: true,
      secretsExcluded: true,
      simulatedSuccessForbidden: true,
    },
    secretMaterialIncluded: false,
  };
  const outputPath = path.resolve(argumentValue("--output", path.join(evidenceRoot, "alibaba-cloud-skills.json")));
  writeJson(outputPath, report);
  console.log(JSON.stringify({
    status: report.status,
    skills,
    outputPath: portableRelative(outputPath),
    secretMaterialIncluded: false,
  }, null, 2));
  if (!passed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({
    status: "failed",
    code: error.code || "ALIBABA_CLOUD_SKILLS_EVIDENCE_FAILED",
    message: error.message,
    secretMaterialIncluded: false,
  }, null, 2));
  process.exitCode = 1;
});
