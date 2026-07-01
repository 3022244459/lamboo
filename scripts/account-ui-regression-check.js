const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const appJs = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
const serverJs = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");

assert.match(appJs, /function mergeControlPlanePayload\(/, "frontend must merge cloud control plane payloads");
assert.match(appJs, /async function refreshControlPlaneState\(/, "frontend must refresh account and billing status");
assert.match(appJs, /async function ensureMissionDispatchAllowed\(/, "mission dispatch must have account gate");
assert.match(appJs, /if \(!\(await ensureMissionDispatchAllowed\(\)\)\) return;/, "mission submit must run account gate before dispatch");
assert.match(appJs, /await bindCurrentAccountDevice\(\)/, "login flow should auto-bind the current device");
assert.match(appJs, /function startPricingOrderPolling\(/, "pricing modal must poll payment order state after checkout creation");
assert.match(appJs, /\/api\/billing\/orders\/\$\{encodeURIComponent\(targetOrderId\)\}/, "pricing order polling must query billing order state");
assert.match(appJs, /stopPricingOrderPolling\(\);\s*pricingModal = null/s, "closing pricing modal must stop payment order polling");
assert.doesNotMatch(appJs, /"\/api\/account\/login"/, "frontend must not use legacy direct account login");
assert.match(appJs, /"\/api\/auth\/request-code"/, "frontend must request email login code");
assert.match(appJs, /"\/api\/auth\/verify-code"/, "frontend must verify email login code");
assert.match(
  appJs,
  /function renderHybridRuntimePanel\(\)[\s\S]*const enterpriseSecurity = runtime\.enterpriseSecurity \|\| \{\};/,
  "hybrid runtime panel must declare enterpriseSecurity before rendering enterprise security status",
);
assert.match(serverJs, /cloudControlPlaneRuntime/, "client state must expose cloud control plane runtime mode");
assert.match(serverJs, /external:\s*Boolean\(process\.env\.CLOUD_CONTROL_PLANE_URL\)/, "state must tell the frontend when external control plane is configured");

console.log("Account UI regression passed: cloud login, device binding, and dispatch gate are wired.");
