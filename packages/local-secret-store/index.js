const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SECRET_REF_MARKER = "__lambooSecretRef";
const CLIENT_SECRET_PLACEHOLDER = "<configured>";

const SECRET_VALUE_PATTERNS = Object.freeze([
  { kind: "bearer_token", source: "\\bBearer\\s+[A-Za-z0-9._~+\\/=-]{12,}", flags: "gi" },
  { kind: "vercel_token", source: "\\bvcp_[A-Za-z0-9_-]{16,}", flags: "g" },
  { kind: "provider_token", source: "\\b(?:sk|pk|rk|pat|ghp|github_pat|xoxb|xoxp|xoxa|xoxr)_[A-Za-z0-9_-]{16,}", flags: "gi" },
  { kind: "google_oauth_token", source: "\\bya29\\.[A-Za-z0-9._-]{20,}", flags: "g" },
]);

const DEFAULT_SECRET_FIELD_NAMES = new Set([
  "apikey",
  "api_key",
  "accesskey",
  "access_key",
  "accesstoken",
  "access_token",
  "authtoken",
  "auth_token",
  "token",
  "refreshtoken",
  "refresh_token",
  "oauthrefreshtoken",
  "oauth_refresh_token",
  "oauthpkceverifier",
  "oauth_pkce_verifier",
  "clientsecret",
  "client_secret",
  "smtp_password",
  "smtppassword",
  "password",
  "privatekey",
  "private_key",
  "searchkey",
  "search_key",
  "serviceaccountjson",
  "service_account_json",
  "secret",
  "webhooksecret",
  "webhook_secret",
  "encodingaeskey",
  "encoding_aes_key",
]);

function normalizeKey(key = "") {
  return String(key || "").replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
}

function isSecretField(key = "") {
  return DEFAULT_SECRET_FIELD_NAMES.has(normalizeKey(key));
}

function isPlainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function isSecretRef(value) {
  return isPlainObject(value) && value[SECRET_REF_MARKER] === true && typeof value.id === "string";
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function deriveVaultKey(vault) {
  const salt = Buffer.from(vault.salt, "base64");
  const material = [
    "lamboo-local-runtime",
    os.hostname(),
    os.userInfo().username,
    process.env.USERDOMAIN || "",
    process.env.COMPUTERNAME || "",
  ].join("|");
  return crypto.scryptSync(material, salt, 32);
}

function encryptText(text, vault) {
  const key = deriveVaultKey(vault);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    value: encrypted.toString("base64"),
  };
}

