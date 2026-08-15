const crypto = require("crypto");
const { normalizePluginPricing, validatePluginPricing } = require("../plugin-orchestrator");

const PLUGIN_PROTOCOL_VERSION = "lamboo.plugin.v1";

const PLUGIN_LIFECYCLE_STATE = Object.freeze({
  NOT_INSTALLED: "not_installed",
  INSTALLING: "installing",
  INSTALLED_UNAUTHORIZED: "installed_unauthorized",
  AVAILABLE: "available",
  RUNNING: "running",
  DEGRADED: "degraded",
  DISABLED: "disabled",
  REVOKED: "revoked",
});

const PLUGIN_AVAILABILITY = Object.freeze({
  DISCOVERABLE: "discoverable",
  INSTALLABLE: "installable",
  INSTALLED: "installed",
});

const PLUGIN_RUNTIME_TYPES = Object.freeze([
  "native",
  "rest_api",
  "graphql",
  "oauth_api",
  "mcp",
  "local_command",
  "webhook",
  "browser_automation",
  "database",
]);

const MCP_TRANSPORT_TYPES = Object.freeze([
  "streamable_http",
  "stdio",
  "package",
]);

const PLUGIN_POLICY_SCOPE_ORDER = Object.freeze([
  "system",
  "organization",
  "workspace",
  "role",
  "user",
  "mission",
]);

const HIGH_RISK_PERMISSIONS = Object.freeze([
  "account_automation",
  "browser_automation",
  "filesystem_delete",
  "filesystem_write",
  "native_binary",
  "network_write",
  "payment_write",
  "secret_read",
  "shell_exec",
]);

const STATE_TRANSITIONS = Object.freeze({
  [PLUGIN_LIFECYCLE_STATE.NOT_INSTALLED]: [PLUGIN_LIFECYCLE_STATE.INSTALLING],
  [PLUGIN_LIFECYCLE_STATE.INSTALLING]: [
    PLUGIN_LIFECYCLE_STATE.NOT_INSTALLED,
    PLUGIN_LIFECYCLE_STATE.INSTALLED_UNAUTHORIZED,
    PLUGIN_LIFECYCLE_STATE.AVAILABLE,
    PLUGIN_LIFECYCLE_STATE.DEGRADED,
  ],
  [PLUGIN_LIFECYCLE_STATE.INSTALLED_UNAUTHORIZED]: [
    PLUGIN_LIFECYCLE_STATE.AVAILABLE,
    PLUGIN_LIFECYCLE_STATE.DISABLED,
    PLUGIN_LIFECYCLE_STATE.REVOKED,
  ],
  [PLUGIN_LIFECYCLE_STATE.AVAILABLE]: [
    PLUGIN_LIFECYCLE_STATE.RUNNING,
    PLUGIN_LIFECYCLE_STATE.DEGRADED,
    PLUGIN_LIFECYCLE_STATE.DISABLED,
    PLUGIN_LIFECYCLE_STATE.REVOKED,
  ],
  [PLUGIN_LIFECYCLE_STATE.RUNNING]: [
    PLUGIN_LIFECYCLE_STATE.AVAILABLE,
    PLUGIN_LIFECYCLE_STATE.DEGRADED,
    PLUGIN_LIFECYCLE_STATE.DISABLED,
    PLUGIN_LIFECYCLE_STATE.REVOKED,
  ],
  [PLUGIN_LIFECYCLE_STATE.DEGRADED]: [
    PLUGIN_LIFECYCLE_STATE.INSTALLING,
    PLUGIN_LIFECYCLE_STATE.AVAILABLE,
    PLUGIN_LIFECYCLE_STATE.DISABLED,
    PLUGIN_LIFECYCLE_STATE.REVOKED,
  ],
  [PLUGIN_LIFECYCLE_STATE.DISABLED]: [
    PLUGIN_LIFECYCLE_STATE.AVAILABLE,
    PLUGIN_LIFECYCLE_STATE.REVOKED,
  ],
  [PLUGIN_LIFECYCLE_STATE.REVOKED]: [
    PLUGIN_LIFECYCLE_STATE.NOT_INSTALLED,
    PLUGIN_LIFECYCLE_STATE.INSTALLING,
  ],
});

