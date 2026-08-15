const crypto = require("crypto");

const PLUGIN_ORCHESTRATOR_PROTOCOL_VERSION = "lamboo.plugin-orchestrator.v1";
const PLUGIN_RECOMMENDATION_PROTOCOL_VERSION = "lamboo.plugin-recommendation.v1";
const PLUGIN_COMMERCE_PROTOCOL_VERSION = "lamboo.plugin-commerce.v1";

const RETRYABLE_FAILURE_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "PROVIDER_RATE_LIMITED",
  "RATE_LIMITED",
  "PROVIDER_TEMPORARILY_UNAVAILABLE",
  "UPSTREAM_UNAVAILABLE",
  "REAL_ADAPTER_HTTP_FAILED",
  "REAL_ADAPTER_TIMEOUT",
]);

const HIGH_RISK_PERMISSIONS = new Set([
  "account_automation",
  "browser_automation",
  "filesystem_delete",
  "native_binary",
  "payment_write",
  "secret_read",
  "shell_exec",
]);

function normalizeId(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function uniqueStrings(value = []) {
  const values = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return [...new Set(values.map((item) => normalizeId(item)).filter(Boolean))];
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}

function stableId(prefix = "record", payload = {}) {
  const digest = crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 20);
  return `${normalizeId(prefix) || "record"}_${digest}`;
}

function normalizePluginPricing(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const requestedModel = normalizeId(source.model || source.billingModel || source.billing_model || "free");
  const model = ["free", "one_time", "subscription", "usage"].includes(requestedModel)
    ? requestedModel
    : "free";
  const currency = String(source.currency || "CNY").trim().toUpperCase();
  const unitPriceMinor = Math.max(0, Math.round(Number(
    source.unitPriceMinor ?? source.unit_price_minor ?? source.priceMinor ?? source.price_minor ?? 0,
  ) || 0));
  const includedUnits = Math.max(0, Math.round(Number(source.includedUnits ?? source.included_units ?? 0) || 0));
  const trialUnits = Math.max(0, Math.round(Number(source.trialUnits ?? source.trial_units ?? 0) || 0));
  const revenueShareBps = Math.max(0, Math.min(10000, Math.round(Number(
    source.revenueShareBps ?? source.revenue_share_bps ?? 0,
  ) || 0)));
  return {
    protocolVersion: PLUGIN_COMMERCE_PROTOCOL_VERSION,
    model,
    currency,
    unit: normalizeId(source.unit || (model === "subscription" ? "workspace_month" : model === "usage" ? "tool_run" : "license")),
    unitPriceMinor: model === "free" ? 0 : unitPriceMinor,
    includedUnits,
    trialUnits,
    billingOwner: normalizeId(source.billingOwner || source.billing_owner || "publisher"),
    revenueShareBps,
    requiresCheckout: model !== "free" && unitPriceMinor > 0,
    termsUrl: String(source.termsUrl || source.terms_url || "").trim(),
  };
}

function validatePluginPricing(raw = {}) {
  const pricing = normalizePluginPricing(raw);
  const issues = [];
  if (!/^[A-Z]{3}$/.test(pricing.currency)) issues.push({ code: "PLUGIN_PRICE_CURRENCY_INVALID" });
  if (pricing.model !== "free" && pricing.unitPriceMinor <= 0) {
    issues.push({ code: "PLUGIN_PRICE_REQUIRED", field: "pricing.unitPriceMinor" });
  }
  if (pricing.model !== "free" && !pricing.unit) {
    issues.push({ code: "PLUGIN_PRICE_UNIT_REQUIRED", field: "pricing.unit" });
  }
  return { valid: issues.length === 0, pricing, issues };
}

function normalizeProviderTelemetryEntry(raw = {}) {
  const status = normalizeId(raw.status || "failed");
  return {
    id: String(raw.id || stableId("provider_event", raw)),
    providerId: normalizeId(raw.providerId || raw.provider_id),
    capabilityId: normalizeId(raw.capabilityId || raw.capability_id),
    toolRunId: String(raw.toolRunId || raw.tool_run_id || "").trim(),
    status: ["completed", "failed", "blocked", "approval_required", "needs_config"].includes(status) ? status : "failed",
    failureCode: String(raw.failureCode || raw.failure_code || "").trim().toUpperCase(),
    retryable: raw.retryable === true,
    providerContacted: raw.providerContacted !== false,
    latencyMs: Math.max(0, Number(raw.latencyMs ?? raw.latency_ms ?? 0) || 0),
    recordedAt: String(raw.recordedAt || raw.recorded_at || new Date().toISOString()),
  };
}

