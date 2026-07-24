const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { normalizeOrganizationDirectory } = require("../packages/organization-runtime");

const root = path.join(__dirname, "..");
const outputDir = path.join(root, "public", "assets", "office");
const roleOutputDir = path.join(outputDir, "roles");
const sourceFiles = Object.freeze({
  a: path.join(outputDir, "role-turnarounds-a.png"),
  b: path.join(outputDir, "role-turnarounds-b.png"),
  c: path.join(outputDir, "role-turnarounds-c.png"),
  d: path.join(outputDir, "role-turnarounds-d.png"),
});
const outputFile = path.join(outputDir, "character-atlas.json");
const rosterFile = path.join(outputDir, "role-roster.png");
const frameWidth = 96;
const frameHeight = 112;
const frameCount = 4;
const activityFrameCount = 6;
const directionColumns = Object.freeze({ down: 0, up: 1, left: 2, right: 3 });
const roleSources = Object.freeze({
  ceo: { batch: "a", row: 0 },
  chief_of_staff: { batch: "a", row: 1 },
  research_analyst: { batch: "a", row: 2 },
  business_analyst: { batch: "a", row: 3 },
  product_planner: { batch: "a", row: 4 },
  ux_designer: { batch: "b", row: 0 },
  visual_designer: { batch: "b", row: 1 },
  motion_designer: { batch: "b", row: 2 },
  solution_architect: { batch: "b", row: 3 },
  frontend_engineer: { batch: "b", row: 4 },
  backend_engineer: { batch: "c", row: 0 },
  integration_engineer: { batch: "c", row: 1 },
  quality_engineer: { batch: "c", row: 2 },
  security_reviewer: { batch: "c", row: 3 },
  release_manager: { batch: "c", row: 4 },
  content_operator: { batch: "d", row: 0 },
  growth_operator: { batch: "d", row: 1 },
  customer_success_manager: { batch: "d", row: 2 },
  delivery_manager: { batch: "d", row: 3 },
});
const activityStates = Object.freeze([
  "thinking",
  "typing",
  "meeting",
  "reviewing",
  "blocked",
  "delivering",
  "done",
]);
const roleCodes = Object.freeze({
  ceo: "CEO",
  chief_of_staff: "COS",
  research_analyst: "RA",
  business_analyst: "BA",
  product_planner: "PM",
  ux_designer: "UX",
  visual_designer: "VI",
  motion_designer: "FX",
  solution_architect: "SA",
  frontend_engineer: "FE",
  backend_engineer: "BE",
  integration_engineer: "DI",
  quality_engineer: "QA",
  security_reviewer: "SEC",
  release_manager: "REL",
  content_operator: "CO",
  growth_operator: "GO",
  customer_success_manager: "CS",
  delivery_manager: "DM",
});

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function buildState(indices, fps = 8, loop = true, sheet = "motion") {
  return { indices, fps, loop, sheet };
}

function writePng(canvas, file) {
  fs.writeFileSync(file, canvas.toBuffer("image/png"));
}

