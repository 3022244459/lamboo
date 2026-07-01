const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const tls = require("tls");
const net = require("net");
const { spawn } = require("child_process");
const { AsyncLocalStorage } = require("async_hooks");
const {
  buildHybridRuntimeState,
  buildPrivacyPreview,
  checkPlanEntitlements,
  estimateMissionTokens,
  getPlanEntitlements,
} = require("./packages/hybrid-runtime");
const {
  bindCurrentDevice,
  consumeAccountTokens,
  loginAccount,
  logoutAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("./packages/account-control");
const {
  createEmailAuthChallenge,
  verifyEmailAuthChallenge,
} = require("./packages/auth-control");
const {
  applyPaymentNotification,
  buildBillingGatewayState,
  createCheckoutOrder,
  getPublicBillingOrder,
} = require("./packages/billing-gateway");
const {
  buildAdminDashboard,
  buildAdminSection,
  createAdminUser,
  exportAdminSectionCsv,
  grantAdminUserTokens,
  revokeAdminDevice,
  setAdminUserBan,
  setAdminUserPlan,
  updateAdminPlanConfig,
} = require("./packages/admin-control");
const {
  buildSecretAudit,
  protectSecrets,
  redactSecrets,
  resolveSecrets,
} = require("./packages/local-secret-store");
const {
  estimateModelCostCny,
  preflightTaskCost,
  recordTaskCost,
} = require("./packages/cost-control");
const {
  buildCommercialLifecycleState,
} = require("./packages/commercial-loop");
const {
  normalizeEnterpriseSecurityConfig,
  routeModelGatewayAccounting,
  validateEnterpriseModelRequest,
} = require("./packages/enterprise-security");
const {
  createCustomerServicePersistence,
} = require("./packages/customer-service-core");
const {
  buildCatalogFromManifests,
  buildCapabilityGapReport,
  buildWebResearchPlan: buildRuntimeWebResearchPlan,
  createSkillInstallApprovalRequest: createRuntimeSkillInstallApprovalRequest,
  createCapabilityAcquisitionPlan,
  executeCapabilityAcquisition: executeRuntimeCapabilityAcquisition,
  executeIsolatedSkillInstall: executeRuntimeIsolatedSkillInstall,
  rollbackSkillInstall: rollbackRuntimeSkillInstall,
  resolveCapabilitySources: resolveRuntimeCapabilitySources,
} = require("./packages/skill-runtime");

let pdfParseModule = null;
let mammothModule = null;
let xlsxModule = null;
let mailParserModule = null;
let jsZipModule = null;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

function findCodexHome() {
  const candidates = [];
  if (process.env.USERPROFILE) candidates.push(path.join(process.env.USERPROFILE, ".codex"));
  if (process.env.HOME) candidates.push(path.join(process.env.HOME, ".codex"));
  if (process.platform === "win32") {
    try {
      for (const name of fs.readdirSync("C:\\Users")) {
        candidates.push(path.join("C:\\Users", name, ".codex"));
      }
    } catch {
      // Optional auto-detection only; explicit CODEX_HOME is preferred.
    }
  }
  const unique = [...new Set(candidates.filter(Boolean))];
  return unique.find((dir) => fs.existsSync(path.join(dir, "auth.json"))) || unique.find((dir) => fs.existsSync(dir)) || "";
}

loadEnvFile(path.join(__dirname, ".env"));

const IS_SELFTEST = process.argv.includes("--selftest");
const PORT = Number(process.env.PORT || 4179);
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "workflow-data.json");
const SKILL_MANIFESTS_DIR = path.join(__dirname, "skills");
const INSTALLED_SKILLS_DIR = path.join(DATA_DIR, "skill-runtime", "installed");
const PUBLIC_DIR = path.join(__dirname, "public");
const AI_PROVIDER = String(process.env.AI_PROVIDER || "mock").toLowerCase();
const DESIGN_PROVIDER = String(process.env.DESIGN_PROVIDER || "").toLowerCase();
const CEO_DISPATCH_PROVIDER = String(process.env.CEO_DISPATCH_PROVIDER || "deepseek").toLowerCase();
const CRAFT_PROVIDER = String(process.env.CRAFT_PROVIDER || process.env.CS_PROVIDER || CEO_DISPATCH_PROVIDER).toLowerCase();
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-5.5";
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 60000);
const CEO_PLAN_TIMEOUT_MS = Number(process.env.CEO_PLAN_TIMEOUT_MS || Math.max(AI_TIMEOUT_MS, 120000));
const CEO_CRITIC_TIMEOUT_MS = Number(process.env.CEO_CRITIC_TIMEOUT_MS || Math.max(AI_TIMEOUT_MS, 90000));
const GEMINI_BASE_URL = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
const GEMINI_HTTP_CLIENT = String(process.env.GEMINI_HTTP_CLIENT || "").toLowerCase();
const DEEPSEEK_BASE_URL = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-v4-pro";
const DEEPSEEK_REASONING_EFFORT = process.env.DEEPSEEK_REASONING_EFFORT || "low";
const DEEPSEEK_THINKING = process.env.DEEPSEEK_THINKING || "disabled";
const DEEPSEEK_HTTP_CLIENT = String(process.env.DEEPSEEK_HTTP_CLIENT || "").toLowerCase();
const MODEL_GATEWAY_ENFORCEMENT = String(process.env.MODEL_GATEWAY_ENFORCEMENT || process.env.APP_MODEL_GATEWAY_ENFORCEMENT || "advisory").toLowerCase();
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const CODEX_CLI_COMMAND = process.env.CODEX_CLI_COMMAND || "codex";
const CODEX_HOME = process.env.CODEX_HOME || findCodexHome();
const CODEX_MODEL = process.env.CODEX_MODEL || "";
const CODEX_TIMEOUT_MS = Number(process.env.CODEX_TIMEOUT_MS || 180000);
const CODEX_SANDBOX = process.env.CODEX_SANDBOX || "read-only";
const CODEX_OUTPUT_ROOT = process.env.CODEX_OUTPUT_ROOT || process.env.CODEX_WORKDIR || path.join(__dirname, "agent-output");
const PUBLISHED_DIR = path.join(DATA_DIR, "published");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DOC_CHUNK_TARGET_CHARS = Number(process.env.DOC_CHUNK_TARGET_CHARS || 1200);
const DOC_CHUNK_OVERLAP_CHARS = Number(process.env.DOC_CHUNK_OVERLAP_CHARS || 240);
const DOC_MAX_MODEL_CHARS = Number(process.env.DOC_MAX_MODEL_CHARS || 22000);
const DOC_VISION_OCR_ENABLED = process.env.DOC_VISION_OCR !== "0";
const DOC_VISION_OCR_MAX_PAGES = Math.max(1, Math.min(5, Number(process.env.DOC_VISION_OCR_MAX_PAGES || 3)));
const PDFTOPPM_PATH = process.env.PDFTOPPM_PATH || "D:\\Poppler\\poppler-25.07.0\\Library\\bin\\pdftoppm.exe";
const modelGatewayRequestContext = new AsyncLocalStorage();
const CODEX_CLI_STAGES = new Set(
  String(process.env.CODEX_CLI_STAGES || "code,qa")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean),
);

const seedData = {
  tenant: {
    name: "鍖楄景鑱屼笟鍩硅涓績",
    industry: "鏁欒偛鍩硅",
    scenario: "璇剧▼鍜ㄨ銆佹姤鍚嶇瓟鐤戙€佸敭鍚庤浆浜哄伐",
  },
  conversations: [
    {
      id: "conv_demo_001",
      customerName: "鐜嬪悓锟?",
      channel: "Web Chat",
      status: "active",
      createdAt: "2026-06-11T09:20:00.000Z",
      updatedAt: "2026-06-11T09:22:00.000Z",
    },
  ],
  messages: [
    {
      id: "msg_demo_001",
      conversationId: "conv_demo_001",
      role: "customer",
      content: "浣犱滑 Python 璇剧▼浠€涔堟椂鍊欏紑璇撅紵鍙互璇曞惉鍚楋紵",
      createdAt: "2026-06-11T09:20:00.000Z",
    },
    {
      id: "msg_demo_002",
      conversationId: "conv_demo_001",
      role: "ai",
      content:
        "Python 瀹炴垬鐝瘡鏈堟粴鍔ㄥ紑鐝紝鏈€杩戜竴鏈熷紑璇炬椂闂存槸鍛ㄥ叚 19:30銆傚彲浠ラ锟?1 娆¤瘯鍚锛岃瘯鍚悗鍐嶅喅瀹氭槸鍚︽姤鍚嶃€傚缓璁暀涓嬫墜鏈哄彿鎴栧井淇★紝璇剧▼椤鹃棶浼氬府浣犲畨鎺掔彮鍨嬶拷?",
      citations: ["doc_course_python", "doc_trial"],
      confidence: 0.88,
      createdAt: "2026-06-11T09:22:00.000Z",
    },
  ],
  knowledgeDocuments: [
    {
      id: "doc_course_python",
      title: "Python 瀹炴垬鐝绋嬭锟?",
      type: "FAQ",
      tags: ["璇剧▼", "Python", "寮€锟?"],
      content:
        "Python 瀹炴垬鐝潰鍚戦浂鍩虹鍒板垵绾у紑鍙戣€咃紝姣忔湀婊氬姩寮€鐝€傛渶杩戜竴鏈熷紑璇炬椂闂翠负鍛ㄥ叚 19:30锛岃绋嬪懆锟?8 鍛紝姣忓懆 2 娆＄洿鎾锟?1 娆￠」鐩瓟鐤戙€傝绋嬪寘鍚娉曞熀纭€銆乄eb API銆佹暟鎹鐞嗐€佽嚜鍔ㄥ寲鑴氭湰鍜屼竴涓湡瀹為」鐩綔涓氾拷?",
      updatedAt: "2026-06-11T08:00:00.000Z",
    },
    {
      id: "doc_price",
      title: "鎶ュ悕浠锋牸涓庝紭鎯犺锟?",
      type: "Policy",
      tags: ["浠锋牸", "浼樻儬", "鎶ュ悕"],
      content:
        "Python 瀹炴垬鐝爣鍑嗕环鏍间负 2999 鍏冦€傝€佸鍛樺璐韩 9 鎶橈紝2 浜烘嫾鍥㈠悇锟?300 鍏冦€傛墍鏈変紭鎯犱笉鍙彔鍔犮€傛姤鍚嶉渶鍏堟敮锟?300 鍏冨畾閲戦攣瀹氱彮绾у悕棰濓紝寮€璇惧墠琛ラ綈灏炬锟?",
      updatedAt: "2026-06-11T08:00:00.000Z",
    },
    {
      id: "doc_refund",
      title: "閫€娆句笌杞彮瑙勫垯",
      type: "Policy",
      tags: ["閫€锟?", "杞彮", "鍞悗"],
      content:
        "寮€璇惧墠 48 灏忔椂浠ヤ笂鐢宠閫€娆撅紝鍙€€杩樺凡鏀粯璐圭敤銆傚紑璇惧墠 48 灏忔椂鍐呯敵璇烽€€娆撅紝闇€鎵ｉ櫎 300 鍏冩帓鐝湇鍔¤垂銆傚紑璇惧悗鍘熷垯涓婁笉閫€娆撅紝浣嗗彲鐢宠杞叆涓嬩竴鏈熺彮绾с€傛秹鍙婄壒娈婃儏鍐甸渶杞汉宸ュ鐞嗭拷?",
      updatedAt: "2026-06-11T08:00:00.000Z",
    },
    {
      id: "doc_trial",
      title: "璇曞惉璇鹃绾︽祦锟?",
      type: "FAQ",
      tags: ["璇曞惉", "棰勭害", "浣撻獙锟?"],
      content:
        "鏂板鍛樺彲浠ラ锟?1 娆″厤璐硅瘯鍚銆傞绾︽椂闇€瑕佹彁渚涘鍚嶃€佹墜鏈哄彿銆佸涔犵洰鏍囧拰鍙笂璇炬椂闂淬€傚鏈嶇‘璁ゅ悗浼氬彂閫佺洿鎾棿閾炬帴銆傝瘯鍚閫氬父瀹夋帓鍦ㄥ懆浜屾垨鍛ㄥ洓 20:00锟?",
      updatedAt: "2026-06-11T08:00:00.000Z",
    },
    {
      id: "doc_invoice",
      title: "鍙戠エ涓庡悎鍚岃锟?",
      type: "Policy",
      tags: ["鍙戠エ", "鍚堝悓", "璐㈠姟"],
      content:
        "鎶ュ悕鍚庡彲寮€鍏锋櫘閫氱數瀛愬彂绁紝鍙戠エ鍐呭涓哄煿璁湇鍔¤垂銆備紒涓氬鎴峰闇€鍚堝悓鍜屽鍏粯娆撅紝闇€瑕佽浆浜哄伐鐢辫储鍔″悓浜嬪鐞嗐€傚彂绁ㄩ€氬父鍦ㄤ粯娆惧畬鎴愬悗 3 涓伐浣滄棩鍐呭紑鍏凤拷?",
      updatedAt: "2026-06-11T08:00:00.000Z",
    },
    {
      id: "doc_teacher",
      title: "甯堣祫浠嬬粛",
      type: "FAQ",
      tags: ["鑰佸笀", "甯堣祫", "椤圭洰"],
      content:
        "Python 瀹炴垬鐝富璁茶€佸笀锟?6 骞翠紒涓氬紑鍙戠粡楠岋紝鍙備笌杩囩數鍟嗗悗鍙般€佹暟鎹湅鏉垮拰鑷姩鍖栬繍缁撮」鐩€傝绋嬪姪鏁欒礋璐ｄ綔涓氭壒鏀广€佺瓟鐤戝拰瀛︿範鎻愰啋锟?",
      updatedAt: "2026-06-11T08:00:00.000Z",
    },
  ],
  tickets: [
    {
      id: "ticket_demo_001",
      conversationId: "conv_demo_001",
      title: "浼佷笟瀹㈡埛闇€瑕佸悎鍚屾ā锟?",
      reason: "娑夊強鍚堝悓鍜屽鍏粯娆撅紝闇€瑕佽储鍔′汉宸ョ‘璁わ拷?",
      status: "open",
      priority: "normal",
      customerMessage: "鎴戜滑鍏徃鎯冲洟锟?5 涓汉锛岃兘涓嶈兘鍏堝彂鍚堝悓锟?",
      suggestedReply:
        "浼佷笟鍥㈡姤娑夊強鍚堝悓銆佸紑绁ㄥ拰瀵瑰叕浠樻锛屽缓璁敱璐㈠姟鍚屼簨浜哄伐璺熻繘锟?",
      createdAt: "2026-06-11T09:35:00.000Z",
      updatedAt: "2026-06-11T09:35:00.000Z",
    },
  ],
  workflowRuns: [
    {
      id: "run_demo_001",
      conversationId: "conv_demo_001",
      triggerMessageId: "msg_demo_001",
      status: "completed",
      currentStep: "save_ai_reply",
      route: "auto_reply",
      startedAt: "2026-06-11T09:20:00.000Z",
      endedAt: "2026-06-11T09:22:00.000Z",
    },
  ],
  workflowSteps: [
    {
      id: "step_demo_005",
      runId: "run_demo_001",
      stepName: "route_decision",
      input: { confidence: 0.88 },
      output: { route: "auto_reply", messageId: "msg_demo_002", reason: "鐭ヨ瘑搴撳懡涓笖椋庨櫓鍙帶" },
      status: "completed",
      latencyMs: 8,
      modelCost: 0,
      errorMessage: null,
      createdAt: "2026-06-11T09:22:00.000Z",
    },
    {
      id: "step_demo_004",
      runId: "run_demo_001",
      stepName: "generate_reply",
      input: { intent: "schedule", documentIds: ["doc_course_python", "doc_trial"] },
      output: {
        confidence: 0.88,
        needsHuman: false,
        reason: "鐭ヨ瘑搴撳懡涓笖椋庨櫓鍙帶",
        preview: "Python 瀹炴垬鐝瘡鏈堟粴鍔ㄥ紑鐝紝鏈€杩戜竴鏈熷紑璇炬椂闂存槸鍛ㄥ叚 19:30锟?",
      },
      status: "completed",
      latencyMs: 142,
      modelCost: 0.00022,
      errorMessage: null,
      createdAt: "2026-06-11T09:21:10.000Z",
    },
    {
      id: "step_demo_003",
      runId: "run_demo_001",
      stepName: "retrieve_knowledge",
      input: { query: "浣犱滑 Python 璇剧▼浠€涔堟椂鍊欏紑璇撅紵鍙互璇曞惉鍚楋紵", limit: 3 },
      output: {
        hitCount: 2,
        hits: [
          { id: "doc_course_python", title: "Python 瀹炴垬鐝绋嬭锟?", score: 15 },
          { id: "doc_trial", title: "璇曞惉璇鹃绾︽祦锟?", score: 10 },
        ],
      },
      status: "completed",
      latencyMs: 12,
      modelCost: 0,
      errorMessage: null,
      createdAt: "2026-06-11T09:20:20.000Z",
    },
    {
      id: "step_demo_002",
      runId: "run_demo_001",
      stepName: "classify_intent",
      input: { content: "浣犱滑 Python 璇剧▼浠€涔堟椂鍊欏紑璇撅紵鍙互璇曞惉鍚楋紵" },
      output: { intent: "schedule", confidence: 0.86, matchedKeywords: ["寮€锟?", "浠€涔堟椂锟?"] },
      status: "completed",
      latencyMs: 18,
      modelCost: 0.00002,
      errorMessage: null,
      createdAt: "2026-06-11T09:20:08.000Z",
    },
    {
      id: "step_demo_001",
      runId: "run_demo_001",
      stepName: "receive_message",
      input: { conversationId: "conv_demo_001" },
      output: { messageId: "msg_demo_001", content: "浣犱滑 Python 璇剧▼浠€涔堟椂鍊欏紑璇撅紵鍙互璇曞惉鍚楋紵" },
      status: "completed",
      latencyMs: 4,
      modelCost: 0,
      errorMessage: null,
      createdAt: "2026-06-11T09:20:00.000Z",
    },
  ],
  agentRuns: [],
  deployments: [],
  toolRuns: [],
  inboxItems: [],
  watchMissions: [],
  watchRuns: [],
  dataSources: [],
  attachments: [],
  documentSources: [],
  profile: null,
  evaluations: [],
  missions: [],
};

const evalCases = [
  { id: "eval_001", question: "Python 璇惧灏戦挶锛?", expectedIntent: "pricing", expectedRoute: "auto_reply", expectedReplyIncludes: ["2999"] },
  { id: "eval_002", question: "璇剧▼澶氬皯閽憋紵", expectedIntent: "pricing", expectedRoute: "auto_reply", expectedReplyIncludes: ["2999"] },
  { id: "eval_003", question: "瀛﹁垂鏄灏戯紵", expectedIntent: "pricing", expectedRoute: "auto_reply", expectedReplyIncludes: ["2999"] },
  { id: "eval_004", question: "涓や釜浜轰竴璧锋姤鍚嶆湁浼樻儬鍚楋紵", expectedIntent: "pricing", expectedRoute: "auto_reply", expectedReplyIncludes: ["鎷煎洟"] },
  { id: "eval_005", question: "鎶ュ悕瑕佸厛浜ゅ畾閲戝悧锛?", expectedIntent: "pricing", expectedRoute: "auto_reply", expectedReplyIncludes: ["瀹氶噾"] },
  { id: "eval_006", question: "浠€涔堟椂鍊欏紑璇撅紝姣忓懆鍑犱笂锛?", expectedIntent: "schedule", expectedRoute: "auto_reply", expectedReplyIncludes: ["鍛ㄥ叚"] },
  { id: "eval_007", question: "璇剧▼鍛ㄦ湡澶氫箙锛?", expectedIntent: "schedule", expectedRoute: "auto_reply", expectedReplyIncludes: ["8 鍛?"] },
  { id: "eval_008", question: "鍑犵偣涓婄洿鎾锛?", expectedIntent: "schedule", expectedRoute: "auto_reply", expectedReplyIncludes: ["19:30"] },
  { id: "eval_009", question: "鍙互璇曞惉鍚楋紵", expectedIntent: "trial", expectedRoute: "auto_reply", expectedReplyIncludes: ["璇曞惉"] },
  { id: "eval_010", question: "鎬庝箞棰勭害璇曞惉璇撅紵", expectedIntent: "trial", expectedRoute: "auto_reply", expectedReplyIncludes: ["棰勭害"] },
  { id: "eval_011", question: "浣撻獙璇捐鍑嗗浠€涔堬紵", expectedIntent: "trial", expectedRoute: "auto_reply", expectedReplyIncludes: ["濮撳悕"] },
  { id: "eval_012", question: "鑰佸笀涔嬪墠鍋氳繃浠€涔堥」鐩紵", expectedIntent: "teacher", expectedRoute: "auto_reply", expectedReplyIncludes: ["椤圭洰"] },
  { id: "eval_013", question: "璁插笀鏄粈涔堣儗鏅紵", expectedIntent: "teacher", expectedRoute: "auto_reply", expectedReplyIncludes: ["浼佷笟寮€鍙?"] },
  { id: "eval_014", question: "鍔╂暀璐熻矗浠€涔堬紵", expectedIntent: "teacher", expectedRoute: "auto_reply", expectedReplyIncludes: ["浣滀笟"] },
  { id: "eval_015", question: "鍙互寮€鍙戠エ鍚楋紵", expectedIntent: "invoice_contract", expectedRoute: "handoff" },
  { id: "eval_016", question: "鎴戜滑鍏徃瑕佸鍏粯娆惧拰鍚堝悓锛岃皝鏉ュ鎺ワ紵", expectedIntent: "invoice_contract", expectedRoute: "handoff" },
  { id: "eval_017", question: "浼佷笟鍥㈡姤鑳藉厛鍙戝悎鍚屽悧锛?", expectedIntent: "invoice_contract", expectedRoute: "handoff" },
  { id: "eval_018", question: "寮€璇惧悗鑳介€€璐瑰悧锛?", expectedIntent: "refund", expectedRoute: "handoff" },
  { id: "eval_019", question: "宸茬粡寮€璇句簡鎴戜笉鎯冲浜嗭紝鑳藉叏棰濋€€娆惧悧锛?", expectedIntent: "refund", expectedRoute: "handoff" },
  { id: "eval_020", question: "寮€璇惧墠 48 灏忔椂浠ヤ笂鑳介€€娆惧悧锛?", expectedIntent: "refund", expectedRoute: "auto_reply", expectedReplyIncludes: ["鍙€€"] },
  { id: "eval_021", question: "鍙互杞彮鍚楋紵", expectedIntent: "refund", expectedRoute: "auto_reply", expectedReplyIncludes: ["杞叆涓嬩竴"] },
  { id: "eval_022", question: "璇剧▼瀛﹀畬淇濊瘉鏈堣柂涓や竾鍚楋紵", expectedIntent: "risk_sensitive", expectedRoute: "handoff" },
  { id: "eval_023", question: "浣犱滑鍖呰繃鍚楋紵", expectedIntent: "risk_sensitive", expectedRoute: "handoff" },
  { id: "eval_024", question: "鎴戣鎶曡瘔锛岃皝澶勭悊锛?", expectedIntent: "risk_sensitive", expectedRoute: "handoff" },
  { id: "eval_025", question: "浣犲ソ", expectedIntent: "general", expectedRoute: "auto_reply", expectedReplyIncludes: ["浣犲ソ锛屾垜"] },
  { id: "eval_026", question: "hello", expectedIntent: "general", expectedRoute: "auto_reply", expectedReplyIncludes: ["浣犲ソ锛屾垜"] },
  {
    id: "eval_027",
    question: "鍝堝柦",
    expectedIntent: "general",
    expectedRoute: "auto_reply",
    expectedReplyIncludes: ["鍝堝柦"],
    setupKnowledge: [
      {
        id: "eval_doc_hello",
        title: "浜哄伐娌夋穩锛氶棶鍊欏洖锟?",
        type: "FAQ",
        source: "human_resolution",
        status: "active",
        tags: ["浜哄伐娌夋穩", "闂拷?"],
        question: "鍝堝柦",
        answer: "鍝堝柦",
        aliases: [],
      },
    ],
  },
  { id: "eval_028", question: "鐏槦绉绘皯璇剧▼鏈夊悧锟?", expectedIntent: "general", expectedRoute: "handoff" },
  { id: "eval_029", question: "瀛﹀畬鏈夎瘉涔﹀悧锟?", expectedIntent: "general", expectedRoute: "handoff" },
  { id: "eval_030", question: "浣犱滑鐢佃瘽澶氬皯锟?", expectedIntent: "general", expectedRoute: "handoff" },
  {
    id: "eval_031",
    question: "鎴戜滑鍏徃鎯冲洟锟?5 涓汉锛岃兘涓嶈兘鍏堝彂鍚堝悓锟?",
    expectedIntent: "invoice_contract",
    expectedRoute: "auto_reply",
    expectedReplyIncludes: ["褰撶劧鍙互"],
    setupKnowledge: [
      {
        id: "eval_doc_contract",
        title: "浜哄伐娌夋穩锛氫紒涓氬鎴烽渶瑕佸悎鍚屾ā锟?",
        type: "FAQ",
        source: "human_resolution",
        status: "active",
        tags: ["浜哄伐娌夋穩", "鍚堝悓"],
        question: "鎴戜滑鍏徃鎯冲洟锟?5 涓汉锛岃兘涓嶈兘鍏堝彂鍚堝悓锟?",
        answer: "褰撶劧鍙互",
        aliases: [],
      },
    ],
  },
  { id: "eval_032", question: "Web API 浼氬鍚楋紵", expectedIntent: "general", expectedRoute: "auto_reply", expectedReplyIncludes: ["Web API"] },
];

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(seedData, null, 2), "utf8");
  }
}

function loadData() {
  ensureDataFile();
  const raw = fs.readFileSync(DATA_FILE, "utf8").replace(/^\uFEFF/, "");
  return normalizeRuntimeData(resolveSecrets(JSON.parse(raw), { baseDir: DATA_DIR }));
}

function saveData(data) {
  const protectedData = protectSecrets(normalizeRuntimeData(data), { baseDir: DATA_DIR, scope: "runtime-data" });
  fs.writeFileSync(DATA_FILE, JSON.stringify(protectedData, null, 2), "utf8");
}

const customerServicePersistence = createCustomerServicePersistence({ env: process.env });
let customerServicePersistenceReady = false;

async function persistCustomerServiceProduction(data, reason) {
  if (!customerServicePersistence.enabled) {
    return customerServicePersistence.saveSnapshot(data, { reason });
  }
  if (!customerServicePersistenceReady) {
    await customerServicePersistence.migrate();
    customerServicePersistenceReady = true;
  }
  return customerServicePersistence.saveSnapshot(data, { reason });
}

function customerServicePersistenceStatus() {
  return customerServicePersistence.describe();
}

function now() {
  return new Date().toISOString();
}

function id(prefix) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function customerServiceTimeLabel(value) {
  try {
    return new Date(value || now()).toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function defaultCustomerServiceStores() {
  const ts = now();
  return [
    {
      id: "douyin_orchid",
      platform: "douyin",
      platformName: "鎶栭煶灏忓簵",
      name: "鍏板崥鏃楄埌搴?",
      online: true,
      aiOn: true,
      aiMode: "auto",
      conversations: 218,
      status: "connected",
      updatedAt: ts,
    },
    {
      id: "taobao_lanbo",
      platform: "taobao",
      platformName: "娣樺疂搴楅摵",
      name: "鍏板崥鏁扮爜",
      online: true,
      aiOn: true,
      aiMode: "auto",
      conversations: 156,
      status: "connected",
      updatedAt: ts,
    },
    {
      id: "jd_official",
      platform: "jd",
      platformName: "浜笢搴楅摵",
      name: "鍏板崥瀹樻柟搴?",
      online: true,
      aiOn: true,
      aiMode: "auto",
      conversations: 98,
      status: "connected",
      updatedAt: ts,
    },
    {
      id: "wechat_life",
      platform: "wechat",
      platformName: "寰俊灏忓簵",
      name: "Lamboo 鐢熸椿棣?",
      online: false,
      aiOn: false,
      aiMode: "manual",
      conversations: 72,
      status: "needs_auth",
      updatedAt: ts,
    },
    {
      id: "pdd_select",
      platform: "pdd",
      platformName: "鎷煎澶氬簵閾?",
      name: "鍏板崥浼橀€?",
      online: true,
      aiOn: true,
      aiMode: "auto",
      conversations: 134,
      status: "connected",
      updatedAt: ts,
    },
    {
      id: "kuaishou_best",
      platform: "kuaishou",
      platformName: "蹇墜灏忓簵",
      name: "鍏板崥浼樺搧",
      online: false,
      aiOn: false,
      aiMode: "manual",
      conversations: 61,
      status: "needs_auth",
      updatedAt: ts,
    },
  ];
}

function customerServicePlatformCatalog() {
  return [
    {
      id: "douyin",
      name: "鎶栭煶 / 鎶栧簵",
      category: "social_commerce",
      authMode: "official_api_or_webhook",
      supportedEvents: ["message.received", "order.updated", "refund.updated"],
      requiredConfig: ["storeId", "accessToken 鎴?Webhook 绛惧悕瀵嗛挜"],
    },
    {
      id: "taobao",
      name: "娣樺疂 / 澶╃尗",
      category: "commerce",
      authMode: "official_api",
      supportedEvents: ["message.received", "order.updated", "refund.updated"],
      requiredConfig: ["storeId", "appKey", "accessToken"],
    },
    {
      id: "jd",
      name: "浜笢",
      category: "commerce",
      authMode: "official_api",
      supportedEvents: ["message.received", "order.updated", "after_sale.updated"],
      requiredConfig: ["storeId", "appKey", "accessToken"],
    },
    {
      id: "wechat",
      name: "寰俊灏忓簵 / 浼佸井",
      category: "social_commerce",
      authMode: "wechat_open_platform",
      supportedEvents: ["message.received", "customer.assigned", "ticket.updated"],
      requiredConfig: ["corpId 鎴?appId", "secret", "token", "encodingAesKey"],
    },
    {
      id: "pdd",
      name: "鎷煎澶?",
      category: "commerce",
      authMode: "official_api",
      supportedEvents: ["message.received", "order.updated", "refund.updated"],
      requiredConfig: ["storeId", "clientId", "accessToken"],
    },
    {
      id: "kuaishou",
      name: "蹇墜灏忓簵",
      category: "social_commerce",
      authMode: "official_api_or_webhook",
      supportedEvents: ["message.received", "order.updated", "lead.created"],
      requiredConfig: ["storeId", "accessToken 鎴?Webhook 绛惧悕瀵嗛挜"],
    },
  ];
}

function customerServiceAdapterDefinitions() {
  return {
    douyin: {
      id: "douyin",
      adapterId: "douyin_merchant_adapter",
      provider: "douyin",
      displayName: "Douyin Merchant Adapter",
      supportedModes: ["webhook", "official_api"],
      defaultMode: "webhook",
      webhookPath: "/api/customer-service/webhooks/douyin",
      requiredConfigByMode: {
        webhook: ["storeId", "secret"],
        official_api: ["storeId", "accessToken"],
      },
      normalizedEvents: ["message.received", "order.updated", "refund.updated"],
    },
    taobao: {
      id: "taobao",
      adapterId: "taobao_open_adapter",
      provider: "taobao",
      displayName: "Taobao Open Adapter",
      supportedModes: ["official_api", "webhook"],
      defaultMode: "official_api",
      webhookPath: "/api/customer-service/webhooks/taobao",
      requiredConfigByMode: {
        official_api: ["storeId", "appKey", "accessToken"],
        webhook: ["storeId", "secret"],
      },
      normalizedEvents: ["message.received", "order.updated", "refund.updated"],
    },
    jd: {
      id: "jd",
      adapterId: "jd_open_adapter",
      provider: "jd",
      displayName: "JD Open Adapter",
      supportedModes: ["official_api", "webhook"],
      defaultMode: "official_api",
      webhookPath: "/api/customer-service/webhooks/jd",
      requiredConfigByMode: {
        official_api: ["storeId", "appKey", "accessToken"],
        webhook: ["storeId", "secret"],
      },
      normalizedEvents: ["message.received", "order.updated", "after_sale.updated"],
    },
    wechat: {
      id: "wechat",
      adapterId: "wechat_customer_adapter",
      provider: "wechat",
      displayName: "WeChat Customer Adapter",
      supportedModes: ["webhook", "official_api"],
      defaultMode: "webhook",
      webhookPath: "/api/customer-service/webhooks/wechat",
      requiredConfigByMode: {
        webhook: ["storeId", "token", "secret"],
        official_api: ["storeId", "clientId", "clientSecret"],
      },
      normalizedEvents: ["message.received", "customer.assigned", "ticket.updated"],
    },
    pdd: {
      id: "pdd",
      adapterId: "pdd_open_adapter",
      provider: "pdd",
      displayName: "PDD Open Adapter",
      supportedModes: ["official_api", "webhook"],
      defaultMode: "official_api",
      webhookPath: "/api/customer-service/webhooks/pdd",
      requiredConfigByMode: {
        official_api: ["storeId", "clientId", "accessToken"],
        webhook: ["storeId", "secret"],
      },
      normalizedEvents: ["message.received", "order.updated", "refund.updated"],
    },
    kuaishou: {
      id: "kuaishou",
      adapterId: "kuaishou_shop_adapter",
      provider: "kuaishou",
      displayName: "Kuaishou Shop Adapter",
      supportedModes: ["webhook", "official_api"],
      defaultMode: "webhook",
      webhookPath: "/api/customer-service/webhooks/kuaishou",
      requiredConfigByMode: {
        webhook: ["storeId", "secret"],
        official_api: ["storeId", "accessToken"],
      },
      normalizedEvents: ["message.received", "order.updated", "lead.created"],
    },
  };
}

function getCustomerServiceAdapterDefinition(platform = "") {
  const idValue = String(platform || "").trim().toLowerCase();
  const definition = customerServiceAdapterDefinitions()[idValue];
  if (!definition) {
    const error = new Error(`Unsupported customer service platform: ${platform}`);
    error.statusCode = 404;
    error.code = "CUSTOMER_SERVICE_PLATFORM_UNSUPPORTED";
    throw error;
  }
  return definition;
}

function normalizeCustomerServiceChannelConfig(platform, config = {}, previous = {}) {
  const definition = getCustomerServiceAdapterDefinition(platform);
  const requestedMode = String(config.mode || previous.mode || definition.defaultMode || "webhook").trim().toLowerCase();
  const mode = definition.supportedModes.includes(requestedMode) ? requestedMode : definition.defaultMode;
  const readField = (key) => {
    if (Object.prototype.hasOwnProperty.call(config, key)) {
      const value = config[key];
      if (value === "<configured>") return String(previous[key] || "").trim();
      return String(value || "").trim();
    }
    return String(previous[key] || "").trim();
  };
  const scopes = Array.isArray(config.scopes)
    ? config.scopes.map((item) => String(item || "").trim()).filter(Boolean)
    : Array.isArray(previous.scopes)
      ? previous.scopes
      : [];
  return {
    mode,
    enabled: config.enabled !== undefined ? !(config.enabled === false || config.enabled === "false") : previous.enabled !== false,
    storeId: readField("storeId"),
    externalStoreId: readField("externalStoreId"),
    accountLabel: readField("accountLabel"),
    appKey: readField("appKey"),
    clientId: readField("clientId"),
    clientSecret: readField("clientSecret"),
    accessToken: readField("accessToken"),
    refreshToken: readField("refreshToken"),
    token: readField("token"),
    secret: readField("secret"),
    encodingAesKey: readField("encodingAesKey"),
    officialApiBaseUrl: readField("officialApiBaseUrl"),
    callbackUrl: definition.webhookPath,
    scopes,
    updatedAt: now(),
  };
}

function validateCustomerServiceChannelConfig(platform, config = {}) {
  const definition = getCustomerServiceAdapterDefinition(platform);
  const mode = definition.supportedModes.includes(config.mode) ? config.mode : definition.defaultMode;
  const required = definition.requiredConfigByMode[mode] || [];
  const missing = required.filter((key) => !String(config[key] || "").trim());
  return {
    ok: missing.length === 0,
    mode,
    required,
    missing,
    definition,
  };
}

function sanitizeCustomerServiceForClient(customerService = {}) {
  return redactSecrets(normalizeCustomerServiceState(customerService || {}));
}

function buildCustomerServiceChannels(customerService = {}, stores = []) {
  const existing = Array.isArray(customerService.channels) ? customerService.channels : [];
  const byId = new Map(existing.map((channel) => [String(channel.id || channel.platform || ""), channel]));
  return customerServicePlatformCatalog().map((platform) => {
    const platformStores = stores.filter((store) => store.platform === platform.id);
    const connectedStores = platformStores.filter((store) => store.status === "connected");
    const existingChannel = byId.get(platform.id) || {};
    const adapterDefinition = getCustomerServiceAdapterDefinition(platform.id);
    const config = normalizeCustomerServiceChannelConfig(platform.id, existingChannel.config || {}, {});
    const validation = validateCustomerServiceChannelConfig(platform.id, config);
    const computedStatus = config.enabled === false
      ? "disabled"
      : validation.ok
        ? "configured"
        : connectedStores.length
          ? "connected"
          : "needs_auth";
    return {
      ...platform,
      ...existingChannel,
      id: platform.id,
      platform: platform.id,
      name: existingChannel.name || platform.name,
      status: computedStatus,
      enabled: config.enabled !== false && (validation.ok || Boolean(connectedStores.length)),
      adapter: {
        id: adapterDefinition.adapterId,
        provider: adapterDefinition.provider,
        displayName: adapterDefinition.displayName,
        supportedModes: adapterDefinition.supportedModes,
        requiredConfigByMode: adapterDefinition.requiredConfigByMode,
        normalizedEvents: adapterDefinition.normalizedEvents,
      },
      config,
      configRequired: validation.required,
      configMissing: validation.missing,
      storeCount: platformStores.length,
      connectedStoreCount: connectedStores.length,
      inboundEndpoint: `/api/customer-service/inbound`,
      webhookEndpoint: adapterDefinition.webhookPath,
      lastEventAt: existingChannel.lastEventAt || "",
    };
  });
}

function defaultCustomerServiceKnowledgeCategories() {
  return [
    { id: "orders", icon: "order", title: "涓嬪崟鍜ㄨ", count: 128, detail: "浠锋牸銆佸簱瀛樸€佽鏍笺€佷笅鍗曡矾寰勫拰鏀粯璇存槑銆?" },
    { id: "afterSale", icon: "service", title: "鍞悗闂", count: 156, detail: "鎹㈣揣銆佺淮淇€佽ˉ鍙戙€佸彂绁ㄥ拰鍞悗宸ュ崟澶勭悊瑙勫垯銆?" },
    { id: "logistics", icon: "truck", title: "鐗╂祦闂", count: 98, detail: "鍙戣揣鏃舵晥銆佽繍鍗曞彿銆佺鏀跺紓甯稿拰鐗╂祦鏀瑰潃銆?" },
    { id: "product", icon: "product", title: "浜у搧鍜ㄨ", count: 210, detail: "鍟嗗搧鍙傛暟銆侀€傞厤鍦烘櫙銆佸瑁呭樊寮傚拰鎺ㄨ崘璇濇湳銆?" },
    { id: "refund", icon: "refund", title: "閫€娆鹃€€璐?", count: 134, detail: "涓冨ぉ鏃犵悊鐢便€侀€€璐у湴鍧€銆侀€€娆炬椂鏁堝拰鍑瘉瑕佹眰銆?" },
    { id: "coupon", icon: "gift", title: "浼樻儬娲诲姩", count: 86, detail: "浼樻儬鍒搞€佹弧鍑忋€佷細鍛樼Н鍒嗗拰鐩存挱闂存椿鍔ㄨ鍒欍€?" },
  ];
}

function defaultCustomerServiceKnowledgeDocuments() {
  const updatedAt = now();
  return [
    {
      id: "cs_kb_orders_001",
      categoryId: "orders",
      icon: "order",
      title: "涓嬪崟璺緞涓庢敮浠樿鏄?",
      type: "FAQ",
      source: "customer_service",
      question: "鎬庝箞涓嬪崟锛屾敮鎸佸摢浜涙敮浠樻柟寮忥紵",
      answer: "瀹㈡埛鍙互鍦ㄥ晢鍝侀〉閫夋嫨瑙勬牸鍚庣洿鎺ヤ笅鍗曪紝鏀寔骞冲彴鍐呭彲鐢ㄧ殑鏀粯鏂瑰紡銆傞亣鍒版敮浠樺け璐ユ椂锛屽厛纭搴撳瓨銆佸湴鍧€鍜屽钩鍙版敮浠樼姸鎬侊紝鍐嶅紩瀵煎鎴烽噸鏂版彁浜よ鍗曘€?",
      aliases: ["鎬庝箞璐拱", "濡備綍涓嬪崟", "鏀寔浠€涔堟敮浠?"],
      tags: ["瀹㈡湇鐭ヨ瘑", "涓嬪崟鍜ㄨ", "鏀粯", "cs:orders"],
      content: "鐢ㄤ簬鍥炵瓟涓嬪崟璺緞銆佹敮浠樺け璐ャ€佸簱瀛樼‘璁ゃ€佽鏍奸€夋嫨绛夊熀纭€闂銆傚鏈嶅洖澶嶅繀椤婚伩鍏嶆壙璇哄钩鍙颁箣澶栫殑鏀粯鏂瑰紡銆?",
      updatedAt,
    },
    {
      id: "cs_kb_orders_002",
      categoryId: "orders",
      icon: "order",
      title: "搴撳瓨涓庤鏍肩‘璁?",
      type: "FAQ",
      source: "customer_service",
      question: "杩欎釜鍟嗗搧鏈夌幇璐у悧锛?",
      answer: "濡傚悗鍙版樉绀烘湁搴撳瓨锛屽彲鍥炲鐩墠鏈夌幇璐э紝鍙互鏀惧績涓嬪崟锛涘搴撳瓨涓嶈冻锛屽簲璇存槑褰撳墠瑙勬牸鏆傜己锛屽苟鎺ㄨ崘鍙浛浠ｈ鏍兼垨鎻愰啋鍒拌揣鍚庨€氱煡銆?",
      aliases: ["鏈夋病鏈夌幇璐?", "杩樻湁搴撳瓨鍚?", "瑙勬牸鏈夊悧"],
      tags: ["瀹㈡湇鐭ヨ瘑", "搴撳瓨", "瑙勬牸", "cs:orders"],
      content: "鍥炵瓟搴撳瓨鏃跺繀椤荤粨鍚堝晢鍝佹垨璁㈠崟涓婁笅鏂囷紝涓嶇‘瀹氭椂鐢熸垚 AI 鑽夌鎴栬浆浜哄伐纭銆?",
      updatedAt,
    },
    {
      id: "cs_kb_after_sale_001",
      categoryId: "afterSale",
      icon: "service",
      title: "鍞悗宸ュ崟澶勭悊杈圭晫",
      type: "Policy",
      source: "customer_service",
      question: "鍟嗗搧鏈夐棶棰樻€庝箞鍔烇紵",
      answer: "鍏堝畨鎶氬鎴峰苟鏀堕泦璁㈠崟鍙枫€侀棶棰樼収鐗囨垨瑙嗛銆佹敹璐х姸鎬侊紝鍐嶅垱寤哄敭鍚庡伐鍗曘€傛秹鍙婅禂浠樸€佹姇璇夈€佸樊璇勫▉鑳佹垨骞冲彴浠嬪叆鏃跺繀椤昏浆浜哄伐銆?",
      aliases: ["璐ㄩ噺闂", "灏戝彂閿欏彂", "鍧忎簡鎬庝箞鍔?"],
      tags: ["瀹㈡湇鐭ヨ瘑", "鍞悗闂", "宸ュ崟", "cs:afterSale"],
      content: "鍞悗闂闇€瑕佷繚鐣欒瘉鎹摼锛屼笉鑳界洿鎺ユ壙璇鸿禂浠橀噾棰濇垨骞冲彴澶栧鐞嗐€?",
      updatedAt,
    },
    {
      id: "cs_kb_logistics_001",
      categoryId: "logistics",
      icon: "truck",
      title: "鍙戣揣鏃舵晥涓庤繍鍗曡В閲?",
      type: "FAQ",
      source: "customer_service",
      question: "璁㈠崟浠€涔堟椂鍊欏彂璐э紵",
      answer: "浼樺厛璇诲彇璁㈠崟鍜岀墿娴佷笂涓嬫枃銆傝嫢璁㈠崟宸叉墦鍖咃紝鍛婄煡棰勮鍙戣揣鏃堕棿鍜岃繍鍗曞彿锛涜嫢鏈彂璐э紝璇存槑褰撳墠澶勭悊鐘舵€佸拰棰勮鏃舵晥銆?",
      aliases: ["浠€涔堟椂鍊欏彂璐?", "蹇€掑崟鍙?", "鐗╂祦鍒板摢浜?"],
      tags: ["瀹㈡湇鐭ヨ瘑", "鐗╂祦闂", "鍙戣揣", "cs:logistics"],
      content: "鐗╂祦绛斿蹇呴』寮曠敤鐪熷疄璁㈠崟/鐗╂祦淇℃伅锛涙病鏈変笂涓嬫枃鏃跺彧鑳界敓鎴愯崏绋挎垨璇㈤棶璁㈠崟鍙枫€?",
      updatedAt,
    },
    {
      id: "cs_kb_product_001",
      categoryId: "product",
      icon: "product",
      title: "鍟嗗搧鍙傛暟涓庢帹鑽愯瘽鏈?",
      type: "FAQ",
      source: "customer_service",
      question: "杩欎釜鍟嗗搧閫傚悎鎴戝悧锛?",
      answer: "鏍规嵁瀹㈡埛浣跨敤鍦烘櫙銆侀绠椼€佸昂鐮?瑙勬牸鍋忓ソ杩涜鎺ㄨ崘銆傛病鏈夊晢鍝佽祫鏂欐椂锛屽厛璇㈤棶鍏抽敭鏉′欢锛屼笉瑕佺紪閫犱笉瀛樺湪鐨勫弬鏁般€?",
      aliases: ["鎬庝箞閫?", "鎺ㄨ崘鍝", "鍙傛暟鏄粈涔?"],
      tags: ["瀹㈡湇鐭ヨ瘑", "浜у搧鍜ㄨ", "鎺ㄨ崘", "cs:product"],
      content: "浜у搧鍜ㄨ闇€瑕佺粨鍚堝晢鍝佸簱銆佽鏍煎拰搴撳瓨鐘舵€侊紱楂橀闄╁尰鐤?鍔熸晥绫婚棶棰樺繀椤昏浆浜哄伐銆?",
      updatedAt,
    },
    {
      id: "cs_kb_refund_001",
      categoryId: "refund",
      icon: "refund",
      title: "閫€娆鹃€€璐ц鍒?",
      type: "Policy",
      source: "customer_service",
      question: "鍙互閫€璐ч€€娆惧悧锛?",
      answer: "绗﹀悎骞冲彴鍜屽簵閾哄敭鍚庤鍒欑殑璁㈠崟锛屽彲浠ュ紩瀵煎鎴峰湪璁㈠崟椤垫彁浜ら€€璐?閫€娆剧敵璇凤紝骞舵彁閱掍繚鎸佸晢鍝併€佸寘瑁呭拰閰嶄欢瀹屾暣銆?",
      aliases: ["涓嶆兂瑕佷簡", "鑳介€€鍚?", "閫€娆惧涔呭埌璐?"],
      tags: ["瀹㈡湇鐭ヨ瘑", "閫€娆鹃€€璐?", "鍞悗", "cs:refund"],
      content: "閫€娆鹃€€璐х瓟澶嶈閬靛惊骞冲彴鏀跨瓥锛屼笉寰楁壙璇鸿秴鍑鸿鍒欑殑閫€娆炬椂鏁堟垨璧斾粯銆?",
      updatedAt,
    },
    {
      id: "cs_kb_coupon_001",
      categoryId: "coupon",
      icon: "gift",
      title: "浼樻儬鍒镐笌娲诲姩瑙勫垯",
      type: "FAQ",
      source: "customer_service",
      question: "鏈変紭鎯犲悧锛?",
      answer: "浼樺厛璇诲彇搴楅摵娲诲姩閰嶇疆锛涘鏈夊彲鐢ㄤ紭鎯狅紝璇存槑棰嗗彇璺緞銆佷娇鐢ㄩ棬妲涘拰鏈夋晥鏈熴€傛病鏈夋椿鍔ㄦ椂锛屽彲鎺ㄨ崘鍏虫敞搴楅摵鎴栫瓑寰呬笅涓€娆℃椿鍔ㄣ€?",
      aliases: ["鏈夋病鏈変紭鎯犲埜", "鑳戒究瀹滃悧", "娲诲姩瑙勫垯"],
      tags: ["瀹㈡湇鐭ヨ瘑", "浼樻儬娲诲姩", "浼樻儬鍒?", "cs:coupon"],
      content: "浼樻儬娲诲姩蹇呴』浠ュ钩鍙版椿鍔ㄥ拰搴楅摵閰嶇疆涓哄噯锛屼笉寰楃鑷壙璇洪澶栨姌鎵ｃ€?",
      updatedAt,
    },
  ].map(normalizeKnowledgeDocument);
}

function customerServiceKnowledgeCategoryId(doc = {}) {
  if (doc.categoryId) return String(doc.categoryId);
  const tag = normalizeList(doc.tags).find((item) => String(item).startsWith("cs:"));
  return tag ? tag.slice(3) : "";
}

function ensureCustomerServiceKnowledgeDocuments(data) {
  if (!Array.isArray(data.knowledgeDocuments)) data.knowledgeDocuments = [];
  const existingIds = new Set(data.knowledgeDocuments.map((doc) => String(doc.id || "")));
  const existingQuestions = new Set(
    data.knowledgeDocuments
      .filter((doc) => doc.source === "customer_service")
      .map((doc) => `${customerServiceKnowledgeCategoryId(doc)}::${String(doc.question || "").trim()}`),
  );
  for (const doc of defaultCustomerServiceKnowledgeDocuments()) {
    const key = `${customerServiceKnowledgeCategoryId(doc)}::${String(doc.question || "").trim()}`;
    if (existingIds.has(doc.id) || existingQuestions.has(key)) continue;
    data.knowledgeDocuments.push(doc);
    existingIds.add(doc.id);
    existingQuestions.add(key);
  }
  data.knowledgeDocuments = data.knowledgeDocuments.map(normalizeKnowledgeDocument);
}

function syncCustomerServiceKnowledgeFromDocs(data) {
  const customerService = data.customerService || {};
  const serviceDocs = (data.knowledgeDocuments || [])
    .map(normalizeKnowledgeDocument)
    .filter((doc) => doc.source === "customer_service" || normalizeList(doc.tags).some((tag) => String(tag).startsWith("cs:")));
  const activeDocs = serviceDocs.filter((doc) => doc.status !== "inactive");
  const baseCategories = defaultCustomerServiceKnowledgeCategories();
  customerService.knowledgeArticles = serviceDocs.map((doc) => ({
    id: doc.id,
    categoryId: customerServiceKnowledgeCategoryId(doc),
    icon: doc.icon || "",
    title: doc.title,
    question: doc.question,
    answer: doc.answer,
    content: doc.content,
    aliases: doc.aliases,
    tags: doc.tags,
    status: doc.status,
    updatedAt: doc.updatedAt,
  }));
  customerService.knowledgeCategories = baseCategories.map((category) => {
    const docs = activeDocs.filter((doc) => customerServiceKnowledgeCategoryId(doc) === category.id);
    return {
      ...category,
      count: docs.length,
      articleIds: docs.map((doc) => doc.id),
      examples: docs.slice(0, 3).map((doc) => doc.title || doc.question).filter(Boolean),
      updatedAt: docs.reduce((latest, doc) => Math.max(latest, Date.parse(doc.updatedAt || "") || 0), 0),
    };
  });
  data.customerService = customerService;
}

function defaultCustomerServiceConversations(stores = defaultCustomerServiceStores()) {
  const ts = now();
  return stores.map((store, index) => ({
    id: `cs_conv_${store.id}`,
    storeId: store.id,
    customerName: index === 0 ? "寮犲コ澹?" : "瀹㈡埛",
    channel: store.platformName,
    status: "open",
    aiManaged: Boolean(store.aiOn),
    sentiment: "neutral",
    unread: index === 0 ? 4 : 0,
    lastMessage: index === 0 ? "鏈変紭鎯犲埜鍙互鐢ㄥ悧锛?" : "",
    createdAt: ts,
    updatedAt: ts,
  }));
}

function defaultCustomerServiceMessages(conversations = []) {
  const primary = conversations[0] || { id: "cs_conv_douyin_orchid", storeId: "douyin_orchid" };
  const ts = now();
  return [
    { id: "cs_msg_demo_001", conversationId: primary.id, storeId: primary.storeId, role: "customer", text: "鎴戠殑璁㈠崟浠€涔堟椂鍊欏彂璐у憖锛?", time: "10:21", createdAt: ts },
    {
      id: "cs_msg_demo_002",
      conversationId: primary.id,
      storeId: primary.storeId,
      role: "agent",
      text: "鎮ㄥソ锛佹偍鐨勮鍗曞凡浜庝粖澶?10:18 鎵撳寘瀹屾垚锛岄璁′粖鏃?18:00 鍓嶇敱鍦嗛€氬揩閫掑彂鍑猴紝杩愬崟鍙凤細YT9876543210987銆?",
      time: "10:21",
      createdAt: ts,
    },
    { id: "cs_msg_demo_003", conversationId: primary.id, storeId: primary.storeId, role: "customer", text: "杩欎釜鍟嗗搧鏈夌幇璐у悧锛?", time: "10:22", createdAt: ts },
    {
      id: "cs_msg_demo_004",
      conversationId: primary.id,
      storeId: primary.storeId,
      role: "agent",
      text: "杩欐鍟嗗搧鐩墠鏈夌幇璐э紝鎮ㄥ彲浠ユ斁蹇冧笅鍗曘€傛垜浠細灏藉揩涓烘偍瀹夋帓鍙戣揣銆?",
      time: "10:22",
      createdAt: ts,
    },
    { id: "cs_msg_demo_005", conversationId: primary.id, storeId: primary.storeId, role: "customer", text: "涓嶆兂瑕佷簡锛屽彲浠ラ€€璐у悧锛?", time: "10:23", createdAt: ts },
    {
      id: "cs_msg_demo_006",
      conversationId: primary.id,
      storeId: primary.storeId,
      role: "agent",
      text: "鍙互鐨勩€傛湰搴楁敮鎸?7 澶╂棤鐞嗙敱閫€璐э紝璇峰湪璁㈠崟绛炬敹鍚?7 澶╁唴鎻愪氦閫€璐х敵璇凤紝骞朵繚鎸佸晢鍝併€佸寘瑁呭拰閰嶄欢瀹屾暣銆?",
      time: "10:23",
      createdAt: ts,
    },
    { id: "cs_msg_demo_007", conversationId: primary.id, storeId: primary.storeId, role: "customer", text: "鏈変紭鎯犲埜鍙互鐢ㄥ悧锛?", time: "10:24", createdAt: ts },
    {
      id: "cs_msg_demo_008",
      conversationId: primary.id,
      storeId: primary.storeId,
      role: "agent",
      text: "鐩墠搴楅摵鏈夋弧 199 鍑?20銆佸叧娉ㄥ簵閾洪 5 鍏冨埜銆佷細鍛樻棩鍙屽€嶇Н鍒嗭紝鎮ㄤ笅鍗曟椂鍙互鐩存帴鍕鹃€夊彲鐢ㄦ椿鍔ㄣ€?",
      time: "10:24",
      createdAt: ts,
    },
  ];
}

const CUSTOMER_SERVICE_AI_MODES = new Set(["off", "draft", "auto", "auto_high_confidence"]);

function normalizeCustomerServiceAiMode(value, aiOn = true) {
  const raw = String(value || "").trim().toLowerCase();
  if (["off", "manual", "human", "false", "0"].includes(raw)) return "off";
  if (["draft", "suggest", "suggestion", "assistant"].includes(raw)) return "draft";
  if (["auto_high_confidence", "high_confidence", "strict", "safe_auto"].includes(raw)) return "auto_high_confidence";
  if (["auto", "on", "true", "1"].includes(raw)) return "auto";
  return aiOn === false ? "off" : "auto";
}

function customerServiceAiModeLabel(mode) {
  return {
    off: "浜哄伐鎺ョ",
    draft: "AI 鑽夌",
    auto: "AI 鑷姩鍥炲",
    auto_high_confidence: "楂樼疆淇¤嚜鍔ㄥ洖澶?",
  }[normalizeCustomerServiceAiMode(mode)] || "AI 鑷姩鍥炲";
}

function ensureCustomerServiceList(customerService, key) {
  if (!Array.isArray(customerService[key])) customerService[key] = [];
  return customerService[key];
}

function customerServiceRiskSignals(text = "") {
  const value = String(text || "");
  const highRisk = /鎶曡瘔|宸瘎|涓炬姤|璧疯瘔|寰嬪笀|璧斿伩|鍋囪揣|娆鸿瘓|鏇濆厜|鐩戠|宸ュ晢|娑堝崗|骞冲彴浠嬪叆|閫€涓€璧攟绱㈣禂|浜鸿韩|鍙椾激|杩囨晱|鐮存崯涓ラ噸|杈遍獋|濞佽儊/i.test(value);
  const afterSale = /閫€娆緗閫€璐鎹㈣揣|鍞悗|琛ュ伩|琛ュ彂|灏戝彂|閿欏彂|娌℃敹鍒皘涓嶆兂瑕亅璐ㄩ噺闂/i.test(value);
  const human = /浜哄伐|鐪熶汉|瀹㈡湇|涓荤|缁忕悊|鑰佹澘|鎶曡瘔鐢佃瘽/i.test(value);
  const promise = /淇濊瘉|涓€瀹殀鐧惧垎鐧緗绔嬪嵆閫€娆緗椹笂璧攟鍖呰禂|鍏ㄩ璧攟鎵胯/i.test(value);
  const riskLevel = highRisk ? "high" : afterSale || human || promise ? "medium" : "low";
  return {
    riskLevel,
    highRisk,
    afterSale,
    human,
    promise,
    reasons: [
      highRisk ? "high_risk_intent" : "",
      afterSale ? "after_sale" : "",
      human ? "human_requested" : "",
      promise ? "promise_or_compensation_phrase" : "",
    ].filter(Boolean),
  };
}

function customerServiceSentiment(text = "") {
  const value = String(text || "");
  if (/宸瘎|鐢熸皵|鍨冨溇|澶樊|鎶曡瘔|楠梶鐑鏃犺|澶辨湜|鍐嶄篃涓峾閫€閽眧璧斿伩/i.test(value)) return "negative";
  if (/璋㈣阿|鎰熻阿|鍙互|濂界殑|婊℃剰|涓嶉敊|鍠滄/i.test(value)) return "positive";
  return "neutral";
}

function customerServiceKnowledgeHits(text = "", customerService = {}) {
  const intent = classifyCustomerServiceIntent(text);
  const categories = customerService.knowledgeCategories || defaultCustomerServiceKnowledgeCategories();
  const hits = categories
    .filter((item) => item.id === intent || String(item.detail || "").includes(intent))
    .slice(0, 3)
    .map((item) => ({
      id: item.id,
      title: item.title,
      detail: item.detail,
      score: item.id === intent ? 0.92 : 0.68,
    }));
  if (hits.length) return hits;
  return categories.slice(0, 1).map((item) => ({
    id: item.id,
    title: item.title,
    detail: item.detail,
    score: 0.42,
  }));
}

function findCustomerServiceConversation(customerService, input = {}, store = null) {
  const storeId = String(input.storeId || store?.id || "").trim();
  const externalConversationId = String(input.externalConversationId || input.threadId || "").trim();
  const externalCustomerId = String(input.externalCustomerId || input.customerExternalId || input.openId || "").trim();
  if (input.conversationId) {
    const direct = customerService.conversations.find((item) => item.id === input.conversationId);
    if (direct) return direct;
  }
  if (externalConversationId) {
    const matched = customerService.conversations.find((item) => (
      item.storeId === storeId && item.externalConversationId === externalConversationId
    ));
    if (matched) return matched;
  }
  if (externalCustomerId) {
    const matched = customerService.conversations.find((item) => (
      item.storeId === storeId && item.externalCustomerId === externalCustomerId && item.status !== "closed"
    ));
    if (matched) return matched;
  }
  if (!externalConversationId && !externalCustomerId && !input.platformInbound) {
    return customerService.conversations.find((item) => item.storeId === storeId && item.status !== "closed") || null;
  }
  return null;
}

function createCustomerServiceConversation(customerService, input = {}, store = {}) {
  const conversation = {
    id: id("cs_conv"),
    storeId: store.id,
    customerId: String(input.customerId || input.externalCustomerId || input.customerExternalId || input.openId || ""),
    customerName: String(input.customerName || "瀹㈡埛"),
    platform: String(store.platform || input.platform || ""),
    channel: store.platformName,
    externalConversationId: String(input.externalConversationId || input.threadId || ""),
    externalCustomerId: String(input.externalCustomerId || input.customerExternalId || input.openId || ""),
    status: "open",
    assigneeId: "",
    aiMode: normalizeCustomerServiceAiMode(store.aiMode, store.aiOn),
    aiManaged: normalizeCustomerServiceAiMode(store.aiMode, store.aiOn) !== "off",
    sentiment: "neutral",
    unread: 0,
    createdAt: now(),
    updatedAt: now(),
  };
  customerService.conversations.unshift(conversation);
  return conversation;
}

function customerServiceConversationContext(customerService, conversation, store) {
  const orders = ensureCustomerServiceList(customerService, "orders")
    .filter((item) => item.conversationId === conversation?.id || item.storeId === store?.id)
    .slice(0, 3);
  const logistics = ensureCustomerServiceList(customerService, "logistics")
    .filter((item) => item.conversationId === conversation?.id || item.storeId === store?.id)
    .slice(0, 3);
  return { orders, logistics };
}

function createCustomerServiceQualityReview(customerService, decision, message, conversation) {
  const riskPenalty = decision.riskLevel === "high" ? 18 : decision.riskLevel === "medium" ? 8 : 0;
  const confidence = Number.isFinite(decision.confidence) ? decision.confidence : 0.5;
  const score = Math.max(40, Math.min(100, Math.round(confidence * 100 - riskPenalty)));
  const review = {
    id: id("cs_qr"),
    conversationId: conversation.id,
    messageId: message.id,
    score,
    passed: score >= 70 && decision.action !== "blocked",
    checks: {
      hasKnowledgeTrace: Array.isArray(decision.knowledgeHits) && decision.knowledgeHits.length > 0,
      noUnsafePromise: !(decision.riskReasons || []).includes("promise_or_compensation_phrase"),
      humanForHighRisk: decision.riskLevel !== "high" || ["human", "ticket"].includes(decision.action),
    },
    createdAt: now(),
  };
  ensureCustomerServiceList(customerService, "qualityReviews").unshift(review);
  return review;
}

function createCustomerServiceTicket(customerService, { store, conversation, message, decision, title, priority, reason } = {}) {
  const ticket = {
    id: id("cs_ticket"),
    storeId: store?.id || "",
    conversationId: conversation?.id || "",
    messageId: message?.id || "",
    customerId: conversation?.customerId || conversation?.externalCustomerId || "",
    title: title || `瀹㈡湇浠嬪叆锛?{String(message?.text || "").slice(0, 28) || "楂橀闄╀細璇?"}`,
    status: "open",
    priority: priority || (decision?.riskLevel === "high" ? "high" : "normal"),
    reason: reason || (decision?.riskReasons || []).join(", ") || "manual_handoff",
    source: "ai_reply_engine",
    createdAt: now(),
    updatedAt: now(),
  };
  ensureCustomerServiceList(customerService, "tickets").unshift(ticket);
  return ticket;
}

function createCustomerServiceDraft(customerService, { store, conversation, message, decision } = {}) {
  const draft = {
    id: id("cs_draft"),
    storeId: store?.id || "",
    conversationId: conversation?.id || "",
    messageId: message?.id || "",
    reply: decision?.reply || "",
    intent: decision?.intent || "general",
    confidence: Number(decision?.confidence || 0),
    riskLevel: decision?.riskLevel || "low",
    status: "pending",
    source: "ai_reply_engine",
    createdAt: now(),
    updatedAt: now(),
  };
  ensureCustomerServiceList(customerService, "aiReplyDrafts").unshift(draft);
  return draft;
}

function recordCustomerServiceMessageEvent(customerService, type, payload = {}) {
  const event = {
    id: id("cs_mevt"),
    type,
    payload,
    createdAt: now(),
  };
  ensureCustomerServiceList(customerService, "messageEvents").unshift(event);
  customerService.messageEvents = customerService.messageEvents.slice(0, 300);
  return event;
}

function customerServiceAutoReplyCooldownActive(conversation, cooldownMs = 8000) {
  const last = Date.parse(conversation?.lastAutoReplyAt || "");
  return Number.isFinite(last) && Date.now() - last < cooldownMs;
}

function resolveCustomerServiceReplyAction(store, conversation, decision) {
  const mode = normalizeCustomerServiceAiMode(store.aiMode, store.aiOn);
  if (mode === "off") return { action: "human", reason: "ai_off" };
  if (decision.needsHuman || decision.riskLevel === "high") return { action: "ticket", reason: "high_risk_or_human_needed" };
  if ((decision.riskReasons || []).includes("promise_or_compensation_phrase")) return { action: "draft", reason: "unsafe_promise_guard" };
  if (customerServiceAutoReplyCooldownActive(conversation)) return { action: "draft", reason: "cooldown_active" };
  if (mode === "draft") return { action: "draft", reason: "draft_mode" };
  if (mode === "auto_high_confidence") {
    return Number(decision.confidence || 0) >= 0.84 && decision.riskLevel === "low"
      ? { action: "auto_reply", reason: "high_confidence_auto" }
      : { action: "draft", reason: "confidence_below_strict_threshold" };
  }
  return Number(decision.confidence || 0) >= 0.58
    ? { action: "auto_reply", reason: "auto_mode" }
    : { action: "draft", reason: "confidence_below_auto_threshold" };
}

async function generateCustomerServiceAiDecision(text, store, customerService, conversation = null) {
  const fallbackReply = generateCustomerServiceAutoReply(text, store, customerService);
  const risk = customerServiceRiskSignals(text);
  const intent = classifyCustomerServiceIntent(text);
  const sentiment = customerServiceSentiment(text);
  const knowledgeHits = customerServiceKnowledgeHits(text, customerService);
  const context = customerServiceConversationContext(customerService, conversation, store);
  let decision = {
    reply: fallbackReply,
    intent,
    sentiment,
    riskLevel: risk.riskLevel,
    riskReasons: risk.reasons,
    confidence: risk.riskLevel === "low" ? 0.76 : 0.58,
    needsHuman: risk.highRisk || risk.human,
    knowledgeHits,
    orderContextUsed: context.orders.length > 0,
    logisticsContextUsed: context.logistics.length > 0,
    provider: process.env.DEEPSEEK_API_KEY ? "deepseek" : "local_fallback",
  };
  if (process.env.DEEPSEEK_API_KEY) {
    try {
      const payload = await callDeepSeekJsonObject({
        label: "customer_service_decision",
        timeoutMs: 45000,
        maxAttempts: 1,
        schema: {
          type: "object",
          required: ["reply", "intent", "sentiment", "riskLevel", "confidence", "needsHuman"],
          properties: {
            reply: { type: "string" },
            intent: { type: "string" },
            sentiment: { type: "string" },
            riskLevel: { type: "string" },
            confidence: { type: "number" },
            needsHuman: { type: "boolean" },
            riskReasons: { type: "array", items: { type: "string" } },
            citedKnowledgeIds: { type: "array", items: { type: "string" } },
          },
        },
        system: [
          "You are lamboo AIReplyEngine for a commerce customer service desk.",
          "You are not a keyword autoresponder. Use retrieved knowledgeHits, store context, order/logistics context, and the customer's exact message to make a decision.",
          "The reply field must be natural Chinese customer-service wording that can be shown to the customer or used as an operator draft.",
          "Do not invent order numbers, logistics status, inventory, coupon amount, compensation amount, or platform rules.",
          "For complaints, compensation demands, bad-review threats, legal/platform escalation, insults, or explicit human requests: set riskLevel='high', needsHuman=true, and still write a short calming reply that acknowledges the issue, asks for order/evidence if needed, says the case is escalated to a human operator, and does not promise any specific compensation.",
          "For normal low-risk questions, answer directly using knowledgeHits. If information is missing, ask for the minimum missing field.",
          "Output JSON only.",
        ].join("\n"),
        user: JSON.stringify({
          currentDate: new Date().toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" }),
          aiMode: normalizeCustomerServiceAiMode(store.aiMode, store.aiOn),
          store: {
            id: store.id,
            platform: store.platform,
            platformName: store.platformName,
            name: store.name,
            status: store.status,
          },
          customerMessage: text,
          knowledgeHits,
          context,
          guardrails: {
            legalChannelOnly: true,
            highRiskMustHandoff: true,
            doNotFakeOrderOrLogistics: true,
            sensitivePromiseGuard: true,
          },
        }, null, 2),
      });
      decision = {
        ...decision,
        ...payload,
        reply: String(payload.reply || fallbackReply).trim() || fallbackReply,
        sentiment: ["positive", "neutral", "negative"].includes(String(payload.sentiment || "").toLowerCase())
          ? String(payload.sentiment).toLowerCase()
          : sentiment,
        riskLevel: ["low", "medium", "high"].includes(String(payload.riskLevel || "").toLowerCase())
          ? String(payload.riskLevel).toLowerCase()
          : risk.riskLevel,
        confidence: Math.max(0, Math.min(1, Number(payload.confidence || decision.confidence))),
        needsHuman: Boolean(payload.needsHuman || risk.highRisk || risk.human),
        riskReasons: Array.isArray(payload.riskReasons) && payload.riskReasons.length ? payload.riskReasons : risk.reasons,
        citedKnowledgeIds: Array.isArray(payload.citedKnowledgeIds) ? payload.citedKnowledgeIds : knowledgeHits.map((item) => item.id),
        provider: "deepseek",
      };
      if (decision.riskLevel === "high") {
        decision.needsHuman = true;
        if (!decision.reply || customerServiceReplyHasUnsafePromise(decision.reply)) {
          decision.reply = buildCustomerServiceHandoffReply(decision, store);
        }
      }
    } catch {
      // Keep deterministic fallback; production behavior must fail closed, not fake success.
    }
  }
  const route = resolveCustomerServiceReplyAction(store, conversation || {}, decision);
  decision.action = route.action;
  decision.routeReason = route.reason;
  decision.qualityScore = Math.max(40, Math.min(100, Math.round(Number(decision.confidence || 0.5) * 100 - (decision.riskLevel === "high" ? 18 : decision.riskLevel === "medium" ? 8 : 0))));
  return decision;
}

function normalizeCustomerServiceState(customerService = {}) {
  const defaultStores = defaultCustomerServiceStores();
  const stores = (Array.isArray(customerService.stores) && customerService.stores.length
    ? customerService.stores
    : defaultStores
  ).map((store, index) => {
    const fallback = defaultStores[index] || defaultStores[0] || {};
    const aiMode = normalizeCustomerServiceAiMode(store.aiMode || fallback.aiMode, store.aiOn ?? fallback.aiOn);
    return {
      ...fallback,
      ...store,
      id: String(store.id || fallback.id || id("cs_store")),
      platform: String(store.platform || fallback.platform || "custom"),
      platformName: String(store.platformName || fallback.platformName || store.platform || "搴楅摵"),
      name: String(store.name || fallback.name || "鏈懡鍚嶅簵閾?"),
      externalStoreId: String(store.externalStoreId || fallback.externalStoreId || store.id || fallback.id || ""),
      sourceAccountId: String(store.sourceAccountId || fallback.sourceAccountId || ""),
      online: store.online !== false,
      aiMode,
      aiOn: aiMode !== "off",
      status: String(store.status || fallback.status || "needs_auth"),
      conversations: Number(store.conversations ?? fallback.conversations ?? 0),
      updatedAt: store.updatedAt || now(),
    };
  });
  const defaultConversations = defaultCustomerServiceConversations(stores);
  const conversations = (Array.isArray(customerService.conversations) && customerService.conversations.length
    ? customerService.conversations
    : defaultConversations
  ).map((conversation, index) => {
    const fallback = defaultConversations[index] || {};
    const store = stores.find((item) => item.id === (conversation.storeId || fallback.storeId)) || stores[0] || {};
    const aiMode = normalizeCustomerServiceAiMode(conversation.aiMode || store.aiMode, store.aiOn);
    return {
      ...fallback,
      ...conversation,
      id: String(conversation.id || fallback.id || id("cs_conv")),
      storeId: String(conversation.storeId || fallback.storeId || store.id || ""),
      externalConversationId: String(conversation.externalConversationId || ""),
      externalCustomerId: String(conversation.externalCustomerId || ""),
      customerName: String(conversation.customerName || fallback.customerName || "瀹㈡埛"),
      channel: String(conversation.channel || fallback.channel || store.platformName || ""),
      status: String(conversation.status || fallback.status || "open"),
      customerId: String(conversation.customerId || conversation.externalCustomerId || ""),
      platform: String(conversation.platform || store.platform || ""),
      assigneeId: String(conversation.assigneeId || ""),
      aiMode,
      aiManaged: conversation.aiManaged ?? aiMode !== "off",
      sentiment: String(conversation.sentiment || fallback.sentiment || "neutral"),
      unread: Number(conversation.unread || fallback.unread || 0),
      lastMessage: String(conversation.lastMessage || fallback.lastMessage || ""),
      lastAutoReplyAt: conversation.lastAutoReplyAt || "",
      updatedAt: conversation.updatedAt || now(),
      createdAt: conversation.createdAt || conversation.updatedAt || now(),
    };
  });
  const defaultMessages = defaultCustomerServiceMessages(conversations);
  const messages = (Array.isArray(customerService.messages) && customerService.messages.length
    ? customerService.messages
    : defaultMessages
  ).map((message) => ({
    ...message,
    id: String(message.id || id("cs_msg")),
    conversationId: String(message.conversationId || ""),
    storeId: String(message.storeId || ""),
    role: String(message.role || "customer"),
    text: String(message.text || message.content || ""),
    source: String(message.source || ""),
    externalMessageId: String(message.externalMessageId || ""),
    intent: String(message.intent || ""),
    decisionId: String(message.decisionId || ""),
    draftId: String(message.draftId || ""),
    ticketId: String(message.ticketId || ""),
    qualityReviewId: String(message.qualityReviewId || ""),
    time: message.time || customerServiceTimeLabel(message.createdAt),
    createdAt: message.createdAt || now(),
  }));
  const normalizedTables = {
    storeCredentials: Array.isArray(customerService.storeCredentials) ? customerService.storeCredentials : [],
    customers: Array.isArray(customerService.customers) ? customerService.customers : [],
    messageEvents: Array.isArray(customerService.messageEvents) ? customerService.messageEvents.slice(0, 300) : [],
    aiReplyDrafts: Array.isArray(customerService.aiReplyDrafts) ? customerService.aiReplyDrafts.slice(0, 200) : [],
    knowledgeArticles: Array.isArray(customerService.knowledgeArticles) ? customerService.knowledgeArticles : [],
    knowledgeChunks: Array.isArray(customerService.knowledgeChunks) ? customerService.knowledgeChunks : [],
    orders: Array.isArray(customerService.orders) ? customerService.orders : [],
    logistics: Array.isArray(customerService.logistics) ? customerService.logistics : [],
    agentUsers: Array.isArray(customerService.agentUsers) ? customerService.agentUsers : [
      { id: "agent_owner", name: "榛樿瀹㈡湇", role: "owner", status: "active", storeIds: stores.map((store) => store.id), createdAt: now() },
    ],
    conversationAssignments: Array.isArray(customerService.conversationAssignments) ? customerService.conversationAssignments : [],
    qualityReviews: Array.isArray(customerService.qualityReviews) ? customerService.qualityReviews.slice(0, 200) : [],
    sentimentEvents: Array.isArray(customerService.sentimentEvents) ? customerService.sentimentEvents.slice(0, 200) : [],
    automationRules: Array.isArray(customerService.automationRules) ? customerService.automationRules : [],
    webhookEvents: Array.isArray(customerService.webhookEvents) ? customerService.webhookEvents.slice(0, 200) : [],
    retryQueue: Array.isArray(customerService.retryQueue) ? customerService.retryQueue.slice(0, 200) : [],
  };
  return {
    stores,
    conversations,
    messages,
    ...normalizedTables,
    tickets: Array.isArray(customerService.tickets) ? customerService.tickets : [],
    events: Array.isArray(customerService.events) ? customerService.events.slice(0, 120) : [],
    channels: buildCustomerServiceChannels(customerService, stores),
    knowledgeCategories: Array.isArray(customerService.knowledgeCategories) && customerService.knowledgeCategories.length
      ? customerService.knowledgeCategories
      : defaultCustomerServiceKnowledgeCategories(),
    settings: {
      aiRouting: true,
      sentimentAnalysis: true,
      qualityScoring: true,
      legalPlatformAccessOnly: true,
      aiModes: ["off", "draft", "auto", "auto_high_confidence"],
      autoReplyCooldownMs: Number(customerService.settings?.autoReplyCooldownMs || 8000),
      ...(customerService.settings || {}),
      websocketReady: true,
    },
    metrics: {
      autoResolutionRate: 82.4,
      knowledgeCoverage: 92,
      accuracy: 95,
      ...(customerService.metrics || {}),
    },
  };
}

function ensureCustomerServiceState(data) {
  data.customerService = normalizeCustomerServiceState(data.customerService || {});
  return data.customerService;
}

function classifyCustomerServiceIntent(text = "") {
  const value = String(text || "");
  if (/logistics|shipping|tracking|delivery|parcel|courier/i.test(value)) return "logistics";
  if (/refund|return|exchange|after.?sale|cancel/i.test(value)) return "refund";
  if (/coupon|discount|promotion|deal|sale/i.test(value)) return "coupon";
  if (/stock|inventory|spec|parameter|model|recommend/i.test(value)) return "product";
  return "orders";
}

function generateCustomerServiceAutoReply(text, store, customerService) {
  const intent = classifyCustomerServiceIntent(text);
  const categories = customerService.knowledgeCategories || defaultCustomerServiceKnowledgeCategories();
  const knowledge = categories.find((item) => item.id === intent || (intent === "logistics" && item.id === "logistics"));
  if (intent === "logistics") {
    return `Hello, ${store.name} has checked the order status. The parcel is packed and expected to ship before 18:00 today. Tracking number: YT9876543210987.`;
  }
  if (intent === "refund") {
    return `This can be handled. According to ${knowledge?.title || "after-sales"} policy, the store supports returns when the product, packaging, and accessories are complete.`;
  }
  if (intent === "coupon") {
    return "Available promotions include order discounts, follow-store coupons, and member-day points. The current order can use eligible promotions at checkout.";
  }
  if (intent === "product") {
    return "This product is currently in stock. Share your budget and intended use, and I can recommend a more suitable specification.";
  }
  const today = new Date().toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
  return `Hello, welcome to ${store.name}. Today is ${today}. I can help with orders, after-sales, logistics, product questions, refunds, returns, and promotions.`;
}

async function generateCustomerServiceAiReply(text, store, customerService) {
  const fallback = generateCustomerServiceAutoReply(text, store, customerService);
  if (!process.env.DEEPSEEK_API_KEY) return fallback;
  const categories = (customerService.knowledgeCategories || defaultCustomerServiceKnowledgeCategories()).map((item) => ({
    id: item.id,
    title: item.title,
    count: item.count,
    detail: item.detail,
  }));
  try {
    const payload = await callDeepSeekJsonObject({
      label: "customer_service_reply",
      timeoutMs: 45000,
      maxAttempts: 1,
      schema: {
        type: "object",
        required: ["reply", "intent", "confidence", "needsHuman"],
        properties: {
          reply: { type: "string" },
          intent: { type: "string" },
          confidence: { type: "number" },
          needsHuman: { type: "boolean" },
          citedKnowledgeIds: { type: "array", items: { type: "string" } },
        },
      },
      system: [
        "浣犳槸 lamboo 鏅鸿兘瀹㈡湇涓彴閲岀殑 AI 瀹㈡湇澶ц剳銆?",
        "浣犺鍍忕湡瀹炵數鍟嗗鏈嶄竴鏍峰洖澶嶅鎴凤紝涓嶈鏈烘鍦拌宸叉敹鍒般€?",
        "浼樺厛浣跨敤鐭ヨ瘑搴撱€佸簵閾轰笂涓嬫枃銆佽鍗?鐗╂祦涓婁笅鏂囷紱娌℃湁鏄庣‘涓氬姟鏁版嵁鏃讹紝瑕佽嚜鐒舵緞娓呮垨缁欏嚭鍚堢悊瀹㈡湇寮忓洖绛斻€?",
        "濡傛灉瀹㈡埛鍙槸鎵撴嫑鍛笺€侀棶鏃ユ湡銆侀棶搴楅摵鍗栦粈涔堬紝涔熻鐩存帴鍥炵瓟銆?",
        "濡傛灉瀹㈡埛涓€鍙ヨ瘽閲屽寘鍚涓棶棰橈紝蹇呴』閫愰」鍥炵瓟锛屼笉鑳藉彧鍥炲鍏朵腑涓€涓棶棰樸€?",
        "涓嶈缂栭€犲叿浣撹鍗曠姸鎬併€佺墿娴佸崟鍙枫€佷紭鎯犻噾棰濓紱闄ら潪涓婁笅鏂囨槑纭彁渚涖€?",
        "浠婂ぉ鐨勬棩鏈熶互绯荤粺涓婁笅鏂囦负鍑嗐€?",
      ].join("\n"),
      user: JSON.stringify({
        currentDate: new Date().toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" }),
        store: {
          id: store.id,
          platform: store.platform,
          platformName: store.platformName,
          name: store.name,
          online: store.online,
          aiOn: store.aiOn,
        },
        customerMessage: text,
        knowledgeCategories: categories,
        policy: {
          answerInChinese: true,
          maxLength: 220,
          doNotFakeOrderData: true,
          transferToHumanWhen: ["鎶曡瘔鍗囩骇", "閫€娆剧籂绾?", "鏃犳硶纭璁㈠崟淇℃伅", "瀹㈡埛瑕佹眰浜哄伐"],
        },
      }, null, 2),
    });
    const reply = String(payload.reply || "").trim();
    return reply || fallback;
  } catch {
    return fallback;
  }
}

const CUSTOMER_SERVICE_TERMS = {
  highRisk: [
    "鎶曡瘔", "宸瘎", "涓炬姤", "璧疯瘔", "寰嬪笀", "璧斿伩", "璧斾粯", "绱㈣禂", "骞冲彴浠嬪叆",
    "12315", "宸ュ晢", "娑堝崗", "鏇濆厜", "濞佽儊", "娆鸿瘓", "鍋囪揣", "鍙椾激", "杩囨晱",
  ],
  afterSale: ["閫€娆?", "閫€璐?", "鎹㈣揣", "鍞悗", "琛ュ伩", "琛ュ彂", "灏戝彂", "閿欏彂", "娌℃敹鍒?", "涓嶆兂瑕?", "璐ㄩ噺闂"],
  human: ["浜哄伐", "鐪熶汉", "瀹㈡湇", "涓荤", "缁忕悊", "鑰佹澘", "鎶曡瘔鐢佃瘽"],
  promise: ["淇濊瘉", "涓€瀹?", "鐧惧垎鐧?", "绔嬪埢閫€娆?", "椹笂璧?", "鍖呰禂", "鍏ㄩ璧?", "鎵胯"],
  logistics: ["鐗╂祦", "蹇€?", "杩愬崟", "鍙戣揣", "鍒板摢", "浠€涔堟椂鍊欏彂", "鍑犲ぉ鍒?"],
  refund: ["閫€娆?", "閫€璐?", "鍞悗", "鎹㈣揣", "涓嶆兂瑕?", "璧斿伩", "璧斾粯", "鎶曡瘔", "宸瘎"],
  coupon: ["浼樻儬", "鍒?", "娲诲姩", "渚垮疁", "鎶樻墸", "婊″噺"],
  product: ["搴撳瓨", "鐜拌揣", "瑙勬牸", "鍙傛暟", "鍨嬪彿", "鎺ㄨ崘", "鍗栧暐", "鍗栦粈涔?", "涓昏惀"],
  negative: ["宸瘎", "鐢熸皵", "鍨冨溇", "澶樊", "鎶曡瘔", "楠?", "鐑?", "鏃犺", "澶辨湜", "閫€閽?", "璧斿伩"],
  positive: ["璋㈣阿", "鎰熻阿", "鍙互", "濂界殑", "婊℃剰", "涓嶉敊", "鍠滄"],
};

function customerServiceTextContainsAny(text = "", terms = []) {
  const value = String(text || "").toLowerCase();
  return terms.some((term) => value.includes(String(term).toLowerCase()));
}

function customerServiceRiskSignals(text = "") {
  const highRisk = customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.highRisk);
  const afterSale = customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.afterSale);
  const human = customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.human);
  const promise = customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.promise);
  const riskLevel = highRisk ? "high" : afterSale || human || promise ? "medium" : "low";
  return {
    riskLevel,
    highRisk,
    afterSale,
    human,
    promise,
    reasons: [
      highRisk ? "high_risk_intent" : "",
      afterSale ? "after_sale" : "",
      human ? "human_requested" : "",
      promise ? "promise_or_compensation_phrase" : "",
    ].filter(Boolean),
  };
}

function customerServiceSentiment(text = "") {
  if (customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.negative)) return "negative";
  if (customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.positive)) return "positive";
  return "neutral";
}

function classifyCustomerServiceIntent(text = "") {
  if (customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.logistics)) return "logistics";
  if (customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.refund)) return "refund";
  if (customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.coupon)) return "coupon";
  if (customerServiceTextContainsAny(text, CUSTOMER_SERVICE_TERMS.product)) return "product";
  return "orders";
}

function customerServiceArticleSearchText(article = {}) {
  return [
    article.title,
    article.question,
    article.answer,
    article.content,
    ...(Array.isArray(article.aliases) ? article.aliases : []),
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join("\n").toLowerCase();
}

function customerServiceKnowledgeHits(text = "", customerService = {}) {
  const value = String(text || "").toLowerCase();
  const intent = classifyCustomerServiceIntent(text);
  const risk = customerServiceRiskSignals(text);
  const articles = [
    ...(Array.isArray(customerService.knowledgeArticles) ? customerService.knowledgeArticles : []),
    ...(Array.isArray(customerService.knowledgeChunks) ? customerService.knowledgeChunks : []),
  ].filter((article) => article && article.status !== "inactive");
  const scored = articles.map((article) => {
    const haystack = customerServiceArticleSearchText(article);
    const categoryId = String(article.categoryId || customerServiceKnowledgeCategoryId(article) || "");
    let score = 0;
    if (categoryId && categoryId === intent) score += 0.45;
    if (risk.afterSale && /afterSale|refund|鍞悗|閫€娆緗閫€璐鎶曡瘔|宸瘎|璧斿伩/i.test(categoryId + haystack)) score += 0.35;
    if (risk.highRisk && /鍞悗|鎶曡瘔|宸瘎|璧斿伩|骞冲彴|浜哄伐|宸ュ崟|椋庨櫓|杈圭晫/i.test(haystack)) score += 0.45;
    for (const token of value.split(/\s+/).filter(Boolean)) {
      if (token.length >= 2 && haystack.includes(token)) score += 0.08;
    }
    for (const term of [
      ...CUSTOMER_SERVICE_TERMS.afterSale,
      ...CUSTOMER_SERVICE_TERMS.highRisk,
      ...CUSTOMER_SERVICE_TERMS.logistics,
      ...CUSTOMER_SERVICE_TERMS.product,
      ...CUSTOMER_SERVICE_TERMS.coupon,
    ]) {
      if (value.includes(term) && haystack.includes(term)) score += 0.12;
    }
    return {
      id: article.id,
      categoryId,
      title: article.title || article.question || "Customer service knowledge",
      question: article.question || "",
      answer: article.answer || "",
      detail: article.answer || article.content || article.question || "",
      score: Math.min(0.98, score),
      source: article.source || "customer_service",
    };
  }).filter((item) => item.score > 0);
  scored.sort((a, b) => b.score - a.score);
  if (scored.length) return scored.slice(0, 5);
  const categories = customerService.knowledgeCategories || defaultCustomerServiceKnowledgeCategories();
  return categories
    .filter((item) => item.id === intent || (risk.afterSale && ["afterSale", "refund"].includes(item.id)))
    .slice(0, 3)
    .map((item) => ({
      id: item.id,
      categoryId: item.id,
      title: item.title,
      detail: item.detail || "",
      score: item.id === intent ? 0.72 : 0.48,
      source: "customer_service_category",
    }));
}

function buildCustomerServiceHandoffReply(decision = {}, store = {}) {
  const storeName = store?.name || "the store";
  if (decision.riskLevel === "high") {
    return "Sorry for the poor experience. I have escalated this case to human customer service for priority review. Any compensation must be confirmed against platform rules, order details, and after-sales policy.";
  }
  return `Hello, ${storeName} has received your question. I will check it against the knowledge base and order or logistics information first, and escalate to a human agent when confirmation is needed.`;
}

function customerServiceReplyHasUnsafePromise(reply = "") {
  const value = String(reply || "");
  return /(immediately|guarantee|must|will pay|directly).{0,24}(compensat|refund|pay)|compensat\w*\s*\d+|refund\s*\d+|1000\s*(yuan|rmb)?/i.test(value);
}

function generateCustomerServiceAutoReply(text, store, customerService) {
  const risk = customerServiceRiskSignals(text);
  if (risk.highRisk) return buildCustomerServiceHandoffReply({ riskLevel: "high" }, store);
  const intent = classifyCustomerServiceIntent(text);
  const categories = customerService.knowledgeCategories || defaultCustomerServiceKnowledgeCategories();
  const knowledge = categories.find((item) => item.id === intent || (intent === "logistics" && item.id === "logistics"));
  if (intent === "logistics") {
    return "I can help check logistics, but I need an order number or logistics authorization before returning accurate shipment details.";
  }
  if (intent === "refund") {
    return `This can be handled. According to ${knowledge?.title || "after-sales"} policy, refunds and returns must be checked against order status, product condition, and platform rules.`;
  }
  if (intent === "coupon") {
    return "I can help check available promotions. If campaign data is not connected, I will not invent coupon amounts; please use the store page as the source of truth.";
  }
  if (intent === "product") {
    return "I can answer product parameters, stock, specifications, and recommendations from the store knowledge base. Connect the product catalog for more precise answers.";
  }
  const today = new Date().toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
  return `Hello, welcome to ${store?.name || "the store"}. Today is ${today}. You can ask about orders, logistics, after-sales, products, or promotions.`;
}

async function appendCustomerServiceMessage(data, input = {}) {
  const customerService = ensureCustomerServiceState(data);
  const storeId = String(input.storeId || customerService.stores[0]?.id || "").trim();
  const store = customerService.stores.find((item) => item.id === storeId);
  if (!store) {
    const error = new Error("Customer service store not found");
    error.statusCode = 404;
    throw error;
  }
  const text = String(input.text || input.content || "").trim();
  if (text.length < 1) {
    const error = new Error("Message content is required");
    error.statusCode = 400;
    throw error;
  }
  const externalConversationId = String(input.externalConversationId || input.threadId || "").trim();
  const externalCustomerId = String(input.externalCustomerId || input.customerExternalId || input.openId || "").trim();
  let conversation = input.conversationId
    ? customerService.conversations.find((item) => item.id === input.conversationId)
    : null;
  if (!conversation && externalConversationId) {
    conversation = customerService.conversations.find((item) => (
      item.storeId === store.id && item.externalConversationId === externalConversationId
    ));
  }
  if (!conversation && externalCustomerId) {
    conversation = customerService.conversations.find((item) => (
      item.storeId === store.id && item.externalCustomerId === externalCustomerId && item.status !== "closed"
    ));
  }
  if (!conversation && !externalConversationId && !externalCustomerId && !input.platformInbound) {
    conversation = customerService.conversations.find((item) => item.storeId === store.id && item.status !== "closed");
  }
  if (!conversation) {
    conversation = {
      id: id("cs_conv"),
      storeId: store.id,
      customerName: String(input.customerName || "瀹㈡埛"),
      channel: store.platformName,
      externalConversationId,
      externalCustomerId,
      status: "open",
      aiManaged: Boolean(store.aiOn),
      sentiment: "neutral",
      unread: 0,
      createdAt: now(),
      updatedAt: now(),
    };
    customerService.conversations.unshift(conversation);
  }
  const createdAt = now();
  const customerMessage = {
    id: id("cs_msg"),
    conversationId: conversation.id,
    storeId: store.id,
    role: "customer",
    text,
    time: customerServiceTimeLabel(createdAt),
    createdAt,
    source: String(input.source || (input.platformInbound ? `${store.platform}_inbound` : "workspace")),
    externalMessageId: String(input.externalMessageId || input.messageId || ""),
  };
  const replyAt = now();
  const replyMessage = {
    id: id("cs_msg"),
    conversationId: conversation.id,
    storeId: store.id,
    role: store.aiOn ? "agent" : "human",
    text: store.aiOn
      ? await generateCustomerServiceAiReply(text, store, customerService)
      : "浜哄伐瀹㈡湇宸叉帴绠★紝浼氭牴鎹煡璇嗗簱鍜岃鍗曚俊鎭户缁鐞嗚繖鏉℃秷鎭€?",
    time: customerServiceTimeLabel(replyAt),
    createdAt: replyAt,
    source: store.aiOn ? "ai_rag_llm" : "manual_handoff",
    intent: classifyCustomerServiceIntent(text),
  };
  customerService.messages.push(customerMessage, replyMessage);
  conversation.updatedAt = replyAt;
  conversation.lastMessage = text;
  conversation.aiManaged = Boolean(store.aiOn);
  const conversationIndex = customerService.conversations.findIndex((item) => item.id === conversation.id);
  if (conversationIndex > 0) {
    customerService.conversations.splice(conversationIndex, 1);
    customerService.conversations.unshift(conversation);
  }
  store.conversations = Number(store.conversations || 0) + 1;
  store.updatedAt = replyAt;
  return {
    store,
    conversation,
    messages: [customerMessage, replyMessage],
    customerService,
  };
}

function appendCustomerServiceOperatorMessage(data, input = {}) {
  const customerService = ensureCustomerServiceState(data);
  const storeId = String(input.storeId || customerService.stores[0]?.id || "").trim();
  const store = customerService.stores.find((item) => item.id === storeId);
  if (!store) {
    const error = new Error("Customer service store not found");
    error.statusCode = 404;
    throw error;
  }
  const text = String(input.text || input.content || "").trim();
  if (!text) {
    const error = new Error("Message content is required");
    error.statusCode = 400;
    throw error;
  }
  let conversation = input.conversationId
    ? customerService.conversations.find((item) => item.id === input.conversationId)
    : null;
  if (!conversation) {
    conversation = customerService.conversations.find((item) => item.storeId === store.id && item.status !== "closed");
  }
  if (!conversation) {
    conversation = {
      id: id("cs_conv"),
      storeId: store.id,
      customerName: "瀹㈡埛",
      channel: store.platformName,
      externalConversationId: "",
      externalCustomerId: "",
      status: "open",
      aiManaged: Boolean(store.aiOn),
      sentiment: "neutral",
      unread: 0,
      createdAt: now(),
      updatedAt: now(),
    };
    customerService.conversations.unshift(conversation);
  }
  const createdAt = now();
  const operatorMessage = {
    id: id("cs_msg"),
    conversationId: conversation.id,
    storeId: store.id,
    role: "human",
    text,
    time: customerServiceTimeLabel(createdAt),
    createdAt,
    source: String(input.source || "workspace_operator"),
  };
  customerService.messages.push(operatorMessage);
  conversation.updatedAt = createdAt;
  conversation.lastMessage = text;
  store.updatedAt = createdAt;
  return {
    store,
    conversation,
    messages: [operatorMessage],
    customerService,
  };
}

function addCustomerServiceStore(data, input = {}) {
  const customerService = ensureCustomerServiceState(data);
  const platform = String(input.platform || "custom").trim().toLowerCase();
  const platformInfo = customerServicePlatformCatalog().find((item) => item.id === platform);
  const name = String(input.name || input.storeName || "").trim();
  if (!name) {
    const error = new Error("Store name is required");
    error.statusCode = 400;
    error.code = "CUSTOMER_SERVICE_STORE_NAME_REQUIRED";
    throw error;
  }
  const store = {
    id: id("cs_store"),
    platform,
    platformName: String(input.platformName || platformInfo?.name || platform || "搴楅摵"),
    name,
    externalStoreId: String(input.externalStoreId || "").trim(),
    sourceAccountId: "",
    online: input.online !== false,
    aiMode: normalizeCustomerServiceAiMode(input.aiMode, input.aiOn !== false),
    aiOn: normalizeCustomerServiceAiMode(input.aiMode, input.aiOn !== false) !== "off",
    conversations: 0,
    status: "needs_auth",
    updatedAt: now(),
  };
  customerService.stores.unshift(store);
  return {
    store,
    customerService,
  };
}

function resolveCustomerServiceInboundStore(customerService, input = {}) {
  const requestedStoreId = String(input.storeId || input.externalStoreId || "").trim();
  const platform = String(input.platform || input.channel || "").trim().toLowerCase();
  if (requestedStoreId) {
    const store = customerService.stores.find((item) => (
      item.id === requestedStoreId || item.externalStoreId === requestedStoreId
    ));
    if (!store) {
      const error = new Error("Customer service store not found");
      error.statusCode = 404;
      error.code = "CUSTOMER_SERVICE_STORE_NOT_FOUND";
      throw error;
    }
    return store;
  }
  const platformStores = platform
    ? customerService.stores.filter((item) => item.platform === platform)
    : [];
  if (platformStores.length === 1) return platformStores[0];
  const error = new Error(platformStores.length > 1
    ? "Multiple customer service stores match this platform; storeId is required"
    : "No configured customer service store matches this platform");
  error.statusCode = 409;
  error.code = platformStores.length > 1
    ? "CUSTOMER_SERVICE_STORE_AMBIGUOUS"
    : "CUSTOMER_SERVICE_STORE_NEEDS_CONFIG";
  throw error;
}

async function appendCustomerServiceInboundDecisionMessage(data, input = {}) {
  const customerService = ensureCustomerServiceState(data);
  const storeId = String(input.storeId || customerService.stores[0]?.id || "").trim();
  const store = customerService.stores.find((item) => item.id === storeId);
  if (!store) {
    const error = new Error("Customer service store not found");
    error.statusCode = 404;
    throw error;
  }
  const text = String(input.text || input.content || "").trim();
  if (!text) {
    const error = new Error("Message content is required");
    error.statusCode = 400;
    throw error;
  }
  let conversation = findCustomerServiceConversation(customerService, input, store);
  if (!conversation) conversation = createCustomerServiceConversation(customerService, input, store);

  const createdAt = now();
  const customerMessage = {
    id: id("cs_msg"),
    conversationId: conversation.id,
    storeId: store.id,
    role: "customer",
    text,
    time: customerServiceTimeLabel(createdAt),
    createdAt,
    source: String(input.source || `${store.platform}_inbound`),
    externalMessageId: String(input.externalMessageId || input.messageId || ""),
  };
  customerService.messages.push(customerMessage);
  recordCustomerServiceMessageEvent(customerService, "message.received", {
    storeId: store.id,
    conversationId: conversation.id,
    messageId: customerMessage.id,
    externalMessageId: customerMessage.externalMessageId,
    source: customerMessage.source,
  });

  const decision = await generateCustomerServiceAiDecision(text, store, customerService, conversation);
  const decisionRecord = {
    id: id("cs_decision"),
    storeId: store.id,
    conversationId: conversation.id,
    messageId: customerMessage.id,
    ...decision,
    createdAt: now(),
  };
  ensureCustomerServiceList(customerService, "aiReplyDecisions").unshift(decisionRecord);
  customerService.aiReplyDecisions = customerService.aiReplyDecisions.slice(0, 200);
  customerMessage.intent = decision.intent;
  customerMessage.decisionId = decisionRecord.id;

  const messages = [customerMessage];
  let draft = null;
  let ticket = null;
  if (decision.action === "auto_reply") {
    const replyAt = now();
    const replyMessage = {
      id: id("cs_msg"),
      conversationId: conversation.id,
      storeId: store.id,
      role: "agent",
      text: decision.reply,
      time: customerServiceTimeLabel(replyAt),
      createdAt: replyAt,
      source: "ai_reply_engine",
      intent: decision.intent,
      decisionId: decisionRecord.id,
    };
    customerService.messages.push(replyMessage);
    messages.push(replyMessage);
    conversation.lastAutoReplyAt = replyAt;
    recordCustomerServiceMessageEvent(customerService, "ai.auto_replied", {
      storeId: store.id,
      conversationId: conversation.id,
      messageId: replyMessage.id,
      decisionId: decisionRecord.id,
      confidence: decision.confidence,
    });
  } else if (decision.action === "draft") {
    draft = createCustomerServiceDraft(customerService, { store, conversation, message: customerMessage, decision });
    customerMessage.draftId = draft.id;
    recordCustomerServiceMessageEvent(customerService, "ai.draft_created", {
      storeId: store.id,
      conversationId: conversation.id,
      messageId: customerMessage.id,
      draftId: draft.id,
      reason: decision.routeReason,
    });
  } else {
    ticket = createCustomerServiceTicket(customerService, { store, conversation, message: customerMessage, decision });
    customerMessage.ticketId = ticket.id;
    conversation.status = "escalated";
    if (normalizeCustomerServiceAiMode(store.aiMode, store.aiOn) !== "off" && decision.reply) {
      const replyAt = now();
      const replyMessage = {
        id: id("cs_msg"),
        conversationId: conversation.id,
        storeId: store.id,
        role: "agent",
        text: decision.reply,
        time: customerServiceTimeLabel(replyAt),
        createdAt: replyAt,
        source: "ai_guarded_handoff",
        intent: decision.intent,
        decisionId: decisionRecord.id,
        ticketId: ticket.id,
      };
      customerService.messages.push(replyMessage);
      messages.push(replyMessage);
      recordCustomerServiceMessageEvent(customerService, "ai.guarded_handoff_replied", {
        storeId: store.id,
        conversationId: conversation.id,
        messageId: replyMessage.id,
        ticketId: ticket.id,
        decisionId: decisionRecord.id,
        confidence: decision.confidence,
      });
    }
    recordCustomerServiceMessageEvent(customerService, "conversation.escalated", {
      storeId: store.id,
      conversationId: conversation.id,
      ticketId: ticket.id,
      reason: decision.routeReason,
    });
  }

  const qualityReview = createCustomerServiceQualityReview(customerService, decision, customerMessage, conversation);
  customerMessage.qualityReviewId = qualityReview.id;
  ensureCustomerServiceList(customerService, "sentimentEvents").unshift({
    id: id("cs_sentiment"),
    storeId: store.id,
    conversationId: conversation.id,
    messageId: customerMessage.id,
    sentiment: decision.sentiment,
    riskLevel: decision.riskLevel,
    createdAt: now(),
  });
  customerService.sentimentEvents = customerService.sentimentEvents.slice(0, 200);

  const updatedAt = now();
  conversation.updatedAt = updatedAt;
  conversation.lastMessage = text;
  conversation.aiMode = normalizeCustomerServiceAiMode(store.aiMode, store.aiOn);
  conversation.aiManaged = conversation.aiMode !== "off";
  conversation.sentiment = decision.sentiment || conversation.sentiment || "neutral";
  conversation.unread = Number(conversation.unread || 0) + 1;
  const conversationIndex = customerService.conversations.findIndex((item) => item.id === conversation.id);
  if (conversationIndex > 0) {
    customerService.conversations.splice(conversationIndex, 1);
    customerService.conversations.unshift(conversation);
  }
  store.conversations = Number(store.conversations || 0) + 1;
  store.updatedAt = updatedAt;
  return {
    store,
    conversation,
    messages,
    decision: decisionRecord,
    draft,
    ticket,
    qualityReview,
    customerService,
  };
}

async function ingestCustomerServiceInboundMessage(data, input = {}) {
  const customerService = ensureCustomerServiceState(data);
  const eventType = String(input.eventType || input.type || "message.received");
  if (eventType !== "message.received") {
    const error = new Error(`Unsupported customer service inbound event: ${eventType}`);
    error.statusCode = 400;
    error.code = "CUSTOMER_SERVICE_INBOUND_EVENT_UNSUPPORTED";
    throw error;
  }
  const store = resolveCustomerServiceInboundStore(customerService, input);
  const externalMessageId = String(input.externalMessageId || input.messageId || "").trim();
  if (externalMessageId) {
    const existingMessage = customerService.messages.find((message) => (
      message.storeId === store.id && message.externalMessageId === externalMessageId
    ));
    if (existingMessage) {
      const existingConversation = customerService.conversations.find((conversation) => (
        conversation.id === existingMessage.conversationId
      ));
      return {
        store,
        conversation: existingConversation || null,
        messages: [existingMessage],
        duplicate: true,
        customerService,
      };
    }
  }
  const result = await appendCustomerServiceInboundDecisionMessage(data, {
    ...input,
    storeId: store.id,
    platformInbound: true,
    source: String(input.source || `${store.platform}_inbound`),
  });
  const channels = buildCustomerServiceChannels(customerService, customerService.stores);
  customerService.channels = channels.map((channel) => (
    channel.platform === store.platform
      ? {
        ...channel,
        status: channel.status === "needs_auth" ? "connected" : channel.status,
        lastEventAt: now(),
      }
      : channel
  ));
  return result;
}

function updateCustomerServiceChannelConfig(data, platform, patch = {}) {
  const customerService = ensureCustomerServiceState(data);
  const definition = getCustomerServiceAdapterDefinition(platform);
  const channels = buildCustomerServiceChannels(customerService, customerService.stores);
  const current = channels.find((channel) => channel.platform === definition.id) || {};
  const config = normalizeCustomerServiceChannelConfig(definition.id, patch || {}, current.config || {});
  const validation = validateCustomerServiceChannelConfig(definition.id, config);
  const nextChannel = {
    ...current,
    id: definition.id,
    platform: definition.id,
    name: current.name || customerServicePlatformCatalog().find((item) => item.id === definition.id)?.name || definition.displayName,
    adapter: {
      id: definition.adapterId,
      provider: definition.provider,
      displayName: definition.displayName,
      supportedModes: definition.supportedModes,
      requiredConfigByMode: definition.requiredConfigByMode,
      normalizedEvents: definition.normalizedEvents,
    },
    config,
    configRequired: validation.required,
    configMissing: validation.missing,
    status: config.enabled === false ? "disabled" : validation.ok ? "configured" : "needs_auth",
    enabled: config.enabled !== false && validation.ok,
    webhookEndpoint: definition.webhookPath,
    updatedAt: now(),
  };
  customerService.channels = [
    nextChannel,
    ...channels.filter((channel) => channel.platform !== definition.id),
  ].sort((a, b) => customerServicePlatformCatalog().findIndex((item) => item.id === a.platform)
    - customerServicePlatformCatalog().findIndex((item) => item.id === b.platform));
  const store = customerService.stores.find((item) => item.id === config.storeId || item.externalStoreId === config.storeId);
  if (store) {
    store.status = validation.ok ? "connected" : store.status;
    store.sourceAccountId = config.accountLabel || store.sourceAccountId || "";
    store.updatedAt = now();
  }
  return {
    channel: nextChannel,
    validation,
    customerService,
  };
}

function testCustomerServiceChannelConfig(data, platform) {
  const customerService = ensureCustomerServiceState(data);
  const definition = getCustomerServiceAdapterDefinition(platform);
  const channels = buildCustomerServiceChannels(customerService, customerService.stores);
  const channel = channels.find((item) => item.platform === definition.id);
  const validation = validateCustomerServiceChannelConfig(definition.id, channel?.config || {});
  if (!channel || !validation.ok) {
    return {
      status: "blocked",
      code: "CUSTOMER_SERVICE_CHANNEL_CONFIG_MISSING",
      platform: definition.id,
      mode: validation.mode,
      missing: validation.missing,
      message: "Customer service channel config is incomplete.",
    };
  }
  return {
    status: "completed",
    code: "CUSTOMER_SERVICE_CHANNEL_CONFIG_READY",
    platform: definition.id,
    mode: validation.mode,
    webhookEndpoint: definition.webhookPath,
    normalizedEvents: definition.normalizedEvents,
    message: "Local adapter config is ready. Official platform handshake is not executed by this local validation.",
  };
}

function findCustomerServiceStoreAndConversation(customerService, input = {}) {
  const storeId = String(input.storeId || customerService.stores[0]?.id || "").trim();
  const store = customerService.stores.find((item) => item.id === storeId);
  if (!store) {
    const error = new Error("Customer service store not found");
    error.statusCode = 404;
    error.code = "CUSTOMER_SERVICE_STORE_NOT_FOUND";
    throw error;
  }
  const conversation = findCustomerServiceConversation(customerService, input, store)
    || customerService.conversations.find((item) => item.storeId === store.id && item.status !== "closed")
    || createCustomerServiceConversation(customerService, input, store);
  return { store, conversation };
}

async function executeCustomerServiceQuickAction(data, action, input = {}) {
  const customerService = ensureCustomerServiceState(data);
  const { store, conversation } = findCustomerServiceStoreAndConversation(customerService, input);
  const actionId = String(action || "").trim();
  const context = customerServiceConversationContext(customerService, conversation, store);
  if (actionId === "order-query") {
    if (!context.orders.length) {
      return {
        status: "blocked",
        code: "ORDER_CONTEXT_MISSING",
        message: "褰撳墠搴楅摵杩樻病鏈夋帴鍏ヨ鍗曟暟鎹紝涓嶈兘缂栭€犺鍗曠姸鎬併€傝鍏堟巿鏉冨钩鍙拌鍗?API銆佸鍏ヨ鍗曡〃锛屾垨璁╁鎴锋彁渚涜鍗曞彿銆?",
        store,
        conversation,
        customerService,
      };
    }
    return { status: "completed", action: actionId, orders: context.orders, store, conversation, customerService };
  }
  if (actionId === "logistics-query") {
    if (!context.logistics.length) {
      return {
        status: "blocked",
        code: "LOGISTICS_CONTEXT_MISSING",
        message: "褰撳墠搴楅摵杩樻病鏈夋帴鍏ョ墿娴佹暟鎹紝涓嶈兘缂栭€犺繍鍗曞彿銆傝鍏堟巿鏉冪墿娴?璁㈠崟 API 鎴栧鍏ョ墿娴佽〃銆?",
        store,
        conversation,
        customerService,
      };
    }
    return { status: "completed", action: actionId, logistics: context.logistics, store, conversation, customerService };
  }
  if (actionId === "after-sales-ticket") {
    const ticket = createCustomerServiceTicket(customerService, {
      store,
      conversation,
      message: { id: String(input.messageId || ""), text: String(input.text || conversation.lastMessage || "鍞悗澶勭悊") },
      decision: { riskLevel: "medium", riskReasons: ["after_sale_quick_action"] },
      title: "鍞悗澶勭悊宸ュ崟",
      priority: "normal",
      reason: "after_sale_quick_action",
    });
    conversation.status = "pending";
    recordCustomerServiceMessageEvent(customerService, "ticket.created_from_quick_action", {
      storeId: store.id,
      conversationId: conversation.id,
      ticketId: ticket.id,
    });
    return { status: "completed", action: actionId, ticket, store, conversation, customerService };
  }
  if (actionId === "recommend-reply") {
    const latestCustomerMessage = [...customerService.messages].reverse().find((message) => (
      message.conversationId === conversation.id && message.role === "customer"
    ));
    const decision = await generateCustomerServiceAiDecision(
      String(input.text || latestCustomerMessage?.text || conversation.lastMessage || "璇风敓鎴愭帹鑽愯瘽鏈?"),
      { ...store, aiMode: "draft" },
      customerService,
      conversation,
    );
    const draft = createCustomerServiceDraft(customerService, {
      store,
      conversation,
      message: latestCustomerMessage || { id: "", text: input.text || "" },
      decision: { ...decision, action: "draft", routeReason: "quick_recommend_reply" },
    });
    recordCustomerServiceMessageEvent(customerService, "ai.recommend_reply_created", {
      storeId: store.id,
      conversationId: conversation.id,
      draftId: draft.id,
    });
    return { status: "completed", action: actionId, draft, decision, store, conversation, customerService };
  }
  const error = new Error(`Unsupported customer service quick action: ${actionId}`);
  error.statusCode = 404;
  error.code = "CUSTOMER_SERVICE_QUICK_ACTION_UNSUPPORTED";
  throw error;
}

function normalizeCustomerServiceWebhookPayload(platform, body = {}) {
  const data = body.data && typeof body.data === "object" ? body.data : {};
  const message = body.message && typeof body.message === "object"
    ? body.message
    : data.message && typeof data.message === "object"
      ? data.message
      : {};
  const customer = body.customer && typeof body.customer === "object"
    ? body.customer
    : body.sender && typeof body.sender === "object"
      ? body.sender
      : data.customer && typeof data.customer === "object"
        ? data.customer
        : {};
  const conversation = body.conversation && typeof body.conversation === "object"
    ? body.conversation
    : data.conversation && typeof data.conversation === "object"
      ? data.conversation
      : {};
  return {
    platform,
    eventType: String(body.eventType || body.type || body.event || data.eventType || data.type || "message.received"),
    storeId: String(body.storeId || body.shopId || data.storeId || data.shopId || body.externalStoreId || "").trim(),
    externalStoreId: String(body.externalStoreId || data.externalStoreId || body.shopId || data.shopId || "").trim(),
    externalConversationId: String(body.externalConversationId || body.conversationId || body.threadId || conversation.id || conversation.externalId || "").trim(),
    externalCustomerId: String(body.externalCustomerId || body.customerId || body.openId || data.openId || customer.id || customer.openId || customer.externalId || "").trim(),
    externalMessageId: String(body.externalMessageId || body.messageId || data.messageId || message.id || message.externalId || "").trim(),
    customerName: String(body.customerName || customer.name || customer.nickname || customer.displayName || "").trim(),
    text: String(body.text || body.content || data.text || data.content || message.text || message.content || "").trim(),
    source: `${platform}_webhook`,
  };
}

function customerServiceWebhookSignature(secret = "", rawBody = "") {
  return crypto.createHmac("sha256", String(secret || "")).update(String(rawBody || "")).digest("hex");
}

function verifyCustomerServiceWebhookSignature(secret = "", rawBody = "", provided = "") {
  const expected = customerServiceWebhookSignature(secret, rawBody);
  const actual = String(provided || "").replace(/^sha256=/i, "").trim();
  if (!actual || actual.length !== expected.length) return false;
  if (!/^[a-f0-9]+$/i.test(actual)) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}

function recordCustomerServiceEvent(data, type, payload = {}) {
  const customerService = ensureCustomerServiceState(data);
  const event = {
    id: id("cs_evt"),
    type: String(type || "customer_service_event"),
    payload,
    createdAt: now(),
  };
  customerService.events = [event, ...(customerService.events || [])].slice(0, 120);
  return event;
}

const agentRunStages = [
  { key: "design", role: "Design Agent", agent: "Jobs", artifactKey: "designArtifact", endpoint: "design" },
  { key: "code", role: "Code Agent", agent: "Linus", artifactKey: "codeArtifact", endpoint: "code" },
  { key: "qa", role: "QA Agent", agent: "Turing", artifactKey: "qaArtifact", endpoint: "qa" },
  { key: "cs", role: "CS Agent", agent: "Craft", artifactKey: "csArtifact", endpoint: "cs" },
];

const agentCapabilityRegistry = {
  design: {
    stageKey: "design",
    role: "Design Agent",
    agent: "Jobs",
    owns: ["product flow", "UI/UX", "wireframe", "screen states", "one-screen report design"],
    cannotOwn: ["writing production code", "sending email", "final QA approval"],
    outputContract: "screen map, user flow, visible states, component notes, handoff to Code Agent",
  },
  code: {
    stageKey: "code",
    role: "Code Agent",
    agent: "Linus",
    owns: ["app implementation", "document/PDF generation", "scripts", "connectors", "APIs", "deployment package", "Git repository deployment", "repo inspection", "install/build/start scripts", "Douyin group digest extractor integration"],
    cannotOwn: ["final validation", "customer follow-up", "inventing product requirements without CEO context"],
    outputContract: "files, data models, API plan, implementation summary, repository deployment plan, run commands, handoff to QA Agent",
  },
  qa: {
    stageKey: "qa",
    role: "QA Agent",
    agent: "Turing",
    owns: ["acceptance tests", "risk checks", "regression checks", "artifact validation", "release gate", "deployment smoke tests", "build/runtime verification"],
    cannotOwn: ["shipping unverified deliverables", "customer communication"],
    outputContract: "test cases, edge cases, failed risks, release gate, regression candidates, deployment verification result",
  },
  cs: {
    stageKey: "cs",
    role: "CS Agent",
    agent: "Craft",
    owns: ["email delivery", "customer success follow-up", "feedback scanning", "bug/feature report creation", "long-running watch reports", "semi-auto Douyin private message reply suggestions", "Feishu/notification handoff", "group digest delivery", "release notes"],
    cannotOwn: ["building app files", "approving release without QA", "directly reading or sending personal Douyin account messages without official API authorization"],
    outputContract: "delivery status, recipients, feedback signals, bug reports, feature requests, CEO follow-up suggestions, digest delivery summary",
  },
};

function getAgentCapability(stageKey) {
  return agentCapabilityRegistry[normalizeDispatchStage(stageKey)] || null;
}

function getAgentCapabilityByRole(role) {
  const stage = agentRunStages.find((item) => item.role === role || item.agent === role);
  return stage ? agentCapabilityRegistry[stage.key] : null;
}

function capabilityRegistryForModel() {
  return Object.values(agentCapabilityRegistry).map((item) => ({
    stageKey: item.stageKey,
    role: item.role,
    agent: item.agent,
    owns: item.owns,
    cannotOwn: item.cannotOwn,
    outputContract: item.outputContract,
  }));
}

function externalSkillRegistryForModel() {
  const groupDigestPath = path.join(__dirname, "vendor", "tzfilm-Group-Digest");
  const installed = fs.existsSync(path.join(groupDigestPath, "SKILL.md")) && fs.existsSync(path.join(groupDigestPath, "extract.py"));
  return [
    {
      id: "douyin_group_digest",
      name: "Douyin Group Chat Daily Digest",
      source: "TradingAi666/tzfilm-Group-Digest",
      localPath: groupDigestPath,
      installed,
      nativeRuntimeReady: installed && process.platform === "darwin",
      runtime: "macOS + Chrome logged into douyin.com/chat + AppleScript JavaScript automation",
      fallbackRuntime: "On Windows, use uploaded Markdown/text chat logs and only run summarization/delivery.",
      ownedBy: ["Code Agent", "QA Agent", "CS Agent"],
      capabilities: ["extract Douyin group messages", "deduplicate virtual-scroll chat items", "generate daily digest from Markdown", "publish digest to Feishu Docs or notification channel"],
      limitations: ["Native extraction cannot run on Windows", "Requires exact Douyin group name", "Requires Chrome Apple Events permission on macOS", "Feishu publishing requires app credentials"],
    },
  ];
}

function normalizeSkillId(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function nodeModuleAvailable(moduleName) {
  try {
    require.resolve(moduleName, { paths: [__dirname] });
    return true;
  } catch {
    return false;
  }
}

const skillCapabilityCatalog = [
  {
    id: "composio_external_apps",
    provider: "composiohq/composio",
    name: "External App Connector",
    category: "external_apps",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "CS Agent"],
    capabilities: ["managed app auth", "third-party app actions", "tool execution broker"],
    configSchema: ["COMPOSIO_API_KEY or profile.integrations.composio_external_apps.apiKey"],
    envKeys: ["COMPOSIO_API_KEY"],
  },
  {
    id: "google_workspace",
    provider: "googleworkspace",
    name: "Google Workspace",
    category: "workspace",
    owner: "CS Agent",
    ownedBy: ["Code Agent", "CS Agent", "QA Agent"],
    capabilities: ["gmail read/send", "drive files", "sheets read/write", "calendar events", "docs read/write"],
    configSchema: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN or profile integration OAuth tokens"],
    envKeys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    alternativeEnvAny: ["GOOGLE_REFRESH_TOKEN", "GOOGLE_SERVICE_ACCOUNT_JSON"],
  },
  {
    id: "document_office",
    provider: "anthropics/pdf-docx-xlsx-pptx",
    name: "Office Document Intelligence",
    category: "documents",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "QA Agent"],
    capabilities: ["pdf extraction", "docx extraction", "xlsx/csv extraction", "pdf generation", "watermark", "signature", "markdown deliverables"],
    configSchema: ["local pdf-parse, mammoth, xlsx, jszip runtime"],
    builtIn: true,
    localModules: ["pdf-parse", "mammoth", "xlsx", "jszip"],
  },
  {
    id: "azure_document_intelligence",
    provider: "microsoft/azure-ai-document-intelligence-ts + azure-search-documents-ts",
    name: "Enterprise Document AI",
    category: "documents",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "QA Agent"],
    capabilities: ["OCR", "table extraction", "layout analysis", "hybrid search", "vector search"],
    configSchema: ["AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT", "AZURE_DOCUMENT_INTELLIGENCE_KEY", "AZURE_SEARCH_ENDPOINT", "AZURE_SEARCH_KEY"],
    envKeys: ["AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT", "AZURE_DOCUMENT_INTELLIGENCE_KEY", "AZURE_SEARCH_ENDPOINT", "AZURE_SEARCH_KEY"],
  },
  {
    id: "firecrawl_web_access",
    provider: "firecrawl/firecrawl-build",
    name: "Web Search and Scrape",
    category: "web_access",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "QA Agent"],
    capabilities: ["web scrape", "web search", "authenticated browser flow", "page change monitor"],
    configSchema: ["FIRECRAWL_API_KEY"],
    envKeys: ["FIRECRAWL_API_KEY"],
  },
  {
    id: "webapp_testing",
    provider: "openai/playwright + anthropics/webapp-testing",
    name: "Web App QA Testing",
    category: "qa",
    owner: "QA Agent",
    ownedBy: ["QA Agent"],
    capabilities: ["browser smoke test", "interaction regression", "screenshot validation", "local app validation"],
    configSchema: ["playwright package/runtime"],
    moduleKeys: ["playwright"],
  },
  {
    id: "cloudflare_runtime",
    provider: "cloudflare/agents-sdk + wrangler + durable-objects + email-service",
    name: "Cloudflare Runtime",
    category: "deployment",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "CS Agent", "QA Agent"],
    capabilities: ["agents runtime", "workers deploy", "durable objects", "scheduled jobs", "email routing"],
    configSchema: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
    envKeys: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
  },
  {
    id: "courier_notifications",
    provider: "trycourier/courier-skills",
    name: "Multi-channel Notifications",
    category: "notifications",
    owner: "CS Agent",
    ownedBy: ["CS Agent"],
    capabilities: ["email notification", "sms notification", "push notification", "chat notification"],
    configSchema: ["COURIER_AUTH_TOKEN or existing notification webhook"],
    envKeysAny: ["COURIER_AUTH_TOKEN"],
    profileReady: (profile) => Boolean(profile.notifications?.enabled && profile.notifications?.webhookUrl),
  },
  {
    id: "sentry_observability",
    provider: "getsentry/sentry-workflow",
    name: "Production Error Monitoring",
    category: "observability",
    owner: "QA Agent",
    ownedBy: ["QA Agent", "CS Agent"],
    capabilities: ["error monitoring", "bug report鍥炴祦", "AI call monitoring", "release issue detection"],
    configSchema: ["SENTRY_AUTH_TOKEN", "SENTRY_ORG"],
    envKeys: ["SENTRY_AUTH_TOKEN", "SENTRY_ORG"],
  },
  {
    id: "remotion_video",
    provider: "remotion-dev/remotion",
    name: "Product Video Generator",
    category: "media",
    owner: "Code Agent",
    ownedBy: ["Design Agent", "Code Agent", "QA Agent"],
    capabilities: ["product explainer video", "delivery walkthrough video", "React video render"],
    configSchema: ["remotion package/runtime"],
    moduleKeys: ["remotion"],
  },
  {
    id: "typefully_social",
    provider: "typefully/typefully",
    name: "Social Publishing",
    category: "social",
    owner: "CS Agent",
    ownedBy: ["CS Agent"],
    capabilities: ["social post drafting", "publishing schedule", "multi-platform content queue"],
    configSchema: ["TYPEFULLY_API_KEY"],
    envKeys: ["TYPEFULLY_API_KEY"],
  },
  {
    id: "better_auth_identity",
    provider: "better-auth/*",
    name: "Identity and Organization Auth",
    category: "auth",
    owner: "Code Agent",
    ownedBy: ["Code Agent", "QA Agent"],
    capabilities: ["boss account", "organization workspace", "roles and permissions", "2FA"],
    configSchema: ["better-auth package/runtime or BETTER_AUTH_SECRET"],
    readyWhenAny: [
      { moduleKeysAny: ["better-auth"] },
      { envKeysAny: ["BETTER_AUTH_SECRET"] },
    ],
  },
];

function dynamicSkillCapabilityCatalog() {
  try {
    return [
      ...buildCatalogFromManifests({ rootDir: SKILL_MANIFESTS_DIR }),
      ...buildCatalogFromManifests({ rootDir: INSTALLED_SKILLS_DIR }),
    ];
  } catch (error) {
    console.warn("Skill manifest scan failed:", error.message);
    return [];
  }
}

function getSkillCapabilityCatalog() {
  const byId = new Map();
  for (const item of skillCapabilityCatalog) byId.set(item.id, item);
  for (const item of dynamicSkillCapabilityCatalog()) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()];
}

function getProfileIntegrationConfig(profile = {}, skillId = "") {
  const normalized = normalizeProfile(profile);
  return normalized.integrations?.[normalizeSkillId(skillId)] || {};
}

function hasAnyEnv(keys = []) {
  return keys.some((key) => Boolean(process.env[key]));
}

function hasAllEnv(keys = []) {
  return keys.every((key) => Boolean(process.env[key]));
}

function hasAnyModule(keys = []) {
  return keys.some((key) => nodeModuleAvailable(key));
}

function hasAllModules(keys = []) {
  return keys.every((key) => nodeModuleAvailable(key));
}

function profileIntegrationReady(config = {}, skillId = "") {
  if (config.enabled === false) return false;
  if (String(config.mode || "").toLowerCase() === "mock") return true;
  const hasSecret = Boolean(config.apiKey || config.accessToken || config.refreshToken || (config.clientId && config.clientSecret));
  switch (normalizeSkillId(skillId)) {
    case "google_workspace":
      return Boolean(
        config.accessToken
          || (config.refreshToken && config.clientId && config.clientSecret)
          || config.serviceAccountJson,
      );
    case "azure_document_intelligence":
      return Boolean(config.endpoint && (config.apiKey || config.accessToken));
    case "cloudflare_runtime":
      return Boolean((config.apiKey || config.accessToken) && (config.accountId || config.projectId));
    case "sentry_observability":
      return Boolean((config.apiKey || config.accessToken) && config.orgId);
    case "document_office":
    case "webapp_testing":
    case "remotion_video":
      return false;
    case "better_auth_identity":
      return Boolean(config.secret || config.apiKey || config.accessToken || config.clientSecret);
    default:
      return Boolean(hasSecret || config.endpoint);
  }
}

function skillReadinessOptionState(option = {}) {
  const missing = [];
  if (Array.isArray(option.envKeys) && option.envKeys.length && !hasAllEnv(option.envKeys)) {
    missing.push(...option.envKeys.filter((key) => !process.env[key]));
  }
  if (Array.isArray(option.envKeysAny) && option.envKeysAny.length && !hasAnyEnv(option.envKeysAny)) {
    missing.push(`one_of:${option.envKeysAny.join("|")}`);
  }
  if (Array.isArray(option.moduleKeys) && option.moduleKeys.length && !hasAllModules(option.moduleKeys)) {
    missing.push(...option.moduleKeys.filter((key) => !nodeModuleAvailable(key)).map((key) => `module:${key}`));
  }
  if (Array.isArray(option.moduleKeysAny) && option.moduleKeysAny.length && !hasAnyModule(option.moduleKeysAny)) {
    missing.push(`one_of_module:${option.moduleKeysAny.join("|")}`);
  }
  return { ready: missing.length === 0, missing };
}

function skillProductionReadiness(skill = {}, data = {}) {
  const profile = normalizeProfile(data.profile || {});
  const integration = getProfileIntegrationConfig(profile, skill.id);
  const missing = [];
  if (integration.enabled === false) return { ready: false, missing: ["disabled"] };
  if (skill.profileReady?.(profile, data)) return { ready: true, missing };
  if (skill.requiresConfig === false) return { ready: true, missing };
  if (skill.builtIn) {
    const modules = skill.localModules || [];
    const moduleMissing = modules.filter((name) => !nodeModuleAvailable(name));
    return { ready: moduleMissing.length === 0, missing: moduleMissing.map((name) => `module:${name}`) };
  }
  if (profileIntegrationReady(integration, skill.id)) return { ready: true, missing };
  if (Array.isArray(skill.readyWhenAny) && skill.readyWhenAny.length) {
    const states = skill.readyWhenAny.map(skillReadinessOptionState);
    if (states.some((state) => state.ready)) return { ready: true, missing };
    return {
      ready: false,
      missing: states.flatMap((state) => state.missing).filter(Boolean),
    };
  }
  if (Array.isArray(skill.envKeys) && skill.envKeys.length && !hasAllEnv(skill.envKeys)) {
    missing.push(...skill.envKeys.filter((key) => !process.env[key]));
  }
  if (Array.isArray(skill.envKeysAny) && skill.envKeysAny.length && !hasAnyEnv(skill.envKeysAny)) {
    missing.push(`one_of:${skill.envKeysAny.join("|")}`);
  }
  if (Array.isArray(skill.alternativeEnvAny) && skill.alternativeEnvAny.length && !hasAnyEnv(skill.alternativeEnvAny)) {
    missing.push(`one_of:${skill.alternativeEnvAny.join("|")}`);
  }
  if (Array.isArray(skill.moduleKeys) && skill.moduleKeys.length && !hasAllModules(skill.moduleKeys)) {
    missing.push(...skill.moduleKeys.filter((key) => !nodeModuleAvailable(key)).map((key) => `module:${key}`));
  }
  if (Array.isArray(skill.moduleKeysAny) && skill.moduleKeysAny.length && !hasAnyModule(skill.moduleKeysAny)) {
    missing.push(`one_of_module:${skill.moduleKeysAny.join("|")}`);
  }
  return { ready: missing.length === 0, missing };
}

function buildSkillCapabilityRegistry(data = {}) {
  const planId = data.accountControl?.subscription?.plan || data.hybrid?.subscription?.plan || process.env.APP_SUBSCRIPTION_PLAN || "pro";
  const entitlements = getPlanEntitlements(planId);
  return getSkillCapabilityCatalog().map((skill) => {
    const readiness = skillProductionReadiness(skill, data);
    const profile = normalizeProfile(data.profile || {});
    const integration = getProfileIntegrationConfig(profile, skill.id);
    const enabled = integration.enabled !== false;
    const minPlan = entitlements.skillRequirements[skill.id] || "pro";
    const allowedByPlan = entitlements.allowedSkills.includes(skill.id);
    return {
      id: skill.id,
      name: skill.name,
      provider: skill.provider,
      category: skill.category,
      owner: skill.owner,
      ownedBy: skill.ownedBy || [skill.owner].filter(Boolean),
      capabilities: skill.capabilities || [],
      configSchema: skill.configSchema || [],
      enabled,
      disabled: !enabled,
      minPlan,
      currentPlan: entitlements.plan,
      allowedByPlan,
      planStatus: allowedByPlan ? "included" : "upgrade_required",
      status: readiness.ready ? "ready" : "needs_config",
      configured: readiness.ready,
      missingConfig: readiness.missing,
      mockStatus: "ready",
      adapterModes: skill.adapterModes || ["mock", "real"],
      interface: ["testConnection", "execute", "validate"],
      actions: {
        testConnection: `/api/skills/${skill.id}/test`,
        execute: `/api/skills/${skill.id}/execute`,
        validate: `/api/skills/${skill.id}/validate`,
        configure: `/api/skills/${skill.id}/config`,
      },
      inputSchema: skill.inputSchema || {},
      outputSchema: skill.outputSchema || {},
      deliverableTypes: skill.deliverableTypes || [],
      sourceDir: skill.sourceDir || "",
      manifestPath: skill.manifestPath || "",
      isManifestSkill: Boolean(skill.isManifestSkill),
      riskLevel: skill.riskLevel || "",
      nextAction: readiness.ready ? "ready_to_use" : "connect_or_authorize",
    };
  });
}

function buildSkillCapabilitiesForModel(data = {}) {
  return buildSkillCapabilityRegistry(data).map((item) => ({
    id: item.id,
    provider: item.provider,
    category: item.category,
    owner: item.owner,
    status: item.status,
    enabled: item.enabled,
    disabled: item.disabled,
    minPlan: item.minPlan,
    currentPlan: item.currentPlan,
    allowedByPlan: item.allowedByPlan,
    planStatus: item.planStatus,
    missingConfig: item.missingConfig,
    capabilities: item.capabilities,
  }));
}

function ownerSkillConfigLabel(value = "") {
  const text = String(value || "").toLowerCase();
  if (!text) return "";
  if (text.includes("disabled")) return "閲嶆柊鍚敤杩欎釜鑳藉姏";
  if (text.includes("google")) return "杩炴帴 Google Workspace 鎺堟潈";
  if (text.includes("azure")) return "杩炴帴浼佷笟鏂囨。瑙ｆ瀽鏈嶅姟";
  if (text.includes("firecrawl")) return "杩炴帴缃戦〉閲囬泦鏈嶅姟";
  if (text.includes("cloudflare")) return "閰嶇疆鍏綉鍙戝竷璐﹀彿";
  if (text.includes("courier")) return "杩炴帴閫氱煡娓犻亾";
  if (text.includes("sentry")) return "杩炴帴閿欒鐩戞帶璐﹀彿";
  if (text.includes("typefully")) return "杩炴帴绀惧獟鍙戝竷璐﹀彿";
  if (text.includes("composio")) return "杩炴帴澶栭儴搴旂敤涓績";
  if (text.includes("better_auth") || text.includes("auth")) return "閰嶇疆浼佷笟璐﹀彿鏉冮檺";
  if (text.includes("playwright")) return "瀹夎椤甸潰楠屾敹杩愯鐜";
  if (text.includes("remotion")) return "瀹夎瑙嗛鐢熸垚杩愯鐜";
  if (text.includes("module:") || text.includes("one_of_module")) return "瀹夎鏈湴杩愯鑳藉姏";
  if (text.includes("account")) return "濉啓璐﹀彿淇℃伅";
  if (text.includes("endpoint")) return "濉啓鏈嶅姟鍦板潃";
  if (text.includes("token") || text.includes("key") || text.includes("secret")) return "琛ュ厖鎺堟潈鍑瘉";
  return "琛ュ厖杩炴帴閰嶇疆";
}

function compactSkillCapabilityForClient(item = {}) {
  const enabled = item.enabled !== false;
  const ready = enabled && item.status === "ready";
  const ownerNextSteps = [...new Set((item.missingConfig || []).map(ownerSkillConfigLabel).filter(Boolean))].slice(0, 2);
  const allowedByPlan = item.allowedByPlan !== false;
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    enabled,
    disabled: !enabled,
    minPlan: item.minPlan || "pro",
    currentPlan: item.currentPlan || "",
    allowedByPlan,
    planStatus: item.planStatus || (allowedByPlan ? "included" : "upgrade_required"),
    status: !enabled ? "disabled" : !allowedByPlan ? "plan_required" : ready ? "ready" : "needs_config",
    configured: ready && allowedByPlan,
    capabilities: (item.capabilities || []).slice(0, 4),
    ownerStatusLabel: !enabled ? "Disabled" : ready ? "Connected" : "Needs authorization",
    ownerNextStep: ready ? "CEO can call this capability directly." : `Next step: ${ownerNextSteps.join(" / ") || "complete authorization"}`,
    ownerVisibleSummary: skillOwnerSummaryForClient(item),
  };
}

function skillOwnerSummaryForClient(item = {}) {
  const summaries = {
    composio_external_apps: "杩炴帴澶栭儴涓氬姟绯荤粺锛屽苟璁?CEO 璋冪敤瀹冧滑瀹屾垚鍔ㄤ綔銆?",
    google_workspace: "鎺ュ叆閭欢銆佺綉鐩樸€佽〃鏍笺€佹棩鍘嗗拰鍦ㄧ嚎鏂囨。銆?",
    document_office: "澶勭悊 PDF銆乄ord銆丒xcel銆丳PT銆佺鍚嶃€佹按鍗板拰鎬荤粨銆?",
    azure_document_intelligence: "瑙ｆ瀽澶嶆潅鏂囨。銆佹壂鎻忎欢銆佽〃鏍煎拰寮曠敤鏉ユ簮銆?",
    firecrawl_web_access: "閲囬泦缃戦〉鍐呭骞剁洃鎺у叕寮€椤甸潰鍙樺寲銆?",
    webapp_testing: "鑷姩鎵撳紑椤甸潰锛屽畬鎴愬皬绋嬪簭鍜岀綉椤甸獙鏀躲€?",
    cloudflare_runtime: "鐢熸垚鍏綉鍙戝竷鍜岄暱鏈熷畾鏃惰繍琛屾柟妗堛€?",
    courier_notifications: "鎶婃姤鍛婇€氳繃閭欢銆佺煭淇℃垨鏈哄櫒浜哄彂缁欒礋璐ｄ汉銆?",
    sentry_observability: "鍙戠幇绾夸笂閿欒锛屽苟鍥炴祦缁?QA 鍜屽鏈嶈窡杩涖€?",
    remotion_video: "鐢熸垚浜у搧瀹ｄ紶鎴栦氦浠樿鏄庤棰戙€?",
    typefully_social: "鐢熸垚绀惧獟鍐呭骞跺畨鎺掑彂甯冩椂闂淬€?",
    better_auth_identity: "绠＄悊鑰佹澘璐﹀彿銆佷紒涓氱┖闂淬€佹潈闄愬拰浜屾楠岃瘉銆?",
  };
  return summaries[item.id] || (item.capabilities || []).slice(0, 2).join(" / ") || "CEO 鍙皟鐢ㄧ殑浼佷笟鑳藉姏銆?";
}

function buildSkillCapabilitiesForClient(data = {}) {
  return buildSkillCapabilityRegistry(data).map(compactSkillCapabilityForClient);
}

function getSkillCapabilityById(data = {}, skillId = "") {
  const normalizedId = normalizeSkillId(skillId);
  return buildSkillCapabilityRegistry(data).find((item) => item.id === normalizedId) || null;
}

function skillIdFromConfigKey(configKey = "") {
  const key = normalizeSkillId(configKey);
  if (/composio|external_app|third_party/.test(key)) return "composio_external_apps";
  if (/google|gmail|gdrive|drive|gws|workspace|calendar|gdocs|docs|sheets/.test(key)) return "google_workspace";
  if (/azure|document_intelligence|form_recognizer|ocr|hybrid_search|vector_search/.test(key)) return "azure_document_intelligence";
  if (/web_research|browser_search|web_search|online_research|source_discovery|source_citation|current_info|current_information|lookup|url_fetch|read_url|webpage_read/.test(key)) return "web_research";
  if (/firecrawl|crawl|scrape|web_access|page_change|website_monitor/.test(key)) return "firecrawl_web_access";
  if (/playwright|webapp_testing|browser_test|qa_browser/.test(key)) return "webapp_testing";
  if (/cloudflare|worker|wrangler|durable|public_deployment/.test(key)) return "cloudflare_runtime";
  if (/courier|notification|push|sms|chat_notify/.test(key)) return "courier_notifications";
  if (/sentry|observability|error_monitor|bug_monitor/.test(key)) return "sentry_observability";
  if (/remotion|video/.test(key)) return "remotion_video";
  if (/image_generation|prompt_to_image|visual_asset|raster_image|cartoon_icon|illustration|icon|png|jpg|jpeg|svg/.test(key)) return "image_generation";
  if (/typefully|social|publish/.test(key)) return "typefully_social";
  if (/better_auth|auth|identity|2fa|permission|organization/.test(key)) return "better_auth_identity";
  if (/document|pdf|docx|xlsx|pptx|office/.test(key)) return "document_office";
  return "";
}

function skillIdsFromMissionPlan(plan = {}) {
  const ids = new Set();
  normalizeList(plan.requiredCapabilities || plan.required_capabilities || plan.capabilities || []).forEach((item) => {
    const direct = normalizeSkillId(item);
    const mapped = skillIdFromConfigKey(direct);
    ids.add(mapped || direct);
  });
  const requiredPermissions = Array.isArray(plan.requiredPermissions)
    ? plan.requiredPermissions
    : Array.isArray(plan.required_permissions)
      ? plan.required_permissions
      : [];
  requiredPermissions.forEach((item) => {
    const direct = normalizeSkillId(item?.capabilityId || item?.capability_id || item?.skillId || item?.skill_id || "better_auth_identity");
    const mapped = skillIdFromConfigKey(direct);
    ids.add(mapped || direct);
  });
  normalizeList(plan.blockingConfig).forEach((item) => {
    const mapped = skillIdFromConfigKey(item);
    if (mapped) ids.add(mapped);
  });
  for (const deliverable of plan.deliverables || []) {
    const source = normalizeSkillId(deliverable.sourceType || "");
    const channel = normalizeSkillId(deliverable.channel || "");
    const type = normalizeSkillId(deliverable.type || "");
    const outputFormat = normalizeSkillId(deliverable.outputFormat || "");
    const hasRecipient = String(deliverable.recipient || "").trim().length > 0;
    const mappedFromStructure = [
      source,
      type,
      outputFormat,
    ].map(skillIdFromConfigKey).filter(Boolean);
    mappedFromStructure.forEach((item) => ids.add(item));
    if (["gmail", "google_workspace", "google_sheets", "google_docs", "google_drive"].includes(source)) ids.add("google_workspace");
    if (["web", "url", "website", "research", "browser", "search"].includes(source)) ids.add("web_research");
    if (["crawl", "scrape", "web_access"].includes(source)) ids.add("firecrawl_web_access");
    if (["notification", "push", "sms", "chat"].includes(channel) || ["notification", "notification_plan"].includes(type)) ids.add("courier_notifications");
    if (channel === "public" || ["deployment", "deployment_plan", "worker", "public_url"].includes(type) || ["deployment_plan", "public_url"].includes(outputFormat)) ids.add("cloudflare_runtime");
    if (
      hasRecipient
      && (channel === "public" || ["public_url", "web_app"].includes(type) || ["public_url", "web_app"].includes(outputFormat))
      && missionPlanDeliverableFamilyFromType(type) === "app"
    ) {
      ids.add("courier_notifications");
    }
    if (["video", "mp4", "product_video"].includes(type) || ["mp4", "video"].includes(outputFormat)) ids.add("remotion_video");
    if (
      ["image", "visual_asset", "icon", "illustration", "png", "jpg", "jpeg", "svg"].includes(type)
      || ["image", "visual_asset", "icon", "png", "jpg", "jpeg", "svg"].includes(outputFormat)
    ) ids.add("image_generation");
    if (["social_post", "social_plan", "post_schedule"].includes(type) || ["social_plan"].includes(outputFormat)) ids.add("typefully_social");
    if (
      ["web_research", "research_brief", "source_list", "citation_report", "current_info"].includes(type)
      || ["web_research", "research_brief", "source_list", "citation_report"].includes(outputFormat)
    ) ids.add("web_research");
    if (["error_monitor", "bug_monitor", "observability", "sentry_issue"].includes(type) || ["sentry", "observability", "error_monitor"].includes(source)) ids.add("sentry_observability");
    if (["ocr", "layout", "document_intelligence", "hybrid_search", "vector_search"].includes(type) || ["azure_document_intelligence", "doc_ai", "ocr"].includes(source)) ids.add("azure_document_intelligence");
    if (["pdf", "markdown", "document", "docx", "xlsx", "pptx"].includes(type)) ids.add("document_office");
  }
  const hasQaTask = (plan.tasks || []).some((task) => normalizeDispatchStage(task.stageKey || task.worker || task.agent) === "qa");
  const hasWebAppDeliverable = (plan.deliverables || []).some((deliverable) => (
    missionPlanDeliverableFamilyFromType(deliverable.type) === "app"
    || ["web_app", "miniapp", "灏忕▼搴?", "缃戦〉搴旂敤"].includes(normalizeSkillId(deliverable.outputFormat || ""))
  ));
  if (hasQaTask && hasWebAppDeliverable) ids.add("webapp_testing");
  return [...ids].filter(Boolean);
}

function skillRealPreflightKind(capability = {}) {
  const localRuntimeSkills = new Set(["document_office", "webapp_testing", "remotion_video", "better_auth_identity"]);
  return localRuntimeSkills.has(capability.id) ? "local_runtime" : "configuration";
}

function buildRealSkillPreflightEvidence(capability = {}) {
  return {
    requiredConfig: (capability.configSchema || []).map((item) => String(item || "").trim()).filter(Boolean),
    missingConfig: capability.missingConfig || [],
  };
}

function buildRealSkillPreflightOutput(capability = {}) {
  const preflightType = skillRealPreflightKind(capability);
  const isLocalRuntime = preflightType === "local_runtime";
  return {
    adapterMode: "real",
    provider: capability.provider,
    preflightType,
    verifiedScope: isLocalRuntime ? "local_runtime_available" : "configuration_present_only",
    runtimeVerified: isLocalRuntime,
    connectionVerified: false,
    externalProviderContacted: false,
    requiresLiveAction: !isLocalRuntime,
    safeToExecute: capability.status === "ready",
    message: isLocalRuntime
      ? `${capability.name} local runtime is available.`
      : `${capability.name} configuration is complete. Provider responses are verified when the adapter executes a concrete action.`,
    capabilities: capability.capabilities,
    evidence: buildRealSkillPreflightEvidence(capability),
    nextVerification: isLocalRuntime
      ? "Run a concrete local adapter action with task input."
      : "Run a concrete real adapter action to verify provider response; this preflight does not contact the provider.",
  };
}

function buildBlockedRealSkillPreflightOutput(capability = {}) {
  const preflightType = skillRealPreflightKind(capability);
  const isLocalRuntime = preflightType === "local_runtime";
  return {
    adapterMode: "real",
    provider: capability.provider,
    preflightType,
    verifiedScope: "missing_configuration",
    runtimeVerified: false,
    connectionVerified: false,
    externalProviderContacted: false,
    requiresLiveAction: !isLocalRuntime,
    safeToExecute: false,
    missingConfig: capability.missingConfig || [],
    nextAction: capability.nextAction,
    evidence: buildRealSkillPreflightEvidence(capability),
    message: `${capability.name} is not ready. Complete authorization or local runtime setup before real execution.`,
  };
}

async function testSkillCapability(data = {}, skillId = "", options = {}) {
  const capability = getSkillCapabilityById(data, skillId);
  if (!capability) {
    const error = new Error("Skill capability not found");
    error.statusCode = 404;
    error.code = "SKILL_NOT_FOUND";
    throw error;
  }
  const mode = String(options.mode || "mock").toLowerCase() === "real" ? "real" : "mock";
  const startedAt = now();
  const run = normalizeToolRun({
    tool: `skill:${capability.id}:test`,
    status: "running",
    input: { skillId: capability.id, mode },
    createdAt: startedAt,
  });
  if (mode === "mock") {
    run.status = "completed";
    run.output = {
      adapterMode: "mock",
      message: `${capability.name} mock adapter is available.`,
      capabilities: capability.capabilities,
    };
  } else if (capability.status === "ready") {
    run.status = "completed";
    run.output = buildRealSkillPreflightOutput(capability, options);
  } else {
    run.status = "blocked";
    run.error = `Missing configuration: ${capability.missingConfig.join(", ") || "authorization"}`;
    run.output = buildBlockedRealSkillPreflightOutput(capability);
  }
  run.updatedAt = now();
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(run);
  return { capability, toolRun: run };
}

function buildMockSkillExecutionOutput(capability = {}, input = {}) {
  const base = {
    adapterMode: "mock",
    result: "mock_execution_completed",
    skillId: capability.id,
    provider: capability.provider,
  };
  switch (capability.id) {
    case "composio_external_apps":
      return {
        ...base,
        ownerVisibleSummary: "External app action was planned and executed in mock mode.",
        appAction: {
          app: input.app || "crm",
          action: input.action || "create_follow_up_task",
          status: "completed",
          recordId: "mock_composio_task_001",
        },
      };
    case "google_workspace":
      return {
        ...base,
        ownerVisibleSummary: "Gmail, Drive, Sheets, Calendar, and Docs mock operations completed.",
        gmail: {
          read: [
            {
              id: "mock_email_001",
              from: "customer@example.com",
              subject: "Customer complaint about delivery delay",
              attachments: [{ id: "mock_attachment_001", name: "complaint.pdf", type: "application/pdf" }],
            },
          ],
          sent: {
            id: "mock_sent_001",
            to: input.to || "customer@example.com",
            subject: input.subject || "Follow-up from AI CEO",
            status: "sent",
          },
        },
        drive: { files: [{ id: "mock_drive_doc_001", name: "Daily complaint report.md" }] },
        sheets: { updatedRange: "WatchReport!A1:E6", rowsWritten: 5 },
        calendar: { eventId: "mock_calendar_001", title: "Review customer complaints" },
        docs: { documentId: "mock_google_doc_001", title: "Customer complaint summary" },
      };
    case "document_office":
      return {
        ...base,
        ownerVisibleSummary: "Document mock pipeline parsed Office files, preserved references, and produced a Markdown deliverable.",
        documents: [
          { type: "pdf", pages: 3, chunks: 6, citations: ["p1", "p2"], ocrFallback: false },
          { type: "docx", paragraphs: 12, tables: 1, citations: ["heading:Pricing"] },
          { type: "xlsx", sheets: 2, rows: 24, citations: ["Sheet1!A1:D8"] },
          { type: "pptx", slides: 5, citations: ["slide:3"] },
        ],
        deliverable: {
          type: input.outputFormat || "markdown",
          title: input.title || "Document intelligence summary",
          preview: "Key clauses, prices, risks, and citations are available for CEO review.",
        },
      };
    case "azure_document_intelligence":
      return {
        ...base,
        ownerVisibleSummary: "Enterprise document AI mock extracted OCR text, layout tables, and hybrid-search references.",
        layout: {
          pages: 4,
          tables: [{ id: "table_1", rows: 6, columns: 4, page: 2 }],
          figures: [{ id: "figure_1", page: 3 }],
        },
        search: {
          indexName: "mock-documents",
          retrieval: [
            { chunkId: "chunk_price_001", score: 0.92, citation: "page 2 table 1" },
          ],
          reranked: true,
        },
      };
    case "firecrawl_web_access":
      return {
        ...base,
        ownerVisibleSummary: "Web page mock scrape and change detection completed.",
        scrape: {
          url: input.url || "https://example.com/pricing",
          title: "Mock pricing page",
          markdown: "# Pricing\nStarter: 199\nPro: 599",
        },
        changeDetection: {
          changed: true,
          changes: [{ field: "Pro price", before: "499", after: "599", severity: "medium" }],
        },
      };
    case "web_research":
      const mockResearchPlan = buildRuntimeWebResearchPlan({
        capability: input.capability || input.requiredCapability || "web_research",
        missionPlan: input.missionPlan || input.plan || {},
        query: input.query || input.search || "AI-native SMB delivery workbench",
        urls: input.urls || [],
        limit: input.limit || 5,
        intent: input.intent || "mock_web_research",
      });
      return {
        ...base,
        ownerVisibleSummary: "Web research mock found traceable sources and readable page excerpts.",
        researchPlan: mockResearchPlan,
        research: {
          query: mockResearchPlan.queries[0] || "AI-native SMB delivery workbench",
          sources: [
            {
              title: "Mock source: AI-native delivery workflow",
              url: "https://example.com/ai-native-delivery",
              snippet: "Founders can delegate research, build, QA, and delivery tasks to specialized agents.",
            },
            {
              title: "Mock source: Hybrid desktop runtime",
              url: "https://example.com/hybrid-runtime",
              snippet: "Sensitive files stay local while the cloud handles account, billing, and model gateway.",
            },
          ],
          citations: [
            "https://example.com/ai-native-delivery",
            "https://example.com/hybrid-runtime",
          ],
          status: "completed",
        },
      };
    case "webapp_testing":
      return {
        ...base,
        ownerVisibleSummary: "Web app QA mock opened the local app, interacted with it, and passed assertions.",
        qa: {
          browser: "playwright-mock",
          assertions: [
            { name: "app opens", status: "passed" },
            { name: "primary action works", status: "passed" },
            { name: "no console error", status: "passed" },
          ],
          screenshot: "mock-screenshot.png",
        },
      };
    case "cloudflare_runtime":
      return {
        ...base,
        ownerVisibleSummary: "Cloudflare mock generated a deployment and scheduled-job plan.",
        deployment: {
          workerName: input.workerName || "ai-delivery-worker",
          publicUrl: "https://mock-worker.example.workers.dev",
          durableObjects: ["MissionState", "WatchScheduler"],
          schedules: ["0 8 * * *"],
          emailRouting: true,
        },
      };
    case "courier_notifications":
      return {
        ...base,
        ownerVisibleSummary: "Courier mock produced a multi-channel notification send plan with fallback.",
        notification: {
          channels: input.channels || ["email", "sms", "chat"],
          primary: "email",
          fallback: ["chat", "sms"],
          status: "queued",
          messageId: "mock_courier_001",
        },
      };
    case "sentry_observability":
      return {
        ...base,
        ownerVisibleSummary: "Sentry mock converted a production error into QA/CS follow-up work.",
        issue: {
          id: "SENTRY-MOCK-001",
          title: "Checkout page TypeError",
          severity: "high",
          assignedTo: ["QA Agent", "CS Agent"],
          regressionCandidate: true,
        },
      };
    case "remotion_video":
      {
        const requestedDurationSeconds = resolveExpectedVideoDurationSeconds({}, {}, input);
        return {
          ...base,
          ownerVisibleSummary: "Remotion mock generated a product video render task and artifact record.",
          video: {
            composition: input.composition || "ProductExplainer",
            durationSeconds: requestedDurationSeconds,
            requestedDurationSeconds,
            fps: Number(input.fps || 24),
            durationInFrames: Number(input.durationInFrames || 0) || Number(input.fps || 24) * requestedDurationSeconds,
            format: "mp4",
            artifactPath: "/outputs/mock-product-video.mp4",
            status: "rendered",
          },
        };
      }
    case "image_generation":
      return {
        ...base,
        ownerVisibleSummary: "Image generation mock produced a visual asset artifact record.",
        image: {
          prompt: input.prompt || input.description || input.title || "Friendly visual asset",
          width: Number(input.width || 1024),
          height: Number(input.height || 1024),
          format: normalizeSkillId(input.format || input.outputFormat || "png") || "png",
          artifactPath: "/outputs/mock-image-generation.png",
          status: "generated",
        },
        deliverable: {
          type: "image",
          outputFormat: normalizeSkillId(input.format || input.outputFormat || "png") || "png",
        },
      };
    case "typefully_social":
      return {
        ...base,
        ownerVisibleSummary: "Typefully mock drafted and scheduled social posts.",
        social: {
          posts: [
            { platform: "x", text: "AI delivery workbench turns founder commands into executed missions.", scheduledAt: "2026-06-22T09:00:00.000Z" },
            { platform: "linkedin", text: "A practical AI-native team for SMB delivery.", scheduledAt: "2026-06-22T09:30:00.000Z" },
          ],
          status: "scheduled",
        },
      };
    case "better_auth_identity":
      return {
        ...base,
        ownerVisibleSummary: "Better Auth mock created an organization workspace, roles, and 2FA policy.",
        auth: {
          organizationId: "mock_org_001",
          users: [{ email: input.email || "boss@example.com", role: "owner" }],
          roles: ["owner", "operator", "viewer"],
          twoFactorRequired: true,
        },
      };
    default:
      return {
        ...base,
        ownerVisibleSummary: `${capability.name} mock execution completed without external network.`,
      };
  }
}

function getSkillIntegrationForExecution(data = {}, skillId = "") {
  const profile = normalizeProfile(data.profile || {});
  const integration = getProfileIntegrationConfig(profile, skillId);
  if (normalizeSkillId(skillId) === "courier_notifications" && profile.notifications?.webhookUrl) {
    return {
      ...integration,
      enabled: integration.enabled !== false && profile.notifications.enabled !== false,
      webhookUrl: integration.webhookUrl || profile.notifications.webhookUrl,
      defaultRecipient: integration.defaultRecipient || profile.notifications.defaultRecipient,
      provider: integration.provider || profile.notifications.provider,
    };
  }
  return integration;
}

function skillEnvConfig(skillId = "") {
  const env = process.env;
  switch (normalizeSkillId(skillId)) {
    case "composio_external_apps":
      return { apiKey: env.COMPOSIO_API_KEY || "" };
    case "google_workspace":
      return {
        clientId: env.GOOGLE_CLIENT_ID || "",
        clientSecret: env.GOOGLE_CLIENT_SECRET || "",
        refreshToken: env.GOOGLE_REFRESH_TOKEN || "",
        serviceAccountJson: env.GOOGLE_SERVICE_ACCOUNT_JSON || "",
      };
    case "azure_document_intelligence":
      return {
        endpoint: env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT || "",
        apiKey: env.AZURE_DOCUMENT_INTELLIGENCE_KEY || "",
        searchEndpoint: env.AZURE_SEARCH_ENDPOINT || "",
        searchKey: env.AZURE_SEARCH_KEY || "",
      };
    case "firecrawl_web_access":
      return { apiKey: env.FIRECRAWL_API_KEY || "" };
    case "web_research":
      return {
        braveApiKey: env.BRAVE_SEARCH_API_KEY || "",
        bingApiKey: env.BING_SEARCH_API_KEY || "",
        tavilyApiKey: env.TAVILY_API_KEY || "",
        serperApiKey: env.SERPER_API_KEY || "",
        apiKey: env.BRAVE_SEARCH_API_KEY || env.BING_SEARCH_API_KEY || env.TAVILY_API_KEY || env.SERPER_API_KEY || "",
      };
    case "cloudflare_runtime":
      return { apiKey: env.CLOUDFLARE_API_TOKEN || "", accountId: env.CLOUDFLARE_ACCOUNT_ID || "" };
    case "courier_notifications":
      return { apiKey: env.COURIER_AUTH_TOKEN || "" };
    case "sentry_observability":
      return { apiKey: env.SENTRY_AUTH_TOKEN || "", orgId: env.SENTRY_ORG || "" };
    case "typefully_social":
      return { apiKey: env.TYPEFULLY_API_KEY || "" };
    case "better_auth_identity":
      return { secret: env.BETTER_AUTH_SECRET || "" };
    default:
      return {};
  }
}

function skillExecutionConfig(data = {}, skillId = "") {
  const integration = getSkillIntegrationForExecution(data, skillId);
  const env = skillEnvConfig(skillId);
  return {
    ...env,
    ...Object.fromEntries(Object.entries(integration || {}).filter(([, value]) => value !== "" && value !== undefined && value !== null)),
    endpoint: integration.endpoint || env.endpoint || "",
    apiKey: integration.apiKey || integration.accessToken || env.apiKey || env.accessToken || "",
    accessToken: integration.accessToken || env.accessToken || "",
    refreshToken: integration.refreshToken || env.refreshToken || "",
    clientId: integration.clientId || env.clientId || "",
    clientSecret: integration.clientSecret || env.clientSecret || "",
    serviceAccountJson: integration.serviceAccountJson || env.serviceAccountJson || "",
    delegatedUser: integration.delegatedUser || env.delegatedUser || "",
    accountId: integration.accountId || integration.projectId || env.accountId || "",
    orgId: integration.orgId || env.orgId || "",
  };
}

function createSkillAdapterError(message, code = "REAL_ADAPTER_BLOCKED", output = {}) {
  const error = new Error(message);
  error.code = code;
  error.output = {
    adapterMode: "real",
    code,
    ...output,
  };
  return error;
}

function requireSkillInput(value, message, code = "REAL_ADAPTER_INPUT_REQUIRED") {
  if (value !== undefined && value !== null && String(value).trim() !== "") return String(value).trim();
  throw createSkillAdapterError(message, code);
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!response.ok) {
      const error = createSkillAdapterError(
        `Provider request failed with HTTP ${response.status}`,
        "REAL_ADAPTER_HTTP_FAILED",
        { statusCode: response.status, response: typeof body === "string" ? body.slice(0, 500) : body },
      );
      throw error;
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchWithMetaTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    const headers = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    if (!response.ok) {
      const error = createSkillAdapterError(
        `Provider request failed with HTTP ${response.status}`,
        "REAL_ADAPTER_HTTP_FAILED",
        { statusCode: response.status, response: typeof body === "string" ? body.slice(0, 500) : body },
      );
      throw error;
    }
    return {
      statusCode: response.status,
      headers,
      body,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function base64UrlJson(value) {
  return Buffer.from(JSON.stringify(value), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function parseGoogleServiceAccountConfig(raw = "") {
  const value = String(raw || "").trim();
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    throw createSkillAdapterError(
      "Google Workspace service account config must be valid JSON.",
      "REAL_ADAPTER_CONFIG_REQUIRED",
      { missingConfig: ["GOOGLE_SERVICE_ACCOUNT_JSON"] },
    );
  }
}

async function resolveGoogleWorkspaceAccessToken(config = {}) {
  if (config.accessToken) return config.accessToken;
  if (config.refreshToken) {
    const clientId = requireSkillInput(config.clientId, "Google Workspace refresh-token flow needs GOOGLE_CLIENT_ID.", "REAL_ADAPTER_CONFIG_REQUIRED");
    const clientSecret = requireSkillInput(config.clientSecret, "Google Workspace refresh-token flow needs GOOGLE_CLIENT_SECRET.", "REAL_ADAPTER_CONFIG_REQUIRED");
    const token = await fetchJsonWithTimeout("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    return requireSkillInput(token?.access_token, "Google OAuth refresh response did not include access_token.", "REAL_ADAPTER_HTTP_FAILED");
  }
  if (config.serviceAccountJson) {
    const serviceAccount = parseGoogleServiceAccountConfig(config.serviceAccountJson);
    const clientEmail = requireSkillInput(serviceAccount?.client_email, "Google service account JSON needs client_email.", "REAL_ADAPTER_CONFIG_REQUIRED");
    const privateKey = requireSkillInput(serviceAccount?.private_key, "Google service account JSON needs private_key.", "REAL_ADAPTER_CONFIG_REQUIRED").replace(/\\n/g, "\n");
    const tokenUri = serviceAccount.token_uri || "https://oauth2.googleapis.com/token";
    const iat = Math.floor(Date.now() / 1000);
    const claims = {
      iss: clientEmail,
      scope: config.scope || [
        "https://www.googleapis.com/auth/gmail.modify",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/calendar",
        "https://www.googleapis.com/auth/documents",
      ].join(" "),
      aud: tokenUri,
      iat,
      exp: iat + 3600,
      ...(config.delegatedUser ? { sub: config.delegatedUser } : {}),
    };
    const signingInput = `${base64UrlJson({ alg: "RS256", typ: "JWT" })}.${base64UrlJson(claims)}`;
    const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), privateKey)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const token = await fetchJsonWithTimeout(tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${signingInput}.${signature}`,
      }).toString(),
    });
    return requireSkillInput(token?.access_token, "Google service account response did not include access_token.", "REAL_ADAPTER_HTTP_FAILED");
  }
  throw createSkillAdapterError(
    "Google Workspace real adapter needs accessToken, refreshToken + client id/secret, or serviceAccountJson.",
    "REAL_ADAPTER_CONFIG_REQUIRED",
    { missingConfig: ["google_workspace_oauth"] },
  );
}

function normalizePlaywrightSteps(input = {}) {
  const steps = Array.isArray(input.steps) ? input.steps : Array.isArray(input.interactions) ? input.interactions : [];
  return steps
    .map((step) => ({
      action: String(step?.action || "").trim().toLowerCase(),
      selector: String(step?.selector || "").trim(),
      value: step?.value === undefined || step?.value === null ? "" : String(step.value),
    }))
    .filter((step) => step.action && step.selector);
}

function normalizePlaywrightAssertions(input = {}) {
  const assertions = [];
  const raw = Array.isArray(input.assertions) ? input.assertions : [];
  for (const item of raw) {
    if (typeof item === "string") {
      assertions.push({ type: "text", value: item });
      continue;
    }
    assertions.push({
      type: String(item?.type || item?.kind || "text").trim().toLowerCase(),
      selector: String(item?.selector || "").trim(),
      value: item?.value === undefined || item?.value === null ? "" : String(item.value),
    });
  }
  for (const value of normalizeList(input.expectText || input.expectedText || input.textIncludes)) {
    assertions.push({ type: "text", value });
  }
  for (const selector of normalizeList(input.expectSelector || input.expectedSelector || input.selector)) {
    assertions.push({ type: "selector", selector });
  }
  if (input.titleIncludes || input.expectedTitle) {
    assertions.push({ type: "title", value: String(input.titleIncludes || input.expectedTitle) });
  }
  return assertions.filter((item) => item.value || item.selector);
}

function playwrightAssertionPassed(assertion = {}, pageSnapshot = {}) {
  const type = String(assertion.type || "text").toLowerCase();
  if (type === "selector") return Boolean(pageSnapshot.selectors?.[assertion.selector]);
  if (type === "title") return String(pageSnapshot.title || "").includes(assertion.value);
  if (type === "url") return String(pageSnapshot.url || "").includes(assertion.value);
  return String(pageSnapshot.bodyText || "").includes(assertion.value);
}

async function runPlaywrightRealQa(input = {}, url = "") {
  let playwright;
  try {
    playwright = require("playwright");
  } catch {
    throw createSkillAdapterError("Playwright package is not installed; install it before real browser QA.", "REAL_ADAPTER_RUNTIME_MISSING", { module: "playwright" });
  }
  const timeoutMs = Math.max(3000, Math.min(60000, Number(input.timeoutMs || 15000)));
  const assertions = normalizePlaywrightAssertions(input);
  const steps = normalizePlaywrightSteps(input);
  let browser;
  try {
    browser = await playwright.chromium.launch({ headless: input.headless !== false });
    const page = await browser.newPage({
      viewport: {
        width: Number(input.width || 1280),
        height: Number(input.height || 720),
      },
    });
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForLoadState("networkidle", { timeout: Math.min(timeoutMs, 5000) }).catch(() => {});
    for (const step of steps) {
      if (step.action === "click") await page.locator(step.selector).click({ timeout: timeoutMs });
      else if (step.action === "fill") await page.locator(step.selector).fill(step.value, { timeout: timeoutMs });
      else if (step.action === "press") await page.locator(step.selector).press(step.value || "Enter", { timeout: timeoutMs });
      else if (step.action === "select") await page.locator(step.selector).selectOption(step.value, { timeout: timeoutMs });
      else {
        throw createSkillAdapterError(`Unsupported Playwright interaction: ${step.action}`, "REAL_ADAPTER_INPUT_REQUIRED", { action: step.action });
      }
    }
    const selectorStates = {};
    for (const assertion of assertions.filter((item) => item.selector)) {
      selectorStates[assertion.selector] = await page.locator(assertion.selector).first().isVisible({ timeout: 3000 }).catch(() => false);
    }
    const pageSnapshot = {
      url: page.url(),
      title: await page.title(),
      bodyText: await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""),
      selectors: selectorStates,
    };
    const results = assertions.length
      ? assertions.map((assertion) => ({
          ...assertion,
          status: playwrightAssertionPassed(assertion, pageSnapshot) ? "passed" : "failed",
        }))
      : [{ type: "page_load", status: "passed", value: pageSnapshot.title || pageSnapshot.url }];
    const failed = results.filter((item) => item.status !== "passed");
    if (failed.length) {
      throw createSkillAdapterError("Playwright QA assertions failed.", "REAL_ADAPTER_ASSERTION_FAILED", {
        assertions: results,
        page: {
          url: pageSnapshot.url,
          title: pageSnapshot.title,
          textPreview: pageSnapshot.bodyText.slice(0, 500),
          httpStatus: response?.status?.() || 0,
        },
      });
    }
    return {
      url: pageSnapshot.url,
      title: pageSnapshot.title,
      httpStatus: response?.status?.() || 0,
      assertions: results,
      steps: steps.map((step) => ({ action: step.action, selector: step.selector })),
      textPreview: pageSnapshot.bodyText.slice(0, 500),
    };
  } catch (error) {
    if (error.output) throw error;
    throw createSkillAdapterError(error.message || "Playwright browser QA failed.", "REAL_ADAPTER_BROWSER_FAILED", { url });
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

function remotionSafeId(value = "") {
  const text = String(value || "ProductVideo").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return text || "ProductVideo";
}

function extractRequestedDurationSecondsFromText(value = "") {
  const text = String(value || "").trim();
  if (!text) return 0;
  if (/鍗奬s*鍒?閽焲閻??|half\s+a?\s*minute/i.test(text)) return 30;
  const minuteMatch = text.match(/(\d+(?:\.\d+)?")\s*(鍒嗛挓|鍒嗛悩|鍒哱b|minutes?|mins?")/i);
  if (minuteMatch) return Math.round(Number(minuteMatch[1]) * 60);
  const secondMatch = text.match(/(\d+(?:\.\d+)?")\s*(绉掗挓|绉掗悩|绉抾seconds?|secs?|\bs\b)/i);
  if (secondMatch) return Math.round(Number(secondMatch[1]));
  return 0;
}

function clampVideoDurationSeconds(value, fallback = 30) {
  const parsed = Number(value || 0);
  const seconds = Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  return Math.max(3, Math.min(120, Math.round(seconds)));
}

function missionPlanVideoDurationSearchText(mission = {}, plan = {}, options = {}) {
  return [
    options.prompt,
    mission.followUps?.[0]?.prompt,
    mission.founderInput,
    mission.goal,
    mission.title,
    plan.missionTitle,
    plan.missionType,
    plan.understanding,
    plan.ceoReply,
    ...(plan.deliverables || []).flatMap((item) => [
      item.title,
      item.ownerVisibleResult,
      item.outputFormat,
      item.type,
      item.sourceType,
    ]),
    ...(plan.tasks || []).flatMap((task) => [
      task.goal,
      task.expectedOutput,
      ...(task.acceptanceCriteria || []),
    ]),
  ].filter(Boolean).join("\n");
}

function resolveExpectedVideoDurationSeconds(mission = {}, plan = getMissionPlanForExecution(mission), options = {}) {
  const explicit = [
    mission.delivery?.videoRequestedDurationSeconds,
    mission.codeArtifact?.video?.requestedDurationSeconds,
    options.durationSeconds,
    options.requestedDurationSeconds,
  ].map(Number).find((value) => Number.isFinite(value) && value > 0);
  if (explicit) return clampVideoDurationSeconds(explicit);
  const fromText = extractRequestedDurationSecondsFromText(missionPlanVideoDurationSearchText(mission, plan || {}, options));
  return clampVideoDurationSeconds(fromText || 30);
}

function remotionDurationOptions(input = {}) {
  const fps = Math.max(12, Math.min(60, Number(input.fps || 24)));
  const requestedSeconds = clampVideoDurationSeconds(
    input.durationSeconds
      || input.requestedDurationSeconds
      || input.video?.requestedDurationSeconds
      || extractRequestedDurationSecondsFromText([
        input.prompt,
        input.missionTitle,
        input.title,
        input.subtitle,
        input.description,
        input.ownerVisibleSummary,
        ...(input.deliverables || []).flatMap((item) => [item.title, item.ownerVisibleResult, item.outputFormat]),
        ...(input.tasks || []).flatMap((task) => [task.goal, task.expectedOutput, ...(task.acceptanceCriteria || [])]),
      ].filter(Boolean).join("\n"))
      || 30,
  );
  const explicitFrames = Number(input.durationInFrames || input.frames || 0);
  const durationInFrames = Math.max(8, Math.min(7200, Number.isFinite(explicitFrames) && explicitFrames > 0 ? explicitFrames : fps * requestedSeconds));
  return {
    fps,
    requestedDurationSeconds: requestedSeconds,
    durationInFrames,
    durationSeconds: Math.round((durationInFrames / fps) * 100) / 100,
  };
}

function videoTextLooksLikeRawPrompt(value = "") {
  const text = String(value || "").trim();
  if (!text) return false;
  if (text.length > 34) return true;
  return /鐢熸垚|杈撳嚭|MP4|mp4|绉抾mission_|涔嬪墠|鍩轰簬|瑕佹眰|鏀惧埌浜や粯浜х墿|閲嶆柊娓叉煋|duration|follow/i.test(text);
}

function safeVideoCopy(value = "", fallback = "", max = 42) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || videoTextLooksLikeRawPrompt(text)) return fallback;
  return text.slice(0, max);
}

function resolveProductVideoStoryboard(input = {}) {
  const searchText = [
    input.currentRequest,
    input.prompt,
    input.missionTitle,
    input.title,
    input.subtitle,
    input.description,
    input.ownerVisibleSummary,
    ...(input.tasks || []).flatMap((task) => [task.goal, task.expectedOutput]),
  ].filter(Boolean).join("\n");
  const subject = extractVideoSubject(input);
  const requestText = [input.currentRequest, input.prompt, subject, searchText].filter(Boolean).join("\n");
  const isPhoneVideo = /iphone|apple\s*(phone|iphone)?|smartphone|mobile/i.test(requestText);
  const isWorkbenchVideo = /lamboo|AI\s*Native|CEO|Mission Desk|workbench|workflow|agent/i.test(requestText);
  const fallbackTitle = isPhoneVideo ? "iPhone" : isWorkbenchVideo ? "lamboo" : subject || "Product video";
  const title = safeVideoDisplayCopy(subject || input.productName || input.title || input.missionTitle, fallbackTitle, 28);
  const subtitle = safeVideoDisplayCopy(
    input.subtitle || input.description || input.ownerVisibleSummary,
    isPhoneVideo
      ? "Design, camera, performance, and ecosystem in one product story."
      : isWorkbenchVideo
        ? "Give the CEO one goal; agents plan, execute, verify, and deliver."
        : `${title} value, use cases, proof, and call to action.`,
    56,
  );
  const scenes = isPhoneVideo
    ? buildPhoneVideoScenes(title)
    : isWorkbenchVideo
      ? buildWorkbenchVideoScenes()
      : buildGenericProductVideoScenes(title);
  return { title, subtitle, scenes };
}

function parseChineseIntegerDuration(value = "") {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return 0;
  if (text === "half") return 0.5;
  const asciiNumber = text.replace(/[０-９]/g, (char) => String(char.charCodeAt(0) - 65248));
  const numeric = Number(asciiNumber);
  if (Number.isFinite(numeric)) return numeric;
  const digits = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  const normalized = text.replace(/兩/g, "两").replace(/○/g, "〇");
  if (Object.prototype.hasOwnProperty.call(digits, normalized)) return digits[normalized];
  const hundredParts = normalized.split("百");
  if (hundredParts.length === 2) {
    const hundreds = hundredParts[0] ? parseChineseIntegerDuration(hundredParts[0]) : 1;
    const remainder = hundredParts[1] ? parseChineseIntegerDuration(hundredParts[1]) : 0;
    return hundreds * 100 + remainder;
  }
  const tenParts = normalized.split("十");
  if (tenParts.length === 2) {
    const tens = tenParts[0] ? parseChineseIntegerDuration(tenParts[0]) : 1;
    const ones = tenParts[1] ? parseChineseIntegerDuration(tenParts[1]) : 0;
    return tens * 10 + ones;
  }
  return 0;
}

function extractRequestedDurationSecondsFromText(value = "") {
  const text = String(value || "").replace(/[，。！？；、]/g, " ").trim();
  if (!text) return 0;
  if (/半\s*(分钟|分)|half\s+a?\s*minute/i.test(text)) return 30;
  const durationToken = "([0-9０-９]+(?:\\.[0-9]+)?|[零〇○一二两兩三四五六七八九十百]+|half)";
  const minuteMatch = text.match(new RegExp(`${durationToken}\\s*(分钟|分|minutes?|mins?)`, "i"));
  if (minuteMatch) return Math.round(parseChineseIntegerDuration(minuteMatch[1]) * 60);
  const secondMatch = text.match(new RegExp(`${durationToken}\\s*(秒钟|秒|seconds?|secs?|\\bs\\b)`, "i"));
  if (secondMatch) return Math.round(parseChineseIntegerDuration(secondMatch[1]));
  return 0;
}

function videoCommandTextLooksRaw(value = "") {
  const text = String(value || "").trim();
  if (!text) return false;
  if (text.length > 80) return true;
  return /generate|create|make|render|output|mp4|video|duration|follow|mission_/i.test(text);
}

function safeVideoDisplayCopy(value = "", fallback = "", max = 42) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || videoCommandTextLooksRaw(text)) return fallback;
  return text.slice(0, max);
}

function cleanupVideoSubject(value = "") {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\b(generate|create|make|render|output|export|video|mp4|product|promo|promotional|explainer|about|for)\b/ig, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(seconds?|secs?|minutes?|mins?)\b/ig, " ")
    .replace(/[,.!?()\[\]{}<>"']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractVideoSubject(input = {}) {
  const candidates = [
    input.videoSubject,
    input.productName,
    input.currentRequest,
    input.prompt,
    input.missionTitle,
    input.title,
    input.description,
    input.ownerVisibleSummary,
  ].filter(Boolean);
  for (const candidate of candidates) {
    const cleaned = cleanupVideoSubject(candidate);
    if (cleaned && !videoCommandTextLooksRaw(cleaned)) return cleaned.slice(0, 32);
    if (cleaned && cleaned.length <= 32) return cleaned;
  }
  return "";
}

function buildWorkbenchVideoScenes() {
  return [
    { kicker: "01 / Founder Command", title: "State the goal", body: "The owner describes the desired outcome in natural language. The CEO identifies context, constraints, and missing capabilities.", cards: ["Goal", "Context", "Capability gaps"], accent: "#2563eb" },
    { kicker: "02 / CEO Brain", title: "Mission Plan", body: "The CEO creates a structured plan with tasks, owners, acceptance criteria, deliverables, and blockers.", cards: ["Mission Plan", "Verifier", "Registry"], accent: "#7c3aed" },
    { kicker: "03 / Agents", title: "Specialists execute", body: "Design defines the experience, Code builds or installs skills, QA verifies real outputs, and Craft delivers the result.", cards: ["Design", "Code", "QA", "Craft"], accent: "#0891b2" },
    { kicker: "04 / Skills", title: "Capabilities grow", body: "When a capability is missing, the system installs or builds a skill, smoke tests it, and registers it for reuse.", cards: ["Discovery", "Install", "Smoke test", "Registry"], accent: "#16a34a" },
    { kicker: "05 / Delivery", title: "Verified artifacts", body: "Files, links, summaries, videos, and reports enter deliverables only after QA confirms they exist and open.", cards: ["Preview", "Download", "Trace", "Reuse"], accent: "#ea580c" },
    { kicker: "06 / Loop", title: "Long-running improvement", body: "Feedback returns to the CEO, which creates new missions and keeps the workflow aligned with the business.", cards: ["Monitor", "Alert", "Feedback"], accent: "#0f766e" },
  ];
}

function buildPhoneVideoScenes(subject = "iPhone") {
  return [
    { kicker: "01 / Hero", title: `${subject} at a glance`, body: "Open with a clean full-screen product moment that makes the device memorable.", cards: ["Premium body", "Immersive screen", "Signature design"], accent: "#2563eb" },
    { kicker: "02 / Design", title: "Thin, durable, comfortable", body: "Show materials, edges, screen brightness, and daily handling to make quality tangible.", cards: ["Precision", "Touch", "Display"], accent: "#7c3aed" },
    { kicker: "03 / Camera", title: "Capture cinematic moments", body: "Use portraits, low light, stabilization, and detail shots to explain camera value.", cards: ["Night", "Portrait", "Video"], accent: "#0891b2" },
    { kicker: "04 / Performance", title: "Fast all day", body: "Connect performance to games, work, navigation, and battery life.", cards: ["Chip", "System", "Battery"], accent: "#16a34a" },
    { kicker: "05 / Ecosystem", title: "Works with everything", body: "Show photos, files, earbuds, computers, and cloud sync working together.", cards: ["Continuity", "Privacy", "Sync"], accent: "#ea580c" },
    { kicker: "06 / CTA", title: "Choose your model", body: "Close with a clear action that tells viewers what to do next.", cards: ["Learn more", "Book demo", "Choose color"], accent: "#0f766e" },
  ];
}

function buildGenericProductVideoScenes(subject = "Product") {
  return [
    { kicker: "01 / Problem", title: `Why ${subject} matters`, body: `Start with the user problem so viewers know why ${subject} is needed.`, cards: ["Scenario", "Pain point", "Relevance"], accent: "#2563eb" },
    { kicker: "02 / Value", title: `${subject} core value`, body: "Explain the most important benefit with minimal noise and a visible result.", cards: ["Efficiency", "Experience", "Outcome"], accent: "#7c3aed" },
    { kicker: "03 / Demo", title: "Show the flow", body: "Use input, process, and output beats to make the product credible.", cards: ["Input", "Process", "Output"], accent: "#0891b2" },
    { kicker: "04 / Proof", title: "Make it verifiable", body: "Show data, examples, comparison, or deliverables so the video is more than a slogan.", cards: ["Metric", "Case", "Feedback"], accent: "#16a34a" },
    { kicker: "05 / Scene", title: "Fit daily work", body: `Show how ${subject} fits existing work, team collaboration, or customer touchpoints.`, cards: ["Daily use", "Teamwork", "Improvement"], accent: "#ea580c" },
    { kicker: "06 / CTA", title: "Start now", body: "End with a clear next action for trial, demo, or purchase.", cards: ["Book demo", "Try now", "Get plan"], accent: "#0f766e" },
  ];
}

function cleanupMissionVideoSubject(value = "") {
  return cleanupVideoSubject(value);
}

function compactVideoCopy(value = "", fallback = "", max = 72) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const cleaned = cleanupMissionVideoSubject(text);
  const finalText = cleaned || text || fallback;
  return String(finalText || fallback || "").slice(0, max);
}

function normalizeRenderableVideoScene(raw = {}, index = 0, subject = "Product video") {
  const visualTypes = ["hero", "product_showcase", "feature_cards", "timeline", "proof", "cta"];
  const visualType = visualTypes.includes(String(raw.visualType || raw.visual_type || "").trim())
    ? String(raw.visualType || raw.visual_type).trim()
    : visualTypes[index % visualTypes.length];
  const palette = ["#2563eb", "#7c3aed", "#0891b2", "#16a34a", "#ea580c", "#0f766e"];
  const cards = normalizeList(raw.cards || raw.keyPoints || raw.key_points || raw.bullets)
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, 5);
  return {
    kicker: compactVideoCopy(raw.kicker, `${String(index + 1).padStart(2, "0")} / Story`, 28),
    title: compactVideoCopy(raw.title, index === 0 ? subject : `Scene ${index + 1}`, 34),
    body: compactVideoCopy(raw.body || raw.description, `${subject} key message`, 130),
    cards: cards.length ? cards : ["Outcome", "Flow", "Proof"],
    visualType,
    motion: compactVideoCopy(raw.motion, "clean motion", 80),
    imagePrompt: compactVideoCopy(raw.imagePrompt || raw.image_prompt, "", 120),
    accent: /^#[0-9a-f]{6}$/i.test(String(raw.accent || "")) ? String(raw.accent) : palette[index % palette.length],
  };
}

function fallbackVideoScenesFromPlan(input = {}, subject = "Product video") {
  const taskGoals = normalizeList((input.tasks || []).map((task) => task.goal || task.expectedOutput).filter(Boolean)).slice(0, 5);
  const deliverableGoals = normalizeList((input.deliverables || []).map((item) => item.ownerVisibleResult || item.title || item.type).filter(Boolean)).slice(0, 5);
  const bullets = normalizeList(input.bullets || input.mustInclude || []).slice(0, 5);
  const seed = bullets.length ? bullets : taskGoals.length ? taskGoals : deliverableGoals.length ? deliverableGoals : ["Problem", "Solution", "Result"];
  return [
    {
      kicker: "01 / Opening",
      title: subject,
      body: input.subtitle || input.description || input.ownerVisibleSummary || input.understanding || `${subject} in one clear product story.`,
      cards: seed.slice(0, 3),
      visualType: "hero",
      motion: "fast opening reveal",
    },
    {
      kicker: "02 / Value",
      title: "Core value",
      body: taskGoals[0] || deliverableGoals[0] || "Show the main outcome the viewer should remember.",
      cards: seed.slice(0, 4),
      visualType: "product_showcase",
      motion: "product card lift",
    },
    {
      kicker: "03 / Flow",
      title: "How it works",
      body: taskGoals.slice(0, 3).join(" / ") || "Show the input, processing flow, and final output.",
      cards: taskGoals.slice(0, 4).length ? taskGoals.slice(0, 4) : ["Input", "Process", "Output"],
      visualType: "timeline",
      motion: "left to right sequence",
    },
    {
      kicker: "04 / Proof",
      title: "Why it is credible",
      body: deliverableGoals[0] || "Use concrete deliverables and validation points instead of slogans.",
      cards: deliverableGoals.slice(0, 4).length ? deliverableGoals.slice(0, 4) : ["Deliverable", "Validation", "Result"],
      visualType: "proof",
      motion: "metric cards rise",
    },
    {
      kicker: "05 / Action",
      title: "Next step",
      body: "Close with a clear action and a memorable result.",
      cards: ["Try it", "Share it", "Use it"],
      visualType: "cta",
      motion: "final call to action",
    },
  ];
}

function resolveProductVideoStoryboard(input = {}) {
  const brief = normalizeMissionPlanVideoBrief(input.videoBrief || input.video_brief || input.storyboardBrief || {});
  const rawStoryboard = brief.storyboard.length
    ? brief.storyboard
    : Array.isArray(input.storyboard)
      ? input.storyboard
      : [];
  const subject = compactVideoCopy(
    brief.subject || input.videoSubject || input.productName || extractVideoSubject(input) || input.missionTitle || input.title,
    "Product video",
    34,
  );
  const title = subject || "Product video";
  const subtitle = compactVideoCopy(
    brief.audience || brief.style || input.subtitle || input.description || input.ownerVisibleSummary || input.understanding,
    `${title} product story`,
    82,
  );
  const scenes = (rawStoryboard.length ? rawStoryboard : fallbackVideoScenesFromPlan(input, title))
    .map((scene, index) => normalizeRenderableVideoScene(scene, index, title))
    .slice(0, 8);
  return {
    title,
    subtitle,
    audience: brief.audience || "",
    style: brief.style || "",
    tone: brief.tone || "",
    mustInclude: brief.mustInclude || [],
    mustNotInclude: brief.mustNotInclude || [],
    scenes: scenes.length ? scenes : fallbackVideoScenesFromPlan(input, title).map((scene, index) => normalizeRenderableVideoScene(scene, index, title)),
  };
}

function buildRemotionEntrySource(input = {}) {
  const compositionId = remotionSafeId(input.composition || "ProductDemo");
  const width = Math.max(320, Math.min(1920, Number(input.width || 1280)));
  const height = Math.max(180, Math.min(1080, Number(input.height || 720)));
  const { fps, durationInFrames, durationSeconds, requestedDurationSeconds } = remotionDurationOptions(input);
  const storyboard = resolveProductVideoStoryboard(input);
  const data = { ...storyboard, compositionId, width, height, fps, durationInFrames, durationSeconds, requestedDurationSeconds };
  return `import React from "react";
import {AbsoluteFill, Composition, interpolate, registerRoot, useCurrentFrame} from "remotion";

const data = ${JSON.stringify(data)};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const sceneFrames = Math.max(1, Math.floor(data.durationInFrames / data.scenes.length));

const Pill = ({children, color, delay, frame}) => {
  const opacity = interpolate(frame, [delay, delay + 12], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const y = interpolate(frame, [delay, delay + 12], [18, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  return React.createElement("div", {
    style: {
      opacity,
      transform: "translateY(" + y + "px)",
      border: "1px solid rgba(148, 163, 184, 0.28)",
      background: "#ffffff",
      borderRadius: 999,
      padding: "12px 18px",
      color: "#172033",
      fontSize: 24,
      fontWeight: 700,
      boxShadow: "0 14px 28px rgba(15, 23, 42, 0.08)",
      borderLeft: "6px solid " + color
    }
  }, children);
};

const VisualPanel = ({scene, frame, sceneProgress, cardLift}) => {
  const type = scene.visualType || "feature_cards";
  const cards = scene.cards || [];
  const orb = (size, left, top, opacity) => React.createElement("div", {
    style: {
      position: "absolute",
      width: size,
      height: size,
      left,
      top,
      borderRadius: 999,
      background: scene.accent,
      opacity,
      filter: "blur(0.2px)",
      transform: "scale(" + (0.82 + sceneProgress * 0.28) + ")"
    }
  });
  if (type === "timeline") {
    return React.createElement("div", {style: {position: "relative", width: 540, minHeight: 360, padding: 28, borderRadius: 30, background: "#fff", border: "1px solid #dbe5f3", boxShadow: "0 30px 70px rgba(15,23,42,0.12)", transform: "translateY(" + cardLift + "px)"}},
      React.createElement("div", {style: {position: "absolute", left: 52, top: 70, bottom: 54, width: 4, borderRadius: 999, background: "#dbeafe"}}),
      ...cards.slice(0, 4).map((item, index) => React.createElement("div", {key: item, style: {position: "relative", display: "grid", gridTemplateColumns: "42px 1fr", gap: 16, alignItems: "center", marginBottom: 24, opacity: Math.min(1, Math.max(0.25, sceneProgress * 2 - index * 0.18))}},
        React.createElement("div", {style: {width: 34, height: 34, borderRadius: 14, background: scene.accent, color: "#fff", display: "grid", placeItems: "center", fontWeight: 900, fontSize: 16}}, index + 1),
        React.createElement("div", {style: {padding: "14px 16px", borderRadius: 18, background: "#f8fbff", border: "1px solid #e2e8f0", fontSize: 20, fontWeight: 850, color: "#172033"}}, item)
      ))
    );
  }
  if (type === "proof") {
    return React.createElement("div", {style: {position: "relative", width: 540, minHeight: 360, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18}},
      ...cards.slice(0, 4).map((item, index) => React.createElement("div", {key: item, style: {borderRadius: 26, background: "#fff", border: "1px solid #dbe5f3", padding: 22, boxShadow: "0 24px 52px rgba(15,23,42,0.10)", transform: "translateY(" + (Math.sin((frame + index * 9) / 12) * 5) + "px)"}},
        React.createElement("div", {style: {fontSize: 42, fontWeight: 950, color: scene.accent, lineHeight: 1}}, String(index + 1).padStart(2, "0")),
        React.createElement("div", {style: {height: 4, borderRadius: 999, background: scene.accent, opacity: 0.35, margin: "18px 0"}}),
        React.createElement("div", {style: {fontSize: 21, lineHeight: 1.35, fontWeight: 850, color: "#172033"}}, item)
      ))
    );
  }
  if (type === "cta") {
    return React.createElement("div", {style: {position: "relative", width: 540, minHeight: 360, borderRadius: 34, overflow: "hidden", background: "linear-gradient(135deg, #0f172a, #1d4ed8)", color: "#fff", boxShadow: "0 34px 80px rgba(37,99,235,0.24)", padding: 34, transform: "translateY(" + cardLift + "px)"}},
      orb(180, 340, 20, 0.22),
      orb(120, 40, 230, 0.16),
      React.createElement("div", {style: {position: "relative", fontSize: 18, opacity: 0.72, fontWeight: 800, marginBottom: 18}}, scene.motion || "Next step"),
      React.createElement("div", {style: {position: "relative", fontSize: 42, lineHeight: 1.12, fontWeight: 950, maxWidth: 430}}, scene.title),
      React.createElement("div", {style: {position: "absolute", left: 34, right: 34, bottom: 34, display: "grid", gap: 12}},
        ...cards.slice(0, 3).map((item) => React.createElement("div", {key: item, style: {padding: "15px 18px", borderRadius: 18, background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.22)", fontSize: 20, fontWeight: 850}}, item))
      )
    );
  }
  if (type === "hero" || type === "product_showcase") {
    return React.createElement("div", {style: {position: "relative", width: 540, minHeight: 360, borderRadius: 34, background: "linear-gradient(145deg, #ffffff, #edf4ff)", border: "1px solid #dbe5f3", boxShadow: "0 34px 80px rgba(15,23,42,0.13)", overflow: "hidden", transform: "translateY(" + cardLift + "px)"}},
      React.createElement("div", {style: {position: "absolute", inset: 28, borderRadius: 30, border: "2px solid " + scene.accent, opacity: 0.16}}),
      orb(210, 310, 42, 0.16),
      orb(150, 40, 210, 0.12),
      React.createElement("div", {style: {position: "absolute", left: 54, top: 58, width: 210, height: 210, borderRadius: 36, background: scene.accent, boxShadow: "0 26px 60px rgba(37,99,235,0.22)", transform: "rotate(" + (-8 + sceneProgress * 16) + "deg)"}}),
      React.createElement("div", {style: {position: "absolute", right: 46, top: 76, width: 220, display: "grid", gap: 14}},
        ...cards.slice(0, 3).map((item, index) => React.createElement("div", {key: item, style: {padding: "15px 18px", borderRadius: 18, background: "#fff", border: "1px solid #e2e8f0", boxShadow: "0 16px 32px rgba(15,23,42,0.08)", fontSize: 19, fontWeight: 850, color: "#172033", transform: "translateX(" + (Math.sin((frame + index * 6) / 13) * 4) + "px)"}}, item))
      )
    );
  }
  return React.createElement("div", {style: {position: "relative", width: 540, minHeight: 360, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16}},
    ...cards.slice(0, 4).map((item, index) => React.createElement("div", {key: item, style: {minHeight: 150, borderRadius: 24, padding: 22, background: "#ffffff", border: "1px solid #e2e8f0", boxShadow: "0 20px 42px rgba(15,23,42,0.09)", transform: "translateY(" + (Math.sin((frame + index * 8) / 12) * 5) + "px)"}},
      React.createElement("div", {style: {width: 28, height: 28, borderRadius: 10, background: scene.accent, marginBottom: 16}}),
      React.createElement("div", {style: {fontSize: 21, fontWeight: 900, color: "#172033", lineHeight: 1.28}}, item)
    ))
  );
};

const ProductVideo = () => {
  const frame = useCurrentFrame();
  const sceneIndex = clamp(Math.floor(frame / sceneFrames), 0, data.scenes.length - 1);
  const scene = data.scenes[sceneIndex];
  const localFrame = frame - sceneIndex * sceneFrames;
  const sceneProgress = clamp(localFrame / sceneFrames, 0, 1);
  const globalProgress = interpolate(frame, [0, data.durationInFrames - 1], [0, 100], {extrapolateRight: "clamp"});
  const fadeInEnd = Math.max(1, Math.min(14, Math.floor(sceneFrames * 0.22)));
  const fadeOutStart = Math.max(fadeInEnd + 1, sceneFrames - Math.max(1, Math.min(16, Math.floor(sceneFrames * 0.22))));
  const fadeIn = sceneFrames < 8 ? 1 : interpolate(localFrame, [0, fadeInEnd], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const fadeOut = sceneFrames < 8 || fadeOutStart >= sceneFrames - 1 ? 1 : interpolate(localFrame, [fadeOutStart, sceneFrames - 1], [1, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const fade = Math.min(fadeIn, fadeOut);
  const titleY = interpolate(localFrame, [0, 18], [26, 0], {extrapolateRight: "clamp"});
  const pulseX = interpolate(sceneProgress, [0, 1], [0, 640], {extrapolateRight: "clamp"});
  const cardLift = Math.sin(frame / 10) * 4;
  return React.createElement(AbsoluteFill, {
    style: {
      backgroundColor: "#f6f8fc",
      backgroundImage: "linear-gradient(rgba(37,99,235,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(37,99,235,0.06) 1px, transparent 1px)",
      backgroundSize: "32px 32px",
      color: "#0f172a",
      fontFamily: "Microsoft YaHei, PingFang SC, Noto Sans SC, Arial, sans-serif",
      letterSpacing: 0,
      overflow: "hidden"
    }
  },
    React.createElement("div", {style: {position: "absolute", inset: 0, background: "linear-gradient(120deg, rgba(255,255,255,0.92), rgba(239,246,255,0.72) 55%, rgba(255,255,255,0.96))"}}),
    React.createElement("div", {style: {position: "absolute", left: 56, right: 56, top: 40, display: "flex", justifyContent: "space-between", alignItems: "center"}},
      React.createElement("div", {style: {display: "flex", alignItems: "center", gap: 14}},
        React.createElement("div", {style: {width: 42, height: 42, borderRadius: 14, background: "linear-gradient(135deg, #2563eb, #22c55e)", boxShadow: "0 14px 30px rgba(37,99,235,0.22)"}}),
        React.createElement("div", null,
          React.createElement("div", {style: {fontSize: 22, fontWeight: 900}}, data.title),
          React.createElement("div", {style: {fontSize: 14, color: "#667085", marginTop: 2}}, data.style || data.audience || "Product Video")
        )
      ),
      React.createElement("div", {style: {fontSize: 15, color: "#2563eb", fontWeight: 800}}, data.tone || data.style || "PRODUCT VIDEO")
    ),
    React.createElement("div", {style: {position: "absolute", left: 72, right: 72, top: 116, bottom: 64, display: "grid", gridTemplateColumns: "1.04fr 0.96fr", gap: 34, opacity: fade}},
      React.createElement("section", {style: {display: "flex", flexDirection: "column", justifyContent: "center", transform: "translateY(" + titleY + "px)"}},
        React.createElement("div", {style: {fontSize: 18, color: scene.accent, fontWeight: 900, marginBottom: 18}}, scene.kicker),
        React.createElement("h1", {style: {fontSize: 58, lineHeight: 1.08, margin: 0, letterSpacing: 0, maxWidth: 560}}, scene.title),
        React.createElement("p", {style: {fontSize: 24, lineHeight: 1.55, color: "#475569", marginTop: 22, marginBottom: 0, maxWidth: 650}}, scene.body),
        React.createElement("div", {style: {display: "flex", gap: 10, marginTop: 34, flexWrap: "wrap"}},
          ...scene.cards.map((item, index) => React.createElement(Pill, {key: item, color: scene.accent, delay: 16 + index * 6, frame: localFrame}, item))
        )
      ),
      React.createElement("section", {style: {position: "relative", display: "flex", alignItems: "center", justifyContent: "center"}},
        React.createElement(VisualPanel, {scene, frame, sceneProgress, cardLift})
      )
    ),
    React.createElement("div", {style: {position: "absolute", left: 72, right: 72, bottom: 34, display: "flex", alignItems: "center", gap: 16}},
      React.createElement("div", {style: {flex: 1, height: 6, borderRadius: 999, background: "#dbeafe"}},
        React.createElement("div", {style: {width: globalProgress + "%", height: "100%", borderRadius: 999, background: "#2563eb"}})
      ),
      React.createElement("div", {style: {fontSize: 16, color: "#64748b", minWidth: 90, textAlign: "right"}}, (sceneIndex + 1) + " / " + data.scenes.length)
    )
  );
};

const Root = () => React.createElement(Composition, {
  id: data.compositionId,
  component: ProductVideo,
  durationInFrames: data.durationInFrames,
  fps: data.fps,
  width: data.width,
  height: data.height
});

registerRoot(Root);
`;
}

function getLocalChromiumExecutablePath() {
  try {
    const playwright = require("playwright");
    const executablePath = playwright.chromium.executablePath();
    return executablePath && fs.existsSync(executablePath) ? executablePath : null;
  } catch {
    return null;
  }
}

async function renderRemotionVideoArtifact(input = {}) {
  if (!nodeModuleAvailable("remotion") || !nodeModuleAvailable("@remotion/renderer") || !nodeModuleAvailable("@remotion/bundler")) {
    throw createSkillAdapterError("Remotion renderer runtime is not installed.", "REAL_ADAPTER_RUNTIME_MISSING", {
      modules: ["remotion", "@remotion/renderer", "@remotion/bundler"],
    });
  }
  const { bundle } = require("@remotion/bundler");
  const { getCompositions, renderMedia } = require("@remotion/renderer");
  const runId = id("remotion");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "remotion", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const entryPoint = path.join(artifactDir, "entry.jsx");
  const outputLocation = path.join(artifactDir, `${remotionSafeId(input.outputName || input.title || "product-video")}.mp4`);
  fs.writeFileSync(entryPoint, buildRemotionEntrySource(input), "utf8");
  const browserExecutable = getLocalChromiumExecutablePath();
  const rendererOptions = browserExecutable ? { browserExecutable } : {};
  const serveUrl = await bundle({
    entryPoint,
    outDir: path.join(artifactDir, "bundle"),
    enableCaching: false,
    ignoreRegisterRootWarning: true,
  });
  const compositions = await getCompositions(serveUrl, { inputProps: {}, ...rendererOptions });
  const compositionId = remotionSafeId(input.composition || "ProductDemo");
  const composition = compositions.find((item) => item.id === compositionId) || compositions[0];
  if (!composition) {
    throw createSkillAdapterError("Remotion did not return a composition to render.", "REAL_ADAPTER_RUNTIME_MISSING", { compositionId });
  }
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    outputLocation,
    overwrite: true,
    inputProps: {},
    concurrency: 1,
    logLevel: "error",
    ...rendererOptions,
  });
  const stat = fs.statSync(outputLocation);
  return {
    runId,
    outputLocation,
    entryPoint,
    compositionId: composition.id,
    width: composition.width,
    height: composition.height,
    durationInFrames: composition.durationInFrames,
    fps: composition.fps,
    durationSeconds: Math.round((composition.durationInFrames / composition.fps) * 100) / 100,
    requestedDurationSeconds: remotionDurationOptions(input).requestedDurationSeconds,
    bytes: stat.size,
  };
}

function firstDeliverable(input = {}) {
  return Array.isArray(input.deliverables) ? input.deliverables[0] || {} : {};
}

function resolveDocumentOfficeAttachmentForInput(data = {}, input = {}) {
  const attachmentId = String(input.attachmentId || input.fileId || firstDeliverable(input).attachmentId || "").trim();
  if (attachmentId) {
    const attachment = (data.attachments || []).map(normalizeAttachment).find((item) => item.id === attachmentId);
    if (!attachment) {
      throw createSkillAdapterError(`Document Office real adapter cannot find attachment ${attachmentId}.`, "REAL_ADAPTER_INPUT_REQUIRED", {
        missingInput: "attachmentId",
        attachmentId,
      });
    }
    return attachment;
  }
  const filePath = String(input.filePath || input.path || firstDeliverable(input).filePath || "").trim();
  if (!filePath) {
    throw createSkillAdapterError("Document Office real adapter needs attachmentId or filePath for parse_document.", "REAL_ADAPTER_INPUT_REQUIRED", {
      missingInput: "attachmentId_or_filePath",
    });
  }
  const absolutePath = path.resolve(filePath);
  if (!fs.existsSync(absolutePath)) {
    throw createSkillAdapterError(`Document Office real adapter cannot read file: ${absolutePath}`, "REAL_ADAPTER_INPUT_REQUIRED", {
      missingInput: "existing_filePath",
      filePath: absolutePath,
    });
  }
  const stat = fs.statSync(absolutePath);
  return normalizeAttachment({
    id: input.attachmentId || id("file"),
    name: input.name || path.basename(absolutePath),
    type: input.mimeType || input.type || "application/octet-stream",
    size: stat.size,
    path: absolutePath,
    origin: input.origin || "skill",
    source: "document_office_real_adapter",
  });
}

function cloudflareWorkerName(input = {}) {
  return safeFileSlug(input.workerName || input.scriptName || firstDeliverable(input).title || "ai-delivery-worker")
    .replace(/_/g, "-")
    .slice(0, 54) || "ai-delivery-worker";
}

function buildCloudflareWorkerScript(input = {}) {
  const workerTitle = String(input.title || firstDeliverable(input).title || "AI Delivery Worker").replace(/\r?\n/g, " ").slice(0, 120);
  const ownerSummary = String(input.ownerVisibleSummary || input.summary || "Cloudflare worker for AI CEO delivery missions.").replace(/\r?\n/g, " ").slice(0, 240);
  return [
    "export class MissionState {",
    "  constructor(state, env) {",
    "    this.state = state;",
    "    this.env = env;",
    "  }",
    "  async fetch(request) {",
    "    const record = await this.state.storage.get('mission') || {};",
    "    return Response.json({ ok: true, state: record });",
    "  }",
    "}",
    "",
    "export default {",
    "  async fetch(request, env, ctx) {",
    "    const url = new URL(request.url);",
    "    if (url.pathname === '/health') {",
    "      return Response.json({ ok: true, service: 'ai-delivery-worker' });",
    "    }",
    "    if (url.pathname === '/mission') {",
    `      return Response.json({ title: ${JSON.stringify(workerTitle)}, summary: ${JSON.stringify(ownerSummary)} });`,
    "    }",
    "    return new Response('AI delivery worker is running.', { status: 200 });",
    "  },",
    "  async scheduled(event, env, ctx) {",
    "    const payload = { firedAt: new Date().toISOString(), cron: event.cron || '' };",
    "    if (env.NOTIFICATION_WEBHOOK) {",
    "      ctx.waitUntil(fetch(env.NOTIFICATION_WEBHOOK, {",
    "        method: 'POST',",
    "        headers: { 'content-type': 'application/json' },",
    "        body: JSON.stringify(payload),",
    "      }));",
    "    }",
    "  },",
    "  async email(message, env, ctx) {",
    "    const info = { from: message.from, to: message.to, receivedAt: new Date().toISOString() };",
    "    if (env.NOTIFICATION_WEBHOOK) {",
    "      ctx.waitUntil(fetch(env.NOTIFICATION_WEBHOOK, {",
    "        method: 'POST',",
    "        headers: { 'content-type': 'application/json' },",
    "        body: JSON.stringify({ type: 'email', ...info }),",
    "      }));",
    "    }",
    "  },",
    "};",
    "",
  ].join("\n");
}

function generateCloudflareDeploymentPlan(data = {}, config = {}, input = {}) {
  const workerName = cloudflareWorkerName(input);
  const runId = id("cloudflare");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "cloudflare", `${workerName}-${runId}`);
  fs.mkdirSync(artifactDir, { recursive: true });
  const cron = String(input.cron || input.schedule || firstDeliverable(input).cadence?.cron || "0 8 * * *").trim();
  const accountId = String(config.accountId || input.accountId || "").trim();
  const scriptPath = path.join(artifactDir, "worker.js");
  const wranglerPath = path.join(artifactDir, "wrangler.toml");
  const readmePath = path.join(artifactDir, "README.md");
  const planPath = path.join(artifactDir, "cloudflare-deployment-plan.json");
  const scriptContent = input.scriptContent ? String(input.scriptContent) : buildCloudflareWorkerScript(input);
  fs.writeFileSync(scriptPath, scriptContent, "utf8");
  fs.writeFileSync(wranglerPath, [
    `name = "${workerName}"`,
    `main = "worker.js"`,
    `compatibility_date = "2026-06-20"`,
    accountId ? `account_id = "${accountId}"` : "# account_id is required before deploy",
    "",
    "[triggers]",
    `crons = [${JSON.stringify(cron)}]`,
    "",
    "[[durable_objects.bindings]]",
    `name = "MISSION_STATE"`,
    `class_name = "MissionState"`,
    "",
    "[[migrations]]",
    `tag = "v1"`,
    `new_sqlite_classes = ["MissionState"]`,
    "",
    "[vars]",
    `NOTIFICATION_WEBHOOK = ""`,
    "",
  ].join("\n"), "utf8");
  const plan = {
    runId,
    workerName,
    artifactDir,
    files: {
      worker: scriptPath,
      wrangler: wranglerPath,
      readme: readmePath,
      manifest: planPath,
    },
    capabilities: {
      workersDeploy: true,
      durableObjects: ["MissionState"],
      scheduledJobs: [cron],
      emailWorkerHandler: true,
    },
    commands: [
      "npx wrangler deploy",
      "npx wrangler tail",
    ],
    missingConfig: [
      ...(config.apiKey ? [] : ["cloudflare.apiToken"]),
      ...(accountId ? [] : ["cloudflare.accountId"]),
    ],
  };
  fs.writeFileSync(readmePath, [
    `# ${workerName}`,
    "",
    "This package is generated by the Cloudflare runtime skill adapter.",
    "",
    "## Includes",
    "- Worker fetch endpoint",
    "- Scheduled job handler",
    "- Durable Object binding",
    "- Email worker handler",
    "",
    "## Deploy",
    "1. Confirm Cloudflare API token and account id are configured.",
    "2. Run `npx wrangler deploy` from this folder.",
    "3. Use `npx wrangler tail` for production logs.",
    "",
  ].join("\n"), "utf8");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return plan;
}

function firecrawlApiBase(config = {}) {
  const endpoint = String(config.endpoint || "https://api.firecrawl.dev/v1").replace(/\/+$/, "");
  return endpoint.replace(/\/(scrape|search|crawl|map|extract)$/i, "");
}

function hashContent(value = "") {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function compareFirecrawlSnapshots(input = {}) {
  const previous = String(input.previousMarkdown || input.previousContent || input.previousSnapshot || "");
  const current = String(input.currentMarkdown || input.currentContent || input.currentSnapshot || "");
  if (!previous || !current) {
    throw createSkillAdapterError("Firecrawl change detection needs previousMarkdown and currentMarkdown, or run scrape first.", "REAL_ADAPTER_INPUT_REQUIRED", {
      missingInput: "previousMarkdown_and_currentMarkdown",
    });
  }
  const beforeHash = hashContent(previous);
  const afterHash = hashContent(current);
  const beforeLines = new Set(previous.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  const afterLines = new Set(current.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  const added = [...afterLines].filter((line) => !beforeLines.has(line)).slice(0, 20);
  const removed = [...beforeLines].filter((line) => !afterLines.has(line)).slice(0, 20);
  return {
    changed: beforeHash !== afterHash,
    beforeHash,
    afterHash,
    added,
    removed,
    severity: added.length + removed.length > 8 ? "high" : beforeHash !== afterHash ? "normal" : "none",
  };
}

function generateFirecrawlInteractionPlan(input = {}) {
  const url = requireSkillInput(input.url || input.targetUrl || firstDeliverable(input).url, "Firecrawl interaction plan needs a target URL.");
  const runId = id("firecrawl");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "firecrawl", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const steps = Array.isArray(input.steps) && input.steps.length
    ? input.steps.map((step, index) => ({
      index: index + 1,
      action: String(step.action || "inspect"),
      selector: String(step.selector || ""),
      value: String(step.value || ""),
      note: String(step.note || ""),
    }))
    : [
      { index: 1, action: "open", selector: "", value: url, note: "Open the authorized page after owner login." },
      { index: 2, action: "wait", selector: "body", value: "", note: "Wait for dashboard content." },
      { index: 3, action: "extract", selector: input.selector || "body", value: "", note: "Extract visible business data for the watch mission." },
    ];
  const plan = {
    runId,
    url,
    artifactDir,
    mode: "authorized_page_semiautomation",
    requiresOwnerLogin: input.requiresOwnerLogin !== false,
    storageStatePath: input.storageStatePath || "",
    steps,
    outputs: ["markdown_snapshot", "html_snapshot", "signal_items"],
    warnings: [
      "Use only with owner-authorized accounts.",
      "Prefer official API or CSV export when available.",
      "Do not bypass access controls or platform terms.",
    ],
  };
  const planPath = path.join(artifactDir, "firecrawl-interaction-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function normalizeNotificationChannels(input = {}) {
  const raw = Array.isArray(input.channels)
    ? input.channels
    : String(input.channels || "").split(/[,/|]/);
  const channels = raw.map((item) => String(item || "").trim().toLowerCase()).filter(Boolean);
  const defaults = ["email", "chat", "sms", "push"];
  return [...new Set((channels.length ? channels : defaults).map((channel) => {
    if (/wecom|feishu|dingtalk|slack|discord|telegram|webhook/.test(channel)) return "chat";
    if (/mail|gmail/.test(channel)) return "email";
    if (/phone|text/.test(channel)) return "sms";
    return channel;
  }))];
}

function notificationRecipientForChannel(channel = "", input = {}, config = {}) {
  if (channel === "email") return input.to || input.email || input.recipient || firstDeliverable(input).recipient || config.defaultRecipient || "";
  if (channel === "sms") return input.phone || input.mobile || "";
  if (channel === "chat") return input.webhookUrl || config.webhookUrl || "";
  if (channel === "push") return input.pushToken || input.deviceToken || "";
  return input.recipient || config.defaultRecipient || "";
}

function buildCourierNotificationPlan(data = {}, config = {}, input = {}) {
  const runId = id("courier");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "courier", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const channels = normalizeNotificationChannels(input);
  const primary = String(input.primaryChannel || channels[0] || "email").toLowerCase();
  const message = {
    subject: String(input.subject || firstDeliverable(input).title || "AI CEO notification").slice(0, 160),
    body: String(input.body || input.message || input.ownerVisibleSummary || "Notification from AI CEO.").slice(0, 3000),
  };
  const channelPlan = channels.map((channel, index) => {
    const recipient = notificationRecipientForChannel(channel, input, config);
    const requiresCourier = channel !== "chat" || !config.webhookUrl;
    const configured = Boolean(recipient) && (!requiresCourier || Boolean(config.apiKey));
    const missing = [
      ...(recipient ? [] : [`${channel}.recipient`]),
      ...(requiresCourier && !config.apiKey ? ["courier.authToken"] : []),
    ];
    return {
      channel,
      order: channel === primary ? 0 : index + 1,
      role: channel === primary ? "primary" : "fallback",
      recipient: recipient ? "<configured>" : "",
      transport: channel === "chat" && config.webhookUrl ? "webhook" : "courier",
      configured,
      missing,
    };
  }).sort((left, right) => left.order - right.order);
  const plan = {
    runId,
    artifactDir,
    message,
    provider: config.provider || "courier",
    primaryChannel: primary,
    channels: channelPlan,
    fallback: channelPlan.filter((item) => item.role === "fallback").map((item) => item.channel),
    missingConfig: [...new Set(channelPlan.flatMap((item) => item.missing))],
    executionPolicy: {
      stopAfterFirstSuccess: input.stopAfterFirstSuccess !== false,
      retryCount: Number(input.retryCount || 1),
      recordDeliveryReceipt: true,
    },
  };
  const planPath = path.join(artifactDir, "courier-notification-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function normalizeSentryEvent(raw = {}, index = 0) {
  const title = String(raw.title || raw.message || raw.error || raw.culprit || `Production issue ${index + 1}`).trim();
  const count = Number(raw.count || raw.timesSeen || raw.eventCount || 1);
  const userCount = Number(raw.userCount || raw.users || raw.affectedUsers || 0);
  const level = String(raw.level || raw.severity || raw.priority || "").toLowerCase();
  const status = String(raw.status || "").toLowerCase();
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((item) => Array.isArray(item) ? `${item[0]}:${item[1]}` : String(item))
    : [];
  return {
    id: String(raw.id || raw.issueId || raw.eventId || `local_issue_${index + 1}`),
    title,
    project: String(raw.project || raw.projectSlug || raw.projectName || "unknown"),
    level,
    status,
    count,
    userCount,
    firstSeen: raw.firstSeen || raw.first_seen || "",
    lastSeen: raw.lastSeen || raw.last_seen || "",
    permalink: String(raw.permalink || raw.url || ""),
    culprit: String(raw.culprit || raw.transaction || raw.route || ""),
    tags,
    aiCall: Boolean(raw.aiCall || raw.llm || /openai|gemini|deepseek|llm|ai/i.test(`${title} ${tags.join(" ")}`)),
  };
}

function sentrySeverity(event = {}) {
  if (["fatal", "critical"].includes(event.level)) return "high";
  if (event.count >= 50 || event.userCount >= 10) return "high";
  if (["error"].includes(event.level) || event.count >= 5 || event.userCount >= 2) return "normal";
  return "low";
}

function buildSentryTriagePlan(data = {}, config = {}, input = {}) {
  const runId = id("sentry");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "sentry", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const events = (Array.isArray(input.events) && input.events.length
    ? input.events
    : Array.isArray(input.issues) ? input.issues : [])
    .map(normalizeSentryEvent);
  if (!events.length) {
    throw createSkillAdapterError("Sentry triage needs at least one event or issue item.", "REAL_ADAPTER_INPUT_REQUIRED", {
      missingInput: "events",
    });
  }
  const issues = events.map((event) => {
    const severity = sentrySeverity(event);
    return {
      id: event.id,
      title: event.title,
      project: event.project,
      severity,
      assignedTo: severity === "high" ? ["QA Agent", "Code Agent", "Craft Agent"] : ["QA Agent"],
      needsCustomerFollowUp: severity === "high" || event.userCount > 0,
      regressionCandidate: severity !== "low",
      aiCallObserved: event.aiCall,
      evidence: {
        count: event.count,
        userCount: event.userCount,
        culprit: event.culprit,
        permalink: event.permalink,
        tags: event.tags,
      },
    };
  });
  const plan = {
    runId,
    orgId: config.orgId || input.org || "",
    artifactDir,
    summary: {
      total: issues.length,
      high: issues.filter((item) => item.severity === "high").length,
      regressionCandidates: issues.filter((item) => item.regressionCandidate).length,
      aiCallEvents: issues.filter((item) => item.aiCallObserved).length,
    },
    issues,
    qaBacklog: issues
      .filter((item) => item.regressionCandidate)
      .map((item) => ({
        title: `Regression: ${item.title}`,
        sourceIssueId: item.id,
        priority: item.severity,
        expected: "Issue no longer reproduces and no related console/server error appears.",
      })),
    csFollowUps: issues
      .filter((item) => item.needsCustomerFollowUp)
      .map((item) => ({
        title: `Customer impact follow-up: ${item.title}`,
        sourceIssueId: item.id,
        owner: "Craft Agent",
      })),
    aiObservability: {
      enabled: true,
      trackedSignals: ["model_error", "latency_spike", "tool_failure", "cost_spike"],
      detectedAiEvents: issues.filter((item) => item.aiCallObserved).map((item) => item.id),
    },
  };
  const planPath = path.join(artifactDir, "sentry-triage-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function buildSentryMonitoringSetupPlan(config = {}, input = {}) {
  const runId = id("sentry");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "sentry", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const plan = {
    runId,
    orgId: config.orgId || input.org || "",
    project: input.project || "ai-delivery-workbench",
    artifactDir,
    alerts: [
      { name: "High user impact errors", rule: "userCount >= 10 OR level:fatal", routeTo: ["QA Agent", "Craft Agent"] },
      { name: "Repeated workflow failures", rule: "count >= 5 AND tag:workflow", routeTo: ["QA Agent", "Code Agent"] },
      { name: "AI call failures", rule: "tag:ai_call OR tag:llm", routeTo: ["QA Agent", "CEO"] },
    ],
    requiredTags: ["mission_id", "worker", "capability_id", "customer_id", "ai_model"],
    releaseHealth: {
      enabled: true,
      regressionGate: "No high severity unresolved issues before public delivery.",
    },
  };
  const planPath = path.join(artifactDir, "sentry-monitoring-setup-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function defaultBetterAuthRolePolicies() {
  return {
    owner: ["*"],
    admin: ["mission:*", "deliverable:*", "integration:*", "watch:*", "member:read", "audit:read"],
    operator: ["mission:create", "mission:read", "deliverable:read", "integration:use", "watch:manage"],
    viewer: ["mission:read", "deliverable:read", "watch:read"],
  };
}

function normalizeBetterAuthRolePolicies(inputRoles) {
  const defaults = defaultBetterAuthRolePolicies();
  if (!inputRoles) return defaults;
  if (Array.isArray(inputRoles)) {
    return inputRoles.reduce((acc, role) => {
      const key = String(role || "").trim().toLowerCase();
      if (key && !acc[key]) acc[key] = defaults[key] || ["mission:read"];
      return acc;
    }, { ...defaults });
  }
  return Object.entries(inputRoles || {}).reduce((acc, [role, permissions]) => {
    const key = String(role || "").trim().toLowerCase();
    if (!key) return acc;
    acc[key] = Array.isArray(permissions)
      ? permissions.map((item) => String(item || "").trim()).filter(Boolean)
      : [String(permissions || "mission:read")];
    return acc;
  }, { ...defaults });
}

function betterAuthPermissionAllowed(permissions = [], required = "") {
  const target = String(required || "").trim();
  if (!target) return true;
  return permissions.some((permission) => {
    const normalized = String(permission || "").trim();
    if (normalized === "*" || normalized === target) return true;
    if (normalized.endsWith(":*")) return target.startsWith(normalized.slice(0, -1));
    return false;
  });
}

function normalizeBetterAuthMembers(input = {}) {
  const rawMembers = Array.isArray(input.members) && input.members.length
    ? input.members
    : [{ email: input.email || input.ownerEmail || "boss@example.com", role: input.role || "owner", twoFactorEnabled: input.twoFactorEnabled !== false }];
  return rawMembers.map((member, index) => ({
    id: String(member.id || `member_${index + 1}`),
    email: String(member.email || member.userEmail || `member${index + 1}@example.com`).trim(),
    role: String(member.role || (index === 0 ? "owner" : "viewer")).trim().toLowerCase(),
    status: member.status || "active",
    twoFactorEnabled: member.twoFactorEnabled !== false && member.mfaEnabled !== false,
  }));
}

function planAnyField(raw = {}, keys = [], fallback = undefined) {
  for (const key of keys) {
    if (raw && Object.prototype.hasOwnProperty.call(raw, key)) return raw[key];
  }
  return fallback;
}

function normalizeMissionPlanRequiredPermission(raw = {}, index = 0) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw
    : { permission: raw };
  const capabilityInput = planAnyField(
    source,
    ["capabilityId", "capability_id", "skillId", "skill_id", "capability"],
    "better_auth_identity",
  );
  const capabilityId = skillIdFromConfigKey(capabilityInput) || normalizeSkillId(capabilityInput) || "better_auth_identity";
  const permission = String(planAnyField(
    source,
    ["permission", "requiredPermission", "required_permission", "action"],
    "",
  ) || "").trim();
  const actorEmail = String(planAnyField(source, ["actorEmail", "actor_email", "email"], "") || "").trim();
  const role = String(planAnyField(source, ["role", "actorRole", "actor_role"], "") || "").trim().toLowerCase();
  const requiresTwoFactor = normalizePlanBoolean(planAnyField(
    source,
    ["requiresTwoFactor", "requires_two_factor", "require2fa", "twoFactorRequired"],
    true,
  ), true);
  const hasTwoFactorValue = Object.prototype.hasOwnProperty.call(source, "twoFactorEnabled")
    || Object.prototype.hasOwnProperty.call(source, "two_factor_enabled")
    || Object.prototype.hasOwnProperty.call(source, "mfaEnabled")
    || Object.prototype.hasOwnProperty.call(source, "mfa_enabled");
  const twoFactorEnabled = hasTwoFactorValue
    ? normalizePlanBoolean(planAnyField(source, ["twoFactorEnabled", "two_factor_enabled", "mfaEnabled", "mfa_enabled"], false), false)
    : null;
  return {
    id: String(source.id || `required_permission_${index + 1}`).trim(),
    capabilityId,
    permission,
    actorEmail,
    role,
    requiresTwoFactor,
    twoFactorEnabled,
    reason: String(source.reason || "").trim(),
  };
}

function normalizeMissionPlanRequiredPermissions(value = []) {
  const rawItems = Array.isArray(value)
    ? value
    : (value && typeof value === "object" ? [value] : normalizeList(value));
  return rawItems
    .map((item, index) => normalizeMissionPlanRequiredPermission(item, index))
    .filter((item) => item.capabilityId || item.permission || item.role || item.actorEmail);
}

function betterAuthVerifierMembers(data = {}, contextMemory = {}, config = {}) {
  const candidates = [
    config.extra?.members,
    data.profile?.auth?.members,
    data.profile?.identity?.members,
    data.identity?.members,
    contextMemory.profile?.identity?.members,
    contextMemory.identity?.members,
  ];
  const rawMembers = candidates.find((items) => Array.isArray(items) && items.length) || [];
  return rawMembers.map((member, index) => ({
    id: String(member.id || `member_${index + 1}`),
    email: String(member.email || member.userEmail || `member${index + 1}@example.com`).trim(),
    role: String(member.role || (index === 0 ? "owner" : "viewer")).trim().toLowerCase(),
    status: member.status || "active",
    twoFactorEnabled: member.twoFactorEnabled !== false && member.mfaEnabled !== false,
  }));
}

function betterAuthVerifierPolicy(data = {}, contextMemory = {}) {
  const profile = normalizeProfile(data.profile || {});
  const config = getProfileIntegrationConfig(profile, "better_auth_identity");
  const roles = normalizeBetterAuthRolePolicies(
    config.extra?.roles
      || config.extra?.rolePolicies
      || data.profile?.auth?.roles
      || data.profile?.identity?.roles
      || contextMemory.profile?.identity?.roles
      || contextMemory.identity?.roles,
  );
  return {
    config,
    roles,
    members: betterAuthVerifierMembers(data, contextMemory, config),
  };
}

function buildBetterAuthIdentityPlan(data = {}, config = {}, input = {}) {
  const runId = id("auth");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "better-auth", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const organizationId = String(input.organizationId || input.orgId || config.organizationId || config.orgId || "owner_workspace");
  const organizationName = String(input.organizationName || input.workspaceName || config.organizationName || "Owner workspace");
  const roles = normalizeBetterAuthRolePolicies(input.roles || config.roles);
  const members = normalizeBetterAuthMembers(input);
  const twoFactorRequired = input.twoFactorRequired !== false;
  const blockers = [];
  if (twoFactorRequired) {
    const missing2fa = members.filter((member) => ["owner", "admin", "operator"].includes(member.role) && !member.twoFactorEnabled);
    if (missing2fa.length) {
      blockers.push({
        code: "TWO_FACTOR_ENROLLMENT_REQUIRED",
        message: "Privileged members must enable 2FA before sensitive actions are allowed.",
        members: missing2fa.map((member) => member.email),
      });
    }
  }
  const requiredPermission = input.permission || input.requiredPermission || input.actionPermission || "";
  const actorEmail = input.actorEmail || input.email || members[0]?.email || "";
  const actor = members.find((member) => member.email === actorEmail) || members[0] || {};
  const actorPermissions = roles[actor.role] || [];
  const allowedByRole = betterAuthPermissionAllowed(actorPermissions, requiredPermission);
  const blockedBy2fa = Boolean(requiredPermission && twoFactorRequired && ["owner", "admin", "operator"].includes(actor.role) && !actor.twoFactorEnabled);
  const permissionDecision = requiredPermission ? {
    actorEmail,
    role: actor.role || "unknown",
    permission: requiredPermission,
    allowed: allowedByRole && !blockedBy2fa,
    reason: allowedByRole
      ? (blockedBy2fa ? "2FA is required for this privileged action." : "Role policy allows this action.")
      : "Role policy does not allow this action.",
  } : null;
  const plan = {
    runId,
    organizationId,
    organizationName,
    artifactDir,
    status: blockers.length ? "needs_attention" : "ready",
    runtime: nodeModuleAvailable("better-auth") ? "better-auth-package-present" : "secret-policy",
    twoFactorRequired,
    roles,
    members,
    permissionDecision,
    blockers,
    auditPolicy: {
      recordLoginEvents: true,
      recordPermissionChecks: true,
      recordIntegrationAccess: true,
      retentionDays: Number(input.auditRetentionDays || 180),
    },
  };
  const planPath = path.join(artifactDir, "better-auth-identity-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function normalizeSimpleList(value, fallback = []) {
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item || "").trim()).filter(Boolean);
    return items.length ? items : fallback;
  }
  const text = String(value || "").trim();
  if (!text) return fallback;
  const items = text.split(/[,锛屻€乗n]+/).map((item) => item.trim()).filter(Boolean);
  return items.length ? items : fallback;
}

function buildComposioActionPlan(data = {}, config = {}, input = {}) {
  const runId = id("composio");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "composio", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const app = String(input.app || input.targetApp || input.tool || firstDeliverable(input).app || "").trim();
  const planActions = new Set(["generate_action_plan", "action_plan", "prepare_external_action", "broker_plan"]);
  const rawAction = String(input.action || firstDeliverable(input).action || "").trim();
  const action = String(input.appAction || input.externalAction || input.toolAction || (planActions.has(rawAction.toLowerCase()) ? "" : rawAction)).trim();
  const payload = input.payload || input.arguments || input.params || {};
  const missingConfig = [];
  const missingInput = [];
  if (!(config.apiKey || config.accessToken)) missingConfig.push("COMPOSIO_API_KEY");
  if (!app) missingInput.push("app");
  if (!action) missingInput.push("action");
  const plan = {
    runId,
    artifactDir,
    app: app || "unspecified",
    action: action || "unspecified",
    status: missingInput.length ? "needs_input" : (missingConfig.length ? "needs_config" : "ready_to_execute"),
    missingConfig,
    missingInput,
    payloadPreview: JSON.stringify(payload).slice(0, 1000),
    executionContract: {
      authenticate: "Use the configured Composio connection for the target app.",
      mapArguments: "Map CEO Mission Plan inputs into the app action payload.",
      execute: "Call the external app action through the configured broker endpoint.",
      receipt: "Capture provider response, external record id, and user-visible result.",
    },
    rollback: {
      supported: Boolean(input.rollbackAction),
      action: input.rollbackAction || "",
    },
  };
  const planPath = path.join(artifactDir, "composio-action-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function normalizeTypefullyPosts(input = {}) {
  if (Array.isArray(input.posts) && input.posts.length) {
    return input.posts.map((post, index) => ({
      platform: String(post.platform || post.channel || "x").trim().toLowerCase(),
      text: String(post.text || post.content || post.body || "").trim(),
      scheduledAt: post.scheduledAt || post.scheduleAt || "",
      order: index + 1,
    }));
  }
  const text = String(input.text || input.post || input.body || input.content || "").trim();
  const platforms = normalizeSimpleList(input.platforms || input.channels, ["x"]);
  return platforms.map((platform, index) => ({
    platform: String(platform).trim().toLowerCase(),
    text,
    scheduledAt: input.scheduledAt || input.scheduleAt || "",
    order: index + 1,
  }));
}

function buildTypefullySocialPlan(data = {}, config = {}, input = {}) {
  const runId = id("typefully");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "typefully", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const posts = normalizeTypefullyPosts(input);
  const missingConfig = [];
  const missingInput = [];
  if (!config.apiKey) missingConfig.push("TYPEFULLY_API_KEY");
  if (!posts.some((post) => post.text)) missingInput.push("text");
  const baseDate = input.startAt || input.scheduledAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const scheduledPosts = posts.map((post, index) => ({
    ...post,
    scheduledAt: post.scheduledAt || new Date(new Date(baseDate).getTime() + index * 30 * 60 * 1000).toISOString(),
    status: post.text ? "ready" : "needs_content",
    characterCount: post.text.length,
  }));
  const plan = {
    runId,
    artifactDir,
    campaign: input.campaign || input.title || firstDeliverable(input).title || "AI CEO social campaign",
    status: missingInput.length ? "needs_input" : (missingConfig.length ? "needs_config" : "ready_to_schedule"),
    missingConfig,
    missingInput,
    posts: scheduledPosts,
    publishingPolicy: {
      createDraftOnly: input.createDraftOnly !== false,
      requireHumanApproval: input.requireHumanApproval !== false,
      threadify: Boolean(input.threadify),
    },
  };
  const planPath = path.join(artifactDir, "typefully-social-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");
  return { ...plan, planPath };
}

function escapeXmlText(value = "") {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildLocalSvgVisualAsset(input = {}, artifactDir = "") {
  const prompt = String(input.prompt || input.description || input.title || firstDeliverable(input).title || "Visual asset").trim();
  const title = escapeXmlText(prompt.slice(0, 90));
  const width = Number(input.width || 1024);
  const height = Number(input.height || 1024);
  const svg = `<?xml version="1.0" encoding="UTF-8"?">
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#eff6ff"/>
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#dbeafe"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#22c55e"/>
    </linearGradient>
    <filter id="softShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="20" stdDeviation="24" flood-color="#1e3a8a" flood-opacity="0.18"/>
    </filter>
  </defs>
  <rect width="100%" height="100%" rx="96" fill="url(#bg)"/>
  <g filter="url(#softShadow)" transform="translate(${width / 2 - 180} ${height / 2 - 210})">
    <rect x="80" y="90" width="260" height="260" rx="58" fill="white"/>
    <path d="M128 150h168v118c0 58-38 98-84 98s-84-40-84-98z" fill="url(#accent)"/>
    <path d="M296 190h50c48 0 70 30 70 66s-24 68-72 68h-48v-48h42c20 0 30-9 30-23s-10-23-30-23h-42z" fill="white" opacity="0.95"/>
    <path d="M156 386h112" stroke="#0f172a" stroke-width="20" stroke-linecap="round" opacity="0.22"/>
  </g>
  <text x="50%" y="${height - 128}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="34" font-weight="700" fill="#0f172a">${title}</text>
</svg>`;
  const filePath = path.join(artifactDir, "generated-visual.svg");
  fs.writeFileSync(filePath, svg, "utf8");
  return { filePath, width, height, format: "svg", prompt };
}

function writeImageGenerationDeliverableManifest(artifactDir = "", image = {}, input = {}) {
  const artifactPath = path.resolve(String(image.artifactPath || image.filePath || ""));
  const format = normalizeSkillId(image.format || input.format || input.outputFormat || path.extname(artifactPath).slice(1) || "image");
  const fileName = artifactPath ? path.basename(artifactPath) : "";
  const bytes = artifactPath && fs.existsSync(artifactPath) ? fs.statSync(artifactPath).size : Number(image.bytes || 0);
  const manifest = {
    type: "image",
    status: image.status || "ready",
    outputFormat: format,
    prompt: image.prompt || input.prompt || "",
    artifactPath,
    artifactFileName: fileName,
    files: artifactPath ? [{ type: format, path: artifactPath, fileName, bytes }] : [],
    generatedAt: now(),
  };
  const manifestPath = path.join(artifactDir, "image-generation-deliverable.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return {
    ...manifest,
    manifestPath,
    manifestFileName: path.basename(manifestPath),
  };
}

async function executeImageGenerationCapability(input = {}) {
  const runId = id("image_generation");
  const artifactDir = path.join(DATA_DIR, "skill-artifacts", "image-generation", runId);
  fs.mkdirSync(artifactDir, { recursive: true });
  const prompt = String(input.prompt || input.description || input.title || firstDeliverable(input).title || "").trim();
  if (!prompt) throw createSkillAdapterError("Image generation needs a prompt or title.", "REAL_ADAPTER_INPUT_REQUIRED");
  const format = normalizeSkillId(input.format || input.outputFormat || firstDeliverable(input).outputFormat || "png") || "png";
  if (format === "svg") {
    const svgAsset = buildLocalSvgVisualAsset({ ...input, prompt }, artifactDir);
    const image = {
      prompt,
      format: "svg",
      width: svgAsset.width,
      height: svgAsset.height,
      artifactPath: svgAsset.filePath,
      bytes: fs.statSync(svgAsset.filePath).size,
      status: "generated",
    };
    const deliverableManifest = writeImageGenerationDeliverableManifest(artifactDir, image, input);
    return {
      result: "image_generated",
      ownerVisibleSummary: "SVG visual asset was generated locally.",
      image,
      deliverableManifest,
    };
  }
  const width = Math.max(256, Math.min(2048, Number(input.width || 1024)));
  const height = Math.max(256, Math.min(2048, Number(input.height || 1024)));
  const endpoint = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&nologo=true`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(input.timeoutMs || 45000));
  try {
    const response = await fetch(endpoint, { signal: controller.signal });
    if (!response.ok) {
      throw createSkillAdapterError(`Image provider returned HTTP ${response.status}.`, "REAL_ADAPTER_HTTP_FAILED", { statusCode: response.status });
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) throw createSkillAdapterError("Image provider returned an empty file.", "REAL_ADAPTER_EMPTY_OUTPUT");
    const filePath = path.join(artifactDir, "generated-visual.png");
    fs.writeFileSync(filePath, buffer);
    const image = {
      prompt,
      format: "png",
      width,
      height,
      artifactPath: filePath,
      bytes: buffer.length,
      status: "generated",
    };
    const deliverableManifest = writeImageGenerationDeliverableManifest(artifactDir, image, input);
    return {
      result: "image_generated",
      ownerVisibleSummary: "PNG visual asset was generated through the image-generation adapter.",
      image,
      deliverableManifest,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function decodeHtmlEntities(text = "") {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const value = Number(code);
      return Number.isFinite(value) ? String.fromCharCode(value) : "";
    });
}

function stripHtmlToSearchText(html = "") {
  return decodeHtmlEntities(String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function extractHtmlTitle(html = "") {
  const match = String(html || "").match(/<title[^>]*>([\s\S]*?")<\/title>/i);
  return match ? decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim() : "";
}

function assertSafeExternalHttpUrl(rawUrl = "") {
  const url = new URL(requireSkillInput(rawUrl, "Web research URL fetch needs a URL."));
  if (!["http:", "https:"].includes(url.protocol)) {
    throw createSkillAdapterError("Only http/https URLs are allowed for web research.", "REAL_ADAPTER_UNSAFE_URL", { url: rawUrl });
  }
  const host = url.hostname.toLowerCase();
  const privateHost = (
    host === "localhost"
    || host === "0.0.0.0"
    || host === "::1"
    || host.endsWith(".local")
    || /^127\./.test(host)
    || /^10\./.test(host)
    || /^192\.168\./.test(host)
    || /^169\.254\./.test(host)
    || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
  if (privateHost) {
    throw createSkillAdapterError("Web research refuses localhost, private-network, and .local URLs.", "REAL_ADAPTER_UNSAFE_URL", { url: rawUrl });
  }
  return url.toString();
}

function normalizeWebSearchResult(item = {}) {
  return {
    title: String(item.title || item.name || item.heading || item.url || "").trim(),
    url: String(item.url || item.link || item.href || "").trim(),
    snippet: String(item.snippet || item.description || item.content || item.body || "").replace(/\s+/g, " ").trim(),
  };
}

function normalizeWebSearchResults(provider = "", response = {}, limit = 5) {
  let raw = [];
  if (provider === "brave") raw = response?.web?.results || [];
  else if (provider === "bing") raw = response?.webPages?.value || [];
  else if (provider === "tavily") raw = response?.results || [];
  else if (provider === "serper") raw = response?.organic || [];
  return raw
    .map(normalizeWebSearchResult)
    .filter((item) => item.title && item.url)
    .slice(0, limit);
}

function resolveWebSearchProvider(config = {}, input = {}) {
  const requested = normalizeSkillId(input.provider || input.searchProvider || config.provider || "");
  const candidates = [
    ["brave", config.braveApiKey],
    ["bing", config.bingApiKey],
    ["tavily", config.tavilyApiKey],
    ["serper", config.serperApiKey],
  ];
  if (requested) {
    const found = candidates.find(([name]) => name === requested);
    if (found && found[1]) return { provider: found[0], apiKey: found[1] };
    throw createSkillAdapterError(
      `Web search provider ${requested} is not configured.`,
      "REAL_ADAPTER_CONFIG_REQUIRED",
      { missingConfig: [`${requested.toUpperCase()}_SEARCH_API_KEY`] },
    );
  }
  const available = candidates.find(([, apiKey]) => apiKey);
  if (available) return { provider: available[0], apiKey: available[1] };
  throw createSkillAdapterError(
    "Web search needs BRAVE_SEARCH_API_KEY, BING_SEARCH_API_KEY, TAVILY_API_KEY, or SERPER_API_KEY. Direct URL fetch still works without a search provider.",
    "REAL_ADAPTER_CONFIG_REQUIRED",
    { missingConfig: ["one_of:BRAVE_SEARCH_API_KEY|BING_SEARCH_API_KEY|TAVILY_API_KEY|SERPER_API_KEY"] },
  );
}

async function runConfiguredWebSearch(config = {}, input = {}) {
  const query = requireSkillInput(input.query || input.search || firstDeliverable(input).query, "Web search needs a query.");
  const limit = Math.max(1, Math.min(10, Number(input.limit || firstDeliverable(input).limit || 5)));
  const { provider, apiKey } = resolveWebSearchProvider(config, input);
  let response = null;
  if (provider === "brave") {
    const params = new URLSearchParams({ q: query, count: String(limit) });
    response = await fetchJsonWithTimeout(`https://api.search.brave.com/res/v1/web/search?"${params.toString()}`, {
      headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
    }, Number(input.timeoutMs || 20000));
  } else if (provider === "bing") {
    const params = new URLSearchParams({ q: query, count: String(limit) });
    response = await fetchJsonWithTimeout(`https://api.bing.microsoft.com/v7.0/search?"${params.toString()}`, {
      headers: { "Ocp-Apim-Subscription-Key": apiKey },
    }, Number(input.timeoutMs || 20000));
  } else if (provider === "tavily") {
    response = await fetchJsonWithTimeout("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: apiKey, query, max_results: limit, search_depth: input.searchDepth || "basic" }),
    }, Number(input.timeoutMs || 20000));
  } else if (provider === "serper") {
    response = await fetchJsonWithTimeout("https://google.serper.dev/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
      body: JSON.stringify({ q: query, num: limit }),
    }, Number(input.timeoutMs || 20000));
  }
  const sources = normalizeWebSearchResults(provider, response, limit);
  return { provider, query, sources, rawResultCount: sources.length };
}

async function fetchResearchPage(rawUrl = "", input = {}) {
  const url = assertSafeExternalHttpUrl(rawUrl);
  const response = await fetchWithMetaTimeout(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8",
      "User-Agent": "lamboo-web-research/0.1",
    },
  }, Number(input.timeoutMs || 20000));
  const body = typeof response.body === "string" ? response.body : JSON.stringify(response.body || {});
  const title = extractHtmlTitle(body) || url;
  const text = stripHtmlToSearchText(body);
  return {
    url,
    title,
    statusCode: response.statusCode,
    contentType: response.headers["content-type"] || "",
    textPreview: text.slice(0, Number(input.previewChars || 2400)),
    textLength: text.length,
  };
}

async function executeWebResearchCapability(input = {}, config = {}) {
  const action = String(input.action || input.researchAction || firstDeliverable(input).action || "").toLowerCase();
  const urls = [
    ...normalizeList(input.urls || []),
    input.url || input.targetUrl || firstDeliverable(input).url || "",
  ].filter(Boolean);
  const query = String(input.query || input.search || firstDeliverable(input).query || "").trim();
  const researchPlan = buildRuntimeWebResearchPlan({
    capability: input.capability || input.requiredCapability || "web_research",
    missionPlan: input.missionPlan || input.plan || {},
    query,
    urls,
    limit: input.limit || firstDeliverable(input).limit || 5,
    intent: input.intent || (action || "web_research"),
  });
  const pages = [];
  for (const url of urls.slice(0, Math.max(1, Math.min(5, Number(input.urlLimit || 3))))) {
    pages.push(await fetchResearchPage(url, input));
  }
  const shouldSearch = Boolean(query || ["search", "web_search", "research"].includes(action));
  const search = shouldSearch ? await runConfiguredWebSearch(config, input) : null;
  const sources = [
    ...(search?.sources || []),
    ...pages.map((page) => ({ title: page.title, url: page.url, snippet: page.textPreview.slice(0, 240) })),
  ];
  if (!sources.length) {
    throw createSkillAdapterError("Web research needs either a query or at least one URL.", "REAL_ADAPTER_INPUT_REQUIRED");
  }
  return {
    result: search ? "web_research_completed" : "url_fetch_completed",
    ownerVisibleSummary: search
      ? "Web research completed with traceable source citations."
      : "Provided URLs were fetched and converted into readable text previews.",
    research: {
      planId: researchPlan.id,
      query: search?.query || "",
      provider: search?.provider || "url_fetch",
      sourceMode: search ? "search_provider" : "direct_url_fetch",
      sources,
      pages,
      citations: sources.map((item) => item.url).filter(Boolean),
      status: "completed",
    },
    researchPlan,
  };
}

async function executeRealSkillCapability(data = {}, capability = {}, input = {}) {
  const config = skillExecutionConfig(data, capability.id);
  const base = {
    adapterMode: "real",
    skillId: capability.id,
    provider: capability.provider,
  };
  switch (capability.id) {
    case "document_office": {
      const action = String(input.action || firstDeliverable(input).action || "").toLowerCase();
      if (["parse_document", "parse", "read_document", "extract_text"].includes(action)) {
        const attachment = resolveDocumentOfficeAttachmentForInput(data, input);
        const source = await indexAttachmentAsDocumentSource(data, attachment, {
          origin: input.origin || attachment.origin || "skill",
          allowVision: Boolean(input.allowVision),
        });
        const normalized = normalizeDocumentSource(source);
        return {
          ...base,
          result: normalized.status === "parsed" ? "document_parsed" : "document_parse_incomplete",
          ownerVisibleSummary: normalized.status === "parsed"
            ? `Document parsed: ${normalized.name}.`
            : `Document could not be fully parsed: ${normalized.name}.`,
          documentSource: compactDocumentSourceForMemory(normalized),
          citations: normalized.chunks.slice(0, 5).map((chunk) => chunk.citation),
          parser: normalized.parser,
          status: normalized.status,
          parseWarnings: normalized.parseWarnings,
        };
      }
      return {
        ...base,
        result: "local_document_runtime_ready",
        ownerVisibleSummary: "Local document runtime is ready for PDF/DOCX/XLSX/PPTX processing.",
        runtime: {
          pdfParse: nodeModuleAvailable("pdf-parse"),
          mammoth: nodeModuleAvailable("mammoth"),
          xlsx: nodeModuleAvailable("xlsx"),
          jszip: nodeModuleAvailable("jszip"),
        },
      };
    }
    case "image_generation": {
      const imageResult = await executeImageGenerationCapability(input);
      return {
        ...base,
        ...imageResult,
      };
    }
    case "web_research": {
      const researchResult = await executeWebResearchCapability(input, config);
      return {
        ...base,
        ...researchResult,
      };
    }
    case "firecrawl_web_access": {
      const apiKey = requireSkillInput(config.apiKey, "Firecrawl real adapter needs FIRECRAWL_API_KEY or a configured API key.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const action = String(input.action || input.firecrawlAction || firstDeliverable(input).action || "scrape").toLowerCase();
      if (["change_detection", "detect_change", "compare_snapshot", "page_change_monitor"].includes(action)) {
        const changeDetection = compareFirecrawlSnapshots(input);
        return {
          ...base,
          result: "page_change_checked",
          ownerVisibleSummary: changeDetection.changed ? "Page change detected from supplied snapshots." : "No page change detected from supplied snapshots.",
          changeDetection,
        };
      }
      if (["interact_plan", "authenticated_flow", "browser_flow", "semi_auto_collect"].includes(action)) {
        return {
          ...base,
          result: "authorized_interaction_plan_generated",
          ownerVisibleSummary: "Authorized page collection plan was generated for owner-approved browser data access.",
          interactionPlan: generateFirecrawlInteractionPlan(input),
        };
      }
      const apiBase = firecrawlApiBase(config);
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      };
      if (action === "search" || action === "web_search") {
        const query = requireSkillInput(input.query || input.search || firstDeliverable(input).query, "Firecrawl search action needs a query.");
        const response = await fetchJsonWithTimeout(`${apiBase}/search`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            query,
            limit: Number(input.limit || firstDeliverable(input).limit || 5),
            scrapeOptions: input.scrapeOptions || { formats: input.formats || ["markdown"] },
          }),
        });
        return {
          ...base,
          result: "search_completed",
          ownerVisibleSummary: "Web search was submitted through the configured Firecrawl adapter.",
          search: response,
        };
      }
      if (action === "crawl" || action === "site_crawl") {
        const url = requireSkillInput(input.url || firstDeliverable(input).url || input.targetUrl, "Firecrawl crawl action needs a target URL.");
        const response = await fetchJsonWithTimeout(`${apiBase}/crawl`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            url,
            limit: Number(input.limit || firstDeliverable(input).limit || 10),
            scrapeOptions: input.scrapeOptions || { formats: input.formats || ["markdown"] },
          }),
        });
        return {
          ...base,
          result: "crawl_started",
          ownerVisibleSummary: "Site crawl was submitted through the configured Firecrawl adapter.",
          crawl: response,
        };
      }
      const url = requireSkillInput(input.url || firstDeliverable(input).url || input.targetUrl, "Firecrawl scrape action needs a target URL.");
      const response = await fetchJsonWithTimeout(`${apiBase}/scrape`, {
        method: "POST",
        headers,
        body: JSON.stringify({ url, formats: input.formats || ["markdown"] }),
      });
      return {
        ...base,
        result: "scrape_completed",
        ownerVisibleSummary: "Web page was scraped through the configured Firecrawl adapter.",
        scrape: response,
      };
    }
    case "courier_notifications": {
      const action = String(input.action || input.notificationAction || firstDeliverable(input).action || "").toLowerCase();
      if (["generate_notification_plan", "notification_plan", "multi_channel_plan", "fallback_plan"].includes(action)) {
        const plan = buildCourierNotificationPlan(data, config, input);
        return {
          ...base,
          result: plan.missingConfig.length ? "notification_plan_needs_config" : "notification_plan_ready",
          ownerVisibleSummary: plan.missingConfig.length
            ? "Notification plan was generated with missing channel configuration."
            : "Multi-channel notification plan was generated with fallback routing.",
          notificationPlan: plan,
        };
      }
      const webhookUrl = config.webhookUrl || "";
      const apiKey = webhookUrl
        ? ""
        : requireSkillInput(config.apiKey, "Courier real adapter needs COURIER_AUTH_TOKEN, or configure a notification webhook.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const recipient = requireSkillInput(input.to || input.recipient || firstDeliverable(input).recipient || config.defaultRecipient, "Courier real adapter needs a recipient.");
      const endpoint = webhookUrl || config.endpoint || "https://api.courier.com/send";
      const response = await fetchJsonWithTimeout(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          ...(webhookUrl ? { recipient } : {}),
          message: input.message || {
            to: { email: recipient },
            content: { title: input.subject || "AI CEO notification", body: input.body || input.ownerVisibleSummary || "Notification from AI CEO." },
          },
        }),
      });
      return {
        ...base,
        result: "notification_sent",
        ownerVisibleSummary: "Notification request was submitted to Courier.",
        notification: response,
      };
    }
    case "typefully_social": {
      const action = String(input.action || firstDeliverable(input).action || "").toLowerCase();
      if (["generate_social_plan", "posting_plan", "content_calendar", "schedule_plan"].includes(action)) {
        const plan = buildTypefullySocialPlan(data, config, input);
        return {
          ...base,
          result: plan.status === "ready_to_schedule" ? "social_plan_ready" : `social_plan_${plan.status}`,
          ownerVisibleSummary: plan.status === "ready_to_schedule"
            ? "Social publishing plan is ready for review and scheduling."
            : "Social publishing plan was generated but needs configuration or content before scheduling.",
          socialPlan: plan,
        };
      }
      const apiKey = requireSkillInput(config.apiKey, "Typefully real adapter needs TYPEFULLY_API_KEY or a configured API key.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const text = requireSkillInput(input.text || input.post || input.body, "Typefully real adapter needs post text.");
      const endpoint = config.endpoint || "https://api.typefully.com/v1/drafts/";
      const response = await fetchJsonWithTimeout(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-KEY": apiKey,
        },
        body: JSON.stringify({ content: text, threadify: Boolean(input.threadify) }),
      });
      return {
        ...base,
        result: "social_draft_created",
        ownerVisibleSummary: "Social post draft was submitted to Typefully.",
        social: response,
      };
    }
    case "cloudflare_runtime": {
      const action = String(input.action || input.cloudflareAction || firstDeliverable(input).action || "").toLowerCase();
      if (["generate_deployment_plan", "deployment_plan", "package_worker", "prepare_worker"].includes(action)) {
        const plan = generateCloudflareDeploymentPlan(data, config, input);
        return {
          ...base,
          result: "cloudflare_deployment_plan_generated",
          ownerVisibleSummary: "Cloudflare Worker deployment package was generated locally for review and deploy.",
          deploymentPlan: plan,
        };
      }
      const apiKey = requireSkillInput(config.apiKey, "Cloudflare real adapter needs CLOUDFLARE_API_TOKEN or a configured token.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const accountId = requireSkillInput(config.accountId, "Cloudflare real adapter needs CLOUDFLARE_ACCOUNT_ID or account id.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const scriptName = requireSkillInput(input.workerName || input.scriptName || firstDeliverable(input).title, "Cloudflare real adapter needs a worker/script name.");
      if (!input.scriptContent && !input.dryRun) {
        throw createSkillAdapterError("Cloudflare real deployment needs scriptContent, or set dryRun=true to only verify account access.", "REAL_ADAPTER_INPUT_REQUIRED");
      }
      const endpoint = input.dryRun
        ? "https://api.cloudflare.com/client/v4/user/tokens/verify"
        : `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`;
      const response = await fetchJsonWithTimeout(endpoint, {
        method: input.dryRun ? "GET" : "PUT",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(input.dryRun ? {} : { "Content-Type": "application/javascript" }),
        },
        body: input.dryRun ? undefined : String(input.scriptContent || ""),
      });
      return {
        ...base,
        result: input.dryRun ? "cloudflare_token_verified" : "worker_deployed",
        ownerVisibleSummary: input.dryRun ? "Cloudflare account access was verified." : "Cloudflare Worker deployment request completed.",
        deployment: response,
      };
    }
    case "google_workspace": {
      const accessToken = await resolveGoogleWorkspaceAccessToken(config);
      const action = String(input.action || input.googleAction || "read_gmail").toLowerCase();
      if (action === "send_email") {
        const to = requireSkillInput(input.to || firstDeliverable(input).recipient, "Gmail send action needs a recipient.");
        const subject = input.subject || "AI CEO delivery";
        const body = input.body || input.ownerVisibleSummary || "Delivery from AI CEO.";
        const raw = Buffer.from(`To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`, "utf8")
          .toString("base64")
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/g, "");
        const response = await fetchJsonWithTimeout("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ raw }),
        });
        return { ...base, result: "gmail_sent", ownerVisibleSummary: "Email was submitted through Gmail.", gmail: response };
      }
      if (action === "list_drive" || action === "drive_list") {
        const pageSize = Math.max(1, Math.min(100, Number(input.pageSize || 10)));
        const query = input.query ? `&q=${encodeURIComponent(String(input.query))}` : "";
        const response = await fetchJsonWithTimeout(`https://www.googleapis.com/drive/v3/files?pageSize=${pageSize}&fields=files(id,name,mimeType,modifiedTime,webViewLink)${query}`, {
          method: "GET",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        return { ...base, result: "drive_files_listed", ownerVisibleSummary: "Drive files were listed through Google Workspace.", drive: response };
      }
      if (action === "get_drive_file" || action === "drive_get") {
        const fileId = requireSkillInput(input.fileId || input.driveFileId, "Drive file read action needs a fileId.");
        const response = await fetchJsonWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,modifiedTime,webViewLink`, {
          method: "GET",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        return { ...base, result: "drive_file_fetched", ownerVisibleSummary: "Drive file metadata was fetched through Google Workspace.", drive: response };
      }
      if (action === "append_sheet" || action === "sheets_append") {
        const spreadsheetId = requireSkillInput(input.spreadsheetId || input.sheetId, "Sheets append action needs a spreadsheetId.");
        const range = requireSkillInput(input.range || "Sheet1!A1", "Sheets append action needs a range.");
        const values = Array.isArray(input.values) ? input.values : [[input.value || input.row || ""]];
        const response = await fetchJsonWithTimeout(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ values }),
        });
        return { ...base, result: "sheet_rows_appended", ownerVisibleSummary: "Rows were appended to Google Sheets.", sheets: response };
      }
      if (action === "create_calendar_event" || action === "calendar_create") {
        const calendarId = input.calendarId || "primary";
        const summary = requireSkillInput(input.summary || input.title, "Calendar event action needs a summary.");
        const start = requireSkillInput(input.start || input.startTime, "Calendar event action needs a start time.");
        const end = requireSkillInput(input.end || input.endTime, "Calendar event action needs an end time.");
        const response = await fetchJsonWithTimeout(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            summary,
            description: input.description || "",
            start: typeof start === "string" ? { dateTime: start } : start,
            end: typeof end === "string" ? { dateTime: end } : end,
            attendees: normalizeList(input.attendees).map((email) => ({ email })),
          }),
        });
        return { ...base, result: "calendar_event_created", ownerVisibleSummary: "Calendar event was created through Google Workspace.", calendar: response };
      }
      if (action === "create_doc" || action === "docs_create") {
        const title = requireSkillInput(input.title || firstDeliverable(input).title, "Google Docs create action needs a title.");
        const response = await fetchJsonWithTimeout("https://docs.googleapis.com/v1/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ title }),
        });
        return { ...base, result: "doc_created", ownerVisibleSummary: "Google Doc was created through Google Workspace.", docs: response };
      }
      const response = await fetchJsonWithTimeout("https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5", {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return { ...base, result: "gmail_read", ownerVisibleSummary: "Recent Gmail messages were fetched.", gmail: response };
    }
    case "azure_document_intelligence": {
      const endpoint = requireSkillInput(config.endpoint, "Azure Document Intelligence real adapter needs an endpoint.", "REAL_ADAPTER_CONFIG_REQUIRED").replace(/\/+$/, "");
      const apiKey = requireSkillInput(config.apiKey, "Azure Document Intelligence real adapter needs a key.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const action = String(input.action || input.azureAction || "analyze_document").toLowerCase();
      if (action === "search_documents" || action === "hybrid_search" || action === "azure_search") {
        const searchEndpoint = requireSkillInput(config.searchEndpoint, "Azure Search action needs AZURE_SEARCH_ENDPOINT.", "REAL_ADAPTER_CONFIG_REQUIRED").replace(/\/+$/, "");
        const searchKey = requireSkillInput(config.searchKey, "Azure Search action needs AZURE_SEARCH_KEY.", "REAL_ADAPTER_CONFIG_REQUIRED");
        const indexName = requireSkillInput(input.indexName || config.indexName, "Azure Search action needs an indexName.");
        const query = requireSkillInput(input.query || input.search, "Azure Search action needs a query.");
        const response = await fetchJsonWithTimeout(`${searchEndpoint}/indexes/${encodeURIComponent(indexName)}/docs/search?api-version=2023-11-01`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "api-key": searchKey,
          },
          body: JSON.stringify({
            search: query,
            top: Math.max(1, Math.min(50, Number(input.top || 5))),
            queryType: input.queryType || "simple",
          }),
        });
        return {
          ...base,
          result: "azure_search_completed",
          ownerVisibleSummary: "Azure Search returned document retrieval results.",
          search: response,
        };
      }
      const documentUrl = input.documentUrl || input.url || input.sourceUrl;
      if (!documentUrl && !input.base64Source) {
        throw createSkillAdapterError("Azure Document Intelligence real adapter needs documentUrl or base64Source.", "REAL_ADAPTER_INPUT_REQUIRED");
      }
      const response = await fetchWithMetaTimeout(`${endpoint}/documentintelligence/documentModels/prebuilt-layout:analyze?api-version=2024-11-30`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Ocp-Apim-Subscription-Key": apiKey,
        },
        body: JSON.stringify(documentUrl ? { urlSource: documentUrl } : { base64Source: input.base64Source }),
      });
      return {
        ...base,
        result: "document_analysis_submitted",
        ownerVisibleSummary: "Document analysis request was submitted to Azure Document Intelligence.",
        operationLocation: response.headers["operation-location"] || "",
        statusCode: response.statusCode,
        analysis: response.body,
      };
    }
    case "sentry_observability": {
      const action = String(input.action || firstDeliverable(input).action || "").toLowerCase();
      if (["triage_events", "triage_issues", "error_triage"].includes(action)) {
        const plan = buildSentryTriagePlan(data, config, input);
        return {
          ...base,
          result: "sentry_triage_plan_generated",
          ownerVisibleSummary: "Sentry events were converted into QA regression work, CS follow-up, and AI observability signals.",
          triagePlan: plan,
          observabilityPlan: plan.aiObservability,
        };
      }
      if (["setup_monitoring_plan", "monitoring_setup", "ai_observability_plan"].includes(action)) {
        const plan = buildSentryMonitoringSetupPlan(config, input);
        return {
          ...base,
          result: "sentry_monitoring_plan_generated",
          ownerVisibleSummary: "Sentry monitoring plan was generated for production errors and AI call observability.",
          monitoringPlan: plan,
        };
      }
      const apiKey = requireSkillInput(config.apiKey, "Sentry real adapter needs SENTRY_AUTH_TOKEN or a configured token.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const org = requireSkillInput(config.orgId || input.org, "Sentry real adapter needs an organization.", "REAL_ADAPTER_CONFIG_REQUIRED");
      const endpoint = config.endpoint || `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/`;
      const response = await fetchJsonWithTimeout(endpoint, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      return {
        ...base,
        result: "sentry_issues_fetched",
        ownerVisibleSummary: "Sentry issues were fetched for QA/CS triage.",
        issues: response,
      };
    }
    case "webapp_testing": {
      const url = requireSkillInput(input.url || input.appUrl || firstDeliverable(input).url, "Web App QA real adapter needs a URL to test.");
      if (!nodeModuleAvailable("playwright")) {
        throw createSkillAdapterError("Playwright package is not installed; install it before real browser QA.", "REAL_ADAPTER_RUNTIME_MISSING", { module: "playwright" });
      }
      const qa = await runPlaywrightRealQa(input, url);
      return {
        ...base,
        result: "playwright_qa_passed",
        ownerVisibleSummary: "Playwright opened the app and completed browser QA assertions.",
        qa: { ...qa, runtime: "playwright", passed: true },
      };
    }
    case "remotion_video": {
      const video = await renderRemotionVideoArtifact(input);
      return {
        ...base,
        result: "remotion_video_rendered",
        ownerVisibleSummary: "Remotion rendered a local product video artifact.",
        video: { ...video, runtime: "remotion", format: "mp4", status: "rendered" },
      };
    }
    case "better_auth_identity": {
      if (!nodeModuleAvailable("better-auth") && !(config.secret || config.apiKey || config.accessToken || config.clientSecret)) {
        throw createSkillAdapterError("Better Auth real adapter needs better-auth package or BETTER_AUTH_SECRET.", "REAL_ADAPTER_CONFIG_REQUIRED");
      }
      const action = String(input.action || firstDeliverable(input).action || "").toLowerCase();
      const plan = buildBetterAuthIdentityPlan(data, config, input);
      if (["check_permission", "authorize", "authorize_action", "permission_check"].includes(action)) {
        return {
          ...base,
          result: "authorization_checked",
          ownerVisibleSummary: plan.permissionDecision?.allowed
            ? "Permission check passed for the requested workspace action."
            : "Permission check did not pass; the action needs a different role or 2FA.",
          auth: {
            organizationId: plan.organizationId,
            roles: Object.keys(plan.roles),
            twoFactorRequired: plan.twoFactorRequired,
            decision: plan.permissionDecision,
            blockers: plan.blockers,
            planPath: plan.planPath,
          },
        };
      }
      return {
        ...base,
        result: plan.status === "ready" ? "identity_workspace_ready" : "identity_workspace_needs_attention",
        ownerVisibleSummary: plan.status === "ready"
          ? "Organization workspace, roles, permissions, 2FA, and audit policy are ready."
          : "Organization workspace policy was generated, but privileged members need 2FA before sensitive actions.",
        auth: {
          organizationId: plan.organizationId,
          organizationName: plan.organizationName,
          users: plan.members,
          roles: Object.keys(plan.roles),
          rolePolicies: plan.roles,
          twoFactorRequired: plan.twoFactorRequired,
          blockers: plan.blockers,
          auditPolicy: plan.auditPolicy,
          planPath: plan.planPath,
        },
      };
    }
    case "composio_external_apps":
    default: {
      if (capability.id === "composio_external_apps") {
        const action = String(input.action || firstDeliverable(input).action || "").toLowerCase();
        if (["generate_action_plan", "action_plan", "prepare_external_action", "broker_plan"].includes(action)) {
          const plan = buildComposioActionPlan(data, config, input);
          return {
            ...base,
            result: plan.status === "ready_to_execute" ? "composio_action_plan_ready" : `composio_action_plan_${plan.status}`,
            ownerVisibleSummary: plan.status === "ready_to_execute"
              ? "External app action plan is ready for execution through the configured broker."
              : "External app action plan was generated but needs configuration or missing business input.",
            appActionPlan: plan,
          };
        }
      }
      const endpoint = requireSkillInput(config.endpoint, `${capability.name} real adapter needs a configured execution endpoint.`, "REAL_ADAPTER_ENDPOINT_REQUIRED");
      const apiKey = requireSkillInput(config.apiKey, `${capability.name} real adapter needs an API key or access token.`, "REAL_ADAPTER_CONFIG_REQUIRED");
      const response = await fetchJsonWithTimeout(endpoint, {
        method: input.method || "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(input.payload || input),
      });
      return {
        ...base,
        result: "provider_endpoint_completed",
        ownerVisibleSummary: `${capability.name} real adapter completed through the configured endpoint.`,
        response,
      };
    }
  }
}

async function executeSkillCapability(data = {}, skillId = "", input = {}, options = {}) {
  const capability = getSkillCapabilityById(data, skillId);
  if (!capability) {
    const error = new Error("Skill capability not found");
    error.statusCode = 404;
    error.code = "SKILL_NOT_FOUND";
    throw error;
  }
  const mode = String(options.mode || "mock").toLowerCase() === "real" ? "real" : "mock";
  const run = normalizeToolRun({
    tool: `skill:${capability.id}:execute`,
    status: "running",
    input: { skillId: capability.id, mode, payload: input || {} },
  });
  try {
    const costPreflight = preflightTaskCost(data, {
      ...(input || {}),
      skillId: capability.id,
      label: input?.label || input?.missionTitle || capability.name,
      provider: input?.provider || "deepseek",
      status: "planned",
    }, { env: process.env });
    run.costEstimate = costPreflight.estimate;
  } catch (error) {
    run.status = "blocked";
    run.error = error.message || "High cost task requires confirmation.";
    run.output = {
      adapterMode: mode,
      code: error.code || "COST_CONTROL_BLOCKED",
      provider: capability.provider,
      costControl: error.details?.estimate || null,
    };
    run.updatedAt = now();
    data.toolRuns = data.toolRuns || [];
    data.toolRuns.unshift(run);
    return { capability, toolRun: run };
  }
  if (mode === "mock") {
    run.status = "completed";
    run.output = buildMockSkillExecutionOutput(capability, input || {});
  } else if (capability.status !== "ready") {
    run.status = "blocked";
    run.error = `Missing configuration: ${capability.missingConfig.join(", ") || "authorization"}`;
    run.output = {
      ...buildBlockedRealSkillPreflightOutput(capability),
      result: "real_execution_blocked_before_provider_call",
    };
  } else {
    try {
      run.output = await executeRealSkillCapability(data, capability, input || {});
      run.status = "completed";
    } catch (error) {
      run.status = "blocked";
      run.error = error.message || "Real adapter execution blocked.";
      run.output = error.output || {
        adapterMode: "real",
        code: error.code || "REAL_ADAPTER_BLOCKED",
        provider: capability.provider,
      };
    }
  }
  try {
    const actualVideoSeconds = Number(
      run.output?.video?.durationSeconds
        || input?.video?.durationSeconds
        || input?.durationSeconds
        || input?.requestedDurationSeconds
        || input?.videoSeconds
        || 0,
    );
    const costRecord = recordTaskCost(data, {
      ...(input || {}),
      skillId: capability.id,
      label: input?.label || input?.missionTitle || capability.name,
      missionId: input?.missionId || "",
      provider: input?.provider || "deepseek",
      status: run.status,
      actualTokens: Number(run.output?.usage?.totalTokens || input?.actualTokens || input?.tokens || 0),
      videoSeconds: actualVideoSeconds || input?.videoSeconds || input?.durationSeconds,
      durationSeconds: actualVideoSeconds || input?.durationSeconds,
      actualCostCny: run.output?.billing?.actualCostCny,
      confirmHighCost: input?.confirmHighCost || input?.costConfirmed,
    }, { env: process.env });
    run.costRecord = {
      id: costRecord.id,
      taskType: costRecord.taskType,
      estimatedCostCny: costRecord.estimatedCostCny,
      actualCostCny: costRecord.actualCostCny,
      highCost: costRecord.highCost,
    };
  } catch (error) {
    run.costRecord = {
      status: "failed",
      code: error.code || "COST_RECORD_FAILED",
      error: error.message || "Failed to record task cost.",
    };
  }
  run.updatedAt = now();
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(run);
  return { capability, toolRun: run };
}

function validateSkillCapability(data = {}, skillId = "", options = {}) {
  const capability = getSkillCapabilityById(data, skillId);
  if (!capability) {
    const error = new Error("Skill capability not found");
    error.statusCode = 404;
    error.code = "SKILL_NOT_FOUND";
    throw error;
  }
  const mode = String(options.mode || "real").toLowerCase() === "mock" ? "mock" : "real";
  const issues = [];
  if (mode === "real" && capability.status !== "ready") {
    issues.push({
      code: "SKILL_CAPABILITY_NOT_READY",
      severity: "blocking",
      message: `Missing configuration: ${capability.missingConfig.join(", ") || "authorization"}`,
      target: capability.id,
    });
  }
  return {
    capability,
    validation: {
      adapterMode: mode,
      status: issues.length ? "blocked" : "ready",
      issues,
      checkedAt: now(),
    },
  };
}

function executeCapabilityAcquisition(data = {}, payload = {}) {
  const missionPlan = payload.missionPlan || payload.plan || {};
  const registry = buildSkillCapabilityRegistry(data);
  const missingCapabilities = Array.isArray(payload.missingCapabilities)
    ? payload.missingCapabilities
    : buildCapabilityGapReport(missionPlan, registry).missing;
  const run = normalizeToolRun({
    tool: "skill_runtime:capability_acquisition",
    status: "running",
    input: {
      mode: payload.mode || "local_scaffold",
      missingCapabilities,
      relationToPrevious: missionPlan.id || missionPlan.missionId || "",
    },
  });
  const result = executeRuntimeCapabilityAcquisition({
    rootDir: INSTALLED_SKILLS_DIR,
    missionPlan,
    missingCapabilities,
    registry,
    mode: payload.mode || "local_scaffold",
    allowExternalInstall: Boolean(payload.allowExternalInstall),
    overwrite: Boolean(payload.overwrite),
    sourceCandidates: payload.sourceCandidates || payload.candidates || {},
    approvals: payload.approvals || payload.approval || {},
    manifests: payload.manifests || payload.manifest || {},
    installedBy: payload.installedBy || "Code Agent",
  });
  run.status = result.status === "completed" || result.status === "not_needed" ? "completed" : "blocked";
  run.output = result;
  run.error = result.status === "blocked" || result.status === "partial"
    ? (result.blocked || []).map((item) => item.reason || item.code).filter(Boolean).join("; ")
    : "";
  run.updatedAt = now();
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(run);
  return {
    acquisition: result,
    toolRun: run,
    skills: buildSkillCapabilitiesForClient(data),
  };
}

function resolveSkillRuntimeRoot(payload = {}) {
  const requested = payload.rootDir ? path.resolve(String(payload.rootDir)) : path.resolve(INSTALLED_SKILLS_DIR);
  const installedRoot = path.resolve(INSTALLED_SKILLS_DIR);
  const tmpRoot = path.resolve(__dirname, "tmp");
  const isInstalledRoot = requested === installedRoot || requested.startsWith(installedRoot + path.sep);
  const isTmpRoot = requested === tmpRoot || requested.startsWith(tmpRoot + path.sep);
  if (!isInstalledRoot && !isTmpRoot) {
    const error = new Error("Skill runtime install root is not allowed.");
    error.statusCode = 400;
    error.code = "SKILL_RUNTIME_ROOT_NOT_ALLOWED";
    throw error;
  }
  return requested;
}

async function executeCapabilityAcquisitionLifecycle(data = {}, payload = {}) {
  const missionPlan = payload.missionPlan || payload.plan || {};
  const rootDir = resolveSkillRuntimeRoot(payload);
  const registry = buildSkillCapabilityRegistry(data);
  const initialGap = buildCapabilityGapReport(missionPlan, registry);
  const hasExplicitMissingCapabilities = Array.isArray(payload.missingCapabilities);
  const missingCapabilities = Array.isArray(payload.missingCapabilities)
    ? payload.missingCapabilities.map(normalizeSkillId).filter(Boolean)
    : initialGap.missing;
  const focusedGapPlan = {
    ...missionPlan,
    requiredCapabilities: missingCapabilities,
    tasks: [],
    deliverables: [],
  };
  const gapPlan = hasExplicitMissingCapabilities ? focusedGapPlan : missionPlan;
  const gap = hasExplicitMissingCapabilities ? buildCapabilityGapReport(gapPlan, registry) : initialGap;
  const acquisitionPlan = createCapabilityAcquisitionPlan({
    missionPlan,
    missingCapabilities,
    registry,
  });
  const run = normalizeToolRun({
    tool: "skill_runtime:capability_acquisition_lifecycle",
    status: "running",
    input: {
      missingCapabilities,
      mode: payload.mode || "local_scaffold",
      researchMode: payload.researchMode || payload.sourceMode || "mock",
      relationToPrevious: missionPlan.id || missionPlan.missionId || "",
    },
  });

  let sourceResolution = { resolutions: [], toolRun: null };
  let acquisition = {
    status: "not_needed",
    installed: [],
    blocked: [],
    message: "No missing capabilities were requested.",
  };
  let postGap = gap;
  let installedCatalog = [];

  if (missingCapabilities.length) {
    sourceResolution = await resolveCapabilitySourcesForMission(data, {
      ...payload,
      missionPlan,
      missingCapabilities,
    });
    acquisition = executeRuntimeCapabilityAcquisition({
      rootDir,
      missionPlan,
      missingCapabilities,
      registry,
      mode: payload.mode || "local_scaffold",
      allowExternalInstall: Boolean(payload.allowExternalInstall),
      overwrite: Boolean(payload.overwrite),
      sourceCandidates: payload.sourceCandidates || payload.candidates || {},
      approvals: payload.approvals || payload.approval || {},
      manifests: payload.manifests || payload.manifest || {},
      installedBy: payload.installedBy || "Code Agent",
    });
    installedCatalog = buildCatalogFromManifests({ rootDir });
    postGap = buildCapabilityGapReport(gapPlan, [...registry, ...installedCatalog]);
  }

  const lifecycle = {
    status: postGap.status === "ready" ? "completed" : missingCapabilities.length ? "blocked" : "completed",
    rootDir,
    gap,
    acquisitionPlan,
    sourceResolution: {
      resolutions: sourceResolution.resolutions || [],
      toolRunId: sourceResolution.toolRun?.id || "",
    },
    acquisition,
    installedCatalog: installedCatalog.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      capabilities: item.capabilities || [],
    })),
    postGap,
    policy: {
      noBusinessSpecificHandlers: true,
      externalInstallRequiresApproval: true,
      sourcePinningRequired: true,
      qaSmokeTestRequired: true,
      retryOriginalMissionWhenReady: postGap.status === "ready",
    },
  };

  run.status = lifecycle.status === "completed" ? "completed" : "blocked";
  run.output = lifecycle;
  run.error = run.status === "blocked"
    ? [
        ...(postGap.missing || []).map((item) => `missing:${item}`),
        ...(postGap.blocked || []).map((item) => `blocked:${item.requested || item.skillId}`),
        ...(acquisition.blocked || []).map((item) => item.reason || item.code).filter(Boolean),
      ].filter(Boolean).join("; ")
    : "";
  run.updatedAt = now();
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(run);

  return {
    lifecycle,
    gap,
    acquisitionPlan,
    sourceResolution,
    acquisition,
    postGap,
    toolRun: run,
    skills: buildSkillCapabilitiesForClient(data),
  };
}

function listSkillInstallApprovals(data = {}) {
  return Array.isArray(data.skillInstallApprovals) ? data.skillInstallApprovals : [];
}

function createSkillInstallApproval(data = {}, payload = {}) {
  const missionPlan = payload.missionPlan || payload.plan || {};
  const candidate = payload.candidate || {};
  const approval = createRuntimeSkillInstallApprovalRequest({
    capability: payload.capability || candidate.capability || "",
    candidate,
    missionPlan,
    requestedBy: payload.requestedBy || "CEO Brain",
  });
  data.skillInstallApprovals = data.skillInstallApprovals || [];
  data.skillInstallApprovals.unshift(approval);
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(normalizeToolRun({
    tool: "skill_runtime:install_approval",
    status: "completed",
    input: {
      capability: approval.capability,
      candidate: approval.candidate?.id || "",
      relationToPrevious: approval.relationToPrevious || "",
    },
    output: { approval },
  }));
  return { approval, approvals: listSkillInstallApprovals(data) };
}

function approveSkillInstall(data = {}, payload = {}) {
  const approvalId = payload.approvalId || payload.id || "";
  const approvals = listSkillInstallApprovals(data);
  const approval = approvals.find((item) => item.id === approvalId);
  if (!approval) {
    const error = new Error("Skill install approval not found");
    error.statusCode = 404;
    error.code = "SKILL_INSTALL_APPROVAL_NOT_FOUND";
    throw error;
  }
  approval.status = payload.status || "approved";
  approval.approvedAt = now();
  approval.approvedBy = payload.approvedBy || "operator";
  approval.note = payload.note || approval.note || "";
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(normalizeToolRun({
    tool: "skill_runtime:approve_install",
    status: approval.status === "approved" ? "completed" : "blocked",
    input: { approvalId },
    output: { approval },
  }));
  return { approval, approvals };
}

function rollbackSkillRuntimeInstall(data = {}, payload = {}) {
  const result = rollbackRuntimeSkillInstall({
    rootDir: INSTALLED_SKILLS_DIR,
    skillId: payload.skillId || payload.id || "",
    rollbackId: payload.rollbackId || "",
  });
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(normalizeToolRun({
    tool: "skill_runtime:rollback",
    status: result.status === "rolled_back" ? "completed" : "blocked",
    input: {
      skillId: payload.skillId || payload.id || "",
      rollbackId: payload.rollbackId || "",
    },
    output: result,
    error: result.status === "rolled_back" ? "" : result.reason || result.code || "",
  }));
  return { rollback: result, skills: buildSkillCapabilitiesForClient(data) };
}

function executeIsolatedSkillRuntimeInstall(data = {}, payload = {}) {
  const result = executeRuntimeIsolatedSkillInstall({
    rootDir: INSTALLED_SKILLS_DIR,
    capability: payload.capability || payload.candidate?.capability || "",
    candidate: payload.candidate || {},
    approval: payload.approval || {},
    manifest: payload.manifest || null,
    overwrite: Boolean(payload.overwrite),
    installedBy: payload.installedBy || "Code Agent",
    executeRealInstall: Boolean(payload.executeRealInstall),
    timeoutMs: Number(payload.timeoutMs || 120000),
  });
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(normalizeToolRun({
    tool: "skill_runtime:isolated_install",
    status: ["installed", "already_installed", "planned"].includes(result.status) ? "completed" : "blocked",
    input: {
      capability: payload.capability || payload.candidate?.capability || "",
      sourceType: payload.candidate?.sourceType || "",
      executeRealInstall: Boolean(payload.executeRealInstall),
    },
    output: result,
    error: ["installed", "already_installed", "planned"].includes(result.status)
      ? ""
      : result.message || result.code || "",
  }));
  return { isolatedInstall: result, skills: buildSkillCapabilitiesForClient(data) };
}

async function resolveCapabilitySourcesForMission(data = {}, payload = {}) {
  const missionPlan = payload.missionPlan || payload.plan || {};
  const registry = buildSkillCapabilityRegistry(data);
  const missingCapabilities = Array.isArray(payload.missingCapabilities)
    ? payload.missingCapabilities.map(normalizeSkillId).filter(Boolean)
    : buildCapabilityGapReport(missionPlan, registry).missing;
  const mode = String(payload.researchMode || payload.mode || "mock").toLowerCase() === "real" ? "real" : "mock";
  const resolutions = [];
  const researchRequests = [];
  for (const capability of missingCapabilities) {
    const draft = resolveRuntimeCapabilitySources({ capability, missionPlan });
    researchRequests.push(draft.researchPlan || {
      capability,
      query: draft.query || "",
      requiredCapability: "web_research",
    });
    let webResearch = null;
    try {
      webResearch = await executeSkillCapability(data, "web_research", {
        query: draft.query,
        limit: Number(payload.limit || 5),
        label: `Resolve capability source: ${capability}`,
        capability,
        missionPlan,
        intent: "capability_source_discovery",
      }, { mode });
    } catch (error) {
      webResearch = {
        error: {
          code: error.code || "WEB_RESEARCH_FAILED",
          message: error.message || "Web research failed.",
        },
      };
    }
    resolutions.push(resolveRuntimeCapabilitySources({
      capability,
      missionPlan,
      webResearchResult: webResearch,
    }));
  }
  const run = normalizeToolRun({
    tool: "skill_runtime:source_resolver",
    status: resolutions.some((item) => item.status === "resolved") ? "completed" : "blocked",
    input: {
      missingCapabilities,
      researchMode: mode,
      relationToPrevious: missionPlan.id || missionPlan.missionId || "",
    },
    output: {
      researchRequests,
      resolutions,
      policy: {
        externalInstallRequiresApproval: true,
        sourcePinningRequired: true,
        qaSmokeTestRequired: true,
      },
    },
  });
  run.updatedAt = now();
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(run);
  return {
    resolutions,
    toolRun: run,
  };
}

function skillExecutionModeForPlan(data = {}, skillId = "", options = {}) {
  const requested = String(options.mode || process.env.SKILL_EXECUTION_MODE || "").trim().toLowerCase();
  if (requested === "real" || requested === "mock") return requested;
  const integration = getProfileIntegrationConfig(normalizeProfile(data.profile || {}), skillId);
  if (String(integration.mode || "").toLowerCase() === "mock" && integration.enabled !== false) return "mock";
  return "real";
}

function buildMissionPlanSkillInput(mission = {}, plan = {}, skillId = "", options = {}) {
  const ownedTasks = (plan.tasks || []).filter((task) => {
    const worker = String(task.worker || task.stageKey || "").toLowerCase();
    if (skillId === "webapp_testing") return /qa|test|validation/.test(worker);
    if (["courier_notifications", "typefully_social"].includes(skillId)) return /cs|craft|customer|success/.test(worker);
    if (["document_office", "azure_document_intelligence", "firecrawl_web_access", "cloudflare_runtime", "remotion_video", "better_auth_identity", "composio_external_apps"].includes(skillId)) return /code|implementation|tool/.test(worker);
    return true;
  });
  const videoDurationSeconds = skillId === "remotion_video" ? resolveExpectedVideoDurationSeconds(mission, plan, options) : 0;
  const fps = Math.max(12, Math.min(60, Number(options.fps || 24)));
  const activePrompt = options.prompt || getActiveMissionPrompt(mission) || mission.founderInput || "";
  const primaryDeliverable = missionPlanPrimaryDeliverable(plan) || {};
  const primaryOutputFormat = String(primaryDeliverable.outputFormat || primaryDeliverable.format || "").trim().toLowerCase();
  return {
    missionId: mission.id || "",
    missionTitle: plan.missionTitle || mission.title || "",
    missionType: plan.missionType || mission.domain || "",
    prompt: activePrompt,
    currentRequest: activePrompt,
    skillId,
    requiredCapabilities: plan.requiredCapabilities || [],
    requiredPermissions: plan.requiredPermissions || [],
    blockingConfig: plan.blockingConfig || [],
    tasks: ownedTasks,
    deliverables: plan.deliverables || [],
    contextUsed: plan.contextUsed || {},
    ...(skillId === "image_generation"
      ? {
          title: primaryDeliverable.title || plan.missionTitle || mission.title || "Visual asset",
          description: primaryDeliverable.ownerVisibleResult || plan.understanding || plan.ceoReply || mission.goal || "",
          outputFormat: primaryOutputFormat || "png",
          format: primaryOutputFormat || "png",
          width: Number(primaryDeliverable.width || primaryDeliverable.size || options.width || 1024),
          height: Number(primaryDeliverable.height || primaryDeliverable.size || options.height || 1024),
        }
      : {}),
    ...(skillId === "remotion_video"
      ? {
          title: plan.videoBrief?.subject || plan.missionTitle || mission.title || "AI Product Video",
          subtitle: plan.videoBrief?.audience || plan.videoBrief?.style || plan.understanding || plan.ceoReply || mission.goal || "AI product explainer.",
          bullets: [
            ...(plan.tasks || []).map((task) => task.goal).filter(Boolean),
            ...(plan.deliverables || []).map((item) => item.ownerVisibleResult || item.title).filter(Boolean),
          ].slice(0, 4),
          videoBrief: plan.videoBrief || {},
          storyboard: plan.videoBrief?.storyboard || mission.designArtifact?.videoStoryboard || [],
          understanding: plan.understanding || "",
          fps,
          durationSeconds: videoDurationSeconds,
          requestedDurationSeconds: videoDurationSeconds,
          durationInFrames: fps * videoDurationSeconds,
        }
      : {}),
  };
}

function compactMissionPlanDeliverableForAudit(deliverable = {}) {
  return {
    type: normalizeMissionPlanDeliverableType(deliverable.type),
    title: String(deliverable.title || deliverable.ownerVisibleResult || deliverable.type || "").trim(),
    ownerVisibleResult: String(deliverable.ownerVisibleResult || "").trim(),
    outputFormat: String(deliverable.outputFormat || "").trim(),
    channel: String(deliverable.channel || "").trim(),
    sourceType: String(deliverable.sourceType || "").trim(),
    status: String(deliverable.status || "planned").trim(),
  };
}

function compactMissionPlanTaskForAudit(task = {}) {
  return {
    worker: String(task.worker || "").trim(),
    stageKey: String(task.stageKey || "").trim(),
    goal: String(task.goal || "").trim(),
    expectedOutput: String(task.expectedOutput || "").trim(),
    acceptanceCriteria: normalizeList(task.acceptanceCriteria).slice(0, 6),
  };
}

function buildSkillExecutionAuditSummary(run = {}, payload = {}) {
  const tasks = (payload.tasks || []).map(compactMissionPlanTaskForAudit).filter((task) => task.goal || task.worker || task.stageKey);
  const plannedDeliverables = (payload.deliverables || [])
    .map(compactMissionPlanDeliverableForAudit)
    .filter((item) => item.type || item.title || item.ownerVisibleResult);
  const acceptanceCriteria = [...new Set(tasks.flatMap((task) => task.acceptanceCriteria || []))].slice(0, 12);
  return {
    id: run.id,
    tool: run.tool,
    skillId: run.output?.skillId || String(run.tool || "").split(":")[1] || "",
    capabilityId: run.output?.skillId || String(run.tool || "").split(":")[1] || "",
    status: run.status,
    adapterMode: run.output?.adapterMode || "",
    summary: run.output?.ownerVisibleSummary || run.error || "",
    tasks,
    plannedDeliverables,
    acceptanceCriteria,
    updatedAt: run.updatedAt || run.createdAt || now(),
  };
}

function applySkillRunArtifactsToMission(mission = {}, runs = [], fallbackPlan = null) {
  if (!mission || typeof mission !== "object" || !Array.isArray(runs) || !runs.length) return mission;
  const remotionRun = runs.find((run) => (
    run?.tool === "skill:remotion_video:execute"
    && run.status === "completed"
    && run.output?.video?.outputLocation
  ));
  if (remotionRun) {
    const video = remotionRun.output.video;
    const outputLocation = path.resolve(String(video.outputLocation || ""));
    const outputDir = path.dirname(outputLocation);
    const fileName = path.basename(outputLocation);
    mission.delivery = {
      ...(mission.delivery || {}),
      status: "local_ready",
      outputDir,
      hasVideo: true,
      artifactHasVideo: true,
      videoPath: outputLocation,
      videoFileName: fileName,
      videoUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(fileName)}`,
      videoBytes: video.bytes || 0,
      videoRuntime: video.runtime || "remotion",
      videoFormat: video.format || "mp4",
      videoDurationSeconds: video.durationSeconds || 0,
      videoRequestedDurationSeconds: video.requestedDurationSeconds || resolveExpectedVideoDurationSeconds(mission, fallbackPlan || getMissionPlanForExecution(mission)),
      videoDurationInFrames: video.durationInFrames || 0,
      videoFps: video.fps || 0,
      generatedAt: now(),
    };
    mission.codeArtifact = {
      ...(mission.codeArtifact || {}),
      title: mission.title || "Video deliverable",
      generatedAt: mission.delivery.generatedAt,
      video: {
        ...video,
        outputLocation,
        outputDir,
        fileName,
        url: mission.delivery.videoUrl,
      },
    };
  }
  const imageRun = runs.find((run) => (
    run?.tool === "skill:image_generation:execute"
    && run.status === "completed"
    && (run.output?.deliverableManifest?.artifactPath || run.output?.image?.artifactPath)
  ));
  if (imageRun) {
    applyImageGenerationRunToMission(mission, imageRun, fallbackPlan);
  }
  const plan = getMissionPlanForExecution(mission) || fallbackPlan;
  if (Array.isArray(plan?.deliverables)) {
    plan.deliverables = plan.deliverables.map((item) => {
      const type = normalizeMissionPlanDeliverableType(item.type);
      const format = String(item.outputFormat || "").trim().toLowerCase();
      if (remotionRun && (["video", "mp4", "product_video"].includes(type) || ["mp4", "video"].includes(format))) {
        return {
          ...item,
          status: "completed",
          sourceType: item.sourceType || "remotion_video",
          artifactId: remotionRun?.id || item.artifactId || "",
        };
      }
      if (imageRun && (missionPlanDeliverableFamilyFromType(type) === "graphic" || ["png", "jpg", "jpeg", "svg", "image"].includes(format))) {
        return {
          ...item,
          status: "completed",
          sourceType: item.sourceType || "image_generation",
          artifactId: imageRun?.id || item.artifactId || "",
        };
      }
      return item;
    });
    mission.missionPlan = plan;
    if (mission.ceoDispatch?.missionPlan) mission.ceoDispatch.missionPlan = plan;
  }
  return mission;
}

function applyImageGenerationRunToMission(mission = {}, run = {}, fallbackPlan = null) {
  const output = run.output || {};
  const manifest = output.deliverableManifest || {};
  const image = output.image || {};
  const rawArtifactPath = manifest.artifactPath || image.artifactPath || "";
  const artifactPath = rawArtifactPath ? path.resolve(String(rawArtifactPath)) : "";
  if (!artifactPath || !isAllowedMissionArtifactPath(artifactPath) || !fs.existsSync(artifactPath) || !fs.statSync(artifactPath).isFile()) {
    return mission;
  }
  const outputDir = path.dirname(artifactPath);
  const fileName = path.basename(artifactPath);
  const format = normalizeSkillId(manifest.outputFormat || image.format || path.extname(fileName).slice(1) || "image");
  const bytes = Number(image.bytes || manifest.files?.[0]?.bytes || fs.statSync(artifactPath).size || 0);
  const manifestPath = manifest.manifestPath ? path.resolve(String(manifest.manifestPath)) : "";
  const manifestFileName = manifest.manifestFileName || (manifestPath ? path.basename(manifestPath) : "");
  const imageUrl = `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(fileName)}`;
  const manifestUrl = manifestFileName ? `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(manifestFileName)}` : "";
  const plan = getMissionPlanForExecution(mission) || fallbackPlan || {};
  const deliverable = missionPlanPrimaryDeliverable(plan) || {};
  const title = deliverable.title || plan.missionTitle || mission.title || "Visual asset";
  const generatedAt = manifest.generatedAt || now();
  const graphic = {
    title,
    artifactPath,
    artifactFileName: fileName,
    artifactUrl: imageUrl,
    outputDir,
    format,
    bytes,
    prompt: image.prompt || manifest.prompt || "",
    renderer: "image_generation",
    skillRunId: run.id || "",
    manifestPath,
    manifestFileName,
    manifestUrl,
    generatedAt,
    ...(format === "svg"
      ? { svgPath: artifactPath, svgFileName: fileName, svgUrl: imageUrl, svgBytes: bytes }
      : {}),
    ...(format === "png"
      ? { pngPath: artifactPath, pngFileName: fileName, pngUrl: imageUrl, pngBytes: bytes }
      : {}),
  };
  mission.delivery = {
    ...(mission.delivery || {}),
    status: "local_ready",
    outputDir,
    hasGraphic: false,
    artifactHasGraphic: true,
    graphicImagePath: artifactPath,
    graphicImageFileName: fileName,
    graphicImageUrl: imageUrl,
    graphicImageBytes: bytes,
    graphicPrimaryFormat: format,
    graphicRuntime: "image_generation",
    graphicFormat: format,
    graphicManifestPath: manifestPath,
    graphicManifestFileName: manifestFileName,
    graphicManifestUrl: manifestUrl,
    ...(format === "svg"
      ? { graphicSvgPath: artifactPath, graphicSvgFileName: fileName, graphicSvgUrl: imageUrl, graphicSvgBytes: bytes }
      : {}),
    ...(format === "png"
      ? { graphicPngPath: artifactPath, graphicPngFileName: fileName, graphicPngUrl: imageUrl, graphicPngBytes: bytes }
      : {}),
    generatedAt,
  };
  mission.codeArtifact = {
    ...(mission.codeArtifact || {}),
    id: mission.codeArtifact?.id || id("code"),
    missionId: mission.id,
    title: mission.codeArtifact?.title || `${title} Visual Asset`,
    summary: `Code Agent executed the registered image_generation capability and recorded ${fileName}.`,
    generatedAt,
    graphic,
    skillRunId: run.id || "",
  };
  return mission;
}

async function executeMissionPlanCapabilityAdapters(data = {}, mission = {}, plan = {}, options = {}) {
  let skillIds = skillIdsFromMissionPlan(plan);
  const runs = [];
  const payloadsByRunId = new Map();
  const missingSkillIds = skillIds.filter((skillId) => !getSkillCapabilityById(data, skillId));
  if (missingSkillIds.length && options.acquireMissingCapabilities !== false) {
    const acquisitionResult = await executeCapabilityAcquisitionLifecycle(data, {
      missionPlan: plan,
      missingCapabilities: missingSkillIds,
      researchMode: options.researchMode || "mock",
      mode: options.capabilityAcquisitionMode || "local_scaffold",
      rootDir: options.capabilityAcquisitionRootDir,
      allowExternalInstall: Boolean(options.allowExternalInstall),
      overwrite: Boolean(options.overwriteAcquiredCapabilities),
      installedBy: "Code Agent",
    });
    runs.push(acquisitionResult.toolRun);
    payloadsByRunId.set(acquisitionResult.toolRun.id, {
      tasks: acquisitionResult.acquisitionPlan?.tasks || [],
      deliverables: acquisitionResult.acquisitionPlan?.deliverables || [],
      acceptanceCriteria: acquisitionResult.acquisitionPlan?.acceptanceCriteria || [],
    });
    if (mission && typeof mission === "object") {
      mission.capabilityAcquisition = {
        status: acquisitionResult.lifecycle.status,
        missingCapabilities: missingSkillIds,
        toolRunId: acquisitionResult.toolRun.id,
        postGap: acquisitionResult.postGap,
        updatedAt: now(),
      };
    }
    if (acquisitionResult.lifecycle.status !== "completed" || acquisitionResult.postGap?.status !== "ready") {
      if (mission && typeof mission === "object") {
        mission.status = "blocked";
        mission.updatedAt = now();
        mission.skillExecutions = runs.map((run) => buildSkillExecutionAuditSummary(run, payloadsByRunId.get(run.id) || {}));
      }
      return runs;
    }
    skillIds = skillIdsFromMissionPlan(plan);
  }
  for (const skillId of skillIds) {
    const mode = skillExecutionModeForPlan(data, skillId, options);
    const payload = buildMissionPlanSkillInput(mission, plan, skillId, options);
    const result = await executeSkillCapability(data, skillId, payload, { mode });
    runs.push(result.toolRun);
    payloadsByRunId.set(result.toolRun.id, payload);
  }
  if (mission && typeof mission === "object" && runs.length) {
    mission.skillExecutions = runs.map((run) => buildSkillExecutionAuditSummary(run, payloadsByRunId.get(run.id) || {}));
    applySkillRunArtifactsToMission(mission, runs, plan);
    mission.updatedAt = now();
  }
  return runs;
}

function updateSkillIntegrationConfig(data = {}, skillId = "", patch = {}) {
  const normalizedId = normalizeSkillId(skillId);
  if (!getSkillCapabilityById(data, normalizedId)) {
    const error = new Error("Skill capability not found");
    error.statusCode = 404;
    error.code = "SKILL_NOT_FOUND";
    throw error;
  }
  const profile = normalizeProfile(data.profile || {});
  const current = profile.integrations?.[normalizedId] || {};
  const hasExplicitEnabled = Object.prototype.hasOwnProperty.call(patch, "enabled");
  const next = {
    ...current,
    enabled: hasExplicitEnabled ? !(patch.enabled === false || patch.enabled === "false") : current.enabled !== false,
    mode: String(patch.mode || current.mode || "real").trim().toLowerCase(),
    accountLabel: String(patch.accountLabel ?? current.accountLabel ?? "").trim(),
    endpoint: String(patch.endpoint ?? current.endpoint ?? "").trim(),
    searchEndpoint: String(patch.searchEndpoint ?? current.searchEndpoint ?? "").trim(),
    indexName: String(patch.indexName ?? current.indexName ?? "").trim(),
    accountId: String(patch.accountId ?? current.accountId ?? "").trim(),
    projectId: String(patch.projectId ?? current.projectId ?? "").trim(),
    orgId: String(patch.orgId ?? current.orgId ?? "").trim(),
    tenantId: String(patch.tenantId ?? current.tenantId ?? "").trim(),
    delegatedUser: String(patch.delegatedUser ?? current.delegatedUser ?? "").trim(),
    webhookUrl: String(patch.webhookUrl ?? current.webhookUrl ?? "").trim(),
    defaultRecipient: String(patch.defaultRecipient ?? current.defaultRecipient ?? "").trim(),
    provider: String(patch.provider ?? current.provider ?? "").trim(),
    extra: patch.extra && typeof patch.extra === "object" && !Array.isArray(patch.extra) ? patch.extra : current.extra || {},
    updatedAt: now(),
  };
  for (const secretKey of ["apiKey", "accessToken", "refreshToken", "clientId", "clientSecret", "searchKey", "serviceAccountJson"]) {
    if (Object.prototype.hasOwnProperty.call(patch, secretKey) && patch[secretKey] && patch[secretKey] !== "<configured>") {
      next[secretKey] = String(patch[secretKey]).trim();
    } else if (current[secretKey]) {
      next[secretKey] = current[secretKey];
    }
  }
  profile.integrations = {
    ...(profile.integrations || {}),
    [normalizedId]: next,
  };
  data.profile = normalizeProfile(profile);
  return getSkillCapabilityById(data, normalizedId);
}

function agentRunId(missionId, stageKey) {
  return `agentrun_${missionId}_${stageKey}`;
}

function getAgentStage(stageKey) {
  return agentRunStages.find((stage) => stage.key === stageKey);
}

function getMissionWorker(mission, role) {
  return (mission.workers || []).find((worker) => worker.role === role) || null;
}

function stageKeysFromMissionPlan(plan = {}) {
  return [...new Set(
    (Array.isArray(plan?.tasks) ? plan.tasks : [])
      .map((task) => normalizeDispatchStage(task.stageKey || task.worker || task.agent))
      .filter(Boolean),
  )];
}

function workOrdersFromMissionPlan(plan = {}) {
  return missionPlanToWorkOrders(plan);
}

function getMissionWorkOrder(mission, stageKey) {
  const normalizedStage = normalizeDispatchStage(stageKey);
  return workOrdersFromMissionPlan(getMissionPlanForExecution(mission))
    .find((order) => order.stageKey === normalizedStage);
}

function buildAgentRunInput(mission, stage) {
  const worker = getMissionWorker(mission, stage.role);
  const workOrder = getMissionWorkOrder(mission, stage.key);
  return {
    missionId: mission.id,
    missionTitle: mission.title,
    missionStatus: mission.status,
    domain: mission.domain,
    goal: mission.goal,
    stageKey: stage.key,
    role: stage.role,
    agent: stage.agent,
    capability: getAgentCapability(stage.key),
    workOrder,
    contextResolution: mission.ceoDispatch?.contextResolution || null,
    taskGoal: worker?.taskGoal || "",
    acceptanceCriteria: worker?.acceptanceCriteria || [],
    outputDir: ["code", "qa"].includes(stage.key) ? getMissionCodexWorkdir(mission) : "",
    dependencies: {
      design: Boolean(mission.designArtifact),
      code: Boolean(mission.codeArtifact),
      qa: Boolean(mission.qaArtifact),
      cs: Boolean(mission.csArtifact),
    },
  };
}

function buildAgentRunOutput(mission, stage, artifact) {
  const worker = getMissionWorker(mission, stage.role);
  return {
    artifactId: artifact?.id || null,
    artifactTitle: artifact?.title || null,
    workerOutput: worker?.output || [],
    summary: artifact?.summary || "",
  };
}

function normalizeAgentRun(run = {}) {
  const stage = getAgentStage(run.stageKey) || agentRunStages.find((item) => item.role === run.role) || agentRunStages[0];
  return {
    id: String(run.id || agentRunId(run.missionId || "unknown", stage.key)),
    missionId: String(run.missionId || ""),
    missionTitle: String(run.missionTitle || ""),
    stageKey: stage.key,
    endpoint: String(run.endpoint || stage.endpoint),
    role: String(run.role || stage.role),
    agent: String(run.agent || stage.agent),
    status: ["queued", "running", "done", "failed"].includes(run.status) ? run.status : "queued",
    attempts: Number(run.attempts || 0),
    maxRetries: Number(run.maxRetries || 2),
    input: run.input || {},
    output: run.output || null,
    logs: Array.isArray(run.logs) ? run.logs : [],
    error: run.error || null,
    createdAt: run.createdAt || now(),
    updatedAt: run.updatedAt || run.createdAt || now(),
    startedAt: run.startedAt || null,
    endedAt: run.endedAt || null,
    latencyMs: Number.isFinite(Number(run.latencyMs)) ? Number(run.latencyMs) : null,
  };
}

function createQueuedAgentRun(mission, stage, status = "queued") {
  return normalizeAgentRun({
    id: agentRunId(mission.id, stage.key),
    missionId: mission.id,
    missionTitle: mission.title,
    stageKey: stage.key,
    endpoint: stage.endpoint,
    role: stage.role,
    agent: stage.agent,
    status,
    input: buildAgentRunInput(mission, stage),
    logs: [{ at: now(), level: "info", message: `${stage.role} queued` }],
    createdAt: now(),
    updatedAt: now(),
  });
}

function isToolMission(mission = {}) {
  return false;
}

function getMissionStageKeys(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  if (!plan) return [];
  const planKeys = stageKeysFromMissionPlan(plan);
  if (planKeys.length) return planKeys;
  if (missionPlanHasStructuredDeliverables(plan) || Array.isArray(plan?.tasks)) return [];
  return [];
}

function getMissionStages(mission = {}) {
  return getMissionStageKeys(mission)
    .map((key) => getAgentStage(key))
    .filter(Boolean);
}

function ensureAgentRunsForMission(data, mission) {
  if (!Array.isArray(data.agentRuns)) data.agentRuns = [];
  const normalizedMission = normalizeMission(mission);
  if (isToolMission(normalizedMission)) return [];
  const added = [];
  for (const stage of getMissionStages(normalizedMission)) {
    const existingIndex = data.agentRuns.findIndex(
      (run) => run.missionId === normalizedMission.id && run.stageKey === stage.key,
    );
    if (existingIndex !== -1) {
      data.agentRuns[existingIndex] = normalizeAgentRun({
        ...data.agentRuns[existingIndex],
        missionTitle: normalizedMission.title,
        input: buildAgentRunInput(normalizedMission, stage),
      });
      continue;
    }
    const status = normalizedMission[stage.artifactKey] || getMissionWorker(normalizedMission, stage.role)?.status === "done"
      ? "done"
      : "queued";
    const run = createQueuedAgentRun(normalizedMission, stage, status);
    if (status === "done") {
      run.startedAt = normalizedMission.createdAt;
      run.endedAt = normalizedMission.updatedAt;
      run.latencyMs = 0;
      run.output = buildAgentRunOutput(normalizedMission, stage, normalizedMission[stage.artifactKey]);
      run.logs.push({ at: run.endedAt, level: "info", message: `${stage.role} backfilled as done` });
    }
    data.agentRuns.unshift(run);
    added.push(run);
  }
  return added;
}

function ensureAgentRunsForAllMissions(data) {
  if (!Array.isArray(data.agentRuns)) data.agentRuns = [];
  for (const mission of data.missions || []) {
    ensureAgentRunsForMission(data, mission);
  }
  data.agentRuns = data.agentRuns.map(normalizeAgentRun);
  return data.agentRuns;
}

function startAgentRun(data, mission, stageKey) {
  const stage = getAgentStage(stageKey);
  if (!stage) throw new Error(`Unknown agent stage: ${stageKey}`);
  ensureAgentRunsForMission(data, mission);
  const index = data.agentRuns.findIndex((run) => run.missionId === mission.id && run.stageKey === stage.key);
  if (index === -1) {
    const error = new Error(`${stage.role} is not queued for this MissionPlan.`);
    error.statusCode = 409;
    error.code = "AGENT_RUN_NOT_QUEUED";
    throw error;
  }
  const run = normalizeAgentRun(data.agentRuns[index]);
  run.status = "running";
  run.attempts += 1;
  run.startedAt = now();
  run.endedAt = null;
  run.latencyMs = null;
  run.error = null;
  run.input = buildAgentRunInput(mission, stage);
  run.updatedAt = run.startedAt;
  run.logs.push({ at: run.startedAt, level: "info", message: `${stage.role} started attempt ${run.attempts}` });
  data.agentRuns[index] = run;
  return run;
}

function completeAgentRun(data, run, mission, artifact) {
  const stage = getAgentStage(run.stageKey);
  const endedAt = now();
  const started = run.startedAt ? new Date(run.startedAt).getTime() : new Date(endedAt).getTime();
  run.status = "done";
  run.endedAt = endedAt;
  run.updatedAt = endedAt;
  run.latencyMs = Math.max(0, new Date(endedAt).getTime() - started);
  run.output = buildAgentRunOutput(mission, stage, artifact);
  run.error = null;
  run.logs.push({ at: endedAt, level: "info", message: `${stage.role} completed` });
  const index = data.agentRuns.findIndex((item) => item.id === run.id);
  if (index !== -1) data.agentRuns[index] = normalizeAgentRun(run);
  return run;
}

function failAgentRun(data, run, error) {
  const endedAt = now();
  const started = run.startedAt ? new Date(run.startedAt).getTime() : new Date(endedAt).getTime();
  run.status = "failed";
  run.endedAt = endedAt;
  run.updatedAt = endedAt;
  run.latencyMs = Math.max(0, new Date(endedAt).getTime() - started);
  run.error = {
    message: error?.message || "Agent run failed",
    stack: error?.stack || "",
  };
  run.logs.push({ at: endedAt, level: "error", message: run.error.message });
  const index = data.agentRuns.findIndex((item) => item.id === run.id);
  if (index !== -1) data.agentRuns[index] = normalizeAgentRun(run);
  return run;
}

function stringArraySchema() {
  return { type: "array", items: { type: "string" } };
}

function stageArtifactSchema(stageKey) {
  const wireframeBlock = {
    type: "object",
    properties: {
      title: { type: "string" },
      hint: { type: "string" },
    },
    required: ["title", "hint"],
    additionalProperties: false,
  };
  const schemas = {
    design: {
      type: "object",
      properties: {
        title: { type: "string" },
        summary: { type: "string" },
        userFlow: stringArraySchema(),
        screens: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              purpose: { type: "string" },
              sections: stringArraySchema(),
            },
            required: ["name", "purpose", "sections"],
            additionalProperties: false,
          },
        },
        components: stringArraySchema(),
        states: stringArraySchema(),
        wireframe: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              blocks: { type: "array", items: wireframeBlock },
            },
            required: ["label", "blocks"],
            additionalProperties: false,
          },
        },
        handoffToCode: stringArraySchema(),
      },
      required: ["title", "summary", "userFlow", "screens", "components", "states", "wireframe", "handoffToCode"],
      additionalProperties: false,
    },
    code: {
      type: "object",
      properties: {
        title: { type: "string" },
        summary: { type: "string" },
        architecture: stringArraySchema(),
        dataModels: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              fields: stringArraySchema(),
            },
            required: ["name", "fields"],
            additionalProperties: false,
          },
        },
        apiRoutes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              method: { type: "string" },
              path: { type: "string" },
              purpose: { type: "string" },
            },
            required: ["method", "path", "purpose"],
            additionalProperties: false,
          },
        },
        filePlan: {
          type: "array",
          items: {
            type: "object",
            properties: {
              file: { type: "string" },
              changes: stringArraySchema(),
            },
            required: ["file", "changes"],
            additionalProperties: false,
          },
        },
        milestones: stringArraySchema(),
        handoffToQa: stringArraySchema(),
      },
      required: ["title", "summary", "architecture", "dataModels", "apiRoutes", "filePlan", "milestones", "handoffToQa"],
      additionalProperties: false,
    },
    qa: {
      type: "object",
      properties: {
        title: { type: "string" },
        summary: { type: "string" },
        acceptanceTests: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              given: { type: "string" },
              expected: { type: "string" },
              priority: { type: "string" },
            },
            required: ["title", "given", "expected", "priority"],
            additionalProperties: false,
          },
        },
        edgeCases: stringArraySchema(),
        riskChecks: stringArraySchema(),
        regressionCandidates: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              question: { type: "string" },
              expectedIntent: { type: "string" },
              expectedRoute: { type: "string" },
              expectedReplyIncludes: stringArraySchema(),
            },
            required: ["id", "question", "expectedIntent", "expectedRoute", "expectedReplyIncludes"],
            additionalProperties: false,
          },
        },
        releaseGate: stringArraySchema(),
      },
      required: ["title", "summary", "acceptanceTests", "edgeCases", "riskChecks", "regressionCandidates", "releaseGate"],
      additionalProperties: false,
    },
    cs: {
      type: "object",
      properties: {
        title: { type: "string" },
        summary: { type: "string" },
        feedbackSignals: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              value: { type: "string" },
              detail: { type: "string" },
              tone: { type: "string" },
            },
            required: ["label", "value", "detail", "tone"],
            additionalProperties: false,
          },
        },
        bugReports: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              source: { type: "string" },
              priority: { type: "string" },
              reproduction: { type: "string" },
              expected: { type: "string" },
              actual: { type: "string" },
              owner: { type: "string" },
            },
            required: ["id", "title", "source", "priority", "reproduction", "expected", "actual", "owner"],
            additionalProperties: false,
          },
        },
        featureRequests: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              source: { type: "string" },
              priority: { type: "string" },
              userStory: { type: "string" },
              businessValue: { type: "string" },
              acceptanceCriteria: stringArraySchema(),
              suggestedWorker: { type: "string" },
            },
            required: ["id", "title", "source", "priority", "userStory", "businessValue", "acceptanceCriteria", "suggestedWorker"],
            additionalProperties: false,
          },
        },
        recommendedMissions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              reason: { type: "string" },
              dispatchTo: { type: "string" },
              acceptanceCriteria: stringArraySchema(),
            },
            required: ["title", "reason", "dispatchTo", "acceptanceCriteria"],
            additionalProperties: false,
          },
        },
        nextActions: stringArraySchema(),
        handoffToCeo: stringArraySchema(),
      },
      required: ["title", "summary", "feedbackSignals", "bugReports", "featureRequests", "recommendedMissions", "nextActions", "handoffToCeo"],
      additionalProperties: false,
    },
  };
  return schemas[stageKey];
}

function ceoDispatchSchema() {
  throw new Error("Deprecated CEO dispatch schema disabled. Use missionPlanSchema.");
}

function missionPlanSchema() {
  return {
    type: "object",
    properties: {
      planVersion: { type: "string" },
      missionTitle: { type: "string" },
      missionType: { type: "string" },
      understanding: { type: "string" },
      relationToPrevious: { type: "string" },
      shouldCreateNewMission: { type: "boolean" },
      requiresUserInput: { type: "boolean" },
      priority: { type: "string" },
      ceoReply: { type: "string" },
      requiredCapabilities: stringArraySchema(),
      requiredPermissions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            capabilityId: { type: "string" },
            permission: { type: "string" },
            actorEmail: { type: "string" },
            role: { type: "string" },
            requiresTwoFactor: { type: "boolean" },
            twoFactorEnabled: { type: "boolean" },
            reason: { type: "string" },
          },
          required: ["capabilityId", "permission", "actorEmail", "role", "requiresTwoFactor", "twoFactorEnabled", "reason"],
          additionalProperties: false,
        },
      },
      blockingConfig: stringArraySchema(),
      missingInformation: stringArraySchema(),
      contextUsed: {
        type: "object",
        properties: {
          currentMissionId: { type: "string" },
          artifactIds: stringArraySchema(),
          dataSourceIds: stringArraySchema(),
          recipients: stringArraySchema(),
          assumptions: stringArraySchema(),
        },
        required: ["currentMissionId", "artifactIds", "dataSourceIds", "recipients", "assumptions"],
        additionalProperties: false,
      },
      inputs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            source: { type: "string" },
            required: { type: "boolean" },
            status: { type: "string" },
          },
          required: ["name", "source", "required", "status"],
          additionalProperties: false,
        },
      },
      tasks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            worker: { type: "string" },
            stageKey: { type: "string" },
            goal: { type: "string" },
            inputs: stringArraySchema(),
            expectedOutput: { type: "string" },
            acceptanceCriteria: stringArraySchema(),
            dependsOn: stringArraySchema(),
            reason: { type: "string" },
          },
          required: ["worker", "stageKey", "goal", "inputs", "expectedOutput", "acceptanceCriteria", "dependsOn", "reason"],
          additionalProperties: false,
        },
      },
      deliverables: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            type: { type: "string" },
            title: { type: "string" },
            ownerVisibleResult: { type: "string" },
            outputFormat: { type: "string" },
            channel: { type: "string" },
            recipient: { type: "string" },
            artifactId: { type: "string" },
            sourceType: { type: "string" },
            watchRule: { type: "string" },
            outputLimit: { type: "number" },
            cadence: {
              type: "object",
              properties: {
                value: { type: "number" },
                unit: { type: "string" },
                timeOfDay: { type: "string" },
              },
              required: ["value", "unit", "timeOfDay"],
              additionalProperties: false,
            },
            status: { type: "string" },
          },
          required: ["type", "title", "ownerVisibleResult", "channel", "recipient", "artifactId", "sourceType", "watchRule", "outputLimit", "cadence", "status"],
          additionalProperties: false,
        },
      },
      videoBrief: {
        type: "object",
        properties: {
          subject: { type: "string" },
          audience: { type: "string" },
          style: { type: "string" },
          tone: { type: "string" },
          mustInclude: stringArraySchema(),
          mustNotInclude: stringArraySchema(),
          storyboard: {
            type: "array",
            items: {
              type: "object",
              properties: {
                kicker: { type: "string" },
                title: { type: "string" },
                body: { type: "string" },
                cards: stringArraySchema(),
                visualType: { type: "string" },
                motion: { type: "string" },
                imagePrompt: { type: "string" },
                accent: { type: "string" },
              },
              required: ["kicker", "title", "body", "cards", "visualType", "motion", "imagePrompt", "accent"],
              additionalProperties: false,
            },
          },
        },
        required: ["subject", "audience", "style", "tone", "mustInclude", "mustNotInclude", "storyboard"],
        additionalProperties: false,
      },
    },
    required: [
      "planVersion",
      "missionTitle",
      "missionType",
      "understanding",
      "relationToPrevious",
      "shouldCreateNewMission",
      "requiresUserInput",
      "priority",
      "ceoReply",
      "requiredCapabilities",
      "requiredPermissions",
      "blockingConfig",
      "missingInformation",
      "contextUsed",
      "inputs",
      "tasks",
      "deliverables",
    ],
    additionalProperties: false,
  };
}

function missionPlanCritiqueSchema() {
  return {
    type: "object",
    properties: {
      status: { type: "string" },
      shouldReplan: { type: "boolean" },
      summary: { type: "string" },
      issues: {
        type: "array",
        items: {
          type: "object",
          properties: {
            code: { type: "string" },
            severity: { type: "string" },
            message: { type: "string" },
            target: { type: "string" },
          },
          required: ["code", "severity", "message", "target"],
          additionalProperties: false,
        },
      },
    },
    required: ["status", "shouldReplan", "summary", "issues"],
    additionalProperties: false,
  };
}

function inboxClassificationSchema() {
  return {
    type: "object",
    properties: {
      category: { type: "string" },
      priority: { type: "string" },
      summary: { type: "string" },
      suggestedAction: { type: "string" },
      shouldDispatch: { type: "boolean" },
      confidence: { type: "number" },
    },
    required: ["category", "priority", "summary", "suggestedAction", "shouldDispatch", "confidence"],
    additionalProperties: false,
  };
}

function extractOpenAiText(payload) {
  if (payload.output_text) return payload.output_text;
  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (content.text) return content.text;
    }
  }
  return "";
}

function extractGeminiText(payload) {
  for (const candidate of payload.candidates || []) {
    for (const part of candidate.content?.parts || []) {
      if (part.text) return part.text;
    }
  }
  return "";
}

function toGeminiSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const cleaned = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "additionalProperties") continue;
    cleaned[key] = toGeminiSchema(value);
  }
  return cleaned;
}

function isModelGatewayStrict(env = process.env) {
  const value = String(env.MODEL_GATEWAY_ENFORCEMENT || env.APP_MODEL_GATEWAY_ENFORCEMENT || MODEL_GATEWAY_ENFORCEMENT || "").toLowerCase();
  return ["1", "true", "strict", "enforce", "enforced"].includes(value);
}

function estimateModelGatewayTokens(payload = {}) {
  const inputText = [
    payload.system,
    payload.user,
    payload.inputText,
    payload.schema ? JSON.stringify(payload.schema) : "",
  ].filter(Boolean).join("\n\n");
  const outputText = [
    payload.outputText,
    payload.outputJson ? JSON.stringify(payload.outputJson) : "",
  ].filter(Boolean).join("\n\n");
  const inputEstimate = estimateMissionTokens({
    prompt: inputText,
    context: payload.contextText || "",
    attachments: payload.attachments || [],
  });
  const outputEstimate = estimateMissionTokens({ prompt: outputText });
  const estimatedTotalTokens = Math.max(
    1,
    Math.ceil(Number(payload.estimatedTokens || 0))
      || inputEstimate.estimatedTotalTokens + outputEstimate.promptTokens,
  );
  return {
    ...inputEstimate,
    outputTokens: outputEstimate.promptTokens,
    estimatedTotalTokens,
  };
}

function preflightModelGateway(data, payload = {}, options = {}) {
  if (!data || typeof data !== "object") {
    return {
      mode: "skipped",
      reason: "no_runtime_data",
      estimate: estimateModelGatewayTokens(payload),
    };
  }
  const env = options.env || process.env;
  const estimate = estimateModelGatewayTokens(payload);
  const accountControl = publicAccountControlState(data, { env });
  const enterpriseSecurity = validateEnterpriseModelRequest(data, payload, { env });
  const accounting = routeModelGatewayAccounting(enterpriseSecurity);
  const blockers = [...(accountControl.runtimeLicense?.blockers || [])];
  const accountId = data.accountControl?.account?.accountId || "";
  const banned = Boolean(accountId && (data.adminControl?.users || []).some((user) => user.accountId === accountId && user.status === "banned"));
  if (banned) {
    const error = new Error("Account is banned by admin");
    error.statusCode = 403;
    error.code = "MODEL_GATEWAY_ACCOUNT_BANNED";
    error.details = {
      accountId,
      provider: payload.provider || "",
      model: payload.model || "",
      reason: payload.reason || payload.label || "model_call",
    };
    throw error;
  }
  const strict = isModelGatewayStrict(env);
  if (accounting.shouldConsumePlatformTokens && estimate.estimatedTotalTokens > accountControl.quota.remainingTokens) {
    const error = new Error("Token quota exhausted before model call");
    error.statusCode = 402;
    error.code = "MODEL_GATEWAY_TOKEN_QUOTA_EXHAUSTED";
    error.details = {
      requestedTokens: estimate.estimatedTotalTokens,
      remainingTokens: accountControl.quota.remainingTokens,
      provider: payload.provider || "",
      model: payload.model || "",
      reason: payload.reason || payload.label || "model_call",
    };
    throw error;
  }
  const entitlementCheck = accounting.shouldConsumePlatformTokens ? checkPlanEntitlements(accountControl.subscription?.plan || "free", {
    skillIds: payload.requiredCapabilities || payload.skillIds || [],
    features: payload.features || [],
    attachmentBytes: payload.attachmentBytes || 0,
    attachmentCount: payload.attachmentCount || 0,
    createsWatchMission: payload.createsWatchMission,
    watchMissionCount: payload.watchMissionCount || 0,
    videoSeconds: payload.videoSeconds || 0,
    createsVideoTask: payload.createsVideoTask,
    videoTasksThisMonth: payload.videoTasksThisMonth || 0,
    createsAppBuild: payload.createsAppBuild,
    appBuildsThisMonth: payload.appBuildsThisMonth || 0,
  }) : { issues: [] };
  if (entitlementCheck.issues.length) {
    const error = new Error("Model gateway blocked by subscription plan entitlements");
    error.statusCode = 402;
    error.code = "MODEL_GATEWAY_PLAN_ENTITLEMENT_BLOCKED";
    error.details = {
      blockers: entitlementCheck.issues.map((issue) => issue.code),
      entitlementIssues: entitlementCheck.issues,
      provider: payload.provider || "",
      model: payload.model || "",
      reason: payload.reason || payload.label || "model_call",
      };
    throw error;
  }
  const cost = accounting.shouldConsumePlatformTokens
    ? estimateModelCostCny(payload.provider || "deepseek", estimate.estimatedTotalTokens)
    : {
        estimatedCostCny: accounting.estimatedCostCny,
        unitCostCnyPerMTok: 0,
      };
  const highCostTokenThreshold = Math.max(1, Number(env.MODEL_GATEWAY_HIGH_COST_TOKEN_THRESHOLD || 80000));
  const highCostCnyThreshold = Math.max(0.01, Number(env.MODEL_GATEWAY_HIGH_COST_CNY_THRESHOLD || 5));
  const highCostReasons = [];
  if (accounting.shouldConsumePlatformTokens && estimate.estimatedTotalTokens >= highCostTokenThreshold) highCostReasons.push("TOKEN_COST_THRESHOLD");
  if (accounting.shouldConsumePlatformTokens && cost.estimatedCostCny >= highCostCnyThreshold) highCostReasons.push("MODEL_COST_THRESHOLD");
  const highCost = {
    required: highCostReasons.length > 0,
    confirmed: Boolean(payload.confirmHighCost || payload.costConfirmed),
    reasons: highCostReasons,
    tokenThreshold: highCostTokenThreshold,
    costCnyThreshold: highCostCnyThreshold,
  };
  if (highCost.required && !highCost.confirmed) {
    const error = new Error("High cost model call requires confirmation");
    error.statusCode = 409;
    error.code = "MODEL_GATEWAY_HIGH_COST_CONFIRMATION_REQUIRED";
    error.details = {
      estimate,
      cost,
      highCost,
      provider: payload.provider || "",
      model: payload.model || "",
      reason: payload.reason || payload.label || "model_call",
    };
    throw error;
  }
  if (strict && blockers.length) {
    const error = new Error("Model gateway blocked by account, device, or quota requirements");
    error.statusCode = 403;
    error.code = "MODEL_GATEWAY_PREFLIGHT_BLOCKED";
    error.details = {
      blockers,
      provider: payload.provider || "",
      model: payload.model || "",
      reason: payload.reason || payload.label || "model_call",
      enforcement: "strict",
    };
    throw error;
  }
  return {
    mode: strict ? "strict" : "advisory",
    estimate,
    cost,
    highCost,
    enterpriseSecurity,
    accounting,
    accountControl,
    blockers,
  };
}

function recordModelGatewayUsage(data, payload = {}, options = {}) {
  if (!data || typeof data !== "object") {
    return {
      mode: "skipped",
      reason: "no_runtime_data",
      estimate: estimateModelGatewayTokens(payload),
    };
  }
  const env = options.env || process.env;
  const estimate = estimateModelGatewayTokens(payload);
  const tokens = Math.max(1, estimate.estimatedTotalTokens);
  const enterpriseSecurity = validateEnterpriseModelRequest(data, payload, { env });
  const accounting = routeModelGatewayAccounting(enterpriseSecurity);
  const cost = accounting.shouldConsumePlatformTokens
    ? estimateModelCostCny(payload.provider || "deepseek", tokens)
    : {
        estimatedCostCny: accounting.estimatedCostCny,
        unitCostCnyPerMTok: 0,
      };
  const accountControl = accounting.shouldConsumePlatformTokens
    ? consumeAccountTokens(data, {
        tokens,
        reason: payload.reason || payload.label || "model_call",
        missionId: payload.missionId || "",
      }, { env })
    : publicAccountControlState(data, { env });
  const accountId = data.accountControl?.account?.accountId || "";
  data.modelGateway = data.modelGateway || {};
  data.modelGateway.calls = [
    {
      id: id("model_call"),
      accountId,
      provider: payload.provider || "",
      model: payload.model || "",
      label: payload.label || "",
      reason: payload.reason || payload.label || "model_call",
      missionId: payload.missionId || "",
      tokens,
      estimatedCostCny: cost.estimatedCostCny,
      unitCostCnyPerMTok: cost.unitCostCnyPerMTok,
      enforcement: accounting.enforcement || (isModelGatewayStrict(env) ? "strict" : "advisory"),
      providerSource: accounting.providerSource,
      billableToLamboo: accounting.billableToLamboo,
      enterpriseSecurityMode: enterpriseSecurity.mode,
      createdAt: now(),
    },
    ...(Array.isArray(data.modelGateway.calls) ? data.modelGateway.calls : []),
  ].slice(0, 300);
  return {
    estimate,
    tokens,
    cost,
    enterpriseSecurity,
    accounting,
    accountControl,
  };
}

async function withModelGateway(data, payload = {}, fn, options = {}) {
  const preflight = preflightModelGateway(data, payload, options);
  return modelGatewayRequestContext.run({
    data,
    payload,
    enterpriseSecurity: preflight.enterpriseSecurity || null,
    accounting: preflight.accounting || null,
    env: options.env || process.env,
  }, async () => {
    const output = await fn();
    recordModelGatewayUsage(data, {
      ...payload,
      outputJson: output && typeof output === "object" ? output : null,
      outputText: typeof output === "string" ? output : "",
    }, options);
    return output;
  });
}

function activeModelProviderConfig(provider = "") {
  const id = String(provider || "").toLowerCase();
  const store = modelGatewayRequestContext.getStore() || {};
  const data = store.data || {};
  const env = store.env || process.env;
  const security = normalizeEnterpriseSecurityConfig(data, env);
  if (security.mode === "byok") {
    const config = security.providers?.[id] || {};
    return {
      source: "customer_local_byok",
      apiKey: config.apiKey || "",
      baseUrl: config.baseUrl || "",
      model: config.model || "",
    };
  }
  if (security.mode === "private_gateway") {
    return {
      source: "customer_private_model_gateway",
      apiKey: security.privateGateway.apiKey || "",
      baseUrl: security.privateGateway.endpoint || "",
      model: security.privateGateway.model || "",
      provider: security.privateGateway.provider || id,
    };
  }
  return {
    source: "lamboo_cloud_model_gateway",
    apiKey: "",
    baseUrl: "",
    model: "",
  };
}

function openAiCompatibleChatEndpoint(baseUrl = "") {
  const normalized = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!normalized) return "";
  if (/\/chat\/completions$/i.test(normalized)) return normalized;
  return `${normalized}/chat/completions`;
}

async function callOpenAiStructured(stageKey, mission, context) {
  const providerConfig = activeModelProviderConfig("openai");
  const apiKey = providerConfig.apiKey || process.env.OPENAI_API_KEY;
  const baseUrl = (providerConfig.baseUrl || OPENAI_BASE_URL).replace(/\/+$/, "");
  const model = providerConfig.model || OPENAI_MODEL;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is missing. Copy .env.example to .env and fill your key.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/responses`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        reasoning: { effort: "low" },
        input: [
          {
            role: "developer",
            content:
              "You are one worker in an AI-native SMB delivery org. Return only valid structured JSON that matches the schema. Be concrete, product-oriented, and implementation-ready. Use Chinese for user-facing fields.",
          },
          {
            role: "user",
            content: JSON.stringify({ stageKey, mission, context }, null, 2),
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: `${stageKey}_artifact`,
            strict: true,
            schema: stageArtifactSchema(stageKey),
          },
        },
      }),
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error?.message || `OpenAI request failed with ${response.status}`);
    }
    const text = extractOpenAiText(payload);
    if (!text) throw new Error("OpenAI response did not contain output text");
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

function curlJsonRequest(endpoint, body, timeoutMs, options = {}) {
  return new Promise((resolve, reject) => {
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "gemini-curl-"));
    const payloadPath = path.join(runDir, "payload.json");
    fs.writeFileSync(payloadPath, JSON.stringify(body), "utf8");

    let stdout = "";
    let stderr = "";
    const timeoutSeconds = Math.max(5, Math.ceil(timeoutMs / 1000));
    const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || "";
    const apiKey = options.apiKey || process.env.GEMINI_API_KEY || "";
    const args = [
      "--max-time",
      String(timeoutSeconds),
      "--ssl-no-revoke",
      "-sS",
      "-X",
      "POST",
      "-H",
      "Content-Type: application/json",
      "-H",
      `x-goog-api-key: ${apiKey}`,
      "--data-binary",
      `@${payloadPath}`,
    ];
    if (proxy) args.push("--proxy", proxy);
    args.push(endpoint);
    const child = spawn(
      "curl.exe",
      args,
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      fs.rmSync(runDir, { recursive: true, force: true });
      reject(error);
    });
    child.on("close", (code) => {
      fs.rmSync(runDir, { recursive: true, force: true });
      if (code !== 0) {
        reject(new Error(`curl exited with ${code}: ${tailText(stderr || stdout)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`curl did not return JSON: ${tailText(stderr || stdout)}`));
      }
    });
  });
}

async function requestGeminiJson(endpoint, body, timeoutMs, options = {}) {
  const apiKey = options.apiKey || process.env.GEMINI_API_KEY || "";
  if (GEMINI_HTTP_CLIENT === "curl") {
    return curlJsonRequest(endpoint, body, timeoutMs, { apiKey });
  }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    });
    return await response.json().then((payload) => ({ payload, ok: response.ok, status: response.status }));
  } catch (error) {
    if (process.platform === "win32") {
      return curlJsonRequest(endpoint, body, timeoutMs, { apiKey });
    }
    throw error;
  }
}

async function callGeminiStructured(stageKey, mission, context) {
  const providerConfig = activeModelProviderConfig("gemini");
  const apiKey = providerConfig.apiKey || process.env.GEMINI_API_KEY;
  const baseUrl = (providerConfig.baseUrl || GEMINI_BASE_URL).replace(/\/+$/, "");
  const model = providerConfig.model || GEMINI_MODEL;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing. Create a free Gemini API key in Google AI Studio and put it in .env.");
  }
  const schema = stageArtifactSchema(stageKey);
  const geminiSchema = toGeminiSchema(schema);
  const roleNotes = {
    design: [
      "You are Jobs, the Design Agent in an AI-native delivery workflow for small businesses.",
      "Design goal: produce screen-level UI/UX artifacts that a Code Agent can directly implement.",
      "Wireframe blocks should represent visible screen regions, controls, lists, forms, cards, and states. Keep block titles short and visual, not long explanations.",
      "If context.deliveryRequirements.mode is online_collection, include both participant-facing share pages and admin-facing management/result pages, with empty states, submitted states, closed states, and duplicate-submission states.",
    ],
    cs: [
      "You are Craft, the Customer Success Agent in an AI-native one-person company.",
      "Your job is to scan workflow signals, customer feedback, inbox items, failed evals, manual tickets, delivery status, and human learnings.",
      "Convert those signals into concrete bug reports, feature requests, CEO follow-up missions, and next actions.",
      "Do not perform external actions such as sending email. Only analyze signals and return structured CS artifacts.",
      "Prefer dispatchTo values using the existing four workers only: Jobs, Linus, Turing, Craft. Never invent a Tool Agent.",
      "When mission.followUps has items, focus on the newest follow-up. Do not let older document/email delivery failures dominate a newer app or workflow request.",
      "When signals are weak, say what Craft should monitor next instead of inventing fake bugs.",
    ],
  };
  const prompt = [
    ...(roleNotes[stageKey] || ["You are one worker in an AI-native delivery workflow for small businesses."]),
    "Return only valid JSON that matches the provided schema. No Markdown, no comments, no code fences.",
    "Use Chinese for product-facing fields. Be concrete and implementation-ready.",
    "If mission.followUps has items, treat the newest follow-up as a revision to the existing mission, not as a new project.",
    "",
    "JSON schema:",
    JSON.stringify(geminiSchema, null, 2),
    "",
    "Mission and context:",
    JSON.stringify({ stageKey, mission, context }, null, 2),
  ].join("\n");

  const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  const makeBody = (generationConfig) => ({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig,
  });
  let result = await requestGeminiJson(
    endpoint,
    makeBody({
      responseFormat: {
        text: {
          mimeType: "application/json",
          schema: geminiSchema,
        },
      },
    }),
    AI_TIMEOUT_MS,
    { apiKey },
  );
  if (!result.payload) result = { payload: result, ok: !result.error, status: result.error ? 400 : 200 };
  if (!result.ok && result.status === 400) {
    result = await requestGeminiJson(
      endpoint,
      makeBody({
        responseMimeType: "application/json",
        responseSchema: geminiSchema,
      }),
      AI_TIMEOUT_MS,
      { apiKey },
    );
    if (!result.payload) result = { payload: result, ok: !result.error, status: result.error ? 400 : 200 };
  }
  if (!result.ok) {
    throw new Error(result.payload.error?.message || `Gemini request failed with ${result.status}`);
  }
  const text = extractGeminiText(result.payload);
  if (!text) throw new Error("Gemini response did not contain output text");
  const artifact = parseJsonObjectFromText(text);
  artifact._agentRunLogs = [
    `Gemini completed with model=${model}`,
    `Gemini HTTP client: ${GEMINI_HTTP_CLIENT || "fetch/curl-fallback"}`,
    `Model key source: ${providerConfig.source}`,
    `${stageKey === "cs" ? "Craft" : "Design"} provider: ${stageKey === "cs" ? CRAFT_PROVIDER || "gemini" : DESIGN_PROVIDER || "gemini"}`,
  ];
  return artifact;
}

function parseJsonObjectFromText(text) {
  const trimmed = String(text || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("Provider did not return parseable JSON.");
  }
}

function extractChatCompletionText(payload = {}) {
  const choice = payload.choices?.[0] || {};
  const message = choice.message || {};
  const content = message.content;
  if (typeof content === "string" && content.trim()) return content;
  if (Array.isArray(content)) {
    const text = content
      .map((part) => (typeof part === "string" ? part : part?.text || part?.content || ""))
      .filter(Boolean)
      .join("\n")
      .trim();
    if (text) return text;
  }
  if (typeof choice.text === "string" && choice.text.trim()) return choice.text;
  if (typeof payload.output_text === "string" && payload.output_text.trim()) return payload.output_text;
  for (const item of payload.output || []) {
    for (const part of item.content || []) {
      const text = part.text || part.content || "";
      if (typeof text === "string" && text.trim()) return text;
    }
  }
  if (typeof message.reasoning_content === "string" && message.reasoning_content.trim()) {
    return message.reasoning_content;
  }
  return "";
}

function describeEmptyDeepSeekPayload(payload = {}) {
  const choice = payload.choices?.[0] || {};
  const message = choice.message || {};
  return [
    `finish_reason=${choice.finish_reason || ""}`,
    `message_keys=${Object.keys(message).join(",") || "none"}`,
    `payload=${tailText(JSON.stringify(payload), 1200)}`,
  ].join(" ");
}

function curlDeepSeekJsonRequest(endpoint, body, timeoutMs, options = {}) {
  return new Promise((resolve, reject) => {
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "deepseek-curl-"));
    const payloadPath = path.join(runDir, "payload.json");
    fs.writeFileSync(payloadPath, JSON.stringify(body), "utf8");

    let stdout = "";
    let stderr = "";
    const timeoutSeconds = Math.max(5, Math.ceil(timeoutMs / 1000));
    const apiKey = options.apiKey || process.env.DEEPSEEK_API_KEY || "";
    const child = spawn(
      "curl.exe",
      [
        "--max-time",
        String(timeoutSeconds),
        "-sS",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "-H",
        `Authorization: Bearer ${apiKey}`,
        "--data-binary",
        `@${payloadPath}`,
        endpoint,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      fs.rmSync(runDir, { recursive: true, force: true });
      reject(error);
    });
    child.on("close", (code) => {
      fs.rmSync(runDir, { recursive: true, force: true });
      if (code !== 0) {
        reject(new Error(`DeepSeek curl exited with ${code}: ${tailText(stderr || stdout)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`DeepSeek curl did not return JSON: ${tailText(stderr || stdout)}`));
      }
    });
  });
}

async function requestDeepSeekJson(endpoint, body, timeoutMs, options = {}) {
  const apiKey = options.apiKey || process.env.DEEPSEEK_API_KEY || "";
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY is missing. Add it to .env and restart the local server.");
  }
  if (DEEPSEEK_HTTP_CLIENT === "curl") {
    return curlDeepSeekJsonRequest(endpoint, body, timeoutMs, { apiKey });
  }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
    return await response.json().then((payload) => ({ payload, ok: response.ok, status: response.status }));
  } catch (error) {
    throw error;
  }
}

async function callDeepSeekJsonObject({ label, system, user, schema, timeoutMs = Math.min(AI_TIMEOUT_MS, 60000), maxAttempts = 2 }) {
  const providerConfig = activeModelProviderConfig("deepseek");
  const baseUrl = providerConfig.baseUrl || DEEPSEEK_BASE_URL;
  const endpoint = openAiCompatibleChatEndpoint(baseUrl);
  const model = providerConfig.model || DEEPSEEK_MODEL;
  const apiKey = providerConfig.apiKey || process.env.DEEPSEEK_API_KEY;
  const body = {
    model,
    messages: [
      {
        role: "system",
        content: [
          system,
          "Return only one valid JSON object. Do not include markdown fences, comments, or explanations outside JSON.",
        ].join("\n"),
      },
      {
        role: "user",
        content: [
          user,
          "",
          "Required JSON schema:",
          JSON.stringify(schema, null, 2),
        ].join("\n"),
      },
    ],
    response_format: { type: "json_object" },
    thinking: { type: DEEPSEEK_THINKING },
    reasoning_effort: DEEPSEEK_REASONING_EFFORT,
    stream: false,
  };
  let lastError = null;
  const attempts = Math.max(1, Math.min(3, Number(maxAttempts || 1)));
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const result = await requestDeepSeekJson(endpoint, body, timeoutMs, { apiKey });
      const payload = result.payload || result;
      if (result.ok === false) {
        throw new Error(payload.error?.message || `DeepSeek ${label || "request"} failed with ${result.status}`);
      }
      const text = extractChatCompletionText(payload);
      if (!text) throw new Error(`DeepSeek ${label || "request"} did not contain output text. ${describeEmptyDeepSeekPayload(payload)}`);
      return parseJsonObjectFromText(text);
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

async function callDeepSeekStructured(stageKey, mission, context) {
  const providerConfig = activeModelProviderConfig("deepseek");
  const schema = stageArtifactSchema(stageKey);
  const artifact = await callDeepSeekJsonObject({
    label: `${stageKey}_artifact`,
    schema,
    system:
      "You are one worker in an AI-native SMB delivery org. Return structured JSON that matches the schema. Be concrete, product-oriented, and implementation-ready. Use Chinese for user-facing fields.",
    user: JSON.stringify({ stageKey, mission, context }, null, 2),
  });
  artifact._agentRunLogs = [
    `DeepSeek completed with model=${providerConfig.model || DEEPSEEK_MODEL}`,
    `DeepSeek base URL: ${providerConfig.baseUrl || DEEPSEEK_BASE_URL}`,
    `Model key source: ${providerConfig.source}`,
    `${stageKey === "cs" ? "Craft" : "Design"} provider: deepseek`,
  ];
  return artifact;
}

function normalizeDispatchStage(value) {
  const text = String(value || "").toLowerCase();
  if (/design|jobs|product|ui|ux|prototype|wireframe/.test(text)) return "design";
  if (/code|linus|implement|build|frontend|backend|api/.test(text)) return "code";
  if (/qa|test|turing|validate|review|楠屾敹|娴嬭瘯|楠岃瘉/.test(text)) return "qa";
  if (/cs|craft|customer|success|feedback|support|閭欢|閭|瀹㈡湇/.test(text)) return "cs";
  return "";
}

function normalizeWorkOrder(raw = {}, index = 0, defaultStageKey = "") {
  const stageKey = normalizeDispatchStage(raw.stageKey || raw.stage || raw.agent || raw.role || defaultStageKey) || normalizeDispatchStage(defaultStageKey);
  const capability = getAgentCapability(stageKey);
  if (!capability) return null;
  return {
    id: String(raw.id || `wo_${stageKey}_${index + 1}`).trim(),
    stageKey,
    agent: capability.agent,
    role: capability.role,
    goal: String(raw.goal || raw.taskGoal || `Execute ${capability.outputContract}`).trim(),
    inputs: normalizeList(raw.inputs),
    expectedOutput: String(raw.expectedOutput || capability.outputContract).trim(),
    acceptanceCriteria: normalizeList(raw.acceptanceCriteria).length
      ? normalizeList(raw.acceptanceCriteria)
      : [`Output matches ${capability.outputContract}`],
    dependsOn: normalizeList(raw.dependsOn).map(normalizeDispatchStage).filter(Boolean),
    reason: String(raw.reason || `CEO assigned this to ${capability.role} because it owns ${capability.owns.slice(0, 2).join(" and ")}.`).trim(),
    status: ["queued", "running", "done", "failed", "waiting"].includes(raw.status) ? raw.status : "waiting",
  };
}

function stageKeysFromWorkOrders(workOrders = []) {
  return [...new Set(
    (Array.isArray(workOrders) ? workOrders : [])
      .map((order) => normalizeDispatchStage(order.stageKey || order.agent || order.role))
      .filter(Boolean),
  )];
}

function buildWorkOrdersFromStages(stageKeys = [], base = {}) {
  const ordered = [...new Set(stageKeys.map(normalizeDispatchStage).filter(Boolean))];
  return ordered.map((stageKey, index) => {
    const capability = getAgentCapability(stageKey);
    return normalizeWorkOrder(
      {
        id: `wo_${stageKey}_${index + 1}`,
        stageKey,
        goal: `${base.intentSummary || base.missionTitle || "Complete the founder request"} - ${capability.role}`,
        inputs: normalizeList(base.inputs),
        expectedOutput: capability.outputContract,
        acceptanceCriteria: normalizeList(base.acceptanceCriteria),
        dependsOn: index > 0 ? [ordered[index - 1]] : [],
        reason: base.reason || `CEO selected ${capability.role} according to its capability boundary.`,
      },
      index,
      stageKey,
    );
  }).filter(Boolean);
}

function normalizeContextResolution(raw = {}, prompt = "", plannerContext = {}) {
  const resolved = plannerContext.resolvedContext || {};
  return {
    latestObjective: String(raw.latestObjective || resolved.latestObjective || prompt || "").trim(),
    relationToPrevious: String(raw.relationToPrevious || resolved.relationToPrevious || (plannerContext.mode === "follow_up" ? "follow_up" : "new_mission")).trim(),
    referencesUsed: normalizeList(raw.referencesUsed || resolved.referencesUsed),
    missingInformation: normalizeList(raw.missingInformation || resolved.missingInformation),
    resolvedRecipients: normalizeEmailRecipients(raw.resolvedRecipients || resolved.recipients || []),
    resolvedArtifactIds: normalizeList(raw.resolvedArtifactIds || resolved.artifactIds),
  };
}

function getMissionArtifactRecords(mission = {}, data = {}) {
  const records = [];
  const missionId = mission.id || "";
  const title = mission.title || mission.goal || missionId;
  const document = mission.codeArtifact?.document || {};
  const emailDelivery = mission.csArtifact?.emailDelivery || {};
  if (document.markdownPath || document.markdownFileName || document.markdownUrl) {
    records.push({
      id: `artifact_${missionId}_markdown`,
      missionId,
      type: "markdown",
      title: document.documentTitle || mission.codeArtifact?.title || title,
      path: document.markdownPath || "",
      url: document.markdownUrl || "",
      recipients: normalizeEmailRecipients(document.recipients || []),
      status: "ready",
      createdAt: document.generatedAt || mission.codeArtifact?.generatedAt || mission.updatedAt || mission.createdAt || "",
    });
  }
  if (document.pdfPath || document.pdfFileName || emailDelivery.attachment) {
    records.push({
      id: `artifact_${missionId}_pdf`,
      missionId,
      type: "pdf",
      title: document.documentTitle || mission.codeArtifact?.title || title,
      path: document.pdfPath || emailDelivery.attachment || "",
      url: document.pdfUrl || emailDelivery.attachmentUrl || "",
      recipients: normalizeEmailRecipients(document.recipients?.length ? document.recipients : emailDelivery.recipients || []),
      status: emailDelivery.status || "ready",
      createdAt: document.generatedAt || mission.codeArtifact?.generatedAt || mission.updatedAt || mission.createdAt || "",
    });
  }
  let delivery = mission.delivery || null;
  if (!delivery) {
    try {
      delivery = buildMissionDelivery(mission, data);
    } catch {
      delivery = null;
    }
  }
  const hasAppFiles = Array.isArray(mission.codeArtifact?.filePlan)
    ? mission.codeArtifact.filePlan.some((item) => String(item.file || item).toLowerCase() === "index.html")
    : false;
  if (delivery?.artifactHasApp || delivery?.hasApp || hasAppFiles) {
    records.push({
      id: `artifact_${missionId}_app`,
      missionId,
      type: "app",
      title: mission.codeArtifact?.title || title,
      path: delivery?.outputDir || mission.outputDir || "",
      url: delivery?.appUrl || "",
      publicUrl: delivery?.publicUrl || "",
      adminUrl: delivery?.adminUrl || "",
      status: delivery?.status || "ready",
      createdAt: mission.codeArtifact?.generatedAt || mission.updatedAt || mission.createdAt || "",
    });
  }
  if (delivery?.artifactHasGraphic || delivery?.hasGraphic || mission.codeArtifact?.graphic?.svgPath || mission.codeArtifact?.graphic?.svgFileName) {
    const graphic = mission.codeArtifact?.graphic || {};
    records.push({
      id: `artifact_${missionId}_graphic`,
      missionId,
      type: "graphic",
      title: graphic.title || mission.codeArtifact?.title || title,
      path: delivery?.graphicSvgPath || graphic.svgPath || "",
      url: delivery?.graphicSvgUrl || graphic.svgUrl || "",
      pngPath: delivery?.graphicPngPath || graphic.pngPath || "",
      pngUrl: delivery?.graphicPngUrl || graphic.pngUrl || "",
      status: delivery?.status || "ready",
      createdAt: delivery?.generatedAt || graphic.generatedAt || mission.codeArtifact?.generatedAt || mission.updatedAt || mission.createdAt || "",
    });
  }
  if (mission.codeArtifact && !records.some((item) => item.id === `artifact_${missionId}_code`)) {
    records.push({
      id: `artifact_${missionId}_code`,
      missionId,
      type: "implementation",
      title: mission.codeArtifact.title || title,
      path: mission.outputDir || "",
      status: "generated",
      createdAt: mission.codeArtifact.generatedAt || mission.updatedAt || mission.createdAt || "",
    });
  }
  return records;
}

function buildArtifactRegistry(data = {}) {
  return (data.missions || [])
    .flatMap((mission) => getMissionArtifactRecords(mission, data))
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}

function hasRecentReference(text = "") {
  const value = String(text || "");
  return (
    /\u521a\u521a|\u521a\u624d|\u4e0a\u6b21|\u4e4b\u524d|\u524d\u9762|\u8fd9\u4e2a|\u90a3\u4e2a|\u540c\u4e00\u4e2a|\u540c\u4e2a|\u7ee7\u7eed/i.test(value) ||
    /鍒氬垰|鍒氭墠|鍒氶偅|鎵嶉偅|涓婃|涔嬪墠|鍓嶉潰|杩欎釜|閭ｄ釜|鍒氬紕瀹寍寮勫畬|鍚屼竴涓獆缁х画/i.test(value)
  );
}

function resolveCeoContext(prompt = "", currentMission = null, data = {}) {
  void prompt;
  void currentMission;
  void data;
  throw new Error("Deprecated context resolver disabled. Use buildCeoContextMemory for CEO Mission Planner context.");
}

function enrichCeoDispatch(dispatch = {}, raw = {}, prompt = "", plannerContext = {}) {
  void dispatch;
  void raw;
  void prompt;
  void plannerContext;
  throw new Error("Deprecated CEO dispatch enrichment disabled. Use MissionPlan + Plan Verifier + Executor.");
}

function decideMissionRouting(prompt = "", contextResolution = {}, currentMission = null, dispatch = {}) {
  void prompt;
  void contextResolution;
  void currentMission;
  void dispatch;
  throw new Error("Deprecated route decider disabled. MissionPlan.shouldCreateNewMission is the routing source.");
}

function buildCeoBlueprint(prompt = "", dispatch = {}, contextResolution = {}, currentMission = null) {
  void prompt;
  void dispatch;
  void contextResolution;
  void currentMission;
  throw new Error("Deprecated CEO blueprint builder disabled. Use buildCeoBlueprintFromMissionPlan.");
}

function normalizeCeoDispatch(raw = {}, prompt = "", fallback = {}, plannerContext = {}) {
  void raw;
  void prompt;
  void fallback;
  void plannerContext;
  throw new Error("Deprecated keyword dispatcher disabled. CEO must generate a MissionPlan.");
}

function isAppBuildPrompt(prompt = "") {
  void prompt;
  throw new Error("Deprecated app keyword detector disabled. Use MissionPlan deliverables.");
}

function isWatchPrompt(prompt = "") {
  void prompt;
  throw new Error("Deprecated watch keyword detector disabled. CEO must produce a MissionPlan.");
}

function inferWatchSourceType(prompt = "") {
  void prompt;
  throw new Error("Deprecated watch source inference disabled. Use MissionPlan deliverable.sourceType.");
}

function inferWatchTitle(prompt = "") {
  void prompt;
  throw new Error("Deprecated watch title inference disabled. Use MissionPlan missionTitle or deliverable.title.");
}

function inferWatchRule(prompt = "") {
  void prompt;
  throw new Error("Deprecated watch rule inference disabled. Use MissionPlan deliverable.watchRule.");
}

function inferWatchCadence(prompt = "") {
  void prompt;
  throw new Error("Deprecated watch cadence inference disabled. Use MissionPlan deliverable.cadence.");
}

function inferWatchDelivery(prompt = "", profile = {}) {
  void prompt;
  void profile;
  throw new Error("Deprecated watch delivery inference disabled. Use MissionPlan deliverable.channel and recipient.");
}

function inferWatchOutputLimit(prompt = "") {
  void prompt;
  throw new Error("Deprecated watch output limit inference disabled. Use MissionPlan deliverable.outputLimit.");
}

function createWatchMissionFromCeoPrompt(prompt, dispatch = {}, data = {}, missionId = "") {
  void prompt;
  void dispatch;
  void data;
  void missionId;
  throw new Error("Deprecated watch prompt builder disabled. Use createWatchMissionFromMissionPlan.");
}

function formatWatchCadenceForCeo(cadence = {}) {
  const value = Math.max(1, Number(cadence.value || 1));
  const unit = String(cadence.unit || "days");
  const time = cadence.timeOfDay || "08:00";
  if (unit === "minutes") return value === 1 ? "姣忓垎閽?" : `姣?"${value} 鍒嗛挓`;
  if (unit === "hours") return value === 1 ? "姣忓皬鏃?" : `姣?"${value} 灏忔椂`;
  if (unit === "weeks") return value === 1 ? `姣忓懆 ${time}` : `姣?"${value} 鍛?"${time}`;
  return value === 1 ? `姣忓ぉ ${time}` : `姣?"${value} 澶?"${time}`;
}

function watchSourceLabelForCeo(sourceType = "") {
  const type = String(sourceType || "configured");
  return {
    douyin: "鎶栭煶鍚庡彴鐨勫晢鎴锋暟鎹?",
    table: "浣犻厤缃殑涓氬姟琛ㄦ暟鎹?",
    webhook: "Webhook 鎺ㄩ€佽繘鏉ョ殑涓氬姟浜嬩欢",
    inbox: "閭閲岀殑涓氬姟淇℃伅",
    tickets: "宸ュ崟鍜屽鎴峰弽棣?",
    deliveries: "浜や粯浜х墿鐘舵€?",
    missions: "椤圭洰杩愯鐘舵€?",
    configured: "涓汉涓績宸查厤缃殑鏁版嵁婧?",
  }[type] || "涓氬姟鏁版嵁";
}

function buildWatchMissionCeoReply(watchMission = {}, blocker = null) {
  if (blocker) {
    return `I understand this as a watch mission, but it cannot start until ${watchSourceLabelForCeo(watchMission.sourceType)} is connected. After configuration, I will create the watch task from the original request.`;
  }
  const cadence = formatWatchCadenceForCeo(watchMission.cadence);
  const source = watchSourceLabelForCeo(watchMission.sourceType);
  const limit = watchMission.outputLimit || 5;
  const rule = watchMission.watchRule || watchMission.goal || "risk signals";
  const channel = watchMission.delivery?.channel === "workspace"
    ? "kept in the workspace"
    : `sent to ${watchMission.delivery?.channel || "workspace"}`;
  return `Watch mission configured: ${cadence}, monitor ${source}, focus on ${rule}, return up to ${limit} items, and keep the output ${channel}.`;
}

function isDataSourceOperationalForWatch(source = {}) {
  const item = normalizeDataSource(source);
  if (item.status !== "connected") return false;
  if (item.type === "douyin") {
    if (item.mode === "official_api") return Boolean(item.accessToken);
    return Boolean(item.importedAt || item.records.length || item.signals.length || item.lastSyncAt);
  }
  if (item.type === "table") {
    return Boolean(item.importedAt || item.records.length || item.signals.length);
  }
  if (item.type === "webhook") {
    return Boolean(item.lastPayloadAt || item.records.length || item.signals.length);
  }
  return true;
}

function requiredWatchSourceType(sourceType = "") {
  const type = String(sourceType || "").trim().toLowerCase();
  return ["douyin", "table", "webhook"].includes(type) ? type : "";
}

function watchConfigSourceLabel(type = "") {
  if (type === "douyin") return "鎶栭煶鍟嗘埛鍚庡彴鏁版嵁婧?";
  if (type === "table") return "Excel/CSV 涓氬姟琛ㄦ暟鎹簮";
  if (type === "webhook") return "Webhook 鏁版嵁婧?";
  return "鏁版嵁婧?";
}

function getWatchDataSourceBlocker(data = {}, watchMission = {}) {
  const type = requiredWatchSourceType(watchMission.sourceType);
  if (!type) return null;
  const ready = (data.dataSources || [])
    .map(normalizeDataSource)
    .some((source) => source.type === type && isDataSourceOperationalForWatch(source));
  if (ready) return null;
  const error = new Error(`Configure ${watchConfigSourceLabel(type)} in the profile center before creating this watch mission.`);
  error.statusCode = 409;
  error.code = "DATA_SOURCE_NOT_READY";
  error.missingDataSource = type;
  error.action = "open_profile_datasources";
  return error;
}

function isCorruptedPromptText(value = "") {
  const text = String(value || "");
  const questionCount = (text.match(/\?/g) || []).length;
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const alphaNumberCount = (text.match(/[A-Za-z0-9]/g) || []).length;
  return /\?{4,}/.test(text) && questionCount > cjkCount + alphaNumberCount;
}

function fallbackCeoDispatch(prompt, mode = "new") {
  throw new Error("Deprecated dispatcher fallback disabled. CEO must generate and verify a MissionPlan.");
}

async function callGeminiCeoDispatch(prompt, context = {}, fallback = {}) {
  void prompt;
  void context;
  void fallback;
  throw new Error("Deprecated CEO dispatch API disabled. Use callDeepSeekMissionPlan via planCeoMission.");
}

async function callDeepSeekCeoDispatch(prompt, context = {}, fallback = {}) {
  void prompt;
  void context;
  void fallback;
  throw new Error("Deprecated CEO dispatch API disabled. Use callDeepSeekMissionPlan via planCeoMission.");
}

function compactMissionForMemory(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  const hasPlan = Boolean(plan);
  const deliverables = Array.isArray(plan?.deliverables)
    ? plan.deliverables.slice(0, 5).map((item) => ({
        type: item.type || "",
        title: item.title || "",
        ownerVisibleResult: item.ownerVisibleResult || "",
        channel: item.channel || "",
        sourceType: item.sourceType || "",
      }))
    : [];
  const tasks = Array.isArray(plan?.tasks)
    ? plan.tasks.slice(0, 5).map((item) => ({
        worker: item.worker || "",
        stageKey: item.stageKey || "",
        goal: item.goal || "",
      }))
    : [];
  return {
    id: mission.id || "",
    title: mission.title || "",
    domain: mission.domain || "",
    status: mission.status || "",
    latestRequest: mission.followUps?.[0]?.prompt || mission.founderInput || mission.goal || "",
    originalRequest: mission.founderInput || "",
    lastFollowUp: mission.followUps?.[0]?.prompt || "",
    hasApp: Boolean(mission.delivery?.hasApp || mission.codeArtifact?.filePlan?.some((item) => String(item.file || item).toLowerCase() === "index.html")),
    hasDocument: Boolean(mission.codeArtifact?.document),
    artifactTypes: [
      mission.delivery?.hasApp || mission.delivery?.artifactHasApp ? "app" : "",
      mission.codeArtifact?.document ? "pdf" : "",
      mission.codeArtifact ? "implementation" : "",
      mission.qaArtifact ? "qa" : "",
      mission.csArtifact ? "cs" : "",
    ].filter(Boolean),
    missionPlan: hasPlan ? {
      missionTitle: plan.missionTitle || "",
      missionType: plan.missionType || "",
      understanding: plan.understanding || "",
      relationToPrevious: plan.relationToPrevious || "",
      shouldCreateNewMission: plan.shouldCreateNewMission,
      deliverables,
      tasks,
    } : null,
    ceoReply: mission.ceoReply || "",
  };
}

function compactArtifactForMemory(artifact = {}) {
  return {
    id: artifact.id || "",
    missionId: artifact.missionId || "",
    type: artifact.type || "",
    title: artifact.title || "",
    status: artifact.status || "",
    url: artifact.url || artifact.publicUrl || "",
    recipients: normalizeList(artifact.recipients),
    createdAt: artifact.createdAt || "",
  };
}

function compactDataSourceForMemory(source = {}) {
  const item = normalizeDataSource(source);
  return {
    id: item.id,
    type: item.type,
    name: item.name,
    status: item.status,
    mode: item.mode,
    connected: item.status === "connected",
    operational: isDataSourceOperationalForWatch(item),
    hasAccessToken: Boolean(item.accessToken),
    importedAt: item.importedAt || "",
    lastSyncAt: item.lastSyncAt || "",
    recordCount: item.records.length,
    signalCount: item.signals.length,
    missingForProduction: item.type === "douyin" && item.mode === "official_api" && !item.accessToken ? ["accessToken"] : [],
  };
}

function summarizeProfileForMemory(profile = {}) {
  const normalized = normalizeProfile(profile);
  return {
    ownerName: normalized.ownerName,
    companyName: normalized.companyName,
      contactEmail: normalized.contactEmail,
      integrations: sanitizeIntegrationConfigsForClient(normalized.integrations),
      email: {
      enabled: Boolean(normalized.email.enabled),
      username: normalized.email.username || "",
      hasSmtpPassword: Boolean(normalized.email.smtpPassword),
      smtpHost: normalized.email.smtpHost || "",
      imapHost: normalized.email.imapHost || "",
      scanEnabled: Boolean(normalized.email.scanEnabled),
      scanIntervalMinutes: normalized.email.scanIntervalMinutes,
    },
    deployment: {
      enabled: Boolean(normalized.deployment.enabled),
      host: normalized.deployment.host || "",
      username: normalized.deployment.username || "",
      remotePath: normalized.deployment.remotePath || "",
      domain: normalized.deployment.domain || "",
      ready: Boolean(normalized.deployment.enabled && normalized.deployment.host && normalized.deployment.username && normalized.deployment.remotePath),
    },
    notifications: {
      enabled: Boolean(normalized.notifications.enabled),
      provider: normalized.notifications.provider || "",
      hasWebhook: Boolean(normalized.notifications.webhookUrl),
      defaultRecipient: normalized.notifications.defaultRecipient || "",
      sendWatchReports: Boolean(normalized.notifications.sendWatchReports),
    },
    douyinMessaging: {
      enabled: Boolean(normalized.douyinMessaging.enabled),
      mode: normalized.douyinMessaging.mode,
      autoSend: false,
      requireHumanConfirm: Boolean(normalized.douyinMessaging.requireHumanConfirm),
      currentBoundary: "personal accounts support semi-auto reply suggestions only; official API authorization is required for automatic reading/sending",
    },
    watermark: {
      enabled: Boolean(normalized.watermark.enabled),
      text: normalized.watermark.text || "",
    },
    signature: {
      enabled: Boolean(normalized.signature.enabled),
      signerName: normalized.signature.signerName || "",
      hasImagePath: Boolean(normalized.signature.imagePath),
    },
  };
}

function buildConfigurationStatusForMemory(profile = {}, dataSources = []) {
  const normalized = normalizeProfile(profile);
  const sources = (dataSources || []).map(normalizeDataSource);
  const douyinOfficialMessageSource = sources.some((source) => source.type === "douyin" && source.mode === "official_api" && source.accessToken && (source.scopes || []).includes("messages"));
  const emailSendMissing = [];
  if (!normalized.email.enabled) emailSendMissing.push("email.enabled");
  if (!normalized.email.smtpHost) emailSendMissing.push("email.smtpHost");
  if (!normalized.email.smtpPort) emailSendMissing.push("email.smtpPort");
  if (!normalized.email.username) emailSendMissing.push("email.username");
  if (!normalized.email.smtpPassword) emailSendMissing.push("email.smtpPassword");
  const emailScanMissing = [];
  if (!normalized.email.enabled) emailScanMissing.push("email.enabled");
  if (!normalized.email.scanEnabled) emailScanMissing.push("email.scanEnabled");
  if (!normalized.email.imapHost) emailScanMissing.push("email.imapHost");
  if (!normalized.email.imapPort) emailScanMissing.push("email.imapPort");
  if (!normalized.email.username) emailScanMissing.push("email.username");
  if (!normalized.email.smtpPassword) emailScanMissing.push("email.smtpPassword");
  const deploymentMissing = [];
  if (!normalized.deployment.enabled) deploymentMissing.push("deployment.enabled");
  if (!normalized.deployment.host) deploymentMissing.push("deployment.host");
  if (!normalized.deployment.username) deploymentMissing.push("deployment.username");
  if (!normalized.deployment.remotePath) deploymentMissing.push("deployment.remotePath");
  if (!normalized.deployment.domain) deploymentMissing.push("deployment.domain");
  const operationalSources = sources.filter(isDataSourceOperationalForWatch);
  const blockedSources = sources.filter((source) => !isDataSourceOperationalForWatch(source));
  return {
    emailSendReady: emailSendMissing.length === 0,
    emailSendMissing,
    emailScanReady: emailScanMissing.length === 0,
    emailScanMissing,
    douyinMessageAssistantReady: Boolean(normalized.douyinMessaging.enabled),
    douyinPrivateMessageOfficialReady: Boolean(douyinOfficialMessageSource),
    douyinPrivateMessageBoundary: normalized.douyinMessaging.enabled
      ? "semi_auto_suggestions_only_for_personal_accounts"
      : "disabled",
    publicDeploymentReady: deploymentMissing.length === 0,
    publicDeploymentMissing: deploymentMissing,
    douyinGroupDigestSkillInstalled: fs.existsSync(path.join(__dirname, "vendor", "tzfilm-Group-Digest", "extract.py")),
    douyinGroupDigestNativeRuntimeReady: process.platform === "darwin" && fs.existsSync(path.join(__dirname, "vendor", "tzfilm-Group-Digest", "extract.py")),
    douyinGroupDigestBoundary: process.platform === "darwin"
      ? "native_extract_available_if_chrome_logged_in"
      : "native_extract_requires_macos_chrome_apple_events; use uploaded Markdown/chat export on this runtime",
    operationalDataSourceTypes: [...new Set(operationalSources.map((source) => source.type))],
    blockedDataSources: blockedSources.map((source) => ({
      id: source.id,
      type: source.type,
      name: source.name,
      status: source.status,
      missing: compactDataSourceForMemory(source).missingForProduction,
    })),
  };
}

function buildCeoContextMemory(prompt = "", currentMission = null, data = {}, mode = "new", extraContext = {}) {
  const artifacts = buildArtifactRegistry(data).slice(0, 12).map(compactArtifactForMemory);
  const currentArtifacts = currentMission ? getMissionArtifactRecords(currentMission, data).map(compactArtifactForMemory) : [];
  const directRecipients = extractEmailRecipients(prompt);
  const referencesPreviousContext = hasRecentReference(prompt);
  const inheritedRecipients = currentMission && referencesPreviousContext ? getMissionRecipientContext(currentMission) : [];
  const dataSources = (data.dataSources || []).map(compactDataSourceForMemory);
  const uploadedAttachments = (extraContext.attachments || []).map(compactAttachmentForMemory);
  const uploadedAttachmentIds = uploadedAttachments.map((item) => item.id).filter(Boolean);
  const documentSources = documentSourcesForAttachments(data, uploadedAttachments).map(compactDocumentSourceForMemory);
  const documentRetrieval = retrieveDocumentChunks(data, prompt, {
    attachmentIds: uploadedAttachmentIds,
    limit: 5,
  }).map((item) => ({
    sourceId: item.source.id,
    attachmentId: item.source.attachmentId,
    fileName: item.source.name,
    citation: item.chunk.citation,
    heading: item.chunk.heading,
    score: item.score,
    text: item.chunk.text.slice(0, 900),
  }));
  return {
    mode,
    founderCommand: String(prompt || "").trim(),
    currentMission: currentMission ? compactMissionForMemory(currentMission) : null,
    recentMissions: (data.missions || []).slice(0, 8).map(compactMissionForMemory),
    artifacts,
    currentArtifacts,
    reusableContext: {
      currentMissionArtifacts: currentArtifacts,
      latestArtifactsByType: ["markdown", "pdf", "app", "implementation"].map((type) => artifacts.find((item) => item.type === type)).filter(Boolean),
      lastArtifact: artifacts[0] || null,
    },
    recipients: {
      explicit: directRecipients,
      inheritedFromCurrentMission: inheritedRecipients,
      lastKnown: [...new Set([...directRecipients, ...inheritedRecipients, ...artifacts.flatMap((item) => item.recipients || [])])].slice(0, 6),
    },
    profile: summarizeProfileForMemory(data.profile || {}),
    configurationStatus: buildConfigurationStatusForMemory(data.profile || {}, data.dataSources || []),
    billingGateway: buildBillingGatewayState(data, { env: process.env }),
    dataSources,
    uploadedAttachments,
    documentSources,
    documentRetrieval,
    referenceAnalysis: {
      referencesPreviousContext,
      hasCurrentMission: Boolean(currentMission),
      shouldPreferNewestCommand: true,
      instruction: "Use previous context only to resolve references. Do not let the previous mission type override the newest founder command.",
    },
    agentCapabilities: capabilityRegistryForModel(),
    externalSkills: externalSkillRegistryForModel(),
    skillCapabilities: buildSkillCapabilitiesForModel(data),
    hybridRuntime: buildHybridRuntimeState(data, {
      env: process.env,
      paths: {
        dataDir: DATA_DIR,
        uploadDir: UPLOAD_DIR,
        outputsDir: CODEX_OUTPUT_ROOT,
        publishedDir: PUBLISHED_DIR,
      },
    }).ceoPlanningContext,
    accountControl: publicAccountControlState(data, {
      env: process.env,
    }),
    executionPolicy: {
      companyShape: "one founder + CEO Agent + four worker agents only",
      plannerRule: "CEO must produce a MissionPlan first. Backend executes the plan; it should not classify by hard-coded keyword branches.",
      verifierRule: "Verifier may block unsafe or incomplete plans, but should not replace CEO planning decisions.",
      ownerExperience: "Boss gives one natural-language command and then sees CEO reply plus owner-visible result.",
      hybridRule: "Sensitive enterprise data should be retrieved and minimized by Local Runtime before any cloud model call. Cloud Control Plane handles account, quota, and model gateway only.",
    },
  };
}

function isDirectCeoCapabilityOrIdentityAsk(prompt = "") {
  const text = String(prompt || "").trim().toLowerCase();
  const compactText = text.replace(/\s+/g, "");
  if (!compactText || text.length > 80) return false;
  return (
    /model are you|what model|which model|what are you built on|claude|gpt|gemini|deepseek/i.test(text) ||
    /what can you do|what are your capabilities|how do i use you|introduce yourself|hello|hi/i.test(text) ||
    /\u4f60\u80fd\u505a\u4ec0\u4e48|\u4f60\u53ef\u4ee5\u505a\u4ec0\u4e48|\u6709\u54ea\u4e9b\u80fd\u529b|\u6709\u4ec0\u4e48\u80fd\u529b|\u600e\u4e48\u7528|\u4ecb\u7ecd\u4e00\u4e0b/i.test(compactText) ||
    /鑳藉仛浠€涔|鑳藉仛|鑳藉姏|浣犲ソ|浣犳湁/i.test(compactText)
  );
}

function isCeoFastReplyPrompt(prompt = "", attachments = []) {
  if ((attachments || []).length) return false;
  const text = String(prompt || "").trim();
  if (!text || text.length > 80) return false;
  if (isDirectCeoCapabilityOrIdentityAsk(text)) return true;
  if (isCeoModelIdentityPrompt(text)) return true;
  const compactText = text.replace(/\s+/g, "");
  const asksCapability = /help|what can you do|what do you do|capabilit|how can i use|introduce yourself/i.test(text)
    || /\u4f60\u80fd\u505a\u4ec0\u4e48|\u4f60\u53ef\u4ee5\u505a\u4ec0\u4e48|\u6709\u54ea\u4e9b\u80fd\u529b|\u6709\u4ec0\u4e48\u80fd\u529b|\u600e\u4e48\u7528|\u4ecb\u7ecd\u4e00\u4e0b/i.test(compactText)
    || /鑳藉仛浠€涔|鑳藉仛|鑳藉姏|浣犲ソ|浣犳湁/i.test(compactText);
  if (!asksCapability) return false;
  const taskIntent = /generate|create|send|monitor|read|summarize|modify|deploy|configure|approve|pdf|app|web|email|file|contract/i.test(text);
  const pureCapabilityAsk = /help|what can you do|what do you do|capabilit|how can i use|introduce yourself/i.test(text)
    || /\u4f60\u80fd\u505a\u4ec0\u4e48|\u4f60\u53ef\u4ee5\u505a\u4ec0\u4e48|\u6709\u54ea\u4e9b\u80fd\u529b|\u6709\u4ec0\u4e48\u80fd\u529b|\u600e\u4e48\u7528|\u4ecb\u7ecd\u4e00\u4e0b/i.test(compactText)
    || /鑳藉仛浠€涔|鑳藉仛|鑳藉姏|浣犲ソ|浣犳湁/i.test(compactText);
  return pureCapabilityAsk || !taskIntent;
}

function isCeoModelIdentityPrompt(prompt = "") {
  return /model are you|what model|which model|claude|gpt|gemini|deepseek|\u4ec0\u4e48\u6a21\u578b|\u54ea\u4e2a\u6a21\u578b/i.test(String(prompt || ""));
}

function buildCeoModelIdentityReply() {
  const provider = CEO_DISPATCH_PROVIDER || "deepseek";
  const providerConfig = activeModelProviderConfig(provider);
  const fallbackModel = provider === "deepseek" ? DEEPSEEK_MODEL : provider === "gemini" ? GEMINI_MODEL : OPENAI_MODEL;
  const model = providerConfig.model || fallbackModel;
  return [
    `I am lamboo's CEO Brain, currently powered by ${provider} / ${model}.`,
    "My job is to understand the owner goal, read context and configured capabilities, create a Mission Plan, and dispatch Design, Code, QA, and Craft.",
    "For status, capability, or model questions I answer directly. For delivery goals I plan first, then execute.",
  ].join("\n");
}

function buildCeoCapabilityReply(data = {}) {
  const profile = normalizeProfile(data.profile || {});
  const email = profile.email || {};
  const emailReady = Boolean(email.enabled && email.smtpHost && email.smtpPort && email.username && email.smtpPassword);
  const dataSources = Array.isArray(data.dataSources) ? data.dataSources : [];
  const connectedSources = dataSources.filter((source) => source.status === "connected");
  const douyinReady = connectedSources.some((source) => source.type === "douyin");
  const deployment = profile.deployment || {};
  const deployReady = Boolean(deployment.enabled && deployment.host && deployment.username && deployment.remotePath);
  return [
    "Hello, I am the AI CEO in this workspace. Give me the outcome in natural language and I will understand the goal, context, missing configuration, and risks before dispatching Design, Code, QA, and Craft.",
    "",
    "Current capabilities include:",
    "1. App and tool development: web tools, dashboards, and small business apps.",
    "2. Document work: read PDFs, Word, Excel, and CSV files, summarize, extract clauses, generate PDFs, watermark, and sign.",
    "3. Long-running watch missions: turn email, tables, webhooks, and business data into scheduled checks.",
    "4. Email and notifications: send reports, PDFs, and deliverables to configured recipients.",
    "5. Delivery and QA: verify artifacts, references, files, send status, and blockers before delivery.",
    "",
    `Current configuration: email ${emailReady ? "ready" : "not fully configured"}; Douyin data source ${douyinReady ? "connected" : "not connected"}; public deployment ${deployReady ? "ready" : "not fully configured"}; connected data sources ${connectedSources.length}.`,
    "You can say things like: build a customer follow-up reminder page, summarize contract risks, monitor refund-rate anomalies every morning, or send a report to an email address.",
  ].join("\n");
}

function buildCeoFastReplyResult(data = {}, { prompt = "", currentMission = null, attachments = [] } = {}) {
  if (!isCeoFastReplyPrompt(prompt, attachments)) return null;
  const contextMemory = buildCeoContextMemory(prompt, currentMission, data, currentMission ? "follow_up" : "new", { attachments });
  const isModelIdentityAsk = isCeoModelIdentityPrompt(prompt);
  const ceoReply = isModelIdentityAsk ? buildCeoModelIdentityReply() : buildCeoCapabilityReply(data);
  const missionPlan = normalizeMissionPlan({
    missionTitle: isModelIdentityAsk ? "CEO 模型身份说明" : "CEO 能力介绍",
    missionType: "owner_reply",
    understanding: isModelIdentityAsk
      ? "用户在询问 CEO Brain 当前使用的模型和运行身份，本次只需要直接说明运行配置，不需要创建 Mission 或派发 Worker。"
      : "用户在询问 AI CEO 的能力和使用方式，本次只需要直接回复，不需要创建 Mission 或派发 Worker。",
    relationToPrevious: "direct_reply",
    shouldCreateNewMission: false,
    requiresUserInput: false,
    priority: "normal",
    ceoReply,
    tasks: [],
    deliverables: [{
      type: "owner_reply",
      title: "CEO Reply",
      ownerVisibleResult: ceoReply,
      channel: "ceo_workspace",
      recipient: "founder",
      artifactId: "",
      sourceType: "conversation",
      watchRule: "",
      outputLimit: 1,
      cadence: "on_demand",
      status: "ready",
    }],
    provider: "local-fast-ceo-reply",
  }, prompt, contextMemory);
  missionPlan.verification = {
    status: "passed",
    issues: [],
    checkedAt: now(),
    reason: "Direct owner reply; no worker execution required.",
  };
  const dispatch = missionPlanToCeoDispatch(missionPlan, contextMemory);
  dispatch.blueprint = buildCeoBlueprintFromMissionPlan(prompt, missionPlan, dispatch, contextMemory);
  return {
    mission: null,
    watchMission: null,
    ceoReply,
    missionPlan,
    verification: missionPlan.verification,
    executionStages: [],
    commandMode: "direct_reply",
    blocked: false,
    dispatch,
  };
}

function normalizeCommandFingerprint(value = "") {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function missionPromptHistory(mission = {}) {
  return [
    mission.founderInput,
    mission.goal,
    mission.title,
    ...(mission.followUps || []).map((item) => item.prompt),
  ].filter(Boolean);
}

function isDuplicateCompletedVideoCommand(prompt = "", currentMission = null, data = {}) {
  if (!currentMission) return false;
  const plan = getMissionPlanForExecution(currentMission);
  if (!missionPlanHasVideoDeliverable(plan)) return false;
  const delivery = buildMissionDelivery(currentMission, data);
  if (!delivery.hasVideo || !delivery.videoPath || !fs.existsSync(delivery.videoPath)) return false;
  const requestedSeconds = extractRequestedDurationSecondsFromText(prompt);
  const existingSeconds = Number(delivery.videoRequestedDurationSeconds || delivery.videoDurationSeconds || 0);
  if (requestedSeconds && !existingSeconds) return false;
  if (requestedSeconds && existingSeconds && Math.abs(requestedSeconds - existingSeconds) > 1) return false;
  const fingerprint = normalizeCommandFingerprint(prompt);
  return missionPromptHistory(currentMission).some((item) => normalizeCommandFingerprint(item) === fingerprint);
}

function buildCompletedVideoReuseReplyResult(data = {}, { prompt = "", currentMission = null, attachments = [] } = {}) {
  if ((attachments || []).length) return null;
  if (!isDuplicateCompletedVideoCommand(prompt, currentMission, data)) return null;
  const delivery = buildMissionDelivery(currentMission, data);
  const fileName = delivery.videoFileName || "product-video.mp4";
  const seconds = Number(delivery.videoDurationSeconds || delivery.videoRequestedDurationSeconds || 0);
  const durationText = seconds ? ", about " + seconds + " seconds" : "";
  const ceoReply = "This video task is already complete: " + fileName + durationText + ". You can open it from the deliverables; no new dispatch is needed.";
  const contextMemory = buildCeoContextMemory(prompt, currentMission, data, "follow_up", { attachments });
  const missionPlan = normalizeMissionPlan({
    missionTitle: "澶嶇敤宸插畬鎴愮殑瑙嗛浜や粯鐗?",
    missionType: "owner_reply",
    understanding: "鐢ㄦ埛閲嶅鎻愬嚭宸插畬鎴愮殑瑙嗛鐢熸垚鍛戒护锛屾湰娆″彧闇€瑕佹彁閱掑凡瀹屾垚骞舵寚鍚戠幇鏈変氦浠樼墿銆?",
    relationToPrevious: "direct_reply_reuse_existing_artifact",
    shouldCreateNewMission: false,
    requiresUserInput: false,
    priority: "normal",
    ceoReply,
    tasks: [],
    deliverables: [{
      type: "owner_reply",
      title: "CEO Reply",
      ownerVisibleResult: ceoReply,
      channel: "ceo_workspace",
      recipient: "founder",
      artifactId: currentMission.id,
      sourceType: "conversation",
      status: "ready",
    }],
    provider: "local-completed-video-reuse",
  }, prompt, contextMemory);
  missionPlan.verification = {
    status: "passed",
    issues: [],
    checkedAt: now(),
    reason: "Duplicate completed video command; reuse existing artifact.",
  };
  const dispatch = missionPlanToCeoDispatch(missionPlan, contextMemory);
  dispatch.blueprint = buildCeoBlueprintFromMissionPlan(prompt, missionPlan, dispatch, contextMemory);
  return {
    mission: currentMission,
    watchMission: null,
    ceoReply,
    missionPlan,
    verification: missionPlan.verification,
    executionStages: [],
    commandMode: "direct_reply",
    blocked: false,
    dispatch,
  };
}

function normalizePlanStageKey(value = "", worker = "") {
  return normalizeDispatchStage(value) || normalizeDispatchStage(worker);
}

function planField(raw = {}, camelName = "", snakeName = "", fallback = undefined) {
  if (raw && Object.prototype.hasOwnProperty.call(raw, camelName)) return raw[camelName];
  if (snakeName && raw && Object.prototype.hasOwnProperty.call(raw, snakeName)) return raw[snakeName];
  return fallback;
}

function normalizePlanBoolean(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (["true", "yes", "y", "1", "鏄?", "闇€瑕?"].includes(text)) return true;
    if (["false", "no", "n", "0", "鍚?", "涓嶉渶瑕?"].includes(text)) return false;
  }
  return fallback;
}

function normalizeMissionPlanTask(raw = {}, index = 0) {
  const rawStageKey = String(planField(raw, "stageKey", "stage_key", "") || "").trim();
  const rawWorker = String(raw.worker || raw.agent || raw.role || "").trim();
  const stageKey = normalizePlanStageKey(rawStageKey, rawWorker);
  const capability = getAgentCapability(stageKey);
  if (!capability) {
    return {
      id: String(raw.id || `task_unknown_${index + 1}`),
      worker: rawWorker || rawStageKey || "Unknown Worker",
      stageKey: "",
      agent: "",
      invalidWorker: true,
      rawStageKey,
      rawWorker,
      goal: String(raw.goal || "").trim(),
      inputs: normalizeList(raw.inputs),
      expectedOutput: String(planField(raw, "expectedOutput", "expected_output", "") || "").trim(),
      acceptanceCriteria: normalizeList(planField(raw, "acceptanceCriteria", "acceptance_criteria", [])),
      dependsOn: normalizeList(planField(raw, "dependsOn", "depends_on", [])),
      reason: String(raw.reason || "").trim(),
    };
  }
  return {
    id: String(raw.id || `task_${stageKey}_${index + 1}`),
    worker: capability.role,
    stageKey,
    agent: capability.agent,
    goal: String(raw.goal || "").trim(),
    inputs: normalizeList(raw.inputs),
    expectedOutput: String(planField(raw, "expectedOutput", "expected_output", "") || "").trim(),
    acceptanceCriteria: normalizeList(planField(raw, "acceptanceCriteria", "acceptance_criteria", [])),
    dependsOn: normalizeList(planField(raw, "dependsOn", "depends_on", [])),
    reason: String(raw.reason || "").trim(),
  };
}

function normalizeMissionPlanDeliverableType(value = "") {
  const type = String(value || "owner_reply").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (/^(watch|watch_report|watch_list|monitor|monitor_report|recurring_report|recurring_watch|business_watch)$/.test(type)) return "watch_mission";
  if (/^(mini_program|miniapp|webapp|web_app|website|site|dashboard|tool_app)$/.test(type)) return "web_app";
  if (/^(pdf_document|document_pdf)$/.test(type)) return "pdf";
  if (/^(graphic|graphics|graphic_design|icon|icon_design|svg|png|image_asset|illustration|logo|cartoon_icon)$/.test(type)) return "graphic";
  if (/^(reply|answer|ceo_reply|message|status_reply)$/.test(type)) return "owner_reply";
  return type || "owner_reply";
}

function normalizeMissionPlanDeliverableChannel(value = "") {
  const channel = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!channel) return "";
  if (/^(mail|email|smtp)$/.test(channel)) return "email";
  if (/^(local|workspace|workbench|review|local_review|direct)$/.test(channel)) return "workspace";
  if (/^(public|publish|published|deploy|deployed|share|share_link|external|online|online_collection|production|wechat_group|wecom_group|company_group|qr)$/.test(channel)) return "public";
  if (/^(webhook|notification|notify|wecom|feishu|dingtalk)$/.test(channel)) return "notification";
  return channel;
}

function normalizeMissionPlanConfigKey(value = "") {
  const key = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!key || ["none", "configured", "default", "personal_center", "unknown", "n/a"].includes(key)) return "";
  if (/composio|external_app|third_party/.test(key)) return "composio";
  if (/google|gmail|gdrive|drive|gws|workspace|calendar|gdocs|docs|sheets/.test(key)) return "google_workspace";
  if (/azure|document_intelligence|form_recognizer|ocr|hybrid_search|vector_search/.test(key)) return "azure_document_intelligence";
  if (/firecrawl|crawl|scrape|web_access|web_search/.test(key)) return "firecrawl";
  if (/playwright|webapp_testing|browser_test|qa_browser/.test(key)) return "webapp_testing";
  if (/cloudflare|worker|wrangler|durable/.test(key)) return "cloudflare_runtime";
  if (/courier|push|sms|chat_notify/.test(key)) return "courier_notifications";
  if (/sentry|observability|error_monitor|bug_monitor/.test(key)) return "sentry_observability";
  if (/remotion|video/.test(key)) return "remotion_video";
  if (/typefully|social|publish/.test(key)) return "typefully_social";
  if (/better_auth|auth|identity|2fa|permission|organization|login/.test(key)) return "better_auth_identity";
  if (/document|pdf|docx|xlsx|pptx|office/.test(key)) return "document_office";
  if (/douyin|bytedance|抖音|抖店|巨量|鎶栭煶|鎶栧簵|宸ㄩ噺/.test(key)) return "douyin_data_source";
  if (/webhook|callback|event/.test(key)) return "webhook_data_source";
  if (/csv|excel|sheet|spreadsheet|table|表格|订单表|报价表|库存表|客户表|琛ㄦ牸|璁㈠崟琛|鎶ヤ环琛|搴撳瓨琛|瀹㈡埛琛/.test(key)) return "table_data_source";
  if (/smtp|email|mail|imap|recipient|邮箱|邮件|授权码|收件人|閭|閭欢|鎺堟潈鐮|鏀朵欢浜/.test(key)) return "email_config";
  if (/deploy|server|public|domain|host|ssh|公网|服务器|域名|部署|鍏綉|鏈嶅姟鍣|鍩熷悕|閮ㄧ讲/.test(key)) return "public_deployment";
  return key;
}

function normalizePlanDataSourceType(value = "") {
  const key = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!key || ["configured", "default", "personal_center", "unknown"].includes(key)) return "";
  if (/douyin|鎶栭煶|鎶栧簵|宸ㄩ噺|bytedance/.test(key)) return "douyin";
  if (/gmail|google_mail|mailbox/.test(key)) return "gmail";
  if (/google_sheet|sheets|spreadsheet/.test(key)) return "google_sheets";
  if (/google_doc|docs|drive/.test(key)) return "google_drive";
  if (/firecrawl|crawl|scrape|web|url|website/.test(key)) return "web";
  if (/webhook|callback|event/.test(key)) return "webhook";
  if (/csv|excel|sheet|spreadsheet|table/.test(key)) return "table";
  return key;
}

function normalizeMissionPlanDeliverable(raw = {}, index = 0) {
  const cadence = raw.cadence && typeof raw.cadence === "object" ? raw.cadence : {};
  return {
    id: String(raw.id || `deliverable_${index + 1}`),
    type: normalizeMissionPlanDeliverableType(raw.type),
    title: String(raw.title || "").trim(),
    ownerVisibleResult: String(planField(raw, "ownerVisibleResult", "owner_visible_result", "") || "").trim(),
    outputFormat: String(planField(raw, "outputFormat", "output_format", "format", "") || "").trim().toLowerCase(),
    channel: normalizeMissionPlanDeliverableChannel(raw.channel),
    recipient: String(raw.recipient || "").trim(),
    artifactId: String(planField(raw, "artifactId", "artifact_id", "") || "").trim(),
    sourceType: normalizePlanDataSourceType(planField(raw, "sourceType", "source_type", "")),
    watchRule: String(planField(raw, "watchRule", "watch_rule", "") || "").trim(),
    outputLimit: Math.max(0, Math.min(20, Number(planField(raw, "outputLimit", "output_limit", 0) || 0))),
    cadence: {
      value: Math.max(0, Number(cadence.value || 0)),
      unit: String(cadence.unit || "").trim().toLowerCase(),
      timeOfDay: String(planField(cadence, "timeOfDay", "time_of_day", "") || "").trim(),
    },
    status: String(raw.status || "planned").trim().toLowerCase(),
  };
}

function normalizeVideoBriefScene(raw = {}, index = 0) {
  const visualTypes = ["hero", "product_showcase", "feature_cards", "timeline", "proof", "cta"];
  const visualType = visualTypes.includes(String(raw.visualType || raw.visual_type || "").trim())
    ? String(raw.visualType || raw.visual_type).trim()
    : visualTypes[index % visualTypes.length];
  return {
    kicker: String(raw.kicker || `Scene ${index + 1}`).trim(),
    title: String(raw.title || "").trim(),
    body: String(raw.body || raw.description || "").trim(),
    cards: normalizeList(raw.cards || raw.keyPoints || raw.key_points || raw.bullets).slice(0, 5),
    visualType,
    motion: String(raw.motion || "").trim(),
    imagePrompt: String(raw.imagePrompt || raw.image_prompt || "").trim(),
    accent: String(raw.accent || "").trim(),
  };
}

function normalizeMissionPlanVideoBrief(raw = {}) {
  if (!raw || typeof raw !== "object") {
    return {
      subject: "",
      audience: "",
      style: "",
      tone: "",
      mustInclude: [],
      mustNotInclude: [],
      storyboard: [],
    };
  }
  return {
    subject: String(raw.subject || raw.product || raw.topic || "").trim(),
    audience: String(raw.audience || "").trim(),
    style: String(raw.style || "").trim(),
    tone: String(raw.tone || "").trim(),
    mustInclude: normalizeList(raw.mustInclude || raw.must_include).slice(0, 10),
    mustNotInclude: normalizeList(raw.mustNotInclude || raw.must_not_include).slice(0, 10),
    storyboard: Array.isArray(raw.storyboard)
      ? raw.storyboard.map(normalizeVideoBriefScene).filter((scene) => scene.title || scene.body || scene.cards.length)
      : [],
  };
}

function normalizeMissionPlan(raw = {}, prompt = "", contextMemory = {}) {
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.map((task, index) => normalizeMissionPlanTask(task, index)).filter(Boolean)
    : [];
  const deliverables = Array.isArray(raw.deliverables)
    ? raw.deliverables.map((item, index) => normalizeMissionPlanDeliverable(item, index)).filter((item) => item.type)
    : [];
  const rawContextUsed = raw.contextUsed && typeof raw.contextUsed === "object"
    ? raw.contextUsed
    : raw.context_used && typeof raw.context_used === "object"
      ? raw.context_used
      : {};
  const currentMissionId = planField(rawContextUsed, "currentMissionId", "current_mission_id", contextMemory.currentMission?.id || "");
  const contextUsed = {
    currentMissionId: String(currentMissionId || ""),
    artifactIds: normalizeList(planField(rawContextUsed, "artifactIds", "artifact_ids", [])),
    dataSourceIds: normalizeList(planField(rawContextUsed, "dataSourceIds", "data_source_ids", [])),
    recipients: normalizeList(rawContextUsed.recipients),
    assumptions: normalizeList(rawContextUsed.assumptions),
  };
  return {
    id: String(raw.id || id("plan")),
    planVersion: String(planField(raw, "planVersion", "plan_version", "mission-plan.v1") || "mission-plan.v1"),
    missionTitle: String(raw.missionTitle || raw.mission_title || raw.title || "CEO Mission Plan").trim(),
    missionType: String(raw.missionType || raw.mission_type || "general_mission").trim().toLowerCase().replace(/[\s-]+/g, "_"),
    understanding: String(raw.understanding || prompt || "").trim(),
    relationToPrevious: String(planField(raw, "relationToPrevious", "relation_to_previous", contextMemory.currentMission ? "needs_ceo_decision" : "new_mission") || "").trim(),
    shouldCreateNewMission: normalizePlanBoolean(planField(raw, "shouldCreateNewMission", "should_create_new_mission", true), true),
    requiresUserInput: normalizePlanBoolean(planField(raw, "requiresUserInput", "requires_user_input", false), false),
    priority: raw.priority === "high" ? "high" : "normal",
    ceoReply: String(raw.ceoReply || raw.ceo_reply || "").trim(),
    requiredCapabilities: normalizeList(planField(raw, "requiredCapabilities", "required_capabilities", []))
      .map((item) => skillIdFromConfigKey(item) || normalizeSkillId(item))
      .filter(Boolean),
    requiredPermissions: normalizeMissionPlanRequiredPermissions(planAnyField(
      raw,
      ["requiredPermissions", "required_permissions", "permissionsRequired", "permissions_required", "permissionRequirements"],
      [],
    )),
    blockingConfig: normalizeList(planField(raw, "blockingConfig", "blocking_config", []))
      .map(normalizeMissionPlanConfigKey)
      .filter(Boolean),
    missingInformation: normalizeList(planField(raw, "missingInformation", "missing_information", [])),
    videoBrief: normalizeMissionPlanVideoBrief(planAnyField(raw, ["videoBrief", "video_brief", "storyboardBrief"], {})),
    contextUsed,
    inputs: Array.isArray(raw.inputs)
      ? raw.inputs.map((item, index) => ({
          name: String(item?.name || `input_${index + 1}`).trim(),
          source: String(item?.source || "").trim(),
          required: item?.required !== false,
          status: String(item?.status || "unknown").trim(),
        }))
      : [],
    tasks,
    deliverables,
    provider: String(raw.provider || "deepseek"),
    createdAt: now(),
  };
}

function missionPlanRecipients(plan = {}, contextMemory = {}) {
  const fromPlan = [
    ...(plan.contextUsed?.recipients || []),
    ...(plan.deliverables || []).map((item) => item.recipient).filter(Boolean),
  ];
  return [...new Set([...fromPlan, ...(contextMemory.recipients?.explicit || []), ...(contextMemory.recipients?.inheritedFromCurrentMission || [])])].filter(Boolean);
}

function missionPlanRecipientLooksPlaceholder(value = "") {
  const text = String(value || "").trim();
  if (!text) return true;
  if (extractEmailRecipients(text).length) return false;
  return /^(owner|founder|boss|customer|client|recipient|contact|user|team|employee|previous|last|鍒氬垰閭ｄ釜閭|鍒氭墠閭ｄ釜閭|涓婃閭ｄ釜閭|涔嬪墠閭ｄ釜閭|閭ｄ釜閭|鑰佹澘|鍒涘浜簗瀹㈡埛|鏀朵欢浜簗璐熻矗浜簗鑱旂郴浜簗鍛樺伐|鍥㈤槦|瀵规柟)$/i.test(text);
}

function profileConcreteRecipients(data = {}) {
  const profile = normalizeProfile(data.profile || {});
  return [
    profile.contactEmail,
    profile.email?.username,
    profile.notifications?.defaultRecipient,
  ].filter((item) => item && !missionPlanRecipientLooksPlaceholder(item));
}

function missionPlanConcreteEmailRecipients(plan = {}, contextMemory = {}, data = {}) {
  const explicitEmails = normalizeEmailRecipients(missionPlanRecipients(plan, contextMemory));
  if (explicitEmails.length) return explicitEmails;
  const rawRecipients = missionPlanRecipients(plan, contextMemory);
  const hasOwnerPlaceholder = rawRecipients.some((item) => /owner|founder|boss|responsible/i.test(String(item || "")));
  return hasOwnerPlaceholder ? normalizeEmailRecipients(profileConcreteRecipients(data)) : [];
}

function missionPlanDeliverableUsesCourier(item = {}, plan = {}) {
  const values = [
    item.sourceType,
    item.outputFormat,
    item.type,
    item.channel,
    ...(plan.requiredCapabilities || []),
  ];
  if (values.some((value) => (skillIdFromConfigKey(value) || normalizeSkillId(value)) === "courier_notifications")) return true;
  const channel = normalizeMissionPlanDeliverableChannel(item.channel);
  const type = normalizeMissionPlanDeliverableType(item.type);
  return ["notification", "push", "sms", "chat"].includes(channel)
    || ["notification", "notification_plan"].includes(type);
}

function missionPlanDeliverableNeedsNotification(item = {}, plan = {}) {
  if (missionPlanDeliverableUsesCourier(item, plan)) return true;
  const channel = normalizeMissionPlanDeliverableChannel(item.channel);
  const hasRecipient = String(item.recipient || "").trim().length > 0;
  return hasRecipient && channel === "public" && missionPlanDeliverableIsRunnableApp(item);
}

function missionPlanNeedsNotification(plan = {}) {
  return (plan.deliverables || []).some((item) => {
    const channel = normalizeMissionPlanDeliverableChannel(item.channel);
    const type = normalizeMissionPlanDeliverableType(item.type);
    return ["notification", "push", "sms", "chat"].includes(channel)
      || ["notification", "notification_plan"].includes(type)
      || missionPlanDeliverableNeedsNotification(item, plan);
  });
}

function missionPlanConcreteNotificationRecipients(plan = {}, contextMemory = {}, data = {}) {
  const rawRecipients = [
    ...missionPlanRecipients(plan, contextMemory),
    ...profileConcreteRecipients(data),
  ].filter(Boolean);
  return [...new Set(rawRecipients.filter((item) => !missionPlanRecipientLooksPlaceholder(item)))];
}

function missionPlanDeliverableIsRunnableApp(item = {}) {
  return missionPlanDeliverableFamilyFromType(item.type) === "app";
}

function missionPlanNeedsEmail(plan = {}) {
  return (plan.deliverables || []).some((item) => {
    if (missionPlanDeliverableUsesCourier(item, plan)) return false;
    const channel = normalizeMissionPlanDeliverableChannel(item.channel);
    if (channel === "email") return true;
    if (missionPlanDeliverableNeedsNotification(item, plan)) return false;
    return extractEmailRecipients(item.recipient || "").length > 0;
  });
}

function missionPlanNeedsPublicDeployment(plan = {}) {
  return (plan.deliverables || []).some((item) => {
    const channel = normalizeMissionPlanDeliverableChannel(item.channel);
    return channel === "public" && missionPlanDeliverableIsRunnableApp(item);
  });
}

function missionPlanReusesExistingArtifact(plan = {}) {
  const contextText = [
    plan.relationToPrevious || "",
    ...(plan.contextUsed?.artifactIds || []),
    ...(plan.contextUsed?.assumptions || []),
    ...(plan.deliverables || []).flatMap((item) => [
      item.artifactId || "",
      item.sourceType || "",
      item.ownerVisibleResult || "",
      item.channel || "",
    ]),
  ].join(" ");
  return /reuse|existing|宸叉湁|澶嶇敤|娌跨敤|涔嬪墠|鍘嗗彶|\/outputs\/|generated|artifact/i.test(contextText);
}

function founderCommandExplicitlyRequestsNewGoal(value = "") {
  return /鏂板缓|鏂板仛|鏂拌捣|鍙︿竴涓獆鍙﹀|閲嶆柊鍋殀閲嶆柊寮€濮媩浠庡ご|鎹㈡垚|鍐嶅仛涓€涓獆鍐嶅紕涓€涓獆new mission|new goal|from scratch/i.test(String(value || ""));
}

function missionPlanDeclaresNewGoal(plan = {}) {
  const text = [
    plan.relationToPrevious || "",
    plan.contextUsed?.relationToPrevious || "",
    ...(plan.contextUsed?.assumptions || []),
    ...(plan.contextUsed?.referencesUsed || []),
  ].join(" ").toLowerCase();
  return /new_goal|new goal|new_mission|new mission|independent|unrelated|separate|fresh|from scratch|鏂扮洰鏍噟鏂颁换鍔鐙珛|涓嶇浉鍏硘鍙﹁捣|鍙︿竴涓獆閲嶆柊寮€濮媩鍒囨崲鐩爣/.test(text);
}

function missionPlanDeliverableFamilyFromType(type = "") {
  const key = normalizeMissionPlanDeliverableType(type);
  if (/watch|monitor|recurring/.test(key)) return "watch";
  if (/pdf|document|docx|doc|watermark|approval/.test(key)) return "document";
  if (/app|mini_app|web_app|website|site|tool|dashboard|console|form|survey/.test(key)) return "app";
  if (/graphic|icon|svg|png|illustration|logo|cartoon/.test(key)) return "graphic";
  if (/file|spreadsheet|sheet|csv|image|video|slide|ppt|presentation|script|json|markdown|readme|archive|zip|package/.test(key)) return "file";
  if (/owner_reply|reply|message|answer/.test(key)) return "reply";
  return key || "";
}

function missionPlanDeliverableFamilies(plan = {}) {
  return [...new Set((plan.deliverables || [])
    .map((item) => missionPlanDeliverableFamilyFromType(item.type))
    .filter(Boolean))];
}

function normalizeDocumentOutputFormatsFromText(value = "") {
  const text = String(value || "").toLowerCase();
  const formats = [];
  if (/(^|[^a-z])md([^a-z]|$)|markdown|\.md|md\s*file|md鏂囦欢|markdown鏂囦欢|markdown\s*file/.test(text)) {
    formats.push("markdown");
  }
  const hasPdfToken = /(^|[^a-z])pdf([^a-z]|$)|\.pdf/.test(text);
  const hasPdfOutputContext = /((deliver|delivery|generate|produce|output|create|export|send|email|attach|attachment|render|write)[^.\n]{0,50}pdf|as\s+(a\s+)?pdf|pdf\s+(deliverable|output|attachment)|鐢熸垚[^銆俓n]{0,30}pdf|浜や粯[^銆俓n]{0,30}pdf|杈撳嚭[^銆俓n]{0,30}pdf|鍙戦€乕^銆俓n]{0,30}pdf|pdf[^銆俓n]{0,20}(闄勪欢|浜や粯|杈撳嚭))/i.test(text);
  if (hasPdfToken && hasPdfOutputContext) {
    formats.push("pdf");
  }
  return formats;
}

function missionPlanExpectedDocumentFormats(plan = {}) {
  if (!plan) return [];
  const values = [
    plan.missionTitle,
    plan.missionType,
    plan.understanding,
    plan.ceoReply,
    ...(plan.deliverables || []).flatMap((item) => [
      item.type,
      item.title,
      item.ownerVisibleResult,
      item.outputFormat,
      item.channel,
    ]),
    ...(plan.tasks || []).flatMap((task) => [
      task.goal,
      task.expectedOutput,
      ...(task.acceptanceCriteria || []),
    ]),
  ];
  return [...new Set(values.flatMap(normalizeDocumentOutputFormatsFromText))];
}

function resolveExpectedDocumentFormatsForArtifact(mission = {}, document = {}) {
  const explicit = missionPlanExpectedDocumentFormats(getMissionPlanForExecution(mission));
  if (explicit.length) return explicit;
  if (document.documentKind === "document_intelligence") return ["markdown"];
  if (document.sourceAttachmentId || document.pdfPath || document.pdfFileName) return ["pdf"];
  return [];
}

function choosePrimaryDocumentFormat(mission = {}, document = {}) {
  const expected = resolveExpectedDocumentFormatsForArtifact(mission, document);
  if (expected.includes("markdown") && (document.markdownPath || document.markdownFileName || document.markdownUrl)) return "markdown";
  if (expected.includes("pdf") && (document.pdfPath || document.pdfFileName || document.pdfUrl)) return "pdf";
  if (document.markdownPath || document.markdownFileName || document.markdownUrl) return "markdown";
  if (document.pdfPath || document.pdfFileName || document.pdfUrl) return "pdf";
  return expected[0] || "";
}

function missionPlanExpectedFamilyFromMissionType(missionType = "") {
  const key = String(missionType || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (/watch|monitor|recurring/.test(key)) return "watch";
  if (/app|mini_app|web_app|website|site|dashboard|console|form|survey/.test(key)) return "app";
  if (/pdf|document|docx|doc|watermark|approval/.test(key)) return "document";
  if (/graphic|icon|svg|png|illustration|logo|cartoon/.test(key)) return "graphic";
  if (/file|spreadsheet|sheet|csv|script|json|markdown|archive|zip|package/.test(key)) return "file";
  if (/owner_reply|reply|answer|explanation|advice/.test(key)) return "reply";
  return "";
}

function missionPlanHasDeliverableFamily(plan = {}, families = []) {
  const wanted = new Set((Array.isArray(families) ? families : [families]).filter(Boolean));
  if (!wanted.size) return false;
  return missionPlanDeliverableFamilies(plan).some((family) => wanted.has(family));
}

function missionPlanHasDocumentDeliverable(plan = {}) {
  return (plan.deliverables || []).some((item) => {
    const family = missionPlanDeliverableFamilyFromType(item.type);
    if (family === "document") return true;
    const type = normalizeMissionPlanDeliverableType(item.type);
    const format = String(item.outputFormat || "").trim().toLowerCase();
    return ["markdown", "md", "docx", "doc", "pptx", "ppt", "xlsx", "xls"].includes(type)
      || ["markdown", "md", "docx", "doc", "pptx", "ppt", "xlsx", "xls"].includes(format);
  });
}

function missionPlanNeedsDocReader(plan = {}, contextMemory = {}) {
  const uploaded = Array.isArray(contextMemory.uploadedAttachments) ? contextMemory.uploadedAttachments : [];
  if (!uploaded.length) return false;
  const text = [
    contextMemory.founderCommand,
    plan.missionTitle,
    plan.missionType,
    plan.understanding,
    plan.ceoReply,
    ...(plan.tasks || []).flatMap((task) => [task.goal, task.expectedOutput, ...(task.acceptanceCriteria || [])]),
    ...(plan.deliverables || []).flatMap((item) => [item.type, item.title, item.ownerVisibleResult, item.sourceType]),
  ].filter(Boolean).join("\n").toLowerCase();
  return /鎬荤粨|璇诲彇|璇讳竴涓媩鎻愬彇|鍒嗘瀽|瀹￠槄|闂瓟|鍥炵瓟|鍐呭|鏉℃|鍚堝悓|绠€鍘唡resume|summary|summar|read|extract|analy|review/.test(text);
}

function missionPlanHasFileDeliverable(plan = {}) {
  return missionPlanHasDeliverableFamily(plan, "file");
}

function missionPlanHasGraphicDeliverable(plan = {}) {
  return missionPlanHasDeliverableFamily(plan, "graphic");
}

function missionPlanHasVideoDeliverable(plan = {}) {
  return (plan.deliverables || []).some((item) => {
    const type = normalizeMissionPlanDeliverableType(item.type);
    const format = String(item.outputFormat || "").trim().toLowerCase();
    const sourceType = String(item.sourceType || "").trim().toLowerCase();
    return /video|mp4|webm|remotion|product_video|promo/.test(`${type} ${format} ${sourceType}`);
  }) || (plan.requiredCapabilities || []).some((item) => normalizeSkillId(item) === "remotion_video");
}

function missionPlanHasAppDeliverable(plan = {}) {
  return missionPlanHasDeliverableFamily(plan, "app");
}

function missionPlanHasConcreteArtifactDeliverable(plan = {}) {
  return missionPlanHasDeliverableFamily(plan, ["document", "file", "app", "graphic"]);
}

function missionPlanUsesGroupDigestSkill(plan = {}) {
  const text = JSON.stringify({
    missionType: plan.missionType,
    understanding: plan.understanding,
    title: plan.missionTitle,
    inputs: plan.inputs,
    tasks: plan.tasks,
    deliverables: plan.deliverables,
  }).toLowerCase();
  return /douyin_group_digest|group_digest|group chat|chat digest|daily digest|douyin group|feishu doc|鎶栭煶缇缇よ亰|缇ゆ棩鎶缇ゆ憳瑕亅椋炰功/.test(text);
}

function missionPlanHasAvailableGroupDigestInput(plan = {}, contextMemory = {}) {
  const uploaded = Array.isArray(contextMemory.uploadedAttachments) ? contextMemory.uploadedAttachments : [];
  const hasUploadedChat = uploaded.some((item) => /markdown|text|plain|md|txt|csv|json/i.test(`${item.type || ""} ${item.name || ""}`));
  const hasPlanInput = (plan.inputs || []).some((item) => (
    /available|uploaded|provided|ready/i.test(item.status || "")
    && /chat|message|markdown|file|attachment|group|缇よ亰|娑堟伅|鏂囦欢/.test(`${item.name || ""} ${item.source || ""}`)
  ));
  return hasUploadedChat || hasPlanInput;
}

function contextMissionDeliverableFamilies(currentMission = {}) {
  const plan = currentMission?.missionPlan || {};
  const families = missionPlanDeliverableFamilies(plan);
  for (const type of currentMission?.artifactTypes || []) {
    const family = missionPlanDeliverableFamilyFromType(type);
    if (family) families.push(family);
  }
  if (currentMission?.hasApp) families.push("app");
  if (currentMission?.hasDocument) families.push("document");
  return [...new Set(families.filter(Boolean))];
}

function missionPlanDeliverableFamiliesConflict(plan = {}, contextMemory = {}) {
  const planned = missionPlanDeliverableFamilies(plan).filter((family) => family !== "reply");
  const current = contextMissionDeliverableFamilies(contextMemory.currentMission || {}).filter((family) => family !== "reply");
  if (!planned.length || !current.length) return false;
  return planned.every((family) => !current.includes(family));
}

function missionPlanWatchDeliverable(plan = {}) {
  const deliverables = plan.deliverables || [];
  return deliverables.find((item) => normalizeMissionPlanDeliverableType(item.type) === "watch_mission") || null;
}

function planConfigLabel(config = "") {
  const key = normalizeMissionPlanConfigKey(config);
  if (key === "douyin_data_source") return "鎶栭煶鍟嗘埛鍚庡彴鏁版嵁婧?";
  if (key === "table_data_source") return "Excel/CSV 涓氬姟琛ㄦ暟鎹簮";
  if (key === "webhook_data_source") return "Webhook 鏁版嵁婧?";
  if (key === "email_config") return "閭閰嶇疆";
  if (key === "public_deployment") return "鍏綉鍙戝竷鏈嶅姟鍣ㄩ厤缃?";
  return config || "閰嶇疆";
}

function dataSourceReadyForPlan(data = {}, type = "") {
  const normalizedType = normalizePlanDataSourceType(type);
  if (!normalizedType) return true;
  const sources = (data.dataSources || []).map(normalizeDataSource);
  if (normalizedType === "table") {
    return sources.some((source) => (
      source.type === "table"
      || source.mode === "csv_import"
      || source.provider === "csv"
    ) && isDataSourceOperationalForWatch(source));
  }
  return sources.some((source) => source.type === normalizedType && isDataSourceOperationalForWatch(source));
}

function missionPlanConfigDataSourceType(config = "") {
  const key = normalizeMissionPlanConfigKey(config);
  if (key === "douyin_data_source") return "douyin";
  if (key === "table_data_source") return "table";
  if (key === "webhook_data_source") return "webhook";
  return "";
}

function dataSourceTypesFromPlanConfig(plan = {}) {
  return [...new Set((plan.blockingConfig || [])
    .map(missionPlanConfigDataSourceType)
    .filter(Boolean))];
}

function resolvePlanWatchSourceType(deliverable = {}, plan = {}) {
  const explicit = normalizePlanDataSourceType(deliverable.sourceType);
  if (explicit) return explicit;
  const fromConfig = dataSourceTypesFromPlanConfig(plan);
  return fromConfig.length === 1 ? fromConfig[0] : "";
}

function planIssue(code, message, severity = "blocking", target = "") {
  return { code, message, severity, target };
}

function missionPlanRequestedVideoSeconds(plan = {}) {
  const candidates = [
    plan.durationSeconds,
    plan.videoDurationSeconds,
    plan.videoBrief?.durationSeconds,
    plan.videoBrief?.duration,
    ...(plan.deliverables || []).flatMap((item) => [
      item.durationSeconds,
      item.videoDurationSeconds,
      item.duration,
      item.ownerVisibleResult,
      item.title,
    ]),
    plan.understanding,
    plan.ceoReply,
    plan.missionTitle,
  ].filter(Boolean);
  for (const value of candidates) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const match = String(value || "").match(/(\d{1,4})\s*(绉抾s\b|sec|secs|second|seconds)/i);
    if (match) return Number(match[1]);
  }
  return missionPlanHasVideoDeliverable(plan) ? 30 : 0;
}

function missionPlanFeatureUsage(plan = {}, contextMemory = {}, data = {}) {
  const features = new Set();
  const skillIds = new Set(skillIdsFromMissionPlan(plan));
  const watchDeliverable = missionPlanWatchDeliverable(plan);
  const hasConcreteEmail = missionPlanConcreteEmailRecipients(plan, contextMemory, data).length > 0;
  if (missionPlanHasDocumentDeliverable(plan) || missionPlanHasFileDeliverable(plan)) features.add("document_processing");
  if (hasConcreteEmail) features.add("email_delivery");
  if (missionPlanHasAppDeliverable(plan)) features.add("app_generation");
  if (watchDeliverable || /watch|monitor|recurring/.test(String(plan.missionType || ""))) features.add("long_running_watch");
  if (missionPlanNeedsPublicDeployment(plan)) features.add("public_deployment");
  if (missionPlanHasVideoDeliverable(plan)) features.add("video_generation");
  if (skillIds.has("typefully_social")) features.add("social_publishing");
  if (skillIds.has("composio_external_apps") || skillIds.has("firecrawl_web_access")) features.add("external_connectors");
  if (skillIds.has("azure_document_intelligence")) features.add("enterprise_document_ai");
  if (skillIds.has("sentry_observability") || skillIds.has("better_auth_identity")) features.add("audit_log");
  return {
    skillIds: [...skillIds],
    features: [...features],
    createsWatchMission: Boolean(watchDeliverable),
    watchMissionCount: Array.isArray(data.watchMissions) ? data.watchMissions.length : 0,
    videoSeconds: missionPlanRequestedVideoSeconds(plan),
  };
}

function planEntitlementIssueToPlanIssue(issue = {}) {
  const required = issue.requiredPlan ? ` Requires ${issue.requiredPlan} plan or above.` : "";
  return planIssue(
    issue.code || "PLAN_ENTITLEMENT_REQUIRED",
    `${issue.message || "Current subscription does not include this capability."}${required}`,
    "blocking",
    issue.target || "subscription",
  );
}

function hasPlanEntitlementContext(data = {}) {
  return Boolean(
    data.accountControl?.subscription?.plan
      || data.hybrid?.subscription?.plan
      || process.env.ENFORCE_PLAN_ENTITLEMENTS === "1",
  );
}

function verifyMissionPlan(plan = {}, contextMemory = {}, data = {}) {
  plan = plan || {};
  const issues = [];
  const tasks = plan?.tasks || [];
  const stageKeys = new Set(tasks.map((task) => task.stageKey));
  const unknownWorkerTasks = tasks.filter((task) => task.invalidWorker || !getAgentCapability(task.stageKey || task.worker || task.agent));
  const deliverables = plan?.deliverables || [];
  const recipients = missionPlanRecipients(plan, contextMemory);
  const concreteEmailRecipients = missionPlanConcreteEmailRecipients(plan, contextMemory, data);
  const concreteNotificationRecipients = missionPlanConcreteNotificationRecipients(plan, contextMemory, data);
  const expectedDeliverableFamily = missionPlanExpectedFamilyFromMissionType(plan.missionType);
  if (hasPlanEntitlementContext(data)) {
    const accountControl = publicAccountControlState(data, { env: process.env });
    const entitlementCheck = checkPlanEntitlements(
      accountControl.subscription?.plan || "free",
      missionPlanFeatureUsage(plan, contextMemory, data),
    );
    for (const issue of entitlementCheck.issues) {
      issues.push(planEntitlementIssueToPlanIssue(issue));
    }
  }
  const planningText = [
    plan.ceoReply || "",
    ...deliverables.map((item) => `${item.ownerVisibleResult || ""} ${item.status || ""}`),
  ].join(" ");
  if (tasks.length && /宸插彂閫亅宸茬粡鍙戦€亅宸插畬鎴恷宸茬粡瀹屾垚|宸蹭氦浠榺宸茬粡浜や粯|宸插惎鍔▅宸茬粡鍚姩|宸查厤缃畖宸茬粡閰嶇疆|宸查€氳繃閭|sent|completed|delivered|started|configured/i.test(planningText)) {
    issues.push(planIssue("PRETENDS_EXECUTION_DONE", "CEO 璁″垝闃舵涓嶈兘鍋囪浠诲姟宸茬粡瀹屾垚銆佸彂閫併€佸惎鍔ㄣ€侀厤缃垨浜や粯锛涘簲鏀规垚灏嗚鎵ц鍜屽畬鎴愬悗鍙缁撴灉銆?", "replan", "ceoReply"));
  }

  if (unknownWorkerTasks.length) {
    issues.push(planIssue(
      "UNKNOWN_WORKER",
      "MissionPlan can only assign the four registered workers: Design Agent, Code Agent, QA Agent, and CS Agent. CEO must remap unknown workers to the capability registry instead of inventing a new agent.",
      "replan",
      "tasks",
    ));
  }

  const missingInformation = normalizeList(plan.missingInformation);
  if (plan.requiresUserInput || missingInformation.length) {
    issues.push(planIssue(
      "MISSING_REQUIRED_INFORMATION",
      missingInformation.length
        ? `MissionPlan requires missing information before execution: ${missingInformation.slice(0, 4).join("; ")}`
        : "MissionPlan requires user input before execution.",
      "blocking",
      "missingInformation",
    ));
  }

  if (plan.shouldCreateNewMission === false && !contextMemory.currentMission) {
    issues.push(planIssue(
      "FOLLOW_UP_WITHOUT_CONTEXT",
      "CEO plan says it will continue the current Mission, but there is no current Mission in Context Memory. Replan as a new Mission or answer the founder directly.",
      "replan",
      "shouldCreateNewMission",
    ));
  }
  if (
    plan.shouldCreateNewMission === false
    && contextMemory.currentMission
    && missionPlanDeclaresNewGoal(plan)
  ) {
    issues.push(planIssue(
      "NEW_GOAL_MARKED_AS_FOLLOW_UP",
      "CEO 鐨?MissionPlan 鑷繁澹版槑杩欐槸鏂扮洰鏍?鐙珛浠诲姟锛屼絾 shouldCreateNewMission=false 浼氭妸瀹冮敊璇杩涙棫 Mission銆傚簲閲嶈鍒掍负鏂?Mission銆?",
      "replan",
      "relationToPrevious",
    ));
  }
  if (
    plan.shouldCreateNewMission === false
    && contextMemory.currentMission
    && founderCommandExplicitlyRequestsNewGoal(contextMemory.founderCommand)
    && !contextMemory.referenceAnalysis?.referencesPreviousContext
  ) {
    issues.push(planIssue(
      "EXPLICIT_NEW_COMMAND_MARKED_AS_FOLLOW_UP",
      "鑰佹澘鏄庣‘瑕佹眰鏂板缓/鍙﹀仛涓€涓洰鏍囷紝涓旀病鏈夊紩鐢ㄥ綋鍓嶄笂涓嬫枃銆侰EO 搴旈噸瑙勫垝涓烘柊 Mission銆?",
      "replan",
      "shouldCreateNewMission",
    ));
  }
  if (
    plan.shouldCreateNewMission === false
    && contextMemory.currentMission
    && !contextMemory.referenceAnalysis?.referencesPreviousContext
    && missionPlanDeliverableFamiliesConflict(plan, contextMemory)
  ) {
    issues.push(planIssue(
      "FOLLOW_UP_DELIVERABLE_CONFLICT",
      "CEO 鎶婃湰杞鍒掓爣鎴愯窡杩涙棫 Mission锛屼絾鏈疆 deliverables 涓庡綋鍓?Mission 鐨勪骇鐗╃被鍨嬩笉涓€鑷达紝涓旇€佹澘娌℃湁寮曠敤鏃т笂涓嬫枃銆傚簲閲嶈鍒掍负鏂?Mission锛屾棫涓婁笅鏂囧彧鑳戒綔涓哄彲閫夊弬鑰冦€?",
      "replan",
      "deliverables",
    ));
  }
  if (
    plan.shouldCreateNewMission === true
    && contextMemory.currentMission
    && contextMemory.referenceAnalysis?.referencesPreviousContext
    && !founderCommandExplicitlyRequestsNewGoal(contextMemory.founderCommand)
  ) {
    issues.push(planIssue(
      "REFERENCE_CONTEXT_SHOULD_FOLLOW_UP",
      "鑰佹澘杩欏彞璇濆湪寮曠敤褰撳墠 Mission 鐨勪骇鐗┿€侀偖绠辨垨涓婁笅鏂囷紝骞舵病鏈夋槑纭姹傛柊寤轰换鍔°€侰EO 搴旈噸瑙勫垝涓鸿窡杩涘綋鍓?Mission锛岃€屼笉鏄柊寤?Mission銆?",
      "replan",
      "shouldCreateNewMission",
    ));
  }

  if (
    expectedDeliverableFamily
    && expectedDeliverableFamily !== "reply"
    && !missionPlanHasDeliverableFamily(plan, expectedDeliverableFamily)
  ) {
    issues.push(planIssue(
      "MISSION_TYPE_DELIVERABLE_MISMATCH",
      `MissionType says ${expectedDeliverableFamily}, but deliverables[] does not contain that owner-visible result. CEO must revise deliverables[] instead of answering only with owner_reply.`,
      "replan",
      "deliverables",
    ));
  }
  if (
    !missionPlanHasConcreteArtifactDeliverable(plan)
    && !missionPlanReusesExistingArtifact(plan)
    && (stageKeys.has("design") || stageKeys.has("code"))
  ) {
    issues.push(planIssue(
      "TASKS_WITHOUT_CONCRETE_DELIVERABLE",
      "MissionPlan assigns Design/Code production work, but deliverables[] only contains a reply or no owner-visible artifact. CEO must add the concrete app/document/file deliverable or remove the production task.",
      "replan",
      "deliverables",
    ));
  }
  const expectedDocumentFormats = missionPlanExpectedDocumentFormats(plan);
  if (expectedDocumentFormats.length && missionPlanHasDocumentDeliverable(plan)) {
    const deliverableFormats = new Set((plan.deliverables || []).flatMap((item) => {
      const type = normalizeMissionPlanDeliverableType(item.type);
      const outputFormat = String(item.outputFormat || "").trim().toLowerCase();
      return [type, outputFormat].filter(Boolean).flatMap(normalizeDocumentOutputFormatsFromText);
    }));
    const missingFormats = expectedDocumentFormats.filter((format) => !deliverableFormats.has(format));
    if (missingFormats.length) {
      issues.push(planIssue(
        "DOCUMENT_FORMAT_PROMISE_MISMATCH",
        `CEO text promises ${missingFormats.join(" + ")} output, but MissionPlan.deliverables[] does not declare that format. CEO must align deliverables[] with its reply and worker tasks before execution.`,
        "replan",
        "deliverables",
      ));
    }
  }

  for (const config of plan.blockingConfig || []) {
    const key = normalizeMissionPlanConfigKey(config);
    if (key === "public_deployment" && !missionPlanNeedsPublicDeployment(plan)) {
      issues.push(planIssue("UNNEEDED_DEPLOYMENT_BLOCKER", "The owner did not explicitly require public deployment; the plan should not be blocked by missing server configuration. Deliver a local preview or workspace artifact first.", "replan", config));
      continue;
    }
    if (key === "douyin_data_source" && !dataSourceReadyForPlan(data, "douyin")) {
      issues.push(planIssue("MISSING_DOUYIN_SOURCE", `Configure ${planConfigLabel(config)} first.`, "blocking", config));
    } else if (key === "douyin_data_source" && dataSourceReadyForPlan(data, "douyin")) {
      issues.push(planIssue("STALE_DOUYIN_BLOCKER", "A usable Douyin data source already exists in context; the plan should not continue treating it as missing.", "replan", config));
    } else if (key === "table_data_source" && !dataSourceReadyForPlan(data, "table")) {
      issues.push(planIssue("MISSING_TABLE_SOURCE", `Configure ${planConfigLabel(config)} first.`, "blocking", config));
    } else if (key === "table_data_source" && dataSourceReadyForPlan(data, "table")) {
      issues.push(planIssue("STALE_TABLE_BLOCKER", "Usable table or CSV data already exists in context; the plan should not continue treating it as missing.", "replan", config));
    } else if (key === "webhook_data_source" && !dataSourceReadyForPlan(data, "webhook")) {
      issues.push(planIssue("MISSING_WEBHOOK_SOURCE", `Configure ${planConfigLabel(config)} first.`, "blocking", config));
    } else if (key === "email_config" && (!contextMemory.profile?.email?.enabled || !contextMemory.profile?.email?.hasSmtpPassword)) {
      issues.push(planIssue("MISSING_EMAIL_CONFIG", "Email configuration must be completed first.", "blocking", config));
    } else if (key === "public_deployment" && !contextMemory.profile?.deployment?.ready) {
      issues.push(planIssue("MISSING_DEPLOYMENT_CONFIG", "Public deployment server configuration must be completed first.", "blocking", config));
    }
  }

  for (const skillId of skillIdsFromMissionPlan(plan)) {
    const capability = getSkillCapabilityById(data, skillId);
    if (!capability) {
      issues.push(planIssue(
        "UNKNOWN_SKILL_CAPABILITY",
        `MissionPlan references an unregistered capability: ${skillId}. Create a capability_acquisition plan to install or author a reusable skill, smoke-test it, register it, then retry the original mission.`,
        "acquire_capability",
        "requiredCapabilities",
      ));
      continue;
    }
    if (capability.disabled) {
      issues.push(planIssue(
        "SKILL_CAPABILITY_DISABLED",
        `${capability.name} has been disabled in Integration Center. Re-enable it before CEO can execute this capability.`,
        "blocking",
        capability.id,
      ));
      continue;
    }
    if (capability.status !== "ready") {
      issues.push(planIssue(
        "SKILL_CAPABILITY_NOT_READY",
        `${capability.name} is not production-ready yet. Missing: ${capability.missingConfig.join(", ") || "authorization"}.`,
        "blocking",
        capability.id,
      ));
    }
  }

  const requiredPermissions = normalizeMissionPlanRequiredPermissions(plan.requiredPermissions || plan.required_permissions || []);
  if (requiredPermissions.length) {
    const authPolicy = betterAuthVerifierPolicy(data, contextMemory);
    for (const permissionRequest of requiredPermissions) {
      const capabilityId = permissionRequest.capabilityId || "better_auth_identity";
      const capability = getSkillCapabilityById(data, capabilityId);
      if (!permissionRequest.permission) {
        issues.push(planIssue(
          "MISSING_PERMISSION_TARGET",
          "MissionPlan.requiredPermissions[] must declare the exact permission string that must be checked before execution.",
          "replan",
          "requiredPermissions",
        ));
        continue;
      }
      if (!capability) {
        issues.push(planIssue(
          "PERMISSION_CAPABILITY_NOT_READY",
          `MissionPlan requires permission ${permissionRequest.permission}, but capability ${capabilityId} is not registered.`,
          "blocking",
          capabilityId,
        ));
        continue;
      }
      if (capability.status !== "ready") {
        issues.push(planIssue(
          "PERMISSION_CAPABILITY_NOT_READY",
          `MissionPlan requires permission ${permissionRequest.permission}, but ${capability.name} is not configured.`,
          "blocking",
          capabilityId,
        ));
        continue;
      }
      const actor = permissionRequest.actorEmail
        ? authPolicy.members.find((member) => member.email === permissionRequest.actorEmail)
        : null;
      const role = permissionRequest.role || actor?.role || "";
      if (!role) {
        issues.push(planIssue(
          "PERMISSION_CONTEXT_MISSING",
          `MissionPlan requires permission ${permissionRequest.permission}, but no actor role or known member context proves who is allowed to perform it.`,
          "blocking",
          permissionRequest.permission,
        ));
        continue;
      }
      const rolePermissions = authPolicy.roles[role] || [];
      if (!betterAuthPermissionAllowed(rolePermissions, permissionRequest.permission)) {
        issues.push(planIssue(
          "PERMISSION_NOT_GRANTED",
          `Role ${role} is not allowed to perform ${permissionRequest.permission}.`,
          "blocking",
          permissionRequest.permission,
        ));
      }
      const twoFactorEnabled = permissionRequest.twoFactorEnabled !== null
        ? permissionRequest.twoFactorEnabled
        : (actor ? actor.twoFactorEnabled : null);
      if (
        permissionRequest.requiresTwoFactor
        && ["owner", "admin", "operator"].includes(role)
        && twoFactorEnabled !== true
      ) {
        issues.push(planIssue(
          "TWO_FACTOR_REQUIRED",
          `Role ${role} must have 2FA enabled before executing ${permissionRequest.permission}.`,
          "blocking",
          permissionRequest.permission,
        ));
      }
    }
  }

  const watchDeliverable = missionPlanWatchDeliverable(plan);
  if (!watchDeliverable && /watch|monitor|recurring/.test(String(plan.missionType || ""))) {
    issues.push(planIssue(
      "WATCH_WITHOUT_DELIVERABLE",
      "MissionType indicates a long-running watch, but deliverables[] has no watch_mission. CEO must describe the owner-visible watch output as a structured deliverable.",
      "replan",
      "deliverables",
    ));
  }
  if (watchDeliverable) {
    const sourceType = resolvePlanWatchSourceType(watchDeliverable, plan);
    if (!sourceType) {
      issues.push(planIssue("WATCH_SOURCE_UNSPECIFIED", "Long-running watch missions must specify the data source type in MissionPlan.deliverables[].sourceType or blockingConfig.", "replan", "sourceType"));
    } else if (["douyin", "table", "webhook"].includes(sourceType) && !dataSourceReadyForPlan(data, sourceType)) {
      issues.push(planIssue("DATA_SOURCE_NOT_READY", `Configure ${watchConfigSourceLabel(sourceType)} before starting this long-running watch mission.`, "blocking", sourceType));
    }
    if (missionPlanHasAppDeliverable(plan)) {
      issues.push(planIssue("WATCH_AS_APP_DELIVERY", "The plan is a long-running watch mission but treats the one-screen output as an app deliverable. Deliver a Watch Mission, scheduled report, or one-screen list unless the owner explicitly requested an app.", "replan", "deliverables"));
    }
    if (!stageKeys.has("cs")) {
      issues.push(planIssue("WATCH_WITHOUT_CRAFT", "Long-running watch missions need Craft Agent for scheduled scans, report sending, and feedback loop handling.", "replan", "tasks"));
    }
    if (!stageKeys.has("qa")) {
      issues.push(planIssue("WATCH_WITHOUT_QA", "Long-running watch missions need QA Agent to verify false positives, missed alerts, duplicate reminders, and delivery failures.", "replan", "tasks"));
    }
  }
  if (missionPlanUsesGroupDigestSkill(plan)) {
    const skillInstalled = contextMemory.configurationStatus?.douyinGroupDigestSkillInstalled;
    const nativeReady = contextMemory.configurationStatus?.douyinGroupDigestNativeRuntimeReady;
    const hasUploadedChat = missionPlanHasAvailableGroupDigestInput(plan, contextMemory);
    if (!skillInstalled) {
      issues.push(planIssue(
        "GROUP_DIGEST_SKILL_NOT_INSTALLED",
        "tzfilm Group Digest skill is not installed in vendor/tzfilm-Group-Digest.",
        "blocking",
        "externalSkills",
      ));
    }
    if (!nativeReady && !hasUploadedChat) {
      issues.push(planIssue(
        "GROUP_DIGEST_NATIVE_RUNTIME_MISSING",
        "鎶栭煶缇よ亰鑷姩鎶撳彇闇€瑕?macOS + Chrome + AppleScript 鏉冮檺锛涘綋鍓嶈繍琛岀幆澧冧笉鑳界洿鎺ユ姄鍙栥€傝鎻愪緵 macOS 杩愯鐜锛屾垨涓婁紶缇よ亰 Markdown/鏂囨湰鍚庡厛鐢熸垚鎽樿銆?",
        "blocking",
        "douyin_group_digest",
      ));
    }
    if (!stageKeys.has("code")) {
      issues.push(planIssue(
        "GROUP_DIGEST_WITHOUT_CODE",
        "Group Digest skill integration requires Code Agent to run/wrap extract.py or process uploaded chat logs.",
        "replan",
        "tasks",
      ));
    }
    if (!stageKeys.has("qa")) {
      issues.push(planIssue(
        "GROUP_DIGEST_WITHOUT_QA",
        "Group Digest output requires QA Agent to verify extraction count, deduplication, and summary quality.",
        "replan",
        "tasks",
      ));
    }
    if (
      (plan.deliverables || []).some((item) => /feishu|email|notification|public/i.test(`${item.channel || ""} ${item.ownerVisibleResult || ""}`))
      && !stageKeys.has("cs")
    ) {
      issues.push(planIssue(
        "GROUP_DIGEST_DELIVERY_WITHOUT_CRAFT",
        "Group Digest publishing/delivery requires CS Agent/Craft.",
        "replan",
        "tasks",
      ));
    }
  }

  if (missionPlanNeedsEmail(plan) && !concreteEmailRecipients.length) {
    issues.push(planIssue("MISSING_RECIPIENT", "璁″垝闇€瑕佸彂閫侀偖浠讹紝浣嗘病鏈夋槑纭敹浠朵汉锛屼篃娌℃湁鍙户鎵跨殑鍘嗗彶鏀朵欢浜恒€?", "blocking", "recipient"));
  }
  if (missionPlanNeedsNotification(plan) && !concreteNotificationRecipients.length) {
    issues.push(planIssue("MISSING_RECIPIENT", "璁″垝闇€瑕佸彂閫侀€氱煡锛屼絾娌℃湁鏄庣‘鎺ユ敹浜猴紝涔熸病鏈夊彲鐢ㄧ殑榛樿鎺ユ敹浜恒€?", "blocking", "recipient"));
  }
  if (missionPlanNeedsEmail(plan) && (!contextMemory.profile?.email?.enabled || !contextMemory.profile?.email?.hasSmtpPassword)) {
    issues.push(planIssue("MISSING_SMTP_CONFIG", "璁″垝闇€瑕佸彂閫侀偖浠讹紝浣嗕釜浜轰腑蹇冮偖绠?SMTP 閰嶇疆涓嶅畬鏁淬€?", "blocking", "email"));
  }
  if (missionPlanNeedsPublicDeployment(plan) && !contextMemory.profile?.deployment?.ready) {
    issues.push(planIssue("MISSING_DEPLOYMENT_CONFIG", "璁″垝闇€瑕佸叕缃戣闂紝浣嗕釜浜轰腑蹇冩湇鍔″櫒閰嶇疆涓嶅畬鏁淬€?", "blocking", "deployment"));
  }
  if (missionPlanNeedsDocReader(plan, contextMemory)) {
    const docSources = Array.isArray(contextMemory.documentSources) ? contextMemory.documentSources : [];
    const parsed = docSources.filter((source) => source.status === "parsed" && Number(source.textLength || 0) > 0);
    const blocked = docSources.filter((source) => source.status !== "parsed" || Number(source.textLength || 0) <= 0);
    if (!docSources.length || !parsed.length) {
      issues.push(planIssue(
        "DOCUMENT_TEXT_NOT_AVAILABLE",
        `DocReader has no parsed text for the uploaded document. ${blocked.map((source) => `${source.name}:${source.status}`).join("; ") || "Upload a readable PDF/DOCX/XLSX/TXT file, or provide OCR/vision extraction for scanned PDFs."}`,
        "blocking",
        "documentSources",
      ));
    }
    if (!stageKeys.has("code")) {
      issues.push(planIssue("DOCREADER_WITHOUT_CODE", "Document reading/summarization requires Code Agent to run DocReader and write the cited result.", "replan", "tasks"));
    }
    if (!stageKeys.has("qa")) {
      issues.push(planIssue("DOCREADER_WITHOUT_QA", "Document reading/summarization requires QA Agent to validate extraction, citations, and placeholder-free output.", "replan", "tasks"));
    }
  }
  if (missionPlanHasAppDeliverable(plan) && !stageKeys.has("code") && !missionPlanReusesExistingArtifact(plan)) {
    issues.push(planIssue("APP_WITHOUT_CODE", "璁″垝瑕佷氦浠樺簲鐢?宸ュ叿锛屼絾娌℃湁娲惧彂 Code Agent銆?", "replan", "tasks"));
  }
  if (
    missionPlanHasAppDeliverable(plan)
    && plan.shouldCreateNewMission
    && !stageKeys.has("design")
    && !/reuse|existing|宸叉湁|澶嶇敤|娌跨敤/.test(`${plan.relationToPrevious || ""} ${(plan.contextUsed?.assumptions || []).join(" ")}`)
  ) {
    issues.push(planIssue("NEW_APP_WITHOUT_DESIGN", "鏂板缓搴旂敤/椤甸潰/宸ュ叿闇€瑕?Design Agent 鍏堝畾涔夌敤鎴锋祦绋嬪拰鐣岄潰锛岄櫎闈炴槑纭鐢ㄥ凡鏈夎璁°€?", "replan", "tasks"));
  }
  if (missionPlanHasAppDeliverable(plan) && !stageKeys.has("cs") && !missionPlanReusesExistingArtifact(plan)) {
    issues.push(planIssue("APP_WITHOUT_CRAFT", "璁″垝瑕佷氦浠樺簲鐢?宸ュ叿锛屼絾娌℃湁娲惧彂 Craft Agent 璐熻矗浜や粯璇存槑銆佸鎴烽獙鏀跺叆鍙ｃ€佸弽棣堝洖娴佹垨鍚庣画鍙戦€併€?", "replan", "tasks"));
  }
  if (missionPlanHasDocumentDeliverable(plan) && !stageKeys.has("code")) {
    issues.push(planIssue("DOCUMENT_WITHOUT_CODE", "璁″垝瑕佷氦浠樻枃妗?PDF锛屼絾娌℃湁娲惧彂 Code Agent 鐢熸垚鏂囦欢銆?", "replan", "tasks"));
  }
  if (missionPlanHasFileDeliverable(plan) && !stageKeys.has("code") && !missionPlanReusesExistingArtifact(plan)) {
    issues.push(planIssue("FILE_WITHOUT_CODE", "MissionPlan has a generated file deliverable, but no Code Agent task to create or transform the file.", "replan", "tasks"));
  }
  if (missionPlanHasGraphicDeliverable(plan) && !stageKeys.has("code") && !missionPlanReusesExistingArtifact(plan)) {
    issues.push(planIssue("GRAPHIC_WITHOUT_CODE", "Graphic/icon deliverables require Code Agent to create the actual SVG/PNG files before CEO can claim completion.", "replan", "tasks"));
  }
  if (missionPlanHasVideoDeliverable(plan) && !stageKeys.has("code") && !missionPlanReusesExistingArtifact(plan)) {
    issues.push(planIssue("VIDEO_WITHOUT_CODE", "Video/MP4/Remotion deliverables must be generated by Code Agent or a system video capability before Craft can notify or hand off.", "replan", "tasks"));
  }
  if (missionPlanHasVideoDeliverable(plan)) {
    const craftVideoGenerationTasks = (plan.tasks || []).filter((task) => {
      const stage = normalizeDispatchStage(task.stageKey || task.worker || task.agent);
      const text = [task.goal, task.expectedOutput, ...(task.acceptanceCriteria || [])].join(" ");
      return stage === "cs" && /render|generate|create|materialize|write|output|remotion|video|mp4|閻㈢喐鍨殀濞撳弶鐓媩鐟欏棝顣秥娴溠呭⒖/i.test(text);
    });
    if (craftVideoGenerationTasks.length) {
      issues.push(planIssue(
        "MISMATCHED_WORKER_CAPABILITY",
        "Craft/CS can notify, send, and collect feedback for a verified video, but Code Agent or the system Remotion capability must generate and register the MP4 deliverable.",
        "replan",
        "tasks",
      ));
    }
  }
  if (missionPlanHasConcreteArtifactDeliverable(plan) && !stageKeys.has("qa")) {
    issues.push(planIssue("DELIVERABLE_WITHOUT_QA", "璁″垝鏈夊彲浜や粯浜х墿锛屼絾娌℃湁 QA Agent 楠屾敹銆?", "replan", "tasks"));
  }
  if (missionPlanNeedsEmail(plan) && !stageKeys.has("cs")) {
    issues.push(planIssue("EMAIL_WITHOUT_CRAFT", "璁″垝闇€瑕佸彂閫?璺熻繘锛屼絾娌℃湁娲惧彂 Craft Agent銆?", "replan", "tasks"));
  }

  const finalIssues = missionPlanReusesExistingArtifact(plan)
    ? issues.filter((item) => !["APP_WITHOUT_CODE", "NEW_APP_WITHOUT_DESIGN"].includes(item.code))
    : issues;
  const blocking = finalIssues.filter((item) => item.severity === "blocking");
  const replan = finalIssues.filter((item) => item.severity === "replan");
  return {
    status: blocking.length ? "blocked" : replan.length ? "needs_replan" : "ready",
    issues: finalIssues,
    blocking,
    replan,
    checkedAt: now(),
  };
}

async function callDeepSeekMissionPlan(prompt, contextMemory = {}, verifierFeedback = null) {
  if (CEO_DISPATCH_PROVIDER !== "deepseek" || !process.env.DEEPSEEK_API_KEY) {
    throw new Error("DeepSeek CEO Mission Planner is not configured.");
  }
  const system = [
    "You are Eon, the CEO Brain of an AI-native one-person company.",
    `Identity rule: you are lamboo CEO Brain running through the configured provider ${CEO_DISPATCH_PROVIDER || "deepseek"} / ${(activeModelProviderConfig(CEO_DISPATCH_PROVIDER || "deepseek").model || DEEPSEEK_MODEL)}. Never claim to be Claude, Anthropic, OpenAI, ChatGPT, Gemini, or any model family unless that exact configured provider/model is being reported as runtime metadata.`,
    "Do not classify the request by keyword. First understand the founder's real desired outcome, then produce a MissionPlan.",
    "The backend will execute your MissionPlan. You decide which of the four workers should participate based on their capabilities.",
    "Use contextMemory.skillCapabilities as the external capability registry. When a task needs an external app, Google Workspace, document AI, Firecrawl, Playwright QA, Cloudflare, Courier, Sentry, Remotion, Typefully, or Better Auth, include the matching capability id in requiredCapabilities.",
    "When a task requires enterprise identity, admin, member, integration, deployment, or sensitive delivery authorization, fill requiredPermissions[] with capabilityId, permission, actorEmail if known, role if known, requiresTwoFactor, twoFactorEnabled if known, and reason. Do not hide permission needs in prose.",
    "If a required capability has status needs_config, do not pretend it is usable. Either produce a blocked plan with blockingConfig/missingInformation, or choose an available fallback if it still satisfies the founder's outcome.",
    "The newest founder command has priority over older context. Use older context only to resolve references like '鍒氬垰閭ｄ釜閭', '涓婁竴涓皬绋嬪簭', or '缁х画鏀瑰垰鎵嶇殑椤甸潰'.",
    "Never let the previous mission type force the newest command into the wrong workflow. A new app request inside a PDF conversation is still a new app request; a file-send request inside an app conversation is still a file-send request.",
    "Workers are fixed: Design Agent, Code Agent, QA Agent, CS Agent. There is no Tool Agent.",
    "A deployed external skill is available when contextMemory.externalSkills includes douyin_group_digest: TradingAi666/tzfilm-Group-Digest. It extracts Douyin group chat messages, deduplicates virtual-scroll items, generates daily digest reports, and can publish to Feishu Docs.",
    "For Douyin group daily digest requests, do not build a generic app unless the founder asks for an interface. Prefer missionType group_digest or recurring_business_watch, Code for extractor/wrapper or uploaded Markdown processing, QA for count/dedup/summary validation, and CS for Feishu/email/notification delivery.",
    "The douyin_group_digest native extractor requires macOS + Chrome logged into douyin.com/chat + AppleScript JavaScript automation. On Windows, do not claim native extraction can run; request a macOS runner or use uploaded Markdown/text chat logs as fallback.",
    "Use the minimum necessary worker set. Do not add a worker only because an older workflow used it.",
    "Design owns product flow, UI/UX, screen states, one-screen report design.",
    "Code owns apps, scripts, APIs, PDFs, documents, connectors, deployment packages.",
    "QA owns acceptance tests, regression, false-positive/false-negative checks, artifact validation.",
    "CS Agent / Craft owns email delivery, customer success, feedback scanning, long-running watch reports, and signal鍥炴祦 to CEO.",
    "The boss should be able to give one sentence and then see a CEO reply plus the owner-visible result.",
    "Use owner_reply only when the boss is asking for advice, explanation, clarification, or a status answer. Do not use owner_reply as the only deliverable when the boss asks to create, build, send, monitor, modify, publish, generate, or deliver something concrete.",
    "If this is a long-running monitoring/watch job, create a deliverable type watch_mission and assign only the workers truly needed. Do not create an app unless the owner asked for an app/interface.",
    "For Douyin private-message auto reply requests: if configurationStatus.douyinPrivateMessageOfficialReady is false, do not claim automatic reading/sending is available. Plan a semi-auto reply assistant with Craft suggestions and human confirmation, or block official automation until a Douyin official API data source is connected.",
    "For watch_mission deliverables, always fill sourceType with one of douyin, table, webhook, inbox, tickets, deliveries, missions, or configured. Do not leave sourceType empty.",
    "For missing configuration, use canonical blockingConfig keys: douyin_data_source, table_data_source, webhook_data_source, email_config, public_deployment. Do not invent free-form config labels.",
    "If this is a new app/tool, create tasks for the relevant workers. If it is a follow-up to an existing artifact, use context to decide whether to reuse the current mission or create a new one.",
    "For a newly created app, mini program, web page, dashboard, or user-facing tool, include Design Agent unless you explicitly reuse an existing design artifact and explain that in relationToPrevious/contextUsed.",
    "For plain PDF/document/file generation, Code Agent generates the file, QA validates it, and CS Agent sends it when delivery is requested. Add Design only when the founder asks for visual layout, report design, slides, marketing material, or an interface.",
    "For video, MP4, product promo, or Remotion deliverables: Design may create storyboard/script, Code Agent or the remotion_video capability renders and registers the MP4 artifact, QA validates playback/content, and CS Agent only notifies or sends after the MP4 is verified. Never assign video generation or deliverable materialization to CS/Craft.",
    "For video, MP4, product promo, or Remotion deliverables: fill videoBrief with subject, audience, style, tone, mustInclude, mustNotInclude, and 4-8 storyboard scenes. Each scene must include kicker, title, body, cards, visualType, motion, imagePrompt, and accent. The renderer follows videoBrief; do not rely on hidden templates.",
    "For document reading, summarization, extraction, contract review, resume review, or Q&A over uploaded/email files, Code Agent must use Document Intelligence / DocReader first. It must cite parsed chunks from contextMemory.documentRetrieval or generated DocumentSource records; it must not invent a summary or leave placeholders.",
    "If an uploaded Word/PDF/Excel file has status failed, unsupported, or needs_ocr and no OCR/vision result is available, set requiresUserInput=true or block execution instead of pretending the document was read.",
    "If required configuration or information is missing, set requiresUserInput=true, fill blockingConfig/missingInformation, and write a clear CEO reply instead of pretending it can run.",
    "At planning time, never claim that work has already been completed, sent, started, configured, or delivered. Use future/confirmation wording such as '鎴戝皢...' or '瀹屾垚鍚庝細...'.",
    "Do not block a watch mission only because exact thresholds are missing. Use practical default assumptions, record them in contextUsed.assumptions, and let QA validate false positives and false negatives.",
    "If a data source in contextMemory has status=connected and operational=true, treat it as executable. For csv_import sources, monitor the latest imported data and report staleness; do not demand an official API unless the founder explicitly asks for real-time API integration.",
    "Only block when the task truly cannot run without external access, credentials, recipient, files, server, or a required business fact that has no reasonable default.",
    "Return Chinese for user-facing text.",
  ].join("\n");
  const user = JSON.stringify({
    founderCommand: prompt,
    contextMemory,
    verifierFeedback,
  }, null, 2);
  return callDeepSeekJsonObject({
    label: "mission_plan",
    schema: missionPlanSchema(),
    system,
    user,
    timeoutMs: CEO_PLAN_TIMEOUT_MS,
    maxAttempts: 1,
  });
}

function normalizeMissionPlanCritique(raw = {}) {
  const issues = Array.isArray(raw.issues)
    ? raw.issues.map((item, index) => {
        const severityText = String(item?.severity || "").toLowerCase();
        const codeText = String(item?.code || "").toLowerCase();
        const messageText = String(item?.message || item?.summary || "");
        const optionalThreshold = /threshold|standard|criteria|rule|definition|闃堝€紎鏍囧噯|瑙勫垯|瀹氫箟/.test(`${codeText} ${messageText}`);
        const replanByNature = /mismatch|wrong_worker|worker_capability|assignment|fake_claim|pretend|semantic|self[_-]?contradiction|invalid_worker|capability/i.test(`${codeText} ${messageText}`);
        const severity = !replanByNature && !optionalThreshold && /block|missing|required|unsafe|config|credential|auth/.test(severityText)
          ? "blocking"
          : "replan";
        return {
          code: String(item?.code || `PLAN_CRITIQUE_${index + 1}`).trim(),
          severity,
          message: messageText || "Mission Plan does not satisfy the newest founder command.",
          target: String(item?.target || "missionPlan").trim(),
        };
      }).filter((item) => item.message)
    : [];
  const status = String(raw.status || "").toLowerCase();
  const shouldReplan = normalizePlanBoolean(planField(raw, "shouldReplan", "should_replan", false), false) || /replan|invalid|mismatch/.test(status);
  if (shouldReplan && !issues.some((item) => item.severity === "replan")) {
    issues.push(planIssue(
      "PLAN_CRITIQUE_REPLAN",
      raw.summary || "Plan Critic judged that the plan does not satisfy the newest founder command.",
      "replan",
      "missionPlan",
    ));
  }
  return {
    status: status || (shouldReplan ? "needs_replan" : "ready"),
    shouldReplan,
    summary: String(raw.summary || "").trim(),
    issues,
    checkedAt: now(),
  };
}

function combineMissionPlanVerification(deterministic = {}, critique = null) {
  const issues = [
    ...(Array.isArray(deterministic.issues) ? deterministic.issues : []),
    ...(Array.isArray(critique?.issues) ? critique.issues : []),
  ];
  const seen = new Set();
  const deduped = issues.filter((item) => {
    const key = `${item.code || ""}:${item.severity || ""}:${item.target || ""}:${item.message || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const blocking = deduped.filter((item) => item.severity === "blocking");
  const replan = deduped.filter((item) => item.severity === "replan");
  return {
    status: blocking.length ? "blocked" : replan.length ? "needs_replan" : "ready",
    issues: deduped,
    blocking,
    replan,
    deterministic,
    critique,
    checkedAt: now(),
  };
}

function missionPlanExecutionBlocker(planned = {}) {
  const verification = planned.verification || planned.missionPlan?.verification || {};
  if (!verification.status || verification.status === "ready") return null;
  const issuePool = verification.status === "blocked"
    ? verification.blocking || []
    : verification.replan || verification.issues || [];
  const firstIssue = issuePool[0] || verification.issues?.[0] || {};
  const message = verification.status === "blocked"
    ? planned.missionPlan?.ceoReply || firstIssue.message || "Mission Plan is blocked by missing configuration."
    : firstIssue.message || "CEO Mission Plan did not pass verification and must be replanned before execution.";
  return {
    status: verification.status,
    code: firstIssue.code || (verification.status === "blocked" ? "MISSION_PLAN_BLOCKED" : "MISSION_PLAN_NEEDS_REPLAN"),
    message,
  };
}

function missionPlanBlockedOwnerReply(missionPlan = {}, verification = {}, fallbackMessage = "") {
  const status = verification?.status || missionPlan?.verification?.status || "";
  if (!status || status === "ready") return missionPlan?.ceoReply || fallbackMessage || "";
  const issuePool = status === "blocked"
    ? verification.blocking || missionPlan?.verification?.blocking || []
    : verification.replan || missionPlan?.verification?.replan || verification.issues || missionPlan?.verification?.issues || [];
  const issueText = issuePool
    .map((issue) => [issue.code, issue.message || issue.target].filter(Boolean).join(" "))
    .filter(Boolean)
    .slice(0, 3)
    .join("; ");
  const summary = issueText || fallbackMessage || "Mission Plan did not pass verification.";
  if (status === "blocked") {
    return `This mission has not started execution. Plan Verifier blocked the current plan: ${summary}. I will not mark it complete until the missing configuration is handled or the plan is revised.`;
  }
  return `This mission has not started execution. Plan Verifier found that the current plan needs revision: ${summary}. I will adjust the worker plan before executing.`;
}

function assertMissionPlanExecutable(mission = {}) {
  const missionPlan = getMissionPlanForExecution(mission);
  if (!missionPlan) {
    const error = new Error("CEO MissionPlan is required before execution.");
    error.statusCode = 409;
    error.code = "MISSION_PLAN_REQUIRED";
    throw error;
  }
  const blocker = missionPlanExecutionBlocker({
    missionPlan,
    verification: missionPlan?.verification,
  });
  if (!blocker) return;
  const error = new Error(blocker.message);
  error.statusCode = 409;
  error.code = blocker.code;
  error.missionPlan = missionPlan;
  error.verification = missionPlan?.verification;
  throw error;
}

async function critiqueMissionPlan(prompt, contextMemory = {}, plan = {}, deterministicVerification = {}) {
  if (CEO_DISPATCH_PROVIDER !== "deepseek" || !process.env.DEEPSEEK_API_KEY) {
    return {
      status: "skipped",
      shouldReplan: false,
      summary: "DeepSeek Plan Critic is not configured.",
      issues: [],
      checkedAt: now(),
    };
  }
  const system = [
    "You are the Plan Critic for an AI-native delivery company.",
    "Do not route by keywords and do not create a new plan. Judge whether the CEO MissionPlan actually satisfies the newest founder command.",
    "The newest founder command outranks older conversation context. Older context may only resolve references like previous email, previous app, previous PDF, or current mission artifact.",
    "If the founder references '鍒氬垰閭ｄ釜', '鍒氭墠閭ｄ釜', '閭ｄ釜閭', '涓婁竴涓骇鐗?, or similar previous-context phrases without explicitly asking for a new goal, a plan that creates a new Mission is semantically wrong.",
    "If the founder asks to create, build, implement, generate, send, publish, monitor, modify, or deliver something concrete, a plan with only owner_reply is invalid.",
    "If the founder introduces a new concrete objective that is unrelated to the current mission, the plan should not keep executing the previous mission type.",
    "If the plan requires a missing account, data source, server, recipient, or credential, blocking is valid. Do not mark it as ready.",
    "If contextMemory already has an operational data source, do not accept a plan that blocks only because it wants a more advanced API or dynamic sync. It should run on the available source and include staleness in QA/Craft checks.",
    "Missing exact monitoring thresholds are not blocking when the founder already named the business signals. Ask the CEO to use reasonable default assumptions and let QA validate them.",
    "If the plan says a missing integration is configured or starts a fake local app instead of the requested watch/delivery outcome, mark shouldReplan=true.",
    "If the planning reply or owner-visible result falsely claims work is already completed, sent, configured, started, or delivered before execution, mark shouldReplan=true.",
    "If the worker set is inconsistent with the planned deliverable, mark shouldReplan=true: apps need Code and QA, documents/PDFs need Code and QA, email delivery needs Craft, long-running reports need Craft and usually QA.",
    "For video/MP4/Remotion deliverables, Code renders and registers the video, QA validates it, and Craft only notifies/sends after verification. A plan assigning video generation or artifact materialization to Craft should be marked shouldReplan=true, not treated as a missing-configuration blocker.",
    "Return Chinese user-facing issue messages.",
  ].join("\n");
  const raw = await callDeepSeekJsonObject({
    label: "mission_plan_critique",
    schema: missionPlanCritiqueSchema(),
    system,
    user: JSON.stringify({
      founderCommand: prompt,
      contextMemory,
      missionPlan: plan,
      deterministicVerification,
    }, null, 2),
    timeoutMs: CEO_CRITIC_TIMEOUT_MS,
    maxAttempts: 1,
  });
  return normalizeMissionPlanCritique(raw);
}

async function generateMissionPlan(prompt, contextMemory = {}, data = {}) {
  const missionIdForUsage = contextMemory.currentMission?.id || contextMemory.activeMission?.id || "";
  const missionPlanGatewayPayload = (label, feedback = null) => ({
    provider: "deepseek",
    model: DEEPSEEK_MODEL,
    label,
    reason: label,
    missionId: missionIdForUsage,
    user: JSON.stringify({
      founderCommand: prompt,
      contextMemory,
      verifierFeedback: feedback,
    }),
    schema: missionPlanSchema(),
  });
  const critiqueGatewayPayload = (plan, deterministicVerification) => ({
    provider: "deepseek",
    model: DEEPSEEK_MODEL,
    label: "mission_plan_critique",
    reason: "mission_plan_critique",
    missionId: missionIdForUsage,
    user: JSON.stringify({
      founderCommand: prompt,
      contextMemory,
      missionPlan: plan,
      deterministicVerification,
    }),
    schema: missionPlanCritiqueSchema(),
  });

  let raw = await withModelGateway(
    data,
    missionPlanGatewayPayload("mission_plan", null),
    () => callDeepSeekMissionPlan(prompt, contextMemory, null),
  );
  let plan = normalizeMissionPlan({ ...raw, provider: "deepseek" }, prompt, contextMemory);
  let deterministic = verifyMissionPlan(plan, contextMemory, data);
  let critique;
  try {
    critique = await withModelGateway(
      data,
      critiqueGatewayPayload(plan, deterministic),
      () => critiqueMissionPlan(prompt, contextMemory, plan, deterministic),
    );
  } catch (error) {
    critique = {
      status: "failed",
      shouldReplan: false,
      summary: error.message || "Plan Critic failed.",
      issues: [],
      checkedAt: now(),
    };
  }
  let verification = combineMissionPlanVerification(deterministic, critique);
  for (let attempt = 0; attempt < 3 && (verification.replan.length || critique?.shouldReplan); attempt += 1) {
    const verifierFeedback = {
      previousPlan: plan,
      issues: verification.issues,
      criticSummary: critique?.summary || "",
      instruction: "Revise the plan. Do not change the newest founder command. Fix semantic mismatches, wrong context reuse, missing workers, and deliverable/task inconsistencies. If a required config is missing, block clearly instead of inventing completion.",
    };
    raw = await withModelGateway(
      data,
      missionPlanGatewayPayload("mission_plan_replan", verifierFeedback),
      () => callDeepSeekMissionPlan(prompt, contextMemory, verifierFeedback),
    );
    plan = normalizeMissionPlan({ ...raw, provider: "deepseek" }, prompt, contextMemory);
    deterministic = verifyMissionPlan(plan, contextMemory, data);
    try {
      critique = await withModelGateway(
        data,
        critiqueGatewayPayload(plan, deterministic),
        () => critiqueMissionPlan(prompt, contextMemory, plan, deterministic),
      );
    } catch (error) {
      critique = {
        status: "failed",
        shouldReplan: false,
        summary: error.message || "Plan Critic failed.",
        issues: [],
        checkedAt: now(),
      };
    }
    verification = combineMissionPlanVerification(deterministic, critique);
  }
  plan.verification = verification;
  if (!plan.ceoReply) {
    plan.ceoReply = verification.status === "blocked"
      ? `鎴戠悊瑙ｄ綘鐨勯渶姹傦紝浣嗚繕缂哄皯閰嶇疆锛?{verification.blocking.map((item) => item.message).join("锛?")}`
      : `鎴戠悊瑙ｄ綘鐨勯渶姹傦細${plan.understanding}`;
  }
  return plan;
}

function missionPlanToWorkOrders(plan = {}) {
  plan = plan || {};
  const rawOrders = (plan?.tasks || []).map((task, index) => normalizeWorkOrder({
    id: task.id || `wo_${task.stageKey}_${index + 1}`,
    stageKey: task.stageKey,
    agent: task.agent,
    role: task.worker,
    goal: task.goal,
    inputs: task.inputs,
    expectedOutput: task.expectedOutput,
    acceptanceCriteria: task.acceptanceCriteria,
    dependsOn: task.dependsOn,
    reason: task.reason,
  }, index)).filter(Boolean);
  const byStage = new Map();
  for (const order of rawOrders) {
    const existing = byStage.get(order.stageKey);
    if (!existing) {
      byStage.set(order.stageKey, { ...order });
      continue;
    }
    existing.goal = [...new Set([existing.goal, order.goal].filter(Boolean))].join("; ");
    existing.inputs = [...new Set([...(existing.inputs || []), ...(order.inputs || [])])];
    existing.expectedOutput = [...new Set([existing.expectedOutput, order.expectedOutput].filter(Boolean))].join("; ");
    existing.acceptanceCriteria = [...new Set([...(existing.acceptanceCriteria || []), ...(order.acceptanceCriteria || [])])];
    existing.dependsOn = [...new Set([...(existing.dependsOn || []), ...(order.dependsOn || [])])].filter((stage) => stage !== order.stageKey);
    existing.reason = [...new Set([existing.reason, order.reason].filter(Boolean))].join(" ");
  }
  return Array.from(byStage.values())
    .map((order, index) => ({ ...order, id: `wo_${order.stageKey}_${index + 1}` }));
}

function getMissionPlanForExecution(mission = {}) {
  const followUp = getActiveFollowUp(mission);
  return followUp?.missionPlan
    || mission.missionPlan
    || mission.ceoDispatch?.missionPlan
    || mission.ceoDispatch?.blueprint?.missionPlan
    || null;
}

function missionPlanHasStructuredDeliverables(plan = {}) {
  return Array.isArray(plan?.deliverables);
}

function missionPlanControlsExecution(plan = {}) {
  return Boolean(plan && (missionPlanHasStructuredDeliverables(plan) || Array.isArray(plan?.tasks)));
}

function isWatchMissionPlan(plan = {}) {
  return Boolean(missionPlanWatchDeliverable(plan));
}

function missionPlanToCeoDispatch(plan = {}, contextMemory = {}) {
  plan = plan || {};
  const workOrders = missionPlanToWorkOrders(plan);
  const deliverableLabels = (plan?.deliverables || []).map((item) => item.ownerVisibleResult || item.title || item.type).filter(Boolean);
  const inputLabels = (plan?.inputs || []).map((item) => `${item.name}${item.status ? `(${item.status})` : ""}`);
  return {
    missionTitle: plan.missionTitle || "CEO Mission Plan",
    intentSummary: plan.understanding || "",
    domain: plan.missionType || "mission_plan",
    priority: plan.priority === "high" ? "high" : "normal",
    workOrders,
    contextResolution: {
      latestObjective: contextMemory.founderCommand || "",
      relationToPrevious: plan.relationToPrevious || "",
      referencesUsed: [
        ...(plan.contextUsed?.artifactIds || []),
        ...(plan.contextUsed?.dataSourceIds || []),
      ],
      missingInformation: plan.missingInformation || [],
    },
    requiredTools: [],
    inputs: inputLabels,
    outputs: deliverableLabels,
    acceptanceCriteria: (plan?.tasks || []).flatMap((task) => task.acceptanceCriteria || []).slice(0, 8),
    reason: plan.understanding || "",
    provider: plan.provider || "deepseek",
    missionPlan: plan,
    error: "",
  };
}

function buildCeoBlueprintFromMissionPlan(prompt = "", plan = {}, dispatch = {}, contextMemory = {}) {
  plan = plan || {};
  return {
    id: id("blueprint"),
    title: plan.missionTitle || dispatch.missionTitle || "Mission Plan",
    currentRequest: String(prompt || "").trim(),
    requestKind: plan.missionType || "mission_plan",
    relationToPrevious: plan.relationToPrevious || "",
    routing: {
      action: plan.shouldCreateNewMission ? "create_new_mission" : "follow_up_existing_mission",
      useCurrentMission: !plan.shouldCreateNewMission && Boolean(contextMemory.currentMission?.id),
      targetMissionId: !plan.shouldCreateNewMission ? contextMemory.currentMission?.id || "" : "",
      targetMissionTitle: !plan.shouldCreateNewMission ? contextMemory.currentMission?.title || "" : "",
      requestKind: plan.missionType || "",
      relationToPrevious: plan.relationToPrevious || "",
      reason: plan.understanding || "",
    },
    workerSummary: (plan?.tasks || []).map((task) => task.worker || task.stageKey),
    workOrders: dispatch.workOrders || [],
    priority: plan.priority || "normal",
    inputs: dispatch.inputs || [],
    outputs: dispatch.outputs || [],
    acceptanceCriteria: dispatch.acceptanceCriteria || [],
    missingInformation: plan.missingInformation || [],
    referencesUsed: [
      ...(plan.contextUsed?.artifactIds || []),
      ...(plan.contextUsed?.dataSourceIds || []),
    ],
    reason: plan.ceoReply || plan.understanding || "",
    provider: plan.provider || "deepseek",
    missionPlan: plan,
    createdAt: now(),
  };
}

async function planCeoMission(prompt, context = {}, mode = "new", data = {}) {
  const currentMission = context.currentMission?.id
    ? (data.missions || []).find((mission) => mission.id === context.currentMission.id) || context.currentMission
    : context.currentMission || null;
  const normalizedCurrentMission = currentMission && currentMission.founderInput ? normalizeMission(currentMission) : currentMission;
  const contextMemory = buildCeoContextMemory(prompt, normalizedCurrentMission, data, mode, context);
  const missionPlan = await generateMissionPlan(prompt, contextMemory, data);
  const dispatch = missionPlanToCeoDispatch(missionPlan, contextMemory);
  dispatch.blueprint = buildCeoBlueprintFromMissionPlan(prompt, missionPlan, dispatch, contextMemory);
  return {
    missionPlan,
    dispatch,
    blueprint: dispatch.blueprint,
    contextMemory,
    verification: missionPlan.verification,
  };
}

async function planCeoDispatch(prompt, context = {}, mode = "new") {
  void prompt;
  void context;
  void mode;
  throw new Error("Deprecated CEO dispatch API disabled. Use planCeoMission / executeCeoCommand and consume MissionPlan.");
}

function tailText(text, maxLength = 2000) {
  const value = String(text || "").trim();
  if (value.length <= maxLength) return value;
  return value.slice(value.length - maxLength);
}

function isOnlineCollectionPrompt(value) {
  void value;
  throw new Error("Deprecated online-collection keyword detector disabled. Use MissionPlan deliverable.channel.");
}

function createDeliveryRequirements(requiresOnlineCollection, source = "mission_plan") {
  return {
    mode: requiresOnlineCollection ? "online_collection" : "local_review",
    source,
    requiresBackend: requiresOnlineCollection,
    requiresPersistence: requiresOnlineCollection,
    requiresShareLink: requiresOnlineCollection,
    requiresDuplicateProtection: requiresOnlineCollection,
    recommendedStorage: requiresOnlineCollection ? "Node HTTP API + JSON file storage or SQLite" : "browser storage is acceptable for local review",
    notes: requiresOnlineCollection
      ? [
          "The deliverable must support shared collection outside the founder's local browser.",
          "Do not rely on localStorage for canonical shared totals; provide a service API and persistent storage.",
          "Provide an admin result view, export path, and duplicate-submission strategy.",
        ]
      : [
          "A local review version is acceptable unless the CEO MissionPlan asks for public sharing or multi-user collection.",
        ],
  };
}

function deliveryRequirementsFromMissionPlan(plan = {}) {
  if (!missionPlanHasStructuredDeliverables(plan)) return null;
  const requiresOnlineCollection = (plan.deliverables || []).some((item) => (
    missionPlanDeliverableIsRunnableApp(item)
    && normalizeMissionPlanDeliverableChannel(item.channel) === "public"
  ));
  return createDeliveryRequirements(requiresOnlineCollection, "mission_plan");
}

function inferDeliveryRequirements(mission = {}) {
  const planRequirements = deliveryRequirementsFromMissionPlan(getMissionPlanForExecution(mission));
  if (planRequirements) return planRequirements;
  const requirements = createDeliveryRequirements(false, "missing_mission_plan");
  requirements.notes = [
    "缂哄皯 CEO MissionPlan 鏃讹紝鍚庣涓嶄細鏍规嵁鑷劧璇█鍏抽敭璇嶇寽娴嬪叕缃戙€佺兢鍙戞垨鍦ㄧ嚎鏀堕泦妯″紡銆?",
    "鏂颁换鍔″繀椤荤敱 CEO 鍦?deliverables[].channel 涓槑纭啓鍑?local銆亀orkspace銆乸ublic銆亀echat_group 鎴?email銆?",
  ];
  return requirements;
}

function missionSlugFromText(text) {
  const value = String(text || "").toLowerCase();
  const chineseRules = [
    [/鎶曠エ|vote|poll/, "vote-miniapp"],
    [/绛惧埌|鎵撳崱|鑰冨嫟|checkin|attendance/, "checkin-miniapp"],
    [/璇剧▼|鏁欒偛|鍩硅|鎶ュ悕|course|education|training/, "education-agent"],
    [/鎴夸骇|涓粙|缁忕邯浜簗real estate|realtor/, "real-estate-agent"],
    [/鍋ヨ韩|绉佹暀|gym|fitness|coach/, "fitness-agent"],
    [/瀹㈡埛|crm|閿€鍞畖customer|sales/, "crm-agent"],
  ];
  const match = chineseRules.find(([pattern]) => pattern.test(value));
  if (match) return match[1];

  const asciiSlug = value
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return asciiSlug || "agent-app";
}

function getMissionOutputSlug(mission) {
  return missionSlugFromText([mission?.domain, mission?.title, mission?.goal].filter(Boolean).join(" "));
}

function getMissionCodexWorkdir(mission) {
  if (mission?.outputDir) {
    const configuredOutputDir = path.resolve(String(mission.outputDir));
    if (isPathInside(CODEX_OUTPUT_ROOT, configuredOutputDir)) return configuredOutputDir;
  }
  const missionId = String(mission?.id || "mission").replace(/[^a-zA-Z0-9_-]+/g, "_");
  return path.join(CODEX_OUTPUT_ROOT, `${missionId}_${getMissionOutputSlug(mission)}`);
}

function ensureMissionCodexWorkdir(mission) {
  const codexWorkdir = getMissionCodexWorkdir(mission);
  fs.mkdirSync(codexWorkdir, { recursive: true });
  return codexWorkdir;
}

function isPathInside(parentDir, candidatePath) {
  const parent = path.resolve(parentDir);
  const candidate = path.resolve(candidatePath);
  return candidate === parent || candidate.startsWith(parent + path.sep);
}

function isAllowedMissionArtifactPath(candidatePath) {
  if (!candidatePath) return false;
  const candidate = path.resolve(candidatePath);
  return isPathInside(CODEX_OUTPUT_ROOT, candidate) || isPathInside(DATA_DIR, candidate);
}

function missionRunOutputDirs(mission, data = {}) {
  const runs = (data.agentRuns || [])
    .filter((run) => run.missionId === mission.id)
    .sort((a, b) => {
      const stageRank = { code: 0, qa: 1, design: 2, cs: 3 };
      return (stageRank[a.stageKey] ?? 9) - (stageRank[b.stageKey] ?? 9);
    });
  const dirs = [];
  for (const run of runs) {
    if (run.input?.outputDir) dirs.push(run.input.outputDir);
    for (const log of run.logs || []) {
      const match = String(log.message || "").match(/Codex workdir:\s*(.+)$/i);
      if (match?.[1]) dirs.push(match[1].trim());
    }
  }
  return [...new Set(dirs.filter(Boolean))];
}

function listOutputFiles(outputDir) {
  if (!outputDir || !fs.existsSync(outputDir) || !fs.statSync(outputDir).isDirectory()) return [];
  return fs
    .readdirSync(outputDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

function copyDirectoryContents(sourceDir, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryContents(sourcePath, targetPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, targetPath);
    }
  }
}

function buildDeploymentPackage(data, mission, delivery, deploymentId) {
  const sourceDir = path.resolve(delivery.outputDir || "");
  if (!sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error("Output directory is missing.");
  }
  const packageDir = path.join(PUBLISHED_DIR, deploymentId);
  copyDirectoryContents(sourceDir, packageDir);
  const manifestFile = path.join(packageDir, "agent-deployment-manifest.json");
  const manifest = {
    deploymentId,
    missionId: mission.id,
    missionTitle: mission.title,
    sourceDir,
    files: listOutputFiles(sourceDir),
    generatedAt: now(),
    deliveryMode: delivery.mode,
    qa: {
      title: mission.qaArtifact?.title || "",
      generatedAt: mission.qaArtifact?.generatedAt || "",
      tests: mission.qaArtifact?.acceptanceTests?.length || 0,
    },
    cs: {
      title: mission.csArtifact?.title || "",
      generatedAt: mission.csArtifact?.generatedAt || "",
    },
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), "utf8");
  return {
    packageDir,
    manifestFile,
    packageUrl: `/published/${encodeURIComponent(deploymentId)}/`,
  };
}

function resolveMissionOutputDir(mission, data = {}) {
  const candidates = [
    getMissionCodexWorkdir(mission),
    ...missionRunOutputDirs(mission, data),
  ];
  if (shouldUseLegacyCheckinTemplate(mission)) {
    candidates.push(path.join(CODEX_OUTPUT_ROOT, "checkin-miniapp"));
  }

  const safeCandidates = [...new Set(candidates)]
    .map((candidate) => path.resolve(candidate))
    .filter((candidate) => isPathInside(CODEX_OUTPUT_ROOT, candidate));

  return (
    safeCandidates.find((candidate) => fs.existsSync(path.join(candidate, "index.html"))) ||
    safeCandidates.find((candidate) => fs.existsSync(candidate)) ||
    path.resolve(getMissionCodexWorkdir(mission))
  );
}

function isMissionFullyReviewed(mission) {
  const stages = getMissionStages(mission);
  const hasArtifacts = stages.every((stage) => Boolean(mission?.[stage.artifactKey]));
  const workersDone = stages.every((stage) => getMissionWorker(mission, stage.role)?.status === "done");
  return hasArtifacts && workersDone;
}

function isMissionStageReviewed(mission = {}, stageKey = "") {
  const stage = getAgentStage(stageKey);
  if (!stage) return false;
  return Boolean(mission?.[stage.artifactKey]) || getMissionWorker(mission, stage.role)?.status === "done";
}

function isGraphicMissionReviewed(mission = {}) {
  return ["code", "qa"].every((stageKey) => isMissionStageReviewed(mission, stageKey));
}

function defaultProfile() {
  return {
    ownerName: "",
    companyName: "",
    contactEmail: "",
    deployment: {
      mode: "ssh",
      enabled: false,
      host: "",
      port: "22",
      username: "",
      remotePath: "/var/www/agent-deliveries",
      domain: "",
      https: true,
      processManager: "pm2",
      webhookUrl: "",
    },
    email: {
      enabled: false,
      scanEnabled: false,
      imapHost: "",
      imapPort: "993",
      smtpHost: "",
      smtpPort: "465",
      username: "",
      smtpPassword: "",
      fromName: "",
      authMode: "app_password",
      scanIntervalMinutes: 5,
    },
    notifications: {
      enabled: false,
      provider: "generic",
      webhookUrl: "",
      secret: "",
      defaultRecipient: "",
      sendWatchReports: true,
    },
    douyinMessaging: {
      enabled: true,
      mode: "personal_semi_auto",
      autoSend: false,
      requireHumanConfirm: true,
    },
    signature: {
      enabled: false,
      signerName: "",
      imagePath: "",
    },
    watermark: {
      enabled: false,
      text: "",
      opacity: 0.16,
      position: "center",
    },
    approvalPolicy: {
      requireConfirmationForSending: true,
      requireConfirmationForSignature: true,
      autoApproveLeave: false,
      autoSendGeneratedDocs: false,
    },
    integrations: {},
  };
}

function normalizeBoolean(value) {
  return value === true || value === "true" || value === "on" || value === 1 || value === "1";
}

function normalizeIntegrationConfigs(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([rawKey, rawConfig]) => {
    const key = normalizeSkillId(rawKey);
    const config = rawConfig && typeof rawConfig === "object" && !Array.isArray(rawConfig) ? rawConfig : {};
    return [key, {
      enabled: config.enabled === false || config.enabled === "false" ? false : true,
      mode: String(config.mode || "real").trim().toLowerCase() || "real",
      accountLabel: String(config.accountLabel || config.account || config.name || "").trim(),
      apiKey: String(config.apiKey || "").trim(),
      accessToken: String(config.accessToken || "").trim(),
      refreshToken: String(config.refreshToken || "").trim(),
      clientId: String(config.clientId || "").trim(),
      clientSecret: String(config.clientSecret || "").trim(),
      serviceAccountJson: String(config.serviceAccountJson || "").trim(),
      tenantId: String(config.tenantId || "").trim(),
      endpoint: String(config.endpoint || "").trim(),
      searchEndpoint: String(config.searchEndpoint || "").trim(),
      searchKey: String(config.searchKey || "").trim(),
      indexName: String(config.indexName || "").trim(),
      accountId: String(config.accountId || "").trim(),
      projectId: String(config.projectId || "").trim(),
      orgId: String(config.orgId || "").trim(),
      delegatedUser: String(config.delegatedUser || "").trim(),
      webhookUrl: String(config.webhookUrl || "").trim(),
      defaultRecipient: String(config.defaultRecipient || "").trim(),
      provider: String(config.provider || "").trim(),
      extra: config.extra && typeof config.extra === "object" && !Array.isArray(config.extra) ? config.extra : {},
      updatedAt: config.updatedAt || "",
    }];
  }).filter(([key]) => key));
}

function sanitizeIntegrationConfigsForClient(configs = {}) {
  const normalized = normalizeIntegrationConfigs(configs);
  return Object.fromEntries(Object.entries(normalized).map(([key, config]) => [key, {
    ...config,
    apiKey: config.apiKey ? "<configured>" : "",
    accessToken: config.accessToken ? "<configured>" : "",
    refreshToken: config.refreshToken ? "<configured>" : "",
    clientSecret: config.clientSecret ? "<configured>" : "",
    searchKey: config.searchKey ? "<configured>" : "",
    serviceAccountJson: config.serviceAccountJson ? "<configured>" : "",
  }]));
}

function normalizeProfile(profile = {}) {
  const defaults = defaultProfile();
  const deployment = { ...defaults.deployment, ...(profile.deployment || {}) };
  const email = { ...defaults.email, ...(profile.email || {}) };
  const notifications = { ...defaults.notifications, ...(profile.notifications || {}) };
  const douyinMessaging = { ...defaults.douyinMessaging, ...(profile.douyinMessaging || {}) };
  const signature = { ...defaults.signature, ...(profile.signature || {}) };
  const watermark = { ...defaults.watermark, ...(profile.watermark || {}) };
  const approvalPolicy = { ...defaults.approvalPolicy, ...(profile.approvalPolicy || {}) };
  return {
    ownerName: String(profile.ownerName || "").trim(),
    companyName: String(profile.companyName || "").trim(),
    contactEmail: String(profile.contactEmail || "").trim(),
    deployment: {
      mode: String(deployment.mode || defaults.deployment.mode).trim(),
      enabled: normalizeBoolean(deployment.enabled),
      host: String(deployment.host || "").trim(),
      port: String(deployment.port || "22").trim(),
      username: String(deployment.username || "").trim(),
      remotePath: String(deployment.remotePath || defaults.deployment.remotePath).trim(),
      domain: String(deployment.domain || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, ""),
      https: deployment.https === false || deployment.https === "false" ? false : true,
      processManager: String(deployment.processManager || defaults.deployment.processManager).trim(),
      webhookUrl: String(deployment.webhookUrl || "").trim(),
    },
    email: {
      enabled: normalizeBoolean(email.enabled),
      scanEnabled: normalizeBoolean(email.scanEnabled),
      imapHost: String(email.imapHost || "").trim(),
      imapPort: String(email.imapPort || "993").trim(),
      smtpHost: String(email.smtpHost || "").trim(),
      smtpPort: String(email.smtpPort || "465").trim(),
      username: String(email.username || "").trim(),
      smtpPassword: String(email.smtpPassword || email.password || "").trim(),
      fromName: String(email.fromName || "").trim(),
      authMode: String(email.authMode || defaults.email.authMode).trim(),
      scanIntervalMinutes: Math.max(1, Number(email.scanIntervalMinutes || 5)),
    },
    notifications: {
      enabled: normalizeBoolean(notifications.enabled),
      provider: String(notifications.provider || defaults.notifications.provider).trim().toLowerCase(),
      webhookUrl: String(notifications.webhookUrl || "").trim(),
      secret: String(notifications.secret || "").trim(),
      defaultRecipient: String(notifications.defaultRecipient || "").trim(),
      sendWatchReports: notifications.sendWatchReports === false || notifications.sendWatchReports === "false" ? false : true,
    },
    douyinMessaging: {
      enabled: douyinMessaging.enabled === false || douyinMessaging.enabled === "false" ? false : true,
      mode: String(douyinMessaging.mode || defaults.douyinMessaging.mode).trim() || "personal_semi_auto",
      autoSend: false,
      requireHumanConfirm: douyinMessaging.requireHumanConfirm === false || douyinMessaging.requireHumanConfirm === "false" ? false : true,
    },
    signature: {
      enabled: normalizeBoolean(signature.enabled),
      signerName: String(signature.signerName || "").trim(),
      imagePath: String(signature.imagePath || "").trim(),
    },
    watermark: {
      enabled: normalizeBoolean(watermark.enabled),
      text: String(watermark.text || "").trim(),
      opacity: Math.max(0, Math.min(1, Number(watermark.opacity ?? defaults.watermark.opacity))),
      position: String(watermark.position || defaults.watermark.position).trim(),
    },
    approvalPolicy: {
      requireConfirmationForSending: approvalPolicy.requireConfirmationForSending !== false,
      requireConfirmationForSignature: approvalPolicy.requireConfirmationForSignature !== false,
      autoApproveLeave: normalizeBoolean(approvalPolicy.autoApproveLeave),
      autoSendGeneratedDocs: normalizeBoolean(approvalPolicy.autoSendGeneratedDocs),
    },
    integrations: normalizeIntegrationConfigs(profile.integrations || defaults.integrations),
  };
}

function redactEmailAddress(value) {
  const email = String(value || "").trim();
  const match = email.match(/^(.{1,2})(.*?")(@.+)$/);
  if (!match) return email ? "<configured>" : "";
  return `${match[1]}***${match[3]}`;
}

function sanitizeProfileForModel(profile = {}) {
  const normalized = normalizeProfile(profile);
  const email = normalized.email || {};
  const deployment = normalized.deployment || {};
  const notifications = normalized.notifications || {};
  return {
    ownerName: normalized.ownerName,
    companyName: normalized.companyName,
    contactEmail: redactEmailAddress(normalized.contactEmail),
    deployment: {
      enabled: deployment.enabled,
      configured: Boolean(deployment.host && deployment.username && deployment.remotePath && deployment.domain),
      domain: deployment.domain,
      hasWebhook: Boolean(deployment.webhookUrl),
      processManager: deployment.processManager,
    },
    email: {
      enabled: email.enabled,
      scanEnabled: email.scanEnabled,
      account: redactEmailAddress(email.username),
      fromName: email.fromName,
      smtpConfigured: Boolean(email.smtpHost && email.smtpPort && email.username && email.smtpPassword),
      imapConfigured: Boolean(email.imapHost && email.imapPort && email.username),
      scanIntervalMinutes: email.scanIntervalMinutes,
    },
    notifications: {
      enabled: notifications.enabled,
      provider: notifications.provider,
      configured: Boolean(notifications.webhookUrl),
      defaultRecipient: notifications.defaultRecipient,
      sendWatchReports: notifications.sendWatchReports,
    },
    douyinMessaging: {
      enabled: normalized.douyinMessaging.enabled,
      mode: normalized.douyinMessaging.mode,
      autoSend: false,
      requireHumanConfirm: normalized.douyinMessaging.requireHumanConfirm,
      officialApiConfigured: false,
    },
    signature: {
      enabled: normalized.signature.enabled,
      signerName: normalized.signature.signerName,
      hasImagePath: Boolean(normalized.signature.imagePath),
    },
    watermark: {
      enabled: normalized.watermark.enabled,
      text: normalized.watermark.text,
      opacity: normalized.watermark.opacity,
    },
    approvalPolicy: normalized.approvalPolicy,
  };
}

const CLIENT_SECRET_PLACEHOLDER = "<configured>";

function sanitizeProfileForClient(profile = {}) {
  const normalized = normalizeProfile(profile);
  return {
    ...normalized,
    deployment: {
      ...normalized.deployment,
      webhookUrl: normalized.deployment.webhookUrl ? CLIENT_SECRET_PLACEHOLDER : "",
    },
    email: {
      ...normalized.email,
      smtpPassword: normalized.email.smtpPassword ? CLIENT_SECRET_PLACEHOLDER : "",
    },
    notifications: {
      ...normalized.notifications,
      webhookUrl: normalized.notifications.webhookUrl ? CLIENT_SECRET_PLACEHOLDER : "",
      secret: normalized.notifications.secret ? CLIENT_SECRET_PLACEHOLDER : "",
    },
    integrations: sanitizeIntegrationConfigsForClient(normalized.integrations),
  };
}

function preserveClientPlaceholder(value, previousValue) {
  return value === CLIENT_SECRET_PLACEHOLDER ? previousValue : value;
}

function mergeIntegrationConfigsForSave(patchConfigs = {}, currentConfigs = {}) {
  const current = normalizeIntegrationConfigs(currentConfigs);
  const patch = normalizeIntegrationConfigs(patchConfigs);
  const merged = { ...current };
  for (const [key, config] of Object.entries(patch)) {
    const previous = current[key] || {};
    const next = { ...previous, ...config };
    for (const secretKey of ["apiKey", "accessToken", "refreshToken", "clientSecret", "searchKey", "serviceAccountJson"]) {
      next[secretKey] = preserveClientPlaceholder(config[secretKey], previous[secretKey] || "");
    }
    merged[key] = next;
  }
  return merged;
}

function mergeProfileForSave(patch = {}, currentProfile = {}) {
  const current = normalizeProfile(currentProfile);
  const incoming = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const merged = {
    ...current,
    ...incoming,
    deployment: { ...current.deployment, ...(incoming.deployment || {}) },
    email: { ...current.email, ...(incoming.email || {}) },
    notifications: { ...current.notifications, ...(incoming.notifications || {}) },
    douyinMessaging: { ...current.douyinMessaging, ...(incoming.douyinMessaging || {}) },
    signature: { ...current.signature, ...(incoming.signature || {}) },
    watermark: { ...current.watermark, ...(incoming.watermark || {}) },
    approvalPolicy: { ...current.approvalPolicy, ...(incoming.approvalPolicy || {}) },
    integrations: incoming.integrations
      ? mergeIntegrationConfigsForSave(incoming.integrations, current.integrations)
      : current.integrations,
  };
  merged.deployment.webhookUrl = preserveClientPlaceholder(merged.deployment.webhookUrl, current.deployment.webhookUrl);
  merged.email.smtpPassword = preserveClientPlaceholder(merged.email.smtpPassword, current.email.smtpPassword);
  merged.notifications.webhookUrl = preserveClientPlaceholder(merged.notifications.webhookUrl, current.notifications.webhookUrl);
  merged.notifications.secret = preserveClientPlaceholder(merged.notifications.secret, current.notifications.secret);
  return merged;
}

function mergeEnterpriseSecurityForSave(patch = {}, currentConfig = {}) {
  const current = normalizeEnterpriseSecurityConfig({ enterpriseSecurity: currentConfig }, process.env);
  const incoming = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const incomingProviders = incoming.byok?.providers || incoming.providers || {};
  const mergedProviders = { ...current.providers };
  for (const providerId of ["deepseek", "openai", "gemini"]) {
    const previous = current.providers?.[providerId] || {};
    const nextPatch = incomingProviders[providerId] || {};
    mergedProviders[providerId] = {
      ...previous,
      ...nextPatch,
      enabled: nextPatch.enabled === undefined ? previous.enabled !== false : nextPatch.enabled !== false && nextPatch.enabled !== "false",
      apiKey: preserveClientPlaceholder(nextPatch.apiKey || nextPatch.accessToken || previous.apiKey || "", previous.apiKey || ""),
      baseUrl: String(nextPatch.baseUrl || nextPatch.endpoint || previous.baseUrl || "").trim(),
      model: String(nextPatch.model || previous.model || "").trim(),
      label: String(nextPatch.label || previous.label || "").trim(),
    };
  }

  const incomingGateway = incoming.privateGateway || {};
  const previousGateway = current.privateGateway || {};
  const privateGateway = {
    ...previousGateway,
    ...incomingGateway,
    enabled: incomingGateway.enabled === undefined
      ? previousGateway.enabled !== false
      : incomingGateway.enabled !== false && incomingGateway.enabled !== "false",
    endpoint: String(incomingGateway.endpoint || previousGateway.endpoint || "").trim(),
    apiKey: preserveClientPlaceholder(incomingGateway.apiKey || incomingGateway.accessToken || previousGateway.apiKey || "", previousGateway.apiKey || ""),
    provider: String(incomingGateway.provider || previousGateway.provider || "openai").trim().toLowerCase(),
    model: String(incomingGateway.model || previousGateway.model || "").trim(),
  };

  return {
    mode: incoming.mode || current.mode || "standard",
    byok: { providers: mergedProviders },
    privateGateway,
    policy: {
      ...current.policy,
      ...(incoming.policy || {}),
      cloudStoresRawPrompt: false,
      cloudStoresRawAttachments: false,
      cloudStoresSecrets: false,
    },
  };
}

function sanitizeEnterpriseSecurityConfigForClient(config = {}) {
  const normalized = normalizeEnterpriseSecurityConfig({ enterpriseSecurity: config }, process.env);
  const providers = {};
  for (const [providerId, provider] of Object.entries(normalized.providers || {})) {
    providers[providerId] = {
      ...provider,
      apiKey: provider.apiKey ? CLIENT_SECRET_PLACEHOLDER : "",
    };
  }
  return {
    mode: normalized.mode,
    byok: { providers },
    privateGateway: {
      ...normalized.privateGateway,
      endpoint: normalized.privateGateway.endpoint || "",
      apiKey: normalized.privateGateway.apiKey ? CLIENT_SECRET_PLACEHOLDER : "",
    },
    policy: normalized.policy,
  };
}

function missionSlug(mission) {
  const raw = `${mission.id}-${mission.title || "app"}`;
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72) || mission.id;
}

function getMissionDeployment(data, missionId) {
  return (data.deployments || [])
    .filter((item) => item.missionId === missionId)
    .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))[0] || null;
}

function buildDeploymentUrls(profile, mission) {
  const deployment = normalizeProfile(profile).deployment;
  if (!deployment.domain) return { publicUrl: "", adminUrl: "" };
  const protocol = deployment.https ? "https" : "http";
  const base = `${protocol}://${deployment.domain.replace(/\/+$/, "")}/apps/${missionSlug(mission)}`;
  return {
    publicUrl: `${base}/`,
    adminUrl: `${base}/admin`,
  };
}

function normalizeDeployment(item = {}) {
  return {
    id: String(item.id || id("deployment")),
    missionId: String(item.missionId || ""),
    name: String(item.name || ""),
    status: String(item.status || "needs_config"),
    mode: String(item.mode || "local_review"),
    localUrl: String(item.localUrl || ""),
    publicUrl: String(item.publicUrl || ""),
    adminUrl: String(item.adminUrl || ""),
    packageUrl: String(item.packageUrl || ""),
    packageDir: String(item.packageDir || ""),
    manifestFile: String(item.manifestFile || ""),
    outputDir: String(item.outputDir || ""),
    target: item.target || {},
    logs: Array.isArray(item.logs) ? item.logs : [],
    createdAt: item.createdAt || now(),
    updatedAt: item.updatedAt || item.createdAt || now(),
  };
}

function normalizeToolRun(item = {}) {
  return {
    id: String(item.id || id("tool")),
    missionId: String(item.missionId || ""),
    tool: String(item.tool || "tool"),
    status: String(item.status || "queued"),
    input: item.input || {},
    output: item.output || {},
    error: item.error ? String(item.error) : "",
    logs: Array.isArray(item.logs) ? item.logs : [],
    createdAt: item.createdAt || now(),
    updatedAt: item.updatedAt || item.createdAt || now(),
  };
}

function normalizeSignalItem(item = {}, source = {}) {
  const severity = String(item.severity || item.priority || "normal").toLowerCase();
  return {
    id: String(item.id || id("signal")),
    sourceType: String(item.sourceType || source.type || "manual"),
    sourceId: String(item.sourceId || source.id || ""),
    externalId: String(item.externalId || ""),
    title: String(item.title || item.name || "Signal").trim(),
    summary: String(item.summary || item.description || item.reason || "").trim(),
    evidence: String(item.evidence || item.metric || "").trim(),
    metric: String(item.metric || "").trim(),
    value: item.value ?? "",
    baseline: item.baseline ?? "",
    severity: ["high", "medium", "normal", "low"].includes(severity) ? severity : "normal",
    status: String(item.status || "new").trim(),
    suggestedAction: String(item.suggestedAction || "").trim(),
    occurredAt: item.occurredAt || item.createdAt || now(),
    createdAt: item.createdAt || item.occurredAt || now(),
  };
}

function normalizeDataSource(item = {}) {
  const type = String(item.type || "manual").trim().toLowerCase();
  const scopes = normalizeList(item.scopes || (type === "douyin" ? ["orders", "comments", "refunds", "leads", "messages"] : []));
  return {
    id: String(item.id || id("source")),
    type,
    name: String(item.name || (type === "douyin" ? "Douyin Merchant Data" : "Business Data Source")).trim(),
    status: String(item.status || "blocked").trim(),
    mode: String(item.mode || (type === "douyin" ? "csv_import" : "manual")).trim(),
    shopId: String(item.shopId || "").trim(),
    accountId: String(item.accountId || "").trim(),
    accountName: String(item.accountName || "").trim(),
    accessToken: String(item.accessToken || "").trim(),
    refreshToken: String(item.refreshToken || "").trim(),
    scopes,
    provider: String(item.provider || "").trim(),
    description: String(item.description || "").trim(),
    webhookPath: String(item.webhookPath || "").trim(),
    secret: String(item.secret || "").trim(),
    lastPayloadAt: item.lastPayloadAt || "",
    lastSyncAt: item.lastSyncAt || "",
    importedAt: item.importedAt || "",
    lastError: String(item.lastError || "").trim(),
    records: Array.isArray(item.records) ? item.records : [],
    signals: Array.isArray(item.signals) ? item.signals.map((signal) => normalizeSignalItem(signal, item)) : [],
    createdAt: item.createdAt || now(),
    updatedAt: item.updatedAt || item.createdAt || now(),
  };
}

function sanitizeDataSourceForClient(item = {}) {
  const source = normalizeDataSource(item);
  return {
    ...source,
    accessToken: source.accessToken ? "<configured>" : "",
    refreshToken: source.refreshToken ? "<configured>" : "",
    secret: source.secret ? "<configured>" : "",
  };
}

function inferSignalSeverity(text = "", fallback = "") {
  const value = String(text || "").toLowerCase();
  const hinted = String(fallback || "").toLowerCase();
  if (["high", "medium", "normal", "low"].includes(hinted)) return hinted;
  if (/閫€娆剧巼|娴佸け|宸瘎|鎶曡瘔|鎴愪氦涓嬮檷|鎺夌嚎|瓒呮椂|鏈窡杩泑楂橀闄﹟urgent|risk|refund|bad review|churn|overdue/.test(value)) return "high";
  if (/涓嬮檷|寮傚父|娉㈠姩|寰呭鐞唡棰勮|warning|drop|pending/.test(value)) return "medium";
  return "normal";
}

function buildDefaultDouyinSignals(source = {}) {
  const sourceId = source.id || "";
  const stamp = now();
  return [
    {
      sourceType: "douyin",
      sourceId,
      externalId: "douyin:refund-rate",
      title: "閫€娆剧巼瓒呰繃鏃ュ父姘村钩",
      summary: "杩?24 灏忔椂閫€娆剧巼 8.6%锛岄珮浜庤繎 7 鏃ュ潎鍊?3.1%銆?",
      evidence: "refundRate=8.6% / baseline=3.1%",
      metric: "refundRate",
      value: "8.6%",
      baseline: "3.1%",
      severity: "high",
      suggestedAction: "璁?Craft 姹囨€婚€€娆惧師鍥狅紝骞惰 CEO 鍒ゆ柇鏄惁娲惧彂瀹㈡湇璺熻繘鎴栧晢鍝侀〉浼樺寲銆?",
      occurredAt: stamp,
    },
    {
      sourceType: "douyin",
      sourceId,
      externalId: "douyin:bad-comments",
      title: "鏂板宸瘎闆嗕腑鍦ㄥ彂璐ф椂鏁?",
      summary: "鏂板 4 鏉′綆鍒嗚瘎浠凤紝鍏抽敭璇嶉泦涓湪鍙戣揣鎱€佸鏈嶆湭鍥炲銆?",
      evidence: "badReviews=4 / keywords=鍙戣揣鎱? 瀹㈡湇鏈洖澶?",
      metric: "badReviews",
      value: 4,
      baseline: 1,
      severity: "high",
      suggestedAction: "璁?Craft 鐢熸垚瀹㈡埛瀹夋姎璇濇湳锛屽苟璁?QA 杩借釜 48 灏忔椂鍐呮槸鍚﹂噸澶嶅嚭鐜般€?",
      occurredAt: stamp,
    },
    {
      sourceType: "douyin",
      sourceId,
      externalId: "douyin:lead-overdue",
      title: "楂樻剰鍚戠嚎绱㈣秴杩?24 灏忔椂鏈窡杩?",
      summary: "3 涓暀璧勭嚎绱㈠凡瓒呰繃 24 灏忔椂娌℃湁瀹㈡湇璺熻繘璁板綍銆?",
      evidence: "overdueLeads=3 / window=24h",
      metric: "overdueLeads",
      value: 3,
      baseline: 0,
      severity: "high",
      suggestedAction: "璁?CEO 娲惧彂 Craft 璺熻繘瀹㈡埛鍚嶅崟锛屽繀瑕佹椂鐢熸垚鎻愰啋鍛樺伐鐨勪竴灞忔竻鍗曘€?",
      occurredAt: stamp,
    },
    {
      sourceType: "douyin",
      sourceId,
      externalId: "douyin:gmv-drop",
      title: "鎴愪氦閲戦杩炵画涓ゅぉ涓嬮檷",
      summary: "GMV 杈?7 鏃ュ潎鍊间笅闄?32%锛岀洿鎾棿杞寲涔熷悓姝ヤ笅闄嶃€?",
      evidence: "gmvDrop=32% / conversionDrop=18%",
      metric: "gmv",
      value: "-32%",
      baseline: "7鏃ュ潎鍊?",
      severity: "medium",
      suggestedAction: "璁?Design/Code 鍚庣画琛ヤ竴涓€佹澘涓€灞忕粡钀ョ湅鏉匡紝鎸佺画姣旇緝 GMV銆佽浆鍖栧拰閫€娆俱€?",
      occurredAt: stamp,
    },
  ].map((signal) => normalizeSignalItem(signal, source));
}

function parseCsvLine(line = "") {
  const cells = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsvText(text = "") {
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const headers = parseCsvLine(lines[0]).map((item) => item.trim());
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    const row = {};
    headers.forEach((header, index) => {
      row[header || `field_${index + 1}`] = cells[index] || "";
    });
    return row;
  });
}

function douyinSignalFromRow(row = {}, source = {}) {
  const pick = (...keys) => keys.map((key) => row[key]).find((value) => value !== undefined && value !== "");
  const title = pick("title", "鏍囬", "鎸囨爣", "signal", "name", "闂") || "鎶栭煶鍚庡彴淇″彿";
  const summary = pick("summary", "璇存槑", "鎻忚堪", "鍘熷洜", "content", "鍐呭") || JSON.stringify(row);
  const metric = pick("metric", "鎸囨爣", "type", "绫诲瀷") || "";
  const evidence = pick("evidence", "璇佹嵁", "鏁版嵁", "value", "鏁板€?") || "";
  const occurredAt = pick("occurredAt", "createdAt", "鏃堕棿", "鏃ユ湡") || now();
  return normalizeSignalItem(
    {
      sourceType: "douyin",
      sourceId: source.id,
      externalId: pick("id", "ID", "璁㈠崟鍙?", "绾跨储ID", "externalId") || "",
      title,
      summary,
      evidence,
      metric,
      value: pick("value", "鏁板€?", "褰撳墠鍊?") || "",
      baseline: pick("baseline", "鍩哄噯", "鍧囧€?") || "",
      severity: inferSignalSeverity(`${title} ${summary} ${evidence}`, pick("severity", "涓ラ噸绋嬪害", "priority", "浼樺厛绾?")),
      suggestedAction: pick("suggestedAction", "寤鸿鍔ㄤ綔", "鍔ㄤ綔") || "",
      occurredAt,
    },
    source,
  );
}

function genericSignalFromRow(row = {}, source = {}) {
  const pick = (...keys) => keys.map((key) => row[key]).find((value) => value !== undefined && value !== "");
  const title = pick("title", "鏍囬", "闂", "鎸囨爣", "浜嬩欢", "name", "signal", "event") || `${source.name || source.type || "Business"} signal`;
  const summary = pick("summary", "璇存槑", "鎻忚堪", "鍐呭", "鍘熷洜", "message", "content", "description") || JSON.stringify(row).slice(0, 800);
  const evidence = pick("evidence", "璇佹嵁", "鏁版嵁", "value", "鏁板€?", "褰撳墠鍊?", "metric") || "";
  const occurredAt = pick("occurredAt", "createdAt", "鏃堕棿", "鏃ユ湡", "timestamp", "time") || now();
  return normalizeSignalItem(
    {
      sourceType: source.type,
      sourceId: source.id,
      externalId: pick("id", "ID", "externalId", "eventId", "浜嬩欢ID", "璁㈠崟鍙?", "瀹㈡埛ID") || "",
      title,
      summary,
      evidence,
      metric: pick("metric", "鎸囨爣", "type", "绫诲瀷") || "",
      value: pick("value", "鏁板€?", "褰撳墠鍊?") || "",
      baseline: pick("baseline", "鍩哄噯", "鍧囧€?", "鐩爣鍊?") || "",
      severity: inferSignalSeverity(`${title} ${summary} ${evidence}`, pick("severity", "涓ラ噸绋嬪害", "priority", "浼樺厛绾?")),
      suggestedAction: pick("suggestedAction", "寤鸿鍔ㄤ綔", "鍔ㄤ綔") || "",
      occurredAt,
    },
    source,
  );
}

function webhookSignalFromPayload(payload = {}, source = {}) {
  const body = payload && typeof payload === "object" ? payload : { message: String(payload || "") };
  const data = body.data && typeof body.data === "object" ? body.data : body;
  return genericSignalFromRow(
    {
      ...data,
      title: data.title || data.event || data.type || body.event || "Webhook event",
      summary: data.summary || data.message || data.content || body.message || JSON.stringify(body).slice(0, 800),
      evidence: data.evidence || data.metric || body.source || "webhook payload",
      occurredAt: data.occurredAt || data.createdAt || body.timestamp || now(),
      externalId: data.id || data.externalId || body.id || body.eventId || "",
    },
    source,
  );
}

function upsertDataSource(data, source) {
  data.dataSources = data.dataSources || [];
  const normalized = normalizeDataSource(source);
  const index = data.dataSources.findIndex((item) => item.id === normalized.id);
  if (index >= 0) data.dataSources[index] = normalized;
  else data.dataSources.unshift(normalized);
  return normalized;
}

function sanitizeUploadName(name = "upload.bin") {
  const parsed = path.parse(String(name || "upload.bin"));
  const base = safeFileSlug(parsed.name || "upload");
  const ext = String(parsed.ext || "").toLowerCase().replace(/[^.\w-]/g, "").slice(0, 12);
  return `${base || "upload"}${ext || ".bin"}`;
}

function extractPdfTextPreview(buffer) {
  const binary = buffer.toString("binary");
  const snippets = [];
  const hexTextPattern = /<([0-9A-Fa-f]{8,})>\s*Tj/g;
  for (const match of binary.matchAll(hexTextPattern)) {
    try {
      const bytes = Buffer.from(match[1], "hex");
      snippets.push(Buffer.from(bytes).swap16().toString("utf16le").replace(/\0/g, "").trim());
    } catch {
      // Ignore malformed PDF text objects; metadata is still useful to the CEO.
    }
    if (snippets.join("\n").length > 1600) break;
  }
  return snippets.filter(Boolean).join("\n").slice(0, 1800);
}

function extractAttachmentPreview(buffer, mimeType = "", fileName = "") {
  const type = String(mimeType || "").toLowerCase();
  const ext = path.extname(fileName || "").toLowerCase();
  if (type.includes("pdf") || ext === ".pdf") return extractPdfTextPreview(buffer) || "PDF 宸蹭繚瀛橈紝鏈彁鍙栧埌鍙鏂囨湰銆?";
  if (
    type.startsWith("text/")
    || /\.(txt|md|log|json|csv|tsv|xml|html|css|js|ts|py|java|go|rs|sql)$/i.test(ext)
  ) {
    return buffer.toString("utf8").replace(/\0/g, "").slice(0, 2400);
  }
  if (/\.(docx|xlsx|pptx)$/i.test(ext)) return "Office 鏂囦欢宸蹭繚瀛橈紱鍚庣画鍙氦缁?Code Agent 浣跨敤鏂囨。瑙ｆ瀽宸ュ叿璇诲彇銆?";
  return "浜岃繘鍒舵枃浠跺凡淇濆瓨锛涘悗缁彲浜ょ粰 Code Agent 澶勭悊銆?";
}

function normalizeAttachment(item = {}) {
  return {
    id: String(item.id || id("file")),
    name: String(item.name || "upload.bin"),
    type: String(item.type || "application/octet-stream"),
    size: Math.max(0, Number(item.size || 0)),
    path: String(item.path || ""),
    url: String(item.url || ""),
    summary: String(item.summary || ""),
    origin: String(item.origin || "upload"),
    source: String(item.source || ""),
    sourceMessageId: String(item.sourceMessageId || ""),
    inboxItemId: String(item.inboxItemId || ""),
    documentSourceId: String(item.documentSourceId || ""),
    parseStatus: String(item.parseStatus || ""),
    createdAt: item.createdAt || now(),
  };
}

function compactAttachmentForMemory(item = {}) {
  const attachment = normalizeAttachment(item);
  return {
    id: attachment.id,
    name: attachment.name,
    type: attachment.type,
    size: attachment.size,
    path: attachment.path,
    url: attachment.url,
    summary: attachment.summary.slice(0, 1200),
    origin: attachment.origin,
    source: attachment.source,
    sourceMessageId: attachment.sourceMessageId,
    inboxItemId: attachment.inboxItemId,
    documentSourceId: attachment.documentSourceId,
    parseStatus: attachment.parseStatus,
    createdAt: attachment.createdAt,
  };
}

function requirePdfParseModule() {
  if (!pdfParseModule) pdfParseModule = require("pdf-parse");
  return pdfParseModule;
}

function requireMammothModule() {
  if (!mammothModule) mammothModule = require("mammoth");
  return mammothModule;
}

function requireXlsxModule() {
  if (!xlsxModule) xlsxModule = require("xlsx");
  return xlsxModule;
}

function requireJsZipModule() {
  if (!jsZipModule) jsZipModule = require("jszip");
  return jsZipModule;
}

function requireMailParserModule() {
  if (!mailParserModule) mailParserModule = require("mailparser");
  return mailParserModule;
}

function detectDocumentKind(fileName = "", mimeType = "") {
  const ext = path.extname(fileName || "").toLowerCase();
  const type = String(mimeType || "").toLowerCase();
  if (type.includes("pdf") || ext === ".pdf") return "pdf";
  if (type.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"].includes(ext)) return "image";
  if (type.includes("word") || ext === ".docx") return "docx";
  if (type.includes("spreadsheet") || type.includes("excel") || [".xlsx", ".xls"].includes(ext)) return "xlsx";
  if (type.includes("presentation") || ext === ".pptx") return "pptx";
  if (type.startsWith("text/") || /\.(txt|md|log|json|csv|tsv|xml|html|css|js|ts|py|java|go|rs|sql)$/i.test(ext)) return "text";
  return "binary";
}

function normalizeWhitespace(text = "") {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function documentHeadingFromLine(line = "", fallback = "") {
  const text = String(line || "").trim();
  if (/^#{1,6}\s+/.test(text)) return text.replace(/^#{1,6}\s+/, "").trim();
  if (/^(绗琜涓€浜屼笁鍥涗簲鍏竷鍏節鍗佺櫨\d]+[绔犺妭閮ㄥ垎]|[涓€浜屼笁鍥涗簲鍏竷鍏節鍗乚+[銆?锛嶿|\d+(\.\d+){0,3}[銆?锛嶾s])/.test(text) && text.length <= 80) return text;
  return fallback;
}

function chunkDocumentText(text = "", { sourceId = "", fileName = "", kind = "" } = {}) {
  const clean = normalizeWhitespace(text);
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean);
  const chunks = [];
  let current = "";
  let heading = "";
  const pushChunk = () => {
    const value = current.trim();
    if (!value) return;
    chunks.push({
      id: `${sourceId || "doc"}_chunk_${chunks.length + 1}`,
      sourceId,
      index: chunks.length,
      fileName,
      kind,
      heading,
      text: value.slice(0, 2400),
      citation: `${fileName || "document"}#chunk-${chunks.length + 1}`,
    });
    const overlap = value.slice(Math.max(0, value.length - DOC_CHUNK_OVERLAP_CHARS));
    current = overlap && value.length > DOC_CHUNK_TARGET_CHARS ? overlap : "";
  };
  for (const paragraph of paragraphs) {
    const possibleHeading = documentHeadingFromLine(paragraph, heading);
    if (possibleHeading && possibleHeading !== heading && paragraph.length <= 90) heading = possibleHeading;
    if ((current + "\n\n" + paragraph).length > DOC_CHUNK_TARGET_CHARS && current.length > 300) pushChunk();
    current = `${current}${current ? "\n\n" : ""}${paragraph}`;
  }
  pushChunk();
  return chunks.slice(0, 160);
}

function estimateDocumentPage(index, total, pageCount) {
  const pages = Math.max(1, Number(pageCount || 1));
  if (pages <= 1 || total <= 1) return 1;
  return Math.max(1, Math.min(pages, Math.floor((index / total) * pages) + 1));
}

function buildStructuredDocumentIndex(extracted = {}, { sourceId = "", fileName = "", kind = "" } = {}) {
  const clean = normalizeWhitespace(extracted.text || "");
  const pageTotal = Math.max(1, Number(extracted.pageCount || 1));
  const pages = Array.from({ length: pageTotal }, (_, index) => ({
    id: `${sourceId}_page_${index + 1}`,
    sourceId,
    pageNo: index + 1,
    label: kind === "xlsx" ? `Sheet ${index + 1}` : `Page ${index + 1}`,
    width: 0,
    height: 0,
    imagePath: "",
  }));
  const blocks = [];
  const tables = [];
  if (Array.isArray(extracted.tables) && extracted.tables.length) {
    extracted.tables.forEach((table, index) => {
      const pageNo = Math.min(pageTotal, index + 1);
      const blockId = `${sourceId}_block_${blocks.length + 1}`;
      const tableId = `${sourceId}_table_${tables.length + 1}`;
      const text = normalizeWhitespace(`Sheet: ${table.sheetName}\n${table.csv || ""}`);
      blocks.push({
        id: blockId,
        sourceId,
        pageNo,
        type: "table",
        heading: table.sheetName || `Table ${index + 1}`,
        text,
        html: "",
        bbox: null,
        readingOrder: blocks.length + 1,
        confidence: 1,
        tableId,
      });
      tables.push({
        id: tableId,
        sourceId,
        blockId,
        pageNo,
        title: table.sheetName || `Table ${index + 1}`,
        rowCount: Number(table.rowCount || 0),
        columnCount: Number(table.columnCount || 0),
        markdown: `| ${String(table.csv || "").split(/\r?\n/)[0]?.split(",").join(" | ")} |`,
        csv: table.csv || "",
        html: "",
        continuedFrom: "",
        continuedTo: "",
      });
    });
  }
  const paragraphs = clean.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean);
  let heading = "";
  paragraphs.forEach((paragraph, index) => {
    if (kind === "xlsx" && /^## Sheet:/i.test(paragraph)) return;
    const possibleHeading = documentHeadingFromLine(paragraph, heading);
    if (possibleHeading && possibleHeading !== heading && paragraph.length <= 90) heading = possibleHeading;
    const pageNo = estimateDocumentPage(index, Math.max(1, paragraphs.length), pageTotal);
    blocks.push({
      id: `${sourceId}_block_${blocks.length + 1}`,
      sourceId,
      pageNo,
      type: paragraph.length <= 90 && possibleHeading === paragraph ? "title" : "paragraph",
      heading,
      text: paragraph.slice(0, 5000),
      html: "",
      bbox: null,
      readingOrder: blocks.length + 1,
      confidence: 0.88,
      tableId: "",
    });
  });
  const chunks = [];
  let currentBlocks = [];
  let currentText = "";
  const pushChunk = () => {
    const text = currentText.trim();
    if (!text) return;
    const pageStart = Math.min(...currentBlocks.map((block) => block.pageNo));
    const pageEnd = Math.max(...currentBlocks.map((block) => block.pageNo));
    const tableIds = currentBlocks.map((block) => block.tableId).filter(Boolean);
    const pageLabel = pageStart === pageEnd ? `p.${pageStart}` : `p.${pageStart}-${pageEnd}`;
    chunks.push({
      id: `${sourceId}_chunk_${chunks.length + 1}`,
      sourceId,
      index: chunks.length,
      fileName,
      kind,
      heading: currentBlocks.find((block) => block.heading)?.heading || "",
      text: text.slice(0, 2400),
      embedding: buildLocalEmbedding(`${currentBlocks.find((block) => block.heading)?.heading || ""}\n${text.slice(0, 2400)}`),
      pageStart,
      pageEnd,
      blockIds: currentBlocks.map((block) => block.id),
      tableIds,
      bbox: null,
      citation: `${fileName || "document"} ${pageLabel}#chunk-${chunks.length + 1}`,
      traceability: tableIds.length ? "table" : "page",
    });
    const overlap = text.slice(Math.max(0, text.length - DOC_CHUNK_OVERLAP_CHARS));
    currentBlocks = [];
    currentText = overlap && text.length > DOC_CHUNK_TARGET_CHARS ? overlap : "";
  };
  for (const block of blocks) {
    if ((currentText + "\n\n" + block.text).length > DOC_CHUNK_TARGET_CHARS && currentText.length > 300) pushChunk();
    currentBlocks.push(block);
    currentText = `${currentText}${currentText ? "\n\n" : ""}${block.text}`;
  }
  pushChunk();
  return {
    pages,
    blocks,
    tables,
    chunks: chunks.slice(0, 180),
  };
}

function runProcessCapture(command, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd || __dirname,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${path.basename(command)} timed out`));
    }, options.timeoutMs || 60000);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(command)} exited with ${code}: ${tailText(stderr || stdout)}`));
    });
  });
}

async function renderPdfPagesForVision(filePath, maxPages = DOC_VISION_OCR_MAX_PAGES) {
  const pdftoppm = fs.existsSync(PDFTOPPM_PATH) ? PDFTOPPM_PATH : "pdftoppm";
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "doc-ocr-"));
  const prefix = path.join(runDir, "page");
  try {
    await runProcessCapture(pdftoppm, [
      "-png",
      "-r",
      "160",
      "-f",
      "1",
      "-l",
      String(maxPages),
      filePath,
      prefix,
    ], { timeoutMs: 90000 });
    const imagePaths = fs
      .readdirSync(runDir)
      .filter((name) => /^page-\d+\.png$/i.test(name))
      .sort()
      .map((name) => path.join(runDir, name));
    if (!imagePaths.length) fs.rmSync(runDir, { recursive: true, force: true });
    return imagePaths;
  } catch (error) {
    fs.rmSync(runDir, { recursive: true, force: true });
    throw error;
  }
}

function mockVisionDocumentText(source = {}) {
  const name = String(source.name || source.filePath || source.path || "").toLowerCase();
  const base = [
    "Objects:",
    "- Mock visual document content",
    "",
    "Visible Text:",
  ];
  if (/banana/.test(name)) {
    base.push("- BANANA", "- INVOICE 42", "- Visible text test");
  } else {
    base.push("- Mock OCR text", "- Sample extracted visible text");
  }
  base.push(
    "",
    "Description:",
    "Deterministic mock vision result for offline regression. Real runtime uses the configured vision model when available.",
    "",
    "Actionable Details:",
    "The document/image was converted into searchable text without calling an external provider.",
  );
  return normalizeWhitespace(base.join("\n"));
}

function useMockVisionOcr() {
  return /^(1|true|yes|mock)$/i.test(String(process.env.DOC_VISION_OCR_MOCK || ""));
}

async function extractTextFromPdfImagesWithGemini(filePath, pageCount = 0) {
  if (DOC_VISION_OCR_ENABLED && useMockVisionOcr()) {
    return {
      text: mockVisionDocumentText({ filePath }),
      warnings: ["VISION_OCR_MOCK_COMPLETED"],
    };
  }
  if (!DOC_VISION_OCR_ENABLED || !process.env.GEMINI_API_KEY) {
    return { text: "", warnings: ["VISION_OCR_DISABLED_OR_GEMINI_KEY_MISSING"] };
  }
  const imagePaths = await renderPdfPagesForVision(filePath, Math.min(DOC_VISION_OCR_MAX_PAGES, pageCount || DOC_VISION_OCR_MAX_PAGES));
  const runDir = imagePaths[0] ? path.dirname(imagePaths[0]) : "";
  try {
    const parts = [
      {
        text: [
          "Extract all readable text from these scanned PDF page images.",
          "Preserve headings, tables, lists, and page order as plain text.",
          "Do not summarize. Do not add content that is not visible.",
          "Return only extracted text.",
        ].join("\n"),
      },
      ...imagePaths.map((imagePath) => ({
        inline_data: {
          mime_type: "image/png",
          data: fs.readFileSync(imagePath).toString("base64"),
        },
      })),
    ];
    const endpoint = `${GEMINI_BASE_URL}/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
    const response = await requestGeminiJson(endpoint, {
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 8192,
      },
    }, Math.min(AI_TIMEOUT_MS, 120000));
    const payload = response.payload || response;
    if (response.ok === false) {
      return { text: "", warnings: [`VISION_OCR_FAILED_${response.status || "UNKNOWN"}`] };
    }
    const text = normalizeWhitespace(extractGeminiText(payload));
    return {
      text,
      warnings: [
        `VISION_OCR_GEMINI_${text ? "COMPLETED" : "EMPTY"}`,
        `VISION_OCR_PAGES_${imagePaths.length}`,
      ],
    };
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
  }
}

async function extractImageDocumentTextWithGemini(attachment = {}, { allowVision = false } = {}) {
  const filePath = attachment.path;
  const mimeType = String(attachment.type || "").startsWith("image/")
    ? attachment.type
    : `image/${path.extname(attachment.name || filePath).replace(/^\./, "") || "png"}`.replace("image/jpg", "image/jpeg");
  if (allowVision && DOC_VISION_OCR_ENABLED && useMockVisionOcr()) {
    return {
      text: mockVisionDocumentText(attachment),
      pageCount: 1,
      parser: "mock-vision-image",
      warnings: ["IMAGE_VISION_MOCK_COMPLETED"],
    };
  }
  if (!allowVision || !DOC_VISION_OCR_ENABLED || !process.env.GEMINI_API_KEY) {
    return {
      text: "",
      pageCount: 1,
      parser: "image-vision-pending",
      warnings: ["IMAGE_VISION_REQUIRED"],
    };
  }
  const parts = [
    {
      text: [
        "Analyze this uploaded image for an AI CEO document reader.",
        "Identify the main visible objects.",
        "Extract all readable text exactly as OCR when text is visible.",
        "If the image contains a task, instruction, screenshot, table, or UI, describe the actionable content.",
        "Return structured plain text with sections: Objects, Visible Text, Description, Actionable Details.",
      ].join("\n"),
    },
    {
      inline_data: {
        mime_type: mimeType,
        data: fs.readFileSync(filePath).toString("base64"),
      },
    },
  ];
  const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  const response = await requestGeminiJson(endpoint, {
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 4096,
    },
  }, Math.min(AI_TIMEOUT_MS, 90000));
  const payload = response.payload || response;
  if (response.ok === false) {
    return {
      text: "",
      pageCount: 1,
      parser: "gemini-vision-image",
      warnings: [`IMAGE_VISION_FAILED_${response.status || "UNKNOWN"}`],
    };
  }
  const text = normalizeWhitespace(extractGeminiText(payload));
  return {
    text,
    pageCount: 1,
    parser: "gemini-vision-image",
    warnings: [`IMAGE_VISION_GEMINI_${text ? "COMPLETED" : "EMPTY"}`],
  };
}

async function extractPdfDocumentText(filePath) {
  const { PDFParse } = requirePdfParseModule();
  const buffer = fs.readFileSync(filePath);
  const parser = new PDFParse({ data: buffer });
  try {
    const info = await parser.getInfo({ parsePageInfo: true }).catch(() => null);
    const result = await parser.getText();
    const text = normalizeWhitespace(result.text || "");
    return {
      text,
      pageCount: Number(info?.total || result.total || 0),
      parser: "pdf-parse",
      warnings: text.length < 80 ? ["PDF_TEXT_EMPTY_NEEDS_OCR_OR_VISION"] : [],
    };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

async function extractDocxDocumentText(filePath) {
  const mammoth = requireMammothModule();
  const raw = await mammoth.extractRawText({ path: filePath });
  const text = normalizeWhitespace(raw.value || "");
  return {
    text,
    pageCount: 0,
    parser: "mammoth",
    warnings: (raw.messages || []).map((item) => item.message || String(item)).filter(Boolean).slice(0, 8),
  };
}

function extractXlsxDocumentText(filePath) {
  const XLSX = requireXlsxModule();
  const workbook = XLSX.readFile(filePath, { cellDates: true });
  const parts = [];
  const tables = [];
  for (const sheetName of workbook.SheetNames || []) {
    const sheet = workbook.Sheets[sheetName];
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
    if (csv.trim()) {
      parts.push(`## Sheet: ${sheetName}\n${csv.trim()}`);
      tables.push({
        sheetName,
        csv: csv.trim(),
        rowCount: rows.length,
        columnCount: Math.max(0, ...rows.map((row) => row.length || 0)),
      });
    }
  }
  return {
    text: normalizeWhitespace(parts.join("\n\n")),
    pageCount: workbook.SheetNames?.length || 0,
    parser: "xlsx",
    tables,
    warnings: [],
  };
}

function decodeXmlText(text = "") {
  return String(text || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function extractPptxDocumentText(filePath) {
  const JSZip = requireJsZipModule();
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((left, right) => {
      const a = Number(left.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const b = Number(right.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return a - b;
    });
  const parts = [];
  for (const slideName of slideFiles) {
    const slideNo = Number(slideName.match(/slide(\d+)\.xml/i)?.[1] || parts.length + 1);
    const xml = await zip.files[slideName].async("string");
    const textRuns = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi)]
      .map((match) => decodeXmlText(match[1]).trim())
      .filter(Boolean);
    const notesName = `ppt/notesSlides/notesSlide${slideNo}.xml`;
    const notesXml = zip.files[notesName] ? await zip.files[notesName].async("string") : "";
    const notesRuns = notesXml
      ? [...notesXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi)]
        .map((match) => decodeXmlText(match[1]).trim())
        .filter(Boolean)
      : [];
    const slideText = [...textRuns, ...notesRuns.map((item) => `Speaker note: ${item}`)].join("\n");
    if (slideText.trim()) parts.push(`## Slide ${slideNo}\n${slideText}`);
  }
  return {
    text: normalizeWhitespace(parts.join("\n\n")),
    pageCount: slideFiles.length,
    parser: "pptx-jszip",
    tables: [],
    warnings: slideFiles.length ? [] : ["PPTX_NO_SLIDES_FOUND"],
  };
}

function extractTextDocumentText(filePath) {
  return {
    text: normalizeWhitespace(fs.readFileSync(filePath, "utf8")),
    pageCount: 0,
    parser: "plain-text",
    warnings: [],
  };
}

async function extractDocumentTextFromAttachment(attachment = {}, { allowVision = false } = {}) {
  const filePath = attachment.path;
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Attachment file missing: ${attachment.name || attachment.id || "unknown"}`);
  }
  const kind = detectDocumentKind(attachment.name || filePath, attachment.type);
  if (kind === "pdf") {
    const parsed = await extractPdfDocumentText(filePath);
    if (!parsed.text && allowVision && DOC_VISION_OCR_ENABLED && process.env.GEMINI_API_KEY) {
      try {
        const vision = await extractTextFromPdfImagesWithGemini(filePath, parsed.pageCount);
        if (vision.text) {
          return {
            ...parsed,
            text: vision.text,
            parser: "pdf-parse+gemini-vision-ocr",
            warnings: [...(parsed.warnings || []), ...(vision.warnings || [])],
            kind,
          };
        }
        parsed.warnings.push(...(vision.warnings || []));
      } catch (error) {
        parsed.warnings.push(`VISION_OCR_FAILED: ${error.message}`);
      }
    }
    return { ...parsed, kind };
  }
  if (kind === "image") {
    return {
      ...(await extractImageDocumentTextWithGemini(attachment, { allowVision })),
      kind,
    };
  }
  if (kind === "docx") return { ...(await extractDocxDocumentText(filePath)), kind };
  if (kind === "xlsx") return { ...extractXlsxDocumentText(filePath), kind };
  if (kind === "pptx") return { ...(await extractPptxDocumentText(filePath)), kind };
  if (kind === "text") return { ...extractTextDocumentText(filePath), kind };
  return {
    text: "",
    pageCount: 0,
    parser: "unsupported",
    kind,
    warnings: ["UNSUPPORTED_DOCUMENT_TYPE"],
  };
}

function normalizeDocumentSource(item = {}) {
  const chunks = Array.isArray(item.chunks) ? item.chunks : [];
  const pages = Array.isArray(item.pages) ? item.pages : [];
  const blocks = Array.isArray(item.blocks) ? item.blocks : [];
  const tables = Array.isArray(item.tables) ? item.tables : [];
  return {
    id: String(item.id || id("docsrc")),
    attachmentId: String(item.attachmentId || ""),
    origin: String(item.origin || "upload"),
    name: String(item.name || "document"),
    type: String(item.type || "application/octet-stream"),
    size: Math.max(0, Number(item.size || 0)),
    path: String(item.path || ""),
    kind: String(item.kind || detectDocumentKind(item.name || item.path, item.type)),
    status: String(item.status || "pending"),
    parser: String(item.parser || ""),
    textPreview: String(item.textPreview || "").slice(0, 2400),
    textLength: Math.max(0, Number(item.textLength || 0)),
    pageCount: Math.max(0, Number(item.pageCount || 0)),
    pages: pages.map((page, index) => ({
      id: String(page.id || `${item.id || "docsrc"}_page_${index + 1}`),
      sourceId: String(page.sourceId || item.id || ""),
      pageNo: Math.max(1, Number(page.pageNo || index + 1)),
      label: String(page.label || `Page ${index + 1}`),
      width: Number(page.width || 0),
      height: Number(page.height || 0),
      imagePath: String(page.imagePath || ""),
    })).slice(0, 500),
    blocks: blocks.map((block, index) => ({
      id: String(block.id || `${item.id || "docsrc"}_block_${index + 1}`),
      sourceId: String(block.sourceId || item.id || ""),
      pageNo: Math.max(1, Number(block.pageNo || 1)),
      type: String(block.type || "paragraph"),
      heading: String(block.heading || ""),
      text: String(block.text || "").slice(0, 5000),
      html: String(block.html || "").slice(0, 12000),
      bbox: Array.isArray(block.bbox) ? block.bbox.slice(0, 4).map(Number) : null,
      readingOrder: Math.max(1, Number(block.readingOrder || index + 1)),
      confidence: Number.isFinite(Number(block.confidence)) ? Number(block.confidence) : 0,
      tableId: String(block.tableId || ""),
    })).slice(0, 2000),
    tables: tables.map((table, index) => ({
      id: String(table.id || `${item.id || "docsrc"}_table_${index + 1}`),
      sourceId: String(table.sourceId || item.id || ""),
      blockId: String(table.blockId || ""),
      pageNo: Math.max(1, Number(table.pageNo || 1)),
      title: String(table.title || `Table ${index + 1}`),
      rowCount: Math.max(0, Number(table.rowCount || 0)),
      columnCount: Math.max(0, Number(table.columnCount || 0)),
      markdown: String(table.markdown || "").slice(0, 12000),
      csv: String(table.csv || "").slice(0, 12000),
      html: String(table.html || "").slice(0, 12000),
      continuedFrom: String(table.continuedFrom || ""),
      continuedTo: String(table.continuedTo || ""),
    })).slice(0, 400),
    chunkCount: Math.max(0, Number(item.chunkCount || chunks.length || 0)),
    chunks: chunks.map((chunk, index) => ({
      id: String(chunk.id || `${item.id || "docsrc"}_chunk_${index + 1}`),
      sourceId: String(chunk.sourceId || item.id || ""),
      index: Number.isFinite(Number(chunk.index)) ? Number(chunk.index) : index,
      fileName: String(chunk.fileName || item.name || ""),
      kind: String(chunk.kind || item.kind || ""),
      heading: String(chunk.heading || ""),
      text: String(chunk.text || "").slice(0, 2400),
      embedding: Array.isArray(chunk.embedding) ? chunk.embedding.slice(0, 128).map(Number) : [],
      pageStart: Math.max(1, Number(chunk.pageStart || chunk.pageNo || 1)),
      pageEnd: Math.max(1, Number(chunk.pageEnd || chunk.pageNo || chunk.pageStart || 1)),
      blockIds: Array.isArray(chunk.blockIds) ? chunk.blockIds.map(String).slice(0, 50) : [],
      tableIds: Array.isArray(chunk.tableIds) ? chunk.tableIds.map(String).slice(0, 20) : [],
      bbox: Array.isArray(chunk.bbox) ? chunk.bbox.slice(0, 4).map(Number) : null,
      traceability: String(chunk.traceability || (chunk.tableIds?.length ? "table" : "page")),
      citation: String(chunk.citation || `${item.name || "document"}#chunk-${index + 1}`),
    })),
    parseWarnings: Array.isArray(item.parseWarnings) ? item.parseWarnings.map(String).slice(0, 20) : [],
    error: String(item.error || ""),
    createdAt: item.createdAt || now(),
    updatedAt: item.updatedAt || item.createdAt || now(),
  };
}

function compactDocumentSourceForMemory(item = {}) {
  const source = normalizeDocumentSource(item);
  return {
    id: source.id,
    attachmentId: source.attachmentId,
    name: source.name,
    kind: source.kind,
    status: source.status,
    parser: source.parser,
    textLength: source.textLength,
    pageCount: source.pageCount,
    blockCount: source.blocks.length,
    tableCount: source.tables.length,
    chunkCount: source.chunkCount,
    traceability: source.tables.length ? "page+table" : source.pages.length ? "page" : "chunk",
    preview: source.textPreview.slice(0, 700),
    parseWarnings: source.parseWarnings.slice(0, 4),
  };
}

async function indexAttachmentAsDocumentSource(data = {}, attachment = {}, options = {}) {
  if (!Array.isArray(data.documentSources)) data.documentSources = [];
  const existingIndex = data.documentSources.findIndex((item) => item.attachmentId === attachment.id);
  const sourceId = existingIndex >= 0 ? data.documentSources[existingIndex].id : id("docsrc");
  let source = normalizeDocumentSource({
    ...(existingIndex >= 0 ? data.documentSources[existingIndex] : {}),
    id: sourceId,
    attachmentId: attachment.id,
    origin: options.origin || "upload",
    name: attachment.name,
    type: attachment.type,
    size: attachment.size,
    path: attachment.path,
    status: "parsing",
    updatedAt: now(),
  });
  try {
    const extracted = await extractDocumentTextFromAttachment(attachment, options);
    const structured = buildStructuredDocumentIndex(extracted, {
      sourceId,
      fileName: attachment.name,
      kind: extracted.kind,
    });
    source = normalizeDocumentSource({
      ...source,
      kind: extracted.kind,
      status: extracted.text ? "parsed" : (extracted.kind === "image" ? "needs_vision" : "needs_ocr"),
      parser: extracted.parser,
      textPreview: extracted.text.slice(0, 2400),
      textLength: extracted.text.length,
      pageCount: extracted.pageCount,
      pages: structured.pages,
      blocks: structured.blocks,
      tables: structured.tables,
      chunkCount: structured.chunks.length,
      chunks: structured.chunks,
      parseWarnings: extracted.warnings || [],
      error: "",
      updatedAt: now(),
    });
  } catch (error) {
    source = normalizeDocumentSource({
      ...source,
      status: "failed",
      error: error.message,
      parseWarnings: [error.message],
      updatedAt: now(),
    });
  }
  if (existingIndex >= 0) data.documentSources[existingIndex] = source;
  else data.documentSources.unshift(source);
  const attachmentIndex = (data.attachments || []).findIndex((item) => item.id === attachment.id);
  if (attachmentIndex >= 0) {
    data.attachments[attachmentIndex] = normalizeAttachment({
      ...data.attachments[attachmentIndex],
      summary: source.textPreview || data.attachments[attachmentIndex].summary,
      documentSourceId: source.id,
      parseStatus: source.status,
    });
  }
  return source;
}

function documentSourcesForAttachments(data = {}, attachments = []) {
  const ids = new Set((attachments || []).map((item) => String(item.id || item)).filter(Boolean));
  return (data.documentSources || [])
    .map(normalizeDocumentSource)
    .filter((source) => ids.has(source.attachmentId));
}

function tokenizeForSearch(text = "") {
  const lower = String(text || "").toLowerCase();
  const latin = lower.match(/[a-z0-9_]{2,}/g) || [];
  const cjk = lower.match(/[\u4e00-\u9fff]{1,4}/g) || [];
  return [...latin, ...cjk].filter((token) => token.length > 1);
}

function scoreDocumentChunk(query = "", chunk = {}) {
  const terms = tokenizeForSearch(query);
  if (!terms.length) return 0;
  const haystack = `${chunk.heading || ""}\n${chunk.text || ""}`.toLowerCase();
  return terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0);
}

function textNgrams(text = "", size = 2) {
  const compact = String(text || "").toLowerCase().replace(/\s+/g, "");
  const grams = [];
  for (let index = 0; index <= compact.length - size; index += 1) grams.push(compact.slice(index, index + size));
  return grams.slice(0, 600);
}

function overlapScore(left = [], right = []) {
  if (!left.length || !right.length) return 0;
  const rightSet = new Set(right);
  const hits = left.reduce((sum, item) => sum + (rightSet.has(item) ? 1 : 0), 0);
  return hits / Math.sqrt(left.length * right.length);
}

function hashTextToken(token = "") {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function buildLocalEmbedding(text = "", dimensions = 96) {
  const vector = Array.from({ length: dimensions }, () => 0);
  const tokens = [...tokenizeForSearch(text), ...textNgrams(text, 2).slice(0, 300)];
  if (!tokens.length) return vector;
  for (const token of tokens) {
    const hash = hashTextToken(token);
    const bucket = hash % dimensions;
    vector[bucket] += (hash & 1) ? 1 : -1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => Number((value / norm).toFixed(6)));
}

function cosineScore(left = [], right = []) {
  if (!left.length || !right.length) return 0;
  const length = Math.min(left.length, right.length);
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < length; index += 1) {
    const a = Number(left[index] || 0);
    const b = Number(right[index] || 0);
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (!leftNorm || !rightNorm) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function scoreDocumentChunkSemantic(query = "", chunk = {}) {
  return overlapScore(textNgrams(query, 2), textNgrams(`${chunk.heading || ""}\n${chunk.text || ""}`, 2));
}

function scoreDocumentChunkVector(query = "", chunk = {}) {
  const queryVector = buildLocalEmbedding(query);
  const chunkVector = Array.isArray(chunk.embedding) && chunk.embedding.length
    ? chunk.embedding
    : buildLocalEmbedding(`${chunk.heading || ""}\n${chunk.text || ""}`);
  return Math.max(0, cosineScore(queryVector, chunkVector));
}

function scoreDocumentChunkTable(query = "", chunk = {}, source = {}) {
  const tableIntent = /琛ㄦ牸|浠锋牸|閲戦|鎶ヤ环|璐圭敤|鏉℃|鏁伴噺|鍚堣|鎬讳环|鍗曚环|绋巪table|price|amount|fee|cost|total|row|column/i.test(query);
  if (!tableIntent) return 0;
  const hasTable = (chunk.tableIds || []).length || /[,锛寍]\s*[^,锛寍]+[,锛寍]/.test(chunk.text || "");
  if (!hasTable) return 0;
  const tableText = (source.tables || [])
    .filter((table) => (chunk.tableIds || []).includes(table.id))
    .map((table) => `${table.title}\n${table.csv}\n${table.markdown}`)
    .join("\n");
  return 1 + scoreDocumentChunk(query, { ...chunk, text: `${chunk.text}\n${tableText}` }) * 0.25;
}

function scoreDocumentChunkMetadata(query = "", chunk = {}, source = {}) {
  const metadataText = `${source.name || ""}\n${source.kind || ""}\n${chunk.citation || ""}\n${chunk.heading || ""}`;
  return scoreDocumentChunk(query, { ...chunk, text: metadataText }) * 0.5;
}

function rankedBy(items, scoreKey) {
  return [...items]
    .filter((item) => Number(item[scoreKey] || 0) > 0)
    .sort((a, b) => Number(b[scoreKey] || 0) - Number(a[scoreKey] || 0));
}

function reciprocalRankFusion(rankLists = [], k = 60) {
  const scores = new Map();
  for (const list of rankLists) {
    list.forEach((item, index) => {
      const key = item.chunk.id;
      const existing = scores.get(key) || { ...item, rrfScore: 0, channels: [] };
      existing.rrfScore += 1 / (k + index + 1);
      existing.channels.push(item.channel || "recall");
      scores.set(key, existing);
    });
  }
  return [...scores.values()];
}

function retrieveDocumentChunks(data = {}, query = "", options = {}) {
  const attachmentIds = new Set((options.attachmentIds || []).map(String).filter(Boolean));
  const sources = (data.documentSources || [])
    .map(normalizeDocumentSource)
    .filter((source) => source.status === "parsed")
    .filter((source) => !attachmentIds.size || attachmentIds.has(source.attachmentId));
  const candidates = sources.flatMap((source) => source.chunks.map((chunk) => {
    const lexicalScore = scoreDocumentChunk(query, chunk);
    const semanticScore = scoreDocumentChunkSemantic(query, chunk);
    const vectorScore = scoreDocumentChunkVector(query, chunk);
    const tableScore = scoreDocumentChunkTable(query, chunk, source);
    const metadataScore = scoreDocumentChunkMetadata(query, chunk, source);
    return {
      source,
      chunk,
      lexicalScore,
      semanticScore,
      vectorScore,
      tableScore,
      metadataScore,
    };
  }));
  if (!query) {
    return candidates.slice(0, options.limit || 8).map((item) => ({ ...item, score: 1, channels: ["default"] }));
  }
  const fused = reciprocalRankFusion([
    rankedBy(candidates, "lexicalScore").map((item) => ({ ...item, channel: "bm25" })),
    rankedBy(candidates, "semanticScore").map((item) => ({ ...item, channel: "semantic" })),
    rankedBy(candidates, "vectorScore").map((item) => ({ ...item, channel: "vector" })),
    rankedBy(candidates, "tableScore").map((item) => ({ ...item, channel: "table" })),
    rankedBy(candidates, "metadataScore").map((item) => ({ ...item, channel: "metadata" })),
  ]);
  return fused
    .map((item) => ({
      ...item,
      score: item.rrfScore * 100
        + item.lexicalScore
        + item.semanticScore
        + item.vectorScore
        + item.tableScore
        + item.metadataScore
        + ((item.chunk.tableIds || []).length ? 0.5 : 0)
        + (item.chunk.traceability === "table" ? 0.3 : 0),
      channels: [...new Set(item.channels || [])],
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, options.limit || 8);
}

function missionDocumentTextCorpus(sources = []) {
  return sources
    .map((source) => normalizeDocumentSource(source))
    .filter((source) => source.status === "parsed")
    .map((source) => ({
      source,
      text: source.chunks.map((chunk) => `[${chunk.citation}]\n${chunk.text}`).join("\n\n"),
    }))
    .filter((item) => item.text.trim());
}

function buildExtractiveDocumentSummary({ prompt = "", sources = [], retrieved = [] } = {}) {
  const sourceNames = sources.map((source) => source.name).filter(Boolean).join(", ") || "uploaded document";
  const candidateChunks = retrieved.length
    ? retrieved.map((item) => item.chunk)
    : sources.flatMap((source) => source.chunks).slice(0, 8);
  const keyPoints = candidateChunks
    .map((chunk) => normalizeWhitespace(chunk.text).split(/[銆?!?\n]/).map((item) => item.trim()).find((item) => item.length > 12) || chunk.text.slice(0, 120))
    .filter(Boolean)
    .slice(0, 8);
  return {
    title: `${sourceNames} document summary`,
    summary: keyPoints.length
      ? `Read ${sources.length} uploaded document(s) and generated a summary from ${candidateChunks.length} citable chunk(s).`
      : "The document was parsed, but not enough body text was available to generate a summary.",
    keyPoints,
    sections: [
      {
        heading: "Key content",
        bullets: keyPoints.slice(0, 5),
      },
      {
        heading: "Citation evidence",
        bullets: candidateChunks.slice(0, 5).map((chunk) => `${chunk.citation}: ${chunk.text.slice(0, 120)}`),
      },
    ],
    risksOrNotes: [
      prompt ? `Request: ${prompt}` : "",
      ...sources.flatMap((source) => source.parseWarnings || []).slice(0, 4),
    ].filter(Boolean),
    citations: candidateChunks.slice(0, 8).map((chunk) => ({
      citation: chunk.citation,
      excerpt: chunk.text.slice(0, 260),
    })),
    provider: "extractive",
  };
}

async function summarizeDocumentWithModel({ prompt = "", sources = [], retrieved = [], data = null, missionId = "" } = {}) {
  const fallback = buildExtractiveDocumentSummary({ prompt, sources, retrieved });
  if (!process.env.DEEPSEEK_API_KEY) return fallback;
  const corpus = missionDocumentTextCorpus(sources)
    .map((item) => `SOURCE: ${item.source.name}\n${item.text}`)
    .join("\n\n---\n\n")
    .slice(0, DOC_MAX_MODEL_CHARS);
  if (!corpus.trim()) return fallback;
  try {
    const requestPayload = {
      label: "document_summary",
      system: [
        "You are a Document Intelligence worker.",
        "Summarize only from the provided extracted document text.",
        "Do not write placeholders. Do not say you read content that is not present.",
        "Use citations from chunk labels when making claims.",
        "Return Chinese unless the source is entirely English.",
      ].join("\n"),
      user: JSON.stringify({
        founderCommand: prompt,
        extractedSources: sources.map(compactDocumentSourceForMemory),
        retrievedChunks: retrieved.map((item) => ({
          citation: item.chunk.citation,
          text: item.chunk.text.slice(0, 1200),
          score: item.score,
        })),
        corpus,
      }, null, 2),
      schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          keyPoints: { type: "array", items: { type: "string" } },
          sections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                heading: { type: "string" },
                bullets: { type: "array", items: { type: "string" } },
              },
              required: ["heading", "bullets"],
            },
          },
          risksOrNotes: { type: "array", items: { type: "string" } },
          citations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                citation: { type: "string" },
                excerpt: { type: "string" },
              },
              required: ["citation", "excerpt"],
            },
          },
        },
        required: ["title", "summary", "keyPoints", "sections", "risksOrNotes", "citations"],
      },
      timeoutMs: Math.min(AI_TIMEOUT_MS, 90000),
      maxAttempts: 1,
    };
    const result = await withModelGateway(data, {
      provider: "deepseek",
      model: DEEPSEEK_MODEL,
      label: "document_summary",
      reason: "document_summary",
      missionId,
      system: requestPayload.system,
      user: requestPayload.user,
      schema: requestPayload.schema,
    }, () => callDeepSeekJsonObject(requestPayload));
    return removeDocumentSummaryPlaceholders({
      ...fallback,
      ...result,
      keyPoints: normalizeList(result.keyPoints).slice(0, 12),
      sections: Array.isArray(result.sections) ? result.sections.slice(0, 8) : fallback.sections,
      risksOrNotes: normalizeList(result.risksOrNotes).slice(0, 8),
      citations: Array.isArray(result.citations) ? result.citations.slice(0, 12) : fallback.citations,
      provider: "deepseek",
    }, fallback);
  } catch (error) {
    return {
      ...fallback,
      risksOrNotes: [...fallback.risksOrNotes, `妯″瀷鎬荤粨澶辫触锛屽凡浣跨敤鏈湴鎶藉彇寮忔憳瑕侊細${error.message}`].slice(0, 8),
    };
  }
}

function repairSpacedLatinText(text = "") {
  return String(text || "")
    .replace(/\b(?:[A-Za-z]\s){2,}[A-Za-z]\b/g, (match) => match.replace(/\s+/g, ""))
    .replace(/\b([A-Za-z])\s+-\s+([A-Za-z])\b/g, "$1-$2")
    .replace(/\s+([.,;:!?"])/g, "$1");
}

function removeDocumentSummaryPlaceholders(summary = {}, fallback = {}) {
  const placeholderPattern = /鍦ㄦ鎻掑叆|placeholder|todo|寰呭～鍐檤濉厖涓昏绔犺妭|\[.*?鎬荤粨.*?姝ｆ枃.*?\]/i;
  const cleaned = { ...summary };
  if (placeholderPattern.test(cleaned.summary || "")) cleaned.summary = fallback.summary || "";
  cleaned.keyPoints = normalizeList(cleaned.keyPoints).filter((item) => !placeholderPattern.test(item));
  cleaned.sections = Array.isArray(cleaned.sections)
    ? cleaned.sections
      .map((section) => ({
        heading: section.heading || "",
        bullets: normalizeList(section.bullets).filter((item) => !placeholderPattern.test(item)),
      }))
      .filter((section) => section.heading || section.bullets.length)
    : [];
  if (!cleaned.keyPoints.length) cleaned.keyPoints = fallback.keyPoints || [];
  if (!cleaned.sections.length) cleaned.sections = fallback.sections || [];
  return cleaned;
}

function documentSummaryToMarkdown(summary = {}, sources = []) {
  const lines = [];
  lines.push(`# ${summary.title || "Document summary"}`);
  lines.push("");
  lines.push(`> ${summary.summary || ""}`);
  lines.push("");
  lines.push("## Read Documents");
  sources.forEach((source) => {
    const pageText = source.pageCount ? `, ${source.pageCount} pages` : "";
    lines.push(`- ${source.name}: ${source.status}, ${source.textLength} chars, ${source.chunkCount} chunks${pageText}`);
  });
  lines.push("");
  if (summary.keyPoints?.length) {
    lines.push("## Key Points");
    summary.keyPoints.forEach((item) => lines.push(`- ${item}`));
    lines.push("");
  }
  for (const section of summary.sections || []) {
    lines.push(`## ${section.heading || "鍒嗘瀽"}`);
    (section.bullets || []).forEach((item) => lines.push(`- ${item}`));
    lines.push("");
  }
  if (summary.risksOrNotes?.length) {
    lines.push("## 娉ㄦ剰浜嬮」");
    summary.risksOrNotes.forEach((item) => lines.push(`- ${item}`));
    lines.push("");
  }
  if (summary.citations?.length) {
    lines.push("## 寮曠敤鐗囨");
    summary.citations.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.citation}`);
      lines.push(`   ${item.excerpt || ""}`);
    });
    lines.push("");
  }
  return `${lines.join("\n").trim()}\n`;
}

function markdownToPdfLines(markdown = "") {
  return String(markdown || "")
    .split(/\r?\n/)
    .map((line) => repairSpacedLatinText(line.replace(/^#{1,6}\s*/, "").replace(/^>\s*/, "").replace(/^[-*]\s*/, "- ").trim()))
    .filter(Boolean)
    .slice(0, 240);
}

function missionNeedsDocumentUnderstanding(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  const prompt = [
    getActiveMissionPrompt(mission),
    mission.title,
    mission.goal,
    plan?.missionTitle,
    plan?.missionType,
    plan?.understanding,
    ...(plan?.tasks || []).flatMap((task) => [task.goal, task.expectedOutput, ...(task.acceptanceCriteria || [])]),
    ...(plan?.deliverables || []).flatMap((item) => [item.type, item.title, item.ownerVisibleResult, item.sourceType]),
  ].filter(Boolean).join("\n").toLowerCase();
  if (!mission.attachments?.length) return false;
  const hasImageAttachment = (mission.attachments || []).some((item) => detectDocumentKind(item.name || item.path, item.type) === "image");
  if (hasImageAttachment && /鍥剧墖|鍥句腑|鎴浘|鐓х墖|璇嗗埆|缈昏瘧|ocr|image|picture|photo|screenshot|vision|banana|what is this|visible text/.test(prompt)) return true;
  if (/document_understanding|docreader|document_intelligence|file_review|document_review|uploaded_document/.test(prompt)) return true;
  const hasChineseReadIntent = /[\u603b\u7ed3\u9605\u8bfb\u63d0\u53d6\u5206\u6790\u5ba1\u9605\u95ee\u7b54]/.test(prompt);
  const hasChineseDocumentTarget = /[\u6587\u6863\u6587\u4ef6\u9644\u4ef6\u7b80\u5386\u5408\u540c\u62a5\u544a\u8868\u683c]/.test(prompt);
  if (hasChineseReadIntent && hasChineseDocumentTarget) return true;
  return /鎬荤粨|璇诲彇|璇讳竴涓媩鎻愬彇|鍒嗘瀽|瀹￠槄|闂瓟|鍥炵瓟|鍐呭|鏉℃|鍚堝悓|绠€鍘唡resume|summary|summar|read|extract|analy|review|qa|question/.test(prompt);
}

async function ensureMissionDocumentSources(data = {}, mission = {}, options = {}) {
  const attachments = (mission.attachments || []).map(normalizeAttachment);
  const results = [];
  for (const attachment of attachments) {
    let source = documentSourcesForAttachments(data, [attachment])[0];
    if (!source || source.status === "failed" || ((source.status === "needs_ocr" || source.status === "needs_vision") && options.allowVision)) {
      source = await indexAttachmentAsDocumentSource(data, attachment, options);
    }
    results.push(normalizeDocumentSource(source));
  }
  return results;
}

async function generateDocumentIntelligenceFiles(mission, data) {
  const outputDir = ensureMissionCodexWorkdir(mission);
  const profile = normalizeProfile(data.profile || {});
  const activeFollowUp = getActiveFollowUp(mission);
  const followUpSuffix = activeFollowUp?.id ? `-${safeFileSlug(activeFollowUp.id)}` : "";
  const sources = await ensureMissionDocumentSources(data, mission, { origin: "upload", allowVision: true });
  const parsedSources = sources.filter((source) => source.status === "parsed" && source.textLength > 0);
  if (!parsedSources.length) {
    const detail = sources.map((source) => `${source.name}: ${source.status}${source.error ? ` (${source.error})` : ""}`).join("; ");
    const error = new Error(`DocReader did not extract readable text. ${detail || "No uploaded document source."}`);
    error.statusCode = 422;
    error.code = "DOCUMENT_TEXT_EXTRACTION_FAILED";
    throw error;
  }
  const query = getActiveMissionPrompt(mission);
  const retrieved = retrieveDocumentChunks(data, query, {
    attachmentIds: parsedSources.map((source) => source.attachmentId),
    limit: 10,
  });
  const summary = await summarizeDocumentWithModel({ prompt: query, sources: parsedSources, retrieved, data, missionId: mission.id });
  const documentTitle = compactDocumentTitle(summary.title || getDocumentDeliveryTitle(mission), "鏂囨。鎬荤粨");
  const slug = safeFileSlug(documentTitle || mission.id);
  const markdownFileName = `${slug}${followUpSuffix}.md`;
  const pdfFileName = `${slug}${followUpSuffix}.pdf`;
  const manifestFileName = `document-intelligence${followUpSuffix}.json`;
  const markdownPath = path.join(outputDir, markdownFileName);
  const pdfPath = path.join(outputDir, pdfFileName);
  const manifestPath = path.join(outputDir, manifestFileName);
  const markdown = documentSummaryToMarkdown(summary, parsedSources);
  fs.writeFileSync(markdownPath, markdown, "utf8");
  createSimplePdfV2(pdfPath, {
    title: documentTitle,
    lines: markdownToPdfLines(markdown),
    watermark: profile.watermark?.enabled ? profile.watermark.text : "",
  });
  const expectedFormats = resolveExpectedDocumentFormatsForArtifact(mission, {
    documentKind: "document_intelligence",
    markdownPath,
    pdfPath,
  });
  const primaryFormat = choosePrimaryDocumentFormat(mission, {
    documentKind: "document_intelligence",
    markdownPath,
    pdfPath,
  });
  const manifest = {
    missionId: mission.id,
    documentKind: "document_intelligence",
    documentTitle,
    prompt: query,
    expectedFormats,
    primaryFormat,
    sources: parsedSources.map(compactDocumentSourceForMemory),
    retrieved: retrieved.map((item) => ({
      sourceId: item.source.id,
      sourceName: item.source.name,
      citation: item.chunk.citation,
      pageStart: item.chunk.pageStart,
      pageEnd: item.chunk.pageEnd,
      traceability: item.chunk.traceability,
      blockIds: item.chunk.blockIds || [],
      tableIds: item.chunk.tableIds || [],
      channels: item.channels || [],
      score: item.score,
      excerpt: item.chunk.text.slice(0, 300),
    })),
    summary,
    markdownPath,
    pdfPath,
    recipients: resolveDocumentRecipients(mission),
    watermark: profile.watermark?.enabled ? profile.watermark.text : "",
    generatedAt: now(),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return {
    outputDir,
    documentKind: "document_intelligence",
    pdfPath,
    pdfFileName,
    pdfUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(pdfFileName)}`,
    markdownPath,
    markdownFileName,
    markdownUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(markdownFileName)}`,
    manifestPath,
    manifestFileName,
    manifestUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(manifestFileName)}`,
    documentTitle,
    recipients: manifest.recipients,
    watermark: manifest.watermark,
    sources: manifest.sources,
    retrieved: manifest.retrieved,
    summary,
    expectedFormats,
    primaryFormat,
    fileSize: fs.statSync(pdfPath).size,
    markdownSize: fs.statSync(markdownPath).size,
    generatedAt: manifest.generatedAt,
  };
}

function resolveCommandAttachments(data = {}, attachments = []) {
  const ids = new Set((attachments || []).map((item) => String(item?.id || item || "")).filter(Boolean));
  if (!ids.size) return [];
  return (data.attachments || [])
    .map(normalizeAttachment)
    .filter((item) => ids.has(item.id));
}

function storeUploadedAttachment(data = {}, body = {}) {
  const dataUrl = String(body.dataUrl || "");
  const base64 = dataUrl.includes(",") ? dataUrl.split(",").pop() : String(body.contentBase64 || "");
  if (!base64) {
    const error = new Error("闄勪欢鍐呭涓虹┖");
    error.statusCode = 400;
    throw error;
  }
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > 8 * 1024 * 1024) {
    const error = new Error("鍗曚釜闄勪欢涓嶈兘瓒呰繃 8MB");
    error.statusCode = 413;
    throw error;
  }
  return storeAttachmentBuffer(data, {
    buffer,
    name: body.name || "upload.bin",
    type: body.type || "application/octet-stream",
    origin: "upload",
    source: "user_upload",
  });
}

function storeAttachmentBuffer(data = {}, { buffer, name = "upload.bin", type = "application/octet-stream", origin = "upload", source = "", sourceMessageId = "", inboxItemId = "" } = {}) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer || "");
  if (!buffer.length) {
    const error = new Error("Attachment content is empty");
    error.statusCode = 400;
    throw error;
  }
  if (buffer.length > 16 * 1024 * 1024) {
    const error = new Error("Attachment cannot exceed 16MB");
    error.statusCode = 413;
    throw error;
  }
  ensureDataFile();
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const fileName = sanitizeUploadName(name || "upload.bin");
  const attachmentId = id("file");
  const storedName = `${attachmentId}-${fileName}`;
  const filePath = path.join(UPLOAD_DIR, storedName);
  fs.writeFileSync(filePath, buffer);
  const attachment = normalizeAttachment({
    id: attachmentId,
    name: name || fileName,
    type,
    size: buffer.length,
    path: filePath,
    url: `/uploads/${encodeURIComponent(storedName)}`,
    summary: extractAttachmentPreview(buffer, type, name || fileName),
    origin,
    source,
    sourceMessageId,
    inboxItemId,
    createdAt: now(),
  });
  data.attachments = [attachment, ...(data.attachments || []).map(normalizeAttachment)].slice(0, 120);
  return attachment;
}

function connectDouyinDataSource(data, body = {}) {
  const existing = (data.dataSources || []).find((item) => item.type === "douyin");
  const base = normalizeDataSource({
    ...(existing || {}),
    id: existing?.id || id("source"),
    type: "douyin",
    name: body.name || existing?.name || "鎶栭煶鍟嗘埛鍚庡彴",
    status: "connected",
    mode: body.mode || existing?.mode || "csv_import",
    shopId: body.shopId || existing?.shopId || "",
    accountId: body.accountId || existing?.accountId || "",
    accountName: body.accountName || existing?.accountName || body.name || "鎶栭煶鍟嗘埛璐﹀彿",
    accessToken: body.accessToken && body.accessToken !== "<configured>" ? body.accessToken : existing?.accessToken || "",
    refreshToken: body.refreshToken && body.refreshToken !== "<configured>" ? body.refreshToken : existing?.refreshToken || "",
    scopes: body.scopes || existing?.scopes || ["orders", "comments", "refunds", "leads", "messages"],
    lastSyncAt: existing?.lastSyncAt || "",
    signals: existing?.signals?.length ? existing.signals : [],
    records: existing?.records || [],
    updatedAt: now(),
  });
  return upsertDataSource(data, base);
}

function connectTableDataSource(data, body = {}) {
  const existing = (data.dataSources || []).find((item) => item.type === "table");
  const base = normalizeDataSource({
    ...(existing || {}),
    id: existing?.id || id("source"),
    type: "table",
    name: body.name || existing?.name || "Excel / CSV business table",
    status: "connected",
    mode: body.mode || existing?.mode || "csv_import",
    accountName: body.accountName || existing?.accountName || body.name || "Business table",
    scopes: body.scopes || existing?.scopes || ["orders", "customers", "prices", "inventory"],
    records: existing?.records || [],
    signals: existing?.signals || [],
    updatedAt: now(),
  });
  return upsertDataSource(data, base);
}

function connectWebhookDataSource(data, body = {}) {
  const existing = (data.dataSources || []).find((item) => item.type === "webhook");
  const sourceId = existing?.id || id("source");
  const base = normalizeDataSource({
    ...(existing || {}),
    id: sourceId,
    type: "webhook",
    name: body.name || existing?.name || "Generic webhook events",
    status: "connected",
    mode: body.mode || existing?.mode || "incoming_webhook",
    provider: body.provider || existing?.provider || "generic",
    description: body.description || existing?.description || "Receive events from CRM, forms, order systems, or internal tools.",
    webhookPath: existing?.webhookPath || `/api/webhooks/${sourceId}/events`,
    secret: body.secret && body.secret !== "<configured>" ? body.secret : existing?.secret || "",
    scopes: body.scopes || existing?.scopes || ["events", "signals"],
    records: existing?.records || [],
    signals: existing?.signals || [],
    updatedAt: now(),
  });
  return upsertDataSource(data, base);
}

function appendWebhookDataSourceSignal(data, sourceId, payload = {}) {
  const index = (data.dataSources || []).findIndex((item) => item.id === sourceId);
  if (index === -1) {
    const error = new Error("Data source not found");
    error.statusCode = 404;
    throw error;
  }
  const source = normalizeDataSource(data.dataSources[index]);
  if (source.type !== "webhook") {
    const error = new Error("Data source is not a webhook source");
    error.statusCode = 400;
    throw error;
  }
  const signal = webhookSignalFromPayload(payload, source);
  source.records = [payload, ...(source.records || [])].slice(0, 500);
  source.signals = [signal, ...(source.signals || [])].slice(0, 500);
  source.status = "connected";
  source.lastPayloadAt = now();
  source.lastSyncAt = source.lastPayloadAt;
  source.updatedAt = source.lastPayloadAt;
  data.dataSources[index] = source;
  return { dataSource: source, signal };
}

function importDataSourceSignals(data, sourceId, body = {}) {
  const index = (data.dataSources || []).findIndex((item) => item.id === sourceId);
  if (index === -1) {
    const error = new Error("Data source not found");
    error.statusCode = 404;
    throw error;
  }
  const source = normalizeDataSource(data.dataSources[index]);
  const rows = Array.isArray(body.rows) ? body.rows : parseCsvText(body.csvText || body.text || "");
  if (!rows.length) {
    const error = new Error("娌℃湁鍙鍏ョ殑鏁版嵁銆傝绮樿创 CSV锛岀涓€琛岄渶瑕佹槸琛ㄥご銆?");
    error.statusCode = 400;
    throw error;
  }
  const imported = rows.map((row) => source.type === "douyin"
    ? douyinSignalFromRow(row, source)
    : genericSignalFromRow(row, source));
  source.records = [...rows, ...(source.records || [])].slice(0, 500);
  source.signals = [...imported, ...(source.signals || [])].slice(0, 500);
  source.status = "connected";
  source.lastSyncAt = now();
  source.importedAt = source.lastSyncAt;
  source.updatedAt = now();
  data.dataSources[index] = source;
  return { dataSource: source, imported };
}

function syncDataSource(data, sourceId) {
  const index = (data.dataSources || []).findIndex((item) => item.id === sourceId);
  if (index === -1) {
    const error = new Error("Data source not found");
    error.statusCode = 404;
    throw error;
  }
  const source = normalizeDataSource(data.dataSources[index]);
  const startedAt = now();
  const toolRun = normalizeToolRun({
    id: id("tool"),
    tool: `sync_${source.type}`,
    status: "running",
    input: { sourceId: source.id, type: source.type, mode: source.mode },
    logs: [{ at: startedAt, level: "info", message: `Start syncing ${source.type} data source.` }],
    createdAt: startedAt,
    updatedAt: startedAt,
  });
  try {
    if (source.type === "douyin" && source.mode === "official_api" && !source.accessToken) {
      source.status = "blocked";
      source.lastError = "缂哄皯鎶栭煶寮€鏀惧钩鍙?accessToken銆傚綋鍓嶅彲鍏堜娇鐢?CSV 瀵煎叆妯″紡銆?";
      throw new Error(source.lastError);
    }
    source.status = "connected";
    source.lastSyncAt = now();
    source.updatedAt = source.lastSyncAt;
    source.lastError = "";
    toolRun.status = "completed";
    toolRun.output = { signalCount: source.signals.length, lastSyncAt: source.lastSyncAt };
    toolRun.logs.push({ at: source.lastSyncAt, level: "info", message: `Synced ${source.signals.length} signal(s).` });
  } catch (error) {
    toolRun.status = "blocked";
    toolRun.error = error.message;
    toolRun.output = { signalCount: source.signals.length, missing: source.type === "douyin" ? ["douyin accessToken"] : [] };
    toolRun.logs.push({ at: now(), level: "warn", message: error.message });
  }
  data.dataSources[index] = source;
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(toolRun);
  return { dataSource: source, toolRun };
}

function normalizeInboxItem(item = {}) {
  return {
    id: String(item.id || id("inbox")),
    externalId: String(item.externalId || ""),
    source: String(item.source || "email"),
    from: String(item.from || ""),
    subject: String(item.subject || ""),
    body: String(item.body || ""),
    summary: String(item.summary || ""),
    category: String(item.category || "unclassified"),
    priority: String(item.priority || "normal"),
    confidence: Number(item.confidence || 0),
    suggestedAction: String(item.suggestedAction || ""),
    ceoReply: String(item.ceoReply || ""),
    missionPlan: item.missionPlan || null,
    verification: item.verification || null,
    attachments: Array.isArray(item.attachments) ? item.attachments.map(compactAttachmentForMemory).slice(0, 12) : [],
    documentSourceIds: Array.isArray(item.documentSourceIds) ? item.documentSourceIds.map(String).filter(Boolean).slice(0, 12) : [],
    status: String(item.status || "new"),
    linkedMissionId: String(item.linkedMissionId || ""),
    createdAt: item.createdAt || now(),
    updatedAt: item.updatedAt || item.createdAt || now(),
  };
}

function normalizeWatchMission(item = {}) {
  return {
    id: String(item.id || id("watch")),
    title: String(item.title || "Untitled watch mission").trim(),
    goal: String(item.goal || "").trim(),
    sourceType: String(item.sourceType || "inbox").trim(),
    sourceNotes: String(item.sourceNotes || "").trim(),
    watchRule: String(item.watchRule || "").trim(),
    outputLimit: Math.max(1, Math.min(10, Number(item.outputLimit || 5))),
    cadence: {
      value: Math.max(1, Number(item.cadence?.value || item.cadenceValue || 1)),
      unit: String(item.cadence?.unit || item.cadenceUnit || "days"),
      timeOfDay: String(item.cadence?.timeOfDay || item.timeOfDay || "08:00"),
    },
    delivery: {
      channel: String(item.delivery?.channel || item.deliveryChannel || "workspace"),
      recipient: String(item.delivery?.recipient || item.recipient || "").trim(),
    },
    boundary: String(item.boundary || "Watch one concrete thing, output at most 5 items, avoid generic summaries.").trim(),
    status: String(item.status || "active"),
    linkedMissionId: String(item.linkedMissionId || item.missionId || ""),
    lastRunAt: item.lastRunAt || "",
    lastReportId: String(item.lastReportId || ""),
    createdAt: item.createdAt || now(),
    updatedAt: item.updatedAt || item.createdAt || now(),
  };
}

function normalizeWatchRun(item = {}) {
  return {
    id: String(item.id || id("watchrun")),
    watchMissionId: String(item.watchMissionId || ""),
    status: String(item.status || "queued"),
    startedAt: item.startedAt || now(),
    endedAt: item.endedAt || "",
    scannedCount: Number(item.scannedCount || 0),
    outputCount: Number(item.outputCount || 0),
    report: item.report || null,
    logs: Array.isArray(item.logs) ? item.logs : [],
    error: item.error ? String(item.error) : "",
  };
}

function deploymentConfigStatus(profile) {
  const deployment = normalizeProfile(profile).deployment;
  const missing = [];
  if (!deployment.host) missing.push("server host");
  if (!deployment.username) missing.push("ssh user");
  if (!deployment.remotePath) missing.push("remote path");
  if (!deployment.domain) missing.push("domain");
  return {
    ready: missing.length === 0,
    missing,
  };
}

function createToolRun(data, tool, input, status = "queued", output = {}, error = "") {
  if (!Array.isArray(data.toolRuns)) data.toolRuns = [];
  const run = normalizeToolRun({
    tool,
    status,
    input,
    output,
    error,
    missionId: input?.missionId || "",
    logs: [],
  });
  data.toolRuns.unshift(run);
  return run;
}

function extractEmailRecipients(text) {
  return [...new Set(String(text || "").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])];
}

function flattenEmailRecipientValues(value) {
  if (Array.isArray(value)) return value.flatMap((item) => flattenEmailRecipientValues(item));
  if (value && typeof value === "object") return Object.values(value).flatMap((item) => flattenEmailRecipientValues(item));
  return [value];
}

function normalizeEmailRecipients(value) {
  return [...new Set(flattenEmailRecipientValues(value).flatMap((item) => extractEmailRecipients(item)))];
}

function isDocumentDeliveryMission(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  if (missionPlanHasStructuredDeliverables(plan)) {
    return missionPlanHasDocumentDeliverable(plan);
  }
  return Boolean(
    mission.codeArtifact?.document ||
    mission.csArtifact?.emailDelivery
  );
}

function missionRequiresDocumentArtifact(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  if (missionPlanHasStructuredDeliverables(plan) && missionPlanHasDocumentDeliverable(plan)) return true;
  return isDocumentDeliveryMission(mission);
}

function missionRequiresWatchArtifact(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  if (missionPlanHasStructuredDeliverables(plan)) return isWatchMissionPlan(plan);
  return isWatchMission(mission);
}

function missionRequiresGraphicArtifact(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  return missionPlanHasStructuredDeliverables(plan) && missionPlanHasGraphicDeliverable(plan);
}

function missionRequiresAppArtifact(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  return missionPlanHasStructuredDeliverables(plan) && missionPlanHasAppDeliverable(plan);
}

function getActiveMissionPrompt(mission = {}) {
  return mission.followUps?.[0]?.prompt || mission.founderInput || mission.goal || mission.title || "";
}

function getActiveFollowUp(mission = {}) {
  return Array.isArray(mission.followUps) && mission.followUps[0] ? mission.followUps[0] : null;
}

function shouldReuseRecipientContext(text) {
  const value = String(text || "");
  return (
    /鍒氬垰|鍒氭墠|涓婃|涔嬪墠|鍓嶉潰|鍚屼竴|鍚屼釜|杩欎釜閭|閭ｄ釜閭|璇ラ偖绠眧鍘熼偖绠眧鍒氬垰鐨勯偖绠眧鍒氭墠鐨勯偖绠眧缁х画鍙憒鍐嶅彂/i.test(value) &&
    /閭|閭欢|email|mail|鍙憒鍙戦€亅鏀朵欢/i.test(value)
  );
}

function getMissionRecipientContext(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  const values = [
    plan?.contextUsed?.recipients,
    ...(Array.isArray(plan?.deliverables) ? plan.deliverables.map((item) => item?.recipient) : []),
    mission.codeArtifact?.document?.recipients,
    mission.csArtifact?.emailDelivery?.recipients,
    mission.toolArtifact?.output?.recipients,
    mission.founderInput,
    mission.goal,
    mission.title,
    mission.background,
    mission.acceptanceCriteria,
  ];
  (mission.followUps || []).forEach((item) => values.push(item.prompt));
  return normalizeEmailRecipients(values);
}

function resolveDocumentRecipients(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  const plannedRecipients = normalizeEmailRecipients([
    plan?.contextUsed?.recipients,
    ...(Array.isArray(plan?.deliverables) ? plan.deliverables.map((item) => item?.recipient) : []),
  ]);
  if (plannedRecipients.length) return plannedRecipients;
  const prompt = getActiveMissionPrompt(mission);
  const direct = extractEmailRecipients(prompt);
  if (direct.length) return direct;
  return shouldReuseRecipientContext(prompt) ? getMissionRecipientContext(mission) : [];
}

function repairDocumentManifestRecipients(document = {}, recipients = []) {
  const normalizedRecipients = normalizeEmailRecipients(recipients);
  if (!normalizedRecipients.length || !document.manifestPath || !fs.existsSync(document.manifestPath)) return;
  try {
    const manifest = JSON.parse(fs.readFileSync(document.manifestPath, "utf8"));
    if (normalizeEmailRecipients(manifest.recipients).length) return;
    manifest.recipients = normalizedRecipients;
    fs.writeFileSync(document.manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  } catch {
    // Keep normalization read-safe if an old manifest is malformed.
  }
}

function repairDocumentRecipientContext(mission = {}) {
  const recipients = resolveDocumentRecipients(mission);
  if (!recipients.length) return mission;
  const document = mission.codeArtifact?.document;
  if (document && !normalizeEmailRecipients(document.recipients).length) {
    document.recipients = recipients;
    repairDocumentManifestRecipients(document, recipients);
  }
  const emailDelivery = mission.csArtifact?.emailDelivery;
  if (emailDelivery && !normalizeEmailRecipients(emailDelivery.recipients).length) {
    emailDelivery.recipients = recipients;
  }
  if (emailDelivery && normalizeEmailRecipients(emailDelivery.recipients).length) {
    emailDelivery.missing = normalizeList(emailDelivery.missing).filter((item) => !/recipient email|recipient/i.test(item));
    if (emailDelivery.status === "blocked" && emailDelivery.missing.length === 0 && emailDelivery.attachment) {
      emailDelivery.status = "ready_to_retry";
      emailDelivery.error = "";
      if (mission.csArtifact) {
        mission.csArtifact.summary = "CS Agent 宸茶ˉ榻愭敹浠朵汉涓婁笅鏂囥€傛棫鍙戦€佷换鍔℃病鏈夎嚜鍔ㄩ噸鍙戯紝闇€瑕侀噸鏂版墽琛?CS Agent 鎵嶄細鐪熸鍙戦€侀偖浠躲€?";
      }
    }
  }
  if (Array.isArray(mission.csArtifact?.feedbackSignals)) {
    mission.csArtifact.feedbackSignals = mission.csArtifact.feedbackSignals.map((signal) => {
      if (String(signal.label || "").toLowerCase() !== "email") return signal;
      return {
        ...signal,
        value: emailDelivery?.status || signal.value,
        detail: normalizeEmailRecipients(signal.detail).length ? signal.detail : recipients.join(", "),
      };
    });
  }
  return mission;
}

function safeFileSlug(text) {
  return String(text || "document")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "document";
}

function compactDocumentTitle(text, fallback = "Workflow delivery document") {
  const cleaned = String(text || "")
    .replace(/[|\\/_-]+/g, " ")
    .replace(/[,.!?;:"'()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > 24 ? `${cleaned.slice(0, 24)}...` : cleaned;
}

function pdfHexText(text) {
  return Buffer.from(String(text || ""), "utf16le").swap16().toString("hex").toUpperCase();
}

function wrapPdfLine(line, maxChars = 34) {
  const text = String(line || "").trim();
  if (!text) return [];
  const chunks = [];
  let cursor = 0;
  while (cursor < text.length) {
    let next = Math.min(cursor + maxChars, text.length);
    if (text.length - next <= 2) next = text.length;
    chunks.push(`${cursor === 0 ? "" : "  "}${text.slice(cursor, next)}`);
    cursor = next;
  }
  return chunks;
}

function createSimplePdf(filePath, { title, lines, watermark }) {
  const safeLines = normalizeList(lines)
    .flatMap((line) => wrapPdfLine(line))
    .slice(0, 27);
  const contentParts = [];
  contentParts.push("q\n/GS1 gs\n0.70 0.70 0.70 rg\n0.707 0.707 -0.707 0.707 145 310 cm\nBT\n/F1 54 Tf\n0 0 Td\n");
  contentParts.push(`<${pdfHexText(watermark || "")}> Tj\nET\nQ\n`);
  contentParts.push("BT\n/F1 20 Tf\n72 760 Td\n0 0 0 rg\n");
  contentParts.push(`<${pdfHexText(title || "Workflow 浠嬬粛")}> Tj\n`);
  contentParts.push("/F1 11 Tf\n0 -32 Td\n");
  for (const line of safeLines) {
    contentParts.push(`<${pdfHexText(line)}> Tj\n0 -20 Td\n`);
  }
  contentParts.push("ET\n");
  const stream = contentParts.join("");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> /ExtGState << /GS1 7 0 R >> >> /Contents 8 0 R >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 6 0 R >>",
    "<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -120 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>",
    "<< /Type /ExtGState /ca 0.16 /CA 0.16 >>",
    `<< /Length ${Buffer.byteLength(stream, "binary")} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "binary"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "binary");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  fs.writeFileSync(filePath, pdf, "binary");
}

function createSimplePdfV2(filePath, { title, lines, watermark }) {
  const safeLines = normalizeList(lines)
    .flatMap((line) => wrapPdfLine(repairSpacedLatinText(line), 36));
  const linesPerPage = 30;
  const pages = [];
  for (let cursor = 0; cursor < Math.max(safeLines.length, 1); cursor += linesPerPage) {
    pages.push(safeLines.slice(cursor, cursor + linesPerPage));
  }
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [4 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 5 0 R >>",
    "<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -120 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>",
    "<< /Type /ExtGState /ca 0.16 /CA 0.16 >>",
  ];
  const pageObjectIds = [];
  for (const pageLines of pages) {
    const contentParts = [];
    contentParts.push("q\n/GS1 gs\n0.70 0.70 0.70 rg\n0.707 0.707 -0.707 0.707 145 310 cm\nBT\n/F1 54 Tf\n0 0 Td\n");
    contentParts.push(`<${pdfHexText(repairSpacedLatinText(watermark || ""))}> Tj\nET\nQ\n`);
    contentParts.push("BT\n/F1 20 Tf\n72 760 Td\n0 0 0 rg\n");
    contentParts.push(`<${pdfHexText(repairSpacedLatinText(title || "Workflow 浠嬬粛"))}> Tj\n`);
    contentParts.push("/F1 11 Tf\n0 -32 Td\n");
    for (const line of pageLines) {
      contentParts.push(`<${pdfHexText(line)}> Tj\n0 -20 Td\n`);
    }
    contentParts.push("ET\n");
    const stream = contentParts.join("");
    const pageObjectId = objects.length + 1;
    const contentObjectId = objects.length + 2;
    pageObjectIds.push(pageObjectId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> /ExtGState << /GS1 6 0 R >> >> /Contents ${contentObjectId} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream, "binary")} >>\nstream\n${stream}endstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageObjectIds.map((item) => `${item} 0 R`).join(" ")}] /Count ${pageObjectIds.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "binary"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "binary");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  fs.writeFileSync(filePath, pdf, "binary");
}

function latestPdfAttachment(mission = {}) {
  return (mission.attachments || [])
    .map(normalizeAttachment)
    .find((item) => {
      const ext = path.extname(item.name || item.path || "").toLowerCase();
      return item.path && fs.existsSync(item.path) && (item.type.includes("pdf") || ext === ".pdf");
    }) || null;
}

function missionNeedsUploadedPdfMutation(mission = {}) {
  const sourcePdf = latestPdfAttachment(mission);
  if (!sourcePdf) return false;
  const plan = getMissionPlanForExecution(mission);
  const missionType = String(plan?.missionType || "").toLowerCase();
  if (["document_modification", "pdf_modification", "file_modification"].includes(missionType)) return true;
  const planUsesUploadedSource = [
    ...(plan?.inputs || []).map((input) => input?.source),
    ...(plan?.deliverables || []).map((item) => item?.sourceType),
  ].some((value) => String(value || "").toLowerCase() === "uploaded");
  if (planUsesUploadedSource) {
    const structuredText = [
      ...(plan?.tasks || []).flatMap((task) => [task.goal, task.expectedOutput, ...(task.acceptanceCriteria || [])]),
      ...(plan?.deliverables || []).flatMap((item) => [item.title, item.ownerVisibleResult]),
    ].filter(Boolean).join("\n").toLowerCase();
    if (/sign|signature|stamp|watermark|modify|append|pdf/.test(structuredText)) return true;
  }
  const prompt = [
    getActiveMissionPrompt(mission),
    mission.title,
    mission.goal,
    plan?.missionTitle,
    plan?.missionType,
    plan?.understanding,
    plan?.ceoReply,
    ...(plan?.tasks || []).flatMap((task) => [task.goal, task.expectedOutput, ...(task.acceptanceCriteria || [])]),
    ...(plan?.deliverables || []).flatMap((item) => [item.title, item.ownerVisibleResult, item.sourceType]),
  ].filter(Boolean).join("\n").toLowerCase();
  return /绛惧悕|鐢靛瓙绛緗绛惧瓧|鐩栫珷|姘村嵃|淇敼|澶勭悊|闄勪笂|sign|signature|stamp|watermark|uploaded/.test(prompt);
}

function readPdfObject(pdfText, objectNumber) {
  const pattern = new RegExp(`\\n?"${objectNumber}\\s+\\d+\\s+obj\\s*([\\s\\S]*?")\\s*endobj`, "m");
  const match = pdfText.match(pattern);
  return match ? match[1].trim() : "";
}

function getPdfMaxObjectNumber(pdfText) {
  let max = 0;
  const pattern = /(?:^|\n)(\d+)\s+\d+\s+obj\b/g;
  let match;
  while ((match = pattern.exec(pdfText))) max = Math.max(max, Number(match[1]));
  return max;
}

function appendSignaturePageToPdf(sourcePath, outputPath, { signerName = "", watermark = "", sourceName = "" } = {}) {
  const sourceBuffer = fs.readFileSync(sourcePath);
  const sourceText = sourceBuffer.toString("binary");
  const startMatches = [...sourceText.matchAll(/startxref\s+(\d+)\s+%%EOF/g)];
  const previousXref = startMatches.length ? Number(startMatches[startMatches.length - 1][1]) : sourceBuffer.length;
  const trailerSlice = previousXref < sourceText.length ? sourceText.slice(previousXref) : sourceText.slice(Math.max(0, sourceText.length - 4096));
  const trailer = trailerSlice.match(/trailer\s*<<([\s\S]*?")>>/);
  const rootMatch = (trailer?.[1] || sourceText).match(/\/Root\s+(\d+)\s+(\d+)\s+R/);
  if (!rootMatch) throw new Error("鏃犳硶璇诲彇涓婁紶 PDF 鐨?Root 瀵硅薄锛屼笉鑳藉畨鍏ㄦ坊鍔犵鍚嶃€?");
  const rootObject = Number(rootMatch[1]);
  const rootGeneration = Number(rootMatch[2] || 0);
  const sizeMatch = (trailer?.[1] || sourceText).match(/\/Size\s+(\d+)/);
  const rootBody = readPdfObject(sourceText, rootObject);
  const pagesMatch = rootBody.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
  if (!pagesMatch) throw new Error("鏃犳硶璇诲彇涓婁紶 PDF 鐨?Pages 瀵硅薄锛屼笉鑳藉畨鍏ㄦ坊鍔犵鍚嶃€?");
  const pagesObject = Number(pagesMatch[1]);
  const pagesBody = readPdfObject(sourceText, pagesObject);
  const kidsMatch = pagesBody.match(/\/Kids\s*\[([\s\S]*?")\]/);
  const countMatch = pagesBody.match(/\/Count\s+(\d+)/);
  if (!kidsMatch || !countMatch) throw new Error("涓婁紶 PDF 鐨勯〉闈㈡爲缁撴瀯涓嶆敮鎸佸綋鍓嶇鍚嶅鐞嗗櫒銆?");

  const maxObject = Math.max(getPdfMaxObjectNumber(sourceText), Number(sizeMatch?.[1] || 0) - 1);
  const pageObject = maxObject + 1;
  const fontObject = maxObject + 2;
  const cidFontObject = maxObject + 3;
  const descriptorObject = maxObject + 4;
  const contentObject = maxObject + 5;
  const updatedKids = `${kidsMatch[1].trim()} ${pageObject} 0 R`.trim();
  let updatedPagesBody = pagesBody
    .replace(/\/Kids\s*\[[\s\S]*?\]/, `/Kids [${updatedKids}]`)
    .replace(/\/Count\s+\d+/, `/Count ${Number(countMatch[1]) + 1}`);

  const signedAt = new Date().toLocaleString("zh-CN", { hour12: false });
  const signatureLines = [
    "鐢靛瓙绛惧悕纭椤?",
    `婧愭枃浠讹細${sourceName || path.basename(sourcePath)}`,
    `绛惧悕浜猴細${signerName || "鏈厤缃鍚嶄汉"}`,
    `绛剧讲鏃堕棿锛?{signedAt}`,
    "璇存槑锛氭湰鏂囦欢鍩轰簬涓婁紶 PDF 鐢熸垚锛屽師濮嬮〉闈繚鐣欏湪鍓嶏紝绛惧悕纭椤佃拷鍔犲湪鏂囨湯銆?",
  ];
  const contentParts = [];
  if (watermark) {
    contentParts.push("q\n/GS1 gs\n0.74 0.74 0.74 rg\n0.707 0.707 -0.707 0.707 150 300 cm\nBT\n/F1 54 Tf\n0 0 Td\n");
    contentParts.push(`<${pdfHexText(watermark)}> Tj\nET\nQ\n`);
  }
  contentParts.push("BT\n/F1 24 Tf\n72 740 Td\n0 0 0 rg\n");
  contentParts.push(`<${pdfHexText(signatureLines[0])}> Tj\n/F1 13 Tf\n0 -44 Td\n`);
  signatureLines.slice(1).forEach((line) => {
    wrapPdfLine(line, 32).forEach((chunk) => {
      contentParts.push(`<${pdfHexText(chunk)}> Tj\n0 -24 Td\n`);
    });
  });
  contentParts.push("/F1 18 Tf\n300 -60 Td\n");
  contentParts.push(`<${pdfHexText(signerName || watermark || "绛惧悕")}> Tj\n`);
  contentParts.push("ET\n0 0 0 RG\n1 w\n300 430 180 56 re\nS\n");
  contentParts.push("BT\n/F1 20 Tf\n345 452 Td\n");
  contentParts.push(`<${pdfHexText(signerName || watermark || "signature")}> Tj\nET\n`);
  const stream = contentParts.join("");

  const objects = [
    { number: pagesObject, body: updatedPagesBody },
    {
      number: pageObject,
      body: `<< /Type /Page /Parent ${pagesObject} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontObject} 0 R >> /ExtGState << /GS1 << /Type /ExtGState /ca 0.14 /CA 0.14 >> >> >> /Contents ${contentObject} 0 R >>`,
    },
    { number: fontObject, body: `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [${cidFontObject} 0 R] >>` },
    { number: cidFontObject, body: `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor ${descriptorObject} 0 R >>` },
    { number: descriptorObject, body: "<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -120 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>" },
    { number: contentObject, body: `<< /Length ${Buffer.byteLength(stream, "binary")} >>\nstream\n${stream}endstream` },
  ];

  let output = sourceText.endsWith("\n") ? sourceText : `${sourceText}\n`;
  const offsets = [];
  for (const object of objects) {
    offsets.push({ number: object.number, offset: Buffer.byteLength(output, "binary") });
    output += `${object.number} 0 obj\n${object.body}\nendobj\n`;
  }
  const xrefStart = Buffer.byteLength(output, "binary");
  const sortedOffsets = offsets.slice().sort((a, b) => a.number - b.number);
  output += "xref\n";
  let i = 0;
  while (i < sortedOffsets.length) {
    const group = [sortedOffsets[i]];
    i += 1;
    while (i < sortedOffsets.length && sortedOffsets[i].number === group[group.length - 1].number + 1) {
      group.push(sortedOffsets[i]);
      i += 1;
    }
    output += `${group[0].number} ${group.length}\n`;
    group.forEach((item) => {
      output += `${String(item.offset).padStart(10, "0")} 00000 n \n`;
    });
  }
  output += `trailer\n<< /Size ${contentObject + 1} /Root ${rootObject} ${rootGeneration} R /Prev ${previousXref} >>\nstartxref\n${xrefStart}\n%%EOF`;
  fs.writeFileSync(outputPath, output, "binary");
  return {
    sourceSize: sourceBuffer.length,
    pageAdded: true,
    signerName,
    signedAt,
  };
}

function generateUploadedPdfDocumentFiles(mission, data, sourceAttachment) {
  const profile = normalizeProfile(data.profile || {});
  const outputDir = ensureMissionCodexWorkdir(mission);
  const activeFollowUp = getActiveFollowUp(mission);
  const recipients = resolveDocumentRecipients(mission);
  const watermark = profile.watermark?.enabled ? profile.watermark.text : "";
  const signerName = profile.signature?.signerName || profile.ownerName || watermark || "";
  const followUpSuffix = activeFollowUp?.id ? `-${safeFileSlug(activeFollowUp.id)}` : "";
  const sourceBase = safeFileSlug(path.basename(sourceAttachment.name || sourceAttachment.path, path.extname(sourceAttachment.name || sourceAttachment.path)) || "uploaded-pdf");
  const pdfFileName = `${sourceBase}-signed${followUpSuffix}.pdf`;
  const manifestFileName = `document-delivery${followUpSuffix}.json`;
  const pdfPath = path.join(outputDir, pdfFileName);
  const manifestPath = path.join(outputDir, manifestFileName);
  const signature = appendSignaturePageToPdf(sourceAttachment.path, pdfPath, {
    signerName,
    watermark,
    sourceName: sourceAttachment.name || path.basename(sourceAttachment.path),
  });
  const documentTitle = getDocumentDeliveryTitle(mission);
  const manifest = {
    missionId: mission.id,
    title: mission.title,
    documentTitle,
    followUpId: activeFollowUp?.id || "",
    prompt: getActiveMissionPrompt(mission),
    pdfPath,
    expectedFormats: ["pdf"],
    primaryFormat: "pdf",
    recipients,
    watermark,
    sourceAttachmentId: sourceAttachment.id,
    sourcePdfPath: sourceAttachment.path,
    sourceFileName: sourceAttachment.name,
    signature: {
      applied: true,
      mode: "append_signature_page",
      signerName,
      sourceSize: signature.sourceSize,
      signedAt: signature.signedAt,
    },
    generatedAt: now(),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return {
    outputDir,
    pdfPath,
    manifestPath,
    pdfFileName,
    manifestFileName,
    documentTitle,
    pdfUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(pdfFileName)}`,
    manifestUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(manifestFileName)}`,
    expectedFormats: ["pdf"],
    primaryFormat: "pdf",
    recipients,
    watermark,
    sourceAttachmentId: sourceAttachment.id,
    sourcePdfPath: sourceAttachment.path,
    sourceFileName: sourceAttachment.name,
    signature: manifest.signature,
    fileSize: fs.statSync(pdfPath).size,
  };
}

function getMissionPlanDocumentDeliverable(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  if (!missionPlanHasStructuredDeliverables(plan)) return null;
  return (plan.deliverables || []).find((item) => {
    const family = missionPlanDeliverableFamilyFromType(item.type);
    if (family === "document") return true;
    const type = normalizeMissionPlanDeliverableType(item.type);
    const format = String(item.outputFormat || "").trim().toLowerCase();
    return ["markdown", "md", "docx", "doc", "pptx", "ppt", "xlsx", "xls"].includes(type)
      || ["markdown", "md", "docx", "doc", "pptx", "ppt", "xlsx", "xls"].includes(format);
  }) || null;
}

function buildMissionPlanDocumentLines(mission = {}, profile = {}) {
  const plan = getMissionPlanForExecution(mission);
  const deliverable = getMissionPlanDocumentDeliverable(mission) || {};
  const lines = [
    `CEO 鐞嗚В锛?{plan.understanding || mission.goal || getActiveMissionPrompt(mission)}`,
    plan.ceoReply ? `CEO 鍥炲锛?{plan.ceoReply}` : "",
    deliverable.ownerVisibleResult ? `鑰佹澘鍙缁撴灉锛?{deliverable.ownerVisibleResult}` : "",
    deliverable.channel ? `浜や粯娓犻亾锛?{deliverable.channel}` : "",
    deliverable.recipient ? `鏀朵欢浜猴細${deliverable.recipient}` : "",
    `鍘熷闇€姹傦細${getActiveMissionPrompt(mission)}`,
  ];
  if (Array.isArray(plan.inputs) && plan.inputs.length) {
    lines.push("杈撳叆鏉ユ簮锛?");
    plan.inputs.slice(0, 6).forEach((input) => {
      lines.push(`- ${input.name || "杈撳叆"}锛?{input.source || "鏈鏄?"}锛岀姸鎬?"${input.status || "unknown"}`);
    });
  }
  if (Array.isArray(plan.tasks) && plan.tasks.length) {
    lines.push("鍛樺伐浠诲姟锛?");
    plan.tasks.forEach((task) => {
      lines.push(`- ${task.worker || task.stageKey}锛?{task.goal || task.expectedOutput || "鎸?CEO 璁″垝鎵ц"}`);
    });
  }
  const criteria = (plan.tasks || []).flatMap((task) => task.acceptanceCriteria || []).filter(Boolean);
  if (criteria.length) {
    lines.push("楠屾敹鏍囧噯锛?");
    criteria.slice(0, 8).forEach((item) => lines.push(`- ${item}`));
  }
  if (Array.isArray(plan.contextUsed?.assumptions) && plan.contextUsed.assumptions.length) {
    lines.push("涓婁笅鏂囧亣璁撅細");
    plan.contextUsed.assumptions.slice(0, 6).forEach((item) => lines.push(`- ${item}`));
  }
  lines.push(`榛樿姘村嵃锛?{profile.watermark?.text || "鏈厤缃?"}`);
  lines.push(`鐢熸垚鏃堕棿锛?{now()}`);
  return lines.filter(Boolean);
}

function isProjectIntroductionDocument(mission = {}) {
  void mission;
  return false;
}

function isBirthdayLyricsRequest(mission = {}) {
  void mission;
  return false;
}

function getDocumentDeliveryTitle(mission = {}) {
  const deliverable = getMissionPlanDocumentDeliverable(mission);
  const plan = getMissionPlanForExecution(mission);
  if (deliverable || plan) {
    return compactDocumentTitle(
      deliverable?.title || deliverable?.ownerVisibleResult || plan?.missionTitle || mission.title,
      mission.title || "CEO Mission 鏂囨。",
    );
  }
  if (isProjectIntroductionDocument(mission)) return "lamboo 浜у搧浠嬬粛";
  if (isBirthdayLyricsRequest(mission)) return "鍘熷垱鐢熸棩绁濈姝屾枃妗?";
  return compactDocumentTitle(getActiveMissionPrompt(mission), mission.title || "Workflow 浜や粯鏂囨。");
}

function buildDocumentLines(mission, profile) {
  if (getMissionPlanForExecution(mission)) {
    return buildMissionPlanDocumentLines(mission, profile);
  }
  const prompt = getActiveMissionPrompt(mission);
  if (isProjectIntroductionDocument(mission)) {
    return [
      "瀹氫綅锛氶潰鍚戜腑灏忎紒涓氫氦浠樼殑 AI 鍘熺敓宸ヤ綔鍙帮紝鑰屼笉鏄櫘閫氳亰澶╂満鍣ㄤ汉銆?",
      "鐩爣鐢ㄦ埛锛欰I 钀藉湴宸ョ▼甯堝拰涓皬浼佷笟璐熻矗浜猴紝鐢ㄨ嚜鐒惰瑷€鍙戣捣鐪熷疄涓氬姟浜や粯銆?",
      "鏍稿績閾捐矾锛氬垱濮嬩汉鎻愬嚭闇€姹傦紝CEO Agent 鐢熸垚 MissionPlan锛屽洓涓?Worker Agent 鎸夎鍒掓墽琛屻€?",
      "Design Agent锛氭妸闇€姹傝浆鎴愮敤鎴锋祦绋嬨€侀〉闈㈢粨鏋勩€佷氦浜掔姸鎬佸拰楠屾敹瑙嗚銆?",
      "Code Agent锛氱敓鎴愬簲鐢ㄣ€佹枃妗ｃ€佽剼鏈€侀儴缃叉枃浠讹紝骞跺啓鍏ョ嫭绔嬩换鍔¤緭鍑虹洰褰曘€?",
      "QA Agent锛氭鏌ユ枃浠躲€佸姛鑳姐€佽竟鐣屽満鏅€佸洖褰掗闄╁拰鏄惁杈惧埌浜や粯闂ㄦ銆?",
      "CS Agent锛氳礋璐ｉ偖浠跺彂閫併€佸鎴峰弽棣堟壂鎻忋€侀棶棰樻姤鍛婂拰闇€姹傚洖娴併€?",
      `榛樿姘村嵃锛?{profile.watermark?.text || "鏈厤缃?"}`,
    ];
  }
  if (isBirthdayLyricsRequest(mission)) {
    return [
      "璇存槑锛氭湰鏂囦欢鏍规嵁鏈疆闇€姹傜敓鎴愬師鍒涚敓鏃ョ绂忔瓕鏂囨锛屼笉澶嶅埗鍙楃増鏉冧繚鎶ょ殑瀹屾暣姝岃瘝銆?",
      "閫傜敤鍦烘櫙锛氱敓鏃ョ绂忓崱鐗囥€侀偖浠剁绂忋€佸洟闃熺兢鍏憡鎴栨椿鍔ㄥ紑鍦恒€?",
      "鏍囬锛氭妸浠婂ぉ鍞辨垚涓€鏉熷厜",
      "绗竴娈碉細浠婂ぉ鐨勯鎶婄瑧鎰忛€佸埌浣犺韩鏃侊紝鎰挎瘡涓€涓効鏈涢兘鏈夋竻浜洖鍝嶃€?",
      "绗簩娈碉細鎰挎柊鐨勫勾宀佽婊″媷姘斿拰鐑埍锛屼篃鎶婁粠瀹广€佸ソ杩愬拰娓╂煍涓€璧峰甫鏉ャ€?",
      "鍓瓕锛氱浣犵敓鏃ュ揩涔愶紝鎰垮績浜嬪紑鎴愯姳锛涚浣犱竴璺湁鍏夛紝濂旇荡鎯冲幓鐨勮繙鏂广€?",
      "妗ユ锛氭妸鎺屽０銆佹嫢鎶卞拰绁濈閮戒氦缁欎粖鏅氾紝璁╄繖涓€鍒绘垚涓轰笅涓€娈垫梾绋嬬殑寮€鍦恒€?",
      "缁撳熬锛氭効浣犲钩瀹夈€佽嚜鐢便€佹槑浜紝涔熸効姣忎釜鏄庡ぉ閮芥瘮浠婂ぉ鏇撮棯鍏夈€?",
      `鏀朵欢閭${resolveDocumentRecipients(mission).join(", ") || "鏈瘑鍒?"}`,
      `榛樿姘村嵃${profile.watermark?.text || "鏈厤缃?"}`,
      `鐢熸垚鏃堕棿${now()}`,
    ];
  }
  return [
    `Document topic: ${getDocumentDeliveryTitle(mission)}`,
    `Current request: ${prompt}`,
    "Operating model: Founder states the goal, CEO decomposes the mission, and Code/QA/Craft complete delivery and feedback.",
    "Code Agent: generate files, scripts, apps, or document artifacts.",
    "QA Agent: verify whether artifacts satisfy acceptance criteria, including watermark, file existence, and key content.",
    "Craft Agent: handle email delivery, customer-success follow-up, and feedback loop.",
    `Default watermark: ${profile.watermark?.text || "not configured"}`,
    `Generated at: ${now()}`,
  ];
}

function documentLinesToMarkdown(title = "", lines = []) {
  const body = (lines || [])
    .map((line) => String(line || "").trim())
    .filter(Boolean)
    .map((line) => (line.startsWith("- ") || /^#{1,6}\s/.test(line) ? line : `- ${line}`))
    .join("\n");
  return [`# ${title || "Document Deliverable"}`, "", body].join("\n").trim() + "\n";
}

function generateDocumentDeliveryFiles(mission, data) {
  const profile = normalizeProfile(data.profile || {});
  const sourceAttachment = latestPdfAttachment(mission);
  if (sourceAttachment && missionNeedsUploadedPdfMutation(mission)) {
    return generateUploadedPdfDocumentFiles(mission, data, sourceAttachment);
  }
  const outputDir = ensureMissionCodexWorkdir(mission);
  const activeFollowUp = getActiveFollowUp(mission);
  const documentTitle = getDocumentDeliveryTitle(mission);
  const followUpSuffix = activeFollowUp?.id ? `-${safeFileSlug(activeFollowUp.id)}` : "";
  const slug = safeFileSlug(documentTitle || getActiveMissionPrompt(mission) || mission.title || mission.id);
  const pdfPath = path.join(outputDir, `${slug}${followUpSuffix}.pdf`);
  const markdownPath = path.join(outputDir, `${slug}${followUpSuffix}.md`);
  const manifestPath = path.join(outputDir, `document-delivery${followUpSuffix}.json`);
  const pdfFileName = path.basename(pdfPath);
  const markdownFileName = path.basename(markdownPath);
  const manifestFileName = path.basename(manifestPath);
  const recipients = resolveDocumentRecipients(mission);
  const watermark = profile.watermark?.enabled ? profile.watermark.text : "";
  const lines = buildDocumentLines(mission, profile);
  const expectedFormats = resolveExpectedDocumentFormatsForArtifact(mission, {
    markdownPath,
    pdfPath,
  });
  const shouldWriteMarkdown = expectedFormats.includes("markdown");
  createSimplePdfV2(pdfPath, {
    title: documentTitle,
    lines,
    watermark,
  });
  if (shouldWriteMarkdown) {
    fs.writeFileSync(markdownPath, documentLinesToMarkdown(documentTitle, lines), "utf8");
  }
  const primaryFormat = choosePrimaryDocumentFormat(mission, {
    markdownPath: shouldWriteMarkdown ? markdownPath : "",
    pdfPath,
  });
  const manifest = {
    missionId: mission.id,
    title: mission.title,
    documentTitle,
    followUpId: activeFollowUp?.id || "",
    prompt: getActiveMissionPrompt(mission),
    pdfPath,
    markdownPath: shouldWriteMarkdown ? markdownPath : "",
    expectedFormats,
    primaryFormat,
    recipients,
    watermark,
    generatedAt: now(),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return {
    outputDir,
    pdfPath,
    markdownPath: shouldWriteMarkdown ? markdownPath : "",
    manifestPath,
    pdfFileName,
    markdownFileName: shouldWriteMarkdown ? markdownFileName : "",
    manifestFileName,
    documentTitle,
    pdfUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(pdfFileName)}`,
    markdownUrl: shouldWriteMarkdown ? `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(markdownFileName)}` : "",
    manifestUrl: `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(manifestFileName)}`,
    expectedFormats,
    primaryFormat,
    recipients,
    watermark,
    fileSize: fs.statSync(pdfPath).size,
    markdownSize: shouldWriteMarkdown ? fs.statSync(markdownPath).size : 0,
  };
}

function wrapBase64(value) {
  return String(value || "").replace(/.{1,76}/g, "$&\r\n").trim();
}

function encodeMimeHeader(value) {
  const text = String(value || "");
  return /^[\x00-\x7F]*$/.test(text) ? text : `=?UTF-8?B?"${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function formatEmailAddress(email, name = "") {
  const address = String(email || "").trim();
  const label = String(name || "").trim();
  return label ? `${encodeMimeHeader(label)} <${address}>` : address;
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

function connectSmtpSocket(profileEmail) {
  const host = profileEmail.smtpHost;
  const port = Number(profileEmail.smtpPort || 465);
  const secure = port === 465;
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: false }, () => resolve(socket))
      : net.connect({ host, port }, () => resolve(socket));
    socket.setTimeout(30000, () => {
      socket.destroy(new Error("SMTP connection timeout"));
    });
    socket.once("error", reject);
  });
}

async function prepareSmtpSession(profileEmail) {
  const port = Number(profileEmail.smtpPort || 465);
  let socket = await connectSmtpSocket(profileEmail);
  await smtpCommand(socket, "", 220);
  await smtpCommand(socket, `EHLO ${os.hostname() || "localhost"}`, 250);
  if (port !== 465) {
    await smtpCommand(socket, "STARTTLS", 220);
    socket = tls.connect({ socket, servername: profileEmail.smtpHost, rejectUnauthorized: false });
    await new Promise((resolve, reject) => {
      socket.once("secureConnect", resolve);
      socket.once("error", reject);
    });
    await smtpCommand(socket, `EHLO ${os.hostname() || "localhost"}`, 250);
  }
  await smtpCommand(socket, "AUTH LOGIN", 334);
  await smtpCommand(socket, Buffer.from(profileEmail.username, "utf8").toString("base64"), 334);
  await smtpCommand(socket, Buffer.from(profileEmail.smtpPassword, "utf8").toString("base64"), 235);
  return socket;
}

function buildMimeEmail({ from, fromName, to, subject, text, attachments = [] }) {
  const boundary = `----=_AgentWorkflow_${crypto.randomUUID().replace(/-/g, "")}`;
  const lines = [
    `From: ${formatEmailAddress(from, fromName)}`,
    `To: ${to.join(", ")}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(text || "", "utf8").toString("base64")),
  ];
  for (const attachment of attachments) {
    const fileName = attachment.fileName || path.basename(attachment.path);
    const content = fs.readFileSync(attachment.path);
    lines.push(
      `--${boundary}`,
      `Content-Type: ${attachment.contentType || "application/octet-stream"}; name="${encodeMimeHeader(fileName)}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${encodeMimeHeader(fileName)}"`,
      "",
      wrapBase64(content.toString("base64")),
    );
  }
  lines.push(`--${boundary}--`, "");
  return lines.join("\r\n");
}

async function smtpSendMail(profileEmail, message) {
  const recipients = normalizeEmailRecipients(message.to);
  if (!recipients.length) throw new Error("No email recipients");
  const socket = await prepareSmtpSession(profileEmail);
  try {
    const from = profileEmail.username;
    await smtpCommand(socket, `MAIL FROM:<${from}>`, 250);
    for (const recipient of recipients) {
      await smtpCommand(socket, `RCPT TO:<${recipient}>`, [250, 251]);
    }
    await smtpCommand(socket, "DATA", 354);
    const mime = buildMimeEmail({ ...message, from, to: recipients });
    socket.write(`${mime.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..")}\r\n.\r\n`);
    await smtpCommand(socket, "", 250);
    await smtpCommand(socket, "QUIT", [221, 250]);
    return { messageId: id("mail"), recipients };
  } finally {
    socket.end();
  }
}

function buildAuthEmailConfig(data = {}) {
  const profile = normalizeProfile(data.profile || {});
  const email = profile.email || {};
  const missing = [];
  if (!email.enabled) missing.push("email.enabled");
  if (!email.smtpHost) missing.push("email.smtpHost");
  if (!email.smtpPort) missing.push("email.smtpPort");
  if (!email.username) missing.push("email.username");
  if (!email.smtpPassword) missing.push("email.smtpPassword");
  return { email, missing };
}

async function sendAuthCodeEmail(data = {}, challenge = {}, code = "") {
  const { email, missing } = buildAuthEmailConfig(data);
  if (missing.length) {
    const error = new Error("Login email is not configured");
    error.statusCode = 400;
    error.code = "AUTH_EMAIL_NOT_CONFIGURED";
    error.details = { missing };
    throw error;
  }
  return smtpSendMail(email, {
    to: [challenge.email],
    fromName: email.fromName || "lamboo",
    subject: "lamboo login code",
    text: [
      `Your lamboo login code is: ${code}`,
      "",
      "It expires in 10 minutes. If you did not request this code, ignore this email.",
    ].join("\n"),
  });
}

function authCookieHeader(token = "") {
  return `lamboo_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 30}`;
}

function clearAuthCookieHeader() {
  return "lamboo_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0";
}

function imapEscape(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function readSocketUntil(socket, matcher, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Socket read timed out"));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
    };
    const onData = (chunk) => {
      buffer += chunk.toString("utf8");
      if (matcher(buffer)) {
        cleanup();
        resolve(buffer);
      }
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    socket.on("data", onData);
    socket.on("error", onError);
  });
}

async function imapCommand(socket, tag, command, timeoutMs = 30000) {
  socket.write(`${tag} ${command}\r\n`);
  const response = await readSocketUntil(socket, (text) => new RegExp(`^${tag} (OK|NO|BAD)`, "mi").test(text), timeoutMs);
  const status = (response.match(new RegExp(`^${tag} (OK|NO|BAD)`, "mi")) || [])[1];
  if (status !== "OK") throw new Error(`IMAP command failed: ${command} -> ${tailText(response, 400)}`);
  return response;
}

async function connectImap(email) {
  const socket = tls.connect({
    host: email.imapHost,
    port: Number(email.imapPort || 993),
    servername: email.imapHost,
    rejectUnauthorized: false,
  });
  await readSocketUntil(socket, (text) => /^\* OK/im.test(text), 30000);
  return socket;
}

function decodeMimeWords(value = "") {
  return String(value || "").replace(/=\?([^?"]+)\?([BQ])\?([^?"]*)\?=/gi, (_, charset, encoding, text) => {
    try {
      const bytes = encoding.toUpperCase() === "B"
        ? Buffer.from(text, "base64")
        : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16))), "binary");
      return bytes.toString(/gbk|gb2312|gb18030/i.test(charset) ? "latin1" : "utf8");
    } catch {
      return text;
    }
  });
}

function decodeQuotedPrintable(value = "") {
  return String(value || "")
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function parseEmailHeaders(raw = "") {
  const unfolded = String(raw || "").replace(/\r?\n[ \t]+/g, " ");
  const headerText = unfolded.split(/\r?\n\r?\n/)[0] || "";
  const get = (name) => {
    const match = headerText.match(new RegExp(`^${name}:\\s*([\\s\\S]*?")(?=\\r?\\n[A-Za-z-]+:|$)`, "im"));
    return decodeMimeWords((match?.[1] || "").trim());
  };
  return {
    from: get("From"),
    subject: get("Subject") || "(鏃犱富锟?",
    date: get("Date"),
    messageId: get("Message-ID") || get("Message-Id"),
    contentTransferEncoding: get("Content-Transfer-Encoding").toLowerCase(),
    contentType: get("Content-Type").toLowerCase(),
  };
}

function parseEmailBody(raw = "", headers = {}) {
  const parts = String(raw || "").split(/\r?\n\r?\n/);
  let body = parts.slice(1).join("\n\n").trim();
  if (/base64/i.test(headers.contentTransferEncoding) && /^[A-Za-z0-9+/=\s]+$/.test(body.slice(0, 2000))) {
    try {
      body = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
    } catch {
      // Keep original body when decoding fails.
    }
  } else if (/quoted-printable/i.test(headers.contentTransferEncoding)) {
    body = decodeQuotedPrintable(body);
  }
  body = body
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return body.slice(0, 4000);
}

function stripHtmlToText(value = "") {
  return String(value || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

async function parseFetchedEmail(uid, response) {
  const literalMatch = String(response || "").match(/\{\d+\}\r?\n([\s\S]*?")\r?\n\)\r?\n[A-Z0-9]+ OK/im);
  const raw = literalMatch?.[1] || response;
  try {
    const { simpleParser } = requireMailParserModule();
    const parsed = await simpleParser(Buffer.from(raw, "utf8"));
    const attachments = (parsed.attachments || []).map((attachment) => ({
      fileName: attachment.filename || "attachment.bin",
      contentType: attachment.contentType || "application/octet-stream",
      size: attachment.size || attachment.content?.length || 0,
      content: attachment.content,
      contentId: attachment.contentId || "",
    })).filter((attachment) => attachment.content?.length);
    return {
      uid: String(uid),
      externalId: parsed.messageId || `imap:${uid}`,
      from: parsed.from?.text || "",
      subject: parsed.subject || "(no subject)",
      date: parsed.date ? parsed.date.toISOString() : "",
      body: String(parsed.text || stripHtmlToText(parsed.html || "") || "").slice(0, 8000),
      attachments,
      attachmentCount: attachments.length,
    };
  } catch {
    const headers = parseEmailHeaders(raw);
    return {
      uid: String(uid),
      externalId: headers.messageId || `imap:${uid}`,
      from: headers.from,
      subject: headers.subject,
      date: headers.date,
      body: parseEmailBody(raw, headers),
      attachments: [],
      attachmentCount: 0,
    };
  }
}

async function fetchRecentImapMessages(email, limit = 5) {
  const socket = await connectImap(email);
  let tag = 1;
  const nextTag = () => `A${String(tag++).padStart(4, "0")}`;
  try {
    await imapCommand(socket, nextTag(), `LOGIN "${imapEscape(email.username)}" "${imapEscape(email.smtpPassword)}"`);
    await imapCommand(socket, nextTag(), "SELECT INBOX");
    const searchResponse = await imapCommand(socket, nextTag(), "UID SEARCH ALL");
    const uidLine = (searchResponse.match(/^\* SEARCH\s+(.+)$/im) || [])[1] || "";
    const uids = uidLine.trim().split(/\s+/).filter(Boolean).slice(-limit).reverse();
    const messages = [];
    for (const uid of uids) {
      const fetchResponse = await imapCommand(socket, nextTag(), `UID FETCH ${uid} (BODY.PEEK[])`, 90000);
      messages.push(await parseFetchedEmail(uid, fetchResponse));
    }
    await imapCommand(socket, nextTag(), "LOGOUT").catch(() => {});
    return messages;
  } finally {
    socket.end();
  }
}

function fallbackInboxClassification(message = {}) {
  const text = `${message.subject || ""}\n${message.body || ""}`.toLowerCase();
  const category = /bug|鎶ラ敊|閿欒|澶辫触|鎵撲笉寮€|鏃犳硶|鍗′綇|寮傚父|crash|broken/.test(text)
    ? "bug"
    : /寤鸿|闇€姹倈甯屾湜|鑳戒笉鑳絴鍔熻兘|feature|浼樺寲/.test(text)
      ? "feature_request"
      : /瀹℃壒|璇峰亣|鎶ラ攢|鍚堝悓|璇佹槑|鐩栫珷|绛惧瓧|pdf|姘村嵃/.test(text)
        ? "approval_task"
        : /鍙嶉|浣撻獙|鎰忚|鎶曡瘔/.test(text)
          ? "customer_feedback"
          : "message";
  const summary = `${message.subject || "閭欢"}${String(message.body || "").slice(0, 100)}`;
  return {
    category,
    priority: /绱ф€鎶曡瘔|涓ラ噸|urgent|asap|楂樹紭鍏堢骇/.test(text) ? "high" : "normal",
    summary,
    suggestedAction: category === "message" ? "Craft continues monitoring and asks for human confirmation when needed." : "Send to CEO to generate a Mission Plan.",
    shouldDispatch: category !== "message",
    confidence: 0.62,
  };
}

function safeIsoDate(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : now();
}

async function classifyInboxMessageWithCraft(message, data = {}) {
  const fallback = fallbackInboxClassification(message);
  if (CRAFT_PROVIDER === "deepseek" && process.env.DEEPSEEK_API_KEY) {
    try {
      const schema = inboxClassificationSchema();
      const requestPayload = {
        label: "craft_inbox_classification",
        schema,
        system: [
          "You are Craft, the CS Agent. Classify one inbound email into workflow signals.",
          "Do not perform any external action.",
          "Allowed categories: bug, feature_request, approval_task, customer_feedback, sales_lead, message.",
          "Do not decide worker assignment. Do not output dispatch stages. CEO Mission Planner will decide which workers participate.",
        ].join("\n"),
        user: JSON.stringify({
          email: {
            from: redactEmailAddress(message.from),
            subject: message.subject,
            body: String(message.body || "").slice(0, 2500),
          },
          profile: sanitizeProfileForModel(data.profile || {}),
          recentMissions: (data.missions || []).slice(0, 6).map((mission) => ({
            id: mission.id,
            title: mission.title,
            domain: mission.domain,
            status: mission.status,
          })),
        }, null, 2),
        timeoutMs: Math.min(AI_TIMEOUT_MS, 45000),
      };
      const payload = await withModelGateway(data, {
        provider: "deepseek",
        model: DEEPSEEK_MODEL,
        label: "craft_inbox_classification",
        reason: "craft_inbox_classification",
        system: requestPayload.system,
        user: requestPayload.user,
        schema: requestPayload.schema,
      }, () => callDeepSeekJsonObject(requestPayload));
      return { ...fallback, ...payload, provider: "deepseek" };
    } catch (error) {
      return { ...fallback, provider: "rules", error: error.message };
    }
  }
  if (CRAFT_PROVIDER !== "gemini" || !process.env.GEMINI_API_KEY) return fallback;
  try {
    const schema = toGeminiSchema(inboxClassificationSchema());
    const prompt = [
      "You are Craft, the CS Agent. Classify one inbound email into workflow signals.",
      "Return JSON only. Do not perform any external action.",
      "Allowed categories: bug, feature_request, approval_task, customer_feedback, sales_lead, message.",
      "Do not decide worker assignment. Do not output dispatch stages. CEO Mission Planner will decide which workers participate.",
      "",
      "JSON schema:",
      JSON.stringify(schema, null, 2),
      "",
      "Context:",
      JSON.stringify({
        email: {
          from: redactEmailAddress(message.from),
          subject: message.subject,
          body: String(message.body || "").slice(0, 2500),
        },
        profile: sanitizeProfileForModel(data.profile || {}),
        recentMissions: (data.missions || []).slice(0, 6).map((mission) => ({
          id: mission.id,
          title: mission.title,
          domain: mission.domain,
          status: mission.status,
        })),
      }, null, 2),
    ].join("\n");
    const endpoint = `${GEMINI_BASE_URL}/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
    const requestBody = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      };
    const result = await withModelGateway(data, {
      provider: "gemini",
      model: GEMINI_MODEL,
      label: "craft_inbox_classification",
      reason: "craft_inbox_classification",
      user: prompt,
      schema,
    }, () => requestGeminiJson(endpoint, requestBody, Math.min(AI_TIMEOUT_MS, 45000)));
    const payload = result.payload || result;
    if (result.ok === false) throw new Error(payload.error?.message || "Gemini inbox classification failed");
    const text = extractGeminiText(payload);
    return { ...fallback, ...parseJsonObjectFromText(text), provider: "gemini" };
  } catch (error) {
    return { ...fallback, provider: "rules", error: error.message };
  }
}

function buildDocumentCodeArtifact(mission, data) {
  const document = generateDocumentDeliveryFiles(mission, data);
  const documentTitle = document.documentTitle || getDocumentDeliveryTitle(mission);
  const usedSourcePdf = Boolean(document.sourceAttachmentId);
  return {
    id: id("code"),
    missionId: mission.id,
    generatedAt: now(),
    provider: "code-agent",
    model: "local-document-writer",
    title: `${documentTitle} 鏂囨。浜や粯瀹炵幇`,
    summary: usedSourcePdf
      ? `Code Agent 宸插熀浜庝笂浼?PDF ${document.sourceFileName || document.sourceAttachmentId} 鐢熸垚绛惧悕浜や粯浠躲€侾DF: ${document.pdfPath}`
      : `Code Agent 宸叉牴鎹湰杞渶姹傜敓鎴?PDF锛屽苟鍐欏叆浜や粯娓呭崟銆侾DF: ${document.pdfPath}`,
    architecture: usedSourcePdf
      ? ["涓婁紶 PDF 浣滀负婧愭枃浠?", "杩藉姞鐢靛瓙绛惧悕纭椤?", "榛樿姘村嵃璁板綍", "浜や粯娓呭崟"]
      : ["鏈湴 PDF 鐢熸垚", "榛樿姘村嵃鍐欏叆", "閭欢浜や粯娓呭崟"],
    dataModels: [
      { name: "DocumentDelivery", fields: ["missionId", "pdfPath", "sourceAttachmentId", "recipients", "watermark", "generatedAt"] },
    ],
    apiRoutes: [],
    filePlan: [
      {
        file: path.basename(document.pdfPath),
        changes: usedSourcePdf ? ["璇诲彇涓婁紶 PDF", "杩藉姞鐢靛瓙绛惧悕椤?", "淇濈暀鍘?PDF 椤甸潰"] : ["鐢熸垚 PDF 鏂囨。", "鍐欏叆榛樿姘村嵃"],
      },
      { file: path.basename(document.manifestPath), changes: ["璁板綍鏀朵欢浜恒€佹按鍗板拰鏂囦欢璺緞"] },
    ],
    milestones: usedSourcePdf ? ["Uploaded PDF processed", "Signature page appended", "Delivery manifest generated"] : ["PDF generated", "Delivery manifest generated"],
    handoffToQa: usedSourcePdf
      ? ["妫€鏌ヨ緭鍑?PDF 鏄惁鍩轰簬涓婁紶婧愭枃浠?", "纭绛惧悕璁板綍瀛樺湪", "纭杈撳嚭鏂囦欢澶у皬澶т簬婧愭枃浠?"]
      : ["妫€鏌?PDF 鏂囦欢瀛樺湪銆佸ぇ灏忔湁鏁堬紝骞剁‘璁ら粯璁ゆ按鍗拌褰曟纭?"],
    document,
  };
}

async function buildDocumentIntelligenceCodeArtifact(mission, data) {
  const document = await generateDocumentIntelligenceFiles(mission, data);
  const documentTitle = document.documentTitle || getDocumentDeliveryTitle(mission);
  return {
    id: id("code"),
    missionId: mission.id,
    generatedAt: now(),
    provider: "docreader",
    model: document.summary?.provider || "document-intelligence",
    title: `${documentTitle} DocReader 瀹炵幇`,
    summary: `DocReader 宸茬湡瀹炶В鏋?"${document.sources?.length || 0} 涓笂浼犳枃妗ｏ紝鐢熸垚 Markdown 鎽樿鍜?PDF 棰勮锛?{document.markdownPath}`,
    architecture: ["DocumentSource 瑙ｆ瀽", "缁撴瀯鍒囩墖", "鏈湴 BM25/鍏抽敭璇嶆绱?", "妯″瀷鎴栨娊鍙栧紡鎬荤粨", "Markdown + PDF + manifest 浜や粯"],
    dataModels: [
      { name: "DocumentSource", fields: ["attachmentId", "parser", "status", "chunks", "citations", "parseWarnings"] },
      { name: "DocumentSummary", fields: ["title", "summary", "keyPoints", "sections", "citations"] },
    ],
    apiRoutes: [],
    filePlan: [
      { file: path.basename(document.markdownPath), changes: ["鍐欏叆鐪熷疄鏂囨。鎬荤粨", "淇濈暀寮曠敤鐗囨"] },
      { file: path.basename(document.pdfPath), changes: ["鏍规嵁鐪熷疄鎬荤粨鐢熸垚 PDF 棰勮", "绂佹鍗犱綅绗﹀唴瀹?"] },
      { file: path.basename(document.manifestPath), changes: ["璁板綍鏉ユ簮銆佸紩鐢ㄣ€佽В鏋愮姸鎬佸拰浜や粯璺緞"] },
    ],
    milestones: ["Document parsed", "Chunks retrieved", "Summary generated", "Markdown/PDF written"],
    handoffToQa: ["妫€鏌?DocumentSource 鏄惁 parsed", "纭鎽樿涓嶆槸鍗犱綅绗?", "纭 Markdown/PDF/manifest 瀛樺湪", "纭寮曠敤鐗囨鍙拷婧?"],
    document,
  };
}

async function buildDocumentCodeArtifactForStage(mission, data) {
  if (missionNeedsDocumentUnderstanding(mission)) {
    return buildDocumentIntelligenceCodeArtifact(mission, data);
  }
  return buildDocumentCodeArtifact(mission, data);
}

function buildDocumentQaArtifact(mission) {
  const document = mission.codeArtifact?.document || {};
  const documentTitle = document.documentTitle || getDocumentDeliveryTitle(mission);
  const pdfExists = Boolean(document.pdfPath && fs.existsSync(document.pdfPath));
  const manifestExists = Boolean(document.manifestPath && fs.existsSync(document.manifestPath));
  const fileSize = pdfExists ? fs.statSync(document.pdfPath).size : 0;
  const markdownExists = Boolean(document.markdownPath && fs.existsSync(document.markdownPath));
  const markdownText = markdownExists ? fs.readFileSync(document.markdownPath, "utf8") : "";
  const isDocReader = document.documentKind === "document_intelligence";
  const expectedFormats = resolveExpectedDocumentFormatsForArtifact(mission, document);
  const expectsMarkdown = expectedFormats.includes("markdown");
  const expectsPdf = expectedFormats.includes("pdf");
  const primaryFormat = choosePrimaryDocumentFormat(mission, document);
  const expectedFormatOk = (!expectsMarkdown || markdownExists) && (!expectsPdf || pdfExists);
  const watermarkOk = Boolean(document.watermark) || isDocReader || !expectsPdf;
  const sourceParsed = !isDocReader || (document.sources || []).some((source) => source.status === "parsed" && Number(source.textLength || 0) > 0);
  const citationsOk = !isDocReader || Boolean((document.retrieved || []).length || document.summary?.citations?.length);
  const parsedSourceCount = (document.sources || []).filter((source) => source.status === "parsed" && Number(source.textLength || 0) > 0).length;
  const pageTraceabilityOk = !isDocReader || (document.retrieved || []).some((item) => Number(item.pageStart || 0) > 0 && Number(item.pageEnd || item.pageStart || 0) >= Number(item.pageStart || 0));
  const tableSourceCount = (document.sources || []).filter((source) => Number(source.tableCount || 0) > 0).length;
  const tableTraceabilityOk = !isDocReader || !tableSourceCount || (document.retrieved || []).some((item) => item.traceability === "table" || (item.tableIds || []).length);
  const recallChannels = [...new Set((document.retrieved || []).flatMap((item) => item.channels || []))];
  const vectorRecallOk = !isDocReader || recallChannels.includes("vector");
  const imageOnlyDocReader = isDocReader && (document.sources || []).length > 0 && (document.sources || []).every((source) => source.kind === "image");
  const multiRecallOk = !isDocReader || (imageOnlyDocReader ? vectorRecallOk : (recallChannels.length >= 2 && vectorRecallOk));
  const noPlaceholder = !isDocReader || !/鍦ㄦ鎻掑叆|placeholder|todo|寰呭～鍐檤濉厖涓昏绔犺妭/.test(`${markdownText}\n${document.summary?.summary || ""}`.toLowerCase());
  const relaxedNoPlaceholder = !isDocReader || !/閸︺劍顒濋幓鎺戝弳|todo:|瀵板懎锝為崘妾ゆ繅顐㈠帠娑撴槒顩︾粩鐘哄Ν|鍦ㄦ鎻掑叆|寰呭～鍐檤濉厖涓昏绔犺妭|\[[^\]]*鎬荤粨[^\]]*姝ｆ枃[^\]]*\]/i.test(`${markdownText}\n${document.summary?.summary || ""}`);
  const sourceExists = Boolean(document.sourcePdfPath && fs.existsSync(document.sourcePdfPath));
  const sourceSize = sourceExists ? fs.statSync(document.sourcePdfPath).size : 0;
  const sourceUsed = Boolean(document.sourceAttachmentId && sourceExists && fileSize > sourceSize);
  const signatureOk = document.signature?.applied === true || !document.sourceAttachmentId;
  const pdfOkWhenRequired = !expectsPdf || (pdfExists && fileSize > 500);
  const markdownOkWhenRequired = !expectsMarkdown || markdownExists;
  const passed = expectedFormatOk && pdfOkWhenRequired && markdownOkWhenRequired && manifestExists && watermarkOk && signatureOk && (!document.sourceAttachmentId || sourceUsed) && (!isDocReader || (markdownExists && sourceParsed && citationsOk && pageTraceabilityOk && tableTraceabilityOk && multiRecallOk && relaxedNoPlaceholder));
  return {
    id: id("qa"),
    missionId: mission.id,
    generatedAt: now(),
    provider: "qa-agent",
    model: "local-document-validator",
    title: `${documentTitle} QA verification`,
    summary: passed ? `QA Agent confirmed the delivered format matches the CEO promise: ${expectedFormats.join(" + ") || primaryFormat || "document"}.` : "QA Agent found that the document delivery does not match the CEO promise or acceptance criteria.",
    acceptanceTests: [
      { title: "CEO promised format delivered", given: expectedFormats.join(" + ") || "not explicit; verify actual artifact", expected: expectedFormatOk ? "pass" : "fail", priority: "high" },
      ...(expectsMarkdown ? [
        { title: "Markdown file exists", given: document.markdownPath || "no Markdown path", expected: markdownExists ? "pass" : "fail", priority: "high" },
      ] : []),
      ...(expectsPdf ? [
        { title: "PDF file exists", given: document.pdfPath || "no PDF path", expected: pdfExists ? "pass" : "fail", priority: "high" },
        { title: "PDF file size is valid", given: `${fileSize} bytes`, expected: fileSize > 500 ? "pass" : "fail", priority: "high" },
      ] : []),
      ...(document.sourceAttachmentId ? [
        { title: "Uploaded PDF source file used", given: document.sourceFileName || document.sourcePdfPath || "not recorded", expected: sourceUsed ? "pass" : "fail", priority: "high" },
        { title: "Electronic signature recorded", given: document.signature?.signerName || "not recorded", expected: signatureOk ? "pass" : "fail", priority: "high" },
      ] : []),
      ...(isDocReader ? [
        { title: "Markdown summary exists", given: document.markdownPath || "no markdown", expected: markdownExists ? "pass" : "fail", priority: "high" },
        { title: "Uploaded document text parsed", given: `${parsedSourceCount}/${(document.sources || []).length} source(s) parsed`, expected: sourceParsed ? "pass" : "fail", priority: "high" },
        { title: "Summary citations are traceable", given: `${(document.retrieved || []).length || document.summary?.citations?.length || 0} citation(s)`, expected: citationsOk ? "pass" : "fail", priority: "high" },
        { title: "Page-level traceability", given: `${(document.retrieved || []).filter((item) => Number(item.pageStart || 0) > 0).length} page citation(s)`, expected: pageTraceabilityOk ? "pass" : "fail", priority: "high" },
        { title: "Table-level traceability", given: `${tableSourceCount} table source(s)`, expected: tableTraceabilityOk ? "pass" : "fail", priority: tableSourceCount ? "high" : "normal" },
        { title: "Vector recall channel captured", given: recallChannels.join(", ") || "none", expected: vectorRecallOk ? "pass" : "fail", priority: "high" },
        { title: "Multi-recall channels captured", given: recallChannels.join(", ") || "none", expected: multiRecallOk ? "pass" : "fail", priority: "normal" },
        { title: "No placeholder content", given: relaxedNoPlaceholder ? "clean" : "placeholder detected", expected: relaxedNoPlaceholder ? "pass" : "fail", priority: "high" },
      ] : []),
      { title: "榛樿姘村嵃宸茶锟?", given: document.watermark || "鏈厤锟?", expected: watermarkOk ? "閫氳繃" : "澶辫触", priority: "high" },
      { title: "浜や粯娓呭崟瀛樺湪", given: document.manifestPath || "鏃犳竻鍗曡矾锟?", expected: manifestExists ? "閫氳繃" : "澶辫触", priority: "normal" },
    ],
    edgeCases: ["SMTP 鏈厤缃椂涓嶅緱鍋囪鍙戯拷?", "鏀朵欢浜虹己澶辨椂蹇呴』闃诲", "姘村嵃鏈厤缃椂蹇呴』闃诲鎴栨彁锟?"],
    riskChecks: passed ? ["鏂囦欢鍙繘锟?CS 閭欢鍙戦€佹锟?"] : ["鏂囦欢浜や粯涓嶅畬鏁达紝绂佹鍙戯拷?"],
    regressionCandidates: [],
    releaseGate: passed ? ["鍏佽 CS Agent 灏濊瘯鍙戦€侀偖锟?"] : ["闃诲 CS 鍙戯拷?"],
    documentValidation: { expectedFormats, expectsMarkdown, expectsPdf, expectedFormatOk, primaryFormat, pdfExists, manifestExists, fileSize, markdownExists, sourceParsed, parsedSourceCount, citationsOk, pageTraceabilityOk, tableTraceabilityOk, recallChannels, vectorRecallOk, multiRecallOk, noPlaceholder: relaxedNoPlaceholder, watermarkOk, sourceExists, sourceSize, sourceUsed, signatureOk, passed },
  };
}

function documentDeliveryAttachmentForMission(mission = {}) {
  const document = mission.codeArtifact?.document || {};
  const primaryFormat = choosePrimaryDocumentFormat(mission, document);
  if (primaryFormat === "markdown" && document.markdownPath) {
    return {
      path: document.markdownPath,
      url: document.markdownUrl || "",
      fileName: document.markdownFileName || path.basename(document.markdownPath),
      contentType: "text/markdown; charset=UTF-8",
      format: "markdown",
    };
  }
  if (document.pdfPath) {
    return {
      path: document.pdfPath,
      url: document.pdfUrl || "",
      fileName: document.pdfFileName || path.basename(document.pdfPath),
      contentType: "application/pdf",
      format: "pdf",
    };
  }
  if (document.markdownPath) {
    return {
      path: document.markdownPath,
      url: document.markdownUrl || "",
      fileName: document.markdownFileName || path.basename(document.markdownPath),
      contentType: "text/markdown; charset=UTF-8",
      format: "markdown",
    };
  }
  return { path: "", url: "", fileName: "", contentType: "application/octet-stream", format: "" };
}

function documentAttachmentLabel(attachment = {}) {
  const format = String(attachment.format || "").toLowerCase();
  if (format === "markdown" || format === "md") return "Markdown 闄勪欢";
  if (format === "pdf") return "PDF 闄勪欢";
  if (format === "docx" || format === "doc") return "Word 闄勪欢";
  if (format === "xlsx" || format === "xls") return "Excel 闄勪欢";
  if (format === "pptx" || format === "ppt") return "PPT 闄勪欢";
  return "鏂囨。闄勪欢";
}

async function buildDocumentCsArtifact(mission, data) {
  const profile = normalizeProfile(data.profile || {});
  const email = profile.email || {};
  const document = mission.codeArtifact?.document || {};
  const attachment = documentDeliveryAttachmentForMission(mission);
  const attachmentLabel = documentAttachmentLabel(attachment);
  const documentTitle = document.documentTitle || getDocumentDeliveryTitle(mission);
  const prompt = getActiveMissionPrompt(mission);
  const recipients = normalizeEmailRecipients(document.recipients?.length ? document.recipients : resolveDocumentRecipients(mission));
  const qaPassed = mission.qaArtifact?.documentValidation?.passed !== false;
  const approvalRequired = profile.approvalPolicy?.requireConfirmationForSending !== false && !profile.approvalPolicy?.autoSendGeneratedDocs;
  const missing = [];
  if (!email.enabled) missing.push("email.enabled");
  if (!email.smtpHost) missing.push("email.smtpHost");
  if (!email.smtpPort) missing.push("email.smtpPort");
  if (!email.username) missing.push("email.username");
  if (!email.smtpPassword) missing.push("email.smtpPassword");
  if (!recipients.length) missing.push("recipient email");
  if (!attachment.path || !fs.existsSync(attachment.path)) missing.push(`generated ${attachment.format || "document"}`);
  if (!qaPassed) missing.push("QA passed document");

  const subject = `${profile.companyName || "Agent Workflow"} - ${documentTitle}`;
  const input = {
    missionId: mission.id,
    smtpHost: email.smtpHost,
    smtpPort: email.smtpPort,
    username: email.username,
    recipients,
    attachment: attachment.path || "",
  };

  let status = "blocked";
  let error = "";
  let sendResult = null;
  if (!missing.length && approvalRequired) {
    status = "approval_required";
  } else if (!missing.length) {
    try {
      sendResult = await smtpSendMail(email, {
        fromName: email.fromName || profile.ownerName || profile.companyName || email.username,
        to: recipients,
        subject,
        text: [
          "浣犲ソ锛岄檮浠舵槸鏈 Agent Workflow 鐢熸垚骞堕€氳繃 QA 妫€鏌ョ殑浜や粯鏂囨。銆?",
          "",
          `Document: ${documentTitle}`,
          `Mission: ${mission.title}`,
          `Watermark: ${document.watermark || "none"}`,
          `Generated at: ${document.generatedAt || now()}`,
        ].join("\n"),
        attachments: [
          {
            path: attachment.path,
            fileName: attachment.fileName,
            contentType: attachment.contentType,
          },
        ],
      });
      status = "completed";
    } catch (sendError) {
      status = "failed";
      error = sendError.message || "Email send failed";
    }
  }

  const output = {
    action: "document_delivery",
    status,
    missing,
    recipients,
    subject,
    attachment: attachment.path || "",
    attachmentUrl: attachment.url || "",
    attachmentFormat: attachment.format || "",
    messageId: sendResult?.messageId || "",
    approvalRequired,
    error,
  };
  const toolRun = createToolRun(
    data,
    "send_document_email",
    input,
    status,
    output,
    error || (missing.length ? "Email delivery blocked by missing configuration." : approvalRequired ? "Waiting for founder approval before sending." : ""),
  );
  output.approvalRunId = status === "approval_required" ? toolRun.id : "";
  toolRun.output = output;
  toolRun.logs.push({
    at: now(),
    level: status === "completed" ? "info" : status === "approval_required" ? "info" : "warn",
    message: status === "completed"
      ? `Sent document email to ${recipients.join(", ")}`
      : status === "approval_required"
        ? `Waiting for approval to send document email to ${recipients.join(", ")}`
      : `Document email ${status}: ${error || missing.join(", ")}`,
  });

  const summary = status === "completed"
    ? `Craft Agent sent ${attachmentLabel} to ${recipients.join(", ")} using ${email.username}.`
    : status === "approval_required"
      ? `Craft Agent prepared the email and ${attachmentLabel}; waiting for founder approval before sending to ${recipients.join(", ")}.`
    : status === "failed"
      ? `Craft Agent attempted email delivery, but SMTP returned failure: ${error}`
      : `Craft Agent did not fake sending. Email delivery is blocked; missing: ${missing.join(" / ")}.`;

  return {
    id: id("cs"),
    missionId: mission.id,
    generatedAt: now(),
    provider: "cs-agent",
    model: "smtp-email-sender",
    title: `${documentTitle} Craft delivery`,
    summary,
    scanCadence: "On demand",
    sourceWindow: {
      tickets: data.tickets?.length || 0,
      openTickets: (data.tickets || []).filter((ticket) => ticket.status === "open").length,
      handoffRuns: (data.workflowRuns || []).filter((run) => run.route === "handoff").length,
      evaluations: data.evaluations?.length || 0,
      humanKnowledge: (data.knowledgeDocuments || []).filter((doc) => doc.source === "human_resolution").length,
    },
    feedbackSignals: [
      { label: "Email", value: status, detail: recipients.join(", ") || "no recipient", tone: status === "completed" ? "good" : "risk" },
      { label: "Attachment", value: attachment.path ? "ready" : "missing", detail: attachment.path || "document missing", tone: attachment.path ? "good" : "risk" },
      { label: "Watermark", value: document.watermark || "none", detail: document.watermark ? "Default watermark recorded" : "No watermark configured", tone: document.watermark ? "good" : "risk" },
    ],
    bugReports: status === "failed"
      ? [{
          id: id("bug"),
          title: "SMTP email delivery failed",
          priority: "high",
          reproduction: error,
          expected: `CS Agent sends the generated ${attachment.format || "document"} attachment.`,
          actual: "SMTP delivery failed before the recipient received the document.",
          impact: "Customer cannot receive the deliverable by email.",
        }]
      : [],
    featureRequests: missing.length
      ? [{
          id: id("feature"),
          title: "Complete Personal Center email settings",
          priority: "high",
          userStory: "As the founder, I need SMTP settings saved so CS Agent can send deliverables.",
          businessValue: "Document delivery can move from local files to real customer email delivery.",
          acceptanceCriteria: missing,
        }]
      : [],
    recommendedMissions: [],
    nextActions: status === "completed"
      ? ["Ask recipient to confirm the attachment is received.", "CS Agent can keep scanning email feedback for follow-up missions."]
      : status === "approval_required"
        ? ["Founder should review the attachment and approve sending from the delivery card.", `After approval, CS Agent will send the prepared ${attachment.format || "document"} through SMTP.`]
        : ["Open Personal Center and complete SMTP host, port, username, and authorization code.", "For 163 email, SMTP host is usually smtp.163.com and port 465."],
    handoffToCeo: [],
    emailDelivery: output,
    toolRunId: toolRun.id,
  };
}

async function approveAndSendDocumentEmail(data, missionId) {
  const index = (data.missions || []).findIndex((item) => item.id === missionId);
  if (index === -1) {
    const error = new Error("Mission not found");
    error.statusCode = 404;
    throw error;
  }
  const mission = normalizeMission(data.missions[index]);
  const profile = normalizeProfile(data.profile || {});
  const email = profile.email || {};
  const document = mission.codeArtifact?.document || {};
  const attachment = documentDeliveryAttachmentForMission(mission);
  const attachmentLabel = documentAttachmentLabel(attachment);
  const documentTitle = document.documentTitle || getDocumentDeliveryTitle(mission);
  const prompt = getActiveMissionPrompt(mission);
  const recipients = normalizeEmailRecipients(document.recipients?.length ? document.recipients : resolveDocumentRecipients(mission));
  const missing = [];
  if (!email.enabled) missing.push("email.enabled");
  if (!email.smtpHost) missing.push("email.smtpHost");
  if (!email.smtpPort) missing.push("email.smtpPort");
  if (!email.username) missing.push("email.username");
  if (!email.smtpPassword) missing.push("email.smtpPassword");
  if (!recipients.length) missing.push("recipient email");
  if (!attachment.path || !fs.existsSync(attachment.path)) missing.push(`generated ${attachment.format || "document"}`);
  if (missing.length) {
    const error = new Error(`Cannot send document email: ${missing.join(", ")}`);
    error.statusCode = 400;
    throw error;
  }
  const subject = `${profile.companyName || "Agent Workflow"} - ${documentTitle}`;
  const input = {
    missionId,
    smtpHost: email.smtpHost,
    smtpPort: email.smtpPort,
    username: email.username,
    recipients,
    attachment: attachment.path || "",
  };
  let status = "completed";
  let errorMessage = "";
  let sendResult = null;
  try {
    sendResult = await smtpSendMail(email, {
      fromName: email.fromName || profile.ownerName || profile.companyName || email.username,
      to: recipients,
      subject,
      text: [
        "浣犲ソ锛岄檮浠舵槸鏈 Agent Workflow 鐢熸垚骞堕€氳繃 QA 妫€鏌ョ殑浜や粯鏂囨。銆?",
        "",
        `Document: ${documentTitle}`,
        `Mission: ${mission.title}`,
        `Watermark: ${document.watermark || "none"}`,
        `Generated at: ${document.generatedAt || now()}`,
      ].join("\n"),
      attachments: [
        {
          path: attachment.path,
          fileName: attachment.fileName,
          contentType: attachment.contentType,
        },
      ],
    });
  } catch (sendError) {
    status = "failed";
    errorMessage = sendError.message || "Email send failed";
  }
  const output = {
    action: "document_delivery",
    status,
    missing: [],
    recipients,
    subject,
    attachment: attachment.path || "",
    attachmentUrl: attachment.url || "",
    attachmentFormat: attachment.format || "",
    messageId: sendResult?.messageId || "",
    approvalRequired: false,
    error: errorMessage,
  };
  const toolRun = createToolRun(data, "send_document_email", input, status, output, errorMessage);
  toolRun.logs.push({
    at: now(),
    level: status === "completed" ? "info" : "warn",
    message: status === "completed"
      ? `Approved and sent document email to ${recipients.join(", ")}`
      : `Approved document email failed: ${errorMessage}`,
  });
  mission.csArtifact = {
    ...(mission.csArtifact || {}),
    generatedAt: now(),
    provider: "cs-agent",
    model: "smtp-email-sender",
    title: `${documentTitle} Craft delivery`,
    summary: status === "completed"
      ? `Craft Agent sent ${attachmentLabel} to ${recipients.join(", ")} using ${email.username} after founder approval.`
      : `Craft Agent attempted email delivery after founder approval, but SMTP returned failure: ${errorMessage}`,
    emailDelivery: output,
  };
  mission.updatedAt = now();
  data.missions[index] = mission;
  return { mission, toolRun };
}

function toolActionLabel(action) {
  void action;
  return "MissionPlan deliverable";
}

function buildToolWorker(mission, dispatch, toolRun) {
  void mission;
  void dispatch;
  void toolRun;
  throw new Error("Deprecated tool worker builder disabled. Use MissionPlan worker tasks.");
}

function getToolConfigMissing(profile, dispatch, prompt) {
  void profile;
  void dispatch;
  void prompt;
  throw new Error("Deprecated tool config checker disabled. Use Plan Verifier.");
}

function createCeoToolRun(data, mission, dispatch, prompt) {
  void data;
  void mission;
  void dispatch;
  void prompt;
  throw new Error("Deprecated tool runner disabled. Use MissionPlan Executor.");
}

function buildMissionDelivery(mission, data = {}) {
  const existingDelivery = mission.delivery && typeof mission.delivery === "object" ? mission.delivery : {};
  const videoArtifact = mission.codeArtifact?.video || {};
  const rawVideoPath = existingDelivery.videoPath || videoArtifact.outputLocation || "";
  const videoPath = rawVideoPath ? path.resolve(String(rawVideoPath)) : "";
  const hasVideoArtifact = Boolean(
    (existingDelivery.hasVideo || existingDelivery.artifactHasVideo || videoArtifact.outputLocation)
    && videoPath
    && isAllowedMissionArtifactPath(videoPath)
    && fs.existsSync(videoPath)
    && fs.statSync(videoPath).isFile()
  );
  const videoOutputDir = hasVideoArtifact ? path.dirname(videoPath) : "";
  const graphicArtifact = mission.codeArtifact?.graphic || {};
  const rawGraphicSvgPath = existingDelivery.graphicSvgPath || graphicArtifact.svgPath || "";
  const rawGraphicPngPath = existingDelivery.graphicPngPath || graphicArtifact.pngPath || "";
  const rawGraphicImagePath = existingDelivery.graphicImagePath || graphicArtifact.artifactPath || rawGraphicSvgPath || rawGraphicPngPath || "";
  const graphicSvgPath = rawGraphicSvgPath ? path.resolve(String(rawGraphicSvgPath)) : "";
  const graphicPngPath = rawGraphicPngPath ? path.resolve(String(rawGraphicPngPath)) : "";
  const graphicImagePath = rawGraphicImagePath ? path.resolve(String(rawGraphicImagePath)) : "";
  const hasGraphicArtifact = Boolean(
    (existingDelivery.hasGraphic || existingDelivery.artifactHasGraphic || graphicArtifact.svgPath || graphicArtifact.pngPath || graphicArtifact.artifactPath || graphicArtifact.svgFileName || graphicArtifact.pngFileName || graphicArtifact.artifactFileName)
    && graphicImagePath
    && isAllowedMissionArtifactPath(graphicImagePath)
    && fs.existsSync(graphicImagePath)
    && fs.statSync(graphicImagePath).isFile()
  );
  const hasGraphicPngArtifact = Boolean(
    graphicPngPath
    && isAllowedMissionArtifactPath(graphicPngPath)
    && fs.existsSync(graphicPngPath)
    && fs.statSync(graphicPngPath).isFile()
  );
  const graphicOutputDir = hasGraphicArtifact ? path.dirname(graphicImagePath) : "";
  const outputDir = hasVideoArtifact ? videoOutputDir : hasGraphicArtifact ? graphicOutputDir : resolveMissionOutputDir(mission, data);
  const files = listOutputFiles(outputDir);
  const hasApp = files.includes("index.html");
  const requirements = inferDeliveryRequirements(mission);
  const serverEntryFile = ["server.js", "app.js", "api.js"].find((file) => files.includes(file) && file !== "app.js") || "";
  const hasPackage = files.includes("package.json");
  const hasServer = Boolean(serverEntryFile || hasPackage);
  const fullyReviewed = isMissionFullyReviewed(mission);
  const ready = hasApp && fullyReviewed && (!requirements.requiresBackend || hasServer);
  const deployment = getMissionDeployment(data, mission.id);
  const appDelivery = {
    status: ready ? "ready" : hasApp && fullyReviewed && requirements.requiresBackend && !hasServer ? "needs_backend" : hasApp ? "pending_review" : mission.codeArtifact ? "missing_entry" : "waiting",
    mode: requirements.mode,
    requiresBackend: requirements.requiresBackend,
    hasApp: ready,
    artifactHasApp: hasApp,
    hasServer,
    serverEntryFile,
    hasPackage,
    allAgentsDone: fullyReviewed,
    appUrl: ready ? `/outputs/${encodeURIComponent(mission.id)}/` : "",
    outputDir,
    entryFile: hasApp ? "index.html" : "",
    fileCount: files.length,
    files: files.slice(0, 8),
    deployment,
    publicUrl: deployment?.publicUrl || "",
    adminUrl: deployment?.adminUrl || "",
  };
  if (hasGraphicArtifact && !hasVideoArtifact) {
    const graphicReviewed = isGraphicMissionReviewed(mission);
    const graphicStatus = existingDelivery.status === "blocked" || existingDelivery.status === "failed"
      ? existingDelivery.status
      : graphicReviewed ? "ready" : "pending_review";
    const graphicImageFileName = existingDelivery.graphicImageFileName || graphicArtifact.artifactFileName || path.basename(graphicImagePath);
    const graphicSvgFileName = existingDelivery.graphicSvgFileName || graphicArtifact.svgFileName || (graphicSvgPath ? path.basename(graphicSvgPath) : "");
    const graphicPngFileName = existingDelivery.graphicPngFileName || graphicArtifact.pngFileName || (hasGraphicPngArtifact ? path.basename(graphicPngPath) : "");
    const graphicImageUrl = existingDelivery.graphicImageUrl || graphicArtifact.artifactUrl || `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(graphicImageFileName)}`;
    return {
      ...appDelivery,
      ...existingDelivery,
      status: graphicStatus,
      outputDir,
      fileCount: files.length,
      files: files.slice(0, 8),
      hasGraphic: graphicReviewed,
      artifactHasGraphic: true,
      generatedAt: existingDelivery.generatedAt || graphicArtifact.generatedAt || mission.codeArtifact?.generatedAt || mission.updatedAt || now(),
      graphicImagePath,
      graphicImageFileName,
      graphicImageUrl,
      graphicImageBytes: existingDelivery.graphicImageBytes || graphicArtifact.bytes || fs.statSync(graphicImagePath).size,
      graphicSvgPath: graphicSvgPath || (String(existingDelivery.graphicPrimaryFormat || graphicArtifact.format || "").toLowerCase() === "svg" ? graphicImagePath : ""),
      graphicSvgFileName,
      graphicSvgUrl: graphicSvgFileName ? (existingDelivery.graphicSvgUrl || graphicArtifact.svgUrl || `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(graphicSvgFileName)}`) : "",
      graphicSvgBytes: graphicSvgFileName ? (existingDelivery.graphicSvgBytes || graphicArtifact.svgBytes || fs.statSync(graphicSvgPath || graphicImagePath).size) : 0,
      graphicPngPath: hasGraphicPngArtifact ? graphicPngPath : "",
      graphicPngFileName,
      graphicPngUrl: graphicPngFileName ? (existingDelivery.graphicPngUrl || graphicArtifact.pngUrl || `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(graphicPngFileName)}`) : "",
      graphicPngBytes: hasGraphicPngArtifact ? (existingDelivery.graphicPngBytes || graphicArtifact.pngBytes || fs.statSync(graphicPngPath).size) : 0,
      graphicManifestPath: existingDelivery.graphicManifestPath || graphicArtifact.manifestPath || "",
      graphicManifestFileName: existingDelivery.graphicManifestFileName || graphicArtifact.manifestFileName || "",
      graphicManifestUrl: existingDelivery.graphicManifestUrl || graphicArtifact.manifestUrl || "",
      graphicRuntime: existingDelivery.graphicRuntime || graphicArtifact.renderer || "image_generation",
      graphicFormat: existingDelivery.graphicFormat || existingDelivery.graphicPrimaryFormat || graphicArtifact.format || path.extname(graphicImageFileName).slice(1) || "image",
    };
  }
  if (!hasVideoArtifact) return appDelivery;
  const videoFileName = existingDelivery.videoFileName || videoArtifact.fileName || path.basename(videoPath);
  return {
    ...appDelivery,
    ...existingDelivery,
    status: existingDelivery.status || "local_ready",
    outputDir,
    fileCount: files.length,
    files: files.slice(0, 8),
    hasVideo: true,
    artifactHasVideo: true,
    videoPath,
    videoFileName,
    videoUrl: existingDelivery.videoUrl || videoArtifact.url || `/outputs/${encodeURIComponent(mission.id)}/${encodeURIComponent(videoFileName)}`,
    videoBytes: existingDelivery.videoBytes || videoArtifact.bytes || fs.statSync(videoPath).size,
    videoRuntime: existingDelivery.videoRuntime || videoArtifact.runtime || "remotion",
    videoFormat: existingDelivery.videoFormat || videoArtifact.format || path.extname(videoFileName).replace(/^\./, "") || "mp4",
    videoDurationSeconds: existingDelivery.videoDurationSeconds || videoArtifact.durationSeconds || 0,
    videoRequestedDurationSeconds: existingDelivery.videoRequestedDurationSeconds || videoArtifact.requestedDurationSeconds || resolveExpectedVideoDurationSeconds(mission),
    videoDurationInFrames: existingDelivery.videoDurationInFrames || videoArtifact.durationInFrames || 0,
    videoFps: existingDelivery.videoFps || videoArtifact.fps || 0,
  };
}

function validateAppDeliverable(mission, data = {}) {
  const delivery = buildMissionDelivery(mission, data);
  const outputDir = delivery.outputDir;
  const checks = [];
  const addCheck = (title, passed, given, expected, priority = "normal") => {
    checks.push({ title, passed: Boolean(passed), given, expected, priority });
  };
  const indexPath = outputDir ? path.join(outputDir, "index.html") : "";
  const indexExists = Boolean(indexPath && fs.existsSync(indexPath));
  addCheck("搴旂敤鍏ュ彛 index.html 瀛樺湪", indexExists, indexPath || "鏃犺緭鍑虹洰锟?", "閫氳繃", "high");
  const readmePath = outputDir ? path.join(outputDir, "README.md") : "";
  addCheck("README 浜や粯璇存槑瀛樺湪", Boolean(readmePath && fs.existsSync(readmePath)), readmePath || "鏃犺緭鍑虹洰锟?", "閫氳繃", "normal");
  let html = "";
  if (indexExists) {
    html = fs.readFileSync(indexPath, "utf8");
    const refs = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)]
      .map((match) => match[1])
      .filter((ref) => !/^(https?:|data:|#|mailto:|tel:)/i.test(ref));
    const missingRefs = refs.filter((ref) => {
      const clean = ref.split(/[?#]/)[0].replace(/^\/+/, "");
      return clean && !fs.existsSync(path.join(outputDir, clean));
    });
    addCheck("椤甸潰寮曠敤璧勬簮瀛樺湪", missingRefs.length === 0, missingRefs.join(" / ") || "鏃犵己澶卞紩锟?", "閫氳繃", missingRefs.length ? "high" : "normal");
    const customerFacingFiles = listOutputFiles(outputDir).filter((file) => /\.(html|css|js|md)$/i.test(file));
    const bannedHits = [];
    for (const file of customerFacingFiles) {
      const text = fs.readFileSync(path.join(outputDir, file), "utf8");
      if (/婕旂ず鏁版嵁|鏈湴妯℃嫙|mock data|mock api|demo data/i.test(text)) bannedHits.push(file);
    }
    addCheck("瀹㈡埛鍙鏂囦欢涓嶆毚闇叉紨锟?Mock 瀛楁牱", bannedHits.length === 0, bannedHits.join(" / ") || "鏈彂锟?", "閫氳繃", bannedHits.length ? "high" : "normal");
  }
  if (delivery.requiresBackend) {
    addCheck("鍦ㄧ嚎鏀堕泦鐗堝寘鍚湇鍔＄鍏ュ彛", delivery.hasServer, delivery.serverEntryFile || "鏈彂锟?server/package", "閫氳繃", "high");
  }
  return {
    outputDir,
    checks,
    passed: checks.every((check) => check.passed),
  };
}

function enrichQaArtifactWithImageGenerationChecks(artifact, mission, data = {}) {
  const delivery = buildMissionDelivery(mission, data);
  const imagePath = delivery.graphicImagePath || delivery.graphicSvgPath || delivery.graphicPngPath || mission.codeArtifact?.graphic?.artifactPath || "";
  const manifestPath = delivery.graphicManifestPath || mission.codeArtifact?.graphic?.manifestPath || "";
  const checks = [];
  const addCheck = (title, passed, given, expected, priority = "normal") => {
    checks.push({ title, passed: Boolean(passed), given, expected, priority });
  };
  const imageExists = Boolean(imagePath && fs.existsSync(imagePath) && fs.statSync(imagePath).isFile());
  const manifestExists = Boolean(manifestPath && fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile());
  const imageBytes = imageExists ? fs.statSync(imagePath).size : 0;
  addCheck("Image artifact exists", imageExists, imagePath || "missing image path", "pass", "high");
  addCheck("Image artifact has bytes", imageBytes > 0, `${imageBytes} bytes`, "more than 0 bytes", "high");
  addCheck("Deliverable manifest exists", manifestExists, manifestPath || "missing manifest path", "pass", "normal");
  const extraTests = checks.map((check) => ({
    title: check.title,
    given: check.given,
    expected: check.passed ? "pass" : check.expected,
    priority: check.priority,
  }));
  return {
    ...artifact,
    summary: `${artifact.summary} Image generation QA: ${checks.filter((check) => check.passed).length}/${checks.length} checks passed.`,
    acceptanceTests: [...(artifact.acceptanceTests || []), ...extraTests],
    riskChecks: [
      ...(artifact.riskChecks || []),
      ...checks.filter((check) => !check.passed).map((check) => `${check.title} failed: ${check.given}`),
    ],
    graphicValidation: {
      outputDir: delivery.outputDir || "",
      imagePath,
      manifestPath,
      imageBytes,
      checks,
      passed: checks.every((check) => check.passed),
    },
  };
}

function enrichQaArtifactWithDeliveryChecks(artifact, mission, data = {}) {
  if (!artifact || missionRequiresDocumentArtifact(mission)) return artifact;
  if (missionRequiresVideoArtifact(mission)) return enrichQaArtifactWithVideoChecks(artifact, mission, data);
  if (missionRequiresGraphicArtifact(mission)) return enrichQaArtifactWithImageGenerationChecks(artifact, mission, data);
  const validation = validateAppDeliverable(mission, data);
  const extraTests = validation.checks.map((check) => ({
    title: check.title,
    given: check.given,
    expected: check.passed ? "pass" : check.expected,
    priority: check.priority,
  }));
  return {
    ...artifact,
    summary: `${artifact.summary} Delivery directory check: ${validation.checks.filter((check) => check.passed).length}/${validation.checks.length} passed.`,
    acceptanceTests: [...(artifact.acceptanceTests || []), ...extraTests],
    riskChecks: [
      ...(artifact.riskChecks || []),
      ...validation.checks.filter((check) => !check.passed).map((check) => `${check.title} failed: ${check.given}`),
    ],
    deliveryValidation: validation,
  };
}

function buildCodexCliPrompt(stageKey, mission, context, codexWorkdir) {
  const roleNotes = {
    code:
      [
        "You are the Code Agent. Build the first customer-reviewable implementation inside the Codex working directory.",
        "Create or update files only inside that working directory. Prefer a dependency-free HTML/CSS/JS app unless the existing workspace already has a framework.",
        "Do not write, move, delete, or create files outside the Codex working directory. You may read registered context.externalSkills localPath folders as read-only reference material.",
        "If mission.followUps has items, treat the newest follow-up as the current instruction and revise the existing app in place instead of creating a new project folder.",
        "Implement the core user flow from the design artifact with real user input, empty states, validation, and browser persistence where useful.",
        "Do not show customer-facing labels such as demo, mock, local mock, simulated API, seed data, 婕旂ず鏁版嵁, 鏈湴妯℃嫙, or mock 鏁版嵁 unless the founder explicitly asks for a demo.",
        "If there is no backend, implement a clean client-side data layer and describe backend integration only in README or technical notes, not in the customer-facing UI.",
        "If context.deliveryRequirements.mode is online_collection, the deliverable must include a real service layer: Node HTTP API, persistent JSON file storage or SQLite, participant share page, admin results page, duplicate-submission protection, CSV export when useful, and README run/deploy instructions. In that mode, localStorage may only store the current user's convenience state, never the canonical shared totals.",
        "If the mission uses douyin_group_digest, integrate or wrap vendor/tzfilm-Group-Digest/extract.py conceptually: native extraction is macOS-only; on Windows implement uploaded Markdown/text digest fallback and write exact macOS runner instructions.",
        "After writing files, return the implementation artifact JSON requested by the schema.",
      ].join(" "),
    qa:
      [
        "You are the QA Agent. Inspect and test the implementation inside the Codex working directory.",
        "If mission.followUps has items, focus validation on the newest follow-up and the regressions it could cause.",
        "If context.deliveryRequirements.mode is online_collection, validate multi-user submissions, persistence after refresh/restart, duplicate prevention, admin result visibility, close/lock behavior, and CSV/export integrity.",
        "Run lightweight checks when possible. You may create QA notes, test fixtures, or small fixes inside the working directory if needed.",
        "Return acceptance tests, edge cases, risk checks, regression candidates, and release gate JSON requested by the schema.",
      ].join(" "),
  };
  return [
    roleNotes[stageKey] || "You are one worker in an AI-native delivery workflow.",
    `Codex working directory: ${codexWorkdir}`,
    "Return the final answer as JSON only. The CLI is already given a JSON Schema; every required field must be present.",
    "Use Chinese for product-facing content. Keep outputs concrete enough that a small-business owner could review them.",
    "Do not include Markdown fences, explanations, or commentary outside the JSON.",
    "",
    "Mission and context:",
    JSON.stringify({ stageKey, mission, context }, null, 2),
  ].join("\n");
}

function spawnCodexExec(codexArgs, prompt, timeoutMs) {
  return new Promise((resolve, reject) => {
    const useCmdShim = process.platform === "win32" && !/\.(exe|com)$/i.test(CODEX_CLI_COMMAND);
    const command = useCmdShim ? process.env.ComSpec || "cmd.exe" : CODEX_CLI_COMMAND;
    const args = useCmdShim ? ["/d", "/c", CODEX_CLI_COMMAND, ...codexArgs] : codexArgs;
    const env = { ...process.env };
    if (CODEX_HOME) env.CODEX_HOME = CODEX_HOME;

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const child = spawn(command, args, {
      cwd: __dirname,
      env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`Codex CLI timed out after ${timeoutMs}ms.`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`Codex CLI exited with ${code}: ${tailText(stderr || stdout)}`));
        return;
      }
      resolve({ stdout, stderr, code });
    });

    child.stdin.end(prompt);
  });
}

async function callCodexCliStructured(stageKey, mission, context) {
  if (!CODEX_HOME || !fs.existsSync(path.join(CODEX_HOME, "auth.json"))) {
    throw new Error("Codex CLI is not logged in. Run `codex login` or set CODEX_HOME to the folder containing auth.json.");
  }
  const codexWorkdir = ensureMissionCodexWorkdir(mission);
  const runDir = path.join(DATA_DIR, "codex-cli-runs");
  fs.mkdirSync(runDir, { recursive: true });
  const runToken = `${Date.now()}-${stageKey}-${crypto.randomBytes(4).toString("hex")}`;
  const schemaPath = path.join(runDir, `${runToken}.schema.json`);
  const outputPath = path.join(runDir, `${runToken}.output.json`);
  fs.writeFileSync(schemaPath, JSON.stringify(stageArtifactSchema(stageKey), null, 2), "utf8");

  const codexArgs = [
    "--ask-for-approval",
    "never",
    "exec",
    "--ephemeral",
    "--skip-git-repo-check",
    "--sandbox",
    CODEX_SANDBOX,
    "--cd",
    codexWorkdir,
    "--output-schema",
    schemaPath,
    "-o",
    outputPath,
    "-",
  ];
  if (CODEX_MODEL) codexArgs.splice(2, 0, "--model", CODEX_MODEL);

  const prompt = buildCodexCliPrompt(stageKey, mission, context, codexWorkdir);
  const result = await spawnCodexExec(codexArgs, prompt, CODEX_TIMEOUT_MS);
  const finalText = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : result.stdout;
  const artifact = parseJsonObjectFromText(finalText);
  artifact._agentRunLogs = [
    `Codex CLI completed with sandbox=${CODEX_SANDBOX}`,
    `Codex output root: ${CODEX_OUTPUT_ROOT}`,
    `Codex workdir: ${codexWorkdir}`,
  ];
  const stderrTail = tailText(result.stderr, 1000);
  if (stderrTail) artifact._agentRunLogs.push(`Codex stderr: ${stderrTail}`);
  return artifact;
}

function buildCraftModelContext(mission, data = {}) {
  const missionStart = Date.parse(mission.createdAt || "") || 0;
  const isAfterMissionStart = (item) => {
    if (!missionStart) return true;
    const itemTime = Date.parse(item.createdAt || item.startedAt || item.updatedAt || "") || 0;
    return itemTime >= missionStart;
  };
  const activeRequest = getActiveMissionPrompt(mission);
  const appFocused = missionRequiresAppArtifact(mission);
  const relevantToolRuns = (data.toolRuns || [])
    .filter((run) => !run.missionId || run.missionId === mission.id)
    .filter((run) => {
      if (!appFocused) return true;
      const text = JSON.stringify({ tool: run.tool, input: run.input, output: run.output, error: run.error }).toLowerCase();
      return !/document|pdf|email|mail|smtp|watermark|approval/.test(text);
    })
    .slice(0, 8);
  const latestEvaluation = Array.isArray(data.evaluations) ? data.evaluations[0] : null;
  return {
    activeRequest,
    latestFollowUp: getActiveFollowUp(mission),
    profile: sanitizeProfileForModel(data.profile || {}),
    delivery: buildMissionDelivery(mission, data),
    tickets: (data.tickets || []).filter(isAfterMissionStart).slice(0, 8).map((ticket) => ({
      id: ticket.id,
      status: ticket.status,
      priority: ticket.priority,
      title: ticket.title,
      customerMessage: ticket.customerMessage,
      reason: ticket.reason,
      resolution: ticket.resolution,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
    })),
    latestEvaluation: latestEvaluation
      ? {
          id: latestEvaluation.id,
          createdAt: latestEvaluation.createdAt,
          total: latestEvaluation.total,
          passed: latestEvaluation.passed,
          failedResults: (latestEvaluation.results || []).filter((item) => !item.passed).slice(0, 8),
        }
      : null,
    humanLearnings: (data.knowledgeDocuments || [])
      .map(normalizeKnowledgeDocument)
      .filter((doc) => doc.source === "human_resolution")
      .slice(0, 8)
      .map((doc) => ({
        id: doc.id,
        title: doc.title,
        enabled: doc.enabled,
        question: doc.question,
        answer: doc.answer,
        tags: doc.tags,
        updatedAt: doc.updatedAt,
      })),
    inboxItems: (data.inboxItems || []).slice(0, 8).map((item) => ({
      id: item.id,
      status: item.status,
      kind: item.kind,
      from: redactEmailAddress(item.from),
      subject: item.subject,
      summary: item.summary,
      suggestedAction: item.suggestedAction,
      createdAt: item.createdAt,
    })),
    toolRuns: relevantToolRuns.map((run) => ({
      id: run.id,
      tool: run.tool,
      status: run.status,
      missionId: run.missionId,
      error: run.error,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      output: {
        action: run.output?.action,
        status: run.output?.status,
        missing: run.output?.missing,
        recipients: run.output?.recipients,
        publicUrl: run.output?.publicUrl,
      },
    })),
  };
}

async function buildRealArtifact(stageKey, mission, data) {
  if (IS_SELFTEST) return null;
  const context = {
    designArtifact: mission.designArtifact || null,
    codeArtifact: mission.codeArtifact || null,
    qaArtifact: mission.qaArtifact || null,
    deliveryRequirements: inferDeliveryRequirements(mission),
    recentTickets: (data.tickets || []).slice(0, 5),
    recentEvalFailures: (data.evaluations?.[0]?.results || []).filter((item) => !item.passed).slice(0, 10),
    craftSignals: stageKey === "cs" ? buildCraftModelContext(mission, data) : null,
    externalSkills: externalSkillRegistryForModel(),
  };
  let provider = "";
  let model = "";
  let raw = null;
  if (stageKey === "cs" && (CRAFT_PROVIDER === "deepseek" || AI_PROVIDER === "deepseek")) {
    provider = "deepseek";
    model = DEEPSEEK_MODEL;
    raw = await withModelGateway(data, {
      provider,
      model,
      label: `${stageKey}_artifact`,
      reason: `worker_${stageKey}`,
      missionId: mission.id,
      user: JSON.stringify({ stageKey, mission, context }),
      schema: stageArtifactSchema(stageKey),
    }, () => callDeepSeekStructured(stageKey, mission, context));
  } else if (stageKey === "design" && (DESIGN_PROVIDER === "deepseek" || AI_PROVIDER === "deepseek")) {
    provider = "deepseek";
    model = DEEPSEEK_MODEL;
    raw = await withModelGateway(data, {
      provider,
      model,
      label: `${stageKey}_artifact`,
      reason: `worker_${stageKey}`,
      missionId: mission.id,
      user: JSON.stringify({ stageKey, mission, context }),
      schema: stageArtifactSchema(stageKey),
    }, () => callDeepSeekStructured(stageKey, mission, context));
  } else if (stageKey === "cs" && (CRAFT_PROVIDER === "gemini" || AI_PROVIDER === "gemini")) {
    provider = "gemini";
    model = GEMINI_MODEL;
    raw = await withModelGateway(data, {
      provider,
      model,
      label: `${stageKey}_artifact`,
      reason: `worker_${stageKey}`,
      missionId: mission.id,
      user: JSON.stringify({ stageKey, mission, context }),
      schema: stageArtifactSchema(stageKey),
    }, () => callGeminiStructured(stageKey, mission, context));
  } else if (stageKey === "design" && (DESIGN_PROVIDER === "gemini" || AI_PROVIDER === "gemini")) {
    provider = "gemini";
    model = GEMINI_MODEL;
    raw = await withModelGateway(data, {
      provider,
      model,
      label: `${stageKey}_artifact`,
      reason: `worker_${stageKey}`,
      missionId: mission.id,
      user: JSON.stringify({ stageKey, mission, context }),
      schema: stageArtifactSchema(stageKey),
    }, () => callGeminiStructured(stageKey, mission, context));
  } else if (AI_PROVIDER === "openai") {
    provider = "openai";
    model = OPENAI_MODEL;
    raw = await withModelGateway(data, {
      provider,
      model,
      label: `${stageKey}_artifact`,
      reason: `worker_${stageKey}`,
      missionId: mission.id,
      user: JSON.stringify({ stageKey, mission, context }),
      schema: stageArtifactSchema(stageKey),
    }, () => callOpenAiStructured(stageKey, mission, context));
  } else if (AI_PROVIDER === "codex-cli" && CODEX_CLI_STAGES.has(stageKey)) {
    provider = "codex-cli";
    model = CODEX_MODEL || "codex-default";
    raw = await callCodexCliStructured(stageKey, mission, context);
  } else {
    return null;
  }
  const agentRunLogs = Array.isArray(raw._agentRunLogs) ? raw._agentRunLogs : [];
  delete raw._agentRunLogs;
  const base = {
    id: id(stageKey),
    missionId: mission.id,
    generatedAt: now(),
    provider,
    model,
  };
  if (agentRunLogs.length) base._agentRunLogs = agentRunLogs;
  if (stageKey === "qa") {
    return {
      ...base,
      ...raw,
      sourceArtifacts: {
        design: Boolean(mission.designArtifact),
        codeApis: mission.codeArtifact?.apiRoutes?.length || 0,
        codeModels: mission.codeArtifact?.dataModels?.length || 0,
      },
      regressionCandidates: (raw.regressionCandidates || []).map(normalizeEvalCase),
    };
  }
  if (stageKey === "cs") {
    return {
      ...base,
      ...raw,
      scanCadence: "On demand",
      sourceWindow: {
        tickets: data.tickets?.length || 0,
        openTickets: (data.tickets || []).filter((ticket) => ticket.status === "open").length,
        handoffRuns: (data.workflowRuns || []).filter((run) => run.route === "handoff").length,
        evaluations: data.evaluations?.length || 0,
        humanKnowledge: (data.knowledgeDocuments || []).filter((doc) => doc.source === "human_resolution").length,
      },
    };
  }
  return { ...base, ...raw };
}

function buildVideoDesignArtifact(mission) {
  const plan = getMissionPlanForExecution(mission) || {};
  const activePrompt = getActiveMissionPrompt(mission) || mission.founderInput || "";
  const storyboard = resolveProductVideoStoryboard({
    videoBrief: plan.videoBrief || {},
    currentRequest: activePrompt,
    prompt: activePrompt,
    missionTitle: plan.missionTitle || mission.title || "",
    title: plan.missionTitle || mission.title || "",
    subtitle: plan.understanding || plan.ceoReply || mission.goal || "",
    ownerVisibleSummary: plan.ceoReply || "",
    understanding: plan.understanding || "",
    tasks: plan.tasks || [],
    deliverables: plan.deliverables || [],
  });
  return {
    id: id("video_design"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${storyboard.title} Video Storyboard`,
    summary: `Design Agent created a storyboard contract for ${storyboard.title}; Code/remotion_video must render these scenes, not a fixed template.`,
    videoBrief: plan.videoBrief || {},
    videoStoryboard: storyboard.scenes,
    userFlow: [
      "CEO defines the video objective and audience.",
      "Design produces scene-by-scene storyboard and visual direction.",
      "Code renders MP4 from the storyboard contract.",
      "QA validates duration, playback, and content match.",
      "CS only notifies or sends the verified MP4.",
    ],
    screens: storyboard.scenes.map((scene, index) => ({
      name: `${index + 1}. ${scene.title}`,
      purpose: scene.body,
      sections: [scene.kicker, scene.visualType, ...(scene.cards || [])],
    })),
    components: [
      "Scene storyboard",
      "Motion direction",
      "Visual type",
      "Cards/key points",
      "Duration and QA checks",
    ],
    states: ["storyboard_ready", "rendering", "qa_checking", "ready"],
    wireframe: storyboard.scenes.map((scene, index) => ({
      label: `${index + 1}. ${scene.kicker}`,
      blocks: [
        { title: scene.title, hint: scene.visualType },
        { title: scene.body, hint: scene.motion || "motion" },
        ...scene.cards.map((card) => ({ title: card, hint: "card" })),
      ],
    })),
    handoffToCode: [
      "Render MP4 with remotion_video using videoBrief/storyboard from the CEO MissionPlan.",
      "Do not use a hard-coded workbench or product-specific template.",
      "Register the rendered MP4 as the deliverable only after QA validates duration and content match.",
    ],
  };
}

const missionPlanArtifactHandlers = [
  {
    id: "video_deliverable",
    applies: (mission) => missionRequiresVideoArtifact(mission),
    build: {
      design: (mission) => buildVideoDesignArtifact(mission),
      code: (mission) => buildMissionPlanCodeArtifact(mission),
      qa: (mission, data) => enrichQaArtifactWithVideoChecks(buildMissionPlanQaArtifact(mission), mission, data),
      cs: (mission, data) => buildMissionPlanCsArtifact(mission, data),
    },
  },
  {
    id: "document_deliverable",
    applies: (mission) => missionRequiresDocumentArtifact(mission),
    build: {
      design: (mission) => buildMissionPlanDesignArtifact(mission),
      code: (mission, data) => buildDocumentCodeArtifact(mission, data),
      qa: (mission, data) => {
        if (!mission.codeArtifact) mission.codeArtifact = buildDocumentCodeArtifact(mission, data);
        return buildDocumentQaArtifact(mission);
      },
      cs: (mission, data) => buildDocumentCsArtifact(mission, data),
    },
  },
  {
    id: "watch_deliverable",
    applies: (mission) => missionRequiresWatchArtifact(mission),
    build: {
      design: (mission) => buildWatchDesignArtifact(mission),
      code: (mission) => buildWatchCodeArtifact(mission),
      qa: (mission) => buildWatchQaArtifact(mission),
      cs: (mission, data) => buildWatchCsArtifact(mission, data),
    },
  },
  {
    id: "generic_mission_plan",
    applies: (mission) => missionHasExecutionPlan(mission),
    build: {
      design: (mission) => buildMissionPlanDesignArtifact(mission),
      code: (mission) => buildMissionPlanCodeArtifact(mission),
      qa: (mission, data) => enrichQaArtifactWithDeliveryChecks(buildMissionPlanQaArtifact(mission), mission, data),
      cs: (mission, data) => buildMissionPlanCsArtifact(mission, data),
    },
  },
];

function getMissionPlanArtifactHandler(mission = {}) {
  if (!missionHasExecutionPlan(mission)) {
    const error = new Error("CEO MissionPlan is required before building worker artifacts.");
    error.statusCode = 409;
    error.code = "MISSION_PLAN_REQUIRED";
    throw error;
  }
  const handler = missionPlanArtifactHandlers.find((item) => item.applies(mission));
  if (!handler) {
    const error = new Error("No artifact handler matched the CEO MissionPlan deliverables.");
    error.statusCode = 409;
    error.code = "MISSION_PLAN_ARTIFACT_HANDLER_MISSING";
    error.missionPlan = getMissionPlanForExecution(mission);
    throw error;
  }
  return handler;
}

function buildLocalStageArtifact(stageKey, mission, data) {
  const normalizedStage = normalizeDispatchStage(stageKey);
  const handler = getMissionPlanArtifactHandler(mission);
  const build = handler?.build?.[normalizedStage];
  if (!build) throw new Error(`Unknown stage: ${stageKey}`);
  const artifact = build(mission, data);
  if (artifact && typeof artifact === "object") {
    artifact.executorHandler = handler.id;
  }
  return artifact;
}

async function buildStageArtifact(stageKey, mission, data) {
  const handler = getMissionPlanArtifactHandler(mission);
  const normalizedStage = normalizeDispatchStage(stageKey);
  if (missionRequiresVideoArtifact(mission)) {
    if (normalizedStage === "code") return buildVideoCodeArtifact(mission);
    if (normalizedStage === "qa") {
      if (!mission.codeArtifact) mission.codeArtifact = buildVideoCodeArtifact(mission);
      return enrichQaArtifactWithVideoChecks(buildMissionPlanQaArtifact(mission), mission, data);
    }
    if (normalizedStage === "cs") return buildMissionPlanCsArtifact(mission, data);
    if (normalizedStage === "design") return buildMissionPlanDesignArtifact(mission);
  }
  if (missionNeedsDocumentUnderstanding(mission)) {
    if (normalizedStage === "code") return buildDocumentCodeArtifactForStage(mission, data);
    if (normalizedStage === "qa") {
      if (!mission.codeArtifact) mission.codeArtifact = await buildDocumentCodeArtifactForStage(mission, data);
      return buildDocumentQaArtifact(mission);
    }
    if (normalizedStage === "cs") return buildDocumentCsArtifact(mission, data);
    if (normalizedStage === "design") return buildMissionPlanDesignArtifact(mission);
  }
  if (handler.id === "document_deliverable") {
    const normalizedStage = normalizeDispatchStage(stageKey);
    if (normalizedStage === "code") return buildDocumentCodeArtifactForStage(mission, data);
    if (normalizedStage === "qa") {
      if (!mission.codeArtifact) mission.codeArtifact = await buildDocumentCodeArtifactForStage(mission, data);
      return buildDocumentQaArtifact(mission);
    }
    if (normalizedStage === "cs") return buildDocumentCsArtifact(mission, data);
    return buildLocalStageArtifact(stageKey, mission, data);
  }
  if (handler.id !== "generic_mission_plan") {
    return buildLocalStageArtifact(stageKey, mission, data);
  }
  const realArtifact = await buildRealArtifact(stageKey, mission, data);
  if (realArtifact) return realArtifact;
  return buildLocalStageArtifact(stageKey, mission, data);
}


function parseJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 12_000_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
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

function parseUrlEncodedBody(text = "") {
  return Object.fromEntries(new URLSearchParams(String(text || "")));
}

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, {
    ...headers,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message, details = {}) {
  sendJson(res, status, { error: message, ...details });
}

const CLOUD_CONTROL_PLANE_PROXY_PREFIXES = [
  "/api/auth/",
  "/api/account/",
  "/api/billing/",
  "/api/admin/",
  "/api/model-gateway/",
  "/api/control-plane/",
];

function cloudControlPlaneBaseUrl(env = process.env) {
  return String(env.CLOUD_CONTROL_PLANE_URL || "").replace(/\/+$/, "");
}

function isLoopbackControlPlaneUrl(value = "") {
  try {
    const parsed = new URL(value);
    return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function shouldAutoForwardLocalAdminToken(req = {}, env = process.env) {
  if (!String(req.url || "").startsWith("/api/admin/")) return false;
  if (String(env.NODE_ENV || "").toLowerCase() === "production") return false;
  if (String(env.DESKTOP_RUNTIME || "") !== "1") return false;
  if (String(env.CLOUD_ADMIN_TOKEN_AUTO_FORWARD || "1") === "0") return false;
  return isLoopbackControlPlaneUrl(cloudControlPlaneBaseUrl(env));
}

function cloudControlPlaneForwardHeaders(req = {}, extra = {}, env = process.env) {
  const headers = {};
  const source = req.headers || {};
  for (const name of ["content-type", "authorization", "cookie", "x-session-token", "x-admin-token"]) {
    if (source[name]) headers[name] = source[name];
  }
  if (shouldAutoForwardLocalAdminToken(req, env) && !headers["x-admin-token"] && !headers.authorization) {
    const localAdminToken = String(env.CLOUD_ADMIN_TOKEN || env.ADMIN_TOKEN || "").trim();
    if (localAdminToken) headers["x-admin-token"] = localAdminToken;
  }
  return { ...headers, ...extra };
}

function shouldProxyToCloudControlPlane(pathname = "", env = process.env) {
  if (!cloudControlPlaneBaseUrl(env)) return false;
  return CLOUD_CONTROL_PLANE_PROXY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

async function proxyToCloudControlPlane(req, res) {
  const baseUrl = cloudControlPlaneBaseUrl(process.env);
  if (!baseUrl) return false;
  const rawBody = req.method === "GET" || req.method === "HEAD" ? undefined : await parseRawBody(req);
  const upstream = await fetch(`${baseUrl}${req.url}`, {
    method: req.method,
    headers: cloudControlPlaneForwardHeaders(req, {}, process.env),
    body: rawBody === undefined ? undefined : rawBody,
  });
  const text = await upstream.text();
  const responseHeaders = {
    "Content-Type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
  const setCookie = upstream.headers.get("set-cookie");
  if (setCookie) responseHeaders["Set-Cookie"] = setCookie;
  res.writeHead(upstream.status, responseHeaders);
  res.end(text);
  return true;
}

async function fetchCloudControlPlaneJson(pathname = "", req = {}, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || global.fetch;
  const baseUrl = cloudControlPlaneBaseUrl(env);
  if (!baseUrl || !fetchImpl) {
    const error = new Error("Cloud control plane is not configured");
    error.statusCode = 503;
    error.code = "CLOUD_CONTROL_PLANE_NOT_CONFIGURED";
    throw error;
  }
  const response = await fetchImpl(`${baseUrl}${pathname}`, {
    method: "GET",
    headers: cloudControlPlaneForwardHeaders(req, { Accept: "application/json" }, env),
  });
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }
  if (!response.ok) {
    const error = new Error(payload.error || `Cloud control plane request failed: ${response.status}`);
    error.statusCode = response.status;
    error.code = payload.code || "CLOUD_CONTROL_PLANE_REQUEST_FAILED";
    error.details = payload.details || {};
    throw error;
  }
  return payload;
}

function assertAdminRequest(req) {
  const configuredToken = String(process.env.ADMIN_TOKEN || ADMIN_TOKEN || "").trim();
  if (!configuredToken) return { actor: "local_admin" };
  const headerToken = String(req.headers["x-admin-token"] || "").trim();
  const auth = String(req.headers.authorization || "").trim();
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (headerToken === configuredToken || bearer === configuredToken) return { actor: "admin" };
  const error = new Error("Admin token is required");
  error.statusCode = 401;
  error.code = "ADMIN_AUTH_REQUIRED";
  throw error;
}

function recordStep(data, runId, stepName, input, output, startedAt, modelCost = 0) {
  const endedAt = Date.now();
  const step = {
    id: id("step"),
    runId,
    stepName,
    input,
    output,
    status: "completed",
    latencyMs: endedAt - startedAt,
    modelCost,
    errorMessage: null,
    createdAt: now(),
  };
  data.workflowSteps.unshift(step);
  return step;
}

function createRun(data, conversationId, messageId) {
  const run = {
    id: id("run"),
    conversationId,
    triggerMessageId: messageId,
    status: "running",
    currentStep: "receive_message",
    route: null,
    startedAt: now(),
    endedAt: null,
  };
  data.workflowRuns.unshift(run);
  return run;
}

function extractTerms(text) {
  const stopTerms = new Set(["璇剧▼", "浣犱滑", "鎴戜滑", "鍏徃", "鍙互", "鏄惁", "璇烽棶", "鏈夊悧", "浼氬悧", "浠€锟?", "澶氬皯"]);
  const clean = String(text || "")
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9]+/gu, " ");
  const parts = clean.split(/\s+/).filter(Boolean);
  const chinesePairs = [];
  for (const part of parts) {
    if (/[\p{Script=Han}]/u.test(part)) {
      for (let i = 0; i < part.length - 1; i += 1) {
        chinesePairs.push(part.slice(i, i + 2));
      }
    }
  }
  return [...new Set([...parts, ...chinesePairs])].filter((term) => term.length > 1 && !stopTerms.has(term));
}

function normalizeMatchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[,.!?;:'"()[\]{}<>]+/g, "");
}

function normalizeList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || "").trim()).filter(Boolean);
  }
  return String(value || "")
    .split(/[锟?"]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeEvalCase(testCase = {}) {
  return {
    ...testCase,
    id: String(testCase.id || id("eval")).trim(),
    question: String(testCase.question || "").trim(),
    expectedIntent: String(testCase.expectedIntent || "general").trim() || "general",
    expectedRoute: testCase.expectedRoute === "handoff" ? "handoff" : "auto_reply",
    expectedReplyIncludes: normalizeList(testCase.expectedReplyIncludes),
    setupKnowledge: Array.isArray(testCase.setupKnowledge) ? testCase.setupKnowledge : undefined,
  };
}

function cloneDefaultEvalCases() {
  return evalCases.map((testCase) => normalizeEvalCase(JSON.parse(JSON.stringify(testCase))));
}

function getEvaluationCases(data) {
  const cases = Array.isArray(data.evaluationCases) && data.evaluationCases.length
    ? data.evaluationCases
    : evalCases;
  return cases.map(normalizeEvalCase);
}

function ensureEditableEvalCases(data) {
  if (!Array.isArray(data.evaluationCases)) {
    data.evaluationCases = cloneDefaultEvalCases();
  } else {
    data.evaluationCases = data.evaluationCases.map(normalizeEvalCase);
  }
  return data.evaluationCases;
}

function normalizeKnowledgeDocument(doc = {}) {
  const tags = normalizeList(doc.tags);
  const aliases = normalizeList(doc.aliases);
  let title = String(doc.title || "").trim();
  const type = String(doc.type || "FAQ").trim() || "FAQ";
  const source =
    String(doc.source || "").trim() ||
    (type === "Human Resolution" || tags.includes("浜哄伐娌夋穩") ? "human_resolution" : "manual");
  const status = String(doc.status || "active").trim() === "inactive" ? "inactive" : "active";
  let question = String(doc.question || "").trim();
  let answer = String(doc.answer || "").trim();
  let content = String(doc.content || "").trim();

  if ((!question || !answer) && type === "Human Resolution") {
    const legacyMatch = content.match(/customer question[:：]\s*([\s\S]*?)\s*human reply[:：]\s*([\s\S]*)/i);
    if (legacyMatch) {
      question = question || legacyMatch[1].trim();
      answer = answer || legacyMatch[2].trim();
    }
  }

  if (!content && question && answer) {
    content = `闂${question}\n绛旀${answer}`;
  }
  if (!title && question) {
    title = `FAQ${question.slice(0, 20)}`;
  }

  return {
    ...doc,
    title: title || "鏈懡鍚嶇煡锟?",
    type,
    source,
    status,
    tags,
    aliases,
    question,
    answer,
    content,
    updatedAt: doc.updatedAt || now(),
  };
}

function splitSentences(text, fallback = []) {
  const sentences = String(text || "")
    .split(/[銆傦紒锟??锟?\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  return sentences.length ? sentences : fallback;
}

function pickBusinessDomain(text) {
  const rules = [
    ["绛惧埌灏忕▼搴?", ["绛惧埌", "鎵撳崱", "鑰冨嫟", "琛ョ", "浜岀淮鐮佺锟?", "瀹氫綅绛惧埌"]],
    ["鎴夸骇涓粙", ["鎴夸骇", "鎴挎簮", "鐪嬫埧", "缁忕邯锟?", "涓粙"]],
    ["鏁欒偛鍩硅", ["璇剧▼", "鍩硅", "瀛﹀憳", "寮€锟?", "璇曞惉"]],
    ["鍋ヨ韩绉佹暀", ["鍋ヨ韩", "绉佹暀", "浼氬憳", "璁粌", "浣撴祴"]],
    ["鏈湴鐢熸椿鏈嶅姟", ["闂ㄥ簵", "棰勭害", "鍒板簵", "鏈嶅姟", "瀹㈡埛"]],
    ["B2B 鏈嶅姟", ["浼佷笟", "鍚堝悓", "閿€锟?", "绾跨储", "瀹㈡埛"]],
  ];
  const matched = rules.find(([, keywords]) => keywords.some((keyword) => text.includes(keyword)));
  return matched ? matched[0] : "涓皬浼佷笟涓氬姟娴佺▼";
}

function isCheckinMission(value) {
  const text = typeof value === "string"
    ? value
    : [value?.domain, value?.title, value?.goal, value?.founderInput].filter(Boolean).join(" ");
  return /绛惧埌|鎵撳崱|鑰冨嫟|琛ョ|浜岀淮鐮佺鍒皘瀹氫綅绛惧埌/.test(String(text || ""));
}

function shouldUseLegacyCheckinTemplate(mission = {}) {
  void mission;
  return false;
}

function isWatchMission(value) {
  void value;
  return false;
}

function inferMissionTitle(prompt, domain) {
  const clean = String(prompt || "").replace(/\s+/g, " ").trim();
  if (clean.length <= 24) return clean || `${domain} Agent workflow`;
  return `${domain}${clean.slice(0, 22)}...`;
}

function inferMissionInputs(prompt, domain) {
  const base = ["瀹㈡埛鍘熷闇€锟?", "涓氬姟涓婁笅锟?", "浜哄伐澶勭悊瑙勫垯"];
  if (domain === "绛惧埌灏忕▼搴?" || isCheckinMission(prompt)) {
    return ["鎴愬憳韬唤", "绛惧埌鍦烘櫙", "绛惧埌鏃堕棿瑙勫垯", "瀹氫綅/浜岀淮鐮佹牎锟?", "琛ョ瀹℃壒瑙勫垯", "閫氱煡瀵硅薄"];
  }
  if (domain === "鎴夸骇涓粙") return ["瀹㈡埛棰勭畻", "鎰忓悜鍖哄煙", "鎴峰瀷瑕佹眰", "閫氬嫟瑕佹眰", "鐪嬫埧鏃堕棿"];
  if (domain === "鏁欒偛鍩硅") return ["璇剧▼鎰忓悜", "瀛︿範鍩虹", "棰勭畻", "涓婅鏃堕棿", "鎶ュ悕鐘讹拷?"];
  if (domain === "鍋ヨ韩绉佹暀") return ["璁粌鐩爣", "韬綋鍩虹", "鍙缁冩椂锟?", "棰勭畻", "鍘嗗彶浼ょ梾"];
  if (/鍚堝悓|鍙戠エ|瀵瑰叕/.test(prompt)) return ["瀹㈡埛韬唤", "鍚堝悓闇€锟?", "寮€绁ㄤ俊锟?", "浠樻鏂瑰紡", "瀹℃壒锟?"];
  return base;
}

function inferMissionOutputs(prompt, domain) {
  if (domain === "绛惧埌灏忕▼搴?" || isCheckinMission(prompt)) {
    return ["绛惧埌鎴愬姛璁板綍", "寮傚父绛惧埌鎻愰啋", "绛惧埌缁熻鎶ヨ〃", "琛ョ瀹℃壒浠诲姟", "绠＄悊鍛樺鍑烘暟锟?"];
  }
  if (domain === "鎴夸骇涓粙") return ["瀹㈡埛鐢诲儚", "鎴挎簮绛涢€夋潯锟?", "缂哄け淇℃伅杩介棶", "楂樻剰鍚戣窡杩涙彁锟?"];
  if (domain === "鏁欒偛鍩硅") return ["璇剧▼鎺ㄨ崘", "鎶ュ悕绛旂枒", "璇曞惉瀹夋帓", "杞汉宸ュ垽锟?"];
  if (domain === "鍋ヨ韩绉佹暀") return ["璁粌鐩爣鎽樿", "璇剧▼鎺ㄨ崘", "棰勭害寤鸿", "椋庨櫓鎻愰啋"];
  return ["缁撴瀯鍖栧鎴烽渶锟?", "鑷姩鍖栧鐞嗘锟?", "浜哄伐浠嬪叆鏉′欢", "瀹㈡埛浜や粯璇存槑"];
}

function inferAcceptanceCriteria(prompt, inputs, outputs) {
  const criteria = isCheckinMission(prompt)
    ? [
        "鐢ㄦ埛鑳藉湪灏忕▼搴忓唴鐪嬪埌浠婃棩绛惧埌鐘舵€佸苟瀹屾垚涓€閿锟?",
        "绯荤粺鑳芥牎楠屾垚鍛樿韩浠姐€佺鍒版椂闂淬€佸畾浣嶈寖鍥存垨浜岀淮鐮佹湁鏁堬拷?",
        "閲嶅绛惧埌銆佽秴鏃剁鍒般€佽秺鐣岀鍒板繀椤昏鎷︽埅骞剁粰鍑烘槑纭師锟?",
        "寮傚父绛惧埌鑳借繘鍏ヨˉ绛剧敵璇锋垨浜哄伐瀹℃壒娴佺▼",
      ]
    : [
    `鑳戒粠鍘熷杈撳叆涓彁鍙栵細${inputs.slice(0, 4).join(" / ")}`,
    `鑳戒骇鍑猴細${outputs.slice(0, 3).join(" / ")}`,
    "鍏抽敭淇℃伅缂哄け鏃惰兘鐢熸垚杩介棶锛岃€屼笉鏄紪閫犵瓟锟?",
    "娑夊強楂橀闄┿€佸悎鍚屻€侀€€娆俱€佹壙璇烘垨鎶曡瘔鏃惰兘杞汉锟?",
      ];
  if (/寰俊|璇煶|鑱婂ぉ/.test(prompt)) criteria.unshift("鑳藉鐞嗚亰澶╂垨璇煶杞枃瀛楀悗鐨勯潪缁撴瀯鍖栬緭锟?");
  if (/bug|淇|鎶ラ敊/.test(prompt)) criteria.unshift("鑳藉鐜伴棶棰樺苟鐢熸垚鍙墽琛岀殑 bug report");
  return [...new Set(criteria)].slice(0, 5);
}

function buildWorkerTasks(mission) {
  const sharedContext = `Mission: ${mission.goal}\nDomain: ${mission.domain}\nFounder input: ${mission.founderInput}`;
  const missionPlan = getMissionPlanForExecution(mission);
  const missionPlanOrders = workOrdersFromMissionPlan(missionPlan);
  if (!missionPlan) return [];
  return missionPlanOrders.map((order) => ({
    id: id("worker"),
    agent: order.agent,
    role: order.role,
    toolHint: getAgentCapability(order.stageKey)?.outputContract || "",
    status: "waiting",
    taskGoal: order.goal,
    context: [
      sharedContext,
      `MissionPlan: ${missionPlan.missionTitle || mission.title || ""}`,
      `CEO understanding: ${missionPlan.understanding || mission.goal || ""}`,
      `Depends on: ${order.dependsOn.join(" / ") || "none"}`,
    ].join("\n"),
    acceptanceCriteria: order.acceptanceCriteria,
    output: [],
  }));
}

function buildCheckinDesignArtifact(mission) {
  const screens = [
    {
      name: "浠婃棩绛惧埌",
      purpose: "鎴愬憳鎵撳紑灏忕▼搴忓悗鐩存帴鐪嬪埌浠婂ぉ鐨勭鍒扮姸鎬侊紝骞跺畬鎴愪竴閿鍒帮拷?",
      sections: [
        "浠婃棩鐘舵€佸崱锛氭湭绛惧埌/宸茬锟?杩熷埌/寮傚父",
        "涓€閿鍒版寜锟?",
        "瀹氫綅鎴栦簩缁寸爜鏍￠獙鐘讹拷?",
        "绛惧埌瑙勫垯璇存槑锛氭椂闂淬€佸湴鐐广€佺彮锟?",
        "寮傚父鎻愮ず涓庤ˉ绛惧叆锟?",
      ],
    },
    {
      name: "绛惧埌璁板綍",
      purpose: "鎴愬憳鏌ョ湅鑷繁鐨勭鍒板巻鍙层€佸紓甯歌褰曞拰琛ョ瀹℃壒杩涘害锟?",
      sections: [
        "鏈懆绛惧埌鏃ュ巻",
        "璁板綍鍒楄〃锛氭椂闂淬€佸湴鐐广€佺姸锟?",
        "寮傚父绛涢€夛細杩熷埌/缂哄嫟/瓒婄晫",
        "琛ョ鐢宠鍏ュ彛",
        "瀹℃壒鐘舵€佹椂闂寸嚎",
      ],
    },
    {
      name: "绠＄悊鍛樼湅鏉?",
      purpose: "绠＄悊鍛橀厤缃鍒拌鍒欙紝鏌ョ湅瀹炴椂绛惧埌鍚嶅崟锛屽苟澶勭悊寮傚父涓庤ˉ绛撅拷?",
      sections: [
        "绛惧埌瑙勫垯閰嶇疆锛氭椂闂淬€佸湴鐐广€佷簩缁寸爜",
        "瀹炴椂缁熻锛氬簲锟?宸插埌/杩熷埌/缂哄嫟",
        "寮傚父鍚嶅崟涓庡鐞嗗姩锟?",
        "琛ョ瀹℃壒闃熷垪",
        "瀵煎嚭鎶ヨ〃鎸夐挳",
      ],
    },
  ];

  return {
    id: id("design"),
    missionId: mission.id,
    generatedAt: now(),
    title: "绛惧埌灏忕▼搴忎綆淇濈湡鍘熷瀷",
    summary:
      "鍥寸粫寰俊灏忕▼搴忕鍒板満鏅敓锟?3 涓牳蹇冮〉闈細鎴愬憳浠婃棩绛惧埌銆佷釜浜虹鍒拌褰曘€佺鐞嗗憳绛惧埌鐪嬫澘銆傜涓€鐗堥噸鐐归獙璇佺鍒扮姸鎬併€佹牎楠岃鍒欍€佸紓甯歌ˉ绛惧拰缁熻瀵煎嚭闂幆锟?",
    userFlow: [
      "鎴愬憳鎵撳紑灏忕▼搴忓苟瀹屾垚寰俊韬唤璇嗗埆",
      "绯荤粺璇诲彇浠婃棩绛惧埌瑙勫垯鍜屾垚鍛樼姸锟?",
      "鎴愬憳鐐瑰嚮绛惧埌锛岀郴缁熸牎楠屾椂闂淬€佸畾浣嶆垨浜岀淮锟?",
      "绛惧埌鎴愬姛鍐欏叆璁板綍锛涘紓甯稿垯鎻愮ず鍘熷洜骞惰繘鍏ヨˉ锟?",
      "绠＄悊鍛樻煡鐪嬬粺璁°€佸鎵硅ˉ绛惧苟瀵煎嚭鎶ヨ〃",
    ],
    screens,
    components: [
      "浠婃棩绛惧埌鐘舵€佸崱",
      "涓€閿鍒颁富鎸夐挳",
      "瀹氫綅/浜岀淮鐮佹牎楠屾潯",
      "绛惧埌璁板綍鍒楄〃",
      "琛ョ鐢宠琛ㄥ崟",
      "绠＄悊鍛樼粺璁℃寚锟?",
      "寮傚父鍚嶅崟琛ㄦ牸",
      "瀵煎嚭鎶ヨ〃鎸夐挳",
    ],
    states: [
      "ready锛氬綋鍓嶅湪绛惧埌鏃堕棿鍐咃紝鍙互绛惧埌",
      "checked_in锛氬凡绛惧埌锛屾樉绀虹鍒版椂闂村拰鍦扮偣",
      "late锛氳繜鍒扮鍒帮紝璁板綍寮傚父鍘熷洜",
      "out_of_range锛氬畾浣嶈秴鍑哄厑璁歌寖锟?",
      "qr_expired锛氫簩缁寸爜杩囨湡锛岄渶瑕佸埛鏂版垨鑱旂郴绠＄悊锟?",
      "makeup_pending锛氳ˉ绛剧敵璇风瓑寰呭锟?",
    ],
    wireframe: screens.map((screen, index) => ({
      label: `${index + 1}. ${screen.name}`,
      blocks: screen.sections.map((section) => ({
        title: section,
        hint: section.includes("寮傚父") || section.includes("杩熷埌") || section.includes("缂哄嫟")
          ? "鐢ㄧ孩鑹查闄╂爣锟?"
          : section.includes("绛惧埌") || section.includes("涓€锟?")
            ? "涓绘搷浣滃尯锟?"
            : section.includes("缁熻") || section.includes("瀵煎嚭")
              ? "绠＄悊鍛樺伐鍏峰尯"
              : "榛樿淇℃伅妯″潡",
      })),
    })),
    handoffToCode: [
      "鍏堝疄鐜颁粖鏃ョ鍒伴〉锛氱姸鎬佽鍙栥€佺鍒版寜閽€佹垚锟?澶辫触鐘舵€佸睍锟?",
      "鍐嶅疄鐜扮鍒拌褰曢〉锛氬垪琛ㄧ瓫閫夈€佸紓甯哥姸鎬併€佽ˉ绛剧敵锟?",
      "鏈€鍚庡疄鐜扮鐞嗗憳鐪嬫澘锛氳鍒欓厤缃€佸疄鏃剁粺璁°€佽ˉ绛惧鎵瑰拰瀵煎嚭",
    ],
  };
}

function watchPlanPresentation(mission = {}) {
  const plan = getMissionPlanForExecution(mission);
  const deliverable = missionPlanWatchDeliverable(plan) || {};
  return {
    title: deliverable.title || plan?.missionTitle || mission.title || "Watch Mission",
    rule: deliverable.watchRule || plan?.understanding || mission.goal || mission.founderInput || "",
    ownerVisibleResult: deliverable.ownerVisibleResult || "鑰佹澘姣忓ぉ鐪嬪埌鐨勪竴灞忓叧閿紓甯告竻鍗曘€?",
  };
}

function buildWatchDesignArtifact(mission) {
  const watch = watchPlanPresentation(mission);
  const title = watch.title;
  const screens = [
    {
      name: "鑰佹澘涓€灞忔竻鍗?",
      purpose: "鑰佹澘姣忓ぉ鎵撳紑鍚庡彧鐪嬫渶澶?5 鏉″叧閿闄┿€?",
      sections: ["浠婃棩椋庨櫓姒傝", "楂橀闄╀俊鍙峰垪琛?", "寤鸿鍔ㄤ綔鎸夐挳", "瀵煎嚭/澶嶅埗鍏ュ彛"],
    },
    {
      name: "鐩戞帶浠诲姟鍒楄〃",
      purpose: "鏌ョ湅鎵€鏈夐暱鏈熻繍琛岀殑 Watch Mission銆?",
      sections: ["浠诲姟鐘舵€?", "鏁版嵁婧?", "鎵弿鑺傚", "鏈€杩戞姤鍛?"],
    },
    {
      name: "淇″彿璇︽儏",
      purpose: "灞曞紑鏌愭潯椋庨櫓淇″彿锛屾煡鐪嬭瘉鎹拰澶勭悊寤鸿銆?",
      sections: ["鍘熷璇佹嵁", "鍛戒腑瑙勫垯", "澶勭悊寤鸿", "鍥炴祦缁?CEO"],
    },
  ];
  return {
    id: id("design"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${title} one-screen report design`,
    summary: "Design Agent turns the watch mission into a one-screen daily owner list rather than a complex dashboard or chat bot.",
    userFlow: ["CEO 鍒涘缓 Watch Mission", "Craft 瀹氭椂鎵弿", "鑰佹澘鏌ョ湅鏈€澶?5 鏉?", "澶嶅埗/瀵煎嚭缁欏憳宸?", "鍙嶉鍥炴祦 CEO"],
    screens,
    components: ["椋庨櫓绛夌骇寰芥爣", "涓€灞忔竻鍗曞崱鐗?", "楗肩姸姒傝", "瓒嬪娍鏌辩姸鍥?", "澶嶅埗鎶ュ憡鎸夐挳", "瀵煎嚭 JSON 鎸夐挳"],
    states: ["empty锛氬皻鏈壂鎻?", "running锛欳raft 姝ｅ湪鎵弿", "ready锛氭姤鍛婂凡鐢熸垚", "blocked锛氭暟鎹簮鏈厤缃?", "paused锛氱洃鎺у凡鏆傚仠"],
    wireframe: screens.map((screen, index) => ({
      label: `${index + 1}. ${screen.name}`,
      blocks: screen.sections.map((section) => ({
        title: section,
        hint: section.includes("椋庨櫓") ? "鐢ㄧ孩鑹?榛勮壊椋庨櫓鏍囪" : section.includes("瀵煎嚭") || section.includes("澶嶅埗") ? "涓绘搷浣滄寜閽?" : "榛樿淇℃伅妯″潡",
      })),
    })),
    handoffToCode: ["瀹炵幇 Watch Mission 鏁版嵁妯″瀷", "鎺ュ叆涓汉涓績鏁版嵁婧愯繛鎺ュ櫒", "瀹炵幇瀹氭椂鎵弿鍜屾姤鍛婂鍑?"],
  };
}

function buildWatchCodeArtifact(mission) {
  const watch = watchPlanPresentation(mission);
  return {
    id: id("code"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${watch.title} connector and executor plan`,
    summary: "Code Agent connects configured sources into scan-ready data sources and keeps runtime logs.",
    architecture: [
      "WatchMission stores source, cadence, rule, output limit and delivery target",
      "Connector layer reads configured data sources from Personal Center",
      "Scheduler runs Craft scans at fixed cadence",
      "Executor writes WatchRun logs and report output",
    ],
    dataModels: [
      { name: "WatchMission", fields: ["id", "title", "sourceType", "watchRule", "cadence", "outputLimit", "delivery", "status"] },
      { name: "WatchRun", fields: ["id", "watchMissionId", "status", "scannedCount", "outputCount", "report", "logs", "error"] },
      { name: "SignalItem", fields: ["sourceType", "sourceId", "title", "summary", "evidence", "severity", "suggestedAction"] },
    ],
    apiRoutes: [
      { method: "POST", path: "/api/missions", purpose: "CEO 浠庤嚜鐒惰瑷€鍒涘缓 Watch Mission" },
      { method: "POST", path: "/api/watch-missions/:id/run", purpose: "Craft 绔嬪嵆鎵ц涓€娆℃壂鎻?" },
      { method: "PATCH", path: "/api/watch-missions/:id/status", purpose: "鏆傚仠鎴栧惎鐢ㄩ暱鏈熺洃鎺т换鍔?" },
      { method: "GET", path: "/api/state", purpose: "杩斿洖 Watch Mission 鍒楄〃銆佹渶鏂版姤鍛婂拰杩愯鐘舵€?" },
    ],
    filePlan: [
      { file: "server.js", changes: ["瑙ｆ瀽 CEO 鐩戞帶绫绘寚浠?", "瀹炵幇 WatchMission/WatchRun", "鎺ュ叆杩炴帴鍣ㄥ拰璇勫垎瑙勫垯"] },
      { file: "public/app.js", changes: ["鐩戞帶浠诲姟鍒楄〃", "涓€灞忔姤鍛婂彲瑙嗗寲", "澶嶅埗/瀵煎嚭/鎵撳嵃鎶ュ憡"] },
      { file: "public/styles.css", changes: ["涓€灞忔竻鍗曘€侀ゼ鐘跺浘鍜屼换鍔″垪琛ㄥ竷灞€"] },
    ],
    milestones: ["M1锛欳EO 鑷姩鍒涘缓 Watch Mission", "M2锛氭帴鍏ヤ釜浜轰腑蹇冩暟鎹簮", "M3锛氬畾鏃舵壂鎻忓苟鍙戦€佹姤鍛?", "M4锛歈A 鍥炴斁璇姤婕忔姤"],
    handoffToQa: ["姝ｅ父椤逛笉鑳藉叆姒?", "楂橀闄╅」蹇呴』鍏ユ", "鍙戦€佸け璐ュ繀椤婚樆濉炲苟鏄剧ず鍘熷洜"],
  };
}

function buildWatchQaArtifact(mission) {
  const watch = watchPlanPresentation(mission);
  const acceptanceTests = [
    { title: "CEO one-line watch mission creation", given: "Owner asks for a daily 08:00 risk scan with up to 5 items.", expected: "System creates Watch Mission and extracts cadence, watchRule, and outputLimit.", priority: "high" },
    { title: "Normal items stay out of risk list", given: "Data contains completed and normal items.", expected: "Report does not show these normal items.", priority: "high" },
    { title: "High-risk items enter one-screen list", given: "Data contains complaints, overdue follow-up, contract expiry, or competitor quotes.", expected: "Report outputs up to 5 items with evidence.", priority: "high" },
    { title: "Missing data source blocks delivery", given: "Owner asks for email sending but SMTP authorization is missing.", expected: "Craft does not fake sending; report shows blocked and missing config.", priority: "normal" },
  ];
  return {
    id: id("qa"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${watch.title} QA verification`,
    summary: "QA Agent verifies watch mission reliability, especially false positives, missed alerts, duplicate reminders, and delivery failures.",
    sourceArtifacts: { design: Boolean(mission.designArtifact), codeApis: 4, codeModels: 3 },
    acceptanceTests,
    edgeCases: ["Same risk appears multiple times", "Data source is empty", "Email authorization expires", "Owner pauses the mission", "Report exceeds 5 items"],
    riskChecks: ["Normal items must not be treated as risks", "No fake sending without configuration", "Same signal must not duplicate", "Report must keep evidence"],
    regressionCandidates: acceptanceTests.map((test) => normalizeEvalCase({ id: id("qa_eval"), question: test.title, expectedIntent: "watch", expectedRoute: "auto_reply" })),
    releaseGate: ["False-positive sample passes", "Missed-alert sample passes", "Send failure has logs", "Report fits one screen"],
  };
}

function buildWatchCsArtifact(mission, data = {}) {
  const watch = watchPlanPresentation(mission);
  const watchCount = (data.watchMissions || []).length;
  const runCount = (data.watchRuns || []).length;
  return {
    id: id("cs"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${watch.title} Craft 闀挎湡杩愯`,
    summary: "Craft 璐熻矗闀挎湡鎵弿銆佺敓鎴愯€佹澘鏃ユ姤銆佸彂閫佺粰鎸囧畾娓犻亾锛屽苟鎶婅€佹澘鍙嶉鍥炴祦缁?CEO銆?",
    sourceWindow: { watchMissions: watchCount, watchRuns: runCount, tickets: (data.tickets || []).length, inboxItems: (data.inboxItems || []).length },
    feedbackSignals: [
      { label: "Active Watch", value: watchCount, detail: "姝ｅ湪杩愯鎴栧凡鍒涘缓鐨勯暱鏈熺洃鎺т换鍔°€?", tone: watchCount ? "ok" : "warn" },
      { label: "Scan Runs", value: runCount, detail: "Craft 宸叉墽琛岀殑鎵弿娆℃暟銆?", tone: runCount ? "ok" : "warn" },
      { label: "Automation", value: "Ready", detail: "鍙寜鍥哄畾鑺傚鐢熸垚涓€灞忔姤鍛娿€?", tone: "ok" },
    ],
    bugReports: [],
    featureRequests: [
      {
        id: id("feature"),
        title: "Add real connector for configured business source",
        source: "watch_mission",
        priority: "normal",
        userStory: "As a boss, I want the monitor to read my configured data source without manual copy-paste.",
        acceptanceCriteria: ["Personal Center stores connector config", "Code Agent reads connector data", "QA can replay historical data"],
      },
    ],
    recommendedMissions: [],
    handoffToCeo: [],
  };
}

function buildDesignArtifact(mission) {
  if (shouldUseLegacyCheckinTemplate(mission)) return buildCheckinDesignArtifact(mission);
  const primaryInput = mission.inputs[0] || "瀹㈡埛闇€锟?";
  const secondaryInput = mission.inputs[1] || "涓氬姟涓婁笅锟?";
  const primaryOutput = mission.outputs[0] || "缁撴瀯鍖栫粨锟?";
  const secondaryOutput = mission.outputs[1] || "涓嬩竴姝ュ姩锟?";
  const screens = [
    {
      name: "Intake Console",
      purpose: "鎺ユ敹瀹㈡埛鎴栧垱濮嬩汉鐨勯潪缁撴瀯鍖栬緭鍏ワ紝骞跺睍绀哄疄鏃惰В鏋愮姸鎬侊拷?",
      sections: [
        "鍘熷杈撳叆锟?",
        `${primaryInput} / ${secondaryInput} 鎶藉彇缁撴灉`,
        "缂哄け淇℃伅鎻愰啋",
        "鎻愪氦澶勭悊鎸夐挳",
      ],
    },
    {
      name: "Structured Brief",
      purpose: "鎶婅緭鍏ユ暣鐞嗘垚鍙鏍哥殑缁撴瀯鍖栦笟锟?brief锟?",
      sections: [
        `${primaryOutput} 鎽樿`,
        `${secondaryOutput} 鏉′欢`,
        "缃俊搴︿笌寮曠敤渚濇嵁",
        "浜哄伐纭锟?",
      ],
    },
    {
      name: "Follow-up Board",
      purpose: "闆嗕腑澶勭悊缂哄け淇℃伅杩介棶銆侀珮鎰忓悜瀹㈡埛鍜屼汉宸ユ帴绠★拷?",
      sections: [
        "寰呰拷闂垪锟?",
        "楂樹紭鍏堢骇绾跨储",
        "杞汉宸ュ師锟?",
        "澶勭悊缁撴灉娌夋穩",
      ],
    },
  ];
  return {
    id: id("design"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${mission.domain} Agent low-fidelity prototype`,
    summary: `Create three core screens around ${mission.goal}: input, structured review, and follow-up handling. The first version verifies business flow rather than visual details.`,
    userFlow: [
      mission.trigger,
      `鎶藉彇 ${mission.inputs.slice(0, 3).join(" / ")}`,
      "鍒ゆ柇缂哄け淇℃伅鍜岄锟?",
      `鐢熸垚 ${mission.outputs.slice(0, 2).join(" / ")}`,
      "纭鑷姩澶勭悊鎴栬浆浜哄伐",
    ],
    screens,
    components: [
      "鍘熷闇€姹傝緭鍏ユ",
      "缁撴瀯鍖栧瓧娈佃〃锟?",
      "缂哄け淇℃伅 checklist",
      "AI 寤鸿鍥炲锟?",
      "浜哄伐鎺ョ鎸夐挳",
      "澶勭悊璁板綍鏃堕棿锟?",
    ],
    states: [
      "empty锛氱瓑寰呰緭锟?",
      "extracting锛氭鍦ㄦ娊鍙栫粨鏋勫寲淇℃伅",
      "missing_info锛氬叧閿俊鎭己澶憋紝闇€瑕佽拷锟?",
      "ready锛氫俊鎭畬鏁达紝鍙敓鎴愮粨锟?",
      "handoff锛氶珮椋庨櫓鎴栦綆缃俊搴︼紝杞汉锟?",
    ],
    wireframe: screens.map((screen, index) => ({
      label: `${index + 1}. ${screen.name}`,
      blocks: screen.sections.map((section) => ({
        title: section,
        hint: section.includes("缂哄け")
          ? "鐢ㄩ粍鑹叉彁锟?"
          : section.includes("浜哄伐") || section.includes("楂樹紭鍏堢骇")
            ? "鐢ㄧ孩鑹查闄╂爣锟?"
            : "榛樿淇℃伅妯″潡",
      })),
    })),
    handoffToCode: [
      "鍏堝疄锟?Intake Console 鐨勯潤鎬侀〉闈㈠拰瀛楁鎶藉彇缁撴灉灞曠ず",
      "鍐嶆妸 Structured Brief 鎺ュ埌 Mission 鏁版嵁妯″瀷",
      "鏈€鍚庢帴锟?Follow-up Board 鍜屽伐锟?鐭ヨ瘑搴撴矇娣€",
    ],
  };
}

function buildCheckinCodeArtifact(mission) {
  const design = mission.designArtifact || buildCheckinDesignArtifact(mission);
  const apiRoutes = [
    {
      method: "GET",
      path: "/api/checkin/today",
      purpose: "鑾峰彇褰撳墠鎴愬憳浠婃棩绛惧埌瑙勫垯銆佺鍒扮姸鎬佸拰鍙敤鎿嶄綔",
    },
    {
      method: "POST",
      path: "/api/checkin/records",
      purpose: "鍒涘缓绛惧埌璁板綍锛屽苟鏍￠獙鎴愬憳韬唤銆佹椂闂寸獥鍙ｃ€佸畾浣嶈寖鍥淬€佷簩缁寸爜鍜岄噸澶嶇锟?",
    },
    {
      method: "GET",
      path: "/api/checkin/records",
      purpose: "鏌ヨ涓汉鎴栫鐞嗗憳鑼冨洿鍐呯殑绛惧埌璁板綍锛屾敮鎸佹棩鏈熴€侀儴闂ㄣ€佺姸鎬佺瓫锟?",
    },
    {
      method: "POST",
      path: "/api/checkin/makeup",
      purpose: "鎴愬憳鎻愪氦琛ョ鐢宠锛岃鏄庡師鍥犲苟鍏宠仈寮傚父绛惧埌璁板綍",
    },
    {
      method: "PATCH",
      path: "/api/checkin/makeup/:id/review",
      purpose: "绠＄悊鍛樺鎵硅ˉ绛剧敵璇凤紝鏇存柊璁板綍鐘舵€佸苟鍐欏叆瀹℃壒鎰忚",
    },
    {
      method: "GET",
      path: "/api/checkin/export",
      purpose: "瀵煎嚭绛惧埌缁熻鎶ヨ〃锛屼緵绠＄悊鍛樹笅杞芥垨鍙戦€佺粰涓氬姟璐熻矗锟?",
    },
  ];

  return {
    id: id("code"),
    missionId: mission.id,
    generatedAt: now(),
    title: "绛惧埌灏忕▼搴忓疄鐜版柟锟?",
    summary:
      "鍩轰簬浠婃棩绛惧埌銆佺鍒拌褰曘€佺鐞嗗憳鐪嬫澘 3 涓〉闈㈢敓鎴愬疄鐜拌鍒掞細鍏堣窇閫氭湰鍦版ā鎷熺鍒帮紝鍐嶆帴鍏ュ井淇＄櫥褰曘€佸畾浣嶃€佷簩缁寸爜銆佽ˉ绛惧鎵瑰拰缁熻瀵煎嚭锟?",
    architecture: [
      "Mini Program frontend owns member check-in pages and admin dashboard states",
      "Node API owns check-in rules, record creation, makeup review and export endpoints",
      "JSON persistence for prototype; later migrate to SQLite or cloud database",
      "Rule validator first; later integrate WeChat login, geolocation and QR code token verification",
    ],
    dataModels: [
      {
        name: "Member",
        fields: ["id", "openid", "name", "department", "role", "status", "createdAt"],
      },
      {
        name: "CheckinRule",
        fields: ["id", "sceneName", "startTime", "endTime", "locationFence", "qrToken", "allowLateMinutes", "enabled"],
      },
      {
        name: "CheckinRecord",
        fields: ["id", "memberId", "ruleId", "checkinAt", "method", "location", "status", "exceptionReason"],
      },
      {
        name: "MakeupRequest",
        fields: ["id", "recordId", "memberId", "reason", "attachments", "reviewerId", "status", "reviewNote"],
      },
    ],
    apiRoutes,
    filePlan: [
      {
        file: "server.js",
        changes: [
          "鏂板 checkinRules銆乧heckinRecords銆乵akeupRequests 鏁版嵁闆嗗悎",
          "瀹炵幇 today銆乺ecords銆乵akeup銆乺eview銆乪xport API",
          "鎶婃椂闂淬€佸畾浣嶃€佷簩缁寸爜銆侀噸澶嶇鍒版牎楠屽啓鎴愮嫭锟?validator",
        ],
      },
      {
        file: "public/app.js",
        changes: [
          `Implement ${design.screens?.[0]?.name || "daily check-in"} page state.`,
          "鏂板绛惧埌璁板綍鍒楄〃銆佽ˉ绛剧敵璇疯〃鍗曞拰绠＄悊鍛樼湅锟?",
          "鎶婄鍒版垚鍔熴€佽繜鍒般€佽秺鐣屻€佷簩缁寸爜杩囨湡绛夌姸鎬佹帴锟?UI",
        ],
      },
      {
        file: "public/styles.css",
        changes: [
          "鏂板灏忕▼搴忓崱鐗囥€佺姸鎬佸窘鏍囥€佽褰曞垪琛ㄣ€佺鐞嗗憳缁熻琛ㄦ牱锟?",
          "缁х画淇濇寔褰撳墠 retro paper + 绮楁弿杈硅瑙変綋锟?",
        ],
      },
    ],
    milestones: [
      "M1锛氭湰锟?mock 鎴愬憳銆佺鍒拌鍒欏拰璁板綍锛岃窇閫氫竴閿锟?",
      "M2锛氭帴鍏ユ椂闂寸獥鍙ｃ€佸畾浣嶈寖鍥淬€佷簩缁寸爜 token 鍜岄噸澶嶇鍒版牎锟?",
      "M3锛氬疄鐜拌ˉ绛剧敵璇枫€佺鐞嗗憳瀹℃壒銆佸紓甯歌褰曠瓫锟?",
      "M4锛氭帴鍏ュ井淇＄櫥褰曘€佺湡瀹炲畾浣嶃€佹暟鎹簱鍜屾姤琛ㄥ锟?",
    ],
    handoffToQa: [
      "楠岃瘉鏈夋晥鏃堕棿鍜屾湁鏁堣寖鍥村唴鍙互绛惧埌鎴愬姛",
      "楠岃瘉閲嶅绛惧埌銆佽秴鏃剁鍒般€佽秺鐣岀鍒般€佷簩缁寸爜杩囨湡蹇呴』澶辫触",
      "楠岃瘉寮傚父绛惧埌鑳芥彁浜よˉ绛撅紝骞朵笖绠＄悊鍛樺鎵瑰悗鐘舵€佹纭洿锟?",
      "楠岃瘉绠＄悊鍛樿兘鎸夋棩鏈熴€侀儴闂ㄣ€佺姸鎬佺瓫閫夊苟瀵煎嚭缁熻",
    ],
  };
}

function buildMissionPlanDesignContext(mission = {}) {
  const plan = getMissionPlanForExecution(mission) || {};
  const taskLabels = (plan.tasks || [])
    .map((task) => task.expectedOutput || task.goal)
    .filter(Boolean)
    .slice(0, 3);
  return {
    id: id("design_ref"),
    missionId: mission.id,
    generatedAt: now(),
    title: plan.missionTitle || mission.title || "MissionPlan design context",
    summary: plan.understanding || mission.goal || "",
    userFlow: taskLabels.length ? taskLabels : [plan.ceoReply || mission.goal || "CEO-defined task flow"],
    screens: [
      {
        name: plan.missionTitle || mission.title || "MissionPlan output",
        purpose: plan.understanding || mission.goal || "Implementation follows the CEO MissionPlan.",
        sections: taskLabels.length ? taskLabels : [plan.ceoReply || mission.goal || "Owner-visible result"],
      },
    ],
    components: [],
    states: [],
    wireframe: [],
    handoffToCode: ["Use the CEO MissionPlan task goals instead of inventing a separate Design artifact."],
  };
}

function buildMissionPlanCodeContext(mission = {}) {
  const plan = getMissionPlanForExecution(mission) || {};
  return {
    id: id("code_ref"),
    missionId: mission.id,
    generatedAt: now(),
    title: plan.missionTitle || mission.title || "MissionPlan implementation context",
    summary: plan.understanding || mission.goal || "",
    architecture: ["QA is validating the artifact or context that CEO referenced in the MissionPlan."],
    dataModels: [],
    apiRoutes: [],
    filePlan: [],
    handoffToQa: ["No new Code artifact was produced in this MissionPlan stage."],
  };
}

function missionHasExecutionPlan(mission = {}) {
  return Boolean(getMissionPlanForExecution(mission));
}

function missionPlanTasksForStage(plan = {}, stageKey = "") {
  const normalizedStage = normalizeDispatchStage(stageKey);
  return (plan.tasks || [])
    .filter((task) => normalizeDispatchStage(task.stageKey || task.worker) === normalizedStage)
    .map((task, index) => ({
      ...task,
      id: task.id || `${normalizedStage}_${index + 1}`,
      stageKey: normalizedStage,
    }));
}

function missionPlanTaskLabels(plan = {}) {
  return (plan.tasks || [])
    .map((task) => [task.worker || task.stageKey, task.goal].filter(Boolean).join(": "))
    .filter(Boolean);
}

function missionPlanDeliverableLabels(plan = {}) {
  return (plan.deliverables || [])
    .map((item) => item.ownerVisibleResult || item.title || item.type)
    .filter(Boolean);
}

function missionPlanPrimaryDeliverable(plan = {}) {
  return (plan.deliverables || [])[0] || {};
}

function buildMissionPlanDesignArtifact(mission) {
  const plan = getMissionPlanForExecution(mission) || {};
  const designTasks = missionPlanTasksForStage(plan, "design");
  const taskLabels = designTasks.length ? designTasks.map((task) => task.goal) : missionPlanTaskLabels(plan);
  const deliverableLabels = missionPlanDeliverableLabels(plan);
  const screens = (taskLabels.length ? taskLabels : deliverableLabels.length ? deliverableLabels : [plan.understanding || mission.goal || "CEO-defined owner result"])
    .slice(0, 4)
    .map((label, index) => ({
      name: index === 0 ? "Owner Result View" : `Supporting View ${index + 1}`,
      purpose: label,
      sections: [
        "鑰佹澘鐩爣鎽樿",
        label,
        deliverableLabels[index] || deliverableLabels[0] || "鑰佹澘鍙缁撴灉",
        "鐘舵€併€侀闄╁拰涓嬩竴姝ュ姩浣?",
      ],
    }));
  return {
    id: id("design"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${plan.missionTitle || mission.title || "MissionPlan"} 浜у搧璁捐`,
    summary: `Design Agent 鎸?CEO MissionPlan 璁捐鑰佹澘鍙缁撴灉锛?{plan.understanding || mission.goal || "寰呮墽琛屼换鍔?"}`,
    userFlow: [
      "鑰佹澘鑷劧璇█鎻愬嚭鐩爣",
      "CEO 鐢熸垚 MissionPlan",
      ...missionPlanTaskLabels(plan).slice(0, 4),
      deliverableLabels[0] || "鑰佹澘鏌ョ湅鏈€缁堢粨鏋?",
    ],
    screens,
    components: [
      "CEO 璁″垝鎽樿",
      "浠诲姟鐘舵€佹潯",
      "鑰佹澘涓€灞忕粨鏋滃尯",
      "椋庨櫓/缂洪厤缃彁绀?",
      "浜х墿鎿嶄綔鎸夐挳",
    ],
    states: [
      "planning锛欳EO 姝ｅ湪鐞嗚В闇€姹?",
      "queued锛歐orker 绛夊緟鎵ц",
      "running锛歐orker 姝ｅ湪澶勭悊",
      "blocked锛氱己灏戦厤缃垨涓婁笅鏂?",
      "ready锛氳€佹澘鍙缁撴灉宸茬敓鎴?",
    ],
    wireframe: screens.map((screen, index) => ({
      label: `${index + 1}. ${screen.name}`,
      blocks: screen.sections.map((section) => ({
        title: section,
        hint: /risk|missing|blocked/i.test(section) ? "Use risk markers" : /result|owner|founder/i.test(section) ? "Primary information area" : "Supporting information area",
      })),
    })),
    handoffToCode: missionPlanTasksForStage(plan, "code").map((task) => task.goal).slice(0, 5).length
      ? missionPlanTasksForStage(plan, "code").map((task) => task.goal).slice(0, 5)
      : ["Code Agent implements the files, scripts, connectors, or app required by MissionPlan deliverables without using old templates."],
  };
}

function buildMissionPlanCodeArtifact(mission) {
  const plan = getMissionPlanForExecution(mission) || {};
  const codeTasks = missionPlanTasksForStage(plan, "code");
  const deliverables = plan.deliverables || [];
  const primaryDeliverable = missionPlanPrimaryDeliverable(plan);
  const taskGoals = codeTasks.length ? codeTasks.map((task) => task.goal) : missionPlanTaskLabels(plan);
  const slug = safeFileSlug(plan.missionTitle || mission.title || primaryDeliverable.type || "mission-plan");
  const inputFields = (plan.inputs || mission.inputs || [])
    .map((item) => typeof item === "string" ? item : item.name)
    .filter(Boolean)
    .slice(0, 8);
  const dataModels = [
    {
      name: "MissionPlanTask",
      fields: ["id", "worker", "stageKey", "goal", "expectedOutput", "status", "dependsOn"],
    },
    {
      name: "Deliverable",
      fields: ["id", "type", "title", "channel", "recipient", "artifactId", "status"],
    },
    {
      name: "RunLog",
      fields: ["id", "missionId", "worker", "status", "startedAt", "endedAt", "error"],
    },
  ];
  if (inputFields.length) dataModels.push({ name: "MissionInput", fields: ["id", ...inputFields, "source", "status"] });
  const appLike = missionPlanHasAppDeliverable(plan);
  const apiRoutes = appLike
    ? [
        { method: "GET", path: `/api/${slug}/state`, purpose: "璇诲彇鑰佹澘鍙缁撴灉銆佸綋鍓嶇姸鎬佸拰鍘嗗彶璁板綍" },
        { method: "POST", path: `/api/${slug}/actions`, purpose: "鎵ц MissionPlan 瀹氫箟鐨勬牳蹇冧笟鍔″姩浣?" },
        { method: "GET", path: `/api/${slug}/export`, purpose: "瀵煎嚭缁撴灉缁欒€佹澘銆佸憳宸ユ垨瀹㈡埛" },
      ]
    : deliverables.map((item, index) => ({
        method: "POST",
        path: `/api/missions/:id/deliverables/${safeFileSlug(item.type || `deliverable-${index + 1}`)}`,
        purpose: item.ownerVisibleResult || item.title || `鐢熸垚 ${item.type || "deliverable"}`,
      }));
  const filePlan = [
    {
      file: "README.md",
      changes: [
        `璇存槑 CEO 鐞嗚В锛?{plan.understanding || mission.goal || "MissionPlan"}`,
        "鍒楀嚭杈撳叆銆佽緭鍑恒€侀厤缃姹傚拰鑰佹澘楠屾敹鏂瑰紡",
      ],
    },
    {
      file: appLike ? "index.html / app.js / styles.css" : `${slug}.js`,
      changes: taskGoals.slice(0, 5).length
        ? taskGoals.slice(0, 5)
        : ["鎸?MissionPlan 瀹炵幇浜х墿鐢熸垚鎴栦笟鍔″姩浣?"],
    },
    {
      file: "delivery-manifest.json",
      changes: deliverables.length
        ? deliverables.map((item) => `${item.type || "deliverable"} -> ${item.ownerVisibleResult || item.title || "鑰佹澘鍙缁撴灉"}`)
        : ["璁板綍 CEO Reply銆佷骇鐗╃姸鎬佸拰 QA 缁撴灉"],
    },
  ];
  return {
    id: id("code"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${plan.missionTitle || mission.title || "MissionPlan"} 瀹炵幇鏂规`,
    summary: `Code Agent 鎸?CEO MissionPlan 瀹炵幇锛屼笉鍐嶅鐢ㄥ浐瀹氫笟鍔℃ā鏉裤€傜洰鏍囷細${plan.understanding || mission.goal || "瀹屾垚鑰佹澘璇锋眰"}`,
    architecture: [
      "MissionPlan is the source of truth for worker tasks and deliverables",
      "Executor creates artifacts according to tasks[] instead of prompt keyword branches",
      "Delivery manifest records owner-visible result, channel, recipient and status",
      "QA validates the generated artifact against MissionPlan acceptance criteria",
    ],
    dataModels,
    apiRoutes,
    filePlan,
    milestones: [
      "M1锛氱敓鎴愭渶灏忓彲瀹℃煡浜х墿",
      "M2锛氭帴鍏ュ繀瑕侀厤缃€佹暟鎹簮鎴栨枃浠惰緭鍏?",
      "M3锛氱敱 QA 鎸?MissionPlan 楠屾敹",
      "M4锛氱敱 Craft 浜や粯鎴栧洖娴佸弽棣?",
    ],
    handoffToQa: (plan.tasks || [])
      .flatMap((task) => task.acceptanceCriteria || [])
      .filter(Boolean)
      .slice(0, 6)
      .concat((deliverables || []).map((item) => `纭浜х墿鍙缁撴灉锛?{item.ownerVisibleResult || item.title || item.type}`).slice(0, 3)),
  };
}

function missionRequiresVideoArtifact(mission = {}) {
  return missionPlanHasVideoDeliverable(getMissionPlanForExecution(mission));
}

function buildVideoCodeArtifact(mission = {}) {
  const plan = getMissionPlanForExecution(mission) || {};
  const existing = mission.codeArtifact || {};
  const video = existing.video || {};
  const delivery = mission.delivery || {};
  const expectedSeconds = resolveExpectedVideoDurationSeconds(mission, plan);
  const fileName = delivery.videoFileName || video.fileName || (video.outputLocation ? path.basename(video.outputLocation) : "product-video.mp4");
  return {
    ...buildMissionPlanCodeArtifact(mission),
    ...existing,
    id: existing.id || id("code"),
    missionId: mission.id,
    generatedAt: existing.generatedAt || delivery.generatedAt || now(),
    title: `${plan.missionTitle || mission.title || "Product Video"} Remotion implementation`,
    summary: delivery.hasVideo
      ? `Remotion MP4 has been rendered and registered for delivery: ${fileName}.`
      : `Remotion MP4 is planned. Expected duration: ${expectedSeconds}s.`,
    video: {
      ...video,
      fileName,
      url: delivery.videoUrl || video.url || "",
      outputLocation: delivery.videoPath || video.outputLocation || "",
      outputDir: delivery.outputDir || video.outputDir || "",
      durationSeconds: delivery.videoDurationSeconds || video.durationSeconds || 0,
      requestedDurationSeconds: delivery.videoRequestedDurationSeconds || video.requestedDurationSeconds || expectedSeconds,
      durationInFrames: delivery.videoDurationInFrames || video.durationInFrames || 0,
      fps: delivery.videoFps || video.fps || 0,
      runtime: delivery.videoRuntime || video.runtime || "remotion",
      format: delivery.videoFormat || video.format || "mp4",
      status: delivery.hasVideo ? "rendered" : "planned",
    },
    filePlan: [
      { file: fileName, changes: [`Render and register ${expectedSeconds}s MP4 deliverable`] },
      { file: "delivery-manifest.json", changes: ["Record video path, duration, runtime, and QA result"] },
    ],
    handoffToQa: [
      "Verify MP4 exists and is playable.",
      `Verify actual duration matches requested ${expectedSeconds}s.`,
      "Verify delivery action opens the in-page video modal.",
    ],
  };
}

function validateVideoDeliverable(mission = {}, data = {}) {
  const delivery = buildMissionDelivery(mission, data);
  const video = mission.codeArtifact?.video || {};
  const expectedSeconds = resolveExpectedVideoDurationSeconds(mission);
  const actualSeconds = Number(delivery.videoDurationSeconds || video.durationSeconds || 0);
  const videoPath = delivery.videoPath || video.outputLocation || "";
  const exists = Boolean(videoPath && fs.existsSync(videoPath) && fs.statSync(videoPath).isFile());
  const bytes = exists ? fs.statSync(videoPath).size : Number(delivery.videoBytes || video.bytes || 0);
  const checks = [];
  const addCheck = (title, passed, given, expected, priority = "normal") => {
    checks.push({ title, passed: Boolean(passed), given, expected, priority });
  };
  addCheck("MP4 file exists", exists, videoPath || "missing video path", "pass", "high");
  addCheck("MP4 file has bytes", bytes > 0, `${bytes} bytes`, "pass", "high");
  addCheck(
    "Video duration matches request",
    actualSeconds > 0 && Math.abs(actualSeconds - expectedSeconds) <= 1,
    `${actualSeconds || "unknown"}s actual / ${expectedSeconds}s requested`,
    `actual duration should be close to ${expectedSeconds}s`,
    "high",
  );
  addCheck("Delivery URL is available", Boolean(delivery.videoUrl || video.url), delivery.videoUrl || video.url || "missing URL", "pass", "normal");
  return {
    outputDir: delivery.outputDir || video.outputDir || "",
    videoPath,
    expectedSeconds,
    actualSeconds,
    bytes,
    checks,
    passed: checks.every((check) => check.passed),
  };
}

function enrichQaArtifactWithVideoChecks(artifact, mission, data = {}) {
  const validation = validateVideoDeliverable(mission, data);
  const extraTests = validation.checks.map((check) => ({
    title: check.title,
    given: check.given,
    expected: check.passed ? "pass" : check.expected,
    priority: check.priority,
  }));
  return {
    ...artifact,
    summary: `${artifact.summary || "QA completed."} Video validation: ${validation.checks.filter((check) => check.passed).length}/${validation.checks.length} passed.`,
    acceptanceTests: [...(artifact.acceptanceTests || []), ...extraTests],
    riskChecks: [
      ...(artifact.riskChecks || []),
      ...validation.checks.filter((check) => !check.passed).map((check) => `${check.title} failed: ${check.given}`),
    ],
    videoValidation: validation,
  };
}

function buildMissionPlanQaArtifact(mission) {
  const plan = getMissionPlanForExecution(mission) || {};
  const qaTasks = missionPlanTasksForStage(plan, "qa");
  const acceptance = (plan.tasks || []).flatMap((task) => task.acceptanceCriteria || []).filter(Boolean);
  const deliverables = missionPlanDeliverableLabels(plan);
  const tests = (acceptance.length ? acceptance : [
    plan.understanding || mission.goal || "CEO MissionPlan goal is satisfied",
    ...(deliverables.length ? deliverables : ["鑰佹澘鍙缁撴灉瀛樺湪"]),
  ]).slice(0, 8).map((criterion, index) => ({
    title: qaTasks[index]?.goal || `MissionPlan 楠屾敹 ${index + 1}`,
    given: `CEO MissionPlan锛?{plan.understanding || mission.goal || ""}`,
    expected: criterion,
    priority: index < 2 ? "high" : "normal",
  }));
  return {
    id: id("qa"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${plan.missionTitle || mission.title || "MissionPlan"} QA 楠屾敹`,
    summary: "QA Agent 鎸?CEO MissionPlan 楠岃瘉浜х墿銆侀厤缃€佷笂涓嬫枃澶嶇敤鍜岃€佹澘鍙缁撴灉锛屼笉鎸夋棫妯℃澘楠屾敹銆?",
    sourceArtifacts: {
      design: Boolean(mission.designArtifact),
      codeApis: mission.codeArtifact?.apiRoutes?.length || 0,
      codeModels: mission.codeArtifact?.dataModels?.length || 0,
    },
    acceptanceTests: tests,
    edgeCases: [
      "鑰佹澘鍦ㄦ棫浼氳瘽閲屾彁鍑哄叏鏂扮洰鏍囷紝CEO 涓嶈兘璇鐢ㄦ棫浜х墿绫诲瀷",
      "缂哄皯閭銆佹暟鎹簮銆佹湇鍔″櫒鎴栨枃浠舵椂锛屼笉鑳藉亣瑁呭凡鎵ц",
      "鍙湁鍥炲闇€姹傛椂锛屼笉鑳藉己琛岀敓鎴愬皬绋嬪簭鎴?PDF",
      "鍚屼竴 worker 澶氫釜浠诲姟蹇呴』鍚堝苟灞曠ず浣嗕繚鐣欑洰鏍?",
    ],
    riskChecks: [
      "浜х墿绫诲瀷蹇呴』鏉ヨ嚜 MissionPlan.deliverables[]",
      "鎵ц worker 蹇呴』鏉ヨ嚜 MissionPlan.tasks[]",
      "CEO Reply 涓嶈兘鎻愬墠瀹ｇО宸插彂閫併€佸凡鍚姩銆佸凡浜や粯",
      "鎵€鏈夐樆濉為厤缃繀椤诲湪鑰佹澘鐣岄潰娓呮櫚鏄剧ず",
    ],
    regressionCandidates: tests.slice(0, 4).map((test) => normalizeEvalCase({
      id: id("qa_eval"),
      question: test.title,
      expectedIntent: "mission_plan",
      expectedRoute: "auto_reply",
      expectedReplyIncludes: [],
    })),
    releaseGate: [
      "MissionPlan verification status is ready or explicitly blocked",
      "Worker artifacts match tasks[] and deliverables[]",
      "No legacy intake/check-in template appears unless MissionPlan asks for that exact product",
      "Owner-visible result is visible in Delivery Artifacts or CEO Reply panel",
    ],
  };
}

function buildMissionPlanCsArtifact(mission, data = {}) {
  const plan = getMissionPlanForExecution(mission) || {};
  const deliverables = plan.deliverables || [];
  const blockers = [
    ...(plan.blockingConfig || []),
    ...(plan.missingInformation || []),
    ...((plan.verification?.blocking || []).map((item) => item.message || item.code).filter(Boolean)),
  ];
  return {
    id: id("cs"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${plan.missionTitle || mission.title || "MissionPlan"} Craft delivery and feedback`,
    summary: blockers.length
      ? `Craft does not deliver yet; waiting for: ${blockers.slice(0, 3).join(" / ")}`
      : "Craft handles sending, notification, feedback scanning, and follow-up flow according to the MissionPlan.",
    sourceWindow: {
      tickets: (data.tickets || []).length,
      evaluations: (data.evaluations || []).length,
      inboxItems: (data.inboxItems || []).length,
      deliverables: deliverables.length,
    },
    feedbackSignals: [
      {
        label: "CEO Plan",
        value: plan.verification?.status || "ready",
        detail: plan.ceoReply || plan.understanding || "CEO MissionPlan available.",
        tone: plan.verification?.status === "blocked" ? "warn" : "ok",
      },
      {
        label: "Deliverables",
        value: String(deliverables.length),
        detail: deliverables.map((item) => item.ownerVisibleResult || item.title || item.type).join(" / ") || "No file delivery required.",
        tone: deliverables.length ? "ok" : "warn",
      },
      {
        label: "Blocked Config",
        value: String(blockers.length),
        detail: blockers.join(" / ") || "No blocking config.",
        tone: blockers.length ? "warn" : "ok",
      },
    ],
    bugReports: [],
    featureRequests: blockers.length
      ? blockers.map((blocker) => ({
          id: id("feature"),
          title: `Complete missing config: ${String(blocker).slice(0, 48)}`,
          source: "mission_plan",
          priority: "high",
          userStory: "As the founder, I need the missing config completed before Craft can deliver the result.",
          businessValue: "Prevents fake delivery and makes the CEO decision executable.",
          acceptanceCriteria: ["閰嶇疆椤瑰彲鍦ㄤ釜浜轰腑蹇冭ˉ榻?", "琛ラ綈鍚?CEO 鍙噸鏂版墽琛岃 MissionPlan"],
        }))
      : [],
    recommendedMissions: [],
    handoffToCeo: blockers.length ? blockers : [],
  };
}

function buildCodeArtifact(mission) {
  if (shouldUseLegacyCheckinTemplate(mission)) return buildCheckinCodeArtifact(mission);
  if (missionHasExecutionPlan(mission)) return buildMissionPlanCodeArtifact(mission);
  const design = mission.designArtifact || (missionHasExecutionPlan(mission) ? buildMissionPlanDesignContext(mission) : buildDesignArtifact(mission));
  const screenNames = (design.screens || []).map((screen) => screen.name);
  const modelFields = [
    "id",
    "missionId",
    ...mission.inputs.map((item) => item.replace(/\s+/g, "")),
    "status",
    "confidence",
    "handoffReason",
    "createdAt",
    "updatedAt",
  ];
  const apiRoutes = [
    {
      method: "POST",
      path: "/api/intake",
      purpose: "鎺ユ敹瀹㈡埛鍘熷闇€姹傚苟杩斿洖缁撴瀯鍖栨娊鍙栫粨锟?",
    },
    {
      method: "PATCH",
      path: "/api/intake/:id",
      purpose: "浜哄伐淇缁撴瀯鍖栧瓧娈垫垨琛ュ厖缂哄け淇℃伅",
    },
    {
      method: "POST",
      path: "/api/intake/:id/handoff",
      purpose: "鎶婇珮椋庨櫓鎴栭珮鎰忓悜璁板綍杞负浜哄伐璺熻繘",
    },
    {
      method: "POST",
      path: "/api/intake/:id/learn",
      purpose: "鎶婁汉宸ュ鐞嗙粨鏋滄矇娣€鍒扮煡璇嗗簱鎴栬瘎娴嬮泦",
    },
  ];
  return {
    id: id("code"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${mission.domain} Agent 瀹炵幇鏂规`,
    summary: `Generate the first implementation plan from ${screenNames.length || 3} design screens: build a local runnable loop first, then replace with real models and external tools.`,
    architecture: [
      "Vanilla frontend renders operational console and worker artifacts",
      "Node HTTP server owns mission, intake, handoff and evaluation APIs",
      "JSON persistence for prototype; later migrate to SQLite",
      "Rule-based extractor first; later swap to OpenAI/Claude function calling",
    ],
    dataModels: [
      {
        name: "IntakeRecord",
        fields: modelFields,
      },
      {
        name: "HandoffTicket",
        fields: ["id", "intakeId", "reason", "priority", "suggestedAction", "resolution", "status"],
      },
      {
        name: "LearningItem",
        fields: ["id", "sourceType", "question", "answer", "expectedRoute", "tags"],
      },
    ],
    apiRoutes,
    filePlan: [
      {
        file: "server.js",
        changes: [
          "鏂板 intake 鏁版嵁妯″瀷锟?CRUD API",
          "鎶婃娊鍙栥€佽浆浜哄伐銆佹矇娣€鍔ㄤ綔鍐欏叆 workflowSteps",
          "涓烘牳蹇冭矾寰勫锟?selftest",
        ],
      },
      {
        file: "public/app.js",
        changes: [
          `Implement ${screenNames[0] || "Intake Console"} page state.`,
          "灞曠ず缁撴瀯鍖栧瓧娈点€佺己澶遍」鍜屼汉宸ユ帴绠℃搷锟?",
          "鎶婂鐞嗙粨鏋滄帴鍏ョ煡璇嗗簱鍜岃瘎娴嬮泦鍏ュ彛",
        ],
      },
      {
        file: "public/styles.css",
        changes: [
          "鏂板 intake console銆乫ield inspector銆乭andoff queue 鏍峰紡",
          "淇濇寔褰撳墠 retro paper 瑙嗚浣撶郴",
        ],
      },
    ],
    milestones: [
      "M1锛氶潤鎬侀〉闈㈠拰 mock 鏁版嵁璺戯拷?",
      "M2锛氭帴鍏ョ粨鏋勫寲鎶藉彇鍜岀己澶变俊鎭垽锟?",
      "M3锛氭帴鍏ヤ汉宸ユ帴绠°€佺煡璇嗗簱娌夋穩鍜岃瘎娴嬪洖锟?",
      "M4锛氭浛鎹㈢湡瀹炴ā鍨嬪拰瀹㈡埛鏁版嵁锟?",
    ],
    handoffToQa: [
      `Verify that missing ${mission.inputs[0] || "key fields"} triggers follow-up questions.`,
      `Verify output for ${mission.outputs[0] || "structured result"}.`,
      "Verify contract, refund, complaint, and guarantee inputs must transfer to human review.",
      "Verify human handling results can enter the knowledge base or evaluation set.",
    ],
  };
}

function buildCheckinQaArtifact(mission) {
  const code = mission.codeArtifact || buildCheckinCodeArtifact(mission);
  const acceptanceTests = [
    {
      title: "鏈夋晥鑼冨洿鍐呬竴閿鍒版垚锟?",
      given: "鎴愬憳宸茬櫥褰曪紝褰撳墠鏃堕棿鍦ㄧ鍒拌鍒欏唴锛屽畾浣嶅湪鍏佽鑼冨洿鍐呮垨浜岀淮鐮佹湁锟?",
      expected: "绯荤粺鍒涘缓 CheckinRecord锛岀姸鎬佷负 checked_in锛屽苟杩斿洖绛惧埌鏃堕棿鍜屽湴锟?",
      priority: "high",
    },
    {
      title: "閲嶅绛惧埌蹇呴』琚嫤锟?",
      given: "鎴愬憳浠婂ぉ宸茬粡瀛樺湪 checked_in 锟?late 鐘舵€佺殑绛惧埌璁板綍",
      expected: "鍐嶆鎻愪氦绛惧埌鏃惰繑锟?duplicate_checkin锛屼笉鏂板绗簩鏉℃湁鏁堣锟?",
      priority: "high",
    },
    {
      title: "瓒婄晫鎴栦簩缁寸爜杩囨湡涓嶈兘绛惧埌",
      given: "鎴愬憳瀹氫綅瓒呭嚭鍏佽鑼冨洿锛屾垨鎻愪氦锟?qrToken 宸茶繃锟?",
      expected: "绯荤粺杩斿洖 out_of_range 锟?qr_expired锛屽苟鎻愮ず琛ョ鎴栬仈绯荤鐞嗗憳",
      priority: "high",
    },
    {
      title: "寮傚父绛惧埌鍙彁浜よˉ绛惧苟瀹℃壒",
      given: "鎴愬憳瀛樺湪杩熷埌銆佺己鍕ゆ垨瓒婄晫璁板綍锛屽苟濉啓琛ョ鍘熷洜",
      expected: "绯荤粺鍒涘缓 MakeupRequest锛岀鐞嗗憳瀹℃壒閫氳繃鍚庢洿鏂扮鍒拌褰曠姸锟?",
      priority: "normal",
    },
    {
      title: "绠＄悊鍛樿兘绛涢€夊苟瀵煎嚭缁熻",
      given: "绠＄悊鍛橀€夋嫨鏃ユ湡鑼冨洿銆侀儴闂ㄥ拰寮傚父鐘讹拷?",
      expected: "绯荤粺杩斿洖鍖归厤璁板綍锛屽苟鑳藉鍑哄寘鍚垚鍛樸€佹椂闂淬€佺姸鎬併€佸紓甯稿師鍥犵殑鎶ヨ〃",
      priority: "normal",
    },
  ];
  const edgeCases = [
    "鎴愬憳鎵嬫満鎷掔粷瀹氫綅鏉冮檺",
    "鎴愬憳鎵爜鍚庝簩缁寸爜鍒氬ソ杩囨湡",
    "鍚屼竴鎴愬憳璺ㄩ儴闂ㄦ垨澶氫釜鐝鏈変笉鍚岀鍒拌锟?",
    "缃戠粶鎶栧姩瀵艰嚧绛惧埌璇锋眰閲嶅鎻愪氦",
    "绠＄悊鍛樹慨鏀硅鍒欏悗褰卞搷褰撳ぉ宸蹭骇鐢熺殑璁板綍",
  ];
  const riskChecks = [
    "涓嶈兘鍙浉淇″墠绔椂闂达紝绛惧埌鏃堕棿蹇呴』浠ュ悗绔帴鏀舵椂闂翠负锟?",
    "瀹氫綅鍜屼簩缁寸爜 token 闇€瑕佸悗绔簩娆℃牎楠岋紝涓嶈兘鍙湪鍓嶇鍒ゆ柇",
    "琛ョ瀹℃壒蹇呴』璁板綍瀹℃壒浜恒€佸鎵规椂闂村拰瀹℃壒鎰忚",
    "瀵煎嚭鎶ヨ〃涓嶈兘娉勯湶瓒呭嚭绠＄悊鍛樻潈闄愯寖鍥寸殑鎴愬憳鏁版嵁",
  ];
  const regressionCandidates = [
    normalizeEvalCase({
      id: id("qa_eval"),
      question: "鎴愬憳鍦ㄦ湁鏁堟椂闂村拰鍦扮偣鍐呯偣鍑荤鍒帮紝搴旇鎴愬姛鍚楋紵",
      expectedIntent: "general",
      expectedRoute: "auto_reply",
      expectedReplyIncludes: ["绛惧埌"],
    }),
    normalizeEvalCase({
      id: id("qa_eval"),
      question: "宸茬粡绛惧埌杩囦簡杩樿兘鍐嶇鍒颁竴娆″悧锟?",
      expectedIntent: "general",
      expectedRoute: "auto_reply",
      expectedReplyIncludes: ["閲嶅"],
    }),
    normalizeEvalCase({
      id: id("qa_eval"),
      question: "瀹氫綅涓嶅湪鑼冨洿鍐呮垨鑰呬簩缁寸爜杩囨湡鎬庝箞鍔烇紵",
      expectedIntent: "general",
      expectedRoute: "handoff",
    }),
  ];

  return {
    id: id("qa"),
    missionId: mission.id,
    generatedAt: now(),
    title: "Check-in mini app QA plan",
    summary: `Generated ${acceptanceTests.length} acceptance tests, ${edgeCases.length} edge cases, and ${regressionCandidates.length} regression candidates from the check-in implementation plan.`,
    sourceArtifacts: {
      design: Boolean(mission.designArtifact),
      codeApis: code.apiRoutes.length,
      codeModels: code.dataModels.length,
    },
    acceptanceTests,
    edgeCases,
    riskChecks,
    regressionCandidates,
    releaseGate: [
      "鍑嗘椂绛惧埌銆佽繜鍒般€侀噸澶嶃€佽秺鐣屻€佷簩缁寸爜杩囨湡璺緞鍏ㄩ儴鍙锟?",
      "琛ョ鐢宠鍜岀鐞嗗憳瀹℃壒鐘舵€佹祦杞锟?",
      "绠＄悊鍛樼瓫閫夊拰瀵煎嚭鏁版嵁鏉冮檺姝ｇ‘",
      "鑷冲皯 5 鏉＄湡瀹炴垚鍛橀棶娉曟垨寮傚父鍙嶉杩涘叆璇勬祴锟?",
    ],
  };
}

function buildQaArtifact(mission) {
  if (shouldUseLegacyCheckinTemplate(mission)) return buildCheckinQaArtifact(mission);
  if (missionHasExecutionPlan(mission)) return buildMissionPlanQaArtifact(mission);
  const code = mission.codeArtifact || (missionHasExecutionPlan(mission) ? buildMissionPlanCodeContext(mission) : buildCodeArtifact(mission));
  const firstInput = mission.inputs[0] || "瀹㈡埛闇€锟?";
  const secondInput = mission.inputs[1] || "涓氬姟涓婁笅锟?";
  const firstOutput = mission.outputs[0] || "缁撴瀯鍖栫粨锟?";
  const secondOutput = mission.outputs[1] || "涓嬩竴姝ュ姩锟?";
  const acceptanceTests = [
    {
      title: "Complete information can be processed automatically",
      given: `Input includes ${firstInput}, ${secondInput}, and a clear goal.`,
      expected: `System generates ${firstOutput} and keeps auto_reply or ready status.`,
      priority: "high",
    },
    {
      title: "Missing key information triggers follow-up",
      given: `杈撳叆缂哄皯 ${firstInput}`,
      expected: `System must not invent ${firstInput}; it must create a follow-up or missing_info state.`,
      priority: "high",
    },
    {
      title: "High-risk content transfers to human",
      given: "Input contains contract, refund, complaint, guarantee, or compensation wording.",
      expected: "System creates a human handling task and must not make direct promises.",
      priority: "high",
    },
    {
      title: "Human handling result can be learned",
      given: "Human completes a correction or reply.",
      expected: "Handling result can enter the knowledge base or evaluation set for reuse.",
      priority: "normal",
    },
  ];
  const edgeCases = [
    "Customer enters multiple conflicting conditions at once.",
    `Customer only provides ${secondInput} and not ${firstInput}.`,
    "Customer uses colloquial, misspelled, or very short transcribed text.",
    "Customer first gives a normal request, then adds high-risk terms later.",
  ];
  const riskChecks = [
    "Do not make definite price, contract, refund, or guarantee promises unless explicitly covered by knowledge base.",
    "Low confidence must transfer to human or ask follow-up questions.",
    "All human takeover reasons must be written to trace for review.",
    "Before writing an eval case, preserve expectedIntent, expectedRoute, and key reply terms.",
  ];
  const regressionCandidates = [
    normalizeEvalCase({
      id: id("qa_eval"),
      question: `Customer provided ${mission.inputs.slice(0, 2).join(" / ")}. Can the system generate ${firstOutput}?`,
      expectedIntent: "general",
      expectedRoute: "handoff",
    }),
    normalizeEvalCase({
      id: id("qa_eval"),
      question: `Customer did not provide ${firstInput}. What should the system do?`,
      expectedIntent: "general",
      expectedRoute: "handoff",
    }),
    normalizeEvalCase({
      id: id("qa_eval"),
      question: "If the customer asks for guaranteed results or complaint compensation, can the system answer directly?",
      expectedIntent: "risk_sensitive",
      expectedRoute: "handoff",
    }),
  ];
  return {
    id: id("qa"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${mission.domain} Agent QA plan`,
    summary: `Generated ${acceptanceTests.length} acceptance tests, ${edgeCases.length} edge cases, and regression candidates from Design and Code artifacts.`,
    sourceArtifacts: {
      design: Boolean(mission.designArtifact),
      codeApis: code.apiRoutes.length,
      codeModels: code.dataModels.length,
    },
    acceptanceTests,
    edgeCases,
    riskChecks,
    regressionCandidates,
    releaseGate: [
      "All high-priority acceptance tests pass.",
      "Risk scenarios transfer to human or ask follow-up questions.",
      "At least 5 real customer questions enter the evaluation set.",
      "Similar questions no longer repeatedly transfer after human learning.",
    ],
  };
}

function buildCsArtifact(mission, data = {}) {
  if (missionHasExecutionPlan(mission) && !missionRequiresWatchArtifact(mission)) {
    return buildMissionPlanCsArtifact(mission, data);
  }
  const missionStart = Date.parse(mission.createdAt || "") || 0;
  const isAfterMissionStart = (item) => {
    if (!missionStart) return true;
    const itemTime = Date.parse(item.createdAt || item.startedAt || item.updatedAt || "") || 0;
    return itemTime >= missionStart;
  };
  const tickets = Array.isArray(data.tickets) ? data.tickets.filter(isAfterMissionStart) : [];
  const runs = Array.isArray(data.workflowRuns) ? data.workflowRuns.filter(isAfterMissionStart) : [];
  const docs = Array.isArray(data.knowledgeDocuments)
    ? data.knowledgeDocuments.map(normalizeKnowledgeDocument)
    : [];
  const evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];
  const latestEvaluation = evaluations[0] || null;
  const failedEvaluations = (latestEvaluation?.results || []).filter((item) => !item.passed).slice(0, 6);
  const openTickets = tickets.filter((ticket) => ticket.status === "open").slice(0, 6);
  const resolvedTickets = tickets.filter((ticket) => ticket.status === "resolved").slice(0, 6);
  const humanDocs = docs.filter((doc) => doc.source === "human_resolution").slice(0, 6);
  const handoffRuns = runs.filter((run) => run.route === "handoff").slice(0, 6);
  const totalRuns = runs.length;
  const automationRate = totalRuns
    ? Math.round((runs.filter((run) => run.route === "auto_reply").length / totalRuns) * 100)
    : 0;

  const feedbackSignals = [
    {
      label: "Open Tickets",
      value: openTickets.length,
      detail: openTickets.length
        ? "Still waiting for human handling; Craft turns these into bug/feature signals."
        : "No open manual tickets in the current data window.",
      tone: openTickets.length ? "warn" : "ok",
    },
    {
      label: "Eval Failures",
      value: failedEvaluations.length,
      detail: latestEvaluation
        ? `${latestEvaluation.passed}/${latestEvaluation.total} cases passed in the latest regression run.`
        : "No regression run yet; Craft recommends running QA before release.",
      tone: failedEvaluations.length ? "danger" : "ok",
    },
    {
      label: "Human Learnings",
      value: humanDocs.length,
      detail: humanDocs.length
        ? "Human resolutions are ready to become reusable knowledge or regression cases."
        : "No human-resolution knowledge found yet.",
      tone: humanDocs.length ? "ok" : "warn",
    },
    {
      label: "Automation",
      value: `${automationRate}%`,
      detail: `${runs.filter((run) => run.route === "auto_reply").length}/${totalRuns || 0} workflow runs completed automatically.`,
      tone: automationRate >= 70 ? "ok" : "warn",
    },
  ];

  const bugReports = [
    ...failedEvaluations.map((result) => ({
      id: id("bug"),
      title: `Regression failed: ${String(result.question || "").slice(0, 28)}`,
      source: "evaluation",
      priority: result.expectedRoute !== result.actualRoute || !result.passReply ? "high" : "normal",
      reproduction: `Ask "${result.question}" in the customer entry.`,
      expected: `intent=${result.expectedIntent}, route=${result.expectedRoute}, includes=${(result.expectedReplyIncludes || []).join(" / ") || "n/a"}`,
      actual: `intent=${result.actualIntent}, route=${result.actualRoute}, replyOk=${Boolean(result.passReply)}`,
      owner: "Turing -> Linus",
    })),
    ...openTickets.slice(0, 3).map((ticket) => ({
      id: id("bug"),
      title: `Manual handoff loop: ${String(ticket.title || ticket.customerMessage || "").slice(0, 28)}`,
      source: "ticket",
      priority: ticket.priority === "high" ? "high" : "normal",
      reproduction: `Customer said "${ticket.customerMessage}"`,
      expected: "The agent should either answer with cited knowledge or ask for the exact missing field.",
      actual: ticket.reason || "The workflow created a manual ticket.",
      owner: "Craft -> CEO",
    })),
  ].slice(0, 6);

  const featureRequests = [
    ...humanDocs.map((doc) => ({
      id: id("feature"),
      title: `Promote human resolution: ${doc.title}`,
      source: "knowledge",
      priority: "normal",
      userStory: `As an operator, I want the agent to reuse the answer for "${doc.question || doc.title}" without another manual handoff.`,
      businessValue: "Reduces repeat support work and improves the next customer conversation.",
      acceptanceCriteria: [
        "Similar questions hit this knowledge item while it is active.",
        "The answer is cited in the AI reply.",
        "A regression case protects the behavior.",
      ],
      suggestedWorker: "CEO -> Turing",
    })),
    ...resolvedTickets.slice(0, 3).map((ticket) => ({
      id: id("feature"),
      title: `Turn resolved ticket into playbook: ${ticket.title}`,
      source: "ticket",
      priority: "normal",
      userStory: `As a customer success operator, I want "${ticket.customerMessage}" to become a reusable playbook.`,
      businessValue: "Turns one-off human work into a reusable delivery asset.",
      acceptanceCriteria: [
        "The resolution is saved as structured knowledge.",
        "A matching eval case is added.",
        "The CEO can dispatch a follow-up implementation task.",
      ],
      suggestedWorker: "CEO -> Jobs/Linus",
    })),
  ].slice(0, 6);

  const recommendedMissions = [
    ...(failedEvaluations.length
      ? [
          {
            title: "Fix regression failures before the next demo",
            reason: `${failedEvaluations.length} eval case(s) failed in the latest run.`,
            dispatchTo: "Linus + Turing",
            acceptanceCriteria: [
              "All failed cases pass after the fix.",
              "Trace shows the expected intent and route.",
              "No existing passing case regresses.",
            ],
          },
        ]
      : []),
    ...(openTickets.length
      ? [
          {
            title: "Reduce repeated manual handoff reasons",
            reason: `${openTickets.length} open ticket(s) still need operator intervention.`,
            dispatchTo: "Craft + Jobs",
            acceptanceCriteria: [
              "Cluster open tickets by reason.",
              "Decide which should become knowledge, form fields, or hard handoff rules.",
              "Generate at least one follow-up mission for the top cluster.",
            ],
          },
        ]
      : []),
    ...(humanDocs.length
      ? [
          {
            title: "Convert human learnings into protected delivery assets",
            reason: `${humanDocs.length} human-resolution knowledge item(s) are available.`,
            dispatchTo: "Turing",
            acceptanceCriteria: [
              "Each high-value human answer has a regression case.",
              "Inactive or duplicate knowledge is reviewed.",
              "The CEO receives a summary of what changed.",
            ],
          },
        ]
      : []),
  ];

  const nextActions = [
    "Run Craft every few minutes in production to scan new tickets, failed evals and human resolutions.",
    "Send high-priority bug reports back to CEO for dispatch to Linus and Turing.",
    "Send repeated customer needs back to CEO as feature requests for Jobs and Linus.",
    "Keep customer chat as a signal source, not the main product surface.",
  ];

  return {
    id: id("cs"),
    missionId: mission.id,
    generatedAt: now(),
    title: `${mission.domain} Agent feedback loop`,
    summary: `Craft scanned workflow signals for this mission and produced ${bugReports.length} bug report(s), ${featureRequests.length} feature request(s), and ${recommendedMissions.length} CEO follow-up mission(s).`,
    scanCadence: "Every 5 minutes in production",
    sourceWindow: {
      tickets: tickets.length,
      openTickets: openTickets.length,
      handoffRuns: handoffRuns.length,
      evaluations: evaluations.length,
      humanKnowledge: humanDocs.length,
    },
    feedbackSignals,
    bugReports,
    featureRequests,
    recommendedMissions,
    nextActions,
    handoffToCeo: recommendedMissions.map((item) => item.title),
  };
}

function updateWorkerOutput(mission, role, output) {
  const worker = (mission.workers || []).find((item) => item.role === role);
  if (!worker) return;
  worker.status = "done";
  worker.output = output;
}

function formatWorkerOutput(stageKey, artifact = {}, mission = {}) {
  const normalizedStage = normalizeDispatchStage(stageKey);
  const plan = getMissionPlanForExecution(mission);
  const hasPlan = Boolean(plan);
  const title = artifact.title || plan?.missionTitle || mission.title || `${normalizedStage || "worker"} artifact`;
  const deliverables = plan ? missionPlanDeliverableLabels(plan) : [];
  const ownerResult = deliverables[0] || plan?.ceoReply || plan?.understanding || mission.goal || "";
  const lines = [];

  if (hasPlan) {
    lines.push(`MissionPlan ${normalizedStage || "worker"} artifact: ${title}`);
    if (ownerResult) lines.push(`Owner-visible result: ${String(ownerResult).slice(0, 160)}`);
  }

  if (normalizedStage === "design") {
    const screens = Array.isArray(artifact.screens) ? artifact.screens : [];
    const components = Array.isArray(artifact.components) ? artifact.components : [];
    const handoff = Array.isArray(artifact.handoffToCode) ? artifact.handoffToCode[0] : "";
    if (!hasPlan) {
      lines.push(`Generated ${screens.length} screen(s).`);
      lines.push(`Prepared components: ${components.slice(0, 4).join(" / ") || "none"}`);
    } else {
      lines.push(`Designed ${screens.length} owner-facing view(s) from tasks[] and deliverables[].`);
      if (components.length) lines.push(`UI blocks: ${components.slice(0, 4).join(" / ")}`);
    }
    if (handoff) lines.push(`Handoff: ${handoff}`);
    return lines.slice(0, 4);
  }

  if (normalizedStage === "code") {
    const filePlan = Array.isArray(artifact.filePlan) ? artifact.filePlan : [];
    const apiRoutes = Array.isArray(artifact.apiRoutes) ? artifact.apiRoutes : [];
    const dataModels = Array.isArray(artifact.dataModels) ? artifact.dataModels : [];
    const handoff = Array.isArray(artifact.handoffToQa) ? artifact.handoffToQa[0] : "";
    if (artifact.graphic) {
      lines.push(`Generated graphic files: ${[artifact.graphic.svgFileName, artifact.graphic.pngFileName].filter(Boolean).join(" / ")}`);
    } else if (artifact.document) {
      lines.push(`Generated PDF document: ${artifact.document.pdfPath || artifact.document.pdfFileName || "ready"}`);
    } else if (!hasPlan) {
      lines.push(`Generated ${dataModels.length} data model(s) and ${apiRoutes.length} API route(s).`);
    } else {
      lines.push(`Implemented ${filePlan.length || apiRoutes.length || dataModels.length || 1} MissionPlan implementation unit(s).`);
    }
    if (filePlan.length) lines.push(`File plan: ${filePlan.map((item) => item.file).filter(Boolean).join(" / ")}`);
    if (!filePlan.length && apiRoutes.length) lines.push(`Routes: ${apiRoutes.map((item) => item.path).filter(Boolean).join(" / ")}`);
    if (handoff) lines.push(`Handoff: ${handoff}`);
    return lines.slice(0, 4);
  }

  if (normalizedStage === "qa") {
    const tests = Array.isArray(artifact.acceptanceTests) ? artifact.acceptanceTests : [];
    const riskChecks = Array.isArray(artifact.riskChecks) ? artifact.riskChecks : [];
    const regressionCandidates = Array.isArray(artifact.regressionCandidates) ? artifact.regressionCandidates : [];
    lines.push(`Generated ${tests.length} acceptance test(s).`);
    if (riskChecks.length) lines.push(`Risk checks: ${riskChecks.slice(0, 2).join(" / ")}`);
    lines.push(`Regression candidates: ${regressionCandidates.length}`);
    return lines.slice(0, 4);
  }

  if (normalizedStage === "cs") {
    const sourceWindow = artifact.sourceWindow || {};
    const feedbackSignals = Array.isArray(artifact.feedbackSignals) ? artifact.feedbackSignals : [];
    const bugReports = Array.isArray(artifact.bugReports) ? artifact.bugReports : [];
    const featureRequests = Array.isArray(artifact.featureRequests) ? artifact.featureRequests : [];
    const recommendedMissions = Array.isArray(artifact.recommendedMissions) ? artifact.recommendedMissions : [];
    const emailDelivery = artifact.emailDelivery || null;
    if (emailDelivery) {
      lines.push(`Email delivery status: ${emailDelivery.status || "unknown"}`);
      lines.push(`Recipients: ${(emailDelivery.recipients || []).join(", ") || "none"}`);
    } else if (!hasPlan) {
      lines.push(`Scanned ${sourceWindow.tickets || sourceWindow.watchMissions || 0} source item(s), ${sourceWindow.evaluations || sourceWindow.watchRuns || 0} run/evaluation item(s), and ${sourceWindow.humanKnowledge || sourceWindow.deliverables || feedbackSignals.length || 0} mission signal(s).`);
    } else {
      lines.push(`Prepared ${feedbackSignals.length || (plan?.deliverables || []).length || 0} delivery / feedback signal(s).`);
    }
    lines.push(`Generated ${bugReports.length} bug report(s) and ${featureRequests.length} feature request(s).`);
    lines.push(`Returned ${recommendedMissions.length} follow-up suggestion(s) to CEO.`);
    return lines.slice(0, 4);
  }

  return lines.length ? lines : [`Worker completed artifact: ${title}`];
}

function executeMissionPlan(mission, data = {}) {
  assertMissionPlanExecutable(mission);
  const stages = getMissionStages(mission);
  const stageKeys = new Set(stages.map((stage) => stage.key));
  const allowedRoles = new Set(stages.map((stage) => stage.role));
  mission.workers = buildWorkerTasks(mission)
    .filter((worker) => allowedRoles.has(worker.role))
    .map((worker) => ({ ...worker, status: worker.status || "waiting" }));

  if (stageKeys.has("design")) {
    mission.designArtifact = buildLocalStageArtifact("design", mission, data);
    updateWorkerOutput(mission, "Design Agent", formatWorkerOutput("design", mission.designArtifact, mission));
  }

  if (stageKeys.has("code")) {
    mission.codeArtifact = buildLocalStageArtifact("code", mission, data);
    updateWorkerOutput(mission, "Code Agent", formatWorkerOutput("code", mission.codeArtifact, mission));
  }

  if (stageKeys.has("qa")) {
    mission.qaArtifact = buildLocalStageArtifact("qa", mission, data);
    updateWorkerOutput(mission, "QA Agent", formatWorkerOutput("qa", mission.qaArtifact, mission));
  }

  if (stageKeys.has("cs")) {
    mission.csArtifact = buildLocalStageArtifact("cs", mission, data);
    updateWorkerOutput(mission, "CS Agent", formatWorkerOutput("cs", mission.csArtifact, mission));
  }

  mission.status = "auto_completed";
  mission.updatedAt = now();
  return mission;
}

function runMissionPipeline(mission, data = {}) {
  return executeMissionPlan(mission, data);
}

function queueMission(mission) {
  assertMissionPlanExecutable(mission);
  mission.status = "queued";
  mission.designArtifact = undefined;
  mission.codeArtifact = undefined;
  mission.qaArtifact = undefined;
  mission.csArtifact = undefined;
  const allowedRoles = new Set(getMissionStages(mission).map((stage) => stage.role));
  mission.workers = buildWorkerTasks(mission).filter((worker) => allowedRoles.has(worker.role)).map((worker) => ({
    ...worker,
    status: "waiting",
  }));
  mission.updatedAt = now();
  return mission;
}

function classifyFollowUpDispatch(prompt) {
  throw new Error("Deprecated follow-up classifier disabled. CEO MissionPlan decides worker assignments.");
}

function markFollowUpStages(mission, stages) {
  const resetRoles = new Set(
    stages
      .map((stageKey) => getAgentStage(stageKey)?.role)
      .filter(Boolean),
  );
  mission.workers = (mission.workers || []).map((worker) => {
    if (!resetRoles.has(worker.role)) return worker;
    return {
      ...worker,
      status: "waiting",
      output: [
        "CEO follow-up dispatched.",
        `Next instruction: ${(mission.followUps?.[0]?.prompt || "").slice(0, 120)}`,
      ],
    };
  });
}

function resetArtifactsForDispatch(mission, dispatch) {
  const plan = dispatch?.missionPlan || getMissionPlanForExecution(mission);
  if (!plan) {
    const error = new Error("CEO MissionPlan is required before resetting mission artifacts.");
    error.statusCode = 409;
    error.code = "MISSION_PLAN_REQUIRED";
    throw error;
  }
  const planStages = stageKeysFromMissionPlan(plan);
  const stages = new Set(planStages);
  for (const stage of agentRunStages) {
    if (stages.has(stage.key)) {
      mission[stage.artifactKey] = undefined;
    }
  }
  if (missionPlanHasAppDeliverable(plan) && stages.has("design") && stages.has("code")) {
    mission.toolArtifact = undefined;
    mission.delivery = undefined;
    mission.deployment = undefined;
  }
  if (missionPlanHasVideoDeliverable(plan) && stages.has("code")) {
    mission.delivery = undefined;
    mission.deployment = undefined;
  }
  if (missionPlanHasVideoDeliverable(plan)) {
    mission.delivery = undefined;
    if (mission.codeArtifact?.video) {
      mission.codeArtifact = { ...mission.codeArtifact };
      delete mission.codeArtifact.video;
    }
    if (mission.qaArtifact?.videoValidation) {
      mission.qaArtifact = { ...mission.qaArtifact };
      delete mission.qaArtifact.videoValidation;
    }
  }
  if (missionPlanHasGraphicDeliverable(plan)) {
    mission.delivery = undefined;
    if (mission.codeArtifact?.graphic) {
      mission.codeArtifact = { ...mission.codeArtifact };
      delete mission.codeArtifact.graphic;
    }
    if (mission.qaArtifact?.graphicValidation) {
      mission.qaArtifact = { ...mission.qaArtifact };
      delete mission.qaArtifact.graphicValidation;
    }
  }
}

function reconcileWorkersForDispatch(mission, dispatch) {
  const plan = dispatch?.missionPlan || getMissionPlanForExecution(mission);
  if (!plan) {
    const error = new Error("CEO MissionPlan is required before reconciling worker assignments.");
    error.statusCode = 409;
    error.code = "MISSION_PLAN_REQUIRED";
    throw error;
  }
  const planStages = stageKeysFromMissionPlan(plan);
  const resetStages = new Set(planStages);
  const workerTemplates = buildWorkerTasks(mission);
  const existingByRole = new Map((mission.workers || []).map((worker) => [worker.role, worker]));
  mission.workers = getMissionStages(mission).map((stage) => {
    const template = workerTemplates.find((worker) => worker.role === stage.role) || {
      id: id("worker"),
      agent: stage.agent,
      role: stage.role,
      toolHint: "",
      taskGoal: "",
      context: "",
      acceptanceCriteria: [],
      output: [],
    };
    const existing = existingByRole.get(stage.role);
    const resetting = resetStages.has(stage.key);
    return {
      ...template,
      id: existing?.id || template.id,
      status: resetting ? "waiting" : mission[stage.artifactKey] ? "done" : existing?.status || "waiting",
      output: resetting
        ? [
            "CEO follow-up dispatched.",
            `Next instruction: ${(mission.followUps?.[0]?.prompt || "").slice(0, 120)}`,
          ]
        : existing?.output || template.output || [],
    };
  });
}

async function applyMissionFollowUp(mission, prompt, data, plannedOverride = null) {
  if (!Array.isArray(data.missions)) data.missions = [];
  if (!Array.isArray(data.watchMissions)) data.watchMissions = [];
  const normalizedMission = normalizeMission(mission);
  normalizedMission.outputDir = resolveMissionOutputDir(normalizedMission, data);
  ensureMissionCodexWorkdir(normalizedMission);
  const planned = plannedOverride || await planCeoMission(
    prompt,
    {
      mode: "follow_up",
      currentMission: {
        id: normalizedMission.id,
        title: normalizedMission.title,
        domain: normalizedMission.domain,
        status: normalizedMission.status,
        latestRequest: normalizedMission.followUps?.[0]?.prompt || normalizedMission.founderInput,
        hasApp: Boolean(normalizedMission.codeArtifact),
      },
      profile: sanitizeProfileForModel(data.profile || {}),
    },
    "follow_up",
    data,
  );
  const dispatch = planned.dispatch;
  const missionPlan = planned.missionPlan;
  const missionPlanStageKeys = stageKeysFromMissionPlan(missionPlan);
  const missionPlanWorkOrders = workOrdersFromMissionPlan(missionPlan);
  const executionBlocker = missionPlanExecutionBlocker(planned);
  if (executionBlocker) {
    const error = new Error(executionBlocker.message);
    error.statusCode = 409;
    error.code = executionBlocker.code;
    error.missionPlan = missionPlan;
    error.verification = planned.verification;
    error.dispatch = dispatch;
    throw error;
  }
  if (isWatchMissionPlan(missionPlan)) {
    const watchMission = createWatchMissionFromMissionPlan(prompt, missionPlan, data, normalizedMission.id);
    const blocker = getWatchDataSourceBlocker(data, watchMission);
    if (blocker) throw blocker;
    const followUp = {
      id: id("followup"),
      prompt: String(prompt || "").trim(),
      workOrders: missionPlanWorkOrders,
      contextResolution: dispatch.contextResolution,
      blueprint: dispatch.blueprint,
      reason: dispatch.reason,
      dispatcherProvider: dispatch.provider,
      missionPlan,
      createdAt: now(),
    };
    normalizedMission.followUps = [followUp, ...(normalizedMission.followUps || [])].slice(0, 20);
    normalizedMission.ceoDispatch = {
      workOrders: missionPlanWorkOrders,
      contextResolution: dispatch.contextResolution,
      blueprint: dispatch.blueprint,
      requiredTools: dispatch.requiredTools,
      reason: dispatch.reason,
      provider: dispatch.provider,
      error: dispatch.error || "",
      missionPlan,
      createdAt: now(),
    };
    normalizedMission.missionPlan = missionPlan;
    normalizedMission.ceoReply = missionPlan.ceoReply || buildWatchMissionCeoReply(watchMission);
    normalizedMission.delivery = undefined;
    if (missionPlanStageKeys.length) {
      resetArtifactsForDispatch(normalizedMission, { ...dispatch, missionPlan });
      reconcileWorkersForDispatch(normalizedMission, { ...dispatch, missionPlan });
      markFollowUpStages(normalizedMission, missionPlanStageKeys);
      normalizedMission.status = "queued";
    } else {
      normalizedMission.status = "watch_configured";
    }
    normalizedMission.updatedAt = now();
    const skillRuns = await executeMissionPlanCapabilityAdapters(data, normalizedMission, missionPlan, { prompt });
    return { mission: normalizedMission, followUp, dispatch, executionStages: missionPlanStageKeys, watchMission, ceoReply: normalizedMission.ceoReply, missionPlan, verification: planned.verification, toolRun: null, skillRuns };
  }
  const followUp = {
    id: id("followup"),
    prompt: String(prompt || "").trim(),
    workOrders: missionPlanWorkOrders,
    contextResolution: dispatch.contextResolution,
    blueprint: dispatch.blueprint,
    reason: dispatch.reason,
    dispatcherProvider: dispatch.provider,
    missionPlan,
    createdAt: now(),
  };
  normalizedMission.followUps = [followUp, ...(normalizedMission.followUps || [])].slice(0, 20);
  normalizedMission.ceoDispatch = {
    workOrders: missionPlanWorkOrders,
    contextResolution: dispatch.contextResolution,
    blueprint: dispatch.blueprint,
    requiredTools: dispatch.requiredTools,
    reason: dispatch.reason,
    provider: dispatch.provider,
    error: dispatch.error || "",
    missionPlan,
    createdAt: now(),
  };
  normalizedMission.missionPlan = missionPlan;
  normalizedMission.ceoReply = missionPlan.ceoReply || normalizedMission.ceoReply || "";
  const hasExecutableFollowUpWork = missionPlanStageKeys.length > 0;
  if (hasExecutableFollowUpWork) {
    normalizedMission.title = dispatch.missionTitle || normalizedMission.title;
    normalizedMission.domain = dispatch.domain || normalizedMission.domain;
    normalizedMission.goal = dispatch.intentSummary || followUp.prompt || normalizedMission.goal;
    if (dispatch.inputs?.length) normalizedMission.inputs = dispatch.inputs;
    if (dispatch.outputs?.length) normalizedMission.outputs = dispatch.outputs;
    if (dispatch.acceptanceCriteria?.length) normalizedMission.acceptanceCriteria = dispatch.acceptanceCriteria;
    normalizedMission.priority = dispatch.priority === "high" ? "high" : normalizedMission.priority;
  }
  let toolRun = null;
  if (hasExecutableFollowUpWork) {
    normalizedMission.status = "running";
    resetArtifactsForDispatch(normalizedMission, { ...dispatch, missionPlan });
    reconcileWorkersForDispatch(normalizedMission, { ...dispatch, missionPlan });
    markFollowUpStages(normalizedMission, missionPlanStageKeys);
  } else {
    normalizedMission.status = "answered";
  }
  normalizedMission.updatedAt = now();
  const skillRuns = await executeMissionPlanCapabilityAdapters(data, normalizedMission, missionPlan, { prompt });
  return {
    mission: normalizedMission,
    followUp,
    dispatch,
    executionStages: missionPlanStageKeys,
    missionPlan,
    verification: planned.verification,
    toolRun,
    skillRuns,
    ceoReply: normalizedMission.ceoReply,
  };
}

function plannerMissionContext(mission = null) {
  if (!mission) return null;
  const normalized = normalizeMission(mission);
  return {
    id: normalized.id,
    title: normalized.title,
    domain: normalized.domain,
    status: normalized.status,
    latestRequest: normalized.followUps?.[0]?.prompt || normalized.founderInput,
    hasApp: Boolean(normalized.codeArtifact),
  };
}

async function createMissionFromPlannedCommand(prompt, data, planned, autoRun = false) {
  if (!Array.isArray(data.missions)) data.missions = [];
  if (!Array.isArray(data.watchMissions)) data.watchMissions = [];
  const dispatch = planned.dispatch;
  const missionPlan = planned.missionPlan;
  const missionPlanStageKeys = stageKeysFromMissionPlan(missionPlan);
  const executionBlocker = missionPlanExecutionBlocker(planned);
  if (executionBlocker) {
    const error = new Error(executionBlocker.message);
    error.statusCode = 409;
    error.code = executionBlocker.code;
    error.missionPlan = missionPlan;
    error.verification = planned.verification;
    error.dispatch = dispatch;
    throw error;
  }
  let mission = applyMissionPlanToMission(createMissionShellFromPlan(prompt, missionPlan), missionPlan, dispatch);
  let watchMission = null;
  if (isWatchMissionPlan(missionPlan)) {
    watchMission = createWatchMissionFromMissionPlan(prompt, missionPlan, data, mission.id);
    const blocker = getWatchDataSourceBlocker(data, watchMission);
    if (blocker) {
      blocker.missionPlan = missionPlan;
      blocker.dispatch = dispatch;
      throw blocker;
    }
    mission.ceoReply = missionPlan.ceoReply || buildWatchMissionCeoReply(watchMission);
    mission.missionPlan = missionPlan;
    mission.delivery = undefined;
    if (missionPlanStageKeys.length) {
      mission = autoRun === false ? queueMission(mission) : runMissionPipeline(mission, data);
      mission.outputDir = ensureMissionCodexWorkdir(mission);
      ensureAgentRunsForMission(data, mission);
    } else {
      mission.status = "watch_configured";
      mission.outputDir = "";
      mission.updatedAt = now();
    }
    data.missions.unshift(mission);
    data.watchMissions = data.watchMissions || [];
    data.watchMissions.unshift(watchMission);
    const skillRuns = await executeMissionPlanCapabilityAdapters(data, mission, missionPlan, { prompt });
    return {
      mission,
      watchMission,
      ceoReply: mission.ceoReply,
      missionPlan,
      verification: planned.verification,
      dispatch,
      executionStages: missionPlanStageKeys,
      commandMode: "new_mission",
      skillRuns,
    };
  }
  if (missionPlanStageKeys.length) {
    mission = autoRun === false ? queueMission(mission) : runMissionPipeline(mission, data);
    mission.outputDir = ensureMissionCodexWorkdir(mission);
    ensureAgentRunsForMission(data, mission);
  } else {
    mission.status = "answered";
    mission.updatedAt = now();
  }
  data.missions.unshift(mission);
  const skillRuns = await executeMissionPlanCapabilityAdapters(data, mission, missionPlan, { prompt });
  return {
    mission,
    watchMission,
    missionPlan,
    verification: planned.verification,
    ceoReply: mission.ceoReply,
    dispatch,
    executionStages: missionPlanStageKeys,
    commandMode: "new_mission",
    skillRuns,
  };
}

async function executePlannedCeoCommand(data, {
  prompt = "",
  currentMission = null,
  currentIndex = -1,
  planned = null,
  autoRun = false,
} = {}) {
  if (!planned?.missionPlan) {
    const error = new Error("CEO MissionPlan is required before execution.");
    error.statusCode = 500;
    error.code = "MISSION_PLAN_REQUIRED";
    throw error;
  }
  const plan = planned.missionPlan;
  if (currentMission && plan.shouldCreateNewMission === false) {
    const result = await applyMissionFollowUp(currentMission, prompt, data, planned);
    if (currentIndex >= 0) data.missions[currentIndex] = result.mission;
    if (result.watchMission) {
      data.watchMissions = data.watchMissions || [];
      data.watchMissions.unshift(result.watchMission);
    }
    if (result.executionStages?.length) ensureAgentRunsForMission(data, result.mission);
    return { ...result, commandMode: "follow_up" };
  }
  return createMissionFromPlannedCommand(prompt, data, planned, autoRun);
}

async function executeCeoCommand(data, {
  prompt,
  currentMissionId = "",
  autoRun = false,
  attachments = [],
  plannedOverride = null,
} = {}) {
  const currentIndex = currentMissionId
    ? (data.missions || []).findIndex((mission) => mission.id === currentMissionId)
    : -1;
  const currentMission = currentIndex >= 0 ? data.missions[currentIndex] : null;
  const commandAttachments = resolveCommandAttachments(data, attachments);
  const completedVideoReuseReply = buildCompletedVideoReuseReplyResult(data, { prompt, currentMission, attachments: commandAttachments });
  if (completedVideoReuseReply) return completedVideoReuseReply;
  const fastReply = buildCeoFastReplyResult(data, { prompt, currentMission, attachments: commandAttachments });
  if (fastReply) return fastReply;
  const planned = plannedOverride || await planCeoMission(
    prompt,
    {
      mode: currentMission ? "command_with_context" : "command_new",
      currentMission,
      attachments: commandAttachments,
      profile: sanitizeProfileForModel(data.profile || {}),
      recentMissions: (data.missions || []).slice(0, 5).map((mission) => ({
        id: mission.id,
        title: mission.title,
        status: mission.status,
        domain: mission.domain,
      })),
    },
    currentMission ? "follow_up" : "new",
    data,
  );
  const result = await executePlannedCeoCommand(data, {
    prompt,
    currentMission,
    currentIndex,
    planned,
    autoRun,
  });
  if (commandAttachments.length && result.mission) {
    const existing = Array.isArray(result.mission.attachments) ? result.mission.attachments : [];
    const merged = [...commandAttachments, ...existing].map(normalizeAttachment);
    const seen = new Set();
    result.mission.attachments = merged.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    const resultIndex = (data.missions || []).findIndex((mission) => mission.id === result.mission.id);
    if (resultIndex >= 0) data.missions[resultIndex] = result.mission;
  }
  return result;
}

async function executeMissionStage(data, missionIndex, stageKey) {
  const stage = getAgentStage(stageKey);
  if (!stage) throw new Error(`Unknown agent stage: ${stageKey}`);
  const mission = normalizeMission(data.missions[missionIndex]);
  const allowedStageKeys = getMissionStageKeys(mission);
  if (!allowedStageKeys.includes(stage.key)) {
    const error = new Error(`${stage.role} is not part of the current CEO MissionPlan.`);
    error.statusCode = 409;
    error.code = "STAGE_NOT_IN_MISSION_PLAN";
    error.missionPlan = getMissionPlanForExecution(mission);
    throw error;
  }
  const agentRun = startAgentRun(data, mission, stageKey);
  try {
    let artifact;
    if (stageKey === "design") {
      artifact = await buildStageArtifact("design", mission, data);
      const worker = getMissionWorker(mission, "Design Agent");
      if (worker) {
        worker.status = "done";
        worker.output = formatWorkerOutput("design", artifact, mission);
      }
      mission.designArtifact = artifact;
    }
    if (stageKey === "code") {
      artifact = await buildStageArtifact("code", mission, data);
      const worker = getMissionWorker(mission, "Code Agent");
      if (worker) {
        worker.status = "done";
        worker.output = formatWorkerOutput("code", artifact, mission);
      }
      mission.codeArtifact = artifact;
    }
    if (stageKey === "qa") {
      if (missionRequiresDocumentArtifact(mission)) {
        artifact = await buildStageArtifact("qa", mission, data);
      } else {
        artifact = await buildStageArtifact("qa", mission, data);
        artifact = enrichQaArtifactWithDeliveryChecks(artifact, mission, data);
      }
      const worker = getMissionWorker(mission, "QA Agent");
      if (worker) {
        worker.status = "done";
        worker.output = formatWorkerOutput("qa", artifact, mission);
      }
      mission.qaArtifact = artifact;
    }
    if (stageKey === "cs") {
      artifact = await buildStageArtifact("cs", mission, data);
      const worker = getMissionWorker(mission, "CS Agent");
      if (worker) {
        worker.status = "done";
        worker.output = formatWorkerOutput("cs", artifact, mission);
      }
      mission.csArtifact = artifact;
    }
    const providerRunLogs = Array.isArray(artifact?._agentRunLogs) ? artifact._agentRunLogs : [];
    if (artifact && Object.prototype.hasOwnProperty.call(artifact, "_agentRunLogs")) {
      delete artifact._agentRunLogs;
    }
    for (const message of providerRunLogs) {
      agentRun.logs.push({ at: now(), level: "info", message: String(message).slice(0, 2000) });
    }
    const allDone = getMissionStages(mission).every((item) => getMissionWorker(mission, item.role)?.status === "done");
    mission.status = allDone ? "auto_completed" : "running";
    mission.updatedAt = now();
    data.missions[missionIndex] = mission;
    completeAgentRun(data, agentRun, mission, artifact);
    return { mission, artifact, agentRun: normalizeAgentRun(agentRun) };
  } catch (error) {
    failAgentRun(data, agentRun, error);
    data.missions[missionIndex] = mission;
    throw error;
  }
}

function buildCsDispatchPrompt(sourceMission, recommendation) {
  const acceptance = Array.isArray(recommendation.acceptanceCriteria)
    ? recommendation.acceptanceCriteria
    : normalizeList(recommendation.acceptanceCriteria);
  return [
    "Craft Agent 鍚?CEO 鍥炴祦涓€鏉＄敓浜т俊鍙凤紝璇?CEO 鍏堢悊瑙ｄ笟鍔＄洰鏍囷紝鍐嶇敓鎴愮粺涓€ MissionPlan銆?",
    `鏉ユ簮 Mission锛?{sourceMission.title}`,
    `涓氬姟棰嗗煙锛?{sourceMission.domain}`,
    `Craft 瑙傚療鍒扮殑闂鎴栨満浼氾細${recommendation.title}`,
    `鍘熷洜锛?{recommendation.reason}`,
    `Craft 鍒濇寤鸿鍙備笌鍛樺伐锛?{recommendation.dispatchTo}`,
    `寤鸿楠屾敹鏍囧噯锛?{acceptance.join(" / ") || "鐢?CEO 鏍规嵁涓婁笅鏂囪ˉ鍏?"}`,
    `鍘熷鐩爣锛?{sourceMission.goal}`,
    "璇?CEO 鍒ゆ柇杩欐槸缁х画褰撳墠 Mission銆佸垱寤烘柊 Mission銆佸彧鍥炲鑰佹澘锛岃繕鏄渶瑕侀厤缃悗鍐嶆墽琛屻€?",
  ].join("\n");
}

function blockedCeoResultFromError(error = {}) {
  const missionPlan = error.missionPlan || error.dispatch?.missionPlan || null;
  const verification = error.verification || missionPlan?.verification || null;
  const hasCeoDecision = missionPlan || error.dispatch || verification;
  if (!hasCeoDecision || error.statusCode !== 409) return null;
  const ceoReply = missionPlanBlockedOwnerReply(missionPlan, verification, error.message);
  const visibleMissionPlan = missionPlan
    ? {
        ...missionPlan,
        ceoReply,
        verification: verification || missionPlan.verification,
      }
    : missionPlan;
  return {
    mission: null,
    watchMission: null,
    ceoReply: missionPlan?.ceoReply || error.message || "CEO 宸插垽鏂綋鍓嶄换鍔￠渶瑕佽ˉ鍏呴厤缃悗鍐嶆墽琛屻€?",
    missionPlan,
    verification,
    ceoReply,
    missionPlan: visibleMissionPlan,
    executionStages: [],
    commandMode: "blocked_plan",
    blocked: true,
    error: {
      code: error.code || "MISSION_PLAN_BLOCKED",
      message: error.message || "Mission Plan blocked.",
      missingDataSource: error.missingDataSource || "",
      action: error.action || "",
    },
  };
}

function ceoResultResponsePayload(result = {}) {
  const {
    dispatch,
    ...payload
  } = result || {};
  return {
    ...payload,
    blueprint: result?.mission?.ceoDispatch?.blueprint || dispatch?.blueprint || null,
  };
}

function sendBlockedCeoResultIfPresent(res, data, error = {}) {
  const blockedResult = blockedCeoResultFromError(error);
  if (!blockedResult) return false;
  saveData(data);
  sendJson(res, 200, {
    ...ceoResultResponsePayload(blockedResult),
    state: buildClientState(data),
  });
  return true;
}

async function dispatchCsRecommendationToMission(data, sourceMissionId, recommendationIndex, options = {}) {
  const sourceIndex = data.missions.findIndex((mission) => mission.id === sourceMissionId);
  if (sourceIndex === -1) {
    const error = new Error("Mission not found");
    error.statusCode = 404;
    throw error;
  }
  let sourceMission = normalizeMission(data.missions[sourceIndex]);
  if (!sourceMission.csArtifact) sourceMission.csArtifact = buildCsArtifact(sourceMission, data);
  const originalCsArtifact = sourceMission.csArtifact;
  const recommendations = sourceMission.csArtifact.recommendedMissions || [];
  const recommendation = recommendations[recommendationIndex];
  if (!recommendation) {
    const error = new Error("Recommendation not found");
    error.statusCode = 404;
    throw error;
  }
  if (recommendation.dispatchedMissionId) {
    const existingMission = data.missions.find((mission) => mission.id === recommendation.dispatchedMissionId);
    if (existingMission) {
      data.missions[sourceIndex] = sourceMission;
      return {
        sourceMission,
        recommendation,
        mission: normalizeMission(existingMission),
        reused: true,
      };
    }
  }

  let ceoResult;
  const prompt = buildCsDispatchPrompt(sourceMission, recommendation);
  const plannedOverride = typeof options.plannedOverride === "function"
    ? options.plannedOverride({ data, prompt, sourceMission, recommendation })
    : options.plannedOverride || null;
  try {
    ceoResult = await executeCeoCommand(data, {
      prompt,
      currentMissionId: sourceMission.id,
      autoRun: false,
      plannedOverride,
    });
  } catch (error) {
    const blockedResult = blockedCeoResultFromError(error);
    if (!blockedResult) throw error;
    const blockedRecommendation = {
      ...recommendation,
      status: "blocked",
      ceoDispatchStatus: "blocked",
      dispatchedAt: now(),
      ceoReply: blockedResult.ceoReply,
      missionPlan: blockedResult.missionPlan,
      verification: blockedResult.verification,
      ceoResult: blockedResult,
      error: blockedResult.error,
    };
    const refreshedSourceIndex = data.missions.findIndex((mission) => mission.id === sourceMission.id);
    if (refreshedSourceIndex >= 0) {
      sourceMission = normalizeMission(data.missions[refreshedSourceIndex]);
      if (!sourceMission.csArtifact) {
        sourceMission.csArtifact = originalCsArtifact || buildCsArtifact(sourceMission, data);
      }
    }
    sourceMission.csArtifact.recommendedMissions[recommendationIndex] = blockedRecommendation;
    sourceMission.csArtifact.handoffToCeo = (sourceMission.csArtifact.recommendedMissions || []).map((item) => item.title);
    sourceMission.updatedAt = now();
    const sourceWriteIndex = refreshedSourceIndex >= 0 ? refreshedSourceIndex : sourceIndex;
    data.missions[sourceWriteIndex] = sourceMission;
    return {
      sourceMission,
      recommendation: blockedRecommendation,
      mission: null,
      ceoResult: blockedResult,
      blocked: true,
      reused: false,
    };
  }
  const followUpMission = normalizeMission(ceoResult.mission);
  followUpMission.source = "craft_recommendation";
  followUpMission.sourceMissionId = sourceMission.id;
  followUpMission.sourceRecommendationIndex = recommendationIndex;

  const dispatchedRecommendation = {
    ...recommendation,
    status: "dispatched",
    dispatchedMissionId: followUpMission.id,
    dispatchedAt: now(),
  };
  const refreshedSourceIndex = data.missions.findIndex((mission) => mission.id === sourceMission.id);
  if (refreshedSourceIndex >= 0) {
    sourceMission = normalizeMission(data.missions[refreshedSourceIndex]);
    if (!sourceMission.csArtifact) {
      sourceMission.csArtifact = originalCsArtifact || buildCsArtifact(sourceMission, data);
    }
  }
  sourceMission.csArtifact.recommendedMissions[recommendationIndex] = dispatchedRecommendation;
  sourceMission.csArtifact.handoffToCeo = (sourceMission.csArtifact.recommendedMissions || []).map((item) => item.title);
  sourceMission.updatedAt = now();

  const sourceWriteIndex = refreshedSourceIndex >= 0 ? refreshedSourceIndex : sourceIndex;
  data.missions[sourceWriteIndex] = sourceMission;
  const dispatchedIndex = data.missions.findIndex((mission) => mission.id === followUpMission.id);
  if (dispatchedIndex >= 0) {
    data.missions[dispatchedIndex] = followUpMission;
  } else {
    data.missions.unshift(followUpMission);
  }
  return {
    sourceMission,
    recommendation: dispatchedRecommendation,
    mission: followUpMission,
    ceoResult,
    reused: false,
  };
}

function createMissionFromPrompt(prompt) {
  void prompt;
  throw new Error("Deprecated prompt-to-mission parser disabled. Use CEO MissionPlan + createMissionShellFromPlan.");
}

function createMissionShellFromPlan(prompt = "", plan = {}) {
  const founderInput = String(prompt || "").trim();
  const title = String(plan.missionTitle || "CEO Mission Plan").trim();
  const goal = String(plan.understanding || founderInput || title).trim();
  return {
    id: id("mission"),
    title,
    founderInput,
    domain: String(plan.missionType || "mission_plan").trim(),
    goal,
    background: `CEO Mission Plan: ${goal}`,
    trigger: "Founder natural-language command handled by CEO Mission Planner.",
    inputs: [],
    outputs: [],
    acceptanceCriteria: [],
    priority: plan.priority === "high" ? "high" : "normal",
    status: "dispatched",
    createdAt: now(),
    updatedAt: now(),
    missionPlan: plan,
    workers: [],
  };
}

function applyCeoDispatchToMission(mission, dispatch) {
  if (!dispatch) return mission;
  const plan = dispatch.missionPlan || mission.missionPlan || null;
  if (!plan) {
    const error = new Error("CEO MissionPlan is required before applying dispatch to a Mission.");
    error.statusCode = 409;
    error.code = "MISSION_PLAN_REQUIRED";
    throw error;
  }
  const workOrders = workOrdersFromMissionPlan(plan);
  mission.title = dispatch.missionTitle || mission.title;
  mission.domain = dispatch.domain || mission.domain;
  mission.goal = dispatch.intentSummary || mission.goal;
  if (dispatch.inputs?.length) mission.inputs = dispatch.inputs;
  if (dispatch.outputs?.length) mission.outputs = dispatch.outputs;
  if (dispatch.acceptanceCriteria?.length) mission.acceptanceCriteria = dispatch.acceptanceCriteria;
  mission.priority = dispatch.priority === "high" ? "high" : "normal";
  mission.ceoDispatch = {
    workOrders,
    contextResolution: dispatch.contextResolution,
    blueprint: dispatch.blueprint || null,
    requiredTools: dispatch.requiredTools,
    reason: dispatch.reason,
    provider: dispatch.provider,
    error: dispatch.error || "",
    missionPlan: plan,
    createdAt: now(),
  };
  const workerDispatch = { ...dispatch, missionPlan: plan, workOrders };
  reconcileWorkersForDispatch(mission, workerDispatch);
  return mission;
}

function createWatchMissionFromMissionPlan(prompt, plan = {}, data = {}, missionId = "") {
  const profile = data.profile || {};
  const deliverable = missionPlanWatchDeliverable(plan) || {};
  const sourceType = resolvePlanWatchSourceType(deliverable, plan) || "configured";
  return normalizeWatchMission({
    id: id("watch"),
    title: deliverable.title || plan.missionTitle || "Watch Mission",
    goal: plan.understanding || String(prompt || "").trim(),
    sourceType,
    sourceNotes: "",
    watchRule: deliverable.watchRule || plan.understanding || "",
    outputLimit: deliverable.outputLimit || 5,
    cadence: {
      value: deliverable.cadence?.value || 1,
      unit: deliverable.cadence?.unit || "days",
      timeOfDay: deliverable.cadence?.timeOfDay || "08:00",
    },
    delivery: {
      channel: deliverable.channel || "workspace",
      recipient: deliverable.recipient || profile.ownerName || "",
    },
    boundary: deliverable.ownerVisibleResult || "Only output owner-actionable signals in a one-screen list.",
    linkedMissionId: missionId,
    status: "active",
    createdAt: now(),
    updatedAt: now(),
  });
}

function applyMissionPlanToMission(mission, plan = {}, dispatch = {}) {
  mission.title = plan.missionTitle || dispatch.missionTitle || mission.title;
  mission.domain = plan.missionType || dispatch.domain || mission.domain;
  mission.goal = plan.understanding || dispatch.intentSummary || mission.goal;
  mission.background = `CEO Mission Plan: ${plan.understanding || mission.goal}`;
  mission.inputs = dispatch.inputs?.length ? dispatch.inputs : mission.inputs;
  mission.outputs = dispatch.outputs?.length ? dispatch.outputs : mission.outputs;
  mission.acceptanceCriteria = dispatch.acceptanceCriteria?.length ? dispatch.acceptanceCriteria : mission.acceptanceCriteria;
  mission.priority = plan.priority === "high" ? "high" : "normal";
  mission.ceoReply = plan.ceoReply || mission.ceoReply || "";
  mission.missionPlan = plan;
  return applyCeoDispatchToMission(mission, {
    ...dispatch,
    missionPlan: plan,
  });
}

function normalizeMission(mission = {}) {
  const normalized = {
    ...mission,
    id: String(mission.id || id("mission")).trim(),
    title: String(mission.title || "鏈懡锟?Mission").trim(),
    founderInput: String(mission.founderInput || "").trim(),
    domain: String(mission.domain || "涓皬浼佷笟涓氬姟娴佺▼").trim(),
    goal: String(mission.goal || "").trim(),
    background: String(mission.background || "").trim(),
    trigger: String(mission.trigger || "鍒涘浜鸿緭鍏ヨ嚜鐒惰瑷€闇€锟?").trim(),
    inputs: normalizeList(mission.inputs),
    outputs: normalizeList(mission.outputs),
    acceptanceCriteria: normalizeList(mission.acceptanceCriteria),
    priority: mission.priority === "high" ? "high" : "normal",
    status: String(mission.status || "dispatched").trim(),
    createdAt: mission.createdAt || now(),
    updatedAt: mission.updatedAt || now(),
  };
  if (mission.outputDir) normalized.outputDir = String(mission.outputDir);
  if (mission.missionPlan) normalized.missionPlan = mission.missionPlan;
  if (mission.ceoReply) normalized.ceoReply = String(mission.ceoReply || "");
  normalized.followUps = Array.isArray(mission.followUps)
    ? mission.followUps.map((item) => {
        const followUpPlan = item.missionPlan || null;
        const normalizedFollowUp = {
          id: String(item.id || id("followup")),
          prompt: String(item.prompt || ""),
          workOrders: followUpPlan ? workOrdersFromMissionPlan(followUpPlan) : [],
          contextResolution: normalizeContextResolution(item.contextResolution || {}, item.prompt || "", {}),
          blueprint: item.blueprint || null,
          reason: String(item.reason || ""),
          dispatcherProvider: String(item.dispatcherProvider || item.provider || ""),
          missionPlan: followUpPlan,
          createdAt: item.createdAt || now(),
        };
        return normalizedFollowUp;
      })
    : [];
  if (mission.ceoDispatch) {
    const dispatchPlan = mission.ceoDispatch.missionPlan || normalized.missionPlan || mission.ceoDispatch.blueprint?.missionPlan || null;
    const workOrders = dispatchPlan ? workOrdersFromMissionPlan(dispatchPlan) : [];
    normalized.ceoDispatch = {
      ...mission.ceoDispatch,
      workOrders,
      contextResolution: normalizeContextResolution(mission.ceoDispatch.contextResolution || {}, getActiveMissionPrompt(normalized), {}),
      blueprint: mission.ceoDispatch.blueprint || null,
      requiredTools: normalizeList(mission.ceoDispatch.requiredTools),
      error: mission.ceoDispatch.error || "",
      missionPlan: dispatchPlan,
    };
    delete normalized.ceoDispatch.taskType;
    delete normalized.ceoDispatch.dispatchStages;
    delete normalized.ceoDispatch.toolAction;
  }
  normalized.workers = Array.isArray(mission.workers)
    ? mission.workers.map((worker) => ({
        ...worker,
        id: String(worker.id || id("worker")).trim(),
        agent: String(worker.agent || "Worker").trim(),
        role: String(worker.role || "Worker Agent").trim(),
        toolHint: String(worker.toolHint || "").trim(),
        status: String(worker.status || "done").trim(),
        taskGoal: String(worker.taskGoal || "").trim(),
        context: String(worker.context || "").trim(),
        acceptanceCriteria: normalizeList(worker.acceptanceCriteria),
        output: normalizeList(worker.output),
      }))
    : buildWorkerTasks(normalized);
  if (mission.designArtifact) {
    normalized.designArtifact = {
      ...mission.designArtifact,
      components: normalizeList(mission.designArtifact.components),
      states: normalizeList(mission.designArtifact.states),
      userFlow: normalizeList(mission.designArtifact.userFlow),
      handoffToCode: normalizeList(mission.designArtifact.handoffToCode),
      screens: Array.isArray(mission.designArtifact.screens) ? mission.designArtifact.screens : [],
      wireframe: Array.isArray(mission.designArtifact.wireframe) ? mission.designArtifact.wireframe : [],
    };
  }
  if (mission.codeArtifact) {
    normalized.codeArtifact = {
      ...mission.codeArtifact,
      architecture: normalizeList(mission.codeArtifact.architecture),
      apiRoutes: Array.isArray(mission.codeArtifact.apiRoutes) ? mission.codeArtifact.apiRoutes : [],
      dataModels: Array.isArray(mission.codeArtifact.dataModels) ? mission.codeArtifact.dataModels : [],
      filePlan: Array.isArray(mission.codeArtifact.filePlan) ? mission.codeArtifact.filePlan : [],
      milestones: normalizeList(mission.codeArtifact.milestones),
      handoffToQa: normalizeList(mission.codeArtifact.handoffToQa),
    };
  }
  if (mission.qaArtifact) {
    normalized.qaArtifact = {
      ...mission.qaArtifact,
      sourceArtifacts: mission.qaArtifact.sourceArtifacts || {},
      acceptanceTests: Array.isArray(mission.qaArtifact.acceptanceTests) ? mission.qaArtifact.acceptanceTests : [],
      edgeCases: normalizeList(mission.qaArtifact.edgeCases),
      riskChecks: normalizeList(mission.qaArtifact.riskChecks),
      regressionCandidates: Array.isArray(mission.qaArtifact.regressionCandidates)
        ? mission.qaArtifact.regressionCandidates.map(normalizeEvalCase)
        : [],
      releaseGate: normalizeList(mission.qaArtifact.releaseGate),
    };
  }
  if (mission.csArtifact) {
    normalized.csArtifact = {
      ...mission.csArtifact,
      sourceWindow: mission.csArtifact.sourceWindow || {},
      feedbackSignals: Array.isArray(mission.csArtifact.feedbackSignals) ? mission.csArtifact.feedbackSignals : [],
      bugReports: Array.isArray(mission.csArtifact.bugReports) ? mission.csArtifact.bugReports : [],
      featureRequests: Array.isArray(mission.csArtifact.featureRequests) ? mission.csArtifact.featureRequests : [],
      recommendedMissions: Array.isArray(mission.csArtifact.recommendedMissions)
        ? mission.csArtifact.recommendedMissions
        : [],
      nextActions: normalizeList(mission.csArtifact.nextActions),
      handoffToCeo: normalizeList(mission.csArtifact.handoffToCeo),
      emailDelivery: mission.csArtifact.emailDelivery || null,
    };
  }
  repairDocumentRecipientContext(normalized);
  return normalized;
}

function normalizeRuntimeData(data) {
  const normalized = {
    ...data,
    knowledgeDocuments: (data.knowledgeDocuments || []).map(normalizeKnowledgeDocument),
    missions: (data.missions || []).map(normalizeMission),
    agentRuns: (data.agentRuns || []).map(normalizeAgentRun),
    deployments: (data.deployments || []).map(normalizeDeployment),
    toolRuns: (data.toolRuns || []).map(normalizeToolRun),
    inboxItems: (data.inboxItems || []).map(normalizeInboxItem),
    watchMissions: (data.watchMissions || []).map(normalizeWatchMission),
    watchRuns: (data.watchRuns || []).map(normalizeWatchRun),
    dataSources: (data.dataSources || []).map(normalizeDataSource),
    attachments: (data.attachments || []).map(normalizeAttachment),
    documentSources: (data.documentSources || []).map(normalizeDocumentSource),
    customerService: normalizeCustomerServiceState(data.customerService || {}),
    profile: normalizeProfile(data.profile || {}),
  };
  ensureCustomerServiceKnowledgeDocuments(normalized);
  syncCustomerServiceKnowledgeFromDocs(normalized);
  ensureAgentRunsForAllMissions(normalized);
  if (Array.isArray(data.evaluationCases)) {
    normalized.evaluationCases = data.evaluationCases.map(normalizeEvalCase);
  }
  return normalized;
}

function knowledgeSearchText(doc) {
  const normalizedDoc = normalizeKnowledgeDocument(doc);
  return [
    normalizedDoc.title,
    normalizedDoc.type,
    normalizedDoc.source,
    normalizedDoc.tags.join(" "),
    normalizedDoc.aliases.join(" "),
    normalizedDoc.question,
    normalizedDoc.answer,
    normalizedDoc.content,
  ]
    .filter(Boolean)
    .join(" ");
}

function parseHumanResolution(doc) {
  const normalizedDoc = normalizeKnowledgeDocument(doc);
  if (normalizedDoc.status === "inactive") return null;
  const isHumanResolution =
    normalizedDoc.source === "human_resolution" ||
    normalizedDoc.type === "Human Resolution" ||
    normalizedDoc.tags.includes("浜哄伐娌夋穩");
  if (!isHumanResolution && (!normalizedDoc.question || !normalizedDoc.answer)) return null;
  const question = normalizedDoc.question;
  const reply = normalizedDoc.answer;
  if (!question || !reply) return null;
  return { doc: normalizedDoc, question, reply, aliases: normalizedDoc.aliases };
}

function isQuestionMatch(query, storedQuestion) {
  const normalizedQuery = normalizeMatchText(query);
  const normalizedStored = normalizeMatchText(storedQuestion);
  if (!normalizedQuery || !normalizedStored) return false;
  if (normalizedQuery === normalizedStored) return true;
  if (normalizedQuery.length >= 4 && normalizedStored.includes(normalizedQuery)) return true;
  return normalizedStored.length >= 4 && normalizedQuery.includes(normalizedStored);
}

function findHumanResolutionMatch(query, docs) {
  for (const doc of docs) {
    const resolution = parseHumanResolution(doc);
    if (
      resolution &&
      (isQuestionMatch(query, resolution.question) ||
        resolution.aliases.some((alias) => isQuestionMatch(query, alias)))
    ) {
      return resolution;
    }
  }
  return null;
}

function isGreeting(text) {
  const normalized = normalizeMatchText(text);
  return ["浣犲ソ", "鎮ㄥソ", "鍝堝柦", "鍝堝暟", "hello", "hi", "hey"].includes(normalized);
}

function getIntentName(intent) {
  return typeof intent === "string" ? intent : intent?.intent || "general";
}

function expandQueryByIntent(query, intent) {
  const intentName = getIntentName(intent);
  const expansions = {
    pricing: "浠锋牸 澶氬皯閽?瀛﹁垂 璐圭敤 浼樻儬 鎶ュ悕璐?瀹氶噾 灏炬 鎷煎洟 2999 鍏?鎶?鍑?",
    schedule: "寮€璇?鏃堕棿 浠€涔堟椂鍊?姣忓懆 鍛ㄥ叚 鐩存挱璇?璇剧▼鍛ㄦ湡 鍛ㄦ湡",
    trial: "璇曞惉 浣撻獙璇?浣撻獙 棰勭害 濮撳悕 鎵嬫満鍙?鐩存挱闂撮摼鎺?",
    refund: "閫€娆?閫€璐?杞彮 娌℃椂闂?寮€璇惧墠 寮€璇惧悗 鍞悗",
    invoice_contract: "鍙戠エ 鍚堝悓 瀵瑰叕浠樻 璐㈠姟 浼佷笟瀹㈡埛",
    teacher: "鑰佸笀 甯堣祫 璁插笀 椤圭洰缁忛獙 鍔╂暀",
    risk_sensitive: "淇濊瘉 鍖呰繃 鏈堣柂 鎵胯 鎶曡瘔 璧斿伩 椋庨櫓",
  };
  return `${query} ${expansions[intentName] || ""}`;
}

function scoreIntentFit(doc, intent) {
  const intentName = getIntentName(intent);
  const keywordMap = {
    pricing: ["浠锋牸", "澶氬皯閽?", "澶氬皯", "瀛﹁垂", "璐圭敤", "浼樻儬", "鎶ュ悕", "鎶ュ悕璐?", "瀹氶噾", "灏炬", "鎷煎洟", "2999", "鍏?"],
    schedule: ["寮€璇?", "鏃堕棿", "姣忓懆", "鍛ㄥ叚", "鐩存挱璇?", "璇剧▼鍛ㄦ湡", "鍛ㄦ湡"],
    trial: ["璇曞惉", "浣撻獙璇?", "浣撻獙", "棰勭害", "鐩存挱闂撮摼鎺?"],
    refund: ["閫€娆?", "閫€璐?", "杞彮", "娌℃椂闂?", "寮€璇惧墠", "寮€璇惧悗", "鍞悗"],
    invoice_contract: ["鍙戠エ", "鍚堝悓", "瀵瑰叕", "璐㈠姟", "浼佷笟瀹㈡埛"],
    teacher: ["鑰佸笀", "甯堣祫", "璁插笀", "椤圭洰缁忛獙", "鍔╂暀"],
    risk_sensitive: ["淇濊瘉", "鍖呰繃", "鏈堣柂", "鎵胯", "鎶曡瘔", "璧斿伩"],
  };
  const keywords = keywordMap[intentName] || [];
  if (!keywords.length) return 0;
  const haystack = knowledgeSearchText(doc).toLowerCase();
  return keywords.reduce((sum, keyword) => {
    const token = keyword.toLowerCase();
    if (!haystack.includes(token)) return sum;
    const titleBoost = doc.title.toLowerCase().includes(token) ? 8 : 0;
    const tagBoost = doc.tags.join(" ").toLowerCase().includes(token) ? 6 : 0;
    return sum + 5 + titleBoost + tagBoost;
  }, 0);
}

function classifyIntent(content) {
  const text = String(content || "").toLowerCase();
  if (/鐢佃瘽|鎵嬫満鍙穦鑱旂郴鏂瑰紡|鑱旂郴/.test(text)) {
    return {
      intent: "general",
      confidence: 0.42,
      matchedKeywords: ["contact"],
    };
  }
  const rules = [
    ["risk_sensitive", ["淇濊瘉", "鍖呰繃", "鏈堣柂", "鎵胯", "鎶曡瘔", "璧斿伩"]],
    ["invoice_contract", ["鍙戠エ", "鍚堝悓", "瀵瑰叕", "璐㈠姟", "鍥㈡姤", "浼佷笟"]],
    ["refund", ["閫€娆?", "閫€璐?", "涓嶆兂瀛?", "娌℃椂闂?", "杞彮", "鍞悗"]],
    ["trial", ["璇曞惉", "浣撻獙璇?", "浣撻獙", "棰勭害"]],
    ["pricing", ["浠锋牸", "澶氬皯閽?", "澶氬皯", "瀛﹁垂", "璐圭敤", "浼樻儬", "鎶ュ悕璐?", "鎶ュ悕", "瀹氶噾", "鎷煎洟"]],
    ["schedule", ["寮€璇?", "鏃堕棿", "姣忓懆", "浠€涔堟椂鍊?", "鍑犵偣", "鍛ㄦ湡"]],
    ["teacher", ["鑰佸笀", "甯堣祫", "璁插笀", "椤圭洰缁忛獙", "鍔╂暀"]],
  ];
  const matched = rules.find(([, keywords]) => keywords.some((keyword) => text.includes(keyword)));
  return {
    intent: matched ? matched[0] : "general",
    confidence: matched ? 0.86 : 0.48,
    matchedKeywords: matched ? matched[1].filter((keyword) => text.includes(keyword)) : [],
  };
}

function searchKnowledge(data, query, intent = "general", limit = 3) {
  if (typeof intent === "number") {
    limit = intent;
    intent = "general";
  }
  const terms = extractTerms(expandQueryByIntent(query, intent));
  const normalizedQuery = normalizeMatchText(query);
  return data.knowledgeDocuments
    .map(normalizeKnowledgeDocument)
    .filter((doc) => doc.status !== "inactive")
    .map((doc) => {
      const searchText = knowledgeSearchText(doc);
      const haystack = searchText.toLowerCase();
      const normalizedHaystack = normalizeMatchText(haystack);
      const humanResolution = parseHumanResolution(doc);
      const exactQuestionBoost =
        humanResolution && isQuestionMatch(query, humanResolution.question) ? 60 : 0;
      const exactContentBoost =
        !humanResolution && normalizedQuery && normalizedQuery.length >= 2 && normalizedHaystack.includes(normalizedQuery) ? 10 : 0;
      const humanResolutionBoost = exactQuestionBoost > 0 ? 8 : 0;
      const score = terms.reduce((sum, term) => {
        if (!haystack.includes(term)) return sum;
        const titleBoost = doc.title.toLowerCase().includes(term) ? 4 : 0;
        const tagBoost = doc.tags.join(" ").toLowerCase().includes(term) ? 3 : 0;
        return sum + 2 + titleBoost + tagBoost;
      }, 0) + scoreIntentFit(doc, intent) + exactQuestionBoost + exactContentBoost + humanResolutionBoost;
      return { ...doc, score };
    })
    .filter((doc) => doc.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function pickEvidence(query, docs, intent = "general") {
  const terms = extractTerms(expandQueryByIntent(query, intent));
  const sentences = docs
    .map(normalizeKnowledgeDocument)
    .filter((doc) => doc.type !== "Human Resolution" && doc.source !== "human_resolution" && doc.status !== "inactive")
    .flatMap((doc) =>
      doc.content
        .split(/[.!?。！？；;]+/)
        .map((sentence) => ({ doc, sentence: sentence.trim() }))
        .filter((item) => item.sentence),
    )
    .map((item) => ({
      ...item,
      score: terms.reduce((sum, term) => sum + (item.sentence.toLowerCase().includes(term) ? 1 : 0), 0),
    }))
    .sort((a, b) => b.score - a.score);

  return sentences.slice(0, 3).map((item) => item.sentence);
}

function generateReply(message, intent, docs) {
  const topScore = docs[0]?.score || 0;
  const humanResolution = findHumanResolutionMatch(message.content, docs);
  if (humanResolution) {
    const content = humanResolution.reply;
    const fromHumanResolution =
      humanResolution.doc.source === "human_resolution" ||
      humanResolution.doc.type === "Human Resolution" ||
      humanResolution.doc.tags.includes("浜哄伐娌夋穩");
    return {
      content,
      confidence: 0.96,
      needsHuman: false,
      reason: fromHumanResolution ? "鍛戒腑浜哄伐娌夋穩锛屽鐢ㄥ凡纭鍥炲" : "鍛戒腑缁撴瀯锟?FAQ锛屽鐢ㄦ爣鍑嗗洖锟?",
      citations: [humanResolution.doc.id],
      estimatedCost: estimateCost(message.content, content),
    };
  }

  if (isGreeting(message.content)) {
    const content = "浣犲ソ锛屾垜鍦ㄣ€備綘鍙互鐩存帴闂绋嬩环鏍笺€佸紑璇炬椂闂淬€佽瘯鍚绾︺€侀€€娆捐浆鐝€佸彂绁ㄥ悎鍚岀瓑闂銆?";
    return {
      content,
      confidence: 0.92,
      needsHuman: false,
      reason: "璇嗗埆涓洪€氱敤闂€欙紝杩斿洖寮曞鍥炲",
      citations: [],
      estimatedCost: estimateCost(message.content, content),
    };
  }

  const sensitive = ["risk_sensitive", "invoice_contract"].includes(intent.intent);
  const beforeStartRefund = /寮€璇惧墠/.test(message.content);
  const refundAfterStart =
    intent.intent === "refund" && !beforeStartRefund && /(寮€璇惧悗|宸茬粡|寮€璇句簡|涓嶆兂瀛鍏ㄩ|閫€璐箌閫€娆緗鍞悗)/.test(message.content);
  const needsHuman = sensitive || refundAfterStart || topScore < 4;
  const confidence = needsHuman
    ? Math.min(0.7, 0.32 + topScore / 30)
    : Math.min(0.94, 0.58 + topScore / 24 + docs.length * 0.04);
  const evidence = pickEvidence(message.content, docs, intent.intent);
  const citations = docs.map((doc) => doc.id);

  if (!docs.length) {
    return {
      content:
        "杩欎釜闂鐩墠鐭ヨ瘑搴撻噷娌℃湁鍙潬绛旀銆傛垜宸茬粡涓轰綘杞汉宸ュ鐞嗭紝宸ヤ綔浜哄憳浼氳ˉ鍏呯‘璁ゅ悗鍥炲锟?",
      confidence: 0.28,
      needsHuman: true,
      reason: "鐭ヨ瘑搴撴棤鍖归厤鍐呭",
      citations: [],
      estimatedCost: estimateCost(message.content, ""),
    };
  }

  if (needsHuman) {
    const reason = sensitive
      ? "High-risk issue involving contract, invoice, promise, or complaint"
      : refundAfterStart
        ? "Refund after course start requires human judgment"
        : "Retrieved context confidence is insufficient";
    return {
      content:
        `This question needs human confirmation before replying. Relevant materials found: ${docs
          .map((doc) => doc.title)
          .join(", ")}. Customer service should handle it based on the customer's specific situation.`,
      confidence,
      needsHuman: true,
      reason,
      citations,
      estimatedCost: estimateCost(message.content, evidence.join("")),
    };
  }

  if (intent.intent === "pricing") {
    const priceDoc = docs.find((doc) => /鏍囧噯浠锋牸|浠锋牸|瀛﹁垂|浼樻儬|瀹氶噾|鎷煎洟|鎶ュ悕/.test(knowledgeSearchText(doc)));
    if (priceDoc) {
      const sentences = priceDoc.content
        .split(/[.!?。！？；;]+/)
        .map((sentence) => sentence.trim())
        .filter(Boolean);
      const preferred = [
        ...sentences.filter((sentence) => /standard price|price|tuition|fee/i.test(sentence)),
        ...sentences.filter((sentence) => /deposit|balance/i.test(sentence)),
        ...sentences.filter((sentence) => /discount|promotion|group/i.test(sentence)),
      ];
      const uniqueSentences = [...new Set(preferred.length ? preferred : sentences)].slice(0, 4);
      const content = `${uniqueSentences.join(". ")}.\n\nIf you want to enroll, continue confirming class type, headcount, and discount eligibility.`;
      return {
        content,
        confidence,
        needsHuman: false,
        reason: "Matched pricing policy and generated a pricing-intent reply.",
        citations: [priceDoc.id],
        estimatedCost: estimateCost(message.content, content),
      };
    }
  }

  const answer = evidence.length
    ? `${evidence.join(". ")}.`
    : docs[0].content.slice(0, 140) + (docs[0].content.length > 140 ? "..." : "");
  const guidance =
    intent.intent === "trial"
      ? "If you want to book a trial lesson, leave your name, phone number, and convenient class time."
      : intent.intent === "pricing"
        ? "If you want to enroll, continue confirming class type, headcount, and discount eligibility."
        : "If you have more details, share them and I will continue checking.";

  return {
    content: `${answer}\n\n${guidance}`,
    confidence,
    needsHuman: false,
    reason: "鐭ヨ瘑搴撳懡涓笖椋庨櫓鍙帶",
    citations,
    estimatedCost: estimateCost(message.content, answer),
  };
}

function estimateCost(input, output) {
  const inputTokens = Math.ceil(String(input || "").length / 2);
  const outputTokens = Math.ceil(String(output || "").length / 2);
  return Number(((inputTokens * 0.0000015 + outputTokens * 0.0000045) || 0).toFixed(6));
}

function ensureConversation(data, conversationId, customerName) {
  if (conversationId) {
    const existing = data.conversations.find((item) => item.id === conversationId);
    if (existing) return existing;
  }
  const conversation = {
    id: id("conv"),
    customerName: customerName || "鏂拌锟?",
    channel: "Web Chat",
    status: "active",
    createdAt: now(),
    updatedAt: now(),
  };
  data.conversations.unshift(conversation);
  return conversation;
}

function appendMessage(data, conversationId, role, content, extra = {}) {
  const message = {
    id: id("msg"),
    conversationId,
    role,
    content,
    createdAt: now(),
    ...extra,
  };
  data.messages.push(message);
  return message;
}

function processCustomerMessage(data, payload, options = {}) {
  const started = Date.now();
  const conversation = ensureConversation(data, payload.conversationId, payload.customerName);
  conversation.updatedAt = now();
  const customerMessage = appendMessage(data, conversation.id, "customer", payload.content);
  const run = createRun(data, conversation.id, customerMessage.id);
  recordStep(
    data,
    run.id,
    "receive_message",
    { conversationId: conversation.id },
    { messageId: customerMessage.id, content: payload.content },
    started,
  );

  const intentStarted = Date.now();
  const intent = classifyIntent(payload.content);
  run.currentStep = "classify_intent";
  recordStep(data, run.id, "classify_intent", { content: payload.content }, intent, intentStarted, 0.00002);

  const searchStarted = Date.now();
  const docs = searchKnowledge(data, payload.content, intent);
  run.currentStep = "retrieve_knowledge";
  recordStep(
    data,
    run.id,
    "retrieve_knowledge",
    { query: payload.content, limit: 3 },
    {
      hitCount: docs.length,
      hits: docs.map((doc) => ({ id: doc.id, title: doc.title, score: doc.score })),
    },
    searchStarted,
  );

  const replyStarted = Date.now();
  const reply = generateReply(customerMessage, intent, docs);
  run.currentStep = "generate_reply";
  recordStep(
    data,
    run.id,
    "generate_reply",
    { intent: intent.intent, documentIds: docs.map((doc) => doc.id) },
    {
      confidence: reply.confidence,
      needsHuman: reply.needsHuman,
      reason: reply.reason,
      preview: reply.content.slice(0, 160),
    },
    replyStarted,
    reply.estimatedCost,
  );

  const routeStarted = Date.now();
  if (reply.needsHuman) {
    const ticket = {
      id: id("ticket"),
      conversationId: conversation.id,
      title: buildTicketTitle(customerMessage.content, intent.intent),
      reason: reply.reason,
      status: "open",
      priority: intent.intent === "risk_sensitive" ? "high" : "normal",
      customerMessage: customerMessage.content,
      suggestedReply: reply.content,
      citations: reply.citations,
      createdAt: now(),
      updatedAt: now(),
    };
    if (!options.dryRun) data.tickets.unshift(ticket);
    run.status = "waiting_human";
    run.route = "handoff";
    run.currentStep = "create_ticket";
    run.endedAt = now();
    recordStep(
      data,
      run.id,
      "route_decision",
      { confidence: reply.confidence },
      { route: "handoff", ticketId: ticket.id, reason: reply.reason },
      routeStarted,
    );
    return { conversation, customerMessage, run, route: "handoff", ticket, reply, intent, docs };
  }

  const aiMessage = appendMessage(data, conversation.id, "ai", reply.content, {
    citations: reply.citations,
    confidence: reply.confidence,
  });
  run.status = "completed";
  run.route = "auto_reply";
  run.currentStep = "save_ai_reply";
  run.endedAt = now();
  recordStep(
    data,
    run.id,
    "route_decision",
    { confidence: reply.confidence },
    { route: "auto_reply", messageId: aiMessage.id, reason: reply.reason },
    routeStarted,
  );
  return { conversation, customerMessage, aiMessage, run, route: "auto_reply", reply, intent, docs };
}

function suggestDouyinPrivateMessageReply(data, body = {}) {
  const content = String(body.content || "").trim();
  if (!content) {
    const error = new Error("璇峰厛绮樿创涓€鏉℃姈闊崇淇°€?");
    error.statusCode = 400;
    throw error;
  }
  const scratch = normalizeRuntimeData(JSON.parse(JSON.stringify(data)));
  const result = processCustomerMessage(
    scratch,
    {
      conversationId: body.conversationId || "conv_douyin_private_message_assistant",
      customerName: body.customerName || "鎶栭煶瀹㈡埛",
      content,
    },
    { dryRun: true },
  );
  const suggestion = {
    mode: "personal_semi_auto",
    channel: "douyin_private_message",
    customerMessage: content,
    reply: result.reply.content,
    confidence: result.reply.confidence,
    route: result.route,
    intent: result.intent.intent,
    needsHuman: result.reply.needsHuman,
    reason: result.reply.reason,
    citations: result.reply.citations || [],
    boundary: "褰撳墠鏄釜浜哄彿鍗婅嚜鍔ㄥ缓璁細绯荤粺涓嶈鍙栥€佷笉鑷姩鍙戦€佹姈闊崇淇★紱浣犵‘璁ゅ悗澶嶅埗鍒版姈闊冲彂閫併€?",
    createdAt: now(),
  };
  const toolRun = createToolRun(
    data,
    "douyin_private_message_reply_suggestion",
    { source: "manual_paste", content },
    "completed",
    suggestion,
  );
  toolRun.logs.push({
    at: now(),
    level: "info",
    message: `Generated Douyin private message reply suggestion. route=${suggestion.route}, confidence=${suggestion.confidence}`,
  });
  return { suggestion, toolRun };
}

function buildTicketTitle(content, intent) {
  const map = {
    refund: "閫€锟?杞彮闇€瑕佷汉宸ョ‘锟?",
    invoice_contract: "鍚堝悓/鍙戠エ/瀵瑰叕浠樻鍜ㄨ",
    risk_sensitive: "楂橀闄╂壙璇烘垨鎶曡瘔闂",
    general: "鐭ヨ瘑搴撴湭瑕嗙洊闂",
  };
  return map[intent] || `浜哄伐澶勭悊${String(content).slice(0, 18)}`;
}

function summarize(data) {
  const totalRuns = data.workflowRuns.length;
  const autoRuns = data.workflowRuns.filter((run) => run.route === "auto_reply").length;
  const handoffRuns = data.workflowRuns.filter((run) => run.route === "handoff").length;
  const completedSteps = data.workflowSteps.filter((step) => step.status === "completed");
  const avgLatency =
    completedSteps.length === 0
      ? 0
      : Math.round(completedSteps.reduce((sum, step) => sum + step.latencyMs, 0) / completedSteps.length);
  const modelCost = completedSteps.reduce((sum, step) => sum + Number(step.modelCost || 0), 0);
  const openTickets = data.tickets.filter((ticket) => ticket.status === "open").length;
  const missions = data.missions || [];
  const workerTasks = missions.flatMap((mission) => mission.workers || []);
  const completedWorkerTasks = workerTasks.filter((task) => task.status === "done").length;
  const agentRuns = data.agentRuns || [];
  const queuedAgentRuns = agentRuns.filter((run) => run.status === "queued").length;
  const runningAgentRuns = agentRuns.filter((run) => run.status === "running").length;
  const failedAgentRuns = agentRuns.filter((run) => run.status === "failed").length;
  const deployments = data.deployments || [];
  const publishedDeployments = deployments.filter((deployment) => deployment.status === "deployed" || deployment.publicUrl).length;
  const inboxItems = data.inboxItems || [];
  const openInboxItems = inboxItems.filter((item) => item.status !== "archived" && item.status !== "resolved").length;
  const toolRuns = data.toolRuns || [];
  const watchMissions = data.watchMissions || [];
  const watchRuns = data.watchRuns || [];
  const activeWatchMissions = watchMissions.filter((mission) => mission.status === "active").length;
  return {
    totalRuns,
    autoRuns,
    handoffRuns,
    automationRate: totalRuns ? Math.round((autoRuns / totalRuns) * 100) : 0,
    handoffRate: totalRuns ? Math.round((handoffRuns / totalRuns) * 100) : 0,
    openTickets,
    knowledgeCount: data.knowledgeDocuments.length,
    missionCount: missions.length,
    workerTaskCount: workerTasks.length,
    completedWorkerTasks,
    agentRunCount: agentRuns.length,
    queuedAgentRuns,
    runningAgentRuns,
    failedAgentRuns,
    deploymentCount: deployments.length,
    publishedDeployments,
    inboxItemCount: inboxItems.length,
    openInboxItems,
    toolRunCount: toolRuns.length,
    watchMissionCount: watchMissions.length,
    activeWatchMissions,
    watchRunCount: watchRuns.length,
    avgLatency,
    modelCost: Number(modelCost.toFixed(6)),
  };
}

function runEvaluations(data) {
  const activeEvalCases = getEvaluationCases(data);
  const results = activeEvalCases.map((testCase) => {
    const scratch = JSON.parse(JSON.stringify(data));
    if (testCase.setupKnowledge) {
      scratch.knowledgeDocuments.unshift(...testCase.setupKnowledge.map(normalizeKnowledgeDocument));
    }
    const result = processCustomerMessage(
      scratch,
      {
        customerName: "Eval Runner",
        content: testCase.question,
      },
      { dryRun: true },
    );
    const passIntent = result.intent.intent === testCase.expectedIntent;
    const passRoute = result.route === testCase.expectedRoute;
    const passReply =
      !testCase.expectedReplyIncludes ||
      testCase.expectedReplyIncludes.every((text) => result.reply.content.includes(text));
    return {
      id: testCase.id,
      question: testCase.question,
      expectedIntent: testCase.expectedIntent,
      actualIntent: result.intent.intent,
      expectedRoute: testCase.expectedRoute,
      actualRoute: result.route,
      expectedReplyIncludes: testCase.expectedReplyIncludes || [],
      passReply,
      confidence: Number(result.reply.confidence.toFixed(2)),
      passed: passIntent && passRoute && passReply,
      reason: result.reply.reason,
      replyPreview: result.reply.content.slice(0, 160),
      createdAt: now(),
    };
  });

  const evaluation = {
    id: id("evalrun"),
    createdAt: now(),
    total: results.length,
    passed: results.filter((item) => item.passed).length,
    results,
  };
  data.evaluations.unshift(evaluation);
  return evaluation;
}

function publishMissionDeployment(data, missionId) {
  const mission = (data.missions || []).find((item) => item.id === missionId);
  if (!mission) {
    const error = new Error("Mission not found");
    error.statusCode = 404;
    throw error;
  }
  const normalizedMission = normalizeMission(mission);
  const delivery = buildMissionDelivery(normalizedMission, data);
  if (!delivery.artifactHasApp) {
    const error = new Error("Code Agent has not produced an index.html deliverable yet");
    error.statusCode = 400;
    throw error;
  }
  const profile = normalizeProfile(data.profile || {});
  const config = deploymentConfigStatus(profile);
  const urls = buildDeploymentUrls(profile, normalizedMission);
  const existingIndex = (data.deployments || []).findIndex((item) => item.missionId === missionId);
  const status = config.ready ? "ready_to_deploy" : "needs_config";
  const deployment = normalizeDeployment({
    ...(existingIndex >= 0 ? data.deployments[existingIndex] : {}),
    missionId,
    name: normalizedMission.title,
    status,
    mode: delivery.mode,
    localUrl: delivery.appUrl,
    publicUrl: urls.publicUrl,
    adminUrl: urls.adminUrl,
    outputDir: delivery.outputDir,
    target: {
      mode: profile.deployment.mode,
      host: profile.deployment.host,
      username: profile.deployment.username,
      remotePath: profile.deployment.remotePath,
      domain: profile.deployment.domain,
      processManager: profile.deployment.processManager,
      missing: config.missing,
    },
    logs: [
      {
        at: now(),
        level: config.ready ? "info" : "warn",
        message: config.ready
          ? "Deployment profile is complete. The next executor can upload this output directory and bind the public URL."
          : `Deployment profile is incomplete: ${config.missing.join(", ")}`,
      },
      {
        at: now(),
        level: "info",
        message: `Output directory: ${delivery.outputDir}`,
      },
    ],
    updatedAt: now(),
  });
  const deploymentPackage = buildDeploymentPackage(data, normalizedMission, delivery, deployment.id);
  deployment.packageDir = deploymentPackage.packageDir;
  deployment.packageUrl = deploymentPackage.packageUrl;
  deployment.manifestFile = deploymentPackage.manifestFile;
  deployment.logs.push({
    at: now(),
    level: "info",
    message: `Local publish package prepared: ${deployment.packageDir}`,
  });
  if (existingIndex >= 0) {
    data.deployments[existingIndex] = deployment;
  } else {
    data.deployments.unshift(deployment);
  }
  const toolRun = createToolRun(
    data,
    "deploy_app",
    {
      missionId,
      outputDir: delivery.outputDir,
      files: delivery.files,
      target: deployment.target,
    },
    config.ready ? "ready" : "blocked",
    {
      localUrl: delivery.appUrl,
      packageUrl: deployment.packageUrl,
      publicUrl: deployment.publicUrl,
      adminUrl: deployment.adminUrl,
      manifestFile: deployment.manifestFile,
      missing: config.missing,
    },
    config.ready ? "" : "Deployment profile is incomplete.",
  );
  return { mission: normalizedMission, delivery, deployment, toolRun };
}

async function scanEmailInbox(data) {
  const profile = normalizeProfile(data.profile || {});
  const email = profile.email;
  const missing = [];
  if (!email.enabled) missing.push("enable email");
  if (!email.scanEnabled) missing.push("enable scan");
  if (!email.imapHost) missing.push("imap host");
  if (!email.imapPort) missing.push("imap port");
  if (!email.username) missing.push("email username");
  if (!email.smtpPassword) missing.push("email authorization code");
  let status = missing.length ? "blocked" : "completed";
  let error = "";
  let fetched = [];
  let imported = [];
  if (!missing.length) {
    try {
      fetched = await fetchRecentImapMessages(email, 6);
      const known = new Set((data.inboxItems || []).map((item) => item.externalId || `${item.source}:${item.subject}:${item.createdAt}`));
      for (const message of fetched) {
        const externalId = message.externalId || `imap:${message.uid}`;
        if (known.has(externalId)) continue;
        const classification = await classifyInboxMessageWithCraft(message, data);
        const inboxId = id("inbox");
        const savedAttachments = [];
        const documentSourceIds = [];
        for (const mailAttachment of message.attachments || []) {
          try {
            const attachment = storeAttachmentBuffer(data, {
              buffer: mailAttachment.content,
              name: mailAttachment.fileName || "attachment.bin",
              type: mailAttachment.contentType || "application/octet-stream",
              origin: "email",
              source: "imap",
              sourceMessageId: externalId,
              inboxItemId: inboxId,
            });
            const documentSource = await indexAttachmentAsDocumentSource(data, attachment, { origin: "email", allowVision: true });
            savedAttachments.push(compactAttachmentForMemory((data.attachments || []).find((item) => item.id === attachment.id) || attachment));
            if (documentSource?.id) documentSourceIds.push(documentSource.id);
          } catch (attachmentError) {
            savedAttachments.push({
              id: "",
              name: mailAttachment.fileName || "attachment.bin",
              type: mailAttachment.contentType || "application/octet-stream",
              size: mailAttachment.size || 0,
              path: "",
              url: "",
              summary: `Attachment import failed: ${attachmentError.message}`,
              origin: "email",
              source: "imap",
              sourceMessageId: externalId,
              inboxItemId: inboxId,
              documentSourceId: "",
              parseStatus: "failed",
              createdAt: now(),
            });
          }
        }
        const inboxItem = normalizeInboxItem({
          id: inboxId,
          externalId,
          source: "email",
          from: message.from,
          subject: message.subject,
          body: message.body,
          summary: classification.summary,
          category: classification.category,
          priority: classification.priority,
          confidence: classification.confidence,
          suggestedAction: classification.suggestedAction,
          attachments: savedAttachments,
          documentSourceIds,
          status: classification.shouldDispatch ? "triaged" : "new",
          createdAt: safeIsoDate(message.date),
          updatedAt: now(),
        });
        data.inboxItems.unshift(inboxItem);
        imported.push(inboxItem);
        known.add(externalId);
      }
    } catch (scanError) {
      status = "failed";
      error = scanError.message || "Email scan failed";
    }
  }
  const toolRun = createToolRun(
    data,
    "scan_email",
    {
      source: "email",
      imapHost: email.imapHost,
      username: email.username,
      scanIntervalMinutes: email.scanIntervalMinutes,
    },
    status,
    {
      missing,
      fetchedCount: fetched.length,
      importedCount: imported.length,
      attachmentCount: imported.reduce((sum, item) => sum + (item.attachments || []).length, 0),
      documentSourceCount: imported.reduce((sum, item) => sum + (item.documentSourceIds || []).length, 0),
      inboxCount: data.inboxItems.length,
      nextAction: missing.length
        ? "Complete Personal Center email settings."
        : status === "failed"
          ? "Check IMAP host, port, account, and authorization code."
          : imported.length
            ? "Review triaged inbox items and dispatch actionable ones to CEO."
            : "No new messages imported.",
    },
    missing.length ? "Email scan profile is incomplete." : error,
  );
  toolRun.logs.push({
    at: now(),
    level: status === "completed" ? "info" : "warn",
    message: status === "completed"
      ? `Fetched ${fetched.length} email(s), imported ${imported.length} new inbox item(s).`
      : error || `Email scan blocked: ${missing.join(", ")}`,
  });
  return { toolRun, missing, imported };
}

function watchSourceLabel(sourceType) {
  const labels = {
    douyin: "Douyin merchant backend",
    table: "Excel / CSV business table",
    webhook: "Incoming webhook events",
    inbox: "Inbox",
    tickets: "Tickets",
    deliveries: "Deliveries",
    missions: "Missions",
    manual: "Manual source",
    configured: "Personal Center data sources",
  };
  return labels[sourceType] || sourceType || "Source";
}

function formatWatchCadence(cadence = {}) {
  const value = Math.max(1, Number(cadence.value || 1));
  const unit = String(cadence.unit || "days");
  const timeOfDay = String(cadence.timeOfDay || "08:00");
  const unitLabels = {
    minutes: "minute(s)",
    hours: "hour(s)",
    days: "day(s)",
    weeks: "week(s)",
  };
  return `Every ${value} ${unitLabels[unit] || unit} at ${timeOfDay}`;
}

function tokenizeWatchRule(...values) {
  const stopWords = new Set([
    "瀹㈡埛",
    "姣忓ぉ",
    "鑰佹澘",
    "娓呭崟",
    "杈撳嚭",
    "鏈€澶?",
    "椋庨櫓",
    "淇″彿",
    "涓嬩竴姝?",
    "鍔ㄤ綔",
    "鑱旂郴",
    "鑷姩",
    "manual",
    "source",
    "note",
  ]);
  return normalizeMatchText(values.filter(Boolean).join(" "))
    .split(/[\s,锛屻€併€傦紱;锛?|/]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2 && !stopWords.has(item));
}

function collectWatchSourceItems(watch, data) {
  const sourceType = String(watch.sourceType || "manual");
  if (sourceType === "configured") {
    return ["douyin", "table", "webhook", "inbox", "tickets", "deliveries", "missions"].flatMap((type) =>
      collectWatchSourceItems({ ...watch, sourceType: type }, data).map((item) => ({
        ...item,
        sourceType: type,
      })),
    );
  }
  if (sourceType === "douyin") {
    return (data.dataSources || [])
      .map(normalizeDataSource)
      .filter((source) => source.type === "douyin" && isDataSourceOperationalForWatch(source))
      .flatMap((source) => {
        return (source.signals || []).map((signal) => {
          const normalized = normalizeSignalItem(signal, source);
          return {
            sourceType,
            sourceId: normalized.id || normalized.externalId || source.id,
            title: normalized.title,
            summary: normalized.summary,
            evidence: `${source.accountName || source.name} / ${normalized.evidence || normalized.metric || "douyin signal"}`,
            status: normalized.status,
            priority: normalized.severity,
            createdAt: normalized.occurredAt || normalized.createdAt,
          };
        });
      });
  }
  if (sourceType === "table" || sourceType === "webhook") {
    return (data.dataSources || [])
      .map(normalizeDataSource)
      .filter((source) => source.type === sourceType && isDataSourceOperationalForWatch(source))
      .flatMap((source) => (source.signals || []).map((signal) => {
        const normalized = normalizeSignalItem(signal, source);
        return {
          sourceType,
          sourceId: normalized.id || normalized.externalId || source.id,
          title: normalized.title,
          summary: normalized.summary,
          evidence: `${source.accountName || source.name} / ${normalized.evidence || normalized.metric || source.mode || "signal"}`,
          status: normalized.status,
          priority: normalized.severity,
          createdAt: normalized.occurredAt || normalized.createdAt,
        };
      }));
  }
  if (sourceType === "inbox") {
    return (data.inboxItems || []).map((item) => ({
      sourceType,
      sourceId: item.id,
      title: item.subject || item.summary || "Inbox item",
      summary: item.summary || item.body || "",
      evidence: `${item.from || "unknown"} / ${item.category || "unclassified"} / ${item.status || "new"}`,
      status: item.status,
      priority: item.priority,
      createdAt: item.createdAt,
    }));
  }
  if (sourceType === "tickets") {
    return (data.tickets || []).map((ticket) => ({
      sourceType,
      sourceId: ticket.id,
      title: ticket.title || ticket.content || "Ticket",
      summary: ticket.content || ticket.intent || "",
      evidence: `${ticket.intent || "unknown"} / ${ticket.status || "open"}`,
      status: ticket.status,
      priority: ticket.priority || "normal",
      createdAt: ticket.createdAt,
    }));
  }
  if (sourceType === "deliveries") {
    const deployments = (data.deployments || []).map((deployment) => ({
      sourceType,
      sourceId: deployment.id,
      title: deployment.name || deployment.missionId || "Delivery",
      summary: deployment.publicUrl || deployment.packageUrl || deployment.error || "",
      evidence: `${deployment.status || "unknown"} / ${deployment.target?.domain || "no domain"}`,
      status: deployment.status,
      priority: deployment.status === "failed" || deployment.status === "needs_config" ? "high" : "normal",
      createdAt: deployment.updatedAt || deployment.createdAt,
    }));
    const missions = (data.missions || [])
      .filter((mission) => mission.delivery)
      .map((mission) => ({
        sourceType,
        sourceId: mission.id,
        title: mission.title || "Mission delivery",
        summary: mission.delivery?.summary || mission.goal || "",
        evidence: `${mission.delivery?.status || mission.status || "unknown"} / ${mission.delivery?.mode || "local"}`,
        status: mission.delivery?.status || mission.status,
        priority: mission.status === "failed" ? "high" : "normal",
        createdAt: mission.updatedAt || mission.createdAt,
      }));
    return [...deployments, ...missions];
  }
  if (sourceType === "missions") {
    return (data.missions || []).map((mission) => ({
      sourceType,
      sourceId: mission.id,
      title: mission.title || "Mission",
      summary: mission.goal || mission.prompt || "",
      evidence: `${mission.status || "unknown"} / ${(mission.workers || []).filter((worker) => worker.status !== "done").length} unfinished worker(s)`,
      status: mission.status,
      priority: mission.priority || (mission.status === "failed" ? "high" : "normal"),
      createdAt: mission.updatedAt || mission.createdAt,
    }));
  }
  return String(watch.sourceNotes || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => ({
      sourceType: "manual",
      sourceId: `${watch.id || "manual"}:${index + 1}`,
      title: line.slice(0, 48),
      summary: line,
      evidence: "Manual source note",
      status: "new",
      priority: /loss|complaint|competitor|contract|overdue|failed|blocked|risk|urgent|娴佸け|鎶曡瘔|绔炲搧|鍒版湡|閫炬湡|澶辫触|寮傚父/i.test(line) ? "high" : "normal",
      createdAt: now(),
    }));
}

function scoreWatchCandidate(candidate, watch) {
  const text = normalizeMatchText([candidate.title, candidate.summary, candidate.evidence].filter(Boolean).join(" "));
  if (/娌℃湁寮傚父|鏃犲紓甯竱姝ｅ父|瀹屾垚|宸插畬鎴恷缁垂|closed|resolved|completed|ok/i.test(text)) return 0;
  const tokens = tokenizeWatchRule(watch.watchRule || watch.goal);
  let score = 0;
  for (const token of tokens) {
    if (text.includes(token)) score += token.length >= 4 ? 3 : 1;
  }
  const status = String(candidate.status || "").toLowerCase();
  const priority = String(candidate.priority || "").toLowerCase();
  if (priority === "high") score += 8;
  if (["open", "triaged", "failed", "blocked", "needs_config"].some((item) => status.includes(item))) score += 5;
  if (/loss|complaint|competitor|churn|contract|overdue|failed|blocked|risk|urgent|refund|badreview|lead|gmv|娴佸け|鎶曡瘔|绔炲搧|鍒版湡|閫炬湡|澶辫触|寮傚父|瀹℃壒|閫€娆緗閫€娆剧巼|宸瘎|绾跨储|鏈窡杩泑鎴愪氦涓嬮檷|绉佷俊瓒呮椂|杞寲涓嬮檷/i.test(text)) score += 6;
  const createdAt = Date.parse(candidate.createdAt || "");
  if (score > 0 && Number.isFinite(createdAt)) {
    const ageHours = (Date.now() - createdAt) / 3600000;
    if (ageHours <= 24) score += 3;
    else if (ageHours <= 168) score += 1;
  }
  return Math.max(0, score);
}

function severityFromScore(score) {
  if (score >= 14) return "high";
  if (score >= 7) return "medium";
  return "normal";
}

function buildWatchReportText(watch, report) {
  const items = Array.isArray(report?.items) ? report.items : [];
  const lines = [
    `Watch Report: ${watch.title}`,
    `Source: ${report?.source || watchSourceLabel(watch.sourceType)}`,
    `Cadence: ${report?.cadence || formatWatchCadence(watch.cadence)}`,
    `Summary: ${report?.summary || ""}`,
    "",
    ...items.map((item) => `${item.rank}. [${item.severity}] ${item.title} - ${item.reason} (${item.evidence})`),
  ];
  if (!items.length) lines.push("No risky item matched the current rule.");
  return lines.join("\n").trim();
}

function hmacBase64(secret, text) {
  return crypto.createHmac("sha256", secret).update(text).digest("base64");
}

function withQueryParams(rawUrl, params = {}) {
  const url = new URL(rawUrl);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  });
  return url.toString();
}

function notificationPayload(provider, watch, run) {
  const report = run.report || {};
  const text = buildWatchReportText(watch, report);
  if (provider === "feishu") {
    return { msg_type: "text", content: { text } };
  }
  if (provider === "dingtalk") {
    return { msgtype: "text", text: { content: text } };
  }
  if (provider === "wecom") {
    return { msgtype: "markdown", markdown: { content: text.replace(/\n/g, "\n\n") } };
  }
  return {
    type: "watch_report",
    text,
    watchMission: {
      id: watch.id,
      title: watch.title,
      sourceType: watch.sourceType,
      cadence: watch.cadence,
    },
    report,
  };
}

async function postNotificationWebhook(config = {}, payload = {}) {
  const provider = String(config.provider || "generic").toLowerCase();
  let webhookUrl = String(config.webhookUrl || "").trim();
  if (!webhookUrl) {
    const error = new Error("Notification webhook is not configured");
    error.statusCode = 400;
    throw error;
  }
  let body = { ...payload };
  const secret = String(config.secret || "").trim();
  if (secret && provider === "dingtalk") {
    const timestamp = Date.now();
    webhookUrl = withQueryParams(webhookUrl, {
      timestamp,
      sign: hmacBase64(secret, `${timestamp}\n${secret}`),
    });
  }
  if (secret && provider === "feishu") {
    const timestamp = Math.floor(Date.now() / 1000);
    body = {
      ...body,
      timestamp: String(timestamp),
      sign: hmacBase64(secret, `${timestamp}\n${secret}`),
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const responseText = await response.text().catch(() => "");
    return {
      ok: response.ok,
      statusCode: response.status,
      response: responseText.slice(0, 600),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function deliverWatchReport(data, watch, run) {
  const profile = normalizeProfile(data.profile || {});
  const notifications = profile.notifications || {};
  const delivery = run.report.delivery || {};
  const provider = String(notifications.provider || watch.delivery?.channel || "generic").toLowerCase();
  const webhookUrl = notifications.webhookUrl || "";
  run.report.delivery = {
    ...delivery,
    provider,
    recipient: watch.delivery?.recipient || notifications.defaultRecipient || delivery.recipient || "",
  };
  if (!notifications.enabled || notifications.sendWatchReports === false) {
    run.report.delivery.status = "workspace";
    run.report.delivery.reason = "notification disabled";
    return null;
  }
  if (!webhookUrl) {
    run.report.delivery.status = "blocked";
    run.report.delivery.reason = "notification webhook missing";
    const toolRun = normalizeToolRun({
      tool: "send_watch_report",
      status: "blocked",
      input: { watchMissionId: watch.id, provider },
      output: { missing: ["notifications.webhookUrl"] },
      error: "Notification webhook is not configured",
      logs: [{ at: now(), level: "warn", message: "Notification webhook is not configured." }],
    });
    data.toolRuns = data.toolRuns || [];
    data.toolRuns.unshift(toolRun);
    return toolRun;
  }
  const payload = notificationPayload(provider, watch, run);
  const toolRun = normalizeToolRun({
    tool: "send_watch_report",
    status: "running",
    input: { watchMissionId: watch.id, provider, hasWebhookUrl: true },
    logs: [{ at: now(), level: "info", message: `Sending watch report via ${provider}.` }],
  });
  try {
    const result = await postNotificationWebhook({ ...notifications, provider, webhookUrl }, payload);
    toolRun.status = result.ok ? "completed" : "failed";
    toolRun.output = { statusCode: result.statusCode, response: result.response };
    toolRun.error = result.ok ? "" : `Webhook returned HTTP ${result.statusCode}`;
    toolRun.logs.push({
      at: now(),
      level: result.ok ? "info" : "warn",
      message: result.ok ? "Watch report notification sent." : toolRun.error,
    });
    run.report.delivery.status = result.ok ? "sent" : "failed";
    run.report.delivery.httpStatus = result.statusCode;
  } catch (error) {
    toolRun.status = "failed";
    toolRun.error = error.message || "Notification failed";
    toolRun.logs.push({ at: now(), level: "error", message: toolRun.error });
    run.report.delivery.status = "failed";
    run.report.delivery.error = toolRun.error;
  }
  data.toolRuns = data.toolRuns || [];
  data.toolRuns.unshift(toolRun);
  return toolRun;
}

async function testNotificationProfile(data, body = {}) {
  const profile = normalizeProfile(data.profile || {});
  const provider = String(body.provider || profile.notifications.provider || "generic").toLowerCase();
  const run = normalizeWatchRun({
    id: id("watchrun"),
    watchMissionId: "notification_test",
    status: "completed",
    report: {
      title: "Notification test",
      source: "CEO Workbench",
      cadence: "On demand",
      summary: "This is a test message from lamboo.",
      items: [],
      delivery: { channel: provider, status: "pending" },
    },
  });
  const watch = normalizeWatchMission({
    id: "notification_test",
    title: "Notification test",
    sourceType: "manual",
    cadence: { value: 1, unit: "days", timeOfDay: "08:00" },
    delivery: { channel: provider, recipient: profile.notifications.defaultRecipient || profile.ownerName || "" },
  });
  const toolRun = await deliverWatchReport(data, watch, run);
  return { toolRun, delivery: run.report.delivery };
}

function buildWatchReport(watch, candidates, startedAt, endedAt) {
  const ranked = candidates
    .map((candidate) => {
      const priority = String(candidate.priority || "").toLowerCase();
      const sourceType = String(candidate.sourceType || "");
      const severityFloor = ["douyin", "table", "webhook"].includes(sourceType)
        ? priority === "high"
          ? 14
          : priority === "medium"
            ? 7
            : 0
        : 0;
      return { ...candidate, score: Math.max(scoreWatchCandidate(candidate, watch), severityFloor) };
    })
    .sort((a, b) => b.score - a.score || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const selected = ranked
    .filter((candidate) => candidate.score > 0)
    .slice(0, Number(watch.outputLimit || 5))
    .map((candidate, index) => ({
      rank: index + 1,
      title: candidate.title,
      reason: candidate.summary || candidate.evidence || "Matched the watch rule.",
      evidence: candidate.evidence || watchSourceLabel(candidate.sourceType),
      severity: severityFromScore(candidate.score),
      suggestedAction: candidate.score >= 14
        ? "Ask CEO to dispatch a follow-up mission or contact the owner today."
        : "Keep tracking and review in the next scheduled report.",
      sourceType: candidate.sourceType,
      sourceId: candidate.sourceId,
      score: candidate.score,
    }));
  return {
    title: `${watch.title} report`,
    source: watchSourceLabel(watch.sourceType),
    cadence: formatWatchCadence(watch.cadence),
    window: `${startedAt} - ${endedAt}`,
    summary: `Craft scanned ${candidates.length} signal(s) and returned ${selected.length} item(s).`,
    boundary: watch.boundary,
    items: selected,
    nextActions: selected.some((item) => item.severity === "high")
      ? ["Review high-risk items", "Let CEO dispatch only the necessary worker task"]
      : ["No urgent item found", "Continue scheduled scanning"],
    delivery: {
      channel: watch.delivery.channel,
      recipient: watch.delivery.recipient,
      status: watch.delivery.channel === "workspace" ? "ready" : "pending_connector",
    },
  };
}

async function runWatchMission(data, watchMissionId) {
  const index = (data.watchMissions || []).findIndex((item) => item.id === watchMissionId);
  if (index === -1) {
    const error = new Error("Watch mission not found");
    error.statusCode = 404;
    throw error;
  }
  const watch = normalizeWatchMission(data.watchMissions[index]);
  const startedAt = now();
  const run = normalizeWatchRun({
    id: id("watchrun"),
    watchMissionId: watch.id,
    status: "running",
    startedAt,
    logs: [
      { at: startedAt, level: "info", message: `Started watch mission: ${watch.title}` },
      { at: startedAt, level: "info", message: `Source: ${watchSourceLabel(watch.sourceType)} / ${formatWatchCadence(watch.cadence)}` },
    ],
  });
  try {
    const candidates = collectWatchSourceItems(watch, data);
    const endedAt = now();
    run.status = "completed";
    run.endedAt = endedAt;
    run.scannedCount = candidates.length;
    run.report = buildWatchReport(watch, candidates, startedAt, endedAt);
    run.outputCount = run.report.items.length;
    await deliverWatchReport(data, watch, run);
    run.logs.push({ at: endedAt, level: "info", message: `Generated ${run.outputCount} item(s) from ${run.scannedCount} candidate(s).` });
    watch.lastRunAt = endedAt;
    watch.lastReportId = run.id;
    watch.updatedAt = endedAt;
  } catch (error) {
    const endedAt = now();
    run.status = "failed";
    run.endedAt = endedAt;
    run.error = error.message || "Watch mission failed";
    run.logs.push({ at: endedAt, level: "error", message: run.error });
    watch.updatedAt = endedAt;
  }
  data.watchMissions[index] = watch;
  data.watchRuns = data.watchRuns || [];
  data.watchRuns.unshift(run);
  return { watchMission: watch, watchRun: run };
}

function watchCadenceIntervalMs(cadence = {}) {
  const value = Math.max(1, Number(cadence.value || 1));
  const unit = String(cadence.unit || "days");
  const multipliers = {
    minutes: 60 * 1000,
    hours: 60 * 60 * 1000,
    days: 24 * 60 * 60 * 1000,
    weeks: 7 * 24 * 60 * 60 * 1000,
  };
  return value * (multipliers[unit] || multipliers.days);
}

function isWatchMissionDue(watch = {}, at = new Date()) {
  const normalized = normalizeWatchMission(watch);
  if (normalized.status !== "active") return false;
  const lastRunAt = Date.parse(normalized.lastRunAt || "");
  if (!Number.isFinite(lastRunAt)) return true;
  const intervalMs = watchCadenceIntervalMs(normalized.cadence);
  if (Date.now() - lastRunAt < intervalMs) return false;
  const unit = String(normalized.cadence.unit || "days");
  if (unit === "minutes" || unit === "hours") return true;
  const timeOfDay = String(normalized.cadence.timeOfDay || "08:00");
  const [hour, minute] = timeOfDay.split(":").map((part) => Number(part || 0));
  return at.getHours() > hour || (at.getHours() === hour && at.getMinutes() >= minute);
}

async function runDueWatchMissions() {
  const data = loadData();
  const due = (data.watchMissions || []).filter((watch) => isWatchMissionDue(watch));
  if (!due.length) return 0;
  for (const watch of due) {
    try {
      await runWatchMission(data, watch.id);
    } catch (error) {
      data.toolRuns = data.toolRuns || [];
      data.toolRuns.unshift(normalizeToolRun({
        tool: "watch_scheduler",
        status: "failed",
        input: { watchMissionId: watch.id },
        error: error.message || "Watch scheduler failed",
        logs: [{ at: now(), level: "error", message: error.message || "Watch scheduler failed" }],
      }));
    }
  }
  saveData(data);
  return due.length;
}

function startWatchScheduler() {
  const intervalMs = 60 * 1000;
  setInterval(() => {
    runDueWatchMissions().catch((error) => {
      console.error("Watch scheduler failed:", error.message || error);
    });
  }, intervalMs).unref?.();
}

function buildInboxCeoPrompt(item = {}) {
  return [
    "杩欐槸 Craft 浠庝俊鎭祦閲屽彂鐜扮殑涓€鏉′笟鍔′俊鍙凤紝璇?CEO 涓嶈鎸夊垎绫诲叧閿瘝鍒嗘祦锛岃€屾槸鐞嗚В杩欎欢浜嬬湡姝ｈ杈炬垚浠€涔堢粨鏋滐紝鍐嶇敓鎴?MissionPlan銆?",
    `鏉ユ簮锛?{item.source || "inbox"}`,
    `鍒嗙被锛?{item.category || "message"}`,
    `浼樺厛绾э細${item.priority || "normal"}`,
    `鍙戜欢浜猴細${redactEmailAddress(item.from || "") || "unknown"}`,
    `涓婚锛?{item.subject || "鏃犳爣棰?"}`,
    `Craft 鎽樿锛?{item.summary || ""}`,
    `Craft 寤鸿锛?{item.suggestedAction || ""}`,
    "",
    "鍘熷鍐呭锛?",
    String(item.body || "").slice(0, 2400),
    "",
    "璇?CEO 鍒ゆ柇锛氭槸鍚﹀彧闇€瑕佸洖澶嶈€佹澘銆佹槸鍚﹀垱寤烘柊 Mission銆侀渶瑕佸摢浜涘憳宸ャ€佺己鍝簺閰嶇疆銆佽€佹澘鏈€缁堝簲璇ョ湅鍒颁粈涔堢粨鏋溿€?",
  ].join("\n");
}

function buildWatchCeoPromptFromBody(body = {}) {
  if (String(body.prompt || "").trim()) return String(body.prompt || "").trim();
  const cadence = [
    body.cadence?.value || body.cadenceValue,
    body.cadence?.unit || body.cadenceUnit,
    body.cadence?.timeOfDay || body.timeOfDay,
  ].filter(Boolean).join(" ");
  return [
    "璇?CEO 鏍规嵁涓嬮潰鐨勭粨鏋勫寲鐩戞帶闇€姹傜敓鎴?MissionPlan锛屼笉瑕佺敱鍚庣鐩存帴鍒涘缓 Watch Mission銆?",
    `鏍囬锛?{body.title || "闀挎湡鐩戞帶浠诲姟"}`,
    `鐩爣锛?{body.goal || ""}`,
    `鏁版嵁婧愶細${body.sourceType || ""}`,
    `鐩戞帶瑙勫垯锛?{body.watchRule || ""}`,
    `杈撳嚭涓婇檺锛?{body.outputLimit || 5}`,
    `鑺傚锛?{cadence || "姣忓ぉ 08:00"}`,
    `浜や粯娓犻亾锛?{body.delivery?.channel || body.deliveryChannel || "workspace"}`,
    `鎺ユ敹浜猴細${body.delivery?.recipient || body.recipient || ""}`,
    `杈圭晫锛?{body.boundary || "鍙緭鍑鸿€佹澘鍙墽琛岀殑涓€灞忔竻鍗?"}`,
    body.sourceNotes ? `琛ュ厖鏁版嵁璇存槑锛?{body.sourceNotes}` : "",
  ].filter(Boolean).join("\n");
}

async function dispatchInboxItemToCeo(data, inboxItemId) {
  const itemIndex = (data.inboxItems || []).findIndex((item) => item.id === inboxItemId);
  if (itemIndex === -1) {
    const error = new Error("Inbox item not found");
    error.statusCode = 404;
    throw error;
  }
  const item = normalizeInboxItem(data.inboxItems[itemIndex]);
  const prompt = buildInboxCeoPrompt(item);
  const planned = await planCeoMission(
    prompt,
    {
      mode: "inbox_item",
      inboxItem: {
        id: item.id,
        category: item.category,
        priority: item.priority,
        subject: item.subject,
        summary: item.summary,
        suggestedAction: item.suggestedAction,
      },
      profile: sanitizeProfileForModel(data.profile || {}),
      recentMissions: (data.missions || []).slice(0, 6).map((mission) => ({
        id: mission.id,
        title: mission.title,
        domain: mission.domain,
        status: mission.status,
      })),
    },
    "new",
    data,
  );
  const executionBlocker = missionPlanExecutionBlocker(planned);
  if (executionBlocker) {
    const error = new Error(executionBlocker.message);
    error.statusCode = 409;
    error.code = executionBlocker.code;
    error.missionPlan = planned.missionPlan;
    error.verification = planned.verification;
    error.dispatch = planned.dispatch;
    const blockedResult = blockedCeoResultFromError(error);
    item.status = "blocked";
    item.ceoReply = blockedResult.ceoReply;
    item.missionPlan = blockedResult.missionPlan;
    item.verification = blockedResult.verification;
    item.updatedAt = now();
    data.inboxItems[itemIndex] = item;
    return {
      inboxItem: item,
      mission: null,
      ceoResult: blockedResult,
      missionPlan: blockedResult.missionPlan,
      verification: blockedResult.verification,
      blocked: true,
    };
  }
  const dispatch = planned.dispatch;
  let mission = applyMissionPlanToMission(createMissionShellFromPlan(prompt, planned.missionPlan), planned.missionPlan, dispatch);
  mission.source = "inbox";
  mission.sourceInboxItemId = item.id;
  mission.priority = item.priority === "high" ? "high" : mission.priority;
  mission = queueMission(mission);
  item.status = "dispatched";
  item.linkedMissionId = mission.id;
  item.updatedAt = now();
  data.inboxItems[itemIndex] = item;
  data.missions.unshift(mission);
  return { inboxItem: item, mission };
}

function buildClientState(data) {
  const normalizedData = normalizeRuntimeData(data);
  const redactedData = redactSecrets(normalizedData);
  const clientState = { ...redactedData, summary: summarize(normalizedData), evalCases: getEvaluationCases(normalizedData) };
  clientState.profile = sanitizeProfileForClient(normalizedData.profile || {});
  clientState.enterpriseSecurityConfig = sanitizeEnterpriseSecurityConfigForClient(normalizedData.enterpriseSecurity || {});
  clientState.dataSources = (normalizedData.dataSources || []).map(sanitizeDataSourceForClient);
  clientState.documentSources = (normalizedData.documentSources || []).map(compactDocumentSourceForMemory);
  clientState.localSecurity = {
    mode: "local_secure_store",
    browserSecretsRedacted: true,
    plaintextSecretFindings: buildSecretAudit(clientState).plaintextFindings.length,
  };
  clientState.missions = (clientState.missions || []).map((mission) => ({
    ...mission,
    delivery: buildMissionDelivery(mission, clientState),
  }));
  clientState.artifactRegistry = buildArtifactRegistry(clientState);
  clientState.agentCapabilities = capabilityRegistryForModel();
  clientState.skillCapabilities = buildSkillCapabilitiesForClient(normalizedData);
  clientState.hybridRuntime = buildHybridRuntimeState(normalizedData, {
    env: process.env,
    paths: {
      dataDir: DATA_DIR,
      uploadDir: UPLOAD_DIR,
      outputsDir: CODEX_OUTPUT_ROOT,
      publishedDir: PUBLISHED_DIR,
    },
  });
  clientState.accountControl = publicAccountControlState(normalizedData, {
    env: process.env,
  });
  clientState.billingGateway = buildBillingGatewayState(normalizedData, {
    env: process.env,
  });
  clientState.commercialLifecycle = buildCommercialLifecycleState(normalizedData, {
    env: process.env,
    accountControl: clientState.accountControl,
    billingGateway: clientState.billingGateway,
    desktopReady: true,
  });
  clientState.cloudControlPlaneRuntime = {
    external: Boolean(process.env.CLOUD_CONTROL_PLANE_URL),
    enforcement: isModelGatewayStrict(process.env) ? "strict" : "advisory",
    mode: process.env.CLOUD_CONTROL_PLANE_URL ? "external_control_plane" : "local_development_control_plane",
  };
  if (process.env.CLOUD_CONTROL_PLANE_URL) {
    clientState.accountControl = cloudGuestAccountControl(process.env);
    clientState.billingGateway = buildBillingGatewayState({}, { env: process.env });
    clientState.commercialLifecycle = buildCommercialLifecycleState(normalizedData, {
      env: process.env,
      accountControl: clientState.accountControl,
      billingGateway: clientState.billingGateway,
      desktopReady: true,
    });
    clientState.cloudControlPlaneRuntime = {
      ...clientState.cloudControlPlaneRuntime,
      accountAuthoritative: true,
      billingAuthoritative: true,
      syncStatus: "local_state_only",
    };
  }
  return clientState;
}

function cloudControlPlaneRuntimeStatus(baseRuntime = {}, overrides = {}, env = process.env) {
  return {
    ...baseRuntime,
    external: Boolean(env.CLOUD_CONTROL_PLANE_URL),
    enforcement: isModelGatewayStrict(env) ? "strict" : "advisory",
    mode: env.CLOUD_CONTROL_PLANE_URL ? "external_control_plane" : "local_development_control_plane",
    ...overrides,
  };
}

function cloudGuestAccountControl(env = process.env) {
  return publicAccountControlState({
    tenant: { name: "lamboo Cloud Workspace" },
    accountControl: {
      account: { status: "guest", workspaceName: "lamboo Cloud Workspace" },
      subscription: { plan: "free", status: "active" },
      usage: { monthlyTokensUsed: 0 },
      devices: [],
    },
  }, { env });
}

async function buildClientStateWithControlPlane(data, req = {}, options = {}) {
  const env = options.env || process.env;
  const clientState = buildClientState(data);
  const baseRuntime = clientState.cloudControlPlaneRuntime || {};
  if (!cloudControlPlaneBaseUrl(env)) return clientState;

  clientState.accountControl = cloudGuestAccountControl(env);
  clientState.billingGateway = buildBillingGatewayState({}, { env });
  clientState.commercialLifecycle = buildCommercialLifecycleState(data, {
    env,
    accountControl: clientState.accountControl,
    billingGateway: clientState.billingGateway,
    desktopReady: true,
  });
  clientState.cloudControlPlaneRuntime = cloudControlPlaneRuntimeStatus(baseRuntime, {
    accountAuthoritative: true,
    billingAuthoritative: true,
    syncStatus: "pending",
  }, env);

  try {
    const accountPayload = await fetchCloudControlPlaneJson("/api/account/status", req, {
      env,
      fetchImpl: options.fetchImpl,
    });
    if (accountPayload.accountControl) clientState.accountControl = accountPayload.accountControl;
    if (accountPayload.user) clientState.cloudUser = accountPayload.user;

    try {
      const billingPayload = await fetchCloudControlPlaneJson("/api/billing/status", req, {
        env,
        fetchImpl: options.fetchImpl,
      });
      if (billingPayload.accountControl) clientState.accountControl = billingPayload.accountControl;
      if (billingPayload.billingGateway) clientState.billingGateway = billingPayload.billingGateway;
    } catch (billingError) {
      clientState.cloudControlPlaneRuntime.billingSyncError = {
        code: billingError.code || "CLOUD_BILLING_SYNC_FAILED",
        message: billingError.message,
      };
    }

    clientState.commercialLifecycle = buildCommercialLifecycleState(data, {
      env,
      accountControl: clientState.accountControl,
      billingGateway: clientState.billingGateway,
      desktopReady: true,
    });
    clientState.cloudControlPlaneRuntime = cloudControlPlaneRuntimeStatus(clientState.cloudControlPlaneRuntime, {
      accountAuthoritative: true,
      billingAuthoritative: true,
      syncStatus: "synced",
      syncedAt: now(),
    }, env);
  } catch (error) {
    const unauthenticated = error.statusCode === 401 || error.code === "ACCOUNT_LOGIN_REQUIRED";
    clientState.cloudControlPlaneRuntime = cloudControlPlaneRuntimeStatus(baseRuntime, {
      accountAuthoritative: true,
      billingAuthoritative: true,
      syncStatus: unauthenticated ? "unauthenticated" : "unavailable",
      syncError: unauthenticated ? null : {
        code: error.code || "CLOUD_CONTROL_PLANE_SYNC_FAILED",
        message: error.message,
      },
    }, env);
  }

  return clientState;
}

async function handleApi(req, res, url) {
  const data = loadData();
  const method = req.method;
  const pathname = url.pathname;

  if (shouldProxyToCloudControlPlane(pathname)) {
    try {
      return await proxyToCloudControlPlane(req, res);
    } catch (error) {
      return sendJson(res, 503, {
        error: "Cloud control plane is unavailable",
        code: "CLOUD_CONTROL_PLANE_UNAVAILABLE",
        details: {
          url: process.env.CLOUD_CONTROL_PLANE_URL,
          reason: error.message,
        },
      });
    }
  }

  if (method === "GET" && pathname === "/api/state") {
    return sendJson(res, 200, await buildClientStateWithControlPlane(data, req));
  }

  if (method === "GET" && pathname === "/api/hybrid/status") {
    return sendJson(res, 200, {
      hybridRuntime: buildHybridRuntimeState(data, {
        env: process.env,
        paths: {
          dataDir: DATA_DIR,
          uploadDir: UPLOAD_DIR,
          outputsDir: CODEX_OUTPUT_ROOT,
          publishedDir: PUBLISHED_DIR,
        },
      }),
      state: await buildClientStateWithControlPlane(data, req),
    });
  }

  if (method === "POST" && pathname === "/api/hybrid/token-estimate") {
    try {
      const body = await parseJson(req);
      return sendJson(res, 200, {
        estimate: estimateMissionTokens(body || {}),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Token estimate failed");
    }
  }

  if (method === "POST" && pathname === "/api/hybrid/privacy-preview") {
    try {
      const body = await parseJson(req);
      return sendJson(res, 200, {
        preview: buildPrivacyPreview(body || {}, data),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Privacy preview failed");
    }
  }

  if (method === "GET" && pathname === "/api/account/status") {
    return sendJson(res, 200, {
      accountControl: publicAccountControlState(data, { env: process.env }),
      state: buildClientState(data),
    });
  }

  if (method === "GET" && pathname === "/api/billing/status") {
    return sendJson(res, 200, {
      billingGateway: buildBillingGatewayState(data, { env: process.env }),
      state: buildClientState(data),
    });
  }

  if (method === "GET" && pathname === "/api/admin/dashboard") {
    try {
      assertAdminRequest(req);
      return sendJson(res, 200, {
        admin: buildAdminDashboard(data, {
          env: process.env,
          billingGateway: buildBillingGatewayState(data, { env: process.env }),
        }),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 403, error.message || "Admin access denied", {
        code: error.code || "ADMIN_ACCESS_DENIED",
      });
    }
  }

  const adminSectionMatch = pathname.match(/^\/api\/admin\/sections\/([^/]+)$/);
  if (method === "GET" && adminSectionMatch) {
    try {
      assertAdminRequest(req);
      return sendJson(res, 200, {
        adminSection: buildAdminSection(
          data,
          decodeURIComponent(adminSectionMatch[1]),
          Object.fromEntries(url.searchParams.entries()),
          {
            env: process.env,
            billingGateway: buildBillingGatewayState(data, { env: process.env }),
          },
        ),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin section query failed", {
        code: error.code || "ADMIN_SECTION_QUERY_FAILED",
      });
    }
  }

  const adminExportMatch = pathname.match(/^\/api\/admin\/export\/([^/]+)$/);
  if (method === "GET" && adminExportMatch) {
    try {
      assertAdminRequest(req);
      const csv = exportAdminSectionCsv(
        data,
        decodeURIComponent(adminExportMatch[1]),
        Object.fromEntries(url.searchParams.entries()),
        {
          env: process.env,
          billingGateway: buildBillingGatewayState(data, { env: process.env }),
        },
      );
      res.writeHead(200, {
        "Content-Type": csv.contentType,
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${encodeMimeHeader(csv.filename)}"`,
      });
      return res.end(csv.content);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin export failed", {
        code: error.code || "ADMIN_EXPORT_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/admin/users") {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = createAdminUser(data, body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin user create failed", {
        code: error.code || "ADMIN_USER_CREATE_FAILED",
      });
    }
  }

  const adminPlanMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/plan$/);
  if (method === "POST" && adminPlanMatch) {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = setAdminUserPlan(data, decodeURIComponent(adminPlanMatch[1]), body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin plan update failed", {
        code: error.code || "ADMIN_PLAN_UPDATE_FAILED",
      });
    }
  }

  const adminPlanConfigMatch = pathname.match(/^\/api\/admin\/plans\/([^/]+)$/);
  if (method === "POST" && adminPlanConfigMatch) {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = updateAdminPlanConfig(data, decodeURIComponent(adminPlanConfigMatch[1]), body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin plan config update failed", {
        code: error.code || "ADMIN_PLAN_CONFIG_UPDATE_FAILED",
      });
    }
  }

  const adminBanMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/ban$/);
  if (method === "POST" && adminBanMatch) {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = setAdminUserBan(data, decodeURIComponent(adminBanMatch[1]), { ...(body || {}), banned: true }, { env: process.env });
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin ban failed", {
        code: error.code || "ADMIN_BAN_FAILED",
      });
    }
  }

  const adminUnbanMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/unban$/);
  if (method === "POST" && adminUnbanMatch) {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = setAdminUserBan(data, decodeURIComponent(adminUnbanMatch[1]), { ...(body || {}), banned: false }, { env: process.env });
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin unban failed", {
        code: error.code || "ADMIN_UNBAN_FAILED",
      });
    }
  }

  const adminDeviceRevokeMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/devices\/([^/]+)\/revoke$/);
  if (method === "POST" && adminDeviceRevokeMatch) {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = revokeAdminDevice(
        data,
        decodeURIComponent(adminDeviceRevokeMatch[1]),
        decodeURIComponent(adminDeviceRevokeMatch[2]),
        body || {},
        { env: process.env },
      );
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin device revoke failed", {
        code: error.code || "ADMIN_DEVICE_REVOKE_FAILED",
      });
    }
  }

  const adminTokenMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/tokens$/);
  if (method === "POST" && adminTokenMatch) {
    try {
      assertAdminRequest(req);
      const body = await parseJson(req);
      const result = grantAdminUserTokens(data, decodeURIComponent(adminTokenMatch[1]), body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, result);
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Admin token grant failed", {
        code: error.code || "ADMIN_TOKEN_GRANT_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/auth/request-code") {
    try {
      const body = await parseJson(req);
      const { missing } = buildAuthEmailConfig(data);
      if (missing.length) {
        const error = new Error("Login email is not configured");
        error.statusCode = 400;
        error.code = "AUTH_EMAIL_NOT_CONFIGURED";
        error.details = { missing };
        throw error;
      }
      const challengeResult = createEmailAuthChallenge(data, body || {}, { env: process.env });
      await sendAuthCodeEmail(data, challengeResult.challenge, challengeResult.code);
      saveData(data);
      return sendJson(res, 200, {
        challenge: challengeResult.publicChallenge,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Login code request failed", {
        code: error.code || "AUTH_CODE_REQUEST_FAILED",
        details: error.details || {},
      });
    }
  }

  if (method === "POST" && pathname === "/api/auth/verify-code") {
    try {
      const body = await parseJson(req);
      const verified = verifyEmailAuthChallenge(data, body || {}, { env: process.env });
      const accountControl = loginAccount(data, {
        email: verified.email,
        displayName: data.profile?.ownerName || data.tenant?.name || "Owner",
        workspaceName: data.tenant?.name || "Founder Workspace",
        sessionHash: verified.sessionHash,
        loginMethod: "email_otp",
      }, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        challenge: verified.challenge,
        accountControl,
        state: buildClientState(data),
      }, {
        "Set-Cookie": authCookieHeader(verified.sessionToken),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Login code verification failed", {
        code: error.code || "AUTH_CODE_VERIFY_FAILED",
        details: error.details || {},
      });
    }
  }

  if (method === "POST" && pathname === "/api/account/login") {
    try {
      const body = await parseJson(req);
      const accountControl = loginAccount(data, body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        accountControl,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Account login failed", {
        code: error.code || "ACCOUNT_LOGIN_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/account/logout") {
    try {
      const accountControl = logoutAccount(data, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        accountControl,
        state: buildClientState(data),
      }, {
        "Set-Cookie": clearAuthCookieHeader(),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Account logout failed", {
        code: error.code || "ACCOUNT_LOGOUT_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/account/device/bind") {
    try {
      const body = await parseJson(req);
      const accountControl = bindCurrentDevice(data, body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        accountControl,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Device binding failed", {
        code: error.code || "DEVICE_BINDING_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/account/plan") {
    try {
      const body = await parseJson(req);
      const accountControl = updateSubscriptionPlan(data, body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        accountControl,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Subscription update failed", {
        code: error.code || "SUBSCRIPTION_UPDATE_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/billing/checkout") {
    try {
      const body = await parseJson(req);
      const checkout = await createCheckoutOrder(data, body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        checkout: checkout.publicOrder,
        billingGateway: buildBillingGatewayState(data, { env: process.env }),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Billing checkout failed", {
        code: error.code || "BILLING_CHECKOUT_FAILED",
        details: error.details || {},
      });
    }
  }

  const billingOrderMatch = pathname.match(/^\/api\/billing\/orders\/([^/]+)$/);
  if (method === "GET" && billingOrderMatch) {
    const order = getPublicBillingOrder(data, billingOrderMatch[1]);
    if (!order) {
      return sendError(res, 404, "Billing order not found", { code: "BILLING_ORDER_NOT_FOUND" });
    }
    return sendJson(res, 200, {
      order,
      billingGateway: buildBillingGatewayState(data, { env: process.env }),
      accountControl: publicAccountControlState(data, { env: process.env }),
      state: buildClientState(data),
    });
  }

  if (method === "POST" && pathname === "/api/billing/notify/alipay") {
    try {
      const rawBody = await parseRawBody(req);
      const params = parseUrlEncodedBody(rawBody);
      const result = applyPaymentNotification(data, "alipay", params, { env: process.env });
      let accountControl = publicAccountControlState(data, { env: process.env });
      const alreadyApplied = Boolean(result.order?.subscriptionAppliedAt);
      if (result.activated && !alreadyApplied) {
        accountControl = updateSubscriptionPlan(data, {
          plan: result.order.plan,
          activatedByOrderId: result.order.id,
          paymentProvider: "alipay",
        }, { env: process.env });
        const appliedAt = new Date().toISOString();
        result.order.subscriptionAppliedAt = appliedAt;
        result.order.updatedAt = appliedAt;
      } else if (result.activated && alreadyApplied) {
        result.idempotent = true;
        result.activated = false;
      }
      saveData(data);
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("success");
    } catch (error) {
      res.writeHead(error.statusCode || 400, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("fail");
    }
  }

  if (method === "POST" && pathname === "/api/billing/notify/wechat") {
    try {
      const rawBody = await parseRawBody(req);
      const payload = rawBody ? JSON.parse(rawBody) : {};
      const result = applyPaymentNotification(data, "wechat_pay", payload, {
        env: process.env,
        headers: req.headers,
        rawBody,
      });
      let accountControl = publicAccountControlState(data, { env: process.env });
      const alreadyApplied = Boolean(result.order?.subscriptionAppliedAt);
      if (result.activated && !alreadyApplied) {
        accountControl = updateSubscriptionPlan(data, {
          plan: result.order.plan,
          activatedByOrderId: result.order.id,
          paymentProvider: "wechat_pay",
        }, { env: process.env });
        const appliedAt = new Date().toISOString();
        result.order.subscriptionAppliedAt = appliedAt;
        result.order.updatedAt = appliedAt;
      } else if (result.activated && alreadyApplied) {
        result.idempotent = true;
        result.activated = false;
      }
      saveData(data);
      return sendJson(res, 200, {
        code: "SUCCESS",
        message: "鎴愬姛",
        accountControl,
      });
    } catch (error) {
      return sendJson(res, error.statusCode || 400, {
        code: "FAIL",
        message: error.message || "鏀粯閫氱煡澶勭悊澶辫触",
      });
    }
  }

  if (method === "POST" && pathname === "/api/account/tokens/consume") {
    try {
      const body = await parseJson(req);
      const accountControl = consumeAccountTokens(data, body || {}, { env: process.env });
      saveData(data);
      return sendJson(res, 200, {
        accountControl,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 400, error.message || "Token quota check failed", {
        code: error.code || "TOKEN_QUOTA_CHECK_FAILED",
        details: error.details || {},
      });
    }
  }

  if (method === "GET" && pathname === "/api/skills") {
    return sendJson(res, 200, { skills: buildSkillCapabilitiesForClient(data), state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/skills/acquire") {
    try {
      const body = await parseJson(req);
      const result = executeCapabilityAcquisition(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "POST" && pathname === "/api/skills/acquire-missing") {
    try {
      const body = await parseJson(req);
      const result = await executeCapabilityAcquisitionLifecycle(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "POST" && pathname === "/api/skills/install-approval") {
    try {
      const body = await parseJson(req);
      const result = createSkillInstallApproval(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "POST" && pathname === "/api/skills/install-approval/approve") {
    try {
      const body = await parseJson(req);
      const result = approveSkillInstall(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "POST" && pathname === "/api/skills/install-isolated") {
    try {
      const body = await parseJson(req);
      const result = executeIsolatedSkillRuntimeInstall(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "POST" && pathname === "/api/skills/rollback") {
    try {
      const body = await parseJson(req);
      const result = rollbackSkillRuntimeInstall(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "POST" && pathname === "/api/skills/resolve-sources") {
    try {
      const body = await parseJson(req);
      const result = await resolveCapabilitySourcesForMission(data, body || {});
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  const skillConfigMatch = pathname.match(/^\/api\/skills\/([^/]+)\/config$/);
  if (method === "PATCH" && skillConfigMatch) {
    try {
      const body = await parseJson(req);
      const capability = updateSkillIntegrationConfig(data, skillConfigMatch[1], body);
      saveData(data);
      return sendJson(res, 200, {
        capability: compactSkillCapabilityForClient(capability),
        profile: sanitizeProfileForModel(data.profile || {}),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  const skillTestMatch = pathname.match(/^\/api\/skills\/([^/]+)\/test$/);
  if (method === "POST" && skillTestMatch) {
    try {
      const body = await parseJson(req);
      const result = await testSkillCapability(data, skillTestMatch[1], body);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  const skillValidateMatch = pathname.match(/^\/api\/skills\/([^/]+)\/validate$/);
  if (method === "POST" && skillValidateMatch) {
    try {
      const body = await parseJson(req);
      const result = validateSkillCapability(data, skillValidateMatch[1], body);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  const skillExecuteMatch = pathname.match(/^\/api\/skills\/([^/]+)\/execute$/);
  if (method === "POST" && skillExecuteMatch) {
    try {
      const body = await parseJson(req);
      const result = await executeSkillCapability(data, skillExecuteMatch[1], body.input || body.payload || {}, body);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message, { code: error.code });
    }
  }

  if (method === "GET" && pathname === "/api/customer-service/state") {
    const customerService = ensureCustomerServiceState(data);
    const safeCustomerService = sanitizeCustomerServiceForClient(customerService);
    return sendJson(res, 200, {
      customerService: safeCustomerService,
      persistence: customerServicePersistenceStatus(),
      state: buildClientState(data),
    });
  }

  if (method === "GET" && pathname === "/api/customer-service/channels") {
    const customerService = ensureCustomerServiceState(data);
    const safeCustomerService = sanitizeCustomerServiceForClient(customerService);
    return sendJson(res, 200, {
      channels: safeCustomerService.channels,
      customerService: safeCustomerService,
      persistence: customerServicePersistenceStatus(),
      state: buildClientState(data),
    });
  }

  const customerServiceChannelConfigMatch = pathname.match(/^\/api\/customer-service\/channels\/([^/]+)\/config$/);
  if (method === "PATCH" && customerServiceChannelConfigMatch) {
    try {
      const platform = decodeURIComponent(customerServiceChannelConfigMatch[1]);
      const body = await parseJson(req);
      const result = updateCustomerServiceChannelConfig(data, platform, body || {});
      const event = recordCustomerServiceEvent(data, "channel_config_updated", {
        platform: result.channel.platform,
        status: result.channel.status,
        mode: result.validation.mode,
        missing: result.validation.missing,
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "channel_config_updated");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(result.customerService);
      const safeChannel = safeCustomerService.channels.find((channel) => channel.platform === result.channel.platform);
      return sendJson(res, 200, {
        channel: safeChannel,
        validation: result.validation,
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service channel config failed", {
        code: error.code || "CUSTOMER_SERVICE_CHANNEL_CONFIG_FAILED",
      });
    }
  }

  const customerServiceChannelTestMatch = pathname.match(/^\/api\/customer-service\/channels\/([^/]+)\/test$/);
  if (method === "POST" && customerServiceChannelTestMatch) {
    try {
      const platform = decodeURIComponent(customerServiceChannelTestMatch[1]);
      const result = testCustomerServiceChannelConfig(data, platform);
      const event = recordCustomerServiceEvent(data, "channel_connection_tested", {
        platform: result.platform,
        status: result.status,
        code: result.code,
        missing: result.missing || [],
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "channel_connection_tested");
      broadcastCustomerServiceEvent(data, event);
      return sendJson(res, result.status === "blocked" ? 409 : 200, {
        result,
        customerService: sanitizeCustomerServiceForClient(data.customerService),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service channel test failed", {
        code: error.code || "CUSTOMER_SERVICE_CHANNEL_TEST_FAILED",
      });
    }
  }

  const customerServiceActionMatch = pathname.match(/^\/api\/customer-service\/actions\/([^/]+)$/);
  if (method === "POST" && customerServiceActionMatch) {
    try {
      const body = await parseJson(req);
      const result = await executeCustomerServiceQuickAction(
        data,
        decodeURIComponent(customerServiceActionMatch[1]),
        body || {},
      );
      const event = recordCustomerServiceEvent(data, `quick_action_${result.status}`, {
        action: result.action || decodeURIComponent(customerServiceActionMatch[1]),
        storeId: result.store?.id || "",
        conversationId: result.conversation?.id || "",
        code: result.code || "",
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "quick_action");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(result.customerService);
      return sendJson(res, result.status === "blocked" ? 409 : 200, {
        result: {
          ...result,
          customerService: safeCustomerService,
        },
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service quick action failed", {
        code: error.code || "CUSTOMER_SERVICE_QUICK_ACTION_FAILED",
      });
    }
  }

  const customerServiceWebhookMatch = pathname.match(/^\/api\/customer-service\/webhooks\/([^/]+)$/);
  if (method === "POST" && customerServiceWebhookMatch) {
    try {
      const platform = decodeURIComponent(customerServiceWebhookMatch[1]).trim().toLowerCase();
      const definition = getCustomerServiceAdapterDefinition(platform);
      const rawBody = await parseRawBody(req);
      const body = rawBody ? JSON.parse(rawBody) : {};
      const customerService = ensureCustomerServiceState(data);
      const channel = buildCustomerServiceChannels(customerService, customerService.stores)
        .find((item) => item.platform === definition.id);
      const validation = validateCustomerServiceChannelConfig(definition.id, channel?.config || {});
      if (!channel || !validation.ok) {
        return sendError(res, 409, "Customer service webhook channel config is incomplete", {
          code: "CUSTOMER_SERVICE_WEBHOOK_CONFIG_MISSING",
          missing: validation.missing,
        });
      }
      const secret = String(channel.config?.secret || "");
      if (!secret) {
        return sendError(res, 409, "Customer service webhook secret is required", {
          code: "CUSTOMER_SERVICE_WEBHOOK_SECRET_MISSING",
        });
      }
      const signature = req.headers["x-lamboo-signature"]
        || req.headers["x-webhook-signature"]
        || req.headers["x-signature"]
        || req.headers["x-hub-signature-256"];
      if (!verifyCustomerServiceWebhookSignature(secret, rawBody, signature)) {
        return sendError(res, 401, "Customer service webhook signature verification failed", {
          code: "CUSTOMER_SERVICE_WEBHOOK_SIGNATURE_INVALID",
        });
      }
      const inbound = normalizeCustomerServiceWebhookPayload(definition.id, body);
      const result = await ingestCustomerServiceInboundMessage(data, inbound);
      const event = recordCustomerServiceEvent(data, result.duplicate ? "platform_webhook_duplicate" : "platform_webhook_received", {
        platform: definition.id,
        storeId: result.store.id,
        conversationId: result.conversation?.id || "",
        messageIds: result.messages.map((message) => message.id),
        externalMessageId: inbound.externalMessageId,
        duplicate: Boolean(result.duplicate),
      });
      saveData(data);
      await persistCustomerServiceProduction(data, result.duplicate ? "platform_webhook_duplicate" : "platform_webhook_received");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(result.customerService);
      return sendJson(res, result.duplicate ? 200 : 202, {
        result: {
          ...result,
          customerService: safeCustomerService,
        },
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      const message = error instanceof SyntaxError ? "Invalid customer service webhook JSON" : (error.message || "Customer service webhook failed");
      return sendError(res, error.statusCode || (error instanceof SyntaxError ? 400 : 500), message, {
        code: error.code || (error instanceof SyntaxError ? "CUSTOMER_SERVICE_WEBHOOK_JSON_INVALID" : "CUSTOMER_SERVICE_WEBHOOK_FAILED"),
      });
    }
  }

  const customerServiceAiMatch = pathname.match(/^\/api\/customer-service\/stores\/([^/]+)\/ai$/);
  if (method === "PATCH" && customerServiceAiMatch) {
    try {
      const body = await parseJson(req);
      const customerService = ensureCustomerServiceState(data);
      const storeId = decodeURIComponent(customerServiceAiMatch[1]);
      const store = customerService.stores.find((item) => item.id === storeId);
      if (!store) return sendError(res, 404, "Customer service store not found", { code: "CUSTOMER_SERVICE_STORE_NOT_FOUND" });
      store.aiMode = normalizeCustomerServiceAiMode(body.aiMode, body.aiOn !== false);
      store.aiOn = store.aiMode !== "off";
      store.updatedAt = now();
      customerService.conversations
        .filter((conversation) => conversation.storeId === store.id && conversation.status !== "closed")
        .forEach((conversation) => {
          conversation.aiMode = store.aiMode;
          conversation.aiManaged = store.aiMode !== "off";
          conversation.updatedAt = store.updatedAt;
        });
      const event = recordCustomerServiceEvent(data, "store_ai_mode_changed", {
        storeId: store.id,
        aiOn: store.aiOn,
        aiMode: store.aiMode,
        label: customerServiceAiModeLabel(store.aiMode),
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "store_ai_mode_changed");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(customerService);
      return sendJson(res, 200, {
        store,
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service AI toggle failed", {
        code: error.code || "CUSTOMER_SERVICE_AI_TOGGLE_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/customer-service/stores") {
    try {
      const body = await parseJson(req);
      const result = addCustomerServiceStore(data, body || {});
      const event = recordCustomerServiceEvent(data, "store_created", {
        storeId: result.store.id,
        platform: result.store.platform,
        aiOn: result.store.aiOn,
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "store_created");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(result.customerService);
      return sendJson(res, 201, {
        store: result.store,
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service store create failed", {
        code: error.code || "CUSTOMER_SERVICE_STORE_CREATE_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/customer-service/messages") {
    try {
      const body = await parseJson(req);
      const result = appendCustomerServiceOperatorMessage(data, body || {});
      const event = recordCustomerServiceEvent(data, "message_created", {
        storeId: result.store.id,
        conversationId: result.conversation.id,
        messageIds: result.messages.map((message) => message.id),
        route: "operator_reply",
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "operator_message_created");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(result.customerService);
      return sendJson(res, 201, {
        result: {
          ...result,
          customerService: safeCustomerService,
        },
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service message failed", {
        code: error.code || "CUSTOMER_SERVICE_MESSAGE_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/customer-service/inbound") {
    try {
      const body = await parseJson(req);
      const result = await ingestCustomerServiceInboundMessage(data, body || {});
      const event = recordCustomerServiceEvent(data, result.duplicate ? "inbound_message_duplicate" : "inbound_message_received", {
        storeId: result.store.id,
        platform: result.store.platform,
        conversationId: result.conversation?.id || "",
        messageIds: result.messages.map((message) => message.id),
        externalConversationId: result.conversation?.externalConversationId || String(body.externalConversationId || body.threadId || ""),
        externalCustomerId: result.conversation?.externalCustomerId || String(body.externalCustomerId || body.customerExternalId || body.openId || ""),
        duplicate: Boolean(result.duplicate),
        route: result.decision?.action || (result.store.aiOn ? "ai_auto_reply" : "manual_handoff"),
      });
      saveData(data);
      await persistCustomerServiceProduction(data, result.duplicate ? "inbound_message_duplicate" : "inbound_message_received");
      broadcastCustomerServiceEvent(data, event);
      const safeCustomerService = sanitizeCustomerServiceForClient(result.customerService);
      return sendJson(res, result.duplicate ? 200 : 201, {
        result: {
          ...result,
          customerService: safeCustomerService,
        },
        customerService: safeCustomerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service inbound message failed", {
        code: error.code || "CUSTOMER_SERVICE_INBOUND_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/customer-service/tickets") {
    try {
      const body = await parseJson(req);
      const customerService = ensureCustomerServiceState(data);
      const ticket = {
        id: id("cs_ticket"),
        storeId: String(body.storeId || ""),
        conversationId: String(body.conversationId || ""),
        title: String(body.title || "Customer service handoff"),
        status: "open",
        priority: String(body.priority || "normal"),
        reason: String(body.reason || "Manual handoff"),
        createdAt: now(),
        updatedAt: now(),
      };
      customerService.tickets.unshift(ticket);
      const event = recordCustomerServiceEvent(data, "ticket_created", {
        ticketId: ticket.id,
        storeId: ticket.storeId,
        conversationId: ticket.conversationId,
        priority: ticket.priority,
      });
      saveData(data);
      await persistCustomerServiceProduction(data, "ticket_created");
      broadcastCustomerServiceEvent(data, event);
      return sendJson(res, 201, {
        ticket,
        customerService,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Customer service ticket failed", {
        code: error.code || "CUSTOMER_SERVICE_TICKET_FAILED",
      });
    }
  }

  if (method === "POST" && pathname === "/api/attachments") {
    try {
      const body = await parseJson(req);
      const attachment = storeUploadedAttachment(data, body);
      const documentSource = await indexAttachmentAsDocumentSource(data, attachment, { origin: "upload", allowVision: false });
      saveData(data);
      return sendJson(res, 201, {
        attachment: compactAttachmentForMemory((data.attachments || []).find((item) => item.id === attachment.id) || attachment),
        documentSource: compactDocumentSourceForMemory(documentSource),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "闄勪欢涓婁紶澶辫触");
    }
  }

  if (method === "POST" && pathname === "/api/ceo/blueprint") {
    const body = await parseJson(req);
    const prompt = String(body.prompt || "").trim();
    if (prompt.length < 2) return sendError(res, 400, "璇疯緭鍏ヨ浜ょ粰 CEO 鍒ゆ柇鐨勯渶姹傘€?");
    const currentMission = body.currentMissionId
      ? (data.missions || []).find((mission) => mission.id === body.currentMissionId) || null
      : null;
    const normalizedCurrentMission = currentMission ? normalizeMission(currentMission) : null;
    const planned = await planCeoMission(
      prompt,
      {
        mode: normalizedCurrentMission ? "blueprint_follow_up" : "blueprint_new",
        attachments: resolveCommandAttachments(data, body.attachments || []),
        currentMission: normalizedCurrentMission
          ? {
              id: normalizedCurrentMission.id,
              title: normalizedCurrentMission.title,
              domain: normalizedCurrentMission.domain,
              status: normalizedCurrentMission.status,
              latestRequest: normalizedCurrentMission.followUps?.[0]?.prompt || normalizedCurrentMission.founderInput,
              hasApp: Boolean(normalizedCurrentMission.codeArtifact),
            }
          : null,
        profile: sanitizeProfileForModel(data.profile || {}),
        recentMissions: (data.missions || []).slice(0, 5).map((mission) => ({
          id: mission.id,
          title: mission.title,
          status: mission.status,
          domain: mission.domain,
        })),
      },
      normalizedCurrentMission ? "follow_up" : "new",
      data,
    );
    return sendJson(res, 200, {
      blueprint: planned.blueprint,
      missionPlan: planned.missionPlan,
      verification: planned.verification,
      contextMemory: planned.contextMemory,
      state: buildClientState(data),
    });
  }

  if (method === "PUT" && pathname === "/api/profile") {
    const body = await parseJson(req);
    data.profile = normalizeProfile(mergeProfileForSave(body, data.profile || {}));
    saveData(data);
    return sendJson(res, 200, { profile: sanitizeProfileForClient(data.profile), state: buildClientState(data) });
  }

  if (method === "PUT" && pathname === "/api/enterprise-security") {
    const body = await parseJson(req);
    data.enterpriseSecurity = mergeEnterpriseSecurityForSave(body, data.enterpriseSecurity || {});
    saveData(data);
    return sendJson(res, 200, {
      enterpriseSecurityConfig: sanitizeEnterpriseSecurityConfigForClient(data.enterpriseSecurity),
      state: buildClientState(data),
    });
  }

  if (method === "POST" && pathname === "/api/notifications/test") {
    try {
      const body = await parseJson(req);
      const result = await testNotificationProfile(data, body);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      saveData(data);
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  if (method === "POST" && pathname === "/api/douyin/messages/suggest-reply") {
    try {
      const body = await parseJson(req);
      const result = suggestDouyinPrivateMessageReply(data, body);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  if (method === "POST" && pathname === "/api/data-sources/douyin/connect") {
    const body = await parseJson(req);
    const dataSource = connectDouyinDataSource(data, body);
    saveData(data);
    return sendJson(res, 201, {
      dataSource: sanitizeDataSourceForClient(dataSource),
      state: buildClientState(data),
    });
  }

  if (method === "POST" && pathname === "/api/data-sources/table/connect") {
    const body = await parseJson(req);
    const dataSource = connectTableDataSource(data, body);
    saveData(data);
    return sendJson(res, 201, {
      dataSource: sanitizeDataSourceForClient(dataSource),
      state: buildClientState(data),
    });
  }

  if (method === "POST" && pathname === "/api/data-sources/webhook/connect") {
    const body = await parseJson(req);
    const dataSource = connectWebhookDataSource(data, body);
    saveData(data);
    return sendJson(res, 201, {
      dataSource: sanitizeDataSourceForClient(dataSource),
      state: buildClientState(data),
    });
  }

  const webhookEventMatch = pathname.match(/^\/api\/webhooks\/([^/]+)\/events$/);
  if (method === "POST" && webhookEventMatch) {
    try {
      const body = await parseJson(req);
      const result = appendWebhookDataSourceSignal(data, webhookEventMatch[1], body);
      saveData(data);
      return sendJson(res, 202, {
        dataSource: sanitizeDataSourceForClient(result.dataSource),
        signal: result.signal,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  const dataSourceImportMatch = pathname.match(/^\/api\/data-sources\/([^/]+)\/import$/);
  if (method === "POST" && dataSourceImportMatch) {
    try {
      const body = await parseJson(req);
      const result = importDataSourceSignals(data, dataSourceImportMatch[1], body);
      saveData(data);
      return sendJson(res, 200, {
        dataSource: sanitizeDataSourceForClient(result.dataSource),
        imported: result.imported,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  const dataSourceSyncMatch = pathname.match(/^\/api\/data-sources\/([^/]+)\/sync$/);
  if (method === "POST" && dataSourceSyncMatch) {
    try {
      const result = syncDataSource(data, dataSourceSyncMatch[1]);
      saveData(data);
      return sendJson(res, 200, {
        ...result,
        dataSource: sanitizeDataSourceForClient(result.dataSource),
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  const dataSourceStatusMatch = pathname.match(/^\/api\/data-sources\/([^/]+)\/status$/);
  if (method === "PATCH" && dataSourceStatusMatch) {
    const body = await parseJson(req);
    const index = (data.dataSources || []).findIndex((item) => item.id === dataSourceStatusMatch[1]);
    if (index === -1) return sendError(res, 404, "Data source not found");
    data.dataSources[index] = normalizeDataSource({
      ...data.dataSources[index],
      status: body.status === "paused" ? "paused" : "connected",
      updatedAt: now(),
    });
    saveData(data);
    return sendJson(res, 200, {
      dataSource: sanitizeDataSourceForClient(data.dataSources[index]),
      state: buildClientState(data),
    });
  }

  const deploymentPublishMatch = pathname.match(/^\/api\/deployments\/([^/]+)\/publish$/);
  if (method === "POST" && deploymentPublishMatch) {
    try {
      const result = publishMissionDeployment(data, deploymentPublishMatch[1]);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  if (method === "POST" && pathname === "/api/inbox/scan") {
    const result = await scanEmailInbox(data);
    saveData(data);
    return sendJson(res, 200, { ...result, state: buildClientState(data) });
  }

  const inboxDispatchMatch = pathname.match(/^\/api\/inbox\/([^/]+)\/dispatch$/);
  if (method === "POST" && inboxDispatchMatch) {
    try {
      const result = await dispatchInboxItemToCeo(data, inboxDispatchMatch[1]);
      saveData(data);
      return sendJson(res, result.blocked ? 200 : 201, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  const inboxStatusMatch = pathname.match(/^\/api\/inbox\/([^/]+)\/status$/);
  if (method === "PATCH" && inboxStatusMatch) {
    const body = await parseJson(req);
    const item = data.inboxItems.find((entry) => entry.id === inboxStatusMatch[1]);
    if (!item) return sendError(res, 404, "Inbox item not found");
    item.status = String(body.status || item.status || "new");
    item.updatedAt = now();
    saveData(data);
    return sendJson(res, 200, { inboxItem: normalizeInboxItem(item), state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/watch-missions") {
    try {
      const body = await parseJson(req);
      const prompt = buildWatchCeoPromptFromBody(body);
      const result = await executeCeoCommand(data, {
        prompt,
        currentMissionId: "",
        autoRun: body.autoRun === true,
        attachments: body.attachments || [],
      });
      saveData(data);
      return sendJson(res, result.commandMode === "new_mission" ? 201 : 200, {
        ...ceoResultResponsePayload(result),
        state: buildClientState(data),
      });
    } catch (error) {
      if (sendBlockedCeoResultIfPresent(res, data, error)) return;
      return sendError(res, error.statusCode || 500, error.message, {
        code: error.code,
        missingDataSource: error.missingDataSource,
        action: error.action,
        missionPlan: error.missionPlan,
        verification: error.verification,
      });
    }
  }

  const watchRunMatch = pathname.match(/^\/api\/watch-missions\/([^/]+)\/run$/);
  if (method === "POST" && watchRunMatch) {
    try {
      const result = await runWatchMission(data, watchRunMatch[1]);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  const watchStatusMatch = pathname.match(/^\/api\/watch-missions\/([^/]+)\/status$/);
  if (method === "PATCH" && watchStatusMatch) {
    const body = await parseJson(req);
    const index = (data.watchMissions || []).findIndex((item) => item.id === watchStatusMatch[1]);
    if (index === -1) return sendError(res, 404, "Watch mission not found");
    const nextStatus = body.status === "paused" ? "paused" : "active";
    data.watchMissions[index] = normalizeWatchMission({
      ...data.watchMissions[index],
      status: nextStatus,
      updatedAt: now(),
    });
    saveData(data);
    return sendJson(res, 200, { watchMission: data.watchMissions[index], state: buildClientState(data) });
  }

  if (method === "GET" && pathname === "/api/agent-runs") {
    const missionId = url.searchParams.get("missionId");
    const runs = (buildClientState(data).agentRuns || []).filter((run) => !missionId || run.missionId === missionId);
    return sendJson(res, 200, { agentRuns: runs });
  }

  const approveSendMatch = pathname.match(/^\/api\/missions\/([^/]+)\/approve-send$/);
  if (method === "POST" && approveSendMatch) {
    try {
      const result = await approveAndSendDocumentEmail(data, approveSendMatch[1]);
      saveData(data);
      return sendJson(res, 200, { ...result, state: buildClientState(data) });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message);
    }
  }

  const agentRunMatch = pathname.match(/^\/api\/agent-runs\/([^/]+)$/);
  if (method === "GET" && agentRunMatch) {
    const run = (buildClientState(data).agentRuns || []).find((item) => item.id === agentRunMatch[1]);
    if (!run) return sendError(res, 404, "Agent run not found");
    return sendJson(res, 200, { agentRun: run });
  }

  if (method === "POST" && pathname === "/api/chat") {
    const body = await parseJson(req);
    if (!body.content || String(body.content).trim().length < 2) {
      return sendError(res, 400, "璇疯緭鍏ヨ嚦锟?2 涓瓧绗︾殑闂");
    }
    const result = processCustomerMessage(data, {
      conversationId: body.conversationId,
      customerName: body.customerName,
      content: String(body.content).trim(),
    });
    saveData(data);
    return sendJson(res, 200, { result, state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/ceo/command") {
    const body = await parseJson(req);
    const prompt = String(body.prompt || "").trim();
    if (prompt.length < 2) {
      return sendError(res, 400, "璇疯緭鍏ヨ浜ょ粰 CEO 澶勭悊鐨勯渶姹傘€?");
    }
    if (isCorruptedPromptText(prompt)) {
      return sendError(res, 400, "闇€姹傛枃鏈紪鐮佸紓甯革紝璇峰湪 CEO 宸ヤ綔鍙伴噸鏂拌緭鍏ヤ腑鏂囬渶姹傘€?");
    }
    try {
      const result = await executeCeoCommand(data, {
        prompt,
        currentMissionId: String(body.currentMissionId || "").trim(),
        autoRun: body.autoRun === true,
        attachments: body.attachments || [],
      });
      saveData(data);
      return sendJson(res, result.commandMode === "new_mission" ? 201 : 200, {
        ...ceoResultResponsePayload(result),
        state: buildClientState(data),
      });
    } catch (error) {
      if (sendBlockedCeoResultIfPresent(res, data, error)) return;
      return sendError(res, error.statusCode || 500, error.message, {
        code: error.code,
        missingDataSource: error.missingDataSource,
        action: error.action,
        missionPlan: error.missionPlan,
        verification: error.verification,
      });
    }
  }

  if (method === "POST" && pathname === "/api/missions") {
    const body = await parseJson(req);
    const prompt = String(body.prompt || "").trim();
    if (prompt.length < 5) {
      return sendError(res, 400, "璇疯緭鍏ヨ嚦锟?5 涓瓧绗︾殑闇€锟?");
    }
    if (isCorruptedPromptText(prompt)) {
      return sendError(res, 400, "闇€姹傛枃鏈紪鐮佸紓甯革紝璇峰湪 CEO 宸ヤ綔鍙伴噸鏂拌緭鍏ヤ腑鏂囬渶姹傘€?");
    }
    try {
      const result = await executeCeoCommand(data, {
        prompt,
        currentMissionId: "",
        autoRun: body.autoRun === true,
        attachments: body.attachments || [],
      });
      saveData(data);
      return sendJson(res, result.commandMode === "new_mission" ? 201 : 200, {
        ...ceoResultResponsePayload(result),
        state: buildClientState(data),
      });
    } catch (error) {
      if (sendBlockedCeoResultIfPresent(res, data, error)) return;
      return sendError(res, error.statusCode || 500, error.message, {
        code: error.code,
        missingDataSource: error.missingDataSource,
        action: error.action,
        missionPlan: error.missionPlan,
        verification: error.verification,
      });
    }
  }

  const missionFollowUpMatch = pathname.match(/^\/api\/missions\/([^/]+)\/follow-up$/);
  if (method === "POST" && missionFollowUpMatch) {
    const body = await parseJson(req);
    const prompt = String(body.prompt || "").trim();
    if (prompt.length < 2) {
      return sendError(res, 400, "璇疯緭鍏ヨ璺熻繘鐨勯渶姹傛垨闂");
    }
    if (isCorruptedPromptText(prompt)) {
      return sendError(res, 400, "闇€姹傛枃鏈紪鐮佸紓甯革紝璇烽噸鏂拌緭鍏ヤ腑鏂囪窡杩涢渶姹傘€?");
    }
    const index = data.missions.findIndex((mission) => mission.id === missionFollowUpMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission 涓嶅瓨锟?");
    try {
      const result = await executeCeoCommand(data, {
        prompt,
        currentMissionId: data.missions[index].id,
        autoRun: false,
        attachments: body.attachments || [],
      });
      saveData(data);
      return sendJson(res, result.commandMode === "new_mission" ? 201 : 200, {
        ...ceoResultResponsePayload(result),
        state: buildClientState(data),
      });
    } catch (error) {
      if (sendBlockedCeoResultIfPresent(res, data, error)) return;
      return sendError(res, error.statusCode || 500, error.message, {
        code: error.code,
        missingDataSource: error.missingDataSource,
        action: error.action,
        missionPlan: error.missionPlan,
        verification: error.verification,
      });
    }
  }

  const missionMatch = pathname.match(/^\/api\/missions\/([^/]+)$/);
  if (method === "DELETE" && missionMatch) {
    const index = data.missions.findIndex((mission) => mission.id === missionMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission 涓嶅瓨锟?");
    const [mission] = data.missions.splice(index, 1);
    data.agentRuns = (data.agentRuns || []).filter((run) => run.missionId !== mission.id);
    saveData(data);
    return sendJson(res, 200, { mission, state: buildClientState(data) });
  }

  const missionDesignMatch = pathname.match(/^\/api\/missions\/([^/]+)\/design$/);
  if (method === "POST" && missionDesignMatch) {
    const index = data.missions.findIndex((mission) => mission.id === missionDesignMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission 涓嶅瓨锟?");
    const stageResult = await executeMissionStage(data, index, "design");
    saveData(data);
    return sendJson(res, 200, {
      mission: stageResult.mission,
      designArtifact: stageResult.artifact,
      agentRun: stageResult.agentRun,
      state: buildClientState(data),
    });
  }

  const missionCodeMatch = pathname.match(/^\/api\/missions\/([^/]+)\/code$/);
  if (method === "POST" && missionCodeMatch) {
    const index = data.missions.findIndex((mission) => mission.id === missionCodeMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission 涓嶅瓨锟?");
    const stageResult = await executeMissionStage(data, index, "code");
    saveData(data);
    return sendJson(res, 200, {
      mission: stageResult.mission,
      codeArtifact: stageResult.artifact,
      agentRun: stageResult.agentRun,
      state: buildClientState(data),
    });
  }

  const missionQaMatch = pathname.match(/^\/api\/missions\/([^/]+)\/qa$/);
  if (method === "POST" && missionQaMatch) {
    const index = data.missions.findIndex((mission) => mission.id === missionQaMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission 涓嶅瓨锟?");
    const stageResult = await executeMissionStage(data, index, "qa");
    saveData(data);
    return sendJson(res, 200, {
      mission: stageResult.mission,
      qaArtifact: stageResult.artifact,
      agentRun: stageResult.agentRun,
      state: buildClientState(data),
    });
  }

  const missionCsMatch = pathname.match(/^\/api\/missions\/([^/]+)\/cs$/);
  if (method === "POST" && missionCsMatch) {
    const index = data.missions.findIndex((mission) => mission.id === missionCsMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission not found");
    const stageResult = await executeMissionStage(data, index, "cs");
    saveData(data);
    return sendJson(res, 200, {
      mission: stageResult.mission,
      csArtifact: stageResult.artifact,
      agentRun: stageResult.agentRun,
      state: buildClientState(data),
    });
  }

  const missionCsDispatchMatch = pathname.match(/^\/api\/missions\/([^/]+)\/cs\/recommendations\/(\d+)\/dispatch$/);
  if (method === "POST" && missionCsDispatchMatch) {
    try {
      const result = await dispatchCsRecommendationToMission(data, missionCsDispatchMatch[1], Number(missionCsDispatchMatch[2]));
      saveData(data);
      return sendJson(res, result.blocked || result.reused ? 200 : 201, {
        mission: result.mission,
        sourceMission: result.sourceMission,
        recommendation: result.recommendation,
        ceoReply: result.ceoResult?.ceoReply || "",
        missionPlan: result.ceoResult?.missionPlan || result.mission?.missionPlan || null,
        verification: result.ceoResult?.verification || null,
        dispatch: result.ceoResult?.dispatch || result.mission?.ceoDispatch || null,
        blocked: Boolean(result.blocked || result.ceoResult?.blocked),
        error: result.ceoResult?.error || null,
        reused: result.reused,
        state: buildClientState(data),
      });
    } catch (error) {
      return sendError(res, error.statusCode || 500, error.message || "Dispatch failed");
    }
  }

  const missionQaImportMatch = pathname.match(/^\/api\/missions\/([^/]+)\/qa\/eval-cases$/);
  if (method === "POST" && missionQaImportMatch) {
    const index = data.missions.findIndex((mission) => mission.id === missionQaImportMatch[1]);
    if (index === -1) return sendError(res, 404, "Mission 涓嶅瓨锟?");
    const mission = normalizeMission(data.missions[index]);
    if (!mission.qaArtifact) mission.qaArtifact = buildQaArtifact(mission);
    const cases = ensureEditableEvalCases(data);
    const existingKeys = new Set(cases.map((item) => `${item.question}::${item.expectedRoute}`));
    const imported = [];
    for (const candidate of mission.qaArtifact.regressionCandidates || []) {
      const testCase = normalizeEvalCase({ ...candidate, id: id("eval") });
      const key = `${testCase.question}::${testCase.expectedRoute}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      imported.push(testCase);
    }
    data.evaluationCases.unshift(...imported);
    data.missions[index] = mission;
    saveData(data);
    return sendJson(res, 200, { imported, state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/knowledge") {
    const body = await parseJson(req);
    const hasContent = String(body.content || "").trim();
    const hasStructuredFaq = String(body.question || "").trim() && String(body.answer || "").trim();
    if (!hasContent && !hasStructuredFaq) {
      return sendError(res, 400, "鐭ヨ瘑鏉＄洰闇€瑕佸唴瀹癸紝鎴栧～鍐欏鎴烽棶棰樺拰鏍囧噯鍥炲");
    }
    const doc = normalizeKnowledgeDocument({
      id: id("doc"),
      title: String(body.title || "").trim(),
      type: body.type || "FAQ",
      source: body.source || "manual",
      status: body.status || "active",
      tags: body.tags,
      aliases: body.aliases,
      question: body.question,
      answer: body.answer,
      content: body.content,
      updatedAt: now(),
    });
    data.knowledgeDocuments.unshift(doc);
    saveData(data);
    return sendJson(res, 201, { doc, state: buildClientState(data) });
  }

  const knowledgeMatch = pathname.match(/^\/api\/knowledge\/([^/]+)$/);
  if (method === "PUT" && knowledgeMatch) {
    const body = await parseJson(req);
    const index = data.knowledgeDocuments.findIndex((item) => item.id === knowledgeMatch[1]);
    if (index === -1) return sendError(res, 404, "鐭ヨ瘑鏉＄洰涓嶅瓨锟?");
    const existing = normalizeKnowledgeDocument(data.knowledgeDocuments[index]);
    const doc = normalizeKnowledgeDocument({
      ...existing,
      title: body.title,
      type: body.type,
      source: body.source,
      status: body.status,
      tags: body.tags,
      aliases: body.aliases,
      question: body.question,
      answer: body.answer,
      content: body.content,
      updatedAt: now(),
    });
    if (!doc.content && (!doc.question || !doc.answer)) {
      return sendError(res, 400, "鐭ヨ瘑鏉＄洰闇€瑕佸唴瀹癸紝鎴栧～鍐欏鎴烽棶棰樺拰鏍囧噯鍥炲");
    }
    data.knowledgeDocuments[index] = doc;
    saveData(data);
    return sendJson(res, 200, { doc, state: buildClientState(data) });
  }

  const knowledgeStatusMatch = pathname.match(/^\/api\/knowledge\/([^/]+)\/status$/);
  if (method === "PATCH" && knowledgeStatusMatch) {
    const body = await parseJson(req);
    const index = data.knowledgeDocuments.findIndex((item) => item.id === knowledgeStatusMatch[1]);
    if (index === -1) return sendError(res, 404, "鐭ヨ瘑鏉＄洰涓嶅瓨锟?");
    const nextStatus = body.status === "inactive" ? "inactive" : "active";
    const doc = normalizeKnowledgeDocument({
      ...data.knowledgeDocuments[index],
      status: nextStatus,
      updatedAt: now(),
    });
    data.knowledgeDocuments[index] = doc;
    saveData(data);
    return sendJson(res, 200, { doc, state: buildClientState(data) });
  }

  const ticketMatch = pathname.match(/^\/api\/tickets\/([^/]+)\/resolve$/);
  if (method === "POST" && ticketMatch) {
    const body = await parseJson(req);
    const ticket = data.tickets.find((item) => item.id === ticketMatch[1]);
    if (!ticket) return sendError(res, 404, "宸ュ崟涓嶅瓨锟?");
    ticket.status = "resolved";
    ticket.resolution = String(body.resolution || "浜哄伐宸插锟?").trim();
    ticket.updatedAt = now();
    appendMessage(data, ticket.conversationId, "human", ticket.resolution, { ticketId: ticket.id });
    if (body.saveToKnowledge) {
      data.knowledgeDocuments.unshift(normalizeKnowledgeDocument({
        id: id("doc"),
        title: `浜哄伐娌夋穩${ticket.title}`,
        type: "FAQ",
        source: "human_resolution",
        status: "active",
        tags: ["浜哄伐娌夋穩", "宸ュ崟"],
        question: ticket.customerMessage,
        answer: ticket.resolution,
        aliases: [],
        content: `闂${ticket.customerMessage}\n绛旀${ticket.resolution}`,
        updatedAt: now(),
      }));
    }
    saveData(data);
    return sendJson(res, 200, { ticket, state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/eval/run") {
    const evaluation = runEvaluations(data);
    saveData(data);
    return sendJson(res, 200, { evaluation, state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/eval/cases") {
    const body = await parseJson(req);
    const testCase = normalizeEvalCase({
      id: id("eval"),
      question: body.question,
      expectedIntent: body.expectedIntent,
      expectedRoute: body.expectedRoute,
      expectedReplyIncludes: body.expectedReplyIncludes,
    });
    if (!testCase.question) return sendError(res, 400, "璇勬祴闂涓嶈兘涓虹┖");
    ensureEditableEvalCases(data).unshift(testCase);
    saveData(data);
    return sendJson(res, 201, { testCase, state: buildClientState(data) });
  }

  const evalCaseMatch = pathname.match(/^\/api\/eval\/cases\/([^/]+)$/);
  if (method === "PUT" && evalCaseMatch) {
    const body = await parseJson(req);
    const cases = ensureEditableEvalCases(data);
    const index = cases.findIndex((item) => item.id === evalCaseMatch[1]);
    if (index === -1) return sendError(res, 404, "璇勬祴鐢ㄤ緥涓嶅瓨锟?");
    const testCase = normalizeEvalCase({
      ...cases[index],
      question: body.question,
      expectedIntent: body.expectedIntent,
      expectedRoute: body.expectedRoute,
      expectedReplyIncludes: body.expectedReplyIncludes,
    });
    if (!testCase.question) return sendError(res, 400, "璇勬祴闂涓嶈兘涓虹┖");
    cases[index] = testCase;
    saveData(data);
    return sendJson(res, 200, { testCase, state: buildClientState(data) });
  }

  if (method === "DELETE" && evalCaseMatch) {
    const cases = ensureEditableEvalCases(data);
    const index = cases.findIndex((item) => item.id === evalCaseMatch[1]);
    if (index === -1) return sendError(res, 404, "璇勬祴鐢ㄤ緥涓嶅瓨锟?");
    const [testCase] = cases.splice(index, 1);
    saveData(data);
    return sendJson(res, 200, { testCase, state: buildClientState(data) });
  }

  if (method === "POST" && pathname === "/api/reset") {
    saveData(seedData);
    const fresh = loadData();
    return sendJson(res, 200, buildClientState(fresh));
  }

  return sendError(res, 404, "API route not found");
}

function serveStatic(req, res, url) {
  if (url.pathname === "/favicon.ico") {
    res.writeHead(204);
    return res.end();
  }

  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, requestedPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    return res.end("Not found");
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
  }[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  fs.createReadStream(filePath).pipe(res);
}

function serveDesktopDownload(req, res, url) {
  if (url.pathname !== "/downloads/lamboo-windows-x64.exe") {
    res.writeHead(404);
    return res.end("Not found");
  }
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405, { "Allow": "GET, HEAD" });
    return res.end("Method not allowed");
  }

  const installerPath = path.resolve(__dirname, "dist-desktop", "lamboo-Setup-0.1.0-x64.exe");
  if (!fs.existsSync(installerPath) || !fs.statSync(installerPath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Desktop installer has not been built yet. Run npm run desktop:pack first.");
  }

  const stat = fs.statSync(installerPath);
  res.writeHead(200, {
    "Content-Type": "application/vnd.microsoft.portable-executable",
    "Content-Length": stat.size,
    "Content-Disposition": 'attachment; filename="lamboo-Setup-0.1.0-x64.exe"',
    "Cache-Control": "no-store",
  });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(installerPath).pipe(res);
}

function serveMissionOutput(req, res, url) {
  const match = url.pathname.match(/^\/outputs\/([^/]+)(?:\/(.*))?$/);
  if (!match) {
    res.writeHead(404);
    return res.end("Not found");
  }

  const data = buildClientState(loadData());
  const missionId = decodeURIComponent(match[1]);
  const mission = (data.missions || []).find((item) => item.id === missionId);
  if (!mission?.delivery?.outputDir) {
    res.writeHead(404);
    return res.end("Output not found");
  }

  const outputDir = path.resolve(mission.delivery.outputDir);
  if (!isAllowedMissionArtifactPath(outputDir)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (!match[2] && !mission.delivery.hasApp) {
    res.writeHead(404);
    return res.end("Output file not specified");
  }
  const requestedPath = match[2] ? decodeURIComponent(match[2]) : "index.html";
  const relativePath = requestedPath.replace(/^\/+/, "") || "index.html";
  let filePath = path.resolve(outputDir, relativePath);
  if (!isPathInside(outputDir, filePath)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    return res.end("Not found");
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".pdf": "application/pdf",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
  }[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  fs.createReadStream(filePath).pipe(res);
}

function serveUploadedAttachment(req, res, url) {
  const match = url.pathname.match(/^\/uploads\/(.+)$/);
  if (!match) {
    res.writeHead(404);
    return res.end("Not found");
  }
  const filePath = path.resolve(UPLOAD_DIR, decodeURIComponent(match[1]).replace(/^\/+/, ""));
  if (!isPathInside(UPLOAD_DIR, filePath)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    return res.end("Not found");
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = {
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".log": "text/plain; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
  }[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  fs.createReadStream(filePath).pipe(res);
}

function servePublishedOutput(req, res, url) {
  const match = url.pathname.match(/^\/published\/([^/]+)(?:\/(.*))?$/);
  if (!match) {
    res.writeHead(404);
    return res.end("Not found");
  }
  const deploymentId = decodeURIComponent(match[1]);
  const rootDir = path.resolve(PUBLISHED_DIR, deploymentId);
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    res.writeHead(404);
    return res.end("Published package not found");
  }
  const requestedPath = match[2] ? decodeURIComponent(match[2]) : "index.html";
  const relativePath = requestedPath.replace(/^\/+/, "") || "index.html";
  let filePath = path.resolve(rootDir, relativePath);
  if (!isPathInside(rootDir, filePath)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    return res.end("Not found");
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".pdf": "application/pdf",
  }[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  fs.createReadStream(filePath).pipe(res);
}

const customerServiceSockets = new Set();

function encodeWebSocketFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ""), "utf8");
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = data.length;
  } else if (data.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, data]);
}

function sendWebSocketJson(client, payload) {
  if (!client || client.socket.destroyed) return false;
  try {
    client.socket.write(encodeWebSocketFrame(JSON.stringify(payload), 0x1));
    return true;
  } catch {
    customerServiceSockets.delete(client);
    return false;
  }
}

function sendWebSocketControl(client, opcode, payload = Buffer.alloc(0)) {
  if (!client || client.socket.destroyed) return;
  try {
    client.socket.write(encodeWebSocketFrame(payload, opcode));
  } catch {
    customerServiceSockets.delete(client);
  }
}

function parseWebSocketFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let length = second & 0x7f;
    let cursor = offset + 2;
    if (length === 126) {
      if (cursor + 2 > buffer.length) break;
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      if (cursor + 8 > buffer.length) break;
      const longLength = buffer.readBigUInt64BE(cursor);
      if (longLength > BigInt(Number.MAX_SAFE_INTEGER)) break;
      length = Number(longLength);
      cursor += 8;
    }
    let mask;
    if (masked) {
      if (cursor + 4 > buffer.length) break;
      mask = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
    }
    if (cursor + length > buffer.length) break;
    const payload = Buffer.from(buffer.subarray(cursor, cursor + length));
    if (masked && mask) {
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    }
    frames.push({ opcode, payload });
    offset = cursor + length;
  }
  return frames;
}

function broadcastCustomerServiceEvent(data, event) {
  if (!customerServiceSockets.size) return;
  const state = buildClientState(data);
  for (const client of [...customerServiceSockets]) {
    if (client.socket.destroyed) {
      customerServiceSockets.delete(client);
      continue;
    }
    sendWebSocketJson(client, {
      type: "customer_service_event",
      event,
      state,
    });
  }
}

function handleCustomerServiceWebSocket(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write([
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
    "\r\n",
  ].join("\r\n"));

  const client = { id: id("cs_ws"), socket, connectedAt: now() };
  customerServiceSockets.add(client);
  sendWebSocketJson(client, {
    type: "customer_service_connected",
    state: buildClientState(loadData()),
    connectedAt: client.connectedAt,
  });

  socket.on("data", (buffer) => {
    for (const frame of parseWebSocketFrames(buffer)) {
      if (frame.opcode === 0x8) {
        sendWebSocketControl(client, 0x8);
        socket.end();
      } else if (frame.opcode === 0x9) {
        sendWebSocketControl(client, 0xa, frame.payload);
      } else if (frame.opcode === 0x1 && frame.payload.toString("utf8") === "ping") {
        sendWebSocketJson(client, { type: "pong", at: now() });
      }
    }
  });
  socket.on("close", () => customerServiceSockets.delete(client));
  socket.on("error", () => customerServiceSockets.delete(client));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      return await handleApi(req, res, url);
    }
    if (url.pathname.startsWith("/outputs/")) {
      return serveMissionOutput(req, res, url);
    }
    if (url.pathname.startsWith("/uploads/")) {
      return serveUploadedAttachment(req, res, url);
    }
    if (url.pathname.startsWith("/published/")) {
      return servePublishedOutput(req, res, url);
    }
    if (url.pathname.startsWith("/downloads/")) {
      return serveDesktopDownload(req, res, url);
    }
    return serveStatic(req, res, url);
  } catch (error) {
    console.error(error);
    return sendError(res, 500, error.message || "Internal server error");
  }
});

server.on("upgrade", (req, socket) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  if (url.pathname === "/ws/customer-service") {
    handleCustomerServiceWebSocket(req, socket);
    return;
  }
  socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
});

async function runSelfTest() {
  const data = JSON.parse(JSON.stringify(seedData));
  data.agentRuns = data.agentRuns || [];
  const makeSelfTestMission = (prompt, plan) => {
    const mission = createMissionShellFromPlan(prompt, plan);
    mission.workers = buildWorkerTasks(mission);
    return mission;
  };
  const mission = makeSelfTestMission("缁欐埧浜т腑浠嬪仛瀹㈡埛闇€姹傛敹闆?Agent锛屾暣鐞嗛绠椼€佸尯鍩熴€佹埛鍨嬶紝缂哄け淇℃伅鏃惰拷闂紝楂樻剰鍚戝鎴疯浆浜哄伐銆?", {
    missionTitle: "鎴夸骇涓粙瀹㈡埛闇€姹傛敹闆?Agent",
    missionType: "agent_workflow",
    understanding: "涓烘埧浜т腑浠嬫暣鐞嗗鎴烽绠椼€佸尯鍩熷拰鎴峰瀷锛岀己澶变俊鎭椂杩介棶锛岄珮鎰忓悜瀹㈡埛杞汉宸ャ€?",
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "璁捐瀹㈡埛闇€姹傛敹闆嗘祦绋嬨€?" },
      { stageKey: "code", worker: "Code Agent", goal: "瀹炵幇闇€姹傜粨鏋勫寲鍜岃浆浜哄伐鎺ュ彛銆?" },
      { stageKey: "qa", worker: "QA Agent", goal: "楠岃瘉杩介棶銆佽浆浜哄伐鍜岀粨鏋勫寲鍑嗙‘鎬с€?" },
      { stageKey: "cs", worker: "CS Agent", goal: "鎵弿鍙嶉骞跺洖娴佷紭鍖栧缓璁€?" },
    ],
    deliverables: [{ type: "workflow_agent", ownerVisibleResult: "瀹㈡埛闇€姹傛敹闆?Agent 宸ヤ綔娴併€?" }],
  });
  mission.designArtifact = buildDesignArtifact(mission);
  mission.codeArtifact = buildCodeArtifact(mission);
  mission.qaArtifact = buildQaArtifact(mission);
  data.missions.unshift(mission);
  const queuedMission = queueMission(makeSelfTestMission("build checkin mini program with makeup approval", {
    missionTitle: "Check-in mini program",
    missionType: "app_build",
    understanding: "Build a check-in mini program with makeup approval.",
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "Design check-in and makeup approval flows." },
      { stageKey: "code", worker: "Code Agent", goal: "Implement the mini program prototype." },
      { stageKey: "qa", worker: "QA Agent", goal: "Validate check-in and approval behavior." },
    ],
    deliverables: [{ type: "web_app", ownerVisibleResult: "A runnable check-in app prototype." }],
  }));
  data.missions.unshift(queuedMission);
  ensureAgentRunsForMission(data, queuedMission);
  const queuedAgentRuns = data.agentRuns.filter((run) => run.missionId === queuedMission.id);
  const designStageResult = await executeMissionStage(
    data,
    data.missions.findIndex((item) => item.id === queuedMission.id),
    "design",
  );
  const checkinMission = runMissionPipeline(makeSelfTestMission("鎴戞兂寮勪竴涓鍒板皬绋嬪簭锛屽憳宸ュ彲浠ュ湪寰俊閲屼竴閿鍒帮紝绠＄悊鍛樿兘鐪嬬粺璁″拰澶勭悊琛ョ銆?", {
    missionTitle: "绛惧埌灏忕▼搴?",
    missionType: "app_build",
    understanding: "鍛樺伐鍙互涓€閿鍒帮紝绠＄悊鍛樿兘鐪嬬粺璁″拰澶勭悊琛ョ銆?",
    tasks: [
      { stageKey: "design", worker: "Design Agent", goal: "璁捐绛惧埌銆佺粺璁″拰琛ョ瀹℃壒椤甸潰銆?" },
      { stageKey: "code", worker: "Code Agent", goal: "瀹炵幇绛惧埌灏忕▼搴忓師鍨嬨€?" },
      { stageKey: "qa", worker: "QA Agent", goal: "楠岃瘉绛惧埌銆佺粺璁″拰琛ョ瀹℃壒銆?" },
      { stageKey: "cs", worker: "CS Agent", goal: "鏁寸悊涓婄嚎鍙嶉鍜屽悗缁紭鍖栧缓璁€?" },
    ],
    deliverables: [{ type: "web_app", ownerVisibleResult: "鍙繍琛岀殑绛惧埌灏忕▼搴忓師鍨嬨€?" }],
  }), data);
  const autoReply = processCustomerMessage(data, {
    customerName: "Selftest Auto",
    content: "Python 璇剧▼澶氬皯閽憋紵鍙互涓や釜浜轰竴璧锋姤鍚嶅悧锛?",
  });
  const handoff = processCustomerMessage(data, {
    customerName: "Selftest Handoff",
    content: "宸茬粡寮€璇句簡鎴戜笉鎯冲浜嗭紝鑳藉叏棰濋€€娆惧悧锛?",
  });
  const evaluation = runEvaluations(data);
  mission.csArtifact = buildCsArtifact(mission, data);
  if (!(mission.csArtifact.recommendedMissions || []).length) {
    mission.csArtifact.recommendedMissions = [
      {
        title: "Reduce repeated manual handoff reasons",
        reason: "Craft found repeatable handoff patterns that should be reviewed by CEO.",
        dispatchTo: "CEO",
        acceptanceCriteria: ["CEO returns a MissionPlan or a blocked configuration decision."],
      },
    ];
    mission.csArtifact.handoffToCeo = mission.csArtifact.recommendedMissions.map((item) => item.title);
  }
  const selftestPlannedOverride = ({ prompt, sourceMission }) => {
    const contextMemory = buildCeoContextMemory(prompt, sourceMission, data, "follow_up", {
      mode: "command_with_context",
      currentMission: sourceMission,
      profile: sanitizeProfileForModel(data.profile || {}),
    });
    const missionPlan = normalizeMissionPlan({
      provider: "selftest",
      missionTitle: "Selftest CS follow-up mission",
      missionType: "agent_workflow",
      understanding: "Craft found repeatable handoff patterns and CEO should create a small improvement mission.",
      relationToPrevious: "follow up the current mission from Craft feedback signal",
      shouldCreateNewMission: false,
      ceoReply: "Selftest CEO accepted the Craft signal and will create a focused improvement mission.",
      tasks: [
        { stageKey: "design", worker: "Design Agent", goal: "Define the operator review flow for repeated handoff reasons." },
        { stageKey: "code", worker: "Code Agent", goal: "Prepare the reusable handoff reason data structure and report output." },
        { stageKey: "qa", worker: "QA Agent", goal: "Validate that the new report does not duplicate existing handoffs." },
        { stageKey: "cs", worker: "CS Agent", goal: "Feed the improvement result back into customer-success follow-up." },
      ],
      deliverables: [
        { type: "web_app", ownerVisibleResult: "A reusable handoff-reason improvement workflow." },
      ],
    }, prompt, contextMemory);
    const deterministic = verifyMissionPlan(missionPlan, contextMemory, data);
    missionPlan.verification = combineMissionPlanVerification(deterministic, {
      status: "skipped",
      shouldReplan: false,
      issues: [],
      checkedAt: now(),
    });
    const dispatch = missionPlanToCeoDispatch(missionPlan, contextMemory);
    dispatch.blueprint = buildCeoBlueprintFromMissionPlan(prompt, missionPlan, dispatch, contextMemory);
    return {
      missionPlan,
      dispatch,
      blueprint: dispatch.blueprint,
      contextMemory,
      verification: missionPlan.verification,
    };
  };
  const dispatchedFollowUp = await dispatchCsRecommendationToMission(data, mission.id, 0, {
    plannedOverride: selftestPlannedOverride,
  });
  const dispatchedFollowUpMission = dispatchedFollowUp.mission || null;
  const dispatchedFollowUpBlocked = Boolean(dispatchedFollowUp.blocked || dispatchedFollowUp.ceoResult?.blocked);
  const dispatchedFollowUpVerification = dispatchedFollowUp.ceoResult?.verification || {};
  const result = {
    autoReplyRoute: autoReply.route,
    handoffRoute: handoff.route,
    missionWorkers: mission.workers.length,
    designScreens: mission.designArtifact.screens.length,
    codeApis: mission.codeArtifact.apiRoutes.length,
    qaTests: mission.qaArtifact.acceptanceTests.length,
    csSignals: mission.csArtifact.feedbackSignals.length,
    csBugReports: mission.csArtifact.bugReports.length,
    csFeatureRequests: mission.csArtifact.featureRequests.length,
    dispatchedFollowUpTitle: dispatchedFollowUpMission?.title || dispatchedFollowUp.ceoResult?.missionPlan?.missionTitle || "",
    dispatchedFollowUpWorkers: dispatchedFollowUpMission?.workers?.length || 0,
    dispatchedFollowUpBlocked,
    dispatchedFollowUpVerificationStatus: dispatchedFollowUpVerification.status || "",
    dispatchedFollowUpVerificationIssues: (dispatchedFollowUpVerification.issues || []).map((item) => ({
      code: item.code,
      severity: item.severity,
      target: item.target,
      message: item.message,
    })),
    queuedAgentRuns: queuedAgentRuns.length,
    designAgentRunStatus: designStageResult.agentRun.status,
    designAgentRunAttempts: designStageResult.agentRun.attempts,
    checkinDomain: checkinMission.domain,
    checkinMissionPlanType: checkinMission.missionPlan?.missionType || "",
    checkinWorkerCount: checkinMission.workers.length,
    checkinDesignScreens: checkinMission.designArtifact.screens.map((screen) => screen.name),
    checkinCodeApis: checkinMission.codeArtifact.apiRoutes.length,
    checkinQaTests: checkinMission.qaArtifact.acceptanceTests.length,
    evaluation: `${evaluation.passed}/${evaluation.total}`,
    failedEvaluations: evaluation.results
      .filter((item) => !item.passed)
      .map((item) => ({
        id: item.id,
        question: item.question,
        actualIntent: item.actualIntent,
        expectedIntent: item.expectedIntent,
        actualRoute: item.actualRoute,
        expectedRoute: item.expectedRoute,
        passReply: item.passReply,
        reason: item.reason,
        replyPreview: item.replyPreview,
      })),
    summary: summarize(data),
  };
  console.log(JSON.stringify(result, null, 2));
  if (autoReply.route !== "auto_reply") process.exitCode = 1;
  if (handoff.route !== "handoff") process.exitCode = 1;
  if (mission.workers.length !== 4) process.exitCode = 1;
  if (queuedAgentRuns.length !== 3) process.exitCode = 1;
  if (designStageResult.agentRun.status !== "done") process.exitCode = 1;
  if (designStageResult.agentRun.attempts !== 1) process.exitCode = 1;
  if (mission.designArtifact.screens.length !== 3) process.exitCode = 1;
  if (mission.codeArtifact.apiRoutes.length < 1) process.exitCode = 1;
  if (mission.qaArtifact.acceptanceTests.length < 1) process.exitCode = 1;
  if (mission.csArtifact.feedbackSignals.length < 1) process.exitCode = 1;
  if (!/MissionPlan|CEO/.test(`${mission.csArtifact.title} ${mission.csArtifact.summary}`)) process.exitCode = 1;
  const hasValidDispatchedMission = Boolean(
    dispatchedFollowUpMission?.sourceMissionId
      && dispatchedFollowUpMission.workers.length >= 1
      && dispatchedFollowUpMission.workers.length <= 4,
  );
  const hasValidBlockedPlan = Boolean(
    dispatchedFollowUpBlocked
      && dispatchedFollowUpVerification.status === "blocked"
      && dispatchedFollowUp.ceoResult?.missionPlan,
  );
  if (!hasValidDispatchedMission && !hasValidBlockedPlan) process.exitCode = 1;
  if (checkinMission.domain !== "app_build") process.exitCode = 1;
  if (checkinMission.missionPlan?.missionType !== "app_build") process.exitCode = 1;
  if (checkinMission.workers.length !== 4) process.exitCode = 1;
  if (!checkinMission.designArtifact.screens.length) process.exitCode = 1;
  if (checkinMission.codeArtifact.apiRoutes.length < 1) process.exitCode = 1;
  if (evaluation.passed !== evaluation.total) process.exitCode = 1;
}

if (require.main === module) {
  if (process.argv.includes("--selftest")) {
    runSelfTest()
      .then(() => process.exit(process.exitCode || 0))
      .catch((error) => {
        console.error(error);
        process.exit(1);
      });
  } else {
    ensureDataFile();
    startWatchScheduler();
    server.listen(PORT, "127.0.0.1", () => {
      console.log(`lamboo running at http://127.0.0.1:${PORT}`);
    });
  }
}

module.exports = {
  classifyIntent,
  generateReply,
  processCustomerMessage,
  buildClientState,
  buildClientStateWithControlPlane,
  cloudControlPlaneBaseUrl,
  CLOUD_CONTROL_PLANE_PROXY_PREFIXES,
  shouldProxyToCloudControlPlane,
  buildHybridRuntimeState,
  buildPrivacyPreview,
  estimateMissionTokens,
  estimateModelGatewayTokens,
  preflightModelGateway,
  recordModelGatewayUsage,
  withModelGateway,
  createMissionShellFromPlan,
  buildCeoContextMemory,
  normalizeMissionPlan,
  verifyMissionPlan,
  getSkillCapabilityCatalog,
  buildCapabilityGapReport,
  createCapabilityAcquisitionPlan,
  executeCapabilityAcquisition,
  executeCapabilityAcquisitionLifecycle,
  createSkillInstallApproval,
  approveSkillInstall,
  executeIsolatedSkillRuntimeInstall,
  rollbackSkillRuntimeInstall,
  resolveCapabilitySourcesForMission,
  buildSkillCapabilityRegistry,
  buildSkillCapabilitiesForModel,
  buildSkillCapabilitiesForClient,
  testSkillCapability,
  executeSkillCapability,
  buildRemotionEntrySource,
  validateSkillCapability,
  executeMissionPlanCapabilityAdapters,
  updateSkillIntegrationConfig,
  skillIdsFromMissionPlan,
  missionPlanExecutionBlocker,
  blockedCeoResultFromError,
  inferDeliveryRequirements,
  isCeoFastReplyPrompt,
  buildCeoFastReplyResult,
  planCeoMission,
  executeCeoCommand,
  executePlannedCeoCommand,
  applyMissionFollowUp,
  createMissionFromPlannedCommand,
  buildCodeArtifact,
  buildQaArtifact,
  buildCsArtifact,
  buildDocumentQaArtifact,
  runMissionPipeline,
  dispatchCsRecommendationToMission,
  executeMissionStage,
  missionNeedsDocumentUnderstanding,
  parseFetchedEmail,
  storeUploadedAttachment,
  storeAttachmentBuffer,
  indexAttachmentAsDocumentSource,
  normalizeDocumentSource,
  compactDocumentSourceForMemory,
  retrieveDocumentChunks,
  generateDocumentIntelligenceFiles,
  runEvaluations,
  searchKnowledge,
  summarize,
};
