#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const {
  createPluginPackage,
  createPluginSigningKeyPair,
  readPluginPackage,
  scaffoldPluginProject,
  validatePluginProject,
  verifyPluginPackage,
  writePluginPackage,
} = require("../packages/plugin-sdk");

function parseArgs(argv = []) {
  const args = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      args.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith("--")) {
      options[key] = next;
      index += 1;
    } else {
      options[key] = true;
    }
  }
  return { args, options };
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function required(value, message) {
  if (value) return value;
  const error = new Error(message);
  error.code = "PLUGIN_CLI_ARGUMENT_REQUIRED";
  throw error;
}

function readText(filePath = "") {
  return fs.readFileSync(path.resolve(filePath), "utf8");
}

function commandHelp() {
  return {
    name: "lamboo-plugin",
    commands: {
      init: "init <directory> --id <plugin-id> --name <name> --publisher <publisher>",
      validate: "validate <directory> [--visibility public|organization|workspace]",
      keygen: "keygen <directory>",
      pack: "pack <directory> --private-key <path> [--public-key <path>] [--output <path>] [--visibility ...]",
      verify: "verify <package> --public-key <path>",
    },
    security: "Private signing keys are written with mode 0600 and must never be committed or embedded in plugin packages.",
  };
}

async function main() {
  const { args, options } = parseArgs(process.argv.slice(2));
  const command = args[0] || "help";
  if (["help", "--help", "-h"].includes(command)) {
    print(commandHelp());
    return;
  }
  if (command === "init") {
    const result = scaffoldPluginProject({
      projectDir: required(args[1], "Plugin project directory is required."),
      id: required(options.id, "--id is required."),
      name: options.name || options.id,
      publisher: options.publisher || "Community Publisher",
    });
    print(result);
    return;
  }
  if (command === "validate") {
    const result = validatePluginProject(required(args[1], "Plugin project directory is required."), {
      visibility: options.visibility || "public",
    });
    print({
      valid: result.valid,
      manifest: result.manifest,
      issues: result.issues,
      securityReview: result.securityReview,
      fileCount: result.files.length,
      totalBytes: result.totalBytes,
    });
    if (!result.valid || result.securityReview.status === "blocked") process.exitCode = 1;
    return;
  }
  if (command === "keygen") {
    const target = path.resolve(required(args[1], "Key output directory is required."));
    fs.mkdirSync(target, { recursive: true, mode: 0o700 });
    const keys = createPluginSigningKeyPair();
    const privateKeyPath = path.join(target, `${keys.keyId.replace(":", "-")}.private.pem`);
    const publicKeyPath = path.join(target, `${keys.keyId.replace(":", "-")}.public.pem`);
    fs.writeFileSync(privateKeyPath, keys.privateKeyPem, { mode: 0o600 });
    fs.writeFileSync(publicKeyPath, keys.publicKeyPem, { mode: 0o644 });
    print({
      status: "created",
      algorithm: keys.algorithm,
      keyId: keys.keyId,
      privateKeyPath,
      publicKeyPath,
      warning: "Store the private key outside the plugin project and never commit it.",
    });
    return;
  }
  if (command === "pack") {
    const projectDir = path.resolve(required(args[1], "Plugin project directory is required."));
    const privateKeyPath = required(options["private-key"], "--private-key is required.");
    const envelope = createPluginPackage({
      projectDir,
      privateKeyPem: readText(privateKeyPath),
      publicKeyPem: options["public-key"] ? readText(options["public-key"]) : "",
      visibility: options.visibility || "public",
    });
    const output = path.resolve(options.output || path.join(
      process.cwd(),
      `${envelope.manifest.id}-${envelope.manifest.version}.lamboo-plugin.json`,
    ));
    writePluginPackage(output, envelope);
    print({
      status: "packed",
      output,
      pluginId: envelope.manifest.id,
      version: envelope.manifest.version,
      digest: envelope.digest,
      integrity: envelope.integrity,
      keyId: envelope.signature.keyId,
      securityStatus: envelope.securityReview.status,
    });
    return;
  }
  if (command === "verify") {
    const packagePath = required(args[1], "Plugin package path is required.");
    const publicKeyPath = required(options["public-key"], "--public-key is required.");
    const result = verifyPluginPackage(readPluginPackage(packagePath), {
      publicKeyPem: readText(publicKeyPath),
    });
    print(result);
    if (!result.valid) process.exitCode = 1;
    return;
  }
  const error = new Error(`Unknown command: ${command}`);
  error.code = "PLUGIN_CLI_COMMAND_UNKNOWN";
  throw error;
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({
    status: "failed",
    code: error.code || "PLUGIN_CLI_FAILED",
    message: error.message,
    issues: error.issues || error.verification?.issues || [],
  }, null, 2)}\n`);
  process.exitCode = 1;
});
