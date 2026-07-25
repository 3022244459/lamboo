const os = require("os");
const path = require("path");

const { buildEnterpriseSecurityState } = require("../enterprise-security");

const SUBSCRIPTION_PLANS = {
  free: {
    id: "free",
    label: "Free",
    monthlyTokens: 50000,
    seats: 1,
    localRuntime: false,
    longRunningTasks: false,
    enterpriseAudit: false,
  },
  plus: {
    id: "plus",
    label: "Plus",
    monthlyTokens: 500000,
    seats: 1,
    localRuntime: false,
    longRunningTasks: false,
    enterpriseAudit: false,
  },
  pro: {
    id: "pro",
    label: "Pro",
    monthlyTokens: 3000000,
    seats: 1,
    localRuntime: true,
    longRunningTasks: true,
    enterpriseAudit: false,
  },
  business: {
    id: "business",
    label: "Business",
    monthlyTokens: 12000000,
    seats: 10,
    localRuntime: true,
    longRunningTasks: true,
    enterpriseAudit: true,
  },
  enterprise: {
    id: "enterprise",
    label: "Enterprise",
    monthlyTokens: 50000000,
    seats: 50,
    localRuntime: true,
    longRunningTasks: true,
    enterpriseAudit: true,
    byok: true,
    privateDeployment: true,
  },
};

const PLAN_ORDER = ["free", "plus", "pro", "business", "enterprise"];

const PLAN_LIMITS = {
  free: {
    maxAttachmentBytes: 5 * 1024 * 1024,
    maxAttachmentsPerMission: 3,
    maxWatchMissions: 0,
    maxVideoSeconds: 0,
    maxVideoTasksPerMonth: 0,
    maxAppBuildsPerMonth: 0,
    maxDocumentPages: 20,
  },
  plus: {
    maxAttachmentBytes: 20 * 1024 * 1024,
    maxAttachmentsPerMission: 3,
    maxWatchMissions: 0,
    maxVideoSeconds: 0,
    maxVideoTasksPerMonth: 0,
    maxAppBuildsPerMonth: 1,
    maxDocumentPages: 80,
  },
  pro: {
    maxAttachmentBytes: 80 * 1024 * 1024,
    maxAttachmentsPerMission: 3,
    maxWatchMissions: 5,
    maxVideoSeconds: 45,
    maxVideoTasksPerMonth: 10,
    maxAppBuildsPerMonth: 20,
    maxDocumentPages: 300,
  },
  business: {
    maxAttachmentBytes: 250 * 1024 * 1024,
    maxAttachmentsPerMission: 10,
    maxWatchMissions: 30,
    maxVideoSeconds: 120,
    maxVideoTasksPerMonth: 60,
    maxAppBuildsPerMonth: 120,
    maxDocumentPages: 1500,
  },
  enterprise: {
    maxAttachmentBytes: 1024 * 1024 * 1024,
    maxAttachmentsPerMission: 25,
    maxWatchMissions: 500,
    maxVideoSeconds: 600,
    maxVideoTasksPerMonth: 1000,
    maxAppBuildsPerMonth: 1000,
    maxDocumentPages: 10000,
  },
};

const SKILL_MIN_PLANS = {
  composio_external_apps: "pro",
  google_workspace: "plus",
  document_office: "free",
  artifact_verification: "free",
  complaint_intake_normalizer: "free",
  enterprise_context_retrieval: "free",
  resolution_policy_planner: "free",
  governed_business_action: "pro",
  case_delivery_packager: "free",
  azure_document_intelligence: "business",
  firecrawl_web_access: "pro",
  webapp_testing: "pro",
  cloudflare_runtime: "pro",
  vercel_runtime: "pro",
  netlify_runtime: "pro",
  courier_notifications: "plus",
  sentry_observability: "business",
  remotion_video: "pro",
  typefully_social: "pro",
  better_auth_identity: "business",
  douyin_group_digest: "pro",
};

