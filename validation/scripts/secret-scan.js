#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const {
  portableRelative,
  repoRoot,
  reportsRoot,
  run,
  writeJson,
} = require("./lib");

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const patterns = [
  { id: "private_key", severity: "critical", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { id: "github_token", severity: "critical", regex: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}\b/g },
  { id: "openai_key", severity: "critical", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: "aws_access_key", severity: "critical", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: "alibaba_access_key", severity: "critical", regex: /\bLTAI[A-Za-z0-9]{12,}\b/g },
  { id: "google_api_key", severity: "critical", regex: /\bAIza[A-Za-z0-9_-]{30,}\b/g },
  { id: "google_oauth_access_token", severity: "critical", regex: /\bya29\.[A-Za-z0-9_-]{20,}\b/g },
  { id: "google_oauth_refresh_token", severity: "critical", regex: /\b1\/\/[A-Za-z0-9_-]{20,}\b/g },
  { id: "google_oauth_client_id", severity: "review", regex: /\b\d{6,}-[A-Za-z0-9_-]{12,}\.apps\.googleusercontent\.com\b/g },
  { id: "vercel_token", severity: "critical", regex: /\bvcp_[A-Za-z0-9_-]{20,}\b/g },
  {
    id: "assigned_secret",
    severity: "review",
    regex: /\b(?:api[_-]?key|access[_-]?key|client[_-]?secret|auth[_-]?token|password|passwd)\b\s*[:=]\s*["']([^"'\r\n]{12,})["']/gi,
  },
];

const placeholderMarkers = [
  "example",
  "sample",
  "fixture",
  "mock",
  "dummy",
  "test-",
  "test_",
  "regression",
  "redacted",
  "changeme",
  "replace-me",
  "replace_with",
  "your-",
  "your_",
  "<your",
  "${",
  "process.env",
  "local-auth-secret",
];

function textFile(buffer) {
  if (!buffer.length) return true;
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  return !sample.includes(0);
}

function allowlisted(filePath, line) {
  const normalized = `${filePath} ${line}`.toLowerCase();
  if (/\.(?:example|template)$/.test(filePath)) return true;
  return placeholderMarkers.some((marker) => normalized.includes(marker));
}

function scanText(text, filePath, source, commit = "") {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const pattern of patterns) {
      pattern.regex.lastIndex = 0;
      if (!pattern.regex.test(line)) continue;
      const isAllowlisted = allowlisted(filePath, line);
      findings.push({
        source,
        commit: commit ? commit.slice(0, 12) : "",
        path: filePath,
        line: index + 1,
        pattern: pattern.id,
        severity: isAllowlisted ? "allowlisted" : pattern.severity,
        value: "[REDACTED]",
      });
    }
  }
  return findings;
}

function workingTreeFiles() {
  const listed = run("git", ["ls-files", "-co", "--exclude-standard", "-z"]);
  if (listed.status !== 0) throw new Error(listed.stderr || "git ls-files failed");
  return listed.stdout.split("\0").filter(Boolean);
}

function scanWorkingTree() {
  const findings = [];
  for (const relative of workingTreeFiles()) {
    const filePath = path.join(repoRoot, relative);
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) continue;
    const buffer = fs.readFileSync(filePath);
    if (!textFile(buffer)) continue;
    findings.push(...scanText(buffer.toString("utf8"), relative.replace(/\\/g, "/"), "working_tree"));
  }
  return findings;
}

function historyObjects() {
  const commitsResult = run("git", ["rev-list", "--all"]);
  if (commitsResult.status !== 0) throw new Error(commitsResult.stderr || "git rev-list failed");
  const commits = commitsResult.stdout.trim().split(/\s+/).filter(Boolean);
  const blobs = new Map();
  for (const commit of commits) {
    const tree = run("git", ["ls-tree", "-r", "-z", commit]);
    if (tree.status !== 0) continue;
    for (const entry of tree.stdout.split("\0").filter(Boolean)) {
      const match = entry.match(/^\d+\s+blob\s+([a-f0-9]+)\t(.+)$/);
      if (!match || blobs.has(match[1])) continue;
      blobs.set(match[1], { commit, path: match[2] });
    }
  }
  return blobs;
}

function scanHistory() {
  const findings = [];
  for (const [blob, metadata] of historyObjects()) {
    const sizeResult = run("git", ["cat-file", "-s", blob]);
    const size = Number(sizeResult.stdout.trim() || 0);
    if (sizeResult.status !== 0 || size > MAX_FILE_BYTES) continue;
    const content = run("git", ["cat-file", "blob", blob]);
    if (content.status !== 0) continue;
    const buffer = Buffer.from(content.stdout, "utf8");
    if (!textFile(buffer)) continue;
    findings.push(...scanText(content.stdout, metadata.path, "git_history", metadata.commit));
  }
  return findings;
}

const startedAt = new Date();
let findings = [];
let error = null;
try {
  findings = [...scanWorkingTree(), ...scanHistory()];
} catch (scanError) {
  error = scanError.message || String(scanError);
}

const actionable = findings.filter((finding) => ["critical", "review"].includes(finding.severity));
const report = {
  schemaVersion: "validation-secret-scan.v1",
  generatedAt: new Date().toISOString(),
  durationMs: Date.now() - startedAt.getTime(),
  status: error ? "failed" : actionable.length ? "review_required" : "passed",
  scope: ["tracked_working_tree", "untracked_nonignored_working_tree", "all_git_history_blobs"],
  policy: {
    valuesRedacted: true,
    ignoredSecretFilesNotRead: true,
    maxFileBytes: MAX_FILE_BYTES,
  },
  counts: {
    total: findings.length,
    critical: findings.filter((finding) => finding.severity === "critical").length,
    review: findings.filter((finding) => finding.severity === "review").length,
    allowlisted: findings.filter((finding) => finding.severity === "allowlisted").length,
  },
  findings: actionable,
  allowlistedFindingCount: findings.length - actionable.length,
  error,
  secretMaterialIncluded: false,
};

const outputPath = path.join(reportsRoot, "secret-scan-latest.json");
writeJson(outputPath, report);
console.log(JSON.stringify({
  status: report.status,
  counts: report.counts,
  findings: report.findings,
  reportPath: portableRelative(outputPath),
  secretMaterialIncluded: false,
}, null, 2));
if (report.status !== "passed") process.exitCode = 1;
