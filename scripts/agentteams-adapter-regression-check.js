const assert = require("assert");
const {
  HICLAW_RUNTIME_REF,
  applyHiClawExecutionBundle,
  buildAgentIdentityCatalog,
  buildAgentTeamsDispatchEnvelope,
  buildAgentTeamsExecutionBundle,
  buildRuntimeReadiness,
  normalizeAgentTeamsEvent,
  sendHiClawLeaderMessage,
  syncHiClawEvents,
} = require("../packages/agentteams-adapter");
const {
  buildMatrixHandoffFrames,
  matrixMessageContent,
} = require("../packages/agentteams-adapter/hiclaw-transport");

const realisticMatrixHandoff = matrixMessageContent("@leader:matrix.test", {
  missionId: "mission_payload_limit",
  traceId: "trace_payload_limit",
  body: "a".repeat(30_000),
  contract: { version: "hiclaw-task-handoff.v1" },
});
assert.strictEqual(realisticMatrixHandoff.formatted_body, undefined, "Matrix handoff must not duplicate its contract as HTML");
assert(
  Buffer.byteLength(JSON.stringify(realisticMatrixHandoff), "utf8") < 35_000,
  "a 30 KiB handoff must remain safely below the Matrix event limit",
);

for (const targetBytes of [100_000, 250_000]) {
  const unicodeBody = `mission-large-${targetBytes}\n${"中文任务协作🙂-".repeat(Math.ceil(targetBytes / 20))}`;
  const handoff = {
    missionId: `mission_large_${targetBytes}`,
    traceId: `trace_large_${targetBytes}`,
    transactionId: `txn-large-${targetBytes}`,
    body: unicodeBody,
    contract: { version: "hiclaw-task-handoff.v1" },
  };
  const frames = buildMatrixHandoffFrames("@leader:matrix.test", handoff, {
    matrixEventBudgetBytes: 24_000,
    matrixChunkPayloadBytes: 12_000,
  });
  assert(frames.length > 1, `${targetBytes} byte handoff must be chunked`);
  assert(frames.every((frame) => frame.mode === "matrix_chunks"));
  assert(frames.every((frame) => frame.byteLength <= 24_000));
  assert.strictEqual(frames.map((frame) => frame.payload).join(""), unicodeBody, "chunk reassembly must preserve exact Unicode text");
  assert.strictEqual(new Set(frames.map((frame) => frame.digest)).size, 1, "all chunks must carry one contract digest");
  assert.strictEqual(frames.at(-1).content["com.lamboo.mission"].commit, true, "the final chunk must commit the handoff");
  assert(frames.slice(0, -1).every((frame) => frame.content["com.lamboo.mission"].commit === false));
}

function task(id, requiredCapabilities, dependsOn = [], extra = {}) {
  return {
    id,
    executionProtocol: "universal-agent.v1",
    goal: `完成 ${id}`,
    requiredCapabilities,
    dependsOn,
    inputs: [`context://${id}`],
    expectedOutput: `${id} 可验证产物`,
    acceptanceCriteria: [`${id} 产物真实存在且满足业务规则`],
    ...extra,
  };
}

const identityCatalog = buildAgentIdentityCatalog();
assert.strictEqual(identityCatalog.status, "ready");
assert.strictEqual(identityCatalog.agents.length, 19, "AgentTeams identity catalog must preserve all 19 organization roles");
assert.strictEqual(identityCatalog.agents.filter((agent) => agent.mode === "manager").length, 1);
assert(identityCatalog.agents.every((agent) => agent.tracePolicy.required));

const complaintPlan = {
  id: "mission_customer_exception",
  title: "企业客户投诉与交付异常自主闭环",
  planVersion: "mission-plan.v2",
  tasks: [
    task("intake", ["customer_success", "customer_service"]),
    task("retrieve_context", ["system_integration", "data_processing"], ["intake"]),
    task("design_resolution", ["business_analysis", "kpi_design"], ["retrieve_context"]),
    task("execute_resolution", ["backend_development"], ["design_resolution"], {
      accessPolicy: {
        requiredPermissions: [{
          capabilityId: "order_after_sales",
          permission: "refund_write",
          requiresTwoFactor: true,
          reason: "退款属于高风险业务写操作",
        }],
      },
      approvalPolicy: {
        required: true,
        approverType: "human_coordinator",
        riskLevel: "high",
        reason: "退款或补偿需人工审批",
      },
    }),
    task("qa_acceptance", ["artifact_validation", "regression_testing"], ["execute_resolution"], {
      reworkTargets: ["execute_resolution"],
    }),
    task("customer_delivery", ["delivery_management", "recipient_follow_up"], ["qa_acceptance"]),
  ],
};

