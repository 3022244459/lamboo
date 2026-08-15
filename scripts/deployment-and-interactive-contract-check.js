const {
  applyFounderIntentRequiredInputContract,
  buildDeploymentTargetOptions,
  cloudflareStaticWorkerScript,
  deploymentPackageRuntimeProfile,
  executeSkillCapability,
  normalizeMissionPlan,
  reconcileMissionPlanDeterministicContracts,
  verifyMissionPlan,
} = require("../server");

function assert(name, condition, detail = "") {
  if (!condition) {
    throw new Error(`${name}${detail ? `: ${detail}` : ""}`);
  }
}

function testData(profile = {}) {
  return {
    profile,
    missions: [],
    tickets: [],
    deliveries: [],
    workflowRuns: [],
    evaluations: [],
    knowledgeDocuments: [],
    dataSources: [],
    attachments: [],
    documentSources: [],
    toolRuns: [],
  };
}

function basePublicAppPlan(overrides = {}) {
  return {
    missionTitle: "员工互动应用",
    missionType: "app_build",
    understanding: "创建一个多人参与的手机网页并生成公网链接。",
    shouldCreateNewMission: true,
    requiredCapabilities: [],
    requiredTools: [],
    requiredPermissions: [],
    blockingConfig: [],
    tasks: [
      {
        id: "build-app",
        executionProtocol: "universal-agent.v1",
        requiredCapabilities: ["frontend_development", "backend_development"],
        goal: "实现参与页、服务端 API、共享持久化和管理结果页。",
        expectedOutput: "可运行的多人互动应用",
        inputs: ["互动规则"],
        acceptanceCriteria: ["多人提交共享可见", "重复提交受服务端限制"],
        dependsOn: [],
        outputContract: {
          type: "web_app",
          description: "可公开访问的互动应用",
          formats: ["html", "js", "json"],
          requiredFields: ["participant_page", "admin_page", "service_api"],
          artifactRequired: true,
        },
        acceptanceContract: {
          criteria: ["多人提交共享可见", "重复提交受服务端限制"],
          evidenceRequired: ["browser_test", "api_test"],
          reviewerCapabilities: ["acceptance_testing"],
          minimumScore: 0.9,
          maxReworkAttempts: 2,
        },
      },
      {
        id: "accept-app",
        executionProtocol: "universal-agent.v1",
        requiredCapabilities: ["acceptance_testing"],
        goal: "验收多人共享状态和防重复提交。",
        expectedOutput: "验收报告",
        inputs: ["build-app"],
        acceptanceCriteria: ["所有关键路径通过"],
        dependsOn: ["build-app"],
        outputContract: {
          type: "acceptance_report",
          description: "独立验收报告",
          formats: ["json"],
          requiredFields: ["tests", "evidence"],
          artifactRequired: true,
        },
        acceptanceContract: {
          criteria: ["证据可复核"],
          evidenceRequired: ["test_results"],
          reviewerCapabilities: ["acceptance_testing"],
          minimumScore: 0.9,
          maxReworkAttempts: 1,
        },
      },
    ],
    deliverables: [
      {
        id: "public-app",
        type: "web_app",
        title: "员工互动网页",
        ownerVisibleResult: "员工可通过公网链接参与，老板可查看共享结果。",
        outputFormat: "web_app",
        channel: "public",
        deploymentTarget: "",
        recipient: "",
        producerWorkPackageId: "build-app",
        sourceType: "founder_input",
        status: "planned",
      },
    ],
    ...overrides,
  };
}

