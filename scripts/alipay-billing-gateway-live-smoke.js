const {
  createCheckoutOrder,
  queryAlipayOrder,
} = require("../packages/billing-gateway");

async function main() {
  const data = {
    accountControl: {
      account: {
        accountId: "alipay-live-smoke",
        email: "billing-smoke@lamboo.work",
      },
    },
    adminControl: {
      plans: [{ id: "plus", label: "Plus", amountCny: 0.01 }],
    },
    billing: { orders: [] },
  };

  const checkout = await createCheckoutOrder(data, {
    plan: "plus",
    provider: "alipay",
  }, { env: process.env });
  const query = await queryAlipayOrder(data, checkout.order.id, {
    env: process.env,
    minimumIntervalMs: 0,
  });

  const result = {
    provider: checkout.publicOrder.provider,
    amount: checkout.publicOrder.amount,
    has_qr_code: Boolean(checkout.publicOrder.qrCode),
    provider_status: query.providerStatus || "",
    activated: Boolean(query.activated),
  };
  console.log(JSON.stringify(result, null, 2));
  const expectedPendingStatus = ["WAIT_BUYER_PAY", "TRADE_NOT_EXIST"].includes(result.provider_status);
  if (result.provider !== "alipay" || result.amount !== 1 || !result.has_qr_code || !expectedPendingStatus) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    name: error?.name || "Error",
    message: error?.message || String(error),
    code: error?.code || "",
    details: error?.details || {},
  }, null, 2));
  process.exitCode = 1;
});
