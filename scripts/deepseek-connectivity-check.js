const fs = require("fs");
const path = require("path");

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

async function main() {
  loadEnv(path.join(__dirname, "..", ".env"));
  const apiKey = process.env.DEEPSEEK_API_KEY || "";
  const baseUrl = String(process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-pro";
  if (!apiKey) throw new Error("DEEPSEEK_API_KEY is not configured");

  const startedAt = Date.now();
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "Return only this JSON object: {\"ok\":true}" }],
      response_format: { type: "json_object" },
      thinking: { type: "disabled" },
      stream: false,
    }),
  });
  const payload = await response.json();
  console.log(JSON.stringify({
    status: response.status,
    ok: response.ok,
    elapsedMs: Date.now() - startedAt,
    error: payload.error?.message || "",
    hasContent: Boolean(payload.choices?.[0]?.message?.content),
    model: payload.model || model,
  }, null, 2));
  if (!response.ok || !payload.choices?.[0]?.message?.content) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({ name: error.name, message: error.message }, null, 2));
  process.exitCode = 1;
});
