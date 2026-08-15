const crypto = require("crypto");

const {
  buildPluginSecurityReview,
  verifyPluginPackage,
} = require("../plugin-sdk");
const {
  normalizePluginManifest,
} = require("../plugin-runtime");

const PLUGIN_REGISTRY_PROTOCOL_VERSION = "lamboo.plugin-registry.v1";
const PLUGIN_SUBMISSION_STATES = Object.freeze([
  "draft",
  "review_pending",
  "changes_requested",
  "approved",
  "rejected",
  "published",
  "yanked",
]);
const PLUGIN_VISIBILITY = Object.freeze([
  "public",
  "organization",
  "workspace",
]);
const PLUGIN_CHANNELS = Object.freeze(["stable", "beta", "canary"]);
const PUBLISHER_TYPES = Object.freeze([
  "official",
  "verified_partner",
  "community",
  "private_enterprise",
]);

function nowIso() {
  return new Date().toISOString();
}

function normalizeId(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeStringList(value = []) {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return [...new Set(list.map((item) => String(item || "").trim()).filter(Boolean))];
}

function normalizeRegistryStore(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    protocolVersion: PLUGIN_REGISTRY_PROTOCOL_VERSION,
    publishers: Array.isArray(source.publishers) ? source.publishers : [],
    submissions: Array.isArray(source.submissions) ? source.submissions : [],
    entries: Array.isArray(source.entries) ? source.entries : [],
    auditEvents: Array.isArray(source.auditEvents) ? source.auditEvents.slice(0, 1000) : [],
    updatedAt: source.updatedAt || "",
  };
}

function ensurePluginRegistryStore(data = {}) {
  data.pluginRegistry = normalizeRegistryStore(data.pluginRegistry || {});
  return data.pluginRegistry;
}

function registryAudit(store = {}, event = {}) {
  store.auditEvents = Array.isArray(store.auditEvents) ? store.auditEvents : [];
  const record = {
    id: `plugin_audit_${crypto.randomUUID().slice(0, 12)}`,
    at: nowIso(),
    ...event,
  };
  store.auditEvents.unshift(record);
  store.auditEvents = store.auditEvents.slice(0, 1000);
  store.updatedAt = record.at;
  return record;
}

function normalizeTenantContext(value = {}) {
  return {
    organizationId: normalizeId(value.organizationId || value.organization_id || ""),
    workspaceId: normalizeId(value.workspaceId || value.workspace_id || ""),
    userId: normalizeId(value.userId || value.user_id || ""),
    roles: normalizeStringList(value.roles).map(normalizeId).filter(Boolean),
  };
}

function normalizePublisher(value = {}) {
  return {
    id: normalizeId(value.id || value.name),
    name: String(value.name || value.id || "").trim(),
    type: PUBLISHER_TYPES.includes(value.type) ? value.type : "community",
    status: ["pending", "verified", "suspended", "revoked"].includes(value.status)
      ? value.status
      : "pending",
    publicKeys: (Array.isArray(value.publicKeys) ? value.publicKeys : []).map((key) => ({
      keyId: String(key.keyId || "").trim(),
      algorithm: String(key.algorithm || "ed25519").trim().toLowerCase(),
      publicKeyPem: String(key.publicKeyPem || "").trim(),
      status: ["active", "revoked"].includes(key.status) ? key.status : "active",
      addedAt: key.addedAt || nowIso(),
    })).filter((key) => key.keyId && key.publicKeyPem),
    organizationIds: normalizeStringList(value.organizationIds).map(normalizeId).filter(Boolean),
    verifiedAt: value.verifiedAt || "",
    verifiedBy: String(value.verifiedBy || "").trim(),
    createdAt: value.createdAt || nowIso(),
  };
}