function normalizeId(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeStringList(value = []) {
  const values = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
}

function normalizeMcpServerDescriptor(raw = {}, index = 0) {
  if (typeof raw === "string") {
    const entry = String(raw || "").trim();
    const remote = /^https?:\/\//i.test(entry);
    return {
      id: normalizeId(remote ? `mcp_${index + 1}` : entry.replace(/\.[^.]+$/, "")) || `mcp_${index + 1}`,
      name: "",
      transport: remote ? "streamable_http" : "package",
      endpoint: remote ? entry : "",
      entry: remote ? "" : entry,
      protocolVersion: "2026-07-28",
      auth: { type: "none", headerName: "", secretRef: "" },
      allowedTools: [],
      deniedTools: [],
      autoRegister: true,
    };
  }
  const source = raw && typeof raw === "object" ? raw : {};
  const auth = source.auth && typeof source.auth === "object" ? source.auth : {};
  const endpoint = String(source.endpoint || source.url || "").trim();
  const entry = String(source.entry || source.command || "").trim();
  return {
    id: normalizeId(source.id || source.name || `mcp_${index + 1}`),
    name: String(source.name || "").trim(),
    transport: normalizeId(source.transport || (endpoint ? "streamable_http" : entry ? "stdio" : "package")),
    endpoint,
    entry,
    args: normalizeStringList(source.args),
    protocolVersion: String(source.protocolVersion || source.protocol_version || "2026-07-28").trim(),
    auth: {
      type: normalizeId(auth.type || "none"),
      headerName: String(auth.headerName || auth.header_name || "").trim(),
      secretRef: String(auth.secretRef || auth.secret_ref || "").trim(),
    },
    allowedTools: normalizeStringList(source.allowedTools || source.allowed_tools),
    deniedTools: normalizeStringList(source.deniedTools || source.denied_tools),
    autoRegister: source.autoRegister !== false && source.auto_register !== false,
  };
}

function normalizeMcpServerList(value = []) {
  const values = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const seen = new Set();
  return values
    .map(normalizeMcpServerDescriptor)
    .filter((descriptor) => descriptor.id && !seen.has(descriptor.id) && seen.add(descriptor.id));
}

function normalizeComponents(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    skills: normalizeStringList(source.skills),
    apps: normalizeStringList(source.apps),
    mcpServers: normalizeMcpServerList(source.mcpServers || source.mcp_servers),
    tools: normalizeStringList(source.tools),
    templates: normalizeStringList(source.templates),
    prompts: normalizeStringList(source.prompts),
  };
}

function normalizePermissions(raw = []) {
  const values = Array.isArray(raw) ? raw : [];
  return values.map((permission) => {
    if (typeof permission === "string") {
      return { id: normalizeId(permission), actions: [], scopes: [], risk: "unspecified" };
    }
    return {
      id: normalizeId(permission.id || permission.name),
      actions: normalizeStringList(permission.actions),
      scopes: normalizeStringList(permission.scopes),
      risk: String(permission.risk || "unspecified").trim().toLowerCase(),
      description: String(permission.description || "").trim(),
    };
  }).filter((permission) => permission.id);
}

