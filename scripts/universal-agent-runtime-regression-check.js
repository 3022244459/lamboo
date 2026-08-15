const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
  buildDeliveryAcceptanceReport,
  buildWorkPackageAcceptanceReport,
  decideRework,
  executeToolWithPolicy,
  validateJsonContract,
} = require("../packages/universal-agent-runtime");
const {
  executeMissionPlanCapabilityAdapters,
  executeSkillCapability,
  materializeGeneratedFiles,
  materializeUniversalArtifactFiles,
  parseJsonObjectFromText,
} = require("../server");

function makeData() {
  return {
    profile: { integrations: {} },
    toolRuns: [],
    missions: [],
    taskCostLedger: [],
  };
}

function passingQa(title) {
  return {
    provider: "deepseek",
    acceptanceTests: [{
      title,
      given: "Concrete artifact",
      expected: "Matches the contract",
      actual: "Inspected concrete evidence",
      evidence: "artifact://verified",
      passed: true,
      remediation: "None",
      priority: "high",
    }],
  };
}

async function runToolPolicyChecks() {
  const schemaIssues = validateJsonContract({}, {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
  });
  assert.equal(schemaIssues[0]?.code, "CONTRACT_REQUIRED_VALUE_MISSING");

  let attempts = 0;
  const retryDelays = [];
  const executed = await executeToolWithPolicy({
    descriptor: {
      id: "generic_read_tool",
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
      outputSchema: { type: "object", properties: { items: { type: "array", items: { type: "string" }, minItems: 1 } }, required: ["items"] },
    },
    input: { missionId: "mission_tool", query: "current information" },
    timeoutMs: 1000,
    maxAttempts: 2,
    retryPolicy: {
      baseDelayMs: 40,
      maxDelayMs: 100,
      jitterRatio: 0,
      sleep: async (delayMs) => retryDelays.push(delayMs),
    },
    execute: async () => {
      attempts += 1;
      if (attempts === 1) {
        const error = new Error("temporary provider failure");
        error.statusCode = 503;
        throw error;
      }
      return { items: ["verified"] };
    },
  });
  assert.equal(executed.status, "completed");
  assert.equal(executed.attempts.length, 2);
  assert.deepStrictEqual(retryDelays, [40]);
  assert.equal(executed.attempts[0].retryDelayMs, 40);
  assert(executed.attempts[0].retryScheduledAt);
  assert.equal(executed.contract.outputSchemaValidated, true);

  const invalidRetryConfig = await executeToolWithPolicy({
    descriptor: { id: "generic_read_tool" },
    retryPolicy: { baseDelayMs: "invalid", maxDelayMs: "invalid", jitterRatio: "invalid" },
    execute: async () => ({ status: "ok" }),
  });
  assert.deepStrictEqual(invalidRetryConfig.contract.retryPolicy, {
    baseDelayMs: 100,
    maxDelayMs: 5000,
    jitterRatio: 0.2,
    strategy: "exponential_backoff",
  });

  const deniedByPolicy = await executeToolWithPolicy({
    descriptor: { id: "generic_write_tool" },
    accessPolicy: { allowedToolIds: ["generic_write_tool"], deniedToolIds: ["generic_write_tool"] },
    execute: async () => ({ status: "should_not_run" }),
  });
  assert.equal(deniedByPolicy.code, "TOOL_EXECUTION_DENIED_BY_POLICY");
  assert.equal(deniedByPolicy.attempts.length, 0);

  const missingFromAllowlist = await executeToolWithPolicy({
    descriptor: { id: "generic_write_tool" },
    accessPolicy: { allowedToolIds: ["generic_read_tool"] },
    execute: async () => ({ status: "should_not_run" }),
  });
  assert.equal(missingFromAllowlist.code, "TOOL_EXECUTION_NOT_ALLOWED_BY_POLICY");

  let duplicateCalls = 0;
  const reused = await executeToolWithPolicy({
    descriptor: { id: "generic_read_tool" },
    input: { missionId: "mission_tool", query: "current information" },
    previousRuns: [{ id: "toolrun_original", status: "completed", invocation: executed.contract, output: executed.output }],
    execute: async () => {
      duplicateCalls += 1;
      return { items: ["should not execute"] };
    },
  });
  assert.equal(reused.code, "TOOL_RESULT_REUSED");
  assert.equal(duplicateCalls, 0);

  const approvalRequired = await executeToolWithPolicy({
    descriptor: { id: "generic_write_tool", permissions: ["payment_write"] },
    input: { missionId: "mission_risk", amount: 10 },
    execute: async () => ({ status: "paid" }),
  });
  assert.equal(approvalRequired.status, "approval_required");

  const missionScopedData = makeData();
  missionScopedData.missions = [{
    id: "mission_policy_denied",
    missionPlan: {
      tasks: [{
        id: "document_task",
        accessPolicy: {
          allowedToolIds: ["document_office"],
          deniedToolIds: ["document-office"],
        },
      }],
    },
  }];
  const missionDenied = await executeSkillCapability(missionScopedData, "document_office", {
    missionId: "mission_policy_denied",
    workPackageId: "document_task",
  }, { mode: "mock" });
  assert.equal(missionDenied.toolRun.status, "blocked");
  assert.equal(missionDenied.toolRun.output.code, "MISSION_TOOL_EXECUTION_DENIED");
}

