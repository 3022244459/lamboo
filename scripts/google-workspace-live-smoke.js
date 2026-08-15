#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const baseUrl = String(process.env.LAMBOO_LIVE_SMOKE_BASE_URL || "http://127.0.0.1:4179").replace(/\/+$/, "");
const presentationTokenFile = path.join(projectRoot, "data", "runtime", "local-presentation.token");
const reportFile = path.join(projectRoot, "data", "runtime", "google-workspace-live-smoke-report.json");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeReport(report) {
  fs.mkdirSync(path.dirname(reportFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(reportFile, 0o600);
}

async function readJson(response, label) {
  const body = await response.text();
  let payload = null;
  try {
    payload = body ? JSON.parse(body) : null;
  } catch {
    payload = { error: body.slice(0, 500) };
  }
  if (!response.ok) {
    const error = new Error(`${label} failed with HTTP ${response.status}: ${payload?.error || payload?.message || "unknown error"}`);
    error.code = payload?.code || "LIVE_SMOKE_HTTP_FAILED";
    error.statusCode = response.status;
    throw error;
  }
  return payload;
}

async function authenticate() {
  const token = fs.readFileSync(presentationTokenFile, "utf8").trim();
  if (!token) throw Object.assign(new Error("Local presentation token is unavailable."), { code: "LOCAL_PRESENTATION_TOKEN_MISSING" });
  const response = await fetch(`${baseUrl}/api/auth/local-presentation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const payload = await readJson(response, "Local presentation login");
  const cookie = String(response.headers.get("set-cookie") || "").split(";")[0];
  if (!cookie.startsWith("lamboo_session=")) {
    throw Object.assign(new Error("Local presentation login did not issue a session cookie."), { code: "LOCAL_PRESENTATION_SESSION_MISSING" });
  }
  return { cookie, state: payload.state || {}, accountId: payload.accountId || "" };
}

async function api(cookie, pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || "GET",
    headers: {
      Accept: "application/json",
      Cookie: cookie,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  return readJson(response, `${options.method || "GET"} ${pathname}`);
}

async function execute(cookie, input) {
  const payload = await api(cookie, "/api/skills/google_workspace/execute", {
    method: "POST",
    body: { mode: "real", input },
  });
  const run = payload?.toolRun || {};
  if (run.status !== "completed") {
    const error = new Error(`Google Workspace ${input.action} did not complete: ${run.error || run.output?.code || run.status || "unknown"}`);
    error.code = run.output?.code || "GOOGLE_WORKSPACE_LIVE_ACTION_FAILED";
    error.toolRun = run;
    throw error;
  }
  return run;
}

function connectedGoogleAccount(state = {}) {
  const session = (state.integrationConnectionSessions || []).find((item) => (
    item.skillId === "google_workspace"
      && item.status === "connected"
      && item.verification?.connectionVerified === true
  ));
  const resource = (session?.resources || []).find((item) => String(item.name || item.externalId || "").includes("@"));
  const name = String(resource?.name || "").trim();
  const externalId = String(resource?.externalId || "").trim();
  return name.includes("@") ? name : externalId.includes("@") ? externalId : "";
}

async function main() {
  const startedAt = new Date().toISOString();
  const unique = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const report = {
    protocol: "lamboo.google-workspace-live-smoke.v1",
    status: "running",
    startedAt,
    completedAt: "",
    accountId: "",
    connectedAccount: "",
    email: { status: "pending" },
    calendar: { status: "pending", cleanupVerified: false },
    secretsIncluded: false,
  };
  let cookie = "";
  let createdEventId = "";
  let eventDeleted = false;
  try {
    const auth = await authenticate();
    cookie = auth.cookie;
    report.accountId = auth.accountId;
    report.connectedAccount = connectedGoogleAccount(auth.state);
    if (!report.connectedAccount) {
      throw Object.assign(new Error("No verified Google Workspace account is connected in the presentation workspace."), { code: "GOOGLE_WORKSPACE_CONNECTION_NOT_READY" });
    }

    const profileRun = await execute(cookie, { action: "get_profile", timeoutMs: 15000 });
    const profileEmail = String(profileRun.output?.profile?.emailAddress || "").trim();
    if (!profileEmail || profileEmail.toLowerCase() !== report.connectedAccount.toLowerCase()) {
      throw Object.assign(new Error("Google profile does not match the workspace-bound account."), { code: "GOOGLE_WORKSPACE_ACCOUNT_MISMATCH" });
    }

    const reusableMailRun = process.argv.includes("--reuse-latest-email")
      ? (auth.state.toolRuns || []).find((run) => (
          run.status === "completed"
            && run.input?.skillId === "google_workspace"
            && ["send_email", "send_message"].includes(run.input?.payload?.action)
            && String(run.input?.payload?.subject || "").startsWith("[Lamboo 验收] Google Workspace 闭环")
            && run.output?.providerReceiptVerified === true
        ))
      : null;
    const subject = reusableMailRun?.input?.payload?.subject || `[Lamboo 验收] Google Workspace 闭环 ${unique}`;
    const mailKey = reusableMailRun?.invocation?.idempotencyKey || `google-live-smoke-mail-${unique}`;
    const mailRun = reusableMailRun || await execute(cookie, {
      action: "send_email",
      to: report.connectedAccount,
      subject,
      body: "这是 Lamboo Google Workspace 真实闭环验收邮件，仅发送给当前已连接账号本人。无需回复。",
      approved: true,
      idempotent: true,
      idempotencyKey: mailKey,
    });
    const mailReceipt = String(mailRun.output?.providerReceiptId || mailRun.output?.message?.id || "").trim();
    if (!mailReceipt || mailRun.output?.providerReceiptVerified !== true) {
      throw Object.assign(new Error("Gmail accepted the request without a verified provider receipt."), { code: "GMAIL_PROVIDER_RECEIPT_MISSING" });
    }
    let mailReadBack = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt) await delay(1000);
      const readRun = await execute(cookie, { action: "get_gmail_message", messageId: mailReceipt });
      if (String(readRun.output?.message?.id || "") === mailReceipt) {
        mailReadBack = { toolRunId: readRun.id, matchedProviderReceipt: true };
        break;
      }
    }
    if (!mailReadBack) {
      throw Object.assign(new Error("Gmail send receipt could not be read back through the authorized mailbox."), { code: "GMAIL_READBACK_NOT_FOUND" });
    }
    report.email = {
      status: "passed",
      recipient: report.connectedAccount,
      sendToolRunId: mailRun.id,
      providerReceiptId: mailReceipt,
      providerReceiptVerified: true,
      readBack: mailReadBack,
    };

    const nowMs = Date.now();
    const eventStart = new Date(nowMs + 5 * 60 * 1000).toISOString();
    const eventEnd = new Date(nowMs + 15 * 60 * 1000).toISOString();
    const eventTitle = `Lamboo Google Workspace 验收 ${unique}`;
    const calendarKey = `google-live-smoke-calendar-${unique}`;
    const createRun = await execute(cookie, {
      action: "create_calendar_event",
      calendarId: "primary",
      summary: eventTitle,
      description: "Lamboo 自动验收临时事件；读取验证后会立即删除。",
      start: eventStart,
      end: eventEnd,
      approved: true,
      idempotent: true,
      idempotencyKey: calendarKey,
    });
    createdEventId = String(createRun.output?.providerReceiptId || createRun.output?.event?.id || "").trim();
    if (!createdEventId || createRun.output?.providerReceiptVerified !== true) {
      throw Object.assign(new Error("Google Calendar accepted the request without a verified provider receipt."), { code: "GOOGLE_CALENDAR_PROVIDER_RECEIPT_MISSING" });
    }

    const eventReadRun = await execute(cookie, {
      action: "get_calendar_event",
      calendarId: "primary",
      eventId: createdEventId,
    });
    if (String(eventReadRun.output?.event?.id || "") !== createdEventId) {
      throw Object.assign(new Error("Google Calendar event could not be read back by its provider receipt."), { code: "GOOGLE_CALENDAR_READBACK_MISMATCH" });
    }

    const deleteRun = await execute(cookie, {
      action: "delete_calendar_event",
      calendarId: "primary",
      eventId: createdEventId,
      approved: true,
      idempotent: true,
      idempotencyKey: `google-live-smoke-calendar-delete-${unique}`,
    });
    eventDeleted = deleteRun.output?.event?.deleted === true
      && String(deleteRun.output?.providerReceiptId || "") === createdEventId
      && deleteRun.output?.providerReceiptVerified === true;
    if (!eventDeleted) {
      throw Object.assign(new Error("Google Calendar deletion did not return a verified provider receipt."), { code: "GOOGLE_CALENDAR_DELETE_RECEIPT_MISSING" });
    }

    const listRun = await execute(cookie, {
      action: "list_calendar_events",
      calendarId: "primary",
      query: eventTitle,
      timeMin: new Date(nowMs - 5 * 60 * 1000).toISOString(),
      timeMax: new Date(nowMs + 30 * 60 * 1000).toISOString(),
      limit: 10,
    });
    const remaining = Array.isArray(listRun.output?.events?.items) ? listRun.output.events.items : [];
    const cleanupVerified = !remaining.some((item) => String(item.id || "") === createdEventId);
    if (!cleanupVerified) {
      throw Object.assign(new Error("The temporary Google Calendar event is still visible after deletion."), { code: "GOOGLE_CALENDAR_CLEANUP_NOT_VERIFIED" });
    }
    report.calendar = {
      status: "passed",
      createToolRunId: createRun.id,
      readBackToolRunId: eventReadRun.id,
      deleteToolRunId: deleteRun.id,
      providerReceiptId: createdEventId,
      providerReceiptVerified: true,
      cleanupVerified,
    };
    report.status = "passed";
  } catch (error) {
    report.status = "failed";
    report.error = { code: error.code || "GOOGLE_WORKSPACE_LIVE_SMOKE_FAILED", message: error.message };
    throw error;
  } finally {
    if (cookie && createdEventId && !eventDeleted) {
      try {
        const cleanupRun = await execute(cookie, {
          action: "delete_calendar_event",
          calendarId: "primary",
          eventId: createdEventId,
          approved: true,
          idempotent: true,
          idempotencyKey: `google-live-smoke-calendar-emergency-cleanup-${unique}`,
        });
        report.calendar = {
          ...(report.calendar || {}),
          emergencyCleanupToolRunId: cleanupRun.id,
          cleanupVerified: cleanupRun.output?.event?.deleted === true,
        };
      } catch (cleanupError) {
        report.calendar = {
          ...(report.calendar || {}),
          cleanupVerified: false,
          cleanupError: { code: cleanupError.code || "GOOGLE_CALENDAR_EMERGENCY_CLEANUP_FAILED", message: cleanupError.message },
        };
      }
    }
    report.completedAt = new Date().toISOString();
    writeReport(report);
  }

  console.log(JSON.stringify({
    status: report.status,
    connectedAccount: report.connectedAccount,
    email: report.email,
    calendar: report.calendar,
    reportFile: path.relative(projectRoot, reportFile),
    secretsIncluded: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(`${error.code || "GOOGLE_WORKSPACE_LIVE_SMOKE_FAILED"}: ${error.message}`);
  process.exitCode = 1;
});
