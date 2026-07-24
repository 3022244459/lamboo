const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const target = path.join(root, "public", "vendor");
const files = [
  ["node_modules/pixi.js/dist/pixi.min.js", "pixi.min.js"],
  ["node_modules/@rive-app/canvas/rive.js", "rive.js"],
  ["node_modules/@rive-app/canvas/rive.wasm", "rive.wasm"],
  ["node_modules/@rive-app/canvas/rive_fallback.wasm", "rive_fallback.wasm"],
];

fs.mkdirSync(target, { recursive: true });
for (const [sourceName, targetName] of files) {
  const source = path.join(root, sourceName);
  if (!fs.existsSync(source)) throw new Error(`Missing office runtime dependency: ${sourceName}`);
  fs.copyFileSync(source, path.join(target, targetName));
}

console.log(`Office browser runtimes synced to ${path.relative(root, target)}`);
