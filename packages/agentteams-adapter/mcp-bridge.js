const MCP_PROTOCOL_VERSION = "2025-06-18";
const MCP_SERVER_NAME = "lamboo-agentteams-skill-runtime";
const MCP_SERVER_VERSION = "1.0.0";

const TOOL_LIST_MISSION_SKILLS = "lamboo_list_mission_skills";
const TOOL_EXECUTE_MISSION_SKILL = "lamboo_execute_mission_skill";

function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message, data) {
  return {
    jsonrpc: "2.0",
    id: id === undefined ? null : id,
    error: {
      code,
      message,
      ...(data === undefined ? {} : { data }),
    },
  };
}

function toolDefinitions() {
  const missionScope = {
    missionId: { type: "string", description: "Stable Lamboo Mission id." },
    workPackageId: { type: "string", description: "MissionPlan work-package id." },
    lambooAgentId: { type: "string", description: "Exact staffed Lamboo Agent Identity id." },
  };
  return [
    {
      name: TOOL_LIST_MISSION_SKILLS,
      title: "List allowed Lamboo mission skills",
      description: "Return only the registered Lamboo Skills permitted for this staffed work package.",
      inputSchema: {
        type: "object",
        properties: missionScope,
        required: ["missionId", "workPackageId", "lambooAgentId"],
        additionalProperties: false,
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: TOOL_EXECUTE_MISSION_SKILL,
      title: "Execute an allowed Lamboo mission skill",
      description: "Execute one Skill declared by the verified MissionPlan for the exact staffed Agent and work package.",
      inputSchema: {
        type: "object",
        properties: {
          ...missionScope,
          skillId: { type: "string", description: "Registered Lamboo Skill id returned by lamboo_list_mission_skills." },
          input: { type: "object", description: "Skill input payload. Mission and work-package identity are added server-side." },
          approvalRecordRef: { type: "string", description: "Existing approval record reference when the MissionPlan requires approval." },
          idempotencyKey: { type: "string", description: "Stable retry key for the external side effect." },
        },
        required: ["missionId", "workPackageId", "lambooAgentId", "skillId", "input"],
        additionalProperties: false,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
  ];
}

function toolCallResult(result = {}) {
  const structuredContent = objectValue(result);
  const isError = structuredContent.status !== "completed" && structuredContent.status !== "ready";
  const text = JSON.stringify({
    status: structuredContent.status || "unknown",
    code: structuredContent.code || "",
    skillId: structuredContent.skillId || "",
    toolRunId: structuredContent.toolRunId || "",
    evidenceRefs: Array.isArray(structuredContent.evidenceRefs) ? structuredContent.evidenceRefs : [],
    message: structuredContent.message || structuredContent.summary || "",
  });
  return {
    content: [{ type: "text", text }],
    structuredContent,
    isError,
  };
}

async function handleAgentTeamsMcpMessage(message = {}, handlers = {}) {
  const request = objectValue(message);
  if (request.jsonrpc !== "2.0" || !request.method) {
    return { statusCode: 400, body: rpcError(request.id, -32600, "Invalid JSON-RPC request.") };
  }
  const notification = request.id === undefined;
  if (notification) {
    if (request.method === "notifications/initialized" || request.method === "notifications/cancelled") {
      return { statusCode: 202, body: null };
    }
    return { statusCode: 202, body: null };
  }

  if (request.method === "initialize") {
    return {
      statusCode: 200,
      body: rpcResult(request.id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
        instructions: "Use only the skills returned for the exact Mission, work package, and staffed Lamboo Agent Identity.",
      }),
    };
  }
  if (request.method === "ping") return { statusCode: 200, body: rpcResult(request.id, {}) };
  if (request.method === "tools/list") {
    return { statusCode: 200, body: rpcResult(request.id, { tools: toolDefinitions() }) };
  }
  if (request.method !== "tools/call") {
    return { statusCode: 200, body: rpcError(request.id, -32601, `Method not found: ${request.method}`) };
  }

  const params = objectValue(request.params);
  const args = objectValue(params.arguments);
  try {
    if (params.name === TOOL_LIST_MISSION_SKILLS) {
      if (typeof handlers.listMissionSkills !== "function") throw new Error("Mission Skill listing is unavailable.");
      const listed = await handlers.listMissionSkills(args);
      return { statusCode: 200, body: rpcResult(request.id, toolCallResult(listed)) };
    }
    if (params.name === TOOL_EXECUTE_MISSION_SKILL) {
      if (typeof handlers.executeMissionSkill !== "function") throw new Error("Mission Skill execution is unavailable.");
      const executed = await handlers.executeMissionSkill(args);
      return { statusCode: 200, body: rpcResult(request.id, toolCallResult(executed)) };
    }
    return { statusCode: 200, body: rpcError(request.id, -32602, `Unknown tool: ${params.name || ""}`) };
  } catch (error) {
    return {
      statusCode: 200,
      body: rpcResult(request.id, toolCallResult({
        status: "blocked",
        code: error.code || "LAMBOO_MCP_TOOL_FAILED",
        message: error.message || "Lamboo MCP tool failed.",
      })),
    };
  }
}

module.exports = {
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  TOOL_EXECUTE_MISSION_SKILL,
  TOOL_LIST_MISSION_SKILLS,
  handleAgentTeamsMcpMessage,
  toolDefinitions,
};
