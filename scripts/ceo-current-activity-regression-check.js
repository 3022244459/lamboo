const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
const styles = fs.readFileSync(path.join(__dirname, "..", "public", "styles.css"), "utf8");
const renderStart = app.indexOf("function renderCeoSidebarActivityTrace");
const renderEnd = app.indexOf("function renderPixelCeoCommandPanel", renderStart);
const renderer = app.slice(renderStart, renderEnd);
const styleStart = styles.indexOf("/* 2026-08-13: Execution Live shows one sequential current step.");
const styleEnd = styles.indexOf("/* Mission information drawers overlay", styleStart);
const activityStyles = styles.slice(styleStart, styleEnd);

assert(renderStart >= 0 && renderEnd > renderStart, "current activity renderer should exist");
assert(app.includes("function localizeExecutionActivityText"), "execution live must localize internal activity text before rendering it");
assert(app.includes("已从运行记录恢复当前 Mission 状态"), "persisted lifecycle recovery must have a readable Chinese presentation");
assert(app.includes("localizeMissionActivityEvent(event, mission)"), "Mission lifecycle events must not expose raw internal English messages");
assert(!app.includes('action: event.message || event.code || "更新 Mission 状态"'), "raw Mission event messages must not be rendered directly");
assert(app.includes("localizeExecutionActivityText(run.outputSummary || run.goal || run.expectedOutput"), "work-package goals and summaries must pass through Chinese owner-visible localization");
assert(!renderer.includes("不限条数"), "product UI must not expose implementation-limit wording");
assert(renderer.includes("const currentActivity = activities[0]"), "sidebar must render only the current sequential activity");
assert(!renderer.includes("activities.map"), "sidebar must not stack complete Mission history");
assert(!renderer.includes("data-toggle-ceo-activity"), "current activity must not behave like an expandable history log");
assert(renderer.includes('aria-label="当前执行实况"'), "current-state semantics should be explicit for accessibility");
assert(styleStart >= 0 && styleEnd > styleStart, "current activity styles should exist");
assert(activityStyles.includes("overflow: visible"), "current activity should not create an internal scrollbar");
assert(!activityStyles.includes("overflow-y: auto"), "current activity must not scroll internally");
assert(!activityStyles.includes("scrollbar-gutter"), "current activity must not reserve scrollbar space");
assert(activityStyles.includes("background-size: 600% 100%"), "active worker sprite sheet should render one frame instead of the full strip");
assert(activityStyles.includes("animation: officeAgentWork"), "current worker avatar should visibly animate while working");

console.log("ceo-current-activity-regression-check: passed");
