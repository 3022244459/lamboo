const crypto = require("crypto");
const { renderRegisteredPrompt } = require("../prompt-registry");

const MISSION_COMPILER_PROTOCOL = "lamboo.mission-compiler.v1";
const CONTEXT_ENVELOPE_PROTOCOL = "lamboo.context-envelope.v1";
const MODEL_ROUTER_PROTOCOL = "lamboo.model-router.v1";

const DEFAULT_CONTEXT_BUDGETS = Object.freeze({
  turn: 12000,
  mission: 28000,
  workspace: 22000,
  runtime: 26000,
  total: 76000,
});

const SECRET_KEY_PATTERN = /(?:secret|api[_-]?key|access[_-]?token|refresh[_-]?token|password|authorization|credential|private[_-]?key|client[_-]?secret)/i;
const SECRET_VALUE_PATTERN = /(?:\bvcp_[a-zA-Z0-9_-]{16,}|\b(?:sk|pk|rk)_[a-zA-Z0-9_-]{16,}|\bBearer\s+[a-zA-Z0-9._~-]{12,})/g;

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function unique(items = []) {
  return [...new Set((Array.isArray(items) ? items : [items])
    .map((item) => String(item || "").trim())
    .filter(Boolean))];
}

function digest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 20);
}

function normalizeToken(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function redactString(value = "") {
  return String(value || "").replace(SECRET_VALUE_PATTERN, "<redacted>");
}

function sanitizeContext(value, depth = 0, key = "") {
  if (SECRET_KEY_PATTERN.test(key)) return value ? "<configured>" : value;
  if (value === null || value === undefined || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return redactString(value);
  if (depth >= 8) return Array.isArray(value) ? [] : {};
  if (Array.isArray(value)) return value.map((item) => sanitizeContext(item, depth + 1, key));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([entryKey, entryValue]) => [
      entryKey,
      sanitizeContext(entryValue, depth + 1, entryKey),
    ]));
  }
  return redactString(String(value));
}

function compactValue(value, budget, options = {}) {
  const maxDepth = Math.max(2, Number(options.maxDepth || 7));
  const maxArray = Math.max(1, Number(options.maxArray || 12));
  const maxString = Math.max(80, Number(options.maxString || 2400));
  let remaining = Math.max(200, Number(budget || 200));
  let truncated = false;

  function visit(item, depth = 0, key = "") {
    if (remaining <= 0) {
      truncated = true;
      return Array.isArray(item) ? [] : typeof item === "object" && item ? {} : "";
    }
    if (item === null || item === undefined || typeof item === "boolean" || typeof item === "number") {
      remaining -= String(item).length;
      return item;
    }
    if (typeof item === "string") {
      const limit = Math.min(maxString, remaining);
      const output = item.length > limit ? `${item.slice(0, Math.max(0, limit - 1))}…` : item;
      if (output.length < item.length) truncated = true;
      remaining -= output.length;
      return output;
    }
    if (depth >= maxDepth) {
      truncated = true;
      return Array.isArray(item) ? [] : {};
    }
    if (Array.isArray(item)) {
      const deduped = [];
      const seen = new Set();
      for (const candidate of item.slice(0, maxArray)) {
        const fingerprint = typeof candidate === "object" && candidate
          ? String(candidate.id || candidate.key || candidate.name || candidate.title || digest(candidate))
          : String(candidate);
        if (seen.has(fingerprint)) continue;
        seen.add(fingerprint);
        deduped.push(visit(candidate, depth + 1, key));
        if (remaining <= 0) break;
      }
      if (deduped.length < item.length) truncated = true;
      return deduped;
    }
    if (typeof item === "object") {
      const output = {};
      for (const [entryKey, entryValue] of Object.entries(item)) {
        if (SECRET_KEY_PATTERN.test(entryKey)) {
          output[entryKey] = entryValue ? "<configured>" : entryValue;
          continue;
        }
        output[entryKey] = visit(entryValue, depth + 1, entryKey);
        if (remaining <= 0) break;
      }
      return output;
    }
    return visit(String(item), depth, key);
  }

  const sanitized = sanitizeContext(value);
  const compacted = visit(sanitized);
  return {
    value: compacted,
    truncated,
    usedCharacters: Math.max(0, Number(budget || 0) - remaining),
    budgetCharacters: Number(budget || 0),
  };
}