function isRetryableProviderFailure(code = "", statusCode = 0) {
  const normalizedCode = String(code || "").trim().toUpperCase();
  const numeric = Number(statusCode || 0);
  return RETRYABLE_FAILURE_CODES.has(normalizedCode)
    || /^HTTP_5\d\d$/.test(normalizedCode)
    || /^HTTP_429$/.test(normalizedCode)
    || numeric === 408
    || numeric === 409
    || numeric === 425
    || numeric === 429
    || numeric >= 500;
}

function buildProviderHealthSnapshot(entries = [], providerId = "", capabilityId = "", options = {}) {
  const normalizedProviderId = normalizeId(providerId);
  const normalizedCapabilityId = normalizeId(capabilityId);
  const limit = Math.max(5, Math.min(200, Number(options.limit || 50)));
  const windowMs = Math.max(60_000, Number(options.windowMs || 30 * 24 * 60 * 60 * 1000));
  const referenceTime = Number(options.referenceTime || Date.now());
  const history = (Array.isArray(entries) ? entries : [])
    .map(normalizeProviderTelemetryEntry)
    .filter((entry) => (
      entry.providerId === normalizedProviderId
      && (!normalizedCapabilityId || !entry.capabilityId || entry.capabilityId === normalizedCapabilityId)
      && referenceTime - (Date.parse(entry.recordedAt) || referenceTime) <= windowMs
      && entry.providerContacted
      && ["completed", "failed"].includes(entry.status)
    ))
    .sort((left, right) => String(right.recordedAt).localeCompare(String(left.recordedAt)))
    .slice(0, limit);
  const completed = history.filter((entry) => entry.status === "completed");
  const failed = history.filter((entry) => entry.status === "failed");
  const successRate = history.length ? completed.length / history.length : 1;
  const latencySamples = completed.map((entry) => entry.latencyMs).filter((value) => value > 0);
  const averageLatencyMs = latencySamples.length
    ? Math.round(latencySamples.reduce((sum, value) => sum + value, 0) / latencySamples.length)
    : 0;
  let consecutiveRetryableFailures = 0;
  for (const entry of history) {
    if (entry.status !== "failed" || !entry.retryable) break;
    consecutiveRetryableFailures += 1;
  }
  const lastFailureAt = failed[0]?.recordedAt || "";
  const circuitCooldownMs = Math.max(30_000, Number(options.circuitCooldownMs || 5 * 60 * 1000));
  const lastFailureAgeMs = lastFailureAt ? referenceTime - Date.parse(lastFailureAt) : Number.POSITIVE_INFINITY;
  const circuitOpen = consecutiveRetryableFailures >= Math.max(2, Number(options.failureThreshold || 3))
    && lastFailureAgeMs < circuitCooldownMs;
  return {
    protocolVersion: "lamboo.provider-health.v1",
    providerId: normalizedProviderId,
    capabilityId: normalizedCapabilityId,
    status: circuitOpen ? "circuit_open" : successRate < 0.5 && history.length >= 3 ? "degraded" : "healthy",
    circuitOpen,
    sampleSize: history.length,
    completed: completed.length,
    failed: failed.length,
    successRate: Number(successRate.toFixed(4)),
    averageLatencyMs,
    consecutiveRetryableFailures,
    lastFailureAt,
    checkedAt: new Date(referenceTime).toISOString(),
  };
}

