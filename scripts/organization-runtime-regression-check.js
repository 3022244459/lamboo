const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  buildOrganizationBlueprint,
  buildOrganizationRuntimeState,
  organizationContextForModel,
  selectRoleForTask,
  staffMissionPlan,
} = require("../packages/organization-runtime");

const organization = buildOrganizationBlueprint();
assert.strictEqual(organization.version, "organization.v3");
assert.strictEqual(organization.departments.length, 7, "default company should expose seven departments");
assert(organization.roleTemplates.length >= 18, "default company should expose a realistic specialist roster");
assert.strictEqual(organization.roster.length, organization.roleTemplates.length, "every role template needs a visible employee instance");
assert.strictEqual(new Set(organization.roster.map((item) => item.id)).size, organization.roster.length, "employee ids must be unique");
assert(organization.roster.every((item) => item.avatar?.animationSet && item.avatar.states.includes("working")), "every employee needs an animation contract");
assert.strictEqual(new Set(organization.roster.map((item) => item.avatar?.variant)).size, organization.roster.length, "every employee needs a distinct visual variant");

const context = organizationContextForModel();
assert(context.roles.every((item) => item.departmentId && item.executionProtocol === "universal-agent.v1" && item.specialization && item.capabilities.length), "CEO context must expose carrier-free staffing constraints");

const researchRole = selectRoleForTask({
  executionProtocol: "universal-agent.v1",
  requiredCapabilities: ["web_research", "evidence_synthesis"],
  goal: "arbitrary text that must not drive routing",
});
assert.strictEqual(researchRole.id, "research_analyst", "capability contract should select the research specialist");

const motionRole = selectRoleForTask({
  executionProtocol: "universal-agent.v1",
  departmentId: "design",
  requiredCapabilities: ["motion_design"],
  goal: "unrelated wording",
});
assert.strictEqual(motionRole.id, "motion_designer", "department and capability contract should select motion design");

const explicitRole = selectRoleForTask({
  executionProtocol: "universal-agent.v1",
  departmentId: "engineering",
  roleId: "backend_engineer",
  requiredCapabilities: ["api_development"],
});
assert.strictEqual(explicitRole.id, "backend_engineer", "explicit registered role should be preserved");

const legacyPlan = staffMissionPlan({
  id: "plan_legacy",
  tasks: [
    { id: "t1", stageKey: "design", worker: "Design Agent", goal: "Plan", status: "planned" },
    { id: "t2", stageKey: "code", worker: "Code Agent", goal: "Build", status: "planned" },
    { id: "t3", stageKey: "qa", worker: "QA Agent", goal: "Verify", status: "planned" },
    { id: "t4", stageKey: "cs", worker: "CS Agent", goal: "Deliver", status: "planned" },
  ],
});
assert.strictEqual(legacyPlan.staffing.assignments.length, 4, "legacy four-stage plans should receive compatibility staffing");
assert.deepStrictEqual(
  legacyPlan.staffing.assignments.map((item) => item.legacyStageKey),
  ["design", "code", "qa", "cs"],
  "staffing must not change the compatibility execution order",
);
assert(legacyPlan.staffing.assignments.every((item) => item.executionProtocol === "universal-agent.v1"), "legacy plans must execute through the universal protocol");
assert(legacyPlan.tasks.every((task) => task.departmentId && task.roleId && task.assignedAgentId), "staffed tasks need owner identity and department boundaries");

const specialistPlan = staffMissionPlan({
  id: "plan_specialists",
  tasks: [
    {
      id: "research",
      stageKey: "code",
      departmentId: "planning",
      roleId: "research_analyst",
      requiredCapabilities: ["web_research"],
      goal: "Collect evidence",
    },
    {
      id: "accept",
      stageKey: "qa",
      departmentId: "quality",
      roleId: "release_manager",
      requiredCapabilities: ["delivery_acceptance"],
      goal: "Gate release",
    },
  ],
});
assert.deepStrictEqual(specialistPlan.staffing.activeDepartmentIds, ["planning", "quality"]);
assert.strictEqual(specialistPlan.tasks[0].assignedAgentName, "Atlas");
assert.strictEqual(specialistPlan.tasks[1].assignedAgentName, "Gate");

