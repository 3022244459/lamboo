"use strict";

const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");

function loadFile(filePath, options = {}) {
  const target = options.target || process.env;
  const override = options.override === true;
  if (!fs.existsSync(filePath)) return { loaded: false, filePath, keys: [] };
  const keys = [];
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (override || target[key] === undefined) target[key] = value;
    keys.push(key);
  }
  return { loaded: true, filePath, keys };
}

function loadAgentTeamsRuntimeEnvironment(options = {}) {
  const projectEnv = loadFile(path.join(projectRoot, ".env"), options);
  const runtimeEnv = loadFile(
    process.env.LAMBOO_AGENTTEAMS_ENV_FILE
      ? path.resolve(process.env.LAMBOO_AGENTTEAMS_ENV_FILE)
      : path.join(projectRoot, "data", "runtime", "agentteams.env"),
    options,
  );
  return {
    projectRoot,
    projectEnv,
    runtimeEnv,
    ready: runtimeEnv.loaded,
  };
}

module.exports = {
  loadAgentTeamsRuntimeEnvironment,
  loadFile,
  projectRoot,
};
