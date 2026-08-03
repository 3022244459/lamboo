const crypto = require("crypto");
const { EventEmitter } = require("events");

const DEFAULT_TABLE_PREFIX = "lamboo_workflow";

const ENTITY_TABLE_KEYS = {
  users: "users",
  rootControlStates: "root_control_states",
  accountWorkspaces: "account_workspaces",
  subscriptions: "subscriptions",
  billingOrders: "billing_orders",
  adminAuditLogs: "admin_audit_logs",
  channelConfigs: "channel_configs",
  customerServiceConversations: "customer_service_conversations",
  messages: "messages",
  knowledgeBase: "knowledge_base",
  organizationDepartments: "organization_departments",
  organizationRoleTemplates: "organization_role_templates",
  organizationCapabilities: "organization_capabilities",
  organizationRoleCapabilities: "organization_role_capabilities",
  organizationEmployees: "organization_employees",
  organizationAssignments: "organization_assignments",
  organizationEvents: "organization_events",
  executionRuns: "execution_runs",
  executionSlots: "execution_slots",
  workPackages: "work_packages",
  executionEvents: "execution_events",
  artifactRelations: "artifact_relations",
  acceptanceRuns: "acceptance_runs",
  handoffs: "handoffs",
  runtimeInstances: "runtime_instances",
};

const SECRET_FIELD_PATTERN = /(api.?key|access.?token|refresh.?token|auth.?token|bearer.?token|session.?token|callback.?token|device.?token|secret|password|private.?key|client.?secret|authorization|encodingaeskey|aes.?key|^token$|smtp.?password|signing.?key)/i;
const DEFAULT_EXECUTION_HEALTH_THRESHOLDS = Object.freeze({
  heartbeatWarnMs: 120000,
  heartbeatCriticalMs: 300000,
  eventLagWarnMs: 180000,
  eventLagCriticalMs: 600000,
});

function requirePg() {
  try {
    return require("pg");
  } catch (error) {
    const missing = new Error("Workflow Postgres mirror requires the pg package.");
    missing.code = "WORKFLOW_POSTGRES_DRIVER_MISSING";
    missing.cause = error;
    throw missing;
  }
}