const complaintBundle = buildAgentTeamsExecutionBundle(complaintPlan, {
  generatedAt: "2026-07-22T00:00:00.000Z",
  traceId: "trace_customer_exception",
  contextRefs: ["knowledge://after-sales-policy", "order://masked-order-id"],
  hiclaw: {
    humanMembers: [{
      name: "business-approver",
      matrixUserId: "@business-approver:matrix.test",
      role: "coordinator",
    }],
  },
});
assert.strictEqual(complaintBundle.version, "agentteams-execution-bundle.v1");
assert.strictEqual(complaintBundle.validation.status, "ready");
assert.strictEqual(complaintBundle.status, "needs_config", "unconfigured AgentTeams runtime must never be reported as running");
assert.strictEqual(complaintBundle.identityCatalog.agents.length, 19);
assert.deepStrictEqual(complaintBundle.executionSummary.topologicalOrder, [
  "intake",
  "retrieve_context",
  "design_resolution",
  "execute_resolution",
  "qa_acceptance",
  "customer_delivery",
]);
assert.deepStrictEqual(
  complaintBundle.tasks.map((entry) => entry.assignedRoleId),
  [
    "customer_success_manager",
    "integration_engineer",
    "business_analyst",
    "backend_engineer",
    "quality_engineer",
    "delivery_manager",
  ],
  "existing staffing results must map directly to AgentTeams without a special-purpose role layer",
);
assert.deepStrictEqual(complaintBundle.executionSummary.approvalBlockedTaskIds, ["execute_resolution"]);
assert.strictEqual(complaintBundle.tasks.find((entry) => entry.id === "execute_resolution").approval.state, "pending");
assert.deepStrictEqual(
  complaintBundle.tasks.find((entry) => entry.id === "qa_acceptance").reworkPolicy.explicitTargetTaskIds,
  ["execute_resolution"],
);
assert.strictEqual(complaintBundle.projection.state, "desired_state");
assert.strictEqual(complaintBundle.projection.applyStatus, "not_applied");
assert.strictEqual(complaintBundle.projection.hiclaw.runtimeRef, HICLAW_RUNTIME_REF);
assert.strictEqual(complaintBundle.projection.hiclaw.resource.apiVersion, "hiclaw.io/v1beta1");
assert.strictEqual(complaintBundle.projection.hiclaw.resource.kind, "Team");
assert.strictEqual(
  complaintBundle.projection.hiclaw.resource.spec.workers.length,
  complaintBundle.selectedAgents.length - 1,
  "the real HiClaw Team must contain the dynamically selected role agents and use the CEO as Team Leader",
);
assert(!Object.hasOwn(complaintBundle.projection.hiclaw.resource.spec, "tasks"), "HiClaw v1.1.2 has no Task CRD");
assert.deepStrictEqual(complaintBundle.projection.hiclaw.resource.spec.humanMembers, [{
  name: "business-approver",
  matrixUserId: "@business-approver:matrix.test",
  role: "coordinator",
}], "v1.1.2 human coordinator support should carry the real approval participant into the Team Room");
assert(complaintBundle.projection.hiclaw.taskHandoff.body.includes("## DAG Task Plan"));
assert(complaintBundle.projection.hiclaw.taskHandoff.body.includes("approval-blocked"));
assert(complaintBundle.projection.hiclaw.taskHandoff.body.includes("lamboo_list_mission_skills"));
assert(complaintBundle.projection.hiclaw.taskHandoff.body.includes("inputRefs"));
assert(complaintBundle.projection.hiclaw.taskHandoff.body.includes("--config /root/hiclaw-fs/agents/$HICLAW_WORKER_NAME/mcporter-servers.json"));
assert.match(complaintBundle.projection.hiclaw.taskHandoff.contract.contractRevision, /^[a-f0-9]{12}$/);
assert(complaintBundle.projection.hiclaw.taskHandoff.body.includes("supersedes prior handoffs"));
assert.strictEqual(complaintBundle.projection.hiclaw.taskHandoff.contract.statusProtocol.multipleEventsPerMessageSupported, true);
assert.strictEqual(
  complaintBundle.projection.hiclaw.taskHandoff.contract.statusProtocol.evidenceValidation,
  "same_mission_work_package_completed_lamboo_tool_run",
);
assert.strictEqual(
  complaintBundle.projection.hiclaw.taskHandoff.contract.skillRuntimeProtocol.fallbackPolicy,
  "block_without_fabrication",
);
assert(complaintBundle.projection.hiclaw.resource.spec.workers.every((worker) => worker.agents.includes("lamboo_execute_mission_skill")));
assert.strictEqual(complaintBundle.team.formationMode, "dynamic_from_mission_plan");
assert.strictEqual(complaintBundle.team.availableAgentCount, 19);
const repeatedComplaintBundle = buildAgentTeamsExecutionBundle(complaintPlan, {
  generatedAt: "2026-07-22T00:01:00.000Z",
  traceId: "trace_customer_exception",
  contextRefs: ["knowledge://after-sales-policy", "order://masked-order-id"],
  hiclaw: complaintBundle.projection.hiclaw.resource.spec.humanMembers.length
    ? { humanMembers: complaintBundle.projection.hiclaw.resource.spec.humanMembers }
    : {},
});
assert.strictEqual(
  repeatedComplaintBundle.projection.hiclaw.taskHandoff.transactionId,
  complaintBundle.projection.hiclaw.taskHandoff.transactionId,
  "an unchanged handoff contract must keep a stable Matrix transaction id",
);
const changedComplaintPlan = JSON.parse(JSON.stringify(complaintPlan));
changedComplaintPlan.tasks[0].goal = `${changedComplaintPlan.tasks[0].goal}（合同修订）`;
const changedComplaintBundle = buildAgentTeamsExecutionBundle(changedComplaintPlan, {
  generatedAt: "2026-07-22T00:02:00.000Z",
  traceId: "trace_customer_exception",
  contextRefs: ["knowledge://after-sales-policy", "order://masked-order-id"],
  hiclaw: { humanMembers: complaintBundle.projection.hiclaw.resource.spec.humanMembers },
});
assert.notStrictEqual(
  changedComplaintBundle.projection.hiclaw.taskHandoff.transactionId,
  complaintBundle.projection.hiclaw.taskHandoff.transactionId,
  "a changed handoff contract must produce a new Matrix transaction id",
);

