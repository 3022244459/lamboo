const assert = require("assert");
const {
  buildWorkPackageGraph,
  evaluateWorkPackageReadiness,
} = require("../packages/work-package-runtime");
const {
  rankRolesForWorkPackage,
  staffMissionPlan,
} = require("../packages/organization-runtime");

function task(id, stageKey, requiredCapabilities, dependsOn = []) {
  return {
    id,
    ...(stageKey ? { stageKey } : {}),
    executionProtocol: "universal-agent.v1",
    goal: `Produce ${id}`,
    requiredCapabilities,
    inputs: [],
    expectedOutput: `${id} artifact`,
    acceptanceCriteria: [`${id} is complete and evidence-backed`],
    dependsOn,
    reason: "Capability contract requires this work package.",
  };
}

const deliveryGraph = buildWorkPackageGraph({
  id: "plan_delivery",
  executionBudget: { maxTokens: 12000, maxCostCny: 12 },
  tasks: [
    task("research", "code", ["web_research", "evidence_synthesis"]),
    task("experience", "design", ["user_experience"], ["research"]),
    task("implementation", "code", ["frontend_development"], ["experience"]),
    task("acceptance", "qa", ["artifact_validation"], ["implementation"]),
  ],
}, { generatedAt: "2026-07-12T00:00:00.000Z" });

assert.strictEqual(deliveryGraph.version, "work-package-graph.v3");
assert.strictEqual(deliveryGraph.validation.status, "ready", "valid work packages should form an executable graph");
assert.deepStrictEqual(deliveryGraph.topologicalOrder, ["research", "experience", "implementation", "acceptance"]);
assert.deepStrictEqual(deliveryGraph.layers, [["research"], ["experience"], ["implementation"], ["acceptance"]]);
assert(deliveryGraph.nodes.every((node) => node.outputContract.description && node.acceptanceContract.criteria.length), "every package needs output and acceptance contracts");
assert(deliveryGraph.nodes.every((node) => node.executionProtocol === "universal-agent.v1"), "every package must use the universal execution protocol");

const carrierFreeGraph = buildWorkPackageGraph({
  tasks: [
    task("collect", "", ["web_research"]),
    task("verify", "", ["artifact_validation"], ["collect"]),
  ],
});
assert.strictEqual(carrierFreeGraph.validation.status, "ready", "stageKey-free work packages must be executable");
assert(carrierFreeGraph.nodes.every((node) => !node.stageKey && node.executionProtocol === "universal-agent.v1"));

const legacyStageDependency = buildWorkPackageGraph({
  tasks: [
    task("design_one", "design", ["interaction_design"]),
    task("code_one", "code", ["frontend_development"], ["design"]),
  ],
});
assert.deepStrictEqual(legacyStageDependency.nodes[1].dependsOn, ["design_one"], "legacy stage dependencies should resolve to prior package ids");

const cyclicGraph = buildWorkPackageGraph({
  tasks: [
    task("a", "code", ["backend_development"], ["b"]),
    task("b", "qa", ["artifact_validation"], ["a"]),
  ],
});
assert.strictEqual(cyclicGraph.validation.status, "invalid");
assert(cyclicGraph.validation.blocking.some((entry) => entry.code === "WORK_PACKAGE_DEPENDENCY_CYCLE"));

const duplicateGraph = buildWorkPackageGraph({ tasks: [task("same", "design", []), task("same", "code", [])] });
assert(duplicateGraph.validation.blocking.some((entry) => entry.code === "WORK_PACKAGE_DUPLICATE_ID"));

const readiness = evaluateWorkPackageReadiness(deliveryGraph, [
  { taskId: "research", status: "done" },
  { taskId: "experience", status: "queued" },
]);
assert.strictEqual(readiness.find((entry) => entry.workPackageId === "experience").ready, true);
assert.deepStrictEqual(readiness.find((entry) => entry.workPackageId === "implementation").blockedBy, ["experience"]);

const staffed = staffMissionPlan({
  id: "plan_staffed",
  tasks: deliveryGraph.nodes.map((node) => ({
    ...node,
    expectedOutput: node.outputContract.description,
    acceptanceCriteria: node.acceptanceContract.criteria,
  })),
});
assert.strictEqual(staffed.planVersion, "mission-plan.v2");
assert.strictEqual(staffed.staffing.version, "staffing.v2");
assert.strictEqual(staffed.staffing.status, "staffed");
assert.deepStrictEqual(
  staffed.tasks.map((item) => item.roleId),
  ["research_analyst", "ux_designer", "frontend_engineer", "quality_engineer"],
  "capability contracts should select specialists without reading task prose",
);
assert(staffed.staffing.decisions.every((decision) => decision.candidates.length && decision.explanation.length), "every assignment must be auditable");

