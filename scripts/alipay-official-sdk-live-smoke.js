const fs = require("node:fs");

function requiredEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function readKey(name, fileName) {
  const inline = String(process.env[name] || "").replace(/\\n/g, "\n").trim();
  if (inline) return inline;
  const filePath = String(process.env[fileName] || "").trim();
  if (!filePath) throw new Error(`${name} or ${fileName} is required`);
  return fs.readFileSync(filePath, "ascii");
}

async function main() {
  const AlipaySdkModule = require("alipay-sdk");
  const AlipaySdk = AlipaySdkModule.default || AlipaySdkModule.AlipaySdk || AlipaySdkModule;
  const appId = requiredEnv("AIPAY_APP_ID");
  const privateKey = readKey("AIPAY_PRIVATE_KEY", "AIPAY_PRIVATE_KEY_FILE");
  const alipayPublicKey = readKey("AIPAY_ALIPAY_PUBLIC_KEY", "AIPAY_ALIPAY_PUBLIC_KEY_FILE");
  const gateway = String(process.env.AIPAY_GATEWAY_URL || "https://openapi-sandbox.dl.alipaydev.com/gateway.do").trim();
  const keyType = String(process.env.AIPAY_KEY_TYPE || "PKCS8").trim().toUpperCase();
  const outTradeNo = `lamboo_sdk_${Date.now()}`;
  const sdk = new AlipaySdk({
    appId,
    privateKey,
    alipayPublicKey,
    gateway,
    signType: "RSA2",
    keyType,
    timeout: 15000,
    camelcase: false,
  });

  const result = await sdk.exec("alipay.trade.precreate", {
    notify_url: String(process.env.AIPAY_NOTIFY_URL || "https://api.lamboo.work/api/billing/notify/alipay").trim(),
    bizContent: {
      out_trade_no: outTradeNo,
      total_amount: "0.01",
      subject: "lamboo sandbox payment verification",
      timeout_express: "30m",
    },
  }, { validateSign: true });

  const queryResult = await sdk.exec("alipay.trade.query", {
    bizContent: { out_trade_no: outTradeNo },
  }, { validateSign: true });

  const safeResult = {
    code: result?.code || "",
    msg: result?.msg || "",
    sub_code: result?.sub_code || "",
    sub_msg: result?.sub_msg || "",
    out_trade_no: result?.out_trade_no || outTradeNo,
    has_qr_code: Boolean(result?.qr_code),
    query_code: queryResult?.code || "",
    query_sub_code: queryResult?.sub_code || "",
    trade_status: queryResult?.trade_status || "",
  };
  console.log(JSON.stringify(safeResult, null, 2));
  const queryIsExpected = (
    safeResult.query_code === "10000" && safeResult.trade_status === "WAIT_BUYER_PAY"
  ) || (
    safeResult.query_code === "40004" && safeResult.query_sub_code === "ACQ.TRADE_NOT_EXIST"
  );
  if (
    safeResult.code !== "10000"
    || !safeResult.has_qr_code
    || !queryIsExpected
  ) process.exitCode = 1;
}

main().catch((error) => {
  let providerResult = {};
  try {
    providerResult = JSON.parse(error?.serverResult?.data || "{}");
  } catch {
    providerResult = {};
  }
  const providerError = providerResult.error_response || {};
  console.error(JSON.stringify({
    name: error?.name || "Error",
    message: error?.message || error?.errorMessage || String(error),
    code: error?.code || "",
    provider_code: providerError.code || "",
    provider_sub_code: providerError.sub_code || "",
    provider_sub_msg: providerError.sub_msg || "",
  }, null, 2));
  process.exitCode = 1;
});
