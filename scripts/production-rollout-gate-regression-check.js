"use strict";

const assert = require("node:assert/strict");
const {
  PRODUCTION_ROLLOUT_GATE_PROTOCOL,
  buildProductionRolloutGate,
} = require("../packages/production-rollout-gate");

const sha256 = "a".repeat(64);
const sourceCommit = "b".repeat(40);
const industryProductionLoops = ["commerce", "manufacturing", "local_service"].map((packId, index) => ({
  packId,
  status: "completed",
  passed: true,
  completionClaimAllowed: true,
  providerReceiptId: `provider_${index + 1}`,
}));

function readyEvidence() {
  return {
    referenceTime: Date.parse("2026-08-14T10:00:00.000Z"),
    productionPilotGate: { status: "ready", passed: true },
    tenantIsolation: { status: "passed", recordsChecked: 12 },
    accessControl: { status: "passed", rbacVerified: true, crossTenantDenied: true, auditId: "rbac-1" },
    credentialOperations: {
      status: "passed",
      secretStoreEncrypted: true,
      rotationDrillPassed: true,
      rotationEvidenceId: "rotation-1",
    },
    executionInfrastructure: {
      status: "passed",
      durableQueue: true,
      checkpointResume: true,
      concurrencyLimits: true,
      deadLetterQueue: true,
      auditId: "queue-1",
    },
    observability: {
      status: "passed",
      structuredLogs: true,
      alertRouteVerified: true,
      providerHealthTracked: true,
      auditId: "observability-1",
    },
    backupRestore: {
      status: "passed",
      restoreDrillPassed: true,
      archiveSha256: sha256,
      restoreEvidenceId: "restore-1",
    },
    desktopRelease: {
      status: "passed",
      installerSha256: sha256,
      sourceCommit,
      crashRecoveryPassed: true,
      updatePathVerified: true,
      releaseManifestPath: "dist-desktop/desktop-release-manifest.json",
    },
    industryProductionLoops,
  };
}

const ready = buildProductionRolloutGate(readyEvidence());
assert.equal(ready.protocol, PRODUCTION_ROLLOUT_GATE_PROTOCOL);
assert.equal(ready.status, "ready");
assert.equal(ready.publicReleaseAllowed, true);

const missingReceipt = readyEvidence();
missingReceipt.industryProductionLoops = missingReceipt.industryProductionLoops.map((loop) => (
  loop.packId === "commerce" ? { ...loop, providerReceiptId: "" } : loop
));
const receiptBlocked = buildProductionRolloutGate(missingReceipt);
assert.equal(receiptBlocked.status, "blocked");
assert(receiptBlocked.failed.some((check) => check.code === "ROLLOUT_INDUSTRY_COMMERCE_REAL_LOOP"));

const unverifiedDesktop = readyEvidence();
unverifiedDesktop.desktopRelease = { status: "passed", installerSha256: sha256, sourceCommit };
const desktopBlocked = buildProductionRolloutGate(unverifiedDesktop);
assert.equal(desktopBlocked.publicReleaseAllowed, false);
assert(desktopBlocked.failed.some((check) => check.code === "ROLLOUT_DESKTOP_INSTALLER_VERIFIED"));

const empty = buildProductionRolloutGate({});
assert.equal(empty.status, "blocked");
assert.equal(empty.publicReleaseAllowed, false);
assert(empty.failed.length >= 11);

console.log(JSON.stringify({
  status: "passed",
  protocol: ready.protocol,
  readyChecks: ready.checks.length,
  honestEmptyState: empty.status,
  publicReleaseInvariant: "All real provider, enterprise, industry, backup, and desktop evidence must pass.",
}, null, 2));
