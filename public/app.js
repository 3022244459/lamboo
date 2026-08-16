const app = document.getElementById("app");

const tabs = [
  { id: "ceo", label: "CEO 工作台", sub: "Mission Desk" },
  { id: "runs", label: "运行追踪", sub: "Runs / Tracing" },
  { id: "watch", label: "监控任务", sub: "Watch Missions" },
  { id: "deliveries", label: "交付产物", sub: "Deliverables" },
  { id: "knowledge", label: "知识库", sub: "Knowledge Base" },
  { id: "datasources", label: "数据源", sub: "Data Sources" },
  { id: "integrations", label: "集成中心", sub: "Integrations" },
];

const appTabs = [
  { id: "ceo", label: "CEO 工作台", sub: "Mission Desk" },
  { id: "watch", label: "智能任务", sub: "Watch Missions" },
  { id: "customerService", label: "智能客服", sub: "Customer Service" },
  { id: "deliveries", label: "交付产物", sub: "Deliverables" },
  { id: "knowledge", label: "知识库", sub: "Knowledge Base" },
  { id: "integrations", label: "集成中心", sub: "Integrations" },
];

const pipeline = [
  ["Receive", "接收客户消息"],
  ["Classify", "识别意图和风险"],
  ["Retrieve", "检索企业知识库"],
  ["Generate", "生成有依据的回复"],
  ["Route", "自动回复或转人工"],
  ["Review", "复盘并沉淀知识"],
];

const agentStages = [
  { key: "design", role: "Design Agent", label: "Design", agent: "Jobs", endpoint: "design" },
  { key: "code", role: "Code Agent", label: "Code", agent: "Linus", endpoint: "code" },
  { key: "qa", role: "QA Agent", label: "QA", agent: "Turing", endpoint: "qa" },
  { key: "cs", role: "CS Agent", label: "Craft", agent: "Craft", endpoint: "cs" },
];

function normalizeStageKey(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return "";
  if (/design|jobs|ui|ux|product/.test(text)) return "design";
  if (/code|linus|engineer|developer|implementation/.test(text)) return "code";
  if (/qa|turing|test|validation|verify/.test(text)) return "qa";
  if (/cs|craft|customer|success|email|delivery|feedback/.test(text)) return "cs";
  return agentStages.some((stage) => stage.key === text) ? text : "";
}

let state = null;
let activeTab = "ceo";
let selectedMissionId = null;
let activeConversationId = "conv_demo_001";
let selectedRunId = null;
let selectedAgentRunId = null;
let selectedWatchId = null;
let selectedCustomerStoreId = localStorage.getItem("selectedCustomerStoreId") || "douyin_orchid";
let activeCustomerServiceConversationId = localStorage.getItem("activeCustomerServiceConversationId") || "";
let expandedCustomerKnowledge = localStorage.getItem("expandedCustomerKnowledge") || "orders";
let customerStoreAiOverrides = (() => {
  try {
    return JSON.parse(localStorage.getItem("customerStoreAiOverrides") || "{}") || {};
  } catch {
    return {};
  }
})();
let customerServiceMessages = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("customerServiceMessages") || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
})();
let customerServiceSocket = null;
let customerServiceSocketRetry = null;
let customerServiceRealtimeRefreshTimer = null;
let customerServiceRealtimeRefreshInFlight = false;
let customerServiceRealtimePoller = null;
let customerServiceRealtimeStatus = "idle";
let customerServiceNotice = "";
let editingKnowledgeId = null;
let knowledgeScope = localStorage.getItem("knowledgeScope") || "all";
let knowledgeCategoryFilter = localStorage.getItem("knowledgeCategoryFilter") || "";
let editingEvalCaseId = null;
let busy = false;
let missionBlockerActionInFlight = "";
let missionExecution = null;
let deliveryNoticeMissionId = null;
let ceoDraftIsNew = sessionStorage.getItem("ceoDraftIsNew") === "true";
let sidebarCollapsed = localStorage.getItem("sidebarCollapsed") === "true";
let runtimeTick = Date.now();
let runtimeTicker = null;
let readmeModal = null;
let selectedOfficeAgentId = "";
let ceoWorkspaceView = ["panorama", "tasks"].includes(localStorage.getItem("ceoWorkspaceView"))
  ? localStorage.getItem("ceoWorkspaceView")
  : "organization";
let organizationEventSource = null;
let organizationEventRetryTimer = null;
let organizationEventRevision = "";
let organizationAvatarAtlasPromise = null;
let organizationAvatarAtlasSignature = "";
let manifestModal = null;
let capabilityReportModal = null;
let videoModal = null;
let pricingModal = null;
let pricingOrderPoller = null;
let liveStatePoller = null;
let liveStatePollInFlight = false;
let liveStatePollUntil = 0;
let liveStateLastSignature = "";
let liveStateLastError = "";
let authModal = null;
let accountSyncError = "";
let accountMenuOpen = false;
let logoutConfirmModal = null;
let accountLogoutInFlight = false;
let accountScopedStateReloadInFlight = false;
const accountLogoutOverrideKey = "accountLogoutOverride";
let startupAuthPromptDismissed = sessionStorage.getItem("startupAuthPromptDismissed") === "true";
let skillConfigModal = null;
let profileConfigModal = null;
let customerServiceChannelModal = null;
let customerServiceConnectionPollTimer = null;
let customerServiceStoreModal = null;
let customerServiceKnowledgeModal = null;
let watchSignalsModal = null;
let missionDetailModal = null;
let guideModal = false;
let ceoBlueprintPreview = null;
let ceoBlueprintError = "";
let ceoBlueprintCollapsed = localStorage.getItem("ceoBlueprintCollapsed") !== "false";
let ceoBlueprintModal = false;
let ceoPlanPreviewMission = null;
let ceoDeploymentResumePrompt = "";
let ceoDeploymentDecision = null;
let profileSection = localStorage.getItem("profileSection") || "overview";
let settingsSection = localStorage.getItem("settingsSection") || "general";
let startupPreferenceApplied = false;
let settingsSaveNotice = "";
let douyinReplyDraft = null;
let expandedMissionGroups = new Set();
let missionHistoryCollapsed = localStorage.getItem("missionHistoryCollapsed") !== "false";
let missionHistoryDrawerOpen = localStorage.getItem("missionHistoryDrawerOpen") === "true";
let ceoOpsDrawer = localStorage.getItem("ceoOpsDrawer") || "";
let ceoOpsDrawers = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("ceoOpsDrawers") || "[]");
    return Array.isArray(saved) ? saved.filter(Boolean).slice(-1) : [];
  } catch {
    return ceoOpsDrawer ? [ceoOpsDrawer] : [];
  }
})();
let ceoOpsMotion = "";
let ceoOpsEnteringDrawer = "";
let ceoOpsMotionTimer = null;
let ceoOpsMotionStartedAt = 0;
let ceoOpsSwitchTarget = "";
let ceoOpsSwitchTimer = null;
let ceoOpsCommandResetTimer = null;
let ceoOpsAutoTimer = null;
let ceoOpsAutoOpenedAt = 0;
let ceoOpsAutoPendingPhase = "";
let ceoOpsManualOverrideUntil = 0;
const ceoOpsAutoPhaseByMission = new Map();
let ceoStageMotionFrame = null;
let ceoStageMotionToken = 0;
let ceoCanvasMode = localStorage.getItem("ceoCanvasMode") === "true";
let pendingAttachments = [];
let uploadingAttachments = [];
let attachmentUploadError = "";
let pendingCeoCommand = null;
let queuedCeoCommand = null;
let queuedIntegrationCredentialReply = null;
let ceoDispatchRetry = null;
let ceoPlanningProgress = null;
let ceoPlanningProgressPollTimer = null;
let integrationWorkbenchPlacements = null;
let integrationWorkbenchNotice = null;
let integrationLastPlaced = null;
let integrationPendingResume = null;
let integrationCredentialProgress = null;
let integrationPlacementConflict = null;
let integrationDockQuery = localStorage.getItem("integrationDockQuery") || "";
let integrationDockCategory = localStorage.getItem("integrationDockCategory") || "recommended";
let skillMarketplaceOpen = false;
let skillMarketplaceFilter = localStorage.getItem("skillMarketplaceFilter") || "all";
let skillMarketplaceSelectedId = localStorage.getItem("skillMarketplaceSelectedId") || "";
let skillMarketplaceQuery = localStorage.getItem("skillMarketplaceQuery") || "";
let skillMarketplaceNotice = null;
let ceoAssistantMessage = localStorage.getItem("ceoAssistantMessage") || "";
let ceoAssistantDirectReply = localStorage.getItem("ceoAssistantDirectReply") || "";
let ceoPromptDraft = sessionStorage.getItem("ceoPromptDraft") || "";
let ceoInputContext = (() => {
  try {
    const saved = JSON.parse(sessionStorage.getItem("ceoInputContext") || "null");
    if (saved?.kind === "mission_clarification" && saved?.missionId) return saved;
  } catch {}
  return null;
})();
let ceoAssistantMobileExpanded = false;
let controlPlaneLastSyncedAt = 0;
let ceoAssistantPosition = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("ceoAssistantPosition") || "null");
    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) return saved;
  } catch {}
  return { left: Math.max(24, window.innerWidth - 360), top: Math.max(88, window.innerHeight - 240) };
})();
const maxAttachmentSizeBytes = 8 * 1024 * 1024;
const maxAttachmentCount = 3;
const attachmentUploadTimeoutMs = 30000;
const pageSize = 10;
const verticalWatchTemplates = [
  {
    title: "抖音商户经营异常监控",
    prompt: "每天早上 8 点监控我抖音后台的商户数据，重点看退款率异常、新增差评、线索未跟进、成交下降，最多给我 5 条，生成一屏清单。",
  },
  {
    title: "客户流失 / 未跟进监控",
    prompt: "每天下午 6 点帮我看客户流失和未跟进风险，从邮箱、CRM、工单和客户表里找异常，最多给我 5 条，并给出下一步动作。",
  },
  {
    title: "报价 / 订单 / 库存异常监控",
    prompt: "每天早上 9 点监控订单表、报价表和库存表，发现低毛利报价、异常订单、库存低于安全线时最多给我 5 条，发给负责人。",
  },
];
let runPages = {
  agent: 1,
  chat: 1,
  tickets: 1,
  knowledge: 1,
  eval: 1,
  deliveries: 1,
  inbox: 1,
  watch: 1,
};

const mojibakeTextFixes = [
  ["CEO 瀹搞儰缍旈崣?", "CEO 宸ヤ綔鍙?"],
  ["鏉╂劘顢戞潻鍊熼嚋", "杩愯杩借釜"],
  ["閻╂垶甯舵禒璇插", "鐩戞帶浠诲姟"],
  ["娴溿倓绮禍褏澧?", "浜や粯浜х墿"],
  ["閻儴鐦戞惔?", "鐭ヨ瘑搴?"],
  ["閺佺増宓佸┃?", "鏁版嵁婧?"],
  ["闂嗗棙鍨氭稉顓炵妇", "闆嗘垚涓績"],
  ["瑜版挸澧犵粚娲？", "褰撳墠绌洪棿"],
  ["閺傚洦銆傛稉顓炵妇", "鏂囨。涓績"],
  ["API & 闂嗗棙鍨?", "API & 闆嗘垚"],
  ["鐢喖濮稉顓炵妇", "甯姪涓績"],
  ["闁氨鐓?", "閫氱煡"],
  ["鐏炴洖绱戠€佃壈鍩?", "灞曞紑瀵艰埅"],
  ["閺€鎯版崳鐎佃壈鍩?", "鏀惰捣瀵艰埅"],
  ["閺€鎯版崳娓氀勭埉", "鏀惰捣渚ф爮"],
  ["鏉╂ɑ鐥呴張?Mission", "还没有 Mission"],
  ["娴犺濮?", "浠诲姟"],
  ["瀹搞儰缍旈崣", "宸ヤ綔鍙?"],
  ["鏉╂劘顢?", "杩愯"],
  ["鏉╁€熼嚋", "杩借釜"],
  ["閻╂垶甯?", "鐩戞帶"],
  ["娴溿倓绮?", "浜や粯"],
  ["娴溠呭⒖", "浜х墿"],
  ["閻儴鐦戞惔", "鐭ヨ瘑搴?"],
  ["閺佺増宓佸┃", "鏁版嵁婧?"],
  ["闂嗗棙鍨?", "闆嗘垚"],
  ["娑擃厼绺?", "涓績"],
  ["閺傚洦銆?", "鏂囨。"],
  ["鐢喖濮?", "甯姪"],
  ["瑜版挸澧?", "褰撳墠"],
  ["缁屾椽妫?", "绌洪棿"],
  ["鐎佃壈鍩?", "瀵艰埅"],
  ["娓氀勭埉", "渚ф爮"],
  ["鐏炴洖绱?", "灞曞紑"],
  ["閺€鎯版崳", "鏀惰捣"],
  ["閹舵牠鐓?", "鎶栭煶"],
  ["閸熷棙鍩?", "鍟嗘埛"],
  ["缂佸繗鎯€", "缁忚惀"],
  ["瀵倸鐖?", "寮傚父"],
  ["濮ｅ繐銇?", "姣忓ぉ"],
  ["閺冣晙绗?", "鏃╀笂"],
  ["鐎广垺鍩?", "瀹㈡埛"],
  ["濞戝牊浼?", "娑堟伅"],
  ["鐠囧棗鍩?", "璇嗗埆"],
  ["閹板繐娴?", "鎰忓浘"],
  ["妞嬪酣娅?", "椋庨櫓"],
  ["濡偓缁?", "妫€绱?"],
  ["閻㈢喐鍨?", "鐢熸垚"],
  ["閸ョ偛顦?", "鍥炲"],
  ["閼奉亜濮?", "鑷姩"],
  ["娴滃搫浼?", "浜哄伐"],
  ["妤犲本鏁?", "楠屾敹"],
  ["閸忔娊妫?", "鍏抽棴"],
  ["濮濓絽婀?", "姝ｅ湪"],
  ["鐠囪褰?", "璇诲彇"],
  ["婢惰精瑙?", "澶辫触"],
  ["濞撳懎宕?", "娓呭崟"],
  ["閸樼喎鐎?", "鍘熷瀷"],
  ["鐎圭偟骞?", "瀹炵幇"],
  ["閸欏秹顩?", "鍙嶉"],
  ["閸欐垿鈧?", "鍙戦€?"],
  ["闁板秶鐤?", "閰嶇疆"],
  ["瀵板懍姹夊", "寰呬汉宸?"],
  ["閸溿劏顕?", "鍜ㄨ"],
  ["鐎涙劖绁︾粙", "瀛愭祦绋?"],
  ["閼奉亜濮╅崠鏍芳", "鑷姩鍖栫巼"],
  ["瀵偓閺€鎯т紣閸?", "寮€鏀惧伐鍗?"],
  ["瀹告彃鐣幋", "宸插畬鎴?"],
  ["闁俺绻?", "閫氳繃"],
  ["鏉╂稖顢?", "杩涜"],
  ["閹垫挸绱?", "鎵撳紑"],
  ["妫板嫯顫?", "棰勮"],
  ["绾喛顓?", "纭"],
  ["缁涘绶?", "绛夊緟"],
  ["閺€鏈垫娴?", "鏀朵欢浜?"],
  ["闂勫嫪娆?", "闄勪欢"],
  ["娑撳﹣绱?", "涓婁紶"],
  ["鐠у嫭绨?", "璧勬簮"],
  ["閹笛嗩攽", "鎵ц"],
  ["鐠佲€冲灊", "璁″垝"],
  ["鐠虹喕绻?", "璺熻繘"],
  ["鐎电鐦?", "瀵硅瘽"],
  ["閸樺棗褰?", "鍘嗗彶"],
  ["CEO 宸ヤ綔鍙?", "CEO 工作台"],
  ["浜や粯浜х墿", "交付产物"],
  ["娴溿倓绮禍褏澧?", "交付产物"],
  ["鏁版嵁婧?", "数据源"],
  ["閺佺増宓佸┃?", "数据源"],
  ["闆嗘垚涓績", "集成中心"],
  ["闂嗚棙鍨氭稉顓炵妇", "集成中心"],
];

const mojibakeFinalTextFixes = [
  ["BYOK 妯’澧 KEY", "BYOK 模型 Key"],
  ["BYOK 妯'澧 KEY", "BYOK 模型 Key"],
  ["BYOK 妯�澧 KEY", "BYOK 模型 Key"],
  ["妯’澧", "模型"],
  ["妯'澧", "模型"],
  ["妯�澧", "模型"],
  ["滢文支妯“纷", "模型配置"],
  ["滢文支妯", "模型配置"],
  ["缃屾€", "配置"],
  ["滑集", "设置"],
  ["阁绵", "个人"],
  ["闾€绫虹牭烽", "个人资料"],
  ["璁捐", "设置"],
  ["杩愯杩借釜", "运行追踪"],
  ["鐩戞帶浠诲姟", "监控任务"],
  ["鏅鸿兘浠诲姟", "智能任务"],
  ["鏅鸿兘瀹㈡湇", "智能客服"],
  ["鐭ヨ瘑搴?", "知识库"],
  ["鏁版嵁婧?", "数据源"],
  ["浜や粯浜х墿", "交付产物"],
  ["闆嗘垚涓績", "集成中心"],
  ["鏂囨。涓績", "文档中心"],
  ["API & 闆嗘垚", "API & 集成"],
  ["甯姪涓績", "帮助中心"],
  ["褰撳墠绌洪棿", "当前空间"],
  ["鎶栭煶鍟嗘埛鍚庡彴鏁版嵁婧?", "抖音商户后台数据源"],
  ["Excel/CSV 涓氬姟琛ㄦ暟鎹簮", "Excel/CSV 业务表数据源"],
  ["浜嬩欢鎺ユ敹鏁版嵁婧?", "事件接收数据源"],
  ["鎶栭煶鍟嗘埛缁忚惀寮傚父鐩戞帶", "抖音商户经营异常监控"],
  ["瀹㈡埛娴佸け / 鏈窡杩涚洃鎺?", "客户流失 / 未跟进监控"],
  ["鎶ヤ环 / 璁㈠崟 / 搴撳瓨寮傚父鐩戞帶", "报价 / 订单 / 库存异常监控"],
  ["姣忓ぉ鏃╀笂", "每天早上"],
  ["姣忓ぉ涓嬪崍", "每天下午"],
  ["鎶栭煶鍚庡彴", "抖音后台"],
  ["鍟嗘埛鏁版嵁", "商户数据"],
  ["閫€娆剧巼寮傚父", "退款率异常"],
  ["鏂板宸瘎", "新增差评"],
  ["绾跨储鏈窡杩涒", "线索未跟进"],
  ["鎴愪氦涓嬮檷", "成交下降"],
  ["鏈€澶氱粰鎴?", "最多给我"],
  ["鐢熸垚涓€灞忔竻鍗?", "生成一屏清单"],
  ["鎺ユ敹瀹㈡埛娑堟伅", "接收客户消息"],
  ["璇嗗埆鎰忓浘鍜岄闄?", "识别意图和风险"],
  ["妫€绱紒涓氱煡璇嗗簱", "检索企业知识库"],
  ["鐢熸垚甯︿緷鎹殑鍥炲", "生成有依据的回复"],
  ["鑷姩鍥炲鎴栬浆浜哄伐", "自动回复或转人工"],
  ["澶嶇洏骞舵矇娣€鐭ヨ瘑", "复盘并沉淀知识"],
  ["涓婁竴椤?", "上一页"],
  ["涓嬩竴椤?", "下一页"],
  ["绗?", "第"],
  ["椤?", "页"],
  ["褰撳墠璺熻繘闇€姹?", "当前跟进需求"],
  ["鍘熷闇€姹?", "原始需求"],
  ["浜や粯鏂囨。", "交付文档"],
  ["浜や粯搴旂敤", "交付应用"],
  ["杩炴帴", "连接"],
  ["閰嶇疆", "配置"],
  ["寮€鍚?", "启用"],
  ["鍋滅敤", "停用"],
  ["鍏抽棴", "关闭"],
  ["鍙栨秷", "取消"],
  ["淇濆瓨閰嶇疆", "保存配置"],
  ["淇濆瓨骞惰繛鎺?", "保存并连接"],
  ["鏌ョ湅瀹樻柟璇存槑", "查看官方说明"],
  ["闄勪欢", "附件"],
  ["涓婁紶", "上传"],
  ["璧勬簮", "资源"],
  ["姝ｅ湪璇诲彇鏂囨。...", "正在读取文档..."],
  ["璇锋眰澶辫触", "请求失败"],
  ["鏂囦欢璇诲彇澶辫触", "文件读取失败"],
  ["闄勪欢涓婁紶澶辫触", "附件上传失败"],
  ["闄勪欢涓婁紶瓒呮椂锛岃纭鏂囦欢澶у皬鍚庨噸璇?", "附件上传超时，请确认文件大小后重试"],
  ["涓嬪崟鍜ㄨ", "下单咨询"],
  ["鍞悗闂", "售后问题"],
  ["鐗╂祦闂", "物流问题"],
  ["浜у搧鍜ㄨ", "产品咨询"],
  ["閫€娆鹃€€璐?", "退款退货"],
  ["浼樻儬娲诲姩", "优惠活动"],
  ["浠锋牸銆佸簱瀛樸€佽鏍笺€佷笅鍗曡矾寰勫拰鏀粯璇存槑銆?", "价格、库存、规格、下单路径和支付说明。"],
  ["鎹㈣揣銆佺淮淇€佽ˉ鍙戙€佸彂绁ㄥ拰鍞悗宸ュ崟澶勭悊瑙勫垯銆?", "换货、维修、补发、发票和售后工单处理规则。"],
  ["鍙戣揣鏃舵晥銆佽繍鍗曞彿銆佺鏀跺紓甯稿拰鐗╂祦鏀瑰潃銆?", "发货时效、运单号、签收异常和物流改址。"],
  ["鍟嗗搧鍙傛暟銆侀€傞厤鍦烘櫙銆佸瑁呭樊寮傚拰鎺ㄨ崘璇濇湳銆?", "商品参数、适配场景、套装差异和推荐话术。"],
  ["涓冨ぉ鏃犵悊鐢便€侀€€璐у湴鍧€銆侀€€娆炬椂鏁堝拰鍑瘉瑕佹眰銆?", "七天无理由、退货地址、退款时效和凭证要求。"],
  ["浼氬憳浠枫€佸ソ璇勮繑銆佹弧鍑忓拰澶嶈喘浼樻儬銆?", "会员价、好评返、满减和复购优惠。"],
  ["鐩爣", "目标"],
  ["棰勬湡浜у嚭", "预期产出"],
  ["浜у嚭", "产出"],
  ["鏌ョ湅璇︽儏", "查看详情"],
  ["浠诲姟璇︽儏", "任务详情"],
  ["CEO 鐞嗚В璇︽儏", "CEO 理解详情"],
  ["瀹屾暣 Mission Plan", "完整 Mission Plan"],
  ["浠诲姟鐘舵€?", "任务状态"],
  ["浠诲姟绫诲瀷", "任务类型"],
  ["宸ュ叿 / 澶囨敞", "工具 / 备注"],
  ["褰撳墠闇€姹?", "当前需求"],
  ["鑰佹澘鍙鍥炲", "老板可见回复"],
  ["瀹屾暣 JSON", "完整 JSON"],
  ["娲惧彂浠诲姟", "派发任务"],
  ["鎵ц璁″垝", "执行计划"],
  ["缁х画杈撳叆鎮ㄧ殑闇€姹?", "继续输入您的需求"],
  ["寮€濮嬫椂闂?", "开始时间"],
  ["棰勮瀹屾垚", "预计完成"],
  ["鐘舵€?", "状态"],
  ["鏌ョ湅鍏ㄩ儴浠诲姟", "查看全部任务"],
  ["娌℃湁 Worker 浠诲姟", "没有 Worker 任务"],
  ["鏈鍙兘鍙渶瑕?CEO 鍥炲銆?", "本次可能只需要 CEO 回复。"],
  ["鏆傛棤浜や粯鐗?", "暂无交付物"],
  ["Worker 瀹屾垚鍚庝細鍑虹幇鍦ㄨ繖閲屻€?", "Worker 完成后会出现在这里。"],
  ["鏆傛棤杩愯璁板綍", "暂无运行记录"],
  ["鎵ц浠诲姟鍚庝細鏄剧ず銆?", "执行任务后会显示。"],
  ["浠诲姟鍘嗗彶", "任务历史"],
  ["鏀惰捣浠诲姟鍘嗗彶", "收起任务历史"],
  ["灞曞紑浠诲姟鍘嗗彶", "展开任务历史"],
  ["鍏抽棴浠诲姟鍘嗗彶", "关闭任务历史"],
  ["鏆傛棤鍘嗗彶浠诲姟", "暂无历史任务"],
  ["CEO 娲惧彂浠诲姟鍚庝細鍑虹幇鍦ㄨ繖閲屻€?", "CEO 派发任务后会出现在这里。"],
  ["鎷栧姩 CEO 灏忓姪鎵?", "拖动 CEO 小助手"],
  ["鎴戞槸 lamboo 鐨?CEO Brain锛屽綋鍓嶆寜绯荤粺閰嶇疆鐨勬ā鍨嬬綉鍏宠繍琛屻€傛垜鐨勮亴璐ｆ槸鐞嗚В浣犵殑鐩爣銆佽鍙栦笂涓嬫枃鍜屽凡閰嶇疆鑳藉姏锛岀敓鎴?Mission Plan锛屽苟璋冨害鍥涗釜 Worker 鎵ц銆?", "我是 lamboo 的 CEO Brain，当前按系统配置的模型网关运行。我的职责是理解你的目标、读取上下文和已配置能力，生成 Mission Plan，并按任务需要动态组建跨部门项目团队。"],
  ["鏀惰捣渚ф爮", "收起侧栏"],
  ["灞曞紑瀵艰埅", "展开导航"],
  ["鏀惰捣瀵艰埅", "收起导航"],
  ["灞曞紑钃濆浘", "展开蓝图"],
  ["鏀惰捣钃濆浘", "收起蓝图"],
  ["钃濆浘", "蓝图"],
  ["CEO 鍏堢悊瑙ｇ洰鏍囥€佷笂涓嬫枃鍜岀己澶遍厤缃紝鍐嶆媶鎴愬憳宸ヤ换鍔°€?", "CEO 先理解目标、上下文和缺失配置，再拆成员工任务。"],
  ["鑷劧璇█鎸囦护锛堜笌 CEO 瀵硅瘽锛?", "自然语言指令（与 CEO 对话）"],
  ["寮曠敤璧勬簮", "引用资源"],
  ["涓婁紶鏂囦欢", "上传文件"],
  ["上传鏂囦欢", "上传文件"],
  ["鑰佹澘涓€灞忛闄╂竻鍗?(Top 5)", "老板一屏风险清单 (Top 5)"],
  ["鑰佹澘涓€灞忛闄╂竻鍗?", "老板一屏风险清单"],
  ["浼樺厛绾?/span>", "优先级"],
  ["椋庨櫓淇″彿", "风险信号"],
  ["褰卞搷瀹㈡埛 / 搴楅摵鎸囨爣鍙樺寲瓒嬪娍", "影响客户 / 店铺指标变化趋势"],
  ["褰卞搷瀹㈡埛 / 搴楅摵", "影响客户 / 店铺"],
  ["鎸囨爣鍙樺寲", "指标变化"],
  ["瓒嬪娍", "趋势"],
  ["棣栨鍙戠幇", "首次发现"],
  ["状态/span>", "状态"],
  ["鏆傛棤椋庨櫓淇″彿", "暂无风险信号"],
  ["鏆傛棤", "暂无"],
  ["鏈€杩戜竴娆℃壂鎻忔病鏈夊懡涓渶瑕佽€佹澘澶勭悊鐨勫紓甯搞€?/p>", "最近一次扫描没有命中需要老板处理的异常。"],
  ["鏁版嵁婧愬仴搴?/h3>", "数据源健康度"],
  ["宸茶鍙栭厤缃?", "已读取配置"],
  ["AI Orchestration 杩愯姒傝", "AI Orchestration 运行概览"],
  ["鏌ョ湅杩愯璇︽儏", "查看运行详情"],
  ["鎬濊€冧腑", "思考中"],
  ["智能客服绠＄悊", "智能客服管理"],
  ["AI 椹卞姩鐨勫叏娓犻亾瀹㈡湇锛?×24 灏忔椂鑷姩鍥炲锛屾彁鍗囧鎴蜂綋楠屻€?/p>", "AI 驱动的全渠道客服，7×24 小时自动回复，提升客户体验。"],
  ["鍦ㄧ嚎搴楅摵", "在线店铺"],
  ["杈冩槰鏃?", "较昨日 "],
  ["AI 鎵樼涓?/small>", "AI 托管中"],
  ["鎵樼鐜?", "托管率 "],
  ["浠婃棩浼氳瘽", "今日会话"],
  ["鑷姩瑙ｅ喅鐜?/small>", "自动解决率"],
  ["Shopify 绾у悗鍙?/em>", "Shopify 级后台"],
  ["搴楅摵鏍?/h2>", "店铺栏"],
  ["娣诲姞搴楅摵", "添加店铺"],
  ["鍦ㄧ嚎", "在线"],
  ["宸查厤缃?", "已配置"],
  ["绠＄悊", "管理"],
  ["浜哄伐鎺ョ", "人工接管"],
  ["AI 鑽夌", "AI 草稿"],
  ["AI 鑷姩", "AI 自动"],
  ["楂樼疆淇¤嚜鍔?", "高置信自动"],
  ["绂荤嚎", "离线"],
  ["闇€连接", "需连接"],
  ["鏇村搴楅摵锛?锛?", "更多店铺（6）"],
  ["更多店铺（6）/button>", "更多店铺（6）"],
  ["褰撳墠浼氳瘽锛?", "当前会话："],
  ["瀹炴椂宸茶繛鎺?", "实时已连接"],
  ["AI 鍙弬涓?", "AI 可参与"],
  ["杞汉宸ユ帴鍏?", "转人工接入"],
  ["瀹?/span>", "客"],
  ["瀹㈡埛涓嶉渶瑕佽繘鏂囦欢澶癸紝鎵€鏈夋湰鍦伴瑙堛€佸叕缃戝彂甯冭鍒掋€佸悗鍙板叆鍙ｉ兘鍦ㄨ繖閲屾煡鏀?/p>", "客户不需要进文件夹，所有本地预览、公网发布计划、后台入口都在这里查收。"],
  ["鍥惧舰浜や粯", "图形交付"],
  ["浜や粯娓呭崟", "交付清单"],
  ["CEO 鍥炲", "CEO 回复"],
  ["宸叉樉绀?", "已显示"],
  ["鐭ヨ瘑搴撴潯", "知识库条"],
  ["绗竴鐗堜娇鐢ㄧ畝鍗曞叧閿瘝妫€绱紝鍚庣画鍙浛鎹㈠悜閲忔暟鎹簱", "第一版使用简单关键词检索，后续可替换向量数据库"],
  ["鍏ㄩ儴鐭ヨ瘑", "全部知识"],
  ["智能客服知识库/button>", "智能客服知识库"],
  ["浜哄伐娌夋穩", "人工沉淀"],
  ["鍚敤", "启用"],
  ["缂栬緫", "编辑"],
  ["Python 实战班课程说?", "Python 实战班课程说明"],
  ["报名价格与优惠规?", "报名价格与优惠规则"],
  ["知识库未覆盖问?", "知识库未覆盖问题"],
  ["企业客户需要合同模?", "企业客户需要合同模板"],
  ["Python 实战班课程说？", "Python 实战班课程说明"],
  ["报名价格与优惠规？", "报名价格与优惠规则"],
  ["试听课预约流？", "试听课预约流程"],
  ["课程周8 周", "课程周期 8 周"],
  ["课1 次", "课 1 次"],
  ["开？", "开课"],
  ["退？", "退款"],
  ["尾款？", "尾款。"],
  ["处理？", "处理。"],
  ["灏嗗閮ㄨ兘鍔涙嫋鍏ユ帴鍙ｆЫ锛岃 CEO Agent 璋冪敤瀹冧滑瀹屾垚浠诲姟銆?/p>", "将外部能力拖入接口槽，让 CEO Agent 调用它们完成任务。"],
  ["鏍稿績连接", "核心连接"],
  ["寰呮巿鏉?/small>", "待授权"],
  ["杩愯状态/small>", "运行状态"],
  ["绋冲畾", "稳定"],
  ["鍏抽敭鑳藉姏宸插氨缁悗锛孋EO 鎵嶄細鍦?Mission Plan 涓皟鐢ㄥ畠浠€?/p>", "关键能力已就绪后，CEO 才会在 Mission Plan 中调用它们。"],
  ["鎶栭煶鍟嗘埛鍚庡彴", "抖音商户后台"],
  ["鏀粯缃戝叧", "支付网关"],
  ["浼佷笟数据源", "企业数据源"],
  ["閭鏀跺彂", "邮箱收发"],
  ["鍙敤鎻掍欢搴?/h3>", "可用插件库"],
  ["鎷栨嫿鎻掍欢鍒拌建閬撴彃妲借繘琛岃繛鎺?/p>", "拖拽插件到轨道插槽进行连接。"],
  ["鎻掍欢甯傚満", "插件市场"],
  ["鍏ㄩ儴绫诲瀷", "全部类型"],
  ["鎶栭煶绉佷俊鍥炲鍔╂墜", "抖音私信回复助手"],
  ["鏌ョ湅鎵弿缁撴灉涓庝俊鍙?/small>", "查看扫描结果与信号"],
  ["澶嶅埗缁欏憳宸ユ垨瀹㈡埛", "复制给员工或客户"],
  ["姣?\"1 day / 08:00", "每 1 day / 08:00"],
  ["姣?\"1 澶? / 08:00", "每 1 天 / 08:00"],
  ["姣?\"30 鍒嗛挓", "每 30 分钟"],
  ["璁㈠崟鏌ヨ", "订单查询"],
  ["鐗╂祦鏌ヨ", "物流查询"],
  ["鍞悗澶勭悊", "售后处理"],
  ["鎺ㄨ崘璇濇湳", "推荐话术"],
  ["知识库/strong>AI 鍥炲绛栫暐", "知识库 / AI 回复策略"],
  ["AI 鍥炲绛栫暐", "AI 回复策略"],
  ["瀛︿範知识库+ 澶фā鍨嬫帹鐞?= 鏅鸿兘鑷姩鍥炲", "学习知识库 + 大模型推理 = 智能自动回复"],
  ["鐭ヨ瘑搴撳涔?/strong>搴楅摵鐭ヨ瘑娌夋穩缁欑煡璇嗗簱", "知识库学习：店铺知识沉淀给知识库"],
  ["鐭ヨ瘑搴撳涔?", "知识库学习"],
  ["搴楅摵鐭ヨ瘑娌夋穩缁欑煡璇嗗簱", "店铺知识沉淀给知识库"],
  ["澶фā鍨嬫帹鐞?/strong>鐞嗚В鎰忓浘鐢熸垚鏈€浼樼瓟妗?/small>", "大模型推理：理解意图生成最优答案"],
  ["澶фā鍨嬫帹鐞?", "大模型推理"],
  ["鐞嗚В鎰忓浘鐢熸垚鏈€浼樼瓟妗?", "理解意图生成最优答案"],
  ["鐭ヨ瘑搴撳仴搴峰害", "知识库健康度"],
  ["浼樼 92 鍒?/strong>", "优秀 92 分"],
  ["鏈€杩戞洿鏂?/span>浠婂ぉ 09:32", "最近更新 今天 09:32"],
  ["鏈€杩戞洿鏂?", "最近更新"],
  ["浠婂ぉ 09:32", "今天 09:32"],
  ["鍘讳紭鍖栫煡璇嗗簱", "去优化知识库"],
  ["配置妫€鏌?", "配置检查"],
  ["鍏ㄩ儴姝ｅ父", "全部正常"],
  ["姝ｅ父", "正常"],
  ["鎵撳紑浠婃棩椋庨櫓鎶ュ憡", "打开今日风险报告"],
  ["鎵撳紑 PDF", "打开 PDF"],
  ["鎵撳紑 Markdown", "打开 Markdown"],
  ["鍙戦€", "发送"],
  ["鐭ヨ瘑瑕嗙洊鐜?", "知识覆盖率"],
  ["鐭ヨ瘑鍑嗙‘鐜?", "知识准确率"],
  ["绛夊緟楠屾敹", "等待验收"],
  ["鎵嬪姩褰曞叆", "手动录入"],
  ["浼佷笟娑堟伅鎺ㄩ€?", "企业消息推送"],
  ["鎵撳紑瑙嗛", "打开视频"],
  ["绛夊緟鐢熸垚", "等待生成"],
  ["閮ㄧ讲銆侀€氱煡銆佸彂閭欢浠ュ悗閮戒細鍐欏叆 toolRuns锛屾柟渚?CEO/CS Agent 缁х画璺熻繘銆?/p>", "部署、通知、发邮件以后都会写入 toolRuns，方便 CEO/CS Agent 继续跟进。"],
  ["缂哄皯配置鍙戝竷鏈嶅姟鍦板潃 / 鍙戝竷璐﹀彿 / 鍏綉鍩熷悕", "缺少配置发布服务地址 / 发布账号 / 公网域名"],
  ["鏂板鐭ヨ瘑", "新增知识"],
  ["鐢ㄧ湡瀹炲鎴烽棶棰樻寔缁ˉ鍏?FAQ銆佽鍒欏拰浜哄伐澶勭悊缁忛獙銆?", "用真实客户问题持续补充 FAQ、规则和人工处理经验。"],
  ["淇濆瓨鐭ヨ瘑鏉＄洰", "保存知识条目"],
  ["绛惧悕涓庢按鍗?", "签名与水印"],
  ["鎶栭煶灏忓簵", "抖音小店"],
  ["鍏板崥鏃楄埌搴?", "兰博旗舰店"],
  ["娣樺疂搴楅摵", "淘宝店铺"],
  ["鍏板崥鏁扮爜", "兰博数码"],
  ["浜笢搴楅摵", "京东店铺"],
  ["鍏板崥瀹樻柟搴?", "兰博官方店"],
  ["寰俊灏忓簵 / 浼佸井", "企业微信 / 微信客服"],
  ["寰俊灏忓簵", "微信小店"],
  ["Lamboo 鐢熸椿棣?", "Lamboo 生活馆"],
  ["鎷煎澶氬簵閾?", "拼多多店铺"],
  ["鍏板崥浼橀€?", "兰博优选"],
  ["蹇墜灏忓簵", "快手小店"],
  ["鍏板崥浼樺搧", "兰博优品"],
  ["鎶栭煶 / 鎶栧簵", "抖音 / 抖店"],
  ["娣樺疂 / 澶╃尗", "淘宝 / 天猫"],
  ["浜笢", "京东"],
  ["鎷煎澶?", "拼多多"],
  ["accessToken 鎴?Webhook 绛惧悕瀵嗛挜", "accessToken 或 Webhook 签名密钥"],
  ["corpId 鎴?appId", "corpId 或 appId"],
  ["鈱?/span>", "›"],
  ["鈫?/button>", "→"],
  ["鈱?/button>", "›"],
  ["脳", "×"],
];

function repairMojibakeText(value) {
  let text = String(value ?? "");
  const fixes = [...mojibakeTextFixes, ...mojibakeFinalTextFixes];
  for (let round = 0; round < 6; round += 1) {
    const before = text;
    for (const [broken, fixed] of fixes) {
      text = text.replaceAll(broken, fixed);
    }
    if (text === before) break;
  }
  return text
    .replace(/上一页\?\/button>/g, "上一页</button>")
    .replace(/下一页\?\/button>/g, "下一页</button>")
    .replace(/\?\/(h[1-6]|p|span|small|strong|em|label|div)>/g, "</$1>")
    .replace(/\?\/button>/g, "</button>")
    .replace(/<\\\/button>/g, "</button>");
}

function cleanDisplayText(value) {
  const text = repairMojibakeText(value).replace(/\uFFFD\?/g, "").replace(/\uFFFD/g, "");
  const questionCount = (text.match(/\?/g) || []).length;
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const alphaNumberCount = (text.match(/[A-Za-z0-9]/g) || []).length;
  if (/\?{4,}/.test(text) && questionCount > cjkCount + alphaNumberCount) {
    return "历史文本编码损坏，已隐藏";
  }
  return text;
}

function cleanInputDraft(value) {
  const text = cleanDisplayText(value).trim();
  if (!text) return "";
  if (/[\uE000-\uF8FF]|鍜|鎸|鐢|闇|锛|銆|鈥|鑰|瀹|妯|澶|濡|搴|淇|鏂|姣|鏍|璇|鐩|鈫|脳|\?\/button/.test(text)) {
    return "";
  }
  return text;
}

function setCeoPromptDraft(value = "") {
  const nextValue = String(value || "");
  if (looksLikeSensitiveCredentialText(nextValue)) {
    ceoPromptDraft = "";
    sessionStorage.removeItem("ceoPromptDraft");
    return;
  }
  ceoPromptDraft = nextValue;
  if (ceoPromptDraft) sessionStorage.setItem("ceoPromptDraft", ceoPromptDraft);
  else sessionStorage.removeItem("ceoPromptDraft");
}

function looksLikeSensitiveCredentialText(value = "") {
  const text = String(value || "").trim();
  if (!text) return false;
  if (/(?:^|[\s`'"：:])(?:vcp_|gh[pousr]_|sk-(?:proj-)?|xox[baprs]-|AKIA|AIza)[A-Za-z0-9._-]{12,}/i.test(text)) return true;
  const mission = typeof getCeoContextMission === "function" ? getCeoContextMission() : null;
  return Boolean(mission && missionCredentialReplyTarget(mission));
}

function setCeoInputContext(context = null) {
  ceoInputContext = context?.kind === "mission_clarification" && context?.missionId
    ? {
        kind: "mission_clarification",
        missionId: String(context.missionId),
        label: String(context.label || "补充信息"),
        description: String(context.description || ""),
        target: String(context.target || ""),
        missionTitle: String(context.missionTitle || ""),
        originalRequest: String(context.originalRequest || ""),
        createdAt: context.createdAt || new Date().toISOString(),
      }
    : null;
  if (ceoInputContext) sessionStorage.setItem("ceoInputContext", JSON.stringify(ceoInputContext));
  else sessionStorage.removeItem("ceoInputContext");
}

function createCeoPlanningProgressId() {
  if (globalThis.crypto?.randomUUID) return `ceo_${globalThis.crypto.randomUUID()}`;
  return `ceo_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function stopCeoPlanningProgress({ clear = true } = {}) {
  if (ceoPlanningProgressPollTimer) {
    window.clearTimeout(ceoPlanningProgressPollTimer);
    ceoPlanningProgressPollTimer = null;
  }
  if (clear) ceoPlanningProgress = null;
}

function startCeoPlanningProgress(progressId = "", { prompt = "", attachmentCount = 0 } = {}) {
  stopCeoPlanningProgress();
  const detail = attachmentCount
    ? `已收到指令和 ${attachmentCount} 个附件，正在建立本次规划上下文。`
    : "已收到指令，正在建立本次规划上下文。";
  ceoPlanningProgress = {
    id: progressId,
    status: "running",
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    prompt: String(prompt || ""),
    current: { stage: "received", label: "已接收需求", detail, status: "completed" },
    events: [{ stage: "received", label: "已接收需求", detail, status: "completed", at: new Date().toISOString() }],
  };
}

async function pollCeoPlanningProgress(progressId = "") {
  if (!progressId || pendingCeoCommand?.progressId !== progressId) return;
  try {
    const response = await fetch(`/api/ceo/command-progress/${encodeURIComponent(progressId)}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (response.ok) {
      const payload = await response.json();
      if (payload?.progress?.id === progressId) {
        ceoPlanningProgress = payload.progress;
        render({ preserveCeoScroll: true });
      }
    }
  } catch {
    // The command request remains authoritative. A missed progress poll must
    // never cancel or duplicate CEO planning.
  }
  if (pendingCeoCommand?.progressId === progressId && ceoPlanningProgress?.status === "running") {
    ceoPlanningProgressPollTimer = window.setTimeout(() => {
      void pollCeoPlanningProgress(progressId);
    }, 700);
  }
}

function getCeoInputContextForMission(missionId = "") {
  if (!ceoInputContext) return null;
  if (missionId && String(ceoInputContext.missionId) !== String(missionId)) return null;
  return ceoInputContext;
}

function getCeoConversationStorageKey() {
  const accountId = String(
    state?.accountControl?.account?.accountId
      || state?.accountControl?.account?.email
      || "guest",
  ).trim();
  return `ceoConversation:${accountId || "guest"}`;
}

function persistCeoConversationSelection() {
  try {
    localStorage.setItem(getCeoConversationStorageKey(), ceoDraftIsNew ? "__new__" : String(selectedMissionId || ""));
    sessionStorage.setItem("ceoDraftIsNew", String(ceoDraftIsNew));
  } catch {}
}

function setCeoDraftConversationMode(isNew, missionId = "") {
  ceoDraftIsNew = Boolean(isNew);
  selectedMissionId = ceoDraftIsNew ? null : (missionId || selectedMissionId || null);
  persistCeoConversationSelection();
}

function resetCeoConversationUi({ keepAssistantMessage = false } = {}) {
  stopCeoPlanningProgress();
  if (!keepAssistantMessage) resetCeoAssistantConversationMessage();
  setCeoInputContext(null);
  setCeoPromptDraft("");
  clearCeoAssistantDirectReply();
  pendingAttachments = [];
  uploadingAttachments = [];
  attachmentUploadError = "";
  pendingCeoCommand = null;
  queuedCeoCommand = null;
  ceoDispatchRetry = null;
  ceoBlueprintPreview = null;
  ceoBlueprintError = "";
  ceoPlanPreviewMission = null;
  ceoOpsDrawer = "";
  ceoOpsDrawers = [];
  missionHistoryDrawerOpen = false;
  localStorage.setItem("ceoOpsDrawer", "");
  localStorage.setItem("ceoOpsDrawers", "[]");
  localStorage.setItem("missionHistoryDrawerOpen", "false");
}

function buildContextualCeoPrompt(ownerPrompt = "", context = ceoInputContext) {
  const text = String(ownerPrompt || "").trim();
  if (!text || !context || context.kind !== "mission_clarification") return text;
  const subject = context.description || context.target || "当前任务等待老板补充的信息";
  const originalRequest = String(context.originalRequest || "").trim();
  return `【补充信息】\n${originalRequest ? `原 Mission 目标：${originalRequest}\n` : ""}针对当前 Mission 的待补充项：${subject}\n老板补充：${text}\n处理要求：把这些事实并入当前 Mission，重新检查剩余阻塞；信息齐全后继续原 Mission，不要创建新 Mission。`;
}

function repairRenderedHtml(html) {
  return repairMojibakeText(html);
}

function containsMojibakeText(value) {
  if (!value) return false;
  return /[\uFFFD]|锟|鐭|搴|鏉|鍏|閫|鍗|娆|褰|绱|瀹|湪|淇|湡|鍞|鍙|粯|嬬|杩|儴|忔/u.test(String(value));
}

function escapeHtml(value) {
  return cleanDisplayText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function selectIf(value, expected) {
  return String(value || "") === expected ? "selected" : "";
}

function checkedIf(value) {
  return value ? "checked" : "";
}

function watchSourceLabel(type = "") {
  if (type === "douyin") return "抖音商户后台数据源";
  if (type === "table") return "Excel/CSV 业务表数据源";
  if (type === "webhook") return "事件接收数据源";
  return "数据源";
}

function isOperationalDataSource(source = {}) {
  if (!source || source.status !== "connected") return false;
  if (source.type === "douyin") {
    if (source.mode === "official_api") return Boolean(source.accessToken);
    return Boolean(source.importedAt);
  }
  if (source.type === "table") return Boolean(source.importedAt || source.records?.length || source.signals?.length);
  if (source.type === "webhook") return Boolean(source.lastPayloadAt || source.records?.length || source.signals?.length);
  return true;
}

function paginateItems(items, page, size = pageSize) {
  const list = Array.isArray(items) ? items : [];
  const pageCount = Math.max(1, Math.ceil(list.length / size));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), pageCount);
  const start = (currentPage - 1) * size;
  return {
    items: list.slice(start, start + size),
    page: currentPage,
    pageCount,
    total: list.length,
    start: list.length ? start + 1 : 0,
    end: Math.min(start + size, list.length),
  };
}

function renderPagination(scope, pager) {
  if (!pager || pager.total <= pageSize) {
    return "";
  }
  return `
    <div class="pagination-bar">
      <button class="btn small" type="button" data-page-scope="${escapeHtml(scope)}" data-page-action="prev" ${pager.page <= 1 ? "disabled" : ""}>上一页</button>
      <span>${pager.start}-${pager.end} / ${pager.total} · 第 ${pager.page}/${pager.pageCount} 页</span>
      <button class="btn small" type="button" data-page-scope="${escapeHtml(scope)}" data-page-action="next" ${pager.page >= pager.pageCount ? "disabled" : ""}>下一页</button>
    </div>
  `;
}

function joinList(value) {
  return Array.isArray(value) ? value.join(" / ") : String(value || "");
}

function splitCsv(value) {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  return String(value || "")
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startRuntimeTicker() {
  runtimeTick = Date.now();
  if (runtimeTicker) return;
  runtimeTicker = setInterval(() => {
    runtimeTick = Date.now();
    // A clock tick must never rebuild the whole application. Rebuilding once
    // per second detached the Pixi canvas during pointer-up, caused a null
    // cursor target inside Pixi, and made the entire office visibly flash.
    document.querySelectorAll("[data-runtime-elapsed]").forEach((node) => {
      if (!missionExecution?.startedAt) return;
      node.textContent = formatDuration(runtimeTick - missionExecution.startedAt);
    });
  }, 1000);
}

function stopRuntimeTicker() {
  if (!runtimeTicker) return;
  clearInterval(runtimeTicker);
  runtimeTicker = null;
  runtimeTick = Date.now();
}

function setMissionExecution(nextExecution) {
  const previousExecution = missionExecution;
  missionExecution = nextExecution;
  if (missionExecution) {
    startRuntimeTicker();
    startLiveStatePolling({ reason: "mission_execution", durationMs: 10 * 60 * 1000 });
    syncCeoOpsAutoDrawer(getMissionById(missionExecution.missionId), { phase: "queue", renderNow: false });
  } else {
    stopRuntimeTicker();
    if (previousExecution?.missionId) {
      syncCeoOpsAutoDrawer(getMissionById(previousExecution.missionId), { renderNow: false });
    }
  }
}

function isCeoWorking() {
  return Boolean(busy || missionExecution);
}

function normalizeLiveStatus(value = "") {
  return String(value || "").trim().toLowerCase();
}

function liveRecordWasUpdatedRecently(record = {}, maxAgeMs = 15 * 60 * 1000) {
  const value = record.updatedAt || record.finishedAt || record.endedAt || record.startedAt || record.createdAt || "";
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && Date.now() - timestamp <= maxAgeMs;
}

function hasActiveLiveState(nextState = state) {
  if (!nextState) return false;
  if (nextState === state && (busy || missionExecution)) return true;
  const activeMissionStatuses = new Set(["planning", "ready", "executing", "verifying", "delivering", "queued", "running", "dispatched", "reviewing", "processing"]);
  const activeRunStatuses = new Set(["queued", "running", "processing", "pending"]);
  const recentMissions = (nextState.missions || []).slice(0, 8);
  if (recentMissions.some((mission) => liveRecordWasUpdatedRecently(mission)
    && activeMissionStatuses.has(normalizeLiveStatus(mission.lifecycle?.status || mission.status)))) return true;
  if (recentMissions.some((mission) => {
    if (!liveRecordWasUpdatedRecently(mission.capabilityAcquisition || mission)) return false;
    const capStatus = normalizeLiveStatus(mission.capabilityAcquisition?.status);
    return capStatus && !["completed", "ready", "blocked", "failed"].includes(capStatus);
  })) return true;
  if ((nextState.agentRuns || []).slice(0, 20).some((run) => liveRecordWasUpdatedRecently(run)
    && activeRunStatuses.has(normalizeLiveStatus(run.status)))) return true;
  if ((nextState.toolRuns || []).slice(0, 20).some((run) => liveRecordWasUpdatedRecently(run)
    && activeRunStatuses.has(normalizeLiveStatus(run.status)))) return true;
  return false;
}

function buildLiveStateSignature(nextState = state) {
  if (!nextState) return "";
  const compactMission = (mission) => ({
    id: mission.id || "",
    status: mission.status || "",
    lifecycleStatus: mission.lifecycle?.status || "",
    lifecycleEventId: mission.lifecycle?.lastEventId || "",
    updatedAt: mission.updatedAt || mission.completedAt || mission.createdAt || "",
    capabilityAcquisition: mission.capabilityAcquisition ? {
      status: mission.capabilityAcquisition.status,
      toolRunId: mission.capabilityAcquisition.toolRunId,
      missingCapabilities: mission.capabilityAcquisition.missingCapabilities,
      postGapStatus: mission.capabilityAcquisition.postGap?.status,
      resolutionReportId: mission.capabilityAcquisition.resolutionReport?.id,
      resolutionReportPath: mission.capabilityAcquisition.resolutionReportPath || mission.capabilityAcquisition.resolutionReport?.path,
      updatedAt: mission.capabilityAcquisition.updatedAt,
    } : null,
    workers: (mission.workers || []).map((worker) => ({
      role: worker.role || "",
      status: worker.status || "",
      updatedAt: worker.updatedAt || worker.endedAt || worker.startedAt || "",
    })),
    artifacts: agentStages.map((stage) => Boolean(mission[`${stage.key}Artifact`])),
  });
  const compactRun = (run) => ({
    id: run.id || "",
    missionId: run.missionId || run.input?.missionId || "",
    tool: run.tool || "",
    worker: run.worker || "",
    status: run.status || "",
    updatedAt: run.updatedAt || run.finishedAt || run.endedAt || run.startedAt || run.createdAt || "",
    error: run.error || run.output?.error || "",
  });
  return JSON.stringify({
    activeTab,
    selectedMissionId,
    missions: (nextState.missions || []).slice(0, 12).map(compactMission),
    agentRuns: (nextState.agentRuns || []).slice(0, 20).map(compactRun),
    toolRuns: (nextState.toolRuns || []).slice(0, 20).map(compactRun),
    deliveries: (nextState.deployments || []).slice(0, 8).map((item) => ({
      id: item.id || "",
      missionId: item.missionId || "",
      status: item.status || "",
      updatedAt: item.updatedAt || item.createdAt || "",
    })),
  });
}

function ensureStateSelections() {
  if (activeConversationId && !(state?.conversations || []).some((item) => item.id === activeConversationId)) activeConversationId = null;
  if (selectedRunId && !(state?.workflowRuns || []).some((item) => item.id === selectedRunId)) selectedRunId = null;
  if (selectedAgentRunId && !(state?.agentRuns || []).some((item) => item.id === selectedAgentRunId)) selectedAgentRunId = null;
  if (selectedMissionId && !(state?.missions || []).some((item) => item.id === selectedMissionId)) selectedMissionId = null;
  if (!activeConversationId && state?.conversations?.[0]) activeConversationId = state.conversations[0].id;
  if (!selectedRunId && state?.workflowRuns?.[0]) selectedRunId = state.workflowRuns[0].id;
  if (!selectedAgentRunId && state?.agentRuns?.[0]) selectedAgentRunId = state.agentRuns[0].id;
  if (!ceoDraftIsNew && !selectedMissionId) {
    let storedMissionId = "";
    try {
      storedMissionId = localStorage.getItem(getCeoConversationStorageKey()) || "";
    } catch {}
    if (storedMissionId === "__new__") {
      ceoDraftIsNew = true;
    } else {
      selectedMissionId = (state?.missions || []).find((item) => item.id === storedMissionId)?.id
        || state?.missions?.[0]?.id
        || null;
    }
  }
  persistCeoConversationSelection();
}

function syncCeoAssistantFromMission(mission = null) {
  // A draft conversation is intentionally detached from every persisted
  // Mission. Live-state polling must not rehydrate the floating assistant from
  // the most recent old Mission while the owner is composing a new one.
  if (ceoDraftIsNew && !mission) return false;
  const activeMission = mission || getMissionById(selectedMissionId) || state?.missions?.[0] || null;
  const message = getMissionVerifierCeoMessage(activeMission || {}) || getMissionFinalCeoMessage(activeMission || {});
  if (message && message !== ceoAssistantMessage) {
    setCeoAssistantMessage(message);
    return true;
  }
  return false;
}

function applyLiveStateSnapshot(nextState, { renderOnChange = true } = {}) {
  if (!nextState) return false;
  const previousEvalCases = state?.evalCases || [];
  const previousSignature = liveStateLastSignature || buildLiveStateSignature(state);
  state = {
    ...nextState,
    evalCases: nextState.evalCases || previousEvalCases,
  };
  ensureStateSelections();
  syncCeoOpsAutoDrawer(getCeoContextMission(), { renderNow: false });
  const assistantChanged = syncCeoAssistantFromMission();
  const nextSignature = buildLiveStateSignature(state);
  const changed = assistantChanged || nextSignature !== previousSignature;
  liveStateLastSignature = nextSignature;
  if (changed && renderOnChange) render();
  return changed;
}

function startLiveStatePolling({ reason = "activity", durationMs = 3 * 60 * 1000 } = {}) {
  liveStatePollUntil = Math.max(liveStatePollUntil || 0, Date.now() + durationMs);
  if (liveStatePoller) return;
  const delay = reason === "initial" ? 1500 : 900;
  liveStatePoller = setTimeout(pollLiveState, delay);
}

function stopLiveStatePolling() {
  if (liveStatePoller) clearTimeout(liveStatePoller);
  liveStatePoller = null;
  liveStatePollUntil = 0;
}

async function pollLiveState() {
  liveStatePoller = null;
  if (liveStatePollInFlight) {
    startLiveStatePolling({ reason: "in_flight", durationMs: 2000 });
    return;
  }
  const shouldPoll = Date.now() < liveStatePollUntil || hasActiveLiveState(state);
  if (!shouldPoll) {
    stopLiveStatePolling();
    return;
  }
  liveStatePollInFlight = true;
  try {
    const liveSnapshot = await api("/api/state/live");
    const previousSignature = liveStateLastSignature || buildLiveStateSignature(state);
    const liveSignature = buildLiveStateSignature(liveSnapshot);
    liveStateLastError = "";
    if (liveSignature !== previousSignature) {
      const nextState = await api("/api/state");
      applyLiveStateSnapshot(nextState);
    } else {
      liveStateLastSignature = liveSignature;
    }
  } catch (error) {
    liveStateLastError = error.message || "Live state refresh failed.";
  } finally {
    liveStatePollInFlight = false;
  }
  const stillActive = Date.now() < liveStatePollUntil || hasActiveLiveState(state);
  if (stillActive) {
    liveStatePoller = setTimeout(pollLiveState, hasActiveLiveState(state) ? 1500 : 3000);
  }
}

function captureScrollState() {
  const read = (selector) => document.querySelector(selector)?.scrollTop || 0;
  const scrollables = {};
  document.querySelectorAll("[data-scroll-key]").forEach((node) => {
    const key = node.dataset.scrollKey;
    if (key) scrollables[key] = node.scrollTop || 0;
  });
  const details = {};
  document.querySelectorAll("details[data-detail-id]").forEach((node) => {
    details[node.dataset.detailId] = node.open;
  });
  return {
    windowY: window.scrollY || document.documentElement.scrollTop || 0,
    mainContent: read(".main-content"),
    ceoMain: read(".ceo-main-column"),
    ceoInspector: read(".ceo-inspector"),
    activePanel: document.activeElement?.closest?.(".paged-rows, .mission-history-list, .runs-scroll")?.scrollTop || 0,
    scrollables,
    details,
  };
}

function restoreScrollState(scrollState, options = {}) {
  if (!scrollState) return;
  requestAnimationFrame(() => {
    const set = (selector, value) => {
      const node = document.querySelector(selector);
      if (node) node.scrollTop = value || 0;
    };
    const shouldRestoreScroll = activeTab !== "ceo" || Boolean(options.preserveCeoScroll);
    if (shouldRestoreScroll) {
      set(".main-content", scrollState.mainContent);
      set(".ceo-main-column", scrollState.ceoMain);
      set(".ceo-inspector", scrollState.ceoInspector);
      Object.entries(scrollState.scrollables || {}).forEach(([key, value]) => {
        const node = document.querySelector(`[data-scroll-key="${CSS.escape(key)}"]`);
        if (node) node.scrollTop = value || 0;
      });
    }
    Object.entries(scrollState.details || {}).forEach(([key, open]) => {
      const node = document.querySelector(`details[data-detail-id="${CSS.escape(key)}"]`);
      if (node) node.open = Boolean(open);
    });
    if (shouldRestoreScroll) window.scrollTo(0, scrollState.windowY || 0);
  });
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (!minutes) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function isMissionStageRunning(missionId, stageKey) {
  return Boolean(
    missionExecution
      && missionId
      && stageKey
      && missionExecution.missionId === missionId
      && missionExecution.runningKey === stageKey
  );
}

function getRunningElapsed(missionId, stageKey) {
  if (!isMissionStageRunning(missionId, stageKey) || !missionExecution.startedAt) {
    return "";
  }
  return formatDuration(runtimeTick - missionExecution.startedAt);
}

function truncateText(value, maxLength = 80) {
  const text = String(value || "").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}...`;
}

function getMissionArtifact(mission, key) {
  return mission?.[`${key}Artifact`] || null;
}

function getLatestFollowUp(mission) {
  return Array.isArray(mission?.followUps) && mission.followUps[0] ? mission.followUps[0] : null;
}

function getActiveMissionRequest(mission) {
  const followUp = getLatestFollowUp(mission);
  return followUp?.prompt || mission?.founderInput || mission?.goal || mission?.title || "";
}

function getActiveToolAction(mission) {
  const plan = getMissionPlan(mission);
  if (plan && Array.isArray(plan.deliverables)) return "none";
  return "none";
}

function getMissionPlan(mission = {}) {
  const followUp = getLatestFollowUp(mission);
  return followUp?.missionPlan || mission?.missionPlan || mission?.ceoDispatch?.missionPlan || mission?.ceoDispatch?.blueprint?.missionPlan || null;
}

function getMissionPlanDeliverables(mission = {}) {
  const plan = getMissionPlan(mission);
  return Array.isArray(plan?.deliverables) ? plan.deliverables : [];
}

function missionHasVerifiedCompletion(mission = {}) {
  const status = String(mission.lifecycle?.status || mission.status || "").trim().toLowerCase();
  const execution = mission.workPackageExecution || {};
  const manifestVerification = mission.deliverableManifest?.verification || {};
  return /^(?:auto_)?completed$|^done$|^accepted$/.test(status)
    && String(execution.status || "").toLowerCase() === "completed"
    && execution.completionEvidenceVerified === true
    && manifestVerification.passed === true;
}

function normalizeMissionPlanDeliverableTypeUi(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function missionPlanDeliverableFamilyFromTypeUi(type = "") {
  const key = normalizeMissionPlanDeliverableTypeUi(type);
  if (/watch|monitor|recurring/.test(key)) return "watch";
  if (/pdf|document|docx|doc|watermark|approval/.test(key)) return "document";
  if (/app|mini_app|web_app|website|site|tool|dashboard|console|form|survey/.test(key)) return "app";
  if (/video|mp4|webm|product_video|promo/.test(key)) return "video";
  if (/graphic|graphics|icon|svg|png|illustration|logo|cartoon|image_asset/.test(key)) return "graphic";
  if (/file|spreadsheet|sheet|csv|image|slide|ppt|presentation|script|json|markdown|readme|archive|zip|package/.test(key)) return "file";
  if (/owner_reply|reply|answer|message/.test(key)) return "owner_reply";
  return key || "worker_artifacts";
}

function documentOutputFormatsFromTextUi(value = "") {
  const text = String(value || "").toLowerCase();
  const formats = [];
  if (/(^|[^a-z])md([^a-z]|$)|markdown|\.md|md\s*file|md鏂囦欢|markdown鏂囦欢|markdown\s*file/.test(text)) formats.push("markdown");
  const hasPdfToken = /(^|[^a-z])pdf([^a-z]|$)|\.pdf/.test(text);
  const hasPdfOutputContext = /((deliver|delivery|generate|produce|output|create|export|send|email|attach|attachment|render|write)[^.\n]{0,50}pdf|as\s+(a\s+)?pdf|pdf\s+(deliverable|output|attachment)|鐢熸垚[^銆俓n]{0,30}pdf|浜や粯[^銆俓n]{0,30}pdf|杈撳嚭[^銆俓n]{0,30}pdf|鍙戦€乕^銆俓n]{0,30}pdf|pdf[^銆俓n]{0,20}(闄勪欢|浜や粯|杈撳嚭))/i.test(text);
  if (hasPdfToken && hasPdfOutputContext) formats.push("pdf");
  return formats;
}

function expectedDocumentFormatsUi(mission = {}, document = {}) {
  const fromDocument = Array.isArray(document.expectedFormats) ? document.expectedFormats : [];
  if (fromDocument.length) return [...new Set(fromDocument.map((item) => String(item || "").toLowerCase()).filter(Boolean))];
  const plan = getMissionPlan(mission) || {};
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
  const explicit = [...new Set(values.flatMap(documentOutputFormatsFromTextUi))];
  if (explicit.length) return explicit;
  if (document.documentKind === "document_intelligence") return ["markdown"];
  if (document.sourceAttachmentId || document.pdfPath || document.pdfFileName) return ["pdf"];
  return [];
}

function chooseDocumentPrimaryFormatUi(mission = {}, document = {}, links = {}) {
  const expected = expectedDocumentFormatsUi(mission, document);
  const preferred = String(document.primaryFormat || "").toLowerCase();
  if (preferred === "markdown" && links.markdownHref) return "markdown";
  if (preferred === "pdf" && links.pdfHref) return "pdf";
  if (expected.includes("markdown") && links.markdownHref) return "markdown";
  if (expected.includes("pdf") && links.pdfHref) return "pdf";
  if (links.markdownHref && !links.pdfHref) return "markdown";
  if (links.pdfHref) return "pdf";
  if (links.markdownHref) return "markdown";
  return "";
}

function getPrimaryDeliverableByFamily(mission = {}, families = []) {
  const wanted = new Set((Array.isArray(families) ? families : [families]).filter(Boolean));
  if (!wanted.size) return getMissionPlanDeliverables(mission)[0] || null;
  return getMissionPlanDeliverables(mission)
    .find((item) => wanted.has(missionPlanDeliverableFamilyFromTypeUi(item.type))) || null;
}

function getAppDeliverableLabel(mission = {}) {
  const deliverable = getPrimaryDeliverableByFamily(mission, "app");
  return truncateText(deliverable?.title || deliverable?.ownerVisibleResult || "搴旂敤/宸ュ叿", 24);
}

function getMissionPlanTasks(mission = {}) {
  const plan = getMissionPlan(mission);
  return Array.isArray(plan?.tasks) ? plan.tasks : [];
}

function stageKeysFromMissionPlan(plan = {}) {
  return [...new Set(
    (Array.isArray(plan?.tasks) ? plan.tasks : [])
      .map((task) => normalizeStageKey(task.stageKey || task.worker || task.agent))
      .filter(Boolean),
  )];
}

function missionPlanHasExecutableWork(plan = {}) {
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
  const workPackages = Array.isArray(plan?.workPackageGraph?.nodes) ? plan.workPackageGraph.nodes : [];
  return plan?.requiresUserInput !== true && (workPackages.length > 0 || tasks.length > 0);
}

function getLatestFollowUpStageKeys(mission = {}) {
  const followUp = getLatestFollowUp(mission);
  const planStages = stageKeysFromMissionPlan(followUp?.missionPlan);
  if (planStages.length) return planStages;
  if (followUp?.missionPlan && Array.isArray(followUp.missionPlan.tasks)) return [];
  return [];
}

function getMissionPlanIssues(mission = {}) {
  const plan = getMissionPlan(mission);
  return Array.isArray(plan?.verification?.issues) ? plan.verification.issues : [];
}

function missionConfigBlockerDetail(config = "") {
  const key = String(config || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const map = {
    douyin_data_source: { target: "douyin", description: "需要连接抖音店铺或抖店数据源。" },
    table_data_source: { target: "data_source_connector", description: "需要上传或连接本任务使用的 Excel / CSV 业务表。" },
    webhook_data_source: { target: "data_source_connector", description: "需要连接本任务使用的业务系统实时数据。" },
    email_config: { target: "email", description: "需要连接本工作区的发件邮箱。" },
    wecom_group_delivery: { target: "notifications", description: "需要连接本工作区的企业微信群机器人。" },
    google_workspace: { target: "google_workspace", description: "需要授权当前工作区的 Google Workspace 账号。" },
    vercel_runtime: { target: "vercel_runtime", description: "需要连接当前工作区的 Vercel 发布账号。" },
    netlify_runtime: { target: "netlify_runtime", description: "需要连接当前工作区的 Netlify 发布账号。" },
    cloudflare_runtime: { target: "cloudflare_runtime", description: "需要授权当前工作区的 Cloudflare Runtime。" },
    courier_notifications: { target: "courier_notifications", description: "需要连接当前工作区的通知服务。" },
  };
  if (["public_deployment", "deployment_target_selection"].includes(key)) {
    return {
      id: `config:${key}`,
      type: "needs_connector",
      title: key === "deployment_target_selection" ? "需要选择发布方式" : "需要配置发布服务",
      description: key === "deployment_target_selection"
        ? "请选择公司服务器、Vercel、Netlify 或 Cloudflare，再继续发布。"
        : "需要完成本任务所选发布服务的连接配置。",
      actionKind: "open_profile",
      actionTarget: "deployment",
      buttonLabel: key === "deployment_target_selection" ? "选择发布方式" : "配置发布服务",
    };
  }
  const matched = map[key];
  if (matched) {
    return {
      id: `config:${key}`,
      type: "needs_connector",
      title: "需要连接指定能力",
      description: matched.description,
      actionKind: "open_connector",
      actionTarget: matched.target,
      buttonLabel: "连接这个能力",
    };
  }
  const exactSkill = (state?.skillCapabilities || []).find((item) => item.id === key);
  if (exactSkill) {
    return {
      id: `config:${key}`,
      type: "needs_connector",
      title: `需要连接 ${exactSkill.name || key}`,
      description: `本任务依赖 ${exactSkill.name || key}，请为当前账号和工作区完成授权。`,
      actionKind: "open_connector",
      actionTarget: key,
      buttonLabel: "连接这个能力",
    };
  }
  const marketplaceEntry = marketplaceEntryForTarget(key || config);
  if (marketplaceEntry) {
    const catalogOnly = marketplaceEntry.status === "discoverable" || marketplaceEntry.realStatus === "not_available";
    const needsInstall = marketplaceEntry.installable === true && marketplaceEntry.installed === false;
    return {
      id: `plugin:${marketplaceEntry.id}`,
      type: catalogOnly ? "needs_capability" : needsInstall ? "needs_plugin" : "needs_connector",
      title: catalogOnly ? `${marketplaceEntry.name} 尚未接入` : needsInstall ? `需要安装 ${marketplaceEntry.name}` : `需要连接 ${marketplaceEntry.name}`,
      description: catalogOnly
        ? `${marketplaceEntry.name} 目前只是目录条目，没有已验证的安装包或 Runtime Adapter。系统应改用已验证替代能力，或进入能力获取流程。`
        : needsInstall
          ? `${marketplaceEntry.name} 已有真实安装源，安装并验证后即可继续配置。`
          : `${marketplaceEntry.name} 已安装，但还没有完成企业账号连接。`,
      actionKind: "open_marketplace",
      actionTarget: marketplaceEntry.id,
      buttonLabel: catalogOnly ? "查看可用方案" : needsInstall ? "打开插件市场" : "打开并连接",
    };
  }
  return {
    id: `config:${key || "unknown"}`,
    type: "needs_connector",
    title: "需要补充一项连接配置",
    description: String(config || "当前任务依赖的连接尚未配置。"),
    actionKind: "open_marketplace",
    actionTarget: key,
    buttonLabel: "在插件市场查找",
  };
}

function missionVerifierIssueBlockerDetail(issue = {}) {
  const code = String(issue.code || "").trim().toUpperCase();
  const raw = `${issue.target || ""} ${issue.message || ""}`.trim();
  const description = localizeMissionVerifierIssue(issue);
  if (/DEPLOYMENT_TARGET_SELECTION/.test(code)) return missionConfigBlockerDetail("deployment_target_selection");
  if (/DEPLOYMENT_PROVIDER_CONFIG_REQUIRED/.test(code)) {
    const provider = ["vercel_runtime", "netlify_runtime", "cloudflare_runtime", "company_server"]
      .find((item) => raw.toLowerCase().includes(item));
    return missionConfigBlockerDetail(provider || issue.target || "public_deployment");
  }
  if (/DEPLOYMENT|PUBLIC|DOMAIN|HOST/.test(code)) return missionConfigBlockerDetail("public_deployment");
  if (/DOUYIN.*SOURCE|DOUYIN_SOURCE/.test(code)) return missionConfigBlockerDetail("douyin_data_source");
  if (/TABLE.*SOURCE|TABLE_SOURCE/.test(code)) return missionConfigBlockerDetail("table_data_source");
  if (/WEBHOOK.*SOURCE|WEBHOOK_SOURCE/.test(code)) return missionConfigBlockerDetail("webhook_data_source");
  if (/EMAIL_CONFIG|SMTP_CONFIG/.test(code)) return missionConfigBlockerDetail("email_config");
  if (/WECOM.*CONNECTOR|WECOM_GROUP/.test(code)) return missionConfigBlockerDetail("wecom_group_delivery");
  if (/MARKETPLACE_PLUGIN_(?:INSTALL|CONNECTION)_REQUIRED|MARKETPLACE_PLUGIN_NOT_AVAILABLE/.test(code)) {
    return missionConfigBlockerDetail(issue.target || raw);
  }
  if (code === "SKILL_CAPABILITY_NOT_READY") {
    const skill = (state.skillCapabilities || []).find((item) => raw.toLowerCase().includes(String(item.id || "").toLowerCase()));
    return missionConfigBlockerDetail(skill?.id || issue.target || raw);
  }
  if (/^(?:BUSINESS_ACTION|TOOL_EXECUTION|AGENTTEAMS|LAMBOO_MCP|DANGEROUS_PERMISSION|SKILL_INSTALL|SKILL_REAL_INSTALL)_APPROVAL_REQUIRED$/.test(code)) {
    return {
      id: `issue:${code}:${issue.target || "approval"}`,
      type: "needs_approval",
      title: "需要审批确认",
      description,
      actionKind: "open_approval",
      actionTarget: issue.target || "",
      buttonLabel: "查看审批",
    };
  }
  if (code === "PERMISSION_CAPABILITY_NOT_READY" || /AUTHORIZATION_REQUIRED|AUTHENTICATION_REQUIRED/.test(code)) {
    return missionConfigBlockerDetail(issue.target || "better_auth_identity");
  }
  if (code === "PERMISSION_NOT_GRANTED") {
    return {
      id: `issue:${code}:${issue.target || "permissions"}`,
      type: "needs_approval",
      title: "需要确认本次操作权限",
      description,
      actionKind: "open_approval",
      actionTarget: issue.target || "",
      buttonLabel: "允许 / 拒绝",
    };
  }
  if (/TWO_FACTOR_REQUIRED|TWO_FACTOR_ENROLLMENT_REQUIRED|2FA_REQUIRED/.test(code)) {
    return {
      id: `issue:${code}:${issue.target || "permissions"}`,
      type: "needs_access",
      title: code.includes("TWO_FACTOR") || code.includes("2FA") ? "需要完成安全验证" : "当前账号权限不足",
      description,
      actionKind: "open_settings",
      actionTarget: "permissions",
      buttonLabel: "查看权限设置",
    };
  }
  if (/MISSING_REQUIRED_INFORMATION|MISSING_RECIPIENT|INPUT|INFORMATION/.test(code)) {
    return {
      id: `issue:${code}:${issue.target || "input"}`,
      type: "needs_input",
      title: "需要老板补充信息",
      description,
      actionKind: "focus_input",
      actionTarget: raw || description,
      buttonLabel: "补充信息",
    };
  }
  return {
    id: `issue:${code || "plan"}:${issue.target || "plan"}`,
    type: "plan_invalid",
    title: "计划需要调整",
    description,
    actionKind: "review_plan",
    actionTarget: issue.target || "",
    buttonLabel: "查看计划",
  };
}

function getMissionPlanBlockerDetails(mission = {}) {
  // A verified terminal result is authoritative. Planning-time blockers remain
  // in the audit trail, but must not leak back into the owner's current state.
  if (missionHasVerifiedCompletion(mission)) return [];
  const plan = getMissionPlan(mission);
  const dispatch = mission.agentTeamsExecution?.dispatch || {};
  const details = [];
  if (String(dispatch.status || "").toLowerCase() === "blocked") {
    const tooLarge = Number(dispatch.httpStatus || dispatch.details?.httpStatus || 0) === 413
      || /413|too.large|payload|event.*large/i.test(`${dispatch.code || ""} ${dispatch.message || ""}`);
    details.push({
      id: `runtime:${dispatch.code || (tooLarge ? "413" : "dispatch")}`,
      type: "runtime_error",
      title: tooLarge ? "协作任务包下发失败" : "多 Agent 运行时未接受任务",
      description: tooLarge
        ? "团队已经建立，但任务合同超过单条消息限制；可以直接按安全分块重新下发，不需要重新规划。"
        : `运行时错误：${dispatch.message || dispatch.code || "任务未被接受"}`,
      actionKind: "retry_dispatch",
      actionTarget: "",
      buttonLabel: "重试下发",
    });
  }
  if (String(mission.status || "").toLowerCase() === "blocked" && !details.length) {
    const failedSkill = (mission.skillExecutions || []).find((run) => String(run.status || "").toLowerCase() === "blocked");
    if (failedSkill) {
      const isConfig = /config|credential|authorization|token|secret/i.test(`${failedSkill.errorCode || ""} ${failedSkill.summary || ""}`);
      details.push(isConfig
        ? missionConfigBlockerDetail(failedSkill.skillId || failedSkill.capabilityId || failedSkill.tool || "")
        : {
          id: `runtime:${failedSkill.id || failedSkill.errorCode || "skill"}`,
          type: "runtime_error",
          title: "能力执行失败",
          description: failedSkill.summary || failedSkill.errorCode || "任务执行被能力运行时阻塞。",
          actionKind: "review_plan",
          actionTarget: "",
          buttonLabel: "查看详情",
        });
    }
  }
  (Array.isArray(plan?.blockingConfig) ? plan.blockingConfig : []).forEach((config) => details.push(missionConfigBlockerDetail(config)));
  if (plan?.requiresUserInput === true) {
    (Array.isArray(plan?.missingInformation) ? plan.missingInformation : []).forEach((item, index) => details.push({
      id: `input:${index}:${String(item || "").slice(0, 24)}`,
      type: "needs_input",
      title: "需要老板补充信息",
      description: String(item || "").trim(),
      actionKind: "focus_input",
      actionTarget: String(item || "").trim(),
      buttonLabel: "补充信息",
    }));
  }
  getMissionPlanIssues(mission)
    .filter((issue) => ["blocking", "replan"].includes(String(issue.severity || "").toLowerCase()))
    .forEach((issue) => details.push(missionVerifierIssueBlockerDetail(issue)));
  getCapabilityAcquisitionBlockers(mission).forEach((item, index) => details.push({
    id: `capability:${index}:${String(item || "").slice(0, 24)}`,
    type: "plan_invalid",
    title: "能力尚未就绪",
    description: String(item || ""),
    actionKind: "review_plan",
    actionTarget: "",
    buttonLabel: "查看能力状态",
  }));
  const seen = new Set();
  return details.filter((detail) => {
    // The verifier may emit the same finding for several work packages. The
    // owner sees one actionable problem, not an internal issue per task.
    const key = `${detail.type}|${detail.actionKind}|${detail.description}`;
    if (!detail.description || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getMissionPlanBlockers(mission = {}) {
  return getMissionPlanBlockerDetails(mission).map((detail) => detail.description);
}

function getMissionVerifierStatusLabel(mission = {}) {
  const primary = getMissionPlanBlockerDetails(mission)[0];
  if (!primary) return "校验通过";
  const labels = {
    runtime_error: "下发失败",
    needs_connector: "等待连接",
    needs_input: "等待补充信息",
    needs_approval: "等待审批",
    needs_access: "权限不足",
    plan_invalid: "需要调整计划",
  };
  return labels[primary.type] || "需要处理";
}

function uniqueStrings(values = []) {
  return [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
}

function findCapabilityAcquisitionRun(mission = {}) {
  const toolRunId = mission.capabilityAcquisition?.toolRunId;
  const runs = state?.toolRuns || [];
  if (toolRunId) {
    const exact = runs.find((run) => run.id === toolRunId);
    if (exact) return exact;
  }
  const plan = getMissionPlan(mission) || {};
  const planId = plan.id || plan.missionId || "";
  const missing = new Set((mission.capabilityAcquisition?.missingCapabilities || []).map((item) => String(item || "").trim()));
  return runs.find((run) => {
    if (run.tool !== "skill_runtime:capability_acquisition_lifecycle") return false;
    if (mission.id && (run.missionId === mission.id || run.input?.missionId === mission.id)) return true;
    if (planId && run.input?.relationToPrevious === planId) return true;
    const runMissing = Array.isArray(run.input?.missingCapabilities) ? run.input.missingCapabilities : [];
    return runMissing.some((item) => missing.has(String(item || "").trim()));
  }) || null;
}

function getCapabilityAcquisitionSummary(mission = {}) {
  const meta = mission.capabilityAcquisition || null;
  const run = findCapabilityAcquisitionRun(mission);
  const output = run?.output || {};
  if (!meta && !run) return null;
  const acquisition = output.acquisition || {};
  const sourceResolution = output.sourceResolution || {};
  const postGap = meta?.postGap || output.postGap || {};
  const resolutionReport = meta?.resolutionReport || output.resolutionReport || null;
  const missingCapabilities = uniqueStrings([
    ...(meta?.missingCapabilities || []),
    ...(run?.input?.missingCapabilities || []),
    ...(output.gap?.missing || []),
    ...(resolutionReport?.acquisitionPlan?.missingCapabilities || []),
  ]);
  const installed = [
    ...(Array.isArray(acquisition.installed) ? acquisition.installed : []),
    ...(Array.isArray(resolutionReport?.installed) ? resolutionReport.installed : []),
    ...(Array.isArray(resolutionReport?.acquisition?.installed) ? resolutionReport.acquisition.installed : []),
  ];
  const blocked = [
    ...(Array.isArray(acquisition.blocked) ? acquisition.blocked : []),
    ...(Array.isArray(postGap.blocked) ? postGap.blocked : []),
    ...(Array.isArray(resolutionReport?.blocked) ? resolutionReport.blocked : []),
    ...(Array.isArray(resolutionReport?.acquisition?.blocked) ? resolutionReport.acquisition.blocked : []),
  ];
  const postMissing = uniqueStrings(postGap.missing || []);
  const status = meta?.status || output.status || run?.status || (postGap.status === "ready" ? "completed" : missingCapabilities.length ? "running" : "");
  const isCompleted = status === "completed" || postGap.status === "ready";
  const isBlocked = status === "blocked" || run?.status === "blocked" || blocked.length > 0 || postMissing.length > 0;
  return {
    status: isBlocked ? "blocked" : isCompleted ? "completed" : status || "running",
    missingCapabilities,
    installed,
    blocked,
    postMissing,
    sourceResolutions: [
      ...(Array.isArray(sourceResolution.resolutions) ? sourceResolution.resolutions : []),
      ...(Array.isArray(resolutionReport?.sourceResolution?.resolutions) ? resolutionReport.sourceResolution.resolutions : []),
    ],
    resolutionReport,
    resolutionReportPath: meta?.resolutionReportPath || output.resolutionReportPath || resolutionReport?.path || "",
    toolRun: run,
    updatedAt: meta?.updatedAt || run?.updatedAt || run?.finishedAt || run?.createdAt || "",
    ready: isCompleted && !isBlocked,
  };
}

function getCapabilityAcquisitionBlockers(mission = {}) {
  const summary = getCapabilityAcquisitionSummary(mission);
  if (!summary || summary.status === "completed") return [];
  return [
    ...summary.postMissing.map((item) => `缺少能力：${item}`),
    ...summary.blocked.map((item) => item.reason || item.code || item.requested || item.skillId || item.capability || "能力补齐被阻塞"),
  ];
}

function missionPlanHasDeliverableType(mission = {}, pattern) {
  const regex = pattern instanceof RegExp ? pattern : new RegExp(String(pattern), "i");
  return getMissionPlanDeliverables(mission).some((item) => regex.test(String(item.type || "")));
}

function missionPlanHasDeliverableFamilyUi(mission = {}, families = []) {
  return Boolean(getPrimaryDeliverableByFamily(mission, families));
}

const missionPlanDeliverableUiHandlers = [
  {
    id: "watch",
    kind: "watch",
    title: "监控任务",
    families: ["watch"],
    action: buildWatchDeliverableAction,
    supplemental: (mission) => renderWatchMissionArtifactBoard(mission),
  },
  {
    id: "document",
    kind: "document",
    title: "交付文档",
    families: ["document"],
    action: buildDocumentDeliverableAction,
    supplemental: (mission) => renderDocumentDeliveryPanel(mission),
  },
  {
    id: "app",
    kind: "app",
    title: "交付应用",
    families: ["app"],
    action: buildAppDeliverableAction,
    supplemental: (mission) => renderDeliveryLaunchPanel(mission),
  },
  {
    id: "video",
    kind: "video",
    title: "Video",
    families: ["video"],
    action: buildVideoDeliverableAction,
    supplemental: (mission) => renderVideoDeliveryPanel(mission),
  },
  {
    id: "graphic",
    kind: "graphic",
    title: "图形交付",
    families: ["graphic"],
    action: buildGraphicDeliverableAction,
    supplemental: (mission) => renderGraphicDeliveryPanel(mission),
  },
  {
    id: "owner_reply",
    kind: "owner_reply",
    title: "CEO 回复",
    families: ["owner_reply"],
    action: buildOwnerReplyDeliverableAction,
    supplemental: () => "",
  },
  {
    id: "worker_artifacts",
    kind: "worker_artifacts",
    title: "Worker 产物",
    families: ["file", "worker_artifacts"],
    action: buildGenericDeliverableAction,
    supplemental: () => "",
  },
];

function getDeliverableUiHandler(deliverable = {}) {
  const family = missionPlanDeliverableFamilyFromTypeUi(deliverable.type);
  return missionPlanDeliverableUiHandlers.find((handler) => (handler.families || []).includes(family))
    || missionPlanDeliverableUiHandlers[missionPlanDeliverableUiHandlers.length - 1];
}

function getPrimaryMissionDeliverable(mission = {}) {
  return getMissionPlanDeliverables(mission)[0] || null;
}

function getPrimaryMissionDeliverableHandler(mission = {}) {
  const deliverable = getPrimaryMissionDeliverable(mission);
  return deliverable ? getDeliverableUiHandler(deliverable) : null;
}

function getMissionDeliverableKindUi(mission = {}) {
  const plan = getMissionPlan(mission);
  if (plan && Array.isArray(plan.deliverables)) {
    const handler = getPrimaryMissionDeliverableHandler(mission);
    if (handler) return handler.kind;
    if ((plan.tasks || []).length) return "worker_artifacts";
    return "owner_reply";
  }
  if (getLinkedWatchMission(mission)) return "watch";
  if (mission?.codeArtifact?.document || mission?.csArtifact?.emailDelivery) return "document";
  if (mission?.delivery?.artifactHasApp || mission?.delivery?.hasApp) return "app";
  return "worker_artifacts";
}

function isWatchMissionUi(mission = {}) {
  const plan = getMissionPlan(mission);
  if (plan && Array.isArray(plan.deliverables)) {
    return getMissionPlanDeliverables(mission).some((item) => getDeliverableUiHandler(item).id === "watch");
  }
  return Boolean(getLinkedWatchMission(mission));
}

function getActiveMissionLabel(mission) {
  return getLatestFollowUp(mission) ? "褰撳墠璺熻繘闇€姹?" : "鍘熷闇€姹?";
}

function formatStageNames(stageKeys = []) {
  return stageKeys
    .map((key) => agentStages.find((stage) => stage.key === key)?.label || key)
    .join(" / ");
}

function isStageInLatestDispatch(mission, key) {
  return getLatestFollowUpStageKeys(mission).includes(normalizeStageKey(key));
}

function isArtifactFreshForLatestFollowUp(mission, key) {
  const artifact = getMissionArtifact(mission, key);
  const followUp = getLatestFollowUp(mission);
  if (!artifact || !followUp || !isStageInLatestDispatch(mission, key)) return Boolean(artifact);
  const artifactTime = Date.parse(artifact.generatedAt || artifact.updatedAt || "");
  const followUpTime = Date.parse(followUp.createdAt || "");
  if (!followUpTime) return Boolean(artifact);
  return Boolean(artifactTime && artifactTime >= followUpTime);
}

function isArtifactStaleForLatestFollowUp(mission, key) {
  return Boolean(getMissionArtifact(mission, key)) && isStageInLatestDispatch(mission, key) && !isArtifactFreshForLatestFollowUp(mission, key);
}

function hasPendingLatestFollowUpStages(mission) {
  const stages = getLatestFollowUpStageKeys(mission);
  if (!stages.length) return false;
  return stages.some((key) => getArtifactPhase(mission, key) !== "done");
}

function getCeoContextMission() {
  if (ceoDraftIsNew) return null;
  const missions = state?.missions || [];
  return missions.find((mission) => mission.id === selectedMissionId) || missions[0] || null;
}

function getMissionById(missionId) {
  return (state?.missions || []).find((mission) => mission.id === missionId) || null;
}

function getDeploymentForMission(missionId) {
  return (
    (state?.deployments || [])
      .filter((deployment) => deployment.missionId === missionId)
      .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))[0] || null
  );
}

function getProfile() {
  return state?.profile || {};
}

function getIndustryPacksForUi() {
  return Array.isArray(state?.industryPacks) ? state.industryPacks : [];
}

function getSelectedIndustryPack() {
  const profilePackId = getProfile()?.industryPackId || state?.selectedIndustryPack?.id || "commerce";
  return getIndustryPacksForUi().find((pack) => pack.id === profilePackId) || state?.selectedIndustryPack || getIndustryPacksForUi()[0] || null;
}

function getIndustryPackDisplayName(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return pack.editionName || pack.name || pack.title || pack.id || "Industry Edition";
}

function getIndustryPackChineseName(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return pack.chineseName || pack.localizedName || "";
}

function getIndustryPackPositioning(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return pack.marketPositioning || pack.positioning || pack.summary || pack.valuePromise || "";
}

function getIndustryPackBuyer(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return pack.primaryBuyer || pack.buyer || "";
}

function getIndustryPackValuePromise(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return pack.valuePromise || pack.promise || "";
}

function getIndustryPackModules(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return Array.isArray(pack.defaultModules) ? pack.defaultModules : Array.isArray(pack.modules) ? pack.modules : [];
}

function getIndustryPackConnectors(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return Array.isArray(pack.connectors) ? pack.connectors : [];
}

function getIndustryPackKpis(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return Array.isArray(pack.kpis) ? pack.kpis : [];
}

function getIndustryPackDeliverables(pack = {}) {
  pack = pack && typeof pack === "object" ? pack : {};
  return Array.isArray(pack.deliverables) ? pack.deliverables : [];
}

function industryLabelFromId(value = "") {
  const key = String(typeof value === "object" ? value.name || value.label || value.id : value || "");
  const labels = {
    multi_store_ai_inbox: "多店铺 AI Inbox",
    knowledge_driven_auto_reply: "知识库自动回复",
    after_sales_ticketing: "售后工单",
    order_logistics_context: "订单物流上下文",
    inventory_and_refund_watch: "库存/退款监控",
    owner_daily_exception_report: "老板每日异常清单",
    purchase_order_document_reader: "订单文档解析",
    production_progress_watch: "生产进度监控",
    material_shortage_alert: "缺料预警",
    quality_issue_ticketing: "质检异常工单",
    equipment_downtime_signal: "设备停机信号",
    delivery_risk_daily_report: "交付风险日报",
    lead_capture_and_followup: "线索收集跟进",
    appointment_and_visit_watch: "预约/到店监控",
    customer_review_alert: "差评预警",
    service_ticketing: "服务工单",
    approval_document_workflow: "审批文件流",
    weekly_owner_report: "老板周报",
  };
  return labels[key] || key.replace(/_/g, " ");
}

function getIndustryProductBlueprint() {
  return state?.industryProductBlueprint || getSelectedIndustryPack()?.productBlueprint || {};
}

function getCommerceCustomerServiceBlueprint() {
  return getIndustryProductBlueprint()?.customerService || null;
}

function getFactoryOpsBlueprint() {
  return getIndustryProductBlueprint()?.factoryOps || null;
}

function getServiceOpsBlueprint() {
  return getIndustryProductBlueprint()?.serviceOps || null;
}

function getIndustryWatchBlueprint() {
  return getFactoryOpsBlueprint() || getServiceOpsBlueprint() || null;
}

function getIndustryWatchTemplates() {
  const blueprint = getIndustryWatchBlueprint();
  if (!blueprint) return [];
  return blueprint.watchTemplates || blueprint.workflowTemplates || [];
}

function getIndustryWatchSources() {
  const blueprint = getIndustryWatchBlueprint();
  if (!blueprint) return [];
  return blueprint.dataSources || blueprint.leadSources || [];
}

function getIndustryOwnerReportFields() {
  return getIndustryWatchBlueprint()?.ownerReportFields || [];
}

function getIndustryWatchBlueprintTitle() {
  const pack = getSelectedIndustryPack();
  if (pack?.id === "manufacturing") return "生产经营监控蓝图";
  if (pack?.id === "local_service") return "门店经营跟进蓝图";
  return "长期监控任务蓝图";
}

function buildIndustryWatchTemplatePrompt(template = {}) {
  const pack = getSelectedIndustryPack();
  const outputLimit = 5;
  if (pack?.id === "manufacturing") {
    return `${template.cadence || "每天 08:30"}监控${template.title || "生产经营风险"}，重点输出${template.output || "异常订单、责任部门和建议动作"}，最多给我 ${outputLimit} 条，生成生产负责人一屏清单。`;
  }
  if (pack?.id === "local_service") {
    return `${template.cadence || "每天 09:00"}检查${template.title || "门店经营事项"}，重点输出${template.output || "客户、负责人和建议动作"}，最多给我 ${outputLimit} 条，生成门店负责人一屏清单。`;
  }
  return `${template.cadence || "每天 08:00"}监控${template.title || "业务风险"}，重点输出${template.output || "异常、负责人和建议动作"}，最多给我 ${outputLimit} 条，生成一屏清单。`;
}

function getVisibleAppTabs() {
  const packId = getSelectedIndustryPack()?.id || "commerce";
  const visibleByPack = {
    commerce: ["ceo", "customerService", "watch", "deliveries", "knowledge", "integrations"],
    manufacturing: ["ceo", "watch", "deliveries", "knowledge", "integrations"],
    local_service: ["ceo", "customerService", "watch", "deliveries", "knowledge", "integrations"],
  };
  const allowed = new Set(visibleByPack[packId] || visibleByPack.commerce);
  return appTabs.filter((tab) => allowed.has(tab.id));
}

function getEnterpriseSecurityConfig() {
  return state?.enterpriseSecurityConfig || {
    mode: "standard",
    byok: { providers: {} },
    privateGateway: {},
    policy: {},
  };
}

const skillConfigDefinitions = {
  composio_external_apps: {
    title: "连接 Composio 外部应用",
    summary: "让 CEO 调用第三方业务系统中的动作，例如 CRM、表格、客服和项目管理工具。",
    docsUrl: "https://docs.composio.dev/",
    setupUrl: "https://app.composio.dev/",
    fields: [
      { name: "apiKey", label: "Composio API Key", type: "password", required: true, placeholder: "在 Composio 控制台创建 API Key" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 Composio 账号" },
    ],
  },
  google_workspace: {
    title: "连接 Google Workspace",
    summary: "读取 Gmail、Drive、Sheets、Calendar 和 Docs，也可以发送邮件和处理附件。",
    docsUrl: "https://developers.google.com/workspace/guides/create-credentials",
    setupUrl: "https://console.cloud.google.com/apis/credentials",
    fields: [
      { name: "clientId", label: "OAuth Client ID", required: true, placeholder: "Google Cloud OAuth Client ID" },
      { name: "clientSecret", label: "OAuth Client Secret", type: "password", required: true, placeholder: "留空则保留已保存密钥" },
      { name: "refreshToken", label: "Refresh Token", type: "password", placeholder: "用于长期读取邮件和文件" },
      { name: "serviceAccountJson", label: "Service Account JSON", textarea: true, placeholder: "也可以粘贴服务账号 JSON" },
      { name: "delegatedUser", label: "默认用户邮箱", placeholder: "例如 boss@company.com" },
    ],
  },
  gmail: {
    title: "连接 Gmail",
    summary: "通过 Google 官方 OAuth 读取 Gmail；发送邮件仍需具体任务明确要求并通过动作审批。",
    docsUrl: "https://developers.google.com/workspace/gmail/api/auth/web-server",
    setupUrl: "https://console.cloud.google.com/apis/credentials",
    fields: [
      { name: "accessToken", label: "临时 Access Token", type: "password", required: true, placeholder: "优先使用上方官方 OAuth；仅本地调试时手动填写" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 Gmail" },
    ],
  },
  google_drive: {
    title: "连接 Google Drive",
    summary: "通过 Google 官方 OAuth 读取当前账号授权的 Drive 文件和元数据。",
    docsUrl: "https://developers.google.com/identity/protocols/oauth2/web-server",
    setupUrl: "https://console.cloud.google.com/apis/credentials",
    fields: [
      { name: "accessToken", label: "临时 Access Token", type: "password", required: true, placeholder: "优先使用上方官方 OAuth；仅本地调试时手动填写" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 Google Drive" },
    ],
  },
  github: {
    title: "连接 GitHub",
    summary: "读取已授权仓库、Issue 与 Pull Request；创建 Issue 等写操作仍需具体任务审批。",
    docsUrl: "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps",
    setupUrl: "https://github.com/settings/developers",
    fields: [
      { name: "accessToken", label: "GitHub Access Token", type: "password", required: true, placeholder: "优先使用上方官方 OAuth；也可填写当前工作区专属 Token" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 GitHub Organization" },
    ],
  },
  figma: {
    title: "连接 Figma",
    summary: "读取 Figma 文件、元数据与评论，为设计评审和设计到代码流程提供真实上下文。",
    docsUrl: "https://developers.figma.com/docs/rest-api/oauth-apps/",
    setupUrl: "https://www.figma.com/developers/apps",
    fields: [
      { name: "accessToken", label: "Figma Access Token", type: "password", required: true, placeholder: "优先使用上方官方 OAuth；个人使用也可填写 PAT" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：产品设计团队" },
    ],
  },
  canva: {
    title: "连接 Canva",
    summary: "通过 Canva 官方 OAuth + PKCE 读取设计；创建设计只会在明确任务和审批后执行。",
    docsUrl: "https://www.canva.dev/docs/connect/authentication/",
    setupUrl: "https://www.canva.com/developers/integrations",
    fields: [
      { name: "accessToken", label: "Canva Access Token", type: "password", required: true, placeholder: "正式环境请使用上方官方 OAuth；仅本地调试时手动填写" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 Canva Team" },
    ],
  },
  document_office: {
    title: "本地文档能力",
    summary: "PDF、Word、Excel、PPT 的读取、总结、签名、水印和交付能力已内置。",
    builtIn: true,
    fields: [],
  },
  azure_document_intelligence: {
    title: "连接 Azure Document Intelligence",
    summary: "用于企业级 OCR、复杂 PDF 版面、表格抽取、混合检索和引用追溯。",
    docsUrl: "https://learn.microsoft.com/azure/ai-services/document-intelligence/",
    setupUrl: "https://portal.azure.com/",
    fields: [
      { name: "endpoint", label: "Document Intelligence Endpoint", required: true, placeholder: "https://xxx.cognitiveservices.azure.com/" },
      { name: "apiKey", label: "Document Intelligence Key", type: "password", required: true, placeholder: "Azure 资源 Key" },
      { name: "searchEndpoint", label: "Azure Search Endpoint", placeholder: "https://xxx.search.windows.net" },
      { name: "searchKey", label: "Azure Search Key", type: "password", placeholder: "用于混合检索" },
      { name: "indexName", label: "Search Index Name", placeholder: "例如 documents" },
    ],
  },
  firecrawl_web_access: {
    title: "连接 Firecrawl 网页采集",
    summary: "用于公开网页抓取、价格变化监控、网页内容抽取和已授权页面采集。",
    docsUrl: "https://docs.firecrawl.dev/",
    setupUrl: "https://www.firecrawl.dev/app/api-keys",
    fields: [
      { name: "apiKey", label: "Firecrawl API Key", type: "password", required: true, placeholder: "Firecrawl 控制台 API Key" },
    ],
  },
  web_research: {
    title: "连接 Web Research 搜索能力",
    summary: "用于让 CEO 主动检索公开网页、寻找资料来源、补齐未知能力线索。必须选择合法搜索提供商；直接读取公开 URL 不需要搜索 Key。",
    docsUrl: "https://brave.com/search/api/",
    setupUrl: "https://api-dashboard.search.brave.com/",
    fields: [
      {
        name: "provider",
        label: "搜索提供商",
        required: true,
        options: [
          { value: "brave", label: "Brave Search API" },
          { value: "bing", label: "Bing Web Search" },
          { value: "tavily", label: "Tavily Search" },
          { value: "serper", label: "Serper Google Search" },
        ],
      },
      { name: "apiKey", label: "Search API Key", type: "password", required: true, placeholder: "填写所选搜索提供商的 API Key，保存后会真实搜索一次验证" },
      { name: "accountLabel", label: "备注", placeholder: "例如：公司 Brave Search 账号" },
    ],
  },
  webapp_testing: {
    title: "页面自动验收能力",
    summary: "由 QA Agent 打开交付网页，执行点击、截图、断言和回归检查。当前为本机运行能力。",
    builtIn: true,
    fields: [],
  },
  cloudflare_runtime: {
    title: "连接 Cloudflare 发布运行时",
    summary: "用于公网部署、定时任务、Workers、Durable Objects 和生产访问入口。",
    docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
    setupUrl: "https://dash.cloudflare.com/profile/api-tokens",
    fields: [
      { name: "apiKey", label: "Cloudflare API Token", type: "password", required: true, placeholder: "需要 Workers / Pages / Account 权限" },
      { name: "accountId", label: "Account ID", required: true, placeholder: "Cloudflare 账号 ID" },
      { name: "projectId", label: "项目或 Worker 名称", placeholder: "例如 ai-delivery-workbench" },
    ],
  },
  vercel_runtime: {
    title: "连接 Vercel 发布账号",
    summary: "用于把网页和小应用部署成可分享的公网地址；部署前仍会由 CEO 向老板确认。",
    docsUrl: "https://vercel.com/docs/rest-api",
    setupUrl: "https://vercel.com/account/tokens",
    fields: [
      { name: "accessToken", label: "Vercel 授权令牌", type: "password", required: true, placeholder: "在 Vercel Account Tokens 中创建" },
      { name: "accountId", label: "Team ID", placeholder: "个人账号可留空" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 Vercel Team" },
    ],
  },
  netlify_runtime: {
    title: "连接 Netlify 发布账号",
    summary: "用于把网页和小应用部署成可分享的公网地址；部署前仍会由 CEO 向老板确认。",
    docsUrl: "https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/",
    setupUrl: "https://app.netlify.com/user/applications#personal-access-tokens",
    fields: [
      { name: "accessToken", label: "Netlify 授权令牌", type: "password", required: true, placeholder: "在 Netlify Personal Access Tokens 中创建" },
      { name: "projectId", label: "Site ID", placeholder: "首次创建站点时可留空" },
      { name: "accountLabel", label: "账号备注", placeholder: "例如：公司 Netlify 账号" },
    ],
  },
  courier_notifications: {
    title: "连接 Courier 多渠道通知",
    summary: "用于邮件、短信、Push、飞书、企业微信或钉钉机器人等通知发送。",
    docsUrl: "https://www.courier.com/docs/",
    setupUrl: "https://app.courier.com/",
    fields: [
      { name: "apiKey", label: "Courier Auth Token", type: "password", placeholder: "Courier API Token" },
      { name: "webhookUrl", label: "通知 Webhook", placeholder: "也可以填写企业微信、飞书或钉钉机器人 Webhook" },
      { name: "provider", label: "默认渠道", placeholder: "courier / feishu / wecom / dingtalk" },
      { name: "defaultRecipient", label: "默认接收人", placeholder: "邮箱、手机号或群机器人备注" },
    ],
  },
  sentry_observability: {
    title: "连接 Sentry 生产监控",
    summary: "用于收集线上错误、生成问题回流任务，并由 QA 与 Craft 跟进。",
    docsUrl: "https://docs.sentry.io/api/auth/",
    setupUrl: "https://sentry.io/settings/account/api/auth-tokens/",
    fields: [
      { name: "apiKey", label: "Sentry Auth Token", type: "password", required: true, placeholder: "Sentry User Auth Token" },
      { name: "orgId", label: "Organization Slug", required: true, placeholder: "例如 my-company" },
      { name: "projectId", label: "Project Slug", placeholder: "例如 web-app" },
    ],
  },
  remotion_video: {
    title: "产品视频生成能力",
    summary: "用于生成产品宣传视频、交付说明视频和 MP4 产物。当前为本机运行能力。",
    builtIn: true,
    docsUrl: "https://www.remotion.dev/docs/",
    fields: [],
  },
  typefully_social: {
    title: "连接 Typefully 社媒发布",
    summary: "用于生成社媒内容、安排发布时间并管理内容队列。",
    docsUrl: "https://support.typefully.com/",
    setupUrl: "https://typefully.com/settings/integrations",
    fields: [
      { name: "apiKey", label: "Typefully API Key", type: "password", required: true, placeholder: "Typefully API Key" },
    ],
  },
  better_auth_identity: {
    title: "企业账号与权限",
    summary: "用于老板账号、企业空间、角色权限和二次验证，也可以先使用本地密钥启用。",
    docsUrl: "https://www.better-auth.com/docs",
    fields: [
      { name: "clientSecret", label: "Auth Secret", type: "password", required: true, placeholder: "用于签名会话的长随机密钥" },
      { name: "endpoint", label: "应用访问地址", placeholder: "例如 https://app.company.com" },
    ],
  },
  artifact_verification: {
    title: "产物与证据验收",
    summary: "核验任务产物、执行记录和验收证据，避免在没有真实结果时宣称任务完成。",
    builtIn: true,
    fields: [],
  },
  billing_payments: {
    title: "支付网关",
    summary: "用于支付宝、微信支付的套餐开通、续费和订单状态确认。该能力由 lamboo 平台统一维护，客户无需填写密钥。",
    statusText: "支付网关由平台统一管理；这里展示当前接入状态，不会跳转到应用设置。",
    builtIn: true,
    fields: [],
  },
};

function getSkillConfigDefinition(skillId = "") {
  if (skillConfigDefinitions[skillId]) return skillConfigDefinitions[skillId];
  const item = findClientSkill(skillId) || {};
  const builtIn = ["local_runtime_ready", "system_real_ready"].includes(item.productionStatus);
  const name = String(item.name || "能力").trim();
  return {
    title: builtIn ? name : `连接 ${name}`,
    summary: ownerSkillSummary(item) || (builtIn
      ? "这是 lamboo 内置能力，无需填写第三方授权。"
      : "为这个能力补充服务商授权信息，保存后系统会自动检查连接状态。"),
    builtIn,
    fields: builtIn ? [] : [
      { name: "apiKey", label: "API Key / Token", type: "password", required: true, placeholder: "服务商后台提供的密钥" },
      { name: "endpoint", label: "服务地址", placeholder: "如果服务商要求填写 Endpoint，请填在这里" },
    ],
  };
}

function skillConfigValue(config = {}, field = {}) {
  const value = config[field.name] || "";
  if (field.type === "password" && value === "<configured>") return "";
  if (field.textarea && value === "<configured>") return "";
  return value;
}

function skillConfigPlaceholder(config = {}, field = {}) {
  if ((field.type === "password" || field.textarea) && config[field.name] === "<configured>") return "已保存，留空则不修改";
  return field.placeholder || "";
}

function cleanArtifactText(value) {
  return String(value ?? "")
    .replace(/褰撳墠鐢盶s*[A-Za-z0-9_.]+\s*鏈湴妯℃嫙</g, "褰撳墠鐢?Code Agent 鐢熸垚鐨勬暟鎹眰澶勭悊")
    .replace(/鏈湴妯℃嫙/g, "鏈湴瀹炵幇")
    .replace(/mock 鏁版嵁/gi, "鍒濆鏁版嵁")
    .replace(/妯℃嫙鎺ュ彛/g, "鏁版嵁鎺ュ彛")
    .replace(/婕旂ず鏁版嵁/g, "鍒濆鏁版嵁")
    .replace(/婕旂ず鍘熷瀷/g, "鍙繍琛岀増鏈?");
}

function providerLabel(artifact, fallback) {
  const provider = String(artifact?.provider || "").toLowerCase();
  if (provider === "codex-cli") return `${fallback} 路 Codex CLI`;
  if (provider === "gemini") return `${fallback} 路 Gemini`;
  if (provider === "openai") return `${fallback} 路 OpenAI API`;
  return fallback;
}

function getStageForRole(role) {
  return agentStages.find((stage) => stage.role === role) || null;
}

function canRunStageFromMissionPlan(mission = {}, stageKey = "") {
  const plan = getMissionPlan(mission);
  if (!plan || (!Array.isArray(plan.tasks) && !Array.isArray(plan.deliverables))) return true;
  return stageKeysFromMissionPlan(plan).includes(normalizeStageKey(stageKey));
}

function getVisualStatus(worker, mission) {
  const stage = getStageForRole(worker.role);
  if (stage && isMissionStageRunning(mission?.id, stage.key)) {
    return "running";
  }
  if (worker.status === "done" || (stage && getMissionArtifact(mission, stage.key))) return "done";
  if (worker.status === "waiting" || worker.status === "queued") return "waiting";
  return worker.status || "waiting";
}

function renderStatusBadge(status, elapsed = "") {
  if (status === "running") {
    return '<span class="status-badge running"><span class="spinner"></span>running</span>';
  }
  if (status === "waiting") {
    return '<span class="status-badge waiting">waiting</span>';
  }
  if (status === "done") {
    return '<span class="status-badge done">done</span>';
  }
  return `<span class="status-badge">${escapeHtml(status)}</span>`;
}

function isToolMission(mission = {}) {
  return false;
}

function getArtifactPhase(mission, key) {
  if (isMissionStageRunning(mission?.id, key)) return "running";
  if (isStageInLatestDispatch(mission, key) && !isArtifactFreshForLatestFollowUp(mission, key)) return "waiting";
  if (getMissionArtifact(mission, key)) return "done";
  return "waiting";
}

async function api(path, options = {}) {
  const device = buildClientDevicePayload();
  const requestHeaders = {
    "Content-Type": "application/json",
    "X-Lamboo-Device-Id": device.deviceId,
    "X-Lamboo-Device-Name": device.deviceName,
    "X-Lamboo-Device-Platform": device.devicePlatform,
    "X-Lamboo-Device-Runtime": device.deviceRuntime,
    ...(options.headers || {}),
  };
  const response = await fetch(path, {
    ...options,
    headers: requestHeaders,
  });
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { error: text || "请求失败" };
  }
  if (!response.ok) {
    const error = new Error(userFriendlyApiErrorMessage(payload, response.status));
    Object.assign(error, payload);
    error.status = response.status;
    throw error;
  }
  return payload;
}

function userFriendlyApiErrorMessage(payload = {}, status = 0) {
  const details = payload.details && typeof payload.details === "object" ? payload.details : {};
  const blockers = Array.isArray(details.blockers)
    ? details.blockers
    : Array.isArray(payload.blockers)
      ? payload.blockers
      : [];
  const code = String(payload.code || details.code || "").trim();
  const raw = String(payload.error || payload.message || details.message || "").trim();
  if (
    code === "MODEL_GATEWAY_TIMEOUT"
    || code === "CEO_PLANNING_TIMEOUT"
    || status === 504
    || /aborted due to timeout|timed?\s*out/i.test(raw)
  ) {
    return "CEO 规划等待超时，当前会话、指令和附件已保留，可以直接重新派发。";
  }
  if (code === "MODEL_GATEWAY_INVALID_JSON" || /Provider did not return parseable JSON|JSON was truncated/i.test(raw)) {
    return "CEO 返回的规划格式异常，系统未创建半截任务；当前会话、指令和附件已保留，可以直接重新派发。";
  }
  if (
    code === "MODEL_GATEWAY_TOKEN_QUOTA_EXHAUSTED" ||
    code === "TOKEN_QUOTA_EXHAUSTED" ||
    blockers.includes("TOKEN_QUOTA_EXHAUSTED") ||
    /Token quota exhausted|TOKEN_QUOTA_EXHAUSTED/i.test(raw)
  ) {
    return "当前套餐 Token 额度不足。请在运营后台补充额度或升级套餐后再让 CEO 执行。";
  }
  if (code === "MODEL_GATEWAY_PREFLIGHT_BLOCKED") {
    if (blockers.includes("DEVICE_BINDING_REQUIRED")) return "当前设备还没有绑定到这个账号，请重新登录或在个人中心绑定本机。";
    if (blockers.includes("ACCOUNT_LOGIN_REQUIRED")) return "需要先登录 lamboo 账号后才能调用 CEO。";
    if (blockers.includes("SUBSCRIPTION_INACTIVE")) return "当前套餐未激活，请完成支付或联系管理员开通。";
    if (blockers.includes("SUBSCRIPTION_EXPIRED")) return "当前套餐已到期，请续费后再调用 CEO。";
    return "模型调用被账号、设备或套餐策略拦截，请检查账号状态和套餐权限。";
  }
  if (code === "ACCOUNT_LOGIN_REQUIRED" || status === 401) return "需要先登录 lamboo 账号。";
  if (code === "DEVICE_LIMIT_REACHED") return "当前套餐的设备数量已达上限，请在运营后台解绑旧设备，或升级套餐后再绑定本机。";
  if (code === "ACCOUNT_BANNED" || code === "MODEL_GATEWAY_ACCOUNT_BANNED") return "当前账号已被运营后台封禁，无法继续调用。";
  if (code === "ALIPAY_API_REQUEST_FAILED" || code === "ALIPAY_QUERY_FAILED") {
    return "支付宝支付结果同步暂时延迟，系统会继续自动确认，请勿重复付款。";
  }
  if (code === "ALIPAY_SELLER_ID_MISMATCH" || code === "ALIPAY_SELLER_EMAIL_MISMATCH") {
    return "支付宝支付结果正在同步，系统会继续自动确认，请勿重复付款。";
  }
  if (/Alipay seller_(?:id|email) does not match/i.test(raw)) {
    return "支付宝支付结果正在同步，系统会继续自动确认，请勿重复付款。";
  }
  if (code === "ALIPAY_PRECREATE_FAILED") return "支付宝未能创建支付订单，请稍后重试。";
  if (code === "CEO_MODEL_NOT_CONFIGURED" || /DeepSeek CEO Mission Planner is not configured/i.test(raw)) {
    return "CEO 模型尚未配置。请在集成中心配置 DeepSeek API Key，或联系管理员配置云端模型网关。";
  }
  return repairMojibakeText(raw || "请求失败");
}

function isRetryableCeoPlanningError(error = {}) {
  const code = String(error.code || "").trim();
  const message = String(error.message || "").trim();
  return error.retryable === true
    || error.status === 504
    || error.status === 502
    || code === "MODEL_GATEWAY_TIMEOUT"
    || code === "MODEL_GATEWAY_INVALID_JSON"
    || code === "CEO_PLANNING_TIMEOUT"
    || /aborted due to timeout|timed?\s*out|规划等待超时|规划格式异常/i.test(message);
}

async function apiWithTimeout(path, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await api(path, { ...options, signal: controller.signal });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("闄勪欢涓婁紶瓒呮椂锛岃纭鏂囦欢澶у皬鍚庨噸璇?");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("鏂囦欢璇诲彇澶辫触"));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes = 0) {
  const size = Number(bytes || 0);
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (size >= 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${size} B`;
}

function getAttachmentKind(file = {}) {
  const ext = String(file.name || "").split(".").pop()?.toUpperCase() || "";
  if (ext) return ext.slice(0, 5);
  const type = String(file.type || "").split("/").pop() || "FILE";
  return type.toUpperCase().slice(0, 5);
}

function isImageAttachment(file = {}) {
  const type = String(file.type || "").toLowerCase();
  const name = String(file.name || "").toLowerCase();
  return type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
}

async function uploadCeoAttachment(file) {
  if (file.size > maxAttachmentSizeBytes) {
    throw new Error(`鍗曚釜闄勪欢涓嶈兘瓒呰繃 ${formatFileSize(maxAttachmentSizeBytes)}`);
  }
  const dataUrl = await readFileAsDataUrl(file);
  return apiWithTimeout("/api/attachments", {
    method: "POST",
    body: JSON.stringify({
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size,
      dataUrl,
    }),
  }, attachmentUploadTimeoutMs);
}

async function uploadCeoFiles(files = [], source = "picker") {
  if (busy || uploadingAttachments.some((file) => file.status === "uploading")) return;
  const incoming = Array.from(files || []).filter(Boolean);
  if (!incoming.length) return;
  const remaining = maxAttachmentCount - pendingAttachments.length;
  if (remaining <= 0) {
    attachmentUploadError = `You can upload up to ${maxAttachmentCount} attachments.`;
    uploadingAttachments = [];
    render();
    return;
  }
  const selected = incoming.slice(0, remaining);
  attachmentUploadError = incoming.length > remaining
    ? `You can upload up to ${maxAttachmentCount} attachments. Keeping the first ${remaining} selected files.`
    : "";
  const uploadToken = Date.now();
  const previews = await Promise.all(selected.map(async (file, index) => {
    let previewUrl = "";
    if (isImageAttachment(file) && file.size <= maxAttachmentSizeBytes) {
      try {
        previewUrl = await readFileAsDataUrl(file);
      } catch {}
    }
    return {
      id: `uploading_${uploadToken}_${index}`,
      name: file.name || `pasted-image-${index + 1}.png`,
      type: file.type || "application/octet-stream",
      size: file.size,
      status: "uploading",
      previewUrl,
      source,
    };
  }));
  uploadingAttachments = previews;
  render();
  try {
    const uploaded = [];
    for (let index = 0; index < selected.length; index += 1) {
      const file = selected[index];
      const payload = await uploadCeoAttachment(file);
      if (payload.attachment) {
        uploaded.push({
          ...payload.attachment,
          previewUrl: isImageAttachment(payload.attachment)
            ? (previews[index]?.previewUrl || payload.attachment.url || "")
            : "",
        });
      }
    }
    pendingAttachments = [...pendingAttachments, ...uploaded].slice(0, maxAttachmentCount);
    uploadingAttachments = [];
  } catch (error) {
    attachmentUploadError = error.message || "闄勪欢涓婁紶澶辫触";
    uploadingAttachments = previews.map((file) => ({
      ...file,
      status: "failed",
      error: attachmentUploadError,
    }));
  } finally {
    render();
  }
}

async function loadState() {
  state = await api("/api/state");
  organizationEventRevision = String(state?.organization?.runtime?.revision || "");
  await refreshControlPlaneState({ silent: true });
  ensureStateSelections();
  await resumeCustomerServiceConnectionFromUrl();
  await resumeIntegrationConnectionFromUrl();
  applyStartupPreferenceOnce();
  applyProfilePreferences();
  maybeShowStartupAuthPrompt();
  liveStateLastSignature = buildLiveStateSignature(state);
  if (hasActiveLiveState(state)) {
    syncCeoOpsAutoDrawer(getCeoContextMission(), { renderNow: false });
  }
  syncCustomerServiceRealtimeWithAccount();
  connectOrganizationEvents();
  render();
  void prepareOrganizationAvatarAtlases();
  if (hasActiveLiveState(state)) {
    startLiveStatePolling({ reason: "initial", durationMs: 2 * 60 * 1000 });
  }
}

function closeOrganizationEvents() {
  if (organizationEventRetryTimer) {
    clearTimeout(organizationEventRetryTimer);
    organizationEventRetryTimer = null;
  }
  if (organizationEventSource) {
    organizationEventSource.close();
    organizationEventSource = null;
  }
}

function connectOrganizationEvents() {
  closeOrganizationEvents();
  if (typeof EventSource !== "function") return;
  const source = new EventSource("/api/organization/events");
  organizationEventSource = source;
  source.addEventListener("organization", (event) => {
    try {
      const payload = JSON.parse(event.data || "{}");
      const organization = payload.organization;
      const revision = String(organization?.runtime?.revision || "");
      if (!organization || (revision && revision === organizationEventRevision)) return;
      organizationEventRevision = revision;
      state = { ...state, organization };
      if (activeTab === "ceo") render({ preserveCeoScroll: true });
      void prepareOrganizationAvatarAtlases();
    } catch {
      // A malformed event is ignored; the next authoritative snapshot will recover it.
    }
  });
  source.addEventListener("organization_error", () => {
    source.close();
  });
  source.onerror = () => {
    if (organizationEventSource !== source) return;
    source.close();
    organizationEventSource = null;
    organizationEventRetryTimer = setTimeout(connectOrganizationEvents, 2500);
  };
}

function updateFromPayload(payload) {
  const previousState = state || {};
  const previousEvalCases = state?.evalCases || [];
  const previousCloudState = state?.cloudControlPlaneRuntime || {};
  const previousCloudSynced =
    previousCloudState.external &&
    previousCloudState.syncStatus &&
    previousCloudState.syncStatus !== "local_state_only";
  if (!payload.state && (payload.accountControl || payload.billingGateway || payload.user || payload.checkout)) {
    mergeControlPlanePayload(payload);
  } else if (payload.state) {
    const incomingCloudState = payload.state.cloudControlPlaneRuntime || {};
    const shouldPreserveCloudAuthority =
      incomingCloudState.external &&
      incomingCloudState.syncStatus === "local_state_only" &&
      previousCloudSynced;
    state = {
      ...payload.state,
      evalCases: payload.state.evalCases || previousEvalCases,
    };
    if (shouldPreserveCloudAuthority) {
      state.accountControl = state.accountControl || {};
      state.billingGateway = state.billingGateway || {};
      state.commercialLifecycle = state.commercialLifecycle || {};
      state.accountControl = { ...(payload.state.accountControl || {}), ...(previousState.accountControl || {}) };
      state.billingGateway = { ...(payload.state.billingGateway || {}), ...(previousState.billingGateway || {}) };
      state.commercialLifecycle = { ...(payload.state.commercialLifecycle || {}), ...(previousState.commercialLifecycle || {}) };
      state.cloudUser = previousState.cloudUser || state.cloudUser;
      state.cloudControlPlaneRuntime = {
        ...incomingCloudState,
        ...previousCloudState,
        localStateUpdatedAt: incomingCloudState.syncedAt || new Date().toISOString(),
      };
      refreshControlPlaneState({ silent: true })
        .then(() => render())
        .catch(() => {});
    }
  } else {
    state = {
      ...payload,
      evalCases: payload.evalCases || previousEvalCases,
    };
  }
  if (payload.result?.conversation?.id) {
    activeConversationId = payload.result.conversation.id;
  }
  if (payload.result?.run?.id) {
    selectedRunId = payload.result.run.id;
  }
  if (payload.agentRun?.id) {
    selectedAgentRunId = payload.agentRun.id;
  }
  if (payload.mission?.id) {
    setCeoDraftConversationMode(false, payload.mission.id);
  }
  if (payload.watchMission?.id) {
    selectedWatchId = payload.watchMission.id;
  }
  const activeMissionForAssistant = getMissionById(selectedMissionId) || payload.mission || null;
  if (payload.commandMode !== "direct_reply") {
    syncCeoOpsAutoDrawer(activeMissionForAssistant, { renderNow: false });
  }
  const finalAssistantMessage = getMissionVerifierCeoMessage(activeMissionForAssistant || {}) || getMissionFinalCeoMessage(activeMissionForAssistant || {});
  if (finalAssistantMessage) setCeoAssistantMessage(finalAssistantMessage);
  liveStateLastSignature = buildLiveStateSignature(state);
  render();
  if (hasActiveLiveState(state) || payload.mission?.id || payload.result?.mission?.id || payload.agentRun?.id || payload.run?.id) {
    startLiveStatePolling({ reason: "payload", durationMs: 10 * 60 * 1000 });
  }
}

async function runMissionSequentially(missionId, options = {}) {
  const resumedFromClarification = Boolean(options?.resumedFromClarification);
  const resumedFromPermission = Boolean(options?.resumedFromPermission);
  setCeoAssistantMessage(resumedFromPermission
    ? "本次权限已确认，正在从原 Mission 的阻塞点继续执行。"
    : resumedFromClarification
      ? "补充信息已接收，Mission 已解除阻塞，团队正在继续执行。"
      : "计划已通过校验，团队正在执行工作包。");
  setMissionExecution({ missionId, runningKey: "work_packages", resumedFromClarification, resumedFromPermission, startedAt: Date.now() });
  busy = true;
  render();
  try {
    const payload = await api(`/api/missions/${missionId}/work-packages/run`, {
      method: "POST",
      body: JSON.stringify({ maxConcurrency: 2, background: true }),
    });
    updateFromPayload(payload);
    if (payload.backgroundExecution?.background) {
      setCeoAssistantMessage("Mission 已进入后台执行。你可以继续输入，我会在每个 checkpoint 更新当前工作状态，完成后直接显示可验收产物。");
    }
    if (payload.workPackageExecution?.passed === false) {
      const blockedCount = payload.workPackageExecution?.blocked?.length || payload.mission?.workPackageExecution?.blockedCount || 1;
      setCeoAssistantMessage(`有 ${blockedCount} 个工作包未通过验收，系统已停止下游交付并保留失败证据与返工记录。`);
    }
  } catch (error) {
    const failureMessage = `工作包执行没有完成：${error.message || "执行服务异常"}`;
    setCeoAssistantMessage(failureMessage);
    setCeoAssistantDirectReply(failureMessage);
  } finally {
    setMissionExecution(null);
    busy = false;
    const mission = state?.missions?.find((item) => item.id === missionId);
    deliveryNoticeMissionId = mission?.delivery?.hasApp ? missionId : null;
    render({ preserveCeoScroll: true });
    const queued = queuedCeoCommand && String(queuedCeoCommand.missionId || "") === String(missionId)
      ? queuedCeoCommand
      : null;
    if (queued) {
      queuedCeoCommand = null;
      setCeoDraftConversationMode(false, missionId);
      setCeoPromptDraft(queued.prompt || "");
      window.setTimeout(() => {
        const visibleForm = document.getElementById("missionForm");
        if (visibleForm) {
          const field = visibleForm.querySelector('[name="prompt"]');
          if (field) field.value = queued.prompt || "";
          void submitMissionForm(visibleForm);
          return;
        }
        const detachedForm = document.createElement("form");
        const field = document.createElement("textarea");
        field.name = "prompt";
        field.value = queued.prompt || "";
        detachedForm.append(field);
        void submitMissionForm(detachedForm);
      }, 0);
    }
  }
}

async function runAgentStage(missionId, stage, options = {}) {
  const mission = getMissionById(missionId);
  if (!canRunStageFromMissionPlan(mission, stage.key)) {
    return false;
  }
  setMissionExecution({ missionId, runningKey: stage.key, startedAt: Date.now() });
  busy = true;
  render();
  try {
    const payload = await api(`/api/missions/${missionId}/${stage.endpoint}`, {
      method: "POST",
    });
    setMissionExecution(null);
    updateFromPayload(payload);
    const acceptanceReport = payload.qaArtifact?.acceptanceReport || payload.mission?.acceptanceReport || null;
    const qaRejected = stage.key === "qa" && acceptanceReport?.passed === false;
    if (qaRejected) {
      const rework = payload.mission?.rework || {};
      if (rework.status === "rework_required" && options.automaticRework !== false) {
        setCeoAssistantMessage(`QA 发现 ${acceptanceReport.failed?.length || 1} 个未通过项，正在进行第 ${rework.attempt}/${rework.maxAttempts} 次自动返工。`);
        render({ preserveCeoScroll: true });
        const codeStage = agentStages.find((item) => item.key === "code");
        const qaStage = agentStages.find((item) => item.key === "qa");
        if (!codeStage || !qaStage) return false;
        const codeOk = await runAgentStage(missionId, codeStage, { keepBusy: true, automaticRework: true });
        if (!codeOk) return false;
        return runAgentStage(missionId, qaStage, { keepBusy: true, automaticRework: true });
      }
      busy = false;
      setCeoAssistantMessage("QA 未通过且已达到返工上限。系统已停止交付，并保留每个失败项的证据与修复建议。");
      render({ preserveCeoScroll: true });
      return false;
    }
    if (!options.keepBusy) {
      setMissionExecution(null);
      busy = false;
      render({ preserveCeoScroll: true });
    }
    return true;
  } catch (error) {
    setMissionExecution(null);
    busy = false;
    const message = error.message || "Worker execution failed.";
    setCeoAssistantMessage(`杩欎竴姝ユ病鏈夊畬鎴愶細${message}`);
    render({ preserveCeoScroll: true });
    return false;
  }
}

function getCustomerServiceSocketUrl() {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/customer-service`;
}

function customerServiceRealtimeAccountIsAuthenticated() {
  return getAccountControlView().isLoggedIn;
}

function stopCustomerServiceRealtimePolling() {
  if (customerServiceRealtimePoller) {
    window.clearInterval(customerServiceRealtimePoller);
    customerServiceRealtimePoller = null;
  }
  if (customerServiceRealtimeRefreshTimer) {
    window.clearTimeout(customerServiceRealtimeRefreshTimer);
    customerServiceRealtimeRefreshTimer = null;
  }
}

function disconnectCustomerServiceSocket(status = "auth_required") {
  if (customerServiceSocketRetry) {
    window.clearTimeout(customerServiceSocketRetry);
    customerServiceSocketRetry = null;
  }
  stopCustomerServiceRealtimePolling();
  const socket = customerServiceSocket;
  customerServiceSocket = null;
  customerServiceRealtimeStatus = status;
  if (socket && "WebSocket" in window && [WebSocket.CONNECTING, WebSocket.OPEN].includes(socket.readyState)) {
    try {
      socket.close();
    } catch {
      // The browser may already be tearing down the connection.
    }
  }
}

async function refreshCustomerServiceRealtimeAuthentication() {
  try {
    const payload = await api("/api/account/status");
    mergeControlPlanePayload(payload);
    return customerServiceRealtimeAccountIsAuthenticated();
  } catch (error) {
    if (error?.status === 401 || error?.code === "ACCOUNT_LOGIN_REQUIRED") {
      forceGuestAccountControl();
      disconnectCustomerServiceSocket("auth_required");
      if (activeTab === "customerService") render();
      return false;
    }
    return customerServiceRealtimeAccountIsAuthenticated();
  }
}

function scheduleCustomerServiceSocketReconnect() {
  if (customerServiceSocketRetry || !customerServiceRealtimeAccountIsAuthenticated()) return;
  customerServiceSocketRetry = window.setTimeout(async () => {
    customerServiceSocketRetry = null;
    if (!(await refreshCustomerServiceRealtimeAuthentication())) return;
    connectCustomerServiceSocket();
  }, 2000);
}

function scheduleCustomerServiceRealtimeStateRefresh() {
  if (customerServiceRealtimeRefreshTimer) {
    window.clearTimeout(customerServiceRealtimeRefreshTimer);
  }
  customerServiceRealtimeRefreshTimer = window.setTimeout(async () => {
    customerServiceRealtimeRefreshTimer = null;
    if (customerServiceRealtimeRefreshInFlight) {
      scheduleCustomerServiceRealtimeStateRefresh();
      return;
    }
    customerServiceRealtimeRefreshInFlight = true;
    try {
      const nextState = await api("/api/state");
      customerServiceRealtimeStatus = "connected";
      updateFromPayload(nextState);
    } catch {
      customerServiceRealtimeStatus = customerServiceSocket?.readyState === WebSocket.OPEN ? "connected" : "error";
      if (activeTab === "customerService") render();
    } finally {
      customerServiceRealtimeRefreshInFlight = false;
    }
  }, 250);
}

function startCustomerServiceRealtimePolling() {
  if (customerServiceRealtimePoller || !customerServiceRealtimeAccountIsAuthenticated()) return;
  customerServiceRealtimePoller = window.setInterval(() => {
    if (activeTab === "customerService") scheduleCustomerServiceRealtimeStateRefresh();
  }, 2500);
}

function syncCustomerServiceRealtimeWithAccount() {
  if (!customerServiceRealtimeAccountIsAuthenticated()) {
    disconnectCustomerServiceSocket("auth_required");
    return;
  }
  startCustomerServiceRealtimePolling();
  connectCustomerServiceSocket();
}

function connectCustomerServiceSocket() {
  if (!("WebSocket" in window)) {
    customerServiceRealtimeStatus = "unsupported";
    return;
  }
  if (!customerServiceRealtimeAccountIsAuthenticated()) {
    disconnectCustomerServiceSocket("auth_required");
    return;
  }
  if (customerServiceSocket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(customerServiceSocket.readyState)) {
    return;
  }
  customerServiceRealtimeStatus = "connecting";
  try {
    const socket = new WebSocket(getCustomerServiceSocketUrl());
    customerServiceSocket = socket;
    socket.addEventListener("open", () => {
      customerServiceRealtimeStatus = "connected";
      startCustomerServiceRealtimePolling();
      if (activeTab === "customerService") render();
    });
    socket.addEventListener("message", (event) => {
      try {
        const payload = JSON.parse(event.data || "{}");
        customerServiceRealtimeStatus = "connected";
        if (String(payload.type || "").startsWith("customer_service")) {
          if (activeTab === "customerService") {
            scheduleCustomerServiceRealtimeStateRefresh();
            render();
          }
        }
      } catch {
        // Ignore malformed runtime events; HTTP state remains authoritative.
      }
    });
    socket.addEventListener("close", () => {
      if (customerServiceSocket !== socket) return;
      customerServiceSocket = null;
      if (!customerServiceRealtimeAccountIsAuthenticated()) {
        disconnectCustomerServiceSocket("auth_required");
        if (activeTab === "customerService") render();
        return;
      }
      customerServiceRealtimeStatus = "disconnected";
      if (activeTab === "customerService") render();
      scheduleCustomerServiceSocketReconnect();
    });
    socket.addEventListener("error", () => {
      customerServiceRealtimeStatus = "error";
      try {
        socket.close();
      } catch {
        // Close may throw if the browser has already torn down the socket.
      }
    });
  } catch {
    customerServiceRealtimeStatus = "error";
    scheduleCustomerServiceSocketReconnect();
  }
}

function metric(label, value, sub) {
  return `
    <div class="metric">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${sub}</small>
    </div>
  `;
}

function renderMetrics() {
  const summary = state.summary || {};
  return `
    <section class="metrics">
      ${metric("Missions", summary.missionCount || 0, "CEO assigned")}
      ${metric("Watch Missions", summary.activeWatchMissions || 0, `${summary.watchRunCount || 0} scans`)}
      ${metric("Worker Tasks", summary.completedWorkerTasks || 0, `${summary.workerTaskCount || 0} tasks`)}
      ${metric("Workflow Runs", summary.totalRuns || 0, "subflows")}
      ${metric("Automation Rate", `${summary.automationRate || 0}%`, `${summary.autoRuns || 0} auto replies`)}
      ${metric("Open Tickets", summary.openTickets || 0, "waiting for human handling")}
    </section>
  `;
}

function renderMarkdownContent(markdown) {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let inCode = false;
  let codeLines = [];
  let listOpen = false;

  function closeList() {
    if (!listOpen) return;
    html.push("</ul>");
    listOpen = false;
  }

  function closeCode() {
    if (!inCode) return;
    html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    codeLines = [];
    inCode = false;
  }

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (inCode) {
        closeCode();
      } else {
        closeList();
        inCode = true;
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    if (trimmed.startsWith("### ")) {
      closeList();
      html.push(`<h4>${escapeHtml(trimmed.slice(4))}</h4>`);
      continue;
    }
    if (trimmed.startsWith("## ")) {
      closeList();
      html.push(`<h3>${escapeHtml(trimmed.slice(3))}</h3>`);
      continue;
    }
    if (trimmed.startsWith("# ")) {
      closeList();
      html.push(`<h2>${escapeHtml(trimmed.slice(2))}</h2>`);
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      if (!listOpen) {
        html.push("<ul>");
        listOpen = true;
      }
      html.push(`<li>${escapeHtml(trimmed.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${escapeHtml(trimmed)}</p>`);
  }

  closeCode();
  closeList();
  return html.join("");
}

function renderReadmeModal() {
  if (!readmeModal) return "";
  const badge = readmeModal.badge || "README";
  const content = readmeModal.loading
    ? `<div class="readme-loading"><span class="spinner"></span><strong>${escapeHtml(readmeModal.loadingText || "姝ｅ湪璇诲彇鏂囨。...")}</strong></div>`
    : readmeModal.error
      ? `<div class="readme-error">${escapeHtml(readmeModal.error)}</div>`
      : `<div class="readme-markdown">${renderMarkdownContent(readmeModal.content)}</div>`;
  return `
    <div class="modal-backdrop" data-close-readme>
      <article class="readme-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(readmeModal.ariaLabel || badge)}">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">${escapeHtml(badge)}</span>
            <h3>${escapeHtml(readmeModal.title || "浜や粯璇存槑")}</h3>
            <p>${escapeHtml(readmeModal.path || "")}</p>
          </div>
          <button class="btn small" type="button" data-close-readme>鍏抽棴</button>
        </div>
        <div class="readme-modal-body">
          ${content}
        </div>
      </article>
    </div>
  `;
}

function renderVideoModal() {
  if (!videoModal) return "";
  return `
    <div class="modal-backdrop" data-close-video>
      <article class="readme-modal video-modal" role="dialog" aria-modal="true" aria-label="瑙嗛浜や粯棰勮">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">MP4</span>
            <h3>${escapeHtml(videoModal.title || "瑙嗛浜や粯")}</h3>
            <p>${escapeHtml(videoModal.path || "")}</p>
          </div>
          <button class="btn small" type="button" data-close-video>鍏抽棴</button>
        </div>
        <div class="readme-modal-body video-modal-body">
          <video class="video-modal-player" controls autoplay preload="metadata" src="${escapeHtml(videoModal.href || "")}"></video>
        </div>
      </article>
    </div>
  `;
}

function integrationConnectionStepIndex(session = null) {
  if (!session) return 1;
  const step = String(session.step || "");
  if (step === "provider_setup" || session.strategy === "oauth_admin_setup") return 1;
  if (step === "select_resource") return 3;
  if (step === "verify" || session.status === "verifying" || session.status === "needs_config") return 4;
  if (step === "complete" || session.status === "connected") return 4;
  return 2;
}

function renderIntegrationConnectionSteps(session = null) {
  const active = integrationConnectionStepIndex(session);
  const labels = ["连接平台", "确认权限", "选择账号", "自动检测"];
  return `
    <ol class="cs-connect-steps integration-connect-steps" aria-label="插件连接进度">
      ${labels.map((label, index) => {
        const stepNumber = index + 1;
        const stateClass = active >= stepNumber ? (active === stepNumber ? "active" : "done") : "";
        return `<li class="${stateClass}"><span>${active > stepNumber ? "✓" : stepNumber}</span><small>${escapeHtml(label)}</small></li>`;
      }).join("")}
    </ol>
  `;
}

function integrationConnectionPrimaryFieldNames(skillId = "", fields = []) {
  const explicit = {
    google_workspace: ["clientId", "clientSecret", "refreshToken", "delegatedUser"],
    courier_notifications: ["apiKey", "webhookUrl", "provider", "defaultRecipient"],
    cloudflare_runtime: ["apiKey", "accountId", "projectId"],
    vercel_runtime: ["accessToken", "accountId", "accountLabel"],
    netlify_runtime: ["accessToken", "projectId", "accountLabel"],
  };
  if (explicit[skillId]) return explicit[skillId];
  const required = fields.filter((field) => field.required).map((field) => field.name);
  const credentials = fields
    .filter((field) => ["password"].includes(field.type) || ["apiKey", "accessToken"].includes(field.name))
    .map((field) => field.name);
  return [...new Set([...required, ...credentials])].slice(0, 4);
}

function renderIntegrationConnectionField(field = {}, config = {}) {
  const inputType = field.type || "text";
  const value = skillConfigValue(config, field);
  const placeholder = skillConfigPlaceholder(config, field);
  const control = Array.isArray(field.options)
    ? `<select class="field skill-config-input" name="${escapeHtml(field.name)}">
        <option value="">请选择</option>
        ${field.options.map((option) => {
          const optionValue = String(option.value || "");
          return `<option value="${escapeHtml(optionValue)}" ${optionValue === value ? "selected" : ""}>${escapeHtml(option.label || optionValue)}</option>`;
        }).join("")}
      </select>`
    : field.textarea
      ? `<textarea class="field skill-config-input" name="${escapeHtml(field.name)}" rows="4" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>`
      : `<input class="field skill-config-input" name="${escapeHtml(field.name)}" type="${escapeHtml(inputType)}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off">`;
  return `
    <label class="skill-config-field">
      <span>${escapeHtml(field.label || field.name)}${field.required ? " *" : ""}</span>
      ${control}
    </label>
  `;
}

function renderIntegrationConnectionIntro(item = {}, definition = {}, plugin = {}) {
  const permissions = [
    integrationPluginDataAccessText(plugin || item),
    "只绑定当前 lamboo 账号与工作区，其他客户无法读取或调用",
    "涉及发送、部署或写入时，仍遵循任务审批与审计策略",
  ].filter(Boolean);
  return `
    <section class="cs-connect-intro">
      <div class="cs-connect-owner-summary">
        <span class="cs-connect-owner-icon">${plugin.icon || renderSkillCapabilityIcon({ category: plugin.category || item.category })}</span>
        <div>
          <strong>${item.status === "ready" ? "重新连接或检查授权" : "一键连接这项能力"}</strong>
          <p>lamboo 会优先使用官方登录或扫码。服务商未开放 OAuth 时，会带你完成一次专属凭证连接，不会把技术表单直接丢给老板。</p>
        </div>
      </div>
      <div class="cs-connect-facts">
        <article><small>预计用时</small><strong>约 1–2 分钟</strong></article>
        <article><small>需要人员</small><strong>企业或服务账号管理员</strong></article>
        <article><small>数据归属</small><strong>仅当前工作区可用</strong></article>
      </div>
      <div class="cs-connect-permissions">
        <strong>连接后会获得什么权限</strong>
        <ul>${permissions.map((permission) => `<li>${escapeHtml(permission)}</li>`).join("")}</ul>
      </div>
      <div class="integration-tenant-safety">
        <strong>账号隔离保护</strong>
        <span>本次连接事务、OAuth state、凭证引用和资源选择都由服务端绑定当前登录账号；前端无法指定或切换客户归属。</span>
      </div>
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-close-skill-config>取消</button>
        <button class="btn primary" type="button" data-integration-connect-start="${escapeHtml(item.id || plugin.configId || plugin.skillId || "")}">
          ${item.status === "ready" ? "重新连接并检测" : "开始安全连接"}
        </button>
      </div>
    </section>
  `;
}

function renderIntegrationOfficialAuthorization(session = {}) {
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge ok">官方授权</span>
        <h4>${escapeHtml(session.provider?.ownerAction || "使用官方账号登录并确认授权")}</h4>
        <p>登录、扫码和密码输入都在官方平台完成。lamboo 只接收官方返回的授权结果，不会看到你的平台登录密码。</p>
      </div>
      <div class="cs-connect-permission-card">
        <div><small>需要</small><strong>${escapeHtml(session.provider?.administrator || "平台管理员")}</strong></div>
        <div><small>预计</small><strong>${escapeHtml(session.provider?.estimate || "约 1 分钟")}</strong></div>
        <ul>${(session.provider?.permissions || []).map((permission) => `<li>${escapeHtml(permission)}</li>`).join("")}</ul>
      </div>
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-close-skill-config>稍后再说</button>
        <a class="btn primary" href="${escapeHtml(session.authorizationUrl || "#")}">前往官方平台登录 / 扫码</a>
      </div>
    </section>
  `;
}

function renderIntegrationGuidedConnection(skillId = "", definition = {}, config = {}, session = {}) {
  const fields = definition.fields || [];
  const primaryNames = new Set(integrationConnectionPrimaryFieldNames(skillId, fields));
  const primaryFields = fields.filter((field) => primaryNames.has(field.name));
  const advancedFields = fields.filter((field) => !primaryNames.has(field.name));
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge warn">引导连接</span>
        <h4>请在官方平台创建当前企业专属授权</h4>
        <p>这个服务商暂未向 lamboo 开放统一登录。打开官方平台创建一次凭证，粘贴后由 lamboo 自动保存、隔离并检测。</p>
      </div>
      <div class="cs-connect-permission-card">
        <div><small>需要</small><strong>${escapeHtml(session.provider?.administrator || "服务账号管理员")}</strong></div>
        <div><small>预计</small><strong>${escapeHtml(session.provider?.estimate || "约 2 分钟")}</strong></div>
        <ul>${(session.provider?.permissions || []).map((permission) => `<li>${escapeHtml(permission)}</li>`).join("")}</ul>
      </div>
      <form class="integration-connect-guide-form" data-integration-connect-config="${escapeHtml(session.id)}" data-skill-id="${escapeHtml(skillId)}">
        <div class="integration-connect-fields">
          ${primaryFields.map((field) => renderIntegrationConnectionField(field, config)).join("")}
        </div>
        ${advancedFields.length ? `
          <details class="cs-connect-advanced" data-detail-id="integration:${escapeHtml(skillId)}:advanced">
            <summary>高级手动接入 <span>备用账号、服务地址和可选参数</span></summary>
            <div class="skill-config-fields integration-connect-advanced-fields">
              ${advancedFields.map((field) => renderIntegrationConnectionField(field, config)).join("")}
            </div>
          </details>
        ` : ""}
        <div class="integration-connect-help">
          ${definition.setupUrl ? `<a class="btn" href="${escapeHtml(definition.setupUrl)}" target="_blank" rel="noreferrer">打开官方平台</a>` : ""}
          ${definition.docsUrl ? `<a class="btn" href="${escapeHtml(definition.docsUrl)}" target="_blank" rel="noreferrer">查看官方说明</a>` : ""}
        </div>
        <div class="modal-actions cs-connect-actions">
          <button class="btn" type="button" data-close-skill-config>取消</button>
          <button class="btn primary" type="submit" ${skillConfigModal?.saving ? "disabled" : ""}>
            ${skillConfigModal?.saving ? "正在安全保存..." : "确认授权并读取账号"}
          </button>
        </div>
      </form>
    </section>
  `;
}

function renderIntegrationOAuthAdminSetup(session = {}) {
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge warn">平台尚未开通</span>
        <h4>${escapeHtml(session.provider?.name || "该服务")}的一键登录暂不可用</h4>
        <p>这不是你的账号问题，也不需要你提供 Token。lamboo 平台尚未完成该服务的官方 OAuth 应用配置。</p>
      </div>
      <div class="cs-connect-permission-card">
        <div><small>你需要做什么</small><strong>无需操作</strong></div>
        <div><small>由谁处理</small><strong>lamboo 平台管理员</strong></div>
        <ul><li>平台完成一次配置后，所有客户都只需点击“连接”。</li><li>点击后将直接进入官方登录页，授权完成再自动回到原 Mission。</li></ul>
      </div>
      <details class="cs-connect-advanced" data-detail-id="integration-platform-setup:${escapeHtml(session.skillId || "provider")}">
        <summary>平台管理员信息 <span>普通客户无需处理</span></summary>
        <div class="integration-connect-help">
          ${session.provider?.redirectUri ? `<div class="integration-platform-callback"><small>OAuth 回调地址</small><code>${escapeHtml(session.provider.redirectUri)}</code></div>` : ""}
          ${session.provider?.setupUrl ? `<a class="btn" href="${escapeHtml(session.provider.setupUrl)}" target="_blank" rel="noreferrer">打开服务商开发者后台</a>` : ""}
          ${session.provider?.docsUrl ? `<a class="btn" href="${escapeHtml(session.provider.docsUrl)}" target="_blank" rel="noreferrer">查看官方 OAuth 文档</a>` : ""}
        </div>
      </details>
      <div class="modal-actions cs-connect-actions">
        <button class="btn primary" type="button" data-close-skill-config>关闭</button>
      </div>
    </section>
  `;
}

function renderIntegrationResourceSelection(session = {}) {
  const selected = new Set(session.selectedResourceIds || []);
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge ok">授权已确认</span>
        <h4>选择交给当前工作区使用的账号或资源</h4>
        <p>这里只显示本次授权返回的资源。未选择的账号不会被 lamboo 读取或调用，也不会分享给其他老板。</p>
      </div>
      <form data-integration-connect-resources="${escapeHtml(session.id)}">
        <div class="cs-connect-store-grid integration-resource-grid">
          ${(session.resources || []).map((resource) => `
            <label>
              <input type="checkbox" name="resourceIds" value="${escapeHtml(resource.id)}" ${checkedIf(selected.has(resource.id) || session.resources.length === 1)} />
              <span class="integration-resource-avatar">${escapeHtml(String(resource.name || "A").slice(0, 1).toUpperCase())}</span>
              <span><strong>${escapeHtml(resource.name || "已授权账号")}</strong><small>${escapeHtml(resource.externalId || "当前授权资源")}</small></span>
            </label>
          `).join("")}
        </div>
        <div class="modal-actions cs-connect-actions">
          <button class="btn" type="button" data-close-skill-config>稍后选择</button>
          <button class="btn primary" type="submit">确认资源并自动检测</button>
        </div>
      </form>
    </section>
  `;
}

function renderIntegrationConnectionVerification(session = {}) {
  const verification = session.verification || {};
  const checking = skillConfigModal?.saving || session.status === "verifying";
  return `
    <section class="cs-connect-stage cs-connect-verification">
      <div class="cs-connect-radar ${checking ? "searching" : ""}">
        <span>${checking ? '<i class="spinner"></i>' : "!"}</span>
      </div>
      <h4>${checking ? "正在自动检测连接" : "连接还需要处理"}</h4>
      <p>${escapeHtml(verification.message || skillConfigModal?.statusText || "lamboo 正在检查授权配置、账号归属和能力状态。")}</p>
      <div class="cs-connect-checks">
        <span class="${verification.configurationPresent ? "ok" : ""}">配置完整</span>
        <span class="${session.selectedResourceIds?.length ? "ok" : ""}">资源已绑定</span>
        <span class="${verification.connectionVerified ? "ok" : ""}">服务商已响应</span>
      </div>
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-integration-connect-restart="${escapeHtml(session.skillId || "")}">重新连接</button>
        <button class="btn primary" type="button" data-integration-connect-verify="${escapeHtml(session.id)}" ${checking ? "disabled" : ""}>再次检测</button>
      </div>
    </section>
  `;
}

function renderIntegrationConnectionComplete(session = {}, item = {}) {
  const selectedNames = (session.resources || [])
    .filter((resource) => (session.selectedResourceIds || []).includes(resource.id))
    .map((resource) => resource.name);
  return `
    <section class="cs-connect-stage cs-connect-complete">
      <div class="cs-connect-success">${lineIcon(`<path d="m7 12 3 3 7-7"></path><circle cx="12" cy="12" r="9"></circle>`)}</div>
      <span class="badge ok">连接完成</span>
      <h4>${escapeHtml(item.name || session.provider?.name || "插件")} 已供当前工作区使用</h4>
      <p>${escapeHtml(selectedNames.length ? `已绑定：${selectedNames.join("、")}` : session.verification?.message || "授权与资源归属已完成检测。")}</p>
      <div class="cs-connect-checks">
        <span class="ok">当前账号授权</span><span class="ok">当前工作区绑定</span><span class="ok">配置已隔离</span>
      </div>
      ${session.verification?.connectionVerified === false ? `
        <div class="integration-verification-note">当前已完成配置检查；服务商是否真实可用会在首次任务调用时继续验证，不会提前宣称外部动作成功。</div>
      ` : ""}
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-integration-connect-verify="${escapeHtml(session.id)}">再次检测</button>
        <button class="btn primary" type="button" data-close-skill-config>完成</button>
      </div>
    </section>
  `;
}

function renderIntegrationConnectionModal() {
  const skillId = skillConfigModal?.skillId || "";
  const item = findClientSkill(skillId) || {};
  const plugin = integrationPluginFromId(skillId) || {};
  const definition = getSkillConfigDefinition(skillId);
  const config = getProfile().integrations?.[skillId] || {};
  const session = skillConfigModal?.session || null;
  let content = renderIntegrationConnectionIntro(item, definition, plugin);
  if (session?.status === "select_resource" || session?.step === "select_resource") {
    content = renderIntegrationResourceSelection(session);
  } else if (session?.status === "connected" || session?.step === "complete") {
    content = renderIntegrationConnectionComplete(session, item);
  } else if (session?.strategy === "oauth_admin_setup") {
    content = renderIntegrationOAuthAdminSetup(session);
  } else if (session?.status === "verifying" || session?.status === "needs_config" || session?.step === "verify") {
    content = renderIntegrationConnectionVerification(session);
  } else if (session?.strategy === "official_oauth" && session.authorizationUrl) {
    content = renderIntegrationOfficialAuthorization(session);
  } else if (session?.strategy === "guided_setup") {
    content = renderIntegrationGuidedConnection(skillId, definition, config, session);
  }
  const statusTone = skillConfigModal?.statusTone === "ok" ? "ok" : "warn";
  return `
    <div class="modal-backdrop integration-config-backdrop" data-close-skill-config>
      <article class="readme-modal skill-config-modal integration-config-drawer integration-connect-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(definition.title)}">
        <div class="readme-modal-head">
          <div>
            <span class="badge ${item.status === "ready" || session?.status === "connected" ? "ok" : "warn"}">${escapeHtml(session?.status === "connected" ? "已连接" : item.ownerStatusLabel || "待连接")}</span>
            <h3>${escapeHtml(definition.title)}</h3>
            <p>官方授权结果只绑定当前 lamboo 账号与工作区。</p>
          </div>
          <button class="btn small" type="button" data-close-skill-config>关闭</button>
        </div>
        <div class="readme-modal-body cs-channel-config-body integration-connect-body">
          ${renderIntegrationConnectionSteps(session)}
          ${skillConfigModal?.statusText ? `
            <div class="skill-config-status ${statusTone}">
              ${skillConfigModal?.saving ? '<span class="spinner"></span>' : ""}
              <span>${escapeHtml(skillConfigModal.statusText)}</span>
            </div>
          ` : ""}
          ${content}
        </div>
      </article>
    </div>
  `;
}

function renderSkillConfigModal() {
  if (!skillConfigModal) return "";
  if (skillConfigModal.origin === "integration" && !integrationPluginFromId(skillConfigModal.skillId || "")?.systemFoundation) {
    return renderIntegrationConnectionModal();
  }
  const skillId = skillConfigModal.skillId || "";
  const billingReady = Boolean(state.billingGateway?.mainlandPayments?.enabled || state.billingGateway?.provider?.provider);
  const item = findClientSkill(skillId) || (skillId === "billing_payments"
    ? {
        id: skillId,
        name: "支付网关",
        status: billingReady ? "ready" : "needs_config",
        ownerStatusLabel: billingReady ? "已接入" : "平台配置中",
      }
    : {});
  const definition = getSkillConfigDefinition(skillId);
  const config = getProfile().integrations?.[skillId] || {};
  const fields = definition.fields || [];
  const integrationPlugin = integrationPluginFromId(skillId);
  const drawerPresentation = skillConfigModal.origin === "integration" && !integrationPlugin?.systemFoundation;
  const dataAccessText = integrationPluginDataAccessText(integrationPlugin || item);
  const statusText = skillConfigModal.statusText || definition.statusText || ownerSkillNextStep(item);
  const statusTone = skillConfigModal.statusTone || (item.status === "ready" ? "ok" : "warn");
  const resumeMission = integrationPendingResume?.missionId
    ? getMissionById(integrationPendingResume.missionId)
    : null;
  const fieldHtml = fields.map((field) => {
    const inputType = field.type || "text";
    const value = skillConfigValue(config, field);
    const placeholder = skillConfigPlaceholder(config, field);
    const control = Array.isArray(field.options)
      ? `<select class="field skill-config-input" name="${escapeHtml(field.name)}">
          <option value="">请选择</option>
          ${field.options.map((option) => {
            const optionValue = String(option.value || "");
            return `<option value="${escapeHtml(optionValue)}" ${optionValue === value ? "selected" : ""}>${escapeHtml(option.label || optionValue)}</option>`;
          }).join("")}
        </select>`
      : field.textarea
        ? `<textarea class="field skill-config-input" name="${escapeHtml(field.name)}" rows="4" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>`
        : `<input class="field skill-config-input" name="${escapeHtml(field.name)}" type="${escapeHtml(inputType)}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off">`;
    return `
      <label class="skill-config-field">
        <span>${escapeHtml(field.label || field.name)}${field.required ? " *" : ""}</span>
        ${control}
      </label>
    `;
  }).join("");
  return `
    <div class="modal-backdrop ${drawerPresentation ? "integration-config-backdrop" : ""}" data-close-skill-config>
      <article class="readme-modal skill-config-modal ${drawerPresentation ? "integration-config-drawer" : ""}" role="dialog" aria-modal="true" aria-label="${escapeHtml(definition.title)}">
        <div class="readme-modal-head">
          <div>
            <span class="badge ${statusTone === "ok" ? "ok" : "warn"}">${escapeHtml(item.ownerStatusLabel || item.status || "needs_config")}</span>
            <h3>${escapeHtml(definition.title)}</h3>
            <p>${escapeHtml(definition.summary || ownerSkillSummary(item))}</p>
          </div>
          <button class="btn small" type="button" data-close-skill-config>关闭</button>
        </div>
        <form class="readme-modal-body skill-config-body" data-skill-config-form="${escapeHtml(skillId)}">
          <div class="skill-config-scroll-content">
            <div class="skill-config-business-summary">
              <div>
                <small>连接后能做什么</small>
                <strong>${escapeHtml(ownerSkillSummary(item) || definition.summary || "让 CEO 在任务中调用这项能力。")}</strong>
              </div>
              <div>
                <small>由谁完成连接</small>
                <strong>${definition.builtIn ? "lamboo 已内置，无需客户授权" : "企业管理员或服务账号负责人"}</strong>
              </div>
              <div>
                <small>当前状态</small>
                <strong>${escapeHtml(item.status === "ready" ? "已连接，可以执行" : "尚未连接，不会执行外部动作")}</strong>
              </div>
              <div>
                <small>会读取或修改什么</small>
                <strong>${escapeHtml(dataAccessText)}</strong>
              </div>
            </div>
            ${resumeMission ? `
              <div class="skill-config-resume-note">
                <strong>完成后继续原任务</strong>
                <p>连接验证通过后，lamboo 会回到「${escapeHtml(resumeMission.title || resumeMission.goal || "当前任务")}」并从阻塞处继续执行。</p>
              </div>
            ` : ""}
            <div class="skill-config-help">
              <strong>连接说明</strong>
              <p>${escapeHtml(definition.summary || "保存服务商授权信息后，系统会先验证连接，再允许任务调用。")}</p>
              <div class="skill-config-links">
                ${definition.setupUrl ? `<a class="btn small primary" href="${escapeHtml(definition.setupUrl)}" target="_blank" rel="noreferrer">打开配置页面</a>` : ""}
                ${definition.docsUrl ? `<a class="btn small" href="${escapeHtml(definition.docsUrl)}" target="_blank" rel="noreferrer">查看官方说明</a>` : ""}
              </div>
            </div>
            ${
              definition.builtIn
                ? `<div class="skill-config-built-in"><strong>系统内置能力已接入</strong><p>这个能力不需要客户再填写第三方授权。若状态异常，请检查服务器运行环境或依赖安装。</p></div>`
                : `
                  <details class="skill-config-advanced">
                    <summary>
                      <span><strong>管理员配置</strong><small>API Key、OAuth 凭证和服务地址</small></span>
                      <em>展开填写</em>
                    </summary>
                    <div class="skill-config-fields">${fieldHtml}</div>
                  </details>
                `
            }
            <div class="skill-config-status ${statusTone === "ok" ? "ok" : "warn"}">
              ${skillConfigModal.saving ? '<span class="spinner"></span>' : ""}
              <span>${escapeHtml(statusText || "保存后会自动检查连接状态。")}</span>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-skill-config>取消</button>
            ${definition.builtIn ? "" : `<button class="btn primary" type="submit" ${busy || skillConfigModal.saving ? "disabled" : ""}>保存并连接</button>`}
          </div>
        </form>
      </article>
    </div>
  `;
}

function marketplaceSlug(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function getMarketplaceCatalogEntries() {
  return [
    {
      id: "image.pollinations",
      name: "Image Generation",
      provider: "Pollinations",
      category: "media",
      summary: "免费公网图像生成。适合原型和低风险素材，不承诺商业 SLA。",
      capabilities: ["image_generation", "visual_asset_generation", "png_output"],
      status: "ready",
      realStatus: "best_effort",
      sla: "free_best_effort",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://pollinations.ai/" },
      permissions: ["network_write"],
      requiresApproval: false,
      configSkillId: "image_generation",
    },
    {
      id: "image.comfyui.local",
      name: "Local ComfyUI Runtime",
      provider: "ComfyUI",
      category: "media",
      summary: "本地或自托管图像生成 Runtime。适合需要稳定、隐私和可控成本的商业场景。",
      capabilities: ["image_generation", "visual_asset_generation", "local_runtime"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "self_hosted",
      adapterModes: ["real", "mock"],
      source: { type: "local_scaffold", docsUrl: "https://github.com/comfyanonymous/ComfyUI" },
      permissions: ["network_write", "filesystem_write"],
      requiresApproval: true,
      configSkillId: "image_generation",
      installCandidate: {
        id: "image.comfyui.local",
        sourceType: "local_scaffold",
        provider: "ComfyUI",
        version: "pinned-by-runtime",
        permissions: ["network_write", "filesystem_write"],
        riskLevel: "local_runtime",
      },
    },
    {
      id: "web.playwright.qa",
      name: "Web App Testing",
      provider: "Playwright",
      category: "qa",
      summary: "网页、小程序和交付应用的自动验收能力。npm 安装必须使用精确版本并经过隔离 smoke test。",
      capabilities: ["webapp_testing", "browser_testing", "qa_regression"],
      status: "needs_install",
      realStatus: "install_required",
      sla: "self_hosted",
      adapterModes: ["real", "mock"],
      source: { type: "npm_package", packageName: "@playwright/test", version: "1.54.1", docsUrl: "https://playwright.dev/" },
      permissions: ["browser_automation", "filesystem_write", "network_write"],
      requiresApproval: true,
      installCandidate: {
        id: "web.playwright.qa",
        sourceType: "npm_package",
        packageName: "@playwright/test",
        version: "1.54.1",
        permissions: ["browser_automation", "filesystem_write", "network_write"],
        riskLevel: "browser_automation",
      },
    },
    {
      id: "video.remotion.renderer",
      name: "Product Video Generator",
      provider: "Remotion",
      category: "media",
      summary: "生成产品宣传视频和交付说明视频。需要本地渲染环境、超时控制和 QA 时长校验。",
      capabilities: ["video_generation", "mp4_render", "delivery_video"],
      status: "needs_install",
      realStatus: "install_required",
      sla: "self_hosted",
      adapterModes: ["real", "mock"],
      source: { type: "npm_package", packageName: "remotion", version: "4.0.321", docsUrl: "https://www.remotion.dev/" },
      permissions: ["filesystem_write", "native_binary"],
      requiresApproval: true,
      configSkillId: "remotion_video",
      installCandidate: {
        id: "video.remotion.renderer",
        sourceType: "npm_package",
        packageName: "remotion",
        version: "4.0.321",
        permissions: ["filesystem_write", "native_binary"],
        riskLevel: "media_render_runtime",
      },
    },
    {
      id: "official.shopify.customer_service",
      name: "Shopify Customer Service",
      provider: "Shopify",
      category: "commerce",
      summary: "订单、物流、商品和客服消息的官方 API 接入。必须由商家授权。",
      capabilities: ["customer_service", "orders", "logistics", "commerce_messages"],
      status: "needs_config",
      realStatus: "needs_oauth",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://shopify.dev/docs/api" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "shopify_customer_service",
    },
    {
      id: "official.douyin.open_platform",
      name: "Douyin Business Data",
      provider: "抖音开放平台 / 抖店",
      category: "commerce",
      summary: "抖音/抖店经营数据、线索和客服能力需要官方开放平台、行业权限或商家授权。",
      capabilities: ["douyin_data", "commerce_monitoring", "customer_service"],
      status: "needs_config",
      realStatus: "needs_oauth",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://developer.open-douyin.com/docs/resource/zh-CN/developer/introduction/overview" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "douyin",
    },
    {
      id: "composio_external_apps",
      name: "External App Connector",
      provider: "Composio",
      category: "automation",
      summary: "连接 CRM、项目管理、表格、客服、工单等第三方系统。需要 Composio 官方账号和 API Key。",
      capabilities: ["external_app_actions", "tool_calling", "business_automation"],
      status: "needs_config",
      realStatus: "needs_oauth",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://docs.composio.dev/" },
      permissions: ["network_write", "secret_read", "account_automation"],
      requiresApproval: true,
      configSkillId: "composio_external_apps",
    },
    {
      id: "google_workspace",
      name: "Google Workspace",
      provider: "Google",
      category: "workspace",
      summary: "Gmail、Drive、Sheets、Calendar、Docs 的官方 OAuth 接入。需要 Google Cloud OAuth 或服务账号授权。",
      capabilities: ["gmail", "drive", "sheets", "calendar", "docs", "email_delivery"],
      status: "needs_config",
      realStatus: "needs_oauth",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://developers.google.com/workspace/guides/create-credentials" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "google_workspace",
    },
    {
      id: "azure_document_intelligence",
      name: "Enterprise Document AI",
      provider: "Microsoft Azure",
      category: "documents",
      summary: "企业级 OCR、PDF 版面解析、表格抽取和混合检索。需要 Azure 资源 Endpoint 和 Key。",
      capabilities: ["document_intelligence", "ocr", "table_extraction", "hybrid_search"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://learn.microsoft.com/azure/ai-services/document-intelligence/" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "azure_document_intelligence",
    },
    {
      id: "firecrawl_web_access",
      name: "Web Search and Scrape",
      provider: "Firecrawl",
      category: "data",
      summary: "公开网页抓取、页面变化监控和网页内容抽取。需要 Firecrawl API Key。",
      capabilities: ["web_scrape", "page_monitoring", "public_web_extract"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://docs.firecrawl.dev/" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "firecrawl_web_access",
    },
    {
      id: "cloudflare_runtime",
      name: "Cloudflare Runtime",
      provider: "Cloudflare",
      category: "deployment",
      summary: "Workers、Pages、Durable Objects、定时任务和公网发布。需要 Cloudflare API Token。",
      capabilities: ["deployment", "scheduled_jobs", "edge_runtime", "public_url"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/" },
      permissions: ["network_write", "secret_read", "filesystem_write"],
      requiresApproval: true,
      configSkillId: "cloudflare_runtime",
    },
    {
      id: "vercel_runtime",
      name: "Vercel Deployment",
      provider: "Vercel",
      category: "deployment",
      summary: "将网页和小应用发布为可分享的公网地址。需要 Vercel Account Token。",
      capabilities: ["deployment", "web_app_hosting", "public_url"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://vercel.com/docs/rest-api" },
      permissions: ["network_write", "secret_read", "filesystem_write"],
      requiresApproval: true,
      configSkillId: "vercel_runtime",
    },
    {
      id: "netlify_runtime",
      name: "Netlify Deployment",
      provider: "Netlify",
      category: "deployment",
      summary: "将静态站点和 Web 应用发布为可分享的公网地址。需要 Netlify Personal Access Token。",
      capabilities: ["deployment", "static_site_hosting", "public_url"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/" },
      permissions: ["network_write", "secret_read", "filesystem_write"],
      requiresApproval: true,
      configSkillId: "netlify_runtime",
    },
    {
      id: "courier_notifications",
      name: "Multi-channel Notification",
      provider: "Courier",
      category: "workspace",
      summary: "邮件、短信、Push、企业微信、飞书、钉钉等多渠道通知。需要 Courier 或企业机器人 Webhook。",
      capabilities: ["notification_delivery", "email", "sms", "chatops"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://www.courier.com/docs/" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "courier_notifications",
    },
    {
      id: "sentry_observability",
      name: "Sentry Observability",
      provider: "Sentry",
      category: "observability",
      summary: "生产错误监控、Issue 回流、AI 调用观测和自动 bug 任务。需要 Sentry Auth Token。",
      capabilities: ["error_monitoring", "issue_feedback_loop", "qa_triage"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://docs.sentry.io/api/auth/" },
      permissions: ["network_write", "secret_read"],
      requiresApproval: true,
      configSkillId: "sentry_observability",
    },
    {
      id: "typefully_social",
      name: "Social Publishing",
      provider: "Typefully",
      category: "social",
      summary: "生成社媒内容、排程发布和管理内容队列。需要 Typefully API Key。",
      capabilities: ["social_content", "scheduled_publish", "content_queue"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "official_api",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://support.typefully.com/" },
      permissions: ["network_write", "secret_read", "account_automation"],
      requiresApproval: true,
      configSkillId: "typefully_social",
    },
    {
      id: "better_auth_identity",
      name: "Enterprise Identity",
      provider: "Better Auth",
      category: "identity",
      summary: "账号、企业空间、权限、2FA 和设备绑定。需要 Auth Secret 和应用域名配置。",
      capabilities: ["identity", "team_space", "roles", "two_factor_auth"],
      status: "needs_config",
      realStatus: "needs_config",
      sla: "self_hosted",
      adapterModes: ["real", "mock"],
      source: { type: "api_provider", docsUrl: "https://www.better-auth.com/docs" },
      permissions: ["secret_read", "filesystem_write"],
      requiresApproval: true,
      configSkillId: "better_auth_identity",
    },
  ];
}

function marketplaceEntryFromSkill(skill) {
  const id = skill.id || skill.skillId || marketplaceSlug(skill.name);
  const definition = getSkillConfigDefinition(id);
  const config = getProfile().integrations?.[id] || {};
  const configured = skill.status === "ready" || config.status === "connected";
  const needsConfig = skill.status === "needs_config" || definition.fields?.length;
  const sourceType = definition.builtIn ? "first_party" : "api_provider";
  return {
    id,
    name: skill.name || definition.title || id,
    provider: skill.provider || definition.provider || "lamboo",
    category: skill.category || "core",
    summary: definition.summary || ownerSkillSummary(skill),
    capabilities: skill.capabilities || skill.actions || [id],
    status: configured ? "ready" : needsConfig ? "needs_config" : (skill.status || "mock_only"),
    realStatus: configured ? "real_ready" : needsConfig ? "needs_config" : "mock_only",
    sla: configured ? "configured_api" : "requires_setup",
    adapterModes: skill.adapterModes || ["mock", "real"],
    source: { type: sourceType, docsUrl: definition.docsUrl || definition.setupUrl || "" },
    permissions: skill.permissions || (definition.builtIn ? [] : ["network_write", "secret_read"]),
    requiresApproval: !definition.builtIn,
    configSkillId: id,
    installed: true,
    installAction: configured ? "manage" : "connect",
    connection: skill.connection || null,
  };
}

function mergeMarketplaceEntries(skillEntries, catalogEntries) {
  const map = new Map();
  [...skillEntries, ...catalogEntries].forEach((entry) => {
    const existing = map.get(entry.id) || {};
    map.set(entry.id, {
      ...existing,
      ...entry,
      capabilities: entry.capabilities || existing.capabilities || [],
      installed: entry.installed ?? existing.installed ?? !["needs_install", "installable", "discoverable"].includes(entry.status),
    });
  });
  return Array.from(map.values()).sort((a, b) => {
    return String(a.name).localeCompare(String(b.name));
  });
}

function getSkillMarketplaceEntries() {
  const skillEntries = (state.skillCapabilities || []).map(marketplaceEntryFromSkill);
  const serverCatalog = Array.isArray(state.pluginMarketplaceCatalog) ? state.pluginMarketplaceCatalog : [];
  const catalogEntries = serverCatalog.length
    ? serverCatalog
    : getMarketplaceCatalogEntries();
  return mergeMarketplaceEntries(skillEntries, catalogEntries);
}

function getSkillMarketplaceEntry(id) {
  return getSkillMarketplaceEntries().find((entry) => entry.id === id) || null;
}

function marketplaceFilteredEntries() {
  const entries = getSkillMarketplaceEntries();
  const filter = skillMarketplaceFilter || "all";
  const query = String(skillMarketplaceQuery || "").trim().toLowerCase();
  return entries.filter((entry) => {
    const matchesQuery = !query || [entry.id, entry.name, entry.provider, entry.summary, ...(entry.capabilities || [])]
      .some((value) => String(value || "").toLowerCase().includes(query));
    if (!matchesQuery) return false;
    if (filter === "all") return true;
    if (filter === "configured") return entry.status === "ready";
    if (filter === "installed") return entry.installed !== false && !["needs_install", "installable", "discoverable"].includes(entry.status);
    if (filter === "needs_config") return entry.status === "needs_config" || entry.realStatus === "needs_oauth";
    if (filter === "installable") return entry.installable === true || entry.status === "installable" || entry.installCandidate;
    if (filter === "mock_only") return entry.realStatus === "mock_only";
    return entry.category === filter;
  });
}

function marketplaceEntryForTarget(target = "") {
  const key = String(target || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!key) return null;
  return getSkillMarketplaceEntries().find((entry) => {
    const values = [entry.id, entry.name, entry.provider, ...(entry.capabilities || [])]
      .map((value) => String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_"));
    return values.includes(key) || values.some((value) => value && (key.includes(value) || value.includes(key)));
  }) || null;
}

function marketplaceStatusLabel(entry) {
  if (entry.realStatus === "best_effort") return "Best Effort";
  if (entry.status === "ready" || entry.realStatus === "real_ready") return "已可用";
  if (entry.status === "discoverable" || entry.realStatus === "not_available") return "尚未接入";
  if (entry.status === "disabled_by_policy" || entry.realStatus === "policy_blocked") return "工作区已禁用";
  if (entry.status === "installable") return "可安装";
  if (entry.status === "installing") return "安装中";
  if (entry.status === "verifying") return "验证中";
  if (entry.status === "needs_verification" || entry.realStatus === "provider_preflight_required") return "已授权 · 待验证";
  if (entry.realStatus === "runtime_registration_required") return "已安装 · 待注册";
  if (entry.status === "error") return "运行异常";
  if (entry.realStatus === "needs_oauth") return "需官方授权";
  if (entry.status === "needs_config" || entry.realStatus === "needs_config") return "需配置";
  if (entry.status === "needs_install" || entry.realStatus === "install_required") return "需安装";
  if (entry.realStatus === "best_effort") return "Best Effort";
  return "仅测试";
}

function marketplaceStatusTone(entry) {
  if (entry.realStatus === "best_effort") return "warn";
  if (entry.status === "ready" || entry.realStatus === "real_ready") return "ok";
  if (entry.status === "disabled_by_policy" || entry.realStatus === "policy_blocked") return "blocked";
  if (["installable", "installing", "verifying", "needs_install", "needs_config", "needs_auth", "needs_verification"].includes(entry.status) || ["needs_oauth", "provider_preflight_required"].includes(entry.realStatus)) return "warn";
  return "blocked";
}

function marketplaceSourceText(entry) {
  const source = entry.source || {};
  if (entry.status === "discoverable" || entry.realStatus === "not_available") return "生态目录（暂无已验证安装源）";
  if (source.type === "skill_package") return `Skill Package: ${source.publisher || entry.provider || "-"} / ${source.packageFormat || "bundle"}`;
  if (source.type === "npm_package") return `npm: ${source.packageName || entry.installCandidate?.packageName || "-"} @ ${source.version || entry.installCandidate?.version || "未锁定"}`;
  if (source.type === "github_repo") return `GitHub: ${source.repo || entry.installCandidate?.githubRepo || "-"} @ ${(source.commitSha || entry.installCandidate?.commitSha || "未锁定").slice(0, 12)}`;
  if (source.type === "api_provider") return "官方 API / 服务商授权";
  if (source.type === "local_scaffold") return "本地 Runtime / 自托管";
  if (source.type === "first_party") return "系统内置";
  if (source.type === "community_registry") return `社区插件 · ${entry.provider || "已验证发布者"}`;
  if (source.type === "private_plugin_registry") return `企业私有插件 · 仅当前组织/工作区可见`;
  return source.type || "未知来源";
}

function marketplaceSlaText(entry) {
  const sla = entry.sla || "";
  if (sla === "free_best_effort") return "免费公网能力：只适合原型，不承诺商用 SLA";
  if (sla === "self_hosted") return "可自托管：可做商业 SLA、重试和监控";
  if (sla === "official_api") return "官方 API：稳定性取决于平台授权和服务等级";
  if (sla === "configured_api") return "已配置：按当前账号授权运行";
  return "未达到生产 SLA";
}

function marketplacePinText(entry) {
  const source = entry.source || {};
  const candidate = entry.installCandidate || {};
  if (["community_registry", "private_plugin_registry"].includes(source.type)) {
    return entry.installPackage?.integrity ? `${entry.installPackage.version || entry.latestVersion || ""} · 已签名并锁定 SHA-256` : "缺少发布包完整性记录";
  }
  if (source.type === "skill_package" || candidate.sourceType === "skill_package") {
    const sha = candidate.sha256 || source.sha256 || candidate.packageProtocol?.sha256 || source.packageProtocol?.sha256 || "";
    const integrity = candidate.integrity || source.integrity || candidate.packageProtocol?.integrity || source.packageProtocol?.integrity || "";
    return sha ? `SHA-256 ${sha.slice(0, 12)}` : integrity ? "Integrity 已记录" : "缺少包摘要";
  }
  if (source.type === "npm_package" || candidate.sourceType === "npm_package") {
    return candidate.version || source.version ? `精确版本 ${candidate.version || source.version}` : "缺少 npm 精确版本";
  }
  if (source.type === "github_repo" || candidate.sourceType === "github_repo") {
    const sha = candidate.commitSha || source.commitSha || "";
    return /^[a-f0-9]{40}$/i.test(sha) ? `Commit ${sha.slice(0, 12)}` : "缺少 40 位 commit SHA";
  }
  return "不需要外部代码版本锁";
}

function marketplacePackageProtocolText(entry) {
  const source = entry.source || {};
  const candidate = entry.installCandidate || {};
  const protocol = candidate.packageProtocol || source.packageProtocol || source || {};
  const sourceType = candidate.sourceType || source.type || "";
  if (sourceType !== "skill_package") return "非包安装";
  const hasDigest = Boolean(protocol.sha256 || protocol.integrity || candidate.sha256 || candidate.integrity);
  const hasSignature = Boolean(protocol.signature || candidate.signature);
  const publisher = protocol.publisher || candidate.publisher || source.publisher || "";
  if (hasDigest && hasSignature && publisher) return "摘要、签名、发布方已记录";
  const missing = [
    hasDigest ? "" : "摘要",
    hasSignature ? "" : "签名",
    publisher ? "" : "发布方",
  ].filter(Boolean);
  return `缺少${missing.join(" / ")}`;
}

function marketplacePackageFormatText(entry) {
  const source = entry.source || {};
  const candidate = entry.installCandidate || {};
  const protocol = candidate.packageProtocol || source.packageProtocol || source || {};
  const sourceType = candidate.sourceType || source.type || "";
  if (sourceType !== "skill_package") return "不适用";
  const format = protocol.packageFormat || candidate.packageFormat || source.packageFormat || "未声明";
  const supported = ["skill-bundle-json", "skill-manifest-json"].includes(format);
  return supported ? `${format} · 可解析` : `${format} · 需 Runtime 适配`;
}

function marketplaceSecurityText(entry) {
  const permissions = entry.permissions || [];
  const highRisk = permissions.filter((item) => ["secret_read", "shell_exec", "payment_write", "native_binary"].includes(item));
  const source = entry.source || {};
  const candidate = entry.installCandidate || {};
  const sourceType = candidate.sourceType || source.type || "";
  if (highRisk.length) return `高风险权限 ${highRisk.join(" / ")}`;
  if (sourceType === "skill_package" && marketplacePackageProtocolText(entry).startsWith("缺少")) return "包协议不完整，禁止生产安装";
  if (sourceType === "npm_package" || sourceType === "github_repo" || sourceType === "skill_package") return "需审批后隔离执行";
  return "低风险或系统内置";
}

function marketplaceInstallStageText(entry) {
  const source = entry.source || {};
  const candidate = entry.installCandidate || {};
  const sourceType = candidate.sourceType || source.type || "";
  const installable = Boolean(entry.installCandidate && ["npm_package", "github_repo", "skill_package", "local_scaffold"].includes(sourceType));
  if (!installable) return entry.status === "ready" ? "已可用" : "无需 Runtime 安装";
  const approval = marketplaceApprovalForEntry(entry);
  const approvedApproval = marketplaceApprovalForEntry(entry, "approved");
  const isolatedRun = marketplaceLatestToolRunForEntry(entry, "skill_runtime:isolated_install");
  const isolatedStatus = isolatedRun?.output?.status || isolatedRun?.status || "";
  if (!approval) return "待创建审批";
  if (String(approval.status || "").toLowerCase() === "pending") return "等待老板确认";
  if (!approvedApproval) return marketplaceStatusText(approval.status);
  if (!approvedApproval.realInstallApproved) return "待真实安装许可";
  if (!isolatedRun) return "待隔离安装";
  return marketplaceStatusText(isolatedStatus);
}

function marketplaceRollbackText(entry) {
  if (entry.rollbackAvailable) return `可回滚到上一个已验证版本`;
  const rollbackSnapshotId = marketplaceRollbackSnapshotId(entry);
  const rollbackRun = marketplaceLatestToolRunForEntry(entry, "skill_runtime:rollback");
  if (rollbackRun) return `最近回滚：${marketplaceStatusText(rollbackRun.output?.status || rollbackRun.status || "")}`;
  if (rollbackSnapshotId) return `可回滚：${rollbackSnapshotId}`;
  return "暂无回滚快照";
}

function marketplaceRiskChecklist(entry) {
  const source = entry.source || {};
  const candidate = entry.installCandidate || {};
  const sourceType = candidate.sourceType || source.type || "";
  const protocolText = marketplacePackageProtocolText(entry);
  const formatText = marketplacePackageFormatText(entry);
  const approval = marketplaceApprovalForEntry(entry);
  const rollbackSnapshotId = marketplaceRollbackSnapshotId(entry);
  const securityText = marketplaceSecurityText(entry);
  return [
    {
      label: "包格式",
      tone: sourceType === "skill_package" && !formatText.includes("可解析") ? "warn" : "ok",
      detail: formatText,
    },
    {
      label: "包协议",
      tone: sourceType === "skill_package" && protocolText.startsWith("缺少") ? "blocked" : "ok",
      detail: protocolText,
    },
    {
      label: "权限",
      tone: securityText.includes("高风险") || securityText.includes("禁止") ? "blocked" : "ok",
      detail: securityText,
    },
    {
      label: "审批",
      tone: approval ? marketplaceStatusToneFromValue(approval.status) : (entry.installCandidate ? "warn" : "ok"),
      detail: approval ? marketplaceStatusText(approval.status) : (entry.installCandidate ? "尚未创建审批" : "无需安装审批"),
    },
    {
      label: "回滚",
      tone: rollbackSnapshotId ? "ok" : (entry.installCandidate ? "warn" : "neutral"),
      detail: marketplaceRollbackText(entry),
    },
  ];
}

function marketplaceCanRequestApproval(entry) {
  const candidate = entry.installCandidate || {};
  if (!candidate.id) return false;
  if (candidate.sourceType === "skill_package") {
    const protocol = candidate.packageProtocol || candidate;
    const hasDigest = Boolean(protocol.sha256 || protocol.integrity);
    return Boolean(candidate.packageUrl && protocol.publisher && protocol.signature && hasDigest);
  }
  if (candidate.sourceType === "npm_package") return Boolean(candidate.packageName && /^\d+\.\d+\.\d+/.test(candidate.version || ""));
  if (candidate.sourceType === "github_repo") return Boolean(candidate.githubRepo && /^[a-f0-9]{40}$/i.test(candidate.commitSha || ""));
  return true;
}

function renderMarketplacePill(text, tone = "neutral") {
  return `<span class="marketplace-pill ${escapeHtml(tone)}">${escapeHtml(text)}</span>`;
}

function setSkillMarketplaceNotice(tone, title, detail = "", meta = {}) {
  skillMarketplaceNotice = {
    tone: tone || "neutral",
    title: title || "",
    detail: detail || "",
    meta: meta || {},
  };
}

function marketplaceShortTime(value) {
  if (!value) return "-";
  return String(value).slice(0, 16).replace("T", " ");
}

function marketplaceEntryCapabilityKeys(entry = {}) {
  const candidate = entry.installCandidate || {};
  return Array.from(new Set([
    entry.id,
    candidate.id,
    candidate.capability,
    ...(entry.capabilities || []),
  ].filter(Boolean).map((item) => String(item).toLowerCase())));
}

function marketplaceMatchesEntry(entry = {}, value = "") {
  const text = String(value || "").toLowerCase();
  if (!text) return false;
  return marketplaceEntryCapabilityKeys(entry).includes(text);
}

function marketplaceApprovalForEntry(entry = {}, status = "") {
  const approvals = Array.isArray(state?.skillInstallApprovals) ? state.skillInstallApprovals : [];
  const expectedStatus = String(status || "").toLowerCase();
  return approvals.find((approval) => {
    const currentStatus = String(approval?.status || "").toLowerCase();
    if (expectedStatus && currentStatus !== expectedStatus) return false;
    return marketplaceMatchesEntry(entry, approval?.capability)
      || marketplaceMatchesEntry(entry, approval?.candidate?.id)
      || marketplaceMatchesEntry(entry, approval?.candidate?.capability);
  }) || null;
}

function marketplaceLatestToolRunForEntry(entry = {}, toolName = "") {
  const runs = Array.isArray(state?.toolRuns) ? state.toolRuns : [];
  return runs.find((run) => {
    if (String(run?.tool || "") !== toolName) return false;
    const input = run.input || {};
    const output = run.output || {};
    const plan = output.plan || {};
    return marketplaceMatchesEntry(entry, input.skillId)
      || marketplaceMatchesEntry(entry, input.id)
      || marketplaceMatchesEntry(entry, input.capability)
      || marketplaceMatchesEntry(entry, output.skillId)
      || marketplaceMatchesEntry(entry, output.capability)
      || marketplaceMatchesEntry(entry, output.installResult?.manifest?.id)
      || marketplaceMatchesEntry(entry, plan.capability)
      || marketplaceMatchesEntry(entry, plan.candidate?.capability);
  }) || null;
}

function marketplaceStatusText(status = "") {
  const value = String(status || "").toLowerCase();
  if (value === "approved") return "已批准";
  if (value === "pending") return "待批准";
  if (value === "rejected") return "已拒绝";
  if (value === "completed") return "已完成";
  if (value === "blocked") return "已阻塞";
  if (value === "planned") return "计划已生成";
  if (value === "installed") return "已安装";
  if (value === "already_installed") return "已存在";
  if (value === "rolled_back") return "已回滚";
  if (value === "failed") return "失败";
  if (value === "smoke_failed") return "Smoke 失败";
  return status || "未执行";
}

function marketplaceStatusToneFromValue(status = "") {
  const value = String(status || "").toLowerCase();
  if (["approved", "completed", "planned", "installed", "already_installed", "rolled_back"].includes(value)) return "ok";
  if (["pending", "needs_manifest", "smoke_failed"].includes(value)) return "warn";
  if (["rejected", "blocked", "failed"].includes(value)) return "blocked";
  return "neutral";
}

function marketplaceRecommendationForEntry(entry = {}) {
  const recommendations = Array.isArray(state?.pluginOrchestration?.recommendations)
    ? state.pluginOrchestration.recommendations
    : [];
  return recommendations.find((item) => item.pluginId === entry.id) || null;
}

function marketplacePricingText(entry = {}) {
  const pricing = entry.pricing || {};
  const model = String(pricing.model || "free");
  if (model === "free") return "免费";
  const amount = Number(pricing.unitPriceMinor || 0) / 100;
  const currency = pricing.currency || "CNY";
  const unit = pricing.unit || (model === "subscription" ? "工作区/月" : "次");
  return `${currency} ${amount.toFixed(2)} / ${unit}`;
}

function marketplaceProviderHealthText(entry = {}) {
  const recommendation = marketplaceRecommendationForEntry(entry);
  const health = recommendation?.health || {};
  if (!health.sampleSize) return "尚无真实调用样本";
  if (health.status === "circuit_open") return "服务暂时熔断，自动选择替代 Provider";
  return `近 ${health.sampleSize} 次成功率 ${Math.round(Number(health.successRate || 0) * 100)}%${health.averageLatencyMs ? ` · 平均 ${health.averageLatencyMs}ms` : ""}`;
}

function marketplaceFallbackProviderText(entry = {}) {
  const effective = Array.isArray(state?.pluginRuntimeLayers?.effectiveCapabilities)
    ? state.pluginRuntimeLayers.effectiveCapabilities
    : [];
  const declared = new Set((entry.capabilities || []).map((item) => String(item || "").trim().toLowerCase()));
  const providers = effective.filter((candidate) => (
    candidate.providerId !== entry.id
    && declared.has(String(candidate.id || "").trim().toLowerCase())
  ));
  return providers.length
    ? providers.slice(0, 3).map((item) => item.providerName || item.providerId).join(" / ")
    : "当前没有通过验证的同能力备用 Provider";
}

function marketplaceRollbackSnapshotId(entry = {}) {
  const isolatedRun = marketplaceLatestToolRunForEntry(entry, "skill_runtime:isolated_install");
  const isolated = isolatedRun?.output || {};
  return isolated.installResult?.rollback?.id
    || isolated.record?.rollback?.id
    || isolated.rollback?.id
    || isolated.installResult?.lock?.rollbackId
    || "";
}

function renderMarketplaceNotice() {
  if (!skillMarketplaceNotice) return "";
  const tone = skillMarketplaceNotice.tone || "neutral";
  return `
    <div class="marketplace-notice ${escapeHtml(tone)}">
      <strong>${escapeHtml(skillMarketplaceNotice.title || "")}</strong>
      ${skillMarketplaceNotice.detail ? `<span>${escapeHtml(skillMarketplaceNotice.detail)}</span>` : ""}
    </div>
  `;
}

function renderMarketplaceGovernance(entry) {
  const approval = marketplaceApprovalForEntry(entry);
  const approvedApproval = marketplaceApprovalForEntry(entry, "approved");
  const realInstallApproved = Boolean(approvedApproval?.realInstallApproved);
  const isolatedRun = marketplaceLatestToolRunForEntry(entry, "skill_runtime:isolated_install");
  const rollbackRun = marketplaceLatestToolRunForEntry(entry, "skill_runtime:rollback");
  const isolated = isolatedRun?.output || {};
  const isolatedStatus = isolated.status || isolatedRun?.status || "";
  const rollback = rollbackRun?.output || {};
  const rollbackStatus = rollback.status || rollbackRun?.status || "";
  const installLog = isolated.installLog || isolated.plan?.installLog || {};
  const plan = isolated.plan || {};
  const lockPath = isolated.installResult?.lockPath || isolated.lockPath || "";
  const recordPath = isolated.installResult?.recordPath || "";
  const smokeStatus = isolated.installResult?.smoke?.status || isolated.smoke?.status || (isolatedStatus === "planned" ? "dry_run" : "");
  const rollbackSnapshotId = marketplaceRollbackSnapshotId(entry);
  const rows = [
    {
      label: "审批",
      status: approval ? marketplaceStatusText(approval.status) : "未创建",
      tone: approval ? marketplaceStatusToneFromValue(approval.status) : "neutral",
      detail: approval
        ? `${approval.autoApproved ? "策略自动批准" : approval.approvedBy || approval.requestedBy || "CEO 浮窗审批"} · ${marketplaceShortTime(approval.approvedAt || approval.requestedAt)}`
        : "外部 Runtime 安装前必须先创建审批。",
    },
    {
      label: "真实执行",
      status: realInstallApproved ? "已允许" : "未允许",
      tone: realInstallApproved ? "ok" : "warn",
      detail: realInstallApproved
        ? `真实安装许可已记录 · ${marketplaceShortTime(approvedApproval.realInstallApprovedAt || approvedApproval.approvedAt)}`
        : approvedApproval ? "已能生成隔离计划；真实 npm/GitHub 安装还需要二次许可。" : "等待审批通过后再决定是否允许真实安装。",
    },
    {
      label: "隔离安装",
      status: isolatedRun ? marketplaceStatusText(isolatedStatus) : "未执行",
      tone: isolatedRun ? marketplaceStatusToneFromValue(isolatedStatus) : "neutral",
      detail: isolatedRun
        ? (isolated.message || installLog.code || isolated.code || plan.workspaceDir || "隔离工作区已记录。")
        : approvedApproval ? "已批准，可以生成隔离安装计划。" : "等待审批通过后生成计划。",
    },
    {
      label: "版本锁 / Smoke",
      status: lockPath || smokeStatus ? "已记录" : "待生成",
      tone: lockPath || smokeStatus ? "ok" : "neutral",
      detail: lockPath || recordPath || smokeStatus
        ? [lockPath ? "lock 已生成" : "", recordPath ? "install record 已生成" : "", smokeStatus ? `smoke: ${smokeStatus}` : ""].filter(Boolean).join(" · ")
        : "真实安装后必须生成 lock、install record 和 smoke test 结果。",
    },
    {
      label: "回滚",
      status: rollbackRun ? marketplaceStatusText(rollbackStatus) : "无记录",
      tone: rollbackRun ? marketplaceStatusToneFromValue(rollbackStatus) : "neutral",
      detail: rollbackRun
        ? (rollback.reason || rollback.code || rollback.rollbackId || "回滚动作已记录。")
        : rollbackSnapshotId ? `可回滚快照：${rollbackSnapshotId}` : "只有存在 rollback snapshot 时才允许回滚。",
    },
  ];
  return `
    <div class="marketplace-governance">
      <div class="marketplace-governance-head">
        <strong>Runtime 治理状态</strong>
        <small>审批、沙箱、版本锁、Smoke 和回滚必须可追踪。</small>
      </div>
      ${rows.map((row) => `
        <div class="marketplace-governance-row">
          <span>${escapeHtml(row.label)}</span>
          <strong class="${escapeHtml(row.tone)}">${escapeHtml(row.status)}</strong>
          <small>${escapeHtml(row.detail || "")}</small>
        </div>
      `).join("")}
    </div>
  `;
}

function renderSkillMarketplaceCard(entry, selected) {
  const catalogOnly = entry.status === "discoverable" || entry.realStatus === "not_available";
  const policyBlocked = entry.status === "disabled_by_policy" || entry.realStatus === "policy_blocked" || entry.policy?.enabled === false;
  const needsInstall = entry.installable === true && entry.installed === false;
  const needsConnection = !catalogOnly && !needsInstall && (
    entry.installAction === "connect"
    || entry.status === "needs_config"
    || entry.status === "needs_verification"
    || entry.realStatus === "needs_oauth"
    || entry.realStatus === "provider_preflight_required"
  );
  const recommendation = marketplaceRecommendationForEntry(entry);
  const action = policyBlocked
    ? `<button class="marketplace-install-button unavailable" type="button" data-skill-market-select="${escapeHtml(entry.id)}">策略已禁用</button>`
    : catalogOnly
    ? `<button class="marketplace-install-button unavailable" type="button" data-skill-market-select="${escapeHtml(entry.id)}">尚未接入</button>`
    : needsInstall
    ? (entry.installCandidate
        ? `<button class="marketplace-install-button" type="button" data-skill-market-select="${escapeHtml(entry.id)}">安装</button>`
        : `<button class="marketplace-install-button" type="button" ${entry.source?.type === "community_registry" || entry.source?.type === "private_plugin_registry" ? `data-published-plugin-install="${escapeHtml(entry.id)}"` : `data-marketplace-install="${escapeHtml(entry.id)}"`} ${busy ? "disabled" : ""}>安装</button>`)
    : needsConnection
      ? `<button class="marketplace-install-button secondary" type="button" data-marketplace-connect-plugin="${escapeHtml(entry.id)}">连接</button>`
      : `<button class="marketplace-more-button" type="button" data-skill-market-select="${escapeHtml(entry.id)}" aria-label="管理 ${escapeHtml(entry.name)}">•••</button>`;
  return `
    <article class="marketplace-card ${selected ? "selected" : ""}" data-marketplace-entry-search="${escapeHtml(entry.id)}">
      <button class="marketplace-card-open" type="button" data-skill-market-select="${escapeHtml(entry.id)}">
        ${renderMarketplacePluginIcon(entry)}
        <span class="marketplace-card-main">
          <strong>${escapeHtml(entry.name)}${recommendation?.recommended ? `<em class="marketplace-recommended-badge">为当前任务推荐</em>` : ""}</strong>
          <small>${escapeHtml(entry.summary || entry.provider || "")}</small>
        </span>
      </button>
      ${action}
    </article>
  `;
}

function marketplaceMcpSummary(entry = {}) {
  const registrations = state.pluginRuntimeLayers?.mcp?.registrations || [];
  const pluginRegistrations = registrations.filter((item) => item.pluginId === entry.id);
  const ready = pluginRegistrations.filter((item) => item.status === "ready");
  const toolCount = ready.reduce((total, item) => total + (item.tools || []).length, 0);
  if (!pluginRegistrations.length) return { status: "未声明 MCP", detail: "当前插件使用原生或 API Runtime", tone: "neutral" };
  if (ready.length) return { status: `${ready.length} 个服务已注册`, detail: `${toolCount} 个可调用工具`, tone: "ok" };
  const needsConfig = pluginRegistrations.some((item) => item.status === "needs_config");
  return {
    status: needsConfig ? "MCP 待连接" : "MCP 注册受阻",
    detail: pluginRegistrations.map((item) => item.message || item.code || item.status).filter(Boolean).join("；"),
    tone: "blocked",
  };
}

function renderSkillMarketplaceDetail(entry) {
  if (!entry) return "";
  const canApproval = marketplaceCanRequestApproval(entry);
  const approvedApproval = marketplaceApprovalForEntry(entry, "approved");
  const pendingApproval = marketplaceApprovalForEntry(entry, "pending");
  const realInstallApproved = Boolean(approvedApproval?.realInstallApproved);
  const sourceType = entry.installCandidate?.sourceType || entry.source?.type || "";
  const showInstallControls = Boolean(entry.installCandidate && ["npm_package", "github_repo", "skill_package", "local_scaffold"].includes(sourceType));
  const configSkillId = entry.configSkillId || entry.id;
  const permissions = entry.permissions || [];
  const capabilities = entry.capabilities || [];
  const riskChecklist = marketplaceRiskChecklist(entry);
  const catalogOnly = entry.status === "discoverable" || entry.realStatus === "not_available";
  const connectionRequirement = entry.status === "ready"
    ? "当前已可用，无需额外操作"
    : catalogOnly
      ? "Lamboo 尚无已验证的安装包或 Runtime Adapter"
      : entry.status === "needs_install" || entry.status === "installable"
      ? "需要管理员批准安装并完成安全检查"
      : entry.status === "needs_verification" || entry.realStatus === "provider_preflight_required"
        ? "官方账号已授权，需要选择资源并通过真实服务商预检"
        : "需要企业管理员完成官方账号授权或服务配置";
  const dataAccessText = integrationPluginDataAccessText(entry);
  const policyBlocked = entry.status === "disabled_by_policy" || entry.realStatus === "policy_blocked" || entry.policy?.enabled === false;
  const mcp = marketplaceMcpSummary(entry);
  const registryManaged = ["community_registry", "private_plugin_registry"].includes(entry.source?.type);
  const versionUpdateAvailable = registryManaged && entry.installed && entry.latestVersion && entry.installedVersion && entry.latestVersion !== entry.installedVersion;
  const recommendation = marketplaceRecommendationForEntry(entry);
  const paid = entry.pricing?.requiresCheckout === true;
  return `
    <section class="marketplace-detail">
      <div class="marketplace-detail-head">
        ${renderMarketplacePluginIcon(entry, "marketplace-detail-icon")}
        <div>
          <h3>${escapeHtml(entry.name)}</h3>
          <p>${escapeHtml(entry.summary || "")}</p>
        </div>
        ${renderMarketplacePill(marketplaceStatusLabel(entry), marketplaceStatusTone(entry))}
      </div>
      ${renderMarketplaceNotice()}
      <div class="marketplace-business-summary">
        <div><small>能为企业完成什么</small><strong>${escapeHtml(entry.summary || capabilities.slice(0, 3).join(" / ") || "-")}</strong></div>
        <div><small>连接前需要</small><strong>${escapeHtml(connectionRequirement)}</strong></div>
        <div><small>当前可用性</small><strong>${escapeHtml(marketplaceStatusLabel(entry))}</strong></div>
        <div><small>会读取或修改什么</small><strong>${escapeHtml(dataAccessText)}</strong></div>
        <div><small>工作区策略</small><strong>${escapeHtml(policyBlocked ? "已禁用，CEO 不可安装或调用" : `已允许 · ${entry.policy?.approvalMode === "request" ? "每次请求批准" : "按权限委托"}`)}</strong></div>
        <div><small>MCP Runtime</small><strong>${escapeHtml(`${mcp.status} · ${mcp.detail}`)}</strong></div>
        <div><small>为什么推荐</small><strong>${escapeHtml(recommendation?.reason || "当前 Mission 没有声明对该能力的需求")}</strong></div>
        <div><small>价格与权益</small><strong>${escapeHtml(marketplacePricingText(entry))}</strong></div>
        <div><small>Provider 健康</small><strong>${escapeHtml(marketplaceProviderHealthText(entry))}</strong></div>
        <div><small>失败时备用</small><strong>${escapeHtml(marketplaceFallbackProviderText(entry))}</strong></div>
      </div>
      ${catalogOnly ? `
        <div class="marketplace-capability-boundary">
          <strong>这不是当前可用能力</strong>
          <p>这里展示的是生态目录。只有出现真实安装源、完成安装与账号授权，并通过 Runtime Smoke Test 后，CEO 才能在任务中调用它。</p>
        </div>
      ` : ""}
      <div class="marketplace-actions primary-actions">
        ${paid ? `<button class="btn primary" type="button" data-marketplace-quote="${escapeHtml(entry.id)}">查看报价</button>` : ""}
        ${policyBlocked ? "" : catalogOnly ? `<button class="btn" type="button" disabled>尚未接入，不能安装</button>` : configSkillId ? `<button class="btn primary" type="button" data-marketplace-config="${escapeHtml(configSkillId)}">${entry.status === "ready" ? "管理连接" : entry.status === "needs_verification" ? "完成验证" : "开始连接"}</button>` : ""}
        <button class="btn ${policyBlocked ? "primary" : ""}" type="button" data-workspace-plugin-policy="${escapeHtml(entry.id)}" data-plugin-policy-effect="${policyBlocked ? "allow" : "deny"}">${policyBlocked ? "允许在工作区使用" : "在工作区禁用"}</button>
        ${showInstallControls ? `<button class="btn" type="button" data-marketplace-approval="${escapeHtml(entry.id)}" ${canApproval && !busy ? "" : "disabled"}>${pendingApproval ? "审批待确认" : approvedApproval ? "重新创建审批" : "创建安装审批"}</button>` : ""}
        ${versionUpdateAvailable ? `<button class="btn primary" type="button" data-published-plugin-update="${escapeHtml(entry.id)}">升级到 ${escapeHtml(entry.latestVersion)}</button>` : ""}
        ${registryManaged && entry.rollbackAvailable ? `<button class="btn" type="button" data-published-plugin-rollback="${escapeHtml(entry.id)}">回滚上一版本</button>` : ""}
      </div>
      <details class="marketplace-technical-details">
        <summary>
          <span><strong>高级技术信息</strong><small>权限、版本锁、安全审查、回滚与安装记录</small></span>
          <em>展开查看</em>
        </summary>
        <div class="marketplace-detail-grid production-grid">
          <div><small>能力</small><strong>${escapeHtml(capabilities.slice(0, 3).join(" / ") || "-")}</strong></div>
          <div><small>来源</small><strong>${escapeHtml(marketplaceSourceText(entry))}</strong></div>
          <div><small>版本锁</small><strong>${escapeHtml(marketplacePinText(entry))}</strong></div>
          <div><small>包格式</small><strong>${escapeHtml(marketplacePackageFormatText(entry))}</strong></div>
          <div><small>包校验</small><strong>${escapeHtml(marketplacePackageProtocolText(entry))}</strong></div>
          <div><small>安装阶段</small><strong>${escapeHtml(marketplaceInstallStageText(entry))}</strong></div>
          <div><small>安全审查</small><strong>${escapeHtml(marketplaceSecurityText(entry))}</strong></div>
          <div><small>回滚快照</small><strong>${escapeHtml(marketplaceRollbackText(entry))}</strong></div>
          <div><small>商用稳定性</small><strong>${escapeHtml(marketplaceSlaText(entry))}</strong></div>
        </div>
        ${renderMarketplaceGovernance(entry)}
        <div class="marketplace-risk-list">
          <div class="marketplace-risk-head">
            <strong>生产准入检查</strong>
            <small>格式、签名、权限、审批和回滚都必须可追踪。</small>
          </div>
          ${riskChecklist.map((item) => `
            <div class="marketplace-risk-item ${escapeHtml(item.tone)}">
              <span>${escapeHtml(item.label)}</span>
              <strong>${escapeHtml(item.detail)}</strong>
            </div>
          `).join("")}
        </div>
        <div class="marketplace-policy">
          <h4>安装与运行治理</h4>
          <ul>
            <li>外部 npm 必须使用精确版本，GitHub 必须锁定 40 位 commit SHA。</li>
            <li>真实安装先进入隔离目录，生成 lock、install record、rollback snapshot 和 smoke test 结果。</li>
            <li>权限涉及联网、写文件、浏览器自动化、读取密钥或支付操作时，必须由 CEO 浮窗向老板请求批准。</li>
            <li>Mock 只允许回归测试；交付给客户前必须显示真实 API、需授权或 blocked 状态。</li>
          </ul>
        </div>
        <div class="marketplace-permissions">
          ${permissions.map((item) => renderMarketplacePill(item, ["secret_read", "shell_exec", "payment_write", "native_binary"].includes(item) ? "blocked" : "neutral")).join("") || renderMarketplacePill("无高风险权限", "ok")}
        </div>
        <div class="marketplace-actions">
          ${showInstallControls ? `<button class="btn" type="button" data-marketplace-real-approval="${escapeHtml(entry.id)}" ${approvedApproval && !realInstallApproved && !busy ? "" : "disabled"}>允许真实安装</button>` : ""}
          ${showInstallControls ? `<button class="btn" type="button" data-marketplace-install-plan="${escapeHtml(entry.id)}" ${approvedApproval && !busy ? "" : "disabled"}>隔离安装计划</button>` : ""}
          ${showInstallControls ? `<button class="btn primary" type="button" data-marketplace-real-install="${escapeHtml(entry.id)}" ${approvedApproval && realInstallApproved && !busy ? "" : "disabled"}>真实安装</button>` : ""}
          <button class="btn" type="button" data-marketplace-rollback="${escapeHtml(entry.id)}" data-marketplace-rollback-id="${escapeHtml(marketplaceRollbackSnapshotId(entry))}" ${busy ? "disabled" : ""}>${marketplaceRollbackSnapshotId(entry) ? "回滚到快照" : "回滚记录"}</button>
        </div>
      </details>
    </section>
  `;
}

function renderSkillMarketplaceModal() {
  if (!skillMarketplaceOpen) return "";
  const entries = marketplaceFilteredEntries();
  const selected = skillMarketplaceSelectedId ? getSkillMarketplaceEntry(skillMarketplaceSelectedId) : null;
  const filters = [
    ["all", "全部插件"],
    ["installed", "已安装"],
  ];
  const stats = getSkillMarketplaceEntries();
  const categoryLabels = {
    productivity: "效率与协作", workspace: "效率与协作", automation: "效率与协作",
    creativity: "创意与内容", media: "创意与内容",
    development: "开发与数据", data: "开发与数据", qa: "开发与数据",
    documents: "文档与知识", business: "销售与经营", commerce: "电商与客户服务",
    deployment: "部署与监控", observability: "部署与监控", identity: "企业管理",
    core: "lamboo 内置能力",
  };
  const categoryOrder = ["效率与协作", "创意与内容", "开发与数据", "文档与知识", "销售与经营", "电商与客户服务", "部署与监控", "企业管理", "lamboo 内置能力"];
  const groups = new Map();
  entries.forEach((entry) => {
    const label = entry.categoryLabel || categoryLabels[entry.category] || "更多插件";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(entry);
  });
  const orderedGroups = [...groups.entries()].sort((a, b) => {
    const ai = categoryOrder.indexOf(a[0]);
    const bi = categoryOrder.indexOf(b[0]);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a[0].localeCompare(b[0]);
  });
  const installedEntries = stats.filter((entry) => entry.installed !== false && !["needs_install", "installable", "discoverable"].includes(entry.status));
  const preferredInstalledIds = ["product_design", "image_generation", "remotion_video"];
  const installedNames = [
    ...preferredInstalledIds.map((id) => installedEntries.find((entry) => entry.id === id)).filter(Boolean),
    ...installedEntries.filter((entry) => (
      !preferredInstalledIds.includes(entry.id)
      && entry.category !== "core"
      && entry.source?.type !== "runtime_registry"
    )),
  ].slice(0, 3);
  return `
    <div class="modal-backdrop marketplace-backdrop" data-close-skill-marketplace>
      <article class="readme-modal marketplace-modal" role="dialog" aria-modal="true" aria-label="Skill Marketplace">
        <div class="readme-modal-head marketplace-modal-head">
          <div>
            <span class="badge ok">Plugin Marketplace</span>
            <h3>插件市场</h3>
            <p>浏览全部插件。只有具备真实安装源的插件才可安装；目录条目不会被当成可执行能力。</p>
          </div>
          <button class="btn small" type="button" data-close-skill-marketplace>关闭</button>
        </div>
        <div class="marketplace-directory-toolbar">
          <label class="marketplace-search-box">
            <span>${lineIcon("search", "mini-icon")}</span>
            <input type="search" value="${escapeHtml(skillMarketplaceQuery)}" placeholder="搜索插件" data-skill-market-query autocomplete="off">
          </label>
          <div class="marketplace-filter-row">
            ${filters.map(([id, label]) => `<button class="${skillMarketplaceFilter === id ? "active" : ""}" type="button" data-skill-market-filter="${escapeHtml(id)}">${escapeHtml(label)}</button>`).join("")}
          </div>
          <div class="marketplace-directory-summary">
            <span class="marketplace-avatar-stack">${installedNames.map((entry) => renderMarketplacePluginIcon(entry, "marketplace-avatar-icon")).join("")}</span>
            <span>${installedNames.length ? `当前有效能力 ${escapeHtml(installedNames.map((entry) => entry.name).join("、"))}，另有 ${escapeHtml(Math.max(0, stats.length - installedNames.length))} 个目录条目` : `共 ${escapeHtml(stats.length)} 个插件可浏览`}</span>
          </div>
        </div>
        <div class="marketplace-directory-scroll" data-scroll-key="skill-marketplace-directory">
          ${orderedGroups.map(([label, groupEntries]) => `
            <section class="marketplace-category-section">
              <div class="marketplace-category-head"><h4>${escapeHtml(label)}</h4><span>${escapeHtml(groupEntries.length)} 个</span></div>
              <div class="marketplace-card-list">
                ${groupEntries.map((entry) => renderSkillMarketplaceCard(entry, selected?.id === entry.id)).join("")}
              </div>
            </section>
          `).join("") || '<div class="marketplace-empty">没有找到匹配的插件。</div>'}
        </div>
        ${selected ? `<div class="marketplace-detail-drawer"><button class="marketplace-detail-close" type="button" data-close-marketplace-detail aria-label="关闭插件详情">×</button>${renderSkillMarketplaceDetail(selected)}</div>` : ""}
      </article>
    </div>
  `;
}

function renderProfileConfigModal() {
  if (!profileConfigModal) return "";
  const section = profileConfigModal.section || "identity";
  const drawerPresentation = profileConfigModal.origin === "integration";
  const profile = getProfile();
  const dataSources = state.dataSources || [];
  const title = profileSectionTitle(section);
  const description = {
    identity: "配置负责人、公司和默认联系信息。",
    deployment: "配置公网发布、服务器和域名。",
    email: "配置邮件发送、附件扫描和自动交付。",
    notifications: "配置企业微信、飞书、钉钉或 Webhook 通知。",
    datasources: "数据源统一在集成中心管理，避免重复配置。",
    douyin_messages: "配置抖音私信回复助手的接入策略。",
    documents: "配置默认水印、电子签名和审批策略。",
  }[section] || "配置保存后会被 CEO Agent 调用。";
  const businessOutcome = {
    identity: "让 CEO 在交付、通知和审批中使用正确的企业与负责人信息。",
    deployment: "让 Code Agent 把小应用和网页发布到企业选定的公网环境。",
    email: "让 Craft Agent 在老板确认的范围内收取邮件并发送真实交付物。",
    notifications: "把告警、审批和任务结果发送到企业微信、飞书、钉钉或 Webhook。",
    datasources: "让 CEO 使用真实业务数据，而不是根据示例或假数据回答。",
    douyin_messages: "生成有依据的回复建议，并在授权边界内处理抖音私信。",
    documents: "统一企业文档的水印、签名和审批交付标准。",
  }[section] || description;
  const content = {
    identity: renderIdentitySettings(profile),
    deployment: renderDeploymentSettings(profile),
    email: renderEmailSettings(profile.email || {}, profile),
    notifications: renderNotificationSettings(profile.notifications || {}),
    datasources: renderDataSourceSettings(dataSources),
    douyin_messages: renderDouyinMessagingSettings(profile.douyinMessaging || {}),
    documents: renderDocumentSettings(profile),
  }[section] || renderIdentitySettings(profile);
  return `
    <div class="modal-backdrop ${drawerPresentation ? "integration-config-backdrop" : ""}" data-close-profile-config>
      <article class="readme-modal profile-config-modal ${drawerPresentation ? "integration-config-drawer" : ""}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">配置</span>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(description)}</p>
          </div>
          <button class="btn small" type="button" data-close-profile-config>关闭</button>
        </div>
        <form class="readme-modal-body profile-config-modal-body profile-form" id="profileForm">
          <div class="profile-config-scroll-content">
            <div class="profile-config-business-summary">
              <small>配置后能做什么</small>
              <strong>${escapeHtml(businessOutcome)}</strong>
              <p>保存前不会对外执行动作；保存后仍受任务审批、账号权限和安全策略限制。</p>
              <p><b>会读取或修改什么：</b>${escapeHtml(integrationProfileDataAccessText(section))}</p>
            </div>
            <details class="profile-config-advanced">
              <summary>
                <span><strong>管理员配置</strong><small>账号、服务地址、授权范围和默认策略</small></span>
                <em>展开填写</em>
              </summary>
              <div class="profile-config-advanced-body">${content}</div>
            </details>
          </div>
          <div class="profile-action-row profile-modal-actions">
            <button class="btn" type="button" data-close-profile-config>取消</button>
            <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>保存配置</button>
          </div>
        </form>
      </article>
    </div>
  `;
}

function renderManifestValue(value) {
  if (Array.isArray(value)) return value.join(", ") || "-";
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value ?? "-");
}

function renderManifestContent(content) {
  let manifest = content;
  if (typeof content === "string") {
    try {
      manifest = JSON.parse(content);
    } catch {
      return `<div class="readme-markdown"><pre>${escapeHtml(content)}</pre></div>`;
    }
  }
  const rows = [
    ["Document", manifest.documentTitle || manifest.title],
    ["Mission", manifest.missionId],
    ["Prompt", manifest.prompt],
    ["PDF", manifest.pdfPath],
    ["Recipients", manifest.recipients],
    ["Watermark", manifest.watermark || "未配置"],
    ["Generated", manifest.generatedAt],
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");
  return `
    <div class="manifest-view">
      <div class="manifest-grid">
        ${rows.map(([label, value]) => `
          <div>
            <strong>${escapeHtml(label)}</strong>
            <span>${escapeHtml(renderManifestValue(value))}</span>
          </div>
        `).join("")}
      </div>
      <details class="manifest-raw">
        <summary>查看原始 JSON</summary>
        <pre>${escapeHtml(JSON.stringify(manifest, null, 2))}</pre>
      </details>
    </div>
  `;
}

function renderCapabilityReportItems(items = [], emptyText = "No items.") {
  const rows = (Array.isArray(items) ? items : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, 6);
  if (!rows.length) return `<p class="capability-report-empty">${escapeHtml(emptyText)}</p>`;
  return `<ul>${rows.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderCapabilityReportSection(title, items, emptyText) {
  return `
    <section class="capability-report-section">
      <h4>${escapeHtml(title)}</h4>
      ${renderCapabilityReportItems(items, emptyText)}
    </section>
  `;
}

function summarizeCapabilitySourceResolution(resolution = {}) {
  const recommended = resolution.recommended || {};
  const firstCandidate = Array.isArray(resolution.candidates) ? resolution.candidates[0] || {} : {};
  const capability = resolution.capability || resolution.query || "capability";
  const name = recommended.name || recommended.title || recommended.id || firstCandidate.name || firstCandidate.title || firstCandidate.id || "";
  const source = recommended.sourceType || recommended.installMode || firstCandidate.sourceType || firstCandidate.installMode || "";
  return [capability, name, source].filter(Boolean).join(" · ");
}

function summarizeCapabilityInstalledSkill(item = {}) {
  const skill = item.skillId || item.capability || item.id || "skill";
  const smoke = item.smoke?.status || item.status || "checked";
  const mode = item.installMode || item.action || "";
  return [skill, smoke, mode].filter(Boolean).join(" · ");
}

function summarizeCapabilityBlockedItem(item = {}) {
  if (typeof item === "string") return item;
  const capability = item.capability || item.requested || item.skillId || "";
  const reason = item.reason || item.code || item.message || item.status || "";
  return [capability, reason].filter(Boolean).join(" · ") || JSON.stringify(item);
}

function renderCapabilityReportContent(content) {
  if (!content) return `<div class="readme-error">Capability resolution report is empty.</div>`;
  const acquisitionPlan = content.acquisitionPlan || {};
  const sourceResolution = content.sourceResolution || {};
  const acquisition = content.acquisition || {};
  const postGap = content.postGap || {};
  const policy = content.policy || {};
  const missing = uniqueStrings([
    ...(acquisitionPlan.missingCapabilities || []),
    ...(postGap.missing || []),
  ]);
  const sourceRows = (sourceResolution.resolutions || []).map(summarizeCapabilitySourceResolution).filter(Boolean);
  const installedRows = (acquisition.installed || []).map(summarizeCapabilityInstalledSkill).filter(Boolean);
  const blockedRows = [
    ...(acquisition.blocked || []).map(summarizeCapabilityBlockedItem),
    ...(postGap.blocked || []).map(summarizeCapabilityBlockedItem),
  ].filter(Boolean);
  const ready = postGap.status === "ready" && !blockedRows.length && !missing.length;
  const conclusion = ready
    ? "能力已补齐，原任务可以继续执行。"
    : blockedRows.length || missing.length
      ? "能力仍有阻塞，不能向老板声称任务已完成。"
      : "能力补齐流程已记录，等待后续执行结果。";
  const policyRows = [
    policy.noBusinessSpecificHandlers ? "禁止为新需求新增一次性业务 handler。" : "",
    policy.requiresQaPromotion ? "新能力必须经过 QA 验证后才能注册。" : "",
    policy.retryOriginalMissionWhenReady ? "能力 ready 后应回到原任务继续执行。" : "",
    policy.approvalRequiredForExternalSources ? "外部来源安装需要审批或明确授权。" : "",
  ].filter(Boolean);
  return `
    <div class="manifest-view capability-report-view">
      <div class="capability-report-summary">
        <div class="capability-report-hero ${ready ? "ready" : "blocked"}">
          <span>老板可读结论</span>
          <strong>${escapeHtml(conclusion)}</strong>
          <p>${escapeHtml(content.id || content.generatedAt || "Capability acquisition audit")}</p>
        </div>
        <div class="capability-report-summary-grid">
          <div>
            <span>能力缺口</span>
            <strong>${escapeHtml(String(missing.length))}</strong>
            <p>${escapeHtml(missing.slice(0, 3).join(" / ") || "无新增缺口")}</p>
          </div>
          <div>
            <span>候选来源</span>
            <strong>${escapeHtml(String(sourceRows.length))}</strong>
            <p>${escapeHtml(sourceRows[0] || "未解析候选来源")}</p>
          </div>
          <div>
            <span>已注册能力</span>
            <strong>${escapeHtml(String(installedRows.length))}</strong>
            <p>${escapeHtml(installedRows[0] || "未注册新 skill")}</p>
          </div>
          <div>
            <span>阻塞项</span>
            <strong>${escapeHtml(String(blockedRows.length))}</strong>
            <p>${escapeHtml(blockedRows[0] || "暂无阻塞")}</p>
          </div>
        </div>
      </div>
      <div class="capability-report-readable">
        ${renderCapabilityReportSection("缺什么能力", missing, "当前没有未满足的能力缺口。")}
        ${renderCapabilityReportSection("候选 skill / 来源", sourceRows, "还没有解析到候选来源。")}
        ${renderCapabilityReportSection("已安装或已注册能力", installedRows, "还没有新能力被注册。")}
        ${renderCapabilityReportSection("阻塞与风险", blockedRows, "没有阻塞项。")}
        ${renderCapabilityReportSection("生产规则", policyRows, "没有额外策略记录。")}
      </div>
      <details class="manifest-raw capability-report-raw" open>
        <summary>Full audit JSON</summary>
        <pre>${escapeHtml(JSON.stringify(content, null, 2))}</pre>
      </details>
    </div>
  `;
}

function renderCapabilityReportModal() {
  if (!capabilityReportModal) return "";
  const content = capabilityReportModal.loading
    ? '<div class="readme-loading"><span class="spinner"></span><strong>Reading capability audit report...</strong></div>'
    : capabilityReportModal.error
      ? `<div class="readme-error">${escapeHtml(capabilityReportModal.error)}</div>`
      : renderCapabilityReportContent(capabilityReportModal.content);
  return `
    <div class="modal-backdrop" data-close-capability-report>
      <article class="readme-modal capability-resolution-modal" role="dialog" aria-modal="true" aria-label="Capability acquisition audit report">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Audit report</span>
            <h3>${escapeHtml(capabilityReportModal.title || "Capability resolution report")}</h3>
            <p>${escapeHtml(capabilityReportModal.path || "")}</p>
          </div>
          <button class="btn small" type="button" data-close-capability-report>Close</button>
        </div>
        <div class="readme-modal-body">
          ${content}
        </div>
      </article>
    </div>
  `;
}

function renderManifestModal() {
  if (!manifestModal) return "";
  const content = manifestModal.loading
    ? '<div class="readme-loading"><span class="spinner"></span><strong>姝ｅ湪璇诲彇浜や粯娓呭崟...</strong></div>'
    : manifestModal.error
      ? `<div class="readme-error">${escapeHtml(manifestModal.error)}</div>`
      : renderManifestContent(manifestModal.content);
  return `
    <div class="modal-backdrop" data-close-manifest>
      <article class="readme-modal" role="dialog" aria-modal="true" aria-label="浜や粯娓呭崟">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Manifest</span>
            <h3>${escapeHtml(manifestModal.title || "浜や粯娓呭崟")}</h3>
            <p>${escapeHtml(manifestModal.path || "")}</p>
          </div>
          <button class="btn small" type="button" data-close-manifest>鍏抽棴</button>
        </div>
        <div class="readme-modal-body">
          ${content}
        </div>
      </article>
    </div>
  `;
}

function renderWatchSignalsModal() {
  if (!watchSignalsModal) return "";
  const watch = (state.watchMissions || []).find((item) => item.id === watchSignalsModal.watchId);
  const run = watch ? getLatestWatchRun(watch.id) : null;
  const report = run?.report || {};
  const items = report.items || [];
  return `
    <div class="modal-backdrop" data-close-watch-signals>
      <article class="readme-modal watch-signals-modal" role="dialog" aria-modal="true" aria-label="全部信号">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Watch Signals</span>
            <h3>${escapeHtml(watch?.title || "全部信号")}</h3>
            <p>${escapeHtml(report.summary || watch?.goal || "展示最近一次扫描的全部业务信号。")}</p>
          </div>
          <button class="btn small" type="button" data-close-watch-signals>关闭</button>
        </div>
        <div class="readme-modal-body">
          <div class="watch-signals-table">
            <div class="signal-row signal-head">
              <span>优先级</span><span>信号</span><span>证据</span><span>建议动作</span><span>时间</span>
            </div>
            ${items.length ? items.map((item, index) => `
              <div class="signal-row">
              <span>${renderEnterpriseStatus(item.severity || "normal", item.severity === "high" ? "High risk" : item.severity === "medium" ? "Medium risk" : "Normal")}</span>
                <strong>${escapeHtml(item.title || `Signal ${index + 1}`)}<small>${escapeHtml(item.reason || "")}</small></strong>
                <span>${escapeHtml(item.evidence || item.sourceId || "-")}</span>
                <span>${escapeHtml(item.suggestedAction || item.action || "请负责人确认并跟进。")}</span>
                <span>${escapeHtml(formatTime(item.detectedAt || run?.startedAt || watch?.lastRunAt || ""))}</span>
              </div>
            `).join("") : '<div class="enterprise-empty-state compact"><strong>暂无风险信号</strong><p>最近一次扫描没有命中异常；可以刷新数据后重新扫描。</p></div>'}
          </div>
        </div>
      </article>
    </div>
  `;
}

function renderMissionDetailModal() {
  if (!missionDetailModal) return "";
  const mission = getMissionById(missionDetailModal.missionId) || ceoPlanPreviewMission || getCeoContextMission();
  if (!mission) return "";
  const type = missionDetailModal.type || "plan";
  const plan = getMissionPlan(mission) || {};
  const tasks = getMissionPlanTasks(mission);
  const stage = agentStages.find((item) => item.key === type);
  const task = stage ? tasks.find((item) => normalizeStageKey(item.stageKey || item.worker || item.agent) === stage.key) : null;
  const title = stage ? `${stage.label} Agent 浠诲姟璇︽儏` : type === "ceo" ? "CEO 鐞嗚В璇︽儏" : "瀹屾暣 Mission Plan";
  const rows = stage
    ? [
        ["Agent", stage.role],
        ["鐘舵€?", taskStageStatus(mission, task || {})],
        ["鐩爣", task?.goal || task?.taskGoal || stage.role],
        ["棰勬湡浜у嚭", task?.expectedOutput || task?.output || stage.role],
        ["宸ュ叿 / 澶囨敞", task?.tool || task?.toolHint || task?.notes || "-"],
        ["鍘熷浠诲姟 JSON", JSON.stringify(task || {}, null, 2)],
      ]
    : type === "ceo"
      ? [
          ["CEO 鐞嗚В", plan.understanding || mission.goal || getActiveMissionRequest(mission)],
          ["CEO 鍥炲", plan.ceoReply || mission.ceoReply || mission.ceoDispatch?.ceoReply || "-"],
          ["褰撳墠闇€姹?", getActiveMissionRequest(mission) || "-"],
          ["浠诲姟鐘舵€?", getMissionPlanStatus(mission)],
        ]
      : [
          ["浠诲姟绫诲瀷", plan.missionType || mission.domain || "-"],
          ["CEO 鐞嗚В", plan.understanding || mission.goal || "-"],
          ["鑰佹澘鍙鍥炲", plan.ceoReply || mission.ceoReply || "-"],
          ["闃诲閰嶇疆", getMissionPlanBlockers(mission).join(" / ") || "鏃?"],
          ["瀹屾暣 JSON", JSON.stringify(plan || {}, null, 2)],
        ];
  return `
    <div class="modal-backdrop" data-close-mission-detail>
      <article class="readme-modal mission-detail-modal" role="dialog" aria-modal="true" aria-label="Mission 璇︽儏">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Mission Detail</span>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(mission.title || mission.goal || mission.id || "")}</p>
          </div>
          <button class="btn small" type="button" data-close-mission-detail>鍏抽棴</button>
        </div>
        <div class="readme-modal-body">
          <div class="mission-detail-grid">
            ${rows.map(([label, value]) => `
              <div class="mission-detail-row">
                <strong>${escapeHtml(label)}</strong>
                ${String(value || "").includes("\n")
                  ? `<pre>${escapeHtml(value || "-")}</pre>`
                  : `<span>${escapeHtml(value || "-")}</span>`}
              </div>
            `).join("")}
          </div>
        </div>
      </article>
    </div>
  `;
}

function renderGuideModal() {
  if (!guideModal) return "";
  return `
    <div class="modal-backdrop" data-close-guide>
      <article class="readme-modal help-center-modal" role="dialog" aria-modal="true" aria-label="帮助中心">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Help Center</span>
            <h3>帮助中心</h3>
            <p>CEO 常用指令、集成配置和各平台客服接入说明。</p>
          </div>
          <button class="btn small" type="button" data-close-guide>关闭</button>
        </div>
        <div class="readme-modal-body">
          <div class="help-center-grid">
            <section class="help-section help-command-section">
              <div class="help-section-head"><span>01</span><div><h4>CEO 常用指令</h4><p>直接说明结果、数据范围、时间和交付格式。</p></div></div>
              <div class="help-command-list">
                <button type="button" data-help-command="每天上午 9 点检查客服会话，把未回复超过 30 分钟的客户整理成一页清单。">每天检查未回复客户</button>
                <button type="button" data-help-command="读取我上传的合同，列出付款、违约和自动续约风险，并生成 Markdown 和 PDF。">总结合同风险</button>
                <button type="button" data-help-command="研究 GitHub 今日 Stars 最高的 10 个 Agent Skill 项目，必须包含项目名、Stars、说明和链接。">研究公开资料并交付</button>
                <button type="button" data-help-command="把今天的客服异常整理成报告，经过 QA 验收后发送到默认联系邮箱。">生成并发送报告</button>
              </div>
              <button class="btn primary" type="button" data-help-tab="ceo">进入 CEO 工作台</button>
            </section>
            <section class="help-section">
              <div class="help-section-head"><span>02</span><div><h4>集成中心</h4><p>先连接真实数据和发送通道，Agent 才能执行外部操作。</p></div></div>
              <div class="help-step-list">
                <article><strong>邮箱</strong><p>填写 SMTP 地址、端口、账号和授权码，用于验证码、报告和交付邮件。</p><button type="button" data-help-tab="integrations" data-help-section="email">打开邮箱配置</button></article>
                <article><strong>模型与搜索</strong><p>配置模型网关和 web_research，研究任务会保留来源链接并进入 QA。</p><button type="button" data-help-tab="integrations" data-help-section="models">打开模型配置</button></article>
                <article><strong>数据源与通知</strong><p>连接 Webhook、业务接口和通知目标，用于长期监控任务。</p><button type="button" data-help-tab="integrations" data-help-section="datasources">打开数据源</button></article>
              </div>
            </section>
            <section class="help-section help-platform-section">
              <div class="help-section-head"><span>03</span><div><h4>客服平台接入</h4><p>在智能客服页面为每个店铺单独保存授权和回调配置。</p></div></div>
              <div class="help-platform-grid">
                ${[
                  ["企业微信 / 微信客服", "配置 CorpID、open_kfid、API Secret、回调 Token 与 EncodingAESKey；回调验证后发送真实消息完成 sync_msg。", "wecom"],
                  ["抖音 / 抖店", "在抖店开放平台创建应用，取得 App Key/Secret 并授权店铺消息与订单权限。", "douyin"],
                  ["淘宝 / 天猫", "通过淘宝开放平台授权店铺，配置消息服务、订单和售后权限。", "taobao"],
                  ["京东", "在京东宙斯开放平台创建应用并授权咚咚消息、订单与售后接口。", "jd"],
                  ["拼多多", "通过拼多多开放平台授权店铺，保存 Client ID/Secret 和消息回调。", "pdd"],
                  ["快手小店", "在快手开放平台创建应用，授权客服消息、订单及售后能力。", "kuaishou"],
                ].map(([name, description, platform]) => `<article><strong>${name}</strong><p>${description}</p><button type="button" data-help-customer-platform="${platform}">进入客服配置</button></article>`).join("")}
              </div>
            </section>
          </div>
        </div>
      </article>
    </div>
  `;
}

function setCeoAssistantMessage(message = "") {
  const text = sanitizeCeoAssistantMessage(message).trim();
  if (!text) return;
  ceoAssistantMessage = text.slice(0, 900);
  localStorage.setItem("ceoAssistantMessage", ceoAssistantMessage);
}

function setCeoAssistantDirectReply(message = "") {
  const text = sanitizeCeoAssistantMessage(message).trim();
  if (!text) return;
  ceoAssistantDirectReply = text.slice(0, 900);
  localStorage.setItem("ceoAssistantDirectReply", ceoAssistantDirectReply);
}

function clearCeoAssistantDirectReply() {
  ceoAssistantDirectReply = "";
  localStorage.removeItem("ceoAssistantDirectReply");
}

function resetCeoAssistantConversationMessage() {
  clearCeoAssistantDirectReply();
  ceoAssistantMessage = "";
  localStorage.removeItem("ceoAssistantMessage");
}

function isActionableCeoClarification(message = "") {
  const text = sanitizeCeoAssistantMessage(message).trim();
  if (!text) return false;
  const asksForConfirmation = /(?:请|需要).{0,12}确认|以下关键点|是否.{0,80}(?:还是|或者)|[？?]/u.test(text);
  const hasStructuredQuestion = /(?:^|\n)\s*(?:\d+[.、)）]|[-*•])\s*\S+/mu.test(text);
  return asksForConfirmation && hasStructuredQuestion;
}

function getMissionVerifierCeoMessage(mission = {}) {
  const missionStatus = String(getMissionPlanStatus(mission) || "").toLowerCase();
  if (!/^(?:waiting_input|waiting_config|waiting_capability|waiting_approval|blocked|failed)$/.test(missionStatus)) return "";
  const blockerDetails = getMissionPlanBlockerDetails(mission);
  const primaryBlocker = blockerDetails[0];
  const inputBlockers = blockerDetails.filter((item) => item.type === "needs_input").slice(0, 6);
  if (inputBlockers.length) {
    const list = inputBlockers.map((item, index) => `${index + 1}. ${item.description}`).join("\n");
    return `任务已暂停，正在等你补充以下信息：\n${list}\n收到后我会从当前任务继续，不会重新丢失上下文。`;
  }
  if (primaryBlocker?.type === "needs_connector") {
    return `任务已暂停。当前需要连接的具体能力是：${primaryBlocker.description}。点击“去连接”会直接打开对应配置，不会只跳到集成中心首页。`;
  }
  if (primaryBlocker?.type === "needs_approval") {
    return `任务已暂停，正在等你确认：${primaryBlocker.description}。`;
  }
  if (primaryBlocker?.type === "needs_access") {
    return `任务已暂停。${primaryBlocker.description}。请在权限设置中确认当前账号角色和安全验证状态。`;
  }
  if (primaryBlocker?.type === "runtime_error") return `${primaryBlocker.description} 当前任务已停止，不会继续显示为思考中。`;
  const plan = getMissionPlan(mission || {});
  const verification = plan?.verification || {};
  const status = String(verification.status || "").toLowerCase();
  if (!status || status === "ready" || status === "passed") return "";
  const issuePool = status === "blocked"
    ? verification.blocking || []
    : verification.replan || verification.issues || [];
  const firstIssue = issuePool[0] || verification.issues?.[0] || {};
  const reason = localizeMissionVerifierIssue(firstIssue);
  if (status === "blocked") {
    if (primaryBlocker?.type === "needs_input") return `任务尚未开始。还需要你补充：${primaryBlocker.description}。收到后我会从当前任务继续。`;
    if (primaryBlocker?.type === "needs_connector") return `任务尚未开始。需要连接的具体能力是：${primaryBlocker.description}。打开后会直接进入对应配置，不会只把你丢到集成中心首页。`;
    if (primaryBlocker?.type === "needs_approval") return `任务尚未开始。需要你确认一项审批：${primaryBlocker.description}。`;
    return `任务尚未开始。执行前检查发现计划问题：${reason}。我会按实际任务修正计划，而不是误导你去配置无关插件。`;
  }
  return `任务尚未开始。执行前检查发现：${reason}。我会先重新规划人员、工具和交付方式，再开始执行。`;
}

function localizeMissionVerifierIssue(issue = {}) {
  const code = String(issue.code || "").trim().toUpperCase();
  const raw = String(issue.message || issue.target || "").trim();
  if (code === "FOUNDER_INTENT_REQUIRES_DIRECT_REPLY") return "这条请求只需要直接回答，不应创建任务或检查执行配置";
  if (code === "FOUNDER_INTENT_REQUIRES_EXECUTION") return "这条请求要求实际执行或交付，不能只返回文字说明";
  if (code === "FOUNDER_INTENT_ONE_TIME_ONLY") return "这是一项一次性任务，不应被规划成周期监控或定时通知";
  if (code === "FOUNDER_INTENT_RECURRING_REQUIRED") return "这是一项明确的周期任务，当前方案缺少周期执行约定";
  if (code === "WATCH_SOURCE_UNSPECIFIED") return "当前周期任务尚未明确要读取的数据来源";
  if (code === "WATCH_WITHOUT_DELIVERABLE") return "当前周期任务缺少可持续执行和交付的约定";
  if (code === "DATA_SOURCE_NOT_READY") return "当前任务所需的数据来源尚未连接或不可用";
  if (code === "DEPLOYMENT_TARGET_SELECTION_REQUIRED") return "这个应用需要公网链接，请先选择公司服务器、Vercel、Netlify 或 Cloudflare";
  if (code === "DEPLOYMENT_PROVIDER_CONFIG_REQUIRED") return "已选择的部署服务尚未完成授权或配置";
  if (code === "WECOM_GROUP_DELIVERY_CONTRACT_REQUIRED") return "当前方案还没有把生成链接和真实发送到企业微信群拆成两步";
  if (code === "WECOM_GROUP_CONNECTOR_REQUIRED") return "尚未配置企业微信群机器人，无法真实发送到公司群";
  if (code === "PUBLIC_APP_REQUIRES_SHARED_PERSISTENCE") return "多人共享应用需要服务端存储和防重复提交，不能用浏览器本地存储充当总票数";
  if (code === "DEADLINE_STATE_MISMATCH") return "当前方案对截止时间的判断与系统时间不一致";
  if (code === "SKILL_CAPABILITY_NOT_READY" && /courier|notification|COURIER_AUTH_TOKEN/i.test(raw)) {
    return "当前任务需要多渠道通知能力，但通知服务凭证尚未配置";
  }
  if (code === "SKILL_CAPABILITY_NOT_READY") return "当前任务需要的能力尚未完成配置";
  if (code === "UNJUSTIFIED_NOTIFICATION_CAPABILITY") return "当前方案误挂载了通知能力，但没有明确的通知交付目标";
  if (code === "UNJUSTIFIED_OPTIONAL_EXTERNAL_CAPABILITY") return "当前方案误挂载了用户没有要求的外部服务能力，需要按最小工具和最小权限重新规划";
  if (code === "MISSING_RECIPIENT" && /通知|notification|notify|chat|wecom|wechat/i.test(raw)) return "通知目标不明确，请指定接收群或配置默认接收群";
  if (/EMAIL|SMTP/.test(code) || /smtp|email/i.test(raw)) return "邮件发送配置或收件人信息不完整";
  if (code === "MISSING_RECIPIENT") return "外部发送目标不明确，请指定接收人或接收群";
  if (/DEPLOY|PUBLIC|DOMAIN|HOST/.test(code) || /deployment|domain|host/i.test(raw)) return "公开部署所需的服务器或域名配置不完整";
  if (/INPUT|INFORMATION/.test(code)) return "当前任务缺少开始执行所需的输入信息";
  if (code === "MISSING_PERMISSION_TARGET") return "当前计划没有写清要校验的具体权限，CEO 需要重新规划";
  if (code === "PERMISSION_CONTEXT_MISSING") return "当前计划没有明确由哪个已授权角色执行敏感动作，CEO 需要补全执行边界";
  if (code === "PERMISSION_CAPABILITY_NOT_READY") return "当前任务声明了权限校验，但对应的身份与权限能力尚未就绪";
  if (code === "PERMISSION_NOT_GRANTED") return "当前账号角色没有执行该动作的权限";
  if (/TWO_FACTOR|2FA/.test(code)) return "该敏感动作要求执行人先完成双重验证";
  if (/AUTHORIZATION|AUTHENTICATION|ACCESS/.test(code)) return "当前任务需要的连接授权尚未就绪";
  if (/CONTEXT/.test(code)) return "当前任务的执行上下文不完整，需要由 CEO 修正计划";
  return "当前方案缺少必要配置或需要重新规划";
}

function getMissionFinalCeoMessage(mission = {}) {
  if (!missionHasVerifiedCompletion(mission) && String(getMissionPlanStatus(mission) || "").toLowerCase() !== "completed") return "";
  const readyDeliverables = collectEnterpriseDeliverables(mission)
    .filter((item) => item.action?.status === "ready" && (item.action.href || item.action.action));
  if (readyDeliverables.length) {
    const title = getMissionPlan(mission)?.missionTitle || mission.title || "当前任务";
    const formatLabels = [...new Set(readyDeliverables.map((item) => {
      const label = String(item.action?.primaryLabel || "").replace(/^打开\s*/u, "").trim();
      return label || item.type || "交付结果";
    }).filter(Boolean))];
    const hasMarkdown = formatLabels.includes("Markdown");
    const hasPdf = formatLabels.includes("PDF");
    if (hasMarkdown && hasPdf) {
      return `我已经整理出「${title}」，并生成 Markdown 和 PDF 两份文档交付给您。点击`;
    }
    const formatText = formatLabels.length ? formatLabels.join("、") : "交付结果";
    return `我已经完成「${title}」，${formatText} 已通过验收并准备好交付。点击`;
  }
  const document = mission?.codeArtifact?.document || {};
  if (isGraphicDeliveryReady(mission, mission?.delivery || {})) {
    const delivery = mission.delivery || {};
    const graphic = mission.codeArtifact?.graphic || {};
    const imageName = delivery.graphicImageFileName || graphic.fileName || delivery.graphicSvgFileName || graphic.svgFileName || delivery.graphicPngFileName || graphic.pngFileName || "image asset";
    const format = String(delivery.graphicPrimaryFormat || graphic.format || "").toUpperCase() || "IMAGE";
    return `图像交付物已生成并通过 QA：${imageName}（${format}）。点击`;
  }
  if (isVideoDeliveryReady(mission, mission?.delivery || {})) {
    const fileName = mission.delivery?.videoFileName || mission.codeArtifact?.video?.fileName || "MP4";
    return `视频交付物已生成并通过 QA：${fileName}。点击`;
  }
  if (document.documentKind === "document_intelligence" && (document.markdownPath || document.markdownUrl || document.markdownFileName)) {
    const keyPoints = Array.isArray(document.summary?.keyPoints) ? document.summary.keyPoints.slice(0, 4) : [];
    const title = document.documentTitle || mission.title || "document summary";
    const fileName = document.markdownFileName || fileNameFromPath(document.markdownPath) || "Markdown file";
    const pointText = keyPoints.length ? `Key points: ${keyPoints.join("; ")}` : (document.summary?.summary || "");
    return `已完成「${title}」，并生成 ${fileName}。${pointText ? `要点：${pointText}` : ""} 点击`;
  }
  if (isAppDeliveryReady(mission, mission.delivery || {})) {
    return `应用已完成并通过 QA，可从交付产物中打开验收：${mission.delivery.appUrl}。点击`;
  }
  if (mission?.csArtifact?.emailDelivery?.status === "completed") {
    const delivery = mission.csArtifact.emailDelivery;
    return `Email delivery is complete. Sent to ${(delivery.recipients || []).join(", ") || "recipients"}.`;
  }
  if (mission?.completionSummary?.status === "completed" || mission?.workPackageExecution?.passed === true) {
    const title = mission?.completionSummary?.title || getMissionPlan(mission)?.missionTitle || mission.title || "当前任务";
    return mission.ceoReply || `已完成「${title}」，交付物已通过执行与验收检查，可以在交付产物中查看。`;
  }
  return "";
}

function getCeoAssistantMessage() {
  if (integrationCredentialProgress?.missionId) {
    return integrationCredentialProgress.message
      || (integrationCredentialProgress.stage === "deploying"
        ? "发布账号已连接，正在继续原任务的部署与验收。"
        : "已识别当前任务需要的发布凭证，正在安全连接并检查授权。");
  }
  if (pendingCeoCommand?.prompt) {
    const progress = ceoPlanningProgress?.id === pendingCeoCommand.progressId
      ? ceoPlanningProgress.current
      : null;
    if (progress && !["received", "context", "intent"].includes(String(progress.stage || "").toLowerCase()) && (progress.label || progress.detail)) {
      return [progress.label, progress.detail].filter(Boolean).join("：");
    }
    if (pendingCeoCommand.inputContext?.kind === "mission_clarification") {
      return `我正在把补充信息并入「${pendingCeoCommand.currentMissionTitle || "当前会话"}」，完成后会从原 Mission 继续。`;
    }
    if (pendingCeoCommand.mode === "continue_current") {
      return `收到，正在继续「${pendingCeoCommand.currentMissionTitle || "当前会话"}」。`;
    }
    return "收到，正在处理你的要求。";
  }
  const previewPlan = getMissionPlan(ceoPlanPreviewMission || {}) || getBlueprintMissionPlan(ceoBlueprintPreview || {});
  const previewVerifierMessage = getMissionVerifierCeoMessage(ceoPlanPreviewMission || { missionPlan: previewPlan });
  if (previewVerifierMessage) return previewVerifierMessage;
  const previewReply = previewPlan?.ceoReply || ceoPlanPreviewMission?.ceoReply || "";
  if (previewReply) return previewReply;
  const mission = getCeoContextMission();
  if (!mission) {
    const blankConversation = ceoDraftIsNew || !(state?.missions || []).length;
    return ceoAssistantDirectReply
      || (blankConversation
        ? "这是一个全新的会话。直接告诉我你想完成的结果，不会混入其他 Mission。"
        : ceoAssistantMessage)
      || "我在这里。直接告诉我你想完成的结果，我会先理解，再决定是否派发给员工。";
  }
  if (missionExecution?.missionId === mission.id) {
    return missionExecution.resumedFromClarification
      ? "补充信息已接收，原 Mission 已解除阻塞并继续执行。你可以在全景和任务视图查看员工与工作包进度。"
      : "计划已通过校验，团队已经开始执行。你可以在全景和任务视图查看员工与工作包进度。";
  }
  const plan = getMissionPlan(mission || {});
  // Compatibility for missions created before clarification replies were
  // persisted back into the MissionPlan. Never let stale verifier blockers hide
  // the CEO's newest, explicit questions to the owner.
  if (isActionableCeoClarification(ceoAssistantDirectReply)) return ceoAssistantDirectReply;
  const verifierMessage = getMissionVerifierCeoMessage(mission || {});
  if (verifierMessage) return verifierMessage;
  const finalReply = getMissionFinalCeoMessage(mission || {});
  const missionReply = plan?.ceoReply || mission?.ceoReply || mission?.ceoDispatch?.ceoReply || "";
  return ceoAssistantDirectReply
    || finalReply
    || missionReply
    || ceoAssistantMessage
    || "我在这里。直接告诉我你想完成的结果，我会先理解，再决定是否派发给员工。";
}

function getCeoCapabilityActivity() {
  const mission = getCeoContextMission();
  const summary = getCapabilityAcquisitionSummary(mission || {});
  if (!summary) {
    if (liveStateLastError) {
      return {
        status: "warning",
        label: "State sync warning",
        detail: liveStateLastError,
      };
    }
    return null;
  }
  const missing = summary.missingCapabilities || [];
  const installed = summary.installed || [];
  const blockers = [
    ...(summary.postMissing || []).map((item) => `Missing ${item}`),
    ...(summary.blocked || []).map((item) => item.reason || item.code || item.capability || item.skillId).filter(Boolean),
  ];
  if (summary.status === "blocked") {
    return {
      status: "blocked",
      label: "Capability acquisition blocked",
      detail: blockers[0] || (missing.length ? `Still missing ${missing.join(" / ")}` : "Authorization, dependency, or runtime configuration is required."),
    };
  }
  if (summary.ready || summary.status === "completed") {
    return {
      status: "ready",
      label: "Capability ready",
      detail: installed.length
        ? `Registered ${installed.map((item) => item.skillId || item.capability).filter(Boolean).slice(0, 2).join(" / ")}; original mission can continue.`
        : "Capability registration and QA verification are complete; original mission can continue.",
    };
  }
  if (installed.length) {
    return {
      status: "running",
      label: "QA is verifying the new capability",
      detail: installed.map((item) => item.skillId || item.capability).filter(Boolean).slice(0, 2).join(" / ") || "Running smoke test.",
    };
  }
  if ((summary.sourceResolutions || []).length) {
    return {
      status: "running",
      label: "Installing or building capability",
      detail: (summary.sourceResolutions || [])
        .map((item) => item.recommended?.name || item.capability || item.query)
        .filter(Boolean)
        .slice(0, 2)
        .join(" / ") || "Code Agent is preparing a skill.",
    };
  }
  if (missing.length) {
    return {
      status: "running",
      label: "Resolving missing capability",
      detail: missing.slice(0, 3).join(" / "),
    };
  }
  return {
    status: "running",
    label: "Checking capability gap",
    detail: "CEO is checking whether a usable skill already exists.",
  };
}

function renderCeoCapabilityActivity() {
  const activity = getCeoCapabilityActivity();
  if (!activity) return "";
  return `
    <div class="ceo-floating-capability ${escapeHtml(activity.status)}">
      <span class="capability-live-dot"></span>
      <div>
        <strong>${escapeHtml(activity.label)}</strong>
        <small>${escapeHtml(activity.detail || "")}</small>
      </div>
    </div>
  `;
}

function getPendingSkillInstallApproval() {
  const approvals = Array.isArray(state?.skillInstallApprovals) ? state.skillInstallApprovals : [];
  return approvals.find((item) => String(item?.status || "").toLowerCase() === "pending") || null;
}

function skillCapabilityLabel(capability = "") {
  const id = String(capability || "").trim();
  const match = (state?.skillCapabilities || []).find((item) => item.id === id || (item.capabilities || []).includes(id));
  return match?.name || id.replace(/[_-]+/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()) || "新能力";
}

function renderCeoSkillApprovalCard() {
  const approval = getPendingSkillInstallApproval();
  if (!approval) return "";
  const capability = approval.capability || approval.candidate?.capability || "";
  const label = skillCapabilityLabel(capability);
  const permissions = [
    ...(approval.requiredPermissions || []),
    ...(approval.candidate?.permissions || []),
    ...(approval.candidate?.runtime?.permissions || []),
  ].filter(Boolean);
  const permissionText = permissions.length
    ? permissions.slice(0, 3).join(" / ")
    : approval.candidate?.sourceType === "npm_package" || approval.candidate?.sourceType === "github_repo"
      ? "安装外部 skill 并联网校验"
      : "联网调用或注册本地能力";
  return `
    <div class="ceo-floating-approval">
      <strong>需要启用「${escapeHtml(label)}」</strong>
      <small>可用于完成当前任务。预计安装时间：约 1 分钟。权限：${escapeHtml(permissionText)}。</small>
      <div class="ceo-floating-approval-actions">
        <button class="ceo-approval-decision approve" type="button" data-skill-approval-decision="${escapeHtml(approval.id)}" data-status="approved" aria-label="同意启用">✓</button>
        <button class="ceo-approval-decision reject" type="button" data-skill-approval-decision="${escapeHtml(approval.id)}" data-status="rejected" aria-label="暂不启用">×</button>
      </div>
    </div>
  `;
}

function getPendingMissionPermissionApproval() {
  const mission = getCeoDisplayMission();
  const plan = getMissionPlan(mission || {}) || {};
  const issues = Array.isArray(plan.verification?.issues) ? plan.verification.issues : [];
  const issue = issues.find((item) => String(item?.code || "").toUpperCase() === "PERMISSION_NOT_GRANTED");
  if (!mission?.id || !issue) return null;
  const requiredPermissions = Array.isArray(plan.requiredPermissions)
    ? plan.requiredPermissions
    : Array.isArray(plan.required_permissions) ? plan.required_permissions : [];
  const permission = requiredPermissions.find((item) => (
    String(item?.permission || "") === String(issue.target || "")
  )) || requiredPermissions[0] || null;
  if (!permission || ["approved", "rejected"].includes(String(permission.approvalStatus || "").toLowerCase())) return null;
  return { mission, permission, issue };
}

function renderCeoPermissionApprovalCard() {
  const pending = getPendingMissionPermissionApproval();
  if (!pending) return "";
  const { mission, permission } = pending;
  const capability = skillCapabilityLabel(permission.capabilityId || "");
  const permissionLabel = String(permission.permission || "本次操作权限").replace(/_/g, " ");
  return `
    <div class="ceo-floating-approval mission-permission-approval">
      <strong>是否允许本次 Mission 使用「${escapeHtml(permissionLabel)}」？</strong>
      <small>${escapeHtml(permission.reason || `${capability} 需要这项权限才能继续原任务。`)} 仅对当前 Mission 生效，不会修改账号的长期角色权限。</small>
      <div class="ceo-floating-approval-actions text-actions">
        <button class="ceo-permission-decision approve" type="button" data-mission-permission-decision="${escapeHtml(mission.id)}" data-permission-id="${escapeHtml(permission.id || permission.permission || "")}" data-status="approved">是，继续任务</button>
        <button class="ceo-permission-decision reject" type="button" data-mission-permission-decision="${escapeHtml(mission.id)}" data-permission-id="${escapeHtml(permission.id || permission.permission || "")}" data-status="rejected">否，保持暂停</button>
      </div>
    </div>
  `;
}

function getPendingDeploymentChoice() {
  const plan = getMissionPlan(ceoPlanPreviewMission || {}) || getBlueprintMissionPlan(ceoBlueprintPreview || {});
  const issues = plan?.verification?.issues || [];
  const deploymentIssue = issues.find((issue) => [
    "DEPLOYMENT_TARGET_SELECTION_REQUIRED",
    "DEPLOYMENT_PROVIDER_CONFIG_REQUIRED",
  ].includes(String(issue?.code || "").toUpperCase()));
  if (!deploymentIssue) return null;
  const deploymentTargets = state?.deploymentTargets || {};
  return {
    issue: deploymentIssue,
    prompt: ceoBlueprintPreview?.currentRequest || ceoPlanPreviewMission?.founderInput || "",
    selected: deploymentTargets.selected || "",
    targets: Array.isArray(deploymentTargets.targets) ? deploymentTargets.targets : [],
  };
}

function renderCeoDeploymentChoiceCard() {
  const choice = getPendingDeploymentChoice();
  if (!choice || !choice.targets.length) return "";
  return `
    <div class="ceo-deployment-choice">
      <strong>这个应用发布到哪里？</strong>
      <small>请为本次发布明确选择；“上次选择”只作提示。未配置的服务会先打开配置，不会假装发布成功。</small>
      <div class="ceo-deployment-options">
        ${choice.targets.map((target) => `
          <button
            type="button"
            class="${choice.selected === target.id ? "selected" : ""}"
            data-ceo-deployment-choice="${escapeHtml(target.id)}"
          >
            <b>${escapeHtml(target.label)}</b>
            <span>${choice.selected === target.id ? "上次选择 · " : ""}${target.ready ? "已配置，可继续" : "选择并配置"}</span>
            <p>${escapeHtml(target.description || "")}</p>
            <em>${escapeHtml(target.accessNote || "")}</em>
          </button>
        `).join("")}
      </div>
    </div>
  `;
}

function sanitizeCeoAssistantMessage(message = "") {
  const raw = String(message || "");
  const text = cleanDisplayText(raw).trim();
  if (/涔嬪墠鍥炲|Claude 绯粅涓嶅噯纭畖QA 楠岃瘉纭|瀹為檯閰嶇疆|宸插畨鎺?QA/i.test(raw)) {
    return "我是 lamboo 的 CEO Brain，当前按系统配置的模型网关运行。我的职责是理解你的目标、读取上下文和已配置能力，生成 Mission Plan，并按任务需要动态组建跨部门项目团队。";
  }
  if (/This mission has not (?:executed|started execution)|Plan Verifier/i.test(raw)) {
    const reason = /courier|notification|COURIER_AUTH_TOKEN/i.test(raw)
      ? "当前任务需要多渠道通知能力，但通知服务凭证尚未配置"
      : "当前方案缺少必要配置或需要重新规划";
    return `任务尚未开始。执行前检查发现：${reason}。请先完成相关配置，或让我调整为不依赖该能力的方案。`;
  }
  if (/SKILL_CAPABILITY_NOT_READY|COURIER_AUTH_TOKEN|MISSION_PLAN_(?:BLOCKED|NEEDS_REPLAN)/i.test(raw)) {
    const reason = /courier|notification|COURIER_AUTH_TOKEN/i.test(raw)
      ? "当前任务需要多渠道通知能力，但通知服务凭证尚未配置"
      : "当前方案缺少必要配置或需要重新规划";
    return `任务尚未开始。执行前检查发现：${reason}。请先完成相关配置，或让我调整为不依赖该能力的方案。`;
  }
  if (
    containsMojibakeText(text)
    || /鎴戞|姝ｅ湪|鐞嗚В|闇€姹|鍦ㄧ嚎|鎬濊€冧腑|鐵|锛|銆|鐨|璋冨害/u.test(raw)
  ) return "我正在处理当前任务，完成后会在这里同步结果。";
  return text;
}

function renderCeoFloatingAssistant() {
  if (!getProfilePreferences().showCeoPet) return "";
  if (["integrations", "customerService", "settings", "profile"].includes(activeTab)) return "";
  const mission = getCeoDisplayMission();
  const primaryBlocker = getMissionPlanBlockerDetails(mission || {})[0] || null;
  const finalMessage = getMissionFinalCeoMessage(mission || {});
  const assistantMessage = sanitizeCeoAssistantMessage(getCeoAssistantMessage());
  const message = assistantMessage || finalMessage;
  const showDeliveryLink = Boolean(finalMessage && message === finalMessage && !pendingCeoCommand);
  const capabilityActivity = pendingCeoCommand ? "" : renderCeoCapabilityActivity();
  const approvalCard = pendingCeoCommand ? "" : renderCeoSkillApprovalCard();
  const permissionApprovalCard = pendingCeoCommand ? "" : renderCeoPermissionApprovalCard();
  const deploymentChoiceCard = pendingCeoCommand ? "" : renderCeoDeploymentChoiceCard();
  const missionIsExecuting = Boolean(mission?.id && missionExecution?.missionId === mission.id);
  const integrationIsProgressing = Boolean(mission?.id && integrationCredentialProgress?.missionId === mission.id);
  const animationState = integrationIsProgressing
    ? "working"
    : pendingCeoCommand
    ? "thinking"
    : missionIsExecuting
      ? "working"
      : (primaryBlocker || /blocked|failed|error|waiting_input|needs_input/i.test(String(mission?.status || "")) ? "blocked" : (finalMessage ? "done" : "idle"));
  const assistantStatus = integrationIsProgressing
    ? (integrationCredentialProgress?.stage === "deploying" ? "部署中" : "配置中")
    : pendingCeoCommand
    ? "思考中"
    : missionIsExecuting
      ? "执行中"
      : (primaryBlocker?.type === "needs_input"
      ? "待补充"
      : primaryBlocker?.type === "needs_connector"
        ? "待连接"
        : primaryBlocker?.type === "needs_approval"
          ? "待确认"
          : primaryBlocker
            ? "受阻"
            : "在线");
  const blockerAction = !integrationIsProgressing && primaryBlocker && mission?.id
    ? `<button
        class="ceo-floating-blocker-action"
        type="button"
        data-mission-blocker-action="${escapeHtml(primaryBlocker.actionKind || "review_plan")}"
        data-mission-id="${escapeHtml(mission.id)}"
        data-blocker-target="${escapeHtml(primaryBlocker.actionTarget || "")}"
        data-blocker-description="${escapeHtml(primaryBlocker.description || "")}"
      >${escapeHtml(primaryBlocker.buttonLabel || "立即处理")}</button>`
    : "";
  const style = `left:${Math.round(ceoAssistantPosition.left)}px;top:${Math.round(ceoAssistantPosition.top)}px;`;
  return `
    <aside class="ceo-floating-assistant ${pendingCeoCommand ? "thinking" : ""} ${missionIsExecuting || integrationIsProgressing ? "executing" : ""} ${ceoAssistantMobileExpanded ? "mobile-expanded" : ""}" style="${style}" data-ceo-assistant>
      <button class="ceo-floating-avatar" type="button" data-ceo-assistant-drag data-ceo-animation data-ceo-rive-contract="/assets/office/ceo-rive-contract.json" data-ceo-animation-state="${animationState}" aria-label="打开 CEO 小助手消息" aria-expanded="${ceoAssistantMobileExpanded ? "true" : "false"}">
        <canvas class="ceo-rive-canvas" data-ceo-rive-canvas hidden aria-hidden="true"></canvas>
        <span class="agent-avatar-sprite ceo" data-ceo-frame-fallback data-animation-state="${animationState}" aria-hidden="true"></span>
      </button>
      <div class="ceo-floating-bubble">
        <div class="ceo-floating-head">
          <strong>CEO</strong>
          <span>${assistantStatus}</span>
        </div>
        <p>${escapeHtml(message)}${showDeliveryLink ? ` <button class="ceo-inline-delivery-link" type="button" data-open-ceo-deliverables="${escapeHtml(mission?.id || "")}">交付产物</button></p>` : "</p>"}
        ${blockerAction}
        ${deploymentChoiceCard}
        ${permissionApprovalCard}
        ${approvalCard}
        ${capabilityActivity}
      </div>
    </aside>
  `;
}

function getHybridRuntimeView() {
  const runtime = state.hybridRuntime || {};
  const gateway = runtime.cloudControlPlane?.modelGateway || {};
  const enterpriseSecurity = runtime.enterpriseSecurity || {};
  const subscription = gateway.subscription || {};
  return {
    runtimeMode: runtime.runtimeMode || "web_dev_runtime",
    runtimeReady: runtime.localRuntime?.status === "ready",
    gatewayReady: gateway.status === "ready",
    planLabel: subscription.label || "Pro",
    remainingTokens: Number(subscription.remainingTokens || 0),
    usagePercent: Number(subscription.usagePercent || 0),
  };
}

function formatCompactNumber(value) {
  const number = Number(value || 0);
  if (number >= 1000000) return `${(number / 1000000).toFixed(number >= 10000000 ? 0 : 1)}M`;
  if (number >= 1000) return `${Math.round(number / 1000)}K`;
  return String(Math.max(0, Math.round(number)));
}

const pricingPlans = [
  {
    id: "free",
    name: "Free",
    price: "0",
    unit: "/ 月",
    tone: "green",
    icon: "sprout",
    cta: "立即体验",
    features: ["体验 CEO Brain", "本地文件处理", "试跑一个行业需求诊断"],
  },
  {
    id: "plus",
    name: "Plus",
    price: "29",
    unit: "/ 月",
    tone: "green",
    icon: "star",
    cta: "升级 Plus",
    features: ["按已购买版本交付核心流程", "PDF / Word / Excel 处理", "邮件发送", "交付一个核心流程"],
  },
  {
    id: "pro",
    name: "Pro",
    price: "79",
    unit: "/ 月",
    tone: "blue",
    icon: "diamond",
    cta: "升级 Pro",
    recommended: true,
    features: ["已购买行业系统完整启用", "长期监控任务", "外部数据源连接器", "自动日报", "小程序 / 页面 / 视频 / 报告生成"],
  },
  {
    id: "business",
    name: "Business",
    price: "199",
    unit: "/ 月",
    tone: "purple",
    icon: "building",
    cta: "联系销售",
    features: ["多店铺 / 多产线 / 多门店", "团队账号", "更高 Token 额度", "本地数据连接器", "审计日志", "企业知识库"],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: "联系咨询",
    unit: "",
    tone: "orange",
    icon: "shield",
    cta: "预约咨询",
    features: ["私有部署 / BYOK / 专属模型 / 行业深度定制 / 专属支持"],
  },
];

function getCurrentPlanId() {
  const accountPlan = state?.accountControl?.subscription?.plan;
  if (accountPlan) return String(accountPlan).toLowerCase();
  const runtime = state?.hybridRuntime || {};
  const gateway = runtime.cloudControlPlane?.modelGateway || {};
  return String(gateway.subscription?.plan || "pro").toLowerCase();
}

function getAccountControlView() {
  const accountControl = state.accountControl || {};
  const account = accountControl.account || {};
  const subscription = accountControl.subscription || {};
  const quota = accountControl.quota || {};
  const device = accountControl.device || {};
  const blockers = accountControl.runtimeLicense?.blockers || [];
  const monthlyTokens = Number(quota.monthlyTokens ?? subscription.monthlyTokens ?? 0);
  const remainingTokens = Number(quota.remainingTokens ?? subscription.remainingTokens ?? 0);
  return {
    account,
    subscription,
    quota,
    device,
    blockers,
    isLoggedIn: account.status === "authenticated",
    isDeviceBound: device.status === "bound",
    planLabel: subscription.label || "Pro",
    remainingTokens,
    monthlyTokens,
    usedTokens: Number(quota.usedTokens ?? subscription.usedTokens ?? Math.max(0, monthlyTokens - remainingTokens)),
    resetAt: quota.resetAt || subscription.cycleEnd || "",
  };
}

function markAccountLoggedOutLocally() {
  try {
    localStorage.setItem(accountLogoutOverrideKey, String(Date.now()));
  } catch {}
}

function clearAccountLogoutOverride() {
  try {
    localStorage.removeItem(accountLogoutOverrideKey);
  } catch {}
}

function hasAccountLogoutOverride() {
  try {
    return Boolean(localStorage.getItem(accountLogoutOverrideKey));
  } catch {
    return false;
  }
}

function forceGuestAccountControl() {
  if (!state) state = {};
  const previous = state.accountControl || {};
  const previousRuntime = previous.runtimeLicense || {};
  const blockers = new Set(previousRuntime.blockers || []);
  blockers.add("ACCOUNT_LOGIN_REQUIRED");
  state.accountControl = {
    ...previous,
    account: {
      ...(previous.account || {}),
      status: "guest",
      accountId: "",
      email: "",
      emailMasked: "",
      displayName: "",
      workspaceId: "",
      workspaceName: "",
      loginMethod: "logged_out",
      lastLoginAt: "",
    },
    runtimeLicense: {
      ...previousRuntime,
      status: "needs_attention",
      blockers: Array.from(blockers),
    },
  };
  state.cloudUser = null;
  return state.accountControl;
}

function getAccountHeaderView() {
  const accountView = getAccountControlView();
  if (!accountView.isLoggedIn) {
    return {
      isLoggedIn: false,
      avatar: "登",
      title: "登录",
      subtitle: "未登录",
      menuTitle: "未登录",
      menuSubtitle: "登录后同步套餐和设备授权",
    };
  }
  const account = accountView.account || {};
  const workspaceName = account.workspaceName || state?.tenant?.name || "lamboo 工作空间";
  const accountLabel = account.emailMasked || account.displayName || "已登录";
  return {
    isLoggedIn: true,
    avatar: (workspaceName[0] || accountLabel[0] || "L").toUpperCase(),
    title: workspaceName,
    subtitle: account.displayName || account.emailMasked || "已登录",
    menuTitle: accountLabel,
    menuSubtitle: workspaceName,
  };
}

function mergeControlPlanePayload(payload = {}, options = {}) {
  if (!payload || typeof payload !== "object") return state;
  const previousEvalCases = state?.evalCases || [];
  const allowStateMerge = options.allowState === true;
  if (allowStateMerge && payload.state) {
    state = {
      ...payload.state,
      evalCases: payload.state.evalCases || previousEvalCases,
    };
  }
  if (!state) state = {};
  if (payload.accountControl) state.accountControl = payload.accountControl;
  if (payload.billingGateway) state.billingGateway = payload.billingGateway;
  if (payload.user) state.cloudUser = payload.user;
  if (payload.checkout) state.lastCheckout = payload.checkout;
  if (hasAccountLogoutOverride() && state?.accountControl?.account?.status === "authenticated") {
    forceGuestAccountControl();
  }
  return state;
}

function stateProfileEmail() {
  return String(state?.profile?.contactEmail || state?.profile?.email?.username || "").trim().toLowerCase();
}

function accountPayloadNeedsFullStateReload(payload = {}) {
  if (!payload?.accountControl) return false;
  const incomingAccount = payload.accountControl.account || {};
  if (incomingAccount.status !== "authenticated") return false;
  const incomingAccountId = String(incomingAccount.accountId || "").trim();
  const incomingEmail = String(incomingAccount.email || "").trim().toLowerCase();
  const currentAccount = state?.accountControl?.account || {};
  const currentAccountId = String(currentAccount.accountId || "").trim();
  if (incomingAccountId && currentAccountId && incomingAccountId !== currentAccountId) return true;
  const currentProfileEmail = stateProfileEmail();
  return Boolean(incomingEmail && currentProfileEmail && incomingEmail !== currentProfileEmail);
}

async function reloadAccountScopedState() {
  if (accountScopedStateReloadInFlight) return false;
  accountScopedStateReloadInFlight = true;
  try {
    updateFromPayload(await api("/api/state"));
    ensureStateSelections();
    return true;
  } finally {
    accountScopedStateReloadInFlight = false;
  }
}

function applyLocalLogoutState(payload = {}) {
  if (!state) state = {};
  markAccountLoggedOutLocally();
  mergeControlPlanePayload(payload);
  const accountControl = forceGuestAccountControl();
  disconnectCustomerServiceSocket("auth_required");
  return accountControl;
}

function openLogoutConfirmModal() {
  accountMenuOpen = false;
  logoutConfirmModal = { busy: false };
  render();
}

function closeLogoutConfirmModal() {
  if (accountLogoutInFlight) return;
  logoutConfirmModal = null;
  render();
}

async function logoutAccountFromUi() {
  if (accountLogoutInFlight) return;
  accountLogoutInFlight = true;
  logoutConfirmModal = { busy: true };
  accountMenuOpen = false;
  render();
  applyLocalLogoutState();
  logoutConfirmModal = null;
  render();
  try {
    const result = await api("/api/account/logout", { method: "POST", body: JSON.stringify({}) });
    applyLocalLogoutState(result);
    await loadState();
  } catch (error) {
    applyLocalLogoutState();
    authModal = {
      step: "email",
      email: state.profile?.email?.username || "",
      notice: error.message || "退出登录失败。",
    };
  } finally {
    accountLogoutInFlight = false;
    render();
  }
}

function shouldEnforceAccountGate() {
  const runtime = state?.cloudControlPlaneRuntime || {};
  if (runtime.external === true || runtime.externalControlPlane === true) return true;
  if (String(runtime.enforcement || "").toLowerCase() === "strict") return true;
  const blockers = getAccountControlView().blockers || [];
  return blockers.includes("ACCOUNT_LOGIN_REQUIRED") && String(runtime.mode || "").includes("cloud");
}

function getAccountGateBlocker() {
  if (!shouldEnforceAccountGate()) return null;
  const accountView = getAccountControlView();
  if (!accountView.isLoggedIn) {
    return {
      code: "ACCOUNT_LOGIN_REQUIRED",
      title: "需要先登录 lamboo",
      message: "继续派发任务前，请先登录账号。套餐、额度和设备授权会从云端 Control Plane 同步。",
    };
  }
  if (!accountView.isDeviceBound || accountView.blockers.includes("DEVICE_BINDING_REQUIRED")) {
    return {
      code: "DEVICE_BINDING_REQUIRED",
      title: "需要绑定当前设备",
      message: "当前电脑还没有绑定到这个账号。系统会尝试自动绑定，失败时再提示你处理。",
    };
  }
  if (accountView.blockers.includes("SUBSCRIPTION_EXPIRED") || accountView.subscription?.status === "expired") {
    return {
      code: "SUBSCRIPTION_EXPIRED",
      title: "套餐已到期",
      message: "当前套餐已经到期，续费后才能继续派发任务和调用模型。",
    };
  }
  if (accountView.blockers.includes("SUBSCRIPTION_INACTIVE")) {
    return {
      code: "SUBSCRIPTION_INACTIVE",
      title: "套餐未激活",
      message: "当前套餐还没有激活，请完成支付或联系管理员开通。",
    };
  }
  if (Number(accountView.remainingTokens || 0) <= 0 || accountView.blockers.includes("TOKEN_QUOTA_EXHAUSTED")) {
    return {
      code: "TOKEN_QUOTA_EXHAUSTED",
      title: "额度不足",
      message: "当前套餐额度不足，升级或补充额度后才能继续派发任务。",
    };
  }
  return null;
}

function maybeShowStartupAuthPrompt() {
  if (startupAuthPromptDismissed || authModal || !shouldEnforceAccountGate()) return;
  const accountView = getAccountControlView();
  if (accountView.isLoggedIn) return;
  authModal = {
    step: "email",
    email: state?.profile?.email?.username || "",
    notice: "登录后同步套餐、额度和设备授权。",
  };
}

async function refreshControlPlaneState({ silent = true } = {}) {
  const errors = [];
  let needsFullStateReload = false;
  const [accountResult, billingResult] = await Promise.allSettled([
    api("/api/account/status"),
    api("/api/billing/status"),
  ]);
  if (
    accountResult.status === "rejected"
    && (accountResult.reason?.status === 401 || accountResult.reason?.code === "ACCOUNT_LOGIN_REQUIRED")
  ) {
    forceGuestAccountControl();
    disconnectCustomerServiceSocket("auth_required");
  }
  for (const [result, fallback] of [[accountResult, "账号状态同步失败"], [billingResult, "套餐状态同步失败"]]) {
    if (result.status === "fulfilled") {
      needsFullStateReload = accountPayloadNeedsFullStateReload(result.value) || needsFullStateReload;
      mergeControlPlanePayload(result.value);
    } else if (result.reason?.status !== 401) {
      errors.push(result.reason?.message || fallback);
    }
  }
  if (needsFullStateReload) {
    try {
      await reloadAccountScopedState();
    } catch (error) {
      errors.push(error.message || "账号工作区同步失败");
    }
  }
  accountSyncError = errors.join("；");
  if (!errors.length) controlPlaneLastSyncedAt = Date.now();
  if (!silent && accountSyncError) {
    authModal = {
      step: "email",
      email: state?.profile?.email?.username || "",
      notice: accountSyncError,
    };
  }
  return !errors.length;
}

function stopPricingOrderPolling() {
  if (!pricingOrderPoller) return;
  clearInterval(pricingOrderPoller);
  pricingOrderPoller = null;
}

function updatePricingPaymentStatus(message = "", tone = "info") {
  if (!pricingModal) return;
  pricingModal = {
    ...pricingModal,
    notice: String(message || ""),
    noticeTone: tone,
  };
  const statusNode = document.querySelector("[data-pricing-payment-status]");
  if (!statusNode) return;
  statusNode.textContent = pricingModal.notice;
  statusNode.dataset.tone = tone;
}

function startPricingOrderPolling(orderId = "", planName = "") {
  const targetOrderId = String(orderId || "").trim();
  if (!targetOrderId) return;
  stopPricingOrderPolling();
  let attempts = 0;
  let inFlight = false;
  const pollOrder = async () => {
    if (inFlight || pricingModal?.orderId !== targetOrderId) return;
    inFlight = true;
    attempts += 1;
    updatePricingPaymentStatus("正在确认支付宝付款结果，请勿重复付款。", "info");
    try {
      const result = await api(`/api/billing/orders/${encodeURIComponent(targetOrderId)}`);
      mergeControlPlanePayload(result);
      const order = result.order || {};
      if (order.status === "paid" || order.subscriptionAppliedAt) {
        stopPricingOrderPolling();
        await refreshControlPlaneState({ silent: true });
        pricingModal = {
          ...(pricingModal || {}),
          selectedPlan: order.plan || pricingModal?.selectedPlan || getCurrentPlanId(),
          selectedProvider: order.provider || pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
          orderId: "",
          checkoutUrl: "",
          qrImageDataUrl: "",
          notice: `${planName || "套餐"} 已生效，套餐权益和 Token 额度已刷新。`,
          noticeTone: "success",
        };
        render();
        return;
      }
      if (attempts >= 60) {
        stopPricingOrderPolling();
        updatePricingPaymentStatus("暂未收到支付结果。如果已经付款，系统仍会通过支付宝通知自动生效，请勿重复付款。", "warning");
        return;
      }
      const warning = String(result.warning?.message || "").trim();
      updatePricingPaymentStatus(
        warning || "正在确认支付宝付款结果，请勿重复付款。",
        warning ? "warning" : "info",
      );
    } catch (error) {
      updatePricingPaymentStatus(
        attempts >= 5
          ? "支付宝支付结果同步稍有延迟，系统正在继续自动确认，请勿重复付款。"
          : "正在连接支付宝确认支付结果，请稍候。",
        "warning",
      );
    } finally {
      inFlight = false;
    }
  };
  pricingOrderPoller = setInterval(pollOrder, 3000);
  void pollOrder();
}

async function bindCurrentAccountDevice() {
  const result = await api("/api/account/device/bind", {
    method: "POST",
    body: JSON.stringify(buildClientDevicePayload()),
  });
  mergeControlPlanePayload(result);
  return result;
}

function buildClientDevicePayload() {
  const nav = typeof navigator === "undefined" ? {} : navigator;
  const scr = typeof screen === "undefined" ? {} : screen;
  const timezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  })();
  const raw = [
    nav.userAgent || "browser",
    nav.platform || "",
    scr.width || "",
    scr.height || "",
    timezone,
  ].join("|");
  let hash = 0;
  for (let index = 0; index < raw.length; index += 1) {
    hash = ((hash << 5) - hash + raw.charCodeAt(index)) | 0;
  }
  const deviceId = `web_${Math.abs(hash).toString(36)}`;
  const isDesktopRuntime = Boolean(window.localRuntime?.isDesktop || window.localRuntime?.runtime === "desktop");
  const isMobile = !isDesktopRuntime && (
    /android|iphone|ipad|ipod|mobile/i.test(String(nav.userAgent || ""))
    || (Number(nav.maxTouchPoints || 0) > 1 && Math.min(Number(scr.width || 9999), Number(scr.height || 9999)) < 900)
  );
  const runtime = isDesktopRuntime ? "desktop" : (isMobile ? "mobile" : "browser");
  return {
    deviceId,
    deviceName: isDesktopRuntime
      ? `lamboo Desktop ${nav.platform || ""}`.trim()
      : isMobile
        ? `Mobile ${nav.platform || "Browser"}`
        : nav.platform ? `Web ${nav.platform}` : "Web Browser",
    devicePlatform: nav.platform || "browser",
    deviceRuntime: runtime,
    desktopRuntime: isDesktopRuntime,
  };
}

function formatAccountControlError(error, fallback = "账号控制面操作失败。") {
  const code = String(error?.code || "");
  const message = String(error?.message || error?.error || "");
  if (code === "DEVICE_LIMIT_REACHED" || /Device limit reached/i.test(message)) {
    return "当前套餐的设备数量已达上限。账号已登录，但这台设备暂时未授权；请在运营后台解绑旧设备，或升级套餐后再绑定本机。";
  }
  if (code === "ACCOUNT_LOGIN_REQUIRED") return "请先完成邮箱验证码登录。";
  return message || fallback;
}

async function ensureMissionDispatchAllowed() {
  if (Date.now() - controlPlaneLastSyncedAt > 15000) {
    await refreshControlPlaneState({ silent: true });
  }
  let blocker = getAccountGateBlocker();
  if (!blocker) return true;
  if (blocker.code === "ACCOUNT_LOGIN_REQUIRED") {
    authModal = {
      step: "email",
      email: state?.profile?.email?.username || "",
      notice: blocker.message,
    };
    render();
    return false;
  }
  if (blocker.code === "DEVICE_BINDING_REQUIRED") {
    try {
      await bindCurrentAccountDevice();
      blocker = getAccountGateBlocker();
      if (!blocker) return true;
    } catch (error) {
      blocker = {
        ...blocker,
        message: formatAccountControlError(error, blocker.message),
      };
    }
  }
  if (blocker.code === "TOKEN_QUOTA_EXHAUSTED" || blocker.code === "DEVICE_BINDING_REQUIRED") {
    pricingModal = {
      selectedPlan: getCurrentPlanId(),
      selectedProvider: state?.billingGateway?.mainlandPayments?.preferred || "alipay",
      notice: blocker.message,
    };
  } else {
    authModal = {
      step: "email",
      email: state?.profile?.email?.username || "",
      notice: blocker.message,
    };
  }
  render();
  return false;
}

function renderPricingModal() {
  if (!pricingModal) return "";
  const currentPlanId = getCurrentPlanId();
  const selectedPlanId = pricingModal.selectedPlan || currentPlanId;
  const billing = state.billingGateway || {};
  const preferredProvider = pricingModal.selectedProvider || billing.mainlandPayments?.preferred || billing.provider?.provider || "alipay";
  const providerOptions = [
    { id: "alipay", label: "支付宝" },
    { id: "wechat_pay", label: "微信支付" },
  ];
  const paymentActive = Boolean(pricingModal.orderId && pricingModal.qrImageDataUrl);
  const selectedPlan = pricingPlans.find((plan) => plan.id === selectedPlanId);
  return `
    <div class="pricing-backdrop">
      <article class="pricing-modal ${paymentActive ? "payment-active" : ""}" role="dialog" aria-modal="true" aria-label="${paymentActive ? "支付宝扫码付款" : "选择适合你的方案"}">
        <button class="pricing-close" type="button" data-close-pricing aria-label="关闭">&times;</button>
        <header class="pricing-modal-head">
          <h3>${paymentActive ? `支付 ${escapeHtml(selectedPlan?.name || "套餐")}` : "升级当前行业系统方案"}</h3>
          <p>${paymentActive ? "请扫描下方完整二维码。支付完成后系统会自动确认并刷新套餐。" : "行业版本由购买或交付配置绑定，这里只调整团队规模、Token 额度和安全能力。"}</p>
        </header>
        ${paymentActive ? `
          <section class="pricing-payment-panel" data-pricing-payment-panel aria-label="支付宝扫码支付">
            <div class="pricing-payment-qr">
              <img src="${escapeHtml(pricingModal.qrImageDataUrl)}" alt="支付宝沙箱支付二维码">
            </div>
            <div class="pricing-payment-copy">
              <span>支付订单已创建</span>
              <h4>使用支付宝沙箱 App 扫码付款</h4>
              <p>请使用平台提供的沙箱买家账号登录支付宝沙箱 App 后扫码。支付完成后，本页面会自动确认并刷新套餐。</p>
              <small>订单号：${escapeHtml(pricingModal.orderId)}</small>
              <button type="button" class="pricing-payment-change" data-pricing-reset-payment>返回选择其他套餐</button>
            </div>
          </section>
          ${pricingModal.notice ? `<div class="pricing-notice" data-pricing-payment-status data-tone="${escapeHtml(pricingModal.noticeTone || "info")}">${escapeHtml(pricingModal.notice)}</div>` : ""}
        ` : `
          ${pricingModal.notice ? `<div class="pricing-notice" data-pricing-payment-status data-tone="${escapeHtml(pricingModal.noticeTone || "info")}">${escapeHtml(pricingModal.notice)}</div>` : ""}
          <div class="pricing-plan-grid">
          ${pricingPlans.map((plan) => {
            const isCurrent = plan.id === currentPlanId;
            const isSelected = plan.id === selectedPlanId;
            return `
              <section class="pricing-card pricing-${escapeHtml(plan.tone)} ${plan.recommended ? "recommended" : ""} ${isCurrent ? "current" : ""} ${isSelected ? "selected" : ""}">
                ${plan.recommended ? '<span class="pricing-recommend">推荐</span>' : ""}
                ${isCurrent ? '<span class="pricing-current">当前方案</span>' : ""}
                <div class="pricing-icon pricing-icon-${escapeHtml(plan.icon)}" aria-hidden="true"></div>
                <h4>${escapeHtml(plan.name)}</h4>
                <div class="pricing-price">
                  ${plan.price === "联系咨询"
                    ? `<strong>${escapeHtml(plan.price)}</strong>`
                    : `<span>&yen;</span><strong>${escapeHtml(plan.price)}</strong><em>${escapeHtml(plan.unit)}</em>`}
                </div>
                <div class="pricing-divider"></div>
                <ul>
                  ${plan.features.map((feature) => `<li><span></span>${escapeHtml(feature)}</li>`).join("")}
                </ul>
                ${plan.id !== "free" && plan.id !== "enterprise"
                  ? `<div class="pricing-pay-options">
                      ${providerOptions.map((provider) => `
                        <button class="${preferredProvider === provider.id ? "active" : ""}" type="button" data-pricing-provider="${escapeHtml(provider.id)}">
                          ${escapeHtml(provider.label)}
                        </button>
                      `).join("")}
                    </div>`
                  : ""}
                <button class="pricing-cta" type="button" data-pricing-plan="${escapeHtml(plan.id)}">
                  ${escapeHtml(isCurrent ? "当前使用中" : plan.cta)}
                </button>
              </section>
            `;
          }).join("")}
          </div>
        `}
        <footer class="pricing-modal-foot">
          <div>
            <span class="pricing-lock" aria-hidden="true"></span>
            <p>所有方案均可随时升级或取消，数据安全有保障</p>
          </div>
          <button type="button" data-close-pricing>关闭</button>
        </footer>
      </article>
    </div>
  `;
}

function renderAuthModal() {
  if (!authModal) return "";
  const step = authModal.step || "email";
  const isCodeStep = step === "code";
  const emailValue = authModal.email || state.profile?.email?.username || "";
  return `
    <div class="pricing-backdrop auth-backdrop" data-close-auth>
      <article class="auth-modal" role="dialog" aria-modal="true" aria-label="lamboo 登录授权">
        <button class="pricing-close" type="button" data-close-auth aria-label="关闭">&times;</button>
        <header class="pricing-modal-head auth-modal-head">
          <h3>登录 lamboo</h3>
          <p>使用邮箱验证码登录，同步套餐、额度和设备授权。你的文件、知识库和企业数据默认保留在本机。</p>
        </header>
        <div class="auth-form">
          <label>
            <span>邮箱地址</span>
            <input id="authEmail" type="email" value="${escapeHtml(emailValue)}" placeholder="name@company.com" ${isCodeStep ? "readonly" : ""} />
          </label>
          ${isCodeStep ? `
            <label>
              <span>验证码</span>
              <input id="authCode" type="text" inputmode="numeric" maxlength="6" placeholder="6 位验证码" />
            </label>
            <p class="auth-hint">验证码已发送至 ${escapeHtml(authModal.emailMasked || authModal.email || "")}，10 分钟内有效。</p>
          ` : `
            <p class="auth-hint">系统会通过集成中心配置的 SMTP 发送验证码；如果未配置，会明确提示缺少的配置项。</p>
          `}
          ${authModal.notice ? `<div class="auth-notice">${escapeHtml(authModal.notice)}</div>` : ""}
        </div>
        <footer class="auth-actions">
          <button type="button" data-close-auth>取消</button>
          ${isCodeStep
            ? `<button class="primary" type="button" data-auth-verify-code ${authModal.busy ? "disabled" : ""}>完成登录</button>`
            : `<button class="primary" type="button" data-auth-send-code ${authModal.busy ? "disabled" : ""}>发送验证码</button>`}
        </footer>
      </article>
    </div>
  `;
}

function renderLogoutConfirmModal() {
  if (!logoutConfirmModal) return "";
  const isBusy = Boolean(logoutConfirmModal.busy || accountLogoutInFlight);
  return `
    <div class="pricing-backdrop auth-backdrop" data-close-logout-confirm>
      <article class="auth-modal logout-confirm-modal" role="dialog" aria-modal="true" aria-label="确认退出登录">
        <button class="pricing-close" type="button" data-close-logout-confirm aria-label="关闭">&times;</button>
        <header class="pricing-modal-head auth-modal-head">
          <h3>确定退出登录吗？</h3>
          <p>退出后，本机将清除当前账号登录状态。再次使用套餐、额度和设备授权时，需要重新通过邮箱验证码登录。</p>
        </header>
        <footer class="auth-actions">
          <button type="button" data-close-logout-confirm ${isBusy ? "disabled" : ""}>取消</button>
          <button class="danger" type="button" data-confirm-account-logout ${isBusy ? "disabled" : ""}>${isBusy ? "正在退出..." : "退出登录"}</button>
        </footer>
      </article>
    </div>
  `;
}

function renderHybridRuntimePanel() {
  const runtime = state.hybridRuntime || {};
  const lifecycle = state.commercialLifecycle || {};
  const accountView = getAccountControlView();
  const localRuntime = runtime.localRuntime || {};
  const gateway = runtime.cloudControlPlane?.modelGateway || {};
  const enterpriseSecurity = runtime.enterpriseSecurity || {};
  const subscription = gateway.subscription || {};
  const privacy = runtime.privacyBoundary || {};
  const providers = (gateway.providers || []).filter((item) => item.configured);
  const localOnly = privacy.localOnly || [];
  const neverUpload = privacy.neverUpload || [];
  const sourceCounts = privacy.sourceCounts || {};
  const remainingTokens = Number(accountView.remainingTokens || subscription.remainingTokens || 0);
  const monthlyTokens = Number(accountView.monthlyTokens || subscription.monthlyTokens || 0);
  const accountLabel = accountView.isLoggedIn ? (accountView.account.emailMasked || accountView.account.displayName || "已登录") : "待登录";
  const deviceLabel = accountView.isDeviceBound ? "已绑定" : "待绑定";
  return `
    <article class="enterprise-card hybrid-runtime-panel">
      <div class="hybrid-runtime-main">
        <div>
          <span class="eyebrow">Hybrid Runtime</span>
          <h3>桌面本地运行 + 云端模型网关</h3>
          <p>${escapeHtml(privacy.userVisiblePromise || "企业原始文件、账号密钥和后台数据默认留在本机；云端只处理完成任务所需的最小上下文。")}</p>
        </div>
        <div class="hybrid-runtime-status">
          ${renderEnterpriseStatus(localRuntime.status || "needs_config", localRuntime.status === "ready" ? "本地就绪" : "待检查")}
          ${renderEnterpriseStatus(gateway.status || "needs_config", gateway.status === "ready" ? "模型就绪" : "模型待配置")}
          ${renderEnterpriseStatus(enterpriseSecurity.status || "needs_config", enterpriseSecurity.status === "ready" ? enterpriseSecurity.label || "安全就绪" : "安全待配置")}
        </div>
      </div>
      <div class="hybrid-runtime-grid">
        <div>
          <small>当前套餐</small>
          <strong>${escapeHtml(accountView.planLabel || subscription.label || "Pro")}</strong>
          <span>${escapeHtml(formatCompactNumber(remainingTokens))} / ${escapeHtml(formatCompactNumber(monthlyTokens))} tokens</span>
        </div>
        <div>
          <small>账号授权</small>
          <strong>${escapeHtml(accountLabel)}</strong>
          <span>${accountView.isLoggedIn ? "Cloud Control Plane 已识别" : "登录后同步套餐和额度"}</span>
        </div>
        <div>
          <small>设备授权</small>
          <strong>${escapeHtml(deviceLabel)}</strong>
          <span>${escapeHtml(String(accountView.device.boundCount || 0))} / ${escapeHtml(String(accountView.device.limit || 1))} 台设备</span>
        </div>
        <div>
          <small>本地数据</small>
          <strong>${escapeHtml(String((sourceCounts.uploads || 0) + (sourceCounts.documents || 0) + (sourceCounts.knowledge || 0)))}</strong>
          <span>附件、文档、知识库留在本机</span>
        </div>
        <div>
          <small>模型供应商</small>
          <strong>${escapeHtml(providers.length ? providers.map((item) => item.label).join(" / ") : "未配置")}</strong>
          <span>${gateway.policy?.ownerApiKeysExposedToClient === false ? "API Key 不下发到浏览器" : "需要安全检查"}</span>
        </div>
        <div>
          <small>企业安全模式</small>
          <strong>${escapeHtml(enterpriseSecurity.label || "普通模式")}</strong>
          <span>${escapeHtml(enterpriseSecurity.routing?.tokenBilling || "lamboo_token_quota")}</span>
        </div>
        <div>
          <small>永不上传</small>
          <strong>${escapeHtml(String(neverUpload.length))} 类</strong>
          <span>${escapeHtml(neverUpload.slice(0, 3).join(" / ") || "-")}</span>
        </div>
      </div>
      <div class="hybrid-runtime-tags">
        ${localOnly.slice(0, 6).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
      </div>
      <div class="account-control-actions">
        <button type="button" data-account-action="login">${accountView.isLoggedIn ? "刷新登录" : "登录授权"}</button>
        <button type="button" data-account-action="bind-device">${accountView.isDeviceBound ? "刷新设备" : "绑定本机"}</button>
        <button type="button" data-open-pricing>查看套餐</button>
      </div>
      ${lifecycle.nextAction?.message ? `<div class="integration-plain-note">${escapeHtml(lifecycle.nextAction.message)}</div>` : ""}
    </article>
  `;
}

function renderAccountMenu() {
  const accountHeader = getAccountHeaderView();
  const loggedInActions = accountHeader.isLoggedIn
    ? `
      <button class="account-menu-item" type="button" data-account-menu-view="profile" role="menuitem">
        <span class="account-menu-icon account-menu-icon-user"></span>
        <span>个人资料</span>
      </button>
      <button class="account-menu-item" type="button" data-open-pricing role="menuitem">
        <span class="account-menu-icon account-menu-icon-settings"></span>
        <span>套餐与设备</span>
      </button>
    `
    : `
      <button class="account-menu-item primary" type="button" data-account-action="login" role="menuitem">
        <span class="account-menu-icon account-menu-icon-user"></span>
        <span>登录账号</span>
      </button>
      <button class="account-menu-item" type="button" data-open-pricing role="menuitem">
        <span class="account-menu-icon account-menu-icon-settings"></span>
        <span>查看套餐</span>
      </button>
    `;
  const logoutAction = accountHeader.isLoggedIn
    ? `
      <div class="account-menu-divider"></div>
      <button class="account-menu-item danger" type="button" data-account-logout role="menuitem">
        <span class="account-menu-icon account-menu-icon-logout"></span>
        <span>退出登录</span>
      </button>
    `
    : "";
  return `
    <div class="account-menu" role="menu" aria-label="账户菜单">
      <div class="account-menu-account">
        <span class="account-menu-avatar">${escapeHtml(accountHeader.avatar)}</span>
        <div>
          <strong>${escapeHtml(accountHeader.menuTitle)}</strong>
          <small>${escapeHtml(accountHeader.menuSubtitle)}</small>
        </div>
      </div>
      <div class="account-menu-divider"></div>
      ${loggedInActions}
      <button class="account-menu-item" type="button" data-account-menu-view="settings" role="menuitem">
        <span class="account-menu-icon account-menu-icon-settings"></span>
        <span>设置</span>
        <small>Ctrl+,</small>
      </button>
      ${logoutAction}
    </div>
  `;
}

function renderOfficeAgentInspector() {
  if (!selectedOfficeAgentId) return "";
  const organization = getOrganizationRuntime();
  const employee = (organization.roster || []).find((item) => item.id === selectedOfficeAgentId);
  if (!employee) return "";
  const department = (organization.departments || []).find((item) => item.id === employee.departmentId) || {};
  const role = (organization.roleTemplates || []).find((item) => item.id === employee.roleId) || {};
  const runtimeState = organization.runtime?.employeeStates?.[employee.id] || {};
  const mission = getCeoDisplayMission() || {};
  const assignment = getOfficeAssignments(mission).find((item) => (
    item.agentInstanceId === employee.id || item.roleId === employee.roleId
  )) || null;
  const task = assignment
    ? getMissionPlanTasks(mission).find((item) => String(item.id || "") === String(assignment.taskId || "")) || null
    : null;
  const runtimeMatchesMission = !mission.id
    || !runtimeState.missionId
    || String(runtimeState.missionId) === String(mission.id);
  const currentTask = task?.goal
    || task?.expectedOutput
    || assignment?.taskGoal
    || (runtimeMatchesMission ? runtimeState.currentTask : "")
    || "当前无分配任务，处于待命状态。";
  const expectedOutput = task?.expectedOutput
    || assignment?.expectedOutput
    || (runtimeMatchesMission ? runtimeState.expectedOutput : "");
  const events = (organization.runtime?.events || [])
    .filter((item) => item.employeeId === employee.id)
    .filter((item) => !mission.id || !item.missionId || String(item.missionId) === String(mission.id))
    .slice(0, 5);
  // Employee cards, the Pixi panorama and this inspector must resolve status
  // from the same Mission-aware contract. The organization runtime can still
  // contain a previous `thinking` event after Plan Verifier blocks the Mission;
  // reading that cache directly would make the inspector disagree with the card.
  const status = officeAgentStatus(mission, employee, assignment);
  return `
    <div class="office-agent-inspector-backdrop" data-office-agent-inspector-backdrop>
      <article class="office-agent-inspector" role="dialog" aria-modal="true" aria-label="${escapeHtml(employee.displayName || employee.title)} 岗位详情">
        <header style="--department-accent:${escapeHtml(department.accent || "#2563eb")}">
          <div class="office-inspector-avatar ${escapeHtml(status)}" data-office-avatar="${escapeHtml(employee.id || "")}">
            <span class="office-agent-sprite sprite-${escapeHtml(officeSpriteKey(employee))}" style="--role-accent:${escapeHtml(officeRoleAccent(employee))}"></span>
          </div>
          <div>
            <span>${escapeHtml(department.name || "AI 公司")}</span>
            <h3>${escapeHtml(employee.displayName || employee.title)}</h3>
            <p>${escapeHtml(employee.title || role.title || "AI 员工")} · ${escapeHtml(officeStatusLabel(status))}</p>
          </div>
          <button class="icon-button" type="button" data-close-office-agent-inspector aria-label="关闭员工详情">×</button>
        </header>
        <div class="office-inspector-body">
          <section>
            <strong>当前工作</strong>
            <p>${escapeHtml(currentTask)}</p>
            ${expectedOutput ? `<small>预期产出：${escapeHtml(expectedOutput)}</small>` : ""}
          </section>
          <section>
            <strong>岗位能力</strong>
            <div class="office-capability-list">${(role.capabilities || []).map((item) => `<span>${escapeHtml(item.replaceAll("_", " "))}</span>`).join("") || "<span>岗位能力待配置</span>"}</div>
          </section>
          <dl>
            <div><dt>执行引擎</dt><dd>${escapeHtml(employee.engineStageKey || "CEO")}</dd></div>
            <div><dt>角色形象</dt><dd>${escapeHtml(employee.avatar?.palette || "default")} · ${escapeHtml(employee.avatar?.accessory || "work badge")}</dd></div>
            <div><dt>任务编号</dt><dd>${escapeHtml(assignment?.taskId || (runtimeMatchesMission ? runtimeState.taskId : "") || "-")}</dd></div>
            <div><dt>运行编号</dt><dd>${escapeHtml(assignment?.runId || (runtimeMatchesMission ? runtimeState.runId : "") || "-")}</dd></div>
          </dl>
          <section>
            <strong>最近组织事件</strong>
            <div class="office-event-list">
              ${events.map((event) => `<span><i class="${escapeHtml(event.status || "idle")}"></i>${escapeHtml(officeStatusLabel(event.status))}<time>${escapeHtml(formatTime(event.occurredAt) || "刚刚")}</time></span>`).join("") || "<p>暂无运行事件。</p>"}
            </div>
          </section>
        </div>
      </article>
    </div>
  `;
}

function renderShell(content) {
  const hiddenTabs = {
    profile: { id: "profile", label: "个人中心", sub: "Profile" },
    settings: { id: "settings", label: "设置", sub: "Settings" },
  };
  const visibleTabs = getVisibleAppTabs();
  const activeMeta = visibleTabs.find((tab) => tab.id === activeTab) || hiddenTabs[activeTab] || visibleTabs[0] || appTabs[0];
  const accountHeader = getAccountHeaderView();
  const html = `
    <div class="enterprise-app ${sidebarCollapsed ? "sidebar-collapsed" : ""}">
      <header class="globalbar">
        <div class="global-brand">
          <img class="global-brand-logo" src="/assets/brand/lamboo-logo-design.png" alt="lamboo Multi-Agent Collaboration System" />
        </div>
        <nav class="global-links" aria-label="顶部导航">
          <button type="button" class="global-link active" data-tab-jump="ceo"><span class="top-icon top-icon-workflow"></span>LAMBOO WORKSPACE</button>
          <button type="button" class="global-link" data-tab-jump="integrations"><span class="top-icon top-icon-api"></span>API & 集成</button>
          <button type="button" class="global-link" id="operationGuide"><span class="top-icon top-icon-help"></span>帮助中心</button>
        </nav>
        <div class="global-actions">
          <button class="icon-button" type="button" aria-label="通知"><span class="top-icon top-icon-bell"></span></button>
          <button class="user-chip ${accountHeader.isLoggedIn ? "" : "guest"} ${accountMenuOpen ? "active" : ""}" type="button" data-account-menu-toggle aria-expanded="${accountMenuOpen ? "true" : "false"}">
            <span>${escapeHtml(accountHeader.avatar)}</span>
            <div>
              <strong>${escapeHtml(accountHeader.title)}</strong>
              <small>${escapeHtml(accountHeader.subtitle)}</small>
            </div>
          </button>
          ${accountMenuOpen ? renderAccountMenu() : ""}
        </div>
      </header>
      <div class="enterprise-frame">
        <aside class="sidebar ${sidebarCollapsed ? "collapsed" : ""}">
          <nav class="nav">
            ${visibleTabs
              .map(
                (tab) => `
                  <button class="${activeTab === tab.id ? "active" : ""}" data-tab="${tab.id}">
                    <span class="nav-icon nav-icon-${escapeHtml(tab.id)}"></span>
                    <span class="nav-text">
                      <strong>${escapeHtml(tab.label)}</strong>
                      <small>${escapeHtml(tab.sub)}</small>
                    </span>
                  </button>
                `,
              )
              .join("")}
          </nav>
          <button class="sidebar-toggle" id="sidebarToggle" type="button" aria-label="${sidebarCollapsed ? "展开导航" : "收起导航"}">
            <span>${sidebarCollapsed ? "展开" : "收起侧栏"}</span>
          </button>
          ${activeTab === "ceo" ? renderCeoSidebarActivityTrace(getCeoDisplayMission() || {}) : ""}
        </aside>
        <main class="main" data-page="${escapeHtml(activeMeta.id)}">
          <div class="main-content">${content}</div>
        </main>
      </div>
    </div>
    ${renderReadmeModal()}
    ${renderVideoModal()}
    ${renderPricingModal()}
    ${renderAuthModal()}
    ${renderLogoutConfirmModal()}
    ${renderSkillConfigModal()}
    ${renderSkillMarketplaceModal()}
    ${renderProfileConfigModal()}
    ${renderIntegrationPlacementConflictModal()}
    ${renderCustomerServiceChannelModal()}
    ${renderCustomerServiceStoreModal()}
    ${renderCustomerServiceKnowledgeModal()}
    ${renderManifestModal()}
    ${renderCapabilityReportModal()}
    ${renderWatchSignalsModal()}
    ${renderMissionDetailModal()}
    ${renderOfficeAgentInspector()}
    ${renderCeoBlueprintModal()}
    ${renderGuideModal()}
    ${renderCeoFloatingAssistant()}
  `;
  app.innerHTML = repairRenderedHtml(html);
}

function render(options = {}) {
  if (!state) return;
  applyProfilePreferences();
  const scrollState = captureScrollState();
  const preservedOfficeHost = activeTab === "ceo"
    && getCeoWorkspaceView() === "panorama"
    && window.LambooOffice?.inspect?.().ready
      ? document.querySelector("[data-office-canvas]")
      : null;
  if (!preservedOfficeHost) window.LambooOffice?.destroy?.();
  window.LambooCeoAnimation?.destroy?.();
  activeTab = normalizeAppTab(activeTab);
  const views = {
    ceo: renderCeo(),
    runs: renderRuns(),
    customerService: renderCustomerService(),
    knowledge: renderKnowledge(),
    deliveries: renderDeliveries(),
    watch: renderWatch(),
    datasources: renderDataSources(),
    integrations: renderIntegrations(),
    profile: renderProfileCenter(),
    settings: renderSettings(),
  };
  const content = views[activeTab] || views.ceo;
  renderShell(content);
  let officeCanvasPreserved = false;
  if (preservedOfficeHost) {
    const replacementHost = document.querySelector("[data-office-canvas]");
    if (replacementHost) {
      replacementHost.replaceWith(preservedOfficeHost);
      officeCanvasPreserved = true;
    } else {
      window.LambooOffice?.destroy?.();
    }
  }
  bindCommonEvents();
  bindTabEvents();
  restoreScrollState(scrollState, options);
  mountOrganizationOfficeCanvas({ preserveExisting: officeCanvasPreserved });
  mountCeoAnimation();
}

function mountCeoAnimation() {
  const host = document.querySelector("[data-ceo-animation]");
  if (!host || !window.LambooCeoAnimation?.mount) return;
  window.LambooCeoAnimation.mount(host);
}

function normalizeAppTab(tabId) {
  const id = String(tabId || "ceo");
  if (getVisibleAppTabs().some((tab) => tab.id === id)) return id;
  if (id === "profile" || id === "settings") return id;
  const aliases = {
    runs: "ceo",
    datasources: "integrations",
    chat: "customerService",
    tickets: "customerService",
    eval: "ceo",
    inbox: "customerService",
  };
  return aliases[id] || "ceo";
}

function buildSkillConfigPatchFromForm(form, skillId) {
  const definition = getSkillConfigDefinition(skillId);
  const patch = { enabled: true, mode: "real" };
  for (const field of definition.fields || []) {
    const raw = String(new FormData(form).get(field.name) || "").trim();
    if (!raw) continue;
    patch[field.name] = raw;
  }
  return patch;
}

function updateIntegrationConnectionFromPayload(payload = {}, fallback = {}) {
  updateFromPayload(payload);
  skillConfigModal = {
    ...(skillConfigModal || {}),
    ...fallback,
    skillId: payload.session?.skillId || fallback.skillId || skillConfigModal?.skillId || "",
    origin: "integration",
    session: payload.session || fallback.session || skillConfigModal?.session || null,
    saving: false,
  };
}

async function startIntegrationConnection(skillId = "") {
  const normalizedId = String(skillId || skillConfigModal?.skillId || "").trim();
  if (!normalizedId || busy) return;
  busy = true;
  skillConfigModal = {
    ...(skillConfigModal || {}),
    skillId: normalizedId,
    origin: "integration",
    saving: true,
    statusText: "正在为当前账号与工作区创建独立连接事务...",
    statusTone: "warn",
  };
  render();
  try {
    const payload = await api("/api/integrations/connections/start", {
      method: "POST",
      body: JSON.stringify({ skillId: normalizedId }),
    });
    updateIntegrationConnectionFromPayload(payload, {
      skillId: normalizedId,
      statusText: payload.session?.strategy === "official_oauth"
        ? "安全连接事务已创建，请前往官方平台登录或扫码。"
        : payload.session?.status === "connected"
          ? "系统内置能力已就绪。"
          : "请确认权限，并按引导完成当前企业专属授权。",
      statusTone: payload.session?.status === "connected" ? "ok" : "warn",
    });
    if (payload.session?.strategy === "official_oauth" && payload.session?.authorizationUrl) {
      // Continue the owner's Connect action through a real same-page link.
      // Some embedded browsers defer location.assign after the async session
      // request, which leaves the owner on an unnecessary second-step card.
      const authorizationLink = document.createElement("a");
      authorizationLink.href = payload.session.authorizationUrl;
      authorizationLink.target = "_self";
      authorizationLink.rel = "noreferrer";
      authorizationLink.hidden = true;
      document.body.appendChild(authorizationLink);
      authorizationLink.click();
      authorizationLink.remove();
      return;
    }
  } catch (error) {
    skillConfigModal = {
      ...(skillConfigModal || {}),
      skillId: normalizedId,
      origin: "integration",
      saving: false,
      statusText: error.message || "无法创建连接事务，请确认已经登录当前企业账号。",
      statusTone: "warn",
    };
  } finally {
    busy = false;
    render();
  }
}

async function submitIntegrationConnectionConfiguration(form) {
  const sessionId = form.dataset.integrationConnectConfig || skillConfigModal?.session?.id || "";
  const skillId = form.dataset.skillId || skillConfigModal?.skillId || "";
  if (!sessionId || busy) return;
  const configuration = {};
  for (const [key, value] of new FormData(form).entries()) {
    const raw = String(value || "").trim();
    if (raw) configuration[key] = raw;
  }
  busy = true;
  skillConfigModal = {
    ...(skillConfigModal || {}),
    skillId,
    origin: "integration",
    saving: true,
    statusText: "正在加密保存到当前工作区，并读取可选择的账号资源...",
    statusTone: "warn",
  };
  render();
  try {
    const payload = await api(`/api/integrations/connections/${encodeURIComponent(sessionId)}/configuration`, {
      method: "PATCH",
      body: JSON.stringify(configuration),
    });
    updateIntegrationConnectionFromPayload(payload, {
      skillId,
      statusText: "授权信息已安全保存。请选择要交给当前工作区使用的账号或资源。",
      statusTone: "ok",
    });
  } catch (error) {
    const missing = Array.isArray(error.missing) ? error.missing.filter(Boolean) : [];
    skillConfigModal = {
      ...(skillConfigModal || {}),
      skillId,
      origin: "integration",
      saving: false,
      statusText: missing.length
        ? `还缺少：${missing.join("、")}。已保存的密钥无需重复填写。`
        : error.message || "授权信息未通过检查，请核对后重试。",
      statusTone: "warn",
    };
  } finally {
    busy = false;
    render();
  }
}

async function selectIntegrationConnectionResources(form) {
  const sessionId = form.dataset.integrationConnectResources || skillConfigModal?.session?.id || "";
  const resourceIds = [...form.querySelectorAll('input[name="resourceIds"]:checked')]
    .map((input) => input.value)
    .filter(Boolean);
  if (!sessionId || busy) return;
  busy = true;
  skillConfigModal = {
    ...(skillConfigModal || {}),
    saving: true,
    statusText: "正在绑定当前工作区并开始自动检测...",
    statusTone: "warn",
  };
  render();
  try {
    const payload = await api(`/api/integrations/connections/${encodeURIComponent(sessionId)}/resources`, {
      method: "POST",
      body: JSON.stringify({ resourceIds }),
    });
    updateIntegrationConnectionFromPayload(payload, {
      statusText: "账号资源已绑定，正在检查连接状态...",
      statusTone: "warn",
    });
    busy = false;
    render();
    await verifyIntegrationConnection(sessionId);
    return;
  } catch (error) {
    skillConfigModal = {
      ...(skillConfigModal || {}),
      saving: false,
      statusText: error.message || "请选择至少一个属于当前授权的账号或资源。",
      statusTone: "warn",
    };
  } finally {
    busy = false;
    render();
  }
}

async function finishIntegrationConnectionResume(skillId = "") {
  if (!integrationPendingResume?.missionId) return false;
  const resumeState = { ...integrationPendingResume };
  skillConfigModal = null;
  integrationPendingResume = null;
  if (openNextIntegrationAuthorization(resumeState)) {
    render();
    return true;
  }
  integrationWorkbenchNotice = {
    tone: "working",
    title: "所需连接已完成",
    message: "正在返回原任务，并从能力阻塞处继续执行。",
  };
  render();
  await resumeMissionAfterIntegrationConfiguration(resumeState.missionId, skillId || resumeState.pluginId);
  return true;
}

async function verifyIntegrationConnection(sessionId = "") {
  const targetId = sessionId || skillConfigModal?.session?.id || "";
  if (!targetId || busy) return;
  busy = true;
  skillConfigModal = {
    ...(skillConfigModal || {}),
    saving: true,
    statusText: "正在检测授权、账号归属和能力状态...",
    statusTone: "warn",
  };
  render();
  try {
    const payload = await api(`/api/integrations/connections/${encodeURIComponent(targetId)}/verify`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    updateIntegrationConnectionFromPayload(payload, {
      statusText: payload.result?.message || "连接检测已完成。",
      statusTone: payload.session?.status === "connected" ? "ok" : "warn",
    });
    if (payload.session?.status === "connected") {
      busy = false;
      render();
      if (await finishIntegrationConnectionResume(payload.session.skillId)) return;
    }
  } catch (error) {
    if (error.state) updateFromPayload(error);
    skillConfigModal = {
      ...(skillConfigModal || {}),
      session: error.session || skillConfigModal?.session || null,
      saving: false,
      statusText: error.result?.message || error.message || "连接检测未通过，请检查授权。",
      statusTone: "warn",
    };
  } finally {
    busy = false;
    render();
  }
}

async function refreshIntegrationConnection(sessionId = "") {
  if (!sessionId) return;
  const payload = await api(`/api/integrations/connections/${encodeURIComponent(sessionId)}`);
  updateIntegrationConnectionFromPayload(payload, {
    statusText: payload.session?.error?.message
      || payload.session?.verification?.message
      || "官方授权已返回，请继续选择账号资源。",
    statusTone: payload.session?.status === "connected" ? "ok" : "warn",
  });
}

async function resumeIntegrationConnectionFromUrl() {
  const url = new URL(window.location.href);
  const sessionId = url.searchParams.get("integrationConnection");
  const callbackError = url.searchParams.get("integrationConnectionError");
  if (!sessionId && !callbackError) return;
  url.searchParams.delete("integrationConnection");
  url.searchParams.delete("integrationConnectionError");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  if (!sessionId) {
    integrationWorkbenchNotice = {
      tone: "blocked",
      title: "官方授权未完成",
      message: "请返回集成中心重新连接；已经填写的平台配置不需要重复填写。",
    };
    return;
  }
  try {
    await refreshIntegrationConnection(sessionId);
    activeTab = "integrations";
  } catch (error) {
    integrationWorkbenchNotice = {
      tone: "blocked",
      title: "未能恢复官方授权",
      message: error.message || "请重新发起连接，并确认仍登录原来的 lamboo 企业账号。",
    };
  }
}

async function saveSkillConfig(form) {
  const skillId = form.dataset.skillConfigForm;
  if (!skillId || busy) return;
  const modalOrigin = skillConfigModal?.origin || "";
  const definition = getSkillConfigDefinition(skillId);
  const patch = buildSkillConfigPatchFromForm(form, skillId);
  if (!definition.builtIn && Object.keys(patch).length <= 2) {
    skillConfigModal = { skillId, origin: modalOrigin, statusText: "请先填写这个能力需要的授权信息。", statusTone: "warn" };
    render();
    return;
  }
  busy = true;
  skillConfigModal = { skillId, origin: modalOrigin, saving: true, statusText: "正在保存配置…", statusTone: "warn" };
  render();
  try {
    const saved = await api(`/api/skills/${skillId}/config`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    updateFromPayload(saved);
    skillConfigModal = { skillId, origin: modalOrigin, saving: true, statusText: "配置已保存，正在检查连接…", statusTone: "warn" };
    render();
    const checked = await api(`/api/skills/${skillId}/test`, {
      method: "POST",
      body: JSON.stringify({ mode: "real" }),
    });
    updateFromPayload(checked);
    const message = ownerPreflightStatusMessage(checked.toolRun || {}) || "连接检查已完成。";
    const ok = checked.toolRun?.status === "completed";
    skillConfigModal = { skillId, origin: modalOrigin, statusText: message, statusTone: ok ? "ok" : "warn" };
    if (ok && integrationPendingResume?.missionId) {
      const resumeState = { ...integrationPendingResume };
      skillConfigModal = null;
      integrationPendingResume = null;
      if (openNextIntegrationAuthorization(resumeState)) {
        busy = false;
        render();
        return;
      }
      integrationWorkbenchNotice = {
        tone: "working",
        title: "全部连接已验证",
        message: "正在回到原任务，并从能力阻塞处继续执行。",
      };
      const resumeMissionId = resumeState.missionId;
      const resumePluginId = resumeState.pluginId;
      busy = false;
      render();
      await resumeMissionAfterIntegrationConfiguration(resumeMissionId, resumePluginId);
      return;
    }
  } catch (error) {
    skillConfigModal = { skillId, origin: modalOrigin, statusText: error.message || "保存或连接检查失败。", statusTone: "warn" };
  } finally {
    busy = false;
    render();
  }
}

async function resumeMissionAfterIntegrationConfiguration(missionId = "", pluginId = "") {
  if (!missionId) return false;
  selectedMissionId = missionId;
  await runMissionSequentially(missionId);
  const mission = getMissionById(missionId);
  const acquisition = mission?.capabilityAcquisition || {};
  const continued = Boolean(
    acquisition.continuedOriginalMission
    || acquisition.originalMissionResume?.continuedOriginalMission
    || mission?.workPackageExecution?.passed === true,
  );
  const plugin = integrationPluginFromId(pluginId);
  const blockers = mission ? getMissionPlanBlockers(mission) : [];
  integrationWorkbenchNotice = continued
    ? {
        tone: "ok",
        title: "原任务已恢复执行",
        message: `${plugin?.name || "新能力"} 已通过连接检查，任务已从阻塞处继续运行。`,
      }
    : {
        tone: blockers.length ? "warn" : "info",
        title: blockers.length ? "原任务仍有阻塞" : "原任务已重新检查",
        message: blockers.length
          ? `连接已保存，但任务还需要处理：${blockers.slice(0, 2).join("；")}`
          : "系统已重新执行原任务；请在任务工作台查看当前运行和验收状态。",
      };
  setCeoAssistantMessage(integrationWorkbenchNotice.message);
  activeTab = "ceo";
  render({ preserveCeoScroll: true });
  return continued;
}

function renderCeo() {
  const missions = state.missions || [];
  const selectedMission = getCeoDisplayMission();
  ceoWorkspaceView = getCeoWorkspaceView();
  return `
    <section class="ceo-workbench ceo-mission-desk workspace-view-${escapeHtml(ceoWorkspaceView)} ${ceoOpsDrawers.length ? "ops-drawer-open" : ""} ${ceoOpsMotion === "opening" ? "ops-drawer-enter" : ""} ${ceoOpsMotion === "closing" ? "ops-drawer-closing" : ""}" data-ceo-workspace-current="${escapeHtml(ceoWorkspaceView)}">
      <div class="ceo-main-column mission-desk-column">
        ${selectedMission ? renderEnterpriseMissionDesk(selectedMission) : renderEnterpriseMissionEmpty()}
      </div>
      <aside class="mission-history-rail">
        ${renderEnterpriseMissionRail(missions, selectedMission)}
      </aside>
    </section>
  `;
}

function getPendingCeoCommandMission() {
  if (!pendingCeoCommand) return null;
  const prompt = String(pendingCeoCommand.prompt || "").trim();
  const continuing = pendingCeoCommand.mode === "continue_current";
  const clarifying = pendingCeoCommand.inputContext?.kind === "mission_clarification";
  const currentTitle = String(pendingCeoCommand.currentMissionTitle || "").trim();
  const planningTitle = clarifying
    ? `CEO 正在整合「${currentTitle || "当前会话"}」的补充信息`
    : continuing
      ? `CEO 正在继续「${currentTitle || "当前会话"}」`
      : "CEO 正在规划新会话";
  return {
    id: "pending_ceo_command",
    title: planningTitle,
    goal: prompt,
    founderInput: prompt,
    status: "planning",
    createdAt: "",
    updatedAt: "",
    pendingCommand: true,
    missionPlan: {
      missionTitle: planningTitle,
      missionType: "planning",
      relationToPrevious: continuing ? (clarifying ? "follow_up_clarification" : "follow_up") : "new",
      shouldCreateNewMission: !continuing,
      understanding: prompt,
      ceoReply: clarifying
        ? "CEO 正在把老板补充的事实并入当前会话，然后重新检查阻塞项。"
        : continuing
          ? "CEO 正在当前会话中理解这条跟进要求，不会创建新的 Mission。"
          : "CEO 正在理解目标、核对上下文并组建本次任务团队。",
      tasks: [],
      deliverables: [],
      blockingConfig: [],
      missingInformation: [],
      verification: { status: "planning", issues: [] },
    },
  };
}

function getCeoDisplayMission() {
  return getPendingCeoCommandMission() || ceoPlanPreviewMission || getCeoContextMission();
}

function renderEnterpriseMissionEmpty() {
  return `
    <section class="enterprise-card mission-desk-card empty-desk-card">
      <div class="desk-section-head">
        <div>
          <h2>CEO Mission Desk</h2>
          <p>办公室观察组织运行，任务视图聚焦工作包、验收和交付。</p>
        </div>
        ${renderCeoBrainHeaderActions(null)}
      </div>
      ${renderEnterpriseTaskSplit({})}
      ${renderPixelCeoCommandPanel(null)}
    </section>
  `;
}

function getMissionPlanValue(plan = {}, keys = [], fallback = "-") {
  for (const key of keys) {
    const value = key.split(".").reduce((acc, part) => acc?.[part], plan);
    if (Array.isArray(value) && value.length) return value.join(" / ");
    if (value !== undefined && value !== null && String(value).trim()) return value;
  }
  return fallback;
}

function getMissionPlanStatus(mission = {}) {
  if (integrationCredentialProgress?.missionId === mission.id) {
    return integrationCredentialProgress?.stage === "deploying" ? "deploying" : "configuring";
  }
  if (missionHasVerifiedCompletion(mission)) return "completed";
  const lifecycleStatus = String(mission.lifecycle?.status || "").trim().toLowerCase();
  if (lifecycleStatus) return lifecycleStatus;
  const plan = getMissionPlan(mission);
  const blockers = getMissionPlanBlockers(mission);
  const runtimeStatus = String(
    mission.agentTeamsExecution?.status
      || mission.workPackageExecution?.status
      || mission.status
      || "",
  ).toLowerCase();
  if (/blocked|failed|error/.test(runtimeStatus) || blockers.length) return "blocked";
  return plan?.verification?.status || mission.status || "ready";
}

function missionIsBlocked(mission = {}) {
  return /blocked|failed|error/i.test(getMissionPlanStatus(mission));
}

function enterpriseStatusTone(status = "") {
  const text = String(status || "").toLowerCase();
  if (/done|ready|completed|success|active|passed/.test(text)) return "ok";
  if (/running|executing|dispatch|generating|configuring|deploying|connecting/.test(text)) return "blue";
  if (/blocked|failed|error|danger|missing/.test(text)) return "danger";
  if (/queued|waiting|pending|planned|paused|review/.test(text)) return "warn";
  return "muted";
}

function renderEnterpriseStatus(status = "", label = status) {
  return `<span class="enterprise-status ${enterpriseStatusTone(status)}">${escapeHtml(label || status || "-")}</span>`;
}

function statusClassName(status = "") {
  const text = String(status || "waiting").toLowerCase();
  if (/running|executing|dispatch|generating|configuring|deploying|connecting/.test(text)) return "running";
  if (/done|ready|completed|success|passed|active/.test(text)) return "done";
  if (/blocked|failed|error|danger|missing/.test(text)) return "blocked";
  if (/queued|waiting|pending|planned|paused|review/.test(text)) return "waiting";
  return "waiting";
}

function renderWorkerAvatarThumb(stageKey = "design", status = "waiting") {
  const key = ["design", "code", "qa", "cs", "ceo"].includes(stageKey) ? stageKey : "design";
  return `<span class="worker-avatar-thumb ${escapeHtml(key)} ${escapeHtml(statusClassName(status))}" aria-hidden="true"></span>`;
}

function renderCeoBrainHeaderActions(mission = null) {
  const plan = mission ? getMissionPlan(mission) : null;
  const verifierPending = Boolean(mission?.pendingCommand);
  const canOpenBlueprint = !verifierPending && Boolean(plan || ceoBlueprintPreview || ceoBlueprintError);
  const blockers = mission ? getMissionPlanBlockers(mission) : [];
  const status = mission ? getMissionPlanStatus(mission) : "ready";
  const verifierOk = Boolean(mission) && !verifierPending && !blockers.length && !/blocked|failed|error|danger/i.test(String(status || ""));
  const verifierClass = verifierPending ? "pending" : (verifierOk ? "ok" : "blocked");
  const verifierLabel = verifierPending ? "Plan Verifier 等待计划" : (verifierOk ? "Plan Verifier 已通过" : "Plan Verifier 未通过");
  return `
    <div class="ceo-brain-actions">
      ${renderCeoConversationControl()}
      ${renderCeoWorkspaceModeControl()}
      ${
        canOpenBlueprint
          ? `<button class="btn small ceo-blueprint-trigger" type="button" data-toggle-ceo-blueprint data-blueprint-mission-id="${escapeHtml(mission?.id || "")}">展开蓝图</button>`
          : ""
      }
      <span class="soft-pill purple ceo-brain-pill"><span class="ceo-cartoon-icon ${isCeoWorking() ? "running" : ""}" aria-hidden="true"></span>CEO Brain</span>
      ${mission ? `<span class="ceo-verifier-dot ${verifierClass}" title="${verifierLabel}" aria-label="${verifierLabel}"></span>` : ""}
    </div>
  `;
}

function getCeoConversationLabel(mission = {}) {
  const title = String(mission.title || getMissionPlan(mission)?.missionTitle || "未命名会话").trim();
  const status = String(getMissionPlanStatus(mission) || "").toLowerCase();
  const suffix = /waiting_config|configuring|connecting/.test(status)
    ? " · 配置中"
    : /deploying/.test(status)
      ? " · 部署中"
      : /waiting_capability/.test(status)
        ? " · 获取能力中"
        : /waiting_approval/.test(status)
          ? " · 待审批"
          : /waiting_input|blocked|needs_input/.test(status)
            ? " · 待处理"
            : /verifying|reviewing/.test(status)
              ? " · 验收中"
              : /delivering/.test(status)
                ? " · 交付中"
                : /running|queued|ready|executing|planning/.test(status)
                  ? " · 进行中"
                  : /completed|done|accepted/.test(status)
                    ? " · 已完成"
                    : /paused/.test(status)
                      ? " · 已暂停"
                      : /failed/.test(status)
                        ? " · 执行失败"
                        : "";
  return `${truncateText(title, 28)}${suffix}`;
}

function renderCeoConversationControl() {
  const missions = (state?.missions || []).slice(0, 50);
  const currentValue = ceoDraftIsNew ? "__new__" : (selectedMissionId || missions[0]?.id || "__new__");
  return `
    <div class="ceo-conversation-control" aria-label="CEO 会话">
      <button class="ceo-new-conversation" type="button" data-new-ceo-conversation ${busy ? "disabled" : ""} title="新建一个独立 Mission 会话" aria-label="新建会话">＋</button>
      <label class="ceo-conversation-picker">
        <span class="sr-only">当前会话</span>
        <select data-ceo-conversation-select aria-label="当前 Mission 会话" ${busy ? "disabled" : ""}>
          <option value="__new__" ${currentValue === "__new__" ? "selected" : ""}>新会话 · 尚未派发</option>
          ${missions.map((item) => `<option value="${escapeHtml(item.id)}" ${currentValue === item.id ? "selected" : ""}>${escapeHtml(getCeoConversationLabel(item))}</option>`).join("")}
        </select>
      </label>
    </div>
  `;
}

function getCeoWorkspaceStorageKey() {
  const accountId = String(state?.accountControl?.account?.accountId || state?.accountControl?.account?.email || "guest").trim();
  return `ceoWorkspaceView:${accountId || "guest"}`;
}

function getCeoWorkspaceView() {
  try {
    const stored = localStorage.getItem(getCeoWorkspaceStorageKey()) || localStorage.getItem("ceoWorkspaceView");
    if (stored === "panorama" || stored === "tasks") return stored;
    if (stored === "office" || stored === "organization") return "organization";
  } catch {}
  return ["organization", "panorama", "tasks"].includes(ceoWorkspaceView) ? ceoWorkspaceView : "organization";
}

function persistCeoWorkspaceView(nextView) {
  const normalized = nextView === "tasks"
    ? "tasks"
    : nextView === "panorama"
      ? "panorama"
      : "organization";
  ceoWorkspaceView = normalized;
  try {
    localStorage.setItem("ceoWorkspaceView", normalized);
    localStorage.setItem(getCeoWorkspaceStorageKey(), normalized);
  } catch {}
  return normalized;
}

function renderCeoWorkspaceModeControl() {
  const current = getCeoWorkspaceView();
  return `
    <div class="ceo-workspace-switch" role="tablist" aria-label="CEO 工作台视图">
      <button class="${current === "organization" ? "active" : ""}" type="button" role="tab" aria-selected="${current === "organization"}" data-ceo-workspace-view="organization" title="查看完整部门、员工姓名和实时状态">
        <span class="workspace-switch-icon organization" aria-hidden="true"></span>组织
      </button>
      <button class="${current === "panorama" ? "active" : ""}" type="button" role="tab" aria-selected="${current === "panorama"}" data-ceo-workspace-view="panorama" title="查看带工位与走动动画的全景办公室">
        <span class="workspace-switch-icon panorama" aria-hidden="true"></span>全景
      </button>
      <button class="${current === "tasks" ? "active" : ""}" type="button" role="tab" aria-selected="${current === "tasks"}" data-ceo-workspace-view="tasks">
        <span class="workspace-switch-icon tasks" aria-hidden="true"></span>任务
      </button>
    </div>
  `;
}

function renderEnterpriseMissionDesk(mission = {}) {
  const plan = getMissionPlan(mission) || {};
  const activeRequest = getActiveMissionRequest(mission);
  const latestFollowUp = getLatestFollowUp(mission);
  const status = getMissionPlanStatus(mission);
  const reply = plan.ceoReply || mission.ceoReply || mission.ceoDispatch?.ceoReply || "";
  const understanding = plan.understanding || mission.goal || activeRequest;
  return `
    <section class="enterprise-card mission-desk-card">
      <div class="desk-section-head">
        <div>
          <h2>CEO Mission Desk</h2>
          <p>${escapeHtml(latestFollowUp ? "当前跟进需求已进入 CEO Brain 重新规划" : "CEO 先理解目标、上下文和缺失配置，再拆成员工任务。")}</p>
        </div>
        ${renderCeoBrainHeaderActions(mission)}
      </div>
      ${renderEnterpriseTaskSplit(mission)}
      ${renderPixelCeoCommandPanel(mission)}
    </section>
  `;
}

function renderPendingCeoCommand() {
  if (!pendingCeoCommand) return "";
  const attachments = pendingCeoCommand.attachments || [];
  const clarifying = pendingCeoCommand.inputContext?.kind === "mission_clarification";
  const continuing = pendingCeoCommand.mode === "continue_current";
  const actionLabel = clarifying ? "CEO 正在整合补充信息" : (continuing ? "CEO 正在继续当前会话" : "CEO 正在创建新会话");
  return `
    <article class="ceo-desk-block ceo-pending-command">
      <div class="desk-block-icon icon-brain"></div>
      <div class="desk-block-body">
        <div class="desk-block-head">
          <strong>${escapeHtml(actionLabel)}</strong>
          ${renderEnterpriseStatus("running", "规划中")}
        </div>
        <p>${escapeHtml(pendingCeoCommand.prompt || "")}</p>
        ${attachments.length ? `<small>附件：${attachments.map((item) => escapeHtml(item.name || item.id || "附件")).join(" / ")}</small>` : ""}
      </div>
      <time>${escapeHtml(pendingCeoCommand.startedAt || "")}</time>
    </article>
  `;
}

function getCeoPlanningProgressPresentation() {
  const progress = ceoPlanningProgress || {};
  const events = Array.isArray(progress.events) ? progress.events : [];
  const current = progress.current || events[events.length - 1] || {
    stage: "received",
    label: "已接收需求",
    detail: "正在建立本次规划上下文。",
    status: "running",
  };
  const eventIndex = new Map(events.map((event, index) => [String(event.stage || ""), index]));
  const currentIndex = Math.max(0, eventIndex.get(String(current.stage || "")) ?? events.length - 1);
  const stepDefinitions = [
    { id: "context", label: "读取指令、附件与当前会话", stages: ["received", "context"] },
    { id: "intent", label: "理解本次要求", stages: ["intent", "intent_ready"] },
    { id: "planning", label: "生成跨部门 Mission Plan", stages: ["planning"] },
    { id: "verifying", label: "校验计划并在必要时内部修订", stages: ["verifying", "revising", "verified"] },
    { id: "materializing", label: "建立任务或给出明确阻塞", stages: ["materializing", "completed", "blocked", "failed"] },
  ];
  const steps = stepDefinitions.map((step) => {
    const matchedIndexes = step.stages.map((stage) => eventIndex.get(stage)).filter((index) => Number.isInteger(index));
    const matchedIndex = matchedIndexes.length ? Math.max(...matchedIndexes) : -1;
    const active = step.stages.includes(String(current.stage || "")) && !["completed", "blocked", "failed"].includes(String(progress.status || ""));
    const done = matchedIndex >= 0 && !active && matchedIndex <= currentIndex;
    return { ...step, state: active ? "active" : done ? "done" : "pending" };
  });
  return { progress, current, steps };
}

function renderCeoPlanningProgress({ compact = false } = {}) {
  const { current, steps } = getCeoPlanningProgressPresentation();
  return `
    <section class="ceo-planning-progress ${compact ? "compact" : ""}" aria-live="polite" aria-label="CEO 实时规划进度">
      <div class="ceo-planning-progress-current">
        <span class="ceo-planning-pulse" aria-hidden="true"></span>
        <div>
          <strong>${escapeHtml(current.label || "CEO 正在规划")}</strong>
          <p>${escapeHtml(current.detail || "当前请求仍在处理中，完成后会直接进入任务或显示准确阻塞。")}</p>
        </div>
      </div>
      <ol>
        ${steps.map((step) => `<li class="${step.state}"><span aria-hidden="true"></span><em>${escapeHtml(step.label)}</em></li>`).join("")}
      </ol>
    </section>
  `;
}

const EXECUTION_CAPABILITY_PRESENTATIONS = [
  [/calendar|日程|日历/i, "创建并核验日程"],
  [/gmail|email|mail|邮件/i, "发送并核验邮件"],
  [/customer[_ -]?service|complaint|客服|投诉/i, "整理客户诉求并判断风险"],
  [/customer[_ -]?success|notification|outbound|follow[_ -]?up|客户成功|通知|跟进/i, "执行客户跟进与交付动作"],
  [/system[_ -]?integration|retrieval|data[_ -]?processing|document[_ -]?parsing|集成|检索|数据处理/i, "读取并核验业务数据"],
  [/business[_ -]?analysis|requirements?[_ -]?analysis|policy|业务分析|需求分析|规则/i, "分析业务规则并制定方案"],
  [/delivery|package|document[_ -]?generation|artifact|交付|文档生成/i, "整理并生成交付文件"],
  [/acceptance|qa|quality|validation|verification|testing|evidence|验收|质检|测试/i, "核验工作结果和交付证据"],
  [/app[_ -]?development|software|frontend|backend|implementation|coding|应用开发|前端|后端/i, "开发并验证可运行应用"],
  [/design|ux|ui|interaction|visual|设计|交互|视觉/i, "设计产品交互与界面"],
  [/deploy|release|publish|hosting|部署|发布/i, "发布并验证交付结果"],
  [/web[_ -]?research|search|research|公开资料|联网检索/i, "检索并核验公开资料"],
];

function hasChineseExecutionText(value = "") {
  return /[\u3400-\u9fff]/u.test(String(value || ""));
}

function getExecutionActivityContext(run = {}) {
  const mission = (state?.missions || []).find((item) => String(item.id || "") === String(run.missionId || "")) || {};
  const plan = getMissionPlan(mission) || {};
  const task = (plan.tasks || []).find((item) => String(item.id || "") === String(run.workPackageId || run.taskId || "")) || {};
  return { mission, task };
}

function executionCapabilitySummary(run = {}, task = {}) {
  const source = [
    ...(Array.isArray(run.requiredCapabilities) ? run.requiredCapabilities : []),
    ...(Array.isArray(task.requiredCapabilities) ? task.requiredCapabilities : []),
    ...(Array.isArray(run.allowedSkills) ? run.allowedSkills : []),
    run.workPackageId,
    run.stageKey,
  ].filter(Boolean);
  const labels = [];
  source.forEach((value) => {
    const text = String(value || "");
    const match = EXECUTION_CAPABILITY_PRESENTATIONS.find(([pattern]) => pattern.test(text));
    if (match && !labels.includes(match[1])) labels.push(match[1]);
  });
  return labels.slice(0, 2).join("，并");
}

function localizeExecutionActivityText(value = "", { run = {}, mission = {}, phase = "working", fallback = "" } = {}) {
  const raw = cleanDisplayText(value || "").trim();
  if (raw && hasChineseExecutionText(raw)) return raw;
  const lifecycleTranslations = [
    [/Mission lifecycle was projected from persisted runtime state\.?/i, "已从运行记录恢复当前 Mission 状态。"],
    [/A legacy Mission status write was reconciled into the unified lifecycle\.?/i, "已统一历史任务状态并恢复当前 Mission。"],
    [/Mission work packages were accepted by the distributed runtime\.?/i, "AgentTeam 已接收本次 Mission 的工作包。"],
    [/AgentTeams runtime status was synchronized to the Mission lifecycle\.?/i, "AgentTeam 执行状态已同步到当前 Mission。"],
  ];
  const translatedLifecycle = lifecycleTranslations.find(([pattern]) => pattern.test(raw));
  if (translatedLifecycle) return translatedLifecycle[1];

  const context = run && Object.keys(run).length ? getExecutionActivityContext(run) : { mission, task: {} };
  const currentMission = Object.keys(mission || {}).length ? mission : context.mission;
  const task = context.task || {};
  const ownerVisibleCandidates = [
    run.ownerVisibleSummary,
    run.output?.ownerVisibleSummary,
    task.ownerVisibleGoal,
    task.ownerVisibleSummary,
    task.title,
  ];
  const ownerVisible = ownerVisibleCandidates
    .map((item) => cleanDisplayText(item || "").trim())
    .find((item) => item && hasChineseExecutionText(item));
  if (ownerVisible) return ownerVisible;

  const capabilitySummary = executionCapabilitySummary(run, task);
  if (capabilitySummary) {
    if (phase === "done") return `已完成：${capabilitySummary}。工作结果已提交验收。`;
    if (["blocked", "failed"].includes(phase)) return `${capabilitySummary}暂时受阻，系统已保留现场和失败原因。`;
    if (phase === "reviewing") return `正在${capabilitySummary}，未通过前不会标记完成。`;
    return `正在${capabilitySummary}。`;
  }

  const missionTitle = cleanDisplayText(currentMission?.title || getMissionPlan(currentMission)?.missionTitle || "").trim();
  if (missionTitle && hasChineseExecutionText(missionTitle)) {
    if (phase === "done") return `「${missionTitle}」的当前工作步骤已完成并进入验收。`;
    if (["blocked", "failed"].includes(phase)) return `「${missionTitle}」的当前工作步骤受阻，等待处理后继续。`;
    return `正在推进「${missionTitle}」的当前工作步骤。`;
  }
  return fallback || (phase === "done" ? "当前工作步骤已完成并进入验收。" : "正在执行当前工作步骤。完成后将自动进入下一步。");
}

function localizeMissionActivityEvent(event = {}, mission = {}) {
  const status = String(event.status || "").toLowerCase();
  const type = String(event.type || event.code || "").toLowerCase();
  if (/lifecycle\.initialized|runtime.*normalization/.test(type)) return "恢复 Mission 运行状态";
  if (/lifecycle\.reconciled|legacy.*reconciled/.test(type)) return "统一并恢复 Mission 状态";
  if (/completed|accepted|delivered/.test(type) || /completed/.test(status)) return "Mission 已完成并通过验收";
  if (/blocked|failed/.test(type) || /blocked|failed/.test(status)) return "Mission 当前受阻";
  if (/verif|review|accept/.test(type) || /verifying/.test(status)) return "正在验收工作结果";
  if (/execut|running|dispatch/.test(type) || /executing|delivering/.test(status)) return "正在执行 Mission";
  if (/queue|planned|created/.test(type)) return "Mission 已进入执行队列";
  return localizeExecutionActivityText(event.message || "", { mission, phase: status || "working", fallback: "更新 Mission 执行状态" });
}

function translateOrganizationActivity(run = {}, log = {}) {
  const raw = cleanDisplayText(log.message || "").trim();
  if (!raw) return null;
  if (/DeepSeek base URL|Model key source|(?:Design|Craft) provider\s*:|HTTP client/i.test(raw)) return null;
  if (/Codex output root|Codex workdir|Codex stderr/i.test(raw)) return null;
  if (/Codex CLI completed/i.test(raw)) {
    return { action: "完成受控代码执行", detail: localizeExecutionActivityText(run.goal || run.expectedOutput, { run, phase: "reviewing", fallback: "已返回结构化产物，正在进入验收。" }), status: "working" };
  }
  if (/(?:Gemini|DeepSeek) completed with model=/i.test(raw)) {
    return { action: "完成模型任务", detail: localizeExecutionActivityText(run.goal || run.expectedOutput, { run, phase: "reviewing", fallback: "已生成结构化工作结果，正在进入验收。" }), status: "working" };
  }
  if (/^已编辑并保存文件：/u.test(raw)) {
    return { action: "编辑并保存文件", detail: raw.replace(/^已编辑并保存文件：/u, ""), status: "working" };
  }
  if (/^工作摘要：/u.test(raw)) {
    return { action: "更新工作摘要", detail: raw.replace(/^工作摘要：/u, ""), status: "done" };
  }
  const match = raw.match(/\s(queued|waiting|blocked|running|rework_required|done|failed)$/i);
  if (match) {
    const status = match[1].toLowerCase();
    const presentation = {
      queued: ["接收工作包", "已加入执行队列。", "thinking"],
      waiting: ["等待前置任务", run.blockedBy?.length ? `等待：${run.blockedBy.join("、")}` : "依赖完成后会自动开始。", "thinking"],
      running: ["思考并执行工作包", localizeExecutionActivityText(run.goal || run.expectedOutput, { run, phase: "working", fallback: "正在处理当前任务。" }), "working"],
      rework_required: ["按验收意见内部修订", localizeExecutionActivityText(run.acceptanceReport?.summary || run.goal, { run, phase: "reviewing", fallback: "正在修正未通过的验收项。" }), "reviewing"],
      done: ["完成工作包", localizeExecutionActivityText(run.outputSummary || run.artifactTitle || run.goal, { run, phase: "done", fallback: "工作结果已提交验收。" }), "done"],
      blocked: ["工作包受阻", localizeExecutionActivityText(run.error?.message || run.goal, { run, phase: "blocked", fallback: "等待处理明确阻塞项。" }), "blocked"],
      failed: ["工作包失败", localizeExecutionActivityText(run.error?.message || run.goal, { run, phase: "failed", fallback: "执行失败，已保留证据。" }), "blocked"],
    }[status];
    return presentation ? { action: presentation[0], detail: presentation[1], status: presentation[2] } : null;
  }
  const fallbackStatus = String(log.level || "").toLowerCase() === "error" ? "blocked" : "working";
  return {
    action: "更新执行进展",
    detail: localizeExecutionActivityText(raw, { run, phase: fallbackStatus }),
    status: fallbackStatus,
  };
}

function buildCeoMissionActivityTrace(mission = {}) {
  const organization = getOrganizationRuntime();
  const roster = organization.roster || [];
  const departments = organization.departments || [];
  const ceo = roster.find((employee) => employee.roleId === "ceo") || {
    id: "ceo",
    displayName: "Eon",
    title: "CEO",
    roleId: "ceo",
    spriteKey: "ceo",
    departmentId: "executive",
  };
  const rows = [];
  const add = ({ key = "", at = "", employee = ceo, action = "", detail = "", status = "thinking" } = {}) => {
    const cleanAction = cleanDisplayText(action).trim();
    const cleanDetail = cleanDisplayText(detail).trim();
    if (!cleanAction && !cleanDetail) return;
    const department = departments.find((item) => item.id === employee?.departmentId) || {};
    rows.push({
      key: key || `${employee?.id || "ceo"}:${at}:${cleanAction}:${cleanDetail}`,
      at: at || mission.updatedAt || mission.createdAt || new Date().toISOString(),
      employee,
      department,
      action: cleanAction || "更新执行进展",
      detail: cleanDetail,
      status,
    });
  };

  const planningEvents = [
    ...(Array.isArray(mission.ceoActivityEvents) ? mission.ceoActivityEvents : []),
    ...(pendingCeoCommand && Array.isArray(ceoPlanningProgress?.events) ? ceoPlanningProgress.events : []),
  ];
  if (integrationCredentialProgress?.missionId === mission.id) {
    planningEvents.push({
      stage: "configuration",
      label: integrationCredentialProgress?.stage === "deploying" ? "继续原 Mission 部署" : "连接发布服务",
      detail: integrationCredentialProgress?.message || "正在安全处理当前任务需要的连接配置。",
      status: "running",
      at: new Date().toISOString(),
    });
  }
  planningEvents.forEach((event, index) => add({
    key: `planning:${event.at || index}:${event.stage || index}`,
    at: event.at || mission.createdAt,
    employee: ceo,
    action: event.label || "CEO 规划任务",
    detail: event.detail || "",
    status: ["blocked", "failed"].includes(String(event.status || "").toLowerCase()) ? "blocked" : event.stage === "completed" ? "done" : "thinking",
  }));

  (Array.isArray(mission.events) ? mission.events : []).forEach((event, index) => {
    const status = String(event.status || "").toLowerCase();
    add({
      key: `mission-event:${event.id || index}`,
      at: event.at || mission.updatedAt || mission.createdAt,
      employee: ceo,
      action: localizeMissionActivityEvent(event, mission),
      detail: localizeExecutionActivityText(event.message || "", {
        mission,
        phase: /blocked|failed/.test(status) ? "blocked" : /completed/.test(status) ? "done" : "working",
        fallback: "",
      }),
      status: /blocked|failed/.test(status)
        ? "blocked"
        : /completed/.test(status)
          ? "done"
          : /verifying/.test(status)
            ? "reviewing"
            : /executing|delivering/.test(status)
              ? "working"
              : "thinking",
    });
  });

  const internalRepair = getMissionPlan(mission)?.verification?.internalRepair || {};
  (Array.isArray(internalRepair.history) ? internalRepair.history : []).forEach((repair, index) => add({
    key: `repair:${repair.checkedAt || index}:${repair.attempt || index}`,
    at: repair.checkedAt || mission.updatedAt || mission.createdAt,
    employee: ceo,
    action: `内部修订计划 · 第 ${repair.attempt || index + 1} 次`,
    detail: (repair.issueCodes || []).length
      ? `修正校验项：${repair.issueCodes.join("、")}`
      : `校验状态：${repair.deterministicStatus || "已重新检查"}`,
    status: repair.deterministicStatus === "ready" ? "done" : "reviewing",
  }));

  (state?.organizationRuns || [])
    .filter((run) => mission.id && String(run.missionId || "") === String(mission.id))
    .forEach((run) => {
      const employee = roster.find((item) => item.id === run.employeeId)
        || roster.find((item) => item.displayName === run.agentName)
        || {
          id: run.employeeId || run.roleId || run.workPackageId || "worker",
          displayName: run.agentName || run.roleTitle || "AI 员工",
          title: run.roleTitle || "AI 员工",
          roleId: run.roleId || "",
          spriteKey: normalizeStageKey(run.stageKey) || "cs",
          departmentId: run.departmentId || "",
        };
      const logs = Array.isArray(run.logs) ? run.logs : [];
      if (!logs.length) {
        add({
          key: `run:${run.id || run.workPackageId}:${run.updatedAt || ""}`,
          at: run.updatedAt || run.createdAt,
          employee,
          action: run.status === "done" ? "完成工作包" : "接收工作包",
          detail: localizeExecutionActivityText(run.outputSummary || run.goal || run.expectedOutput, {
            run,
            phase: run.status === "done" ? "done" : ["blocked", "failed"].includes(run.status) ? "blocked" : "working",
          }),
          status: run.status === "done" ? "done" : ["blocked", "failed"].includes(run.status) ? "blocked" : "thinking",
        });
      }
      logs.forEach((log, index) => {
        const translated = translateOrganizationActivity(run, log);
        if (!translated) return;
        add({
          key: `log:${run.id || run.workPackageId}:${log.at || index}:${index}`,
          at: log.at || run.updatedAt || run.createdAt,
          employee,
          ...translated,
        });
      });
    });

  if (mission?.completionSummary?.status === "completed" || mission?.workPackageExecution?.passed === true) {
    add({
      key: `completion:${mission.completionSummary?.completedAt || mission.updatedAt}`,
      at: mission.completionSummary?.completedAt || mission.workPackageExecution?.completedAt || mission.updatedAt,
      employee: ceo,
      action: "Mission 已完成并通过验收",
      detail: mission.ceoReply || `「${mission.completionSummary?.title || mission.title || "当前任务"}」已可交付。`,
      status: "done",
    });
  }

  const seen = new Set();
  return rows
    .sort((left, right) => (Date.parse(right.at || "") || 0) - (Date.parse(left.at || "") || 0))
    .filter((row) => {
      const signature = `${row.key}:${row.employee?.id || ""}:${row.action}:${row.detail}`;
      if (seen.has(signature)) return false;
      seen.add(signature);
      return true;
    });
}

function renderCeoSidebarActivityTrace(mission = {}) {
  const activities = buildCeoMissionActivityTrace(mission);
  if (!activities.length) return "";
  // Execution Live is a current-state surface, not a history log. The trace
  // builder keeps full audit history for Tasks/Deliverables, while the sidebar
  // deliberately renders only the newest step and replaces it in place as the
  // sequential Mission moves forward.
  const currentActivity = activities[0];
  const running = ["thinking", "working", "reviewing"].includes(currentActivity.status);
  const statusLabel = {
    thinking: "正在思考",
    working: "正在执行",
    reviewing: "正在验收",
    blocked: "当前受阻",
    done: "本步完成",
  }[currentActivity.status] || "正在处理";
  return `
    <section class="ceo-sidebar-activity" aria-label="当前执行实况" aria-live="polite">
      <div class="ceo-sidebar-activity-head">
        <span class="ceo-activity-head-icon ${running ? "running" : ""}"></span>
        <span><strong>执行实况</strong><small>${escapeHtml(statusLabel)}</small></span>
      </div>
      <div class="ceo-sidebar-activity-list">
        <article class="ceo-sidebar-activity-item ${escapeHtml(currentActivity.status)}">
            <div class="ceo-activity-avatar" style="--activity-accent:${escapeHtml(currentActivity.department?.accent || "#2563eb")}">
              <span class="office-agent-sprite sprite-${escapeHtml(officeSpriteKey(currentActivity.employee))}" style="--role-accent:${escapeHtml(officeRoleAccent(currentActivity.employee))}"></span>
            </div>
            <div class="ceo-activity-copy">
              <div><strong>${escapeHtml(currentActivity.employee?.displayName || "AI 员工")}</strong><small>${escapeHtml(currentActivity.employee?.title || currentActivity.employee?.roleTitle || "")}</small><time>${escapeHtml(formatTime(currentActivity.at))}</time></div>
              <b>${escapeHtml(currentActivity.action)}</b>
              ${currentActivity.detail ? `<p>${escapeHtml(currentActivity.detail)}</p>` : ""}
            </div>
          </article>
      </div>
    </section>
  `;
}

function renderPixelCeoCommandPanel(selectedMission) {
  const attachmentItems = [
    ...uploadingAttachments,
    ...pendingAttachments.map((file) => ({ ...file, status: "uploaded" })),
  ];
  const attachmentList = attachmentItems.length || attachmentUploadError
    ? `
      <div class="pending-attachments attachment-preview-list" aria-label="已上传文件">
        ${attachmentItems.map(renderCeoAttachmentCard).join("")}
        ${attachmentUploadError && !attachmentItems.some((file) => file.status === "failed") ? `
          <div class="attachment-upload-error">
            <strong>上传失败</strong>
            <span>${escapeHtml(attachmentUploadError)}</span>
            <button type="button" data-clear-upload-error aria-label="清除上传错误">×</button>
          </div>
        ` : ""}
      </div>
    `
    : "";
  const attachmentUploading = uploadingAttachments.some((file) => file.status === "uploading");
  const commandQueued = Boolean(queuedCeoCommand);
  const canQueueDuringExecution = Boolean(busy && missionExecution && !pendingCeoCommand && !commandQueued);
  const composerBlocked = Boolean(pendingCeoCommand || commandQueued || (busy && !canQueueDuringExecution));
  const pendingPrompt = cleanInputDraft(pendingCeoCommand?.prompt || queuedCeoCommand?.prompt || ceoPromptDraft || "");
  const inputContext = getCeoInputContextForMission(selectedMission?.id || "");
  const promptField = `
    <textarea
      class="field mission-input"
      name="prompt"
      placeholder="继续输入补充事实、纠正 CEO 的理解，或直接提出新的要求..."
      ${pendingCeoCommand || commandQueued ? "readonly" : ""}
    >${escapeHtml(pendingPrompt)}</textarea>
  `;
  const contextualPromptField = inputContext
    ? `
      <div class="mission-context-composer has-context" data-ceo-input-context="mission_clarification">
        <div
          class="mission-input-context-tag"
          title="${escapeHtml(inputContext.description || "当前 Mission 等待补充信息")}"
        >
          <span>补充信息</span>
          <button type="button" data-remove-ceo-input-context aria-label="删除补充信息标签">×</button>
        </div>
        ${promptField}
      </div>
    `
    : promptField;
  return `
    <section class="pixel-ceo-command">
      <h3>自然语言指令（与 CEO 对话）</h3>
      <form id="missionForm" class="pixel-ceo-form ${inputContext ? "has-input-context" : ""} ${attachmentItems.length ? "has-attachments" : ""} ${attachmentUploading ? "is-uploading-attachment" : ""} ${pendingCeoCommand ? "is-dispatching" : ""} ${commandQueued ? "is-command-queued" : ""}">
        ${contextualPromptField}
        ${attachmentList}
        <div class="pixel-command-actions">
          <div>
            <button class="btn small" type="button" data-preview-blueprint ${busy ? "disabled" : ""}>引用资源</button>
            <button class="btn small" type="button" data-trigger-file-upload ${busy || attachmentUploading ? "disabled" : ""}>${attachmentUploading ? "上传中..." : "上传文件"}</button>
            <input id="ceoFileInput" type="file" multiple hidden />
          </div>
          <button class="btn primary" type="submit" data-submit-mission ${composerBlocked || attachmentUploading ? "disabled" : ""}>${commandQueued ? "已接收，等待当前步骤结束" : ceoDispatchRetry ? "重新派发" : (selectedMission ? "派发任务" : "执行计划")} ${commandQueued ? "" : "→"}</button>
        </div>
      </form>
    </section>
  `;
}

function renderCeoAttachmentCard(file = {}) {
  const status = file.status || "uploaded";
  const isUploading = status === "uploading";
  const isFailed = status === "failed";
  const removeAttr = isFailed ? "data-clear-upload-error" : `data-remove-attachment="${escapeHtml(file.id || "")}"`;
  const isImage = isImageAttachment(file);
  const previewUrl = isImage ? (file.previewUrl || file.url || "") : "";
  const meta = isFailed
    ? file.error || attachmentUploadError || "涓婁紶澶辫触"
    : isUploading
      ? "姝ｅ湪涓婁紶..."
      : `${getAttachmentKind(file)} 路 ${formatFileSize(file.size)}`;
  return `
    <article class="attachment-preview-card ${escapeHtml(status)}">
      <div class="attachment-file-icon ${isImage ? "image" : ""}">${previewUrl ? `<img src="${escapeHtml(previewUrl)}" alt="" />` : escapeHtml(getAttachmentKind(file))}</div>
      <div class="attachment-preview-copy">
        <strong title="${escapeHtml(file.name || "闄勪欢")}">${escapeHtml(file.name || "闄勪欢")}</strong>
        <span>${escapeHtml(meta)}</span>
      </div>
      ${isUploading ? `<span class="attachment-spinner" aria-label="涓婁紶涓?"></span>` : `<button type="button" class="attachment-remove" ${removeAttr} aria-label="绉婚櫎闄勪欢">脳</button>`}
    </article>
  `;
}

function renderCeoDeskBlock({ icon, title, status, statusLabel, body, time, actionLabel, actionType, missionId }) {
  return `
    <article class="ceo-desk-block">
      <div class="desk-block-icon icon-${escapeHtml(icon || "dot")}"></div>
      <div class="desk-block-body">
        <div class="desk-block-head">
          <strong>${escapeHtml(title)}</strong>
          ${status ? renderEnterpriseStatus(status, statusLabel || status) : ""}
          ${actionLabel ? `<button class="ghost-link" type="button" data-open-mission-detail="${escapeHtml(actionType || "ceo")}" data-mission-id="${escapeHtml(missionId || "")}">${escapeHtml(actionLabel)}</button>` : ""}
        </div>
        <p>${escapeHtml(body || "鏆傛棤")}</p>
      </div>
      ${time ? `<time>${escapeHtml(formatTime(time))}</time>` : ""}
    </article>
  `;
}

function renderEnterprisePlanSummary(mission = {}) {
  const plan = getMissionPlan(mission) || {};
  if (!plan && !mission) return "";
  const linkedWatch = getLinkedWatchMission(mission);
  const dataSources = getMissionPlanValue(plan, ["dataSources", "inputSources", "source", "sourceType"], linkedWatch?.sourceType || mission.inputs?.join(" / ") || "-");
  const output = getMissionPlanValue(plan, ["outputFormat", "output", "ownerVisibleResult"], mission.outputs?.join(" / ") || "-");
  const cadence = linkedWatch ? formatWatchCadenceText(linkedWatch.cadence) : getMissionPlanValue(plan, ["cadence", "schedule", "trigger"], mission.trigger || "-");
  const receiver = getMissionPlanValue(plan, ["recipient", "channel", "delivery.channel"], "-");
  return `
    <article class="enterprise-subcard mission-plan-table">
      <div class="subcard-head">
        <div>
          <h3>Mission Plan</h3>
          <span class="soft-pill green">${escapeHtml(plan.missionType || mission.domain || "mission")}</span>
        </div>
        <button class="ghost-link" type="button" data-open-mission-detail="plan" data-mission-id="${escapeHtml(mission.id || "")}">查看完整计划</button>
      </div>
      <div class="plan-table">
        <span><small>任务类型</small><strong>${escapeHtml(plan.missionType || mission.domain || "-")}</strong></span>
        <span><small>触发频率</small><strong>${escapeHtml(cadence)}</strong></span>
        <span><small>数据源</small><strong>${escapeHtml(dataSources)}</strong></span>
        <span><small>输出格式</small><strong>${escapeHtml(output)}</strong></span>
        <span><small>接收方</small><strong>${escapeHtml(receiver)}</strong></span>
      </div>
    </article>
  `;
}

function renderEnterpriseVerifier(mission = {}) {
  const issues = getMissionPlanIssues(mission);
  const blockers = getMissionPlanBlockers(mission);
  const status = getMissionPlanStatus(mission);
  return `
    <article class="ceo-desk-block verifier-block">
      <div class="desk-block-icon icon-verify"></div>
      <div class="desk-block-body">
        <div class="desk-block-head">
          <strong>Plan Verifier</strong>
          ${renderEnterpriseStatus(status, getMissionVerifierStatusLabel(mission))}
        </div>
        <p>${escapeHtml(blockers.length ? blockers.join(" / ") : "计划已通过校验，可以执行。")}</p>
        ${issues.length ? `<div class="inline-tags">${issues.slice(0, 4).map((issue) => renderEnterpriseStatus(issue.severity || "warn", issue.message || issue.code)).join("")}</div>` : ""}
      </div>
      <time>${escapeHtml(formatTime(mission.updatedAt || mission.createdAt))}</time>
    </article>
  `;
}

function taskStageStatus(mission = {}, task = {}) {
  if (missionHasVerifiedCompletion(mission)) return "done";
  if (missionIsBlocked(mission)) return "blocked";
  const key = normalizeStageKey(task.stageKey || task.worker || task.agent);
  if (key) return getArtifactPhase(mission, key);
  return task.status || "planned";
}

function getOrganizationRuntime() {
  const organization = state?.organization;
  if (organization?.departments?.length && organization?.roster?.length) return organization;
  return {
    name: "lamboo AI 公司",
    departments: [
      { id: "executive", name: "总经办", shortName: "总经办", accent: "#2563eb", order: 0 },
      { id: "planning", name: "策划研究部", shortName: "策划", accent: "#7c3aed", order: 1 },
      { id: "design", name: "设计部", shortName: "设计", accent: "#db2777", order: 2 },
      { id: "engineering", name: "技术研发部", shortName: "研发", accent: "#0891b2", order: 3 },
      { id: "quality", name: "质量安全部", shortName: "质量", accent: "#16a34a", order: 4 },
      { id: "operations", name: "运营增长部", shortName: "运营", accent: "#ea580c", order: 5 },
      { id: "customer_success", name: "客户成功部", shortName: "客户成功", accent: "#0f766e", order: 6 },
    ],
    roster: [],
  };
}

function officeAgentStatus(mission = {}, employee = {}, assignment = null) {
  const missionBlocked = missionIsBlocked(mission);
  if (employee.roleId === "ceo") return missionBlocked ? "blocked" : (isCeoWorking() ? "working" : "online");
  if (!assignment) return "idle";
  if (missionBlocked) return "blocked";
  const task = getMissionPlanTasks(mission).find((item) => String(item.id || "") === String(assignment.taskId || "")) || assignment;
  const status = String(taskStageStatus(mission, task) || assignment.status || "planned").toLowerCase();
  if (/blocked|failed|error/.test(status)) return "blocked";
  if (/done|ready|completed|success|passed/.test(status)) return "done";
  if (/running|executing|dispatch|generating/.test(status)) return employee.engineStageKey === "qa" ? "reviewing" : "working";
  const missionIsExecuting = Boolean(mission?.id && missionExecution?.missionId === mission.id);
  const missionIsActive = /ready|executing|verifying|delivering|queued|running|dispatched|reviewing|processing/i.test(getMissionPlanStatus(mission));
  if ((missionIsExecuting || missionIsActive) && /queued|waiting|pending|planned|review/.test(status)) return "thinking";
  const runtimeState = getOrganizationRuntime()?.runtime?.employeeStates?.[employee.id];
  if (runtimeState?.status && runtimeState.status !== "idle") return runtimeState.status;
  return "idle";
}

function officeStatusLabel(status = "") {
  return {
    online: "在线",
    idle: "待命",
    thinking: "思考中",
    working: "执行中",
    reviewing: "验收中",
    blocked: "受阻",
    done: "已完成",
  }[status] || status || "待命";
}

function officeSpriteKey(employee = {}) {
  const key = String(employee.spriteKey || employee.engineStageKey || "cs").toLowerCase();
  return ["ceo", "design", "code", "qa", "cs"].includes(key) ? key : "cs";
}

const officePaletteColors = {
  ocean: "#2563eb",
  orchid: "#7c3aed",
  cobalt: "#1d4ed8",
  jade: "#047857",
  coral: "#e11d48",
  rose: "#db2777",
  violet: "#6d28d9",
  amber: "#d97706",
  cyan: "#0891b2",
  indigo: "#4338ca",
  emerald: "#059669",
  steel: "#475569",
  lime: "#65a30d",
  crimson: "#be123c",
  forest: "#15803d",
  sunset: "#ea580c",
  mint: "#0d9488",
  teal: "#0f766e",
  harbor: "#0369a1",
};

function officeRoleAccent(employee = {}) {
  return officePaletteColors[employee.avatar?.palette] || "#2563eb";
}

function loadOrganizationAvatarImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Avatar source failed: ${src}`));
    image.src = src;
  });
}

function rgbToHsl(red, green, blue) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = max === r
    ? (g - b) / delta + (g < b ? 6 : 0)
    : max === g
      ? (b - r) / delta + 2
      : (r - g) / delta + 4;
  hue /= 6;
  return [hue, saturation, lightness];
}

function hueToRgb(p, q, value) {
  let t = value;
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(hue, saturation, lightness) {
  if (!saturation) {
    const value = Math.round(lightness * 255);
    return [value, value, value];
  }
  const q = lightness < 0.5
    ? lightness * (1 + saturation)
    : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  return [
    Math.round(hueToRgb(p, q, hue + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, hue) * 255),
    Math.round(hueToRgb(p, q, hue - 1 / 3) * 255),
  ];
}

function hexToHue(value = "#2563eb") {
  const hex = String(value || "").replace("#", "").padEnd(6, "0").slice(0, 6);
  const [red, green, blue] = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) || 0);
  return rgbToHsl(red, green, blue)[0];
}

function paintOrganizationAvatarAtlas(image, employee = {}, frameCount = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const targetHue = hexToHue(officeRoleAccent(employee));
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] < 20) continue;
    const red = data[index];
    const green = data[index + 1];
    const blue = data[index + 2];
    const [hue, saturation, lightness] = rgbToHsl(red, green, blue);
    const skinTone = hue > 0.015 && hue < 0.16 && saturation > 0.16 && lightness > 0.2 && red >= green && green >= blue;
    const hairOrOutline = lightness < 0.18;
    if (skinTone || hairOrOutline || saturation < 0.24 || lightness > 0.9) continue;
    const [nextRed, nextGreen, nextBlue] = hslToRgb(targetHue, Math.max(0.38, Math.min(0.78, saturation)), lightness);
    data[index] = nextRed;
    data[index + 1] = nextGreen;
    data[index + 2] = nextBlue;
  }
  context.putImageData(pixels, 0, 0);

  const frames = Math.max(1, Number(frameCount || 1));
  const frameWidth = canvas.width / frames;
  const emblem = String(employee.avatar?.emblem || employee.roleId || "AI").slice(0, 3).toUpperCase();
  const radius = Math.max(7, Math.round(Math.min(frameWidth, canvas.height) * 0.055));
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `900 ${Math.max(8, Math.round(radius * 0.78))}px Arial, sans-serif`;
  for (let frame = 0; frame < frames; frame += 1) {
    const x = frame * frameWidth + frameWidth * 0.78;
    const y = canvas.height * 0.22;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = officeRoleAccent(employee);
    context.fill();
    context.lineWidth = Math.max(1, radius * 0.16);
    context.strokeStyle = "rgba(255,255,255,0.94)";
    context.stroke();
    context.fillStyle = "#ffffff";
    context.fillText(emblem, x, y + 0.5);
  }
  return canvas.toDataURL("image/png");
}

async function prepareOrganizationAvatarAtlases() {
  const organization = getOrganizationRuntime();
  const roster = organization.roster || [];
  if (!roster.length) return;
  const signature = `${organization.version || "organization"}:formal-role-atlas-v4:${roster.map((item) => `${item.id}:${item.roleId}`).join("|")}`;
  if (signature === organizationAvatarAtlasSignature) return organizationAvatarAtlasPromise;
  if (organizationAvatarAtlasPromise) return organizationAvatarAtlasPromise;
  organizationAvatarAtlasPromise = (async () => {
    const rules = roster.map((employee) => {
      const roleSlug = String(employee.roleId || "customer_success_manager").replace(/[^a-z0-9_-]/gi, "-");
      const roleUrl = (state) => `/assets/office/roles/${roleSlug}-${state}.png`;
      const selector = `[data-office-agent="${CSS.escape(employee.id)}"]`;
      const inspector = `.office-inspector-avatar[data-office-avatar="${CSS.escape(employee.id)}"]`;
      return `
        .enterprise-app ${selector} .office-agent-sprite,
        ${inspector} .office-agent-sprite { background-image:url("${roleUrl("idle")}") !important; }
        .enterprise-app ${selector}.working .office-agent-sprite,
        ${inspector}.working .office-agent-sprite { background-image:url("${roleUrl("typing")}") !important; background-size:600% 100% !important; }
        .enterprise-app ${selector}.thinking .office-agent-sprite,
        ${inspector}.thinking .office-agent-sprite { background-image:url("${roleUrl("thinking")}") !important; background-size:600% 100% !important; }
        .enterprise-app ${selector}.reviewing .office-agent-sprite,
        ${inspector}.reviewing .office-agent-sprite { background-image:url("${roleUrl("reviewing")}") !important; background-size:600% 100% !important; }
        .enterprise-app ${selector}.blocked .office-agent-sprite,
        ${inspector}.blocked .office-agent-sprite { background-image:url("${roleUrl("blocked")}") !important; background-position:0 0 !important; background-size:600% 100% !important; }
        .enterprise-app ${selector}.done .office-agent-sprite,
        ${inspector}.done .office-agent-sprite { background-image:url("${roleUrl("done")}") !important; background-position:0 0 !important; background-size:600% 100% !important; }
      `;
    }).join("\n");
    let style = document.getElementById("organizationAvatarAtlasStyles");
    if (!style) {
      style = document.createElement("style");
      style.id = "organizationAvatarAtlasStyles";
      document.head.appendChild(style);
    }
    style.textContent = rules;
    organizationAvatarAtlasSignature = signature;
  })().catch((error) => {
    window.organizationAvatarAtlasError = error?.message || "Avatar atlas generation failed";
    // Existing static assets remain a complete fallback if canvas generation fails.
  }).finally(() => {
    organizationAvatarAtlasPromise = null;
  });
  return organizationAvatarAtlasPromise;
}

function getOfficeAssignments(mission = {}) {
  const runtime = getOrganizationRuntime()?.runtime;
  const runtimeAssignments = Array.isArray(runtime?.assignments) ? runtime.assignments : [];
  if (
    mission.id
    && runtimeAssignments.length
    && String(runtime.activeMissionId || "") === String(mission.id)
  ) {
    return runtimeAssignments;
  }
  const plan = getMissionPlan(mission) || {};
  const assignments = Array.isArray(plan.staffing?.assignments) ? plan.staffing.assignments : [];
  if (assignments.length) return assignments;
  return getMissionPlanTasks(mission).map((task, index) => ({
    id: `assignment_${task.id || index + 1}`,
    taskId: task.id || `task_${index + 1}`,
    departmentId: task.departmentId || "",
    roleId: task.roleId || "",
    agentInstanceId: task.assignedAgentId || "",
    agentName: task.assignedAgentName || "",
    roleTitle: task.assignedRoleTitle || task.worker || "",
    engineStageKey: normalizeStageKey(task.stageKey || task.worker),
    status: task.status || "planned",
  }));
}

function renderOfficeEmployee(employee = {}, mission = {}, assignment = null) {
  const status = officeAgentStatus(mission, employee, assignment);
  const spriteKey = officeSpriteKey(employee);
  const task = assignment
    ? getMissionPlanTasks(mission).find((item) => String(item.id || "") === String(assignment.taskId || ""))
    : null;
  const taskText = task?.goal || task?.expectedOutput || "";
  return `
    <button
      class="office-employee ${escapeHtml(status)}"
      type="button"
      data-office-agent="${escapeHtml(employee.id || "")}"
      title="${escapeHtml(taskText || `${employee.title || "员工"} · ${officeStatusLabel(status)}`)}"
      style="--role-accent:${escapeHtml(officeRoleAccent(employee))}"
    >
      <span class="office-agent-sprite sprite-${escapeHtml(spriteKey)}" aria-hidden="true"></span>
      <span class="office-agent-accessory" title="${escapeHtml(employee.avatar?.accessory || "岗位工具")}">${escapeHtml(employee.avatar?.emblem || String(employee.avatar?.variant ?? employee.officeOrder ?? 0).padStart(2, "0"))}</span>
      <span class="office-agent-copy">
        <strong>${escapeHtml(employee.displayName || employee.title || "员工")}</strong>
        <small>${escapeHtml(employee.title || assignment?.roleTitle || "员工")}</small>
      </span>
      <em>${escapeHtml(officeStatusLabel(status))}</em>
    </button>
  `;
}

const officeDepartmentCoordinates = {
  planning: { x: 17, y: 18 },
  design: { x: 17, y: 50 },
  engineering: { x: 17, y: 82 },
  executive: { x: 50, y: 52 },
  quality: { x: 50, y: 82 },
  operations: { x: 83, y: 18 },
  customer_success: { x: 83, y: 66 },
};

function renderOfficeHandoffs(organization = {}) {
  return "";
}

function renderOfficeDepartment(department = {}, mission = {}, roster = [], assignments = []) {
  const employees = roster.filter((item) => item.departmentId === department.id);
  const activeAssignments = assignments.filter((item) => item.departmentId === department.id);
  const activeIds = new Set(activeAssignments.map((item) => item.agentInstanceId));
  const missionBlocked = missionIsBlocked(mission);
  const activeCount = missionBlocked ? 0 : activeIds.size;
  return `
    <section class="office-department zone-${escapeHtml(department.id)}" style="--department-accent:${escapeHtml(department.accent || "#2563eb")}">
      <header>
        <span></span>
        <strong>${escapeHtml(department.name || department.shortName || department.id)}</strong>
        <small>${activeCount ? `${activeCount} 人执行中` : "待命"}</small>
      </header>
      <div class="office-desks">
        ${employees.map((employee) => renderOfficeEmployee(
          employee,
          mission,
          activeAssignments.find((item) => item.agentInstanceId === employee.id || item.roleId === employee.roleId) || null,
        )).join("") || '<span class="office-empty-desk">岗位筹备中</span>'}
      </div>
    </section>
  `;
}

function renderOfficeMobileFloors(departments = [], mission = {}, roster = [], assignments = []) {
  const missionBlocked = missionIsBlocked(mission);
  return `
    <div class="office-mobile-floors" aria-label="AI 公司部门楼层">
      ${departments.map((department) => {
        const employees = roster.filter((item) => item.departmentId === department.id && item.enabled !== false);
        const departmentAssignments = assignments.filter((item) => item.departmentId === department.id);
        const activeIds = new Set(departmentAssignments.map((item) => item.agentInstanceId).filter(Boolean));
        return `
          <section class="office-mobile-floor" style="--department-accent:${escapeHtml(department.accent || "#2563eb")}">
            <header>
              <span></span>
              <strong>${escapeHtml(department.name || department.shortName || department.id)}</strong>
              <small>${missionBlocked ? "任务受阻" : activeIds.size ? `${activeIds.size} 人执行中` : `${employees.length} 人待命`}</small>
            </header>
            <div class="office-mobile-roster">
              ${employees.map((employee) => {
                const assignment = departmentAssignments.find((item) => item.agentInstanceId === employee.id || item.roleId === employee.roleId) || null;
                const status = officeAgentStatus(mission, employee, assignment);
                return `
                  <button class="office-mobile-employee ${escapeHtml(status)}" type="button" data-office-agent="${escapeHtml(employee.id || "")}">
                    <span class="office-mobile-avatar">
                      <span class="office-agent-sprite sprite-${escapeHtml(officeSpriteKey(employee))}" aria-hidden="true"></span>
                      <i></i>
                    </span>
                    <span>
                      <strong>${escapeHtml(employee.displayName || employee.title || "员工")}</strong>
                      <small>${escapeHtml(employee.title || assignment?.roleTitle || "员工")}</small>
                    </span>
                    <em>${escapeHtml(officeStatusLabel(status))}</em>
                  </button>
                `;
              }).join("") || '<span class="office-empty-desk">岗位筹备中</span>'}
            </div>
          </section>
        `;
      }).join("")}
    </div>
  `;
}

function renderOrganizationOffice(mission = {}, mode = "organization") {
  const organization = getOrganizationRuntime();
  const departments = [...(organization.departments || [])].sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  const roster = organization.roster || [];
  const assignments = getOfficeAssignments(mission);
  const missionBlocked = missionIsBlocked(mission);
  const activeDepartments = new Set(missionBlocked ? [] : assignments.map((item) => item.departmentId).filter(Boolean));
  const activeAgents = new Set(missionBlocked ? [] : assignments.map((item) => item.agentInstanceId).filter(Boolean));
  const taskCount = getMissionPlanTasks(mission).length;
  const panorama = mode === "panorama";
  const departmentGrid = `
    <div class="office-corridor horizontal" aria-hidden="true"></div>
    <div class="office-corridor vertical" aria-hidden="true"></div>
    <div class="office-meeting-room" aria-label="项目战情室">
      <span>项目战情室</span>
      <small>${missionBlocked ? "任务已受阻，等待恢复" : taskCount ? `${taskCount} 个工作包协同中` : "等待 CEO 组建项目团队"}</small>
    </div>
    ${renderOfficeHandoffs(organization)}
    ${departments.map((department) => renderOfficeDepartment(department, mission, roster, assignments)).join("")}
  `;
  return `
    <article class="organization-office ${panorama ? "is-panorama-view" : "is-organization-view"}" aria-label="lamboo AI 公司${panorama ? "全景办公室" : "实时组织视图"}">
      <div class="office-toolbar">
        <div>
          <span class="office-live-dot"></span>
          <strong>${escapeHtml(organization.name || "lamboo AI 公司")}</strong>
          <small>${panorama ? "全景办公室" : "实时组织视图"}</small>
        </div>
        <div class="office-toolbar-stats">
          <span>${departments.length} 个部门</span>
          <span>${roster.length} 名 AI 员工</span>
          <span>${missionBlocked ? "任务已受阻" : taskCount ? `${activeAgents.size || taskCount} 人参与本次任务` : "全员待命"}</span>
        </div>
      </div>
      ${panorama
        ? `
          <div class="office-floor office-pixi-floor ${activeDepartments.size ? "has-active-mission" : "is-idle"}">
            <div class="office-canvas-host" data-office-canvas aria-live="polite"></div>
            <div class="office-dom-fallback">${departmentGrid}</div>
          </div>
        `
        : `
          <div class="office-floor office-organization-floor ${activeDepartments.size ? "has-active-mission" : "is-idle"}">
            ${departmentGrid}
          </div>
        `}
      ${renderOfficeMobileFloors(departments, mission, roster, assignments)}
      <footer class="office-status-legend">
        <span><i class="idle"></i>待命</span>
        <span><i class="thinking"></i>思考</span>
        <span><i class="working"></i>执行</span>
        <span><i class="reviewing"></i>验收</span>
        <span><i class="blocked"></i>受阻</span>
        <span><i class="done"></i>完成</span>
      </footer>
    </article>
  `;
}

function mountOrganizationOfficeCanvas({ preserveExisting = false } = {}) {
  const host = document.querySelector("[data-office-canvas]");
  if (getCeoWorkspaceView() !== "panorama" || !host || !window.LambooOffice?.mount) return;
  if (window.matchMedia?.("(max-width: 720px)")?.matches) {
    window.LambooOffice.destroy?.();
    return;
  }
  const mission = getCeoDisplayMission() || {};
  const organization = getOrganizationRuntime();
  const assignments = getOfficeAssignments(mission);
  const employeeStates = Object.fromEntries((organization.roster || []).map((employee) => {
    const assignment = assignments.find((item) => item.agentInstanceId === employee.id || item.roleId === employee.roleId) || null;
    return [employee.id, {
      ...(organization.runtime?.employeeStates?.[employee.id] || {}),
      status: officeAgentStatus(mission, employee, assignment),
    }];
  }));
  const payload = {
    organization: {
      ...organization,
      runtime: {
        ...(organization.runtime || {}),
        employeeStates,
      },
    },
    assignments,
    missionId: mission.id || "",
  };
  if (preserveExisting && window.LambooOffice.inspect?.().ready) {
    host.closest(".office-floor")?.classList.add("pixi-ready");
    void window.LambooOffice.update?.(payload);
    return;
  }
  void window.LambooOffice.mount(host, {
    ...payload,
  }, (employeeId) => {
    selectedOfficeAgentId = String(employeeId || "");
    // Pixi still performs cursor cleanup after pointer-up. Destroying or
    // replacing its canvas synchronously inside the callback leaves a null
    // event target and triggers `setCursor(...).style` errors.
    window.requestAnimationFrame(() => render({ preserveCeoScroll: true }));
  });
}

function renderEnterpriseTaskSplit(mission = {}) {
  const current = getCeoWorkspaceView();
  return `
    <div class="ceo-workspace-viewport ${current === "tasks" ? "show-tasks" : "show-office"}" data-ceo-workspace-panel="${escapeHtml(current)}">
      ${current === "tasks" ? renderCeoTaskWorkspace(mission) : renderOrganizationOffice(mission, current)}
    </div>
  `;
}

function renderCeoTaskWorkspace(mission = {}) {
  if (mission.pendingCommand) {
    const prompt = getActiveMissionRequest(mission) || mission.goal || "CEO 正在理解刚刚的指令。";
    const planningTitle = mission.title || "CEO 正在规划新会话";
    return `
      <section class="ceo-task-workspace is-planning" data-pending-ceo-task-workspace aria-label="Mission 规划中">
        <header class="task-workspace-summary">
          <div>
            <span class="task-workspace-kicker">MISSION PLANNING</span>
            <h3>${escapeHtml(planningTitle)}</h3>
            <p>${escapeHtml(prompt)}</p>
          </div>
          <dl>
            <div><dt>工作包</dt><dd>…</dd></div>
            <div><dt>参与部门</dt><dd>…</dd></div>
            <div><dt>执行中</dt><dd>0</dd></div>
            <div><dt>交付物</dt><dd>…</dd></div>
          </dl>
        </header>
        <div class="task-workspace-grid">
          <div class="task-workspace-primary">
            <article class="enterprise-subcard mission-planning-card">
              <div class="subcard-head">
                <h3>CEO 实时规划进度</h3>
                ${renderEnterpriseStatus("running", "规划中")}
              </div>
              ${renderCeoPlanningProgress()}
            </article>
          </div>
          <aside class="task-workspace-side">
            <article class="ceo-desk-block verifier-block">
              <div class="desk-block-icon icon-verify"></div>
              <div class="desk-block-body">
                <div class="desk-block-head">
                  <strong>Plan Verifier</strong>
                  ${renderEnterpriseStatus("pending", "等待计划")}
                </div>
                <p>CEO 完成任务拆解后，校验结果、阻塞项和员工分配会在这里同步出现。</p>
              </div>
            </article>
          </aside>
        </div>
      </section>
    `;
  }
  const hasMission = Boolean(mission?.id || getMissionPlan(mission));
  if (!hasMission) {
    return `
      <section class="ceo-task-workspace is-empty" aria-label="Mission 任务视图">
        <div class="enterprise-empty-state">
          <span class="task-workspace-empty-icon" aria-hidden="true"></span>
          <strong>还没有 Mission</strong>
          <p>输入目标后，CEO 会创建工作包 DAG，按能力动态组建团队，并在这里展示依赖、执行、验收和交付。</p>
        </div>
      </section>
    `;
  }
  const plan = getMissionPlan(mission) || {};
  const tasks = getMissionPlanTasks(mission);
  const assignments = getOfficeAssignments(mission);
  const blockers = getMissionPlanBlockers(mission);
  const deliverables = collectEnterpriseDeliverables(mission);
  const missionBlocked = missionIsBlocked(mission);
  const missionCompleted = missionHasVerifiedCompletion(mission);
  const activeAssignments = missionBlocked || missionCompleted
    ? []
    : assignments.filter((item) => !/done|completed|passed|failed|blocked/i.test(String(item.status || "")));
  const departments = new Set(assignments.map((item) => item.departmentId).filter(Boolean));
  return `
    <section class="ceo-task-workspace" data-scroll-key="ceo-task-workspace" aria-label="Mission 任务视图">
      <header class="task-workspace-summary">
        <div>
          <span class="task-workspace-kicker">MISSION CONTROL</span>
          <h3>${escapeHtml(plan.missionTitle || mission.title || "当前 Mission")}</h3>
          <p>${escapeHtml(plan.understanding || mission.goal || getActiveMissionRequest(mission) || "CEO 正在整理任务上下文。")}</p>
        </div>
        <dl>
          <div><dt>工作包</dt><dd>${tasks.length}</dd></div>
          <div><dt>参与部门</dt><dd>${departments.size}</dd></div>
          <div><dt>执行中</dt><dd>${activeAssignments.length}</dd></div>
          <div><dt>交付物</dt><dd>${deliverables.length}</dd></div>
        </dl>
      </header>
      <div class="task-workspace-grid">
        <div class="task-workspace-primary">
          ${renderEnterprisePlanSummary(mission)}
          ${renderEnterpriseWorkerQueuePanel(mission)}
          ${renderEnterpriseDeliverablesPanel(mission)}
        </div>
        <aside class="task-workspace-side">
          ${renderEnterpriseVerifier(mission)}
          ${renderEnterpriseBlockersPanel(mission)}
          ${renderEnterpriseApprovalPanel(mission)}
        </aside>
      </div>
    </section>
  `;
}

function renderEnterpriseOperations(mission = {}) {
  return `
    <section class="enterprise-card operations-center">
      <div class="desk-section-head">
        <div>
          <h2>运营与执行中心</h2>
          <p>交付产物、Worker Queue、阻塞项和最近运行均从真实任务状态读取。</p>
        </div>
      </div>
      ${renderEnterpriseDeliverablesPanel(mission)}
      ${renderEnterpriseWorkerQueuePanel(mission)}
      <div class="ops-mini-grid">
        ${renderEnterpriseBlockersPanel(mission)}
        ${renderEnterpriseRecentRunsPanel(mission)}
      </div>
      ${renderEnterpriseApprovalPanel(mission)}
    </section>
  `;
}

function renderEnterpriseOperationsEmpty() {
  return `
    <section class="enterprise-card operations-center">
      <div class="enterprise-empty-state">
        <strong>等待 CEO 创建 Mission</strong>
        <p>有可执行计划后，这里会显示交付产物、任务队列、阻塞项和最近运行。</p>
      </div>
    </section>
  `;
}

function collectEnterpriseDeliverables(mission = {}) {
  const manifestItems = new Map((mission.deliverableManifest?.items || []).map((item) => [String(item.id || ""), item]));
  const lifecycleStatus = getMissionPlanStatus(mission);
  const planDeliverables = getMissionPlanDeliverables(mission).map((item) => {
    const handler = getDeliverableUiHandler(item);
    const action = deliverableActionForMission(mission, item);
    const evidence = manifestItems.get(String(item.id || ""));
    const evidenceStatus = evidence?.status === "verified"
      ? "completed"
      : evidence
        ? lifecycleStatus === "blocked" || lifecycleStatus === "failed" ? "blocked" : "verifying"
        : "";
    return {
      name: item.title || item.type || handler.title,
      type: handler.title || item.type || "Deliverable",
      status: evidenceStatus || action.status || item.status || "planned",
      updatedAt: mission.updatedAt || mission.createdAt,
      action,
      verification: evidence?.verification || null,
    };
  });
  if (planDeliverables.length) return planDeliverables;
  const rows = [];
  if (mission.delivery?.hasApp || mission.delivery?.appUrl) {
    const action = buildAppDeliverableAction(mission);
    rows.push({
      name: mission.delivery.appName || mission.title || "交付应用",
      type: "App",
      status: action.status || mission.delivery.status || "planned",
      updatedAt: mission.delivery.updatedAt || mission.updatedAt || mission.createdAt,
      action,
    });
  }
  if (mission.codeArtifact?.document || mission.csArtifact?.emailDelivery) {
    rows.push({
      name: mission.codeArtifact?.document?.title || mission.title || "交付文档",
      type: "Document",
      status: mission.csArtifact?.emailDelivery?.status || "ready",
      updatedAt: mission.codeArtifact?.document?.generatedAt || mission.updatedAt || mission.createdAt,
      action: buildDocumentDeliverableAction(mission),
    });
  }
  return rows;
}

function renderEnterpriseDeliverablesPanel(mission = {}) {
  const rows = collectEnterpriseDeliverables(mission);
  return `
    <article class="enterprise-subcard operations-table-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon delivery"></span>交付产物</h3>
        <button class="ghost-link" type="button" data-tab-jump="deliveries">查看全部</button>
      </div>
      <div class="enterprise-table">
        <div class="table-row table-head">
          <span>名称</span><span>类型</span><span>状态</span><span>更新时间</span><span>操作</span>
        </div>
        ${rows.length ? rows.slice(0, 5).map((row) => `
          <div class="table-row">
            <strong>${escapeHtml(row.name)}</strong>
            <span>${escapeHtml(row.type)}</span>
            <span>${renderEnterpriseStatus(row.status)}</span>
            <span>${escapeHtml(row.updatedAt ? formatTime(row.updatedAt) : "-")}</span>
            <span>${renderEnterpriseActionButton(row.action)}</span>
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>暂无交付产物</strong><p>Worker 完成后会显示在这里。</p></div>'}
      </div>
    </article>
  `;
}

function renderEnterpriseActionButton(action = {}) {
  if (!action) return "-";
  if (action.href) return `<a class="text-action" href="${escapeHtml(action.href)}" target="_blank" rel="noreferrer">${escapeHtml(action.primaryLabel || "打开")}</a>`;
  if (action.action) return `<button class="text-action" type="button" ${action.action}>${escapeHtml(action.primaryLabel || "查看")}</button>`;
  return `<span class="muted-text">${escapeHtml(action.disabledLabel || action.primaryLabel || "-")}</span>`;
}

function renderEnterpriseWorkerQueuePanel(mission = {}) {
  const tasks = getMissionPlanTasks(mission);
  const assignments = getOfficeAssignments(mission);
  const organization = getOrganizationRuntime();
  const roster = organization.roster || [];
  const departments = organization.departments || [];
  const missionBlocked = missionIsBlocked(mission);
  const missionCompleted = missionHasVerifiedCompletion(mission);
  const rows = tasks.length ? tasks : (mission.workers || []).map((worker) => ({
    goal: worker.taskGoal,
    worker: worker.role,
    stageKey: getStageForRole(worker.role)?.key,
    expectedOutput: worker.toolHint,
  }));
  return `
    <article class="enterprise-subcard operations-table-card worker-table-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon queue"></span>动态员工队列</h3>
        <button class="ghost-link" type="button" data-tab-jump="runs">查看全部任务</button>
      </div>
      <div class="enterprise-table worker-queue-table">
        <div class="table-row table-head">
          <span>工作包</span><span>负责人 / 部门</span><span>状态</span><span>开始时间</span><span>完成时间</span>
        </div>
        ${rows.length ? rows.map((task) => {
          const key = normalizeStageKey(task.stageKey || task.worker || task.agent);
          const assignment = assignments.find((item) => String(item.taskId || "") === String(task.id || ""))
            || assignments.find((item) => item.engineStageKey && item.engineStageKey === key);
          const employee = roster.find((item) => item.id === assignment?.agentInstanceId)
            || roster.find((item) => item.roleId === assignment?.roleId);
          const department = departments.find((item) => item.id === (assignment?.departmentId || employee?.departmentId));
          const owner = assignment?.agentName || employee?.displayName || assignment?.roleTitle || task.assignedAgentName || task.assignedRoleTitle || task.worker || "CEO";
          const ownerLabel = [owner, department?.shortName || department?.name].filter(Boolean).join(" · ");
          const status = missionCompleted ? "done" : missionBlocked ? "blocked" : (assignment?.status || taskStageStatus(mission, task));
          return `
            <div class="table-row">
              <strong>${escapeHtml(truncateText(task.goal || task.taskGoal || "-", 34))}</strong>
              <span>${escapeHtml(ownerLabel)}</span>
              <span>${renderEnterpriseStatus(status)}</span>
              <span>${escapeHtml(mission.createdAt ? formatTime(mission.createdAt) : "-")}</span>
              <span>${escapeHtml(status === "done" ? formatTime(getStageArtifact(mission, key)?.generatedAt || mission.updatedAt || mission.createdAt) : "-")}</span>
            </div>
          `;
        }).join("") : '<div class="enterprise-empty-state compact"><strong>没有员工工作包</strong><p>本次请求由 CEO 直接完成，无需临时组建项目团队。</p></div>'}
      </div>
    </article>
  `;
}

function renderEnterpriseBlockersPanel(mission = {}) {
  const blockers = getMissionPlanBlockerDetails(mission);
  return `
    <article class="enterprise-subcard mini-ops-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon blocker"></span>阻塞与依赖</h3>
        <button class="ghost-link" type="button" data-open-mission-detail="plan" data-mission-id="${escapeHtml(mission.id || "")}">查看全部</button>
      </div>
      ${blockers.length ? `<ul class="simple-list">${blockers.slice(0, 4).map((item) => `<li><strong>${escapeHtml(item.title)}</strong> · ${escapeHtml(item.description)}</li>`).join("")}</ul>` : '<div class="center-empty"><span class="success-check"></span><strong>当前无阻塞项</strong><p>所有依赖均已满足，执行顺利。</p></div>'}
    </article>
  `;
}

function renderEnterpriseRecentRunsPanel(mission = {}) {
  const missionRuns = (state.agentRuns || [])
    .filter((run) => !mission.id || run.missionId === mission.id || run.input?.missionId === mission.id)
    .slice(0, 4);
  return `
    <article class="enterprise-subcard mini-ops-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon recent"></span>最近运行</h3>
        <button class="ghost-link" type="button" data-tab-jump="runs">查看全部</button>
      </div>
      <div class="recent-run-list">
        ${missionRuns.length ? missionRuns.map((run) => `
          <div>
            <strong>${escapeHtml(run.stageKey || run.tool || run.id || "run")}</strong>
            ${renderEnterpriseStatus(run.status || "queued")}
            <time>${escapeHtml(formatTime(run.finishedAt || run.startedAt || run.createdAt))}</time>
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>暂无运行记录</strong><p>执行任务后会显示在这里。</p></div>'}
      </div>
    </article>
  `;
}

function renderEnterpriseApprovalPanel(mission = {}) {
  const blockers = getMissionPlanBlockerDetails(mission);
  const primary = blockers[0] || null;
  const missionCompleted = missionHasVerifiedCompletion(mission);
  const readyTitle = missionCompleted ? "Mission 已完成" : "Mission 可继续执行";
  const readyDescription = missionCompleted
    ? "本次权限已确认，原 Mission 已继续执行；外部操作、服务商回执和 QA 回读均已通过，当前无需审批或补充信息。"
    : (getMissionPlan(mission)?.ceoReply || "当前没有需要人工确认的输入。");
  const actionPending = primary
    && missionBlockerActionInFlight === `${mission.id || ""}:${primary.actionKind || "review_plan"}`;
  const action = primary ? `
    <button
      class="btn small primary"
      type="button"
      data-mission-blocker-action="${escapeHtml(primary.actionKind || "review_plan")}"
      data-mission-id="${escapeHtml(mission.id || "")}"
      data-blocker-target="${escapeHtml(primary.actionTarget || "")}"
      data-blocker-description="${escapeHtml(primary.description || "")}"
      ${actionPending ? "disabled" : ""}
    >${escapeHtml(actionPending ? "正在重试下发…" : (primary.buttonLabel || "处理"))}</button>
  ` : `<button class="btn small" type="button" disabled>${missionCompleted ? "已完成" : "已就绪"}</button>`;
  return `
    <article class="enterprise-subcard approval-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon approval"></span>审批与输入</h3>
      </div>
      <div class="approval-row">
        <div>
          <strong>${escapeHtml(primary ? primary.title : readyTitle)}</strong>
          <p>${escapeHtml(primary ? primary.description : readyDescription)}</p>
        </div>
        ${action}
      </div>
    </article>
  `;
}

function renderEnterpriseCapabilityPanel(mission = {}) {
  const summary = getCapabilityAcquisitionSummary(mission);
  if (!summary) return "";
  const report = summary.resolutionReport || {};
  const reportPath = summary.resolutionReportPath || report.path || "";
  const sourceRows = uniqueStrings(summary.sourceResolutions.map((item) => {
    const recommended = item.recommended || {};
    const candidate = recommended.title || recommended.name || recommended.id || item.capability || item.query || "";
    const type = recommended.sourceType || recommended.installMode || "candidate";
    return [candidate, type].filter(Boolean).join(" · ");
  })).slice(0, 4);
  const installedRows = uniqueStrings(summary.installed.map((item) => {
    const skill = item.skillId || item.capability || "";
    const smoke = item.smoke?.status || item.status || "";
    const manifest = item.manifestPath ? truncateText(item.manifestPath, 42) : "";
    return [skill, smoke, manifest].filter(Boolean).join(" · ");
  })).slice(0, 4);
  const statusLabel = summary.status === "completed"
    ? "Capability registered"
    : summary.status === "blocked"
      ? "Needs handling"
      : "Acquiring capability";
  const steps = [
    {
      title: "Identify capability gap",
      body: summary.missingCapabilities.length ? summary.missingCapabilities.join(" / ") : "No new capability gap for this mission.",
      state: summary.missingCapabilities.length ? "done" : "muted",
    },
    {
      title: "Resolve candidate skill",
      body: summary.sourceResolutions.length
        ? summary.sourceResolutions.slice(0, 2).map((item) => item.recommended?.name || item.capability || item.query).filter(Boolean).join(" / ")
        : "Use the local capability registry and candidate source resolver.",
      state: summary.sourceResolutions.length || summary.missingCapabilities.length ? "done" : "muted",
    },
    {
      title: "Install or build capability",
      body: summary.installed.length
        ? summary.installed.map((item) => item.skillId || item.capability).filter(Boolean).join(" / ")
        : summary.status === "blocked"
          ? "Capability installation is not complete."
          : "No new capability installation is required.",
      state: summary.installed.length ? "done" : summary.status === "blocked" ? "blocked" : "muted",
    },
    {
      title: "QA Smoke Test",
      body: summary.installed.length
        ? summary.installed.map((item) => `${item.capability}: ${item.smoke?.status || item.status || "checked"}`).join(" / ")
        : summary.status === "blocked"
          ? "Waiting for capability acquisition before verification."
          : "No new capability needs verification.",
      state: summary.installed.length && summary.installed.every((item) => item.smoke?.status === "passed") ? "done" : summary.status === "blocked" ? "blocked" : "muted",
    },
    {
      title: "Resume original mission",
      body: summary.ready ? "Capability is registered; the original mission can continue." : "Capability is not fully ready, so the mission cannot be shown as complete.",
      state: summary.ready ? "done" : "blocked",
    },
  ];
  const blockerText = [
    ...summary.postMissing.map((item) => `Missing ${item}`),
    ...summary.blocked.map((item) => item.reason || item.code || item.capability).filter(Boolean),
  ];
  const evidenceCards = [
    {
      label: "Audit report",
      value: reportPath ? truncateText(reportPath, 58) : "Report will appear after acquisition starts.",
      tone: reportPath ? "ready" : "muted",
      action: reportPath || summary.toolRun?.id ? "openReport" : "",
    },
    {
      label: "Source candidates",
      value: sourceRows.length ? sourceRows.join(" / ") : "No candidate source has been resolved yet.",
      tone: sourceRows.length ? "ready" : "muted",
    },
    {
      label: "Installed skills",
      value: installedRows.length ? installedRows.join(" / ") : "No manifest has been promoted yet.",
      tone: installedRows.length ? "ready" : summary.status === "blocked" ? "blocked" : "muted",
    },
    {
      label: "Post-gap",
      value: summary.postMissing.length
        ? `Still missing ${summary.postMissing.join(" / ")}`
        : summary.ready
          ? "Ready. Original mission can continue."
          : "Waiting for capability verification.",
      tone: summary.ready ? "ready" : summary.status === "blocked" ? "blocked" : "muted",
    },
  ];
  return `
    <article class="enterprise-subcard capability-acquisition-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon capability"></span>Capability Acquisition</h3>
        ${renderEnterpriseStatus(summary.status, statusLabel)}
      </div>
      <p class="capability-acquisition-lead">When the CEO detects a missing capability, Code/QA installs or builds a skill, registers it, verifies it, and then resumes the original mission.</p>
      <div class="capability-report-grid">
        ${evidenceCards.map((card) => {
          const inner = `
            <span>${escapeHtml(card.label)}</span>
            <strong>${escapeHtml(card.value)}</strong>
          `;
          return card.action === "openReport"
            ? `<button class="capability-report-card actionable ${escapeHtml(card.tone)}" type="button" data-open-capability-report data-tool-run-id="${escapeHtml(summary.toolRun?.id || "")}" data-report-path="${escapeHtml(reportPath)}">${inner}</button>`
            : `<div class="capability-report-card ${escapeHtml(card.tone)}">${inner}</div>`;
        }).join("")}
      </div>
      <div class="capability-step-list">
        ${steps.map((step) => `
          <div class="capability-step ${escapeHtml(step.state)}">
            <span></span>
            <div>
              <strong>${escapeHtml(step.title)}</strong>
              <p>${escapeHtml(step.body || "-")}</p>
            </div>
          </div>
        `).join("")}
      </div>
      ${blockerText.length ? `<div class="capability-blocker-note">${blockerText.slice(0, 3).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""}
      ${summary.updatedAt ? `<small class="muted-text">Updated ${escapeHtml(formatTime(summary.updatedAt))}</small>` : ""}
    </article>
  `;
}

function getCeoOpsRailItems(mission = {}) {
  if (!mission) return [];
  const hasPlan = Boolean(getMissionPlan(mission));
  const deliverables = collectEnterpriseDeliverables(mission);
  const tasks = getMissionPlanTasks(mission);
  const queueRows = tasks.length || (mission.workers || []).length;
  const blockers = getMissionPlanBlockers(mission);
  const runs = (state.agentRuns || []).filter((run) => !mission.id || run.missionId === mission.id || run.input?.missionId === mission.id);
  const approvals = blockers.length || getMissionPlan(mission)?.ceoReply;
  const capabilitySummary = getCapabilityAcquisitionSummary(mission);
  return [
    { id: "plan", label: "Mission Plan", icon: "plan", visible: hasPlan, count: hasPlan ? 1 : 0 },
    { id: "capabilities", label: "能力补齐", icon: "capability", visible: Boolean(capabilitySummary), count: capabilitySummary?.missingCapabilities?.length || 1 },
    { id: "deliverables", label: "交付产物", icon: "delivery", visible: deliverables.length > 0, count: deliverables.length },
    { id: "queue", label: "Worker Queue", icon: "queue", visible: queueRows > 0, count: queueRows },
    { id: "blockers", label: "阻塞与依赖", icon: "blocker", visible: blockers.length > 0, count: blockers.length },
    { id: "runs", label: "最近运行", icon: "recent", visible: runs.length > 0, count: runs.length },
    { id: "approval", label: "审批输入", icon: "approval", visible: Boolean(approvals), count: blockers.length },
  ].filter((item) => item.visible);
}

function renderCeoOpsRail(mission = {}) {
  const items = getCeoOpsRailItems(mission);
  if (!items.length) return "";
  return `
    <div class="ceo-ops-rail" aria-label="Mission 信息抽屉">
      ${items.map((item, index) => `
        <button
          class="ceo-ops-rail-button ${ceoOpsDrawers.includes(item.id) ? "active" : ""}"
          type="button"
          data-toggle-ceo-ops-drawer="${escapeHtml(item.id)}"
          title="${escapeHtml(item.label)}"
          aria-label="${escapeHtml(item.label)}"
          style="--rail-index:${index}"
        >
          <span class="tiny-icon ${escapeHtml(item.icon)}"></span>
          ${item.count ? `<em>${escapeHtml(item.count)}</em>` : ""}
        </button>
      `).join("")}
    </div>
  `;
}

function renderCeoOpsDrawer(mission = {}) {
  if (!mission || !ceoOpsDrawers.length) return "";
  const labels = {
    plan: "Mission Plan",
    capabilities: "能力补齐",
    deliverables: "交付产物",
    queue: "Worker Queue",
    blockers: "阻塞与依赖",
    runs: "最近运行",
    approval: "审批输入",
  };
  const contentMap = {
    plan: () => renderEnterprisePlanSummary(mission),
    capabilities: () => renderEnterpriseCapabilityPanel(mission),
    deliverables: () => renderEnterpriseDeliverablesPanel(mission),
    queue: () => renderEnterpriseWorkerQueuePanel(mission),
    blockers: () => renderEnterpriseBlockersPanel(mission),
    runs: () => renderEnterpriseRecentRunsPanel(mission),
    approval: () => renderEnterpriseApprovalPanel(mission),
  };
  return `
    <aside class="ceo-ops-stack open" aria-label="Mission 信息浮层">
      ${ceoOpsDrawers.map((drawerId, index) => {
        const renderContent = contentMap[drawerId] || contentMap.plan;
        const isEntering = ["opening", "switching"].includes(ceoOpsMotion)
          && drawerId === ceoOpsEnteringDrawer
          && ceoOpsMotionStartedAt
          && Date.now() - ceoOpsMotionStartedAt < 900;
        const isSwitchingOut = Boolean(ceoOpsSwitchTarget) && drawerId !== ceoOpsSwitchTarget;
        return `
          <section class="ceo-ops-popover ${isEntering ? "entering" : ""} ${isSwitchingOut ? "closing" : ""}" style="--drawer-index:${index}" data-ceo-ops-popover="${escapeHtml(drawerId)}" aria-label="${escapeHtml(labels[drawerId] || "Mission 信息")}">
            <button class="icon-button ceo-ops-close" type="button" data-close-ceo-ops-drawer="${escapeHtml(drawerId)}" aria-label="关闭">×</button>
            ${renderContent()}
          </section>
        `;
      }).join("")}
    </aside>
  `;
}

function persistCeoOpsState() {
  localStorage.setItem("ceoOpsDrawer", ceoOpsDrawer);
  localStorage.setItem("ceoOpsDrawers", JSON.stringify(ceoOpsDrawers));
}

function getMissionOpsAutoPhase(mission = {}) {
  if (!mission?.id) return "";
  const deliverablesReady = collectEnterpriseDeliverables(mission)
    .some((item) => item.action?.status === "ready" && (item.action.href || item.action.action));
  if (deliverablesReady) return "deliverables";
  const missionRuns = (state?.agentRuns || []).filter((run) => (
    run.missionId === mission.id || run.input?.missionId === mission.id
  ));
  const workersStarted = (mission.workers || []).some((worker) => (
    ["running", "done", "completed", "failed", "blocked"].includes(normalizeLiveStatus(worker.status))
  ));
  if (missionExecution?.missionId === mission.id || missionRuns.length || workersStarted) return "queue";
  if (getMissionPlan(mission)) return "plan";
  return "";
}

function requestCeoOpsDrawer(drawerId, { automatic = false, renderNow = true } = {}) {
  const next = String(drawerId || "").trim();
  if (!next) return false;
  const current = ceoOpsDrawers.at(-1) || "";
  if (current === next && !ceoOpsSwitchTarget) return false;
  if (!automatic) ceoOpsManualOverrideUntil = Date.now() + 4000;
  if (ceoOpsSwitchTimer) {
    window.clearTimeout(ceoOpsSwitchTimer);
    ceoOpsSwitchTimer = null;
  }
  if (ceoOpsMotionTimer) {
    window.clearTimeout(ceoOpsMotionTimer);
    ceoOpsMotionTimer = null;
  }

  if (current) {
    ceoOpsSwitchTarget = next;
    ceoOpsMotion = "";
    ceoOpsEnteringDrawer = "";
    ceoOpsMotionStartedAt = 0;
    ceoOpsSwitchTimer = window.setTimeout(() => {
      ceoOpsDrawers = [next];
      ceoOpsDrawer = next;
      ceoOpsSwitchTarget = "";
      ceoOpsMotion = "switching";
      ceoOpsEnteringDrawer = next;
      ceoOpsMotionStartedAt = Date.now();
      ceoOpsSwitchTimer = null;
      ceoOpsAutoOpenedAt = automatic ? Date.now() : ceoOpsAutoOpenedAt;
      persistCeoOpsState();
      render({ preserveCeoScroll: true });
      settleCeoOpsMotion(780);
    }, 460);
    if (renderNow) render({ preserveCeoScroll: true });
    return true;
  }

  const previousRects = renderNow ? captureCeoMotionRects() : null;
  ceoOpsDrawers = [next];
  ceoOpsDrawer = next;
  ceoOpsSwitchTarget = "";
  ceoOpsMotion = "opening";
  ceoOpsEnteringDrawer = next;
  ceoOpsMotionStartedAt = Date.now();
  ceoOpsAutoOpenedAt = automatic ? Date.now() : ceoOpsAutoOpenedAt;
  missionHistoryDrawerOpen = false;
  persistCeoOpsState();
  localStorage.setItem("missionHistoryDrawerOpen", "false");
  if (renderNow) {
    render({ preserveCeoScroll: true });
    playCeoStageFlip(previousRects, { duration: 820 });
  }
  settleCeoOpsMotion(820);
  return true;
}

function syncCeoOpsAutoDrawer(mission = {}, { phase = "", renderNow = true } = {}) {
  if (activeTab !== "ceo" || !mission?.id || Date.now() < ceoOpsManualOverrideUntil) return false;
  const nextPhase = phase || getMissionOpsAutoPhase(mission);
  if (nextPhase === "deliverables" && !getProfilePreferences().autoOpenDeliverablePreview) return false;
  if (!nextPhase || ceoOpsAutoPhaseByMission.get(mission.id) === nextPhase) return false;
  const current = ceoOpsDrawers.at(-1) || "";
  const minPlanVisibleMs = current === "plan" && nextPhase === "queue" ? 1200 : 0;
  const remainingDelay = minPlanVisibleMs ? Math.max(0, minPlanVisibleMs - (Date.now() - ceoOpsAutoOpenedAt)) : 0;
  if (remainingDelay > 0) {
    if (ceoOpsAutoPendingPhase === `${mission.id}:${nextPhase}`) return false;
    if (ceoOpsAutoTimer) window.clearTimeout(ceoOpsAutoTimer);
    ceoOpsAutoPendingPhase = `${mission.id}:${nextPhase}`;
    ceoOpsAutoTimer = window.setTimeout(() => {
      ceoOpsAutoTimer = null;
      ceoOpsAutoPendingPhase = "";
      ceoOpsAutoPhaseByMission.set(mission.id, nextPhase);
      requestCeoOpsDrawer(nextPhase, { automatic: true, renderNow: true });
    }, remainingDelay);
    return true;
  }
  if (ceoOpsAutoTimer) {
    window.clearTimeout(ceoOpsAutoTimer);
    ceoOpsAutoTimer = null;
    ceoOpsAutoPendingPhase = "";
  }
  ceoOpsAutoPhaseByMission.set(mission.id, nextPhase);
  return requestCeoOpsDrawer(nextPhase, { automatic: true, renderNow });
}

function getCeoMotionElements() {
  return [
    ["stage", document.querySelector(".ceo-mission-desk .mission-desk-column")],
  ].filter(([, node]) => node);
}

function captureCeoMotionRects() {
  return new Map(getCeoMotionElements().map(([key, node]) => [key, node.getBoundingClientRect()]));
}

function easeCeoStageMotion(t) {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 4);
}

function playCeoStageFlip(previousRects, options = {}) {
  if (!previousRects?.size || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  const duration = options.duration || 760;
  const token = ++ceoStageMotionToken;
  if (ceoStageMotionFrame) {
    window.cancelAnimationFrame(ceoStageMotionFrame);
    ceoStageMotionFrame = null;
  }
  const items = getCeoMotionElements().map(([key, node]) => {
    const before = previousRects.get(key);
    if (!before) return null;
    const after = node.getBoundingClientRect();
    if (!after.width || !after.height) return null;
    const dx = before.left - after.left;
    if (Math.abs(dx) < 0.6) return null;
    const baseTransform = getComputedStyle(node).transform;
    const finalTransform = baseTransform === "none" ? "none" : baseTransform;
    const previousInline = {
      transform: node.style.getPropertyValue("transform"),
      transformPriority: node.style.getPropertyPriority("transform"),
      transition: node.style.getPropertyValue("transition"),
      transitionPriority: node.style.getPropertyPriority("transition"),
      willChange: node.style.getPropertyValue("will-change"),
      willChangePriority: node.style.getPropertyPriority("will-change"),
    };
    node.style.setProperty("transition", "none", "important");
    node.style.setProperty("will-change", "transform", "important");
    const startMatrix = new DOMMatrix(finalTransform === "none" ? undefined : finalTransform).translate(dx, 0);
    node.style.setProperty("transform", startMatrix.toString(), "important");
    return { node, dx, finalTransform, previousInline };
  }).filter(Boolean);
  if (!items.length) return;
  const startedAt = performance.now();
  const tick = (now) => {
    if (token !== ceoStageMotionToken) return;
    const progress = Math.min(1, (now - startedAt) / duration);
    const eased = easeCeoStageMotion(progress);
    items.forEach(({ node, dx, finalTransform }) => {
      const matrix = new DOMMatrix(finalTransform === "none" ? undefined : finalTransform);
      const frameMatrix = matrix.translate(dx * (1 - eased), 0);
      node.style.setProperty("transform", frameMatrix.toString(), "important");
    });
    if (progress < 1) {
      ceoStageMotionFrame = window.requestAnimationFrame(tick);
      return;
    }
    ceoStageMotionFrame = null;
    items.forEach(({ node, finalTransform, previousInline }) => {
      node.style.setProperty("transform", finalTransform, "important");
      window.requestAnimationFrame(() => {
        if (token !== ceoStageMotionToken) return;
        if (previousInline.transform) node.style.setProperty("transform", previousInline.transform, previousInline.transformPriority);
        else node.style.removeProperty("transform");
        if (previousInline.transition) node.style.setProperty("transition", previousInline.transition, previousInline.transitionPriority);
        else node.style.removeProperty("transition");
        if (previousInline.willChange) node.style.setProperty("will-change", previousInline.willChange, previousInline.willChangePriority);
        else node.style.removeProperty("will-change");
      });
    });
  };
  ceoStageMotionFrame = window.requestAnimationFrame(tick);
}

function settleCeoOpsMotion(delay = 840) {
  if (ceoOpsMotionTimer) window.clearTimeout(ceoOpsMotionTimer);
  ceoOpsMotionTimer = window.setTimeout(() => {
    ceoOpsMotion = "";
    ceoOpsEnteringDrawer = "";
    ceoOpsMotionStartedAt = 0;
    ceoOpsMotionTimer = null;
    document.querySelector(".ceo-mission-desk")?.classList.remove("ops-drawer-enter");
    document.querySelectorAll(".ceo-ops-popover.entering").forEach((node) => node.classList.remove("entering"));
  }, delay);
}

function closeCeoOpsDrawer(drawerId) {
  if (!drawerId || !ceoOpsDrawers.includes(drawerId)) return;
  ceoOpsManualOverrideUntil = Date.now() + 4000;
  ceoOpsSwitchTarget = "";
  if (ceoOpsSwitchTimer) {
    window.clearTimeout(ceoOpsSwitchTimer);
    ceoOpsSwitchTimer = null;
  }
  const remainingDrawers = ceoOpsDrawers.filter((item) => item !== drawerId);
  const popover = document.querySelector(`[data-ceo-ops-popover="${drawerId}"]`);
  const desk = document.querySelector(".ceo-mission-desk");
  const stack = document.querySelector(".ceo-ops-stack");

  if (remainingDrawers.length === 0) {
    const closeMotionDuration = 760;
    const closeCleanupDelay = 940;
    const previousRects = captureCeoMotionRects();
    ceoOpsMotion = "closing";
    ceoOpsEnteringDrawer = "";
    ceoOpsMotionStartedAt = 0;
    desk?.classList.add("ops-drawer-closing");
    stack?.classList.add("closing");
    popover?.classList.add("closing");
    playCeoStageFlip(previousRects, { duration: closeMotionDuration });
    window.setTimeout(() => {
      ceoOpsDrawers = [];
      ceoOpsDrawer = "";
      ceoOpsMotion = "";
      ceoOpsEnteringDrawer = "";
      ceoOpsMotionStartedAt = 0;
      persistCeoOpsState();
      render({ preserveCeoScroll: true });
    }, closeCleanupDelay);
    return;
  }

  popover?.classList.add("closing");
  window.setTimeout(() => {
    ceoOpsDrawers = remainingDrawers;
    ceoOpsDrawer = ceoOpsDrawers.at(-1) || "";
    ceoOpsMotion = "";
    ceoOpsEnteringDrawer = "";
    ceoOpsMotionStartedAt = 0;
    persistCeoOpsState();
    render({ preserveCeoScroll: true });
  }, 260);
}

function getMissionHistoryItems(missions = [], limit = 12) {
  const toTime = (value) => {
    const time = new Date(value || 0).getTime();
    return Number.isFinite(time) ? time : 0;
  };
  return [...missions]
    .sort((a, b) => toTime(b.updatedAt || b.createdAt) - toTime(a.updatedAt || a.createdAt))
    .slice(0, limit);
}

function renderMissionHistoryDrawerItem(mission = {}) {
  const plan = getMissionPlan(mission);
  const status = getMissionPlanStatus(mission);
  const type = plan?.missionType || mission.domain || "mission";
  const summary = mission.ceoReply || mission.goal || mission.founderInput || "";
  return `
    <button class="history-mission-item ${mission.id === selectedMissionId ? "active" : ""}" type="button" data-history-mission="${escapeHtml(mission.id)}">
      <span>
        ${renderEnterpriseStatus(status, status)}
        <small>${escapeHtml(type)}</small>
      </span>
      <strong>${escapeHtml(truncateText(mission.title || "Untitled Mission", 34))}</strong>
      <p>${escapeHtml(truncateText(summary, 62))}</p>
      <time>${formatTime(mission.updatedAt || mission.createdAt)}</time>
    </button>
  `;
}

function renderEnterpriseMissionRail(missions = [], mission = null) {
  const items = getMissionHistoryItems(missions);
  return `
    <div class="mission-rail-card ${missionHistoryDrawerOpen ? "open" : ""}" role="button" tabindex="0" data-toggle-ceo-history-drawer aria-label="浠诲姟鍘嗗彶">
      <button class="rail-collapse" type="button" aria-label="${missionHistoryDrawerOpen ? "收起任务历史" : "展开任务历史"}" data-toggle-ceo-history-drawer>›</button>
      <strong>浠诲姟鍘嗗彶</strong>
      <span class="rail-count">${escapeHtml(missions.length)}</span>
      <button class="rail-open" type="button" data-toggle-ceo-history-drawer>›</button>
    </div>
    ${renderCeoOpsRail(mission)}
    ${renderCeoOpsDrawer(mission)}
    <aside class="mission-history-drawer ${missionHistoryDrawerOpen ? "open" : ""}" aria-label="任务历史列表">
      <div class="mission-history-drawer-head">
        <div>
          <strong>浠诲姟鍘嗗彶</strong>
          <span>${escapeHtml(missions.length)} missions</span>
        </div>
        <button class="icon-button" type="button" data-toggle-ceo-history-drawer aria-label="鍏抽棴浠诲姟鍘嗗彶">脳</button>
      </div>
      <div class="mission-history-drawer-list" data-scroll-key="ceo:mission-history-drawer">
        ${items.length ? items.map(renderMissionHistoryDrawerItem).join("") : `<div class="center-empty"><strong>暂无历史任务</strong><p>CEO 派发任务后会出现在这里。</p></div>`}
      </div>
    </aside>
  `;
}

function createCeoPlanPreviewMission(plan = {}, prompt = "", error = {}) {
  plan = plan || {};
  const verificationStatus = plan?.verification?.status || error?.code || "blocked";
  const deliverables = Array.isArray(plan?.deliverables) ? plan.deliverables : [];
  return {
    id: "ceo_plan_preview",
    title: plan.missionTitle || "CEO Mission Plan",
    founderInput: prompt,
    domain: plan.missionType || "mission_plan",
    goal: plan.understanding || prompt,
    priority: plan.priority === "high" ? "high" : "normal",
    status: verificationStatus,
    ceoReply: plan.ceoReply || error.message || "",
    missionPlan: plan,
    outputs: deliverables.map((item) => item.ownerVisibleResult || item.title || item.type).filter(Boolean),
    workers: [],
  };
}

function renderCeoCommandPanel(selectedMission) {
  const activeRequest = selectedMission ? getActiveMissionRequest(selectedMission) : "";
  const activeWorkers = selectedMission ? formatStageNames(getLatestFollowUpStageKeys(selectedMission)) : "";
  return `
    <section class="panel ceo-command-strip inspector-command-panel">
      <div class="ceo-command-copy">
        <span class="badge ${selectedMission ? "ok" : "warn"}">${selectedMission ? "CEO ready" : "CEO idle"}</span>
        <h3>Founder Command -> CEO Mission Plan</h3>
        <p>CEO 鍏堢悊瑙ｇ洰鏍囥€佷笂涓嬫枃銆佺己澶遍厤缃拰鍛樺伐鑳藉姏锛屽啀鐢熸垚鍙墽琛岃鍒掋€?/p>
      </div>
      <form id="missionForm" class="ceo-command-form">
        <textarea
          class="field mission-input"
          name="prompt"
          placeholder="渚嬪锛氭垜鎯崇粰涓€涓埧浜т腑浠嬪仛瀹㈡埛闇€姹傛敹闆?Agent锛岃兘鑷姩鏁寸悊瀹㈡埛棰勭畻銆佸尯鍩熴€佹埛鍨嬶紝骞跺湪淇℃伅缂哄け鏃惰拷闂紝楂樻剰鍚戝鎴疯浆浜哄伐銆?
        ></textarea>
        <div class="ceo-form-actions">
          <button class="btn" type="button" data-preview-blueprint ${busy ? "disabled" : ""}>棰勮璁″垝</button>
          <button class="btn primary" type="submit" data-submit-mission ${busy ? "disabled" : ""}>${selectedMission ? "鎵ц璺熻繘" : "鎵ц璁″垝"}</button>
          <button class="btn success" type="button" data-new-ceo-conversation ${busy ? "disabled" : ""}>鏂板璇?/button>
        </div>
        <label class="ceo-template-picker">
          <span>鍦烘櫙妯℃澘</span>
          <select class="field" data-template-select>
            <option value="">閫夋嫨涓€涓瀭鐩存ā鏉?/option>
            ${verticalWatchTemplates.map((item) => `<option value="${escapeHtml(item.prompt)}">${escapeHtml(item.title)}</option>`).join("")}
          </select>
        </label>
        <div class="ceo-context-line">
          ${
            selectedMission
              ? `褰撳墠澶勭悊${escapeHtml(getActiveMissionLabel(selectedMission))}${escapeHtml(truncateText(activeRequest, 88))}${activeWorkers ? `锝滃弬涓庡憳宸?"${escapeHtml(activeWorkers)}` : ""}`
              : "鏂板璇濓細涓嬩竴娆℃彁浜や細鍒涘缓鏂扮殑 mission 鍜屾柊鐨勮緭鍑虹洰褰?"
          }
        </div>
      </form>
    </section>
  `;
}

function getBlueprintMissionPlan(blueprint = {}) {
  return blueprint?.missionPlan || blueprint?.blueprint?.missionPlan || null;
}

function blueprintFromMissionPlanPayload(payload = {}, prompt = "") {
  const missionPlan = payload.missionPlan
    || payload.mission?.missionPlan
    || getBlueprintMissionPlan(payload.blueprint)
    || getBlueprintMissionPlan(payload.mission?.ceoDispatch?.blueprint);
  if (payload.blueprint) {
    return missionPlan && !getBlueprintMissionPlan(payload.blueprint)
      ? {
          ...payload.blueprint,
          missionPlan,
          verification: payload.verification || missionPlan.verification || payload.blueprint.verification,
          currentRequest: prompt || payload.blueprint.currentRequest || "",
        }
      : payload.blueprint;
  }
  if (!missionPlan) return null;
  return {
    title: missionPlan.missionTitle || "Mission Plan",
    priority: missionPlan.priority || "normal",
    missionPlan,
    verification: payload.verification || missionPlan.verification || null,
    currentRequest: prompt,
  };
}

function getBlueprintWorkerLabels(blueprint = {}) {
  const plan = getBlueprintMissionPlan(blueprint);
  const planWorkers = (Array.isArray(plan?.tasks) ? plan.tasks : [])
    .map((task) => task.worker || task.stageKey || task.agent);
  const orderWorkers = (Array.isArray(blueprint?.workOrders) ? blueprint.workOrders : [])
    .map((order) => order.role || order.agent || order.stageKey);
  const summaries = Array.isArray(blueprint?.workerSummary) ? blueprint.workerSummary : [];
  return [...new Set([...planWorkers, ...orderWorkers, ...summaries]
    .map((item) => String(item || "").trim())
    .filter(Boolean))];
}

function getBlueprintDeliverableLabels(blueprint = {}) {
  const plan = getBlueprintMissionPlan(blueprint);
  const planDeliverables = (Array.isArray(plan?.deliverables) ? plan.deliverables : [])
    .map((item) => item.ownerVisibleResult || item.title || item.type);
  const outputs = Array.isArray(blueprint?.outputs) ? blueprint.outputs : [];
  return [...new Set([...planDeliverables, ...outputs]
    .map((item) => String(item || "").trim())
    .filter(Boolean))];
}

function renderCeoBlueprintDrawer() {
  if (!ceoBlueprintError && !ceoBlueprintPreview) return "";
  const blueprint = ceoBlueprintPreview;
  const title = ceoBlueprintError ? "CEO Blueprint 鐢熸垚澶辫触" : blueprint?.title || "Mission Blueprint";
  const workers = getBlueprintWorkerLabels(blueprint).join(" / ");
  return `
    <section class="panel ceo-blueprint-drawer ${ceoBlueprintCollapsed ? "collapsed" : ""}">
      <div class="ceo-blueprint-drawer-head">
        <div>
          <span class="badge ${blueprint?.priority === "high" ? "danger" : ceoBlueprintError ? "warn" : "ok"}">${escapeHtml(blueprint?.priority || (ceoBlueprintError ? "error" : "ready"))}</span>
          <strong>${escapeHtml(title)}</strong>
          ${workers ? `<small>${escapeHtml(workers)}</small>` : ""}
        </div>
        <button class="btn small" type="button" data-toggle-ceo-blueprint>${ceoBlueprintCollapsed ? "展开蓝图" : "收起蓝图"}</button>
      </div>
      ${ceoBlueprintCollapsed ? "" : renderCeoBlueprintPreview()}
    </section>
  `;
}

function renderCeoBlueprintModal() {
  if (!ceoBlueprintModal || (!ceoBlueprintError && !ceoBlueprintPreview)) return "";
  const blueprint = ceoBlueprintPreview;
  const title = ceoBlueprintError ? "CEO Blueprint" : blueprint?.title || "Mission Blueprint";
  return `
    <div class="modal-backdrop" data-close-blueprint>
      <article class="readme-modal blueprint-modal" role="dialog" aria-modal="true" aria-label="CEO Blueprint">
        <div class="readme-modal-head">
          <div>
            <span class="badge ${blueprint?.priority === "high" ? "danger" : ceoBlueprintError ? "warn" : "ok"}">Blueprint</span>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(getBlueprintWorkerLabels(blueprint).join(" / ") || "CEO Mission Plan")}</p>
          </div>
          <button class="btn small" type="button" data-close-blueprint>Close</button>
        </div>
        <div class="readme-modal-body">
          ${renderCeoBlueprintPreview()}
        </div>
      </article>
    </div>
  `;
}

function renderCeoBlueprintPreview() {
  if (ceoBlueprintError) {
    return `<div class="ceo-blueprint-preview error"><strong>CEO 棰勫垽澶辫触</strong><p>${escapeHtml(ceoBlueprintError)}</p></div>`;
  }
  const blueprint = ceoBlueprintPreview;
  if (!blueprint) return "";
  const missionPlan = getBlueprintMissionPlan(blueprint);
  if (missionPlan) return renderMissionPlanPreview(missionPlan, blueprint);
  const routing = blueprint.routing || {};
  const workers = getBlueprintWorkerLabels(blueprint);
  const deliverables = getBlueprintDeliverableLabels(blueprint);
  return `
    <div class="ceo-blueprint-preview">
      <div class="ceo-blueprint-head">
        <span class="badge ${blueprint.priority === "high" ? "danger" : "ok"}">${escapeHtml(blueprint.priority || "normal")}</span>
        <strong>${escapeHtml(blueprint.title || "Mission Blueprint")}</strong>
        <span>${escapeHtml(workers.join(" / ") || "CEO only")}</span>
      </div>
      <div class="ceo-blueprint-grid">
        <span><b>褰撳墠闇€姹?/b>${escapeHtml(blueprint.requestKind || "unknown")}</span>
        <span><b>涓婁笅鏂囧垽鏂?/b>${escapeHtml(routing.useCurrentMission ? "娌跨敤褰撳墠 Mission" : "鍒涘缓鏂?Mission")}</span>
        <span><b>鐩爣 Mission</b>${escapeHtml(routing.targetMissionTitle || "鏂?Mission")}</span>
        <span><b>Workers</b>${escapeHtml(workers.join(" / ") || "CEO only")}</span>
      </div>
      <p>${escapeHtml(routing.reason || blueprint.reason || "")}</p>
      ${deliverables.length ? `
        <div class="mission-plan-deliverables">
          <strong>Deliverables</strong>
          ${deliverables.slice(0, 4).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
        </div>
      ` : ""}
      <div class="ceo-blueprint-orders">
        ${(blueprint.workOrders || []).map((order) => `
          <span>
            <b>${escapeHtml(order.role || order.agent || order.stageKey)}</b>
            ${escapeHtml(truncateText(order.goal || order.expectedOutput || "", 86))}
          </span>
        `).join("")}
      </div>
      ${(blueprint.acceptanceCriteria || []).length ? `
        <div class="ceo-blueprint-criteria">
          ${(blueprint.acceptanceCriteria || []).slice(0, 4).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

function renderMissionPlanPreview(plan = {}, blueprint = {}) {
  plan = plan || {};
  const verification = plan.verification || {};
  const issues = Array.isArray(verification.issues) ? verification.issues : [];
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
  const deliverables = Array.isArray(plan?.deliverables) ? plan.deliverables : [];
  return `
    <div class="ceo-blueprint-preview mission-plan-preview">
      <div class="ceo-blueprint-head">
        <span class="badge ${plan.priority === "high" ? "danger" : verification.status === "blocked" ? "warn" : "ok"}">${escapeHtml(verification.status || plan.priority || "ready")}</span>
        <strong>${escapeHtml(plan.missionTitle || blueprint.title || "Mission Plan")}</strong>
        <span>${escapeHtml(plan.missionType || "mission_plan")}</span>
      </div>
      <p class="mission-plan-understanding">${escapeHtml(plan.understanding || "")}</p>
      ${plan.ceoReply ? `<div class="ceo-reply-card inline"><span class="badge ok">CEO Reply</span><p>${escapeHtml(plan.ceoReply)}</p></div>` : ""}
      <div class="mission-plan-grid">
        <span><b>Context</b>${escapeHtml(plan.relationToPrevious || "-")}</span>
        <span><b>New Mission</b>${escapeHtml(plan.shouldCreateNewMission ? "yes" : "reuse current")}</span>
        <span><b>Need Input</b>${escapeHtml(plan.requiresUserInput ? "yes" : "no")}</span>
        <span><b>Workers</b>${escapeHtml(tasks.map((task) => task.worker || task.stageKey).join(" / ") || "CEO only")}</span>
      </div>
      ${deliverables.length ? `
        <div class="mission-plan-deliverables">
          <strong>Deliverables</strong>
          ${deliverables.map((item) => `
            <span>
              <b>${escapeHtml(item.type || "deliverable")}</b>
              ${escapeHtml(item.ownerVisibleResult || item.title || "")}
            </span>
          `).join("")}
        </div>
      ` : ""}
      ${tasks.length ? `
        <div class="ceo-blueprint-orders">
          ${tasks.map((task) => `
            <span>
              <b>${escapeHtml(task.worker || task.stageKey)}</b>
              ${escapeHtml(truncateText(task.goal || task.expectedOutput || "", 86))}
            </span>
          `).join("")}
        </div>
      ` : ""}
      ${issues.length ? `
        <div class="mission-plan-issues">
          ${issues.map((issue) => `<span class="badge ${issue.severity === "blocking" ? "warn" : "muted"}">${escapeHtml(issue.message || issue.code)}</span>`).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

function profileSectionForBlockers(blockers = []) {
  const text = blockers.join(" ").toLowerCase();
  if (/email|smtp|imap|mail|recipient|authorization/.test(text)) return "email";
  if (/douyin|data source|datasource|csv|excel|table|webhook|import/.test(text)) return "datasources";
  if (/server|ssh|host|domain|deploy/.test(text)) return "deployment";
  if (/watermark|signature|pdf|document|stamp/.test(text)) return "documents";
  return "overview";
}

function renderCeoBrainPanel(mission = {}) {
  const plan = getMissionPlan(mission);
  const latestFollowUp = getLatestFollowUp(mission);
  const activeRequest = getActiveMissionRequest(mission);
  const tasks = getMissionPlanTasks(mission);
  const deliverables = getMissionPlanDeliverables(mission);
  const issues = getMissionPlanIssues(mission);
  const blockers = getMissionPlanBlockers(mission);
  const verificationStatus = plan?.verification?.status || (blockers.length ? "blocked" : "ready");
  const reply = plan?.ceoReply || mission.ceoReply || mission.ceoDispatch?.ceoReply || "";
  const targetProfileSection = profileSectionForBlockers(blockers);
  const ownerVisibleDeliverables = deliverables.length ? deliverables : mission.outputs?.map((item, index) => ({
    type: "output",
    title: `Output ${index + 1}`,
    ownerVisibleResult: item,
  })) || [];
  return `
    <section class="ceo-brain-panel">
      <div class="ceo-brain-head">
        <div>
          <span class="badge ${verificationStatus === "blocked" ? "warn" : plan?.priority === "high" ? "danger" : "ok"}">${escapeHtml(verificationStatus)}</span>
          <span class="badge">${escapeHtml(plan?.missionType || "mission")}</span>
        </div>
        <strong>${escapeHtml(plan?.missionTitle || mission.title || "CEO Mission")}</strong>
        <small>${escapeHtml(latestFollowUp ? "褰撳墠璺熻繘闇€姹?" : "褰撳墠 Mission")}</small>
      </div>
      <div class="ceo-brain-request">
        <span>${escapeHtml(getActiveMissionLabel(mission))}</span>
        <p>${escapeHtml(activeRequest)}</p>
      </div>
      ${
        reply
          ? `<div class="ceo-brain-reply"><b>CEO 鍥炲</b><p>${escapeHtml(reply)}</p></div>`
          : ""
      }
      ${
        plan?.understanding
          ? `<div class="ceo-brain-understanding"><b>CEO 鐞嗚В</b><p>${escapeHtml(plan.understanding)}</p></div>`
          : ""
      }
      ${
        blockers.length
          ? `<div class="ceo-brain-blockers">
              <div>
                <b>闇€瑕佽ˉ鍏呭悗鎵嶈兘鐪熷疄鎵ц</b>
                <p>${blockers.map(escapeHtml).join(" / ")}</p>
              </div>
              <button class="btn small primary" type="button" data-open-profile-section="${escapeHtml(targetProfileSection)}">鍘昏ˉ閰嶇疆</button>
            </div>`
          : ""
      }
      <div class="ceo-brain-grid">
        <div>
          <b>浜や粯缁撴灉</b>
          ${
            ownerVisibleDeliverables.length
              ? ownerVisibleDeliverables.slice(0, 5).map((item) => `
                  <span>
                    <strong>${escapeHtml(item.type || item.title || "deliverable")}</strong>
                    ${escapeHtml(item.ownerVisibleResult || item.title || "")}
                    ${item.channel ? `<small>${escapeHtml(item.channel)}</small>` : ""}
                  </span>
                `).join("")
              : "<em>CEO 鍙渶瑕佸洖澶嶆垨绛夊緟琛ュ厖淇℃伅鏃讹紝杩欓噷涓嶄細寮鸿鐢熸垚灏忕▼搴忔垨 PDF銆?/em>"
          }
        </div>
        <div>
          <b>鍛樺伐鍒嗗伐</b>
          ${
            tasks.length
              ? tasks.map((task) => `
                  <span>
                    <strong>${escapeHtml(task.worker || task.stageKey || "Worker")}</strong>
                    ${escapeHtml(truncateText(task.goal || task.expectedOutput || "", 94))}
                  </span>
                `).join("")
              : "<em>鏈鐢?CEO 鐩存帴鍥炲锛屼笉闇€瑕佹淳鍙?Worker銆?/em>"
          }
        </div>
      </div>
      ${
        issues.length
          ? `<div class="mission-plan-issues">${issues.map((issue) => `<span class="badge ${issue.severity === "blocking" ? "warn" : "muted"}">${escapeHtml(issue.message || issue.code)}</span>`).join("")}</div>`
          : ""
      }
    </section>
  `;
}

function renderMissionSummary(mission) {
  const latestFollowUp = getLatestFollowUp(mission);
  const activeRequest = getActiveMissionRequest(mission);
  const activeWorkers = latestFollowUp ? formatStageNames(getLatestFollowUpStageKeys(mission)) : "";
  return `
    <section class="mission-summary-panel">
      <div class="mission-summary-main">
        <div class="blueprint-head">
          <div>
            <span class="badge ${mission.priority === "high" ? "danger" : "ok"}">${escapeHtml(mission.priority)}</span>
            <span class="badge">${escapeHtml(mission.domain)}</span>
          </div>
          <span class="row-meta">${formatTime(mission.createdAt)}</span>
        </div>
        <h3>${escapeHtml(latestFollowUp ? `璺熻繘${truncateText(activeRequest, 42)}` : mission.title)}</h3>
        <p>${escapeHtml(latestFollowUp ? `鍘?Mission锛?{mission.title}` : mission.goal)}</p>
        <div class="mission-current-request ${latestFollowUp ? "active" : ""}">
          <span>${escapeHtml(getActiveMissionLabel(mission))}</span>
          <strong>${escapeHtml(activeRequest)}</strong>
          ${
            latestFollowUp
              ? `<small>鍙備笌鍛樺伐 ${escapeHtml(activeWorkers || "CEO only")} 路 ${escapeHtml(latestFollowUp.reason || "鎸夋湰杞渶姹傛洿鏂颁氦浠樹骇鐗?")}</small>`
              : `<small>绗竴娆″垱寤?mission 鏃剁殑 Founder Command</small>`
          }
        </div>
      </div>
      <div class="mission-summary-side">
        <div>
          <strong>Inputs</strong>
          <p>${mission.inputs.slice(0, 4).map(escapeHtml).join(" / ")}</p>
        </div>
        <div>
          <strong>Outputs</strong>
          <p>${mission.outputs.slice(0, 4).map(escapeHtml).join(" / ")}</p>
        </div>
        ${renderCeoWorkOrders(mission)}
      </div>
    </section>
  `;
}

function renderCeoReplyCard(mission = {}) {
  const reply = mission.ceoReply || mission.ceoDispatch?.ceoReply || "";
  if (!reply) return "";
  return `
    <div class="ceo-reply-card">
      <span class="badge ok">CEO 鍥炲</span>
      <p>${escapeHtml(reply)}</p>
      ${isWatchMissionUi(mission) ? `<button class="btn small primary" type="button" data-tab-jump="watch">鏌ョ湅鐩戞帶浠诲姟</button>` : ""}
    </div>
  `;
}

function renderMissionPlanCard(mission = {}) {
  const plan = getMissionPlan(mission);
  if (!plan) return "";
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
  const deliverables = Array.isArray(plan?.deliverables) ? plan.deliverables : [];
  const issues = Array.isArray(plan.verification?.issues) ? plan.verification.issues : [];
  return `
    <div class="mission-plan-card">
      <div class="mission-plan-card-head">
        <span class="badge ${plan.verification?.status === "blocked" ? "warn" : "ok"}">Mission Plan</span>
        <strong>${escapeHtml(plan.missionType || "mission_plan")}</strong>
      </div>
      <p>${escapeHtml(plan.understanding || "")}</p>
      ${deliverables.length ? `
        <div class="mission-plan-list">
          <b>Deliverables</b>
          ${deliverables.slice(0, 4).map((item) => `<span>${escapeHtml(item.type)} 路 ${escapeHtml(item.ownerVisibleResult || item.title || "")}</span>`).join("")}
        </div>
      ` : ""}
      ${tasks.length ? `
        <div class="mission-plan-list">
          <b>Worker Tasks</b>
          ${tasks.slice(0, 4).map((task) => `<span>${escapeHtml(task.worker || task.stageKey)} 路 ${escapeHtml(truncateText(task.goal || "", 72))}</span>`).join("")}
        </div>
      ` : ""}
      ${issues.length ? `
        <div class="mission-plan-issues">
          ${issues.map((issue) => `<span class="badge ${issue.severity === "blocking" ? "warn" : "muted"}">${escapeHtml(issue.message || issue.code)}</span>`).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

function renderCeoWorkOrders(mission) {
  const plan = getMissionPlan(mission);
  const orders = Array.isArray(plan?.tasks) ? plan.tasks : [];
  if (!orders.length) return "";
  return `
    <div class="ceo-work-orders" data-scroll-key="ceo:work-orders">
      <strong>CEO Work Orders</strong>
      ${orders.map((order) => `
        <span>
          <b>${escapeHtml(order.worker || order.role || order.agent || order.stageKey)}</b>
          ${escapeHtml(truncateText(order.goal || order.expectedOutput || "", 58))}
        </span>
      `).join("")}
    </div>
  `;
}

function renderWorkflowCanvas(mission) {
  const workers = mission.workers || [];
  return `
    <section class="workflow-canvas">
      <div class="workflow-canvas-head">
        <div>
          <h3>Agent Workflow</h3>
          <p>CEO 鎷嗕换鍔★紝Worker 渚濇鐢熸垚璁捐銆佸疄鐜般€侀獙鏀跺拰鍙嶉鍥炴祦</p>
        </div>
        <span class="badge">${workers.length} workers</span>
      </div>
      <div class="agent-flow">
        <div class="agent-node ceo-node">
          <div class="agent-mark">EO</div>
          <strong>CEO Agent</strong>
          <p>鏁寸悊 Founder Command锛岀敓鎴?Mission Blueprint銆?/p>
        </div>
        ${workers.map((worker) => renderWorkerNode(worker, mission)).join("")}
        <div class="agent-node return-node">
          <div class="agent-mark"></div>
          <strong>Back To CEO</strong>
          <p>Craft 鎶?bug銆侀渶姹傚拰浜哄伐娌夋穩鍥炴祦鎴愭柊 Mission銆?/p>
        </div>
      </div>
    </section>
  `;
}

function renderAgentCanvasMode(mission) {
  const workers = mission.workers || [];
  const workerSlots = [
    { key: "design", role: "Design Agent", label: "Design", name: "Jobs", image: "design.png", x: 18, y: 72, path: "M50 24 C42 36 30 49 18 70" },
    { key: "code", role: "Code Agent", label: "Code", name: "Linus", image: "code.png", x: 39, y: 76, path: "M50 24 C47 40 43 55 39 72" },
    { key: "qa", role: "QA Agent", label: "QA", name: "Turing", image: "qa.png", x: 61, y: 76, path: "M50 24 C53 40 57 55 61 72" },
    { key: "cs", role: "CS Agent", label: "Craft", name: "Craft", image: "cs.png", x: 82, y: 72, path: "M50 24 C58 36 70 49 82 70" },
  ];
  const workerMap = new Map(workers.map((worker) => [getStageForRole(worker.role)?.key, worker]));
  const workerStatuses = workerSlots.map((slot) => {
    const worker = workerMap.get(slot.key);
    return worker ? getVisualStatus(worker, mission) : "waiting";
  });
  const ceoStatus = workerStatuses.some((status) => status === "running" || status === "queued") ? "running" : "done";
  const lines = workerSlots.map((slot) => {
    const worker = workerMap.get(slot.key);
    const status = worker ? getVisualStatus(worker, mission) : "waiting";
    const elapsed = status === "running" ? getRunningElapsed(mission.id, slot.key) : "";
    return `
      <path class="agent-canvas-line ${escapeHtml(status)}" d="${slot.path}" pathLength="100"></path>
      <circle class="agent-canvas-pulse ${escapeHtml(status)}" r="1.4">
        <animateMotion dur="${status === "running" ? "1.4s" : "2.6s"}" repeatCount="indefinite" path="${slot.path}" />
      </circle>
      ${elapsed ? `<text class="agent-canvas-time" x="${slot.x}" y="${slot.y - 17}">${escapeHtml(elapsed)}</text>` : ""}
    `;
  }).join("");
  return `
    <section class="agent-canvas-shell" aria-label="CEO Agent canvas mode">
      <div class="canvas-meta-strip">
        <span class="badge ${mission.priority === "high" ? "danger" : "ok"}">${escapeHtml(mission.priority)}</span>
        <strong>${escapeHtml(mission.title)}</strong>
        <span>${escapeHtml(formatStageNames(getLatestFollowUpStageKeys(mission).length ? getLatestFollowUpStageKeys(mission) : workers.map((worker) => getStageForRole(worker.role)?.key).filter(Boolean)))}</span>
      </div>
      <div class="canvas-command-note">
        <span>${escapeHtml(getActiveMissionLabel(mission))}</span>
        <strong>${escapeHtml(truncateText(getActiveMissionRequest(mission), 110))}</strong>
      </div>
      <section class="agent-stage-canvas" aria-label="Agent animation canvas">
        <svg class="agent-canvas-wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <filter id="wireGlow">
              <feGaussianBlur stdDeviation="1.2" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          ${lines}
        </svg>
        <div class="agent-avatar agent-avatar-ceo ${escapeHtml(ceoStatus)}">
          <span class="agent-avatar-sprite ceo" role="img" aria-label="CEO Agent"></span>
          <strong>CEO Agent</strong>
          <span>Mission Blueprint</span>
        </div>
        ${renderCanvasDeliveryDock(mission)}
        ${workerSlots.map((slot) => {
          const worker = workerMap.get(slot.key);
          const status = worker ? getVisualStatus(worker, mission) : "waiting";
          return `
            <div class="agent-avatar worker-avatar ${escapeHtml(slot.key)} ${escapeHtml(status)}">
              <span class="agent-avatar-sprite ${escapeHtml(slot.key)}" role="img" aria-label="${escapeHtml(slot.role)}"></span>
              <strong>${escapeHtml(slot.label)} Agent</strong>
              <span>${escapeHtml(worker?.toolHint || slot.name)}</span>
              <em>${escapeHtml(status)}</em>
            </div>
          `;
        }).join("")}
      </section>
    </section>
  `;
}

function renderCanvasDeliveryDock(mission) {
  const plan = getMissionPlan(mission);
  if (plan) {
    const deliverable = getPrimaryMissionDeliverable(mission) || {
      type: "owner_reply",
      title: "CEO Result",
      ownerVisibleResult: plan.ceoReply || plan.understanding || "",
    };
    const handler = getDeliverableUiHandler(deliverable);
    const action = deliverableActionForMission(mission, deliverable);
    const dockReady = action.status === "ready";
    return `
      <div class="canvas-delivery-dock ${dockReady ? "ready" : "waiting"}">
        <strong>${escapeHtml(handler.title || "CEO Result")}</strong>
        ${
          action.href
            ? `<a class="btn small primary" href="${escapeHtml(action.href)}" target="_blank" rel="noreferrer">${escapeHtml(action.primaryLabel)}</a>`
            : action.action
              ? `<button class="btn small primary" type="button" ${action.action}>${escapeHtml(action.primaryLabel)}</button>`
              : `<button class="btn small primary" type="button" disabled>${escapeHtml(action.disabledLabel)}</button>`
        }
        ${action.secondary}
      </div>
    `;
  }
  return renderLegacyCanvasDeliveryDock(mission);
}

function renderLegacyCanvasDeliveryDock(mission) {
  if (isWatchMissionUi(mission)) {
    const watch = getLinkedWatchMission(mission);
    return `
      <div class="canvas-delivery-dock ready">
        <strong>鐩戞帶浠诲姟</strong>
        <button class="btn small primary" type="button" data-tab-jump="watch">鏌ョ湅浠诲姟</button>
        ${watch ? `<button class="btn small" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy ? "disabled" : ""}>绔嬪嵆鎵弿</button>` : ""}
      </div>
    `;
  }
  if (isDocumentDeliveryMissionUi(mission)) {
    const document = mission.codeArtifact?.document || {};
    const emailDelivery = mission.csArtifact?.emailDelivery || {};
    const pdfHref = missionOutputFileUrl(mission.id, document.pdfFileName || document.pdfPath || emailDelivery.attachment, document.pdfUrl || emailDelivery.attachmentUrl);
    const markdownHref = missionOutputFileUrl(mission.id, document.markdownFileName || document.markdownPath, document.markdownUrl);
    const manifestHref = missionOutputFileUrl(mission.id, document.manifestFileName || document.manifestPath, document.manifestUrl);
    const primaryFormat = chooseDocumentPrimaryFormatUi(mission, document, { markdownHref, pdfHref });
    const primaryHref = primaryFormat === "markdown" ? markdownHref : pdfHref || markdownHref;
    const primaryLabel = primaryFormat === "markdown" ? "鎵撳紑 Markdown" : "鎵撳紑 PDF";
    const markdownAction = `data-document-markdown-mission="${escapeHtml(mission.id)}" data-document-markdown-path="${escapeHtml(markdownHref)}"`;
    const requiredStages = getDeliveryRequiredStages(mission);
    const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
    const allRequiredDone = requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done");
    const ready = Boolean(primaryHref) && allRequiredDone && !isUpdating;
    return `
      <div class="canvas-delivery-dock ${ready ? "ready" : "waiting"}">
        <strong>浜や粯浜х墿</strong>
        ${
          ready
            ? (primaryFormat === "markdown"
                ? `<button class="btn small primary" type="button" ${markdownAction}>${escapeHtml(primaryLabel)}</button>`
                : `<a class="btn small primary" href="${escapeHtml(primaryHref)}" target="_blank" rel="noreferrer">${escapeHtml(primaryLabel)}</a>`)
            : `<button class="btn small primary" type="button" disabled>${primaryHref ? "绛夊緟楠屾敹" : "绛夊緟鏂囨。"}</button>`
        }
        ${ready && markdownHref && pdfHref ? `<a class="btn small" href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">PDF 棰勮</a>` : ""}
        ${ready && manifestHref ? `<button class="btn small" type="button" data-manifest-mission="${escapeHtml(mission.id)}" data-manifest-path="${escapeHtml(manifestHref)}">浜や粯娓呭崟</button>` : ""}
      </div>
    `;
  }
  const deliverableKind = getMissionDeliverableKindUi(mission);
  if (deliverableKind !== "app") {
    const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
    return `
      <div class="canvas-delivery-dock ${isUpdating ? "waiting" : "ready"}">
        <strong>CEO Result</strong>
        <button class="btn small primary" type="button" disabled>${escapeHtml(isUpdating ? "Worker running" : "Waiting")}</button>
      </div>
    `;
  }
  const delivery = mission.delivery || {};
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const ready = isAppDeliveryReady(mission, delivery);
  return `
    <div class="canvas-delivery-dock ${ready ? "ready" : "waiting"}">
      <strong>浜や粯浜х墿</strong>
      ${
        ready
          ? `<a class="btn small primary" href="${escapeHtml(delivery.appUrl)}" target="_blank" rel="noreferrer">鍚姩搴旂敤</a>`
          : `<button class="btn small primary" type="button" disabled>${delivery.artifactHasApp ? "绛夊緟楠屾敹" : "绛夊緟鐢熸垚"}</button>`
      }
      ${ready ? `<button class="btn small" type="button" data-readme-mission="${escapeHtml(mission.id)}">README</button>` : ""}
    </div>
  `;
}

function renderWorkerNode(worker, mission) {
  const action = renderWorkerAction(worker, mission);
  const status = getVisualStatus(worker, mission);
  const stage = getStageForRole(worker.role);
  const elapsed = stage ? getRunningElapsed(mission?.id, stage.key) : "";
  return `
    <div class="agent-node worker-node ${status}">
      <div class="worker-node-top">
        <div class="agent-mark">${escapeHtml(worker.agent.slice(0, 2).toUpperCase())}</div>
        ${renderStatusBadge(status, elapsed)}
      </div>
      ${status === "running" && elapsed ? `<div class="worker-run-timer">宸茶繍琛?"${escapeHtml(elapsed)}</div>` : ""}
      <strong>${escapeHtml(worker.role)}</strong>
      <small>${escapeHtml(worker.toolHint)}</small>
      <p>${escapeHtml(worker.taskGoal)}</p>
      ${action}
    </div>
  `;
}

function renderWorkerAction(worker, mission = null) {
  const stage = getStageForRole(worker.role);
  if (mission && stage && !canRunStageFromMissionPlan(mission, stage.key)) return "";
  if (worker.role === "Design Agent") {
    return `<button class="btn small primary worker-action" type="button" data-run-design-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚鍘熷瀷</button>`;
  }
  if (worker.role === "Code Agent") {
    return `<button class="btn small primary worker-action" type="button" data-run-code-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚瀹炵幇</button>`;
  }
  if (worker.role === "QA Agent") {
    return `<button class="btn small primary worker-action" type="button" data-run-qa-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚楠屾敹</button>`;
  }
  if (worker.role === "CS Agent") {
    return `<button class="btn small primary worker-action" type="button" data-run-cs-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚鍙嶉</button>`;
  }
  return "";
}

function renderMissionPlanDeliveryOverview(mission = {}) {
  const plan = getMissionPlan(mission);
  const deliverables = getMissionPlanDeliverables(mission);
  if (!plan && !deliverables.length) return "";
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
  const issues = Array.isArray(plan?.verification?.issues) ? plan.verification.issues : [];
  return `
    <article class="mission-deliverable-overview">
      <div class="artifact-card-head">
        <div>
          <span class="badge ${plan?.verification?.status === "blocked" ? "warn" : "ok"}">Mission Plan</span>
          <h4>${escapeHtml(plan?.missionTitle || mission.title || "CEO Delivery Plan")}</h4>
        </div>
        <span class="artifact-count">${escapeHtml(plan?.missionType || "plan")}</span>
      </div>
      ${plan?.ceoReply ? `<p class="ceo-deliverable-reply">${escapeHtml(plan.ceoReply)}</p>` : ""}
      ${deliverables.length ? `
        <div class="mission-deliverable-list">
          ${deliverables.map((item) => `
            <span>
              <b>${escapeHtml(item.type || "deliverable")}</b>
              ${escapeHtml(item.ownerVisibleResult || item.title || "")}
              ${item.channel ? `<small>${escapeHtml(item.channel)}</small>` : ""}
            </span>
          `).join("")}
        </div>
      ` : ""}
      ${tasks.length ? `
        <div class="mission-task-list">
          ${tasks.map((task) => `
            <span>
              <b>${escapeHtml(task.worker || task.stageKey || "Worker")}</b>
              ${escapeHtml(truncateText(task.goal || task.expectedOutput || "", 96))}
            </span>
          `).join("")}
        </div>
      ` : ""}
      ${issues.length ? `
        <div class="mission-plan-issues">
          ${issues.map((issue) => `<span class="badge ${issue.severity === "blocking" ? "warn" : "muted"}">${escapeHtml(issue.message || issue.code)}</span>`).join("")}
        </div>
      ` : ""}
    </article>
  `;
}

function buildWatchDeliverableAction(mission = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const watch = getLinkedWatchMission(mission);
  return {
    status: watch ? "ready" : isUpdating ? "updating" : "planned",
    href: "",
    primaryLabel: "鏌ョ湅鐩戞帶浠诲姟",
    disabledLabel: isUpdating ? "姝ｅ湪閰嶇疆" : "绛夊緟閰嶇疆",
    action: watch ? `data-tab-jump="watch"` : "",
    secondary: watch ? `<button class="btn small" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy ? "disabled" : ""}>绔嬪嵆鎵弿</button>` : "",
  };
}

function requestedDocumentFormatForDeliverableUi(deliverable = {}) {
  const text = [
    deliverable.type,
    deliverable.title,
    deliverable.outputFormat,
    deliverable.ownerVisibleResult,
  ].filter(Boolean).join(" ").toLowerCase();
  if (/(^|[^a-z])pdf([^a-z]|$)|\.pdf/.test(text)) return "pdf";
  if (/(^|[^a-z])md([^a-z]|$)|markdown|\.md/.test(text)) return "markdown";
  return "";
}

function buildDocumentDeliverableAction(mission = {}, deliverable = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const document = mission.codeArtifact?.document || {};
  const emailDelivery = mission.csArtifact?.emailDelivery || {};
  const pdfHref = missionOutputFileUrl(mission.id, document.pdfFileName || document.pdfPath || emailDelivery.attachment, document.pdfUrl || emailDelivery.attachmentUrl);
  const markdownHref = missionOutputFileUrl(mission.id, document.markdownFileName || document.markdownPath, document.markdownUrl);
  const manifestHref = missionOutputFileUrl(mission.id, document.manifestFileName || document.manifestPath, document.manifestUrl);
  const requestedFormat = requestedDocumentFormatForDeliverableUi(deliverable);
  const primaryFormat = requestedFormat || chooseDocumentPrimaryFormatUi(mission, document, { markdownHref, pdfHref });
  const primaryHref = primaryFormat === "markdown"
    ? markdownHref
    : primaryFormat === "pdf"
      ? pdfHref
      : pdfHref || markdownHref;
  const primaryLabel = primaryFormat === "markdown" ? "打开 Markdown" : "打开 PDF";
  const requiredStages = getDeliveryRequiredStages(mission);
  const allRequiredDone = requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done");
  const ready = Boolean(primaryHref) && allRequiredDone && !isUpdating;
  const secondaryActions = [
    ready && !requestedFormat && markdownHref && pdfHref ? `<a class="btn small" href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">PDF 预览</a>` : "",
    ready && manifestHref ? `<button class="btn small" type="button" data-manifest-mission="${escapeHtml(mission.id)}" data-manifest-path="${escapeHtml(manifestHref)}">交付清单</button>` : "",
  ].filter(Boolean).join("");
  return {
    status: emailDelivery.status === "blocked" || emailDelivery.status === "failed" ? "blocked" : ready ? "ready" : isUpdating ? "updating" : "planned",
    href: ready && primaryFormat !== "markdown" ? primaryHref : "",
    primaryLabel,
    disabledLabel: isUpdating ? "正在生成" : primaryHref ? "等待验收" : "等待生成",
    action: ready && primaryFormat === "markdown" ? `data-document-markdown-mission="${escapeHtml(mission.id)}" data-document-markdown-path="${escapeHtml(markdownHref)}"` : "",
    secondary: secondaryActions,
  };
}

function buildAppDeliverableAction(mission = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const delivery = mission.delivery || {};
  const ready = isAppDeliveryReady(mission, delivery);
  return {
    status: ready ? "ready" : isUpdating ? "updating" : delivery.status === "needs_backend" ? "blocked" : "planned",
    href: ready ? delivery.appUrl : "",
    primaryLabel: delivery.previewKind === "local_process" ? "打开本地预览" : "打开应用",
    disabledLabel: isUpdating ? "正在更新" : delivery.artifactHasApp ? "等待验收" : "等待生成",
    action: "",
    secondary: ready ? `<button class="btn small" type="button" data-readme-mission="${escapeHtml(mission.id)}">README</button>` : "",
  };
}

function buildVideoDeliverableAction(mission = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const delivery = mission.delivery || {};
  const video = mission.codeArtifact?.video || {};
  const fileName = delivery.videoFileName || video.fileName || fileNameFromPath(delivery.videoPath || video.outputLocation || "");
  const href = delivery.videoUrl || video.url || missionOutputFileUrl(mission.id, fileName || delivery.videoPath || video.outputLocation);
  const ready = isVideoDeliveryReady(mission, delivery);
  return {
    status: ready ? "ready" : isUpdating ? "updating" : "planned",
    href: "",
    modalHref: ready ? href : "",
    primaryLabel: "鎵撳紑瑙嗛",
    disabledLabel: isUpdating ? "姝ｅ湪鐢熸垚" : "绛夊緟鐢熸垚",
    action: ready ? `data-open-video-mission="${escapeHtml(mission.id)}"` : "",
    secondary: ready && fileName ? `<span class="badge muted">${escapeHtml(fileName)}</span>` : "",
  };
}

function isGraphicDeliveryReady(mission = {}, delivery = {}) {
  const graphic = mission.codeArtifact?.graphic || {};
  const imageFileName = delivery.graphicImageFileName || graphic.artifactFileName || delivery.graphicSvgFileName || graphic.svgFileName || delivery.graphicPngFileName || graphic.pngFileName || fileNameFromPath(delivery.graphicImagePath || graphic.artifactPath || delivery.graphicSvgPath || graphic.svgPath || delivery.graphicPngPath || graphic.pngPath || "");
  const imageHref = delivery.graphicImageUrl || graphic.artifactUrl || delivery.graphicSvgUrl || graphic.svgUrl || delivery.graphicPngUrl || graphic.pngUrl || missionOutputFileUrl(mission.id, imageFileName || delivery.graphicImagePath || graphic.artifactPath || delivery.graphicSvgPath || graphic.svgPath || delivery.graphicPngPath || graphic.pngPath);
  const requiredStages = getGraphicDeliveryRequiredStages(mission);
  const allRequiredDone = requiredStages.length
    ? requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done")
    : Boolean(mission.qaArtifact);
  return Boolean(imageHref)
    && Boolean(delivery.artifactHasGraphic || delivery.hasGraphic || graphic.artifactFileName || graphic.artifactPath || graphic.svgFileName || graphic.svgPath || graphic.pngFileName || graphic.pngPath)
    && allRequiredDone
    && isQaArtifactPassedForDelivery(mission);
}

function buildGraphicDeliverableAction(mission = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const delivery = mission.delivery || {};
  const graphic = mission.codeArtifact?.graphic || {};
  const imageFileName = delivery.graphicImageFileName || graphic.artifactFileName || fileNameFromPath(delivery.graphicImagePath || graphic.artifactPath || "");
  const svgFileName = delivery.graphicSvgFileName || graphic.svgFileName || fileNameFromPath(delivery.graphicSvgPath || graphic.svgPath || "");
  const pngFileName = delivery.graphicPngFileName || graphic.pngFileName || fileNameFromPath(delivery.graphicPngPath || graphic.pngPath || "");
  const manifestFileName = delivery.graphicManifestFileName || graphic.manifestFileName || fileNameFromPath(delivery.graphicManifestPath || graphic.manifestPath || "");
  const imageHref = delivery.graphicImageUrl || graphic.artifactUrl || missionOutputFileUrl(mission.id, imageFileName || delivery.graphicImagePath || graphic.artifactPath);
  const svgHref = delivery.graphicSvgUrl || graphic.svgUrl || missionOutputFileUrl(mission.id, svgFileName || delivery.graphicSvgPath || graphic.svgPath);
  const pngHref = delivery.graphicPngUrl || graphic.pngUrl || missionOutputFileUrl(mission.id, pngFileName || delivery.graphicPngPath || graphic.pngPath);
  const manifestHref = delivery.graphicManifestUrl || graphic.manifestUrl || missionOutputFileUrl(mission.id, manifestFileName || delivery.graphicManifestPath || graphic.manifestPath);
  const ready = isGraphicDeliveryReady(mission, delivery) && !isUpdating;
  const primaryHref = imageHref || svgHref || pngHref;
  const primaryFormat = String(delivery.graphicPrimaryFormat || delivery.graphicFormat || graphic.format || fileNameFromPath(primaryHref).split(".").pop() || "image").toUpperCase();
  const secondaryActions = [
    ready && svgHref && svgHref !== primaryHref ? `<a class="btn small" href="${escapeHtml(svgHref)}" target="_blank" rel="noreferrer">SVG</a>` : "",
    ready && pngHref ? `<a class="btn small" href="${escapeHtml(pngHref)}" target="_blank" rel="noreferrer">PNG</a>` : "",
    ready && manifestHref ? `<button class="btn small" type="button" data-manifest-mission="${escapeHtml(mission.id)}" data-manifest-path="${escapeHtml(manifestHref)}">浜や粯娓呭崟</button>` : "",
  ].filter(Boolean).join("");
  return {
    status: ready ? "ready" : isUpdating ? "updating" : delivery.status === "blocked" ? "blocked" : "planned",
    href: ready ? primaryHref : "",
    primaryLabel: `Open ${primaryFormat}`,
    disabledLabel: isUpdating ? "generating" : primaryHref ? "waiting for QA" : "waiting for image",
    action: "",
    secondary: secondaryActions,
  };
}

function buildOwnerReplyDeliverableAction(mission = {}, deliverable = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  return {
    status: isUpdating ? "updating" : "ready",
    href: "",
    primaryLabel: "CEO 回复",
    disabledLabel: isUpdating ? "等待 CEO / Worker 更新" : (deliverable.ownerVisibleResult || getMissionPlan(mission)?.ceoReply ? "已显示" : "等待回复"),
    action: "",
    secondary: "",
  };
}

function buildGenericDeliverableAction(mission = {}, deliverable = {}) {
  if (mission.codeArtifact?.document && requestedDocumentFormatForDeliverableUi(deliverable)) {
    return buildDocumentDeliverableAction(mission, deliverable);
  }
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  return {
    status: isUpdating ? "updating" : deliverable.status || "planned",
    href: "",
    primaryLabel: "查看结果",
    disabledLabel: isUpdating ? "等待 CEO / Worker 更新" : "查看下方 Worker 产物",
    action: "",
    secondary: "",
  };
}

function deliverableActionForMission(mission = {}, deliverable = {}) {
  return getDeliverableUiHandler(deliverable).action(mission, deliverable);
}

function renderMissionDeliverableActionPanel(mission = {}) {
  const deliverables = getMissionPlanDeliverables(mission);
  if (!deliverables.length) return "";
  return `
    <article class="mission-deliverable-actions">
      <div class="artifact-card-head">
        <div>
          <span class="badge ok">Deliverables</span>
          <h4>鑰佹澘鍙缁撴灉</h4>
        </div>
        <span class="artifact-count">${deliverables.length}</span>
      </div>
      <div class="mission-deliverable-action-grid">
        ${deliverables.map((item) => {
          const action = deliverableActionForMission(mission, item);
          const statusClass = action.status === "ready" ? "ok" : action.status === "blocked" ? "warn" : "muted";
          return `
            <div class="mission-deliverable-action-card">
              <div>
                <span class="badge ${statusClass}">${escapeHtml(action.status)}</span>
                <strong>${escapeHtml(item.title || item.type || "deliverable")}</strong>
                <p>${escapeHtml(item.ownerVisibleResult || "")}</p>
                ${item.channel ? `<small>${escapeHtml(item.channel)}</small>` : ""}
              </div>
              <div class="delivery-launch-actions">
                ${
                  action.action
                    ? `<button class="btn small primary" type="button" ${action.action}>${escapeHtml(action.primaryLabel)}</button>`
                    : action.href
                      ? `<a class="btn small primary" href="${escapeHtml(action.href)}" target="_blank" rel="noreferrer">${escapeHtml(action.primaryLabel)}</a>`
                      : `<button class="btn small primary" type="button" disabled>${escapeHtml(action.disabledLabel)}</button>`
                }
                ${action.secondary}
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </article>
  `;
}

function isOwnerReplyDeliverable(deliverable = {}) {
  return missionPlanDeliverableFamilyFromTypeUi(deliverable.type) === "owner_reply";
}

function hasMissionPlanDeliverySurface(mission = {}) {
  const deliverables = getMissionPlanDeliverables(mission);
  if (!deliverables.length) return false;
  return deliverables.some((item) => !isOwnerReplyDeliverable(item)) || Boolean(getMissionPlan(mission)?.ceoReply);
}

function deliveryStatusClass(status = "") {
  const text = String(status || "").toLowerCase();
  if (/ready|done|completed|sent|configured|active|deployed|local_ready/.test(text)) return "ok";
  if (/failed|error|danger/.test(text)) return "danger";
  if (/blocked|missing|needs|waiting|planned|updating|running|reviewing/.test(text)) return "warn";
  return "muted";
}

function renderPlanDeliverableActionControl(mission = {}, deliverable = {}) {
  const action = deliverableActionForMission(mission, deliverable);
  if (action.action) {
    return `<button class="btn small primary" type="button" ${action.action}>${escapeHtml(action.primaryLabel)}</button>${action.secondary || ""}`;
  }
  if (action.href) {
    return `<a class="btn small primary" href="${escapeHtml(action.href)}" target="_blank" rel="noreferrer">${escapeHtml(action.primaryLabel)}</a>${action.secondary || ""}`;
  }
  return `<button class="btn small primary" type="button" disabled>${escapeHtml(action.disabledLabel || action.primaryLabel || "Waiting")}</button>${action.secondary || ""}`;
}

function renderMissionPlanDeliveryItem(mission = {}) {
  const plan = getMissionPlan(mission) || {};
  const deliverables = getMissionPlanDeliverables(mission);
  const visibleDeliverables = deliverables.length
    ? deliverables
    : [{ type: "owner_reply", title: "CEO Reply", ownerVisibleResult: plan.ceoReply || mission.ceoReply || "" }];
  const issues = Array.isArray(plan.verification?.issues) ? plan.verification.issues : [];
  const status = getMissionPlanStatus(mission) || "planned";
  const statusClass = deliveryStatusClass(status);
  const blockers = getMissionPlanBlockers(mission);
  const outputDir = mission.delivery?.outputDir
    || mission.codeArtifact?.document?.outputDir
    || mission.outputDir
    || "";
  return `
    <article class="delivery-row mission-plan-delivery-row">
      <div class="delivery-row-main">
        <div class="delivery-row-head">
          <span class="badge ${statusClass}">${escapeHtml(status)}</span>
          <span class="badge muted">${escapeHtml(plan.missionType || "mission_plan")}</span>
          <strong>${escapeHtml(plan.missionTitle || mission.title || "Mission Plan")}</strong>
        </div>
        <p>${escapeHtml(plan.ceoReply || plan.understanding || getActiveMissionRequest(mission) || mission.goal)}</p>
        <div class="delivery-link-grid mission-plan-delivery-grid">
          ${visibleDeliverables.map((deliverable) => {
            const handler = getDeliverableUiHandler(deliverable);
            const action = deliverableActionForMission(mission, deliverable);
            return `
              <div class="mission-plan-delivery-card">
                <div class="mission-plan-delivery-copy">
                  <small>${escapeHtml(handler.title || deliverable.type || "Deliverable")}</small>
                  <strong>${escapeHtml(deliverable.title || deliverable.type || "deliverable")}</strong>
                  <p>${escapeHtml(deliverable.ownerVisibleResult || deliverable.status || action.status || "")}</p>
                  ${deliverable.channel ? `<span class="mission-plan-delivery-channel">${escapeHtml(deliverable.channel)}</span>` : ""}
                </div>
                <div class="mission-plan-delivery-action">
                  ${renderPlanDeliverableActionControl(mission, deliverable)}
                </div>
              </div>
            `;
          }).join("")}
        </div>
        ${blockers.length ? `
          <div class="mission-plan-issues">
            ${blockers.slice(0, 6).map((item) => `<span class="badge warn">${escapeHtml(item)}</span>`).join("")}
          </div>
        ` : ""}
        ${issues.length ? `
          <div class="mission-plan-issues">
            ${issues.slice(0, 6).map((issue) => `<span class="badge ${issue.severity === "blocking" ? "warn" : "muted"}">${escapeHtml(issue.message || issue.code)}</span>`).join("")}
          </div>
        ` : ""}
        ${outputDir ? `<code>${escapeHtml(outputDir)}</code>` : ""}
      </div>
    </article>
  `;
}

function renderArtifactBoard(mission) {
  const planOverview = renderMissionPlanDeliveryOverview(mission);
  const deliverableActions = renderMissionDeliverableActionPanel(mission);
  const deliverableKind = getMissionDeliverableKindUi(mission);
  const plan = getMissionPlan(mission);
  const supplementalDelivery = plan
    ? renderMissionPlanSupplementalDelivery(mission, deliverableKind)
    : renderDeliveryLaunchPanel(mission);
  const visibleStages = plan && Array.isArray(plan.tasks)
    ? (deliverableKind === "app" ? getAppDeliveryRequiredStages(mission) : getDeliveryRequiredStages(mission))
    : ["design", "code", "qa", "cs"];
  const artifactCards = visibleStages.map((stage) => {
    if (stage === "design") return renderDesignArtifactCard(mission.designArtifact, getArtifactPhase(mission, "design"), mission, "design");
    if (stage === "code") return renderCodeArtifactCard(mission.codeArtifact, getArtifactPhase(mission, "code"), mission, "code");
    if (stage === "qa") return renderQaArtifactCard(mission.qaArtifact, getArtifactPhase(mission, "qa"), mission, "qa");
    if (stage === "cs") return renderCsArtifactCard(mission.csArtifact, getArtifactPhase(mission, "cs"), mission, "cs");
    return "";
  }).filter(Boolean).join("");
  return `
    <section class="artifact-board">
      <div class="artifact-board-head">
        <div>
          <h3>Delivery Artifacts</h3>
          <p>榛樿鍙睍绀轰氦浠樼姸鎬佸拰鍏抽敭鎸囨爣锛岄渶瑕佹椂鍐嶅睍寮€缁嗚妭</p>
        </div>
      </div>
      ${planOverview}
      ${deliverableActions}
      ${supplementalDelivery}
      ${artifactCards ? `<div class="artifact-grid">${artifactCards}</div>` : ""}
    </section>
  `;
}

function renderMissionPlanSupplementalDelivery(mission, deliverableKind) {
  const plan = getMissionPlan(mission);
  if (plan && Array.isArray(plan.deliverables)) {
    const deliverable = getPrimaryMissionDeliverable(mission);
    const handler = deliverable ? getDeliverableUiHandler(deliverable) : null;
    return handler?.supplemental ? handler.supplemental(mission, deliverable) : "";
  }
  if (deliverableKind === "watch") return renderWatchMissionArtifactBoard(mission);
  if (deliverableKind === "tool") return renderToolArtifactBoard(mission);
  return renderDeliveryLaunchPanel(mission);
}

function isDocumentDeliveryMissionUi(mission = {}) {
  const plan = getMissionPlan(mission);
  if (plan && Array.isArray(plan.deliverables)) {
    return getMissionPlanDeliverables(mission).some((item) => getDeliverableUiHandler(item).id === "document");
  }
  return Boolean(
    mission?.codeArtifact?.document ||
    mission?.csArtifact?.emailDelivery
  );
}

function getDeliveryRequiredStages(mission = {}) {
  const plan = getMissionPlan(mission);
  const planStages = stageKeysFromMissionPlan(plan);
  if (plan && Array.isArray(plan.tasks)) return [...new Set(planStages)];
  return [];
}

function getAppDeliveryRequiredStages(mission = {}) {
  const stages = new Set(getDeliveryRequiredStages(mission));
  if (
    getMissionDeliverableKindUi(mission) === "app" ||
    mission?.delivery?.hasApp ||
    mission?.delivery?.artifactHasApp
  ) {
    ["design", "code", "qa", "cs"].forEach((stage) => stages.add(stage));
  }
  return [...stages];
}

function isQaArtifactPassedForDelivery(mission = {}) {
  const validation = mission?.qaArtifact?.deliveryValidation || mission?.qaArtifact?.documentValidation || mission?.qaArtifact?.videoValidation || mission?.qaArtifact?.graphicValidation;
  if (validation?.passed === false) return false;
  return Boolean(mission?.qaArtifact);
}

function isVideoDeliveryFreshForLatestFollowUp(mission = {}) {
  const followUp = getLatestFollowUp(mission);
  if (!followUp || !isStageInLatestDispatch(mission, "code")) return true;
  const deliveryTime = Date.parse(mission?.delivery?.generatedAt || mission?.codeArtifact?.generatedAt || mission?.codeArtifact?.video?.generatedAt || "");
  const followUpTime = Date.parse(followUp.createdAt || "");
  if (!followUpTime) return true;
  return Boolean(deliveryTime && deliveryTime >= followUpTime);
}

function isVideoDeliveryReady(mission = {}, delivery = mission.delivery || {}) {
  const video = mission.codeArtifact?.video || {};
  const fileName = delivery.videoFileName || video.fileName || fileNameFromPath(delivery.videoPath || video.outputLocation || "");
  const href = delivery.videoUrl || video.url || missionOutputFileUrl(mission.id, fileName || delivery.videoPath || video.outputLocation);
  const requiredStages = getDeliveryRequiredStages(mission);
  const allRequiredDone = requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done");
  const qaRequired = requiredStages.includes("qa");
  const qaPassed = !qaRequired || isQaArtifactPassedForDelivery(mission);
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  return Boolean(href && (delivery.hasVideo || delivery.artifactHasVideo || video.outputLocation || delivery.videoPath))
    && allRequiredDone
    && qaPassed
    && isVideoDeliveryFreshForLatestFollowUp(mission)
    && !isUpdating;
}

function getGraphicDeliveryRequiredStages(mission = {}) {
  const stages = new Set(getDeliveryRequiredStages(mission).filter((stage) => ["design", "code", "qa"].includes(stage)));
  stages.add("code");
  stages.add("qa");
  return [...stages];
}

function isAppDeliveryReady(mission = {}, delivery = mission.delivery || {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const canonicalReady = delivery.status === "ready"
    && Boolean(delivery.hasApp && delivery.appUrl)
    && delivery.allAgentsDone !== false;
  return canonicalReady && !isUpdating;
}

function renderToolArtifactBoard(mission) {
  const artifact = mission.toolArtifact || {};
  const output = artifact.output || {};
  const missing = Array.isArray(artifact.missing) ? artifact.missing : output.missing || [];
  const recipients = Array.isArray(artifact.recipients) ? artifact.recipients : output.recipients || [];
  const status = artifact.status || mission.status || "planned";
  const statusClass = status === "ready" || status === "tool_ready" ? "ok" : status === "blocked" || status === "tool_blocked" ? "warn" : "muted";
  const plan = Array.isArray(output.plan) && output.plan.length ? output.plan : mission.acceptanceCriteria || [];
  return `
    <section class="artifact-board">
      <div class="artifact-board-head">
        <div>
          <h3>Tool Delivery</h3>
          <p>杩欑被浠诲姟鐢?CEO 鐩存帴娲惧彂缁欏搴斿憳宸ワ紝涓嶈蛋鏅€氬簲鐢ㄥ紑鍙戞祦姘寸嚎銆?/p>
        </div>
      </div>
      <article class="artifact-card tool-artifact-card">
        <div class="artifact-card-head">
          <div>
            <span class="badge ${statusClass}">${escapeHtml(status)}</span>
            <h4>${escapeHtml(artifact.title || mission.title || "宸ュ叿浜や粯浠诲姟")}</h4>
          </div>
          <span class="artifact-count">${escapeHtml(output.documentType || artifact.action || "tool")}</span>
        </div>
        <p>${escapeHtml(artifact.summary || mission.goal || "")}</p>
        <div class="artifact-mini-grid">
          <span>鏀朵欢浜猴細${recipients.length ? recipients.map(escapeHtml).join(" / ") : "寰呯‘璁?"}</span>
          <span>姘村嵃锛?{output.watermark ? escapeHtml(output.watermark) : "鏈厤缃?"}</span>
        </div>
        ${
          missing.length
            ? `
              <div class="deployment-missing">
                <strong>鎵ц鍓嶈繕缂鸿繖浜涢厤缃?/strong>
                <div>${missing.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
              </div>
            `
            : ""
        }
        <div class="blueprint-block">
          <strong>鎵ц璁″垝</strong>
          <ul>${plan.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
        <p class="muted">褰撳墠鍙敓鎴愬彲瀹℃煡鐨勫伐鍏蜂换鍔★紱鐪熸鍐?PDF銆佸姞姘村嵃銆佸彂閭欢鍓嶅簲璇ユ帴鍏ユ墽琛屽櫒骞朵繚鐣欑‘璁ゆ楠ゃ€?/p>
      </article>
    </section>
  `;
}

function renderDeliveryLaunchPanel(mission) {
  const deliverableKind = getMissionDeliverableKindUi(mission);
  if (deliverableKind === "watch" || deliverableKind === "owner_reply") return "";
  if (deliverableKind === "document") return renderDocumentDeliveryPanel(mission);
  if (deliverableKind !== "app") return "";
  const delivery = mission.delivery || {};
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const isReady = isAppDeliveryReady(mission, delivery);
  const hasGeneratedApp = Boolean(delivery.artifactHasApp);
  const isFresh = deliveryNoticeMissionId === mission.id && isReady;
  const isRunning = isUpdating;
  const requiresBackend = Boolean(delivery.requiresBackend);
  const needsBackend = delivery.status === "needs_backend";
  const statusLabel = isRunning ? "Updating" : isReady ? "Ready" : needsBackend ? "Needs API" : hasGeneratedApp ? "Reviewing" : "Waiting";
  const statusClass = isReady ? "ok" : needsBackend || isRunning ? "warn" : "muted";
  const modeLabel = requiresBackend ? "Online collection" : "Local verification";
  const appDeliverableLabel = getAppDeliverableLabel(mission);
  const files = Array.isArray(delivery.files) ? delivery.files : [];
  return `
    <article class="delivery-launch ${isReady ? "ready" : "waiting"} ${isFresh ? "fresh" : ""}">
      <div class="delivery-launch-main">
        <div class="delivery-launch-title">
          <span class="badge ${statusClass}">${statusLabel}</span>
          <span class="badge ${requiresBackend ? "warn" : "muted"}">${modeLabel}</span>
          <h4>Final deliverable: ${escapeHtml(appDeliverableLabel)}</h4>
        </div>
        <p>${
          isRunning
            ? "Agents are updating the deliverable for the current request. The old entry stays locked until Design, Code, QA, and Craft finish."
          : isReady
            ? "The delivery chain is complete and ready for browser verification."
            : needsBackend
              ? "This request needs online data collection and backend API work before the delivery entry can open."
            : hasGeneratedApp
              ? "Code Agent has written the app files. Waiting for QA and Craft before opening the entry."
              : "The launch entry appears here after Code Agent writes index.html."
        }</p>
        <div class="delivery-file-row">
          <span>${Number(delivery.fileCount || 0)} files</span>
          ${files.slice(0, 4).map((file) => `<span>${escapeHtml(file)}</span>`).join("")}
        </div>
        ${renderDeliveryTimeStrip(mission)}
        <code>${escapeHtml(delivery.outputDir || "绛夊緟鍚庣鍒涘缓杈撳嚭鐩綍")}</code>
      </div>
      <div class="delivery-launch-actions">
        ${
          isReady
            ? `<a class="btn primary" href="${escapeHtml(delivery.appUrl)}" target="_blank" rel="noreferrer">鍚姩搴旂敤</a>`
            : `<button class="btn primary" type="button" disabled>${isRunning ? "姝ｅ湪鏇存柊" : needsBackend ? "绛夊緟鍚庣" : hasGeneratedApp ? "绛夊緟楠屾敹" : "绛夊緟鐢熸垚"}</button>`
        }
        ${isReady ? `<button class="btn" type="button" data-readme-mission="${escapeHtml(mission.id)}">README</button>` : ""}
      </div>
    </article>
  `;
}

function renderVideoDeliveryPanel(mission) {
  const action = buildVideoDeliverableAction(mission);
  const delivery = mission.delivery || {};
  const video = mission.codeArtifact?.video || {};
  const deliverable = getPrimaryDeliverableByFamily(mission, "video") || {};
  const title = deliverable.title || mission.title || "瑙嗛浜や粯";
  const description = deliverable.ownerVisibleResult || getMissionPlan(mission)?.ceoReply || "瑙嗛鐢熸垚瀹屾垚鍚庝細鍦ㄨ繖閲屾彁渚涢瑙堝拰鎵撳紑鍏ュ彛銆?";
  const outputDir = delivery.outputDir || video.outputDir || "";
  return `
    <article class="delivery-launch video-delivery-panel ${action.status === "ready" ? "ready" : "waiting"}">
      <div class="delivery-launch-main">
        <div class="delivery-launch-title">
          <span class="badge ${action.status === "ready" ? "ok" : action.status === "updating" ? "warn" : "muted"}">${escapeHtml(action.status)}</span>
          <span class="badge muted">${escapeHtml(delivery.videoFormat || video.format || "mp4")}</span>
          <h4>${escapeHtml(title)}</h4>
        </div>
        <p>${escapeHtml(description)}</p>
        ${action.modalHref ? `<video class="delivery-video-preview" controls preload="metadata" src="${escapeHtml(action.modalHref)}"></video>` : ""}
        ${renderDeliveryTimeStrip(mission)}
        ${outputDir ? `<code>${escapeHtml(outputDir)}</code>` : ""}
      </div>
      <div class="delivery-launch-actions">
        ${
          action.action
            ? `<button class="btn primary" type="button" ${action.action}>${escapeHtml(action.primaryLabel)}</button>`
            : `<button class="btn primary" type="button" disabled>${escapeHtml(action.disabledLabel)}</button>`
        }
        ${action.secondary}
      </div>
    </article>
  `;
}

function renderGraphicDeliveryPanel(mission) {
  const action = buildGraphicDeliverableAction(mission);
  const delivery = mission.delivery || {};
  const graphic = mission.codeArtifact?.graphic || {};
  const deliverable = getPrimaryDeliverableByFamily(mission, "graphic") || {};
  const title = deliverable.title || graphic.title || mission.title || "鍥惧舰浜や粯";
  const description = deliverable.ownerVisibleResult || getMissionPlan(mission)?.ceoReply || "SVG 鍜?PNG 鐢熸垚瀹屾垚鍚庝細鍦ㄨ繖閲屾彁渚涗笅杞藉叆鍙ｃ€?";
  const imageHref = delivery.graphicImageUrl || graphic.artifactUrl || delivery.graphicSvgUrl || graphic.svgUrl || delivery.graphicPngUrl || graphic.pngUrl || missionOutputFileUrl(mission.id, delivery.graphicImageFileName || graphic.artifactFileName || delivery.graphicImagePath || graphic.artifactPath || delivery.graphicSvgFileName || graphic.svgFileName || delivery.graphicSvgPath || graphic.svgPath || delivery.graphicPngFileName || graphic.pngFileName || delivery.graphicPngPath || graphic.pngPath);
  const outputDir = delivery.outputDir || graphic.outputDir || "";
  const formatLabel = String(delivery.graphicPrimaryFormat || delivery.graphicFormat || graphic.format || "image").toUpperCase();
  const statusClass = action.status === "ready" ? "ok" : action.status === "updating" ? "warn" : "muted";
  return `
    <article class="delivery-launch graphic-delivery-panel ${action.status === "ready" ? "ready" : "waiting"}">
      <div class="delivery-launch-main">
        <div class="delivery-launch-title">
          <span class="badge ${statusClass}">${escapeHtml(action.status)}</span>
          <span class="badge muted">${escapeHtml(formatLabel)}</span>
          <h4>${escapeHtml(title)}</h4>
        </div>
        <p>${escapeHtml(description)}</p>
        ${imageHref ? `<div class="graphic-preview-card"><img src="${escapeHtml(imageHref)}" alt="${escapeHtml(title)} preview" loading="lazy"></div>` : ""}
        <div class="delivery-file-row">
          ${delivery.graphicImageBytes || graphic.bytes ? `<span>${escapeHtml(formatLabel)} ${escapeHtml(String(delivery.graphicImageBytes || graphic.bytes))} bytes</span>` : ""}
          ${delivery.graphicSvgBytes || graphic.svgBytes ? `<span>SVG ${escapeHtml(String(delivery.graphicSvgBytes || graphic.svgBytes))} bytes</span>` : ""}
          ${delivery.graphicPngBytes || graphic.pngBytes ? `<span>PNG ${escapeHtml(String(delivery.graphicPngBytes || graphic.pngBytes))} bytes</span>` : ""}
        </div>
        ${renderDeliveryTimeStrip(mission)}
        ${outputDir ? `<code>${escapeHtml(outputDir)}</code>` : ""}
      </div>
      <div class="delivery-launch-actions">
        ${
          action.href
            ? `<a class="btn primary" href="${escapeHtml(action.href)}" target="_blank" rel="noreferrer">${escapeHtml(action.primaryLabel)}</a>`
            : `<button class="btn primary" type="button" disabled>${escapeHtml(action.disabledLabel)}</button>`
        }
        ${action.secondary}
      </div>
    </article>
  `;
}

function renderDocumentDeliveryPanel(mission) {
  const document = mission.codeArtifact?.document || {};
  const emailDelivery = mission.csArtifact?.emailDelivery || {};
  const requiredStages = getDeliveryRequiredStages(mission);
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const allRequiredDone = requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done");
  const hasPdf = Boolean(document.pdfPath || document.pdfFileName || document.pdfUrl || emailDelivery.attachment);
  const hasMarkdown = Boolean(document.markdownPath || document.markdownFileName || document.markdownUrl);
  const emailCompleted = emailDelivery.status === "completed";
  const emailBlocked = emailDelivery.status === "blocked" || emailDelivery.status === "failed";
  const pdfHref = missionOutputFileUrl(mission.id, document.pdfFileName || document.pdfPath || emailDelivery.attachment, document.pdfUrl || emailDelivery.attachmentUrl);
  const markdownHref = missionOutputFileUrl(mission.id, document.markdownFileName || document.markdownPath, document.markdownUrl);
  const manifestHref = missionOutputFileUrl(mission.id, document.manifestFileName || document.manifestPath, document.manifestUrl);
  const primaryFormat = chooseDocumentPrimaryFormatUi(mission, document, { markdownHref, pdfHref });
  const primaryHref = primaryFormat === "markdown" ? markdownHref : pdfHref || markdownHref;
  const primaryLabel = primaryFormat === "markdown" ? "鎵撳紑 Markdown" : "鎵撳紑 PDF";
  const markdownAction = `data-document-markdown-mission="${escapeHtml(mission.id)}" data-document-markdown-path="${escapeHtml(markdownHref)}"`;
  const hasDocument = hasMarkdown || hasPdf || Boolean(primaryHref);
  const isReady = hasDocument && allRequiredDone && !isUpdating;
  const statusLabel = isUpdating ? "Updating" : emailCompleted ? "Sent" : emailBlocked ? "Blocked" : isReady ? "Ready" : hasDocument ? "Reviewing" : "Waiting";
  const statusClass = emailCompleted || isReady ? "ok" : emailBlocked || isUpdating ? "warn" : "muted";
  const recipients = document.recipients?.length ? document.recipients : emailDelivery.recipients || [];
  const title = document.documentTitle || mission.codeArtifact?.title || getActiveMissionRequest(mission) || "浜や粯鏂囨。";
  const chips = [
    truncateText(title, 36),
    document.markdownFileName || fileNameFromPath(document.markdownPath) || (hasMarkdown ? "Markdown" : ""),
    document.pdfFileName || fileNameFromPath(document.pdfPath || emailDelivery.attachment) || (hasPdf ? "PDF 棰勮" : "PDF 鐢熸垚涓?"),
    document.manifestFileName || fileNameFromPath(document.manifestPath) || "浜や粯娓呭崟",
    recipients.length ? `To ${recipients.join(", ")}` : "鏀朵欢浜哄緟璇嗗埆",
  ].filter(Boolean);
  return `
    <article class="delivery-launch ${isReady ? "ready" : "waiting"}">
      <div class="delivery-launch-main">
        <div class="delivery-launch-title">
          <span class="badge ${statusClass}">${statusLabel}</span>
          <span class="badge ${emailCompleted ? "ok" : "muted"}">${emailCompleted ? "Email sent" : "Document delivery"}</span>
          <h4>Final delivery document</h4>
        </div>
        <p>${
          isUpdating
            ? "Agents are generating, verifying, and preparing email delivery for this follow-up request. Previous attachments remain locked."
            : emailCompleted
              ? "Code, QA, and Craft are complete. The PDF attachment has been sent by email."
                : emailBlocked
                  ? `Craft did not fake email delivery. Current blocker: ${escapeHtml(emailDelivery.error || "Email configuration or recipient information is incomplete.")}`
                  : isReady
                  ? (primaryFormat === "markdown" ? "The document has been generated and verified. Markdown is the primary promised deliverable; PDF is available for preview/export." : "The document has been generated and verified. You can open the PDF for review.")
                  : hasDocument
                    ? "Code Agent has written the document. Waiting for QA and Craft to complete this delivery chain."
                    : "After Code Agent finishes, this area shows Markdown, PDF preview, the deliverable manifest, and email status."
        }</p>
        <div class="delivery-file-row">
          ${chips.map((chip) => `<span>${escapeHtml(chip)}</span>`).join("")}
        </div>
        ${renderDeliveryTimeStrip(mission)}
        <code>${escapeHtml(document.outputDir || mission.delivery?.outputDir || "Waiting for backend output directory")}</code>
      </div>
      <div class="delivery-launch-actions">
        ${
          isReady && primaryHref
            ? (primaryFormat === "markdown"
                ? `<button class="btn primary" type="button" ${markdownAction}>${escapeHtml(primaryLabel)}</button>`
                : `<a class="btn primary" href="${escapeHtml(primaryHref)}" target="_blank" rel="noreferrer">${escapeHtml(primaryLabel)}</a>`)
            : `<button class="btn primary" type="button" disabled>${isUpdating ? "姝ｅ湪鐢熸垚" : hasDocument ? "绛夊緟楠屾敹" : "绛夊緟鐢熸垚"}</button>`
        }
        ${emailDelivery.status === "approval_required" ? `<button class="btn primary" type="button" data-approve-send="${escapeHtml(mission.id)}">纭鍙戦€?/button>` : ""}
        ${isReady && markdownHref && pdfHref ? `<a class="btn" href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">PDF 棰勮</a>` : ""}
        ${isReady && manifestHref ? `<button class="btn" type="button" data-manifest-mission="${escapeHtml(mission.id)}" data-manifest-path="${escapeHtml(manifestHref)}">浜や粯娓呭崟</button>` : ""}
      </div>
    </article>
  `;
}

function renderDesignArtifactCard(artifact, phase = "waiting", mission = null, stageKey = "design") {
  if (phase !== "done" || !artifact) return renderEmptyArtifactCard("Design", "Jobs", "鐢熸垚鍘熷瀷鍚庢樉绀洪〉闈㈡祦銆佺粍浠跺拰浜ゆ帴璇存槑銆?", phase, mission, stageKey);
  return `
    <article class="artifact-card design-card">
      <div class="artifact-card-head">
        <div>
          <span class="badge ok">${escapeHtml(providerLabel(artifact, "Design"))}</span>
          <h4>${escapeHtml(artifact.title)}</h4>
          ${renderArtifactTimestamp(artifact)}
        </div>
        <span class="artifact-count">${(artifact.screens || []).length} screens</span>
      </div>
      <p>${escapeHtml(cleanArtifactText(artifact.summary))}</p>
      <div class="artifact-chip-row">
        ${(artifact.userFlow || []).slice(0, 4).map((step) => `<span>${escapeHtml(step)}</span>`).join("")}
      </div>
      <details class="artifact-detail" data-detail-id="${escapeHtml(mission?.id || artifact.missionId || artifact.title)}:design">
        <summary>灞曞紑鍘熷瀷缁嗚妭</summary>
        <div class="wireframe-grid compact-wireframes">
          ${(artifact.wireframe || []).slice(0, 3).map(renderWireframe).join("")}
        </div>
      </details>
    </article>
  `;
}

function renderCodeArtifactCard(artifact, phase = "waiting", mission = null, stageKey = "code") {
  if (phase !== "done" || !artifact) return renderEmptyArtifactCard("Code", "Linus", "鐢熸垚瀹炵幇鏂规鍚庢樉绀?API銆佹暟鎹ā鍨嬪拰鏂囦欢璁″垝銆?", phase, mission, stageKey);
  const countLabel = artifact.document ? (artifact.document.markdownPath || artifact.document.markdownFileName ? "MD + PDF" : "PDF") : `${(artifact.apiRoutes || []).length} APIs`;
  return `
    <article class="artifact-card code-card">
      <div class="artifact-card-head">
        <div>
          <span class="badge ok">${escapeHtml(providerLabel(artifact, "Code"))}</span>
          <h4>${escapeHtml(artifact.title)}</h4>
          ${renderArtifactTimestamp(artifact)}
        </div>
        <span class="artifact-count">${escapeHtml(countLabel)}</span>
      </div>
      <p>${escapeHtml(cleanArtifactText(artifact.summary))}</p>
      ${artifact.document ? renderDocumentMini(artifact.document) : ""}
      <div class="artifact-mini-grid">
        <span>${(artifact.dataModels || []).length} data models</span>
        <span>${(artifact.filePlan || []).length} file plans</span>
      </div>
      <details class="artifact-detail" data-detail-id="${escapeHtml(mission?.id || artifact.missionId || artifact.title)}:code">
        <summary>灞曞紑瀹炵幇缁嗚妭</summary>
        ${
          artifact.document
            ? renderDocumentDetail(artifact.document, mission?.id || artifact.missionId)
            : `<div class="code-table compact-table">${(artifact.apiRoutes || []).map(renderApiRoute).join("")}</div>`
        }
      </details>
    </article>
  `;
}

function renderQaArtifactCard(artifact, phase = "waiting", mission = null, stageKey = "qa") {
  if (phase !== "done" || !artifact) return renderEmptyArtifactCard("QA", "Turing", "鐢熸垚楠屾敹鏂规鍚庢樉绀烘祴璇曘€佽竟鐣屽満鏅拰鍥炲綊鍊欓€夈€?", phase, mission, stageKey);
  return `
    <article class="artifact-card qa-card">
      <div class="artifact-card-head">
        <div>
          <span class="badge ok">${escapeHtml(providerLabel(artifact, "QA"))}</span>
          <h4>${escapeHtml(artifact.title)}</h4>
          ${renderArtifactTimestamp(artifact)}
        </div>
        <span class="artifact-count">${(artifact.acceptanceTests || []).length} tests</span>
      </div>
      <p>${escapeHtml(artifact.summary)}</p>
      ${artifact.documentValidation ? renderDocumentValidationMini(artifact.documentValidation) : ""}
      <div class="artifact-toolbar">
        <span class="badge">Edges ${(artifact.edgeCases || []).length}</span>
        <span class="badge">Candidates ${(artifact.regressionCandidates || []).length}</span>
        <button class="btn small primary" type="button" data-import-qa-evals ${busy ? "disabled" : ""}>鍐欏叆璇勬祴</button>
      </div>
      <details class="artifact-detail" data-detail-id="${escapeHtml(mission?.id || artifact.missionId || artifact.title)}:qa">
        <summary>灞曞紑楠屾敹缁嗚妭</summary>
        <div class="qa-test-grid compact-tests">
          ${(artifact.acceptanceTests || []).map(renderQaTest).join("")}
        </div>
      </details>
    </article>
  `;
}

function renderCsArtifactCard(artifact, phase = "waiting", mission = null, stageKey = "cs") {
  if (phase !== "done" || !artifact) return renderEmptyArtifactCard("Craft", "CS", "鐢熸垚鍙嶉鎶ュ憡鍚庢樉绀?bug銆侀渶姹傚拰鍥炴祦缁?CEO 鐨勪换鍔°€?", phase, mission, stageKey);
  const bugReports = artifact.bugReports || [];
  const featureRequests = artifact.featureRequests || [];
  const recommendedMissions = artifact.recommendedMissions || [];
  return `
    <article class="artifact-card cs-card">
      <div class="artifact-card-head">
        <div>
          <span class="badge ok">${escapeHtml(providerLabel(artifact, "Craft"))}</span>
          <h4>${escapeHtml(artifact.title)}</h4>
          ${renderArtifactTimestamp(artifact)}
        </div>
        <span class="artifact-count">${escapeHtml(artifact.scanCadence || "scan")}</span>
      </div>
      <p>${escapeHtml(artifact.summary)}</p>
      ${artifact.emailDelivery ? renderEmailDeliveryMini(artifact.emailDelivery, mission?.id || artifact.missionId) : ""}
      <div class="cs-signal-grid compact-signals">
        ${(artifact.feedbackSignals || []).map(renderCsSignal).join("")}
      </div>
      <details class="artifact-detail" data-detail-id="${escapeHtml(mission?.id || artifact.missionId || artifact.title)}:cs">
        <summary>展开反馈和回流任务</summary>
        <div class="artifact-mini-grid">
          <span>${bugReports.length} 个 bug 报告</span>
          <span>${featureRequests.length} 个需求请求</span>
        </div>
        <div class="ceo-rec-list compact-recs">
          <div class="blueprint-block">
            <strong>回流给 CEO</strong>
            ${
              recommendedMissions.length
                ? recommendedMissions.map((item, index) => renderRecommendedMission(item, index)).join("")
                : "<p>当前没有需要 CEO 重新派发的高优先级任务。</p>"
            }
          </div>
          <div class="blueprint-block">
            <strong>下一步动作</strong>
            <ul>${(artifact.nextActions || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
          </div>
        </div>
      </details>
    </article>
  `;
}

function renderDocumentMini(document) {
  return `
    <div class="document-mini">
      <span class="badge ok">PDF</span>
      <span>${escapeHtml(document.fileSize || 0)} bytes</span>
      <span>${escapeHtml(document.watermark ? `姘村嵃锛?{document.watermark}` : "鏃犳按鍗?")}</span>
    </div>
  `;
}

function getLinkedWatchMission(mission = {}) {
  return (state?.watchMissions || []).find((watch) => watch.linkedMissionId === mission.id) || null;
}

function renderWatchMissionArtifactBoard(mission = {}) {
  const watch = getLinkedWatchMission(mission);
  return `
    <article class="watch-confirm-card watch-artifact-board">
      <div class="artifact-card-head">
        <div>
          <span class="badge ok">${escapeHtml(watch?.status || mission.status || "configured")}</span>
          <h4>${escapeHtml(watch?.title || mission.title || "Watch Mission")}</h4>
          <p>CEO 宸叉妸鑰佹澘鐨勪竴鍙ヨ瘽杞崲鎴愰暱鏈熺洃鎺т换鍔★紱杩欎笉鏄粯璁ょ敓鎴愬皬绋嬪簭銆?/p>
        </div>
        <span class="artifact-count">${escapeHtml(watch?.sourceType || "watch")}</span>
      </div>
      <p>${escapeHtml(mission.ceoReply || watch?.goal || mission.goal || "")}</p>
      <div class="artifact-mini-grid">
        <span>鑺傚锛?{escapeHtml(formatWatchCadenceText(watch?.cadence || {}))}</span>
        <span>鏈€澶氾細${escapeHtml(watch?.outputLimit || 5)} 鏉?/span>
        <span>鏁版嵁婧愶細${escapeHtml(watch?.sourceType || "configured")}</span>
        <span>浜や粯锛?{escapeHtml(watch?.delivery?.channel || "workspace")}</span>
      </div>
      <div class="delivery-launch-actions">
        <button class="btn primary" type="button" data-tab-jump="watch">鏌ョ湅鐩戞帶浠诲姟</button>
        ${watch ? `<button class="btn" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy ? "disabled" : ""}>绔嬪嵆鎵弿</button>` : ""}
      </div>
    </article>
  `;
}

function getStageArtifact(mission, stage) {
  if (stage === "design") return mission.designArtifact;
  if (stage === "code") return mission.codeArtifact;
  if (stage === "qa") return mission.qaArtifact;
  if (stage === "cs") return mission.csArtifact;
  return null;
}

function renderArtifactTimestamp(artifact, label = "浜や粯") {
  const value = artifact?.generatedAt || artifact?.updatedAt || artifact?.document?.generatedAt;
  return value ? `<span class="artifact-time">${escapeHtml(label)} ${escapeHtml(formatTime(value))}</span>` : "";
}

function renderDeliveryTimeStrip(mission) {
  const requiredStages = getDeliveryRequiredStages(mission);
  const names = { design: "Design", code: "Code", qa: "QA", cs: "Craft" };
  const items = requiredStages
    .map((stage) => {
      const artifact = getStageArtifact(mission, stage);
      const value = artifact?.generatedAt || artifact?.updatedAt || artifact?.document?.generatedAt;
      return value ? `<span>${escapeHtml(names[stage] || stage)} ${escapeHtml(formatTime(value))}</span>` : "";
    })
    .filter(Boolean);
  return items.length ? `<div class="delivery-time-strip">${items.join("")}</div>` : "";
}

function fileNameFromPath(value) {
  return String(value || "").split(/[\\/]/).filter(Boolean).pop() || "";
}

function missionOutputFileUrl(missionId, filePath, existingUrl = "") {
  if (existingUrl) return existingUrl;
  const fileName = fileNameFromPath(filePath);
  return missionId && fileName ? `/outputs/${encodeURIComponent(missionId)}/${encodeURIComponent(fileName)}` : "";
}

function renderDocumentDetail(document, missionId = "") {
  const pdfHref = missionOutputFileUrl(missionId, document.pdfFileName || document.pdfPath, document.pdfUrl);
  const markdownHref = missionOutputFileUrl(missionId, document.markdownFileName || document.markdownPath, document.markdownUrl);
  const manifestHref = missionOutputFileUrl(missionId, document.manifestFileName || document.manifestPath, document.manifestUrl);
  return `
    <div class="document-detail">
      <div>
        <strong>Markdown</strong>
        <span class="document-path">
          <code>${escapeHtml(document.markdownPath || "")}</code>
          ${markdownHref ? `<button class="btn small" type="button" data-document-markdown-mission="${escapeHtml(missionId)}" data-document-markdown-path="${escapeHtml(markdownHref)}">鎵撳紑 Markdown</button>` : ""}
        </span>
      </div>
      <div>
        <strong>PDF</strong>
        <span class="document-path">
          <code>${escapeHtml(document.pdfPath || "")}</code>
          ${pdfHref ? `<a class="btn small" href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">鎵撳紑 PDF</a>` : ""}
        </span>
      </div>
      <div>
        <strong>Manifest</strong>
        <span class="document-path">
          <code>${escapeHtml(document.manifestPath || "")}</code>
          ${manifestHref ? `<button class="btn small" type="button" data-manifest-mission="${escapeHtml(missionId)}" data-manifest-path="${escapeHtml(manifestHref)}">鎵撳紑娓呭崟</button>` : ""}
        </span>
      </div>
      <div><strong>Recipients</strong><span>${escapeHtml((document.recipients || []).join(", ") || "鏈瘑鍒?")}</span></div>
      <div><strong>Watermark</strong><span>${escapeHtml(document.watermark || "鏈厤缃?")}</span></div>
    </div>
  `;
}

function renderDocumentValidationMini(validation) {
  const items = [
    ["Markdown", validation.markdownExists],
    ["PDF", validation.pdfExists],
    ["Manifest", validation.manifestExists],
    ["Source", validation.sourceParsed],
    ["Citations", validation.citationsOk],
    ["No placeholder", validation.noPlaceholder],
    ["Watermark", validation.watermarkOk],
    ["Passed", validation.passed],
  ].filter(([, ok]) => ok !== undefined);
  return `
    <div class="document-mini">
      ${items.map(([label, ok]) => `<span class="badge ${ok ? "ok" : "danger"}">${escapeHtml(label)}</span>`).join("")}
      <span>${escapeHtml(validation.fileSize || 0)} bytes</span>
    </div>
  `;
}

function renderEmailDeliveryMini(delivery, missionId = "") {
  const statusClass = delivery.status === "completed" ? "ok" : delivery.status === "failed" ? "danger" : "warn";
  const attachmentHref = missionOutputFileUrl(missionId, delivery.attachment, delivery.attachmentUrl);
  const attachmentFormat = String(delivery.attachmentFormat || "").toLowerCase();
  const attachmentLooksMarkdown = attachmentFormat === "markdown" || /\.md(?:$|[?#])/i.test(String(delivery.attachment || delivery.attachmentUrl || ""));
  const attachmentAction = !attachmentHref
    ? ""
    : attachmentLooksMarkdown
      ? `<button class="btn small" type="button" data-document-markdown-mission="${escapeHtml(missionId)}" data-document-markdown-path="${escapeHtml(attachmentHref)}">打开 Markdown</button>`
      : `<a class="btn small" href="${escapeHtml(attachmentHref)}" target="_blank" rel="noreferrer">打开 ${escapeHtml(attachmentFormat === "pdf" ? "PDF" : "附件")}</a>`;
  return `
    <div class="document-detail email-detail">
      <div><strong>Email</strong><span class="badge ${statusClass}">${escapeHtml(delivery.status || "unknown")}</span></div>
      <div><strong>To</strong><span>${escapeHtml((delivery.recipients || []).join(", ") || "鏈瘑鍒?")}</span></div>
      <div>
        <strong>Attachment</strong>
        <span class="document-path">
          <code>${escapeHtml(delivery.attachment || "")}</code>
          ${attachmentAction}
          ${delivery.status === "approval_required" ? `<button class="btn small primary" type="button" data-approve-send="${escapeHtml(missionId)}">纭鍙戦€?/button>` : ""}
        </span>
      </div>
      ${delivery.error ? `<div><strong>Error</strong><span>${escapeHtml(delivery.error)}</span></div>` : ""}
      ${(delivery.missing || []).length ? `<div><strong>Missing</strong><span>${escapeHtml(delivery.missing.join(" / "))}</span></div>` : ""}
    </div>
  `;
}

function renderEmptyArtifactCard(label, agent, text, phase = "waiting", mission = null, stageKey = "") {
  const isRunning = phase === "running";
  const isStale = mission && stageKey ? isArtifactStaleForLatestFollowUp(mission, stageKey) : false;
  const elapsed = mission && stageKey ? getRunningElapsed(mission.id, stageKey) : "";
  const title = isRunning ? `${agent} running` : isStale ? `${agent} updating` : `${agent} pending`;
  const body = isRunning
    ? `${label} Agent is handling the current request. Elapsed: ${elapsed || "0s"}.`
    : isStale
      ? `${label} Agent is queued to update this follow-up request; previous artifacts are hidden.`
      : text;
  return `
    <article class="artifact-card empty-artifact ${escapeHtml(phase)}">
      <div class="artifact-card-head">
        <div>
          ${renderStatusBadge(phase, elapsed)}
          <h4>${escapeHtml(title)}</h4>
        </div>
      </div>
      <p>${escapeHtml(body)}</p>
      ${isRunning ? `<div class="run-timer-line">宸茶繍琛?"${escapeHtml(elapsed || "0s")}</div>` : ""}
      ${
        isRunning
          ? `
            <div class="artifact-loading">
              <span></span>
              <span></span>
              <span></span>
            </div>
          `
          : ""
      }
    </article>
  `;
}

function renderMissionHistoryPanel(missions) {
  const groups = groupMissionHistory(missions);
  return `
    <section class="inspector-panel mission-history-panel ${missionHistoryCollapsed ? "collapsed" : ""}">
      <div class="inspector-head">
        <h3>Mission History</h3>
        <button class="btn small ${missionHistoryCollapsed ? "success" : "warn"}" type="button" data-toggle-mission-history>
          ${missionHistoryCollapsed ? `灞曞紑 ${missions.length}` : "鏀惰捣"}
        </button>
      </div>
      ${
        missionHistoryCollapsed
          ? '<div class="history-collapsed-hint">鍘嗗彶浠诲姟宸叉敹璧凤紝闇€瑕佸垏鎹㈤」鐩椂鍐嶅睍寮€銆?/div>'
          : `<div class="mission-stack" data-scroll-key="ceo:mission-history">
              ${
                groups.length
                  ? groups.map(renderMissionHistoryGroup).join("")
                  : '<div class="empty compact-empty">鏆傛棤 mission</div>'
              }
            </div>`
      }
    </section>
  `;
}

function missionHistoryGroupKey(mission) {
  if (mission.sourceMissionId) return `source:${mission.sourceMissionId}`;
  return `domain:${mission.domain || "鏈垎绫婚」鐩?"}`;
}

function groupMissionHistory(missions) {
  const map = new Map();
  (missions || []).forEach((mission) => {
    const key = missionHistoryGroupKey(mission);
    if (!map.has(key)) {
      map.set(key, {
        key,
        title: mission.domain || "鏈垎绫婚」鐩?",
        missions: [],
        latestAt: mission.updatedAt || mission.createdAt,
      });
    }
    const group = map.get(key);
    group.missions.push(mission);
    const missionTime = new Date(mission.updatedAt || mission.createdAt || 0).getTime();
    const groupTime = new Date(group.latestAt || 0).getTime();
    if (missionTime > groupTime) group.latestAt = mission.updatedAt || mission.createdAt;
  });
  return [...map.values()]
    .map((group) => ({
      ...group,
      missions: group.missions.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0)),
    }))
    .sort((a, b) => new Date(b.latestAt || 0) - new Date(a.latestAt || 0));
}

function renderMissionHistoryGroup(group) {
  const expanded = expandedMissionGroups.has(group.key);
  const visible = expanded ? group.missions : group.missions.slice(0, 3);
  const hiddenCount = Math.max(0, group.missions.length - visible.length);
  return `
    <div class="mission-history-group">
      <div class="mission-group-head">
        <div>
          <strong>${escapeHtml(group.title)}</strong>
          <span>${group.missions.length} 鏉?路 ${formatTime(group.latestAt)}</span>
        </div>
        <span class="badge">${group.missions.length}</span>
      </div>
      <div class="mission-group-items">
        ${visible.map(renderMissionHistoryItem).join("")}
      </div>
      ${
        hiddenCount || expanded
          ? `<button class="mission-more" type="button" data-toggle-mission-group="${escapeHtml(group.key)}">
              ${expanded ? "Collapse" : `Show ${hiddenCount} more`}
            </button>`
          : ""
      }
    </div>
  `;
}

function renderMissionHistoryItem(mission) {
  const followUpCount = Array.isArray(mission.followUps) ? mission.followUps.length : 0;
  return `
    <button class="mission-stack-row ${mission.id === selectedMissionId ? "selected" : ""}" data-mission="${escapeHtml(mission.id)}">
      <strong>${escapeHtml(mission.title)}</strong>
      <span>${formatTime(mission.createdAt)} 路 ${escapeHtml(mission.status)}</span>
      <small>${mission.workers?.length || 0} workers${followUpCount ? ` 路 ${followUpCount} follow-up` : ""}</small>
    </button>
  `;
}

function renderWorkerQueuePanel(mission) {
  return `
    <section class="inspector-panel worker-queue-panel">
      <div class="inspector-head">
        <h3>Worker Queue</h3>
        <span class="badge">${mission.workers?.length || 0}</span>
      </div>
      <div class="worker-queue">
        ${(mission.workers || []).map((worker) => renderWorkerQueueItem(worker, mission)).join("")}
      </div>
    </section>
  `;
}

function renderWorkerQueueItem(worker, mission) {
  const status = getVisualStatus(worker, mission);
  return `
    <div class="worker-queue-item">
      <div class="agent-mark">${escapeHtml(worker.agent.slice(0, 2).toUpperCase())}</div>
      <div>
        <strong>${escapeHtml(worker.role)}</strong>
        <span>${escapeHtml(worker.toolHint)}</span>
      </div>
      ${renderStatusBadge(status)}
    </div>
  `;
}

function renderMissionBlueprint(mission) {
  return `
    <div class="blueprint">
      <div class="blueprint-head">
        <div>
          <span class="badge ${mission.priority === "high" ? "danger" : "ok"}">${escapeHtml(mission.priority)}</span>
          <span class="badge">${escapeHtml(mission.domain)}</span>
        </div>
        <span class="row-meta">${formatTime(mission.createdAt)}</span>
      </div>
      <h3>${escapeHtml(mission.title)}</h3>
      <div class="blueprint-block">
        <strong>Goal</strong>
        <p>${escapeHtml(mission.goal)}</p>
      </div>
      <div class="blueprint-block">
        <strong>Trigger</strong>
        <p>${escapeHtml(mission.trigger)}</p>
      </div>
      <div class="blueprint-columns">
        <div class="blueprint-block">
          <strong>Inputs</strong>
          <ul>${mission.inputs.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
        <div class="blueprint-block">
          <strong>Outputs</strong>
          <ul>${mission.outputs.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
      </div>
      <div class="blueprint-block">
        <strong>Acceptance Criteria</strong>
        <ul>${mission.acceptanceCriteria.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
      <div class="blueprint-block">
        <strong>Founder Input</strong>
        <p>${escapeHtml(mission.founderInput)}</p>
      </div>
    </div>
  `;
}

function renderWorkerAgent(worker) {
  const isDesignWorker = worker.role === "Design Agent";
  const isCodeWorker = worker.role === "Code Agent";
  const isQaWorker = worker.role === "QA Agent";
  const isCsWorker = worker.role === "CS Agent";
  return `
    <div class="worker-card">
      <div class="worker-top">
        <div class="agent-mark">${escapeHtml(worker.agent.slice(0, 2).toUpperCase())}</div>
        <div>
          <strong>${escapeHtml(worker.role)}</strong>
          <span>${escapeHtml(worker.toolHint)}</span>
        </div>
        <span class="badge ok">${escapeHtml(worker.status)}</span>
      </div>
      <div class="worker-section">
        <small>Task Goal</small>
        <p>${escapeHtml(worker.taskGoal)}</p>
      </div>
      <div class="worker-section">
        <small>Acceptance</small>
        <ul>${worker.acceptanceCriteria.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
      <div class="worker-section">
        <small>Output</small>
        <ul>${worker.output.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
      ${
        isDesignWorker
          ? `<button class="btn primary worker-action" type="button" data-run-design-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚鍘熷瀷鏂规</button>`
          : ""
      }
      ${
        isCodeWorker
          ? `<button class="btn primary worker-action" type="button" data-run-code-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚瀹炵幇鏂规</button>`
          : ""
      }
      ${
        isQaWorker
          ? `<button class="btn primary worker-action" type="button" data-run-qa-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚楠屾敹鏂规</button>`
          : ""
      }
      ${
        isCsWorker
          ? `<button class="btn primary worker-action" type="button" data-run-cs-agent="${escapeHtml(worker.id)}" ${busy ? "disabled" : ""}>鐢熸垚鍙嶉鎶ュ憡</button>`
          : ""
      }
    </div>
  `;
}

function renderDesignArtifact(artifact) {
  return `
    <div class="design-artifact">
      <div class="design-artifact-head">
        <div>
          <h3>${escapeHtml(artifact.title)}</h3>
          <p>${escapeHtml(cleanArtifactText(artifact.summary))}</p>
        </div>
        <span class="badge ok">${formatTime(artifact.generatedAt)}</span>
      </div>
      <div class="design-flow">
        ${(artifact.userFlow || []).map((step, index) => `<span>${String(index + 1).padStart(2, "0")} ${escapeHtml(step)}</span>`).join("")}
      </div>
      <div class="wireframe-grid">
        ${(artifact.wireframe || []).map(renderWireframe).join("")}
      </div>
      <div class="design-columns">
        <div class="blueprint-block">
          <strong>Components</strong>
          <ul>${(artifact.components || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
        <div class="blueprint-block">
          <strong>States</strong>
          <ul>${(artifact.states || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
      </div>
      <div class="blueprint-block">
        <strong>Handoff To Code Agent</strong>
        <ul>${(artifact.handoffToCode || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
    </div>
  `;
}

function renderWireframe(screen) {
  return `
    <div class="wireframe-card">
      <strong>${escapeHtml(screen.label)}</strong>
      <div class="wireframe-screen visual-wireframe">
        <div class="wireframe-browser-bar">
          <span></span><span></span><span></span>
        </div>
        ${(screen.blocks || [])
          .map(
            (block, index) => {
              const blockClass = ["hero", "control", "list", "panel", "action"][index % 5];
              return `
              <div class="wireframe-block visual-block ${blockClass}">
                <span>${escapeHtml(block.title)}</span>
                <small>${escapeHtml(block.hint)}</small>
              </div>
            `;
            },
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderCodeArtifact(artifact) {
  return `
    <div class="code-artifact">
      <div class="design-artifact-head">
        <div>
          <h3>${escapeHtml(artifact.title)}</h3>
          <p>${escapeHtml(artifact.summary)}</p>
        </div>
        <span class="badge ok">${formatTime(artifact.generatedAt)}</span>
      </div>
      <div class="code-columns">
        <div class="blueprint-block">
          <strong>Architecture</strong>
          <ul>${(artifact.architecture || []).map((item) => `<li>${escapeHtml(cleanArtifactText(item))}</li>`).join("")}</ul>
        </div>
        <div class="blueprint-block">
          <strong>Milestones</strong>
          <ul>${(artifact.milestones || []).map((item) => `<li>${escapeHtml(cleanArtifactText(item))}</li>`).join("")}</ul>
        </div>
      </div>
      <div class="code-table">
        <strong>${artifact.document ? "Document Delivery" : "API Routes"}</strong>
        ${artifact.document ? renderDocumentDetail(artifact.document, artifact.missionId) : (artifact.apiRoutes || []).map(renderApiRoute).join("")}
      </div>
      <div class="code-columns">
        <div class="blueprint-block">
          <strong>Data Models</strong>
          ${(artifact.dataModels || []).map(renderDataModel).join("")}
        </div>
        <div class="blueprint-block">
          <strong>File Plan</strong>
          ${(artifact.filePlan || []).map(renderFilePlan).join("")}
        </div>
      </div>
      <div class="blueprint-block">
        <strong>Handoff To QA Agent</strong>
        <ul>${(artifact.handoffToQa || []).map((item) => `<li>${escapeHtml(cleanArtifactText(item))}</li>`).join("")}</ul>
      </div>
    </div>
  `;
}

function renderApiRoute(route) {
  return `
    <div class="api-route">
      <span class="badge">${escapeHtml(route.method)}</span>
      <code>${escapeHtml(route.path)}</code>
      <p>${escapeHtml(cleanArtifactText(route.purpose))}</p>
    </div>
  `;
}

function renderDataModel(model) {
  return `
    <div class="model-card">
      <strong>${escapeHtml(model.name)}</strong>
      <p>${(model.fields || []).map((field) => `<code>${escapeHtml(field)}</code>`).join(" ")}</p>
    </div>
  `;
}

function renderFilePlan(item) {
  return `
    <div class="model-card">
      <strong>${escapeHtml(item.file)}</strong>
      <ul>${(item.changes || []).map((change) => `<li>${escapeHtml(change)}</li>`).join("")}</ul>
    </div>
  `;
}

function renderQaArtifact(artifact) {
  return `
    <div class="qa-artifact">
      <div class="design-artifact-head">
        <div>
          <h3>${escapeHtml(artifact.title)}</h3>
          <p>${escapeHtml(artifact.summary)}</p>
        </div>
        <span class="badge ok">${formatTime(artifact.generatedAt)}</span>
      </div>
      <div class="qa-toolbar">
        <div>
          <span class="badge">Tests ${(artifact.acceptanceTests || []).length}</span>
          <span class="badge">Edges ${(artifact.edgeCases || []).length}</span>
          <span class="badge">Candidates ${(artifact.regressionCandidates || []).length}</span>
        </div>
        <button class="btn primary" type="button" data-import-qa-evals ${busy ? "disabled" : ""}>鍐欏叆璇勬祴</button>
      </div>
      ${artifact.documentValidation ? renderDocumentValidationMini(artifact.documentValidation) : ""}
      <div class="qa-test-grid">
        ${(artifact.acceptanceTests || []).map(renderQaTest).join("")}
      </div>
      <div class="code-columns">
        <div class="blueprint-block">
          <strong>Edge Cases</strong>
          <ul>${(artifact.edgeCases || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
        <div class="blueprint-block">
          <strong>Risk Checks</strong>
          <ul>${(artifact.riskChecks || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
      </div>
      <div class="code-table">
        <strong>Regression Candidates</strong>
        ${(artifact.regressionCandidates || []).map(renderQaCandidate).join("")}
      </div>
      <div class="blueprint-block">
        <strong>Release Gate</strong>
        <ul>${(artifact.releaseGate || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
    </div>
  `;
}

function renderQaTest(test) {
  return `
    <div class="qa-test">
      <div>
        <strong>${escapeHtml(test.title)}</strong>
        <span class="badge ${test.priority === "high" ? "danger" : "ok"}">${escapeHtml(test.priority)}</span>
      </div>
      <p><b>Given</b> ${escapeHtml(test.given)}</p>
      <p><b>Expected</b> ${escapeHtml(test.expected)}</p>
    </div>
  `;
}

function renderQaCandidate(testCase) {
  return `
    <div class="api-route">
      <span class="badge">${escapeHtml(testCase.expectedRoute)}</span>
      <code>${escapeHtml(testCase.expectedIntent)}</code>
      <p>${escapeHtml(testCase.question)}</p>
    </div>
  `;
}

function renderCsArtifact(artifact) {
  const bugReports = artifact.bugReports || [];
  const featureRequests = artifact.featureRequests || [];
  const recommendedMissions = artifact.recommendedMissions || [];
  return `
    <div class="cs-artifact">
      <div class="design-artifact-head">
        <div>
          <h3>${escapeHtml(artifact.title)}</h3>
          <p>${escapeHtml(artifact.summary)}</p>
        </div>
        <span class="badge ok">${escapeHtml(artifact.scanCadence || "scan")}</span>
      </div>
      <div class="cs-signal-grid">
        ${(artifact.feedbackSignals || []).map(renderCsSignal).join("")}
      </div>
      ${artifact.emailDelivery ? renderEmailDeliveryMini(artifact.emailDelivery, artifact.missionId) : ""}
      <div class="cs-report-grid">
        <div class="cs-report-column">
          <strong>Bug 报告</strong>
          ${bugReports.length ? bugReports.map(renderBugReport).join("") : '<div class="empty compact-empty">暂无待修复问题</div>'}
        </div>
        <div class="cs-report-column">
          <strong>需求请求</strong>
          ${featureRequests.length ? featureRequests.map(renderFeatureRequest).join("") : '<div class="empty compact-empty">暂无新增需求</div>'}
        </div>
      </div>
      <div class="ceo-rec-list">
        <div class="blueprint-block">
          <strong>回流给 CEO</strong>
          ${
            recommendedMissions.length
              ? recommendedMissions.map((item, index) => renderRecommendedMission(item, index)).join("")
              : '<p>当前没有需要 CEO 重新派发的高优先级任务。</p>'
          }
        </div>
        <div class="blueprint-block">
          <strong>下一步动作</strong>
          <ul>${(artifact.nextActions || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
      </div>
    </div>
  `;
}

function renderCsSignal(signal) {
  return `
    <div class="cs-signal-card">
      <span class="badge ${escapeHtml(signal.tone || "")}">${escapeHtml(signal.label)}</span>
      <strong>${escapeHtml(signal.value)}</strong>
      <p>${escapeHtml(signal.detail)}</p>
    </div>
  `;
}

function renderBugReport(report) {
  return `
    <div class="cs-report">
      <div class="cs-report-head">
        <strong>${escapeHtml(report.title)}</strong>
        <span class="badge ${report.priority === "high" ? "danger" : "warn"}">${escapeHtml(report.priority)}</span>
      </div>
      <p><b>Reproduce</b> ${escapeHtml(report.reproduction)}</p>
      <p><b>Expected</b> ${escapeHtml(report.expected)}</p>
      <p><b>Actual</b> ${escapeHtml(report.actual)}</p>
      <small>${escapeHtml(report.source)} -> ${escapeHtml(report.owner)}</small>
    </div>
  `;
}

function renderFeatureRequest(request) {
  return `
    <div class="cs-report feature">
      <div class="cs-report-head">
        <strong>${escapeHtml(request.title)}</strong>
        <span class="badge ${request.priority === "high" ? "danger" : "ok"}">${escapeHtml(request.priority)}</span>
      </div>
      <p><b>User Story</b> ${escapeHtml(request.userStory)}</p>
      <p><b>Value</b> ${escapeHtml(request.businessValue)}</p>
      <ul>${(request.acceptanceCriteria || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      <small>${escapeHtml(request.source)} -> ${escapeHtml(request.suggestedWorker)}</small>
    </div>
  `;
}

function renderRecommendedMission(item, index) {
  const dispatched = Boolean(item.dispatchedMissionId);
  return `
    <div class="ceo-rec ${dispatched ? "dispatched" : ""}">
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.reason)}</p>
      </div>
      <div class="ceo-rec-meta">
        <span class="badge">${escapeHtml(item.dispatchTo)}</span>
        ${dispatched ? `<span class="badge ok">dispatched</span>` : ""}
      </div>
      <ul>${(item.acceptanceCriteria || []).map((criteria) => `<li>${escapeHtml(criteria)}</li>`).join("")}</ul>
      <div class="ceo-rec-actions">
        <button class="btn small primary" type="button" data-dispatch-cs-rec="${index}" ${busy ? "disabled" : ""}>
          ${dispatched ? "鎵撳紑 Mission" : "娲惧彂缁?CEO"}
        </button>
        ${dispatched ? `<small>Mission: ${escapeHtml(item.dispatchedMissionId)}</small>` : ""}
      </div>
    </div>
  `;
}

function renderMissionRow(mission) {
  return `
    <button class="mission-row btn-row ${mission.id === selectedMissionId ? "selected" : ""}" data-mission="${escapeHtml(mission.id)}">
      <div>
        <strong>${escapeHtml(mission.title)}</strong>
        <div class="row-meta">${formatTime(mission.createdAt)} 路 ${escapeHtml(mission.status)}</div>
      </div>
      <span class="badge">${escapeHtml(mission.domain)}</span>
      <span class="badge ${mission.priority === "high" ? "danger" : "ok"}">${escapeHtml(mission.priority)}</span>
      <span class="row-meta">${mission.workers?.length || 0} workers</span>
    </button>
  `;
}

function renderChat() {
  const conversation =
    state.conversations.find((item) => item.id === activeConversationId) || state.conversations[0];
  const messages = state.messages.filter((message) => message.conversationId === conversation?.id);
  const selectedRun = state.workflowRuns.find((run) => run.id === selectedRunId) || state.workflowRuns[0];
  const runSteps = selectedRun
    ? state.workflowSteps.filter((step) => step.runId === selectedRun.id).slice().reverse()
    : [];
  return `
    <section class="panel-grid">
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>瀹㈡埛鑱婂ぉ鍏ュ彛</h3>
            <p>妯℃嫙瀹㈡埛娑堟伅鍏ュ彛銆備綆缃俊搴︽垨楂橀闄╅棶棰樹細杩涘叆浜哄伐澶勭悊闃熷垪銆?/p>
          </div>
          <select class="field" id="conversationSelect" style="max-width: 220px;">
            ${state.conversations
              .map(
                (item) => `
                  <option value="${item.id}" ${item.id === conversation?.id ? "selected" : ""}>
                    ${escapeHtml(item.customerName)} 路 ${formatTime(item.updatedAt)}
                  </option>
                `,
              )
              .join("")}
          </select>
        </div>
        <div class="chat-window" id="chatWindow" data-scroll-key="chat:window">
          ${
            messages.length
              ? messages.map(renderMessage).join("")
              : '<div class="empty">杩樻病鏈夋秷鎭紝鍙戜竴涓鎴烽棶棰樺紑濮嬫祴璇?/div>'
          }
        </div>
        <form class="composer" id="chatForm">
          <input class="field" name="customerName" placeholder="瀹㈡埛鍚?" value="${escapeHtml(conversation?.customerName || "鏂拌瀹?")}" />
          <input class="field" name="content" placeholder="渚嬪锛氳绋嬪灏戦挶锛熷彲浠ヨ瘯鍚悧锛?" />
          <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>鍙?/button>
        </form>
      </div>
      <aside class="flow-stage">
        <div class="panel-head">
          <div>
            <h3>宸ヤ綔娴佹</h3>
            <p>姣忎竴姝ラ兘璁板綍杈撳叆銆佽緭鍑恒€佽€楁椂鍜屼及绠楁垚鏈?/p>
          </div>
          <span class="badge ${selectedRun?.route === "handoff" ? "warn" : "ok"}">${selectedRun?.route || "ready"}</span>
        </div>
        <div class="pipeline">
          ${pipeline
            .map(
              (item, index) => `
                <div class="step-item">
                  <div class="step-index">${String(index + 1).padStart(2, "0")}</div>
                  <div>
                    <strong>${item[0]}</strong>
                    <small>${item[1]}</small>
                  </div>
                  <span class="badge">${runSteps[index]?.latencyMs ?? "-"}ms</span>
                </div>
              `,
            )
            .join("")}
        </div>
        <div class="trace" data-scroll-key="chat:trace">
          ${runSteps.length ? runSteps.map(renderTraceItem).join("") : '<div class="empty">鍙戦€佷竴鏉℃秷鎭悗鏄剧ず trace</div>'}
        </div>
      </aside>
    </section>
  `;
}

function renderMessage(message) {
  const cite = message.citations?.length
    ? `<small class="muted">寮曠敤锛?{message.citations.map(escapeHtml).join(" / ")} 路 缃俊搴?"${Math.round((message.confidence || 0) * 100)}%</small>`
    : "";
  return `
    <div class="message ${message.role}">
      <span>${message.role}</span>
      <p>${escapeHtml(message.content)}</p>
      ${cite}
    </div>
  `;
}

function renderTraceItem(step) {
  const compact = {
    input: step.input,
    output: step.output,
  };
  return `
    <div class="trace-item">
      <div>
        <strong>${escapeHtml(step.stepName)}</strong>
        <span class="row-meta"> 路 ${step.latencyMs}ms 路 $${step.modelCost || 0}</span>
      </div>
      <code>${escapeHtml(JSON.stringify(compact, null, 2))}</code>
    </div>
  `;
}

function renderRuns() {
  const agentRuns = state.agentRuns || [];
  const chatRuns = state.workflowRuns || [];
  const agentPager = paginateItems(agentRuns, runPages.agent);
  const chatPager = paginateItems(chatRuns, runPages.chat);
  runPages.agent = agentPager.page;
  runPages.chat = chatPager.page;
  const selectedAgentRun = agentRuns.find((run) => run.id === selectedAgentRunId) || agentRuns[0] || null;
  return `
    <section class="runs-page">
    ${renderMetrics()}
    <section class="panel-grid runs-grid">
      <div class="table-panel">
        <div class="table-toolbar">
          <div>
            <h3>Agent Jobs / Runs</h3>
            <p class="muted">CEO 娲惧彂鍚庣殑 Design銆丆ode銆丵A銆丆S 浠诲姟闃熷垪銆傜湡瀹?API 鎱㈢殑鏃跺€欙紝鍓嶇灏辫疆璇㈣繖閲岀殑鐘舵€併€?/p>
          </div>
          <span class="badge">${agentRuns.length} jobs</span>
        </div>
        <div class="rows paged-rows" data-scroll-key="runs:agent">
          ${
            agentRuns.length
              ? agentPager.items.map(renderAgentRunRow).join("")
              : '<div class="empty">杩樻病鏈?Agent job銆傛淳鍙戜竴涓?CEO Mission 鍚庝細鐢熸垚 queued job銆?/div>'
          }
        </div>
        ${renderPagination("agent", agentPager)}
      </div>
      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>Run Detail</h3>
            <p>杈撳叆銆佽緭鍑恒€佹棩蹇椼€侀敊璇拰閲嶈瘯娆℃暟閮藉湪杩欓噷</p>
          </div>
        </div>
        ${selectedAgentRun ? renderAgentRunDetail(selectedAgentRun) : '<div class="empty">閫夋嫨涓€涓?Agent run銆?/div>'}
      </aside>
    </section>
    <section class="table-panel mission-history chat-runs-panel">
      <div class="table-toolbar">
        <div>
          <h3>Chat Workflow Runs</h3>
          <p class="muted">淇濈暀鍜ㄨ鑱婂ぉ娴佹按绾跨殑 step trace锛屽拰 CEO Agent jobs 鍒嗗紑鐪?/p>
        </div>
        <button class="btn primary" data-tab-jump="chat">鏌ョ湅 Trace</button>
      </div>
      <div class="rows paged-rows chat-run-rows" data-scroll-key="runs:chat">
        ${
          chatRuns.length
            ? chatPager.items.map(renderChatRunRow).join("")
            : '<div class="empty">杩樻病鏈夎亰澶╄繍琛岃褰?/div>'
          }
        </div>
      ${renderPagination("chat", chatPager)}
    </section>
    </section>
  `;
  return `
    <section class="table-panel">
      <div class="table-toolbar">
        <div>
          <h3>Workflow Run 杩借釜</h3>
          <p class="muted">閫夋嫨浠绘剰杩愯璁板綍锛屾煡鐪嬪畬鏁?step trace 鍜?Agent 鎵ц鏃ュ織銆?/p>
        </div>
        <button class="btn primary" data-tab-jump="runs">鏌ョ湅 Trace</button>
      </div>
      <div class="rows">
        ${
          state.workflowRuns.length
            ? state.workflowRuns
                .map(
                  (run) => `
                    <button class="run-row btn-row" data-run="${run.id}">
                      <div>
                        <strong>${run.id}</strong>
                        <div class="row-meta">${formatTime(run.startedAt)} 路 ${escapeHtml(run.currentStep)}</div>
                      </div>
                      <span class="badge ${run.status === "waiting_human" ? "warn" : "ok"}">${run.status}</span>
                      <span class="badge">${run.route || "-"}</span>
                      <span class="row-meta">${run.conversationId}</span>
                    </button>
                  `,
                )
                .join("")
            : '<div class="empty">杩樻病鏈夎繍琛岃褰?/div>'
        }
      </div>
    </section>
  `;
}

function runStatusClass(status) {
  if (status === "done") return "ok";
  if (status === "failed") return "danger";
  if (status === "queued" || status === "running") return "warn";
  return "";
}

function renderAgentRunRow(run) {
  return `
    <button class="run-row agent-run-row btn-row ${run.id === selectedAgentRunId ? "selected" : ""}" data-agent-run="${escapeHtml(run.id)}">
      <div>
        <strong>${escapeHtml(run.role)}</strong>
        <div class="row-meta">${escapeHtml(run.missionTitle || run.missionId)} 路 ${formatTime(run.updatedAt)}</div>
      </div>
      <span class="badge ${runStatusClass(run.status)}">${escapeHtml(run.status)}</span>
      <span class="badge">${escapeHtml(run.agent)}</span>
      <span class="row-meta">attempts ${run.attempts}/${run.maxRetries}</span>
      <span class="row-meta">${run.latencyMs ?? "-"}ms</span>
    </button>
  `;
}

function renderChatRunRow(run) {
  return `
    <button class="run-row btn-row" data-run="${run.id}">
      <div>
        <strong>${run.id}</strong>
        <div class="row-meta">${formatTime(run.startedAt)} 路 ${escapeHtml(run.currentStep)}</div>
      </div>
      <span class="badge ${run.status === "waiting_human" ? "warn" : "ok"}">${run.status}</span>
      <span class="badge">${run.route || "-"}</span>
      <span class="row-meta">${run.conversationId}</span>
    </button>
  `;
}

function renderAgentRunDetail(run) {
  const detail = {
    input: run.input,
    output: run.output,
    error: run.error,
  };
  return `
        <div class="agent-run-detail" data-scroll-key="runs:agent-detail">
      <div class="agent-run-meta">
        <span class="badge ${runStatusClass(run.status)}">${escapeHtml(run.status)}</span>
        <span class="badge">${escapeHtml(run.stageKey)}</span>
        <span class="badge">${escapeHtml(run.agent)}</span>
        <span class="badge">attempts ${run.attempts}/${run.maxRetries}</span>
      </div>
      <div class="blueprint-block">
        <strong>${escapeHtml(run.role)}</strong>
        <p>${escapeHtml(run.missionTitle || run.missionId)}</p>
        <p class="muted">started ${formatTime(run.startedAt)} 路 ended ${formatTime(run.endedAt)} 路 ${run.latencyMs ?? "-"}ms</p>
      </div>
      <div class="trace">
        ${(run.logs || []).length ? run.logs.map(renderAgentRunLog).join("") : '<div class="empty">No logs yet.</div>'}
      </div>
      <div class="trace-item">
        <strong>payload</strong>
        <code>${escapeHtml(JSON.stringify(detail, null, 2))}</code>
      </div>
    </div>
  `;
}

function renderAgentRunLog(log) {
  return `
    <div class="trace-item">
      <div>
        <strong>${escapeHtml(log.level || "info")}</strong>
        <span class="row-meta"> 路 ${formatTime(log.at)}</span>
      </div>
      <p>${escapeHtml(log.message)}</p>
    </div>
  `;
}

function renderTickets() {
  const ticketsPager = paginateItems(state.tickets || [], runPages.tickets);
  runPages.tickets = ticketsPager.page;
  return `
    <section class="table-panel">
      <div class="table-toolbar">
        <div>
          <h3>浜哄伐澶勭悊</h3>
          <p class="muted">浣庣疆淇″害銆侀€€娆俱€佸悎鍚屻€佸彂绁ㄣ€佹壙璇虹被闂浼氳繘鍏ヨ繖閲?/p>
        </div>
      </div>
      <div class="rows paged-rows" data-scroll-key="tickets:list">
        ${
          state.tickets.length
            ? ticketsPager.items.map(renderTicket).join("")
            : '<div class="empty">鏆傛棤宸ュ崟</div>'
        }
      </div>
      ${renderPagination("tickets", ticketsPager)}
    </section>
  `;
}

function renderTicket(ticket) {
  return `
    <div class="ticket-row">
      <div>
        <strong>${escapeHtml(ticket.title)}</strong>
        <div class="row-meta">${formatTime(ticket.createdAt)} 路 ${escapeHtml(ticket.reason)}</div>
        <p>${escapeHtml(ticket.customerMessage)}</p>
      </div>
      <div>
        <span class="badge ${ticket.status === "open" ? "warn" : "ok"}">${ticket.status}</span>
        <span class="badge ${ticket.priority === "high" ? "danger" : ""}">${ticket.priority}</span>
        <p class="muted">${escapeHtml(ticket.suggestedReply || "")}</p>
      </div>
      <form class="ticket-form" data-ticket="${ticket.id}">
        <input class="field" name="resolution" placeholder="浜哄伐鍥炲" ${ticket.status !== "open" ? "disabled" : ""} />
        <label class="muted"><input type="checkbox" name="saveToKnowledge" ${ticket.status !== "open" ? "disabled" : ""} /> 娌夋穩涓虹粨鏋勫寲 FAQ</label>
        <button class="btn primary" type="submit" ${ticket.status !== "open" ? "disabled" : ""}>瑙ｅ喅</button>
      </form>
    </div>
  `;
}

function renderKnowledge() {
  const allKnowledgeDocs = state.knowledgeDocuments || [];
  const serviceCards = getCustomerKnowledgeCards();
  const isCustomerScope = knowledgeScope === "customerService";
  const knowledgeDocs = isCustomerScope
    ? getCustomerServiceKnowledgeDocs(knowledgeCategoryFilter)
    : allKnowledgeDocs;
  const knowledgePager = paginateItems(knowledgeDocs, runPages.knowledge);
  runPages.knowledge = knowledgePager.page;
  const editingDoc = allKnowledgeDocs.find((doc) => doc.id === editingKnowledgeId) || null;
  const formDoc = editingDoc || {
    title: "",
    type: "FAQ",
    status: "active",
    source: isCustomerScope ? "customer_service" : "manual",
    question: "",
    answer: "",
    aliases: [],
    tags: isCustomerScope ? ["客服知识", knowledgeCategoryFilter ? `cs:${knowledgeCategoryFilter}` : ""].filter(Boolean) : [],
    content: "",
  };
  return `
    <section class="panel-grid">
      <div class="table-panel">
        <div class="table-toolbar">
          <div>
            <h3>知识库条</h3>
            <p class="muted">沉淀客户真实问法、标准回复和人工处理经验，供 AI 客服检索和生成。</p>
          </div>
        </div>
        <div class="knowledge-scope-bar">
          <button type="button" class="${!isCustomerScope ? "active" : ""}" data-knowledge-scope="all">全部知识</button>
          <button type="button" class="${isCustomerScope ? "active" : ""}" data-knowledge-scope="customerService">智能客服知识库</button>
          ${isCustomerScope ? `
            <span class="knowledge-scope-divider"></span>
            <button type="button" class="${!knowledgeCategoryFilter ? "active" : ""}" data-knowledge-category="">全部分类</button>
            ${serviceCards.map((card) => `
              <button type="button" class="${knowledgeCategoryFilter === card.id ? "active" : ""}" data-knowledge-category="${escapeHtml(card.id)}">
                ${escapeHtml(card.title)} · ${escapeHtml(card.count)}
              </button>
            `).join("")}
          ` : ""}
        </div>
        <div class="rows paged-rows" data-scroll-key="knowledge:list">
          ${knowledgePager.items.map(renderDoc).join("")}
        </div>
        ${renderPagination("knowledge", knowledgePager)}
      </div>
      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>${editingDoc ? "编辑知识" : "新增知识"}</h3>
            <p>${editingDoc ? "修改后会立即影响后续检索和自动回复。" : "用真实客户问题持续补充 FAQ、规则和人工处理经验。"}</p>
          </div>
        </div>
        <form class="form-grid" id="knowledgeForm" data-doc-id="${editingDoc ? escapeHtml(editingDoc.id) : ""}">
          <input class="field wide" name="title" placeholder="标题，可选" value="${escapeHtml(formDoc.title)}" />
          <select class="field" name="type">
            <option ${selectIf(formDoc.type, "FAQ")}>FAQ</option>
            <option ${selectIf(formDoc.type, "Policy")}>Policy</option>
            <option ${selectIf(formDoc.type, "Human Resolution")}>Human Resolution</option>
          </select>
          <select class="field" name="status">
            <option value="active" ${selectIf(formDoc.status, "active")}>启用</option>
            <option value="inactive" ${selectIf(formDoc.status, "inactive")}>停用</option>
          </select>
          <select class="field wide" name="source">
            ${isCustomerScope ? `<option value="customer_service" ${selectIf(formDoc.source, "customer_service")}>智能客服知识库</option>` : ""}
            <option value="manual" ${selectIf(formDoc.source, "manual")}>手动录入</option>
            <option value="human_resolution" ${selectIf(formDoc.source, "human_resolution")}>人工沉淀</option>
          </select>
          <input class="field wide" name="question" placeholder="客户问题，用于精准复用" value="${escapeHtml(formDoc.question)}" />
          <textarea class="field wide compact" name="answer" placeholder="标准回复，客户问题命中时优先返回">${escapeHtml(formDoc.answer)}</textarea>
          <input class="field wide" name="aliases" placeholder="相似问法，用逗号分隔" value="${escapeHtml(joinList(formDoc.aliases))}" />
          <input class="field wide" name="tags" placeholder="标签，用逗号分隔" value="${escapeHtml(joinList(formDoc.tags))}" />
          <textarea class="field wide" name="content" placeholder="补充规则或正文。若已填写客户问题和标准回复，这里可留空。">${escapeHtml(formDoc.content)}</textarea>
          <div class="form-actions wide">
            <button class="btn primary" type="submit">${editingDoc ? "保存修改" : "保存知识条目"}</button>
            ${editingDoc ? '<button class="btn" type="button" id="cancelKnowledgeEdit">取消编辑</button>' : ""}
          </div>
        </form>
      </aside>
    </section>
  `;
}

function renderDoc(doc) {
  const hasStructuredAnswer = doc.question || doc.answer;
  const sourceLabel = doc.source === "human_resolution"
    ? "人工沉淀"
    : (doc.source === "customer_service_blueprint" ? "行业蓝图" : doc.source || "manual");
  const statusLabel = doc.status === "inactive" ? "停用" : "启用";
  return `
    <div class="doc-row">
      <div>
        <strong>${escapeHtml(doc.title)}</strong>
        <div class="row-meta">${escapeHtml(doc.type)} · ${escapeHtml(sourceLabel)} · ${escapeHtml(statusLabel)}${doc.updatedAt ? ` · ${formatTime(doc.updatedAt)}` : ""}</div>
      </div>
      <div class="doc-body">
        ${
          hasStructuredAnswer
            ? `
              <div class="doc-detail"><span>Q</span><p>${escapeHtml(doc.question || "未填写客户问题")}</p></div>
              <div class="doc-detail"><span>A</span><p>${escapeHtml(doc.answer || doc.content || "未填写标准回复")}</p></div>
              ${
                (doc.aliases || []).length
                  ? `<div class="doc-detail"><span></span><p>${(doc.aliases || []).map(escapeHtml).join(" / ")}</p></div>`
                  : ""
              }
            `
            : `<p>${escapeHtml(doc.content)}</p>`
        }
      </div>
      <div class="doc-tags">
        <span class="badge ${doc.status === "inactive" ? "warn" : "ok"}">${escapeHtml(statusLabel)}</span>
        ${(doc.tags || []).map((tag) => `<span class="badge">${escapeHtml(tag)}</span>`).join(" ")}
        <div class="doc-actions">
          ${doc.readOnly
            ? '<span class="badge">只读蓝图</span>'
            : `
              <button class="btn small" type="button" data-edit-doc="${escapeHtml(doc.id)}" ${busy ? "disabled" : ""}>编辑</button>
              <button class="btn small ${doc.status === "inactive" ? "primary" : "warn"}" type="button" data-toggle-doc="${escapeHtml(doc.id)}" ${busy ? "disabled" : ""}>
                ${doc.status === "inactive" ? "启用" : "停用"}
              </button>
            `}
        </div>
      </div>
    </div>
  `;
}

function renderEval() {
  const latest = state.evaluations[0];
  const evalCases = state.evalCases || [];
  const evalPager = paginateItems(evalCases, runPages.eval);
  runPages.eval = evalPager.page;
  const latestResultById = new Map((latest?.results || []).map((item) => [item.id, item]));
  const editingCase = evalCases.find((item) => item.id === editingEvalCaseId) || null;
  const formCase = editingCase || {
    question: "",
    expectedIntent: "general",
    expectedRoute: "auto_reply",
    expectedReplyIncludes: [],
  };
  return `
    <section class="panel-grid">
      <div class="table-panel">
        <div class="table-toolbar">
          <div>
            <h3>璇勬祴</h3>
            <p class="muted">鐢ㄥ浐瀹氶棶棰樻祴璇曟剰鍥俱€佽矾鐢卞拰鍥炲鍏抽敭鍐呭銆傚鎴疯瘯鐐规椂瑕佹墿鍏?50-100 鏉°€?/p>
          </div>
          <button class="btn primary" id="runEval" ${busy ? "disabled" : ""}>杩愯璇勬祴</button>
        </div>
        ${
          latest
            ? `
            <div class="table-toolbar">
              <strong>鏈€杩戜竴娆★細${latest.passed}/${latest.total} 閫氳繃</strong>
              <span class="badge ${latest.passed === latest.total ? "ok" : "warn"}">${Math.round((latest.passed / latest.total) * 100)}%</span>
            </div>
          `
            : ""
        }
        <div class="rows paged-rows" data-scroll-key="eval:list">
          ${evalPager.items.map((item) => renderEvalCase(item, latestResultById.get(item.id))).join("")}
        </div>
        ${renderPagination("eval", evalPager)}
      </div>
      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>${editingCase ? "缂栬緫璇勬祴" : "鏂板璇勬祴"}</h3>
            <p>${editingCase ? "淇敼鍚庨噸鏂拌繍琛岃瘎娴嬶紝缁撴灉浼氭寜鏂版湡鏈涘垽鏂€?" : "鎶婂鎴风湡瀹為棶娉曟矇娣€鎴愬洖褰掓祴璇曪紝闃叉鍚庣画鏀瑰潖銆?"}</p>
          </div>
        </div>
        <form class="form-grid" id="evalCaseForm" data-case-id="${editingCase ? escapeHtml(editingCase.id) : ""}">
          <textarea class="field wide compact" name="question" placeholder="瀹㈡埛闂">${escapeHtml(formCase.question)}</textarea>
          <select class="field" name="expectedIntent">
            <option value="general" ${selectIf(formCase.expectedIntent, "general")}>general</option>
            <option value="pricing" ${selectIf(formCase.expectedIntent, "pricing")}>pricing</option>
            <option value="schedule" ${selectIf(formCase.expectedIntent, "schedule")}>schedule</option>
            <option value="trial" ${selectIf(formCase.expectedIntent, "trial")}>trial</option>
            <option value="teacher" ${selectIf(formCase.expectedIntent, "teacher")}>teacher</option>
            <option value="refund" ${selectIf(formCase.expectedIntent, "refund")}>refund</option>
            <option value="invoice_contract" ${selectIf(formCase.expectedIntent, "invoice_contract")}>invoice_contract</option>
            <option value="risk_sensitive" ${selectIf(formCase.expectedIntent, "risk_sensitive")}>risk_sensitive</option>
          </select>
          <select class="field" name="expectedRoute">
            <option value="auto_reply" ${selectIf(formCase.expectedRoute, "auto_reply")}>auto_reply</option>
            <option value="handoff" ${selectIf(formCase.expectedRoute, "handoff")}>handoff</option>
          </select>
          <input class="field wide" name="expectedReplyIncludes" placeholder="鍥炲蹇呴』鍖呭惈鐨勮瘝锛岀敤閫楀彿鍒嗛殧銆傝浆浜哄伐鍙暀绌恒€?" value="${escapeHtml(joinList(formCase.expectedReplyIncludes))}" />
          <div class="form-actions wide">
            <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>${editingCase ? "淇濆瓨淇敼" : "淇濆瓨璇勬祴鐢ㄤ緥"}</button>
            ${editingCase ? '<button class="btn" type="button" id="cancelEvalEdit">鍙栨秷缂栬緫</button>' : ""}
          </div>
        </form>
      </aside>
    </section>
  `;
}

function renderEvalCase(testCase, result) {
  const includes = testCase.expectedReplyIncludes || [];
  const statusClass = result ? (result.passed ? "ok" : "danger") : "";
  const statusText = result ? (result.passed ? "pass" : "fail") : "ready";
  return `
    <div class="eval-row">
      <div>
        <strong>${escapeHtml(testCase.question)}</strong>
        <div class="row-meta">${escapeHtml(result?.reason || (includes.length ? `鍥炲搴斿寘鍚細${includes.join(" / ")}` : "浠呮鏌ユ剰鍥惧拰璺敱"))}</div>
      </div>
      <span>${escapeHtml(result ? `${result.actualIntent} / ${testCase.expectedIntent}` : testCase.expectedIntent)}</span>
      <span>${escapeHtml(result ? `${result.actualRoute} / ${testCase.expectedRoute}` : testCase.expectedRoute)}</span>
      <span class="badge ${statusClass}">${statusText}</span>
      <div class="eval-actions">
        <button class="btn small" type="button" data-edit-eval="${escapeHtml(testCase.id)}" ${busy ? "disabled" : ""}>缂栬緫</button>
        <button class="btn small warn" type="button" data-delete-eval="${escapeHtml(testCase.id)}" ${busy ? "disabled" : ""}>鍒犻櫎</button>
      </div>
    </div>
  `;
}

function renderDeliveries() {
  const missions = state.missions || [];
  const pack = getSelectedIndustryPack();
  const deliverableMissions = missions.filter((mission) => (
    hasMissionPlanDeliverySurface(mission)
    || (!getMissionPlan(mission) && !isWatchMissionUi(mission) && (mission.delivery?.artifactHasApp || mission.delivery?.outputDir || mission.codeArtifact?.document))
  ));
  const deliveryPager = paginateItems(deliverableMissions, runPages.deliveries);
  runPages.deliveries = deliveryPager.page;
  const toolRuns = (state.toolRuns || []).filter((run) => run.tool === "deploy_app").slice(0, 8);
  return `
    <section class="ops-grid">
      <div class="table-panel">
        <div class="table-toolbar">
          <div>
            <h3>交付产物</h3>
            <p class="muted">客户不需要进文件夹，所有本地预览、公网发布计划、后台入口都在这里查收。</p>
          </div>
          <div class="deliveries-toolbar-meta">
            ${pack ? `<span class="badge muted">${escapeHtml(getIndustryPackDisplayName(pack))}</span>` : ""}
            <span class="badge">${deliverableMissions.length} 项交付</span>
          </div>
        </div>
        <div class="delivery-list paged-rows" data-scroll-key="deliveries:list">
          ${
            deliverableMissions.length
              ? deliveryPager.items.map(renderDeliveryItem).join("")
              : '<div class="empty compact-empty">当前账号暂无交付物。完成任务后，文档、应用、发布计划和后台入口会显示在这里。</div>'
          }
        </div>
        ${renderPagination("deliveries", deliveryPager)}
      </div>
      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>部署工具日志</h3>
            <p>部署、通知、发邮件以后都会写入 toolRuns，方便 CEO/CS Agent 继续跟进。</p>
          </div>
        </div>
        <div class="tool-run-list" data-scroll-key="deliveries:tool-runs">
          ${toolRuns.length ? toolRuns.map(renderToolRunCompact).join("") : '<div class="empty compact-empty">暂无部署工具运行记录</div>'}
        </div>
      </aside>
    </section>
  `;
}

function renderDeliveryItem(mission) {
  if (hasMissionPlanDeliverySurface(mission)) return renderMissionPlanDeliveryItem(mission);
  if (mission.codeArtifact?.document) return renderDocumentDeliveryItem(mission);
  const delivery = mission.delivery || {};
  const deployment = getDeploymentForMission(mission.id) || delivery.deployment || {};
  const appReady = isAppDeliveryReady(mission, delivery);
  const status = deployment.status || (appReady ? "local_ready" : delivery.artifactHasApp ? "reviewing" : delivery.status || "waiting");
  const statusClass = status === "ready_to_deploy" || status === "deployed" ? "ok" : status === "needs_config" || status === "blocked" ? "warn" : "muted";
  const publicUrl = deployment.publicUrl || delivery.publicUrl || "";
  const adminUrl = deployment.adminUrl || delivery.adminUrl || "";
  return `
    <article class="delivery-row">
      <div class="delivery-row-main">
        <div class="delivery-row-head">
          <span class="badge ${statusClass}">${escapeHtml(status)}</span>
          <span class="badge ${delivery.requiresBackend ? "warn" : "muted"}">${escapeHtml(delivery.requiresBackend ? "鍦ㄧ嚎鏀堕泦鐗?" : "鏈湴楠屾敹鐗?")}</span>
          <strong>${escapeHtml(mission.title)}</strong>
        </div>
        <p>${escapeHtml(getActiveMissionRequest(mission) || mission.goal)}</p>
        <div class="delivery-link-grid">
          <div>
            <small>鏈湴棰勮</small>
            ${appReady ? `<a href="${escapeHtml(delivery.appUrl)}" target="_blank" rel="noreferrer">${escapeHtml(delivery.appUrl)}</a>` : "<span>绛夊緟鍥涗釜 Agent 瀹屾垚</span>"}
          </div>
          <div>
            <small>鍏綉璁块棶</small>
            ${publicUrl ? `<a href="${escapeHtml(publicUrl)}" target="_blank" rel="noreferrer">${escapeHtml(publicUrl)}</a>` : "<span>闇€瑕佸湪闆嗘垚涓績閰嶇疆鏈嶅姟鍣ㄥ拰鍩熷悕</span>"}
          </div>
          <div>
            <small>鍙戝竷</small>
            ${deployment.packageUrl ? `<a href="${escapeHtml(deployment.packageUrl)}" target="_blank" rel="noreferrer">${escapeHtml(deployment.packageUrl)}</a>` : "<span>绛夊緟鐢熸垚鍙戝竷</span>"}
          </div>
          <div>
            <small>鍚庡彴鍏ュ彛</small>
            ${adminUrl ? `<a href="${escapeHtml(adminUrl)}" target="_blank" rel="noreferrer">${escapeHtml(adminUrl)}</a>` : "<span>绛夊緟鍙戝竷璁″垝鐢熸垚</span>"}
          </div>
        </div>
        ${renderDeploymentPlan(mission, delivery, deployment)}
        <code>${escapeHtml(delivery.outputDir || deployment.outputDir || "绛夊緟杈撳嚭鐩綍")}</code>
      </div>
      <div class="delivery-row-actions">
        <button class="btn primary" type="button" data-publish-mission="${escapeHtml(mission.id)}" ${busy || !appReady ? "disabled" : ""}>${deployment.id ? "閲嶆柊鐢熸垚鍙戝竷璁″垝" : "鐢熸垚鍏綉鍙戝竷璁″垝"}</button>
        ${appReady ? `<button class="btn" type="button" data-readme-mission="${escapeHtml(mission.id)}">README</button>` : ""}
      </div>
    </article>
  `;
}

function renderDocumentDeliveryItem(mission) {
  const document = mission.codeArtifact?.document || {};
  const emailDelivery = mission.csArtifact?.emailDelivery || {};
  const hasMarkdown = Boolean(document.markdownPath || document.markdownFileName || document.markdownUrl);
  const hasPdf = Boolean(document.pdfPath || document.pdfFileName || document.pdfUrl);
  const status = emailDelivery.status || (hasMarkdown || hasPdf ? "ready" : "waiting");
  const statusClass = status === "completed" ? "ok" : status === "approval_required" || status === "blocked" ? "warn" : status === "failed" ? "danger" : "muted";
  const pdfHref = missionOutputFileUrl(mission.id, document.pdfFileName || document.pdfPath, document.pdfUrl || emailDelivery.attachmentUrl);
  const markdownHref = missionOutputFileUrl(mission.id, document.markdownFileName || document.markdownPath, document.markdownUrl);
  const manifestHref = missionOutputFileUrl(mission.id, document.manifestFileName || document.manifestPath, document.manifestUrl);
  const primaryFormat = chooseDocumentPrimaryFormatUi(mission, document, { markdownHref, pdfHref });
  const primaryHref = primaryFormat === "markdown" ? markdownHref : pdfHref || markdownHref;
  const primaryLabel = primaryFormat === "markdown" ? "鎵撳紑 Markdown" : "鎵撳紑 PDF";
  const markdownAction = `data-document-markdown-mission="${escapeHtml(mission.id)}" data-document-markdown-path="${escapeHtml(markdownHref)}"`;
  const recipients = document.recipients?.length ? document.recipients : emailDelivery.recipients || [];
  return `
    <article class="delivery-row">
      <div class="delivery-row-main">
        <div class="delivery-row-head">
          <span class="badge ${statusClass}">${escapeHtml(status)}</span>
          <span class="badge ok">${escapeHtml(primaryFormat === "markdown" ? "Markdown" : "PDF")}</span>
          <strong>${escapeHtml(document.documentTitle || mission.title)}</strong>
        </div>
        <p>${escapeHtml(getActiveMissionRequest(mission) || mission.goal)}</p>
        <div class="delivery-link-grid">
          <div>
            <small>Markdown</small>
            ${markdownHref ? `<button class="text-action" type="button" ${markdownAction}>${escapeHtml(document.markdownFileName || fileNameFromPath(document.markdownPath) || "鎵撳紑 Markdown")}</button>` : "<span>waiting</span>"}
          </div>
          <div>
            <small>PDF</small>
            ${pdfHref ? `<a href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">${escapeHtml(document.pdfFileName || fileNameFromPath(document.pdfPath))}</a>` : "<span>绛夊緟鐢熸垚</span>"}
          </div>
          <div>
            <small>浜や粯娓呭崟</small>
            ${manifestHref ? `<button class="btn small" type="button" data-manifest-mission="${escapeHtml(mission.id)}" data-manifest-path="${escapeHtml(manifestHref)}">鏌ョ湅娓呭崟</button>` : "<span>绛夊緟娓呭崟</span>"}
          </div>
          <div>
            <small>閭欢鐘舵€?/small>
            <span>${escapeHtml(status)}</span>
          </div>
          <div>
            <small>鏀朵欢浜?/small>
            <span>${escapeHtml(recipients.join(", ") || "鏈瘑鍒?")}</span>
          </div>
        </div>
        <code>${escapeHtml(document.outputDir || "绛夊緟杈撳嚭鐩綍")}</code>
      </div>
      <div class="delivery-row-actions">
        ${primaryHref ? (primaryFormat === "markdown" ? `<button class="btn primary" type="button" ${markdownAction}>${escapeHtml(primaryLabel)}</button>` : `<a class="btn primary" href="${escapeHtml(primaryHref)}" target="_blank" rel="noreferrer">${escapeHtml(primaryLabel)}</a>`) : ""}
        ${markdownHref && pdfHref ? `<a class="btn" href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">PDF 棰勮</a>` : ""}
        ${emailDelivery.status === "approval_required" ? `<button class="btn primary" type="button" data-approve-send="${escapeHtml(mission.id)}">纭鍙戦€?/button>` : ""}
      </div>
    </article>
  `;
}

function deploymentMissingLabel(key) {
  const labels = {
    "server host": "鍙戝竷鏈嶅姟鍦板潃",
    "ssh user": "鍙戝竷璐﹀彿",
    "remote path": "鍙戝竷鐩綍",
    domain: "鍏綉鍩熷悕",
  };
  return labels[key] || key;
}

function renderDeploymentPlan(mission, delivery, deployment) {
  if (!deployment?.id && !deployment?.status) return "";
  const target = deployment.target || {};
  const missing = Array.isArray(target.missing) ? target.missing : [];
  const isReady = deployment.status === "ready_to_deploy" || deployment.status === "deployed";
  const localUrl = deployment.localUrl || delivery.appUrl || "";
  const outputDir = deployment.outputDir || delivery.outputDir || "";
  const targetServer = target.host ? `${target.username ? `${target.username}@` : ""}${target.host}` : "绛夊緟濉啓鏈嶅姟鍣?";
  const targetPath = target.remotePath || "绛夊緟濉啓杩滅▼鐩綍";
  const domain = target.domain || "绛夊緟濉啓鍩熷悕";
  const publicUrl = deployment.publicUrl || "";
  const adminUrl = deployment.adminUrl || "";
  const packageUrl = deployment.packageUrl || "";
  return `
    <div class="deployment-plan ${isReady ? "ready" : "blocked"}">
      <div class="deployment-plan-head">
        <div>
          <span class="badge ${isReady ? "ok" : "warn"}">鍏綉鍙戝竷璁″垝</span>
          <strong>${isReady ? "閰嶇疆宸查綈锛屽彲浠ヨ繘鍏ョ湡瀹為儴缃叉墽琛屻€?" : "璁″垝宸茬敓鎴愶紝浣嗚閰嶇疆鎷︿綇銆?"}</strong>
        </div>
        <button class="btn small" type="button" data-tab-jump="integrations">鍘婚泦鎴愪腑蹇冮厤缃?/button>
      </div>
      <p>
        ${
          isReady
            ? "杩欎竴姝ョ洰鍓嶇敓鎴愮殑鏄彲鎵ц閮ㄧ讲璁″垝锛屼笅涓€姝ュ彲浠ユ帴鐪熷疄 SSH/瀵硅薄瀛樺偍/CDN executor锛屾妸搴旂敤涓婁紶鍒版湇鍔″櫒銆?"
            : "鍙充晶 blocked 鏃ュ織涓嶆槸鎶ラ敊锛岃€屾槸 Deploy Agent 鍙戠幇闆嗘垚涓績缂哄皯鍏綉閮ㄧ讲閰嶇疆锛屾墍浠ユ病鏈夌户缁笂浼犮€?"
        }
      </p>
      <div class="deployment-plan-grid">
        <div>
          <small>鏈湴棰勮</small>
          ${localUrl ? `<a href="${escapeHtml(localUrl)}" target="_blank" rel="noreferrer">${escapeHtml(localUrl)}</a>` : "<span>绛夊緟鏈湴搴旂敤鍏ュ彛</span>"}
        </div>
        <div>
          <small>閮ㄧ讲鐩爣</small>
          <span>${escapeHtml(targetServer)}:${escapeHtml(targetPath)}</span>
        </div>
        <div>
          <small>鍩熷悕瑙勫垝</small>
          <span>${escapeHtml(domain)}</span>
        </div>
        <div>
          <small>鏈湴鍙戝竷</small>
          ${packageUrl ? `<a href="${escapeHtml(packageUrl)}" target="_blank" rel="noreferrer">${escapeHtml(packageUrl)}</a>` : "<span>绛夊緟鐢熸垚</span>"}
        </div>
        <div>
          <small>鍏綉閾炬帴</small>
          ${publicUrl ? `<a href="${escapeHtml(publicUrl)}" target="_blank" rel="noreferrer">${escapeHtml(publicUrl)}</a>` : "<span>濉ソ鍩熷悕鍚庣敓鎴?/span>"}
        </div>
        <div>
          <small>鍚庡彴鍏ュ彛</small>
          ${adminUrl ? `<a href="${escapeHtml(adminUrl)}" target="_blank" rel="noreferrer">${escapeHtml(adminUrl)}</a>` : "<span>濉ソ鍩熷悕鍚庣敓鎴?/span>"}
        </div>
        <div>
          <small>鍙戝竷婧愮洰褰?/small>
          <span>${escapeHtml(outputDir || "绛夊緟杈撳嚭鐩綍")}</span>
        </div>
      </div>
      ${
        missing.length
          ? `
            <div class="deployment-missing">
              <strong>杩樼己杩欎簺閰嶇疆</strong>
              <div>
                ${missing.map((item) => `<span>${escapeHtml(deploymentMissingLabel(item))}</span>`).join("")}
              </div>
            </div>
          `
          : ""
      }
      <ol class="deployment-steps">
        <li>妫€鏌?Code / QA / CS 鍥涗釜 Agent 宸插畬鎴愶紝纭浜х墿鍙氦浠樸€?/li>
        <li>鎶婂彂甯冩簮鐩綍鎵撳寘骞朵笂浼犲埌閮ㄧ讲鐩爣鐩綍</li>
        <li>涓?"${escapeHtml(missionSlugTitle(mission))} 鐢熸垚鍏綉璁块棶璺緞鍜屽悗鍙板叆鍙ｃ€?/li>
        <li>鍚庣画鎺ヤ紒涓氬井淇°€侀偖浠舵垨缇ゆ満鍣ㄤ汉鏃讹紝鎶婂叕缃戦摼鎺ヨ嚜鍔ㄥ彂閫佺粰瀹㈡埛鎴栧憳宸?/li>
      </ol>
    </div>
  `;
}

function missionSlugTitle(mission) {
  return mission?.title || mission?.id || "褰撳墠搴旂敤";
}

function renderToolRunCompact(run) {
  const statusClass = run.status === "ready" || run.status === "completed" ? "ok" : run.status === "blocked" || run.status === "failed" ? "warn" : "muted";
  return `
    <div class="tool-run-card">
      <div>
        <strong>${escapeHtml(run.tool)}</strong>
        <span class="row-meta">${formatTime(run.createdAt)} 路 ${escapeHtml(run.missionId || "workspace")}</span>
      </div>
      <span class="badge ${statusClass}">${escapeHtml(run.status)}</span>
      ${run.error ? `<p>${escapeHtml(run.error)}</p>` : ""}
      ${run.output?.missing?.length ? `<p>缂哄皯閰嶇疆${run.output.missing.map((item) => escapeHtml(deploymentMissingLabel(item))).join(" / ")}</p>` : ""}
    </div>
  `;
}

function renderInbox() {
  const profile = getProfile();
  const email = profile.email || {};
  const inboxItems = state.inboxItems || [];
  const inboxPager = paginateItems(inboxItems, runPages.inbox);
  runPages.inbox = inboxPager.page;
  const scanRuns = (state.toolRuns || []).filter((run) => run.tool === "scan_email").slice(0, 6);
  const scanIntervalText = formatScanInterval(email.scanIntervalMinutes);
  return `
    <section class="ops-grid">
      <div class="table-panel">
        <div class="table-toolbar">
          <div>
            <h3>鍙嶉娴?/h3>
            <p class="muted">CS Agent 浼氬畾鏈熸壂鎻忛偖绠便€佸弽棣堝拰杩愯閿欒锛屾妸 bug / 闇€姹?/ 瀹℃壒鍙樻垚 CEO 鍙淳鍙戜换鍔°€?/p>
          </div>
          <button class="btn primary" type="button" id="scanInbox" ${busy ? "disabled" : ""}>鎵弿閭</button>
        </div>
        <div class="inbox-status-strip">
          <span class="badge ${email.enabled ? "ok" : "warn"}">閭 ${email.enabled ? "宸插惎鐢?" : "鏈惎鐢?"}</span>
          <span class="badge ${email.scanEnabled ? "ok" : "warn"}">鎵弿 ${email.scanEnabled ? "宸插紑鍚?" : "鏈紑鍚?"}</span>
          <span class="badge muted">鍛ㄦ湡 ${escapeHtml(scanIntervalText)}</span>
          <span class="badge muted">${escapeHtml(email.imapHost || "鏈厤缃?IMAP")}</span>
        </div>
        <div class="rows paged-rows" data-scroll-key="inbox:list">
          ${inboxItems.length ? inboxItems.map(renderInboxItem).join("") : '<div class="empty compact-empty">鏆傛棤鍙嶉鏉＄洰銆傞厤缃偖绠卞悗锛屾壂鎻忕粨鏋滀細杩涘叆杩欓噷</div>'}
        </div>
      </div>
      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>鎵弿杩愯</h3>
            <p>姣忔鎵弿閮戒細鐣欎笅 toolRun锛屽け璐ヤ篃浼氳鏄庣己灏戜粈涔堥厤缃?/p>
          </div>
        </div>
        <div class="tool-run-list" data-scroll-key="inbox:scan-runs">
          ${scanRuns.length ? scanRuns.map(renderToolRunCompact).join("") : '<div class="empty compact-empty">鏆傛棤鎵弿杩愯</div>'}
        </div>
      </aside>
    </section>
  `;
}

function renderInboxItem(item) {
  const mission = item.linkedMissionId ? getMissionById(item.linkedMissionId) : null;
  return `
    <div class="inbox-row">
      <div>
        <strong>${escapeHtml(item.subject || "鏃犳爣棰樹俊鎭?")}</strong>
        <div class="row-meta">${escapeHtml(item.source)} 路 ${escapeHtml(item.from || "unknown")} 路 ${formatTime(item.createdAt)}</div>
        <p>${escapeHtml(item.summary || item.body || "")}</p>
        ${item.suggestedAction ? `<small>Craft 寤鸿${escapeHtml(item.suggestedAction)}</small>` : ""}
        ${item.ceoReply ? `<small>CEO 鍒ゆ柇${escapeHtml(item.ceoReply)}</small>` : ""}
        ${mission ? `<small>鍏宠仈 Mission${escapeHtml(mission.title)}</small>` : ""}
      </div>
      <span class="badge">${escapeHtml(item.category)}</span>
      <span class="badge ${item.priority === "high" ? "danger" : "muted"}">${escapeHtml(item.priority || "normal")}</span>
      <span class="badge ${item.status === "new" ? "warn" : "muted"}">${escapeHtml(item.status)}</span>
      <div class="eval-actions">
        ${!item.linkedMissionId ? `<button class="btn small primary" type="button" data-inbox-dispatch="${escapeHtml(item.id)}" ${busy ? "disabled" : ""}>娲惧彂缁?CEO</button>` : ""}
        <button class="btn small" type="button" data-inbox-status="${escapeHtml(item.id)}" data-status="resolved" ${busy ? "disabled" : ""}>鏍囪澶勭悊</button>
        <button class="btn small warn" type="button" data-inbox-status="${escapeHtml(item.id)}" data-status="archived" ${busy ? "disabled" : ""}>褰掓。</button>
      </div>
    </div>
  `;
}

function getLatestWatchRun(watchId) {
  return (
    (state.watchRuns || [])
      .filter((run) => run.watchMissionId === watchId)
      .sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")))[0] || null
  );
}

function getWatchRuns(watchId) {
  return (state.watchRuns || [])
    .filter((run) => run.watchMissionId === watchId)
    .sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")));
}

function getNextWatchRunAt(watch) {
  if (!watch || watch.status === "paused") return "";
  const cadence = watch.cadence || {};
  const value = Math.max(1, Number(cadence.value || 1));
  const unit = String(cadence.unit || "days");
  const multipliers = {
    minutes: 60 * 1000,
    hours: 60 * 60 * 1000,
    days: 24 * 60 * 60 * 1000,
    weeks: 7 * 24 * 60 * 60 * 1000,
  };
  const lastRunMs = Date.parse(watch.lastRunAt || "");
  if (Number.isFinite(lastRunMs) && (unit === "minutes" || unit === "hours")) {
    return new Date(lastRunMs + value * (multipliers[unit] || multipliers.days)).toISOString();
  }
  const [hour, minute] = String(cadence.timeOfDay || "08:00").split(":").map((part) => Number(part || 0));
  const next = new Date();
  next.setHours(Math.max(0, Math.min(23, hour)), Math.max(0, Math.min(59, minute)), 0, 0);
  if (next.getTime() <= Date.now()) next.setTime(next.getTime() + value * (multipliers[unit] || multipliers.days));
  return next.toISOString();
}

function getWatchDeliveryStatus(run) {
  const delivery = run?.report?.delivery || {};
  return delivery.status || (delivery.channel === "workspace" ? "workspace" : "pending");
}

function getWatchDeliveryLabel(run) {
  const status = getWatchDeliveryStatus(run);
  const delivery = run?.report?.delivery || {};
  const channel = delivery.channel || "workspace";
  const provider = delivery.provider || "";
  const labels = {
    delivered: `宸叉帹閫?"${provider || channel}`,
    completed: `宸叉帹閫?"${provider || channel}`,
    workspace: "宸ヤ綔鍙扮暀瀛?",
    blocked: "鎺ㄩ€佽閰嶇疆鎷︽埅",
    failed: "鎺ㄩ€佸け璐?",
    pending: "绛夊緟鎺ㄩ€?",
  };
  return labels[status] || `${status} 路 ${provider || channel}`;
}

function getWatchDeliveryClass(run) {
  const status = getWatchDeliveryStatus(run);
  if (status === "delivered" || status === "completed" || status === "workspace") return "ok";
  if (status === "failed" || status === "blocked") return "danger";
  return "warn";
}

function getWatchLatestFailure(run) {
  if (!run) return "";
  return run.error || run.report?.delivery?.error || "";
}

function formatWatchCadenceText(cadence = {}) {
  const value = Number(cadence.value || 1);
  const unit = cadence.unit || "days";
  const unitLabel = {
    minutes: "鍒嗛挓",
    hours: "灏忔椂",
    days: "澶?",
    weeks: "鍛?",
  }[unit] || unit;
  if (unit === "minutes" || unit === "hours") return `姣?"${value} ${unitLabel}`;
  return `姣?"${value} ${unitLabel} / ${cadence.timeOfDay || "08:00"}`;
}

function renderWatch() {
  const watchMissions = state.watchMissions || [];
  const watchPager = paginateItems(watchMissions, runPages.watch);
  runPages.watch = watchPager.page;
  const watchRuns = (state.watchRuns || []).sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")));
  const selected = watchMissions.find((item) => item.id === selectedWatchId) || watchMissions[0] || null;
  selectedWatchId = selected?.id || null;
  return `
    <section class="watch-console-page">
      <div class="watch-console-main">
        ${selected ? renderEnterpriseWatchBoard(selected) : renderWatchEmptyDashboard()}
      </div>
      <aside class="watch-command-panel">
        ${renderWatchCommandConsole(selected, watchPager, watchRuns)}
      </aside>
    </section>
  `;
}

function getWatchConsoleMetrics(watch = null) {
  const missions = state.watchMissions || [];
  const active = missions.filter((item) => item.status !== "paused").length;
  const run = watch ? getLatestWatchRun(watch.id) : null;
  const report = run?.report || {};
  const items = report.items || [];
  const high = items.filter((item) => item.severity === "high").length;
  const medium = items.filter((item) => item.severity === "medium").length;
  const sourceCount = (state.dataSources || []).length;
  const connectedCount = (state.dataSources || []).filter((item) => /connected|active|ready|ok/i.test(item.status || "")).length;
  return {
    active,
    high,
    attention: high + medium,
    coverage: sourceCount ? `${Math.round((connectedCount / sourceCount) * 100)}%` : "待配置",
    sourceHealth: sourceCount ? `${connectedCount}/${sourceCount}` : "0/0",
    items,
    run,
    report,
  };
}

function renderEnterpriseWatchBoard(watch = {}) {
  const metrics = getWatchConsoleMetrics(watch);
  const nextRunAt = getNextWatchRunAt(watch);
  return `
    <section class="watch-board">
      <div class="watch-board-head">
        <div>
          <h2>早上好，创始人</h2>
          <p>${escapeHtml(watch.goal || watch.watchRule || "这是 CEO 配置的长期监控任务最新结果。")}</p>
        </div>
        <div class="watch-board-actions">
          <button class="date-chip" type="button" data-run-watch="${escapeHtml(watch.id)}">${escapeHtml(formatTime(nextRunAt || new Date().toISOString()).split(" ")[0] || "-")}</button>
          <button class="btn small" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy || watch.status === "paused" ? "disabled" : ""}>刷新数据</button>
        </div>
      </div>
      <div class="watch-kpi-row">
        ${renderWatchKpiCard("监控任务", metrics.active, `运行中 ${metrics.active}`)}
        ${renderWatchKpiCard("高风险", metrics.high, "来自最近一次扫描", "danger")}
        ${renderWatchKpiCard("待关注", metrics.attention, "高风险与中风险合计", "warn")}
        ${renderWatchKpiCard("数据覆盖率", metrics.coverage, "基于已连接数据源", "ok")}
        ${renderWatchKpiCard("数据源健康度", metrics.sourceHealth, "连接状态", "ok")}
      </div>
      ${renderWatchRiskTable(watch, metrics)}
      <div class="watch-analytics-grid">
        ${renderWatchTrendPanel(watch, "输出趋势", "outputCount", "blue")}
        ${renderWatchTrendPanel(watch, "扫描趋势", "scannedCount", "green")}
        ${renderWatchSourceHealthPanel()}
      </div>
      ${renderWatchAgentOverview(watch)}
    </section>
  `;
}

function renderWatchKpiCard(label, value, caption, tone = "") {
  return `
    <article class="watch-kpi-card ${escapeHtml(tone)}">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
      <small>${escapeHtml(caption || "")}</small>
    </article>
  `;
}

function renderWatchRiskTable(watch = {}, metrics = {}) {
  const items = metrics.items || [];
  return `
    <article class="watch-risk-card">
      <div class="subcard-head">
        <h3>老板一屏风险清单 <span>(Top ${escapeHtml(watch.outputLimit || 5)})</span></h3>
        <button class="ghost-link" type="button" data-open-watch-signals="${escapeHtml(watch.id)}">查看全部信号 →</button>
      </div>
      <div class="risk-table">
        <div class="risk-row risk-head">
          <span>优先级</span><span>风险信号</span><span>影响对象</span><span>指标变化</span><span>趋势</span><span>首次发现</span><span>状态</span>
        </div>
        ${items.length ? items.slice(0, Number(watch.outputLimit || 5)).map((item, index) => `
          <div class="risk-row">
            <span><b class="rank-badge ${item.severity === "high" ? "danger" : item.severity === "medium" ? "warn" : "muted"}">${escapeHtml(item.rank || index + 1)}</b></span>
            <span><strong>${escapeHtml(item.title || "Signal")}</strong><small>${escapeHtml(item.reason || "")}</small></span>
            <span>${escapeHtml(item.customer || item.store || item.sourceId || "-")}</span>
            <span><strong>${escapeHtml(item.metricChange || item.evidence || "-")}</strong></span>
            <span>${renderMiniTrend(index, item.severity)}</span>
            <span>${escapeHtml(formatTime(item.detectedAt || metrics.run?.startedAt || watch.lastRunAt || ""))}</span>
            <span>${renderEnterpriseStatus(item.severity || "normal", item.severity === "high" ? "高风险" : item.severity === "medium" ? "中风险" : "低风险")}</span>
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>暂无风险信号</strong><p>最近一次扫描没有命中需要老板处理的异常。</p></div>'}
      </div>
    </article>
  `;
}

function renderMiniTrend(seed = 0, severity = "") {
  const tone = severity === "high" ? "red" : severity === "medium" ? "orange" : "green";
  return `<span class="mini-trend ${tone}" style="--a:${8 + seed * 2}px; --b:${16 + seed}px; --c:${10 + seed * 3}px; --d:${20 - seed}px;"></span>`;
}

function renderWatchTrendPanel(watch = {}, title, field, tone) {
  const series = getWatchTrendSeries(watch, field);
  return `
    <article class="watch-chart-card">
      <div class="subcard-head">
        <h3>${escapeHtml(title)}</h3>
      </div>
      ${series.length ? renderWatchLineChart(series, tone) : '<div class="enterprise-empty-state compact"><strong>鏆傛棤瓒嬪娍</strong><p>鎵弿娆℃暟涓嶈冻鏃朵笉灞曠ず瓒嬪娍銆?/p></div>'}
    </article>
  `;
}

function getWatchTrendSeries(watch = {}, field) {
  const candidates = [
    watch?.trends?.[field],
    watch?.analytics?.trends?.[field],
    watch?.metrics?.trends?.[field],
    watch?.dashboard?.trends?.[field],
  ];
  const configured = candidates.find((item) => Array.isArray(item) && item.length);
  if (configured) {
    return configured.slice(-7).map((item, index) => {
      if (typeof item === "number") return { label: `D${index + 1}`, value: item };
      return {
        label: item.label || item.date || item.day || `D${index + 1}`,
        value: Number(item.value ?? item.count ?? item.amount ?? item[field] ?? 0),
      };
    });
  }
  return getWatchRuns(watch.id).slice(0, 7).reverse().map((run, index) => ({
    label: formatTime(run?.startedAt || run?.createdAt || "") || `D${index + 1}`,
    value: Number(run?.[field] || 0),
  }));
}

function renderWatchLineChart(series = [], tone = "blue") {
  const width = 320;
  const height = 122;
  const padX = 18;
  const padTop = 12;
  const padBottom = 24;
  const values = series.map((item) => Math.max(0, Number(item.value || 0)));
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const spread = Math.max(1, max - min);
  const points = values.map((value, index) => {
    const x = series.length === 1
      ? width / 2
      : padX + ((width - padX * 2) * index) / Math.max(1, series.length - 1);
    const y = padTop + (height - padTop - padBottom) * (1 - (value - min) / spread);
    return { x, y, value, label: series[index]?.label || `D${index + 1}` };
  });
  const path = points.map((point, index) => `${index ? "L" : "M"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const baseY = height - padBottom;
  const area = `${path} L ${points[points.length - 1].x.toFixed(1)} ${baseY} L ${points[0].x.toFixed(1)} ${baseY} Z`;
  const first = points[0];
  const last = points[points.length - 1];
  const delta = last.value - first.value;
  const deltaText = `${delta >= 0 ? "+" : ""}${delta}`;
  return `
    <div class="line-chart ${escapeHtml(tone)}">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="trend line" preserveAspectRatio="none">
        <path class="line-chart-area" d="${area}"></path>
        <path class="line-chart-path" d="${path}"></path>
        ${points.map((point) => `<circle class="line-chart-dot" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.1"><title>${escapeHtml(point.label)}: ${escapeHtml(point.value)}</title></circle>`).join("")}
      </svg>
      <div class="line-chart-summary">
        <strong>${escapeHtml(last.value)}</strong>
        <span class="${delta >= 0 ? "up" : "down"}">${escapeHtml(deltaText)}</span>
      </div>
    </div>
  `;
}

function renderWatchSourceHealthPanel() {
  const sources = state.dataSources || [];
  return `
    <article class="watch-chart-card source-health-card">
      <div class="subcard-head">
        <h3>数据源健康度</h3>
        <span class="soft-pill green">${sources.length ? "已读取配置" : "待配置"}</span>
      </div>
      <div class="source-health-list">
        ${sources.length ? sources.slice(0, 5).map((source) => `
          <div>
            <span class="source-logo source-${escapeHtml(String(source.type || "generic").toLowerCase())}"></span>
            <strong>${escapeHtml(source.name || source.type || "数据源")}</strong>
            ${renderEnterpriseStatus(source.status || "unknown")}
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>没有数据源</strong><p>请在集成中心连接抖音、邮箱、表格或 CRM。</p></div>'}
      </div>
    </article>
  `;
}

function renderWatchAgentOverview(watch = {}) {
  const linkedMission = (state.missions || []).find((mission) => getLinkedWatchMission(mission)?.id === watch.id) || null;
  const stages = linkedMission ? getMissionPlanTasks(linkedMission) : [];
  const agents = agentStages.map((stage) => {
    const task = stages.find((item) => normalizeStageKey(item.stageKey || item.worker || item.agent) === stage.key);
    const status = linkedMission ? getArtifactPhase(linkedMission, stage.key) : (task ? "planned" : "waiting");
    return { stage, task, status };
  });
  return `
    <article class="watch-orchestration-card">
      <div class="subcard-head">
        <h3>AI Orchestration 杩愯姒傝 <span>Agent Team</span></h3>
        <button class="btn small" type="button" data-tab-jump="runs">鏌ョ湅杩愯璇︽儏</button>
      </div>
      <div class="orchestration-flow">
        <div class="orchestration-node ceo-node-mini">${renderWorkerAvatarThumb("ceo", "running")}<strong>CEO Brain</strong><small>DeepSeek-V4-Pro</small>${renderEnterpriseStatus("running", "鎬濊€冧腑")}</div>
        ${agents.map(({ stage, task, status }) => `
          <div class="orchestration-node">
            ${renderWorkerAvatarThumb(stage.key, status)}
            <strong>${escapeHtml(stage.label)}</strong>
            <small>${escapeHtml(task?.goal ? truncateText(task.goal, 24) : stage.role)}</small>
            ${renderEnterpriseStatus(status)}
          </div>
        `).join("")}
      </div>
    </article>
  `;
}

function renderWatchCommandConsole(selected, watchPager, watchRuns = []) {
  {
    const _run = selected ? getLatestWatchRun(selected.id) : null;
    const _report = _run?.report || {};
    const _blockers = selected
      ? [
          ...((state.dataSources || []).length ? [] : [{ type: "source", label: "尚未连接数据源" }]),
          ...(getWatchLatestFailure(_run) ? [{ type: "runtime", label: getWatchLatestFailure(_run) }] : []),
        ]
      : [{ type: "empty", label: "暂无监控任务" }];
    return `
      <section class="command-console-card">
        <div class="console-head">
          <h3>任务控制台</h3>
          <span>实时</span>
        </div>
        <article class="console-message">
          <div><strong>CEO 回复</strong><time>${escapeHtml(formatTime(_run?.startedAt || selected?.createdAt || ""))}</time></div>
          <p>${escapeHtml(_report.summary || selected?.goal || "还没有可展示的监控任务。请在 CEO 工作台用一句话创建。")}</p>
          ${selected ? `<button class="ghost-link" type="button" data-tab-jump="ceo">查看完整蓝图 →</button>` : ""}
        </article>
        <article class="console-section">
          <h4>下一步动作</h4>
          <div class="console-action-list">
            ${(_report.nextActions || []).slice(0, 4).map((item, index) => `<span><i>${escapeHtml(index + 1)}</i>${escapeHtml(item)}</span>`).join("") || '<span><i>1</i>等待下一次扫描生成行动项</span>'}
          </div>
        </article>
        <article class="console-section">
          <h4>配置检查</h4>
          <div class="config-check-list">
            ${_blockers.length ? _blockers.slice(0, 4).map((item) => `<span class="warn"><strong>${escapeHtml(item.label)}</strong>${item.type === "source" ? '<button class="btn small" type="button" data-mission-blocker-action="open_connector" data-blocker-target="data_source_connector" data-blocker-description="当前监控任务需要连接一个明确的数据源。">连接数据源</button>' : item.type === "runtime" ? '<button class="btn small" type="button" data-tab-jump="runs">查看运行错误</button>' : ''}</span>`).join("") : `<span class="ok"><strong>全部正常</strong>${renderEnterpriseStatus("ready", "正常")}</span>`}
          </div>
        </article>
        <article class="console-section">
          <h4>交付资产</h4>
          <div class="asset-action-list">
            ${selected ? `
              <button type="button" data-export-watch-html="${escapeHtml(selected.id)}"><span class="asset-icon report"></span><strong>打开报告</strong><small>查看今日风险报告</small></button>
              <button type="button" data-export-watch="${escapeHtml(selected.id)}"><span class="asset-icon csv"></span><strong>结构化数据</strong><small>查看扫描结果与信号</small></button>
              <button type="button" data-copy-watch="${escapeHtml(selected.id)}"><span class="asset-icon mail"></span><strong>复制简报</strong><small>发送给员工或客户</small></button>
            ` : '<div class="enterprise-empty-state compact"><strong>暂无资产</strong><p>创建监控任务后会显示。</p></div>'}
          </div>
        </article>
        <article class="console-section compact-watch-list">
          <h4>监控任务</h4>
          <div class="compact-watch-rows" data-scroll-key="watch:list">
            ${watchPager.items.length ? watchPager.items.map((watch) => `
              <button class="${selected?.id === watch.id ? "active" : ""}" type="button" data-select-watch="${escapeHtml(watch.id)}">
                <strong>${escapeHtml(truncateText(watch.title || "Watch Mission", 20))}</strong>
                <small>${escapeHtml(formatWatchCadenceText(watch.cadence))}</small>
              </button>
            `).join("") : '<em>暂无监控任务</em>'}
          </div>
          ${renderPagination("watch", watchPager)}
        </article>
      </section>
    `;
  }
  const run = selected ? getLatestWatchRun(selected.id) : null;
  const report = run?.report || {};
  const blockers = selected ? [
    ...((state.dataSources || []).length ? [] : ["灏氭湭杩炴帴鏁版嵁婧?"]),
    ...(getWatchLatestFailure(run) ? [getWatchLatestFailure(run)] : []),
  ] : ["鏆傛棤鐩戞帶浠诲姟"];
  return `
    <section class="command-console-card">
      <div class="console-head">
        <h3>Command Console</h3>
        <span>鈱?/span>
      </div>
      <article class="console-message">
        <div><strong>CEO 鍥炲</strong><time>${escapeHtml(formatTime(run?.startedAt || selected?.createdAt || ""))}</time></div>
        <p>${escapeHtml(report.summary || selected?.goal || "杩樻病鏈夊彲灞曠ず鐨勭洃鎺т换鍔°€傝鍦?CEO 宸ヤ綔鍙扮敤涓€鍙ヨ瘽鍒涘缓銆?")}</p>
        ${selected ? `<button class="ghost-link" type="button" data-tab-jump="ceo">查看完整回图 →</button>` : ""}
      </article>
      <article class="console-section">
        <h4>Next Actions</h4>
        <div class="console-action-list">
          ${(report.nextActions || []).slice(0, 4).map((item, index) => `<span><i>${escapeHtml(index + 1)}</i>${escapeHtml(item)}</span>`).join("") || '<span><i>1</i>绛夊緟涓嬩竴娆℃壂鎻忕敓鎴愯鍔ㄩ」</span>'}
        </div>
      </article>
      <article class="console-section">
        <h4>閰嶇疆妫€鏌?/h4>
        <div class="config-check-list">
          ${blockers.length ? blockers.slice(0, 4).map((item) => `<span class="warn"><strong>${escapeHtml(item)}</strong><button class="btn small" type="button" data-tab-jump="integrations">鍘诲畬鍠?/button></span>`).join("") : `<span class="ok"><strong>鍏ㄩ儴姝ｅ父</strong>${renderEnterpriseStatus("ready", "姝ｅ父")}</span>`}
        </div>
      </article>
      <article class="console-section">
        <h4>Delivery Assets</h4>
        <div class="asset-action-list">
          ${selected ? `
            <button type="button" data-export-watch-html="${escapeHtml(selected.id)}"><span class="asset-icon report"></span><strong>Open Report</strong><small>鎵撳紑浠婃棩椋庨櫓鎶ュ憡</small></button>
            <button type="button" data-export-watch="${escapeHtml(selected.id)}"><span class="asset-icon csv"></span><strong>缁撴瀯鍖栨暟鎹?/strong><small>鏌ョ湅鎵弿缁撴灉涓庝俊鍙?/small></button>
            <button type="button" data-copy-watch="${escapeHtml(selected.id)}"><span class="asset-icon mail"></span><strong>Copy Brief</strong><small>澶嶅埗缁欏憳宸ユ垨瀹㈡埛</small></button>
          ` : '<div class="enterprise-empty-state compact"><strong>鏆傛棤璧勪骇</strong><p>鍒涘缓鐩戞帶浠诲姟鍚庝細鏄剧ず銆?/p></div>'}
        </div>
      </article>
      <article class="console-section compact-watch-list">
        <h4>Watch Missions</h4>
        <div class="compact-watch-rows" data-scroll-key="watch:list">
          ${watchPager.items.length ? watchPager.items.map((watch) => `
            <button class="${selected?.id === watch.id ? "active" : ""}" type="button" data-select-watch="${escapeHtml(watch.id)}">
              <strong>${escapeHtml(truncateText(watch.title || "Watch Mission", 20))}</strong>
              <small>${escapeHtml(formatWatchCadenceText(watch.cadence))}</small>
            </button>
          `).join("") : '<em>鏆傛棤鐩戞帶浠诲姟</em>'}
        </div>
        ${renderPagination("watch", watchPager)}
      </article>
    </section>
  `;
}

function renderIndustryWatchBlueprintPanel() {
  const blueprint = getIndustryWatchBlueprint();
  if (!blueprint) return "";
  const templates = getIndustryWatchTemplates();
  const sources = getIndustryWatchSources();
  const fields = getIndustryOwnerReportFields();
  return `
    <section class="industry-watch-blueprint">
      <div class="industry-watch-head">
        <span class="badge ok">${escapeHtml(getSelectedIndustryPack()?.editionName || "Industry Blueprint")}</span>
        <h3>${escapeHtml(getIndustryWatchBlueprintTitle())}</h3>
        <p>${escapeHtml(blueprint.summary || "把行业关键数据整理成老板每天能执行的一屏清单。")}</p>
      </div>
      <div class="industry-template-grid">
        ${templates.map((template) => `
          <button class="industry-template-card" type="button" data-use-watch-template="${escapeHtml(template.id)}">
            <strong>${escapeHtml(template.title)}</strong>
            <span>${escapeHtml(template.cadence || "按需")}</span>
            <small>${escapeHtml(template.output || "异常、负责人和建议动作")}</small>
          </button>
        `).join("") || '<em>当前行业还没有预设模板</em>'}
      </div>
      <div class="industry-watch-meta">
        <article>
          <h4>需要连接的数据</h4>
          <div class="industry-source-list">
            ${sources.map((source) => `
              <span>
                <strong>${escapeHtml(source.label)}</strong>
                <small>${escapeHtml(source.owner || "负责人")} · ${source.status === "needs_config" ? "需配置" : escapeHtml(source.status || "待确认")}</small>
              </span>
            `).join("") || "<em>暂无数据源边界</em>"}
          </div>
        </article>
        <article>
          <h4>老板看到的字段</h4>
          <div class="industry-field-list">
            ${fields.map((field) => `<span>${escapeHtml(field)}</span>`).join("") || "<em>由 CEO 根据任务生成</em>"}
          </div>
        </article>
      </div>
    </section>
  `;
}

function renderWatchEmptyDashboard() {
  {
    const blueprintPanel = renderIndustryWatchBlueprintPanel();
    return `
      <div class="watch-empty-dashboard">
        <span class="badge warn">需要 CEO 创建</span>
        <h3>还没有长期监控任务</h3>
        <p>不要在这里手动堆配置。选择一个行业蓝图模板后，我会把它填成自然语言需求，仍然交给 CEO 生成 Mission Plan。</p>
        ${blueprintPanel || `
          <div class="watch-example-grid">
            <span>盯什么：客户流失风险</span>
            <span>数据源：集成中心配置的数据源</span>
            <span>频率：每天 08:00</span>
            <span>输出：最多 5 条</span>
          </div>
        `}
        <button class="btn primary" type="button" data-tab-jump="ceo">去 CEO 工作台创建</button>
      </div>
    `;
  }
  return `
    <div class="watch-empty-dashboard">
      <span class="badge warn">CEO required</span>
      <h3>杩樻病鏈夐暱鏈熺洃鎺т换鍔?/h3>
      <p>涓嶈鍦ㄨ繖閲屾墜鍔ㄩ厤缃€傚洖鍒?CEO 宸ヤ綔鍙帮紝鐩存帴璇粹€滄瘡澶╂棭涓?8 鐐瑰府鎴戠湅瀹㈡埛娴佸け椋庨櫓锛屾渶澶氱粰鎴?5 鏉★紝鍙戝埌閭鈥濄€?/p>
      <div class="watch-example-grid">
        <span>鐩粈涔堬細瀹㈡埛娴佸け椋庨櫓</span>
        <span>鏁版嵁婧愶細闆嗘垚涓績閰嶇疆鐨勬暟鎹簮</span>
        <span>棰戠巼锛氭瘡澶?08:00</span>
        <span>杈撳嚭锛氭渶澶?5 鏉?/span>
      </div>
      <button class="btn primary" type="button" data-tab-jump="ceo">鍘?CEO 宸ヤ綔鍙板垱寤?/button>
    </div>
  `;
}

function getCustomerServiceStores() {
  const service = state?.customerService || {};
  const withRuntimeTruth = (store = {}) => {
    const channel = getCustomerServiceChannel(store.platform);
    const online = isCustomerServiceChannelLive(channel);
    const configuredMode = store.aiMode || (store.aiOn === false ? "off" : "auto");
    const realConversationCount = (service.conversations || [])
      .filter((conversation) => conversation.storeId === store.id && isRealCustomerServiceConversation(conversation))
      .length;
    return normalizeCustomerServiceStoreForDisplay({
      ...store,
      online,
      aiMode: online ? configuredMode : "off",
      aiOn: online && configuredMode !== "off",
      conversations: realConversationCount,
    });
  };
  if (Array.isArray(service.stores) && service.stores.length) {
    return service.stores.map(withRuntimeTruth);
  }
  const blueprintStores = getCommerceCustomerServiceBlueprint()?.stores;
  const baseStores = Array.isArray(blueprintStores) && blueprintStores.length
    ? blueprintStores
    : [
        { id: "douyin_orchid", platform: "douyin", platformName: "抖音小店", name: "兰博旗舰店", online: false, aiOn: false, aiMode: "off", conversations: 0 },
        { id: "taobao_lanbo", platform: "taobao", platformName: "淘宝店铺", name: "兰博数码", online: false, aiOn: false, aiMode: "off", conversations: 0 },
        { id: "jd_official", platform: "jd", platformName: "京东店铺", name: "兰博官方店", online: false, aiOn: false, aiMode: "off", conversations: 0 },
        { id: "wechat_life", platform: "wechat", platformName: "企业微信 / 微信客服", name: "Lamboo 企微客服", online: false, aiOn: false, aiMode: "off", conversations: 0 },
        { id: "pdd_select", platform: "pdd", platformName: "拼多多店铺", name: "兰博优选", online: false, aiOn: false, aiMode: "off", conversations: 0 },
        { id: "kuaishou_best", platform: "kuaishou", platformName: "快手小店", name: "兰博优品", online: false, aiOn: false, aiMode: "off", conversations: 0 },
      ];
  return baseStores.map(withRuntimeTruth);
}

function normalizeCustomerServiceStoreForDisplay(store = {}) {
  const platform = String(store.platform || "").trim().toLowerCase();
  const name = cleanDisplayText(store.name || "").trim();
  return {
    ...store,
    name: name || "未命名店铺",
    platformName: customerServicePlatformLabel(platform),
  };
}

function isCustomerServiceChannelLive(channel = null) {
  if (String(channel?.status || "") !== "connected") return false;
  return Boolean(
    channel?.platformVerifiedAt
      || channel?.callbackVerifiedAt
      || channel?.lastHandshakeAt
      || channel?.lastInboundMessageAt
      || channel?.platformHandshakeStatus === "verified",
  );
}

function customerServiceActivityDateKey(value = Date.now()) {
  const parsed = new Date(value || Date.now());
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
}

function getCustomerServiceRealMetrics(stores = []) {
  const service = state?.customerService || {};
  const realConversations = (Array.isArray(service.conversations) ? service.conversations : [])
    .filter(isRealCustomerServiceConversation);
  const realConversationIds = new Set(realConversations.map((conversation) => String(conversation.id || "")));
  const todayKey = customerServiceActivityDateKey();
  const todayConversations = realConversations.filter((conversation) => (
    customerServiceActivityDateKey(conversation.updatedAt || conversation.createdAt) === todayKey
  ));
  const todayDecisions = (Array.isArray(service.aiReplyDecisions) ? service.aiReplyDecisions : [])
    .filter((decision) => (
      realConversationIds.has(String(decision.conversationId || ""))
        && customerServiceActivityDateKey(decision.createdAt || decision.updatedAt) === todayKey
    ));
  const automaticDecisions = todayDecisions.filter((decision) => decision.action === "auto_reply");
  const onlineCount = stores.filter((store) => store.online === true).length;
  const aiCount = stores.filter((store) => store.online === true && store.aiOn === true).length;
  return {
    onlineCount,
    aiCount,
    todayConversationCount: todayConversations.length,
    autoResolutionRate: todayDecisions.length
      ? Math.round((automaticDecisions.length / todayDecisions.length) * 1000) / 10
      : 0,
    autoResolutionSampleSize: todayDecisions.length,
  };
}

function customerServiceKnowledgeCategoryId(doc = {}) {
  if (doc.categoryId) return String(doc.categoryId);
  const tag = (doc.tags || []).find((item) => String(item || "").startsWith("cs:"));
  return tag ? String(tag).slice(3) : "";
}

function isCustomerServiceKnowledgeDoc(doc = {}) {
  return doc.source === "customer_service" || (doc.tags || []).some((tag) => String(tag || "").startsWith("cs:"));
}

function getCustomerServiceBlueprintKnowledgeDocs(categoryId = "") {
  const articles = getCommerceCustomerServiceBlueprint()?.knowledgeArticles || [];
  return articles
    .filter((article) => !categoryId || article.categoryId === categoryId)
    .map((article) => ({
      id: `blueprint_${article.id}`,
      title: article.title,
      type: "Policy",
      status: "active",
      source: "customer_service_blueprint",
      categoryId: article.categoryId,
      question: article.question,
      answer: article.answer,
      aliases: article.sampleQuestions || [],
      tags: article.tags || ["客服知识", `cs:${article.categoryId}`],
      content: article.riskRule || "",
      updatedAt: "",
      readOnly: true,
    }));
}

function getCustomerServiceKnowledgeDocs(categoryId = "") {
  const realDocs = (state?.knowledgeDocuments || [])
    .filter(isCustomerServiceKnowledgeDoc)
    .filter((doc) => !categoryId || customerServiceKnowledgeCategoryId(doc) === categoryId);
  const realCategoryIds = new Set(realDocs.map((doc) => customerServiceKnowledgeCategoryId(doc)).filter(Boolean));
  const blueprintDocs = getCustomerServiceBlueprintKnowledgeDocs(categoryId)
    .filter((doc) => !realCategoryIds.has(doc.categoryId));
  return [...realDocs, ...blueprintDocs];
}

function getCustomerKnowledgeCards() {
  const serviceCards = state?.customerService?.knowledgeCategories;
  const blueprintCards = getCommerceCustomerServiceBlueprint()?.knowledgeCategories;
  const sourceCards = Array.isArray(serviceCards) && serviceCards.length
    ? serviceCards
    : (Array.isArray(blueprintCards) && blueprintCards.length ? blueprintCards : null);
  if (Array.isArray(sourceCards) && sourceCards.length) {
    return sourceCards.map((card) => {
      const docs = getCustomerServiceKnowledgeDocs(card.id).filter((doc) => doc.status !== "inactive");
      const blueprintArticle = (getCommerceCustomerServiceBlueprint()?.knowledgeArticles || [])
        .find((article) => article.categoryId === card.id);
      const examples = docs.length
        ? docs.slice(0, 3).map((doc) => doc.title || doc.question).filter(Boolean)
        : (blueprintArticle?.sampleQuestions || []);
      const detail = docs.length
        ? docs.slice(0, 2).map((doc) => doc.answer || doc.content || doc.question).filter(Boolean).join(" / ")
        : (blueprintArticle?.answer || card.detail);
      return { ...card, count: docs.length || card.count || 0, examples, detail, blueprintArticle };
    });
  }
  return [
    { id: "orders", icon: "order", title: "下单咨询", count: 128, detail: "价格、库存、规格、下单路径和支付说明。" },
    { id: "afterSale", icon: "service", title: "售后问题", count: 156, detail: "换货、维修、补发、发票和售后工单处理规则。" },
    { id: "logistics", icon: "truck", title: "物流问题", count: 98, detail: "发货时效、运单号、签收异常和物流改址。" },
    { id: "product", icon: "product", title: "产品咨询", count: 210, detail: "商品参数、适配场景、套装差异和推荐话术。" },
    { id: "refund", icon: "refund", title: "退款退货", count: 134, detail: "七天无理由、退货地址、退款时效和凭证要求。" },
    { id: "coupon", icon: "gift", title: "优惠活动", count: 86, detail: "优惠券、满减、会员积分和直播间活动规则。" },
  ];
}

function setActiveCustomerServiceConversationId(conversationId = "") {
  activeCustomerServiceConversationId = String(conversationId || "");
  if (activeCustomerServiceConversationId) {
    localStorage.setItem("activeCustomerServiceConversationId", activeCustomerServiceConversationId);
  } else {
    localStorage.removeItem("activeCustomerServiceConversationId");
  }
}

function isRealCustomerServiceConversation(conversation = {}) {
  const service = state?.customerService || {};
  const conversationId = String(conversation.id || "");
  const messages = Array.isArray(service.messages) ? service.messages : [];
  const conversationMessages = messages.filter((message) => String(message.conversationId || "") === conversationId);
  const isSystemOnlyWecomEvent = (message = {}) => (
    /\bkf_account_auth_change\b/i.test(String(message.text || message.content || ""))
  );
  const haystack = [
    conversation.id,
    conversation.customerName,
    conversation.externalConversationId,
    conversation.channel,
    conversation.source,
  ].map((value) => String(value || "").toLowerCase()).join(" ");
  if (
    conversation.demo === true
    || conversation.mock === true
    || conversation.sample === true
    || conversation.seed === true
    || /(^|[_\s:-])(demo|mock|sample|seed|debug)([_\s:-]|$)/i.test(haystack)
    || /production_core|history_preserve|manual_dup|cs_regression|webhook_thread_regression|dy_thread_ui|ui_ascii|ui_pass/i.test(haystack)
    || /^cs_conv_(douyin_orchid|taobao_lanbo|jd_official|wechat_life|pdd_select|kuaishou_best)$/i.test(conversationId)
  ) {
    return false;
  }

  const hasOfficialCustomerMessage = conversationMessages.some((message) => {
    const source = String(message.source || "");
    if (isSystemOnlyWecomEvent(message)) return false;
    return /(wecom|wechat).*sync_msg|wechat_customer_sync_msg|customer_sync_msg|official.*sync/i.test(source)
      || /(wecom|wechat|official|platform|customer)_?callback/i.test(source);
  });
  if (hasOfficialCustomerMessage) return true;

  const hasVerifiedWebhookMessage = conversationMessages.some((message) => (
    /(callback|webhook|sync_msg)/i.test(String(message.source || ""))
    && !isSystemOnlyWecomEvent(message)
    && !/(regression|debug|demo|mock|sample|seed)/i.test(String(conversation.externalConversationId || ""))
    && !containsMojibakeText(message.text || message.content || "")
  ));
  return hasVerifiedWebhookMessage;
}

function getCustomerServiceConversationsForStore(storeId) {
  const conversations = state?.customerService?.conversations || [];
  return conversations
    .filter((conversation) => conversation.storeId === storeId && isRealCustomerServiceConversation(conversation))
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
}

function getCustomerServiceConversation(storeId) {
  const conversations = getCustomerServiceConversationsForStore(storeId);
  const active = conversations.find((conversation) => (
    conversation.id === activeCustomerServiceConversationId && conversation.status !== "closed"
  ));
  if (active) return active;
  const fallback = conversations.find((conversation) => conversation.status !== "closed")
    || conversations[0]
    || null;
  if (fallback && activeCustomerServiceConversationId !== fallback.id) {
    setActiveCustomerServiceConversationId(fallback.id);
  }
  if (!fallback && activeCustomerServiceConversationId) {
    setActiveCustomerServiceConversationId("");
  }
  return fallback;
}

function isTechnicalCustomerIdentifier(value = "") {
  const text = String(value || "").trim();
  if (!text) return true;
  if (containsMojibakeText(text)) return true;
  if (/^(external|internal|customer|user|openid|unionid|wxid|kf|cs|debug|regression|test)[\w:.-]*$/i.test(text)) return true;
  return /^[a-z0-9]+(?:[_:-][a-z0-9]+){1,}$/i.test(text) && !/[^\x00-\x7F]/.test(text);
}

function customerServicePlatformCustomerLabel(store = {}, conversation = {}) {
  const platform = String(store.platform || conversation.platform || "").toLowerCase();
  return {
    wechat: "企微客户",
    douyin: "抖音客户",
    taobao: "淘宝客户",
    jd: "京东客户",
    pdd: "拼多多客户",
    kuaishou: "快手客户",
  }[platform] || "客户会话";
}

function isGenericCustomerServiceName(name = "", store = {}, conversation = {}) {
  const raw = String(name || "").trim();
  if (!raw) return true;
  const base = customerServicePlatformCustomerLabel(store, conversation);
  return raw === base
    || /^(企微|微信|抖音|淘宝|京东|拼多多|快手)?客户(?:会话)?(?:\s*\d+)?$/i.test(raw);
}

function formatCustomerServiceConversationName(conversation = {}, store = {}, options = {}) {
  const rawName = String(conversation.customerName || "").trim();
  if (rawName && !isTechnicalCustomerIdentifier(rawName) && !isGenericCustomerServiceName(rawName, store, conversation)) return rawName;
  const base = customerServicePlatformCustomerLabel(store, conversation);
  if (options.withIndex && Number.isFinite(options.index)) {
    return `${base} ${String(options.index + 1).padStart(2, "0")}`;
  }
  return base;
}

function customerServiceConversationAvatarLabel(conversation = {}, store = {}, options = {}) {
  const displayName = formatCustomerServiceConversationName(conversation, store, options);
  const index = Number.isFinite(options.index) ? options.index : -1;
  if (index >= 0 && isGenericCustomerServiceName(conversation.customerName, store, conversation)) {
    return String(index + 1).padStart(2, "0");
  }
  return displayName.slice(0, 2) || "客";
}

function customerServiceConversationAvatarTone(conversation = {}, index = 0) {
  const seed = String(conversation.externalConversationId || conversation.id || index);
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return `tone-${hash % 6}`;
}

function renderCustomerServiceCustomerAvatar(conversation = {}, store = {}, options = {}) {
  const avatarUrl = String(conversation.customerAvatar || conversation.avatar || conversation.customerProfile?.avatar || "").trim();
  const avatarLabel = customerServiceConversationAvatarLabel(conversation, store, options);
  const avatarTone = customerServiceConversationAvatarTone(conversation, Number.isFinite(options.index) ? options.index : 0);
  if (avatarUrl) {
    return `<span class="cs-conversation-avatar image"><img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(formatCustomerServiceConversationName(conversation, store, options))}" loading="lazy" referrerpolicy="no-referrer" /></span>`;
  }
  return `<span class="cs-conversation-avatar ${escapeHtml(avatarTone)}">${escapeHtml(avatarLabel)}</span>`;
}

function renderCustomerServiceMessageAvatar(conversation = {}, store = {}, options = {}) {
  const avatarUrl = String(conversation.customerAvatar || conversation.avatar || conversation.customerProfile?.avatar || "").trim();
  const avatarLabel = customerServiceConversationAvatarLabel(conversation, store, options);
  const avatarTone = customerServiceConversationAvatarTone(conversation, Number.isFinite(options.index) ? options.index : 0);
  if (avatarUrl) {
    return `<span class="cs-avatar image"><img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(formatCustomerServiceConversationName(conversation, store, options))}" loading="lazy" referrerpolicy="no-referrer" /></span>`;
  }
  return `<span class="cs-avatar ${escapeHtml(avatarTone)}">${escapeHtml(avatarLabel)}</span>`;
}

function formatCustomerServiceMessageTime(value) {
  if (!value) return "";
  try {
    return new Date(value).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function getCustomerMessages(storeId, conversationId = "") {
  const service = state?.customerService || {};
  const conversation = conversationId
    ? getCustomerServiceConversationsForStore(storeId).find((item) => item.id === conversationId)
    : getCustomerServiceConversation(storeId);
  const serviceMessages = Array.isArray(service.messages)
    ? service.messages.filter((message) => {
        if (conversation?.id) return message.conversationId === conversation.id;
        return false;
      })
    : [];
  if (serviceMessages.length) {
    return serviceMessages.map((message) => ({
      ...message,
      role: message.role || "customer",
      text: message.text || message.content || "",
      time: message.time || formatCustomerServiceMessageTime(message.createdAt),
    }));
  }
  const defaults = {
    douyin_orchid: [
      { role: "customer", text: "我的订单什么时候发货？", time: "10:21" },
      { role: "agent", text: "您好！您的订单已于今天 10:18 打包完成，预计今日 18:00 前由圆通快递发出，运单号：YT9876543210987，您可以点击查看物流详情。", time: "10:21" },
      { role: "customer", text: "这个商品有现货吗？", time: "10:22" },
      { role: "agent", text: "这款商品目前有现货，您可以放心下单。我们会尽快为您安排发货。", time: "10:22" },
      { role: "customer", text: "不想要了，可以退货吗？", time: "10:23" },
      { role: "agent", text: "可以的。本店支持 7 天无理由退货。请在订单签收后 7 天内提交退货申请，保持商品和包装完整即可。", time: "10:23" },
      { role: "customer", text: "有优惠券可以用吗？", time: "10:24" },
      { role: "agent", text: "目前店铺有以下优惠活动：满 99 减 10、关注店铺领 5 元券，会员日可享双倍积分。", time: "10:24" },
    ],
  };
  return [];
}

function saveCustomerMessages(storeId, messages) {
  customerServiceMessages = { ...customerServiceMessages, [storeId]: messages };
  localStorage.setItem("customerServiceMessages", JSON.stringify(customerServiceMessages));
}

function customerServiceAiModeLabel(mode) {
  return {
    off: "人工接管",
    draft: "AI 草稿",
    auto: "AI 自动",
    auto_high_confidence: "高置信自动",
  }[mode || "auto"] || "AI 自动";
}

function getCustomerServiceConversationSignals(conversation = null) {
  const service = state?.customerService || {};
  const conversationId = String(conversation?.id || "");
  const byConversation = (item) => item && String(item.conversationId || "") === conversationId;
  const newestFirst = (items) => items.slice().sort((a, b) => (
    String(b.createdAt || b.updatedAt || "").localeCompare(String(a.createdAt || a.updatedAt || ""))
  ));
  const tickets = newestFirst((Array.isArray(service.tickets) ? service.tickets : []).filter(byConversation));
  const decisions = newestFirst((Array.isArray(service.aiReplyDecisions) ? service.aiReplyDecisions : []).filter(byConversation));
  const qualityReviews = newestFirst((Array.isArray(service.qualityReviews) ? service.qualityReviews : []).filter(byConversation));
  const sentimentEvents = newestFirst((Array.isArray(service.sentimentEvents) ? service.sentimentEvents : []).filter(byConversation));
  const latestTicket = tickets[0] || null;
  const latestDecision = decisions[0] || null;
  const latestQuality = qualityReviews[0] || null;
  const latestSentiment = sentimentEvents[0] || null;
  const isHighRisk = latestTicket?.priority === "high"
    || latestDecision?.riskLevel === "high"
    || latestSentiment?.riskLevel === "high"
    || conversation?.status === "escalated";
  const isEscalated = conversation?.status === "escalated" || Boolean(latestTicket && latestTicket.status !== "resolved");
  return {
    tickets,
    latestTicket,
    latestDecision,
    latestQuality,
    latestSentiment,
    isHighRisk,
    isEscalated,
  };
}

function customerServiceRiskLabel(signals = {}) {
  if (signals.isEscalated && signals.latestTicket?.priority === "high") return "高风险已转人工";
  if (signals.isEscalated) return "已转人工跟进";
  if (signals.latestDecision?.riskLevel === "medium") return "中风险待观察";
  return "";
}

async function updateCustomerServiceAi(storeId, aiOn, aiMode = null) {
  const mode = aiMode || (aiOn ? "auto" : "off");
  const payload = await api(`/api/customer-service/stores/${encodeURIComponent(storeId)}/ai`, {
    method: "PATCH",
    body: JSON.stringify({ aiOn: mode !== "off", aiMode: mode }),
  });
  updateFromPayload(payload);
  return payload;
}

async function executeCustomerServiceQuickAction(storeId, action) {
  const conversation = getCustomerServiceConversation(storeId);
  const payload = await api(`/api/customer-service/actions/${encodeURIComponent(action)}`, {
    method: "POST",
    body: JSON.stringify({
      storeId,
      conversationId: conversation?.id || "",
      source: "workspace_operator",
    }),
  });
  updateFromPayload(payload);
  return payload;
}

async function sendCustomerServiceMessage(storeId, text) {
  const conversation = getCustomerServiceConversation(storeId);
  const payload = await api("/api/customer-service/messages", {
    method: "POST",
    body: JSON.stringify({
      storeId,
      conversationId: conversation?.id || "",
      text,
      source: "workspace_operator",
    }),
  });
  updateFromPayload(payload);
  return payload;
}

function getCustomerServiceChannel(platform) {
  const platformKey = String(platform || "").trim().toLowerCase();
  return (state?.customerService?.channels || []).find((channel) => channel.platform === platformKey || channel.id === platformKey) || null;
}

function customerServiceChannelStatus(channel = null) {
  const status = String(channel?.status || "needs_auth");
  const platform = String(channel?.platform || channel?.id || "").trim().toLowerCase();
  const syncState = channel?.wecomSync || {};
  const platformVerified = Boolean(
    channel?.platformVerifiedAt
      || channel?.callbackVerifiedAt
      || channel?.lastHandshakeAt
      || channel?.platformHandshakeStatus === "verified"
  );
  const hasInboundMessage = Boolean(channel?.lastInboundMessageAt);
  const lastSuccessfulSyncAt = String(syncState.status || "") === "completed" ? String(syncState.lastSyncedAt || syncState.lastSyncAt || "") : "";
  const healthySince = [String(channel?.lastInboundMessageAt || ""), lastSuccessfulSyncAt].sort().pop() || "";
  const hasSuccessfulSync = Boolean(lastSuccessfulSyncAt && !syncState.lastSyncErrorAt);
  const hasRecentCallbackFailure = Boolean(channel?.lastCallbackFailureAt && (!healthySince || String(channel.lastCallbackFailureAt) > healthySince));
  const hasRecentSyncFailure = Boolean(syncState.lastSyncErrorAt && (!healthySince || String(syncState.lastSyncErrorAt) > healthySince));
  if (status === "configured" || status === "connected") {
    if (platform === "wechat") {
      if (hasRecentSyncFailure) return { tone: "warn", label: "同步失败" };
      if (hasRecentCallbackFailure) return { tone: "warn", label: "回调失败" };
      if (hasInboundMessage || hasSuccessfulSync) return { tone: "ok", label: "真实消息已接入" };
      if (platformVerified) return { tone: "warn", label: "等待真实消息" };
      return { tone: "warn", label: "本地通过" };
    }
    return { tone: "ok", label: status === "connected" ? "已接通" : "已配置" };
  }
  if (status === "disabled") return { tone: "muted", label: "已停用" };
  return { tone: "warn", label: "需连接" };
}

function customerServiceWechatConnectionCopy(channel = null) {
  const platformVerified = Boolean(
    channel?.platformVerifiedAt
      || channel?.callbackVerifiedAt
      || channel?.lastHandshakeAt
      || channel?.platformHandshakeStatus === "verified"
  );
  const lastInboundMessageAt = String(channel?.lastInboundMessageAt || "").trim();
  const lastCallbackFailureAt = String(channel?.lastCallbackFailureAt || "").trim();
  const lastCallbackFailureCode = String(channel?.lastCallbackFailureCode || "").trim();
  const lastCallbackFailureMessage = String(channel?.lastCallbackFailureMessage || "").trim();
  const syncState = channel?.wecomSync || {};
  const lastSyncErrorAt = String(syncState.lastSyncErrorAt || "").trim();
  const lastSyncErrorCode = String(syncState.lastSyncErrorCode || "").trim();
  const lastSyncErrorMessage = String(syncState.lastSyncErrorMessage || "").trim();
  const lastSuccessfulSyncAt = String(syncState.status || "") === "completed" ? String(syncState.lastSyncedAt || syncState.lastSyncAt || "") : "";
  const healthySince = [lastInboundMessageAt, lastSuccessfulSyncAt].sort().pop() || "";
  if (lastInboundMessageAt || lastSuccessfulSyncAt) {
    const syncCount = Number(syncState.lastSyncCount || 0);
    return {
      ready: true,
      label: "真实消息已接入",
      text: syncCount > 0
        ? `系统已通过企业微信回调触发 sync_msg 拉取真实客户消息，最近同步 ${syncCount} 条，时间：${healthySince}。`
        : `企业微信回调与 sync_msg 主动同步均正常，最近同步时间：${healthySince}。`,
    };
  }
  if (lastSyncErrorAt) {
    return {
      ready: false,
      label: "同步失败",
      text: `企业微信主动同步失败：${lastSyncErrorCode || lastSyncErrorMessage || "同步失败"}（${lastSyncErrorAt}）。${lastSyncErrorMessage || "请确认 API Secret、Token、EncodingAESKey 和当前回调 URL 都是最新配置。"}`,
    };
  }
  if (lastCallbackFailureAt) {
    return {
      ready: false,
      label: "回调失败",
      text: `系统最近收到企业微信回调，但处理失败：${lastCallbackFailureCode || lastCallbackFailureMessage || "回调失败"}（${lastCallbackFailureAt}）。请确认企业微信后台和 lamboo 里保存的是同一组 URL、Token、EncodingAESKey。`,
    };
  }
  if (platformVerified) {
    return {
      ready: false,
      label: "等待真实消息",
      text: "企业微信后台 URL 验证已通过，但系统还没有收到真实客户消息。请确认该客服账号已交给 API 管理/机器人接待，并用真实客户从接入链接发一条消息。",
    };
  }
  return {
    ready: false,
    label: "等待后台保存",
    text: "本地参数校验通过后，还需要把回调 URL、Token 和 EncodingAESKey 填到企业微信后台并保存。",
  };
}

function customerServicePlatformLabel(platform) {
  const labels = {
    douyin: "抖音 / 抖店",
    taobao: "淘宝 / 天猫",
    jd: "京东",
    wechat: "企业微信 / 微信客服",
    pdd: "拼多多",
    kuaishou: "快手小店",
  };
  return labels[String(platform || "").trim().toLowerCase()] || platform || "平台";
}

const customerServiceSecretFieldNames = new Set(["clientSecret", "accessToken", "refreshToken", "token", "secret", "encodingAesKey"]);

function isCustomerServiceMaskedSecret(value) {
  const raw = String(value || "").trim();
  return raw === "<configured>" || raw === "[secret-ref]" || /^[*•]{6,}$/.test(raw);
}

function isCustomerServiceCorruptedSecretValue(value) {
  const raw = String(value || "").trim();
  return raw === "[object Object]"
    || raw === "[object HTMLInputElement]"
    || raw === "[object File]"
    || raw === "[object FormData]";
}

function customerServiceInputValue(field, value) {
  if (customerServiceSecretFieldNames.has(field.name)) {
    if (!value || typeof value === "object" || isCustomerServiceMaskedSecret(value) || isCustomerServiceCorruptedSecretValue(value)) return "";
  }
  return value || "";
}

function customerServiceInputPlaceholder(field, value) {
  if (customerServiceSecretFieldNames.has(field.name) && value) return "已保存；留空则不修改";
  return field.placeholder || "";
}

function customerServiceChannelFields(channel = {}) {
  const config = channel.config || {};
  const platform = String(channel.platform || channel.id || "").trim().toLowerCase();
  const required = Array.isArray(channel.configRequired) && channel.configRequired.length
    ? channel.configRequired
    : (channel.adapter?.requiredConfigByMode?.[config.mode || (platform === "wechat" ? "wecom_callback" : "webhook")] || ["storeId", "secret"]);
  const fieldMeta = {
    mode: {
      label: "连接方式",
      type: "select",
      options: platform === "wechat" ? ["wecom_callback", "webhook", "official_api"] : ["webhook", "official_api"],
      optionLabels: platform === "wechat"
        ? {
            wecom_callback: "企业微信回调 + sync_msg 自动拉取",
            webhook: "通用 JSON Webhook",
            official_api: "仅官方 API（后续扩展）",
          }
        : {
            webhook: "通用 Webhook",
            official_api: "官方 API",
          },
      help: platform === "wechat"
        ? "选择企业微信回调即可；sync_msg 是收到企微回调后由 lamboo 自动调用的官方拉消息接口，不需要单独选择。"
        : "Webhook 适合先接平台回调；official_api 用于后续官方接口拉取。",
    },
    enabled: { label: "启用渠道", type: "checkbox" },
    storeId: { label: platform === "wechat" ? "内部店铺 ID" : "店铺 ID", placeholder: platform === "wechat" ? "例如：wechat_customer_service" : "例如 douyin_orchid 或平台店铺 ID" },
    externalStoreId: { label: platform === "wechat" ? "企微客服账号 ID" : "平台店铺外部 ID", placeholder: platform === "wechat" ? "可填 open_kfid，留空也可先接回调" : "服务商后台显示的 shopId / storeId" },
    accountLabel: { label: "账号备注", placeholder: platform === "wechat" ? "例如：企业微信测试客服" : "例如：兰博官方旗舰店" },
    corpId: { label: "企业 ID / CorpID", placeholder: "企业微信管理后台可复制 CorpID" },
    appId: { label: "AppID", placeholder: "微信平台 AppID，可选" },
    openKfid: { label: "客服账号 ID", placeholder: "接入链接 /kfid/ 后面的那串，例如 kfcddf144b65f62d0b5" },
    appKey: { label: "App Key", placeholder: "服务商开放平台 App Key" },
    clientId: { label: "Client ID", placeholder: "OAuth Client ID" },
    clientSecret: { label: "Client Secret", type: "password", placeholder: "保存后只显示已配置" },
    accessToken: { label: "Access Token", type: "password", placeholder: "保存后只显示已配置" },
    refreshToken: { label: "Refresh Token", type: "password", placeholder: "保存后只显示已配置" },
    token: { label: platform === "wechat" ? "回调 Token" : "Webhook Token", type: "password", placeholder: platform === "wechat" ? "企微后台填写并同步到这里" : "平台回调 token" },
    secret: { label: platform === "wechat" ? "企业微信 API Secret" : "Webhook Secret", type: "password", placeholder: platform === "wechat" ? "用于主动拉取消息，可先留空" : "用于 HMAC-SHA256 验签" },
    encodingAesKey: { label: "EncodingAESKey", type: "password", placeholder: platform === "wechat" ? "企微后台生成的 43 位 EncodingAESKey" : "微信类平台可选" },
    officialApiBaseUrl: { label: "API Base URL", placeholder: "可选，留空使用默认官方地址" },
  };
  const optionalFields = platform === "wechat"
    ? ["openKfid", "externalStoreId", "accountLabel", "secret", "officialApiBaseUrl"]
    : ["externalStoreId", "accountLabel", "officialApiBaseUrl"];
  return ["mode", "enabled", ...new Set([...required, ...optionalFields])].map((name) => ({
    name,
    required: required.includes(name),
    ...(fieldMeta[name] || { label: name }),
  }));
}

function customerServiceConnectionStepIndex(session = null) {
  const step = String(session?.step || "intro");
  if (step === "authorize") return 2;
  if (step === "select_store") return 4;
  if (step === "verify") return 5;
  if (step === "complete") return 5;
  return 1;
}

function renderCustomerServiceConnectionSteps(session = null) {
  const active = customerServiceConnectionStepIndex(session);
  const labels = ["开始", "平台授权", "确认授权", "选择店铺", "自动检测"];
  return `
    <ol class="cs-connect-steps" aria-label="连接进度">
      ${labels.map((label, index) => {
        const stepNumber = index + 1;
        const stateClass = active >= stepNumber ? (active === stepNumber ? "active" : "done") : "";
        return `<li class="${stateClass}"><span>${active > stepNumber ? "✓" : stepNumber}</span><small>${escapeHtml(label)}</small></li>`;
      }).join("")}
    </ol>
  `;
}

function renderCustomerServiceConnectionCopy(label, value, name = "") {
  if (!value) return "";
  return `
    <div class="cs-connect-copy">
      <span>${escapeHtml(label)}</span>
      <code>${escapeHtml(value)}</code>
      <button class="btn small" type="button" data-cs-copy-value="${escapeHtml(value)}" data-cs-copy-name="${escapeHtml(name || label)}">复制</button>
    </div>
  `;
}

function renderCustomerServiceAdvancedConfig(channel, platform, status, statusText) {
  const config = channel.config || {};
  const fields = customerServiceChannelFields(channel);
  const isWechat = String(platform || "").trim().toLowerCase() === "wechat";
  return `
    <details class="cs-connect-advanced" data-detail-id="customer-service-channel:${escapeHtml(platform)}:advanced">
      <summary>高级手动接入 <span>仅供技术人员使用</span></summary>
      <form class="cs-connect-advanced-form" data-cs-channel-form="${escapeHtml(platform)}">
        <div class="cs-channel-fields">
          ${fields.map((field) => {
            const value = config[field.name];
            if (field.type === "checkbox") {
              return `
                <label class="cs-channel-check">
                  <input type="checkbox" name="${escapeHtml(field.name)}" ${checkedIf(value !== false)} />
                  <span>${escapeHtml(field.label)}</span>
                </label>
              `;
            }
            if (field.type === "select") {
              const options = field.options || [];
              return `
                <label class="cs-channel-field">
                  <span>${escapeHtml(field.label)}${field.required ? " *" : ""}</span>
                  <select class="field" name="${escapeHtml(field.name)}">
                    ${options.map((option) => `<option value="${escapeHtml(option)}" ${String(value || (isWechat ? "wecom_callback" : "webhook")) === option ? "selected" : ""}>${escapeHtml(field.optionLabels?.[option] || option)}</option>`).join("")}
                  </select>
                  ${field.help ? `<small>${escapeHtml(field.help)}</small>` : ""}
                </label>
              `;
            }
            return `
              <label class="cs-channel-field">
                <span>${escapeHtml(field.label)}${field.required ? " *" : ""}</span>
                <input class="field" name="${escapeHtml(field.name)}" type="${escapeHtml(field.type || "text")}" value="${escapeHtml(customerServiceInputValue(field, value))}" placeholder="${escapeHtml(customerServiceInputPlaceholder(field, value))}" autocomplete="off" />
              </label>
            `;
          }).join("")}
        </div>
        <div class="skill-config-status ${status.tone === "ok" ? "ok" : "warn"}">
          ${customerServiceChannelModal?.saving ? '<span class="spinner"></span>' : ""}
          <span>${escapeHtml(statusText)}</span>
        </div>
        <div class="modal-actions">
          ${isWechat ? `<button class="btn" type="button" data-cs-wecom-sync="${escapeHtml(platform)}" ${customerServiceChannelModal?.saving ? "disabled" : ""}>主动同步消息</button>` : ""}
          <button class="btn primary" type="submit" ${customerServiceChannelModal?.saving ? "disabled" : ""}>保存高级配置并测试</button>
        </div>
      </form>
    </details>
  `;
}

function renderCustomerServiceConnectionIntro(platform, channel, stores) {
  const status = customerServiceChannelStatus(channel);
  const selectedStoreId = customerServiceChannelModal?.storeId || stores[0]?.id || "";
  return `
    <section class="cs-connect-intro">
      <div class="cs-connect-owner-summary">
        <span class="cs-connect-owner-icon">${renderCustomerPlatformIcon(platform)}</span>
        <div>
          <strong>${status.tone === "ok" ? "渠道已连接，可重新检测或更新授权" : "一键连接官方渠道"}</strong>
          <p>lamboo 会自动创建回调、保存凭证并检测消息通道；平台没有开放一键授权时，会给出逐步引导，不会伪造连接成功。</p>
        </div>
      </div>
      <div class="cs-connect-facts">
        <article><small>预计用时</small><strong>约 2–3 分钟</strong></article>
        <article><small>需要人员</small><strong>店铺或企业管理员</strong></article>
        <article><small>数据归属</small><strong>仅当前工作区可见</strong></article>
      </div>
      <div class="cs-connect-permissions">
        <strong>授权后可以做什么</strong>
        <ul>
          <li>接收真实客户消息并进入客服工作台</li>
          <li>在权限允许时读取订单、物流和售后上下文</li>
          <li>发送客服回复；高风险操作仍需人工确认</li>
        </ul>
      </div>
      ${stores.length ? `
        <label class="cs-channel-field cs-connect-store-select">
          <span>先连接哪家店铺</span>
          <select class="field" data-cs-connect-store>
            ${stores.map((store) => `<option value="${escapeHtml(store.id)}" ${store.id === selectedStoreId ? "selected" : ""}>${escapeHtml(store.name)} · ${escapeHtml(store.platformName || customerServicePlatformLabel(platform))}</option>`).join("")}
          </select>
        </label>
      ` : `
        <div class="cs-connect-empty-store">
          <strong>无需提前创建店铺</strong>
          <span>官方授权成功后会自动读取可管理店铺；如果平台暂未开放一键授权，下一步只需补充店铺名称。</span>
        </div>
      `}
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-close-cs-channel-config>取消</button>
        <button class="btn primary" type="button" data-cs-connect-start="${escapeHtml(platform)}">
          ${status.tone === "ok" ? "重新连接并检测" : "开始连接"}
        </button>
      </div>
    </section>
  `;
}

function renderCustomerServiceGuidedConnection(platform, session, credentials, stores) {
  const isWechat = platform === "wechat";
  const selectedStoreId = session.selectedStoreIds?.[0] || customerServiceChannelModal?.storeId || stores[0]?.id || "";
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge warn">引导接入</span>
        <h4>${isWechat ? "请企业微信管理员完成后台配置" : `请在${escapeHtml(customerServicePlatformLabel(platform))}后台添加消息回调`}</h4>
        <p>${isWechat
          ? "当前账号尚未配置企业微信服务商扫码授权。lamboo 已安全生成回调参数，管理员只需复制到企业微信后台。"
          : "当前平台应用尚未开通官方 OAuth。lamboo 已生成安全回调参数，管理员完成平台配置后会自动检测真实握手。"}</p>
      </div>
      <form class="cs-connect-guide-form" data-cs-connect-guide-form="${escapeHtml(session.id)}">
        ${stores.length ? `
          <label class="cs-channel-field">
            <span>本次连接的店铺</span>
            <select class="field" name="storeId">
              ${stores.map((store) => `<option value="${escapeHtml(store.id)}" ${store.id === selectedStoreId ? "selected" : ""}>${escapeHtml(store.name)}</option>`).join("")}
            </select>
          </label>
        ` : `
          <label class="cs-channel-field">
            <span>店铺名称 *</span>
            <input class="field" name="storeName" value="" placeholder="例如：品牌官方店" autocomplete="off" required />
            <small>只用于当前工作区显示；平台店铺 ID 会在授权或回调确认后自动补齐。</small>
          </label>
        `}
        ${isWechat ? `
          <label class="cs-channel-field">
            <span>企业 ID / CorpID *</span>
            <input class="field" name="corpId" value="" placeholder="在企业微信「我的企业 / 企业信息」复制" autocomplete="off" />
          </label>
          <label class="cs-channel-field">
            <span>微信客服账号 ID</span>
            <input class="field" name="openKfid" value="" placeholder="可稍后自动识别；也可填写接入链接 /kfid/ 后的 ID" autocomplete="off" />
          </label>
          <label class="cs-channel-field">
            <span>API Secret（可稍后补充）</span>
            <input class="field" name="secret" type="password" value="" placeholder="用于主动同步消息；保存后只显示已配置" autocomplete="off" />
          </label>
        ` : ""}
        <div class="cs-connect-generated">
          <strong>复制下面参数到平台后台</strong>
          ${renderCustomerServiceConnectionCopy("回调 URL", session.callbackUrl, "回调 URL")}
          ${renderCustomerServiceConnectionCopy(isWechat ? "Token" : "Webhook Secret", isWechat ? credentials?.token : credentials?.secret, isWechat ? "Token" : "Webhook Secret")}
          ${isWechat ? renderCustomerServiceConnectionCopy("EncodingAESKey", credentials?.encodingAesKey, "EncodingAESKey") : ""}
          ${!credentials ? `
            <p class="cs-connect-once-note">安全参数已在首次打开时展示并保存在服务端。如尚未复制，请点击“重新生成连接参数”。</p>
            <button class="btn small" type="button" data-cs-connect-restart="${escapeHtml(platform)}">重新生成连接参数</button>
          ` : ""}
        </div>
        <div class="cs-connect-guide-steps">
          <span><b>1</b> 打开平台后台的消息回调 / API 接收消息</span>
          <span><b>2</b> 粘贴上面的 URL 与安全参数并保存</span>
          <span><b>3</b> 回到这里点击检测，lamboo 会验证真实平台握手</span>
        </div>
        <div class="modal-actions cs-connect-actions">
          <a class="btn" href="${escapeHtml(session.provider?.docsUrl || "#")}" target="_blank" rel="noreferrer">查看官方说明</a>
          <button class="btn primary" type="submit" ${customerServiceChannelModal?.saving ? "disabled" : ""}>
            ${customerServiceChannelModal?.saving ? "正在检测..." : "我已完成配置，开始检测"}
          </button>
        </div>
      </form>
    </section>
  `;
}

function renderCustomerServiceOfficialAuthorization(session) {
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge ok">官方授权</span>
        <h4>${escapeHtml(session.provider?.ownerAction || "使用官方平台账号授权")}</h4>
        <p>登录和扫码都在官方平台完成。lamboo 不会看到你的平台密码，只接收授权结果和被允许的访问令牌。</p>
      </div>
      <div class="cs-connect-permission-card">
        <div><small>需要</small><strong>${escapeHtml(session.provider?.administrator || "平台管理员")}</strong></div>
        <div><small>预计</small><strong>${escapeHtml(session.provider?.estimate || "约 2 分钟")}</strong></div>
        <ul>${(session.provider?.permissions || []).map((permission) => `<li>${escapeHtml(permission)}</li>`).join("")}</ul>
      </div>
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-close-cs-channel-config>稍后再说</button>
        <a class="btn primary" href="${escapeHtml(session.authorizationUrl)}">前往官方平台登录 / 扫码</a>
      </div>
    </section>
  `;
}

function renderCustomerServiceConnectionVerification(session) {
  const verification = session.verification || {};
  const waiting = session.status === "waiting_platform";
  return `
    <section class="cs-connect-stage cs-connect-verification">
      <div class="cs-connect-radar ${waiting ? "searching" : ""}">
        <span>${waiting ? '<i class="spinner"></i>' : "✓"}</span>
      </div>
      <h4>${waiting ? "正在等待平台确认" : "正在检查连接"}</h4>
      <p>${escapeHtml(verification.message || "lamboo 会检查本地配置、官方授权、回调握手和店铺归属。")}</p>
      <div class="cs-connect-checks">
        <span class="${verification.localConfigReady ? "ok" : ""}">配置完整</span>
        <span class="${verification.platformVerified ? "ok" : ""}">平台已确认</span>
        <span class="${session.selectedStoreIds?.length ? "ok" : ""}">店铺已绑定</span>
      </div>
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-cs-connect-back>返回检查配置</button>
        <button class="btn primary" type="button" data-cs-connect-verify="${escapeHtml(session.id)}" ${customerServiceChannelModal?.saving ? "disabled" : ""}>立即重新检测</button>
      </div>
    </section>
  `;
}

function renderCustomerServiceConnectionStoreSelection(session) {
  const selected = new Set(session.selectedStoreIds || []);
  return `
    <section class="cs-connect-stage">
      <div class="cs-connect-stage-head">
        <span class="badge ok">授权成功</span>
        <h4>选择要交给 lamboo 管理的店铺</h4>
        <p>只勾选当前工作区需要管理的店铺。没有被选择的店铺不会读取消息或数据。</p>
      </div>
      <form data-cs-connect-store-form="${escapeHtml(session.id)}">
        <div class="cs-connect-store-grid">
          ${(session.stores || []).map((store) => `
            <label>
              <input type="checkbox" name="storeIds" value="${escapeHtml(store.id)}" ${checkedIf(selected.has(store.id) || session.stores.length === 1)} />
              ${renderCustomerPlatformIcon(session.platform)}
              <span><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.externalStoreId || "平台已授权")}</small></span>
            </label>
          `).join("")}
        </div>
        <div class="modal-actions cs-connect-actions">
          <button class="btn" type="button" data-close-cs-channel-config>稍后选择</button>
          <button class="btn primary" type="submit">确认店铺并自动检测</button>
        </div>
      </form>
    </section>
  `;
}

function renderCustomerServiceConnectionComplete(session, channel) {
  const selectedNames = (session.stores || [])
    .filter((store) => (session.selectedStoreIds || []).includes(store.id))
    .map((store) => store.name);
  return `
    <section class="cs-connect-stage cs-connect-complete">
      <div class="cs-connect-success">${lineIcon(`<path d="m7 12 3 3 7-7"></path><circle cx="12" cy="12" r="9"></circle>`)}</div>
      <span class="badge ok">连接完成</span>
      <h4>${escapeHtml(customerServicePlatformLabel(session.platform))} 已连接</h4>
      <p>${escapeHtml(selectedNames.length ? `已绑定：${selectedNames.join("、")}` : "官方授权、店铺归属和消息通道均已通过检测。")}</p>
      <div class="cs-connect-checks">
        <span class="ok">账号授权</span><span class="ok">店铺绑定</span><span class="ok">消息通道</span>
      </div>
      <div class="modal-actions cs-connect-actions">
        <button class="btn" type="button" data-cs-connect-verify="${escapeHtml(session.id)}">再次检测</button>
        <button class="btn primary" type="button" data-close-cs-channel-config>完成</button>
      </div>
    </section>
  `;
}

function renderCustomerServiceChannelModal() {
  if (!customerServiceChannelModal) return "";
  const platform = String(customerServiceChannelModal.platform || "").trim().toLowerCase();
  const channel = getCustomerServiceChannel(platform) || { platform, config: { mode: "webhook", enabled: true } };
  const isWechat = platform === "wechat";
  const status = customerServiceChannelModal.status || customerServiceChannelStatus(channel);
  const wechatConnectionCopy = isWechat ? customerServiceWechatConnectionCopy(channel) : null;
  const statusText = customerServiceChannelModal.statusText || (
    status.tone === "ok"
      ? (isWechat ? wechatConnectionCopy.text : "渠道配置可用；真实平台状态以最近一次授权或回调握手为准。")
      : "优先使用一键连接；技术参数只放在下方高级手动接入。"
  );
  const session = customerServiceChannelModal.session || null;
  const stores = (state.customerService?.stores || []).filter((store) => store.platform === platform);
  let content = renderCustomerServiceConnectionIntro(platform, channel, stores);
  if (session?.status === "select_store" || session?.step === "select_store") {
    content = renderCustomerServiceConnectionStoreSelection(session);
  } else if (session?.status === "connected" || session?.step === "complete") {
    content = renderCustomerServiceConnectionComplete(session, channel);
  } else if (session?.status === "waiting_platform" || session?.step === "verify") {
    content = renderCustomerServiceConnectionVerification(session);
  } else if (session?.strategy === "official_oauth" && session?.authorizationUrl) {
    content = renderCustomerServiceOfficialAuthorization(session);
  } else if (session?.strategy === "guided_setup") {
    content = renderCustomerServiceGuidedConnection(platform, session, customerServiceChannelModal.credentials, stores);
  }
  return `
    <div class="modal-backdrop" data-close-cs-channel-config>
      <article class="readme-modal cs-channel-modal cs-connect-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(customerServicePlatformLabel(platform))} 连接向导">
        <div class="readme-modal-head">
          <div class="cs-channel-modal-title">
            ${renderCustomerPlatformIcon(platform)}
            <div>
              <span class="badge ${status.tone === "ok" ? "ok" : "warn"}">${escapeHtml(status.label || "待连接")}</span>
              <h3>连接 ${escapeHtml(customerServicePlatformLabel(platform))}</h3>
              <p>登录或扫码由官方平台完成；授权结果只绑定当前 lamboo 账号与工作区。</p>
            </div>
          </div>
          <button class="btn small" type="button" data-close-cs-channel-config>关闭</button>
        </div>
        <div class="readme-modal-body cs-channel-config-body">
          ${renderCustomerServiceConnectionSteps(session)}
          ${customerServiceChannelModal.statusText ? `
            <div class="skill-config-status ${customerServiceChannelModal.status?.tone === "ok" ? "ok" : "warn"}">
              ${customerServiceChannelModal.saving ? '<span class="spinner"></span>' : ""}
              <span>${escapeHtml(customerServiceChannelModal.statusText)}</span>
            </div>
          ` : ""}
          ${content}
          ${renderCustomerServiceAdvancedConfig(channel, platform, status, statusText)}
        </div>
      </article>
    </div>
  `;
}

function renderCustomerServiceStoreModal() {
  if (!customerServiceStoreModal) return "";
  const platform = customerServiceStoreModal.platform || "douyin";
  const statusText = customerServiceStoreModal.statusText || "新增后会进入待连接状态，保存后可以继续配置平台授权。";
  const platforms = [
    ["douyin", "抖音 / 抖店"],
    ["taobao", "淘宝 / 天猫"],
    ["jd", "京东"],
    ["wechat", "企业微信 / 微信客服"],
    ["pdd", "拼多多"],
    ["kuaishou", "快手小店"],
  ];
  return `
    <div class="modal-backdrop" data-close-cs-store-modal>
      <article class="readme-modal cs-store-modal" role="dialog" aria-modal="true" aria-label="添加客服店铺">
        <div class="readme-modal-head">
          <div class="cs-channel-modal-title">
            ${renderCustomerPlatformIcon(platform)}
            <div>
              <span class="badge warn">新店铺</span>
              <h3>添加客服店铺</h3>
              <p>接入后可独立控制 AI 自动客服、人工接管和渠道授权。</p>
            </div>
          </div>
          <button class="btn small" type="button" data-close-cs-store-modal>关闭</button>
        </div>
        <form class="readme-modal-body cs-channel-config-body" data-cs-store-form>
          <div class="cs-channel-fields">
            <label class="cs-channel-field">
              <span>平台 *</span>
              <select class="field" name="platform" data-cs-store-platform>
                ${platforms.map(([value, label]) => `<option value="${escapeHtml(value)}" ${platform === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
              </select>
            </label>
            <label class="cs-channel-field">
              <span>店铺名称 *</span>
              <input class="field" name="name" type="text" value="${escapeHtml(customerServiceStoreModal.name || "")}" placeholder="例如：兰博官方旗舰店" autocomplete="off" />
            </label>
            <label class="cs-channel-field">
              <span>平台店铺 ID</span>
              <input class="field" name="externalStoreId" type="text" value="${escapeHtml(customerServiceStoreModal.externalStoreId || "")}" placeholder="可后续在授权配置里补充" autocomplete="off" />
            </label>
            <label class="cs-channel-check">
              <input type="checkbox" name="aiOn" ${checkedIf(customerServiceStoreModal.aiOn !== false)} />
              <span>默认开启 AI 自动客服</span>
            </label>
          </div>
          <div class="skill-config-status ${customerServiceStoreModal.statusTone || "warn"}">
            ${customerServiceStoreModal.saving ? '<span class="spinner"></span>' : ""}
            <span>${escapeHtml(statusText)}</span>
          </div>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-cs-store-modal>取消</button>
            <button class="btn primary" type="submit" ${customerServiceStoreModal.saving ? "disabled" : ""}>保存店铺</button>
          </div>
        </form>
      </article>
    </div>
  `;
}

function renderCustomerServiceKnowledgeModal() {
  if (!customerServiceKnowledgeModal) return "";
  const cards = getCustomerKnowledgeCards();
  const item = cards.find((card) => card.id === customerServiceKnowledgeModal.id) || cards[0];
  if (!item) return "";
  const defaultDetails = {
    orders: "客户可以在商品页选择规格后直接下单，支持平台内可用的支付方式。遇到支付失败时，先确认库存、地址和平台支付状态，再引导客户重新提交订单。",
    afterSale: "先安抚客户并收集订单号、问题照片或视频、收货状态，再创建售后工单。涉及赔付、投诉、差评威胁或平台介入时必须转人工。",
    logistics: "查询发货时效、运单号和签收状态。若出现延迟、改址、拒收或丢件风险，先说明当前状态，再给出下一步处理方式。",
    product: "基于商品参数、适用场景、库存和规格差异回答客户问题；不确定时生成草稿并提醒客服确认。",
    refund: "根据平台规则说明退款退货条件、凭证要求、退货地址和预计到账时间；高金额或争议订单转人工审核。",
    coupon: "优先查询当前店铺活动、优惠券、满减、会员积分和直播间规则；没有活动时给出礼貌说明和替代建议。",
  };
  const defaultExamples = {
    orders: ["这个怎么下单？", "可以开发票吗？", "支持哪些支付方式？"],
    afterSale: ["收到后不合适怎么办？", "保修多久？", "缺件可以补发吗？"],
    logistics: ["什么时候发货？", "运单号是多少？", "能改收货地址吗？"],
    product: ["这个有现货吗？", "哪个规格适合我？", "主要卖什么？"],
    refund: ["可以退货吗？", "退款多久到账？", "退货地址在哪里？"],
    coupon: ["今天有优惠吗？", "有没有券？", "会员有什么活动？"],
  };
  const article = item.blueprintArticle
    || (getCommerceCustomerServiceBlueprint()?.knowledgeArticles || []).find((entry) => entry.categoryId === item.id)
    || null;
  const examples = Array.isArray(article?.sampleQuestions) && article.sampleQuestions.length
    ? article.sampleQuestions
    : (Array.isArray(item.examples) && item.examples.length ? item.examples : (defaultExamples[item.id] || ["客户问题示例", "售前咨询示例", "售后处理示例"]));
  const title = repairMojibakeText(item.title || "知识库详情");
  const repairedDetail = repairMojibakeText(item.detail || "");
  const detail = repairedDetail && !containsMojibakeText(repairedDetail)
    ? repairedDetail
    : (article?.answer || defaultDetails[item.id] || "暂无详情");
  const riskRule = repairMojibakeText(article?.riskRule || "");
  const cleanExamples = examples
    .map((example) => repairMojibakeText(example))
    .map((example, index) => (containsMojibakeText(example) ? examples[index] : example));
  const count = Number.isFinite(Number(item.count)) ? Number(item.count) : 0;
  return `
    <div class="modal-backdrop" data-close-cs-knowledge-modal>
      <article class="readme-modal cs-knowledge-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)} 知识库详情">
        <div class="readme-modal-head">
          <div class="cs-channel-modal-title">
            <span class="cs-knowledge-modal-icon">${renderCustomerKnowledgeIcon(item.icon)}</span>
            <div>
              <span class="badge ok">${escapeHtml(count)} 条知识</span>
              <h3>${escapeHtml(title)}</h3>
              <p>这类知识会先进入 RAG 检索，再交给 DeepSeek 生成客服回复。</p>
            </div>
          </div>
          <button class="btn small" type="button" data-close-cs-knowledge-modal>关闭</button>
        </div>
        <div class="readme-modal-body cs-knowledge-modal-body">
          <section>
            <strong>当前策略</strong>
            <p>${escapeHtml(detail)}</p>
          </section>
          <section>
            <strong>典型客户问题</strong>
            <div class="cs-knowledge-examples">
              ${cleanExamples.map((example) => `<span>${escapeHtml(example)}</span>`).join("")}
            </div>
          </section>
          <section>
            <strong>自动回复边界</strong>
            <p>${escapeHtml(riskRule || "低风险问题可自动回复；涉及金额、投诉、差评威胁、平台介入或信息不确定时转人工。")}</p>
          </section>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-cs-knowledge-modal>关闭</button>
            <button class="btn primary" type="button" data-cs-open-knowledge-page>打开知识库</button>
          </div>
        </div>
      </article>
    </div>
  `;
}

async function saveCustomerServiceStore(form) {
  const formData = new FormData(form);
  const body = {
    platform: String(formData.get("platform") || "douyin"),
    name: String(formData.get("name") || "").trim(),
    externalStoreId: String(formData.get("externalStoreId") || "").trim(),
    aiOn: form.querySelector('[name="aiOn"]')?.checked !== false,
  };
  customerServiceStoreModal = {
    ...body,
    saving: true,
    statusTone: "warn",
    statusText: "正在创建店铺...",
  };
  render();
  try {
    const payload = await api("/api/customer-service/stores", {
      method: "POST",
      body: JSON.stringify(body),
    });
    updateFromPayload(payload);
    selectedCustomerStoreId = payload.store?.id || selectedCustomerStoreId;
    localStorage.setItem("selectedCustomerStoreId", selectedCustomerStoreId);
    customerServiceStoreModal = null;
  } catch (error) {
    customerServiceStoreModal = {
      ...body,
      saving: false,
      statusTone: "warn",
      statusText: error.message || "店铺创建失败，请检查名称和平台。",
    };
  }
  render();
}

async function saveCustomerServiceChannelConfig(form) {
  const platform = form.dataset.csChannelForm || customerServiceChannelModal?.platform || "";
  const formData = new FormData(form);
  const body = {};
  const corruptedSecretFields = [];
  for (const [key, value] of formData.entries()) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (customerServiceSecretFieldNames.has(key)) {
      if (!raw || isCustomerServiceMaskedSecret(raw)) continue;
      if (isCustomerServiceCorruptedSecretValue(raw)) {
        corruptedSecretFields.push(key);
        continue;
      }
    }
    if (!raw) continue;
    body[key] = raw;
  }
  body.enabled = form.querySelector('[name="enabled"]')?.checked !== false;
  if (
    String(platform || "").trim().toLowerCase() === "wechat"
    && String(body.mode || "wecom_callback").trim().toLowerCase() === "wecom_callback"
    && body.encodingAesKey
    && !/^[A-Za-z0-9_-]{43}$/.test(String(body.encodingAesKey || ""))
  ) {
    customerServiceChannelModal = {
      ...(customerServiceChannelModal || {}),
      platform,
      saving: false,
      status: { tone: "warn", label: "保存失败" },
      statusText: `EncodingAESKey 必须是企业微信后台生成的 43 位字符串；当前读取到 ${String(body.encodingAesKey || "").length} 位。`,
    };
    render();
    return;
  }
  if (corruptedSecretFields.length) {
    customerServiceChannelModal = {
      ...(customerServiceChannelModal || {}),
      platform,
      saving: false,
      status: { tone: "warn", label: "保存失败" },
      statusText: "密钥字段读取异常，请重新打开配置窗口后手动填写企业微信后台的真实字符串。",
    };
    render();
    return;
  }
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    platform,
    saving: true,
    status: { tone: "warn", label: "测试中" },
    statusText: "正在保存配置并测试连接...",
  };
  render();
  try {
    const saved = await api(`/api/customer-service/channels/${encodeURIComponent(platform)}/config`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    updateFromPayload(saved);
    const tested = await api(`/api/customer-service/channels/${encodeURIComponent(platform)}/test`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    updateFromPayload(tested);
    const result = tested.result || {};
    const refreshedChannel = getCustomerServiceChannel(platform);
    const refreshedStatus = customerServiceChannelStatus(refreshedChannel);
    const isWechat = String(platform || "").trim().toLowerCase() === "wechat";
    const platformVerified = Boolean(
      refreshedChannel?.platformVerifiedAt
        || refreshedChannel?.callbackVerifiedAt
        || refreshedChannel?.lastHandshakeAt
        || refreshedChannel?.platformHandshakeStatus === "verified"
    );
    const wechatConnectionCopy = isWechat ? customerServiceWechatConnectionCopy(refreshedChannel) : null;
    customerServiceChannelModal = {
      platform,
      saving: false,
      status: refreshedStatus,
      statusText: isWechat
        ? (result.message || wechatConnectionCopy.text)
        : (result.message || (platform === "wechat"
          ? "企微回调配置已保存，本地验签参数完整。请继续到企业微信后台保存回调 URL；后台保存通过后才会接收真实消息。"
          : "连接配置已保存，Adapter 本地校验通过。")),
    };
  } catch (error) {
    const result = error.result || {};
    const invalid = Array.isArray(error.invalid) ? error.invalid : (Array.isArray(result.invalid) ? result.invalid : []);
    const details = error.details || result.details || {};
    const missing = Array.isArray(error.missing) ? error.missing : (Array.isArray(result.missing) ? result.missing : []);
    const invalidText = invalid.length
      ? invalid.map((key) => details[key] || key).join(" / ")
      : "";
    customerServiceChannelModal = {
      platform,
      saving: false,
      status: { tone: "warn", label: "需补配置" },
      statusText: invalidText
        ? invalidText
        : missing.length
        ? `还缺：${missing.join(" / ")}`
        : (result.message || error.message || "连接测试未通过，请检查配置。"),
    };
  }
  render();
}

function updateCustomerServiceConnectionFromPayload(payload = {}, fallback = {}) {
  updateFromPayload(payload);
  if (!payload.state && payload.customerService) {
    state.customerService = payload.customerService;
  }
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    ...fallback,
    platform: payload.session?.platform || fallback.platform || customerServiceChannelModal?.platform || "",
    session: payload.session || fallback.session || customerServiceChannelModal?.session || null,
    saving: false,
  };
}

async function startCustomerServiceConnection(platform = "", options = {}) {
  const storeSelect = document.querySelector("[data-cs-connect-store]");
  const candidateStoreId = String(options.storeId || storeSelect?.value || customerServiceChannelModal?.storeId || "").trim();
  const storedPlatformStores = (state.customerService?.stores || []).filter((store) => store.platform === platform);
  const storeId = storedPlatformStores.some((store) => store.id === candidateStoreId) ? candidateStoreId : "";
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    platform,
    storeId,
    saving: true,
    status: { tone: "warn", label: "正在准备" },
    statusText: "正在为当前账号和工作区创建安全连接事务...",
  };
  render();
  try {
    const payload = await api("/api/customer-service/connections/start", {
      method: "POST",
      body: JSON.stringify({ platform, storeId }),
    });
    updateCustomerServiceConnectionFromPayload(payload, {
      platform,
      storeId,
      credentials: payload.credentials || null,
      status: { tone: "warn", label: payload.session?.strategy === "official_oauth" ? "等待授权" : "等待配置" },
      statusText: "",
    });
    customerServiceChannelModal.credentials = payload.credentials || null;
  } catch (error) {
    customerServiceChannelModal = {
      ...(customerServiceChannelModal || {}),
      platform,
      storeId,
      saving: false,
      status: { tone: "warn", label: "无法开始" },
      statusText: error.message || "连接事务创建失败，请稍后重试。",
    };
  }
  render();
}

async function verifyCustomerServiceConnection(sessionId = "", configuration = null) {
  if (!sessionId) return;
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    saving: true,
    status: { tone: "warn", label: "自动检测" },
    statusText: "正在检查配置、官方授权、回调握手和店铺归属...",
  };
  render();
  try {
    const payload = await api(`/api/customer-service/connections/${encodeURIComponent(sessionId)}/verify`, {
      method: "POST",
      body: JSON.stringify(configuration ? { configuration } : {}),
    });
    updateCustomerServiceConnectionFromPayload(payload, {
      status: { tone: payload.session?.status === "connected" ? "ok" : "warn", label: payload.session?.status === "connected" ? "已连接" : "等待平台" },
      statusText: payload.result?.message || "",
    });
  } catch (error) {
    if (error.state || error.customerService) updateFromPayload(error);
    if (!error.state && error.customerService) state.customerService = error.customerService;
    customerServiceChannelModal = {
      ...(customerServiceChannelModal || {}),
      platform: error.session?.platform || customerServiceChannelModal?.platform || "",
      session: error.session || customerServiceChannelModal?.session || null,
      saving: false,
      status: { tone: "warn", label: "还需一步" },
      statusText: error.result?.message || error.message || "尚未检测到平台确认，请检查后台配置。",
    };
  }
  render();
  scheduleCustomerServiceConnectionPolling();
}

async function submitCustomerServiceGuidedConnection(form) {
  const sessionId = form.dataset.csConnectGuideForm || customerServiceChannelModal?.session?.id || "";
  const formData = new FormData(form);
  const configuration = {};
  for (const [key, value] of formData.entries()) {
    const raw = String(value || "").trim();
    if (raw) configuration[key] = raw;
  }
  await verifyCustomerServiceConnection(sessionId, configuration);
}

async function submitCustomerServiceConnectionStores(form) {
  const sessionId = form.dataset.csConnectStoreForm || "";
  const storeIds = [...form.querySelectorAll('input[name="storeIds"]:checked')].map((input) => input.value);
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    saving: true,
    status: { tone: "warn", label: "绑定店铺" },
    statusText: "正在绑定所选店铺并自动检测消息通道...",
  };
  render();
  try {
    const payload = await api(`/api/customer-service/connections/${encodeURIComponent(sessionId)}/stores`, {
      method: "POST",
      body: JSON.stringify({ storeIds }),
    });
    updateCustomerServiceConnectionFromPayload(payload, {
      status: { tone: payload.session?.status === "connected" ? "ok" : "warn", label: payload.session?.status === "connected" ? "已连接" : "等待平台" },
      statusText: payload.session?.status === "connected" ? "店铺、授权和消息通道均已通过检测。" : "店铺已绑定，正在等待真实平台确认。",
    });
  } catch (error) {
    customerServiceChannelModal = {
      ...(customerServiceChannelModal || {}),
      saving: false,
      status: { tone: "warn", label: "选择失败" },
      statusText: error.message || "请选择至少一家已授权店铺。",
    };
  }
  render();
  scheduleCustomerServiceConnectionPolling();
}

async function refreshCustomerServiceConnection(sessionId = "") {
  if (!sessionId) return;
  try {
    const payload = await api(`/api/customer-service/connections/${encodeURIComponent(sessionId)}`);
    updateCustomerServiceConnectionFromPayload(payload);
    render();
  } catch {
    // A transient refresh error is retried by the next automatic check.
  }
}

function clearCustomerServiceConnectionPolling() {
  if (customerServiceConnectionPollTimer) clearTimeout(customerServiceConnectionPollTimer);
  customerServiceConnectionPollTimer = null;
}

function scheduleCustomerServiceConnectionPolling() {
  clearCustomerServiceConnectionPolling();
  const session = customerServiceChannelModal?.session;
  if (!session || session.status !== "waiting_platform") return;
  customerServiceConnectionPollTimer = setTimeout(() => {
    customerServiceConnectionPollTimer = null;
    if (customerServiceChannelModal?.session?.id === session.id) {
      void verifyCustomerServiceConnection(session.id);
    }
  }, 3500);
}

async function copyCustomerServiceConnectionValue(button) {
  const value = button.dataset.csCopyValue || "";
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    const previous = button.textContent;
    button.textContent = "已复制";
    setTimeout(() => {
      if (button.isConnected) button.textContent = previous;
    }, 1200);
  } catch {
    const input = document.createElement("textarea");
    input.value = value;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.append(input);
    input.select();
    document.execCommand("copy");
    input.remove();
    button.textContent = "已复制";
  }
}

async function resumeCustomerServiceConnectionFromUrl() {
  const url = new URL(window.location.href);
  const sessionId = url.searchParams.get("csConnection");
  if (!sessionId) return;
  url.searchParams.delete("csConnection");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  try {
    const payload = await api(`/api/customer-service/connections/${encodeURIComponent(sessionId)}`);
    if (payload.customerService) state.customerService = payload.customerService;
    customerServiceChannelModal = {
      platform: payload.session?.platform || "",
      session: payload.session || null,
      saving: false,
      status: { tone: payload.session?.status === "connected" ? "ok" : "warn", label: payload.session?.status === "connected" ? "已连接" : "授权已返回" },
      statusText: payload.session?.verification?.message || "",
    };
    activeTab = "customerService";
  } catch (error) {
    customerServiceNotice = error.message || "未能恢复平台授权结果，请重新发起连接。";
  }
}

async function syncCustomerServiceWecomMessages(platform = "wechat") {
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    platform,
    saving: true,
    status: { tone: "warn", label: "同步中" },
    statusText: "正在调用企业微信官方 sync_msg 主动同步客服消息...",
  };
  render();
  try {
    const payload = await api(`/api/customer-service/channels/${encodeURIComponent(platform)}/sync`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    updateFromPayload(payload);
    const refreshedChannel = getCustomerServiceChannel(platform);
    customerServiceChannelModal = {
      platform,
      saving: false,
      status: customerServiceChannelStatus(refreshedChannel),
      statusText: payload.result?.message || customerServiceWechatConnectionCopy(refreshedChannel).text,
    };
  } catch (error) {
    if (error.state || error.customerService) updateFromPayload(error);
    const refreshedChannel = getCustomerServiceChannel(platform);
    customerServiceChannelModal = {
      platform,
      saving: false,
      status: { tone: "warn", label: "同步失败" },
      statusText: error.message || customerServiceWechatConnectionCopy(refreshedChannel).text || "企业微信主动同步失败。",
    };
  }
  render();
}

function renderCustomerPlatformIcon(platform) {
  const platformKey = String(platform || "").trim().toLowerCase();
  const iconMap = {
    douyin: "/assets/brands/douyin.svg",
    taobao: "/assets/brands/taobao.svg",
    jd: "/assets/brands/jd.svg",
    wechat: "/assets/brands/wechat.svg",
    pdd: "/assets/brands/pdd.svg",
    kuaishou: "/assets/brands/kuaishou.svg",
  };
  const nameMap = {
    douyin: "抖音",
    taobao: "淘宝",
    jd: "京东",
    wechat: "企业微信",
    pdd: "拼多多",
    kuaishou: "快手",
  };
  const iconSrc = iconMap[platformKey];
  if (iconSrc) {
    return `<span class="cs-platform-icon ${escapeHtml(platformKey)}"><img src="${escapeHtml(iconSrc)}" alt="${escapeHtml(nameMap[platformKey] || platformKey)}" loading="lazy" /></span>`;
  }
  return `<span class="cs-platform-icon unknown">${escapeHtml(nameMap[platformKey] || "店铺")}</span>`;
}

function renderCustomerKnowledgeIcon(type) {
  const icons = {
    order: `<path d="M7 4h10v16H7z"></path><path d="M9 8h6M9 12h6M9 16h4"></path>`,
    service: `<path d="M6 8a6 6 0 0 1 12 0v4"></path><path d="M4 12h4v5H4zM16 12h4v5h-4z"></path><path d="M12 20h2"></path>`,
    truck: `<path d="M3 7h11v9H3z"></path><path d="M14 10h4l3 3v3h-7z"></path><circle cx="7" cy="18" r="2"></circle><circle cx="17" cy="18" r="2"></circle>`,
    product: `<path d="m12 3 8 4-8 4-8-4 8-4Z"></path><path d="M4 7v10l8 4 8-4V7"></path><path d="M12 11v10"></path>`,
    refund: `<path d="M9 14 5 10l4-4"></path><path d="M5 10h9a5 5 0 1 1 0 10h-2"></path>`,
    gift: `<path d="M20 12v8H4v-8M3 8h18v4H3z"></path><path d="M12 8v12"></path><path d="M12 8H8.5a2 2 0 1 1 2-2c0 2 1.5 2 1.5 2Zm0 0h3.5a2 2 0 1 0-2-2c0 2-1.5 2-1.5 2Z"></path>`,
  };
  return lineIcon(icons[type] || icons.order);
}

function classifyCustomerIntent(text) {
  const value = String(text || "");
  if (/logistics|shipping|tracking|delivery|parcel|courier/i.test(value)) return "logistics";
  if (/refund|return|exchange|after.?sale|cancel/i.test(value)) return "refund";
  if (/coupon|discount|promotion|deal|sale/i.test(value)) return "coupon";
  if (/stock|inventory|spec|parameter|model|recommend/i.test(value)) return "product";
  return "orders";
}

/*
 * AI瀹㈡湇鎵ц閾捐矾锛?
 * 鐢ㄦ埛闂 -> 鎰忓浘璇嗗埆 -> 鐭ヨ瘑搴撴绱?RAG) -> 澶фā鍨嬬敓鎴愬洖澶?
 * -> 缁撳悎璁㈠崟/鐗╂祦/鍟嗗搧涓婁笅鏂囪ˉ鍏?-> 杈撳嚭鏈€缁堝洖澶嶃€?
 *
 * 鐢熶骇鍖栨椂杩欓噷浼氭浛鎹㈡垚 WebSocket + 鍚庣 Agent锛?
 * 1. 鍓嶇鍙戦€?customer_message 浜嬩欢锛?
 * 2. 鍚庣妫€绱紒涓氱煡璇嗗簱銆佽鍗曘€佺墿娴佸拰鍟嗗搧鏁版嵁锛?
 * 3. LLM 鐢熸垚鍊欓€夊洖澶嶏紱
 * 4. 璐ㄦ/鎯呯华璇嗗埆/宸ュ崟鍒嗘祦锛?
 * 5. 杩斿洖 final_reply锛屽苟璁板綍鑷姩瑙ｅ喅鐜囧拰璐ㄦ鍒嗐€?
 */
function generateCustomerServiceReply(text, store) {
  const intent = classifyCustomerIntent(text);
  const knowledge = getCustomerKnowledgeCards().find((item) => item.id === intent || (intent === "logistics" && item.id === "logistics"));
  if (intent === "logistics") {
    return `Hello, ${store.name} has checked the order status. The parcel is packed and expected to ship before 18:00 today. Tracking number: YT9876543210987.`;
  }
  if (intent === "refund") {
    return `This can be handled. According to ${knowledge?.title || "after-sales"} policy, returns require complete product, packaging, and accessories.`;
  }
  if (intent === "coupon") {
    return "Available promotions include order discounts, follow-store coupons, and member-day points. Eligible promotions can be selected at checkout.";
  }
  if (intent === "product") {
    return "This product is currently in stock. Share your budget and use case, and I can recommend a suitable specification.";
  }
  return "Hello, your question has been received. AI will handle it using order, product, and knowledge-base context, and escalate abnormal orders to a human ticket.";
}

function renderCustomerService() {
  const stores = getCustomerServiceStores();
  const serviceState = state?.customerService || {};
  const recentHighRiskComplaint = (Array.isArray(serviceState.complaintCases) ? serviceState.complaintCases : [])
    .filter((item) => String(item?.risk?.level || "").toLowerCase() === "high")
    .slice()
    .sort((left, right) => String(right.updatedAt || right.createdAt || "").localeCompare(String(left.updatedAt || left.createdAt || "")))[0] || null;
  const recentComplaintTicket = recentHighRiskComplaint
    ? (Array.isArray(serviceState.tickets) ? serviceState.tickets : []).find((item) => item.complaintCaseId === recentHighRiskComplaint.id) || null
    : null;
  const recentComplaintAction = recentHighRiskComplaint
    ? (Array.isArray(serviceState.businessActionRecords) ? serviceState.businessActionRecords : []).find((item) => item.caseId === recentHighRiskComplaint.id) || null
    : null;
  const selectedStore = stores.find((item) => item.id === selectedCustomerStoreId) || stores[0];
  selectedCustomerStoreId = selectedStore.id;
  const selectedAiMode = selectedStore.aiMode || (selectedStore.aiOn ? "auto" : "off");
  const selectedAiModeText = customerServiceAiModeLabel(selectedAiMode);
  const storeConversations = getCustomerServiceConversationsForStore(selectedStore.id);
  const selectedConversation = getCustomerServiceConversation(selectedStore.id);
  const messages = getCustomerMessages(selectedStore.id, selectedConversation?.id || "");
  const conversationSignals = getCustomerServiceConversationSignals(selectedConversation);
  const selectedConversationIndex = selectedConversation
    ? storeConversations.findIndex((conversation) => conversation.id === selectedConversation.id)
    : -1;
  const selectedConversationName = selectedConversation
    ? formatCustomerServiceConversationName(selectedConversation, selectedStore, { withIndex: true, index: selectedConversationIndex })
    : "";
  const selectedMessageAvatar = selectedConversation
    ? renderCustomerServiceMessageAvatar(selectedConversation, selectedStore, { index: selectedConversationIndex })
    : `<span class="cs-avatar">客</span>`;
  const riskLabel = customerServiceRiskLabel(conversationSignals);
  const effectiveAiModeText = conversationSignals.isEscalated ? "人工跟进中" : selectedAiModeText;
  const knowledgeCards = getCustomerKnowledgeCards();
  const customerServiceMetrics = getCustomerServiceRealMetrics(stores);
  const {
    onlineCount,
    aiCount,
    todayConversationCount,
    autoResolutionRate,
    autoResolutionSampleSize,
  } = customerServiceMetrics;
  const realtimeLabel = {
    connected: "实时已连接",
    connecting: "实时连接中",
    disconnected: "实时重连中",
    error: "实时重连中",
    unsupported: "浏览器不支持实时",
    auth_required: "登录后启用实时",
    idle: "实时准备中",
  }[customerServiceRealtimeStatus] || "实时准备中";
  const realtimeOk = customerServiceRealtimeStatus === "connected";
  const conversationListHtml = storeConversations.length
    ? storeConversations.slice(0, 50).map((conversation, index) => {
        const conversationMessages = getCustomerMessages(selectedStore.id, conversation.id);
        const lastMessage = conversationMessages[conversationMessages.length - 1] || {};
        const displayName = formatCustomerServiceConversationName(conversation, selectedStore, { withIndex: true, index });
        const avatarHtml = renderCustomerServiceCustomerAvatar(conversation, selectedStore, { index });
        const signals = getCustomerServiceConversationSignals(conversation);
        const preview = String(lastMessage.text || conversation.lastMessage || "新会话").trim();
        const time = lastMessage.time || formatCustomerServiceMessageTime(conversation.updatedAt || conversation.createdAt);
        return `
          <button type="button" class="cs-conversation-item ${conversation.id === selectedConversation?.id ? "active" : ""}" data-cs-conversation="${escapeHtml(conversation.id)}">
            ${avatarHtml}
            <span class="cs-conversation-copy">
              <span class="cs-conversation-meta">
                <strong>${escapeHtml(displayName)}</strong>
                <em class="${signals.isEscalated ? "high" : ""}">${signals.isEscalated ? "高风险" : escapeHtml(time || "新")}</em>
              </span>
              <span>${escapeHtml(preview)}</span>
            </span>
          </button>
        `;
      }).join("")
    : `
      <div class="cs-conversation-empty">
        <strong>等待真实客户消息</strong>
        <span>客户通过企业微信、微信客服或 Webhook 发来消息后，会出现在这里。</span>
      </div>
    `;
  return `
    <section class="enterprise-page customer-service-page">
      <header class="cs-hero">
        <div class="cs-title">
          <span class="cs-title-icon">${lineIcon(`<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"></path><path d="M9 10h6M9 14h4"></path>`)}</span>
          <div>
            <h1>智能客服管理</h1>
            <p>AI 驱动的全渠道客服，7×24 小时自动回复，提升客户体验。</p>
          </div>
        </div>
        <div class="cs-stats">
          <article><span>${renderCustomerKnowledgeIcon("product")}</span><small>在线店铺</small><strong>${onlineCount}</strong><em>${onlineCount ? "基于官方渠道连接状态" : "暂无已接通店铺"}</em></article>
          <article><span>${renderCustomerKnowledgeIcon("service")}</span><small>AI 托管中</small><strong>${aiCount}</strong><em>${onlineCount ? `${aiCount}/${onlineCount} 个已连接店铺` : "连接店铺后可开启"}</em></article>
          <article><span>${renderCustomerKnowledgeIcon("order")}</span><small>今日会话</small><strong>${todayConversationCount.toLocaleString("zh-CN")}</strong><em>${todayConversationCount ? "由真实客户消息统计" : "暂无真实会话"}</em></article>
          <article><span>${renderCustomerKnowledgeIcon("refund")}</span><small>自动解决率</small><strong>${autoResolutionRate}%</strong><em>${autoResolutionSampleSize ? `基于 ${autoResolutionSampleSize} 次真实 AI 决策` : "暂无真实处理记录"}</em></article>
        </div>
      </header>

      ${recentHighRiskComplaint ? `
        <section class="cs-complaint-closure" aria-label="高风险投诉受控闭环">
          <div class="cs-complaint-closure-head">
            <div>
              <span class="cs-risk-badge">HIGH · 自动识别</span>
              <h2>企业投诉受控闭环 · ${escapeHtml(recentHighRiskComplaint.orderNo || recentHighRiskComplaint.id)}</h2>
              <p>系统已识别公开投诉、终止合作、退款与补偿风险，并自动进入“事实核验 → 人工审批 → 安全动作 → 交付证据”流程。</p>
            </div>
            <button type="button" data-cs-open-complaint-mission="${escapeHtml(recentHighRiskComplaint.missionId || "")}">查看完整 Mission</button>
          </div>
          <div class="cs-complaint-flow">
            <span class="done"><b>1</b>风险识别<strong>高风险</strong></span>
            <span class="done"><b>2</b>事实核验<strong>未收货 / 中转仓</strong></span>
            <span class="done"><b>3</b>安全动作<strong>${escapeHtml(String(recentComplaintAction?.safeActionsExecuted?.length || 0))} 项已完成</strong></span>
            <span class="done"><b>4</b>人工工单<strong>${escapeHtml(recentComplaintTicket?.priority === "critical" ? "紧急工单" : recentComplaintTicket?.status || "已创建")}</strong></span>
            <span class="blocked"><b>5</b>财务动作<strong>${escapeHtml(recentComplaintAction?.financialExecutionStatus === "needs_financial_authorization" ? "待财务授权，未冒充完成" : recentComplaintAction?.financialExecutionStatus || "未执行")}</strong></span>
          </div>
          <div class="cs-complaint-result">
            <span>客户成功升级：${recentComplaintAction?.safeActionsExecuted?.includes("customer_success_escalated") ? "已完成" : "待处理"}</span>
            <span>客户回复草稿：${recentComplaintAction?.customerReplyStatus === "draft_ready_not_sent" ? "已生成，尚未发送" : escapeHtml(recentComplaintAction?.customerReplyStatus || "待处理")}</span>
            <span>交付证据：${escapeHtml(recentHighRiskComplaint.status === "delivered_with_financial_action_blocked" ? "报告与审计记录已生成" : recentHighRiskComplaint.status || "处理中")}</span>
          </div>
        </section>
      ` : ""}

      <div class="cs-workspace">
        <aside class="cs-store-panel">
          <div class="cs-panel-head">
            <div><h2>店铺栏</h2><span>/ Store List</span></div>
            <button type="button" class="cs-add-store">+ 添加店铺</button>
          </div>
          <div class="cs-store-list">
            ${stores.map((store) => {
              const channel = getCustomerServiceChannel(store.platform);
              const channelState = customerServiceChannelStatus(channel);
              return `
                <article class="cs-store-card ${store.id === selectedStore.id ? "active" : ""}" data-cs-store="${escapeHtml(store.id)}">
                  ${renderCustomerPlatformIcon(store.platform)}
                  <div class="cs-store-copy">
                    <strong>${escapeHtml(store.platformName)} · ${escapeHtml(store.name)}</strong>
                    <span class="${store.online ? "online" : "offline"}">${store.online ? "在线" : "离线"}</span>
                    <small>${escapeHtml(store.platformName)} · ${escapeHtml(channelState.label)}</small>
                  </div>
                  <div class="cs-store-tools">
                    <button type="button" class="cs-channel-button ${escapeHtml(channelState.tone)}" data-cs-channel-config="${escapeHtml(store.platform)}" data-cs-store-id="${escapeHtml(store.id)}">
                      ${channelState.tone === "ok" ? "管理" : "连接"}
                    </button>
                    <label class="cs-ai-mode" title="AI 回复策略">
                      <span>AI</span>
                      <select data-cs-ai-mode="${escapeHtml(store.id)}" aria-label="AI 回复策略">
                        ${["off", "draft", "auto", "auto_high_confidence"].map((mode) => (
                          `<option value="${escapeHtml(mode)}" ${String(store.aiMode || (store.aiOn ? "auto" : "off")) === mode ? "selected" : ""}>${escapeHtml(customerServiceAiModeLabel(mode))}</option>`
                        )).join("")}
                      </select>
                    </label>
                  </div>
                </article>
              `;
            }).join("")}
          </div>
          <button type="button" class="cs-more-store">更多店铺（6）</button>
        </aside>

        <main class="cs-chat-panel ${conversationSignals.latestTicket ? "has-escalation" : ""}">
          <div class="cs-chat-layout">
            <aside class="cs-conversation-panel">
              <div class="cs-conversation-head">
                <strong>会话</strong>
                <span>${storeConversations.length} 个真实会话</span>
              </div>
              <div class="cs-conversation-list">
                ${conversationListHtml}
              </div>
            </aside>

            <section class="cs-chat-main">
              <div class="cs-chat-head">
                <div class="cs-current-store">
                  ${renderCustomerPlatformIcon(selectedStore.platform)}
                  <div>
                    <strong>当前店铺：${escapeHtml(selectedStore.platformName)} · ${escapeHtml(selectedStore.name)}</strong>
                    <span class="${selectedStore.online ? "online" : "offline"}">${selectedStore.online ? "在线" : "离线"}${selectedConversationName ? ` · ${escapeHtml(selectedConversationName)}` : " · 等待客户会话"}</span>
                  </div>
                </div>
                <div class="cs-chat-actions">
                  <span class="cs-pill ${realtimeOk ? "ok" : "warn"}">${escapeHtml(realtimeLabel)}</span>
                  ${riskLabel ? `<span class="cs-pill risk">${escapeHtml(riskLabel)}</span>` : ""}
                  <span class="cs-pill">${escapeHtml(effectiveAiModeText)}</span>
                  <span class="cs-pill ${conversationSignals.isEscalated ? "warn" : selectedStore.aiOn ? "ok" : "warn"}">${conversationSignals.isEscalated ? "AI 仅生成草稿" : selectedStore.aiOn ? "AI 可参与" : "AI 已暂停"}</span>
                  <button type="button" data-cs-transfer>${selectedStore.aiOn ? "转人工接入" : "恢复 AI 托管"}</button>
                </div>
              </div>

              ${conversationSignals.latestTicket ? `
                <div class="cs-escalation-banner">
                  <span>${conversationSignals.latestTicket.priority === "high" ? "高风险工单" : "人工工单"}</span>
                  <strong>${escapeHtml(conversationSignals.latestTicket.title || "已创建人工跟进工单")}</strong>
                  <p>
                    状态：${escapeHtml(conversationSignals.latestTicket.status === "open" ? "待人工处理" : conversationSignals.latestTicket.status || "待处理")}
                    ${conversationSignals.latestQuality ? ` · 质检：${escapeHtml(String(conversationSignals.latestQuality.score || "-"))} 分` : ""}
                    ${conversationSignals.latestDecision?.routeReason ? ` · 原因：${escapeHtml(conversationSignals.latestDecision.routeReason)}` : ""}
                  </p>
                </div>
              ` : ""}

              <div class="cs-chat-stream" id="customerChatStream">
                ${messages.length ? messages.map((message) => `
                  <div class="cs-message-row ${message.role}">
                    ${message.role === "customer" ? selectedMessageAvatar : ""}
                    <div class="cs-message">
                      <p>${escapeHtml(message.text)}</p>
                      <time>
                        ${escapeHtml(message.time)}
                        ${message.role !== "customer" && message.deliverStatus === "delivered" ? `<span class="cs-message-tag">已送达企微</span>` : ""}
                        ${message.role !== "customer" && message.deliverStatus === "failed" ? `<span class="cs-message-tag high" title="${escapeHtml(message.deliveryErrorMessage || "企微发送失败")}">企微发送失败</span>` : ""}
                        ${selectedStore.platform === "wechat" && message.role !== "customer" && !message.deliverStatus ? `<span class="cs-message-tag warn" title="这条历史消息没有企微 send_msg 投递回执，不能证明客户已收到。">未确认送达企微</span>` : ""}
                        ${message.ticketId ? `<span class="cs-message-tag high">已建工单</span>` : ""}
                        ${message.source === "ai_guarded_handoff" ? `<span class="cs-message-tag">保护性回复</span>` : ""}
                      </time>
                    </div>
                    ${message.role !== "customer" ? `<span class="cs-bot-avatar">${message.role === "human" ? "客服" : "AI"}</span>` : ""}
                  </div>
                `).join("") : `
                  <div class="cs-empty-chat">
                    <strong>等待真实客户会话进入</strong>
                    <span>连接官方渠道、Webhook 或导入消息后，会话会出现在这里。客服在下方输入时代表人工介入回复。</span>
                  </div>
                `}
              </div>

              <form class="cs-composer" id="customerServiceForm">
                <div class="cs-quick-actions">
                  ${["订单查询", "物流查询", "售后处理", "推荐话术"].map((item) => `<button type="button" data-cs-quick="${escapeHtml(item)}">${escapeHtml(item)}</button>`).join("")}
                </div>
                <div class="cs-input-wrap">
                  <input name="message" autocomplete="off" placeholder="请输入消息，Enter 发送 / Shift + Enter 换行" />
                  <button type="submit">发送</button>
                </div>
                <div class="cs-chat-status ${selectedStore.aiOn ? "ok" : "warn"}">
                  <span></span>${conversationSignals.isEscalated ? "高风险会话已转人工：AI 不再自动发送，只保留草稿和质检记录。" : selectedStore.aiOn ? `${escapeHtml(effectiveAiModeText)} | 知识库上下文 | 客服可随时接管` : "人工客服接管中，AI 不会自动发送。"}
                </div>
                ${customerServiceNotice ? `<div class="cs-runtime-notice warn">${escapeHtml(customerServiceNotice)}</div>` : ""}
              </form>
            </section>
          </div>
        </main>

        <aside class="cs-brain-panel">
          <section class="cs-knowledge-card">
            <div class="cs-right-tabs"><strong>知识库</strong><span>AI 回复策略</span></div>
            <div class="cs-knowledge-grid">
              ${knowledgeCards.map((item) => `
                <button type="button" class="cs-knowledge-item ${expandedCustomerKnowledge === item.id ? "active" : ""}" data-cs-knowledge="${escapeHtml(item.id)}">
                  <span>${renderCustomerKnowledgeIcon(item.icon)}</span>
                  <strong>${escapeHtml(item.title)}</strong>
                  <small>${escapeHtml(item.count)} 条</small>
                </button>
              `).join("")}
            </div>
            <div class="cs-knowledge-detail">
              ${escapeHtml((knowledgeCards.find((item) => item.id === expandedCustomerKnowledge) || knowledgeCards[0]).detail)}
            </div>
          </section>

          ${conversationSignals.latestTicket ? `
            <section class="cs-risk-card">
              <div class="cs-risk-head">
                <span>${renderCustomerKnowledgeIcon("service")}</span>
                <div>
                  <h3>风险与工单</h3>
                  <p>${escapeHtml(conversationSignals.latestTicket.priority === "high" ? "高风险客户情绪，需要人工跟进" : "已创建人工跟进")}</p>
                </div>
                <strong>${escapeHtml(conversationSignals.latestTicket.priority === "high" ? "High" : "Open")}</strong>
              </div>
              <p class="cs-risk-summary">${escapeHtml(conversationSignals.latestTicket.title || conversationSignals.latestDecision?.routeReason || "该会话已进入人工跟进。")}</p>
              <div class="cs-risk-grid">
                <div><small>工单状态</small><strong>${escapeHtml(conversationSignals.latestTicket.status === "open" ? "待人工处理" : conversationSignals.latestTicket.status || "待处理")}</strong></div>
                <div><small>AI 路由</small><strong>${escapeHtml(conversationSignals.latestDecision?.route || "转人工")}</strong></div>
                <div><small>情绪</small><strong>${escapeHtml(conversationSignals.latestSentiment?.sentiment || "negative")}</strong></div>
                <div><small>质检</small><strong>${conversationSignals.latestQuality ? `${escapeHtml(String(conversationSignals.latestQuality.score || "-"))} 分` : "待质检"}</strong></div>
              </div>
            </section>
          ` : ""}

          <section class="cs-health-card">
            <div><h3>知识库健康度</h3><strong>优秀 92 分</strong></div>
            <div class="cs-health-bar"><i style="width:92%"></i></div>
            <p><span>知识覆盖率</span><strong>92%</strong></p>
            <p><span>知识准确率</span><strong>95%</strong></p>
            <p><span>最近更新</span><strong>今天 09:32</strong></p>
            <button type="button">去优化知识库</button>
          </section>
        </aside>
      </div>
    </section>
  `;
}

function bindCustomerServiceEvents() {
  const stream = document.getElementById("customerChatStream");
  if (stream) stream.scrollTop = stream.scrollHeight;
  document.querySelector("[data-cs-open-complaint-mission]")?.addEventListener("click", (event) => {
    const missionId = event.currentTarget.dataset.csOpenComplaintMission || "";
    if (missionId) selectedMissionId = missionId;
    activeTab = "ceo";
    setCeoWorkspaceView("tasks");
    render();
  });
  document.querySelector(".cs-add-store")?.addEventListener("click", () => {
    customerServiceStoreModal = {
      platform: "douyin",
      aiOn: true,
    };
    render();
  });
  document.querySelectorAll("[data-cs-store]").forEach((card) => {
    card.addEventListener("click", (event) => {
      if (event.target.closest("[data-cs-ai-toggle], [data-cs-ai-mode], [data-cs-channel-config]")) return;
      selectedCustomerStoreId = card.dataset.csStore || selectedCustomerStoreId;
      localStorage.setItem("selectedCustomerStoreId", selectedCustomerStoreId);
      const conversation = getCustomerServiceConversation(selectedCustomerStoreId);
      if (conversation?.id) setActiveCustomerServiceConversationId(conversation.id);
      render({ preserveCeoScroll: true });
    });
  });
  document.getElementById("customerServiceConversationSelect")?.addEventListener("change", (event) => {
    setActiveCustomerServiceConversationId(event.currentTarget.value || "");
    render();
  });
  document.querySelectorAll("[data-cs-conversation]").forEach((button) => {
    button.addEventListener("click", () => {
      setActiveCustomerServiceConversationId(button.dataset.csConversation || "");
      render({ preserveCeoScroll: true });
    });
  });
  document.querySelectorAll("[data-cs-channel-config]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      customerServiceChannelModal = {
        platform: button.dataset.csChannelConfig || "",
        storeId: button.dataset.csStoreId || "",
      };
      render();
    });
  });
  document.querySelectorAll("[data-cs-ai-toggle]").forEach((input) => {
    input.addEventListener("change", async (event) => {
      const storeId = event.currentTarget.dataset.csAiToggle;
      const checked = event.currentTarget.checked;
      event.currentTarget.disabled = true;
      try {
        await updateCustomerServiceAi(storeId, checked);
        customerServiceNotice = "";
      } catch (error) {
        customerServiceNotice = error.message || "AI 寮€鍏充繚瀛樺け璐ワ紝璇锋鏌ユ湇鍔¤繛鎺ュ悗閲嶈瘯銆?";
      }
      render();
    });
  });
  document.querySelectorAll("[data-cs-ai-mode]").forEach((select) => {
    select.addEventListener("change", async (event) => {
      const storeId = event.currentTarget.dataset.csAiMode;
      const mode = event.currentTarget.value || "auto";
      event.currentTarget.disabled = true;
      try {
        await updateCustomerServiceAi(storeId, mode !== "off", mode);
        customerServiceNotice = `已切换为：${customerServiceAiModeLabel(mode)}`;
      } catch (error) {
        customerServiceNotice = error.message || "AI 回复策略保存失败，请检查服务连接后重试。";
      }
      render();
    });
  });
  document.querySelectorAll("[data-cs-knowledge]").forEach((button) => {
    button.addEventListener("click", () => {
      expandedCustomerKnowledge = button.dataset.csKnowledge || "orders";
      localStorage.setItem("expandedCustomerKnowledge", expandedCustomerKnowledge);
      customerServiceKnowledgeModal = { id: expandedCustomerKnowledge };
      render();
    });
  });
  document.querySelector("[data-cs-transfer]")?.addEventListener("click", async () => {
    const stores = getCustomerServiceStores();
    const store = stores.find((item) => item.id === selectedCustomerStoreId) || stores[0];
    try {
      await updateCustomerServiceAi(store.id, !store.aiOn);
      customerServiceNotice = "";
    } catch (error) {
      customerServiceNotice = error.message || "AI 接管状态切换失败，请检查服务连接后重试。";
    }
    render();
  });
  document.querySelectorAll("[data-cs-quick]").forEach((button) => {
    button.addEventListener("click", async () => {
      const stores = getCustomerServiceStores();
      const store = stores.find((item) => item.id === selectedCustomerStoreId) || stores[0];
      const actionMap = {
        "订单查询": "order-query",
        "物流查询": "logistics-query",
        "售后处理": "after-sales-ticket",
        "推荐话术": "recommend-reply",
      };
      const action = actionMap[button.dataset.csQuick] || "recommend-reply";
      button.disabled = true;
      try {
        const payload = await executeCustomerServiceQuickAction(store.id, action);
        const result = payload.result || {};
        if (result.status === "blocked") {
          customerServiceNotice = result.message || "该动作缺少平台授权或业务数据。";
        } else if (result.draft?.reply) {
          customerServiceNotice = `AI 草稿已生成：${result.draft.reply}`;
        } else if (result.ticket?.title) {
          customerServiceNotice = `已创建工单：${result.ticket.title}`;
        } else {
          customerServiceNotice = "动作已完成。";
        }
      } catch (error) {
        customerServiceNotice = error.message || "快捷动作执行失败，请检查渠道授权和数据源。";
      }
      render();
    });
  });
  document.getElementById("customerServiceForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = event.currentTarget.querySelector("[name='message']");
    const text = String(input?.value || "").trim();
    if (!text) return;
    const stores = getCustomerServiceStores();
    const store = stores.find((item) => item.id === selectedCustomerStoreId) || stores[0];
    if (input) input.value = "";
    try {
      await sendCustomerServiceMessage(store.id, text);
      customerServiceNotice = "";
      render();
      return;
    } catch (error) {
      if (input) input.value = text;
      customerServiceNotice = error.message || "消息发送失败，请检查客服服务连接后重试。";
      render();
      return;
    }
  });
}

function renderDataSources() {
  const dataSources = state.dataSources || [];
  const connected = dataSources.filter((source) => isOperationalDataSource(source));
  const latestSync = dataSources
    .map((source) => source.lastSyncAt)
    .filter(Boolean)
    .sort()
    .pop();
  const catalog = [
    {
      type: "douyin",
      title: "鎶栭煶鍟嗘埛鍚庡彴",
      desc: "鎶栧簵 / 宸ㄩ噺 / 浼佷笟鍙?/ 鏈湴鐢熸椿鏁版嵁鎺堟潈",
      section: "datasources",
    },
    {
      type: "table",
      title: "涓氬姟琛ㄦ牸",
      desc: "CSV / Excel / 璁㈠崟琛?/ 鎶ヤ环琛?/ 搴撳瓨琛?",
      section: "datasources",
    },
    {
      type: "webhook",
      title: "绯荤粺娑堟伅",
      desc: "CRM銆佽〃鍗曘€佹敮浠樺拰鑷缓绯荤粺浜嬩欢鎺ㄩ€?",
      section: "datasources",
    },
    {
      type: "email",
      title: "閭鏁版嵁",
      desc: "瀹㈡埛閭欢銆佸鎵归偖浠躲€佸弽棣堥偖浠跺拰鑷姩鎵弿",
      section: "email",
    },
  ].map((item) => ({
    ...item,
    source: item.type === "email" ? null : dataSources.find((source) => source.type === item.type),
  }));
  return `
    <section class="enterprise-page data-source-page">
      <div class="page-title-row">
        <div>
          <h1>鏁版嵁婧?/h1>
          <p>缁?CEO Brain 鍜?Craft Agent 鎻愪緵鐪熷疄涓氬姟杈撳叆銆傝€佹澘鍙鐩爣锛岀郴缁熶粠宸叉巿鏉冩暟鎹簮璇诲彇銆?/p>
        </div>
        <button class="btn primary" type="button" data-open-profile-section="datasources">杩炴帴鏁版嵁婧?/button>
      </div>
      <div class="metric-strip">
        <article><span>鎬绘暟鎹簮</span><strong>${escapeHtml(dataSources.length)}</strong><small>registered sources</small></article>
        <article><span>宸茶繛鎺?/span><strong>${escapeHtml(connected.length)}</strong><small>ready for watch missions</small></article>
        <article><span>鏈€杩戝悓姝?/span><strong>${escapeHtml(latestSync ? formatTime(latestSync).split(" ")[1] || "-" : "-")}</strong><small>${escapeHtml(latestSync ? formatTime(latestSync).split(" ")[0] || "" : "no sync yet")}</small></article>
      </div>
      <div class="two-column-workspace">
        <article class="enterprise-card source-list-card">
          <div class="subcard-head">
            <h3>宸叉巿鏉冩暟鎹簮</h3>
            <button class="ghost-link" type="button" data-tab-jump="watch">鏌ョ湅鐩戞帶浠诲姟</button>
          </div>
          <div class="enterprise-table data-source-table">
            <div class="table-row table-head">
              <span>鍚嶇О</span><span>绫诲瀷</span><span>鐘舵€?/span><span>鏈€杩戝悓姝?/span><span>鐢ㄩ€?/span>
            </div>
            ${dataSources.length ? dataSources.map((source) => `
              <div class="table-row">
                <strong><span class="source-mini-icon">${renderDataSourceIcon(source.type || "table")}</span>${escapeHtml(source.name || source.type || "Data Source")}</strong>
                <span>${escapeHtml(source.type || "-")}</span>
                <span>${renderEnterpriseStatus(source.status || "unknown")}</span>
                <span>${escapeHtml(source.lastSyncAt ? formatTime(source.lastSyncAt) : "-")}</span>
                <span>${escapeHtml(source.description || source.scope || "Watch Mission / CEO Context")}</span>
              </div>
            `).join("") : '<div class="enterprise-empty-state compact"><strong>灏氭湭杩炴帴鏁版嵁婧?/strong><p>杩涘叆闆嗘垚涓績杩炴帴鎶栭煶銆佽〃鏍兼垨涓氬姟浜嬩欢鍚庯紝CEO 鎵嶈兘鍒涘缓鐪熷疄鐩戞帶浠诲姟銆?/p></div>'}
          </div>
        </article>
        <aside class="connector-catalog">
          ${catalog.map((item) => {
            const ready = item.source ? isOperationalDataSource(item.source) : Boolean(getProfile().email?.enabled && getProfile().email?.username);
            return `
              <button class="connector-card ${ready ? "ready" : "blocked"}" type="button" data-open-profile-section="${escapeHtml(item.section)}">
                <span class="connector-icon">${item.type === "email" ? renderProfileConfigIcon("email") : renderDataSourceIcon(item.type)}</span>
                <strong>${escapeHtml(item.title)}</strong>
                <small>${escapeHtml(item.desc)}</small>
                ${renderEnterpriseStatus(ready ? "connected" : "needs_config", ready ? "宸茶繛鎺?" : "闇€閰嶇疆")}
              </button>
            `;
          }).join("")}
        </aside>
      </div>
    </section>
  `;
}

function normalizeIntegrationCapability(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function integrationPluginSupportsCapability(plugin = {}, capability = "") {
  const requested = normalizeIntegrationCapability(capability);
  if (!requested) return false;
  const aliases = [
    plugin.id,
    plugin.skillId,
    ...(plugin.capabilities || []),
  ].map(normalizeIntegrationCapability).filter(Boolean);
  return aliases.includes(requested);
}

function getIntegrationMissionCapabilities(mission = null) {
  if (!mission) return [];
  const plan = getMissionPlan(mission) || {};
  const summary = getCapabilityAcquisitionSummary(mission);
  const taskCapabilities = getMissionPlanTasks(mission).flatMap((task) => [
    ...(Array.isArray(task.requiredCapabilities) ? task.requiredCapabilities : []),
    ...(Array.isArray(task.capabilities) ? task.capabilities : []),
    ...(Array.isArray(task.skillIds) ? task.skillIds : []),
    task.skillId || "",
  ]);
  return uniqueStrings([
    ...(summary?.postMissing || []),
    ...(summary?.missingCapabilities || []),
    ...(Array.isArray(plan.requiredCapabilities) ? plan.requiredCapabilities : []),
    ...(Array.isArray(plan.skillIds) ? plan.skillIds : []),
    ...taskCapabilities,
  ]);
}

function integrationPluginOwnerAliases(plugin = {}) {
  const aliases = {
    douyin: ["douyin_shop", "抖音店铺", "店铺订单", "退款评价", "电商客服"],
    douyin_messages: ["抖音私信", "客服回复", "店铺消息"],
    google_workspace: ["gmail", "google_drive", "google_calendar", "日历", "网盘", "在线文档"],
    document_office: ["document_intelligence", "excel_orders", "pdf", "word", "excel", "ppt", "文件知识"],
    data_source_connector: ["csv_orders", "webhook", "erp_api", "mes_api", "wms_api", "crm_sheet", "业务数据"],
    email: ["email", "邮件", "收件箱", "附件", "邮箱日历"],
    notifications: ["enterprise_wechat", "wechat", "feishu", "dingtalk", "webhook", "企业微信", "群消息", "审批提醒", "日报通知"],
    composio_external_apps: ["crm", "project_management", "external_api", "外部应用", "企业系统"],
    cloudflare_runtime: ["cloudflare", "deployment", "公网部署", "网页发布"],
    sentry_observability: ["observability", "error_monitoring", "错误监控", "运行告警"],
    courier_notifications: ["notification_delivery", "消息通知", "多渠道通知"],
    web_research: ["search", "web", "联网搜索", "网页查询"],
    webapp_testing: ["qa", "browser_testing", "网页验收", "自动测试"],
  };
  return aliases[plugin.id] || aliases[plugin.skillId] || [];
}

function integrationPluginSearchText(plugin = {}) {
  return [
    plugin.id,
    plugin.skillId,
    plugin.name,
    plugin.type,
    plugin.category,
    plugin.businessPurpose,
    plugin.description,
    ...(plugin.capabilities || []),
    ...(plugin.permissions || []),
    ...integrationPluginOwnerAliases(plugin),
  ].filter(Boolean).join(" ").toLowerCase();
}

function integrationSearchNgrams(value = "", size = 2) {
  const normalized = String(value || "")
    .toLowerCase()
    .replace(/lamboo/g, "")
    .replace(/我想让|我希望|帮我|请帮|可以|能不能|需要|想要|一个|进行|完成/g, "")
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, "");
  if (!normalized) return [];
  if (normalized.length <= size) return [normalized];
  return Array.from({ length: normalized.length - size + 1 }, (_, index) => normalized.slice(index, index + size));
}

function integrationPluginSearchScore(plugin = {}, query = "") {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  if (!normalizedQuery) return 1;
  const searchText = integrationPluginSearchText(plugin);
  if (searchText.includes(normalizedQuery)) return 100;
  const compactText = searchText.replace(/[^a-z0-9\u3400-\u9fff]+/g, "");
  const grams = integrationSearchNgrams(normalizedQuery);
  const matches = grams.filter((gram) => compactText.includes(gram)).length;
  const wordMatches = normalizedQuery
    .split(/[\s,，。；;、/]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 1 && searchText.includes(item)).length;
  const score = matches * 4 + wordMatches * 12;
  return score >= Math.max(8, Math.ceil(grams.length * 1.4)) ? score : 0;
}

function integrationPluginOwnerCategories(plugin = {}, recommendedIds = new Set()) {
  const ids = new Set(["advanced"]);
  const category = String(plugin.category || "").toLowerCase();
  const pluginId = String(plugin.id || plugin.skillId || "");
  if (recommendedIds.has(pluginId)) ids.add("recommended");
  if (category === "workspace" || ["email", "google_workspace"].includes(pluginId)) ids.add("workspace");
  if (category === "documents" || /document|office|watermark|signature/.test(pluginId)) ids.add("documents");
  if (["social", "commerce", "payments"].includes(category) || /douyin|shop|order|commerce/.test(pluginId)) ids.add("commerce");
  if (/notification|message|wechat|feishu|dingtalk|email/.test(`${pluginId} ${integrationPluginSearchText(plugin)}`)) ids.add("messages");
  if (["deployment", "observability", "qa"].includes(category) || /cloudflare|deploy|runtime|notification|sentry|courier/.test(pluginId)) ids.add("delivery");
  return [...ids];
}

function integrationPluginDataAccessText(plugin = {}) {
  const permissions = new Set((plugin.permissions || []).map((item) => String(item || "").toLowerCase()));
  const searchText = integrationPluginSearchText(plugin);
  if (permissions.has("payment_write")) return "可能创建或更新支付、订单状态；任何真实写入都必须经过明确授权。";
  if (permissions.has("network_write") || permissions.has("account_automation") || /发送|发布|回复|通知|写入|更新/.test(searchText)) {
    return "读取完成任务所需的数据，并在账号授权和审批策略允许时向外部系统写入或发送。";
  }
  if (permissions.has("secret_read") || permissions.has("network_read") || /读取|查询|搜索|解析|监控/.test(searchText)) {
    return "只读取完成任务所需的数据；默认不会修改外部账号中的业务内容。";
  }
  if (plugin.kind === "profile") return "读取该企业账号中与任务有关的数据；写入动作仍受账号权限和任务审批限制。";
  return "仅处理任务明确提供的数据；若需要读取或修改外部系统，会在连接前说明范围。";
}

function integrationProfileDataAccessText(section = "") {
  return {
    deployment: "会读取部署目标和域名配置，并在老板确认后创建或更新部署。",
    email: "会读取任务指定的邮件与附件；发送邮件前仍受收件人和审批规则限制。",
    notifications: "会向已授权的企业微信、飞书、钉钉或 Webhook 发送任务结果和告警。",
    datasources: "只读取已授权的数据源范围；不会擅自修改源系统记录。",
    douyin_messages: "会读取相关私信上下文；真实回复必须满足平台授权和发送策略。",
    documents: "会读取任务文件，并按配置写入水印、签名或审批结果。",
  }[section] || "只使用当前配置项完成任务；超出授权范围的读取或写入会保持阻塞。";
}

function getIntegrationRecommendationPlan(modules = [], placements = {}, demand = null) {
  const slottedIds = new Set(Object.values(placements).flatMap((ids) => Array.isArray(ids) ? ids : [ids]).filter(Boolean));
  const recommendations = [];
  const seen = new Set();
  const addRecommendation = (plugin, reason, source, priority) => {
    if (!plugin || slottedIds.has(plugin.id) || plugin.systemFoundation || seen.has(plugin.id)) return;
    seen.add(plugin.id);
    recommendations.push({ plugin, reason, source, priority });
  };
  const activeDemand = demand || getIntegrationMissionDemand(modules, placements);
  for (const pluginId of activeDemand.pendingPluginIds) {
    addRecommendation(
      modules.find((item) => item.id === pluginId),
      activeDemand.mission ? `当前任务「${activeDemand.mission.title || activeDemand.mission.goal || "进行中任务"}」需要` : "当前任务需要",
      "current_mission",
      100,
    );
  }
  const recentMissions = (state.missions || [])
    .filter((mission) => mission?.id && mission.id !== activeDemand.mission?.id)
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))
    .slice(0, 3);
  for (const mission of recentMissions) {
    const capabilities = getIntegrationMissionCapabilities(mission);
    modules
      .filter((plugin) => capabilities.some((capability) => integrationPluginSupportsCapability(plugin, capability)))
      .forEach((plugin) => addRecommendation(plugin, "最近 3 个任务曾调用同类能力", "recent_missions", 70));
  }
  const industryPack = getSelectedIndustryPack();
  const industryConnectors = new Set(getIndustryPackConnectors(industryPack).map(normalizeIntegrationCapability));
  modules.forEach((plugin) => {
    const aliases = [
      plugin.id,
      plugin.skillId,
      ...(plugin.capabilities || []),
      ...integrationPluginOwnerAliases(plugin),
    ].map(normalizeIntegrationCapability);
    if (aliases.some((alias) => industryConnectors.has(alias))) {
      addRecommendation(
        plugin,
        `${getIndustryPackDisplayName(industryPack)} 的常用连接能力`,
        "industry_pack",
        40,
      );
    }
  });
  modules
    .filter((plugin) => plugin.ready && !plugin.systemFoundation)
    .forEach((plugin) => addRecommendation(plugin, "已配置，可立即调用", "ready_capability", 10));
  return recommendations.sort((a, b) => b.priority - a.priority).slice(0, 8);
}

function getIntegrationMissionDemand(modules = [], placements = {}) {
  const mission = getCeoContextMission();
  const summary = mission ? getCapabilityAcquisitionSummary(mission) : null;
  const requestedCapabilities = getIntegrationMissionCapabilities(mission);
  const slottedIds = new Set(Object.values(placements).flatMap((ids) => Array.isArray(ids) ? ids : [ids]).filter(Boolean));
  const matchedPluginIds = modules
    .filter((plugin) => requestedCapabilities.some((capability) => integrationPluginSupportsCapability(plugin, capability)))
    .map((plugin) => plugin.id);
  const pendingPluginIds = matchedPluginIds.filter((id) => !slottedIds.has(id));
  return {
    mission,
    requestedCapabilities,
    matchedPluginIds,
    pendingPluginIds,
    hasGap: Boolean(summary && (summary.status === "blocked" || summary.postMissing.length || summary.missingCapabilities.length)),
  };
}

function getIntegrationPluginState(plugin = {}, slotted = false) {
  if (plugin.systemFoundation) {
    return {
      tone: plugin.ready ? "ready" : "pending",
      label: plugin.ready ? "系统底座 · 已启用" : "系统底座 · 待配置",
    };
  }
  if (plugin.enabled === false) {
    return { tone: "muted", label: `${slotted ? "已装载" : "未装载"} · 已停用` };
  }
  if (plugin.productionStatus === "blocked" && plugin.ready) {
    return { tone: "error", label: `${slotted ? "已装载" : "未装载"} · 运行异常` };
  }
  if (!plugin.ready) {
    return { tone: "pending", label: `${slotted ? "已装载" : "未装载"} · 待授权` };
  }
  return { tone: "ready", label: `${slotted ? "已装载" : "未装载"} · 可用` };
}

function integrationPluginFromId(pluginId = "") {
  return buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || [])
    .find((item) => item.id === pluginId) || null;
}

function getIntegrationConnectionSessionForManagement(skillId = "") {
  const normalizedId = String(skillId || "").trim();
  if (!normalizedId) return null;
  const sessions = (Array.isArray(state?.integrationConnectionSessions) ? state.integrationConnectionSessions : [])
    .filter((session) => session?.skillId === normalizedId)
    .slice()
    .sort((left, right) => {
      const leftTime = Date.parse(left?.updatedAt || left?.createdAt || "") || 0;
      const rightTime = Date.parse(right?.updatedAt || right?.createdAt || "") || 0;
      return rightTime - leftTime;
    });
  return sessions.find((session) => session.status === "connected" || session.step === "complete")
    || sessions[0]
    || null;
}

function openIntegrationPluginConfiguration(plugin = {}, mission = null) {
  if (!plugin?.id) return false;
  if (mission?.id) {
    integrationPendingResume = {
      missionId: mission.id,
      pluginId: plugin.id,
      capabilityIds: getIntegrationMissionDemand(
        buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []),
        getIntegrationWorkbenchPlacements(buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || [])),
      ).requestedCapabilities,
    };
  }
  if (plugin.profileSection) {
    if (["douyin", "douyin_messages"].includes(plugin.id)) {
      customerServiceChannelModal = {
        platform: "douyin",
        storeId: (state.customerService?.stores || []).find((store) => store.platform === "douyin")?.id || "",
        statusText: "优先使用官方平台授权；如果当前平台应用尚未开通 OAuth，会提供逐步接入和自动检测。",
      };
      return true;
    }
    profileConfigModal = { section: plugin.profileSection, origin: "integration" };
    return true;
  }
  const skillId = plugin.configId || plugin.skillId;
  if (skillId) {
    const definition = getSkillConfigDefinition(skillId);
    const existingSession = plugin.ready
      ? getIntegrationConnectionSessionForManagement(skillId)
      : null;
    skillConfigModal = {
      skillId,
      origin: plugin.systemFoundation ? "system" : "integration",
      session: existingSession,
      statusText: existingSession?.verification?.message || (plugin.ready
        ? `${plugin.name} 已连接。你可以查看绑定状态、再次检测，或明确选择重新连接。`
        : definition.statusText || (definition.builtIn
          ? "这是系统内置能力，无需填写第三方授权。"
          : "填写授权信息后保存，系统会先验证连接，再允许任务调用。")),
      statusTone: plugin.ready || definition.builtIn ? "ok" : "warn",
    };
    return true;
  }
  skillMarketplaceOpen = true;
  return true;
}

function openNextIntegrationAuthorization(resumeState = {}) {
  const pendingIds = uniqueStrings(resumeState.remainingPluginIds || []);
  const pendingPlugins = pendingIds
    .map((id) => integrationPluginFromId(id))
    .filter((plugin) => plugin && !plugin.ready);
  const nextPlugin = pendingPlugins[0];
  if (!nextPlugin) return false;
  const mission = getMissionById(resumeState.missionId);
  openIntegrationPluginConfiguration(nextPlugin, mission);
  if (integrationPendingResume) {
    integrationPendingResume.remainingPluginIds = pendingPlugins.slice(1).map((plugin) => plugin.id);
  }
  integrationWorkbenchNotice = {
    tone: "working",
    title: `继续连接 ${nextPlugin.name}`,
    message: "上一项能力已验证；完成剩余授权后再自动恢复原任务。",
  };
  return true;
}

function integrationPreferredSocket(pluginId = "") {
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  const placements = getIntegrationWorkbenchPlacements(modules);
  const demand = getIntegrationMissionDemand(modules, placements);
  const emptySlots = getIntegrationSocketSlots().filter((slot) => !(placements[slot.id] || []).length);
  if (!emptySlots.length) return getIntegrationSocketSlots()[0]?.id || "";
  if (demand.pendingPluginIds.includes(pluginId)) return emptySlots[0].id;
  const defaultSlot = emptySlots.find((slot) => slot.defaultPluginId === pluginId);
  return (defaultSlot || emptySlots[0]).id;
}

function renderIntegrationWorkbenchNotice() {
  if (!integrationWorkbenchNotice?.message) return "";
  return `
    <div class="integration-workbench-notice ${escapeHtml(integrationWorkbenchNotice.tone || "info")}">
      <span>${lineIcon(`<path d="M5 12.5 9.5 17 19 7.5"></path>`)}</span>
      <div>
        <strong>${escapeHtml(integrationWorkbenchNotice.title || "能力装配台")}</strong>
        <p>${escapeHtml(integrationWorkbenchNotice.message)}</p>
      </div>
      <button type="button" data-dismiss-integration-notice aria-label="关闭提示">×</button>
    </div>
  `;
}

function renderIntegrationPlacementConflictModal() {
  if (!integrationPlacementConflict) return "";
  const incoming = integrationPluginFromId(integrationPlacementConflict.pluginId);
  const occupied = integrationPluginFromId(integrationPlacementConflict.targetPluginId);
  if (!incoming || !occupied) return "";
  const sourceLabel = integrationPlacementConflict.sourceSocketId
    ? "交换位置会让两个能力互换常用能力位。"
    : "交换位置会把原能力移到下一个空位。";
  return `
    <div class="modal-backdrop integration-placement-backdrop" data-integration-placement-resolution="cancel">
      <article class="readme-modal integration-placement-modal" role="dialog" aria-modal="true" aria-label="选择能力位调整方式">
        <div class="readme-modal-head">
          <div>
            <span class="badge warn">能力位已占用</span>
            <h3>交换位置还是替换能力？</h3>
            <p>「${escapeHtml(incoming.name)}」正在放入「${escapeHtml(occupied.name)}」所在的能力位。</p>
          </div>
          <button class="btn small" type="button" data-integration-placement-resolution="cancel">关闭</button>
        </div>
        <div class="integration-placement-options">
          <button type="button" data-integration-placement-resolution="swap">
            <span>${lineIcon(`<path d="m7 7-4 4 4 4"></path><path d="M3 11h14"></path><path d="m17 17 4-4-4-4"></path><path d="M21 13H7"></path>`)}</span>
            <strong>交换位置</strong>
            <small>${escapeHtml(sourceLabel)}两个能力的授权和启用状态都不改变。</small>
          </button>
          <button type="button" data-integration-placement-resolution="replace">
            <span>${lineIcon(`<path d="M5 5h14v14H5z"></path><path d="m9 9 6 6M15 9l-6 6"></path>`)}</span>
            <strong>替换能力</strong>
            <small>新能力进入这个位置；原能力只取消常驻，授权仍保留，CEO 需要时仍可临时调用。</small>
          </button>
        </div>
        <div class="modal-actions">
          <button class="btn" type="button" data-integration-placement-resolution="cancel">取消</button>
        </div>
      </article>
    </div>
  `;
}

function renderIntegrationCallTrace(recentRuns = [], moduleMap = new Map()) {
  const calls = recentRuns
    .map((run) => ({ run, plugin: moduleMap.get(skillIdFromToolRun(run)) }))
    .filter((item) => item.plugin)
    .slice(0, 3);
  if (!calls.length) {
    return `<div class="integration-call-trace idle"><span></span><strong>等待任务调用</strong><small>CEO 调用能力时，这里会显示 Agent 与插件之间的运行连线。</small></div>`;
  }
  return `
    <div class="integration-call-trace active">
      <span class="call-trace-node">CEO</span>
      ${calls.map(({ run, plugin }) => `
        <i aria-hidden="true"></i>
        <span class="call-trace-node ${escapeHtml(normalizeLiveStatus(run.status))}">${escapeHtml(plugin.name)}</span>
      `).join("")}
      <small>${escapeHtml(ownerToolRunSummary(calls[0].run))}</small>
    </div>
  `;
}

function renderIntegrations() {
  if (profileSection !== "overview") {
    profileSection = "overview";
    localStorage.setItem("profileSection", "overview");
  }
  const profile = getProfile();
  const skillCapabilities = state.skillCapabilities || [];
  const modules = buildIntegrationPluginModules(profile, skillCapabilities, state.dataSources || []);
  const slots = getIntegrationSocketSlots();
  const placements = getIntegrationWorkbenchPlacements(modules);
  const demand = getIntegrationMissionDemand(modules, placements);
  const recentRuns = (state.toolRuns || []).slice(0, 5);
  const calledPluginIds = new Set(recentRuns.map(skillIdFromToolRun).filter(Boolean));
  const recommendationPlan = getIntegrationRecommendationPlan(modules, placements, demand);
  const recommendationIds = new Set(recommendationPlan.map((item) => item.plugin.id));
  modules.forEach((item) => {
    item.recommended = recommendationIds.has(item.id);
    item.called = calledPluginIds.has(item.skillId || item.id);
  });
  const moduleMap = new Map(modules.map((item) => [item.id, item]));
  const slottedIds = new Set(Object.values(placements).flatMap((ids) => Array.isArray(ids) ? ids : [ids]).filter(Boolean));
  const dockModules = modules.filter((item) => !slottedIds.has(item.id));
  const loadedCount = [...slottedIds].filter((id) => !moduleMap.get(id)?.systemFoundation).length;
  const pendingCount = modules.filter((item) => !item.ready && item.enabled !== false && !item.systemFoundation).length;
  const errorCount = modules.filter((item) => item.productionStatus === "blocked" && item.ready).length;
  const taskRecommendations = recommendationPlan.filter((item) => item.source === "current_mission");
  const emptySlots = slots.filter((slot) => !(placements[slot.id] || []).length);
  const recommendationBySlot = new Map(
    emptySlots.slice(0, recommendationPlan.length).map((slot, index) => [slot.id, recommendationPlan[index]]),
  );
  const ownerCategories = [
    ["recommended", "推荐给你"],
    ["workspace", "邮箱与日历"],
    ["documents", "文件与知识"],
    ["commerce", "店铺与订单"],
    ["messages", "企业消息"],
    ["delivery", "部署与通知"],
    ["advanced", "更多高级能力"],
  ];
  const dockRows = dockModules
    .map((plugin) => ({ plugin, score: integrationPluginSearchScore(plugin, integrationDockQuery) }))
    .filter(({ plugin, score }) => score > 0 && (
      integrationDockQuery
      || integrationPluginOwnerCategories(plugin, recommendationIds).includes(integrationDockCategory)
    ))
    .sort((a, b) => {
      const priority = (recommendationIds.has(b.plugin.id) ? 1 : 0) - (recommendationIds.has(a.plugin.id) ? 1 : 0);
      return priority || b.score - a.score || String(a.plugin.name || "").localeCompare(String(b.plugin.name || ""), "zh-CN");
    });
  return `
    <section class="enterprise-page integration-page integration-command-page integration-workbench-page">
      <div class="integration-workbench-head">
        <div class="integration-title-lockup">
          <span class="integration-title-icon">${lineIcon(`<path d="M7 7h10v10H7z"></path><path d="M3 12h4M17 12h4M12 3v4M12 17v4"></path>`)}</span>
          <div>
            <h1>集成中心</h1>
            <p>管理 CEO 的常用能力、外部账号授权和真实运行状态。</p>
          </div>
        </div>
        <div class="integration-health-panel">
          <span><small>常用能力</small><strong>${escapeHtml(loadedCount)}</strong></span>
          <span><small>待你处理</small><strong>${escapeHtml(pendingCount)}</strong></span>
          <span><small>运行异常</small><strong>${escapeHtml(errorCount)}</strong></span>
          <span class="run-health"><small>运行状态</small><strong><i></i>${errorCount ? "需检查" : "稳定"}</strong></span>
        </div>
      </div>

      ${renderIntegrationWorkbenchNotice()}
      ${demand.hasGap && taskRecommendations.length ? `
        <div class="integration-demand-banner">
          <span>${lineIcon(`<path d="M12 3v4M12 17v4M3 12h4M17 12h4"></path><circle cx="12" cy="12" r="3"></circle>`)}</span>
          <div>
            <strong>当前任务还缺 ${escapeHtml(taskRecommendations.map((item) => item.plugin.name).join("、"))}</strong>
            <p>推荐插件和空能力位已高亮。完成装载与授权后，系统会从任务阻塞处继续执行。</p>
          </div>
          <div class="integration-demand-actions">
            <button type="button" data-focus-integration-recommendation>查看推荐</button>
            <button class="primary" type="button" data-load-integration-task-capabilities>一键装载所需能力</button>
          </div>
        </div>
      ` : ""}

      <div class="integration-workbench-layout">
        <article class="integration-canvas-panel">
          <div class="integration-canvas-topline">
            <div>
              <span class="eyebrow">Capability Assembly Board</span>
              <h3>核心能力装配台</h3>
              <p>拖入代表设为常用能力；移出只取消常用，不会断开授权或停用能力。</p>
            </div>
            <div class="integration-canvas-dots"><i></i><i></i><i></i></div>
          </div>
          ${renderIntegrationCallTrace(recentRuns, moduleMap)}
          <div class="integration-canvas-body integration-socket-matrix">
            <div class="integration-socket-zone top">
              ${slots.filter((slot) => slot.zone === "top").map((slot) => renderIntegrationSocketSlot(
                slot,
                (placements[slot.id] || []).map((id) => moduleMap.get(id)).filter(Boolean),
                recommendationBySlot.get(slot.id) || null,
              )).join("")}
            </div>
            <div class="integration-socket-rail left" aria-hidden="true"></div>
            <div class="integration-socket-zone left">
              ${slots.filter((slot) => slot.zone === "left").map((slot) => renderIntegrationSocketSlot(slot, (placements[slot.id] || []).map((id) => moduleMap.get(id)).filter(Boolean))).join("")}
            </div>
            <div class="integration-canvas-stage">
              <div class="integration-floating-module">
                ${renderIntegrationPluginModule(moduleMap.get("composio_external_apps") || moduleMap.get("cloudflare_runtime") || dockModules[0], { floating: true })}
              </div>
              <div class="integration-circuit-line one" aria-hidden="true"></div>
              <div class="integration-circuit-line two" aria-hidden="true"></div>
              <div class="integration-canvas-hint">
                <b>拖拽装载能力</b>
                <span>把能力拖入常用能力位，任务需要时 CEO 会优先调用。</span>
              </div>
            </div>
            <div class="integration-socket-zone right">
              ${slots.filter((slot) => slot.zone === "right").map((slot) => renderIntegrationSocketSlot(slot, (placements[slot.id] || []).map((id) => moduleMap.get(id)).filter(Boolean))).join("")}
            </div>
            <div class="integration-socket-rail right" aria-hidden="true"></div>
            <div class="integration-socket-zone bottom">
              ${slots.filter((slot) => slot.zone === "bottom").map((slot) => renderIntegrationSocketSlot(slot, (placements[slot.id] || []).map((id) => moduleMap.get(id)).filter(Boolean))).join("")}
            </div>
          </div>
        </article>

        <aside class="plugin-dock-panel" data-plugin-dock>
          <div class="plugin-dock-head">
            <div>
              <h3>能力插件库</h3>
              <p>拖入能力位，或点击“装载”。未装载的可用能力仍可由 CEO 按需调用。</p>
            </div>
            <button class="plugin-market-button" type="button" data-open-skill-marketplace>插件市场</button>
          </div>
          <label class="plugin-dock-search">
            <span>${lineIcon(`<circle cx="11" cy="11" r="6"></circle><path d="m16 16 4 4"></path>`)}</span>
            <input type="search" value="${escapeHtml(integrationDockQuery)}" data-integration-dock-search aria-label="用老板语言搜索能力" placeholder="我想让 lamboo 能……例如：发企业微信群消息" autocomplete="off" />
            ${integrationDockQuery ? '<button type="button" data-clear-integration-dock-search aria-label="清空搜索">×</button>' : ""}
          </label>
          <div class="plugin-dock-categories" role="tablist" aria-label="能力分类">
            ${ownerCategories.map(([id, label]) => {
              const count = dockModules.filter((plugin) => integrationPluginOwnerCategories(plugin, recommendationIds).includes(id)).length;
              return `<button type="button" role="tab" aria-selected="${integrationDockCategory === id ? "true" : "false"}" class="${integrationDockCategory === id ? "active" : ""}" data-integration-dock-category="${escapeHtml(id)}"><span>${escapeHtml(label)}</span><small>${escapeHtml(count)}</small></button>`;
            }).join("")}
          </div>
          <div class="plugin-dock-filter">
            <span>${integrationDockQuery ? "搜索结果" : escapeHtml(ownerCategories.find(([id]) => id === integrationDockCategory)?.[1] || "能力")} · ${escapeHtml(dockRows.length)} 项${integrationDockQuery ? ` · “${escapeHtml(integrationDockQuery)}”` : ""}</span>
            <i></i>
          </div>
          <div class="plugin-dock-list" data-plugin-dock-list data-scroll-key="integrations:dock">
            ${dockRows.map(({ plugin }) => renderIntegrationPluginModule(plugin, { dock: true, recommended: plugin.recommended })).join("") || '<div class="integration-empty-dock"><strong>没有找到匹配能力</strong><p>换一种老板语言描述，或进入插件市场查看可接入能力。</p></div>'}
          </div>
        </aside>
      </div>

      <article class="integration-recent-panel">
        <div class="integration-recent-head">
          <h3>最近调用</h3>
          <button class="ghost-link" type="button" data-tab-jump="runs">查看所有调用</button>
        </div>
        <div class="integration-recent-strip">
          ${recentRuns.map((run) => renderIntegrationRecentRun(run)).join("") || '<div class="integration-recent-empty">Agent 调用外部能力后会显示在这里。</div>'}
        </div>
      </article>
    </section>
  `;
}

function getLegacyIntegrationSocketSlots() {
  return [
    { id: "social_media", label: "Social Media", title: "绀惧獟涓庣嚎绱?", defaultPluginId: "douyin" },
    { id: "workspace", label: "Workspace", title: "鍔炲叕鍗忎綔", defaultPluginId: "google_workspace" },
    { id: "document_ai", label: "Document AI", title: "鏂囨。鏅鸿兘", defaultPluginId: "document_office" },
    { id: "payment", label: "Payment", title: "鏀粯涓庤鍗?", defaultPluginId: "billing_payments" },
    { id: "data_source", label: "Data Source", title: "涓氬姟鏁版嵁婧?", defaultPluginId: "data_source_connector" },
    { id: "custom_api", label: "Custom API", title: "澶栭儴 API", defaultPluginId: "composio_external_apps" },
  ];
}

function getRadialIntegrationSocketSlots() {
  return [
    { id: "workspace", zone: "top", label: "Workspace", title: "鍔炲叕鍗忎綔", defaultPluginId: "google_workspace" },
    { id: "data_source", zone: "top", label: "Data Source", title: "涓氬姟鏁版嵁婧?", defaultPluginId: "data_source_connector" },
    { id: "social_media", zone: "left", label: "Social Media", title: "绀惧獟涓庣嚎绱?", defaultPluginId: "douyin" },
    { id: "document_ai", zone: "left", label: "Document AI", title: "鏂囨。鏅鸿兘", defaultPluginId: "document_office" },
    { id: "payment", zone: "right", label: "Payment", title: "鏀粯涓庤鍗?", defaultPluginId: "billing_payments" },
    { id: "custom_api", zone: "right", label: "Custom API", title: "澶栭儴 API", defaultPluginId: "composio_external_apps" },
    { id: "notification", zone: "bottom", label: "Notification", title: "閫氱煡涓庡洖娴?", defaultPluginId: "notifications" },
    { id: "media_qa", zone: "bottom", label: "Media / QA", title: "瑙嗛涓庨獙鏀?", defaultPluginId: "remotion_video" },
  ];
}

function getIntegrationSocketSlots() {
  const defaults = [
    "douyin",
    "google_workspace",
    "document_office",
    "billing_payments",
    "data_source_connector",
    "composio_external_apps",
    "email",
    "remotion_video",
  ];
  return Array.from({ length: 16 }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return {
      id: `socket_${number}`,
      zone: "top",
      label: `常用能力位 ${number}`,
      title: `能力位 ${number}`,
      defaultPluginId: defaults[index] || "",
    };
  });
}

function getIntegrationWorkbenchPlacements(modules = []) {
  const available = new Set(modules.map((item) => item.id));
  const slots = getIntegrationSocketSlots();
  if (!integrationWorkbenchPlacements) {
    try {
      integrationWorkbenchPlacements = JSON.parse(localStorage.getItem("integrationWorkbenchPlacements") || "{}") || {};
    } catch {
      integrationWorkbenchPlacements = {};
    }
  }
  const hasSavedForCurrentBoard = slots.some((slot) => Object.prototype.hasOwnProperty.call(integrationWorkbenchPlacements, slot.id));
  const normalized = {};
  for (const slot of slots) {
    const saved = integrationWorkbenchPlacements[slot.id];
    const savedIds = Array.isArray(saved) ? saved : (saved ? [saved] : []);
    const ids = [];
    for (const id of savedIds) {
      if (available.has(id) && !ids.includes(id)) ids.push(id);
    }
    if (!ids.length && !hasSavedForCurrentBoard && available.has(slot.defaultPluginId)) ids.push(slot.defaultPluginId);
    const foundation = modules.find((item) => item.systemFoundation && item.defaultSocketId === slot.id);
    normalized[slot.id] = foundation ? [foundation.id] : ids.slice(0, 1);
  }
  if (JSON.stringify(integrationWorkbenchPlacements) !== JSON.stringify(normalized)) {
    localStorage.setItem("integrationWorkbenchPlacements", JSON.stringify(normalized));
  }
  integrationWorkbenchPlacements = normalized;
  return normalized;
}

function saveIntegrationWorkbenchPlacements(placements = {}) {
  integrationWorkbenchPlacements = placements;
  localStorage.setItem("integrationWorkbenchPlacements", JSON.stringify(placements));
}

function buildIntegrationPluginModules(profile = {}, skillCapabilities = [], dataSources = []) {
  const skillMap = new Map(skillCapabilities.map((item) => [item.id, item]));
  const deployment = profile.deployment || {};
  const email = profile.email || {};
  const notifications = profile.notifications || {};
  const watermark = profile.watermark || {};
  const signature = profile.signature || {};
  const douyinMessaging = profile.douyinMessaging || {};
  const douyin = dataSources.find((source) => source.type === "douyin");
  const hasOperationalSource = dataSources.some(isOperationalDataSource);
  const skillModule = (id, fallback) => {
    const skill = skillMap.get(id);
    const skillState = skill || {};
    const ready = skillState.status === "ready";
    const enabled = skillState.enabled !== false;
    return {
      id,
      kind: "skill",
      skillId: id,
      name: skillState.name || fallback.name,
      type: fallback.type,
      description: skill ? ownerSkillSummary(skillState) : fallback.description,
      businessPurpose: fallback.businessPurpose || fallback.description,
      category: fallback.category,
      ready,
      enabled,
      status: skillState.status || "needs_config",
      allowedByPlan: true,
      capabilities: skillState.capabilities || [id],
      permissions: skillState.permissions || [],
      productionStatus: skillState.productionStatus || "",
      productionReady: Boolean(skillState.productionReady),
      productionSeverity: skillState.productionSeverity || "",
      productionStatusLabel: skillState.productionStatusLabel || "",
      productionTone: skillState.productionTone || "",
      productionReason: skillState.productionReason || "",
      productionNextStep: skillState.productionNextStep || "",
      icon: fallback.icon || renderSkillCapabilityIcon(skillState.category ? skillState : { category: fallback.skillCategory || fallback.category }),
    };
  };
  return [
    {
      id: "douyin",
      kind: "profile",
      profileSection: "datasources",
      name: "抖音商户后台",
      type: "Social",
      description: douyin ? `${douyin.accountName || douyin.name || "抖音账号"} / ${douyin.mode || "csv_import"}` : "读取订单、评价、退款和经营线索",
      businessPurpose: "查看店铺订单、退款、评价和需要老板处理的经营异常",
      capabilities: ["douyin_data", "commerce_monitoring", "customer_service"],
      category: "Social",
      ready: Boolean(douyin && isOperationalDataSource(douyin)),
      enabled: true,
      icon: renderDataSourceIcon("douyin"),
    },
    skillModule("google_workspace", {
      name: "Google Workspace",
      type: "Workspace",
      description: "Gmail、Drive、Sheets、Calendar 和 Docs",
      businessPurpose: "读取邮件、网盘、表格、日历和在线文档",
      category: "Workspace",
      skillCategory: "workspace",
      icon: googleWorkspaceIcon(),
    }),
    skillModule("document_office", {
      name: "Office Document Intelligence",
      type: "Documents",
      description: "本地处理 PDF、Word、Excel 和 PPT",
      businessPurpose: "处理 PDF、Word、Excel、PPT、签名和水印",
      category: "Documents",
      skillCategory: "documents",
      icon: documentIcon(),
    }),
    {
      id: "billing_payments",
      kind: "system",
      configId: "billing_payments",
      name: "支付网关",
      type: "Payment",
      description: "支付宝、微信支付订单与套餐开通",
      category: "Payments",
      businessPurpose: "管理 lamboo 套餐订单、支付回调和开通状态",
      ready: Boolean(state.billingGateway?.mainlandPayments?.enabled || state.billingGateway?.provider?.provider),
      enabled: true,
      systemFoundation: true,
      locked: true,
      defaultSocketId: "socket_04",
      capabilities: ["subscription_billing", "payment_webhook"],
      icon: lineIcon(`<rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M3 9h18M7 15h4"></path>`),
    },
    {
      id: "data_source_connector",
      kind: "profile",
      profileSection: "datasources",
      name: "企业数据源",
      type: "Data",
      description: hasOperationalSource ? "已接入业务数据源" : "连接表格、Webhook、CRM 和业务事件",
      businessPurpose: "汇总表格、Webhook、CRM 和业务系统中的经营数据",
      capabilities: ["data_source", "spreadsheet_data", "business_webhook"],
      category: "Data",
      ready: hasOperationalSource,
      enabled: true,
      icon: dataSourceStackIcon(),
    },
    skillModule("composio_external_apps", {
      name: "External App Connector",
      type: "Custom API",
      description: "连接外部应用与服务",
      businessPurpose: "连接 CRM、项目管理、表格、客服和工单系统",
      category: "Custom",
      skillCategory: "external_apps",
    }),
    {
      id: "email",
      kind: "profile",
      profileSection: "email",
      name: "邮箱收发",
      type: "Workspace",
      description: email.username || "发送邮件、处理附件和定时扫描收件箱",
      businessPurpose: "收发业务邮件、处理附件并按任务扫描收件箱",
      capabilities: ["email_delivery", "email_inbox", "attachment_delivery"],
      category: "Workspace",
      ready: Boolean(email.enabled && email.smtpHost && email.username && email.smtpPassword),
      enabled: email.enabled !== false,
      icon: renderProfileConfigIcon("email"),
    },
    {
      id: "douyin_messages",
      kind: "profile",
      profileSection: "douyin_messages",
      name: "抖音私信回复助手",
      type: "Social",
      description: "生成回复建议，人工确认后发送",
      businessPurpose: "结合客户上下文生成私信回复，并在授权后发送",
      capabilities: ["douyin_messages", "customer_service_reply"],
      category: "Social",
      ready: douyinMessaging.enabled !== false,
      enabled: douyinMessaging.enabled !== false,
      icon: renderDataSourceIcon("douyin"),
    },
    skillModule("azure_document_intelligence", {
      name: "Enterprise Document AI",
      type: "Documents",
      description: "OCR、表格抽取和复杂 PDF 解析",
      businessPurpose: "解析扫描件、复杂 PDF、表格和版面结构",
      category: "Documents",
      skillCategory: "documents",
    }),
    skillModule("firecrawl_web_access", {
      name: "Firecrawl",
      type: "Data",
      description: "公开网页抓取与变化监控",
      businessPurpose: "抓取公开网页、抽取信息并监控页面变化",
      category: "Data",
      skillCategory: "web_access",
    }),
    skillModule("cloudflare_runtime", {
      name: "Cloudflare Runtime",
      type: "Custom API",
      description: "公网部署、定时任务和入口服务",
      businessPurpose: "把应用发布到公网，并运行定时任务和入口服务",
      category: "Custom",
      skillCategory: "deployment",
    }),
    skillModule("vercel_runtime", {
      name: "Vercel",
      type: "Custom API",
      description: "网页与小应用公网发布",
      businessPurpose: "把网页和小应用发布成可分享的公网地址",
      category: "Custom",
      skillCategory: "deployment",
    }),
    skillModule("netlify_runtime", {
      name: "Netlify",
      type: "Custom API",
      description: "静态站点与 Web 应用公网发布",
      businessPurpose: "把静态站点和 Web 应用发布成可分享的公网地址",
      category: "Custom",
      skillCategory: "deployment",
    }),
    skillModule("courier_notifications", {
      name: "Courier",
      type: "Notification",
      description: "邮件、短信、Push 与群机器人通知",
      businessPurpose: "通过邮件、短信、Push 或群机器人发送通知",
      category: "Workspace",
      skillCategory: "notifications",
    }),
    {
      id: "notifications",
      kind: "profile",
      profileSection: "notifications",
      name: "企业消息推送",
      type: "Notification",
      description: notifications.webhookUrl ? `${notifications.provider || "Enterprise messaging"} configured` : "WeCom / Feishu / DingTalk",
      businessPurpose: "发送企业微信群消息、审批提醒、任务结果和经营日报",
      capabilities: ["enterprise_notifications", "group_webhook"],
      category: "Workspace",
      ready: Boolean(notifications.enabled && notifications.webhookUrl),
      enabled: notifications.enabled !== false,
      icon: renderProfileConfigIcon("notifications"),
    },
    {
      id: "documents",
      kind: "profile",
      profileSection: "documents",
      name: "签名与水印",
      type: "Documents",
      description: watermark.text || signature.signerName || "默认水印、电子签名和审批策略",
      businessPurpose: "给交付文件添加水印、签名并按审批策略处理",
      capabilities: ["document_watermark", "electronic_signature"],
      category: "Documents",
      ready: Boolean((watermark.enabled && watermark.text) || (signature.enabled && signature.imagePath)),
      enabled: (watermark.enabled || signature.enabled) !== false,
      icon: renderProfileConfigIcon("documents"),
    },
    skillModule("sentry_observability", {
      name: "Sentry",
      type: "Observability",
      description: "生产错误监控与回流",
      businessPurpose: "发现线上错误并回流给 QA 和客服跟进",
      category: "Data",
      skillCategory: "observability",
    }),
    skillModule("remotion_video", {
      name: "Remotion",
      type: "Media",
      description: "产品宣传视频和交付说明 MP4",
      businessPurpose: "生成产品介绍或交付说明视频",
      category: "Documents",
      skillCategory: "media",
    }),
    skillModule("typefully_social", {
      name: "Typefully",
      type: "Social",
      description: "社媒内容、排程和发布",
      businessPurpose: "生成社媒内容并安排发布时间",
      category: "Social",
      skillCategory: "social",
    }),
    skillModule("better_auth_identity", {
      name: "Better Auth",
      type: "Identity",
      description: "账号、企业空间、权限和 2FA",
      businessPurpose: "管理企业账号、空间、权限和二次验证",
      category: "Custom",
      skillCategory: "auth",
    }),
    skillModule("webapp_testing", {
      name: "Webapp Testing",
      type: "QA",
      description: "页面自动验收与回归测试",
      businessPurpose: "自动打开页面并验收关键业务流程",
      category: "Custom",
      skillCategory: "qa",
    }),
  ];
}

function renderIntegrationSocketSlot(slot = {}, plugins = [], recommendation = null) {
  const items = (Array.isArray(plugins) ? plugins : [plugins]).filter(Boolean);
  const recommendationPlugin = recommendation?.plugin || recommendation;
  const recommendationReason = recommendation?.reason || "与当前任务能力缺口匹配";
  const connected = items.length > 0;
  const ready = items.some((plugin) => plugin.ready);
  const called = items.some((plugin) => plugin.called);
  const newlyPlaced = integrationLastPlaced?.socketId === slot.id && Date.now() - integrationLastPlaced.at < 5000;
  const recommended = !connected && Boolean(recommendationPlugin);
  return `
    <div class="integration-socket-slot ${connected ? "is-filled" : "is-empty"} ${ready ? "is-ready" : ""} ${called ? "is-called" : ""} ${newlyPlaced ? "just-loaded" : ""} ${recommended ? "is-recommended" : ""}" data-socket-id="${escapeHtml(slot.id)}" data-socket-zone="${escapeHtml(slot.zone || "")}">
      <span class="socket-contact left"></span>
      <span class="socket-contact right"></span>
      ${newlyPlaced ? '<span class="integration-load-signal" aria-hidden="true"></span>' : ""}
      <div class="socket-slot-label">
        <strong>${escapeHtml(slot.title)}</strong>
        <span>${escapeHtml(slot.label)}</span>
      </div>
      ${items.length ? `
        <div class="socket-plugin-stack">
          ${items.map((plugin) => renderIntegrationPluginModule(plugin, { slotted: true })).join("")}
        </div>
      ` : `
        <div class="socket-placeholder">
          <span>+</span>
          <strong>${recommendationPlugin ? `推荐装载 ${escapeHtml(recommendationPlugin.name)}` : "拖入能力插件"}</strong>
          <small>${recommendationPlugin ? escapeHtml(recommendationReason) : "也可以点击插件上的“装载”"}</small>
        </div>
      `}
    </div>
  `;
}

function renderIntegrationPluginModule(plugin = null, options = {}) {
  if (!plugin) return "";
  const slotted = Boolean(options.slotted);
  const pluginState = getIntegrationPluginState(plugin, slotted);
  const productionTone = plugin.productionTone || (plugin.productionReady ? "ready" : plugin.kind === "skill" ? "blocked" : "");
  const productionLabel = plugin.productionStatusLabel || "";
  const productionTitle = [plugin.productionReason, plugin.productionNextStep].filter(Boolean).join(" ");
  const managementAction = plugin.configId
    ? `<button class="plugin-action" type="button" data-config-skill="${escapeHtml(plugin.configId)}">管理</button>`
    : plugin.kind === "skill"
      ? `<button class="plugin-action" type="button" data-config-skill="${escapeHtml(plugin.skillId)}">${plugin.ready ? "管理" : "连接"}</button>`
      : plugin.profileSection
        ? `<button class="plugin-action" type="button" data-open-profile-section="${escapeHtml(plugin.profileSection)}">${plugin.ready ? "管理" : "连接"}</button>`
        : `<button class="plugin-action" type="button" data-open-skill-marketplace>查看详情</button>`;
  const toggleAction = plugin.kind === "skill"
    ? `<button class="plugin-action subtle" type="button" data-skill-toggle="${escapeHtml(plugin.skillId)}" data-enabled="${plugin.enabled ? "false" : "true"}">${plugin.enabled ? "停用" : "启用"}</button>`
    : plugin.profileSection && plugin.profileSection !== "datasources"
      ? `<button class="plugin-action subtle" type="button" data-profile-toggle="${escapeHtml(plugin.profileSection)}" data-enabled="${plugin.enabled ? "false" : "true"}">${plugin.enabled ? "停用" : "启用"}</button>`
      : "";
  const placementAction = options.dock && !plugin.locked
    ? `<button class="plugin-action load" type="button" data-place-plugin="${escapeHtml(plugin.id)}">装载</button>`
    : slotted && !plugin.locked
      ? `<button class="plugin-action remove" type="button" data-remove-plugin="${escapeHtml(plugin.id)}">移出</button>`
      : plugin.locked
        ? `<span class="plugin-locked-label">系统固定</span>`
        : "";
  return `
    <div class="plugin-module ${options.floating ? "floating" : ""} ${options.dock ? "dock-item" : ""} ${slotted ? "slotted" : ""} ${plugin.locked ? "is-locked" : ""} ${options.recommended || plugin.recommended ? "is-recommended" : ""} ${plugin.called ? "is-called" : ""} ${plugin.ready ? "ready" : "pending"}" draggable="false" data-plugin-id="${escapeHtml(plugin.id)}" aria-label="${escapeHtml(`${plugin.name}，${pluginState.label}`)}">
      <span class="plugin-grip" aria-hidden="true"></span>
      <span class="plugin-logo">${plugin.icon || renderSkillCapabilityIcon({ category: plugin.category })}</span>
      <span class="plugin-copy">
        <strong>${escapeHtml(plugin.name)}</strong>
        <small>${escapeHtml(plugin.businessPurpose || plugin.description)}</small>
        <em class="plugin-state-pill ${escapeHtml(pluginState.tone)}">${escapeHtml(pluginState.label)}</em>
        ${productionLabel ? `<em class="plugin-production-pill ${escapeHtml(productionTone)}" title="${escapeHtml(productionTitle)}">${escapeHtml(productionLabel)}</em>` : ""}
      </span>
      <span class="plugin-actions">${managementAction}${toggleAction}${placementAction}</span>
    </div>
  `;
}

function integrationPluginSocketId(placements = {}, pluginId = "") {
  return Object.keys(placements).find((socketId) => {
    const ids = Array.isArray(placements[socketId]) ? placements[socketId] : [placements[socketId]].filter(Boolean);
    return ids.includes(pluginId);
  }) || "";
}

function commitIntegrationPluginPlacement(pluginId, socketId, options = {}) {
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  const plugin = modules.find((item) => item.id === pluginId);
  if (!plugin) return false;
  if (plugin.locked && plugin.defaultSocketId !== socketId) return false;
  const current = Object.fromEntries(
    Object.entries(getIntegrationWorkbenchPlacements(modules)).map(([key, ids]) => [key, [...(Array.isArray(ids) ? ids : [ids].filter(Boolean))]]),
  );
  for (const key of Object.keys(current)) {
    current[key] = current[key].filter((id) => id !== pluginId);
  }
  current[socketId] = [pluginId];
  saveIntegrationWorkbenchPlacements(current);
  integrationLastPlaced = { pluginId, socketId, at: Date.now() };
  const demand = getIntegrationMissionDemand(modules, current);
  if (options.notice !== false) {
    integrationWorkbenchNotice = plugin.ready
      ? {
          tone: "ok",
          title: `${plugin.name} 已加入 CEO 常用能力`,
          message: "任务需要时会优先调用；原有授权和启用状态没有改变。",
        }
      : {
          tone: "warn",
          title: `${plugin.name} 已装载，等待授权`,
          message: "能力位已保留。完成官方账号授权后会自动检查连接，并继续原任务。",
        };
  }
  if (!plugin.ready && options.openConfig !== false) {
    const resumeMission = demand.matchedPluginIds.includes(plugin.id) ? demand.mission : null;
    openIntegrationPluginConfiguration(plugin, resumeMission);
  }
  if (options.render !== false) render();
  return true;
}

function placeIntegrationPluginIntoSocket(pluginId, socketId) {
  if (!pluginId || !socketId) return false;
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  const plugin = modules.find((item) => item.id === pluginId);
  if (!plugin) return false;
  const current = getIntegrationWorkbenchPlacements(modules);
  const targetPluginId = (current[socketId] || []).find((id) => id !== pluginId) || "";
  if (!targetPluginId) return commitIntegrationPluginPlacement(pluginId, socketId);
  const targetPlugin = modules.find((item) => item.id === targetPluginId);
  if (targetPlugin?.locked) {
    integrationWorkbenchNotice = {
      tone: "info",
      title: "该能力位由系统固定使用",
      message: "请选择其他空能力位；系统底座不会被替换或移出。",
    };
    render();
    return false;
  }
  integrationPlacementConflict = {
    pluginId,
    socketId,
    sourceSocketId: integrationPluginSocketId(current, pluginId),
    targetPluginId,
  };
  render();
  return false;
}

function resolveIntegrationPlacementConflict(mode = "cancel") {
  const conflict = integrationPlacementConflict;
  integrationPlacementConflict = null;
  if (!conflict || mode === "cancel") {
    render();
    return false;
  }
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  const plugin = modules.find((item) => item.id === conflict.pluginId);
  const targetPlugin = modules.find((item) => item.id === conflict.targetPluginId);
  if (!plugin || !targetPlugin || targetPlugin.locked) {
    integrationWorkbenchNotice = {
      tone: "warn",
      title: "无法调整能力位",
      message: "能力状态已经变化，请重新选择目标能力位。",
    };
    render();
    return false;
  }
  const current = Object.fromEntries(
    Object.entries(getIntegrationWorkbenchPlacements(modules)).map(([key, ids]) => [key, [...(Array.isArray(ids) ? ids : [ids].filter(Boolean))]]),
  );
  for (const key of Object.keys(current)) {
    current[key] = current[key].filter((id) => ![plugin.id, targetPlugin.id].includes(id));
  }
  let swapDestination = conflict.sourceSocketId;
  if (mode === "swap" && !swapDestination) {
    swapDestination = getIntegrationSocketSlots()
      .find((slot) => slot.id !== conflict.socketId && !(current[slot.id] || []).length)?.id || "";
  }
  if (mode === "swap" && !swapDestination) {
    integrationWorkbenchNotice = {
      tone: "warn",
      title: "没有可交换的空能力位",
      message: "可以选择“替换能力”，或先移出一个不常用能力。",
    };
    render();
    return false;
  }
  current[conflict.socketId] = [plugin.id];
  if (mode === "swap") current[swapDestination] = [targetPlugin.id];
  saveIntegrationWorkbenchPlacements(current);
  integrationLastPlaced = { pluginId: plugin.id, socketId: conflict.socketId, at: Date.now() };
  const demand = getIntegrationMissionDemand(modules, current);
  integrationWorkbenchNotice = {
    tone: "ok",
    title: mode === "swap" ? "两个能力已交换位置" : `${plugin.name} 已替换常用能力`,
    message: mode === "swap"
      ? `${plugin.name} 与 ${targetPlugin.name} 的常用位置已互换，授权与启用状态均保持不变。`
      : `${targetPlugin.name} 只被移出核心面板，授权仍保留；${plugin.name} 会在任务需要时优先调用。`,
  };
  if (!plugin.ready) {
    openIntegrationPluginConfiguration(plugin, demand.matchedPluginIds.includes(plugin.id) ? demand.mission : null);
  }
  render();
  return true;
}

async function loadIntegrationTaskCapabilities() {
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  const current = Object.fromEntries(
    Object.entries(getIntegrationWorkbenchPlacements(modules)).map(([key, ids]) => [key, [...(Array.isArray(ids) ? ids : [ids].filter(Boolean))]]),
  );
  const demand = getIntegrationMissionDemand(modules, current);
  const plugins = demand.pendingPluginIds
    .map((id) => modules.find((item) => item.id === id))
    .filter((plugin) => plugin && !plugin.systemFoundation);
  const emptySlots = getIntegrationSocketSlots().filter((slot) => !(current[slot.id] || []).length);
  if (!plugins.length) {
    integrationWorkbenchNotice = {
      tone: "info",
      title: "当前任务能力已经装载",
      message: "无需重复操作；CEO 会按任务计划继续调用。",
    };
    render();
    return false;
  }
  if (emptySlots.length < plugins.length) {
    integrationWorkbenchNotice = {
      tone: "warn",
      title: "常用能力位不足",
      message: `还需要 ${plugins.length} 个能力位，目前只有 ${emptySlots.length} 个空位。请先移出不常用能力，或逐个选择替换。`,
    };
    render();
    return false;
  }
  plugins.forEach((plugin, index) => {
    for (const key of Object.keys(current)) current[key] = current[key].filter((id) => id !== plugin.id);
    current[emptySlots[index].id] = [plugin.id];
  });
  saveIntegrationWorkbenchPlacements(current);
  const firstPlugin = plugins[0];
  integrationLastPlaced = { pluginId: firstPlugin.id, socketId: emptySlots[0].id, at: Date.now() };
  integrationWorkbenchNotice = {
    tone: "ok",
    title: `已装载 ${plugins.length} 项任务所需能力`,
    message: "已配置能力可以直接调用；待授权能力会依次引导连接，全部就绪后自动继续原任务。",
  };
  const firstPending = plugins.find((plugin) => !plugin.ready);
  if (firstPending) {
    openIntegrationPluginConfiguration(firstPending, demand.mission);
    if (integrationPendingResume) {
      integrationPendingResume.remainingPluginIds = plugins
        .filter((plugin) => !plugin.ready && plugin.id !== firstPending.id)
        .map((plugin) => plugin.id);
    }
  } else if (demand.mission?.id) {
    integrationWorkbenchNotice = {
      tone: "working",
      title: "任务所需能力已经就绪",
      message: "无需再次授权，正在从能力阻塞处继续原任务。",
    };
  }
  render();
  if (!firstPending && demand.mission?.id) {
    await resumeMissionAfterIntegrationConfiguration(demand.mission.id, firstPlugin.id);
  }
  return true;
}

function removeIntegrationPluginFromSocket(pluginId) {
  if (!pluginId) return false;
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  const plugin = modules.find((item) => item.id === pluginId);
  if (plugin?.locked) {
    integrationWorkbenchNotice = {
      tone: "info",
      title: "系统底座不能移出",
      message: "支付网关属于 lamboo 自身的套餐与订单底座，不是客户业务插件；可以管理配置，但不会从能力板移除。",
    };
    render();
    return false;
  }
  const current = { ...getIntegrationWorkbenchPlacements(modules) };
  let changed = false;
  for (const key of Object.keys(current)) {
    const ids = Array.isArray(current[key]) ? current[key] : (current[key] ? [current[key]] : []);
    const nextIds = ids.filter((id) => id !== pluginId);
    if (nextIds.length !== ids.length) changed = true;
    current[key] = nextIds;
  }
  if (!changed) return false;
  saveIntegrationWorkbenchPlacements(current);
  integrationWorkbenchNotice = {
    tone: "info",
    title: `${plugin?.name || "能力"} 已移出`,
    message: "仅取消了常用能力位置；已有授权、启用状态和按需调用能力保持不变。",
  };
  render();
  return true;
}

function renderIntegrationRecentRun(run = {}) {
  const skillId = skillIdFromToolRun(run);
  const skill = skillId ? findClientSkill(skillId) : null;
  return `
    <div class="integration-recent-chip">
      <span class="plugin-logo mini">${skill ? renderSkillCapabilityIcon(skill) : lineIcon(`<path d="M4 12h16M12 4v16"></path>`)}</span>
      <div>
        <strong>${escapeHtml(run.tool || skill?.name || run.name || "Agent 调用")}</strong>
        <small>${escapeHtml(ownerToolRunSummary(run))}</small>
      </div>
      ${renderEnterpriseStatus(run.status || "queued")}
      <time>${escapeHtml(formatTime(run.finishedAt || run.startedAt || run.createdAt))}</time>
    </div>
  `;
}

function renderIntegrationConnectorRow(item = {}) {
  return `
    <div class="integration-connector-row ${item.ready ? "ready" : "blocked"}">
      <span class="integration-connector-icon">${item.icon}</span>
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.desc)}</p>
      </div>
      ${renderEnterpriseStatus(item.ready ? "ready" : "needs_config", item.ready ? "宸茶繛鎺?" : "寰呰繛鎺?")}
      <button class="ghost-link" type="button" data-open-profile-section="${escapeHtml(item.action)}">绠＄悊</button>
    </div>
  `;
}

function renderOwnerSkillCapabilityRow(item = {}) {
  const ready = item.status === "ready";
  const enabled = item.enabled !== false;
  const definition = getSkillConfigDefinition(item.id);
  const statusLabel = !enabled ? "Disabled" : ready ? "Connected" : "Needs authorization";
  const statusTone = !enabled ? "muted" : ready ? "ready" : "needs_config";
  const primaryLabel = definition.builtIn ? (ready ? "鏌ョ湅" : "妫€鏌?") : (ready ? "鎺堟潈" : "杩炴帴");
  return `
    <div class="skill-compact-row ${ready ? "ready" : "blocked"} ${enabled ? "" : "disabled"}">
      ${renderSkillCapabilityIcon(item)}
      <div class="skill-compact-main">
        <div class="skill-compact-title">
          <strong>${escapeHtml(item.name || item.id || "Skill")}</strong>
          ${renderEnterpriseStatus(statusTone, statusLabel)}
          </div>
        <p>${escapeHtml(ownerSkillSummary(item))}</p>
      </div>
      <div class="skill-compact-actions">
        <button class="ghost-link" type="button" data-config-skill="${escapeHtml(item.id)}" ${busy ? "disabled" : ""}>${escapeHtml(primaryLabel)}</button>
        <button class="ghost-link" type="button" data-skill-toggle="${escapeHtml(item.id)}" data-enabled="${enabled ? "false" : "true"}" ${busy ? "disabled" : ""}>${enabled ? "鍋滅敤" : "鍚敤"}</button>
      </div>
    </div>
  `;
}

function renderSkillCapabilityIcon(item = {}) {
  const category = String(item.category || "").toLowerCase();
  const icons = {
    external_apps: "grid",
    workspace: "mail",
    documents: "doc",
    web_access: "search",
    qa: "check",
    deployment: "cloud",
    notifications: "bell",
    observability: "pulse",
    media: "video",
    social: "share",
    auth: "lock",
  };
  const key = icons[category] || "grid";
  return `<span class="skill-icon skill-icon-${key}" aria-hidden="true"></span>`;
}

function renderMarketplacePluginIcon(entry = {}, className = "marketplace-card-icon") {
  const src = String(entry?.icon?.src || "").trim();
  const alt = String(entry?.icon?.alt || `${entry?.name || "Plugin"} 图标`).trim();
  const fallback = renderSkillCapabilityIcon({ category: entry?.category || "core" });
  if (!src) {
    return `<span class="${escapeHtml(className)} marketplace-plugin-icon fallback" aria-label="${escapeHtml(alt)}">${fallback}</span>`;
  }
  return `
    <span class="${escapeHtml(className)} marketplace-plugin-icon">
      <img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" onerror="this.hidden=true; this.nextElementSibling.hidden=false">
      <span class="marketplace-plugin-icon-fallback" hidden>${fallback}</span>
    </span>
  `;
}

function ownerSkillSummary(item = {}) {
  const summaries = {
    composio_external_apps: "连接外部业务系统并执行已授权动作",
    google_workspace: "读取邮件、网盘、表格、日历和在线文档",
    document_office: "处理 PDF、Word、Excel、PPT、签名和水印",
    azure_document_intelligence: "解析复杂文档、扫描件、表格和引用来源",
    firecrawl_web_access: "抓取网页、抽取信息并监控公开页面变化",
    web_research: "检索公开网页、读取 URL、生成带来源引用的研究结果",
    webapp_testing: "自动打开页面并验收关键流程",
    vercel_runtime: "将网页和小应用发布到 Vercel 公网地址",
    netlify_runtime: "将静态站点和 Web 应用发布到 Netlify",
    cloudflare_runtime: "将应用发布到公网并运行定时任务",
    courier_notifications: "通过邮件、短信或群机器人发送通知",
    sentry_observability: "发现线上错误并回流给 QA 与客服跟进",
    remotion_video: "生成产品介绍或交付说明视频",
    typefully_social: "生成社媒内容并安排发布时间",
    better_auth_identity: "管理老板账号、企业空间、权限和二次验证",
    artifact_verification: "核验任务产物、执行记录和验收证据",
  };
  if (summaries[item.id]) return summaries[item.id];
  const serverSummary = cleanDisplayText(item.ownerVisibleSummary || "").trim();
  if (serverSummary && !containsMojibakeText(serverSummary)) return serverSummary;
  return (item.capabilities || []).slice(0, 2).join(" / ") || "CEO 可调用的企业能力";
}

function ownerSkillNextStep(item = {}) {
  const serverNextStep = cleanDisplayText(item.ownerNextStep || "").trim();
  if (serverNextStep && !containsMojibakeText(serverNextStep)) return serverNextStep;
  if (item.status === "ready") return "CEO 可以直接调用此能力。";
  const missing = skillNextStepOwnerLabels(item);
  return missing ? `下一步：${missing}` : "下一步：完成授权";
}

function findClientSkill(skillId = "") {
  return (state?.skillCapabilities || []).find((item) => item.id === skillId) || null;
}

function skillIdFromToolRun(run = {}) {
  const match = String(run.tool || "").match(/^skill:([^:]+):/);
  return match ? match[1] : "";
}

function ownerSkillActionMessage(skillId = "", fallback = "当前能力还需要授权或配置。") {
  const item = findClientSkill(skillId);
  if (!item) return fallback;
  const nextStep = ownerSkillNextStep(item);
  return `${item.name || "这个能力"}：${nextStep || fallback}`;
}

function ownerPreflightStatusMessage(run = {}) {
  const output = run.output || {};
  const skillId = skillIdFromToolRun(run);
  if (!String(run.tool || "").includes(":test")) return "";
  if (output.adapterMode === "mock") return "内部检查可用";
  if (run.status === "blocked" || output.safeToExecute === false) {
    return ownerSkillActionMessage(skillId, "需要完成授权或配置。");
  }
  if (output.preflightType === "local_runtime" && output.runtimeVerified) {
    return "本地运行时可用";
  }
  if (output.verifiedScope === "configuration_present_only" && output.externalProviderContacted === false) {
    return "配置已保存，将在真实动作执行时验证服务商连接";
  }
  if (output.connectionVerified) return "服务商连接已验证";
  return output.message ? "连接检查已完成" : "";
}

function ownerToolRunSummary(run = {}) {
  const skillId = skillIdFromToolRun(run);
  const preflightMessage = ownerPreflightStatusMessage(run);
  if (preflightMessage) return truncateText(preflightMessage, 42);
  const raw = String(run.summary || run.action || run.error || "").trim();
  if (skillId && run.status === "blocked") {
    return truncateText(ownerSkillActionMessage(skillId, "Authorization or configuration is required."), 42);
  }
  if (/missing configuration|api[_ -]?key|token|secret|client[_ -]?secret|refresh[_ -]?token|module:/i.test(raw)) {
    return truncateText(skillId ? ownerSkillActionMessage(skillId, "Authorization or configuration is required.") : "Authorization or configuration is required.", 42);
  }
  return truncateText(raw || "-", 42);
}

function skillConfigOwnerLabel(value = "") {
  const text = String(value || "").toLowerCase();
  if (!text) return "";
  if (text.includes("disabled")) return "重新启用此能力";
  if (text.includes("google")) return "连接 Google Workspace 授权";
  if (text.includes("azure")) return "连接企业文档解析服务";
  if (text.includes("firecrawl")) return "连接网页采集服务";
  if (text.includes("cloudflare")) return "配置公网发布账号";
  if (text.includes("courier")) return "连接通知渠道";
  if (text.includes("sentry")) return "连接错误监控账号";
  if (text.includes("typefully")) return "连接社媒发布账号";
  if (text.includes("composio")) return "连接外部应用中心";
  if (text.includes("better_auth") || text.includes("auth")) return "配置企业账号权限";
  if (text.includes("playwright")) return "安装页面验收运行时";
  if (text.includes("remotion")) return "安装视频生成运行时";
  if (text.includes("module:")) return "安装本地运行能力";
  if (text.includes("one_of")) return "选择一种授权方式";
  if (text.includes("account")) return "配置账号 ID";
  if (text.includes("endpoint")) return "配置服务地址";
  if (text.includes("token") || text.includes("key") || text.includes("secret")) return "补充授权凭证";
  return "补充连接配置";
}

function skillNextStepText(item = {}) {
  const labels = [...new Set((item.missingConfig || []).map(skillConfigOwnerLabel).filter(Boolean))];
  if (!labels.length) return "鍙 CEO 璁″垝璋冪敤";
  return `涓嬩竴姝ワ細${labels.slice(0, 2).join(" / ")}`;
}

function skillNextStepOwnerLabels(item = {}) {
  return [...new Set((item.missingConfig || []).map(skillConfigOwnerLabel).filter(Boolean))]
    .slice(0, 2)
    .join(" / ");
}

function renderOwnerSkillCapabilityCard(item = {}) {
  const ready = item.status === "ready";
  const enabled = item.enabled !== false;
  const caps = (item.capabilities || []).slice(0, 2);
  const definition = getSkillConfigDefinition(item.id);
  const statusLabel = !enabled ? "Disabled" : ready ? "Connected" : "Needs authorization";
  const statusTone = !enabled ? "muted" : ready ? "ready" : "needs_config";
  const primaryLabel = definition.builtIn ? (ready ? "Connected" : "Check") : (ready ? "Authorize" : "Connect");
  const nextStep = ready ? "CEO can call this capability directly." : (definition.builtIn ? "Check the local runtime." : "Click connect and complete authorization.");
  return `
    <article class="skill-card ${ready ? "ready" : "blocked"} ${enabled ? "" : "disabled"}">
      <div class="skill-card-head">
        ${renderSkillCapabilityIcon(item)}
        ${renderEnterpriseStatus(statusTone, statusLabel)}
      </div>
      <strong>${escapeHtml(item.name || item.id || "Skill")}</strong>
      <p>${escapeHtml(ownerSkillSummary(item) || caps.join(" / ") || item.category || "Agent capability")}</p>
      <small class="skill-next-clean">${escapeHtml(nextStep)}</small>
      <div class="skill-actions">
        <button class="ghost-link" type="button" data-config-skill="${escapeHtml(item.id)}" ${busy ? "disabled" : ""}>${escapeHtml(primaryLabel)}</button>
        <button class="ghost-link" type="button" data-skill-toggle="${escapeHtml(item.id)}" data-enabled="${enabled ? "false" : "true"}" ${busy ? "disabled" : ""}>${enabled ? "鍋滅敤" : "鍚敤"}</button>
      </div>
    </article>
  `;
}

function renderSkillCapabilityCard(item = {}) {
  const ready = item.status === "ready";
  const enabled = item.enabled !== false;
  const caps = (item.capabilities || []).slice(0, 2);
  const displayStatusLabel = item.ownerStatusLabel || (!enabled ? "Disabled" : ready ? "Connected" : "Needs authorization");
  const displaySummary = ownerSkillSummary(item);
  const displayNextStep = ownerSkillNextStep(item);
  const statusTone = !enabled ? "muted" : ready ? "ready" : "needs_config";
  const definition = getSkillConfigDefinition(item.id);
  const primaryLabel = definition.builtIn ? (ready ? "Connected" : "Check") : (ready ? "Authorize" : "Connect");
  return `
    <article class="skill-card ${ready ? "ready" : "blocked"} ${enabled ? "" : "disabled"}">
      <div class="skill-card-head">
        ${renderSkillCapabilityIcon(item)}
        ${renderEnterpriseStatus(statusTone, displayStatusLabel)}
      </div>
      <strong>${escapeHtml(item.name || item.id || "Skill")}</strong>
      <p>${escapeHtml(displaySummary || caps.join(" / ") || item.category || "Agent capability")}</p>
      <small class="skill-next-clean">${escapeHtml(displayNextStep || "CEO 鍙洿鎺ヨ皟鐢?")}</small>
      <div class="skill-actions">
        <button class="ghost-link" type="button" data-test-skill="${escapeHtml(item.id)}" data-mode="mock" ${busy ? "disabled" : ""}>娴嬭瘯</button>
        <button class="ghost-link" type="button" data-test-skill="${escapeHtml(item.id)}" data-mode="real" ${busy ? "disabled" : ""}>妫€鏌ヨ繛鎺?/button>
        <button class="ghost-link" type="button" data-validate-skill="${escapeHtml(item.id)}" ${busy ? "disabled" : ""}>楠岃瘉</button>
        <button class="ghost-link" type="button" data-config-skill="${escapeHtml(item.id)}" ${busy ? "disabled" : ""}>鎺堟潈</button>
        <button class="ghost-link" type="button" data-skill-toggle="${escapeHtml(item.id)}" data-enabled="${enabled ? "false" : "true"}" ${busy ? "disabled" : ""}>${enabled ? "鍋滅敤" : "鍚敤"}</button>
      </div>
    </article>
  `;
}

function renderWatchDashboard(watch) {
  const run = getLatestWatchRun(watch.id);
  const runs = getWatchRuns(watch.id);
  const report = run?.report || null;
  const items = report?.items || [];
  const high = items.filter((item) => item.severity === "high").length;
  const medium = items.filter((item) => item.severity === "medium").length;
  const normal = Math.max(0, items.length - high - medium);
  const scanned = run?.scannedCount || 0;
  const output = run?.outputCount || items.length;
  const highPct = output ? Math.round((high / output) * 100) : 0;
  const mediumPct = output ? Math.round((medium / output) * 100) : 0;
  const nextRunAt = getNextWatchRunAt(watch);
  const latestFailure = getWatchLatestFailure(run);
  return `
    <div class="watch-visual-board">
      <div class="watch-hero-card">
        <div>
          <span class="badge ${watch.status === "paused" ? "warn" : "ok"}">${escapeHtml(watch.status || "active")}</span>
          <span class="badge muted">${escapeHtml(watch.sourceType || "configured")}</span>
          <h3>${escapeHtml(watch.title || "Watch Mission")}</h3>
          <p>${escapeHtml(watch.goal || watch.watchRule || "")}</p>
        </div>
        <div class="watch-hero-actions">
          <button class="btn primary" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy || watch.status === "paused" ? "disabled" : ""}>绔嬪嵆鎵弿</button>
          <button class="btn" type="button" data-watch-status="${escapeHtml(watch.id)}" data-status="${watch.status === "paused" ? "active" : "paused"}" ${busy ? "disabled" : ""}>${watch.status === "paused" ? "鍚敤" : "鏆傚仠"}</button>
        </div>
      </div>
      <div class="watch-kpi-grid">
        <div><strong>${escapeHtml(formatWatchCadenceText(watch.cadence))}</strong><span>鎵弿鑺傚</span></div>
        <div><strong>${escapeHtml(nextRunAt ? formatTime(nextRunAt) : "宸叉殏鍋?")}</strong><span>涓嬩竴娆℃壂鎻?/span></div>
        <div><strong>${escapeHtml(run?.startedAt ? formatTime(run.startedAt) : "鏈壂鎻?")}</strong><span>鏈€杩戜竴娆℃壂鎻?/span></div>
        <div><strong>${escapeHtml(getWatchDeliveryLabel(run))}</strong><span>鎺ㄩ€佺姸鎬?/span></div>
        <div><strong>${escapeHtml(output)}</strong><span>鏈杈撳嚭</span></div>
        <div><strong>${escapeHtml(scanned)}</strong><span>鎵弿淇″彿</span></div>
        <div><strong>${escapeHtml(watch.outputLimit || 5)}</strong><span>鏈€澶氬睍绀?/span></div>
      </div>
      ${latestFailure ? `<div class="watch-failure-strip"><strong>澶辫触鍘熷洜</strong><span>${escapeHtml(latestFailure)}</span></div>` : ""}
      <div class="watch-chart-row">
        <div class="watch-pie" style="--high:${highPct}%; --medium:${mediumPct}%;">
          <strong>${escapeHtml(output)}</strong>
          <span>signals</span>
        </div>
        <div class="watch-bars">
          ${renderWatchBar("楂橀闄?", high, output, "danger")}
          ${renderWatchBar("涓闄?", medium, output, "warn")}
          ${renderWatchBar("鏅€?", normal, output, "ok")}
        </div>
      </div>
      ${report ? renderWatchReport(report, run) : '<div class="watch-report empty-report">杩樻病鏈夋姤鍛娿€傜偣鍑烩€滅珛鍗虫壂鎻忊€濆悗锛孋raft 浼氱敓鎴愪竴灞忔竻鍗曘€?/div>'}
      ${renderWatchRunHistory(watch, runs)}
    </div>
  `;
}

function renderWatchBar(label, value, total, tone) {
  const percent = total ? Math.round((value / total) * 100) : 0;
  return `
    <div class="watch-bar ${tone}">
      <div><strong>${escapeHtml(label)}</strong><span>${escapeHtml(value)} 椤?/span></div>
      <i style="--value:${percent}%"></i>
    </div>
  `;
}

function renderWatchMissionCard(watch, selected = false) {
  const run = getLatestWatchRun(watch.id);
  const report = run?.report;
  const isPaused = watch.status === "paused";
  const nextRunAt = getNextWatchRunAt(watch);
  return `
    <article class="watch-card ${isPaused ? "paused" : ""} ${selected ? "selected" : ""}">
      <div class="watch-card-head">
        <div>
          <span class="badge ${isPaused ? "warn" : "ok"}">${escapeHtml(watch.status || "active")}</span>
          <span class="badge muted">${escapeHtml(watch.sourceType || "manual")}</span>
          <h4>${escapeHtml(watch.title || "Untitled watch mission")}</h4>
        </div>
        <div class="watch-actions">
          <button class="btn small" type="button" data-select-watch="${escapeHtml(watch.id)}">鏌ョ湅</button>
          <button class="btn small primary" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy || isPaused ? "disabled" : ""}>绔嬪嵆鎵弿</button>
          <button class="btn small" type="button" data-watch-status="${escapeHtml(watch.id)}" data-status="${isPaused ? "active" : "paused"}" ${busy ? "disabled" : ""}>${isPaused ? "鍚敤" : "鏆傚仠"}</button>
        </div>
      </div>
      <p>${escapeHtml(watch.goal || watch.watchRule || "No goal yet.")}</p>
      <div class="watch-meta-grid">
        <span>鑺傚锛?{escapeHtml(formatWatchCadenceText(watch.cadence))}</span>
        <span>杈撳嚭锛氭渶澶?"${escapeHtml(watch.outputLimit || 5)} 鏉?/span>
        <span>涓嬫锛?{escapeHtml(nextRunAt ? formatTime(nextRunAt) : "宸叉殏鍋?")}</span>
        <span>閫佽揪锛?{escapeHtml(getWatchDeliveryLabel(run))}</span>
        <span>涓婃锛?{escapeHtml(watch.lastRunAt ? formatTime(watch.lastRunAt) : "鏈壂鎻?")}</span>
      </div>
      <small class="row-meta">${report ? `${escapeHtml(run.outputCount || 0)} items / ${escapeHtml(run.scannedCount || 0)} scanned` : "鏆傛棤鎶ュ憡"}</small>
    </article>
  `;
}

function renderWatchReport(report, run) {
  const items = report.items || [];
  const delivery = run?.report?.delivery || {};
  return `
    <div class="watch-report">
      <div class="watch-report-head">
        <strong>${escapeHtml(report.title || "Watch report")}</strong>
        <span class="badge ${run.status === "completed" ? "ok" : "warn"}">${escapeHtml(run.status || "queued")}</span>
      </div>
      <p>${escapeHtml(report.summary || "")}</p>
      <div class="watch-delivery-strip ${getWatchDeliveryClass(run)}">
        <span>鎵弿鏃堕棿锛?{escapeHtml(run?.startedAt ? formatTime(run.startedAt) : "-")}</span>
        <span>璇佹嵁鏉ユ簮锛?{escapeHtml(report.sourceType || run?.sourceType || "configured data source")}</span>
        <span>鎺ㄩ€佺姸鎬侊細${escapeHtml(getWatchDeliveryLabel(run))}</span>
        ${delivery.recipient ? `<span>鎺ユ敹浜猴細${escapeHtml(delivery.recipient)}</span>` : ""}
      </div>
      <div class="watch-report-items">
        ${items.length ? items.map(renderWatchReportItem).join("") : '<div class="empty compact-empty">杩欐娌℃湁鍛戒腑闇€瑕佽€佹澘鐪嬬殑淇″彿銆?/div>'}
      </div>
      <div class="watch-next-actions">
        ${(report.nextActions || []).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
      </div>
    </div>
  `;
}

function renderWatchReportItem(item) {
  return `
    <div class="watch-report-item">
      <span class="badge ${item.severity === "high" ? "danger" : item.severity === "medium" ? "warn" : "muted"}">${escapeHtml(item.severity || "normal")}</span>
      <div>
        <strong>${escapeHtml(item.rank || "")}. ${escapeHtml(item.title || "Signal")}</strong>
        <p>${escapeHtml(item.reason || "")}</p>
        <small>璇佹嵁锛?{escapeHtml(item.evidence || item.sourceId || "鏈彁渚?")}</small>
        <small>寤鸿鍔ㄤ綔锛?{escapeHtml(item.suggestedAction || item.action || "璇疯礋璐ｄ汉纭骞惰窡杩涖€?")}</small>
      </div>
    </div>
  `;
}

function renderWatchRunCompact(run) {
  const report = run.report || {};
  return `
    <div class="tool-run-card">
      <div class="tool-run-head">
        <strong>${escapeHtml(report.title || run.watchMissionId || "watch_run")}</strong>
        <span class="badge ${run.status === "completed" ? "ok" : run.status === "failed" ? "danger" : "warn"}">${escapeHtml(run.status)}</span>
      </div>
      <span class="row-meta">${formatTime(run.startedAt)} 路 ${escapeHtml(run.outputCount || 0)} items / ${escapeHtml(run.scannedCount || 0)} scanned 路 ${escapeHtml(getWatchDeliveryLabel(run))}</span>
      ${run.error ? `<p>${escapeHtml(run.error)}</p>` : ""}
    </div>
  `;
}

function renderWatchRunHistory(watch, runs = []) {
  return `
    <div class="watch-run-history">
      <div class="watch-report-head">
        <strong>鎶ュ憡鍘嗗彶</strong>
        <span class="badge">${escapeHtml(runs.length)} runs</span>
      </div>
      <div class="watch-run-history-list" data-scroll-key="watch:run-history:${escapeHtml(watch.id)}">
        ${runs.slice(0, 10).map((run) => `
          <div class="watch-run-row">
            <span class="badge ${run.status === "completed" ? "ok" : run.status === "failed" ? "danger" : "warn"}">${escapeHtml(run.status || "queued")}</span>
            <strong>${escapeHtml(formatTime(run.startedAt))}</strong>
            <span>${escapeHtml(run.outputCount || 0)} 鏉¤緭鍑?/ ${escapeHtml(run.scannedCount || 0)} 鏉℃壂鎻?/span>
            <span class="badge ${getWatchDeliveryClass(run)}">${escapeHtml(getWatchDeliveryLabel(run))}</span>
            ${getWatchLatestFailure(run) ? `<small>${escapeHtml(getWatchLatestFailure(run))}</small>` : ""}
          </div>
        `).join("") || '<div class="empty compact-empty">鏆傛棤鍘嗗彶鎶ュ憡銆?/div>'}
      </div>
    </div>
  `;
}

function getWatchReportText(watch) {
  const run = getLatestWatchRun(watch.id);
  const report = run?.report;
  if (!report) return `${watch.title}\nNo scan report yet.`;
  const lines = [
    report.title || watch.title,
    report.summary || "",
    `Scanned: ${run.scannedCount || 0}; output: ${run.outputCount || 0}.`,
    ...(report.items || []).map((item) => `${item.rank}. [${item.severity}] ${item.title} - ${item.reason}`),
    ...(report.nextActions || []).map((item) => `Next step: ${item}`),
  ];
  return lines.filter(Boolean).join("\n");
}

function getWatchReportHtml(watch) {
  const run = getLatestWatchRun(watch.id);
  const report = run?.report;
  const text = getWatchReportText(watch);
  const items = report?.items || [];
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(report?.title || watch.title || "Watch Report")}</title>
  <style>
    body { font-family: Arial, "Microsoft YaHei", sans-serif; margin: 32px; color: #111; }
    h1 { font-size: 28px; margin: 0 0 8px; }
    .meta, .item, pre { border: 2px solid #111; border-radius: 8px; padding: 12px; margin: 12px 0; }
    .meta { background: #fff7b7; }
    .item { break-inside: avoid; }
    .badge { display: inline-block; border: 2px solid #111; border-radius: 999px; padding: 3px 8px; font-weight: 700; }
    pre { white-space: pre-wrap; background: #f8f5e8; }
    @media print { body { margin: 16mm; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(report?.title || watch.title || "Watch Report")}</h1>
  <div class="meta">
    <div>鎵弿鑺傚锛?{escapeHtml(formatWatchCadenceText(watch.cadence))}</div>
    <div>鏈€杩戞壂鎻忥細${escapeHtml(run?.startedAt ? formatTime(run.startedAt) : "鏈壂鎻?")}</div>
    <div>鎺ㄩ€佺姸鎬侊細${escapeHtml(getWatchDeliveryLabel(run))}</div>
    <div>澶辫触鍘熷洜锛?{escapeHtml(getWatchLatestFailure(run) || "鏃?")}</div>
  </div>
  <p>${escapeHtml(report?.summary || "")}</p>
  ${items.map((item) => `
    <section class="item">
      <span class="badge">${escapeHtml(item.severity || "normal")}</span>
      <h2>${escapeHtml(item.rank || "")}. ${escapeHtml(item.title || "Signal")}</h2>
      <p>瑙﹀彂鍘熷洜锛?{escapeHtml(item.reason || "")}</p>
      <p>璇佹嵁鏉ユ簮锛?{escapeHtml(item.evidence || item.sourceId || "鏈彁渚?")}</p>
      <p>寤鸿鍔ㄤ綔锛?{escapeHtml(item.suggestedAction || item.action || "璇疯礋璐ｄ汉纭骞惰窡杩涖€?")}</p>
    </section>
  `).join("")}
  <pre>${escapeHtml(text)}</pre>
</body>
</html>`;
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const chars = Array.from(String(text || ""));
  let line = "";
  let lines = 0;
  for (const char of chars) {
    const testLine = line + char;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      lines += 1;
      line = char;
      if (lines >= maxLines) return y;
    } else {
      line = testLine;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

function downloadWatchReportImage(watch) {
  const run = getLatestWatchRun(watch.id);
  const report = run?.report || {};
  const items = report.items || [];
  const width = 1200;
  const height = Math.max(720, 260 + Math.min(items.length, 5) * 110);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff8df";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#111";
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, width - 48, height - 48);
  ctx.fillStyle = "#ffec66";
  ctx.fillRect(54, 54, 360, 46);
  ctx.fillStyle = "#111";
  ctx.font = "900 34px Microsoft YaHei, Arial";
  ctx.fillText(report.title || watch.title || "Watch Report", 64, 90);
  ctx.font = "800 20px Microsoft YaHei, Arial";
  let y = wrapCanvasText(ctx, report.summary || watch.goal || "", 64, 136, width - 128, 30, 3);
  y += 14;
  ctx.font = "800 18px Microsoft YaHei, Arial";
  ctx.fillText(`鏈€杩戞壂鎻忥細${run?.startedAt ? formatTime(run.startedAt) : "鏈壂鎻?"}    鎺ㄩ€佺姸鎬侊細${getWatchDeliveryLabel(run)}`, 64, y);
  y += 42;
  const visibleItems = items.slice(0, 5);
  visibleItems.forEach((item, index) => {
    ctx.fillStyle = index % 2 ? "#dff6ff" : "#c8ffe8";
    ctx.fillRect(64, y, width - 128, 86);
    ctx.strokeRect(64, y, width - 128, 86);
    ctx.fillStyle = "#111";
    ctx.font = "900 22px Microsoft YaHei, Arial";
    ctx.fillText(`${item.rank || index + 1}. [${item.severity || "normal"}] ${item.title || "Signal"}`, 84, y + 30);
    ctx.font = "800 17px Microsoft YaHei, Arial";
    wrapCanvasText(ctx, `鍘熷洜锛?{item.reason || ""}  璇佹嵁锛?{item.evidence || item.sourceId || ""}  寤鸿锛?{item.suggestedAction || item.action || "璇疯礋璐ｄ汉纭骞惰窡杩涖€?"}`, 84, y + 58, width - 168, 22, 2);
    y += 104;
  });
  if (!visibleItems.length) {
    ctx.font = "900 26px Microsoft YaHei, Arial";
    ctx.fillText("杩欐娌℃湁鍛戒腑闇€瑕佽€佹澘澶勭悊鐨勯闄╀俊鍙枫€?", 64, y + 40);
  }
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${watch.id}-watch-report.png`;
  a.click();
}

function renderProfileCenter() {
  return `
    <section class="enterprise-page profile-center-page">
      ${renderAccountCenterOverview()}
    </section>
  `;
}

function formatQuotaResetLabel(value) {
  if (!value) return "本周期结束后自动重置";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "本周期结束后自动重置";
  return `${date.getMonth() + 1}月${date.getDate()}日重置`;
}

function renderAccountCenterOverview() {
  const profile = getProfile();
  const accountView = getAccountControlView();
  const account = accountView.account || {};
  const runtime = state?.hybridRuntime || {};
  const planId = getCurrentPlanId();
  const monthlyTokens = Math.max(0, Number(accountView.monthlyTokens || 0));
  const remainingTokens = Math.max(0, Math.min(monthlyTokens || Number.MAX_SAFE_INTEGER, Number(accountView.remainingTokens || 0)));
  const usedTokens = Math.max(0, Number(accountView.usedTokens || (monthlyTokens - remainingTokens)));
  const remainingPercent = monthlyTokens > 0
    ? Math.max(0, Math.min(100, Math.round((remainingTokens / monthlyTokens) * 100)))
    : 0;
  const displayName = account.displayName || account.name || profile.ownerName || "Lamboo 用户";
  const email = account.email || account.emailMasked || profile.contactEmail || profile.email?.username || "未绑定邮箱";
  const workspaceName = account.workspaceName || profile.companyName || `${displayName}的工作空间`;
  const deviceCount = Number(accountView.device.boundCount ?? state.controlPlane?.devices?.length ?? 0);
  const deviceLimit = Number(accountView.device.limit || 1);
  const deliverableCount = (state.missions || []).reduce((sum, mission) => sum + (mission.delivery?.files?.length || mission.artifacts?.length || 0), 0);
  const localItems = [
    { label: "上传文件", value: runtime.localData?.uploads ?? state.uploads?.length ?? 0 },
    { label: "交付产物", value: runtime.localData?.outputs ?? deliverableCount },
    { label: "知识库", value: state.knowledge?.length ?? 0 },
    { label: "文档源", value: state.documentSources?.length ?? 0 },
  ];
  const provider = runtime.cloudControlPlane?.modelGateway?.provider || runtime.modelGateway?.provider || "DeepSeek";
  const statusLabel = accountView.isLoggedIn ? "已登录" : "未登录";
  const initials = String(displayName || email || "L").trim().slice(0, 1).toUpperCase();
  return `
    <header class="profile-account-header">
      <div class="profile-account-identity">
        <div class="profile-account-avatar" aria-hidden="true">${escapeHtml(initials)}</div>
        <div>
          <span class="profile-eyebrow">个人账户</span>
          <h1>${escapeHtml(displayName)}</h1>
          <p>${escapeHtml(email)} · ${escapeHtml(workspaceName)}</p>
        </div>
      </div>
      <div class="profile-account-actions">
        <span class="profile-status-chip ${accountView.isLoggedIn ? "active" : "guest"}">${escapeHtml(statusLabel)}</span>
        <button class="btn" type="button" data-open-profile-section="identity">编辑资料</button>
        <button class="btn primary" type="button" data-open-pricing>查看套餐</button>
      </div>
    </header>

    <section class="profile-usage-section" aria-labelledby="monthly-token-heading">
      <div class="profile-section-heading">
        <div>
          <span class="profile-eyebrow">${escapeHtml(accountView.planLabel || planId)} 套餐</span>
          <h2 id="monthly-token-heading">本月 Token 用量</h2>
        </div>
        <span class="profile-cycle-label">${escapeHtml(formatQuotaResetLabel(accountView.resetAt))}</span>
      </div>
      <div class="profile-usage-content">
        <div class="profile-remaining-figure">
          <strong>${escapeHtml(String(remainingPercent))}%</strong>
          <span>本月剩余</span>
        </div>
        <div class="profile-usage-meter">
          <div class="profile-token-numbers">
            <span>已使用 <b>${escapeHtml(usedTokens.toLocaleString("zh-CN"))}</b></span>
            <span>套餐上限 <b>${escapeHtml(monthlyTokens.toLocaleString("zh-CN"))}</b> Token</span>
          </div>
          <div class="profile-quota-track" role="progressbar" aria-label="本月 Token 剩余额度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${escapeHtml(String(remainingPercent))}">
            <span style="width:${escapeHtml(String(remainingPercent))}%"></span>
          </div>
          <p>本月还可使用 ${escapeHtml(remainingTokens.toLocaleString("zh-CN"))} Token。额度会在当前套餐周期结束时自动刷新。</p>
        </div>
      </div>
    </section>

    <div class="profile-information-grid">
      <section class="profile-information-section">
        <div class="profile-section-heading compact">
          <div>
            <span class="profile-eyebrow">账户与设备</span>
            <h2>登录和授权</h2>
          </div>
        </div>
        <dl class="profile-detail-list">
          <div><dt>当前套餐</dt><dd>${escapeHtml(accountView.planLabel || planId)}</dd></div>
          <div><dt>订阅状态</dt><dd>${escapeHtml(accountView.subscription.status || "active")}</dd></div>
          <div><dt>绑定设备</dt><dd>${escapeHtml(String(deviceCount))} / ${escapeHtml(String(deviceLimit))} 台</dd></div>
          <div><dt>当前设备</dt><dd>${escapeHtml(accountView.isDeviceBound ? "已授权" : "待绑定")}</dd></div>
        </dl>
        <div class="profile-section-actions">
          <button class="btn" type="button" data-account-action="bind-device">${accountView.isDeviceBound ? "刷新设备授权" : "绑定当前设备"}</button>
          ${accountView.isLoggedIn ? `<button class="btn" type="button" data-account-logout>退出登录</button>` : `<button class="btn primary" type="button" data-account-action="login">登录账户</button>`}
        </div>
      </section>

      <section class="profile-information-section">
        <div class="profile-section-heading compact">
          <div>
            <span class="profile-eyebrow">本地数据</span>
            <h2>仅保留在当前设备</h2>
          </div>
        </div>
        <div class="profile-local-metrics">
          ${localItems.map((item) => `
            <div><strong>${escapeHtml(String(item.value))}</strong><span>${escapeHtml(item.label)}</span></div>
          `).join("")}
        </div>
        <p class="profile-section-note">原始文件、交付产物和知识数据默认保留在本机 Runtime，不会作为账户资料永久上传。</p>
      </section>
    </div>

    <section class="profile-information-section profile-runtime-section">
      <div class="profile-section-heading compact">
        <div>
          <span class="profile-eyebrow">运行与隐私</span>
          <h2>当前工作环境</h2>
        </div>
      </div>
      <dl class="profile-runtime-list">
        <div><dt>模型服务</dt><dd>${escapeHtml(provider)}</dd></div>
        <div><dt>运行模式</dt><dd>${escapeHtml(runtime.enterpriseSecurity?.modeLabel || "普通模式")}</dd></div>
        <div><dt>本地 Runtime</dt><dd>${escapeHtml(runtime.localRuntime?.status === "ready" ? "已就绪" : "待检查")}</dd></div>
        <div><dt>云端网关</dt><dd>${escapeHtml(runtime.cloudControlPlane?.status === "ready" ? "已连接" : "待检查")}</dd></div>
      </dl>
      <div class="profile-section-actions">
        <button class="btn primary" type="button" data-tab-jump="settings">进入设置</button>
        <button class="btn" type="button" data-tab-jump="integrations">管理集成</button>
      </div>
    </section>
  `;
}

function renderPersonalProfileOverview() {
  const profile = getProfile();
  const account = state.controlPlane?.account || {};
  const subscription = state.controlPlane?.subscription || {};
  const planId = getCurrentPlanId();
  const runtime = state?.hybridRuntime || {};
  const deliverableCount = (state.missions || []).reduce((sum, mission) => sum + (mission.delivery?.files?.length || mission.artifacts?.length || 0), 0);
  const localItems = [
    { label: "上传文件", value: runtime.localData?.uploads ?? state.uploads?.length ?? 0 },
    { label: "交付产物", value: runtime.localData?.outputs ?? deliverableCount },
    { label: "知识库", value: state.knowledge?.length ?? 0 },
    { label: "文档源", value: state.documentSources?.length ?? 0 },
  ];
  return `
    <section class="personal-profile-grid">
      <article class="enterprise-card personal-profile-card">
        <div class="subcard-head">
          <div>
            <h3>账户资料</h3>
            <p>这里保留用户身份、套餐和设备状态。外部能力连接请到集成中心完成。</p>
          </div>
          ${renderEnterpriseStatus(account.status || "active", account.status === "banned" ? "已封禁" : "正常")}
        </div>
        <div class="personal-profile-main">
          <div class="account-avatar">${escapeHtml((profile.companyName || profile.ownerName || "L").slice(0, 1).toUpperCase())}</div>
          <div>
            <strong>${escapeHtml(profile.ownerName || account.name || "Lamboo User")}</strong>
            <span>${escapeHtml(profile.contactEmail || account.email || profile.email?.username || "未绑定邮箱")}</span>
            <small>${escapeHtml(profile.companyName || "个人工作空间")}</small>
          </div>
        </div>
        <div class="profile-summary-grid">
          <span><b>${escapeHtml(planId)}</b><small>当前套餐</small></span>
          <span><b>${escapeHtml(subscription.status || "local")}</b><small>订阅状态</small></span>
          <span><b>${escapeHtml(state.controlPlane?.devices?.length || 1)}</b><small>绑定设备</small></span>
        </div>
        <div class="profile-action-row">
          <button class="btn small" type="button" data-open-profile-section="identity">编辑个人资料</button>
          <button class="btn small" type="button" data-open-profile-section="documents">签名与水印</button>
        </div>
      </article>

      <article class="enterprise-card personal-profile-card">
        <div class="subcard-head">
          <div>
            <h3>本地数据</h3>
            <p>文件、产物和知识库默认留在本机 Runtime。</p>
          </div>
          ${renderEnterpriseStatus("ready", "本地就绪")}
        </div>
        <div class="profile-summary-grid local-data-grid">
          ${localItems.map((item) => `
            <span><b>${escapeHtml(item.value)}</b><small>${escapeHtml(item.label)}</small></span>
          `).join("")}
        </div>
      </article>

      <article class="enterprise-card personal-profile-card">
        <div class="subcard-head">
          <div>
            <h3>应用设置</h3>
            <p>偏好、模型、安全模式和企业增强能力放在设置页维护。</p>
          </div>
        </div>
        <div class="profile-action-row">
          <button class="btn primary" type="button" data-tab-jump="settings">进入设置</button>
          <button class="btn" type="button" data-tab-jump="integrations">进入集成中心</button>
        </div>
      </article>
    </section>
  `;
}

function renderSettings() {
  const sections = getSettingsSections();
  const current = sections.find((item) => item.id === settingsSection) || sections[0];
  const isModelSection = current.id === "models";
  return `
    <section class="enterprise-page settings-page">
      <div class="settings-shell">
        <aside class="settings-nav-panel">
          <button class="settings-back-button" type="button" data-tab-jump="ceo">← 返回工作台</button>
          <div class="settings-search-box">搜索设置...</div>
          <div class="settings-nav-group">
            <span>个人</span>
            ${sections.slice(0, 4).map(renderSettingsNavItem).join("")}
          </div>
          <div class="settings-nav-group">
            <span>能力与安全</span>
            ${sections.slice(4, 8).map(renderSettingsNavItem).join("")}
          </div>
        </aside>
        <main class="settings-detail-panel">
          <div class="settings-detail-head">
            <div>
              <span class="settings-kicker">${escapeHtml(current.kicker)}</span>
              <h1>${escapeHtml(current.title)}</h1>
              <p>${escapeHtml(current.description)}</p>
            </div>
            ${renderEnterpriseStatus(isModelSection ? (state.hybridRuntime?.enterpriseSecurity?.status || "needs_config") : "ready", isModelSection ? "模型路由" : "可保存")}
          </div>
          ${isModelSection ? renderEnterpriseSecuritySettings() : `
            <form class="settings-detail-form" id="settingsProfileForm">
              ${renderSettingsSectionContent(current.id)}
              <div class="settings-save-bar">
                <span>${escapeHtml(settingsSaveNotice || "修改会保存到当前账号，并立即应用到全部页面。")}</span>
                <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>保存设置</button>
              </div>
            </form>
          `}
        </main>
      </div>
    </section>
  `;
}

function getSettingsSections() {
  return [
    { id: "general", title: "常规", kicker: "General", description: "工作模式、默认行为和输入习惯。" },
    { id: "industry", title: "行业系统", kicker: "Industry", description: "当前开通的行业系统，由购买、套餐权益或交付配置绑定。" },
    { id: "profile", title: "个人资料", kicker: "Profile", description: "身份、公司和默认联系信息。" },
    { id: "appearance", title: "外观", kicker: "Appearance", description: "主题、界面密度、字体和动效偏好。" },
    { id: "shortcuts", title: "快捷键", kicker: "Shortcuts", description: "发送、上传和常用操作的键盘习惯。" },
    { id: "permissions", title: "权限", kicker: "Permissions", description: "新能力启用、外发、签名和高风险动作确认。" },
    { id: "models", title: "模型配置", kicker: "Models", description: "云端额度、BYOK 和企业私有模型网关。" },
    { id: "documents", title: "文档与交付", kicker: "Documents", description: "电子签名、水印、外发和交付确认策略。" },
    { id: "notifications", title: "通知与报告", kicker: "Notifications", description: "邮件扫描、报告推送和企业群通知。" },
  ];
}

function renderSettingsNavItem(item) {
  return `
    <button class="settings-nav-item ${settingsSection === item.id ? "active" : ""}" type="button" data-settings-section="${escapeHtml(item.id)}">
      <span>${settingsIcon(item.id)}</span>
      <strong>${escapeHtml(item.title)}</strong>
      <small>${escapeHtml(item.kicker)}</small>
    </button>
  `;
}

function settingsIcon(id) {
  const icons = {
    general: "⚙",
    industry: "▦",
    profile: "◎",
    appearance: "☼",
    shortcuts: "⌘",
    permissions: "◈",
    models: "◇",
    documents: "▣",
    notifications: "◌",
  };
  return icons[id] || "•";
}

function getProfilePreferences() {
  const preferences = getProfile()?.preferences || {};
  return {
    workMode: preferences.workMode || "technical",
    detailLevel: preferences.detailLevel || "balanced",
    defaultEditor: preferences.defaultEditor || "VS Code",
    runtimeEnvironment: preferences.runtimeEnvironment || "windows_native",
    startPage: preferences.startPage || "ceo",
    theme: preferences.theme || "light",
    accentColor: preferences.accentColor || "#2563eb",
    uiDensity: preferences.uiDensity || "compact",
    motionLevel: preferences.motionLevel || "smooth",
    uiFont: normalizeUiFontPreference(preferences.uiFont),
    codeFont: normalizeCodeFontPreference(preferences.codeFont),
    enterToSend: preferences.enterToSend !== false,
    showCeoPet: preferences.showCeoPet !== false,
    autoOpenDeliverablePreview: Boolean(preferences.autoOpenDeliverablePreview),
  };
}

const uiFontChoices = [
  ["system", "系统默认", "跟随 Windows / macOS 的默认界面字体"],
  ["microsoft-yahei", "微软雅黑", "中文 Windows 上清晰稳定"],
  ["harmonyos-sans", "HarmonyOS Sans", "现代、紧凑的中文界面字体"],
  ["noto-sans-sc", "思源黑体", "适合中英文混排和长文本"],
  ["inter", "Inter", "偏英文和数字的现代界面字体"],
];

const codeFontChoices = [
  ["jetbrains-mono", "JetBrains Mono", "代码、JSON 和日志辨识度高"],
  ["cascadia-code", "Cascadia Code", "Windows Terminal 常用字体"],
  ["consolas", "Consolas", "Windows 内置等宽字体"],
  ["source-code-pro", "Source Code Pro", "Adobe 开源等宽字体"],
  ["system-mono", "系统等宽字体", "使用当前系统可用的等宽字体"],
];

function normalizeUiFontPreference(value = "") {
  const normalized = String(value || "").trim().toLowerCase();
  if (["system", "microsoft-yahei", "harmonyos-sans", "noto-sans-sc", "inter"].includes(normalized)) return normalized;
  if (/harmony|geist/.test(normalized)) return "harmonyos-sans";
  if (/yahei|微软雅黑/.test(normalized)) return "microsoft-yahei";
  if (/noto|source han|思源/.test(normalized)) return "noto-sans-sc";
  if (/inter/.test(normalized)) return "inter";
  return "system";
}

function normalizeCodeFontPreference(value = "") {
  const normalized = String(value || "").trim().toLowerCase();
  if (["jetbrains-mono", "cascadia-code", "consolas", "source-code-pro", "system-mono"].includes(normalized)) return normalized;
  if (/jetbrains/.test(normalized)) return "jetbrains-mono";
  if (/cascadia/.test(normalized)) return "cascadia-code";
  if (/consolas/.test(normalized)) return "consolas";
  if (/source code/.test(normalized)) return "source-code-pro";
  return "system-mono";
}

function resolveUiFontStack(value = "system") {
  return {
    system: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif',
    "microsoft-yahei": '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
    "harmonyos-sans": '"HarmonyOS Sans SC", "HarmonyOS Sans", "Microsoft YaHei", system-ui, sans-serif',
    "noto-sans-sc": '"Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", system-ui, sans-serif',
    inter: 'Inter, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
  }[normalizeUiFontPreference(value)];
}

function resolveCodeFontStack(value = "jetbrains-mono") {
  return {
    "jetbrains-mono": '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
    "cascadia-code": '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
    consolas: 'Consolas, "Cascadia Mono", monospace',
    "source-code-pro": '"Source Code Pro", "Cascadia Code", Consolas, monospace',
    "system-mono": 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace',
  }[normalizeCodeFontPreference(value)];
}

function normalizeAccentColor(value = "") {
  const normalized = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(normalized) ? normalized : "#2563eb";
}

function effectiveTheme(preference = "light") {
  if (preference !== "system") return preference === "dark" ? "dark" : "light";
  return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
}

function applyProfilePreferences() {
  if (!state) return;
  applyPreferenceValues(getProfilePreferences());
}

function applyPreferenceValues(preferences = {}) {
  const root = document.documentElement;
  const theme = effectiveTheme(preferences.theme);
  root.dataset.theme = theme;
  root.dataset.themePreference = preferences.theme;
  root.dataset.uiDensity = preferences.uiDensity;
  root.dataset.motion = preferences.motionLevel;
  root.style.setProperty("--app-ui-font", resolveUiFontStack(preferences.uiFont));
  root.style.setProperty("--app-code-font", resolveCodeFontStack(preferences.codeFont));
  root.style.setProperty("--user-accent", normalizeAccentColor(preferences.accentColor));
  root.style.colorScheme = theme;
}

function previewPreferencesFromForm(form) {
  const current = getProfilePreferences();
  const read = (name, fallback) => {
    const field = form.querySelector(`[name="${name}"]`);
    if (field instanceof HTMLInputElement && field.type === "radio") {
      return form.querySelector(`[name="${name}"]:checked`)?.value || fallback;
    }
    return field?.value || fallback;
  };
  applyPreferenceValues({
    ...current,
    theme: read("preferences.theme", current.theme),
    accentColor: read("preferences.accentColor", current.accentColor),
    uiDensity: read("preferences.uiDensity", current.uiDensity),
    motionLevel: read("preferences.motionLevel", current.motionLevel),
    uiFont: read("preferences.uiFont", current.uiFont),
    codeFont: read("preferences.codeFont", current.codeFont),
  });
}

function applyStartupPreferenceOnce() {
  if (startupPreferenceApplied || !state) return;
  startupPreferenceApplied = true;
  const startPage = getProfilePreferences().startPage;
  if (appTabs.some((tab) => tab.id === startPage)) activeTab = startPage;
}

function renderIndustryPackChoice(profile = {}) {
  const packs = getIndustryPacksForUi();
  const selectedId = profile.industryPackId || getSelectedIndustryPack()?.id || "commerce";
  if (!packs.length) {
    return settingsRow("当前开通行业系统", "后端暂未返回行业蓝图。", `<input class="field" name="industryPackId" value="${escapeHtml(selectedId)}" readonly />`);
  }
  return `
    <div class="settings-row stacked">
      <div>
        <strong>当前开通行业系统</strong>
        <small>由购买、套餐权益或交付配置绑定。客户侧只查看当前版本，不在产品内自行切换行业系统。</small>
      </div>
      <input type="hidden" name="industryPackId" value="${escapeHtml(selectedId)}" />
      <div class="settings-choice-grid industry-pack-grid industry-pack-grid-readonly">
        ${packs.map((pack) => {
          const active = selectedId === pack.id;
          const modules = getIndustryPackModules(pack).slice(0, 4).map(industryLabelFromId);
          const connectors = getIndustryPackConnectors(pack);
          const kpis = getIndustryPackKpis(pack);
          const deliverables = getIndustryPackDeliverables(pack);
          return `
            <article class="settings-choice industry-pack-choice ${active ? "selected" : "locked"}">
              <span class="industry-pack-lock">${active ? "当前开通" : "未开通"}</span>
              <span>
                <b>${escapeHtml(getIndustryPackDisplayName(pack))}</b>
                ${getIndustryPackChineseName(pack) ? `<small class="industry-pack-name">${escapeHtml(getIndustryPackChineseName(pack))}</small>` : ""}
                <small>${escapeHtml(getIndustryPackPositioning(pack))}</small>
                ${getIndustryPackBuyer(pack) ? `<small>面向：${escapeHtml(getIndustryPackBuyer(pack))}</small>` : ""}
                <span class="industry-pack-tags">
                  ${modules.map((item) => `<i>${escapeHtml(item)}</i>`).join("")}
                </span>
                <small class="industry-pack-foot">${connectors.length} 个连接器 · ${kpis.length} 个指标 · ${deliverables.length} 类交付</small>
              </span>
              <em></em>
            </article>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderSettingsSectionContent(section) {
  const profile = getProfile();
  const preferences = getProfilePreferences();
  const approvalPolicy = profile.approvalPolicy || {};
  const email = profile.email || {};
  const notifications = profile.notifications || {};
  const signature = profile.signature || {};
  const watermark = profile.watermark || {};
  const scanInterval = getScanIntervalParts(email.scanIntervalMinutes);
  if (section === "industry") {
    const selectedPack = getSelectedIndustryPack();
    const selectedDeliverables = getIndustryPackDeliverables(selectedPack);
    const selectedModules = getIndustryPackModules(selectedPack).slice(0, 8).map(industryLabelFromId);
    return `
      <div class="settings-section-block">
        <h2>行业系统</h2>
        <p class="settings-block-desc">同一个 Lamboo 内核，可以包装成不同客户真正愿意购买的行业系统。当前版本来自购买和交付配置；这里不是给客户选行业，而是让 CEO Brain 读取已开通版本的上下文、默认模块、指标和交付边界。</p>
        ${renderIndustryPackChoice(profile)}
        ${selectedPack ? `
          <section class="industry-pack-runtime-summary">
            <div>
              <span class="badge ok">${escapeHtml(getIndustryPackDisplayName(selectedPack))}</span>
              <h3>${escapeHtml(getIndustryPackValuePromise(selectedPack) || getIndustryPackPositioning(selectedPack))}</h3>
            </div>
            <div class="industry-pack-runtime-grid">
              <article>
                <strong>默认模块</strong>
                <p>${selectedModules.map(escapeHtml).join(" / ")}</p>
              </article>
              <article>
                <strong>客户可见交付</strong>
                <p>${selectedDeliverables.map(industryLabelFromId).map(escapeHtml).join(" / ")}</p>
              </article>
            </div>
          </section>
        ` : ""}
        ${selectedPack ? settingsRow("CEO 行业上下文", "派发任务时会作为背景提供给 CEO。", `<textarea class="field" readonly rows="5">${escapeHtml(state?.industryCeoContext || selectedPack.ceoContext || "")}</textarea>`) : ""}
      </div>
    `;
  }
  if (section === "profile") {
    return `
      <div class="settings-section-block">
        <h2>账户信息</h2>
        ${settingsRow("负责人姓名", "用于默认签名、邮件发件人和交付文档抬头。", `<input class="field" name="ownerName" placeholder="负责人姓名" value="${escapeHtml(profile.ownerName || "")}" />`)}
        ${settingsRow("公司 / 工作空间", "显示在桌面端、官网下载页和交付说明中。", `<input class="field" name="companyName" placeholder="公司名称" value="${escapeHtml(profile.companyName || "")}" />`)}
        ${settingsRow("默认联系邮箱", "用于接收报告、测试邮件和交付回执。", `<input class="field" name="contactEmail" placeholder="name@company.com" value="${escapeHtml(profile.contactEmail || "")}" />`)}
      </div>
    `;
  }
  if (section === "appearance") {
    return `
      <div class="settings-section-block">
        <h2>显示与外观</h2>
        ${choiceRow("主题", "影响后台、桌面端和弹窗的默认配色。", "preferences.theme", preferences.theme, [
          ["system", "跟随系统", "自动切换浅色 / 深色"],
          ["light", "浅色", "干净明亮，适合日常办公"],
          ["dark", "深色", "低亮度环境使用"],
        ])}
        ${settingsRow("强调色", "用于按钮、状态和重点信息。", `
          <label class="settings-color-control">
            <input type="color" name="preferences.accentColor" value="${escapeHtml(normalizeAccentColor(preferences.accentColor))}" aria-label="选择强调色" />
            <span>${escapeHtml(normalizeAccentColor(preferences.accentColor))}</span>
          </label>
        `)}
        ${selectRow("界面密度", "笔记本屏幕建议使用紧凑模式。", "preferences.uiDensity", preferences.uiDensity, [
          ["comfortable", "舒适"],
          ["compact", "紧凑"],
          ["dense", "高密度"],
        ])}
        ${selectRow("动效级别", "影响抽屉、浮窗和 Agent 卡片动效。", "preferences.motionLevel", preferences.motionLevel, [
          ["reduced", "减少动效"],
          ["smooth", "平滑"],
          ["cinematic", "增强动效"],
        ])}
        ${fontSelectRow("UI 字体", "用于页面文本和表单。", "preferences.uiFont", preferences.uiFont, uiFontChoices, "界面字体预览：一句话，指挥你的 AI 员工", "ui")}
        ${fontSelectRow("代码字体", "用于日志、JSON、Markdown 代码块。", "preferences.codeFont", preferences.codeFont, codeFontChoices, "const result = await agent.run();", "code")}
      </div>
    `;
  }
  if (section === "shortcuts") {
    return `
      <div class="settings-section-block">
        <h2>快捷操作</h2>
        ${toggleRow("Enter 发送", "开启后 Enter 直接派发，Shift + Enter 换行。", "preferences.enterToSend", preferences.enterToSend)}
        ${toggleRow("显示 CEO 桌宠", "开启后 CEO 回复会以浮窗形式展示。", "preferences.showCeoPet", preferences.showCeoPet)}
        ${toggleRow("交付物自动预览", "任务完成后自动打开页面内预览弹窗。", "preferences.autoOpenDeliverablePreview", preferences.autoOpenDeliverablePreview)}
        ${selectRow("默认打开目标", "从文件或产物跳转时优先使用的工具。", "preferences.defaultEditor", preferences.defaultEditor, [
          ["VS Code", "VS Code"],
          ["系统默认", "系统默认"],
          ["文件夹", "文件夹"],
        ])}
      </div>
    `;
  }
  if (section === "permissions") {
    return `
      <div class="settings-section-block">
        <h2>能力启用策略</h2>
        ${renderRuntimeApprovalOptions(getSkillRuntimeApprovalMode())}
        <h2>敏感动作确认</h2>
        ${toggleRow("外发前确认", "向客户、员工或群机器人发送内容前需要确认。", "approvalPolicy.requireConfirmationForSending", approvalPolicy.requireConfirmationForSending !== false)}
        ${toggleRow("电子签名前确认", "使用你的电子签名处理文件前需要确认。", "approvalPolicy.requireConfirmationForSignature", approvalPolicy.requireConfirmationForSignature !== false)}
        ${toggleRow("低风险审批自动通过", "请假、常规证明等低风险文档可由系统自动通过。", "approvalPolicy.autoApproveLeave", approvalPolicy.autoApproveLeave)}
        ${toggleRow("文档生成后自动发送", "仅建议在稳定的客户流程中开启。", "approvalPolicy.autoSendGeneratedDocs", approvalPolicy.autoSendGeneratedDocs)}
      </div>
    `;
  }
  if (section === "documents") {
    return `
      <div class="settings-section-block">
        <h2>签名与水印</h2>
        ${toggleRow("启用电子签名", "允许 Code Agent 在文档末尾放置签名图片。", "signature.enabled", signature.enabled)}
        ${settingsRow("签名人姓名", "用于审批文件、证明和合同处理。", `<input class="field" name="signature.signerName" placeholder="签名人姓名" value="${escapeHtml(signature.signerName || "")}" />`)}
        ${settingsRow("签名图片路径", "本机图片路径，建议使用透明 PNG。", `<input class="field" name="signature.imagePath" placeholder="E:\\签名\\signature.png" value="${escapeHtml(signature.imagePath || "")}" />`)}
        ${toggleRow("启用默认水印", "生成 PDF、报告或图片时使用默认水印。", "watermark.enabled", watermark.enabled)}
        ${settingsRow("水印文字", "例如公司名称、部门或个人标识。", `<input class="field" name="watermark.text" placeholder="默认水印文字" value="${escapeHtml(watermark.text || "")}" />`)}
        ${settingsRow("水印透明度", "0 到 1 之间，建议 0.12 - 0.2。", `<input class="field" name="watermark.opacity" placeholder="0.16" value="${escapeHtml(watermark.opacity ?? 0.16)}" />`)}
      </div>
    `;
  }
  if (section === "notifications") {
    return `
      <div class="settings-section-block">
        <h2>邮箱扫描与发送</h2>
        ${toggleRow("启用邮箱能力", "允许 Craft Agent 发送交付文件和通知。", "email.enabled", email.enabled)}
        ${toggleRow("定期扫描邮箱", "用于收集客户反馈、Bug、审批请求和附件。", "email.scanEnabled", email.scanEnabled)}
        ${settingsRow("扫描频率", "支持按分钟或小时扫描。", `
          <div class="settings-inline-control">
            <input class="field" type="number" min="1" step="1" name="email.scanIntervalValue" value="${escapeHtml(scanInterval.value)}" />
            <select class="field" name="email.scanIntervalUnit">
              <option value="minutes" ${selectIf(scanInterval.unit, "minutes")}>分钟</option>
              <option value="hours" ${selectIf(scanInterval.unit, "hours")}>小时</option>
            </select>
          </div>
        `)}
        ${settingsRow("收信服务", "邮箱收信服务器和端口。", `
          <div class="settings-inline-control">
            <input class="field" name="email.imapHost" placeholder="imap.163.com" value="${escapeHtml(email.imapHost || "")}" />
            <input class="field" name="email.imapPort" placeholder="993" value="${escapeHtml(email.imapPort || "993")}" />
          </div>
        `)}
        ${settingsRow("发信服务", "邮箱发信服务器和端口。", `
          <div class="settings-inline-control">
            <input class="field" name="email.smtpHost" placeholder="smtp.163.com" value="${escapeHtml(email.smtpHost || "")}" />
            <input class="field" name="email.smtpPort" placeholder="465" value="${escapeHtml(email.smtpPort || "465")}" />
          </div>
        `)}
        ${settingsRow("邮箱账号", "用于发件和扫描。", `<input class="field" name="email.username" placeholder="name@company.com" value="${escapeHtml(email.username || "")}" />`)}
        ${settingsRow("授权码", "邮箱后台生成的应用专用密码。", `<input class="field" type="password" name="email.smtpPassword" placeholder="邮箱授权码 / 应用专用密码" value="${escapeHtml(email.smtpPassword || "")}" />`)}
        ${settingsRow("发件人名称", "收件人看到的名称。", `<input class="field" name="email.fromName" placeholder="Lamboo AI" value="${escapeHtml(email.fromName || "")}" />`)}
        <h2>企业通知</h2>
        ${toggleRow("启用报告推送", "Watch Mission 生成一屏清单后自动推送。", "notifications.enabled", notifications.enabled)}
        ${toggleRow("自动推送监控报告", "长期监控任务完成后推送到企业群。", "notifications.sendWatchReports", notifications.sendWatchReports !== false)}
        ${selectRow("通知渠道", "选择企业微信群、飞书、钉钉或通用 Webhook。", "notifications.provider", notifications.provider || "generic", [
          ["generic", "通用 Webhook"],
          ["wecom", "企业微信机器人"],
          ["feishu", "飞书机器人"],
          ["dingtalk", "钉钉机器人"],
        ])}
        ${settingsRow("Webhook 地址", "机器人或自建接收器地址。", `<input class="field" name="notifications.webhookUrl" placeholder="https://..." value="${escapeHtml(notifications.webhookUrl || "")}" />`)}
        ${settingsRow("默认接收人", "群名、邮箱或负责人备注。", `<input class="field" name="notifications.defaultRecipient" placeholder="运营群 / 负责人" value="${escapeHtml(notifications.defaultRecipient || "")}" />`)}
        ${settingsRow("签名密钥", "飞书 / 钉钉等渠道可选。", `<input class="field" type="password" name="notifications.secret" placeholder="签名密钥" value="${escapeHtml(notifications.secret || "")}" />`)}
      </div>
    `;
  }
  return `
    <div class="settings-section-block">
      <h2>常规</h2>
      ${choiceRow("工作模式", "决定 CEO 回复展示多少执行细节。", "preferences.workMode", preferences.workMode, [
        ["technical", "适用于搭建", "显示计划、Worker、校验和产物细节"],
        ["daily", "适用于日常", "少展示技术细节，强调结果和下一步"],
      ])}
      ${selectRow("细节级别", "影响蓝图、日志和验收信息的默认展开程度。", "preferences.detailLevel", preferences.detailLevel, [
        ["brief", "简洁"],
        ["balanced", "均衡"],
        ["verbose", "详细"],
      ])}
      ${selectRow("智能体运行环境", "决定本地工具优先运行的位置。", "preferences.runtimeEnvironment", preferences.runtimeEnvironment, [
        ["windows_native", "Windows 原生"],
        ["wsl", "WSL"],
        ["docker", "Docker Runtime"],
      ])}
      ${selectRow("启动后打开", "桌面端启动后默认进入的页面。", "preferences.startPage", preferences.startPage, [
        ["ceo", "CEO 工作台"],
        ["customerService", "智能客服"],
        ["integrations", "集成中心"],
        ["deliveries", "交付产物"],
      ])}
    </div>
  `;
}

function settingsRow(title, desc, controlHtml) {
  return `
    <div class="settings-row">
      <div>
        <strong>${escapeHtml(title)}</strong>
        <small>${escapeHtml(desc)}</small>
      </div>
      <div class="settings-row-control">${controlHtml}</div>
    </div>
  `;
}

function toggleRow(title, desc, name, checked) {
  return settingsRow(title, desc, `
    <label class="settings-toggle">
      <input type="checkbox" name="${escapeHtml(name)}" ${checkedIf(checked)} />
      <span></span>
    </label>
  `);
}

function selectRow(title, desc, name, value, options = []) {
  return settingsRow(title, desc, `
    <select class="field" name="${escapeHtml(name)}">
      ${options.map(([optionValue, label]) => `<option value="${escapeHtml(optionValue)}" ${selectIf(value, optionValue)}>${escapeHtml(label)}</option>`).join("")}
    </select>
  `);
}

function fontSelectRow(title, desc, name, value, options = [], preview = "", kind = "ui") {
  return settingsRow(title, desc, `
    <div class="settings-font-control" data-font-control="${escapeHtml(kind)}">
      <select class="field" name="${escapeHtml(name)}" aria-label="${escapeHtml(title)}">
        ${options.map(([optionValue, label]) => `<option value="${escapeHtml(optionValue)}" ${selectIf(value, optionValue)}>${escapeHtml(label)}</option>`).join("")}
      </select>
      <span class="settings-font-preview ${kind === "code" ? "code" : "ui"}">${escapeHtml(preview)}</span>
    </div>
  `);
}

function choiceRow(title, desc, name, value, options = []) {
  return `
    <div class="settings-row stacked">
      <div>
        <strong>${escapeHtml(title)}</strong>
        <small>${escapeHtml(desc)}</small>
      </div>
      <div class="settings-choice-grid">
        ${options.map(([optionValue, label, helper]) => `
          <label class="settings-choice ${value === optionValue ? "selected" : ""}">
            <input type="radio" name="${escapeHtml(name)}" value="${escapeHtml(optionValue)}" ${value === optionValue ? "checked" : ""} />
            <span>
              <b>${escapeHtml(label)}</b>
              <small>${escapeHtml(helper)}</small>
            </span>
            <em></em>
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

function getSkillRuntimeApprovalMode() {
  return getProfile()?.approvalPolicy?.skillRuntimeApprovalMode || "request";
}

function renderRuntimeApprovalOptions(mode) {
  const option = (value, icon, title, desc) => `
    <label class="runtime-approval-option settings-runtime-option ${mode === value ? "selected" : ""}">
      <input type="radio" name="approvalPolicy.skillRuntimeApprovalMode" value="${escapeHtml(value)}" ${mode === value ? "checked" : ""} />
      <span class="runtime-approval-icon">${icon}</span>
      <span>
        <strong>${escapeHtml(title)}</strong>
        <small>${escapeHtml(desc)}</small>
      </span>
      <em>${mode === value ? "✓" : ""}</em>
    </label>
  `;
  return `
    <div class="runtime-approval-options">
      ${option("request", "☝", "请求批准", "安装新能力、访问互联网或使用外部工具前，由 CEO 向你确认。")}
      ${option("auto", "⌁", "替我审批", "低风险能力自动启用；检测到高风险权限时仍会提示。")}
      ${option("full_access", "⌾", "完全访问权限", "允许系统直接启用能力和联网工具，适合可信本地环境。")}
      ${option("custom", "⚙", "自定义", "保留给企业策略、config.toml 或私有部署接入。")}
    </div>
  `;
}

function renderSkillRuntimeApprovalSettings() {
  const mode = getSkillRuntimeApprovalMode();
  return `
    <form class="enterprise-card runtime-approval-card" id="skillApprovalPolicyForm">
      <div class="subcard-head">
        <div>
          <h3>能力启用审批</h3>
          <p>当 CEO 发现缺少新能力时，按这里的策略决定是否需要你确认。</p>
        </div>
        <button class="btn small primary" type="submit" ${busy ? "disabled" : ""}>保存策略</button>
      </div>
      ${renderRuntimeApprovalOptions(mode)}
    </form>
  `;
}

function renderEnterpriseSecuritySettings() {
  const config = getEnterpriseSecurityConfig();
  const runtime = state?.hybridRuntime?.enterpriseSecurity || {};
  const providers = config.byok?.providers || {};
  const gateway = config.privateGateway || {};
  const deepseek = providers.deepseek || {};
  const openai = providers.openai || {};
  const gemini = providers.gemini || {};
  const blockerText = (runtime.blockers || []).map((item) => item.message || item.code).filter(Boolean).join(" / ");
  return `
    <form class="settings-detail-form settings-enterprise-security" id="enterpriseSecurityForm">
      <div class="settings-section-block">
        <h2>模型调用路径</h2>
        <p class="settings-block-desc">选择 lamboo 统一模型网关、企业自己的 API Key，或企业私有模型网关。桌面端不会暴露系统内置模型 Key。</p>
        <div class="inline-tags">
          ${renderEnterpriseStatus(runtime.status || "needs_config", runtime.status === "ready" ? "可用" : "需配置")}
          <span>${escapeHtml(runtime.label || "普通模式")}</span>
        </div>
      </div>
      ${blockerText ? `<div class="integration-plain-note danger">${escapeHtml(blockerText)}</div>` : ""}
      <div class="settings-section-block">
        ${settingsRow("安全模式", "决定模型调用通过哪条路径。", `
          <select class="field" name="mode">
            <option value="standard" ${selectIf(config.mode, "standard")}>普通模式：使用 lamboo 模型额度</option>
            <option value="byok" ${selectIf(config.mode, "byok")}>企业 BYOK：使用企业自己的模型 Key</option>
            <option value="private_gateway" ${selectIf(config.mode, "private_gateway")}>私有模型网关：请求发往企业网关</option>
          </select>
        `)}
      </div>
      <div class="settings-section">
        <h4>BYOK 模型 Key</h4>
        <div class="form-grid">
          <input class="field" name="byok.providers.deepseek.apiKey" type="password" placeholder="DeepSeek API Key" value="${escapeHtml(deepseek.apiKey || "")}" />
          <input class="field" name="byok.providers.deepseek.baseUrl" placeholder="DeepSeek Base URL" value="${escapeHtml(deepseek.baseUrl || "https://api.deepseek.com")}" />
          <input class="field" name="byok.providers.deepseek.model" placeholder="DeepSeek Model" value="${escapeHtml(deepseek.model || "deepseek-chat")}" />
          <input class="field" name="byok.providers.openai.apiKey" type="password" placeholder="OpenAI API Key" value="${escapeHtml(openai.apiKey || "")}" />
          <input class="field" name="byok.providers.openai.baseUrl" placeholder="OpenAI Base URL" value="${escapeHtml(openai.baseUrl || "https://api.openai.com/v1")}" />
          <input class="field" name="byok.providers.openai.model" placeholder="OpenAI Model" value="${escapeHtml(openai.model || "gpt-4.1-mini")}" />
          <input class="field" name="byok.providers.gemini.apiKey" type="password" placeholder="Gemini API Key" value="${escapeHtml(gemini.apiKey || "")}" />
          <input class="field" name="byok.providers.gemini.baseUrl" placeholder="Gemini Base URL" value="${escapeHtml(gemini.baseUrl || "https://generativelanguage.googleapis.com/v1beta")}" />
          <input class="field" name="byok.providers.gemini.model" placeholder="Gemini Model" value="${escapeHtml(gemini.model || "gemini-2.5-flash")}" />
        </div>
      </div>
      <div class="settings-section">
        <h4>私有模型网关</h4>
        <div class="form-grid">
          <input class="field wide" name="privateGateway.endpoint" placeholder="企业模型网关地址，例如 https://llm.company.com/v1/chat/completions" value="${escapeHtml(gateway.endpoint || "")}" />
          <input class="field" name="privateGateway.apiKey" type="password" placeholder="网关访问 Token" value="${escapeHtml(gateway.apiKey || "")}" />
          <input class="field" name="privateGateway.provider" placeholder="协议类型：openai / deepseek" value="${escapeHtml(gateway.provider || "openai")}" />
          <input class="field" name="privateGateway.model" placeholder="默认模型" value="${escapeHtml(gateway.model || "")}" />
        </div>
      </div>
      <div class="settings-save-bar">
        <span>${escapeHtml(runtime.routing?.rawFilesStayLocal ? "原始文件默认留在本机。" : "保存后会重新校验模型调用路径。")}</span>
        <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>保存模型配置</button>
      </div>
    </form>
  `;
}

function renderProfile() {
  return renderPersonalProfileOverview();
  /*
  const profile = getProfile();
  const deployment = profile.deployment || {};
  const email = profile.email || {};
  const notifications = profile.notifications || {};
  const signature = profile.signature || {};
  const watermark = profile.watermark || {};
  const douyinMessaging = profile.douyinMessaging || {};
  const approvalPolicy = profile.approvalPolicy || {};
  const scanInterval = getScanIntervalParts(email.scanIntervalMinutes);
  const dataSources = state?.dataSources || [];
  const sectionTitle = profileSectionTitle(profileSection);
  return `
    <section class="profile-grid">
      <form class="panel profile-form" id="profileForm">
        <div class="panel-head">
          <div>
            <h3>${escapeHtml(sectionTitle)}</h3>
            <p>${profileSection === "overview" ? "閫夋嫨涓€涓厤缃」杩涘叆锛屼笉鎶婃墍鏈夋妧鏈弬鏁板爢鍦ㄥ悓涓€涓〉闈€?" : "閰嶇疆淇濆瓨鍚庝細琚?CEO / Code / QA / Craft Agent 璋冪敤銆?"}</p>
          </div>
          <div class="profile-head-actions">
            ${profileSection !== "overview" ? '<button class="btn" type="button" data-profile-section="overview">杩斿洖鎬昏</button>' : ""}
            <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>淇濆瓨閰嶇疆</button>
          </div>
        </div>

        ${renderProfileConfigHub(profile, dataSources)}

        <div class="settings-section profile-config-page ${profileSection === "identity" ? "active" : ""}">
          <h4>韬唤淇℃伅</h4>
          <div class="form-grid">
            <input class="field" name="ownerName" placeholder="鑰佹澘/璐熻矗浜哄鍚?" value="${escapeHtml(profile.ownerName || "")}" />
            <input class="field" name="companyName" placeholder="鍏徃鍚嶇О" value="${escapeHtml(profile.companyName || "")}" />
            <input class="field wide" name="contactEmail" placeholder="榛樿鑱旂郴閭" value="${escapeHtml(profile.contactEmail || "")}" />
          </div>
        </div>

        <div class="settings-section profile-config-page ${profileSection === "deployment" ? "active" : ""}">
          <h4>鍏綉閮ㄧ讲</h4>
          <label class="check-row"><input type="checkbox" name="deployment.enabled" ${checkedIf(deployment.enabled)} /> 鍚敤閮ㄧ讲閰嶇疆</label>
          <div class="form-grid">
            <input class="field" name="deployment.host" placeholder="缃戠珯鍙戝竷鏈嶅姟鍦板潃" value="${escapeHtml(deployment.host || "")}" />
            <input class="field" name="deployment.port" placeholder="杩炴帴绔彛" value="${escapeHtml(deployment.port || "22")}" />
            <input class="field" name="deployment.username" placeholder="鍙戝竷璐﹀彿" value="${escapeHtml(deployment.username || "")}" />
            <input class="field" name="deployment.remotePath" placeholder="鍙戝竷鐩綍" value="${escapeHtml(deployment.remotePath || "/var/www/agent-deliveries")}" />
            <input class="field wide" name="deployment.domain" placeholder="璁块棶鍩熷悕锛屼緥濡?apps.yourcompany.com" value="${escapeHtml(deployment.domain || "")}" />
            <input class="field wide" name="deployment.webhookUrl" placeholder="浼佷笟娑堟伅鎺ㄩ€佸湴鍧€锛堝彲閫夛級" value="${escapeHtml(deployment.webhookUrl || "")}" />
          </div>
        </div>

        <div class="settings-section profile-config-page ${profileSection === "email" ? "active" : ""}">
          <h4>閭鎵弿涓庡彂閫?/h4>
          <div class="profile-action-row">
            <button class="btn small" type="button" data-fill-email-provider="163">濉叆 163 閭榛樿閰嶇疆</button>
            <span>浼氳嚜鍔ㄥ～鍏?163 閭甯哥敤鏀跺彂璁剧疆锛涙巿鏉冪爜浠嶉渶鍦ㄩ偖绠卞悗鍙扮敓鎴?/span>
          </div>
          <label class="check-row"><input type="checkbox" name="email.enabled" ${checkedIf(email.enabled)} /> 鍚敤閭鑳藉姏</label>
          <label class="check-row"><input type="checkbox" name="email.scanEnabled" ${checkedIf(email.scanEnabled)} /> 鍏佽 CS Agent 瀹氭湡鎵弿閭</label>
          <div class="form-grid">
            <div class="scan-interval-control">
              <input class="field" type="number" min="1" step="1" name="email.scanIntervalValue" placeholder="鎵弿闂撮殧" value="${escapeHtml(scanInterval.value)}" />
              <select class="field" name="email.scanIntervalUnit">
                <option value="minutes" ${selectIf(scanInterval.unit, "minutes")}>鍒嗛挓</option>
                <option value="hours" ${selectIf(scanInterval.unit, "hours")}>灏忔椂</option>
              </select>
            </div>
            <input class="field" name="email.imapHost" placeholder="鏀朵欢鏈嶅姟鍦板潃" value="${escapeHtml(email.imapHost || "")}" />
            <input class="field" name="email.imapPort" placeholder="鏀朵欢绔彛" value="${escapeHtml(email.imapPort || "993")}" />
            <input class="field" name="email.smtpHost" placeholder="鍙戜欢鏈嶅姟鍦板潃" value="${escapeHtml(email.smtpHost || "")}" />
            <input class="field" name="email.smtpPort" placeholder="鍙戜欢绔彛" value="${escapeHtml(email.smtpPort || "465")}" />
            <input class="field" name="email.username" placeholder="閭璐﹀彿" value="${escapeHtml(email.username || "")}" />
            <div class="field-with-action">
              <input class="field" type="password" name="email.smtpPassword" placeholder="閭鎺堟潈鐮?/ 搴旂敤涓撶敤瀵嗙爜" value="${escapeHtml(email.smtpPassword || "")}" />
              <a class="btn small" href="https://mail.163.com/" target="_blank" rel="noreferrer">鍘昏幏鍙?/a>
            </div>
            <input class="field" name="email.fromName" placeholder="鍙戜欢浜哄悕绉?" value="${escapeHtml(email.fromName || "")}" />
          </div>
        </div>

        <div class="profile-config-page ${profileSection === "notifications" ? "active" : ""}">
          ${renderNotificationCenter(notifications)}
        </div>

        <div class="profile-config-page ${profileSection === "datasources" ? "active" : ""}">
          ${renderDataSourceCenter(dataSources)}
        </div>

        <div class="profile-config-page ${profileSection === "douyin_messages" ? "active" : ""}">
          ${renderDouyinMessagingConfig(douyinMessaging)}
        </div>

        <div class="settings-section profile-config-page ${profileSection === "documents" ? "active" : ""}">
          <h4>绛惧悕銆佹按鍗板拰瀹℃壒绛栫暐</h4>
          <div class="form-grid">
            <input class="field" name="signature.signerName" placeholder="绛惧悕浜哄鍚?" value="${escapeHtml(signature.signerName || "")}" />
            <input class="field" name="signature.imagePath" placeholder="鐢靛瓙绛惧悕鍥剧墖璺緞" value="${escapeHtml(signature.imagePath || "")}" />
            <input class="field" name="watermark.text" placeholder="榛樿姘村嵃鏂囧瓧" value="${escapeHtml(watermark.text || "")}" />
            <input class="field" name="watermark.opacity" placeholder="姘村嵃閫忔槑搴?0-1" value="${escapeHtml(watermark.opacity ?? 0.16)}" />
          </div>
          <div class="settings-checks">
            <label class="check-row"><input type="checkbox" name="signature.enabled" ${checkedIf(signature.enabled)} /> 鍚敤鐢靛瓙绛惧悕</label>
            <label class="check-row"><input type="checkbox" name="watermark.enabled" ${checkedIf(watermark.enabled)} /> 鍚敤榛樿姘村嵃</label>
            <label class="check-row"><input type="checkbox" name="approvalPolicy.requireConfirmationForSending" ${checkedIf(approvalPolicy.requireConfirmationForSending !== false)} /> 瀵瑰鍙戦€佸墠闇€瑕佺‘璁?/label>
            <label class="check-row"><input type="checkbox" name="approvalPolicy.requireConfirmationForSignature" ${checkedIf(approvalPolicy.requireConfirmationForSignature !== false)} /> 浣跨敤鐢靛瓙绛惧悕鍓嶉渶瑕佺‘璁?/label>
            <label class="check-row"><input type="checkbox" name="approvalPolicy.autoApproveLeave" ${checkedIf(approvalPolicy.autoApproveLeave)} /> 浣庨闄╄鍋囧彲鑷姩閫氳繃</label>
            <label class="check-row"><input type="checkbox" name="approvalPolicy.autoSendGeneratedDocs" ${checkedIf(approvalPolicy.autoSendGeneratedDocs)} /> 鑷姩鍙戦€佺敓鎴愭枃妗?/label>
          </div>
        </div>
      </form>

      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>鑳藉姏鐘舵€?/h3>
            <p>杩欓噷鍐冲畾 Agent 鑳藉惁鐪熸鎶婁骇鐗╁彂鍑哄幓锛岃€屼笉鏄彧鍋滅暀鍦ㄦ湰鍦版枃浠?/p>
          </div>
        </div>
        ${renderCapabilityStatus(profile)}
      </aside>
    </section>
  `;
  */
}

function renderIdentitySettings(profile = {}) {
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>身份信息</h4>
      <div class="form-grid">
        <input class="field" name="ownerName" placeholder="老板 / 负责人姓名" value="${escapeHtml(profile.ownerName || "")}" />
        <input class="field" name="companyName" placeholder="公司名称" value="${escapeHtml(profile.companyName || "")}" />
        <input class="field wide" name="contactEmail" placeholder="默认联系邮箱" value="${escapeHtml(profile.contactEmail || "")}" />
      </div>
    </div>
  `;
}

function renderDeploymentSettings(profile = {}) {
  const deployment = profile.deployment || {};
  const integrations = profile.integrations || {};
  const deploymentTargets = state?.deploymentTargets || {};
  const targets = Array.isArray(deploymentTargets.targets) ? deploymentTargets.targets : [];
  const selected = deployment.preferredProvider || deploymentTargets.selected || "";
  const target = (id, fallbackLabel) => targets.find((item) => item.id === id) || {
    id,
    label: fallbackLabel,
    ready: false,
    status: "needs_config",
    missing: [],
    accessNote: "",
  };
  const providerCard = (item) => `
    <label class="deployment-provider-choice ${item.ready ? "ready" : "needs-config"} ${selected === item.id ? "selected" : ""}">
      <input type="radio" name="deployment.preferredProvider" value="${escapeHtml(item.id)}" ${checkedIf(selected === item.id)} />
      <span>
        <strong>${escapeHtml(item.label)}</strong>
        <small>${item.ready ? "已配置" : "需要配置"}${item.freeTier ? " · 可使用免费额度" : ""}</small>
        <em>${escapeHtml(item.accessNote || "")}</em>
      </span>
    </label>
  `;
  const vercel = integrations.vercel_runtime || {};
  const netlify = integrations.netlify_runtime || {};
  const cloudflare = integrations.cloudflare_runtime || {};
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>公网发布方式</h4>
      <p class="settings-block-desc">每次需要公网链接时由老板明确选择。全球托管平台部署后会做可达性检查，但不承诺中国大陆线路。</p>
      <div class="deployment-provider-grid">
        ${providerCard(target("company_server", "公司服务器"))}
        ${providerCard(target("vercel_runtime", "Vercel"))}
        ${providerCard(target("netlify_runtime", "Netlify"))}
        ${providerCard(target("cloudflare_runtime", "Cloudflare"))}
      </div>
    </div>
    <div class="settings-section profile-config-modal-section">
      <h4>公司服务器</h4>
      <label class="check-row"><input type="checkbox" name="deployment.enabled" ${checkedIf(deployment.enabled)} /> 启用公司服务器发布</label>
      <div class="form-grid">
        <input class="field" name="deployment.host" placeholder="服务器地址" value="${escapeHtml(deployment.host || "")}" />
        <input class="field" name="deployment.port" placeholder="SSH 端口" value="${escapeHtml(deployment.port || "22")}" />
        <input class="field" name="deployment.username" placeholder="发布账号" value="${escapeHtml(deployment.username || "")}" />
        <input class="field" name="deployment.remotePath" placeholder="发布目录" value="${escapeHtml(deployment.remotePath || "/var/www/agent-deliveries")}" />
        <input class="field wide" name="deployment.domain" placeholder="访问域名，例如 apps.yourcompany.com" value="${escapeHtml(deployment.domain || "")}" />
        <input class="field wide" name="deployment.webhookUrl" placeholder="企业消息推送地址（可选）" value="${escapeHtml(deployment.webhookUrl || "")}" />
      </div>
    </div>
    <div class="settings-section profile-config-modal-section">
      <h4>免费 / 托管平台凭证</h4>
      <div class="deployment-provider-configs">
        <fieldset>
          <legend>Vercel</legend>
          <input class="field wide" type="password" name="integrations.vercel_runtime.accessToken" placeholder="Vercel Access Token" value="${escapeHtml(vercel.accessToken || "")}" />
          <input class="field wide" name="integrations.vercel_runtime.accountId" placeholder="Team ID（个人账号可留空）" value="${escapeHtml(vercel.accountId || "")}" />
        </fieldset>
        <fieldset>
          <legend>Netlify</legend>
          <input class="field wide" type="password" name="integrations.netlify_runtime.accessToken" placeholder="Netlify Personal Access Token" value="${escapeHtml(netlify.accessToken || "")}" />
          <input class="field wide" name="integrations.netlify_runtime.projectId" placeholder="Site ID（首次创建时可留空）" value="${escapeHtml(netlify.projectId || "")}" />
        </fieldset>
        <fieldset>
          <legend>Cloudflare</legend>
          <input class="field wide" type="password" name="integrations.cloudflare_runtime.accessToken" placeholder="Cloudflare API Token" value="${escapeHtml(cloudflare.accessToken || cloudflare.apiKey || "")}" />
          <input class="field wide" name="integrations.cloudflare_runtime.accountId" placeholder="Cloudflare Account ID" value="${escapeHtml(cloudflare.accountId || "")}" />
          <small>Cloudflare Pages 官方未在中国大陆网络提供服务，此选项仅用于全球访问。</small>
        </fieldset>
      </div>
    </div>
  `;
}

function renderEmailSettings(email = {}, profile = {}) {
  const scanInterval = getScanIntervalParts(email.scanIntervalMinutes);
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>邮箱扫描与发送</h4>
      <div class="profile-action-row">
        <button class="btn small" type="button" data-fill-email-provider="163">填入 163 邮箱默认配置</button>
        <span>授权码仍需在邮箱后台生成。</span>
      </div>
      <label class="check-row"><input type="checkbox" name="email.enabled" ${checkedIf(email.enabled)} /> 启用邮箱能力</label>
      <label class="check-row"><input type="checkbox" name="email.scanEnabled" ${checkedIf(email.scanEnabled)} /> 允许 Craft Agent 定期扫描邮箱</label>
      <div class="form-grid">
        <div class="scan-interval-control">
          <input class="field" type="number" min="1" step="1" name="email.scanIntervalValue" placeholder="扫描间隔" value="${escapeHtml(scanInterval.value)}" />
          <select class="field" name="email.scanIntervalUnit">
            <option value="minutes" ${selectIf(scanInterval.unit, "minutes")}>分钟</option>
            <option value="hours" ${selectIf(scanInterval.unit, "hours")}>小时</option>
          </select>
        </div>
        <input class="field" name="email.imapHost" placeholder="收信服务地址" value="${escapeHtml(email.imapHost || "")}" />
        <input class="field" name="email.imapPort" placeholder="收信端口" value="${escapeHtml(email.imapPort || "993")}" />
        <input class="field" name="email.smtpHost" placeholder="发信服务地址" value="${escapeHtml(email.smtpHost || "")}" />
        <input class="field" name="email.smtpPort" placeholder="发信端口" value="${escapeHtml(email.smtpPort || "465")}" />
        <input class="field" name="email.username" placeholder="邮箱账号" value="${escapeHtml(email.username || profile.contactEmail || "")}" />
        <div class="field-with-action">
          <input class="field" type="password" name="email.smtpPassword" placeholder="邮箱授权码 / 应用专用密码" value="${escapeHtml(email.smtpPassword || "")}" />
          <a class="btn small" href="https://mail.163.com/" target="_blank" rel="noreferrer">去获取</a>
        </div>
        <input class="field" name="email.fromName" placeholder="发件人名称" value="${escapeHtml(email.fromName || profile.companyName || profile.ownerName || "")}" />
      </div>
    </div>
  `;
}

function renderNotificationSettings(notifications = {}) {
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>企业通知</h4>
      <label class="check-row"><input type="checkbox" name="notifications.enabled" ${checkedIf(notifications.enabled)} /> 启用报告推送</label>
      <label class="check-row"><input type="checkbox" name="notifications.sendWatchReports" ${checkedIf(notifications.sendWatchReports !== false)} /> 自动推送监控报告</label>
      <div class="form-grid">
        <select class="field" name="notifications.provider">
          <option value="generic" ${selectIf(notifications.provider || "generic", "generic")}>通用 Webhook</option>
          <option value="wecom" ${selectIf(notifications.provider, "wecom")}>企业微信机器人</option>
          <option value="feishu" ${selectIf(notifications.provider, "feishu")}>飞书机器人</option>
          <option value="dingtalk" ${selectIf(notifications.provider, "dingtalk")}>钉钉机器人</option>
        </select>
        <input class="field wide" name="notifications.webhookUrl" placeholder="Webhook 地址" value="${escapeHtml(notifications.webhookUrl || "")}" />
        <input class="field" name="notifications.defaultRecipient" placeholder="默认接收人 / 群名" value="${escapeHtml(notifications.defaultRecipient || "")}" />
        <input class="field" type="password" name="notifications.secret" placeholder="签名密钥（可选）" value="${escapeHtml(notifications.secret || "")}" />
      </div>
    </div>
  `;
}

function renderDataSourceSettings(dataSources = []) {
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>数据源</h4>
      <p class="settings-block-desc">数据源授权、测试连接和启停统一在集成中心处理，避免在多个页面重复配置。</p>
      <div class="profile-summary-grid">
        <span><b>${escapeHtml(dataSources.length)}</b><small>已登记数据源</small></span>
        <span><b>${escapeHtml(dataSources.filter((item) => item.status === "connected").length)}</b><small>已连接</small></span>
      </div>
      <div class="profile-action-row">
        <button class="btn primary" type="button" data-tab-jump="integrations">打开集成中心</button>
      </div>
    </div>
  `;
}

function renderDouyinMessagingSettings(config = {}) {
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>抖音私信回复助手</h4>
      <label class="check-row"><input type="checkbox" name="douyinMessaging.enabled" ${checkedIf(config.enabled)} /> 启用半自动回复建议</label>
      <label class="check-row"><input type="checkbox" name="douyinMessaging.requireHumanConfirm" ${checkedIf(config.requireHumanConfirm !== false)} /> 发送前需要人工确认</label>
      <div class="form-grid">
        <input class="field" name="douyinMessaging.accountName" placeholder="抖音账号 / 店铺名称" value="${escapeHtml(config.accountName || "")}" />
        <select class="field" name="douyinMessaging.mode">
          <option value="draft" ${selectIf(config.mode || "draft", "draft")}>只生成回复草稿</option>
          <option value="semi_auto" ${selectIf(config.mode, "semi_auto")}>低风险自动建议</option>
          <option value="off" ${selectIf(config.mode, "off")}>关闭</option>
        </select>
        <textarea class="field wide" name="douyinMessaging.defaultTone" placeholder="默认语气和回复边界">${escapeHtml(config.defaultTone || "礼貌、克制，不承诺赔付金额；高风险投诉转人工。")}</textarea>
      </div>
    </div>
  `;
}

function renderDocumentSettings(profile = {}) {
  const signature = profile.signature || {};
  const watermark = profile.watermark || {};
  const approvalPolicy = profile.approvalPolicy || {};
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>签名、水印和审批策略</h4>
      <div class="form-grid">
        <input class="field" name="signature.signerName" placeholder="签名人姓名" value="${escapeHtml(signature.signerName || "")}" />
        <input class="field" name="signature.imagePath" placeholder="电子签名图片路径" value="${escapeHtml(signature.imagePath || "")}" />
        <input class="field" name="watermark.text" placeholder="默认水印文字" value="${escapeHtml(watermark.text || "")}" />
        <input class="field" name="watermark.opacity" placeholder="水印透明度 0-1" value="${escapeHtml(watermark.opacity ?? 0.16)}" />
      </div>
      <div class="settings-checks">
        <label class="check-row"><input type="checkbox" name="signature.enabled" ${checkedIf(signature.enabled)} /> 启用电子签名</label>
        <label class="check-row"><input type="checkbox" name="watermark.enabled" ${checkedIf(watermark.enabled)} /> 启用默认水印</label>
        <label class="check-row"><input type="checkbox" name="approvalPolicy.requireConfirmationForSending" ${checkedIf(approvalPolicy.requireConfirmationForSending !== false)} /> 对外发送前需要确认</label>
        <label class="check-row"><input type="checkbox" name="approvalPolicy.requireConfirmationForSignature" ${checkedIf(approvalPolicy.requireConfirmationForSignature !== false)} /> 使用电子签名前需要确认</label>
        <label class="check-row"><input type="checkbox" name="approvalPolicy.autoApproveLeave" ${checkedIf(approvalPolicy.autoApproveLeave)} /> 低风险审批自动通过</label>
        <label class="check-row"><input type="checkbox" name="approvalPolicy.autoSendGeneratedDocs" ${checkedIf(approvalPolicy.autoSendGeneratedDocs)} /> 自动发送生成文档</label>
      </div>
    </div>
  `;
}

function profileSectionTitle(section) {
  return {
    overview: "配置总览",
    identity: "身份配置",
    deployment: "服务器配置",
    email: "邮箱配置",
    notifications: "报告推送配置",
    datasources: "数据源配置",
    douyin_messages: "抖音私信回复助手",
    documents: "签名 / 水印 / 审批配置",
  }[section] || "配置总览";
}

function iconImg(src, alt, fallbackSvg) {
  return `
    <span class="brand-logo">
      <img class="brand-logo-img" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.hidden=true; this.nextElementSibling.hidden=false" />
      <span class="brand-logo-fallback" hidden>${fallbackSvg}</span>
    </span>`;
}

function lineIcon(path, extra = "") {
  return `
    <svg class="brand-icon line-brand-icon" viewBox="0 0 24 24" aria-hidden="true">
      ${extra}
      ${path}
    </svg>`;
}

function serverIcon() {
  return lineIcon(`
    <rect x="4" y="3" width="16" height="7" rx="2"></rect>
    <rect x="4" y="14" width="16" height="7" rx="2"></rect>
    <path d="M8 7h.01M8 18h.01M12 7h6M12 18h6"></path>
  `);
}

function userIcon() {
  return lineIcon(`
    <circle cx="12" cy="8" r="4"></circle>
    <path d="M4.5 21a7.5 7.5 0 0 1 15 0"></path>
  `);
}

function documentIcon() {
  return lineIcon(`
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path>
    <path d="M14 3v5h5M8 13h8M8 17h5"></path>
  `);
}

function webhookIcon() {
  return lineIcon(`
    <path d="M8.8 7.2a4 4 0 1 1 3 6.8h-1.6"></path>
    <path d="M15.2 7.2a4 4 0 1 0-3 6.8h1.6"></path>
    <path d="M12 14v4M9.4 18h5.2"></path>
  `);
}

function excelIcon() {
  return `
    <svg class="brand-icon excel-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.2 3.4h10.7a2 2 0 0 1 2 2v13.2a2 2 0 0 1-2 2H8.2Z" fill="#185c37"></path>
      <path d="M11.5 7h7.1M11.5 11h7.1M11.5 15h7.1M14 5.2v13.6M16.7 5.2v13.6" stroke="#fff" stroke-width="1"></path>
      <path d="M3.2 6.3 10.6 5v14l-7.4-1.3Z" fill="#217346"></path>
      <path d="M5.1 9.2 8.4 15M8.4 9.2 5.1 15" stroke="#fff" stroke-width="1.9" stroke-linecap="round"></path>
    </svg>`;
}

function douyinFallbackIcon() {
  return `
    <svg class="brand-icon douyin-mark" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.8" y="2.8" width="18.4" height="18.4" rx="5" fill="#111"></rect>
      <path d="M14.4 5.1v8.9a4.05 4.05 0 1 1-3.25-3.95" fill="none" stroke="#25f4ee" stroke-width="3.05" stroke-linecap="round" opacity=".9"></path>
      <path d="M14.4 5.1v8.9a4.05 4.05 0 1 1-3.25-3.95" fill="none" stroke="#ff2d55" stroke-width="2.7" stroke-linecap="round" transform="translate(.75 .45)" opacity=".9"></path>
      <path d="M14.4 5.1v8.9a4.05 4.05 0 1 1-3.25-3.95" fill="none" stroke="#fff" stroke-width="2.15" stroke-linecap="round"></path>
      <path d="M14.45 6.65c1.25 2.18 2.92 3.5 5.05 3.95" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"></path>
    </svg>`;
}

function googleWorkspaceIcon() {
  return `
    <svg class="brand-icon google-workspace-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.8a9.1 9.1 0 0 1 6.42 2.63l-2.6 2.6A5.4 5.4 0 0 0 12 6.45c-2.3 0-4.25 1.43-5.04 3.45H3.2A9.15 9.15 0 0 1 12 2.8Z" fill="#4285f4"></path>
      <path d="M3.2 9.9h3.76A5.36 5.36 0 0 0 6.68 12c0 .73.14 1.42.4 2.05H3.31A9.1 9.1 0 0 1 3.2 9.9Z" fill="#fbbc05"></path>
      <path d="M12 21.2a9.15 9.15 0 0 1-8.69-7.15h3.77A5.38 5.38 0 0 0 12 17.55c1.22 0 2.28-.31 3.1-.9l2.83 2.2A9.05 9.05 0 0 1 12 21.2Z" fill="#34a853"></path>
      <path d="M21 12.2c0-.63-.06-1.24-.17-1.82H12v3.45h5.05a4.32 4.32 0 0 1-1.95 2.82l2.83 2.2C19.9 17.02 21 14.78 21 12.2Z" fill="#4285f4"></path>
      <path d="M18.42 5.43 15.82 8.03A5.37 5.37 0 0 0 12 6.45c-2.3 0-4.25 1.43-5.04 3.45H3.2A9.15 9.15 0 0 1 12 2.8a9.1 9.1 0 0 1 6.42 2.63Z" fill="#ea4335" opacity=".95"></path>
    </svg>`;
}

function mailBrandIcon() {
  return `
    <svg class="brand-icon mail-brand-mark" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="mailBrandGradient" x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
          <stop stop-color="#2563eb"></stop>
          <stop offset=".52" stop-color="#7c3aed"></stop>
          <stop offset="1" stop-color="#06b6d4"></stop>
        </linearGradient>
      </defs>
      <rect x="3" y="5" width="18" height="14" rx="4" fill="url(#mailBrandGradient)"></rect>
      <path d="m5.7 7.8 5.56 4.34a1.2 1.2 0 0 0 1.48 0L18.3 7.8" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path>
      <path d="m6.2 16 3.2-3M17.8 16l-3.2-3" fill="none" stroke="#dbeafe" stroke-width="1.35" stroke-linecap="round"></path>
    </svg>`;
}

function pushPlatformIcon() {
  return `
    <span class="brand-logo-stack" aria-hidden="true">
      <img src="https://work.weixin.qq.com/favicon.ico" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <img src="https://www.feishu.cn/favicon.ico" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <img src="https://www.dingtalk.com/favicon.ico" alt="" loading="lazy" referrerpolicy="no-referrer" />
    </span>`;
}

function dataSourceStackIcon() {
  return `
    <span class="brand-logo-stack" aria-hidden="true">
      <span class="stack-icon-svg">${douyinFallbackIcon()}</span>
      <span class="stack-icon-svg">${excelIcon()}</span>
    </span>`;
}

function renderProfileConfigIcon(id) {
  const icons = {
    identity: userIcon(),
    deployment: serverIcon(),
    email: mailBrandIcon(),
    datasources: dataSourceStackIcon(),
    douyin_messages: douyinFallbackIcon(),
    notifications: pushPlatformIcon(),
    documents: documentIcon(),
  };
  return icons[id] || icons.identity;
}

function renderDataSourceIcon(type) {
  const icons = {
    douyin: douyinFallbackIcon(),
    table: excelIcon(),
    webhook: webhookIcon(),
  };
  return icons[type] || icons.table;
}

function renderProfileConfigHub(profile = {}, dataSources = []) {
  if (profileSection !== "overview") return "";
  const deployment = profile.deployment || {};
  const email = profile.email || {};
  const notifications = profile.notifications || {};
  const signature = profile.signature || {};
  const watermark = profile.watermark || {};
  const hasDouyin = dataSources.some((source) => source.type === "douyin" && isOperationalDataSource(source));
  const hasTable = dataSources.some((source) => source.type === "table" && isOperationalDataSource(source));
  const hasWebhook = dataSources.some((source) => source.type === "webhook" && isOperationalDataSource(source));
  const cards = [
    {
      id: "identity",
      title: "身份配置",
      desc: profile.companyName || profile.ownerName || "配置负责人、公司和默认联系邮箱",
      ready: Boolean(profile.ownerName || profile.companyName || profile.contactEmail),
    },
    {
      id: "deployment",
      title: "服务器配置",
      desc: deployment.host && deployment.domain ? `${deployment.domain}` : "连接公网发布账号",
      ready: Boolean(deployment.host && deployment.username && deployment.remotePath && deployment.domain),
    },
    {
      id: "email",
      title: "邮箱配置",
      desc: email.username || "连接邮箱收发、扫描频率和授权码",
      ready: Boolean(email.enabled && email.smtpHost && email.username && email.smtpPassword),
    },
    {
      id: "datasources",
      title: "抖音 / 数据源配置",
      desc: hasDouyin ? "抖音数据源已连接" : hasTable || hasWebhook ? "业务数据源已连接" : "连接抖音、订单表或业务事件",
      ready: Boolean(hasDouyin || hasTable || hasWebhook),
    },
    {
      id: "notifications",
      title: "企业微信 / 飞书 / 钉钉",
      desc: notifications.webhookUrl ? `${notifications.provider || "webhook"} 已配置` : "配置报告通知机器人",
      ready: Boolean(notifications.enabled && notifications.webhookUrl),
    },
    {
      id: "documents",
      title: "签名 / 水印 / 审批",
      desc: watermark.text || signature.signerName || "配置默认水印、电子签名和审批策略",
      ready: Boolean((watermark.enabled && watermark.text) || (signature.enabled && signature.imagePath)),
    },
  ];
  return `
    <div class="profile-hub">
      ${cards.map((card) => `
        <button class="profile-config-card ${card.ready ? "ready" : "blocked"}" type="button" data-profile-section="${escapeHtml(card.id)}">
          <span class="profile-config-icon">${renderProfileConfigIcon(card.id)}</span>
          <strong>${escapeHtml(card.title)}</strong>
          <small>${escapeHtml(card.desc)}</small>
          <em>${card.ready ? "ready" : "needs config"}</em>
        </button>
      `).join("")}
    </div>
  `;
}

function renderNotificationCenter(notifications = {}) {
  const provider = notifications.provider || "generic";
  return `
    <div class="settings-section notification-center">
      <div class="data-source-head">
        <div>
          <h4>报告推送渠道</h4>
          <p>Watch Mission 生成一屏清单后，Craft Agent 可以自动推送到企业微信、飞书、钉钉或任意 Webhook。</p>
        </div>
        <span class="badge ${notifications.enabled && notifications.webhookUrl ? "ok" : "warn"}">${notifications.enabled && notifications.webhookUrl ? "ready" : "needs_config"}</span>
      </div>
      <label class="check-row"><input type="checkbox" name="notifications.enabled" ${checkedIf(notifications.enabled)} /> 启用报告推送</label>
      <label class="check-row"><input type="checkbox" name="notifications.sendWatchReports" ${checkedIf(notifications.sendWatchReports !== false)} /> Watch Report 完成后自动推送</label>
      <div class="form-grid">
        <select class="field" name="notifications.provider">
          <option value="generic" ${selectIf(provider, "generic")}>通用 Webhook</option>
          <option value="wecom" ${selectIf(provider, "wecom")}>企业微信机器人</option>
          <option value="feishu" ${selectIf(provider, "feishu")}>飞书机器人</option>
          <option value="dingtalk" ${selectIf(provider, "dingtalk")}>钉钉机器人</option>
        </select>
        <input class="field wide" name="notifications.webhookUrl" placeholder="机器人 Webhook 地址" value="${escapeHtml(notifications.webhookUrl || "")}" />
        <input class="field" name="notifications.defaultRecipient" placeholder="默认接收人 / 群名备注" value="${escapeHtml(notifications.defaultRecipient || "")}" />
        <div class="field-with-action">
          <input class="field" type="password" name="notifications.secret" placeholder="签名密钥（飞书 / 钉钉可选）" value="${escapeHtml(notifications.secret || "")}" />
          <button class="btn small" type="button" data-test-notification ${busy ? "disabled" : ""}>测试推送</button>
        </div>
      </div>
    </div>
  `;
}

function renderDouyinMessagingConfig(config = {}) {
  const enabled = config.enabled !== false;
  const requireHumanConfirm = config.requireHumanConfirm !== false;
  const draft = douyinReplyDraft;
  return `
    <div class="settings-section douyin-message-center">
      <div class="data-source-head">
        <div>
          <h4>抖音私信回复助手</h4>
          <p>个人号先走半自动：粘贴客户私信，Craft Agent 生成回复建议；你确认后再回到抖音发送。</p>
        </div>
        <span class="badge ${enabled ? "ok" : "warn"}">${enabled ? "semi-auto ready" : "disabled"}</span>
      </div>
      <div class="integration-plain-note">
        当前不会自动读取或发送个人号私信。等客户有企业号 / 开放平台权限后，再升级为真正自动收发。
      </div>
      <label class="check-row"><input type="checkbox" name="douyinMessaging.enabled" ${checkedIf(enabled)} /> 启用私信回复建议</label>
      <label class="check-row"><input type="checkbox" name="douyinMessaging.requireHumanConfirm" ${checkedIf(requireHumanConfirm)} /> 发送前必须人工确认</label>
      <input type="hidden" name="douyinMessaging.mode" value="personal_semi_auto" />
      <input type="hidden" name="douyinMessaging.autoSend" value="false" />
      <div class="douyin-suggestion-box">
        <textarea class="field" data-douyin-message-input placeholder="粘贴一条客户私信，例如：这个课程多少钱？"></textarea>
        <div class="profile-action-row">
          <button class="btn primary" type="button" data-douyin-message-suggest ${busy ? "disabled" : ""}>生成回复建议</button>
          <span>低置信度会提示转人工，不会冒充已发送。</span>
        </div>
      </div>
      ${draft ? `
        <article class="douyin-reply-card">
          <div class="subcard-head">
            <h3>回复建议</h3>
            ${renderEnterpriseStatus(draft.route === "handoff" ? "waiting" : "ready", draft.route === "handoff" ? "建议人工确认" : "可复制发送")}
          </div>
          <p>${escapeHtml(draft.reply || "")}</p>
          <div class="inline-tags">
            <span>置信度 ${escapeHtml(Math.round((draft.confidence || 0) * 100))}%</span>
            <span>${escapeHtml(draft.intent || "general")}</span>
            <span>${escapeHtml(draft.mode || "personal_semi_auto")}</span>
          </div>
        </article>
      ` : ""}
    </div>
  `;
}

function sourceStatusClass(status) {
  if (status === "connected") return "ok";
  if (status === "paused") return "warn";
  return "danger";
}

function renderDataSourceWizard(card) {
  const source = card.source;
  return `
    <div class="monitorable-list">
      <strong>${source ? "可直接监控" : "接入后可监控"}</strong>
      ${(card.monitorable || []).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
    </div>
  `;
}

function renderDataSourceCenter(dataSources = []) {
  const cards = [
    {
      type: "douyin",
      title: "抖音商户后台",
      description: "订单、退款、差评、线索和私信响应信号。",
      scopes: ["订单异常", "退款率", "新增差评", "线索未跟进", "成交下降"],
    },
    {
      type: "table",
      title: "Excel / CSV 业务表",
      description: "订单、报价、库存、客户跟进和审批表。",
      scopes: ["订单金额", "报价毛利", "库存安全线", "客户未跟进", "审批状态"],
    },
    {
      type: "webhook",
      title: "业务事件接收器",
      description: "CRM、表单、订单系统或自建后台推送事件。",
      scopes: ["CRM 事件", "表单提交", "订单告警", "退款告警", "客服超时"],
    },
  ].map((card) => {
    const source = dataSources.find((item) => item.type === card.type);
    const ready = source && isOperationalDataSource(source);
    return { ...card, source, ready };
  });
  const connectedCount = cards.filter((card) => card.ready).length;
  return `
    <div class="settings-section data-source-center">
      <div class="data-source-head">
        <div>
          <h4>数据源授权</h4>
          <p>连接业务账号或导入业务表后，CEO、Code、Craft 才能创建真实监控任务。</p>
        </div>
        <span class="badge ${connectedCount ? "ok" : "warn"}">${connectedCount}/${cards.length} connected</span>
      </div>
      ${cards.map((card) => `
        <article class="data-source-card ${card.ready ? "connected" : "blocked"}">
          <span class="data-source-platform-icon">${renderDataSourceIcon(card.type)}</span>
          <div class="data-source-main">
            <strong>${escapeHtml(card.title)}</strong>
            <p>${escapeHtml(card.description)}</p>
            <div class="data-source-meta">
              <span>${card.ready ? "已连接" : card.source ? "需补充配置" : "未连接"}</span>
              <span>信号 ${escapeHtml(card.source?.signals?.length || 0)} 条</span>
              <span>最近同步：${escapeHtml(card.source?.lastSyncAt ? formatTime(card.source.lastSyncAt) : "未同步")}</span>
            </div>
            ${renderDataSourceWizard({ source: card.source, monitorable: card.scopes })}
          </div>
          <div class="data-source-actions">
            <button class="btn primary" type="button" data-tab-jump="integrations">去集成中心</button>
            ${card.source ? `<button class="btn small" type="button" data-source-status="${escapeHtml(card.source.id)}" data-status="${card.source.status === "paused" ? "connected" : "paused"}" ${busy ? "disabled" : ""}>${card.source.status === "paused" ? "启用" : "暂停"}</button>` : ""}
          </div>
        </article>
      `).join("")}
    </div>
  `;
  /*
  const douyin = dataSources.find((source) => source.type === "douyin") || null;
  const table = dataSources.find((source) => source.type === "table") || null;
  const webhook = dataSources.find((source) => source.type === "webhook") || null;
  const sampleCsv = [
    "鏍囬,璇存槑,璇佹嵁,涓ラ噸绋嬪害,鎸囨爣,鏁板€?鍩哄噯,鏃堕棿",
    "鏂板宸瘎闆嗕腑鍦ㄥ彂璐ф椂鏁?鏂板4鏉′綆鍒嗚瘎浠峰叧閿瘝涓哄彂璐ф參鍜屽鏈嶆湭鍥炲,badReviews=4,high,badReviews,4,1,",
    "楂樻剰鍚戠嚎绱㈣秴杩?4灏忔椂鏈窡杩?3涓暀璧勭嚎绱㈡病鏈夊鏈嶈窡杩涜褰?overdueLeads=3,high,overdueLeads,3,0,",
  ].join("\n");
  const tableCsv = [
    "鏍囬,璇存槑,璇佹嵁,涓ラ噸绋嬪害,鎸囨爣,鏁板€?鍩哄噯,鏃堕棿",
    "鎶ヤ环浣庝簬鎴愭湰绾?瀹㈡埛A鎶ヤ环浣庝簬鏈€浣庢瘺鍒╄姹?price=880 baseline=1200,high,price,880,1200,",
    "搴撳瓨浣庝簬瀹夊叏绾?SKU-1001 褰撳墠搴撳瓨鍙墿 3 浠?stock=3 baseline=20,medium,stock,3,20,",
  ].join("\n");
  const cards = [
    {
      type: "douyin",
      source: douyin,
      title: "鎶栭煶鍟嗘埛鍚庡彴",
      description: douyin && isOperationalDataSource(douyin)
        ? `Connected ${douyin.accountName || douyin.name || "Douyin account"}; current mode: ${douyin.mode || "csv_import"}.`
        : douyin
          ? "Douyin configuration exists, but real authorization or imported CSV data is still missing."
          : "After connection, Watch Mission can scan orders, comments, refunds, leads, and private-message signals.",
      button: douyin ? "Reconnect" : "Connect Douyin account",
      scopes: ["orders", "comments", "refunds", "leads", "messages"],
      monitorable: ["璁㈠崟寮傚父", "閫€娆剧巼", "鏂板宸瘎", "绾跨储鏈窡杩?", "鎴愪氦涓嬮檷", "绉佷俊鍝嶅簲"],
      sample: sampleCsv,
      importLabel: "瀵煎叆鎶栭煶 CSV / 琛ㄦ牸鏁版嵁",
    },
    {
      type: "table",
      source: table,
      title: "Excel / CSV 涓氬姟琛?",
      description: table ? `Connected ${table.accountName || table.name || "business table"}; order, quote, inventory, and customer tables can be imported.` : "For customers without an open API: paste Excel/CSV data and Code Agent turns it into monitorable signals.",
      button: table ? "閲嶆柊杩炴帴" : "杩炴帴琛ㄦ牸鏁版嵁婧?",
      scopes: ["orders", "customers", "prices", "inventory"],
      monitorable: ["璁㈠崟閲戦", "鎶ヤ环姣涘埄", "搴撳瓨瀹夊叏绾?", "瀹㈡埛鏈窡杩?", "瀹℃壒鐘舵€?", "寮傚父澶囨敞"],
      sample: tableCsv,
      importLabel: "瀵煎叆 Excel / CSV 涓氬姟琛?",
    },
    {
      type: "webhook",
      source: webhook,
      title: "涓氬姟浜嬩欢鎺ユ敹鍣?",
      description: webhook ? "Event receiver URL generated; CRM, forms, or order systems can push abnormal events here." : "For customers with systems but no plugin: generate a receiver URL for external event push.",
      button: webhook ? "閲嶆柊鐢熸垚" : "鍒涘缓浜嬩欢鎺ユ敹鍣?",
      scopes: ["events", "signals"],
      monitorable: ["CRM 浜嬩欢", "琛ㄥ崟鎻愪氦", "璁㈠崟鍛婅", "閫€娆惧憡璀?", "瀹㈡湇瓒呮椂", "绯荤粺寮傚父"],
    },
  ];
  const connectedCount = cards.filter((card) => card.source && isOperationalDataSource(card.source)).length;
  const renderCard = (card) => {
    const source = card.source;
    const ready = source && isOperationalDataSource(source);
    const statusText = ready ? "宸插彲鐢ㄤ簬鐩戞帶" : source ? "闇€琛ュ厖閰嶇疆" : "鏈繛鎺?";
    const signals = source?.signals || [];
    const webhookUrl = source?.webhookPath ? `${window.location.origin}${source.webhookPath}` : "";
    return `
      <article class="data-source-card ${ready ? "connected" : "blocked"}">
        <span class="data-source-platform-icon">${renderDataSourceIcon(card.type)}</span>
        <div class="data-source-main">
          <strong>${escapeHtml(card.title)}</strong>
          <p>${ready ? "CEO 宸插彲璋冪敤杩欎釜鏁版嵁婧愬垱寤虹洃鎺т换鍔°€?" : "鐐瑰嚮杩炴帴锛屾垨鍏堝鍏?CSV 鏍蜂緥璺戦€氥€?"}</p>
          <div class="data-source-meta">
            <span>鐘舵€?"${statusText}</span>
            <span>淇″彿 ${signals.length || 0} 鏉?/span>
            <span>鏈€杩戝悓姝?"${source?.lastSyncAt ? formatTime(source.lastSyncAt) : "鏈悓姝?"}</span>
          </div>
          ${renderDataSourceWizard(card)}
          ${webhookUrl ? `<code class="source-endpoint">${escapeHtml(webhookUrl)}</code>` : ""}
        </div>
        <div class="data-source-actions">
          <button class="btn primary" type="button" data-connect-source="${escapeHtml(card.type)}" ${busy ? "disabled" : ""}>${escapeHtml(card.button)}</button>
          ${source ? `<button class="btn" type="button" data-sync-source="${escapeHtml(source.id)}" ${busy ? "disabled" : ""}>娴嬭瘯杩炴帴</button>` : ""}
          ${card.sample ? `<button class="btn small" type="button" data-sample-csv="${escapeHtml(card.type)}" ${busy ? "disabled" : ""}>涓嬭浇绀轰緥 CSV</button>` : ""}
          ${source ? `<button class="btn small" type="button" data-source-status="${escapeHtml(source.id)}" data-status="${source.status === "paused" ? "connected" : "paused"}" ${busy ? "disabled" : ""}>${source.status === "paused" ? "鍚敤" : "鏆傚仠"}</button>` : ""}
        </div>
      </article>
      ${source && card.sample ? `
        <details class="data-source-import">
          <summary>楂樼骇锛氬鍏?CSV / 琛ㄦ牸鏍蜂緥</summary>
          <textarea class="field" data-source-import="${escapeHtml(source.id)}" placeholder="${escapeHtml(card.sample)}"></textarea>
          <div class="profile-action-row">
            <button class="btn small primary" type="button" data-import-source="${escapeHtml(source.id)}" ${busy ? "disabled" : ""}>瀵煎叆淇″彿</button>
            <span>缁?Craft 娴嬭瘯鐩戞帶鐢紱鑰佹澘鏃ュ父鍙渶瑕佸湪 CEO 宸ヤ綔鍙拌闇€姹傘€?/span>
          </div>
        </details>
      ` : ""}
    `;
  };
  return `
    <div class="settings-section data-source-center">
      <div class="data-source-head">
        <div>
          <h4>鏁版嵁婧愭巿鏉?/h4>
          <p>鑰佹澘鍙渶瑕佽繛鎺ヤ笟鍔¤处鍙凤紱Code Agent 璐熻矗杩炴帴鍣紝Craft Agent 瀹氭椂鎵弿骞跺舰鎴愪竴灞忎俊鍙枫€?/p>
        </div>
        <span class="badge ${connectedCount ? "ok" : "warn"}">${connectedCount}/${cards.length} connected</span>
      </div>
      ${cards.map(renderCard).join("")}
    </div>
  `;
  */
}

function renderCapabilityStatus(profile) {
  const deployment = profile.deployment || {};
  const email = profile.email || {};
  const notifications = profile.notifications || {};
  const signature = profile.signature || {};
  const watermark = profile.watermark || {};
  const douyinMessaging = profile.douyinMessaging || {};
  const douyinReady = (state?.dataSources || []).some((source) => source.type === "douyin" && source.status === "connected");
  const tableReady = (state?.dataSources || []).some((source) => source.type === "table" && source.status === "connected");
  const webhookReady = (state?.dataSources || []).some((source) => source.type === "webhook" && source.status === "connected");
  const deploymentReady = Boolean(state?.deploymentTargets?.selectedReady);
  const deploymentTarget = (state?.deploymentTargets?.targets || []).find((item) => item.id === state?.deploymentTargets?.selected);
  const emailReady = email.enabled && email.smtpHost && email.username && email.smtpPassword;
  const notificationReady = notifications.enabled && notifications.webhookUrl;
  const scanIntervalText = formatScanInterval(email.scanIntervalMinutes);
  return `
    <div class="capability-list">
      <div class="capability-card ${deploymentReady ? "ready" : "blocked"}">
        <strong>Public deployment</strong>
        <p>${deploymentReady ? `${deploymentTarget?.label || "Selected provider"} is ready for public publishing.` : "Choose and configure a company server, Vercel, Netlify, or Cloudflare."}</p>
      </div>
      <div class="capability-card ${emailReady ? "ready" : "blocked"}">
        <strong>Email tools</strong>
        <p>${emailReady ? `Can send mail as ${email.username}; scan interval ${scanIntervalText}.` : `Missing SMTP, mailbox account, or authorization code; scan interval ${scanIntervalText}.`}</p>
      </div>
      <div class="capability-card ${douyinReady ? "ready" : "blocked"}">
        <strong>Douyin data source</strong>
        <p>${douyinReady ? "Craft Agent can turn Douyin merchant data into Watch Mission signals." : "Douyin merchant backend is not connected; CSV import can be used first."}</p>
      </div>
      <div class="capability-card ${douyinMessaging.enabled !== false ? "ready" : "blocked"}">
        <strong>Douyin message assistant</strong>
        <p>${douyinMessaging.enabled !== false ? "Semi-automatic personal-account replies: paste a message, generate a suggested reply, and send after human confirmation." : "Disabled; enable it before generating private-message reply suggestions."}</p>
      </div>
      <div class="capability-card ${tableReady ? "ready" : "blocked"}">
        <strong>Table data source</strong>
        <p>${tableReady ? "Order, quote, inventory, and similar tables can be scanned by Watch Mission." : "Use existing Excel/CSV first, then upgrade to API later."}</p>
      </div>
      <div class="capability-card ${webhookReady ? "ready" : "blocked"}">
        <strong>Business event receiver</strong>
        <p>${webhookReady ? "Third-party systems can push events to Craft Agent." : "Creating this generates a business event receiver URL."}</p>
      </div>
      <div class="capability-card ${notificationReady ? "ready" : "blocked"}">
        <strong>Report push</strong>
        <p>${notificationReady ? `Watch Report will be pushed through ${notifications.provider || "enterprise messaging"}.` : "No enterprise messaging bot configured; reports stay in the workspace first."}</p>
      </div>
      <div class="capability-card ${signature.enabled && signature.imagePath ? "ready" : "blocked"}">
        <strong>Electronic signature</strong>
        <p>${signature.enabled && signature.imagePath ? "Document Agent can use the signature image after confirmation." : "Enable signature and provide an image path."}</p>
      </div>
      <div class="capability-card ${watermark.enabled && watermark.text ? "ready" : "blocked"}">
        <strong>Document watermark</strong>
        <p>${watermark.enabled && watermark.text ? `Default watermark: ${escapeHtml(watermark.text)}` : "Enable watermark and provide watermark text."}</p>
      </div>
    </div>
  `;
}

function bindCommonEvents() {
  document.querySelectorAll("[data-config-skill]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const skillId = button.dataset.configSkill;
      if (!skillId) return;
      const integrationNode = button.closest("[data-plugin-id]");
      const integrationPlugin = integrationNode ? integrationPluginFromId(integrationNode.dataset.pluginId || "") : null;
      const demand = integrationPlugin
        ? getIntegrationMissionDemand(
            buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []),
            getIntegrationWorkbenchPlacements(buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || [])),
          )
        : null;
      if (integrationPlugin && demand?.mission?.id && demand.matchedPluginIds.includes(integrationPlugin.id)) {
        integrationPendingResume = {
          missionId: demand.mission.id,
          pluginId: integrationPlugin.id,
          capabilityIds: demand.requestedCapabilities,
        };
      }
      const definition = getSkillConfigDefinition(skillId);
      if (integrationPlugin) {
        openIntegrationPluginConfiguration(integrationPlugin);
      } else {
        skillConfigModal = {
          skillId,
          origin: "settings",
          statusText: definition.statusText || (definition.builtIn
            ? "这是系统内置能力，无需填写第三方授权。"
            : "填写配置后保存，系统会自动检查连接。"),
          statusTone: definition.builtIn ? "ok" : "warn",
        };
      }
      accountMenuOpen = false;
      render();
      if (integrationPlugin && !integrationPlugin.systemFoundation && !integrationPlugin.ready) {
        void startIntegrationConnection(skillId);
      }
    });
  });
  bindCeoAssistantEvents();
  document.getElementById("sidebarToggle")?.addEventListener("click", () => {
    sidebarCollapsed = !sidebarCollapsed;
    localStorage.setItem("sidebarCollapsed", String(sidebarCollapsed));
    render();
  });
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      accountMenuOpen = false;
      activeTab = normalizeAppTab(button.dataset.tab);
      render();
    });
  });
  document.querySelectorAll("[data-tab-jump]").forEach((button) => {
    button.addEventListener("click", async () => {
      accountMenuOpen = false;
      if (button.dataset.settingsSectionJump) {
        settingsSection = button.dataset.settingsSectionJump;
        localStorage.setItem("settingsSection", settingsSection);
      }
      activeTab = normalizeAppTab(button.dataset.tabJump);
      render();
    });
  });
  document.querySelectorAll("[data-mission-blocker-action]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const action = button.dataset.missionBlockerAction || "review_plan";
      const missionId = button.dataset.missionId || selectedMissionId || "";
      const target = button.dataset.blockerTarget || "";
      const description = button.dataset.blockerDescription || "";
      const mission = getMissionById(missionId)
        || (ceoPlanPreviewMission?.id === missionId ? ceoPlanPreviewMission : null);
      if (missionId && getMissionById(missionId)) setCeoDraftConversationMode(false, missionId);
      if (action === "retry_dispatch") {
        if (busy || !missionId) return;
        busy = true;
        missionBlockerActionInFlight = `${missionId}:retry_dispatch`;
        setCeoAssistantMessage("我会保留当前计划和已创建的团队，只把完整任务合同按安全分块重新下发。");
        render();
        try {
          const payload = await api(`/api/missions/${encodeURIComponent(missionId)}/agentteams/retry`, {
            method: "POST",
            body: JSON.stringify({ transport: "matrix_chunks" }),
          });
          updateFromPayload(payload);
          setCeoAssistantMessage("任务合同已重新下发，多 Agent 团队将从当前 Mission 继续执行。");
        } catch (error) {
          setCeoAssistantMessage(`重新下发失败：${error.message || "运行时暂未接受任务"}。当前任务保持停止，不会伪装为执行中。`);
        } finally {
          busy = false;
          missionBlockerActionInFlight = "";
          render();
        }
        return;
      }
      if (action === "focus_input") {
        const missionTitle = mission?.title || getMissionPlan(mission || {})?.missionTitle || "当前会话";
        const originalRequest = getActiveMissionRequest(mission || {}) || mission?.founderInput || mission?.goal || "";
        ceoPlanPreviewMission = null;
        ceoBlueprintModal = false;
        missionDetailModal = null;
        ceoDraftIsNew = false;
        setCeoInputContext({
          kind: "mission_clarification",
          missionId,
          label: "补充信息",
          description: description || target || "任务所需信息",
          target,
          missionTitle,
          originalRequest,
        });
        setCeoPromptDraft("");
        setCeoAssistantMessage("请在黄色“补充信息”标签后直接填写你掌握的新事实。你也可以删除标签，改为纠正我的理解或提出其他要求。");
        activeTab = "ceo";
        render();
        window.setTimeout(() => {
          const input = document.querySelector('#missionForm textarea[name="prompt"]');
          if (!input) return;
          input.focus();
        }, 0);
        return;
      }
      if (action === "open_connector") {
        const plugin = integrationPluginFromId(target)
          || buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || [])
            .find((item) => item.skillId === target || item.configId === target);
        if (plugin && openIntegrationPluginConfiguration(plugin, mission)) {
          integrationWorkbenchNotice = {
            tone: "working",
            title: `当前任务需要 ${plugin.name}`,
            message: description || "完成这个具体连接后，系统会自动检测并恢复原任务。",
          };
          render();
          return;
        }
        activeTab = "integrations";
        integrationWorkbenchNotice = {
          tone: "warning",
          title: "没有找到精确连接器",
          message: `请在能力库中查找：${target || description || "当前任务所需能力"}。系统没有替你打开无关配置。`,
        };
        render();
        return;
      }
      if (action === "open_profile") {
        profileConfigModal = { section: target || "overview", origin: "mission_blocker", missionId };
        render();
        return;
      }
      if (action === "open_settings") {
        settingsSection = target || "permissions";
        localStorage.setItem("settingsSection", settingsSection);
        activeTab = "settings";
        render();
        return;
      }
      if (action === "open_approval") {
        activeTab = "ceo";
        requestCeoOpsDrawer("approval", { automatic: false, renderNow: false });
        render();
        return;
      }
      if (action === "open_integrations_fallback") {
        activeTab = "integrations";
        integrationWorkbenchNotice = {
          tone: "warning",
          title: "需要确认具体能力",
          message: description || target || "当前任务的配置项没有对应到已登记连接器，请查看任务详情。",
        };
        render();
        return;
      }
      if (action === "open_marketplace") {
        const entry = marketplaceEntryForTarget(target || description);
        skillMarketplaceQuery = entry ? "" : String(target || "").replace(/_/g, " ");
        skillMarketplaceFilter = "all";
        skillMarketplaceSelectedId = entry?.id || "";
        localStorage.setItem("skillMarketplaceQuery", skillMarketplaceQuery);
        localStorage.setItem("skillMarketplaceFilter", skillMarketplaceFilter);
        if (skillMarketplaceSelectedId) localStorage.setItem("skillMarketplaceSelectedId", skillMarketplaceSelectedId);
        else localStorage.removeItem("skillMarketplaceSelectedId");
        skillMarketplaceOpen = true;
        render();
        return;
      }
      missionDetailModal = { missionId, type: "plan" };
      render();
    });
  });
  document.querySelectorAll("[data-open-ceo-deliverables]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const missionId = button.dataset.openCeoDeliverables || "";
      if (missionId) selectedMissionId = missionId;
      ceoPlanPreviewMission = null;
      activeTab = "ceo";
      requestCeoOpsDrawer("deliverables", { automatic: false, renderNow: true });
    });
  });
  document.querySelector("[data-account-menu-toggle]")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    accountMenuOpen = !accountMenuOpen;
    render();
  });
  document.querySelectorAll("[data-account-menu-view]").forEach((button) => {
    button.addEventListener("click", () => {
      accountMenuOpen = false;
      activeTab = normalizeAppTab(button.dataset.accountMenuView);
      render();
    });
  });
  document.querySelectorAll("[data-mission-permission-decision]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const missionId = button.dataset.missionPermissionDecision || "";
      const permissionId = button.dataset.permissionId || "";
      const status = button.dataset.status || "approved";
      busy = true;
      setCeoAssistantMessage(status === "approved"
        ? "收到。本次权限只用于当前 Mission；我会从刚才的阻塞点继续，不会重新规划或丢失上下文。"
        : "收到。本次权限未授予，原 Mission 会保留在当前阻塞点。你之后仍可以重新确认或调整任务。");
      render();
      let resumeNow = false;
      try {
        const payload = await api(`/api/missions/${encodeURIComponent(missionId)}/permissions/${encodeURIComponent(permissionId)}/decision`, {
          method: "POST",
          body: JSON.stringify({
            action: status,
            decidedBy: "founder_from_ceo_permission_card",
          }),
        });
        updateFromPayload(payload);
        resumeNow = status === "approved" && payload.resumeReady === true;
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
      if (resumeNow) {
        window.setTimeout(() => {
          void runMissionSequentially(missionId, { resumedFromPermission: true });
        }, 0);
      }
    });
  });
  document.querySelectorAll("[data-skill-approval-decision]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const approvalId = button.dataset.skillApprovalDecision || "";
      const status = button.dataset.status || "approved";
      busy = true;
      setCeoAssistantMessage(status === "approved" ? "收到，我会启用这个能力，完成后继续执行刚才的任务。" : "收到，我不会启用这个能力。本次任务会保持阻塞，直到你重新确认或改用其他方案。");
      render();
      try {
        updateFromPayload(
          await api("/api/skills/install-approval/approve", {
            method: "POST",
            body: JSON.stringify({
              approvalId,
              status,
              approvedBy: "founder_from_ceo_floating_card",
            }),
          }),
        );
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelector("[data-remove-ceo-input-context]")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setCeoInputContext(null);
    setCeoAssistantMessage("已取消“补充信息”标记。你现在可以直接纠正我的理解、改变处理方向，或输入普通指令。");
    render();
    window.setTimeout(() => document.querySelector('#missionForm textarea[name="prompt"]')?.focus(), 0);
  });
  document.querySelectorAll("[data-ceo-deployment-choice]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const provider = button.dataset.ceoDeploymentChoice || "";
      const pendingChoice = getPendingDeploymentChoice();
      const prompt = pendingChoice?.prompt || "";
      let resumeNow = false;
      busy = true;
      setCeoAssistantMessage("收到，我会按你选择的发布方式继续；如果缺少授权，会先请你完成配置。");
      render();
      try {
        const payload = await api("/api/deployment/choice", {
          method: "POST",
          body: JSON.stringify({ provider }),
        });
        updateFromPayload(payload);
        ceoDeploymentDecision = payload.deploymentDecision || {
          provider,
          explicitlyConfirmed: true,
          confirmedAt: new Date().toISOString(),
        };
        if (payload.needsConfig) {
          ceoDeploymentResumePrompt = prompt;
          profileConfigModal = { section: "deployment" };
        } else {
          ceoDeploymentResumePrompt = "";
          resumeNow = Boolean(prompt);
        }
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
      if (resumeNow) {
        window.setTimeout(() => {
          void resumeCeoPromptAfterDeploymentChoice(prompt, provider);
        }, 0);
      }
    });
  });
  document.querySelectorAll("[data-open-pricing]").forEach((button) => {
    button.addEventListener("click", () => {
      accountMenuOpen = false;
      pricingModal = {
        selectedPlan: getCurrentPlanId(),
        selectedProvider: state.billingGateway?.mainlandPayments?.preferred || state.billingGateway?.provider?.provider || "alipay",
        notice: "",
      };
      render();
    });
  });
  document.querySelectorAll("[data-pricing-provider]").forEach((button) => {
    button.addEventListener("click", () => {
      pricingModal = {
        ...(pricingModal || {}),
        selectedPlan: pricingModal?.selectedPlan || getCurrentPlanId(),
        selectedProvider: button.dataset.pricingProvider || "alipay",
        notice: pricingModal?.notice || "",
      };
      render();
    });
  });
  document.querySelectorAll("[data-pricing-plan]").forEach((button) => {
    button.addEventListener("click", async () => {
      const planId = button.dataset.pricingPlan || "";
      const plan = pricingPlans.find((item) => item.id === planId);
      if (!plan) return;
      const currentPlanId = getCurrentPlanId();
      if (planId === currentPlanId) {
        pricingModal = {
          selectedPlan: planId,
          notice: `你当前正在使用 ${plan.name}。`,
        };
        render();
        return;
      }
      if (planId === "enterprise") {
        pricingModal = {
          selectedPlan: planId,
          notice: "Enterprise 需要专属部署和商务确认，请联系销售开通。",
        };
        render();
        return;
      }
      pricingModal = {
        selectedPlan: planId,
        selectedProvider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
        notice: `正在创建 ${plan.name} 支付订单...`,
      };
      render();
      try {
        const result = await api("/api/billing/checkout", {
          method: "POST",
          body: JSON.stringify({
            plan: planId,
            provider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
            email: state.accountControl?.account?.email || "",
          }),
        });
        mergeControlPlanePayload(result);
        const checkoutUrl = result.checkout?.checkoutUrl || "";
        const qrImageDataUrl = result.checkout?.qrImageDataUrl || "";
        const orderId = result.checkout?.id || "";
        pricingModal = {
          selectedPlan: planId,
          selectedProvider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
          orderId,
          checkoutUrl,
          qrImageDataUrl,
          notice: qrImageDataUrl
            ? "正在等待付款。支付完成后系统会自动确认，请勿重复付款。"
            : "支付订单已创建，但二维码暂未生成，请稍后重试。",
          noticeTone: qrImageDataUrl ? "info" : "warning",
        };
        render();
        startPricingOrderPolling(orderId, plan.name);
        return;
      } catch (error) {
        const missing = error.details?.missing?.length ? ` 缺少：${error.details.missing.join(", ")}` : "";
        pricingModal = {
          selectedPlan: planId,
          selectedProvider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
          notice: `${error.message || "支付订单创建失败。"}${missing}`,
        };
      }
      render();
      return;
    });
  });
  document.querySelectorAll("[data-pricing-reset-payment]").forEach((button) => {
    button.addEventListener("click", () => {
      stopPricingOrderPolling();
      pricingModal = {
        selectedPlan: pricingModal?.selectedPlan || getCurrentPlanId(),
        selectedProvider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
        orderId: "",
        checkoutUrl: "",
        qrImageDataUrl: "",
        notice: "已保留原支付订单。若未付款，可以重新选择套餐；若已经付款，请勿重复支付。",
        noticeTone: "warning",
      };
      render();
    });
  });
  document.querySelectorAll("[data-account-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.accountAction || "";
      if (action === "login") {
        authModal = {
          step: "email",
          email: state.profile?.email?.username || "",
          notice: "",
        };
        render();
        return;
      }
      button.disabled = true;
      try {
        if (action !== "bind-device") return;
        const result = await bindCurrentAccountDevice();
        mergeControlPlanePayload(result);
      } catch (error) {
        pricingModal = {
          selectedPlan: getCurrentPlanId(),
          notice: formatAccountControlError(error),
        };
      }
      render();
    });
  });
  document.querySelectorAll("[data-toggle-ceo-history-drawer]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      missionHistoryDrawerOpen = !missionHistoryDrawerOpen;
      if (missionHistoryDrawerOpen) {
        ceoOpsDrawer = "";
        ceoOpsDrawers = [];
        localStorage.setItem("ceoOpsDrawer", "");
        localStorage.setItem("ceoOpsDrawers", "[]");
      }
      localStorage.setItem("missionHistoryDrawerOpen", String(missionHistoryDrawerOpen));
      render();
    });
  });
  document.querySelectorAll("[data-toggle-ceo-ops-drawer]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = button.dataset.toggleCeoOpsDrawer || "";
      if (!next) return;
      if (ceoOpsDrawers.includes(next)) {
        closeCeoOpsDrawer(next);
        return;
      }
      requestCeoOpsDrawer(next, { automatic: false, renderNow: true });
    });
  });
  document.querySelectorAll("[data-close-ceo-ops-drawer]").forEach((button) => {
    button.addEventListener("click", () => {
      const drawerId = button.dataset.closeCeoOpsDrawer || "";
      closeCeoOpsDrawer(drawerId);
    });
  });
  document.querySelectorAll("[data-history-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      setCeoDraftConversationMode(false, button.dataset.historyMission);
      if (ceoInputContext?.missionId !== selectedMissionId) setCeoInputContext(null);
      setCeoPromptDraft("");
      clearCeoAssistantDirectReply();
      ceoBlueprintPreview = null;
      ceoBlueprintError = "";
      ceoPlanPreviewMission = null;
      ceoOpsDrawer = "";
      ceoOpsDrawers = [];
      missionHistoryDrawerOpen = false;
      localStorage.setItem("ceoOpsDrawer", "");
      localStorage.setItem("ceoOpsDrawers", "[]");
      localStorage.setItem("missionHistoryDrawerOpen", "false");
      render();
    });
  });
  document.querySelectorAll("[data-open-profile-section]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const section = button.dataset.openProfileSection || "overview";
      const integrationNode = button.closest("[data-plugin-id]");
      const integrationPlugin = integrationNode ? integrationPluginFromId(integrationNode.dataset.pluginId || "") : null;
      const demand = integrationPlugin
        ? getIntegrationMissionDemand(
            buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []),
            getIntegrationWorkbenchPlacements(buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || [])),
          )
        : null;
      if (integrationPlugin && demand?.mission?.id && demand.matchedPluginIds.includes(integrationPlugin.id)) {
        integrationPendingResume = {
          missionId: demand.mission.id,
          pluginId: integrationPlugin.id,
          capabilityIds: demand.requestedCapabilities,
        };
      }
      profileConfigModal = {
        section: section === "overview" ? "identity" : section,
        origin: integrationPlugin ? "integration" : "settings",
      };
      accountMenuOpen = false;
      render();
    });
  });
  document.querySelectorAll("[data-open-mission-detail]").forEach((button) => {
    button.addEventListener("click", () => {
      missionDetailModal = {
        missionId: button.dataset.missionId || selectedMissionId,
        type: button.dataset.openMissionDetail || "plan",
      };
      render();
    });
  });
  document.querySelectorAll("[data-office-agent]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectedOfficeAgentId = button.dataset.officeAgent || "";
      render();
    });
  });
  document.querySelectorAll("[data-ceo-workspace-view]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      const nextView = button.dataset.ceoWorkspaceView || "organization";
      if (nextView === getCeoWorkspaceView()) return;
      persistCeoWorkspaceView(nextView);
      selectedOfficeAgentId = "";
      render({ preserveCeoScroll: true });
    });
  });
  document.querySelectorAll("[data-close-office-agent-inspector]").forEach((element) => {
    element.addEventListener("click", () => {
      selectedOfficeAgentId = "";
      render();
    });
  });
  document.querySelector("[data-office-agent-inspector-backdrop]")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    selectedOfficeAgentId = "";
    render();
  });
  document.querySelectorAll("[data-page-scope]").forEach((button) => {
    button.addEventListener("click", () => {
      const scope = button.dataset.pageScope;
      const action = button.dataset.pageAction;
      if (!scope || !(scope in runPages)) return;
      runPages[scope] += action === "next" ? 1 : -1;
      render();
    });
  });
  document.getElementById("operationGuide")?.addEventListener("click", () => {
    guideModal = true;
    render();
  });
  document.getElementById("exportJson")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ai-workflow-state.json";
    a.click();
    URL.revokeObjectURL(url);
  });
  document.querySelectorAll("[data-readme-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      void openReadmeModal(button.dataset.readmeMission);
    });
  });
  document.querySelectorAll("[data-open-video-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      openVideoModal(button.dataset.openVideoMission);
    });
  });
  document.querySelectorAll("[data-document-markdown-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      void openDocumentMarkdownModal(button.dataset.documentMarkdownMission, button.dataset.documentMarkdownPath);
    });
  });
  document.querySelectorAll("[data-manifest-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      void openManifestModal(button.dataset.manifestMission, button.dataset.manifestPath);
    });
  });
  document.querySelectorAll("[data-open-capability-report]").forEach((button) => {
    button.addEventListener("click", () => {
      void openCapabilityReportModal(button.dataset.toolRunId || "", button.dataset.reportPath || "");
    });
  });
  document.querySelectorAll("[data-approve-send]").forEach((button) => {
    button.addEventListener("click", async () => {
      const missionId = button.dataset.approveSend;
      if (!missionId || busy) return;
      if (!confirm("确认使用集成中心邮箱发送这份交付文件？")) return;
      busy = true;
      render();
      try {
        updateFromPayload(await api(`/api/missions/${missionId}/approve-send`, { method: "POST" }));
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-auth-send-code]").forEach((button) => {
    button.addEventListener("click", async () => {
      const email = document.getElementById("authEmail")?.value?.trim() || "";
      if (!email) {
        authModal = { ...(authModal || {}), step: "email", notice: "请先填写邮箱地址。" };
        render();
        return;
      }
      authModal = { ...(authModal || {}), step: "email", email, busy: true, notice: "正在发送验证码..." };
      render();
      try {
        const result = await api("/api/auth/request-code", {
          method: "POST",
          body: JSON.stringify({ email }),
        });
        mergeControlPlanePayload(result);
        authModal = {
          step: "code",
          email,
          challengeId: result.challenge?.id || "",
          emailMasked: result.challenge?.emailMasked || email,
          notice: "验证码已发送，请检查邮箱。",
        };
      } catch (error) {
        const missing = error.details?.missing?.length ? ` 缺少：${error.details.missing.join(", ")}` : "";
        authModal = { step: "email", email, notice: `${error.message || "验证码发送失败。"}${missing}` };
      }
      render();
    });
  });
  document.querySelectorAll("[data-auth-verify-code]").forEach((button) => {
    button.addEventListener("click", async () => {
      const code = document.getElementById("authCode")?.value?.trim() || "";
      if (!code) {
        authModal = { ...(authModal || {}), notice: "请输入验证码。" };
        render();
        return;
      }
      authModal = { ...(authModal || {}), busy: true, notice: "正在验证登录..." };
      render();
      try {
        const result = await api("/api/auth/verify-code", {
          method: "POST",
          body: JSON.stringify({ challengeId: authModal?.challengeId || "", code, device: buildClientDevicePayload() }),
        });
        clearAccountLogoutOverride();
        mergeControlPlanePayload(result);
        try {
          if (result.accountControl?.device?.status !== "bound") {
            await bindCurrentAccountDevice();
          }
          authModal = null;
          await loadState();
        } catch (bindError) {
          authModal = null;
          pricingModal = {
            selectedPlan: getCurrentPlanId(),
            selectedProvider: state?.billingGateway?.mainlandPayments?.preferred || "alipay",
            notice: formatAccountControlError(bindError, "登录成功，但当前设备绑定失败，请稍后在账号菜单里重新绑定。"),
          };
          await loadState();
        }
      } catch (error) {
        authModal = { ...(authModal || {}), busy: false, notice: formatAccountControlError(error, "验证码验证失败。") };
      }
      render();
    });
  });
  document.querySelector(".modal-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.currentTarget.classList.contains("pricing-backdrop")) return;
    readmeModal = null;
    manifestModal = null;
    capabilityReportModal = null;
    videoModal = null;
    skillConfigModal = null;
    profileConfigModal = null;
    integrationPendingResume = null;
    clearCustomerServiceConnectionPolling();
    customerServiceChannelModal = null;
    customerServiceStoreModal = null;
    customerServiceKnowledgeModal = null;
    stopPricingOrderPolling();
    pricingModal = null;
    watchSignalsModal = null;
    missionDetailModal = null;
    ceoBlueprintModal = false;
    guideModal = false;
    render();
  });
  document.querySelector(".readme-modal [data-close-readme]")?.addEventListener("click", () => {
    readmeModal = null;
    render();
  });
  document.querySelector(".readme-modal [data-close-video]")?.addEventListener("click", () => {
    videoModal = null;
    render();
  });
  document.querySelectorAll("[data-close-pricing]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("pricing-backdrop") && event.target !== event.currentTarget) return;
      stopPricingOrderPolling();
      pricingModal = null;
      render();
    });
  });
  document.querySelectorAll("[data-close-auth]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("pricing-backdrop") && event.target !== event.currentTarget) return;
      startupAuthPromptDismissed = true;
      sessionStorage.setItem("startupAuthPromptDismissed", "true");
      authModal = null;
      render();
    });
  });
  document.querySelectorAll(".readme-modal [data-close-skill-config]").forEach((button) => {
    button.addEventListener("click", () => {
      skillConfigModal = null;
      integrationPendingResume = null;
      render();
    });
  });
  document.querySelectorAll(".readme-modal [data-close-profile-config]").forEach((button) => {
    button.addEventListener("click", () => {
      profileConfigModal = null;
      integrationPendingResume = null;
      render();
    });
  });
  document.querySelectorAll(".readme-modal [data-close-cs-channel-config]").forEach((button) => {
    button.addEventListener("click", () => {
      clearCustomerServiceConnectionPolling();
      customerServiceChannelModal = null;
      render();
    });
  });
  document.querySelectorAll("[data-close-cs-store-modal]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("modal-backdrop") && event.target !== event.currentTarget) return;
      customerServiceStoreModal = null;
      render();
    });
  });
  document.querySelectorAll("[data-close-cs-knowledge-modal]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("modal-backdrop") && event.target !== event.currentTarget) return;
      customerServiceKnowledgeModal = null;
      render();
    });
  });
  document.querySelector("[data-skill-config-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveSkillConfig(event.currentTarget);
  });
  document.querySelectorAll("[data-integration-connect-start]").forEach((button) => {
    button.addEventListener("click", () => {
      void startIntegrationConnection(button.dataset.integrationConnectStart || skillConfigModal?.skillId || "");
    });
  });
  document.querySelectorAll("[data-integration-connect-restart]").forEach((button) => {
    button.addEventListener("click", () => {
      void startIntegrationConnection(button.dataset.integrationConnectRestart || skillConfigModal?.skillId || "");
    });
  });
  document.querySelector("[data-integration-connect-config]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitIntegrationConnectionConfiguration(event.currentTarget);
  });
  document.querySelector("[data-integration-connect-resources]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void selectIntegrationConnectionResources(event.currentTarget);
  });
  document.querySelectorAll("[data-integration-connect-verify]").forEach((button) => {
    button.addEventListener("click", () => {
      void verifyIntegrationConnection(button.dataset.integrationConnectVerify || skillConfigModal?.session?.id || "");
    });
  });
  document.querySelector("[data-cs-channel-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveCustomerServiceChannelConfig(event.currentTarget);
  });
  document.querySelector("[data-cs-connect-start]")?.addEventListener("click", (event) => {
    void startCustomerServiceConnection(event.currentTarget.dataset.csConnectStart || customerServiceChannelModal?.platform || "");
  });
  document.querySelector("[data-cs-connect-restart]")?.addEventListener("click", (event) => {
    void startCustomerServiceConnection(event.currentTarget.dataset.csConnectRestart || customerServiceChannelModal?.platform || "", {
      storeId: customerServiceChannelModal?.session?.selectedStoreIds?.[0] || customerServiceChannelModal?.storeId || "",
    });
  });
  document.querySelector("[data-cs-connect-guide-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitCustomerServiceGuidedConnection(event.currentTarget);
  });
  document.querySelector("[data-cs-connect-store-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitCustomerServiceConnectionStores(event.currentTarget);
  });
  document.querySelectorAll("[data-cs-connect-verify]").forEach((button) => {
    button.addEventListener("click", () => {
      void verifyCustomerServiceConnection(button.dataset.csConnectVerify || customerServiceChannelModal?.session?.id || "");
    });
  });
  document.querySelector("[data-cs-connect-back]")?.addEventListener("click", () => {
    const currentSession = customerServiceChannelModal?.session;
    if (!currentSession) return;
    clearCustomerServiceConnectionPolling();
    customerServiceChannelModal = {
      ...(customerServiceChannelModal || {}),
      session: {
        ...currentSession,
        status: currentSession.strategy === "guided_setup" ? "guided_setup" : "awaiting_authorization",
        step: "authorize",
      },
      statusText: "",
    };
    render();
  });
  document.querySelectorAll("[data-cs-copy-value]").forEach((button) => {
    button.addEventListener("click", () => {
      void copyCustomerServiceConnectionValue(button);
    });
  });
  document.querySelector("[data-cs-wecom-sync]")?.addEventListener("click", (event) => {
    void syncCustomerServiceWecomMessages(event.currentTarget.dataset.csWecomSync || "wechat");
  });
  document.querySelector("[data-cs-store-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveCustomerServiceStore(event.currentTarget);
  });
  document.querySelector("[data-cs-store-platform]")?.addEventListener("change", (event) => {
    customerServiceStoreModal = {
      ...(customerServiceStoreModal || {}),
      platform: event.currentTarget.value || "douyin",
    };
    render();
  });
  document.querySelector("[data-cs-open-knowledge-page]")?.addEventListener("click", () => {
    const categoryId = customerServiceKnowledgeModal?.id || expandedCustomerKnowledge || "";
    customerServiceKnowledgeModal = null;
    knowledgeScope = "customerService";
    knowledgeCategoryFilter = categoryId;
    localStorage.setItem("knowledgeScope", knowledgeScope);
    localStorage.setItem("knowledgeCategoryFilter", knowledgeCategoryFilter);
    activeTab = "knowledge";
    render();
  });
  scheduleCustomerServiceConnectionPolling();
  document.querySelector(".readme-modal [data-close-manifest]")?.addEventListener("click", () => {
    manifestModal = null;
    render();
  });
  document.querySelector(".readme-modal [data-close-capability-report]")?.addEventListener("click", () => {
    capabilityReportModal = null;
    render();
  });
  document.querySelector(".readme-modal [data-close-guide]")?.addEventListener("click", () => {
    guideModal = false;
    render();
  });
  document.querySelectorAll("[data-help-command]").forEach((button) => {
    button.addEventListener("click", () => {
      const command = button.dataset.helpCommand || "";
      guideModal = false;
      activeTab = "ceo";
      render();
      const input = document.querySelector('#missionForm [name="prompt"]');
      if (input) {
        input.value = command;
        input.focus();
      }
    });
  });
  document.querySelectorAll("[data-help-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      guideModal = false;
      const section = button.dataset.helpSection || "";
      activeTab = section === "models" ? "settings" : (button.dataset.helpTab || "ceo");
      if (section === "models") {
        settingsSection = "models";
        localStorage.setItem("settingsSection", settingsSection);
      } else if (section) {
        profileSection = section;
        localStorage.setItem("profileSection", profileSection);
      }
      render();
    });
  });
  document.querySelectorAll("[data-help-customer-platform]").forEach((button) => {
    button.addEventListener("click", () => {
      const platformMap = { wecom: "wechat" };
      const platform = platformMap[button.dataset.helpCustomerPlatform] || button.dataset.helpCustomerPlatform || "wechat";
      guideModal = false;
      activeTab = "customerService";
      customerServiceChannelModal = { platform };
      render();
    });
  });
  document.querySelector(".readme-modal [data-close-watch-signals]")?.addEventListener("click", () => {
    watchSignalsModal = null;
    render();
  });
  document.querySelector(".readme-modal [data-close-mission-detail]")?.addEventListener("click", () => {
    missionDetailModal = null;
    render();
  });
  document.querySelector(".readme-modal [data-close-blueprint]")?.addEventListener("click", () => {
    ceoBlueprintModal = false;
    render();
  });
}

function bindCeoAssistantEvents() {
  const pet = document.querySelector("[data-ceo-assistant]");
  const handle = document.querySelector("[data-ceo-assistant-drag]");
  if (!pet || !handle) return;
  if (window.matchMedia("(max-width: 760px)").matches) {
    handle.addEventListener("click", () => {
      ceoAssistantMobileExpanded = !ceoAssistantMobileExpanded;
      pet.classList.toggle("mobile-expanded", ceoAssistantMobileExpanded);
      handle.setAttribute("aria-expanded", ceoAssistantMobileExpanded ? "true" : "false");
      handle.setAttribute("aria-label", ceoAssistantMobileExpanded ? "收起 CEO 小助手消息" : "打开 CEO 小助手消息");
    });
    return;
  }
  // The assistant can grow substantially when it needs owner input. Re-clamp the
  // saved drag position against its current rendered size so the message and its
  // action never end up below or outside the viewport. The fixed CEO composer is
  // also an interaction boundary: a blocker action must never cover its send row.
  const assistantRect = pet.getBoundingClientRect();
  const composerRect = document.querySelector(".pixel-ceo-command")?.getBoundingClientRect?.() || null;
  const safeBottom = composerRect?.top > 0
    ? Math.min(window.innerHeight - 8, composerRect.top - 12)
    : window.innerHeight - 8;
  const maxLeft = Math.max(8, window.innerWidth - assistantRect.width - 8);
  const maxTop = Math.max(76, safeBottom - assistantRect.height);
  const clampedPosition = {
    left: Math.max(8, Math.min(maxLeft, Number(ceoAssistantPosition.left) || assistantRect.left || 8)),
    top: Math.max(76, Math.min(maxTop, Number(ceoAssistantPosition.top) || assistantRect.top || 76)),
  };
  if (
    Math.abs(clampedPosition.left - ceoAssistantPosition.left) > 0.5
    || Math.abs(clampedPosition.top - ceoAssistantPosition.top) > 0.5
  ) {
    ceoAssistantPosition = clampedPosition;
    pet.style.left = `${Math.round(clampedPosition.left)}px`;
    pet.style.top = `${Math.round(clampedPosition.top)}px`;
    localStorage.setItem("ceoAssistantPosition", JSON.stringify({
      left: Math.round(clampedPosition.left),
      top: Math.round(clampedPosition.top),
    }));
  }
  handle.setAttribute("aria-label", "拖动 CEO 小助手");
  handle.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    const rect = pet.getBoundingClientRect();
    const dragComposerRect = document.querySelector(".pixel-ceo-command")?.getBoundingClientRect?.() || null;
    const dragSafeBottom = dragComposerRect?.top > 0
      ? Math.min(window.innerHeight - 8, dragComposerRect.top - 12)
      : window.innerHeight - 8;
    const dragMaxTop = Math.max(76, dragSafeBottom - rect.height);
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    const move = (moveEvent) => {
      const nextLeft = Math.max(8, Math.min(window.innerWidth - rect.width - 8, moveEvent.clientX - offsetX));
      const nextTop = Math.max(76, Math.min(dragMaxTop, moveEvent.clientY - offsetY));
      ceoAssistantPosition = { left: nextLeft, top: nextTop };
      pet.style.left = `${Math.round(nextLeft)}px`;
      pet.style.top = `${Math.round(nextTop)}px`;
    };
    const up = () => {
      localStorage.setItem("ceoAssistantPosition", JSON.stringify({
        left: Math.round(ceoAssistantPosition.left),
        top: Math.round(ceoAssistantPosition.top),
      }));
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  });
}

function bindTabEvents() {
  if (activeTab === "chat") bindChatEvents();
  if (activeTab === "ceo") bindCeoEvents();
  if (activeTab === "runs") bindRunEvents();
  if (activeTab === "tickets") bindTicketEvents();
  if (activeTab === "knowledge") bindKnowledgeEvents();
  if (activeTab === "eval") bindEvalEvents();
  if (activeTab === "deliveries") bindDeliveryEvents();
  if (activeTab === "customerService") bindCustomerServiceEvents();
  if (activeTab === "inbox") bindInboxEvents();
  if (activeTab === "watch") bindWatchEvents();
  if (activeTab === "integrations" || activeTab === "profile" || activeTab === "settings") bindProfileEvents();
}

function readFormValue(form, name) {
  return String(new FormData(form).get(name) || "").trim();
}

function readFormChecked(form, name) {
  return Boolean(form.querySelector(`[name="${name}"]`)?.checked);
}

function getScanIntervalParts(minutes) {
  const normalized = Math.max(1, Number(minutes || 5));
  if (normalized >= 60 && normalized % 60 === 0) {
    return {
      value: normalized / 60,
      unit: "hours",
    };
  }
  return {
    value: normalized,
    unit: "minutes",
  };
}

function formatScanInterval(minutes) {
  const interval = getScanIntervalParts(minutes);
  return interval.unit === "hours" ? `姣?"${interval.value} 灏忔椂` : `姣?"${interval.value} 鍒嗛挓`;
}

function readScanIntervalMinutes(form) {
  const value = Math.max(1, Number(readFormValue(form, "email.scanIntervalValue") || 5));
  const unit = readFormValue(form, "email.scanIntervalUnit");
  return unit === "hours" ? value * 60 : value;
}

function buildProfilePayload(form) {
  const existing = getProfile();
  const deployment = existing.deployment || {};
  const email = existing.email || {};
  const notifications = existing.notifications || {};
  const douyinMessaging = existing.douyinMessaging || {};
  const signature = existing.signature || {};
  const watermark = existing.watermark || {};
  const approvalPolicy = existing.approvalPolicy || {};
  const preferences = existing.preferences || {};
  const integrations = existing.integrations || {};
  const has = (name) => Boolean(form.querySelector(`[name="${name}"]`));
  const value = (name, fallback = "") => (has(name) ? readFormValue(form, name) : fallback);
  const checked = (name, fallback = false) => (has(name) ? readFormChecked(form, name) : Boolean(fallback));
  return {
    ...existing,
    ownerName: value("ownerName", existing.ownerName || ""),
    companyName: value("companyName", existing.companyName || ""),
    contactEmail: value("contactEmail", existing.contactEmail || ""),
    industryPackId: value("industryPackId", existing.industryPackId || getSelectedIndustryPack()?.id || "commerce"),
    deployment: {
      ...deployment,
      enabled: checked("deployment.enabled", deployment.enabled),
      preferredProvider: value("deployment.preferredProvider", deployment.preferredProvider || ""),
      host: value("deployment.host", deployment.host || ""),
      port: value("deployment.port", deployment.port || "22"),
      username: value("deployment.username", deployment.username || ""),
      remotePath: value("deployment.remotePath", deployment.remotePath || "/var/www/agent-deliveries"),
      domain: value("deployment.domain", deployment.domain || ""),
      webhookUrl: value("deployment.webhookUrl", deployment.webhookUrl || ""),
      https: true,
      mode: "ssh",
      processManager: "pm2",
    },
    integrations: {
      ...integrations,
      vercel_runtime: {
        ...(integrations.vercel_runtime || {}),
        enabled: true,
        mode: "real",
        accessToken: value("integrations.vercel_runtime.accessToken", integrations.vercel_runtime?.accessToken || ""),
        accountId: value("integrations.vercel_runtime.accountId", integrations.vercel_runtime?.accountId || ""),
      },
      netlify_runtime: {
        ...(integrations.netlify_runtime || {}),
        enabled: true,
        mode: "real",
        accessToken: value("integrations.netlify_runtime.accessToken", integrations.netlify_runtime?.accessToken || ""),
        projectId: value("integrations.netlify_runtime.projectId", integrations.netlify_runtime?.projectId || ""),
      },
      cloudflare_runtime: {
        ...(integrations.cloudflare_runtime || {}),
        enabled: true,
        mode: "real",
        accessToken: value("integrations.cloudflare_runtime.accessToken", integrations.cloudflare_runtime?.accessToken || integrations.cloudflare_runtime?.apiKey || ""),
        accountId: value("integrations.cloudflare_runtime.accountId", integrations.cloudflare_runtime?.accountId || ""),
      },
    },
    email: {
      ...email,
      enabled: checked("email.enabled", email.enabled),
      scanEnabled: checked("email.scanEnabled", email.scanEnabled),
      imapHost: value("email.imapHost", email.imapHost || ""),
      imapPort: value("email.imapPort", email.imapPort || "993"),
      smtpHost: value("email.smtpHost", email.smtpHost || ""),
      smtpPort: value("email.smtpPort", email.smtpPort || "465"),
      username: value("email.username", email.username || ""),
      smtpPassword: value("email.smtpPassword", email.smtpPassword || ""),
      fromName: value("email.fromName", email.fromName || ""),
      authMode: "app_password",
      scanIntervalMinutes: has("email.scanIntervalValue") ? readScanIntervalMinutes(form) : (email.scanIntervalMinutes || 5),
    },
    notifications: {
      ...notifications,
      enabled: checked("notifications.enabled", notifications.enabled),
      provider: value("notifications.provider", notifications.provider || "generic"),
      webhookUrl: value("notifications.webhookUrl", notifications.webhookUrl || ""),
      secret: value("notifications.secret", notifications.secret || ""),
      defaultRecipient: value("notifications.defaultRecipient", notifications.defaultRecipient || ""),
      sendWatchReports: checked("notifications.sendWatchReports", notifications.sendWatchReports !== false),
    },
    douyinMessaging: {
      ...douyinMessaging,
      enabled: checked("douyinMessaging.enabled", douyinMessaging.enabled !== false),
      mode: value("douyinMessaging.mode", douyinMessaging.mode || "personal_semi_auto") || "personal_semi_auto",
      autoSend: false,
      requireHumanConfirm: checked("douyinMessaging.requireHumanConfirm", douyinMessaging.requireHumanConfirm !== false),
    },
    signature: {
      ...signature,
      enabled: checked("signature.enabled", signature.enabled),
      signerName: value("signature.signerName", signature.signerName || ""),
      imagePath: value("signature.imagePath", signature.imagePath || ""),
    },
    watermark: {
      ...watermark,
      enabled: checked("watermark.enabled", watermark.enabled),
      text: value("watermark.text", watermark.text || ""),
      opacity: value("watermark.opacity", watermark.opacity ?? 0.16),
      position: "center",
    },
    approvalPolicy: {
      ...approvalPolicy,
      requireConfirmationForSending: checked("approvalPolicy.requireConfirmationForSending", approvalPolicy.requireConfirmationForSending !== false),
      requireConfirmationForSignature: checked("approvalPolicy.requireConfirmationForSignature", approvalPolicy.requireConfirmationForSignature !== false),
      autoApproveLeave: checked("approvalPolicy.autoApproveLeave", approvalPolicy.autoApproveLeave),
      autoSendGeneratedDocs: checked("approvalPolicy.autoSendGeneratedDocs", approvalPolicy.autoSendGeneratedDocs),
      skillRuntimeApprovalMode: value("approvalPolicy.skillRuntimeApprovalMode", approvalPolicy.skillRuntimeApprovalMode || "request"),
    },
    preferences: {
      ...preferences,
      workMode: value("preferences.workMode", preferences.workMode || "technical"),
      detailLevel: value("preferences.detailLevel", preferences.detailLevel || "balanced"),
      defaultEditor: value("preferences.defaultEditor", preferences.defaultEditor || "VS Code"),
      runtimeEnvironment: value("preferences.runtimeEnvironment", preferences.runtimeEnvironment || "windows_native"),
      startPage: value("preferences.startPage", preferences.startPage || "ceo"),
      theme: value("preferences.theme", preferences.theme || "light"),
      accentColor: value("preferences.accentColor", preferences.accentColor || "#2563eb"),
      uiDensity: value("preferences.uiDensity", preferences.uiDensity || "compact"),
      motionLevel: value("preferences.motionLevel", preferences.motionLevel || "smooth"),
      uiFont: value("preferences.uiFont", preferences.uiFont || "Geist / HarmonyOS Sans"),
      codeFont: value("preferences.codeFont", preferences.codeFont || "JetBrains Mono"),
      enterToSend: checked("preferences.enterToSend", preferences.enterToSend !== false),
      showCeoPet: checked("preferences.showCeoPet", preferences.showCeoPet !== false),
      autoOpenDeliverablePreview: checked("preferences.autoOpenDeliverablePreview", preferences.autoOpenDeliverablePreview),
    },
  };
}

function optimisticallyApplyProfilePayload(payload = {}) {
  const previous = state?.profile || {};
  state = {
    ...(state || {}),
    profile: payload,
  };
  return previous;
}

function buildEnterpriseSecurityPayload(form) {
  const providerPayload = (providerId) => ({
    enabled: true,
    apiKey: readFormValue(form, `byok.providers.${providerId}.apiKey`),
    baseUrl: readFormValue(form, `byok.providers.${providerId}.baseUrl`),
    model: readFormValue(form, `byok.providers.${providerId}.model`),
  });
  return {
    mode: readFormValue(form, "mode") || "standard",
    byok: {
      providers: {
        deepseek: providerPayload("deepseek"),
        openai: providerPayload("openai"),
        gemini: providerPayload("gemini"),
      },
    },
    privateGateway: {
      enabled: true,
      endpoint: readFormValue(form, "privateGateway.endpoint"),
      apiKey: readFormValue(form, "privateGateway.apiKey"),
      provider: readFormValue(form, "privateGateway.provider") || "openai",
      model: readFormValue(form, "privateGateway.model"),
    },
    policy: {
      allowCloudModelGateway: true,
      allowLocalByok: true,
      allowPrivateGateway: true,
    },
  };
}

async function openReadmeModal(missionId) {
  const mission = getMissionById(missionId);
  const delivery = mission?.delivery || {};
  const path = delivery.appUrl ? `${delivery.appUrl}README.md` : `/outputs/${encodeURIComponent(missionId)}/README.md`;
  readmeModal = {
    missionId,
    badge: "README",
    ariaLabel: "README",
    title: mission?.title || "浜や粯璇存槑",
    path,
    loadingText: "姝ｅ湪璇诲彇 README...",
    loading: true,
    content: "",
    error: "",
  };
  render();
  try {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`README 璇诲彇澶辫触${response.status}`);
    const content = await response.text();
    readmeModal = {
      ...readmeModal,
      loading: false,
      content,
      error: "",
    };
  } catch (error) {
    readmeModal = {
      ...readmeModal,
      loading: false,
      content: "",
      error: error.message || "README 璇诲彇澶辫触",
    };
  }
  render();
}

function openVideoModal(missionId) {
  const mission = getMissionById(missionId);
  if (!mission) return;
  const action = buildVideoDeliverableAction(mission);
  const href = action.modalHref || action.href;
  if (!href) return;
  const delivery = mission.delivery || {};
  const video = mission.codeArtifact?.video || {};
  const deliverable = getPrimaryDeliverableByFamily(mission, "video") || {};
  videoModal = {
    missionId,
    href,
    title: deliverable.title || mission.title || "瑙嗛浜や粯",
    path: delivery.videoPath || video.outputLocation || href,
  };
  render();
}

async function openDocumentMarkdownModal(missionId, markdownPath = "") {
  const mission = getMissionById(missionId);
  const document = mission?.codeArtifact?.document || {};
  const path = markdownPath || missionOutputFileUrl(missionId, document.markdownFileName || document.markdownPath, document.markdownUrl);
  readmeModal = {
    missionId,
    badge: "Markdown",
    ariaLabel: "Markdown 文档",
    title: document.documentTitle || mission?.title || "Markdown 文档",
    path,
    loadingText: "正在读取 Markdown...",
    loading: true,
    content: "",
    error: "",
  };
  render();
  try {
    if (!path) throw new Error("没有找到 Markdown 文件路径");
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`Markdown 读取失败（HTTP ${response.status}）`);
    const content = await response.text();
    readmeModal = {
      ...readmeModal,
      loading: false,
      content,
      error: "",
    };
  } catch (error) {
    readmeModal = {
      ...readmeModal,
      loading: false,
      content: "",
      error: error.message || "Markdown 读取失败",
    };
  }
  render();
}

async function openManifestModal(missionId, manifestPath = "") {
  const mission = getMissionById(missionId);
  const document = mission?.codeArtifact?.document || {};
  const path = manifestPath || missionOutputFileUrl(missionId, document.manifestFileName || document.manifestPath, document.manifestUrl);
  manifestModal = {
    missionId,
    title: document.documentTitle || mission?.title || "浜や粯娓呭崟",
    path,
    loading: true,
    content: "",
    error: "",
  };
  render();
  try {
    if (!path) throw new Error("娌℃湁鎵惧埌浜や粯娓呭崟璺緞");
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`浜や粯娓呭崟璇诲彇澶辫触${response.status}`);
    const content = await response.json();
    manifestModal = {
      ...manifestModal,
      loading: false,
      content,
      error: "",
    };
  } catch (error) {
    manifestModal = {
      ...manifestModal,
      loading: false,
      content: "",
      error: error.message || "浜や粯娓呭崟璇诲彇澶辫触",
    };
  }
  render();
}

async function openCapabilityReportModal(toolRunId = "", reportPath = "") {
  capabilityReportModal = {
    toolRunId,
    title: "Capability resolution report",
    path: reportPath,
    loading: true,
    content: null,
    error: "",
  };
  render();
  try {
    if (!toolRunId && !reportPath) throw new Error("No capability report reference was found.");
    const payload = await api("/api/skills/resolution-report", {
      method: "POST",
      body: JSON.stringify({ toolRunId, reportPath }),
    });
    capabilityReportModal = {
      ...capabilityReportModal,
      path: payload.reportPath || reportPath,
      loading: false,
      content: payload.report,
      error: "",
    };
  } catch (error) {
    capabilityReportModal = {
      ...capabilityReportModal,
      loading: false,
      content: null,
      error: error.message || "Capability resolution report read failed.",
    };
  }
  render();
}

async function requestCeoBlueprint(prompt) {
  const contextMission = getCeoContextMission();
  const payload = await api("/api/ceo/blueprint", {
    method: "POST",
    body: JSON.stringify({
      prompt,
      currentMissionId: contextMission?.id || "",
    }),
  });
  ceoBlueprintPreview = blueprintFromMissionPlanPayload(payload, prompt);
  ceoBlueprintError = "";
  ceoPlanPreviewMission = null;
  return ceoBlueprintPreview;
}

async function resumeCeoPromptAfterDeploymentChoice(prompt = "", provider = "") {
  const text = String(prompt || "").trim();
  if (!text || busy) return;
  if (provider) {
    ceoDeploymentDecision = {
      provider,
      explicitlyConfirmed: true,
      confirmedAt: new Date().toISOString(),
    };
  }
  activeTab = "ceo";
  ceoPlanPreviewMission = null;
  ceoBlueprintPreview = null;
  render();
  const form = document.getElementById("missionForm");
  const input = form?.querySelector('[name="prompt"]');
  if (!form || !input) return;
  input.value = text;
  await submitMissionForm(form);
}

function beginCeoOpsCommandReset() {
  ceoOpsManualOverrideUntil = 0;
  ceoOpsAutoPendingPhase = "";
  if (ceoOpsAutoTimer) {
    window.clearTimeout(ceoOpsAutoTimer);
    ceoOpsAutoTimer = null;
  }
  if (ceoOpsSwitchTimer) {
    window.clearTimeout(ceoOpsSwitchTimer);
    ceoOpsSwitchTimer = null;
  }
  if (ceoOpsCommandResetTimer) window.clearTimeout(ceoOpsCommandResetTimer);
  if (!ceoOpsDrawers.length) return;
  ceoOpsMotion = "closing";
  document.querySelector(".ceo-ops-stack")?.classList.add("closing");
  document.querySelectorAll(".ceo-ops-popover").forEach((node) => node.classList.add("closing"));
  ceoOpsCommandResetTimer = window.setTimeout(() => {
    ceoOpsDrawers = [];
    ceoOpsDrawer = "";
    ceoOpsMotion = "";
    ceoOpsSwitchTarget = "";
    ceoOpsCommandResetTimer = null;
    persistCeoOpsState();
    render({ preserveCeoScroll: true });
  }, 420);
}

function finishCeoOpsCommandReset() {
  if (ceoOpsCommandResetTimer) {
    window.clearTimeout(ceoOpsCommandResetTimer);
    ceoOpsCommandResetTimer = null;
  }
  ceoOpsDrawers = [];
  ceoOpsDrawer = "";
  ceoOpsMotion = "";
  ceoOpsSwitchTarget = "";
  ceoOpsManualOverrideUntil = 0;
  persistCeoOpsState();
}

function consumeSubmittedCeoComposer(formElement = null) {
  for (const attachment of pendingAttachments) {
    if (String(attachment?.previewUrl || "").startsWith("blob:")) {
      try { URL.revokeObjectURL(attachment.previewUrl); } catch {}
    }
  }
  formElement?.reset?.();
  pendingAttachments = [];
  uploadingAttachments = [];
  attachmentUploadError = "";
  ceoDispatchRetry = null;
  setCeoPromptDraft("");
}

function missionCredentialReplyTarget(mission = {}) {
  const details = getMissionPlanBlockerDetails(mission)
    .filter((item) => item.type === "needs_connector" && item.actionKind === "open_connector");
  for (const detail of details) {
    const skillId = String(detail.actionTarget || "").trim();
    const definition = skillConfigDefinitions[skillId];
    if (!definition) continue;
    const secretFields = (definition.fields || []).filter((field) => (
      field.required && (field.type === "password" || ["apiKey", "accessToken", "refreshToken", "clientSecret", "searchKey"].includes(field.name))
    ));
    if (secretFields.length !== 1) continue;
    return {
      skillId,
      field: secretFields[0].name,
      plugin: integrationPluginFromId(skillId),
      blocker: detail,
    };
  }
  return null;
}

function extractCredentialFromOwnerReply(value = "", target = null) {
  const text = String(value || "").trim();
  if (!target || !text || text.length > 10000) return "";
  const providerPatterns = {
    vercel_runtime: /\bvcp_[A-Za-z0-9_-]{20,}\b/,
  };
  const providerMatch = text.match(providerPatterns[target.skillId] || /$a/);
  if (providerMatch?.[0]) return providerMatch[0];
  const fenced = [...text.matchAll(/[`'"“”]([^\s`'"“”]{12,8192})[`'"“”]/g)]
    .map((match) => match[1])
    .find((candidate) => !/^https?:\/\//i.test(candidate));
  if (fenced) return fenced;
  const compact = text
    .replace(/^(?:就是|是|对|好的|需要|token|令牌|凭证|密钥|授权码|就是这个|这是)[\s：:,，-]*/i, "")
    .replace(/[。；;]+$/g, "")
    .trim();
  if (/^[A-Za-z0-9._~+\/-]{20,8192}$/.test(compact) && !/^https?:\/\//i.test(compact)) return compact;
  const candidates = text.match(/[A-Za-z0-9][A-Za-z0-9._~+\/-]{19,8191}/g) || [];
  return candidates.find((candidate) => !/^https?:\/\//i.test(candidate)) || "";
}

function findMissionCredentialReply(mission = {}, value = "") {
  const target = missionCredentialReplyTarget(mission);
  const credential = extractCredentialFromOwnerReply(value, target);
  return target && credential ? { ...target, credential } : null;
}

async function handleMissionCredentialReply(ownerPrompt = "", mission = null, formElement = null) {
  const match = mission ? findMissionCredentialReply(mission, ownerPrompt) : null;
  if (!match || busy) return false;
  setCeoPromptDraft("");
  if (formElement) {
    const promptField = formElement.querySelector('[name="prompt"]');
    if (promptField) promptField.value = "";
  }
  setCeoInputContext(null);
  clearCeoAssistantDirectReply();
  integrationPendingResume = {
    missionId: mission.id,
    pluginId: match.skillId,
    capabilityIds: [match.skillId],
  };
  integrationCredentialProgress = {
    missionId: mission.id,
    skillId: match.skillId,
    stage: "configuring",
    message: `已收到 ${match.plugin?.name || "发布服务"} 授权凭证，正在加密保存并向服务商做只读校验。`,
  };
  busy = true;
  render({ preserveCeoScroll: true });
  try {
    const payload = await api(`/api/missions/${encodeURIComponent(mission.id)}/integration-credential`, {
      method: "POST",
      body: JSON.stringify({
        skillId: match.skillId,
        field: match.field,
        credential: match.credential,
      }),
    });
    updateFromPayload(payload);
    if (!payload.connected) {
      integrationCredentialProgress = null;
      integrationPendingResume = null;
      setCeoAssistantMessage(`${match.plugin?.name || "发布服务"} 没有通过服务商校验。凭证没有进入 CEO 模型或聊天记录，原 Mission 仍保留在当前阻塞点。`);
      const plugin = integrationPluginFromId(match.skillId);
      if (plugin) openIntegrationPluginConfiguration(plugin, getMissionById(mission.id));
      return true;
    }
    integrationPendingResume = null;
    if (!payload.resumeReady) {
      integrationCredentialProgress = null;
      setCeoAssistantMessage(`${match.plugin?.name || "发布服务"} 已连接；原 Mission 已重新校验，请处理页面显示的剩余阻塞项。`);
      return true;
    }
    integrationCredentialProgress = {
      missionId: mission.id,
      skillId: match.skillId,
      stage: "deploying",
      message: `${match.plugin?.name || "发布服务"} 已连接，正在从原 Mission 的阻塞点继续执行。`,
    };
    busy = false;
    render({ preserveCeoScroll: true });
    await runMissionSequentially(mission.id);
    const resumedMission = getMissionById(mission.id);
    const plan = getMissionPlan(resumedMission || {});
    const needsPublicDeployment = (plan?.deliverables || []).some((item) => item.channel === "public" && item.deploymentTarget === match.skillId);
    if (needsPublicDeployment && isAppDeliveryReady(resumedMission || {}, resumedMission?.delivery || {})) {
      integrationCredentialProgress = {
        missionId: mission.id,
        skillId: match.skillId,
        stage: "deploying",
        message: "本地交付已通过验收，正在创建公网部署并检查访问地址。",
      };
      busy = true;
      render({ preserveCeoScroll: true });
      const deployed = await api(`/api/deployments/${encodeURIComponent(mission.id)}/publish`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      updateFromPayload(deployed);
      const publicUrl = deployed.deployment?.publicUrl || "";
      setCeoAssistantMessage(deployed.deployment?.status === "deployed"
        ? `原 Mission 已完成部署与可达性检查${publicUrl ? `：${publicUrl}` : "。"}`
        : "原 Mission 已继续执行，但公网可达性检查尚未通过；失败证据已保留在部署记录中。");
    }
    return true;
  } catch (error) {
    integrationPendingResume = null;
    setCeoAssistantMessage(`连接没有完成：${error.message || "服务商暂未接受授权"}。凭证不会进入 CEO 对话，原 Mission 保持不变。`);
    return true;
  } finally {
    integrationCredentialProgress = null;
    busy = false;
    render({ preserveCeoScroll: true });
  }
}

async function submitMissionForm(formElement) {
  if (!formElement) return;
  const form = new FormData(formElement);
  const ownerPrompt = String(form.get("prompt") || "").trim();
  if (!ownerPrompt) return;
  const earlySessionMission = ceoDraftIsNew ? null : getCeoContextMission();
  const earlyCredentialReply = earlySessionMission ? findMissionCredentialReply(earlySessionMission, ownerPrompt) : null;
  if (earlyCredentialReply && busy) {
    queuedIntegrationCredentialReply = {
      missionId: earlySessionMission.id,
      prompt: ownerPrompt,
    };
    setCeoPromptDraft("");
    const promptField = formElement.querySelector('[name="prompt"]');
    if (promptField) promptField.value = "";
    setCeoAssistantMessage("授权凭证已收到，不会进入 CEO 模型或聊天记录；当前步骤结束后会自动安全校验并继续原 Mission。");
    render({ preserveCeoScroll: true });
    return;
  }
  if (busy) {
    if (missionExecution?.missionId && !pendingCeoCommand && !queuedCeoCommand) {
      queuedCeoCommand = {
        prompt: ownerPrompt,
        missionId: missionExecution.missionId,
        queuedAt: new Date().toISOString(),
      };
      setCeoPromptDraft(ownerPrompt);
      setCeoAssistantMessage("已收到这条补充。当前工作包结束后会自动并入原 Mission，你不需要再点一次发送。");
      render({ preserveCeoScroll: true });
    }
    return;
  }
  const sessionMission = earlySessionMission;
  if (!ceoDraftIsNew && !sessionMission && !ceoPlanPreviewMission) {
    alert("当前会话已经不存在。请选择一个已有会话，或点击左侧“＋”新建会话。");
    return;
  }
  if (sessionMission && await handleMissionCredentialReply(ownerPrompt, sessionMission, formElement)) return;
  const storedInputContext = ceoDraftIsNew ? null : getCeoInputContextForMission(ceoInputContext?.missionId || "");
  const contextTarget = storedInputContext
    ? (getMissionById(storedInputContext.missionId)
      || (ceoPlanPreviewMission?.id === storedInputContext.missionId ? ceoPlanPreviewMission : null))
    : null;
  const inputContext = storedInputContext && contextTarget
    ? {
        ...storedInputContext,
        missionTitle: storedInputContext.missionTitle || contextTarget.title || "",
        originalRequest: storedInputContext.originalRequest || getActiveMissionRequest(contextTarget) || contextTarget.founderInput || "",
      }
    : null;
  if (storedInputContext && !inputContext) setCeoInputContext(null);
  const prompt = buildContextualCeoPrompt(ownerPrompt, inputContext);
  ceoDispatchRetry = null;
  setCeoPromptDraft(ownerPrompt);
  clearCeoAssistantDirectReply();
  const submittedAttachments = pendingAttachments
    .filter((item) => item.id)
    .map((item) => ({
      id: item.id,
      name: item.name,
      type: item.type,
      size: item.size,
    }));
  const progressId = createCeoPlanningProgressId();
  busy = true;
  pendingCeoCommand = {
    prompt: ownerPrompt,
    attachments: submittedAttachments,
    startedAt: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
    mode: sessionMission ? "continue_current" : "new_session",
    currentMissionId: sessionMission?.id || "",
    currentMissionTitle: sessionMission?.title || inputContext?.missionTitle || "",
    inputContext,
    progressId,
  };
  startCeoPlanningProgress(progressId, {
    prompt: ownerPrompt,
    attachmentCount: submittedAttachments.length,
  });
  render();
  void pollCeoPlanningProgress(progressId);
  beginCeoOpsCommandReset();
  if (!(await ensureMissionDispatchAllowed())) {
    stopCeoPlanningProgress();
    pendingCeoCommand = null;
    busy = false;
    render();
    return;
  }
  const promptField = document.querySelector('#missionForm [name="prompt"]');
  if (promptField) promptField.value = "";
  try {
    const contextMission = sessionMission;
    const payload = await api("/api/ceo/command", {
      method: "POST",
      body: JSON.stringify({
        prompt,
        currentMissionId: contextMission?.id || "",
        conversationMode: contextMission ? "continue_current" : "new_session",
        ownerInputContext: inputContext
          ? {
              kind: inputContext.kind,
              missionId: inputContext.missionId,
              label: inputContext.label,
              description: inputContext.description,
              target: inputContext.target,
              missionTitle: inputContext.missionTitle,
              originalRequest: inputContext.originalRequest,
            }
          : null,
        autoRun: false,
        attachments: submittedAttachments,
        industryPackId: getSelectedIndustryPack()?.id || "commerce",
        industryCeoContext: state?.industryCeoContext || "",
        deploymentTarget: ceoDeploymentDecision?.provider || "",
        progressId,
      }),
    });
    stopCeoPlanningProgress();
    pendingCeoCommand = null;
    ceoPlanPreviewMission = null;
    ceoBlueprintPreview = blueprintFromMissionPlanPayload(payload, prompt);
    ceoBlueprintCollapsed = true;
    localStorage.setItem("ceoBlueprintCollapsed", String(ceoBlueprintCollapsed));
    finishCeoOpsCommandReset();
    updateFromPayload(payload);
    if (payload.mission?.id) setCeoDraftConversationMode(false, payload.mission.id);
    setCeoInputContext(null);
    consumeSubmittedCeoComposer(formElement);
    const directReply = payload.ceoReply || payload.missionPlan?.ceoReply || "";
    if (directReply) setCeoAssistantMessage(directReply);
    if (payload.commandMode === "direct_reply" && directReply) setCeoAssistantDirectReply(directReply);
    if (payload.commandMode === "direct_reply" && payload.missionPlan) {
      ceoPlanPreviewMission = null;
      ceoBlueprintPreview = null;
      ceoBlueprintCollapsed = true;
      localStorage.setItem("ceoBlueprintCollapsed", "true");
      ceoDeploymentDecision = null;
      busy = false;
      render();
      return;
    }
    if (payload.blocked && payload.missionPlan) {
      const blockedAssistantMessage = getMissionVerifierCeoMessage({ missionPlan: payload.missionPlan }) || payload.ceoReply;
      if (blockedAssistantMessage) setCeoAssistantMessage(blockedAssistantMessage);
      ceoPlanPreviewMission = payload.mission?.id
        ? null
        : createCeoPlanPreviewMission(payload.missionPlan, prompt, {
            code: payload.error?.code || "MISSION_PLAN_BLOCKED",
            message: payload.ceoReply || payload.error?.message || "CEO 计划需要补充配置后才能执行。",
          });
      ceoBlueprintPreview = payload.blueprint || {
        title: payload.missionPlan.missionTitle || "Mission Plan",
        priority: payload.missionPlan.priority || "normal",
        missionPlan: payload.missionPlan,
        currentRequest: prompt,
      };
      ceoBlueprintCollapsed = false;
      localStorage.setItem("ceoBlueprintCollapsed", String(ceoBlueprintCollapsed));
      busy = false;
      render();
      return;
    }
    if (payload.watchMission) selectedWatchId = payload.watchMission.id;
    ceoDeploymentDecision = null;
    const responseMission = payload.mission || { missionPlan: payload.missionPlan };
    const plan = getMissionPlan(responseMission) || payload.missionPlan || null;
    const executionReady = payload.executionReady === true || missionPlanHasExecutableWork(plan);
    if (payload.mission?.id && executionReady) {
      busy = false;
      await runMissionSequentially(payload.mission.id, {
        resumedFromClarification: Boolean(inputContext),
      });
    } else {
      busy = false;
      render();
    }
  } catch (error) {
    stopCeoPlanningProgress();
    finishCeoOpsCommandReset();
    setMissionExecution(null);
    pendingCeoCommand = null;
    const retryablePlanningError = isRetryableCeoPlanningError(error);
    if (error.missionPlan) {
      ceoPlanPreviewMission = createCeoPlanPreviewMission(error.missionPlan, prompt, error);
      ceoBlueprintPreview = {
        title: error.missionPlan.missionTitle || "Mission Plan",
        priority: error.missionPlan.priority || "normal",
        missionPlan: error.missionPlan,
        currentRequest: prompt,
      };
      ceoBlueprintCollapsed = false;
      localStorage.setItem("ceoBlueprintCollapsed", String(ceoBlueprintCollapsed));
    }
    if (error.code === "DATA_SOURCE_NOT_READY" || error.action === "open_profile_datasources") {
      activeTab = "integrations";
      profileSection = "datasources";
      localStorage.setItem("profileSection", profileSection);
    }
    if (retryablePlanningError) {
      ceoDispatchRetry = {
        prompt: ownerPrompt,
        attachments: submittedAttachments,
        currentMissionId: sessionMission?.id || "",
        inputContext,
      };
      setCeoAssistantMessage(error.code === "MODEL_GATEWAY_INVALID_JSON"
        ? "CEO 返回的规划格式异常，系统未创建半截任务；当前会话、指令和附件已保留。请点击“重新派发”继续。"
        : "CEO 规划等待超时，当前会话、指令和附件已保留。请点击“重新派发”继续。");
    } else if (!error.missionPlan) {
      alert(error.message);
    }
    setCeoPromptDraft(ownerPrompt);
    if (promptField) promptField.value = ownerPrompt;
  } finally {
    busy = false;
    render();
    const queuedCredential = queuedIntegrationCredentialReply;
    if (queuedCredential) {
      queuedIntegrationCredentialReply = null;
      window.setTimeout(() => {
        const targetMission = getMissionById(queuedCredential.missionId);
        if (targetMission) void handleMissionCredentialReply(queuedCredential.prompt, targetMission, null);
      }, 0);
    }
  }
}

function bindCeoEvents() {
  document.querySelector("[data-toggle-ceo-canvas]")?.addEventListener("click", () => {
    ceoCanvasMode = !ceoCanvasMode;
    localStorage.setItem("ceoCanvasMode", String(ceoCanvasMode));
    render();
  });

  document.querySelector("[data-toggle-mission-history]")?.addEventListener("click", () => {
    missionHistoryCollapsed = !missionHistoryCollapsed;
    localStorage.setItem("missionHistoryCollapsed", String(missionHistoryCollapsed));
    render();
  });

  document.querySelector("[data-preview-blueprint]")?.addEventListener("click", async () => {
    const form = document.getElementById("missionForm");
    const ownerPrompt = String(new FormData(form).get("prompt") || "").trim();
    if (!ownerPrompt) return alert("请先输入要交给 CEO 判断的内容。");
    const prompt = buildContextualCeoPrompt(ownerPrompt);
    busy = true;
    ceoBlueprintError = "";
    render();
    try {
      await requestCeoBlueprint(prompt);
      ceoBlueprintCollapsed = false;
      localStorage.setItem("ceoBlueprintCollapsed", String(ceoBlueprintCollapsed));
    } catch (error) {
      ceoBlueprintPreview = null;
      ceoBlueprintError = error.message || "CEO 钃濆浘鐢熸垚澶辫触";
    } finally {
      busy = false;
      render();
    }
  });

  document.querySelector("[data-trigger-file-upload]")?.addEventListener("click", () => {
    document.getElementById("ceoFileInput")?.click();
  });

  document.getElementById("ceoFileInput")?.addEventListener("change", async (event) => {
    const input = event.currentTarget;
    const files = Array.from(input?.files || []);
    await uploadCeoFiles(files, "picker");
    if (input) input.value = "";
    return;
    if (!files.length || busy || uploadingAttachments.some((file) => file.status === "uploading")) return;
    attachmentUploadError = "";
    uploadingAttachments = files.map((file, index) => ({
      id: `uploading_${Date.now()}_${index}`,
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size,
      status: "uploading",
    }));
    render();
    try {
      const uploaded = [];
      for (const file of files) {
        const payload = await uploadCeoAttachment(file);
        if (payload.attachment) uploaded.push(payload.attachment);
      }
      pendingAttachments = [...pendingAttachments, ...uploaded].slice(-6);
      uploadingAttachments = [];
    } catch (error) {
      attachmentUploadError = error.message || "闄勪欢涓婁紶澶辫触";
      uploadingAttachments = files.map((file, index) => ({
        id: `failed_${Date.now()}_${index}`,
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        status: "failed",
        error: attachmentUploadError,
      }));
    } finally {
      if (input) input.value = "";
      render();
    }
  });

  const missionPromptInput = document.querySelector("#missionForm textarea[name='prompt']");
  missionPromptInput?.addEventListener("input", (event) => {
    if (ceoDispatchRetry && String(event.currentTarget.value || "") !== String(ceoDispatchRetry.prompt || "")) {
      ceoDispatchRetry = null;
    }
    setCeoPromptDraft(event.currentTarget.value || "");
  });
  missionPromptInput?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    if (!getProfilePreferences().enterToSend) return;
    event.preventDefault();
    const form = event.currentTarget.closest("form");
    if (form && !uploadingAttachments.some((file) => file.status === "uploading")) {
      void submitMissionForm(form);
    }
  });
  missionPromptInput?.addEventListener("paste", (event) => {
    const items = Array.from(event.clipboardData?.items || []);
    const files = items
      .filter((item) => item.kind === "file")
      .map((item, index) => {
        const file = item.getAsFile();
        if (!file) return null;
        if (file.name) return file;
        return new File([file], `pasted-image-${Date.now()}-${index + 1}.png`, { type: file.type || "image/png" });
      })
      .filter((file) => file && isImageAttachment(file));
    if (!files.length) return;
    event.preventDefault();
    void uploadCeoFiles(files, "paste");
  });

  document.querySelectorAll("[data-remove-attachment]").forEach((button) => {
    button.addEventListener("click", () => {
      const attachmentId = button.dataset.removeAttachment;
      pendingAttachments = pendingAttachments.filter((item) => item.id !== attachmentId);
      render();
    });
  });

  document.querySelectorAll("[data-clear-upload-error]").forEach((button) => {
    button.addEventListener("click", () => {
      attachmentUploadError = "";
      uploadingAttachments = [];
      render();
    });
  });

  document.querySelectorAll("[data-toggle-ceo-blueprint]").forEach((button) => {
    button.addEventListener("click", () => {
      const mission = button.dataset.blueprintMissionId ? getMissionById(button.dataset.blueprintMissionId) : (ceoPlanPreviewMission || getCeoContextMission());
      const plan = mission ? getMissionPlan(mission) : null;
      if (!ceoBlueprintPreview && plan) {
        ceoBlueprintPreview = {
          title: plan.missionTitle || mission.title || "Mission Plan",
          priority: plan.priority || mission.priority || "normal",
          missionPlan: plan,
          currentRequest: getActiveMissionRequest(mission),
        };
        ceoBlueprintError = "";
      }
      ceoBlueprintCollapsed = true;
      localStorage.setItem("ceoBlueprintCollapsed", "true");
      ceoBlueprintModal = true;
      render();
    });
  });

  document.querySelectorAll("[data-template-prompt]").forEach((button) => {
    button.addEventListener("click", () => {
      const form = document.getElementById("missionForm");
      const input = form?.querySelector("[name='prompt']");
      if (!input) return;
      input.value = button.dataset.templatePrompt || "";
      setCeoPromptDraft(input.value);
      setCeoInputContext(null);
      ceoBlueprintPreview = null;
      ceoBlueprintError = "";
      ceoPlanPreviewMission = null;
      input.focus();
    });
  });

  document.querySelector("[data-template-select]")?.addEventListener("change", (event) => {
    const value = event.currentTarget.value || "";
    if (!value) return;
    const form = document.getElementById("missionForm");
    const input = form?.querySelector("[name='prompt']");
    if (!input) return;
    input.value = value;
    setCeoPromptDraft(value);
    setCeoInputContext(null);
    ceoBlueprintPreview = null;
    ceoBlueprintError = "";
    ceoPlanPreviewMission = null;
    input.focus();
  });

  document.querySelectorAll("[data-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      setCeoDraftConversationMode(false, button.dataset.mission);
      if (ceoInputContext?.missionId !== selectedMissionId) setCeoInputContext(null);
      setCeoPromptDraft("");
      clearCeoAssistantDirectReply();
      ceoBlueprintPreview = null;
      ceoBlueprintError = "";
      ceoPlanPreviewMission = null;
      render();
    });
  });

  document.querySelectorAll("[data-toggle-mission-group]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.toggleMissionGroup;
      if (!key) return;
      if (expandedMissionGroups.has(key)) expandedMissionGroups.delete(key);
      else expandedMissionGroups.add(key);
      render();
    });
  });

  document.querySelectorAll("[data-new-ceo-conversation]").forEach((button) => {
    button.addEventListener("click", () => {
      setCeoDraftConversationMode(true);
      resetCeoConversationUi();
      setMissionExecution(null);
      setCeoAssistantMessage("这是一个全新的会话。接下来输入的内容会创建新的 Mission，不会混入其他会话。");
      render();
    });
  });

  document.querySelectorAll("[data-ceo-conversation-select]").forEach((select) => {
    select.addEventListener("change", () => {
      const missionId = String(select.value || "");
      if (!missionId || missionId === "__new__") {
        setCeoDraftConversationMode(true);
        resetCeoConversationUi();
        setMissionExecution(null);
        setCeoAssistantMessage("这是一个全新的会话。接下来输入的内容会创建新的 Mission，不会混入其他会话。");
        render();
        return;
      }
      const mission = getMissionById(missionId);
      if (!mission) {
        ensureStateSelections();
        render();
        return;
      }
      setCeoDraftConversationMode(false, mission.id);
      resetCeoConversationUi({ keepAssistantMessage: true });
      syncCeoAssistantFromMission(mission);
      setMissionExecution(null);
      render();
    });
  });

  document.querySelectorAll("[data-run-design-agent]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!selectedMissionId) return;
      await runAgentStage(selectedMissionId, agentStages[0]);
    });
  });

  document.querySelectorAll("[data-run-code-agent]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!selectedMissionId) return;
      await runAgentStage(selectedMissionId, agentStages[1]);
    });
  });

  document.querySelectorAll("[data-run-qa-agent]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!selectedMissionId) return;
      await runAgentStage(selectedMissionId, agentStages[2]);
    });
  });

  document.querySelectorAll("[data-run-cs-agent]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!selectedMissionId) return;
      await runAgentStage(selectedMissionId, agentStages[3]);
    });
  });

  document.querySelectorAll("[data-dispatch-cs-rec]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!selectedMissionId) return;
      const recommendationIndex = button.dataset.dispatchCsRec;
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/missions/${selectedMissionId}/cs/recommendations/${recommendationIndex}/dispatch`, {
            method: "POST",
          }),
        );
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelector("[data-import-qa-evals]")?.addEventListener("click", async () => {
    if (!selectedMissionId) return;
    busy = true;
    render();
    try {
      const payload = await api(`/api/missions/${selectedMissionId}/qa/eval-cases`, {
        method: "POST",
      });
      updateFromPayload(payload);
      activeTab = "eval";
      render();
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });
}

function bindDeliveryEvents() {
  document.querySelectorAll("[data-publish-mission]").forEach((button) => {
    button.addEventListener("click", async () => {
      const missionId = button.dataset.publishMission;
      if (!missionId || busy) return;
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/deployments/${missionId}/publish`, {
            method: "POST",
          }),
        );
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
}

function bindInboxEvents() {
  document.getElementById("scanInbox")?.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    render();
    try {
      updateFromPayload(await api("/api/inbox/scan", { method: "POST" }));
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.querySelectorAll("[data-inbox-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/inbox/${button.dataset.inboxStatus}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: button.dataset.status }),
          }),
        );
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-inbox-dispatch]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        const payload = await api(`/api/inbox/${button.dataset.inboxDispatch}/dispatch`, { method: "POST" });
        updateFromPayload(payload);
        if (payload.blocked && payload.missionPlan) {
          ceoPlanPreviewMission = createCeoPlanPreviewMission(payload.missionPlan, payload.missionPlan.understanding || "Inbox MissionPlan", {
            message: payload.ceoResult?.ceoReply || payload.missionPlan.ceoReply || "CEO 鍒ゆ柇褰撳墠闇€瑕佽ˉ鍏呴厤缃悗鍐嶆墽琛屻€?",
            verification: payload.verification,
          });
        }
        selectedMissionId = payload.mission?.id || selectedMissionId;
        activeTab = "ceo";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
}

function bindWatchEvents() {
  document.querySelectorAll("[data-select-watch]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedWatchId = button.dataset.selectWatch;
      render();
    });
  });

  document.querySelectorAll("[data-use-watch-template]").forEach((button) => {
    button.addEventListener("click", () => {
      const template = getIndustryWatchTemplates().find((item) => item.id === button.dataset.useWatchTemplate);
      if (!template) return;
      pendingCeoCommand = {
        prompt: buildIndustryWatchTemplatePrompt(template),
        attachments: [],
        startedAt: new Date().toISOString(),
      };
      activeTab = "ceo";
      ceoCanvasMode = true;
      localStorage.setItem("ceoCanvasMode", "true");
      ceoAssistantMessage = `我已把「${template.title}」整理成 CEO 可执行的自然语言需求。`;
      localStorage.setItem("ceoAssistantMessage", ceoAssistantMessage);
      render();
    });
  });

  document.querySelectorAll("[data-copy-watch]").forEach((button) => {
    button.addEventListener("click", async () => {
      const watch = (state.watchMissions || []).find((item) => item.id === button.dataset.copyWatch);
      if (!watch) return;
      await navigator.clipboard?.writeText(getWatchReportText(watch));
      alert("鎶ュ憡宸插鍒讹紝鍙互鍙戠粰鍛樺伐銆?");
    });
  });

  document.querySelectorAll("[data-open-watch-signals]").forEach((button) => {
    button.addEventListener("click", () => {
      const watch = (state.watchMissions || []).find((item) => item.id === button.dataset.openWatchSignals);
      if (!watch) return;
      watchSignalsModal = { watchId: watch.id };
      render();
    });
  });

  document.querySelectorAll("[data-export-watch]").forEach((button) => {
    button.addEventListener("click", () => {
      const watch = (state.watchMissions || []).find((item) => item.id === button.dataset.exportWatch);
      if (!watch) return;
      const payload = {
        watchMission: watch,
        latestRun: getLatestWatchRun(watch.id),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${watch.id}-report.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  });

  document.querySelectorAll("[data-export-watch-image]").forEach((button) => {
    button.addEventListener("click", () => {
      const watch = (state.watchMissions || []).find((item) => item.id === button.dataset.exportWatchImage);
      if (!watch) return;
      downloadWatchReportImage(watch);
    });
  });

  document.querySelectorAll("[data-export-watch-html]").forEach((button) => {
    button.addEventListener("click", () => {
      const watch = (state.watchMissions || []).find((item) => item.id === button.dataset.exportWatchHtml);
      if (!watch) return;
      const blob = new Blob([getWatchReportHtml(watch)], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${watch.id}-watch-report.html`;
      a.click();
      URL.revokeObjectURL(url);
    });
  });

  document.querySelectorAll("[data-print-watch]").forEach((button) => {
    button.addEventListener("click", () => window.print());
  });

  document.getElementById("watchForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const payload = {
      title: readFormValue(form, "title"),
      goal: readFormValue(form, "goal"),
      sourceType: readFormValue(form, "sourceType"),
      sourceNotes: readFormValue(form, "sourceNotes"),
      watchRule: readFormValue(form, "watchRule"),
      outputLimit: readFormValue(form, "outputLimit"),
      cadenceValue: readFormValue(form, "cadenceValue"),
      cadenceUnit: readFormValue(form, "cadenceUnit"),
      timeOfDay: readFormValue(form, "timeOfDay"),
      deliveryChannel: readFormValue(form, "deliveryChannel"),
      recipient: readFormValue(form, "recipient"),
      boundary: readFormValue(form, "boundary"),
    };
    busy = true;
    render();
    try {
      updateFromPayload(
        await api("/api/watch-missions", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      );
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.querySelectorAll("[data-run-watch]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        updateFromPayload(await api(`/api/watch-missions/${button.dataset.runWatch}/run`, { method: "POST" }));
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-watch-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/watch-missions/${button.dataset.watchStatus}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: button.dataset.status }),
          }),
        );
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
}

function bindIntegrationWorkbenchEvents() {
  const activeClass = "drag-over";
  const ghostClass = "integration-drag-ghost";
  const dockActiveClass = "dock-drop-active";
  document.querySelector("[data-integration-dock-search]")?.addEventListener("input", (event) => {
    integrationDockQuery = event.currentTarget.value || "";
    localStorage.setItem("integrationDockQuery", integrationDockQuery);
    render();
    window.requestAnimationFrame(() => {
      const input = document.querySelector("[data-integration-dock-search]");
      if (!input) return;
      input.focus();
      input.setSelectionRange?.(input.value.length, input.value.length);
    });
  });
  document.querySelectorAll("[data-integration-dock-category]").forEach((button) => {
    button.addEventListener("click", () => {
      integrationDockCategory = button.dataset.integrationDockCategory || "recommended";
      localStorage.setItem("integrationDockCategory", integrationDockCategory);
      render();
    });
  });
  document.querySelector("[data-clear-integration-dock-search]")?.addEventListener("click", () => {
    integrationDockQuery = "";
    localStorage.removeItem("integrationDockQuery");
    render();
  });
  document.querySelector("[data-load-integration-task-capabilities]")?.addEventListener("click", async () => {
    try {
      await loadIntegrationTaskCapabilities();
    } catch (error) {
      integrationWorkbenchNotice = {
        tone: "warn",
        title: "原任务恢复失败",
        message: error.message || "能力已经装载，但原任务没有恢复。请在任务工作台重试。",
      };
      render();
    }
  });
  document.querySelectorAll("[data-integration-placement-resolution]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("integration-placement-backdrop") && event.target !== button) return;
      event.preventDefault();
      resolveIntegrationPlacementConflict(button.dataset.integrationPlacementResolution || "cancel");
    });
  });
  document.querySelector(".integration-workbench-page")?.addEventListener("selectstart", (event) => {
    if (event.target?.closest?.("[data-plugin-id]")) event.preventDefault();
  });
  document.querySelectorAll("[data-place-plugin]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const pluginId = button.dataset.placePlugin || "";
      placeIntegrationPluginIntoSocket(pluginId, integrationPreferredSocket(pluginId));
    });
  });
  document.querySelectorAll("[data-remove-plugin]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      removeIntegrationPluginFromSocket(button.dataset.removePlugin || "");
    });
  });
  document.querySelectorAll("[data-dismiss-integration-notice]").forEach((button) => {
    button.addEventListener("click", () => {
      integrationWorkbenchNotice = null;
      render();
    });
  });
  document.querySelectorAll("[data-focus-integration-recommendation]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.querySelector(".plugin-module.is-recommended, .integration-socket-slot.is-recommended");
      target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      target?.animate?.(
        [
          { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(37,99,235,0)" },
          { transform: "scale(1.025)", boxShadow: "0 0 0 8px rgba(37,99,235,.12)" },
          { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(37,99,235,0)" },
        ],
        { duration: 900, easing: "ease-out" },
      );
    });
  });
  document.querySelectorAll("[data-plugin-id]").forEach((node) => {
    node.addEventListener("selectstart", (event) => event.preventDefault());
    node.addEventListener("dragstart", (event) => event.preventDefault());
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target?.closest?.("button,a,input,textarea,select")) return;
      const pluginId = node.dataset.pluginId || "";
      if (!pluginId) return;
      const plugin = integrationPluginFromId(pluginId);
      if (plugin?.locked) return;
      event.preventDefault();
      const origin = node.getBoundingClientRect();
      const offsetX = event.clientX - origin.left;
      const offsetY = event.clientY - origin.top;
      const startX = event.clientX;
      const startY = event.clientY;
      let ghost = null;
      let dragging = false;

      let activeSlot = null;
      let activeDock = null;
      const beginDrag = () => {
        if (dragging) return;
        dragging = true;
        ghost = node.cloneNode(true);
        ghost.classList.add(ghostClass);
        ghost.style.width = `${origin.width}px`;
        ghost.style.position = "fixed";
        ghost.style.left = `${origin.left}px`;
        ghost.style.top = `${origin.top}px`;
        ghost.style.pointerEvents = "none";
        ghost.style.zIndex = "9999";
        document.body.appendChild(ghost);
        node.classList.add("is-dragging");
        document.body.classList.add("integration-drag-active");
      };

      const clearActive = () => {
        if (activeSlot) {
          activeSlot.classList.remove(activeClass, "will-conflict");
          delete activeSlot.dataset.dropHint;
        }
        activeSlot = null;
        activeDock?.classList.remove(dockActiveClass);
        activeDock = null;
      };
      const moveGhost = (clientX, clientY) => {
        if (!ghost) return;
        ghost.style.transform = `translate3d(${clientX - origin.left - offsetX}px, ${clientY - origin.top - offsetY}px, 0) rotate(-1deg) scale(1.035)`;
        ghost.style.opacity = "0.96";
        ghost.style.boxShadow = "0 34px 80px rgba(37, 99, 235, 0.22), 0 0 0 1px rgba(37, 99, 235, 0.24)";
      };
      const findSlot = (clientX, clientY) => {
        if (!ghost) return null;
        ghost.style.display = "none";
        const slot = document.elementFromPoint(clientX, clientY)?.closest?.("[data-socket-id]");
        ghost.style.display = "";
        return slot || null;
      };
      const findDock = (clientX, clientY) => {
        if (!ghost) return null;
        ghost.style.display = "none";
        const dock = document.elementFromPoint(clientX, clientY)?.closest?.("[data-plugin-dock]");
        ghost.style.display = "";
        return dock || null;
      };
      const onPointerMove = (moveEvent) => {
        if (!dragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return;
        beginDrag();
        window.getSelection?.().removeAllRanges?.();
        moveGhost(moveEvent.clientX, moveEvent.clientY);
        const nextSlot = findSlot(moveEvent.clientX, moveEvent.clientY);
        const nextDock = nextSlot ? null : findDock(moveEvent.clientX, moveEvent.clientY);
        if (nextSlot !== activeSlot) {
          if (activeSlot) {
            activeSlot.classList.remove(activeClass, "will-conflict");
            delete activeSlot.dataset.dropHint;
          }
          activeSlot = nextSlot;
          if (activeSlot) {
            const occupiedByAnotherPlugin = [...activeSlot.querySelectorAll("[data-plugin-id]")]
              .some((item) => item.dataset.pluginId && item.dataset.pluginId !== pluginId);
            activeSlot.classList.add(activeClass);
            activeSlot.classList.toggle("will-conflict", occupiedByAnotherPlugin);
            activeSlot.dataset.dropHint = occupiedByAnotherPlugin ? "交换位置或替换能力" : "装载到这里";
          }
        }
        if (nextDock !== activeDock) {
          activeDock?.classList.remove(dockActiveClass);
          activeDock = nextDock;
          activeDock?.classList.add(dockActiveClass);
        }
      };
      const onPointerUp = (upEvent) => {
        const targetSlot = dragging ? findSlot(upEvent.clientX, upEvent.clientY) : null;
        const targetDock = dragging && !targetSlot ? findDock(upEvent.clientX, upEvent.clientY) : null;
        clearActive();
        node.classList.remove("is-dragging");
        document.body.classList.remove("integration-drag-active");
        ghost?.remove();
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
        if (!dragging) return;
        if (targetSlot?.dataset.socketId) {
          placeIntegrationPluginIntoSocket(pluginId, targetSlot.dataset.socketId);
        } else if (targetDock) {
          removeIntegrationPluginFromSocket(pluginId);
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
    });
  });
  document.querySelectorAll("[data-socket-id]").forEach((slot) => {
    slot.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      slot.classList.add(activeClass);
    });
    slot.addEventListener("dragleave", (event) => {
      if (!slot.contains(event.relatedTarget)) slot.classList.remove(activeClass);
    });
    slot.addEventListener("drop", (event) => {
      event.preventDefault();
      slot.classList.remove(activeClass);
      const pluginId = event.dataTransfer?.getData("application/x-lamboo-plugin") || "";
      const socketId = slot.dataset.socketId || "";
      placeIntegrationPluginIntoSocket(pluginId, socketId);
    });
  });
}

function bindSkillMarketplaceEvents() {
  document.querySelectorAll("[data-open-skill-marketplace]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      skillMarketplaceOpen = true;
      skillMarketplaceSelectedId = "";
      localStorage.removeItem("skillMarketplaceSelectedId");
      render();
    });
  });
  document.querySelectorAll("[data-close-skill-marketplace]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("marketplace-backdrop") && event.target !== button) return;
      event.preventDefault();
      skillMarketplaceOpen = false;
      render();
    });
  });
  document.querySelectorAll("[data-skill-market-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      skillMarketplaceFilter = button.dataset.skillMarketFilter || "all";
      localStorage.setItem("skillMarketplaceFilter", skillMarketplaceFilter);
      render();
    });
  });
  document.querySelector("[data-skill-market-query]")?.addEventListener("input", (event) => {
    skillMarketplaceQuery = event.target.value || "";
    localStorage.setItem("skillMarketplaceQuery", skillMarketplaceQuery);
    const position = event.target.selectionStart;
    render();
    const nextInput = document.querySelector("[data-skill-market-query]");
    nextInput?.focus();
    if (Number.isFinite(position)) nextInput?.setSelectionRange(position, position);
  });
  document.querySelector("[data-skill-market-query]")?.addEventListener("search", (event) => {
    skillMarketplaceQuery = event.target.value || "";
    localStorage.setItem("skillMarketplaceQuery", skillMarketplaceQuery);
    render();
  });
  document.querySelectorAll("[data-close-marketplace-detail]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      skillMarketplaceSelectedId = "";
      localStorage.removeItem("skillMarketplaceSelectedId");
      render();
    });
  });
  document.querySelectorAll("[data-skill-market-select]").forEach((button) => {
    button.addEventListener("click", () => {
      skillMarketplaceSelectedId = button.dataset.skillMarketSelect || "";
      localStorage.setItem("skillMarketplaceSelectedId", skillMarketplaceSelectedId);
      render();
    });
  });
  document.querySelectorAll("[data-marketplace-install]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const pluginId = button.dataset.marketplaceInstall || "";
      const entry = getSkillMarketplaceEntry(pluginId);
      if (!pluginId || !entry) return;
      busy = true;
      render();
      try {
        const payload = await api(`/api/plugin-marketplace/${encodeURIComponent(pluginId)}/install`, {
          method: "POST",
          body: JSON.stringify({ installedBy: "workspace_owner" }),
        });
        updateFromPayload(payload);
        setSkillMarketplaceNotice("ok", `${entry.name} 已安装`, "插件已加入当前工作区。连接企业账号后，CEO 才会在任务中调用它。");
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "插件安装失败", error.message || "请检查插件目录和当前工作区权限。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-marketplace-quote]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const pluginId = button.dataset.marketplaceQuote || "";
      const entry = getSkillMarketplaceEntry(pluginId);
      if (!pluginId || !entry) return;
      busy = true;
      render();
      try {
        const payload = await api(`/api/plugin-marketplace/${encodeURIComponent(pluginId)}/quote`, {
          method: "POST",
          body: JSON.stringify({ quantity: 1 }),
        });
        updateFromPayload(payload);
        const quote = payload.quote || {};
        const amount = Number(quote.subtotalMinor || 0) / 100;
        setSkillMarketplaceNotice(
          "warn",
          `${entry.name} 报价已生成`,
          `${quote.currency || "CNY"} ${amount.toFixed(2)}。当前仅生成可审核报价，不会自动扣费、安装或调用；付款必须走已配置的服务端支付网关并通过异步验签。`,
        );
        ceoAssistantMessage = `「${entry.name}」需要付费权益，报价为 ${quote.currency || "CNY"} ${amount.toFixed(2)}。确认权益前，原 Mission 会保留在当前位置。`;
        localStorage.setItem("ceoAssistantMessage", ceoAssistantMessage);
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "报价生成失败", error.message || "请检查插件价格声明。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-published-plugin-install]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const pluginId = button.dataset.publishedPluginInstall || "";
      const entry = getSkillMarketplaceEntry(pluginId);
      if (!pluginId || !entry) return;
      busy = true;
      render();
      try {
        const payload = await api(`/api/plugin-registry/plugins/${encodeURIComponent(pluginId)}/install`, {
          method: "POST",
          body: JSON.stringify({ installedBy: "workspace_owner" }),
        });
        updateFromPayload(payload);
        const ready = payload.status === "installed";
        setSkillMarketplaceNotice(
          ready ? "ok" : "warn",
          ready ? `${entry.name} 已安装并注册` : `${entry.name} 安装包已验证`,
          ready
            ? "Runtime 已通过验证，完成账号连接后 CEO 才会调用需要授权的操作。"
            : "插件文件已安全安装，但 Runtime 还未注册成功，因此尚未进入 CEO 可调用能力列表。",
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "插件安装失败", error.message || "请检查发布审核、签名、兼容性和 Runtime 配置。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-published-plugin-update]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const pluginId = button.dataset.publishedPluginUpdate || "";
      const entry = getSkillMarketplaceEntry(pluginId);
      if (!pluginId || !entry) return;
      busy = true;
      render();
      try {
        const planPayload = await api(`/api/plugin-registry/plugins/${encodeURIComponent(pluginId)}/update-plan`, {
          method: "POST",
          body: JSON.stringify({ channel: "stable" }),
        });
        if (planPayload.plan?.status !== "update_available") {
          setSkillMarketplaceNotice("warn", "当前不能升级", planPayload.plan?.code || "没有兼容的新版本，或依赖条件尚未满足。");
          return;
        }
        const payload = await api(`/api/plugin-registry/plugins/${encodeURIComponent(pluginId)}/update`, {
          method: "POST",
          body: JSON.stringify({ channel: "stable", installedBy: "workspace_owner" }),
        });
        updateFromPayload(payload);
        setSkillMarketplaceNotice(
          payload.status === "installed" ? "ok" : "warn",
          payload.status === "installed" ? `${entry.name} 已升级` : `${entry.name} 新版本已安装，等待 Runtime`,
          payload.status === "installed"
            ? `已从 ${planPayload.plan.fromVersion} 升级到 ${planPayload.plan.toVersion}，旧版本已保留为回滚点。`
            : "新版本没有进入 CEO 可调用列表；请完成 Runtime 注册后再启用。",
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "插件升级失败", error.message || "旧版本保持不变，请检查兼容性、安全审查和依赖。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-published-plugin-rollback]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const pluginId = button.dataset.publishedPluginRollback || "";
      const entry = getSkillMarketplaceEntry(pluginId);
      if (!pluginId || !entry) return;
      busy = true;
      render();
      try {
        const payload = await api(`/api/plugin-registry/plugins/${encodeURIComponent(pluginId)}/rollback`, {
          method: "POST",
          body: JSON.stringify({ rolledBackBy: "workspace_owner" }),
        });
        updateFromPayload(payload);
        setSkillMarketplaceNotice(
          payload.status === "rolled_back" ? "ok" : "warn",
          payload.status === "rolled_back" ? `${entry.name} 已回滚` : "无法回滚",
          payload.status === "rolled_back" ? "已恢复上一个经过验证并完成 Runtime 注册的版本。" : (payload.code || "没有有效回滚点。"),
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "插件回滚失败", error.message || "当前版本保持不变。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-workspace-plugin-policy]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const pluginId = button.dataset.workspacePluginPolicy || "";
      const effect = button.dataset.pluginPolicyEffect || "inherit";
      const entry = getSkillMarketplaceEntry(pluginId);
      if (!pluginId || !entry) return;
      busy = true;
      render();
      try {
        const payload = await api(`/api/plugin-marketplace/${encodeURIComponent(pluginId)}/policy`, {
          method: "PATCH",
          body: JSON.stringify({
            effect,
            installation: effect === "deny" ? "deny" : "allow",
            approvalMode: "request",
            updatedBy: "workspace_owner",
            reason: effect === "deny" ? "Workspace owner disabled this plugin" : "Workspace owner enabled this plugin",
          }),
        });
        updateFromPayload(payload);
        setSkillMarketplaceNotice(
          effect === "deny" ? "warn" : "ok",
          effect === "deny" ? `${entry.name} 已在工作区禁用` : `${entry.name} 已允许使用`,
          effect === "deny" ? "CEO 不会再安装、连接或调用这个插件。" : "仍需完成安装、账号连接和 Runtime 验证后，CEO 才能调用。",
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "工作区策略更新失败", error.message || "请检查当前账号权限。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-marketplace-connect-plugin]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const entry = getSkillMarketplaceEntry(button.dataset.marketplaceConnectPlugin || "");
      if (!entry) return;
      const skillId = entry.configSkillId || entry.runtimeSkillId || entry.id;
      const definition = getSkillConfigDefinition(skillId);
      skillConfigModal = {
        skillId,
        origin: "integration",
        statusText: definition.statusText || "完成官方账号授权后，系统会自动检查是否可用。",
        statusTone: "warn",
      };
      skillMarketplaceOpen = false;
      render();
      void startIntegrationConnection(skillId);
    });
  });
  document.querySelectorAll("[data-marketplace-config]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      const skillId = button.dataset.marketplaceConfig || "";
      if (!skillId) return;
      const definition = getSkillConfigDefinition(skillId);
      skillConfigModal = {
        skillId,
        origin: "integration",
        statusText: definition.statusText || (definition.builtIn
          ? "这是系统内置能力，无需填写第三方授权。"
          : "填写授权信息后保存，系统会自动检查是否可用。"),
        statusTone: definition.builtIn ? "ok" : "warn",
      };
      skillMarketplaceOpen = false;
      render();
    });
  });
  document.querySelectorAll("[data-marketplace-approval]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const entry = getSkillMarketplaceEntry(button.dataset.marketplaceApproval || "");
      if (!entry?.installCandidate) return;
      busy = true;
      render();
      try {
        const payload = await api("/api/skills/install-approval", {
          method: "POST",
          body: JSON.stringify({
            capability: entry.capabilities?.[0] || entry.id,
            candidate: entry.installCandidate,
            requestedBy: "Skill Marketplace",
            missionPlan: {
              id: "manual_skill_marketplace",
              missionTitle: `Install ${entry.name}`,
              requestedCapability: entry.capabilities?.[0] || entry.id,
            },
          }),
        });
        updateFromPayload(payload);
        const approval = payload.approval || marketplaceApprovalForEntry(entry);
        const approved = String(approval?.status || "").toLowerCase() === "approved";
        setSkillMarketplaceNotice(
          approved ? "ok" : "warn",
          approved ? "审批已通过" : "安装审批已创建",
          approved
            ? "当前策略允许自动批准。现在可以生成隔离安装计划。"
            : "CEO 浮窗会向老板请求确认，批准后才能进入隔离安装。",
        );
        ceoAssistantMessage = approved
          ? `「${entry.name}」能力已通过安装审批，可以进入隔离安装计划。`
          : `需要启用「${entry.name}」能力。我已经准备好安装审批：${marketplaceSourceText(entry)}。`;
        localStorage.setItem("ceoAssistantMessage", ceoAssistantMessage);
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "创建安装审批失败", error.message || "请检查版本锁、权限和候选来源。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-marketplace-real-approval]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const entry = getSkillMarketplaceEntry(button.dataset.marketplaceRealApproval || "");
      if (!entry?.installCandidate) return;
      const approval = marketplaceApprovalForEntry(entry, "approved");
      if (!approval) {
        setSkillMarketplaceNotice("warn", "需要先完成审批", "真实安装前必须先有已批准的安装审批。");
        render();
        return;
      }
      busy = true;
      render();
      try {
        const payload = await api("/api/skills/install-approval/approve", {
          method: "POST",
          body: JSON.stringify({
            approvalId: approval.id,
            status: "approved",
            approvedBy: "founder_real_install_approval",
            realInstallApproved: true,
          }),
        });
        updateFromPayload(payload);
        setSkillMarketplaceNotice(
          "ok",
          "真实安装已允许",
          "现在可以在隔离 Runtime 中执行真实 npm/GitHub 安装；执行结果会生成 lock、install record、smoke 和回滚记录。",
        );
        ceoAssistantMessage = `「${entry.name}」真实安装权限已确认。我会让 Code Agent 在隔离 Runtime 中执行，并由 QA 检查 lock、smoke 与回滚记录。`;
        localStorage.setItem("ceoAssistantMessage", ceoAssistantMessage);
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "真实安装授权失败", error.message || "请重新创建安装审批。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-marketplace-install-plan]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const entry = getSkillMarketplaceEntry(button.dataset.marketplaceInstallPlan || "");
      if (!entry?.installCandidate) return;
      const approval = marketplaceApprovalForEntry(entry, "approved");
      if (!approval) {
        setSkillMarketplaceNotice("warn", "需要先完成审批", "外部 Runtime 安装必须先由 CEO 浮窗批准，或在设置里启用代审策略。");
        render();
        return;
      }
      busy = true;
      render();
      try {
        const payload = await api("/api/skills/install-isolated", {
          method: "POST",
          body: JSON.stringify({
            capability: entry.capabilities?.[0] || entry.id,
            candidate: entry.installCandidate,
            manifest: {
              id: entry.id,
              name: entry.name,
              capabilities: entry.capabilities || [],
              adapterModes: entry.adapterModes || ["mock", "real"],
              permissions: entry.permissions || [],
              source: entry.source || {},
            },
            approval,
            executeRealInstall: false,
          }),
        });
        updateFromPayload(payload);
        const result = payload.isolatedInstall || {};
        setSkillMarketplaceNotice(
          result.status === "blocked" || result.status === "failed" ? "blocked" : "ok",
          result.status === "planned" ? "隔离安装计划已生成" : `隔离安装状态：${marketplaceStatusText(result.status)}`,
          result.message || result.code || result.plan?.workspaceDir || "计划已写入隔离 Runtime，等待真实安装或 QA 审查。",
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "隔离安装计划生成失败", error.message || "请检查审批、版本锁和候选来源。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-marketplace-real-install]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const entry = getSkillMarketplaceEntry(button.dataset.marketplaceRealInstall || "");
      if (!entry?.installCandidate) return;
      const approval = marketplaceApprovalForEntry(entry, "approved");
      if (!approval?.realInstallApproved) {
        setSkillMarketplaceNotice("warn", "需要允许真实安装", "隔离安装计划审批不等于真实执行许可。请先允许真实安装。");
        render();
        return;
      }
      busy = true;
      render();
      try {
        const payload = await api("/api/skills/install-isolated", {
          method: "POST",
          body: JSON.stringify({
            capability: entry.capabilities?.[0] || entry.id,
            candidate: entry.installCandidate,
            manifest: {
              id: entry.id,
              name: entry.name,
              capabilities: entry.capabilities || [],
              adapterModes: entry.adapterModes || ["mock", "real"],
              permissions: entry.permissions || [],
              source: entry.source || {},
            },
            approval,
            executeRealInstall: true,
          }),
        });
        updateFromPayload(payload);
        const result = payload.isolatedInstall || {};
        const ok = ["installed", "already_installed"].includes(result.status);
        setSkillMarketplaceNotice(
          ok ? "ok" : "blocked",
          ok ? "真实安装完成" : `真实安装${marketplaceStatusText(result.status)}`,
          result.message || result.code || result.installLog?.code || result.installResult?.recordPath || "安装执行记录已写入 Runtime。",
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "真实安装失败", error.message || "请检查网络、版本锁、权限审批和 smoke test。");
      } finally {
        busy = false;
        render();
      }
    });
  });
  document.querySelectorAll("[data-marketplace-rollback]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      if (busy) return;
      const entry = getSkillMarketplaceEntry(button.dataset.marketplaceRollback || "");
      if (!entry) return;
      busy = true;
      render();
      try {
        const payload = await api("/api/skills/rollback", {
          method: "POST",
          body: JSON.stringify({
            skillId: entry.id,
            rollbackId: button.dataset.marketplaceRollbackId || "",
          }),
        });
        updateFromPayload(payload);
        const result = payload.rollback || {};
        const ok = result.status === "rolled_back";
        setSkillMarketplaceNotice(
          ok ? "ok" : "warn",
          ok ? "回滚已完成" : "没有可回滚快照",
          result.reason || result.code || result.rollbackId || "只有真实安装并生成 rollback snapshot 后才能回滚。",
        );
      } catch (error) {
        setSkillMarketplaceNotice("blocked", "回滚失败", error.message || "请检查 install record / rollback snapshot。");
      } finally {
        busy = false;
        render();
      }
    });
  });
}

function syncSettingsChoiceGroup(input) {
  if (!input?.name) return;
  const scope = input.closest("form") || document;
  scope.querySelectorAll(".settings-choice, .settings-runtime-option").forEach((choice) => {
    const peer = choice.querySelector("input[type='radio']");
    if (!peer || peer.name !== input.name) return;
    peer.checked = peer === input;
    choice.classList.toggle("selected", peer.checked);
    const marker = choice.querySelector("em");
    if (marker && choice.classList.contains("settings-runtime-option")) {
      marker.textContent = peer.checked ? "✓" : "";
    }
  });
}

function bindSettingsChoiceCards() {
  document.querySelectorAll(".settings-choice, .settings-runtime-option").forEach((choice) => {
    const input = choice.querySelector("input[type='radio']");
    if (!input || input.disabled) return;
    choice.addEventListener("click", (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("button, a")) return;
      const changed = !input.checked;
      input.checked = true;
      syncSettingsChoiceGroup(input);
      if (changed) input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    input.addEventListener("change", () => syncSettingsChoiceGroup(input));
  });
}

function bindProfileEvents() {
  if (activeTab === "integrations") bindIntegrationWorkbenchEvents();
  bindSkillMarketplaceEvents();
  bindSettingsChoiceCards();
  document.querySelectorAll("[data-settings-section]").forEach((button) => {
    button.addEventListener("click", () => {
      settingsSection = button.dataset.settingsSection || "general";
      localStorage.setItem("settingsSection", settingsSection);
      render();
    });
  });

  document.getElementById("settingsProfileForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const payload = buildProfilePayload(event.currentTarget);
    const previousProfile = optimisticallyApplyProfilePayload(payload);
    settingsSaveNotice = "正在保存并应用...";
    busy = true;
    render();
    try {
      updateFromPayload(
        await api("/api/profile", {
          method: "PUT",
          body: JSON.stringify(payload),
        }),
      );
      activeTab = "settings";
      settingsSaveNotice = "已保存，并应用到当前账号的全部页面。";
      render();
    } catch (error) {
      state.profile = previousProfile;
      settingsSaveNotice = "保存失败，已恢复保存前的设置。";
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  const settingsForm = document.getElementById("settingsProfileForm");
  settingsForm?.querySelectorAll('[name^="preferences."]').forEach((control) => {
    const eventName = control instanceof HTMLInputElement && control.type === "color" ? "input" : "change";
    control.addEventListener(eventName, () => {
      settingsSaveNotice = "正在预览，点击“保存设置”后永久生效。";
      previewPreferencesFromForm(settingsForm);
      const colorLabel = control.closest(".settings-color-control")?.querySelector("span");
      if (colorLabel && control instanceof HTMLInputElement) colorLabel.textContent = control.value;
      const fontControl = control.closest("[data-font-control]");
      const preview = fontControl?.querySelector(".settings-font-preview");
      if (preview && control instanceof HTMLSelectElement) {
        preview.style.fontFamily = fontControl.dataset.fontControl === "code"
          ? resolveCodeFontStack(control.value)
          : resolveUiFontStack(control.value);
      }
    });
  });

  document.querySelectorAll("[data-profile-section]").forEach((button) => {
    button.addEventListener("click", () => {
      profileSection = button.dataset.profileSection || "overview";
      localStorage.setItem("profileSection", profileSection);
      render();
    });
  });

  document.querySelector("[data-fill-email-provider='163']")?.addEventListener("click", () => {
    const form = document.getElementById("profileForm");
    if (!form) return;
    const pick = (name) => form.querySelector(`[name="${name}"]`);
    const contactEmail = pick("contactEmail")?.value || pick("email.username")?.value || "";
    const fromName = pick("companyName")?.value || pick("ownerName")?.value || contactEmail;
    if (pick("email.enabled")) pick("email.enabled").checked = true;
    if (pick("email.scanEnabled")) pick("email.scanEnabled").checked = true;
    if (pick("email.imapHost")) pick("email.imapHost").value = "imap.163.com";
    if (pick("email.imapPort")) pick("email.imapPort").value = "993";
    if (pick("email.smtpHost")) pick("email.smtpHost").value = "smtp.163.com";
    if (pick("email.smtpPort")) pick("email.smtpPort").value = "465";
    if (pick("email.username") && contactEmail) pick("email.username").value = contactEmail;
    if (pick("email.fromName") && !pick("email.fromName").value) pick("email.fromName").value = fromName;
  });

  document.querySelectorAll("[data-test-skill]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      const skillId = button.dataset.testSkill;
      const mode = button.dataset.mode || "mock";
      busy = true;
      render();
      try {
        const payload = await api(`/api/skills/${skillId}/test`, {
          method: "POST",
          body: JSON.stringify({ mode }),
        });
        updateFromPayload(payload);
        activeTab = "integrations";
        if (mode === "real") {
          const message = ownerPreflightStatusMessage(payload.toolRun || {});
          if (message) alert(message);
        }
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-validate-skill]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      const skillId = button.dataset.validateSkill;
      busy = true;
      render();
      try {
        const payload = await api(`/api/skills/${skillId}/validate`, {
          method: "POST",
          body: JSON.stringify({ mode: "real" }),
        });
        updateFromPayload(payload);
        activeTab = "integrations";
        if (payload.validation?.status === "blocked") {
          alert(ownerSkillActionMessage(skillId, "当前能力还缺少配置或授权。"));
        }
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-skill-toggle]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const skillId = button.dataset.skillToggle;
      const enabled = button.dataset.enabled === "true";
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/skills/${skillId}/config`, {
            method: "PATCH",
            body: JSON.stringify({ enabled, mode: "real" }),
          }),
        );
        activeTab = "integrations";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-profile-toggle]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const section = button.dataset.profileToggle;
      const enabled = button.dataset.enabled === "true";
      if (!section || section === "datasources") return;
      const currentProfile = getProfile();
      const nextProfile = {
        ...currentProfile,
        [section]: {
          ...(currentProfile[section] || {}),
          enabled,
        },
      };
      busy = true;
      render();
      try {
        updateFromPayload(
          await api("/api/profile", {
            method: "PUT",
            body: JSON.stringify(nextProfile),
          }),
        );
        activeTab = "integrations";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-connect-source]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      const profile = getProfile();
      const type = button.dataset.connectSource;
      const names = {
        douyin: profile.companyName ? `${profile.companyName} Douyin merchant backend` : "Douyin merchant backend",
        table: profile.companyName ? `${profile.companyName} business table` : "Excel / CSV business table",
        webhook: profile.companyName ? `${profile.companyName} event webhook` : "Generic event webhook",
      };
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/data-sources/${type}/connect`, {
            method: "POST",
            body: JSON.stringify({
              accountName: names[type],
              name: names[type],
              mode: type === "webhook" ? "incoming_webhook" : "csv_import",
            }),
          }),
        );
        activeTab = "integrations";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-sync-source]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        updateFromPayload(await api(`/api/data-sources/${button.dataset.syncSource}/sync`, { method: "POST" }));
        activeTab = "integrations";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-import-source]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      const sourceId = button.dataset.importSource;
      const textarea = Array.from(document.querySelectorAll("[data-source-import]")).find((item) => item.dataset.sourceImport === sourceId);
      const csvText = String(textarea?.value || "").trim();
      if (!csvText) return alert("璇峰厛绮樿创 CSV 鏁版嵁銆?");
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/data-sources/${sourceId}/import`, {
            method: "POST",
            body: JSON.stringify({ csvText }),
          }),
        );
        activeTab = "integrations";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-sample-csv]").forEach((button) => {
    button.addEventListener("click", () => {
      const type = button.dataset.sampleCsv;
      const samples = {
        douyin: [
          "鏍囬,璇存槑,璇佹嵁,涓ラ噸绋嬪害,鎸囨爣,鏁板€?鍩哄噯,鏃堕棿",
          "鏂板宸瘎闆嗕腑鍦ㄥ彂璐ф椂鏁?鏂板4鏉′綆鍒嗚瘎浠峰叧閿瘝涓哄彂璐ф參鍜屽鏈嶆湭鍥炲,badReviews=4,high,badReviews,4,1,",
          "楂樻剰鍚戠嚎绱㈣秴杩?4灏忔椂鏈窡杩?3涓暀璧勭嚎绱㈡病鏈夊鏈嶈窡杩涜褰?overdueLeads=3,high,overdueLeads,3,0,",
        ].join("\n"),
        table: [
          "鏍囬,璇存槑,璇佹嵁,涓ラ噸绋嬪害,鎸囨爣,鏁板€?鍩哄噯,鏃堕棿",
          "鎶ヤ环浣庝簬鎴愭湰绾?瀹㈡埛A鎶ヤ环浣庝簬鏈€浣庢瘺鍒╄姹?price=880 baseline=1200,high,price,880,1200,",
          "搴撳瓨浣庝簬瀹夊叏绾?SKU-1001 褰撳墠搴撳瓨鍙墿 3 浠?stock=3 baseline=20,medium,stock,3,20,",
        ].join("\n"),
      };
      const csv = samples[type] || samples.table;
      const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${type || "business"}-signals-template.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });
  });

  document.querySelectorAll("[data-source-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/data-sources/${button.dataset.sourceStatus}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: button.dataset.status }),
          }),
        );
        activeTab = "integrations";
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelector("[data-test-notification]")?.addEventListener("click", async () => {
    if (busy) return;
    const form = document.getElementById("profileForm");
    if (!form) return;
    busy = true;
    render();
    try {
      const saved = await api("/api/profile", {
        method: "PUT",
        body: JSON.stringify(buildProfilePayload(form)),
      });
      updateFromPayload(saved);
      const result = await api("/api/notifications/test", { method: "POST", body: JSON.stringify({}) });
      updateFromPayload(result);
      const status = result.delivery?.status || result.toolRun?.status || "unknown";
      alert(`娴嬭瘯鎺ㄩ€佺粨鏋滐細${status}`);
      activeTab = "integrations";
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.querySelector("[data-douyin-message-suggest]")?.addEventListener("click", async () => {
    if (busy) return;
    const textarea = document.querySelector("[data-douyin-message-input]");
    const content = String(textarea?.value || "").trim();
    if (!content) return alert("璇峰厛绮樿创涓€鏉℃姈闊崇淇°€?");
    busy = true;
    render();
    try {
      const payload = await api("/api/douyin/messages/suggest-reply", {
        method: "POST",
        body: JSON.stringify({ content, customerName: "鎶栭煶瀹㈡埛" }),
      });
      douyinReplyDraft = payload.suggestion || null;
      updateFromPayload(payload);
      activeTab = "integrations";
      profileSection = "douyin_messages";
      localStorage.setItem("profileSection", profileSection);
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.getElementById("profileForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const savingProfileModal = Boolean(profileConfigModal);
    const savingProfileSection = profileConfigModal?.section || "";
    const savingProfileOrigin = profileConfigModal?.origin || "";
    const deploymentResumePrompt = savingProfileSection === "deployment" ? ceoDeploymentResumePrompt : "";
    const payload = buildProfilePayload(event.currentTarget);
    const deploymentResumeProvider = deploymentResumePrompt
      ? (payload.deployment?.preferredProvider || ceoDeploymentDecision?.provider || "")
      : "";
    const previousProfile = optimisticallyApplyProfilePayload(payload);
    let integrationResumeMissionId = "";
    let integrationResumePluginId = "";
    busy = true;
    render();
    try {
      updateFromPayload(
        await api("/api/profile", {
          method: "PUT",
          body: JSON.stringify(payload),
        }),
      );
      const deploymentReady = Boolean(state?.deploymentTargets?.selectedReady);
      if (deploymentResumePrompt && deploymentResumeProvider) {
        ceoDeploymentDecision = {
          provider: deploymentResumeProvider,
          explicitlyConfirmed: true,
          confirmedAt: new Date().toISOString(),
        };
      }
      if (savingProfileModal) {
        profileConfigModal = deploymentResumePrompt && !deploymentReady
          ? { section: "deployment", origin: savingProfileOrigin }
          : null;
      } else {
        activeTab = "integrations";
      }
      if (integrationPendingResume?.missionId) {
        const configuredPlugin = integrationPluginFromId(integrationPendingResume.pluginId);
        if (configuredPlugin?.ready) {
          const resumeState = { ...integrationPendingResume };
          integrationPendingResume = null;
          if (!openNextIntegrationAuthorization(resumeState)) {
            integrationResumeMissionId = resumeState.missionId;
            integrationResumePluginId = resumeState.pluginId;
            integrationWorkbenchNotice = {
              tone: "working",
              title: "全部连接已保存",
              message: "正在回到原任务，并从能力阻塞处继续执行。",
            };
          }
        }
      }
      render();
      if (deploymentResumePrompt && deploymentReady) {
        ceoDeploymentResumePrompt = "";
        window.setTimeout(() => {
          void resumeCeoPromptAfterDeploymentChoice(
            deploymentResumePrompt,
            deploymentResumeProvider,
          );
        }, 0);
      } else if (deploymentResumePrompt && !deploymentReady) {
        alert("当前部署方式仍缺少必要配置，请补全标记为必需的授权信息后再保存。");
      }
    } catch (error) {
      state.profile = previousProfile;
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
    if (integrationResumeMissionId) {
      await resumeMissionAfterIntegrationConfiguration(integrationResumeMissionId, integrationResumePluginId);
    }
  });

  document.getElementById("enterpriseSecurityForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    render();
    try {
      updateFromPayload(
        await api("/api/enterprise-security", {
          method: "PUT",
          body: JSON.stringify(buildEnterpriseSecurityPayload(event.currentTarget)),
        }),
      );
      activeTab = "settings";
      render();
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.getElementById("skillApprovalPolicyForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const payload = buildProfilePayload(event.currentTarget);
    const previousProfile = optimisticallyApplyProfilePayload(payload);
    busy = true;
    render();
    try {
      updateFromPayload(
        await api("/api/profile", {
          method: "PUT",
          body: JSON.stringify(payload),
        }),
      );
      activeTab = "settings";
      render();
    } catch (error) {
      state.profile = previousProfile;
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });
}

document.addEventListener("submit", (event) => {
  if (event.target?.id !== "missionForm") return;
  event.preventDefault();
  void submitMissionForm(event.target);
});

document.addEventListener("click", (event) => {
  const logoutButton = event.target?.closest?.("[data-account-logout]");
  if (logoutButton) {
    event.preventDefault();
    event.stopPropagation();
    openLogoutConfirmModal();
    return;
  }

  const confirmLogoutButton = event.target?.closest?.("[data-confirm-account-logout]");
  if (confirmLogoutButton) {
    event.preventDefault();
    event.stopPropagation();
    void logoutAccountFromUi();
    return;
  }

  const closeLogoutTarget = event.target?.closest?.("[data-close-logout-confirm]");
  if (closeLogoutTarget) {
    if (closeLogoutTarget.classList.contains("pricing-backdrop") && event.target !== closeLogoutTarget) return;
    event.preventDefault();
    event.stopPropagation();
    closeLogoutConfirmModal();
    return;
  }

  const submitButton = event.target.closest("[data-submit-mission]");
  if (!submitButton) return;
  event.preventDefault();
  void submitMissionForm(submitButton.closest("form"));
});

function bindChatEvents() {
  const chatWindow = document.getElementById("chatWindow");
  if (chatWindow) chatWindow.scrollTop = chatWindow.scrollHeight;
  document.getElementById("conversationSelect")?.addEventListener("change", (event) => {
    activeConversationId = event.target.value;
    render();
  });
  document.getElementById("chatForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const content = String(form.get("content") || "").trim();
    if (!content) return;
    busy = true;
    render();
    try {
      const payload = await api("/api/chat", {
        method: "POST",
        body: JSON.stringify({
          conversationId: activeConversationId,
          customerName: form.get("customerName"),
          content,
        }),
      });
      updateFromPayload(payload);
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });
}

function bindRunEvents() {
  document.querySelectorAll("[data-agent-run]").forEach((row) => {
    row.addEventListener("click", () => {
      selectedAgentRunId = row.dataset.agentRun;
      render();
    });
  });
  document.querySelectorAll("[data-run]").forEach((row) => {
    row.addEventListener("click", () => {
      selectedRunId = row.dataset.run;
      activeTab = "chat";
      render();
    });
  });
}

function bindTicketEvents() {
  document.querySelectorAll(".ticket-form").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const resolution = String(formData.get("resolution") || "").trim();
      if (!resolution) return alert("璇疯緭鍏ヤ汉宸ュ洖澶?");
      updateFromPayload(
        await api(`/api/tickets/${event.currentTarget.dataset.ticket}/resolve`, {
          method: "POST",
          body: JSON.stringify({
            resolution,
            saveToKnowledge: Boolean(formData.get("saveToKnowledge")),
          }),
        }),
      );
    });
  });
}

function bindKnowledgeEvents() {
  document.querySelectorAll("[data-knowledge-scope]").forEach((button) => {
    button.addEventListener("click", () => {
      knowledgeScope = button.dataset.knowledgeScope || "all";
      knowledgeCategoryFilter = "";
      editingKnowledgeId = null;
      runPages.knowledge = 1;
      localStorage.setItem("knowledgeScope", knowledgeScope);
      localStorage.setItem("knowledgeCategoryFilter", knowledgeCategoryFilter);
      render();
    });
  });
  document.querySelectorAll("[data-knowledge-category]").forEach((button) => {
    button.addEventListener("click", () => {
      knowledgeScope = "customerService";
      knowledgeCategoryFilter = button.dataset.knowledgeCategory || "";
      editingKnowledgeId = null;
      runPages.knowledge = 1;
      localStorage.setItem("knowledgeScope", knowledgeScope);
      localStorage.setItem("knowledgeCategoryFilter", knowledgeCategoryFilter);
      render();
    });
  });
  document.getElementById("knowledgeForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const docId = event.currentTarget.dataset.docId;
    const method = docId ? "PUT" : "POST";
    const endpoint = docId ? `/api/knowledge/${docId}` : "/api/knowledge";
    const payload = {
      title: form.get("title"),
      type: form.get("type"),
      status: form.get("status"),
      source: form.get("source"),
      question: form.get("question"),
      answer: form.get("answer"),
      aliases: form.get("aliases"),
      tags: form.get("tags"),
      content: form.get("content"),
    };
    if (knowledgeScope === "customerService") {
      const tags = new Set(splitCsv(payload.tags));
      tags.add("瀹㈡湇鐭ヨ瘑");
      if (knowledgeCategoryFilter) tags.add(`cs:${knowledgeCategoryFilter}`);
      payload.source = "customer_service";
      payload.tags = [...tags].join(", ");
    }
    busy = true;
    render();
    try {
      const response = await api(endpoint, {
        method,
        body: JSON.stringify(payload),
      });
      editingKnowledgeId = null;
      updateFromPayload(response);
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.getElementById("cancelKnowledgeEdit")?.addEventListener("click", () => {
    editingKnowledgeId = null;
    render();
  });

  document.querySelectorAll("[data-edit-doc]").forEach((button) => {
    button.addEventListener("click", () => {
      editingKnowledgeId = button.dataset.editDoc;
      render();
      document.getElementById("knowledgeForm")?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  });

  document.querySelectorAll("[data-toggle-doc]").forEach((button) => {
    button.addEventListener("click", async () => {
      const doc = state.knowledgeDocuments.find((item) => item.id === button.dataset.toggleDoc);
      if (!doc) return;
      const nextStatus = doc.status === "inactive" ? "active" : "inactive";
      busy = true;
      render();
      try {
        updateFromPayload(
          await api(`/api/knowledge/${doc.id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: nextStatus }),
          }),
        );
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
}

function bindEvalEvents() {
  document.getElementById("runEval")?.addEventListener("click", async () => {
    busy = true;
    render();
    try {
      updateFromPayload(await api("/api/eval/run", { method: "POST" }));
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.getElementById("evalCaseForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const caseId = event.currentTarget.dataset.caseId;
    const method = caseId ? "PUT" : "POST";
    const endpoint = caseId ? `/api/eval/cases/${caseId}` : "/api/eval/cases";
    busy = true;
    render();
    try {
      const response = await api(endpoint, {
        method,
        body: JSON.stringify({
          question: form.get("question"),
          expectedIntent: form.get("expectedIntent"),
          expectedRoute: form.get("expectedRoute"),
          expectedReplyIncludes: form.get("expectedReplyIncludes"),
        }),
      });
      editingEvalCaseId = null;
      updateFromPayload(response);
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
    }
  });

  document.getElementById("cancelEvalEdit")?.addEventListener("click", () => {
    editingEvalCaseId = null;
    render();
  });

  document.querySelectorAll("[data-edit-eval]").forEach((button) => {
    button.addEventListener("click", () => {
      editingEvalCaseId = button.dataset.editEval;
      render();
      document.getElementById("evalCaseForm")?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  });

  document.querySelectorAll("[data-delete-eval]").forEach((button) => {
    button.addEventListener("click", async () => {
      const testCase = state.evalCases.find((item) => item.id === button.dataset.deleteEval);
      if (!testCase) return;
      if (!confirm(`纭鍒犻櫎璇勬祴鐢ㄤ緥锛焅n${testCase.question}`)) return;
      busy = true;
      render();
      try {
        const response = await api(`/api/eval/cases/${testCase.id}`, { method: "DELETE" });
        if (editingEvalCaseId === testCase.id) editingEvalCaseId = null;
        updateFromPayload(response);
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });
}

window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
  if (getProfilePreferences().theme === "system") applyProfilePreferences();
});

loadState().catch((error) => {
  app.innerHTML = `<div class="boot-screen"><p>${escapeHtml(error.message)}</p></div>`;
});