function currentMissionWaitingForOwner(currentMission = {}) {
  const status = String(currentMission?.status || "").toLowerCase();
  const plan = currentMission?.missionPlan || currentMission?.followUps?.[0]?.missionPlan || {};
  return ["waiting_input", "needs_input", "waiting_capability", "paused", "blocked"].includes(status)
    || plan.requiresUserInput === true
    || (Array.isArray(plan.missingInformation) && plan.missingInformation.length > 0);
}

function resolveConversationBoundary(input = {}) {
  const founderCommand = String(input.founderCommand || input.prompt || "").trim();
  const currentMission = input.currentMission || null;
  const requestedMode = String(input.conversationMode || input.mode || "").trim().toLowerCase();
  const ownerInputContext = input.ownerInputContext && typeof input.ownerInputContext === "object"
    ? input.ownerInputContext
    : null;
  const currentMissionId = String(currentMission?.id || "");
  const matchingOwnerInput = Boolean(
    ownerInputContext
    && currentMissionId
    && (!ownerInputContext.missionId || String(ownerInputContext.missionId) === currentMissionId),
  );
  let kind = "new_mission";
  let relationToPrevious = "new";
  let shouldCreateNewMission = true;
  let confidence = 1;
  let reasonCode = "NO_ACTIVE_MISSION";

  if (requestedMode === "new_session" || requestedMode === "new") {
    reasonCode = "EXPLICIT_NEW_SESSION";
  } else if (currentMission) {
    shouldCreateNewMission = false;
    relationToPrevious = "follow_up";
    kind = "continuation";
    reasonCode = "ACTIVE_MISSION_SELECTED";
    if (matchingOwnerInput && ownerInputContext.kind === "mission_clarification") {
      kind = "clarification_response";
      relationToPrevious = "follow_up_clarification";
      reasonCode = "OWNER_INPUT_CHECKPOINT_MATCHED";
    } else if (matchingOwnerInput && /config|credential|capability|integration/i.test(String(ownerInputContext.kind || ownerInputContext.target || ""))) {
      kind = "configuration_response";
      relationToPrevious = "follow_up_configuration";
      reasonCode = "CONFIGURATION_CHECKPOINT_MATCHED";
    } else if (currentMissionWaitingForOwner(currentMission) && founderCommand.length <= 240) {
      kind = "clarification_response";
      relationToPrevious = "follow_up_clarification";
      reasonCode = "MISSION_WAITING_FOR_OWNER_RESPONSE";
      confidence = 0.9;
    } else if (requestedMode === "continue_current" || requestedMode === "follow_up") {
      reasonCode = "EXPLICIT_CONTINUE_CURRENT";
    }
  }

  return {
    protocol: "lamboo.conversation-boundary.v1",
    kind,
    requestedMode: requestedMode || (currentMission ? "continue_current" : "new_session"),
    relationToPrevious,
    shouldCreateNewMission,
    currentMissionId,
    ownerInputKind: String(ownerInputContext?.kind || ""),
    reasonCode,
    confidence,
    instruction: "This boundary is internal runtime state. Never narrate boundary classification to the owner.",
  };
}

function capabilityTokens(item = {}) {
  return unique([
    item.id,
    item.skillId,
    item.runtimeSkillId,
    item.name,
    item.provider,
    ...(item.capabilities || []),
    ...(item.deliverableTypes || []),
  ]).map(normalizeToken).filter(Boolean);
}

