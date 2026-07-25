const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { buildSkillCapabilitiesForClient } = require("../server");

const root = path.resolve(__dirname, "..");
const appSource = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");
const serverSource = fs.readFileSync(path.join(root, "server.js"), "utf8");
const mojibakePattern = /�|杩炴帴|鐢ㄤ簬|涓鸿繖|鏈湴|閰嶇疆|绠＄悊|鏀粯|鍙栨秷|淇濆瓨/;

const definitionBlock = appSource.match(
  /const skillConfigDefinitions = \{([\s\S]*?)\n\};\n\nfunction getSkillConfigDefinition/,
)?.[1] || "";

assert.ok(definitionBlock, "integration configuration definitions must exist");
assert.doesNotMatch(
  definitionBlock,
  mojibakePattern,
  "integration configuration modal copy must not contain mojibake",
);
assert.match(
  appSource,
  /id:\s*"billing_payments"[\s\S]*?configId:\s*"billing_payments"/,
  "payment gateway must open its own management dialog",
);
assert.match(
  appSource,
  /plugin\.configId[\s\S]*?data-config-skill=/,
  "system integrations with a config id must use the integration management dialog",
);
assert.match(
  appSource,
  /plugin\.configId \? "direct-management"/,
  "direct system integrations must expose a visible management action",
);
assert.match(
  appSource,
  /data-marketplace-config[\s\S]*?skillMarketplaceOpen = false;[\s\S]*?render\(\);/,
  "marketplace configuration must close the marketplace before showing the configuration dialog",
);
assert.match(
  appSource,
  /const item = findClientSkill\(skillId\)[\s\S]*?productionStatus/,
  "unlisted skills must derive a readable configuration dialog from their capability record",
);
assert.match(
  appSource,
  /artifact_verification:\s*"核验任务产物、执行记录和验收证据"/,
  "artifact verification must have an owner-readable summary",
);
assert.doesNotMatch(
  serverSource.match(/function ownerSkillConfigLabel[\s\S]*?function compactSkillCapabilityForClient/)?.[0] || "",
  mojibakePattern,
  "server-generated integration next steps must not contain mojibake",
);
assert.doesNotMatch(
  serverSource.match(/function skillOwnerSummaryForClient[\s\S]*?const CLIENT_HIDDEN_SYSTEM_SKILL_IDS/)?.[0] || "",
  mojibakePattern,
  "server-generated integration summaries must not contain mojibake",
);

const data = {
  profile: {},
  messages: [],
  missions: [],
  tickets: [],
  knowledge: [],
  knowledgeDocuments: [],
  evalCases: [],
  evaluationCases: [],
  workflowRuns: [],
  workflowSteps: [],
  deployments: [],
  toolRuns: [],
  agentRuns: [],
  inboxItems: [],
  watchMissions: [],
  watchRuns: [],
  dataSources: [],
  attachments: [],
  documentSources: [],
  artifacts: [],
};
const artifactVerification = buildSkillCapabilitiesForClient(data)
  .find((item) => item.id === "artifact_verification");

assert.ok(artifactVerification, "artifact verification must be visible in the integration center");
assert.equal(
  artifactVerification.ownerVisibleSummary,
  "核验任务产物、执行记录和验收证据。",
);
for (const [label, value] of [
  ["summary", artifactVerification.ownerVisibleSummary],
  ["next step", artifactVerification.ownerNextStep],
  ["status", artifactVerification.ownerStatusLabel],
]) {
  assert.doesNotMatch(value, mojibakePattern, `artifact verification ${label} must be readable`);
}

console.log("Integration Center UI regression passed: dialogs are readable and payment management stays in place.");