function runCrossDomainAcceptanceMatrix() {
  const cases = [
    {
      name: "ranked public research",
      plan: { deliverables: [{ id: "research", type: "research_report", outputFormat: "markdown" }] },
      evidence: [{ id: "research", exists: true, fileExpected: true, bytes: 2048, contentValid: true, traceabilityRequired: true, traceable: true }],
    },
    {
      name: "interactive web application",
      plan: { deliverables: [{ id: "app", type: "web_app", outputFormat: "html" }] },
      evidence: [{ id: "app", exists: true, fileExpected: true, bytes: 8096, contentValid: true }],
    },
    {
      name: "visual asset",
      plan: { deliverables: [{ id: "image", type: "visual_asset", outputFormat: "png" }] },
      evidence: [{ id: "image", exists: true, fileExpected: true, bytes: 4096, manifestRequired: true, manifestExists: true, contentValid: true }],
    },
    {
      name: "external account action",
      plan: { deliverables: [{ id: "action", type: "external_action", outputFormat: "receipt" }] },
      evidence: [{ id: "action", exists: true, traceabilityRequired: true, traceable: true, summary: "toolrun_action_1" }],
    },
    {
      name: "structured data transformation",
      plan: { deliverables: [{ id: "dataset", type: "csv", outputFormat: "csv" }] },
      evidence: [{ id: "dataset", exists: true, fileExpected: true, bytes: 1024, contentValid: true }],
    },
  ];
  for (const item of cases) {
    const report = buildDeliveryAcceptanceReport({
      plan: item.plan,
      deliverableEvidence: item.evidence,
      qaArtifact: passingQa(item.name),
      requireStructuredQa: true,
    });
    assert.equal(report.passed, true, `${item.name} should pass with concrete evidence`);
  }

  const proseOnly = buildDeliveryAcceptanceReport({
    plan: { deliverables: [{ id: "missing", type: "document", outputFormat: "pdf" }] },
    deliverableEvidence: [{ id: "missing", exists: false, fileExpected: true, bytes: 0, manifestRequired: true, manifestExists: false }],
    qaArtifact: passingQa("prose is not delivery"),
    requireStructuredQa: true,
  });
  assert.equal(proseOnly.passed, false);
  assert.ok(proseOnly.failed.some((item) => item.code === "DELIVERABLE_EVIDENCE_EXISTS"));
}

function runBoundedReworkChecks() {
  const report = {
    passed: false,
    failed: [{ code: "DELIVERABLE_CONTENT_MATCHES_CONTRACT", target: "artifact", evidence: "wrong content", remediation: "rebuild" }],
  };
  const first = decideRework({ report, maxAttempts: 2 });
  assert.equal(first.status, "rework_required");
  assert.equal(first.nextStage, "code");
  const second = decideRework({ report, previous: first, maxAttempts: 2 });
  assert.equal(second.status, "rework_required");
  const third = decideRework({ report, previous: second, maxAttempts: 2 });
  assert.equal(third.status, "blocked");
}

