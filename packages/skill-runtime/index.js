const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const SKILL_MANIFEST_FILE = "skill-manifest.json";
const SKILL_LOCK_FILE = "skill-lock.json";
const SKILL_INSTALL_RECORD_FILE = "skill-install-record.json";
const SKILL_ROLLBACK_DIR = ".rollback";
const SKILL_ISOLATED_RUNTIME_DIR = ".runtime";
const SKILL_INSTALL_PLAN_FILE = "skill-install-plan.json";
const SKILL_INSTALL_LOG_FILE = "skill-install-log.json";
const SKILL_RESOLUTION_REPORT_DIR = "_reports";

function normalizeSkillId(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeList(value = []) {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  if (value === undefined || value === null) return [];
  return String(value)
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueList(values = []) {
  return [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
}

function humanizeCapability(value = "") {
  const normalized = normalizeSkillId(value);
  if (!normalized) return "Custom Capability";
  return normalized
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function ensureDir(dir = "") {
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
}

function readJsonFile(filePath = "") {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJsonFile(filePath = "", value = {}) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function hashJson(value = {}) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function hashFileSha256(filePath = "") {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256HexFromIntegrity(integrity = "") {
  const value = String(integrity || "").trim();
  const match = value.match(/^sha256-([A-Za-z0-9+/=]+)$/);
  if (!match) return "";
  try {
    return Buffer.from(match[1], "base64").toString("hex");
  } catch {
    return "";
  }
}

function normalizeSkillManifest(raw = {}, sourceDir = "") {
  const id = normalizeSkillId(raw.id || raw.name || path.basename(sourceDir || ""));
  if (!id) {
    const error = new Error("Skill manifest must include id or name.");
    error.code = "SKILL_MANIFEST_INVALID";
    throw error;
  }
  return {
    id,
    name: String(raw.name || id).trim(),
    provider: String(raw.provider || raw.source || "local").trim(),
    category: normalizeSkillId(raw.category || "custom"),
    owner: String(raw.owner || "Code Agent").trim(),
    ownedBy: uniqueList(raw.ownedBy || raw.owners || [raw.owner || "Code Agent"]),
    capabilities: uniqueList(raw.capabilities || raw.capability || []),
    configSchema: normalizeList(raw.configSchema || raw.configuration || raw.config || []),
    actions: raw.actions && typeof raw.actions === "object" ? raw.actions : {},
    inputSchema: raw.inputSchema && typeof raw.inputSchema === "object" ? raw.inputSchema : {},
    outputSchema: raw.outputSchema && typeof raw.outputSchema === "object" ? raw.outputSchema : {},
    deliverableTypes: uniqueList(raw.deliverableTypes || raw.deliverables || []),
    envKeys: uniqueList(raw.envKeys || []),
    envKeysAny: uniqueList(raw.envKeysAny || []),
    alternativeEnvAny: uniqueList(raw.alternativeEnvAny || []),
    readyWhenAny: Array.isArray(raw.readyWhenAny)
      ? raw.readyWhenAny.filter((item) => item && typeof item === "object")
      : [],
    moduleKeys: uniqueList(raw.moduleKeys || []),
    moduleKeysAny: uniqueList(raw.moduleKeysAny || []),
    localModules: uniqueList(raw.localModules || []),
    adapterModes: uniqueList(raw.adapterModes || ["mock"]),
    runtime: raw.runtime && typeof raw.runtime === "object" ? raw.runtime : {},
    permissions: uniqueList(raw.permissions || raw.runtime?.permissions || []),
    officialSkill: raw.officialSkill && typeof raw.officialSkill === "object" ? raw.officialSkill : {},
    safetyBoundary: String(raw.safetyBoundary || "").trim(),
    install: raw.install && typeof raw.install === "object" ? raw.install : {},
    smokeTest: raw.smokeTest && typeof raw.smokeTest === "object" ? raw.smokeTest : {},
    riskLevel: String(raw.riskLevel || "safe_local").trim(),
    requiresConfig: raw.requiresConfig !== undefined ? Boolean(raw.requiresConfig) : undefined,
    builtIn: Boolean(raw.builtIn),
    status: String(raw.status || "available").trim(),
    sourceDir,
    manifestPath: sourceDir ? path.join(sourceDir, SKILL_MANIFEST_FILE) : "",
  };
}

function findSkillManifestFiles(rootDir = "") {
  if (!rootDir || !fs.existsSync(rootDir)) return [];
  const found = [];
  const stack = [rootDir];
  while (stack.length) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!["node_modules", ".git"].includes(entry.name)) stack.push(fullPath);
      } else if (entry.isFile() && entry.name === SKILL_MANIFEST_FILE) {
        found.push(fullPath);
      }
    }
  }
  return found.sort();
}

function loadSkillManifests({ rootDir = "" } = {}) {
  const manifests = [];
  for (const manifestPath of findSkillManifestFiles(rootDir)) {
    try {
      if (!fs.existsSync(manifestPath)) continue;
      const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      manifests.push(normalizeSkillManifest(raw, path.dirname(manifestPath)));
    } catch (error) {
      if (error && ["ENOENT", "ENOTDIR"].includes(error.code)) continue;
      throw error;
    }
  }
  return manifests;
}

function skillManifestToCatalogEntry(manifest = {}) {
  const normalized = normalizeSkillManifest(manifest, manifest.sourceDir || "");
  return {
    id: normalized.id,
    provider: normalized.provider,
    name: normalized.name,
    category: normalized.category,
    owner: normalized.owner,
    ownedBy: normalized.ownedBy,
    capabilities: normalized.capabilities,
    configSchema: normalized.configSchema,
    envKeys: normalized.envKeys,
    envKeysAny: normalized.envKeysAny,
    alternativeEnvAny: normalized.alternativeEnvAny,
    readyWhenAny: normalized.readyWhenAny,
    moduleKeys: normalized.moduleKeys,
    moduleKeysAny: normalized.moduleKeysAny,
    localModules: normalized.localModules,
    builtIn: normalized.builtIn,
    requiresConfig: normalized.requiresConfig,
    adapterModes: normalized.adapterModes,
    actions: normalized.actions,
    inputSchema: normalized.inputSchema,
    outputSchema: normalized.outputSchema,
    deliverableTypes: normalized.deliverableTypes,
    runtime: normalized.runtime,
    permissions: normalized.permissions,
    officialSkill: normalized.officialSkill,
    safetyBoundary: normalized.safetyBoundary,
    install: normalized.install,
    smokeTest: normalized.smokeTest,
    riskLevel: normalized.riskLevel,
    sourceDir: normalized.sourceDir,
    manifestPath: normalized.manifestPath,
    isManifestSkill: true,
  };
}

function buildCatalogFromManifests({ rootDir = "" } = {}) {
  return loadSkillManifests({ rootDir }).map(skillManifestToCatalogEntry);
}

function capabilityAliasesForRegistryItem(item = {}) {
  return uniqueList([
    item.id,
    item.name,
    item.provider,
    item.category,
    ...(item.capabilities || []),
    ...(item.deliverableTypes || []),
  ]).map(normalizeSkillId).filter(Boolean);
}

function collectRequestedCapabilities(plan = {}) {
  const values = [
    ...normalizeList(plan.requiredCapabilities || plan.required_capabilities || plan.capabilities || []),
  ];
  for (const task of plan.tasks || []) {
    values.push(...normalizeList(task.requiredCapabilities || task.required_capabilities || task.capabilities || []));
    values.push(...normalizeList(task.tools || task.toolIds || task.skillIds || []));
  }
  for (const deliverable of plan.deliverables || []) {
    values.push(...normalizeList(deliverable.requiredCapabilities || deliverable.required_capabilities || []));
    values.push(deliverable.type || "");
    values.push(deliverable.outputFormat || "");
    values.push(deliverable.sourceType || "");
  }
  return uniqueList(values).map(normalizeSkillId).filter(Boolean);
}

function buildCapabilityGapReport(plan = {}, registry = []) {
  const aliases = new Map();
  for (const item of registry || []) {
    for (const alias of capabilityAliasesForRegistryItem(item)) {
      if (!aliases.has(alias)) aliases.set(alias, item);
    }
  }
  const requested = collectRequestedCapabilities(plan);
  const available = [];
  const blocked = [];
  const missing = [];
  for (const capability of requested) {
    const item = aliases.get(capability);
    if (!item) {
      missing.push(capability);
      continue;
    }
    if (item.disabled || item.enabled === false || item.status === "needs_config" || item.status === "plan_required") {
      blocked.push({
        requested: capability,
        skillId: item.id,
        status: item.status || "blocked",
        missingConfig: item.missingConfig || [],
      });
      continue;
    }
    available.push({ requested: capability, skillId: item.id, status: item.status || "ready" });
  }
  return {
    requested,
    available,
    blocked,
    missing: uniqueList(missing),
    status: missing.length ? "missing_capability" : blocked.length ? "blocked" : "ready",
  };
}

function createCapabilityAcquisitionPlan({ missionPlan = {}, missingCapabilities = [], registry = [] } = {}) {
  const missing = uniqueList(missingCapabilities).map(normalizeSkillId).filter(Boolean);
  const acquisitionId = `capability_acquisition_${crypto.randomUUID().slice(0, 8)}`;
  return {
    id: acquisitionId,
    planVersion: "1.0",
    missionType: "capability_acquisition",
    status: missing.length ? "needed" : "not_needed",
    relationToPrevious: missionPlan.id || missionPlan.missionId || "",
    understanding: missing.length
      ? `The current mission requires unregistered capabilities: ${missing.join(", ")}. Acquire, verify, and register them before retrying the original mission.`
      : "All requested capabilities are already registered.",
    requiredCapabilities: ["skill_runtime", "capability_registry", "qa_smoke_test"],
    missingCapabilities: missing,
    tasks: missing.length
      ? [
          {
            worker: "Code Agent",
            stageKey: "code",
            goal: "Resolve candidate sources, then install, author, or configure reusable skill manifests/adapters for the missing capabilities.",
            acceptanceCriteria: [
              "A source resolution report exists for each missing capability.",
              "A skill-manifest.json is added or updated.",
              "The adapter exposes testConnection, execute, and validate through the common Skill interface.",
              "No business-specific request handler is introduced.",
            ],
            inputs: { missingCapabilities: missing },
          },
          {
            worker: "QA Agent",
            stageKey: "qa",
            goal: "Run smoke tests for the new capabilities and verify registry promotion.",
            acceptanceCriteria: [
              "Capability appears in the registry.",
              "Mock adapter passes.",
              "Real adapter either passes preflight or returns needs_config/blocked with exact missing configuration.",
            ],
            inputs: { registrySizeBefore: Array.isArray(registry) ? registry.length : 0 },
          },
        ]
      : [],
    deliverables: missing.length
      ? [
          {
            type: "capability_manifest",
            title: "Reusable capability manifest and smoke-test report",
            outputFormat: "json",
            requiredCapabilities: ["skill_runtime"],
          },
        ]
      : [],
    ownerReply: missing.length
      ? "This request needs a capability we do not have yet. I will first acquire and verify the reusable skill, then continue the original mission."
      : "All capabilities are available. I can continue the original mission.",
  };
}

function buildCapabilitySearchQuery(capability = "", options = {}) {
  const readable = humanizeCapability(capability);
  const mission = String(options.missionTitle || options.missionPlan?.missionTitle || options.missionPlan?.title || "").trim();
  const context = mission ? ` for "${mission}"` : "";
  return [
    `${readable}${context} agent skill API adapter`,
    `${readable} npm package GitHub reusable automation tool`,
    `${readable} official API documentation integration`,
  ].join(" OR ");
}

function buildWebResearchPlan({
  capability = "",
  missionPlan = {},
  query = "",
  urls = [],
  limit = 5,
  intent = "capability_source_discovery",
} = {}) {
  const normalizedCapability = normalizeSkillId(capability);
  const normalizedUrls = uniqueList(normalizeList(urls));
  const searchQuery = String(query || (normalizedCapability ? buildCapabilitySearchQuery(normalizedCapability, { missionPlan }) : "")).trim();
  const boundedLimit = Math.max(1, Math.min(10, Number(limit || 5)));
  return {
    id: `web_research_plan_${crypto.createHash("sha1").update(JSON.stringify({
      capability: normalizedCapability,
      query: searchQuery,
      urls: normalizedUrls,
      limit: boundedLimit,
    })).digest("hex").slice(0, 10)}`,
    intent,
    capability: normalizedCapability,
    relationToPrevious: missionPlan.id || missionPlan.missionId || "",
    queries: searchQuery ? [searchQuery] : [],
    urls: normalizedUrls,
    limit: boundedLimit,
    requiredCapability: "web_research",
    providerPolicy: {
      selectionMode: "capability_contract",
      searchRequiresConfiguredProvider: true,
      allowedSearchProviders: ["brave", "bing", "tavily", "serper"],
      directUrlFetchAllowedWithoutSearchProvider: true,
      modelProviderIsNotSearchProvider: true,
      specializedAdaptersMustDeclareSourceTypesFieldsAndSorts: true,
    },
    safety: {
      allowedProtocols: ["http", "https"],
      blockLocalhost: true,
      blockPrivateNetworks: true,
      blockDotLocalHosts: true,
      readOnly: true,
    },
    citationRequirements: [
      "Every source must include a URL.",
      "Fetched pages must expose title, URL, text preview, status code, and content type.",
      "Search results must not be treated as verified installation sources until QA reviews them.",
    ],
    outputContract: {
      sources: "Array<{title,url,snippet}>",
      pages: "Array<{url,title,statusCode,contentType,textPreview,textLength}>",
      citations: "string[]",
      requirement: "Object<{sourceType,requiredFields,sortBy,sortOrder,timeRange,limit}>",
      toolSelection: "Object<{adapterId,candidates}>",
      status: "completed | needs_config | blocked",
    },
  };
}

function sourceTypeFromUrl(url = "") {
  const text = String(url || "").toLowerCase();
  if (!text) return "unknown";
  if (text.includes("github.com")) return "github_repo";
  if (text.includes("npmjs.com") || text.includes("yarnpkg.com")) return "npm_package";
  if (text.includes("docs.") || text.includes("developer.") || text.includes("/docs")) return "official_docs";
  return "web_source";
}

function candidateRiskForSource(sourceType = "") {
  if (sourceType === "official_docs") return "external_read_only";
  if (sourceType === "web_source") return "external_read_only";
  if (sourceType === "skill_package") return "requires_approval";
  if (sourceType === "github_repo" || sourceType === "npm_package") return "requires_approval";
  return "unknown";
}

function sourceCandidateFromWebItem(item = {}, capability = "") {
  const url = item.url || item.link || item.href || "";
  const sourceType = sourceTypeFromUrl(url);
  return {
    id: normalizeSkillId(`${capability}_${sourceType}_${crypto.createHash("sha1").update(String(url || item.title || item.snippet || "")).digest("hex").slice(0, 8)}`),
    capability: normalizeSkillId(capability),
    title: String(item.title || item.name || url || "Candidate source").trim(),
    url,
    snippet: String(item.snippet || item.textPreview || item.description || "").trim(),
    sourceType,
    installMode: sourceType === "official_docs" || sourceType === "web_source" ? "adapter_authoring" : sourceType,
    requiresApproval: sourceType === "github_repo" || sourceType === "npm_package",
    riskLevel: candidateRiskForSource(sourceType),
    nextAction: sourceType === "github_repo" || sourceType === "npm_package"
      ? "request_user_approval_before_install"
      : "review_source_and_author_adapter",
  };
}

function extractWebResearchItems(webResearchResult = {}) {
  if (!webResearchResult || typeof webResearchResult !== "object") return [];
  const output = webResearchResult.toolRun?.output || webResearchResult.output || webResearchResult;
  const research = output.research || output;
  return [
    ...(research.sources || []),
    ...(research.pages || []),
  ].filter((item) => item && typeof item === "object");
}

function resolveCapabilitySources({ capability = "", missionPlan = {}, webResearchResult = null } = {}) {
  const normalizedCapability = normalizeSkillId(capability);
  if (!normalizedCapability) {
    const error = new Error("Capability source resolution requires a capability id.");
    error.code = "CAPABILITY_ID_REQUIRED";
    throw error;
  }
  const query = buildCapabilitySearchQuery(normalizedCapability, { missionPlan });
  const researchPlan = buildWebResearchPlan({
    capability: normalizedCapability,
    missionPlan,
    query,
  });
  const candidates = [
    {
      id: `${normalizedCapability}_local_scaffold`,
      capability: normalizedCapability,
      title: `Build ${humanizeCapability(normalizedCapability)} locally`,
      sourceType: "local_scaffold",
      installMode: "local_scaffold",
      requiresApproval: false,
      riskLevel: "safe_local",
      nextAction: "author_manifest_and_mock_adapter",
    },
  ];
  for (const item of extractWebResearchItems(webResearchResult)) {
    const candidate = sourceCandidateFromWebItem(item, normalizedCapability);
    if (!candidates.some((existing) => existing.url && existing.url === candidate.url)) {
      candidates.push(candidate);
    }
  }
  return {
    capability: normalizedCapability,
    status: candidates.length > 1 ? "resolved" : "needs_web_research",
    query,
    researchPlan,
    searchCapability: "web_research",
    candidates,
    recommended: candidates[0],
    policy: {
      externalInstallRequiresApproval: true,
      requireVersionPin: true,
      requireSmokeTestBeforePromotion: true,
      noBusinessSpecificHandlers: true,
    },
  };
}

function parseNpmPackageNameFromUrl(url = "") {
  try {
    const parsed = new URL(String(url || ""));
    const match = parsed.pathname.match(/\/package\/(@[^/]+\/[^/?#]+|[^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

function parseGithubRepoFromUrl(url = "") {
  try {
    const parsed = new URL(String(url || ""));
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return "";
    return `${parts[0]}/${parts[1].replace(/\.git$/i, "")}`;
  } catch {
    return "";
  }
}

function isExactNpmVersion(value = "") {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(String(value || "").trim());
}

function isPinnedCommitSha(value = "") {
  return /^[a-f0-9]{40}$/i.test(String(value || "").trim());
}

function isSha256Hex(value = "") {
  return /^[a-f0-9]{64}$/i.test(String(value || "").trim());
}

const SUPPORTED_SKILL_PACKAGE_FORMATS = new Set([
  "skill-bundle-json",
  "skill-manifest-json",
]);

function normalizeSkillPackageProtocol(candidate = {}) {
  const source = candidate.source && typeof candidate.source === "object" ? candidate.source : {};
  const sha256 = String(candidate.sha256 || candidate.digest || source.sha256 || source.digest || "").trim();
  const integrity = String(candidate.integrity || source.integrity || "").trim();
  const signature = String(candidate.signature || source.signature || "").trim();
  return {
    protocolVersion: String(candidate.protocolVersion || source.protocolVersion || "skill-package.v1").trim(),
    packageUrl: String(candidate.packageUrl || candidate.artifactUrl || candidate.url || source.packageUrl || source.artifactUrl || source.url || "").trim(),
    sha256,
    integrity,
    signature,
    signatureProvider: String(candidate.signatureProvider || source.signatureProvider || "").trim(),
    publisher: String(candidate.publisher || source.publisher || candidate.provider || source.provider || "").trim(),
    trustedPublisher: Boolean(candidate.trustedPublisher ?? source.trustedPublisher ?? false),
    packageFormat: String(candidate.packageFormat || source.packageFormat || "skill-bundle-json").trim(),
    verified: Boolean(candidate.verified ?? source.verified ?? false),
  };
}

function validateSkillPackageProtocol(candidate = {}) {
  const normalized = normalizeSourceCandidate(candidate, candidate.capability);
  if (normalized.sourceType !== "skill_package") return [];
  const protocol = normalized.packageProtocol;
  const issues = [];
  if (!protocol.packageUrl) {
    issues.push({
      code: "SKILL_PACKAGE_URL_REQUIRED",
      message: "Third-party skill packages require a package URL.",
    });
  }
  if (!isSha256Hex(protocol.sha256) && !/^sha256-[A-Za-z0-9+/=]+$/.test(protocol.integrity)) {
    issues.push({
      code: "SKILL_PACKAGE_DIGEST_REQUIRED",
      message: "Third-party skill packages require a SHA-256 digest or sha256 integrity string.",
    });
  }
  if (!protocol.publisher) {
    issues.push({
      code: "SKILL_PACKAGE_PUBLISHER_REQUIRED",
      message: "Third-party skill packages require a publisher identity.",
    });
  }
  if (!protocol.signature) {
    issues.push({
      code: "SKILL_PACKAGE_SIGNATURE_REQUIRED",
      message: "Third-party skill packages require a signature before production installation.",
    });
  }
  if (!SUPPORTED_SKILL_PACKAGE_FORMATS.has(protocol.packageFormat)) {
    issues.push({
      code: "SKILL_PACKAGE_FORMAT_UNSUPPORTED",
      message: `Unsupported skill package format: ${protocol.packageFormat}.`,
    });
  }
  return issues;
}

function verifySkillPackageArtifact({
  packagePath = "",
  sha256 = "",
  integrity = "",
  signature = "",
  publisher = "",
} = {}) {
  const resolvedPackagePath = String(packagePath || "").trim();
  const expectedSha256 = String(sha256 || "").trim() || sha256HexFromIntegrity(integrity);
  if (!resolvedPackagePath || !fs.existsSync(resolvedPackagePath)) {
    return {
      status: "blocked",
      code: "SKILL_PACKAGE_ARTIFACT_MISSING",
      reason: "Skill package artifact must exist in the isolated runtime before promotion.",
      packagePath: resolvedPackagePath,
    };
  }
  if (!expectedSha256) {
    return {
      status: "blocked",
      code: "SKILL_PACKAGE_DIGEST_REQUIRED",
      reason: "Skill package verification requires a SHA-256 digest.",
      packagePath: resolvedPackagePath,
    };
  }
  const actualSha256 = hashFileSha256(resolvedPackagePath);
  if (actualSha256 !== expectedSha256) {
    return {
      status: "blocked",
      code: "SKILL_PACKAGE_DIGEST_MISMATCH",
      reason: "Downloaded skill package digest does not match the approved protocol.",
      packagePath: resolvedPackagePath,
      expectedSha256,
      actualSha256,
    };
  }
  if (!signature || !publisher) {
    return {
      status: "blocked",
      code: "SKILL_PACKAGE_SIGNATURE_METADATA_REQUIRED",
      reason: "Skill package promotion requires signature and publisher metadata.",
      packagePath: resolvedPackagePath,
      expectedSha256,
      actualSha256,
      signatureStatus: signature ? "recorded" : "missing",
      publisher: publisher || "",
    };
  }
  return {
    status: "verified",
    code: "SKILL_PACKAGE_ARTIFACT_VERIFIED",
    packagePath: resolvedPackagePath,
    expectedSha256,
    actualSha256,
    signatureStatus: "recorded",
    publisher,
    verifiedAt: new Date().toISOString(),
  };
}

function normalizeSourceCandidate(candidate = {}, capability = "") {
  const normalizedCapability = normalizeSkillId(candidate.capability || capability);
  const source = candidate.source && typeof candidate.source === "object" ? candidate.source : {};
  const url = String(candidate.url || candidate.sourceUrl || candidate.repoUrl || candidate.packageUrl || source.url || source.packageUrl || "").trim();
  const sourceType = normalizeSkillId(candidate.sourceType || source.type || sourceTypeFromUrl(url));
  const packageName = String(candidate.packageName || candidate.package || source.packageName || parseNpmPackageNameFromUrl(url)).trim();
  const githubRepo = String(candidate.githubRepo || candidate.repo || source.githubRepo || parseGithubRepoFromUrl(url)).trim();
  const version = String(candidate.version || candidate.packageVersion || source.version || "").trim();
  const commitSha = String(candidate.commitSha || candidate.commit || candidate.revision || source.commitSha || "").trim();
  const packageProtocol = normalizeSkillPackageProtocol({ ...candidate, url });
  return {
    id: normalizeSkillId(candidate.id || `${normalizedCapability}_${sourceType}_${packageName || githubRepo || url || "candidate"}`),
    capability: normalizedCapability,
    title: String(candidate.title || candidate.name || packageName || githubRepo || url || "External skill source").trim(),
    sourceType,
    url,
    packageName,
    githubRepo,
    version,
    commitSha,
    installMode: String(candidate.installMode || sourceType || "external_manifest").trim(),
    requiresApproval: candidate.requiresApproval !== undefined
      ? Boolean(candidate.requiresApproval)
      : sourceType === "github_repo" || sourceType === "npm_package" || sourceType === "skill_package",
    riskLevel: String(candidate.riskLevel || candidateRiskForSource(sourceType)).trim(),
    snippet: String(candidate.snippet || candidate.description || "").trim(),
    packageUrl: packageProtocol.packageUrl,
    sha256: packageProtocol.sha256,
    integrity: packageProtocol.integrity,
    signature: packageProtocol.signature,
    signatureProvider: packageProtocol.signatureProvider,
    publisher: packageProtocol.publisher,
    trustedPublisher: packageProtocol.trustedPublisher,
    packageFormat: packageProtocol.packageFormat,
    packageProtocol,
    packageFilePath: String(candidate.packageFilePath || source.packageFilePath || "").trim(),
    packageVerification: candidate.packageVerification && typeof candidate.packageVerification === "object"
      ? candidate.packageVerification
      : undefined,
    raw: candidate.raw || undefined,
  };
}

function installPinIssues(candidate = {}) {
  const normalized = normalizeSourceCandidate(candidate, candidate.capability);
  const issues = [];
  if (["npm_package", "npm"].includes(normalized.sourceType)) {
    if (!normalized.packageName) {
      issues.push({
        code: "NPM_PACKAGE_NAME_REQUIRED",
        message: "npm skill installation requires a packageName.",
      });
    }
    if (!isExactNpmVersion(normalized.version)) {
      issues.push({
        code: "NPM_EXACT_VERSION_REQUIRED",
        message: "npm skill installation requires an exact pinned semver version such as 1.2.3.",
      });
    }
  }
  if (["github_repo", "github"].includes(normalized.sourceType)) {
    if (!normalized.url && !normalized.githubRepo) {
      issues.push({
        code: "GITHUB_REPO_REQUIRED",
        message: "GitHub skill installation requires a repository URL or owner/repo.",
      });
    }
    if (!isPinnedCommitSha(normalized.commitSha)) {
      issues.push({
        code: "GITHUB_COMMIT_PIN_REQUIRED",
        message: "GitHub skill installation requires a 40-character commit SHA pin.",
      });
    }
  }
  issues.push(...validateSkillPackageProtocol(normalized));
  if (!normalized.capability) {
    issues.push({
      code: "CAPABILITY_ID_REQUIRED",
      message: "External skill approval requires a capability id.",
    });
  }
  return issues;
}

function createSkillInstallApprovalRequest({
  capability = "",
  candidate = {},
  missionPlan = {},
  requestedBy = "CEO Brain",
} = {}) {
  const normalizedCandidate = normalizeSourceCandidate(candidate, capability);
  const missing = installPinIssues(normalizedCandidate).map((issue) => issue.code);
  return {
    id: `skill_install_approval_${crypto.randomUUID().slice(0, 8)}`,
    status: "pending",
    requestedAt: new Date().toISOString(),
    requestedBy,
    capability: normalizedCandidate.capability,
    relationToPrevious: missionPlan.id || missionPlan.missionId || "",
    candidate: normalizedCandidate,
    requirements: {
      approvalRequired: true,
      realInstallApprovalRequired: true,
      versionPinRequired: ["npm_package", "npm", "github_repo", "github"].includes(normalizedCandidate.sourceType),
      packageProtocolRequired: normalizedCandidate.sourceType === "skill_package",
      smokeTestRequired: true,
      rollbackRequiredBeforeOverwrite: true,
      isolatedRuntimeRequired: true,
      noBusinessSpecificHandler: true,
    },
    missing,
    approveInstructions: missing.length
      ? `Resolve required pins first: ${missing.join(", ")}.`
      : "Approve this request only if the source, pin, risk level, and rollback plan are acceptable.",
  };
}

function validateSkillInstallApproval({ approval = {}, candidate = {}, capability = "" } = {}) {
  const normalizedCandidate = normalizeSourceCandidate(candidate || approval.candidate || {}, capability || approval.capability);
  const issues = [];
  if (!approval || typeof approval !== "object" || approval.status !== "approved") {
    issues.push({
      code: "SKILL_INSTALL_APPROVAL_REQUIRED",
      message: "External skill installation requires an approved approval record.",
    });
  }
  if (approval.capability && normalizeSkillId(approval.capability) !== normalizedCandidate.capability) {
    issues.push({
      code: "SKILL_INSTALL_APPROVAL_CAPABILITY_MISMATCH",
      message: "Approval capability does not match the requested skill capability.",
    });
  }
  const approvalCandidate = normalizeSourceCandidate(approval.candidate || {}, approval.capability || normalizedCandidate.capability);
  if (approvalCandidate.id && normalizedCandidate.id && approvalCandidate.id !== normalizedCandidate.id) {
    issues.push({
      code: "SKILL_INSTALL_APPROVAL_SOURCE_MISMATCH",
      message: "Approval source candidate does not match the requested install candidate.",
    });
  }
  issues.push(...installPinIssues(normalizedCandidate));
  return {
    status: issues.length ? "blocked" : "ready",
    candidate: normalizedCandidate,
    issues,
  };
}

function validateRealInstallExecutionApproval({ approval = {}, candidate = {}, capability = "" } = {}) {
  const base = validateSkillInstallApproval({ approval, candidate, capability });
  const issues = [...base.issues];
  if (!approval.realInstallApproved) {
    issues.push({
      code: "SKILL_REAL_INSTALL_APPROVAL_REQUIRED",
      message: "Real external skill installation requires explicit real-install approval; dry-run plan approval is not enough.",
    });
  }
  return {
    status: issues.length ? "blocked" : "ready",
    candidate: base.candidate,
    issues,
  };
}

const MARKETPLACE_SOURCE_TYPES = new Set([
  "first_party",
  "official_docs",
  "github_repo",
  "npm_package",
  "skill_package",
  "api_provider",
  "local_scaffold",
]);

const DANGEROUS_SKILL_PERMISSIONS = new Set([
  "filesystem_write",
  "filesystem_delete",
  "network_write",
  "native_binary",
  "shell_exec",
  "browser_automation",
  "account_automation",
  "payment_write",
  "secret_read",
]);

function normalizeSkillPermissions(value = []) {
  return uniqueList([
    ...normalizeList(value),
    ...normalizeList(value?.permissions || []),
  ]).map(normalizeSkillId).filter(Boolean);
}

function normalizeSkillMarketplaceEntry(entry = {}) {
  const source = entry.source && typeof entry.source === "object" ? entry.source : {};
  const manifest = entry.manifest && typeof entry.manifest === "object" ? entry.manifest : {};
  const id = normalizeSkillId(entry.id || manifest.id || entry.name);
  const capabilities = uniqueList([
    ...(entry.capabilities || []),
    ...(manifest.capabilities || []),
  ]).map(normalizeSkillId).filter(Boolean);
  const sourceType = normalizeSkillId(source.type || entry.sourceType || "api_provider");
  const packageProtocol = normalizeSkillPackageProtocol({
    ...entry,
    source,
    url: source.url || entry.url || source.packageUrl || entry.packageUrl || "",
  });
  return {
    id,
    name: String(entry.name || manifest.name || id || "Skill").trim(),
    description: String(entry.description || manifest.description || "").trim(),
    provider: String(entry.provider || manifest.provider || source.provider || "unknown").trim(),
    category: normalizeSkillId(entry.category || manifest.category || "custom"),
    version: String(entry.version || manifest.version || source.version || "").trim(),
    owner: String(entry.owner || manifest.owner || "Code Agent").trim(),
    capabilities,
    actions: entry.actions && typeof entry.actions === "object" ? entry.actions : manifest.actions || {},
    inputSchema: entry.inputSchema && typeof entry.inputSchema === "object" ? entry.inputSchema : manifest.inputSchema || {},
    outputSchema: entry.outputSchema && typeof entry.outputSchema === "object" ? entry.outputSchema : manifest.outputSchema || {},
    deliverableTypes: uniqueList(entry.deliverableTypes || manifest.deliverableTypes || []),
    configSchema: normalizeList(entry.configSchema || manifest.configSchema || []),
    adapterModes: uniqueList(entry.adapterModes || manifest.adapterModes || ["mock"]),
    riskLevel: String(entry.riskLevel || manifest.riskLevel || candidateRiskForSource(sourceType)).trim(),
    permissions: normalizeSkillPermissions(entry.permissions || manifest.runtime?.permissions || manifest.permissions || []),
    requiresApproval: entry.requiresApproval !== undefined
      ? Boolean(entry.requiresApproval)
      : ["github_repo", "npm_package"].includes(sourceType),
    source: {
      type: sourceType,
      url: String(source.url || entry.url || "").trim(),
      packageName: String(source.packageName || entry.packageName || "").trim(),
      version: String(source.version || entry.version || "").trim(),
      githubRepo: String(source.githubRepo || entry.githubRepo || "").trim(),
      commitSha: String(source.commitSha || entry.commitSha || "").trim(),
      docsUrl: String(source.docsUrl || entry.docsUrl || "").trim(),
      packageUrl: packageProtocol.packageUrl,
      sha256: packageProtocol.sha256,
      integrity: packageProtocol.integrity,
      signature: packageProtocol.signature,
      signatureProvider: packageProtocol.signatureProvider,
      publisher: packageProtocol.publisher,
      trustedPublisher: packageProtocol.trustedPublisher,
      packageFormat: packageProtocol.packageFormat,
      packageProtocol,
    },
    manifest,
  };
}

function validateSkillMarketplaceEntry(entry = {}) {
  const normalized = normalizeSkillMarketplaceEntry(entry);
  const issues = [];
  if (!normalized.id) {
    issues.push({ code: "MARKETPLACE_SKILL_ID_REQUIRED", message: "Marketplace skill requires a stable id." });
  }
  if (!normalized.name) {
    issues.push({ code: "MARKETPLACE_SKILL_NAME_REQUIRED", message: "Marketplace skill requires a user-visible name." });
  }
  if (!normalized.capabilities.length) {
    issues.push({ code: "MARKETPLACE_CAPABILITIES_REQUIRED", message: "Marketplace skill must declare reusable capabilities." });
  }
  if (!MARKETPLACE_SOURCE_TYPES.has(normalized.source.type)) {
    issues.push({
      code: "MARKETPLACE_SOURCE_TYPE_UNSUPPORTED",
      message: `Unsupported marketplace source type: ${normalized.source.type}`,
    });
  }
  if (normalized.source.type === "npm_package" && !isExactNpmVersion(normalized.source.version || normalized.version)) {
    issues.push({
      code: "MARKETPLACE_NPM_VERSION_PIN_REQUIRED",
      message: "npm marketplace skills must pin an exact semver version.",
    });
  }
  if (normalized.source.type === "github_repo" && !isPinnedCommitSha(normalized.source.commitSha)) {
    issues.push({
      code: "MARKETPLACE_GITHUB_COMMIT_PIN_REQUIRED",
      message: "GitHub marketplace skills must pin a 40-character commit SHA.",
    });
  }
  if (normalized.source.type === "skill_package") {
    issues.push(...validateSkillPackageProtocol({
      capability: normalized.capabilities[0] || normalized.id,
      sourceType: "skill_package",
      ...normalized.source,
    }).map((issue) => ({
      code: `MARKETPLACE_${issue.code}`,
      message: issue.message,
    })));
  }
  if (!normalized.actions.execute || !normalized.actions.validate) {
    issues.push({
      code: "MARKETPLACE_SKILL_INTERFACE_INCOMPLETE",
      message: "Marketplace skill must expose execute and validate actions.",
    });
  }
  if (!Object.keys(normalized.outputSchema || {}).length) {
    issues.push({
      code: "MARKETPLACE_OUTPUT_SCHEMA_REQUIRED",
      message: "Marketplace skill must declare an output schema for QA and UI rendering.",
    });
  }
  if (!normalized.adapterModes.includes("mock")) {
    issues.push({
      code: "MARKETPLACE_MOCK_MODE_REQUIRED",
      message: "Marketplace skill must support mock mode for repeatable regression tests.",
    });
  }
  if (/_handler$|_handler_/.test(normalized.id)) {
    issues.push({
      code: "BUSINESS_SPECIFIC_HANDLER_FORBIDDEN",
      message: "Marketplace skills must be reusable capabilities, not request-specific business handlers.",
    });
  }
  return {
    status: issues.length ? "blocked" : "ready",
    entry: normalized,
    issues,
  };
}

function buildSkillMarketplaceIndex({ entries = [], registry = [] } = {}) {
  const registryIds = new Set((registry || []).map((item) => normalizeSkillId(item.id)).filter(Boolean));
  const normalizedEntries = (entries || []).map((entry) => {
    const validation = validateSkillMarketplaceEntry(entry);
    return {
      ...validation.entry,
      status: validation.status,
      issues: validation.issues,
      installed: registryIds.has(validation.entry.id),
      installable: validation.status === "ready" && !registryIds.has(validation.entry.id),
    };
  });
  return {
    status: normalizedEntries.some((entry) => entry.status === "blocked") ? "needs_review" : "ready",
    generatedAt: new Date().toISOString(),
    entries: normalizedEntries,
    summary: {
      total: normalizedEntries.length,
      ready: normalizedEntries.filter((entry) => entry.status === "ready").length,
      blocked: normalizedEntries.filter((entry) => entry.status === "blocked").length,
      installed: normalizedEntries.filter((entry) => entry.installed).length,
    },
    policy: {
      sourcePinningRequired: true,
      packageProtocolRequired: true,
      mockModeRequired: true,
      noBusinessSpecificHandlers: true,
      dangerousPermissionsRequireApproval: true,
    },
  };
}

function buildSkillSecurityReview({ manifest = {}, candidate = {}, approval = {} } = {}) {
  const normalizedManifest = normalizeSkillManifest(manifest || deriveSkillManifestFromCapability(candidate.capability || ""), "");
  const normalizedCandidate = normalizeSourceCandidate(candidate || normalizedManifest.install?.externalCandidate || {}, normalizedManifest.id);
  const permissions = normalizeSkillPermissions(normalizedManifest.runtime?.permissions || normalizedManifest.permissions || []);
  const dangerousPermissions = permissions.filter((permission) => DANGEROUS_SKILL_PERMISSIONS.has(permission));
  const issues = [];
  if (!normalizedManifest.adapterModes.includes("mock")) {
    issues.push({ code: "SECURITY_MOCK_MODE_REQUIRED", message: "Skill must support mock mode before promotion." });
  }
  if (!normalizedManifest.actions?.execute || !normalizedManifest.actions?.validate) {
    issues.push({ code: "SECURITY_SKILL_INTERFACE_INCOMPLETE", message: "Skill must expose execute and validate actions." });
  }
  if (!Object.keys(normalizedManifest.outputSchema || {}).length) {
    issues.push({ code: "SECURITY_OUTPUT_SCHEMA_REQUIRED", message: "Skill output schema is required for deliverable QA." });
  }
  if (dangerousPermissions.length && approval.status !== "approved") {
    issues.push({
      code: "DANGEROUS_PERMISSION_APPROVAL_REQUIRED",
      message: `Dangerous permissions require explicit approval: ${dangerousPermissions.join(", ")}`,
    });
  }
  if (["npm_package", "npm", "github_repo", "github", "skill_package"].includes(normalizedCandidate.sourceType)) {
    issues.push(...installPinIssues(normalizedCandidate).map((issue) => ({
      code: `SECURITY_${issue.code}`,
      message: issue.message,
    })));
  }
  if (/_handler$|_handler_/.test(normalizedManifest.id)) {
    issues.push({
      code: "BUSINESS_SPECIFIC_HANDLER_FORBIDDEN",
      message: "Skill ids must represent reusable capabilities, not one-off request handlers.",
    });
  }
  return {
    status: issues.length ? "blocked" : "passed",
    reviewedAt: new Date().toISOString(),
    skillId: normalizedManifest.id,
    sourceCandidate: normalizedCandidate,
    packageProtocol: normalizedCandidate.packageProtocol,
    permissions,
    dangerousPermissions,
    issues,
    policy: {
      sourcePinningRequired: true,
      packageProtocolRequired: true,
      dangerousPermissionsRequireApproval: true,
      noBusinessSpecificHandlers: true,
      mockModeRequired: true,
    },
  };
}

function validateSkillRuntimePolicy({ manifest = {}, candidate = {}, approval = {} } = {}) {
  const securityReview = buildSkillSecurityReview({ manifest, candidate, approval });
  const smoke = runSkillManifestSmokeTest(manifest);
  const issues = [
    ...(securityReview.issues || []),
    ...(smoke.issues || []).map((issue) => ({
      code: `SMOKE_${issue.code}`,
      message: issue.message,
    })),
  ];
  return {
    status: issues.length ? "blocked" : "ready",
    securityReview,
    smoke,
    issues,
  };
}

function createRollbackSnapshot(skillDir = "") {
  const resolvedSkillDir = path.resolve(skillDir || "");
  if (!resolvedSkillDir || !fs.existsSync(resolvedSkillDir)) return null;
  const files = [SKILL_MANIFEST_FILE, SKILL_LOCK_FILE, SKILL_INSTALL_RECORD_FILE]
    .filter((fileName) => fs.existsSync(path.join(resolvedSkillDir, fileName)));
  if (!files.length) return null;
  const rollbackId = `${new Date().toISOString().replace(/[:.]/g, "-")}_${crypto.randomUUID().slice(0, 6)}`;
  const rollbackDir = path.resolve(resolvedSkillDir, SKILL_ROLLBACK_DIR, rollbackId);
  if (!rollbackDir.startsWith(`${resolvedSkillDir}${path.sep}`)) {
    const error = new Error("Rollback path escaped the skill directory.");
    error.code = "SKILL_ROLLBACK_PATH_ESCAPE";
    throw error;
  }
  ensureDir(rollbackDir);
  for (const fileName of files) {
    fs.copyFileSync(path.join(resolvedSkillDir, fileName), path.join(rollbackDir, fileName));
  }
  return {
    id: rollbackId,
    rollbackDir,
    files,
    createdAt: new Date().toISOString(),
  };
}

function latestRollbackId(skillDir = "") {
  const rollbackRoot = path.join(skillDir, SKILL_ROLLBACK_DIR);
  if (!fs.existsSync(rollbackRoot)) return "";
  const dirs = fs.readdirSync(rollbackRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return dirs[dirs.length - 1] || "";
}

function installExternalSkillManifest({
  rootDir = "",
  capability = "",
  candidate = {},
  approval = {},
  manifest = null,
  overwrite = false,
  installedBy = "Code Agent",
} = {}) {
  const normalizedCandidate = normalizeSourceCandidate(candidate, capability);
  const approvalValidation = validateSkillInstallApproval({
    approval,
    candidate: normalizedCandidate,
    capability: normalizedCandidate.capability,
  });
  if (approvalValidation.status !== "ready") {
    return {
      status: "blocked",
      code: "SKILL_INSTALL_APPROVAL_BLOCKED",
      capability: normalizedCandidate.capability,
      candidate: normalizedCandidate,
      issues: approvalValidation.issues,
    };
  }
  const normalizedManifest = normalizeSkillManifest(
    manifest || deriveSkillManifestFromCapability(normalizedCandidate.capability, {
      provider: normalizedCandidate.title || "external-skill",
      riskLevel: normalizedCandidate.riskLevel,
      install: {
        source: normalizedCandidate.sourceType,
        sourceCandidate: normalizedCandidate,
      },
    }),
    "",
  );
  const runtimePolicy = validateSkillRuntimePolicy({
    manifest: normalizedManifest,
    candidate: normalizedCandidate,
    approval,
  });
  if (runtimePolicy.status !== "ready") {
    return {
      status: "blocked",
      code: "SKILL_RUNTIME_POLICY_BLOCKED",
      capability: normalizedCandidate.capability,
      candidate: normalizedCandidate,
      issues: runtimePolicy.issues,
      securityReview: runtimePolicy.securityReview,
      smoke: runtimePolicy.smoke,
    };
  }
  const packageVerification = normalizedCandidate.sourceType === "skill_package"
    ? verifySkillPackageArtifact({
        packagePath: normalizedCandidate.packageFilePath || normalizedCandidate.packageVerification?.packagePath || "",
        sha256: normalizedCandidate.sha256,
        integrity: normalizedCandidate.integrity,
        signature: normalizedCandidate.signature,
        publisher: normalizedCandidate.publisher,
      })
    : null;
  if (packageVerification && packageVerification.status !== "verified") {
    return {
      status: "blocked",
      code: packageVerification.code || "SKILL_PACKAGE_VERIFICATION_REQUIRED",
      capability: normalizedCandidate.capability,
      candidate: normalizedCandidate,
      issues: [{
        code: packageVerification.code || "SKILL_PACKAGE_VERIFICATION_REQUIRED",
        message: packageVerification.reason || "Skill package artifact verification failed.",
      }],
      packageVerification,
      securityReview: runtimePolicy.securityReview,
      smoke: runtimePolicy.smoke,
    };
  }
  const skillDir = safeSkillDir(rootDir, normalizedManifest.id);
  const manifestPath = path.join(skillDir, SKILL_MANIFEST_FILE);
  const lockPath = path.join(skillDir, SKILL_LOCK_FILE);
  const recordPath = path.join(skillDir, SKILL_INSTALL_RECORD_FILE);
  if (fs.existsSync(manifestPath) && !overwrite) {
    const existing = normalizeSkillManifest(readJsonFile(manifestPath), skillDir);
    const smoke = runSkillManifestSmokeTest(existing);
    return {
      status: "already_installed",
      action: "reuse_existing_manifest",
      capability: normalizedCandidate.capability,
      manifest: existing,
      skillDir,
      manifestPath,
      lockPath,
      recordPath,
      smoke,
    };
  }
  const rollback = createRollbackSnapshot(skillDir);
  const persistedManifest = {
    ...normalizedManifest,
    sourceDir: undefined,
    manifestPath: undefined,
    install: {
      ...(normalizedManifest.install || {}),
      source: normalizedCandidate.sourceType,
      externalCandidate: normalizedCandidate,
      approvalId: approval.id || "",
      installedBy,
    },
  };
  const lock = {
    skillId: normalizedManifest.id,
    capability: normalizedCandidate.capability,
    sourceType: normalizedCandidate.sourceType,
    url: normalizedCandidate.url,
    packageName: normalizedCandidate.packageName,
    version: normalizedCandidate.version,
    githubRepo: normalizedCandidate.githubRepo,
    commitSha: normalizedCandidate.commitSha,
    packageProtocol: normalizedCandidate.packageProtocol,
    approvalId: approval.id || "",
    installedAt: new Date().toISOString(),
    installedBy,
    installMode: normalizedCandidate.installMode || normalizedCandidate.sourceType,
    manifestSha256: hashJson(persistedManifest),
    packageVerification,
    rollbackId: rollback?.id || "",
    securityReview: runtimePolicy.securityReview,
  };
  const record = {
    installId: `skill_install_${crypto.randomUUID().slice(0, 8)}`,
    status: "installed",
    installedAt: lock.installedAt,
    installedBy,
    approval: {
      id: approval.id || "",
      approvedAt: approval.approvedAt || "",
      approvedBy: approval.approvedBy || "",
    },
    candidate: normalizedCandidate,
    packageProtocol: normalizedCandidate.packageProtocol,
    packageVerification,
    securityReview: runtimePolicy.securityReview,
    rollback,
    manifestPath,
    lockPath,
  };
  writeJsonFile(manifestPath, persistedManifest);
  writeJsonFile(lockPath, lock);
  writeJsonFile(recordPath, record);
  const installedManifest = normalizeSkillManifest(persistedManifest, skillDir);
  const smoke = runSkillManifestSmokeTest(installedManifest);
  if (smoke.status !== "passed") {
    record.status = "smoke_failed";
    record.smoke = smoke;
    writeJsonFile(recordPath, record);
  }
  return {
    status: smoke.status === "passed" ? "installed" : "smoke_failed",
    action: "installed_external_manifest",
    capability: normalizedCandidate.capability,
    manifest: installedManifest,
    skillDir,
    manifestPath,
    lockPath,
    recordPath,
    lock,
    record,
    rollback,
    smoke,
  };
}

function rollbackSkillInstall({ rootDir = "", skillId = "", rollbackId = "" } = {}) {
  const skillDir = safeSkillDir(rootDir, skillId);
  const selectedRollbackId = rollbackId || latestRollbackId(skillDir);
  if (!selectedRollbackId) {
    return {
      status: "blocked",
      code: "SKILL_ROLLBACK_NOT_FOUND",
      reason: "No rollback snapshot exists for this skill.",
    };
  }
  const rollbackDir = path.resolve(skillDir, SKILL_ROLLBACK_DIR, selectedRollbackId);
  if (!rollbackDir.startsWith(`${path.resolve(skillDir)}${path.sep}`) || !fs.existsSync(rollbackDir)) {
    return {
      status: "blocked",
      code: "SKILL_ROLLBACK_NOT_FOUND",
      reason: "Rollback snapshot does not exist inside the skill directory.",
    };
  }
  const restored = [];
  for (const fileName of [SKILL_MANIFEST_FILE, SKILL_LOCK_FILE, SKILL_INSTALL_RECORD_FILE]) {
    const source = path.join(rollbackDir, fileName);
    if (fs.existsSync(source)) {
      fs.copyFileSync(source, path.join(skillDir, fileName));
      restored.push(fileName);
    }
  }
  return {
    status: restored.length ? "rolled_back" : "blocked",
    code: restored.length ? undefined : "SKILL_ROLLBACK_EMPTY",
    skillId: normalizeSkillId(skillId),
    rollbackId: selectedRollbackId,
    restored,
    rolledBackAt: new Date().toISOString(),
  };
}

function readSkillAuditJson(filePath = "", missingCode = "", invalidCode = "") {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      value: null,
      issue: {
        code: missingCode,
        message: `${path.basename(filePath || "metadata")} is required before a skill can be marked production-ready.`,
      },
    };
  }
  try {
    return {
      value: readJsonFile(filePath),
      issue: null,
    };
  } catch (error) {
    return {
      value: null,
      issue: {
        code: invalidCode,
        message: `${path.basename(filePath)} must be valid JSON: ${error.message}`,
      },
    };
  }
}

function isExternalSkillSourceType(sourceType = "") {
  return ["npm_package", "npm", "github_repo", "github", "skill_package"].includes(normalizeSkillId(sourceType));
}

function auditInstalledSkillProductionReadiness({ rootDir = "", skillId = "" } = {}) {
  const manifests = [];
  if (skillId) {
    const skillDir = safeSkillDir(rootDir, skillId);
    const manifestPath = path.join(skillDir, SKILL_MANIFEST_FILE);
    if (fs.existsSync(manifestPath)) {
      manifests.push(normalizeSkillManifest(readJsonFile(manifestPath), skillDir));
    }
  } else {
    manifests.push(...loadSkillManifests({ rootDir }));
  }

  const skills = manifests.map((manifest) => {
    const skillDir = manifest.sourceDir || safeSkillDir(rootDir, manifest.id);
    const manifestPath = path.join(skillDir, SKILL_MANIFEST_FILE);
    const lockPath = path.join(skillDir, SKILL_LOCK_FILE);
    const recordPath = path.join(skillDir, SKILL_INSTALL_RECORD_FILE);
    const issues = [];

    const rawManifest = fs.existsSync(manifestPath) ? readJsonFile(manifestPath) : manifest;
    const lockRead = readSkillAuditJson(lockPath, "SKILL_LOCK_MISSING", "SKILL_LOCK_INVALID");
    const recordRead = readSkillAuditJson(recordPath, "SKILL_INSTALL_RECORD_MISSING", "SKILL_INSTALL_RECORD_INVALID");
    if (lockRead.issue) issues.push(lockRead.issue);
    if (recordRead.issue) issues.push(recordRead.issue);

    const lock = lockRead.value || {};
    const record = recordRead.value || {};
    const candidate = record.candidate || lock.sourceCandidate || manifest.install?.externalCandidate || {
      capability: manifest.capabilities?.[0] || manifest.id,
      sourceType: lock.sourceType || manifest.install?.source || "local_manifest",
      packageName: lock.packageName || "",
      version: lock.version || "",
      githubRepo: lock.githubRepo || "",
      commitSha: lock.commitSha || "",
      packageUrl: lock.packageProtocol?.packageUrl || "",
      sha256: lock.packageProtocol?.sha256 || "",
      integrity: lock.packageProtocol?.integrity || "",
      signature: lock.packageProtocol?.signature || "",
      publisher: lock.packageProtocol?.publisher || "",
      packageFormat: lock.packageProtocol?.packageFormat || "",
    };
    const normalizedCandidate = normalizeSourceCandidate(candidate, candidate.capability || manifest.capabilities?.[0] || manifest.id);
    const sourceType = normalizeSkillId(lock.sourceType || normalizedCandidate.sourceType || manifest.install?.source || "local_manifest");
    const externalSource = isExternalSkillSourceType(sourceType);

    if (/_handler$|_handler_/.test(manifest.id)) {
      issues.push({
        code: "BUSINESS_SPECIFIC_HANDLER_FORBIDDEN",
        message: "Installed skill ids must represent reusable capabilities, not one-off request handlers.",
      });
    }

    const smoke = runSkillManifestSmokeTest(manifest);
    if (smoke.status !== "passed") {
      issues.push({
        code: "SKILL_SMOKE_FAILED",
        message: "Installed skill smoke test must pass before production promotion.",
        details: smoke.issues || [],
      });
    }

    if (lock.manifestSha256) {
      const actualManifestSha256 = hashJson(rawManifest);
      if (actualManifestSha256 !== lock.manifestSha256) {
        issues.push({
          code: "SKILL_MANIFEST_LOCK_MISMATCH",
          message: "Installed skill manifest no longer matches the recorded lock hash.",
          expected: lock.manifestSha256,
          actual: actualManifestSha256,
        });
      }
    }

    const securityReview = record.securityReview || lock.securityReview || null;
    if (!securityReview) {
      issues.push({
        code: "SKILL_SECURITY_REVIEW_MISSING",
        message: "Installed skill must keep the security review in its install record or lock file.",
      });
    } else if (securityReview.status !== "passed") {
      issues.push({
        code: "SKILL_SECURITY_REVIEW_BLOCKED",
        message: "Installed skill security review must pass before production promotion.",
        details: securityReview.issues || [],
      });
    }

    if (externalSource) {
      if (!record.approval?.id && !lock.approvalId) {
        issues.push({
          code: "SKILL_APPROVAL_RECORD_MISSING",
          message: "External skill installs must record the operator approval id.",
        });
      }
      for (const pinIssue of installPinIssues({
        ...normalizedCandidate,
        sourceType,
        packageName: lock.packageName || normalizedCandidate.packageName,
        version: lock.version || normalizedCandidate.version,
        githubRepo: lock.githubRepo || normalizedCandidate.githubRepo,
        commitSha: lock.commitSha || normalizedCandidate.commitSha,
      })) {
        issues.push({
          code: `SKILL_EXTERNAL_${pinIssue.code}`,
          message: pinIssue.message,
        });
      }
      if (!Object.prototype.hasOwnProperty.call(lock, "rollbackId") || !Object.prototype.hasOwnProperty.call(record, "rollback")) {
        issues.push({
          code: "SKILL_ROLLBACK_METADATA_MISSING",
          message: "External installs must record rollback metadata, even when the first install has no previous snapshot.",
        });
      }
    }

    if (sourceType === "skill_package") {
      const packageVerification = record.packageVerification || lock.packageVerification || null;
      if (!packageVerification || packageVerification.status !== "verified") {
        issues.push({
          code: "SKILL_PACKAGE_VERIFICATION_MISSING",
          message: "skill_package installs must record verified package artifact metadata.",
        });
      } else if (
        packageVerification.expectedSha256
        && packageVerification.actualSha256
        && packageVerification.expectedSha256 !== packageVerification.actualSha256
      ) {
        issues.push({
          code: "SKILL_PACKAGE_VERIFICATION_MISMATCH",
          message: "skill_package verification digest must match the approved artifact digest.",
          expected: packageVerification.expectedSha256,
          actual: packageVerification.actualSha256,
        });
      }
      const protocol = lock.packageProtocol || record.packageProtocol || normalizedCandidate.packageProtocol || {};
      if (!protocol.packageUrl || !(protocol.sha256 || protocol.integrity) || !protocol.signature || !protocol.publisher) {
        issues.push({
          code: "SKILL_PACKAGE_PROTOCOL_INCOMPLETE",
          message: "skill_package installs must retain package URL, digest, signature, and publisher metadata.",
        });
      }
    }

    const status = issues.length ? "blocked" : "ready";
    return {
      skillId: manifest.id,
      name: manifest.name,
      sourceType,
      productionReady: status === "ready",
      status,
      issues,
      paths: {
        skillDir,
        manifestPath,
        lockPath,
        recordPath,
      },
      smoke,
      securityReview,
      auditedAt: new Date().toISOString(),
    };
  });

  return {
    status: skills.some((skill) => skill.status === "blocked") ? "blocked" : "ready",
    auditedAt: new Date().toISOString(),
    summary: {
      total: skills.length,
      ready: skills.filter((skill) => skill.status === "ready").length,
      blocked: skills.filter((skill) => skill.status === "blocked").length,
    },
    skills,
  };
}

function safeRuntimeInstallDir(rootDir = "", skillId = "", installId = "") {
  const skillDir = safeSkillDir(rootDir, skillId);
  const runtimeRoot = path.resolve(skillDir, SKILL_ISOLATED_RUNTIME_DIR);
  const id = normalizeSkillId(installId || `install_${crypto.randomUUID().slice(0, 8)}`);
  const target = path.resolve(runtimeRoot, id);
  if (!target.startsWith(`${runtimeRoot}${path.sep}`)) {
    const error = new Error("Isolated install path escaped the runtime root.");
    error.code = "SKILL_ISOLATED_INSTALL_PATH_ESCAPE";
    throw error;
  }
  return {
    skillDir,
    runtimeRoot,
    installId: id,
    workspaceDir: target,
    sourceDir: path.join(target, "source"),
    packageDir: path.join(target, "packages"),
  };
}

function commandProgramForNpm() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function commandProgramForNode() {
  return process.platform === "win32" ? "node.exe" : "node";
}

function skillPackageFileName(candidate = {}) {
  const parsed = (() => {
    try {
      return new URL(candidate.packageUrl || candidate.url || "");
    } catch {
      return null;
    }
  })();
  const fromUrl = parsed ? path.basename(parsed.pathname || "") : "";
  const safeName = normalizeSkillId(fromUrl.replace(/\.[^.]+$/g, "")) || normalizeSkillId(candidate.capability || candidate.id || "skill_package");
  return `${safeName}.skill-package.json`;
}

const DOWNLOAD_SKILL_PACKAGE_SCRIPT = [
  "const fs=require('fs');",
  "const path=require('path');",
  "const {fileURLToPath}=require('url');",
  "const source=process.argv[1];",
  "const target=process.argv[2];",
  "async function main(){",
  "fs.mkdirSync(path.dirname(target),{recursive:true});",
  "if(/^file:/i.test(source)){fs.copyFileSync(fileURLToPath(source),target);return;}",
  "if(!/^https?:/i.test(source)){fs.copyFileSync(source,target);return;}",
  "if(typeof fetch!=='function') throw new Error('Node fetch is required for http skill package downloads.');",
  "const response=await fetch(source);",
  "if(!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);",
  "const buffer=Buffer.from(await response.arrayBuffer());",
  "fs.writeFileSync(target,buffer);",
  "}",
  "main().catch((error)=>{console.error(error.message||error);process.exit(1);});",
].join("");

const EXTRACT_SKILL_PACKAGE_MANIFEST_SCRIPT = [
  "const fs=require('fs');",
  "const path=require('path');",
  "const packagePath=process.argv[1];",
  "const sourceDir=process.argv[2];",
  "const raw=fs.readFileSync(packagePath,'utf8');",
  "const parsed=JSON.parse(raw);",
  "const manifest=parsed.manifest||parsed.skillManifest||parsed['skill-manifest']||parsed;",
  "if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)) throw new Error('skill package must contain a manifest object');",
  "fs.mkdirSync(sourceDir,{recursive:true});",
  "fs.writeFileSync(path.join(sourceDir,'skill-manifest.json'),`${JSON.stringify(manifest,null,2)}\\n`,'utf8');",
].join("");

function buildIsolatedSkillInstallPlan({
  rootDir = "",
  capability = "",
  candidate = {},
  approval = {},
  installId = "",
} = {}) {
  const normalizedCandidate = normalizeSourceCandidate(candidate, capability);
  const approvalValidation = validateSkillInstallApproval({
    approval,
    candidate: normalizedCandidate,
    capability: normalizedCandidate.capability,
  });
  if (approvalValidation.status !== "ready") {
    return {
      status: "blocked",
      code: "SKILL_INSTALL_APPROVAL_BLOCKED",
      candidate: normalizedCandidate,
      issues: approvalValidation.issues,
    };
  }
  const protocolIssues = installPinIssues(normalizedCandidate);
  if (protocolIssues.length) {
    return {
      status: "blocked",
      code: "SKILL_INSTALL_PROTOCOL_BLOCKED",
      candidate: normalizedCandidate,
      issues: protocolIssues,
    };
  }
  const dirs = safeRuntimeInstallDir(
    rootDir,
    normalizedCandidate.capability,
    installId || `install_${crypto.randomUUID().slice(0, 8)}`,
  );
  const commands = [];
  let packageArtifact = null;
  if (["npm_package", "npm"].includes(normalizedCandidate.sourceType)) {
    commands.push({
      id: "npm_pack_pinned_package",
      program: commandProgramForNpm(),
      args: [
        "pack",
        `${normalizedCandidate.packageName}@${normalizedCandidate.version}`,
        "--pack-destination",
        dirs.packageDir,
      ],
      cwd: dirs.workspaceDir,
      network: true,
      purpose: "Download the exact approved npm package tarball into the isolated runtime.",
    });
  } else if (["github_repo", "github"].includes(normalizedCandidate.sourceType)) {
    commands.push({
      id: "git_clone_repository",
      program: "git",
      args: ["clone", "--no-checkout", normalizedCandidate.url || `https://github.com/${normalizedCandidate.githubRepo}.git`, dirs.sourceDir],
      cwd: dirs.workspaceDir,
      network: true,
      purpose: "Clone the approved repository into the isolated runtime.",
    });
    commands.push({
      id: "git_checkout_pinned_commit",
      program: "git",
      args: ["-C", dirs.sourceDir, "checkout", normalizedCandidate.commitSha],
      cwd: dirs.workspaceDir,
      network: false,
      purpose: "Checkout the approved commit pin.",
    });
  } else if (normalizedCandidate.sourceType === "skill_package") {
    const packagePath = path.join(dirs.packageDir, skillPackageFileName(normalizedCandidate));
    packageArtifact = {
      packagePath,
      packageUrl: normalizedCandidate.packageUrl,
      sha256: normalizedCandidate.sha256,
      integrity: normalizedCandidate.integrity,
      signature: normalizedCandidate.signature,
      signatureProvider: normalizedCandidate.signatureProvider,
      publisher: normalizedCandidate.publisher,
      packageFormat: normalizedCandidate.packageFormat,
    };
    commands.push({
      id: "download_skill_package",
      program: commandProgramForNode(),
      args: ["-e", DOWNLOAD_SKILL_PACKAGE_SCRIPT, normalizedCandidate.packageUrl, packagePath],
      cwd: dirs.workspaceDir,
      network: /^https?:\/\//i.test(normalizedCandidate.packageUrl),
      purpose: "Download or copy the approved signed skill package into the isolated runtime.",
    });
    commands.push({
      id: "extract_skill_package_manifest",
      program: commandProgramForNode(),
      args: ["-e", EXTRACT_SKILL_PACKAGE_MANIFEST_SCRIPT, packagePath, dirs.sourceDir],
      cwd: dirs.workspaceDir,
      network: false,
      purpose: "Extract the skill manifest from the verified package bundle.",
    });
  }
  return {
    status: "ready",
    installId: dirs.installId,
    capability: normalizedCandidate.capability,
    candidate: normalizedCandidate,
    approvalId: approval.id || "",
    workspaceDir: dirs.workspaceDir,
    sourceDir: dirs.sourceDir,
    packageDir: dirs.packageDir,
    planPath: path.join(dirs.workspaceDir, SKILL_INSTALL_PLAN_FILE),
    logPath: path.join(dirs.workspaceDir, SKILL_INSTALL_LOG_FILE),
    commands,
    packageArtifact,
    expectedManifestPaths: [
      path.join(dirs.sourceDir, SKILL_MANIFEST_FILE),
      path.join(dirs.workspaceDir, SKILL_MANIFEST_FILE),
    ],
    constraints: {
      shell: false,
      cwdMustStayInsideWorkspace: true,
      commandAllowlist: ["git", "npm", "npm.cmd", "node", "node.exe"],
      noPromotionWithoutManifest: true,
      qaSmokeRequired: true,
    },
  };
}

function validateInstallCommand(command = {}, plan = {}) {
  const issues = [];
  const program = String(command.program || "").trim();
  const allowlist = plan.constraints?.commandAllowlist || [];
  if (!allowlist.includes(program)) {
    issues.push({
      code: "INSTALL_COMMAND_NOT_ALLOWED",
      message: `Install command is not allowlisted: ${program}`,
    });
  }
  const workspaceDir = path.resolve(plan.workspaceDir || "");
  const cwd = path.resolve(command.cwd || workspaceDir);
  if (!cwd.startsWith(`${workspaceDir}${path.sep}`) && cwd !== workspaceDir) {
    issues.push({
      code: "INSTALL_COMMAND_CWD_ESCAPE",
      message: "Install command cwd must stay inside the isolated workspace.",
    });
  }
  if (!Array.isArray(command.args)) {
    issues.push({
      code: "INSTALL_COMMAND_ARGS_REQUIRED",
      message: "Install command args must be an array so execution does not use a shell.",
    });
  }
  return issues;
}

function runIsolatedSkillInstallPlan(plan = {}, options = {}) {
  if (!plan || plan.status !== "ready") {
    return {
      status: "blocked",
      code: plan?.code || "SKILL_INSTALL_PLAN_NOT_READY",
      issues: plan?.issues || [],
    };
  }
  ensureDir(plan.workspaceDir);
  ensureDir(plan.sourceDir);
  ensureDir(plan.packageDir);
  writeJsonFile(plan.planPath, plan);
  const executeRealInstall = Boolean(options.executeRealInstall);
  const startedAt = new Date().toISOString();
  const commandResults = [];
  for (const command of plan.commands || []) {
    const issues = validateInstallCommand(command, plan);
    if (issues.length) {
      const log = {
        status: "blocked",
        code: "SKILL_INSTALL_COMMAND_BLOCKED",
        startedAt,
        completedAt: new Date().toISOString(),
        executeRealInstall,
        commandResults,
        issues,
      };
      writeJsonFile(plan.logPath, log);
      return log;
    }
    if (!executeRealInstall) {
      commandResults.push({
        id: command.id,
        status: "dry_run",
        program: command.program,
        args: command.args,
        cwd: command.cwd,
      });
      continue;
    }
    const result = spawnSync(command.program, command.args, {
      cwd: command.cwd,
      shell: false,
      encoding: "utf8",
      timeout: Number(options.timeoutMs || 120000),
      env: {
        ...process.env,
        ...(options.env || {}),
      },
    });
    commandResults.push({
      id: command.id,
      status: result.status === 0 ? "completed" : "failed",
      program: command.program,
      args: command.args,
      cwd: command.cwd,
      exitCode: result.status,
      signal: result.signal || "",
      stdout: String(result.stdout || "").slice(0, 4000),
      stderr: String(result.stderr || "").slice(0, 4000),
      error: result.error ? result.error.message : "",
    });
    if (result.error || result.status !== 0) {
      const log = {
        status: "failed",
        code: "SKILL_INSTALL_COMMAND_FAILED",
        startedAt,
        completedAt: new Date().toISOString(),
        executeRealInstall,
        commandResults,
      };
      writeJsonFile(plan.logPath, log);
      return log;
    }
  }
  const packageVerification = executeRealInstall && plan.packageArtifact
    ? verifySkillPackageArtifact(plan.packageArtifact)
    : plan.packageArtifact ? { status: "dry_run", packagePath: plan.packageArtifact.packagePath } : null;
  if (packageVerification && packageVerification.status === "blocked") {
    const log = {
      status: "failed",
      code: packageVerification.code || "SKILL_PACKAGE_VERIFICATION_FAILED",
      startedAt,
      completedAt: new Date().toISOString(),
      executeRealInstall,
      commandResults,
      packageVerification,
    };
    writeJsonFile(plan.logPath, log);
    return log;
  }
  const log = {
    status: executeRealInstall ? "completed" : "planned",
    startedAt,
    completedAt: new Date().toISOString(),
    executeRealInstall,
    commandResults,
    packageVerification,
  };
  writeJsonFile(plan.logPath, log);
  return log;
}

function findInstalledWorkspaceManifest(plan = {}) {
  for (const manifestPath of plan.expectedManifestPaths || []) {
    if (fs.existsSync(manifestPath)) {
      return {
        manifestPath,
        manifest: readJsonFile(manifestPath),
      };
    }
  }
  if (plan.sourceDir && fs.existsSync(plan.sourceDir)) {
    const nested = findSkillManifestFiles(plan.sourceDir)[0];
    if (nested) {
      return {
        manifestPath: nested,
        manifest: readJsonFile(nested),
      };
    }
  }
  return null;
}

function executeIsolatedSkillInstall({
  rootDir = "",
  capability = "",
  candidate = {},
  approval = {},
  manifest = null,
  overwrite = false,
  installedBy = "Code Agent",
  executeRealInstall = false,
  timeoutMs = 120000,
} = {}) {
  const plan = buildIsolatedSkillInstallPlan({
    rootDir,
    capability,
    candidate,
    approval,
  });
  if (plan.status !== "ready") {
    return {
      status: "blocked",
      code: plan.code || "SKILL_INSTALL_PLAN_BLOCKED",
      plan,
      issues: plan.issues || [],
    };
  }
  if (executeRealInstall) {
    const realInstallValidation = validateRealInstallExecutionApproval({
      approval,
      candidate: plan.candidate,
      capability: plan.capability,
    });
    if (realInstallValidation.status !== "ready") {
      return {
        status: "blocked",
        code: "SKILL_REAL_INSTALL_APPROVAL_BLOCKED",
        plan,
        issues: realInstallValidation.issues,
        message: "Real skill installation is blocked until the founder explicitly approves real execution.",
      };
    }
  }
  const installLog = runIsolatedSkillInstallPlan(plan, { executeRealInstall, timeoutMs });
  if (!executeRealInstall) {
    return {
      status: "planned",
      code: "SKILL_INSTALL_DRY_RUN",
      plan,
      installLog,
      message: "Isolated install plan created. Real install was not executed.",
    };
  }
  if (installLog.status !== "completed") {
    return {
      status: "failed",
      code: installLog.code || "SKILL_ISOLATED_INSTALL_FAILED",
      plan,
      installLog,
    };
  }
  const workspaceManifest = manifest ? { manifest } : findInstalledWorkspaceManifest(plan);
  if (!workspaceManifest?.manifest) {
    return {
      status: "needs_manifest",
      code: "SKILL_MANIFEST_NOT_FOUND_AFTER_INSTALL",
      plan,
      installLog,
      message: "External source was installed in isolation, but no skill-manifest.json was found. Code Agent must author one before promotion.",
    };
  }
  const installResult = installExternalSkillManifest({
    rootDir,
    capability: plan.capability,
    candidate: {
      ...plan.candidate,
      packageFilePath: plan.packageArtifact?.packagePath || plan.candidate.packageFilePath || "",
      packageVerification: installLog.packageVerification || plan.candidate.packageVerification,
    },
    approval,
    manifest: workspaceManifest.manifest,
    overwrite,
    installedBy,
  });
  return {
    status: installResult.status,
    plan,
    installLog,
    installResult,
  };
}

function categoryForCapability(capability = "") {
  const key = normalizeSkillId(capability);
  if (/image|visual|icon|svg|raster|video|audio|media|graphic|poster/.test(key)) return "media";
  if (/web|search|research|crawl|scrape|browser|source|url/.test(key)) return "research";
  if (/document|pdf|word|excel|ppt|ocr|text|file/.test(key)) return "document";
  if (/email|notify|sms|message|chat|social|publish/.test(key)) return "communication";
  if (/payment|order|invoice|billing|refund/.test(key)) return "commerce";
  if (/auth|identity|permission|user|account/.test(key)) return "identity";
  if (/deploy|cloud|server|runtime|worker|schedule|cron/.test(key)) return "runtime";
  return "custom";
}

function deriveSkillManifestFromCapability(capability = "", options = {}) {
  const id = normalizeSkillId(options.id || capability);
  if (!id) {
    const error = new Error("Capability acquisition requires a capability id.");
    error.code = "CAPABILITY_ID_REQUIRED";
    throw error;
  }
  const category = normalizeSkillId(options.category || categoryForCapability(id));
  const displayName = String(options.name || `${humanizeCapability(id)} Skill`).trim();
  const capabilityLabel = humanizeCapability(id);
  return normalizeSkillManifest({
    id,
    name: displayName,
    provider: options.provider || "lamboo/local-skill-builder",
    category,
    owner: options.owner || "Code Agent",
    ownedBy: options.ownedBy || ["Code Agent", "QA Agent"],
    capabilities: uniqueList([
      id,
      capabilityLabel,
      ...(options.capabilities || []),
    ]),
    configSchema: options.configSchema || [],
    actions: {
      testConnection: "skill:test",
      execute: "skill:execute",
      validate: "skill:validate",
      ...(options.actions || {}),
    },
    inputSchema: options.inputSchema || {
      goal: "Natural-language task goal for this capability.",
      context: "Smallest necessary task context.",
      outputFormat: "Expected output format.",
    },
    outputSchema: options.outputSchema || {
      manifest: "deliverable_manifest",
      status: "completed | needs_config | blocked",
      files: "Generated local files when the capability creates artifacts.",
    },
    deliverableTypes: uniqueList(options.deliverableTypes || [id]),
    envKeys: options.envKeys || [],
    envKeysAny: options.envKeysAny || [],
    moduleKeys: options.moduleKeys || [],
    moduleKeysAny: options.moduleKeysAny || [],
    localModules: options.localModules || [],
    adapterModes: options.adapterModes || ["mock"],
    runtime: {
      type: "local_skill_scaffold",
      execution: "adapter_required_for_real_mode",
      ...(options.runtime || {}),
    },
    install: {
      source: options.source || "local_scaffold",
      createdBy: options.createdBy || "capability_acquisition",
      ...(options.install || {}),
    },
    smokeTest: options.smokeTest || {
      mode: "mock",
      input: {
        goal: `Smoke test ${capabilityLabel}`,
      },
    },
    riskLevel: options.riskLevel || "safe_local",
    requiresConfig: options.requiresConfig !== undefined ? options.requiresConfig : false,
    status: options.status || "available",
  }, options.sourceDir || "");
}

function safeSkillDir(rootDir = "", skillId = "") {
  const root = path.resolve(rootDir || "");
  const id = normalizeSkillId(skillId);
  if (!root || !id) {
    const error = new Error("Skill install root and skill id are required.");
    error.code = "SKILL_INSTALL_TARGET_REQUIRED";
    throw error;
  }
  const target = path.resolve(root, id);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    const error = new Error("Skill install target escaped the install root.");
    error.code = "SKILL_INSTALL_PATH_ESCAPE";
    throw error;
  }
  return target;
}

function installLocalSkillManifest({ rootDir = "", capability = "", manifest = null, overwrite = false } = {}) {
  const normalizedManifest = normalizeSkillManifest(
    manifest || deriveSkillManifestFromCapability(capability),
    "",
  );
  const skillDir = safeSkillDir(rootDir, normalizedManifest.id);
  const manifestPath = path.join(skillDir, SKILL_MANIFEST_FILE);
  if (fs.existsSync(manifestPath) && !overwrite) {
    const existing = normalizeSkillManifest(readJsonFile(manifestPath), skillDir);
    return {
      status: "already_installed",
      action: "reuse_existing_manifest",
      manifest: existing,
      skillDir,
      manifestPath,
    };
  }
  const persistedManifest = {
    ...normalizedManifest,
    sourceDir: undefined,
    manifestPath: undefined,
  };
  writeJsonFile(manifestPath, persistedManifest);
  return {
    status: "installed",
    action: "created_manifest",
    manifest: normalizeSkillManifest(persistedManifest, skillDir),
    skillDir,
    manifestPath,
  };
}

function runSkillManifestSmokeTest(manifest = {}) {
  const normalized = normalizeSkillManifest(manifest, manifest.sourceDir || "");
  const issues = [];
  if (!normalized.capabilities.length) {
    issues.push({
      code: "SKILL_CAPABILITIES_EMPTY",
      message: "Skill manifest must declare at least one reusable capability.",
    });
  }
  if (!normalized.adapterModes.includes("mock")) {
    issues.push({
      code: "SKILL_MOCK_ADAPTER_REQUIRED",
      message: "Newly acquired skills must support mock mode before production promotion.",
    });
  }
  if (!normalized.actions || !normalized.actions.execute || !normalized.actions.validate) {
    issues.push({
      code: "SKILL_INTERFACE_INCOMPLETE",
      message: "Skill manifest must expose execute and validate actions.",
    });
  }
  if (!normalized.outputSchema || !Object.keys(normalized.outputSchema).length) {
    issues.push({
      code: "SKILL_OUTPUT_SCHEMA_MISSING",
      message: "Skill manifest must declare the output schema so UI and QA can verify deliverables.",
    });
  }
  return {
    skillId: normalized.id,
    status: issues.length ? "failed" : "passed",
    checkedAt: new Date().toISOString(),
    issues,
    smokeTest: normalized.smokeTest || {},
  };
}

function executeCapabilityAcquisition({
  rootDir = "",
  missionPlan = {},
  missingCapabilities = [],
  registry = [],
  mode = "local_scaffold",
  allowExternalInstall = false,
  overwrite = false,
  sourceCandidates = {},
  approvals = {},
  manifests = {},
  installedBy = "Code Agent",
} = {}) {
  const missing = uniqueList(missingCapabilities).map(normalizeSkillId).filter(Boolean);
  const startedAt = new Date().toISOString();
  if (!missing.length) {
    return {
      status: "not_needed",
      startedAt,
      completedAt: new Date().toISOString(),
      installed: [],
      blocked: [],
      registrySizeBefore: Array.isArray(registry) ? registry.length : 0,
      message: "No missing capabilities were requested.",
    };
  }
  if (mode !== "local_scaffold" && !allowExternalInstall) {
    return {
      status: "blocked",
      code: "EXTERNAL_SKILL_INSTALL_REQUIRES_APPROVAL",
      startedAt,
      completedAt: new Date().toISOString(),
      installed: [],
      blocked: missing.map((capability) => ({
        capability,
        reason: "External package/repository installation requires explicit approval, source pinning, and rollback plan.",
      })),
      registrySizeBefore: Array.isArray(registry) ? registry.length : 0,
    };
  }
  const installed = [];
  const blocked = [];
  for (const capability of missing) {
    try {
      const sourceResolution = resolveCapabilitySources({ capability, missionPlan });
      if (mode === "local_scaffold") {
        const manifest = deriveSkillManifestFromCapability(capability, {
          install: {
            source: mode,
            relationToPrevious: missionPlan.id || missionPlan.missionId || "",
            sourceResolution: {
              query: sourceResolution.query,
              selectedCandidate: sourceResolution.recommended?.id || "",
            },
          },
        });
        const installResult = installLocalSkillManifest({ rootDir, capability, manifest, overwrite });
        const smoke = runSkillManifestSmokeTest(installResult.manifest);
        installed.push({
          capability,
          skillId: installResult.manifest.id,
          status: smoke.status === "passed" ? installResult.status : "smoke_failed",
          action: installResult.action,
          manifestPath: installResult.manifestPath,
          sourceResolution,
          smoke,
        });
        continue;
      }

      const candidate = Array.isArray(sourceCandidates)
        ? sourceCandidates.find((item) => normalizeSkillId(item.capability) === capability) || sourceCandidates[0] || {}
        : sourceCandidates[capability] || sourceCandidates[normalizeSkillId(capability)] || sourceCandidates.default || {};
      const approval = Array.isArray(approvals)
        ? approvals.find((item) => normalizeSkillId(item.capability) === capability) || approvals[0] || {}
        : approvals[capability] || approvals[normalizeSkillId(capability)] || approvals.default || {};
      const manifest = Array.isArray(manifests)
        ? manifests.find((item) => normalizeSkillId(item.id || item.capability) === capability) || null
        : manifests[capability] || manifests[normalizeSkillId(capability)] || manifests.default || null;
      const installResult = installExternalSkillManifest({
        rootDir,
        capability,
        candidate: {
          ...candidate,
          capability: candidate.capability || capability,
          sourceType: candidate.sourceType || mode,
        },
        approval,
        manifest,
        overwrite,
        installedBy,
      });
      if (installResult.status === "blocked") {
        blocked.push({
          capability,
          code: installResult.code || "EXTERNAL_SKILL_INSTALL_BLOCKED",
          reason: (installResult.issues || []).map((issue) => issue.message || issue.code).join("; ") || "External skill installation is blocked.",
          issues: installResult.issues || [],
        });
        continue;
      }
      const smoke = runSkillManifestSmokeTest(installResult.manifest);
      installed.push({
        capability,
        skillId: installResult.manifest.id,
        status: smoke.status === "passed" ? installResult.status : "smoke_failed",
        action: installResult.action,
        manifestPath: installResult.manifestPath,
        lockPath: installResult.lockPath,
        recordPath: installResult.recordPath,
        rollback: installResult.rollback || null,
        sourceResolution,
        smoke,
      });
    } catch (error) {
      blocked.push({
        capability,
        code: error.code || "CAPABILITY_ACQUISITION_FAILED",
        reason: error.message || "Failed to acquire capability.",
      });
    }
  }
  return {
    status: blocked.length ? "partial" : "completed",
    startedAt,
    completedAt: new Date().toISOString(),
    installed,
    blocked,
    registrySizeBefore: Array.isArray(registry) ? registry.length : 0,
    registrySizeAfter: Array.isArray(registry) ? registry.length + installed.filter((item) => item.smoke?.status === "passed").length : undefined,
  };
}

function summarizeSourceCandidate(candidate = {}) {
  return {
    id: candidate.id || "",
    capability: normalizeSkillId(candidate.capability || ""),
    title: candidate.title || candidate.name || "",
    sourceType: candidate.sourceType || "",
    installMode: candidate.installMode || "",
    url: candidate.url || "",
    packageName: candidate.packageName || "",
    githubRepo: candidate.githubRepo || "",
    requiresApproval: Boolean(candidate.requiresApproval),
    riskLevel: candidate.riskLevel || "",
    nextAction: candidate.nextAction || "",
  };
}

function summarizeSourceResolution(resolution = {}) {
  return {
    capability: normalizeSkillId(resolution.capability || ""),
    status: resolution.status || "",
    query: resolution.query || "",
    searchCapability: resolution.searchCapability || "web_research",
    researchPlan: resolution.researchPlan ? {
      id: resolution.researchPlan.id || "",
      intent: resolution.researchPlan.intent || "",
      capability: normalizeSkillId(resolution.researchPlan.capability || ""),
      queries: normalizeList(resolution.researchPlan.queries || []),
      urls: normalizeList(resolution.researchPlan.urls || []),
      providerPolicy: resolution.researchPlan.providerPolicy || {},
      safety: resolution.researchPlan.safety || {},
      citationRequirements: normalizeList(resolution.researchPlan.citationRequirements || []),
    } : null,
    recommended: resolution.recommended ? summarizeSourceCandidate(resolution.recommended) : null,
    candidates: Array.isArray(resolution.candidates)
      ? resolution.candidates.map(summarizeSourceCandidate)
      : [],
    policy: resolution.policy || {},
  };
}

function summarizeInstalledCapability(item = {}) {
  return {
    capability: normalizeSkillId(item.capability || ""),
    skillId: normalizeSkillId(item.skillId || ""),
    status: item.status || "",
    action: item.action || "",
    manifestPath: item.manifestPath || "",
    lockPath: item.lockPath || "",
    recordPath: item.recordPath || "",
    smoke: item.smoke ? {
      status: item.smoke.status || "",
      checkedAt: item.smoke.checkedAt || "",
      issues: Array.isArray(item.smoke.issues) ? item.smoke.issues : [],
    } : null,
    sourceResolution: item.sourceResolution ? summarizeSourceResolution(item.sourceResolution) : null,
  };
}

function summarizeBlockedCapability(item = {}) {
  return {
    capability: normalizeSkillId(item.capability || ""),
    code: item.code || "",
    reason: item.reason || "",
    issues: Array.isArray(item.issues) ? item.issues : [],
  };
}

function summarizeGap(gap = {}) {
  return {
    status: gap.status || "",
    missing: Array.isArray(gap.missing) ? gap.missing.map(normalizeSkillId).filter(Boolean) : [],
    blocked: Array.isArray(gap.blocked)
      ? gap.blocked.map((item) => ({
          requested: item.requested || "",
          reason: item.reason || "",
          skillId: item.skillId || "",
          status: item.status || "",
        }))
      : [],
    ready: Array.isArray(gap.ready)
      ? gap.ready.map((item) => ({
          requested: item.requested || "",
          skillId: item.skillId || "",
          status: item.status || "",
        }))
      : [],
  };
}

function buildCapabilityResolutionReport({
  missionPlan = {},
  gap = {},
  acquisitionPlan = {},
  sourceResolution = {},
  acquisition = {},
  postGap = {},
  rootDir = "",
  originalMissionResume = null,
} = {}) {
  const generatedAt = new Date().toISOString();
  const resolutions = Array.isArray(sourceResolution.resolutions)
    ? sourceResolution.resolutions.map(summarizeSourceResolution)
    : [];
  const installed = Array.isArray(acquisition.installed)
    ? acquisition.installed.map(summarizeInstalledCapability)
    : [];
  const blocked = Array.isArray(acquisition.blocked)
    ? acquisition.blocked.map(summarizeBlockedCapability)
    : [];
  const missingCapabilities = uniqueList([
    ...(Array.isArray(gap.missing) ? gap.missing : []),
    ...(Array.isArray(acquisitionPlan.missingCapabilities) ? acquisitionPlan.missingCapabilities : []),
  ]).map(normalizeSkillId).filter(Boolean);
  const reportSeed = {
    mission: missionPlan.id || missionPlan.missionId || missionPlan.missionTitle || missionPlan.title || "",
    missingCapabilities,
    generatedAt,
  };
  const id = `capability_resolution_${crypto.createHash("sha1").update(JSON.stringify(reportSeed)).digest("hex").slice(0, 10)}`;
  return {
    id,
    generatedAt,
    rootDir,
    mission: {
      id: missionPlan.id || missionPlan.missionId || "",
      title: missionPlan.missionTitle || missionPlan.title || "",
      type: missionPlan.missionType || missionPlan.type || "",
      relationToPrevious: missionPlan.relationToPrevious || missionPlan.previousMissionId || "",
    },
    initialGap: summarizeGap(gap),
    acquisitionPlan: {
      id: acquisitionPlan.id || "",
      missionType: acquisitionPlan.missionType || "",
      title: acquisitionPlan.missionTitle || acquisitionPlan.title || "",
      missingCapabilities,
      tasks: Array.isArray(acquisitionPlan.tasks)
        ? acquisitionPlan.tasks.map((task) => ({
            worker: task.worker || "",
            stageKey: task.stageKey || "",
            goal: task.goal || "",
            requiredCapabilities: normalizeList(task.requiredCapabilities || []).map(normalizeSkillId).filter(Boolean),
            acceptanceCriteria: normalizeList(task.acceptanceCriteria || []),
          }))
        : [],
      deliverables: Array.isArray(acquisitionPlan.deliverables)
        ? acquisitionPlan.deliverables.map((deliverable) => ({
            type: deliverable.type || "",
            title: deliverable.title || "",
            requiredCapabilities: normalizeList(deliverable.requiredCapabilities || []).map(normalizeSkillId).filter(Boolean),
          }))
        : [],
    },
    sourceResolution: {
      toolRunId: sourceResolution.toolRun?.id || sourceResolution.toolRunId || "",
      resolutions,
    },
    acquisition: {
      status: acquisition.status || "",
      startedAt: acquisition.startedAt || "",
      completedAt: acquisition.completedAt || "",
      installed,
      blocked,
      registrySizeBefore: acquisition.registrySizeBefore,
      registrySizeAfter: acquisition.registrySizeAfter,
    },
    postGap: summarizeGap(postGap),
    originalMissionResume: originalMissionResume || {
      status: postGap.status === "ready" ? "ready_to_resume" : "blocked",
      shouldResumeOriginalMission: postGap.status === "ready",
      strategy: "reexecute_original_mission_plan_after_capability_acquisition",
      nextAction: postGap.status === "ready"
        ? "executor_continue_original_mission"
        : "resolve_remaining_capability_gap",
    },
    policy: {
      noBusinessSpecificHandlers: true,
      externalInstallRequiresApproval: true,
      sourcePinningRequired: true,
      qaSmokeTestRequired: true,
      retryOriginalMissionWhenReady: postGap.status === "ready",
      completedOnlyWithVerifiedCapability: postGap.status === "ready" && blocked.length === 0,
    },
  };
}

function writeCapabilityResolutionReport({ rootDir = "", report = {} } = {}) {
  const resolvedRoot = path.resolve(rootDir || process.cwd());
  ensureDir(resolvedRoot);
  const safeId = normalizeSkillId(report.id || `capability_resolution_${Date.now()}`);
  const reportPath = path.join(resolvedRoot, SKILL_RESOLUTION_REPORT_DIR, `${safeId}.json`);
  const nextReport = {
    ...report,
    reportPath,
  };
  writeJsonFile(reportPath, nextReport);
  return {
    report: nextReport,
    reportPath,
  };
}

module.exports = {
  SKILL_MANIFEST_FILE,
  SKILL_LOCK_FILE,
  SKILL_INSTALL_RECORD_FILE,
  SKILL_ROLLBACK_DIR,
  SKILL_ISOLATED_RUNTIME_DIR,
  SKILL_INSTALL_PLAN_FILE,
  SKILL_INSTALL_LOG_FILE,
  SKILL_RESOLUTION_REPORT_DIR,
  normalizeSkillId,
  normalizeList,
  normalizeSkillManifest,
  skillManifestToCatalogEntry,
  loadSkillManifests,
  buildCatalogFromManifests,
  collectRequestedCapabilities,
  buildCapabilityGapReport,
  createCapabilityAcquisitionPlan,
  buildCapabilitySearchQuery,
  buildWebResearchPlan,
  resolveCapabilitySources,
  normalizeSourceCandidate,
  normalizeSkillPackageProtocol,
  validateSkillPackageProtocol,
  verifySkillPackageArtifact,
  normalizeSkillMarketplaceEntry,
  validateSkillMarketplaceEntry,
  buildSkillMarketplaceIndex,
  buildSkillSecurityReview,
  validateSkillRuntimePolicy,
  createSkillInstallApprovalRequest,
  validateSkillInstallApproval,
  validateRealInstallExecutionApproval,
  buildIsolatedSkillInstallPlan,
  runIsolatedSkillInstallPlan,
  executeIsolatedSkillInstall,
  deriveSkillManifestFromCapability,
  installLocalSkillManifest,
  installExternalSkillManifest,
  rollbackSkillInstall,
  auditInstalledSkillProductionReadiness,
  runSkillManifestSmokeTest,
  executeCapabilityAcquisition,
  buildCapabilityResolutionReport,
  writeCapabilityResolutionReport,
};