const webPlan = {
  id: "mission_web_delivery",
  tasks: [
    task("product_flow", ["user_experience", "interaction_design"]),
    task("web_implementation", ["frontend_development", "web_app"], ["product_flow"]),
    task("browser_qa", ["acceptance_testing", "regression_testing"], ["web_implementation"]),
  ],
};
const webBundle = buildAgentTeamsExecutionBundle(webPlan, { generatedAt: "2026-07-22T00:00:00.000Z" });
assert.strictEqual(webBundle.validation.status, "ready");
assert.deepStrictEqual(
  webBundle.tasks.map((entry) => entry.assignedRoleId),
  ["ux_designer", "frontend_engineer", "quality_engineer"],
  "a different request must dynamically activate a different set of existing roles",
);
assert(!webBundle.tasks.some((entry) => entry.assignedRoleId === "customer_success_manager"));

const founderContextPlan = {
  id: "mission_founder_context",
  tasks: [
    task("founder_analysis", ["business_analysis"], [], { inputs: [] }),
    task("founder_follow_up", ["business_analysis"], ["founder_analysis"], { inputs: ["founder_input"] }),
  ],
};
const founderContextBundle = buildAgentTeamsExecutionBundle(founderContextPlan, {
  contextRefs: ["founder_input(available)"],
});
assert.deepStrictEqual(
  founderContextBundle.tasks.find((entry) => entry.id === "founder_analysis").inputRefs,
  ["request://mission_founder_context"],
  "a root work package without explicit inputs must inherit the Mission-scoped founder request reference",
);
assert.deepStrictEqual(
  founderContextBundle.tasks.find((entry) => entry.id === "founder_follow_up").inputRefs,
  ["request://mission_founder_context"],
  "founder_input aliases must become canonical Mission request references",
);
assert.deepStrictEqual(
  founderContextBundle.projection.resources.sharedContext.refs,
  ["request://mission_founder_context"],
);

