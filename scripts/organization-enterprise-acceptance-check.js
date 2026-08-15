const assert = require("assert");
const {
  buildOrganizationBlueprint,
  staffMissionPlan,
} = require("../packages/organization-runtime");
const {
  buildWorkPackageGraph,
  executeWorkPackageGraph,
} = require("../packages/work-package-runtime");
const {
  buildCeoContextMemory,
  compactCeoContextForModel,
} = require("../server");

function packageTask(id, options = {}) {
  return {
    id,
    goal: options.goal || `Complete ${id}`,
    expectedOutput: options.expectedOutput || `${id} accepted output`,
    acceptanceCriteria: options.acceptanceCriteria || [`${id} is complete and verifiable`],
    roleId: options.roleId || "",
    departmentId: options.departmentId || "",
    requiredCapabilities: options.requiredCapabilities || [],
    staffingConstraintMode: options.staffingConstraintMode || "preferred",
    budget: options.budget || { estimatedTokens: 1200 },
  };
}

function backendDirectory(accountId) {
  const base = buildOrganizationBlueprint({ accountId });
  const template = base.roster.find((employee) => employee.roleId === "backend_engineer");
  return {
    ...base,
    accountId,
    roster: [
      { ...template, id: `${accountId}_backend_alpha`, displayName: `${accountId} Alpha`, concurrencyLimit: 1 },
      { ...template, id: `${accountId}_backend_beta`, displayName: `${accountId} Beta`, concurrencyLimit: 2 },
    ],
  };
}

function strictBackendTask(id) {
  return packageTask(id, {
    departmentId: "engineering",
    roleId: "backend_engineer",
    requiredCapabilities: ["backend_development", "api_development"],
    staffingConstraintMode: "strict",
  });
}

function assertCapacity(assignments, directory) {
  const employees = new Map(directory.roster.map((employee) => [employee.id, employee]));
  const counts = new Map();
  for (const assignment of assignments) {
    counts.set(assignment.agentInstanceId, (counts.get(assignment.agentInstanceId) || 0) + 1);
  }
  for (const [employeeId, count] of counts) {
    assert(count <= Number(employees.get(employeeId)?.concurrencyLimit || 1), `${employeeId} exceeded its staffing capacity`);
  }
}

function runDynamicPoolCheck() {
  const directory = backendDirectory("tenant_a");
  const plan = staffMissionPlan({
    id: "pool_capacity",
    tasks: [1, 2, 3, 4].map((index) => strictBackendTask(`backend_${index}`)),
  }, { directory, strictConcurrency: true });
  assert.strictEqual(plan.staffing.assignments.length, 3, "pool must assign only the three available backend slots");
  assert.strictEqual(plan.staffing.blocked.length, 1, "the fourth package must be blocked instead of overbooking an employee");
  assertCapacity(plan.staffing.assignments, directory);

  const loaded = staffMissionPlan({
    id: "pool_existing_load",
    tasks: [1, 2, 3].map((index) => strictBackendTask(`loaded_${index}`)),
  }, {
    directory,
    strictConcurrency: true,
    organizationRuns: [{ missionId: "another_mission", employeeId: "tenant_a_backend_alpha", status: "running" }],
  });
  assert.strictEqual(loaded.staffing.assignments.length, 2, "existing work must consume an employee slot");
  assert(loaded.staffing.assignments.every((item) => item.agentInstanceId === "tenant_a_backend_beta"));
  assertCapacity(loaded.staffing.assignments, directory);

  const serialTasks = [1, 2, 3, 4].map((index) => ({
    ...strictBackendTask(`serial_${index}`),
    dependsOn: index === 1 ? [] : [`serial_${index - 1}`],
  }));
  const serial = staffMissionPlan({ id: "pool_serial_reuse", tasks: serialTasks }, { directory, strictConcurrency: true });
  assert.strictEqual(serial.staffing.assignments.length, 4, "one employee slot may be reused across sequential DAG layers");
  assert.strictEqual(serial.staffing.blocked.length, 0, "sequential packages must not be treated as simultaneous load");
  return {
    assignments: plan.staffing.assignments.length,
    blocked: plan.staffing.blocked.length,
    serialAssignments: serial.staffing.assignments.length,
  };
}

function runTenantIsolationCheck() {
  const tenantA = backendDirectory("tenant_a");
  const tenantB = backendDirectory("tenant_b");
  const taskPlan = { id: "tenant_plan", tasks: [strictBackendTask("isolated_backend")] };
  const staffedA = staffMissionPlan(taskPlan, { directory: tenantA, strictConcurrency: true });
  const staffedB = staffMissionPlan(taskPlan, { directory: tenantB, strictConcurrency: true });
  assert(staffedA.staffing.assignments.every((item) => item.agentInstanceId.startsWith("tenant_a_")));
  assert(staffedB.staffing.assignments.every((item) => item.agentInstanceId.startsWith("tenant_b_")));
  assert.notStrictEqual(staffedA.staffing.assignments[0].agentInstanceId, staffedB.staffing.assignments[0].agentInstanceId);
  return { tenantA: staffedA.staffing.assignments[0].agentInstanceId, tenantB: staffedB.staffing.assignments[0].agentInstanceId };
}

