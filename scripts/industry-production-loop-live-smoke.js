#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("xlsx");

const projectRoot = path.resolve(__dirname, "..");
const runtimeDir = path.join(projectRoot, "data", "runtime");
const reportFile = path.join(runtimeDir, "industry-production-loop-live-smoke-report.json");
const factoryFixtureFile = path.join(runtimeDir, "industry-production-loop-factory-fixture.xlsx");

function loadRuntimeEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

// The recording/local-collaboration runtime uses an isolated state directory.
// Load that location before importing server.js, whose data paths are fixed at import time.
loadRuntimeEnv(path.join(runtimeDir, "agentteams.env"));

const {
  buildIndustryProductionLoopMissionPlan,
  getIndustryPack,
} = require("../packages/industry-packs");
const {
  auditExternalOperationReceipts,
  auditTenantIsolation,
} = require("../packages/production-operations-kernel");
const {
  createMissionShellFromPlan,
  currentPluginTenantContext,
  evaluateIndustryProductionLoop,
  executeSkillCapability,
  loadData,
} = require("../server");

const allowExternalWrites = process.argv.includes("--execute-writes");
const preflightOnly = process.argv.includes("--preflight-only");
const resumeFailedRun = process.argv.includes("--resume-failed-run");

function uniqueId(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
}

function clone(value) {
  return structuredClone(value);
}

function writePrivateJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

function connectedGoogleAccount(data = {}) {
  const session = (data.integrationConnectionSessions || []).find((item) => (
    item.skillId === "google_workspace"
      && item.status === "connected"
      && item.verification?.connectionVerified === true
  ));
  const resource = (session?.resources || []).find((item) => String(item.name || item.externalId || "").includes("@"));
  const name = String(resource?.name || "").trim();
  const externalId = String(resource?.externalId || "").trim();
  return name.includes("@") ? name : externalId.includes("@") ? externalId : "";
}

function selectConnectedWorkspaceData(runtimeData = {}) {
  if (connectedGoogleAccount(runtimeData)) return runtimeData;
  const workspaces = runtimeData.accountWorkspaces && typeof runtimeData.accountWorkspaces === "object"
    ? Object.values(runtimeData.accountWorkspaces)
    : [];
  return workspaces.find((workspace) => connectedGoogleAccount(workspace)) || runtimeData;
}

function isolatedWorkspaceData(baseData = {}, packId = "commerce") {
  const data = clone(baseData);
  data.profile = { ...(data.profile || {}), industryPackId: packId };
  data.missions = [];
  data.toolRuns = [];
  data.organizationRuns = [];
  return data;
}

async function execute(data, skillId, input, label) {
  const execution = await executeSkillCapability(data, skillId, input, { mode: "real" });
  const run = execution?.toolRun || {};
  if (run.status !== "completed") {
    const error = new Error(`${label || `${skillId}/${input.action || "execute"}`} did not complete: ${run.error || run.output?.code || run.status || "unknown"}`);
    error.code = run.output?.code || "INDUSTRY_LIVE_CAPABILITY_FAILED";
    error.toolRun = run;
    throw error;
  }
  return run;
}

function requireProviderReceipt(run, label) {
  const providerReceiptId = String(run?.output?.providerReceiptId || "").trim();
  if (!providerReceiptId || run?.output?.providerReceiptVerified !== true) {
    const error = new Error(`${label} completed without a verified provider receipt.`);
    error.code = "INDUSTRY_LIVE_PROVIDER_RECEIPT_MISSING";
    throw error;
  }
  return providerReceiptId;
}

function receiptFromRun(run = {}) {
  const receiptPath = String(run.invocation?.receiptPath || "").trim();
  if (!receiptPath || !fs.existsSync(receiptPath)) {
    const error = new Error(`Durable receipt file is missing for ${run.id || "tool run"}.`);
    error.code = "INDUSTRY_LIVE_DURABLE_RECEIPT_MISSING";
    throw error;
  }
  return JSON.parse(fs.readFileSync(receiptPath, "utf8").replace(/^\uFEFF/, ""));
}

