const crypto = require("crypto");

const MISSION_LIFECYCLE_VERSION = "mission-lifecycle.v1";
const DELIVERABLE_MANIFEST_VERSION = "mission-deliverable-manifest.v1";

const CANONICAL_MISSION_STATUSES = Object.freeze([
  "new",
  "planning",
  "ready",
  "executing",
  "waiting_input",
  "waiting_config",
  "waiting_capability",
  "waiting_approval",
  "verifying",
  "delivering",
  "completed",
  "blocked",
  "failed",
  "paused",
  "cancelled",
]);

const canonicalStatusSet = new Set(CANONICAL_MISSION_STATUSES);

function cleanStatus(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function isDirectOwnerReplyMission(mission = {}) {
  const plan = mission.missionPlan || mission.ceoDispatch?.missionPlan || {};
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  const deliverables = Array.isArray(plan.deliverables) ? plan.deliverables : [];
  const reply = String(mission.ceoReply || plan.ceoReply || "").trim();
  return Boolean(reply)
    && tasks.length === 0
    && (
      deliverables.length === 0
      || deliverables.every((item) => /owner_reply|reply|answer|message/i.test(String(item?.type || "")))
    );
}

function hasVerifiedCompletionEvidence(mission = {}) {
  if (isDirectOwnerReplyMission(mission)) return true;
  if (cleanStatus(mission.status) === "watch_configured" && (mission.watchMissionId || mission.watchMission?.id)) return true;
  if (mission.deliverableManifest?.verification?.passed === true) return true;
  // Existing completed work predates the v1 mission-level manifest. Preserve it
  // only when both the executor and completion summary already prove acceptance.
  return mission.workPackageExecution?.passed === true
    && mission.completionSummary?.status === "completed"
    && mission.acceptanceReport?.passed === true;
}

function canonicalMissionStatus(value = "", mission = {}) {
  const status = cleanStatus(value || mission.status || "new");
  if (canonicalStatusSet.has(status)) {
    if (status === "completed" && !hasVerifiedCompletionEvidence(mission)) return "verifying";
    return status;
  }
  if (["draft", "created"].includes(status)) return "new";
  if (["planning", "generating", "materializing"].includes(status)) return "planning";
  if (["dispatched", "queued", "ready", "planned"].includes(status)) return "ready";
  if (["running", "executing", "working", "reworking", "deploying", "configuring", "connecting"].includes(status)) return "executing";
  if (["waiting_input", "needs_input"].includes(status)) return "waiting_input";
  if (["waiting_config", "needs_config"].includes(status)) return "waiting_config";
  if (["waiting_capability", "needs_install"].includes(status)) return "waiting_capability";
  if (["approval_required", "waiting_approval"].includes(status)) return "waiting_approval";
  if (["qa_pending", "reviewing", "review_pending", "verifying", "evidence_ready"].includes(status)) return "verifying";
  if (["delivery_pending", "delivering"].includes(status)) return "delivering";
  if (["completed", "auto_completed", "answered", "watch_configured", "accepted", "done", "success"].includes(status)) {
    return hasVerifiedCompletionEvidence(mission) ? "completed" : "verifying";
  }
  if (["rework_required", "blocked", "blocked_by_policy"].includes(status)) return "blocked";
  if (["failed", "error"].includes(status)) return "failed";
  if (status === "paused") return "paused";
  if (["cancelled", "canceled"].includes(status)) return "cancelled";
  return "ready";
}

function eventId(missionId = "mission") {
  return `mission_event_${crypto.createHash("sha256")
    .update(`${missionId}:${Date.now()}:${crypto.randomUUID()}`)
    .digest("hex")
    .slice(0, 24)}`;
}

function normalizeMissionEvent(event = {}, missionId = "") {
  const at = event.at || event.createdAt || new Date().toISOString();
  const eventStatus = cleanStatus(event.status || "ready");
  const previousEventStatus = cleanStatus(event.previousStatus || "");
  return {
    id: String(event.id || eventId(missionId)),
    missionId: String(event.missionId || missionId || ""),
    type: String(event.type || "mission.event"),
    status: canonicalStatusSet.has(eventStatus) ? eventStatus : canonicalMissionStatus(eventStatus),
    previousStatus: previousEventStatus
      ? canonicalStatusSet.has(previousEventStatus) ? previousEventStatus : canonicalMissionStatus(previousEventStatus)
      : "",
    source: String(event.source || "mission-kernel"),
    code: String(event.code || ""),
    message: String(event.message || ""),
    evidenceRefs: Array.isArray(event.evidenceRefs) ? event.evidenceRefs.map(String).filter(Boolean) : [],
    metadata: event.metadata && typeof event.metadata === "object" ? event.metadata : {},
    at,
  };
}

function ensureMissionLifecycle(mission = {}, options = {}) {
  if (!mission || typeof mission !== "object") return mission;
  const legacyStatus = cleanStatus(mission.status || "new") || "new";
  const existing = mission.lifecycle && typeof mission.lifecycle === "object" ? mission.lifecycle : {};
  const persistedLegacyStatus = cleanStatus(existing.legacyStatus || "");
  const lifecycleDrift = Boolean(existing.status && persistedLegacyStatus && persistedLegacyStatus !== legacyStatus);
  const projectedStatus = canonicalMissionStatus(lifecycleDrift ? legacyStatus : existing.status || legacyStatus, {
    ...mission,
    status: legacyStatus,
  });
  const events = Array.isArray(mission.events)
    ? mission.events.map((event) => normalizeMissionEvent(event, mission.id))
    : [];
  const at = options.at || mission.updatedAt || mission.createdAt || new Date().toISOString();
  if (!events.length && options.recordInitial !== false) {
    events.push(normalizeMissionEvent({
      type: "mission.lifecycle.initialized",
      status: projectedStatus,
      source: options.source || "runtime-normalization",
      message: "Mission lifecycle was projected from persisted runtime state.",
      metadata: { legacyStatus },
      at,
    }, mission.id));
  } else if (lifecycleDrift && options.recordDrift !== false) {
    events.push(normalizeMissionEvent({
      type: "mission.lifecycle.reconciled",
      status: projectedStatus,
      previousStatus: existing.status,
      source: options.source || "runtime-normalization",
      code: "MISSION_LEGACY_STATUS_RECONCILED",
      message: "A legacy Mission status write was reconciled into the unified lifecycle.",
      metadata: { previousLegacyStatus: persistedLegacyStatus, legacyStatus },
      at,
    }, mission.id));
  }
  const latest = events[events.length - 1] || null;
  mission.events = events;
  mission.lifecycle = {
    version: MISSION_LIFECYCLE_VERSION,
    status: projectedStatus,
    legacyStatus,
    previousStatus: lifecycleDrift ? canonicalMissionStatus(existing.status) : String(existing.previousStatus || ""),
    enteredAt: lifecycleDrift ? at : existing.enteredAt || latest?.at || at,
    updatedAt: latest?.at || existing.updatedAt || at,
    lastEventId: latest?.id || "",
  };
  return mission;
}

function recordMissionEvent(mission = {}, type = "mission.event", options = {}) {
  ensureMissionLifecycle(mission, { source: options.source });
  const event = normalizeMissionEvent({
    ...options,
    type,
    status: options.status || mission.lifecycle.status,
    previousStatus: options.previousStatus || mission.lifecycle.previousStatus,
    at: options.at || new Date().toISOString(),
  }, mission.id);
  mission.events.push(event);
  mission.lifecycle = {
    ...mission.lifecycle,
    updatedAt: event.at,
    lastEventId: event.id,
  };
  return event;
}

function transitionMissionLifecycle(mission = {}, nextLegacyStatus = "ready", options = {}) {
  ensureMissionLifecycle(mission, { source: options.source });
  const previousStatus = mission.lifecycle.status;
  const legacyStatus = cleanStatus(nextLegacyStatus) || "ready";
  mission.status = legacyStatus;
  const nextStatus = canonicalMissionStatus(legacyStatus, mission);
  const at = options.at || new Date().toISOString();
  mission.lifecycle = {
    ...mission.lifecycle,
    status: nextStatus,
    legacyStatus,
    previousStatus,
    enteredAt: previousStatus === nextStatus ? mission.lifecycle.enteredAt : at,
    updatedAt: at,
  };
  if (previousStatus !== nextStatus || options.recordUnchanged === true || options.type || options.code) {
    recordMissionEvent(mission, options.type || `mission.${nextStatus}`, {
      ...options,
      status: nextStatus,
      previousStatus,
      at,
      metadata: {
        legacyStatus,
        ...(options.metadata || {}),
      },
    });
  }
  mission.updatedAt = options.updatedAt || mission.updatedAt || at;
  return mission;
}

function workPackageEvidence(mission = {}, deliverable = {}) {
  const workPackageId = String(
    deliverable.producerWorkPackageId
      || deliverable.producer_work_package_id
      || deliverable.workPackageId
      || deliverable.work_package_id
      || "",
  );
  const artifacts = Array.isArray(mission.workPackageArtifacts) ? mission.workPackageArtifacts : [];
  const matches = workPackageId
    ? artifacts.filter((entry) => String(entry.workPackageId || "") === workPackageId)
    : artifacts;
  const accepted = matches.filter((entry) => ["accepted", "done", "completed"].includes(cleanStatus(entry.status)));
  const files = accepted.flatMap((entry) => {
    const artifact = entry.artifact || {};
    return Array.isArray(artifact.generatedFiles)
      ? artifact.generatedFiles
      : Array.isArray(artifact.files) ? artifact.files : [];
  });
  return {
    workPackageId,
    accepted: accepted.length > 0,
    files: files.map((file) => ({
      path: String(file.path || ""),
      relativePath: String(file.relativePath || ""),
      mediaType: String(file.mediaType || ""),
      bytes: Number(file.bytes || 0),
      sha256: String(file.sha256 || ""),
    })),
  };
}

function buildMissionDeliverableManifest({
  mission = {},
  deliverableEvidence = [],
  capabilityEvidence = [],
  finalIntegrityReport = null,
  generatedAt = new Date().toISOString(),
} = {}) {
  const plan = mission.missionPlan || mission.ceoDispatch?.missionPlan || {};
  const planned = Array.isArray(plan.deliverables) ? plan.deliverables : [];
  const evidenceById = new Map((deliverableEvidence || []).map((item) => [String(item.id || ""), item]));
  let items = planned.map((deliverable, index) => {
    const id = String(deliverable.id || `deliverable_${index + 1}`);
    const evidence = evidenceById.get(id) || {};
    const packageEvidence = workPackageEvidence(mission, deliverable);
    const contentReady = evidence.contentValid !== false;
    const traceReady = evidence.traceabilityRequired !== true || evidence.traceable === true;
    const manifestReady = evidence.manifestRequired !== true || evidence.manifestExists === true;
    const concreteReady = evidence.exists === true || packageEvidence.accepted;
    const verified = concreteReady && contentReady && traceReady && manifestReady;
    return {
      id,
      type: String(deliverable.type || "artifact"),
      title: String(deliverable.title || deliverable.ownerVisibleResult || deliverable.type || `交付物 ${index + 1}`),
      status: verified ? "verified" : "missing_evidence",
      producerWorkPackageId: packageEvidence.workPackageId,
      files: packageEvidence.files,
      artifactPath: String(evidence.path || ""),
      artifactBytes: Number(evidence.bytes || 0),
      manifestPath: String(evidence.manifestPath || ""),
      evidenceRefs: Array.isArray(deliverable.evidenceRefs) ? deliverable.evidenceRefs.map(String).filter(Boolean) : [],
      verification: {
        exists: concreteReady,
        contentValid: contentReady,
        traceable: traceReady,
        manifestPresent: manifestReady,
        summary: String(evidence.contentEvidence || evidence.traceabilityEvidence || evidence.summary || ""),
      },
    };
  });
  if (!items.length && isDirectOwnerReplyMission(mission)) {
    items = [{
      id: "owner_reply",
      type: "owner_reply",
      title: "CEO 回复",
      status: "verified",
      producerWorkPackageId: "",
      files: [],
      artifactPath: "",
      artifactBytes: 0,
      manifestPath: "",
      evidenceRefs: [],
      verification: { exists: true, contentValid: true, traceable: true, manifestPresent: true, summary: String(mission.ceoReply || "").slice(0, 240) },
    }];
  }
  if (!items.length && Array.isArray(mission.workPackageArtifacts)) {
    items = mission.workPackageArtifacts.map((entry, index) => {
      const evidence = workPackageEvidence(mission, { producerWorkPackageId: entry.workPackageId });
      return {
        id: `work_package_artifact_${index + 1}`,
        type: "work_package_artifact",
        title: String(entry.artifact?.title || entry.workPackageId || `工作包产物 ${index + 1}`),
        status: evidence.accepted ? "verified" : "missing_evidence",
        producerWorkPackageId: String(entry.workPackageId || ""),
        files: evidence.files,
        artifactPath: "",
        artifactBytes: 0,
        manifestPath: String(entry.artifact?.manifestPath || ""),
        evidenceRefs: [],
        verification: { exists: evidence.accepted, contentValid: true, traceable: true, manifestPresent: true, summary: String(entry.artifact?.summary || "") },
      };
    });
  }
  const acceptancePassed = mission.acceptanceReport?.passed === true;
  const integrityPassed = finalIntegrityReport ? finalIntegrityReport.passed === true : true;
  const capabilityPassed = (capabilityEvidence || []).every((item) => item.status === "completed" && item.validated !== false);
  const allDeliverablesVerified = items.length > 0 && items.every((item) => item.status === "verified");
  return {
    version: DELIVERABLE_MANIFEST_VERSION,
    missionId: String(mission.id || ""),
    missionTitle: String(plan.missionTitle || mission.title || ""),
    generatedAt,
    items,
    capabilityEvidence: Array.isArray(capabilityEvidence) ? capabilityEvidence : [],
    verification: {
      passed: acceptancePassed && integrityPassed && capabilityPassed && allDeliverablesVerified,
      acceptancePassed,
      integrityPassed,
      capabilityPassed,
      allDeliverablesVerified,
      failureCodes: [
        ...(!acceptancePassed ? ["MISSION_ACCEPTANCE_REQUIRED"] : []),
        ...(!integrityPassed ? ["FINAL_ARTIFACT_INTEGRITY_FAILED"] : []),
        ...(!capabilityPassed ? ["CAPABILITY_EVIDENCE_INCOMPLETE"] : []),
        ...(!allDeliverablesVerified ? ["DELIVERABLE_EVIDENCE_INCOMPLETE"] : []),
      ],
    },
  };
}

module.exports = {
  CANONICAL_MISSION_STATUSES,
  DELIVERABLE_MANIFEST_VERSION,
  MISSION_LIFECYCLE_VERSION,
  buildMissionDeliverableManifest,
  canonicalMissionStatus,
  ensureMissionLifecycle,
  hasVerifiedCompletionEvidence,
  recordMissionEvent,
  transitionMissionLifecycle,
};
