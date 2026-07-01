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
    moduleKeys: uniqueList(raw.moduleKeys || []),
    moduleKeysAny: uniqueList(raw.moduleKeysAny || []),
    localModules: uniqueList(raw.localModules || []),
    adapterModes: uniqueList(raw.adapterModes || ["mock"]),
    runtime: raw.runtime && typeof raw.runtime === "object" ? raw.runtime : {},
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
  return findSkillManifestFiles(rootDir).map((manifestPath) => {
    const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return normalizeSkillManifest(raw, path.dirname(manifestPath));
  });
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
      searchRequiresConfiguredProvider: true,
      allowedSearchProviders: ["brave", "bing", "tavily", "serper"],
      directUrlFetchAllowedWithoutSearchProvider: true,
      modelProviderIsNotSearchProvider: true,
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

function normalizeSourceCandidate(candidate = {}, capability = "") {
  const normalizedCapability = normalizeSkillId(candidate.capability || capability);
  const url = String(candidate.url || candidate.sourceUrl || candidate.repoUrl || "").trim();
  const sourceType = normalizeSkillId(candidate.sourceType || sourceTypeFromUrl(url));
  const packageName = String(candidate.packageName || candidate.package || parseNpmPackageNameFromUrl(url)).trim();
  const githubRepo = String(candidate.githubRepo || candidate.repo || parseGithubRepoFromUrl(url)).trim();
  const version = String(candidate.version || candidate.packageVersion || "").trim();
  const commitSha = String(candidate.commitSha || candidate.commit || candidate.revision || "").trim();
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
      : sourceType === "github_repo" || sourceType === "npm_package",
    riskLevel: String(candidate.riskLevel || candidateRiskForSource(sourceType)).trim(),
    snippet: String(candidate.snippet || candidate.description || "").trim(),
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
      versionPinRequired: ["npm_package", "npm", "github_repo", "github"].includes(normalizedCandidate.sourceType),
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
    approvalId: approval.id || "",
    installedAt: new Date().toISOString(),
    installedBy,
    installMode: normalizedCandidate.installMode || normalizedCandidate.sourceType,
    manifestSha256: hashJson(persistedManifest),
    rollbackId: rollback?.id || "",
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
  const dirs = safeRuntimeInstallDir(
    rootDir,
    normalizedCandidate.capability,
    installId || `install_${crypto.randomUUID().slice(0, 8)}`,
  );
  const commands = [];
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
  const log = {
    status: executeRealInstall ? "completed" : "planned",
    startedAt,
    completedAt: new Date().toISOString(),
    executeRealInstall,
    commandResults,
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
    candidate: plan.candidate,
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

module.exports = {
  SKILL_MANIFEST_FILE,
  SKILL_LOCK_FILE,
  SKILL_INSTALL_RECORD_FILE,
  SKILL_ROLLBACK_DIR,
  SKILL_ISOLATED_RUNTIME_DIR,
  SKILL_INSTALL_PLAN_FILE,
  SKILL_INSTALL_LOG_FILE,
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
  createSkillInstallApprovalRequest,
  validateSkillInstallApproval,
  buildIsolatedSkillInstallPlan,
  runIsolatedSkillInstallPlan,
  executeIsolatedSkillInstall,
  deriveSkillManifestFromCapability,
  installLocalSkillManifest,
  installExternalSkillManifest,
  rollbackSkillInstall,
  runSkillManifestSmokeTest,
  executeCapabilityAcquisition,
};
