#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

let baseUrl = process.env.LAMBOO_BASE_URL || "";
let sessionToken = process.env.LAMBOO_SESSION_TOKEN || "";

function sessionHash(token, secret) {
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

async function availablePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      listener.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

async function waitForServer(child, output) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Customer-service test server exited early (${child.exitCode})\n${output.join("")}`);
    try {
      const response = await fetch(`${baseUrl}/api/health/live`);
      if (response.ok) return;
    } catch {
      // The isolated child is still binding its local port.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Customer-service test server did not become ready.\n${output.join("")}`);
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function startIsolatedRuntime() {
  if (baseUrl) {
    if (!sessionToken) throw new Error("LAMBOO_SESSION_TOKEN is required when LAMBOO_BASE_URL points to an existing authenticated runtime.");
    return null;
  }
  const projectRoot = path.resolve(__dirname, "..");
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-customer-service-production-"));
  const secret = `customer-service-${crypto.randomBytes(24).toString("hex")}`;
  sessionToken = `customer-service-session-${crypto.randomBytes(24).toString("base64url")}`;
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const runtimeEnv = {
    ...process.env,
    APP_AUTH_SECRET: secret,
    AI_PROVIDER: "mock",
    DEEPSEEK_API_KEY: "",
    CUSTOMER_SERVICE_STORAGE: "json",
    HOST: "127.0.0.1",
    PORT: String(port),
    LAMBOO_DATA_DIR: tempRoot,
    LAMBOO_RUNTIME_STATE_DIR: tempRoot,
    LAMBOO_RUNTIME_DATA_FILE: path.join(tempRoot, "workflow-data.json"),
    WORKFLOW_POSTGRES_URL: "",
    CLOUD_CONTROL_PLANE_URL: "",
  };
  Object.assign(process.env, runtimeEnv);
  const runtime = require("../server");
  const { loginAccount } = require("../packages/account-control");
  const rootData = runtime.loadData();
  rootData.profile = { ...(rootData.profile || {}), industryPackId: "commerce" };
  rootData.customerService = { emptyWorkspace: false };
  loginAccount(rootData, {
    accountId: "local_account",
    email: "customer-service-production@lamboo.test",
    displayName: "Customer Service Production Audit",
    workspaceName: "Customer Service Production Audit",
    loginMethod: "customer_service_production_regression",
    sessionHash: sessionHash(sessionToken, secret),
    plan: "enterprise",
  }, { env: runtimeEnv });
  const workspace = runtime.ensureAccountWorkspaceData(
    rootData,
    "local_account",
    rootData.accountControl,
    {
      accountId: "local_account",
      email: "customer-service-production@lamboo.test",
      displayName: "Customer Service Production Audit",
      workspaceName: "Customer Service Production Audit",
    },
  ).data;
  workspace.profile = { ...(workspace.profile || {}), industryPackId: "commerce" };
  workspace.customerService = runtime.normalizeCustomerServiceState({ emptyWorkspace: false });
  rootData.accountWorkspaces.local_account = workspace;
  runtime.saveData(rootData);
  const output = [];
  const child = spawn(process.execPath, ["server.js"], {
    cwd: projectRoot,
    env: runtimeEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => output.push(chunk.toString()));
  child.stderr.on("data", (chunk) => output.push(chunk.toString()));
  await waitForServer(child, output);
  return { child, tempRoot };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function requestJson(pathname, options = {}) {
  const response = await fetch(baseUrl + pathname, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Host: "app.lamboo.work",
      "X-Forwarded-Host": "app.lamboo.work",
      Cookie: `lamboo_session=${encodeURIComponent(sessionToken)}`,
      ...(options.headers || {}),
    },
  });
  return {
    status: response.status,
    body: await readJson(response),
  };
}

async function setAiMode(storeId, aiMode) {
  return requestJson(`/api/customer-service/stores/${encodeURIComponent(storeId)}/ai`, {
    method: "PATCH",
    body: JSON.stringify({ aiMode, aiOn: aiMode !== "off" }),
  });
}

async function inbound(text, extra = {}) {
  return requestJson("/api/customer-service/inbound", {
    method: "POST",
    body: JSON.stringify({
      platform: "douyin",
      storeId: "douyin_orchid",
      externalConversationId: `production_core_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      externalCustomerId: `customer_${Date.now()}`,
      externalMessageId: `message_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      customerName: "Production Core Customer",
      text,
      ...extra,
    }),
  });
}

async function quickAction(action) {
  return requestJson(`/api/customer-service/actions/${encodeURIComponent(action)}`, {
    method: "POST",
    body: JSON.stringify({
      storeId: "douyin_orchid",
      source: "production_core_regression",
    }),
  });
}