function text(value = "", fallback = "") {
  const raw = value === undefined || value === null ? "" : String(value);
  return raw.trim() || fallback;
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function sanitizeSqlIdentifier(value = "", fallback = DEFAULT_TABLE_PREFIX) {
  const cleaned = text(value, fallback)
    .replace(/[^\w]/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

function workflowPostgresDatabaseUrl(env = process.env) {
  return text(
    env.WORKFLOW_DATABASE_URL
      || env.WORKFLOW_POSTGRES_URL
      || env.CUSTOMER_SERVICE_DATABASE_URL
      || env.DATABASE_URL,
  );
}

function workflowPostgresMode(env = process.env) {
  const explicit = text(env.WORKFLOW_POSTGRES_SYNC || env.WORKFLOW_POSTGRES_STORAGE).toLowerCase();
  if (["0", "false", "off", "file", "disabled"].includes(explicit)) return "off";
  if (["1", "true", "postgres", "on", "mirror"].includes(explicit)) return "postgres";
  return workflowPostgresDatabaseUrl(env) ? "postgres" : "off";
}

function workflowPostgresTableNames(env = process.env) {
  const prefix = sanitizeSqlIdentifier(env.WORKFLOW_POSTGRES_TABLE_PREFIX || DEFAULT_TABLE_PREFIX);
  return Object.fromEntries(Object.entries(ENTITY_TABLE_KEYS).map(([key, suffix]) => [key, `${prefix}_${suffix}`]));
}

function workflowPostgresNotificationChannel(env = process.env) {
  const prefix = sanitizeSqlIdentifier(env.WORKFLOW_POSTGRES_TABLE_PREFIX || DEFAULT_TABLE_PREFIX);
  return sanitizeSqlIdentifier(`${prefix}_runtime_events`).slice(0, 63);
}

function executionHealthThresholds(input = {}, env = process.env) {
  const source = input && typeof input === "object" ? input : {};
  const bounded = (value, fallback) => Math.max(1000, Math.min(24 * 60 * 60 * 1000, number(value, fallback)));
  const heartbeatWarnMs = bounded(source.heartbeatWarnMs ?? env.WORKFLOW_HEARTBEAT_WARN_MS, DEFAULT_EXECUTION_HEALTH_THRESHOLDS.heartbeatWarnMs);
  const heartbeatCriticalMs = Math.max(
    heartbeatWarnMs,
    bounded(source.heartbeatCriticalMs ?? env.WORKFLOW_HEARTBEAT_CRITICAL_MS, DEFAULT_EXECUTION_HEALTH_THRESHOLDS.heartbeatCriticalMs),
  );
  const eventLagWarnMs = bounded(source.eventLagWarnMs ?? env.WORKFLOW_EVENT_LAG_WARN_MS, DEFAULT_EXECUTION_HEALTH_THRESHOLDS.eventLagWarnMs);
  const eventLagCriticalMs = Math.max(
    eventLagWarnMs,
    bounded(source.eventLagCriticalMs ?? env.WORKFLOW_EVENT_LAG_CRITICAL_MS, DEFAULT_EXECUTION_HEALTH_THRESHOLDS.eventLagCriticalMs),
  );
  return { heartbeatWarnMs, heartbeatCriticalMs, eventLagWarnMs, eventLagCriticalMs };
}

function buildExecutionHealthResult(metrics = {}, options = {}) {
  const thresholds = executionHealthThresholds(options.thresholds || {}, options.env || process.env);
  const normalized = {
    activeCount: Math.max(0, number(metrics.activeCount)),
    recoverableCount: Math.max(0, number(metrics.recoverableCount)),
    heartbeatWarnCount: Math.max(0, number(metrics.heartbeatWarnCount)),
    heartbeatCriticalCount: Math.max(0, number(metrics.heartbeatCriticalCount)),
    eventLagWarnCount: Math.max(0, number(metrics.eventLagWarnCount)),
    eventLagCriticalCount: Math.max(0, number(metrics.eventLagCriticalCount)),
    oldestHeartbeatAgeMs: Math.max(0, Math.round(number(metrics.oldestHeartbeatAgeMs))),
    oldestEventLagMs: Math.max(0, Math.round(number(metrics.oldestEventLagMs))),
  };
  const alerts = [];
  if (normalized.recoverableCount) {
    alerts.push({
      code: "WORKFLOW_EXECUTION_LEASE_EXPIRED",
      severity: normalized.heartbeatCriticalCount ? "critical" : "warning",
      count: normalized.recoverableCount,
      message: `${normalized.recoverableCount} execution lease(s) are eligible for recovery.`,
    });
  }
  if (normalized.heartbeatWarnCount) {
    alerts.push({
      code: "WORKFLOW_EXECUTION_HEARTBEAT_STALE",
      severity: normalized.heartbeatCriticalCount ? "critical" : "warning",
      count: normalized.heartbeatCriticalCount || normalized.heartbeatWarnCount,
      ageMs: normalized.oldestHeartbeatAgeMs,
      message: "One or more active executions have stale heartbeats.",
    });
  }
  if (normalized.eventLagWarnCount) {
    alerts.push({
      code: "WORKFLOW_EXECUTION_EVENT_LAG",
      severity: normalized.eventLagCriticalCount ? "critical" : "warning",
      count: normalized.eventLagCriticalCount || normalized.eventLagWarnCount,
      ageMs: normalized.oldestEventLagMs,
      message: "One or more active executions have not emitted a durable transition recently.",
    });
  }
  const status = alerts.some((alert) => alert.severity === "critical")
    ? "critical"
    : alerts.length
      ? "degraded"
      : "healthy";
  return {
    ok: true,
    status,
    observedAt: new Date(options.nowMs || Date.now()).toISOString(),
    accountScoped: Boolean(options.accountId),
    metrics: normalized,
    thresholds,
    alerts,
  };
}

function workflowPostgresSchemaStatements(tables = workflowPostgresTableNames()) {
  const constraintName = (table, suffix) => sanitizeSqlIdentifier(`${table}_${suffix}`).slice(0, 63);
  const addExecutionForeignKey = (table, suffix) => {
    const name = constraintName(table, suffix);
    return `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='${name}') THEN
        ALTER TABLE ${table} ADD CONSTRAINT ${name}
        FOREIGN KEY (account_id, execution_id)
        REFERENCES ${tables.executionRuns} (account_id, execution_id)
        ON DELETE CASCADE NOT VALID;
      END IF;
    END $$`;
  };
  return [
    `CREATE TABLE IF NOT EXISTS ${tables.users} (
      account_id TEXT PRIMARY KEY,
      email_hash TEXT NOT NULL DEFAULT '',
      email_masked TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      workspace_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.rootControlStates} (
      scope_key TEXT PRIMARY KEY,
      revision BIGINT NOT NULL DEFAULT 1,
      content_hash TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      source_instance_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.accountWorkspaces} (
      account_id TEXT PRIMARY KEY,
      revision BIGINT NOT NULL DEFAULT 1,
      content_hash TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      source_instance_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.subscriptions} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      monthly_tokens BIGINT NOT NULL DEFAULT 0,
      seats INTEGER NOT NULL DEFAULT 1,
      cycle_start TIMESTAMPTZ,
      cycle_end TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.billingOrders} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      amount_cny NUMERIC(12, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'cny',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      source TEXT NOT NULL DEFAULT '',
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.adminAuditLogs} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.channelConfigs} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      store_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.customerServiceConversations} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      store_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      customer_id TEXT NOT NULL DEFAULT '',
      external_conversation_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      ai_mode TEXT NOT NULL DEFAULT '',
      assignee_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.messages} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      store_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      sender_type TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.knowledgeBase} (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT '',
      category_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ,
      data JSONB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationDepartments} (
      account_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      charter TEXT NOT NULL DEFAULT '',
      zone TEXT NOT NULL DEFAULT '',
      display_order INTEGER NOT NULL DEFAULT 0,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, department_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationRoleTemplates} (
      account_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      specialization TEXT NOT NULL DEFAULT '',
      execution_protocol TEXT NOT NULL DEFAULT 'universal-agent.v1',
      concurrency_limit INTEGER NOT NULL DEFAULT 1,
      cost_factor NUMERIC(8, 3) NOT NULL DEFAULT 1,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, role_id),
      FOREIGN KEY (account_id, department_id) REFERENCES ${tables.organizationDepartments} (account_id, department_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationCapabilities} (
      account_id TEXT NOT NULL,
      capability_id TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'specialist',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, capability_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationRoleCapabilities} (
      account_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      capability_id TEXT NOT NULL,
      weight INTEGER NOT NULL DEFAULT 100,
      required BOOLEAN NOT NULL DEFAULT TRUE,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, role_id, capability_id),
      FOREIGN KEY (account_id, role_id) REFERENCES ${tables.organizationRoleTemplates} (account_id, role_id) ON DELETE CASCADE,
      FOREIGN KEY (account_id, capability_id) REFERENCES ${tables.organizationCapabilities} (account_id, capability_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationEmployees} (
      account_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'idle',
      concurrency_limit INTEGER NOT NULL DEFAULT 1,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, employee_id),
      FOREIGN KEY (account_id, role_id) REFERENCES ${tables.organizationRoleTemplates} (account_id, role_id) ON DELETE RESTRICT,
      FOREIGN KEY (account_id, department_id) REFERENCES ${tables.organizationDepartments} (account_id, department_id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationAssignments} (
      account_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      mission_id TEXT NOT NULL DEFAULT '',
      work_package_id TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      started_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, assignment_id),
      FOREIGN KEY (account_id, employee_id) REFERENCES ${tables.organizationEmployees} (account_id, employee_id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.organizationEvents} (
      account_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL DEFAULT '',
      mission_id TEXT NOT NULL DEFAULT '',
      work_package_id TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL DEFAULT '',
      department_id TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, event_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.executionRuns} (
      account_id TEXT NOT NULL,
      execution_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      graph_version TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued',
      revision BIGINT NOT NULL DEFAULT 0,
      lease_owner TEXT NOT NULL DEFAULT '',
      lease_token TEXT NOT NULL DEFAULT '',
      lease_expires_at TIMESTAMPTZ,
      heartbeat_at TIMESTAMPTZ,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      state JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, execution_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.executionSlots} (
      slot_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      mission_id TEXT NOT NULL DEFAULT '',
      work_package_id TEXT NOT NULL DEFAULT '',
      lease_owner TEXT NOT NULL,
      lease_token TEXT NOT NULL,
      lease_expires_at TIMESTAMPTZ NOT NULL,
      heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.workPackages} (
      account_id TEXT NOT NULL,
      execution_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      work_package_id TEXT NOT NULL,
      stage_key TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0,
      assignee_id TEXT NOT NULL DEFAULT '',
      artifact_id TEXT NOT NULL DEFAULT '',
      depends_on JSONB NOT NULL DEFAULT '[]'::jsonb,
      acceptance JSONB,
      error JSONB,
      started_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, execution_id, work_package_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.executionEvents} (
      event_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      execution_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      sequence BIGINT NOT NULL,
      event_type TEXT NOT NULL,
      work_package_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (account_id, execution_id, sequence)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.artifactRelations} (
      account_id TEXT NOT NULL,
      relation_id TEXT NOT NULL,
      execution_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      work_package_id TEXT NOT NULL,
      artifact_id TEXT NOT NULL,
      artifact_type TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL DEFAULT '',
      checksum TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, relation_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.acceptanceRuns} (
      account_id TEXT NOT NULL,
      acceptance_id TEXT NOT NULL,
      execution_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      work_package_id TEXT NOT NULL,
      attempt INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '',
      passed BOOLEAN NOT NULL DEFAULT FALSE,
      score INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, acceptance_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.handoffs} (
      account_id TEXT NOT NULL,
      handoff_id TEXT NOT NULL,
      execution_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      from_work_package_id TEXT NOT NULL,
      to_work_package_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (account_id, handoff_id)
    )`,
    `CREATE TABLE IF NOT EXISTS ${tables.runtimeInstances} (
      instance_id TEXT PRIMARY KEY,
      role TEXT NOT NULL DEFAULT 'replica',
      hostname TEXT NOT NULL DEFAULT '',
      process_id INTEGER NOT NULL DEFAULT 0,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      draining BOOLEAN NOT NULL DEFAULT FALSE,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    )`,
    `ALTER TABLE ${tables.channelConfigs} ADD COLUMN IF NOT EXISTS account_id TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE ${tables.customerServiceConversations} ADD COLUMN IF NOT EXISTS account_id TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE ${tables.messages} ADD COLUMN IF NOT EXISTS account_id TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE ${tables.knowledgeBase} ADD COLUMN IF NOT EXISTS account_id TEXT NOT NULL DEFAULT ''`,
    `CREATE INDEX IF NOT EXISTS ${tables.users}_status_idx ON ${tables.users} (status)`,
    `CREATE INDEX IF NOT EXISTS ${tables.accountWorkspaces}_updated_idx ON ${tables.accountWorkspaces} (updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.subscriptions}_account_idx ON ${tables.subscriptions} (account_id, plan)`,
    `CREATE INDEX IF NOT EXISTS ${tables.billingOrders}_account_idx ON ${tables.billingOrders} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.adminAuditLogs}_account_idx ON ${tables.adminAuditLogs} (account_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.channelConfigs}_account_idx ON ${tables.channelConfigs} (account_id, platform, store_id)`,
    `CREATE INDEX IF NOT EXISTS ${tables.customerServiceConversations}_account_idx ON ${tables.customerServiceConversations} (account_id, store_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.messages}_account_idx ON ${tables.messages} (account_id, conversation_id, created_at ASC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.knowledgeBase}_account_idx ON ${tables.knowledgeBase} (account_id, source, kind, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.organizationRoleTemplates}_department_idx ON ${tables.organizationRoleTemplates} (account_id, department_id, enabled)`,
    `CREATE INDEX IF NOT EXISTS ${tables.organizationEmployees}_pool_idx ON ${tables.organizationEmployees} (account_id, department_id, role_id, enabled, status)`,
    `CREATE INDEX IF NOT EXISTS ${tables.organizationAssignments}_mission_idx ON ${tables.organizationAssignments} (account_id, mission_id, status, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.organizationEvents}_mission_idx ON ${tables.organizationEvents} (account_id, mission_id, occurred_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.executionRuns}_recover_idx ON ${tables.executionRuns} (status, lease_expires_at, updated_at)`,
    `CREATE INDEX IF NOT EXISTS ${tables.executionRuns}_mission_idx ON ${tables.executionRuns} (account_id, mission_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.executionSlots}_account_idx ON ${tables.executionSlots} (account_id, lease_expires_at)`,
    `CREATE INDEX IF NOT EXISTS ${tables.executionSlots}_expiry_idx ON ${tables.executionSlots} (lease_expires_at)`,
    `CREATE INDEX IF NOT EXISTS ${tables.workPackages}_mission_idx ON ${tables.workPackages} (account_id, mission_id, status, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.executionEvents}_stream_idx ON ${tables.executionEvents} (account_id, execution_id, sequence ASC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.artifactRelations}_package_idx ON ${tables.artifactRelations} (account_id, execution_id, work_package_id)`,
    `CREATE INDEX IF NOT EXISTS ${tables.acceptanceRuns}_package_idx ON ${tables.acceptanceRuns} (account_id, execution_id, work_package_id, attempt DESC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.handoffs}_execution_idx ON ${tables.handoffs} (account_id, execution_id, created_at ASC)`,
    `CREATE INDEX IF NOT EXISTS ${tables.runtimeInstances}_heartbeat_idx ON ${tables.runtimeInstances} (heartbeat_at DESC, draining)`,
    addExecutionForeignKey(tables.workPackages, "execution_fk"),
    addExecutionForeignKey(tables.executionEvents, "execution_fk"),
    addExecutionForeignKey(tables.artifactRelations, "execution_fk"),
    addExecutionForeignKey(tables.acceptanceRuns, "execution_fk"),
    addExecutionForeignKey(tables.handoffs, "execution_fk"),
  ];
}

function normalizeExecutionIdentity(input = {}) {
  const accountId = text(input.accountId);
  const missionId = text(input.missionId);
  const executionId = text(input.executionId || (missionId ? `execution_${missionId}` : ""));
  if (!accountId || !missionId || !executionId) {
    const error = new Error("Execution journal requires accountId, missionId, and executionId.");
    error.code = "WORKFLOW_EXECUTION_IDENTITY_REQUIRED";
    throw error;
  }
  return { accountId, missionId, executionId };
}

function normalizeExecutionSlotIdentity(input = {}) {
  const accountId = text(input.accountId);
  const slotId = text(input.slotId);
  const ownerId = text(input.ownerId);
  if (!accountId || !slotId || !ownerId) {
    const error = new Error("Distributed execution slot requires accountId, slotId, and ownerId.");
    error.code = "WORKFLOW_EXECUTION_SLOT_IDENTITY_REQUIRED";
    throw error;
  }
  return {
    accountId,
    slotId,
    ownerId,
    missionId: text(input.missionId),
    workPackageId: text(input.workPackageId),
  };
}

function normalizeExecutionTransition(input = {}) {
  const identity = normalizeExecutionIdentity(input);
  const workPackage = input.workPackage && typeof input.workPackage === "object" ? input.workPackage : {};
  const run = input.run && typeof input.run === "object" ? input.run : {};
  const artifact = input.artifact || input.details?.artifact || run.artifact || null;
  const acceptance = input.acceptanceReport || input.details?.acceptanceReport || run.acceptanceReport || null;
  const workPackageId = text(input.workPackageId || workPackage.id || run.workPackageId);
  const status = text(input.status || run.status || "queued");
  const eventType = text(input.eventType || (workPackageId ? `work_package.${status}` : `execution.${status}`));
  const artifactId = text(artifact?.id || artifact?.artifactId);
  return {
    ...identity,
    leaseToken: text(input.leaseToken),
    graphVersion: text(input.graphVersion),
    eventType,
    workPackageId,
    stageKey: text(input.stageKey || workPackage.stageKey || run.stageKey),
    status,
    attempts: Math.max(0, number(input.attempts ?? run.attempts, 0)),
    assigneeId: text(input.assigneeId || input.assignment?.agentInstanceId || input.assignment?.employeeId),
    dependsOn: Array.isArray(input.dependsOn || workPackage.dependsOn) ? cloneJson(input.dependsOn || workPackage.dependsOn) : [],
    artifactId,
    artifact: artifact ? safeData(artifact) : null,
    acceptance: acceptance ? safeData(acceptance) : null,
    error: input.error || input.details?.error || run.error ? safeData(input.error || input.details?.error || run.error) : null,
    startedAt: isoOrNull(input.startedAt || run.startedAt),
    endedAt: isoOrNull(input.endedAt || run.endedAt),
    payload: safeData(input.payload || input.details || {}),
    fromWorkPackageId: text(input.fromWorkPackageId),
    toWorkPackageId: text(input.toWorkPackageId),
    createdAt: isoOrNull(input.createdAt) || new Date().toISOString(),
  };
}

function stableHash(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function stableId(prefix, parts = []) {
  const material = parts.map((part) => text(part)).filter(Boolean).join("|");
  return `${prefix}_${stableHash(material || prefix).slice(0, 20)}`;
}

function isoOrNull(value = "") {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function maskEmail(email = "") {
  const raw = text(email).toLowerCase();
  if (!raw.includes("@")) return "";
  const [name, domain] = raw.split("@");
  const visible = name.length <= 2 ? `${name[0] || ""}*` : `${name.slice(0, 2)}***${name.slice(-1)}`;
  return `${visible}@${domain}`;
}

function cloneJson(value) {
  if (value === undefined) return {};
  return JSON.parse(JSON.stringify(value));
}

function redactSecretsDeep(value) {
  if (Array.isArray(value)) return value.map((item) => redactSecretsDeep(item));
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_FIELD_PATTERN.test(key)) {
      result[key] = child ? "[secret-ref]" : child;
    } else {
      result[key] = redactSecretsDeep(child);
    }
  }
  return result;
}

function safeData(value) {
  return redactSecretsDeep(cloneJson(value || {}));
}

function workflowWorkspaceContentHash(value = {}) {
  return stableHash(JSON.stringify(safeData(value)));
}

function createWorkflowExecutionMemoryJournal(options = {}) {
  const clock = typeof options.clock === "function" ? options.clock : () => Date.now();
  const executions = new Map();
  const executionSlots = new Map();
  const workPackages = new Map();
  const events = new Map();
  const artifacts = new Map();
  const acceptanceRuns = new Map();
  const handoffs = new Map();
  const notificationBus = options.notificationBus instanceof EventEmitter ? options.notificationBus : new EventEmitter();
  const executionKey = ({ accountId, executionId }) => `${accountId}\u0000${executionId}`;
  const childKey = (identity, childId) => `${executionKey(identity)}\u0000${childId}`;
  const nowMs = () => {
    const value = clock();
    const parsed = value instanceof Date ? value.getTime() : Number(value);
    return Number.isFinite(parsed) ? parsed : Date.now();
  };
  const iso = (value = nowMs()) => new Date(value).toISOString();
  const copy = (value) => value ? cloneJson(value) : null;

  function removeExpiredExecutionSlots(timestamp = nowMs()) {
    let removed = 0;
    for (const [slotId, slot] of executionSlots.entries()) {
      if (slot.leaseExpiresAt > timestamp) continue;
      executionSlots.delete(slotId);
      removed += 1;
    }
    return removed;
  }

  async function acquireExecutionSlot(input = {}) {
    const identity = normalizeExecutionSlotIdentity(input);
    const timestamp = nowMs();
    removeExpiredExecutionSlots(timestamp);
    const globalLimit = Math.max(1, Math.min(128, Math.floor(number(input.globalLimit, 4))));
    const accountLimit = Math.max(1, Math.min(globalLimit, Math.floor(number(input.accountLimit, 2))));
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    const current = executionSlots.get(identity.slotId);
    if (current && current.ownerId !== identity.ownerId && current.leaseExpiresAt > timestamp) {
      return { ok: true, enabled: true, acquired: false, ...identity, conflict: "slot_owned_by_other_runtime" };
    }
    const active = [...executionSlots.values()];
    const activeExcludingCurrent = current ? active.filter((slot) => slot.slotId !== identity.slotId) : active;
    const globalActiveCount = activeExcludingCurrent.length;
    const accountActiveCount = activeExcludingCurrent.filter((slot) => slot.accountId === identity.accountId).length;
    if (globalActiveCount >= globalLimit || accountActiveCount >= accountLimit) {
      return {
        ok: true,
        enabled: true,
        acquired: false,
        ...identity,
        globalLimit,
        accountLimit,
        globalActiveCount,
        accountActiveCount,
      };
    }
    const leaseToken = text(input.leaseToken || crypto.randomUUID());
    const row = {
      ...identity,
      leaseToken,
      leaseExpiresAt: timestamp + ttlMs,
      heartbeatAt: iso(timestamp),
      acquiredAt: current?.acquiredAt || iso(timestamp),
      updatedAt: iso(timestamp),
      data: safeData(input.data || {}),
    };
    executionSlots.set(identity.slotId, row);
    return {
      ok: true,
      enabled: true,
      acquired: true,
      ...identity,
      leaseToken,
      ttlMs,
      globalLimit,
      accountLimit,
      globalActiveCount: globalActiveCount + 1,
      accountActiveCount: accountActiveCount + 1,
      row: copy(row),
    };
  }

  async function heartbeatExecutionSlot(input = {}) {
    const identity = normalizeExecutionSlotIdentity(input);
    const slot = executionSlots.get(identity.slotId);
    const timestamp = nowMs();
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    if (!slot || slot.leaseToken !== text(input.leaseToken) || slot.leaseExpiresAt <= timestamp) {
      return { ok: true, enabled: true, renewed: false, ...identity };
    }
    slot.heartbeatAt = iso(timestamp);
    slot.leaseExpiresAt = timestamp + ttlMs;
    slot.updatedAt = iso(timestamp);
    return { ok: true, enabled: true, renewed: true, ...identity, row: copy(slot) };
  }

  async function releaseExecutionSlot(input = {}) {
    const identity = normalizeExecutionSlotIdentity(input);
    const slot = executionSlots.get(identity.slotId);
    if (!slot || (text(input.leaseToken) && slot.leaseToken !== text(input.leaseToken))) {
      return { ok: true, enabled: true, released: false, ...identity };
    }
    executionSlots.delete(identity.slotId);
    return { ok: true, enabled: true, released: true, ...identity };
  }

  async function executionSlotHealth(input = {}) {
    const timestamp = nowMs();
    const expiredCount = [...executionSlots.values()].filter((slot) => slot.leaseExpiresAt <= timestamp).length;
    removeExpiredExecutionSlots(timestamp);
    const active = [...executionSlots.values()];
    const accountId = text(input.accountId);
    const scoped = accountId ? active.filter((slot) => slot.accountId === accountId) : active;
    return {
      ok: true,
      enabled: true,
      mode: "memory",
      activeCount: scoped.length,
      globalActiveCount: active.length,
      expiredReclaimedCount: expiredCount,
      activeByAccount: Object.fromEntries([...new Set(active.map((slot) => slot.accountId))].sort().map((id) => [
        id,
        active.filter((slot) => slot.accountId === id).length,
      ])),
    };
  }

  async function acquireExecutionLease(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    const ownerId = text(input.ownerId);
    if (!ownerId) {
      const error = new Error("Execution lease requires ownerId.");
      error.code = "WORKFLOW_EXECUTION_LEASE_OWNER_REQUIRED";
      throw error;
    }
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    const leaseToken = text(input.leaseToken || crypto.randomUUID());
    const key = executionKey(identity);
    const current = executions.get(key);
    const timestamp = nowMs();
    const heldByOther = current && current.leaseExpiresAt > timestamp && current.leaseOwner && current.leaseOwner !== ownerId;
    if ((current && ["completed", "cancelled"].includes(current.status)) || heldByOther) {
      return { ok: true, enabled: true, acquired: false, ...identity, current: copy(current) };
    }
    const row = {
      ...(current || {}),
      ...identity,
      graphVersion: text(input.graphVersion || current?.graphVersion),
      status: "running",
      revision: number(current?.revision, 0),
      leaseOwner: ownerId,
      leaseToken,
      leaseExpiresAt: timestamp + ttlMs,
      heartbeatAt: iso(timestamp),
      startedAt: current?.startedAt || iso(timestamp),
      completedAt: current?.completedAt || null,
      updatedAt: iso(timestamp),
      state: { ...(current?.state || {}), ...safeData(input.state || {}) },
    };
    executions.set(key, row);
    return { ok: true, enabled: true, acquired: true, ...identity, ownerId, leaseToken, ttlMs, row: copy(row) };
  }

  async function heartbeatExecutionLease(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    const row = executions.get(executionKey(identity));
    const timestamp = nowMs();
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    if (!row || row.status !== "running" || row.leaseToken !== text(input.leaseToken) || row.leaseExpiresAt <= timestamp) {
      return { ok: true, enabled: true, renewed: false, ...identity, row: null };
    }
    row.heartbeatAt = iso(timestamp);
    row.leaseExpiresAt = timestamp + ttlMs;
    row.updatedAt = iso(timestamp);
    return { ok: true, enabled: true, renewed: true, ...identity, row: copy(row) };
  }

  async function appendExecutionTransition(input = {}) {
    const transition = normalizeExecutionTransition(input);
    const execution = executions.get(executionKey(transition));
    const timestamp = nowMs();
    if (!execution || execution.status !== "running" || execution.leaseToken !== transition.leaseToken || execution.leaseExpiresAt <= timestamp) {
      const error = new Error("Execution transition rejected because the journal lease is missing or expired.");
      error.code = "WORKFLOW_EXECUTION_LEASE_LOST";
      throw error;
    }
    execution.revision += 1;
    execution.heartbeatAt = iso(timestamp);
    execution.updatedAt = iso(timestamp);
    execution.state = { ...(execution.state || {}), lastEventType: transition.eventType, lastWorkPackageId: transition.workPackageId, lastStatus: transition.status };
    const sequence = execution.revision;
    const eventId = stableId("execution_event", [transition.accountId, transition.executionId, sequence]);
    events.set(childKey(transition, eventId), { eventId, sequence, ...transition });
    if (transition.workPackageId) {
      workPackages.set(childKey(transition, transition.workPackageId), {
        accountId: transition.accountId,
        executionId: transition.executionId,
        missionId: transition.missionId,
        workPackageId: transition.workPackageId,
        stageKey: transition.stageKey,
        status: transition.status,
        attempts: transition.attempts,
        assigneeId: transition.assigneeId,
        artifactId: transition.artifactId,
        dependsOn: transition.dependsOn,
        acceptance: transition.acceptance,
        error: transition.error,
        startedAt: transition.startedAt,
        endedAt: transition.endedAt,
        updatedAt: iso(timestamp),
        data: safeData({ run: input.run || {}, workPackage: input.workPackage || {}, payload: transition.payload, artifact: transition.artifact }),
      });
    }
    if (transition.artifactId && transition.workPackageId) {
      const relationId = stableId("artifact_relation", [transition.accountId, transition.executionId, transition.workPackageId, transition.artifactId]);
      artifacts.set(childKey(transition, relationId), { relationId, ...transition, data: transition.artifact });
    }
    if (transition.acceptance && transition.workPackageId) {
      const acceptanceId = stableId("acceptance", [transition.accountId, transition.executionId, transition.workPackageId, transition.attempts, transition.acceptance.generatedAt || transition.createdAt]);
      acceptanceRuns.set(childKey(transition, acceptanceId), { acceptanceId, ...transition, data: transition.acceptance });
    }
    if (transition.fromWorkPackageId && transition.toWorkPackageId) {
      const handoffId = stableId("handoff", [transition.accountId, transition.executionId, transition.fromWorkPackageId, transition.toWorkPackageId]);
      handoffs.set(childKey(transition, handoffId), { handoffId, ...transition, data: transition.payload });
    }
    return { ok: true, enabled: true, sequence, eventId, transition };
  }

  async function completeExecutionLease(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    const row = executions.get(executionKey(identity));
    const leaseToken = text(input.leaseToken);
    if (!row || (leaseToken && row.leaseToken !== leaseToken)) return { ok: true, enabled: true, completed: false, ...identity, row: null };
    const status = ["completed", "blocked", "failed", "cancelled"].includes(text(input.status)) ? text(input.status) : "completed";
    row.status = status;
    row.leaseOwner = "";
    row.leaseToken = "";
    row.leaseExpiresAt = null;
    row.heartbeatAt = iso();
    row.updatedAt = iso();
    if (status === "completed") row.completedAt = iso();
    row.state = { ...(row.state || {}), ...safeData(input.state || {}) };
    return { ok: true, enabled: true, completed: true, ...identity, row: copy(row) };
  }

  async function loadExecutionProjection(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    const matches = (row) => row.accountId === identity.accountId && row.executionId === identity.executionId;
    return {
      ok: true,
      enabled: true,
      ...identity,
      execution: copy(executions.get(executionKey(identity))),
      workPackages: [...workPackages.values()].filter(matches).map(cloneJson),
      events: [...events.values()].filter(matches).sort((a, b) => number(a.sequence) - number(b.sequence)).map(cloneJson),
      artifacts: [...artifacts.values()].filter(matches).map(cloneJson),
      acceptanceRuns: [...acceptanceRuns.values()].filter(matches).map(cloneJson),
      handoffs: [...handoffs.values()].filter(matches).map(cloneJson),
    };
  }

  async function listRecoverableExecutions(input = {}) {
    const timestamp = nowMs();
    const accountId = text(input.accountId);
    const rows = [...executions.values()]
      .filter((row) => ["running", "resuming"].includes(row.status))
      .filter((row) => !row.leaseExpiresAt || row.leaseExpiresAt <= timestamp)
      .filter((row) => !accountId || row.accountId === accountId)
      .sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)))
      .slice(0, 100)
      .map(copy);
    return { ok: true, enabled: true, executions: rows };
  }

  async function executionHealth(input = {}) {
    const timestamp = nowMs();
    const accountId = text(input.accountId);
    const thresholds = executionHealthThresholds(input.thresholds || {}, input.env || {});
    const active = [...executions.values()]
      .filter((row) => ["running", "resuming"].includes(row.status))
      .filter((row) => !accountId || row.accountId === accountId);
    const eventRows = [...events.values()];
    const ages = active.map((row) => {
      const heartbeatAt = Date.parse(row.heartbeatAt || row.updatedAt || row.startedAt || "");
      const matchingEvents = eventRows.filter((event) => event.accountId === row.accountId && event.executionId === row.executionId);
      const eventAt = Math.max(0, ...matchingEvents.map((event) => Date.parse(event.createdAt || "")).filter((value) => Number.isFinite(value) && value <= timestamp));
      const fallbackAt = Date.parse(row.updatedAt || row.startedAt || "");
      return {
        expired: !row.leaseExpiresAt || row.leaseExpiresAt <= timestamp,
        heartbeatAgeMs: Math.max(0, timestamp - (Number.isFinite(heartbeatAt) ? heartbeatAt : timestamp)),
        eventLagMs: Math.max(0, timestamp - (eventAt || (Number.isFinite(fallbackAt) ? fallbackAt : timestamp))),
      };
    });
    return {
      enabled: true,
      mode: "memory",
      ...buildExecutionHealthResult({
        activeCount: active.length,
        recoverableCount: ages.filter((item) => item.expired).length,
        heartbeatWarnCount: ages.filter((item) => item.heartbeatAgeMs >= thresholds.heartbeatWarnMs).length,
        heartbeatCriticalCount: ages.filter((item) => item.heartbeatAgeMs >= thresholds.heartbeatCriticalMs).length,
        eventLagWarnCount: ages.filter((item) => item.eventLagMs >= thresholds.eventLagWarnMs).length,
        eventLagCriticalCount: ages.filter((item) => item.eventLagMs >= thresholds.eventLagCriticalMs).length,
        oldestHeartbeatAgeMs: Math.max(0, ...ages.map((item) => item.heartbeatAgeMs)),
        oldestEventLagMs: Math.max(0, ...ages.map((item) => item.eventLagMs)),
      }, { accountId, thresholds, nowMs: timestamp, env: input.env || {} }),
    };
  }

  async function publishWorkspaceUpdate(input = {}) {
    const accountId = text(input.accountId);
    if (!accountId) {
      const error = new Error("Workspace notification requires accountId.");
      error.code = "WORKFLOW_NOTIFICATION_ACCOUNT_REQUIRED";
      throw error;
    }
    const event = {
      kind: "workspace.updated",
      accountId,
      revision: text(input.revision),
      reason: text(input.reason),
      sourceInstanceId: text(input.sourceInstanceId),
      publishedAt: iso(),
    };
    queueMicrotask(() => notificationBus.emit("workspace.updated", copy(event)));
    return { ok: true, enabled: true, published: true, event };
  }

  async function subscribeWorkspaceUpdates(handler) {
    if (typeof handler !== "function") throw new TypeError("Workspace notification subscriber must be a function.");
    notificationBus.on("workspace.updated", handler);
    let active = true;
    return async () => {
      if (!active) return;
      active = false;
      notificationBus.off("workspace.updated", handler);
    };
  }

  return {
    enabled: true,
    mode: "memory",
    acquireExecutionSlot,
    heartbeatExecutionSlot,
    releaseExecutionSlot,
    executionSlotHealth,
    acquireExecutionLease,
    heartbeatExecutionLease,
    appendExecutionTransition,
    completeExecutionLease,
    loadExecutionProjection,
    listRecoverableExecutions,
    executionHealth,
    publishWorkspaceUpdate,
    subscribeWorkspaceUpdates,
    async health() {
      return {
        ok: true,
        enabled: true,
        mode: "memory",
        counts: { executions: executions.size, executionSlots: executionSlots.size, workPackages: workPackages.size, events: events.size },
        executions: await executionHealth(),
        executionSlots: await executionSlotHealth(),
      };
    },
    async close() {},
  };
}

