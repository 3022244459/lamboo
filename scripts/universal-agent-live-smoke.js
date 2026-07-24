const assert = require("assert");
const fs = require("fs");

const {
  executeMissionWorkPackages,
  executePlannedCeoCommand,
  planCeoMission,
  skillIdsFromMissionPlan,
} = require("../server");

function makeData() {
  return {
    profile: {
      integrations: {},
      email: { enabled: false },
      deployment: { ready: false },
    },
    missions: [],
    tickets: [],
    workflowRuns: [],
    evaluations: [],
    knowledgeDocuments: [],
    dataSources: [],
    toolRuns: [],
    agentRuns: [],
  };
}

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

function planStages(plan = {}) {
  return new Set((plan.tasks || []).map((item) => normalized(item.stageKey)).filter(Boolean));
}

function planHasCapability(plan = {}, pattern) {
  return [...planCapabilities(plan)].some((capability) => pattern.test(capability));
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
    return /pending[_ -]?(?:ceo|founder|owner)?[_ -]?(?:approval|confirmation)|confirmation[_ -]?status|approval[_ -]?status|waiting for (?:ceo|founder|owner) (?:approval|confirmation)|等待.*(?:确认|审批)|确认后.*(?:发送|执行)/i.test(contract);
  });
}

function verifyUniversalStaffing(plan = {}, label = "mission") {
  const tasks = plan.tasks || [];
  if (!tasks.length) {
    assert.ok(plan.requiresUserInput || plan.verification?.status === "blocked", `${label}: executable plans need concrete work packages`);
    return;
  }
  assert.ok(tasks.every((task) => task.executionProtocol === "universal-agent.v1"), `${label}: every work package must use universal-agent.v1`);
  assert.equal(plan.staffing?.assignments?.length, tasks.length, `${label}: every work package needs an auditable dynamic assignment`);
}

function planDeliverableText(plan = {}) {
  return JSON.stringify((plan.deliverables || []).map((item) => ({
    type: item.type,
    format: item.outputFormat,
    limit: item.outputLimit,
    researchSpec: item.researchSpec,
  }))).toLowerCase();
}

function orderedPlanStages(plan = {}) {
  return [...new Set((plan.tasks || []).map((item) => normalized(item.stageKey)).filter(Boolean))];
}

function requireExistingFile(filePath, label) {
  assert.ok(filePath, `${label}: file path is required`);
  assert.ok(fs.existsSync(filePath), `${label}: file does not exist: ${filePath}`);
  const stat = fs.statSync(filePath);
  assert.ok(stat.isFile() && stat.size > 0, `${label}: file is empty: ${filePath}`);
  return stat;
}

async function executePlan(data, item, planned) {
  const created = await executePlannedCeoCommand(data, {
    prompt: item.prompt,
    planned,
    autoRun: false,
  });
  const missionIndex = (data.missions || []).findIndex((candidate) => candidate.id === created.mission.id);
  assert.ok(missionIndex >= 0, `${item.name}: mission was not persisted before execution`);
  const execution = await executeMissionWorkPackages(data, missionIndex, {
    maxConcurrency: 3,
    persistTransitions: false,
  });
  return execution.mission;
}