function toolIsReady(tool = {}) {
  const status = String(tool.status || tool.effective?.status || "").toLowerCase();
  if (["blocked", "needs_config", "needs_install", "mock_only", "unavailable"].includes(status)) return false;
  if (tool.ready === false || tool.productionReady === false) return false;
  return status === "ready" || status === "connected" || status === "available" || tool.ready === true || tool.productionReady === true;
}

function projectRelevantTools(input = {}) {
  const availableTools = Array.isArray(input.availableTools) ? input.availableTools : [];
  const requiredToolIds = new Set(unique(input.requiredToolIds).map(normalizeToken));
  const capabilityContract = new Set(unique(input.requiredCapabilities).map(normalizeToken));
  const allowedToolIds = new Set(unique(input.allowedToolIds).map(normalizeToken));
  const deniedToolIds = new Set(unique(input.deniedToolIds).map(normalizeToken));
  const maxTools = Math.max(0, Math.min(40, Number(input.maxTools ?? 12)));
  if (!requiredToolIds.size && !capabilityContract.size && !allowedToolIds.size) return [];
  return availableTools
    .map((tool) => {
      const id = normalizeToken(tool.id || tool.skillId || tool.runtimeSkillId || tool.name);
      const tokens = capabilityTokens(tool);
      const explicit = requiredToolIds.has(id) || allowedToolIds.has(id);
      const matchedCapabilities = [...capabilityContract].filter((required) => (
        tokens.some((token) => token === required || token.includes(required) || required.includes(token))
      ));
      return { tool, id, explicit, matchedCapabilities, score: (explicit ? 1000 : 0) + matchedCapabilities.length * 100 };
    })
    .filter((candidate) => candidate.id && !deniedToolIds.has(candidate.id))
    .filter((candidate) => candidate.explicit || candidate.matchedCapabilities.length)
    .filter((candidate) => toolIsReady(candidate.tool) || candidate.explicit)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, maxTools)
    .map(({ tool, matchedCapabilities, explicit }) => ({
      id: tool.id || tool.skillId || tool.runtimeSkillId || tool.name,
      name: tool.name || tool.id || tool.skillId || "",
      provider: tool.provider || "",
      status: tool.status || (tool.ready ? "ready" : ""),
      capabilities: unique(tool.capabilities),
      matchedCapabilities,
      explicit,
      permissions: unique(tool.permissions || tool.requiredPermissions),
      adapterModes: unique(tool.adapterModes),
    }));
}

function intentCapabilityContract(founderIntent = {}) {
  const requestedDataSources = unique(founderIntent.requestedDataSources);
  const requestedSideEffects = unique(founderIntent.requestedSideEffects);
  const required = [];
  if (founderIntent.requiresFreshExternalData === true) required.push("web_research");
  requestedDataSources.forEach((source) => {
    if (source && source !== "none" && source !== "workspace") required.push(source);
  });
  requestedSideEffects.forEach((effect) => required.push(effect));
  return unique(required);
}

