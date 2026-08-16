#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const baseUrl = String(process.env.LAMBOO_LIVE_SMOKE_BASE_URL || "http://127.0.0.1:4179").replace(/\/+$/, "");
const tokenFile = path.join(projectRoot, "data", "runtime", "local-presentation.token");
const reportFile = path.join(projectRoot, "data", "runtime", "calendar-permission-resume-live-report.json");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function assert(condition, message, code = "CALENDAR_RESUME_ASSERTION_FAILED") {
  if (condition) return;
  const error = new Error(message);
  error.code = code;
  throw error;
}

async function readJson(response, label) {
  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { error: text.slice(0, 500) };
  }
  if (!response.ok) {
    const error = new Error(`${label} failed with HTTP ${response.status}: ${payload.error || payload.message || "unknown error"}`);
    error.code = payload.code || "CALENDAR_RESUME_HTTP_FAILED";
    error.details = payload.details || [];
    throw error;
  }
  return payload;
}

async function authenticate() {
  const token = fs.readFileSync(tokenFile, "utf8").trim();
  assert(token, "Local presentation token is unavailable.", "LOCAL_PRESENTATION_TOKEN_MISSING");
  const response = await fetch(`${baseUrl}/api/auth/local-presentation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const payload = await readJson(response, "Local presentation login");
  const cookie = String(response.headers.get("set-cookie") || "").split(";")[0];
  assert(cookie.startsWith("lamboo_session="), "Local presentation session cookie is missing.", "LOCAL_PRESENTATION_SESSION_MISSING");
  return { cookie, state: payload.state || {} };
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

function missionPermissionApproved(mission = {}) {
  return (mission.missionPlan?.requiredPermissions || []).some((item) => (
    item.approvalStatus === "approved"
      && Boolean(item.approvalRecordRef)
      && /calendar/i.test(`${item.id || item.permissionId || ""} ${item.permission || ""}`)
  ));
}

function calendarPermissionRequest(mission = {}) {
  return (mission.missionPlan?.requiredPermissions || []).find((item) => (
    /calendar/i.test(`${item.id || item.permissionId || ""} ${item.permission || ""}`)
  )) || null;
}

function providerArtifacts(mission = {}) {
  return (mission.workPackageArtifacts || [])
    .map((entry) => ({ entry, artifact: entry.artifact || entry }))
    .filter(({ artifact }) => artifact?.result?.event_id || artifact?.result?.provider_receipt_id);
}

function missionDiagnostic(mission = {}) {
  const plan = mission.missionPlan || {};
  return {
    missionId: mission.id || "",
    missionStatus: mission.status || "",
    missionType: plan.missionType || "",
    relationToPrevious: plan.relationToPrevious || "",
    requiredPermissions: (plan.requiredPermissions || []).map((item) => ({
      id: item.id || "",
      capabilityId: item.capabilityId || "",
      permission: item.permission || "",
      role: item.role || "",
      requiresTwoFactor: item.requiresTwoFactor === true,
      twoFactorEnabled: item.twoFactorEnabled === true,
      approvalStatus: item.approvalStatus || "",
      approvalRecordAvailable: Boolean(item.approvalRecordRef),
    })),
    verification: {
      status: plan.verification?.status || "",
      issues: (plan.verification?.issues || []).map((item) => ({
        code: item.code || "",
        severity: item.severity || "",
        target: item.target || "",
        message: String(item.message || "").slice(0, 400),
      })),
    },
    tasks: (plan.tasks || []).map((task) => ({
      id: task.id || "",
      worker: task.worker || "",
      goal: task.goal || "",
      dependsOn: task.dependsOn || [],
      allowedToolIds: task.accessPolicy?.allowedToolIds || [],
      toolCall: task.toolCall || null,
    })),
    deliverables: (plan.deliverables || []).map((item) => ({
      id: item.id || "",
      type: item.type || "",
      title: item.title || "",
      producerWorkPackageId: item.producerWorkPackageId || "",
      outputFormat: item.outputFormat || "",
      status: item.status || "",
    })),
    workPackageExecution: {
      status: mission.workPackageExecution?.status || "",
      engine: mission.workPackageExecution?.engine || "",
      strategy: mission.workPackageExecution?.routing?.strategy || "",
      passed: mission.workPackageExecution?.passed === true,
      completionEvidenceVerified: mission.workPackageExecution?.completionEvidenceVerified === true,
    },
    workPackageArtifacts: (mission.workPackageArtifacts || []).map((entry) => {
      const artifact = entry.artifact || entry;
      return {
        workPackageId: entry.workPackageId || artifact.workPackageId || "",
        status: entry.status || "",
        title: artifact.title || "",
        eventIdAvailable: Boolean(artifact.result?.event_id),
        providerReceiptVerified: artifact.result?.provider_receipt_verified === true,
        qaVerified: artifact.result?.verified === true,
        acceptancePassed: entry.acceptanceReport?.passed === true,
        acceptanceFailed: (entry.acceptanceReport?.failed || []).map((item) => item.code || item.id || item.message || "failed"),
      };
    }),
    acceptanceReport: mission.acceptanceReport ? {
      status: mission.acceptanceReport.status || "",
      passed: mission.acceptanceReport.passed === true,
      failed: (mission.acceptanceReport.failed || mission.acceptanceReport.blocking || []).map((item) => item.code || item.id || item.message || "failed"),
    } : null,
    deliverableManifest: mission.deliverableManifest ? {
      verification: mission.deliverableManifest.verification || null,
      capabilityEvidence: (mission.deliverableManifest.capabilityEvidence || []).map((item) => ({
        id: item.id || "",
        status: item.status || "",
        validated: item.validated === true,
        runIdAvailable: Boolean(item.runId),
      })),
      items: (mission.deliverableManifest.items || []).map((item) => ({
        id: item.id || "",
        status: item.status || "",
        exists: item.verification?.exists === true,
        contentValid: item.verification?.contentValid !== false,
      })),
    } : null,
    trustAssessment: mission.trustAssessment ? {
      status: mission.trustAssessment.status || "",
      passed: mission.trustAssessment.passed === true,
      score: mission.trustAssessment.grader?.score || 0,
      evidenceFailed: (mission.trustAssessment.evidenceVerification?.failed || []).map((item) => ({
        code: item.code || "",
        target: item.target || "",
        evidence: String(item.evidence || "").slice(0, 400),
      })),
      releaseGateFailed: (mission.trustAssessment.releaseGate?.failed || []).map((item) => ({
        code: item.code || "",
        detail: String(item.detail || item.status || item.evidence || "").slice(0, 400),
      })),
    } : null,
    lifecycleTail: (mission.lifecycleEvents || []).slice(-4).map((item) => ({
      type: item.type || "",
      code: item.code || "",
      message: item.message || "",
    })),
    executionError: mission.executionError ? {
      code: mission.executionError.code || "",
      category: mission.executionError.category || "",
      message: mission.executionError.message || "",
    } : null,
    secretsIncluded: false,
  };
}

async function main() {
  const missionIdArg = argumentValue("--mission-id", "mission_7ef0a85c").trim();
  const auth = await authenticate();
  const missionBefore = (auth.state.missions || []).find((item) => item.id === missionIdArg)
    || (auth.state.missions || []).find((item) => /Google\s*日历|运营例会|calendar/i.test(`${item.title || ""} ${item.ownerInput || ""}`));
  assert(missionBefore?.id, "The approved calendar Mission was not found.", "CALENDAR_MISSION_NOT_FOUND");
  if (process.argv.includes("--inspect-only")) {
    process.stdout.write(`${JSON.stringify(missionDiagnostic(missionBefore), null, 2)}\n`);
    return;
  }
  assert(missionPermissionApproved(missionBefore), "The calendar permission decision was not preserved on the Mission.", "CALENDAR_PERMISSION_NOT_APPROVED");

  // Exercise the exact endpoint used by the CEO card's “是，继续任务” button.
  // Re-approving is intentionally safe and mission-scoped; the provider write
  // remains idempotent, so this cannot create a duplicate calendar event.
  const permissionBefore = calendarPermissionRequest(missionBefore);
  assert(permissionBefore?.id, "The calendar permission request id is missing.", "CALENDAR_PERMISSION_REQUEST_MISSING");
  const decision = await api(
    auth.cookie,
    `/api/missions/${encodeURIComponent(missionBefore.id)}/permissions/${encodeURIComponent(permissionBefore.id)}/decision`,
    {
      method: "POST",
      body: {
        action: "approved",
        decidedBy: "calendar_permission_resume_live_check",
      },
    },
  );
  assert(decision.mission?.id === missionBefore.id, "Permission decision created or selected a different Mission.", "CALENDAR_PERMISSION_DECISION_MISSION_CHANGED");
  assert(decision.resumeReady === true, "The permission decision did not make the original Mission ready to resume.", "CALENDAR_PERMISSION_DECISION_NOT_RESUMABLE");

  const response = await api(auth.cookie, `/api/missions/${encodeURIComponent(missionBefore.id)}/work-packages/run`, {
    method: "POST",
    body: { background: false },
  });
  const mission = response.mission || {};
  const artifacts = providerArtifacts(mission);
  const create = artifacts.find(({ artifact }) => artifact.result?.provider_receipt_verified === true);
  const readback = artifacts.find(({ artifact }) => artifact.result?.verified === true);
  const createResult = create?.artifact?.result || {};
  const readbackResult = readback?.artifact?.result || {};
  const eventId = String(createResult.event_id || "");
  const finalIntegrityFailures = (response.workPackageExecution?.finalIntegrityReport?.failed || [])
    .map((item) => item.code || item.id || item.message || "failed");
  const deliverableFailureCodes = response.workPackageExecution?.deliverableManifest?.verification?.failureCodes || [];
  const deliverableFailedChecks = (response.workPackageExecution?.deliverableManifest?.verification?.checks || [])
    .filter((item) => item.passed !== true)
    .map((item) => ({ code: item.code || item.id || "failed", evidence: String(item.evidence || item.message || "").slice(0, 400) }));

  const runtimeExecution = mission.workPackageExecution || {};
  assert(
    runtimeExecution.engine === "local",
    `Calendar Mission runtime was ${runtimeExecution.engine || "missing"}/${runtimeExecution.routing?.strategy || "missing"} with status ${mission.status || "missing"}.`,
    "CALENDAR_PROVIDER_RUNTIME_NOT_SELECTED",
  );
  assert(
    runtimeExecution.routing?.strategy === "direct_provider_execution",
    `Calendar Mission routing was ${runtimeExecution.routing?.strategy || "missing"}.`,
    "CALENDAR_PROVIDER_ROUTING_MISSING",
  );
  assert(
    ["auto_completed", "completed"].includes(mission.status),
    `Calendar Mission ended in ${mission.status || "unknown"}; integrity=${finalIntegrityFailures.join(",") || "none"}; deliverables=${deliverableFailureCodes.join(",") || "none"}; checks=${JSON.stringify(deliverableFailedChecks)}.`,
    "CALENDAR_MISSION_NOT_COMPLETED",
  );
  assert(mission.workPackageExecution?.completionEvidenceVerified === true, "Mission completion evidence was not verified.", "CALENDAR_COMPLETION_EVIDENCE_MISSING");
  assert(eventId, "Google Calendar did not return an event id.", "CALENDAR_PROVIDER_EVENT_ID_MISSING");
  assert(createResult.provider_receipt_verified === true, "Google Calendar provider receipt was not verified.", "CALENDAR_PROVIDER_RECEIPT_UNVERIFIED");
  assert(readbackResult.verified === true, "QA did not independently read the event back from Google Calendar.", "CALENDAR_QA_READBACK_FAILED");
  assert(String(readbackResult.event_id || "") === eventId, "QA readback event id does not match the created event.", "CALENDAR_QA_EVENT_MISMATCH");

  const report = {
    protocol: "lamboo.calendar-permission-resume-live.v1",
    status: "passed",
    missionId: mission.id,
    sameMissionResumed: mission.id === missionBefore.id,
    permissionDecisionEndpointPassed: true,
    permissionDecisionResumeReady: decision.resumeReady === true,
    permissionDecisionPreserved: missionPermissionApproved(mission),
    routingStrategy: runtimeExecution.routing.strategy,
    missionStatus: mission.status,
    provider: "google_workspace",
    providerAction: "create_calendar_event",
    providerReceiptVerified: true,
    eventId,
    eventTitle: String(createResult.title || ""),
    eventStart: String(createResult.start || ""),
    eventEnd: String(createResult.end || ""),
    eventLinkAvailable: Boolean(createResult.event_link),
    qaReadbackVerified: true,
    qaEventIdMatches: true,
    completionEvidenceVerified: true,
    checkedAt: new Date().toISOString(),
    secretsIncluded: false,
  };
  fs.mkdirSync(path.dirname(reportFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(reportFile, 0o600);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({
    status: "failed",
    code: error.code || "CALENDAR_PERMISSION_RESUME_LIVE_FAILED",
    message: error.message,
    details: error.details || [],
    secretsIncluded: false,
  }, null, 2)}\n`);
  process.exitCode = 1;
});
