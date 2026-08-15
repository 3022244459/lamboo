const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { validatePluginManifest } = require("../plugin-runtime");

const PLUGIN_PACKAGE_PROTOCOL_VERSION = "lamboo.plugin-package.v1";
const PLUGIN_PACKAGE_FORMAT = "lamboo-plugin+json";
const DEFAULT_MAX_FILE_COUNT = 256;
const DEFAULT_MAX_PACKAGE_BYTES = 8 * 1024 * 1024;
const PROJECT_MANIFEST_FILES = Object.freeze([
  "plugin.json",
  ".lamboo-plugin/plugin.json",
]);
const PACKAGE_ROOT_FILES = new Set([
  "plugin.json",
  "README.md",
  "LICENSE",
  "LICENSE.md",
  "CHANGELOG.md",
]);
const PACKAGE_ROOT_DIRS = new Set([
  "assets",
  "connectors",
  "mcp",
  "prompts",
  "skills",
  "templates",
  "tests",
  "tools",
]);
const IGNORED_NAMES = new Set([
  ".DS_Store",
  ".git",
  ".lamboo-keys",
  "node_modules",
]);
const SENSITIVE_FILE_PATTERNS = Object.freeze([
  /^\.env(?:\.|$)/i,
  /(?:^|\/)(?:id_rsa|id_ed25519)$/i,
  /(?:private|secret)[_-]?key/i,
  /\.(?:key|p12|pfx)$/i,
]);

function normalizePath(value = "") {
  return String(value || "").replaceAll("\\", "/").replace(/^\.\//, "");
}

function safePackagePath(value = "") {
  const normalized = normalizePath(value);
  return Boolean(
    normalized
    && !normalized.startsWith("/")
    && !normalized.includes("\0")
    && !normalized.split("/").includes("..")
  );
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object" || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
  );
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function sha256Integrity(value) {
  return `sha256-${crypto.createHash("sha256").update(value).digest("base64")}`;
}

function findProjectManifest(projectDir = "") {
  const root = path.resolve(projectDir || ".");
  for (const relativePath of PROJECT_MANIFEST_FILES) {
    const manifestPath = path.join(root, relativePath);
    if (fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile()) {
      return { root, manifestPath, relativePath: normalizePath(relativePath) };
    }
  }
  return { root, manifestPath: "", relativePath: "" };
}

function isSensitiveFile(relativePath = "") {
  const normalized = normalizePath(relativePath);
  return SENSITIVE_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}

function collectProjectFiles(projectDir = "", options = {}) {
  const root = path.resolve(projectDir || ".");
  const maxFileCount = Number(options.maxFileCount || DEFAULT_MAX_FILE_COUNT);
  const maxPackageBytes = Number(options.maxPackageBytes || DEFAULT_MAX_PACKAGE_BYTES);
  const files = [];
  const issues = [];
  let totalBytes = 0;
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (IGNORED_NAMES.has(entry.name)) continue;
      const absolutePath = path.join(directory, entry.name);
      const relativePath = normalizePath(path.relative(root, absolutePath));
      const firstSegment = relativePath.split("/")[0];
      if (entry.isDirectory()) {
        if (firstSegment !== ".lamboo-plugin" && !PACKAGE_ROOT_DIRS.has(firstSegment)) continue;
        const directoryStat = fs.lstatSync(absolutePath);
        if (directoryStat.isSymbolicLink()) {
          issues.push({
            code: "PLUGIN_PACKAGE_SYMLINK_FORBIDDEN",
            path: relativePath,
            message: "Plugin packages cannot contain symbolic links.",
          });
          continue;
        }
        visit(absolutePath);
        continue;
      }
      if (relativePath === ".lamboo-plugin/plugin.json") {
        // The alternate manifest location is packageable, but other hidden
        // SDK state never enters an artifact.
      } else if (relativePath.startsWith(".lamboo-plugin/")) {
        continue;
      } else if (!relativePath.includes("/")) {
        if (!PACKAGE_ROOT_FILES.has(relativePath)) continue;
      } else if (!PACKAGE_ROOT_DIRS.has(firstSegment)) {
        continue;
      }
      const lstat = fs.lstatSync(absolutePath);
      if (lstat.isSymbolicLink()) {
        issues.push({
          code: "PLUGIN_PACKAGE_SYMLINK_FORBIDDEN",
          path: relativePath,
          message: "Plugin packages cannot contain symbolic links.",
        });
        continue;
      }
      if (!entry.isFile()) continue;
      if (!safePackagePath(relativePath)) {
        issues.push({ code: "PLUGIN_PACKAGE_PATH_INVALID", path: relativePath });
        continue;
      }
      const stat = fs.statSync(absolutePath);
      totalBytes += stat.size;
      files.push({
        absolutePath,
        path: relativePath,
        size: stat.size,
        mode: stat.mode & 0o777,
        executable: Boolean(stat.mode & 0o111),
      });
    }
  };
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    return {
      root,
      files: [],
      totalBytes: 0,
      issues: [{ code: "PLUGIN_PROJECT_NOT_FOUND", path: root }],
    };
  }
  visit(root);
  if (files.length > maxFileCount) {
    issues.push({
      code: "PLUGIN_PACKAGE_FILE_COUNT_EXCEEDED",
      value: files.length,
      limit: maxFileCount,
    });
  }
  if (totalBytes > maxPackageBytes) {
    issues.push({
      code: "PLUGIN_PACKAGE_SIZE_EXCEEDED",
      value: totalBytes,
      limit: maxPackageBytes,
    });
  }
  for (const file of files) {
    if (isSensitiveFile(file.path)) {
      issues.push({
        code: "PLUGIN_PACKAGE_SECRET_FILE_FORBIDDEN",
        path: file.path,
        message: "Credentials and private keys must never be embedded in a plugin package.",
      });
    }
  }
  return {
    root,
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
    totalBytes,
    issues,
  };
}

