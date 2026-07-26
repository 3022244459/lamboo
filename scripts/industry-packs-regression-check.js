const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  REQUIRED_INDUSTRY_PACK_IDS,
  buildIndustryCeoContext,
  buildIndustryProductBlueprint,
  getIndustryPack,
  getIndustryPacks,
  resolveIndustryPackFromText,
  validateIndustryPack,
} = require("../packages/industry-packs");

function assertIncludes(list, value, label) {
  assert(
    Array.isArray(list) && list.includes(value),
    `${label} should include ${value}`,
  );
}

const packs = getIndustryPacks();
assert.strictEqual(packs.length, 3, "lamboo should expose exactly 3 sellable industry systems first");
assert.deepStrictEqual(
  packs.map((pack) => pack.id).sort(),
  [...REQUIRED_INDUSTRY_PACK_IDS].sort(),
  "required industry pack ids should be present",
);

for (const pack of packs) {
  const validation = validateIndustryPack(pack);
  assert.deepStrictEqual(validation.errors, [], `${pack.id} should pass pack validation`);
  assert(validation.ok, `${pack.id} should be valid`);
  assert(pack.editionName.startsWith("Lamboo "), `${pack.id} should be sold as a Lamboo edition`);
  assert(pack.valuePromise && !pack.valuePromise.includes("node"), `${pack.id} valuePromise should be business-facing`);
  assert(pack.ceoContext.length >= 3, `${pack.id} should carry CEO guidance`);
  assert(pack.deliverables.length >= 4, `${pack.id} should declare owner-visible deliverables`);
  assert(pack.productBlueprint && typeof pack.productBlueprint === "object", `${pack.id} should declare an edition product blueprint`);
  const context = buildIndustryCeoContext(pack.id);
  assert.strictEqual(context.industryPackId, pack.id, `${pack.id} CEO context should be addressable by id`);
  assert.deepStrictEqual(context.defaultModules, pack.defaultModules, `${pack.id} CEO context should preserve modules`);
  assert(buildIndustryProductBlueprint(pack.id), `${pack.id} product blueprint should be addressable by id`);
}

const siteHtml = fs.readFileSync(path.join(__dirname, "..", "public", "site.html"), "utf8");
const appJs = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
const serverJs = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
for (const pack of packs) {
  assert(
    siteHtml.includes(pack.editionName),
    `site copy should mention ${pack.editionName}`,
  );
}
assert(
  siteHtml.includes("按行业系统购买"),
  "site pricing should position lamboo as industry systems, not generic agent tooling",
);
assert(
  siteHtml.includes("购买对应行业系统后"),
  "site pricing should explain industry edition is bound before product use",
);
assert(
  !siteHtml.includes("先选择 Commerce") && !siteHtml.includes("选择一套行业蓝图"),
  "public pricing must not ask customers to choose an industry system inside the product",
);
assert(
  appJs.includes("升级当前行业系统方案") && appJs.includes("客户侧只查看当前版本"),
  "app pricing/settings should treat industry edition as a bound entitlement",
);
assert(
  !appJs.includes("选择适合你的行业系统方案")
    && !appJs.includes("选择一套行业蓝图")
    && !appJs.includes("调整行业版本"),
  "app copy must not expose customer-facing industry switching",
);

const commerce = getIndustryPack("commerce");
assertIncludes(commerce.defaultModules, "multi_store_ai_inbox", "commerce modules");
assertIncludes(commerce.connectors, "douyin_shop", "commerce connectors");
assertIncludes(commerce.kpis, "bad_review_risk", "commerce kpis");
const commerceBlueprint = buildIndustryProductBlueprint("commerce");
assert(commerceBlueprint?.customerService, "commerce should expose a customer service product blueprint");
assert(
  commerceBlueprint.customerService.stores.length >= 6,
  "commerce customer service blueprint should seed multi-platform stores",
);
assert(
  commerceBlueprint.customerService.stores.every((store) => (
    store.authStatus === "needs_config"
      && store.online === false
      && store.aiOn === false
      && Number(store.conversations || 0) === 0
  )),
  "commerce blueprint stores must be honest setup templates, not fake connected stores or traffic",
);
assert(
  appJs.includes("getCustomerServiceRealMetrics")
    && appJs.includes("暂无真实会话")
    && appJs.includes("暂无真实处理记录"),
  "customer service KPI cards should render from real channel, conversation, and AI decision records",
);
assert(
  !appJs.includes("<strong>82.4%</strong>")
    && !appJs.includes("stores.reduce((sum, item) => sum + item.conversations, 0)")
    && !serverJs.includes("autoResolutionRate: 82.4"),
  "customer service KPI cards must not retain demo traffic or hard-coded resolution rates",
);
assert(
  commerceBlueprint.customerService.knowledgeCategories.length >= 6,
  "commerce customer service blueprint should seed customer service knowledge categories",
);
assert(
  commerceBlueprint.customerService.knowledgeArticles.length >= 6,
  "commerce customer service blueprint should seed customer service knowledge articles",
);
assert(
  commerceBlueprint.customerService.quickActions.some((action) => action.action === "create_after_sale_ticket"),
  "commerce customer service blueprint should include after-sales ticket action",
);
assert(
  commerceBlueprint.customerService.aiModes.some((mode) => mode.id === "auto_high_confidence"),
  "commerce customer service blueprint should include safe auto-reply mode",
);

const manufacturing = getIndustryPack("manufacturing");
assertIncludes(manufacturing.defaultModules, "production_progress_watch", "manufacturing modules");
assertIncludes(manufacturing.connectors, "mes_api", "manufacturing connectors");
assertIncludes(manufacturing.kpis, "equipment_downtime_minutes", "manufacturing kpis");
const manufacturingBlueprint = buildIndustryProductBlueprint("manufacturing");
assert(
  manufacturingBlueprint.factoryOps.watchTemplates.length >= 4,
  "manufacturing blueprint should include production watch templates",
);
assert(
  manufacturingBlueprint.factoryOps.dataSources.some((source) => source.id === "mes_api"),
  "manufacturing blueprint should include MES data source boundary",
);

const localService = getIndustryPack("local_service");
assertIncludes(localService.defaultModules, "appointment_followup", "local service modules");
assertIncludes(localService.connectors, "calendar", "local service connectors");
assertIncludes(localService.kpis, "missed_leads", "local service kpis");
const localServiceBlueprint = buildIndustryProductBlueprint("local_service");
assert(
  localServiceBlueprint.serviceOps.workflowTemplates.length >= 4,
  "local service blueprint should include lead and appointment workflows",
);
assert(
  localServiceBlueprint.serviceOps.leadSources.some((source) => source.id === "wechat"),
  "local service blueprint should include WeChat lead source boundary",
);

assert.strictEqual(
  resolveIndustryPackFromText("帮我的抖店和淘宝店铺做 AI 客服、售后和差评风险监控").pack.id,
  "commerce",
  "ecommerce language should resolve to Lamboo Commerce",
);
assert.strictEqual(
  resolveIndustryPackFromText("我们工厂需要监控制造生产进度、物料缺料、质检异常和交期风险").pack.id,
  "manufacturing",
  "manufacturing language should resolve to Lamboo Factory",
);
assert.strictEqual(
  resolveIndustryPackFromText("教培门店需要预约、回访、复购和私域线索提醒").pack.id,
  "local_service",
  "local service language should resolve to Lamboo Service",
);

console.log("industry-packs regression check passed");
