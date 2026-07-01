const app = document.getElementById("app");

const tabs = [
  { id: "ceo", label: "CEO 宸ヤ綔鍙?", sub: "Mission Desk" },
  { id: "runs", label: "杩愯杩借釜", sub: "Runs / Tracing" },
  { id: "watch", label: "鐩戞帶浠诲姟", sub: "Watch Missions" },
  { id: "deliveries", label: "浜や粯浜х墿", sub: "Deliverables" },
  { id: "knowledge", label: "鐭ヨ瘑搴?", sub: "Knowledge Base" },
  { id: "datasources", label: "鏁版嵁婧?", sub: "Data Sources" },
  { id: "integrations", label: "闆嗘垚涓績", sub: "Integrations" },
];

const appTabs = [
  { id: "ceo", label: "CEO 宸ヤ綔鍙?", sub: "Mission Desk" },
  { id: "watch", label: "鏅鸿兘浠诲姟", sub: "Watch Missions" },
  { id: "customerService", label: "鏅鸿兘瀹㈡湇", sub: "Customer Service" },
  { id: "deliveries", label: "浜や粯浜х墿", sub: "Deliverables" },
  { id: "knowledge", label: "鐭ヨ瘑搴?", sub: "Knowledge Base" },
  { id: "integrations", label: "闆嗘垚涓績", sub: "Integrations" },
];

const pipeline = [
  ["Receive", "鎺ユ敹瀹㈡埛娑堟伅"],
  ["Classify", "璇嗗埆鎰忓浘鍜岄闄?"],
  ["Retrieve", "妫€绱紒涓氱煡璇嗗簱"],
  ["Generate", "鐢熸垚甯︿緷鎹殑鍥炲"],
  ["Route", "鑷姩鍥炲鎴栬浆浜哄伐"],
  ["Review", "澶嶇洏骞舵矇娣€鐭ヨ瘑"],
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
let customerServiceRealtimeStatus = "idle";
let customerServiceNotice = "";
let editingKnowledgeId = null;
let knowledgeScope = localStorage.getItem("knowledgeScope") || "all";
let knowledgeCategoryFilter = localStorage.getItem("knowledgeCategoryFilter") || "";
let editingEvalCaseId = null;
let busy = false;
let missionExecution = null;
let deliveryNoticeMissionId = null;
let ceoDraftIsNew = false;
let sidebarCollapsed = localStorage.getItem("sidebarCollapsed") === "true";
let runtimeTick = Date.now();
let runtimeTicker = null;
let readmeModal = null;
let manifestModal = null;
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
let skillConfigModal = null;
let profileConfigModal = null;
let customerServiceChannelModal = null;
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
let profileSection = localStorage.getItem("profileSection") || "overview";
let douyinReplyDraft = null;
let expandedMissionGroups = new Set();
let missionHistoryCollapsed = localStorage.getItem("missionHistoryCollapsed") !== "false";
let missionHistoryDrawerOpen = localStorage.getItem("missionHistoryDrawerOpen") === "true";
let ceoOpsDrawer = localStorage.getItem("ceoOpsDrawer") || "";
let ceoOpsDrawers = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("ceoOpsDrawers") || "[]");
    return Array.isArray(saved) ? saved.filter(Boolean) : [];
  } catch {
    return ceoOpsDrawer ? [ceoOpsDrawer] : [];
  }
})();
let ceoOpsMotion = "";
let ceoOpsEnteringDrawer = "";
let ceoOpsMotionTimer = null;
let ceoOpsMotionStartedAt = 0;
let ceoCanvasMode = localStorage.getItem("ceoCanvasMode") === "true";
let pendingAttachments = [];
let uploadingAttachments = [];
let attachmentUploadError = "";
let pendingCeoCommand = null;
let integrationWorkbenchPlacements = null;
let ceoAssistantMessage = localStorage.getItem("ceoAssistantMessage") || "";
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
    title: "鎶栭煶鍟嗘埛缁忚惀寮傚父鐩戞帶",
    prompt: "姣忓ぉ鏃╀笂 8 鐐圭洃鎺ф垜鎶栭煶鍚庡彴鐨勫晢鎴锋暟鎹紝閲嶇偣鐪嬮€€娆剧巼寮傚父銆佹柊澧炲樊璇勩€佺嚎绱㈡湭璺熻繘銆佹垚浜や笅闄嶏紝鏈€澶氱粰鎴?5 鏉★紝鐢熸垚涓€灞忔竻鍗曘€?",
  },
  {
    title: "瀹㈡埛娴佸け / 鏈窡杩涚洃鎺?",
    prompt: "姣忓ぉ涓嬪崍 6 鐐瑰府鎴戠湅瀹㈡埛娴佸け鍜屾湭璺熻繘椋庨櫓锛屼粠閭銆丆RM銆佸伐鍗曞拰瀹㈡埛琛ㄩ噷鎵惧紓甯革紝鏈€澶氱粰鎴?5 鏉★紝骞剁粰鍑轰笅涓€姝ュ姩浣溿€?",
  },
  {
    title: "鎶ヤ环 / 璁㈠崟 / 搴撳瓨寮傚父鐩戞帶",
    prompt: "姣忓ぉ鏃╀笂 9 鐐圭洃鎺ц鍗曡〃銆佹姤浠疯〃鍜屽簱瀛樿〃锛屽彂鐜颁綆姣涘埄鎶ヤ环銆佸紓甯歌鍗曘€佸簱瀛樹綆浜庡畨鍏ㄧ嚎鏃舵渶澶氱粰鎴?5 鏉★紝鍙戠粰璐熻矗浜恒€?",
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
  ["鏉╂ɑ鐥呴張?Mission", "杩樻病鏈?Mission"],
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

function repairMojibakeText(value) {
  let text = String(value ?? "");
  for (const [broken, fixed] of mojibakeTextFixes) {
    text = text.replaceAll(broken, fixed);
  }
  return text;
}

function cleanDisplayText(value) {
  const text = repairMojibakeText(value).replace(/\uFFFD\?/g, "").replace(/\uFFFD/g, "");
  const questionCount = (text.match(/\?/g) || []).length;
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const alphaNumberCount = (text.match(/[A-Za-z0-9]/g) || []).length;
  if (/\?{4,}/.test(text) && questionCount > cjkCount + alphaNumberCount) {
    return "鍘嗗彶鏂囨湰缂栫爜鎹熷潖锛屽凡闅愯棌";
  }
  return text;
}

function repairRenderedHtml(html) {
  return repairMojibakeText(html);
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
  if (type === "douyin") return "鎶栭煶鍟嗘埛鍚庡彴鏁版嵁婧?";
  if (type === "table") return "Excel/CSV 涓氬姟琛ㄦ暟鎹簮";
  if (type === "webhook") return "浜嬩欢鎺ユ敹鏁版嵁婧?";
  return "鏁版嵁婧?";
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
      <button class="btn small" type="button" data-page-scope="${escapeHtml(scope)}" data-page-action="prev" ${pager.page <= 1 ? "disabled" : ""}>涓婁竴椤?/button>
      <span>${pager.start}-${pager.end} / ${pager.total} 路 绗?"${pager.page}/${pager.pageCount} 椤?/span>
      <button class="btn small" type="button" data-page-scope="${escapeHtml(scope)}" data-page-action="next" ${pager.page >= pager.pageCount ? "disabled" : ""}>涓嬩竴椤?/button>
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
    render();
  }, 1000);
}

function stopRuntimeTicker() {
  if (!runtimeTicker) return;
  clearInterval(runtimeTicker);
  runtimeTicker = null;
  runtimeTick = Date.now();
}

function setMissionExecution(nextExecution) {
  missionExecution = nextExecution;
  if (missionExecution) {
    startRuntimeTicker();
    startLiveStatePolling({ reason: "mission_execution", durationMs: 10 * 60 * 1000 });
  } else {
    stopRuntimeTicker();
  }
}

function isCeoWorking() {
  return Boolean(busy || missionExecution);
}

function normalizeLiveStatus(value = "") {
  return String(value || "").trim().toLowerCase();
}

function hasActiveLiveState(nextState = state) {
  if (!nextState) return false;
  const activeMissionStatuses = new Set(["queued", "running", "dispatched", "reviewing", "processing"]);
  const activeRunStatuses = new Set(["queued", "running", "processing", "pending"]);
  const recentMissions = (nextState.missions || []).slice(0, 8);
  if (recentMissions.some((mission) => activeMissionStatuses.has(normalizeLiveStatus(mission.status)))) return true;
  if (recentMissions.some((mission) => {
    const capStatus = normalizeLiveStatus(mission.capabilityAcquisition?.status);
    return capStatus && !["completed", "ready", "blocked", "failed"].includes(capStatus);
  })) return true;
  if ((nextState.agentRuns || []).slice(0, 20).some((run) => activeRunStatuses.has(normalizeLiveStatus(run.status)))) return true;
  if ((nextState.toolRuns || []).slice(0, 20).some((run) => activeRunStatuses.has(normalizeLiveStatus(run.status)))) return true;
  return false;
}

function buildLiveStateSignature(nextState = state) {
  if (!nextState) return "";
  const compactMission = (mission) => ({
    id: mission.id,
    status: mission.status,
    updatedAt: mission.updatedAt || mission.completedAt || mission.createdAt,
    deliveryStatus: mission.delivery?.status,
    capabilityAcquisition: mission.capabilityAcquisition ? {
      status: mission.capabilityAcquisition.status,
      toolRunId: mission.capabilityAcquisition.toolRunId,
      missingCapabilities: mission.capabilityAcquisition.missingCapabilities,
      postGapStatus: mission.capabilityAcquisition.postGap?.status,
      updatedAt: mission.capabilityAcquisition.updatedAt,
    } : null,
    workers: (mission.workers || []).map((worker) => ({
      role: worker.role,
      status: worker.status,
      updatedAt: worker.updatedAt || worker.endedAt || worker.startedAt,
    })),
    artifacts: agentStages.map((stage) => Boolean(mission[`${stage.key}Artifact`])),
  });
  const compactRun = (run) => ({
    id: run.id,
    missionId: run.missionId || run.input?.missionId,
    tool: run.tool,
    worker: run.worker,
    status: run.status,
    updatedAt: run.updatedAt || run.finishedAt || run.endedAt || run.startedAt || run.createdAt,
    error: run.error || run.output?.error || "",
  });
  return JSON.stringify({
    activeTab,
    selectedMissionId,
    missions: (nextState.missions || []).slice(0, 12).map(compactMission),
    agentRuns: (nextState.agentRuns || []).slice(0, 20).map(compactRun),
    toolRuns: (nextState.toolRuns || []).slice(0, 20).map(compactRun),
    deliveries: (nextState.deployments || []).slice(0, 8).map((item) => ({
      id: item.id,
      missionId: item.missionId,
      status: item.status,
      updatedAt: item.updatedAt || item.createdAt,
    })),
  });
}

function ensureStateSelections() {
  if (!activeConversationId && state?.conversations?.[0]) activeConversationId = state.conversations[0].id;
  if (!selectedRunId && state?.workflowRuns?.[0]) selectedRunId = state.workflowRuns[0].id;
  if (!selectedAgentRunId && state?.agentRuns?.[0]) selectedAgentRunId = state.agentRuns[0].id;
  if (!selectedMissionId && state?.missions?.[0]) selectedMissionId = state.missions[0].id;
}