const runtimeConfig = {
  controllerUrl: "http://hiclaw-controller.test:8090",
  controllerToken: "controller-secret-not-returned",
  matrixUrl: "http://matrix.test:6167",
  matrixAccessToken: "matrix-secret-not-returned",
  runtimeRef: HICLAW_RUNTIME_REF,
};
assert.strictEqual(buildRuntimeReadiness(runtimeConfig).status, "ready");
const configuredBundle = buildAgentTeamsExecutionBundle(webPlan, {
  generatedAt: "2026-07-22T00:00:00.000Z",
  runtimeConfig,
});
assert.strictEqual(configuredBundle.status, "ready_to_dispatch");
const envelope = buildAgentTeamsDispatchEnvelope(configuredBundle, runtimeConfig);
assert.strictEqual(envelope.status, "ready");
assert.strictEqual(envelope.request.method, "HICLAW_CONTROLLER_AND_MATRIX_APPLY");
assert(envelope.request.operations.some((operation) => operation.path === "/api/v1/teams"));
assert(envelope.request.operations.some((operation) => operation.path.includes("/_matrix/client/v3/rooms/")));
assert(!JSON.stringify(envelope).includes(runtimeConfig.controllerToken), "dispatch envelope must not leak controller credentials");
assert(!JSON.stringify(envelope).includes(runtimeConfig.matrixAccessToken), "dispatch envelope must not leak Matrix credentials");

assert.strictEqual(buildRuntimeReadiness({ ...runtimeConfig, runtimeRef: "v1.1.2@wrong" }).status, "blocked");

const missingRuntimeEnvelope = buildAgentTeamsDispatchEnvelope(webBundle, {});
assert.strictEqual(missingRuntimeEnvelope.status, "needs_config");
assert.strictEqual(missingRuntimeEnvelope.request, null);

const invalidCompletion = normalizeAgentTeamsEvent({
  missionId: webPlan.id,
  workPackageId: "browser_qa",
  traceId: webBundle.traceId,
  status: "completed",
});
assert.strictEqual(invalidCompletion.validation.status, "invalid", "completion without evidence must be rejected");

const validCompletion = normalizeAgentTeamsEvent({
  missionId: webPlan.id,
  workPackageId: "browser_qa",
  traceId: webBundle.traceId,
  status: "completed",
  evidenceRefs: ["artifact://browser-test-report.json"],
});
assert.strictEqual(validCompletion.validation.status, "ready");
assert.strictEqual(validCompletion.status, "completed");

function mockResponse(status, data) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {},
    async text() {
      if (data === undefined || data === null) return "";
      return typeof data === "string" ? data : JSON.stringify(data);
    },
  };
}

