const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  buildWorkPackageGraph,
  executeWorkPackageGraph,
} = require("../packages/work-package-runtime");
const {
  buildWorkPackageAcceptanceReport,
} = require("../packages/universal-agent-runtime");
const {
  createWorkflowExecutionMemoryJournal,
} = require("../packages/workflow-postgres");
const {
  createExecutionGovernor,
} = require("../packages/execution-governor");

function task(id, stageKey, dependsOn = [], options = {}) {
  return {
    id,
    stageKey,
    goal: `Execute ${id}`,
    expectedOutput: `${id} output`,
    acceptanceCriteria: [`${id} passes`],
    dependsOn,
    requiredCapabilities: options.requiredCapabilities || [],
    concurrencyGroup: options.concurrencyGroup || "",
    ...(options.outputContract ? { outputContract: options.outputContract } : {}),
    acceptanceContract: {
      criteria: [`${id} passes`],
      evidenceRequired: options.evidenceRequired || ["artifact"],
      reviewerCapabilities: options.reviewerCapabilities || [],
      minimumScore: options.minimumScore || 0,
      maxReworkAttempts: options.maxReworkAttempts ?? 2,
    },
  };
}

async function runConcurrencyCheck() {
  const graph = buildWorkPackageGraph({
    tasks: [
      task("research", "code"),
      task("design", "design"),
      task("build", "code", ["research", "design"]),
    ],
  });
  let active = 0;
  let peak = 0;
  const events = [];
  const result = await executeWorkPackageGraph({
    graph,
    assignments: [
      { workPackageId: "research", agentInstanceId: "employee_research" },
      { workPackageId: "design", agentInstanceId: "employee_design" },
      { workPackageId: "build", agentInstanceId: "employee_build" },
    ],
    maxConcurrency: 2,
    executePackage: async ({ node }) => {
      active += 1;
      peak = Math.max(peak, active);
      events.push(`start:${node.id}`);
      await new Promise((resolve) => setTimeout(resolve, 15));
      events.push(`end:${node.id}`);
      active -= 1;
      return { id: `artifact_${node.id}`, summary: `${node.id} complete` };
    },
    acceptPackage: async () => ({ passed: true, status: "accepted", failed: [] }),
  });
  assert.strictEqual(result.status, "completed");
  assert.strictEqual(peak, 2, "independent packages owned by different employees should run concurrently");
  assert(events.indexOf("start:build") > events.indexOf("end:research"));
  assert(events.indexOf("start:build") > events.indexOf("end:design"));
}

async function runEmployeeMutexCheck() {
  const graph = buildWorkPackageGraph({ tasks: [task("a", "code"), task("b", "code")] });
  let active = 0;
  let peak = 0;
  await executeWorkPackageGraph({
    graph,
    assignments: [
      { workPackageId: "a", agentInstanceId: "employee_same" },
      { workPackageId: "b", agentInstanceId: "employee_same" },
    ],
    maxConcurrency: 4,
    executePackage: async ({ node }) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return { id: `artifact_${node.id}` };
    },
    acceptPackage: async () => ({ passed: true }),
  });
  assert.strictEqual(peak, 1, "one employee must not execute two packages concurrently");
}

async function runCrossMissionGovernorCheck() {
  const governor = createExecutionGovernor({ globalLimit: 2, defaultAccountLimit: 1 });
  const activeByAccount = new Map();
  let active = 0;
  let globalPeak = 0;
  let accountPeak = 0;
  const executeMission = (accountId, missionId) => executeWorkPackageGraph({
    graph: buildWorkPackageGraph({ tasks: [task(`${missionId}_task`, "code")] }),
    maxConcurrency: 2,
    acquireExecutionSlot: ({ node }) => governor.acquire({
      accountId,
      missionId,
      workPackageId: node.id,
      timeoutMs: 1000,
    }),
    executePackage: async ({ node }) => {
      active += 1;
      const accountActive = (activeByAccount.get(accountId) || 0) + 1;
      activeByAccount.set(accountId, accountActive);
      globalPeak = Math.max(globalPeak, active);
      accountPeak = Math.max(accountPeak, accountActive);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      activeByAccount.set(accountId, accountActive - 1);
      return { id: `artifact_${node.id}` };
    },
    acceptPackage: async () => ({ passed: true }),
  });
  const results = await Promise.all([
    executeMission("account_a", "mission_a1"),
    executeMission("account_a", "mission_a2"),
    executeMission("account_b", "mission_b1"),
  ]);
  assert(results.every((result) => result.passed));
  assert.strictEqual(globalPeak, 2, "global execution governor should cap work across Missions");
  assert.strictEqual(accountPeak, 1, "one account should not monopolize concurrent execution slots");
  assert.strictEqual(governor.snapshot().activeCount, 0, "all execution slots must be released");
  assert(results.flatMap((result) => result.runs).every((run) => run.executionSlot?.acquiredAt));
}

