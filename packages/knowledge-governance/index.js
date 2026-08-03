"use strict";

const crypto = require("crypto");

const CLASSIFICATION_ORDER = ["public", "internal", "confidential", "restricted"];

function text(value = "") {
  return String(value || "").trim();
}

function normalizeClassification(value = "internal") {
  const normalized = text(value).toLowerCase();
  return CLASSIFICATION_ORDER.includes(normalized) ? normalized : "internal";
}

function contentHash(document = {}) {
  const canonical = JSON.stringify({
    title: text(document.title),
    type: text(document.type),
    source: text(document.source),
    status: text(document.status),
    tags: Array.isArray(document.tags) ? document.tags.map(text) : [],
    aliases: Array.isArray(document.aliases) ? document.aliases.map(text) : [],
    question: text(document.question),
    answer: text(document.answer),
    content: text(document.content),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function inspectKnowledgeSecurity(document = {}) {
  const value = [
    document.title,
    document.question,
    document.answer,
    document.content,
    ...(Array.isArray(document.tags) ? document.tags : []),
  ].map(text).filter(Boolean).join("\n");
  const findings = [];
  const add = (code, classification) => {
    if (!findings.some((finding) => finding.code === code)) findings.push({ code, classification });
  };
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(value)) add("PRIVATE_KEY_MATERIAL", "restricted");
  if (/(?:api[_ -]?key|access[_ -]?token|client[_ -]?secret|smtp[_ -]?password|password)\s*[:=]\s*["']?[A-Za-z0-9_\-/.+=]{12,}/i.test(value)) {
    add("SECRET_CREDENTIAL_MATERIAL", "restricted");
  }
  if (/\b1[3-9]\d{9}\b/.test(value)) add("PERSONAL_PHONE_NUMBER", "confidential");
  if (/\b\d{17}[\dXx]\b/.test(value)) add("PERSONAL_ID_NUMBER", "restricted");
  if (/(?:客户名单|薪资|工资|报价底价|成本价|未公开财务|商业机密|内部合同)/i.test(value)) add("BUSINESS_CONFIDENTIAL_CONTENT", "confidential");
  const classification = findings.reduce((current, finding) => (
    CLASSIFICATION_ORDER.indexOf(finding.classification) > CLASSIFICATION_ORDER.indexOf(current)
      ? finding.classification
      : current
  ), "internal");
  return {
    classification,
    findings,
    containsSecretMaterial: findings.some((finding) => ["PRIVATE_KEY_MATERIAL", "SECRET_CREDENTIAL_MATERIAL"].includes(finding.code)),
  };
}

function assertKnowledgeSafeToPersist(document = {}) {
  const security = inspectKnowledgeSecurity(document);
  if (security.containsSecretMaterial) {
    const error = new Error("Knowledge documents must not contain raw credentials or private keys.");
    error.code = "KNOWLEDGE_SECRET_MATERIAL_REJECTED";
    error.statusCode = 400;
    error.details = { findings: security.findings };
    throw error;
  }
  return security;
}

function assertKnowledgeWorkspaceAccess(document = {}, accountId = "") {
  const ownerAccountId = text(document.workspaceAccountId || document.accountId);
  const normalizedAccountId = text(accountId);
  if (ownerAccountId && (!normalizedAccountId || ownerAccountId !== normalizedAccountId)) {
    const error = new Error("Knowledge document does not belong to the active workspace.");
    error.code = "KNOWLEDGE_WORKSPACE_ACCESS_DENIED";
    error.statusCode = 403;
    error.details = { documentId: text(document.id) };
    throw error;
  }
  return true;
}

function governKnowledgeDocument(document = {}, context = {}) {
  const timestamp = text(context.updatedAt) || new Date().toISOString();
  const accountId = text(context.accountId || document.workspaceAccountId || document.accountId);
  const actorId = text(context.actorId || "system");
  const security = context.allowSecretMaterial ? inspectKnowledgeSecurity(document) : assertKnowledgeSafeToPersist(document);
  const requestedClassification = normalizeClassification(document.dataClassification || context.dataClassification || "internal");
  const classification = CLASSIFICATION_ORDER.indexOf(security.classification) > CLASSIFICATION_ORDER.indexOf(requestedClassification)
    ? security.classification
    : requestedClassification;
  const version = Math.max(1, Math.floor(Number(context.version || document.version || 1)));
  return {
    ...document,
    workspaceAccountId: accountId,
    version,
    dataClassification: classification,
    securityFindings: security.findings.map((finding) => finding.code),
    contentHash: contentHash(document),
    createdAt: text(document.createdAt) || timestamp,
    createdBy: text(document.createdBy) || actorId,
    updatedAt: timestamp,
    updatedBy: actorId,
  };
}

function ensureKnowledgeGovernanceCollections(data = {}) {
  data.knowledgeDocumentVersions = Array.isArray(data.knowledgeDocumentVersions) ? data.knowledgeDocumentVersions : [];
  data.knowledgeAuditEvents = Array.isArray(data.knowledgeAuditEvents) ? data.knowledgeAuditEvents : [];
  return data;
}

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number(value);
  const normalized = Number.isFinite(parsed) ? Math.floor(parsed) : fallback;
  return Math.max(minimum, Math.min(maximum, normalized));
}

function resolveKnowledgeRetentionPolicy(data = {}, options = {}) {
  const enterpriseAuditDays = data.enterprise?.auditPolicy?.retentionDays;
  const knowledgePolicy = data.enterprise?.knowledgePolicy || {};
  const versionRetentionDays = boundedInteger(
    options.versionRetentionDays
      || knowledgePolicy.versionRetentionDays
      || process.env.KNOWLEDGE_VERSION_RETENTION_DAYS,
    180,
    30,
    3650,
  );
  const auditRetentionDays = boundedInteger(
    options.auditRetentionDays
      || knowledgePolicy.auditRetentionDays
      || enterpriseAuditDays
      || process.env.KNOWLEDGE_AUDIT_RETENTION_DAYS,
    365,
    90,
    3650,
  );
  return {
    version: "knowledge-retention.v1",
    versionRetentionDays,
    auditRetentionDays,
    maxVersionRecords: boundedInteger(options.maxVersionRecords || knowledgePolicy.maxVersionRecords, 2000, 100, 50000),
    maxAuditRecords: boundedInteger(options.maxAuditRecords || knowledgePolicy.maxAuditRecords, 5000, 500, 100000),
  };
}

function recordTimestamp(record = {}) {
  const parsed = Date.parse(record.createdAt || record.updatedAt || "");
  return Number.isFinite(parsed) ? parsed : null;
}

function latestVersionIds(records = []) {
  const latest = new Map();
  for (const record of records) {
    const documentId = text(record.documentId);
    if (!documentId) continue;
    const current = latest.get(documentId);
    const recordVersion = Number(record.version || 0);
    const currentVersion = Number(current?.version || 0);
    const recordTime = recordTimestamp(record) || 0;
    const currentTime = recordTimestamp(current) || 0;
    if (!current || recordVersion > currentVersion || (recordVersion === currentVersion && recordTime > currentTime)) {
      latest.set(documentId, record);
    }
  }
  return new Set([...latest.values()].map((record) => record.id));
}

function retentionDigest(previousDigest = "", purgedVersions = [], purgedAuditEvents = []) {
  if (!purgedVersions.length && !purgedAuditEvents.length) return text(previousDigest);
  const evidence = {
    previousDigest: text(previousDigest),
    versions: purgedVersions.map((record) => ({
      id: text(record.id),
      documentId: text(record.documentId),
      version: Number(record.version || 0),
      contentHash: text(record.contentHash),
      createdAt: text(record.createdAt),
    })),
    auditEvents: purgedAuditEvents.map((record) => ({
      id: text(record.id),
      documentId: text(record.documentId),
      version: Number(record.version || 0),
      contentHash: text(record.contentHash),
      action: text(record.action),
      createdAt: text(record.createdAt),
    })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
}

function applyKnowledgeRetentionPolicy(data = {}, options = {}) {
  ensureKnowledgeGovernanceCollections(data);
  const policy = resolveKnowledgeRetentionPolicy(data, options);
  const appliedAt = text(options.appliedAt || options.now) || new Date().toISOString();
  const appliedAtMs = Date.parse(appliedAt);
  const clockMs = Number.isFinite(appliedAtMs) ? appliedAtMs : Date.now();
  const versionCutoff = clockMs - policy.versionRetentionDays * 24 * 60 * 60 * 1000;
  const auditCutoff = clockMs - policy.auditRetentionDays * 24 * 60 * 60 * 1000;
  const versionRecords = [...data.knowledgeDocumentVersions];
  const latestIds = latestVersionIds(versionRecords);
  const retainedVersions = [];
  const purgedVersions = [];
  for (const record of versionRecords) {
    const timestamp = recordTimestamp(record);
    if (latestIds.has(record.id) || timestamp === null || timestamp >= versionCutoff) retainedVersions.push(record);
    else purgedVersions.push(record);
  }
  const latestVersions = retainedVersions
    .filter((record) => latestIds.has(record.id))
    .sort((left, right) => (recordTimestamp(right) || 0) - (recordTimestamp(left) || 0));
  const historicalVersions = retainedVersions
    .filter((record) => !latestIds.has(record.id))
    .sort((left, right) => (recordTimestamp(right) || 0) - (recordTimestamp(left) || 0));
  const historicalCapacity = Math.max(0, policy.maxVersionRecords - latestVersions.length);
  if (historicalVersions.length > historicalCapacity) {
    purgedVersions.push(...historicalVersions.slice(historicalCapacity));
  }
  data.knowledgeDocumentVersions = [...latestVersions, ...historicalVersions.slice(0, historicalCapacity)]
    .sort((left, right) => (recordTimestamp(right) || 0) - (recordTimestamp(left) || 0));

  const retainedAudits = [];
  const purgedAuditEvents = [];
  for (const record of data.knowledgeAuditEvents) {
    const timestamp = recordTimestamp(record);
    if (timestamp === null || timestamp >= auditCutoff) retainedAudits.push(record);
    else purgedAuditEvents.push(record);
  }
  retainedAudits.sort((left, right) => (recordTimestamp(right) || 0) - (recordTimestamp(left) || 0));
  if (retainedAudits.length > policy.maxAuditRecords) {
    purgedAuditEvents.push(...retainedAudits.slice(policy.maxAuditRecords));
  }
  data.knowledgeAuditEvents = retainedAudits.slice(0, policy.maxAuditRecords);
  const previous = data.knowledgeRetention && typeof data.knowledgeRetention === "object" ? data.knowledgeRetention : {};
  data.knowledgeRetention = {
    ...policy,
    lastAppliedAt: appliedAt,
    lastPurgedVersionCount: purgedVersions.length,
    lastPurgedAuditCount: purgedAuditEvents.length,
    totalPurgedVersionCount: Number(previous.totalPurgedVersionCount || 0) + purgedVersions.length,
    totalPurgedAuditCount: Number(previous.totalPurgedAuditCount || 0) + purgedAuditEvents.length,
    retainedLatestDocumentCount: latestIds.size,
    purgeEvidenceDigest: retentionDigest(previous.purgeEvidenceDigest, purgedVersions, purgedAuditEvents),
  };
  return { policy, ...data.knowledgeRetention };
}

function recordKnowledgeMutation(data = {}, document = {}, context = {}) {
  ensureKnowledgeGovernanceCollections(data);
  const timestamp = text(context.createdAt) || new Date().toISOString();
  const action = text(context.action || "update");
  const actorId = text(context.actorId || document.updatedBy || "system");
  const accountId = text(context.accountId || document.workspaceAccountId);
  const snapshot = JSON.parse(JSON.stringify(document));
  const versionRecord = {
    id: `knowledge_version_${crypto.randomBytes(8).toString("hex")}`,
    documentId: text(document.id),
    version: Math.max(1, Number(document.version || 1)),
    workspaceAccountId: accountId,
    contentHash: text(document.contentHash) || contentHash(document),
    action,
    actorId,
    createdAt: timestamp,
    snapshot,
  };
  data.knowledgeDocumentVersions.unshift(versionRecord);
  const auditEvent = {
    id: `knowledge_audit_${crypto.randomBytes(8).toString("hex")}`,
    documentId: versionRecord.documentId,
    version: versionRecord.version,
    workspaceAccountId: accountId,
    action,
    actorId,
    contentHash: versionRecord.contentHash,
    dataClassification: normalizeClassification(document.dataClassification),
    securityFindings: Array.isArray(document.securityFindings) ? [...document.securityFindings] : [],
    createdAt: timestamp,
  };
  data.knowledgeAuditEvents.unshift(auditEvent);
  const retention = applyKnowledgeRetentionPolicy(data, {
    ...context.retentionPolicy,
    appliedAt: timestamp,
  });
  return { versionRecord, auditEvent, retention };
}

module.exports = {
  CLASSIFICATION_ORDER,
  applyKnowledgeRetentionPolicy,
  assertKnowledgeSafeToPersist,
  assertKnowledgeWorkspaceAccess,
  contentHash,
  ensureKnowledgeGovernanceCollections,
  governKnowledgeDocument,
  inspectKnowledgeSecurity,
  normalizeClassification,
  recordKnowledgeMutation,
  resolveKnowledgeRetentionPolicy,
};