async function runTransportChecks() {
  const calls = [];
  let teamCreated = false;
  let teamPolls = 0;
  let teamReapplyCount = 0;
  const teamResource = configuredBundle.projection.hiclaw.resource;
  const leaderName = teamResource.spec.leader.name;
  const teamName = teamResource.metadata.name;
  const leaderRoomId = "!lamboo-leader-room:matrix.test";
  const leaderMatrixUserId = `@${leaderName}:matrix.test`;
  const fetchImpl = async (url, options = {}) => {
    const requestUrl = new URL(url);
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url: requestUrl.toString(), method, body, authorization: options.headers?.Authorization || "" });

    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === "/healthz") {
      return mockResponse(200, "ok");
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === "/api/v1/version") {
      return mockResponse(200, { controller: "dev", kubeMode: "embedded" });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname === "/_matrix/client/versions") {
      return mockResponse(200, { versions: ["v1.11"] });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname === "/_matrix/client/v3/joined_rooms") {
      return mockResponse(200, { joined_rooms: [leaderRoomId] });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === `/api/v1/teams/${teamName}` && method === "GET") {
      if (!teamCreated) return mockResponse(404, { error: "not found" });
      teamPolls += 1;
      if (teamPolls === 1) {
        return mockResponse(200, {
          name: teamName,
          phase: "Failed",
          leaderName,
          leaderReady: false,
          readyWorkers: 0,
          totalWorkers: teamResource.spec.workers.length,
          message: "temporary Matrix room membership race",
        });
      }
      return mockResponse(200, {
        name: teamName,
        phase: "Active",
        leaderName,
        leaderReady: true,
        readyWorkers: teamResource.spec.workers.length,
        totalWorkers: teamResource.spec.workers.length,
      });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === "/api/v1/teams" && method === "POST") {
      teamCreated = true;
      assert.strictEqual(body.name, teamName);
      assert.strictEqual(body.leader.name, leaderName);
      assert.strictEqual(body.workers.length, teamResource.spec.workers.length);
      return mockResponse(201, { name: teamName, phase: "Pending" });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === `/api/v1/teams/${teamName}` && method === "PUT") {
      teamReapplyCount += 1;
      assert.strictEqual(body.leader.name, leaderName);
      return mockResponse(200, { name: teamName, phase: "Pending" });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === `/api/v1/workers/${leaderName}`) {
      return mockResponse(200, {
        name: leaderName,
        role: "team_leader",
        phase: "Running",
        roomID: leaderRoomId,
        matrixUserID: leaderMatrixUserId,
      });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname.includes("/send/m.room.message/") && method === "PUT") {
      assert(body.body.includes(configuredBundle.missionId));
      if (body["m.mentions"]) assert.deepStrictEqual(body["m.mentions"].user_ids, [leaderMatrixUserId]);
      return mockResponse(200, { event_id: "$lamboo-dispatch-event:matrix.test" });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname === "/_matrix/client/v3/sync") {
      return mockResponse(200, {
        next_batch: "sync-batch-2",
        rooms: {
          join: {
            [leaderRoomId]: {
              timeline: {
                events: [{
                  type: "m.room.message",
                  event_id: "$lamboo-status-event:matrix.test",
                  sender: leaderMatrixUserId,
                  origin_server_ts: 1784678400000,
                  content: {
                    body: `[LAMBOO_EVENT] {"missionId":"${configuredBundle.missionId}","workPackageId":"browser_qa","traceId":"${configuredBundle.traceId}","status":"running","evidenceRefs":[]}\n\n[LAMBOO_EVENT] {"missionId":"${configuredBundle.missionId}","workPackageId":"browser_qa","traceId":"${configuredBundle.traceId}","status":"completed","evidenceRefs":["artifact://browser-report.json"]}`,
                  },
                }],
              },
            },
          },
        },
      });
    }
    throw new Error(`Unexpected mock request: ${method} ${requestUrl}`);
  };

  const applied = await applyHiClawExecutionBundle(configuredBundle, runtimeConfig, {
    fetchImpl,
    maxPollAttempts: 2,
    pollIntervalMs: 0,
    failedReapplyAfterAttempts: 1,
  });
  assert.strictEqual(applied.status, "dispatched", JSON.stringify(applied));
  assert.strictEqual(applied.completed, false, "dispatch must not be confused with mission completion");
  assert.strictEqual(applied.handoff.matrixEventId, "$lamboo-dispatch-event:matrix.test");
  assert(calls.some((call) => call.method === "POST" && new URL(call.url).pathname === "/api/v1/teams"));
  assert(calls.some((call) => call.method === "PUT" && new URL(call.url).pathname.includes("/send/m.room.message/")));
  assert.strictEqual(teamPolls, 2, "transient failed reconciliation must be polled until it converges");
  assert.strictEqual(teamReapplyCount, 1, "a stale failed phase must receive one idempotent reconciliation nudge");
  assert(!JSON.stringify(applied).includes(runtimeConfig.controllerToken));
  assert(!JSON.stringify(applied).includes(runtimeConfig.matrixAccessToken));

  const synced = await syncHiClawEvents(runtimeConfig, { fetchImpl, roomId: leaderRoomId });
  assert.strictEqual(synced.status, "ready");
  assert.strictEqual(synced.events.length, 2);
  assert.notStrictEqual(synced.events[0].matrixEventId, synced.events[1].matrixEventId);
  const normalizedEvents = synced.events.map((event) => normalizeAgentTeamsEvent(event));
  assert(normalizedEvents.every((event) => event.validation.status === "ready"));
  assert.deepStrictEqual(normalizedEvents.map((event) => event.status), ["running", "completed"]);
  const reworkNotice = await sendHiClawLeaderMessage(runtimeConfig, {
    fetchImpl,
    roomId: leaderRoomId,
    transactionId: "lamboo-rework-test",
    targetUserId: leaderMatrixUserId,
    missionId: configuredBundle.missionId,
    traceId: configuredBundle.traceId,
    body: `[LAMBOO_REWORK] {"missionId":"${configuredBundle.missionId}","workPackageId":"browser_qa"}`,
  });
  assert.strictEqual(reworkNotice.status, "sent");
  assert.strictEqual(reworkNotice.targetUserId, leaderMatrixUserId);
  assert.strictEqual(reworkNotice.secretMaterialIncluded, false);
}