const visualPackage = buildWorkPackageGraph({ tasks: [task("visual", "design", ["visual_design"])] }).nodes[0];
const visualRanking = rankRolesForWorkPackage(visualPackage, {
  organizationRuns: [{ employeeId: "employee_visual_designer", status: "running" }],
  strictConcurrency: true,
});
assert.strictEqual(visualRanking.find((entry) => entry.decision.eligible).template.id, "motion_designer", "availability should move work to another qualified specialist");
assert(visualRanking.find((entry) => entry.template.id === "visual_designer").decision.rejectedBy.some((reason) => reason.includes("concurrency limit")));

const permissionPlan = staffMissionPlan({
  tasks: [{
    ...task("notify", "cs", ["content_operations"]),
    departmentId: "operations",
    accessPolicy: { requiredPermissions: ["notification:send"] },
  }],
});
assert.strictEqual(permissionPlan.tasks[0].roleId, "content_operator", "staffing should enforce the role access policy");

const blockedPlan = staffMissionPlan({
  tasks: [{
    ...task("forbidden", "code", ["frontend_development"]),
    departmentId: "engineering",
    staffingConstraintMode: "strict",
    accessPolicy: { requiredPermissions: ["notification:send"] },
  }],
}, { enforceRolePermissions: true });
assert.strictEqual(blockedPlan.staffing.status, "blocked");
assert.strictEqual(blockedPlan.staffing.blocked[0].workPackageId, "forbidden");

const defaultBlockedPlan = staffMissionPlan({
  tasks: [{
    ...task("default_forbidden", "code", ["frontend_development"]),
    accessPolicy: { requiredPermissions: ["permission_that_no_role_has"] },
  }],
});
assert.strictEqual(defaultBlockedPlan.staffing.status, "blocked", "role permissions must be fail-closed without an opt-in flag");

const toolPolicyConflict = buildWorkPackageGraph({
  tasks: [{
    ...task("conflicting_tools", "code", ["backend_development"]),
    accessPolicy: { allowedToolIds: ["document_office"], deniedToolIds: ["document-office"] },
  }],
});
assert(toolPolicyConflict.validation.blocking.some((entry) => entry.code === "WORK_PACKAGE_TOOL_POLICY_CONFLICT"));

const budgetGraph = buildWorkPackageGraph({
  tasks: [{
    ...task("over_budget", "code", ["backend_development"]),
    budget: { estimatedTokens: 5000, maxTokens: 1000 },
  }],
});
assert(budgetGraph.validation.blocking.some((entry) => entry.code === "WORK_PACKAGE_TOKEN_BUDGET_EXCEEDED"));

const {
  buildClientState,
  missionPlanToWorkOrders,
} = require("../server");
const compatibilityOrders = missionPlanToWorkOrders(staffed);
assert(compatibilityOrders.length >= 3, "migration execution carriers should remain available");
assert.strictEqual(
  compatibilityOrders.reduce((count, order) => count + order.workPackages.length, 0),
  staffed.workPackageGraph.nodes.length,
  "compatibility carriers must retain every independent work package",
);
assert(compatibilityOrders.every((order) => order.workPackageGraphVersion === "work-package-graph.v3"));

const clientState = buildClientState({
  missions: [{
    id: "mission_work_package_state",
    title: "Work package state",
    status: "queued",
    missionPlan: staffed,
  }],
  organizationRuns: [],
  agentRuns: [],
  profile: {},
  customerService: { emptyWorkspace: true },
});
assert.strictEqual(clientState.organizationRuns.length, staffed.tasks.length);
assert(clientState.organizationRuns.every((run) => run.workPackageGraphVersion === "work-package-graph.v3"));
assert(clientState.organizationRuns.every((run) => run.outputContract?.description && run.acceptanceContract?.criteria?.length));
assert(clientState.organizationRuns.every((run) => run.staffingDecision?.candidates?.length), "persisted runs must explain why an employee was selected");
assert(clientState.organizationRuns.some((run) => run.readiness === "dependency_blocked"), "DAG dependencies must be visible in runtime state");

console.log("work package and staffing regression checks passed");