function runGroupedClarificationCheck() {
  const intent = applyFounderIntentRequiredInputContract({
    outcomeMode: "execute",
    executionMode: "one_time",
    userLanguage: "zh-CN",
    requestedOutcome: "做投票大转盘",
    requiresExternalAction: true,
    confidence: 0.7,
  }, "我要弄个投票大转盘，发到公司群里");
  assert("Incomplete interactive request is clarified", intent.outcomeMode === "clarify");
  assert("Clarification asks for choices", /候选项/.test(intent.ownerReply), intent.ownerReply);
  assert("Clarification asks for interaction mechanism", /投票统计还是随机转盘/.test(intent.ownerReply), intent.ownerReply);
  assert("Clarification asks for participation rules", /参与和防重复规则/.test(intent.ownerReply), intent.ownerReply);
  assert("Clarification asks for deadline", /截止时间/.test(intent.ownerReply), intent.ownerReply);
  assert("Clarification asks for exact WeCom group", /具体目标企业微信群/.test(intent.ownerReply), intent.ownerReply);
  assert("Clarification defers hosting to an explicit later choice", /公司服务器、Vercel、Netlify 或 Cloudflare/.test(intent.ownerReply), intent.ownerReply);

  const dinnerPoll = applyFounderIntentRequiredInputContract({
    outcomeMode: "execute",
    executionMode: "one_time",
    userLanguage: "zh-CN",
    requestedOutcome: "做一个公司晚餐投票",
    requiresExternalAction: true,
    confidence: 0.9,
  }, "做一个晚餐投票程序，想知道公司员工想吃中餐、西餐还是藏餐");
  assert("Explicit dinner poll starts without needless clarification", dinnerPoll.outcomeMode === "execute", dinnerPoll.ownerReply);
  assert("Explicit dinner poll stays one-time", dinnerPoll.executionMode === "one_time");
}

function runDeploymentChoiceCheck() {
  const unconfigured = buildDeploymentTargetOptions({});
  assert("Public deployment has four explicit owner choices", unconfigured.targets.map((item) => item.id).join(",") === "company_server,vercel_runtime,netlify_runtime,cloudflare_runtime");
  assert("No deployment provider is silently selected", unconfigured.requiresChoice && !unconfigured.selected);
  assert("Cloudflare carries Mainland warning", /中国大陆/.test(unconfigured.targets.find((item) => item.id === "cloudflare_runtime").accessNote));

  const plan = normalizeMissionPlan(basePublicAppPlan(), "创建一个多人投票网页并分享链接", {
    founderCommand: "创建一个多人投票网页并分享链接",
  });
  const choiceVerification = verifyMissionPlan(plan, {
    founderCommand: "创建一个多人投票网页并分享链接",
  }, testData({}));
  assert("Public app blocks for owner deployment choice", choiceVerification.issues.some((issue) => issue.code === "DEPLOYMENT_TARGET_SELECTION_REQUIRED"));

  const configuredProfile = {
    deployment: { preferredProvider: "vercel_runtime" },
    integrations: {
      vercel_runtime: {
        enabled: true,
        mode: "real",
        accessToken: "test-vercel-token",
      },
    },
  };
  const rememberedOnly = buildDeploymentTargetOptions(configuredProfile);
  assert(
    "Remembered provider is only a suggestion",
    rememberedOnly.selected === "vercel_runtime"
      && rememberedOnly.confirmationRequiredPerDeployment
      && rememberedOnly.requiresChoice,
  );
  const modelSelectedWithoutConsent = basePublicAppPlan({
    deliverables: [{
      ...basePublicAppPlan().deliverables[0],
      deploymentTarget: "vercel_runtime",
    }],
  });
  const unconfirmedReconciled = reconcileMissionPlanDeterministicContracts(
    normalizeMissionPlan(modelSelectedWithoutConsent, "创建一个多人投票网页并分享链接", {
      founderCommand: "创建一个多人投票网页并分享链接",
      profile: { deployment: { preferredProvider: "vercel_runtime" } },
    }),
    {
      founderCommand: "创建一个多人投票网页并分享链接",
      profile: { deployment: { preferredProvider: "vercel_runtime" } },
    },
  );
  assert("Model cannot silently choose remembered provider", unconfirmedReconciled.deliverables[0].deploymentTarget === "");
  const selectedContext = {
    founderCommand: "创建一个多人投票网页并分享链接",
    profile: { deployment: { preferredProvider: "vercel_runtime" } },
    deploymentDecision: {
      provider: "vercel_runtime",
      explicitlyConfirmed: true,
      confirmedAt: "2026-07-25T10:00:00.000Z",
    },
  };
  const reconciled = reconcileMissionPlanDeterministicContracts(
    normalizeMissionPlan(basePublicAppPlan(), selectedContext.founderCommand, selectedContext),
    selectedContext,
  );
  const configuredVerification = verifyMissionPlan(reconciled, selectedContext, testData(configuredProfile));
  assert("Selected Vercel target is copied into deliverable", reconciled.deliverables[0].deploymentTarget === "vercel_runtime");
  assert("Configured provider clears deployment-choice blocker", !configuredVerification.issues.some((issue) => [
    "DEPLOYMENT_TARGET_SELECTION_REQUIRED",
    "DEPLOYMENT_PROVIDER_CONFIG_REQUIRED",
  ].includes(issue.code)), JSON.stringify(configuredVerification.issues));
}