const FEATURE_MIN_PLANS = {
  basic_chat: "free",
  local_file_processing: "free",
  document_processing: "free",
  email_delivery: "plus",
  app_generation: "pro",
  long_running_watch: "pro",
  public_deployment: "pro",
  video_generation: "pro",
  social_publishing: "pro",
  external_connectors: "pro",
  enterprise_document_ai: "business",
  audit_log: "business",
  team_workspace: "business",
  byok: "enterprise",
  private_deployment: "enterprise",
};

const LOCAL_DATA_CLASSES = [
  "uploads",
  "outputs",
  "knowledge",
  "documentSources",
  "vectorIndex",
  "integrationSecrets",
  "runtimeLogs",
];

const CLOUD_DATA_CLASSES = [
  "account",
  "subscription",
  "tokenUsage",
  "modelCalls",
  "sanitizedMissionContext",
  "nonSensitiveAuditSummary",
];

const NEVER_UPLOAD_CLASSES = [
  "rawCrmDatabase",
  "rawMailboxArchive",
  "rawBackendCookies",
  "smtpPassword",
  "oauthRefreshToken",
  "privateKey",
  "fullCustomerTable",
];

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return value === true || value === "true" || value === "1" || value === 1 || value === "on";
}

function planFor(value = "") {
  const key = String(value || "free").trim().toLowerCase();
  return SUBSCRIPTION_PLANS[key] || SUBSCRIPTION_PLANS.free;
}

function normalizePlanId(value = "") {
  return planFor(value).id;
}

function planRank(value = "") {
  const index = PLAN_ORDER.indexOf(normalizePlanId(value));
  return index < 0 ? 0 : index;
}

function isPlanAtLeast(planId = "", minimumPlanId = "free") {
  return planRank(planId) >= planRank(minimumPlanId);
}

function getPlanLimits(planId = "") {
  const id = normalizePlanId(planId);
  return { ...PLAN_LIMITS[id] };
}

function getPlanEntitlements(planId = "") {
  const plan = planFor(planId);
  const limits = getPlanLimits(plan.id);
  const allowedSkills = Object.entries(SKILL_MIN_PLANS)
    .filter(([, requiredPlan]) => isPlanAtLeast(plan.id, requiredPlan))
    .map(([skillId]) => skillId);
  const allowedFeatures = Object.entries(FEATURE_MIN_PLANS)
    .filter(([, requiredPlan]) => isPlanAtLeast(plan.id, requiredPlan))
    .map(([featureId]) => featureId);
  return {
    plan: plan.id,
    label: plan.label,
    rank: planRank(plan.id),
    monthlyTokens: plan.monthlyTokens,
    seats: plan.seats,
    limits,
    allowedSkills,
    allowedFeatures,
    skillRequirements: { ...SKILL_MIN_PLANS },
    featureRequirements: { ...FEATURE_MIN_PLANS },
  };
}

function requiredPlanForSkill(skillId = "") {
  const id = String(skillId || "").trim().toLowerCase();
  return SKILL_MIN_PLANS[id] || "pro";
}

function requiredPlanForFeature(featureId = "") {
  const id = String(featureId || "").trim().toLowerCase();
  return FEATURE_MIN_PLANS[id] || "pro";
}

function normalizeEntitlementList(values = []) {
  return [...new Set((Array.isArray(values) ? values : [values])
    .map((item) => String(item || "").trim().toLowerCase())
    .filter(Boolean))];
}

