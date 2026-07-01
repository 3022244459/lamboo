const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  CLIENT_SECRET_PLACEHOLDER,
  buildSecretAudit,
  protectSecrets,
  redactSecrets,
  resolveSecrets,
} = require("../packages/local-secret-store");
const { buildClientState } = require("../server");

function mkTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-local-secret-"));
}

function assertNoPlaintext(value, needles) {
  const serialized = JSON.stringify(value);
  for (const needle of needles) {
    assert.ok(!serialized.includes(needle), `plaintext secret leaked: ${needle}`);
  }
}

function main() {
  const baseDir = mkTempDir();
  const runtimeData = {
    profile: {
      ownerName: "Owner",
      email: {
        enabled: true,
        smtpHost: "smtp.example.com",
        smtpPort: "465",
        username: "owner@example.com",
        smtpPassword: "sample-smtp-secret",
      },
      notifications: {
        enabled: true,
        provider: "feishu",
        webhookUrl: "https://example.com/webhook",
        secret: "sample-notify-secret",
      },
      integrations: {
        google_workspace: {
          enabled: true,
          apiKey: "sample-google-api-secret",
          refreshToken: "sample-google-refresh-secret",
          clientSecret: "sample-google-client-secret",
        },
      },
    },
    dataSources: [
      {
        id: "source_1",
        type: "douyin",
        status: "connected",
        accessToken: "sample-douyin-access-secret",
        refreshToken: "sample-douyin-refresh-secret",
        secret: "sample-douyin-webhook-secret",
      },
    ],
    missions: [],
    agentRuns: [],
    workflowRuns: [],
    workflowSteps: [],
    toolRuns: [],
    deployments: [],
    inboxItems: [],
    watchMissions: [],
    watchRuns: [],
    knowledgeDocuments: [],
    evaluationCases: [],
    attachments: [],
    documentSources: [],
    tickets: [],
  };

  const protectedData = protectSecrets(runtimeData, { baseDir, scope: "test-runtime" });
  assertNoPlaintext(protectedData, [
    "sample-smtp-secret",
    "sample-notify-secret",
    "sample-google-api-secret",
    "sample-google-refresh-secret",
    "sample-google-client-secret",
    "sample-douyin-access-secret",
    "sample-douyin-refresh-secret",
    "sample-douyin-webhook-secret",
  ]);
  const audit = buildSecretAudit(protectedData);
  assert.equal(audit.plaintextFindings.length, 0, "protected data should not contain plaintext secret fields");
  assert.ok(audit.secretRefCount >= 8, "protected data should contain secret references");

  const resolved = resolveSecrets(protectedData, { baseDir });
  assert.equal(resolved.profile.email.smtpPassword, "sample-smtp-secret");
  assert.equal(resolved.profile.notifications.secret, "sample-notify-secret");
  assert.equal(resolved.profile.integrations.google_workspace.apiKey, "sample-google-api-secret");
  assert.equal(resolved.dataSources[0].accessToken, "sample-douyin-access-secret");

  const redacted = redactSecrets(resolved);
  assert.equal(redacted.profile.email.smtpPassword, CLIENT_SECRET_PLACEHOLDER);
  assert.equal(redacted.dataSources[0].accessToken, CLIENT_SECRET_PLACEHOLDER);
  assertNoPlaintext(redacted, ["sample-smtp-secret", "sample-douyin-access-secret"]);

  const clientState = buildClientState(resolved);
  assert.equal(clientState.profile.email.smtpPassword, CLIENT_SECRET_PLACEHOLDER);
  assert.equal(clientState.profile.integrations.google_workspace.apiKey, CLIENT_SECRET_PLACEHOLDER);
  assert.equal(clientState.dataSources[0].accessToken, CLIENT_SECRET_PLACEHOLDER);
  assert.equal(clientState.localSecurity.browserSecretsRedacted, true);
  assert.equal(clientState.localSecurity.plaintextSecretFindings, 0);
  assertNoPlaintext(clientState, [
    "sample-smtp-secret",
    "sample-notify-secret",
    "sample-google-api-secret",
    "sample-google-refresh-secret",
    "sample-google-client-secret",
    "sample-douyin-access-secret",
    "sample-douyin-refresh-secret",
    "sample-douyin-webhook-secret",
  ]);

  const vaultPath = path.join(baseDir, "local-secret-vault.json");
  assert.ok(fs.existsSync(vaultPath), "local encrypted vault should be created");
  assertNoPlaintext(fs.readFileSync(vaultPath, "utf8"), ["sample-smtp-secret", "sample-douyin-access-secret"]);

  console.log("local-secret-store regression passed");
}

main();
