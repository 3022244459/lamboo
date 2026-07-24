const {
  HICLAW_RUNTIME_REF,
  buildHiClawTaskHandoff,
  runtimeLock,
} = require("./hiclaw-protocol");

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeBaseUrl(value = "") {
  return String(value || "").trim().replace(/\/+$/g, "");
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function transportConfigStatus(config = {}) {
  const controllerUrl = normalizeBaseUrl(config.controllerUrl || config.endpoint);
  const matrixUrl = normalizeBaseUrl(config.matrixUrl);
  const runtimeRef = String(config.runtimeRef || config.runtime_ref || "").trim();
  const controllerAuthConfigured = Boolean(config.controllerToken || config.authToken)
    || config.allowUnauthenticatedController === true;
  const matrixAuthConfigured = Boolean(config.matrixAccessToken);
  const missing = [];
  const blocking = [];
  if (!controllerUrl) missing.push("HICLAW_CONTROLLER_URL_REQUIRED");
  if (!controllerAuthConfigured) missing.push("HICLAW_CONTROLLER_AUTH_REQUIRED");
  if (!matrixUrl) missing.push("HICLAW_MATRIX_URL_REQUIRED");
  if (!matrixAuthConfigured) missing.push("HICLAW_MATRIX_AUTH_REQUIRED");
  if (!runtimeRef) missing.push("HICLAW_RUNTIME_REF_REQUIRED");
  if (runtimeRef && runtimeRef !== HICLAW_RUNTIME_REF) blocking.push("HICLAW_RUNTIME_REF_MISMATCH");
  if (config.matrixE2EE === true && !config.matrixCryptoAdapter) blocking.push("HICLAW_MATRIX_CRYPTO_ADAPTER_REQUIRED");
  return {
    provider: "AgentTeams",
    engine: "HiClaw",
    status: blocking.length ? "blocked" : missing.length ? "needs_config" : "ready",
    controllerUrl,
    matrixUrl,
    runtimeRef,
    expectedRuntimeRef: HICLAW_RUNTIME_REF,
    controllerAuthConfigured,
    matrixAuthConfigured,
    matrixE2EE: config.matrixE2EE === true,
    missing,
    blocking,
    secretMaterialIncluded: false,
  };
}

async function request(fetchImpl, url, options = {}, acceptedStatuses = []) {
  const timeoutMs = Math.max(1000, Number(options.timeoutMs || 15000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: options.method || "GET",
      headers: options.headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok && !acceptedStatuses.includes(response.status)) {
      const error = new Error(`HTTP ${response.status}`);
      error.code = "HICLAW_HTTP_REQUEST_FAILED";
      error.status = response.status;
      error.response = data;
      throw error;
    }
    return { status: response.status, data, headers: response.headers };
  } finally {
    clearTimeout(timer);
  }
}

async function requestWithRetry(fetchImpl, url, options = {}, acceptedStatuses = [], retryOptions = {}) {
  const attempts = Math.max(1, Number(retryOptions.attempts || 4));
  const intervalMs = Math.max(0, Number(retryOptions.intervalMs ?? 750));
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const result = await request(fetchImpl, url, options, acceptedStatuses);
      return { ...result, retryAttempts: attempt - 1 };
    } catch (error) {
      lastError = error;
      const status = Number(error.status || 0);
      const retryable = !status || status === 429 || status >= 500;
      if (!retryable || attempt >= attempts) throw error;
      if (intervalMs) await delay(intervalMs * attempt);
    }
  }
  throw lastError;
}

function authHeaders(token, includeJson = false) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (includeJson) headers["Content-Type"] = "application/json";
  return headers;
}

function safeFailure(code, error, details = {}) {
  return {
    status: "blocked",
    code,
    message: String(error?.message || error || code),
    httpStatus: Number(error?.status || 0),
    details,
    secretMaterialIncluded: false,
  };
}