function runIndependentReviewerChecks() {
  const workPackage = {
    id: "accept-dataset",
    requiredCapabilities: ["artifact_validation", "acceptance_testing"],
    outputContract: {
      type: "acceptance_report",
      formats: ["json"],
      requiredFields: ["status", "errors", "delivery_ready"],
    },
    acceptanceContract: {
      criteria: ["CSV rows match the source", "UTF-8 encoding is valid"],
      evidenceRequired: ["qa_verdict"],
      minimumScore: 100,
    },
  };
  const missingVerdicts = buildWorkPackageAcceptanceReport({
    workPackage,
    artifact: { title: "Dataset review", summary: "Looks correct" },
  });
  assert.equal(missingVerdicts.passed, false, "review prose without verdict evidence must be rejected");
  assert.ok(missingVerdicts.failed.some((item) => item.code === "WORK_PACKAGE_REVIEW_COVERAGE"));

  const accepted = buildWorkPackageAcceptanceReport({
    workPackage,
    artifact: {
      title: "Dataset review",
      result: {
        status: "passed",
        errors: [],
        delivery_ready: true,
      },
      acceptanceTests: [
        { title: "Rows", actual: "3/3 rows matched", evidence: "sha256:rows", passed: true, remediation: "None" },
        { title: "Encoding", actual: "UTF-8 decoded", evidence: "decoder:utf8", passed: true, remediation: "None" },
      ],
    },
  });
  assert.equal(accepted.passed, true, "evidence-backed reviewer verdicts should pass");
}

function runStructuredFileContractChecks() {
  const report = buildWorkPackageAcceptanceReport({
    workPackage: {
      id: "produce-csv",
      requiredCapabilities: ["data_processing"],
      outputContract: {
        type: "dataset",
        formats: ["csv"],
        requiredFields: ["城市", "订单数", "退款率"],
        artifactRequired: true,
      },
      acceptanceContract: { evidenceRequired: ["generated_file"] },
    },
    artifact: {
      generatedFiles: [{
        relativePath: "城市订单.csv",
        content: "城市,订单数,退款率\n北京,12,3.5\n",
        bytes: 52,
        mediaType: "text/csv",
      }],
    },
  });
  assert.equal(report.passed, true, "CSV required fields must be validated against the actual header");

  const documentWorkPackage = {
    id: "produce-document-pair",
    outputContract: {
      type: "files",
      formats: ["md", "application/pdf"],
      requiredFields: [],
      artifactRequired: true,
    },
    acceptanceContract: { evidenceRequired: ["generated_file"] },
  };
  const noFiles = buildWorkPackageAcceptanceReport({
    workPackage: documentWorkPackage,
    artifact: { id: "document_claim", content: "The files will be generated later." },
  });
  assert.equal(noFiles.passed, false, "an artifact claim without files must be rejected");
  assert(noFiles.failed.some((item) => item.code === "WORK_PACKAGE_CONCRETE_FILE_REQUIRED"));

  const markdownOnly = buildWorkPackageAcceptanceReport({
    workPackage: documentWorkPackage,
    artifact: {
      generatedFiles: [{ relativePath: "delivery.md", content: "# Delivery\n", bytes: 11, mediaType: "text/markdown" }],
    },
  });
  assert.equal(markdownOnly.passed, false, "a Markdown/PDF contract must reject a missing PDF");
  assert(markdownOnly.failed.some((item) => item.code === "WORK_PACKAGE_REQUIRED_FILE_FORMAT_PRESENT" && item.target === "pdf"));

  const minimalPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n").toString("base64");
  const completePair = buildWorkPackageAcceptanceReport({
    workPackage: documentWorkPackage,
    artifact: {
      generatedFiles: [
        { relativePath: "delivery.md", content: "# Delivery\n", bytes: 11, mediaType: "text/markdown" },
        { relativePath: "delivery.pdf", content: minimalPdf, encoding: "base64", mediaType: "application/pdf" },
      ],
    },
  });
  assert.equal(completePair.passed, true, "all declared non-empty file formats should pass the deterministic gate");

  const runnableProjectPackage = {
    id: "build-runnable-app",
    goal: "Build a complete local runnable voting application with a backend API.",
    outputContract: {
      type: "implementation",
      description: "A local runnable web app project.",
      formats: ["html", "js", "css", "json", "md"],
      requiredFields: [],
      artifactRequired: true,
    },
    acceptanceContract: { criteria: ["Service starts", "Browser flow works"] },
  };
  const fragmentOnlyProject = buildWorkPackageAcceptanceReport({
    workPackage: runnableProjectPackage,
    artifact: {
      generatedFiles: [
        { relativePath: "templates/vote.html", content: '<link rel="stylesheet" href="/static/missing.css"><script src="/static/missing.js"></script>' },
        { relativePath: "static/vote.js", content: "document.body.dataset.ready = '1';" },
        { relativePath: "summary.json", content: "{}" },
        { relativePath: "README.md", content: "Run python app.py" },
      ],
    },
  });
  assert.equal(fragmentOnlyProject.passed, false, "UI fragments without a runtime must not pass as a runnable app");
  assert(fragmentOnlyProject.failed.some((item) => item.code === "WORK_PACKAGE_RUNNABLE_PROJECT_ENTRYPOINT"));
  assert(fragmentOnlyProject.failed.some((item) => item.code === "WORK_PACKAGE_LOCAL_REFERENCES_RESOLVE"));

  const completeRunnableProject = buildWorkPackageAcceptanceReport({
    workPackage: runnableProjectPackage,
    artifact: {
      generatedFiles: [
        { relativePath: "server.js", content: "require('node:http').createServer((q,s)=>s.end('ok'));" },
        { relativePath: "package.json", content: '{"scripts":{"start":"node server.js"}}' },
        { relativePath: "README.md", content: "Run `npm start`; test with `npm test`." },
        { relativePath: "data/votes.json", content: '{"votes":[]}' },
        { relativePath: "public/index.html", content: '<link rel="stylesheet" href="/styles.css"><script src="/vote.js"></script>' },
        { relativePath: "public/styles.css", content: "body{margin:0}" },
        { relativePath: "public/vote.js", content: "document.body.dataset.ready = '1';" },
      ],
    },
  });
  assert.equal(completeRunnableProject.passed, true, "a complete runtime with resolved local references should pass");
}