function registerPluginPublisher(store = {}, publisher = {}, actor = "system") {
  const normalized = normalizePublisher(publisher);
  if (!normalized.id || !normalized.name) {
    const error = new Error("Plugin publisher id and name are required.");
    error.code = "PLUGIN_PUBLISHER_IDENTITY_REQUIRED";
    throw error;
  }
  const existingIndex = store.publishers.findIndex((item) => normalizeId(item.id) === normalized.id);
  if (existingIndex >= 0) store.publishers.splice(existingIndex, 1, normalized);
  else store.publishers.push(normalized);
  registryAudit(store, { type: "publisher.registered", actor, publisherId: normalized.id, status: normalized.status });
  return normalized;
}

function publisherTrustStore(store = {}, publisherId = "") {
  const publisher = store.publishers.find((item) => normalizeId(item.id) === normalizeId(publisherId));
  if (!publisher || ["suspended", "revoked"].includes(publisher.status)) return {};
  return Object.fromEntries((publisher.publicKeys || [])
    .filter((key) => key.status === "active")
    .map((key) => [key.keyId, {
      publicKeyPem: key.publicKeyPem,
      trustLevel: publisher.status === "verified" ? "verified_publisher" : "registered_publisher",
    }]));
}

function normalizeVisibility(value = "public") {
  return PLUGIN_VISIBILITY.includes(value) ? value : "public";
}

function normalizeSubmissionAcl(value = {}, visibility = "public") {
  const acl = value && typeof value === "object" ? value : {};
  return {
    organizationIds: visibility === "public" ? [] : normalizeStringList(acl.organizationIds).map(normalizeId).filter(Boolean),
    workspaceIds: visibility === "workspace" ? normalizeStringList(acl.workspaceIds).map(normalizeId).filter(Boolean) : [],
    roles: normalizeStringList(acl.roles).map(normalizeId).filter(Boolean),
  };
}

