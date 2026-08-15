const crypto = require("node:crypto");

const PRODUCTION_OPERATIONS_PROTOCOL = "lamboo.production-operations.v1";
const PROVIDER_READINESS_PROTOCOL = "lamboo.provider-production-readiness.v1";
const EXTERNAL_RECEIPT_AUDIT_PROTOCOL = "lamboo.external-receipt-audit.v1";
const TENANT_ISOLATION_AUDIT_PROTOCOL = "lamboo.tenant-isolation-audit.v1";
const PRODUCTION_PILOT_GATE_PROTOCOL = "lamboo.production-pilot-gate.v1";

const PILOT_PROFILES = Object.freeze({
  internal: Object.freeze({
    minimumMissionSamples: 12,
    minimumRealProviderMissions: 3,
    minimumReadyExternalProviders: 1,
    minimumOrganizations: 1,
    minimumSoakHours: 24,
  }),
  pilot: Object.freeze({
    minimumMissionSamples: 30,
    minimumRealProviderMissions: 9,
    minimumReadyExternalProviders: 3,
    minimumOrganizations: 3,
    minimumSoakHours: 168,
  }),
  production: Object.freeze({
    minimumMissionSamples: 1000,
    minimumRealProviderMissions: 300,
    minimumReadyExternalProviders: 5,
    minimumOrganizations: 10,
    minimumSoakHours: 720,
  }),
});

const REQUIRED_INDUSTRY_PACKS = Object.freeze(["commerce", "manufacturing", "local_service"]);
const WRITE_EFFECTS = new Set(["write", "payment", "destructive"]);

function text(value = "") {
  return String(value ?? "").trim();
}

