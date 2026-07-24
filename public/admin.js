const state = {
  admin: null,
  workflowHealth: null,
  workflowConflicts: [],
  token: localStorage.getItem("lamboo_admin_token") || "",
  view: location.hash.replace("#", "") || "overview",
  userSearch: "",
  planAdjustModal: null,
};

const els = {
  sideNav: document.getElementById("sideNav"),
  sidebarStatus: document.getElementById("sidebarStatus"),
  tokenInput: document.getElementById("adminTokenInput"),
  saveToken: document.getElementById("saveTokenBtn"),
  refresh: document.getElementById("refreshBtn"),
  primaryAction: document.getElementById("primaryActionBtn"),
  status: document.getElementById("status"),
  pageKicker: document.getElementById("pageKicker"),
  pageTitle: document.getElementById("pageTitle"),
  pageSubtitle: document.getElementById("pageSubtitle"),
  pageContent: document.getElementById("pageContent"),
};

const viewMeta = {
  overview: {
    title: "运营总览",
    subtitle: "快速查看收入、用户、Token、模型成本和运行风险。",
    action: "新建用户",
  },
  users: {
    title: "用户管理",
    subtitle: "查看用户套餐、额度、付款、设备，并处理封禁和手动补额度。",
    action: "新建用户",
  },
  plans: {
    title: "套餐配置",
    subtitle: "查看 Free、Plus、Pro、Business、Enterprise 的额度和能力边界。",
    action: "",
  },
  orders: {
    title: "订单中心",
    subtitle: "查看支付宝、微信支付等订单状态和支付归属。",
    action: "",
  },
  usage: {
    title: "Token 与成本",
    subtitle: "按账号查看 Token 使用、模型调用和估算成本。",
    action: "",
  },
  devices: {
    title: "设备绑定",
    subtitle: "查看桌面端和本地 Runtime 的设备绑定状态。",
    action: "",
  },
  logs: {
    title: "日志审计",
    subtitle: "查看错误日志、后台操作记录和异常账号处理痕迹。",
    action: "",
  },
};

function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatNumber(value = 0) {
  return Number(value || 0).toLocaleString("zh-CN");
}

function formatMoney(value = 0) {
  return `¥ ${Number(value || 0).toFixed(2)}`;
}

