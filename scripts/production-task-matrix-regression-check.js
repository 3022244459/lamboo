const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const {
  TENANTS,
  makeTenantData,
  validateMatrixContract,
} = require("./production-task-matrix-contract");

const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-matrix-contract-"));
process.env.LAMBOO_DATA_DIR = path.join(temporaryRoot, "data");
process.env.LAMBOO_RUNTIME_STATE_DIR = path.join(temporaryRoot, "runtime");
process.env.CODEX_OUTPUT_ROOT = path.join(temporaryRoot, "outputs");

const { buildCeoContextMemory } = require("../server");

const result = validateMatrixContract();
const liveSmokeSource = fs.readFileSync(path.join(__dirname, "production-task-matrix-live-smoke.js"), "utf8");
assert.match(liveSmokeSource, /COUNT\(\*\) FILTER \(WHERE NOT passed\)::int AS failed/, "live matrix must report failed acceptance rows without confusing them with tenant isolation");
assert(!liveSmokeSource.includes("PostgreSQL contains failed acceptance rows after a passing matrix"), "tenant isolation must remain inspectable when a business acceptance fails");
assert.match(liveSmokeSource, /PRODUCTION_TASK_MATRIX_PLAN_TIMEOUT_MS/, "live matrix must bound CEO planning time");
assert.match(liveSmokeSource, /PRODUCTION_TASK_MATRIX_EXECUTION_TIMEOUT_MS/, "live matrix must bound execution time");
assert.match(liveSmokeSource, /production-task-matrix-progress\.json/, "live matrix must checkpoint progress before the final report");
const alphaContext = buildCeoContextMemory("分析当前客服会话", null, makeTenantData("alpha"));
const betaContext = buildCeoContextMemory("分析当前客服会话", null, makeTenantData("beta"));
const alphaJson = JSON.stringify(alphaContext.customerServiceWorkspace);
const betaJson = JSON.stringify(betaContext.customerServiceWorkspace);
assert(alphaJson.includes(TENANTS.alpha.marker), "alpha CEO context must expose its own customer-service evidence");
assert(!alphaJson.includes(TENANTS.beta.marker), "alpha CEO context leaked beta customer-service evidence");
assert(betaJson.includes(TENANTS.beta.marker), "beta CEO context must expose its own customer-service evidence");
assert(!betaJson.includes(TENANTS.alpha.marker), "beta CEO context leaked alpha customer-service evidence");
assert.equal(alphaContext.customerServiceWorkspace.scope.accountId, TENANTS.alpha.accountId);
assert.equal(betaContext.customerServiceWorkspace.scope.accountId, TENANTS.beta.accountId);

console.log(JSON.stringify({
  status: "passed",
  ...result,
  customerServiceContextIsolation: "passed",
}, null, 2));
