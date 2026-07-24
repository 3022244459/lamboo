#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..", "..");
const envPath = path.join(repoRoot, ".env");
const endpoint = String(process.argv[2] || "").trim();
const rotateSecret = process.argv.includes("--rotate-secret");

if (!endpoint.startsWith("https://")) {
  console.error("Usage: node competition/scripts/configure-enterprise-connector.js https://example.fcapp.run");
  process.exit(1);
}

const original = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";

function readValue(source, key) {
  const match = source.match(new RegExp(`^${key}=(.*)$`, "m"));
  return String(match?.[1] || "").trim();
}

function upsert(source, key, value) {
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  if (pattern.test(source)) return source.replace(pattern, line);
  const separator = source && !source.endsWith("\n") ? "\n" : "";
  return `${source}${separator}${line}\n`;
}

const existingSecret = readValue(original, "ENTERPRISE_WEBHOOK_SIGNING_SECRET");
const signingSecret = !rotateSecret && existingSecret
  ? existingSecret
  : crypto.randomBytes(32).toString("hex");

let next = original;
next = upsert(next, "ENTERPRISE_WEBHOOK_URL", endpoint);
next = upsert(next, "ENTERPRISE_WEBHOOK_SIGNING_SECRET", signingSecret);
next = upsert(next, "ENTERPRISE_CONNECTOR_PROVIDER", "Alibaba Cloud Function Compute");
fs.writeFileSync(envPath, next, { mode: 0o600 });
fs.chmodSync(envPath, 0o600);

const clipboard = spawnSync("pbcopy", [], {
  input: signingSecret,
  encoding: "utf8",
  stdio: ["pipe", "ignore", "ignore"],
});

console.log(JSON.stringify({
  status: "configured",
  endpointConfigured: true,
  signingSecretConfigured: true,
  signingSecretGenerated: !existingSecret || rotateSecret,
  signingSecretRotated: rotateSecret,
  signingSecretLength: signingSecret.length,
  provider: "Alibaba Cloud Function Compute",
  copiedToClipboard: clipboard.status === 0,
  secretMaterialIncluded: false,
}, null, 2));

if (clipboard.status !== 0) process.exitCode = 2;
