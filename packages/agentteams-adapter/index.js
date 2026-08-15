const {
  normalizeOrganizationDirectory,
  staffMissionPlan,
} = require("../organization-runtime");
const {
  HICLAW_RUNTIME_REF,
  buildHiClawTaskHandoff,
  buildHiClawTeamResource,
  runtimeLock,
} = require("./hiclaw-protocol");
const {
  applyHiClawExecutionBundle,
  preflightHiClawRuntime,
  sendHiClawLeaderMessage,
  syncHiClawEvents,
  transportConfigStatus,
} = require("./hiclaw-transport");

const AGENTTEAMS_ADAPTER_VERSION = "agentteams-adapter.v1";
const AGENTTEAMS_BUNDLE_VERSION = "agentteams-execution-bundle.v1";
const AGENTTEAMS_PROJECTION_VERSION = "agentteams-declarative-projection.v1";
const AGENT_IDENTITY_VERSION = "lamboo-agent-identity.v1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function unique(values = []) {
  return [...new Set((Array.isArray(values) ? values : [values])
    .map((value) => String(value || "").trim())
    .filter(Boolean))];
}

function canonicalMissionContextRef(value = "", missionId = "") {
  const ref = String(value || "").trim();
  if (!ref) return "";
  if (/^founder_input(?:\(available\))?$/i.test(ref)) {
    return missionId ? `request://${missionId}` : "request://founder-input";
  }
  return ref;
}

function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function issue(code, message, target, blocking = true) {
  return { code, message, target, blocking };
}

function buildAgentIdentityCatalog(organization = {}) {
  const directory = normalizeOrganizationDirectory(organization);
  const roleById = new Map(directory.roleTemplates.map((role) => [role.id, role]));
  const agents = directory.roster.map((employee) => {
    const role = roleById.get(employee.roleId) || {};
    return {
      version: AGENT_IDENTITY_VERSION,
      id: employee.id,
      roleId: employee.roleId,
      displayName: employee.displayName,
      title: employee.title,
      departmentId: employee.departmentId,
      mode: employee.roleId === "ceo" ? "manager" : "worker",
      status: employee.status,
      executionProtocol: role.executionProtocol || employee.executionProtocol || "universal-agent.v1",
      specialization: role.specialization || employee.specialization || employee.roleId,
      capabilities: unique(role.capabilities),
      accessScopes: unique(role.accessScopes),
      modelCapabilities: unique(role.modelCapabilities),
      concurrencyLimit: Math.max(1, Number(employee.concurrencyLimit || role.concurrencyLimit || 1)),
      tracePolicy: {
        required: true,
        inputRecording: "references_only",
        outputEvidenceRequired: true,
        decisionRecordingRequired: true,
      },
    };
  });
  const issues = [];
  const ids = new Set();
  for (const agent of agents) {
    if (ids.has(agent.id)) issues.push(issue("AGENT_IDENTITY_DUPLICATE_ID", `Agent Identity ${agent.id} is duplicated.`, agent.id));
    ids.add(agent.id);
    if (!agent.roleId || !roleById.has(agent.roleId)) {
      issues.push(issue("AGENT_IDENTITY_ROLE_REQUIRED", `Agent Identity ${agent.id} has no registered organization role.`, agent.id));
    }
    if (!agent.capabilities.length && agent.roleId !== "ceo") {
      issues.push(issue("AGENT_IDENTITY_CAPABILITIES_REQUIRED", `Agent Identity ${agent.id} has no declared capability.`, agent.id));
    }
  }
  const managers = agents.filter((agent) => agent.mode === "manager");
  if (managers.length !== 1) {
    issues.push(issue("AGENT_IDENTITY_MANAGER_COUNT_INVALID", `Exactly one CEO manager is required; found ${managers.length}.`, "organization.roster"));
  }
  return {
    version: "lamboo-agent-identity-catalog.v1",
    organizationId: directory.id,
    organizationVersion: directory.version,
    status: issues.length ? "invalid" : "ready",
    agents,
    issues,
  };
}

function normalizeApprovalPolicy(sourceTask = {}, workPackage = {}) {
  const raw = objectValue(sourceTask.approvalPolicy || sourceTask.approval_policy);
  const permissions = Array.isArray(workPackage.accessPolicy?.requiredPermissions)
    ? workPackage.accessPolicy.requiredPermissions
    : [];
  const required = raw.required === true || permissions.some((permission) => permission.requiresTwoFactor === true);
  const approved = required && (raw.approved === true || String(raw.status || "").toLowerCase() === "approved");
  return {
    required,
    state: !required ? "not_required" : approved ? "approved" : "pending",
    approverType: String(raw.approverType || raw.approver_type || (required ? "human_coordinator" : "")).trim(),
    reason: String(raw.reason || "").trim(),
    riskLevel: String(raw.riskLevel || raw.risk_level || (required ? "high" : "normal")).trim().toLowerCase(),
    permissionIds: unique(permissions.map((permission) => permission.id)),
    approvalRecordRef: String(raw.approvalRecordRef || raw.approval_record_ref || "").trim(),
  };
}