function runBudgetCheck() {
  const rejected = buildWorkPackageGraph({
    id: "cost_rejected",
    provider: "deepseek",
    executionBudget: { maxTokens: 200000, maxCostCny: 0.5 },
    tasks: [packageTask("expensive", { budget: { estimatedTokens: 100000, maxTokens: 150000, maxCostCny: 0.5 } })],
  });
  assert.strictEqual(rejected.validation.status, "invalid");
  assert(rejected.validation.blocking.some((issue) => issue.code === "WORK_PACKAGE_COST_BUDGET_EXCEEDED"));
  assert(rejected.validation.blocking.some((issue) => issue.code === "MISSION_COST_BUDGET_EXCEEDED"));

  const accepted = buildWorkPackageGraph({
    id: "cost_accepted",
    provider: "deepseek",
    executionBudget: { maxTokens: 60000, maxCostCny: 1 },
    tasks: [1, 2, 3].map((index) => packageTask(`budget_${index}`, { budget: { estimatedTokens: 10000 } })),
  });
  assert.strictEqual(accepted.validation.status, "ready");
  assert.strictEqual(accepted.budget.estimatedTokens, 30000);
  assert.strictEqual(accepted.budget.estimatedCostCny, 0.24);
  return accepted.budget;
}

function runModelContextCheck() {
  const data = {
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
  const complete = buildCeoContextMemory("测试企业交付任务", null, data, "new", {});
  const projected = compactCeoContextForModel(complete);
  const completeBytes = Buffer.byteLength(JSON.stringify(complete));
  const projectedBytes = Buffer.byteLength(JSON.stringify(projected));
  assert(projectedBytes < completeBytes * 0.7, "model projection must remove redundant control-plane data");
  assert(projected.organization.roles.length >= 15, "dynamic role pool must remain visible to the CEO planner");
  assert(Array.isArray(projected.runtimeToolProjection), "the compiler must expose an explicit task-relevant tool projection");
  assert.strictEqual(projected.runtimeToolProjection.length, 0, "a generic request without a capability contract must not expose every runtime tool");
  assert(projected.contextEnvelope?.digest, "the four-layer context envelope must be auditable");
  assert(projected.accountControl.subscription.plan, "subscription constraints must survive model projection");
  return { completeBytes, projectedBytes };
}

async function runExecutionCheck() {
  const graph = buildWorkPackageGraph({
    id: "parallel_execution",
    tasks: [1, 2, 3, 4].map((index) => packageTask(`parallel_${index}`)),
  });
  const assignments = [
    { workPackageId: "parallel_1", agentInstanceId: "employee_a" },
    { workPackageId: "parallel_2", agentInstanceId: "employee_b" },
    { workPackageId: "parallel_3", agentInstanceId: "employee_a" },
    { workPackageId: "parallel_4", agentInstanceId: "employee_c" },
  ];
  let active = 0;
  let peak = 0;
  const activeEmployees = new Set();
  let employeeCollision = false;
  const result = await executeWorkPackageGraph({
    graph,
    assignments,
    maxConcurrency: 3,
    executePackage: async ({ node, assignment }) => {
      active += 1;
      peak = Math.max(peak, active);
      if (activeEmployees.has(assignment.agentInstanceId)) employeeCollision = true;
      activeEmployees.add(assignment.agentInstanceId);
      await new Promise((resolve) => setTimeout(resolve, 12));
      activeEmployees.delete(assignment.agentInstanceId);
      active -= 1;
      return { id: `artifact_${node.id}`, tokenUsage: node.budget.estimatedTokens };
    },
    acceptPackage: async () => ({ passed: true, status: "accepted", failed: [] }),
  });
  assert.strictEqual(result.passed, true);
  assert.strictEqual(peak, 3, "three independent employees should use the configured parallel capacity");
  assert.strictEqual(employeeCollision, false, "one employee must never execute two packages simultaneously");
  return { peak, completed: result.completed.length };
}

(async () => {
  const pool = runDynamicPoolCheck();
  const tenants = runTenantIsolationCheck();
  const budget = runBudgetCheck();
  const modelContext = runModelContextCheck();
  const execution = await runExecutionCheck();
  console.log(JSON.stringify({ status: "passed", pool, tenants, budget, modelContext, execution }, null, 2));
})().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