async function runOversizedTransportFallbackCheck() {
  const oversizedBundle = JSON.parse(JSON.stringify(configuredBundle));
  oversizedBundle.projection.hiclaw.taskHandoff.body = [
    `Mission ${oversizedBundle.missionId}`,
    "请保持完整的多 Agent 任务合同。🙂",
    "中文合同段落-".repeat(12_000),
  ].join("\n");
  oversizedBundle.projection.hiclaw.taskHandoff.transactionId = "lamboo-large-handoff-fallback";
  const teamResource = oversizedBundle.projection.hiclaw.resource;
  const teamName = teamResource.metadata.name;
  const leaderName = teamResource.spec.leader.name;
  const leaderRoomId = "!large-leader-room:matrix.test";
  const leaderMatrixUserId = `@${leaderName}:matrix.test`;
  let singleAttemptCount = 0;
  const chunkBodies = [];
  const teamMutations = [];
  const fetchImpl = async (url, options = {}) => {
    const requestUrl = new URL(url);
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === "/healthz") {
      return mockResponse(200, "ok");
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === "/api/v1/version") {
      return mockResponse(200, { controller: "dev", kubeMode: "embedded" });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname === "/_matrix/client/versions") {
      return mockResponse(200, { versions: ["v1.11"] });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname === "/_matrix/client/v3/joined_rooms") {
      return mockResponse(200, { joined_rooms: [leaderRoomId] });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === `/api/v1/teams/${teamName}` && method === "GET") {
      return mockResponse(200, {
        name: teamName,
        phase: "Active",
        leaderName,
        leaderReady: true,
        readyWorkers: teamResource.spec.workers.length,
        totalWorkers: teamResource.spec.workers.length,
      });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && ["POST", "PUT"].includes(method)) {
      teamMutations.push({ method, path: requestUrl.pathname });
      return mockResponse(200, { name: teamName, phase: "Active" });
    }
    if (requestUrl.hostname === "hiclaw-controller.test" && requestUrl.pathname === `/api/v1/workers/${leaderName}`) {
      return mockResponse(200, {
        name: leaderName,
        phase: "Running",
        roomID: leaderRoomId,
        matrixUserID: leaderMatrixUserId,
      });
    }
    if (requestUrl.hostname === "matrix.test" && requestUrl.pathname.includes("/send/m.room.message/") && method === "PUT") {
      const transport = body?.["com.lamboo.mission"]?.transport_mode || "matrix_single";
      if (transport === "matrix_single") {
        singleAttemptCount += 1;
        return mockResponse(413, { errcode: "M_TOO_LARGE", error: "event too large" });
      }
      chunkBodies.push(body);
      return mockResponse(200, { event_id: `$large-chunk-${chunkBodies.length}:matrix.test` });
    }
    throw new Error(`Unexpected oversized transport request: ${method} ${requestUrl}`);
  };

  const applied = await applyHiClawExecutionBundle(oversizedBundle, runtimeConfig, {
    fetchImpl,
    reuseExistingReadyTeam: true,
    maxPollAttempts: 1,
    pollIntervalMs: 0,
    matrixEventBudgetBytes: 1_000_000,
  });
  assert.strictEqual(applied.status, "dispatched", JSON.stringify(applied));
  assert.strictEqual(singleAttemptCount, 1, "the oversized direct event should be attempted exactly once");
  assert(chunkBodies.length > 1, "HTTP 413 must fall back to multiple smaller Matrix events");
  assert.strictEqual(applied.handoff.transportMode, "matrix_chunks");
  assert.strictEqual(applied.handoff.chunkCount, chunkBodies.length);
  assert.match(applied.handoff.sha256, /^[a-f0-9]{64}$/);
  assert.strictEqual(chunkBodies.at(-1)["com.lamboo.mission"].commit, true);
  assert.strictEqual(teamMutations.length, 0, "transport retry must not recreate or update an already-ready Team");
}

runTransportChecks()
  .then(runOversizedTransportFallbackCheck)
  .then(() => console.log("AgentTeams adapter regression checks passed"))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
