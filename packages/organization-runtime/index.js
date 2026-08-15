const crypto = require("crypto");
const {
  buildWorkPackageGraph,
} = require("../work-package-runtime");

const ORGANIZATION_VERSION = "organization.v3";
const UNIVERSAL_EXECUTION_PROTOCOL = "universal-agent.v1";

const DEPARTMENTS = [
  {
    id: "executive",
    name: "总经办",
    shortName: "总经办",
    charter: "理解老板目标，组建项目团队，协调跨部门决策并对最终结果负责。",
    accent: "#2563eb",
    zone: "executive",
    order: 0,
  },
  {
    id: "planning",
    name: "策划研究部",
    shortName: "策划",
    charter: "完成研究、业务分析、产品定义和可执行方案设计。",
    accent: "#7c3aed",
    zone: "planning",
    order: 1,
  },
  {
    id: "design",
    name: "设计部",
    shortName: "设计",
    charter: "负责用户体验、视觉表达、交互状态和动效规范。",
    accent: "#db2777",
    zone: "design",
    order: 2,
  },
  {
    id: "engineering",
    name: "技术研发部",
    shortName: "研发",
    charter: "负责架构、应用开发、数据处理、系统集成和部署实现。",
    accent: "#0891b2",
    zone: "engineering",
    order: 3,
  },
  {
    id: "quality",
    name: "质量安全部",
    shortName: "质量",
    charter: "负责功能验收、安全检查、证据核验和发布门禁。",
    accent: "#16a34a",
    zone: "quality",
    order: 4,
  },
  {
    id: "operations",
    name: "运营增长部",
    shortName: "运营",
    charter: "负责内容、增长、平台运营和长期业务监控。",
    accent: "#ea580c",
    zone: "operations",
    order: 5,
  },
  {
    id: "customer_success",
    name: "客户成功部",
    shortName: "客户成功",
    charter: "负责客户服务、交付、通知、反馈闭环和持续成功。",
    accent: "#0f766e",
    zone: "customer-success",
    order: 6,
  },
];

const ROLE_VISUAL_KEYS = [
  "ceo",
  "chief_of_staff",
  "research_analyst",
  "business_analyst",
  "product_planner",
  "ux_designer",
  "visual_designer",
  "motion_designer",
  "solution_architect",
  "frontend_engineer",
  "backend_engineer",
  "integration_engineer",
  "quality_engineer",
  "security_reviewer",
  "release_manager",
  "content_operator",
  "growth_operator",
  "customer_success_manager",
  "delivery_manager",
];

const VISUAL_PALETTES = [
  "ocean", "orchid", "cobalt", "jade", "coral", "rose", "violet",
  "amber", "cyan", "indigo", "emerald", "steel", "lime", "crimson",
  "forest", "sunset", "mint", "teal", "harbor",
];

const ROLE_ACCESSORIES = {
  ceo: "strategy tablet",
  chief_of_staff: "coordination clipboard",
  research_analyst: "research lens",
  business_analyst: "metric board",
  product_planner: "product map",
  ux_designer: "wireframe pen",
  visual_designer: "color palette",
  motion_designer: "motion reel",
  solution_architect: "architecture scroll",
  frontend_engineer: "interface console",
  backend_engineer: "server console",
  integration_engineer: "connector kit",
  quality_engineer: "test checklist",
  security_reviewer: "security shield",
  release_manager: "release gate",
  content_operator: "content calendar",
  growth_operator: "growth chart",
  customer_success_manager: "service headset",
  delivery_manager: "delivery manifest",
};

const ROLE_EMBLEMS = {
  ceo: "CEO",
  chief_of_staff: "CO",
  research_analyst: "R",
  business_analyst: "BI",
  product_planner: "PM",
  ux_designer: "UX",
  visual_designer: "VI",
  motion_designer: "FX",
  solution_architect: "SA",
  frontend_engineer: "FE",
  backend_engineer: "BE",
  integration_engineer: "IO",
  quality_engineer: "QA",
  security_reviewer: "SEC",
  release_manager: "REL",
  content_operator: "CO",
  growth_operator: "GO",
  customer_success_manager: "CS",
  delivery_manager: "DM",
};

const DEPARTMENT_ACCESS_SCOPES = {
  executive: ["workspace:read", "mission:plan", "mission:assign", "organization:read"],
  planning: ["workspace:read", "research:read", "artifact:write", "analytics:read"],
  design: ["workspace:read", "artifact:read", "artifact:write", "asset:generate"],
  engineering: ["workspace:read", "artifact:read", "artifact:write", "code:write", "integration:execute"],
  quality: ["workspace:read", "artifact:read", "audit:write", "release:gate"],
  operations: ["workspace:read", "artifact:read", "analytics:read", "campaign:write", "notification:send"],
  customer_success: ["workspace:read", "artifact:read", "customer:read", "customer:write", "notification:send"],
};

