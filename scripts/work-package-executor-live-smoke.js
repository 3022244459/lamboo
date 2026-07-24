const assert = require("assert");
const {
  createMissionShellFromPlan,
  executeMissionWorkPackages,
  normalizeMissionPlan,
} = require("../server");

const enabled = process.env.RUN_WORK_PACKAGE_EXECUTOR_LIVE_SMOKE === "1";

function packageTask(id, stageKey, goal, capability, dependsOn, outputContract, acceptanceContract) {
  return {
    id,
    stageKey,
    goal,
    requiredCapabilities: capability ? [capability] : [],
    inputs: [],
    expectedOutput: outputContract.description,
    acceptanceCriteria: acceptanceContract.criteria,
    dependsOn,
    outputContract,
    acceptanceContract,
    budget: { estimatedTokens: 1800, maxTokens: 5000, maxCostCny: 2, maxDurationMs: 180000 },
    accessPolicy: { dataClassifications: [], allowedToolIds: [], deniedToolIds: [] },
    modelRequirements: {
      capabilities: [stageKey === "code" ? "code_generation" : stageKey === "qa" ? "evidence_validation" : "visual_planning"],
      minimumContextTokens: 0,
      allowExternalProvider: true,
    },
    reason: "Live work-package executor verification.",
  };
}

async function main() {
  if (!enabled) {
    console.log("work package executor live smoke skipped; set RUN_WORK_PACKAGE_EXECUTOR_LIVE_SMOKE=1 to run it");
    return;
  }

  const plan = normalizeMissionPlan({
    id: "plan_live_work_packages",
    planVersion: "mission-plan.v2",
    missionTitle: "Customer lead priority tool",
    missionType: "web_app",
    understanding: "Build a single-page tool that records customer names and intent levels, then sorts leads by priority.",
    relationToPrevious: "new_mission",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    priority: "normal",
    ceoReply: "I will complete this through independent experience design, implementation, and evidence-based acceptance work packages.",
    requiredCapabilities: [],
    requiredPermissions: [],
    blockingConfig: [],
    missingInformation: [],
    contextUsed: { currentMissionId: "", artifactIds: [], dataSourceIds: [], recipients: [], assumptions: [] },
    inputs: [],
    tasks: [
      packageTask(
        "experience",
        "design",
        "Define the information architecture, input states, sorting interactions, empty state, and mobile layout.",
        "interaction_design",
        [],
        { type: "design_spec", description: "An implementation-ready interaction and interface design specification.", formats: ["json"], requiredFields: ["summary"], artifactRequired: true },
        { criteria: ["Cover lead entry, sorting, empty state, and mobile behavior."], evidenceRequired: ["artifact"], reviewerCapabilities: ["artifact_validation"], minimumScore: 80, maxReworkAttempts: 1 },
      ),
      packageTask(
        "implementation",
        "code",
        "Implement a directly usable HTML, CSS, and JavaScript single-page tool from the approved design.",
        "frontend_development",
        ["experience"],
        { type: "web_app", description: "A runnable customer lead priority single-page tool.", formats: ["html", "css", "js"], requiredFields: ["summary"], artifactRequired: true },
        { criteria: ["Users can add leads.", "Users can sort by intent level.", "The mobile layout has no horizontal overflow."], evidenceRequired: ["artifact", "generated_file"], reviewerCapabilities: ["regression_testing"], minimumScore: 80, maxReworkAttempts: 1 },
      ),
      packageTask(
        "acceptance",
        "qa",
        "Verify generated files, core interactions, mobile layout, and delivery completeness with explicit evidence.",
        "artifact_validation",
        ["implementation"],
        { type: "qa_report", description: "An acceptance report with explicit verdicts and evidence.", formats: ["json"], requiredFields: ["summary", "acceptanceTests"], artifactRequired: true },
        { criteria: ["Every acceptance test has passed, actual, and evidence values."], evidenceRequired: ["artifact", "qa_verdict"], reviewerCapabilities: ["delivery_acceptance"], minimumScore: 80, maxReworkAttempts: 1 },
      ),
    ],
    deliverables: [{
      id: "lead_tool",
      type: "web_app",
      title: "Customer lead priority tool",
      ownerVisibleResult: "A directly usable single-page lead management tool.",
      outputFormat: "web_app",
      channel: "workspace",
      recipient: "",
      artifactId: "",
      producerWorkPackageId: "implementation",
      sourceType: "",
      watchRule: "",
      outputLimit: 0,
      cadence: { value: 0, unit: "", timeOfDay: "" },
      status: "planned",
    }],
  });
  plan.verification = { status: "ready", issues: [], blocking: [], replan: [] };
  const mission = createMissionShellFromPlan(plan.understanding, plan);
  mission.status = "queued";
  const data = {
    missions: [mission],
    organizationRuns: [],
    agentRuns: [],
    toolRuns: [],
    modelGateway: { calls: [] },
    deployments: [],
    evaluations: [],
    tickets: [],
    watchMissions: [],
    watchRuns: [],
    inboxItems: [],
    knowledgeDocuments: [],
    documentSources: [],
    dataSources: [],
    attachments: [],
    profile: {},
    customerService: { emptyWorkspace: true },
  };

  const result = await executeMissionWorkPackages(data, 0, { persistTransitions: false, maxConcurrency: 2 });
  const packageCalls = (data.modelGateway?.calls || []).filter((call) => /work_package_/.test(String(call.label || call.reason || "")));
  const summary = {
    status: result.execution.status,
    missionStatus: result.mission.status,
    packages: result.organizationRuns.map((run) => ({
      id: run.workPackageId,
      roleId: run.roleId,
      stageKey: run.stageKey,
      status: run.status,
      attempts: run.attempts,
      acceptance: run.acceptanceReport?.status,
      failed: (run.acceptanceReport?.failed || []).map((item) => ({ code: item.code, target: item.target, evidence: item.evidence })),
    })),
    modelCalls: packageCalls.map((call) => ({ label: call.label, status: call.status, provider: call.provider, model: call.model })),
    outputDir: result.mission.outputDir,
  };
  console.log(JSON.stringify(summary, null, 2));
  assert.strictEqual(result.execution.passed, true, "live package execution must pass acceptance");
  assert.strictEqual(result.organizationRuns.length, 3);
  assert(result.organizationRuns.every((run) => run.status === "done" && run.acceptanceReport?.passed === true));
  assert.strictEqual(result.mission.workPackageArtifacts.length, 3);
  assert(packageCalls.length >= 3, "each work package should have its own audited model call");
  assert(result.mission.codeArtifact?.generatedFiles?.some((file) => /index\.html$/i.test(file.relativePath || file.path || "")), "implementation package must generate index.html");
  console.log("work package executor live smoke passed");
}

main().catch((error) => {
  console.error(JSON.stringify({ name: error.name, message: error.message, code: error.code || "", actual: error.actual, expected: error.expected }, null, 2));
  process.exitCode = 1;
});
