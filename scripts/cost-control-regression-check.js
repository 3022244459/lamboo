const assert = require("node:assert/strict");

const {
  buildCostControlState,
  estimateModelCostCny,
  estimateTaskCost,
  missionRecordedCostCny,
  preflightMissionCostBudget,
  preflightTaskCost,
  recordTaskCost,
} = require("../packages/cost-control");
const { checkPlanEntitlements } = require("../packages/hybrid-runtime");

function assertRejectsCode(fn, code) {
  try {
    fn();
  } catch (error) {
    assert.equal(error.code, code);
    return error;
  }
  assert.fail(`Expected ${code}`);
}

function main() {
  const data = {
    accountControl: {
      account: { accountId: "acct_cost_owner" },
    },
    billing: {
      orders: [
        { id: "order_paid_1", status: "paid", amount: 7900 },
      ],
    },
    modelGateway: {
      calls: [
        { id: "model_call_1", provider: "deepseek", tokens: 2000, estimatedCostCny: 0.016 },
      ],
    },
  };

  const modelCost = estimateModelCostCny("deepseek", 1000000);
  assert.equal(modelCost.estimatedCostCny, 8);

  const normalVideo = estimateTaskCost({
    skillId: "remotion_video",
    durationSeconds: 30,
    estimatedTokens: 1000,
  });
  assert.equal(normalVideo.taskType, "video_generation");
  assert.equal(normalVideo.units.videoSeconds, 30);
  assert.equal(normalVideo.highCost.required, false);
  assert.ok(normalVideo.estimatedCostCny > 1);

  const highCostError = assertRejectsCode(() => preflightTaskCost(data, {
    skillId: "remotion_video",
    durationSeconds: 90,
    estimatedTokens: 1000,
  }), "COST_CONTROL_HIGH_COST_CONFIRMATION_REQUIRED");
  assert.equal(highCostError.details.estimate.highCost.reasons.includes("VIDEO_DURATION_THRESHOLD"), true);

  const confirmed = preflightTaskCost(data, {
    skillId: "remotion_video",
    durationSeconds: 90,
    estimatedTokens: 1000,
    confirmHighCost: true,
  });
  assert.equal(confirmed.estimate.highCost.confirmed, true);

  const record = recordTaskCost(data, {
    accountId: "acct_cost_owner",
    missionId: "mission_video_cost",
    skillId: "remotion_video",
    label: "40 秒产品宣传视频",
    durationSeconds: 90,
    estimatedTokens: 1000,
    confirmHighCost: true,
    status: "completed",
  });
  assert.equal(record.highCost.required, true);
  assert.equal(data.costControl.records.length, 1);
  assert.equal(data.costControl.confirmations.length, 1);

  const state = buildCostControlState(data);
  assert.equal(state.revenueCny, 79);
  assert.equal(state.modelCostCny, 0.016);
  assert.ok(state.taskCostCny > 4);
  assert.ok(state.grossProfitCny < 79);
  assert.equal(state.highCostTaskCount, 1);

  data.missions = [{
    id: "mission_hard_budget",
    missionPlan: { budget: { maxCostCny: 0.05 } },
  }];
  data.modelGateway.calls.push({
    id: "model_budget_call",
    missionId: "mission_hard_budget",
    provider: "deepseek",
    estimatedCostCny: 0.02,
  });
  recordTaskCost(data, {
    missionId: "mission_hard_budget",
    taskType: "basic",
    actualCostCny: 0.01,
    status: "completed",
  });
  assert.equal(missionRecordedCostCny(data, "mission_hard_budget"), 0.03);
  const remainingBudget = preflightMissionCostBudget(data, {
    missionId: "mission_hard_budget",
    incrementalCostCny: 0.02,
  });
  assert.equal(remainingBudget.projectedCostCny, 0.05);
  const hardBudgetError = assertRejectsCode(() => preflightTaskCost(data, {
    missionId: "mission_hard_budget",
    skillId: "cloudflare_runtime",
  }), "MISSION_COST_BUDGET_EXCEEDED");
  assert.equal(hardBudgetError.statusCode, 402);
  assert.equal(hardBudgetError.details.missionBudget.maxCostCny, 0.05);

  const blockedRecord = recordTaskCost(data, {
    missionId: "mission_hard_budget",
    skillId: "document_office",
    status: "blocked",
  });
  assert.equal(blockedRecord.actualCostCny, 0, "blocked tasks must not be charged as completed work");

  const proVideoLimit = checkPlanEntitlements("pro", {
    skillIds: ["remotion_video"],
    features: ["video_generation"],
    videoSeconds: 30,
    videoTasksThisMonth: 10,
  });
  assert.equal(proVideoLimit.ok, false);
  assert.equal(proVideoLimit.issues.some((issue) => issue.code === "PLAN_VIDEO_TASK_LIMIT"), true);

  const plusAppLimit = checkPlanEntitlements("plus", {
    features: ["app_generation"],
    createsAppBuild: true,
    appBuildsThisMonth: 1,
  });
  assert.equal(plusAppLimit.ok, false);
  assert.equal(plusAppLimit.issues.some((issue) => issue.code === "PLAN_APP_BUILD_LIMIT"), true);

  console.log("Cost control regression passed: task cost estimates, high-cost confirmations, profit stats, and plan limits are wired.");
}

main();