const runtime = buildOrganizationRuntimeState({
  missions: [{
    id: "mission_runtime",
    status: "running",
    updatedAt: "2026-07-12T10:00:00.000Z",
    missionPlan: {
      id: "plan_runtime",
      tasks: [
        {
          id: "research",
          stageKey: "code",
          departmentId: "planning",
          roleId: "research_analyst",
          requiredCapabilities: ["web_research"],
          goal: "Collect verified evidence",
          status: "done",
        },
        {
          id: "accept",
          stageKey: "qa",
          departmentId: "quality",
          roleId: "release_manager",
          requiredCapabilities: ["delivery_acceptance"],
          goal: "Verify the delivery",
          dependsOn: ["research"],
          status: "running",
        },
      ],
    },
  }],
  agentRuns: [
    { id: "run_research", missionId: "mission_runtime", stageKey: "code", status: "done", updatedAt: "2026-07-12T09:59:00.000Z" },
    { id: "run_accept", missionId: "mission_runtime", stageKey: "qa", status: "running", updatedAt: "2026-07-12T10:00:00.000Z" },
  ],
});
assert.strictEqual(runtime.runtime.activeMissionId, "mission_runtime", "runtime must select the active mission only");
assert.strictEqual(runtime.runtime.employeeStates.employee_research_analyst.status, "done");
assert.strictEqual(runtime.runtime.employeeStates.employee_release_manager.status, "reviewing");
assert.strictEqual(runtime.runtime.handoffs.length, 1, "completed cross-department dependencies should create a handoff event");
assert.strictEqual(runtime.runtime.handoffs[0].fromDepartmentId, "planning");
assert.strictEqual(runtime.runtime.handoffs[0].toDepartmentId, "quality");
assert(runtime.runtime.events.every((event) => event.missionId === "mission_runtime"), "organization events must remain scoped to the active workspace mission");

const completedMissionWithStaleRun = buildOrganizationRuntimeState({
  missions: [{
    id: "mission_completed_stale_run",
    status: "auto_completed",
    updatedAt: "2026-07-12T10:10:00.000Z",
    missionPlan: {
      tasks: [{ id: "stale_task", stageKey: "code", roleId: "backend_engineer", departmentId: "engineering", goal: "Already finished" }],
    },
  }],
  agentRuns: [{ id: "stale_run", missionId: "mission_completed_stale_run", stageKey: "code", status: "running" }],
});
assert.strictEqual(completedMissionWithStaleRun.runtime.activeMissionId, "", "stale runs must not reactivate a completed mission");
assert.strictEqual(completedMissionWithStaleRun.runtime.employeeStates.employee_ceo.status, "online", "CEO returns online after mission completion");
assert(Object.entries(completedMissionWithStaleRun.runtime.employeeStates).every(([employeeId, state]) => employeeId === "employee_ceo" || state.status === "idle"), "all workers return to desks after mission completion");
assert.strictEqual(completedMissionWithStaleRun.runtime.events.length, 0, "inactive missions must not replay stale movement events");

const waitingMissionWithStaleRun = buildOrganizationRuntimeState({
  missions: [{
    id: "mission_waiting_owner",
    status: "waiting_input",
    updatedAt: "2026-07-12T10:20:00.000Z",
    followUps: [{
      missionPlan: {
        requiresUserInput: true,
        missingInformation: ["请确认退款方案"],
        verification: { status: "blocked" },
        tasks: [{ id: "waiting_task", stageKey: "code", roleId: "backend_engineer", departmentId: "engineering" }],
      },
    }],
  }],
  agentRuns: [{ id: "waiting_stale_run", missionId: "mission_waiting_owner", stageKey: "code", status: "queued" }],
});
assert.strictEqual(waitingMissionWithStaleRun.runtime.activeMissionId, "", "owner-input missions must stop employee activity even when stale runs remain queued");
assert(Object.entries(waitingMissionWithStaleRun.runtime.employeeStates).every(([employeeId, state]) => employeeId === "employee_ceo" || state.status === "idle"), "waiting-input workers must return to their desks");

const parallelSpecialists = buildOrganizationRuntimeState({
  missions: [{
    id: "mission_parallel",
    status: "running",
    updatedAt: "2026-07-12T11:00:00.000Z",
    missionPlan: {
      tasks: [
        { id: "backend", stageKey: "code", departmentId: "engineering", roleId: "backend_engineer", goal: "Build API" },
        { id: "frontend", stageKey: "code", departmentId: "engineering", roleId: "frontend_engineer", goal: "Build UI" },
      ],
    },
  }],
  agentRuns: [{ id: "stage_code", missionId: "mission_parallel", stageKey: "code", status: "running" }],
  organizationRuns: [
    { id: "org_backend", missionId: "mission_parallel", taskId: "backend", stageKey: "code", status: "running", updatedAt: "2026-07-12T11:00:00.000Z" },
    { id: "org_frontend", missionId: "mission_parallel", taskId: "frontend", stageKey: "code", status: "queued", updatedAt: "2026-07-12T10:59:00.000Z" },
  ],
});
assert.strictEqual(parallelSpecialists.runtime.employeeStates.employee_backend_engineer.status, "working");
assert.strictEqual(parallelSpecialists.runtime.employeeStates.employee_frontend_engineer.status, "thinking");
assert.strictEqual(parallelSpecialists.runtime.events.length, 2, "specialist work units should own organization events when available");

