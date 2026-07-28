const http = require("http");
const net = require("net");
const os = require("os");
const tls = require("tls");

const {
  applyBillingNotification,
  bindDevice,
  buildCloudAdminSection,
  buildCloudAdminDashboard,
  createAdminUser,
  createBillingCheckout,
  exportCloudAdminSectionCsv,
  getAccountStatus,
  getBillingOrder,
  getBillingStatus,
  grantAdminTokens,
  invokeModelGateway,
  preflightModelGateway,
  recordModelGatewayUsage,
  requestLoginCode,
  requireAdmin,
  requireSession,
  revokeAdminDevice,
  setAdminBan,
  setAdminPlan,
  updateCloudPlanConfig,
  verifyLoginCode,
} = require("./index");
const {
  assertProductionCloudConfig,
  cloudDataPath,
  cloudStorageMode,
  createCloudStorage,
  loadFileCloudData,
  saveFileCloudData,
} = require("./storage");

const DEFAULT_PORT = Number(process.env.CLOUD_CONTROL_PLANE_PORT || 4180);
let cachedStorage = null;
let cachedStorageKey = "";

function storageCacheKey(env = process.env) {
  return [
    cloudStorageMode(env),
    env.CLOUD_CONTROL_PLANE_DATA || "",
    env.CLOUD_DATABASE_URL || env.DATABASE_URL || "",
    env.CLOUD_CONTROL_PLANE_TABLE || "",
  ].join("|");
}

function getCloudStorage(env = process.env) {
  const key = storageCacheKey(env);
  if (!cachedStorage || cachedStorageKey !== key) {
    cachedStorage = createCloudStorage(env);
    cachedStorageKey = key;
  }
  return cachedStorage;
}

async function loadCloudData(env = process.env) {
  return getCloudStorage(env).load();
}

async function saveCloudData(data, env = process.env) {
  return getCloudStorage(env).save(data);
}

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": process.env.CLOUD_CONTROL_PLANE_CORS_ORIGIN || "http://127.0.0.1:4179",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Session-Token, X-Admin-Token",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    ...headers,
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, payload, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": process.env.CLOUD_CONTROL_PLANE_CORS_ORIGIN || "http://127.0.0.1:4179",
    "Access-Control-Allow-Credentials": "true",
    ...headers,
  });
  res.end(String(payload || ""));
}

function sendError(res, error) {
  sendJson(res, error.statusCode || 500, {
    error: error.message || "Cloud control plane error",
    code: error.code || "CLOUD_CONTROL_PLANE_ERROR",
    details: error.details || undefined,
  });
}

function parseRawBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 12_000_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function parseJsonBody(raw = "") {
  if (!raw) return {};
  return JSON.parse(raw);
}

function parseUrlEncodedBody(raw = "") {
  return Object.fromEntries(new URLSearchParams(String(raw || "")));
}

function authCookieRequestHostname(req = {}) {
  const forwardedHost = String(req.headers?.["x-forwarded-host"] || "").split(",")[0].trim();
  const host = forwardedHost || String(req.headers?.host || "").trim();
  return host.replace(/:\d+$/, "").toLowerCase();
}

function shouldShareAuthCookieAcrossLambooSubdomains(req = {}) {
  const requestedScope = String(req.headers?.["x-lamboo-auth-cookie-scope"] || "").trim().toLowerCase();
  if (requestedScope === "host-only") return false;
  if (requestedScope === "shared-domain") return true;
  const hostname = authCookieRequestHostname(req);
  return hostname === "lamboo.work" || hostname.endsWith(".lamboo.work");
}