function checkPlanEntitlements(planId = "", usage = {}) {
  const plan = planFor(planId);
  const entitlements = getPlanEntitlements(plan.id);
  const limits = entitlements.limits;
  const issues = [];
  const skillIds = normalizeEntitlementList(usage.skillIds || usage.requiredSkills || []);
  const features = normalizeEntitlementList(usage.features || []);

  for (const skillId of skillIds) {
    const requiredPlan = requiredPlanForSkill(skillId);
    if (!isPlanAtLeast(plan.id, requiredPlan)) {
      issues.push({
        code: "PLAN_SKILL_NOT_INCLUDED",
        target: skillId,
        currentPlan: plan.id,
        requiredPlan,
        message: `${skillId} requires ${requiredPlan} plan or above.`,
      });
    }
  }

  for (const featureId of features) {
    const requiredPlan = requiredPlanForFeature(featureId);
    if (!isPlanAtLeast(plan.id, requiredPlan)) {
      issues.push({
        code: "PLAN_FEATURE_NOT_INCLUDED",
        target: featureId,
        currentPlan: plan.id,
        requiredPlan,
        message: `${featureId} requires ${requiredPlan} plan or above.`,
      });
    }
  }

  const attachmentBytes = Math.max(0, Number(usage.attachmentBytes || 0));
  if (attachmentBytes > limits.maxAttachmentBytes) {
    issues.push({
      code: "PLAN_ATTACHMENT_SIZE_LIMIT",
      target: "attachments",
      currentPlan: plan.id,
      requiredPlan: nextPlanForLimit(plan.id, "maxAttachmentBytes", attachmentBytes),
      limit: limits.maxAttachmentBytes,
      actual: attachmentBytes,
      message: `Attachment size exceeds ${plan.label} plan limit.`,
    });
  }

  const attachmentCount = Math.max(0, Number(usage.attachmentCount || 0));
  if (attachmentCount > limits.maxAttachmentsPerMission) {
    issues.push({
      code: "PLAN_ATTACHMENT_COUNT_LIMIT",
      target: "attachments",
      currentPlan: plan.id,
      requiredPlan: nextPlanForLimit(plan.id, "maxAttachmentsPerMission", attachmentCount),
      limit: limits.maxAttachmentsPerMission,
      actual: attachmentCount,
      message: `Attachment count exceeds ${plan.label} plan limit.`,
    });
  }

  const createsWatchMission = Boolean(usage.createsWatchMission);
  const watchMissionCount = Math.max(0, Number(usage.watchMissionCount || 0));
  if (createsWatchMission && watchMissionCount + 1 > limits.maxWatchMissions) {
    issues.push({
      code: "PLAN_WATCH_MISSION_LIMIT",
      target: "watch_missions",
      currentPlan: plan.id,
      requiredPlan: nextPlanForLimit(plan.id, "maxWatchMissions", watchMissionCount + 1),
      limit: limits.maxWatchMissions,
      actual: watchMissionCount + 1,
      message: `Watch Mission count exceeds ${plan.label} plan limit.`,
    });
  }

  const videoSeconds = Math.max(0, Number(usage.videoSeconds || 0));
  if (videoSeconds > limits.maxVideoSeconds) {
    issues.push({
      code: "PLAN_VIDEO_DURATION_LIMIT",
      target: "video",
      currentPlan: plan.id,
      requiredPlan: nextPlanForLimit(plan.id, "maxVideoSeconds", videoSeconds),
      limit: limits.maxVideoSeconds,
      actual: videoSeconds,
      message: `Video duration exceeds ${plan.label} plan limit.`,
    });
  }

  const createsVideoTask = Boolean(
    usage.createsVideoTask
      || videoSeconds > 0
      || skillIds.includes("remotion_video")
      || features.includes("video_generation"),
  );
  const videoTasksThisMonth = Math.max(0, Number(usage.videoTasksThisMonth || 0));
  if (createsVideoTask && videoTasksThisMonth + 1 > limits.maxVideoTasksPerMonth) {
    issues.push({
      code: "PLAN_VIDEO_TASK_LIMIT",
      target: "video_tasks",
      currentPlan: plan.id,
      requiredPlan: nextPlanForLimit(plan.id, "maxVideoTasksPerMonth", videoTasksThisMonth + 1),
      limit: limits.maxVideoTasksPerMonth,
      actual: videoTasksThisMonth + 1,
      message: `Video task count exceeds ${plan.label} plan limit.`,
    });
  }

  const createsAppBuild = Boolean(
    usage.createsAppBuild
      || skillIds.includes("cloudflare_runtime")
      || features.includes("app_generation")
      || features.includes("app_build"),
  );
  const appBuildsThisMonth = Math.max(0, Number(usage.appBuildsThisMonth || 0));
  if (createsAppBuild && appBuildsThisMonth + 1 > limits.maxAppBuildsPerMonth) {
    issues.push({
      code: "PLAN_APP_BUILD_LIMIT",
      target: "app_builds",
      currentPlan: plan.id,
      requiredPlan: nextPlanForLimit(plan.id, "maxAppBuildsPerMonth", appBuildsThisMonth + 1),
      limit: limits.maxAppBuildsPerMonth,
      actual: appBuildsThisMonth + 1,
      message: `App build count exceeds ${plan.label} plan limit.`,
    });
  }

  return {
    ok: issues.length === 0,
    plan: plan.id,
    label: plan.label,
    entitlements,
    issues,
  };
}

