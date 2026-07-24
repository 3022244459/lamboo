const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const controllerSource = fs.readFileSync(path.join(__dirname, "..", "public", "ceo-animation.js"), "utf8");
const enabledContract = Object.freeze({
  schemaVersion: "lamboo.ceo-rive.v1",
  enabled: true,
  source: "/assets/office/ceo-assistant.riv",
  artboard: "CEOAssistant",
  stateMachine: "CEOStateMachine",
  inputs: { state: "state", active: "active" },
  states: { idle: 0, thinking: 1, working: 2, reviewing: 3, blocked: 4, done: 5 },
  loadTimeoutMs: 1000,
  fallbackContract: "lamboo.office-character-atlas.v4",
  authoringStatus: "rive-editor-exported",
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createHarness({ contract = enabledContract, includeStateInput = true } = {}) {
  const canvas = { hidden: true };
  const fallback = { hidden: false, dataset: {} };
  const host = {
    dataset: {
      ceoAnimationState: "idle",
      ceoRiveContract: "/assets/office/ceo-rive-contract.json",
    },
    querySelector(selector) {
      if (selector === "[data-ceo-rive-canvas]") return canvas;
      if (selector === "[data-ceo-frame-fallback]") return fallback;
      return null;
    },
  };
  const instances = [];
  class FakeRive {
    constructor(options) {
      this.options = options;
      this.inputs = [
        ...(includeStateInput ? [{ name: "state", value: -1 }] : []),
        { name: "active", value: false },
      ];
      this.cleaned = false;
      this.resizeCount = 0;
      instances.push(this);
      setTimeout(() => options.onLoad(), 0);
    }

    stateMachineInputs(name) {
      assert.strictEqual(name, "CEOStateMachine");
      return this.inputs;
    }

    resizeDrawingSurfaceToCanvas() {
      this.resizeCount += 1;
    }

    cleanup() {
      this.cleaned = true;
    }
  }
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
    }

    observe() {}

    disconnect() {
      this.disconnected = true;
    }
  }
  const window = {
    fetch: async () => ({ ok: true, json: async () => clone(contract) }),
    rive: { Rive: FakeRive },
    ResizeObserver: FakeResizeObserver,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(controllerSource, { window, console, setTimeout, clearTimeout }, { filename: "ceo-animation.js" });
  return { api: window.LambooCeoAnimation, canvas, fallback, host, instances };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

async function verifyEnabledContract() {
  const harness = createHarness();
  harness.api.mount(harness.host);
  await settle();
  assert.strictEqual(harness.api.inspect().mode, "rive");
  assert.strictEqual(harness.canvas.hidden, false);
  assert.strictEqual(harness.fallback.hidden, true);
  const stateInput = harness.instances[0].inputs.find((input) => input.name === "state");
  const activeInput = harness.instances[0].inputs.find((input) => input.name === "active");
  for (const [state, index] of Object.entries(enabledContract.states)) {
    const result = harness.api.update(state);
    assert.strictEqual(result.mode, "rive");
    assert.strictEqual(stateInput.value, index);
    assert.strictEqual(activeInput.value, state !== "idle");
  }
  harness.api.destroy();
  assert.strictEqual(harness.instances[0].cleaned, true);
}

async function verifyInvalidStateMachineFallback() {
  const harness = createHarness({ includeStateInput: false });
  harness.api.mount(harness.host);
  await settle();
  const result = harness.api.inspect();
  assert.strictEqual(result.mode, "role-atlas");
  assert.strictEqual(result.fallbackReason, "state-input-unavailable");
  assert.strictEqual(harness.canvas.hidden, true);
  assert.strictEqual(harness.fallback.hidden, false);
  assert.strictEqual(harness.instances[0].cleaned, true);
}

async function verifyUnpublishedContractFallback() {
  const harness = createHarness({
    contract: { ...enabledContract, enabled: false, authoringStatus: "pending-rive-editor-export" },
  });
  harness.api.mount(harness.host);
  await settle();
  const result = harness.api.inspect();
  assert.strictEqual(result.mode, "role-atlas");
  assert.strictEqual(result.fallbackReason, "asset-not-published");
  assert.strictEqual(harness.instances.length, 0);
}

(async () => {
  await verifyEnabledContract();
  await verifyInvalidStateMachineFallback();
  await verifyUnpublishedContractFallback();
  console.log("CEO animation regression check passed");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
