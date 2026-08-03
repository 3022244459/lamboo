const fs = require("node:fs");
const path = require("node:path");

const { assertProductionCloudConfig } = require("../cloud-control-plane/storage");

const root = path.resolve(__dirname, "..");
const envPath = path.resolve(root, process.argv.find((arg) => arg.startsWith("--env="))?.slice("--env=".length) || ".env.production");

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    const error = new Error(`Production env file not found: ${filePath}`);
    error.code = "ENV_FILE_MISSING";
    throw error;
  }
  const env = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function isPlaceholder(value) {
  return /change-me|replace-with|your-domain|example\.com|example\.test|localhost|127\.0\.0\.1/i.test(String(value || ""));
}

function redacted(value) {
  const text = String(value || "");
  if (!text) return "";
  if (text.length <= 8) return "***";
  return `${text.slice(0, 4)}...${text.slice(-4)}`;
}

function firstValue(env = {}, keys = []) {
  for (const key of keys) {
    const value = String(env[key] || "").trim();
    if (value) return value;
  }
  return "";
}

function main() {
  const env = { ...parseEnvFile(envPath) };
  const issues = [];

  try {
    assertProductionCloudConfig({
      ...env,
      NODE_ENV: "production",
      CLOUD_CONTROL_PLANE_REQUIRE_PRODUCTION_READY: "1",
    });
  } catch (error) {
    if (error.details?.missing?.length) {
      for (const item of error.details.missing) issues.push({ severity: "error", code: "missing_required_config", target: item });
    }
    if (error.details?.weak?.length) {
      for (const item of error.details.weak) issues.push({ severity: "error", code: "weak_config", target: item });
    }
  }

  for (const key of [
    "DATABASE_URL",
    "CLOUD_CONTROL_PLANE_CORS_ORIGIN",
    "ADMIN_TOKEN",
    "CLOUD_ADMIN_TOKEN",
    "APP_AUTH_SECRET",
    "CLOUD_CONTROL_PLANE_SECRET",
    "CLOUD_SMTP_HOST",
    "CLOUD_SMTP_USERNAME",
    "CLOUD_SMTP_PASSWORD",
    "CLOUD_AUTH_EMAIL_FROM",
    "DEEPSEEK_API_KEY",
    "AIPAY_APP_ID",
    "AIPAY_PRIVATE_PKCS_KEY",
    "AIPAY_PRIVATE_KEY_FILE",
    "AIPAY_ALIPAY_PUBLIC_KEY",
    "AIPAY_ALIPAY_PUBLIC_KEY_FILE",
    "AIPAY_SELLER_ID",
    "AIPAY_SELLER_EMAIL",
    "AIPAY_NOTIFY_URL",
    "ALIPAY_APP_ID",
    "ALIPAY_PRIVATE_KEY",
    "ALIPAY_PRIVATE_KEY_FILE",
    "ALIPAY_PUBLIC_KEY",
    "ALIPAY_PUBLIC_KEY_FILE",
    "ALIPAY_SELLER_ID",
    "ALIPAY_SELLER_EMAIL",
    "ALIPAY_NOTIFY_URL",
    "WECHAT_PAY_NOTIFY_URL",
  ]) {
    if (env[key] && isPlaceholder(env[key])) issues.push({ severity: "error", code: "placeholder_value", target: key });
  }

  const alipayNotifyUrl = firstValue(env, ["AIPAY_NOTIFY_URL", "ALIPAY_NOTIFY_URL"]);
  for (const [key, value] of [
    ["CLOUD_CONTROL_PLANE_CORS_ORIGIN", env.CLOUD_CONTROL_PLANE_CORS_ORIGIN],
    ["ALIPAY_NOTIFY_URL", alipayNotifyUrl],
    ["WECHAT_PAY_NOTIFY_URL", env.WECHAT_PAY_NOTIFY_URL],
  ]) {
    if (value && !String(value).startsWith("https://")) {
      issues.push({ severity: "error", code: "https_required", target: key });
    }
  }

  if ((env.BILLING_PROVIDER || "alipay") === "alipay") {
    const required = [
      ["AIPAY_APP_ID", firstValue(env, ["AIPAY_APP_ID", "ALIPAY_APP_ID"])],
      ["AIPAY_PRIVATE_PKCS_KEY", firstValue(env, ["AIPAY_PRIVATE_PKCS_KEY", "AIPAY_PRIVATE_KEY", "ALIPAY_PRIVATE_KEY", "AIPAY_PRIVATE_KEY_FILE", "ALIPAY_PRIVATE_KEY_FILE"])],
      ["AIPAY_ALIPAY_PUBLIC_KEY", firstValue(env, ["AIPAY_ALIPAY_PUBLIC_KEY", "ALIPAY_PUBLIC_KEY", "AIPAY_ALIPAY_PUBLIC_KEY_FILE", "ALIPAY_PUBLIC_KEY_FILE"])],
      ["AIPAY_NOTIFY_URL", alipayNotifyUrl],
    ];
    for (const [target, value] of required) {
      if (!value) issues.push({ severity: "error", code: "missing_payment_config", target });
    }
  }

  if (env.CLOUD_AUTH_RETURN_CODE !== "0") {
    issues.push({ severity: "error", code: "dev_otp_return_must_be_disabled", target: "CLOUD_AUTH_RETURN_CODE" });
  }
  if (env.CLOUD_CONTROL_PLANE_STORAGE !== "postgres") {
    issues.push({ severity: "error", code: "postgres_required", target: "CLOUD_CONTROL_PLANE_STORAGE" });
  }
  if (["mock", "fake", "test"].includes(String(env.BILLING_PROVIDER || "").toLowerCase())) {
    issues.push({ severity: "error", code: "real_billing_provider_required", target: "BILLING_PROVIDER" });
  }
  if (["mock", "fake", "test"].includes(String(env.MODEL_GATEWAY_PROVIDER || "").toLowerCase())) {
    issues.push({ severity: "error", code: "real_model_provider_required", target: "MODEL_GATEWAY_PROVIDER" });
  }
  if (String(env.MODEL_GATEWAY_ADAPTER || "").toLowerCase() !== "real") {
    issues.push({ severity: "error", code: "real_model_adapter_required", target: "MODEL_GATEWAY_ADAPTER" });
  }
  if (String(env.MODEL_GATEWAY_ENFORCEMENT || "").toLowerCase() !== "strict") {
    issues.push({ severity: "error", code: "strict_model_gateway_required", target: "MODEL_GATEWAY_ENFORCEMENT" });
  }

  const summary = {
    ok: issues.length === 0,
    envFile: envPath,
    service: {
      nodeEnv: env.NODE_ENV,
      host: env.CLOUD_CONTROL_PLANE_HOST,
      port: env.CLOUD_CONTROL_PLANE_PORT,
      storage: env.CLOUD_CONTROL_PLANE_STORAGE,
      corsOrigin: env.CLOUD_CONTROL_PLANE_CORS_ORIGIN,
      billingProvider: env.BILLING_PROVIDER || "alipay",
      modelProvider: env.MODEL_GATEWAY_PROVIDER || "deepseek",
    },
    secrets: {
      adminToken: redacted(env.CLOUD_ADMIN_TOKEN || env.ADMIN_TOKEN),
      authSecret: redacted(env.APP_AUTH_SECRET || env.CLOUD_CONTROL_PLANE_SECRET),
      modelKey: redacted(env.DEEPSEEK_API_KEY || env.OPENAI_API_KEY || env.GEMINI_API_KEY),
    },
    issues,
  };

  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) process.exit(1);
}

main();
