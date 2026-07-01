const {
  planCeoMission,
} = require("../server");

function assert(name, condition, detail = "") {
  if (!condition) {
    throw new Error(`${name}${detail ? `: ${detail}` : ""}`);
  }
}

function stageSet(plan = {}) {
  return new Set((plan.tasks || []).map((task) => String(task.stageKey || "").toLowerCase()).filter(Boolean));
}

function deliverableText(plan = {}) {
  return (plan.deliverables || []).map((item) => [
    item.type,
    item.title,
    item.ownerVisibleResult,
    item.channel,
    item.recipient,
    item.sourceType,
    item.watchRule,
  ].filter(Boolean).join(" ")).join("\n");
}

function baseData() {
  return {
    profile: {
      ownerName: "老板",
      email: {
        enabled: true,
        username: "owner@example.com",
        smtpHost: "smtp.example.com",
        smtpPort: 465,
        smtpPassword: "configured-for-smoke",
      },
      deployment: {
        ready: false,
      },
    },
    missions: [],
    tickets: [],
    workflowRuns: [],
    evaluations: [],
    knowledgeDocuments: [],
    dataSources: [],
  };
}

function pdfContextMission() {
  return {
    id: "mission_pdf_context",
    title: "生日快乐歌词 PDF",
    founderInput: "生成生日快乐歌词 PDF 并发送给 langwang2537@gmail.com",
    missionPlan: {
      missionTitle: "生日快乐歌词 PDF",
      missionType: "document_delivery",
      deliverables: [{ type: "pdf", recipient: "langwang2537@gmail.com" }],
    },
    codeArtifact: {
      document: {
        pdfFileName: "birthday.pdf",
        pdfPath: "E:\\agent-output\\mission_pdf_context\\birthday.pdf",
        recipients: ["langwang2537@gmail.com"],
      },
    },
    csArtifact: {
      emailDelivery: {
        status: "completed",
        recipients: ["langwang2537@gmail.com"],
      },
    },
  };
}

async function runCase(name, prompt, data, context, check) {
  console.log(JSON.stringify({ running: name }));
  const result = await planCeoMission(prompt, context, context.currentMission ? "follow_up" : "new", data);
  const plan = result.missionPlan || {};
  check(plan, result);
  return {
    name,
    missionType: plan.missionType,
    title: plan.missionTitle,
    shouldCreateNewMission: plan.shouldCreateNewMission,
    verification: plan.verification?.status || "",
    stages: [...stageSet(plan)],
    deliverables: (plan.deliverables || []).map((item) => item.type),
    blockers: plan.blockingConfig || [],
    reply: plan.ceoReply || "",
  };
}

async function main() {
  if (process.env.RUN_LIVE_MISSION_PLAN_SMOKE !== "1") {
    console.log(JSON.stringify({
      skipped: true,
      reason: "Set RUN_LIVE_MISSION_PLAN_SMOKE=1 to call the configured CEO model.",
      requiredEnv: ["DEEPSEEK_API_KEY"],
    }, null, 2));
    return;
  }
  const data = baseData();
  const currentMission = pdfContextMission();
  data.missions.push(currentMission);
  const selectedCase = String(process.env.SMOKE_CASE || process.argv.find((arg) => arg.startsWith("--case="))?.slice("--case=".length) || "").trim();

  const definitions = [
    {
      name: "new-app-inside-pdf-context",
      prompt: "我想弄一个公司抽奖大转盘，内容有1到50元奖金红包，总共50个元素",
      context: { currentMission: { id: currentMission.id } },
      check: (plan) => {
        const stages = stageSet(plan);
        const text = `${plan.missionType} ${deliverableText(plan)}`;
        assert("New app request creates a new mission", plan.shouldCreateNewMission === true);
        assert("New app request is not kept as document delivery", !/document_delivery|pdf/.test(text));
        assert("New app request has app/tool deliverable", /app|mini_app|web_app|website|tool/.test(text));
        assert("New app request includes Design Agent", stages.has("design"));
        assert("New app request includes Code Agent", stages.has("code"));
        assert("New app request includes QA Agent", stages.has("qa"));
      },
    },
    {
      name: "reuse-previous-recipient",
      prompt: "把刚刚那个 PDF 再发给刚刚那个邮箱",
      context: { currentMission: { id: currentMission.id } },
      check: (plan) => {
        const stages = stageSet(plan);
        const text = `${plan.missionType} ${deliverableText(plan)} ${(plan.contextUsed?.recipients || []).join(" ")}`;
        assert("Previous-recipient request should follow up current mission", plan.shouldCreateNewMission === false);
        assert("Previous-recipient request includes previous mailbox", /langwang2537@gmail\.com/.test(text));
        assert("Previous-recipient request includes Craft/CS for sending", stages.has("cs"));
        assert("Previous-recipient request is not a new app", !/app_build|web_app|mini_app/.test(text));
      },
    },
    {
      name: "douyin-watch-missing-source",
      prompt: "每天早上8点监控我抖音后台的商户数据，重点看退款率异常、新增差评、线索未跟进、成交下降，最多给我5条，生成一屏清单。",
      context: {},
      check: (plan) => {
        const stages = stageSet(plan);
        const text = `${plan.missionType} ${deliverableText(plan)} ${(plan.blockingConfig || []).join(" ")}`;
        assert("Douyin watch has watch deliverable", /watch|monitor|recurring/.test(text));
        assert("Douyin watch does not generate app deliverable", !/web_app|mini_app|website|tool/.test(text));
        assert("Douyin watch includes Craft/CS", stages.has("cs"));
        assert("Douyin watch includes QA", stages.has("qa"));
        assert("Douyin watch is blocked by missing source", plan.verification?.status === "blocked");
      },
    },
  ];
  const runnableCases = selectedCase
    ? definitions.filter((item) => item.name === selectedCase)
    : definitions;
  assert("Selected smoke case exists", runnableCases.length > 0, selectedCase);
  const cases = [];
  for (const definition of runnableCases) {
    cases.push(await runCase(
      definition.name,
      definition.prompt,
      data,
      definition.context,
      definition.check,
    ));
  }

  console.log(JSON.stringify({ passed: true, cases }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