const dynamicDirectory = buildOrganizationBlueprint();
dynamicDirectory.accountId = "acct_dynamic";
dynamicDirectory.roster = dynamicDirectory.roster
  .filter((employee) => employee.roleId !== "backend_engineer")
  .concat([
    {
      ...organization.roster.find((employee) => employee.roleId === "backend_engineer"),
      id: "employee_backend_alpha",
      displayName: "Backend Alpha",
      concurrencyLimit: 1,
    },
    {
      ...organization.roster.find((employee) => employee.roleId === "backend_engineer"),
      id: "employee_backend_beta",
      displayName: "Backend Beta",
      concurrencyLimit: 1,
    },
  ]);
const dynamicPlan = staffMissionPlan({
  id: "plan_dynamic_pool",
  tasks: [{
    id: "backend_task",
    executionProtocol: "universal-agent.v1",
    roleId: "backend_engineer",
    requiredCapabilities: ["backend_development", "api_development"],
  }],
}, {
  directory: dynamicDirectory,
  organizationRuns: [{ employeeId: "employee_backend_alpha", status: "running" }],
});
assert.strictEqual(dynamicPlan.staffing.assignments[0].agentInstanceId, "employee_backend_beta", "dynamic pool must choose the idle employee instead of deriving one employee from the role id");
assert.strictEqual(dynamicPlan.staffing.assignments[0].agentName, "Backend Beta");
dynamicDirectory.roster.find((employee) => employee.id === "employee_backend_beta").enabled = false;
const disabledEmployeePlan = staffMissionPlan({
  id: "plan_disabled_employee",
  tasks: [{ id: "backend_task", roleId: "backend_engineer", requiredCapabilities: ["backend_development"] }],
}, { directory: dynamicDirectory });
assert.strictEqual(disabledEmployeePlan.staffing.assignments[0].agentInstanceId, "employee_backend_alpha", "disabled employees must never enter the candidate pool");

const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
const appSource = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
assert(serverSource.includes('eventAccountId !== channelAccountId'), "SSE updates must be filtered by workspace account id");
assert(serverSource.includes('publishOrganizationRuntimeUpdate("__legacy_root__"'), "legacy root events must never share the guest channel");
assert(serverSource.includes('"/api/organization/events"'), "organization runtime must expose a realtime event endpoint");
assert(serverSource.includes("organizationRuns"), "each staffed MissionPlan task needs an independent specialist run record");
assert(serverSource.includes("setOrganizationWorkUnitsStageStatus"), "compatibility engine lifecycle must update specialist work units");
assert(appSource.includes('new EventSource("/api/organization/events")'), "the office must subscribe to authoritative organization events");
assert(appSource.includes('runtime?.employeeStates?.[employee.id]'), "the office must prefer server-owned employee state");
assert(
  appSource.includes("const status = officeAgentStatus(mission, employee, assignment);"),
  "employee cards and the inspector must share the Mission-aware status resolver",
);
assert(
  appSource.includes('background-position:0 0 !important; background-size:600% 100% !important;'),
  "non-cycling blocked and done activity sheets must display one complete frame instead of two half frames",
);

const {
  buildClientState,
  ensureOrganizationWorkUnitsForMission,
  setOrganizationWorkUnitsStageStatus,
} = require("../server");
const clientState = buildClientState({
  missions: [{
    id: "mission_client_units",
    title: "Specialist unit projection",
    status: "queued",
    missionPlan: {
      tasks: [
        { id: "api", stageKey: "code", departmentId: "engineering", roleId: "backend_engineer", goal: "Build API" },
        { id: "ui", stageKey: "code", departmentId: "engineering", roleId: "frontend_engineer", goal: "Build UI" },
      ],
    },
  }],
  agentRuns: [],
  profile: {},
  customerService: { emptyWorkspace: true },
});
assert.strictEqual(clientState.organizationRuns.length, 2, "normalization should create one specialist run per staffed task");
assert.strictEqual(new Set(clientState.organizationRuns.map((unit) => unit.taskId)).size, 2, "same-stage specialists must not collapse into one work unit");

const lifecycleData = { organizationRuns: [] };
const lifecycleMission = clientState.missions.find((mission) => mission.id === "mission_client_units");
ensureOrganizationWorkUnitsForMission(lifecycleData, lifecycleMission);
setOrganizationWorkUnitsStageStatus(lifecycleData, lifecycleMission, "code", "running");
assert(lifecycleData.organizationRuns.every((unit) => unit.status === "running" && unit.startedAt), "compatibility stage start should activate every owned specialist unit");
setOrganizationWorkUnitsStageStatus(lifecycleData, lifecycleMission, "code", "done", {
  artifact: { id: "artifact_code", title: "Implementation", summary: "API and UI delivered" },
});
assert(lifecycleData.organizationRuns.every((unit) => unit.status === "done" && unit.artifactId === "artifact_code"), "stage completion should close every specialist unit with artifact evidence");

console.log("organization runtime regression checks passed");