function pushUnique(map, row) {
  if (!row?.id && !row?.accountId) return;
  const key = row.id || row.accountId;
  map.set(key, row);
}

function scopedEntityId(prefix, accountId, sourceId) {
  return stableId(prefix, [text(accountId, "unscoped"), text(sourceId, "unknown")]);
}

function extractSingleWorkflowPostgresSnapshot(data = {}, options = {}) {
  const rows = {
    users: [],
    accountWorkspaces: [],
    subscriptions: [],
    billingOrders: [],
    adminAuditLogs: [],
    channelConfigs: [],
    customerServiceConversations: [],
    messages: [],
    knowledgeBase: [],
    organizationDepartments: [],
    organizationRoleTemplates: [],
    organizationCapabilities: [],
    organizationRoleCapabilities: [],
    organizationEmployees: [],
    organizationAssignments: [],
    organizationEvents: [],
  };
  const userRows = new Map();
  const subscriptionRows = new Map();
  const orderRows = new Map();
  const messageRows = new Map();
  const knowledgeRows = new Map();

  const currentAccount = data.accountControl?.account || {};
  const currentAccountId = text(options.accountId || currentAccount.accountId || data.accountControl?.accountId);
  const hasCurrentAccountRecord = Boolean(text(currentAccount.accountId || data.accountControl?.accountId));
  const includeAdminControl = options.includeAdminControl !== false;
  if (currentAccountId && hasCurrentAccountRecord) {
    const email = text(currentAccount.email);
    pushUnique(userRows, {
      accountId: currentAccountId,
      emailHash: email ? stableHash(email.toLowerCase()) : "",
      emailMasked: maskEmail(email),
      displayName: text(currentAccount.displayName || data.profile?.ownerName || data.tenant?.name),
      workspaceName: text(currentAccount.workspaceName || data.tenant?.name),
      status: text(currentAccount.status || "active"),
      source: "accountControl",
      createdAt: isoOrNull(currentAccount.createdAt || data.accountControl?.createdAt),
      updatedAt: isoOrNull(currentAccount.updatedAt || data.accountControl?.updatedAt),
      data: safeData({ account: currentAccount, accountControl: data.accountControl || {} }),
    });
  }

  for (const user of includeAdminControl && Array.isArray(data.adminControl?.users) ? data.adminControl.users : []) {
    const accountId = text(user.accountId || user.data?.accountControl?.account?.accountId);
    if (!accountId) continue;
    const email = text(user.email || user.data?.accountControl?.account?.email);
    pushUnique(userRows, {
      accountId,
      emailHash: email ? stableHash(email.toLowerCase()) : "",
      emailMasked: maskEmail(email),
      displayName: text(user.displayName || user.data?.accountControl?.account?.displayName),
      workspaceName: text(user.workspaceName || user.data?.accountControl?.account?.workspaceName),
      status: text(user.status || user.data?.accountControl?.account?.status || "active"),
      source: "adminControl",
      createdAt: isoOrNull(user.createdAt),
      updatedAt: isoOrNull(user.updatedAt || user.data?.accountControl?.updatedAt),
      data: safeData(user),
    });
  }

  function addSubscription(accountId, source, subscription = {}) {
    const id = accountId ? `sub_${accountId}` : stableId("sub", [source, JSON.stringify(subscription || {})]);
    if (!subscription || typeof subscription !== "object") return;
    pushUnique(subscriptionRows, {
      id,
      accountId: text(accountId),
      plan: text(subscription.plan || data.hybrid?.subscription?.plan),
      status: text(subscription.status || "active"),
      monthlyTokens: number(subscription.monthlyTokens),
      seats: Math.max(1, number(subscription.seats, 1)),
      cycleStart: isoOrNull(subscription.cycleStart),
      cycleEnd: isoOrNull(subscription.cycleEnd),
      updatedAt: isoOrNull(subscription.updatedAt || subscription.activatedAt),
      data: safeData({ source, subscription }),
    });
  }

  const currentSubscription = data.accountControl?.subscription || data.hybrid?.subscription || null;
  if (currentAccountId && currentSubscription && typeof currentSubscription === "object") {
    addSubscription(currentAccountId, "accountControl", currentSubscription);
  }
  for (const subscription of includeAdminControl && Array.isArray(data.adminControl?.subscriptions) ? data.adminControl.subscriptions : []) {
    addSubscription(subscription.accountId, "adminControl.subscriptions", subscription);
  }
  for (const user of includeAdminControl && Array.isArray(data.adminControl?.users) ? data.adminControl.users : []) {
    addSubscription(user.accountId || user.data?.accountControl?.account?.accountId, "adminControl", user.data?.accountControl?.subscription || {
      plan: user.plan,
      status: user.subscriptionStatus,
      monthlyTokens: user.monthlyTokens,
      seats: user.seats,
    });
  }

  function addOrder(order, source, fallbackAccountId = "") {
    if (!order || typeof order !== "object") return;
    const id = text(order.id || order.orderId || order.providerOrderId || stableId("order", [source, fallbackAccountId, JSON.stringify(order)]));
    pushUnique(orderRows, {
      id,
      accountId: text(order.accountId || fallbackAccountId),
      provider: text(order.provider || order.paymentProvider),
      plan: text(order.plan || order.planId),
      status: text(order.status),
      amountCny: number(order.amountCny || order.totalAmount || order.amount),
      currency: text(order.currency || "cny"),
      createdAt: isoOrNull(order.createdAt),
      updatedAt: isoOrNull(order.updatedAt),
      paidAt: isoOrNull(order.paidAt || order.subscriptionAppliedAt),
      source,
      data: safeData(order),
    });
  }

  for (const order of Array.isArray(data.billing?.orders) ? data.billing.orders : []) addOrder(order, "billing", currentAccountId);
  for (const user of includeAdminControl && Array.isArray(data.adminControl?.users) ? data.adminControl.users : []) {
    for (const order of Array.isArray(user.data?.billing?.orders) ? user.data.billing.orders : []) addOrder(order, "adminControl", user.accountId);
  }

  for (const event of includeAdminControl && Array.isArray(data.adminControl?.auditEvents) ? data.adminControl.auditEvents : []) {
    const accountId = text(event.accountId || currentAccountId);
    const sourceId = text(event.id || stableId("audit_source", [event.action, event.createdAt, JSON.stringify(event)]));
    const id = scopedEntityId("audit", accountId, sourceId);
    rows.adminAuditLogs.push({
      id,
      accountId,
      actor: text(event.actor),
      action: text(event.action),
      createdAt: isoOrNull(event.createdAt),
      data: safeData(event),
    });
  }

  const customerService = data.customerService || {};
  for (const channel of Array.isArray(customerService.channels) ? customerService.channels : []) {
    const sourceId = text(channel.id || channel.platform || stableId("channel_source", [channel.platform, channel.name]));
    rows.channelConfigs.push({
      id: scopedEntityId("channel", currentAccountId, sourceId),
      accountId: currentAccountId,
      platform: text(channel.platform || channel.id),
      storeId: text(channel.storeId || channel.config?.storeId || channel.config?.openKfid),
      name: text(channel.name || channel.label || channel.config?.remark),
      status: text(channel.status || channel.connectionStatus),
      enabled: Boolean(channel.enabled ?? channel.config?.enabled),
      updatedAt: isoOrNull(channel.updatedAt),
      data: safeData(channel),
    });
  }
  for (const credential of Array.isArray(customerService.storeCredentials) ? customerService.storeCredentials : []) {
    const sourceId = text(credential.id || stableId("credential_source", [credential.storeId, credential.platform]));
    rows.channelConfigs.push({
      id: scopedEntityId("credential", currentAccountId, sourceId),
      accountId: currentAccountId,
      platform: text(credential.platform),
      storeId: text(credential.storeId),
      name: text(credential.name || credential.accountName),
      status: text(credential.status),
      enabled: credential.status !== "disabled",
      updatedAt: isoOrNull(credential.updatedAt),
      data: safeData({ source: "storeCredentials", ...credential }),
    });
  }

  for (const conversation of Array.isArray(customerService.conversations) ? customerService.conversations : []) {
    const sourceId = text(conversation.id || stableId("cs_conv_source", [conversation.storeId, conversation.externalConversationId, conversation.customerId]));
    rows.customerServiceConversations.push({
      id: scopedEntityId("cs_conv", currentAccountId, sourceId),
      accountId: currentAccountId,
      storeId: text(conversation.storeId),
      platform: text(conversation.platform),
      customerId: text(conversation.customerId),
      externalConversationId: text(conversation.externalConversationId || conversation.externalId),
      status: text(conversation.status),
      aiMode: text(conversation.aiMode || conversation.ai_mode),
      assigneeId: text(conversation.assigneeId),
      createdAt: isoOrNull(conversation.createdAt),
      updatedAt: isoOrNull(conversation.updatedAt || conversation.lastMessageAt),
      data: safeData(conversation),
    });
  }

  for (const message of Array.isArray(customerService.messages) ? customerService.messages : []) {
    const sourceId = text(message.id || stableId("cs_msg_source", [message.conversationId, message.externalMessageId, message.createdAt, message.text]));
    const id = scopedEntityId("cs_msg", currentAccountId, sourceId);
    pushUnique(messageRows, {
      id,
      accountId: currentAccountId,
      conversationId: text(message.conversationId),
      storeId: text(message.storeId),
      platform: text(message.platform),
      source: "customerService",
      senderType: text(message.senderType),
      direction: text(message.direction),
      role: text(message.role),
      text: text(message.text || message.content),
      createdAt: isoOrNull(message.createdAt),
      data: safeData(message),
    });
  }
  for (const message of Array.isArray(data.messages) ? data.messages : []) {
    const sourceId = text(message.id || stableId("msg_source", [message.conversationId, message.createdAt, message.content || message.text]));
    const id = scopedEntityId("msg", currentAccountId, sourceId);
    pushUnique(messageRows, {
      id,
      accountId: currentAccountId,
      conversationId: text(message.conversationId),
      storeId: "",
      platform: text(message.channel || "workspace"),
      source: "workspace",
      senderType: text(message.senderType),
      direction: text(message.direction),
      role: text(message.role),
      text: text(message.text || message.content),
      createdAt: isoOrNull(message.createdAt),
      data: safeData(message),
    });
  }

  function addKnowledge(item, source, kind) {
    if (!item || typeof item !== "object") return;
    const sourceId = text(item.id || stableId("kb_source", [source, kind, item.title, item.question, item.answer, item.updatedAt]));
    const id = scopedEntityId("kb", currentAccountId, sourceId);
    pushUnique(knowledgeRows, {
      id,
      accountId: currentAccountId,
      source,
      kind,
      categoryId: text(item.categoryId || item.category_id),
      status: text(item.status || "active"),
      title: text(item.title || item.question || item.heading),
      updatedAt: isoOrNull(item.updatedAt || item.createdAt),
      data: safeData(item),
    });
  }
  for (const article of Array.isArray(customerService.knowledgeArticles) ? customerService.knowledgeArticles : []) addKnowledge(article, "customerService", "article");
  for (const chunk of Array.isArray(customerService.knowledgeChunks) ? customerService.knowledgeChunks : []) addKnowledge(chunk, "customerService", "chunk");
  for (const category of Array.isArray(customerService.knowledgeCategories) ? customerService.knowledgeCategories : []) addKnowledge(category, "customerService", "category");
  for (const doc of Array.isArray(data.knowledgeDocuments) ? data.knowledgeDocuments : []) addKnowledge(doc, "workspace", "document");

  const organization = data.organizationDirectory && typeof data.organizationDirectory === "object"
    ? data.organizationDirectory
    : {};
  if (currentAccountId) {
    for (const department of Array.isArray(organization.departments) ? organization.departments : []) {
      const departmentId = text(department.id);
      if (!departmentId) continue;
      rows.organizationDepartments.push({
        accountId: currentAccountId,
        departmentId,
        name: text(department.name),
        charter: text(department.charter),
        zone: text(department.zone),
        displayOrder: number(department.order),
        enabled: department.enabled !== false,
        updatedAt: isoOrNull(organization.updatedAt) || new Date().toISOString(),
        data: safeData(department),
      });
    }
    const capabilities = new Map();
    for (const template of Array.isArray(organization.roleTemplates) ? organization.roleTemplates : []) {
      const roleId = text(template.id);
      const departmentId = text(template.departmentId);
      if (!roleId || !departmentId) continue;
      rows.organizationRoleTemplates.push({
        accountId: currentAccountId,
        roleId,
        departmentId,
        title: text(template.title),
        specialization: text(template.specialization || roleId),
        executionProtocol: text(template.executionProtocol, "universal-agent.v1"),
        concurrencyLimit: Math.max(1, number(template.concurrencyLimit, 1)),
        costFactor: Math.max(0.1, number(template.costFactor, 1)),
        enabled: template.enabled !== false,
        updatedAt: isoOrNull(organization.updatedAt) || new Date().toISOString(),
        data: safeData(template),
      });
      for (const capabilityId of Array.isArray(template.capabilities) ? template.capabilities : []) {
        const normalizedCapabilityId = text(capabilityId);
        if (!normalizedCapabilityId) continue;
        capabilities.set(normalizedCapabilityId, {
          accountId: currentAccountId,
          capabilityId: normalizedCapabilityId,
          category: "specialist",
          enabled: true,
          updatedAt: isoOrNull(organization.updatedAt) || new Date().toISOString(),
          data: {},
        });
        rows.organizationRoleCapabilities.push({
          accountId: currentAccountId,
          roleId,
          capabilityId: normalizedCapabilityId,
          weight: 100,
          required: true,
          data: {},
        });
      }
    }
    rows.organizationCapabilities = [...capabilities.values()];
    for (const employee of Array.isArray(organization.roster) ? organization.roster : []) {
      const employeeId = text(employee.id);
      const roleId = text(employee.roleId);
      const departmentId = text(employee.departmentId);
      if (!employeeId || !roleId || !departmentId) continue;
      rows.organizationEmployees.push({
        accountId: currentAccountId,
        employeeId,
        roleId,
        departmentId,
        displayName: text(employee.displayName),
        title: text(employee.title),
        status: text(employee.status, "idle"),
        concurrencyLimit: Math.max(1, number(employee.concurrencyLimit, 1)),
        enabled: employee.enabled !== false,
        updatedAt: isoOrNull(employee.updatedAt || organization.updatedAt) || new Date().toISOString(),
        data: safeData(employee),
      });
    }
    for (const run of Array.isArray(data.organizationRuns) ? data.organizationRuns : []) {
      const assignmentId = text(run.id || stableId("org_assignment", [currentAccountId, run.missionId, run.workPackageId || run.taskId]));
      const employeeId = text(run.employeeId || run.agentInstanceId);
      if (!assignmentId || !employeeId) continue;
      const assignment = {
        accountId: currentAccountId,
        assignmentId,
        missionId: text(run.missionId),
        workPackageId: text(run.workPackageId || run.taskId),
        employeeId,
        roleId: text(run.roleId),
        departmentId: text(run.departmentId),
        status: text(run.status, "queued"),
        startedAt: isoOrNull(run.startedAt),
        endedAt: isoOrNull(run.endedAt || run.completedAt),
        updatedAt: isoOrNull(run.updatedAt || run.startedAt || run.createdAt) || new Date().toISOString(),
        data: safeData(run),
      };
      rows.organizationAssignments.push(assignment);
      rows.organizationEvents.push({
        accountId: currentAccountId,
        eventId: stableId("org_event", [currentAccountId, assignmentId, assignment.status, assignment.updatedAt]),
        assignmentId,
        missionId: assignment.missionId,
        workPackageId: assignment.workPackageId,
        employeeId,
        departmentId: assignment.departmentId,
        eventType: text(run.eventType || `work_${assignment.status}`),
        status: assignment.status,
        occurredAt: assignment.updatedAt,
        data: safeData({ assignmentId, run }),
      });
    }
  }

  rows.users = [...userRows.values()];
  rows.subscriptions = [...subscriptionRows.values()];
  rows.billingOrders = [...orderRows.values()];
  rows.messages = [...messageRows.values()];
  rows.knowledgeBase = [...knowledgeRows.values()];
  return rows;
}