function shortTime(value = "") {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function badge(text, tone = "") {
  return `<span class="badge ${tone}">${escapeHtml(text)}</span>`;
}

function icon(name) {
  const paths = {
    overview: '<path d="M4 13h6V4H4v9Zm10 7h6V4h-6v16ZM4 20h6v-4H4v4Z"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    plans: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
    orders: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4H6Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    usage: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
    devices: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
    logs: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/>',
    cost: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M8 11h8"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">${paths[name] || paths.overview}</svg>`;
}

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (state.token) headers["x-admin-token"] = state.token;
  const response = await fetch(path, {
    ...options,
    headers,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed: ${response.status}`);
  return payload;
}

async function downloadAdminExport(section) {
  const headers = {};
  if (state.token) headers["x-admin-token"] = state.token;
  const response = await fetch(`/api/admin/export/${encodeURIComponent(section)}`, { headers });
  const text = await response.text();
  if (!response.ok) {
    let message = `导出失败：${response.status}`;
    try {
      message = JSON.parse(text).error || message;
    } catch {}
    throw new Error(message);
  }
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `lamboo-admin-${section}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function table(columns, rows, emptyText = "暂无数据") {
  if (!rows.length) return `<div class="empty">${escapeHtml(emptyText)}</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>${columns.map((col) => `<th>${escapeHtml(col.label)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              ${columns.map((col) => `<td>${col.render ? col.render(row) : escapeHtml(row[col.key])}</td>`).join("")}
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function panel(title, subtitle, body, options = {}) {
  return `
    <section class="panel ${options.className || ""}">
      <div class="panel-head">
        <div class="panel-title">
          ${options.icon ? `<span class="section-icon">${icon(options.icon)}</span>` : ""}
          <div>
            <h2>${escapeHtml(title)}</h2>
            ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}
          </div>
        </div>
        ${options.extra || ""}
      </div>
      ${body}
    </section>
  `;
}

function metricCard(label, value, note = "") {
  return `
    <article class="metric">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
      ${note ? `<small>${escapeHtml(note)}</small>` : ""}
    </article>
  `;
}

function renderChrome() {
  const meta = viewMeta[state.view] || viewMeta.overview;
  els.pageTitle.textContent = meta.title;
  els.pageSubtitle.textContent = meta.subtitle;
  els.pageKicker.textContent = "运营控制台";
  els.primaryAction.style.display = meta.action ? "" : "none";
  els.primaryAction.textContent = meta.action || "";
  [...els.sideNav.querySelectorAll("button[data-view]")].forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view);
  });
}

function renderMetrics(admin) {
  const overview = admin.overview || {};
  return `
    <section class="metric-grid">
      ${metricCard("用户总数", formatNumber(overview.userCount), `${formatNumber(overview.bannedUsers)} 个封禁账号`)}
      ${metricCard("累计收入", formatMoney(overview.paidAmountCny), "已支付订单汇总")}
      ${metricCard("Token 使用", formatNumber(overview.totalTokens), "本周期消耗")}
      ${metricCard("总成本", formatMoney(overview.totalCostCny || overview.estimatedModelCostCny), `模型 ${formatMoney(overview.estimatedModelCostCny)} / 任务 ${formatMoney(overview.taskCostCny)}`)}
      ${metricCard("毛利", formatMoney(overview.grossProfitCny), `${formatNumber(overview.grossMarginPercent)}% 毛利率`)}
      ${metricCard("绑定设备", formatNumber(overview.deviceCount), "桌面端与本地 Runtime")}
      ${metricCard("高成本任务", formatNumber(overview.highCostTaskCount), `${formatNumber(overview.highCostConfirmationCount)} 次确认`)}
    </section>
  `;
}

function userStatus(row) {
  if (row.banned) return badge("已封禁", "red");
  if (row.status === "authenticated") return badge("已登录", "green");
  if (row.status === "guest") return badge("访客", "amber");
  return badge(row.status || "正常", "green");
}

function orderStatus(row) {
  if (row.status === "paid") return badge("已支付", "green");
  if (row.status === "pending") return badge("待支付", "amber");
  return badge(row.status || "-", "red");
}

function renderUserTable(users) {
  return table([
    {
      label: "用户",
      render: (row) => `<strong>${escapeHtml(row.displayName)}</strong><br><span>${escapeHtml(row.email || "-")}</span>`,
    },
    { label: "账号 ID", render: (row) => `<code>${escapeHtml(row.accountId)}</code>` },
    { label: "状态", render: userStatus },
    { label: "套餐", render: (row) => badge(row.planLabel || row.plan, row.plan === "free" ? "amber" : "blue") },
    {
      label: "Token",
      render: (row) => `
        <div class="usage-bar">
          <span>${formatNumber(row.usedTokens)} / ${formatNumber(row.monthlyTokens)}</span>
          <div class="usage-bar-track"><div class="usage-bar-fill" style="width:${Math.min(100, Number(row.usagePercent || 0))}%"></div></div>
        </div>
      `,
    },
    { label: "收入", render: (row) => `${formatMoney(row.paidAmountCny)}<br><span>${formatNumber(row.orderCount)} 笔订单</span>` },
    { label: "模型成本", render: (row) => `${formatMoney(row.estimatedModelCostCny)}<br><span>${formatNumber(row.modelCallCount)} 次调用</span>` },
    { label: "设备", render: (row) => `${formatNumber(row.deviceCount)} 台` },
    {
      label: "操作",
      render: (row) => `
        <div class="row-actions">
          <button class="primary" data-action="adjust-plan" data-account="${escapeHtml(row.accountId)}">调整</button>
          <button data-action="grant" data-account="${escapeHtml(row.accountId)}">补额度</button>
          ${
            row.banned
              ? `<button data-action="unban" data-account="${escapeHtml(row.accountId)}">解封</button>`
              : `<button class="danger" data-action="ban" data-account="${escapeHtml(row.accountId)}">封禁</button>`
          }
        </div>
      `,
    },
  ], users, "暂无用户");
}

function renderCompactUserTable(users) {
  if (!users.length) return `<div class="empty">暂无用户</div>`;
  return `
    <div class="compact-list">
      ${users.map((row) => `
        <article class="compact-item">
          <div>
            <strong>${escapeHtml(row.displayName)}</strong>
            <span>${escapeHtml(row.email || "-")}</span>
          </div>
          <div class="compact-meta">
            ${userStatus(row)}
            ${badge(row.planLabel || row.plan, row.plan === "free" ? "amber" : "blue")}
            <span>${formatNumber(row.usedTokens)} / ${formatNumber(row.monthlyTokens)} Token</span>
            <strong>${formatMoney(row.paidAmountCny)}</strong>
          </div>
        </article>
      `).join("")}
    </div>
  `;
}

function featureChecked(plan, key) {
  return plan.features?.[key] ? "checked" : "";
}

function featureToggle(plan, key, label) {
  return `
    <label class="feature-toggle">
      <input type="checkbox" data-plan-feature="${escapeHtml(key)}" ${featureChecked(plan, key)} />
      <span>${escapeHtml(label)}</span>
    </label>
  `;
}

function renderPlanOptions(selected = "") {
  return (state.admin?.plans || []).map((plan) => `
    <option value="${escapeHtml(plan.id)}" ${plan.id === selected ? "selected" : ""}>
      ${escapeHtml(plan.label)} · ${formatNumber(plan.monthlyTokens)} Token / 月 · ${formatMoney(plan.amountCny)}
    </option>
  `).join("");
}

function renderPlanAdjustModal() {
  const modal = state.planAdjustModal;
  if (!modal || !state.admin) return "";
  const user = state.admin.users.find((item) => item.accountId === modal.accountId);
  if (!user) return "";
  return `
    <div class="admin-modal-backdrop" data-admin-modal-root>
      <section class="admin-modal">
        <div class="admin-modal-head">
          <div>
            <span class="page-kicker">套餐调整</span>
            <h2>${escapeHtml(user.displayName || user.email || user.accountId)}</h2>
            <p>${escapeHtml(user.email || user.accountId)}</p>
          </div>
          <button data-action="close-modal" aria-label="关闭">关闭</button>
        </div>
        <div class="admin-modal-body">
          <label class="field">
            <span>目标套餐</span>
            <select data-plan-adjust-select>
              ${renderPlanOptions(user.plan)}
            </select>
          </label>
          <p class="modal-note">保存后会立即更新该用户的套餐、月度 Token 额度和席位数，并写入后台审计日志。</p>
        </div>
        <div class="admin-modal-actions">
          <button data-action="close-modal">取消</button>
          <button class="primary" data-action="confirm-plan-adjust" data-account="${escapeHtml(user.accountId)}">保存调整</button>
        </div>
      </section>
    </div>
  `;
}

function renderOverlays() {
  document.querySelector("[data-admin-modal-root]")?.remove();
  const html = renderPlanAdjustModal();
  if (html) document.body.insertAdjacentHTML("beforeend", html);
}

function renderOverview(admin) {
  const recentUsers = [...admin.users].slice(0, 5);
  const recentOrders = [...admin.orders].slice(0, 6);
  const errors = [...admin.errorLogs].slice(0, 5);
  els.pageContent.innerHTML = `
    ${renderMetrics(admin)}
    ${renderWorkflowReliability()}
    <section class="grid-2">
      ${panel("用户与额度", "最近账号状态和 Token 使用", renderCompactUserTable(recentUsers), { icon: "users" })}
      ${panel("运营提醒", "订单、成本和异常需要优先关注", `
        <div class="panel-body">
          <ul class="insight-list">
            <li><span>已支付订单</span><strong>${formatNumber(admin.orders.filter((order) => order.status === "paid").length)} 笔</strong></li>
            <li><span>封禁账号</span><strong>${formatNumber(admin.overview.bannedUsers)} 个</strong></li>
            <li><span>模型调用</span><strong>${formatNumber(admin.modelCalls.length)} 次</strong></li>
            <li><span>失败日志</span><strong>${formatNumber(admin.errorLogs.length)} 条</strong></li>
          </ul>
        </div>
      `, { icon: "shield" })}
    </section>
    <section class="grid-2">
      ${panel("最近订单", "支付状态与客户归属", renderOrdersTable(recentOrders), { icon: "orders" })}
      ${panel("错误日志", "最近失败运行和需要排查的异常", renderLogsTable(errors), { icon: "logs" })}
    </section>
  `;
}

function renderWorkflowReliability() {
  const health = state.workflowHealth || {};
  const rootControl = health.rootControl || {};
  const workspaceOutbox = health.outbox || {};
  const rootOutbox = rootControl.outbox || {};
  const instances = Array.isArray(health.instances) ? health.instances : [];
  const activeInstances = instances.filter((instance) => instance.status === "active");
  const instanceRows = instances.length
    ? instances.map((instance) => {
      const tone = instance.status === "active" ? "green" : instance.status === "draining" ? "amber" : "red";
      const statusLabel = instance.status === "active" ? "运行中" : instance.status === "draining" ? "排空中" : "心跳失联";
      return `
        <article class="runtime-instance-row">
          <div>
            <strong>${escapeHtml(instance.instanceId || "未知实例")}</strong>
            <small>${escapeHtml(instance.role || "replica")} · ${escapeHtml(instance.hostname || "-")}</small>
          </div>
          <div>
            ${badge(statusLabel, tone)}
            <small>心跳 ${formatNumber(Math.round((instance.heartbeatAgeMs || 0) / 1000))} 秒前</small>
          </div>
        </article>
      `;
    }).join("")
    : '<div class="workflow-conflict-empty">尚未发现已注册的应用实例。</div>';
  const conflicts = Array.isArray(state.workflowConflicts) ? state.workflowConflicts : [];
  const statusTone = conflicts.length ? "red" : "green";
  const rows = conflicts.length
    ? conflicts.map((conflict) => `
      <article class="workflow-conflict-row">
        <div>
          <strong>${escapeHtml(conflict.scope === "root_control" ? "根控制面冲突" : `账户工作区冲突：${conflict.accountId || "未知账户"}`)}</strong>
          <p>${escapeHtml(conflict.errorMessage || conflict.errorCode || conflict.reason || "检测到并发版本冲突")}</p>
          <small>预期 revision ${escapeHtml(conflict.expectedRevision ?? "-")} · ${escapeHtml(shortTime(conflict.updatedAt || conflict.createdAt))}</small>
        </div>
        <div class="workflow-conflict-actions">
          <button data-action="resolve-workflow-conflict" data-resolution="keep_database" data-operation="${escapeHtml(conflict.operationId)}">保留数据库版本</button>
          <button class="danger" data-action="resolve-workflow-conflict" data-resolution="apply_local" data-operation="${escapeHtml(conflict.operationId)}">应用本地版本</button>
        </div>
      </article>
    `).join("")
    : '<div class="workflow-conflict-empty">当前没有待处理的数据版本冲突。</div>';
  return panel("数据一致性", "PostgreSQL 权威状态、持久写入队列和并发冲突", `
    <div class="workflow-reliability-summary">
      <span>${badge(rootControl.authoritative ? "根状态已托管" : "根状态待初始化", rootControl.authoritative ? "green" : "amber")}</span>
      <span>根 revision <strong>${formatNumber(rootControl.revision || 0)}</strong></span>
      <span>账户队列 <strong>${formatNumber(workspaceOutbox.pendingCount || 0)}</strong></span>
      <span>根队列 <strong>${formatNumber(rootOutbox.pendingCount || 0)}</strong></span>
      <span>运行实例 <strong>${formatNumber(activeInstances.length)} / ${formatNumber(instances.length)}</strong></span>
      <span>${badge(`${conflicts.length} 个冲突`, statusTone)}</span>
    </div>
    <div class="runtime-instance-list">${instanceRows}</div>
    <div class="workflow-conflict-list">${rows}</div>
  `, { icon: "shield" });
}

function renderUsers(admin) {
  const keyword = state.userSearch.trim().toLowerCase();
  const users = keyword
    ? admin.users.filter((user) => [
      user.displayName,
      user.email,
      user.accountId,
      user.workspaceName,
      user.plan,
    ].some((value) => String(value || "").toLowerCase().includes(keyword)))
    : admin.users;
  els.pageContent.innerHTML = `
    ${panel("用户列表", "管理套餐、额度、设备、封禁状态和付款记录", `
      <div class="toolbar">
        <div class="toolbar-left">
          <input id="userSearchInput" type="search" placeholder="搜索用户、邮箱、账号 ID" value="${escapeHtml(state.userSearch)}" />
        </div>
        <div class="toolbar-right">
          ${badge(`${formatNumber(users.length)} 个用户`, "blue")}
          <button data-export="users">导出 CSV</button>
        </div>
      </div>
      ${renderUserTable(users)}
    `, { icon: "users" })}
  `;
  document.getElementById("userSearchInput")?.addEventListener("input", (event) => {
    state.userSearch = event.target.value;
    renderUsers(state.admin);
  });
}

function renderPlans(admin) {
  els.pageContent.innerHTML = `
    <section class="plan-grid">
      ${admin.plans.map((plan) => `
        <article class="plan-card">
          <div>
            ${badge(plan.id, plan.id === "free" ? "amber" : "blue")}
            <h3>${escapeHtml(plan.label)}</h3>
          </div>
          <strong>${formatMoney(plan.amountCny)}</strong>
          <ul>
            <li>${formatNumber(plan.monthlyTokens)} Token / 月</li>
            <li>${formatNumber(plan.seats)} 个席位</li>
            <li>${plan.features.longRunningTasks ? "支持长期任务" : "基础任务"}</li>
            <li>${plan.features.privateDeployment ? "支持私有部署" : "标准部署"}</li>
            <li>${plan.features.enterpriseAudit ? "企业审计" : "基础审计"}</li>
          </ul>
        </article>
      `).join("")}
    </section>
  `;
}

function renderPlans(admin) {
  els.pageContent.innerHTML = `
    <section class="plan-grid editable-plan-grid">
      ${admin.plans.map((plan) => `
        <article class="plan-card plan-config-card" data-plan-card="${escapeHtml(plan.id)}">
          <div class="plan-card-head">
            <div>
              ${badge(plan.id, plan.id === "free" ? "amber" : "blue")}
              <input data-plan-field="label" value="${escapeHtml(plan.label)}" aria-label="套餐名称" />
            </div>
            <strong>${formatMoney(plan.amountCny)}</strong>
          </div>
          <div class="plan-form-grid">
            <label class="field">
              <span>月费（元）</span>
              <input type="number" min="0" step="0.01" data-plan-field="amountCny" value="${escapeHtml(plan.amountCny)}" />
            </label>
            <label class="field">
              <span>Token / 月</span>
              <input type="number" min="0" step="1000" data-plan-field="monthlyTokens" value="${escapeHtml(plan.monthlyTokens)}" />
            </label>
            <label class="field">
              <span>席位数</span>
              <input type="number" min="1" step="1" data-plan-field="seats" value="${escapeHtml(plan.seats)}" />
            </label>
            <label class="field">
              <span>电脑端设备</span>
              <input type="number" min="0" step="1" data-plan-field="desktopDeviceLimit" value="${escapeHtml(plan.desktopDeviceLimit ?? 1)}" />
            </label>
            <label class="field">
              <span>手机端设备</span>
              <input type="number" min="0" step="1" data-plan-field="mobileDeviceLimit" value="${escapeHtml(plan.mobileDeviceLimit ?? 1)}" />
            </label>
          </div>
          <div class="feature-list">
            ${featureToggle(plan, "localRuntime", "本地 Runtime")}
            ${featureToggle(plan, "longRunningTasks", "长期任务")}
            ${featureToggle(plan, "enterpriseAudit", "企业审计")}
            ${featureToggle(plan, "byok", "自带模型 Key")}
            ${featureToggle(plan, "privateDeployment", "私有化部署")}
          </div>
          <button class="primary" data-action="save-plan" data-plan="${escapeHtml(plan.id)}">保存套餐</button>
        </article>
      `).join("")}
    </section>
  `;
}

function renderOrdersTable(rows) {
  return table([
    { label: "订单", render: (row) => `<code>${escapeHtml(row.id)}</code>` },
    { label: "用户", render: (row) => `${escapeHtml(row.customerName || "-")}<br><span>${escapeHtml(row.customerEmail || "-")}</span>` },
    { label: "渠道", key: "provider" },
    { label: "套餐", key: "plan" },
    { label: "金额", render: (row) => formatMoney(row.amountCny) },
    { label: "状态", render: orderStatus },
    { label: "支付时间", render: (row) => shortTime(row.paidAt) },
  ], rows, "暂无订单");
}

function renderOrders(admin) {
  els.pageContent.innerHTML = panel("订单列表", "查看支付渠道、支付状态、套餐和客户归属", renderOrdersTable(admin.orders), {
    icon: "orders",
    extra: `${badge(`${formatNumber(admin.orders.length)} 笔订单`, "blue")} <button data-export="orders">导出 CSV</button>`,
  });
}

function renderUsage(admin) {
  els.pageContent.innerHTML = `
    <section class="grid-2">
      ${panel("Token 使用记录", "按任务和账号追踪额度消耗", table([
        { label: "账号", render: (row) => `<code>${escapeHtml(row.accountId || "-")}</code>` },
        { label: "原因", key: "reason" },
        { label: "Token", render: (row) => formatNumber(row.tokens) },
        { label: "Mission", render: (row) => `<code>${escapeHtml(row.missionId || "-")}</code>` },
        { label: "时间", render: (row) => shortTime(row.createdAt) },
      ], admin.tokenUsage.events || [], "暂无 Token 记录"), { icon: "usage", extra: '<button data-export="tokenUsage">导出 CSV</button>' })}
      ${panel("模型调用成本", "按模型供应商估算成本", table([
        { label: "账号", render: (row) => `<code>${escapeHtml(row.accountId || "-")}</code>` },
        { label: "模型", render: (row) => `${escapeHtml(row.provider || "-")}<br><span>${escapeHtml(row.model || "-")}</span>` },
        { label: "调用", key: "label" },
        { label: "Token", render: (row) => formatNumber(row.tokens) },
        { label: "成本", render: (row) => formatMoney(row.estimatedCostCny) },
        { label: "时间", render: (row) => shortTime(row.createdAt) },
      ], admin.modelCalls || [], "暂无模型调用"), { icon: "cost", extra: '<button data-export="modelCalls">导出 CSV</button>' })}
    </section>
    ${panel("高成本任务记录", "视频、长文档、应用生成等高成本任务", table([
      { label: "任务", render: (row) => `<strong>${escapeHtml(row.label || row.taskType)}</strong><br><span>${escapeHtml(row.taskType || "-")}</span>` },
      { label: "账号", render: (row) => `<code>${escapeHtml(row.accountId || "-")}</code>` },
      { label: "Skill", render: (row) => `<code>${escapeHtml(row.skillId || "-")}</code>` },
      { label: "成本", render: (row) => `${formatMoney(row.actualCostCny || row.estimatedCostCny)}<br><span>预估 ${formatMoney(row.estimatedCostCny)}</span>` },
      { label: "状态", render: (row) => badge(row.status || "recorded", row.status === "completed" ? "green" : "amber") },
      { label: "高成本", render: (row) => row.highCost?.required ? badge("需要确认", "amber") : badge("正常", "green") },
      { label: "时间", render: (row) => shortTime(row.createdAt) },
    ], admin.costControl?.records || [], "暂无任务成本记录"), { icon: "cost", extra: '<button data-export="costControl">导出 CSV</button>' })}
  `;
}

function renderDevices(admin) {
  els.pageContent.innerHTML = panel("设备绑定列表", "查看每个账号绑定的桌面端、本地 Runtime 和最近在线时间", table([
    { label: "用户", key: "user" },
    { label: "账号", render: (row) => `<code>${escapeHtml(row.accountId || "-")}</code>` },
    { label: "设备", render: (row) => `<strong>${escapeHtml(row.name)}</strong><br><code>${escapeHtml(row.id)}</code>` },
    { label: "运行环境", render: (row) => `${escapeHtml(row.platform || "-")} / ${escapeHtml(row.runtime || "-")}` },
    { label: "状态", render: (row) => badge(row.status, row.status === "active" ? "green" : "amber") },
    { label: "绑定时间", render: (row) => shortTime(row.boundAt) },
    { label: "最近在线", render: (row) => shortTime(row.lastSeenAt) },
    {
      label: "操作",
      render: (row) => row.status === "revoked"
        ? badge("已撤销", "amber")
        : `<button class="danger" data-action="revoke-device" data-account="${escapeHtml(row.accountId)}" data-device="${escapeHtml(row.id)}">撤销设备</button>`,
    },
  ], admin.devices || [], "暂无设备"), {
    icon: "devices",
    extra: `${badge(`${formatNumber((admin.devices || []).length)} 台设备`, "blue")} <button data-export="devices">导出 CSV</button>`,
  });
}

function renderLogsTable(rows) {
  return table([
    { label: "来源", key: "source" },
    { label: "账号", render: (row) => `<code>${escapeHtml(row.accountId || "-")}</code>` },
    { label: "状态", render: (row) => badge(row.status || "failed", "red") },
    { label: "信息", key: "message" },
    { label: "时间", render: (row) => shortTime(row.createdAt) },
  ], rows, "暂无错误日志");
}

function renderLogs(admin) {
  els.pageContent.innerHTML = `
    <section class="grid-2">
      ${panel("错误日志", "Agent、工具、监控任务的失败记录", renderLogsTable(admin.errorLogs || []), { icon: "logs", extra: '<button data-export="errorLogs">导出 CSV</button>' })}
      ${panel("后台操作审计", "运营者开通套餐、补额度、封禁等操作记录", table([
        { label: "动作", key: "action" },
        { label: "账号", render: (row) => `<code>${escapeHtml(row.accountId || "-")}</code>` },
        { label: "详情", render: (row) => `<code>${escapeHtml(JSON.stringify(row.detail || {}))}</code>` },
        { label: "时间", render: (row) => shortTime(row.createdAt) },
      ], admin.auditEvents || [], "暂无审计记录"), { icon: "shield", extra: '<button data-export="auditEvents">导出 CSV</button>' })}
    </section>
  `;
}

function render() {
  renderChrome();
  if (!state.admin) {
    renderOverlays();
    return;
  }
  els.sidebarStatus.textContent = "已连接";
  els.status.textContent = `后台数据已同步：${new Date(state.admin.generatedAt).toLocaleString("zh-CN")}`;
  if (state.view === "users") renderUsers(state.admin);
  else if (state.view === "plans") renderPlans(state.admin);
  else if (state.view === "orders") renderOrders(state.admin);
  else if (state.view === "usage") renderUsage(state.admin);
  else if (state.view === "devices") renderDevices(state.admin);
  else if (state.view === "logs") renderLogs(state.admin);
  else renderOverview(state.admin);
  renderOverlays();
}

async function loadDashboard() {
  els.status.textContent = "正在加载后台数据...";
  els.sidebarStatus.textContent = "连接中";
  try {
    const [payload, workflowHealth, workflowConflicts] = await Promise.all([
      api("/api/admin/dashboard"),
      api("/api/admin/workflow-health"),
      api("/api/admin/workflow-conflicts"),
    ]);
    state.admin = payload.admin || payload;
    state.workflowHealth = workflowHealth || null;
    state.workflowConflicts = Array.isArray(workflowConflicts?.conflicts) ? workflowConflicts.conflicts : [];
    if (!state.admin?.generatedAt || !state.admin?.overview) {
      throw new Error("后台数据格式不完整");
    }
    render();
  } catch (error) {
    els.sidebarStatus.textContent = "连接失败";
    els.status.textContent = `加载失败：${error.message}`;
  }
}

async function createUser() {
  const email = prompt("客户邮箱", "customer@example.com");
  if (email === null) return;
  const displayName = prompt("客户名称", email.split("@")[0] || "客户");
  if (displayName === null) return;
  const workspaceName = prompt("企业/工作空间名称", `${displayName || "客户"} 工作空间`);
  if (workspaceName === null) return;
  await api("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email: email.trim(),
      displayName: displayName.trim(),
      workspaceName: workspaceName.trim(),
      plan: "free",
    }),
  });
  state.view = "users";
  location.hash = "#users";
  await loadDashboard();
}

function readPlanCardPayload(card) {
  const field = (name) => card.querySelector(`[data-plan-field="${name}"]`)?.value;
  const feature = (name) => Boolean(card.querySelector(`[data-plan-feature="${name}"]`)?.checked);
  return {
    label: String(field("label") || "").trim(),
    amountCny: Number(field("amountCny") || 0),
    monthlyTokens: Number(field("monthlyTokens") || 0),
    seats: Number(field("seats") || 1),
    desktopDeviceLimit: Number(field("desktopDeviceLimit") || 0),
    mobileDeviceLimit: Number(field("mobileDeviceLimit") || 0),
    currency: "cny",
    features: {
      localRuntime: feature("localRuntime"),
      longRunningTasks: feature("longRunningTasks"),
      enterpriseAudit: feature("enterpriseAudit"),
      byok: feature("byok"),
      privateDeployment: feature("privateDeployment"),
    },
  };
}

async function savePlanConfig(button) {
  const planId = button.dataset.plan;
  const card = button.closest("[data-plan-card]");
  if (!planId || !card) return;
  await api(`/api/admin/plans/${encodeURIComponent(planId)}`, {
    method: "POST",
    body: JSON.stringify(readPlanCardPayload(card)),
  });
  els.status.textContent = "套餐配置已保存。";
  await loadDashboard();
}

async function confirmPlanAdjust(button) {
  const accountId = button.dataset.account;
  const selectedPlan = document.querySelector("[data-plan-adjust-select]")?.value;
  if (!accountId || !selectedPlan) return;
  await api(`/api/admin/users/${encodeURIComponent(accountId)}/plan`, {
    method: "POST",
    body: JSON.stringify({ plan: selectedPlan }),
  });
  state.planAdjustModal = null;
  els.status.textContent = "用户套餐已调整。";
  await loadDashboard();
}

async function handleAction(event) {
  const navButton = event.target.closest("button[data-view]");
  if (navButton) {
    state.view = navButton.dataset.view;
    location.hash = `#${state.view}`;
    render();
    return;
  }
  const exportButton = event.target.closest("button[data-export]");
  if (exportButton) {
    try {
      await downloadAdminExport(exportButton.dataset.export);
      els.status.textContent = "导出已开始下载。";
    } catch (error) {
      els.status.textContent = `导出失败：${error.message}`;
    }
    return;
  }
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const accountId = button.dataset.account;
  const action = button.dataset.action;
  try {
    if (action === "close-modal") {
      state.planAdjustModal = null;
      render();
      return;
    }
    if (action === "adjust-plan") {
      state.planAdjustModal = { accountId };
      render();
      return;
    }
    if (action === "confirm-plan-adjust") {
      await confirmPlanAdjust(button);
      return;
    }
    if (action === "save-plan") {
      await savePlanConfig(button);
      return;
    }
    if (action === "resolve-workflow-conflict") {
      const operationId = button.dataset.operation;
      const resolution = button.dataset.resolution;
      if (!operationId || !resolution) return;
      const warning = resolution === "apply_local"
        ? "确认使用本机暂存版本覆盖当前数据库版本？该操作会创建新的 revision。"
        : "确认丢弃本机暂存版本，并恢复数据库中的权威版本？";
      if (!confirm(warning)) return;
      await api(`/api/admin/workflow-conflicts/${encodeURIComponent(operationId)}/resolve`, {
        method: "POST",
        body: JSON.stringify({ action: resolution }),
      });
      els.status.textContent = "数据冲突已处理。";
      await loadDashboard();
      return;
    }
    if (action === "set-pro") {
      await api(`/api/admin/users/${encodeURIComponent(accountId)}/plan`, {
        method: "POST",
        body: JSON.stringify({ plan: "pro" }),
      });
    }
    if (action === "grant") {
      const raw = prompt("补多少 Token？", "100000");
      if (!raw) return;
      await api(`/api/admin/users/${encodeURIComponent(accountId)}/tokens`, {
        method: "POST",
        body: JSON.stringify({ tokens: Number(raw), reason: "manual_admin_topup" }),
      });
    }
    if (action === "ban") {
      const reason = prompt("封禁原因", "abnormal_usage");
      if (reason === null) return;
      await api(`/api/admin/users/${encodeURIComponent(accountId)}/ban`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    }
    if (action === "unban") {
      await api(`/api/admin/users/${encodeURIComponent(accountId)}/unban`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    }
    if (action === "revoke-device") {
      const deviceId = button.dataset.device;
      const reason = prompt("撤销原因", "device_lost_or_replaced");
      if (reason === null) return;
      await api(`/api/admin/users/${encodeURIComponent(accountId)}/devices/${encodeURIComponent(deviceId)}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    }
    await loadDashboard();
  } catch (error) {
    els.status.textContent = `操作失败：${error.message}`;
  }
}

function mountIcons() {
  document.querySelectorAll("[data-icon]").forEach((node) => {
    node.innerHTML = icon(node.dataset.icon);
  });
}

els.tokenInput.value = state.token;
els.saveToken.addEventListener("click", () => {
  state.token = els.tokenInput.value.trim();
  localStorage.setItem("lamboo_admin_token", state.token);
  loadDashboard();
});
els.refresh.addEventListener("click", loadDashboard);
els.primaryAction.addEventListener("click", () => {
  createUser().catch((error) => {
    els.status.textContent = `创建用户失败：${error.message}`;
  });
});
document.addEventListener("click", handleAction);
window.addEventListener("hashchange", () => {
  state.view = location.hash.replace("#", "") || "overview";
  render();
});
mountIcons();
renderChrome();
loadDashboard();
