#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const {
  loadEnvFile,
  portableRelative,
  readJson,
  repoRoot,
  reportsRoot,
  run,
  writeJson,
} = require("./lib");
const {
  HICLAW_RUNTIME_REF,
  preflightHiClawRuntime,
} = require("../../packages/agentteams-adapter");

loadEnvFile(path.join(repoRoot, ".env"));
const runtimeEnv = loadEnvFile(path.join(repoRoot, "data", "runtime", "agentteams.env"));

function check(id, passed, details = {}, blocking = true) {
  return { id, passed: Boolean(passed), blocking, details };
}

function commandAvailable(command, args = ["--version"]) {
  const result = run(command, args);
  return { passed: result.status === 0, status: result.status, summary: (result.stdout || result.stderr).trim().split(/\r?\n/)[0] || "" };
}

function pythonRuntimeCheck() {
  const candidates = [
    process.env.PYTHON_EXECUTABLE,
    process.env.PYTHON_BIN,
    path.join(repoRoot, ".venv", "bin", "python"),
    path.join(repoRoot, ".venv", "Scripts", "python.exe"),
    "python3",
    "python",
  ].filter(Boolean);
  for (const candidate of candidates) {
    const result = run(candidate, ["-c", "import sys; import PIL; print(sys.version_info[0], sys.version_info[1])"]);
    if (result.status === 0) {
      const command = path.isAbsolute(candidate)
        ? candidate.startsWith(`${repoRoot}${path.sep}`)
          ? portableRelative(candidate)
          : path.basename(candidate)
        : candidate;
      return { passed: true, command, pillow: true };
    }
  }
  return { passed: false, command: "", pillow: false };
}

function requiredPathsCheck() {
  const paths = [
    "README.md",
    "LICENSE",
    "NOTICE",
    "THIRD_PARTY_NOTICES.md",
    "validation/README.md",
    "validation/agentteams/identities/identity-catalog.json",
    "validation/scripts/preflight.js",
    "validation/scripts/replay.js",
    "validation/scripts/replay-all.js",
    "validation/scripts/verify.js",
    "validation/scripts/secret-scan.js",
    "validation/evidence/agentteams-live.json",
    "skills/alibabacloud-sls-query/skill-manifest.json",
    "skills/alibabacloud-tablestore-agent-storage/skill-manifest.json",
    "skills/alibabacloud-iqs-search/skill-manifest.json",
  ];
  const missing = paths.filter((relative) => !fs.existsSync(path.join(repoRoot, relative)));
  return { paths, missing, passed: missing.length === 0 };
}

function officialSkillCheck() {
  const ids = [
    "alibabacloud-sls-query",
    "alibabacloud-tablestore-agent-storage",
    "alibabacloud-iqs-search",
  ];
  const entries = ids.map((id) => {
    const manifestPath = path.join(repoRoot, "skills", id, "skill-manifest.json");
    if (!fs.existsSync(manifestPath)) return { id, status: "missing" };
    try {
      const manifest = readJson(manifestPath);
      return {
        id,
        status: manifest.officialSkill?.portalUrl && manifest.inputSchema && manifest.outputSchema && manifest.smokeTest
          ? "registered"
          : "invalid",
        provider: manifest.provider || "",
        portalUrl: manifest.officialSkill?.portalUrl || "",
      };
    } catch {
      return { id, status: "invalid_json" };
    }
  });
  return { entries, passed: entries.every((entry) => entry.status === "registered") };
}

function secretReportCheck() {
  const reportPath = path.join(reportsRoot, "secret-scan-latest.json");
  if (!fs.existsSync(reportPath)) return { passed: false, status: "missing", reportPath: portableRelative(reportPath) };
  const report = readJson(reportPath);
  return { passed: report.status === "passed", status: report.status, counts: report.counts, reportPath: portableRelative(reportPath) };
}

async function main() {
  const nodeMajor = Number(process.versions.node.split(".")[0] || 0);
  const required = requiredPathsCheck();
  const python = pythonRuntimeCheck();
  const docker = commandAvailable("docker", ["version", "--format", "{{.Server.Version}}"]);
  const hiclawContainers = run("docker", ["ps", "--format", "{{.Names}}"]);
  const containerNames = hiclawContainers.status === 0 ? hiclawContainers.stdout.trim().split(/\r?\n/).filter(Boolean) : [];
  const hiclawRuntime = await preflightHiClawRuntime({
    controllerUrl: process.env.HICLAW_CONTROLLER_URL || "",
    controllerToken: process.env.HICLAW_AUTH_TOKEN || "",
    matrixUrl: process.env.HICLAW_MATRIX_URL || "",
    matrixAccessToken: process.env.HICLAW_MATRIX_ACCESS_TOKEN || "",
    runtimeRef: process.env.HICLAW_RUNTIME_REF || HICLAW_RUNTIME_REF,
  });
  const mcpMissing = [
    !process.env.LAMBOO_AGENTTEAMS_MCP_URL && "LAMBOO_AGENTTEAMS_MCP_URL_REQUIRED",
    !process.env.LAMBOO_AGENTTEAMS_MCP_TOKEN && "LAMBOO_AGENTTEAMS_MCP_TOKEN_REQUIRED",
    !process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID && "LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID_REQUIRED",
  ].filter(Boolean);
  const official = officialSkillCheck();
  const secret = secretReportCheck();
  const checks = [
    check("node_runtime", nodeMajor >= 20, { version: process.versions.node, minimumMajor: 20 }),
    check("required_validation_paths", required.passed, { missing: required.missing }),
    check("python_pillow_runtime", python.passed, python),
    check("docker_engine", docker.passed, docker),
    check("hiclaw_containers", hiclawContainers.status === 0 && ["hiclaw-controller", "hiclaw-manager"].every((name) => containerNames.includes(name)), { containerCount: containerNames.length }),
    check("hiclaw_runtime_preflight", hiclawRuntime.status === "ready", { status: hiclawRuntime.status, code: hiclawRuntime.code || "", checks: hiclawRuntime.checks || [], missing: hiclawRuntime.configuration?.missing || [] }),
    check("lamboo_agentteams_mcp", mcpMissing.length === 0, { missing: mcpMissing, runtimeEnvLoaded: runtimeEnv.loaded }),
    check("official_alibaba_skills", official.passed, official),
    check("secret_scan", secret.passed, secret),
  ];
  const blockingFailures = checks.filter((item) => item.blocking && !item.passed);
  const report = {
    schemaVersion: "validation-preflight.v1",
    generatedAt: new Date().toISOString(),
    platform: { os: process.platform, arch: process.arch, node: process.version },
    status: blockingFailures.length ? "failed" : "passed",
    checks,
    blockingFailureIds: blockingFailures.map((item) => item.id),
    secretMaterialIncluded: false,
  };
  const outputPath = path.join(reportsRoot, "preflight-latest.json");
  writeJson(outputPath, report);
  console.log(JSON.stringify({ ...report, reportPath: portableRelative(outputPath) }, null, 2));
  if (blockingFailures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({ status: "failed", code: error.code || "VALIDATION_PREFLIGHT_FAILED", message: error.message, secretMaterialIncluded: false }, null, 2));
  process.exitCode = 1;
});