async function preflightHiClawRuntime(config = {}, options = {}) {
  const configuration = transportConfigStatus(config);
  if (configuration.status !== "ready") {
    return {
      status: configuration.status,
      code: configuration.status === "blocked" ? configuration.blocking[0] : "HICLAW_RUNTIME_CONFIGURATION_REQUIRED",
      configuration,
      checks: [],
    };
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return safeFailure("HICLAW_FETCH_IMPLEMENTATION_REQUIRED", "No fetch implementation is available.");
  }
  const controllerToken = config.controllerToken || config.authToken || "";
  const checks = [];
  try {
    const health = await request(fetchImpl, `${configuration.controllerUrl}/healthz`, {
      timeoutMs: options.timeoutMs,
    });
    checks.push({ id: "controller_health", status: "passed", httpStatus: health.status });
    const version = await request(fetchImpl, `${configuration.controllerUrl}${runtimeLock.controllerApiBasePath}/version`, {
      headers: authHeaders(controllerToken),
      timeoutMs: options.timeoutMs,
    });
    checks.push({ id: "controller_api", status: "passed", httpStatus: version.status, response: clone(version.data) });
    const matrixVersions = await requestWithRetry(fetchImpl, `${configuration.matrixUrl}/_matrix/client/versions`, {
      timeoutMs: options.timeoutMs,
    });
    checks.push({ id: "matrix_api", status: "passed", httpStatus: matrixVersions.status, retryAttempts: matrixVersions.retryAttempts });
    const joinedRooms = await requestWithRetry(fetchImpl, `${configuration.matrixUrl}/_matrix/client/v3/joined_rooms`, {
      headers: authHeaders(config.matrixAccessToken),
      timeoutMs: options.timeoutMs,
    });
    checks.push({
      id: "matrix_auth",
      status: "passed",
      httpStatus: joinedRooms.status,
      joinedRoomCount: Array.isArray(joinedRooms.data?.joined_rooms) ? joinedRooms.data.joined_rooms.length : 0,
      retryAttempts: joinedRooms.retryAttempts,
    });
    return {
      status: "ready",
      code: "HICLAW_PREFLIGHT_PASSED",
      configuration,
      checks,
    };
  } catch (error) {
    return {
      ...safeFailure("HICLAW_PREFLIGHT_FAILED", error),
      configuration,
      checks: [...checks, { id: "failed_check", status: "failed", httpStatus: Number(error.status || 0) }],
    };
  }
}

function createTeamBody(teamResource = {}) {
  return {
    name: teamResource.metadata?.name,
    ...clone(teamResource.spec || {}),
  };
}

function updateTeamBody(teamResource = {}) {
  return clone(teamResource.spec || {});
}

function teamReady(team = {}) {
  const phase = String(team.phase || "").toLowerCase();
  return phase === "active"
    && team.leaderReady === true
    && Number(team.readyWorkers || 0) >= Number(team.totalWorkers || 0);
}

