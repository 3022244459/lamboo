const WORK_PACKAGE_GRAPH_VERSION = "work-package-graph.v3";
const UNIVERSAL_EXECUTION_PROTOCOL = "universal-agent.v1";
const { estimateModelCostCny } = require("../cost-control");

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function unique(items = []) {
  return [...new Set((Array.isArray(items) ? items : [items])
    .map((item) => String(item || "").trim())
    .filter(Boolean))];
}

function positiveNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function normalizePermission(value = {}) {
  if (typeof value === "string") {
    const id = value.trim();
    return id ? { id, capabilityId: "", permission: id, reason: "" } : null;
  }
  if (!value || typeof value !== "object") return null;
  const capabilityId = String(value.capabilityId || value.capability_id || "").trim();
  const permission = String(value.permission || value.scope || value.id || "").trim();
  const id = [capabilityId, permission].filter(Boolean).join(":") || String(value.id || "").trim();
  if (!id) return null;
  return {
    id,
    capabilityId,
    permission,
    actorEmail: String(value.actorEmail || value.actor_email || "").trim(),
    role: String(value.role || "").trim(),
    requiresTwoFactor: value.requiresTwoFactor === true || value.requires_two_factor === true,
    reason: String(value.reason || "").trim(),
  };
}

function normalizeOutputContract(raw = {}, task = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const formats = unique(source.formats || source.format || task.outputFormats || task.output_formats);
  const requiredFields = unique(source.requiredFields || source.required_fields);
  const explicitDescription = String(source.description || task.expectedOutput || task.expected_output || "").trim();
  return {
    type: String(source.type || task.outputType || task.output_type || "work_product").trim(),
    description: explicitDescription || String(task.goal || "").trim(),
    formats,
    requiredFields,
    artifactRequired: source.artifactRequired !== false && source.artifact_required !== false,
    schema: source.schema && typeof source.schema === "object" ? clone(source.schema) : null,
    derivedFromLegacyGoal: !explicitDescription && Boolean(String(task.goal || "").trim()),
  };
}

function normalizeAcceptanceContract(raw = {}, task = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const explicitCriteria = unique(source.criteria || task.acceptanceCriteria || task.acceptance_criteria);
  const fallbackCriterion = String(task.expectedOutput || task.expected_output || task.goal || "").trim();
  const criteria = explicitCriteria.length ? explicitCriteria : fallbackCriterion ? [`完成并可验证：${fallbackCriterion}`] : [];
  return {
    criteria,
    evidenceRequired: unique(source.evidenceRequired || source.evidence_required || (criteria.length ? ["artifact"] : [])),
    reviewerCapabilities: unique(source.reviewerCapabilities || source.reviewer_capabilities),
    minimumScore: Math.max(0, Math.min(100, positiveNumber(source.minimumScore || source.minimum_score, criteria.length ? 80 : 0))),
    maxReworkAttempts: Math.max(0, Math.min(5, Math.floor(positiveNumber(source.maxReworkAttempts || source.max_rework_attempts, 2)))),
    derivedFromLegacyGoal: !explicitCriteria.length && Boolean(fallbackCriterion),
  };
}

function normalizeBudget(raw = {}, defaults = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const estimatedTokens = Math.floor(positiveNumber(source.estimatedTokens || source.estimated_tokens, defaults.estimatedTokens || 1200));
  const provider = String(source.provider || defaults.provider || "deepseek").trim().toLowerCase() || "deepseek";
  return {
    estimatedTokens,
    estimatedCostCny: positiveNumber(
      source.estimatedCostCny || source.estimated_cost_cny,
      estimateModelCostCny(provider, estimatedTokens).estimatedCostCny,
    ),
    provider,
    maxTokens: Math.floor(positiveNumber(source.maxTokens || source.max_tokens, defaults.maxTokens || 0)),
    maxCostCny: positiveNumber(source.maxCostCny || source.max_cost_cny, defaults.maxCostCny || 0),
    maxDurationMs: Math.floor(positiveNumber(source.maxDurationMs || source.max_duration_ms, defaults.maxDurationMs || 0)),
  };
}

function normalizeAccessPolicy(raw = {}, task = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const permissionValues = source.requiredPermissions
    || source.required_permissions
    || task.requiredPermissions
    || task.required_permissions
    || [];
  return {
    requiredPermissions: (Array.isArray(permissionValues) ? permissionValues : [permissionValues])
      .map(normalizePermission)
      .filter(Boolean),
    dataClassifications: unique(source.dataClassifications || source.data_classifications),
    allowedToolIds: unique(source.allowedToolIds || source.allowed_tool_ids),
    deniedToolIds: unique(source.deniedToolIds || source.denied_tool_ids),
  };
}

