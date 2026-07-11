const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const dockerfile = read("Dockerfile");
const compose = read("docker-compose.server.yml");
const envExample = read(".env.server.example");
const server = read("server.js");

assert.doesNotMatch(dockerfile, /@openai\/codex/, "unused Codex CLI must not inflate the production image");
assert.doesNotMatch(compose, /CODEX_HOME|codex-home/, "unused Codex authentication state must not be mounted");
assert.match(envExample, /^CEO_DISPATCH_PROVIDER=deepseek$/m);
assert.match(envExample, /^DESIGN_PROVIDER=deepseek$/m);
assert.match(envExample, /^CRAFT_PROVIDER=deepseek$/m);
assert.match(envExample, /^AI_PROVIDER=deepseek$/m);
assert.match(envExample, /^DEEPSEEK_MODEL=deepseek-v4-pro$/m);
assert.match(server, /else if \(AI_PROVIDER === "deepseek"\)/, "Code and QA must have a generic DeepSeek worker branch");
assert.match(server, /callDeepSeekStructured\(stageKey, mission, context\)/, "DeepSeek worker branch must execute structured stage generation");

console.log("DeepSeek worker deployment check passed.");