function createContextEnvelope(contextMemory = {}, options = {}) {
  const boundary = options.boundary || contextMemory.sessionBoundary || resolveConversationBoundary({
    founderCommand: contextMemory.founderCommand,
    currentMission: contextMemory.currentMission,
    mode: contextMemory.mode,
    ownerInputContext: contextMemory.ownerInputContext,
  });
  const availableTools = contextMemory.skillCapabilities || [];
  const requiredCapabilities = unique([
    ...intentCapabilityContract(contextMemory.founderIntent || {}),
    ...(options.requiredCapabilities || []),
  ]);
  const runtimeToolProjection = projectRelevantTools({
    availableTools,
    requiredCapabilities,
    requiredToolIds: options.requiredToolIds || [],
    allowedToolIds: options.allowedToolIds || [],
    deniedToolIds: options.deniedToolIds || [],
    maxTools: options.maxTools ?? 12,
  });
  const budgets = { ...DEFAULT_CONTEXT_BUDGETS, ...(options.budgets || {}) };
  const layers = {
    turn: {
      founderCommand: contextMemory.founderCommand || "",
      mode: contextMemory.mode || "",
      sessionBoundary: boundary,
      founderIntent: contextMemory.founderIntent || null,
      runtimeClock: contextMemory.runtimeClock || null,
      deploymentDecision: contextMemory.deploymentDecision || null,
      uploadedAttachments: contextMemory.uploadedAttachments || [],
      documentRetrieval: contextMemory.documentRetrieval || [],
    },
    mission: {
      currentMission: contextMemory.currentMission || null,
      activeMission: contextMemory.activeMission || null,
      currentArtifacts: contextMemory.currentArtifacts || [],
      reusableContext: contextMemory.reusableContext || null,
      recipients: contextMemory.recipients || null,
      referenceAnalysis: contextMemory.referenceAnalysis || null,
    },
    workspace: {
      recentMissions: contextMemory.recentMissions || [],
      artifacts: contextMemory.artifacts || [],
      profile: contextMemory.profile || null,
      industryPack: contextMemory.industryPack || null,
      configurationStatus: contextMemory.configurationStatus || null,
      dataSources: contextMemory.dataSources || [],
      documentSources: contextMemory.documentSources || [],
      customerServiceWorkspace: contextMemory.customerServiceWorkspace || null,
    },
    runtime: {
      organization: contextMemory.organization || null,
      runtimeToolProjection,
      agentCapabilities: contextMemory.agentCapabilities || [],
      hybridRuntime: contextMemory.hybridRuntime || null,
      accountControl: contextMemory.accountControl || null,
      billingGateway: contextMemory.billingGateway || null,
      executionPolicy: contextMemory.executionPolicy || null,
    },
  };
  const compactedLayers = {};
  const metrics = {};
  for (const [layerName, layerValue] of Object.entries(layers)) {
    const result = compactValue(layerValue, budgets[layerName], {
      maxArray: layerName === "runtime" ? 30 : 12,
      maxString: layerName === "turn" ? 5000 : 2400,
    });
    compactedLayers[layerName] = result.value;
    metrics[layerName] = {
      usedCharacters: result.usedCharacters,
      budgetCharacters: result.budgetCharacters,
      truncated: result.truncated,
    };
  }
  let modelContext = {
    ...compactedLayers.turn,
    ...compactedLayers.mission,
    ...compactedLayers.workspace,
    ...compactedLayers.runtime,
    contextProtocol: CONTEXT_ENVELOPE_PROTOCOL,
  };
  const serialized = JSON.stringify(modelContext);
  if (serialized.length > budgets.total) {
    const totalResult = compactValue(modelContext, budgets.total, { maxArray: 12, maxString: 2200 });
    modelContext = totalResult.value;
    metrics.total = {
      usedCharacters: totalResult.usedCharacters,
      budgetCharacters: budgets.total,
      truncated: totalResult.truncated,
    };
  } else {
    metrics.total = { usedCharacters: serialized.length, budgetCharacters: budgets.total, truncated: false };
  }
  return {
    protocol: CONTEXT_ENVELOPE_PROTOCOL,
    boundary,
    budgets,
    layers: compactedLayers,
    modelContext,
    runtimeToolProjection,
    metrics,
    digest: digest({ boundary, layers: compactedLayers, runtimeToolProjection }),
  };
}

function estimateComplexity(input = {}) {
  const taskCount = Number(input.taskCount || input.plan?.tasks?.length || 0);
  const toolCount = Number(input.toolCount || input.plan?.requiredTools?.length || 0);
  const capabilityCount = Number(input.capabilityCount || input.plan?.requiredCapabilities?.length || 0);
  const hasExternalWrite = unique(input.sideEffects || input.plan?.requiredPermissions).length > 0;
  const needsReview = (input.plan?.tasks || []).some((task) => (
    unique(task.requiredCapabilities).some((capability) => /review|qa|acceptance|security|validation/i.test(capability))
  ));
  const score = taskCount * 2 + toolCount * 2 + capabilityCount + (hasExternalWrite ? 5 : 0) + (needsReview ? 2 : 0);
  return score >= 16 ? "high" : score >= 6 ? "medium" : "low";
}