async function runBoundedReworkCheck() {
  const graph = buildWorkPackageGraph({ tasks: [task("draft", "code", [], { maxReworkAttempts: 2 })] });
  let executions = 0;
  const transitions = [];
  const result = await executeWorkPackageGraph({
    graph,
    executePackage: async () => ({ id: `draft_${++executions}` }),
    acceptPackage: async ({ attempt }) => attempt === 1
      ? { passed: false, failed: [{ code: "CONTENT_MISSING" }], reworkTargetIds: ["draft"] }
      : { passed: true, failed: [] },
    onTransition: async ({ status }) => transitions.push(status),
  });
  assert.strictEqual(result.passed, true);
  assert.strictEqual(executions, 2);
  assert(transitions.includes("rework_required"));
  assert.strictEqual(result.runs[0].attempts, 2);
}

async function runCrossPackageReworkCheck() {
  const graph = buildWorkPackageGraph({
    tasks: [
      task("producer", "code", [], { maxReworkAttempts: 2 }),
      task("review", "qa", ["producer"], { maxReworkAttempts: 2 }),
    ],
  });
  const counts = { producer: 0, review: 0 };
  const result = await executeWorkPackageGraph({
    graph,
    executePackage: async ({ node }) => ({ id: `${node.id}_${++counts[node.id]}` }),
    acceptPackage: async ({ node, attempt }) => node.id === "review" && attempt === 1
      ? { passed: false, failed: [{ code: "QA_REJECTED" }], reworkTargetIds: ["producer"] }
      : { passed: true, failed: [] },
  });
  assert.strictEqual(result.passed, true);
  assert.strictEqual(counts.producer, 2, "QA rejection should rerun the producing dependency");
  assert.strictEqual(counts.review, 2, "QA should run again after producer rework");
}

async function runBlockedDependencyCheck() {
  const graph = buildWorkPackageGraph({
    tasks: [
      task("bad", "code", [], { maxReworkAttempts: 0 }),
      task("downstream", "cs", ["bad"]),
    ],
  });
  const result = await executeWorkPackageGraph({
    graph,
    executePackage: async ({ node }) => ({ id: node.id }),
    acceptPackage: async ({ node }) => node.id === "bad" ? { passed: false, failed: [{ code: "REJECTED" }] } : { passed: true },
  });
  assert.strictEqual(result.status, "blocked");
  assert.strictEqual(result.runs.find((run) => run.workPackageId === "bad").status, "blocked");
  assert.strictEqual(result.runs.find((run) => run.workPackageId === "downstream").error.code, "WORK_PACKAGE_DEPENDENCY_BLOCKED");
}

function runAcceptanceEvidenceCheck() {
  const filePackage = buildWorkPackageGraph({ tasks: [task("file", "code", [], { evidenceRequired: ["artifact", "generated_file"] })] }).nodes[0];
  const accepted = buildWorkPackageAcceptanceReport({
    workPackage: filePackage,
    artifact: { id: "artifact_file", generatedFiles: [{ relativePath: "report.md", bytes: 120 }] },
  });
  assert.strictEqual(accepted.passed, true);
  const rejected = buildWorkPackageAcceptanceReport({ workPackage: filePackage, artifact: { id: "empty_file", generatedFiles: [] } });
  assert.strictEqual(rejected.passed, false);
  assert(rejected.failed.some((check) => check.code === "WORK_PACKAGE_FILE_EVIDENCE"));

  const qaPackage = buildWorkPackageGraph({ tasks: [task("review", "qa", [], {
    evidenceRequired: ["artifact", "qa_verdict"],
    outputContract: { type: "acceptance_report", artifactRequired: false },
  })] }).nodes[0];
  const qaRejected = buildWorkPackageAcceptanceReport({
    workPackage: qaPackage,
    artifact: {
      id: "qa_review",
      acceptanceTests: [
        { title: "Primary flow", passed: true, actual: "completed", evidence: "browser run 1" },
        { title: "Mobile overflow", passed: false, actual: "24px overflow", evidence: "viewport 375", remediation: "Fix the responsive grid." },
      ],
    },
  });
  assert.strictEqual(qaRejected.passed, false);
  assert(qaRejected.failed.some((check) => check.code === "WORK_PACKAGE_QA_VERDICT" && check.target === "Mobile overflow"));
  assert(qaRejected.failed.some((check) => /responsive grid/.test(check.remediation)));
  const deterministicOverride = buildWorkPackageAcceptanceReport({
    workPackage: qaPackage,
    artifact: {
      id: "qa_authoritative",
      acceptanceTests: [{ title: "Model opinion", passed: false, evidence: "No screenshot" }],
      authoritativeAcceptanceTests: [{ title: "Playwright overflow", passed: true, actual: "375/375", evidence: "horizontal_overflow=375/375" }],
    },
  });
  assert.strictEqual(deterministicOverride.passed, true, "deterministic browser evidence must be authoritative over a conflicting model opinion");
}