function mergeWorkflowSnapshotRows(target, source) {
  const rowIdentity = (row = {}) => text(
    row.id
      || row.eventId
      || row.assignmentId
      || row.employeeId
      || (row.roleId && row.capabilityId ? `${row.roleId}:${row.capabilityId}` : "")
      || row.capabilityId
      || row.roleId
      || row.departmentId
      || row.accountId,
  );
  for (const [key, rows] of Object.entries(source || {})) {
    if (!Array.isArray(target[key])) target[key] = [];
    const seen = new Map(target[key].map((row) => [`${text(row.accountId)}\u0000${rowIdentity(row)}`, row]));
    for (const row of Array.isArray(rows) ? rows : []) {
      seen.set(`${text(row.accountId)}\u0000${rowIdentity(row)}`, row);
    }
    target[key] = [...seen.values()];
  }
  return target;
}

function accountWorkspaceRow(accountId, workspace = {}) {
  const protectedWorkspace = safeData(workspace);
  return {
    accountId: text(accountId),
    contentHash: stableHash(JSON.stringify(protectedWorkspace)),
    data: protectedWorkspace,
  };
}

function rootControlStateRow(scopeKey, data = {}) {
  const protectedData = safeData(data);
  return {
    scopeKey: text(scopeKey, "primary"),
    contentHash: stableHash(JSON.stringify(protectedData)),
    data: protectedData,
  };
}

function extractWorkflowPostgresSnapshot(data = {}) {
  const workspaces = data.accountWorkspaces && typeof data.accountWorkspaces === "object"
    ? Object.entries(data.accountWorkspaces).filter(([accountId, workspace]) => text(accountId) && workspace && typeof workspace === "object")
    : [];
  if (!workspaces.length) {
    const snapshot = extractSingleWorkflowPostgresSnapshot(data);
    const accountId = text(data.accountControl?.account?.accountId || data.accountControl?.accountId);
    if (accountId) snapshot.accountWorkspaces = [accountWorkspaceRow(accountId, data)];
    return snapshot;
  }

  const snapshot = extractSingleWorkflowPostgresSnapshot({
    adminControl: data.adminControl || {},
    billing: data.billing || {},
  }, { includeAdminControl: true });
  for (const [accountId, workspace] of workspaces) {
    mergeWorkflowSnapshotRows(snapshot, extractSingleWorkflowPostgresSnapshot(workspace, {
      accountId,
      includeAdminControl: false,
    }));
    snapshot.accountWorkspaces.push(accountWorkspaceRow(accountId, workspace));
  }
  return snapshot;
}

