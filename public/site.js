(function () {
  const header = document.querySelector(".site-header");
  const menuButton = document.querySelector("[data-menu-toggle]");
  let loginModal = null;
  let loginStep = "email";
  let loginChallenge = null;
  let loginEmail = "";

  if (menuButton && header) {
    menuButton.addEventListener("click", () => {
      const isOpen = header.classList.toggle("nav-open");
      document.body.classList.toggle("menu-open", isOpen);
      menuButton.setAttribute("aria-label", isOpen ? "关闭导航" : "打开导航");
    });
  }

  document.querySelectorAll(".main-nav a, .header-actions a, .header-actions button").forEach((link) => {
    link.addEventListener("click", () => {
      if (!header) return;
      header.classList.remove("nav-open");
      document.body.classList.remove("menu-open");
      if (menuButton) menuButton.setAttribute("aria-label", "打开导航");
    });
  });

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function setLoginStatus(message, type) {
    const status = loginModal?.querySelector("[data-site-login-status]");
    if (!status) return;
    status.textContent = message || "";
    status.className = `site-login-status${type ? ` ${type}` : ""}`;
  }

  function setLoginBusy(isBusy) {
    loginModal?.querySelectorAll("button, input").forEach((node) => {
      if (node.matches("[data-site-login-close], [data-site-login-cancel]")) {
        node.disabled = false;
        return;
      }
      node.disabled = Boolean(isBusy);
    });
  }

  async function postJson(url, body) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || "请求失败");
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  function renderLoginModal() {
    const isCodeStep = loginStep === "code";
    const title = isCodeStep ? "输入验证码" : "登录 lamboo";
    const intro = isCodeStep
      ? `验证码已发送到 ${escapeHtml(loginEmail)}，请在 10 分钟内完成登录。`
      : "使用邮箱登录，套餐、额度和设备授权会同步到桌面端。";
    return `
      <div class="site-login-backdrop" data-site-login-backdrop>
        <article class="site-login-modal" role="dialog" aria-modal="true" aria-label="${title}">
          <button class="site-login-close" type="button" data-site-login-close aria-label="关闭">×</button>
          <h2>${title}</h2>
          <p>${intro}</p>
          <label class="site-login-field">
            <span>邮箱</span>
            <input type="email" data-site-login-email value="${escapeHtml(loginEmail)}" placeholder="name@company.com" ${isCodeStep ? "readonly" : ""} />
          </label>
          ${isCodeStep ? `
            <label class="site-login-field">
              <span>验证码</span>
              <input type="text" inputmode="numeric" maxlength="6" data-site-login-code placeholder="6 位验证码" />
            </label>
          ` : ""}
          <div class="site-login-status" data-site-login-status></div>
          <div class="site-login-actions">
            <button type="button" data-site-login-cancel>取消</button>
            <button type="button" data-site-login-submit>${isCodeStep ? "完成登录" : "发送验证码"}</button>
          </div>
        </article>
      </div>
    `;
  }

  function closeLoginModal() {
    loginModal?.remove();
    loginModal = null;
    document.body.classList.remove("site-login-open");
  }

  function openLoginModal() {
    closeLoginModal();
    loginStep = "email";
    loginChallenge = null;
    document.body.insertAdjacentHTML("beforeend", renderLoginModal());
    loginModal = document.querySelector(".site-login-backdrop");
    document.body.classList.add("site-login-open");
    loginModal?.querySelector("[data-site-login-email]")?.focus();
  }

  function rerenderLoginModal() {
    closeLoginModal();
    document.body.insertAdjacentHTML("beforeend", renderLoginModal());
    loginModal = document.querySelector(".site-login-backdrop");
    document.body.classList.add("site-login-open");
    const focusTarget = loginStep === "code"
      ? loginModal?.querySelector("[data-site-login-code]")
      : loginModal?.querySelector("[data-site-login-email]");
    focusTarget?.focus();
  }

  async function handleLoginSubmit() {
    if (!loginModal) return;
    setLoginStatus("", "");
    if (loginStep === "email") {
      const email = loginModal.querySelector("[data-site-login-email]")?.value?.trim() || "";
      if (!email) {
        setLoginStatus("请输入邮箱。", "error");
        return;
      }
      setLoginBusy(true);
      try {
        const result = await postJson("/api/auth/request-code", { email });
        loginEmail = email;
        loginChallenge = result.challenge || null;
        loginStep = "code";
        rerenderLoginModal();
        setLoginStatus("验证码已发送，请查看邮箱。", "success");
      } catch (error) {
        const code = error.payload?.code;
        const missing = error.payload?.details?.missing;
        const suffix = Array.isArray(missing) && missing.length ? `缺少配置：${missing.join("、")}` : "";
        setLoginStatus(code === "AUTH_EMAIL_NOT_CONFIGURED"
          ? `登录邮箱服务还未配置，暂时不能发送验证码。${suffix}`
          : (error.message || "验证码发送失败。"), "error");
      } finally {
        setLoginBusy(false);
      }
      return;
    }

    const codeValue = loginModal.querySelector("[data-site-login-code]")?.value?.trim() || "";
    if (!codeValue) {
      setLoginStatus("请输入验证码。", "error");
      return;
    }
    setLoginBusy(true);
    try {
      await postJson("/api/auth/verify-code", {
        email: loginEmail,
        code: codeValue,
        challengeId: loginChallenge?.id || loginChallenge?.challengeId || loginChallenge?.token,
      });
      setLoginStatus("登录成功。", "success");
      window.setTimeout(closeLoginModal, 650);
    } catch (error) {
      setLoginStatus(error.message || "验证码校验失败。", "error");
    } finally {
      setLoginBusy(false);
    }
  }

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-open-site-login]")) {
      event.preventDefault();
      openLoginModal();
      return;
    }
    if (target.closest("[data-site-login-close], [data-site-login-cancel]")) {
      closeLoginModal();
      return;
    }
    if (target.matches("[data-site-login-backdrop]")) {
      closeLoginModal();
      return;
    }
    if (target.closest("[data-site-login-submit]")) {
      handleLoginSubmit();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && loginModal) closeLoginModal();
    if (event.key === "Enter" && loginModal && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      handleLoginSubmit();
    }
  });
})();