function findDurableReceiptEvidence(providerReceiptId = "", idempotencyKey = "") {
  const outputRoot = path.join(projectRoot, "agent-output");
  if ((!providerReceiptId && !idempotencyKey) || !fs.existsSync(outputRoot)) return null;
  for (const outputName of fs.readdirSync(outputRoot)) {
    const outputDir = path.join(outputRoot, outputName);
    const receiptDir = path.join(outputDir, ".lamboo-runtime", "receipts");
    if (!fs.existsSync(receiptDir)) continue;
    for (const receiptName of fs.readdirSync(receiptDir)) {
      if (!receiptName.endsWith(".json")) continue;
      const receiptPath = path.join(receiptDir, receiptName);
      try {
        const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8").replace(/^\uFEFF/, ""));
        if (providerReceiptId && String(receipt.providerReceiptId || "") !== providerReceiptId) continue;
        if (idempotencyKey && String(receipt.idempotencyKey || "") !== idempotencyKey) continue;
        const workspacePath = path.join(outputDir, ".lamboo-runtime", "workspace.json");
        const workspace = fs.existsSync(workspacePath)
          ? JSON.parse(fs.readFileSync(workspacePath, "utf8").replace(/^\uFEFF/, ""))
          : {};
        return {
          missionId: String(workspace.missionId || ""),
          idempotencyKey: String(receipt.idempotencyKey || ""),
          providerReceiptId: String(receipt.providerReceiptId || ""),
          receiptPath,
          status: String(receipt.status || ""),
        };
      } catch {
        // Ignore unrelated or malformed historical receipt files.
      }
    }
  }
  return null;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function restoreProducerCheckpoint(data, mission, plan) {
  const outputRoot = path.join(projectRoot, "agent-output");
  const outputName = fs.readdirSync(outputRoot).find((name) => name.startsWith(`${mission.id}_`));
  const manifestPath = outputName ? path.join(outputRoot, outputName, "delivery-manifest.json") : "";
  if (!manifestPath || !fs.existsSync(manifestPath)) {
    const error = new Error("The prior producer checkpoint manifest is missing.");
    error.code = "INDUSTRY_LIVE_PRODUCER_CHECKPOINT_MISSING";
    throw error;
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  if (!files.length || files.some((file) => (
    !file.path
    || !fs.existsSync(file.path)
    || (file.sha256 && sha256File(file.path) !== file.sha256)
  ))) {
    const error = new Error("The prior producer checkpoint failed artifact hash verification.");
    error.code = "INDUSTRY_LIVE_PRODUCER_CHECKPOINT_INVALID";
    throw error;
  }
  const producerTask = taskBySpecialization(plan, "industry_operations");
  const tenant = currentPluginTenantContext(data);
  const run = {
    id: uniqueId("tool_checkpoint"),
    missionId: mission.id,
    tool: "skill:industry_scenario_delivery:execute",
    status: "completed",
    input: {
      skillId: "industry_scenario_delivery",
      mode: "real",
      payload: { missionId: mission.id, workPackageId: producerTask.id, missionPlan: plan },
    },
    output: {
      status: "completed",
      result: "producer_checkpoint_restored",
      files,
      checkpointManifestPath: manifestPath,
      checkpointHashVerified: true,
      resumedFromCheckpoint: true,
    },
    invocation: {
      tenant,
      effect: "read",
      outputSchemaValidated: true,
      resumedFromCheckpoint: true,
    },
    attempts: [],
    error: "",
    logs: ["Restored a hash-verified producer artifact; no provider write was repeated."],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  data.toolRuns.unshift(run);
  return run;
}

function createMission(data, packId, scenarioId, ownerRequest, sourceRefs, writeSkillId, options = {}) {
  const plan = buildIndustryProductionLoopMissionPlan({
    pack: getIndustryPack(packId),
    scenarioId,
    ownerRequest,
    sourceRefs,
    writeSkillId,
  });
  const mission = createMissionShellFromPlan(ownerRequest, plan);
  if (options.missionId) mission.id = String(options.missionId);
  mission.status = "running";
  mission.syntheticTest = true;
  mission.accountId = currentPluginTenantContext(data).accountId;
  mission.workspaceId = currentPluginTenantContext(data).workspaceId;
  mission.organizationId = currentPluginTenantContext(data).organizationId;
  data.missions.unshift(mission);
  return { mission, plan };
}

function taskBySpecialization(plan, specialization) {
  const task = (plan.tasks || []).find((item) => item.specialization === specialization);
  if (!task) throw new Error(`Mission Plan is missing ${specialization}.`);
  return task;
}

async function runIndustryAnalysis(data, mission, plan, scenarioInput, sourceRefs) {
  const producerTask = taskBySpecialization(plan, "industry_operations");
  return execute(data, "industry_scenario_delivery", {
    missionId: mission.id,
    workPackageId: producerTask.id,
    missionPlan: plan,
    industryPackId: plan.industryContext.packId,
    scenarioId: plan.industryContext.scenarioId,
    scenarioInput,
    sourceRefs,
    acceptanceCriteria: producerTask.acceptanceCriteria,
  }, `${plan.industryContext.packId} analysis`);
}

async function runQa(data, mission, plan) {
  const producerTask = taskBySpecialization(plan, "industry_operations");
  const writeTask = taskBySpecialization(plan, "provider_write_delivery");
  const qaTask = taskBySpecialization(plan, "industry_acceptance");
  return execute(data, "artifact_verification", {
    missionId: mission.id,
    workPackageId: qaTask.id,
    missionPlan: plan,
    inputRefs: [producerTask.id, writeTask.id],
    acceptanceCriteria: qaTask.acceptanceCriteria,
  }, `${plan.industryContext.packId} independent QA`);
}

function acceptLoop(data, mission, plan, qaRun, writeRun) {
  const missionRuns = (data.toolRuns || []).filter((run) => run.missionId === mission.id);
  const receipts = [receiptFromRun(writeRun)];
  const tenant = currentPluginTenantContext(data);
  const receiptAudit = auditExternalOperationReceipts({ toolRuns: missionRuns, receipts });
  const tenantAudit = auditTenantIsolation({ tenant, missions: [mission], toolRuns: missionRuns, receipts });
  const acceptance = evaluateIndustryProductionLoop({ plan, toolRuns: missionRuns, receiptAudit, tenantAudit });
  if (qaRun.status !== "completed" || acceptance.status !== "completed" || acceptance.completionClaimAllowed !== true) {
    const error = new Error(`${plan.industryContext.packId} production loop did not pass acceptance.`);
    error.code = "INDUSTRY_LIVE_ACCEPTANCE_FAILED";
    error.acceptance = {
      ...acceptance,
      missionId: mission.id,
      tenantAudit,
      receiptAudit,
      toolRunTenantEvidence: missionRuns.map((run) => ({
        id: run.id,
        tool: run.tool,
        status: run.status,
        tenant: run.invocation?.tenant || null,
        accountId: run.accountId || "",
        workspaceId: run.workspaceId || "",
        organizationId: run.organizationId || "",
      })),
    };
    throw error;
  }
  mission.status = "completed";
  return {
    status: "passed",
    missionId: mission.id,
    sourceToolRunId: acceptance.sourceToolRunId,
    producerToolRunId: acceptance.producerToolRunId,
    writeToolRunId: acceptance.writeToolRunId,
    qaToolRunId: acceptance.qaToolRunId,
    providerReceiptId: acceptance.providerReceiptId,
    receiptAudit: receiptAudit.status,
    tenantAudit: tenantAudit.status,
    checks: acceptance.checks,
  };
}

function writeFactoryFixture() {
  fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
  const rows = [
    ["订单号", "产品", "数量", "交付日期", "生产负责人"],
    ["PO-LIVE-1001", "精密零件 A", 1200, "2026-08-30", ""],
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "订单");
  XLSX.writeFile(workbook, factoryFixtureFile, { compression: true });
  fs.chmodSync(factoryFixtureFile, 0o600);
  return {
    orderNo: "PO-LIVE-1001",
    product: "精密零件 A",
    quantity: 1200,
    dueAt: "2026-08-30",
    missingFields: ["生产负责人"],
  };
}

async function sendSelfEmail(data, connectedAccount, subject, body, idempotencyKey, scope = {}) {
  if (!allowExternalWrites) {
    const error = new Error("Live industry smoke requires --execute-writes because it sends only to the connected account itself.");
    error.code = "INDUSTRY_LIVE_WRITE_APPROVAL_REQUIRED";
    throw error;
  }
  return execute(data, "google_workspace", {
    ...scope,
    action: "send_email",
    to: connectedAccount,
    subject,
    body,
    approved: true,
    idempotent: true,
    idempotencyKey,
    syntheticTest: true,
  }, subject);
}

async function runCommerce(baseData, connectedAccount, runId, options = {}) {
  const data = isolatedWorkspaceData(baseData, "commerce");
  let seedMessageId = String(options.existingProviderReceiptId || "");
  if (!seedMessageId) {
    const seedRun = await sendSelfEmail(
      data,
      connectedAccount,
      `[Lamboo 行业验收] 高风险投诉 ${runId}`,
      "合成验收数据：订单 TEST-1001 延迟，客户要求人工处理。该邮件仅用于验证 Commerce 真实闭环。",
      `industry-live-commerce-source-${runId}`,
    );
    seedMessageId = requireProviderReceipt(seedRun, "Commerce source fixture");
  }
  const sourceRef = `gmail://message/${seedMessageId}`;
  const ownerRequest = "读取客服邮箱里的高风险投诉，整理后把需要人工处理的事项发给当前测试账号本人。";
  const { mission, plan } = createMission(
    data,
    "commerce",
    "multi_channel_customer_service",
    ownerRequest,
    [sourceRef],
    "google_workspace",
    { missionId: options.existingMissionId },
  );
  const sourceTask = taskBySpecialization(plan, "authorized_source_retrieval");
  const sourceRun = await execute(data, "google_workspace", {
    missionId: mission.id,
    workPackageId: sourceTask.id,
    missionPlan: plan,
    action: "get_gmail_message_metadata",
    messageId: seedMessageId,
  }, "Commerce Gmail source read");
  if (String(sourceRun.output?.message?.id || "") !== seedMessageId) throw new Error("Commerce Gmail source receipt mismatch.");
  const producerRun = options.reuseProducerCheckpoint
    ? restoreProducerCheckpoint(data, mission, plan)
    : await runIndustryAnalysis(data, mission, plan, {
      conversationRows: [{
        customerName: "验收测试客户",
        riskLevel: "high",
        sentiment: "negative",
        requiresHuman: true,
        sourceRef,
        syntheticTest: true,
      }],
    }, [sourceRef]);
  const writeTask = taskBySpecialization(plan, "provider_write_delivery");
  const writeRun = await sendSelfEmail(
    data,
    connectedAccount,
    `[Lamboo Commerce 验收] 人工接手清单 ${runId}`,
    `已识别 1 条合成高风险客服会话。来源：${sourceRef}。请人工复核，不执行赔付或退款。`,
    `industry-live-commerce-write-${runId}`,
    { missionId: mission.id, workPackageId: writeTask.id, missionPlan: plan },
  );
  const providerReceiptId = requireProviderReceipt(writeRun, "Commerce delivery");
  const readBack = await execute(data, "google_workspace", { action: "get_gmail_message", messageId: providerReceiptId }, "Commerce delivery readback");
  if (String(readBack.output?.message?.id || "") !== providerReceiptId) throw new Error("Commerce delivery readback mismatch.");
  const qaRun = await runQa(data, mission, plan);
  return { ...acceptLoop(data, mission, plan, qaRun, writeRun), artifact: producerRun.output?.files?.[0]?.path || "", selfDelivered: true };
}

async function runFactory(baseData, connectedAccount, runId) {
  const data = isolatedWorkspaceData(baseData, "manufacturing");
  const fixture = writeFactoryFixture();
  const ownerRequest = "读取真实订单表，找出缺失字段和交付风险，并把异常通知发给当前测试账号本人。";
  const initialRef = `file://${factoryFixtureFile}`;
  const { mission, plan } = createMission(data, "manufacturing", "document_order_extraction", ownerRequest, [initialRef], "google_workspace");
  const sourceTask = taskBySpecialization(plan, "authorized_source_retrieval");
  const sourceRun = await execute(data, "document_office", {
    missionId: mission.id,
    workPackageId: sourceTask.id,
    missionPlan: plan,
    action: "parse_document",
    filePath: factoryFixtureFile,
    name: path.basename(factoryFixtureFile),
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }, "Factory document source read");
  const citations = Array.isArray(sourceRun.output?.citations) ? sourceRun.output.citations : [];
  if (!citations.length) throw new Error("Factory document parse returned no source citation.");
  const sourceRef = citations[0];
  const producerRun = await runIndustryAnalysis(data, mission, plan, {
    documentRows: [{ ...fixture, sourceRef }],
  }, [sourceRef]);
  const writeTask = taskBySpecialization(plan, "provider_write_delivery");
  const writeRun = await sendSelfEmail(
    data,
    connectedAccount,
    `[Lamboo Factory 验收] 订单异常 ${runId}`,
    `订单 ${fixture.orderNo} 缺少生产负责人字段。来源：${sourceRef}。请人工补齐后再承诺交付。`,
    `industry-live-factory-write-${runId}`,
    { missionId: mission.id, workPackageId: writeTask.id, missionPlan: plan },
  );
  const providerReceiptId = requireProviderReceipt(writeRun, "Factory delivery");
  const readBack = await execute(data, "google_workspace", { action: "get_gmail_message", messageId: providerReceiptId }, "Factory delivery readback");
  if (String(readBack.output?.message?.id || "") !== providerReceiptId) throw new Error("Factory delivery readback mismatch.");
  const qaRun = await runQa(data, mission, plan);
  return { ...acceptLoop(data, mission, plan, qaRun, writeRun), artifact: producerRun.output?.files?.[0]?.path || "", fixture: factoryFixtureFile, selfDelivered: true };
}

async function deleteCalendarEvent(data, eventId, runId, label) {
  if (!eventId) return { deleted: true, skipped: true };
  const run = await execute(data, "google_workspace", {
    action: "delete_calendar_event",
    calendarId: "primary",
    eventId,
    approved: true,
    idempotent: true,
    idempotencyKey: `industry-live-service-cleanup-${label}-${runId}`,
    syntheticTest: true,
  }, `Service ${label} cleanup`);
  return {
    deleted: run.output?.event?.deleted === true,
    providerReceiptId: requireProviderReceipt(run, `Service ${label} cleanup`),
  };
}

async function runService(baseData, runId) {
  const data = isolatedWorkspaceData(baseData, "local_service");
  let seedEventId = "";
  let followupEventId = "";
  const cleanup = { seed: { deleted: false }, followup: { deleted: false } };
  try {
    const nowMs = Date.now();
    const seedStart = new Date(nowMs + 20 * 60 * 1000).toISOString();
    const seedEnd = new Date(nowMs + 35 * 60 * 1000).toISOString();
    const seedRun = await execute(data, "google_workspace", {
      action: "create_calendar_event",
      calendarId: "primary",
      summary: `[Lamboo 行业验收] 未确认预约 ${runId}`,
      description: "合成验收预约：状态为未确认；闭环完成后自动删除。",
      start: seedStart,
      end: seedEnd,
      approved: true,
      idempotent: true,
      idempotencyKey: `industry-live-service-source-${runId}`,
      syntheticTest: true,
    }, "Service source fixture");
    seedEventId = requireProviderReceipt(seedRun, "Service source fixture");
    const sourceRef = `calendar://primary/${seedEventId}`;
    const ownerRequest = "检查未确认预约，并在日历里建立一个已批准的跟进安排。";
    const { mission, plan } = createMission(data, "local_service", "appointment_followup", ownerRequest, [sourceRef], "google_workspace");
    const sourceTask = taskBySpecialization(plan, "authorized_source_retrieval");
    const sourceRun = await execute(data, "google_workspace", {
      missionId: mission.id,
      workPackageId: sourceTask.id,
      missionPlan: plan,
      action: "list_calendar_events",
      calendarId: "primary",
      query: runId,
      timeMin: new Date(nowMs - 5 * 60 * 1000).toISOString(),
      timeMax: new Date(nowMs + 60 * 60 * 1000).toISOString(),
      limit: 10,
    }, "Service calendar source read");
    const events = Array.isArray(sourceRun.output?.events?.items) ? sourceRun.output.events.items : [];
    if (!events.some((event) => String(event.id || "") === seedEventId)) throw new Error("Service source event was not returned by the connected calendar.");
    const producerRun = await runIndustryAnalysis(data, mission, plan, {
      appointments: [{
        id: seedEventId,
        customerName: "验收测试客户",
        status: "unconfirmed",
        date: seedStart,
        sourceRef,
        syntheticTest: true,
      }],
    }, [sourceRef]);
    const writeTask = taskBySpecialization(plan, "provider_write_delivery");
    const followupStart = new Date(nowMs + 40 * 60 * 1000).toISOString();
    const followupEnd = new Date(nowMs + 55 * 60 * 1000).toISOString();
    const writeRun = await execute(data, "google_workspace", {
      missionId: mission.id,
      workPackageId: writeTask.id,
      missionPlan: plan,
      action: "create_calendar_event",
      calendarId: "primary",
      summary: `[Lamboo Service 验收] 预约跟进 ${runId}`,
      description: `针对合成预约 ${sourceRef} 的已批准跟进；读取验收后自动删除。`,
      start: followupStart,
      end: followupEnd,
      approved: true,
      idempotent: true,
      idempotencyKey: `industry-live-service-write-${runId}`,
      syntheticTest: true,
    }, "Service follow-up delivery");
    followupEventId = requireProviderReceipt(writeRun, "Service follow-up delivery");
    const readBack = await execute(data, "google_workspace", { action: "get_calendar_event", calendarId: "primary", eventId: followupEventId }, "Service delivery readback");
    if (String(readBack.output?.event?.id || "") !== followupEventId) throw new Error("Service delivery readback mismatch.");
    const qaRun = await runQa(data, mission, plan);
    const acceptance = acceptLoop(data, mission, plan, qaRun, writeRun);
    cleanup.followup = await deleteCalendarEvent(data, followupEventId, runId, "followup");
    followupEventId = cleanup.followup.deleted ? "" : followupEventId;
    cleanup.seed = await deleteCalendarEvent(data, seedEventId, runId, "seed");
    seedEventId = cleanup.seed.deleted ? "" : seedEventId;
    if (!cleanup.followup.deleted || !cleanup.seed.deleted) throw new Error("Service temporary calendar events were not fully cleaned up.");
    return { ...acceptance, artifact: producerRun.output?.files?.[0]?.path || "", cleanup };
  } finally {
    if (followupEventId) {
      try { cleanup.followup = await deleteCalendarEvent(data, followupEventId, runId, "emergency-followup"); } catch (error) { cleanup.followup = { deleted: false, code: error.code || "CLEANUP_FAILED" }; }
    }
    if (seedEventId) {
      try { cleanup.seed = await deleteCalendarEvent(data, seedEventId, runId, "emergency-seed"); } catch (error) { cleanup.seed = { deleted: false, code: error.code || "CLEANUP_FAILED" }; }
    }
  }
}

async function main() {
  const startedAt = new Date().toISOString();
  const previousReport = resumeFailedRun && fs.existsSync(reportFile)
    ? JSON.parse(fs.readFileSync(reportFile, "utf8").replace(/^\uFEFF/, ""))
    : null;
  const previousProviderReceiptId = String(previousReport?.error?.acceptance?.providerReceiptId || "");
  const expectedPreviousIdempotencyKey = previousReport?.runId
    ? `industry-live-commerce-write-${previousReport.runId}`
    : "";
  const previousReceipt = resumeFailedRun
    ? findDurableReceiptEvidence(previousProviderReceiptId, expectedPreviousIdempotencyKey)
    : null;
  if (resumeFailedRun && (
    !previousReport?.runId
    || previousReport?.status !== "failed"
    || !previousReceipt?.missionId
    || previousReceipt.status !== "completed"
    || previousReceipt.idempotencyKey !== expectedPreviousIdempotencyKey
  )) {
    const error = new Error("The failed Commerce run does not have a complete reusable durable receipt.");
    error.code = "INDUSTRY_LIVE_RESUME_RECEIPT_NOT_READY";
    throw error;
  }
  const runId = resumeFailedRun ? previousReport.runId : uniqueId("pilot");
  const report = {
    protocol: "lamboo.industry-production-loop-live-smoke.v1",
    status: "running",
    runId,
    startedAt,
    completedAt: "",
    connectedAccount: "",
    scope: "internal-controlled-pilot",
    externalWritePolicy: "Google writes are limited to the connected account itself; calendar fixtures are deleted after verification.",
    resumedFromFailedRun: resumeFailedRun,
    reusedCommerceProviderReceipt: resumeFailedRun,
    commerce: { status: "pending" },
    manufacturing: { status: "pending" },
    localService: { status: "pending" },
    secretsIncluded: false,
  };
  try {
    const baseData = selectConnectedWorkspaceData(loadData());
    report.connectedAccount = connectedGoogleAccount(baseData);
    if (!report.connectedAccount) {
      const error = new Error("No verified Google Workspace account is connected.");
      error.code = "GOOGLE_WORKSPACE_CONNECTION_NOT_READY";
      throw error;
    }
    const profileData = isolatedWorkspaceData(baseData, "commerce");
    const profileRun = await execute(profileData, "google_workspace", { action: "get_profile", timeoutMs: 15000 }, "Google Workspace profile verification");
    if (String(profileRun.output?.profile?.emailAddress || "").toLowerCase() !== report.connectedAccount.toLowerCase()) {
      const error = new Error("Connected Google profile does not match the workspace-bound account.");
      error.code = "GOOGLE_WORKSPACE_ACCOUNT_MISMATCH";
      throw error;
    }
    if (preflightOnly) {
      report.status = "ready";
      report.preflight = {
        status: "passed",
        provider: "google_workspace",
        connectedAccountVerified: true,
        externalWritesExecuted: false,
      };
      report.commerce = { status: "not_run" };
      report.manufacturing = { status: "not_run" };
      report.localService = { status: "not_run" };
    } else {
      report.commerce = await runCommerce(baseData, report.connectedAccount, runId, resumeFailedRun ? {
        existingMissionId: previousReceipt.missionId,
        existingProviderReceiptId: previousReceipt.providerReceiptId,
        reuseProducerCheckpoint: true,
      } : {});
      report.manufacturing = await runFactory(baseData, report.connectedAccount, runId);
      report.localService = await runService(baseData, runId);
      report.status = [report.commerce, report.manufacturing, report.localService].every((item) => item.status === "passed")
        ? "passed"
        : "failed";
    }
  } catch (error) {
    report.status = "failed";
    report.error = {
      code: error.code || "INDUSTRY_PRODUCTION_LOOP_LIVE_SMOKE_FAILED",
      message: error.message,
      acceptance: error.acceptance || null,
    };
    throw error;
  } finally {
    report.completedAt = new Date().toISOString();
    writePrivateJson(reportFile, report);
  }

  console.log(JSON.stringify({
    status: report.status,
    runId: report.runId,
    preflight: report.preflight || null,
    commerce: report.commerce,
    manufacturing: report.manufacturing,
    localService: report.localService,
    reportFile: path.relative(projectRoot, reportFile),
    secretsIncluded: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(`${error.code || "INDUSTRY_PRODUCTION_LOOP_LIVE_SMOKE_FAILED"}: ${error.message}`);
  process.exitCode = 1;
});