function routeModelRequest(input = {}) {
  const purpose = String(input.purpose || input.reason || input.label || "general").toLowerCase();
  const complexity = input.complexity || estimateComplexity(input);
  const budget = input.budget && typeof input.budget === "object" ? input.budget : {};
  let tier = "balanced";
  if (/intent|classif|short_answer|summary/.test(purpose)) tier = "fast";
  if (/critic|critique|verification|validation|evidence|quality|qa|security|replan/.test(purpose) || complexity === "high") tier = "deep";
  if (budget.preferLowLatency === true || Number(budget.maxDurationMs || 0) > 0 && Number(budget.maxDurationMs) <= 20000) tier = "fast";
  if (budget.preferLowCost === true || Number(budget.maxCostCny || 0) > 0 && Number(budget.maxCostCny) < 0.02) tier = "fast";
  const defaults = {
    fast: { maxInputTokens: 18000, maxOutputTokens: 1800, targetLatencyMs: 20000 },
    balanced: { maxInputTokens: 48000, maxOutputTokens: 8000, targetLatencyMs: 60000 },
    deep: { maxInputTokens: 80000, maxOutputTokens: 16000, targetLatencyMs: 120000 },
  }[tier];
  return {
    protocol: MODEL_ROUTER_PROTOCOL,
    tier,
    purpose,
    complexity,
    provider: String(input.provider || "deepseek").toLowerCase(),
    model: String(input.model || ""),
    maxInputTokens: Math.max(500, Math.min(defaults.maxInputTokens, Number(budget.maxInputTokens || defaults.maxInputTokens))),
    maxOutputTokens: Math.max(200, Math.min(defaults.maxOutputTokens, Number(budget.maxTokens || budget.maxOutputTokens || defaults.maxOutputTokens))),
    targetLatencyMs: Math.max(1000, Math.min(defaults.targetLatencyMs, Number(budget.maxDurationMs || defaults.targetLatencyMs))),
    maxCostCny: Number(budget.maxCostCny || 0),
    fallbackTiers: tier === "deep" ? ["balanced", "fast"] : tier === "balanced" ? ["fast"] : [],
    reason: `purpose=${purpose}; complexity=${complexity}; budget-aware tier=${tier}`,
  };
}