function packageSecurityReview(envelope = {}, visibility = "public", approval = {}) {
  const manifest = normalizePluginManifest(envelope.manifest || {});
  const files = (envelope.files || []).map((file) => ({
    path: file.path,
    size: Number(file.size || 0),
    mode: Number(file.mode || 0),
    executable: Boolean(Number(file.mode || 0) & 0o111),
  }));
  const base = buildPluginSecurityReview({ manifest, files, visibility, approval });
  const packageFindings = [];
  for (const file of envelope.files || []) {
    const extension = String(file.path || "").split(".").pop()?.toLowerCase();
    if (!["js", "cjs", "mjs", "ts", "json", "md", "yaml", "yml"].includes(extension)) continue;
    if (Number(file.size || 0) > 1_000_000) continue;
    const text = Buffer.from(String(file.contentBase64 || ""), "base64").toString("utf8");
    if (/(?:BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY)/.test(text)) {
      packageFindings.push({ code: "PLUGIN_EMBEDDED_PRIVATE_KEY", severity: "blocked", path: file.path });
    }
    if (/(?:child_process|node:child_process|\bexecSync\s*\(|\bspawnSync\s*\()/.test(text)) {
      packageFindings.push({ code: "PLUGIN_PROCESS_EXECUTION_REVIEW_REQUIRED", severity: "manual_review", path: file.path });
    }
    if (/(?:\beval\s*\(|new\s+Function\s*\()/.test(text)) {
      packageFindings.push({ code: "PLUGIN_DYNAMIC_CODE_REVIEW_REQUIRED", severity: "manual_review", path: file.path });
    }
    if (/(?:process\.env\b)/.test(text)) {
      packageFindings.push({ code: "PLUGIN_SECRET_ACCESS_REVIEW_REQUIRED", severity: "manual_review", path: file.path });
    }
  }
  const approvedCodes = new Set(normalizeStringList(approval.approvedFindingCodes));
  const findings = [...base.findings, ...packageFindings];
  const unresolvedFindings = findings.filter((finding) => (
    finding.severity === "blocked" || !approvedCodes.has(finding.code)
  ));
  return {
    ...base,
    status: unresolvedFindings.some((finding) => finding.severity === "blocked")
      ? "blocked"
      : unresolvedFindings.some((finding) => finding.severity === "manual_review")
        ? "requires_manual_review" : "passed",
    findings,
    unresolvedFindings,
  };
}

function submitPluginPackage(store = {}, envelope = {}, options = {}) {
  const publisherId = normalizeId(options.publisherId || envelope.manifest?.publisher?.name || "");
  const publisher = store.publishers.find((item) => normalizeId(item.id) === publisherId);
  if (!publisher) {
    const error = new Error("Publisher must be registered before submitting a plugin.");
    error.code = "PLUGIN_PUBLISHER_NOT_REGISTERED";
    throw error;
  }
  const visibility = normalizeVisibility(options.visibility || "public");
  const acl = normalizeSubmissionAcl(options.acl || {}, visibility);
  if (visibility !== "public" && !acl.organizationIds.length) {
    const error = new Error("Private plugin submissions require an organization allowlist.");
    error.code = "PRIVATE_PLUGIN_ORGANIZATION_REQUIRED";
    throw error;
  }
  if (visibility === "workspace" && !acl.workspaceIds.length) {
    const error = new Error("Workspace-private plugin submissions require a workspace allowlist.");
    error.code = "PRIVATE_PLUGIN_WORKSPACE_REQUIRED";
    throw error;
  }
  const verification = verifyPluginPackage(envelope, {
    trustStore: publisherTrustStore(store, publisherId),
  });
  const securityReview = packageSecurityReview(envelope, visibility, options.securityApproval || {});
  const manifest = verification.manifest || normalizePluginManifest(envelope.manifest || {});
  const manifestPublisherId = normalizeId(manifest.publisher?.name || "");
  if (![publisher.id, normalizeId(publisher.name)].includes(manifestPublisherId)) {
    const error = new Error("Plugin manifest publisher does not match the signing publisher identity.");
    error.code = "PLUGIN_PUBLISHER_IDENTITY_MISMATCH";
    throw error;
  }
  const blocked = !verification.valid || securityReview.status === "blocked";
  const submission = {
    id: `plugin_submission_${crypto.randomUUID().slice(0, 12)}`,
    pluginId: manifest.id,
    version: manifest.version,
    channel: PLUGIN_CHANNELS.includes(manifest.channel) ? manifest.channel : "stable",
    publisherId,
    publisherType: publisher.type,
    visibility,
    acl,
    status: blocked ? "rejected" : "review_pending",
    manifest,
    package: {
      protocolVersion: envelope.protocolVersion || "",
      packageFormat: envelope.packageFormat || "",
      digest: verification.digest || envelope.digest || "",
      integrity: verification.integrity || envelope.integrity || "",
      signature: envelope.signature || {},
      artifactRef: String(options.artifactRef || "").trim(),
      fileCount: verification.fileCount || 0,
      totalBytes: verification.totalBytes || 0,
    },
    verification,
    securityReview,
    compatibility: {
      minLambooVersion: manifest.runtime?.minLambooVersion || "",
      maxLambooVersion: String(options.maxLambooVersion || "").trim(),
      operatingSystems: normalizeStringList(options.operatingSystems || ["darwin", "win32", "linux"]),
      architectures: normalizeStringList(options.architectures || ["arm64", "x64"]),
    },
    dependencies: normalizeStringList(manifest.dependencies),
    review: null,
    submittedBy: String(options.actor || "publisher"),
    submittedAt: nowIso(),
    updatedAt: nowIso(),
  };
  store.submissions.unshift(submission);
  registryAudit(store, {
    type: blocked ? "submission.blocked" : "submission.created",
    actor: submission.submittedBy,
    submissionId: submission.id,
    pluginId: submission.pluginId,
    version: submission.version,
    visibility,
  });
  return submission;
}

function findSubmission(store = {}, submissionId = "") {
  return store.submissions.find((item) => item.id === submissionId) || null;
}

function reviewPluginSubmission(store = {}, submissionId = "", review = {}) {
  const submission = findSubmission(store, submissionId);
  if (!submission) {
    const error = new Error("Plugin submission was not found.");
    error.code = "PLUGIN_SUBMISSION_NOT_FOUND";
    throw error;
  }
  if (!['review_pending', 'changes_requested'].includes(submission.status)) {
    const error = new Error("Only pending submissions can be reviewed.");
    error.code = "PLUGIN_SUBMISSION_NOT_REVIEWABLE";
    throw error;
  }
  const decision = ["approved", "changes_requested", "rejected"].includes(review.decision)
    ? review.decision
    : "changes_requested";
  const approvedFindingCodes = normalizeStringList(review.approvedFindingCodes);
  const unresolvedManual = (submission.securityReview?.unresolvedFindings || [])
    .filter((finding) => finding.severity === "manual_review" && !approvedFindingCodes.includes(finding.code));
  if (decision === "approved" && unresolvedManual.length) {
    const error = new Error("Manual security findings must be explicitly reviewed before approval.");
    error.code = "PLUGIN_SECURITY_FINDINGS_UNRESOLVED";
    error.details = unresolvedManual;
    throw error;
  }
  if (decision === "approved" && submission.verification?.valid !== true) {
    const error = new Error("Package verification must pass before approval.");
    error.code = "PLUGIN_PACKAGE_VERIFICATION_REQUIRED";
    throw error;
  }
  submission.status = decision;
  submission.review = {
    decision,
    reviewedBy: String(review.reviewedBy || "registry_reviewer"),
    reviewedAt: nowIso(),
    notes: String(review.notes || "").slice(0, 4000),
    approvedFindingCodes,
  };
  submission.updatedAt = submission.review.reviewedAt;
  registryAudit(store, {
    type: `submission.${decision}`,
    actor: submission.review.reviewedBy,
    submissionId,
    pluginId: submission.pluginId,
    version: submission.version,
  });
  return submission;
}

function releaseId(pluginId = "", version = "", channel = "stable") {
  return `${normalizeId(pluginId)}@${String(version)}#${channel}`;
}

function publishPluginSubmission(store = {}, submissionId = "", actor = "registry_publisher") {
  const submission = findSubmission(store, submissionId);
  if (!submission) {
    const error = new Error("Plugin submission was not found.");
    error.code = "PLUGIN_SUBMISSION_NOT_FOUND";
    throw error;
  }
  if (submission.status !== "approved") {
    const error = new Error("Only approved plugin submissions can be published.");
    error.code = "PLUGIN_SUBMISSION_APPROVAL_REQUIRED";
    throw error;
  }
  let entry = store.entries.find((item) => item.pluginId === submission.pluginId && item.visibility === submission.visibility
    && JSON.stringify(item.acl || {}) === JSON.stringify(submission.acl || {}));
  if (!entry) {
    entry = {
      id: `plugin_entry_${crypto.randomUUID().slice(0, 12)}`,
      pluginId: submission.pluginId,
      name: submission.manifest.name,
      publisherId: submission.publisherId,
      publisherType: submission.publisherType,
      visibility: submission.visibility,
      acl: submission.acl,
      status: "published",
      releases: [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    store.entries.unshift(entry);
  }
  const duplicate = entry.releases.find((item) => item.version === submission.version && item.channel === submission.channel);
  if (duplicate) {
    const error = new Error("This plugin version and channel have already been published.");
    error.code = "PLUGIN_RELEASE_ALREADY_EXISTS";
    throw error;
  }
  const release = {
    id: releaseId(submission.pluginId, submission.version, submission.channel),
    pluginId: submission.pluginId,
    version: submission.version,
    channel: submission.channel,
    status: "published",
    manifest: submission.manifest,
    package: submission.package,
    verification: submission.verification,
    securityReview: {
      ...submission.securityReview,
      status: "passed",
      reviewedBy: submission.review?.reviewedBy || "",
      reviewedAt: submission.review?.reviewedAt || "",
      approvedFindingCodes: submission.review?.approvedFindingCodes || [],
    },
    compatibility: submission.compatibility,
    dependencies: submission.dependencies,
    submissionId: submission.id,
    publishedBy: actor,
    publishedAt: nowIso(),
  };
  entry.releases.push(release);
  entry.updatedAt = release.publishedAt;
  submission.status = "published";
  submission.publishedAt = release.publishedAt;
  submission.updatedAt = release.publishedAt;
  registryAudit(store, {
    type: "release.published",
    actor,
    entryId: entry.id,
    releaseId: release.id,
    pluginId: release.pluginId,
    version: release.version,
    visibility: entry.visibility,
  });
  return { entry, release };
}

function entryVisibleToContext(entry = {}, context = {}) {
  if (entry.status !== "published") return false;
  if (entry.visibility === "public") return true;
  const tenant = normalizeTenantContext(context);
  if (!tenant.organizationId || !(entry.acl?.organizationIds || []).includes(tenant.organizationId)) return false;
  if (entry.visibility === "workspace" && !(entry.acl?.workspaceIds || []).includes(tenant.workspaceId)) return false;
  if ((entry.acl?.roles || []).length && !tenant.roles.some((role) => entry.acl.roles.includes(role))) return false;
  return true;
}

function parseVersion(value = "") {
  const match = String(value || "").trim().match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] || "" };
}

function compareVersions(left = "", right = "") {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return String(left).localeCompare(String(right), undefined, { numeric: true });
  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.prerelease === b.prerelease) return 0;
  if (!a.prerelease) return 1;
  if (!b.prerelease) return -1;
  return a.prerelease.localeCompare(b.prerelease, undefined, { numeric: true });
}

function versionSatisfies(version = "", range = "") {
  if (!range || range === "*" || range === "latest") return Boolean(parseVersion(version));
  const normalized = String(range).trim();
  if (normalized.startsWith("^")) {
    const base = parseVersion(normalized.slice(1));
    const candidate = parseVersion(version);
    return Boolean(base && candidate && compareVersions(version, normalized.slice(1)) >= 0 && candidate.major === base.major);
  }
  if (normalized.startsWith("~")) {
    const base = parseVersion(normalized.slice(1));
    const candidate = parseVersion(version);
    return Boolean(base && candidate && compareVersions(version, normalized.slice(1)) >= 0
      && candidate.major === base.major && candidate.minor === base.minor);
  }
  if (normalized.startsWith(">=")) return compareVersions(version, normalized.slice(2)) >= 0;
  return compareVersions(version, normalized) === 0;
}

function releaseCompatible(release = {}, runtime = {}) {
  const lambooVersion = String(runtime.lambooVersion || "0.0.0");
  const platform = String(runtime.platform || process.platform);
  const arch = String(runtime.arch || process.arch);
  const compatibility = release.compatibility || {};
  const minOk = !compatibility.minLambooVersion || compareVersions(lambooVersion, compatibility.minLambooVersion) >= 0;
  const maxOk = !compatibility.maxLambooVersion || compareVersions(lambooVersion, compatibility.maxLambooVersion) <= 0;
  const osOk = !(compatibility.operatingSystems || []).length || compatibility.operatingSystems.includes(platform);
  const archOk = !(compatibility.architectures || []).length || compatibility.architectures.includes(arch);
  return {
    compatible: minOk && maxOk && osOk && archOk,
    minOk,
    maxOk,
    osOk,
    archOk,
    lambooVersion,
    platform,
    arch,
  };
}

function catalogForTenant(store = {}, context = {}, runtime = {}) {
  return store.entries
    .filter((entry) => entryVisibleToContext(entry, context))
    .map((entry) => {
      const releases = entry.releases
        .filter((release) => release.status === "published")
        .map((release) => ({ ...release, compatibilityCheck: releaseCompatible(release, runtime) }))
        .sort((left, right) => compareVersions(right.version, left.version));
      const latest = releases.find((release) => release.channel === "stable" && release.compatibilityCheck.compatible)
        || releases.find((release) => release.compatibilityCheck.compatible)
        || null;
      return {
        ...entry,
        releases,
        latestRelease: latest,
        installable: Boolean(latest && latest.verification?.valid && latest.securityReview?.status === "passed"),
      };
    });
}

function normalizePluginInstallation(value = {}) {
  return {
    pluginId: normalizeId(value.pluginId || value.id),
    workspaceId: normalizeId(value.workspaceId || ""),
    status: String(value.status || "installed"),
    currentRelease: value.currentRelease || null,
    rollbackHistory: Array.isArray(value.rollbackHistory) ? value.rollbackHistory.slice(0, 20) : [],
    installHistory: Array.isArray(value.installHistory) ? value.installHistory.slice(0, 100) : [],
    installedAt: value.installedAt || nowIso(),
    installedBy: String(value.installedBy || "owner"),
    updatedAt: value.updatedAt || nowIso(),
  };
}

function parseDependency(value = "") {
  const text = String(value || "").trim();
  const separator = text.lastIndexOf("@");
  if (separator > 0) return { pluginId: normalizeId(text.slice(0, separator)), range: text.slice(separator + 1) || "*" };
  return { pluginId: normalizeId(text), range: "*" };
}

function dependencyIssues(release = {}, installations = []) {
  const issues = [];
  for (const dependencyText of release.dependencies || []) {
    const dependency = parseDependency(dependencyText);
    const installed = installations.find((item) => normalizeId(item.pluginId) === dependency.pluginId);
    if (!installed?.currentRelease) {
      issues.push({ code: "PLUGIN_DEPENDENCY_NOT_INSTALLED", ...dependency });
    } else if (!versionSatisfies(installed.currentRelease.version, dependency.range)) {
      issues.push({
        code: "PLUGIN_DEPENDENCY_VERSION_MISMATCH",
        ...dependency,
        installedVersion: installed.currentRelease.version,
      });
    }
  }
  return issues;
}

function installPublishedPlugin({ store = {}, installations = [], pluginId = "", version = "", channel = "stable", context = {}, runtime = {}, smokeTest = {}, actor = "owner" } = {}) {
  const entry = catalogForTenant(store, context, runtime).find((item) => item.pluginId === normalizeId(pluginId));
  if (!entry) return { status: "blocked", code: "PLUGIN_NOT_VISIBLE_TO_TENANT" };
  const release = entry.releases.find((item) => item.version === version && item.channel === channel)
    || entry.latestRelease;
  if (!release) return { status: "blocked", code: "PLUGIN_COMPATIBLE_RELEASE_NOT_FOUND" };
  if (!release.verification?.valid || release.securityReview?.status !== "passed") {
    return { status: "blocked", code: "PLUGIN_RELEASE_NOT_PRODUCTION_READY" };
  }
  const dependencies = dependencyIssues(release, installations);
  if (dependencies.length) return { status: "blocked", code: "PLUGIN_DEPENDENCIES_UNSATISFIED", issues: dependencies };
  if (smokeTest.status !== "passed") return { status: "blocked", code: "PLUGIN_INSTALL_SMOKE_TEST_REQUIRED" };
  const runtimeRegistered = smokeTest.runtimeRegistered === true;
  const workspaceId = normalizeTenantContext(context).workspaceId;
  let installation = installations.find((item) => normalizeId(item.pluginId) === release.pluginId && normalizeId(item.workspaceId) === workspaceId);
  if (installation?.currentRelease && !runtimeRegistered) {
    return {
      status: "blocked",
      code: "PLUGIN_UPDATE_RUNTIME_REGISTRATION_REQUIRED",
      installation,
      stagedRelease: {
        id: release.id,
        version: release.version,
        channel: release.channel,
        integrity: release.package.integrity,
        artifactRef: release.package.artifactRef,
        manifest: release.manifest,
        runtimeEvidence: smokeTest,
        stagedAt: nowIso(),
      },
    };
  }
  if (!installation) {
    installation = normalizePluginInstallation({ pluginId: release.pluginId, workspaceId, installedBy: actor });
    installations.unshift(installation);
  }
  if (installation.currentRelease) {
    installation.rollbackHistory.unshift({
      id: `plugin_rollback_${crypto.randomUUID().slice(0, 12)}`,
      release: installation.currentRelease,
      createdAt: nowIso(),
      reason: "before_release_activation",
    });
  }
  installation.currentRelease = {
    id: release.id,
    version: release.version,
    channel: release.channel,
    integrity: release.package.integrity,
    artifactRef: release.package.artifactRef,
    manifest: release.manifest,
    runtimeEvidence: smokeTest,
    activatedAt: nowIso(),
  };
  installation.status = !runtimeRegistered
    ? "installed_pending_runtime"
    : release.manifest.auth?.required && smokeTest.connectionVerified !== true ? "installed_unauthorized" : "available";
  installation.updatedAt = nowIso();
  installation.installHistory.unshift({
    type: "release_activated",
    releaseId: release.id,
    version: release.version,
    smokeTest,
    actor,
    at: installation.updatedAt,
  });
  registryAudit(store, {
    type: "installation.release_activated",
    actor,
    pluginId: release.pluginId,
    releaseId: release.id,
    workspaceId,
  });
  return {
    status: runtimeRegistered ? "installed" : "installed_pending_runtime",
    code: runtimeRegistered ? "PLUGIN_RELEASE_ACTIVATED" : "PLUGIN_RUNTIME_REGISTRATION_REQUIRED",
    installation,
    release,
  };
}

function planPluginUpdate({ store = {}, installations = [], pluginId = "", context = {}, runtime = {}, channel = "stable" } = {}) {
  const workspaceId = normalizeTenantContext(context).workspaceId;
  const installation = installations.find((item) => normalizeId(item.pluginId) === normalizeId(pluginId)
    && normalizeId(item.workspaceId) === workspaceId);
  if (!installation?.currentRelease) return { status: "blocked", code: "PLUGIN_NOT_INSTALLED" };
  const entry = catalogForTenant(store, context, runtime).find((item) => item.pluginId === normalizeId(pluginId));
  if (!entry) return { status: "blocked", code: "PLUGIN_NOT_VISIBLE_TO_TENANT" };
  const candidates = entry.releases
    .filter((release) => release.channel === channel
      && release.compatibilityCheck.compatible
      && compareVersions(release.version, installation.currentRelease.version) > 0)
    .sort((left, right) => compareVersions(right.version, left.version));
  const target = candidates[0] || null;
  if (!target) return { status: "up_to_date", installation, currentVersion: installation.currentRelease.version };
  const dependencies = dependencyIssues(target, installations);
  return {
    status: dependencies.length ? "blocked" : "update_available",
    code: dependencies.length ? "PLUGIN_DEPENDENCIES_UNSATISFIED" : "PLUGIN_UPDATE_AVAILABLE",
    pluginId: normalizeId(pluginId),
    fromVersion: installation.currentRelease.version,
    toVersion: target.version,
    targetRelease: target,
    dependencies,
    rollbackWillBeCreated: true,
  };
}

function activatePluginUpdate(options = {}) {
  const plan = planPluginUpdate(options);
  if (plan.status !== "update_available") return plan;
  return installPublishedPlugin({
    ...options,
    version: plan.targetRelease.version,
    channel: plan.targetRelease.channel,
  });
}

function rollbackPluginInstallation({ store = {}, installations = [], pluginId = "", context = {}, rollbackId = "", smokeTest = {}, actor = "owner" } = {}) {
  const workspaceId = normalizeTenantContext(context).workspaceId;
  const installation = installations.find((item) => normalizeId(item.pluginId) === normalizeId(pluginId)
    && normalizeId(item.workspaceId) === workspaceId);
  if (!installation) return { status: "blocked", code: "PLUGIN_NOT_INSTALLED" };
  const snapshotIndex = rollbackId
    ? installation.rollbackHistory.findIndex((item) => item.id === rollbackId)
    : 0;
  if (snapshotIndex < 0 || !installation.rollbackHistory[snapshotIndex]) {
    return { status: "blocked", code: "PLUGIN_ROLLBACK_NOT_FOUND" };
  }
  if (smokeTest.status !== "passed" || smokeTest.runtimeRegistered !== true) {
    return { status: "blocked", code: "PLUGIN_ROLLBACK_SMOKE_TEST_REQUIRED" };
  }
  const snapshot = installation.rollbackHistory.splice(snapshotIndex, 1)[0];
  const replaced = installation.currentRelease;
  installation.currentRelease = { ...snapshot.release, activatedAt: nowIso() };
  installation.status = installation.currentRelease.manifest?.auth?.required
    && installation.currentRelease.runtimeEvidence?.connectionVerified !== true
    ? "installed_unauthorized" : "available";
  installation.updatedAt = nowIso();
  installation.installHistory.unshift({
    type: "release_rolled_back",
    rollbackId: snapshot.id,
    fromVersion: replaced?.version || "",
    toVersion: installation.currentRelease.version,
    smokeTest,
    actor,
    at: installation.updatedAt,
  });
  registryAudit(store, {
    type: "installation.release_rolled_back",
    actor,
    pluginId: normalizeId(pluginId),
    workspaceId,
    rollbackId: snapshot.id,
    fromVersion: replaced?.version || "",
    toVersion: installation.currentRelease.version,
  });
  return { status: "rolled_back", installation, rollbackId: snapshot.id };
}

function publicRegistryState(store = {}, context = {}, runtime = {}, installations = []) {
  const catalog = catalogForTenant(store, context, runtime);
  const tenant = normalizeTenantContext(context);
  const visiblePluginIds = new Set(catalog.map((entry) => entry.pluginId));
  return {
    protocolVersion: PLUGIN_REGISTRY_PROTOCOL_VERSION,
    catalog: catalog.map((entry) => ({
      id: entry.id,
      pluginId: entry.pluginId,
      name: entry.name,
      publisherId: entry.publisherId,
      publisherType: entry.publisherType,
      visibility: entry.visibility,
      latestRelease: entry.latestRelease ? {
        id: entry.latestRelease.id,
        version: entry.latestRelease.version,
        channel: entry.latestRelease.channel,
        compatibilityCheck: entry.latestRelease.compatibilityCheck,
        securityStatus: entry.latestRelease.securityReview?.status || "blocked",
      } : null,
      installable: entry.installable,
      releaseCount: entry.releases.length,
    })),
    installations: installations
      .filter((item) => normalizeId(item.workspaceId) === tenant.workspaceId && visiblePluginIds.has(normalizeId(item.pluginId)))
      .map(normalizePluginInstallation),
    submissions: store.submissions
      .filter((item) => tenant.roles.some((role) => ["registry_admin", "system_admin"].includes(role))
        || item.submittedBy === tenant.userId
        || item.acl?.organizationIds?.includes(tenant.organizationId))
      .slice(0, 50)
      .map((item) => ({
        id: item.id,
        pluginId: item.pluginId,
        version: item.version,
        visibility: item.visibility,
        status: item.status,
        publisherId: item.publisherId,
        securityStatus: item.securityReview?.status || "blocked",
        submittedAt: item.submittedAt,
      })),
    publisherCount: store.publishers.length,
    auditEventCount: store.auditEvents.length,
  };
}

module.exports = {
  PLUGIN_REGISTRY_PROTOCOL_VERSION,
  PLUGIN_SUBMISSION_STATES,
  PLUGIN_VISIBILITY,
  PLUGIN_CHANNELS,
  PUBLISHER_TYPES,
  normalizeRegistryStore,
  ensurePluginRegistryStore,
  normalizeTenantContext,
  normalizePublisher,
  registerPluginPublisher,
  publisherTrustStore,
  submitPluginPackage,
  reviewPluginSubmission,
  publishPluginSubmission,
  entryVisibleToContext,
  compareVersions,
  versionSatisfies,
  releaseCompatible,
  catalogForTenant,
  normalizePluginInstallation,
  dependencyIssues,
  installPublishedPlugin,
  planPluginUpdate,
  activatePluginUpdate,
  rollbackPluginInstallation,
  publicRegistryState,
};
