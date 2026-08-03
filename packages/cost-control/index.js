const MODEL_UNIT_COST_CNY_PER_MTOK = {
  deepseek: 8,
  gemini: 10,
  openai: 35,
};

const TASK_COST_RULES = {
  basic: { baseCny: 0.01 },
  document_processing: { baseCny: 0.05, perPageCny: 0.002 },
  app_generation: { baseCny: 0.8 },
  video_generation: { baseCny: 0.5, perSecondCny: 0.05 },
  watch_run: { baseCny: 0.02 },
  web_monitoring: { baseCny: 0.03 },
};

function nowIso() {
  return new Date().toISOString();
}

function safeString(value = "", fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function roundMoney(value = 0) {
  return Number(Number(value || 0).toFixed(4));
}

function estimateModelCostCny(provider = "", tokens = 0, options = {}) {
  const rates = options.modelUnitCostCnyPerMTok || {};
  const key = safeString(provider, "deepseek").toLowerCase();
  const unitCostCnyPerMTok = Number(rates[key] || MODEL_UNIT_COST_CNY_PER_MTOK[key] || 12);
  return {
    unitCostCnyPerMTok,
    estimatedCostCny: roundMoney((Number(tokens || 0) / 1000000) * unitCostCnyPerMTok),
  };
}

function normalizeList(values = []) {
  return [...new Set((Array.isArray(values) ? values : [values])
    .map((item) => String(item || "").trim().toLowerCase())
    .filter(Boolean))];
}

function firstDeliverable(input = {}) {
  return Array.isArray(input.deliverables) ? input.deliverables[0] || {} : {};
}

function numberFromCandidates(candidates = [], fallback = 0) {
  for (const value of candidates) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const match = String(value || "").match(/(\d{1,5})\s*(秒|s\b|sec|secs|second|seconds|页|page|pages)/i);
    if (match) return Number(match[1]);
  }
  return fallback;
}

function inferTaskType(input = {}) {
  const skillIds = normalizeList(input.skillId || input.skillIds || input.requiredCapabilities || []);
  const features = normalizeList(input.features || []);
  const deliverable = firstDeliverable(input);
  const typeText = [
    input.taskType,
    input.missionType,
    input.label,
    deliverable.type,
    deliverable.outputFormat,
    deliverable.sourceType,
    ...skillIds,
    ...features,
  ].join(" ").toLowerCase();
  if (/remotion|video|mp4/.test(typeText)) return "video_generation";
  if (/app|miniapp|webapp|cloudflare|deploy/.test(typeText)) return "app_generation";
  if (/document|pdf|docx|xlsx|pptx|office|azure_document/.test(typeText)) return "document_processing";
  if (/watch|monitor|recurring/.test(typeText)) return "watch_run";
  if (/firecrawl|web/.test(typeText)) return "web_monitoring";
  return "basic";
}

function inferTaskUnits(input = {}, taskType = "") {
  const deliverable = firstDeliverable(input);
  const videoSeconds = numberFromCandidates([
    input.videoSeconds,
    input.durationSeconds,
    input.requestedDurationSeconds,
    input.video?.durationSeconds,
    input.video?.requestedDurationSeconds,
    input.videoBrief?.durationSeconds,
    deliverable.durationSeconds,
    deliverable.videoDurationSeconds,
    deliverable.ownerVisibleResult,
    input.prompt,
  ], taskType === "video_generation" ? 30 : 0);
  const documentPages = numberFromCandidates([
    input.documentPages,
    input.pageCount,
    input.pages,
    input.document?.pageCount,
    deliverable.pageCount,
  ], 0);
  const appBuilds = taskType === "app_generation" ? Number(input.appBuilds || 1) : Number(input.appBuilds || 0);
  return {
    videoSeconds: Math.max(0, videoSeconds),
    documentPages: Math.max(0, documentPages),
    appBuilds: Math.max(0, appBuilds),
  };
}