function decryptText(record, vault) {
  const key = deriveVaultKey(vault);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(record.iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.value, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function createVault(baseDir) {
  const vaultPath = path.join(baseDir, "local-secret-vault.json");
  const vault = readJson(vaultPath, null) || {
    version: 1,
    provider: process.platform === "win32" ? "encrypted_vault_windows_user" : "encrypted_vault_local_user",
    salt: crypto.randomBytes(24).toString("base64"),
    secrets: {},
  };
  if (!vault.salt) vault.salt = crypto.randomBytes(24).toString("base64");
  if (!vault.secrets || typeof vault.secrets !== "object") vault.secrets = {};
  return { vaultPath, vault };
}

function secretIdFor(scope, pathParts, value) {
  const hash = crypto
    .createHash("sha256")
    .update([scope, pathParts.join("."), String(value)].join("|"))
    .digest("hex")
    .slice(0, 24);
  return `secret_${hash}`;
}

function secretRef(id, fieldName = "") {
  return {
    [SECRET_REF_MARKER]: true,
    id,
    status: "configured",
    provider: "local_secure_store",
    field: fieldName,
  };
}

function protectSecrets(input, options = {}) {
  const baseDir = options.baseDir || process.cwd();
  const scope = options.scope || "runtime";
  const { vaultPath, vault } = createVault(baseDir);
  let changed = false;

  function walk(value, pathParts) {
    if (Array.isArray(value)) return value.map((item, index) => walk(item, [...pathParts, String(index)]));
    if (!isPlainObject(value)) return value;
    if (isSecretRef(value)) return value;

    const output = {};
    for (const [key, child] of Object.entries(value)) {
      if (isSecretField(key)) {
        if (isSecretRef(child)) {
          output[key] = child;
          continue;
        }
        if (child === "" || child === null || child === undefined || child === CLIENT_SECRET_PLACEHOLDER) {
          output[key] = child === CLIENT_SECRET_PLACEHOLDER ? "" : child;
          continue;
        }
        if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
          const id = secretIdFor(scope, [...pathParts, key], child);
          vault.secrets[id] = {
            algorithm: "aes-256-gcm",
            createdAt: vault.secrets[id]?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            ...encryptText(String(child), vault),
          };
          output[key] = secretRef(id, key);
          changed = true;
          continue;
        }
      }
      output[key] = walk(child, [...pathParts, key]);
    }
    return output;
  }

  const protectedValue = walk(input, []);
  if (changed) writeJson(vaultPath, vault);
  return protectedValue;
}

function resolveSecretsWithAudit(input, options = {}) {
  const baseDir = options.baseDir || process.cwd();
  const { vault } = createVault(baseDir);
  const audit = {
    version: "lamboo.credential-health.v1",
    provider: vault.provider || "local_secure_store",
    configuredRefs: [],
    missingRefs: [],
    unreadableRefs: [],
  };

  function walk(value, pathParts = []) {
    if (Array.isArray(value)) return value.map((item, index) => walk(item, [...pathParts, String(index)]));
    if (isSecretRef(value)) {
      const record = vault.secrets[value.id];
      const ref = { id: value.id, field: value.field || "", path: pathParts.join(".") };
      if (!record) {
        audit.missingRefs.push(ref);
        return "";
      }
      try {
        const resolved = decryptText(record, vault);
        audit.configuredRefs.push(ref);
        return resolved;
      } catch {
        audit.unreadableRefs.push(ref);
        return "";
      }
    }
    if (!isPlainObject(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, walk(child, [...pathParts, key])]));
  }

  const value = walk(input);
  audit.status = audit.missingRefs.length || audit.unreadableRefs.length ? "needs_recovery" : "healthy";
  audit.checkedAt = new Date().toISOString();
  if (options.strict === true && audit.status !== "healthy") {
    const error = new Error("One or more stored credentials are missing or cannot be decrypted on this device.");
    error.code = "CREDENTIAL_REQUIRED";
    error.statusCode = 401;
    error.credentialHealth = audit;
    throw error;
  }
  return { value, audit };
}

function resolveSecrets(input, options = {}) {
  return resolveSecretsWithAudit(input, options).value;
}

function redactSecrets(input) {
  function walk(value, key = "") {
    if (Array.isArray(value)) return value.map((item) => walk(item));
    if (isSecretRef(value)) return CLIENT_SECRET_PLACEHOLDER;
    if (!isPlainObject(value)) {
      if (isSecretField(key) && value) return CLIENT_SECRET_PLACEHOLDER;
      if (typeof value === "string") {
        return SECRET_VALUE_PATTERNS.reduce((current, pattern) => (
          current.replace(new RegExp(pattern.source, pattern.flags), `<redacted:${pattern.kind}>`)
        ), value);
      }
      return value;
    }
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, walk(child, childKey)]));
  }
  return walk(input);
}

function scanPlaintextSecrets(input) {
  const findings = [];
  function walk(value, pathParts) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, [...pathParts, String(index)]));
      return;
    }
    if (typeof value === "string") {
      for (const pattern of SECRET_VALUE_PATTERNS) {
        if (new RegExp(pattern.source, pattern.flags).test(value)) {
          findings.push(`${pathParts.join(".") || "$"}:${pattern.kind}`);
        }
      }
      return;
    }
    if (!isPlainObject(value)) return;
    if (isSecretRef(value)) return;
    for (const [key, child] of Object.entries(value)) {
      const childPath = [...pathParts, key];
      if (isSecretField(key) && typeof child === "string" && child && child !== CLIENT_SECRET_PLACEHOLDER) {
        findings.push(childPath.join("."));
      }
      walk(child, childPath);
    }
  }
  walk(input, []);
  return findings;
}

function countSecretRefs(input) {
  let count = 0;
  function walk(value) {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!isPlainObject(value)) return;
    if (isSecretRef(value)) {
      count += 1;
      return;
    }
    Object.values(value).forEach(walk);
  }
  walk(input);
  return count;
}

function buildSecretAudit(input) {
  return {
    plaintextFindings: scanPlaintextSecrets(input),
    secretRefCount: countSecretRefs(input),
  };
}

module.exports = {
  CLIENT_SECRET_PLACEHOLDER,
  SECRET_REF_MARKER,
  buildSecretAudit,
  isSecretField,
  isSecretRef,
  protectSecrets,
  redactSecrets,
  resolveSecrets,
  resolveSecretsWithAudit,
};
