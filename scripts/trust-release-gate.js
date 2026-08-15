const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const {
  buildReleaseGate,
  evaluateCanary,
  redactTracePayload,
  scanSensitiveValues,
} = require("../packages/trust-kernel");
const { auditInstalledSkillProductionReadiness } = require("../packages/skill-runtime");
const { buildProductionOperationsState } = require("../packages/production-operations-kernel");
const { buildProductionRolloutGate } = require("../packages/production-rollout-gate");

const root = path.resolve(__dirname, "..");
const demandSetPath = path.join(root, "validation", "real-user-demand-set.json");
const productionDemandSetPath = path.join(root, "validation", "production-pilot-demand-set.json");
const baselinePath = path.join(root, "validation", "trust-baseline.json");
const reportDir = path.join(root, "validation", "runs");
const reportPath = path.join(reportDir, "trust-release-gate-latest.json");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function validateDemandSet(demandSet = {}) {
  const issues = [];
  const cases = Array.isArray(demandSet.cases) ? demandSet.cases : [];
  const ids = new Set();
  if (demandSet.protocol !== "lamboo.real-user-demand-set.v1") issues.push("REAL_USER_DEMAND_PROTOCOL_INVALID");
  if (cases.length < 12) issues.push("REAL_USER_DEMAND_SET_TOO_SMALL");
  cases.forEach((entry, index) => {
    if (!entry.id || ids.has(entry.id)) issues.push(`REAL_USER_DEMAND_ID_INVALID:${index}`);
    ids.add(entry.id);
    if (!String(entry.ownerPhrase || "").trim()) issues.push(`REAL_USER_DEMAND_PHRASE_MISSING:${entry.id || index}`);
    if (!String(entry.expectedOutcome || "").trim()) issues.push(`REAL_USER_DEMAND_OUTCOME_MISSING:${entry.id || index}`);
    if (!Array.isArray(entry.requiredEvidence) || !entry.requiredEvidence.length) issues.push(`REAL_USER_DEMAND_EVIDENCE_MISSING:${entry.id || index}`);
    if (!Array.isArray(entry.invariants) || !entry.invariants.length) issues.push(`REAL_USER_DEMAND_INVARIANTS_MISSING:${entry.id || index}`);
  });
  return { passed: issues.length === 0, cases: cases.length, issues };
}

function validateProductionDemandSet(demandSet = {}) {
  const issues = [];
  const cases = Array.isArray(demandSet.cases) ? demandSet.cases : [];
  const ids = new Set();
  if (demandSet.protocol !== "lamboo.production-pilot-demand-set.v1") issues.push("PRODUCTION_PILOT_DEMAND_PROTOCOL_INVALID");
  if (cases.length < 12) issues.push("PRODUCTION_PILOT_DEMAND_SET_TOO_SMALL");
  cases.forEach((entry, index) => {
    if (!entry.id || ids.has(entry.id)) issues.push(`PRODUCTION_PILOT_DEMAND_ID_INVALID:${index}`);
    ids.add(entry.id);
    if (!String(entry.ownerPhrase || "").trim()) issues.push(`PRODUCTION_PILOT_DEMAND_PHRASE_MISSING:${entry.id || index}`);
    if (!String(entry.expectedOutcome || "").trim()) issues.push(`PRODUCTION_PILOT_DEMAND_OUTCOME_MISSING:${entry.id || index}`);
    if (!Array.isArray(entry.requiredEvidence) || !entry.requiredEvidence.length) {
      issues.push(`PRODUCTION_PILOT_DEMAND_EVIDENCE_MISSING:${entry.id || index}`);
    }
  });
  return { passed: issues.length === 0, cases: cases.length, issues };
}

function runRegression(id, script) {
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [path.join(root, script)], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "test" },
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = String(result.stdout || result.stderr || "");
  return redactTracePayload({
    id,
    script,
    passed: result.status === 0,
    exitCode: result.status,
    durationMs: Date.now() - startedAt,
    outputTail: output.slice(-1600),
  });
}

