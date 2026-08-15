const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const serverPath = path.join(root, "server.js");
const appPath = path.join(root, "public", "app.js");
const stylesPath = path.join(root, "public", "styles.css");
const readmePath = path.join(root, "README.md");
const setupPath = path.join(root, "REAL_API_SETUP.md");

const server = fs.readFileSync(serverPath, "utf8");
const app = fs.readFileSync(appPath, "utf8");
const styles = fs.readFileSync(stylesPath, "utf8");
const readme = fs.readFileSync(readmePath, "utf8");
const setup = fs.readFileSync(setupPath, "utf8");

const failures = [];

function assert(name, condition, detail = "") {
  if (!condition) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

function bodyOfFunction(source, functionName) {
  const signature = new RegExp(`(?:async\\s+)?function\\s+${functionName}\\s*\\([^)]*\\)\\s*\\{`, "s");
  const match = signature.exec(source);
  if (!match) return "";
  const braceStart = match.index + match[0].lastIndexOf("{");
  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(braceStart + 1, index);
    }
  }
  return "";
}

function bodyOfLastFunction(source, functionName) {
  const signature = new RegExp(`(?:async\\s+)?function\\s+${functionName}\\s*\\([^)]*\\)\\s*\\{`, "gs");
  let match = null;
  let next = signature.exec(source);
  while (next) {
    match = next;
    next = signature.exec(source);
  }
  if (!match) return "";
  const braceStart = match.index + match[0].lastIndexOf("{");
  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(braceStart + 1, index);
    }
  }
  return "";
}

function blockAfter(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) return "";
  const braceStart = source.indexOf("{", markerIndex);
  if (braceStart === -1) return "";
  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(braceStart + 1, index);
    }
  }
  return "";
}

