const crypto = require("crypto");
const runtimeLock = require("./hiclaw-runtime-lock.json");

const HICLAW_RUNTIME_REF = `${runtimeLock.version}@${runtimeLock.commit}`;
const HICLAW_MCPORTER_CONFIG_PATH = "/root/hiclaw-fs/agents/$HICLAW_WORKER_NAME/mcporter-servers.json";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function unique(values = []) {
  return [...new Set((Array.isArray(values) ? values : [values])
    .map((value) => String(value || "").trim())
    .filter(Boolean))];
}

function stableHash(value, length = 10) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex").slice(0, length);
}

function dnsLabel(value, fallback = "lamboo", maxLength = 63) {
  const normalized = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  const base = normalized || fallback;
  return base.slice(0, maxLength).replace(/-+$/g, "") || fallback;
}

function runtimeAgentName(missionId, agent = {}) {
  const missionKey = stableHash(missionId, 8);
  const role = dnsLabel(agent.roleId || agent.specialization || "worker", "worker", 32);
  return dnsLabel(`lb-${missionKey}-${role}-${stableHash(agent.id, 6)}`);
}

function identityText(agent = {}, bundle = {}) {
  return [
    `- Name: ${agent.displayName || agent.id}`,
    `- Lamboo Agent ID: ${agent.id}`,
    `- Organization Role: ${agent.title || agent.roleId}`,
    `- Role ID: ${agent.roleId}`,
    `- Department: ${agent.departmentId}`,
    `- Specialization: ${agent.specialization}`,
    `- Capabilities: ${unique(agent.capabilities).join(", ")}`,
    `- Mission ID: ${bundle.missionId}`,
    `- Trace ID: ${bundle.traceId}`,
  ].join("\n");
}

function workerRules(agent = {}, assignedTasks = [], bundle = {}) {
  const taskIds = assignedTasks.map((task) => task.id);
  const taskScopes = assignedTasks.map((task) => ({
    missionId: bundle.missionId,
    workPackageId: task.id,
    lambooAgentId: agent.id,
    requiredCapabilities: unique(task.requiredCapabilities),
    inputRefs: clone(task.inputRefs),
  }));
  return [
    "## Lamboo execution contract",
    `- This runtime Worker represents the registered Lamboo role ${agent.roleId}.`,
    `- Only execute assigned work packages: ${taskIds.join(", ") || "none"}.`,
    `- Preserve Mission ID ${bundle.missionId} and Trace ID ${bundle.traceId} in every progress report.`,
    "- Respect declared dependencies, approval gates, access policy, budget, output contract, and acceptance criteria.",
    "- Never execute a task whose approval state is pending or whose dependencies are incomplete.",
    `- For every declared tool-backed capability, first read the built-in mcporter skill, then discover \`lamboo-skill-runtime\` from the Team CRD file with \`mcporter --config ${HICLAW_MCPORTER_CONFIG_PATH} list lamboo-skill-runtime --schema\`, and call \`lamboo_list_mission_skills\` with the exact mission/work-package/Agent scope below.`,
    "- Execute an allowed capability through `lamboo_execute_mission_skill`; pass the declared inputRefs in the Skill input and preserve the returned toolRunId/evidenceRefs. Do not search the container filesystem for Lamboo attachment or document-source IDs.",
    "- The Skill listing returns only this work package's authorized inputRefs and resolved context. Use that scoped context; do not search shared storage for missing founder or customer facts.",
    "- If requiredCapabilities is non-empty but the returned Skill list is empty, this is a blocker. Do not interpret an empty list as permission to finish locally.",
    "- Copy the exact toolRunId returned by Lamboo. Never invent, rewrite, summarize, or substitute a ToolRun id. A document runtime preflight result is not document evidence; document work must return a parsed document result with traceable citations.",
    "- If the MCP server, declared Skill, input reference, or permission is unavailable, report the exact blocker instead of substituting local or fabricated evidence.",
    "- Never report completion without concrete artifact, tool-run, or external-action evidence.",
    "- On failure, report the exact blocker and evidence; do not replace it with a success narrative.",
    "- Authorized Lamboo Skill scopes for this Worker:",
    "```json",
    JSON.stringify(taskScopes, null, 2),
    "```",
  ].join("\n");
}

function coordinatorRules(bundle = {}) {
  return [
    "## Lamboo MissionPlan coordination contract",
    "- You are the HiClaw Team Leader runtime instance of the registered Lamboo CEO Agent.",
    "- The upstream Lamboo CEO has already produced and verified the MissionPlan DAG.",
    "- Preserve the supplied work-package IDs, dependencies, assignments, approval gates, and acceptance contracts.",
    "- Delegate domain work to the supplied workers; do not execute their work yourself.",
    "- In every Worker assignment, explicitly copy the task's missionId, workPackageId, assignedLambooAgentId, requiredCapabilities, and inputRefs, and instruct the Worker to use the configured `lamboo-skill-runtime` MCP tools for declared capabilities.",
    "- Do not start approval-blocked work until an explicit approval record is present.",
    "- Send structured [LAMBOO_EVENT] progress messages to the Leader Room for audit and state synchronization.",
    `- Mission ID: ${bundle.missionId}; Trace ID: ${bundle.traceId}.`,
  ].join("\n");
}