function normalizeProviderCandidate(raw = {}, telemetry = [], options = {}) {
  const providerId = normalizeId(raw.providerId || raw.provider_id || raw.runtimeSkillId || raw.id);
  const capabilityId = normalizeId(raw.capabilityId || raw.capability_id || raw.requirement || raw.capability || raw.id);
  const pricing = normalizePluginPricing(raw.pricing || raw.commercial || {});
  const health = raw.health && typeof raw.health === "object" && raw.health.status
    ? raw.health
    : buildProviderHealthSnapshot(telemetry, providerId, capabilityId, options);
  const permissions = (Array.isArray(raw.permissions) ? raw.permissions : [])
    .map((permission) => normalizeId(permission?.id || permission))
    .filter(Boolean);
  return {
    ...raw,
    id: normalizeId(raw.id || providerId),
    providerId,
    providerName: String(raw.providerName || raw.provider_name || raw.name || providerId).trim(),
    runtimeSkillId: normalizeId(raw.runtimeSkillId || raw.runtime_skill_id || raw.id || providerId),
    capabilityId,
    state: normalizeId(raw.state || raw.resolutionState || raw.status || "ready"),
    matchScore: clamp(raw.matchScore ?? raw.match_score ?? 0),
    effective: raw.effective !== false,
    verified: raw.verified !== false,
    publisherVerified: raw.publisherVerified !== false,
    sourceLayer: normalizeId(raw.sourceLayer || raw.source_layer || "runtime_registry"),
    permissions,
    riskLevel: normalizeId(raw.riskLevel || raw.risk_level),
    pricing,
    health,
    workspacePreference: clamp(raw.workspacePreference ?? raw.workspace_preference ?? 0, -100, 100),
  };
}

function providerCandidateScore(candidate = {}) {
  const health = candidate.health || {};
  const latency = Number(health.averageLatencyMs || 0);
  const latencyScore = latency <= 0 ? 4 : latency <= 500 ? 8 : latency <= 1500 ? 6 : latency <= 5000 ? 3 : 0;
  const priceScore = candidate.pricing?.model === "free"
    ? 8
    : candidate.pricing?.model === "usage" ? 4 : 2;
  const score = candidate.matchScore * 0.45
    + clamp(Number(health.successRate ?? 1) * 100) * 0.2
    + (candidate.verified ? 8 : 0)
    + (candidate.effective && candidate.state === "ready" ? 8 : 0)
    + latencyScore
    + priceScore
    + clamp(candidate.workspacePreference, -100, 100) * 0.03
    - (health.circuitOpen ? 80 : 0);
  return Number(score.toFixed(4));
}

function rankCapabilityProviders({ requirement = "", candidates = [], telemetry = [], options = {} } = {}) {
  const normalizedRequirement = normalizeId(requirement);
  const normalized = (Array.isArray(candidates) ? candidates : [])
    .map((candidate) => normalizeProviderCandidate({ ...candidate, capabilityId: normalizedRequirement }, telemetry, options))
    .filter((candidate) => candidate.providerId && candidate.matchScore > 0)
    .map((candidate) => ({ ...candidate, score: providerCandidateScore(candidate) }));
  const usable = normalized.filter((candidate) => (
    candidate.state === "ready" && candidate.effective && candidate.verified
  ));
  const closedCircuit = usable.filter((candidate) => !candidate.health.circuitOpen);
  const pool = closedCircuit.length ? closedCircuit : usable;
  const ranked = pool.sort((left, right) => (
    right.score - left.score
    || right.matchScore - left.matchScore
    || String(left.providerId).localeCompare(String(right.providerId))
  ));
  return {
    protocolVersion: PLUGIN_ORCHESTRATOR_PROTOCOL_VERSION,
    requirement: normalizedRequirement,
    status: ranked.length ? "ready" : "no_ready_provider",
    selectedProvider: ranked[0] || null,
    fallbackProviders: ranked.slice(1),
    evaluatedProviders: normalized.sort((left, right) => right.score - left.score),
    selectionReason: ranked.length
      ? "Selected the highest-scoring verified provider using capability match, health, latency, price and workspace policy."
      : "No installed, verified and healthy provider currently satisfies this capability.",
  };
}

function normalizeOperationPolicy(raw = {}) {
  const effect = normalizeId(raw.effect || raw.sideEffect || raw.side_effect || "read");
  return {
    effect: ["read", "write", "payment", "destructive"].includes(effect) ? effect : "read",
    idempotent: raw.idempotent === true,
    idempotencyKey: String(raw.idempotencyKey || raw.idempotency_key || "").trim(),
    semanticCompatibility: normalizeId(raw.semanticCompatibility || raw.semantic_compatibility || "unknown"),
    allowWriteFallback: raw.allowWriteFallback === true || raw.allow_write_fallback === true,
  };
}