function teamFailed(team = {}) {
  return String(team.phase || "").toLowerCase() === "failed";
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function matrixMessageContent(leaderMatrixUserId, handoff = {}) {
  const mention = String(leaderMatrixUserId || "").trim();
  const plainBody = `${mention} ${handoff.body}`.trim();
  return {
    msgtype: "m.text",
    body: plainBody,
    format: "org.matrix.custom.html",
    formatted_body: `<p><a href="https://matrix.to/#/${encodeURIComponent(mention)}">${escapeHtml(mention)}</a></p><pre>${escapeHtml(handoff.body)}</pre>`,
    "m.mentions": { user_ids: mention ? [mention] : [] },
    "com.lamboo.mission": {
      mission_id: handoff.missionId,
      trace_id: handoff.traceId,
      contract_version: handoff.contract?.version,
    },
  };
}

async function applyHiClawExecutionBundle(bundle = {}, config = {}, options = {}) {
  if (bundle.validation?.status !== "ready") {
    return safeFailure("HICLAW_BUNDLE_INVALID", "AgentTeams bundle validation has not passed.");
  }
  const teamProjection = bundle.projection?.hiclaw;
  if (!teamProjection || teamProjection.validation?.status !== "ready") {
    return safeFailure("HICLAW_TEAM_PROJECTION_INVALID", "HiClaw Team resource projection is missing or invalid.");
  }
  const preflight = await preflightHiClawRuntime(config, options);
  if (preflight.status !== "ready") return preflight;

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const controllerUrl = preflight.configuration.controllerUrl;
  const matrixUrl = preflight.configuration.matrixUrl;
  const controllerToken = config.controllerToken || config.authToken || "";
  const controllerHeaders = authHeaders(controllerToken, true);
  const teamResource = teamProjection.resource;
  const teamName = teamResource.metadata.name;
  const leaderName = teamResource.spec.leader.name;
  const teamPath = `${runtimeLock.controllerApiBasePath}/teams/${encodeURIComponent(teamName)}`;
  const receipts = [];

  try {
    const existing = await request(fetchImpl, `${controllerUrl}${teamPath}`, {
      headers: authHeaders(controllerToken),
      timeoutMs: options.timeoutMs,
    }, [404]);
    if (existing.status === 404) {
      const created = await request(fetchImpl, `${controllerUrl}${runtimeLock.controllerApiBasePath}/teams`, {
        method: "POST",
        headers: controllerHeaders,
        body: createTeamBody(teamResource),
        timeoutMs: options.timeoutMs,
      });
      receipts.push({ operation: "create_team", httpStatus: created.status, teamName });
    } else {
      if (existing.data?.leaderName && existing.data.leaderName !== leaderName) {
        return safeFailure("HICLAW_TEAM_LEADER_CONFLICT", "Existing Team has a different leader.", {
          teamName,
          expectedLeader: leaderName,
          actualLeader: existing.data.leaderName,
        });
      }
      const updated = await request(fetchImpl, `${controllerUrl}${teamPath}`, {
        method: "PUT",
        headers: controllerHeaders,
        body: updateTeamBody(teamResource),
        timeoutMs: options.timeoutMs,
      });
      receipts.push({ operation: "update_team", httpStatus: updated.status, teamName });
    }

    const maxPollAttempts = Math.max(1, Number(options.maxPollAttempts || 30));
    const pollIntervalMs = Math.max(0, Number(options.pollIntervalMs ?? 2000));
    const maxFailedReapplyAttempts = Math.max(0, Number(options.maxFailedReapplyAttempts ?? 1));
    const failedReapplyAfterAttempts = Math.max(1, Number(options.failedReapplyAfterAttempts || 5));
    let team = null;
    let failedSnapshots = 0;
    let failedReapplyAttempts = 0;
    let eventualConsistencyMisses = 0;
    for (let attempt = 1; attempt <= maxPollAttempts; attempt += 1) {
      const current = await request(fetchImpl, `${controllerUrl}${teamPath}`, {
        headers: authHeaders(controllerToken),
        timeoutMs: options.timeoutMs,
      }, [404]);
      // HiClaw v1.1.2 can acknowledge Team creation before the embedded
      // controller's subsequent read path exposes the resource. Treat this
      // short 404 window as eventual consistency, not as an apply failure.
      if (current.status === 404) {
        eventualConsistencyMisses += 1;
        if (attempt < maxPollAttempts && pollIntervalMs) await delay(pollIntervalMs);
        continue;
      }
      team = current.data;
      if (teamReady(team)) break;
      // HiClaw is a declarative reconciler. A Team can briefly report Failed
      // while Matrix invitations are still being accepted and then converge to
      // Active on the next controller pass. Preserve the failure snapshot for
      // audit, but only declare a terminal failure after the polling window.
      if (teamFailed(team)) {
        failedSnapshots += 1;
        // Re-applying the same desired state is an idempotent reconciliation
        // nudge. HiClaw v1.1.2 can otherwise retain a stale Failed phase after
        // all Matrix members have joined until a later controller backoff pass.
        if (
          failedReapplyAttempts < maxFailedReapplyAttempts
          && failedSnapshots >= failedReapplyAfterAttempts
        ) {
          const reapplied = await request(fetchImpl, `${controllerUrl}${teamPath}`, {
            method: "PUT",
            headers: controllerHeaders,
            body: updateTeamBody(teamResource),
            timeoutMs: options.timeoutMs,
          });
          failedReapplyAttempts += 1;
          receipts.push({
            operation: "reapply_team_after_failed_reconciliation",
            httpStatus: reapplied.status,
            teamName,
            failedSnapshots,
          });
        }
      }
      if (attempt < maxPollAttempts && pollIntervalMs) await delay(pollIntervalMs);
    }
    if (!teamReady(team)) {
      if (teamFailed(team)) {
        return safeFailure("HICLAW_TEAM_RECONCILIATION_FAILED", team.message || "HiClaw Team reconciliation failed.", {
          teamName,
          phase: team.phase,
          pollAttempts: maxPollAttempts,
          failedSnapshots,
          failedReapplyAttempts,
          eventualConsistencyMisses,
        });
      }
      return {
        status: "pending",
        code: "HICLAW_TEAM_NOT_READY",
        message: "HiClaw accepted the Team desired state but has not reconciled all members yet.",
        team: {
          name: teamName,
          phase: team?.phase || "Pending",
          leaderReady: team?.leaderReady === true,
          readyWorkers: Number(team?.readyWorkers || 0),
          totalWorkers: Number(team?.totalWorkers || 0),
        },
        receipts,
        eventualConsistencyMisses,
        secretMaterialIncluded: false,
      };
    }
    receipts.push({ operation: "team_ready", teamName, phase: team.phase });

    const leader = await request(fetchImpl, `${controllerUrl}${runtimeLock.controllerApiBasePath}/workers/${encodeURIComponent(leaderName)}`, {
      headers: authHeaders(controllerToken),
      timeoutMs: options.timeoutMs,
    });
    const leaderRoomId = String(leader.data?.roomID || "").trim();
    const leaderMatrixUserId = String(leader.data?.matrixUserID || "").trim();
    if (!leaderRoomId || !leaderMatrixUserId) {
      return safeFailure("HICLAW_LEADER_ROOM_NOT_READY", "HiClaw Team Leader has no Matrix room or Matrix user id.", {
        teamName,
        leaderName,
      });
    }

    const handoff = teamProjection.taskHandoff || buildHiClawTaskHandoff(bundle, teamProjection);
    const eventPath = `/_matrix/client/v3/rooms/${encodeURIComponent(leaderRoomId)}/send/${encodeURIComponent(handoff.eventType)}/${encodeURIComponent(handoff.transactionId)}`;
    const sent = await requestWithRetry(fetchImpl, `${matrixUrl}${eventPath}`, {
      method: "PUT",
      headers: authHeaders(config.matrixAccessToken, true),
      body: matrixMessageContent(leaderMatrixUserId, handoff),
      timeoutMs: options.timeoutMs,
    }, [], {
      attempts: options.matrixSendAttempts || 6,
      intervalMs: options.matrixSendRetryIntervalMs ?? 1000,
    });
    const eventId = String(sent.data?.event_id || "").trim();
    if (!eventId) {
      return safeFailure("HICLAW_MATRIX_EVENT_ID_REQUIRED", "Matrix accepted no traceable event id.", { teamName, leaderRoomId });
    }
    receipts.push({
      operation: "dispatch_task_handoff",
      httpStatus: sent.status,
      teamName,
      leaderName,
      leaderRoomId,
      matrixEventId: eventId,
      transactionId: handoff.transactionId,
      retryAttempts: sent.retryAttempts,
    });
    return {
      status: "dispatched",
      code: "HICLAW_MISSION_DISPATCHED",
      missionId: bundle.missionId,
      traceId: bundle.traceId,
      runtimeRef: HICLAW_RUNTIME_REF,
      team: {
        name: teamName,
        phase: team.phase,
        leaderName,
        leaderRoomId,
        leaderMatrixUserId,
        selectedAgentCount: bundle.selectedAgents?.length || 0,
      },
      handoff: {
        matrixEventId: eventId,
        transactionId: handoff.transactionId,
        contractVersion: handoff.contract?.version,
      },
      receipts,
      eventualConsistencyMisses,
      completed: false,
      secretMaterialIncluded: false,
    };
  } catch (error) {
    return {
      ...safeFailure("HICLAW_APPLY_FAILED", error, { teamName, leaderName }),
      receipts,
    };
  }
}

function extractLambooMatrixEvents(matrixEvents = []) {
  const extracted = [];
  for (const event of Array.isArray(matrixEvents) ? matrixEvents : []) {
    if (event?.type !== "m.room.message") continue;
    const body = String(event.content?.body || "");
    const lines = body.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.includes("[LAMBOO_EVENT]"));
    for (const [index, sourceLine] of lines.entries()) {
      const markerIndex = sourceLine.indexOf("[LAMBOO_EVENT]");
      const line = sourceLine.slice(markerIndex + "[LAMBOO_EVENT]".length).trim();
      const baseEventId = String(event.event_id || "");
      const matrixEventId = lines.length > 1 ? `${baseEventId}#${index + 1}` : baseEventId;
      try {
        const payload = JSON.parse(line);
        extracted.push({
          ...payload,
          matrixEventId,
          sender: String(event.sender || ""),
          occurredAt: event.origin_server_ts ? new Date(event.origin_server_ts).toISOString() : "",
        });
      } catch {
        extracted.push({
          status: "invalid_event",
          matrixEventId,
          sender: String(event.sender || ""),
          parseError: "LAMBOO_EVENT_JSON_INVALID",
        });
      }
    }
  }
  return extracted;
}