function scanFileForSecurity(file = {}) {
  if (!file.absolutePath || file.size > 1_000_000) return [];
  const extension = path.extname(file.path).toLowerCase();
  if (![".js", ".cjs", ".mjs", ".ts", ".json", ".md", ".yaml", ".yml"].includes(extension)) return [];
  const text = fs.readFileSync(file.absolutePath, "utf8");
  const findings = [];
  const rules = [
    [/(?:BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY)/, "PLUGIN_EMBEDDED_PRIVATE_KEY", "blocked"],
    [/(?:child_process|node:child_process|\bexecSync\s*\(|\bspawnSync\s*\()/, "PLUGIN_PROCESS_EXECUTION_REVIEW_REQUIRED", "manual_review"],
    [/(?:\beval\s*\(|new\s+Function\s*\()/, "PLUGIN_DYNAMIC_CODE_REVIEW_REQUIRED", "manual_review"],
    [/(?:process\.env\b)/, "PLUGIN_SECRET_ACCESS_REVIEW_REQUIRED", "manual_review"],
  ];
  for (const [pattern, code, severity] of rules) {
    if (pattern.test(text)) findings.push({ code, severity, path: file.path });
  }
  return findings;
}

function buildPluginSecurityReview({ manifest = {}, files = [], visibility = "public", approval = {} } = {}) {
  const validation = validatePluginManifest(manifest, { requireActionLevelPermissions: true });
  const findings = [];
  for (const error of validation.errors) {
    findings.push({
      code: error.code,
      severity: "blocked",
      field: error.field || "",
    });
  }
  for (const file of files) findings.push(...scanFileForSecurity(file));
  const dangerousPermissions = (validation.manifest.permissions || [])
    .filter((permission) => ["approval_required", "high", "critical"].includes(permission.risk)
      || [
        "account_automation", "browser_automation", "filesystem_delete", "filesystem_write",
        "native_binary", "network_write", "payment_write", "secret_read", "shell_exec",
      ].includes(permission.id))
    .map((permission) => permission.id);
  if (dangerousPermissions.length) {
    findings.push({
      code: "PLUGIN_HIGH_RISK_PERMISSION_REVIEW_REQUIRED",
      severity: "manual_review",
      permissions: dangerousPermissions,
    });
  }
  if (validation.manifest.runtime.type === "local_command"
    || (validation.manifest.components.mcpServers || []).some((server) => server.transport === "stdio")) {
    findings.push({
      code: "PLUGIN_LOCAL_PROCESS_REVIEW_REQUIRED",
      severity: "manual_review",
    });
  }
  if (files.some((file) => file.executable)) {
    findings.push({
      code: "PLUGIN_EXECUTABLE_FILE_REVIEW_REQUIRED",
      severity: "manual_review",
      paths: files.filter((file) => file.executable).map((file) => file.path),
    });
  }
  if (visibility === "public" && !validation.manifest.publisher.verified) {
    findings.push({
      code: "PLUGIN_PUBLIC_PUBLISHER_VERIFICATION_REQUIRED",
      severity: "manual_review",
    });
  }
  const approvedCodes = new Set(Array.isArray(approval.approvedFindingCodes) ? approval.approvedFindingCodes : []);
  const unresolved = findings.filter((finding) => (
    finding.severity === "blocked" || !approvedCodes.has(finding.code)
  ));
  const blocked = unresolved.some((finding) => finding.severity === "blocked");
  const manual = unresolved.some((finding) => finding.severity === "manual_review");
  return {
    protocolVersion: "lamboo.plugin-security-review.v1",
    status: blocked ? "blocked" : manual ? "requires_manual_review" : "passed",
    visibility,
    manifestDigest: validation.digest,
    findings,
    unresolvedFindings: unresolved,
    dangerousPermissions,
    reviewedBy: String(approval.reviewedBy || ""),
    reviewedAt: approval.reviewedAt || "",
  };
}

function validatePluginProject(projectDir = "", options = {}) {
  const manifestLocation = findProjectManifest(projectDir);
  const issues = [];
  let manifest = null;
  if (!manifestLocation.manifestPath) {
    issues.push({ code: "PLUGIN_PROJECT_MANIFEST_REQUIRED", path: manifestLocation.root });
  } else {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestLocation.manifestPath, "utf8"));
    } catch (error) {
      issues.push({ code: "PLUGIN_PROJECT_MANIFEST_INVALID_JSON", message: error.message });
    }
  }
  const collection = collectProjectFiles(manifestLocation.root, options);
  issues.push(...collection.issues);
  const manifestValidation = manifest
    ? validatePluginManifest(manifest, { requireActionLevelPermissions: true })
    : { valid: false, manifest: {}, errors: [], warnings: [], digest: "" };
  issues.push(...manifestValidation.errors.map((error) => ({ ...error, severity: "blocked" })));
  const review = manifest
    ? buildPluginSecurityReview({
        manifest,
        files: collection.files,
        visibility: options.visibility || "public",
        approval: options.approval || {},
      })
    : { status: "blocked", findings: [], unresolvedFindings: [] };
  return {
    valid: !issues.length,
    projectDir: manifestLocation.root,
    manifestPath: manifestLocation.manifestPath,
    manifest: manifestValidation.manifest,
    manifestValidation,
    files: collection.files,
    totalBytes: collection.totalBytes,
    issues,
    securityReview: review,
  };
}

function packageUnsignedPayload(envelope = {}) {
  return {
    protocolVersion: envelope.protocolVersion,
    packageFormat: envelope.packageFormat,
    manifest: envelope.manifest,
    files: envelope.files,
    createdAt: envelope.createdAt,
    sdkVersion: envelope.sdkVersion,
  };
}

function pluginPackageDigest(envelope = {}) {
  return sha256Hex(canonicalJson(packageUnsignedPayload(envelope)));
}

function publicKeyId(publicKeyPem = "") {
  const publicKey = crypto.createPublicKey(publicKeyPem).export({ type: "spki", format: "der" });
  return `ed25519:${sha256Hex(publicKey).slice(0, 24)}`;
}

function createPluginSigningKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" });
  return {
    algorithm: "ed25519",
    keyId: publicKeyId(publicKeyPem),
    publicKeyPem,
    privateKeyPem,
  };
}