function normalizePluginManifest(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const availability = Object.values(PLUGIN_AVAILABILITY).includes(source.availability)
    ? source.availability
    : source.installable
      ? PLUGIN_AVAILABILITY.INSTALLABLE
      : source.installed
        ? PLUGIN_AVAILABILITY.INSTALLED
        : PLUGIN_AVAILABILITY.DISCOVERABLE;
  const publisher = source.publisher && typeof source.publisher === "object"
    ? source.publisher
    : { name: source.publisher || "" };
  const packageSource = source.source && typeof source.source === "object" ? source.source : {};
  const auth = source.auth && typeof source.auth === "object" ? source.auth : {};
  const runtime = source.runtime && typeof source.runtime === "object" ? source.runtime : {};
  return {
    protocolVersion: String(source.protocolVersion || source.protocol_version || PLUGIN_PROTOCOL_VERSION),
    id: normalizeId(source.id || source.name),
    name: String(source.name || source.id || "").trim(),
    version: String(source.version || "0.0.0").trim(),
    channel: String(source.channel || "stable").trim().toLowerCase(),
    description: String(source.description || source.summary || "").trim(),
    category: normalizeId(source.category || "other"),
    availability,
    publisher: {
      name: String(publisher.name || "").trim(),
      verified: Boolean(publisher.verified),
      url: String(publisher.url || "").trim(),
    },
    capabilities: normalizeStringList(source.capabilities).map(normalizeId).filter(Boolean),
    components: normalizeComponents(source.components),
    runtime: {
      type: normalizeId(runtime.type || "native"),
      entry: String(runtime.entry || "").trim(),
      minLambooVersion: String(runtime.minLambooVersion || runtime.min_lamboo_version || "").trim(),
    },
    auth: {
      type: normalizeId(auth.type || "none"),
      required: auth.required !== undefined ? Boolean(auth.required) : normalizeId(auth.type || "none") !== "none",
      configSchema: auth.configSchema && typeof auth.configSchema === "object" ? auth.configSchema : {},
      scopes: normalizeStringList(auth.scopes),
    },
    permissions: normalizePermissions(source.permissions),
    dependencies: normalizeStringList(source.dependencies),
    source: {
      type: normalizeId(packageSource.type || "catalog"),
      packageUrl: String(packageSource.packageUrl || packageSource.package_url || "").trim(),
      integrity: String(packageSource.integrity || "").trim(),
      signature: String(packageSource.signature || "").trim(),
      signatureProvider: String(packageSource.signatureProvider || packageSource.signature_provider || "").trim(),
      commitSha: String(packageSource.commitSha || packageSource.commit_sha || "").trim(),
      exactVersion: String(packageSource.exactVersion || packageSource.exact_version || source.version || "").trim(),
    },
    pricing: normalizePluginPricing(source.pricing || source.commercial || {}),
    install: source.install && typeof source.install === "object" ? source.install : {},
    smokeTest: source.smokeTest && typeof source.smokeTest === "object" ? source.smokeTest : {},
    healthCheck: source.healthCheck && typeof source.healthCheck === "object" ? source.healthCheck : {},
    deliverableTypes: normalizeStringList(source.deliverableTypes || source.deliverable_types),
    docsUrl: String(source.docsUrl || source.docs_url || "").trim(),
  };
}