function buildFallbackDecision({ failure = {}, currentProvider = {}, fallbackProviders = [], operation = {} } = {}) {
  const policy = normalizeOperationPolicy(operation);
  const code = String(failure.code || failure.failureCode || "").trim().toUpperCase();
  const retryable = failure.retryable === true || isRetryableProviderFailure(code, failure.statusCode);
  const safeRead = policy.effect === "read";
  const safeIdempotentWrite = policy.effect === "write"
    && policy.idempotent
    && Boolean(policy.idempotencyKey)
    && policy.semanticCompatibility === "equivalent"
    && policy.allowWriteFallback;
  const eligible = (Array.isArray(fallbackProviders) ? fallbackProviders : [])
    .map((candidate) => normalizeProviderCandidate(candidate))
    .filter((candidate) => candidate.state === "ready" && candidate.effective && candidate.verified && !candidate.health.circuitOpen);
  const allowed = retryable && eligible.length > 0 && (safeRead || safeIdempotentWrite);
  return {
    protocolVersion: "lamboo.provider-fallback.v1",
    status: allowed ? "fallback_ready" : "fallback_blocked",
    allowed,
    retryable,
    fromProviderId: normalizeId(currentProvider.providerId || currentProvider.id),
    nextProvider: allowed ? eligible[0] : null,
    remainingProviders: allowed ? eligible.slice(1) : eligible,
    operation: policy,
    reason: !retryable
      ? "The provider failure is not retryable."
      : !eligible.length
        ? "No verified fallback provider is ready."
        : safeRead
          ? "Read-only operations may fail over to an equivalent verified provider."
          : safeIdempotentWrite
            ? "The write is explicitly idempotent and approved for an equivalent provider."
            : "Writes, payments and destructive actions cannot change provider automatically without an idempotency guarantee and explicit policy.",
  };
}

function providerExecutionTelemetry({ provider = {}, capabilityId = "", toolRun = {}, latencyMs = 0 } = {}) {
  const status = normalizeId(toolRun.status || "failed");
  const failureCode = String(
    toolRun.output?.code || toolRun.error?.code || toolRun.errorCode || toolRun.error || "",
  ).trim().toUpperCase();
  const providerContacted = toolRun.output?.externalProviderContacted !== false
    && toolRun.output?.result !== "real_execution_blocked_before_provider_call";
  const normalizedStatus = status === "completed"
    ? "completed"
    : status === "approval_required" ? "approval_required"
      : toolRun.output?.code === "REAL_ADAPTER_CONFIG_REQUIRED" ? "needs_config"
        : status === "blocked" ? "blocked" : "failed";
  return normalizeProviderTelemetryEntry({
    providerId: provider.providerId || provider.id || provider.runtimeSkillId,
    capabilityId,
    toolRunId: toolRun.id,
    status: normalizedStatus,
    failureCode,
    retryable: providerContacted && isRetryableProviderFailure(failureCode, toolRun.output?.statusCode),
    providerContacted,
    latencyMs,
    recordedAt: toolRun.updatedAt || new Date().toISOString(),
  });
}

function resolveInstallAction(entry = {}, policy = {}) {
  const pricing = normalizePluginPricing(entry.pricing || entry.commercial || {});
  const permissions = (entry.permissions || []).map((permission) => normalizeId(permission?.id || permission));
  const highRisk = permissions.some((permission) => HIGH_RISK_PERMISSIONS.has(permission));
  if (entry.status === "ready" || (entry.effective && entry.verified)) return "use";
  if (entry.status === "needs_auth" || entry.status === "needs_config" || entry.installed) return "connect_and_resume";
  if (!entry.installable) return "acquire_capability";
  if (pricing.requiresCheckout) return "quote_and_approve_then_resume";
  const canAutoInstall = entry.publisherVerified === true
    && entry.requiresApproval === false
    && !highRisk
    && entry.authRequired !== true
    && policy.installAllowed !== false
    && policy.autoInstallLowRisk !== false
    && policy.approvalMode !== "request";
  return canAutoInstall ? "auto_install_then_resume" : "approve_install_then_resume";
}