function runGeneratedFileMaterializationChecks() {
  const mission = { id: `mission_files_${Date.now()}`, title: "Materialize generated files" };
  const artifact = materializeGeneratedFiles(mission, {
    generatedFiles: [{
      relativePath: "exports/result.csv",
      content: "城市,订单数\n北京,12\n",
      encoding: "utf8",
      mediaType: "text/csv",
    }],
  });
  try {
    assert.equal(artifact.materialized, true);
    assert.equal(artifact.files.length, 1);
    assert.equal(fs.readFileSync(artifact.files[0].path, "utf8"), "城市,订单数\n北京,12\n");
    assert.equal(artifact.files[0].sha256.length, 64);
    assert.ok(fs.existsSync(artifact.manifestPath));
    assert.throws(() => materializeGeneratedFiles(mission, {
      generatedFiles: [{
        relativePath: "../escape.txt",
        content: "blocked",
        encoding: "utf8",
        mediaType: "text/plain",
      }],
    }), /unsafe generated file path/i);
  } finally {
    fs.rmSync(artifact.outputDir, { recursive: true, force: true });
  }
}

function runUniversalDocumentMaterializationChecks() {
  const mission = {
    id: `mission_document_pair_${Date.now()}`,
    title: "线索增长 SOP",
    workPackageContext: {
      id: "write-sop",
      outputContract: {
        type: "files",
        description: "线索增长 SOP Markdown 和 PDF",
        formats: ["md", "pdf"],
        artifactRequired: true,
      },
      dependencyArtifacts: [{
        workPackageId: "review-sop",
        artifact: {
          title: "审核后的 SOP",
          result: {
            负责人矩阵: "运营负责人负责每日线索复核，销售负责人负责转化跟进。",
            每日动作: ["09:00 检查新增线索", "17:30 汇总转化和异常"],
            异常升级: "超过 2 小时未响应时升级给客户成功负责人。",
          },
        },
      }],
    },
  };
  const artifact = materializeUniversalArtifactFiles(mission, {
    id: "artifact_sop",
    title: "线索增长 SOP",
    content: "本 SOP 用于规范线索获取、跟进、升级和复盘。",
    result: {},
    generatedFiles: [],
  });
  try {
    const markdown = artifact.generatedFiles.find((file) => /\.md$/i.test(file.relativePath));
    const pdf = artifact.generatedFiles.find((file) => /\.pdf$/i.test(file.relativePath));
    assert(markdown?.path && fs.existsSync(markdown.path), "the local runtime must write the Markdown file");
    assert(pdf?.path && fs.existsSync(pdf.path), "the local runtime must render the PDF file");
    assert(fs.readFileSync(markdown.path, "utf8").includes("运营负责人"), "the document must include concrete upstream work, not a filename claim");
    assert.equal(fs.readFileSync(pdf.path).subarray(0, 5).toString("ascii"), "%PDF-");
    const report = buildWorkPackageAcceptanceReport({ workPackage: mission.workPackageContext, artifact });
    assert.equal(report.passed, true, "a locally rendered Markdown/PDF pair should pass deterministic file acceptance");
  } finally {
    fs.rmSync(artifact.outputDir, { recursive: true, force: true });
  }
}

