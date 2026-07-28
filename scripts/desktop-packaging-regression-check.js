const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function read(filePath) {
  assert.ok(fs.existsSync(filePath), `${filePath} should exist`);
  return fs.readFileSync(filePath, "utf8");
}

function readJson(filePath) {
  return JSON.parse(read(filePath));
}

function pngSize(filePath) {
  const buffer = fs.readFileSync(filePath);
  assert.equal(buffer.toString("ascii", 1, 4), "PNG", "icon should be a PNG file");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function main() {
  const packageJson = readJson(path.join(root, "package.json"));
  const builderConfig = read(path.join(root, "electron-builder.yml"));
  const mainSource = read(path.join(root, "desktop", "electron", "main.cjs"));
  const builderSource = read(path.join(root, "scripts", "desktop-builder.cjs"));
  const iconPath = path.join(root, "public", "assets", "brand", "lamboo-app-icon-256.png");
  const desktopConfigExample = readJson(path.join(root, "desktop", "desktop-config.production.example.json"));

  assert.equal(packageJson.main, "desktop/electron/main.cjs", "desktop package should point at Electron main entry");
  assert.equal(packageJson.author, "lamboo", "desktop package should include product author");
  assert.equal(packageJson.scripts["desktop:pack"], "node scripts/desktop-builder.cjs --dir", "desktop pack script should exist");
  assert.equal(packageJson.scripts["desktop:dist"], "node scripts/desktop-builder.cjs --win nsis --x64", "desktop NSIS build must explicitly target Windows x64");
  assert.ok(packageJson.devDependencies["electron-builder"], "electron-builder should be declared");

  assert.match(builderConfig, /appId:\s*com\.lamboo\.desktop/, "builder config should have stable app id");
  assert.match(builderConfig, /productName:\s*lamboo/, "builder config should use lamboo product name");
  assert.match(builderConfig, /target:\s*nsis/, "Windows installer should use NSIS");
  assert.match(builderConfig, /allowToChangeInstallationDirectory:\s*true/, "installer should allow choosing install directory");
  assert.match(builderConfig, /deleteAppDataOnUninstall:\s*false/, "uninstall should preserve local business data");
  assert.match(builderConfig, /icon:\s*public\/assets\/brand\/lamboo-app-icon-256\.png/, "installer should use lamboo icon");
  assert.match(builderConfig, /extraResources:/, "desktop package should include extra resources");
  assert.match(builderConfig, /desktop-config\.json/, "desktop package should ship the production desktop config");
  assert.match(builderConfig, /desktop-config\.production\.example\.json/, "desktop package should ship a production config example");
  assert.match(builderConfig, /!\.cache\/\*\*/, "builder cache should not be packaged");
  assert.match(builderConfig, /!scripts\/\*\*/, "development scripts should not be packaged into the desktop app");
  assert.ok(fs.existsSync(iconPath), "lamboo app icon asset should exist");
  assert.equal(desktopConfigExample.cloudControlPlaneUrl, "https://control.your-domain.example", "desktop config example should document the cloud control plane URL");
  assert.equal(desktopConfigExample.modelGatewayEnforcement, "strict", "desktop config example should document strict model gateway enforcement");
  const iconSize = pngSize(iconPath);
  assert.ok(iconSize.width >= 256 && iconSize.height >= 256, "Windows app icon should be at least 256x256");

  assert.match(builderSource, /ELECTRON_CACHE/, "builder wrapper should pin Electron cache inside the workspace");
  assert.match(builderSource, /ELECTRON_BUILDER_CACHE/, "builder wrapper should pin Electron Builder cache inside the workspace");
  assert.match(builderSource, /LOCALAPPDATA/, "builder wrapper should redirect @electron/get cache inside the workspace on Windows");

  assert.match(mainSource, /app\.isPackaged\s*\?\s*app\.getAppPath\(\)/, "packaged app should resolve project root via app.getAppPath");
  assert.match(mainSource, /ELECTRON_RUN_AS_NODE:\s*"1"/, "desktop runtime should run Electron binary in Node mode");
  assert.match(mainSource, /if \(app\.isPackaged\) return false/, "packaged desktop app should not start the local Docker/Postgres development cloud stack");
  assert.match(mainSource, /CLOUD_CONTROL_PLANE_URL:\s*cloudUrl/, "desktop runtime should receive the validated cloud control plane URL");
  assert.match(mainSource, /Packaged lamboo desktop cannot point to localhost Control Plane/, "packaged desktop should reject localhost Control Plane URLs");
  assert.match(mainSource, /Packaged lamboo desktop requires an HTTPS cloudControlPlaneUrl/, "packaged desktop should require HTTPS cloud Control Plane URLs");
  assert.match(mainSource, /findAvailableRuntimePort/, "desktop runtime should avoid port conflicts");
  assert.match(mainSource, /scheduleRuntimeRestart/, "desktop runtime should restart after crashes");
  assert.match(mainSource, /loadRuntimeErrorPage/, "desktop runtime should show a useful error page");
  assert.match(mainSource, /setPermissionRequestHandler/, "desktop shell should deny unexpected permission prompts");
  assert.match(mainSource, /render-process-gone/, "desktop shell should handle renderer crashes");

  console.log("Desktop packaging regression passed: installer config, runtime boot, port recovery, and crash recovery are wired.");
}

main();