function validatePluginManifest(raw = {}, options = {}) {
  const manifest = normalizePluginManifest(raw);
  const errors = [];
  const warnings = [];
  if (!manifest.id) errors.push({ code: "PLUGIN_ID_REQUIRED", field: "id" });
  if (!manifest.name) errors.push({ code: "PLUGIN_NAME_REQUIRED", field: "name" });
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.version)) {
    errors.push({ code: "PLUGIN_VERSION_INVALID", field: "version" });
  }
  if (!manifest.publisher.name) errors.push({ code: "PLUGIN_PUBLISHER_REQUIRED", field: "publisher.name" });
  if (!manifest.capabilities.length) errors.push({ code: "PLUGIN_CAPABILITY_REQUIRED", field: "capabilities" });
  if (!PLUGIN_RUNTIME_TYPES.includes(manifest.runtime.type)) {
    errors.push({ code: "PLUGIN_RUNTIME_UNSUPPORTED", field: "runtime.type", value: manifest.runtime.type });
  }
  for (const [index, server] of manifest.components.mcpServers.entries()) {
    const field = `components.mcpServers.${index}`;
    if (!MCP_TRANSPORT_TYPES.includes(server.transport)) {
      errors.push({ code: "PLUGIN_MCP_TRANSPORT_UNSUPPORTED", field: `${field}.transport`, value: server.transport });
    }
    if (server.transport === "streamable_http" && !server.endpoint) {
      errors.push({ code: "PLUGIN_MCP_ENDPOINT_REQUIRED", field: `${field}.endpoint` });
    }
    if (server.transport === "stdio" && !server.entry) {
      errors.push({ code: "PLUGIN_MCP_ENTRY_REQUIRED", field: `${field}.entry` });
    }
    if (server.transport === "stdio") {
      warnings.push({
        code: "PLUGIN_MCP_LOCAL_PROCESS_APPROVAL_REQUIRED",
        field,
        message: "Local MCP processes require native-binary security review and explicit approval before registration.",
      });
    }
  }
  if (manifest.availability === PLUGIN_AVAILABILITY.INSTALLABLE) {
    if (!manifest.publisher.verified) errors.push({ code: "PLUGIN_PUBLISHER_NOT_VERIFIED", field: "publisher.verified" });
    if (!manifest.source.packageUrl) errors.push({ code: "PLUGIN_PACKAGE_URL_REQUIRED", field: "source.packageUrl" });
    if (!manifest.source.integrity.startsWith("sha256-")) errors.push({ code: "PLUGIN_PACKAGE_INTEGRITY_REQUIRED", field: "source.integrity" });
    if (!manifest.source.signature) errors.push({ code: "PLUGIN_PACKAGE_SIGNATURE_REQUIRED", field: "source.signature" });
    if (!Object.keys(manifest.smokeTest).length) errors.push({ code: "PLUGIN_SMOKE_TEST_REQUIRED", field: "smokeTest" });
  }
  if (manifest.source.type === "github_repo" && !/^[a-f0-9]{40}$/i.test(manifest.source.commitSha)) {
    errors.push({ code: "PLUGIN_GITHUB_PIN_REQUIRED", field: "source.commitSha" });
  }
  if (manifest.source.type === "npm_package" && !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.source.exactVersion)) {
    errors.push({ code: "PLUGIN_NPM_PIN_REQUIRED", field: "source.exactVersion" });
  }
  if (manifest.availability === PLUGIN_AVAILABILITY.DISCOVERABLE) {
    warnings.push({
      code: "PLUGIN_CATALOG_ONLY",
      message: "This plugin may be shown for discovery but must not be installed or exposed to the planner.",
    });
  }
  const pricingValidation = validatePluginPricing(manifest.pricing);
  errors.push(...pricingValidation.issues);
  const dangerousPermissions = manifest.permissions
    .map((permission) => permission.id)
    .filter((permission) => HIGH_RISK_PERMISSIONS.includes(permission));
  if (dangerousPermissions.length) {
    warnings.push({ code: "PLUGIN_APPROVAL_REQUIRED", permissions: dangerousPermissions });
  }
  if (options.requireActionLevelPermissions && manifest.permissions.some((permission) => !permission.actions.length)) {
    errors.push({ code: "PLUGIN_ACTION_PERMISSIONS_REQUIRED", field: "permissions.actions" });
  }
  return {
    valid: errors.length === 0,
    manifest,
    errors,
    warnings,
    digest: crypto.createHash("sha256").update(JSON.stringify(manifest)).digest("hex"),
  };
}

function normalizePolicyAction(value = "") {
  return String(value || "").trim().toLowerCase();
}

function normalizePluginPolicyRule(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const effect = ["allow", "deny", "inherit"].includes(String(source.effect || "").toLowerCase())
    ? String(source.effect).toLowerCase()
    : source.enabled === false ? "deny" : source.enabled === true ? "allow" : "inherit";
  const installation = ["allow", "deny", "inherit"].includes(String(source.installation || "").toLowerCase())
    ? String(source.installation).toLowerCase()
    : source.installable === false ? "deny" : source.installable === true ? "allow" : "inherit";
  const approvalMode = ["request", "delegate", "inherit"].includes(String(source.approvalMode || source.approval_mode || "").toLowerCase())
    ? String(source.approvalMode || source.approval_mode).toLowerCase()
    : "inherit";
  return {
    effect,
    installation,
    approvalMode,
    autoInstallLowRisk: typeof source.autoInstallLowRisk === "boolean"
      ? source.autoInstallLowRisk
      : typeof source.auto_install_low_risk === "boolean" ? source.auto_install_low_risk : null,
    allowedActions: normalizeStringList(source.allowedActions || source.allowed_actions).map(normalizePolicyAction),
    deniedActions: normalizeStringList(source.deniedActions || source.denied_actions).map(normalizePolicyAction),
    reason: String(source.reason || "").trim(),
  };
}

function policyRuleForPlugin(policy = {}, pluginId = "") {
  const source = policy && typeof policy === "object" ? policy : {};
  const normalizedId = normalizeId(pluginId);
  const defaults = source.default || source.defaults || {};
  const pluginRule = source.plugins?.[normalizedId] || source.plugins?.[pluginId] || {};
  const directRule = Object.keys(source).some((key) => [
    "effect", "enabled", "installation", "installable", "approvalMode", "approval_mode",
    "autoInstallLowRisk", "auto_install_low_risk", "allowedActions", "allowed_actions",
    "deniedActions", "denied_actions", "reason",
  ].includes(key)) ? source : {};
  return normalizePluginPolicyRule({ ...defaults, ...directRule, ...pluginRule });
}

