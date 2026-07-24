const assert = require("assert");
const { Readable } = require("stream");
const {
  MCP_PROTOCOL_VERSION,
  TOOL_EXECUTE_MISSION_SKILL,
  TOOL_LIST_MISSION_SKILLS,
  handleAgentTeamsMcpMessage,
} = require("../packages/agentteams-adapter/mcp-bridge");
const {
  executeAgentTeamsMissionSkill,
  executeMissionWorkPackages,
  handleAgentTeamsMcpRequest,
  listAgentTeamsMissionSkills,
  resolveAgentTeamsSkillInputReferences,
  resolveWorkPackageExecutionEngine,
  validateAgentTeamsEvidenceRefs,
} = require("../server");

function httpRequest(body, token = "", extraHeaders = {}) {
  const request = Readable.from([JSON.stringify(body)]);
  request.method = "POST";
  request.headers = {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extraHeaders,
  };
  return request;
}

function httpResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      this.headers = headers;
    },
    end(value = "") {
      this.body += value ? String(value) : "";
    },
  };
}

function researchPlan() {
  return {
    id: "mission_agentteams_mcp_research",
    planVersion: "mission-plan.v2",
    missionTitle: "AgentTeams MCP research check",
    verification: { status: "ready", issues: [], blocking: [] },
    requiredTools: ["web_research"],
    tasks: [{
      id: "research_sources",
      executionProtocol: "universal-agent.v1",
      goal: "Collect cited primary sources.",
      requiredCapabilities: ["web_research", "source_analysis"],
      requiredTools: ["web_research"],
      dependsOn: [],
      inputs: ["request://research-brief"],
      outputContract: {
        type: "research_artifact",
        description: "Structured cited research records.",
        artifactRequired: true,
        formats: ["json"],
        requiredFields: ["sources"],
      },
      acceptanceContract: {
        criteria: ["Every claim has a traceable source."],
        evidenceRequired: ["source_records"],
        reviewerCapabilities: ["source_validation"],
        maxReworkAttempts: 1,
      },
    }],
    deliverables: [{
      id: "research_artifact",
      type: "research_artifact",
      title: "Cited research",
      producerWorkPackageId: "research_sources",
    }],
  };
}

function qaEvidencePlan() {
  return {
    id: "mission_agentteams_mcp_qa",
    planVersion: "mission-plan.v2",
    missionTitle: "AgentTeams scoped QA evidence check",
    verification: { status: "ready", issues: [], blocking: [] },
    requiredTools: ["document_office", "artifact_verification"],
    tasks: [{
      id: "source_package",
      executionProtocol: "universal-agent.v1",
      goal: "Produce a concrete source artifact.",
      requiredCapabilities: ["document_office"],
      requiredTools: ["document_office"],
      dependsOn: [],
      inputs: ["document://source"],
      outputContract: { type: "document", artifactRequired: true, formats: ["markdown"] },
      acceptanceContract: { criteria: ["Source evidence exists."], evidenceRequired: ["tool_run"], maxReworkAttempts: 1 },
    }, {
      id: "qa_package",
      executionProtocol: "universal-agent.v1",
      goal: "Validate the source artifact and its evidence.",
      requiredCapabilities: ["acceptance_testing", "artifact_validation"],
      requiredTools: ["artifact_verification"],
      dependsOn: ["source_package"],
      inputs: ["source_package"],
      acceptanceCriteria: ["Upstream evidence is concrete and traceable."],
      outputContract: { type: "qa_report", artifactRequired: true, formats: ["json"] },
      acceptanceContract: { criteria: ["QA has its own ToolRun."], evidenceRequired: ["tool_run"], maxReworkAttempts: 1 },
    }],
    deliverables: [{ id: "source_artifact", type: "markdown", title: "Source artifact", producerWorkPackageId: "source_package" }],
  };
}