function buildRuntimeReadiness(config = {}) {
  return transportConfigStatus(config);
}

function buildAgentTeamsExecutionBundle(missionPlan = {}, options = {}) {
  const generatedAt = options.generatedAt || new Date().toISOString();
  const organization = options.organization || {};
  const identityCatalog = buildAgentIdentityCatalog(organization);
  const agentById = new Map(identityCatalog.agents.map((agent) => [agent.id, agent]));
  const staffedPlan = staffMissionPlan(missionPlan, {
    ...(options.staffingOptions || {}),
    organizationDirectory: organization,
    generatedAt,
  });
  const graph = staffedPlan.workPackageGraph;
  const missionId = String(options.missionId || staffedPlan.id || missionPlan.id || "").trim();
  const traceId = String(options.traceId || `trace_${missionId || "unassigned"}`).trim();
  const sharedContextRefs = unique(options.contextRefs)
    .map((value) => canonicalMissionContextRef(value, missionId))
    .filter(Boolean);
  const sourceTasks = Array.isArray(missionPlan.tasks) ? missionPlan.tasks : [];
  const sourceById = new Map(sourceTasks.map((task, index) => [String(task.id || `work_package_${index + 1}`), task]));
  const assignmentByPackage = new Map((staffedPlan.staffing?.assignments || [])
    .map((assignment) => [assignment.workPackageId, assignment]));
  const mappingIssues = [...identityCatalog.issues];

  if (!missionId) mappingIssues.push(issue("AGENTTEAMS_MISSION_ID_REQUIRED", "MissionPlan needs a stable id before AgentTeams projection.", "missionPlan.id"));
  if (graph.validation.status !== "ready") {
    mappingIssues.push(...graph.validation.blocking.map((entry) => issue(`AGENTTEAMS_${entry.code}`, entry.message, entry.target)));
  }
  for (const blocked of staffedPlan.staffing?.blocked || []) {
    mappingIssues.push(issue(
      "AGENTTEAMS_STAFFING_BLOCKED",
      blocked.blockedReason || `No registered employee can execute ${blocked.workPackageId}.`,
      blocked.workPackageId,
    ));
  }

  const tasks = (graph.nodes || []).map((workPackage) => {
    const sourceTask = sourceById.get(workPackage.sourceTaskId) || {};
    const assignment = assignmentByPackage.get(workPackage.id) || {};
    const assignedAgent = agentById.get(assignment.agentInstanceId) || null;
    if (!assignedAgent) {
      mappingIssues.push(issue(
        "AGENTTEAMS_ASSIGNED_AGENT_REQUIRED",
        `Work package ${workPackage.id} has no staffed Agent Identity.`,
        workPackage.id,
      ));
    }
    const approval = normalizeApprovalPolicy(sourceTask, workPackage);
    const declaredInputRefs = unique(workPackage.inputs)
      .map((value) => canonicalMissionContextRef(value, missionId))
      .filter(Boolean);
    const inputRefs = unique([
      ...declaredInputRefs,
      ...(!declaredInputRefs.length && !workPackage.dependsOn.length ? sharedContextRefs : []),
    ]);
    return {
      id: workPackage.id,
      missionId,
      sourceTaskId: workPackage.sourceTaskId,
      goal: workPackage.goal,
      executionProtocol: workPackage.executionProtocol,
      assignedAgentId: assignedAgent?.id || "",
      assignedRoleId: assignment.roleId || workPackage.roleId || "",
      assignedDepartmentId: assignment.departmentId || workPackage.departmentId || "",
      dependsOn: clone(workPackage.dependsOn),
      initialState: workPackage.dependsOn.length
        ? "dependency_blocked"
        : approval.required && approval.state !== "approved"
          ? "approval_blocked"
          : "ready",
      requiredCapabilities: clone(workPackage.requiredCapabilities),
      inputRefs,
      outputContract: clone(workPackage.outputContract),
      acceptanceContract: clone(workPackage.acceptanceContract),
      accessPolicy: clone(workPackage.accessPolicy),
      budget: clone(workPackage.budget),
      modelRequirements: clone(workPackage.modelRequirements),
      executionProfile: clone(sourceTask.executionProfile || null),
      approval,
      reworkPolicy: {
        onAcceptanceFailure: "return_to_assigned_agent",
        maxAttempts: workPackage.acceptanceContract.maxReworkAttempts,
        explicitTargetTaskIds: unique(sourceTask.reworkTargets || sourceTask.rework_targets),
      },
      trace: {
        traceId,
        spanId: `${traceId}_${workPackage.id}`,
        parentSpanIds: workPackage.dependsOn.map((dependencyId) => `${traceId}_${dependencyId}`),
        evidenceRequired: clone(workPackage.acceptanceContract.evidenceRequired),
      },
    };
  });

  const manager = identityCatalog.agents.find((agent) => agent.mode === "manager") || null;
  const selectedAgentIds = unique([manager?.id, ...tasks.map((task) => task.assignedAgentId)]);
  const selectedAgents = identityCatalog.agents.filter((agent) => selectedAgentIds.includes(agent.id));
  const team = {
    id: `team_${missionId || "unassigned"}`,
    name: String(options.teamName || staffedPlan.title || missionPlan.title || "Lamboo Mission Team").trim(),
    managerAgentId: manager?.id || "",
    memberAgentIds: selectedAgentIds,
    formationMode: "dynamic_from_mission_plan",
    availableAgentCount: identityCatalog.agents.length,
    selectedAgentCount: selectedAgents.length,
    taskCount: tasks.length,
  };
  const projectionDraft = {
    missionId,
    traceId,
    identityCatalog,
    team,
    selectedAgents,
    tasks,
  };
  const hiclaw = buildHiClawTeamResource(projectionDraft, options.hiclaw || {});
  hiclaw.taskHandoff = buildHiClawTaskHandoff(projectionDraft, hiclaw);
  if (hiclaw.validation.status !== "ready") {
    mappingIssues.push(...hiclaw.validation.issues.map((entry) => issue(
      entry.code,
      `HiClaw Team projection is invalid at ${entry.target}.`,
      entry.target,
    )));
  }
  const blocking = mappingIssues.filter((entry) => entry.blocking !== false);
  const runtime = buildRuntimeReadiness(options.runtimeConfig || {});
  const validationStatus = blocking.length ? "invalid" : "ready";
  const status = validationStatus !== "ready"
    ? "invalid"
    : runtime.status === "ready"
      ? "ready_to_dispatch"
      : runtime.status;
  const projection = {
    version: AGENTTEAMS_PROJECTION_VERSION,
    state: "desired_state",
    provider: "AgentTeams",
    engine: "HiClaw",
    metadata: {
      missionId,
      traceId,
      generatedAt,
      sourcePlanVersion: staffedPlan.planVersion,
      sourceGraphVersion: graph.version,
      sourceStaffingVersion: staffedPlan.staffing?.version || "",
    },
    resources: {
      team,
      agents: clone(selectedAgents),
      tasks: clone(tasks),
      sharedContext: {
        namespace: `mission/${missionId || "unassigned"}`,
        policy: "references_only",
        refs: sharedContextRefs,
        writeAuditRequired: true,
      },
    },
    hiclaw,
    runtimeStatus: runtime.status,
    applyStatus: "not_applied",
  };

  return {
    version: AGENTTEAMS_BUNDLE_VERSION,
    adapterVersion: AGENTTEAMS_ADAPTER_VERSION,
    status,
    missionId,
    traceId,
    generatedAt,
    source: {
      missionPlanVersion: staffedPlan.planVersion,
      workPackageGraphVersion: graph.version,
      staffingVersion: staffedPlan.staffing?.version || "",
    },
    identityCatalog,
    team,
    selectedAgents,
    tasks,
    runtime,
    validation: { status: validationStatus, issues: mappingIssues, blocking },
    executionSummary: {
      topologicalOrder: clone(graph.topologicalOrder),
      layers: clone(graph.layers),
      approvalRequiredTaskIds: tasks.filter((task) => task.approval.required).map((task) => task.id),
      approvalBlockedTaskIds: tasks.filter((task) => task.approval.required && task.approval.state !== "approved").map((task) => task.id),
      estimatedTokens: graph.budget.estimatedTokens,
      estimatedCostCny: graph.budget.estimatedCostCny,
    },
    projection,
  };
}

