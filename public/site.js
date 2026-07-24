(function () {
  const header = document.querySelector(".site-header");
  const menuButton = document.querySelector("[data-menu-toggle]");

  if (menuButton && header) {
    menuButton.addEventListener("click", () => {
      const isOpen = header.classList.toggle("nav-open");
      document.body.classList.toggle("menu-open", isOpen);
      menuButton.setAttribute("aria-label", isOpen ? "关闭导航" : "打开导航");
    });
  }

  document.querySelectorAll(".main-nav a, .header-actions a, .header-actions button").forEach((item) => {
    item.addEventListener("click", () => {
      if (!header) return;
      header.classList.remove("nav-open");
      document.body.classList.remove("menu-open");
      if (menuButton) menuButton.setAttribute("aria-label", "打开导航");
    });
  });

  const sections = Array.from(document.querySelectorAll("main section[id]"));
  const navLinks = Array.from(document.querySelectorAll(".main-nav a[href^='#']"));

  if ("IntersectionObserver" in window && sections.length && navLinks.length) {
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      const id = visible.target.getAttribute("id");
      navLinks.forEach((link) => {
        link.classList.toggle("active", link.getAttribute("href") === `#${id}`);
      });
    }, { rootMargin: "-18% 0px -62% 0px", threshold: [0.12, 0.28, 0.5] });

    sections.forEach((section) => observer.observe(section));
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function buildClientDevicePayload() {
    const nav = typeof navigator === "undefined" ? {} : navigator;
    const scr = typeof screen === "undefined" ? {} : screen;
    const timezone = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch {
        return "";
      }
    })();
    const raw = [
      nav.userAgent || "browser",
      nav.platform || "",
      scr.width || "",
      scr.height || "",
      timezone,
    ].join("|");
    let hash = 0;
    for (let index = 0; index < raw.length; index += 1) {
      hash = ((hash << 5) - hash + raw.charCodeAt(index)) | 0;
    }
    return {
      deviceId: `web_${Math.abs(hash).toString(36)}`,
      deviceName: nav.platform ? `Web ${nav.platform}` : "Web Browser",
      devicePlatform: nav.platform || "browser",
      deviceRuntime: "browser",
    };
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString("zh-CN");
  }

  function planTitle(plan) {
    const titles = {
      free: "免费体验",
      plus: "轻量试点",
      pro: "真实业务上线",
      business: "团队运营版",
      enterprise: "企业专属版",
    };
    return titles[String(plan.id || "").toLowerCase()] || plan.label || "套餐";
  }

  function formatPlanPrice(plan) {
    const amount = Number(plan.amountCny || 0);
    if (String(plan.id || "").toLowerCase() === "enterprise" && amount <= 0) {
      return "联系<span>/开通</span>";
    }
    return `¥${amount.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}<span>/月</span>`;
  }

  function renderPricing(plans) {
    const grid = document.querySelector("[data-pricing-grid]");
    if (!grid || !Array.isArray(plans) || !plans.length) return;
    grid.innerHTML = plans.map((plan) => {
      const featured = plan.featured || plan.id === "pro";
      const features = Array.isArray(plan.features) && plan.features.length
        ? plan.features
        : [
          `${formatNumber(plan.monthlyTokens)} Token / 月`,
          `${formatNumber(plan.seats || 1)} 个席位`,
          "按需开通对应能力",
        ];
      return `
        <article class="${featured ? "featured-plan" : ""}">
          <span class="plan-tag">${escapeHtml(plan.label || plan.id)}</span>
          <h3>${escapeHtml(planTitle(plan))}</h3>
          <strong>${formatPlanPrice(plan)}</strong>
          <ul>
            ${features.map((feature) => `<li>${escapeHtml(feature)}</li>`).join("")}
          </ul>
          <a href="${escapeHtml(plan.ctaHref || "/app")}" class="button ${featured ? "button-primary" : "button-secondary"}">${escapeHtml(plan.ctaLabel || "查看套餐")}</a>
        </article>
      `;
    }).join("");
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      ...options,
    });
    const text = await response.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { raw: text };
    }
    if (!response.ok) {
      const error = new Error(payload.error || `请求失败：${response.status}`);
      error.status = response.status;
      error.code = payload.code;
      error.details = payload.details;
      throw error;
    }
    return payload;
  }

  function resolveWorkbenchUrl() {
    const hostname = window.location.hostname.toLowerCase();
    return hostname === "lamboo.work" || hostname.endsWith(".lamboo.work")
      ? "https://app.lamboo.work/"
      : "/app";
  }

  async function enterWorkbench() {
    try {
      await api("/api/auth/share-session", {
        method: "POST",
        body: JSON.stringify({}),
      });
    } catch (error) {
      if (error.status !== 401) {
        console.warn("Unable to share the current website session with the workbench.", error);
      }
    }
    window.location.assign(resolveWorkbenchUrl());
  }

  let loginState = {
    open: false,
    step: "email",
    email: "",
    challengeId: "",
    emailMasked: "",
    busy: false,
    notice: "",
    noticeType: "",
  };

  function setLoginState(patch) {
    loginState = { ...loginState, ...patch };
    renderLoginModal();
  }

  function closeLoginModal() {
    const modal = document.querySelector("[data-site-login-modal]");
    if (modal) modal.remove();
    loginState = { ...loginState, open: false, busy: false };
  }

  function renderLoginModal() {
    document.querySelector("[data-site-login-modal]")?.remove();
    if (!loginState.open) return;

    const isCodeStep = loginState.step === "code";
    const backdrop = document.createElement("div");
    backdrop.className = "site-login-backdrop";
    backdrop.dataset.siteLoginModal = "true";
    backdrop.innerHTML = `
      <article class="site-login-modal" role="dialog" aria-modal="true" aria-label="登录 lamboo">
        <button class="site-login-close" type="button" data-login-close aria-label="关闭">×</button>
        <h2>登录 lamboo</h2>
        <p>使用邮箱验证码登录，同步套餐、额度和设备授权。</p>
        <label class="site-login-field">
          <span>邮箱地址</span>
          <input id="siteLoginEmail" type="email" autocomplete="email" value="${escapeHtml(loginState.email)}" placeholder="name@company.com" ${isCodeStep ? "readonly" : ""} />
        </label>
        ${isCodeStep ? `
          <label class="site-login-field">
            <span>验证码</span>
            <input id="siteLoginCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码" />
          </label>
          <div class="site-login-status ${escapeHtml(loginState.noticeType)}">${escapeHtml(loginState.notice || `验证码已发送至 ${loginState.emailMasked || loginState.email}`)}</div>
        ` : `
          <div class="site-login-status ${escapeHtml(loginState.noticeType)}">${escapeHtml(loginState.notice || "系统会向该邮箱发送一次性验证码。")}</div>
        `}
        <div class="site-login-actions">
          <button type="button" data-login-close>取消</button>
          ${isCodeStep
            ? `<button type="button" data-login-verify ${loginState.busy ? "disabled" : ""}>完成登录</button>`
            : `<button type="button" data-login-send ${loginState.busy ? "disabled" : ""}>发送验证码</button>`}
        </div>
      </article>
    `;
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => {
      const target = isCodeStep ? document.getElementById("siteLoginCode") : document.getElementById("siteLoginEmail");
      target?.focus();
    });
  }

  document.addEventListener("click", async (event) => {
    const openButton = event.target.closest("[data-login-open]");
    if (openButton) {
      event.preventDefault();
      setLoginState({ open: true, step: "email", notice: "", noticeType: "", busy: false });
      return;
    }

    if (event.target.closest("[data-workbench-link]")) {
      event.preventDefault();
      await enterWorkbench();
      return;
    }

    if (event.target.closest("[data-login-close]")) {
      closeLoginModal();
      return;
    }

    const backdrop = event.target.closest("[data-site-login-modal]");
    if (backdrop && event.target === backdrop) {
      closeLoginModal();
      return;
    }

    if (event.target.closest("[data-login-send]")) {
      const email = document.getElementById("siteLoginEmail")?.value?.trim() || "";
      if (!email) {
        setLoginState({ notice: "请先填写邮箱地址。", noticeType: "error" });
        return;
      }
      setLoginState({ email, busy: true, notice: "正在发送验证码...", noticeType: "" });
      try {
        const result = await api("/api/auth/request-code", {
          method: "POST",
          body: JSON.stringify({ email }),
        });
        setLoginState({
          step: "code",
          email,
          challengeId: result.challenge?.id || "",
          emailMasked: result.challenge?.emailMasked || email,
          busy: false,
          notice: "验证码已发送，请检查邮箱。",
          noticeType: "success",
        });
      } catch (error) {
        const missing = error.details?.missing?.length ? ` 缺少配置：${error.details.missing.join(", ")}` : "";
        setLoginState({
          step: "email",
          email,
          busy: false,
          notice: `${error.message || "验证码发送失败。"}${missing}`,
          noticeType: "error",
        });
      }
      return;
    }

    if (event.target.closest("[data-login-verify]")) {
      const code = document.getElementById("siteLoginCode")?.value?.trim() || "";
      if (!code) {
        setLoginState({ notice: "请输入验证码。", noticeType: "error" });
        return;
      }
      setLoginState({ busy: true, notice: "正在验证登录...", noticeType: "" });
      try {
        await api("/api/auth/verify-code", {
          method: "POST",
          body: JSON.stringify({ challengeId: loginState.challengeId, code, device: buildClientDevicePayload() }),
        });
        setLoginState({ busy: false, notice: "登录成功，正在进入工作台。", noticeType: "success" });
        await enterWorkbench();
      } catch (error) {
        setLoginState({ busy: false, notice: error.message || "验证码验证失败。", noticeType: "error" });
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    if (!loginState.open || event.key !== "Enter") return;
    const action = loginState.step === "code" ? "[data-login-verify]" : "[data-login-send]";
    document.querySelector(action)?.click();
  });

  fetch("/api/public/pricing", { headers: { Accept: "application/json" } })
    .then((response) => response.ok ? response.json() : null)
    .then((payload) => renderPricing(payload?.pricing?.plans))
    .catch(() => {});
})();