function nextPlanForLimit(currentPlanId = "", limitKey = "", actual = 0) {
  const currentRank = planRank(currentPlanId);
  const target = Number(actual || 0);
  for (const planId of PLAN_ORDER.slice(currentRank + 1)) {
    if (Number(PLAN_LIMITS[planId]?.[limitKey] || 0) >= target) return planId;
  }
  return "enterprise";
}

function countConfiguredIntegrations(profile = {}) {
  const integrations = profile.integrations || {};
  return Object.values(integrations).filter((config) => {
    if (!config || typeof config !== "object") return false;
    if (config.enabled === false || config.enabled === "false") return false;
    return Boolean(
      config.apiKey
        || config.accessToken
        || config.refreshToken
        || config.clientId
        || config.serviceAccountJson
        || config.webhookUrl
        || config.endpoint,
    );
  }).length;
}

function estimateTextTokens(text = "") {
  const raw = String(text || "");
  if (!raw.trim()) return 0;
  const cjk = (raw.match(/[\u3400-\u9fff]/g) || []).length;
  const nonCjk = Math.max(0, raw.length - cjk);
  return Math.max(1, Math.ceil(cjk * 0.75 + nonCjk / 4));
}

function estimateAttachmentTokens(attachments = []) {
  const safeAttachments = Array.isArray(attachments) ? attachments : [];
  return safeAttachments.reduce((sum, attachment) => {
    const size = Number(attachment.size || attachment.bytes || 0);
    const kind = String(attachment.kind || attachment.mime || attachment.type || "").toLowerCase();
    if (/image/.test(kind)) return sum + 1500;
    if (/pdf|word|docx|sheet|excel|xlsx|csv|text|markdown/.test(kind)) {
      return sum + Math.min(12000, Math.max(600, Math.ceil(size / 900)));
    }
    return sum + Math.min(4000, Math.max(200, Math.ceil(size / 1200)));
  }, 0);
}

function estimateMissionTokens(input = {}) {
  const safeInput = input && typeof input === "object" ? input : {};
  const promptTokens = estimateTextTokens(safeInput.prompt || safeInput.content || "");
  const attachmentTokens = estimateAttachmentTokens(safeInput.attachments || []);
  const contextTokens = estimateTextTokens(safeInput.context || "");
  const outputReserve = Math.max(800, Math.ceil((promptTokens + attachmentTokens + contextTokens) * 0.35));
  return {
    promptTokens,
    attachmentTokens,
    contextTokens,
    outputReserve,
    estimatedTotalTokens: promptTokens + attachmentTokens + contextTokens + outputReserve,
  };
}