function buildPluginRecommendations({ requirements = [], catalog = [], effectiveCapabilities = [], telemetry = [], policy = {}, limit = 8 } = {}) {
  const effectiveIds = new Set((effectiveCapabilities || []).map((item) => normalizeId(item.id)));
  const recommendations = [];
  for (const requirement of uniqueStrings(requirements)) {
    const matching = (catalog || []).map((entry) => {
      const keys = uniqueStrings([entry.id, entry.runtimeSkillId, ...(entry.capabilities || [])]);
      const exact = keys.includes(requirement);
      const overlap = keys.some((key) => key.includes(requirement) || requirement.includes(key));
      return { entry, matchScore: exact ? 100 : overlap ? 70 : 0 };
    }).filter((item) => item.matchScore > 0);
    for (const match of matching) {
      const entry = match.entry;
      const action = resolveInstallAction(entry, entry.policy || policy);
      const directoryOnly = !entry.installable && !entry.installed && entry.status === "discoverable";
      const pricing = normalizePluginPricing(entry.pricing || {});
      const health = buildProviderHealthSnapshot(telemetry, entry.id, requirement);
      const alreadySatisfied = effectiveIds.has(requirement) && action === "use";
      recommendations.push({
        protocolVersion: PLUGIN_RECOMMENDATION_PROTOCOL_VERSION,
        id: stableId("recommendation", { requirement, pluginId: entry.id, action }),
        requirement,
        pluginId: normalizeId(entry.id),
        pluginName: String(entry.name || entry.id || ""),
        action,
        recommended: !directoryOnly && !alreadySatisfied,
        directoryOnly,
        status: directoryOnly ? "future_option" : alreadySatisfied ? "already_satisfied" : "recommended",
        matchScore: match.matchScore,
        pricing,
        health,
        permissions: entry.permissions || [],
        reason: directoryOnly
          ? "This provider is visible in the ecosystem directory but has no verified Lamboo install source yet."
          : action === "use"
            ? "This verified provider is already available for the required capability."
            : action === "connect_and_resume"
              ? "The plugin is present; connecting and verifying the provider will resume the original Mission."
              : action === "auto_install_then_resume"
                ? "A signed, free, low-risk package can be installed and verified automatically."
                : action === "quote_and_approve_then_resume"
                  ? "This paid provider requires a quote and owner approval before installation or billable use."
                  : "A verified install source exists, but installation requires owner approval.",
      });
    }
  }
  const deduped = new Map();
  for (const recommendation of recommendations) {
    const key = `${recommendation.requirement}:${recommendation.pluginId}`;
    const previous = deduped.get(key);
    if (!previous || recommendation.matchScore > previous.matchScore) deduped.set(key, recommendation);
  }
  return [...deduped.values()]
    .sort((left, right) => (
      Number(right.recommended) - Number(left.recommended)
      || right.matchScore - left.matchScore
      || String(left.pluginName).localeCompare(String(right.pluginName))
    ))
    .slice(0, Math.max(1, Number(limit || 8)));
}

function createPluginQuote({ plugin = {}, workspaceId = "", quantity = 1, expiresInMs = 30 * 60 * 1000 } = {}) {
  const validation = validatePluginPricing(plugin.pricing || plugin.commercial || {});
  if (!validation.valid) {
    const error = new Error("Plugin pricing is incomplete or invalid.");
    error.code = validation.issues[0]?.code || "PLUGIN_PRICING_INVALID";
    error.issues = validation.issues;
    throw error;
  }
  const pricing = validation.pricing;
  const normalizedQuantity = Math.max(1, Math.round(Number(quantity || 1)));
  const subtotalMinor = pricing.model === "free" ? 0 : pricing.unitPriceMinor * normalizedQuantity;
  const createdAt = new Date().toISOString();
  return {
    protocolVersion: PLUGIN_COMMERCE_PROTOCOL_VERSION,
    id: stableId("plugin_quote", { pluginId: plugin.id, workspaceId, pricing, quantity: normalizedQuantity, createdAt }),
    pluginId: normalizeId(plugin.id),
    pluginName: String(plugin.name || plugin.id || ""),
    workspaceId: normalizeId(workspaceId || "local_workspace"),
    status: pricing.model === "free" ? "free" : "approval_required",
    pricing,
    quantity: normalizedQuantity,
    subtotalMinor,
    currency: pricing.currency,
    requiresOwnerApproval: pricing.model !== "free",
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + Math.max(60_000, Number(expiresInMs || 0))).toISOString(),
  };
}

