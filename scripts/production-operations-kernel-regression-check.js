const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  auditExternalOperationReceipts,
  auditTenantIsolation,
  buildProductionOperationsState,
  buildProductionPilotGate,
  buildProviderReadinessReport,
} = require("../packages/production-operations-kernel");

const referenceTime = Date.parse("2026-08-14T08:00:00.000Z");
const tenant = {
  accountId: "account_demo",
  workspaceId: "workspace_demo",
  organizationId: "organization_demo",
};

function capability(id) {
  return {
    id,
    name: id,
    productionReady: true,
    productionStatus: "external_ready",
    adapterModes: ["mock", "real"],
    requiresConfig: true,
    enabled: true,
    permissions: ["network_read", "network_write", "secret_read"],
  };
}

function connection(id) {
  return {
    id: `connection_${id}`,
    skillId: id,
    status: "connected",
    verifiedAt: "2026-08-14T07:50:00.000Z",
  };
}

function telemetry(id) {
  return {
    id: `telemetry_${id}`,
    providerId: id,
    status: "completed",
    providerContacted: true,
    toolRunId: `probe_${id}`,
    latencyMs: 180,
    recordedAt: "2026-08-14T07:55:00.000Z",
  };
}

function writeToolRun(id, overrides = {}) {
  const receiptId = overrides.receiptId || `receipt_${id}`;
  const idempotencyKey = overrides.idempotencyKey || `idempotency_${id}`;
  return {
    id: `tool_${id}`,
    missionId: `mission_${id}`,
    status: "completed",
    accountId: tenant.accountId,
    workspaceId: tenant.workspaceId,
    organizationId: tenant.organizationId,
    invocation: {
      effect: "write",
      receiptId,
      idempotencyKey,
    },
    output: {
      externalProviderContacted: true,
      providerReceiptId: overrides.providerReceiptId || `provider_${id}`,
    },
    ...overrides.run,
  };
}

function receipt(id, overrides = {}) {
  return {
    receiptId: overrides.receiptId || `receipt_${id}`,
    idempotencyKey: overrides.idempotencyKey || `idempotency_${id}`,
    providerReceiptId: overrides.providerReceiptId || `provider_${id}`,
    status: overrides.status || "completed",
    outputSchemaValidated: overrides.outputSchemaValidated !== false,
    accountId: tenant.accountId,
    workspaceId: tenant.workspaceId,
    organizationId: tenant.organizationId,
    reconciliationRequired: overrides.reconciliationRequired === true,
  };
}

function missionSamples() {
  const packs = ["commerce", "manufacturing", "local_service"];
  return Array.from({ length: 30 }, (_, index) => ({
    id: `mission_sample_${index + 1}`,
    organizationId: `organization_${(index % 3) + 1}`,
    industryPack: packs[index % packs.length],
    status: "completed",
    realProviderContacted: true,
    externalWriteVerified: true,
    falseSuccess: false,
    stateConflict: false,
    recoveryRequired: index < 3,
    recovered: index < 3,
    secretLeakCount: 0,
    latencyMs: 1000 + index,
    costCny: 0.08,
  }));
}

function industryProductionLoops() {
  return ["commerce", "manufacturing", "local_service"].map((packId, index) => ({
    protocol: "lamboo.industry-production-loop.v1.acceptance",
    status: "completed",
    passed: true,
    packId,
    scenarioId: `scenario_${index + 1}`,
    providerReceiptId: `provider_industry_${index + 1}`,
    completionClaimAllowed: true,
  }));
}