function createPluginPackage({
  projectDir = "",
  privateKeyPem = "",
  publicKeyPem = "",
  keyId = "",
  visibility = "public",
  approval = {},
  createdAt = new Date().toISOString(),
} = {}) {
  if (!privateKeyPem) {
    const error = new Error("Plugin packages must be signed with an Ed25519 private key.");
    error.code = "PLUGIN_PACKAGE_SIGNING_KEY_REQUIRED";
    throw error;
  }
  const derivedPublicKeyPem = publicKeyPem || crypto.createPublicKey(privateKeyPem).export({ type: "spki", format: "pem" });
  const validation = validatePluginProject(projectDir, { visibility, approval });
  if (!validation.valid) {
    const error = new Error("Plugin project validation failed before packaging.");
    error.code = "PLUGIN_PROJECT_INVALID";
    error.issues = validation.issues;
    throw error;
  }
  if (validation.securityReview.status === "blocked") {
    const error = new Error("Plugin security review blocked packaging.");
    error.code = "PLUGIN_SECURITY_REVIEW_BLOCKED";
    error.review = validation.securityReview;
    throw error;
  }
  const files = validation.files.map((file) => {
    const content = fs.readFileSync(file.absolutePath);
    return {
      path: file.path,
      size: file.size,
      mode: file.mode,
      sha256: sha256Hex(content),
      contentBase64: content.toString("base64"),
    };
  });
  const envelope = {
    protocolVersion: PLUGIN_PACKAGE_PROTOCOL_VERSION,
    packageFormat: PLUGIN_PACKAGE_FORMAT,
    manifest: validation.manifest,
    files,
    createdAt,
    sdkVersion: "0.1.0",
  };
  const digest = pluginPackageDigest(envelope);
  const signatureValue = crypto.sign(null, Buffer.from(digest, "hex"), privateKeyPem).toString("base64");
  return {
    ...envelope,
    digest,
    integrity: `sha256-${Buffer.from(digest, "hex").toString("base64")}`,
    signature: {
      algorithm: "ed25519",
      keyId: keyId || publicKeyId(derivedPublicKeyPem),
      value: signatureValue,
      signedDigest: digest,
      publicKeyPem: derivedPublicKeyPem,
    },
    securityReview: validation.securityReview,
  };
}