async function syncHiClawEvents(config = {}, options = {}) {
  const configuration = transportConfigStatus(config);
  if (configuration.status !== "ready") {
    return {
      status: configuration.status,
      code: configuration.status === "blocked" ? configuration.blocking[0] : "HICLAW_RUNTIME_CONFIGURATION_REQUIRED",
      configuration,
      events: [],
    };
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const query = new URLSearchParams({ timeout: String(Math.max(0, Number(options.longPollMs || 0))), set_presence: "offline" });
  if (options.since) query.set("since", String(options.since));
  try {
    const synced = await requestWithRetry(fetchImpl, `${configuration.matrixUrl}/_matrix/client/v3/sync?${query}`, {
      headers: authHeaders(config.matrixAccessToken),
      timeoutMs: Math.max(Number(options.timeoutMs || 15000), Number(options.longPollMs || 0) + 5000),
    }, [], {
      attempts: options.matrixSyncAttempts || 4,
      intervalMs: options.matrixSyncRetryIntervalMs ?? 750,
    });
    const joined = synced.data?.rooms?.join || {};
    const roomIds = options.roomId ? [String(options.roomId)] : Object.keys(joined);
    const matrixEvents = roomIds.flatMap((roomId) => joined[roomId]?.timeline?.events || []);
    return {
      status: "ready",
      code: "HICLAW_EVENTS_SYNCED",
      nextBatch: String(synced.data?.next_batch || ""),
      events: extractLambooMatrixEvents(matrixEvents),
      matrixEventCount: matrixEvents.length,
      retryAttempts: synced.retryAttempts,
      secretMaterialIncluded: false,
    };
  } catch (error) {
    return { ...safeFailure("HICLAW_EVENT_SYNC_FAILED", error), events: [] };
  }
}

async function sendHiClawLeaderMessage(config = {}, options = {}) {
  const configuration = transportConfigStatus(config);
  if (configuration.status !== "ready") {
    return {
      ...safeFailure("HICLAW_RUNTIME_CONFIGURATION_REQUIRED", "HiClaw runtime is not configured for Leader messaging."),
      secretMaterialIncluded: false,
    };
  }
  const roomId = String(options.roomId || "").trim();
  const transactionId = String(options.transactionId || "").trim();
  const body = String(options.body || "").trim();
  if (!roomId || !transactionId || !body) {
    return {
      ...safeFailure("HICLAW_LEADER_MESSAGE_INPUT_REQUIRED", "roomId, transactionId, and body are required."),
      secretMaterialIncluded: false,
    };
  }
  try {
    const eventPath = `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(transactionId)}`;
    const targetUserId = String(options.targetUserId || "").trim();
    const content = targetUserId
      ? matrixMessageContent(targetUserId, {
          body,
          missionId: options.missionId,
          traceId: options.traceId,
          contract: { version: options.contractVersion || "lamboo-agentteams-rework.v1" },
        })
      : { msgtype: "m.text", body };
    const sent = await requestWithRetry(options.fetchImpl || globalThis.fetch, `${configuration.matrixUrl}${eventPath}`, {
      method: "PUT",
      headers: authHeaders(config.matrixAccessToken, true),
      body: content,
      timeoutMs: options.timeoutMs,
    }, [], {
      attempts: options.matrixSendAttempts || 6,
      intervalMs: options.matrixSendRetryIntervalMs ?? 1000,
    });
    return {
      status: "sent",
      code: "HICLAW_LEADER_MESSAGE_SENT",
      matrixEventId: String(sent.data?.event_id || ""),
      transactionId,
      targetUserId,
      retryAttempts: sent.retryAttempts,
      secretMaterialIncluded: false,
    };
  } catch (error) {
    return { ...safeFailure("HICLAW_LEADER_MESSAGE_FAILED", error), secretMaterialIncluded: false };
  }
}

module.exports = {
  applyHiClawExecutionBundle,
  createTeamBody,
  extractLambooMatrixEvents,
  matrixMessageContent,
  preflightHiClawRuntime,
  sendHiClawLeaderMessage,
  syncHiClawEvents,
  teamReady,
  transportConfigStatus,
  updateTeamBody,
};