function buildAgentTeamsDispatchEnvelope(bundle = {}, runtimeConfig = {}) {
  const runtime = buildRuntimeReadiness(runtimeConfig);
  if (bundle.validation?.status !== "ready") {
    return {
      status: "blocked",
      code: "AGENTTEAMS_BUNDLE_INVALID",
      runtime,
      request: null,
    };
  }
  if (runtime.status !== "ready") {
    return {
      status: "needs_config",
      code: "AGENTTEAMS_RUNTIME_CONFIGURATION_REQUIRED",
      runtime,
      request: null,
    };
  }
  return {
    status: "ready",
    code: "AGENTTEAMS_DISPATCH_READY",
    runtime,
    request: {
      method: "HICLAW_CONTROLLER_AND_MATRIX_APPLY",
      controllerUrl: runtime.controllerUrl,
      matrixUrl: runtime.matrixUrl,
      runtimeRef: runtime.runtimeRef,
      operations: [
        {
          method: "GET",
          path: `/api/v1/teams/${bundle.projection?.hiclaw?.resource?.metadata?.name || ""}`,
          purpose: "detect_create_or_update",
        },
        {
          method: "POST_OR_PUT",
          path: "/api/v1/teams",
          purpose: "apply_hiclaw_team_resource",
          body: clone(bundle.projection?.hiclaw?.resource || null),
        },
        {
          method: "PUT",
          path: "/_matrix/client/v3/rooms/{leaderRoomId}/send/m.room.message/{transactionId}",
          purpose: "dispatch_mission_dag_to_team_leader",
          transactionId: bundle.projection?.hiclaw?.taskHandoff?.transactionId || "",
        },
      ],
      credentialRef: "runtime_config_only",
    },
  };
}