assert("Server only starts HTTP listener when executed directly", /if\s*\(\s*require\.main\s*===\s*module\s*\)/.test(server));
assert(
  "DeepSeek is the default CEO brain provider",
  /const CEO_DISPATCH_PROVIDER = String\(process\.env\.CEO_DISPATCH_PROVIDER \|\| "deepseek"\)\.toLowerCase\(\)/.test(server),
);
assert(
  "Craft defaults to the CEO brain provider unless explicitly overridden",
  /const CRAFT_PROVIDER = String\(process\.env\.CRAFT_PROVIDER \|\| process\.env\.CS_PROVIDER \|\| CEO_DISPATCH_PROVIDER\)\.toLowerCase\(\)/.test(server),
);
assert(
  "CEO planner and critic use dedicated long timeouts",
  /const CEO_PLAN_TIMEOUT_MS = Number\(process\.env\.CEO_PLAN_TIMEOUT_MS/.test(server)
    && /const CEO_CRITIC_TIMEOUT_MS = Number\(process\.env\.CEO_CRITIC_TIMEOUT_MS/.test(server)
    && /timeoutMs:\s*CEO_PLAN_TIMEOUT_MS/.test(server)
    && /timeoutMs:\s*CEO_CRITIC_TIMEOUT_MS/.test(server),
);

[
  "ceoDispatchSchema",
  "decideMissionRouting",
  "fallbackCeoDispatch",
  "callGeminiCeoDispatch",
  "callDeepSeekCeoDispatch",
  "classifyFollowUpDispatch",
  "createMissionFromPrompt",
  "isAppBuildPrompt",
].forEach((functionName) => {
  const body = bodyOfFunction(server, functionName);
  assert(`${functionName} exists`, Boolean(body));
  assert(`${functionName} is disabled`, /throw new Error\("Deprecated/.test(body));
});
assert(
  "Deprecated createMissionFromPrompt has no runtime call sites",
  (server.match(/createMissionFromPrompt\(/g) || []).length === 1,
);
assert(
  "Deprecated createMissionFromPrompt is not exported",
  !/module\.exports\s*=\s*\{[\s\S]*createMissionFromPrompt/.test(server),
);
assert(
  "Deprecated planCeoDispatch shim is disabled for new CEO paths",
  /function planCeoDispatch/.test(server)
    && /Deprecated CEO dispatch API disabled/.test(bodyOfFunction(server, "planCeoDispatch")),
);
const missionStageKeysBody = bodyOfFunction(server, "getMissionStageKeys");
assert(
  "Executable stages come only from MissionPlan tasks",
  /const plan = getMissionPlanForExecution\(mission\)/.test(missionStageKeysBody)
    && /if \(!plan\) return \[\]/.test(missionStageKeysBody)
    && /return \[\];/.test(missionStageKeysBody)
    && !/dispatchStages/.test(missionStageKeysBody)
    && !/stageKeysFromWorkOrders/.test(missionStageKeysBody)
    && !/agentRunStages\.map/.test(missionStageKeysBody),
);
const assertExecutableBody = bodyOfFunction(server, "assertMissionPlanExecutable");
assert(
  "Executor refuses missions without a CEO MissionPlan",
  /const missionPlan = getMissionPlanForExecution\(mission\)/.test(assertExecutableBody)
    && /if \(!missionPlan\)/.test(assertExecutableBody)
    && /MISSION_PLAN_REQUIRED/.test(assertExecutableBody),
);
[
  "isWatchPrompt",
  "inferWatchSourceType",
  "inferWatchTitle",
  "inferWatchRule",
  "inferWatchCadence",
  "inferWatchDelivery",
  "inferWatchOutputLimit",
  "createWatchMissionFromCeoPrompt",
].forEach((functionName) => {
  const body = bodyOfLastFunction(server, functionName);
  assert(`${functionName} final runtime definition is disabled`, /throw new Error\("Deprecated/.test(body));
});
assert(
  "Runtime no longer calls deprecated watch prompt builder",
  !/[^a-zA-Z0-9_]createWatchMissionFromCeoPrompt\(/.test(server.replace(/function\s+createWatchMissionFromCeoPrompt\(/g, "")),
);

[
  "missionPlanSchema",
  "buildCeoContextMemory",
  "capabilityRegistryForModel",
  "callDeepSeekMissionPlan",
  "verifyMissionPlan",
  "missionPlanExecutionBlocker",
  "executeMissionPlan",
  "executeCeoCommand",
  "createMissionShellFromPlan",
].forEach((functionName) => {
  assert(`${functionName} exists`, Boolean(bodyOfFunction(server, functionName)));
});

const plannerBody = bodyOfFunction(server, "callDeepSeekMissionPlan");
const founderIntentBody = bodyOfFunction(server, "interpretFounderIntent");
const compactContextBody = bodyOfFunction(server, "compactCeoContextForModel");
const normalizeModelTimeoutBody = bodyOfFunction(server, "normalizeModelGatewayError");
const generateMissionPlanBody = bodyOfFunction(server, "generateMissionPlan");
const planCeoMissionBody = bodyOfFunction(server, "planCeoMission");
const executeCeoCommandProgressBody = bodyOfFunction(server, "executeCeoCommand");
assert(
  "CEO model context is bounded before planning",
  /createContextEnvelope/.test(compactContextBody)
    && /runtimeToolProjection/.test(compactContextBody)
    && /contextEnvelope/.test(compactContextBody)
    && /metrics:\s*envelope\.metrics/.test(compactContextBody),
);
assert(
  "CEO planning requests do not blindly retry after timeout",
  /maxAttempts:\s*1/.test(founderIntentBody)
    && /maxAttempts:\s*2/.test(plannerBody)
    && /retryOnInvalidJsonOnly:\s*true/.test(plannerBody),
);
assert(
  "Model timeout is normalized into a recoverable gateway result",
  /MODEL_GATEWAY_TIMEOUT/.test(normalizeModelTimeoutBody)
    && /statusCode\s*=\s*504/.test(normalizeModelTimeoutBody)
    && /retryable\s*=\s*true/.test(normalizeModelTimeoutBody),
);
assert(
  "Invalid structured model output is normalized as a recoverable gateway result",
  /function parseJsonObjectFromText\([\s\S]*?MODEL_GATEWAY_INVALID_JSON[\s\S]*?statusCode\s*=\s*502[\s\S]*?retryable\s*=\s*true/.test(server),
);
assert(
  "Mission planner gateway receives compact context instead of the full workspace snapshot",
  /const compactContextMemory = compactCeoContextForModel\(contextMemory\)/.test(generateMissionPlanBody)
    && /contextMemory:\s*compactContextMemory/.test(generateMissionPlanBody),
);
assert(
  "CEO planning progress reports operational stages without exposing model chain-of-thought",
  /stage:\s*"context"/.test(planCeoMissionBody)
    && /stage:\s*"intent"/.test(planCeoMissionBody)
    && /stage:\s*"planning"/.test(planCeoMissionBody)
    && /stage:\s*"verifying"/.test(generateMissionPlanBody)
    && /stage:\s*"revising"/.test(generateMissionPlanBody)
    && /stage:\s*"materializing"/.test(planCeoMissionBody)
    && !/reasoningContent|chainOfThought|systemPrompt/.test(planCeoMissionBody),
);
assert(
  "CEO command progress is bound to one command lifecycle",
  /async function executeCeoCommand\(data, \{[\s\S]*progressId\s*=\s*""/.test(server)
    && /reportCeoCommandProgress\(progressId, event\)/.test(executeCeoCommandProgressBody)
    && /status:\s*result\.blocked \? "blocked" : "completed"/.test(executeCeoCommandProgressBody)
    && /api\\\/ceo\\\/command-progress/.test(server),
);
assert(
  "CEO planner prompt rejects keyword routing",
  /Do not classify the request by keyword/.test(plannerBody),
);
assert(
  "CEO planner asks for deliverable channels instead of backend keyword routing",
  /deliverable type watch_mission/.test(plannerBody)
    && /owner-visible result/.test(plannerBody),
);
assert(
  "CEO planner prompt requires structured watch source and canonical blocking config keys",
  /always fill sourceType/.test(plannerBody)
    && /douyin, table, webhook/.test(plannerBody)
    && /canonical blockingConfig keys/.test(plannerBody)
    && /douyin_data_source/.test(plannerBody)
    && /public_deployment/.test(plannerBody),
);
assert(
  "CEO planner receives capability registry",
  /contextMemory/.test(plannerBody)
    && /agentCapabilities:\s*capabilityRegistryForModel\(\)/.test(server),
);
const contextMemoryBody = bodyOfFunction(server, "buildCeoContextMemory");
assert(
  "Context Memory exposes reusable artifacts, configuration status, and reference analysis",
  /reusableContext/.test(contextMemoryBody)
    && /configurationStatus:\s*buildConfigurationStatusForMemory/.test(contextMemoryBody)
    && /referenceAnalysis/.test(contextMemoryBody)
    && /currentMissionArtifacts/.test(contextMemoryBody)
    && /latestArtifactsByType/.test(contextMemoryBody),
);
assert(
  "Context Memory keeps current mission plan and artifact types for CEO reasoning",
  /missionPlan:\s*hasPlan\s*\?/.test(bodyOfFunction(server, "compactMissionForMemory"))
    && /artifactTypes/.test(bodyOfFunction(server, "compactMissionForMemory"))
    && /currentMission,/.test(bodyOfFunction(server, "executeCeoCommand"))
    && !/currentMission:\s*plannerMissionContext\(currentMission\)/.test(server),
);
const generatorBody = bodyOfFunction(server, "generateMissionPlan");
assert(
  "CEO planner uses a bounded configurable revision loop before blocking",
  /CEO_PLAN_MAX_REVISIONS/.test(generatorBody)
    && /Math\.min\(3/.test(generatorBody)
    && /attempt\s*<\s*maxRevisions/.test(generatorBody),
);
const critiqueNormalizerBody = bodyOfFunction(server, "normalizeMissionPlanCritique");
assert(
  "Plan Critic boolean fields are normalized instead of JavaScript truthy strings",
  /normalizePlanBoolean\(planField\(raw,\s*"shouldReplan",\s*"should_replan"/.test(critiqueNormalizerBody),
);
const verifierSelfContradictionBody = bodyOfFunction(server, "verifyMissionPlan");
assert(
  "Plan Verifier catches CEO self-contradiction when a new goal is marked as follow-up",
  /NEW_GOAL_MARKED_AS_FOLLOW_UP/.test(verifierSelfContradictionBody)
    && /missionPlanDeclaresNewGoal\(plan\)/.test(verifierSelfContradictionBody),
);
assert(
  "Plan Verifier catches follow-up plans whose deliverable family conflicts with the current mission",
  /function missionPlanDeliverableFamiliesConflict/.test(server)
    && /FOLLOW_UP_DELIVERABLE_CONFLICT/.test(verifierSelfContradictionBody)
    && /missionPlanDeliverableFamiliesConflict\(plan,\s*contextMemory\)/.test(verifierSelfContradictionBody),
);
assert(
  "Plan Verifier catches missionType/deliverables self-mismatch without reading prompt keywords",
  /function missionPlanExpectedFamilyFromMissionType/.test(server)
    && /function missionPlanAcceptableFamiliesFromMissionType/.test(server)
    && /const expectedDeliverableFamily = missionPlanExpectedFamilyFromMissionType\(plan\.missionType\)/.test(verifierSelfContradictionBody)
    && /const acceptableDeliverableFamilies = missionPlanAcceptableFamiliesFromMissionType\(plan\.missionType\)/.test(verifierSelfContradictionBody)
    && /MISSION_TYPE_DELIVERABLE_MISMATCH/.test(verifierSelfContradictionBody)
    && /missionPlanHasDeliverableFamily\(plan,\s*acceptableDeliverableFamilies\)/.test(verifierSelfContradictionBody),
);
assert(
  "Plan Verifier catches production tasks that have no concrete deliverable",
  /TASKS_WITHOUT_CONCRETE_DELIVERABLE/.test(verifierSelfContradictionBody)
    && /missionPlanHasConcreteArtifactDeliverable\(plan\)/.test(verifierSelfContradictionBody)
    && /stageKeys\.has\("design"\)\s*\|\|\s*stageKeys\.has\("code"\)/.test(verifierSelfContradictionBody)
    && /missionPlanReusesExistingArtifact\(plan\)/.test(verifierSelfContradictionBody),
);
const taskNormalizerBody = bodyOfFunction(server, "normalizeMissionPlanTask");
assert(
  "MissionPlan task normalization preserves dynamic specialist contracts",
  /invalidWorker:\s*false/.test(taskNormalizerBody)
    && /rawWorker/.test(taskNormalizerBody)
    && /executionProtocol/.test(taskNormalizerBody)
    && /roleId/.test(taskNormalizerBody)
    && /requiredCapabilities/.test(taskNormalizerBody)
    && !/if \(!capability\) return null;/.test(taskNormalizerBody),
);
assert(
  "Plan Verifier delegates dynamic staffing failures to StaffingEngine",
  /plan\.staffing\?\.blocked/.test(verifierSelfContradictionBody)
    && /WORK_PACKAGE_STAFFING_BLOCKED/.test(verifierSelfContradictionBody)
    && !/UNKNOWN_WORKER/.test(verifierSelfContradictionBody),
);
assert(
  "Plan Verifier blocks explicit missing information before execution",
  /MISSING_REQUIRED_INFORMATION/.test(verifierSelfContradictionBody)
    && /plan\.requiresUserInput/.test(verifierSelfContradictionBody)
    && /plan\.missingInformation/.test(verifierSelfContradictionBody)
    && /"blocking"/.test(verifierSelfContradictionBody),
);
const deliverableNormalizerBody = bodyOfFunction(server, "normalizeMissionPlanDeliverable");
assert(
  "MissionPlan deliverable types are canonicalized at model-output boundary",
  /function normalizeMissionPlanDeliverableType/.test(server)
    && /normalizeMissionPlanDeliverableType\(raw\.type\)/.test(deliverableNormalizerBody)
    && /watch_report/.test(bodyOfFunction(server, "normalizeMissionPlanDeliverableType")),
);
const missionPlanDispatchBody = bodyOfFunction(server, "missionPlanToCeoDispatch");
assert(
  "MissionPlan dispatch envelope does not reintroduce legacy routing fields",
  missionPlanDispatchBody
    && !/dispatchStages/.test(missionPlanDispatchBody)
    && !/toolAction/.test(missionPlanDispatchBody)
    && !/taskType/.test(missionPlanDispatchBody)
    && !/function missionPlanToolAction/.test(server),
);
const missionPlanBlueprintBody = bodyOfFunction(server, "buildCeoBlueprintFromMissionPlan");
assert(
  "MissionPlan blueprint is rendered from plan tasks and deliverables, not legacy route fields",
  missionPlanBlueprintBody
    && !/dispatchStages/.test(missionPlanBlueprintBody)
    && !/toolAction/.test(missionPlanBlueprintBody)
    && !/taskType/.test(missionPlanBlueprintBody),
);
const renderDeliveriesBody = bodyOfFunction(app, "renderDeliveries");
const renderDeliveryItemBody = bodyOfFunction(app, "renderDeliveryItem");
assert(
  "Deliveries page includes MissionPlan deliverables before legacy app/PDF artifacts",
  /hasMissionPlanDeliverySurface\(mission\)/.test(renderDeliveriesBody)
    && /getMissionPlan\(mission\)/.test(renderDeliveriesBody)
    && /renderMissionPlanDeliveryItem\(mission\)/.test(renderDeliveryItemBody)
    && renderDeliveryItemBody.indexOf("renderMissionPlanDeliveryItem(mission)") < renderDeliveryItemBody.indexOf("mission.codeArtifact?.document"),
);
const renderCeoWorkOrdersBody = bodyOfFunction(app, "renderCeoWorkOrders");
assert(
  "CEO Work Orders panel renders only MissionPlan tasks",
  /const plan = getMissionPlan\(mission\)/.test(renderCeoWorkOrdersBody)
    && /Array\.isArray\(plan\?\.tasks\)/.test(renderCeoWorkOrdersBody)
    && !/ceoDispatch/.test(renderCeoWorkOrdersBody)
    && !/workOrders/.test(renderCeoWorkOrdersBody)
    && /order\.worker \|\| order\.role/.test(renderCeoWorkOrdersBody),
);
assert(
  "CEO API responses expose MissionPlan results instead of internal dispatch envelopes",
  /function ceoResultResponsePayload/.test(server)
    && /const \{\s*dispatch,\s*\.\.\.payload\s*\}/.test(bodyOfFunction(server, "ceoResultResponsePayload"))
    && !/dispatch\s*:/.test(bodyOfFunction(server, "ceoResultResponsePayload"))
    && !/return planned\.dispatch/.test(server),
);
const normalizeMissionBody = bodyOfFunction(server, "normalizeMission");
assert(
  "MissionPlan records strip legacy dispatch fields during normalization",
  /const workOrders = dispatchPlan \? workOrdersFromMissionPlan\(dispatchPlan\) : \[\]/.test(normalizeMissionBody)
    && /delete normalized\.ceoDispatch\.taskType/.test(normalizeMissionBody)
    && /delete normalized\.ceoDispatch\.dispatchStages/.test(normalizeMissionBody)
    && /delete normalized\.ceoDispatch\.toolAction/.test(normalizeMissionBody)
    && /workOrders:\s*followUpPlan \? workOrdersFromMissionPlan\(followUpPlan\) : \[\]/.test(normalizeMissionBody)
    && !/buildWorkOrdersFromStages\(dispatchStages/.test(normalizeMissionBody)
    && !/item\.workOrders\.map/.test(normalizeMissionBody)
    && !/normalized\.ceoDispatch\.taskType =/.test(normalizeMissionBody)
    && !/normalized\.ceoDispatch\.dispatchStages =/.test(normalizeMissionBody)
    && !/normalized\.ceoDispatch\.toolAction =/.test(normalizeMissionBody),
);
const applyDispatchBody = bodyOfFunction(server, "applyCeoDispatchToMission");
assert(
  "MissionPlan dispatch application requires a MissionPlan and never writes compatibility dispatch fields",
  /const plan = dispatch\.missionPlan \|\| mission\.missionPlan \|\| null/.test(applyDispatchBody)
    && /if \(!plan\)/.test(applyDispatchBody)
    && /MISSION_PLAN_REQUIRED/.test(applyDispatchBody)
    && /const workOrders = workOrdersFromMissionPlan\(plan\)/.test(applyDispatchBody)
    && !/dispatch\.workOrders \|\| \[\]/.test(applyDispatchBody)
    && !/mission\.ceoDispatch\.taskType/.test(applyDispatchBody)
    && !/mission\.ceoDispatch\.dispatchStages/.test(applyDispatchBody)
    && !/mission\.ceoDispatch\.toolAction/.test(applyDispatchBody)
    && !/stageKeysFromMissionPlan\(plan\)/.test(applyDispatchBody)
    && !/planStageKeys/.test(applyDispatchBody),
);
const submitMissionBody = bodyOfFunction(app, "submitMissionForm");
assert(
  "CEO command form renders blocked MissionPlan instead of alerting like a generic failure",
  /ceoPlanPreviewMission = createCeoPlanPreviewMission\(error\.missionPlan/.test(submitMissionBody)
    && /else if \(!error\.missionPlan\)\s*\{\s*alert\(error\.message\)/.test(submitMissionBody),
);
assert(
  "CEO command form stops execution when API returns a blocked MissionPlan payload",
  /if \(payload\.blocked && payload\.missionPlan\)/.test(submitMissionBody)
    && /ceoPlanPreviewMission = payload\.mission\?\.id[\s\S]*?createCeoPlanPreviewMission\(payload\.missionPlan/.test(submitMissionBody)
    && /return;\s*\}\s*if \(payload\.watchMission\)/s.test(submitMissionBody),
);

const workerBody = bodyOfFunction(server, "buildWorkerTasks");
const workOrderLookupBody = bodyOfFunction(server, "getMissionWorkOrder");
const planReadIndex = workerBody.indexOf("getMissionPlanForExecution");
const legacyOrderIndex = workerBody.indexOf("mission.ceoDispatch?.workOrders");
assert("buildWorkerTasks reads MissionPlan", planReadIndex !== -1);
assert(
  "buildWorkerTasks does not read legacy dispatch workOrders",
  planReadIndex !== -1 && legacyOrderIndex === -1,
);
assert(
  "MissionPlan with no tasks is CEO-only and worker builder returns no legacy workers",
  /if \(missionPlanHasStructuredDeliverables\(plan\) \|\| Array\.isArray\(plan\?\.tasks\)\) return \[\]/.test(missionStageKeysBody)
    && /if \(!missionPlan\) return \[\]/.test(workerBody)
    && /return missionPlanOrders\.map/.test(workerBody)
    && !/shouldUseLegacyCheckinTemplate\(mission\)/.test(workerBody),
);
assert(
  "Agent run work-order lookup only reads MissionPlan work orders",
  /workOrdersFromMissionPlan\(getMissionPlanForExecution\(mission\)\)/.test(workOrderLookupBody)
    && !/ceoDispatch\?\.workOrders/.test(workOrderLookupBody),
);
assert(
  "workOrdersFromMissionPlan delegates to collapsed MissionPlan work orders",
  /function workOrdersFromMissionPlan\(plan = \{\}\) \{\s*return missionPlanToWorkOrders\(plan\);\s*\}/.test(server),
);
const missionPlanWorkOrderBody = bodyOfFunction(server, "missionPlanToWorkOrders");
assert(
  "MissionPlan tasks are collapsed to one work order per worker role while preserving CEO order",
  /const byStage = new Map\(\)/.test(missionPlanWorkOrderBody)
    && /byStage\.set\(order\.stageKey/.test(missionPlanWorkOrderBody)
    && /Array\.from\(byStage\.values\(\)\)/.test(missionPlanWorkOrderBody)
    && !/agentRunStages/.test(missionPlanWorkOrderBody),
);
const missionStagesBody = bodyOfFunction(server, "getMissionStages");
assert(
  "MissionPlan execution stages preserve CEO task order instead of fixed agent order",
  /getMissionStageKeys\(mission\)/.test(missionStagesBody)
    && /\.map\(\(key\) => getAgentStage\(key\)\)/.test(missionStagesBody)
    && !/agentRunStages\.filter/.test(missionStagesBody),
);
const legacyWorkOrdersBody = bodyOfFunction(server, "buildWorkOrdersFromStages");
assert(
  "Legacy stage work-order builder also preserves explicit stage order",
  /\[\.\.\.new Set\(stageKeys\.map\(normalizeDispatchStage\)\.filter\(Boolean\)\)\]/.test(legacyWorkOrdersBody)
    && !/agentRunStages\.map/.test(legacyWorkOrdersBody),
);

const executorBody = bodyOfFunction(server, "executeMissionPlan");
const workerTaskBuilderBody = bodyOfFunction(server, "buildWorkerTasks");
assert(
  "Worker task builder creates workers only from MissionPlan work orders",
  /workOrdersFromMissionPlan\(missionPlan\)/.test(workerTaskBuilderBody)
    && /if \(!missionPlan\) return \[\]/.test(workerTaskBuilderBody)
    && !/mission\.ceoDispatch\?\.workOrders/.test(workerTaskBuilderBody)
    && !/isWatchMission\(mission\)/.test(workerTaskBuilderBody)
    && !/shouldUseLegacyCheckinTemplate\(mission\)/.test(workerTaskBuilderBody)
    && !/Google Stitch \/ UI flow/.test(workerTaskBuilderBody),
);
assert("Executor reads dynamic mission stages", /getMissionStages\(mission\)/.test(executorBody));
assert("Executor refuses blocked or needs_replan MissionPlans", /assertMissionPlanExecutable\(mission\)/.test(executorBody));
assert(
  "Executor does not force four workers",
  !/agentRunStages\.map\(\(stage\) => stage\.key\)/.test(executorBody),
);
assert(
  "Executor does not directly branch on legacy document action",
  !/isDocumentDeliveryMission\(mission\)/.test(executorBody),
);
assert(
  "Executor never synthesizes legacy Design/Code artifacts outside MissionPlan handlers",
  !/buildDesignArtifact\(mission\)/.test(executorBody)
    && !/buildCodeArtifact\(mission\)/.test(executorBody),
);
assert(
  "Executor delegates artifact choice to a single MissionPlan-aware local builder",
  /buildLocalStageArtifact\("design", mission, data\)/.test(executorBody)
    && /buildLocalStageArtifact\("code", mission, data\)/.test(executorBody)
    && /buildLocalStageArtifact\("qa", mission, data\)/.test(executorBody)
    && /buildLocalStageArtifact\("cs", mission, data\)/.test(executorBody),
);
const queueMissionBody = bodyOfFunction(server, "queueMission");
assert("Queued execution also refuses blocked or needs_replan MissionPlans", /assertMissionPlanExecutable\(mission\)/.test(queueMissionBody));
assert(
  "Executor formats worker output through MissionPlan-aware summaries",
  /formatWorkerOutput\("design", mission\.designArtifact, mission\)/.test(executorBody)
    && /formatWorkerOutput\("code", mission\.codeArtifact, mission\)/.test(executorBody)
    && /formatWorkerOutput\("qa", mission\.qaArtifact, mission\)/.test(executorBody)
    && /formatWorkerOutput\("cs", mission\.csArtifact, mission\)/.test(executorBody)
    && !/Generated \$\{mission\.(designArtifact|codeArtifact|qaArtifact|csArtifact)/.test(executorBody),
);
const stageExecutorBody = bodyOfFunction(server, "executeMissionStage");
assert(
  "Stage executor delegates artifact choice to MissionPlan-aware builder",
  /artifact = await buildStageArtifact\("code", mission, data\)/.test(stageExecutorBody)
    && /artifact = await buildStageArtifact\("cs", mission, data\)/.test(stageExecutorBody)
    && !/isDocumentDeliveryMission\(mission\)/.test(stageExecutorBody),
);
assert(
  "Manual stage execution never synthesizes legacy Design/Code artifacts outside MissionPlan handlers",
  !/buildDesignArtifact\(mission\)/.test(stageExecutorBody)
    && !/buildCodeArtifact\(mission\)/.test(stageExecutorBody),
);
assert(
  "Manual stage execution also uses MissionPlan-aware worker summaries",
  /formatWorkerOutput\("design", artifact, mission\)/.test(stageExecutorBody)
    && /formatWorkerOutput\("code", artifact, mission\)/.test(stageExecutorBody)
    && /formatWorkerOutput\("qa", artifact, mission\)/.test(stageExecutorBody)
    && /formatWorkerOutput\("cs", artifact, mission\)/.test(stageExecutorBody)
    && !/Generated \$\{artifact\.(screens|dataModels|acceptanceTests|bugReports)/.test(stageExecutorBody),
);
assert(
  "Worker output formatter is MissionPlan-aware and stage-safe",
  /function formatWorkerOutput/.test(server)
    && /getMissionPlanForExecution\(mission\)/.test(bodyOfFunction(server, "formatWorkerOutput"))
    && /normalizeDispatchStage\(stageKey\)/.test(bodyOfFunction(server, "formatWorkerOutput"))
    && /missionPlanDeliverableLabels\(plan\)/.test(bodyOfFunction(server, "formatWorkerOutput")),
);
const stageBuilderBody = bodyOfFunction(server, "buildStageArtifact");
const localStageBuilderBody = bodyOfFunction(server, "buildLocalStageArtifact");
const handlerResolverBody = bodyOfFunction(server, "getMissionPlanArtifactHandler");
assert(
  "MissionPlan artifact handlers are registered instead of scattered through the executor",
  /const missionPlanArtifactHandlers = \[/.test(server)
    && /id:\s*"document_deliverable"/.test(server)
    && /id:\s*"watch_deliverable"/.test(server)
    && /id:\s*"generic_mission_plan"/.test(server)
    && !/id:\s*"legacy_compatibility"/.test(server),
);
assert(
  "Stage artifact builder delegates artifact choice through the handler registry",
  /const handler = getMissionPlanArtifactHandler\(mission\)/.test(stageBuilderBody)
    && /handler\.id !== "generic_mission_plan"/.test(stageBuilderBody)
    && /buildLocalStageArtifact\(stageKey, mission, data\)/.test(stageBuilderBody)
    && /buildRealArtifact/.test(stageBuilderBody),
);
assert(
  "Legacy artifact compatibility handler is removed",
  !/legacy_compatibility/.test(server),
);
assert(
  "Local stage builder only resolves the handler and stage builder",
  /const handler = getMissionPlanArtifactHandler\(mission\)/.test(localStageBuilderBody)
    && /handler\?\.build\?\.\[normalizedStage\]/.test(localStageBuilderBody)
    && /artifact\.executorHandler = handler\.id/.test(localStageBuilderBody)
    && !/missionRequiresDocumentArtifact\(mission\)/.test(localStageBuilderBody)
    && !/missionRequiresWatchArtifact\(mission\)/.test(localStageBuilderBody),
);
const documentTitleBody = bodyOfFunction(server, "getDocumentDeliveryTitle");
const documentLinesBody = bodyOfFunction(server, "buildDocumentLines");
assert(
  "Document generation prefers MissionPlan deliverables before legacy prompt templates",
  /getMissionPlanDocumentDeliverable\(mission\)/.test(documentTitleBody)
    && documentTitleBody.indexOf("getMissionPlanDocumentDeliverable") < documentTitleBody.indexOf("isProjectIntroductionDocument")
    && /if \(getMissionPlanForExecution\(mission\)\)/.test(documentLinesBody)
    && documentLinesBody.indexOf("buildMissionPlanDocumentLines") < documentLinesBody.indexOf("isProjectIntroductionDocument"),
);
assert(
  "Legacy document prompt templates are disabled and cannot route by project/birthday keywords",
  /void mission;\s*return false;/.test(bodyOfFunction(server, "isProjectIntroductionDocument"))
    && /void mission;\s*return false;/.test(bodyOfFunction(server, "isBirthdayLyricsRequest")),
);
assert(
  "CEO floating deliverable entry is rendered as a blue underlined text link",
  /class="ceo-inline-delivery-link"/.test(app)
    && /all:\s*unset/.test(styles)
    && /\.ceo-inline-delivery-link[\s\S]*color:\s*#2563eb/.test(styles)
    && /\.ceo-inline-delivery-link[\s\S]*text-decoration:\s*underline/.test(styles),
);
assert(
  "Handler resolver refuses artifact builds without MissionPlan and has no legacy fallback",
  /if \(!missionHasExecutionPlan\(mission\)\)/.test(handlerResolverBody)
    && /MISSION_PLAN_REQUIRED/.test(handlerResolverBody)
    && /missionPlanArtifactHandlers\.find\(\(item\) => item\.applies\(mission\)\)/.test(handlerResolverBody)
    && /MISSION_PLAN_ARTIFACT_HANDLER_MISSING/.test(handlerResolverBody)
    && !/missionPlanArtifactHandlers\[missionPlanArtifactHandlers\.length - 1\]/.test(handlerResolverBody)
    && server.indexOf('id: "document_deliverable"') < server.indexOf('id: "watch_deliverable"')
    && server.indexOf('id: "watch_deliverable"') < server.indexOf('id: "generic_mission_plan"')
    && /buildMissionPlanDesignArtifact\(mission\)/.test(server)
    && /buildMissionPlanCodeArtifact\(mission\)/.test(server)
    && /buildMissionPlanQaArtifact\(mission\)/.test(server)
    && /buildMissionPlanCsArtifact\(mission,\s*data\)/.test(server),
);
[
  ['method === "POST" && missionDesignMatch', "design", "buildDesignArtifact"],
  ['method === "POST" && missionCodeMatch', "code", "buildCodeArtifact"],
  ['method === "POST" && missionQaMatch', "qa", "buildQaArtifact"],
  ['method === "POST" && missionCsMatch', "cs", "buildCsArtifact"],
].forEach(([marker, stage, forbiddenBuilder]) => {
  const routeBody = blockAfter(server, marker);
  assert(
    `Worker ${stage} API delegates only through executeMissionStage`,
    new RegExp(`executeMissionStage\\(data, index, "${stage}"\\)`).test(routeBody)
      && !new RegExp(`${forbiddenBuilder}\\(mission`).test(routeBody),
  );
});
["buildWatchDesignArtifact", "buildWatchCodeArtifact", "buildWatchQaArtifact", "buildWatchCsArtifact"].forEach((functionName) => {
  const body = bodyOfFunction(server, functionName);
  assert(`${functionName} uses MissionPlan presentation data`, /watchPlanPresentation\(mission\)/.test(body));
  assert(`${functionName} does not infer watch title from prompt keywords`, !/inferWatchTitle\(/.test(body));
});
assert(
  "normalizeMission no longer rewrites missions from legacy check-in keywords",
  !/const hasMissionPlan = Boolean\(getMissionPlanForExecution\(normalized\)\)/.test(normalizeMissionBody)
    && !/if\s*\(!hasMissionPlan\s*&&\s*isCheckinMission\(normalized\)\)/.test(normalizeMissionBody)
    && !/inferMissionInputs\(normalized\.founderInput/.test(normalizeMissionBody)
    && !/inferMissionOutputs\(normalized\.founderInput/.test(normalizeMissionBody)
    && !/inferAcceptanceCriteria\(\s*normalized\.founderInput/.test(normalizeMissionBody),
);
["buildDesignArtifact", "buildCodeArtifact", "buildQaArtifact"].forEach((functionName) => {
  const body = bodyOfFunction(server, functionName);
  assert(`${functionName} can only reach check-in templates through the disabled legacy gate`, /shouldUseLegacyCheckinTemplate\(mission\)/.test(body));
  assert(`${functionName} does not directly branch on check-in keywords`, !/if\s*\(\s*isCheckinMission\(mission\)\s*\)/.test(body));
});
assert(
  "Generic MissionPlan Code/QA/CS artifacts do not use the old intake template",
  /function buildMissionPlanCodeArtifact/.test(server)
    && /function buildMissionPlanQaArtifact/.test(server)
    && /function buildMissionPlanCsArtifact/.test(server)
    && /if \(missionHasExecutionPlan\(mission\)\) return buildMissionPlanCodeArtifact\(mission\)/.test(bodyOfFunction(server, "buildCodeArtifact"))
    && /if \(missionHasExecutionPlan\(mission\)\) return buildMissionPlanQaArtifact\(mission\)/.test(bodyOfFunction(server, "buildQaArtifact")),
);
assert(
  "Legacy check-in and watch keyword gates are disabled",
  /function shouldUseLegacyCheckinTemplate/.test(server)
    && /void mission;\s*return false;/.test(bodyOfFunction(server, "shouldUseLegacyCheckinTemplate"))
    && /function isWatchMission/.test(server)
    && /void value;\s*return false;/.test(bodyOfFunction(server, "isWatchMission")),
);
const craftContextBody = bodyOfFunction(server, "buildCraftModelContext");
assert(
  "Craft context detects app focus from MissionPlan deliverables",
  /const appFocused = missionRequiresAppArtifact\(mission\)/.test(craftContextBody)
    && !/isAppBuildPrompt\(/.test(craftContextBody),
);
const missionPlanDeliveryRequirementsBody = bodyOfFunction(server, "deliveryRequirementsFromMissionPlan");
assert(
  "MissionPlan delivery requirements use structured channel instead of free-text prompt scanning",
  /normalizeMissionPlanDeliverableChannel\(item\.channel\) === "public"/.test(missionPlanDeliveryRequirementsBody)
    && /missionPlanDeliverableIsRunnableApp\(item\)/.test(missionPlanDeliveryRequirementsBody)
    && !/ownerVisibleResult/.test(missionPlanDeliveryRequirementsBody)
    && !/missionPlanNeedsPublicDeployment\(plan\)/.test(missionPlanDeliveryRequirementsBody),
);
assert(
  "MissionPlan deliverable channels are normalized at model-output boundary",
  /function normalizeMissionPlanDeliverableChannel/.test(server)
    && /channel:\s*normalizeMissionPlanDeliverableChannel\(raw\.channel\)/.test(bodyOfFunction(server, "normalizeMissionPlanDeliverable")),
);
const normalizePlanBody = bodyOfFunction(server, "normalizeMissionPlan");
const missionPlanSchemaBody = bodyOfFunction(server, "missionPlanSchema");
assert(
  "MissionPlan V2 exposes explicit work-package execution contracts",
  /executionBudget/.test(missionPlanSchemaBody)
    && /outputContract/.test(missionPlanSchemaBody)
    && /acceptanceContract/.test(missionPlanSchemaBody)
    && /accessPolicy/.test(missionPlanSchemaBody)
    && /modelRequirements/.test(missionPlanSchemaBody),
);
assert(
  "MissionPlan verification is gated by the generic work-package graph",
  /buildWorkPackageGraph\(plan\)/.test(bodyOfFunction(server, "verifyMissionPlan"))
    && /WORK_PACKAGE_STAFFING_BLOCKED/.test(bodyOfFunction(server, "verifyMissionPlan")),
);
assert(
  "Compatibility work orders retain independent work-package contracts",
  /workPackageGraphVersion/.test(bodyOfFunction(server, "missionPlanToWorkOrders"))
    && /workPackages/.test(bodyOfFunction(server, "missionPlanToWorkOrders")),
);
assert(
  "Mission execution uses the dependency-aware work-package endpoint",
  /executeWorkPackageGraph/.test(bodyOfFunction(server, "executeMissionWorkPackages"))
    && server.includes("work-packages\\/run")
    && /work-package-execution\.v2/.test(bodyOfFunction(server, "executeMissionWorkPackages")),
);
assert(
  "CEO frontend starts one DAG execution instead of looping over four carrier endpoints",
  app.includes("/work-packages/run")
    && app.includes('runningKey: "work_packages"'),
);
assert(
  "MissionPlan schema exposes structured requiredPermissions for CEO permission planning",
  /requiredPermissions/.test(missionPlanSchemaBody)
    && /capabilityId/.test(missionPlanSchemaBody)
    && /permission/.test(missionPlanSchemaBody)
    && /requiresTwoFactor/.test(missionPlanSchemaBody),
);
assert(
  "MissionPlan normalization preserves structured requiredPermissions instead of flattening them into text",
  /function normalizeMissionPlanRequiredPermissions/.test(server)
    && /requiredPermissions:\s*normalizeMissionPlanRequiredPermissions/.test(normalizePlanBody)
    && /permissionsRequired/.test(normalizePlanBody)
    && /permissionRequirements/.test(normalizePlanBody),
);
assert(
  "MissionPlan blocking configuration is canonicalized at model-output boundary",
  /function normalizeMissionPlanConfigKey/.test(server)
    && /\.map\(normalizeMissionPlanConfigKey\)/.test(normalizePlanBody)
    && /douyin_data_source/.test(bodyOfFunction(server, "normalizeMissionPlanConfigKey"))
    && /public_deployment/.test(bodyOfFunction(server, "normalizeMissionPlanConfigKey")),
);
assert(
  "Plan Verifier checks canonical blocking configuration keys instead of raw keyword branches",
  /const key = normalizeMissionPlanConfigKey\(config\)/.test(verifierSelfContradictionBody)
    && /key === "douyin_data_source"/.test(verifierSelfContradictionBody)
    && /key === "table_data_source"/.test(verifierSelfContradictionBody)
    && /key === "webhook_data_source"/.test(verifierSelfContradictionBody)
    && /key === "email_config"/.test(verifierSelfContradictionBody)
    && /key === "public_deployment"/.test(verifierSelfContradictionBody)
    && !/const key = String\(config \|\| ""\)\.toLowerCase\(\)/.test(verifierSelfContradictionBody),
);

const followUpBody = bodyOfFunction(server, "applyMissionFollowUp");
assert("Follow-up derives stages from MissionPlan", /stageKeysFromMissionPlan\(missionPlan\)/.test(followUpBody));
assert(
  "Follow-up does not use dispatchStages as execution source",
  !/if\s*\(\s*dispatch\.dispatchStages\.length\s*\)/.test(followUpBody)
    && !/markFollowUpStages\(normalizedMission,\s*dispatch\.dispatchStages\)/.test(followUpBody),
);
assert(
  "MissionPlan follow-up artifact reset uses only MissionPlan stage keys",
  /function missionPlanControlsExecution/.test(server)
    && /const stages = new Set\(planStages\)/.test(bodyOfFunction(server, "resetArtifactsForDispatch"))
    && /const resetStages = new Set\(planStages\)/.test(bodyOfFunction(server, "reconcileWorkersForDispatch"))
    && !/dispatch\?\.dispatchStages/.test(bodyOfFunction(server, "resetArtifactsForDispatch"))
    && !/dispatch\?\.dispatchStages/.test(bodyOfFunction(server, "reconcileWorkersForDispatch")),
);
assert(
  "Answer-only follow-up returns a CEO reply instead of leaving the mission running",
  /hasExecutableFollowUpWork/.test(followUpBody)
    && /const hasExecutableFollowUpWork = hasExecutableMissionWork/.test(followUpBody)
    && /missionPlanHasExecutableWork\(missionPlan\)/.test(followUpBody)
    && /normalizedMission\.status\s*=\s*"answered"/.test(followUpBody)
    && /ceoReply:\s*normalizedMission\.ceoReply/.test(followUpBody),
);
assert(
  "Watch follow-up creates the watch deliverable but still executes MissionPlan task stages",
  /createWatchMissionFromMissionPlan/.test(followUpBody)
    && /workOrders:\s*missionPlanWorkOrders/.test(followUpBody)
    && /executionStages:\s*missionPlanStageKeys/.test(followUpBody)
    && !/buildMissionPlanWorkerSnapshot/.test(followUpBody),
);
assert(
  "New mission route derives stages from MissionPlan",
  /const missionPlanStageKeys = stageKeysFromMissionPlan\(missionPlan\)/.test(server)
    && !/if\s*\(\s*dispatch\.dispatchStages\.length\s*\)/.test(server),
);
const newMissionBody = bodyOfFunction(server, "createMissionFromPlannedCommand");
assert(
  "New Watch Mission creates watch deliverable without skipping worker tasks",
  /createWatchMissionFromMissionPlan/.test(newMissionBody)
    && /queueMission\(mission\)/.test(newMissionBody)
    && /runMissionPipeline\(mission,\s*data\)/.test(newMissionBody)
    && /executionStages:\s*missionPlanStageKeys/.test(newMissionBody)
    && !/buildMissionPlanWorkerSnapshot/.test(newMissionBody),
);
const executeMissionStageBody = bodyOfFunction(server, "executeMissionStage");
assert(
  "Manual worker stage execution is gated by MissionPlan task stages",
  /const allowedStageKeys = getMissionStageKeys\(mission\)/.test(executeMissionStageBody)
    && /STAGE_NOT_IN_MISSION_PLAN/.test(executeMissionStageBody)
    && /getMissionPlanForExecution\(mission\)/.test(executeMissionStageBody),
);
const startAgentRunBody = bodyOfFunction(server, "startAgentRun");
assert(
  "Agent run startup cannot invent a run for a non-queued MissionPlan stage",
  /if \(index === -1\)/.test(startAgentRunBody)
    && /AGENT_RUN_NOT_QUEUED/.test(startAgentRunBody),
);
assert(
  "Watch Mission worker shortcut is removed",
  !/function buildMissionPlanWorkerSnapshot/.test(server)
    && !/Watch Mission configured; recurring execution is handled by the scheduler/.test(server),
);
assert(
  "New MissionPlan execution does not pre-classify prompts with createMissionFromPrompt",
  /applyMissionPlanToMission\(createMissionShellFromPlan\(prompt,\s*missionPlan\)/.test(server)
    && !/applyMissionPlanToMission\(createMissionFromPrompt/.test(server),
);

const legacyMissionRouteBody = blockAfter(server, 'method === "POST" && pathname === "/api/missions"');
assert(
  "Legacy mission POST delegates to unified CEO command executor",
  /executeCeoCommand\(data,\s*\{[\s\S]*currentMissionId:\s*""/.test(legacyMissionRouteBody)
    && !/planCeoMission\(/.test(legacyMissionRouteBody)
    && !/createMissionShellFromPlan/.test(legacyMissionRouteBody),
);
const ceoCommandRouteBody = blockAfter(server, 'method === "POST" && pathname === "/api/ceo/command"');
assert(
  "CEO command route queues by default instead of running the legacy synchronous pipeline",
  /autoRun:\s*body\.autoRun\s*===\s*true/.test(ceoCommandRouteBody),
);
assert(
  "CEO command route returns blocked MissionPlan as a normal CEO result",
  /sendBlockedCeoResultIfPresent\(res,\s*data,\s*error\)/.test(ceoCommandRouteBody),
);
assert(
  "Legacy mission route queues by default instead of running the legacy synchronous pipeline",
  /autoRun:\s*body\.autoRun\s*===\s*true/.test(legacyMissionRouteBody),
);
assert(
  "Legacy mission route returns blocked MissionPlan as a normal CEO result",
  /sendBlockedCeoResultIfPresent\(res,\s*data,\s*error\)/.test(legacyMissionRouteBody),
);
const legacyFollowUpRouteBody = blockAfter(server, 'method === "POST" && missionFollowUpMatch');
assert(
  "Legacy follow-up POST delegates to unified CEO command executor",
  /executeCeoCommand\(data,\s*\{[\s\S]*currentMissionId:\s*data\.missions\[index\]\.id/.test(legacyFollowUpRouteBody)
    && !/applyMissionFollowUp\(/.test(legacyFollowUpRouteBody)
    && !/planCeoMission\(/.test(legacyFollowUpRouteBody),
);
assert(
  "Legacy follow-up route returns blocked MissionPlan as a normal CEO result",
  /sendBlockedCeoResultIfPresent\(res,\s*data,\s*error\)/.test(legacyFollowUpRouteBody),
);
const craftDispatchBody = bodyOfFunction(server, "dispatchCsRecommendationToMission");
assert(
  "Craft recommendation dispatch reports back through CEO MissionPlan",
  /executeCeoCommand\(data,\s*\{/.test(craftDispatchBody)
    && /buildCsDispatchPrompt\(sourceMission,\s*recommendation\)/.test(craftDispatchBody)
    && /autoRun:\s*false/.test(craftDispatchBody)
    && !/createMissionFromPrompt\(/.test(craftDispatchBody)
    && !/runMissionPipeline\(createMissionFromPrompt/.test(craftDispatchBody),
);
assert(
  "Craft recommendation dispatch preserves blocked CEO MissionPlan decisions",
  /catch \(error\)/.test(craftDispatchBody)
    && /blockedCeoResultFromError\(error\)/.test(craftDispatchBody)
    && /commandMode:\s*"blocked_plan"/.test(bodyOfFunction(server, "blockedCeoResultFromError"))
    && /ceoDispatchStatus:\s*"blocked"/.test(craftDispatchBody),
);
const craftDispatchRouteBody = blockAfter(server, 'method === "POST" && missionCsDispatchMatch');
assert(
  "Craft recommendation API awaits MissionPlan dispatch",
  /await dispatchCsRecommendationToMission/.test(craftDispatchRouteBody)
    && /missionPlan:\s*result\.ceoResult\?\.missionPlan/.test(craftDispatchRouteBody),
);
assert(
  "Craft recommendation API returns blocked MissionPlan as a normal CEO result",
  /result\.blocked \|\| result\.reused \? 200 : 201/.test(craftDispatchRouteBody)
    && /blocked:\s*Boolean\(result\.blocked/.test(craftDispatchRouteBody)
    && /verification:\s*result\.ceoResult\?\.verification/.test(craftDispatchRouteBody),
);
const inboxClassificationBody = bodyOfFunction(server, "inboxClassificationSchema");
assert(
  "Inbox classification does not decide worker dispatch stages",
  !/dispatchStages/.test(inboxClassificationBody)
    && !/dispatchPrompt/.test(inboxClassificationBody)
    && !/Allowed dispatch stages/.test(server),
);
const scanEmailInboxBody = bodyOfFunction(server, "scanEmailInbox");
assert(
  "Email scan stores business signals, not pre-routed worker stages",
  !/dispatchStages:\s*classification\.dispatchStages/.test(scanEmailInboxBody)
    && !/dispatchPrompt:\s*classification\.dispatchPrompt/.test(scanEmailInboxBody),
);
const dispatchInboxBody = bodyOfFunction(server, "dispatchInboxItemToCeo");
assert(
  "Inbox dispatch sends the business signal to CEO MissionPlan instead of using Craft routing",
  /const prompt = buildInboxCeoPrompt\(item\)/.test(dispatchInboxBody)
    && /planCeoMission\(/.test(dispatchInboxBody)
    && !/item\.dispatchPrompt/.test(dispatchInboxBody)
    && !/item\.dispatchStages/.test(dispatchInboxBody),
);
assert(
  "Inbox dispatch preserves blocked CEO MissionPlan decisions",
  /blockedCeoResultFromError\(error\)/.test(dispatchInboxBody)
    && /item\.status = "blocked"/.test(dispatchInboxBody)
    && /missionPlan:\s*blockedResult\.missionPlan/.test(dispatchInboxBody),
);
const executePlannedBody = bodyOfFunction(server, "executePlannedCeoCommand");
const executeCeoCommandBody = bodyOfFunction(server, "executeCeoCommand");
assert(
  "CEO command execution is split into planner output and MissionPlan executor",
  /function executePlannedCeoCommand/.test(server)
    && /planned\?\.missionPlan/.test(executePlannedBody)
    && /plan\.shouldCreateNewMission === false/.test(executePlannedBody)
    && /applyMissionFollowUp\(currentMission,\s*prompt,\s*data,\s*planned\)/.test(executePlannedBody)
    && /createMissionFromPlannedCommand\(prompt,\s*data,\s*planned,\s*autoRun\)/.test(executePlannedBody)
    && (
      /return executePlannedCeoCommand\(data,\s*\{/.test(executeCeoCommandBody)
      || /const result = await executePlannedCeoCommand\(data,\s*\{/.test(executeCeoCommandBody)
    )
    && !/createMissionFromPlannedCommand\(prompt,\s*data,\s*planned,\s*autoRun\)/.test(executeCeoCommandBody)
    && !/applyMissionFollowUp\(currentMission,\s*prompt,\s*data,\s*planned\)/.test(executeCeoCommandBody),
);
const inboxDispatchRouteBody = blockAfter(server, 'method === "POST" && inboxDispatchMatch');
assert(
  "Inbox dispatch API returns blocked MissionPlan as a normal CEO result",
  /result\.blocked \? 200 : 201/.test(inboxDispatchRouteBody),
);
const watchPostRouteBody = blockAfter(server, 'method === "POST" && pathname === "/api/watch-missions"');
assert(
  "Watch Mission POST delegates to CEO MissionPlan instead of creating watch records directly",
  /buildWatchCeoPromptFromBody\(body\)/.test(watchPostRouteBody)
    && /executeCeoCommand\(data,\s*\{/.test(watchPostRouteBody)
    && !/normalizeWatchMission\(\{/.test(watchPostRouteBody)
    && !/data\.watchMissions\.unshift\(watchMission\)/.test(watchPostRouteBody),
);
const ceoBlueprintRouteBody = blockAfter(server, 'method === "POST" && pathname === "/api/ceo/blueprint"');
assert(
  "CEO blueprint preview route returns unified MissionPlan planner output",
  /planCeoMission\(/.test(ceoBlueprintRouteBody)
    && /blueprint:\s*planned\.blueprint/.test(ceoBlueprintRouteBody)
    && /missionPlan:\s*planned\.missionPlan/.test(ceoBlueprintRouteBody)
    && /verification:\s*planned\.verification/.test(ceoBlueprintRouteBody)
    && !/planCeoDispatch\(/.test(ceoBlueprintRouteBody),
);
assert(
  "Watch Mission POST returns blocked MissionPlan as a normal CEO result",
  /sendBlockedCeoResultIfPresent\(res,\s*data,\s*error\)/.test(watchPostRouteBody),
);

const verifierBody = bodyOfFunction(server, "verifyMissionPlan");
[
  "MISSING_RECIPIENT",
  "MISSING_SMTP_CONFIG",
  "MISSING_PERMISSION_TARGET",
  "PERMISSION_CAPABILITY_NOT_READY",
  "PERMISSION_CONTEXT_MISSING",
  "PERMISSION_NOT_GRANTED",
  "TWO_FACTOR_REQUIRED",
  "DATA_SOURCE_NOT_READY",
  "WATCH_WITHOUT_DELIVERABLE",
  "WATCH_SOURCE_UNSPECIFIED",
  "WATCH_AS_APP_DELIVERY",
  "DELIVERABLE_WITHOUT_PRODUCER",
  "DELIVERABLE_PRODUCER_CAPABILITY_MISMATCH",
  "DELIVERABLE_WITHOUT_ACCEPTANCE",
  "OUTBOUND_WITHOUT_DELIVERY_CAPABILITY",
  "FOLLOW_UP_WITHOUT_CONTEXT",
  "REFERENCE_CONTEXT_SHOULD_FOLLOW_UP",
].forEach((code) => {
  assert(`Plan Verifier checks ${code}`, verifierBody.includes(code));
});
assert(
  "Plan Verifier no longer requires fixed Design, Code, QA, or Craft carriers",
  !/APP_WITHOUT_CODE|NEW_APP_WITHOUT_DESIGN|APP_WITHOUT_CRAFT|DOCUMENT_WITHOUT_CODE|FILE_WITHOUT_CODE|GRAPHIC_WITHOUT_CODE|VIDEO_WITHOUT_CODE|DELIVERABLE_WITHOUT_QA|EMAIL_WITHOUT_CRAFT/.test(verifierBody),
);
const watchDeliverableBody = bodyOfFunction(server, "missionPlanWatchDeliverable");
assert(
  "Watch deliverable resolution only uses explicit MissionPlan deliverables",
  /normalizeMissionPlanDeliverableType\(item\.type\) === "watch_mission"/.test(watchDeliverableBody)
    && !/missionType/.test(watchDeliverableBody)
    && !/cadence/.test(watchDeliverableBody)
    && !/ownerVisibleResult:\s*plan\.ceoReply/.test(watchDeliverableBody),
);
assert(
  "Watch Mission execution is gated by explicit watch_mission deliverable, not missionType",
  /function isWatchMissionPlan/.test(server)
    && /return Boolean\(missionPlanWatchDeliverable\(plan\)\)/.test(bodyOfFunction(server, "isWatchMissionPlan")),
);
assert(
  "Plan Verifier requires structured watch data source instead of inferring it from MissionPlan text",
  !/function inferPlanDataSourceType/.test(server)
    && /function resolvePlanWatchSourceType/.test(server)
    && /dataSourceTypesFromPlanConfig\(plan\)/.test(bodyOfFunction(server, "resolvePlanWatchSourceType"))
    && /WATCH_SOURCE_UNSPECIFIED/.test(verifierBody)
    && !/founderCommand/.test(bodyOfFunction(server, "resolvePlanWatchSourceType")),
);
const deliveryRequirementsBody = bodyOfFunction(server, "inferDeliveryRequirements");
assert(
  "Delivery requirements are driven by MissionPlan deliverable channels, not prompt keyword scanning",
  /deliveryRequirementsFromMissionPlan\(getMissionPlanForExecution\(mission\)\)/.test(deliveryRequirementsBody)
    && !/isOnlineCollectionPrompt/.test(deliveryRequirementsBody)
    && /missing_mission_plan/.test(deliveryRequirementsBody),
);
const needsEmailBody = bodyOfFunction(server, "missionPlanNeedsEmail");
const needsPublicBody = bodyOfFunction(server, "missionPlanNeedsPublicDeployment");
assert(
  "Verifier detects email delivery only from structured MissionPlan channel or recipient",
  /normalizeMissionPlanDeliverableChannel\(item\.channel\)/.test(needsEmailBody)
    && /channel === "email"/.test(needsEmailBody)
    && /extractEmailRecipients\(item\.recipient \|\| ""\)/.test(needsEmailBody)
    && !/missionPlanDeliverableText/.test(needsEmailBody)
    && !/ownerVisibleResult/.test(needsEmailBody)
    && !/hasNegatedEmailIntent/.test(server),
);
assert(
  "Verifier detects public deployment only from structured MissionPlan channel on runnable app deliverables",
  /normalizeMissionPlanDeliverableChannel\(item\.channel\)/.test(needsPublicBody)
    && /channel === "public"/.test(needsPublicBody)
    && /missionPlanDeliverableIsRunnableApp\(item\)/.test(needsPublicBody)
    && !/missionPlanDeliverableText/.test(needsPublicBody)
    && !/ownerVisibleResult/.test(needsPublicBody)
    && !/hasNegatedPublicDeploymentIntent/.test(server),
);

assert("Frontend renders CEO brain panel", /function renderCeoBrainPanel/.test(app));
assert("Frontend can render blocked MissionPlan as CEO preview", /ceoPlanPreviewMission/.test(app) && /createCeoPlanPreviewMission/.test(app));
assert("Frontend renders MissionPlan deliverables", /getMissionPlanDeliverables/.test(app));
assert("Frontend renders MissionPlan blockers", /getMissionPlanBlockers/.test(app));
assert("Frontend renders deliverable action panel from MissionPlan", /function renderMissionDeliverableActionPanel/.test(app));
assert("Frontend maps deliverable actions from deliverables", /function deliverableActionForMission/.test(app));
assert(
  "Frontend can preview blocked Inbox MissionPlans",
  /payload\.blocked && payload\.missionPlan/.test(app)
    && /createCeoPlanPreviewMission\(payload\.missionPlan/.test(app),
);
assert("Frontend derives artifact board kind from MissionPlan deliverables", /function getMissionDeliverableKindUi/.test(app) && /const deliverableKind = getMissionDeliverableKindUi\(mission\)/.test(app));
const deliverableKindBody = bodyOfFunction(app, "getMissionDeliverableKindUi");
const watchMissionUiBody = bodyOfFunction(app, "isWatchMissionUi");
assert(
  "Frontend MissionPlan deliverable kind uses deliverable handler registry, not owner-visible wording",
  /getPrimaryMissionDeliverableHandler\(mission\)/.test(deliverableKindBody)
    && !/ownerVisibleResult/.test(deliverableKindBody)
    && !/deliverableText/.test(deliverableKindBody)
    && !/pdf\|document\|doc\|file/.test(deliverableKindBody),
);
assert(
  "Frontend deliverable kind and watch checks do not read legacy taskType/toolAction",
  !/taskType/.test(deliverableKindBody)
    && !/toolAction/.test(deliverableKindBody)
    && !/taskType/.test(watchMissionUiBody)
    && !/toolAction/.test(watchMissionUiBody),
);
assert(
  "Frontend registers MissionPlan deliverable UI handlers",
  /const missionPlanDeliverableUiHandlers = \[/.test(app)
    && /id:\s*"watch"/.test(app)
    && /id:\s*"document"/.test(app)
    && /id:\s*"app"/.test(app)
    && /id:\s*"owner_reply"/.test(app)
    && /id:\s*"worker_artifacts"/.test(app)
    && /families:\s*\["watch"\]/.test(app)
    && /families:\s*\["document"\]/.test(app)
    && !/typePattern:/.test(app),
);
const deliverableUiHandlerBody = bodyOfFunction(app, "getDeliverableUiHandler");
assert(
  "Frontend deliverable UI handler resolves MissionPlan deliverables through family normalization",
  /missionPlanDeliverableFamilyFromTypeUi\(deliverable\.type\)/.test(deliverableUiHandlerBody)
    && /\.families/.test(deliverableUiHandlerBody)
    && !/typePattern/.test(deliverableUiHandlerBody),
);
const deliverableActionBody = bodyOfFunction(app, "deliverableActionForMission");
assert(
  "Frontend deliverable actions delegate through the handler registry",
  /getDeliverableUiHandler\(deliverable\)\.action\(mission,\s*deliverable\)/.test(deliverableActionBody)
    && !/pdf\|document\|docx\|doc\|watermark\|approval/.test(deliverableActionBody)
    && !/app\|mini_app\|web_app/.test(deliverableActionBody)
    && !/watch\|monitor\|recurring/.test(deliverableActionBody),
);
const planDocumentDeliverableBody = bodyOfFunction(server, "getMissionPlanDocumentDeliverable");
assert(
  "Backend routes structured document file formats to document artifacts without treating generic files as documents",
  /missionPlanDeliverableFamilyFromType\(item\.type\)/.test(planDocumentDeliverableBody)
    && /markdown/.test(planDocumentDeliverableBody)
    && /docx/.test(planDocumentDeliverableBody)
    && !/"script"/.test(planDocumentDeliverableBody)
    && !/"csv"/.test(planDocumentDeliverableBody)
    && !/"json"/.test(planDocumentDeliverableBody),
);
assert(
  "Plan Verifier checks deliverable consistency through producer and acceptance contracts",
  /missionPlanDeliverableFamilyFromType\(item\.type\)/.test(verifierBody)
    && /missionPlanDeliverableProducer\(plan, deliverable\)/.test(verifierBody)
    && /missionPlanTaskCanMaterializeDeliverable\(producer, deliverable\)/.test(verifierBody)
    && /missionPlanHasIndependentAcceptance\(plan, producer\)/.test(verifierBody)
    && !/missionPlanHasDeliverable\(plan,\s*\[\/pdf\|document\|doc\|file/.test(verifierBody)
    && !/missionPlanHasDeliverable\(plan,\s*\[\/app\|mini_app/.test(verifierBody),
);
assert(
  "Backend has no pattern-based MissionPlan deliverable helper left on the main path",
  !/function missionPlanHasDeliverable\(plan = \{\}, patterns/.test(server)
    && !/function missionHasPlanDeliverable\(mission = \{\}, patterns/.test(server),
);
const missionPlanCodeArtifactBody = bodyOfFunction(server, "buildMissionPlanCodeArtifact");
assert(
  "MissionPlan Code artifact uses deliverable-family helpers for app-like outputs",
  /const appLike = missionPlanHasAppDeliverable\(plan\)/.test(missionPlanCodeArtifactBody)
    && !/app\|web\|site\|tool\|dashboard\|console/.test(missionPlanCodeArtifactBody),
);
const artifactBoardBody = bodyOfFunction(app, "renderArtifactBoard");
assert(
  "Frontend artifact board renders only MissionPlan task stages instead of four fixed worker cards",
  /const visibleStages = plan && Array\.isArray\(plan\.tasks\)/.test(artifactBoardBody)
    && /visibleStages\.map/.test(artifactBoardBody)
    && /artifactCards \? `<div class="artifact-grid">\$\{artifactCards\}<\/div>` : ""/.test(artifactBoardBody)
    && !/<div class="artifact-grid">[\s\S]*renderDesignArtifactCard\(mission\.designArtifact/.test(artifactBoardBody),
);
assert(
  "Frontend artifact board keeps MissionPlan deliverables as the primary render source",
  /const planOverview = renderMissionPlanDeliveryOverview\(mission\)/.test(artifactBoardBody)
    && /const deliverableActions = renderMissionDeliverableActionPanel\(mission\)/.test(artifactBoardBody)
    && /renderMissionPlanSupplementalDelivery\(mission,\s*deliverableKind\)/.test(artifactBoardBody)
    && !/if \(deliverableKind === "watch"\) return/.test(artifactBoardBody)
    && !/if \(deliverableKind === "tool"\) return/.test(artifactBoardBody),
);
const deliveryRequiredStagesBody = bodyOfFunction(app, "getDeliveryRequiredStages");
assert(
  "Frontend required stages do not fall back to legacy defaults when MissionPlan tasks are empty",
  /if \(plan && Array\.isArray\(plan\.tasks\)\) return \[\.\.\.new Set\(planStages\)\]/.test(deliveryRequiredStagesBody)
    && /return \[\]/.test(deliveryRequiredStagesBody)
    && !/dispatchStages/.test(deliveryRequiredStagesBody),
);
const activeToolActionBody = bodyOfFunction(app, "getActiveToolAction");
const latestFollowUpStagesBody = bodyOfFunction(app, "getLatestFollowUpStageKeys");
assert(
  "Frontend does not read legacy toolAction or dispatchStages for active MissionPlan UI",
  /if \(plan && Array\.isArray\(plan\.deliverables\)\) return "none"/.test(activeToolActionBody)
    && /return "none"/.test(activeToolActionBody)
    && /if \(followUp\?\.missionPlan && Array\.isArray\(followUp\.missionPlan\.tasks\)\) return \[\]/.test(latestFollowUpStagesBody)
    && !/toolAction/.test(activeToolActionBody)
    && !/dispatchStages/.test(latestFollowUpStagesBody),
);
const canvasDockBody = bodyOfFunction(app, "renderCanvasDeliveryDock");
assert(
  "Canvas delivery dock is driven by MissionPlan deliverables on the main path",
  /const plan = getMissionPlan\(mission\)/.test(canvasDockBody)
    && /getPrimaryMissionDeliverable\(mission\)/.test(canvasDockBody)
    && /getDeliverableUiHandler\(deliverable\)/.test(canvasDockBody)
    && /deliverableActionForMission\(mission,\s*deliverable\)/.test(canvasDockBody)
    && /return renderLegacyCanvasDeliveryDock\(mission\)/.test(canvasDockBody)
    && !/isWatchMissionUi\(mission\)/.test(canvasDockBody)
    && !/isDocumentDeliveryMissionUi\(mission\)/.test(canvasDockBody),
);
const legacyCanvasDockBody = bodyOfFunction(app, "renderLegacyCanvasDeliveryDock");
assert(
  "Canvas legacy delivery dock is isolated from the MissionPlan path",
  /isWatchMissionUi\(mission\)/.test(legacyCanvasDockBody)
    && /isDocumentDeliveryMissionUi\(mission\)/.test(legacyCanvasDockBody),
);
const emailDeliveryMiniBody = bodyOfFunction(app, "renderEmailDeliveryMini");
assert(
  "Email delivery mini card opens Markdown attachments in the in-page Markdown modal instead of labeling every attachment as PDF",
  /attachmentFormat/.test(emailDeliveryMiniBody)
    && /attachmentLooksMarkdown/.test(emailDeliveryMiniBody)
    && /data-document-markdown-mission/.test(emailDeliveryMiniBody)
    && /打开 Markdown/.test(emailDeliveryMiniBody)
    && /打开 \$\{escapeHtml\(attachmentFormat === "pdf" \? "PDF" : "附件"\)\}/.test(emailDeliveryMiniBody),
);
const appDeliveryRequiredStagesBody = bodyOfFunction(app, "getAppDeliveryRequiredStages");
const appDeliveryReadyBody = bodyOfFunction(app, "isAppDeliveryReady");
const buildAppDeliverableActionBody = bodyOfFunction(app, "buildAppDeliverableAction");
assert(
  "App deliverables trust the server release gate and never reinterpret later follow-up acceptance",
  /\["design", "code", "qa", "cs"\]\.forEach/.test(appDeliveryRequiredStagesBody)
    && /delivery\.status === "ready"/.test(appDeliveryReadyBody)
    && /delivery\.allAgentsDone !== false/.test(appDeliveryReadyBody)
    && /Boolean\(delivery\.hasApp && delivery\.appUrl\)/.test(appDeliveryReadyBody)
    && /canonicalReady && !isUpdating/.test(appDeliveryReadyBody)
    && /isAppDeliveryReady\(mission,\s*delivery\)/.test(buildAppDeliverableActionBody)
    && /isAppDeliveryReady\(mission,\s*delivery\)/.test(legacyCanvasDockBody),
);
assert(
  "App artifact board shows the release-gate stages even when a MissionPlan omits a worker",
  /deliverableKind === "app" \? getAppDeliveryRequiredStages\(mission\) : getDeliveryRequiredStages\(mission\)/.test(artifactBoardBody),
);
const deliveryLaunchBody = bodyOfFunction(app, "renderDeliveryLaunchPanel");
assert(
  "Delivery launch panel only renders app launch for app deliverables",
  /if \(deliverableKind !== "app"\) return ""/.test(deliveryLaunchBody),
);
assert(
  "Delivery launch panel reuses the app QA release gate",
  /isReady = isAppDeliveryReady\(mission,\s*delivery\)/.test(deliveryLaunchBody),
);
const collectEnterpriseDeliverablesBody = bodyOfFunction(app, "collectEnterpriseDeliverables");
const renderDeliveryItemBodyForAppGate = bodyOfFunction(app, "renderDeliveryItem");
assert(
  "Enterprise deliverable rows do not mark apps ready before the app release gate",
  /const action = buildAppDeliverableAction\(mission\)/.test(collectEnterpriseDeliverablesBody)
    && /status:\s*action\.status/.test(collectEnterpriseDeliverablesBody)
    && !/status:\s*mission\.delivery\.appUrl \? "ready"/.test(collectEnterpriseDeliverablesBody),
);
assert(
  "Delivery list hides app preview and deployment actions until the app release gate passes",
  /const appReady = isAppDeliveryReady\(mission,\s*delivery\)/.test(renderDeliveryItemBodyForAppGate)
    && /appReady \? `<a href="\$\{escapeHtml\(delivery\.appUrl\)\}"/.test(renderDeliveryItemBodyForAppGate)
    && /busy \|\| !appReady/.test(renderDeliveryItemBodyForAppGate)
    && /appReady \? `<button class="btn" type="button" data-readme-mission=/.test(renderDeliveryItemBodyForAppGate),
);
const runAgentStageBody = bodyOfFunction(app, "runAgentStage");
const renderWorkerActionBody = bodyOfFunction(app, "renderWorkerAction");
assert(
  "Frontend worker stage requests are gated by MissionPlan tasks",
  /canRunStageFromMissionPlan\(mission,\s*stage\.key\)/.test(runAgentStageBody)
    && /return false/.test(runAgentStageBody)
    && /canRunStageFromMissionPlan\(mission,\s*stage\.key\)/.test(renderWorkerActionBody),
);
const blueprintDrawerBody = bodyOfFunction(app, "renderCeoBlueprintDrawer");
assert(
  "Frontend CEO blueprint drawer is not driven by legacy dispatchStages",
  /getBlueprintWorkerLabels\(blueprint\)/.test(blueprintDrawerBody)
    && !/dispatchStages/.test(blueprintDrawerBody),
);
const blueprintPreviewBody = bodyOfFunction(app, "renderCeoBlueprintPreview");
assert(
  "Frontend CEO blueprint preview does not expose legacy tool routing",
  /getBlueprintMissionPlan\(blueprint\)/.test(blueprintPreviewBody)
    && !/dispatchStages/.test(blueprintPreviewBody)
    && !/toolAction/.test(blueprintPreviewBody),
);
const blueprintPayloadBody = bodyOfFunction(app, "blueprintFromMissionPlanPayload");
const requestBlueprintBody = bodyOfFunction(app, "requestCeoBlueprint");
assert(
  "Frontend normalizes CEO blueprint previews from MissionPlan payloads",
  /payload\.missionPlan/.test(blueprintPayloadBody)
    && /payload\.mission\?\.missionPlan/.test(blueprintPayloadBody)
    && /getBlueprintMissionPlan\(payload\.blueprint\)/.test(blueprintPayloadBody)
    && /title:\s*missionPlan\.missionTitle/.test(blueprintPayloadBody),
);
assert(
  "Frontend blueprint request stores normalized MissionPlan preview",
  /blueprintFromMissionPlanPayload\(payload,\s*prompt\)/.test(requestBlueprintBody),
);
assert("Frontend has MissionPlan stage helper", /function stageKeysFromMissionPlan/.test(app));
assert(
  "Frontend does not classify watch prompts locally",
  !/isWatchPromptClient/.test(app),
);
const submitBody = bodyOfFunction(app, "submitMissionForm");
assert(
  "Frontend submits founder command to unified backend CEO command endpoint",
  /\/api\/ceo\/command/.test(submitBody)
    && !/routing\.useCurrentMission/.test(submitBody)
    && !/\/api\/missions\/\$\{contextMission\.id\}\/follow-up/.test(submitBody),
);
assert(
  "Frontend submit preview is normalized from MissionPlan payload",
  /ceoBlueprintPreview\s*=\s*blueprintFromMissionPlanPayload\(payload,\s*prompt\)/.test(submitBody),
);
assert(
  "Frontend submit runs generic MissionPlan work packages even without legacy stage keys",
  /missionPlanHasExecutableWork\(plan\)/.test(submitBody)
    && /payload\.executionReady === true/.test(submitBody)
    && /runMissionSequentially\(payload\.mission\.id/.test(submitBody)
    && !/payload\.dispatchStages/.test(submitBody)
    && !/isWatchResponse/.test(submitBody),
);
assert(
  "Generic work-package runner does not require legacy stage keys",
  !/if \(!stageKeys\.length\) return/.test(bodyOfFunction(app, "runMissionSequentially"))
    && /\/work-packages\/run/.test(bodyOfFunction(app, "runMissionSequentially")),
);
assert(
  "Explicit conversation mode binds every owner turn to the selected Mission and can resume generic work",
  /const boundPlanned = bindPlannedCommandToConversation\(planned, currentMission, conversationMode, ownerInputContext\)/.test(server)
    && /ownerInputContext:\s*body\.ownerInputContext \|\| null/.test(server)
    && /conversationMode:\s*body\.conversationMode \|\| ""/.test(server)
    && /mode === "continue_current"/.test(bodyOfFunction(server, "bindPlannedCommandToConversation"))
    && /shouldCreateNewMission:\s*false/.test(bodyOfFunction(server, "bindPlannedCommandToConversation"))
    && /mode === "new_session"/.test(bodyOfFunction(server, "bindPlannedCommandToConversation"))
    && /missionPlanHasExecutableWork\(result\.missionPlan/.test(bodyOfFunction(server, "executeCeoCommand")),
);
assert(
  "A blocked first turn is persisted as a resumable Mission conversation",
  /return persistBlockedMissionPlan\(data, prompt, planned\)/.test(server)
    && /mission\.status = capabilityIssue \? "waiting_capability" : waitingForInput \? "waiting_input" : "blocked"/.test(server)
    && /state:\s*"WAITING_CAPABILITY"/.test(server)
    && /continuedOriginalMission:\s*false/.test(server),
);
const blockerDetailsBody = bodyOfFunction(app, "getMissionPlanBlockerDetails");
const blockerClassifierBody = bodyOfFunction(app, "missionVerifierIssueBlockerDetail");
const blockerActionBody = blockAfter(app, 'document.querySelectorAll("[data-mission-blocker-action]")');
const approvalPanelBody = bodyOfFunction(app, "renderEnterpriseApprovalPanel");
const integrationConfigBody = bodyOfFunction(app, "openIntegrationPluginConfiguration");
assert(
  "Frontend classifies Mission blockers before choosing an owner action",
  /runtime_error/.test(blockerDetailsBody)
    && /needs_connector/.test(app)
    && /needs_input/.test(blockerDetailsBody)
    && /needs_approval/.test(app)
    && /plan_invalid/.test(app),
);
assert(
  "Frontend only opens approval UI for concrete approval codes",
  /BUSINESS_ACTION.*TOOL_EXECUTION.*AGENTTEAMS.*LAMBOO_MCP.*APPROVAL_REQUIRED/s.test(blockerClassifierBody)
    && !/if \(\/APPROVAL\|PERMISSION\|TWO_FACTOR\|2FA\|AUTHORIZATION\//.test(blockerClassifierBody),
);
assert(
  "Permission denials and security verification open permission settings instead of fake approval",
  /PERMISSION_NOT_GRANTED/.test(blockerClassifierBody)
    && /needs_access/.test(blockerClassifierBody)
    && /actionKind:\s*"open_settings"/.test(blockerClassifierBody)
    && /action === "open_settings"/.test(blockerActionBody),
);
assert(
  "Repeated verifier issues are deduplicated by the owner-visible action",
  /detail\.type.*detail\.actionKind.*detail\.description/.test(blockerDetailsBody)
    && !/detail\.actionTarget.*detail\.description/.test(blockerDetailsBody),
);
assert(
  "Mission blocker card uses typed actions instead of a generic Integrations jump",
  /data-mission-blocker-action/.test(approvalPanelBody)
    && /data-blocker-target/.test(approvalPanelBody)
    && !/data-tab-jump="integrations"/.test(approvalPanelBody),
);
assert(
  "Mission runtime retry keeps the same plan and uses the dedicated AgentTeams retry API",
  /retry_dispatch/.test(blockerActionBody)
    && /agentteams\/retry/.test(blockerActionBody)
    && /matrix_chunks/.test(blockerActionBody),
);
assert(
  "Missing business information returns the owner to the CEO input instead of Integrations",
  /focus_input/.test(blockerActionBody)
    && /#missionForm textarea\[name="prompt"\]/.test(blockerActionBody),
);
assert(
  "Known connector blockers open their exact profile or Skill configuration",
  /open_connector/.test(blockerActionBody)
    && /openIntegrationPluginConfiguration\(plugin, mission\)/.test(blockerActionBody)
    && /profileConfigModal = \{ section: plugin\.profileSection/.test(integrationConfigBody)
    && /skillConfigModal = \{/.test(integrationConfigBody),
);
assert(
  "Docs describe CEO MissionPlan instead of classifier routing",
  /CEO MissionPlan/.test(readme)
    && /Founder command -> DeepSeek CEO MissionPlan -> Plan Verifier -> Task Executor/.test(setup)
    && !/CEO classifier selects/i.test(setup)
    && !/CEO classifier/i.test(readme),
);

if (failures.length) {
  console.error("MissionPlan architecture check failed:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("MissionPlan architecture check passed.");