function trustedKeyForPackage(envelope = {}, options = {}) {
  const keyId = String(envelope.signature?.keyId || "");
  const trustStore = options.trustStore && typeof options.trustStore === "object" ? options.trustStore : {};
  const trusted = trustStore[keyId];
  if (typeof trusted === "string") return { publicKeyPem: trusted, trustLevel: "registry_trusted" };
  if (trusted?.publicKeyPem) return { publicKeyPem: trusted.publicKeyPem, trustLevel: trusted.trustLevel || "registry_trusted" };
  if (options.publicKeyPem) return { publicKeyPem: options.publicKeyPem, trustLevel: "explicit_key" };
  if (options.allowEmbeddedPublicKey && envelope.signature?.publicKeyPem) {
    return { publicKeyPem: envelope.signature.publicKeyPem, trustLevel: "self_signed" };
  }
  return { publicKeyPem: "", trustLevel: "untrusted" };
}

function verifyPluginPackage(envelope = {}, options = {}) {
  const issues = [];
  if (envelope.protocolVersion !== PLUGIN_PACKAGE_PROTOCOL_VERSION) {
    issues.push({ code: "PLUGIN_PACKAGE_PROTOCOL_UNSUPPORTED" });
  }
  if (envelope.packageFormat !== PLUGIN_PACKAGE_FORMAT) {
    issues.push({ code: "PLUGIN_PACKAGE_FORMAT_UNSUPPORTED" });
  }
  const manifestValidation = validatePluginManifest(envelope.manifest || {}, { requireActionLevelPermissions: true });
  issues.push(...manifestValidation.errors);
  const files = Array.isArray(envelope.files) ? envelope.files : [];
  const seen = new Set();
  for (const file of files) {
    if (!safePackagePath(file.path) || seen.has(file.path)) {
      issues.push({ code: "PLUGIN_PACKAGE_FILE_PATH_INVALID", path: file.path });
      continue;
    }
    seen.add(file.path);
    const content = Buffer.from(String(file.contentBase64 || ""), "base64");
    if (content.length !== Number(file.size) || sha256Hex(content) !== file.sha256) {
      issues.push({ code: "PLUGIN_PACKAGE_FILE_DIGEST_MISMATCH", path: file.path });
    }
    if (isSensitiveFile(file.path)) {
      issues.push({ code: "PLUGIN_PACKAGE_SECRET_FILE_FORBIDDEN", path: file.path });
    }
  }
  const actualDigest = pluginPackageDigest(envelope);
  if (!envelope.digest || actualDigest !== envelope.digest || envelope.signature?.signedDigest !== actualDigest) {
    issues.push({ code: "PLUGIN_PACKAGE_DIGEST_MISMATCH" });
  }
  const trustedKey = trustedKeyForPackage(envelope, options);
  if (!trustedKey.publicKeyPem) {
    issues.push({ code: "PLUGIN_PACKAGE_PUBLISHER_KEY_UNTRUSTED" });
  } else if (envelope.signature?.algorithm !== "ed25519") {
    issues.push({ code: "PLUGIN_PACKAGE_SIGNATURE_ALGORITHM_UNSUPPORTED" });
  } else {
    try {
      const validSignature = crypto.verify(
        null,
        Buffer.from(actualDigest, "hex"),
        trustedKey.publicKeyPem,
        Buffer.from(String(envelope.signature?.value || ""), "base64"),
      );
      if (!validSignature) issues.push({ code: "PLUGIN_PACKAGE_SIGNATURE_INVALID" });
    } catch (error) {
      issues.push({ code: "PLUGIN_PACKAGE_SIGNATURE_INVALID", message: error.message });
    }
  }
  return {
    valid: issues.length === 0,
    status: issues.length ? "blocked" : "verified",
    issues,
    digest: actualDigest,
    integrity: `sha256-${Buffer.from(actualDigest, "hex").toString("base64")}`,
    keyId: String(envelope.signature?.keyId || ""),
    trustLevel: trustedKey.trustLevel,
    manifest: manifestValidation.manifest,
    fileCount: files.length,
    totalBytes: files.reduce((total, file) => total + Number(file.size || 0), 0),
    verifiedAt: issues.length ? "" : new Date().toISOString(),
  };
}

