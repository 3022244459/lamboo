const assert = require("assert");
const { planCeoMission } = require("../server");

const enabled = process.env.RUN_ORGANIZATION_LIVE_SMOKE === "1";
const limit = Math.max(1, Number(process.env.ORGANIZATION_LIVE_SMOKE_LIMIT || 3));
const selectedCaseId = String(process.env.ORGANIZATION_LIVE_SMOKE_CASE || "").trim();

const cases = [
  {
    id: "product_delivery",
    prompt: "为一款面向中小电商商家的 AI 客服产品完成竞品研究、产品定位、登录后台设计、接口实现、安全审查、上线验收和客户交付方案。",
    expectedDepartments: ["planning", "design", "engineering", "quality", "customer_success"],
  },
  {
    id: "growth_operation",
    prompt: "为新上线的 SaaS 产品制定一个月的内容运营、增长实验、转化漏斗监控和每周老板复盘机制，并明确每项工作的负责人和验收指标。",
    expectedDepartments: ["planning", "operations", "quality"],
  },
  {
    id: "customer_success",
    prompt: "设计一套企业客户上线后的培训、问题反馈、续费风险识别、服务交付和改进闭环，并产出可执行的工作计划。",
    expectedDepartments: ["planning", "customer_success", "quality"],
  },
];

function emptyWorkspace() {
  return {
    missions: [],
    agentRuns: [],
    organizationRuns: [],
    modelGateway: { calls: [] },
    profile: {},
    dataSources: [],
    documentSources: [],
    knowledgeDocuments: [],
    toolRuns: [],
    deployments: [],
    watchMissions: [],
    watchRuns: [],
    inboxItems: [],
    attachments: [],
    customerService: { emptyWorkspace: true },
  };
}

async function main() {
  if (!enabled) {
    console.log("organization live staffing smoke skipped; set RUN_ORGANIZATION_LIVE_SMOKE=1 to run it");
    return;
  }
  const results = [];
  const selectedCases = selectedCaseId ? cases.filter((item) => item.id === selectedCaseId) : cases.slice(0, limit);
  assert(selectedCases.length, `unknown organization live smoke case: ${selectedCaseId}`);
  for (const testCase of selectedCases) {
    const result = await planCeoMission(testCase.prompt, {}, "new", emptyWorkspace());
    const tasks = result.missionPlan?.tasks || [];
    const graph = result.missionPlan?.workPackageGraph || null;
    const staffing = result.missionPlan?.staffing || null;
    const departments = [...new Set(tasks.map((task) => task.departmentId).filter(Boolean))];
    const roles = [...new Set(tasks.map((task) => task.roleId).filter(Boolean))];
    console.log(JSON.stringify({
      id: testCase.id,
      missionType: result.missionPlan?.missionType,
      verification: result.verification?.status,
      verificationIssues: (result.verification?.issues || []).map((issue) => ({
        code: issue.code,
        severity: issue.severity,
        target: issue.target,
        message: issue.message,
      })),
      ceoReply: result.missionPlan?.ceoReply,
      taskCount: tasks.length,
      graphStatus: graph?.validation?.status,
      graphLayers: graph?.layers?.length || 0,
      staffingStatus: staffing?.status,
      staffingBlocked: staffing?.blocked || [],
      departments,
      roles,
      tasks: tasks.map((task) => ({
        id: task.id,
        departmentId: task.departmentId,
        roleId: task.roleId,
        executionProtocol: task.executionProtocol,
        requiredCapabilities: task.requiredCapabilities,
      })),
      deliverables: (result.missionPlan?.deliverables || []).map((deliverable) => ({
        id: deliverable.id,
        type: deliverable.type,
        outputFormat: deliverable.outputFormat,
        producerWorkPackageId: deliverable.producerWorkPackageId,
      })),
    }, null, 2));
    assert(tasks.length, `${testCase.id}: CEO must create staffed work packages`);
    assert(tasks.every((task) => task.departmentId && task.roleId && task.executionProtocol === "universal-agent.v1"), `${testCase.id}: every task needs department, role and the universal execution protocol`);
    assert.strictEqual(graph?.validation?.status, "ready", `${testCase.id}: work package DAG must be valid`);
    assert.strictEqual(graph?.topologicalOrder?.length, tasks.length, `${testCase.id}: every task must appear in the DAG`);
    assert(graph.nodes.every((node) => node.outputContract?.description && node.acceptanceContract?.criteria?.length), `${testCase.id}: every package needs output and acceptance contracts`);
    assert.strictEqual(staffing?.assignments?.length, tasks.length, `${testCase.id}: every work package needs an auditable assignment`);
    assert(staffing.decisions.every((decision) => decision.candidates?.length && decision.explanation?.length), `${testCase.id}: every assignment needs ranked candidates and an explanation`);
    for (const departmentId of testCase.expectedDepartments) {
      assert(departments.includes(departmentId), `${testCase.id}: expected ${departmentId}, received ${departments.join(", ")}`);
    }
    results.push({
      id: testCase.id,
      verification: result.verification?.status || "unknown",
      taskCount: tasks.length,
      graphStatus: graph.validation.status,
      graphLayers: graph.layers.length,
      staffingStatus: staffing.status,
      departments,
      roles,
    });
  }
  console.log(JSON.stringify({ status: "passed", results }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