function normalizedToolPolicyId(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9_*]+/g, "_").replace(/^_+|_+$/g, "");
}

function conflictingToolPolicyIds(accessPolicy = {}) {
  const allowed = new Set(unique(accessPolicy.allowedToolIds).map(normalizedToolPolicyId).filter(Boolean));
  const denied = new Set(unique(accessPolicy.deniedToolIds).map(normalizedToolPolicyId).filter(Boolean));
  if (denied.has("*")) return [...allowed];
  return [...allowed].filter((toolId) => denied.has(toolId));
}

function normalizeModelRequirements(raw = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    capabilities: unique(source.capabilities || source.requiredCapabilities || source.required_capabilities),
    minimumContextTokens: Math.floor(positiveNumber(source.minimumContextTokens || source.minimum_context_tokens, 0)),
    allowExternalProvider: source.allowExternalProvider !== false && source.allow_external_provider !== false,
  };
}

function normalizeToolCall(raw = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const toolId = String(source.toolId || source.tool_id || source.skillId || source.skill_id || "").trim();
  const action = String(source.action || "").trim();
  const args = source.arguments || source.args || source.input || {};
  if (!toolId || !action) return null;
  return {
    toolId,
    action,
    arguments: args && typeof args === "object" && !Array.isArray(args) ? clone(args) : {},
    idempotent: source.idempotent === true,
    approvalRequired: source.approvalRequired === true || source.approval_required === true,
  };
}

function normalizeWorkPackage(task = {}, index = 0, defaults = {}) {
  const rawId = String(task.id || task.workPackageId || task.work_package_id || `work_package_${index + 1}`).trim();
  return {
    id: rawId || `work_package_${index + 1}`,
    sourceTaskId: rawId || `work_package_${index + 1}`,
    order: index,
    executionProtocol: String(task.executionProtocol || task.execution_protocol || UNIVERSAL_EXECUTION_PROTOCOL).trim() || UNIVERSAL_EXECUTION_PROTOCOL,
    specialization: String(task.specialization || task.roleId || task.role_id || "general").trim() || "general",
    // Read-only migration metadata. New execution and staffing must not depend on it.
    legacyStageKey: String(task.legacyStageKey || task.legacy_stage_key || task.stageKey || task.stage_key || "").trim(),
    stageKey: String(task.stageKey || task.stage_key || "").trim(),
    departmentId: String(task.departmentId || task.department_id || "").trim(),
    roleId: String(task.roleId || task.role_id || "").trim(),
    goal: String(task.goal || "").trim(),
    inputs: unique(task.inputs),
    requiredCapabilities: unique(task.requiredCapabilities || task.required_capabilities),
    dependsOn: unique(task.dependsOn || task.depends_on || task.dependencies),
    outputContract: normalizeOutputContract(task.outputContract || task.output_contract, task),
    acceptanceContract: normalizeAcceptanceContract(task.acceptanceContract || task.acceptance_contract, task),
    budget: normalizeBudget(task.budget || task.executionBudget || task.execution_budget, defaults.budget || {}),
    accessPolicy: normalizeAccessPolicy(task.accessPolicy || task.access_policy, task),
    modelRequirements: normalizeModelRequirements(task.modelRequirements || task.model_requirements),
    toolCall: normalizeToolCall(task.toolCall || task.tool_call),
    concurrencyGroup: String(task.concurrencyGroup || task.concurrency_group || "").trim(),
    staffingConstraintMode: String(task.staffingConstraintMode || task.staffing_constraint_mode || "preferred").trim().toLowerCase() === "strict"
      ? "strict"
      : "preferred",
    priority: ["critical", "high", "normal", "low"].includes(String(task.priority || "").toLowerCase())
      ? String(task.priority).toLowerCase()
      : "normal",
    reason: String(task.reason || "").trim(),
  };
}

function issue(code, message, target = "workPackages") {
  return { code, message, target };
}

