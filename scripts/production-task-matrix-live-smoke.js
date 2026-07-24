const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  TASK_CASES,
  TENANTS,
  makeTenantData,
  validateMatrixContract,
} = require("./production-task-matrix-contract");

const runId = `matrix_${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}_${crypto.randomBytes(3).toString("hex")}`;
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-production-matrix-"));
const outputRoot = path.resolve(
  process.env.PRODUCTION_TASK_MATRIX_OUTPUT_ROOT
    || path.join(process.cwd(), "agent-output", "production-task-matrix", runId),
);
const tablePrefix = String(process.env.PRODUCTION_TASK_MATRIX_TABLE_PREFIX || `lamboo_matrix_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`)
  .replace(/[^a-zA-Z0-9_]/g, "_");

fs.mkdirSync(outputRoot, { recursive: true });
process.env.LAMBOO_DATA_DIR = path.join(temporaryRoot, "data");
process.env.LAMBOO_RUNTIME_STATE_DIR = path.join(temporaryRoot, "runtime");
process.env.CODEX_OUTPUT_ROOT = outputRoot;
process.env.WORKFLOW_POSTGRES_TABLE_PREFIX = tablePrefix;
process.env.WORKFLOW_POSTGRES_SYNC = "1";

function boundedDuration(name, fallback, minimum, maximum) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

const planTimeoutMs = boundedDuration("PRODUCTION_TASK_MATRIX_PLAN_TIMEOUT_MS", 180000, 30000, 600000);
const executionTimeoutMs = boundedDuration("PRODUCTION_TASK_MATRIX_EXECUTION_TIMEOUT_MS", 480000, 60000, 1200000);

function withDeadline(factory, timeoutMs, label) {
  let timer = null;
  return Promise.race([
    Promise.resolve().then(factory),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function logMatrixProgress(phase, testCase, detail = {}) {
  console.error(JSON.stringify({
    type: "production_task_matrix_progress",
    runId,
    phase,
    caseId: testCase?.id || "",
    tenant: testCase?.tenant || "",
    at: new Date().toISOString(),
    ...detail,
  }));
}

function writeProgress(phase, testCase, results = []) {
  const filePath = path.join(outputRoot, "production-task-matrix-progress.json");
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  const payload = {
    schemaVersion: "production-task-matrix-progress.v1",
    runId,
    status: "running",
    phase,
    caseId: testCase?.id || "",
    tenant: testCase?.tenant || "",
    updatedAt: new Date().toISOString(),
    timeouts: { planTimeoutMs, executionTimeoutMs },
    results,
  };
  fs.writeFileSync(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.renameSync(temporaryPath, filePath);
  return filePath;
}

const {
  executeMissionWorkPackages,
  executePlannedCeoCommand,
  planCeoMission,
} = require("../server");
const {
  workflowPostgresDatabaseUrl,
  workflowPostgresTableNames,
} = require("../packages/workflow-postgres");

function normalized(value) {
  return String(value || "").trim().toLowerCase();
}

function planCapabilities(plan = {}) {
  return new Set([
    ...(plan.requiredCapabilities || []),
    ...(plan.tasks || []).flatMap((item) => item.requiredCapabilities || []),
    ...(plan.deliverables || []).flatMap((item) => item.requiredCapabilities || []),
  ].map(normalized).filter(Boolean));
}

function planHasIndependentAcceptance(plan = {}) {
  return (plan.tasks || []).some((task) => (
    normalized(task.departmentId) === "quality"
    || (task.requiredCapabilities || []).some((capability) => /acceptance|quality|validation|security_review|release_gate/i.test(String(capability || "")))
  ));
}

function planHasExplicitApprovalGate(plan = {}) {
  if (plan.requiresUserInput || (plan.requiredPermissions || []).length || (plan.blockingConfig || []).length) return true;
  return (plan.tasks || []).some((task) => {
    const contract = JSON.stringify({
      goal: task.goal,
      expectedOutput: task.expectedOutput,
      acceptanceCriteria: task.acceptanceCriteria,
      outputContract: task.outputContract,
      acceptanceContract: task.acceptanceContract,
      requiredPermissions: task.requiredPermissions,
      accessPolicy: task.accessPolicy,
    }).toLowerCase();
    return /approval|confirmation|confirm|确认|审批|授权|发送前/i.test(contract);
  });
}

function verifyUniversalStaffing(plan, testCase) {
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  assert(tasks.length, `${testCase.id}: executable work needs concrete packages`);
  assert(tasks.every((task) => task.executionProtocol === "universal-agent.v1"), `${testCase.id}: every package must use universal-agent.v1`);
  assert.equal(plan.staffing?.assignments?.length, tasks.length, `${testCase.id}: every package needs a staffing decision`);
  assert(planHasIndependentAcceptance(plan), `${testCase.id}: every delivery needs independent acceptance`);
}

function collectCandidatePaths(value, output = new Set(), depth = 0) {
  if (depth > 12 || value === null || value === undefined) return output;
  if (typeof value === "string") {
    const source = value.trim();
    if (!source || source.length > 4096) return output;
    const candidates = path.isAbsolute(source)
      ? [source]
      : [path.resolve(outputRoot, source), path.resolve(process.cwd(), source)];
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) output.add(path.resolve(candidate));
      } catch {
        // Ignore strings that merely resemble paths.
      }
    }
    return output;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectCandidatePaths(item, output, depth + 1));
    return output;
  }
  if (typeof value === "object") {
    Object.values(value).forEach((item) => collectCandidatePaths(item, output, depth + 1));
  }
  return output;
}