function syncCeoAssistantFromMission(mission = null) {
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
    const nextState = await api("/api/state");
    liveStateLastError = "";
    applyLiveStateSnapshot(nextState);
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

function restoreScrollState(scrollState) {
  if (!scrollState) return;
  requestAnimationFrame(() => {
    const set = (selector, value) => {
      const node = document.querySelector(selector);
      if (node) node.scrollTop = value || 0;
    };
    const shouldRestoreScroll = activeTab !== "ceo";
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

function getRunningElapsed(missionId, stageKey) {
  if (
    missionExecution?.missionId !== missionId ||
    missionExecution?.runningKey !== stageKey ||
    !missionExecution?.startedAt
  ) {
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

function getMissionPlanBlockers(mission = {}) {
  const plan = getMissionPlan(mission);
  const blockers = [
    ...(Array.isArray(plan?.blockingConfig) ? plan.blockingConfig : []),
    ...(Array.isArray(plan?.missingInformation) ? plan.missingInformation : []),
    ...getMissionPlanIssues(mission)
      .filter((issue) => issue.severity === "blocking")
      .map((issue) => [issue.code, issue.target, issue.message].filter(Boolean).join(" "))
      .filter(Boolean),
    ...getCapabilityAcquisitionBlockers(mission),
  ].filter(Boolean);
  return [...new Set(blockers.map((item) => String(item || "").trim()).filter(Boolean))];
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
  const missingCapabilities = uniqueStrings([
    ...(meta?.missingCapabilities || []),
    ...(run?.input?.missingCapabilities || []),
    ...(output.gap?.missing || []),
  ]);
  const installed = Array.isArray(acquisition.installed) ? acquisition.installed : [];
  const blocked = [
    ...(Array.isArray(acquisition.blocked) ? acquisition.blocked : []),
    ...(Array.isArray(postGap.blocked) ? postGap.blocked : []),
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
    sourceResolutions: Array.isArray(sourceResolution.resolutions) ? sourceResolution.resolutions : [],
    toolRun: run,
    updatedAt: meta?.updatedAt || run?.updatedAt || run?.finishedAt || run?.createdAt || "",
    ready: isCompleted && !isBlocked,
  };
}

function getCapabilityAcquisitionBlockers(mission = {}) {
  const summary = getCapabilityAcquisitionSummary(mission);
  if (!summary || summary.status === "completed") return [];
  return [
    ...summary.postMissing.map((item) => `缂哄皯鑳藉姏锛?{item}`),
    ...summary.blocked.map((item) => item.reason || item.code || item.requested || item.skillId || item.capability || "鑳藉姏琛ラ綈琚樆濉?"),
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
    title: "鐩戞帶浠诲姟",
    families: ["watch"],
    action: buildWatchDeliverableAction,
    supplemental: (mission) => renderWatchMissionArtifactBoard(mission),
  },
  {
    id: "document",
    kind: "document",
    title: "浜や粯鏂囨。",
    families: ["document"],
    action: buildDocumentDeliverableAction,
    supplemental: (mission) => renderDocumentDeliveryPanel(mission),
  },
  {
    id: "app",
    kind: "app",
    title: "浜や粯搴旂敤",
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
    title: "鍥惧舰浜や粯",
    families: ["graphic"],
    action: buildGraphicDeliverableAction,
    supplemental: (mission) => renderGraphicDeliveryPanel(mission),
  },
  {
    id: "owner_reply",
    kind: "owner_reply",
    title: "CEO 鍥炲",
    families: ["owner_reply"],
    action: buildOwnerReplyDeliverableAction,
    supplemental: () => "",
  },
  {
    id: "worker_artifacts",
    kind: "worker_artifacts",
    title: "Worker 浜х墿",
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
    title: "杩炴帴 Composio 澶栭儴搴旂敤",
    summary: "鐢ㄤ簬璁?CEO 璋冪敤绗笁鏂圭郴缁熼噷鐨勫姩浣滐紝渚嬪 CRM銆佽〃鏍笺€佸鏈嶃€侀」鐩鐞嗗伐鍏枫€?",
    docsUrl: "https://docs.composio.dev/",
    setupUrl: "https://app.composio.dev/",
    fields: [
      { name: "apiKey", label: "Composio API Key", type: "password", required: true, placeholder: "鍦?Composio 鎺у埗鍙板垱寤?API Key" },
      { name: "accountLabel", label: "璐﹀彿澶囨敞", placeholder: "渚嬪锛氬叕鍙?Composio 璐﹀彿" },
    ],
  },
  google_workspace: {
    title: "杩炴帴 Google Workspace",
    summary: "鐢ㄤ簬璇诲彇 Gmail銆丏rive銆丼heets銆丆alendar銆丏ocs锛屼篃鍙互鍙戦€侀偖浠跺拰澶勭悊闄勪欢銆?",
    docsUrl: "https://developers.google.com/workspace/guides/create-credentials",
    setupUrl: "https://console.cloud.google.com/apis/credentials",
    fields: [
      { name: "clientId", label: "OAuth Client ID", required: true, placeholder: "Google Cloud OAuth Client ID" },
      { name: "clientSecret", label: "OAuth Client Secret", type: "password", required: true, placeholder: "鐣欑┖鍒欎繚鐣欏凡淇濆瓨瀵嗛挜" },
      { name: "refreshToken", label: "Refresh Token", type: "password", placeholder: "鐢ㄤ簬闀挎湡璇诲彇閭欢鍜屾枃浠?" },
      { name: "serviceAccountJson", label: "Service Account JSON", textarea: true, placeholder: "涔熷彲浠ョ矘璐存湇鍔¤处鍙?JSON" },
      { name: "delegatedUser", label: "榛樿鐢ㄦ埛閭", placeholder: "渚嬪 boss@company.com" },
    ],
  },
  document_office: {
    title: "鏈湴鏂囨。鑳藉姏",
    summary: "PDF銆乄ord銆丒xcel銆丳PT 鐨勮鍙栥€佹€荤粨銆佺鍚嶃€佹按鍗板拰浜や粯鑳藉姏宸插唴缃湪褰撳墠绯荤粺銆?",
    builtIn: true,
    fields: [],
  },
  azure_document_intelligence: {
    title: "杩炴帴 Azure Document Intelligence",
    summary: "鐢ㄤ簬浼佷笟绾?OCR銆佸鏉?PDF 鐗堥潰銆佽〃鏍兼娊鍙栥€佹贩鍚堟绱㈠拰寮曠敤杩芥函銆?",
    docsUrl: "https://learn.microsoft.com/azure/ai-services/document-intelligence/",
    setupUrl: "https://portal.azure.com/",
    fields: [
      { name: "endpoint", label: "Document Intelligence Endpoint", required: true, placeholder: "https://xxx.cognitiveservices.azure.com/" },
      { name: "apiKey", label: "Document Intelligence Key", type: "password", required: true, placeholder: "Azure 璧勬簮 Key" },
      { name: "searchEndpoint", label: "Azure Search Endpoint", placeholder: "https://xxx.search.windows.net" },
      { name: "searchKey", label: "Azure Search Key", type: "password", placeholder: "鐢ㄤ簬娣峰悎妫€绱?" },
      { name: "indexName", label: "Search Index Name", placeholder: "渚嬪 documents" },
    ],
  },
  firecrawl_web_access: {
    title: "杩炴帴 Firecrawl 缃戦〉閲囬泦",
    summary: "鐢ㄤ簬鍏紑缃戦〉鎶撳彇銆佷环鏍煎彉鍖栫洃鎺с€佺綉椤靛唴瀹规娊鍙栧拰鍙巿鏉冮〉闈㈤噰闆嗐€?",
    docsUrl: "https://docs.firecrawl.dev/",
    setupUrl: "https://www.firecrawl.dev/app/api-keys",
    fields: [
      { name: "apiKey", label: "Firecrawl API Key", type: "password", required: true, placeholder: "Firecrawl 鎺у埗鍙?API Key" },
    ],
  },
  webapp_testing: {
    title: "椤甸潰鑷姩楠屾敹鑳藉姏",
    summary: "鐢ㄤ簬璁?QA Agent 鎵撳紑浜や粯缃戦〉銆佹墽琛岀偣鍑汇€佹埅鍥俱€佹柇瑷€鍜屽洖褰掓鏌ャ€傚綋鍓嶄负鏈満杩愯鑳藉姏銆?",
    builtIn: true,
    fields: [],
  },
  cloudflare_runtime: {
    title: "杩炴帴 Cloudflare 鍙戝竷杩愯鏃?",
    summary: "鐢ㄤ簬鍏綉閮ㄧ讲銆佸畾鏃朵换鍔°€乄orker銆丏urable Objects 鍜岀敓浜ц闂叆鍙ｃ€?",
    docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
    setupUrl: "https://dash.cloudflare.com/profile/api-tokens",
    fields: [
      { name: "apiKey", label: "Cloudflare API Token", type: "password", required: true, placeholder: "闇€瑕?Workers / Pages / Account 鏉冮檺" },
      { name: "accountId", label: "Account ID", required: true, placeholder: "Cloudflare 璐﹀彿 ID" },
      { name: "projectId", label: "椤圭洰鎴?Worker 鍚嶇О", placeholder: "渚嬪 ai-delivery-workbench" },
    ],
  },
  courier_notifications: {
    title: "杩炴帴 Courier 澶氭笭閬撻€氱煡",
    summary: "鐢ㄤ簬閭欢銆佺煭淇°€丳ush銆侀涔?浼佷笟寰俊/閽夐拤鏈哄櫒浜虹瓑閫氱煡鍙戦€併€?",
    docsUrl: "https://www.courier.com/docs/",
    setupUrl: "https://app.courier.com/",
    fields: [
      { name: "apiKey", label: "Courier Auth Token", type: "password", placeholder: "Courier API Token" },
      { name: "webhookUrl", label: "閫氱煡 Webhook", placeholder: "涔熷彲浠ュ～浼佷笟寰俊/椋炰功/閽夐拤鏈哄櫒浜?Webhook" },
      { name: "provider", label: "榛樿娓犻亾", placeholder: "courier / feishu / wecom / dingtalk" },
      { name: "defaultRecipient", label: "榛樿鎺ユ敹浜?", placeholder: "閭銆佹墜鏈哄彿鎴栫兢鏈哄櫒浜哄娉?" },
    ],
  },
  sentry_observability: {
    title: "杩炴帴 Sentry 鐢熶骇鐩戞帶",
    summary: "鐢ㄤ簬鏀堕泦绾夸笂閿欒銆佺敓鎴?bug 鍥炴祦浠诲姟锛屽苟璁?QA / Craft 璺熻繘銆?",
    docsUrl: "https://docs.sentry.io/api/auth/",
    setupUrl: "https://sentry.io/settings/account/api/auth-tokens/",
    fields: [
      { name: "apiKey", label: "Sentry Auth Token", type: "password", required: true, placeholder: "Sentry User Auth Token" },
      { name: "orgId", label: "Organization Slug", required: true, placeholder: "渚嬪 my-company" },
      { name: "projectId", label: "Project Slug", placeholder: "渚嬪 web-app" },
    ],
  },
  remotion_video: {
    title: "浜у搧瑙嗛鐢熸垚鑳藉姏",
    summary: "鐢ㄤ簬鐢熸垚浜у搧瀹ｄ紶瑙嗛銆佷氦浠樿鏄庤棰戝拰 MP4 浜х墿銆傚綋鍓嶄负鏈満杩愯鑳藉姏銆?",
    builtIn: true,
    docsUrl: "https://www.remotion.dev/docs/",
    fields: [],
  },
  typefully_social: {
    title: "杩炴帴 Typefully 绀惧獟鍙戝竷",
    summary: "鐢ㄤ簬鐢熸垚绀惧獟鍐呭銆佹帓绋嬪彂甯冨拰绠＄悊鍐呭闃熷垪銆?",
    docsUrl: "https://support.typefully.com/",
    setupUrl: "https://typefully.com/settings/integrations",
    fields: [
      { name: "apiKey", label: "Typefully API Key", type: "password", required: true, placeholder: "Typefully API Key" },
    ],
  },
  better_auth_identity: {
    title: "浼佷笟璐﹀彿涓庢潈闄?",
    summary: "鐢ㄤ簬鑰佹澘璐﹀彿銆佷紒涓氱┖闂淬€佽鑹叉潈闄愬拰浜屾楠岃瘉銆傚彲浣跨敤鏈湴瀵嗛挜鍏堝惎鐢ㄣ€?",
    docsUrl: "https://www.better-auth.com/docs",
    fields: [
      { name: "clientSecret", label: "Auth Secret", type: "password", required: true, placeholder: "鐢ㄤ簬绛惧悕浼氳瘽鐨勯暱闅忔満瀵嗛挜" },
      { name: "endpoint", label: "搴旂敤璁块棶鍦板潃", placeholder: "渚嬪 https://app.company.com" },
    ],
  },
};

function getSkillConfigDefinition(skillId = "") {
  return skillConfigDefinitions[skillId] || {
    title: "杩炴帴鑳藉姏",
    summary: "涓鸿繖涓兘鍔涜ˉ鍏呮湇鍔″晢鎺堟潈淇℃伅銆?",
    fields: [
      { name: "apiKey", label: "API Key / Token", type: "password", required: true, placeholder: "鏈嶅姟鍟嗗悗鍙版彁渚涚殑瀵嗛挜" },
      { name: "endpoint", label: "鏈嶅姟鍦板潃", placeholder: "濡傛灉鏈嶅姟鍟嗚姹傚～鍐?Endpoint锛屽垯濉湪杩欓噷" },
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
  if ((field.type === "password" || field.textarea) && config[field.name] === "<configured>") return "宸蹭繚瀛橈紝鐣欑┖涓嶄慨鏀?";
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
  if (missionExecution?.missionId === mission?.id && stage?.key === missionExecution.runningKey) {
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
  if (missionExecution?.missionId === mission?.id && missionExecution.runningKey === key) return "running";
  if (isStageInLatestDispatch(mission, key) && !isArtifactFreshForLatestFollowUp(mission, key)) return "waiting";
  if (getMissionArtifact(mission, key)) return "done";
  return "waiting";
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { error: text || "璇锋眰澶辫触" };
  }
  if (!response.ok) {
    const error = new Error(payload.error || "璇锋眰澶辫触");
    Object.assign(error, payload);
    error.status = response.status;
    throw error;
  }
  return payload;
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
  await refreshControlPlaneState({ silent: true });
  ensureStateSelections();
  liveStateLastSignature = buildLiveStateSignature(state);
  connectCustomerServiceSocket();
  render();
  if (hasActiveLiveState(state)) {
    startLiveStatePolling({ reason: "initial", durationMs: 2 * 60 * 1000 });
  }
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
    selectedMissionId = payload.mission.id;
  }
  if (payload.watchMission?.id) {
    selectedWatchId = payload.watchMission.id;
  }
  const activeMissionForAssistant = getMissionById(selectedMissionId) || payload.mission || null;
  const finalAssistantMessage = getMissionVerifierCeoMessage(activeMissionForAssistant || {}) || getMissionFinalCeoMessage(activeMissionForAssistant || {});
  if (finalAssistantMessage) setCeoAssistantMessage(finalAssistantMessage);
  liveStateLastSignature = buildLiveStateSignature(state);
  render();
  if (hasActiveLiveState(state) || payload.mission?.id || payload.result?.mission?.id || payload.agentRun?.id || payload.run?.id) {
    startLiveStatePolling({ reason: "payload", durationMs: 10 * 60 * 1000 });
  }
}

async function runMissionSequentially(missionId, stageKeys = agentStages.map((stage) => stage.key)) {
  const stagesToRun = stageKeys
    .map((key) => agentStages.find((stage) => stage.key === key))
    .filter(Boolean);
  for (const stage of stagesToRun) {
    const ok = await runAgentStage(missionId, stage, { keepBusy: true });
    if (!ok) return;
  }
  setMissionExecution(null);
  busy = false;
  const mission = state?.missions?.find((item) => item.id === missionId);
  deliveryNoticeMissionId = mission?.delivery?.hasApp ? missionId : null;
  render();
}

async function runAgentStage(missionId, stage, options = {}) {
  const mission = getMissionById(missionId);
  if (!canRunStageFromMissionPlan(mission, stage.key)) {
    return false;
  }
  setMissionExecution({ missionId, runningKey: stage.key, startedAt: Date.now() });
  busy = true;
  render();
  await sleep(850);
  try {
    const payload = await api(`/api/missions/${missionId}/${stage.endpoint}`, {
      method: "POST",
    });
    setMissionExecution(null);
    updateFromPayload(payload);
    await sleep(350);
    if (!options.keepBusy) {
      setMissionExecution(null);
      busy = false;
      render();
    }
    return true;
  } catch (error) {
    setMissionExecution(null);
    busy = false;
    const message = error.message || "Worker execution failed.";
    setCeoAssistantMessage(`杩欎竴姝ユ病鏈夊畬鎴愶細${message}`);
    render();
    return false;
  }
}

function getCustomerServiceSocketUrl() {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/customer-service`;
}

function scheduleCustomerServiceSocketReconnect() {
  if (customerServiceSocketRetry) return;
  customerServiceSocketRetry = window.setTimeout(() => {
    customerServiceSocketRetry = null;
    connectCustomerServiceSocket();
  }, 2000);
}

function connectCustomerServiceSocket() {
  if (!("WebSocket" in window)) {
    customerServiceRealtimeStatus = "unsupported";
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
      if (activeTab === "customerService") render();
    });
    socket.addEventListener("message", (event) => {
      try {
        const payload = JSON.parse(event.data || "{}");
        if (payload.state) {
          updateFromPayload(payload);
          customerServiceRealtimeStatus = "connected";
          if (activeTab === "customerService") render();
        }
      } catch {
        // Ignore malformed runtime events; HTTP state remains authoritative.
      }
    });
    socket.addEventListener("close", () => {
      if (customerServiceSocket === socket) customerServiceSocket = null;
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

function renderSkillConfigModal() {
  if (!skillConfigModal) return "";
  const skillId = skillConfigModal.skillId || "";
  const item = findClientSkill(skillId) || {};
  const definition = getSkillConfigDefinition(skillId);
  const config = getProfile().integrations?.[skillId] || {};
  const fields = definition.fields || [];
  const statusText = skillConfigModal.statusText || ownerSkillNextStep(item);
  const statusTone = skillConfigModal.statusTone || (item.status === "ready" ? "ok" : "warn");
  const fieldHtml = fields.map((field) => {
    const inputType = field.type || "text";
    const value = skillConfigValue(config, field);
    const placeholder = skillConfigPlaceholder(config, field);
    const control = field.textarea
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
    <div class="modal-backdrop" data-close-skill-config>
      <article class="readme-modal skill-config-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(definition.title)}">
        <div class="readme-modal-head">
          <div>
            <span class="badge ${statusTone === "ok" ? "ok" : "warn"}">${escapeHtml(item.ownerStatusLabel || item.status || "needs_config")}</span>
            <h3>${escapeHtml(definition.title)}</h3>
            <p>${escapeHtml(definition.summary || ownerSkillSummary(item))}</p>
          </div>
          <button class="btn small" type="button" data-close-skill-config>鍏抽棴</button>
        </div>
        <form class="readme-modal-body skill-config-body" data-skill-config-form="${escapeHtml(skillId)}">
          <div class="skill-config-help">
            <strong>閰嶇疆璇存槑</strong>
            <p>${escapeHtml(definition.summary || "濉啓鏈嶅姟鍟嗗悗鍙版彁渚涚殑鎺堟潈淇℃伅锛屼繚瀛樺悗绯荤粺浼氳嚜鍔ㄦ鏌ヨ繛鎺ョ姸鎬併€?")}</p>
            <div class="skill-config-links">
              ${definition.setupUrl ? `<a class="btn small primary" href="${escapeHtml(definition.setupUrl)}" target="_blank" rel="noreferrer">鎵撳紑閰嶇疆椤甸潰</a>` : ""}
              ${definition.docsUrl ? `<a class="btn small" href="${escapeHtml(definition.docsUrl)}" target="_blank" rel="noreferrer">鏌ョ湅瀹樻柟璇存槑</a>` : ""}
            </div>
          </div>
          ${
            definition.builtIn
              ? `<div class="skill-config-built-in"><strong>鏈満鑳藉姏宸叉帴鍏?/strong><p>杩欎釜鑳藉姏涓嶉渶瑕佸鎴峰啀濉啓绗笁鏂规巿鏉冦€傝嫢鐘舵€佸紓甯革紝璇锋鏌ユ湇鍔″櫒杩愯鐜鎴栦緷璧栧畨瑁呫€?/p></div>`
              : `<div class="skill-config-fields">${fieldHtml}</div>`
          }
          <div class="skill-config-status ${statusTone === "ok" ? "ok" : "warn"}">
            ${skillConfigModal.saving ? '<span class="spinner"></span>' : ""}
            <span>${escapeHtml(statusText || "淇濆瓨鍚庝細鑷姩妫€鏌ヨ繛鎺ョ姸鎬?")}</span>
          </div>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-skill-config>鍙栨秷</button>
            ${definition.builtIn ? "" : `<button class="btn primary" type="submit" ${busy || skillConfigModal.saving ? "disabled" : ""}>淇濆瓨骞惰繛鎺?/button>`}
          </div>
        </form>
      </article>
    </div>
  `;
}

function renderProfileConfigModal() {
  if (!profileConfigModal) return "";
  const section = profileConfigModal.section || "identity";
  const profile = getProfile();
  const dataSources = state.dataSources || [];
  const title = profileSectionTitle(section);
  const description = {
    identity: "閰嶇疆鑰佹澘銆佸叕鍙稿拰榛樿鑱旂郴淇℃伅銆?",
    deployment: "閰嶇疆鍏綉鍙戝竷銆佹湇鍔″櫒鍜屽煙鍚嶃€?",
    email: "閰嶇疆閭欢鍙戦€併€侀檮浠舵壂鎻忓拰鑷姩浜や粯銆?",
    notifications: "閰嶇疆浼佷笟寰俊銆侀涔︺€侀拤閽夋垨 Webhook 閫氱煡銆?",
    datasources: "杩炴帴鎶栭煶銆佽〃鏍笺€乄ebhook 绛変笟鍔℃暟鎹簮銆?",
    douyin_messages: "閰嶇疆鎶栭煶绉佷俊鍗婅嚜鍔ㄥ洖澶嶅姪鎵嬨€?",
    documents: "閰嶇疆榛樿姘村嵃銆佺數瀛愮鍚嶅拰瀹℃壒绛栫暐銆?",
  }[section] || "閰嶇疆淇濆瓨鍚庝細琚?CEO Agent 璋冪敤銆?";
  const content = {
    identity: renderIdentitySettings(profile),
    deployment: renderDeploymentSettings(profile.deployment || {}),
    email: renderEmailSettings(profile.email || {}, profile),
    notifications: renderNotificationSettings(profile.notifications || {}),
    datasources: renderDataSourceSettings(dataSources),
    douyin_messages: renderDouyinMessagingSettings(profile.douyinMessaging || {}),
    documents: renderDocumentSettings(profile),
  }[section] || renderIdentitySettings(profile);
  return `
    <div class="modal-backdrop" data-close-profile-config>
      <article class="readme-modal profile-config-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Integration Config</span>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(description)}</p>
          </div>
          <button class="btn small" type="button" data-close-profile-config>鍏抽棴</button>
        </div>
        <form class="readme-modal-body profile-config-modal-body profile-form" id="profileForm">
          ${content}
          <div class="profile-action-row profile-modal-actions">
            <button class="btn" type="button" data-close-profile-config>鍙栨秷</button>
            <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>淇濆瓨閰嶇疆</button>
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
    ["Watermark", manifest.watermark || "鏈厤缃?"],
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
        <summary>鏌ョ湅鍘熷 JSON</summary>
        <pre>${escapeHtml(JSON.stringify(manifest, null, 2))}</pre>
      </details>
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
      <article class="readme-modal watch-signals-modal" role="dialog" aria-modal="true" aria-label="鍏ㄩ儴淇″彿">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Watch Signals</span>
            <h3>${escapeHtml(watch?.title || "鍏ㄩ儴淇″彿")}</h3>
            <p>${escapeHtml(report.summary || watch?.goal || "灞曠ず鏈€杩戜竴娆℃壂鎻忕殑鍏ㄩ儴涓氬姟淇″彿銆?")}</p>
          </div>
          <button class="btn small" type="button" data-close-watch-signals>鍏抽棴</button>
        </div>
        <div class="readme-modal-body">
          <div class="watch-signals-table">
            <div class="signal-row signal-head">
              <span>浼樺厛绾?/span><span>淇″彿</span><span>璇佹嵁</span><span>寤鸿鍔ㄤ綔</span><span>鏃堕棿</span>
            </div>
            ${items.length ? items.map((item, index) => `
              <div class="signal-row">
              <span>${renderEnterpriseStatus(item.severity || "normal", item.severity === "high" ? "High risk" : item.severity === "medium" ? "Medium risk" : "Normal")}</span>
                <strong>${escapeHtml(item.title || `Signal ${index + 1}`)}<small>${escapeHtml(item.reason || "")}</small></strong>
                <span>${escapeHtml(item.evidence || item.sourceId || "-")}</span>
                <span>${escapeHtml(item.suggestedAction || item.action || "璇疯礋璐ｄ汉纭骞惰窡杩涖€?")}</span>
                <span>${escapeHtml(formatTime(item.detectedAt || run?.startedAt || watch?.lastRunAt || ""))}</span>
              </div>
            `).join("") : '<div class="enterprise-empty-state compact"><strong>鏆傛棤椋庨櫓淇″彿</strong><p>鏈€杩戜竴娆℃壂鎻忔病鏈夊懡涓紓甯革紱鍙互鐐瑰嚮鈥滃埛鏂版暟鎹€濋噸鏂版壂鎻忋€?/p></div>'}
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
  const guide = `
# 鎿嶄綔鎵嬪唽

## 1. 浠?CEO 宸ヤ綔鍙板彂璧蜂换鍔?
- 鍋氬簲鐢細鐩存帴璇粹€滃仛涓€涓姇绁ㄥ皬绋嬪簭锛屽憳宸ヨ兘鎶曠エ锛岀鐞嗗憳鐪嬬粺璁♀€濄€?
- 鍋氭枃妗ｏ細鐩存帴璇粹€滃啓涓€涓」鐩粙缁?PDF锛岄檮涓婇粯璁ゆ按鍗帮紝骞跺彂缁欐煇涓偖绠扁€濄€?
- 鍋氱洃鎺э細鐩存帴璇粹€滄瘡澶╂棭涓?8 鐐瑰府鎴戠湅瀹㈡埛娴佸け椋庨櫓锛屾渶澶氱粰鎴?5 鏉★紝鍙戝埌閭鈥濄€?
- CEO 浼氬垽鏂繖鏄?App銆丏ocument 杩樻槸 Watch Mission锛屽苟娲惧彂缁?Design / Code / QA / Craft銆?

## 2. 閰嶇疆閭
- 鎵撳紑闆嗘垚涓績锛岃繘鍏ラ偖绠遍厤缃紝鐐瑰嚮鈥滃～鍏?163 閭榛樿閰嶇疆鈥濄€?
- 濉啓閭璐﹀彿銆?
- 鎺堟潈鐮佷笉鏄櫥褰曞瘑鐮侊紝闇€瑕佸湪閭鍚庡彴寮€鍚?IMAP/SMTP 鍚庣敓鎴愩€?
- SMTP 鎺堟潈鐮佸彸渚ф湁鈥滃幓鑾峰彇鈥濆叆鍙ｃ€?
- 淇濆瓨鍚庯紝CS Agent 鎵嶈兘鍙戦€侀偖浠跺拰瀹氭湡鎵弿閭銆?

## 3. 閰嶇疆鍏綉閮ㄧ讲
- 鎵撳紑闆嗘垚涓績锛岃繘鍏ュ叕缃戦儴缃查厤缃紝濉啓鍙戝竷鏈嶅姟鍦板潃銆佸彂甯冭处鍙枫€佸彂甯冪洰褰曞拰鍏綉鍩熷悕銆?
- 瀹㈡埛瑕佸湪寰俊缇ゆ垨閭欢閲岃闂皬绋嬪簭鏃讹紝蹇呴』閰嶇疆鍏綉閮ㄧ讲銆?
- 褰撳墠绯荤粺浼氬厛鐢熸垚鍙戝竷璁″垝锛涙帴鍏ョ湡瀹炲彂甯冮€氶亾鍚庡彲鑷姩涓婁紶銆?

## 4. 閰嶇疆鏁版嵁婧?
- 閭锛氱敤浜庡鎵广€佸鎴峰弽棣堛€佸憳宸ヨ鍋囥€佸悎鍚屽拰闄勪欢銆?
- Webhook锛氱敤浜庝紒涓氬井淇°€侀涔︺€侀拤閽夋帹閫併€?
- 琛ㄦ牸/CRM/璁㈠崟琛?鎶栭煶鍚庡彴锛氬悗缁綔涓鸿繛鎺ュ櫒鎺ュ叆锛屼笉璁╄€佹澘鎵嬪姩濉妧鏈弬鏁般€?
- 鑰佹澘鍙渶瑕佸湪 CEO 宸ヤ綔鍙拌鈥滅洴浠€涔堛€佸嚑鐐圭湅銆佹渶澶氬嚑鏉°€佸彂缁欒皝鈥濄€?

## 5. 閰嶇疆绛惧悕鍜屾按鍗?
- 鍦ㄩ泦鎴愪腑蹇冨～鍐欓粯璁ゆ按鍗版枃瀛椼€?
- 濡傞渶瀹℃壒鏂囦欢锛屽～鍐欑數瀛愮鍚嶅浘鐗囪矾寰勩€?
- 瀵瑰鍙戦€佸墠榛樿闇€瑕佺‘璁わ紝閬垮厤 Agent 鑷姩鍙戦敊鏂囦欢銆?

## 6. 鐩戞帶浠诲姟鎬庝箞鐢?
- 鐩戞帶浠诲姟椤靛彧鐢ㄤ簬鏌ョ湅浠诲姟鍒楄〃銆佽繍琛岀粨鏋滃拰涓€灞忔姤鍛娿€?
- 鏂板缓鐩戞帶浠诲姟鐨勪富鍏ュ彛鏄?CEO 宸ヤ綔鍙般€?
- Craft 浼氶暱鏈熸壂鎻忥紝QA 璐熻矗璇姤/婕忔姤楠岃瘉锛孋ode 璐熻矗杩炴帴鍣紝Design 璐熻矗鑰佹澘姣忓ぉ鐪嬬殑娓呭崟鏍峰紡銆?
`;
  return `
    <div class="modal-backdrop" data-close-guide>
      <article class="readme-modal" role="dialog" aria-modal="true" aria-label="鎿嶄綔鎵嬪唽">
        <div class="readme-modal-head">
          <div>
            <span class="badge ok">Guide</span>
            <h3>鎿嶄綔鎵嬪唽</h3>
            <p>閰嶇疆鏁版嵁婧愩€侀偖绠便€佹湇鍔″櫒銆佺鍚嶆按鍗帮紝浠ュ強濡備綍閫氳繃 CEO 鍒涘缓鐩戞帶浠诲姟銆?/p>
          </div>
          <button class="btn small" type="button" data-close-guide>鍏抽棴</button>
        </div>
        <div class="readme-modal-body">
          <div class="readme-markdown">${renderMarkdownContent(guide)}</div>
        </div>
      </article>
    </div>
  `;
}

function setCeoAssistantMessage(message = "") {
  const text = String(message || "").trim();
  if (!text) return;
  ceoAssistantMessage = text.slice(0, 900);
  localStorage.setItem("ceoAssistantMessage", ceoAssistantMessage);
}

function getMissionVerifierCeoMessage(mission = {}) {
  const plan = getMissionPlan(mission || {});
  const verification = plan?.verification || {};
  const status = String(verification.status || "").toLowerCase();
  if (!status || status === "ready" || status === "passed") return "";
  const issuePool = status === "blocked"
    ? verification.blocking || []
    : verification.replan || verification.issues || [];
  const firstIssue = issuePool[0] || verification.issues?.[0] || {};
  const reason = [firstIssue.code, firstIssue.message || firstIssue.target].filter(Boolean).join(" ");
  if (status === "blocked") {
    return `This mission has not executed yet. Plan Verifier blocked the current plan: ${reason || "missing required configuration or input"}. I will not show it as completed.`;
  }
  return `This mission has not executed yet. Plan Verifier found that the plan needs revision: ${reason || "worker assignment or delivery promise is not consistent"}.`;
}

function getMissionFinalCeoMessage(mission = {}) {
  const document = mission?.codeArtifact?.document || {};
  if (isGraphicDeliveryReady(mission, mission?.delivery || {})) {
    const delivery = mission.delivery || {};
    const graphic = mission.codeArtifact?.graphic || {};
    const imageName = delivery.graphicImageFileName || graphic.fileName || delivery.graphicSvgFileName || graphic.svgFileName || delivery.graphicPngFileName || graphic.pngFileName || "image asset";
    const format = String(delivery.graphicPrimaryFormat || graphic.format || "").toUpperCase() || "IMAGE";
    return `The visual asset has been generated and passed QA. You can open ${imageName} (${format}) from the deliverables.`;
  }
  if (isVideoDeliveryReady(mission, mission?.delivery || {})) {
    const fileName = mission.delivery?.videoFileName || mission.codeArtifact?.video?.fileName || "MP4";
    return `The video has been generated and added to deliverables: ${fileName}. You can play it from the deliverables.`;
  }
  if (document.documentKind === "document_intelligence" && (document.markdownPath || document.markdownUrl || document.markdownFileName)) {
    const keyPoints = Array.isArray(document.summary?.keyPoints) ? document.summary.keyPoints.slice(0, 4) : [];
    const title = document.documentTitle || mission.title || "document summary";
    const fileName = document.markdownFileName || fileNameFromPath(document.markdownPath) || "Markdown file";
    const pointText = keyPoints.length ? `Key points: ${keyPoints.join("; ")}` : (document.summary?.summary || "");
    return `Completed ${title}. The promised Markdown deliverable has been generated: ${fileName}. ${pointText}`;
  }
  if (isAppDeliveryReady(mission, mission.delivery || {})) {
    return `The app has been completed and has a delivery link ready for review: ${mission.delivery.appUrl}`;
  }
  if (mission?.csArtifact?.emailDelivery?.status === "completed") {
    const delivery = mission.csArtifact.emailDelivery;
    return `Email delivery is complete. Sent to ${(delivery.recipients || []).join(", ") || "recipients"}.`;
  }
  return "";
}

function getCeoAssistantMessage() {
  if (pendingCeoCommand?.prompt) {
    return `鎴戞鍦ㄧ悊瑙ｈ繖鏉￠渶姹傦細${pendingCeoCommand.prompt}`;
  }
  const previewPlan = getMissionPlan(ceoPlanPreviewMission || {}) || getBlueprintMissionPlan(ceoBlueprintPreview || {});
  const previewVerifierMessage = getMissionVerifierCeoMessage(ceoPlanPreviewMission || { missionPlan: previewPlan });
  if (previewVerifierMessage) return previewVerifierMessage;
  const previewReply = previewPlan?.ceoReply || ceoPlanPreviewMission?.ceoReply || "";
  if (previewReply) return previewReply;
  const mission = getCeoContextMission();
  const plan = getMissionPlan(mission || {});
  const verifierMessage = getMissionVerifierCeoMessage(mission || {});
  if (verifierMessage) return verifierMessage;
  const finalReply = getMissionFinalCeoMessage(mission || {});
  const missionReply = plan?.ceoReply || mission?.ceoReply || mission?.ceoDispatch?.ceoReply || "";
  return finalReply || missionReply || ceoAssistantMessage || "鎴戝湪杩欓噷銆傜洿鎺ュ憡璇夋垜浣犳兂瀹屾垚鐨勭粨鏋滐紝鎴戜細鍏堢悊瑙ｏ紝鍐嶅喅瀹氭槸鍚︽淳鍙戠粰鍛樺伐銆?";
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

function sanitizeCeoAssistantMessage(message = "") {
  const text = String(message || "");
  if (/涔嬪墠鍥炲|Claude 绯粅涓嶅噯纭畖QA 楠岃瘉纭|瀹為檯閰嶇疆|宸插畨鎺?QA/i.test(text)) {
    return "鎴戞槸 lamboo 鐨?CEO Brain锛屽綋鍓嶆寜绯荤粺閰嶇疆鐨勬ā鍨嬬綉鍏宠繍琛屻€傛垜鐨勮亴璐ｆ槸鐞嗚В浣犵殑鐩爣銆佽鍙栦笂涓嬫枃鍜屽凡閰嶇疆鑳藉姏锛岀敓鎴?Mission Plan锛屽苟璋冨害鍥涗釜 Worker 鎵ц銆?";
  }
  return text;
}

function renderCeoFloatingAssistant() {
  if (activeTab === "integrations" || activeTab === "customerService") return "";
  const message = sanitizeCeoAssistantMessage(getCeoAssistantMessage());
  const capabilityActivity = renderCeoCapabilityActivity();
  const style = `left:${Math.round(ceoAssistantPosition.left)}px;top:${Math.round(ceoAssistantPosition.top)}px;`;
  return `
    <aside class="ceo-floating-assistant ${pendingCeoCommand ? "thinking" : ""}" style="${style}" data-ceo-assistant>
      <button class="ceo-floating-avatar" type="button" data-ceo-assistant-drag aria-label="鎷栧姩 CEO 灏忓姪鎵?">
        <span class="agent-avatar-sprite ceo" aria-hidden="true"></span>
      </button>
      <div class="ceo-floating-bubble">
        <div class="ceo-floating-head">
          <strong>CEO</strong>
          <span>${pendingCeoCommand ? "鎬濊€冧腑" : "鍦ㄧ嚎"}</span>
        </div>
        <p>${escapeHtml(message)}</p>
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
    unit: "/ 鏈?",
    tone: "green",
    icon: "sprout",
    cta: "绔嬪嵆浣撻獙",
    features: ["姣忔湀灏戦噺 Token", "鏈湴鏂囦欢澶勭悊", "鍩虹鑱婂ぉ鍜屾枃妗ｆ€荤粨"],
  },
  {
    id: "plus",
    name: "Plus",
    price: "29",
    unit: "/ 鏈?",
    tone: "green",
    icon: "star",
    cta: "鍗囩骇 Plus",
    features: ["鏇村 Token", "PDF / Word / Excel 澶勭悊", "閭欢鍙戦€?", "鍩虹 Agent 宸ヤ綔娴?"],
  },
  {
    id: "pro",
    name: "Pro",
    price: "79",
    unit: "/ 鏈?",
    tone: "blue",
    icon: "diamond",
    cta: "鍗囩骇 Pro",
    recommended: true,
    features: ["闀挎湡鐩戞帶浠诲姟", "澶栭儴鏁版嵁婧愯繛鎺ュ櫒", "鑷姩鏃ユ姤", "灏忕▼搴?/ 椤甸潰鐢熸垚", "瑙嗛 / PPT / 鎶ュ憡鐢熸垚"],
  },
  {
    id: "business",
    name: "Business",
    price: "199",
    unit: "/ 鏈?",
    tone: "purple",
    icon: "building",
    cta: "鑱旂郴閿€鍞?",
    features: ["鍥㈤槦璐﹀彿", "鏇撮珮 Token 棰濆害", "鏈湴鏁版嵁杩炴帴鍣?", "瀹¤鏃ュ織", "浼佷笟鐭ヨ瘑搴?", "楂樼骇瀹夊叏璁剧疆"],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: "鑱旂郴鍜ㄨ",
    unit: "",
    tone: "orange",
    icon: "shield",
    cta: "棰勭害鍜ㄨ",
    features: ["绉佹湁閮ㄧ讲 / BYOK / 涓撳睘妯″瀷 / 涓撳睘鏀寔"],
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
  return {
    account,
    subscription,
    quota,
    device,
    blockers,
    isLoggedIn: account.status === "authenticated",
    isDeviceBound: device.status === "bound",
    planLabel: subscription.label || "Pro",
    remainingTokens: Number(quota.remainingTokens ?? subscription.remainingTokens ?? 0),
    monthlyTokens: Number(quota.monthlyTokens ?? subscription.monthlyTokens ?? 0),
  };
}

function mergeControlPlanePayload(payload = {}) {
  if (!payload || typeof payload !== "object") return state;
  const previousEvalCases = state?.evalCases || [];
  if (payload.state) {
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
  return state;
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
      title: "闇€瑕佸厛鐧诲綍 lamboo",
      message: "缁х画娲惧彂浠诲姟鍓嶏紝璇峰厛鐧诲綍璐﹀彿銆傚椁愩€侀搴﹀拰璁惧鎺堟潈浼氫粠浜戠 Control Plane 鍚屾銆?",
    };
  }
  if (!accountView.isDeviceBound || accountView.blockers.includes("DEVICE_BINDING_REQUIRED")) {
    return {
      code: "DEVICE_BINDING_REQUIRED",
      title: "闇€瑕佺粦瀹氬綋鍓嶈澶?",
      message: "褰撳墠鐢佃剳杩樻病鏈夌粦瀹氬埌杩欎釜璐﹀彿銆傜郴缁熶細灏濊瘯鑷姩缁戝畾锛屽け璐ユ椂鍐嶆彁绀轰綘澶勭悊銆?",
    };
  }
  if (accountView.blockers.includes("SUBSCRIPTION_EXPIRED") || accountView.subscription?.status === "expired") {
    return {
      code: "SUBSCRIPTION_EXPIRED",
      title: "濂楅宸插埌鏈?",
      message: "褰撳墠濂楅宸茬粡鍒版湡锛岀画璐瑰悗鎵嶈兘缁х画娲惧彂浠诲姟鍜岃皟鐢ㄦā鍨嬨€?",
    };
  }
  if (accountView.blockers.includes("SUBSCRIPTION_INACTIVE")) {
    return {
      code: "SUBSCRIPTION_INACTIVE",
      title: "濂楅鏈縺娲?",
      message: "褰撳墠濂楅杩樻病鏈夋縺娲伙紝璇峰畬鎴愭敮浠樻垨鑱旂郴绠＄悊鍛樺紑閫氥€?",
    };
  }
  if (Number(accountView.remainingTokens || 0) <= 0 || accountView.blockers.includes("TOKEN_QUOTA_EXHAUSTED")) {
    return {
      code: "TOKEN_QUOTA_EXHAUSTED",
      title: "棰濆害涓嶈冻",
      message: "褰撳墠濂楅棰濆害涓嶈冻锛屽崌绾ф垨琛ュ厖棰濆害鍚庢墠鑳界户缁淳鍙戜换鍔°€?",
    };
  }
  return null;
}

async function refreshControlPlaneState({ silent = true } = {}) {
  const errors = [];
  try {
    mergeControlPlanePayload(await api("/api/account/status"));
  } catch (error) {
    if (error.status !== 401) errors.push(error.message || "璐﹀彿鐘舵€佸悓姝ュけ璐?");
  }
  try {
    mergeControlPlanePayload(await api("/api/billing/status"));
  } catch (error) {
    if (error.status !== 401) errors.push(error.message || "濂楅鐘舵€佸悓姝ュけ璐?");
  }
  accountSyncError = errors.join("锛?");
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

function startPricingOrderPolling(orderId = "", planName = "") {
  const targetOrderId = String(orderId || "").trim();
  if (!targetOrderId) return;
  stopPricingOrderPolling();
  let attempts = 0;
  pricingOrderPoller = setInterval(async () => {
    attempts += 1;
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
          notice: `${planName || "Plan"} is active. Benefits and quota have refreshed.`,
        };
        render();
        return;
      }
      if (attempts >= 60) {
        stopPricingOrderPolling();
        pricingModal = {
          ...(pricingModal || {}),
          orderId: targetOrderId,
          notice: "杩樻病鏈夋敹鍒版敮浠樼粨鏋溿€傚鏋滀綘宸茬粡浠樻锛岃绋嶇瓑鍥炶皟鎴栫◢鍚庨噸鏂版墦寮€濂楅椤垫煡鐪嬨€?",
        };
        render();
        return;
      }
      if (pricingModal?.orderId === targetOrderId) {
        pricingModal = {
          ...(pricingModal || {}),
          notice: `Waiting for payment confirmation... ${attempts * 3}s`,
        };
        render();
      }
    } catch (error) {
      if (attempts >= 5 && pricingModal?.orderId === targetOrderId) {
        pricingModal = {
          ...(pricingModal || {}),
          notice: error.message || "璁㈠崟鐘舵€佸悓姝ュけ璐ワ紝璇风◢鍚庡埛鏂板椁愮姸鎬併€?",
        };
        render();
      }
    }
  }, 3000);
}

async function bindCurrentAccountDevice() {
  const result = await api("/api/account/device/bind", {
    method: "POST",
    body: JSON.stringify({}),
  });
  mergeControlPlanePayload(result);
  return result;
}

async function ensureMissionDispatchAllowed() {
  await refreshControlPlaneState({ silent: true });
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
        message: error.message || blocker.message,
      };
    }
  }
  if (blocker.code === "TOKEN_QUOTA_EXHAUSTED") {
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
    { id: "alipay", label: "鏀粯瀹?" },
    { id: "wechat_pay", label: "寰俊鏀粯" },
  ];
  return `
    <div class="pricing-backdrop" data-close-pricing>
      <article class="pricing-modal" role="dialog" aria-modal="true" aria-label="閫夋嫨閫傚悎浣犵殑鏂规">
        <button class="pricing-close" type="button" data-close-pricing aria-label="鍏抽棴">脳</button>
        <header class="pricing-modal-head">
          <h3>閫夋嫨閫傚悎浣犵殑鏂规</h3>
          <p>鎸夐渶鍗囩骇锛岃В閿佹洿澶氳兘鍔?/p>
        </header>
        <div class="pricing-plan-grid">
          ${pricingPlans.map((plan) => {
            const isCurrent = plan.id === currentPlanId;
            const isSelected = plan.id === selectedPlanId;
            return `
              <section class="pricing-card pricing-${escapeHtml(plan.tone)} ${plan.recommended ? "recommended" : ""} ${isCurrent ? "current" : ""} ${isSelected ? "selected" : ""}">
                ${plan.recommended ? '<span class="pricing-recommend">鎺ㄨ崘</span>' : ""}
                ${isCurrent ? '<span class="pricing-current">褰撳墠鏂规</span>' : ""}
                <div class="pricing-icon pricing-icon-${escapeHtml(plan.icon)}" aria-hidden="true"></div>
                <h4>${escapeHtml(plan.name)}</h4>
                <div class="pricing-price">
                  ${plan.price === "鑱旂郴鍜ㄨ"
                    ? `<strong>${escapeHtml(plan.price)}</strong>`
                    : `<span>楼</span><strong>${escapeHtml(plan.price)}</strong><em>${escapeHtml(plan.unit)}</em>`}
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
                  ${escapeHtml(isCurrent ? "褰撳墠浣跨敤涓?" : plan.cta)}
                </button>
              </section>
            `;
          }).join("")}
        </div>
        ${pricingModal.notice ? `<div class="pricing-notice">${escapeHtml(pricingModal.notice)}</div>` : ""}
        <footer class="pricing-modal-foot">
          <span class="pricing-lock" aria-hidden="true"></span>
          <p>鎵€鏈夋柟妗堝潎鍙殢鏃跺崌绾ф垨鍙栨秷锛屾暟鎹畨鍏ㄦ湁淇濋殰</p>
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
      <article class="auth-modal" role="dialog" aria-modal="true" aria-label="lamboo 鐧诲綍鎺堟潈">
        <button class="pricing-close" type="button" data-close-auth aria-label="鍏抽棴">脳</button>
        <header class="pricing-modal-head auth-modal-head">
          <h3>鐧诲綍 lamboo</h3>
          <p>浣跨敤閭楠岃瘉鐮佺櫥褰曪紝濂楅銆侀搴﹀拰璁惧鎺堟潈浼氬悓姝ュ埌鏈満銆?/p>
        </header>
        <div class="auth-form">
          <label>
            <span>閭鍦板潃</span>
            <input id="authEmail" type="email" value="${escapeHtml(emailValue)}" placeholder="name@company.com" ${isCodeStep ? "readonly" : ""} />
          </label>
          ${isCodeStep ? `
            <label>
              <span>楠岃瘉鐮?/span>
              <input id="authCode" type="text" inputmode="numeric" maxlength="6" placeholder="6 浣嶉獙璇佺爜" />
            </label>
            <p class="auth-hint">楠岃瘉鐮佸凡鍙戦€佽嚦 ${escapeHtml(authModal.emailMasked || authModal.email || "")}锛?0 鍒嗛挓鍐呮湁鏁堛€?/p>
          ` : `
            <p class="auth-hint">绯荤粺浼氶€氳繃浣犲湪闆嗘垚涓績閰嶇疆鐨?SMTP 鍙戦€侀獙璇佺爜銆傛湭閰嶇疆 SMTP 鏃朵細鏄庣‘鎻愮ず缂哄け椤广€?/p>
          `}
          ${authModal.notice ? `<div class="auth-notice">${escapeHtml(authModal.notice)}</div>` : ""}
        </div>
        <footer class="auth-actions">
          <button type="button" data-close-auth>鍙栨秷</button>
          ${isCodeStep
            ? `<button class="primary" type="button" data-auth-verify-code ${authModal.busy ? "disabled" : ""}>瀹屾垚鐧诲綍</button>`
            : `<button class="primary" type="button" data-auth-send-code ${authModal.busy ? "disabled" : ""}>鍙戦€侀獙璇佺爜</button>`}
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
  const accountLabel = accountView.isLoggedIn ? (accountView.account.emailMasked || accountView.account.displayName || "宸茬櫥褰?") : "寰呯櫥褰?";
  const deviceLabel = accountView.isDeviceBound ? "宸茬粦瀹?" : "寰呯粦瀹?";
  return `
    <article class="enterprise-card hybrid-runtime-panel">
      <div class="hybrid-runtime-main">
        <div>
          <span class="eyebrow">Hybrid Runtime</span>
          <h3>妗岄潰鏈湴杩愯 + 浜戠妯″瀷缃戝叧</h3>
          <p>${escapeHtml(privacy.userVisiblePromise || "浼佷笟鍘熷鏁版嵁榛樿鐣欏湪鏈満锛涗簯绔彧澶勭悊瀹屾垚浠诲姟鎵€闇€鐨勬渶灏忎笂涓嬫枃銆?")}</p>
        </div>
        <div class="hybrid-runtime-status">
          ${renderEnterpriseStatus(localRuntime.status || "needs_config", localRuntime.status === "ready" ? "鏈湴灏辩华" : "寰呮鏌?")}
          ${renderEnterpriseStatus(gateway.status || "needs_config", gateway.status === "ready" ? "妯″瀷灏辩华" : "妯″瀷寰呴厤缃?")}
          ${renderEnterpriseStatus(enterpriseSecurity.status || "needs_config", enterpriseSecurity.status === "ready" ? enterpriseSecurity.label || "瀹夊叏灏辩华" : "瀹夊叏寰呴厤缃?")}
        </div>
      </div>
      <div class="hybrid-runtime-grid">
        <div>
          <small>褰撳墠濂楅</small>
          <strong>${escapeHtml(accountView.planLabel || subscription.label || "Pro")}</strong>
          <span>${escapeHtml(formatCompactNumber(remainingTokens))} / ${escapeHtml(formatCompactNumber(monthlyTokens))} tokens</span>
        </div>
        <div>
          <small>璐﹀彿鎺堟潈</small>
          <strong>${escapeHtml(accountLabel)}</strong>
          <span>${accountView.isLoggedIn ? "Cloud Control Plane 宸茶瘑鍒?" : "鐧诲綍鍚庡悓姝ュ椁愬拰棰濆害"}</span>
        </div>
        <div>
          <small>璁惧鎺堟潈</small>
          <strong>${escapeHtml(deviceLabel)}</strong>
          <span>${escapeHtml(String(accountView.device.boundCount || 0))} / ${escapeHtml(String(accountView.device.limit || 1))} 鍙拌澶?/span>
        </div>
        <div>
          <small>鏈湴鏁版嵁</small>
          <strong>${escapeHtml(String((sourceCounts.uploads || 0) + (sourceCounts.documents || 0) + (sourceCounts.knowledge || 0)))}</strong>
          <span>闄勪欢銆佹枃妗ｃ€佺煡璇嗗簱鐣欏湪鏈満</span>
        </div>
        <div>
          <small>妯″瀷渚涘簲鍟?/small>
          <strong>${escapeHtml(providers.length ? providers.map((item) => item.label).join(" / ") : "鏈厤缃?")}</strong>
          <span>${gateway.policy?.ownerApiKeysExposedToClient === false ? "API Key 涓嶄笅鍙戝埌娴忚鍣?" : "闇€瑕佸畨鍏ㄦ鏌?"}</span>
        </div>
        <div>
          <small>浼佷笟瀹夊叏妯″紡</small>
          <strong>${escapeHtml(enterpriseSecurity.label || "鏅€氭ā寮?")}</strong>
          <span>${escapeHtml(enterpriseSecurity.routing?.tokenBilling || "lamboo_token_quota")}</span>
        </div>
        <div>
          <small>姘镐笉涓婁紶</small>
          <strong>${escapeHtml(String(neverUpload.length))} 绫?/strong>
          <span>${escapeHtml(neverUpload.slice(0, 3).join(" / ") || "-")}</span>
        </div>
      </div>
      <div class="hybrid-runtime-tags">
        ${localOnly.slice(0, 6).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
      </div>
      <div class="account-control-actions">
        <button type="button" data-account-action="login">${accountView.isLoggedIn ? "鍒锋柊鐧诲綍" : "鐧诲綍鎺堟潈"}</button>
        <button type="button" data-account-action="bind-device">${accountView.isDeviceBound ? "鍒锋柊璁惧" : "缁戝畾鏈満"}</button>
        <button type="button" data-open-pricing>鏌ョ湅濂楅</button>
      </div>
      ${lifecycle.nextAction?.message ? `<div class="integration-plain-note">${escapeHtml(lifecycle.nextAction.message)}</div>` : ""}
    </article>
  `;
}

function renderAccountMenu() {
  const accountView = getAccountControlView();
  const profile = state.profile || {};
  const workspaceName = state.tenant?.name || "Founder Workspace";
  const accountLabel = accountView.isLoggedIn
    ? accountView.account?.emailMasked || accountView.account?.displayName || profile.contactEmail || "Signed in account"
    : profile.contactEmail || profile.email?.username || "Not signed in";
  return `
    <div class="account-menu" role="menu" aria-label="璐﹀彿鑿滃崟">
      <div class="account-menu-account">
        <span class="account-menu-avatar">${escapeHtml((workspaceName[0] || "L").toUpperCase())}</span>
        <div>
          <strong>${escapeHtml(accountLabel)}</strong>
          <small>${escapeHtml(workspaceName)}</small>
        </div>
      </div>
      <div class="account-menu-divider"></div>
      <button class="account-menu-item" type="button" data-account-menu-view="profile" role="menuitem">
        <span class="account-menu-icon account-menu-icon-user"></span>
        <span>涓汉璧勬枡</span>
      </button>
      <button class="account-menu-item" type="button" data-account-menu-view="settings" role="menuitem">
        <span class="account-menu-icon account-menu-icon-settings"></span>
        <span>璁剧疆</span>
        <small>Ctrl+,</small>
      </button>
      <div class="account-menu-divider"></div>
      <button class="account-menu-item danger" type="button" data-account-logout role="menuitem">
        <span class="account-menu-icon account-menu-icon-logout"></span>
        <span>閫€鍑虹櫥褰?/span>
      </button>
    </div>
  `;
}

function renderShell(content) {
  const hiddenTabs = {
    profile: { id: "profile", label: "涓汉涓績", sub: "Profile" },
    settings: { id: "settings", label: "璁剧疆", sub: "Settings" },
  };
  const activeMeta = appTabs.find((tab) => tab.id === activeTab) || hiddenTabs[activeTab] || appTabs[0];
  const workspaceName = state.tenant.name || "Founder Workspace";
  const html = `
    <div class="enterprise-app ${sidebarCollapsed ? "sidebar-collapsed" : ""}">
      <header class="globalbar">
        <div class="global-brand">
          <img class="global-brand-logo" src="/assets/brand/lamboo-logo-design.png" alt="lamboo Multi-Agent Collaboration System" />
        </div>
        <nav class="global-links" aria-label="椤堕儴瀵艰埅">
          <button type="button" class="global-link active" data-tab-jump="ceo"><span class="top-icon top-icon-workflow"></span>LAMBOO WORKSPACE</button>
          <button type="button" class="global-link" data-tab-jump="knowledge"><span class="top-icon top-icon-doc"></span>鏂囨。涓績</button>
          <button type="button" class="global-link" data-tab-jump="integrations"><span class="top-icon top-icon-api"></span>API & 闆嗘垚</button>
          <button type="button" class="global-link" id="operationGuide"><span class="top-icon top-icon-help"></span>甯姪涓績</button>
        </nav>
        <div class="global-actions">
          <button class="icon-button" type="button" aria-label="閫氱煡"><span class="top-icon top-icon-bell"></span></button>
          <button class="user-chip ${accountMenuOpen ? "active" : ""}" type="button" data-account-menu-toggle aria-expanded="${accountMenuOpen ? "true" : "false"}">
            <span>${escapeHtml((workspaceName[0] || "F").toUpperCase())}</span>
            <div>
              <strong>${escapeHtml(workspaceName)}</strong>
              <small>CEO</small>
            </div>
          </button>
          ${accountMenuOpen ? renderAccountMenu() : ""}
        </div>
      </header>
      <div class="enterprise-frame">
        <aside class="sidebar ${sidebarCollapsed ? "collapsed" : ""}">
          <nav class="nav">
            ${appTabs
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
          <button class="sidebar-toggle" id="sidebarToggle" type="button" aria-label="${sidebarCollapsed ? "灞曞紑瀵艰埅" : "鏀惰捣瀵艰埅"}">
            <span>${sidebarCollapsed ? "灞曞紑" : "鏀惰捣渚ф爮"}</span>
          </button>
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
    ${renderSkillConfigModal()}
    ${renderProfileConfigModal()}
    ${renderCustomerServiceChannelModal()}
    ${renderCustomerServiceStoreModal()}
    ${renderCustomerServiceKnowledgeModal()}
    ${renderManifestModal()}
    ${renderWatchSignalsModal()}
    ${renderMissionDetailModal()}
    ${renderCeoBlueprintModal()}
    ${renderGuideModal()}
    ${renderCeoFloatingAssistant()}
  `;
  app.innerHTML = repairRenderedHtml(html);
}

function render() {
  if (!state) return;
  const scrollState = captureScrollState();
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
  bindCommonEvents();
  bindTabEvents();
  restoreScrollState(scrollState);
}

function normalizeAppTab(tabId) {
  const id = String(tabId || "ceo");
  if (appTabs.some((tab) => tab.id === id)) return id;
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

async function saveSkillConfig(form) {
  const skillId = form.dataset.skillConfigForm;
  if (!skillId || busy) return;
  const definition = getSkillConfigDefinition(skillId);
  const patch = buildSkillConfigPatchFromForm(form, skillId);
  if (!definition.builtIn && Object.keys(patch).length <= 2) {
    skillConfigModal = { skillId, statusText: "璇峰厛濉啓杩欎釜鑳藉姏闇€瑕佺殑鎺堟潈淇℃伅銆?", statusTone: "warn" };
    render();
    return;
  }
  busy = true;
  skillConfigModal = { skillId, saving: true, statusText: "姝ｅ湪淇濆瓨閰嶇疆...", statusTone: "warn" };
  render();
  try {
    const saved = await api(`/api/skills/${skillId}/config`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    updateFromPayload(saved);
    skillConfigModal = { skillId, saving: true, statusText: "閰嶇疆宸蹭繚瀛橈紝姝ｅ湪妫€鏌ヨ繛鎺?..", statusTone: "warn" };
    render();
    const checked = await api(`/api/skills/${skillId}/test`, {
      method: "POST",
      body: JSON.stringify({ mode: "real" }),
    });
    updateFromPayload(checked);
    const message = ownerPreflightStatusMessage(checked.toolRun || {}) || "杩炴帴妫€鏌ュ凡瀹屾垚銆?";
    const ok = checked.toolRun?.status === "completed";
    skillConfigModal = { skillId, statusText: message, statusTone: ok ? "ok" : "warn" };
  } catch (error) {
    skillConfigModal = { skillId, statusText: error.message || "淇濆瓨鎴栬繛鎺ユ鏌ュけ璐ャ€?", statusTone: "warn" };
  } finally {
    busy = false;
    render();
  }
}

function renderCeo() {
  const missions = state.missions || [];
  const selectedMission = ceoPlanPreviewMission || getCeoContextMission();
  return `
    <section class="ceo-workbench ceo-mission-desk ${ceoOpsDrawers.length ? "ops-drawer-open" : ""} ${ceoOpsMotion === "opening" ? "ops-drawer-enter" : ""}">
      <div class="ceo-main-column mission-desk-column">
        ${selectedMission ? renderEnterpriseMissionDesk(selectedMission) : renderEnterpriseMissionEmpty()}
      </div>
      <aside class="mission-history-rail">
        ${renderEnterpriseMissionRail(missions, selectedMission)}
      </aside>
    </section>
  `;
}

function renderEnterpriseMissionEmpty() {
  return `
    <section class="enterprise-card mission-desk-card empty-desk-card">
      <div class="desk-section-head">
        <h2>CEO Mission Desk</h2>
        ${renderCeoBrainHeaderActions(null)}
      </div>
      <div class="enterprise-empty-state">
        <strong>杩樻病鏈?Mission</strong>
        <p>鐩存帴鍦ㄥ簳閮ㄨ嚜鐒惰瑷€杈撳叆妗嗗憡璇?CEO 浣犺瀹屾垚浠€涔堢粨鏋溿€侰EO 浼氬厛鐢熸垚 Mission Plan锛屽啀鍐冲畾鏄惁娲惧彂 Design銆丆ode銆丵A銆丆raft銆?/p>
      </div>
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
  const plan = getMissionPlan(mission);
  const blockers = getMissionPlanBlockers(mission);
  return plan?.verification?.status || (blockers.length ? "blocked" : mission.status || "ready");
}

function enterpriseStatusTone(status = "") {
  const text = String(status || "").toLowerCase();
  if (/done|ready|completed|success|active|passed/.test(text)) return "ok";
  if (/running|executing|dispatch|generating/.test(text)) return "blue";
  if (/blocked|failed|error|danger|missing/.test(text)) return "danger";
  if (/queued|waiting|pending|planned|paused|review/.test(text)) return "warn";
  return "muted";
}

function renderEnterpriseStatus(status = "", label = status) {
  return `<span class="enterprise-status ${enterpriseStatusTone(status)}">${escapeHtml(label || status || "-")}</span>`;
}

function statusClassName(status = "") {
  const text = String(status || "waiting").toLowerCase();
  if (/running|executing|dispatch|generating/.test(text)) return "running";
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
  const canOpenBlueprint = Boolean(plan || ceoBlueprintPreview || ceoBlueprintError);
  const blockers = mission ? getMissionPlanBlockers(mission) : [];
  const status = mission ? getMissionPlanStatus(mission) : "ready";
  const verifierOk = Boolean(mission) && !blockers.length && !/blocked|failed|error|danger/i.test(String(status || ""));
  return `
    <div class="ceo-brain-actions">
      ${
        canOpenBlueprint
          ? `<button class="btn small ceo-blueprint-trigger" type="button" data-toggle-ceo-blueprint data-blueprint-mission-id="${escapeHtml(mission?.id || "")}">灞曞紑钃濆浘</button>`
          : ""
      }
      <span class="soft-pill purple ceo-brain-pill"><span class="ceo-cartoon-icon ${isCeoWorking() ? "running" : ""}" aria-hidden="true"></span>CEO Brain</span>
      ${mission ? `<span class="ceo-verifier-dot ${verifierOk ? "ok" : "blocked"}" title="${verifierOk ? "Plan Verifier 宸查€氳繃" : "Plan Verifier 鏈€氳繃"}" aria-label="${verifierOk ? "Plan Verifier 宸查€氳繃" : "Plan Verifier 鏈€氳繃"}"></span>` : ""}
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
          <p>${escapeHtml(latestFollowUp ? "褰撳墠璺熻繘闇€姹傚凡杩涘叆 CEO Brain 閲嶆柊瑙勫垝" : "CEO 鍏堢悊瑙ｇ洰鏍囥€佷笂涓嬫枃鍜岀己澶遍厤缃紝鍐嶆媶鎴愬憳宸ヤ换鍔°€?")}</p>
        </div>
        ${renderCeoBrainHeaderActions(mission)}
      </div>
      ${renderPendingCeoCommand()}
      ${renderEnterpriseTaskSplit(mission)}
      ${renderPixelCeoCommandPanel(mission)}
    </section>
  `;
}

function renderPendingCeoCommand() {
  if (!pendingCeoCommand) return "";
  const attachments = pendingCeoCommand.attachments || [];
  return `
    <article class="ceo-desk-block ceo-pending-command">
      <div class="desk-block-icon icon-brain"></div>
      <div class="desk-block-body">
        <div class="desk-block-head">
          <strong>CEO 姝ｅ湪澶勭悊鍒氬垰鐨勬寚浠?/strong>
          ${renderEnterpriseStatus("running", "瑙勫垝涓?")}
        </div>
        <p>${escapeHtml(pendingCeoCommand.prompt || "")}</p>
        ${attachments.length ? `<small>闄勪欢锛?{attachments.map((item) => escapeHtml(item.name || item.id || "闄勪欢")).join(" / ")}</small>` : ""}
      </div>
      <time>${escapeHtml(pendingCeoCommand.startedAt || "")}</time>
    </article>
  `;
}

function renderPixelCeoCommandPanel(selectedMission) {
  const attachmentItems = [
    ...uploadingAttachments,
    ...pendingAttachments.map((file) => ({ ...file, status: "uploaded" })),
  ];
  const attachmentList = attachmentItems.length || attachmentUploadError
    ? `
      <div class="pending-attachments attachment-preview-list" aria-label="宸蹭笂浼犳枃浠?">
        ${attachmentItems.map(renderCeoAttachmentCard).join("")}
        ${attachmentUploadError && !attachmentItems.some((file) => file.status === "failed") ? `
          <div class="attachment-upload-error">
            <strong>涓婁紶澶辫触</strong>
            <span>${escapeHtml(attachmentUploadError)}</span>
            <button type="button" data-clear-upload-error aria-label="娓呴櫎涓婁紶閿欒">脳</button>
          </div>
        ` : ""}
      </div>
    `
    : "";
  const attachmentUploading = uploadingAttachments.some((file) => file.status === "uploading");
  const pendingPrompt = pendingCeoCommand?.prompt || "";
  return `
    <section class="pixel-ceo-command">
      <h3>鑷劧璇█鎸囦护锛堜笌 CEO 瀵硅瘽锛?/h3>
      <form id="missionForm" class="pixel-ceo-form ${attachmentItems.length ? "has-attachments" : ""} ${attachmentUploading ? "is-uploading-attachment" : ""}">
        <textarea
          class="field mission-input"
          name="prompt"
          placeholder="缁х画杈撳叆鎮ㄧ殑闇€姹傦紝渚嬪锛氭妸娓呭崟鍚屾鍒版垜鐨勪紒涓氬井淇?/ 澧炲姞绾跨储 24 灏忔椂鏈窡杩涚殑鐩戞帶 / 璋冩暣闃堝€?.."
        >${escapeHtml(pendingPrompt)}</textarea>
        <div class="pixel-command-actions">
          <div>
            <button class="btn small" type="button" data-preview-blueprint ${busy ? "disabled" : ""}>寮曠敤璧勬簮</button>
            <button class="btn small" type="button" data-trigger-file-upload ${busy || attachmentUploading ? "disabled" : ""}>${attachmentUploading ? "涓婁紶涓?.." : "涓婁紶鏂囦欢"}</button>
            <input id="ceoFileInput" type="file" multiple hidden />
          </div>
          <button class="btn primary" type="submit" data-submit-mission ${busy || attachmentUploading ? "disabled" : ""}>${selectedMission ? "娲惧彂浠诲姟" : "鎵ц璁″垝"} 鈫?/button>
        </div>
        ${attachmentList}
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
        <button class="ghost-link" type="button" data-open-mission-detail="plan" data-mission-id="${escapeHtml(mission.id || "")}">鏌ョ湅瀹屾暣璁″垝</button>
      </div>
      <div class="plan-table">
        <span><small>浠诲姟绫诲瀷</small><strong>${escapeHtml(plan.missionType || mission.domain || "-")}</strong></span>
        <span><small>瑙﹀彂棰戠巼</small><strong>${escapeHtml(cadence)}</strong></span>
        <span><small>鏁版嵁婧?/small><strong>${escapeHtml(dataSources)}</strong></span>
        <span><small>杈撳嚭鏍煎紡</small><strong>${escapeHtml(output)}</strong></span>
        <span><small>鎺ユ敹鏂?/small><strong>${escapeHtml(receiver)}</strong></span>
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
          ${renderEnterpriseStatus(status, blockers.length ? "闇€琛ラ厤缃?" : "閫氳繃楠岃瘉")}
        </div>
        <p>${escapeHtml(blockers.length ? blockers.join(" / ") : "璁″垝宸查€氳繃鏍￠獙锛屽彲浠ユ墽琛屻€?")}</p>
        ${issues.length ? `<div class="inline-tags">${issues.slice(0, 4).map((issue) => renderEnterpriseStatus(issue.severity || "warn", issue.message || issue.code)).join("")}</div>` : ""}
      </div>
      <time>${escapeHtml(formatTime(mission.updatedAt || mission.createdAt))}</time>
    </article>
  `;
}

function taskStageStatus(mission = {}, task = {}) {
  const key = normalizeStageKey(task.stageKey || task.worker || task.agent);
  if (key) return getArtifactPhase(mission, key);
  return task.status || "planned";
}

function renderEnterpriseTaskSplit(mission = {}) {
  const tasks = getMissionPlanTasks(mission);
  const fallbackWorkers = (mission.workers || []).map((worker) => ({
    worker: worker.role,
    goal: worker.taskGoal,
    expectedOutput: worker.toolHint,
    stageKey: getStageForRole(worker.role)?.key,
  }));
  const allTasks = tasks.length ? tasks : fallbackWorkers;
  const taskByStage = new Map(allTasks.map((task) => [normalizeStageKey(task.stageKey || task.worker || task.agent), task]));
  return `
    <article class="enterprise-subcard task-split-card">
      <div class="agent-flow-map">
        <div class="agent-flow-ceo">
          <span class="ceo-cartoon-icon ${isCeoWorking() ? "running" : ""}" aria-hidden="true"></span>
          <strong>CEO Brain</strong>
          <small>Mission Orchestrator</small>
        </div>
        <span class="agent-link link-design"></span>
        <span class="agent-link link-code"></span>
        <span class="agent-link link-qa"></span>
        <span class="agent-link link-cs"></span>
      </div>
      <div class="task-card-grid">
        ${agentStages.map((stage) => {
          const key = stage.key;
          const task = taskByStage.get(key) || {};
          const status = taskStageStatus(mission, task);
          const elapsed = key ? getRunningElapsed(mission.id, key) : "";
          return `
            <article class="worker-task-card" data-motion-key="worker-${escapeHtml(key)}">
              <div class="worker-card-head">
                ${renderWorkerAvatarThumb(key, status)}
                <strong>${escapeHtml(stage.label)}<small>Agent</small></strong>
                ${renderEnterpriseStatus(status, status === "running" && elapsed ? `鎵ц涓?"${elapsed}` : status)}
              </div>
              <dl>
                <div><dt>鐩爣</dt><dd>${escapeHtml(truncateText(task.goal || task.taskGoal || stage.role, 48))}</dd></div>
                <div><dt>浜у嚭</dt><dd>${escapeHtml(truncateText(task.expectedOutput || task.output || stage.role, 42))}</dd></div>
              </dl>
              <button class="ghost-link" type="button" data-open-mission-detail="${escapeHtml(key)}" data-mission-id="${escapeHtml(mission.id || "")}">鏌ョ湅璇︽儏 鈫?/button>
            </article>
          `;
        }).join("")}
      </div>
    </article>
  `;
}

function renderEnterpriseOperations(mission = {}) {
  return `
    <section class="enterprise-card operations-center">
      <div class="desk-section-head">
        <div>
          <h2>杩愯惀涓庢墽琛屼腑蹇?/h2>
          <p>浜や粯鐗┿€乄orker Queue銆侀樆濉為」鍜屾渶杩戣繍琛岄兘浠庣湡瀹炵姸鎬佽鍙栥€?/p>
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
        <strong>绛夊緟 CEO 鍒涘缓 Mission</strong>
        <p>鏈夊彲鎵ц璁″垝鍚庯紝杩欓噷浼氭樉绀轰氦浠樹骇鐗┿€佷换鍔￠槦鍒椼€侀樆濉為」鍜屾渶杩戣繍琛屻€?/p>
      </div>
    </section>
  `;
}

function collectEnterpriseDeliverables(mission = {}) {
  const planDeliverables = getMissionPlanDeliverables(mission).map((item) => {
    const handler = getDeliverableUiHandler(item);
    const action = deliverableActionForMission(mission, item);
    return {
      name: item.title || item.type || handler.title,
      type: handler.title || item.type || "Deliverable",
      status: action.status || item.status || "planned",
      updatedAt: mission.updatedAt || mission.createdAt,
      action,
    };
  });
  if (planDeliverables.length) return planDeliverables;
  const rows = [];
  if (mission.delivery?.hasApp || mission.delivery?.appUrl) {
    const action = buildAppDeliverableAction(mission);
    rows.push({
      name: mission.delivery.appName || mission.title || "浜や粯搴旂敤",
      type: "App",
      status: action.status || mission.delivery.status || "planned",
      updatedAt: mission.delivery.updatedAt || mission.updatedAt || mission.createdAt,
      action,
    });
  }
  if (mission.codeArtifact?.document || mission.csArtifact?.emailDelivery) {
    rows.push({
      name: mission.codeArtifact?.document?.title || mission.title || "浜や粯鏂囨。",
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
        <h3><span class="tiny-icon delivery"></span>浜や粯浜х墿</h3>
        <button class="ghost-link" type="button" data-tab-jump="deliveries">鏌ョ湅鍏ㄩ儴</button>
      </div>
      <div class="enterprise-table">
        <div class="table-row table-head">
          <span>鍚嶇О</span><span>绫诲瀷</span><span>鐘舵€?/span><span>鏇存柊浜?/span><span>鎿嶄綔</span>
        </div>
        ${rows.length ? rows.slice(0, 5).map((row) => `
          <div class="table-row">
            <strong>${escapeHtml(row.name)}</strong>
            <span>${escapeHtml(row.type)}</span>
            <span>${renderEnterpriseStatus(row.status)}</span>
            <span>${escapeHtml(row.updatedAt ? formatTime(row.updatedAt) : "-")}</span>
            <span>${renderEnterpriseActionButton(row.action)}</span>
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>鏆傛棤浜や粯鐗?/strong><p>Worker 瀹屾垚鍚庝細鍑虹幇鍦ㄨ繖閲屻€?/p></div>'}
      </div>
    </article>
  `;
}

function renderEnterpriseActionButton(action = {}) {
  if (!action) return "-";
  if (action.href) return `<a class="text-action" href="${escapeHtml(action.href)}" target="_blank" rel="noreferrer">${escapeHtml(action.primaryLabel || "鎵撳紑")}</a>`;
  if (action.action) return `<button class="text-action" type="button" ${action.action}>${escapeHtml(action.primaryLabel || "鏌ョ湅")}</button>`;
  return `<span class="muted-text">${escapeHtml(action.disabledLabel || action.primaryLabel || "-")}</span>`;
}

function renderEnterpriseWorkerQueuePanel(mission = {}) {
  const tasks = getMissionPlanTasks(mission);
  const rows = tasks.length ? tasks : (mission.workers || []).map((worker) => ({
    goal: worker.taskGoal,
    worker: worker.role,
    stageKey: getStageForRole(worker.role)?.key,
    expectedOutput: worker.toolHint,
  }));
  return `
    <article class="enterprise-subcard operations-table-card worker-table-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon queue"></span>Worker Queue</h3>
        <button class="ghost-link" type="button" data-tab-jump="runs">鏌ョ湅鍏ㄩ儴浠诲姟</button>
      </div>
      <div class="enterprise-table worker-queue-table">
        <div class="table-row table-head">
          <span>浠诲姟</span><span>Agent</span><span>鐘舵€?/span><span>寮€濮嬫椂闂?/span><span>棰勮瀹屾垚</span>
        </div>
        ${rows.length ? rows.slice(0, 5).map((task) => {
          const key = normalizeStageKey(task.stageKey || task.worker || task.agent);
          const stage = agentStages.find((item) => item.key === key);
          const status = taskStageStatus(mission, task);
          return `
            <div class="table-row">
              <strong>${escapeHtml(truncateText(task.goal || task.taskGoal || "-", 34))}</strong>
              <span>${escapeHtml(stage?.label || task.worker || "CEO")}</span>
              <span>${renderEnterpriseStatus(status)}</span>
              <span>${escapeHtml(mission.createdAt ? formatTime(mission.createdAt) : "-")}</span>
              <span>${escapeHtml(status === "done" ? formatTime(getStageArtifact(mission, key)?.generatedAt || mission.updatedAt || mission.createdAt) : "-")}</span>
            </div>
          `;
        }).join("") : '<div class="enterprise-empty-state compact"><strong>娌℃湁 Worker 浠诲姟</strong><p>鏈鍙兘鍙渶瑕?CEO 鍥炲銆?/p></div>'}
      </div>
    </article>
  `;
}

function renderEnterpriseBlockersPanel(mission = {}) {
  const blockers = getMissionPlanBlockers(mission);
  return `
    <article class="enterprise-subcard mini-ops-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon blocker"></span>闃诲涓庝緷璧?/h3>
        <button class="ghost-link" type="button" data-open-mission-detail="plan" data-mission-id="${escapeHtml(mission.id || "")}">鏌ョ湅鍏ㄩ儴</button>
      </div>
      ${blockers.length ? `<ul class="simple-list">${blockers.slice(0, 4).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : '<div class="center-empty"><span class="success-check"></span><strong>褰撳墠鏃犻樆濉為」</strong><p>鎵€鏈変緷璧栧凡婊¤冻锛屾墽琛岄『鍒┿€?/p></div>'}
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
        <h3><span class="tiny-icon recent"></span>鏈€杩戣繍琛?/h3>
        <button class="ghost-link" type="button" data-tab-jump="runs">鏌ョ湅鍏ㄩ儴</button>
      </div>
      <div class="recent-run-list">
        ${missionRuns.length ? missionRuns.map((run) => `
          <div>
            <strong>${escapeHtml(run.stageKey || run.tool || run.id || "run")}</strong>
            ${renderEnterpriseStatus(run.status || "queued")}
            <time>${escapeHtml(formatTime(run.finishedAt || run.startedAt || run.createdAt))}</time>
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>鏆傛棤杩愯璁板綍</strong><p>鎵ц浠诲姟鍚庝細鏄剧ず銆?/p></div>'}
      </div>
    </article>
  `;
}

function renderEnterpriseApprovalPanel(mission = {}) {
  const blockers = getMissionPlanBlockers(mission);
  return `
    <article class="enterprise-subcard approval-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon approval"></span>瀹℃壒涓庤緭鍏?/h3>
      </div>
      <div class="approval-row">
        <div>
          <strong>${escapeHtml(blockers.length ? "闇€瑕佽ˉ榻愰厤缃?" : "Mission 鍙户缁墽琛?")}</strong>
          <p>${escapeHtml(blockers.length ? blockers[0] : (getMissionPlan(mission)?.ceoReply || "褰撳墠娌℃湁闇€瑕佷汉宸ョ‘璁ょ殑杈撳叆銆?"))}</p>
        </div>
        ${blockers.length ? '<button class="btn small primary" type="button" data-tab-jump="integrations">鍘婚厤缃?/button>' : '<button class="btn small" type="button" disabled>宸插氨缁?/button>'}
      </div>
    </article>
  `;
}

function renderEnterpriseCapabilityPanel(mission = {}) {
  const summary = getCapabilityAcquisitionSummary(mission);
  if (!summary) return "";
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
  return `
    <article class="enterprise-subcard capability-acquisition-card">
      <div class="subcard-head">
        <h3><span class="tiny-icon capability"></span>Capability Acquisition</h3>
        ${renderEnterpriseStatus(summary.status, statusLabel)}
      </div>
      <p class="capability-acquisition-lead">When the CEO detects a missing capability, Code/QA installs or builds a skill, registers it, verifies it, and then resumes the original mission.</p>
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
    { id: "capabilities", label: "鑳藉姏琛ラ綈", icon: "capability", visible: Boolean(capabilitySummary), count: capabilitySummary?.missingCapabilities?.length || 1 },
    { id: "deliverables", label: "浜や粯浜х墿", icon: "delivery", visible: deliverables.length > 0, count: deliverables.length },
    { id: "queue", label: "Worker Queue", icon: "queue", visible: queueRows > 0, count: queueRows },
    { id: "blockers", label: "闃诲涓庝緷璧?", icon: "blocker", visible: blockers.length > 0, count: blockers.length },
    { id: "runs", label: "鏈€杩戣繍琛?", icon: "recent", visible: runs.length > 0, count: runs.length },
    { id: "approval", label: "瀹℃壒杈撳叆", icon: "approval", visible: Boolean(approvals), count: blockers.length },
  ].filter((item) => item.visible);
}

function renderCeoOpsRail(mission = {}) {
  const items = getCeoOpsRailItems(mission);
  if (!items.length) return "";
  return `
    <div class="ceo-ops-rail" aria-label="Mission 淇℃伅鎶藉眽">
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
    capabilities: "鑳藉姏琛ラ綈",
    deliverables: "浜や粯浜х墿",
    queue: "Worker Queue",
    blockers: "闃诲涓庝緷璧?",
    runs: "鏈€杩戣繍琛?",
    approval: "瀹℃壒杈撳叆",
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
    <aside class="ceo-ops-stack open" aria-label="Mission 淇℃伅娴眰">
      ${ceoOpsDrawers.map((drawerId, index) => {
        const renderContent = contentMap[drawerId] || contentMap.plan;
        const isEntering = ceoOpsMotion === "opening"
          && drawerId === ceoOpsEnteringDrawer
          && ceoOpsMotionStartedAt
          && Date.now() - ceoOpsMotionStartedAt < 900;
        return `
          <section class="ceo-ops-popover ${isEntering ? "entering" : ""}" style="--drawer-index:${index}" data-ceo-ops-popover="${escapeHtml(drawerId)}" aria-label="${escapeHtml(labels[drawerId] || "Mission 淇℃伅")}">
            <button class="icon-button ceo-ops-close" type="button" data-close-ceo-ops-drawer="${escapeHtml(drawerId)}" aria-label="鍏抽棴">脳</button>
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

function getCeoMotionElements() {
  return [
    ["stage", document.querySelector(".ceo-mission-desk .mission-desk-column")],
  ].filter(([, node]) => node);
}

function captureCeoMotionRects() {
  return new Map(getCeoMotionElements().map(([key, node]) => [key, node.getBoundingClientRect()]));
}

function playCeoStageFlip(previousRects, options = {}) {
  if (!previousRects?.size || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  const duration = options.duration || 760;
  const easing = options.easing || "cubic-bezier(0.19, 1, 0.22, 1)";
  window.requestAnimationFrame(() => {
    getCeoMotionElements().forEach(([key, node]) => {
      const before = previousRects.get(key);
      if (!before) return;
      const after = node.getBoundingClientRect();
      if (!after.width || !after.height) return;
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      const sx = before.width / after.width;
      const sy = before.height / after.height;
      if (Math.abs(dx) < 0.6 && Math.abs(dy) < 0.6 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
      const baseTransform = getComputedStyle(node).transform;
      const baseMatrix = new DOMMatrix(baseTransform === "none" ? undefined : baseTransform);
      const fromMatrix = baseMatrix.translate(dx, dy).scale(sx, sy);
      node.animate(
        [
          { transform: fromMatrix.toString(), opacity: 0.985 },
          { transform: baseTransform === "none" ? "none" : baseTransform, opacity: 1 },
        ],
        { duration, easing, fill: "none" },
      );
    });
  });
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
  const remainingDrawers = ceoOpsDrawers.filter((item) => item !== drawerId);
  const popover = document.querySelector(`[data-ceo-ops-popover="${drawerId}"]`);
  const desk = document.querySelector(".ceo-mission-desk");
  const stack = document.querySelector(".ceo-ops-stack");

  if (remainingDrawers.length === 0) {
    ceoOpsMotion = "closing";
    ceoOpsEnteringDrawer = "";
    ceoOpsMotionStartedAt = 0;
    desk?.classList.add("ops-drawer-closing");
    stack?.classList.add("closing");
    popover?.classList.add("closing");
    window.setTimeout(() => {
      ceoOpsDrawers = [];
      ceoOpsDrawer = "";
      ceoOpsMotion = "";
      ceoOpsEnteringDrawer = "";
      ceoOpsMotionStartedAt = 0;
      persistCeoOpsState();
      render();
    }, 540);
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
    render();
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
      <button class="rail-collapse" type="button" aria-label="${missionHistoryDrawerOpen ? "鏀惰捣浠诲姟鍘嗗彶" : "灞曞紑浠诲姟鍘嗗彶"}" data-toggle-ceo-history-drawer>鈱?/button>
      <strong>浠诲姟鍘嗗彶</strong>
      <span class="rail-count">${escapeHtml(missions.length)}</span>
      <button class="rail-open" type="button" data-toggle-ceo-history-drawer>鈥?/button>
    </div>
    ${renderCeoOpsRail(mission)}
    ${renderCeoOpsDrawer(mission)}
    <aside class="mission-history-drawer ${missionHistoryDrawerOpen ? "open" : ""}" aria-label="浠诲姟鍘嗗彶鍒楄〃">
      <div class="mission-history-drawer-head">
        <div>
          <strong>浠诲姟鍘嗗彶</strong>
          <span>${escapeHtml(missions.length)} missions</span>
        </div>
        <button class="icon-button" type="button" data-toggle-ceo-history-drawer aria-label="鍏抽棴浠诲姟鍘嗗彶">脳</button>
      </div>
      <div class="mission-history-drawer-list" data-scroll-key="ceo:mission-history-drawer">
        ${items.length ? items.map(renderMissionHistoryDrawerItem).join("") : `<div class="center-empty"><strong>鏆傛棤鍘嗗彶浠诲姟</strong><p>CEO 娲惧彂浠诲姟鍚庝細鍑虹幇鍦ㄨ繖閲屻€?/p></div>`}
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
        <button class="btn small" type="button" data-toggle-ceo-blueprint>${ceoBlueprintCollapsed ? "灞曞紑钃濆浘" : "鏀惰捣钃濆浘"}</button>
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

function buildDocumentDeliverableAction(mission = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  const document = mission.codeArtifact?.document || {};
  const emailDelivery = mission.csArtifact?.emailDelivery || {};
  const pdfHref = missionOutputFileUrl(mission.id, document.pdfFileName || document.pdfPath || emailDelivery.attachment, document.pdfUrl || emailDelivery.attachmentUrl);
  const markdownHref = missionOutputFileUrl(mission.id, document.markdownFileName || document.markdownPath, document.markdownUrl);
  const manifestHref = missionOutputFileUrl(mission.id, document.manifestFileName || document.manifestPath, document.manifestUrl);
  const primaryFormat = chooseDocumentPrimaryFormatUi(mission, document, { markdownHref, pdfHref });
  const primaryHref = primaryFormat === "markdown" ? markdownHref : pdfHref || markdownHref;
  const primaryLabel = primaryFormat === "markdown" ? "鎵撳紑 Markdown" : "鎵撳紑 PDF";
  const requiredStages = getDeliveryRequiredStages(mission);
  const allRequiredDone = requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done");
  const ready = Boolean(primaryHref) && allRequiredDone && !isUpdating;
  const secondaryActions = [
    ready && markdownHref && pdfHref ? `<a class="btn small" href="${escapeHtml(pdfHref)}" target="_blank" rel="noreferrer">PDF 棰勮</a>` : "",
    ready && manifestHref ? `<button class="btn small" type="button" data-manifest-mission="${escapeHtml(mission.id)}" data-manifest-path="${escapeHtml(manifestHref)}">浜や粯娓呭崟</button>` : "",
  ].filter(Boolean).join("");
  return {
    status: emailDelivery.status === "blocked" || emailDelivery.status === "failed" ? "blocked" : ready ? "ready" : isUpdating ? "updating" : "planned",
    href: ready && primaryFormat !== "markdown" ? primaryHref : "",
    primaryLabel,
    disabledLabel: isUpdating ? "姝ｅ湪鐢熸垚" : primaryHref ? "绛夊緟楠屾敹" : "绛夊緟鐢熸垚",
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
    primaryLabel: "鍚姩搴旂敤",
    disabledLabel: isUpdating ? "姝ｅ湪鏇存柊" : delivery.artifactHasApp ? "绛夊緟楠屾敹" : "绛夊緟鐢熸垚",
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
    primaryLabel: "CEO 鍥炲",
    disabledLabel: isUpdating ? "绛夊緟 CEO / Worker 鏇存柊" : (deliverable.ownerVisibleResult || getMissionPlan(mission)?.ceoReply ? "宸叉樉绀?" : "绛夊緟鍥炲"),
    action: "",
    secondary: "",
  };
}

function buildGenericDeliverableAction(mission = {}, deliverable = {}) {
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  return {
    status: isUpdating ? "updating" : deliverable.status || "planned",
    href: "",
    primaryLabel: "鏌ョ湅缁撴灉",
    disabledLabel: isUpdating ? "绛夊緟 CEO / Worker 鏇存柊" : "鏌ョ湅涓嬫柟 Worker 浜х墿",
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
  const status = plan.verification?.status || mission.status || "planned";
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
              <div>
                <small>${escapeHtml(handler.title || deliverable.type || "Deliverable")}</small>
                <strong>${escapeHtml(deliverable.title || deliverable.type || "deliverable")}</strong>
                <span>${escapeHtml(deliverable.ownerVisibleResult || deliverable.status || action.status || "")}</span>
                ${deliverable.channel ? `<span>${escapeHtml(deliverable.channel)}</span>` : ""}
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
      <div class="delivery-row-actions">
        ${visibleDeliverables.map((deliverable) => renderPlanDeliverableActionControl(mission, deliverable)).join("")}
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
  const requiredStages = getAppDeliveryRequiredStages(mission);
  const allRequiredDone = requiredStages.every((stage) => getArtifactPhase(mission, stage) === "done");
  const qaRequired = requiredStages.includes("qa");
  const qaPassed = !qaRequired || isQaArtifactPassedForDelivery(mission);
  const isUpdating = missionExecution?.missionId === mission.id || hasPendingLatestFollowUpStages(mission);
  return Boolean(delivery.hasApp && delivery.appUrl) && allRequiredDone && qaPassed && !isUpdating;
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
        <summary>灞曞紑鍙嶉鍜屽洖娴佷换鍔?/summary>
        <div class="artifact-mini-grid">
          <span>${bugReports.length} bug reports</span>
          <span>${featureRequests.length} feature requests</span>
        </div>
        <div class="ceo-rec-list compact-recs">
          <div class="blueprint-block">
            <strong>Back To CEO</strong>
            ${
              recommendedMissions.length
                ? recommendedMissions.map((item, index) => renderRecommendedMission(item, index)).join("")
                : "<p>褰撳墠娌℃湁闇€瑕?CEO 閲嶆柊娲惧彂鐨勯珮浼樺厛绾т换鍔°€?/p>"
            }
          </div>
          <div class="blueprint-block">
            <strong>Next Actions</strong>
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
          <strong>Bug Reports</strong>
          ${bugReports.length ? bugReports.map(renderBugReport).join("") : '<div class="empty compact-empty">鏆傛棤寰呬慨澶嶉棶棰?/div>'}
        </div>
        <div class="cs-report-column">
          <strong>Feature Requests</strong>
          ${featureRequests.length ? featureRequests.map(renderFeatureRequest).join("") : '<div class="empty compact-empty">鏆傛棤鏂板闇€姹?/div>'}
        </div>
      </div>
      <div class="ceo-rec-list">
        <div class="blueprint-block">
          <strong>Back To CEO</strong>
          ${
            recommendedMissions.length
              ? recommendedMissions.map((item, index) => renderRecommendedMission(item, index)).join("")
              : '<p>褰撳墠娌℃湁闇€瑕?CEO 閲嶆柊娲惧彂鐨勯珮浼樺厛绾т换鍔°€?/p>'
          }
        </div>
        <div class="blueprint-block">
          <strong>Next Actions</strong>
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
    tags: isCustomerScope ? ["瀹㈡湇鐭ヨ瘑", knowledgeCategoryFilter ? `cs:${knowledgeCategoryFilter}` : ""].filter(Boolean) : [],
    content: "",
  };
  return `
    <section class="panel-grid">
      <div class="table-panel">
        <div class="table-toolbar">
          <div>
            <h3>鐭ヨ瘑搴撴潯</h3>
            <p class="muted">绗竴鐗堜娇鐢ㄧ畝鍗曞叧閿瘝妫€绱紝鍚庣画鍙浛鎹㈠悜閲忔暟鎹簱</p>
          </div>
        </div>
        <div class="knowledge-scope-bar">
          <button type="button" class="${!isCustomerScope ? "active" : ""}" data-knowledge-scope="all">鍏ㄩ儴鐭ヨ瘑</button>
          <button type="button" class="${isCustomerScope ? "active" : ""}" data-knowledge-scope="customerService">鏅鸿兘瀹㈡湇鐭ヨ瘑搴?/button>
          ${isCustomerScope ? `
            <span class="knowledge-scope-divider"></span>
            <button type="button" class="${!knowledgeCategoryFilter ? "active" : ""}" data-knowledge-category="">鍏ㄩ儴鍒嗙被</button>
            ${serviceCards.map((card) => `
              <button type="button" class="${knowledgeCategoryFilter === card.id ? "active" : ""}" data-knowledge-category="${escapeHtml(card.id)}">
                ${escapeHtml(card.title)} 路 ${escapeHtml(card.count)}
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
            <h3>${editingDoc ? "缂栬緫鐭ヨ瘑" : "鏂板鐭ヨ瘑"}</h3>
            <p>${editingDoc ? "淇敼鍚庝細绔嬪嵆褰卞搷鍚庣画妫€绱㈠拰鑷姩鍥炲銆?" : "鐢ㄧ湡瀹炲鎴烽棶棰樻寔缁ˉ鍏?FAQ銆佽鍒欏拰浜哄伐澶勭悊缁忛獙銆?"}</p>
          </div>
        </div>
        <form class="form-grid" id="knowledgeForm" data-doc-id="${editingDoc ? escapeHtml(editingDoc.id) : ""}">
          <input class="field wide" name="title" placeholder="鏍囬锛屽彲閫?" value="${escapeHtml(formDoc.title)}" />
          <select class="field" name="type">
            <option ${selectIf(formDoc.type, "FAQ")}>FAQ</option>
            <option ${selectIf(formDoc.type, "Policy")}>Policy</option>
            <option ${selectIf(formDoc.type, "Human Resolution")}>Human Resolution</option>
          </select>
          <select class="field" name="status">
            <option value="active" ${selectIf(formDoc.status, "active")}>鍚敤</option>
            <option value="inactive" ${selectIf(formDoc.status, "inactive")}>鍋滅敤</option>
          </select>
          <select class="field wide" name="source">
            ${isCustomerScope ? `<option value="customer_service" ${selectIf(formDoc.source, "customer_service")}>鏅鸿兘瀹㈡湇鐭ヨ瘑搴?/option>` : ""}
            <option value="manual" ${selectIf(formDoc.source, "manual")}>鎵嬪姩褰曞叆</option>
            <option value="human_resolution" ${selectIf(formDoc.source, "human_resolution")}>浜哄伐娌夋穩</option>
          </select>
          <input class="field wide" name="question" placeholder="瀹㈡埛闂锛岀敤浜庣簿纭鐢?" value="${escapeHtml(formDoc.question)}" />
          <textarea class="field wide compact" name="answer" placeholder="鏍囧噯鍥炲锛屽鎴烽棶棰樺懡涓椂浼樺厛杩斿洖">${escapeHtml(formDoc.answer)}</textarea>
          <input class="field wide" name="aliases" placeholder="鐩镐技闂硶锛岀敤閫楀彿鍒嗛殧" value="${escapeHtml(joinList(formDoc.aliases))}" />
          <input class="field wide" name="tags" placeholder="鏍囩锛岀敤閫楀彿鍒嗛殧" value="${escapeHtml(joinList(formDoc.tags))}" />
          <textarea class="field wide" name="content" placeholder="琛ュ厖瑙勫垯鎴栨鏂囥€傝嫢宸插～鍐欏鎴烽棶棰樺拰鏍囧噯鍥炲锛岃繖閲屽彲鐣欑┖銆?">${escapeHtml(formDoc.content)}</textarea>
          <div class="form-actions wide">
            <button class="btn primary" type="submit">${editingDoc ? "淇濆瓨淇敼" : "淇濆瓨鐭ヨ瘑鏉＄洰"}</button>
            ${editingDoc ? '<button class="btn" type="button" id="cancelKnowledgeEdit">鍙栨秷缂栬緫</button>' : ""}
          </div>
        </form>
      </aside>
    </section>
  `;
}

function renderDoc(doc) {
  const hasStructuredAnswer = doc.question || doc.answer;
  const sourceLabel = doc.source === "human_resolution" ? "浜哄伐娌夋穩" : doc.source || "manual";
  const statusLabel = doc.status === "inactive" ? "鍋滅敤" : "鍚敤";
  return `
    <div class="doc-row">
      <div>
        <strong>${escapeHtml(doc.title)}</strong>
        <div class="row-meta">${escapeHtml(doc.type)} 路 ${escapeHtml(sourceLabel)} 路 ${escapeHtml(statusLabel)} 路 ${formatTime(doc.updatedAt)}</div>
      </div>
      <div class="doc-body">
        ${
          hasStructuredAnswer
            ? `
              <div class="doc-detail"><span>Q</span><p>${escapeHtml(doc.question || "鏈～鍐欏鎴烽棶棰?")}</p></div>
              <div class="doc-detail"><span>A</span><p>${escapeHtml(doc.answer || doc.content || "鏈～鍐欐爣鍑嗗洖澶?")}</p></div>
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
          <button class="btn small" type="button" data-edit-doc="${escapeHtml(doc.id)}" ${busy ? "disabled" : ""}>缂栬緫</button>
          <button class="btn small ${doc.status === "inactive" ? "primary" : "warn"}" type="button" data-toggle-doc="${escapeHtml(doc.id)}" ${busy ? "disabled" : ""}>
            ${doc.status === "inactive" ? "鍚敤" : "鍋滅敤"}
          </button>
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
            <h3>浜や粯浜х墿</h3>
            <p class="muted">瀹㈡埛涓嶉渶瑕佽繘鏂囦欢澶癸紝鎵€鏈夋湰鍦伴瑙堛€佸叕缃戝彂甯冭鍒掋€佸悗鍙板叆鍙ｉ兘鍦ㄨ繖閲屾煡鏀?/p>
          </div>
          <span class="badge">${deliverableMissions.length} assets</span>
        </div>
        <div class="delivery-list paged-rows" data-scroll-key="deliveries:list">
          ${
            deliverableMissions.length
              ? deliveryPager.items.map(renderDeliveryItem).join("")
              : '<div class="empty compact-empty">杩樻病鏈夊彲浜や粯搴旂敤銆傚厛璁?Code Agent 鐢熸垚 index.html銆?/div>'
          }
        </div>
        ${renderPagination("deliveries", deliveryPager)}
      </div>
      <aside class="panel">
        <div class="panel-head">
          <div>
            <h3>閮ㄧ讲宸ュ叿鏃ュ織</h3>
            <p>閮ㄧ讲銆侀€氱煡銆佸彂閭欢浠ュ悗閮戒細鍐欏叆 toolRuns锛屾柟渚?CEO/CS Agent 缁х画璺熻繘銆?/p>
          </div>
        </div>
        <div class="tool-run-list" data-scroll-key="deliveries:tool-runs">
          ${toolRuns.length ? toolRuns.map(renderToolRunCompact).join("") : '<div class="empty compact-empty">鏆傛棤閮ㄧ讲宸ュ叿杩愯</div>'}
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
    coverage: sourceCount ? `${Math.round((connectedCount / sourceCount) * 100)}%` : "寰呴厤缃?",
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
          <h2>Good morning, Founder</h2>
          <p>${escapeHtml(watch.goal || watch.watchRule || "Here are the latest long-running watch mission results configured by the CEO.")}</p>
        </div>
        <div class="watch-board-actions">
          <button class="date-chip" type="button" data-run-watch="${escapeHtml(watch.id)}">${escapeHtml(formatTime(nextRunAt || new Date().toISOString()).split(" ")[0] || "-")}</button>
          <button class="btn small" type="button" data-run-watch="${escapeHtml(watch.id)}" ${busy || watch.status === "paused" ? "disabled" : ""}>Refresh data</button>
        </div>
      </div>
      <div class="watch-kpi-row">
        ${renderWatchKpiCard("Watch missions", metrics.active, `Running ${metrics.active}`)}
        ${renderWatchKpiCard("Critical risks", metrics.high, "From the latest scan", "danger")}
        ${renderWatchKpiCard("Needs attention", metrics.attention, "High and medium risk total", "warn")}
        ${renderWatchKpiCard("Data coverage", metrics.coverage, "Based on connected data sources", "ok")}
        ${renderWatchKpiCard("Source health", metrics.sourceHealth, "Connection status", "ok")}
      </div>
      ${renderWatchRiskTable(watch, metrics)}
      <div class="watch-analytics-grid">
        ${renderWatchTrendPanel(watch, "Output trend", "outputCount", "blue")}
        ${renderWatchTrendPanel(watch, "Scan trend", "scannedCount", "green")}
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
        <h3>鑰佹澘涓€灞忛闄╂竻鍗?<span>(Top ${escapeHtml(watch.outputLimit || 5)})</span></h3>
        <button class="ghost-link" type="button" data-open-watch-signals="${escapeHtml(watch.id)}">鏌ョ湅鍏ㄩ儴淇″彿 鈫?/button>
      </div>
      <div class="risk-table">
        <div class="risk-row risk-head">
          <span>浼樺厛绾?/span><span>椋庨櫓淇″彿</span><span>褰卞搷瀹㈡埛 / 搴楅摵</span><span>鎸囨爣鍙樺寲</span><span>瓒嬪娍</span><span>棣栨鍙戠幇</span><span>鐘舵€?/span>
        </div>
        ${items.length ? items.slice(0, Number(watch.outputLimit || 5)).map((item, index) => `
          <div class="risk-row">
            <span><b class="rank-badge ${item.severity === "high" ? "danger" : item.severity === "medium" ? "warn" : "muted"}">${escapeHtml(item.rank || index + 1)}</b></span>
            <span><strong>${escapeHtml(item.title || "Signal")}</strong><small>${escapeHtml(item.reason || "")}</small></span>
            <span>${escapeHtml(item.customer || item.store || item.sourceId || "-")}</span>
            <span><strong>${escapeHtml(item.metricChange || item.evidence || "-")}</strong></span>
            <span>${renderMiniTrend(index, item.severity)}</span>
            <span>${escapeHtml(formatTime(item.detectedAt || metrics.run?.startedAt || watch.lastRunAt || ""))}</span>
            <span>${renderEnterpriseStatus(item.severity || "normal", item.severity === "high" ? "楂橀闄?" : item.severity === "medium" ? "涓闄?" : "浣庨闄?")}</span>
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>鏆傛棤椋庨櫓淇″彿</strong><p>鏈€杩戜竴娆℃壂鎻忔病鏈夊懡涓渶瑕佽€佹澘澶勭悊鐨勫紓甯搞€?/p></div>'}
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
        <h3>鏁版嵁婧愬仴搴?/h3>
        <span class="soft-pill green">${sources.length ? "宸茶鍙栭厤缃?" : "寰呴厤缃?"}</span>
      </div>
      <div class="source-health-list">
        ${sources.length ? sources.slice(0, 5).map((source) => `
          <div>
            <span class="source-logo source-${escapeHtml(String(source.type || "generic").toLowerCase())}"></span>
            <strong>${escapeHtml(source.name || source.type || "Data Source")}</strong>
            ${renderEnterpriseStatus(source.status || "unknown")}
          </div>
        `).join("") : '<div class="enterprise-empty-state compact"><strong>娌℃湁鏁版嵁婧?/strong><p>璇峰湪闆嗘垚涓績杩炴帴鎶栭煶銆侀偖绠便€佽〃鏍兼垨 CRM銆?/p></div>'}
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
        ${selected ? `<button class="ghost-link" type="button" data-tab-jump="ceo">鏌ョ湅瀹屾暣鍥炲浘 鈫?/button>` : ""}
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

function renderWatchEmptyDashboard() {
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
  if (Array.isArray(service.stores) && service.stores.length) {
    return service.stores.map((store) => ({
      ...store,
      online: store.online !== false,
      aiMode: store.aiMode || (store.aiOn === false ? "off" : "auto"),
      aiOn: store.aiOn !== false && (store.aiMode || "auto") !== "off",
      conversations: Number(store.conversations || 0),
    }));
  }
  const baseStores = [
    { id: "douyin_orchid", platform: "douyin", platformName: "Douyin Store", name: "Lamboo Flagship", online: true, aiOn: true, conversations: 218 },
    { id: "taobao_lanbo", platform: "taobao", platformName: "Taobao Store", name: "Lamboo Digital", online: true, aiOn: true, conversations: 156 },
    { id: "jd_official", platform: "jd", platformName: "JD Store", name: "Lamboo Official", online: true, aiOn: true, conversations: 98 },
    { id: "wechat_life", platform: "wechat", platformName: "WeChat Store", name: "Lamboo Life", online: false, aiOn: false, conversations: 72 },
    { id: "pdd_select", platform: "pdd", platformName: "PDD Store", name: "Lamboo Select", online: true, aiOn: true, conversations: 134 },
    { id: "kuaishou_best", platform: "kuaishou", platformName: "Kuaishou Store", name: "Lamboo Best", online: false, aiOn: false, conversations: 61 },
  ];
  return baseStores.map((store) => ({
    ...store,
    aiMode: store.aiOn ? "auto" : "off",
    aiOn: Object.prototype.hasOwnProperty.call(customerStoreAiOverrides, store.id) ? Boolean(customerStoreAiOverrides[store.id]) : store.aiOn,
  }));
}

function customerServiceKnowledgeCategoryId(doc = {}) {
  if (doc.categoryId) return String(doc.categoryId);
  const tag = (doc.tags || []).find((item) => String(item || "").startsWith("cs:"));
  return tag ? String(tag).slice(3) : "";
}

function isCustomerServiceKnowledgeDoc(doc = {}) {
  return doc.source === "customer_service" || (doc.tags || []).some((tag) => String(tag || "").startsWith("cs:"));
}

function getCustomerServiceKnowledgeDocs(categoryId = "") {
  return (state?.knowledgeDocuments || [])
    .filter(isCustomerServiceKnowledgeDoc)
    .filter((doc) => !categoryId || customerServiceKnowledgeCategoryId(doc) === categoryId);
}

function getCustomerKnowledgeCards() {
  const serviceCards = state?.customerService?.knowledgeCategories;
  if (Array.isArray(serviceCards) && serviceCards.length) {
    return serviceCards.map((card) => {
      const docs = getCustomerServiceKnowledgeDocs(card.id).filter((doc) => doc.status !== "inactive");
      const examples = docs.slice(0, 3).map((doc) => doc.title || doc.question).filter(Boolean);
      const detail = docs.length
        ? docs.slice(0, 2).map((doc) => doc.answer || doc.content || doc.question).filter(Boolean).join(" / ")
        : card.detail;
      return { ...card, count: docs.length, examples, detail };
    });
  }
  return [
    { id: "orders", icon: "order", title: "涓嬪崟鍜ㄨ", count: 128, detail: "浠锋牸銆佸簱瀛樸€佽鏍笺€佷笅鍗曡矾寰勫拰鏀粯璇存槑銆?" },
    { id: "afterSale", icon: "service", title: "鍞悗闂", count: 156, detail: "鎹㈣揣銆佺淮淇€佽ˉ鍙戙€佸彂绁ㄥ拰鍞悗宸ュ崟澶勭悊瑙勫垯銆?" },
    { id: "logistics", icon: "truck", title: "鐗╂祦闂", count: 98, detail: "鍙戣揣鏃舵晥銆佽繍鍗曞彿銆佺鏀跺紓甯稿拰鐗╂祦鏀瑰潃銆?" },
    { id: "product", icon: "product", title: "浜у搧鍜ㄨ", count: 210, detail: "鍟嗗搧鍙傛暟銆侀€傞厤鍦烘櫙銆佸瑁呭樊寮傚拰鎺ㄨ崘璇濇湳銆?" },
    { id: "refund", icon: "refund", title: "閫€娆鹃€€璐?", count: 134, detail: "涓冨ぉ鏃犵悊鐢便€侀€€璐у湴鍧€銆侀€€娆炬椂鏁堝拰鍑瘉瑕佹眰銆?" },
    { id: "coupon", icon: "gift", title: "浼樻儬娲诲姩", count: 86, detail: "浼樻儬鍒搞€佹弧鍑忋€佷細鍛樼Н鍒嗗拰鐩存挱闂存椿鍔ㄨ鍒欍€?" },
  ];
}

function getCustomerServiceConversation(storeId) {
  const conversations = state?.customerService?.conversations || [];
  return conversations.find((conversation) => conversation.storeId === storeId && conversation.status !== "closed")
    || conversations.find((conversation) => conversation.storeId === storeId)
    || null;
}

function formatCustomerServiceMessageTime(value) {
  if (!value) return "";
  try {
    return new Date(value).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function getCustomerMessages(storeId) {
  const service = state?.customerService || {};
  const conversation = getCustomerServiceConversation(storeId);
  const serviceMessages = Array.isArray(service.messages)
    ? service.messages.filter((message) => {
        if (conversation?.id) return message.conversationId === conversation.id;
        return message.storeId === storeId;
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
      { role: "customer", text: "鎴戠殑璁㈠崟浠€涔堟椂鍊欏彂璐у憖锛?", time: "10:21" },
      { role: "agent", text: "鎮ㄥソ锛佹偍鐨勮鍗曞凡浜庝粖澶?10:18 鎵撳寘瀹屾垚锛岄璁′粖鏃?18:00 鍓嶇敱鍦嗛€氬揩閫掑彂鍑猴紝杩愬崟鍙凤細YT9876543210987锛屾偍鍙互鐐瑰嚮鏌ョ湅鐗╂祦璇︽儏銆?", time: "10:21" },
      { role: "customer", text: "杩欎釜鍟嗗搧鏈夌幇璐у悧锛?", time: "10:22" },
      { role: "agent", text: "杩欐鍟嗗搧鐩墠鏈夌幇璐э紝鎮ㄥ彲浠ユ斁蹇冧笅鍗曘€傛垜浠細灏藉揩涓烘偍瀹夋帓鍙戣揣銆?", time: "10:22" },
      { role: "customer", text: "涓嶆兂瑕佷簡锛屽彲浠ラ€€璐у悧锛?", time: "10:23" },
      { role: "agent", text: "鍙互鐨勫摝锛佹湰搴楁敮鎸?7 澶╂棤鐞嗙敱閫€璐с€傝鍦ㄨ鍗曠鏀跺悗 7 澶╁唴鎻愪氦閫€璐х敵璇凤紝淇濇寔鍟嗗搧鍜屽寘瑁呭畬鏁村嵆鍙€?", time: "10:23" },
      { role: "customer", text: "鏈変紭鎯犲埜鍙互鐢ㄥ悧锛?", time: "10:24" },
      { role: "agent", text: "鐩墠搴楅摵鏈変互涓嬩紭鎯犳椿鍔細婊?99鍑?0銆佸叧娉ㄥ簵閾洪 5 鍏冨埜銆佷細鍛樻棩鍙韩鍙屽€嶇Н鍒嗐€?", time: "10:24" },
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
    off: "浜哄伐鎺ョ",
    draft: "AI 鑽夌",
    auto: "AI 鑷姩",
    auto_high_confidence: "楂樼疆淇¤嚜鍔?",
  }[mode || "auto"] || "AI 鑷姩";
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
  if (status === "configured" || status === "connected") return { tone: "ok", label: "宸查厤缃?" };
  if (status === "disabled") return { tone: "muted", label: "宸插仠鐢?" };
  return { tone: "warn", label: "闇€杩炴帴" };
}

function customerServicePlatformLabel(platform) {
  const labels = {
    douyin: "鎶栭煶 / 鎶栧簵",
    taobao: "娣樺疂 / 澶╃尗",
    jd: "浜笢",
    wechat: "寰俊 / 浼佸井",
    pdd: "鎷煎澶?",
    kuaishou: "蹇墜灏忓簵",
  };
  return labels[String(platform || "").trim().toLowerCase()] || platform || "骞冲彴";
}

function customerServiceChannelFields(channel = {}) {
  const config = channel.config || {};
  const required = Array.isArray(channel.configRequired) && channel.configRequired.length
    ? channel.configRequired
    : (channel.adapter?.requiredConfigByMode?.[config.mode || "webhook"] || ["storeId", "secret"]);
  const fieldMeta = {
    mode: { label: "杩炴帴鏂瑰紡", type: "select", options: ["webhook", "official_api"], help: "Webhook 閫傚悎鍏堟帴骞冲彴鍥炶皟锛沷fficial_api 鐢ㄤ簬鍚庣画瀹樻柟鎺ュ彛鎷夊彇銆?" },
    enabled: { label: "鍚敤娓犻亾", type: "checkbox" },
    storeId: { label: "搴楅摵 ID", placeholder: "渚嬪 douyin_orchid 鎴栧钩鍙板簵閾?ID" },
    externalStoreId: { label: "骞冲彴搴楅摵澶栭儴 ID", placeholder: "鏈嶅姟鍟嗗悗鍙版樉绀虹殑 shopId / storeId" },
    accountLabel: { label: "璐﹀彿澶囨敞", placeholder: "渚嬪锛氬叞鍗氭棗鑸板簵" },
    appKey: { label: "App Key", placeholder: "鏈嶅姟鍟嗗紑鏀惧钩鍙?App Key" },
    clientId: { label: "Client ID", placeholder: "OAuth Client ID" },
    clientSecret: { label: "Client Secret", type: "password", placeholder: "淇濆瓨鍚庡彧鏄剧ず宸查厤缃?" },
    accessToken: { label: "Access Token", type: "password", placeholder: "淇濆瓨鍚庡彧鏄剧ず宸查厤缃?" },
    refreshToken: { label: "Refresh Token", type: "password", placeholder: "淇濆瓨鍚庡彧鏄剧ず宸查厤缃?" },
    token: { label: "Webhook Token", type: "password", placeholder: "骞冲彴鍥炶皟 token" },
    secret: { label: "Webhook Secret", type: "password", placeholder: "鐢ㄤ簬 HMAC-SHA256 楠岀" },
    encodingAesKey: { label: "Encoding AES Key", type: "password", placeholder: "寰俊绫诲钩鍙板彲閫?" },
    officialApiBaseUrl: { label: "API Base URL", placeholder: "鍙€夛紝鐣欑┖浣跨敤榛樿瀹樻柟鍦板潃" },
  };
  return ["mode", "enabled", ...new Set([...required, "externalStoreId", "accountLabel", "officialApiBaseUrl"])].map((name) => ({
    name,
    required: required.includes(name),
    ...(fieldMeta[name] || { label: name }),
  }));
}

function renderCustomerServiceChannelModal() {
  if (!customerServiceChannelModal) return "";
  const platform = customerServiceChannelModal.platform || "";
  const channel = getCustomerServiceChannel(platform) || { platform, config: { mode: "webhook", enabled: true } };
  const config = channel.config || {};
  const fields = customerServiceChannelFields(channel);
  const status = customerServiceChannelModal.status || customerServiceChannelStatus(channel);
  const statusText = customerServiceChannelModal.statusText || (
    status.tone === "ok" ? "閰嶇疆鍙敤锛屽鏈嶆秷鎭彲浠ラ€氳繃璇ユ笭閬撹繘鍏ヤ細璇濄€?" : "濉啓蹇呰閰嶇疆鍚庝繚瀛橈紝绯荤粺浼氳嚜鍔ㄦ祴璇曡繛鎺ャ€?"
  );
  return `
    <div class="modal-backdrop" data-close-cs-channel-config>
      <article class="readme-modal cs-channel-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(customerServicePlatformLabel(platform))} customer service channel configuration">
        <div class="readme-modal-head">
          <div class="cs-channel-modal-title">
            ${renderCustomerPlatformIcon(platform)}
            <div>
              <span class="badge ${status.tone === "ok" ? "ok" : "warn"}">${escapeHtml(status.label || channel.status || "needs_config")}</span>
              <h3>${escapeHtml(customerServicePlatformLabel(platform))} customer service access</h3>
              <p>After saving, messages go through the channel adapter. Webhook endpoint: ${escapeHtml(channel.webhookEndpoint || `/api/customer-service/webhooks/${platform}`)}</p>
            </div>
          </div>
          <button class="btn small" type="button" data-close-cs-channel-config>Close</button>
        </div>
        <form class="readme-modal-body cs-channel-config-body" data-cs-channel-form="${escapeHtml(platform)}">
          <div class="cs-channel-help">
            <strong>Connection notes</strong>
            <p>Use the webhook first for platform message callbacks. Official API authorization can later add order, logistics, refund, and private-message sync.</p>
          </div>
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
                      ${options.map((option) => `<option value="${escapeHtml(option)}" ${String(value || "webhook") === option ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}
                    </select>
                    ${field.help ? `<small>${escapeHtml(field.help)}</small>` : ""}
                  </label>
                `;
              }
              return `
                <label class="cs-channel-field">
                  <span>${escapeHtml(field.label)}${field.required ? " *" : ""}</span>
                  <input class="field" name="${escapeHtml(field.name)}" type="${escapeHtml(field.type || "text")}" value="${escapeHtml(value || "")}" placeholder="${escapeHtml(field.placeholder || "")}" autocomplete="off" />
                </label>
              `;
            }).join("")}
          </div>
          <div class="skill-config-status ${status.tone === "ok" ? "ok" : "warn"}">
            ${customerServiceChannelModal.saving ? '<span class="spinner"></span>' : ""}
            <span>${escapeHtml(statusText)}</span>
          </div>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-cs-channel-config>鍙栨秷</button>
            <button class="btn primary" type="submit" ${customerServiceChannelModal.saving ? "disabled" : ""}>淇濆瓨骞舵祴璇?/button>
          </div>
        </form>
      </article>
    </div>
  `;
}

function renderCustomerServiceStoreModal() {
  if (!customerServiceStoreModal) return "";
  const platform = customerServiceStoreModal.platform || "douyin";
  const statusText = customerServiceStoreModal.statusText || "鏂板鍚庝細杩涘叆寰呰繛鎺ョ姸鎬侊紝淇濆瓨鍚庡彲浠ョ户缁厤缃钩鍙版巿鏉冦€?";
  const platforms = [
    ["douyin", "鎶栭煶 / 鎶栧簵"],
    ["taobao", "娣樺疂 / 澶╃尗"],
    ["jd", "浜笢"],
    ["wechat", "寰俊灏忓簵"],
    ["pdd", "鎷煎澶?"],
    ["kuaishou", "蹇墜灏忓簵"],
  ];
  return `
    <div class="modal-backdrop" data-close-cs-store-modal>
      <article class="readme-modal cs-store-modal" role="dialog" aria-modal="true" aria-label="娣诲姞瀹㈡湇搴楅摵">
        <div class="readme-modal-head">
          <div class="cs-channel-modal-title">
            ${renderCustomerPlatformIcon(platform)}
            <div>
              <span class="badge warn">New Store</span>
              <h3>娣诲姞瀹㈡湇搴楅摵</h3>
              <p>鎺ュ叆鍚庡彲鐙珛鎺у埗 AI 鑷姩瀹㈡湇銆佷汉宸ユ帴绠″拰娓犻亾鎺堟潈銆?/p>
            </div>
          </div>
          <button class="btn small" type="button" data-close-cs-store-modal>鍏抽棴</button>
        </div>
        <form class="readme-modal-body cs-channel-config-body" data-cs-store-form>
          <div class="cs-channel-fields">
            <label class="cs-channel-field">
              <span>骞冲彴 *</span>
              <select class="field" name="platform" data-cs-store-platform>
                ${platforms.map(([value, label]) => `<option value="${escapeHtml(value)}" ${platform === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
              </select>
            </label>
            <label class="cs-channel-field">
              <span>搴楅摵鍚嶇О *</span>
              <input class="field" name="name" type="text" value="${escapeHtml(customerServiceStoreModal.name || "")}" placeholder="渚嬪锛氬叞鍗氬畼鏂规棗鑸板簵" autocomplete="off" />
            </label>
            <label class="cs-channel-field">
              <span>骞冲彴搴楅摵 ID</span>
              <input class="field" name="externalStoreId" type="text" value="${escapeHtml(customerServiceStoreModal.externalStoreId || "")}" placeholder="鍙悗缁湪鎺堟潈閰嶇疆閲岃ˉ鍏?" autocomplete="off" />
            </label>
            <label class="cs-channel-check">
              <input type="checkbox" name="aiOn" ${checkedIf(customerServiceStoreModal.aiOn !== false)} />
              <span>榛樿寮€鍚?AI 鑷姩瀹㈡湇</span>
            </label>
          </div>
          <div class="skill-config-status ${customerServiceStoreModal.statusTone || "warn"}">
            ${customerServiceStoreModal.saving ? '<span class="spinner"></span>' : ""}
            <span>${escapeHtml(statusText)}</span>
          </div>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-cs-store-modal>鍙栨秷</button>
            <button class="btn primary" type="submit" ${customerServiceStoreModal.saving ? "disabled" : ""}>淇濆瓨搴楅摵</button>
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
  const examples = {
    orders: ["杩欎釜鎬庝箞涓嬪崟锛?", "鍙互寮€鍙戠エ鍚楋紵", "鏀寔鍝簺鏀粯鏂瑰紡锛?"],
    afterSale: ["鏀跺埌鍚庝笉鍚堥€傛€庝箞鍔烇紵", "淇濅慨澶氫箙锛?", "缂轰欢鍙互琛ュ彂鍚楋紵"],
    logistics: ["浠€涔堟椂鍊欏彂璐э紵", "杩愬崟鍙锋槸澶氬皯锛?", "鑳芥敼鏀惰揣鍦板潃鍚楋紵"],
    product: ["杩欎釜鏈夌幇璐у悧锛?", "鍝釜瑙勬牸閫傚悎鎴戯紵", "涓昏鍗栦粈涔堬紵"],
    refund: ["鍙互閫€璐у悧锛?", "閫€娆惧涔呭埌璐︼紵", "閫€璐у湴鍧€鍦ㄥ摢閲岋紵"],
    coupon: ["浠婂ぉ鏈変紭鎯犲悧锛?", "鏈夋病鏈夊埜锛?", "浼氬憳鏈変粈涔堟椿鍔紵"],
  }[item.id] || ["瀹㈡埛闂绀轰緥", "鍞墠鍜ㄨ绀轰緥", "鍞悗澶勭悊绀轰緥"];
  return `
    <div class="modal-backdrop" data-close-cs-knowledge-modal>
      <article class="readme-modal cs-knowledge-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(item.title)} 鐭ヨ瘑搴撹鎯?">
        <div class="readme-modal-head">
          <div class="cs-channel-modal-title">
            <span class="cs-knowledge-modal-icon">${renderCustomerKnowledgeIcon(item.icon)}</span>
            <div>
              <span class="badge ok">${escapeHtml(item.count)} 鏉＄煡璇?/span>
              <h3>${escapeHtml(item.title)}</h3>
              <p>杩欑被鐭ヨ瘑浼氳 RAG 妫€绱㈠悗浜ょ粰 DeepSeek 鐢熸垚瀹㈡湇鍥炲銆?/p>
            </div>
          </div>
          <button class="btn small" type="button" data-close-cs-knowledge-modal>鍏抽棴</button>
        </div>
        <div class="readme-modal-body cs-knowledge-modal-body">
          <section>
            <strong>褰撳墠绛栫暐</strong>
            <p>${escapeHtml(item.detail || "鏆傛棤璇︽儏")}</p>
          </section>
          <section>
            <strong>鍏稿瀷瀹㈡埛闂</strong>
            <div class="cs-knowledge-examples">
              ${examples.map((example) => `<span>${escapeHtml(example)}</span>`).join("")}
            </div>
          </section>
          <section>
            <strong>鍚庣画閰嶇疆鏂瑰悜</strong>
            <p>杩欓噷鍚庣画浼氭帴鍏ヤ紒涓氱煡璇嗗簱鏉＄洰缂栬緫銆佸紩鐢ㄥ懡涓巼銆佷綆缃俊搴﹂棶棰樻矇娣€鍜屼汉宸ュ鏍搞€?/p>
          </section>
          <div class="modal-actions">
            <button class="btn" type="button" data-close-cs-knowledge-modal>鍏抽棴</button>
            <button class="btn primary" type="button" data-cs-open-knowledge-page>鎵撳紑鐭ヨ瘑搴?/button>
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
    statusText: "姝ｅ湪鍒涘缓搴楅摵...",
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
      statusText: error.message || "搴楅摵鍒涘缓澶辫触锛岃妫€鏌ュ悕绉板拰骞冲彴銆?",
    };
  }
  render();
}

async function saveCustomerServiceChannelConfig(form) {
  const platform = form.dataset.csChannelForm || customerServiceChannelModal?.platform || "";
  const formData = new FormData(form);
  const body = {};
  for (const [key, value] of formData.entries()) body[key] = value;
  body.enabled = form.querySelector('[name="enabled"]')?.checked !== false;
  customerServiceChannelModal = {
    ...(customerServiceChannelModal || {}),
    platform,
    saving: true,
    status: { tone: "warn", label: "娴嬭瘯涓?" },
    statusText: "姝ｅ湪淇濆瓨閰嶇疆骞舵祴璇曡繛鎺?..",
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
    customerServiceChannelModal = {
      platform,
      saving: false,
      status: { tone: "ok", label: "宸查厤缃?" },
      statusText: "杩炴帴閰嶇疆宸蹭繚瀛橈紝Adapter 鏈湴鏍￠獙閫氳繃銆?",
    };
  } catch (error) {
    customerServiceChannelModal = {
      platform,
      saving: false,
      status: { tone: "warn", label: "闇€琛ラ厤缃?" },
      statusText: error.missing?.length
        ? `杩樼己锛?{error.missing.join(" / ")}`
        : (error.message || "杩炴帴娴嬭瘯鏈€氳繃锛岃妫€鏌ラ厤缃€?"),
    };
  }
  render();
}

function renderCustomerPlatformIcon(platform) {
  const labelMap = {
    douyin: "鎶?",
    taobao: "娣?",
    jd: "JD",
    wechat: "寰?",
    pdd: "鎷?",
    kuaishou: "蹇?",
  };
  return `<span class="cs-platform-icon ${escapeHtml(platform)}">${escapeHtml(labelMap[platform] || "搴?")}</span>`;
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
    douyin: "鎶栭煶",
    taobao: "娣樺疂",
    jd: "浜笢",
    wechat: "寰俊",
    pdd: "鎷煎澶?",
    kuaishou: "蹇墜",
  };
  const iconSrc = iconMap[platformKey];
  if (iconSrc) {
    return `<span class="cs-platform-icon ${escapeHtml(platformKey)}"><img src="${escapeHtml(iconSrc)}" alt="${escapeHtml(nameMap[platformKey] || platformKey)}" loading="lazy" /></span>`;
  }
  return `<span class="cs-platform-icon unknown">${escapeHtml(nameMap[platformKey] || "搴?")}</span>`;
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
  const selectedStore = stores.find((item) => item.id === selectedCustomerStoreId) || stores[0];
  selectedCustomerStoreId = selectedStore.id;
  const selectedAiMode = selectedStore.aiMode || (selectedStore.aiOn ? "auto" : "off");
  const selectedAiModeText = customerServiceAiModeLabel(selectedAiMode);
  const messages = getCustomerMessages(selectedStore.id);
  const knowledgeCards = getCustomerKnowledgeCards();
  const onlineCount = stores.filter((item) => item.online).length;
  const aiCount = stores.filter((item) => item.aiOn).length;
  const todayConversations = stores.reduce((sum, item) => sum + item.conversations, 0);
  const realtimeLabel = {
    connected: "瀹炴椂宸茶繛鎺?",
    connecting: "瀹炴椂杩炴帴涓?",
    disconnected: "瀹炴椂閲嶈繛涓?",
    error: "瀹炴椂閲嶈繛涓?",
    unsupported: "娴忚鍣ㄤ笉鏀寔瀹炴椂",
    idle: "瀹炴椂鍑嗗涓?",
  }[customerServiceRealtimeStatus] || "瀹炴椂鍑嗗涓?";
  const realtimeOk = customerServiceRealtimeStatus === "connected";
  return `
    <section class="enterprise-page customer-service-page">
      <header class="cs-hero">
        <div class="cs-title">
          <span class="cs-title-icon">${lineIcon(`<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"></path><path d="M9 10h6M9 14h4"></path>`)}</span>
          <div>
            <h1>鏅鸿兘瀹㈡湇绠＄悊</h1>
            <p>AI 椹卞姩鐨勫叏娓犻亾瀹㈡湇锛?脳24 灏忔椂鑷姩鍥炲锛屾彁鍗囧鎴蜂綋楠屻€?/p>
          </div>
        </div>
        <div class="cs-stats">
          <article><span>${renderCustomerKnowledgeIcon("product")}</span><small>鍦ㄧ嚎搴楅摵</small><strong>${onlineCount}</strong><em>杈冩槰鏃?+2</em></article>
          <article><span>${renderCustomerKnowledgeIcon("service")}</span><small>AI 鎵樼涓?/small><strong>${aiCount}</strong><em>鎵樼鐜?"${Math.round((aiCount / stores.length) * 100)}%</em></article>
          <article><span>${renderCustomerKnowledgeIcon("order")}</span><small>浠婃棩浼氳瘽</small><strong>${todayConversations.toLocaleString("zh-CN")}</strong><em>杈冩槰鏃?+18.6%</em></article>
          <article><span>${renderCustomerKnowledgeIcon("refund")}</span><small>鑷姩瑙ｅ喅鐜?/small><strong>82.4%</strong><em>Shopify 绾у悗鍙?/em></article>
        </div>
      </header>

      <div class="cs-workspace">
        <aside class="cs-store-panel">
          <div class="cs-panel-head">
            <div><h2>搴楅摵鏍?/h2><span>/ Store List</span></div>
            <button type="button" class="cs-add-store">+ 娣诲姞搴楅摵</button>
          </div>
          <div class="cs-store-list">
            ${stores.map((store) => {
              const channel = getCustomerServiceChannel(store.platform);
              const channelState = customerServiceChannelStatus(channel);
              return `
                <article class="cs-store-card ${store.id === selectedStore.id ? "active" : ""}" data-cs-store="${escapeHtml(store.id)}">
                  ${renderCustomerPlatformIcon(store.platform)}
                  <div class="cs-store-copy">
                    <strong>${escapeHtml(store.platformName)} 路 ${escapeHtml(store.name)}</strong>
                    <span class="${store.online ? "online" : "offline"}">${store.online ? "鍦ㄧ嚎" : "绂荤嚎"}</span>
                    <small>${escapeHtml(store.platformName)} 路 ${escapeHtml(channelState.label)}</small>
                  </div>
                  <div class="cs-store-tools">
                    <button type="button" class="cs-channel-button ${escapeHtml(channelState.tone)}" data-cs-channel-config="${escapeHtml(store.platform)}">
                      ${channelState.tone === "ok" ? "绠＄悊" : "杩炴帴"}
                    </button>
                    <label class="cs-ai-mode" title="AI 鍥炲绛栫暐">
                      <span>AI</span>
                      <select data-cs-ai-mode="${escapeHtml(store.id)}" aria-label="AI 鍥炲绛栫暐">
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
          <button type="button" class="cs-more-store">鏇村搴楅摵锛?锛?/button>
        </aside>

        <main class="cs-chat-panel">
          <div class="cs-chat-head">
            <div class="cs-current-store">
              ${renderCustomerPlatformIcon(selectedStore.platform)}
              <div>
                <strong>褰撳墠浼氳瘽锛?{escapeHtml(selectedStore.platformName)} 路 ${escapeHtml(selectedStore.name)}</strong>
                <span class="${selectedStore.online ? "online" : "offline"}">${selectedStore.online ? "鍦ㄧ嚎" : "绂荤嚎"}</span>
              </div>
            </div>
            <div class="cs-chat-actions">
              <span class="cs-pill ${realtimeOk ? "ok" : "warn"}">${escapeHtml(realtimeLabel)}</span>
              <span class="cs-pill">${escapeHtml(selectedAiModeText)}</span>
              <span class="cs-pill ${selectedStore.aiOn ? "ok" : "warn"}">${selectedStore.aiOn ? "AI 鍙弬涓?" : "AI 宸叉殏鍋?"}</span>
              <button type="button" data-cs-transfer>${selectedStore.aiOn ? "杞汉宸ユ帴鍏?" : "鎭㈠ AI 鎵樼"}</button>
            </div>
          </div>

          <div class="cs-chat-stream" id="customerChatStream">
            ${messages.length ? messages.map((message) => `
              <div class="cs-message-row ${message.role}">
                ${message.role === "customer" ? `<span class="cs-avatar">瀹?/span>` : ""}
                <div class="cs-message">
                  <p>${escapeHtml(message.text)}</p>
                  <time>${escapeHtml(message.time)}</time>
                </div>
                ${message.role !== "customer" ? `<span class="cs-bot-avatar">${message.role === "human" ? "瀹㈡湇" : "AI"}</span>` : ""}
              </div>
            `).join("") : `
              <div class="cs-empty-chat">
                <strong>绛夊緟鐪熷疄瀹㈡埛浼氳瘽杩涘叆</strong>
                <span>杩炴帴瀹樻柟娓犻亾銆乄ebhook 鎴栧鍏ユ秷鎭悗锛屼細璇濅細鍑虹幇鍦ㄨ繖閲屻€傚鏈嶅湪涓嬫柟杈撳叆鏃朵唬琛ㄤ汉宸ヤ粙鍏ュ洖澶嶃€?/span>
              </div>
            `}
          </div>

          <form class="cs-composer" id="customerServiceForm">
            <div class="cs-quick-actions">
              ${["璁㈠崟鏌ヨ", "鐗╂祦鏌ヨ", "鍞悗澶勭悊", "鎺ㄨ崘璇濇湳"].map((item) => `<button type="button" data-cs-quick="${escapeHtml(item)}">${escapeHtml(item)}</button>`).join("")}
            </div>
            <div class="cs-input-wrap">
              <input name="message" autocomplete="off" placeholder="璇疯緭鍏ユ秷鎭紝Enter 鍙戦€?/ Shift + Enter 鎹㈣" />
              <button type="submit">鍙戦€?/button>
            </div>
            <div class="cs-chat-status ${selectedStore.aiOn ? "ok" : "warn"}">
              <span></span>${selectedStore.aiOn ? `${escapeHtml(selectedAiModeText)} | knowledge-base context | human can take over anytime` : "Human service is handling this; AI will not auto-send."}
            </div>
            ${customerServiceNotice ? `<div class="cs-runtime-notice warn">${escapeHtml(customerServiceNotice)}</div>` : ""}
          </form>
        </main>

        <aside class="cs-brain-panel">
          <section class="cs-knowledge-card">
            <div class="cs-right-tabs"><strong>鐭ヨ瘑搴?/strong><span>AI 鍥炲绛栫暐</span></div>
            <div class="cs-knowledge-grid">
              ${knowledgeCards.map((item) => `
                <button type="button" class="cs-knowledge-item ${expandedCustomerKnowledge === item.id ? "active" : ""}" data-cs-knowledge="${escapeHtml(item.id)}">
                  <span>${renderCustomerKnowledgeIcon(item.icon)}</span>
                  <strong>${escapeHtml(item.title)}</strong>
                  <small>${escapeHtml(item.count)} 鏉?/small>
                </button>
              `).join("")}
            </div>
            <div class="cs-knowledge-detail">
              ${escapeHtml((knowledgeCards.find((item) => item.id === expandedCustomerKnowledge) || knowledgeCards[0]).detail)}
            </div>
          </section>

          <section class="cs-ai-flow">
            <h3>AI 宸ヤ綔鍘熺悊</h3>
            <p>瀛︿範鐭ヨ瘑搴?+ 澶фā鍨嬫帹鐞?= 鏅鸿兘鑷姩鍥炲</p>
            <div class="cs-flow-row">
              <article><span>${renderCustomerKnowledgeIcon("order")}</span><strong>鐭ヨ瘑搴撳涔?/strong><small>搴楅摵鐭ヨ瘑娌夋穩缁欑煡璇嗗簱</small></article>
              <b>+</b>
              <article><span>${lineIcon(`<path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"></path><circle cx="12" cy="12" r="4"></circle>`)}</span><strong>澶фā鍨嬫帹鐞?/strong><small>鐞嗚В鎰忓浘鐢熸垚鏈€浼樼瓟妗?/small></article>
              <b>=</b>
              <article><span>${renderCustomerKnowledgeIcon("service")}</span><strong>鑷姩鍥炲</strong><small>鑷劧璇█鐢熸垚 24/7 鍝嶅簲</small></article>
            </div>
          </section>

          <section class="cs-health-card">
            <div><h3>鐭ヨ瘑搴撳仴搴峰害</h3><strong>浼樼 92 鍒?/strong></div>
            <div class="cs-health-bar"><i style="width:92%"></i></div>
            <p><span>鐭ヨ瘑瑕嗙洊鐜?/span><strong>92%</strong></p>
            <p><span>鐭ヨ瘑鍑嗙‘鐜?/span><strong>95%</strong></p>
            <p><span>鏈€杩戞洿鏂?/span><strong>浠婂ぉ 09:32</strong></p>
            <button type="button">鍘讳紭鍖栫煡璇嗗簱</button>
          </section>
        </aside>
      </div>
    </section>
  `;
}

function bindCustomerServiceEvents() {
  const stream = document.getElementById("customerChatStream");
  if (stream) stream.scrollTop = stream.scrollHeight;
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
      render();
    });
  });
  document.querySelectorAll("[data-cs-channel-config]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      customerServiceChannelModal = {
        platform: button.dataset.csChannelConfig || "",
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
        customerServiceNotice = `宸插垏鎹负锛?{customerServiceAiModeLabel(mode)}`;
      } catch (error) {
        customerServiceNotice = error.message || "AI 鍥炲绛栫暐淇濆瓨澶辫触锛岃妫€鏌ユ湇鍔¤繛鎺ュ悗閲嶈瘯銆?";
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
      customerServiceNotice = error.message || "AI 鎺ョ鐘舵€佸垏鎹㈠け璐ワ紝璇锋鏌ユ湇鍔¤繛鎺ュ悗閲嶈瘯銆?";
    }
    render();
  });
  document.querySelectorAll("[data-cs-quick]").forEach((button) => {
    button.addEventListener("click", async () => {
      const stores = getCustomerServiceStores();
      const store = stores.find((item) => item.id === selectedCustomerStoreId) || stores[0];
      const actionMap = {
        "璁㈠崟鏌ヨ": "order-query",
        "鐗╂祦鏌ヨ": "logistics-query",
        "鍞悗澶勭悊": "after-sales-ticket",
        "鎺ㄨ崘璇濇湳": "recommend-reply",
      };
      const action = actionMap[button.dataset.csQuick] || "recommend-reply";
      button.disabled = true;
      try {
        const payload = await executeCustomerServiceQuickAction(store.id, action);
        const result = payload.result || {};
        if (result.status === "blocked") {
          customerServiceNotice = result.message || "璇ュ姩浣滅己灏戝钩鍙版巿鏉冩垨涓氬姟鏁版嵁銆?";
        } else if (result.draft?.reply) {
          customerServiceNotice = `AI 鑽夌宸茬敓鎴愶細${result.draft.reply}`;
        } else if (result.ticket?.title) {
          customerServiceNotice = `宸插垱寤哄伐鍗曪細${result.ticket.title}`;
        } else {
          customerServiceNotice = "鍔ㄤ綔宸插畬鎴愩€?";
        }
      } catch (error) {
        customerServiceNotice = error.message || "蹇嵎鍔ㄤ綔鎵ц澶辫触锛岃妫€鏌ユ笭閬撴巿鏉冨拰鏁版嵁婧愩€?";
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
      customerServiceNotice = error.message || "娑堟伅鍙戦€佸け璐ワ紝璇锋鏌ュ鏈嶆湇鍔¤繛鎺ュ悗閲嶈瘯銆?";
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
  const moduleMap = new Map(modules.map((item) => [item.id, item]));
  const slottedIds = new Set(Object.values(placements).flatMap((ids) => Array.isArray(ids) ? ids : [ids]).filter(Boolean));
  const dockModules = modules.filter((item) => !slottedIds.has(item.id));
  const connectedCore = slots
    .map((slot) => (placements[slot.id] || []).map((id) => moduleMap.get(id)).filter(Boolean))
    .filter((items) => items.some((item) => item.ready)).length;
  const readySkills = skillCapabilities.filter((item) => item.status === "ready");
  const blockedSkills = skillCapabilities.filter((item) => item.status !== "ready" && item.enabled !== false);
  const recentRuns = (state.toolRuns || []).slice(0, 5);
  return `
    <section class="enterprise-page integration-page integration-command-page integration-workbench-page">
      <div class="integration-workbench-head">
        <div class="integration-title-lockup">
          <span class="integration-title-icon">${lineIcon(`<path d="M7 7h10v10H7z"></path><path d="M3 12h4M17 12h4M12 3v4M12 17v4"></path>`)}</span>
          <div>
            <h1>闆嗘垚涓績</h1>
            <p>灏嗗閮ㄨ兘鍔涙嫋鍏ユ帴鍙ｆЫ锛岃 CEO Agent 璋冪敤瀹冧滑瀹屾垚浠诲姟銆?/p>
          </div>
        </div>
        <div class="integration-health-panel">
          <span><small>鏍稿績杩炴帴</small><strong>${escapeHtml(connectedCore)} / ${escapeHtml(slots.length)}</strong></span>
          <span><small>Skills</small><strong>${escapeHtml(readySkills.length)} / ${escapeHtml(skillCapabilities.length)}</strong></span>
          <span><small>寰呮巿鏉?/small><strong>${escapeHtml(blockedSkills.length)}</strong></span>
          <span class="run-health"><small>杩愯鐘舵€?/small><strong><i></i>绋冲畾</strong></span>
        </div>
      </div>

      <div class="integration-workbench-layout">
        <article class="integration-canvas-panel">
          <div class="integration-canvas-topline">
            <div>
              <span class="eyebrow">Core Routing Board</span>
              <h3>鏍稿績杩炴帴</h3>
              <p>鍏抽敭鑳藉姏宸插氨缁悗锛孋EO 鎵嶄細鍦?Mission Plan 涓皟鐢ㄥ畠浠€?/p>
            </div>
            <div class="integration-canvas-dots"><i></i><i></i><i></i></div>
          </div>
          <div class="integration-canvas-body integration-socket-matrix">
            <div class="integration-socket-zone top">
              ${slots.filter((slot) => slot.zone === "top").map((slot) => renderIntegrationSocketSlot(slot, (placements[slot.id] || []).map((id) => moduleMap.get(id)).filter(Boolean))).join("")}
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
                <b>鎷栨嫿鎻掍欢</b>
                <span>鎶婅兘鍔涙彃鍒板乏渚ц建閬擄紝鍗冲彲杩涘叆 CEO 鐨勫彲璋冪敤鑼冨洿銆?/span>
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
              <h3>鍙敤鎻掍欢搴?/h3>
              <p>鎷栨嫿鎻掍欢鍒拌建閬撴彃妲借繘琛岃繛鎺?/p>
            </div>
            <button class="plugin-market-button" type="button" data-tab-jump="integrations">鎻掍欢甯傚満</button>
          </div>
          <div class="plugin-dock-filter">
            <span>鍏ㄩ儴绫诲瀷</span>
            <i></i>
          </div>
          <div class="plugin-dock-list" data-plugin-dock-list data-scroll-key="integrations:dock">
            ${dockModules.map((item) => renderIntegrationPluginModule(item, { dock: true })).join("") || '<div class="integration-empty-dock">鎵€鏈夋彃浠堕兘宸叉彃鍏ヨ建閬撱€?/div>'}
          </div>
        </aside>
      </div>

      <article class="integration-recent-panel">
        <div class="integration-recent-head">
          <h3>鏈€杩戣皟鐢?/h3>
          <button class="ghost-link" type="button" data-tab-jump="runs">鏌ョ湅鎵€鏈夎皟鐢?/button>
        </div>
        <div class="integration-recent-strip">
          ${recentRuns.map((run) => renderIntegrationRecentRun(run)).join("") || '<div class="integration-recent-empty">Agent 璋冪敤澶栭儴鑳藉姏鍚庝細鏄剧ず鍦ㄨ繖閲屻€?/div>'}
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

function getIntegrationSocketSlots() {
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
      label: `Socket ${number}`,
      title: `Interface Slot ${number}`,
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
    normalized[slot.id] = ids;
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
    const skill = skillMap.get(id) || {};
    const ready = skill.status === "ready";
    const enabled = skill.enabled !== false;
    return {
      id,
      kind: "skill",
      skillId: id,
      name: skill.name || fallback.name,
      type: fallback.type,
      description: ownerSkillSummary(skill) || fallback.description,
      category: fallback.category,
      ready,
      enabled,
      icon: fallback.icon || renderSkillCapabilityIcon(skill.category ? skill : { category: fallback.skillCategory || fallback.category }),
    };
  };
  return [
    {
      id: "douyin",
      kind: "profile",
      profileSection: "datasources",
      name: "鎶栭煶鍟嗘埛鍚庡彴",
      type: "Social",
      description: douyin ? `${douyin.accountName || douyin.name || "鎶栭煶璐﹀彿"} / ${douyin.mode || "csv_import"}` : "璁㈠崟銆佽瘎浠枫€侀€€娆俱€佺嚎绱㈡暟鎹?",
      category: "Social",
      ready: Boolean(douyin && isOperationalDataSource(douyin)),
      enabled: true,
      icon: renderDataSourceIcon("douyin"),
    },
    skillModule("google_workspace", {
      name: "Google Workspace",
      type: "Workspace",
      description: "Gmail銆丏rive銆丼heets銆丆alendar銆丏ocs",
      category: "Workspace",
      skillCategory: "workspace",
      icon: googleWorkspaceIcon(),
    }),
    skillModule("document_office", {
      name: "Office Document Intelligence",
      type: "Documents",
      description: "PDF / Word / Excel / PPT 鏈湴澶勭悊",
      category: "Documents",
      skillCategory: "documents",
      icon: documentIcon(),
    }),
    {
      id: "billing_payments",
      kind: "system",
      name: "鏀粯缃戝叧",
      type: "Payment",
      description: "鏀粯瀹濄€佸井淇℃敮浠樿鍗曚笌濂楅寮€閫?",
      category: "Payments",
      ready: Boolean(state.billingGateway?.mainlandPayments?.enabled || state.billingGateway?.provider?.provider),
      enabled: true,
      icon: lineIcon(`<rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M3 9h18M7 15h4"></path>`),
    },
    {
      id: "data_source_connector",
      kind: "profile",
      profileSection: "datasources",
      name: "浼佷笟鏁版嵁婧?",
      type: "Data",
      description: hasOperationalSource ? "宸叉帴鍏ヤ笟鍔℃暟鎹簮" : "琛ㄦ牸銆乄ebhook銆丆RM 浜嬩欢",
      category: "Data",
      ready: hasOperationalSource,
      enabled: true,
      icon: dataSourceStackIcon(),
    },
    skillModule("composio_external_apps", {
      name: "External App Connector",
      type: "Custom API",
      description: "杩炴帴澶栭儴搴旂敤涓庢湇鍔?",
      category: "Custom",
      skillCategory: "external_apps",
    }),
    {
      id: "email",
      kind: "profile",
      profileSection: "email",
      name: "閭鏀跺彂",
      type: "Workspace",
      description: email.username || "閭欢鍙戦€併€侀檮浠跺拰瀹氭椂鎵弿",
      category: "Workspace",
      ready: Boolean(email.enabled && email.smtpHost && email.username && email.smtpPassword),
      enabled: email.enabled !== false,
      icon: renderProfileConfigIcon("email"),
    },
    {
      id: "douyin_messages",
      kind: "profile",
      profileSection: "douyin_messages",
      name: "鎶栭煶绉佷俊鍥炲鍔╂墜",
      type: "Social",
      description: "鍗婅嚜鍔ㄥ洖澶嶅缓璁笌浜哄伐纭",
      category: "Social",
      ready: douyinMessaging.enabled !== false,
      enabled: douyinMessaging.enabled !== false,
      icon: renderDataSourceIcon("douyin"),
    },
    skillModule("azure_document_intelligence", {
      name: "Enterprise Document AI",
      type: "Documents",
      description: "OCR銆佽〃鏍兼娊鍙栥€佸鏉?PDF 瑙ｆ瀽",
      category: "Documents",
      skillCategory: "documents",
    }),
    skillModule("firecrawl_web_access", {
      name: "Firecrawl",
      type: "Data",
      description: "鍏紑缃戦〉鎶撳彇涓庡彉鍖栫洃鎺?",
      category: "Data",
      skillCategory: "web_access",
    }),
    skillModule("cloudflare_runtime", {
      name: "Cloudflare Runtime",
      type: "Custom API",
      description: "鍏綉閮ㄧ讲銆佸畾鏃朵换鍔″拰鍏ュ彛鏈嶅姟",
      category: "Custom",
      skillCategory: "deployment",
    }),
    skillModule("courier_notifications", {
      name: "Courier",
      type: "Notification",
      description: "閭欢銆佺煭淇°€丳ush 涓庣兢鏈哄櫒浜洪€氱煡",
      category: "Workspace",
      skillCategory: "notifications",
    }),
    {
      id: "notifications",
      kind: "profile",
      profileSection: "notifications",
      name: "浼佷笟娑堟伅鎺ㄩ€?",
      type: "Notification",
      description: notifications.webhookUrl ? `${notifications.provider || "Enterprise messaging"} configured` : "WeCom / Feishu / DingTalk",
      category: "Workspace",
      ready: Boolean(notifications.enabled && notifications.webhookUrl),
      enabled: notifications.enabled !== false,
      icon: renderProfileConfigIcon("notifications"),
    },
    {
      id: "documents",
      kind: "profile",
      profileSection: "documents",
      name: "绛惧悕涓庢按鍗?",
      type: "Documents",
      description: watermark.text || signature.signerName || "榛樿姘村嵃銆佺數瀛愮鍚嶅拰瀹℃壒绛栫暐",
      category: "Documents",
      ready: Boolean((watermark.enabled && watermark.text) || (signature.enabled && signature.imagePath)),
      enabled: (watermark.enabled || signature.enabled) !== false,
      icon: renderProfileConfigIcon("documents"),
    },
    skillModule("sentry_observability", {
      name: "Sentry",
      type: "Observability",
      description: "鐢熶骇閿欒鐩戞帶涓庡洖娴?",
      category: "Data",
      skillCategory: "observability",
    }),
    skillModule("remotion_video", {
      name: "Remotion",
      type: "Media",
      description: "浜у搧瀹ｄ紶瑙嗛鍜屼氦浠樿鏄?MP4",
      category: "Documents",
      skillCategory: "media",
    }),
    skillModule("typefully_social", {
      name: "Typefully",
      type: "Social",
      description: "绀惧獟鍐呭銆佹帓绋嬪拰鍙戝竷",
      category: "Social",
      skillCategory: "social",
    }),
    skillModule("better_auth_identity", {
      name: "Better Auth",
      type: "Identity",
      description: "璐﹀彿銆佷紒涓氱┖闂淬€佹潈闄愬拰 2FA",
      category: "Custom",
      skillCategory: "auth",
    }),
    skillModule("webapp_testing", {
      name: "Webapp Testing",
      type: "QA",
      description: "椤甸潰鑷姩楠屾敹涓庡洖褰掓祴璇?",
      category: "Custom",
      skillCategory: "qa",
    }),
  ];
}

function renderIntegrationSocketSlot(slot = {}, plugins = []) {
  const items = (Array.isArray(plugins) ? plugins : [plugins]).filter(Boolean);
  const connected = items.length > 0;
  const ready = items.some((plugin) => plugin.ready);
  return `
    <div class="integration-socket-slot ${connected ? "is-filled" : "is-empty"} ${ready ? "is-ready" : ""}" data-socket-id="${escapeHtml(slot.id)}" data-socket-zone="${escapeHtml(slot.zone || "")}">
      <span class="socket-contact left"></span>
      <span class="socket-contact right"></span>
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
          <strong>Drop plugin here</strong>
        </div>
      `}
    </div>
  `;
}

function renderIntegrationPluginModule(plugin = null, options = {}) {
  if (!plugin) return "";
  const connectedTone = plugin.ready ? "connected" : "pending";
  const enabledTone = plugin.enabled ? "enabled" : "disabled";
  const actionHtml = plugin.kind === "skill"
    ? `
      <button class="plugin-action" type="button" data-config-skill="${escapeHtml(plugin.skillId)}">${plugin.ready ? "绠＄悊" : "杩炴帴"}</button>
      <button class="plugin-action subtle" type="button" data-skill-toggle="${escapeHtml(plugin.skillId)}" data-enabled="${plugin.enabled ? "false" : "true"}">${plugin.enabled ? "鍋滅敤" : "鍚敤"}</button>
    `
    : plugin.profileSection
      ? `
        <button class="plugin-action" type="button" data-open-profile-section="${escapeHtml(plugin.profileSection)}">${plugin.ready ? "绠＄悊" : "杩炴帴"}</button>
        ${plugin.profileSection !== "datasources" ? `<button class="plugin-action subtle" type="button" data-profile-toggle="${escapeHtml(plugin.profileSection)}" data-enabled="${plugin.enabled ? "false" : "true"}">${plugin.enabled ? "鍋滅敤" : "鍚敤"}</button>` : ""}
      `
      : `<button class="plugin-action" type="button" data-tab-jump="settings">绠＄悊</button>`;
  return `
    <div class="plugin-module ${options.floating ? "floating" : ""} ${options.dock ? "dock-item" : ""} ${options.slotted ? "slotted" : ""} ${plugin.ready ? "ready" : "pending"}" draggable="false" data-plugin-id="${escapeHtml(plugin.id)}">
      <span class="plugin-grip" aria-hidden="true"></span>
      <span class="plugin-logo">${plugin.icon || renderSkillCapabilityIcon({ category: plugin.category })}</span>
      <span class="plugin-copy">
        <strong>${escapeHtml(plugin.name)}</strong>
        <small>${escapeHtml(plugin.description)}</small>
      </span>
      <span class="plugin-lights" aria-label="杩炴帴鍜屽惎鐢ㄧ姸鎬?">
        <i class="status-light ${connectedTone}" title="${plugin.ready ? "Connected" : "Pending"}"></i>
        <i class="status-light ${enabledTone}" title="${plugin.enabled ? "Enabled" : "Disabled"}"></i>
      </span>
      <span class="plugin-actions">${actionHtml}</span>
    </div>
  `;
}

function placeIntegrationPluginIntoSocket(pluginId, socketId) {
  if (!pluginId || !socketId) return false;
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
  if (!modules.some((item) => item.id === pluginId)) return false;
  const current = { ...getIntegrationWorkbenchPlacements(modules) };
  for (const key of Object.keys(current)) {
    const ids = Array.isArray(current[key]) ? current[key] : (current[key] ? [current[key]] : []);
    current[key] = ids.filter((id) => id !== pluginId);
  }
  const targetIds = Array.isArray(current[socketId]) ? current[socketId] : (current[socketId] ? [current[socketId]] : []);
  if (!targetIds.includes(pluginId)) targetIds.push(pluginId);
  current[socketId] = targetIds;
  saveIntegrationWorkbenchPlacements(current);
  render();
  return true;
}

function removeIntegrationPluginFromSocket(pluginId) {
  if (!pluginId) return false;
  const modules = buildIntegrationPluginModules(getProfile(), state.skillCapabilities || [], state.dataSources || []);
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
        <strong>${escapeHtml(run.tool || skill?.name || run.name || "Agent 璋冪敤")}</strong>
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

function ownerSkillSummary(item = {}) {
  if (item.ownerVisibleSummary) return item.ownerVisibleSummary;
  const summaries = {
    composio_external_apps: "鏇夸綘杩炴帴澶栭儴涓氬姟绯荤粺骞舵墽琛屽姩浣?",
    google_workspace: "璇诲彇閭欢銆佺綉鐩樸€佽〃鏍笺€佹棩鍘嗗拰鏂囨。",
    document_office: "澶勭悊 PDF銆乄ord銆丒xcel銆丳PT銆佺鍚嶅拰姘村嵃",
    azure_document_intelligence: "瑙ｆ瀽澶嶆潅鏂囨。銆佹壂鎻忎欢銆佽〃鏍煎拰寮曠敤",
    firecrawl_web_access: "鎶撳彇缃戦〉銆佹悳绱俊鎭€佺洃鎺ч〉闈㈠彉鍖?",
    webapp_testing: "鑷姩鎵撳紑椤甸潰骞堕獙鏀跺叧閿祦绋?",
    cloudflare_runtime: "鎶婂簲鐢ㄥ彂甯冨埌鍏綉骞惰繍琛屽畾鏃朵换鍔?",
    courier_notifications: "閫氳繃閭欢銆佺煭淇℃垨缇ゆ満鍣ㄤ汉鍙戦€侀€氱煡",
    sentry_observability: "鍙戠幇绾夸笂閿欒骞跺洖娴佺粰 QA 鍜屽鏈?",
    remotion_video: "鐢熸垚浜у搧浠嬬粛鎴栦氦浠樿鏄庤棰?",
    typefully_social: "鐢熸垚绀惧獟鍐呭骞跺畨鎺掑彂甯冩椂闂?",
    better_auth_identity: "绠＄悊鑰佹澘璐﹀彿銆佷紒涓氱┖闂淬€佹潈闄愬拰浜屾楠岃瘉",
  };
  return summaries[item.id] || (item.capabilities || []).slice(0, 2).join(" / ") || "CEO 鍙皟鐢ㄧ殑浼佷笟鑳藉姏";
}

function ownerSkillNextStep(item = {}) {
  if (item.ownerNextStep) return item.ownerNextStep;
  if (item.status === "plan_required" || item.allowedByPlan === false) {
    return `Upgrade to ${item.minPlan || "Pro"} to use this capability.`;
  }
  if (item.status === "ready") return "CEO can call this capability directly.";
  const missing = skillNextStepOwnerLabels(item);
  return missing ? `Next step: ${missing}` : "Next step: complete authorization";
}

function findClientSkill(skillId = "") {
  return (state?.skillCapabilities || []).find((item) => item.id === skillId) || null;
}

function skillIdFromToolRun(run = {}) {
  const match = String(run.tool || "").match(/^skill:([^:]+):/);
  return match ? match[1] : "";
}

function ownerSkillActionMessage(skillId = "", fallback = "褰撳墠鑳藉姏杩橀渶瑕佹巿鏉冩垨閰嶇疆銆?") {
  const item = findClientSkill(skillId);
  if (!item) return fallback;
  const nextStep = ownerSkillNextStep(item);
  return `${item.name || "杩欎釜鑳藉姏"}锛?{nextStep || fallback}`;
}

function ownerPreflightStatusMessage(run = {}) {
  const output = run.output || {};
  const skillId = skillIdFromToolRun(run);
  if (!String(run.tool || "").includes(":test")) return "";
  if (output.adapterMode === "mock") return "鍐呴儴妫€鏌ュ彲鐢?";
  if (run.status === "blocked" || output.safeToExecute === false) {
    return ownerSkillActionMessage(skillId, "闇€瑕佸畬鎴愭巿鏉冩垨閰嶇疆銆?");
  }
  if (output.preflightType === "local_runtime" && output.runtimeVerified) {
    return "鏈湴杩愯鏃跺彲鐢?";
  }
  if (output.verifiedScope === "configuration_present_only" && output.externalProviderContacted === false) {
    return "閰嶇疆宸蹭繚瀛橈紝鐪熷疄鍔ㄤ綔鏃堕獙璇佹湇鍔″晢";
  }
  if (output.connectionVerified) return "鏈嶅姟鍟嗚繛鎺ュ凡楠岃瘉";
  return output.message ? "杩炴帴妫€鏌ュ凡瀹屾垚" : "";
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
  if (text.includes("disabled")) return "闇€瑕侀噸鏂板惎鐢?";
  if (text.includes("google")) return "杩炴帴 Google Workspace 鎺堟潈";
  if (text.includes("azure")) return "杩炴帴浼佷笟鏂囨。瑙ｆ瀽鏈嶅姟";
  if (text.includes("firecrawl")) return "杩炴帴缃戦〉鎶撳彇鏈嶅姟";
  if (text.includes("cloudflare")) return "閰嶇疆鍏綉鍙戝竷璐﹀彿";
  if (text.includes("courier")) return "杩炴帴閫氱煡娓犻亾";
  if (text.includes("sentry")) return "杩炴帴閿欒鐩戞帶璐﹀彿";
  if (text.includes("typefully")) return "杩炴帴绀惧獟鍙戝竷璐﹀彿";
  if (text.includes("composio")) return "杩炴帴澶栭儴搴旂敤涓績";
  if (text.includes("better_auth") || text.includes("auth")) return "閰嶇疆浼佷笟璐﹀彿鏉冮檺";
  if (text.includes("playwright")) return "瀹夎椤甸潰楠屾敹杩愯鏃?";
  if (text.includes("remotion")) return "瀹夎瑙嗛鐢熸垚杩愯鏃?";
  if (text.includes("module:")) return "瀹夎鏈湴杩愯鑳藉姏";
  if (text.includes("one_of")) return "閫夋嫨涓€绉嶆巿鏉冩柟寮?";
  if (text.includes("account")) return "閰嶇疆璐﹀彿 ID";
  if (text.includes("endpoint")) return "閰嶇疆鏈嶅姟鍦板潃";
  if (text.includes("token") || text.includes("key") || text.includes("secret")) return "琛ュ厖鎺堟潈鍑瘉";
  return "琛ュ厖杩炴帴閰嶇疆";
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
      <div class="page-title-row">
        <div>
          <h1>涓汉涓績</h1>
          <p>璐﹀彿銆佽澶囥€佹湰鍦版暟鎹竟鐣屽拰涓汉浜や粯閰嶇疆缁熶竴鏀惧湪杩欓噷銆?/p>
        </div>
      </div>
      ${renderHybridRuntimePanel()}
      ${renderPersonalProfileOverview()}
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
    { label: "涓婁紶鏂囦欢", value: runtime.localData?.uploads ?? state.uploads?.length ?? 0 },
    { label: "浜や粯浜х墿", value: runtime.localData?.outputs ?? deliverableCount },
    { label: "鐭ヨ瘑搴?", value: state.knowledge?.length ?? 0 },
    { label: "鏂囨。婧?", value: state.documentSources?.length ?? 0 },
  ];
  return `
    <section class="personal-profile-grid">
      <article class="enterprise-card personal-profile-card">
        <div class="subcard-head">
          <div>
            <h3>璐﹀彿璧勬枡</h3>
            <p>杩欓噷淇濈暀鐢ㄦ埛韬唤銆佸椁愬拰璁惧鐘舵€併€傚閮ㄨ兘鍔涜繛鎺ヨ鍒伴泦鎴愪腑蹇冨畬鎴愩€?/p>
          </div>
          ${renderEnterpriseStatus(account.status || "active", account.status === "banned" ? "宸插皝绂?" : "姝ｅ父")}
        </div>
        <div class="personal-profile-main">
          <div class="account-avatar">${escapeHtml((profile.companyName || profile.ownerName || "L").slice(0, 1).toUpperCase())}</div>
          <div>
            <strong>${escapeHtml(profile.ownerName || account.name || "Lamboo User")}</strong>
            <span>${escapeHtml(profile.contactEmail || account.email || profile.email?.username || "鏈粦瀹氶偖绠?")}</span>
            <small>${escapeHtml(profile.companyName || "涓汉宸ヤ綔绌洪棿")}</small>
          </div>
        </div>
        <div class="profile-summary-grid">
          <span><b>${escapeHtml(planId)}</b><small>褰撳墠濂楅</small></span>
          <span><b>${escapeHtml(subscription.status || "local")}</b><small>璁㈤槄鐘舵€?/small></span>
          <span><b>${escapeHtml(state.controlPlane?.devices?.length || 1)}</b><small>缁戝畾璁惧</small></span>
        </div>
        <div class="profile-action-row">
          <button class="btn small" type="button" data-open-profile-section="identity">缂栬緫涓汉璧勬枡</button>
          <button class="btn small" type="button" data-open-profile-section="documents">绛惧悕涓庢按鍗?/button>
        </div>
      </article>

      <article class="enterprise-card personal-profile-card">
        <div class="subcard-head">
          <div>
            <h3>鏈湴鏁版嵁</h3>
            <p>鏂囦欢銆佷骇鐗╁拰鐭ヨ瘑搴撻粯璁ょ暀鍦ㄦ湰鏈?Runtime銆?/p>
          </div>
          ${renderEnterpriseStatus("ready", "鏈湴灏辩华")}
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
            <h3>搴旂敤璁剧疆</h3>
            <p>鍋忓ソ銆佹ā鍨嬨€佸畨鍏ㄦā寮忓拰浼佷笟澧炲己鑳藉姏鏀惧湪璁剧疆椤电淮鎶ゃ€?/p>
          </div>
        </div>
        <div class="profile-action-row">
          <button class="btn primary" type="button" data-tab-jump="settings">杩涘叆璁剧疆</button>
          <button class="btn" type="button" data-tab-jump="integrations">杩涘叆闆嗘垚涓績</button>
        </div>
      </article>
    </section>
  `;
}

function renderSettings() {
  return `
    <section class="enterprise-page settings-page">
      <div class="page-title-row">
        <div>
          <h1>璁剧疆</h1>
          <p>绠＄悊搴旂敤澶栬銆佺紪杈戝櫒鍋忓ソ銆佹潈闄愮瓥鐣ュ拰鑷畾涔夋ā鍨嬨€?/p>
        </div>
      </div>
      <div class="settings-console-grid">
        <article class="enterprise-card settings-preference-card">
          <div class="settings-preference-icon settings-preference-theme"></div>
          <div>
            <h3>澶栬涓庝富棰?/h3>
            <p>棰勭暀鍝佺墝鑹层€佹繁娴呰壊妯″紡銆侀〉闈㈠瘑搴﹀拰鍔ㄦ晥鍋忓ソ鐨勯厤缃叆鍙ｃ€?/p>
          </div>
          <span>寰呴厤缃?/span>
        </article>
        <article class="enterprise-card settings-preference-card">
          <div class="settings-preference-icon settings-preference-code"></div>
          <div>
            <h3>浠ｇ爜涓庨槄璇讳綋楠?/h3>
            <p>棰勭暀浠ｇ爜瀛椾綋銆佸瓧鍙枫€丮arkdown 棰勮鍜屾枃妗ｅ脊绐楅槄璇绘牱寮忋€?/p>
          </div>
          <span>寰呴厤缃?/span>
        </article>
        <article class="enterprise-card settings-preference-card">
          <div class="settings-preference-icon settings-preference-model"></div>
          <div>
            <h3>妯″瀷鍋忓ソ</h3>
            <p>棰勭暀 CEO Brain銆乄orker Agent銆佹枃妗ｈ瑙夋ā鍨嬪拰鎴愭湰绛栫暐閰嶇疆銆?/p>
          </div>
          <span>寰呴厤缃?/span>
        </article>
        <article class="enterprise-card settings-preference-card">
          <div class="settings-preference-icon settings-preference-shield"></div>
          <div>
            <h3>鏉冮檺涓庡畨鍏?/h3>
            <p>棰勭暀璁惧缁戝畾銆佹晱鎰熸搷浣滅‘璁ゃ€佹暟鎹暀鏈湴鍜屽璁℃棩蹇楃瓥鐣ャ€?/p>
          </div>
          <span>寰呴厤缃?/span>
        </article>
      </div>
      ${renderEnterpriseSecuritySettings()}
    </section>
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
  const blockerText = (runtime.blockers || []).map((item) => item.message || item.code).filter(Boolean).join("锛?");
  return `
    <form class="enterprise-card settings-enterprise-security" id="enterpriseSecurityForm">
      <div class="subcard-head">
        <div>
          <h3>浼佷笟瀹夊叏妯″紡</h3>
          <p>閫夋嫨妯″瀷璋冪敤璺緞锛氫娇鐢?lamboo 浜戠棰濆害銆佷紒涓氳嚜宸辩殑 Key锛屾垨浼佷笟绉佹湁妯″瀷缃戝叧銆?/p>
        </div>
        <div class="inline-tags">
          ${renderEnterpriseStatus(runtime.status || "needs_config", runtime.status === "ready" ? "鍙敤" : "闇€閰嶇疆")}
          <span>${escapeHtml(runtime.label || "鏅€氭ā寮?")}</span>
        </div>
      </div>
      ${blockerText ? `<div class="integration-plain-note danger">${escapeHtml(blockerText)}</div>` : ""}
      <div class="form-grid">
        <label class="field-label wide">
          瀹夊叏妯″紡
          <select class="field" name="mode">
            <option value="standard" ${selectIf(config.mode, "standard")}>鏅€氭ā寮忥細浣跨敤 lamboo 妯″瀷棰濆害</option>
            <option value="byok" ${selectIf(config.mode, "byok")}>浼佷笟 BYOK锛氫娇鐢ㄤ紒涓氳嚜宸辩殑妯″瀷 Key</option>
            <option value="private_gateway" ${selectIf(config.mode, "private_gateway")}>绉佹湁妯″瀷缃戝叧锛氳姹傚彂寰€浼佷笟缃戝叧</option>
          </select>
        </label>
      </div>
      <div class="settings-section">
        <h4>BYOK 妯″瀷 Key</h4>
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
        <h4>绉佹湁妯″瀷缃戝叧</h4>
        <div class="form-grid">
          <input class="field wide" name="privateGateway.endpoint" placeholder="浼佷笟妯″瀷缃戝叧鍦板潃锛屼緥濡?https://llm.company.com/v1/chat/completions" value="${escapeHtml(gateway.endpoint || "")}" />
          <input class="field" name="privateGateway.apiKey" type="password" placeholder="缃戝叧璁块棶 Token" value="${escapeHtml(gateway.apiKey || "")}" />
          <input class="field" name="privateGateway.provider" placeholder="鍗忚绫诲瀷锛歰penai / deepseek" value="${escapeHtml(gateway.provider || "openai")}" />
          <input class="field" name="privateGateway.model" placeholder="榛樿妯″瀷" value="${escapeHtml(gateway.model || "")}" />
        </div>
      </div>
      <div class="profile-action-row">
        <button class="btn primary" type="submit" ${busy ? "disabled" : ""}>淇濆瓨瀹夊叏妯″紡</button>
        <span>${escapeHtml(runtime.routing?.rawFilesStayLocal ? "鍘熷鏂囦欢榛樿鐣欏湪鏈満銆?" : "淇濆瓨鍚庝細閲嶆柊鏍￠獙妯″瀷璋冪敤璺緞銆?")}</span>
      </div>
    </form>
  `;
}

function renderProfile() {
  return renderPersonalProfileOverview();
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
}

function renderIdentitySettings(profile = {}) {
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>韬唤淇℃伅</h4>
      <div class="form-grid">
        <input class="field" name="ownerName" placeholder="鑰佹澘/璐熻矗浜哄鍚?" value="${escapeHtml(profile.ownerName || "")}" />
        <input class="field" name="companyName" placeholder="鍏徃鍚嶇О" value="${escapeHtml(profile.companyName || "")}" />
        <input class="field wide" name="contactEmail" placeholder="榛樿鑱旂郴閭" value="${escapeHtml(profile.contactEmail || "")}" />
      </div>
    </div>
  `;
}

function renderDeploymentSettings(deployment = {}) {
  return `
    <div class="settings-section profile-config-modal-section">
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
  `;
}

function renderEmailSettings(email = {}, profile = {}) {
  const scanInterval = getScanIntervalParts(email.scanIntervalMinutes);
  return `
    <div class="settings-section profile-config-modal-section">
      <h4>閭鎵弿涓庡彂閫?/h4>
      <div class="profile-action-row">
        <button class="btn small" type="button" data-fill-email-provider="163">濉叆 163 閭榛樿閰嶇疆</button>
        <span>鎺堟潈鐮佷粛闇€鍦ㄩ偖绠卞悗鍙扮敓鎴愩€?/span>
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
        <input class="field" name="email.username" placeholder="閭璐﹀彿" value="${escapeHtml(email.username || profile.contactEmail || "")}" />
        <div class="field-with-action">
          <input class="field" type="password" name="email.smtpPassword" placeholder="閭鎺堟潈鐮?/ 搴旂敤涓撶敤瀵嗙爜" value="${escapeHtml(email.smtpPassword || "")}" />
          <a class="btn small" href="https://mail.163.com/" target="_blank" rel="noreferrer">鍘昏幏鍙?/a>
        </div>
        <input class="field" name="email.fromName" placeholder="鍙戜欢浜哄悕绉?" value="${escapeHtml(email.fromName || profile.companyName || profile.ownerName || "")}" />
      </div>
    </div>
  `;
}

function renderNotificationSettings(notifications = {}) {
  return renderNotificationCenter(notifications);
}

function renderDataSourceSettings(dataSources = []) {
  return renderDataSourceCenter(dataSources);
}

function renderDouyinMessagingSettings(config = {}) {
  return renderDouyinMessagingConfig(config);
}

function renderDocumentSettings(profile = {}) {
  const signature = profile.signature || {};
  const watermark = profile.watermark || {};
  const approvalPolicy = profile.approvalPolicy || {};
  return `
    <div class="settings-section profile-config-modal-section">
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
  `;
}

function profileSectionTitle(section) {
  return {
    overview: "闆嗘垚涓績",
    identity: "韬唤閰嶇疆",
    deployment: "鏈嶅姟鍣ㄩ厤缃?",
    email: "閭閰嶇疆",
    notifications: "鎶ュ憡鎺ㄩ€侀厤缃?",
    datasources: "鏁版嵁婧愰厤缃?",
    douyin_messages: "鎶栭煶绉佷俊鍥炲鍔╂墜",
    documents: "绛惧悕 / 姘村嵃 / 瀹℃壒閰嶇疆",
  }[section] || "闆嗘垚涓績";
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
      title: "韬唤閰嶇疆",
      desc: profile.companyName || profile.ownerName || "閰嶇疆鑰佹澘銆佸叕鍙稿拰榛樿鑱旂郴閭",
      ready: Boolean(profile.ownerName || profile.companyName || profile.contactEmail),
    },
    {
      id: "deployment",
      title: "鏈嶅姟鍣ㄩ厤缃?",
      desc: deployment.host && deployment.domain ? `${deployment.domain}` : "杩炴帴鍏綉鍙戝竷璐﹀彿",
      ready: Boolean(deployment.host && deployment.username && deployment.remotePath && deployment.domain),
    },
    {
      id: "email",
      title: "閭閰嶇疆",
      desc: email.username || "杩炴帴閭鏀跺彂銆佹壂鎻忛鐜囧拰鎺堟潈鐮?",
      ready: Boolean(email.enabled && email.smtpHost && email.username && email.smtpPassword),
    },
    {
      id: "datasources",
      title: "鎶栭煶 / 鏁版嵁婧愰厤缃?",
      desc: hasDouyin ? "Douyin connected" : hasTable || hasWebhook ? "Business data source connected" : "Connect Douyin, order tables, or business events",
      ready: Boolean(hasDouyin || hasTable || hasWebhook),
    },
    {
      id: "notifications",
      title: "浼佷笟寰俊 / 椋炰功 / 閽夐拤",
      desc: notifications.webhookUrl ? `${notifications.provider || "webhook"} configured` : "Configure a report notification bot",
      ready: Boolean(notifications.enabled && notifications.webhookUrl),
    },
    {
      id: "documents",
      title: "绛惧悕 / 姘村嵃 / 瀹℃壒",
      desc: watermark.text || signature.signerName || "閰嶇疆榛樿姘村嵃銆佺數瀛愮鍚嶅拰瀹℃壒绛栫暐",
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
          <h4>鎶ュ憡鎺ㄩ€佹笭閬?/h4>
          <p>Watch Mission 鐢熸垚涓€灞忔竻鍗曞悗锛孋raft Agent 鍙互鑷姩鎺ㄩ€佸埌浼佷笟寰俊銆侀涔︺€侀拤閽夋垨浠绘剰 Webhook銆?/p>
        </div>
        <span class="badge ${notifications.enabled && notifications.webhookUrl ? "ok" : "warn"}">${notifications.enabled && notifications.webhookUrl ? "ready" : "needs_config"}</span>
      </div>
      <label class="check-row"><input type="checkbox" name="notifications.enabled" ${checkedIf(notifications.enabled)} /> 鍚敤鎶ュ憡鎺ㄩ€?/label>
      <label class="check-row"><input type="checkbox" name="notifications.sendWatchReports" ${checkedIf(notifications.sendWatchReports !== false)} /> Watch Report 瀹屾垚鍚庤嚜鍔ㄦ帹閫?/label>
      <div class="form-grid">
        <select class="field" name="notifications.provider">
          <option value="generic" ${selectIf(provider, "generic")}>閫氱敤 Webhook</option>
          <option value="wecom" ${selectIf(provider, "wecom")}>浼佷笟寰俊鏈哄櫒浜?/option>
          <option value="feishu" ${selectIf(provider, "feishu")}>椋炰功鏈哄櫒浜?/option>
          <option value="dingtalk" ${selectIf(provider, "dingtalk")}>閽夐拤鏈哄櫒浜?/option>
        </select>
        <input class="field wide" name="notifications.webhookUrl" placeholder="鏈哄櫒浜?Webhook 鍦板潃" value="${escapeHtml(notifications.webhookUrl || "")}" />
        <input class="field" name="notifications.defaultRecipient" placeholder="榛樿鎺ユ敹浜?缇ゅ悕澶囨敞" value="${escapeHtml(notifications.defaultRecipient || "")}" />
        <div class="field-with-action">
          <input class="field" type="password" name="notifications.secret" placeholder="绛惧悕瀵嗛挜锛堥涔?閽夐拤鍙€夛級" value="${escapeHtml(notifications.secret || "")}" />
          <button class="btn small" type="button" data-test-notification ${busy ? "disabled" : ""}>娴嬭瘯鎺ㄩ€?/button>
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
          <h4>鎶栭煶绉佷俊鍥炲鍔╂墜</h4>
          <p>涓汉鍙峰厛璧板崐鑷姩锛氱矘璐村鎴风淇★紝Craft Agent 鐢熸垚鍥炲寤鸿锛涗綘纭鍚庡啀鍥炲埌鎶栭煶鍙戦€併€?/p>
        </div>
        <span class="badge ${enabled ? "ok" : "warn"}">${enabled ? "semi-auto ready" : "disabled"}</span>
      </div>
      <div class="integration-plain-note">
        褰撳墠涓嶄細鑷姩璇诲彇鎴栧彂閫佷釜浜哄彿绉佷俊銆傜瓑瀹㈡埛鏈変紒涓氬彿 / 寮€鏀惧钩鍙版潈闄愬悗锛屽啀鍗囩骇涓虹湡姝ｈ嚜鍔ㄦ敹鍙戙€?
      </div>
      <label class="check-row"><input type="checkbox" name="douyinMessaging.enabled" ${checkedIf(enabled)} /> 鍚敤绉佷俊鍥炲寤鸿</label>
      <label class="check-row"><input type="checkbox" name="douyinMessaging.requireHumanConfirm" ${checkedIf(requireHumanConfirm)} /> 鍙戦€佸墠蹇呴』浜哄伐纭</label>
      <input type="hidden" name="douyinMessaging.mode" value="personal_semi_auto" />
      <input type="hidden" name="douyinMessaging.autoSend" value="false" />
      <div class="douyin-suggestion-box">
        <textarea class="field" data-douyin-message-input placeholder="绮樿创涓€鏉″鎴风淇★紝渚嬪锛氳繖涓绋嬪灏戦挶锛?"></textarea>
        <div class="profile-action-row">
          <button class="btn primary" type="button" data-douyin-message-suggest ${busy ? "disabled" : ""}>鐢熸垚鍥炲寤鸿</button>
          <span>浣庣疆淇″害浼氭彁绀鸿浆浜哄伐锛屼笉浼氬啋鍏呭凡鍙戦€併€?/span>
        </div>
      </div>
      ${draft ? `
        <article class="douyin-reply-card">
          <div class="subcard-head">
            <h3>鍥炲寤鸿</h3>
            ${renderEnterpriseStatus(draft.route === "handoff" ? "waiting" : "ready", draft.route === "handoff" ? "寤鸿浜哄伐纭" : "鍙鍒跺彂閫?")}
          </div>
          <p>${escapeHtml(draft.reply || "")}</p>
          <div class="inline-tags">
            <span>缃俊搴?"${escapeHtml(Math.round((draft.confidence || 0) * 100))}%</span>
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
      <strong>${source ? "鍙洿鎺ョ洃鎺?" : "鎺ュ叆鍚庡彲鐩戞帶"}</strong>
      ${(card.monitorable || []).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
    </div>
  `;
}

function renderDataSourceCenter(dataSources = []) {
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
  const deploymentReady = deployment.host && deployment.username && deployment.remotePath && deployment.domain;
  const emailReady = email.enabled && email.smtpHost && email.username && email.smtpPassword;
  const notificationReady = notifications.enabled && notifications.webhookUrl;
  const scanIntervalText = formatScanInterval(email.scanIntervalMinutes);
  return `
    <div class="capability-list">
      <div class="capability-card ${deploymentReady ? "ready" : "blocked"}">
        <strong>Public deployment</strong>
        <p>${deploymentReady ? `Can generate public links under ${deployment.domain}.` : "Missing deployment account, publish path, or access domain."}</p>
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
      activeTab = normalizeAppTab(button.dataset.tabJump);
      render();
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
  document.querySelector("[data-account-logout]")?.addEventListener("click", async () => {
    accountMenuOpen = false;
    try {
      const result = await api("/api/account/logout", { method: "POST", body: JSON.stringify({}) });
      mergeControlPlanePayload(result);
    } catch (error) {
      authModal = {
        step: "email",
        email: state.profile?.email?.username || "",
        notice: error.message || "閫€鍑虹櫥褰曞け璐ャ€?",
      };
    }
    render();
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
          notice: `You are currently using ${plan.name}.`,
        };
        render();
        return;
      }
      if (planId === "enterprise") {
        pricingModal = {
          selectedPlan: planId,
          notice: "Enterprise requires dedicated deployment and commercial confirmation. Contact sales to activate it.",
        };
        render();
        return;
      }
      pricingModal = {
        selectedPlan: planId,
        selectedProvider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
        notice: `Creating ${plan.name} payment order...`,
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
        const orderId = result.checkout?.id || "";
        pricingModal = {
          selectedPlan: planId,
          selectedProvider: pricingModal?.selectedProvider || state.billingGateway?.mainlandPayments?.preferred || "alipay",
          orderId,
          notice: checkoutUrl ? "Payment order created. Opening the payment page; the plan will refresh automatically after payment succeeds." : "Payment order created. Continue payment in the gateway.",
        };
        startPricingOrderPolling(orderId, plan.name);
        if (checkoutUrl) window.open(checkoutUrl, "_blank", "noopener");
      } catch (error) {
        const missing = error.details?.missing?.length ? ` Missing: ${error.details.missing.join(", ")}` : "";
        pricingModal = {
          selectedPlan: currentPlanId,
          notice: `${error.message || "Payment order creation failed."}${missing}`,
        };
      }
      render();
      return;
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
          notice: error.message || "璐﹀彿鎺у埗闈㈡搷浣滃け璐ャ€?",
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
      const shouldMoveStage = ceoOpsDrawers.length === 0;
      const previousRects = shouldMoveStage ? captureCeoMotionRects() : null;
      if (ceoOpsMotionTimer) {
        window.clearTimeout(ceoOpsMotionTimer);
        ceoOpsMotionTimer = null;
      }
      ceoOpsMotion = shouldMoveStage ? "opening" : "";
      ceoOpsMotionStartedAt = shouldMoveStage ? Date.now() : 0;
      ceoOpsEnteringDrawer = next;
      ceoOpsDrawers = [...ceoOpsDrawers, next];
      ceoOpsDrawer = ceoOpsDrawers.at(-1) || "";
      missionHistoryDrawerOpen = false;
      persistCeoOpsState();
      localStorage.setItem("missionHistoryDrawerOpen", "false");
      render();
      if (shouldMoveStage) {
        playCeoStageFlip(previousRects, { duration: 760 });
      }
      settleCeoOpsMotion(shouldMoveStage ? 820 : 620);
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
      selectedMissionId = button.dataset.historyMission;
      ceoDraftIsNew = false;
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
      profileConfigModal = { section: section === "overview" ? "identity" : section };
      accountMenuOpen = false;
      render();
    });
  });
  document.querySelectorAll("[data-config-skill]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const skillId = button.dataset.configSkill;
      if (!skillId) return;
      skillConfigModal = { skillId, statusText: "濉啓閰嶇疆鍚庝繚瀛橈紝绯荤粺浼氳嚜鍔ㄦ鏌ヨ繛鎺ャ€?", statusTone: "warn" };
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
  document.querySelectorAll("[data-approve-send]").forEach((button) => {
    button.addEventListener("click", async () => {
      const missionId = button.dataset.approveSend;
      if (!missionId || busy) return;
      if (!confirm("纭浣跨敤闆嗘垚涓績閭鍙戦€佽繖浠戒氦浠樻枃浠讹紵")) return;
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
        authModal = { ...(authModal || {}), step: "email", notice: "璇峰厛濉啓閭鍦板潃銆?" };
        render();
        return;
      }
      authModal = { ...(authModal || {}), step: "email", email, busy: true, notice: "姝ｅ湪鍙戦€侀獙璇佺爜..." };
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
          notice: "楠岃瘉鐮佸凡鍙戦€侊紝璇锋鏌ラ偖绠便€?",
        };
      } catch (error) {
        const missing = error.details?.missing?.length ? ` 缂哄皯锛?{error.details.missing.join(", ")}` : "";
        authModal = { step: "email", email, notice: `${error.message || "楠岃瘉鐮佸彂閫佸け璐ャ€?"}${missing}` };
      }
      render();
    });
  });
  document.querySelectorAll("[data-auth-verify-code]").forEach((button) => {
    button.addEventListener("click", async () => {
      const code = document.getElementById("authCode")?.value?.trim() || "";
      if (!code) {
        authModal = { ...(authModal || {}), notice: "璇疯緭鍏ラ獙璇佺爜銆?" };
        render();
        return;
      }
      authModal = { ...(authModal || {}), busy: true, notice: "姝ｅ湪楠岃瘉鐧诲綍..." };
      render();
      try {
        const result = await api("/api/auth/verify-code", {
          method: "POST",
          body: JSON.stringify({ challengeId: authModal?.challengeId || "", code }),
        });
        mergeControlPlanePayload(result);
        try {
          await bindCurrentAccountDevice();
          authModal = null;
        } catch (bindError) {
          authModal = null;
          pricingModal = {
            selectedPlan: getCurrentPlanId(),
            selectedProvider: state?.billingGateway?.mainlandPayments?.preferred || "alipay",
            notice: bindError.message || "鐧诲綍鎴愬姛锛屼絾褰撳墠璁惧缁戝畾澶辫触锛岃绋嶅悗鍦ㄨ处鍙疯彍鍗曢噷閲嶆柊缁戝畾銆?",
          };
        }
      } catch (error) {
        authModal = { ...(authModal || {}), busy: false, notice: error.message || "楠岃瘉鐮侀獙璇佸け璐ャ€?" };
      }
      render();
    });
  });
  document.querySelector(".modal-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    readmeModal = null;
    manifestModal = null;
    videoModal = null;
    skillConfigModal = null;
    profileConfigModal = null;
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
      authModal = null;
      render();
    });
  });
  document.querySelectorAll(".readme-modal [data-close-skill-config]").forEach((button) => {
    button.addEventListener("click", () => {
      skillConfigModal = null;
      render();
    });
  });
  document.querySelectorAll(".readme-modal [data-close-profile-config]").forEach((button) => {
    button.addEventListener("click", () => {
      profileConfigModal = null;
      render();
    });
  });
  document.querySelectorAll(".readme-modal [data-close-cs-channel-config]").forEach((button) => {
    button.addEventListener("click", () => {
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
  document.querySelector("[data-cs-channel-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveCustomerServiceChannelConfig(event.currentTarget);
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
  document.querySelector(".readme-modal [data-close-manifest]")?.addEventListener("click", () => {
    manifestModal = null;
    render();
  });
  document.querySelector(".readme-modal [data-close-guide]")?.addEventListener("click", () => {
    guideModal = false;
    render();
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
  handle.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    const rect = pet.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    const move = (moveEvent) => {
      const nextLeft = Math.max(8, Math.min(window.innerWidth - rect.width - 8, moveEvent.clientX - offsetX));
      const nextTop = Math.max(76, Math.min(window.innerHeight - rect.height - 8, moveEvent.clientY - offsetY));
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
  const has = (name) => Boolean(form.querySelector(`[name="${name}"]`));
  const value = (name, fallback = "") => (has(name) ? readFormValue(form, name) : fallback);
  const checked = (name, fallback = false) => (has(name) ? readFormChecked(form, name) : Boolean(fallback));
  return {
    ...existing,
    ownerName: value("ownerName", existing.ownerName || ""),
    companyName: value("companyName", existing.companyName || ""),
    contactEmail: value("contactEmail", existing.contactEmail || ""),
    deployment: {
      ...deployment,
      enabled: checked("deployment.enabled", deployment.enabled),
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
    },
  };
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
    ariaLabel: "Markdown 鏂囨。",
    title: document.documentTitle || mission?.title || "Markdown 鏂囨。",
    path,
    loadingText: "姝ｅ湪璇诲彇 Markdown...",
    loading: true,
    content: "",
    error: "",
  };
  render();
  try {
    if (!path) throw new Error("娌℃湁鎵惧埌 Markdown 鏂囦欢璺緞");
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`Markdown 璇诲彇澶辫触 ${response.status}`);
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
      error: error.message || "Markdown 璇诲彇澶辫触",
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

async function submitMissionForm(formElement) {
  if (!formElement || busy) return;
  const form = new FormData(formElement);
  const prompt = String(form.get("prompt") || "").trim();
  if (!prompt) return;
  if (!(await ensureMissionDispatchAllowed())) return;
  const submittedAttachments = pendingAttachments
    .filter((item) => item.id)
    .map((item) => ({
      id: item.id,
      name: item.name,
      type: item.type,
      size: item.size,
    }));
  busy = true;
  pendingCeoCommand = {
    prompt,
    attachments: submittedAttachments,
    startedAt: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
  };
  render();
  try {
    const contextMission = ceoDraftIsNew ? null : getCeoContextMission();
    const payload = await api("/api/ceo/command", {
      method: "POST",
      body: JSON.stringify({
        prompt,
        currentMissionId: contextMission?.id || "",
        autoRun: false,
        attachments: submittedAttachments,
      }),
    });
    pendingCeoCommand = null;
    ceoDraftIsNew = false;
    ceoPlanPreviewMission = null;
    ceoBlueprintPreview = blueprintFromMissionPlanPayload(payload, prompt);
    ceoBlueprintCollapsed = true;
    localStorage.setItem("ceoBlueprintCollapsed", String(ceoBlueprintCollapsed));
    updateFromPayload(payload);
    const directReply = payload.ceoReply || payload.missionPlan?.ceoReply || "";
    if (directReply) setCeoAssistantMessage(directReply);
    if (payload.commandMode === "direct_reply" && payload.missionPlan) {
      ceoPlanPreviewMission = createCeoPlanPreviewMission(payload.missionPlan, prompt, {
        message: directReply,
      });
      formElement.reset();
      pendingAttachments = [];
      busy = false;
      render();
      return;
    }
    if (payload.blocked && payload.missionPlan) {
      const blockedAssistantMessage = getMissionVerifierCeoMessage({ missionPlan: payload.missionPlan }) || payload.ceoReply;
      if (blockedAssistantMessage) setCeoAssistantMessage(blockedAssistantMessage);
      ceoPlanPreviewMission = createCeoPlanPreviewMission(payload.missionPlan, prompt, {
        code: payload.error?.code || "MISSION_PLAN_BLOCKED",
        message: payload.ceoReply || payload.error?.message || "CEO 璁″垝闇€瑕佽ˉ鍏呴厤缃悗鎵嶈兘鎵ц銆?",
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
    busy = false;
    render();
    const responseMission = payload.mission || { missionPlan: payload.missionPlan };
    const plan = getMissionPlan(responseMission) || payload.missionPlan || null;
    const planStages = stageKeysFromMissionPlan(plan);
    const stages = planStages;
    if (payload.mission?.id && stages.length) {
      await runMissionSequentially(payload.mission.id, stages);
    }
    formElement.reset();
    pendingAttachments = [];
  } catch (error) {
    setMissionExecution(null);
    pendingCeoCommand = null;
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
    if (!error.missionPlan) alert(error.message);
  } finally {
    busy = false;
    render();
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
    const prompt = String(new FormData(form).get("prompt") || "").trim();
    if (!prompt) return alert("鍏堣緭鍏ヨ浜ょ粰 CEO 鍒ゆ柇鐨勯渶姹傘€?");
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
  missionPromptInput?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    const form = event.currentTarget.closest("form");
    if (form && !busy && !uploadingAttachments.some((file) => file.status === "uploading")) {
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
    ceoBlueprintPreview = null;
    ceoBlueprintError = "";
    ceoPlanPreviewMission = null;
    input.focus();
  });

  document.querySelectorAll("[data-mission]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedMissionId = button.dataset.mission;
      ceoDraftIsNew = false;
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

  document.querySelector("[data-new-ceo-conversation]")?.addEventListener("click", () => {
    selectedMissionId = null;
    ceoDraftIsNew = true;
    ceoBlueprintPreview = null;
    ceoBlueprintError = "";
    ceoPlanPreviewMission = null;
    setMissionExecution(null);
    render();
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
  document.querySelector(".integration-workbench-page")?.addEventListener("selectstart", (event) => {
    if (event.target?.closest?.("[data-plugin-id]")) event.preventDefault();
  });
  document.querySelectorAll("[data-plugin-id]").forEach((node) => {
    node.addEventListener("selectstart", (event) => event.preventDefault());
    node.addEventListener("dragstart", (event) => event.preventDefault());
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target?.closest?.("button,a,input,textarea,select")) return;
      const pluginId = node.dataset.pluginId || "";
      if (!pluginId) return;
      event.preventDefault();
      const origin = node.getBoundingClientRect();
      const offsetX = event.clientX - origin.left;
      const offsetY = event.clientY - origin.top;
      const ghost = node.cloneNode(true);
      ghost.classList.add(ghostClass);
      ghost.style.width = `${origin.width}px`;
      ghost.style.position = "fixed";
      ghost.style.left = `${origin.left}px`;
      ghost.style.top = `${origin.top}px`;
      ghost.style.pointerEvents = "none";
      ghost.style.zIndex = "9999";
      document.body.appendChild(ghost);

      let activeSlot = null;
      let activeDock = null;
      node.classList.add("is-dragging");
      document.body.classList.add("integration-drag-active");

      const clearActive = () => {
        activeSlot?.classList.remove(activeClass);
        activeSlot = null;
        activeDock?.classList.remove(dockActiveClass);
        activeDock = null;
      };
      const moveGhost = (clientX, clientY) => {
        ghost.style.transform = `translate3d(${clientX - origin.left - offsetX}px, ${clientY - origin.top - offsetY}px, 0) rotate(-1deg) scale(1.035)`;
        ghost.style.opacity = "0.96";
        ghost.style.boxShadow = "0 34px 80px rgba(37, 99, 235, 0.22), 0 0 0 1px rgba(37, 99, 235, 0.24)";
      };
      const findSlot = (clientX, clientY) => {
        ghost.style.display = "none";
        const slot = document.elementFromPoint(clientX, clientY)?.closest?.("[data-socket-id]");
        ghost.style.display = "";
        return slot || null;
      };
      const findDock = (clientX, clientY) => {
        ghost.style.display = "none";
        const dock = document.elementFromPoint(clientX, clientY)?.closest?.("[data-plugin-dock]");
        ghost.style.display = "";
        return dock || null;
      };
      const onPointerMove = (moveEvent) => {
        window.getSelection?.().removeAllRanges?.();
        moveGhost(moveEvent.clientX, moveEvent.clientY);
        const nextSlot = findSlot(moveEvent.clientX, moveEvent.clientY);
        const nextDock = nextSlot ? null : findDock(moveEvent.clientX, moveEvent.clientY);
        if (nextSlot !== activeSlot) {
          activeSlot?.classList.remove(activeClass);
          activeSlot = nextSlot;
          activeSlot?.classList.add(activeClass);
        }
        if (nextDock !== activeDock) {
          activeDock?.classList.remove(dockActiveClass);
          activeDock = nextDock;
          activeDock?.classList.add(dockActiveClass);
        }
      };
      const onPointerUp = (upEvent) => {
        const targetSlot = findSlot(upEvent.clientX, upEvent.clientY);
        const targetDock = targetSlot ? null : findDock(upEvent.clientX, upEvent.clientY);
        clearActive();
        node.classList.remove("is-dragging");
        document.body.classList.remove("integration-drag-active");
        ghost.remove();
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
        if (targetSlot?.dataset.socketId) {
          placeIntegrationPluginIntoSocket(pluginId, targetSlot.dataset.socketId);
        } else if (targetDock) {
          removeIntegrationPluginFromSocket(pluginId);
        }
      };

      moveGhost(event.clientX, event.clientY);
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

function bindProfileEvents() {
  if (activeTab === "integrations") bindIntegrationWorkbenchEvents();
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
          alert(ownerSkillActionMessage(skillId, "褰撳墠鑳藉姏杩樼己灏戦厤缃垨鎺堟潈銆?"));
        }
      } catch (error) {
        alert(error.message);
      } finally {
        busy = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-config-skill]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const skillId = button.dataset.configSkill;
      skillConfigModal = { skillId, statusText: "濉啓閰嶇疆鍚庝繚瀛橈紝绯荤粺浼氳嚜鍔ㄦ鏌ヨ繛鎺ャ€?", statusTone: "warn" };
      render();
      return;
      const credential = null;
      if (credential === null) return;
      const value = String(credential || "").trim();
      if (!value) return;
      const patch = {
        enabled: true,
        mode: "real",
      };
      if (/^https?:\/\//i.test(value)) patch.endpoint = value;
      else patch.apiKey = value;
      busy = true;
      render();
      try {
        const payload = await api(`/api/skills/${skillId}/config`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        updateFromPayload(payload);
        activeTab = "integrations";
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
    const payload = buildProfilePayload(event.currentTarget);
    busy = true;
    render();
    try {
      updateFromPayload(
        await api("/api/profile", {
          method: "PUT",
          body: JSON.stringify(payload),
        }),
      );
      if (savingProfileModal) {
        profileConfigModal = null;
      } else {
        activeTab = "integrations";
      }
      render();
    } catch (error) {
      alert(error.message);
    } finally {
      busy = false;
      render();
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
}

document.addEventListener("submit", (event) => {
  if (event.target?.id !== "missionForm") return;
  event.preventDefault();
  void submitMissionForm(event.target);
});

document.addEventListener("click", (event) => {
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

loadState().catch((error) => {
  app.innerHTML = `<div class="boot-screen"><p>${escapeHtml(error.message)}</p></div>`;
});