function alphaBounds(canvas) {
  const context = canvas.getContext("2d");
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  let left = canvas.width;
  let top = canvas.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (image.data[(y * canvas.width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top) throw new Error("Turnaround cell has no visible character pixels.");
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function turnaroundCell(source, row, column) {
  const left = Math.round((column * source.width) / 4);
  const right = Math.round(((column + 1) * source.width) / 4);
  const top = Math.round((row * source.height) / 5);
  const bottom = Math.round(((row + 1) * source.height) / 5);
  const cell = createCanvas(right - left, bottom - top);
  const context = cell.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.drawImage(source, left, top, right - left, bottom - top, 0, 0, cell.width, cell.height);
  return { cell, bounds: alphaBounds(cell) };
}

function normalizePose(sourceCell, bounds) {
  const canvas = createCanvas(frameWidth, frameHeight);
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  const maxWidth = 76;
  const maxHeight = 101;
  const scale = Math.min(maxWidth / bounds.width, maxHeight / bounds.height);
  const width = Math.max(1, Math.round(bounds.width * scale));
  const height = Math.max(1, Math.round(bounds.height * scale));
  const x = Math.round((frameWidth - width) / 2);
  const y = frameHeight - height - 5;
  context.drawImage(sourceCell, bounds.x, bounds.y, bounds.width, bounds.height, x, y, width, height);
  return canvas;
}

function hexToRgb(hex) {
  const value = String(hex || "#2563eb").replace("#", "");
  const normalized = value.length === 3 ? value.split("").map((item) => `${item}${item}`).join("") : value.padEnd(6, "0").slice(0, 6);
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function drawRoleIdentity(context, role, accent, direction) {
  const color = hexToRgb(accent);
  context.save();
  context.imageSmoothingEnabled = false;
  context.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, 0.22)`;
  context.fillRect(11, frameHeight - 5, frameWidth - 22, 2);
  context.fillStyle = accent;
  context.strokeStyle = "#ffffff";
  context.lineWidth = 2;
  context.beginPath();
  context.arc(direction === "left" ? 72 : 24, 24, 8, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = "#ffffff";
  context.font = "bold 6px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(roleCodes[role.id] || role.id.slice(0, 3).toUpperCase(), direction === "left" ? 72 : 24, 24.5, 13);
  context.restore();
}

function drawFrame(context, pose, role, accent, direction, phase) {
  const bob = [1, 0, 1, 2][phase];
  const sway = [-1.4, 0.8, 1.4, -0.8][phase] * (direction === "up" ? 0.55 : 1);
  const stride = [-1, 1, 1, -1][phase];
  context.save();
  context.translate(frameWidth / 2 + stride, frameHeight - 4 + bob);
  context.rotate((sway * Math.PI) / 180);
  context.drawImage(pose, -frameWidth / 2, -frameHeight + 4);
  context.restore();
  drawRoleIdentity(context, role, accent, direction);
}

function createDirectionalSheet(pose, role, accent, direction) {
  const sheet = createCanvas(frameWidth * frameCount, frameHeight);
  const context = sheet.getContext("2d");
  context.imageSmoothingEnabled = false;
  for (let phase = 0; phase < frameCount; phase += 1) {
    context.save();
    context.translate(phase * frameWidth, 0);
    drawFrame(context, pose, role, accent, direction, phase);
    context.restore();
  }
  return sheet;
}

function drawActivityAccessory(context, state, accent, phase) {
  const pulse = phase % 2 === 0 ? 1 : 0;
  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = 2;
  context.strokeStyle = "#ffffff";
  context.fillStyle = accent;
  if (state === "thinking") {
    for (let index = 0; index < 3; index += 1) {
      context.beginPath();
      context.arc(70 + index * 5, 22 - index * 4 - pulse, 2 + index * 0.5, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
  } else if (state === "typing") {
    context.fillRect(27, 76 + pulse, 42, 12);
    context.strokeRect(27, 76 + pulse, 42, 12);
    context.fillStyle = "#dbeafe";
    context.fillRect(31, 79 + pulse, 34, 5);
  } else if (state === "meeting") {
    context.beginPath();
    context.roundRect(61, 22 - pulse, 24, 14, 4);
    context.fill();
    context.stroke();
    context.beginPath();
    context.moveTo(67, 35 - pulse);
    context.lineTo(64, 41 - pulse);
    context.lineTo(73, 35 - pulse);
    context.fill();
  } else if (state === "reviewing") {
    context.beginPath();
    context.arc(73, 30 - pulse, 8, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(79, 36 - pulse);
    context.lineTo(86, 43 - pulse);
    context.stroke();
  } else if (state === "blocked") {
    context.fillStyle = "#ef4444";
    context.beginPath();
    context.moveTo(74, 18 - pulse);
    context.lineTo(87, 41 - pulse);
    context.lineTo(61, 41 - pulse);
    context.closePath();
    context.fill();
    context.stroke();
    context.fillStyle = "#ffffff";
    context.fillRect(72.5, 25 - pulse, 3, 8);
    context.fillRect(72.5, 36 - pulse, 3, 3);
  } else if (state === "delivering") {
    context.fillStyle = "#f59e0b";
    context.fillRect(61, 70 - pulse, 25, 20);
    context.strokeRect(61, 70 - pulse, 25, 20);
    context.beginPath();
    context.moveTo(61, 76 - pulse);
    context.lineTo(73.5, 82 - pulse);
    context.lineTo(86, 76 - pulse);
    context.stroke();
  } else if (state === "done") {
    context.fillStyle = "#22c55e";
    context.beginPath();
    context.arc(74, 29 - pulse, 12, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.strokeStyle = "#ffffff";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(68, 29 - pulse);
    context.lineTo(72, 34 - pulse);
    context.lineTo(81, 24 - pulse);
    context.stroke();
  }
  context.restore();
}

function createActivitySheet(pose, role, accent, state) {
  const sheet = createCanvas(frameWidth * activityFrameCount, frameHeight);
  const context = sheet.getContext("2d");
  context.imageSmoothingEnabled = false;
  const bob = [1, 0, 1, 2, 1, 0];
  const sway = [-1.2, 0.6, 1.2, 0, -0.8, 0.5];
  for (let phase = 0; phase < activityFrameCount; phase += 1) {
    context.save();
    context.translate(phase * frameWidth, 0);
    context.save();
    context.translate(frameWidth / 2, frameHeight - 4 + bob[phase]);
    context.rotate((sway[phase] * Math.PI) / 180);
    context.drawImage(pose, -frameWidth / 2, -frameHeight + 4);
    context.restore();
    drawRoleIdentity(context, role, accent, "down");
    drawActivityAccessory(context, state, accent, phase);
    context.restore();
  }
  return sheet;
}

async function build() {
  for (const file of Object.values(sourceFiles)) {
    if (!fs.existsSync(file)) throw new Error(`Missing generated turnaround source: ${file}`);
  }
  fs.mkdirSync(outputDir, { recursive: true });
  fs.rmSync(roleOutputDir, { recursive: true, force: true });
  fs.mkdirSync(roleOutputDir, { recursive: true });

  const sources = new Map(await Promise.all(Object.entries(sourceFiles).map(async ([batch, file]) => [batch, await loadImage(file)])));
  const directory = normalizeOrganizationDirectory({});
  const departmentById = new Map(directory.departments.map((department) => [department.id, department]));
  const poses = new Map();
  for (const [roleId, sourceConfig] of Object.entries(roleSources)) {
    const source = sources.get(sourceConfig.batch);
    for (const [direction, column] of Object.entries(directionColumns)) {
      const { cell, bounds } = turnaroundCell(source, sourceConfig.row, column);
      poses.set(`${roleId}:${direction}`, normalizePose(cell, bounds));
    }
  }

  const roster = createCanvas(frameWidth * 5, frameHeight * 4);
  const rosterContext = roster.getContext("2d");
  rosterContext.imageSmoothingEnabled = false;
  const personas = {};
  directory.roleTemplates.forEach((role, index) => {
    const sourceConfig = roleSources[role.id];
    if (!sourceConfig) throw new Error(`Missing formal source mapping for role ${role.id}`);
    const department = departmentById.get(role.departmentId) || { accent: "#2563eb", name: role.departmentId };
    const roleSlug = role.id.replace(/[^a-z0-9_-]/gi, "-");
    const idleFile = path.join(roleOutputDir, `${roleSlug}-idle.png`);
    const front = poses.get(`${role.id}:down`);
    const idle = createCanvas(frameWidth, frameHeight);
    const idleContext = idle.getContext("2d");
    idleContext.imageSmoothingEnabled = false;
    idleContext.drawImage(front, 0, 0);
    drawRoleIdentity(idleContext, role, department.accent, "down");
    writePng(idle, idleFile);

    const sheets = {};
    for (const direction of Object.keys(directionColumns)) {
      const sheetFile = path.join(roleOutputDir, `${roleSlug}-walk-${direction}.png`);
      const sheet = createDirectionalSheet(poses.get(`${role.id}:${direction}`), role, department.accent, direction);
      writePng(sheet, sheetFile);
      sheets[`walk_${direction}`] = {
        source: `/assets/office/roles/${roleSlug}-walk-${direction}.png`,
        frameWidth,
        frameHeight,
        frameCount,
      };
    }
    for (const state of activityStates) {
      const sheetFile = path.join(roleOutputDir, `${roleSlug}-${state}.png`);
      const sheet = createActivitySheet(front, role, department.accent, state);
      writePng(sheet, sheetFile);
      sheets[state] = {
        source: `/assets/office/roles/${roleSlug}-${state}.png`,
        frameWidth,
        frameHeight,
        frameCount: activityFrameCount,
      };
    }

    rosterContext.drawImage(idle, (index % 5) * frameWidth, Math.floor(index / 5) * frameHeight);
    personas[role.id] = {
      roleId: role.id,
      title: role.title,
      displayName: role.displayName,
      departmentId: role.departmentId,
      departmentAccent: department.accent,
      sourceBatch: sourceConfig.batch,
      sourceRow: sourceConfig.row,
      idle: {
        source: `/assets/office/roles/${roleSlug}-idle.png`,
        frame: { x: 0, y: 0, width: frameWidth, height: frameHeight },
      },
      sheets,
      states: {
        idle: buildState([], 1, false, "idle"),
        walk_up: buildState([0, 1, 2, 3], 9, true, "walk_up"),
        walk_down: buildState([0, 1, 2, 3], 9, true, "walk_down"),
        walk_left: buildState([0, 1, 2, 3], 9, true, "walk_left"),
        walk_right: buildState([0, 1, 2, 3], 9, true, "walk_right"),
        thinking: buildState([0, 1, 2, 3, 4, 5], 5, true, "thinking"),
        typing: buildState([0, 1, 2, 3, 4, 5], 9, true, "typing"),
        meeting: buildState([0, 1, 2, 3, 4, 5], 6, true, "meeting"),
        reviewing: buildState([0, 1, 2, 3, 4, 5], 6, true, "reviewing"),
        blocked: buildState([0, 1, 2, 3, 4, 5], 4, true, "blocked"),
        delivering: buildState([0, 1, 2, 3, 4, 5], 10, true, "delivering"),
        done: buildState([0, 1, 2, 3, 4, 5], 6, false, "done"),
      },
    };
  });
  writePng(roster, rosterFile);

  const manifest = {
    schemaVersion: "lamboo.office-character-atlas.v4",
    generatedFrom: [
      ...Object.values(sourceFiles).map((file) => path.relative(root, file).replaceAll("\\", "/")),
      "packages/organization-runtime ROLE_TEMPLATES",
    ],
    sourceSha256: Object.fromEntries(Object.entries(sourceFiles).map(([batch, file]) => [batch, sha256(file)])),
    roleCount: directory.roleTemplates.length,
    frame: { width: frameWidth, height: frameHeight, walkFrames: frameCount, activityFrames: activityFrameCount },
    stateContract: [
      "idle",
      "walk_up",
      "walk_down",
      "walk_left",
      "walk_right",
      "thinking",
      "typing",
      "meeting",
      "reviewing",
      "blocked",
      "delivering",
      "done",
    ],
    directionalFallback: null,
    personas,
  };
  fs.writeFileSync(outputFile, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    ok: true,
    manifest: path.relative(root, outputFile),
    roleCount: manifest.roleCount,
    files: fs.readdirSync(roleOutputDir).length,
    schemaVersion: manifest.schemaVersion,
    sourceSha256: Object.fromEntries(Object.entries(manifest.sourceSha256).map(([batch, digest]) => [batch, digest.slice(0, 12)])),
  }, null, 2));
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