function setSessionCookie(token = "", req = {}) {
  const encoded = encodeURIComponent(token);
  const attributes = [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${60 * 60 * 24 * 30}`,
  ];
  if (shouldShareAuthCookieAcrossLambooSubdomains(req)) {
    attributes.push("Secure", "Domain=.lamboo.work");
  }
  return `lamboo_cloud_session=${encoded}; ${attributes.join("; ")}`;
}

function clearSessionCookieHeaders(req = {}) {
  const base = "lamboo_cloud_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
  if (!shouldShareAuthCookieAcrossLambooSubdomains(req)) return base;
  return [
    `${base}; Secure`,
    `${base}; Secure; Domain=.lamboo.work`,
  ];
}

function boolEnv(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return !/^(0|false|no|off)$/i.test(String(value).trim());
}

function wrapBase64(value = "") {
  return String(value || "").replace(/.{1,76}/g, "$&\r\n").trim();
}

function encodeMimeHeader(value = "") {
  const text = String(value || "");
  return /^[\x00-\x7F]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function cloudSmtpConfig(env = process.env) {
  const port = Number(env.CLOUD_SMTP_PORT || env.SMTP_PORT || 465);
  const username = String(env.CLOUD_SMTP_USERNAME || env.SMTP_USERNAME || env.CLOUD_AUTH_EMAIL_FROM || "").trim();
  return {
    host: String(env.CLOUD_SMTP_HOST || env.SMTP_HOST || "").trim(),
    port,
    secure: boolEnv(env.CLOUD_SMTP_SECURE, port === 465),
    username,
    password: String(env.CLOUD_SMTP_PASSWORD || env.SMTP_PASSWORD || "").trim(),
    from: String(env.CLOUD_AUTH_EMAIL_FROM || username || "").trim(),
    fromName: String(env.CLOUD_AUTH_EMAIL_FROM_NAME || "lamboo").trim(),
  };
}

function cloudSmtpMissing(config = {}) {
  const missing = [];
  if (!config.host) missing.push("CLOUD_SMTP_HOST");
  if (!config.port) missing.push("CLOUD_SMTP_PORT");
  if (!config.username) missing.push("CLOUD_SMTP_USERNAME");
  if (!config.password) missing.push("CLOUD_SMTP_PASSWORD");
  if (!config.from) missing.push("CLOUD_AUTH_EMAIL_FROM");
  return missing;
}

function smtpReadResponse(socket, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onData = (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || "";
      if (/^\d{3} /.test(last)) {
        cleanup();
        resolve({ code: Number(last.slice(0, 3)), text: buffer.trim() });
      }
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("SMTP response timeout"));
    }, timeoutMs);
    socket.on("data", onData);
    socket.on("error", onError);
  });
}

async function smtpCommand(socket, command, expectedCodes) {
  if (command) socket.write(`${command}\r\n`);
  const response = await smtpReadResponse(socket);
  const expected = Array.isArray(expectedCodes) ? expectedCodes : [expectedCodes];
  if (!expected.includes(response.code)) {
    throw new Error(`SMTP command failed: ${command || "greeting"} -> ${response.text}`);
  }
  return response;
}

function connectCloudSmtpSocket(config = {}) {
  return new Promise((resolve, reject) => {
    const socket = config.secure
      ? tls.connect({ host: config.host, port: config.port, servername: config.host, rejectUnauthorized: false }, () => resolve(socket))
      : net.connect({ host: config.host, port: config.port }, () => resolve(socket));
    socket.setTimeout(30000, () => socket.destroy(new Error("SMTP connection timeout")));
    socket.once("error", reject);
  });
}

async function prepareCloudSmtpSession(config = {}) {
  let socket = await connectCloudSmtpSocket(config);
  await smtpCommand(socket, "", 220);
  await smtpCommand(socket, `EHLO ${os.hostname() || "localhost"}`, 250);
  if (!config.secure) {
    await smtpCommand(socket, "STARTTLS", 220);
    socket = tls.connect({ socket, servername: config.host, rejectUnauthorized: false });
    await new Promise((resolve, reject) => {
      socket.once("secureConnect", resolve);
      socket.once("error", reject);
    });
    await smtpCommand(socket, `EHLO ${os.hostname() || "localhost"}`, 250);
  }
  await smtpCommand(socket, "AUTH LOGIN", 334);
  await smtpCommand(socket, Buffer.from(config.username, "utf8").toString("base64"), 334);
  await smtpCommand(socket, Buffer.from(config.password, "utf8").toString("base64"), 235);
  return socket;
}

function buildTextEmail({ from, fromName, to, subject, text }) {
  return [
    `From: ${fromName ? `${encodeMimeHeader(fromName)} <${from}>` : from}`,
    `To: ${to}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(text || "", "utf8").toString("base64")),
    "",
  ].join("\r\n");
}

async function cloudSmtpSendMail(config = {}, message = {}) {
  const recipients = Array.isArray(message.to) ? message.to : [message.to].filter(Boolean);
  if (!recipients.length) throw new Error("No email recipients");
  const socket = await prepareCloudSmtpSession(config);
  try {
    await smtpCommand(socket, `MAIL FROM:<${config.from}>`, 250);
    for (const recipient of recipients) {
      await smtpCommand(socket, `RCPT TO:<${recipient}>`, [250, 251]);
    }
    await smtpCommand(socket, "DATA", 354);
    const mime = buildTextEmail({
      from: config.from,
      fromName: config.fromName,
      to: recipients.join(", "),
      subject: message.subject,
      text: message.text,
    });
    socket.write(`${mime.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..")}\r\n.\r\n`);
    await smtpCommand(socket, "", 250);
    await smtpCommand(socket, "QUIT", [221, 250]);
    return { status: "sent", recipients };
  } finally {
    socket.end();
  }
}

