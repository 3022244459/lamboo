const { contextBridge } = require("electron");
const os = require("os");

contextBridge.exposeInMainWorld("localRuntime", {
  product: "lamboo",
  runtime: "desktop",
  platform: os.platform(),
  arch: os.arch(),
  version: process.env.npm_package_version || "0.1.0",
  capabilities: ["local-runtime", "device-binding", "secure-preload"],
  isDesktop: true,
});