async function runServerIntegrationCheck() {
  const {
    collectMissionAcceptanceEvidence,
    buildMissionFinalArtifactIntegrityReport,
    buildWorkerModelPayload,
    createMissionShellFromPlan,
    executeMissionWorkPackages,
    materializeGeneratedFiles,
    materializeUniversalArtifactFiles,
    modelArtifactHasMojibake,
    normalizeMissionPlan,
    normalizePlaywrightSteps,
    repairModelContextString,
    resolveMissionOutputDir,
  } = require("../server");
  const brokenText = "瀹㈡埛绾跨储浼樺厛绾?";
  assert.match(repairModelContextString(brokenText), /客户线索优先/);
  assert.strictEqual(modelArtifactHasMojibake({ generatedFiles: [{ content: brokenText }] }), true);
  assert.strictEqual(modelArtifactHasMojibake({ generatedFiles: [{ content: "客户线索优先级" }] }), false);
  const contractOutputDir = resolveMissionOutputDir({ id: "mission_format_contract", title: "format contract regression" }, {});
  fs.rmSync(contractOutputDir, { recursive: true, force: true });
  const filteredArtifact = materializeUniversalArtifactFiles({
    id: "mission_format_contract",
    outputDir: contractOutputDir,
    workPackageContext: {
      id: "structured_text_only",
      outputContract: { type: "structured_text", formats: ["text"], artifactRequired: false },
    },
  }, {
    id: "artifact_format_contract",
    result: { summary: "Structured output is complete." },
    generatedFiles: [
      { relativePath: "undeclared.md", content: "# Undeclared Markdown", mediaType: "text/markdown" },
      { relativePath: "renamed.pdf", content: "# Not a PDF", mediaType: "application/pdf" },
    ],
  });
  assert.deepStrictEqual(filteredArtifact.generatedFiles, [], "undeclared file formats must not enter the mission output directory");
  assert.strictEqual(fs.existsSync(path.join(contractOutputDir, "renamed.pdf")), false);

  fs.mkdirSync(contractOutputDir, { recursive: true });
  const invalidPdfPath = path.join(contractOutputDir, "invalid.pdf");
  const invalidPdfBuffer = Buffer.from("plain text renamed to pdf", "utf8");
  fs.writeFileSync(invalidPdfPath, invalidPdfBuffer);
  const invalidPdfReport = buildMissionFinalArtifactIntegrityReport({
    missionPlan: {
      deliverables: [{ id: "final_pdf", type: "document", outputFormat: "pdf", producerWorkPackageId: "producer" }],
    },
    workPackageArtifacts: [{
      workPackageId: "producer",
      artifact: {
        generatedFiles: [{
          relativePath: "invalid.pdf",
          path: invalidPdfPath,
          bytes: invalidPdfBuffer.length,
          sha256: crypto.createHash("sha256").update(invalidPdfBuffer).digest("hex"),
          mediaType: "application/pdf",
        }],
      },
    }],
  });
  assert.strictEqual(invalidPdfReport.passed, false, "final mission acceptance must reject renamed non-PDF bytes");
  assert(invalidPdfReport.failed.some((check) => check.code === "MISSION_FINAL_FILE_FORMAT_VALID"));
  fs.rmSync(contractOutputDir, { recursive: true, force: true });
  const repeatedContent = "x".repeat(90000);
  const compactPayload = buildWorkerModelPayload("code", {
    id: "mission_context_budget",
    codeArtifact: { generatedFiles: [{ relativePath: "index.html", content: repeatedContent }] },
    workPackageArtifacts: [{ artifact: { generatedFiles: [{ relativePath: "index.html", content: repeatedContent }] } }],
    workPackageContext: { previousAttempt: { artifact: { generatedFiles: [{ relativePath: "index.html", content: repeatedContent }] } } },
  }, { codeArtifact: { generatedFiles: [{ relativePath: "index.html", content: repeatedContent }] } });
  const compactText = JSON.stringify(compactPayload);
  assert(compactText.length < 70000, "model context must retain one bounded file copy instead of duplicate artifacts");
  assert.strictEqual((compactText.match(/contentTruncated/g) || []).length, 1);
  assert.deepStrictEqual(normalizePlaywrightSteps({ steps: [
    { type: "type", target: "#name", text: "Acme" },
    { action: "tap", selector: "#save" },
    { kind: "select_option", selector: "#priority", option: "high" },
  ] }), [
    { action: "fill", selector: "#name", value: "Acme", index: 0 },
    { action: "click", selector: "#save", value: "", index: 0 },
    { action: "select", selector: "#priority", value: "high", index: 0 },
  ]);
  const plan = normalizeMissionPlan({
    id: "plan_executor_integration",
    missionTitle: "Independent package execution",
    missionType: "operational_plan",
    understanding: "Execute two independent implementation packages.",
    tasks: [
      task("api", "code", [], { requiredCapabilities: ["backend_development"] }),
      task("ui", "code", [], { requiredCapabilities: ["frontend_development"] }),
    ],
    deliverables: [],
  });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const mission = createMissionShellFromPlan("Execute packages", plan);
  mission.status = "queued";
  const data = {
    missions: [mission],
    organizationRuns: [],
    agentRuns: [],
    modelGateway: { calls: [] },
    profile: {},
    customerService: { emptyWorkspace: true },
  };
  const calls = [];
  const executionJournal = createWorkflowExecutionMemoryJournal();
  const result = await executeMissionWorkPackages(data, 0, {
    executionJournal,
    executionOwnerId: "executor_integration",
    persistTransitions: false,
    maxConcurrency: 2,
    packageExecutor: async ({ node, dependencyArtifacts }) => {
      calls.push({ id: node.id, dependencyArtifacts });
      return {
        id: `artifact_${node.id}`,
        title: node.id,
        summary: `${node.id} completed`,
        generatedFiles: [{ relativePath: `${node.id}.txt`, bytes: 10, content: `${node.id} data` }],
      };
    },
    packageAcceptor: async () => ({ passed: true, status: "accepted", failed: [] }),
  });
  assert.strictEqual(result.execution.passed, true);
  assert.strictEqual(calls.length, 2, "same-carrier packages must execute through separate calls");
  assert.strictEqual(result.mission.workPackageArtifacts.length, 2);
  assert.strictEqual(result.organizationRuns.filter((run) => run.status === "done").length, 2);
  assert(result.organizationRuns.every((run) => run.acceptanceReport?.passed === true));
  assert.strictEqual(data.agentRuns.find((run) => run.stageKey === "code").status, "done", "legacy carrier should project package completion");
  assert(result.mission.codeArtifact.generatedFiles.every((file) => file && typeof file === "object" && file.relativePath), "compatibility artifact aggregation must preserve file objects");

  const producedOutputDir = result.mission.codeArtifact?.outputDir || "";
  if (producedOutputDir) {
    assert.strictEqual(resolveMissionOutputDir(result.mission, data), producedOutputDir, "delivery resolution must prefer the recorded producer output directory");
  }
  const evidence = collectMissionAcceptanceEvidence(result.mission, data, result.mission.qaArtifact || {});
  assert.strictEqual(evidence.capabilityEvidence.length, 0, "role capabilities must not be treated as external tool executions");
  const projection = await executionJournal.loadExecutionProjection({
    accountId: "local_account",
    missionId: mission.id,
    executionId: result.mission.workPackageExecution.executionId,
  });
  assert.strictEqual(projection.execution.status, "completed");
  assert.strictEqual(projection.workPackages.filter((row) => row.status === "done").length, 2);
  assert.strictEqual(projection.artifacts.length, 2);
  assert.strictEqual(projection.acceptanceRuns.length, 2);

  const handoffPlan = normalizeMissionPlan({
    id: "plan_exact_artifact_handoff",
    missionTitle: "Exact accepted artifact handoff",
    missionType: "file_delivery",
    understanding: "A release package must reuse the exact accepted producer bytes.",
    tasks: [
      task("implementation", "code", [], {
        requiredCapabilities: ["frontend_development"],
        outputContract: { type: "web_app_file", formats: ["html"], artifactRequired: true, requiredFields: [] },
      }),
      task("qa-report", "qa", ["implementation"], {
        requiredCapabilities: ["acceptance_testing", "artifact_validation"],
        reviewerCapabilities: ["release_gate"],
        outputContract: { type: "qa_report", formats: ["md"], artifactRequired: true, requiredFields: [] },
      }),
      task("release", "qa", ["qa-report"], {
        requiredCapabilities: ["release_gate", "delivery_acceptance"],
        reviewerCapabilities: ["delivery_acceptance"],
        outputContract: { type: "delivery_package", formats: ["html"], artifactRequired: true, requiredFields: [] },
      }),
    ],
    deliverables: [{
      id: "web_app",
      type: "file",
      outputFormat: "html",
      producerWorkPackageId: "implementation",
    }],
  });
  handoffPlan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const handoffMission = createMissionShellFromPlan("Deliver exact bytes", handoffPlan);
  handoffMission.status = "queued";
  const handoffData = {
    missions: [handoffMission],
    organizationRuns: [],
    agentRuns: [],
    modelGateway: { calls: [] },
    profile: {},
    customerService: { emptyWorkspace: true },
  };
  const producerHtml = "<!doctype html><html><body><main>accepted producer bytes</main></body></html>";
  const handoffResult = await executeMissionWorkPackages(handoffData, 0, {
    executionJournal: createWorkflowExecutionMemoryJournal(),
    executionOwnerId: "exact_handoff",
    persistTransitions: false,
    maxConcurrency: 1,
    packageExecutor: async ({ node, scopedMission }) => materializeUniversalArtifactFiles(scopedMission, {
      id: `artifact_${node.id}`,
      title: node.id,
      summary: `${node.id} completed`,
      content: node.id === "implementation" ? "Implemented the application." : "Verified the accepted application for release.",
      acceptanceTests: [{ title: `${node.id} passes`, passed: true, evidence: "Deterministic handoff regression evidence." }],
      generatedFiles: [{
        relativePath: node.id === "qa-report" ? "qa-report.md" : "index.html",
        mediaType: node.id === "qa-report" ? "text/markdown" : "text/html",
        encoding: "utf8",
        content: node.id === "implementation"
          ? producerHtml
          : node.id === "qa-report" ? "# QA report\n\nThe accepted producer file passed.\n" : "<!doctype html><p>unaccepted replacement</p>",
      }],
    }),
    packageAcceptor: async () => ({ passed: true, status: "accepted", checks: [], failed: [] }),
  });
  assert.strictEqual(handoffResult.execution.passed, true, "exact dependency handoff should pass final integrity");
  const producerArtifact = handoffResult.mission.workPackageArtifacts.find((entry) => entry.workPackageId === "implementation").artifact;
  const qaReportArtifact = handoffResult.mission.workPackageArtifacts.find((entry) => entry.workPackageId === "qa-report").artifact;
  const releaseArtifact = handoffResult.mission.workPackageArtifacts.find((entry) => entry.workPackageId === "release").artifact;
  assert.notStrictEqual(qaReportArtifact.reusedDependencyFiles, true, "QA reports must be independently generated, not aliases of reviewed files");
  assert.strictEqual(qaReportArtifact.generatedFiles[0].relativePath, "qa-report.md");
  assert.strictEqual(releaseArtifact.reusedDependencyFiles, true, "release must reuse accepted dependency bytes");
  assert.strictEqual(releaseArtifact.generatedFiles[0].sha256, producerArtifact.generatedFiles[0].sha256);
  assert.strictEqual(require("fs").readFileSync(producerArtifact.generatedFiles[0].path, "utf8"), producerHtml);
  assert(
    handoffResult.mission.acceptanceReport.checks.some((check) => check.code === "MISSION_FINAL_FILE_INTEGRITY" && check.passed),
    JSON.stringify(handoffResult.mission.acceptanceReport.finalIntegrityReport),
  );
  assert.throws(() => materializeGeneratedFiles({
    ...handoffResult.mission,
    outputDir: producerArtifact.outputDir,
    workPackageContext: { id: "unrelated_downstream" },
  }, {
    generatedFiles: [{ relativePath: "index.html", content: "different bytes", mediaType: "text/html" }],
  }), (error) => error?.code === "GENERATED_FILE_PATH_COLLISION", "unrelated packages must not overwrite an accepted artifact path");
}