const DEPARTMENT_MODEL_CAPABILITIES = {
  executive: ["reasoning", "planning", "tool_selection", "structured_output"],
  planning: ["reasoning", "structured_output", "tool_use", "research", "analysis"],
  design: ["reasoning", "structured_output", "visual_planning", "tool_use"],
  engineering: ["reasoning", "structured_output", "code_generation", "tool_use"],
  quality: ["reasoning", "structured_output", "artifact_review", "evidence_validation", "tool_use"],
  operations: ["reasoning", "structured_output", "communication", "delivery_management", "tool_use"],
  customer_success: ["reasoning", "structured_output", "communication", "delivery_management", "tool_use"],
};

const BASE_MODEL_CAPABILITIES = [
  "text_generation",
  "reasoning",
  "structured_output",
  "tool_use",
  "tool_selection",
  "analysis",
];

const ROLE_TEMPLATES = [
  role("ceo", "CEO", "Eon", "executive", "ceo", "ceo", ["mission_planning", "organization_orchestration", "executive_decision"], true),
  role("chief_of_staff", "总裁助理", "Nova", "executive", "cs", "cs", ["mission_coordination", "handoff_management", "executive_summary"]),
  role("research_analyst", "研究分析师", "Atlas", "planning", "code", "code", ["web_research", "source_analysis", "evidence_synthesis"]),
  role("business_analyst", "商业分析师", "Sage", "planning", "design", "design", ["business_analysis", "requirements_analysis", "kpi_design"]),
  role("product_planner", "产品策划", "Mira", "planning", "design", "design", ["product_planning", "requirements_analysis", "workflow_design"], true),
  role("ux_designer", "UX 设计师", "Iris", "design", "design", "design", ["user_experience", "interaction_design", "wireframe"], true),
  role("visual_designer", "视觉设计师", "Luna", "design", "design", "design", ["visual_design", "graphic_design", "design_system"]),
  role("motion_designer", "动效设计师", "Kite", "design", "design", "design", ["motion_design", "animation_design", "visual_design"]),
  role("solution_architect", "解决方案架构师", "Linus", "engineering", "code", "code", ["solution_architecture", "system_design", "technical_planning"], true),
  role("frontend_engineer", "前端工程师", "Ada", "engineering", "code", "code", ["frontend_development", "web_app", "interaction_implementation"]),
  role("backend_engineer", "后端工程师", "Ken", "engineering", "code", "code", ["backend_development", "api_development", "database_design"]),
  role("integration_engineer", "数据与集成工程师", "River", "engineering", "code", "code", ["data_processing", "system_integration", "connector_development"]),
  role("quality_engineer", "质量工程师", "Turing", "quality", "qa", "qa", ["acceptance_testing", "regression_testing", "artifact_validation"], true),
  role("security_reviewer", "安全审查员", "Shield", "quality", "qa", "qa", ["security_review", "permission_review", "privacy_review"]),
  role("release_manager", "发布验收经理", "Gate", "quality", "qa", "qa", ["release_gate", "deployment_verification", "delivery_acceptance"]),
  role("content_operator", "内容运营", "Echo", "operations", "cs", "cs", ["content_operations", "campaign_operations", "social_delivery"]),
  role("growth_operator", "增长运营", "Pulse", "operations", "cs", "cs", ["growth_operations", "funnel_analysis", "business_watch"]),
  role("customer_success_manager", "客户成功经理", "Craft", "customer_success", "cs", "cs", ["customer_success", "feedback_loop", "customer_service"], true),
  role("delivery_manager", "交付经理", "Harbor", "customer_success", "cs", "cs", ["delivery_management", "notification_delivery", "recipient_follow_up"]),
];

const COMPATIBILITY_ENGINES = [
  { stageKey: "design", role: "Design Agent", agent: "Jobs", departmentIds: ["planning", "design"] },
  { stageKey: "code", role: "Code Agent", agent: "Linus", departmentIds: ["planning", "engineering"] },
  { stageKey: "qa", role: "QA Agent", agent: "Turing", departmentIds: ["quality"] },
  { stageKey: "cs", role: "CS Agent", agent: "Craft", departmentIds: ["executive", "operations", "customer_success"] },
];

function role(id, title, displayName, departmentId, legacyStageKey, spriteKey, capabilities, isDepartmentLead = false) {
  const visualIndex = ROLE_VISUAL_KEYS.indexOf(id);
  return {
    id,
    title,
    displayName,
    departmentId,
    executionProtocol: UNIVERSAL_EXECUTION_PROTOCOL,
    specialization: id,
    legacyStageKey,
    spriteKey,
    capabilities: unique(capabilities),
    accessScopes: unique(DEPARTMENT_ACCESS_SCOPES[departmentId] || ["workspace:read"]),
    modelCapabilities: unique([
      ...BASE_MODEL_CAPABILITIES,
      ...(DEPARTMENT_MODEL_CAPABILITIES[departmentId] || []),
    ]),
    concurrencyLimit: isDepartmentLead ? 2 : 1,
    costFactor: isDepartmentLead ? 1.1 : 1,
    isDepartmentLead,
    avatar: {
      id: `avatar_${id}`,
      spriteKey,
      variant: visualIndex >= 0 ? visualIndex : 0,
      palette: VISUAL_PALETTES[(visualIndex >= 0 ? visualIndex : 0) % VISUAL_PALETTES.length],
      accessory: ROLE_ACCESSORIES[id] || "work badge",
      emblem: ROLE_EMBLEMS[id] || id.slice(0, 3).toUpperCase(),
      animationSet: "lamboo-six-frame.v1",
      states: ["idle", "walking", "thinking", "working", "reviewing", "blocked", "done"],
    },
  };
}