function createWorkflowPostgresMirror({ env = process.env, logger = console } = {}) {
  const mode = workflowPostgresMode(env);
  const connectionString = workflowPostgresDatabaseUrl(env);
  const enabled = mode === "postgres" && Boolean(connectionString);
  const tables = workflowPostgresTableNames(env);
  const notificationChannel = workflowPostgresNotificationChannel(env);
  let pool = null;
  let ready = false;
  let schemaPromise = null;
  let queued = null;
  const queuedAccountWorkspaces = new Map();
  let flushing = false;
  const notificationHandlers = new Set();
  let notificationClient = null;
  let notificationStarting = null;
  let notificationReconnectTimer = null;
  let notificationClosed = false;

  function connectionOptions() {
    return {
      connectionString,
      ssl: env.WORKFLOW_DATABASE_SSL === "1" || env.WORKFLOW_DATABASE_SSL === "true"
        ? { rejectUnauthorized: env.WORKFLOW_DATABASE_SSL_REJECT_UNAUTHORIZED !== "0" }
        : undefined,
    };
  }

  function getPool() {
    if (!pool) {
      const { Pool } = requirePg();
      pool = new Pool(connectionOptions());
    }
    return pool;
  }

  async function ensureSchema() {
    if (!enabled || ready) return;
    if (schemaPromise) return schemaPromise;
    const attempt = (async () => {
      const client = await getPool().connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${notificationChannel}:schema`]);
        for (const statement of workflowPostgresSchemaStatements(tables)) {
          await client.query(statement);
        }
        await client.query("COMMIT");
        ready = true;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    })();
    schemaPromise = attempt;
    try {
      await attempt;
    } finally {
      if (schemaPromise === attempt) schemaPromise = null;
    }
  }

  async function upsertRows(client, insertSql, rows, mapRow) {
    for (const row of rows) {
      await client.query(insertSql, mapRow(row));
    }
  }

  async function deleteMissingAccountRows(client, tableName, accountId, rows = []) {
    const normalizedAccountId = text(accountId);
    if (!normalizedAccountId) return;
    const ids = rows.filter((row) => text(row.accountId) === normalizedAccountId).map((row) => text(row.id)).filter(Boolean);
    if (ids.length) {
      await client.query(`DELETE FROM ${tableName} WHERE account_id=$1 AND NOT (id = ANY($2::text[]))`, [normalizedAccountId, ids]);
    } else {
      await client.query(`DELETE FROM ${tableName} WHERE account_id=$1`, [normalizedAccountId]);
    }
  }

  async function upsertAccountWorkspaceRow(client, row = {}, options = {}) {
    const accountId = text(row.accountId || options.accountId);
    if (!accountId) {
      const error = new Error("Account workspace persistence requires accountId.");
      error.code = "WORKFLOW_WORKSPACE_ACCOUNT_REQUIRED";
      throw error;
    }
    const workspaceData = safeData(row.data || options.data || {});
    const contentHash = text(row.contentHash || workflowWorkspaceContentHash(workspaceData));
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${notificationChannel}:workspace:${accountId}`]);
    const currentResult = await client.query(
      `SELECT revision, content_hash FROM ${tables.accountWorkspaces} WHERE account_id=$1 FOR UPDATE`,
      [accountId],
    );
    const current = currentResult.rows[0] || null;
    const expectedRevision = options.expectedRevision === undefined || options.expectedRevision === null
      ? null
      : Math.max(0, number(options.expectedRevision));
    if (expectedRevision !== null && number(current?.revision) !== expectedRevision) {
      const error = new Error("Account workspace revision conflict.");
      error.code = "WORKFLOW_WORKSPACE_REVISION_CONFLICT";
      error.accountId = accountId;
      error.expectedRevision = expectedRevision;
      error.actualRevision = number(current?.revision);
      throw error;
    }
    if (options.insertMissingOnly === true && current) {
      return { accountId, revision: number(current.revision), contentHash: text(current.content_hash), changed: false, inserted: false };
    }
    const changed = !current || text(current.content_hash) !== contentHash;
    const revision = current ? number(current.revision) + (changed ? 1 : 0) : 1;
    const result = await client.query(
      `INSERT INTO ${tables.accountWorkspaces}
       (account_id, revision, content_hash, reason, source_instance_id, created_at, updated_at, data)
       VALUES ($1,$2,$3,$4,$5,NOW(),NOW(),$6::jsonb)
       ON CONFLICT (account_id) DO UPDATE SET
         revision=EXCLUDED.revision,
         content_hash=EXCLUDED.content_hash,
         reason=EXCLUDED.reason,
         source_instance_id=EXCLUDED.source_instance_id,
         updated_at=NOW(),
         data=EXCLUDED.data
       RETURNING account_id, revision, content_hash, created_at, updated_at`,
      [accountId, revision, contentHash, text(options.reason), text(options.sourceInstanceId), JSON.stringify(workspaceData)],
    );
    return { ...result.rows[0], accountId, revision, contentHash, changed, inserted: !current };
  }

  async function upsertRootControlStateRow(client, row = {}, options = {}) {
    const scopeKey = text(row.scopeKey || options.scopeKey, "primary");
    const stateData = safeData(row.data || options.data || {});
    const contentHash = text(row.contentHash || workflowWorkspaceContentHash(stateData));
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${notificationChannel}:root-control:${scopeKey}`]);
    const currentResult = await client.query(
      `SELECT revision, content_hash FROM ${tables.rootControlStates} WHERE scope_key=$1 FOR UPDATE`,
      [scopeKey],
    );
    const current = currentResult.rows[0] || null;
    const expectedRevision = options.expectedRevision === undefined || options.expectedRevision === null
      ? null
      : Math.max(0, number(options.expectedRevision));
    if (expectedRevision !== null && number(current?.revision) !== expectedRevision) {
      const error = new Error("Root control state revision conflict.");
      error.code = "WORKFLOW_ROOT_CONTROL_REVISION_CONFLICT";
      error.scopeKey = scopeKey;
      error.expectedRevision = expectedRevision;
      error.actualRevision = number(current?.revision);
      throw error;
    }
    if (options.insertMissingOnly === true && current) {
      return { scopeKey, revision: number(current.revision), contentHash: text(current.content_hash), changed: false, inserted: false };
    }
    const changed = !current || text(current.content_hash) !== contentHash;
    const revision = current ? number(current.revision) + (changed ? 1 : 0) : 1;
    const result = await client.query(
      `INSERT INTO ${tables.rootControlStates}
       (scope_key, revision, content_hash, reason, source_instance_id, created_at, updated_at, data)
       VALUES ($1,$2,$3,$4,$5,NOW(),NOW(),$6::jsonb)
       ON CONFLICT (scope_key) DO UPDATE SET
         revision=EXCLUDED.revision,
         content_hash=EXCLUDED.content_hash,
         reason=EXCLUDED.reason,
         source_instance_id=EXCLUDED.source_instance_id,
         updated_at=NOW(),
         data=EXCLUDED.data
       RETURNING scope_key, revision, content_hash, created_at, updated_at`,
      [scopeKey, revision, contentHash, text(options.reason), text(options.sourceInstanceId), JSON.stringify(stateData)],
    );
    return { ...result.rows[0], scopeKey, revision, contentHash, changed, inserted: !current };
  }

  async function persistEntitySnapshot(client, snapshot = {}, options = {}) {
    await upsertRows(
        client,
        `INSERT INTO ${tables.users}
         (account_id, email_hash, email_masked, display_name, workspace_name, status, source, created_at, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
         ON CONFLICT (account_id) DO UPDATE SET
           email_hash=EXCLUDED.email_hash, email_masked=EXCLUDED.email_masked,
           display_name=EXCLUDED.display_name, workspace_name=EXCLUDED.workspace_name,
           status=EXCLUDED.status, source=EXCLUDED.source,
           created_at=COALESCE(${tables.users}.created_at, EXCLUDED.created_at),
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.users,
        (row) => [row.accountId, row.emailHash, row.emailMasked, row.displayName, row.workspaceName, row.status, row.source, row.createdAt, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.subscriptions}
         (id, account_id, plan, status, monthly_tokens, seats, cycle_start, cycle_end, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           account_id=EXCLUDED.account_id, plan=EXCLUDED.plan, status=EXCLUDED.status,
           monthly_tokens=EXCLUDED.monthly_tokens, seats=EXCLUDED.seats,
           cycle_start=EXCLUDED.cycle_start, cycle_end=EXCLUDED.cycle_end,
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.subscriptions,
        (row) => [row.id, row.accountId, row.plan, row.status, row.monthlyTokens, row.seats, row.cycleStart, row.cycleEnd, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.billingOrders}
         (id, account_id, provider, plan, status, amount_cny, currency, created_at, updated_at, paid_at, source, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           account_id=EXCLUDED.account_id, provider=EXCLUDED.provider, plan=EXCLUDED.plan,
           status=EXCLUDED.status, amount_cny=EXCLUDED.amount_cny, currency=EXCLUDED.currency,
           created_at=COALESCE(${tables.billingOrders}.created_at, EXCLUDED.created_at),
           updated_at=EXCLUDED.updated_at, paid_at=EXCLUDED.paid_at, source=EXCLUDED.source, data=EXCLUDED.data`,
        snapshot.billingOrders,
        (row) => [row.id, row.accountId, row.provider, row.plan, row.status, row.amountCny, row.currency, row.createdAt, row.updatedAt, row.paidAt, row.source, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.adminAuditLogs}
         (id, account_id, actor, action, created_at, data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        snapshot.adminAuditLogs,
        (row) => [row.id, row.accountId, row.actor, row.action, row.createdAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.channelConfigs}
         (id, account_id, platform, store_id, name, status, enabled, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           account_id=EXCLUDED.account_id, platform=EXCLUDED.platform, store_id=EXCLUDED.store_id,
           name=EXCLUDED.name, status=EXCLUDED.status, enabled=EXCLUDED.enabled,
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.channelConfigs,
        (row) => [row.id, row.accountId, row.platform, row.storeId, row.name, row.status, row.enabled, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.customerServiceConversations}
         (id, account_id, store_id, platform, customer_id, external_conversation_id, status, ai_mode, assignee_id, created_at, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           account_id=EXCLUDED.account_id, store_id=EXCLUDED.store_id, platform=EXCLUDED.platform,
           customer_id=EXCLUDED.customer_id, external_conversation_id=EXCLUDED.external_conversation_id,
           status=EXCLUDED.status, ai_mode=EXCLUDED.ai_mode, assignee_id=EXCLUDED.assignee_id,
           created_at=COALESCE(${tables.customerServiceConversations}.created_at, EXCLUDED.created_at),
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.customerServiceConversations,
        (row) => [row.id, row.accountId, row.storeId, row.platform, row.customerId, row.externalConversationId, row.status, row.aiMode, row.assigneeId, row.createdAt, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.messages}
         (id, account_id, conversation_id, store_id, platform, source, sender_type, direction, role, text, created_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           account_id=EXCLUDED.account_id, conversation_id=EXCLUDED.conversation_id,
           store_id=EXCLUDED.store_id, platform=EXCLUDED.platform, source=EXCLUDED.source,
           sender_type=EXCLUDED.sender_type, direction=EXCLUDED.direction, role=EXCLUDED.role,
           text=EXCLUDED.text, created_at=EXCLUDED.created_at, data=EXCLUDED.data`,
        snapshot.messages,
        (row) => [row.id, row.accountId, row.conversationId, row.storeId, row.platform, row.source, row.senderType, row.direction, row.role, row.text, row.createdAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.knowledgeBase}
         (id, account_id, source, kind, category_id, status, title, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           account_id=EXCLUDED.account_id, source=EXCLUDED.source, kind=EXCLUDED.kind,
           category_id=EXCLUDED.category_id, status=EXCLUDED.status, title=EXCLUDED.title,
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.knowledgeBase,
        (row) => [row.id, row.accountId, row.source, row.kind, row.categoryId, row.status, row.title, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationDepartments}
         (account_id, department_id, name, charter, zone, display_order, enabled, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
         ON CONFLICT (account_id, department_id) DO UPDATE SET
           name=EXCLUDED.name, charter=EXCLUDED.charter, zone=EXCLUDED.zone,
           display_order=EXCLUDED.display_order, enabled=EXCLUDED.enabled,
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.organizationDepartments,
        (row) => [row.accountId, row.departmentId, row.name, row.charter, row.zone, row.displayOrder, row.enabled, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationRoleTemplates}
         (account_id, role_id, department_id, title, specialization, execution_protocol, concurrency_limit, cost_factor, enabled, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT (account_id, role_id) DO UPDATE SET
           department_id=EXCLUDED.department_id, title=EXCLUDED.title,
           specialization=EXCLUDED.specialization, execution_protocol=EXCLUDED.execution_protocol,
           concurrency_limit=EXCLUDED.concurrency_limit, cost_factor=EXCLUDED.cost_factor,
           enabled=EXCLUDED.enabled, updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.organizationRoleTemplates,
        (row) => [row.accountId, row.roleId, row.departmentId, row.title, row.specialization, row.executionProtocol, row.concurrencyLimit, row.costFactor, row.enabled, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationCapabilities}
         (account_id, capability_id, category, enabled, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (account_id, capability_id) DO UPDATE SET
           category=EXCLUDED.category, enabled=EXCLUDED.enabled,
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.organizationCapabilities,
        (row) => [row.accountId, row.capabilityId, row.category, row.enabled, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationRoleCapabilities}
         (account_id, role_id, capability_id, weight, required, data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (account_id, role_id, capability_id) DO UPDATE SET
           weight=EXCLUDED.weight, required=EXCLUDED.required, data=EXCLUDED.data`,
        snapshot.organizationRoleCapabilities,
        (row) => [row.accountId, row.roleId, row.capabilityId, row.weight, row.required, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationEmployees}
         (account_id, employee_id, role_id, department_id, display_name, title, status, concurrency_limit, enabled, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT (account_id, employee_id) DO UPDATE SET
           role_id=EXCLUDED.role_id, department_id=EXCLUDED.department_id,
           display_name=EXCLUDED.display_name, title=EXCLUDED.title, status=EXCLUDED.status,
           concurrency_limit=EXCLUDED.concurrency_limit, enabled=EXCLUDED.enabled,
           updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.organizationEmployees,
        (row) => [row.accountId, row.employeeId, row.roleId, row.departmentId, row.displayName, row.title, row.status, row.concurrencyLimit, row.enabled, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationAssignments}
         (account_id, assignment_id, mission_id, work_package_id, employee_id, role_id, department_id, status, started_at, ended_at, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (account_id, assignment_id) DO UPDATE SET
           mission_id=EXCLUDED.mission_id, work_package_id=EXCLUDED.work_package_id,
           employee_id=EXCLUDED.employee_id, role_id=EXCLUDED.role_id,
           department_id=EXCLUDED.department_id, status=EXCLUDED.status,
           started_at=COALESCE(${tables.organizationAssignments}.started_at, EXCLUDED.started_at),
           ended_at=EXCLUDED.ended_at, updated_at=EXCLUDED.updated_at, data=EXCLUDED.data`,
        snapshot.organizationAssignments,
        (row) => [row.accountId, row.assignmentId, row.missionId, row.workPackageId, row.employeeId, row.roleId, row.departmentId, row.status, row.startedAt, row.endedAt, row.updatedAt, JSON.stringify(row.data)],
      );
    await upsertRows(
        client,
        `INSERT INTO ${tables.organizationEvents}
         (account_id, event_id, assignment_id, mission_id, work_package_id, employee_id, department_id, event_type, status, occurred_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT (account_id, event_id) DO NOTHING`,
        snapshot.organizationEvents,
        (row) => [row.accountId, row.eventId, row.assignmentId, row.missionId, row.workPackageId, row.employeeId, row.departmentId, row.eventType, row.status, row.occurredAt, JSON.stringify(row.data)],
      );

    for (const accountId of Array.isArray(options.cleanupAccountIds) ? options.cleanupAccountIds : []) {
      await deleteMissingAccountRows(client, tables.channelConfigs, accountId, snapshot.channelConfigs);
      await deleteMissingAccountRows(client, tables.customerServiceConversations, accountId, snapshot.customerServiceConversations);
      await deleteMissingAccountRows(client, tables.messages, accountId, snapshot.messages);
      await deleteMissingAccountRows(client, tables.knowledgeBase, accountId, snapshot.knowledgeBase);
      const scopedDelete = async (tableName, idColumn, records, recordKey) => {
        const ids = records.filter((row) => text(row.accountId) === text(accountId)).map((row) => text(row[recordKey])).filter(Boolean);
        if (ids.length) await client.query(`DELETE FROM ${tableName} WHERE account_id=$1 AND NOT (${idColumn} = ANY($2::text[]))`, [accountId, ids]);
        else await client.query(`DELETE FROM ${tableName} WHERE account_id=$1`, [accountId]);
      };
      await scopedDelete(tables.organizationAssignments, "assignment_id", snapshot.organizationAssignments, "assignmentId");
      await scopedDelete(tables.organizationEmployees, "employee_id", snapshot.organizationEmployees, "employeeId");
      await scopedDelete(tables.organizationRoleCapabilities, "role_id || ':' || capability_id", snapshot.organizationRoleCapabilities.map((row) => ({ ...row, relationId: `${row.roleId}:${row.capabilityId}` })), "relationId");
      await scopedDelete(tables.organizationCapabilities, "capability_id", snapshot.organizationCapabilities, "capabilityId");
      await scopedDelete(tables.organizationRoleTemplates, "role_id", snapshot.organizationRoleTemplates, "roleId");
      await scopedDelete(tables.organizationDepartments, "department_id", snapshot.organizationDepartments, "departmentId");
    }
  }

  async function saveAccountWorkspace(input = {}) {
    if (!enabled) return { ok: true, enabled: false, mode, saved: false };
    await ensureSchema();
    const accountId = text(input.accountId);
    const workspaceData = input.data && typeof input.data === "object" ? input.data : {};
    const snapshot = extractSingleWorkflowPostgresSnapshot(workspaceData, { accountId, includeAdminControl: false });
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await persistEntitySnapshot(client, snapshot, { cleanupAccountIds: [accountId] });
      const workspace = await upsertAccountWorkspaceRow(client, accountWorkspaceRow(accountId, workspaceData), input);
      await client.query("COMMIT");
      return {
        ok: true,
        enabled: true,
        mode,
        saved: true,
        workspace,
        reason: text(input.reason),
        counts: Object.fromEntries(Object.entries(snapshot).map(([key, rows]) => [key, rows.length])),
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function saveRootControlState(input = {}) {
    if (!enabled) return { ok: true, enabled: false, mode, saved: false };
    await ensureSchema();
    const scopeKey = text(input.scopeKey, "primary");
    const stateData = input.data && typeof input.data === "object" ? input.data : {};
    const snapshot = extractSingleWorkflowPostgresSnapshot(stateData, { includeAdminControl: true });
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await persistEntitySnapshot(client, snapshot);
      const state = await upsertRootControlStateRow(client, rootControlStateRow(scopeKey, stateData), input);
      await client.query("COMMIT");
      return {
        ok: true,
        enabled: true,
        mode,
        saved: true,
        state,
        reason: text(input.reason),
        counts: Object.fromEntries(Object.entries(snapshot).map(([key, rows]) => [key, rows.length])),
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function loadRootControlState(input = {}) {
    const scopeKey = text(typeof input === "string" ? input : input.scopeKey, "primary");
    if (!enabled) return { ok: true, enabled: false, mode, state: null };
    await ensureSchema();
    const result = await getPool().query(
      `SELECT scope_key, revision, content_hash, reason, source_instance_id, created_at, updated_at, data
       FROM ${tables.rootControlStates} WHERE scope_key=$1`,
      [scopeKey],
    );
    const row = result.rows[0] || null;
    return {
      ok: true,
      enabled: true,
      mode,
      state: row ? {
        scopeKey: row.scope_key,
        revision: number(row.revision),
        contentHash: row.content_hash,
        reason: row.reason,
        sourceInstanceId: row.source_instance_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        data: cloneJson(row.data || {}),
      } : null,
    };
  }

  async function saveSnapshot(data = {}, options = {}) {
    if (!enabled) return { ok: true, enabled: false, mode };
    await ensureSchema();
    const snapshot = extractWorkflowPostgresSnapshot(data);
    const client = await getPool().connect();
    const workspaceResults = [];
    try {
      await client.query("BEGIN");
      let entitySnapshot = snapshot;
      if (options.insertMissingWorkspacesOnly === true && snapshot.accountWorkspaces.length) {
        const existing = await client.query(
          `SELECT account_id FROM ${tables.accountWorkspaces} WHERE account_id = ANY($1::text[])`,
          [snapshot.accountWorkspaces.map((row) => row.accountId)],
        );
        const existingIds = new Set(existing.rows.map((row) => text(row.account_id)));
        const missingIds = new Set(snapshot.accountWorkspaces.map((row) => row.accountId).filter((accountId) => !existingIds.has(accountId)));
        const accountScopedKeys = new Set([
          "channelConfigs", "customerServiceConversations", "messages", "knowledgeBase",
          "organizationDepartments", "organizationRoleTemplates", "organizationCapabilities",
          "organizationRoleCapabilities", "organizationEmployees", "organizationAssignments", "organizationEvents",
        ]);
        entitySnapshot = Object.fromEntries(Object.entries(snapshot).map(([key, rows]) => [
          key,
          accountScopedKeys.has(key) ? rows.filter((row) => missingIds.has(text(row.accountId))) : rows,
        ]));
      }
      await persistEntitySnapshot(client, entitySnapshot, {
        cleanupAccountIds: options.cleanupAccountRows === true
          ? snapshot.accountWorkspaces.map((row) => row.accountId)
          : [],
      });
      for (const workspaceRow of snapshot.accountWorkspaces) {
        workspaceResults.push(await upsertAccountWorkspaceRow(client, workspaceRow, {
          reason: options.reason,
          sourceInstanceId: options.sourceInstanceId,
          insertMissingOnly: options.insertMissingWorkspacesOnly === true,
        }));
      }
      if (options.cleanupLegacyUnscoped === true && snapshot.accountWorkspaces.length) {
        for (const table of [
          tables.channelConfigs, tables.customerServiceConversations, tables.messages, tables.knowledgeBase,
          tables.organizationEvents, tables.organizationAssignments, tables.organizationEmployees,
          tables.organizationRoleCapabilities, tables.organizationCapabilities,
          tables.organizationRoleTemplates, tables.organizationDepartments,
        ]) {
          await client.query(`DELETE FROM ${table} WHERE account_id=''`);
        }
      }
      await client.query("COMMIT");
      return {
        ok: true,
        enabled: true,
        mode,
        reason: options.reason || "",
        workspaces: workspaceResults,
        counts: Object.fromEntries(Object.entries(entitySnapshot).map(([key, rows]) => [key, rows.length])),
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function loadOrganizationDirectory(input = {}) {
    const accountId = text(typeof input === "string" ? input : input.accountId);
    if (!accountId) {
      const error = new Error("Organization directory lookup requires accountId.");
      error.code = "ORGANIZATION_DIRECTORY_ACCOUNT_REQUIRED";
      throw error;
    }
    if (!enabled) return { ok: true, enabled: false, mode, directory: null };
    await ensureSchema();
    const [departments, roles, employees] = await Promise.all([
      getPool().query(
        `SELECT department_id, name, charter, zone, display_order, enabled, updated_at, data
         FROM ${tables.organizationDepartments} WHERE account_id=$1 ORDER BY display_order ASC, department_id ASC`,
        [accountId],
      ),
      getPool().query(
        `SELECT role_id, department_id, title, specialization, execution_protocol, concurrency_limit, cost_factor, enabled, updated_at, data
         FROM ${tables.organizationRoleTemplates} WHERE account_id=$1 ORDER BY department_id ASC, role_id ASC`,
        [accountId],
      ),
      getPool().query(
        `SELECT employee_id, role_id, department_id, display_name, title, status, concurrency_limit, enabled, updated_at, data
         FROM ${tables.organizationEmployees} WHERE account_id=$1 ORDER BY department_id ASC, employee_id ASC`,
        [accountId],
      ),
    ]);
    if (!departments.rows.length || !roles.rows.length || !employees.rows.length) {
      return { ok: true, enabled: true, mode, directory: null };
    }
    const latestUpdatedAt = [...departments.rows, ...roles.rows, ...employees.rows]
      .map((row) => row.updated_at)
      .filter(Boolean)
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
    return {
      ok: true,
      enabled: true,
      mode,
      directory: {
        version: "organization.v3",
        accountId,
        id: `organization_${accountId}`,
        updatedAt: latestUpdatedAt,
        departments: departments.rows.map((row) => ({
          ...cloneJson(row.data || {}),
          id: row.department_id,
          name: row.name,
          charter: row.charter,
          zone: row.zone,
          order: number(row.display_order),
          enabled: row.enabled !== false,
        })),
        roleTemplates: roles.rows.map((row) => ({
          ...cloneJson(row.data || {}),
          id: row.role_id,
          departmentId: row.department_id,
          title: row.title,
          specialization: row.specialization,
          executionProtocol: row.execution_protocol,
          concurrencyLimit: Math.max(1, number(row.concurrency_limit, 1)),
          costFactor: Math.max(0.1, number(row.cost_factor, 1)),
          enabled: row.enabled !== false,
        })),
        roster: employees.rows.map((row) => ({
          ...cloneJson(row.data || {}),
          id: row.employee_id,
          roleId: row.role_id,
          departmentId: row.department_id,
          displayName: row.display_name,
          title: row.title,
          status: row.status,
          concurrencyLimit: Math.max(1, number(row.concurrency_limit, 1)),
          enabled: row.enabled !== false,
          updatedAt: row.updated_at,
        })),
      },
    };
  }

  async function loadAccountWorkspace(input = {}) {
    const accountId = text(typeof input === "string" ? input : input.accountId);
    if (!accountId) {
      const error = new Error("Account workspace lookup requires accountId.");
      error.code = "WORKFLOW_WORKSPACE_ACCOUNT_REQUIRED";
      throw error;
    }
    if (!enabled) return { ok: true, enabled: false, mode, workspace: null };
    await ensureSchema();
    const result = await getPool().query(
      `SELECT account_id, revision, content_hash, reason, source_instance_id, created_at, updated_at, data
       FROM ${tables.accountWorkspaces} WHERE account_id=$1`,
      [accountId],
    );
    const row = result.rows[0] || null;
    const organization = row ? await loadOrganizationDirectory({ accountId }) : null;
    const workspaceData = row ? cloneJson(row.data || {}) : null;
    if (workspaceData && organization?.directory) workspaceData.organizationDirectory = organization.directory;
    return {
      ok: true,
      enabled: true,
      mode,
      workspace: row ? {
        accountId: row.account_id,
        revision: number(row.revision),
        contentHash: row.content_hash,
        reason: row.reason,
        sourceInstanceId: row.source_instance_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        data: workspaceData,
      } : null,
    };
  }

  async function listAccountWorkspaces() {
    if (!enabled) return { ok: true, enabled: false, mode, workspaces: [] };
    await ensureSchema();
    const result = await getPool().query(
      `SELECT account_id, revision, content_hash, reason, source_instance_id, created_at, updated_at, data
       FROM ${tables.accountWorkspaces} ORDER BY account_id ASC`,
    );
    return {
      ok: true,
      enabled: true,
      mode,
      workspaces: result.rows.map((row) => ({
        accountId: row.account_id,
        revision: number(row.revision),
        contentHash: row.content_hash,
        reason: row.reason,
        sourceInstanceId: row.source_instance_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        data: cloneJson(row.data || {}),
      })),
    };
  }

  function flushScheduledWrites() {
    if (flushing || (!queued && !queuedAccountWorkspaces.size)) return;
    flushing = true;
    setImmediate(async () => {
      try {
        while (queued || queuedAccountWorkspaces.size) {
          const accountJobs = [...queuedAccountWorkspaces.values()];
          queuedAccountWorkspaces.clear();
          for (const job of accountJobs) {
            const result = await saveAccountWorkspace(job);
            if (result.workspace?.changed) {
              await publishWorkspaceUpdate({
                accountId: job.accountId,
                revision: String(result.workspace.revision),
                reason: job.reason,
                sourceInstanceId: job.sourceInstanceId,
              });
            }
          }
          if (queued) {
            const job = queued;
            queued = null;
            await saveSnapshot(job.data, job.options);
          }
        }
      } catch (error) {
        logger.warn?.("Workflow Postgres incremental sync failed", error);
      } finally {
        flushing = false;
        if (queued || queuedAccountWorkspaces.size) flushScheduledWrites();
      }
    });
  }

  function schedule(data = {}, options = {}) {
    if (!enabled) return;
    queued = { data: cloneJson(data), options };
    flushScheduledWrites();
  }

  function scheduleAccountWorkspace(accountId, data = {}, options = {}) {
    if (!enabled) return;
    const normalizedAccountId = text(accountId);
    if (!normalizedAccountId) return;
    queuedAccountWorkspaces.set(normalizedAccountId, {
      accountId: normalizedAccountId,
      data: cloneJson(data),
      reason: text(options.reason),
      sourceInstanceId: text(options.sourceInstanceId),
    });
    flushScheduledWrites();
  }

  async function acquireExecutionSlot(input = {}) {
    const identity = normalizeExecutionSlotIdentity(input);
    const globalLimit = Math.max(1, Math.min(128, Math.floor(number(input.globalLimit, 4))));
    const accountLimit = Math.max(1, Math.min(globalLimit, Math.floor(number(input.accountLimit, 2))));
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    const leaseToken = text(input.leaseToken || crypto.randomUUID());
    if (!enabled) return { ok: true, enabled: false, acquired: true, ...identity, leaseToken, ttlMs, globalLimit, accountLimit };
    await ensureSchema();
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${tables.executionSlots}:quota`]);
      await client.query(`DELETE FROM ${tables.executionSlots} WHERE lease_expires_at <= NOW()`);
      await client.query(
        `DELETE FROM ${tables.executionSlots} WHERE slot_id=$1 AND lease_owner=$2`,
        [identity.slotId, identity.ownerId],
      );
      const counts = await client.query(
        `SELECT COUNT(*)::int AS global_active_count,
                COUNT(*) FILTER (WHERE account_id=$1)::int AS account_active_count
         FROM ${tables.executionSlots}
         WHERE lease_expires_at > NOW()`,
        [identity.accountId],
      );
      const globalActiveCount = number(counts.rows[0]?.global_active_count, 0);
      const accountActiveCount = number(counts.rows[0]?.account_active_count, 0);
      if (globalActiveCount >= globalLimit || accountActiveCount >= accountLimit) {
        await client.query("COMMIT");
        return {
          ok: true,
          enabled: true,
          acquired: false,
          ...identity,
          globalLimit,
          accountLimit,
          globalActiveCount,
          accountActiveCount,
        };
      }
      const inserted = await client.query(
        `INSERT INTO ${tables.executionSlots}
         (slot_id, account_id, mission_id, work_package_id, lease_owner, lease_token, lease_expires_at, heartbeat_at, acquired_at, updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,NOW() + ($7 * INTERVAL '1 millisecond'),NOW(),NOW(),NOW(),$8::jsonb)
         ON CONFLICT (slot_id) DO NOTHING
         RETURNING slot_id, account_id, mission_id, work_package_id, lease_owner, lease_token, lease_expires_at, heartbeat_at, acquired_at`,
        [identity.slotId, identity.accountId, identity.missionId, identity.workPackageId, identity.ownerId, leaseToken, ttlMs, JSON.stringify(safeData(input.data || {}))],
      );
      await client.query("COMMIT");
      return {
        ok: true,
        enabled: true,
        acquired: inserted.rows.length === 1,
        ...identity,
        leaseToken,
        ttlMs,
        globalLimit,
        accountLimit,
        globalActiveCount: globalActiveCount + (inserted.rows.length ? 1 : 0),
        accountActiveCount: accountActiveCount + (inserted.rows.length ? 1 : 0),
        row: inserted.rows[0] || null,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function heartbeatExecutionSlot(input = {}) {
    const identity = normalizeExecutionSlotIdentity(input);
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    if (!enabled) return { ok: true, enabled: false, renewed: true, ...identity };
    await ensureSchema();
    const result = await getPool().query(
      `UPDATE ${tables.executionSlots}
       SET heartbeat_at=NOW(), lease_expires_at=NOW() + ($5 * INTERVAL '1 millisecond'), updated_at=NOW()
       WHERE slot_id=$1 AND account_id=$2 AND lease_owner=$3 AND lease_token=$4 AND lease_expires_at > NOW()
       RETURNING lease_expires_at, heartbeat_at`,
      [identity.slotId, identity.accountId, identity.ownerId, text(input.leaseToken), ttlMs],
    );
    return { ok: true, enabled: true, renewed: result.rows.length === 1, ...identity, row: result.rows[0] || null };
  }

  async function releaseExecutionSlot(input = {}) {
    const identity = normalizeExecutionSlotIdentity(input);
    if (!enabled) return { ok: true, enabled: false, released: true, ...identity };
    await ensureSchema();
    const result = await getPool().query(
      `DELETE FROM ${tables.executionSlots}
       WHERE slot_id=$1 AND account_id=$2 AND lease_owner=$3 AND ($4='' OR lease_token=$4)
       RETURNING slot_id`,
      [identity.slotId, identity.accountId, identity.ownerId, text(input.leaseToken)],
    );
    return { ok: true, enabled: true, released: result.rows.length === 1, ...identity };
  }

  async function executionSlotHealth(input = {}) {
    if (!enabled) return { ok: true, enabled: false, mode: "off", activeCount: 0, globalActiveCount: 0, expiredReclaimedCount: 0, activeByAccount: {} };
    await ensureSchema();
    const accountId = text(input.accountId);
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const reclaimed = await client.query(`DELETE FROM ${tables.executionSlots} WHERE lease_expires_at <= NOW() RETURNING slot_id`);
      const counts = await client.query(
        `SELECT account_id, COUNT(*)::int AS active_count
         FROM ${tables.executionSlots}
         WHERE lease_expires_at > NOW()
         GROUP BY account_id
         ORDER BY account_id`,
      );
      await client.query("COMMIT");
      const activeByAccount = Object.fromEntries(counts.rows.map((row) => [text(row.account_id), number(row.active_count, 0)]));
      const globalActiveCount = Object.values(activeByAccount).reduce((sum, count) => sum + number(count, 0), 0);
      return {
        ok: true,
        enabled: true,
        mode: "postgres",
        activeCount: accountId ? number(activeByAccount[accountId], 0) : globalActiveCount,
        globalActiveCount,
        expiredReclaimedCount: reclaimed.rows.length,
        activeByAccount,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function acquireExecutionLease(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    const ownerId = text(input.ownerId);
    if (!ownerId) {
      const error = new Error("Execution lease requires ownerId.");
      error.code = "WORKFLOW_EXECUTION_LEASE_OWNER_REQUIRED";
      throw error;
    }
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    const leaseToken = text(input.leaseToken || crypto.randomUUID());
    if (!enabled) return { ok: true, enabled: false, acquired: true, ...identity, ownerId, leaseToken, ttlMs };
    await ensureSchema();
    const result = await getPool().query(
      `INSERT INTO ${tables.executionRuns}
       (account_id, execution_id, mission_id, graph_version, status, revision, lease_owner, lease_token, lease_expires_at, heartbeat_at, started_at, updated_at, state)
       VALUES ($1,$2,$3,$4,'running',0,$5,$6,NOW() + ($7 * INTERVAL '1 millisecond'),NOW(),NOW(),NOW(),$8::jsonb)
       ON CONFLICT (account_id, execution_id) DO UPDATE SET
         mission_id = EXCLUDED.mission_id,
         graph_version = EXCLUDED.graph_version,
         status = 'running',
         lease_owner = EXCLUDED.lease_owner,
         lease_token = EXCLUDED.lease_token,
         lease_expires_at = EXCLUDED.lease_expires_at,
         heartbeat_at = NOW(),
         updated_at = NOW(),
         state = ${tables.executionRuns}.state || EXCLUDED.state
       WHERE ${tables.executionRuns}.status NOT IN ('completed','cancelled')
         AND (${tables.executionRuns}.lease_expires_at IS NULL OR ${tables.executionRuns}.lease_expires_at < NOW() OR ${tables.executionRuns}.lease_owner = EXCLUDED.lease_owner)
       RETURNING account_id, execution_id, mission_id, status, revision, lease_owner, lease_token, lease_expires_at, heartbeat_at, state`,
      [identity.accountId, identity.executionId, identity.missionId, text(input.graphVersion), ownerId, leaseToken, ttlMs, JSON.stringify(safeData(input.state || {}))],
    );
    if (!result.rows.length) {
      const current = await getPool().query(
        `SELECT account_id, execution_id, mission_id, status, revision, lease_owner, lease_expires_at
         FROM ${tables.executionRuns} WHERE account_id=$1 AND execution_id=$2`,
        [identity.accountId, identity.executionId],
      );
      return { ok: true, enabled: true, acquired: false, ...identity, current: current.rows[0] || null };
    }
    return { ok: true, enabled: true, acquired: true, ...identity, ownerId, leaseToken, ttlMs, row: result.rows[0] };
  }

  async function heartbeatExecutionLease(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    const leaseToken = text(input.leaseToken);
    const ttlMs = Math.max(15000, Math.min(10 * 60 * 1000, number(input.ttlMs, 90000)));
    if (!enabled) return { ok: true, enabled: false, renewed: true, ...identity };
    await ensureSchema();
    const result = await getPool().query(
      `UPDATE ${tables.executionRuns}
       SET heartbeat_at=NOW(), lease_expires_at=NOW() + ($4 * INTERVAL '1 millisecond'), updated_at=NOW()
       WHERE account_id=$1 AND execution_id=$2 AND lease_token=$3 AND status='running' AND lease_expires_at > NOW()
       RETURNING revision, lease_expires_at`,
      [identity.accountId, identity.executionId, leaseToken, ttlMs],
    );
    return { ok: true, enabled: true, renewed: result.rows.length === 1, ...identity, row: result.rows[0] || null };
  }

  async function appendExecutionTransition(input = {}) {
    const transition = normalizeExecutionTransition(input);
    if (!enabled) return { ok: true, enabled: false, sequence: number(input.sequence, 0), transition };
    await ensureSchema();
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const revision = await client.query(
        `UPDATE ${tables.executionRuns}
         SET revision=revision+1, heartbeat_at=NOW(), updated_at=NOW(), state=state || $4::jsonb
         WHERE account_id=$1 AND execution_id=$2 AND lease_token=$3 AND lease_expires_at > NOW() AND status='running'
         RETURNING revision`,
        [transition.accountId, transition.executionId, transition.leaseToken, JSON.stringify({ lastEventType: transition.eventType, lastWorkPackageId: transition.workPackageId, lastStatus: transition.status })],
      );
      if (!revision.rows.length) {
        const error = new Error("Execution transition rejected because the database lease is missing or expired.");
        error.code = "WORKFLOW_EXECUTION_LEASE_LOST";
        throw error;
      }
      const sequence = Number(revision.rows[0].revision || 0);
      const eventId = stableId("execution_event", [transition.accountId, transition.executionId, sequence]);
      await client.query(
        `INSERT INTO ${tables.executionEvents}
         (event_id, account_id, execution_id, mission_id, sequence, event_type, work_package_id, status, payload, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
        [eventId, transition.accountId, transition.executionId, transition.missionId, sequence, transition.eventType, transition.workPackageId, transition.status, JSON.stringify(transition.payload), transition.createdAt],
      );
      if (transition.workPackageId) {
        await client.query(
          `INSERT INTO ${tables.workPackages}
           (account_id, execution_id, mission_id, work_package_id, stage_key, status, attempts, assignee_id, artifact_id, depends_on, acceptance, error, started_at, ended_at, updated_at, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,NOW(),$15::jsonb)
           ON CONFLICT (account_id, execution_id, work_package_id) DO UPDATE SET
             stage_key=EXCLUDED.stage_key, status=EXCLUDED.status, attempts=EXCLUDED.attempts,
             assignee_id=EXCLUDED.assignee_id, artifact_id=EXCLUDED.artifact_id,
             depends_on=EXCLUDED.depends_on, acceptance=EXCLUDED.acceptance, error=EXCLUDED.error,
             started_at=COALESCE(${tables.workPackages}.started_at, EXCLUDED.started_at), ended_at=EXCLUDED.ended_at,
             updated_at=NOW(), data=${tables.workPackages}.data || EXCLUDED.data`,
          [transition.accountId, transition.executionId, transition.missionId, transition.workPackageId, transition.stageKey, transition.status, transition.attempts, transition.assigneeId, transition.artifactId, JSON.stringify(transition.dependsOn), transition.acceptance ? JSON.stringify(transition.acceptance) : null, transition.error ? JSON.stringify(transition.error) : null, transition.startedAt, transition.endedAt, JSON.stringify(safeData({ run: input.run || {}, workPackage: input.workPackage || {}, payload: transition.payload, artifact: transition.artifact }))],
        );
      }
      if (transition.artifactId && transition.workPackageId) {
        const generatedFile = Array.isArray(transition.artifact?.generatedFiles) ? transition.artifact.generatedFiles[0] : null;
        const relationId = stableId("artifact_relation", [transition.accountId, transition.executionId, transition.workPackageId, transition.artifactId]);
        await client.query(
          `INSERT INTO ${tables.artifactRelations}
           (account_id, relation_id, execution_id, mission_id, work_package_id, artifact_id, artifact_type, status, path, checksum, created_at, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
           ON CONFLICT (account_id, relation_id) DO UPDATE SET status=EXCLUDED.status, path=EXCLUDED.path, checksum=EXCLUDED.checksum, data=EXCLUDED.data`,
          [transition.accountId, relationId, transition.executionId, transition.missionId, transition.workPackageId, transition.artifactId, text(transition.artifact?.type || transition.artifact?.kind), transition.status, text(transition.artifact?.outputDir || generatedFile?.path), text(generatedFile?.sha256), transition.createdAt, JSON.stringify(transition.artifact)],
        );
      }
      if (transition.acceptance && transition.workPackageId) {
        const acceptanceId = stableId("acceptance", [transition.accountId, transition.executionId, transition.workPackageId, transition.attempts, transition.acceptance.generatedAt || transition.createdAt]);
        await client.query(
          `INSERT INTO ${tables.acceptanceRuns}
           (account_id, acceptance_id, execution_id, mission_id, work_package_id, attempt, status, passed, score, failed_count, created_at, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
           ON CONFLICT (account_id, acceptance_id) DO UPDATE SET status=EXCLUDED.status, passed=EXCLUDED.passed, score=EXCLUDED.score, failed_count=EXCLUDED.failed_count, data=EXCLUDED.data`,
          [transition.accountId, acceptanceId, transition.executionId, transition.missionId, transition.workPackageId, transition.attempts, text(transition.acceptance.status), transition.acceptance.passed === true, number(transition.acceptance.score), Array.isArray(transition.acceptance.failed) ? transition.acceptance.failed.length : 0, transition.createdAt, JSON.stringify(transition.acceptance)],
        );
      }
      if (transition.fromWorkPackageId && transition.toWorkPackageId) {
        const handoffId = stableId("handoff", [transition.accountId, transition.executionId, transition.fromWorkPackageId, transition.toWorkPackageId]);
        await client.query(
          `INSERT INTO ${tables.handoffs}
           (account_id, handoff_id, execution_id, mission_id, from_work_package_id, to_work_package_id, status, created_at, completed_at, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
           ON CONFLICT (account_id, handoff_id) DO UPDATE SET status=EXCLUDED.status, completed_at=EXCLUDED.completed_at, data=${tables.handoffs}.data || EXCLUDED.data`,
          [transition.accountId, handoffId, transition.executionId, transition.missionId, transition.fromWorkPackageId, transition.toWorkPackageId, transition.status, transition.createdAt, transition.status === "completed" ? transition.createdAt : null, JSON.stringify(transition.payload)],
        );
      }
      await client.query("COMMIT");
      return { ok: true, enabled: true, sequence, eventId, transition };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function completeExecutionLease(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    if (!enabled) return { ok: true, enabled: false, completed: true, ...identity };
    await ensureSchema();
    const status = ["completed", "blocked", "failed", "cancelled"].includes(text(input.status)) ? text(input.status) : "completed";
    const result = await getPool().query(
      `UPDATE ${tables.executionRuns}
       SET status=$4, lease_owner='', lease_token='', lease_expires_at=NULL, heartbeat_at=NOW(), completed_at=CASE WHEN $4='completed' THEN NOW() ELSE completed_at END, updated_at=NOW(), state=state || $5::jsonb
       WHERE account_id=$1 AND execution_id=$2 AND ($3='' OR lease_token=$3)
       RETURNING revision, status, completed_at`,
      [identity.accountId, identity.executionId, text(input.leaseToken), status, JSON.stringify(safeData(input.state || {}))],
    );
    return { ok: true, enabled: true, completed: result.rows.length === 1, ...identity, row: result.rows[0] || null };
  }

  async function loadExecutionProjection(input = {}) {
    const identity = normalizeExecutionIdentity(input);
    if (!enabled) return { ok: true, enabled: false, ...identity, execution: null, workPackages: [], events: [], artifacts: [], acceptanceRuns: [], handoffs: [] };
    await ensureSchema();
    const [execution, workPackages, events, artifacts, acceptanceRuns, handoffs] = await Promise.all([
      getPool().query(`SELECT * FROM ${tables.executionRuns} WHERE account_id=$1 AND execution_id=$2`, [identity.accountId, identity.executionId]),
      getPool().query(`SELECT * FROM ${tables.workPackages} WHERE account_id=$1 AND execution_id=$2 ORDER BY updated_at ASC`, [identity.accountId, identity.executionId]),
      getPool().query(`SELECT * FROM ${tables.executionEvents} WHERE account_id=$1 AND execution_id=$2 ORDER BY sequence ASC`, [identity.accountId, identity.executionId]),
      getPool().query(`SELECT * FROM ${tables.artifactRelations} WHERE account_id=$1 AND execution_id=$2 ORDER BY created_at ASC`, [identity.accountId, identity.executionId]),
      getPool().query(`SELECT * FROM ${tables.acceptanceRuns} WHERE account_id=$1 AND execution_id=$2 ORDER BY created_at ASC`, [identity.accountId, identity.executionId]),
      getPool().query(`SELECT * FROM ${tables.handoffs} WHERE account_id=$1 AND execution_id=$2 ORDER BY created_at ASC`, [identity.accountId, identity.executionId]),
    ]);
    return { ok: true, enabled: true, ...identity, execution: execution.rows[0] || null, workPackages: workPackages.rows, events: events.rows, artifacts: artifacts.rows, acceptanceRuns: acceptanceRuns.rows, handoffs: handoffs.rows };
  }

  async function listRecoverableExecutions(input = {}) {
    if (!enabled) return { ok: true, enabled: false, executions: [] };
    await ensureSchema();
    const accountId = text(input.accountId);
    const values = [];
    let accountClause = "";
    if (accountId) {
      values.push(accountId);
      accountClause = `AND account_id=$${values.length}`;
    }
    const result = await getPool().query(
      `SELECT account_id, execution_id, mission_id, graph_version, status, revision, lease_owner, lease_expires_at, heartbeat_at, state
       FROM ${tables.executionRuns}
       WHERE status IN ('running','resuming') AND (lease_expires_at IS NULL OR lease_expires_at < NOW()) ${accountClause}
       ORDER BY updated_at ASC
       LIMIT 100`,
      values,
    );
    return { ok: true, enabled: true, executions: result.rows };
  }

  async function executionHealth(input = {}) {
    const accountId = text(input.accountId);
    const thresholds = executionHealthThresholds(input.thresholds || {}, env);
    if (!enabled) {
      return {
        enabled: false,
        mode,
        ...buildExecutionHealthResult({}, { accountId, thresholds, env }),
      };
    }
    await ensureSchema();
    const accountClause = accountId ? "AND run.account_id=$5" : "";
    const result = await getPool().query(
      `WITH last_events AS (
         SELECT account_id, execution_id, MAX(created_at) AS last_event_at
         FROM ${tables.executionEvents}
         GROUP BY account_id, execution_id
       ), active AS (
         SELECT
           run.lease_expires_at,
           GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(run.heartbeat_at, run.updated_at, run.started_at, NOW()))) * 1000) AS heartbeat_age_ms,
           GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(event.last_event_at, run.updated_at, run.started_at, NOW()))) * 1000) AS event_lag_ms
         FROM ${tables.executionRuns} run
         LEFT JOIN last_events event ON event.account_id=run.account_id AND event.execution_id=run.execution_id
         WHERE run.status IN ('running','resuming') ${accountClause}
       )
       SELECT
         COUNT(*)::int AS active_count,
         COUNT(*) FILTER (WHERE lease_expires_at IS NULL OR lease_expires_at <= NOW())::int AS recoverable_count,
         COUNT(*) FILTER (WHERE heartbeat_age_ms >= $1)::int AS heartbeat_warn_count,
         COUNT(*) FILTER (WHERE heartbeat_age_ms >= $2)::int AS heartbeat_critical_count,
         COUNT(*) FILTER (WHERE event_lag_ms >= $3)::int AS event_lag_warn_count,
         COUNT(*) FILTER (WHERE event_lag_ms >= $4)::int AS event_lag_critical_count,
         COALESCE(MAX(heartbeat_age_ms), 0) AS oldest_heartbeat_age_ms,
         COALESCE(MAX(event_lag_ms), 0) AS oldest_event_lag_ms
       FROM active`,
      accountId
        ? [thresholds.heartbeatWarnMs, thresholds.heartbeatCriticalMs, thresholds.eventLagWarnMs, thresholds.eventLagCriticalMs, accountId]
        : [thresholds.heartbeatWarnMs, thresholds.heartbeatCriticalMs, thresholds.eventLagWarnMs, thresholds.eventLagCriticalMs],
    );
    const row = result.rows[0] || {};
    return {
      enabled: true,
      mode,
      ...buildExecutionHealthResult({
        activeCount: row.active_count,
        recoverableCount: row.recoverable_count,
        heartbeatWarnCount: row.heartbeat_warn_count,
        heartbeatCriticalCount: row.heartbeat_critical_count,
        eventLagWarnCount: row.event_lag_warn_count,
        eventLagCriticalCount: row.event_lag_critical_count,
        oldestHeartbeatAgeMs: row.oldest_heartbeat_age_ms,
        oldestEventLagMs: row.oldest_event_lag_ms,
      }, { accountId, thresholds, env }),
    };
  }

  function dispatchWorkspaceNotification(message = {}) {
    if (message.channel !== notificationChannel) return;
    let event = null;
    try {
      event = JSON.parse(String(message.payload || "{}"));
    } catch (error) {
      logger.warn?.("Workflow Postgres notification payload was invalid JSON", error);
      return;
    }
    if (event?.kind !== "workspace.updated" || !text(event.accountId)) return;
    for (const handler of notificationHandlers) {
      Promise.resolve()
        .then(() => handler(cloneJson(event)))
        .catch((error) => logger.warn?.("Workflow Postgres notification handler failed", error));
    }
  }

  function scheduleNotificationReconnect() {
    if (notificationClosed || !enabled || !notificationHandlers.size || notificationReconnectTimer) return;
    notificationReconnectTimer = setTimeout(() => {
      notificationReconnectTimer = null;
      startNotificationListener().catch((error) => {
        logger.warn?.("Workflow Postgres notification reconnect failed", error);
        scheduleNotificationReconnect();
      });
    }, 1000);
    notificationReconnectTimer.unref?.();
  }

  async function stopNotificationListener() {
    if (notificationReconnectTimer) clearTimeout(notificationReconnectTimer);
    notificationReconnectTimer = null;
    const client = notificationClient;
    notificationClient = null;
    if (client) {
      try {
        await client.end();
      } catch (error) {
        logger.warn?.("Workflow Postgres notification listener close failed", error);
      }
    }
  }

  async function startNotificationListener() {
    if (!enabled || notificationClosed || !notificationHandlers.size || notificationClient) return;
    if (notificationStarting) return notificationStarting;
    notificationStarting = (async () => {
      const { Client } = requirePg();
      const client = new Client(connectionOptions());
      client.on("notification", dispatchWorkspaceNotification);
      client.on("error", (error) => {
        logger.warn?.("Workflow Postgres notification listener failed", error);
        if (notificationClient === client) notificationClient = null;
        scheduleNotificationReconnect();
      });
      client.on("end", () => {
        if (notificationClient === client) notificationClient = null;
        scheduleNotificationReconnect();
      });
      try {
        await client.connect();
        await client.query(`LISTEN ${notificationChannel}`);
        if (notificationClosed || !notificationHandlers.size) {
          await client.end();
          return;
        }
        notificationClient = client;
      } catch (error) {
        try { await client.end(); } catch {}
        scheduleNotificationReconnect();
        throw error;
      }
    })().finally(() => {
      notificationStarting = null;
    });
    return notificationStarting;
  }

  async function publishWorkspaceUpdate(input = {}) {
    const accountId = text(input.accountId);
    if (!accountId) {
      const error = new Error("Workspace notification requires accountId.");
      error.code = "WORKFLOW_NOTIFICATION_ACCOUNT_REQUIRED";
      throw error;
    }
    const event = {
      kind: "workspace.updated",
      accountId: accountId.slice(0, 256),
      revision: text(input.revision).slice(0, 256),
      reason: text(input.reason).slice(0, 256),
      sourceInstanceId: text(input.sourceInstanceId).slice(0, 256),
      publishedAt: new Date().toISOString(),
    };
    if (!enabled) return { ok: true, enabled: false, published: false, event };
    const payload = JSON.stringify(event);
    if (Buffer.byteLength(payload, "utf8") > 7900) {
      const error = new Error("Workspace notification exceeds the Postgres payload limit.");
      error.code = "WORKFLOW_NOTIFICATION_TOO_LARGE";
      throw error;
    }
    await getPool().query("SELECT pg_notify($1, $2)", [notificationChannel, payload]);
    return { ok: true, enabled: true, published: true, event };
  }

  async function subscribeWorkspaceUpdates(handler) {
    if (typeof handler !== "function") throw new TypeError("Workspace notification subscriber must be a function.");
    if (!enabled) return async () => {};
    notificationClosed = false;
    notificationHandlers.add(handler);
    try {
      await startNotificationListener();
    } catch (error) {
      notificationHandlers.delete(handler);
      throw error;
    }
    let active = true;
    return async () => {
      if (!active) return;
      active = false;
      notificationHandlers.delete(handler);
      if (!notificationHandlers.size) await stopNotificationListener();
    };
  }

  async function readiness() {
    if (!enabled) return { ok: true, enabled: false, mode };
    await ensureSchema();
    await getPool().query("SELECT 1 AS ready");
    return { ok: true, enabled: true, mode };
  }

  async function heartbeatRuntimeInstance(input = {}) {
    const instanceId = text(input.instanceId);
    if (!instanceId) {
      const error = new Error("Runtime instance heartbeat requires instanceId.");
      error.code = "WORKFLOW_RUNTIME_INSTANCE_ID_REQUIRED";
      throw error;
    }
    if (!enabled) return { ok: true, enabled: false, mode, instance: null };
    await ensureSchema();
    const startedAt = input.startedAt ? new Date(input.startedAt) : new Date();
    const result = await getPool().query(
      `INSERT INTO ${tables.runtimeInstances}
       (instance_id, role, hostname, process_id, started_at, heartbeat_at, draining, metadata)
       VALUES ($1,$2,$3,$4,$5,NOW(),$6,$7::jsonb)
       ON CONFLICT (instance_id) DO UPDATE SET
         role=EXCLUDED.role,
         hostname=EXCLUDED.hostname,
         process_id=EXCLUDED.process_id,
         started_at=EXCLUDED.started_at,
         heartbeat_at=NOW(),
         draining=EXCLUDED.draining,
         metadata=EXCLUDED.metadata
       RETURNING instance_id, role, hostname, process_id, started_at, heartbeat_at, draining, metadata`,
      [
        instanceId,
        text(input.role, "replica"),
        text(input.hostname),
        Math.max(0, Math.trunc(number(input.processId))),
        Number.isNaN(startedAt.getTime()) ? new Date() : startedAt,
        input.draining === true,
        JSON.stringify(safeData(input.metadata || {})),
      ],
    );
    const row = result.rows[0];
    return {
      ok: true,
      enabled: true,
      mode,
      instance: {
        instanceId: row.instance_id,
        role: row.role,
        hostname: row.hostname,
        processId: number(row.process_id),
        startedAt: row.started_at,
        heartbeatAt: row.heartbeat_at,
        draining: Boolean(row.draining),
        metadata: cloneJson(row.metadata || {}),
      },
    };
  }

  async function markRuntimeInstanceDraining(input = {}) {
    const instanceId = text(typeof input === "string" ? input : input.instanceId);
    if (!instanceId || !enabled) return { ok: true, enabled, mode, updated: false };
    await ensureSchema();
    const result = await getPool().query(
      `UPDATE ${tables.runtimeInstances}
       SET draining=TRUE, heartbeat_at=NOW()
       WHERE instance_id=$1`,
      [instanceId],
    );
    return { ok: true, enabled: true, mode, updated: result.rowCount > 0 };
  }

  async function listRuntimeInstances(input = {}) {
    if (!enabled) return { ok: true, enabled: false, mode, instances: [] };
    await ensureSchema();
    const staleAfterMs = Math.max(5000, Math.min(10 * 60 * 1000, number(input.staleAfterMs, 30000)));
    const result = await getPool().query(
      `SELECT instance_id, role, hostname, process_id, started_at, heartbeat_at, draining, metadata,
              GREATEST(0, EXTRACT(EPOCH FROM (NOW() - heartbeat_at)) * 1000)::bigint AS heartbeat_age_ms
       FROM ${tables.runtimeInstances}
       ORDER BY heartbeat_at DESC, instance_id ASC
       LIMIT 100`,
    );
    return {
      ok: true,
      enabled: true,
      mode,
      staleAfterMs,
      instances: result.rows.map((row) => {
        const heartbeatAgeMs = number(row.heartbeat_age_ms);
        return {
          instanceId: row.instance_id,
          role: row.role,
          hostname: row.hostname,
          processId: number(row.process_id),
          startedAt: row.started_at,
          heartbeatAt: row.heartbeat_at,
          heartbeatAgeMs,
          draining: Boolean(row.draining),
          status: row.draining ? "draining" : heartbeatAgeMs > staleAfterMs ? "stale" : "active",
          metadata: cloneJson(row.metadata || {}),
        };
      }),
    };
  }

  async function health() {
    if (!enabled) return { ok: true, enabled: false, mode };
    await ensureSchema();
    const counts = {};
    for (const [key, table] of Object.entries(tables)) {
      const result = await getPool().query(`SELECT COUNT(*)::int AS count FROM ${table}`);
      counts[key] = Number(result.rows[0]?.count || 0);
    }
    return {
      ok: true,
      enabled: true,
      mode,
      counts,
      executions: await executionHealth(),
      executionSlots: await executionSlotHealth(),
    };
  }

  async function close() {
    notificationClosed = true;
    notificationHandlers.clear();
    queued = null;
    queuedAccountWorkspaces.clear();
    await stopNotificationListener();
    if (pool) await pool.end();
    pool = null;
    ready = false;
    schemaPromise = null;
  }

  return {
    enabled,
    mode,
    tables,
    saveSnapshot,
    saveRootControlState,
    loadRootControlState,
    saveAccountWorkspace,
    loadAccountWorkspace,
    loadOrganizationDirectory,
    listAccountWorkspaces,
    schedule,
    scheduleAccountWorkspace,
    acquireExecutionSlot,
    heartbeatExecutionSlot,
    releaseExecutionSlot,
    executionSlotHealth,
    acquireExecutionLease,
    heartbeatExecutionLease,
    appendExecutionTransition,
    completeExecutionLease,
    loadExecutionProjection,
    listRecoverableExecutions,
    executionHealth,
    publishWorkspaceUpdate,
    subscribeWorkspaceUpdates,
    readiness,
    heartbeatRuntimeInstance,
    markRuntimeInstanceDraining,
    listRuntimeInstances,
    notificationChannel,
    health,
    close,
  };
}

module.exports = {
  buildExecutionHealthResult,
  createWorkflowExecutionMemoryJournal,
  createWorkflowPostgresMirror,
  executionHealthThresholds,
  extractWorkflowPostgresSnapshot,
  normalizeExecutionIdentity,
  normalizeExecutionTransition,
  workflowPostgresDatabaseUrl,
  workflowPostgresMode,
  workflowPostgresNotificationChannel,
  workflowPostgresSchemaStatements,
  workflowPostgresTableNames,
  workflowWorkspaceContentHash,
};