async function runCrashRecoveryCheck() {
  const {
    createMissionShellFromPlan,
    normalizeMissionPlan,
    resumeRecoverableWorkflowExecutions,
  } = require("../server");
  let clock = Date.parse("2026-07-13T08:00:00.000Z");
  const executionJournal = createWorkflowExecutionMemoryJournal({ clock: () => clock });
  const plan = normalizeMissionPlan({
    id: "plan_crash_recovery",
    missionTitle: "Crash-safe package recovery",
    missionType: "operational_plan",
    understanding: "Resume only unfinished work packages.",
    tasks: [
      task("producer", "code"),
      task("publish", "cs", ["producer"]),
    ],
    deliverables: [],
  });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const recoveryGraph = buildWorkPackageGraph(plan);
  const mission = createMissionShellFromPlan("Recover packages", plan);
  mission.status = "queued";
  mission.workPackageExecution = { executionId: `work_exec_${mission.id}` };
  const accountId = "acct_recovery";
  const identity = { accountId, missionId: mission.id, executionId: mission.workPackageExecution.executionId };
  const lease = await executionJournal.acquireExecutionLease({ ...identity, ownerId: "executor_crashed", ttlMs: 15000 });
  await executionJournal.appendExecutionTransition({
    ...identity,
    leaseToken: lease.leaseToken,
    workPackage: recoveryGraph.nodes.find((node) => node.id === "producer"),
    run: { workPackageId: "producer", status: "done", attempts: 1 },
    status: "done",
    artifact: { id: "artifact_producer", summary: "producer complete", generatedFiles: [{ relativePath: "producer.txt", bytes: 10, content: "done" }] },
    acceptanceReport: { status: "accepted", passed: true, failed: [] },
  });
  await executionJournal.appendExecutionTransition({
    ...identity,
    leaseToken: lease.leaseToken,
    eventType: "handoff.ready",
    status: "ready",
    fromWorkPackageId: "producer",
    toWorkPackageId: "publish",
    payload: { reason: "dependency_completed" },
  });
  await executionJournal.appendExecutionTransition({
    ...identity,
    leaseToken: lease.leaseToken,
    workPackage: recoveryGraph.nodes.find((node) => node.id === "publish"),
    run: { workPackageId: "publish", status: "running", attempts: 1 },
    status: "running",
  });
  clock += 15001;
  const workspace = {
    missions: [mission],
    organizationRuns: [],
    agentRuns: [],
    modelGateway: { calls: [] },
    profile: {},
    customerService: { emptyWorkspace: true },
  };
  const rootData = { accountWorkspaces: { [accountId]: workspace } };
  const executed = [];
  const recovery = await resumeRecoverableWorkflowExecutions(rootData, {
    executionJournal,
    executionOwnerId: "executor_recovery",
    persistTransitions: false,
    packageExecutor: async ({ node }) => {
      executed.push(node.id);
      return { id: `artifact_${node.id}`, summary: `${node.id} complete`, generatedFiles: [{ relativePath: `${node.id}.txt`, bytes: 10, content: node.id }] };
    },
    packageAcceptor: async () => ({ passed: true, status: "accepted", failed: [] }),
  });
  assert.deepStrictEqual(executed, ["publish"], "recovery must not rerun an accepted predecessor");
  assert.strictEqual(recovery.resumed.length, 1);
  assert.strictEqual(recovery.failed.length, 0);
  const projection = await executionJournal.loadExecutionProjection(identity);
  assert.strictEqual(projection.execution.status, "completed");
  assert.strictEqual(projection.workPackages.find((row) => row.workPackageId === "producer").attempts, 1);
  assert.strictEqual(projection.workPackages.find((row) => row.workPackageId === "publish").status, "done");
  assert(projection.handoffs.some((handoff) => handoff.fromWorkPackageId === "producer" && handoff.toWorkPackageId === "publish"));
}

async function main() {
  await runConcurrencyCheck();
  await runEmployeeMutexCheck();
  await runCrossMissionGovernorCheck();
  await runBoundedReworkCheck();
  await runCrossPackageReworkCheck();
  await runBlockedDependencyCheck();
  runAcceptanceEvidenceCheck();
  await runServerIntegrationCheck();
  await runCrashRecoveryCheck();
  console.log("work package executor regression checks passed");
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
