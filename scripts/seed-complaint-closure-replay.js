#!/usr/bin/env node
"use strict";

const {
  createMissionShellFromPlan,
  loadData,
  normalizeCustomerServiceState,
  normalizeMissionPlan,
  saveData,
} = require("../server");
const { buildAgentTeamsExecutionBundle } = require("../packages/agentteams-adapter");
const {
  buildComplaintClosureMissionPlan,
  buildComplaintClosureSampleWorkspace,
} = require("../packages/industry-packs");

function argumentValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function upsertBy(items = [], incoming = [], key = "id") {
  const byKey = new Map(items.map((item) => [String(item[key] || ""), item]));
  for (const item of incoming) byKey.set(String(item[key] || ""), item);
  return [...byKey.values()];
}

function main() {
  const accountId = argumentValue("--account-id", process.env.LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID || "acct_lamboo_agentteams");
  const root = loadData();
  const workspace = accountId === "local_account" ? root : root.accountWorkspaces?.[accountId];
  if (!workspace) throw new Error(`Account workspace not found: ${accountId}`);
  const complaint = "订单 SO-20260721-018 原定 2026 年 7 月 19 日交付，现在仍未收到。订单金额 38000 元，物流卡在中转仓，客户等级 A，过去 12 个月无投诉。客户要求立即退款并补偿 2000 元，否则将公开投诉并终止合作。企业规则：退款前必须核验未收货；补偿超过 500 元必须负责人审批；没有财务授权时只能创建审批，不得声称退款成功；终止合作或公开投诉必须升级客户成功负责人。";
  const fixture = buildComplaintClosureSampleWorkspace();
  workspace.customerService = normalizeCustomerServiceState({
    ...(workspace.customerService || {}),
    emptyWorkspace: false,
    orders: upsertBy(workspace.customerService?.orders || [], fixture.customerService.orders, "orderNo"),
    logistics: upsertBy(workspace.customerService?.logistics || [], fixture.customerService.logistics, "orderNo"),
    policyRules: upsertBy(workspace.customerService?.policyRules || [], fixture.customerService.policyRules, "id"),
  });
  const draftPlan = buildComplaintClosureMissionPlan({
    missionId: "mission_pending",
    orderNo: "SO-20260721-018",
    refundRequested: true,
    compensationAmountCny: 2000,
    approvalThresholdCny: 500,
  });
  const shell = createMissionShellFromPlan(complaint, draftPlan);
  const plan = normalizeMissionPlan({ ...draftPlan, id: shell.id }, complaint, {});
  shell.missionPlan = plan;
  shell.title = plan.missionTitle;
  shell.domain = "commerce";
  shell.industryPackId = "commerce";
  shell.ceoReply = plan.ceoReply;
  shell.status = "dispatched";
  shell.replayFixture = {
    id: "commerce_complaint_closure_v1",
    purpose: "offline_and_live_replay_fallback",
    productionClaim: false,
    note: "Uses the same MissionPlan, AgentTeams adapter, Skill Runtime, approval, QA, and artifact contracts as normal CEO-created missions.",
  };
  shell.ceoDispatch = {
    missionPlan: plan,
    requiredTools: plan.requiredTools,
    reason: "Deterministic replay fixture for a repeatable complaint-closure acceptance run.",
    provider: "lamboo_replay_fixture",
    createdAt: new Date().toISOString(),
  };
  workspace.missions = [shell, ...(workspace.missions || []).filter((item) => item.replayFixture?.id !== shell.replayFixture.id)];
  if (accountId !== "local_account") root.accountWorkspaces[accountId] = workspace;
  saveData(root);
  const bundle = buildAgentTeamsExecutionBundle(plan, { missionId: shell.id, organization: workspace.organizationDirectory || {} });
  console.log(JSON.stringify({
    status: "seeded",
    missionId: shell.id,
    accountId,
    fullIdentityPoolSize: bundle.identityCatalog.agents.length,
    selectedAgentCount: bundle.selectedAgents.length,
    selectedRoleIds: bundle.selectedAgents.map((item) => item.roleId),
    approvalRequiredTaskIds: bundle.executionSummary.approvalRequiredTaskIds,
    replayFixture: true,
    secretMaterialIncluded: false,
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(JSON.stringify({ status: "failed", message: error.message, secretMaterialIncluded: false }, null, 2));
  process.exitCode = 1;
}
