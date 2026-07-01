const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

process.env.CEO_DISPATCH_PROVIDER ||= "deepseek";
process.env.DEEPSEEK_MODEL ||= "deepseek-v4-pro";

const { buildCeoFastReplyResult } = require("../server");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function assertCeoIdentityReply() {
  const prompts = [
    "你是什么模型",
    "你用什么模型",
    "what model are you",
    "你是 Claude 吗",
  ];

  for (const prompt of prompts) {
    const result = buildCeoFastReplyResult({ profile: {}, dataSources: [] }, { prompt });
    assert.ok(result, `expected fast CEO reply for: ${prompt}`);
    assert.equal(result.missionPlan.missionType, "owner_reply");
    assert.equal(result.missionPlan.shouldCreateNewMission, false);
    assert.equal(result.missionPlan.tasks.length, 0);
    assert.equal(result.missionPlan.missionTitle, "CEO 模型身份说明");
    assert.match(result.missionPlan.ceoReply, /deepseek\s*\/\s*deepseek-v4-pro/i);
    assert.doesNotMatch(result.missionPlan.ceoReply, /基于\s*Claude|Claude\s*系列模型|Anthropic\s*的\s*Claude/i);
  }
}

function assertFloatingCeoIndependentFromDrawers() {
  const app = read("public/app.js");
  const start = app.indexOf("function renderCeoFloatingAssistant()");
  const end = app.indexOf("function getHybridRuntimeView()", start);
  assert.ok(start > 0 && end > start, "renderCeoFloatingAssistant snippet should exist");
  const snippet = app.slice(start, end);
  assert.ok(snippet.includes("ceoAssistantPosition.left"), "floating CEO should use its own saved position");
  assert.ok(snippet.includes("ceoAssistantPosition.top"), "floating CEO should use its own saved position");
  assert.ok(!snippet.includes("drawer-open"), "floating CEO render must not depend on right drawer state");

  const css = read("public/styles.css");
  assert.match(css, /\.ceo-floating-assistant\.drawer-open\s*\{[\s\S]*transform:\s*none\s*!important[\s\S]*\}/);
  assert.match(
    css,
    /\.ceo-floating-avatar\s+\.agent-avatar-sprite,[\s\S]*\.ceo-floating-assistant\.thinking\s+\.ceo-floating-avatar\s+\.agent-avatar-sprite\s*\{[\s\S]*background-image:\s*url\("\/assets\/agents\/ceo\.png"\)\s*!important[\s\S]*background-position:\s*center\s+bottom\s*!important[\s\S]*background-size:\s*contain\s*!important[\s\S]*animation:\s*none\s*!important[\s\S]*\}/,
  );
  assert.ok(
    css.lastIndexOf('background-image: url("/assets/agents/ceo.png") !important;')
      > css.lastIndexOf('background-image: url("/assets/agents/ceo-work.png") !important;'),
    "floating CEO static image override must win over work-sprite rules",
  );
}

function assertCanvasCeoUsesSingleSixFrameSprite() {
  const css = read("public/styles.css");
  assert.match(
    css,
    /\.enterprise-app\s+\.ceo-cartoon-icon\.running\s*\{[\s\S]*background-image:\s*url\("\/assets\/agents\/ceo-work\.png"\)\s*!important[\s\S]*background-size:\s*600%\s+100%\s*!important[\s\S]*animation:\s*agentSpriteWork\s+1\.08s\s+steps\(6,\s*end\)\s+infinite\s*!important[\s\S]*\}/,
  );
  assert.ok(css.includes(".enterprise-app .agent-avatar.running .agent-avatar-sprite.ceo,"));
  assert.ok(css.includes(".enterprise-app .agent-avatar-ceo.running .agent-avatar-sprite,"));
  assert.ok(css.includes('background-image: url("/assets/agents/ceo-work.png") !important;'));
}

function assertDrawerOpenUsesSingleFlipMotion() {
  const app = read("public/app.js");
  const motionStart = app.indexOf("function getCeoMotionElements()");
  const motionEnd = app.indexOf("function captureCeoMotionRects()", motionStart);
  assert.ok(motionStart > 0 && motionEnd > motionStart, "CEO motion element selector should exist");
  const motionSnippet = app.slice(motionStart, motionEnd);
  assert.ok(motionSnippet.includes('["stage", document.querySelector(".ceo-mission-desk .mission-desk-column")]'));
  assert.ok(!motionSnippet.includes(".worker-task-card[data-motion-key]"), "drawer FLIP must not animate worker children separately");

  const start = app.indexOf('document.querySelectorAll("[data-toggle-ceo-ops-drawer]")');
  const end = app.indexOf('document.querySelectorAll("[data-close-ceo-ops-drawer]")', start);
  assert.ok(start > 0 && end > start, "CEO ops drawer toggle handler should exist");
  const snippet = app.slice(start, end);
  assert.ok(snippet.includes("const shouldMoveStage = ceoOpsDrawers.length === 0;"));
  assert.ok(snippet.includes("captureCeoMotionRects()"));
  assert.ok(snippet.includes('ceoOpsMotion = shouldMoveStage ? "opening" : "";'));
  assert.ok(snippet.includes("playCeoStageFlip(previousRects"));
  assert.ok(snippet.includes("settleCeoOpsMotion(shouldMoveStage ? 820 : 620)"));

  const css = read("public/styles.css");
  assert.match(
    css,
    /\.enterprise-app \.ceo-mission-desk\.ops-drawer-enter \.agent-flow-ceo,[\s\S]*\.enterprise-app \.ceo-mission-desk\.ops-drawer-open \.worker-task-card\s*\{[\s\S]*animation:\s*none\s*!important[\s\S]*\}/,
  );
  assert.match(
    css,
    /\.enterprise-app \.ceo-mission-desk\.ops-drawer-enter \.mission-desk-column,[\s\S]*\.enterprise-app \.ceo-mission-desk\.ops-drawer-enter \.worker-task-card\s*\{[\s\S]*transition:\s*none\s*!important[\s\S]*\}/,
  );
}

function main() {
  assertCeoIdentityReply();
  assertFloatingCeoIndependentFromDrawers();
  assertCanvasCeoUsesSingleSixFrameSprite();
  assertDrawerOpenUsesSingleFlipMotion();
  console.log("CEO identity and UI regression check passed.");
}

main();