function runDeploymentPackageCompatibilityCheck() {
  const staticFiles = [
    { file: "index.html", buffer: Buffer.from("<!doctype html><h1>Lamboo vote</h1>") },
    { file: "app.js", buffer: Buffer.from("document.body.dataset.ready='true';") },
  ];
  const staticProfile = deploymentPackageRuntimeProfile(staticFiles);
  assert("Static deployment package is detected", staticProfile.staticOnly === true);
  const workerScript = cloudflareStaticWorkerScript(staticFiles);
  assert("Cloudflare static package becomes an executable Worker", /addEventListener\('fetch'/.test(workerScript));

  const sharedApiFiles = [
    ...staticFiles,
    { file: "api/vote.js", buffer: Buffer.from("await fs.promises.writeFile('votes.json', JSON.stringify(votes));") },
  ];
  const sharedProfile = deploymentPackageRuntimeProfile(sharedApiFiles);
  assert("Shared local-file API is not mistaken for static hosting", !sharedProfile.staticOnly && sharedProfile.localMutableStorage);
  let cloudflareError = null;
  try {
    cloudflareStaticWorkerScript(sharedApiFiles);
  } catch (error) {
    cloudflareError = error;
  }
  assert(
    "Cloudflare static adapter blocks an incompatible shared backend",
    cloudflareError?.code === "CLOUDFLARE_DYNAMIC_APP_ADAPTER_REQUIRED",
    cloudflareError?.message,
  );
}

function runSharedPersistenceCheck() {
  const plan = basePublicAppPlan({
    understanding: "用单个 HTML 和 localStorage 记录员工投票总票数。",
    tasks: basePublicAppPlan().tasks.map((task, index) => index === 0
      ? { ...task, goal: "用 localStorage 保存所有员工的共享投票结果。" }
      : task),
  });
  const verification = verifyMissionPlan(plan, {
    founderCommand: "做一个员工投票网页，大家提交后共享统计结果",
  }, testData({}));
  assert("Browser storage cannot be canonical shared state", verification.issues.some((issue) => issue.code === "PUBLIC_APP_REQUIRES_SHARED_PERSISTENCE"));

  const simplePublicPage = basePublicAppPlan({
    understanding: "创建一个只读公司介绍页，localStorage 仅记住深色模式。",
    tasks: basePublicAppPlan().tasks.map((task, index) => index === 0
      ? {
          ...task,
          goal: "创建只读介绍页，localStorage 仅记住深色模式。",
          acceptanceCriteria: ["页面可阅读，主题偏好仅影响当前设备"],
          acceptanceContract: {
            ...task.acceptanceContract,
            criteria: ["页面可阅读，主题偏好仅影响当前设备"],
          },
          outputContract: {
            ...task.outputContract,
            description: "只读公司介绍页",
            requiredFields: ["content_page", "theme_toggle"],
          },
        }
      : {
          ...task,
          goal: "验收只读页面和主题偏好。",
          acceptanceCriteria: ["页面内容和主题切换正常"],
          acceptanceContract: {
            ...task.acceptanceContract,
            criteria: ["页面内容和主题切换正常"],
          },
          outputContract: {
            ...task.outputContract,
            description: "只读页面验收报告",
            requiredFields: ["tests", "evidence"],
          },
        }),
    deliverables: [{
      ...basePublicAppPlan().deliverables[0],
      title: "公司介绍页",
      ownerVisibleResult: "访客可打开只读公司介绍页。",
    }],
  });
  const simpleVerification = verifyMissionPlan(simplePublicPage, {
    founderCommand: "创建一个只读公司介绍页",
  }, testData({}));
  assert("Browser preferences on a non-collection page are not falsely blocked", !simpleVerification.issues.some((issue) => issue.code === "PUBLIC_APP_REQUIRES_SHARED_PERSISTENCE"));
}

function runWecomAndDeadlineVerifierCheck() {
  const publicApp = basePublicAppPlan();
  const wecomPlan = {
    ...publicApp,
    deliverables: [
      ...publicApp.deliverables,
      {
        id: "group-send",
        type: "notification",
        title: "发送到企业微信群",
        ownerVisibleResult: "把公网链接真实发送到老板指定的企业微信群。",
        channel: "notification",
        recipient: "",
        producerWorkPackageId: "build-app",
        sourceType: "founder_input",
        status: "planned",
      },
    ],
  };
  const verification = verifyMissionPlan(wecomPlan, {
    founderCommand: "把这个投票链接发到公司微信群",
  }, testData({}));
  assert("Missing WeCom connector is reported precisely", verification.issues.some((issue) => issue.code === "WECOM_GROUP_CONNECTOR_REQUIRED"));
  assert("WeCom webhook does not require a separate email-style recipient", !verification.issues.some((issue) => issue.code === "MISSING_RECIPIENT"), JSON.stringify(verification.issues));

  const noNotificationVerification = verifyMissionPlan(publicApp, {
    founderCommand: "把这个投票链接发到公司微信群",
  }, testData({}));
  assert("Real group send requires its own delivery contract", noNotificationVerification.issues.some((issue) => issue.code === "WECOM_GROUP_DELIVERY_CONTRACT_REQUIRED"));

  const deadlineVerification = verifyMissionPlan({
    missionTitle: "截止时间检查",
    missionType: "owner_reply",
    understanding: "今天18:00的投票已经过期。",
    ceoReply: "今天18:00的投票已经截止。",
    tasks: [],
    deliverables: [{
      type: "owner_reply",
      title: "时间答复",
      ownerVisibleResult: "投票已过期",
      channel: "workspace",
    }],
  }, {
    founderCommand: "今天18:00截止",
    runtimeClock: { localTime: "17:20", localDateTime: "2026-07-25 17:20:00" },
  }, testData({}));
  assert("Future same-day deadline cannot be called expired", deadlineVerification.issues.some((issue) => issue.code === "DEADLINE_STATE_MISMATCH"));
}

async function runRealWecomPayloadCheck() {
  const data = testData({
    notifications: {
      enabled: true,
      provider: "wecom",
      webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test",
    },
  });
  data.missions.push({
    id: "mission-wecom-check",
    missionPlan: {
      requiredTools: ["courier_notifications"],
      tasks: [{
        id: "send-wecom-message",
        accessPolicy: {
          allowedToolIds: ["courier_notifications"],
          deniedToolIds: [],
          requiredPermissions: [],
          dataClassifications: [],
        },
      }],
    },
  });
  const originalFetch = global.fetch;
  let captured = null;
  global.fetch = async (url, options = {}) => {
    captured = { url: String(url), options };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ errcode: 0, errmsg: "ok" }),
    };
  };
  try {
    const result = await executeSkillCapability(data, "courier_notifications", {
      missionId: "mission-wecom-check",
      workPackageId: "send-wecom-message",
      body: "今晚吃什么？请打开 https://example.com/vote",
      approved: true,
    }, { mode: "real" });
    const payload = JSON.parse(captured.options.body);
    assert("WeCom adapter uses the official group-robot text envelope", payload.msgtype === "text" && payload.text?.content.includes("https://example.com/vote"), captured.options.body);
    assert("WeCom send is recorded as completed", result.toolRun.status === "completed", result.toolRun.error);
    assert("WeCom group webhook itself identifies the target group", !("recipient" in payload));
  } finally {
    global.fetch = originalFetch;
  }
}

async function main() {
  runGroupedClarificationCheck();
  runDeploymentChoiceCheck();
  runDeploymentPackageCompatibilityCheck();
  runSharedPersistenceCheck();
  runWecomAndDeadlineVerifierCheck();
  await runRealWecomPayloadCheck();
  console.log("Deployment and interactive contract check passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