function resolveDependencies(nodes = [], issues = []) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.map((node, index) => {
    const resolved = [];
    for (const token of node.dependsOn) {
      if (byId.has(token)) {
        resolved.push(token);
        continue;
      }
      const compatible = nodes
        .slice(0, index)
        .filter((candidate) => candidate.legacyStageKey === token)
        .map((candidate) => candidate.id);
      if (compatible.length) {
        resolved.push(...compatible);
        continue;
      }
      issues.push(issue(
        "WORK_PACKAGE_DEPENDENCY_NOT_FOUND",
        `Work package ${node.id} depends on unknown package or prior execution stage ${token}.`,
        node.id,
      ));
    }
    if (resolved.includes(node.id)) {
      issues.push(issue("WORK_PACKAGE_SELF_DEPENDENCY", `Work package ${node.id} cannot depend on itself.`, node.id));
    }
    return { ...node, dependsOn: unique(resolved.filter((dependencyId) => dependencyId !== node.id)) };
  });
}

function topologicalProjection(nodes = [], issues = []) {
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(nodes.map((node) => [node.id, []]));
  for (const node of nodes) {
    for (const dependencyId of node.dependsOn) {
      if (!indegree.has(dependencyId)) continue;
      indegree.set(node.id, (indegree.get(node.id) || 0) + 1);
      outgoing.get(dependencyId).push(node.id);
    }
  }
  let queue = nodes.filter((node) => indegree.get(node.id) === 0).sort((a, b) => a.order - b.order);
  const order = [];
  const layers = [];
  while (queue.length) {
    const layer = queue.map((node) => node.id);
    layers.push(layer);
    order.push(...layer);
    const nextIds = [];
    for (const node of queue) {
      for (const dependentId of outgoing.get(node.id) || []) {
        indegree.set(dependentId, indegree.get(dependentId) - 1);
        if (indegree.get(dependentId) === 0) nextIds.push(dependentId);
      }
    }
    queue = unique(nextIds)
      .map((id) => nodes.find((node) => node.id === id))
      .filter(Boolean)
      .sort((a, b) => a.order - b.order);
  }
  if (order.length !== nodes.length) {
    const cyclicIds = nodes.map((node) => node.id).filter((id) => !order.includes(id));
    issues.push(issue(
      "WORK_PACKAGE_DEPENDENCY_CYCLE",
      `Work package graph contains a dependency cycle: ${cyclicIds.join(", ")}.`,
      cyclicIds.join(","),
    ));
  }
  return { order, layers };
}