function buildModelGatewayStatus(data = {}, env = process.env) {
  const plan = planFor(data.hybrid?.subscription?.plan || env.APP_SUBSCRIPTION_PLAN || "pro");
  const usage = data.hybrid?.usage || {};
  const usedTokens = Math.max(0, Number(usage.monthlyTokensUsed || usage.tokensUsed || 0));
  const monthlyTokens = Math.max(1, Number(data.hybrid?.subscription?.monthlyTokens || env.APP_MONTHLY_TOKEN_LIMIT || plan.monthlyTokens));
  const providers = [
    { id: "deepseek", label: "DeepSeek", configured: Boolean(env.DEEPSEEK_API_KEY), model: env.DEEPSEEK_MODEL || "deepseek-v4-pro" },
    { id: "openai", label: "OpenAI", configured: Boolean(env.OPENAI_API_KEY), model: env.OPENAI_MODEL || "gpt-5.5" },
    { id: "gemini", label: "Gemini", configured: Boolean(env.GEMINI_API_KEY), model: env.GEMINI_MODEL || "gemini-3.1-flash-lite" },
  ];
  return {
    status: providers.some((item) => item.configured) ? "ready" : "needs_config",
    subscription: {
      plan: plan.id,
      label: plan.label,
      monthlyTokens,
      usedTokens,
      remainingTokens: Math.max(0, monthlyTokens - usedTokens),
      usagePercent: Math.min(100, Math.round((usedTokens / monthlyTokens) * 100)),
      seats: Number(data.hybrid?.subscription?.seats || plan.seats),
      features: {
        localRuntime: Boolean(plan.localRuntime),
        longRunningTasks: Boolean(plan.longRunningTasks),
        enterpriseAudit: Boolean(plan.enterpriseAudit),
        byok: Boolean(plan.byok),
        privateDeployment: Boolean(plan.privateDeployment),
      },
      entitlements: getPlanEntitlements(plan.id),
    },
    providers: providers.map((item) => ({
      ...item,
      apiKey: item.configured ? "<configured>" : "",
    })),
    policy: {
      ownerApiKeysExposedToClient: false,
      modelCallsGoThroughGateway: true,
      quotaEnforcedBeforePlanning: true,
    },
  };
}

function buildLocalRuntimeStatus(data = {}, env = process.env, paths = {}) {
  const profile = data.profile || {};
  const configuredIntegrations = countConfiguredIntegrations(profile);
  const runtimeMode = env.DESKTOP_RUNTIME === "1" || env.DESKTOP_RUNTIME === "true" ? "desktop_runtime" : "web_dev_runtime";
  const dataDir = paths.dataDir || path.join(process.cwd(), "data");
  return {
    status: "ready",
    mode: runtimeMode,
    platform: {
      os: os.platform(),
      arch: os.arch(),
      hostname: os.hostname(),
    },
    storage: {
      database: path.join(dataDir, "workflow-data.json"),
      uploads: paths.uploadDir || path.join(dataDir, "uploads"),
      outputs: paths.outputsDir || path.join(process.cwd(), "outputs"),
      published: paths.publishedDir || path.join(dataDir, "published"),
    },
    connectors: {
      configuredCount: configuredIntegrations,
      emailReady: Boolean(profile.email?.enabled && profile.email?.username && profile.email?.smtpPassword),
      notificationReady: Boolean(profile.notifications?.enabled && profile.notifications?.webhookUrl),
      deploymentReady: Boolean(profile.deployment?.enabled && profile.deployment?.host && profile.deployment?.domain),
    },
    localCapabilities: [
      "file_read_write",
      "document_parse",
      "document_generate",
      "local_deliverables",
      "local_audit_log",
      "scheduled_watch_runner",
      "connector_runtime",
    ],
  };
}

function buildPrivacyBoundary(data = {}) {
  const sourceCounts = {
    uploads: (data.attachments || []).length,
    documents: (data.documentSources || []).length,
    dataSources: (data.dataSources || []).length,
    knowledge: (data.knowledgeDocuments || []).length,
  };
  return {
    strategy: "local_first_minimum_context",
    localOnly: LOCAL_DATA_CLASSES,
    cloudAllowed: CLOUD_DATA_CLASSES,
    neverUpload: NEVER_UPLOAD_CLASSES,
    sourceCounts,
    modelContextRule: "Only sanitized snippets, citations, and mission-relevant fragments should be sent to the cloud model gateway.",
    userVisiblePromise: "企业原始文件、账号密钥和后台数据默认留在本机；云端只处理完成任务所需的最小上下文。",
  };
}