function roleConfig(agent = {}, options = {}) {
  const byRole = options.byRole && typeof options.byRole === "object" ? options.byRole : {};
  const role = byRole[agent.roleId] && typeof byRole[agent.roleId] === "object" ? byRole[agent.roleId] : {};
  return {
    model: String(role.model || options.model || "").trim(),
    runtime: String(role.runtime || options.workerRuntime || "").trim(),
    image: String(role.image || options.workerImage || "").trim(),
    skills: unique(role.skills || options.skills),
    mcpServers: clone(Array.isArray(role.mcpServers) ? role.mcpServers : Array.isArray(options.mcpServers) ? options.mcpServers : []),
    package: String(role.package || options.package || "").trim(),
  };
}

function withoutEmpty(object = {}) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => {
    if (value === "" || value === null || value === undefined) return false;
    if (Array.isArray(value) && !value.length) return false;
    return true;
  }));
}

function buildHiClawTeamResource(bundle = {}, options = {}) {
  const managerAgentId = bundle.team?.managerAgentId;
  const manager = (bundle.selectedAgents || []).find((agent) => agent.id === managerAgentId)
    || bundle.identityCatalog?.agents?.find((agent) => agent.id === managerAgentId)
    || null;
  const workers = (bundle.selectedAgents || []).filter((agent) => agent.id !== managerAgentId);
  const teamName = dnsLabel(
    options.teamResourceName || `lamboo-${dnsLabel(bundle.missionId, "mission", 32)}-${stableHash(bundle.missionId, 8)}`,
  );
  const humanMembers = (Array.isArray(options.humanMembers) ? options.humanMembers : [])
    .map((member) => withoutEmpty({
      name: dnsLabel(member.name || member.displayName || "coordinator", "coordinator"),
      matrixUserId: String(member.matrixUserId || member.matrix_user_id || "").trim(),
      role: String(member.role || "coordinator").trim(),
    }))
    .filter((member) => member.name && member.matrixUserId);
  const leaderName = dnsLabel(options.leaderName || `lb-${stableHash(bundle.missionId, 8)}-ceo-leader`);
  const runtimeAgentMap = {};
  const workerSpecs = workers.map((agent) => {
    const name = runtimeAgentName(bundle.missionId, agent);
    runtimeAgentMap[agent.id] = {
      lambooAgentId: agent.id,
      roleId: agent.roleId,
      hiclawWorkerName: name,
    };
    const assignedTasks = (bundle.tasks || []).filter((task) => task.assignedAgentId === agent.id);
    const config = roleConfig(agent, options);
    return withoutEmpty({
      name,
      model: config.model,
      runtime: config.runtime,
      image: config.image,
      identity: identityText(agent, bundle),
      agents: workerRules(agent, assignedTasks, bundle),
      skills: config.skills,
      mcpServers: config.mcpServers,
      package: config.package,
      state: "Running",
    });
  });
  runtimeAgentMap[managerAgentId] = {
    lambooAgentId: managerAgentId,
    roleId: manager?.roleId || "ceo",
    hiclawWorkerName: leaderName,
  };
  const leaderConfig = roleConfig(manager || {}, {
    ...options,
    model: options.leaderModel || options.model,
    package: options.leaderPackage || "",
    skills: options.leaderSkills || [],
    mcpServers: options.leaderMcpServers || options.mcpServers || [],
  });
  const resource = {
    apiVersion: runtimeLock.apiVersion,
    kind: "Team",
    metadata: { name: teamName },
    spec: {
      description: `Lamboo dynamic mission team for ${bundle.missionId}; trace ${bundle.traceId}`,
      peerMentions: true,
      ...(options.admin?.name ? { admin: clone(options.admin) } : {}),
      ...(humanMembers.length ? { humanMembers } : {}),
      leader: withoutEmpty({
        name: leaderName,
        model: leaderConfig.model,
        identity: identityText(manager || { id: managerAgentId, roleId: "ceo", displayName: "Lamboo CEO" }, bundle),
        agents: coordinatorRules(bundle),
        package: leaderConfig.package,
        mcpServers: leaderConfig.mcpServers,
        heartbeat: {
          enabled: true,
          every: String(options.heartbeatEvery || "15m"),
        },
        workerIdleTimeout: String(options.workerIdleTimeout || "12h"),
        state: "Running",
      }),
      workers: workerSpecs,
    },
  };
  return {
    version: "hiclaw-team-resource.v1",
    runtimeRef: HICLAW_RUNTIME_REF,
    resource,
    runtimeAgentMap,
    validation: {
      status: manager && workerSpecs.length ? "ready" : "invalid",
      issues: [
        ...(!manager ? [{ code: "HICLAW_TEAM_LEADER_IDENTITY_REQUIRED", target: "team.managerAgentId" }] : []),
        ...(!workerSpecs.length ? [{ code: "HICLAW_TEAM_WORKER_REQUIRED", target: "team.memberAgentIds" }] : []),
      ],
    },
  };
}

