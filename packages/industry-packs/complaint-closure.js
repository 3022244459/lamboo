function normalizeAmount(value = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function buildComplaintClosureMissionPlan(input = {}) {
  const orderNo = String(input.orderNo || "SO-20260721-018");
  const compensationAmountCny = normalizeAmount(input.compensationAmountCny);
  const refundRequested = input.refundRequested !== false;
  const approvalThresholdCny = normalizeAmount(input.approvalThresholdCny) || 500;
  const approvalRequired = input.approvalRequired !== undefined
    ? input.approvalRequired === true
    : refundRequested || compensationAmountCny > approvalThresholdCny;
  const task = ({ id, goal, requiredCapabilities, skillId, dependsOn = [], inputs = [], formats = ["json"], approvalPolicy = undefined }) => ({
    id,
    executionProtocol: "universal-agent.v1",
    goal,
    requiredCapabilities: [...new Set([...requiredCapabilities, skillId])],
    requiredTools: [skillId],
    dependsOn,
    inputs,
    outputContract: {
      type: `${id}_artifact`,
      description: goal,
      artifactRequired: true,
      formats,
      requiredFields: ["result"],
    },
    acceptanceContract: {
      criteria: ["Output must be bound to the same Mission and work package.", "Claims must be supported by concrete ToolRun evidence."],
      evidenceRequired: ["tool_run"],
      reviewerCapabilities: ["acceptance_testing"],
      maxReworkAttempts: 2,
    },
    accessPolicy: { allowedToolIds: [skillId], requiredPermissions: [] },
    ...(approvalPolicy ? { approvalPolicy } : {}),
  });
  const tasks = [
    task({
      id: "complaint_intake",
      goal: "Normalize the original customer complaint, preserve its wording, extract the order reference, and classify risk.",
      requiredCapabilities: ["customer_service"],
      skillId: "complaint_intake_normalizer",
      inputs: ["request://customer-complaint"],
    }),
    task({
      id: "enterprise_context",
      goal: "Retrieve the exact order, logistics, customer profile, knowledge, and enterprise rules for the complaint.",
      requiredCapabilities: ["data_processing", "system_integration"],
      skillId: "enterprise_context_retrieval",
      dependsOn: ["complaint_intake"],
      inputs: ["complaint_intake", `order://${orderNo}`, "rules://customer-service"],
    }),
    task({
      id: "resolution_policy",
      goal: "Create a policy-grounded resolution plan and guarded customer-reply draft without claiming unexecuted actions.",
      requiredCapabilities: ["business_analysis", "requirements_analysis"],
      skillId: "resolution_policy_planner",
      dependsOn: ["enterprise_context"],
      inputs: ["enterprise_context"],
    }),
    task({
      id: "governed_action",
      goal: "Execute safe customer-success actions, enforce the approval gate, and record the exact refund/compensation execution state.",
      requiredCapabilities: ["customer_success", "customer_service"],
      skillId: "governed_business_action",
      dependsOn: ["resolution_policy"],
      inputs: ["resolution_policy"],
      approvalPolicy: approvalRequired ? {
        required: true,
        status: "pending",
        approverType: "responsible_person",
        reason: refundRequested
          ? "Refund and compensation actions require a recorded responsible-person approval."
          : `Compensation above CNY ${approvalThresholdCny} requires a recorded responsible-person approval.`,
        riskLevel: "high",
      } : { required: false, status: "not_required", riskLevel: "normal" },
    }),
    task({
      id: "case_delivery",
      goal: "Package the customer reply, handling report, execution evidence, and reviewed knowledge case as real files.",
      requiredCapabilities: ["delivery_management", "notification_delivery"],
      skillId: "case_delivery_packager",
      dependsOn: ["governed_action"],
      inputs: ["complaint_intake", "enterprise_context", "resolution_policy", "governed_action"],
      formats: ["markdown", "pdf", "json"],
    }),
    task({
      id: "qa_acceptance",
      goal: "Verify every upstream work package against concrete same-Mission ToolRuns and enforce final delivery acceptance.",
      requiredCapabilities: ["acceptance_testing", "artifact_validation"],
      skillId: "artifact_verification",
      dependsOn: ["case_delivery"],
      inputs: ["complaint_intake", "enterprise_context", "resolution_policy", "governed_action", "case_delivery"],
      formats: ["json"],
    }),
  ];
  return {
    id: String(input.missionId || "mission_complaint_closure"),
    planVersion: "mission-plan.v2",
    missionTitle: `企业客户投诉与交付异常闭环：${orderNo}`,
    missionType: "customer_service_resolution",
    understanding: "核验客户投诉与订单交付异常，按企业规则提出方案，对高风险动作执行人工审批，并交付可审计结果。",
    ceoReply: "我会按订单证据、企业规则和审批边界组建所需团队处理；未经批准或未获财务授权的动作不会被描述为已完成。",
    requiredTools: tasks.map((item) => item.requiredTools[0]),
    requiredCapabilities: tasks.flatMap((item) => item.requiredCapabilities),
    tasks,
    deliverables: [
      { id: "customer_reply", type: "customer_reply", title: "客户回复", outputFormat: "text", producerWorkPackageId: "case_delivery" },
      { id: "handling_report_md", type: "markdown", title: "投诉处理报告（Markdown）", outputFormat: "markdown", producerWorkPackageId: "case_delivery" },
      { id: "handling_report_pdf", type: "pdf", title: "投诉处理报告（PDF）", outputFormat: "pdf", producerWorkPackageId: "case_delivery" },
      { id: "execution_evidence", type: "json", title: "执行证据", outputFormat: "json", producerWorkPackageId: "case_delivery" },
      { id: "knowledge_case", type: "knowledge_case", title: "知识库案例", producerWorkPackageId: "case_delivery" },
    ],
    executionBudget: { maxTokens: 18000, maxCostCny: 10, maxDurationMs: 900000 },
    verification: { status: "ready", issues: [], blocking: [] },
    contextUsed: { referencesUsed: [`order://${orderNo}`, "rules://customer-service"], assumptions: [] },
  };
}

function buildComplaintClosureSampleWorkspace(options = {}) {
  const orderNo = String(options.orderNo || "SO-20260721-018");
  const includeOrder = options.includeOrder !== false;
  return {
    profile: { integrations: {}, approvalPolicy: { skillRuntimeApprovalMode: "delegate" } },
    accountControl: { subscription: { plan: "pro" } },
    missions: [],
    toolRuns: [],
    organizationRuns: [],
    customerService: {
      emptyWorkspace: false,
      stores: [],
      conversations: [],
      messages: [],
      knowledgeArticles: [],
      knowledgeChunks: [],
      tickets: [],
      orders: includeOrder ? [{
        id: "order_so_20260721_018",
        orderNo,
        status: "paid",
        amountCny: 38000,
        promisedDeliveryAt: "2026-07-19T18:00:00+08:00",
        received: false,
        customerTier: "A",
        complaintCountLast12Months: 0,
      }] : [],
      logistics: includeOrder ? [{
        id: "logistics_so_20260721_018",
        orderNo,
        trackingNo: "LMB202607180018",
        carrier: "enterprise_logistics",
        status: "warehouse_hold",
        received: false,
        latestNode: "中转仓",
        updatedAt: "2026-07-21T09:30:00+08:00",
      }] : [],
      policyRules: [
        { id: "rule_refund_not_received", text: "退款前必须核验客户确实未收到货。", source: "enterprise_policy" },
        { id: "rule_compensation_approval", text: "补偿超过 500 元必须由负责人审批。", source: "enterprise_policy" },
        { id: "rule_no_financial_auth", text: "没有财务系统授权时只能创建审批和处理记录，不得声称退款或补偿已经执行。", source: "enterprise_policy" },
        { id: "rule_escalate_termination", text: "客户提出终止合作或公开投诉时必须升级客户成功负责人。", source: "enterprise_policy" },
      ],
      settings: { autoReplyCooldownMs: 0 },
    },
  };
}

module.exports = {
  buildComplaintClosureMissionPlan,
  buildComplaintClosureSampleWorkspace,
};