function writePluginPackage(packagePath = "", envelope = {}) {
  const resolved = path.resolve(packagePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(envelope, null, 2)}\n`, { mode: 0o644 });
  return resolved;
}

function readPluginPackage(packagePath = "") {
  return JSON.parse(fs.readFileSync(path.resolve(packagePath), "utf8"));
}

function extractPluginPackage(envelope = {}, targetDir = "", options = {}) {
  const verification = verifyPluginPackage(envelope, options);
  if (!verification.valid) {
    const error = new Error("Plugin package verification failed before extraction.");
    error.code = "PLUGIN_PACKAGE_VERIFICATION_FAILED";
    error.verification = verification;
    throw error;
  }
  const root = path.resolve(targetDir);
  fs.mkdirSync(root, { recursive: true });
  for (const file of envelope.files || []) {
    const target = path.resolve(root, normalizePath(file.path));
    if (!target.startsWith(`${root}${path.sep}`)) {
      const error = new Error("Plugin package path escaped the extraction directory.");
      error.code = "PLUGIN_PACKAGE_EXTRACTION_PATH_ESCAPE";
      throw error;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(file.contentBase64, "base64"), { mode: Number(file.mode || 0o644) & 0o777 });
  }
  return { status: "extracted", targetDir: root, verification };
}

function scaffoldPluginProject({ projectDir = "", id = "example_plugin", name = "Example Plugin", publisher = "Your Company" } = {}) {
  const root = path.resolve(projectDir || id);
  if (fs.existsSync(root) && fs.readdirSync(root).length) {
    const error = new Error("Plugin scaffold target must be empty.");
    error.code = "PLUGIN_SCAFFOLD_TARGET_NOT_EMPTY";
    throw error;
  }
  fs.mkdirSync(path.join(root, "skills"), { recursive: true });
  fs.mkdirSync(path.join(root, "tools"), { recursive: true });
  const manifest = {
    protocolVersion: "lamboo.plugin.v1",
    id,
    name,
    version: "0.1.0",
    description: "Describe the reusable business capability this plugin provides.",
    category: "business",
    publisher: { name: publisher, verified: false },
    capabilities: [`${id}.execute`],
    components: { skills: ["skills/SKILL.md"], tools: ["tools/index.js"] },
    runtime: { type: "native", entry: "tools/index.js", minLambooVersion: "0.1.4" },
    auth: { type: "none", required: false, scopes: [], configSchema: {} },
    permissions: [{ id: "network_read", actions: ["execute"], scopes: [], risk: "low" }],
    source: { type: "skill_package" },
    smokeTest: { mode: "mock", action: "execute", input: {}, expectedStatus: "passed" },
    deliverableTypes: ["provider_result"],
  };
  fs.writeFileSync(path.join(root, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(root, "skills", "SKILL.md"), `# ${name}\n\nDescribe when and how Lamboo should use this capability.\n`);
  fs.writeFileSync(path.join(root, "tools", "index.js"), "module.exports = { async execute(input = {}) { return { status: \"passed\", input }; } };\n");
  fs.writeFileSync(path.join(root, "README.md"), `# ${name}\n\nBuilt with the Lamboo Community Plugin SDK.\n`);
  return { status: "created", projectDir: root, manifestPath: path.join(root, "plugin.json"), manifest };
}

module.exports = {
  PLUGIN_PACKAGE_PROTOCOL_VERSION,
  PLUGIN_PACKAGE_FORMAT,
  DEFAULT_MAX_FILE_COUNT,
  DEFAULT_MAX_PACKAGE_BYTES,
  PROJECT_MANIFEST_FILES,
  canonicalJson,
  sha256Hex,
  sha256Integrity,
  safePackagePath,
  findProjectManifest,
  collectProjectFiles,
  buildPluginSecurityReview,
  validatePluginProject,
  pluginPackageDigest,
  publicKeyId,
  createPluginSigningKeyPair,
  createPluginPackage,
  verifyPluginPackage,
  writePluginPackage,
  readPluginPackage,
  extractPluginPackage,
  scaffoldPluginProject,
};