function buildWorkPackageGraph(plan = {}, options = {}) {
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  const issues = [];
  const seen = new Map();
  let nodes = tasks.map((task, index) => {
    const node = normalizeWorkPackage(task, index, {
      budget: {
        ...(plan.executionBudget || plan.execution_budget || {}),
        provider: task.provider || plan.provider || options.provider || "deepseek",
      },
    });
    const count = (seen.get(node.id) || 0) + 1;
    seen.set(node.id, count);
    if (count > 1) {
      issues.push(issue("WORK_PACKAGE_DUPLICATE_ID", `Work package id ${node.id} is duplicated.`, node.id));
      return { ...node, id: `${node.id}__duplicate_${count}` };
    }
    return node;
  });
  nodes = resolveDependencies(nodes, issues);
  for (const node of nodes) {
    if (!node.executionProtocol) issues.push(issue("WORK_PACKAGE_EXECUTION_PROTOCOL_REQUIRED", `Work package ${node.id} has no execution protocol.`, node.id));
    if (!node.goal) issues.push(issue("WORK_PACKAGE_GOAL_REQUIRED", `Work package ${node.id} has no goal.`, node.id));
    if (!node.outputContract.description && node.outputContract.artifactRequired) {
      issues.push(issue("WORK_PACKAGE_OUTPUT_CONTRACT_REQUIRED", `Work package ${node.id} must describe its expected output.`, node.id));
    }
    if (!node.acceptanceContract.criteria.length) {
      issues.push(issue("WORK_PACKAGE_ACCEPTANCE_CONTRACT_REQUIRED", `Work package ${node.id} must declare acceptance criteria.`, node.id));
    }
    const toolPolicyConflicts = conflictingToolPolicyIds(node.accessPolicy);
    if (toolPolicyConflicts.length) {
      issues.push(issue(
        "WORK_PACKAGE_TOOL_POLICY_CONFLICT",
        `Work package ${node.id} allows and denies the same tool(s): ${toolPolicyConflicts.join(", ")}.`,
        node.id,
      ));
    }
    if (node.budget.maxTokens && node.budget.estimatedTokens > node.budget.maxTokens) {
      issues.push(issue(
        "WORK_PACKAGE_TOKEN_BUDGET_EXCEEDED",
        `Work package ${node.id} estimates ${node.budget.estimatedTokens} tokens but allows only ${node.budget.maxTokens}.`,
        node.id,
      ));
    }
    if (node.budget.maxCostCny && node.budget.estimatedCostCny > node.budget.maxCostCny) {
      issues.push(issue(
        "WORK_PACKAGE_COST_BUDGET_EXCEEDED",
        `Work package ${node.id} estimates CNY ${node.budget.estimatedCostCny} but allows only CNY ${node.budget.maxCostCny}.`,
        node.id,
      ));
    }
  }
  const estimatedTokens = nodes.reduce((sum, node) => sum + node.budget.estimatedTokens, 0);
  const estimatedCostCny = Number(nodes.reduce((sum, node) => sum + Number(node.budget.estimatedCostCny || 0), 0).toFixed(4));
  const planMaxTokens = positiveNumber(plan.executionBudget?.maxTokens || plan.execution_budget?.max_tokens, 0);
  if (planMaxTokens && estimatedTokens > planMaxTokens) {
    issues.push(issue(
      "MISSION_TOKEN_BUDGET_EXCEEDED",
      `Mission work packages estimate ${estimatedTokens} tokens but the mission allows only ${planMaxTokens}.`,
      "executionBudget.maxTokens",
    ));
  }
  const planMaxCostCny = positiveNumber(plan.executionBudget?.maxCostCny || plan.execution_budget?.max_cost_cny, 0);
  if (planMaxCostCny && estimatedCostCny > planMaxCostCny) {
    issues.push(issue(
      "MISSION_COST_BUDGET_EXCEEDED",
      `Mission work packages estimate CNY ${estimatedCostCny} but the mission allows only CNY ${planMaxCostCny}.`,
      "executionBudget.maxCostCny",
    ));
  }
  const topology = topologicalProjection(nodes, issues);
  const blockingCodes = new Set([
    "WORK_PACKAGE_DUPLICATE_ID",
    "WORK_PACKAGE_DEPENDENCY_NOT_FOUND",
    "WORK_PACKAGE_SELF_DEPENDENCY",
    "WORK_PACKAGE_DEPENDENCY_CYCLE",
    "WORK_PACKAGE_EXECUTION_PROTOCOL_REQUIRED",
    "WORK_PACKAGE_GOAL_REQUIRED",
    "WORK_PACKAGE_OUTPUT_CONTRACT_REQUIRED",
    "WORK_PACKAGE_ACCEPTANCE_CONTRACT_REQUIRED",
    "WORK_PACKAGE_TOOL_POLICY_CONFLICT",
    "WORK_PACKAGE_TOKEN_BUDGET_EXCEEDED",
    "WORK_PACKAGE_COST_BUDGET_EXCEEDED",
    "MISSION_TOKEN_BUDGET_EXCEEDED",
    "MISSION_COST_BUDGET_EXCEEDED",
  ]);
  const blocking = issues.filter((entry) => blockingCodes.has(entry.code));
  return {
    version: WORK_PACKAGE_GRAPH_VERSION,
    planId: String(plan.id || ""),
    nodes,
    edges: nodes.flatMap((node) => node.dependsOn.map((from) => ({ from, to: node.id }))),
    topologicalOrder: topology.order,
    layers: topology.layers,
    validation: {
      status: blocking.length ? "invalid" : "ready",
      issues,
      blocking,
    },
    budget: {
      estimatedTokens,
      estimatedCostCny,
      maxTokens: planMaxTokens,
      maxCostCny: planMaxCostCny,
    },
    generatedAt: options.generatedAt || new Date().toISOString(),
  };
}

function evaluateWorkPackageReadiness(graph = {}, runs = []) {
  const statusByTask = new Map((Array.isArray(runs) ? runs : []).map((run) => [String(run.taskId || run.workPackageId || ""), String(run.status || "queued")]));
  return (graph.nodes || []).map((node) => {
    const blockedBy = node.dependsOn.filter((dependencyId) => !["done", "completed", "passed"].includes(statusByTask.get(dependencyId)));
    const ownStatus = statusByTask.get(node.id) || "queued";
    return {
      workPackageId: node.id,
      status: ownStatus,
      ready: blockedBy.length === 0 && !["done", "completed", "passed"].includes(ownStatus),
      blockedBy,
    };
  });
}

