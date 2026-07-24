(function initializeCeoAnimation(global) {
  "use strict";

  const validStates = Object.freeze(["idle", "thinking", "working", "reviewing", "blocked", "done"]);
  const defaultStateIndices = Object.freeze({ idle: 0, thinking: 1, working: 2, reviewing: 3, blocked: 4, done: 5 });
  const atlasStates = Object.freeze({ idle: "idle", thinking: "thinking", working: "typing", reviewing: "reviewing", blocked: "blocked", done: "done" });
  let activeController = null;

  function normalizeState(value) {
    const state = String(value || "idle").toLowerCase();
    return validStates.includes(state) ? state : "idle";
  }

  function positiveInteger(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
  }

  function normalizeContract(value) {
    if (!value || value.schemaVersion !== "lamboo.ceo-rive.v1") throw new Error("unsupported-contract");
    const states = {};
    for (const state of validStates) {
      const index = Number(value.states?.[state]);
      if (!Number.isInteger(index) || index < 0) throw new Error(`invalid-state-${state}`);
      states[state] = index;
    }
    const contract = {
      schemaVersion: value.schemaVersion,
      enabled: value.enabled === true,
      source: String(value.source || "").trim(),
      artboard: String(value.artboard || "").trim(),
      stateMachine: String(value.stateMachine || "").trim(),
      inputs: {
        state: String(value.inputs?.state || "state").trim(),
        active: String(value.inputs?.active || "active").trim(),
      },
      states,
      loadTimeoutMs: positiveInteger(value.loadTimeoutMs, 8000),
      fallbackContract: String(value.fallbackContract || "lamboo.office-character-atlas.v4"),
      authoringStatus: String(value.authoringStatus || "unknown"),
    };
    if (contract.enabled && (!contract.source || !contract.artboard || !contract.stateMachine || !contract.inputs.state)) {
      throw new Error("incomplete-enabled-contract");
    }
    return contract;
  }

  class CeoAnimationController {
    constructor(host) {
      this.host = host;
      this.canvas = host?.querySelector("[data-ceo-rive-canvas]") || null;
      this.fallback = host?.querySelector("[data-ceo-frame-fallback]") || null;
      this.state = normalizeState(host?.dataset.ceoAnimationState);
      this.rive = null;
      this.riveInputs = [];
      this.resizeObserver = null;
      this.loadTimer = null;
      this.generation = 0;
      this.mode = "role-atlas";
      this.contract = null;
      this.contractStatus = "idle";
      this.fallbackReason = "not-mounted";
    }

    mount() {
      const contractUrl = String(this.host?.dataset.ceoRiveContract || "").trim();
      this.showFallback(contractUrl ? "loading-contract" : "contract-not-configured");
      if (!contractUrl || typeof global.fetch !== "function") return;
      const generation = ++this.generation;
      this.contractStatus = "loading";
      global.fetch(contractUrl, { cache: "no-cache", headers: { Accept: "application/json" } })
        .then((response) => {
          if (!response.ok) throw new Error(`contract-http-${response.status}`);
          return response.json();
        })
        .then((value) => {
          if (generation !== this.generation) return;
          this.contract = normalizeContract(value);
          this.contractStatus = "ready";
          if (!this.contract.enabled) {
            this.showFallback("asset-not-published");
            return;
          }
          this.mountRive(generation);
        })
        .catch((error) => {
          if (generation !== this.generation) return;
          this.contractStatus = "error";
          this.showFallback(String(error?.message || "contract-load-error"));
        });
    }

    mountRive(generation) {
      const Rive = global.rive?.Rive;
      if (!Rive || !this.canvas || !this.contract?.source) {
        this.showFallback(!Rive ? "runtime-unavailable" : "canvas-unavailable");
        return;
      }
      this.clearLoadTimer();
      this.loadTimer = global.setTimeout(() => {
        if (generation === this.generation && this.mode !== "rive") this.showFallback("rive-load-timeout");
      }, this.contract.loadTimeoutMs);
      try {
        this.rive = new Rive({
          src: this.contract.source,
          canvas: this.canvas,
          artboard: this.contract.artboard,
          autoplay: true,
          stateMachines: this.contract.stateMachine,
          onLoad: () => this.handleRiveLoad(generation),
          onLoadError: () => {
            if (generation === this.generation) this.showFallback("rive-load-error");
          },
        });
      } catch {
        this.showFallback("rive-constructor-error");
      }
    }

    handleRiveLoad(generation) {
      if (generation !== this.generation || !this.rive || !this.contract) return;
      this.clearLoadTimer();
      let inputs = [];
      try {
        inputs = this.rive.stateMachineInputs(this.contract.stateMachine) || [];
      } catch {
        this.showFallback("state-machine-unavailable");
        return;
      }
      if (!inputs.some((input) => input.name === this.contract.inputs.state && "value" in input)) {
        this.showFallback("state-input-unavailable");
        return;
      }
      this.riveInputs = inputs;
      this.mode = "rive";
      this.fallbackReason = "";
      this.host.dataset.ceoAnimationMode = "rive";
      this.host.dataset.ceoAnimationReady = "true";
      this.canvas.hidden = false;
      if (this.fallback) this.fallback.hidden = true;
      this.resizeRive();
      if (typeof global.ResizeObserver === "function") {
        this.resizeObserver = new global.ResizeObserver(() => this.resizeRive());
        this.resizeObserver.observe(this.host);
      }
      this.applyRiveState();
    }

    resizeRive() {
      try {
        this.rive?.resizeDrawingSurfaceToCanvas?.();
      } catch {
        this.showFallback("rive-resize-error");
      }
    }

    clearLoadTimer() {
      if (this.loadTimer) global.clearTimeout(this.loadTimer);
      this.loadTimer = null;
    }

    cleanupRive() {
      this.clearLoadTimer();
      this.resizeObserver?.disconnect?.();
      this.resizeObserver = null;
      try {
        this.rive?.cleanup?.();
      } catch {
        // Cleanup must never prevent the role-atlas fallback from rendering.
      }
      this.rive = null;
      this.riveInputs = [];
    }

    showFallback(reason) {
      this.cleanupRive();
      this.mode = "role-atlas";
      this.fallbackReason = String(reason || "fallback");
      if (this.host) {
        this.host.dataset.ceoAnimationMode = "role-atlas";
        this.host.dataset.ceoAnimationReady = "true";
        this.host.dataset.ceoAnimationFallbackReason = this.fallbackReason;
      }
      if (this.canvas) this.canvas.hidden = true;
      if (this.fallback) {
        this.fallback.hidden = false;
        this.fallback.dataset.animationState = this.state;
        this.fallback.dataset.atlasState = atlasStates[this.state] || "idle";
      }
    }

    applyRiveState() {
      if (!this.rive || !this.contract) return;
      for (const input of this.riveInputs) {
        if (input.name === this.contract.inputs.state) input.value = this.contract.states[this.state] ?? defaultStateIndices[this.state] ?? 0;
        else if (this.contract.inputs.active && input.name === this.contract.inputs.active) input.value = this.state !== "idle";
        else if (input.name === this.state && typeof input.fire === "function") input.fire();
      }
    }

    update(state) {
      this.state = normalizeState(state);
      if (this.mode === "rive") this.applyRiveState();
      else this.showFallback(this.fallbackReason || "rive-not-ready");
      return this.inspect();
    }

    inspect() {
      return {
        mode: this.mode,
        state: this.state,
        atlasState: atlasStates[this.state] || "idle",
        fallbackContract: this.contract?.fallbackContract || "lamboo.office-character-atlas.v4",
        fallbackReason: this.fallbackReason,
        contractStatus: this.contractStatus,
        contract: this.contract ? {
          schemaVersion: this.contract.schemaVersion,
          enabled: this.contract.enabled,
          source: this.contract.source,
          artboard: this.contract.artboard,
          stateMachine: this.contract.stateMachine,
          authoringStatus: this.contract.authoringStatus,
        } : null,
        ready: Boolean(this.host),
      };
    }

    destroy() {
      this.generation += 1;
      this.cleanupRive();
      if (this.host) delete this.host.dataset.ceoAnimationReady;
    }
  }

  function mount(host) {
    destroy();
    if (!host) return null;
    activeController = new CeoAnimationController(host);
    activeController.mount();
    return activeController;
  }

  function destroy() {
    activeController?.destroy();
    activeController = null;
  }

  function inspect() {
    return activeController?.inspect() || { ready: false, mode: "none", state: "idle" };
  }

  function update(state) {
    return activeController?.update(state) || inspect();
  }

  global.LambooCeoAnimation = { destroy, inspect, mount, update };
})(window);