function normalizeAgentTeamsStatus(value = "") {
  const status = String(value || "").trim().toLowerCase();
  if (["created", "planned", "pending", "queued", "assigned", "dispatched"].includes(status)) return "queued";
  if (["running", "executing", "in_progress", "processing"].includes(status)) return "running";
  if (["waiting_approval", "approval_required", "human_approval_required"].includes(status)) return "approval_required";
  if (["qa_failed", "rework", "rework_required", "retrying"].includes(status)) return "rework_required";
  if (["completed", "done", "passed", "success", "succeeded"].includes(status)) return "completed";
  if (["failed", "blocked", "rejected", "cancelled", "canceled"].includes(status)) return "blocked";
  return "unknown";
}

function normalizeAgentTeamsEvent(raw = {}) {
  const event = objectValue(raw);
  const missionId = String(event.missionId || event.mission_id || "").trim();
  const workPackageId = String(event.workPackageId || event.work_package_id || event.taskId || event.task_id || "").trim();
  const traceId = String(event.traceId || event.trace_id || "").trim();
  const status = normalizeAgentTeamsStatus(event.status || event.state || event.type);
  const evidenceRefs = unique(event.evidenceRefs || event.evidence_refs || event.artifactRefs || event.artifact_refs);
  const issues = [];
  if (!missionId) issues.push(issue("AGENTTEAMS_EVENT_MISSION_ID_REQUIRED", "Runtime event needs missionId.", "event.missionId"));
  if (!workPackageId) issues.push(issue("AGENTTEAMS_EVENT_WORK_PACKAGE_ID_REQUIRED", "Runtime event needs workPackageId.", "event.workPackageId"));
  if (!traceId) issues.push(issue("AGENTTEAMS_EVENT_TRACE_ID_REQUIRED", "Runtime event needs traceId.", "event.traceId"));
  if (status === "unknown") issues.push(issue("AGENTTEAMS_EVENT_STATUS_UNKNOWN", "Runtime event status is not recognized.", "event.status"));
  if (status === "completed" && !evidenceRefs.length) {
    issues.push(issue("AGENTTEAMS_COMPLETION_EVIDENCE_REQUIRED", "A completed runtime event needs evidence references.", "event.evidenceRefs"));
  }
  return {
    version: "agentteams-runtime-event.v1",
    missionId,
    workPackageId,
    traceId,
    spanId: String(event.spanId || event.span_id || `${traceId}_${workPackageId}`).trim(),
    externalRunId: String(event.externalRunId || event.external_run_id || event.runId || event.run_id || "").trim(),
    status,
    attempt: Math.max(1, Number.parseInt(event.attempt, 10) || 1),
    evidenceRefs,
    approvalRecordRef: String(event.approvalRecordRef || event.approval_record_ref || "").trim(),
    error: event.error ? clone(event.error) : null,
    occurredAt: String(event.occurredAt || event.occurred_at || new Date().toISOString()).trim(),
    validation: { status: issues.length ? "invalid" : "ready", issues },
  };
}

module.exports = {
  AGENT_IDENTITY_VERSION,
  AGENTTEAMS_ADAPTER_VERSION,
  AGENTTEAMS_BUNDLE_VERSION,
  AGENTTEAMS_PROJECTION_VERSION,
  HICLAW_RUNTIME_REF,
  applyHiClawExecutionBundle,
  buildAgentIdentityCatalog,
  buildAgentTeamsDispatchEnvelope,
  buildAgentTeamsExecutionBundle,
  buildRuntimeReadiness,
  normalizeAgentTeamsEvent,
  normalizeAgentTeamsStatus,
  preflightHiClawRuntime,
  sendHiClawLeaderMessage,
  runtimeLock,
  syncHiClawEvents,
};