function runProviderJsonRepairChecks() {
  const repaired = parseJsonObjectFromText('{"title":"line one\nline two","value":2}');
  assert.equal(repaired.title, "line one\nline two");
  assert.equal(repaired.value, 2);
  assert.deepEqual(parseJsonObjectFromText('{"title":"complete","items":[1,2,],}'), {
    title: "complete",
    items: [1, 2],
  });
  assert.throws(() => parseJsonObjectFromText('{"title": broken}'), /parseable JSON/);
}

async function runProductionAcquisitionReadinessCheck() {
  const capability = `runtime_probe_${Date.now()}`;
  const rootDir = path.resolve(__dirname, "..", "tmp", `universal-runtime-${Date.now()}`);
  const data = makeData();
  const mission = { id: "mission_acquisition", title: "Acquire a reusable capability", skillExecutions: [] };
  const plan = {
    id: "plan_acquisition",
    missionTitle: "Acquire a reusable capability",
    requiredCapabilities: [capability],
    requiredTools: [capability],
    tasks: [{
      worker: "Code Agent",
      stageKey: "code",
      goal: "Use the capability",
      requiredCapabilities: [capability],
      accessPolicy: { allowedToolIds: [capability] },
      acceptanceCriteria: ["Real output exists"],
    }],
    deliverables: [{ id: "result", type: "file", outputFormat: "json", requiredCapabilities: [capability] }],
  };
  try {
    const runs = await executeMissionPlanCapabilityAdapters(data, mission, plan, {
      mode: "real",
      researchMode: "mock",
      capabilityAcquisitionMode: "local_scaffold",
      capabilityAcquisitionRootDir: rootDir,
    });
    const lifecycle = runs.find((run) => run.tool === "skill_runtime:capability_acquisition_lifecycle");
    assert.ok(lifecycle, "missing capability should start the acquisition lifecycle");
    assert.equal(lifecycle.status, "blocked", "mock-only scaffold must not resume a production mission");
    assert.equal(mission.capabilityAcquisition?.continuedOriginalMission, false);
    assert.ok(lifecycle.output?.postGap?.blocked?.some((item) => item.status === "needs_real_adapter"));
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
}

async function main() {
  await runToolPolicyChecks();
  runCrossDomainAcceptanceMatrix();
  runBoundedReworkChecks();
  runIndependentReviewerChecks();
  runStructuredFileContractChecks();
  runGeneratedFileMaterializationChecks();
  runUniversalDocumentMaterializationChecks();
  runProviderJsonRepairChecks();
  await runProductionAcquisitionReadinessCheck();
  console.log("Universal agent runtime regression passed: contract tools, production acquisition readiness, cross-domain acceptance, and bounded rework are covered.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