function estimateTaskCost(input = {}, options = {}) {
  const taskType = inferTaskType(input);
  const units = inferTaskUnits(input, taskType);
  const modelTokens = Math.max(0, Number(
    input.modelTokens
      || input.estimatedTokens
      || input.tokens
      || input.actualTokens
      || input.estimatedTotalTokens
      || 0,
  ));
  const modelCost = estimateModelCostCny(input.provider || input.modelProvider || "deepseek", modelTokens, options);
  const rule = TASK_COST_RULES[taskType] || TASK_COST_RULES.basic;
  const taskCostCny = roundMoney(
    Number(rule.baseCny || 0)
      + Number(rule.perSecondCny || 0) * units.videoSeconds
      + Number(rule.perPageCny || 0) * units.documentPages
      + Number(rule.perAppBuildCny || 0) * units.appBuilds,
  );
  const estimatedCostCny = roundMoney(modelCost.estimatedCostCny + taskCostCny);
  const tokenThreshold = Math.max(1, Number(options.highCostTokenThreshold || process.env.COST_CONTROL_HIGH_COST_TOKEN_THRESHOLD || 80000));
  const costThreshold = Math.max(0.01, Number(options.highCostCnyThreshold || process.env.COST_CONTROL_HIGH_COST_CNY_THRESHOLD || 5));
  const videoSecondsThreshold = Math.max(1, Number(options.highCostVideoSecondsThreshold || process.env.COST_CONTROL_HIGH_COST_VIDEO_SECONDS || 60));
  const documentPagesThreshold = Math.max(1, Number(options.highCostDocumentPagesThreshold || process.env.COST_CONTROL_HIGH_COST_DOCUMENT_PAGES || 300));
  const reasons = [];
  if (modelTokens >= tokenThreshold) reasons.push("TOKEN_COST_THRESHOLD");
  if (estimatedCostCny >= costThreshold) reasons.push("TASK_COST_THRESHOLD");
  if (units.videoSeconds >= videoSecondsThreshold) reasons.push("VIDEO_DURATION_THRESHOLD");
  if (units.documentPages >= documentPagesThreshold) reasons.push("DOCUMENT_SIZE_THRESHOLD");
  return {
    taskType,
    label: input.label || input.missionTitle || input.title || input.skillId || taskType,
    provider: input.provider || input.modelProvider || "deepseek",
    modelTokens,
    modelCostCny: modelCost.estimatedCostCny,
    unitCostCnyPerMTok: modelCost.unitCostCnyPerMTok,
    taskCostCny,
    estimatedCostCny,
    units,
    highCost: {
      required: reasons.length > 0,
      confirmed: Boolean(input.confirmHighCost || input.costConfirmed),
      reasons,
      tokenThreshold,
      costCnyThreshold: costThreshold,
      videoSecondsThreshold,
      documentPagesThreshold,
    },
  };
}

function ensureCostControl(data = {}) {
  data.costControl = data.costControl || {};
  data.costControl.records = Array.isArray(data.costControl.records) ? data.costControl.records : [];
  data.costControl.confirmations = Array.isArray(data.costControl.confirmations) ? data.costControl.confirmations : [];
  return data.costControl;
}

function missionCostBudgetCny(data = {}, input = {}) {
  const missionId = safeString(input.missionId, "");
  const mission = missionId
    ? (Array.isArray(data.missions) ? data.missions : []).find((item) => safeString(item.id, "") === missionId)
    : null;
  const candidates = [
    input.missionBudgetCny,
    input.maxMissionCostCny,
    input.missionBudget?.maxCostCny,
    input.missionPlan?.budget?.maxCostCny,
    mission?.missionPlan?.budget?.maxCostCny,
    mission?.ceoDispatch?.missionPlan?.budget?.maxCostCny,
  ]
    .map(Number)
    .filter((value) => Number.isFinite(value) && value > 0);
  return candidates.length ? roundMoney(Math.min(...candidates)) : 0;
}

function missionRecordedCostCny(data = {}, missionId = "") {
  const normalizedMissionId = safeString(missionId, "");
  if (!normalizedMissionId) return 0;
  const taskCost = (Array.isArray(data.costControl?.records) ? data.costControl.records : [])
    .filter((record) => safeString(record.missionId, "") === normalizedMissionId)
    .reduce((sum, record) => sum + Math.max(0, Number(record.actualCostCny || 0)), 0);
  const modelCost = (Array.isArray(data.modelGateway?.calls) ? data.modelGateway.calls : [])
    .filter((call) => safeString(call.missionId, "") === normalizedMissionId)
    .reduce((sum, call) => sum + Math.max(0, Number(call.estimatedCostCny || 0)), 0);
  return roundMoney(taskCost + modelCost);
}

function preflightMissionCostBudget(data = {}, input = {}) {
  const missionId = safeString(input.missionId, "");
  const maxCostCny = missionCostBudgetCny(data, input);
  const spentCostCny = missionRecordedCostCny(data, missionId);
  const incrementalCostCny = roundMoney(Math.max(0, Number(input.incrementalCostCny || input.estimatedCostCny || 0)));
  const projectedCostCny = roundMoney(spentCostCny + incrementalCostCny);
  const state = {
    missionId,
    enforced: Boolean(missionId && maxCostCny > 0),
    maxCostCny,
    spentCostCny,
    incrementalCostCny,
    projectedCostCny,
    remainingCostCny: maxCostCny > 0 ? roundMoney(Math.max(0, maxCostCny - spentCostCny)) : null,
    passed: !(missionId && maxCostCny > 0 && projectedCostCny > maxCostCny),
  };
  if (!state.passed) {
    const error = new Error("Mission cost budget would be exceeded");
    error.statusCode = 402;
    error.code = "MISSION_COST_BUDGET_EXCEEDED";
    error.details = { missionBudget: state };
    throw error;
  }
  return state;
}