async function runChecks() {
  const off = await setAiMode("douyin_orchid", "off");
  assert(off.status === 200, `AI mode off should save; status=${off.status} body=${JSON.stringify(off.body)}`);
  assert(off.body.store?.aiMode === "off", "store should report off mode");

  const offInbound = await inbound("你好，今天几月几号？");
  assert(offInbound.status === 201, "manual mode inbound should still persist customer message");
  assert(["human", "ticket"].includes(offInbound.body.result?.decision?.action), "off mode should hand off to human or ticket");
  assert(offInbound.body.result?.messages?.length === 1, "off mode must not auto-send AI reply");
  assert(offInbound.body.result?.ticket, "off mode should create a handoff ticket for operator follow-up");

  const draftMode = await setAiMode("douyin_orchid", "draft");
  assert(draftMode.status === 200, "AI draft mode should save");
  const draftInbound = await inbound("你好，你们店主要卖什么？");
  assert(draftInbound.status === 201, "draft mode inbound should be accepted");
  assert(draftInbound.body.result?.decision?.action === "draft", "draft mode should create AI draft");
  assert(draftInbound.body.result?.draft?.reply, "draft mode should return draft reply text");

  const autoMode = await setAiMode("douyin_orchid", "auto");
  assert(autoMode.status === 200, "AI auto mode should save");
  const risky = await inbound("我要投诉，必须赔偿 1000 元，不然我给差评");
  assert(risky.status === 201, "high-risk inbound should be accepted");
  assert(["human_handoff", "ticket"].includes(risky.body.result?.decision?.action), "high-risk message must not auto-send");
  assert(risky.body.result?.ticket, "high-risk message should create a ticket");
  const highRiskApproval = risky.body.result?.highRiskApproval;
  assert(highRiskApproval?.status === "pending", "high-risk ticket should create a pending supervision approval");
  assert(highRiskApproval?.ticketId === risky.body.result.ticket.id, "approval must be bound to the exact ticket");
  assert(highRiskApproval?.evidenceRefs?.length >= 4, "approval must cite message, decision, ticket, and QA evidence");
  assert(highRiskApproval?.actionExecuted === false, "creating an approval request must not execute a risky action");
  assert(risky.body.result.ticket.highRiskApprovalId === highRiskApproval.id, "ticket should expose its approval evidence link");
  const riskyTicketTitle = String(risky.body.result.ticket.title || "");
  assert(/^客服介入：/.test(riskyTicketTitle), "high-risk ticket title should use the human handoff title");
  assert(
    !riskyTicketTitle.includes("�") &&
      !riskyTicketTitle.includes("瀹㈡湇") &&
      !riskyTicketTitle.includes("楂橀") &&
      !riskyTicketTitle.includes("String(message"),
    "high-risk ticket title must not leak mojibake or template text",
  );
  const guardedReply = (risky.body.result?.messages || []).find((message) => message.role === "agent" && message.source === "ai_guarded_handoff");
  assert(guardedReply?.text, "high-risk handoff should still show a visible AI guarded reply");
  assert(
    /人工|核查|订单|凭证|处理方案/.test(guardedReply.text),
    `guarded reply should calm the customer and explain human follow-up; reply=${guardedReply.text}`,
  );
  assert(!/赔偿\s*1000|赔付\s*1000|补偿\s*1000|保证赔|一定赔/.test(guardedReply.text), "guarded reply must not promise a compensation amount");

  const approvalWithoutReason = await requestJson(`/api/customer-service/approvals/${encodeURIComponent(highRiskApproval.id)}/decision`, {
    method: "POST",
    body: JSON.stringify({ decision: "approve" }),
  });
  assert(approvalWithoutReason.status === 400, "high-risk approval must require an auditable decision reason");
  const approvalDecision = await requestJson(`/api/customer-service/approvals/${encodeURIComponent(highRiskApproval.id)}/decision`, {
    method: "POST",
    body: JSON.stringify({ decision: "approve", reason: "已确认由人工专员核查证据并拟定回复" }),
  });
  assert(approvalDecision.status === 200, "owner should be able to approve human review of a high-risk ticket");
  assert(approvalDecision.body.approval?.status === "approved", "approval status should be persisted");
  assert(approvalDecision.body.actionExecuted === false, "review approval must never pretend a refund or compensation was executed");
  assert(/^[a-f0-9]{64}$/.test(approvalDecision.body.decisionRecord?.evidenceHash || ""), "approval decision should carry immutable evidence hash");
  assert(approvalDecision.body.decisionRecord?.excludedActionScopes?.includes("refund"), "review approval must explicitly exclude financial actions");
  const idempotentDecision = await requestJson(`/api/customer-service/approvals/${encodeURIComponent(highRiskApproval.id)}/decision`, {
    method: "POST",
    body: JSON.stringify({ decision: "approve", reason: "客户端安全重试" }),
  });
  assert(idempotentDecision.status === 200 && idempotentDecision.body.idempotent === true, "same approval decision should be safely idempotent");
  const conflictingDecision = await requestJson(`/api/customer-service/approvals/${encodeURIComponent(highRiskApproval.id)}/decision`, {
    method: "POST",
    body: JSON.stringify({ decision: "reject", reason: "冲突决策不应覆盖原记录" }),
  });
  assert(conflictingDecision.status === 409, "a conflicting decision must not overwrite immutable approval evidence");

  const order = await quickAction("order-query");
  assert(order.status === 409, "order query without order connector should be blocked");
  assert(order.body.code === "ORDER_CONTEXT_MISSING" || order.body.result?.code === "ORDER_CONTEXT_MISSING", "order block should explain missing order context");

  const logistics = await quickAction("logistics-query");
  assert(logistics.status === 409, "logistics query without logistics connector should be blocked");
  assert(logistics.body.code === "LOGISTICS_CONTEXT_MISSING" || logistics.body.result?.code === "LOGISTICS_CONTEXT_MISSING", "logistics block should explain missing logistics context");

  const recommend = await quickAction("recommend-reply");
  assert(recommend.status === 200, "recommend reply should generate a draft");
  assert(recommend.body.result?.draft?.reply, "recommend reply should return draft reply");

  console.log(JSON.stringify({
    ok: true,
    aiModes: ["off", "draft", "auto"],
    riskyAction: risky.body.result.decision.action,
    highRiskApproval: "approved_human_review_only",
    highRiskApprovalEvidence: true,
    orderBlocked: order.status,
    logisticsBlocked: logistics.status,
    recommendDraft: Boolean(recommend.body.result.draft?.reply),
  }, null, 2));
}

async function main() {
  const isolated = await startIsolatedRuntime();
  try {
    await runChecks();
  } finally {
    if (isolated) {
      await stopChild(isolated.child);
      fs.rmSync(isolated.tempRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