async function sendCloudAuthCodeEmail(to = "", code = "", env = process.env) {
  const config = cloudSmtpConfig(env);
  const missing = cloudSmtpMissing(config);
  if (missing.length) {
    const error = new Error("Cloud login email is not configured");
    error.statusCode = 400;
    error.code = "CLOUD_AUTH_EMAIL_NOT_CONFIGURED";
    error.details = { missing };
    throw error;
  }
  return cloudSmtpSendMail(config, {
    to: [to],
    subject: "lamboo login code",
    text: [
      `Your lamboo login code is: ${code}`,
      "",
      "This code expires in 10 minutes.",
      "If you did not request this code, ignore this email.",
    ].join("\n"),
  });
}

function routeMatch(pathname = "", pattern = "") {
  const parts = pathname.split("/").filter(Boolean);
  const expected = pattern.split("/").filter(Boolean);
  if (parts.length !== expected.length) return null;
  const params = {};
  for (let index = 0; index < expected.length; index += 1) {
    const key = expected[index];
    if (key.startsWith(":")) {
      params[key.slice(1)] = decodeURIComponent(parts[index]);
    } else if (key !== parts[index]) {
      return null;
    }
  }
  return params;
}

function mergeAdminPlans(fallbackPlans = [], relationalPlans = []) {
  const relationalById = new Map((relationalPlans || []).map((plan) => [plan.id, plan]));
  const merged = (fallbackPlans || []).map((fallback) => {
    const relational = relationalById.get(fallback.id);
    if (!relational) return fallback;
    const hasExplicitConfig = Boolean(relational.data?.updatedAt);
    const relationalAmount = Number(relational.amountCny || 0);
    const fallbackAmount = Number(fallback.amountCny || 0);
    const amountCny = hasExplicitConfig || relationalAmount > 0 ? relationalAmount : fallbackAmount;
    return {
      ...fallback,
      ...relational,
      amountCny,
      amount: Math.round(amountCny * 100),
      features: {
        ...(fallback.features || {}),
        ...(relational.features || {}),
      },
    };
  });
  for (const relational of relationalPlans || []) {
    if (!merged.some((plan) => plan.id === relational.id)) merged.push(relational);
  }
  return merged;
}

