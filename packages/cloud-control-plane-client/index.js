const DEFAULT_BASE_URL = "http://127.0.0.1:4180";

function normalizeBaseUrl(baseUrl = "") {
  return String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function sessionHeaders(sessionToken = "", extra = {}) {
  return {
    "Content-Type": "application/json",
    ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    ...extra,
  };
}

async function readJsonResponse(response) {
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const error = new Error(payload.error || `Cloud control plane request failed: ${response.status}`);
    error.statusCode = response.status;
    error.code = payload.code || "CLOUD_CLIENT_REQUEST_FAILED";
    error.details = payload.details;
    throw error;
  }
  return payload;
}

function assertMinimumContextPayload(payload = {}) {
  const forbidden = [
    "rawAttachment",
    "rawFile",
    "rawFileText",
    "fullDocumentText",
    "mailboxArchive",
    "rawCrmDatabase",
    "fullCustomerTable",
    "oauthRefreshToken",
    "smtpPassword",
    "apiKey",
    "privateKey",
  ].filter((key) => payload[key]);
  if (forbidden.length) {
    const error = new Error("Cloud payload contains forbidden local-only data fields");
    error.code = "LOCAL_PRIVACY_BOUNDARY_VIOLATION";
    error.details = { forbidden };
    throw error;
  }
  return true;
}

function minimumContextPayload(payload = {}) {
  assertMinimumContextPayload(payload);
  return {
    missionId: payload.missionId || "",
    missionType: payload.missionType || "",
    label: payload.label || payload.reason || "",
    prompt: payload.sanitizedPrompt || payload.prompt || "",
    summary: payload.summary || payload.sanitizedSummary || "",
    intent: payload.intent || "",
    model: payload.model || "",
    provider: payload.provider || "",
    requiredCapabilities: payload.requiredCapabilities || payload.skillIds || [],
    features: payload.features || [],
    attachmentBytes: payload.attachmentBytes || 0,
    attachmentCount: payload.attachmentCount || 0,
    createsWatchMission: Boolean(payload.createsWatchMission),
    watchMissionCount: payload.watchMissionCount || 0,
    videoSeconds: payload.videoSeconds || 0,
    estimatedInputTokens: payload.estimatedInputTokens,
    estimatedOutputTokens: payload.estimatedOutputTokens,
    confirmHighCost: Boolean(payload.confirmHighCost),
    maxTokens: payload.maxTokens,
    maxOutputTokens: payload.maxOutputTokens,
    temperature: payload.temperature,
    tokens: payload.tokens,
    actualTokens: payload.actualTokens,
    deviceId: payload.deviceId,
    deviceName: payload.deviceName,
  };
}

function createCloudControlPlaneClient(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl || process.env.CLOUD_CONTROL_PLANE_URL);
  const fetchImpl = options.fetchImpl || global.fetch;
  if (!fetchImpl) {
    throw new Error("fetch is required for cloud control plane client");
  }
  let sessionToken = options.sessionToken || "";

  async function request(path, requestOptions = {}) {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: requestOptions.method || "GET",
      headers: sessionHeaders(sessionToken, requestOptions.headers || {}),
      body: requestOptions.body === undefined ? undefined : JSON.stringify(requestOptions.body),
    });
    return readJsonResponse(response);
  }

  return {
    get sessionToken() {
      return sessionToken;
    },

    setSessionToken(token = "") {
      sessionToken = token;
    },

    health() {
      return request("/api/control-plane/health");
    },

    requestCode(payload = {}) {
      return request("/api/auth/request-code", { method: "POST", body: payload });
    },

    async verifyCode(payload = {}) {
      const result = await request("/api/auth/verify-code", { method: "POST", body: payload });
      if (result.sessionToken) sessionToken = result.sessionToken;
      return result;
    },

    status() {
      return request("/api/account/status");
    },

    bindDevice(payload = {}) {
      return request("/api/account/device/bind", { method: "POST", body: payload });
    },

    logout() {
      return request("/api/account/logout", { method: "POST", body: {} }).finally(() => {
        sessionToken = "";
      });
    },

    billingStatus() {
      return request("/api/billing/status");
    },

    checkout(payload = {}) {
      return request("/api/billing/checkout", { method: "POST", body: payload });
    },

    order(orderId = "") {
      return request(`/api/billing/orders/${encodeURIComponent(orderId)}`);
    },

    modelPreflight(payload = {}) {
      return request("/api/model-gateway/preflight", {
        method: "POST",
        body: minimumContextPayload(payload),
      });
    },

    recordModelUsage(payload = {}) {
      return request("/api/model-gateway/usage", {
        method: "POST",
        body: minimumContextPayload(payload),
      });
    },

    invokeModel(payload = {}) {
      return request("/api/model-gateway/invoke", {
        method: "POST",
        body: minimumContextPayload(payload),
      });
    },

    adminDashboard(adminToken = "") {
      return request("/api/admin/dashboard", {
        headers: adminToken ? { "X-Admin-Token": adminToken } : {},
      });
    },
  };
}

module.exports = {
  assertMinimumContextPayload,
  createCloudControlPlaneClient,
  minimumContextPayload,
};
