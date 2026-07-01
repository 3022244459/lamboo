const CLIENT_SECRET_PLACEHOLDER = "<configured>";

const PLAN_ORDER = ["free", "plus", "pro", "business", "enterprise"];

const SECURITY_MODES = {
  standard: {
    id: "standard",
    label: "普通模式",
    ownerDescription: "本地 Runtime 处理文件和连接器，云端模型网关负责模型调用和额度控制。",
    requiredPlan: "free",
    providerSource: "lamboo_cloud_model_gateway",
  },
  byok: {
    id: "byok",
    label: "企业 BYOK",
    ownerDescription: "企业在本机配置自己的模型 Key，模型请求从本地 Runtime 发起，不使用 lamboo 的模型 Key。",
    requiredPlan: "enterprise",
    providerSource: "customer_local_byok",
  },
  private_gateway: {
    id: "private_gateway",
    label: "私有模型网关",
    ownerDescription: "企业配置自己的模型网关地址，敏感上下文只发往企业指定网关。",
    requiredPlan: "enterprise",
    providerSource: "customer_private_model_gateway",
  },
};

const MODEL_PROVIDER_LABELS = {
  deepseek: "DeepSeek",
  openai: "OpenAI",
  gemini: "Gemini",
};

function safeString(value = "", fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function normalizeMode(value = "") {
  const mode = safeString(value, "standard").toLowerCase().replace(/[-\s]+/g, "_");
  if (mode === "enterprise_byok" || mode === "local_byok") return "byok";
  if (mode === "private" || mode === "private_model_gateway" || mode === "private_gateway") return "private_gateway";
  return SECURITY_MODES[mode] ? mode : "standard";
}

function planRank(planId = "") {
  const index = PLAN_ORDER.indexOf(String(planId || "").toLowerCase());
  return index === -1 ? 0 : index;
}

function isPlanAtLeast(planId = "", requiredPlan = "free") {
  return planRank(planId) >= planRank(requiredPlan);
}

function currentPlanId(data = {}, env = process.env) {
  return safeString(
    data.accountControl?.subscription?.plan
      || data.hybrid?.subscription?.plan
      || env.APP_SUBSCRIPTION_PLAN,
    "pro",
  ).toLowerCase();
}

function secretConfigured(value) {
  if (value === true) return true;
  const text = String(value || "").trim();
  return Boolean(text && text !== CLIENT_SECRET_PLACEHOLDER);
}

function normalizeProviderConfig(raw = {}) {
  const config = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    enabled: config.enabled === false || config.enabled === "false" ? false : true,
    apiKey: safeString(config.apiKey || config.accessToken || ""),
    baseUrl: safeString(config.baseUrl || config.endpoint || ""),
    model: safeString(config.model || ""),
    label: safeString(config.label || config.accountLabel || ""),
  };
}

function normalizeEnterpriseSecurityConfig(data = {}, env = process.env) {
  const raw = data.enterpriseSecurity || data.enterprise?.security || {};
  const security = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const mode = normalizeMode(security.mode || env.ENTERPRISE_SECURITY_MODE || "standard");
  const rawProviders = security.byok?.providers || security.providers || {};
  const providers = Object.fromEntries(
    ["deepseek", "openai", "gemini"].map((id) => [id, normalizeProviderConfig(rawProviders[id] || {})]),
  );
  const rawGateway = security.privateGateway || {};
  const privateGateway = {
    enabled: rawGateway.enabled === false || rawGateway.enabled === "false" ? false : true,
    endpoint: safeString(rawGateway.endpoint || env.PRIVATE_MODEL_GATEWAY_URL || ""),
    apiKey: safeString(rawGateway.apiKey || rawGateway.accessToken || env.PRIVATE_MODEL_GATEWAY_API_KEY || ""),
    provider: safeString(rawGateway.provider || env.PRIVATE_MODEL_GATEWAY_PROVIDER || "openai").toLowerCase(),
    model: safeString(rawGateway.model || env.PRIVATE_MODEL_GATEWAY_MODEL || ""),
  };
  return {
    mode,
    providers,
    privateGateway,
    policy: {
      allowCloudModelGateway: security.policy?.allowCloudModelGateway !== false,
      allowLocalByok: security.policy?.allowLocalByok !== false,
      allowPrivateGateway: security.policy?.allowPrivateGateway !== false,
      cloudStoresRawPrompt: false,
      cloudStoresRawAttachments: false,
      cloudStoresSecrets: false,
    },
  };
}

function configuredByokProviders(config = {}) {
  return Object.entries(config.providers || {})
    .filter(([, provider]) => provider.enabled !== false && secretConfigured(provider.apiKey))
    .map(([id, provider]) => ({
      id,
      label: MODEL_PROVIDER_LABELS[id] || id,
      configured: true,
      model: provider.model || "",
      baseUrl: provider.baseUrl || "",
      apiKey: CLIENT_SECRET_PLACEHOLDER,
    }));
}

