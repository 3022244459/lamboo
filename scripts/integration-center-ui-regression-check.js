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
  /plugin\.configId[\s\S]*?<button class="plugin-action"[\s\S]*?>管理<\/button>/,
  "direct system integrations must expose an in-place management action",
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
assert.match(
  appSource,
  /<h3>核心能力装配台<\/h3>/,
  "the integration board must use owner-readable capability assembly language",
);
assert.match(
  appSource,
  /拖入代表设为常用能力；移出只取消常用，不会断开授权或停用能力/,
  "dragging and removing must have explicit non-destructive semantics",
);
assert.match(
  appSource,
  /已装载" : "未装载"} · 待授权/,
  "plugin state must combine placement and authorization state",
);
assert.match(
  appSource,
  /data-place-plugin=/,
  "dock plugins must offer a visible keyboard-accessible load action",
);
assert.match(
  appSource,
  /data-remove-plugin=/,
  "slotted plugins must offer a visible non-destructive remove action",
);
assert.match(
  appSource,
  /integrationPendingResume[\s\S]*?resumeMissionAfterIntegrationConfiguration/,
  "successful configuration must reconnect to the original mission execution path",
);
assert.match(
  appSource,
  /class="marketplace-technical-details"/,
  "marketplace governance details must be collapsed behind an advanced section",
);
assert.match(
  appSource,
  /class="skill-config-business-summary"/,
  "authorization dialogs must explain business value before credential fields",
);
assert.match(
  appSource,
  /推荐装载 \$\{escapeHtml\(recommendation\.name\)\}/,
  "empty capability slots must support task-linked recommendations",
);
assert.match(
  fs.readFileSync(path.join(root, "public", "styles.css"), "utf8"),
  /plugin-module \.plugin-actions[\s\S]*?opacity:\s*1 !important;[\s\S]*?pointer-events:\s*auto !important;/,
  "plugin actions must stay visible instead of depending on hover",
);
assert.match(
  fs.readFileSync(path.join(root, "public", "styles.css"), "utf8"),
  /skill-config-body,[\s\S]*?grid-template-rows:\s*minmax\(0,\s*1fr\)\s*auto;[\s\S]*?skill-config-scroll-content,[\s\S]*?overflow:\s*auto;/,
  "authorization dialogs must keep a dedicated scroll region above a fixed footer row",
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

console.log("Integration Center UI regression passed: the capability assembly board is readable, task-linked, and non-destructive.");
