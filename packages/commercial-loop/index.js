const { publicAccountControlState } = require("../account-control");
const { buildBillingGatewayState } = require("../billing-gateway");

function step(id, label, status, description = "") {
  return { id, label, status, description };
}

function hasBlocker(accountControl = {}, code = "") {
  return (accountControl.runtimeLicense?.blockers || []).includes(code);
}

function nextActionFromState(accountControl = {}, billingGateway = {}) {
  if (hasBlocker(accountControl, "ACCOUNT_LOGIN_REQUIRED")) {
    return {
      id: "login",
      label: "登录账号",
      target: "auth_modal",
      message: "登录后才能同步套餐、额度和设备授权。",
    };
  }
  if (hasBlocker(accountControl, "DEVICE_BINDING_REQUIRED")) {
    return {
      id: "bind_device",
      label: "绑定本机",
      target: "device_binding",
      message: "当前电脑需要绑定到这个账号后才能继续执行任务。",
    };
  }
  if (hasBlocker(accountControl, "SUBSCRIPTION_EXPIRED")) {
    return {
      id: "renew_subscription",
      label: "续费套餐",
      target: "pricing_modal",
      message: "套餐已到期，续费后会恢复 CEO 派发任务和模型调用。",
    };
  }
  if (hasBlocker(accountControl, "SUBSCRIPTION_INACTIVE")) {
    return {
      id: "activate_subscription",
      label: "激活套餐",
      target: "pricing_modal",
      message: "当前套餐未激活，需要完成支付或联系管理员开通。",
    };
  }
  if (hasBlocker(accountControl, "TOKEN_QUOTA_EXHAUSTED")) {
    return {
      id: "upgrade_or_topup",
      label: "升级或补额度",
      target: "pricing_modal",
      message: "本月额度已用完，升级套餐或补充额度后可以继续使用。",
    };
  }
  if (billingGateway.status !== "ready") {
    return {
      id: "configure_payment",
      label: "配置支付",
      target: "operator_console",
      message: "支付网关未就绪，用户升级时会被阻塞。",
    };
  }
  return {
    id: "run_mission",
    label: "可以派发任务",
    target: "ceo_workspace",
    message: "账号、设备、套餐和额度均可用，可以进入正式任务执行。",
  };
}

function buildCommercialLifecycleState(data = {}, options = {}) {
  const env = options.env || process.env;
  const accountControl = options.accountControl || publicAccountControlState(data, { env });
  const billingGateway = options.billingGateway || buildBillingGatewayState(data, { env });
  const desktopReady = env.DESKTOP_RUNTIME === "1" || env.DESKTOP_RUNTIME === "true" || Boolean(options.desktopReady);
  const subscriptionActive = accountControl.subscription?.status === "active" && !accountControl.subscription?.expired;
  const quotaReady = Boolean(accountControl.quota?.canConsume);
  const licenseReady = (accountControl.runtimeLicense?.blockers || []).length === 0;
  const nextAction = nextActionFromState(accountControl, billingGateway);
  const ready = desktopReady && licenseReady && quotaReady;

  return {
    product: "lamboo",
    mode: "desktop_local_runtime_plus_cloud_control_plane",
    status: ready ? "ready" : "blocked",
    ready,
    nextAction,
    summary: {
      account: accountControl.account?.status || "guest",
      plan: accountControl.subscription?.plan || "free",
      subscriptionStatus: accountControl.subscription?.status || "unknown",
      device: accountControl.device?.status || "unbound",
      remainingTokens: accountControl.quota?.remainingTokens || 0,
      billing: billingGateway.status || "needs_config",
    },
    steps: [
      step("desktop_runtime", "桌面端运行", desktopReady ? "ready" : "blocked", "本地 Runtime 负责文件、知识库和企业数据。"),
      step("account_login", "账号登录", accountControl.account?.status === "authenticated" ? "ready" : "blocked", "云端 Control Plane 识别用户和套餐。"),
      step("device_binding", "设备绑定", accountControl.device?.status === "bound" ? "ready" : "blocked", "限制账号可使用的电脑数量。"),
      step("subscription", "套餐有效", subscriptionActive ? "ready" : "blocked", "套餐到期后不能继续调用模型。"),
      step("token_quota", "额度可用", quotaReady ? "ready" : "blocked", "每次模型调用都会记录并扣减额度。"),
      step("payment_gateway", "支付网关", billingGateway.status === "ready" ? "ready" : "needs_config", "支付宝/微信支付用于套餐升级和续费。"),
    ],
  };
}

module.exports = {
  buildCommercialLifecycleState,
  nextActionFromState,
};
