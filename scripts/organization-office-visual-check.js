const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { chromium } = require("playwright");

const baseUrl = process.env.LAMBOO_VISUAL_BASE_URL || "http://127.0.0.1:4188";
const screenshotDir = path.join(__dirname, "..", "tmp", "visual-checks");
const characterManifestFile = path.join(__dirname, "..", "public", "assets", "office", "character-atlas.json");

function pngSize(file) {
  const buffer = fs.readFileSync(file);
  assert(buffer.length >= 24 && buffer.toString("ascii", 1, 4) === "PNG", `${file} must be a valid PNG`);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function inspectCharacterAtlas() {
  const manifest = JSON.parse(fs.readFileSync(characterManifestFile, "utf8"));
  assert.strictEqual(manifest.schemaVersion, "lamboo.office-character-atlas.v4");
  assert.strictEqual(manifest.roleCount, 19);
  assert.strictEqual(manifest.directionalFallback, null, "directional animation must not use a legacy fallback");
  const roles = Object.values(manifest.personas || {});
  assert.strictEqual(roles.length, 19, "every role template must have a formal office persona");
  const authoredSources = new Set();
  for (const persona of roles) {
    assert.strictEqual(persona.roleId, persona.roleId.trim(), "role IDs must remain stable");
    assert(!persona.motion, `${persona.roleId}: legacy five-person motion strips must not be referenced`);
    assert(!persona.sourcePersona, `${persona.roleId}: legacy source persona aliases must not be referenced`);
    authoredSources.add(`${persona.sourceBatch}:${persona.sourceRow}`);
    const idleFile = path.join(__dirname, "..", "public", persona.idle.source.replace(/^\//, ""));
    assert.deepStrictEqual(pngSize(idleFile), { width: 96, height: 112 }, `${persona.roleId}: idle frame must use the office frame contract`);
    for (const direction of ["up", "down", "left", "right"]) {
      const state = `walk_${direction}`;
      const sheet = persona.sheets?.[state];
      assert(sheet, `${persona.roleId}: ${state} sheet is required`);
      assert.strictEqual(sheet.frameCount, 4, `${persona.roleId}: ${state} must expose four frames`);
      assert.strictEqual(persona.states?.[state]?.sheet, state, `${persona.roleId}: ${state} must select its own direction sheet`);
      const sheetFile = path.join(__dirname, "..", "public", sheet.source.replace(/^\//, ""));
      assert.deepStrictEqual(pngSize(sheetFile), { width: 384, height: 112 }, `${persona.roleId}: ${state} dimensions must match four frames`);
    }
    for (const state of ["thinking", "typing", "meeting", "reviewing", "blocked", "delivering", "done"]) {
      const sheet = persona.sheets?.[state];
      assert(sheet, `${persona.roleId}: ${state} role-specific sheet is required`);
      assert.strictEqual(sheet.frameCount, 6, `${persona.roleId}: ${state} must expose six frames`);
      assert.strictEqual(persona.states?.[state]?.sheet, state, `${persona.roleId}: ${state} must select its own role sheet`);
      const sheetFile = path.join(__dirname, "..", "public", sheet.source.replace(/^\//, ""));
      assert.deepStrictEqual(pngSize(sheetFile), { width: 576, height: 112 }, `${persona.roleId}: ${state} dimensions must match six frames`);
    }
  }
  assert.strictEqual(authoredSources.size, 19, "every role must use an independently authored source row");
  return { schemaVersion: manifest.schemaVersion, roles: roles.length, directionalSheets: roles.length * 4, activitySheets: roles.length * 7 };
}

async function serverIsReady() {
  try {
    const response = await fetch(`${baseUrl}/api/state`, { signal: AbortSignal.timeout(1200) });
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureVisualServer() {
  if (await serverIsReady()) return null;
  const parsed = new URL(baseUrl);
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      HOST: parsed.hostname,
      PORT: parsed.port || "4188",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let startupError = "";
  child.stderr.on("data", (chunk) => {
    startupError += String(chunk || "");
  });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (await serverIsReady()) return child;
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill();
  throw new Error(`visual check server failed to start${startupError ? `: ${startupError.trim()}` : ""}`);
}

async function clickWorkspaceView(page, view) {
  await page.waitForFunction((targetView) => Boolean(document.querySelector(`[data-ceo-workspace-view="${targetView}"]`)), view, { timeout: 10000 });
  const clicked = await page.evaluate((targetView) => {
    const button = document.querySelector(`[data-ceo-workspace-view="${targetView}"]`);
    if (!button) return false;
    button.click();
    return true;
  }, view);
  assert(clicked, `CEO workspace view ${view} must remain clickable during live state refreshes`);
}

async function inspectOrganizationEventStream() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${baseUrl}/api/organization/events`, {
      headers: { Accept: "text/event-stream" },
      signal: controller.signal,
    });
    assert(response.ok, "organization event stream should accept the current workspace");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let content = "";
    while (!content.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) break;
      content += decoder.decode(value, { stream: true });
    }
    await reader.cancel();
    assert(content.includes("event: organization"), "organization event stream should emit an authoritative snapshot");
    const dataLine = content.split(/\r?\n/).find((line) => line.startsWith("data: "));
    const payload = JSON.parse(String(dataLine || "").slice(6));
    assert(payload.organization?.runtime?.revision, "organization event should include a runtime revision");
    assert.strictEqual(payload.organization.departments.length, 7);
    return payload.organization.runtime.revision;
  } finally {
    clearTimeout(timeout);
  }
}

async function inspectOrganizationRunsApi() {
  const response = await fetch(`${baseUrl}/api/organization/runs`);
  assert(response.ok, "organization runs API should remain available to the current workspace");
  const payload = await response.json();
  assert(Array.isArray(payload.organizationRuns), "organization runs API should return an array");
  return payload.organizationRuns.length;
}

function overlapArea(a, b) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return width * height;
}

async function inspectOffice(page, name) {
  const mobile = name.startsWith("mobile");
  await page.addInitScript(() => {
    localStorage.setItem("ceoWorkspaceView", "organization");
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("ceoWorkspaceView:")) localStorage.setItem(key, "organization");
    }
  });
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.locator(".organization-office").waitFor({ state: "visible", timeout: 15000 });
  if (mobile) {
    await page.locator(".office-mobile-floors").waitFor({ state: "visible", timeout: 20000 });
  } else {
    await page.locator(".office-organization-floor").waitFor({ state: "visible", timeout: 20000 });
    assert.strictEqual(await page.locator("[data-office-canvas]").count(), 0, `${name}: default organization view must not depend on the panorama runtime`);
  }
  await page.waitForFunction(() => document.getElementById("organizationAvatarAtlasStyles")?.textContent?.includes("/assets/office/roles/") || window.organizationAvatarAtlasError, null, { timeout: 20000 });
  const avatarAtlasError = await page.evaluate(() => window.organizationAvatarAtlasError || "");
  assert(!avatarAtlasError, `${name}: formal role avatar binding failed: ${avatarAtlasError}`);
  await page.waitForFunction(() => {
    const status = window.LambooCeoAnimation?.inspect?.().contractStatus;
    return status === "ready" || status === "error";
  }, null, { timeout: 10000 });
  const ceoAnimation = await page.evaluate(() => {
    const current = window.LambooCeoAnimation.inspect();
    const states = ["idle", "thinking", "working", "reviewing", "blocked", "done"]
      .map((state) => window.LambooCeoAnimation.update(state));
    const fallback = document.querySelector("[data-ceo-frame-fallback]");
    const background = fallback ? getComputedStyle(fallback).backgroundImage : "";
    window.LambooCeoAnimation.update("idle");
    return { current, states, background };
  });
  assert.strictEqual(ceoAnimation.current.contractStatus, "ready", `${name}: CEO Rive contract must load`);
  assert.strictEqual(ceoAnimation.current.contract?.schemaVersion, "lamboo.ceo-rive.v1", `${name}: CEO Rive contract must be versioned`);
  assert.deepStrictEqual(ceoAnimation.states.map((entry) => entry.state), ["idle", "thinking", "working", "reviewing", "blocked", "done"]);
  if (ceoAnimation.current.contract?.enabled) {
    assert.strictEqual(ceoAnimation.current.mode, "rive", `${name}: an enabled CEO Rive asset must pass runtime validation`);
    assert(ceoAnimation.states.every((entry) => entry.mode === "rive"), `${name}: every CEO state must remain on the Rive runtime`);
  } else {
    assert.strictEqual(ceoAnimation.current.mode, "role-atlas", `${name}: unpublished Rive assets must use the formal role atlas`);
    assert.strictEqual(ceoAnimation.current.fallbackReason, "asset-not-published", `${name}: fallback reason must remain inspectable`);
    assert.strictEqual(ceoAnimation.states[1].atlasState, "thinking", `${name}: CEO state adapter must expose thinking state`);
    assert(ceoAnimation.background.includes("ceo-done.png"), `${name}: CEO fallback must use a role-specific activity sheet`);
  }
  const result = await page.evaluate((isMobile) => {
    const floor = document.querySelector(isMobile ? ".office-mobile-floors" : ".office-organization-floor");
    const canvas = document.querySelector(".office-pixi-canvas");
    const canvasHost = document.querySelector("[data-office-canvas]");
    const missionCard = document.querySelector(".mission-desk-column > .mission-desk-card");
    const workspace = document.querySelector(".ceo-workspace-viewport");
    const composer = document.querySelector(".pixel-ceo-command");
    const commandInput = document.querySelector(".pixel-ceo-form .mission-input");
    const commandActions = document.querySelector(".pixel-command-actions");
    const assistant = document.querySelector("[data-ceo-assistant]");
    const assistantAvatar = document.querySelector("[data-ceo-assistant-drag]");
    const assistantBubble = document.querySelector(".ceo-floating-bubble");
    const departments = [...document.querySelectorAll(isMobile ? ".office-mobile-floor" : ".office-department")];
    const employees = [...document.querySelectorAll(isMobile ? ".office-mobile-employee" : ".office-employee")];
    const rect = (element) => {
      const value = element.getBoundingClientRect();
      return {
        left: value.left,
        top: value.top,
        right: value.right,
        bottom: value.bottom,
        width: value.width,
        height: value.height,
      };
    };
    return {
      departmentCount: departments.length,
      employeeCount: employees.length,
      floor: rect(floor),
      canvasHost: canvasHost ? rect(canvasHost) : null,
      missionCard: missionCard ? rect(missionCard) : null,
      workspace: workspace ? rect(workspace) : null,
      composer: composer ? rect(composer) : null,
      commandInput: commandInput ? rect(commandInput) : null,
      commandActions: commandActions ? rect(commandActions) : null,
      assistant: assistant ? rect(assistant) : null,
      assistantAvatar: assistantAvatar ? rect(assistantAvatar) : null,
      assistantBubbleDisplay: assistantBubble ? getComputedStyle(assistantBubble).display : null,
      assistantComputed: assistant ? {
        position: getComputedStyle(assistant).position,
        top: getComputedStyle(assistant).top,
        right: getComputedStyle(assistant).right,
        left: getComputedStyle(assistant).left,
        width: getComputedStyle(assistant).width,
        gridTemplateColumns: getComputedStyle(assistant).gridTemplateColumns,
      } : null,
      media: {
        innerWidth: window.innerWidth,
        compact: window.matchMedia("(max-width: 760px)").matches,
        compactRuleLoaded: [...document.styleSheets].some((sheet) => {
          try {
            return [...sheet.cssRules].some((rule) => rule.cssText.includes("top: 66px") || rule.cssText.includes("top: 66px !important"));
          } catch {
            return false;
          }
        }),
      },
      departments: departments.map((element) => ({
        className: element.className,
        rect: rect(element),
      })),
      employees: employees.map((element) => ({
        label: element.innerText,
        rect: rect(element),
      })),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      canvas: canvas ? {
        width: canvas.width,
        height: canvas.height,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
      } : null,
      pixi: null,
      animationNames: [...document.querySelectorAll(".office-agent-sprite")]
        .map((element) => getComputedStyle(element).animationName)
        .filter((value) => value && value !== "none"),
      derivedAvatarCount: new Set(
        employees.map((element) => getComputedStyle(element.querySelector(".office-agent-sprite")).backgroundImage),
      ).size,
    };
  }, mobile);

  assert.strictEqual(result.departmentCount, 7, `${name}: office should render seven departments`);
  assert(result.employeeCount >= 18, `${name}: office should render the dynamic employee roster`);
  assert.strictEqual(result.derivedAvatarCount, result.employeeCount, `${name}: every employee should receive an independent derived sprite atlas`);
  assert(result.floor.width > 0 && result.floor.height > 0, `${name}: office floor must have stable dimensions`);
  if (!mobile) {
    assert.strictEqual(result.canvas, null, `${name}: readable organization view must render without a canvas`);
  }
  assert(result.floor.left >= -1 && result.floor.right <= result.clientWidth + 1, `${name}: office floor must remain inside the viewport`);
  assert(result.scrollWidth <= result.clientWidth + 1, `${name}: page must not overflow horizontally`);
  assert(result.bodyScrollWidth <= result.clientWidth + 1, `${name}: body must not overflow horizontally`);
  if (!mobile) {
    const drawerStageProbe = await page.evaluate(() => {
      const desk = document.querySelector(".ceo-mission-desk");
      const column = document.querySelector(".mission-desk-column");
      const before = column.getBoundingClientRect();
      desk.classList.add("ops-drawer-open");
      const after = column.getBoundingClientRect();
      const transform = getComputedStyle(column).transform;
      desk.classList.remove("ops-drawer-open");
      return {
        before: { left: before.left, right: before.right, width: before.width },
        after: { left: after.left, right: after.right, width: after.width },
        transform,
      };
    });
    assert(
      Math.abs(drawerStageProbe.after.left - drawerStageProbe.before.left) <= 1,
      `${name}: opening the right Mission drawer must not clip the CEO stage left edge (${JSON.stringify(drawerStageProbe)})`,
    );
    assert(
      Math.abs(drawerStageProbe.after.width - drawerStageProbe.before.width) <= 1,
      `${name}: opening the right Mission drawer must not resize the CEO stage (${JSON.stringify(drawerStageProbe)})`,
    );
  }
  const viewButtons = page.locator("[data-ceo-workspace-view]");
  assert.strictEqual(await viewButtons.count(), 3, `${name}: CEO workspace must expose organization, panorama, and task views`);
  await clickWorkspaceView(page, "tasks");
  await page.locator('.ceo-task-workspace').waitFor({ state: "visible", timeout: 10000 });
  assert.strictEqual(await page.locator('.organization-office').count(), 0, `${name}: office canvas must unmount in task view`);
  await page.screenshot({
    path: path.join(screenshotDir, `organization-task-view-${name}.png`),
    fullPage: true,
  });
  await clickWorkspaceView(page, "organization");
  await page.locator('.organization-office').waitFor({ state: "visible", timeout: 10000 });
  if (!mobile) await page.locator(".office-organization-floor").waitFor({ state: "visible", timeout: 20000 });
  if (result.composer) {
    assert.strictEqual(overlapArea(result.floor, result.composer), 0, `${name}: office floor must not be covered by the CEO composer`);
    if (mobile && result.commandInput && result.commandActions) {
      assert.strictEqual(overlapArea(result.commandInput, result.commandActions), 0, `${name}: command buttons must not cover the command input`);
      assert(result.commandActions.left >= result.composer.left - 1 && result.commandActions.right <= result.composer.right + 1, `${name}: command buttons must remain inside the composer`);
    }
    if (mobile && result.assistant) {
      assert.strictEqual(
        overlapArea(result.assistant, result.composer),
        0,
        `${name}: compact CEO assistant must not cover the command composer (${JSON.stringify({ assistant: result.assistant, composer: result.composer, computed: result.assistantComputed, media: result.media })})`,
      );
      assert(result.assistantAvatar?.width <= 52 && result.assistantAvatar?.height <= 58, `${name}: CEO assistant must use the compact mobile trigger`);
      assert.strictEqual(result.assistantBubbleDisplay, "none", `${name}: CEO assistant message must start collapsed on mobile`);
    }
    if (!mobile) {
      assert(result.missionCard, `${name}: mission card must remain measurable`);
      assert(result.composer.bottom <= result.viewport.height + 1, `${name}: command composer must stay inside the visible viewport`);
      assert(Math.abs(result.missionCard.bottom - result.composer.bottom) <= 14, `${name}: command composer must occupy the mission card bottom slot`);
      assert(result.workspace.bottom <= result.composer.top + 1, `${name}: responsive office workspace must end before the composer`);
    }
  }

  if (mobile && result.composer) {
    await page.locator("[data-ceo-assistant-drag]").click();
    await page.locator(".ceo-floating-bubble").waitFor({ state: "visible" });
    const expanded = await page.evaluate(() => {
      const rect = (element) => {
        const value = element.getBoundingClientRect();
        return { left: value.left, top: value.top, right: value.right, bottom: value.bottom, width: value.width, height: value.height };
      };
      return {
        assistant: rect(document.querySelector("[data-ceo-assistant]")),
        bubble: rect(document.querySelector(".ceo-floating-bubble")),
        composer: rect(document.querySelector(".pixel-ceo-command")),
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
    assert.strictEqual(overlapArea(expanded.assistant, expanded.composer), 0, `${name}: expanded CEO assistant must not cover the command composer`);
    assert(expanded.bubble.left >= 0 && expanded.bubble.right <= expanded.viewport.width, `${name}: expanded CEO message must stay inside the viewport`);
    await page.locator("[data-ceo-assistant-drag]").click();
  }

  let animationProbe = null;
  let blockedFrameProbe = null;
  if (!mobile) {
    animationProbe = await page.locator(".office-employee:not([data-office-agent='employee_ceo'])").first().evaluate((employee) => {
      employee.classList.add("working");
      const sprite = employee.querySelector(".office-agent-sprite");
      const style = getComputedStyle(sprite);
      const result = { animationName: style.animationName, backgroundSize: style.backgroundSize };
      employee.classList.remove("working");
      return result;
    });
    assert.strictEqual(animationProbe.animationName, "officeAgentWork", `${name}: working employees must use the multi-frame animation`);
    assert.strictEqual(animationProbe.backgroundSize, "600% 100%", `${name}: working employees must use the six-frame sprite sheet`);
    blockedFrameProbe = await page.locator(".office-employee:not([data-office-agent='employee_ceo'])").first().evaluate((employee) => {
      employee.classList.add("blocked");
      const sprite = employee.querySelector(".office-agent-sprite");
      const style = getComputedStyle(sprite);
      const result = {
        animationName: style.animationName,
        backgroundPosition: style.backgroundPosition,
        backgroundPositionX: style.backgroundPositionX,
        backgroundSize: style.backgroundSize,
      };
      employee.classList.remove("blocked");
      return result;
    });
    assert.strictEqual(blockedFrameProbe.animationName, "officeAgentBlocked", `${name}: blocked employees must retain the blocked-state motion`);
    assert.strictEqual(blockedFrameProbe.backgroundSize, "600% 100%", `${name}: blocked employees must use their role-specific activity sheet`);
    assert.strictEqual(blockedFrameProbe.backgroundPositionX, "0px", `${name}: blocked employees must show one complete atlas frame`);
  }
  await page.locator(
    mobile
      ? ".office-mobile-employee[data-office-agent='employee_research_analyst']"
      : ".office-employee[data-office-agent='employee_research_analyst']",
  ).click();
  await page.locator(".office-agent-inspector").waitFor({ state: "visible" });
  const inspectorTitle = await page.locator(".office-agent-inspector h3").innerText();
  assert(inspectorTitle.trim(), `${name}: employee inspector should expose the selected specialist`);
  await page.screenshot({
    path: path.join(screenshotDir, `organization-office-inspector-${name}.png`),
    fullPage: true,
  });
  await page.locator(".office-agent-inspector [data-close-office-agent-inspector]").click();

  let panoramaProbe = null;
  if (!mobile) {
    for (let i = 0; i < result.departments.length; i += 1) {
      for (let j = i + 1; j < result.departments.length; j += 1) {
        assert.strictEqual(
          overlapArea(result.departments[i].rect, result.departments[j].rect),
          0,
          `${name}: department zones must not overlap`,
        );
      }
    }

    await clickWorkspaceView(page, "panorama");
    await page.locator("[data-office-canvas][data-office-ready='true']").waitFor({ state: "visible", timeout: 20000 });
    const officeError = await page.evaluate(() => window.lambooOfficeError || "");
    assert(!officeError, `${name}: optional PixiJS panorama failed: ${officeError}`);
    panoramaProbe = await page.evaluate(() => {
      const canvas = document.querySelector(".office-pixi-canvas");
      const host = document.querySelector("[data-office-canvas]");
      const rect = (element) => {
        const value = element.getBoundingClientRect();
        return {
          left: value.left,
          top: value.top,
          right: value.right,
          bottom: value.bottom,
          width: value.width,
          height: value.height,
        };
      };
      return {
        canvas: canvas ? { width: canvas.width, height: canvas.height, ...rect(canvas) } : null,
        host: host ? rect(host) : null,
        composer: document.querySelector(".pixel-ceo-command") ? rect(document.querySelector(".pixel-ceo-command")) : null,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        runtime: window.LambooOffice?.inspect?.() || null,
      };
    });
    assert(panoramaProbe.canvas?.width > 0 && panoramaProbe.canvas?.height > 0, `${name}: panorama canvas must have a backing buffer`);
    assert.strictEqual(panoramaProbe.runtime?.ready, true, `${name}: panorama runtime must report ready`);
    assert.strictEqual(panoramaProbe.runtime?.employees, result.employeeCount, `${name}: panorama and organization roster must match`);
    assert.strictEqual(panoramaProbe.runtime?.manifest, "lamboo.office-character-atlas.v4", `${name}: panorama must use the formal character atlas`);
    assert(Math.abs((panoramaProbe.host.width / panoramaProbe.host.height) - (8 / 3)) < 0.03, `${name}: panorama host must keep the 8:3 scene ratio`);
    assert(
      panoramaProbe.composer?.bottom <= panoramaProbe.viewport.height + 1,
      `${name}: panorama must keep the CEO send row inside the visible viewport (${JSON.stringify({ composer: panoramaProbe.composer, viewport: panoramaProbe.viewport, host: panoramaProbe.host })})`,
    );
    assert(Math.abs(panoramaProbe.runtime.layoutAspectRatio - (8 / 3)) < 0.01, `${name}: panorama logical layout must keep the 8:3 scene ratio`);
    assert.strictEqual(panoramaProbe.runtime.expectedAspectRatio, 8 / 3, `${name}: panorama runtime must expose its stable scene contract`);
    const verticalResizeProbe = await page.evaluate(async () => {
      const floor = document.querySelector(".office-pixi-floor");
      const before = window.LambooOffice.inspect();
      floor.style.setProperty("height", `${Math.max(220, floor.clientHeight - 80)}px`, "important");
      await new Promise((resolve) => setTimeout(resolve, 180));
      const during = window.LambooOffice.inspect();
      floor.style.removeProperty("height");
      await new Promise((resolve) => setTimeout(resolve, 180));
      const after = window.LambooOffice.inspect();
      return { before, during, after };
    });
    assert.strictEqual(verticalResizeProbe.during.layoutWidth, verticalResizeProbe.before.layoutWidth, `${name}: vertical mission UI changes must not relayout panorama width`);
    assert.strictEqual(verticalResizeProbe.during.layoutHeight, verticalResizeProbe.before.layoutHeight, `${name}: vertical mission UI changes must not flatten panorama geometry`);
    assert.strictEqual(verticalResizeProbe.after.layoutHeight, verticalResizeProbe.before.layoutHeight, `${name}: restored host height must keep panorama geometry stable`);
    const panoramaRoutes = Array.isArray(panoramaProbe.runtime?.handoffRoutes)
      ? panoramaProbe.runtime.handoffRoutes.length
      : Number(panoramaProbe.runtime?.handoffRoutes || 0);
    assert.strictEqual(panoramaRoutes, 0, `${name}: panorama must not draw cross-room handoff lines`);
    const canvasScreenshot = await page.locator(".office-pixi-canvas").screenshot({
      path: path.join(screenshotDir, `organization-office-canvas-${name}.png`),
    });
    assert(canvasScreenshot.length > 10000, `${name}: rendered panorama must contain non-trivial pixels`);
    const selected = await page.evaluate(() => window.LambooOffice.selectEmployee("employee_research_analyst"));
    assert.strictEqual(selected, true, `${name}: panorama employee selection bridge must be active`);
    await page.locator(".office-agent-inspector").waitFor({ state: "visible" });
    await page.locator(".office-agent-inspector [data-close-office-agent-inspector]").click();
    await clickWorkspaceView(page, "organization");
    await page.locator(".office-organization-floor").waitFor({ state: "visible", timeout: 10000 });
  }

  await page.screenshot({
    path: path.join(screenshotDir, `organization-office-${name}.png`),
    fullPage: true,
  });
  return { ...result, animationProbe, panoramaProbe };
}

async function inspectPendingCeoCommandContext(page) {
  const pendingOrderId = "SO-PENDING-9001";
  const commandRequests = [];
  let releaseCeoResponse;
  let resolveFirstCommand;
  let resolveSecondCommand;
  const responseGate = new Promise((resolve) => {
    releaseCeoResponse = resolve;
  });
  const secondCommandReceived = new Promise((resolve) => {
    resolveSecondCommand = resolve;
  });
  const firstCommandReceived = new Promise((resolve) => {
    resolveFirstCommand = resolve;
  });
  let pageStateSnapshot = null;
  page.on("dialog", (dialog) => dialog.dismiss());
  await page.addInitScript(() => {
    localStorage.setItem("ceoWorkspaceView", "tasks");
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("ceoWorkspaceView:")) localStorage.setItem(key, "tasks");
    }
  });
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const visualMission = {
      id: "mission_visual_existing",
      title: "待处理客户问题",
      goal: "处理客户问题并继续当前会话。",
      founderInput: "处理客户问题并继续当前会话。",
      status: "waiting_input",
      missionPlan: {
        missionTitle: "待处理客户问题",
        missionType: "customer_service_resolution",
        understanding: "处理客户问题并继续当前会话。",
        tasks: [],
        deliverables: [],
        blockingConfig: [],
        missingInformation: ["等待老板补充"],
        verification: { status: "blocked", issues: [] },
      },
    };
    pageStateSnapshot = {
      ...payload,
      missions: [visualMission, ...(payload.missions || []).filter((mission) => mission.id !== visualMission.id)],
      organization: {
        ...(payload.organization || {}),
        runtime: {
          ...(payload.organization?.runtime || {}),
          activeMissionId: visualMission.id,
          assignments: [
            {
              id: "assignment_visual_existing",
              taskId: "task_visual_existing",
              departmentId: "planning",
              roleId: "research_analyst",
              agentInstanceId: "employee_research_analyst",
              status: "planned",
            },
          ],
          employeeStates: {
            ...(payload.organization?.runtime?.employeeStates || {}),
            employee_research_analyst: {
              status: "thinking",
              missionId: visualMission.id,
              taskId: "task_visual_existing",
            },
          },
        },
      },
    };
    await route.fulfill({
      response,
      contentType: "application/json",
      body: JSON.stringify(pageStateSnapshot),
    });
  });
  await page.route("**/api/ceo/command", async (route) => {
    const requestBody = route.request().postDataJSON();
    commandRequests.push(requestBody);
    if (commandRequests.length === 1) {
      resolveFirstCommand(requestBody);
      await responseGate;
    }
    else resolveSecondCommand(requestBody);
    const missionId = requestBody.currentMissionId || "mission_pending_visual";
    const blocked = commandRequests.length === 1;
    const missionPlan = {
      missionTitle: blocked ? "等待补充事实" : "同一 Mission 重新规划完成",
      missionType: blocked ? "customer_service_resolution" : "owner_reply",
      ceoReply: blocked ? "需要补充一个事实后继续当前 Mission。" : "已在同一 Mission 中重新规划。",
      requiresUserInput: blocked,
      tasks: [],
      deliverables: [],
      blockingConfig: [],
      missingInformation: blocked ? ["请确认最终处理口径"] : [],
      verification: blocked
        ? {
            status: "blocked",
            issues: [{ code: "MISSING_REQUIRED_INFORMATION", severity: "blocking", message: "请确认最终处理口径" }],
            blocking: [{ code: "MISSING_REQUIRED_INFORMATION", severity: "blocking", message: "请确认最终处理口径" }],
            replan: [],
          }
        : { status: "ready", issues: [] },
    };
    const responseMission = {
      ...((pageStateSnapshot?.missions || []).find((mission) => mission.id === missionId) || {}),
      id: missionId,
      title: missionPlan.missionTitle,
      goal: requestBody.prompt,
      founderInput: requestBody.prompt,
      status: blocked ? "waiting_input" : "completed",
      missionPlan,
    };
    pageStateSnapshot = {
      ...(pageStateSnapshot || {}),
      missions: [responseMission, ...(pageStateSnapshot?.missions || []).filter((mission) => mission.id !== missionId)],
    };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        commandMode: blocked ? "follow_up" : "follow_up_reply",
        blocked,
        mission: responseMission,
        state: pageStateSnapshot,
        ceoReply: blocked ? "需要补充一个事实后继续当前 Mission。" : "已在同一 Mission 中重新规划。",
        missionPlan,
      }),
    });
  });
  let progressPollCount = 0;
  await page.route("**/api/ceo/command-progress/*", async (route) => {
    progressPollCount += 1;
    const progressId = route.request().url().split("/").pop();
    const event = progressPollCount > 1
      ? { stage: "planning", label: "正在生成 Mission Plan", detail: "正在拆解工作包、员工分工和交付约定。", status: "running" }
      : { stage: "intent", label: "正在处理这条回复", detail: "这条回复会保留在当前任务中。", status: "running" };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        progress: {
          id: progressId,
          status: "running",
          current: event,
          events: [
            { stage: "received", label: "已接收需求", detail: "已收到。", status: "completed" },
            event,
          ],
        },
      }),
    });
  });
  await page.route("**/api/attachments", async (route) => {
    const requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        attachment: {
          id: "attachment_visual_fixture",
          name: requestBody.name,
          type: requestBody.type,
          size: requestBody.size,
        },
      }),
    });
  });

  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.locator("#missionForm textarea[name='prompt']").waitFor({ state: "visible", timeout: 15000 });
  const conversationSelect = page.locator("[data-ceo-conversation-select]");
  const existingMissionId = await conversationSelect.locator("option:not([value='__new__'])").first().getAttribute("value");
  assert(existingMissionId, "the blocked follow-up visual check requires one existing Mission conversation");
  await conversationSelect.selectOption(existingMissionId);
  await page.locator("#missionForm textarea[name='prompt']").waitFor({ state: "visible", timeout: 10000 });
  await clickWorkspaceView(page, "panorama");
  await page.locator("[data-office-canvas][data-office-ready='true']").waitFor({ state: "visible", timeout: 20000 });
  await page.waitForFunction((missionId) => {
    const office = window.LambooOffice?.inspect?.();
    return office?.missionId === missionId
      && office.employeeStates?.some((item) => item.employeeId === "employee_research_analyst" && item.status === "thinking");
  }, existingMissionId, { timeout: 10000 });
  await page.locator("[data-ceo-conversation-select]").selectOption("__new__");
  await page.waitForFunction(() => {
    const office = window.LambooOffice?.inspect?.();
    return document.querySelector("[data-ceo-conversation-select]")?.value === "__new__"
      && office?.missionId === ""
      && office.employeeStates?.filter((item) => item.employeeId !== "employee_ceo").every((item) => item.status === "idle");
  }, null, { timeout: 10000 });
  const newConversationPanorama = await page.evaluate(() => window.LambooOffice?.inspect?.() || null);
  assert.strictEqual(newConversationPanorama?.missionId, "", "a new conversation panorama must detach from every previous Mission");
  assert(
    (newConversationPanorama?.employeeStates || []).filter((item) => item.employeeId !== "employee_ceo").every((item) => item.status === "idle"),
    "a new conversation must clear previous Mission members from the project war room",
  );
  await page.locator("[data-ceo-conversation-select]").selectOption(existingMissionId);
  await page.waitForFunction((missionId) => window.LambooOffice?.inspect?.().missionId === missionId, existingMissionId, { timeout: 10000 });
  await clickWorkspaceView(page, "organization");
  await page.locator(".office-organization-floor").waitFor({ state: "visible", timeout: 10000 });
  const beforeAttachment = await page.evaluate(() => {
    const floor = document.querySelector(".office-organization-floor").getBoundingClientRect();
    const composer = document.querySelector(".pixel-ceo-command").getBoundingClientRect();
    return { floorHeight: floor.height, composerHeight: composer.height };
  });
  const fixturePath = path.join(__dirname, "..", "public", "assets", "office", "roles", "ceo-idle.png");
  await page.locator("#ceoFileInput").setInputFiles(fixturePath);
  await page.locator(".attachment-preview-card.uploaded").waitFor({ state: "visible", timeout: 15000 });
  const afterAttachment = await page.evaluate(() => {
    const floor = document.querySelector(".office-organization-floor").getBoundingClientRect();
    const composer = document.querySelector(".pixel-ceo-command").getBoundingClientRect();
    const actions = document.querySelector(".pixel-command-actions").getBoundingClientRect();
    const attachmentList = document.querySelector(".attachment-preview-list").getBoundingClientRect();
    const assistant = document.querySelector("[data-ceo-assistant]")?.getBoundingClientRect?.() || null;
    return {
      floorHeight: floor.height,
      composerHeight: composer.height,
      actionsBottom: actions.bottom,
      composerBottom: composer.bottom,
      attachmentHeight: attachmentList.height,
      assistantBottom: assistant?.bottom || 0,
      composerTop: composer.top,
    };
  });
  assert(Math.abs(afterAttachment.floorHeight - beforeAttachment.floorHeight) <= 1, "uploaded attachments must not squeeze the organization floor");
  assert(Math.abs(afterAttachment.composerHeight - beforeAttachment.composerHeight) <= 1, "the CEO composer must keep one fixed desktop height with attachments");
  assert(afterAttachment.actionsBottom <= afterAttachment.composerBottom + 1, "the send row must remain inside the visible composer");
  assert(afterAttachment.attachmentHeight <= 61, "attachment previews must scroll inside their bounded row");
  assert(afterAttachment.assistantBottom <= afterAttachment.composerTop - 8, "the CEO assistant must stay above the fixed composer interaction boundary");
  await clickWorkspaceView(page, "tasks");
  const previousWorkspaceText = await page.locator(".ceo-task-workspace").innerText();
  const previousMissionIds = [...new Set(previousWorkspaceText.match(/SO-[A-Z0-9-]+/g) || [])];

  await page.locator("#missionForm textarea[name='prompt']").fill(`处理订单 ${pendingOrderId} 的客户投诉，给出处理方案和客户回复。`);
  const submitButton = page.locator("#missionForm [data-submit-mission]");
  assert.strictEqual(await submitButton.isDisabled(), false, "the CEO submit button must be enabled before dispatch");
  await submitButton.click();
  await Promise.race([
    firstCommandReceived,
    new Promise((_, reject) => setTimeout(() => reject(new Error("the first CEO command was not dispatched")), 10000)),
  ]);
  await page.locator(".ceo-planning-progress").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("[data-pending-ceo-task-workspace]").waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(() => document.querySelector(".ceo-planning-progress")?.innerText.includes("正在生成 Mission Plan"), null, { timeout: 10000 });

  const pendingWorkspaceText = await page.locator("[data-pending-ceo-task-workspace]").innerText();
  assert(pendingWorkspaceText.includes(pendingOrderId), "pending CEO workspace must show the newly submitted instruction");
  for (const missionId of previousMissionIds) {
    assert(!pendingWorkspaceText.includes(missionId), `pending CEO workspace must not expose stale mission ${missionId}`);
  }
  assert.strictEqual(await page.locator(".ceo-verifier-dot.pending").count(), 1, "Plan Verifier must wait for the new plan instead of showing a stale pass state");
  assert.strictEqual(await page.locator("[data-pending-ceo-task-workspace] .work-package-row").count(), 0, "pending CEO workspace must not reuse old work packages");

  await clickWorkspaceView(page, "organization");
  await page.locator(".office-organization-floor").waitFor({ state: "visible", timeout: 10000 });
  await page.locator(".ceo-sidebar-activity").waitFor({ state: "visible", timeout: 10000 });
  const sidebarPlanningGeometry = await page.evaluate(() => {
    const card = document.querySelector(".ceo-sidebar-activity").getBoundingClientRect();
    const toggle = document.querySelector("#sidebarToggle").getBoundingClientRect();
    const sidebar = document.querySelector(".enterprise-app .sidebar").getBoundingClientRect();
    return {
      card: { left: card.left, top: card.top, right: card.right, bottom: card.bottom, width: card.width, height: card.height },
      toggle: { left: toggle.left, top: toggle.top, right: toggle.right, bottom: toggle.bottom, width: toggle.width, height: toggle.height },
      sidebar: { left: sidebar.left, top: sidebar.top, right: sidebar.right, bottom: sidebar.bottom, width: sidebar.width, height: sidebar.height },
    };
  });
  assert.strictEqual(await page.locator(".ceo-sidebar-activity-item").count(), 1, "execution live must show only the current sequential step");
  assert(!(await page.locator(".ceo-sidebar-activity").innerText()).includes("不限条数"), "execution live must not show implementation wording about row limits");
  assert(!(await page.locator("[data-ceo-assistant]").innerText()).includes("判断目标与任务边界"), "CEO assistant must not expose mechanical task-boundary classification");
  assert(sidebarPlanningGeometry.card.top >= sidebarPlanningGeometry.toggle.bottom + 6, "execution live must sit below the collapse control");
  assert(sidebarPlanningGeometry.card.left >= sidebarPlanningGeometry.sidebar.left - 1 && sidebarPlanningGeometry.card.right <= sidebarPlanningGeometry.sidebar.right + 1, "execution live must remain inside the navigation rail");
  assert.strictEqual(await page.locator(".ceo-workspace-viewport .ceo-planning-progress, .ceo-workspace-viewport .ceo-sidebar-activity").count(), 0, "planning progress must not overlay the organization workspace");
  await page.screenshot({
    path: path.join(screenshotDir, "ceo-sidebar-execution-live.png"),
    fullPage: true,
  });
  await page.locator("#sidebarToggle").click();
  await page.waitForFunction(() => document.querySelector(".enterprise-app")?.classList.contains("sidebar-collapsed"), null, { timeout: 10000 });
  const collapsedPlanningGeometry = await page.locator(".ceo-sidebar-activity").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const toggle = document.querySelector("#sidebarToggle").getBoundingClientRect();
    return { width: rect.width, height: rect.height, top: rect.top, toggleBottom: toggle.bottom };
  });
  assert(Math.abs(collapsedPlanningGeometry.width - 48) <= 1 && Math.abs(collapsedPlanningGeometry.height - 48) <= 1, "collapsed execution live must become a 48px square");
  assert(collapsedPlanningGeometry.top >= collapsedPlanningGeometry.toggleBottom + 6, "collapsed execution live square must remain below the sidebar toggle");
  await page.locator("#sidebarToggle").click();
  await page.waitForFunction(() => !document.querySelector(".enterprise-app")?.classList.contains("sidebar-collapsed"), null, { timeout: 10000 });
  const activeOldEmployees = page.locator(".office-employee:not([data-office-agent='employee_ceo']).working, .office-employee:not([data-office-agent='employee_ceo']).thinking, .office-employee:not([data-office-agent='employee_ceo']).reviewing, .office-employee:not([data-office-agent='employee_ceo']).blocked, .office-employee:not([data-office-agent='employee_ceo']).done");
  assert.strictEqual(await activeOldEmployees.count(), 0, "new CEO planning must reset every previous non-CEO employee state to idle");

  await clickWorkspaceView(page, "panorama");
  await page.locator("[data-office-canvas][data-office-ready='true']").waitFor({ state: "visible", timeout: 20000 });
  assert.strictEqual(await page.locator(".ceo-sidebar-activity").count(), 1, "panorama planning must keep current execution live in the sidebar");
  assert.strictEqual(await page.locator(".ceo-sidebar-activity-item").count(), 1, "panorama execution live must still show only one current step");
  assert.strictEqual(await page.locator(".ceo-workspace-viewport .ceo-planning-progress").count(), 0, "panorama planning must not restore the old workspace overlay");
  await page.waitForTimeout(520);
  const pendingPanorama = await page.evaluate(() => window.LambooOffice?.inspect?.() || null);
  assert.strictEqual(pendingPanorama?.missionId, "pending_ceo_command", "panorama runtime must bind to the new pending command instead of the previous mission");
  assert(
    (pendingPanorama?.employeeStates || []).filter((item) => item.employeeId !== "employee_ceo").every((item) => item.status === "idle"),
    "panorama must not preserve previous employee activity while the CEO plans a new mission",
  );

  await clickWorkspaceView(page, "tasks");
  await page.locator("[data-pending-ceo-task-workspace]").waitFor({ state: "visible", timeout: 10000 });
  assert.strictEqual(await page.locator(".ceo-sidebar-activity").count(), 1, "task view must keep one consistent current execution step in the sidebar");

  await page.screenshot({
    path: path.join(screenshotDir, "ceo-pending-command-context.png"),
    fullPage: true,
  });
  releaseCeoResponse();
  await page.waitForFunction(() => {
    const input = document.querySelector("#missionForm textarea[name='prompt']");
    return input && !input.readOnly && input.value === "" && document.querySelectorAll(".attachment-preview-card").length === 0;
  }, null, { timeout: 10000 });
  assert.strictEqual(await page.locator("#missionForm textarea[name='prompt']").inputValue(), "", "a blocked response must return a clean input in the same conversation");
  assert.strictEqual(await page.locator(".attachment-preview-card").count(), 0, "a blocked response must consume the already submitted attachment cards");
  await page.locator("#missionForm textarea[name='prompt']").fill("请根据现有信息重新规划，不要新建 Mission。");
  await page.locator("#missionForm [data-submit-mission]").click();
  const secondRequest = await Promise.race([
    secondCommandReceived,
    new Promise((_, reject) => setTimeout(() => reject(new Error("same-Mission replan request was not dispatched")), 10000)),
  ]);
  assert.strictEqual(secondRequest.conversationMode, "continue_current", "replanning after a blocker must continue the selected Mission conversation");
  assert.strictEqual(secondRequest.currentMissionId, commandRequests[0].currentMissionId, "replanning must retain the same Mission id");
  assert.strictEqual(secondRequest.attachments.length, 0, "consumed attachments must not be resent unless the owner uploads them again");
  await page.waitForTimeout(100);
  // The caller closes this dedicated page immediately after the probe. Keeping
  // page-scoped routes until close avoids racing a final live-state poll that is
  // already inside route.fetch().
  return { pendingOrderId, previousMissionIds, beforeAttachment, afterAttachment, progressPollCount };
}

(async () => {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const characterAtlas = inspectCharacterAtlas();
  const visualServer = await ensureVisualServer();
  let browser = null;
  try {
    browser = await chromium.launch({ headless: true });
    const eventRevision = await inspectOrganizationEventStream();
    const organizationRunCount = await inspectOrganizationRunsApi();
    const desktopProfiles = [
      ["desktop-short", { width: 1280, height: 720 }],
      ["desktop-100", { width: 1440, height: 900 }],
      ["desktop-wide-shallow", { width: 1920, height: 900 }],
      ["desktop-90", { width: 1600, height: 1000 }],
      ["desktop-80", { width: 1920, height: 1080 }],
    ];
    const desktopResults = {};
    for (const [name, viewport] of desktopProfiles) {
      const desktop = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      desktopResults[name] = await inspectOffice(desktop, name);
      await desktop.close();
    }

    const pendingContextPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const pendingCommandContext = await inspectPendingCeoCommandContext(pendingContextPage);
    await pendingContextPage.close();

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const mobileResult = await inspectOffice(mobile, "mobile");
    await mobile.close();

    console.log(JSON.stringify({
      status: "passed",
      eventRevision,
      organizationRunCount,
      pendingCommandContext,
      characterAtlas,
      desktop: Object.fromEntries(Object.entries(desktopResults).map(([name, result]) => [name, {
        departments: result.departmentCount,
        employees: result.employeeCount,
        derivedAvatars: result.derivedAvatarCount,
        floor: result.floor,
        composer: result.composer,
        animationProbe: result.animationProbe,
        pixi: result.pixi,
      }])),
      mobile: {
        departments: mobileResult.departmentCount,
        employees: mobileResult.employeeCount,
        derivedAvatars: mobileResult.derivedAvatarCount,
        floor: mobileResult.floor,
        pixi: mobileResult.pixi,
      },
      screenshots: [
        ...desktopProfiles.map(([name]) => path.join(screenshotDir, `organization-office-${name}.png`)),
        path.join(screenshotDir, "organization-office-mobile.png"),
        path.join(screenshotDir, "organization-office-inspector-desktop.png"),
        path.join(screenshotDir, "organization-office-inspector-mobile.png"),
        path.join(screenshotDir, "organization-office-canvas-desktop.png"),
        path.join(screenshotDir, "organization-task-view-desktop.png"),
        path.join(screenshotDir, "organization-task-view-mobile.png"),
        path.join(screenshotDir, "ceo-sidebar-execution-live.png"),
        path.join(screenshotDir, "ceo-pending-command-context.png"),
      ],
    }, null, 2));
  } finally {
    await browser?.close();
    visualServer?.kill();
  }
})().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
