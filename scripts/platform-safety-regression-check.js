const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const ignoredDirs = new Set([
  ".git",
  "node_modules",
  "data",
  "uploads",
  "vendor",
  "outputs",
  "agent-output",
  "__pycache__",
]);

const scannedExtensions = new Set([
  ".js",
  ".json",
  ".md",
  ".html",
  ".css",
  ".mjs",
  ".cjs",
]);

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (ignoredDirs.has(entry.name)) continue;
      walk(path.join(dir, entry.name), files);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (scannedExtensions.has(ext)) files.push(path.join(dir, entry.name));
  }
  return files;
}

function lineOf(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

function rel(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function findSecretLeaks(filePath, text) {
  const findings = [];
  const allowedFakeValues = [
    "configured-for-smoke",
    "refresh-token-without-client",
    "dummy-access-token",
    "cf-token",
    "sentry-token",
    "azure-doc-key",
    "azure-search-key",
  ];
  const checks = [
    {
      name: "OpenAI/DeepSeek style secret key",
      regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
      allow(match) {
        const value = String(match[0] || "").toLowerCase();
        return value.includes("your-") || value.includes("key-here") || value.includes("example") || value.includes("placeholder");
      },
    },
    {
      name: "Google API key",
      regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    },
    {
      name: "hard-coded credential field",
      regex: /\b(apiKey|accessToken|refreshToken|authToken|smtpPassword|clientSecret|privateKey|secret)\s*[:=]\s*["'`]([^"'`]{12,})["'`]/gi,
      allow(match) {
        const value = String(match[2] || "");
        if (allowedFakeValues.includes(value)) return true;
        return [
          "<configured>",
          "mock",
          "test",
          "local",
          "demo",
          "sample",
          "example",
          "placeholder",
          "your-",
          "process.env",
          "crypto.randombytes",
        ].some((token) => value.toLowerCase().includes(token));
      },
    },
  ];

  for (const check of checks) {
    for (const match of text.matchAll(check.regex)) {
      if (check.allow && check.allow(match)) continue;
      findings.push({
        file: rel(filePath),
        line: lineOf(text, match.index || 0),
        rule: check.name,
      });
    }
  }
  return findings;
}

function findOwnerCopyRegressions(filePath, text) {
  if (!rel(filePath).startsWith("public/")) return [];
  const forbiddenPhrases = [
    "API Key、访问 Token",
    "配置 IMAP / SMTP",
    "配置 IMAP/SMTP",
    "SMTP Host",
    "SSH 用户名",
    "服务器 IP / Host",
    "Webhook 数据源",
    "检查真实连接",
    "老板侧不用填写这些技术细节",
  ];
  const findings = [];
  for (const phrase of forbiddenPhrases) {
    let index = text.indexOf(phrase);
    while (index !== -1) {
      findings.push({
        file: rel(filePath),
        line: lineOf(text, index),
        rule: `owner-facing technical copy: ${phrase}`,
      });
      index = text.indexOf(phrase, index + phrase.length);
    }
  }
  return findings;
}

function findGitIgnoreRegressions() {
  const gitignorePath = path.join(root, ".gitignore");
  const findings = [];
  if (!fs.existsSync(gitignorePath)) {
    return [{ file: ".gitignore", line: 1, rule: "missing .gitignore for local secrets and generated artifacts" }];
  }
  const text = fs.readFileSync(gitignorePath, "utf8");
  const normalizedLines = new Set(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  const required = [
    ".env",
    ".env.local",
    "!.env.example",
    "node_modules/",
    "*.log",
    "tmp/",
    "outputs/",
    "agent-output/",
    "data/uploads/",
    "data/published/",
    "data/skill-artifacts/",
    "data/codex-cli-runs/",
    "data/workflow-data*.json",
  ];
  for (const pattern of required) {
    if (!normalizedLines.has(pattern)) {
      findings.push({
        file: ".gitignore",
        line: 1,
        rule: `missing ignore pattern: ${pattern}`,
      });
    }
  }
  return findings;
}

function main() {
  const files = walk(root);
  const findings = [];
  findings.push(...findGitIgnoreRegressions());
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    findings.push(...findSecretLeaks(file, text));
    findings.push(...findOwnerCopyRegressions(file, text));
  }
  if (findings.length) {
    console.error("Platform safety regression check failed:");
    for (const finding of findings) {
      console.error(`- ${finding.file}:${finding.line} ${finding.rule}`);
    }
    process.exit(1);
  }
  console.log(`Platform safety regression passed: ${files.length} source files checked.`);
}

main();