async function checkProtocolBridge() {
  const initialized = await handleAgentTeamsMcpMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: MCP_PROTOCOL_VERSION },
  });
  assert.strictEqual(initialized.statusCode, 200);
  assert.strictEqual(initialized.body.result.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.strictEqual(initialized.body.result.capabilities.tools.listChanged, false);

  const listed = await handleAgentTeamsMcpMessage({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
  });
  assert.deepStrictEqual(
    listed.body.result.tools.map((tool) => tool.name),
    [TOOL_LIST_MISSION_SKILLS, TOOL_EXECUTE_MISSION_SKILL],
  );

  const notification = await handleAgentTeamsMcpMessage({
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  assert.strictEqual(notification.statusCode, 202);
  assert.strictEqual(notification.body, null);

  const called = await handleAgentTeamsMcpMessage({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: TOOL_EXECUTE_MISSION_SKILL,
      arguments: {
        missionId: "mission_1",
        workPackageId: "wp_1",
        lambooAgentId: "employee_1",
        skillId: "web_research",
        input: {},
      },
    },
  }, {
    executeMissionSkill: async () => ({
      status: "completed",
      skillId: "web_research",
      toolRunId: "toolrun_1",
      evidenceRefs: ["toolrun://toolrun_1"],
    }),
  });
  assert.strictEqual(called.body.result.isError, false);
  assert.deepStrictEqual(called.body.result.structuredContent.evidenceRefs, ["toolrun://toolrun_1"]);
}

async function checkHttpAuthentication() {
  const previousToken = process.env.LAMBOO_AGENTTEAMS_MCP_TOKEN;
  const previousAccount = process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID;
  process.env.LAMBOO_AGENTTEAMS_MCP_TOKEN = "mcp-regression-secret";
  process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID = "local_account";
  try {
    const message = { jsonrpc: "2.0", id: 10, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } };
    const unauthorized = httpResponse();
    await handleAgentTeamsMcpRequest(httpRequest(message), unauthorized, { missions: [] });
    assert.strictEqual(unauthorized.statusCode, 401);
    assert.strictEqual(JSON.parse(unauthorized.body).error.message, "Unauthorized AgentTeams MCP request.");

    const authorized = httpResponse();
    await handleAgentTeamsMcpRequest(httpRequest(message, "mcp-regression-secret"), authorized, { missions: [] });
    assert.strictEqual(authorized.statusCode, 200);
    assert.strictEqual(JSON.parse(authorized.body).result.protocolVersion, MCP_PROTOCOL_VERSION);
    assert.strictEqual(authorized.headers["Cache-Control"], "no-store");
  } finally {
    if (previousToken === undefined) delete process.env.LAMBOO_AGENTTEAMS_MCP_TOKEN;
    else process.env.LAMBOO_AGENTTEAMS_MCP_TOKEN = previousToken;
    if (previousAccount === undefined) delete process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID;
    else process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID = previousAccount;
  }
}