function buildSecurityAuditState(data = {}) {
  const modelCalls = Array.isArray(data.modelGateway?.calls) ? data.modelGateway.calls : [];
  const tokenEvents = Array.isArray(data.accountControl?.usage?.events) ? data.accountControl.usage.events : [];
  const billingOrders = Array.isArray(data.billing?.orders) ? data.billing.orders : [];
  const skillRuns = Array.isArray(data.toolRuns) ? data.toolRuns : [];
  const lastModelCall = modelCalls[0] || null;
  return {
    status: "ready",
    storage: "local_runtime",
    retentionDays: Number(data.enterprise?.auditPolicy?.retentionDays || 180),
    sources: {
      modelCalls: modelCalls.length,
      tokenUsageEvents: tokenEvents.length,
      billingOrders: billingOrders.length,
      skillRuns: skillRuns.length,
    },
    lastModelCall: lastModelCall
      ? {
          provider: lastModelCall.provider || "",
          model: lastModelCall.model || "",
          label: lastModelCall.label || "",
          reason: lastModelCall.reason || "",
          missionId: lastModelCall.missionId || "",
          tokens: Number(lastModelCall.tokens || 0),
          createdAt: lastModelCall.createdAt || "",
        }
      : null,
    redactionPolicy: {
      storesRawPrompt: false,
      storesRawAttachment: false,
      storesSecrets: false,
      storesProviderApiKeys: false,
      storesNonSensitiveSummaryOnly: true,
    },
    auditTrailIncludes: [
      "model_call_summary",
      "token_usage",
      "payment_order_state",
      "device_binding_state",
      "skill_execution_summary",
    ],
  };
}

function buildHybridRuntimeState(data = {}, options = {}) {
  const env = options.env || process.env;
  const localRuntime = buildLocalRuntimeStatus(data, env, options.paths || {});
  const modelGateway = buildModelGatewayStatus(data, env);
  const privacyBoundary = buildPrivacyBoundary(data);
  const securityAudit = buildSecurityAuditState(data);
  const enterpriseSecurity = buildEnterpriseSecurityState(data, { env });
  return {
    architecture: "hybrid_saas_local_runtime",
    productForm: "desktop_app_with_cloud_control_plane",
    runtimeMode: localRuntime.mode,
    localRuntime,
    cloudControlPlane: {
      status: modelGateway.status,
      responsibilities: ["account", "subscription", "token_quota", "model_gateway", "version_update", "device_license"],
      modelGateway,
    },
    enterpriseSecurity,
    privacyBoundary,
    securityAudit,
    ceoPlanningContext: {
      mustCheckQuotaBeforeModelCall: true,
      mustUseLocalRuntimeForSensitiveData: true,
      canRequestLocalRetrieval: true,
      canRequestCloudModelReasoning: modelGateway.status === "ready" && enterpriseSecurity.mode === "standard",
      canUseEnterpriseByok: enterpriseSecurity.mode === "byok" && enterpriseSecurity.status === "ready",
      canUsePrivateModelGateway: enterpriseSecurity.mode === "private_gateway" && enterpriseSecurity.status === "ready",
      enterpriseSecurityMode: enterpriseSecurity.mode,
      enterpriseSecurityStatus: enterpriseSecurity.status,
      enterpriseSecurityBlockers: enterpriseSecurity.blockers,
      blockedWhen: [
        "quota_exhausted",
        "required_local_connector_missing",
        "owner_requires_local_only_but_task_needs_cloud_model",
        "enterprise_security_mode_not_ready",
      ],
    },
  };
}

function buildPrivacyPreview(input = {}, data = {}) {
  const estimate = estimateMissionTokens(input);
  return {
    estimate,
    boundary: buildPrivacyBoundary(data),
    cloudPayloadPreview: {
      sendsRawAttachments: false,
      sendsSecrets: false,
      sendsFullDatabase: false,
      sendsSanitizedSnippets: true,
      maxSuggestedContextTokens: Math.min(estimate.estimatedTotalTokens, 24000),
    },
  };
}

module.exports = {
  FEATURE_MIN_PLANS,
  PLAN_LIMITS,
  PLAN_ORDER,
  SKILL_MIN_PLANS,
  SUBSCRIPTION_PLANS,
  buildHybridRuntimeState,
  buildLocalRuntimeStatus,
  buildModelGatewayStatus,
  buildPrivacyBoundary,
  buildPrivacyPreview,
  buildSecurityAuditState,
  checkPlanEntitlements,
  estimateMissionTokens,
  getPlanEntitlements,
  getPlanLimits,
  isPlanAtLeast,
  planRank,
  requiredPlanForFeature,
  requiredPlanForSkill,
};