function compileMissionPlan(plan = {}, contextMemory = {}, options = {}) {
  const requiredCapabilities = unique([
    ...(plan.requiredCapabilities || []),
    ...(plan.tasks || []).flatMap((task) => task.requiredCapabilities || []),
  ]);
  const requiredToolIds = unique([
    ...(plan.requiredTools || []),
    ...(plan.tasks || []).flatMap((task) => task.accessPolicy?.allowedToolIds || []),
  ]);
  const contextEnvelope = createContextEnvelope(contextMemory, {
    boundary: options.boundary || contextMemory.sessionBoundary,
    requiredCapabilities,
    requiredToolIds,
    maxTools: options.maxTools ?? 16,
    budgets: options.contextBudgets,
  });
  const availableTools = contextMemory.skillCapabilities || [];
  const compiledTasks = (plan.tasks || []).map((task) => {
    const allowedToolIds = task.accessPolicy?.allowedToolIds || [];
    const toolProjection = projectRelevantTools({
      availableTools,
      requiredCapabilities: task.requiredCapabilities || [],
      requiredToolIds: allowedToolIds,
      allowedToolIds,
      deniedToolIds: task.accessPolicy?.deniedToolIds || [],
      maxTools: options.maxToolsPerTask ?? 8,
    });
    const modelRoute = routeModelRequest({
      purpose: `worker.${task.specialization || task.roleId || "universal"}`,
      provider: task.budget?.provider || plan.provider || options.provider || "deepseek",
      model: options.model || "",
      plan: { tasks: [task], requiredTools: allowedToolIds, requiredCapabilities: task.requiredCapabilities || [] },
      budget: task.budget || {},
    });
    const promptId = /qa|quality|acceptance|review/i.test(`${task.specialization || ""} ${task.roleId || ""} ${(task.requiredCapabilities || []).join(" ")}`)
      ? "worker.qa"
      : /code|engineer|development|implementation/i.test(`${task.specialization || ""} ${task.roleId || ""} ${(task.requiredCapabilities || []).join(" ")}`)
        ? "worker.code"
        : /delivery|customer_success|notification/i.test(`${task.specialization || ""} ${task.roleId || ""} ${(task.requiredCapabilities || []).join(" ")}`)
          ? "worker.delivery"
          : "worker.universal";
    const prompt = renderRegisteredPrompt(promptId);
    return {
      taskId: String(task.id || ""),
      employeeId: String(task.assignedAgentId || ""),
      roleId: String(task.roleId || ""),
      departmentId: String(task.departmentId || ""),
      specialization: String(task.specialization || task.roleId || "universal"),
      toolProjection,
      modelRoute,
      prompt: {
        id: prompt.promptId,
        version: prompt.promptVersion,
        digest: prompt.promptDigest,
      },
    };
  });
  const plannerPrompt = renderRegisteredPrompt("ceo.mission_plan");
  const criticPrompt = renderRegisteredPrompt("ceo.plan_critic");
  const modelRoute = routeModelRequest({
    purpose: "mission_plan",
    provider: plan.provider || options.provider || "deepseek",
    model: options.model || "",
    plan,
    budget: plan.executionBudget || options.budget || {},
  });
  const compiled = {
    protocol: MISSION_COMPILER_PROTOCOL,
    planId: String(plan.id || ""),
    boundary: contextEnvelope.boundary,
    contextEnvelope: {
      protocol: contextEnvelope.protocol,
      digest: contextEnvelope.digest,
      metrics: contextEnvelope.metrics,
      runtimeToolProjection: contextEnvelope.runtimeToolProjection,
    },
    modelRoute,
    prompts: {
      planner: { id: plannerPrompt.promptId, version: plannerPrompt.promptVersion, digest: plannerPrompt.promptDigest },
      critic: { id: criticPrompt.promptId, version: criticPrompt.promptVersion, digest: criticPrompt.promptDigest },
    },
    tasks: compiledTasks,
    requiredCapabilities,
    requiredToolIds,
    generatedAt: String(options.generatedAt || new Date().toISOString()),
  };
  compiled.digest = digest(compiled);
  return compiled;
}

function applyCompiledMissionPlan(plan = {}, compilation = {}) {
  const taskById = new Map((compilation.tasks || []).map((task) => [String(task.taskId || ""), task]));
  return {
    ...plan,
    tasks: (plan.tasks || []).map((task) => {
      const compiledTask = taskById.get(String(task.id || ""));
      if (!compiledTask) return task;
      return {
        ...task,
        executionProfile: {
          compilerProtocol: compilation.protocol,
          compilerDigest: compilation.digest,
          toolProjection: compiledTask.toolProjection,
          modelRoute: compiledTask.modelRoute,
          prompt: compiledTask.prompt,
        },
      };
    }),
    compilation,
  };
}

module.exports = {
  CONTEXT_ENVELOPE_PROTOCOL,
  DEFAULT_CONTEXT_BUDGETS,
  MISSION_COMPILER_PROTOCOL,
  MODEL_ROUTER_PROTOCOL,
  applyCompiledMissionPlan,
  compactValue,
  compileMissionPlan,
  createContextEnvelope,
  estimateComplexity,
  intentCapabilityContract,
  projectRelevantTools,
  resolveConversationBoundary,
  routeModelRequest,
  sanitizeContext,
};
