"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..", "..");
const competitionRoot = path.join(repoRoot, "competition");
const runsRoot = path.join(competitionRoot, "runs");
const reportsRoot = path.join(competitionRoot, "reports");
const evidenceRoot = path.join(competitionRoot, "evidence");

function ensureDir(directory) {
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  const temporary = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, filePath);
  return filePath;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function portableRelative(filePath) {
  return path.relative(repoRoot, path.resolve(filePath)).replace(/\\/g, "/");
}

function timestampId(date = new Date()) {
  return date.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
}

function latestRunDirectory(caseId) {
  const caseRoot = path.join(runsRoot, caseId);
  if (!fs.existsSync(caseRoot)) return "";
  const candidates = fs.readdirSync(caseRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(caseRoot, entry.name))
    .filter((directory) => fs.existsSync(path.join(directory, "competition-run-report.json")))
    .sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs);
  return candidates[0] || "";
}

function run(command, args = [], options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || repoRoot,
    encoding: "utf8",
    env: options.env || process.env,
    maxBuffer: options.maxBuffer || 32 * 1024 * 1024,
    stdio: options.inherit ? "inherit" : "pipe",
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error || null,
  };
}

function loadEnvFile(filePath, target = process.env) {
  if (!fs.existsSync(filePath)) return { loaded: false, filePath, keys: [] };
  const keys = [];
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (target[key] === undefined) target[key] = value;
    keys.push(key);
  }
  return { loaded: true, filePath, keys };
}

module.exports = {
  competitionRoot,
  ensureDir,
  evidenceRoot,
  latestRunDirectory,
  loadEnvFile,
  portableRelative,
  readJson,
  repoRoot,
  reportsRoot,
  run,
  runsRoot,
  sha256File,
  timestampId,
  writeJson,
};
