const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const contractFile = path.join(root, "public", "assets", "office", "ceo-rive-contract.json");
const expectedStates = Object.freeze({ idle: 0, thinking: 1, working: 2, reviewing: 3, blocked: 4, done: 5 });

function resolvePublicAsset(source) {
  return path.join(root, "public", String(source || "").replace(/^\/+/, ""));
}

function inspectContract() {
  const contract = JSON.parse(fs.readFileSync(contractFile, "utf8"));
  assert.strictEqual(contract.schemaVersion, "lamboo.ceo-rive.v1");
  assert.strictEqual(contract.source, "/assets/office/ceo-assistant.riv");
  assert.strictEqual(contract.artboard, "CEOAssistant");
  assert.strictEqual(contract.stateMachine, "CEOStateMachine");
  assert.strictEqual(contract.inputs?.state, "state");
  assert.strictEqual(contract.inputs?.active, "active");
  assert.deepStrictEqual(contract.states, expectedStates);
  assert(Number.isInteger(contract.loadTimeoutMs) && contract.loadTimeoutMs >= 1000);
  assert(Number.isInteger(contract.minimumBytes) && contract.minimumBytes >= 1024);
  assert.strictEqual(contract.fallbackContract, "lamboo.office-character-atlas.v4");

  const assetFile = resolvePublicAsset(contract.source);
  const assetExists = fs.existsSync(assetFile);
  const strict = process.env.LAMBOO_REQUIRE_CEO_RIVE === "1";
  if (contract.enabled || strict) {
    assert(assetExists, `${contract.source} must exist when the CEO Rive contract is enabled`);
    assert(fs.statSync(assetFile).size >= contract.minimumBytes, `${contract.source} is too small to be a valid production asset`);
    assert.strictEqual(contract.authoringStatus, "rive-editor-exported");
  }
  if (assetExists) assert.strictEqual(contract.enabled, true, "a published CEO .riv asset must be explicitly enabled");
  if (!contract.enabled) assert.strictEqual(contract.authoringStatus, "pending-rive-editor-export");
  return {
    enabled: contract.enabled,
    assetExists,
    source: contract.source,
    states: Object.keys(contract.states).length,
    strict,
  };
}

const result = inspectContract();
console.log(`CEO Rive contract check passed: ${JSON.stringify(result)}`);