function preflightTaskCost(data = {}, input = {}, options = {}) {
  const estimate = estimateTaskCost(input, options);
  const missionBudget = preflightMissionCostBudget(data, {
    ...input,
    incrementalCostCny: estimate.estimatedCostCny,
  });
  if (estimate.highCost.required && !estimate.highCost.confirmed) {
    const error = new Error("High cost task requires confirmation");
    error.statusCode = 409;
    error.code = "COST_CONTROL_HIGH_COST_CONFIRMATION_REQUIRED";
    error.details = { estimate };
    throw error;
  }
  return { estimate, missionBudget };
}

function recordTaskCost(data = {}, input = {}, options = {}) {
  const store = ensureCostControl(data);
  const estimate = estimateTaskCost(input, options);
  const status = safeString(input.status, "recorded");
  const explicitActualCost = Number(input.actualCostCny);
  const chargeable = ["completed", "recorded", "succeeded", "success"].includes(status.toLowerCase());
  const actualCostCny = roundMoney(
    Number.isFinite(explicitActualCost) && explicitActualCost >= 0
      ? explicitActualCost
      : chargeable ? estimate.estimatedCostCny : 0,
  );
  const record = {
    id: `cost_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    accountId: safeString(input.accountId || data.accountControl?.account?.accountId, ""),
    missionId: safeString(input.missionId, ""),
    skillId: safeString(input.skillId, ""),
    taskType: estimate.taskType,
    label: safeString(input.label || input.missionTitle || input.title || estimate.label, estimate.taskType),
    provider: estimate.provider,
    modelTokens: Number(input.actualTokens || input.tokens || estimate.modelTokens || 0),
    estimatedCostCny: estimate.estimatedCostCny,
    actualCostCny,
    modelCostCny: estimate.modelCostCny,
    taskCostCny: estimate.taskCostCny,
    units: estimate.units,
    highCost: estimate.highCost,
    status,
    createdAt: nowIso(),
  };
  store.records.unshift(record);
  store.records = store.records.slice(0, 1000);
  if (estimate.highCost.confirmed) {
    store.confirmations.unshift({
      id: `confirm_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
      recordId: record.id,
      accountId: record.accountId,
      missionId: record.missionId,
      estimatedCostCny: estimate.estimatedCostCny,
      reasons: estimate.highCost.reasons,
      createdAt: nowIso(),
    });
    store.confirmations = store.confirmations.slice(0, 500);
  }
  return record;
}

function paidRevenueCny(data = {}) {
  return (data.billing?.orders || [])
    .filter((order) => order.status === "paid")
    .reduce((sum, order) => sum + Number(order.amount || 0) / 100, 0);
}

function modelCallsCostCny(data = {}) {
  return (data.modelGateway?.calls || []).reduce((sum, call) => {
    if (Number.isFinite(Number(call.estimatedCostCny))) return sum + Number(call.estimatedCostCny);
    return sum + estimateModelCostCny(call.provider, call.tokens || 0).estimatedCostCny;
  }, 0);
}

function buildCostControlState(data = {}) {
  const records = Array.isArray(data.costControl?.records) ? data.costControl.records : [];
  const revenueCny = roundMoney(paidRevenueCny(data));
  const modelCostCny = roundMoney(modelCallsCostCny(data));
  const taskCostCny = roundMoney(records.reduce((sum, record) => sum + Number(record.actualCostCny || record.estimatedCostCny || 0), 0));
  const totalCostCny = roundMoney(modelCostCny + taskCostCny);
  const grossProfitCny = roundMoney(revenueCny - totalCostCny);
  return {
    generatedAt: nowIso(),
    revenueCny,
    modelCostCny,
    taskCostCny,
    totalCostCny,
    grossProfitCny,
    grossMarginPercent: revenueCny > 0 ? Math.round((grossProfitCny / revenueCny) * 100) : 0,
    highCostTaskCount: records.filter((record) => record.highCost?.required).length,
    confirmationCount: Array.isArray(data.costControl?.confirmations) ? data.costControl.confirmations.length : 0,
    records: records.slice(0, 200),
  };
}

module.exports = {
  MODEL_UNIT_COST_CNY_PER_MTOK,
  TASK_COST_RULES,
  buildCostControlState,
  estimateModelCostCny,
  estimateTaskCost,
  missionCostBudgetCny,
  missionRecordedCostCny,
  preflightMissionCostBudget,
  preflightTaskCost,
  recordTaskCost,
};