function descendantsOf(graph = {}, rootIds = []) {
  const outgoing = new Map((graph.nodes || []).map((node) => [node.id, []]));
  for (const edge of graph.edges || []) {
    if (outgoing.has(edge.from)) outgoing.get(edge.from).push(edge.to);
  }
  const found = new Set(unique(rootIds));
  const queue = [...found];
  while (queue.length) {
    const current = queue.shift();
    for (const child of outgoing.get(current) || []) {
      if (found.has(child)) continue;
      found.add(child);
      queue.push(child);
    }
  }
  return [...found];
}

function schedulerRunRecord(node = {}, initial = {}) {
  return {
    workPackageId: node.id,
    status: String(initial.status || "queued"),
    attempts: Math.max(0, Number(initial.attempts || 0)),
    artifact: initial.artifact || null,
    acceptanceReport: initial.acceptanceReport || null,
    error: initial.error || null,
    startedAt: initial.startedAt || null,
    endedAt: initial.endedAt || null,
    updatedAt: initial.updatedAt || null,
  };
}

async function executeWorkPackageGraph({
  graph = {},
  assignments = [],
  initialRuns = [],
  executePackage,
  acceptPackage,
  onTransition = null,
  acquireExecutionSlot = null,
  maxConcurrency = 2,
} = {}) {
  if (graph.validation?.status !== "ready") {
    const error = new Error("Work package graph must pass validation before execution.");
    error.code = "WORK_PACKAGE_GRAPH_INVALID";
    error.issues = graph.validation?.blocking || [];
    throw error;
  }
  if (typeof executePackage !== "function") throw new TypeError("executeWorkPackageGraph requires executePackage.");
  if (typeof acceptPackage !== "function") throw new TypeError("executeWorkPackageGraph requires acceptPackage.");

  const nodeById = new Map((graph.nodes || []).map((node) => [node.id, node]));
  const assignmentById = new Map((assignments || []).map((assignment) => [String(assignment.workPackageId || assignment.taskId || ""), assignment]));
  const initialById = new Map((initialRuns || []).map((run) => [String(run.workPackageId || run.taskId || ""), run]));
  const runs = new Map((graph.nodes || []).map((node) => [node.id, schedulerRunRecord(node, initialById.get(node.id))]));
  const emit = async (node, status, details = {}) => {
    const current = runs.get(node.id) || schedulerRunRecord(node);
    const timestamp = new Date().toISOString();
    const next = {
      ...current,
      ...details,
      status,
      updatedAt: timestamp,
      startedAt: status === "running" ? current.startedAt || timestamp : current.startedAt,
      endedAt: ["done", "blocked", "failed"].includes(status) ? timestamp : null,
    };
    runs.set(node.id, next);
    if (typeof onTransition === "function") await onTransition({ node, run: clone(next), status, details });
    return next;
  };

  const maxParallel = Math.max(1, Math.min(8, Number(maxConcurrency || 2)));
  let safetyCounter = 0;
  while (safetyCounter < Math.max(20, (graph.nodes || []).length * 20)) {
    safetyCounter += 1;
    const unfinished = (graph.nodes || []).filter((node) => !["done", "blocked", "failed"].includes(runs.get(node.id)?.status));
    if (!unfinished.length) break;
    const ready = unfinished.filter((node) => node.dependsOn.every((dependencyId) => runs.get(dependencyId)?.status === "done"));
    if (!ready.length) break;

    const selected = [];
    const selectedEmployees = new Set();
    const selectedGroups = new Set();
    for (const nodeId of graph.topologicalOrder || ready.map((node) => node.id)) {
      const node = ready.find((candidate) => candidate.id === nodeId);
      if (!node || selected.length >= maxParallel) continue;
      const assignment = assignmentById.get(node.id) || {};
      const employeeId = String(assignment.agentInstanceId || assignment.employeeId || "");
      const group = String(node.concurrencyGroup || "");
      if (employeeId && selectedEmployees.has(employeeId)) continue;
      if (group && selectedGroups.has(group)) continue;
      selected.push(node);
      if (employeeId) selectedEmployees.add(employeeId);
      if (group) selectedGroups.add(group);
    }
    if (!selected.length) selected.push(ready[0]);

    const outcomes = await Promise.all(selected.map(async (node) => {
      const previous = runs.get(node.id) || schedulerRunRecord(node);
      const attempt = previous.attempts + 1;
      let executionSlot = null;
      try {
        executionSlot = typeof acquireExecutionSlot === "function"
          ? await acquireExecutionSlot({
              node,
              assignment: assignmentById.get(node.id) || null,
              attempt,
              runs: clone([...runs.values()]),
            })
          : null;
        await emit(node, "running", {
          attempts: attempt,
          error: null,
          executionSlot: executionSlot ? {
            id: executionSlot.id,
            queuedAt: executionSlot.queuedAt,
            acquiredAt: executionSlot.acquiredAt,
            waitMs: executionSlot.waitMs,
            distributed: Boolean(executionSlot.distributed),
            distributedSlotId: executionSlot.distributedSlotId || "",
            distributedLeaseExpiresAt: executionSlot.distributedLeaseExpiresAt || null,
          } : null,
        });
        executionSlot?.assertValid?.();
        const artifact = await executePackage({ node, assignment: assignmentById.get(node.id) || null, attempt, runs: clone([...runs.values()]) });
        executionSlot?.assertValid?.();
        const acceptanceReport = await acceptPackage({ node, assignment: assignmentById.get(node.id) || null, attempt, artifact, runs: clone([...runs.values()]) });
        executionSlot?.assertValid?.();
        return { node, attempt, artifact, acceptanceReport: acceptanceReport || { passed: true, status: "accepted", failed: [] } };
      } catch (error) {
        return {
          node,
          attempt,
          artifact: null,
          error,
          acceptanceReport: {
            passed: false,
            status: "rejected",
            failed: [{ code: error.code || "WORK_PACKAGE_EXECUTION_FAILED", target: node.id, evidence: error.message || "Execution failed.", remediation: "Fix the execution failure and retry this work package." }],
            reworkTargetIds: [node.id],
          },
        };
      } finally {
        if (executionSlot?.release) await executionSlot.release();
      }
    }));

    for (const outcome of outcomes) {
      const { node, attempt, artifact, acceptanceReport, error } = outcome;
      if (acceptanceReport.passed === true) {
        await emit(node, "done", { artifact, acceptanceReport, error: null });
        continue;
      }
      const maxReworkAttempts = Math.max(0, Number(node.acceptanceContract?.maxReworkAttempts ?? 2));
      if (attempt <= maxReworkAttempts) {
        const requestedTargets = unique(acceptanceReport.reworkTargetIds).filter((id) => nodeById.has(id));
        const targetIds = requestedTargets.length ? requestedTargets : [node.id];
        const affectedIds = descendantsOf(graph, targetIds);
        for (const affectedId of affectedIds) {
          const affected = nodeById.get(affectedId);
          const affectedRun = runs.get(affectedId) || schedulerRunRecord(affected);
          runs.set(affectedId, {
            ...affectedRun,
            status: "queued",
            artifact: null,
            acceptanceReport: null,
            error: null,
            endedAt: null,
            updatedAt: new Date().toISOString(),
          });
        }
        await emit(node, "rework_required", {
          artifact,
          acceptanceReport,
          resetWorkPackageIds: affectedIds.filter((id) => id !== node.id),
          error: error ? { code: error.code || "WORK_PACKAGE_EXECUTION_FAILED", message: error.message } : null,
        });
      } else {
        await emit(node, "blocked", { artifact, acceptanceReport, error: error ? { code: error.code || "WORK_PACKAGE_EXECUTION_FAILED", message: error.message } : null });
      }
    }
  }

  for (const node of graph.nodes || []) {
    const run = runs.get(node.id);
    if (["done", "blocked", "failed"].includes(run.status)) continue;
    const blockedBy = node.dependsOn.filter((dependencyId) => runs.get(dependencyId)?.status !== "done");
    await emit(node, "blocked", {
      error: { code: "WORK_PACKAGE_DEPENDENCY_BLOCKED", message: `Blocked by: ${blockedBy.join(", ") || "scheduler deadlock"}` },
      acceptanceReport: { passed: false, status: "blocked", failed: [], blockedBy },
    });
  }

  const resultRuns = (graph.topologicalOrder || []).map((id) => runs.get(id)).filter(Boolean);
  const blocked = resultRuns.filter((run) => run.status !== "done");
  return {
    status: blocked.length ? "blocked" : "completed",
    passed: blocked.length === 0,
    runs: resultRuns,
    blocked,
    completed: resultRuns.filter((run) => run.status === "done"),
  };
}

module.exports = {
  UNIVERSAL_EXECUTION_PROTOCOL,
  WORK_PACKAGE_GRAPH_VERSION,
  buildWorkPackageGraph,
  evaluateWorkPackageReadiness,
  executeWorkPackageGraph,
  normalizeWorkPackage,
};
