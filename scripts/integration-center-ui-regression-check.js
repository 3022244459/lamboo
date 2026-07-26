const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { buildSkillCapabilitiesForClient } = require("../server");

const root = path.resolve(__dirname, "..");
const appSource = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");
const cssSource = fs.readFileSync(path.join(root, "public", "styles.css"), "utf8");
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
  /推荐装载 \$\{escapeHtml\(recommendationPlugin\.name\)\}/,
  "empty capability slots must support task-linked recommendations",
);
assert.match(
  appSource,
  /data-integration-dock-search[\s\S]*?我想让 lamboo 能/,
  "the plugin library must expose an owner-language capability search",
);
assert.match(
  appSource,
  /data-integration-dock-search aria-label="用老板语言搜索能力"/,
  "capability search should expose an owner-readable accessible name",
);
assert.match(
  appSource,
  /businessPurpose: "发送企业微信群消息、审批提醒、任务结果和经营日报"/,
  "owner-facing plugin cards must describe business value instead of provider jargon",
);
assert.doesNotMatch(
  appSource.match(/function getIntegrationPluginState[\s\S]*?function integrationPluginFromId/)?.[0] || "",
  /套餐未开通|plan_required|allowedByPlan\s*===\s*false/,
  "integration plugin availability must never be restricted by a subscription plan",
);
assert.match(
  cssSource,
  /\.plugin-dock-list \.plugin-module \.plugin-copy small[\s\S]*?display: -webkit-box !important/,
  "the plugin library must visibly render each capability's business purpose",
);
for (const categoryLabel of [
  "推荐给你",
  "邮箱与日历",
  "文件与知识",
  "店铺与订单",
  "企业消息",
  "部署与通知",
  "更多高级能力",
]) {
  assert.match(
    appSource,
    new RegExp(categoryLabel),
    `the plugin library must expose the ${categoryLabel} owner category`,
  );
}
assert.match(
  appSource,
  /getIntegrationRecommendationPlan[\s\S]*?recentMissions[\s\S]*?getIndustryPackConnectors/,
  "slot recommendations must combine current mission, recent missions, and the bound industry system",
);
assert.match(
  appSource,
  /recommendationBySlot[\s\S]*?emptySlots\.slice\(0,\s*recommendationPlan\.length\)/,
  "each recommendation must be assigned to one empty slot instead of repeating across every slot",
);
assert.doesNotMatch(
  appSource.match(/function renderIntegrations\([\s\S]*?function getLegacyIntegrationSocketSlots/)?.[0] || "",
  /recommendations\[index\s*%/,
  "recommendations must not repeat through modulo assignment",
);
assert.match(
  appSource,
  /data-load-integration-task-capabilities[\s\S]*?一键装载所需能力/,
  "task-linked recommendations must support one-click loading",
);
assert.match(
  appSource,
  /if \(!firstPending && demand\.mission\?\.id\)[\s\S]*?resumeMissionAfterIntegrationConfiguration/,
  "one-click loading must immediately resume a blocked mission when every required capability is already authorized",
);
assert.match(
  appSource,
  /integrationPlacementConflict[\s\S]*?交换位置[\s\S]*?替换能力/,
  "occupied capability slots must ask the owner to swap or replace",
);
assert.match(
  appSource,
  /current\[socketId\]\s*=\s*\[pluginId\]/,
  "a normal capability slot must contain one plugin instead of silently stacking plugins",
);
assert.match(
  appSource,
  /integration-config-backdrop[\s\S]*?integration-config-drawer/,
  "integration authorization must use a right-side drawer presentation",
);
assert.match(
  appSource,
  /会读取或修改什么/,
  "business-first integration details must disclose read and write scope",
);
assert.match(
  appSource,
  /remainingPluginIds[\s\S]*?openNextIntegrationAuthorization/,
  "one-click loading must guide remaining authorizations before resuming the original mission",
);
assert.match(
  appSource,
  /integration-load-signal/,
  "successful drag loading must expose a connection signal animation",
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
assert.doesNotMatch(
  appSource.match(/function renderIntegrations\([\s\S]*?function getLegacyIntegrationSocketSlots/)?.[0] || "",
  mojibakePattern,
  "the owner-visible integration workbench must not contain mojibake",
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
