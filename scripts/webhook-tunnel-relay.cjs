const http = require("http");

const RELAY_PORT = Number(process.env.LAMBOO_WEBHOOK_RELAY_PORT || 4191);
const TARGET_HOST = process.env.LAMBOO_WEBHOOK_TARGET_HOST || "127.0.0.1";
const TARGET_PORT = Number(process.env.LAMBOO_WEBHOOK_TARGET_PORT || 4179);

const allowedPathPatterns = [
  /^\/api\/customer-service\/wecom\/callback(?:$|[/?#])/,
  /^\/api\/customer-service\/webhooks\/[^/?#]+(?:$|[/?#])/,
];

function isAllowedPath(url = "") {
  return allowedPathPatterns.some((pattern) => pattern.test(url));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sanitizeHeaders(headers = {}) {
  const next = { ...headers };
  delete next.host;
  delete next.connection;
  delete next["keep-alive"];
  delete next["proxy-authenticate"];
  delete next["proxy-authorization"];
  delete next.te;
  delete next.trailer;
  delete next["transfer-encoding"];
  delete next.upgrade;
  return next;
}

async function forward(req, res, body) {
  const startedAt = Date.now();
  const options = {
    hostname: TARGET_HOST,
    port: TARGET_PORT,
    method: req.method,
    path: req.url,
    headers: {
      ...sanitizeHeaders(req.headers),
      "x-lamboo-webhook-relay": "1",
      "x-forwarded-host": req.headers.host || "",
      "x-forwarded-proto": "https",
      "content-length": String(body.length),
    },
  };

  const upstream = http.request(options, (upstreamRes) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} -> ${upstreamRes.statusCode} ${Date.now() - startedAt}ms`);
    res.writeHead(upstreamRes.statusCode || 502, sanitizeHeaders(upstreamRes.headers));
    upstreamRes.pipe(res);
  });

  upstream.on("error", (error) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} -> upstream error ${error.message}`);
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "WEBHOOK_RELAY_UPSTREAM_FAILED", message: error.message }));
  });

  if (body.length) upstream.write(body);
  upstream.end();
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/health") {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} -> 200`);
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, relayPort: RELAY_PORT, target: `http://${TARGET_HOST}:${TARGET_PORT}` }));
    return;
  }

  if (!isAllowedPath(req.url || "")) {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} -> 403 blocked`);
    res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "WEBHOOK_RELAY_PATH_BLOCKED" }));
    return;
  }

  try {
    const body = await readBody(req);
    await forward(req, res, body);
  } catch (error) {
    res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "WEBHOOK_RELAY_FAILED", message: error.message }));
  }
});

server.listen(RELAY_PORT, "127.0.0.1", () => {
  console.log(`lamboo webhook relay listening on http://127.0.0.1:${RELAY_PORT}`);
  console.log(`allowed paths: /api/customer-service/wecom/callback, /api/customer-service/webhooks/:platform`);
  console.log(`target runtime: http://${TARGET_HOST}:${TARGET_PORT}`);
});
