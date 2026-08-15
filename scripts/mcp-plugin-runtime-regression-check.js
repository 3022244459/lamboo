const assert = require("assert");

const {
  resolvePluginPolicy,
  validatePluginManifest,
} = require("../packages/plugin-runtime");
const {
  MCP_PROTOCOL_VERSION,
  registerMcpPlugin,
  callRegisteredMcpTool,
  validateMcpEndpoint,
  validateMcpTool,
} = require("../packages/mcp-plugin-runtime");

async function main() {
  const requests = [];
  const fetchImpl = async (_url, init = {}) => {
    const body = JSON.parse(init.body || "{}");
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
    requests.push({ headers, body });
    assert.equal(init.method, "POST");
    assert.equal(headers["mcp-protocol-version"], MCP_PROTOCOL_VERSION);
    assert.equal(headers["mcp-method"], body.method);
    assert.equal(body.params._meta["io.modelcontextprotocol/protocolVersion"], MCP_PROTOCOL_VERSION);
    if (body.method === "tools/list") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          resultType: "complete",
          tools: [
            {
              name: "lookup_customer",
              title: "Lookup customer",
              description: "Read a customer by id.",
              inputSchema: {
                type: "object",
                properties: {
                  customerId: { type: "string", "x-mcp-header": "Customer-Id" },
                },
                required: ["customerId"],
              },
            },
            {
              name: "invalid tool name",
              inputSchema: { type: "object" },
            },
          ],
          ttlMs: 60000,
          cacheScope: "private",
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (body.method === "tools/call") {
      assert.equal(headers["mcp-name"], "lookup_customer");
      assert.equal(headers["mcp-param-customer-id"], "cust_1");
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          resultType: "complete",
          content: [{ type: "text", text: "Customer found" }],
          structuredContent: { id: body.params.arguments.customerId },
          isError: false,
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Method not found" } }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };
  const endpoint = "http://127.0.0.1:43123/mcp";

  const manifest = {
    protocolVersion: "lamboo.plugin.v1",
    id: "customer-mcp",
    name: "Customer MCP",
    version: "1.0.0",
    availability: "installed",
    publisher: { name: "Verified Test Publisher", verified: true },
    capabilities: ["customer.lookup"],
    components: {
      mcpServers: [
        {
          id: "customer_data",
          transport: "streamable_http",
          endpoint,
          protocolVersion: MCP_PROTOCOL_VERSION,
          allowedTools: ["lookup_customer", "invalid tool name"],
        },
      ],
    },
    runtime: { type: "mcp" },
    auth: { type: "none", required: false },
    permissions: [{ id: "network_read", actions: ["lookup_customer"], risk: "low" }],
  };

  try {
    const validation = validatePluginManifest(manifest, { requireActionLevelPermissions: true });
    assert.equal(validation.valid, true, JSON.stringify(validation.errors));
    assert.throws(
      () => validateMcpEndpoint(endpoint),
      (error) => error.code === "MCP_ENDPOINT_HTTPS_REQUIRED",
      "Plain HTTP/private-network MCP endpoints must be blocked outside explicit local test mode.",
    );
    const registrations = await registerMcpPlugin(manifest, { packageVerified: true }, { allowLoopback: true, fetchImpl });
    assert.equal(registrations.length, 1);
    assert.equal(registrations[0].status, "ready");
    assert.equal(registrations[0].tools.length, 1, "Malformed tool definitions must be excluded without hiding valid tools.");
    assert.equal(registrations[0].tools[0].id, "customer-mcp.customer_data.lookup_customer");
    assert.equal(registrations[0].excludedTools[0].errors[0], "MCP_TOOL_NAME_INVALID");

    const result = await callRegisteredMcpTool(registrations[0], "lookup_customer", { customerId: "cust_1" }, {
      allowLoopback: true,
      fetchImpl,
      authorize: async () => ({ allowed: true }),
    });
    assert.equal(result.structuredContent.id, "cust_1");
    assert.equal(requests.length, 2);

    await assert.rejects(
      () => registerMcpPlugin({ ...manifest, publisher: { name: "Unknown", verified: false } }, { packageVerified: true }, { allowLoopback: true, fetchImpl }),
      (error) => error.code === "MCP_PLUGIN_VERIFICATION_REQUIRED",
    );

    const stdioRegistration = await registerMcpPlugin({
      ...manifest,
      components: { mcpServers: [{ id: "local", transport: "stdio", entry: "node" }] },
    }, { packageVerified: true }, { allowLoopback: true, fetchImpl });
    assert.equal(stdioRegistration[0].status, "blocked");
    assert.equal(stdioRegistration[0].code, "MCP_LOCAL_PROCESS_SECURITY_REVIEW_REQUIRED");

    const invalidHeaderTool = validateMcpTool({
      name: "unsafe_header",
      inputSchema: { type: "object", properties: { value: { type: "object", "x-mcp-header": "Bad Header" } } },
    });
    assert.equal(invalidHeaderTool.valid, false);

    const deniedByOrganization = resolvePluginPolicy({
      pluginId: "customer-mcp",
      action: "lookup_customer",
      roles: ["member"],
      policies: {
        system: { default: { effect: "allow", installation: "allow" } },
        organization: { plugins: { "customer-mcp": { effect: "deny" } } },
        workspace: { plugins: { "customer-mcp": { effect: "allow" } } },
        roles: {},
        user: {},
      },
      missionPolicy: { plugins: { "customer-mcp": { effect: "allow" } } },
    });
    assert.equal(deniedByOrganization.enabled, false, "Lower scopes must not override an upper-scope deny.");

    const actionRestricted = resolvePluginPolicy({
      pluginId: "customer-mcp",
      action: "delete_customer",
      roles: ["member"],
      policies: {
        system: { default: { effect: "allow" } },
        organization: {},
        workspace: { plugins: { "customer-mcp": { allowedActions: ["lookup_customer"] } } },
        roles: {},
        user: {},
      },
    });
    assert.equal(actionRestricted.enabled, true);
    assert.equal(actionRestricted.actionAllowed, false);
  } finally {}

  console.log("mcp-plugin-runtime-regression-check: passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