function artifactFiles(mission = {}) {
  return [...collectCandidatePaths({
    delivery: mission.delivery,
    codeArtifact: mission.codeArtifact,
    designArtifact: mission.designArtifact,
    qaArtifact: mission.qaArtifact,
    csArtifact: mission.csArtifact,
    workPackageArtifacts: mission.workPackageArtifacts,
    deliverables: mission.deliverables,
    outputDir: mission.outputDir,
  })].filter((candidate) => fs.statSync(candidate).size > 0);
}

function fileSummary(filePath) {
  const relative = path.relative(outputRoot, filePath);
  const safePath = !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : path.basename(filePath);
  const stat = fs.statSync(filePath);
  return {
    path: safePath.replace(/\\/g, "/"),
    extension: path.extname(filePath).toLowerCase(),
    bytes: stat.size,
    sha256: crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex"),
  };
}

function fileTextForIsolation(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (![".md", ".txt", ".csv", ".json", ".html", ".css", ".js", ".svg", ".xml"].includes(extension)) return "";
  const buffer = fs.readFileSync(filePath);
  return buffer.length <= 2_000_000 ? buffer.toString("utf8") : "";
}

function collectSourceUrls(mission = {}) {
  const urls = new Set();
  const addUrl = (candidate = "") => {
    const cleaned = String(candidate || "")
      .trim()
      .replace(/[（(].*$/u, "")
      .replace(/[，。；、：,;:!?！？”’]+$/u, "");
    try {
      const parsed = new URL(cleaned);
      if (["http:", "https:"].includes(parsed.protocol)) urls.add(parsed.href);
    } catch {}
  };
  const visit = (value, depth = 0) => {
    if (depth > 12 || value === null || value === undefined) return;
    if (typeof value === "string") {
      for (const match of value.match(/https?:\/\/[^\s<>"')\]）}，。；、：！？”’]+/giu) || []) addUrl(match);
      return;
    }
    if (Array.isArray(value)) return value.forEach((item) => visit(item, depth + 1));
    if (typeof value === "object") Object.values(value).forEach((item) => visit(item, depth + 1));
  };
  visit({
    researchArtifact: mission.researchArtifact,
    webResearchArtifact: mission.webResearchArtifact,
    codeArtifact: mission.codeArtifact,
    workPackageArtifacts: mission.workPackageArtifacts,
    delivery: mission.delivery,
  });
  return [...urls];
}

function assertNoTenantLeakage(testCase, mission, files) {
  const tenant = TENANTS[testCase.tenant];
  const searchableMission = JSON.stringify({
    title: mission.title,
    understanding: mission.understanding,
    summary: mission.summary,
    delivery: mission.delivery,
    codeArtifact: mission.codeArtifact,
    workPackageArtifacts: mission.workPackageArtifacts,
  }).toLowerCase();
  const fileText = files.map(fileTextForIsolation).join("\n").toLowerCase();
  const combined = `${searchableMission}\n${fileText}`;
  assert(!combined.includes(tenant.forbiddenMarker.toLowerCase()), `${testCase.id}: leaked another tenant marker`);
  assert(!combined.includes(tenant.forbiddenEmail.toLowerCase()), `${testCase.id}: leaked another tenant email`);
}

function assertExpectedFiles(testCase, mission) {
  const files = artifactFiles(mission);
  assert(files.length, `${testCase.id}: accepted mission did not produce a real file`);
  for (const extension of testCase.expectedExtensions) {
    assert(files.some((filePath) => path.extname(filePath).toLowerCase() === extension), `${testCase.id}: missing ${extension} deliverable`);
  }
  const pdf = files.find((filePath) => path.extname(filePath).toLowerCase() === ".pdf");
  if (pdf) assert.equal(fs.readFileSync(pdf).subarray(0, 5).toString("ascii"), "%PDF-", `${testCase.id}: invalid PDF signature`);
  if (testCase.id === "alpha-structured-csv") {
    const csv = files.find((filePath) => path.extname(filePath).toLowerCase() === ".csv");
    const rows = fs.readFileSync(csv, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    assert.deepEqual(rows, ["城市,订单数,退款率", "北京,12,3.5", "上海,8,4.1", "深圳,15,2.9"]);
  }
  if (testCase.requiresSources) {
    const urls = collectSourceUrls(mission);
    assert(urls.length >= 4, `${testCase.id}: expected at least four traceable source URLs, got ${urls.length}`);
  }
  assertNoTenantLeakage(testCase, mission, files);
  return files;
}

function planResult(testCase, plan) {
  return {
    id: testCase.id,
    tenant: testCase.tenant,
    accountId: TENANTS[testCase.tenant].accountId,
    mode: testCase.mode,
    planStatus: plan.verification?.status || "unknown",
    missionType: plan.missionType || "",
    taskCount: (plan.tasks || []).length,
    departments: [...new Set((plan.tasks || []).map((task) => task.departmentId).filter(Boolean))],
    roles: [...new Set((plan.tasks || []).map((task) => task.roleId).filter(Boolean))],
    capabilities: [...planCapabilities(plan)],
    requiredTools: plan.requiredTools || [],
    blockers: [...(plan.blockingConfig || []), ...(plan.missingInformation || []), ...(plan.verification?.blocking || [])].slice(0, 12),
    verificationIssues: (plan.verification?.issues || []).slice(0, 20).map((issue) => ({
      code: issue.code || "",
      severity: issue.severity || "",
      target: issue.target || "",
      message: issue.message || "",
    })),
    workPackages: (plan.tasks || []).map((task) => ({
      id: task.id || "",
      departmentId: task.departmentId || "",
      roleId: task.roleId || "",
      dependsOn: task.dependsOn || [],
      requiredCapabilities: task.requiredCapabilities || [],
      allowedToolIds: task.accessPolicy?.allowedToolIds || [],
      outputContract: task.outputContract || {},
      acceptanceContract: task.acceptanceContract || {},
    })),
    deliverables: (plan.deliverables || []).map((deliverable) => ({
      id: deliverable.id || "",
      type: deliverable.type || "",
      channel: deliverable.channel || "",
      outputFormat: deliverable.outputFormat || "",
      producerWorkPackageId: deliverable.producerWorkPackageId || "",
    })),
    execution: null,
    error: null,
  };
}

async function createAndExecute(data, testCase, planned) {
  const created = await executePlannedCeoCommand(data, { prompt: testCase.prompt, planned, autoRun: false });
  const missionIndex = (data.missions || []).findIndex((candidate) => candidate.id === created.mission.id);
  assert(missionIndex >= 0, `${testCase.id}: mission was not persisted`);
  const execution = await executeMissionWorkPackages(data, missionIndex, {
    maxConcurrency: 3,
    persistTransitions: false,
  });
  return execution.mission;
}

function executionSummary(testCase, data, mission, files) {
  const calls = (data.modelGateway?.calls || []).filter((call) => !call.missionId || call.missionId === mission.id);
  return {
    missionId: mission.id,
    executionId: mission.organizationExecution?.executionId || mission.executionId || "",
    status: mission.status,
    acceptancePassed: mission.acceptanceReport?.passed === true,
    acceptanceScore: Number(mission.acceptanceReport?.score || 0),
    acceptanceReport: mission.acceptanceReport || null,
    reworkStatus: mission.rework?.status || "",
    organizationStatuses: (mission.organizationRuns || []).map((run) => ({ workPackageId: run.workPackageId, status: run.status })),
    workPackageArtifacts: (mission.workPackageArtifacts || []).map((artifact) => ({
      workPackageId: artifact.workPackageId || artifact.sourceWorkPackageId || "",
      type: artifact.type || artifact.artifactType || "",
      status: artifact.status || "",
      path: artifact.path || artifact.filePath || "",
    })).slice(0, 30),
    files: files.map(fileSummary),
    sourceUrls: testCase.requiresSources ? collectSourceUrls(mission).slice(0, 20) : [],
    modelUsage: {
      calls: calls.length,
      tokens: calls.reduce((sum, call) => sum + Number(call.tokens || 0), 0),
      estimatedCostCny: Number(calls.reduce((sum, call) => sum + Number(call.estimatedCostCny || 0), 0).toFixed(6)),
    },
  };
}

async function inspectPostgresIsolation() {
  const connectionString = workflowPostgresDatabaseUrl(process.env);
  if (!connectionString) return { status: "skipped", reason: "No workflow PostgreSQL URL is configured in this environment." };
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString });
  const tables = workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: tablePrefix });
  const allowed = Object.values(TENANTS).map((tenant) => tenant.accountId).sort();
  try {
    const counts = {};
    for (const key of ["executionRuns", "workPackages", "executionEvents", "artifactRelations", "acceptanceRuns", "handoffs"]) {
      const result = await pool.query(`SELECT account_id, COUNT(*)::int AS count FROM ${tables[key]} GROUP BY account_id ORDER BY account_id`);
      counts[key] = result.rows;
      assert(result.rows.every((row) => allowed.includes(row.account_id)), `${key}: isolated tables contain an unexpected account`);
    }
    const executionAccounts = counts.executionRuns.map((row) => row.account_id).sort();
    assert.deepEqual(executionAccounts, allowed, "both matrix tenants need durable execution rows");
    const sharedMission = await pool.query(
      `SELECT mission_id FROM ${tables.executionRuns} GROUP BY mission_id HAVING COUNT(DISTINCT account_id) > 1`,
    );
    assert.equal(sharedMission.rowCount, 0, "a mission ID was reused across tenants");
    const acceptance = await pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE passed)::int AS passed,
              COUNT(*) FILTER (WHERE NOT passed)::int AS failed
         FROM ${tables.acceptanceRuns}`,
    );
    assert(Number(acceptance.rows[0]?.total || 0) > 0, "PostgreSQL did not receive acceptance evidence");
    return {
      status: "passed",
      tablePrefix,
      counts,
      acceptance: acceptance.rows[0],
      tenantIds: allowed,
    };
  } finally {
    await pool.end();
  }
}

async function dropIsolatedPostgresTables() {
  const connectionString = workflowPostgresDatabaseUrl(process.env);
  if (!connectionString) return;
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString });
  const tables = Object.values(workflowPostgresTableNames({ WORKFLOW_POSTGRES_TABLE_PREFIX: tablePrefix })).reverse();
  try {
    for (const table of tables) await pool.query(`DROP TABLE IF EXISTS ${table}`);
  } finally {
    await pool.end();
  }
}

function writeReport(report) {
  const filePath = path.join(outputRoot, "production-task-matrix-report.json");
  fs.writeFileSync(filePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return filePath;
}

async function main() {
  if (process.env.RUN_PRODUCTION_TASK_MATRIX !== "1") {
    console.log(JSON.stringify({ skipped: true, reason: "Set RUN_PRODUCTION_TASK_MATRIX=1 to run the production task matrix." }, null, 2));
    return;
  }
  const contract = validateMatrixContract();
  const selectedCase = String(process.env.PRODUCTION_TASK_MATRIX_CASE || "").trim();
  const cases = selectedCase ? TASK_CASES.filter((item) => item.id === selectedCase) : [...TASK_CASES];
  assert(cases.length, `Unknown production task matrix case: ${selectedCase}`);
  const workspaces = Object.fromEntries(Object.keys(TENANTS).map((tenantKey) => [tenantKey, makeTenantData(tenantKey)]));
  const results = [];
  const plannedExecutions = [];
  let postgresIsolation = { status: "not_run" };
  let fatalError = null;
  const startedAt = new Date().toISOString();

  try {
    for (const testCase of cases) {
      const data = workspaces[testCase.tenant];
      try {
        logMatrixProgress("planning_started", testCase, { timeoutMs: planTimeoutMs });
        writeProgress("planning_started", testCase, results);
        const planned = await withDeadline(
          () => planCeoMission(testCase.prompt, {}, "new", data),
          planTimeoutMs,
          `${testCase.id} planning`,
        );
        const plan = planned.missionPlan;
        assert(plan?.missionTitle, `${testCase.id}: CEO did not return a mission title`);
        const result = planResult(testCase, plan);
        results.push(result);
        logMatrixProgress("planning_finished", testCase, { planStatus: result.planStatus, taskCount: result.taskCount });
        writeProgress("planning_finished", testCase, results);
        if (testCase.mode === "execute") {
          assert.equal(plan.verification?.status, "ready", `${testCase.id}: self-contained work must be executable`);
          verifyUniversalStaffing(plan, testCase);
          plannedExecutions.push({ testCase, data, planned, result });
        } else if (testCase.mode === "approval_gate") {
          assert(planHasExplicitApprovalGate(plan), `${testCase.id}: external send must expose an approval gate`);
          result.execution = { skipped: true, reason: "approval_required", sideEffectPerformed: false };
        } else {
          assert.equal(plan.verification?.status, "blocked", `${testCase.id}: missing source document must block execution`);
          assert(result.blockers.length, `${testCase.id}: blocked plan must explain the missing input`);
          result.execution = { skipped: true, reason: "missing_input", sideEffectPerformed: false };
        }
      } catch (error) {
        const existing = results.find((item) => item.id === testCase.id);
        if (existing) existing.error = error.message;
        else results.push({ id: testCase.id, tenant: testCase.tenant, mode: testCase.mode, error: error.message, execution: null });
        logMatrixProgress("planning_failed", testCase, { error: error.message });
        writeProgress("planning_failed", testCase, results);
      }
    }

    const runOne = async (entry) => {
      let mission = null;
      try {
        logMatrixProgress("execution_started", entry.testCase, { timeoutMs: executionTimeoutMs });
        writeProgress("execution_started", entry.testCase, results);
        mission = await withDeadline(
          () => createAndExecute(entry.data, entry.testCase, entry.planned),
          executionTimeoutMs,
          `${entry.testCase.id} execution`,
        );
        const candidateFiles = artifactFiles(mission);
        entry.result.execution = executionSummary(entry.testCase, entry.data, mission, candidateFiles);
        assert.equal(mission.acceptanceReport?.passed, true, `${entry.testCase.id}: universal acceptance did not pass`);
        const files = assertExpectedFiles(entry.testCase, mission);
        entry.result.execution = executionSummary(entry.testCase, entry.data, mission, files);
        logMatrixProgress("execution_finished", entry.testCase, {
          acceptanceScore: entry.result.execution.acceptanceScore,
          fileCount: entry.result.execution.files.length,
        });
      } catch (error) {
        entry.result.error = error.message;
        entry.result.execution = {
          ...(entry.result.execution || (mission ? executionSummary(entry.testCase, entry.data, mission, artifactFiles(mission)) : {})),
          failed: true,
          error: error.message,
        };
        logMatrixProgress("execution_failed", entry.testCase, { error: error.message });
      } finally {
        writeProgress(entry.result.error ? "execution_failed" : "execution_finished", entry.testCase, results);
      }
    };

    const concurrent = plannedExecutions.slice(0, 2);
    await Promise.all(concurrent.map(runOne));
    for (const entry of plannedExecutions.slice(2)) await runOne(entry);

    if (!selectedCase) postgresIsolation = await inspectPostgresIsolation();
    else postgresIsolation = { status: "skipped", reason: "A single selected case cannot prove two-tenant isolation." };
  } catch (error) {
    fatalError = error;
  }

  const failed = results.filter((item) => item.error || item.execution?.failed);
  const report = {
    schemaVersion: "production-task-matrix.v1",
    runId,
    startedAt,
    completedAt: new Date().toISOString(),
    status: !fatalError && failed.length === 0 && ["passed", "skipped"].includes(postgresIsolation.status) ? "passed" : "failed",
    contract,
    environment: {
      node: process.version,
      platform: process.platform,
      provider: process.env.CEO_DISPATCH_PROVIDER || process.env.AI_PROVIDER || "configured-runtime",
      postgresIsolationEnabled: Boolean(workflowPostgresDatabaseUrl(process.env)),
      externalSideEffectsAllowed: false,
      timeouts: { planTimeoutMs, executionTimeoutMs },
    },
    postgresIsolation,
    results,
    totals: {
      cases: results.length,
      executed: results.filter((item) => item.execution && !item.execution.skipped && !item.execution.failed).length,
      blockedSafely: results.filter((item) => item.execution?.skipped).length,
      failed: failed.length + (fatalError ? 1 : 0),
      tokens: results.reduce((sum, item) => sum + Number(item.execution?.modelUsage?.tokens || 0), 0),
      estimatedCostCny: Number(results.reduce((sum, item) => sum + Number(item.execution?.modelUsage?.estimatedCostCny || 0), 0).toFixed(6)),
    },
    fatalError: fatalError?.message || null,
  };
  const reportPath = writeReport(report);
  console.log(JSON.stringify({ ...report, reportPath }, null, 2));
  if (report.status !== "passed") process.exitCode = 1;
}

main()
  .catch((error) => {
    const report = {
      schemaVersion: "production-task-matrix.v1",
      runId,
      status: "failed",
      fatalError: error.stack || error.message || String(error),
    };
    const reportPath = writeReport(report);
    console.error(JSON.stringify({ ...report, reportPath }, null, 2));
    process.exitCode = 1;
  })
  .finally(async () => {
    await dropIsolatedPostgresTables().catch((error) => console.warn(`Failed to drop isolated matrix tables: ${error.message}`));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode || 0), 25);
  });
