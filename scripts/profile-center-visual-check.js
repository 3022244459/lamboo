const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { chromium } = require("playwright");

const baseUrl = process.env.LAMBOO_PROFILE_VISUAL_BASE_URL || "http://127.0.0.1:4188";
const screenshotDir = path.join(__dirname, "..", "tmp", "profile-center-visual-check");
const parsedBaseUrl = new URL(baseUrl);
const isLocalTarget = ["127.0.0.1", "localhost", "::1"].includes(parsedBaseUrl.hostname);

async function serverIsReady() {
  try {
    const response = await fetch(baseUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(isLocalTarget ? 1200 : 5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await serverIsReady()) return null;
  if (!isLocalTarget) {
    throw new Error(`remote profile visual target is unavailable: ${baseUrl}`);
  }
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      HOST: parsedBaseUrl.hostname,
      PORT: parsedBaseUrl.port || "4188",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let startupError = "";
  child.stderr.on("data", (chunk) => {
    startupError += String(chunk || "");
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await serverIsReady()) return child;
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill();
  throw new Error(`profile visual server failed to start${startupError ? `: ${startupError.trim()}` : ""}`);
}

async function openProfile(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-account-menu-toggle]", { timeout: 15000 });
  await page.click("[data-account-menu-toggle]");
  const profileMenuItem = page.locator('[data-account-menu-view="profile"]');
  if (await profileMenuItem.count()) {
    await profileMenuItem.click();
  } else {
    // A clean visual-test browser has no cloud login. Enter the same view through
    // the app's own render state without fabricating account credentials.
    await page.evaluate(() => {
      window.eval('accountMenuOpen = false; activeTab = "profile"; render();');
    });
  }
  await page.waitForSelector('.main[data-page="profile"] .profile-account-header', { timeout: 10000 });
}

async function inspectProfile(page, label) {
  const result = await page.evaluate(() => {
    const mainContent = document.querySelector('.main[data-page="profile"] .main-content');
    const pageRoot = document.querySelector('.main[data-page="profile"] .profile-center-page');
    const quota = document.querySelector('.profile-quota-track');
    const remaining = document.querySelector('.profile-remaining-figure strong');
    const oldRuntimePanel = document.querySelector('.main[data-page="profile"] .hybrid-runtime-panel');
    assertElement(mainContent, "profile main content");
    assertElement(pageRoot, "profile page");
    assertElement(quota, "monthly quota progress");
    assertElement(remaining, "monthly remaining percentage");
    const before = mainContent.scrollTop;
    mainContent.scrollTop = mainContent.scrollHeight;
    const after = mainContent.scrollTop;
    const styles = getComputedStyle(mainContent);
    return {
      before,
      after,
      clientHeight: mainContent.clientHeight,
      scrollHeight: mainContent.scrollHeight,
      overflowY: styles.overflowY,
      pageHeight: pageRoot.getBoundingClientRect().height,
      remainingText: remaining.textContent.trim(),
      ariaNow: Number(quota.getAttribute("aria-valuenow")),
      quotaWidth: quota.querySelector("span")?.getBoundingClientRect().width || 0,
      bodyWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      oldRuntimePanel: Boolean(oldRuntimePanel),
      hasUsed: document.body.textContent.includes("已使用"),
      hasLimit: document.body.textContent.includes("套餐上限"),
    };

    function assertElement(value, name) {
      if (!value) throw new Error(`${name} is missing`);
    }
  });

  assert.match(result.remainingText, /^\d+%$/, `${label}: remaining quota must be shown as a percentage`);
  assert(result.ariaNow >= 0 && result.ariaNow <= 100, `${label}: quota percentage must stay within 0-100`);
  assert(result.hasUsed, `${label}: used token amount must be visible`);
  assert(result.hasLimit, `${label}: monthly token limit must be visible`);
  assert.strictEqual(result.oldRuntimePanel, false, `${label}: legacy runtime diagnostics must not render in profile`);
  assert(["auto", "scroll"].includes(result.overflowY), `${label}: profile container must allow vertical scrolling`);
  assert(result.scrollHeight > result.clientHeight, `${label}: test viewport must expose a real vertical scroll range`);
  assert(result.after > result.before, `${label}: profile must scroll to lower sections`);
  assert(result.after + result.clientHeight >= result.scrollHeight - 2, `${label}: profile must reach the bottom`);
  assert(result.bodyWidth <= result.viewportWidth + 1, `${label}: profile must not overflow horizontally`);
  return result;
}

async function main() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const server = await ensureServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const desktop = await browser.newPage({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
    await openProfile(desktop);
    await desktop.screenshot({ path: path.join(screenshotDir, "desktop-top.png"), fullPage: false });
    const desktopResult = await inspectProfile(desktop, "desktop");
    await desktop.screenshot({ path: path.join(screenshotDir, "desktop-bottom.png"), fullPage: false });
    await desktop.close();

    const compact = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await openProfile(compact);
    await compact.screenshot({ path: path.join(screenshotDir, "compact-top.png"), fullPage: false });
    const compactResult = await inspectProfile(compact, "compact");
    await compact.screenshot({ path: path.join(screenshotDir, "compact-bottom.png"), fullPage: false });
    await compact.close();

    console.log(JSON.stringify({ desktop: desktopResult, compact: compactResult, screenshots: screenshotDir }, null, 2));
  } finally {
    await browser.close();
    if (server) server.kill();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