function buildEnterpriseSecurityState(data = {}, options = {}) {
  const env = options.env || process.env;
  const planId = currentPlanId(data, env);
  const config = normalizeEnterpriseSecurityConfig(data, env);
  const modeSpec = SECURITY_MODES[config.mode] || SECURITY_MODES.standard;
  const blockers = [];
  const warnings = [];
  const byokProviders = configuredByokProviders(config);
  const privateGatewayReady = Boolean(
    config.privateGateway.enabled !== false
      && config.privateGateway.endpoint
      && secretConfigured(config.privateGateway.apiKey),
  );

  if (!isPlanAtLeast(planId, modeSpec.requiredPlan)) {
    blockers.push({
      code: "ENTERPRISE_SECURITY_PLAN_REQUIRED",
      requiredPlan: modeSpec.requiredPlan,
      currentPlan: planId,
      message: `${modeSpec.label} requires ${modeSpec.requiredPlan} plan.`,
    });
  }
  if (config.mode === "byok" && byokProviders.length === 0) {
    blockers.push({
      code: "ENTERPRISE_BYOK_PROVIDER_MISSING",
      target: "enterpriseSecurity.byok.providers",
      message: "BYOK mode requires at least one configured model provider key.",
    });
  }
  if (config.mode === "private_gateway" && !privateGatewayReady) {
    blockers.push({
      code: "PRIVATE_MODEL_GATEWAY_MISSING",
      target: "enterpriseSecurity.privateGateway",
      message: "Private gateway mode requires endpoint and access token.",
    });
  }
  if (config.mode === "standard" && !config.policy.allowCloudModelGateway) {
    blockers.push({
      code: "CLOUD_MODEL_GATEWAY_DISABLED",
      target: "enterpriseSecurity.policy.allowCloudModelGateway",
      message: "Standard mode needs cloud model gateway enabled.",
    });
  }

  if (config.mode === "standard") {
    warnings.push({
      code: "CLOUD_MINIMUM_CONTEXT_ONLY",
      message: "Only sanitized snippets and task context should be sent to cloud model gateway.",
    });
  }

  return {
    status: blockers.length ? "blocked" : "ready",
    mode: config.mode,
    label: modeSpec.label,
    ownerDescription: modeSpec.ownerDescription,
    plan: planId,
    requiredPlan: modeSpec.requiredPlan,
    providerSource: modeSpec.providerSource,
    routing: {
      modelRequestRoute: config.mode === "standard" ? "cloud_control_plane_model_gateway" : config.mode,
      tokenBilling: config.mode === "standard" ? "lamboo_token_quota" : "software_license_only",
      cloudReceivesModelPrompt: config.mode === "standard",
      rawFilesStayLocal: true,
      secretsStayLocal: true,
      modelProviderKeyExposedToClient: false,
    },
    byok: {
      providers: byokProviders,
      configuredCount: byokProviders.length,
    },
    privateGateway: {
      configured: privateGatewayReady,
      endpoint: config.privateGateway.endpoint ? "<configured>" : "",
      provider: config.privateGateway.provider,
      model: config.privateGateway.model,
    },
    policy: config.policy,
    blockers,
    warnings,
  };
}

function validateEnterpriseModelRequest(data = {}, payload = {}, options = {}) {
  const state = buildEnterpriseSecurityState(data, options);
  if (state.status !== "ready") {
    const error = new Error("Enterprise security mode is not ready");
    error.statusCode = 409;
    error.code = "ENTERPRISE_SECURITY_NOT_READY";
    error.details = {
      mode: state.mode,
      blockers: state.blockers,
      provider: payload.provider || "",
      model: payload.model || "",
      reason: payload.reason || payload.label || "model_call",
    };
    throw error;
  }
  if (state.mode === "byok") {
    const provider = safeString(payload.provider || state.byok.providers[0]?.id || "deepseek").toLowerCase();
    const configured = state.byok.providers.some((item) => item.id === provider);
    if (!configured) {
      const error = new Error("Requested BYOK provider is not configured");
      error.statusCode = 409;
      error.code = "ENTERPRISE_BYOK_PROVIDER_NOT_CONFIGURED";
      error.details = {
        provider,
        configuredProviders: state.byok.providers.map((item) => item.id),
      };
      throw error;
    }
  }
  return state;
}

function routeModelGatewayAccounting(state = {}) {
  if (state.mode === "byok" || state.mode === "private_gateway") {
    return {
      shouldConsumePlatformTokens: false,
      enforcement: state.mode,
      providerSource: state.providerSource,
      estimatedCostCny: 0,
      billableToLamboo: false,
    };
  }
  return {
    shouldConsumePlatformTokens: true,
    enforcement: "cloud_gateway",
    providerSource: "lamboo_cloud_model_gateway",
    billableToLamboo: true,
  };
}

module.exports = {
  CLIENT_SECRET_PLACEHOLDER,
  SECURITY_MODES,
  buildEnterpriseSecurityState,
  normalizeEnterpriseSecurityConfig,
  routeModelGatewayAccounting,
  validateEnterpriseModelRequest,
};
