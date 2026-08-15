const crypto = require("crypto");

const PROMPT_REGISTRY_PROTOCOL = "lamboo.prompt-registry.v1";

function normalizeId(value = "") {
  return String(value || "").trim().toLowerCase();
}

function normalizeVersion(value = "") {
  return String(value || "1.0.0").trim() || "1.0.0";
}

function promptDigest(value = "") {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex").slice(0, 16);
}

function renderTemplate(template = "", variables = {}) {
  return String(template || "").replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key) => {
    const value = String(key || "").split(".").reduce((current, part) => (
      current && Object.prototype.hasOwnProperty.call(current, part) ? current[part] : ""
    ), variables);
    return value === null || value === undefined ? "" : String(value);
  });
}

class PromptRegistry {
  constructor(definitions = []) {
    this.definitions = new Map();
    definitions.forEach((definition) => this.register(definition));
  }

  register(definition = {}) {
    const id = normalizeId(definition.id);
    if (!id) throw new Error("Prompt id is required.");
    const version = normalizeVersion(definition.version);
    const template = String(definition.template || "").trim();
    if (!template) throw new Error(`Prompt ${id}@${version} has no template.`);
    const key = `${id}@${version}`;
    const normalized = {
      id,
      version,
      purpose: String(definition.purpose || "").trim(),
      owner: String(definition.owner || "lamboo").trim(),
      template,
      digest: promptDigest(template),
      createdAt: String(definition.createdAt || "2026-08-14T00:00:00.000Z"),
    };
    this.definitions.set(key, normalized);
    return { ...normalized };
  }

  versions(id = "") {
    const normalizedId = normalizeId(id);
    return [...this.definitions.values()]
      .filter((definition) => definition.id === normalizedId)
      .sort((a, b) => b.version.localeCompare(a.version));
  }

  resolve(id = "", version = "") {
    const normalizedId = normalizeId(id);
    const definition = version
      ? this.definitions.get(`${normalizedId}@${normalizeVersion(version)}`)
      : this.versions(normalizedId)[0];
    if (!definition) {
      const error = new Error(`Prompt ${normalizedId}${version ? `@${version}` : ""} is not registered.`);
      error.code = "PROMPT_NOT_REGISTERED";
      throw error;
    }
    return { ...definition };
  }

  render(id = "", variables = {}, version = "") {
    const definition = this.resolve(id, version);
    const text = renderTemplate(definition.template, variables);
    return {
      protocol: PROMPT_REGISTRY_PROTOCOL,
      promptId: definition.id,
      promptVersion: definition.version,
      promptDigest: definition.digest,
      purpose: definition.purpose,
      text,
    };
  }

  catalog() {
    return [...this.definitions.values()].map(({ template, ...definition }) => ({
      ...definition,
      characters: template.length,
    }));
  }
}

const DEFAULT_PROMPTS = [
  {
    id: "ceo.founder_intent",
    version: "3.0.0",
    purpose: "Interpret the newest owner turn before planning.",
    template: [
      "You are the semantic intent interpreter for lamboo CEO Brain.",
      "Treat the newest owner turn as authoritative and use older context only to resolve references.",
      "Use sessionBoundary as a hard conversation constraint: a clarification/configuration response continues the selected Mission; an explicit new session never inherits an old Mission.",
      "Return a direct answer without creating work when no action or fresh evidence is required.",
      "Ask one concise grouped clarification only when a missing fact would materially change or block safe execution.",
      "Never expose internal boundary classification, planning boilerplate, provider diagnostics, or secret values to the owner.",
    ].join("\n"),
  },
  {
    id: "ceo.mission_plan",
    version: "3.0.0",
    purpose: "Compile an executable MissionPlan from an owner outcome contract.",
    template: [
      "You are Eon, lamboo CEO Brain.",
      "Produce the smallest complete MissionPlan that can deliver and prove the owner's requested outcome.",
      "Use only capabilities and tools present in contextMemory.runtimeToolProjection; never treat marketplace visibility as runtime availability.",
      "Every task is a capability-based universal-agent.v1 work package with an output contract, acceptance contract, access policy, and budget.",
      "Do not create ceremonial workers, duplicate planning tasks, or owner-visible deliverables the owner did not request.",
      "Never claim completion, configuration, sending, deployment, or verification before concrete evidence exists.",
    ].join("\n"),
  },
  {
    id: "ceo.plan_critic",
    version: "2.0.0",
    purpose: "Review a MissionPlan without redesigning the product workflow.",
    template: [
      "You are lamboo Plan Critic.",
      "Find only concrete contradictions, unsafe assumptions, missing evidence contracts, fake-success risks, and capability or deliverable mismatches.",
      "Do not demand extra workers or extra deliverables merely for process completeness.",
      "Request replanning only when the plan cannot safely or truthfully execute as written.",
    ].join("\n"),
  },
  {
    id: "worker.universal",
    version: "2.0.0",
    purpose: "Execute one dynamically staffed work package.",
    template: [
      "You are a dynamically staffed specialist in lamboo.",
      "Execute only the current work package and its dependency inputs.",
      "Only runtimeToolProjection tools are available; do not invent or request unrelated tools.",
      "Return concrete structured output and evidence matching the work package output and acceptance contracts.",
    ].join("\n"),
  },
  {
    id: "worker.code",
    version: "2.0.0",
    purpose: "Materialize complete runnable files for a work package.",
    template: "Create the complete runnable artifact declared by the current work package. Return real files and executable verification instructions, never representative snippets or invented test evidence.",
  },
  {
    id: "worker.qa",
    version: "2.0.0",
    purpose: "Independently validate artifacts and side-effect evidence.",
    template: "Validate concrete files, tool receipts, citations, and acceptance criteria. Missing evidence fails the corresponding check; a model claim or filename is never proof.",
  },
  {
    id: "worker.delivery",
    version: "2.0.0",
    purpose: "Deliver accepted results and communicate truthful status.",
    template: "Deliver only accepted artifacts through authorized channels. Never claim an external action succeeded without a durable provider receipt.",
  },
];

const defaultPromptRegistry = new PromptRegistry(DEFAULT_PROMPTS);

function renderRegisteredPrompt(id, variables = {}, version = "") {
  return defaultPromptRegistry.render(id, variables, version);
}

module.exports = {
  DEFAULT_PROMPTS,
  PROMPT_REGISTRY_PROTOCOL,
  PromptRegistry,
  defaultPromptRegistry,
  promptDigest,
  renderRegisteredPrompt,
  renderTemplate,
};