function intersectActionSets(left = null, right = []) {
  if (!right.length) return left;
  if (left === null) return new Set(right);
  return new Set([...left].filter((action) => right.includes(action)));
}

function resolvePluginPolicy({ pluginId = "", action = "", policies = {}, roles = [], missionPolicy = {} } = {}) {
  const normalizedId = normalizeId(pluginId);
  const normalizedAction = normalizePolicyAction(action);
  const rolePolicies = roles.map((role) => ({
    scope: "role",
    subject: normalizeId(role),
    policy: policies.roles?.[role] || policies.roles?.[normalizeId(role)] || {},
  }));
  const layers = [
    { scope: "system", policy: policies.system || {} },
    { scope: "organization", policy: policies.organization || {} },
    { scope: "workspace", policy: policies.workspace || {} },
    ...rolePolicies,
    { scope: "user", policy: policies.user || {} },
    { scope: "mission", policy: missionPolicy || policies.mission || {} },
  ];
  let denied = false;
  let installDenied = false;
  let explicitlyAllowed = false;
  let approvalMode = "delegate";
  let autoInstallLowRisk = true;
  let allowedActions = null;
  const deniedActions = new Set();
  const trace = [];
  for (const layer of layers) {
    const rule = policyRuleForPlugin(layer.policy, normalizedId);
    if (rule.effect === "deny") denied = true;
    if (rule.effect === "allow") explicitlyAllowed = true;
    if (rule.installation === "deny") installDenied = true;
    if (rule.approvalMode === "request") approvalMode = "request";
    if (rule.autoInstallLowRisk === false) autoInstallLowRisk = false;
    allowedActions = intersectActionSets(allowedActions, rule.allowedActions);
    rule.deniedActions.forEach((item) => deniedActions.add(item));
    trace.push({ scope: layer.scope, subject: layer.subject || "", rule });
  }
  const actionAllowed = !normalizedAction
    || (!deniedActions.has(normalizedAction) && (allowedActions === null || allowedActions.has(normalizedAction)));
  return {
    version: "plugin-policy.v1",
    pluginId: normalizedId,
    action: normalizedAction,
    effect: denied ? "deny" : "allow",
    enabled: !denied,
    installAllowed: !denied && !installDenied,
    actionAllowed: !denied && actionAllowed,
    approvalMode,
    autoInstallLowRisk,
    explicitlyAllowed,
    allowedActions: allowedActions === null ? [] : [...allowedActions],
    deniedActions: [...deniedActions],
    reason: denied
      ? "PLUGIN_DISABLED_BY_POLICY"
      : installDenied ? "PLUGIN_INSTALL_DISABLED_BY_POLICY"
        : !actionAllowed ? "PLUGIN_ACTION_DISABLED_BY_POLICY" : "PLUGIN_POLICY_ALLOWED",
    scopeOrder: PLUGIN_POLICY_SCOPE_ORDER,
    trace,
  };
}

function canTransitionPluginState(from = "", to = "") {
  const current = String(from || "").trim().toLowerCase();
  const next = String(to || "").trim().toLowerCase();
  return Boolean(STATE_TRANSITIONS[current]?.includes(next));
}

function transitionPluginState(record = {}, to = "", evidence = {}) {
  const from = String(record.state || PLUGIN_LIFECYCLE_STATE.NOT_INSTALLED).trim().toLowerCase();
  const next = String(to || "").trim().toLowerCase();
  if (!canTransitionPluginState(from, next)) {
    const error = new Error(`Invalid plugin lifecycle transition: ${from} -> ${next}`);
    error.code = "PLUGIN_STATE_TRANSITION_INVALID";
    error.from = from;
    error.to = next;
    throw error;
  }
  const event = {
    type: `plugin.${next}`,
    pluginId: normalizeId(record.pluginId || record.id),
    from,
    to: next,
    at: new Date().toISOString(),
    evidence,
  };
  return {
    record: {
      ...record,
      state: next,
      updatedAt: event.at,
      lifecycleEvents: [...(record.lifecycleEvents || []), event],
    },
    event,
  };
}