async function handleCloudRequest(req, res, options = {}) {
  if (req.method === "OPTIONS") {
    return sendJson(res, 204, {});
  }

  const env = options.env || process.env;
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  const method = req.method;
  const pathname = url.pathname;
  const storage = options.storage || getCloudStorage(env);
  const data = options.data || await storage.load();
  const persist = options.persist || ((next) => storage.save(next));
  const headers = req.headers || {};

  try {
    if (method === "GET" && pathname === "/api/control-plane/health") {
      const storageHealth = await storage.health();
      return sendJson(res, 200, {
        product: "lamboo",
        service: "cloud-control-plane",
        status: "ready",
        storage: storageHealth,
        time: new Date().toISOString(),
      });
    }

    if (method === "POST" && pathname === "/api/auth/request-code") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = requestLoginCode(data, body, { env, includeDeliveryCode: true });
      const { deliveryCode, ...publicResult } = result;
      if (!publicResult.devCode) {
        await sendCloudAuthCodeEmail(body.email, deliveryCode, env);
      }
      await persist(data);
      return sendJson(res, 200, publicResult);
    }

    if (method === "POST" && pathname === "/api/auth/verify-code") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = verifyLoginCode(data, body, { env });
      await persist(data);
      return sendJson(res, 200, result, { "Set-Cookie": setSessionCookie(result.sessionToken, req) });
    }

    if (method === "POST" && pathname === "/api/auth/share-session") {
      const { user, sessionToken } = requireSession(data, headers, env);
      return sendJson(res, 200, {
        authenticated: true,
        accountId: user.accountId,
        workbenchUrl: "https://app.lamboo.work/",
      }, {
        "Set-Cookie": setSessionCookie(sessionToken, req),
      });
    }

    if (method === "GET" && pathname === "/api/account/status") {
      return sendJson(res, 200, getAccountStatus(data, headers, { env }));
    }

    if (method === "POST" && pathname === "/api/account/device/bind") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = bindDevice(data, headers, body, { env });
      await persist(data);
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/account/logout") {
      const result = require("./index").logoutSession(data, headers, { env });
      await persist(data);
      return sendJson(res, 200, result, { "Set-Cookie": clearSessionCookieHeaders(req) });
    }

    if (method === "GET" && pathname === "/api/billing/status") {
      return sendJson(res, 200, getBillingStatus(data, headers, { env }));
    }

    if (method === "POST" && pathname === "/api/billing/checkout") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = await createBillingCheckout(data, headers, body, {
        env,
        fetchImpl: options.fetchImpl || global.fetch,
      });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const billingOrder = routeMatch(pathname, "/api/billing/orders/:orderId");
    if (method === "GET" && billingOrder) {
      const result = await getBillingOrder(data, headers, billingOrder.orderId, {
        env,
        fetchImpl: options.fetchImpl || global.fetch,
      });
      await persist(data);
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/billing/notify/alipay") {
      try {
        const rawBody = await parseRawBody(req);
        const payload = parseUrlEncodedBody(rawBody);
        applyBillingNotification(data, "alipay", payload, { env });
        await persist(data);
        return sendText(res, 200, "success");
      } catch (error) {
        console.warn(`[billing] Alipay notification rejected: ${error.code || "ALIPAY_NOTIFY_FAILED"}`);
        return sendText(res, error.statusCode || 400, "fail");
      }
    }

    if (method === "POST" && pathname === "/api/billing/notify/wechat") {
      const rawBody = await parseRawBody(req);
      const payload = parseJsonBody(rawBody);
      const result = applyBillingNotification(data, "wechat_pay", payload, { env, headers, rawBody });
      await persist(data);
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === "POST" && pathname === "/api/model-gateway/preflight") {
      const body = parseJsonBody(await parseRawBody(req));
      return sendJson(res, 200, preflightModelGateway(data, headers, body, { env }));
    }

    if (method === "POST" && pathname === "/api/model-gateway/usage") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = recordModelGatewayUsage(data, headers, body, { env });
      await persist(data);
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/model-gateway/invoke") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = await invokeModelGateway(data, headers, body, {
        env,
        fetchImpl: options.fetchImpl || global.fetch,
      });
      await persist(data);
      return sendJson(res, 200, result);
    }

    if (method === "GET" && pathname === "/api/admin/dashboard") {
      requireAdmin(headers, env);
      const fallbackDashboard = buildCloudAdminDashboard(data, { env, headers });
      if (typeof storage.queryAdminDashboard === "function") {
        const relationalDashboard = await storage.queryAdminDashboard();
        if (relationalDashboard) {
          const estimatedModelCostCny = Number(relationalDashboard.overview?.estimatedModelCostCny || 0);
          const taskCostCny = Number(relationalDashboard.overview?.taskCostCny ?? fallbackDashboard.overview?.taskCostCny ?? 0);
          const paidAmountCny = Number(relationalDashboard.overview?.paidAmountCny || 0);
          const totalCostCny = Number((estimatedModelCostCny + taskCostCny).toFixed(4));
          const grossProfitCny = Number((paidAmountCny - totalCostCny).toFixed(2));
          return sendJson(res, 200, {
            ...fallbackDashboard,
            ...relationalDashboard,
            plans: mergeAdminPlans(fallbackDashboard.plans || [], relationalDashboard.plans || []),
            errorLogs: relationalDashboard.errorLogs?.length ? relationalDashboard.errorLogs : fallbackDashboard.errorLogs || [],
            costControl: relationalDashboard.costControl?.records?.length ? relationalDashboard.costControl : fallbackDashboard.costControl || { records: [] },
            overview: {
              ...fallbackDashboard.overview,
              ...relationalDashboard.overview,
              taskCostCny,
              totalCostCny,
              grossProfitCny,
              grossMarginPercent: paidAmountCny > 0 ? Math.round((grossProfitCny / paidAmountCny) * 100) : 0,
              highCostTaskCount: relationalDashboard.overview?.highCostTaskCount ?? fallbackDashboard.overview?.highCostTaskCount ?? 0,
              highCostConfirmationCount: relationalDashboard.overview?.highCostConfirmationCount ?? fallbackDashboard.overview?.highCostConfirmationCount ?? 0,
              failedLogCount: relationalDashboard.overview?.failedLogCount ?? fallbackDashboard.overview?.failedLogCount ?? 0,
            },
          });
        }
      }
      return sendJson(res, 200, fallbackDashboard);
    }

    const adminSection = routeMatch(pathname, "/api/admin/sections/:section");
    if (method === "GET" && adminSection) {
      const query = Object.fromEntries(url.searchParams.entries());
      requireAdmin(headers, env);
      if (typeof storage.queryAdminSection === "function") {
        const relationalSection = await storage.queryAdminSection(adminSection.section, query);
        if (relationalSection) {
          return sendJson(res, 200, { adminSection: relationalSection });
        }
      }
      return sendJson(res, 200, {
        adminSection: buildCloudAdminSection(
          data,
          adminSection.section,
          query,
          { env, headers },
        ),
      });
    }

    const adminExport = routeMatch(pathname, "/api/admin/export/:section");
    if (method === "GET" && adminExport) {
      const csv = exportCloudAdminSectionCsv(
        data,
        adminExport.section,
        Object.fromEntries(url.searchParams.entries()),
        { env, headers },
      );
      res.writeHead(200, {
        "Content-Type": csv.contentType,
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": process.env.CLOUD_CONTROL_PLANE_CORS_ORIGIN || "http://127.0.0.1:4179",
        "Access-Control-Allow-Credentials": "true",
        "Content-Disposition": `attachment; filename="${encodeMimeHeader(csv.filename)}"`,
      });
      return res.end(csv.content);
    }

    if (method === "POST" && pathname === "/api/admin/users") {
      const body = parseJsonBody(await parseRawBody(req));
      const result = createAdminUser(data, body, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const adminPlan = routeMatch(pathname, "/api/admin/users/:accountId/plan");
    if (method === "POST" && adminPlan) {
      const body = parseJsonBody(await parseRawBody(req));
      const result = setAdminPlan(data, adminPlan.accountId, body, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const adminPlanConfig = routeMatch(pathname, "/api/admin/plans/:planId");
    if (method === "POST" && adminPlanConfig) {
      const body = parseJsonBody(await parseRawBody(req));
      const result = updateCloudPlanConfig(data, adminPlanConfig.planId, body, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const adminBan = routeMatch(pathname, "/api/admin/users/:accountId/ban");
    if (method === "POST" && adminBan) {
      const body = parseJsonBody(await parseRawBody(req));
      const result = setAdminBan(data, adminBan.accountId, { ...body, banned: true }, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const adminUnban = routeMatch(pathname, "/api/admin/users/:accountId/unban");
    if (method === "POST" && adminUnban) {
      const body = parseJsonBody(await parseRawBody(req));
      const result = setAdminBan(data, adminUnban.accountId, { ...body, banned: false }, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const adminDeviceRevoke = routeMatch(pathname, "/api/admin/users/:accountId/devices/:deviceId/revoke");
    if (method === "POST" && adminDeviceRevoke) {
      const body = parseJsonBody(await parseRawBody(req));
      const result = revokeAdminDevice(data, adminDeviceRevoke.accountId, adminDeviceRevoke.deviceId, body, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    const adminTokens = routeMatch(pathname, "/api/admin/users/:accountId/tokens");
    if (method === "POST" && adminTokens) {
      const body = parseJsonBody(await parseRawBody(req));
      const result = grantAdminTokens(data, adminTokens.accountId, body, { env, headers });
      await persist(data);
      return sendJson(res, 200, result);
    }

    return sendJson(res, 404, { error: "Cloud control plane route not found", code: "CLOUD_ROUTE_NOT_FOUND" });
  } catch (error) {
    return sendError(res, error);
  }
}

const server = http.createServer((req, res) => {
  handleCloudRequest(req, res).catch((error) => sendError(res, error));
});

if (require.main === module) {
  try {
    assertProductionCloudConfig(process.env);
  } catch (error) {
    console.error(error.message);
    if (error.details) console.error(JSON.stringify(error.details, null, 2));
    process.exit(1);
  }
  const host = process.env.CLOUD_CONTROL_PLANE_HOST || "127.0.0.1";
  server.listen(DEFAULT_PORT, host, () => {
    console.log(`lamboo cloud control plane listening on http://${host}:${DEFAULT_PORT}`);
  });
}

module.exports = {
  assertProductionCloudConfig,
  cloudDataPath,
  cloudStorageMode,
  getCloudStorage,
  handleCloudRequest,
  loadCloudData,
  loadFileCloudData,
  saveCloudData,
  saveFileCloudData,
  server,
};
