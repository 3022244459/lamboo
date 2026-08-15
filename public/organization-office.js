(function initializeLambooOffice(global) {
  "use strict";

  const PIXI = global.PIXI;
  const roomLayout = {
    executive: { x: 0.37, y: 0.04, width: 0.26, height: 0.24 },
    planning: { x: 0.025, y: 0.04, width: 0.31, height: 0.27 },
    design: { x: 0.025, y: 0.36, width: 0.31, height: 0.27 },
    engineering: { x: 0.025, y: 0.68, width: 0.47, height: 0.28 },
    quality: { x: 0.52, y: 0.68, width: 0.455, height: 0.28 },
    operations: { x: 0.665, y: 0.04, width: 0.31, height: 0.27 },
    customer_success: { x: 0.665, y: 0.36, width: 0.31, height: 0.27 },
  };
  const statusColors = {
    idle: 0x94a3b8,
    online: 0x16a34a,
    thinking: 0xf59e0b,
    working: 0x2563eb,
    reviewing: 0x7c3aed,
    blocked: 0xdc2626,
    done: 0x16a34a,
  };
  // The panorama is a single designed scene, not a fluid dashboard grid. Keep
  // its geometry tied to width so temporary CEO cards cannot flatten or grow
  // rooms while a mission is being planned, blocked, resumed, or verified.
  const officeSceneAspectRatio = 8 / 3;
  let activeScene = null;
  let generation = 0;
  const rememberedPositions = new Map();
  let characterManifestPromise = null;
  const characterAssetRevision = "20260717-role-atlas-5";

  function loadCharacterManifest() {
    if (!characterManifestPromise) {
      characterManifestPromise = fetch(`/assets/office/character-atlas.json?v=${characterAssetRevision}`, { cache: "force-cache" })
        .then((response) => {
          if (!response.ok) throw new Error(`Character atlas ${response.status}`);
          return response.json();
        });
    }
    return characterManifestPromise;
  }

  function color(value, fallback) {
    const normalized = String(value || "").replace("#", "");
    const parsed = Number.parseInt(normalized, 16);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function statusOf(payload, employee) {
    return String(payload.organization?.runtime?.employeeStates?.[employee.id]?.status || employee.status || "idle").toLowerCase();
  }

  function scenePayloadSignature(payload = {}) {
    const employeeStates = payload.organization?.runtime?.employeeStates || {};
    return JSON.stringify({
      missionId: payload.missionId || "",
      assignments: (payload.assignments || []).map((item) => [
        item.taskId || "",
        item.agentInstanceId || item.roleId || "",
        item.status || "",
      ]),
      employeeStates: Object.keys(employeeStates).sort().map((employeeId) => [
        employeeId,
        employeeStates[employeeId]?.status || "",
      ]),
    });
  }

  function sceneRosterSignature(payload = {}) {
    return JSON.stringify({
      departments: (payload.organization?.departments || []).map((item) => [item.id, item.name, item.accent]),
      roster: (payload.organization?.roster || []).filter((item) => item.enabled !== false).map((item) => [
        item.id,
        item.departmentId,
        item.roleId,
        item.displayName,
        item.spriteKey,
      ]),
    });
  }

  function roomRect(departmentId, width, height) {
    const source = roomLayout[departmentId] || roomLayout.executive;
    return {
      x: source.x * width,
      y: source.y * height,
      width: source.width * width,
      height: source.height * height,
    };
  }

  function textNode(text, style) {
    return new PIXI.Text({ text: String(text || ""), style });
  }

  class OfficeScene {
    constructor(host, payload, onSelect, token) {
      this.host = host;
      this.payload = payload;
      this.payloadSignature = scenePayloadSignature(payload);
      this.rosterSignature = sceneRosterSignature(payload);
      this.onSelect = typeof onSelect === "function" ? onSelect : () => {};
      this.token = token;
      this.app = null;
      this.world = null;
      this.employeeNodes = new Map();
      this.departmentStateNodes = new Map();
      this.handoffNodes = [];
      this.characterManifest = null;
      this.characterTextures = new Map();
      this.elapsed = 0;
      this.reducedMotion = global.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
      this.lowPower = this.reducedMotion || Number(global.navigator?.hardwareConcurrency || 8) <= 4;
      this.destroyed = false;
      this.resizeObserver = null;
      this.resizeFrame = 0;
      this.layoutWidth = 0;
      this.layoutHeight = 0;
      this.transitionTimer = 0;
      this.pendingPayload = null;
      this.buildRevision = 0;
    }

    readLayoutSize() {
      const width = Math.max(320, Math.round(this.host?.clientWidth || 960));
      return {
        width,
        height: Math.max(120, Math.round(width / officeSceneAspectRatio)),
      };
    }

    rememberEmployeePositions() {
      const width = Math.max(1, this.layoutWidth);
      const height = Math.max(1, this.layoutHeight);
      for (const [employeeId, item] of this.employeeNodes) {
        rememberedPositions.set(employeeId, {
          normalizedX: item.node.x / width,
          normalizedY: item.node.y / height,
        });
      }
    }

    async start() {
      if (!PIXI || !this.host) throw new Error("PixiJS office runtime is unavailable");
      const app = new PIXI.Application();
      await app.init({
        resizeTo: this.host,
        antialias: !this.lowPower,
        autoDensity: true,
        resolution: Math.min(2, global.devicePixelRatio || 1),
        backgroundAlpha: 0,
        preference: "webgl",
      });
      if (this.destroyed || this.token !== generation) {
        app.destroy(true);
        return;
      }
      this.app = app;
      this.host.replaceChildren(app.canvas);
      app.canvas.className = "office-pixi-canvas";
      app.canvas.setAttribute("aria-label", "Event-driven AI office canvas");
      app.canvas.setAttribute("role", "img");
      this.world = new PIXI.Container();
      app.stage.addChild(this.world);
      await this.build();
      this.observeHostSize();
      app.ticker.maxFPS = this.lowPower ? 24 : 60;
      app.ticker.add((ticker) => this.tick(ticker.deltaMS));
      this.host.dataset.officeReady = "true";
      this.host.closest(".office-floor")?.classList.add("pixi-ready");
    }

    async build() {
      if (!this.app || !this.world) return;
      const revision = ++this.buildRevision;
      if (this.employeeNodes.size) this.rememberEmployeePositions();
      this.world.removeChildren();
      this.employeeNodes.clear();
      this.departmentStateNodes.clear();
      this.handoffNodes = [];
      const { width, height } = this.readLayoutSize();
      this.layoutWidth = width;
      this.layoutHeight = height;
      this.drawArchitecturalShell(width, height);
      this.drawCorridors(width, height);
      const departments = this.payload.organization?.departments || [];
      for (const department of departments) this.drawDepartment(department, width, height);
      const characterManifest = await loadCharacterManifest();
      if (this.destroyed || revision !== this.buildRevision) return;
      this.characterManifest = characterManifest;
      await this.drawEmployees(width, height, revision);
    }

    observeHostSize() {
      if (!global.ResizeObserver || !this.host) return;
      this.resizeObserver = new global.ResizeObserver(() => {
        if (this.destroyed || this.resizeFrame) return;
        this.resizeFrame = global.requestAnimationFrame(async () => {
          this.resizeFrame = 0;
          const { width } = this.readLayoutSize();
          // Height changes here are usually caused by transient mission UI.
          // The panorama scene only relayouts when its actual horizontal
          // viewport changes.
          if (Math.abs(width - this.layoutWidth) < 2) return;
          await this.build();
        });
      });
      this.resizeObserver.observe(this.host);
    }

    drawArchitecturalShell(width, height) {
      const floor = new PIXI.Graphics()
        .roundRect(0, 0, width, height, 10)
        .fill({ color: 0xe9eef3 })
        .stroke({ color: 0x8fa2b4, width: 2 });
      const tile = Math.max(22, Math.round(width / 42));
      for (let x = 8; x < width - 8; x += tile) {
        floor.moveTo(x, 8).lineTo(x, height - 8).stroke({ color: 0xd5dee7, width: 0.6, alpha: 0.72 });
      }
      for (let y = 8; y < height - 8; y += tile) {
        floor.moveTo(8, y).lineTo(width - 8, y).stroke({ color: 0xd5dee7, width: 0.6, alpha: 0.72 });
      }
      this.world.addChild(floor);
      const topWindows = new PIXI.Graphics();
      for (let index = 0; index < 8; index += 1) {
        const windowWidth = width * 0.075;
        const x = width * 0.055 + index * width * 0.118;
        topWindows.roundRect(x, 6, windowWidth, 8, 2)
          .fill({ color: 0xbfe3f5, alpha: 0.95 })
          .stroke({ color: 0xffffff, width: 1 });
      }
      this.world.addChild(topWindows);
      const reception = new PIXI.Graphics()
        .roundRect(width * 0.018, height * 0.9, width * 0.15, height * 0.045, 8)
        .fill({ color: 0x64748b })
        .stroke({ color: 0xffffff, width: 1.5 });
      this.world.addChild(reception);
      const receptionLabel = textNode("访客接待", { fill: 0xffffff, fontSize: 9, fontWeight: "700", letterSpacing: 0 });
      receptionLabel.anchor.set(0.5);
      receptionLabel.position.set(width * 0.093, height * 0.922);
      this.world.addChild(receptionLabel);
      this.drawDeliveryCenter(width, height);
    }

    drawDeliveryCenter(width, height) {
      const x = width * 0.825;
      const y = height * 0.88;
      const shell = new PIXI.Graphics()
        .roundRect(x, y, width * 0.15, height * 0.075, 6)
        .fill({ color: 0xecfdf5 })
        .stroke({ color: 0x16a34a, width: 1.2, alpha: 0.75 });
      for (let index = 0; index < 3; index += 1) {
        shell.roundRect(x + 12 + index * 24, y + 24, 18, 13, 2)
          .fill({ color: 0xf8fafc })
          .stroke({ color: 0x94a3b8, width: 0.8 });
      }
      this.world.addChild(shell);
      const label = textNode("交付中心", { fill: 0x166534, fontSize: 9, fontWeight: "800", letterSpacing: 0 });
      label.position.set(x + 9, y + 7);
      this.world.addChild(label);
    }

    drawCorridors(width, height) {
      const corridor = new PIXI.Graphics()
        .roundRect(width * 0.342, height * 0.02, width * 0.315, height * 0.96, 8)
        .fill({ color: 0xd9e4ee, alpha: 0.75 })
        .roundRect(width * 0.015, height * 0.315, width * 0.97, height * 0.045, 6)
        .fill({ color: 0xd9e4ee, alpha: 0.88 })
        .roundRect(width * 0.015, height * 0.635, width * 0.97, height * 0.04, 6)
        .fill({ color: 0xd9e4ee, alpha: 0.88 })
        .moveTo(width * 0.5, height * 0.03)
        .lineTo(width * 0.5, height * 0.97)
        .stroke({ color: 0xffffff, width: 1, alpha: 0.9 })
        .moveTo(width * 0.02, height * 0.337)
        .lineTo(width * 0.98, height * 0.337)
        .stroke({ color: 0xffffff, width: 1, alpha: 0.9 })
        .moveTo(width * 0.02, height * 0.655)
        .lineTo(width * 0.98, height * 0.655)
        .stroke({ color: 0xffffff, width: 1, alpha: 0.9 });
      this.world.addChild(corridor);
      const meeting = new PIXI.Graphics()
        .roundRect(width * 0.405, height * 0.34, width * 0.19, height * 0.27, 8)
        .fill({ color: 0xffffff, alpha: 0.96 })
        .stroke({ color: 0x93a8bd, width: 1.5 });
      this.world.addChild(meeting);
      const label = textNode("项目战情室", { fill: 0x334155, fontSize: 11, fontWeight: "700", letterSpacing: 0 });
      label.anchor.set(0.5);
      label.position.set(width * 0.5, height * 0.38);
      this.world.addChild(label);
      const table = new PIXI.Graphics()
        .roundRect(width * 0.44, height * 0.44, width * 0.12, height * 0.06, 12)
        .fill({ color: 0x8ba2b8 })
        .stroke({ color: 0xffffff, width: 2 });
      this.world.addChild(table);
      const chairs = new PIXI.Graphics();
      for (let index = 0; index < 3; index += 1) {
        const offset = index * width * 0.045;
        chairs.roundRect(width * 0.438 + offset, height * 0.415, 13, 9, 3).fill({ color: 0x475569 });
        chairs.roundRect(width * 0.438 + offset, height * 0.51, 13, 9, 3).fill({ color: 0x475569 });
      }
      this.world.addChild(chairs);
    }

    drawDepartment(department, width, height) {
      const room = roomRect(department.id, width, height);
      const accent = color(department.accent, 0x2563eb);
      const shell = new PIXI.Graphics()
        .roundRect(room.x, room.y, room.width, room.height, 8)
        .fill({ color: 0xffffff, alpha: 0.96 })
        .stroke({ color: accent, width: 1.5, alpha: 0.5 })
        .rect(room.x, room.y, room.width, 5)
        .fill({ color: accent, alpha: 0.9 });
      this.world.addChild(shell);
      this.drawRoomFixtures(department, room, accent);
      const title = textNode(department.name || department.shortName || department.id, {
        fill: 0x0f172a,
        fontSize: 12,
        fontWeight: "700",
        letterSpacing: 0,
      });
      title.position.set(room.x + 10, room.y + 11);
      this.world.addChild(title);
      const roster = (this.payload.organization?.roster || []).filter((employee) => employee.departmentId === department.id && employee.enabled !== false);
      const active = roster.filter((employee) => !["idle", "online", "done", "blocked"].includes(statusOf(this.payload, employee))).length;
      const state = textNode(active ? `${active}/${roster.length} active` : `${roster.length} ready`, {
        fill: active ? accent : 0x64748b,
        fontSize: 9,
        fontWeight: "600",
        letterSpacing: 0,
      });
      state.anchor.set(1, 0);
      state.position.set(room.x + room.width - 9, room.y + 13);
      this.world.addChild(state);
      this.departmentStateNodes.set(department.id, { node: state, accent });
      const deskRows = Math.max(1, Math.ceil(roster.length / 3));
      roster.forEach((employee, index) => {
        const column = index % 3;
        const row = Math.floor(index / 3);
        const deskWidth = Math.min(54, (room.width - 28) / 3);
        const deskX = room.x + 14 + column * ((room.width - 28) / 3) + deskWidth * 0.05;
        const deskY = room.y + 52 + row * Math.max(42, (room.height - 61) / deskRows);
        this.drawDesk(deskX, deskY, deskWidth * 0.9, accent, index);
      });
    }

    drawRoomFixtures(department, room, accent) {
      const fixtures = new PIXI.Graphics();
      const doorX = room.x + room.width * 0.48;
      fixtures.rect(doorX, room.y + room.height - 4, Math.min(24, room.width * 0.16), 7)
        .fill({ color: 0xe9eef3 });
      fixtures.moveTo(doorX - 19, room.y + room.height - 3)
        .arc(doorX, room.y + room.height - 3, 19, Math.PI, Math.PI * 1.5)
        .stroke({ color: 0x94a3b8, width: 0.8, alpha: 0.9 });
      const plantX = room.x + room.width - 15;
      const plantY = room.y + room.height - 15;
      fixtures.roundRect(plantX - 4, plantY, 9, 8, 2).fill({ color: 0x9a6a3a });
      fixtures.circle(plantX, plantY - 5, 6).fill({ color: 0x22c55e, alpha: 0.88 });
      fixtures.circle(plantX - 5, plantY - 2, 4).fill({ color: 0x16a34a, alpha: 0.9 });
      fixtures.circle(plantX + 5, plantY - 2, 4).fill({ color: 0x15803d, alpha: 0.9 });
      if (department.id === "design") {
        fixtures.roundRect(room.x + 8, room.y + room.height - 27, 16, 18, 3).fill({ color: 0xf8fafc }).stroke({ color: accent, width: 1 });
        fixtures.circle(room.x + 16, room.y + room.height - 18, 5).fill({ color: 0xdb2777, alpha: 0.72 });
      } else if (department.id === "engineering") {
        fixtures.roundRect(room.x + 8, room.y + room.height - 28, 19, 20, 3).fill({ color: 0x1e293b });
        fixtures.circle(room.x + 13, room.y + room.height - 22, 1.5).fill({ color: 0x22c55e });
        fixtures.circle(room.x + 13, room.y + room.height - 16, 1.5).fill({ color: 0x38bdf8 });
      } else if (department.id === "quality") {
        fixtures.roundRect(room.x + 8, room.y + room.height - 25, 18, 16, 3).fill({ color: 0xf0fdf4 }).stroke({ color: 0x16a34a, width: 1 });
        fixtures.moveTo(room.x + 12, room.y + room.height - 17).lineTo(room.x + 16, room.y + room.height - 13).lineTo(room.x + 23, room.y + room.height - 21).stroke({ color: 0x16a34a, width: 1.5 });
      } else {
        fixtures.roundRect(room.x + 8, room.y + room.height - 25, 18, 16, 3).fill({ color: 0xf8fafc }).stroke({ color: 0x94a3b8, width: 1 });
      }
      this.world.addChild(fixtures);
    }

    drawDesk(x, y, width, accent, index) {
      const desk = new PIXI.Graphics()
        .roundRect(x, y, width, 16, 4)
        .fill({ color: 0xdbe5ef })
        .stroke({ color: 0xaebfce, width: 1 })
        .roundRect(x + width * 0.32, y - 7, width * 0.36, 9, 2)
        .fill({ color: 0x334155 })
        .rect(x + width * 0.48, y + 2, 2, 4)
        .fill({ color: 0x64748b })
        .roundRect(x + width * 0.36, y + 20, width * 0.3, 8, 3)
        .fill({ color: index % 2 ? 0x475569 : accent, alpha: 0.82 });
      this.world.addChild(desk);
    }

    employeeDeskPosition(employee, index, width, height) {
      const room = roomRect(employee.departmentId, width, height);
      const peers = (this.payload.organization?.roster || []).filter((item) => item.departmentId === employee.departmentId && item.enabled !== false);
      const peerIndex = Math.max(0, peers.findIndex((item) => item.id === employee.id));
      const column = peerIndex % 3;
      const row = Math.floor(peerIndex / 3);
      const rows = Math.max(1, Math.ceil(peers.length / 3));
      return {
        x: room.x + 26 + column * ((room.width - 42) / 3),
        y: room.y + 69 + row * Math.max(42, (room.height - 67) / rows),
      };
    }

    employeeTarget(employee, index, width, height) {
      const status = statusOf(this.payload, employee);
      const base = this.employeeDeskPosition(employee, index, width, height);
      if (status === "thinking") return { x: width * 0.46 + (index % 4) * 28, y: height * 0.51 };
      if (status === "reviewing") {
        const quality = roomRect("quality", width, height);
        return { x: quality.x + 38 + (index % 5) * 42, y: quality.y + quality.height * 0.7 };
      }
      // A blocked task is stopped, not an active meeting. Keep the employee at
      // their desk and communicate the blocker through color/animation.
      if (status === "blocked") return base;
      if (status === "done") return { x: width * 0.91 - (index % 4) * 30, y: height * 0.92 };
      return base;
    }

    animationState(status) {
      if (status === "thinking") return "thinking";
      if (status === "working") return "typing";
      if (status === "reviewing") return "reviewing";
      if (status === "blocked") return "blocked";
      if (status === "done") return "done";
      return "idle";
    }

    animationFrames(personaKey, state) {
      const cacheKey = `${personaKey}:${state}`;
      if (this.characterTextures.has(cacheKey)) return this.characterTextures.get(cacheKey);
      const personas = this.characterManifest?.personas || {};
      const persona = personas[personaKey] || Object.values(personas)[0];
      if (!persona) return null;
      const definition = persona.states?.[state] || persona.states?.idle || { indices: [], sheet: "idle" };
      let textures;
      if (definition.sheet === "idle" || !definition.indices?.length) {
        textures = [PIXI.Texture.from(persona.idle.source)];
      } else {
        const sheet = persona.sheets?.[definition.sheet] || (definition.sheet === "motion" ? persona.motion : null);
        if (!sheet?.source) return this.animationFrames(personaKey, "idle");
        const baseTexture = PIXI.Texture.from(sheet.source);
        textures = definition.indices.map((index) => new PIXI.Texture({
          source: baseTexture.source,
          frame: new PIXI.Rectangle(
            Number(index || 0) * sheet.frameWidth,
            0,
            sheet.frameWidth,
            sheet.frameHeight,
          ),
        }));
      }
      const result = { definition, textures };
      this.characterTextures.set(cacheKey, result);
      return result;
    }

    setEmployeeAnimation(item, nextState) {
      if (!item?.sprite || item.animationState === nextState) return;
      const animation = this.animationFrames(item.personaKey, nextState);
      if (!animation?.textures?.length) return;
      item.animationState = nextState;
      item.sprite.textures = animation.textures;
      item.sprite.animationSpeed = Number(animation.definition.fps || 8) / 60;
      item.sprite.loop = animation.definition.loop !== false;
      item.sprite.gotoAndStop(0);
      if (!this.reducedMotion && animation.textures.length > 1) item.sprite.play();
    }

    async drawEmployees(width, height, revision = this.buildRevision) {
      const roster = (this.payload.organization?.roster || []).filter((employee) => employee.enabled !== false);
      const textureUrls = [...new Set(roster.flatMap((employee) => {
        const personas = this.characterManifest?.personas || {};
        const persona = personas[employee.roleId] || personas[employee.spriteKey] || Object.values(personas)[0];
        return persona
          ? [persona.idle.source, persona.motion?.source, ...Object.values(persona.sheets || {}).map((sheet) => sheet.source)].filter(Boolean)
          : [`/assets/agents/${employee.spriteKey || "cs"}.png`];
      }))];
      await Promise.all(textureUrls.map((url) => PIXI.Assets.load(url).catch(() => null)));
      if (this.destroyed || revision !== this.buildRevision) return;
      roster.forEach((employee, index) => {
        const node = new PIXI.Container();
        node.eventMode = "static";
        node.cursor = "pointer";
        node.accessible = true;
        node.accessibleTitle = `${employee.displayName || employee.title}: ${statusOf(this.payload, employee)}`;
        const personas = this.characterManifest?.personas || {};
        const personaKey = personas[employee.roleId]
          ? employee.roleId
          : (personas[employee.spriteKey] ? employee.spriteKey : Object.keys(personas)[0]);
        const initialAnimation = this.animationFrames(personaKey, this.animationState(statusOf(this.payload, employee)));
        const fallbackSource = personas[personaKey]?.idle?.source || `/assets/agents/${employee.spriteKey || "cs"}.png`;
        const textures = initialAnimation?.textures?.length ? initialAnimation.textures : [PIXI.Texture.from(fallbackSource)];
        const sprite = new PIXI.AnimatedSprite(textures);
        sprite.anchor.set(0.5, 1);
        const room = roomRect(employee.departmentId, width, height);
        const peerCount = Math.max(1, (this.payload.organization?.roster || [])
          .filter((item) => item.departmentId === employee.departmentId && item.enabled !== false).length);
        const rowCount = Math.max(1, Math.ceil(peerCount / 3));
        const availablePerRow = Math.max(32, (room.height - 48) / rowCount);
        const targetHeight = Math.min(employee.roleId === "ceo" ? 50 : 42, Math.max(30, availablePerRow - 5));
        const naturalHeight = Math.max(1, textures[0]?.height || targetHeight);
        const baseScale = targetHeight / naturalHeight;
        sprite.scale.set(baseScale);
        sprite.animationSpeed = Number(initialAnimation?.definition?.fps || 8) / 60;
        sprite.loop = initialAnimation?.definition?.loop !== false;
        if (!this.reducedMotion && textures.length > 1) sprite.play();
        sprite.position.set(0, 5);
        node.addChild(sprite);
        const accent = color((this.payload.organization?.departments || []).find((item) => item.id === employee.departmentId)?.accent, 0x2563eb);
        const badge = new PIXI.Graphics().circle(15, -33, 8).fill({ color: accent }).stroke({ color: 0xffffff, width: 1.5 });
        node.addChild(badge);
        const emblem = textNode(employee.avatar?.emblem || String(index + 1), { fill: 0xffffff, fontSize: 7, fontWeight: "800", letterSpacing: 0 });
        emblem.anchor.set(0.5);
        emblem.position.set(15, -33);
        node.addChild(emblem);
        const status = statusOf(this.payload, employee);
        const indicator = new PIXI.Graphics().circle(-15, -5, 4).fill({ color: statusColors[status] || statusColors.idle }).stroke({ color: 0xffffff, width: 1 });
        node.addChild(indicator);
        const name = textNode(employee.displayName || employee.title, { fill: 0x334155, fontSize: 8, fontWeight: "700", letterSpacing: 0 });
        name.anchor.set(0.5, 0);
        name.position.set(0, 7);
        node.addChild(name);
        const target = this.employeeTarget(employee, index, width, height);
        const remembered = rememberedPositions.get(employee.id);
        const rememberedX = Number.isFinite(remembered?.normalizedX)
          ? remembered.normalizedX * width
          : target.x;
        const rememberedY = Number.isFinite(remembered?.normalizedY)
          ? remembered.normalizedY * height
          : target.y;
        node.position.set(rememberedX, rememberedY);
        node.on("pointertap", () => this.onSelect(employee.id));
        this.world.addChild(node);
        this.employeeNodes.set(employee.id, {
          employee,
          node,
          sprite,
          indicator,
          target,
          status,
          index,
          personaKey,
          baseScale,
          direction: "down",
          animationState: this.animationState(status),
        });
      });
    }

    tick(deltaMs) {
      if (this.destroyed) return;
      const delta = Math.min(50, Number(deltaMs || 16));
      this.elapsed += delta;
      const motion = this.reducedMotion ? 1 : Math.min(1, delta / 240);
      for (const item of this.employeeNodes.values()) {
        const deltaX = item.target.x - item.node.x;
        const deltaY = item.target.y - item.node.y;
        const distance = Math.hypot(deltaX, deltaY);
        if (distance > 3) {
          if (Math.abs(deltaX) > Math.abs(deltaY)) item.direction = deltaX < 0 ? "left" : "right";
          else item.direction = deltaY < 0 ? "up" : "down";
          this.setEmployeeAnimation(item, `walk_${item.direction}`);
          item.sprite.scale.x = Math.abs(item.baseScale);
          item.sprite.scale.y = Math.abs(item.baseScale);
        } else {
          this.setEmployeeAnimation(item, this.animationState(item.status));
          item.sprite.scale.x = Math.abs(item.baseScale);
          item.sprite.scale.y = Math.abs(item.baseScale);
        }
        item.node.x += (item.target.x - item.node.x) * motion;
        item.node.y += (item.target.y - item.node.y) * motion;
        if (!this.reducedMotion && ["working", "thinking", "reviewing"].includes(item.status)) {
          item.sprite.y = 5 + Math.sin(this.elapsed / 170 + item.index) * 1.8;
          item.sprite.rotation = Math.sin(this.elapsed / 280 + item.index) * 0.025;
        }
        if (!this.reducedMotion && item.status === "blocked") item.node.x += Math.sin(this.elapsed / 65) * 0.4;
      }
      if (!this.reducedMotion) {
        for (const handoff of this.handoffNodes) {
          handoff.progress = (handoff.progress + delta / 2200) % 1;
          handoff.courier.position.set(
            (handoff.to.x - handoff.from.x) * handoff.progress,
            (handoff.to.y - handoff.from.y) * handoff.progress,
          );
        }
      }
    }

    updateDepartmentStates() {
      for (const department of this.payload.organization?.departments || []) {
        const item = this.departmentStateNodes.get(department.id);
        if (!item?.node) continue;
        const roster = (this.payload.organization?.roster || []).filter((employee) => employee.departmentId === department.id && employee.enabled !== false);
        const active = roster.filter((employee) => !["idle", "online", "done", "blocked"].includes(statusOf(this.payload, employee))).length;
        item.node.text = active ? `${active}/${roster.length} active` : `${roster.length} ready`;
        item.node.style.fill = active ? item.accent : 0x64748b;
      }
    }

    applyEmployeePayload(payload, { forceDesk = false } = {}) {
      this.payload = payload;
      const rosterById = new Map((payload.organization?.roster || []).map((employee) => [employee.id, employee]));
      for (const [employeeId, item] of this.employeeNodes) {
        const employee = rosterById.get(employeeId);
        if (!employee) continue;
        const status = forceDesk ? (employee.roleId === "ceo" ? "online" : "idle") : statusOf(payload, employee);
        item.employee = employee;
        item.status = status;
        item.target = forceDesk
          ? this.employeeDeskPosition(employee, item.index, this.layoutWidth, this.layoutHeight)
          : this.employeeTarget(employee, item.index, this.layoutWidth, this.layoutHeight);
        item.node.accessibleTitle = `${employee.displayName || employee.title}: ${status}`;
        item.indicator.clear()
          .circle(-15, -5, 4)
          .fill({ color: statusColors[status] || statusColors.idle })
          .stroke({ color: 0xffffff, width: 1 });
      }
      this.updateDepartmentStates();
    }

    update(payload) {
      const nextSignature = scenePayloadSignature(payload);
      if (nextSignature === this.payloadSignature) return this;
      const nextRosterSignature = sceneRosterSignature(payload);
      if (nextRosterSignature !== this.rosterSignature || !this.employeeNodes.size) {
        this.rememberEmployeePositions();
        if (this.transitionTimer) global.clearTimeout(this.transitionTimer);
        this.transitionTimer = 0;
        this.pendingPayload = null;
        this.payload = payload;
        this.payloadSignature = nextSignature;
        this.rosterSignature = nextRosterSignature;
        return this.build();
      }

      const nextMissionId = String(payload.missionId || "");
      if (this.transitionTimer && nextMissionId === String(this.pendingPayload?.missionId || "")) {
        this.pendingPayload = payload;
        this.payloadSignature = nextSignature;
        return this;
      }
      const previousMissionId = String(this.payload?.missionId || "");
      this.payloadSignature = nextSignature;
      this.rosterSignature = nextRosterSignature;
      if (previousMissionId && nextMissionId && previousMissionId !== nextMissionId) {
        this.pendingPayload = payload;
        this.applyEmployeePayload(payload, { forceDesk: true });
        this.transitionTimer = global.setTimeout(() => {
          this.transitionTimer = 0;
          const pending = this.pendingPayload;
          this.pendingPayload = null;
          if (!this.destroyed && pending) this.applyEmployeePayload(pending);
        }, this.reducedMotion ? 0 : 420);
        return this;
      }
      this.applyEmployeePayload(payload);
      return this;
    }

    destroy() {
      this.destroyed = true;
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      if (this.resizeFrame) global.cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = 0;
      if (this.transitionTimer) global.clearTimeout(this.transitionTimer);
      this.transitionTimer = 0;
      this.pendingPayload = null;
      this.rememberEmployeePositions();
      if (this.host) delete this.host.dataset.officeReady;
      if (this.app?.canvas?.style) this.app.canvas.style.pointerEvents = "none";
      this.app?.destroy(true, { children: true });
      this.app = null;
      this.world = null;
      this.employeeNodes.clear();
      this.departmentStateNodes.clear();
    }
  }

  async function mount(host, payload, onSelect) {
    destroy();
    const token = ++generation;
    const scene = new OfficeScene(host, payload || {}, onSelect, token);
    activeScene = scene;
    try {
      await scene.start();
    } catch (error) {
      if (token !== generation) return null;
      host.dataset.officeError = error?.message || "Office canvas failed";
      host.closest(".office-floor")?.classList.add("pixi-fallback");
      global.lambooOfficeError = host.dataset.officeError;
    }
    return scene;
  }

  function update(payload) {
    return activeScene?.update(payload || {});
  }

  function selectEmployee(employeeId) {
    if (!activeScene) return false;
    activeScene.onSelect(String(employeeId || ""));
    return true;
  }

  function inspect() {
    if (!activeScene?.app) return { ready: false };
    const employees = [...activeScene.employeeNodes.values()];
    return {
      ready: true,
      renderer: activeScene.app.renderer?.type || "webgl",
      employees: activeScene.employeeNodes.size,
      missionId: String(activeScene.payload?.missionId || ""),
      transitioning: Boolean(activeScene.transitionTimer),
      employeeStates: employees.map((item) => ({
        employeeId: item.employee.id,
        status: item.status,
        x: Math.round(item.node.x),
        y: Math.round(item.node.y),
        targetX: Math.round(item.target.x),
        targetY: Math.round(item.target.y),
      })),
      animatedEmployees: employees.filter((item) => item.sprite instanceof PIXI.AnimatedSprite).length,
      rolePersonaEmployees: employees.filter((item) => item.personaKey === item.employee.roleId).length,
      uniquePersonaKeys: [...new Set(employees.map((item) => item.personaKey))],
      directionalStates: employees
        .filter((item) => /^walk_/.test(item.animationState || ""))
        .map((item) => ({ employeeId: item.employee.id, state: item.animationState, personaKey: item.personaKey })),
      manifest: activeScene.characterManifest?.schemaVersion || "",
      supportedStates: activeScene.characterManifest?.stateContract || [],
      directionalEmployees: employees.filter((item) => /^walk_/.test(item.animationState || "")).length,
      lowPower: activeScene.lowPower,
      reducedMotion: activeScene.reducedMotion,
      layoutWidth: activeScene.layoutWidth,
      layoutHeight: activeScene.layoutHeight,
      layoutAspectRatio: activeScene.layoutHeight
        ? Number((activeScene.layoutWidth / activeScene.layoutHeight).toFixed(4))
        : 0,
      expectedAspectRatio: officeSceneAspectRatio,
      hostWidth: Math.round(activeScene.host?.clientWidth || 0),
      hostHeight: Math.round(activeScene.host?.clientHeight || 0),
      canvasWidth: Math.round(activeScene.app?.canvas?.clientWidth || 0),
      canvasHeight: Math.round(activeScene.app?.canvas?.clientHeight || 0),
      handoffRoutes: activeScene.handoffNodes.length,
    };
  }

  function destroy() {
    generation += 1;
    activeScene?.destroy();
    activeScene = null;
  }

  global.LambooOffice = { destroy, inspect, mount, selectEmployee, update };
})(window);