function unique(items = []) {
  return [...new Set((Array.isArray(items) ? items : []).map((item) => String(item || "").trim()).filter(Boolean))];
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function getDepartment(departmentId = "") {
  return DEPARTMENTS.find((item) => item.id === String(departmentId || "")) || null;
}

function getRoleTemplate(roleId = "") {
  return ROLE_TEMPLATES.find((item) => item.id === String(roleId || "")) || null;
}

function getCompatibilityEngine(stageKey = "") {
  return COMPATIBILITY_ENGINES.find((item) => item.stageKey === String(stageKey || "")) || null;
}

function createDefaultRoster(roleTemplates = ROLE_TEMPLATES) {
  return roleTemplates.map((template, index) => ({
    id: `employee_${template.id}`,
    roleId: template.id,
    departmentId: template.departmentId,
    displayName: template.displayName,
    title: template.title,
    executionProtocol: template.executionProtocol,
    specialization: template.specialization,
    legacyStageKey: template.legacyStageKey,
    spriteKey: template.spriteKey,
    avatar: clone(template.avatar),
    status: template.id === "ceo" ? "online" : "idle",
    officeOrder: index,
  }));
}

function normalizeOrganizationDirectory(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const departmentById = new Map(DEPARTMENTS.map((item) => [item.id, item]));
  const departments = (Array.isArray(source.departments) && source.departments.length ? source.departments : DEPARTMENTS)
    .map((item, index) => ({
      ...(departmentById.get(String(item?.id || "")) || {}),
      ...(item || {}),
      id: String(item?.id || `department_${index + 1}`),
      order: Number.isFinite(Number(item?.order)) ? Number(item.order) : index,
      enabled: item?.enabled !== false,
    }))
    .filter((item) => item.id && item.enabled !== false);
  const roleById = new Map(ROLE_TEMPLATES.map((item) => [item.id, item]));
  const roleTemplates = (Array.isArray(source.roleTemplates) && source.roleTemplates.length ? source.roleTemplates : ROLE_TEMPLATES)
    .map((item, index) => {
      const fallback = roleById.get(String(item?.id || "")) || {};
      const departmentId = String(item?.departmentId || fallback.departmentId || "");
      return {
        ...fallback,
        ...(item || {}),
        id: String(item?.id || `role_${index + 1}`),
        departmentId,
        executionProtocol: String(item?.executionProtocol || fallback.executionProtocol || UNIVERSAL_EXECUTION_PROTOCOL),
        specialization: String(item?.specialization || fallback.specialization || item?.id || `role_${index + 1}`),
        capabilities: unique(item?.capabilities || fallback.capabilities),
        accessScopes: unique(item?.accessScopes || fallback.accessScopes || DEPARTMENT_ACCESS_SCOPES[departmentId]),
        modelCapabilities: unique([
          ...BASE_MODEL_CAPABILITIES,
          ...(item?.modelCapabilities || fallback.modelCapabilities || DEPARTMENT_MODEL_CAPABILITIES[departmentId] || []),
        ]),
        concurrencyLimit: Math.max(1, Number(item?.concurrencyLimit || fallback.concurrencyLimit || 1)),
        costFactor: Math.max(0.1, Number(item?.costFactor || fallback.costFactor || 1)),
        enabled: item?.enabled !== false,
      };
    })
    .filter((item) => item.id && item.departmentId && item.enabled !== false);
  const normalizedDefaultRoster = createDefaultRoster(roleTemplates);
  const fallbackEmployeeByRole = new Map(normalizedDefaultRoster.map((item) => [item.roleId, item]));
  const rosterSource = Array.isArray(source.roster) && source.roster.length ? source.roster : normalizedDefaultRoster;
  const roster = rosterSource
    .map((item, index) => {
      const roleId = String(item?.roleId || "");
      const template = roleTemplates.find((candidate) => candidate.id === roleId) || {};
      const fallback = fallbackEmployeeByRole.get(roleId) || {};
      return {
        ...fallback,
        ...(item || {}),
        id: String(item?.id || `employee_${roleId || index + 1}`),
        roleId,
        departmentId: String(item?.departmentId || template.departmentId || fallback.departmentId || ""),
        displayName: String(item?.displayName || template.displayName || fallback.displayName || roleId),
        title: String(item?.title || template.title || fallback.title || roleId),
        status: String(item?.status || fallback.status || "idle"),
        enabled: item?.enabled !== false && !["disabled", "archived", "terminated"].includes(String(item?.status || "").toLowerCase()),
        concurrencyLimit: Math.max(1, Number(item?.concurrencyLimit || template.concurrencyLimit || 1)),
        officeOrder: Number.isFinite(Number(item?.officeOrder)) ? Number(item.officeOrder) : index,
        avatar: clone(item?.avatar || template.avatar || fallback.avatar || {}),
      };
    })
    .filter((item) => item.id && item.roleId && item.departmentId);
  return {
    version: String(source.version || ORGANIZATION_VERSION),
    id: String(source.id || "lamboo_default_company"),
    accountId: String(source.accountId || ""),
    name: String(source.name || "lamboo AI 公司"),
    departments,
    roleTemplates,
    roster,
    updatedAt: source.updatedAt || null,
  };
}

function buildOrganizationBlueprint(input = {}) {
  const directory = normalizeOrganizationDirectory(input);
  return {
    version: directory.version,
    id: directory.id,
    accountId: directory.accountId,
    name: directory.name,
    departments: clone(directory.departments),
    roleTemplates: clone(directory.roleTemplates),
    roster: clone(directory.roster),
    migration: { compatibilityEngines: clone(COMPATIBILITY_ENGINES) },
    office: {
      layout: "isometric-office.v1",
      animationSet: "lamboo-six-frame.v1",
      eventDriven: true,
      zones: directory.departments.map((department) => ({
        id: department.zone,
        departmentId: department.id,
        order: department.order,
      })),
    },
  };
}

function activeLoadByEmployee(organizationRuns = [], options = {}) {
  const loads = new Map();
  const excludeMissionId = String(options.excludeMissionId || "").trim();
  for (const run of Array.isArray(organizationRuns) ? organizationRuns : []) {
    if (excludeMissionId && String(run.missionId || "") === excludeMissionId) continue;
    if (!["queued", "waiting", "running", "working", "reviewing", "rework_required"].includes(String(run.status || "").toLowerCase())) continue;
    const employeeId = String(run.employeeId || run.agentInstanceId || "").trim();
    if (employeeId) loads.set(employeeId, (loads.get(employeeId) || 0) + 1);
  }
  return loads;
}

function registeredRoleCapabilities(roleTemplates = ROLE_TEMPLATES) {
  return new Set(roleTemplates.flatMap((template) => template.capabilities));
}

function permissionAllowed(template, permission = {}) {
  const required = String(permission.permission || permission.id || "").trim();
  if (!required) return true;
  const explicitRole = String(permission.role || "").trim().toLowerCase();
  if (explicitRole && ![
    String(template.id || "").toLowerCase(),
    String(template.departmentId || "").toLowerCase(),
    String(template.title || "").toLowerCase(),
  ].includes(explicitRole)) return false;
  const directScope = template.accessScopes.some((scope) => {
    if (scope === required || scope === "*") return true;
    if (scope.endsWith(":*") && required.startsWith(scope.slice(0, -1))) return true;
    return false;
  });
  if (directScope) return true;
  // Provider-specific OAuth/action scopes are enforced again by the tool
  // runtime. An integration-capable role may staff that task, but it still
  // cannot execute without the MissionPlan allowlist and provider approval.
  return Boolean(permission.capabilityId && template.accessScopes.includes("integration:execute"));
}

function scoreRoleForWorkPackage(template, workPackage = {}, context = {}) {
  const explicitRoleId = String(workPackage.roleId || "").trim();
  const explicitDepartmentId = String(workPackage.departmentId || "").trim();
  const explicitEmployeeId = String(workPackage.employeeId || workPackage.agentInstanceId || "").trim();
  const employee = context.employee || { id: `employee_${template.id}`, enabled: true };
  const employeeId = String(employee.id || `employee_${template.id}`);
  const activeLoads = context.activeLoads || new Map();
  const projectedLoads = context.projectedLoads || new Map();
  const currentLoad = (activeLoads.get(employeeId) || 0) + (projectedLoads.get(employeeId) || 0);
  const reasons = [];
  const rejectedBy = [];
  const strictStaffingConstraints = String(workPackage.staffingConstraintMode || context.staffingConstraintMode || "preferred") === "strict";

  if (template.id === "ceo") rejectedBy.push("CEO is the planner and cannot own an execution work package");
  if (employee.enabled === false) rejectedBy.push("employee is disabled");
  if (explicitEmployeeId && employeeId !== explicitEmployeeId) rejectedBy.push(`requires employee ${explicitEmployeeId}`);
  if (strictStaffingConstraints && explicitRoleId && template.id !== explicitRoleId) rejectedBy.push(`requires role ${explicitRoleId}`);
  if (strictStaffingConstraints && explicitDepartmentId && template.departmentId !== explicitDepartmentId) rejectedBy.push(`requires department ${explicitDepartmentId}`);

  const registryCapabilities = context.registryCapabilities || registeredRoleCapabilities();
  const roleRequirements = unique(workPackage.requiredCapabilities).filter((capability) => registryCapabilities.has(capability));
  const matchedCapabilities = roleRequirements.filter((capability) => template.capabilities.includes(capability));
  const missingCapabilities = roleRequirements.filter((capability) => !template.capabilities.includes(capability));
  if (roleRequirements.length && matchedCapabilities.length === 0 && !explicitRoleId) {
    rejectedBy.push(`matches none of the organizational capabilities: ${roleRequirements.join(", ")}`);
  }

  const requiredPermissions = workPackage.accessPolicy?.requiredPermissions || [];
  const deniedPermissions = requiredPermissions.filter((permission) => !permissionAllowed(template, permission));
  // Access scopes are a security boundary. Staffing is fail-closed by default;
  // callers may opt out only for an explicit read-only migration/preview path.
  if (deniedPermissions.length && context.enforceRolePermissions !== false) {
    rejectedBy.push(`role lacks access scopes: ${deniedPermissions.map((item) => item.permission || item.id).join(", ")}`);
  }

  const modelRequirements = unique(workPackage.modelRequirements?.capabilities);
  const missingModelCapabilities = modelRequirements.filter((capability) => !template.modelCapabilities.includes(capability));
  if (missingModelCapabilities.length && context.enforceModelCapabilities === true) {
    rejectedBy.push(`execution model lacks: ${missingModelCapabilities.join(", ")}`);
  }

  const concurrencyLimit = Math.max(1, Number(employee.concurrencyLimit || template.concurrencyLimit || 1));
  if (context.strictConcurrency === true && currentLoad >= concurrencyLimit) {
    rejectedBy.push(`employee is at concurrency limit ${concurrencyLimit}`);
  }

  const estimatedCost = Number(workPackage.budget?.estimatedTokens || 0) * Number(template.costFactor || 1);
  if (workPackage.budget?.maxTokens && estimatedCost > workPackage.budget.maxTokens) {
    rejectedBy.push(`estimated token load ${Math.ceil(estimatedCost)} exceeds package limit ${workPackage.budget.maxTokens}`);
  }

  let score = rejectedBy.length ? -1 : 0;
  if (score >= 0) {
    if (explicitRoleId && template.id === explicitRoleId) { score += 260; reasons.push("planner role preference"); }
    if (explicitDepartmentId && template.departmentId === explicitDepartmentId) { score += 140; reasons.push("planner department preference"); }
    reasons.push(`${template.executionProtocol} specialization=${template.specialization}`);
    if (matchedCapabilities.length) {
      score += matchedCapabilities.length * 80;
      reasons.push(`capability coverage ${matchedCapabilities.length}/${roleRequirements.length}`);
    } else if (!roleRequirements.length) {
      score += 20;
      reasons.push("no specialist capability constraint");
    }
    if (!missingCapabilities.length && roleRequirements.length) score += 40;
    if (!deniedPermissions.length && requiredPermissions.length) {
      score += 30;
      reasons.push("access policy satisfied");
    }
    if (!missingModelCapabilities.length && modelRequirements.length) {
      score += 30;
      reasons.push("model capability satisfied");
    } else if (missingModelCapabilities.length) {
      score -= missingModelCapabilities.length * 10;
      reasons.push(`model capability preference missing: ${missingModelCapabilities.join(", ")}`);
    }
    score -= currentLoad * 45;
    if (currentLoad) reasons.push(`availability penalty: ${currentLoad} active assignment(s)`);
    if (template.isDepartmentLead) score += 2;
  }

  return {
    roleId: template.id,
    departmentId: template.departmentId,
    employeeId,
    employeeName: String(employee.displayName || template.displayName || employeeId),
    score,
    eligible: score >= 0,
    matchedCapabilities,
    missingCapabilities,
    missingModelCapabilities,
    deniedPermissions: deniedPermissions.map((item) => item.permission || item.id),
    activeLoad: currentLoad,
    reasons,
    rejectedBy,
    estimatedTokenLoad: Math.ceil(estimatedCost),
    concurrencyLimit,
  };
}

function rankRolesForWorkPackage(workPackage = {}, options = {}) {
  const directory = normalizeOrganizationDirectory(options.directory || options.organizationDirectory || {});
  const context = {
    ...options,
    activeLoads: options.activeLoads || activeLoadByEmployee(options.organizationRuns, options),
    projectedLoads: options.projectedLoads || new Map(),
    registryCapabilities: options.registryCapabilities || registeredRoleCapabilities(directory.roleTemplates),
  };
  const templates = new Map(directory.roleTemplates.map((template) => [template.id, template]));
  return directory.roster
    .map((employee) => ({ employee, template: templates.get(employee.roleId) }))
    .filter((entry) => entry.template)
    .map(({ employee, template }) => ({
      employee,
      template,
      decision: scoreRoleForWorkPackage(template, workPackage, { ...context, employee }),
    }))
    .sort((a, b) => b.decision.score - a.decision.score || a.template.id.localeCompare(b.template.id));
}

function selectRoleForTask(task = {}, options = {}) {
  const graph = buildWorkPackageGraph({ id: "single_task", tasks: [task] }, { generatedAt: options.generatedAt });
  const workPackage = graph.nodes[0] || task;
  const ranked = rankRolesForWorkPackage(workPackage, options).filter((entry) => entry.decision.eligible);
  if (ranked.length) return { ...ranked[0].template, selectedEmployee: clone(ranked[0].employee) };
  return null;
}

function staffMissionPlan(plan = {}, options = {}) {
  const graph = buildWorkPackageGraph(plan, { generatedAt: options.generatedAt });
  const taskById = new Map((Array.isArray(plan.tasks) ? plan.tasks : []).map((task) => [String(task.id || ""), task]));
  const activeLoads = activeLoadByEmployee(options.organizationRuns, options);
  const layerByWorkPackageId = new Map(
    (graph.layers || []).flatMap((layer, layerIndex) => layer.map((workPackageId) => [workPackageId, layerIndex])),
  );
  const projectedLoadsByLayer = new Map();
  const assignments = [];
  const decisions = [];
  const staffedByTaskId = new Map();

  for (const workPackageId of graph.topologicalOrder) {
    const workPackage = graph.nodes.find((node) => node.id === workPackageId);
    if (!workPackage) continue;
    const layerIndex = layerByWorkPackageId.get(workPackageId) || 0;
    if (!projectedLoadsByLayer.has(layerIndex)) projectedLoadsByLayer.set(layerIndex, new Map());
    const projectedLoads = projectedLoadsByLayer.get(layerIndex);
    const ranked = rankRolesForWorkPackage(workPackage, {
      ...options,
      activeLoads,
      projectedLoads,
    });
    const selected = ranked.find((entry) => entry.decision.eligible) || null;
    const decision = {
      workPackageId,
      status: selected ? "assigned" : "blocked",
      selectedRoleId: selected?.template.id || "",
      selectedEmployeeId: selected?.decision.employeeId || "",
      selectedScore: selected?.decision.score ?? null,
      explanation: selected?.decision.reasons || [],
      candidates: ranked.slice(0, 5).map((entry) => entry.decision),
      blockedReason: selected ? "" : "No registered employee satisfies the work package constraints.",
    };
    decisions.push(decision);
    if (!selected) continue;
    const template = selected.template;
    const employee = selected.employee || {};
    projectedLoads.set(selected.decision.employeeId, (projectedLoads.get(selected.decision.employeeId) || 0) + 1);
    const assignment = {
      id: `assignment_${workPackageId}`,
      taskId: workPackageId,
      workPackageId,
      departmentId: template.departmentId,
      roleId: template.id,
      agentInstanceId: selected.decision.employeeId,
      agentName: employee.displayName || template.displayName,
      roleTitle: employee.title || template.title,
      executionProtocol: workPackage.executionProtocol || template.executionProtocol,
      specialization: template.specialization,
      legacyStageKey: workPackage.legacyStageKey || template.legacyStageKey,
      spriteKey: template.spriteKey,
      employeeConcurrencyLimit: selected.decision.concurrencyLimit,
      graphLayer: layerIndex,
      requiredCapabilities: unique(workPackage.requiredCapabilities),
      status: String(taskById.get(workPackage.sourceTaskId)?.status || "planned"),
      decision,
    };
    assignments.push(assignment);
    staffedByTaskId.set(workPackage.sourceTaskId, assignment);
  }

  const staffedTasks = (Array.isArray(plan.tasks) ? plan.tasks : []).map((task, index) => {
    const assignment = staffedByTaskId.get(String(task.id || `work_package_${index + 1}`));
    if (!assignment) return { ...task };
    const node = graph.nodes.find((item) => item.id === assignment.workPackageId);
    return {
      ...task,
      departmentId: assignment.departmentId,
      roleId: assignment.roleId,
      assignedAgentId: assignment.agentInstanceId,
      assignedAgentName: assignment.agentName,
      assignedRoleTitle: assignment.roleTitle,
      requiredCapabilities: assignment.requiredCapabilities,
      outputContract: node?.outputContract,
      acceptanceContract: node?.acceptanceContract,
      budget: node?.budget,
      accessPolicy: node?.accessPolicy,
      modelRequirements: node?.modelRequirements,
    };
  });
  const blocked = decisions.filter((decision) => decision.status === "blocked");
  return {
    ...plan,
    planVersion: String(plan.planVersion || plan.plan_version || "mission-plan.v2"),
    tasks: staffedTasks,
    workPackageGraph: graph,
    staffing: {
      version: "staffing.v2",
      status: !graph.nodes.length ? "ceo_only" : blocked.length || graph.validation.status !== "ready" ? "blocked" : "staffed",
      assignments,
      decisions,
      blocked,
      activeDepartmentIds: unique(assignments.map((item) => item.departmentId)),
      activeAgentIds: unique(assignments.map((item) => item.agentInstanceId)),
    },
  };
}

function timeValue(value) {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function missionPlanFromRecord(mission = {}) {
  const latestFollowUp = Array.isArray(mission.followUps) ? mission.followUps[0] : null;
  return latestFollowUp?.missionPlan || mission.missionPlan || mission.ceoDispatch?.missionPlan || null;
}

function normalizedExecutionStatus(value = "") {
  const status = String(value || "").trim().toLowerCase();
  if (/failed|error|blocked|rejected/.test(status)) return "blocked";
  if (/done|ready|completed|success|passed|auto_completed/.test(status)) return "done";
  if (/running|executing|dispatch|generating|processing|in_progress/.test(status)) return "working";
  if (/queued|waiting|pending|planned|review/.test(status)) return "thinking";
  return "idle";
}

function missionRuntimeIsActive(mission = {}) {
  const rawStatus = String(mission.status || "").trim().toLowerCase();
  if (/^(?:blocked|failed|error|rejected|done|ready|completed|success|passed|auto_completed|answered|waiting_input|needs_input|paused|cancelled|canceled)$/.test(rawStatus)) {
    return false;
  }
  const plan = missionPlanFromRecord(mission) || {};
  const missingInformation = Array.isArray(plan.missingInformation) ? plan.missingInformation.filter(Boolean) : [];
  if (plan.requiresUserInput === true && missingInformation.length) return false;
  if (String(plan.verification?.status || "").toLowerCase() === "blocked") return false;
  return ["working", "thinking"].includes(normalizedExecutionStatus(rawStatus));
}

function activeMissionRecord(missions = [], agentRuns = []) {
  const sorted = [...missions].sort((a, b) => timeValue(b.updatedAt || b.createdAt) - timeValue(a.updatedAt || a.createdAt));
  const candidates = sorted.filter((mission) => missionRuntimeIsActive(mission));
  const activeRunMissionIds = new Set(
    agentRuns
      .filter((run) => ["working", "thinking"].includes(normalizedExecutionStatus(run.status)))
      .map((run) => String(run.missionId || ""))
      .filter(Boolean),
  );
  return candidates.find((mission) => activeRunMissionIds.has(String(mission.id || "")))
    || candidates[0]
    || null;
}

function runForAssignment(agentRuns = [], missionId = "", assignment = {}, organizationRuns = []) {
  const specialistMatching = organizationRuns
    .filter((run) => String(run.missionId || "") === String(missionId || ""))
    .filter((run) => String(run.taskId || "") === String(assignment.taskId || ""))
    .sort((a, b) => timeValue(b.updatedAt || b.completedAt || b.startedAt) - timeValue(a.updatedAt || a.completedAt || a.startedAt));
  if (specialistMatching.length) return specialistMatching[0];
  const matching = agentRuns
    .filter((run) => String(run.missionId || "") === String(missionId || ""))
    .filter((run) => {
      if (run.taskId && assignment.taskId) return String(run.taskId) === String(assignment.taskId);
      return String(run.stageKey || "") === String(assignment.legacyStageKey || "");
    })
    .sort((a, b) => timeValue(b.updatedAt || b.completedAt || b.startedAt) - timeValue(a.updatedAt || a.completedAt || a.startedAt));
  return matching[0] || null;
}

function eventTypeForStatus(status = "") {
  return {
    blocked: "work_blocked",
    done: "work_completed",
    working: "work_started",
    thinking: "work_queued",
    idle: "work_updated",
  }[status] || "work_updated";
}

function dependencyIds(task = {}) {
  const dependencies = task.dependsOn || task.depends_on || task.dependencies || [];
  return unique(Array.isArray(dependencies) ? dependencies : [dependencies]);
}

function runtimeRevision(payload = {}) {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

function buildOrganizationRuntimeState(data = {}) {
  const organization = buildOrganizationBlueprint(data.organizationDirectory || {});
  const missions = Array.isArray(data.missions) ? data.missions : [];
  const agentRuns = Array.isArray(data.agentRuns) ? data.agentRuns : [];
  const organizationRuns = Array.isArray(data.organizationRuns) ? data.organizationRuns : [];
  const activeMission = activeMissionRecord(missions, agentRuns);
  const activePlan = activeMission ? staffMissionPlan(missionPlanFromRecord(activeMission) || {}, {
    organizationRuns,
    directory: organization,
    strictConcurrency: true,
    excludeMissionId: activeMission.id,
  }) : null;
  const tasks = Array.isArray(activePlan?.tasks) ? activePlan.tasks : [];
  const baseAssignments = Array.isArray(activePlan?.staffing?.assignments) ? activePlan.staffing.assignments : [];
  const taskById = new Map(tasks.map((task) => [String(task.id || ""), task]));

  const assignments = baseAssignments.map((assignment) => {
    const task = taskById.get(String(assignment.taskId || "")) || {};
    const run = runForAssignment(agentRuns, activeMission?.id, assignment, organizationRuns);
    const status = normalizedExecutionStatus(run?.status || task.status || assignment.status || "planned");
    return {
      ...assignment,
      status: status === "working" && assignment.requiredCapabilities.some((capability) => /review|acceptance|validation|testing/.test(capability)) ? "reviewing" : status,
      missionId: String(activeMission?.id || ""),
      taskGoal: String(task.goal || task.expectedOutput || task.expected_output || ""),
      expectedOutput: String(task.expectedOutput || task.expected_output || ""),
      dependsOn: dependencyIds(task),
      runId: String(run?.id || ""),
      runStatus: String(run?.status || ""),
      updatedAt: run?.updatedAt || run?.completedAt || run?.startedAt || activeMission?.updatedAt || activeMission?.createdAt || "",
    };
  });

  const assignmentByTaskId = new Map(assignments.map((assignment) => [String(assignment.taskId || ""), assignment]));
  const employeeStates = {};
  for (const employee of organization.roster) {
    const assignment = assignments.find((item) => item.agentInstanceId === employee.id) || null;
    const status = employee.roleId === "ceo"
      ? (activeMission ? "working" : "online")
      : (assignment?.status || "idle");
    employeeStates[employee.id] = {
      employeeId: employee.id,
      roleId: employee.roleId,
      departmentId: employee.departmentId,
      status,
      missionId: assignment?.missionId || String(activeMission?.id || ""),
      assignmentId: assignment?.id || "",
      taskId: assignment?.taskId || "",
      currentTask: assignment?.taskGoal || "",
      expectedOutput: assignment?.expectedOutput || "",
      runId: assignment?.runId || "",
      updatedAt: assignment?.updatedAt || activeMission?.updatedAt || "",
    };
  }

  const handoffs = [];
  for (const target of assignments) {
    for (const dependencyId of target.dependsOn || []) {
      const source = assignmentByTaskId.get(String(dependencyId || ""));
      if (!source || source.departmentId === target.departmentId) continue;
      if (source.status !== "done" || !["thinking", "working", "reviewing"].includes(target.status)) continue;
      handoffs.push({
        id: `handoff_${source.taskId}_${target.taskId}`,
        missionId: target.missionId,
        fromAssignmentId: source.id,
        toAssignmentId: target.id,
        fromEmployeeId: source.agentInstanceId,
        toEmployeeId: target.agentInstanceId,
        fromDepartmentId: source.departmentId,
        toDepartmentId: target.departmentId,
        status: "in_transit",
        label: `${source.agentName} -> ${target.agentName}`,
        updatedAt: target.updatedAt || source.updatedAt || "",
      });
    }
  }

  const assignmentByStage = new Map(assignments.map((assignment) => [assignment.legacyStageKey, assignment]).filter(([stageKey]) => stageKey));
  const assignmentByTask = new Map(assignments.map((assignment) => [assignment.taskId, assignment]));
  const eventRuns = activeMission
    ? (organizationRuns.some((run) => String(run.missionId || "") === String(activeMission.id || ""))
      ? organizationRuns
      : agentRuns)
    : [];
  const events = eventRuns
    .filter((run) => !activeMission || String(run.missionId || "") === String(activeMission.id || ""))
    .slice()
    .sort((a, b) => timeValue(b.updatedAt || b.completedAt || b.startedAt) - timeValue(a.updatedAt || a.completedAt || a.startedAt))
    .slice(0, 40)
    .map((run) => {
      const status = normalizedExecutionStatus(run.status);
      const assignment = assignmentByTask.get(String(run.taskId || ""))
        || assignmentByStage.get(String(run.stageKey || ""))
        || null;
      return {
        id: `org_event_${String(run.id || runtimeRevision(run))}_${status}`,
        type: eventTypeForStatus(status),
        missionId: String(run.missionId || ""),
        runId: String(run.id || ""),
        employeeId: assignment?.agentInstanceId || "",
        departmentId: assignment?.departmentId || "",
        taskId: assignment?.taskId || String(run.taskId || ""),
        status,
        occurredAt: run.updatedAt || run.completedAt || run.startedAt || "",
      };
    });

  const revisionPayload = {
    activeMissionId: String(activeMission?.id || ""),
    missionStatus: String(activeMission?.status || ""),
    assignments: assignments.map((item) => [item.id, item.status, item.runId, item.updatedAt]),
    handoffs: handoffs.map((item) => [item.id, item.status, item.updatedAt]),
  };
  organization.runtime = {
    version: "organization-runtime.v1",
    revision: runtimeRevision(revisionPayload),
    generatedAt: new Date().toISOString(),
    activeMissionId: String(activeMission?.id || ""),
    activeMissionTitle: String(activeMission?.title || activeMission?.goal || activeMission?.prompt || ""),
    assignments,
    employeeStates,
    events,
    handoffs,
    metrics: {
      activeEmployees: Object.values(employeeStates).filter((item) => !["idle", "online", "done"].includes(item.status)).length,
      workingDepartments: unique(assignments.filter((item) => !["idle", "done"].includes(item.status)).map((item) => item.departmentId)).length,
      completedAssignments: assignments.filter((item) => item.status === "done").length,
      blockedAssignments: assignments.filter((item) => item.status === "blocked").length,
    },
  };
  return organization;
}

function organizationContextForModel(input = {}) {
  const directory = normalizeOrganizationDirectory(input);
  return {
    version: directory.version,
    departments: directory.departments.map((department) => ({
      id: department.id,
      name: department.name,
      charter: department.charter,
    })),
    roles: directory.roleTemplates.filter((template) => template.id !== "ceo").map((template) => ({
      id: template.id,
      title: template.title,
      departmentId: template.departmentId,
      executionProtocol: template.executionProtocol,
      specialization: template.specialization,
      capabilities: clone(template.capabilities),
      accessScopes: clone(template.accessScopes),
      modelCapabilities: clone(template.modelCapabilities),
      concurrencyLimit: template.concurrencyLimit,
    })),
    plannerContract: {
      instruction: "Declare work-package capabilities, dependencies, output contracts, acceptance contracts, permissions, and budgets. StaffingEngine selects the registered employee; do not route by request keywords.",
      execution: "Every staffed work package runs through universal-agent.v1 with the selected role specialization. Legacy stage metadata is excluded from staffing and execution decisions.",
    },
  };
}

module.exports = {
  ORGANIZATION_VERSION,
  buildOrganizationBlueprint,
  buildOrganizationRuntimeState,
  createDefaultRoster,
  getCompatibilityEngine,
  getDepartment,
  getRoleTemplate,
  normalizeOrganizationDirectory,
  organizationContextForModel,
  rankRolesForWorkPackage,
  selectRoleForTask,
  staffMissionPlan,
};