async function checkMissionExecutionIntegration() {
  assert.strictEqual(resolveWorkPackageExecutionEngine({}), "local");
  assert.strictEqual(resolveWorkPackageExecutionEngine({ executionEngine: "agentteams" }), "agentteams");
  assert.strictEqual(resolveWorkPackageExecutionEngine({ executionEngine: "hiclaw" }), "agentteams");
  const resolvedDocumentInput = resolveAgentTeamsSkillInputReferences({
    documentSources: [{ id: "docsrc_allowed", attachmentId: "file_allowed" }],
    attachments: [{ id: "file_allowed" }],
  }, {
    task: { inputs: ["docsrc_allowed"] },
    projectedTask: { inputRefs: ["docsrc_allowed"] },
  }, {
    inputRefs: ["docsrc_allowed"],
  });
  assert.strictEqual(resolvedDocumentInput.documentSourceId, "docsrc_allowed");
  assert.strictEqual(resolvedDocumentInput.attachmentId, "file_allowed");
  assert.throws(
    () => resolveAgentTeamsSkillInputReferences({}, {
      task: { inputs: ["docsrc_allowed"] },
      projectedTask: { inputRefs: ["docsrc_allowed"] },
    }, { inputRefs: ["docsrc_other"] }),
    (error) => error.code === "LAMBOO_MCP_INPUT_REF_NOT_DECLARED",
  );
  const evidenceData = {
    toolRuns: [{
      id: "tool_valid",
      missionId: "mission_evidence",
      status: "completed",
      input: { payload: { workPackageId: "task_evidence" } },
      output: { result: "document_parsed", citations: [{ sourceId: "docsrc_allowed" }] },
    }, {
      id: "tool_preflight",
      missionId: "mission_evidence",
      status: "completed",
      input: { payload: { workPackageId: "task_evidence" } },
      output: { result: "local_document_runtime_ready", preflightType: "local_runtime" },
    }],
  };
  assert.strictEqual(validateAgentTeamsEvidenceRefs(evidenceData, { id: "mission_evidence" }, {
    workPackageId: "task_evidence",
    evidenceRefs: ["toolrun://tool_valid"],
  }).status, "ready");
  assert.strictEqual(validateAgentTeamsEvidenceRefs(evidenceData, { id: "mission_evidence" }, {
    workPackageId: "task_evidence",
    evidenceRefs: ["toolrun://tool_fabricated"],
  }).status, "invalid");
  const preflightEvidence = validateAgentTeamsEvidenceRefs(evidenceData, { id: "mission_evidence" }, {
    workPackageId: "task_evidence",
    evidenceRefs: ["toolrun://tool_preflight"],
  });
  assert.strictEqual(preflightEvidence.status, "invalid");
  assert.strictEqual(preflightEvidence.results[0].code, "AGENTTEAMS_TOOL_RUN_PREFLIGHT_ONLY");

  const plan = researchPlan();
  const data = {
    profile: { integrations: {} },
    missions: [{
      id: plan.id,
      title: plan.missionTitle,
      goal: "Produce cited research.",
      status: "queued",
      missionPlan: plan,
      createdAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z",
    }],
    organizationRuns: [],
    toolRuns: [],
  };
  const result = await executeMissionWorkPackages(data, 0, {
    executionEngine: "agentteams",
    persistTransitions: false,
    agentTeamsConfig: {
      runtimeConfig: {},
      mcpUrl: "",
      mcpToken: "",
      accountId: "",
    },
  });
  assert.strictEqual(result.agentTeamsExecution.status, "needs_config");
  assert.strictEqual(result.agentTeamsExecution.dispatch.completed, false);
  assert.strictEqual(result.agentTeamsExecution.bundle.identityCatalog.agents.length, 19);
  assert.strictEqual(result.agentTeamsExecution.bundle.tasks[0].assignedRoleId, "research_analyst");
  assert.strictEqual(result.mission.status, "blocked");
  assert.strictEqual(result.execution.engine, "agentteams");
  assert.strictEqual(result.execution.completed, false);

  const projectedTask = result.agentTeamsExecution.bundle.tasks[0];
  const runtimeWorkerName = result.agentTeamsExecution.bundle.projection.hiclaw
    .runtimeAgentMap[projectedTask.assignedAgentId].hiclawWorkerName;
  result.mission.agentTeamsExecution.status = "dispatched";
  data.missions[0] = result.mission;
  const skills = await listAgentTeamsMissionSkills(data, {
    missionId: plan.id,
    workPackageId: "research_sources",
    lambooAgentId: projectedTask.assignedAgentId,
  });
  assert.strictEqual(skills.status, "ready");
  assert(skills.skills.some((skill) => skill.id === "web_research"));
  result.mission.agentTeamsExecution.status = "blocked";
  const recoverableBlockedSkills = await listAgentTeamsMissionSkills(data, {
    missionId: plan.id,
    workPackageId: "research_sources",
    lambooAgentId: projectedTask.assignedAgentId,
  });
  assert.strictEqual(recoverableBlockedSkills.status, "ready", "blocked AgentTeams missions must retain scoped Skill access for recovery");
  result.mission.agentTeamsExecution.status = "dispatched";

  const scopedMessage = {
    jsonrpc: "2.0",
    id: 20,
    method: "tools/call",
    params: {
      name: TOOL_LIST_MISSION_SKILLS,
      arguments: {
        missionId: plan.id,
        workPackageId: "research_sources",
        lambooAgentId: projectedTask.assignedAgentId,
      },
    },
  };
  const workerTokenResponse = httpResponse();
  await handleAgentTeamsMcpRequest(httpRequest(scopedMessage, "dynamic-worker-token"), workerTokenResponse, data, {
    accountId: "local_account",
    trustHiClawTokens: true,
    controllerUrl: "http://hiclaw-controller.test:8090",
    fetchImpl: async (url) => {
      const pathname = new URL(url).pathname;
      if (pathname.includes("/api/v1/workers/")) return { status: 200, ok: true };
      if (pathname.includes("/api/v1/teams/")) return { status: 403, ok: false };
      return { status: 404, ok: false };
    },
  });
  assert.strictEqual(workerTokenResponse.statusCode, 200);
  assert.strictEqual(JSON.parse(workerTokenResponse.body).result.isError, false);

  const gatewayWorkerResponse = httpResponse();
  await handleAgentTeamsMcpRequest(
    httpRequest(scopedMessage, "worker-gateway-key", {
      "x-mse-consumer": `worker-${runtimeWorkerName}`,
      "x-lamboo-backend-token": "gateway-upstream-secret",
    }),
    gatewayWorkerResponse,
    data,
    {
      accountId: "local_account",
      staticToken: "gateway-upstream-secret",
      requireGatewayConsumer: true,
    },
  );
  assert.strictEqual(gatewayWorkerResponse.statusCode, 200);
  assert.strictEqual(JSON.parse(gatewayWorkerResponse.body).result.isError, false);

  const spoofedGatewayResponse = httpResponse();
  await handleAgentTeamsMcpRequest(
    httpRequest(scopedMessage, "worker-gateway-key", {
      "x-mse-consumer": "worker-some-other-agent",
      "x-lamboo-backend-token": "gateway-upstream-secret",
    }),
    spoofedGatewayResponse,
    data,
    {
      accountId: "local_account",
      staticToken: "gateway-upstream-secret",
      requireGatewayConsumer: true,
    },
  );
  assert.strictEqual(spoofedGatewayResponse.statusCode, 401, "gateway consumer identity must match the exact staffed HiClaw Worker");

  const leaderTokenResponse = httpResponse();
  await handleAgentTeamsMcpRequest(httpRequest(scopedMessage, "team-leader-token"), leaderTokenResponse, data, {
    accountId: "local_account",
    trustHiClawTokens: true,
    controllerUrl: "http://hiclaw-controller.test:8090",
    fetchImpl: async () => ({ status: 200, ok: true }),
  });
  assert.strictEqual(leaderTokenResponse.statusCode, 401, "broader Team Leader credentials must not execute Worker Skill calls");

  await assert.rejects(
    () => executeAgentTeamsMissionSkill(data, {
      missionId: plan.id,
      workPackageId: "research_sources",
      lambooAgentId: projectedTask.assignedAgentId,
      skillId: "image_generation",
      input: {},
    }),
    (error) => error.code === "LAMBOO_MCP_SKILL_NOT_ALLOWED",
  );

  await assert.rejects(
    () => listAgentTeamsMissionSkills(data, {
      missionId: plan.id,
      workPackageId: "research_sources",
      lambooAgentId: "not-the-staffed-agent",
    }),
    (error) => error.code === "LAMBOO_MCP_AGENT_ASSIGNMENT_MISMATCH",
  );

  const qaPlan = qaEvidencePlan();
  const qaData = {
    profile: { integrations: {} },
    missions: [{
      id: qaPlan.id,
      title: qaPlan.missionTitle,
      goal: "Verify concrete evidence.",
      status: "queued",
      missionPlan: qaPlan,
      createdAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z",
    }],
    organizationRuns: [],
    toolRuns: [],
  };
  const qaDispatch = await executeMissionWorkPackages(qaData, 0, {
    executionEngine: "agentteams",
    persistTransitions: false,
    agentTeamsConfig: { runtimeConfig: {}, mcpUrl: "", mcpToken: "", accountId: "" },
  });
  qaDispatch.mission.agentTeamsExecution.status = "blocked";
  qaData.missions[0] = qaDispatch.mission;
  const qaProjectedTask = qaDispatch.mission.agentTeamsExecution.bundle.tasks.find((task) => task.id === "qa_package");
  qaData.toolRuns.unshift({
    id: "tool_source_concrete",
    tool: "skill:document_office:execute",
    missionId: qaPlan.id,
    status: "completed",
    input: { skillId: "document_office", payload: { workPackageId: "source_package", lambooAgentId: "employee_research_analyst" } },
    output: { adapterMode: "real", skillId: "document_office", result: "document_parsed", citations: ["document://source#page=1"] },
    createdAt: "2026-07-22T00:00:01.000Z",
    updatedAt: "2026-07-22T00:00:01.000Z",
  });
  const qaSkills = await listAgentTeamsMissionSkills(qaData, {
    missionId: qaPlan.id,
    workPackageId: "qa_package",
    lambooAgentId: qaProjectedTask.assignedAgentId,
  });
  assert.deepStrictEqual(qaSkills.skills.map((skill) => skill.id), ["artifact_verification"]);
  const qaRun = await executeAgentTeamsMissionSkill(qaData, {
    missionId: qaPlan.id,
    workPackageId: "qa_package",
    lambooAgentId: qaProjectedTask.assignedAgentId,
    skillId: "artifact_verification",
    input: { inputRefs: ["source_package"] },
  });
  assert.strictEqual(qaRun.status, "completed");
  assert.strictEqual(qaRun.output.result, "artifact_verification_passed");
  assert.deepStrictEqual(qaRun.output.sourceEvidenceRefs, ["toolrun://tool_source_concrete"]);
  assert.strictEqual(validateAgentTeamsEvidenceRefs(qaData, qaDispatch.mission, {
    workPackageId: "qa_package",
    evidenceRefs: qaRun.evidenceRefs,
  }).status, "ready");
  assert(qaDispatch.mission.skillExecutions.some((execution) => execution.id === qaRun.toolRunId && execution.workPackageId === "qa_package"));
}

Promise.resolve()
  .then(checkProtocolBridge)
  .then(checkHttpAuthentication)
  .then(checkMissionExecutionIntegration)
  .then(() => console.log("AgentTeams MCP bridge regression checks passed"))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