function main() {
  const demandSetPath = path.join(__dirname, "..", "validation", "production-pilot-demand-set.json");
  const demandSet = JSON.parse(fs.readFileSync(demandSetPath, "utf8"));
  assert.equal(demandSet.protocol, "lamboo.production-pilot-demand-set.v1");
  assert.equal(demandSet.cases.length, 12);
  assert.equal(new Set(demandSet.cases.map((item) => item.id)).size, 12);
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(serverSource, /\/api\/production\/operations/);
  assert.match(serverSource, /\/api\/production\/pilot-gate/);
  assert.match(serverSource, /tenant: currentPluginTenantContext\(data\)/);
  assert.match(serverSource, /durableExternalReceiptsForProductionAudit/);

  const disconnected = buildProviderReadinessReport({
    capabilities: [capability("gmail")],
    connections: [],
    telemetry: [],
    referenceTime,
  });
  assert.equal(disconnected.providers[0].status, "needs_config");
  assert.equal(disconnected.summary.readyExternalProviders, 0);

  const unverified = buildProviderReadinessReport({
    capabilities: [capability("gmail")],
    connections: [connection("gmail")],
    telemetry: [],
    referenceTime,
  });
  assert.equal(unverified.providers[0].status, "needs_verification");

  const providers = buildProviderReadinessReport({
    capabilities: [capability("gmail"), capability("google_drive"), capability("github")],
    connections: [connection("gmail"), connection("google_drive"), connection("github")],
    telemetry: [telemetry("gmail"), telemetry("google_drive"), telemetry("github")],
    referenceTime,
  });
  assert.equal(providers.summary.readyExternalProviders, 3);
  assert.ok(providers.providers.every((item) => item.status === "ready"));

  const missingReceipt = auditExternalOperationReceipts({
    toolRuns: [writeToolRun("missing")],
    receipts: [],
    referenceTime,
  });
  assert.equal(missingReceipt.status, "blocked");
  assert.ok(missingReceipt.operations[0].issues.some((issue) => issue.code === "EXTERNAL_WRITE_DURABLE_RECEIPT_REQUIRED"));

  const toolRuns = [writeToolRun("gmail"), writeToolRun("drive"), writeToolRun("github")];
  const receipts = [receipt("gmail"), receipt("drive"), receipt("github")];
  const receiptAudit = auditExternalOperationReceipts({ toolRuns, receipts, referenceTime });
  assert.equal(receiptAudit.status, "passed");
  assert.equal(receiptAudit.summary.coverage, 1);

  const ambiguousRun = writeToolRun("ambiguous", {
    run: { status: "failed" },
  });
  const ambiguous = auditExternalOperationReceipts({
    toolRuns: [ambiguousRun],
    receipts: [receipt("ambiguous", { status: "unknown", reconciliationRequired: true })],
    referenceTime,
  });
  assert.equal(ambiguous.status, "needs_reconciliation");

  const duplicateRuns = [
    writeToolRun("duplicate_a", { idempotencyKey: "same_operation", receiptId: "receipt_duplicate_a", providerReceiptId: "provider_a" }),
    writeToolRun("duplicate_b", { idempotencyKey: "same_operation", receiptId: "receipt_duplicate_b", providerReceiptId: "provider_b" }),
  ];
  const duplicateReceipts = [
    receipt("duplicate_a", { idempotencyKey: "same_operation", receiptId: "receipt_duplicate_a", providerReceiptId: "provider_a" }),
    receipt("duplicate_b", { idempotencyKey: "same_operation", receiptId: "receipt_duplicate_b", providerReceiptId: "provider_b" }),
  ];
  const conflict = auditExternalOperationReceipts({
    toolRuns: duplicateRuns,
    receipts: duplicateReceipts,
    referenceTime,
  });
  assert.equal(conflict.status, "blocked");
  assert.equal(conflict.summary.conflicts, 1);

  const tenantAudit = auditTenantIsolation({
    tenant,
    missions: [{ id: "mission_scoped", ...tenant }],
    toolRuns,
    receipts,
  });
  assert.equal(tenantAudit.status, "passed");

  const unscoped = auditTenantIsolation({
    tenant,
    toolRuns: [{ id: "tool_unscoped", status: "completed", invocation: { effect: "write" } }],
  });
  assert.equal(unscoped.status, "blocked");
  assert.ok(unscoped.issues.some((issue) => issue.code === "EXTERNAL_WRITE_TENANT_SCOPE_REQUIRED"));

  const mismatch = auditTenantIsolation({
    tenant,
    missions: [{ id: "mission_other", accountId: "account_other" }],
  });
  assert.equal(mismatch.status, "blocked");
  assert.ok(mismatch.issues.some((issue) => issue.code === "TENANT_SCOPE_MISMATCH"));

  const pilot = buildProductionPilotGate({
    profile: "pilot",
    providerReport: providers,
    receiptAudit,
    tenantAudit,
    missionSamples: missionSamples(),
    industryProductionLoops: industryProductionLoops(),
    soakHours: 168,
    referenceTime,
  });
  assert.equal(pilot.status, "ready");
  assert.equal(pilot.passed, true);
  assert.equal(pilot.failed.length, 0);
  assert.deepEqual(pilot.metrics.industryProductionLoopCoverage, {
    commerce: 1,
    manufacturing: 1,
    local_service: 1,
  });

  const missingIndustryEvidence = buildProductionPilotGate({
    profile: "pilot",
    providerReport: providers,
    receiptAudit,
    tenantAudit,
    missionSamples: missionSamples(),
    industryProductionLoops: industryProductionLoops().filter((item) => item.packId !== "local_service"),
    soakHours: 168,
    referenceTime,
  });
  assert.equal(missingIndustryEvidence.passed, false);
  assert(missingIndustryEvidence.failed.some((item) => item.code === "PILOT_INDUSTRY_LOCAL_SERVICE_REAL_LOOP"));

  const empty = buildProductionOperationsState({
    tenant,
    capabilities: [],
    connections: [],
    telemetry: [],
    missions: [],
    toolRuns: [],
    receipts: [],
    referenceTime,
  });
  assert.equal(empty.status, "engineering_ready_pilot_blocked");
  assert.equal(empty.pilotGate.passed, false);
  assert.ok(empty.pilotGate.failed.some((item) => item.code === "PILOT_REAL_PROVIDER_MISSIONS"));
  assert.ok(empty.pilotGate.failed.some((item) => item.code === "PILOT_EXTERNAL_WRITE_EVIDENCE"));

  console.log(JSON.stringify({
    status: "passed",
    demandCases: demandSet.cases.length,
    providerReadiness: providers.summary,
    receiptAudit: receiptAudit.summary,
    tenantAudit: tenantAudit.status,
    pilotGate: pilot.status,
    emptyWorkspaceGate: empty.pilotGate.status,
  }, null, 2));
}

main();