const cases = [
  {
    name: "current-research-report",
    prompt: "研究当前适合中国小团队使用的 AI 客服产品，比较 6 个真实产品的价格、核心功能和官网链接，按月起步价升序，交付 Markdown 报告。",
    verify(plan) {
      assert.ok(planCapabilities(plan).has("web_research"));
      assert.ok(planHasIndependentAcceptance(plan));
      assert.match(planDeliverableText(plan), /markdown|"format":"md"/);
      assert.ok((plan.deliverables || []).some((item) => Number(item.researchSpec?.limit || item.outputLimit) === 6));
    },
    verifyExecution(mission) {
      assert.equal(mission.acceptanceReport?.passed, true, "research report must pass universal acceptance");
      const document = mission.codeArtifact?.document || {};
      requireExistingFile(document.markdownPath, "research Markdown");
      const markdown = fs.readFileSync(document.markdownPath, "utf8");
      const sources = mission.researchArtifact?.sources || mission.webResearchArtifact?.sources || mission.codeArtifact?.research?.sources || [];
      assert.ok(sources.length >= 6, `research report must contain at least 6 sources; got ${sources.length}`);
      assert.ok(sources.every((source) => /^https?:\/\//i.test(String(source.url || ""))), "every research source must have a traceable URL");
      assert.ok(sources.every((source) => markdown.includes(source.url)), "Markdown must include every source URL");
    },
  },
  {
    name: "interactive-web-tool",
    expectExecutable: true,
    prompt: "做一个可以输入客单价、月订单量、退款率并实时计算月收入和退款损失的网页工具，需要手机和电脑都能使用。",
    verify(plan) {
      assert.ok(planHasCapability(plan, /frontend|web_app|interaction_implementation/));
      assert.ok(planHasIndependentAcceptance(plan));
      assert.match(planDeliverableText(plan), /app|website|html|tool/);
    },
  },
  {
    name: "structured-csv",
    prompt: "把这三行数据整理为 CSV 文件并交付：北京,12,3.5；上海,8,4.1；深圳,15,2.9。字段是城市、订单数、退款率。",
    expectExecutable: true,
    verify(plan) {
      assert.ok(planHasCapability(plan, /document|structured|csv|file|data/));
      assert.ok(planHasIndependentAcceptance(plan));
      assert.match(planDeliverableText(plan), /csv/);
    },
    verifyExecution(mission) {
      assert.equal(mission.acceptanceReport?.passed, true, "CSV must pass universal acceptance");
      const candidates = [
        mission.codeArtifact?.filePath,
        mission.codeArtifact?.outputPath,
        ...(mission.codeArtifact?.files || []).map((item) => item.path || item.filePath),
        ...(mission.deliverables || []).map((item) => item.path || item.filePath),
        ...(mission.workPackageArtifacts || []).flatMap((entry) => {
          const artifact = entry?.artifact || {};
          return [
            artifact.filePath,
            artifact.outputPath,
            ...(artifact.generatedFiles || artifact.files || []).map((item) => item.path || item.filePath),
          ];
        }),
      ].filter(Boolean);
      const csvPath = candidates.find((candidate) => /\.csv$/i.test(candidate) && fs.existsSync(candidate));
      requireExistingFile(csvPath, "structured CSV");
      const rows = fs.readFileSync(csvPath, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
      assert.deepEqual(rows, ["城市,订单数,退款率", "北京,12,3.5", "上海,8,4.1", "深圳,15,2.9"]);
    },
  },
  {
    name: "visual-svg",
    prompt: "设计一个简洁的蓝绿色茶杯机器人图标，交付 SVG 文件，透明背景。",
    verify(plan) {
      assert.ok(skillIdsFromMissionPlan(plan).includes("image_generation"));
      assert.ok(planHasIndependentAcceptance(plan));
      assert.match(planDeliverableText(plan), /svg/);
    },
  },
  {
    name: "product-video",
    prompt: "为 lamboo 制作一段 12 秒的产品介绍视频，突出一句话指挥 AI 员工、任务规划和交付验收，交付 MP4。",
    verify(plan) {
      const skillIds = skillIdsFromMissionPlan(plan);
      assert.ok(skillIds.includes("remotion_video"));
      assert.ok(!skillIds.includes("image_generation"), "video-only delivery must not require image_generation");
      assert.ok(planHasIndependentAcceptance(plan));
      assert.match(planDeliverableText(plan), /mp4|video/);
    },
    verifyExecution(mission) {
      assert.equal(mission.acceptanceReport?.passed, true, "product video must pass universal acceptance");
      const videoPath = mission.delivery?.videoPath || mission.codeArtifact?.video?.outputLocation || "";
      const stat = requireExistingFile(videoPath, "product MP4");
      assert.ok(stat.size >= 100_000, `product MP4 is unexpectedly small: ${stat.size} bytes`);
      const actualSeconds = Number(mission.delivery?.videoDurationSeconds || mission.codeArtifact?.video?.durationSeconds || 0);
      assert.ok(actualSeconds >= 11.5 && actualSeconds <= 12.5, `product MP4 must be approximately 12 seconds; got ${actualSeconds}`);
      assert.ok((mission.skillExecutions || []).some((run) => run.skillId === "remotion_video" && run.status === "completed"));
      assert.ok(!(mission.skillExecutions || []).some((run) => run.skillId === "image_generation"), "video-only execution must not run image_generation");
    },
  },
  {
    name: "missing-document-input",
    prompt: "阅读我那份供应商合同，找出赔偿、自动续约和数据保密风险，交付风险清单。",
    verify(plan) {
      assert.ok(plan.requiresUserInput || plan.verification?.status === "blocked" || (plan.missingInformation || []).length > 0);
      assert.ok((plan.missingInformation || []).length > 0 || (plan.blockingConfig || []).length > 0);
    },
  },
  {
    name: "external-send-approval",
    prompt: "把本月退款分析发送到 finance@example.com，但发送前必须让我确认最终附件。",
    verify(plan) {
      assert.ok(planHasCapability(plan, /email|outbound|delivery|customer_success/));
      assert.ok(planHasExplicitApprovalGate(plan), "external side effects must expose an auditable approval gate");
    },
  },
];

function planDiagnostic(item, plan) {
  return {
    failedCase: item.name,
    prompt: item.prompt,
    verification: plan.verification,
    missionType: plan.missionType,
    stages: [...planStages(plan)],
    capabilities: [...planCapabilities(plan)],
    tasks: plan.tasks,
    deliverables: plan.deliverables,
    blockers: [...(plan.blockingConfig || []), ...(plan.missingInformation || [])],
  };
}

async function main() {
  if (process.env.RUN_UNIVERSAL_AGENT_LIVE_SMOKE !== "1") {
    console.log(JSON.stringify({ skipped: true, reason: "Set RUN_UNIVERSAL_AGENT_LIVE_SMOKE=1 to call the configured CEO model." }, null, 2));
    return;
  }
  const data = makeData();
  const results = [];
  const executeLive = process.env.RUN_UNIVERSAL_AGENT_LIVE_EXECUTION === "1";
  const selectedCase = String(process.env.UNIVERSAL_AGENT_SMOKE_CASE || "").trim();
  const runnableCases = selectedCase ? cases.filter((item) => item.name === selectedCase) : cases;
  assert.ok(runnableCases.length > 0, `Unknown smoke case: ${selectedCase}`);
  for (const item of runnableCases) {
    const result = await planCeoMission(item.prompt, {}, "new", data);
    const plan = result.missionPlan;
    assert.ok(plan?.missionTitle, `${item.name}: mission title is required`);
    verifyUniversalStaffing(plan, item.name);
    if (!["ready", "blocked"].includes(plan.verification?.status)) {
      console.error(JSON.stringify(planDiagnostic(item, plan), null, 2));
    }
    assert.ok(["ready", "blocked"].includes(plan.verification?.status), `${item.name}: verifier must decide ready or blocked`);
    if (item.expectExecutable) {
      if (plan.verification?.status !== "ready") {
        console.error(JSON.stringify(planDiagnostic(item, plan), null, 2));
      }
      assert.equal(plan.verification?.status, "ready", `${item.name}: self-contained task must not be accepted as a blocked smoke pass`);
    }
    if (plan.verification?.status === "blocked") {
      assert.ok(
        (plan.verification?.blocking || []).length > 0 || (plan.blockingConfig || []).length > 0 || (plan.missingInformation || []).length > 0,
        `${item.name}: blocked plans must expose a concrete blocking reason`,
      );
    }
    try {
      item.verify(plan);
    } catch (error) {
      console.error(JSON.stringify(planDiagnostic(item, plan), null, 2));
      throw error;
    }
    let execution = null;
    if (executeLive && plan.verification.status === "ready") {
      const mission = await executePlan(data, item, result);
      try {
        assert.equal(mission.acceptanceReport?.passed, true, `${item.name}: ready mission must pass universal acceptance after execution`);
        if (item.verifyExecution) {
          item.verifyExecution(mission);
        }
      } catch (error) {
        console.error(JSON.stringify({
          failedExecutionCase: item.name,
          missionId: mission.id,
          status: mission.status,
          acceptanceReport: mission.acceptanceReport,
          rework: mission.rework,
          codeArtifact: mission.codeArtifact,
          qaArtifact: mission.qaArtifact,
        }, null, 2));
        throw error;
      }
      execution = {
        missionId: mission.id,
        status: mission.status,
        acceptancePassed: mission.acceptanceReport?.passed === true,
        reworkStatus: mission.rework?.status || "",
        outputDir: mission.outputDir || mission.codeArtifact?.document?.outputDir || "",
      };
    }
    results.push({
      name: item.name,
      status: plan.verification.status,
      missionType: plan.missionType,
      stages: [...planStages(plan)],
      capabilities: [...planCapabilities(plan)],
      deliverables: (plan.deliverables || []).map((deliverable) => ({
        type: deliverable.type,
        format: deliverable.outputFormat,
        limit: deliverable.researchSpec?.limit || deliverable.outputLimit || 0,
      })),
      blockers: [...(plan.blockingConfig || []), ...(plan.missingInformation || [])].slice(0, 4),
      verificationIssues: (plan.verification?.issues || []).map((issue) => ({ code: issue.code, severity: issue.severity, message: issue.message })).slice(0, 8),
      execution,
    });
  }
  console.log(JSON.stringify({ passed: true, caseCount: results.length, results }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
