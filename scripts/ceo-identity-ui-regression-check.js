const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

process.env.CEO_DISPATCH_PROVIDER ||= "deepseek";
process.env.DEEPSEEK_MODEL ||= "deepseek-v4-pro";

const { buildCeoContextMemory, buildCeoFastReplyResult } = require("../server");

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

function assertCeoCurrentDateReplyUsesAuthoritativeClock() {
  const result = buildCeoFastReplyResult(
    { profile: {}, dataSources: [] },
    { prompt: "\u4eca\u5929\u662f\u51e0\u53f7", now: new Date("2026-07-10T04:00:00.000Z") },
  );
  assert.ok(result, "current-date question should use the deterministic CEO fast reply");
  assert.equal(result.missionPlan.missionType, "owner_reply");
  assert.equal(result.missionPlan.shouldCreateNewMission, false);
  assert.equal(result.missionPlan.tasks.length, 0);
  assert.equal(result.missionPlan.missionTitle, "CEO \u5f53\u524d\u65e5\u671f");
  assert.match(result.missionPlan.ceoReply, /2026\u5e747\u670810\u65e5/);
  assert.match(result.missionPlan.ceoReply, /\u661f\u671f\u4e94/);
  const contextMemory = buildCeoContextMemory(
    "\u4eca\u5929\u662f\u51e0\u53f7",
    null,
    { profile: {}, dataSources: [] },
    "new",
    { now: new Date("2026-07-10T04:00:00.000Z") },
  );
  assert.equal(contextMemory.runtimeClock.isoDate, "2026-07-10");
  assert.equal(contextMemory.runtimeClock.timeZone, "Asia/Shanghai");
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
  assert.ok(snippet.includes('requestCeoOpsDrawer(next, { automatic: false, renderNow: true })'));

  const requestStart = app.indexOf("function requestCeoOpsDrawer(");
  const requestEnd = app.indexOf("function syncCeoOpsAutoDrawer(", requestStart);
  assert.ok(requestStart > 0 && requestEnd > requestStart, "exclusive drawer transition helper should exist");
  const requestSnippet = app.slice(requestStart, requestEnd);
  assert.ok(requestSnippet.includes("captureCeoMotionRects()"));
  assert.ok(requestSnippet.includes('ceoOpsMotion = "opening"'));
  assert.ok(requestSnippet.includes('ceoOpsMotion = "switching"'));
  assert.ok(requestSnippet.includes("playCeoStageFlip(previousRects"));
  assert.ok(requestSnippet.includes("ceoOpsDrawers = [next]"), "one drawer should replace the previous drawer");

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

function assertExecutionFeedbackFlow() {
  const app = read("public/app.js");
  assert.match(app, /function getMissionOpsAutoPhase\(/, "CEO should derive an automatic drawer phase");
  assert.match(app, /if \(deliverablesReady\) return "deliverables";/, "ready deliverables should be the final drawer phase");
  assert.match(app, /if \(missionExecution\?\.missionId === mission\.id \|\| missionRuns\.length \|\| workersStarted\) return "queue";/, "worker execution should show the queue drawer");
  assert.match(app, /if \(getMissionPlan\(mission\)\) return "plan";/, "a new plan should show the Mission Plan drawer");
  assert.match(app, /data-open-ceo-deliverables=/, "CEO completion message should link to deliverables");
  assert.match(app, /我已经整理出「\$\{title\}」，并生成 Markdown 和 PDF 两份文档交付给您。点击/, "CEO should summarize Markdown and PDF completion in Chinese");
  assert.match(app, /const message = finalMessage \|\| sanitizeCeoAssistantMessage/, "the completed delivery summary should replace the ordinary floating message");
  assert.match(app, /function requestedDocumentFormatForDeliverableUi\(/, "each document deliverable should resolve its own format");
  assert.match(app, /primaryFormat === "pdf"[\s\S]*\? pdfHref/, "PDF deliverables must open the PDF URL");
  const taskUi = app.slice(app.indexOf("function renderEnterpriseTaskSplit("), app.indexOf("function renderEnterpriseOperations("));
  const drawerUi = app.slice(app.indexOf("function renderEnterpriseDeliverablesPanel("), app.indexOf("function getCeoMotionElements("));
  assert.doesNotMatch(`${taskUi}\n${drawerUi}`, /鎵ц涓\?"\$\{elapsed\}|鐩爣|浜у嚭|鏌ョ湅鍏ㄩ儴|闃诲涓庝緷璧\?|鏈€杩戣繍琛\?|瀹℃壒杈撳叆/, "execution cards and drawers must not retain known mojibake labels");
}

function main() {
  assertCeoIdentityReply();
  assertCeoCurrentDateReplyUsesAuthoritativeClock();
  assertFloatingCeoIndependentFromDrawers();
  assertCanvasCeoUsesSingleSixFrameSprite();
  assertDrawerOpenUsesSingleFlipMotion();
  assertExecutionFeedbackFlow();
  console.log("CEO identity and UI regression check passed.");
}

main();
