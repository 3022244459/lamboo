const assert = require("node:assert/strict");

const { buildClientState, buildCeoContextMemory } = require("../server");
const {
  buildHybridRuntimeState,
  buildPrivacyPreview,
  estimateMissionTokens,
} = require("../packages/hybrid-runtime");

function sampleData() {
  return {
    tenant: { name: "Test Company" },
    profile: {
      companyName: "Test Company",
      ownerName: "Owner",
      email: {
        enabled: true,
        username: "owner@example.com",
        smtpPassword: "configured-for-smoke",
      },
      integrations: {
        google_workspace: {
          enabled: true,
          refreshToken: "configured-for-smoke",
        },
      },
    },
    hybrid: {
      subscription: {
        plan: "business",
        monthlyTokens: 12000000,
        seats: 10,
      },
      usage: {
        monthlyTokensUsed: 345000,
      },
    },
    accountControl: {
      usage: {
        events: [
          { id: "usage_1", tokens: 1200, reason: "mission_plan", missionId: "mission_1", createdAt: "2026-06-23T00:00:00.000Z" },
        ],
      },
    },
    modelGateway: {
      calls: [
        {
          id: "model_call_1",
          provider: "deepseek",
          model: "deepseek-v4-pro",
          label: "mission_plan",
          reason: "mission_plan",
          missionId: "mission_1",
          tokens: 1200,
          createdAt: "2026-06-23T00:00:00.000Z",
        },
      ],
    },
    attachments: [{ id: "file_1", name: "contract.pdf", size: 240000, mime: "application/pdf" }],
    documentSources: [{ id: "doc_1", name: "contract.pdf", chunks: [] }],
    dataSources: [{ id: "ds_1", type: "email", status: "connected" }],
    knowledgeDocuments: [{ id: "kb_1", title: "Policy", content: "Policy text" }],
    missions: [],
    messages: [],
    conversations: [],
    workflowRuns: [],
    workflowSteps: [],
    tickets: [],
    evaluations: [],
    agentRuns: [],
    deployments: [],
    toolRuns: [],
    inboxItems: [],
    watchMissions: [],
    watchRuns: [],
  };
}

function main() {
  const data = sampleData();
  const env = {
    APP_SUBSCRIPTION_PLAN: "business",
    APP_MONTHLY_TOKEN_LIMIT: "12000000",
    DEEPSEEK_API_KEY: "configured-for-smoke",
    DEEPSEEK_MODEL: "deepseek-v4-pro",
  };
  const runtime = buildHybridRuntimeState(data, { env });

  assert.equal(runtime.architecture, "hybrid_saas_local_runtime");
  assert.equal(runtime.productForm, "desktop_app_with_cloud_control_plane");
  assert.equal(runtime.localRuntime.status, "ready");
  assert.equal(runtime.cloudControlPlane.modelGateway.status, "ready");
  assert.equal(runtime.cloudControlPlane.modelGateway.subscription.plan, "business");
  assert.equal(runtime.enterpriseSecurity.mode, "standard");
  assert.equal(runtime.enterpriseSecurity.status, "ready");
  assert.equal(runtime.ceoPlanningContext.enterpriseSecurityMode, "standard");
  assert.equal(runtime.ceoPlanningContext.enterpriseSecurityStatus, "ready");
  assert.equal(runtime.cloudControlPlane.modelGateway.providers.find((item) => item.id === "deepseek").apiKey, "<configured>");
  assert.equal(runtime.cloudControlPlane.modelGateway.policy.ownerApiKeysExposedToClient, false);
  assert.ok(runtime.privacyBoundary.localOnly.includes("uploads"));
  assert.ok(runtime.privacyBoundary.neverUpload.includes("oauthRefreshToken"));
  assert.ok(runtime.privacyBoundary.userVisiblePromise.includes("默认留在本机"));
  assert.equal(runtime.securityAudit.status, "ready");
  assert.equal(runtime.securityAudit.storage, "local_runtime");
  assert.equal(runtime.securityAudit.sources.modelCalls, 1);
  assert.equal(runtime.securityAudit.lastModelCall.provider, "deepseek");
  assert.equal(runtime.securityAudit.redactionPolicy.storesRawPrompt, false);
  assert.equal(runtime.securityAudit.redactionPolicy.storesSecrets, false);
  assert.equal(runtime.ceoPlanningContext.mustUseLocalRuntimeForSensitiveData, true);

  const estimate = estimateMissionTokens({
    prompt: "读取这个 PDF，总结风险点，只给我最多 5 条。",
    attachments: data.attachments,
  });
  assert.ok(estimate.estimatedTotalTokens > estimate.promptTokens);
  assert.ok(estimate.attachmentTokens > 0);

  const privacyPreview = buildPrivacyPreview({
    prompt: "读取这个 PDF，总结风险点。",
    attachments: data.attachments,
  }, data);
  assert.equal(privacyPreview.cloudPayloadPreview.sendsRawAttachments, false);
  assert.equal(privacyPreview.cloudPayloadPreview.sendsSecrets, false);
  assert.equal(privacyPreview.cloudPayloadPreview.sendsSanitizedSnippets, true);

  const clientState = buildClientState(data);
  assert.ok(clientState.hybridRuntime, "client state should expose Hybrid Runtime status");
  assert.equal(clientState.hybridRuntime.privacyBoundary.strategy, "local_first_minimum_context");
  assert.equal(
    clientState.hybridRuntime.cloudControlPlane.modelGateway.policy.ownerApiKeysExposedToClient,
    false,
    "client must never expose model provider API keys",
  );

  const ceoContext = buildCeoContextMemory(data, null, []);
  assert.equal(ceoContext.hybridRuntime.mustUseLocalRuntimeForSensitiveData, true);
  assert.equal(ceoContext.executionPolicy.hybridRule.includes("Local Runtime"), true);

  const dirtyEstimate = estimateMissionTokens({
    prompt: "只估算文本，不要因为附件字段异常崩溃。",
    attachments: null,
  });
  assert.ok(dirtyEstimate.estimatedTotalTokens > 0);

  console.log("Hybrid runtime regression passed: local runtime, cloud gateway, token quota, CEO context, and privacy boundary are wired.");
}

main();