function main() {
  const demandSet = readJson(demandSetPath);
  const productionDemandSet = readJson(productionDemandSetPath);
  const baseline = readJson(baselinePath);
  const demandValidation = validateDemandSet(demandSet);
  const productionDemandValidation = validateProductionDemandSet(productionDemandSet);
  const regressions = [
    ["trust_kernel", "scripts/trust-kernel-regression-check.js"],
    ["platform_safety", "scripts/platform-safety-regression-check.js"],
    ["local_secret_store", "scripts/local-secret-store-regression-check.js"],
    ["universal_agent_runtime", "scripts/universal-agent-runtime-regression-check.js"],
    ["mission_reliability", "scripts/mission-reliability-kernel-regression-check.js"],
    ["durable_execution", "scripts/durable-execution-kernel-regression-check.js"],
    ["mission_intelligence", "scripts/mission-intelligence-compiler-regression-check.js"],
    ["real_user_demands", "scripts/real-user-demand-regression-check.js"],
    ["industry_closure", "scripts/industry-closure-regression-check.js"],
    ["plugin_sdk", "scripts/plugin-sdk-regression-check.js"],
    ["plugin_registry", "scripts/plugin-registry-regression-check.js"],
    ["plugin_marketplace", "scripts/plugin-marketplace-regression-check.js"],
    ["provider_operations", "scripts/provider-operation-runtime-regression-check.js"],
    ["production_operations", "scripts/production-operations-kernel-regression-check.js"],
    ["industry_production_loops", "scripts/industry-production-loop-regression-check.js"],
    ["production_rollout_policy", "scripts/production-rollout-gate-regression-check.js"],
    ["enterprise_security", "scripts/enterprise-security-regression-check.js"],
    ["backup_restore", "scripts/backup-restore-regression-check.js"],
    ["desktop_release_protocol", "scripts/desktop-release-protocol-regression-check.js"],
  ].map(([id, script]) => runRegression(id, script));
  regressions.unshift({
    id: "production_pilot_demand_dataset",
    script: path.relative(root, productionDemandSetPath),
    passed: productionDemandValidation.passed,
    exitCode: productionDemandValidation.passed ? 0 : 1,
    durationMs: 0,
    outputTail: `${productionDemandValidation.cases} demand case(s); ${productionDemandValidation.issues.join(", ") || "schema valid"}`,
  });
  regressions.unshift({
    id: "real_user_demand_dataset",
    script: path.relative(root, demandSetPath),
    passed: demandValidation.passed,
    exitCode: demandValidation.passed ? 0 : 1,
    durationMs: 0,
    outputTail: `${demandValidation.cases} demand case(s); ${demandValidation.issues.join(", ") || "schema valid"}`,
  });

  const installedSkillAudit = auditInstalledSkillProductionReadiness({
    rootDir: path.join(root, "data", "skill-runtime", "installed"),
  });
  const passedRegressions = regressions.filter((run) => run.passed).length;
  const successRate = regressions.length ? passedRegressions / regressions.length : 0;
  const candidate = {
    sampleCount: demandValidation.cases,
    successRate,
    falseSuccessRate: regressions.find((run) => run.id === "real_user_demands")?.passed ? 0 : 1,
    stateConflictRate: regressions.find((run) => run.id === "mission_reliability")?.passed ? 0 : 1,
    secretLeakCount: regressions.find((run) => run.id === "platform_safety")?.passed ? 0 : 1,
    externalWriteCount: 0,
    p95LatencyMs: Math.max(...regressions.map((run) => run.durationMs), 0),
    averageCostCny: 0,
  };
  const canary = evaluateCanary({
    mode: "shadow",
    baseline: baseline.metrics,
    candidate,
    thresholds: baseline.thresholds,
  });
  const productionOperations = buildProductionOperationsState({
    profile: "pilot",
    tenant: {
      accountId: "engineering_release_gate",
      workspaceId: "engineering_release_gate",
      organizationId: "engineering_release_gate",
    },
    capabilities: [],
    connections: [],
    telemetry: [],
    missions: [],
    toolRuns: [],
    receipts: [],
    soakHours: 0,
  });
  const productionRolloutGate = buildProductionRolloutGate({
    productionPilotGate: productionOperations.pilotGate,
    tenantIsolation: productionOperations.tenantAudit,
    industryProductionLoops: [],
  });
  const preliminaryReport = {
    protocol: "lamboo.trust-release-report.v1",
    releaseScope: "engineering_candidate",
    generatedAt: new Date().toISOString(),
    demandSet: { protocol: demandSet.protocol, version: demandSet.version, ...demandValidation },
    productionDemandSet: {
      protocol: productionDemandSet.protocol,
      version: productionDemandSet.version,
      ...productionDemandValidation,
    },
    regressions,
    installedSkillAudit,
    canary,
    productionPilotGate: productionOperations.pilotGate,
    productionRolloutGate,
  };
  const secretAudit = {
    findings: scanSensitiveValues(redactTracePayload(preliminaryReport)),
  };
  const blockedInstalledSkills = (installedSkillAudit.skills || []).filter((skill) => skill.status === "blocked");
  const blockedSkillsQuarantined = blockedInstalledSkills.every((skill) => skill.productionReady === false);
  const pluginAudits = [
    {
      id: "installed_skill_production_quarantine",
      status: blockedSkillsQuarantined ? "passed" : "blocked",
      ready: installedSkillAudit.summary?.ready || 0,
      quarantined: blockedInstalledSkills.length,
      note: blockedInstalledSkills.length
        ? "Manifest-only or incomplete local skills remain quarantined and are not promoted as production capabilities."
        : "No incomplete installed skills were found.",
    },
    ...regressions
      .filter((run) => ["plugin_sdk", "plugin_registry"].includes(run.id))
      .map((run) => ({ id: run.id, status: run.passed ? "passed" : "blocked" })),
  ];
  const releaseGate = buildReleaseGate({
    regressions,
    secretAudit,
    pluginAudits,
    pluginAuditRequired: true,
    canary,
  });
  const report = redactTracePayload({ ...preliminaryReport, secretAudit, pluginAudits, releaseGate });
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    status: releaseGate.passed ? "passed" : "blocked",
    reportPath,
    demandCases: demandValidation.cases,
    regressions: `${passedRegressions}/${regressions.length}`,
    canary: canary.status,
    productionPilotGate: productionOperations.pilotGate.status,
    productionRolloutGate: productionRolloutGate.status,
    publicReleaseAllowed: productionRolloutGate.publicReleaseAllowed,
    installedSkills: installedSkillAudit.summary,
    failures: releaseGate.failed.map((item) => item.code),
  }, null, 2));
  if (!releaseGate.passed) process.exitCode = 1;
}

main();