function resolvePluginInstallDecision({ manifest: raw = {}, workspacePolicy = {}, userSettings = {}, state = "" } = {}) {
  const validation = validatePluginManifest(raw, { requireActionLevelPermissions: true });
  const manifest = validation.manifest;
  const currentState = state || (manifest.availability === PLUGIN_AVAILABILITY.INSTALLED
    ? PLUGIN_LIFECYCLE_STATE.AVAILABLE
    : PLUGIN_LIFECYCLE_STATE.NOT_INSTALLED);
  if (manifest.availability === PLUGIN_AVAILABILITY.DISCOVERABLE) {
    return { action: "unavailable", allowed: false, reason: "PLUGIN_HAS_NO_VERIFIED_INSTALL_SOURCE", validation };
  }
  if (!validation.valid) {
    return { action: "blocked", allowed: false, reason: "PLUGIN_MANIFEST_INVALID", validation };
  }
  if ([PLUGIN_LIFECYCLE_STATE.AVAILABLE, PLUGIN_LIFECYCLE_STATE.RUNNING].includes(currentState)) {
    return { action: "use", allowed: true, reason: "PLUGIN_ALREADY_AVAILABLE", validation };
  }
  if (currentState === PLUGIN_LIFECYCLE_STATE.INSTALLED_UNAUTHORIZED) {
    return { action: "connect", allowed: true, reason: "PLUGIN_AUTH_REQUIRED", validation };
  }
  const dangerousPermissions = manifest.permissions
    .map((permission) => permission.id)
    .filter((permission) => HIGH_RISK_PERMISSIONS.includes(permission));
  const approvalMode = String(userSettings.approvalMode || workspacePolicy.approvalMode || "request");
  const autoInstallLowRisk = workspacePolicy.autoInstallLowRisk !== false;
  const mustApprove = dangerousPermissions.length > 0
    || manifest.auth.required
    || !manifest.publisher.verified
    || approvalMode === "request";
  if (!mustApprove && autoInstallLowRisk) {
    return { action: "auto_install", allowed: true, reason: "VERIFIED_LOW_RISK_POLICY", validation };
  }
  return {
    action: "request_approval",
    allowed: true,
    reason: dangerousPermissions.length ? "HIGH_RISK_PERMISSION" : manifest.auth.required ? "AUTHORIZATION_REQUIRED" : "WORKSPACE_APPROVAL_POLICY",
    dangerousPermissions,
    validation,
  };
}

function buildEffectiveCapabilities({ manifest: raw = {}, installation = {}, connection = {}, health = {} } = {}) {
  const manifest = normalizePluginManifest(raw);
  const installed = [
    PLUGIN_LIFECYCLE_STATE.INSTALLED_UNAUTHORIZED,
    PLUGIN_LIFECYCLE_STATE.AVAILABLE,
    PLUGIN_LIFECYCLE_STATE.RUNNING,
    PLUGIN_LIFECYCLE_STATE.DEGRADED,
  ].includes(installation.state);
  const connectionReady = !manifest.auth.required || connection.status === "verified";
  const healthReady = !Object.keys(manifest.healthCheck).length || health.status === "passed";
  const effective = installed
    && connectionReady
    && healthReady
    && [PLUGIN_LIFECYCLE_STATE.AVAILABLE, PLUGIN_LIFECYCLE_STATE.RUNNING].includes(installation.state);
  return manifest.capabilities.map((capability) => ({
    id: capability,
    pluginId: manifest.id,
    provider: manifest.publisher.name,
    effective,
    verified: effective,
    status: effective ? "ready" : !installed ? "not_installed" : !connectionReady ? "needs_auth" : "degraded",
  }));
}

module.exports = {
  PLUGIN_PROTOCOL_VERSION,
  PLUGIN_LIFECYCLE_STATE,
  PLUGIN_AVAILABILITY,
  PLUGIN_RUNTIME_TYPES,
  MCP_TRANSPORT_TYPES,
  PLUGIN_POLICY_SCOPE_ORDER,
  HIGH_RISK_PERMISSIONS,
  STATE_TRANSITIONS,
  normalizePluginManifest,
  normalizeMcpServerDescriptor,
  normalizePluginPolicyRule,
  validatePluginManifest,
  resolvePluginPolicy,
  canTransitionPluginState,
  transitionPluginState,
  resolvePluginInstallDecision,
  buildEffectiveCapabilities,
};
