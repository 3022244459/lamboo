const dns = require("dns");
const net = require("net");
const crypto = require("crypto");

const { normalizePluginManifest } = require("../plugin-runtime");

const MCP_PROTOCOL_VERSION = "2026-07-28";
const MCP_CLIENT_INFO = Object.freeze({ name: "lamboo", version: "0.1.4" });
const MCP_TOOL_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;

function runtimeError(code, message, statusCode = 400, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  error.details = details;
  return error;
}

function isPrivateIpv4(value = "") {
  const parts = String(value).split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return parts[0] === 10
    || parts[0] === 127
    || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    || (parts[0] === 192 && parts[1] === 168)
    || parts[0] === 0;
}

function isPrivateAddress(value = "") {
  const address = String(value || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIPv4(address)) return isPrivateIpv4(address);
  if (!net.isIPv6(address)) return false;
  return address === "::1"
    || address === "::"
    || address.startsWith("fc")
    || address.startsWith("fd")
    || address.startsWith("fe8")
    || address.startsWith("fe9")
    || address.startsWith("fea")
    || address.startsWith("feb")
    || address.startsWith("::ffff:127.")
    || address.startsWith("::ffff:10.")
    || address.startsWith("::ffff:192.168.");
}

function validateMcpEndpoint(endpoint = "", options = {}) {
  let url;
  try {
    url = new URL(String(endpoint || ""));
  } catch (_error) {
    throw runtimeError("MCP_ENDPOINT_INVALID", "MCP endpoint must be a valid URL.");
  }
  if (url.username || url.password) {
    throw runtimeError("MCP_ENDPOINT_EMBEDDED_CREDENTIALS", "MCP endpoint must not contain embedded credentials.");
  }
  const hostname = url.hostname.toLowerCase();
  const loopback = hostname === "localhost" || hostname.endsWith(".localhost") || isPrivateAddress(hostname);
  if (url.protocol !== "https:" && !(options.allowLoopback === true && loopback && url.protocol === "http:")) {
    throw runtimeError("MCP_ENDPOINT_HTTPS_REQUIRED", "Remote MCP endpoints must use HTTPS.");
  }
  if (loopback && options.allowLoopback !== true) {
    throw runtimeError("MCP_ENDPOINT_PRIVATE_NETWORK_BLOCKED", "Private-network MCP endpoints are blocked by default.");
  }
  return url;
}

async function assertSafeMcpEndpoint(endpoint = "", options = {}) {
  const url = validateMcpEndpoint(endpoint, options);
  if (options.allowLoopback === true || net.isIP(url.hostname)) return url;
  const lookup = options.lookup || dns.promises.lookup;
  let addresses;
  try {
    addresses = await lookup(url.hostname, { all: true, verbatim: true });
  } catch (error) {
    throw runtimeError("MCP_ENDPOINT_DNS_FAILED", "MCP endpoint could not be resolved.", 502, { cause: error.message });
  }
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) {
    throw runtimeError("MCP_ENDPOINT_PRIVATE_NETWORK_BLOCKED", "MCP endpoint resolved to a private network address.");
  }
  return url;
}

function requestMeta(protocolVersion = MCP_PROTOCOL_VERSION) {
  return {
    "io.modelcontextprotocol/protocolVersion": protocolVersion,
    "io.modelcontextprotocol/clientInfo": MCP_CLIENT_INFO,
    "io.modelcontextprotocol/clientCapabilities": {},
  };
}