function buildHiClawTaskHandoff(bundle = {}, teamProjection = {}) {
  const map = teamProjection.runtimeAgentMap || {};
  const tasks = (bundle.tasks || []).map((task) => ({
    id: task.id,
    goal: task.goal,
    assignedLambooAgentId: task.assignedAgentId,
    assignedRoleId: task.assignedRoleId,
    assignedHiClawWorker: map[task.assignedAgentId]?.hiclawWorkerName || "",
    dependsOn: clone(task.dependsOn),
    requiredCapabilities: clone(task.requiredCapabilities),
    inputRefs: clone(task.inputRefs),
    outputContract: clone(task.outputContract),
    acceptanceContract: clone(task.acceptanceContract),
    accessPolicy: clone(task.accessPolicy),
    budget: clone(task.budget),
    approval: clone(task.approval),
    reworkPolicy: clone(task.reworkPolicy),
    trace: clone(task.trace),
  }));
  const planLines = tasks.map((task) => {
    const dependencies = task.dependsOn.length ? `, depends: ${task.dependsOn.join(", ")}` : "";
    return `- [ ] ${task.id} — ${task.goal} (assigned-worker: ${task.assignedHiClawWorker}${dependencies})`;
  });
  const skillRuntimeProtocol = {
    serverName: "lamboo-skill-runtime",
    discoveryCommand: `mcporter --config ${HICLAW_MCPORTER_CONFIG_PATH} list lamboo-skill-runtime --schema`,
    listTool: "lamboo_list_mission_skills",
    executeTool: "lamboo_execute_mission_skill",
    scopeFields: ["missionId", "workPackageId", "lambooAgentId"],
    evidenceFields: ["toolRunId", "evidenceRefs"],
    inputPolicy: "pass_declared_input_refs",
    fallbackPolicy: "block_without_fabrication",
  };
  const statusProtocol = {
    marker: "[LAMBOO_EVENT]",
    requiredFields: ["missionId", "workPackageId", "traceId", "status"],
    completionRequires: ["evidenceRefs"],
    multipleEventsPerMessageSupported: true,
    evidenceValidation: "same_mission_work_package_completed_lamboo_tool_run",
  };
  const contractRevision = stableHash(JSON.stringify({ tasks, skillRuntimeProtocol, statusProtocol }), 12);
  const contract = {
    version: "lamboo-hiclaw-task-contract.v1",
    contractRevision,
    missionId: bundle.missionId,
    traceId: bundle.traceId,
    teamName: teamProjection.resource?.metadata?.name || "",
    statusProtocol,
    skillRuntimeProtocol,
    tasks,
  };
  const body = [
    `New Lamboo mission [${bundle.missionId}] is ready for execution.`,
    `Trace: ${bundle.traceId}`,
    `Contract revision: ${contractRevision}. This revision supersedes prior handoffs for the same Mission. Reissue every incomplete work package unless it already has valid completion evidence produced under this exact revision.`,
    "The work packages below are already planned and staffed. Preserve their IDs, assignments, dependencies, approval gates, and acceptance contracts.",
    "",
    "## DAG Task Plan",
    ...planLines,
    "",
    "Before each state change, report one message to this Leader Room in the following form:",
    '`[LAMBOO_EVENT] {"missionId":"...","workPackageId":"...","traceId":"...","status":"running|approval_required|rework_required|completed|blocked","evidenceRefs":["..."]}`',
    "A completed event without evidenceRefs is invalid. Do not execute approval-blocked work until an approval record is supplied.",
    "Copy ToolRun evidence IDs exactly from the Lamboo MCP response. A fabricated, missing, cross-Mission, cross-work-package, or preflight-only reference is rejected and automatically returned for rework.",
    "For each task with requiredCapabilities, tell the assigned Worker to discover and call the configured `lamboo-skill-runtime` MCP server. It must list allowed mission Skills first, execute only an allowed Skill with the exact staffed scope, pass the task inputRefs, and retain toolRunId/evidenceRefs. Lamboo attachment/document-source IDs are references, not container file paths.",
    "",
    "## Machine-readable contract",
    "```json",
    JSON.stringify(contract, null, 2),
    "```",
  ].join("\n");
  return {
    version: "hiclaw-task-handoff.v1",
    missionId: bundle.missionId,
    traceId: bundle.traceId,
    teamName: contract.teamName,
    transactionId: `lamboo-${stableHash(`${bundle.missionId}:${bundle.traceId}:${HICLAW_RUNTIME_REF}:${JSON.stringify(contract)}`, 32)}`,
    eventType: "m.room.message",
    body,
    contract,
  };
}

module.exports = {
  HICLAW_RUNTIME_REF,
  buildHiClawTaskHandoff,
  buildHiClawTeamResource,
  dnsLabel,
  runtimeAgentName,
  runtimeLock: clone(runtimeLock),
  stableHash,
};
