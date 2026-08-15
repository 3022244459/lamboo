"use strict";

const PRODUCTION_ROLLOUT_GATE_PROTOCOL = "lamboo.production-rollout-gate.v1";
const REQUIRED_INDUSTRY_PACKS = ["commerce", "manufacturing", "local_service"];

function text(value = "") {
  return String(value ?? "").trim();
}

function hasSha256(value = "") {
  return /^[0-9a-f]{64}$/i.test(text(value));
}

function buildProductionRolloutGate(input = {}) {
  const pilotGate = input.productionPilotGate || {};
  const tenantIsolation = input.tenantIsolation || {};
  const accessControl = input.accessControl || {};
  const credentialOperations = input.credentialOperations || {};
  const executionInfrastructure = input.executionInfrastructure || {};
  const observability = input.observability || {};
  const backupRestore = input.backupRestore || {};
  const desktopRelease = input.desktopRelease || {};
  const industryLoops = Array.isArray(input.industryProductionLoops) ? input.industryProductionLoops : [];
  const checks = [
    {
      code: "ROLLOUT_PILOT_GATE_PASSED",
      passed: pilotGate.passed === true && pilotGate.status === "ready",
      evidence: text(pilotGate.status || "missing"),
    },
    {
      code: "ROLLOUT_TENANT_ISOLATION_PASSED",
      passed: tenantIsolation.status === "passed" && Number(tenantIsolation.recordsChecked || 0) > 0,
      evidence: `${tenantIsolation.status || "missing"}:${Number(tenantIsolation.recordsChecked || 0)}`,
    },
    {
      code: "ROLLOUT_RBAC_AND_ACCOUNT_ISOLATION_PASSED",
      passed: accessControl.status === "passed" && accessControl.rbacVerified === true && accessControl.crossTenantDenied === true,
      evidence: text(accessControl.auditId || accessControl.status || "missing"),
    },
    {
      code: "ROLLOUT_CREDENTIAL_ROTATION_PROVEN",
      passed: credentialOperations.status === "passed"
        && credentialOperations.secretStoreEncrypted === true
        && credentialOperations.rotationDrillPassed === true,
      evidence: text(credentialOperations.rotationEvidenceId || credentialOperations.status || "missing"),
    },
    {
      code: "ROLLOUT_DURABLE_QUEUE_AND_CONCURRENCY_READY",
      passed: executionInfrastructure.status === "passed"
        && executionInfrastructure.durableQueue === true
        && executionInfrastructure.checkpointResume === true
        && executionInfrastructure.concurrencyLimits === true
        && executionInfrastructure.deadLetterQueue === true,
      evidence: text(executionInfrastructure.auditId || executionInfrastructure.status || "missing"),
    },
    {
      code: "ROLLOUT_OBSERVABILITY_AND_ALERTING_READY",
      passed: observability.status === "passed"
        && observability.structuredLogs === true
        && observability.alertRouteVerified === true
        && observability.providerHealthTracked === true,
      evidence: text(observability.auditId || observability.status || "missing"),
    },
    {
      code: "ROLLOUT_BACKUP_RESTORE_DRILL_PASSED",
      passed: backupRestore.status === "passed"
        && backupRestore.restoreDrillPassed === true
        && hasSha256(backupRestore.archiveSha256),
      evidence: text(backupRestore.restoreEvidenceId || backupRestore.status || "missing"),
    },
    {
      code: "ROLLOUT_DESKTOP_INSTALLER_VERIFIED",
      passed: desktopRelease.status === "passed"
        && hasSha256(desktopRelease.installerSha256)
        && /^[0-9a-f]{40}$/i.test(text(desktopRelease.sourceCommit))
        && desktopRelease.crashRecoveryPassed === true
        && desktopRelease.updatePathVerified === true,
      evidence: text(desktopRelease.releaseManifestPath || desktopRelease.status || "missing"),
    },
    ...REQUIRED_INDUSTRY_PACKS.map((packId) => {
      const accepted = industryLoops.find((loop) => (
        loop.packId === packId
        && loop.status === "completed"
        && loop.passed === true
        && loop.completionClaimAllowed === true
        && text(loop.providerReceiptId)
      ));
      return {
        code: `ROLLOUT_INDUSTRY_${packId.toUpperCase()}_REAL_LOOP`,
        passed: Boolean(accepted),
        evidence: text(accepted?.providerReceiptId || "missing"),
      };
    }),
  ];
  const failed = checks.filter((check) => !check.passed);
  return {
    protocol: PRODUCTION_ROLLOUT_GATE_PROTOCOL,
    status: failed.length ? "blocked" : "ready",
    passed: failed.length === 0,
    publicReleaseAllowed: failed.length === 0,
    generatedAt: new Date(Number(input.referenceTime || Date.now())).toISOString(),
    checks,
    failed: failed.map((check) => ({ code: check.code, evidence: check.evidence })),
    rules: [
      "Regression success alone is not production rollout approval.",
      "Every Industry Pack needs one provider-contacted read/write loop with a provider receipt.",
      "Desktop release requires a commit-bound installer plus crash-recovery and update-path evidence.",
      "A missing enterprise audit blocks release; it is never replaced by a natural-language claim.",
    ],
  };
}

module.exports = {
  PRODUCTION_ROLLOUT_GATE_PROTOCOL,
  REQUIRED_INDUSTRY_PACKS,
  buildProductionRolloutGate,
};
