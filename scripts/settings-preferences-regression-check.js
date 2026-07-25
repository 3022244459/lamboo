const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { normalizeProfile } = require("../server");

const root = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");
const css = fs.readFileSync(path.join(root, "public", "styles.css"), "utf8");

const normalized = normalizeProfile({
  preferences: {
    theme: "dark",
    accentColor: "#16a34a",
    uiDensity: "dense",
    motionLevel: "reduced",
    uiFont: "microsoft-yahei",
    codeFont: "cascadia-code",
    enterToSend: false,
    showCeoPet: false,
    autoOpenDeliverablePreview: true,
  },
});

assert.equal(normalized.preferences.theme, "dark");
assert.equal(normalized.preferences.accentColor, "#16a34a");
assert.equal(normalized.preferences.uiDensity, "dense");
assert.equal(normalized.preferences.motionLevel, "reduced");
assert.equal(normalized.preferences.uiFont, "microsoft-yahei");
assert.equal(normalized.preferences.codeFont, "cascadia-code");
assert.equal(normalized.preferences.enterToSend, false);
assert.equal(normalized.preferences.showCeoPet, false);
assert.equal(normalized.preferences.autoOpenDeliverablePreview, true);

const legacy = normalizeProfile({
  preferences: {
    uiFont: "Geist / HarmonyOS Sans",
    codeFont: "JetBrains Mono",
  },
});
assert.equal(legacy.preferences.uiFont, "harmonyos-sans");
assert.equal(legacy.preferences.codeFont, "jetbrains-mono");

const invalid = normalizeProfile({
  preferences: {
    theme: "unknown",
    accentColor: "url(javascript:bad)",
    uiDensity: "huge",
    motionLevel: "wild",
  },
});
assert.equal(invalid.preferences.theme, "light");
assert.equal(invalid.preferences.accentColor, "#2563eb");
assert.equal(invalid.preferences.uiDensity, "compact");
assert.equal(invalid.preferences.motionLevel, "smooth");

assert.match(app, /function applyProfilePreferences\(/, "frontend must apply saved preferences");
assert.match(app, /\[name="\$\{name\}"\]:checked/, "theme preview must read the selected radio option");
assert.match(app, /input\.dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/, "theme cards must trigger live preview when selected");
assert.match(app, /if \(!getProfilePreferences\(\)\.showCeoPet\) return "";/, "CEO companion toggle must control rendering");
assert.match(app, /\["integrations", "customerService", "settings", "profile"\]\.includes\(activeTab\)/, "CEO companion must not cover settings or profile actions");
assert.match(app, /if \(!getProfilePreferences\(\)\.enterToSend\) return;/, "Enter-to-send preference must control keyboard submission");
assert.match(app, /nextPhase === "deliverables" && !getProfilePreferences\(\)\.autoOpenDeliverablePreview/, "deliverable preview preference must control automatic drawer opening");
assert.match(app, /fontSelectRow\("UI 字体"/, "UI font must use a customer-facing selector");
assert.match(app, /fontSelectRow\("代码字体"/, "code font must use a customer-facing selector");
assert.doesNotMatch(app, /name="preferences\.uiFont" value=/, "UI font must not require typing a font name");
assert.doesNotMatch(app, /name="preferences\.codeFont" value=/, "code font must not require typing a font name");

assert.match(css, /--app-ui-font:/, "CSS must expose the UI font variable");
assert.match(css, /--app-code-font:/, "CSS must expose the code font variable");
assert.match(css, /html\[data-theme="dark"\]/, "CSS must include a real dark theme");
assert.match(css, /html\[data-ui-density="dense"\]/, "CSS must include dense layout behavior");
assert.match(css, /html\[data-motion="reduced"\]/, "CSS must honor reduced motion");
assert.match(
  css,
  /body \.enterprise-app \.settings-detail-panel\s*\{[\s\S]*?width:\s*100%\s*!important;[\s\S]*?max-width:\s*1040px\s*!important;[\s\S]*?min-width:\s*0\s*!important;/,
  "settings detail panel must size from its grid track instead of the full viewport",
);
const settingsDetailPanelRule = css.match(/body \.enterprise-app \.settings-detail-panel\s*\{([^}]*)\}/)?.[1] || "";
assert.doesNotMatch(
  settingsDetailPanelRule,
  /100vw/,
  "settings detail panel must not use viewport width inside the outer workspace sidebar",
);
assert.match(
  css,
  /body \.enterprise-app \.settings-shell\s*\{[\s\S]*?min-width:\s*0\s*!important;[\s\S]*?max-width:\s*100%\s*!important;[\s\S]*?overflow:\s*hidden\s*!important;/,
  "settings shell must be allowed to shrink within the application main column",
);
assert.match(
  css,
  /body \.enterprise-app \.settings-save-bar\s*\{[\s\S]*?min-width:\s*0\s*!important;[\s\S]*?max-width:\s*100%\s*!important;/,
  "sticky settings actions must remain within the visible detail panel",
);

console.log("Settings preferences regression passed: persistence, application, selectors, and safety are wired.");
