const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
  buildMissionDeliverableManifest,
  canonicalMissionStatus,
  ensureMissionLifecycle,
  transitionMissionLifecycle,
} = require("../packages/mission-kernel");

const root = path.resolve(__dirname, "..");
const serverSource = fs.readFileSync(path.join(root, "server.js"), "utf8");
const appSource = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");

function directReplyMission() {
  return {
    id: "mission_direct_reply",
    status: "answered",
    ceoReply: "这是一个直接回复。",
    missionPlan: { tasks: [], deliverables: [] },
  };
}

function executableMission() {
  return {
    id: "mission_delivery",
    status: "running",
    missionPlan: {
      missionTitle: "可靠性交付",
      tasks: [{ id: "task_code" }],
      deliverables: [{
        id: "deliverable_app",
        type: "app",
        title: "可验收应用",
        producerWorkPackageId: "task_code",
      }],
    },
    workPackageArtifacts: [{
      workPackageId: "task_code",
      status: "accepted",
      artifact: {
        generatedFiles: [{
          path: "/tmp/lamboo-reliability/index.html",
          relativePath: "index.html",
          mediaType: "text/html",
          bytes: 128,
          sha256: "a".repeat(64),
        }],
      },
    }],
    acceptanceReport: { passed: true },
  };
}

function run() {
  const incomplete = executableMission();
  assert.equal(
    canonicalMissionStatus("auto_completed", incomplete),
    "verifying",
    "legacy completed status must not bypass Mission-level completion evidence",
  );

  const direct = directReplyMission();
  ensureMissionLifecycle(direct, { source: "regression" });
  assert.equal(direct.lifecycle.status, "completed", "a direct CEO reply is valid terminal evidence");
  assert.equal(direct.events.length, 1, "lifecycle initialization must create an append-only event");

  const resumable = executableMission();
  ensureMissionLifecycle(resumable, { source: "regression" });
  transitionMissionLifecycle(resumable, "waiting_input", {
    source: "regression",
    type: "mission.waiting_input",
    code: "MISSION_OWNER_INPUT_REQUIRED",
  });
  transitionMissionLifecycle(resumable, "queued", {
    source: "regression",
    type: "mission.ready",
    code: "MISSION_ORIGINAL_EXECUTION_RESUMING",
  });
  assert.equal(resumable.lifecycle.status, "ready", "owner input must resume the same Mission to ready state");
  assert.ok(resumable.events.length >= 3, "status changes must be appended instead of replacing history");
  assert.equal(resumable.events.at(-1).previousStatus, "waiting_input", "resume event must retain its checkpoint origin");

  resumable.status = "blocked";
  ensureMissionLifecycle(resumable, { source: "regression" });
  assert.equal(resumable.lifecycle.status, "blocked", "legacy status writes must be reconciled instead of leaving stale lifecycle state");
  assert.equal(resumable.events.at(-1).type, "mission.lifecycle.reconciled", "legacy reconciliation must remain auditable");

  const missingEvidenceMission = executableMission();
  missingEvidenceMission.workPackageArtifacts = [];
  const missingManifest = buildMissionDeliverableManifest({ mission: missingEvidenceMission });
  assert.equal(missingManifest.verification.passed, false, "planned deliverables without concrete evidence cannot pass");
  assert.ok(missingManifest.verification.failureCodes.includes("DELIVERABLE_EVIDENCE_INCOMPLETE"));

  const mission = executableMission();
  const manifest = buildMissionDeliverableManifest({
    mission,
    deliverableEvidence: [{ id: "deliverable_app", exists: true, contentValid: true }],
    capabilityEvidence: [],
    finalIntegrityReport: { passed: true },
  });
  assert.equal(manifest.verification.passed, true, "accepted work-package output and QA evidence must pass the manifest gate");
  mission.deliverableManifest = manifest;
  transitionMissionLifecycle(mission, "auto_completed", {
    source: "regression",
    type: "mission.completed",
  });
  assert.equal(mission.lifecycle.status, "completed", "only a verified manifest can promote an executable Mission to completed");

  assert.match(serverSource, /require\("\.\/packages\/mission-kernel"\)/, "server must load the Mission reliability kernel");
  assert.match(serverSource, /materializeMissionDeliverableManifest\(mission, data/, "executor must materialize a Mission-level deliverable manifest");
  assert.match(serverSource, /ensureMissionLifecycle\(normalized/, "persisted Missions must normalize through one lifecycle source");
  assert.match(serverSource, /errorInfo,\s*\n\s*\}\);/, "API errors must include a structured error contract");
  assert.match(appSource, /const lifecycleStatus = String\(mission\.lifecycle\?\.status/, "UI status must prefer the unified lifecycle");
  assert.match(appSource, /mission\.deliverableManifest\?\.items/, "deliverable UI must render Mission manifest evidence");
  assert.match(appSource, /if \(ceoDraftIsNew\) return null;/, "a new conversation must detach from prior Mission state");
  assert.match(appSource, /const currentActivity = activities\[0\]/, "current execution card must show one current step");
  assert.doesNotMatch(appSource, /不限条数/, "internal implementation limits must never appear in product copy");

  console.log("mission reliability kernel regression check passed");
}

run();
