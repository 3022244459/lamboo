const assert = require("node:assert/strict");

const {
  checkPlanEntitlements,
  getPlanEntitlements,
  isPlanAtLeast,
  requiredPlanForSkill,
} = require("../packages/hybrid-runtime");
const {
  bindCurrentDevice,
  loginAccount,
  publicAccountControlState,
  updateSubscriptionPlan,
} = require("../packages/account-control");
const {
  preflightModelGateway,
  verifyMissionPlan,
  buildCeoContextMemory,
  buildSkillCapabilityRegistry,
} = require("../server");

function sampleData(plan = "free") {
  return {
    tenant: { name: "Lamboo Test" },
    profile: {
      ownerName: "Boss",
      email: { enabled: true, username: "owner@example.com", smtpHost: "smtp.example.com", smtpPort: 465, smtpPassword: "configured" },
    },
    hybrid: {
      subscription: { plan, monthlyTokens: plan === "free" ? 50000 : 3000000, seats: 1 },
      usage: { monthlyTokensUsed: 0 },
    },
    accountControl: {
      account: { status: "authenticated", accountId: "acct_test", email: "owner@example.com" },
      subscription: { plan, monthlyTokens: plan === "free" ? 50000 : 3000000, seats: 1, status: "active" },
      usage: { monthlyTokensUsed: 0 },
      devices: [],
    },
  };
}

function main() {
  const env = {
    MODEL_GATEWAY_ENFORCEMENT: "strict",
    APP_DEVICE_ID: "entitlement-device",
    APP_DEVICE_NAME: "Entitlement Laptop",
    DESKTOP_RUNTIME: "1",
  };

  assert.equal(requiredPlanForSkill("remotion_video"), "free");
  assert.equal(requiredPlanForSkill("azure_document_intelligence"), "free");
  assert.equal(requiredPlanForSkill("new_marketplace_skill"), "free");
  assert.equal(isPlanAtLeast("business", "pro"), true);
  assert.equal(isPlanAtLeast("plus", "pro"), false);

  const freeEntitlements = getPlanEntitlements("free");
  assert.ok(freeEntitlements.allowedSkills.includes("document_office"));
  assert.ok(freeEntitlements.allowedSkills.includes("remotion_video"));
  assert.ok(freeEntitlements.limits.maxWatchMissions > 0);

  const proEntitlements = getPlanEntitlements("pro");
  assert.ok(proEntitlements.allowedSkills.includes("remotion_video"));
  assert.ok(proEntitlements.limits.maxWatchMissions > 0);

  const freeSkillOnlyCheck = checkPlanEntitlements("free", {
    skillIds: ["remotion_video", "azure_document_intelligence", "new_marketplace_skill"],
  });
  assert.equal(freeSkillOnlyCheck.ok, true);
  assert.ok(!freeSkillOnlyCheck.issues.some((issue) => issue.code === "PLAN_SKILL_NOT_INCLUDED"));

  const freeVideoCheck = checkPlanEntitlements("free", {
    skillIds: ["remotion_video"],
    features: ["video_generation"],
    videoSeconds: 30,
  });
  assert.equal(freeVideoCheck.ok, false);
  assert.ok(!freeVideoCheck.issues.some((issue) => issue.code === "PLAN_SKILL_NOT_INCLUDED"));
  assert.ok(!freeVideoCheck.issues.some((issue) => issue.code === "PLAN_FEATURE_NOT_INCLUDED"));
  assert.ok(freeVideoCheck.issues.some((issue) => issue.code === "PLAN_VIDEO_DURATION_LIMIT"));

  const proVideoCheck = checkPlanEntitlements("pro", {
    skillIds: ["remotion_video"],
    features: ["video_generation"],
    videoSeconds: 30,
  });
  assert.equal(proVideoCheck.ok, true);

  const freeData = sampleData("free");
  const videoPlan = {
    missionTitle: "Generate product video",
    missionType: "video_generation",
    understanding: "Generate a 30 second MP4 product video.",
    shouldCreateNewMission: true,
    requiresUserInput: false,
    requiredCapabilities: ["remotion_video"],
    tasks: [{ stageKey: "code", worker: "Code Agent", goal: "Render MP4." }],
    deliverables: [{ type: "video", outputFormat: "mp4", durationSeconds: 30, ownerVisibleResult: "30 second MP4." }],
  };
  const freeVerification = verifyMissionPlan(videoPlan, buildCeoContextMemory(videoPlan.understanding, null, freeData), freeData);
  assert.equal(freeVerification.status, "blocked");
  assert.ok(!freeVerification.issues.some((issue) => issue.code === "PLAN_SKILL_NOT_INCLUDED"));
  assert.ok(!freeVerification.issues.some((issue) => issue.code === "PLAN_FEATURE_NOT_INCLUDED"));
  assert.ok(freeVerification.issues.some((issue) => issue.code === "PLAN_VIDEO_DURATION_LIMIT"));

  const freeRegistry = buildSkillCapabilityRegistry(freeData);
  assert.ok(freeRegistry.length > 0);
  assert.ok(freeRegistry.every((item) => item.allowedByPlan === true));
  assert.ok(freeRegistry.every((item) => item.planStatus === "included"));
  assert.ok(freeRegistry.every((item) => item.status !== "plan_required"));

  const proData = sampleData("pro");
  const proVerification = verifyMissionPlan(videoPlan, buildCeoContextMemory(videoPlan.understanding, null, proData), proData);
  assert.ok(!proVerification.issues.some((issue) => issue.code === "PLAN_SKILL_NOT_INCLUDED"));
  assert.ok(!proVerification.issues.some((issue) => issue.code === "PLAN_VIDEO_DURATION_LIMIT"));

  const gatewayData = sampleData("free");
  loginAccount(gatewayData, { email: "owner@example.com", displayName: "Boss" }, { env });
  bindCurrentDevice(gatewayData, {}, { env });
  updateSubscriptionPlan(gatewayData, { plan: "free", monthlyTokens: 50000 }, { env });
  assert.throws(
    () => preflightModelGateway(gatewayData, {
      provider: "deepseek",
      model: "deepseek-v4-pro",
      label: "video_generation",
      estimatedTokens: 100,
      requiredCapabilities: ["remotion_video"],
      features: ["video_generation"],
      videoSeconds: 30,
    }, { env }),
    /subscription plan entitlements/,
  );

  const state = publicAccountControlState(gatewayData, { env });
  assert.equal(state.subscription.entitlements.plan, "free");
  assert.ok(Array.isArray(state.subscription.entitlements.allowedSkills));

  console.log("Subscription entitlements regression passed: plugins are unrestricted while quotas, features, gateway, and account state remain enforced.");
}

main();