function encodeMcpHeader(value = "") {
  const text = String(value);
  const plainAscii = /^[\x20-\x7e]+$/.test(text)
    && text.trim() === text
    && !(text.startsWith("=?base64?") && text.endsWith("?="));
  return plainAscii ? text : `=?base64?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function parseSseJson(text = "") {
  const messages = String(text || "")
    .split(/\r?\n\r?\n/)
    .flatMap((event) => event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()))
    .filter(Boolean)
    .map((value) => {
      try { return JSON.parse(value); } catch (_error) { return null; }
    })
    .filter(Boolean);
  return [...messages].reverse().find((message) => Object.prototype.hasOwnProperty.call(message, "result") || message.error) || null;
}

function collectHeaderAnnotations(schema = {}, path = [], result = [], errors = []) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return { result, errors };
  if (Object.prototype.hasOwnProperty.call(schema, "x-mcp-header")) {
    const headerName = String(schema["x-mcp-header"] || "");
    if (!path.length || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(headerName)) {
      errors.push("MCP_TOOL_HEADER_NAME_INVALID");
    } else if (!["string", "integer", "boolean"].includes(schema.type)) {
      errors.push("MCP_TOOL_HEADER_TYPE_INVALID");
    } else {
      result.push({ path: [...path], headerName });
    }
  }
  if (schema.properties && typeof schema.properties === "object") {
    for (const [key, value] of Object.entries(schema.properties)) {
      collectHeaderAnnotations(value, [...path, key], result, errors);
    }
  }
  return { result, errors };
}

function findUnsupportedHeaderAnnotations(value = {}, keyPath = [], findings = []) {
  if (!value || typeof value !== "object") return findings;
  if (Object.prototype.hasOwnProperty.call(value, "x-mcp-header") && keyPath.some((key) => key !== "properties")) {
    findings.push(keyPath.join("."));
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === "properties" && child && typeof child === "object") {
      for (const propertySchema of Object.values(child)) {
        findUnsupportedHeaderAnnotations(propertySchema, [...keyPath, "properties"], findings);
      }
    } else if (child && typeof child === "object") {
      findUnsupportedHeaderAnnotations(child, [...keyPath, key], findings);
    }
  }
  return findings;
}

function validateMcpTool(raw = {}) {
  const tool = raw && typeof raw === "object" ? raw : {};
  const errors = [];
  if (!MCP_TOOL_NAME_PATTERN.test(String(tool.name || ""))) errors.push("MCP_TOOL_NAME_INVALID");
  if (!tool.inputSchema || typeof tool.inputSchema !== "object" || Array.isArray(tool.inputSchema)) {
    errors.push("MCP_TOOL_INPUT_SCHEMA_INVALID");
  }
  const annotations = collectHeaderAnnotations(tool.inputSchema || {});
  errors.push(...annotations.errors);
  if (findUnsupportedHeaderAnnotations(tool.inputSchema || {}).length) errors.push("MCP_TOOL_HEADER_PATH_INVALID");
  const headerNames = annotations.result.map((item) => item.headerName.toLowerCase());
  if (new Set(headerNames).size !== headerNames.length) errors.push("MCP_TOOL_HEADER_NAME_DUPLICATE");
  return {
    valid: errors.length === 0,
    errors,
    tool: {
      name: String(tool.name || ""),
      title: String(tool.title || tool.name || ""),
      description: String(tool.description || ""),
      inputSchema: tool.inputSchema || { type: "object" },
      outputSchema: tool.outputSchema && typeof tool.outputSchema === "object" ? tool.outputSchema : null,
      annotations: tool.annotations && typeof tool.annotations === "object" ? tool.annotations : {},
      icons: Array.isArray(tool.icons) ? tool.icons : [],
      headerAnnotations: annotations.result,
    },
  };
}

function valueAtPath(value = {}, path = []) {
  return path.reduce((current, key) => current && typeof current === "object" ? current[key] : undefined, value);
}

function customToolHeaders(tool = {}, args = {}) {
  const headers = {};
  for (const annotation of tool.headerAnnotations || []) {
    const value = valueAtPath(args, annotation.path);
    if (value === undefined || value === null) continue;
    headers[`Mcp-Param-${annotation.headerName}`] = encodeMcpHeader(
      typeof value === "boolean" ? String(value).toLowerCase() : value,
    );
  }
  return headers;
}

async function resolveAuthHeaders(descriptor = {}, options = {}) {
  if (!descriptor.auth || descriptor.auth.type === "none") return {};
  if (!descriptor.auth.secretRef) {
    throw runtimeError("MCP_AUTH_CONFIG_REQUIRED", "MCP server authentication is not configured.", 409);
  }
  if (typeof options.resolveSecret !== "function") {
    throw runtimeError("MCP_SECRET_RESOLVER_REQUIRED", "MCP secret resolver is unavailable.", 500);
  }
  const secret = await options.resolveSecret(descriptor.auth.secretRef);
  if (!secret) throw runtimeError("MCP_AUTH_CONFIG_REQUIRED", "MCP server authentication is not configured.", 409);
  const headerName = descriptor.auth.headerName || "Authorization";
  const value = descriptor.auth.type === "bearer" ? `Bearer ${secret}` : String(secret);
  return { [headerName]: value };
}

async function readMcpResponse(response) {
  const contentType = String(response.headers?.get?.("content-type") || "").toLowerCase();
  const text = await response.text();
  let payload = null;
  if (contentType.includes("text/event-stream")) payload = parseSseJson(text);
  else {
    try { payload = text ? JSON.parse(text) : null; } catch (_error) { payload = null; }
  }
  if (!response.ok) {
    throw runtimeError("MCP_HTTP_REQUEST_FAILED", `MCP server returned HTTP ${response.status}.`, 502, {
      httpStatus: response.status,
      rpcError: payload?.error || null,
    });
  }
  if (!payload) throw runtimeError("MCP_RESPONSE_INVALID", "MCP server did not return a JSON-RPC response.", 502);
  if (payload.error) {
    throw runtimeError("MCP_RPC_ERROR", payload.error.message || "MCP server returned an error.", 502, { rpcError: payload.error });
  }
  return payload.result;
}

async function requestMcp(descriptor = {}, method = "", params = {}, options = {}) {
  const protocolVersion = descriptor.protocolVersion || MCP_PROTOCOL_VERSION;
  if (protocolVersion !== MCP_PROTOCOL_VERSION) {
    throw runtimeError("MCP_PROTOCOL_VERSION_UNSUPPORTED", `MCP protocol ${protocolVersion} is not supported by this runtime.`);
  }
  const endpoint = await assertSafeMcpEndpoint(descriptor.endpoint, options);
  const authHeaders = await resolveAuthHeaders(descriptor, options);
  const bodyParams = { ...(params || {}), _meta: requestMeta(protocolVersion) };
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": protocolVersion,
    "Mcp-Method": method,
    ...authHeaders,
    ...(options.extraHeaders || {}),
  };
  if (["tools/call", "resources/read", "prompts/get"].includes(method)) {
    headers["Mcp-Name"] = encodeMcpHeader(bodyParams.name || bodyParams.uri || "");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(options.timeoutMs || 15000));
  try {
    const response = await (options.fetchImpl || global.fetch)(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: `mcp_${crypto.randomBytes(8).toString("hex")}`,
        method,
        params: bodyParams,
      }),
      signal: controller.signal,
      redirect: "error",
    });
    return await readMcpResponse(response);
  } catch (error) {
    if (error.name === "AbortError") throw runtimeError("MCP_REQUEST_TIMEOUT", "MCP request timed out.", 504);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function discoverMcpTools(descriptor = {}, options = {}) {
  const allTools = [];
  const excludedTools = [];
  let cursor = "";
  let ttlMs = 300000;
  let cacheScope = "private";
  const toolNames = new Set();
  for (let page = 0; page < Number(options.maxPages || 20); page += 1) {
    const result = await requestMcp(descriptor, "tools/list", cursor ? { cursor } : {}, options);
    ttlMs = Math.max(0, Number(result?.ttlMs || ttlMs));
    cacheScope = String(result?.cacheScope || cacheScope);
    for (const rawTool of result?.tools || []) {
      const validation = validateMcpTool(rawTool);
      const allowed = !descriptor.allowedTools?.length || descriptor.allowedTools.includes(validation.tool.name);
      const denied = descriptor.deniedTools?.includes(validation.tool.name);
      const duplicate = toolNames.has(validation.tool.name);
      if (!validation.valid || !allowed || denied || duplicate) {
        excludedTools.push({
          name: validation.tool.name,
          errors: duplicate ? [...validation.errors, "MCP_TOOL_NAME_DUPLICATE"] : validation.errors,
          policyFiltered: !allowed || denied,
        });
      } else {
        toolNames.add(validation.tool.name);
        allTools.push(validation.tool);
      }
    }
    cursor = String(result?.nextCursor || "");
    if (!cursor) break;
  }
  return { tools: allTools, excludedTools, ttlMs, cacheScope };
}

async function registerMcpPlugin(manifestInput = {}, verification = {}, options = {}) {
  const manifest = normalizePluginManifest(manifestInput);
  if (!verification.packageVerified || !manifest.publisher.verified) {
    throw runtimeError("MCP_PLUGIN_VERIFICATION_REQUIRED", "Only verified installed plugin packages may register MCP servers.", 409);
  }
  const registrations = [];
  for (const descriptor of manifest.components.mcpServers) {
    if (!descriptor.autoRegister) {
      registrations.push({ pluginId: manifest.id, serverId: descriptor.id, status: "disabled", tools: [] });
      continue;
    }
    if (descriptor.transport !== "streamable_http") {
      registrations.push({
        pluginId: manifest.id,
        serverId: descriptor.id,
        status: "blocked",
        code: "MCP_LOCAL_PROCESS_SECURITY_REVIEW_REQUIRED",
        tools: [],
      });
      continue;
    }
    try {
      const discovery = await discoverMcpTools(descriptor, options);
      const authorizedTools = discovery.tools.filter((tool) => manifest.permissions.some((permission) => (
        (permission.actions || []).includes(tool.name) || (permission.actions || []).includes("*")
      )));
      const permissionExcludedTools = discovery.tools
        .filter((tool) => !authorizedTools.includes(tool))
        .map((tool) => ({
          name: tool.name,
          errors: ["MCP_TOOL_PERMISSION_UNDECLARED"],
          policyFiltered: true,
        }));
      registrations.push({
        pluginId: manifest.id,
        pluginVersion: manifest.version,
        serverId: descriptor.id,
        endpoint: descriptor.endpoint,
        protocolVersion: descriptor.protocolVersion,
        auth: descriptor.auth,
        status: "ready",
        registeredAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + discovery.ttlMs).toISOString(),
        cacheScope: discovery.cacheScope,
        tools: authorizedTools.map((tool) => ({
          ...tool,
          id: `${manifest.id}.${descriptor.id}.${tool.name}`,
          pluginId: manifest.id,
          serverId: descriptor.id,
          transport: descriptor.transport,
          permissions: manifest.permissions
            .filter((permission) => (permission.actions || []).includes(tool.name) || (permission.actions || []).includes("*"))
            .map((permission) => ({
              id: permission.id,
              risk: permission.risk,
              scopes: permission.scopes || [],
            })),
        })),
        excludedTools: [...discovery.excludedTools, ...permissionExcludedTools],
      });
    } catch (error) {
      registrations.push({
        pluginId: manifest.id,
        pluginVersion: manifest.version,
        serverId: descriptor.id,
        endpoint: descriptor.endpoint,
        protocolVersion: descriptor.protocolVersion,
        auth: descriptor.auth,
        status: error.code === "MCP_AUTH_CONFIG_REQUIRED" ? "needs_config" : "blocked",
        code: error.code || "MCP_REGISTRATION_FAILED",
        message: error.message,
        tools: [],
      });
    }
  }
  return registrations;
}

async function callRegisteredMcpTool(registration = {}, toolName = "", args = {}, options = {}) {
  if (registration.status !== "ready") {
    throw runtimeError("MCP_SERVER_NOT_READY", "MCP server is not ready for tool execution.", 409);
  }
  const tool = (registration.tools || []).find((item) => item.name === toolName || item.id === toolName);
  if (!tool) throw runtimeError("MCP_TOOL_NOT_REGISTERED", "MCP tool is not registered.", 404);
  if (typeof options.authorize === "function") {
    const decision = await options.authorize({ registration, tool, args });
    if (!decision?.allowed) {
      throw runtimeError(decision?.code || "MCP_TOOL_POLICY_BLOCKED", decision?.message || "MCP tool was blocked by policy.", 403);
    }
  }
  const descriptor = {
    endpoint: registration.endpoint,
    protocolVersion: registration.protocolVersion,
    auth: options.auth || registration.auth || { type: "none" },
  };
  return requestMcp(descriptor, "tools/call", { name: tool.name, arguments: args || {} }, {
    ...options,
    extraHeaders: { ...(options.extraHeaders || {}), ...customToolHeaders(tool, args || {}) },
  });
}

module.exports = {
  MCP_PROTOCOL_VERSION,
  MCP_CLIENT_INFO,
  validateMcpEndpoint,
  assertSafeMcpEndpoint,
  validateMcpTool,
  discoverMcpTools,
  registerMcpPlugin,
  callRegisteredMcpTool,
  encodeMcpHeader,
};