function activatePluginEntitlement({ quote = {}, paymentEvidence = {}, activatedBy = "" } = {}) {
  const free = quote.status === "free" || quote.pricing?.model === "free";
  const paid = paymentEvidence.status === "paid" && Boolean(paymentEvidence.providerReference || paymentEvidence.orderId);
  if (!free && !paid) {
    const error = new Error("Paid plugin entitlement requires verified payment evidence.");
    error.code = "PLUGIN_ENTITLEMENT_PAYMENT_REQUIRED";
    throw error;
  }
  const activatedAt = new Date().toISOString();
  return {
    protocolVersion: PLUGIN_COMMERCE_PROTOCOL_VERSION,
    id: stableId("plugin_entitlement", { quoteId: quote.id, activatedAt }),
    quoteId: quote.id,
    pluginId: normalizeId(quote.pluginId),
    workspaceId: normalizeId(quote.workspaceId),
    status: "active",
    pricing: normalizePluginPricing(quote.pricing || {}),
    paymentEvidence: free ? { status: "not_required" } : {
      status: "paid",
      provider: normalizeId(paymentEvidence.provider),
      providerReference: String(paymentEvidence.providerReference || paymentEvidence.orderId || ""),
    },
    activatedBy: String(activatedBy || "system"),
    activatedAt,
  };
}

function recordPluginUsage({ plugin = {}, entitlement = null, toolRun = {}, units = 1 } = {}) {
  const pricing = normalizePluginPricing(plugin.pricing || plugin.commercial || {});
  if (toolRun.status !== "completed") return { recorded: false, reason: "ONLY_COMPLETED_TOOL_RUNS_ARE_BILLABLE" };
  if (toolRun.output?.externalProviderContacted === false) return { recorded: false, reason: "PROVIDER_WAS_NOT_CONTACTED" };
  if (pricing.model !== "free" && entitlement?.status !== "active") {
    return { recorded: false, reason: "ACTIVE_ENTITLEMENT_REQUIRED" };
  }
  const normalizedUnits = Math.max(1, Number(units || 1));
  const chargeMinor = pricing.model === "usage" ? Math.round(pricing.unitPriceMinor * normalizedUnits) : 0;
  const record = {
    protocolVersion: PLUGIN_COMMERCE_PROTOCOL_VERSION,
    id: stableId("plugin_usage", { pluginId: plugin.id, toolRunId: toolRun.id, units: normalizedUnits }),
    pluginId: normalizeId(plugin.id),
    providerId: normalizeId(plugin.providerId || plugin.id),
    workspaceId: normalizeId(entitlement?.workspaceId || plugin.workspaceId || "local_workspace"),
    entitlementId: entitlement?.id || "",
    toolRunId: String(toolRun.id || ""),
    status: "recorded",
    units: normalizedUnits,
    unit: pricing.unit,
    chargeMinor,
    currency: pricing.currency,
    recordedAt: new Date().toISOString(),
  };
  return { recorded: true, record };
}

function summarizePluginCommerce({ quotes = [], entitlements = [], usage = [] } = {}) {
  const activeEntitlements = (entitlements || []).filter((item) => item.status === "active");
  const usageRecords = (usage || []).filter((item) => item.status === "recorded");
  const byCurrency = {};
  for (const record of usageRecords) {
    const currency = String(record.currency || "CNY");
    byCurrency[currency] = (byCurrency[currency] || 0) + Number(record.chargeMinor || 0);
  }
  return {
    protocolVersion: PLUGIN_COMMERCE_PROTOCOL_VERSION,
    quoteCount: (quotes || []).length,
    activeEntitlementCount: activeEntitlements.length,
    usageRecordCount: usageRecords.length,
    usageChargesMinorByCurrency: byCurrency,
  };
}

module.exports = {
  PLUGIN_ORCHESTRATOR_PROTOCOL_VERSION,
  PLUGIN_RECOMMENDATION_PROTOCOL_VERSION,
  PLUGIN_COMMERCE_PROTOCOL_VERSION,
  RETRYABLE_FAILURE_CODES,
  normalizePluginPricing,
  validatePluginPricing,
  normalizeProviderTelemetryEntry,
  isRetryableProviderFailure,
  buildProviderHealthSnapshot,
  normalizeProviderCandidate,
  providerCandidateScore,
  rankCapabilityProviders,
  normalizeOperationPolicy,
  buildFallbackDecision,
  providerExecutionTelemetry,
  resolveInstallAction,
  buildPluginRecommendations,
  createPluginQuote,
  activatePluginEntitlement,
  recordPluginUsage,
  summarizePluginCommerce,
};
