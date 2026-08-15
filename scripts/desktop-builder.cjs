const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { createDesktopReleaseMetadata } = require("./desktop-release-metadata.cjs");

const root = path.resolve(__dirname, "..");
const cacheRoot = path.join(root, ".cache", "electron-builder");
const electronCache = path.join(cacheRoot, "electron");
const builderCache = path.join(cacheRoot, "builder");
const localAppData = path.join(cacheRoot, "local-app-data");
const cli = path.join(root, "node_modules", "electron-builder", "cli.js");

fs.mkdirSync(electronCache, { recursive: true });
fs.mkdirSync(builderCache, { recursive: true });
fs.mkdirSync(localAppData, { recursive: true });

if (!fs.existsSync(cli)) {
  console.error("electron-builder is not installed. Run npm install first.");
  process.exit(1);
}

const builderArgs = process.argv.slice(2);
const officialRelease = process.env.LAMBOO_OFFICIAL_RELEASE === "1";

function hasCompleteNotarizationCredentials(env = process.env) {
  return Boolean(
    (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER)
    || (env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID)
    || env.APPLE_KEYCHAIN_PROFILE
  );
}

function assertOfficialReleaseCredentials() {
  if (!officialRelease) return;
  if (process.platform === "darwin") {
    const identity = spawnSync("security", ["find-identity", "-v", "-p", "codesigning"], {
      encoding: "utf8",
      shell: false,
    });
    const identityOutput = `${identity.stdout || ""}\n${identity.stderr || ""}`;
    const hasDeveloperId = /Developer ID Application:/i.test(identityOutput);
    if (!process.env.CSC_LINK && !hasDeveloperId) {
      throw new Error("Official macOS releases require a Developer ID Application certificate in Keychain or CSC_LINK.");
    }
    if (!hasCompleteNotarizationCredentials()) {
      throw new Error("Official macOS releases require Apple notarization credentials: App Store Connect API key, Apple ID app-specific password, or APPLE_KEYCHAIN_PROFILE.");
    }
  }
  if (process.platform === "win32" && !process.env.CSC_LINK && !process.env.CSC_NAME) {
    throw new Error("Official Windows releases require CSC_LINK or CSC_NAME for Authenticode signing.");
  }
}

try {
  assertOfficialReleaseCredentials();
} catch (error) {
  console.error(error?.stack || error);
  process.exit(1);
}

const effectiveBuilderArgs = [...builderArgs];
if (officialRelease && process.platform === "darwin") {
  effectiveBuilderArgs.push("--config.mac.forceCodeSigning=true", "--config.mac.notarize=true");
}
try {
  const release = createDesktopReleaseMetadata({
    root,
    officialRelease,
    expectedCommit: process.env.LAMBOO_RELEASE_COMMIT,
  });
  console.log(`Desktop release metadata: ${release.outputPath}`);
  console.log(`Desktop source commit: ${release.metadata.sourceCommit}`);
} catch (error) {
  console.error(error?.stack || error);
  process.exit(1);
}

const result = spawnSync(process.execPath, [cli, ...effectiveBuilderArgs], {
  cwd: root,
  env: {
    ...process.env,
    ELECTRON_CACHE: electronCache,
    ELECTRON_BUILDER_CACHE: builderCache,
    LOCALAPPDATA: localAppData,
    ...(officialRelease ? {} : {
      CSC_IDENTITY_AUTO_DISCOVERY: process.env.CSC_IDENTITY_AUTO_DISCOVERY || "false",
    }),
  },
  stdio: "inherit",
  shell: false,
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(typeof result.status === "number" ? result.status : 1);
