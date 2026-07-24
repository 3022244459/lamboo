#!/usr/bin/env node
"use strict";

const path = require("path");
const { buildAgentIdentityCatalog } = require("../../packages/agentteams-adapter");
const { portableRelative, repoRoot, writeJson } = require("./lib");

const catalog = buildAgentIdentityCatalog();
if (catalog.status !== "ready" || catalog.agents.length !== 19) {
  console.error(JSON.stringify({
    status: "failed",
    code: "AGENT_IDENTITY_CATALOG_INVALID",
    catalogStatus: catalog.status,
    agentCount: catalog.agents.length,
    issues: catalog.issues,
  }, null, 2));
  process.exit(1);
}

const outputPath = path.join(
  repoRoot,
  "competition",
  "agentteams",
  "identities",
  "identity-catalog.json",
);
writeJson(outputPath, {
  ...catalog,
  competitionDisclosure: {
    fullIdentityPoolSize: 19,
    staffingPolicy: "mission_plan_capability_matching",
    minimumSelectedAgents: 3,
    fixedTeam: false,
  },
});
console.log(JSON.stringify({
  status: "passed",
  managerCount: catalog.agents.filter((agent) => agent.mode === "manager").length,
  workerCount: catalog.agents.filter((agent) => agent.mode === "worker").length,
  outputPath: portableRelative(outputPath),
}, null, 2));