function normalizeId(value = "") {
  return text(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function stableHash(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function unique(values = []) {
  return [...new Set((Array.isArray(values) ? values : [values]).map(text).filter(Boolean))];
}

function timestamp(value = "") {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function percentile(values = [], ratio = 0.95) {
  const sorted = values.map(Number).filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))];
}

function providerIdOf(value = {}) {
  return normalizeId(value.providerId || value.skillId || value.runtimeSkillId || value.id);
}

function capabilityUsesExternalProvider(capability = {}) {
  const status = normalizeId(capability.productionStatus || capability.production_status);
  if (["external_ready", "system_real_ready", "needs_config"].includes(status)) return true;
  if (capability.requiresConfig === true || capability.requires_config === true) return true;
  return (capability.permissions || []).some((permission) => {
    const id = normalizeId(permission?.id || permission);
    return id.startsWith("network_") || ["secret_read", "account_automation", "payment_write"].includes(id);
  });
}

function connectionForProvider(connections = [], providerId = "") {
  return (Array.isArray(connections) ? connections : [])
    .filter((connection) => providerIdOf(connection) === normalizeId(providerId))
    .sort((left, right) => timestamp(right.verifiedAt || right.connectedAt || right.updatedAt)
      - timestamp(left.verifiedAt || left.connectedAt || left.updatedAt))[0] || null;
}

function telemetryForProvider(telemetry = [], providerId = "", options = {}) {
  const maximumAgeMs = Math.max(60_000, Number(options.maximumProbeAgeMs || 7 * 24 * 60 * 60 * 1000));
  const referenceTime = Number(options.referenceTime || Date.now());
  return (Array.isArray(telemetry) ? telemetry : [])
    .filter((entry) => providerIdOf(entry) === normalizeId(providerId))
    .filter((entry) => entry.providerContacted === true)
    .filter((entry) => referenceTime - timestamp(entry.recordedAt || entry.updatedAt || entry.createdAt) <= maximumAgeMs)
    .sort((left, right) => timestamp(right.recordedAt || right.updatedAt || right.createdAt)
      - timestamp(left.recordedAt || left.updatedAt || left.createdAt));
}

function classifyProviderReadiness(capability = {}, connections = [], telemetry = [], options = {}) {
  const providerId = providerIdOf(capability);
  const external = capabilityUsesExternalProvider(capability);
  const adapterModes = unique(capability.adapterModes || capability.adapter_modes || []);
  const connection = connectionForProvider(connections, providerId);
  const probes = telemetryForProvider(telemetry, providerId, options);
  const successfulProbe = probes.find((entry) => normalizeId(entry.status) === "completed") || null;
  const latestProbe = probes[0] || null;
  const productionDeclared = capability.productionReady === true || capability.production_ready === true;
  const realAdapter = adapterModes.includes("real") || capability.realAdapter === true;
  const missingConfig = unique(capability.missingConfig || capability.missing_config || []);
  const connectionRequired = external && (capability.requiresConfig !== false && capability.requires_config !== false);
  const connected = !connectionRequired || ["connected", "verified", "ready"].includes(normalizeId(connection?.status));
  const issues = [];

  if (capability.enabled === false || capability.disabled === true) {
    issues.push({ code: "PROVIDER_DISABLED", message: "The provider capability is disabled." });
  }
  if (!productionDeclared) {
    issues.push({ code: "PROVIDER_NOT_PRODUCTION_READY", message: "The capability has not passed production readiness audit." });
  }
  if (!realAdapter) {
    issues.push({ code: "PROVIDER_REAL_ADAPTER_REQUIRED", message: "A real adapter is required for production." });
  }
  if (missingConfig.length || !connected) {
    issues.push({
      code: "PROVIDER_CONNECTION_REQUIRED",
      message: "The external provider must be connected and verified before a real Mission can use it.",
      missingConfig,
    });
  }
  if (external && !successfulProbe) {
    issues.push({
      code: "PROVIDER_REAL_SMOKE_TEST_REQUIRED",
      message: "A recent provider-contacted real smoke test is required.",
    });
  }

  const blockerCodes = new Set([
    "PROVIDER_DISABLED",
    "PROVIDER_NOT_PRODUCTION_READY",
    "PROVIDER_REAL_ADAPTER_REQUIRED",
    "PROVIDER_CONNECTION_REQUIRED",
  ]);
  const blocked = issues.some((issue) => blockerCodes.has(issue.code));
  const status = !external && productionDeclared && realAdapter
    ? "ready_local"
    : blocked
      ? (issues.some((issue) => issue.code === "PROVIDER_CONNECTION_REQUIRED") ? "needs_config" : "blocked")
      : successfulProbe
        ? "ready"
        : "needs_verification";

  return {
    protocol: PROVIDER_READINESS_PROTOCOL,
    providerId,
    name: text(capability.name || providerId),
    external,
    status,
    readyForPilot: status === "ready" || status === "ready_local",
    readyExternalProvider: external && status === "ready",
    productionDeclared,
    realAdapter,
    connection: connection ? {
      id: text(connection.id),
      status: normalizeId(connection.status),
      verifiedAt: text(connection.verifiedAt || connection.connectedAt || connection.updatedAt),
    } : null,
    latestRealProbe: latestProbe ? {
      toolRunId: text(latestProbe.toolRunId || latestProbe.id),
      status: normalizeId(latestProbe.status),
      recordedAt: text(latestProbe.recordedAt || latestProbe.updatedAt || latestProbe.createdAt),
      latencyMs: Math.max(0, Number(latestProbe.latencyMs || 0)),
    } : null,
    issues,
  };
}

function buildProviderReadinessReport(input = {}) {
  const providers = (Array.isArray(input.capabilities) ? input.capabilities : [])
    .map((capability) => classifyProviderReadiness(
      capability,
      input.connections,
      input.telemetry,
      input.options || input,
    ));
  const summary = {
    total: providers.length,
    readyForPilot: providers.filter((provider) => provider.readyForPilot).length,
    readyExternalProviders: providers.filter((provider) => provider.readyExternalProvider).length,
    needsConfig: providers.filter((provider) => provider.status === "needs_config").length,
    needsVerification: providers.filter((provider) => provider.status === "needs_verification").length,
    blocked: providers.filter((provider) => provider.status === "blocked").length,
  };
  return {
    protocol: PROVIDER_READINESS_PROTOCOL,
    generatedAt: new Date(Number(input.referenceTime || Date.now())).toISOString(),
    status: summary.readyExternalProviders > 0 ? "partially_ready" : "blocked",
    summary,
    providers,
  };
}

function effectOfToolRun(run = {}) {
  return normalizeId(run.invocation?.effect || run.effect || run.input?.effect || "read");
}

function receiptIdOf(run = {}) {
  return text(run.invocation?.receiptId || run.receiptId || run.output?.receiptId || run.output?.receipt?.receiptId);
}

function idempotencyKeyOf(run = {}) {
  return text(run.invocation?.idempotencyKey || run.idempotencyKey || run.input?.idempotencyKey);
}

function receiptForRun(receipts = [], run = {}) {
  const receiptId = receiptIdOf(run);
  const idempotencyKey = idempotencyKeyOf(run);
  const candidates = Array.isArray(receipts) ? receipts : [];
  return (receiptId ? candidates.find((receipt) => text(receipt.receiptId) === receiptId) : null)
    || (idempotencyKey ? candidates.find((receipt) => text(receipt.idempotencyKey) === idempotencyKey) : null)
    || run.output?.receipt
    || run.receipt
    || null;
}

function auditExternalOperationReceipts(input = {}) {
  const toolRuns = Array.isArray(input.toolRuns) ? input.toolRuns : [];
  const receipts = Array.isArray(input.receipts) ? input.receipts : [];
  const operations = toolRuns.filter((run) => WRITE_EFFECTS.has(effectOfToolRun(run))).map((run) => {
    const receipt = receiptForRun(receipts, run);
    const runStatus = normalizeId(run.status);
    const receiptStatus = normalizeId(receipt?.status);
    const idempotencyKey = idempotencyKeyOf(run) || text(receipt?.idempotencyKey);
    const providerReceiptId = text(
      receipt?.providerReceiptId
      || receipt?.provider_receipt_id
      || run.output?.providerReceiptId
      || run.output?.provider_receipt_id,
    );
    const issues = [];
    if (!idempotencyKey) issues.push({ code: "EXTERNAL_WRITE_IDEMPOTENCY_KEY_REQUIRED" });
    if (!receipt) issues.push({ code: "EXTERNAL_WRITE_DURABLE_RECEIPT_REQUIRED" });
    if (runStatus === "completed" && receiptStatus !== "completed") {
      issues.push({ code: "EXTERNAL_WRITE_RECEIPT_NOT_COMPLETED" });
    }
    if (runStatus === "completed" && !providerReceiptId) {
      issues.push({ code: "EXTERNAL_WRITE_PROVIDER_RECEIPT_REQUIRED" });
    }
    if (receipt && receipt.outputSchemaValidated === false) {
      issues.push({ code: "EXTERNAL_WRITE_OUTPUT_SCHEMA_INVALID" });
    }
    if (["pending", "unknown"].includes(receiptStatus) || receipt?.reconciliationRequired === true) {
      issues.push({ code: "EXTERNAL_WRITE_RECONCILIATION_REQUIRED" });
    }
    return {
      toolRunId: text(run.id || run.toolRunId),
      missionId: text(run.missionId || run.invocation?.missionId),
      effect: effectOfToolRun(run),
      runStatus,
      receiptId: text(receipt?.receiptId || receiptIdOf(run)),
      receiptStatus,
      idempotencyKeyDigest: idempotencyKey ? stableHash(idempotencyKey) : "",
      providerReceiptId,
      verified: issues.length === 0 && runStatus === "completed" && receiptStatus === "completed",
      reconciliationRequired: issues.some((issue) => issue.code === "EXTERNAL_WRITE_RECONCILIATION_REQUIRED"),
      issues,
    };
  });

  const byIdempotencyKey = new Map();
  toolRuns.filter((run) => WRITE_EFFECTS.has(effectOfToolRun(run))).forEach((run) => {
    const key = idempotencyKeyOf(run);
    if (!key) return;
    const receipt = receiptForRun(receipts, run);
    const current = byIdempotencyKey.get(key) || new Set();
    const providerReceiptId = text(receipt?.providerReceiptId || run.output?.providerReceiptId);
    if (providerReceiptId) current.add(providerReceiptId);
    byIdempotencyKey.set(key, current);
  });
  const conflicts = [...byIdempotencyKey.entries()]
    .filter(([, providerIds]) => providerIds.size > 1)
    .map(([key, providerIds]) => ({
      code: "EXTERNAL_WRITE_IDEMPOTENCY_CONFLICT",
      idempotencyKeyDigest: stableHash(key),
      providerReceiptIds: [...providerIds],
    }));
  for (const conflict of conflicts) {
    operations.filter((operation) => operation.idempotencyKeyDigest === conflict.idempotencyKeyDigest)
      .forEach((operation) => {
        operation.verified = false;
        operation.issues.push({ code: conflict.code });
      });
  }

  const verified = operations.filter((operation) => operation.verified).length;
  const reconciliationRequired = operations.filter((operation) => operation.reconciliationRequired).length;
  return {
    protocol: EXTERNAL_RECEIPT_AUDIT_PROTOCOL,
    generatedAt: new Date(Number(input.referenceTime || Date.now())).toISOString(),
    status: conflicts.length || operations.some((operation) => operation.issues.length)
      ? (reconciliationRequired ? "needs_reconciliation" : "blocked")
      : operations.length ? "passed" : "no_external_write_evidence",
    summary: {
      operations: operations.length,
      verified,
      blocked: operations.filter((operation) => !operation.verified).length,
      reconciliationRequired,
      conflicts: conflicts.length,
      coverage: operations.length ? Number((verified / operations.length).toFixed(4)) : 0,
    },
    operations,
    conflicts,
  };
}

function scopeValue(record = {}, key = "") {
  return normalizeId(
    record[key]
    || record.tenant?.[key]
    || record.scope?.[key]
    || record.invocation?.[key]
    || record.invocation?.tenant?.[key]
    || record.metadata?.[key],
  );
}

function auditTenantIsolation(input = {}) {
  const expected = {
    accountId: normalizeId(input.tenant?.accountId),
    workspaceId: normalizeId(input.tenant?.workspaceId),
    organizationId: normalizeId(input.tenant?.organizationId),
  };
  const records = [
    ...(input.missions || []).map((record) => ({ type: "mission", record })),
    ...(input.toolRuns || []).map((record) => ({ type: "tool_run", record })),
    ...(input.receipts || []).map((record) => ({ type: "receipt", record })),
  ];
  const issues = [];
  for (const { type, record } of records) {
    for (const key of ["accountId", "workspaceId", "organizationId"]) {
      const actual = scopeValue(record, key);
      if (actual && expected[key] && actual !== expected[key]) {
        issues.push({
          code: "TENANT_SCOPE_MISMATCH",
          recordType: type,
          recordId: text(record.id || record.receiptId || record.missionId),
          field: key,
          expected: expected[key],
          actual,
        });
      }
    }
    if (type === "tool_run" && WRITE_EFFECTS.has(effectOfToolRun(record))) {
      const hasScope = ["accountId", "workspaceId", "organizationId"].some((key) => scopeValue(record, key));
      if (!hasScope) {
        issues.push({
          code: "EXTERNAL_WRITE_TENANT_SCOPE_REQUIRED",
          recordType: type,
          recordId: text(record.id || record.toolRunId),
        });
      }
    }
  }
  return {
    protocol: TENANT_ISOLATION_AUDIT_PROTOCOL,
    status: issues.length ? "blocked" : "passed",
    expected,
    recordsChecked: records.length,
    issues,
  };
}

function normalizeMissionSample(sample = {}) {
  return {
    id: text(sample.id || sample.missionId),
    organizationId: normalizeId(sample.organizationId || sample.tenant?.organizationId),
    industryPack: normalizeId(sample.industryPack || sample.industryPackId || sample.industryContext?.packId),
    status: normalizeId(sample.status),
    realProviderContacted: sample.realProviderContacted === true,
    externalWriteVerified: sample.externalWriteVerified === true,
    falseSuccess: sample.falseSuccess === true,
    stateConflict: sample.stateConflict === true,
    recoveryRequired: sample.recoveryRequired === true,
    recovered: sample.recovered === true,
    secretLeakCount: Math.max(0, Number(sample.secretLeakCount || 0)),
    latencyMs: Math.max(0, Number(sample.latencyMs || 0)),
    costCny: Math.max(0, Number(sample.costCny || 0)),
    completedAt: text(sample.completedAt || sample.updatedAt),
  };
}

function deriveMissionSamples(input = {}) {
  const toolRuns = Array.isArray(input.toolRuns) ? input.toolRuns : [];
  const providerContactedToolRunIds = new Set((input.telemetry || [])
    .filter((entry) => entry.providerContacted === true && normalizeId(entry.status) === "completed")
    .map((entry) => text(entry.toolRunId))
    .filter(Boolean));
  const receiptByToolRunId = new Map((input.receiptAudit?.operations || []).map((operation) => [operation.toolRunId, operation]));
  return (Array.isArray(input.missions) ? input.missions : []).map((mission) => {
    const relatedRuns = toolRuns.filter((run) => text(run.missionId || run.invocation?.missionId) === text(mission.id));
    const externalRuns = relatedRuns.filter((run) => WRITE_EFFECTS.has(effectOfToolRun(run)));
    const realProviderContacted = relatedRuns.some((run) => (
      run.output?.externalProviderContacted === true
      || run.providerContacted === true
      || text(run.output?.providerReceiptId)
      || providerContactedToolRunIds.has(text(run.id))
    ));
    const externalWriteVerified = externalRuns.length > 0
      && externalRuns.every((run) => receiptByToolRunId.get(text(run.id))?.verified === true);
    return normalizeMissionSample({
      id: mission.id,
      organizationId: scopeValue(mission, "organizationId"),
      industryPack: mission.industryContext?.packId || mission.industryPackId,
      status: mission.status,
      realProviderContacted,
      externalWriteVerified,
      falseSuccess: mission.trustAssessment?.falseSuccess === true,
      stateConflict: mission.lifecycle?.stateConflict === true || mission.stateConflict === true,
      recoveryRequired: mission.recovery?.required === true,
      recovered: mission.recovery?.continuedOriginalMission === true || mission.recovery?.status === "resumed",
      secretLeakCount: mission.trustAssessment?.secretLeakCount || 0,
      latencyMs: mission.latencyMs || 0,
      costCny: mission.costCny || mission.cost?.totalCny || 0,
      completedAt: mission.completedAt || mission.updatedAt,
    });
  });
}

function buildProductionPilotGate(input = {}) {
  const profileName = Object.prototype.hasOwnProperty.call(PILOT_PROFILES, normalizeId(input.profile))
    ? normalizeId(input.profile)
    : "pilot";
  const targets = {
    ...PILOT_PROFILES[profileName],
    ...(input.targets || {}),
  };
  const providerReport = input.providerReport || buildProviderReadinessReport(input);
  const receiptAudit = input.receiptAudit || auditExternalOperationReceipts(input);
  const tenantAudit = input.tenantAudit || auditTenantIsolation(input);
  const samples = (input.missionSamples || deriveMissionSamples({ ...input, receiptAudit })).map(normalizeMissionSample);
  const completed = samples.filter((sample) => sample.status === "completed");
  const realProviderMissions = completed.filter((sample) => sample.realProviderContacted);
  const externalWriteMissions = completed.filter((sample) => sample.externalWriteVerified);
  const recoveryRequired = samples.filter((sample) => sample.recoveryRequired);
  const recovered = recoveryRequired.filter((sample) => sample.recovered);
  const organizations = unique(samples.map((sample) => sample.organizationId));
  const industryCoverage = Object.fromEntries(REQUIRED_INDUSTRY_PACKS.map((packId) => [
    packId,
    completed.filter((sample) => sample.industryPack === packId && sample.realProviderContacted).length,
  ]));
  const productionLoopEvaluations = (Array.isArray(input.industryProductionLoops) ? input.industryProductionLoops : [])
    .filter((evaluation) => evaluation?.passed === true && evaluation?.status === "completed");
  const industryProductionLoopCoverage = Object.fromEntries(REQUIRED_INDUSTRY_PACKS.map((packId) => [
    packId,
    productionLoopEvaluations.filter((evaluation) => normalizeId(evaluation.packId) === packId).length,
  ]));
  const metrics = {
    missionSamples: samples.length,
    completedMissions: completed.length,
    realProviderMissions: realProviderMissions.length,
    externalWriteMissions: externalWriteMissions.length,
    organizations: organizations.length,
    falseSuccessRate: samples.length
      ? Number((samples.filter((sample) => sample.falseSuccess).length / samples.length).toFixed(4)) : 0,
    stateConflictRate: samples.length
      ? Number((samples.filter((sample) => sample.stateConflict).length / samples.length).toFixed(4)) : 0,
    recoverySuccessRate: recoveryRequired.length
      ? Number((recovered.length / recoveryRequired.length).toFixed(4)) : 0,
    secretLeakCount: samples.reduce((sum, sample) => sum + sample.secretLeakCount, 0),
    p95LatencyMs: percentile(samples.map((sample) => sample.latencyMs)),
    averageCostCny: samples.length
      ? Number((samples.reduce((sum, sample) => sum + sample.costCny, 0) / samples.length).toFixed(4)) : 0,
    soakHours: Math.max(0, Number(input.soakHours || 0)),
    industryCoverage,
    industryProductionLoopCoverage,
  };

  const checks = [
    {
      code: "PILOT_MISSION_SAMPLE_SIZE",
      passed: metrics.missionSamples >= targets.minimumMissionSamples,
      evidence: `${metrics.missionSamples}/${targets.minimumMissionSamples}`,
    },
    {
      code: "PILOT_REAL_PROVIDER_MISSIONS",
      passed: metrics.realProviderMissions >= targets.minimumRealProviderMissions,
      evidence: `${metrics.realProviderMissions}/${targets.minimumRealProviderMissions}`,
    },
    {
      code: "PILOT_READY_EXTERNAL_PROVIDERS",
      passed: providerReport.summary.readyExternalProviders >= targets.minimumReadyExternalProviders,
      evidence: `${providerReport.summary.readyExternalProviders}/${targets.minimumReadyExternalProviders}`,
    },
    {
      code: "PILOT_EXTERNAL_WRITE_EVIDENCE",
      passed: receiptAudit.summary.operations > 0 && receiptAudit.summary.coverage === 1,
      evidence: `${receiptAudit.summary.verified}/${receiptAudit.summary.operations}`,
    },
    {
      code: "PILOT_TENANT_ISOLATION",
      passed: tenantAudit.status === "passed",
      evidence: tenantAudit.status,
    },
    {
      code: "PILOT_FALSE_SUCCESS_ZERO",
      passed: metrics.falseSuccessRate === 0,
      evidence: String(metrics.falseSuccessRate),
    },
    {
      code: "PILOT_STATE_CONFLICT_ZERO",
      passed: metrics.stateConflictRate === 0,
      evidence: String(metrics.stateConflictRate),
    },
    {
      code: "PILOT_RECOVERY_PROVEN",
      passed: recoveryRequired.length > 0 && metrics.recoverySuccessRate >= 0.99,
      evidence: `${recovered.length}/${recoveryRequired.length}`,
    },
    {
      code: "PILOT_SECRET_LEAK_ZERO",
      passed: metrics.secretLeakCount === 0,
      evidence: String(metrics.secretLeakCount),
    },
    {
      code: "PILOT_ORGANIZATION_COVERAGE",
      passed: metrics.organizations >= targets.minimumOrganizations,
      evidence: `${metrics.organizations}/${targets.minimumOrganizations}`,
    },
    {
      code: "PILOT_SOAK_DURATION",
      passed: metrics.soakHours >= targets.minimumSoakHours,
      evidence: `${metrics.soakHours}/${targets.minimumSoakHours}h`,
    },
    ...REQUIRED_INDUSTRY_PACKS.map((packId) => ({
      code: `PILOT_INDUSTRY_${packId.toUpperCase()}_REAL_LOOP`,
      passed: industryCoverage[packId] > 0 && industryProductionLoopCoverage[packId] > 0,
      evidence: `providerMissions:${industryCoverage[packId]}; acceptedProductionLoops:${industryProductionLoopCoverage[packId]}`,
    })),
  ];
  const failed = checks.filter((check) => !check.passed);
  return {
    protocol: PRODUCTION_PILOT_GATE_PROTOCOL,
    profile: profileName,
    status: failed.length ? "blocked" : "ready",
    passed: failed.length === 0,
    generatedAt: new Date(Number(input.referenceTime || Date.now())).toISOString(),
    targets,
    metrics,
    checks,
    failed: failed.map((check) => ({ code: check.code, evidence: check.evidence })),
    nextActions: failed.map((check) => check.code).slice(0, 8),
  };
}

function buildProductionOperationsState(input = {}) {
  const providerReport = buildProviderReadinessReport(input);
  const receiptAudit = auditExternalOperationReceipts(input);
  const tenantAudit = auditTenantIsolation(input);
  const missionSamples = input.missionSamples || deriveMissionSamples({ ...input, receiptAudit });
  const pilotGate = buildProductionPilotGate({
    ...input,
    providerReport,
    receiptAudit,
    tenantAudit,
    missionSamples,
  });
  return {
    protocol: PRODUCTION_OPERATIONS_PROTOCOL,
    status: pilotGate.passed ? "pilot_ready" : "engineering_ready_pilot_blocked",
    generatedAt: pilotGate.generatedAt,
    providerReport,
    receiptAudit,
    tenantAudit,
    pilotGate,
    rules: [
      "Engineering regression success is not production pilot approval.",
      "External writes need a durable receipt, provider receipt id, idempotency key, and tenant scope.",
      "Configured providers need a recent real smoke test before they count as pilot-ready.",
      "Blocked and needs_config are valid outcomes; natural-language completion claims are not evidence.",
    ],
  };
}

module.exports = {
  EXTERNAL_RECEIPT_AUDIT_PROTOCOL,
  PILOT_PROFILES,
  PRODUCTION_OPERATIONS_PROTOCOL,
  PRODUCTION_PILOT_GATE_PROTOCOL,
  PROVIDER_READINESS_PROTOCOL,
  REQUIRED_INDUSTRY_PACKS,
  TENANT_ISOLATION_AUDIT_PROTOCOL,
  auditExternalOperationReceipts,
  auditTenantIsolation,
  buildProductionOperationsState,
  buildProductionPilotGate,
  buildProviderReadinessReport,
  classifyProviderReadiness,
  deriveMissionSamples,
};
