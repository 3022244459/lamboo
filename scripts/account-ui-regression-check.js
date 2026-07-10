const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const appJs = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
const serverJs = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");

assert.match(appJs, /function mergeControlPlanePayload\(/, "frontend must merge cloud control plane payloads");
assert.match(appJs, /function mergeControlPlanePayload\(payload = \{\}, options = \{\}\)/, "control plane merges must require explicit options");
assert.match(appJs, /const allowStateMerge = options\.allowState === true/, "control plane state merge must be opt-in");
assert.match(appJs, /if \(allowStateMerge && payload\.state\)/, "account and billing refresh must not overwrite workspace business state by default");
assert.match(appJs, /async function refreshControlPlaneState\(/, "frontend must refresh account and billing status");
assert.match(appJs, /async function ensureMissionDispatchAllowed\(/, "mission dispatch must have account gate");
assert.match(appJs, /if \(!\(await ensureMissionDispatchAllowed\(\)\)\) return;/, "mission submit must run account gate before dispatch");
assert.match(appJs, /await bindCurrentAccountDevice\(\)/, "login flow should auto-bind the current device");
assert.match(appJs, /function startPricingOrderPolling\(/, "pricing modal must poll payment order state after checkout creation");
assert.match(appJs, /\/api\/billing\/orders\/\$\{encodeURIComponent\(targetOrderId\)\}/, "pricing order polling must query billing order state");
assert.match(appJs, /stopPricingOrderPolling\(\);\s*pricingModal = null/s, "closing pricing modal must stop payment order polling");
assert.doesNotMatch(appJs, /"\/api\/account\/login"/, "frontend must not use legacy direct account login");
assert.match(appJs, /"\/api\/auth\/request-code"/, "frontend must request email login code");
assert.match(appJs, /"\/api\/auth\/verify-code"/, "frontend must verify email login code");
assert.match(appJs, /data-account-logout/, "account menu must expose a logout action");
assert.match(appJs, /function renderLogoutConfirmModal\(/, "logout should render an in-app confirmation modal");
assert.match(appJs, /确定退出登录吗？/, "logout confirmation modal should ask the user before signing out");
assert.match(appJs, /data-confirm-account-logout/, "logout confirmation modal must expose a confirm action");
assert.match(appJs, /accountLogoutOverrideKey/, "logout should keep a local override while stale account state may still sync");
assert.match(appJs, /function forceGuestAccountControl\(/, "logout override should force account state to guest");
assert.match(appJs, /workspaceId:\s*""[\s\S]*workspaceName:\s*""/, "forced guest account state must clear workspace identity fields");
assert.match(appJs, /clearAccountLogoutOverride\(\);\s*mergeControlPlanePayload\(result\);/, "successful OTP login should clear the logout override before merging account state");
assert.match(appJs, /clearAccountLogoutOverride\(\);\s*mergeControlPlanePayload\(result\);[\s\S]*await loadState\(\)/, "successful OTP login must reload the account-scoped workspace state");
assert.match(appJs, /function applyLocalLogoutState\(/, "logout should clear local account UI state immediately");
assert.match(appJs, /"\/api\/account\/logout"/, "logout action must call the server logout endpoint");
assert.match(appJs, /openLogoutConfirmModal\(\);[\s\S]*data-confirm-account-logout[\s\S]*logoutAccountFromUi\(\)/, "logout menu should open a confirmation modal before signing out");
assert.match(appJs, /function logoutAccountFromUi\(\)[\s\S]*applyLocalLogoutState\(\);[\s\S]*\/api\/account\/logout/, "confirmed logout should render guest state before waiting for the network");
assert.match(appJs, /function logoutAccountFromUi\(\)[\s\S]*await loadState\(\)/, "confirmed logout must reload guest workspace state after the server clears the session");
assert.match(appJs, /function accountPayloadNeedsFullStateReload\(/, "account status refresh must detect account/profile mismatches");
assert.doesNotMatch(appJs, /!payload\?\.accountControl \|\| payload\.state/, "account mismatch detection must still run when cloud status payload includes a state object");
assert.match(appJs, /stateProfileEmail\(\)[\s\S]*incomingEmail !== currentProfileEmail/, "account status refresh must reload full workspace when profile email belongs to another account");
assert.match(appJs, /await reloadAccountScopedState\(\)/, "account status refresh must fetch full account-scoped state instead of only replacing the header");
assert.match(appJs, /function getAccountHeaderView\(/, "top-right account chip must have a dedicated account view model");
assert.match(appJs, /user-chip \$\{accountHeader\.isLoggedIn \? "" : "guest"\}/, "top-right account chip must render a guest visual state after logout");
assert.match(appJs, /const logoutAction = accountHeader\.isLoggedIn[\s\S]*data-account-logout/, "logout menu item must only render for authenticated accounts");
assert.match(appJs, /data-account-action="login"/, "guest account menu must expose a login action instead of a logout action");
assert.match(appJs, /data-open-pricing[\s\S]*套餐与设备/, "account menu must expose a persistent pricing and devices entry");
assert.doesNotMatch(appJs, /<div class="pricing-backdrop" data-close-pricing>/, "pricing modal backdrop must not close the upgrade prompt accidentally");
assert.match(appJs, /classList\.contains\("pricing-backdrop"\)\) return;/, "global modal backdrop handler must not close the pricing modal by accident");
assert.match(appJs, /function ensureStateSelections\(\)[\s\S]*activeConversationId && !\(state\?\.conversations/, "account switch should clear stale conversation selection ids");
assert.match(
  appJs,
  /function renderHybridRuntimePanel\(\)[\s\S]*const enterpriseSecurity = runtime\.enterpriseSecurity \|\| \{\};/,
  "hybrid runtime panel must declare enterpriseSecurity before rendering enterprise security status",
);
assert.match(appJs, /function userFriendlyApiErrorMessage\(/, "API errors must be translated before reaching blocking browser alerts");
assert.match(appJs, /当前套餐 Token 额度不足/, "model gateway quota errors should be shown in Chinese");
assert.match(appJs, /CEO 模型尚未配置/, "CEO model configuration errors should be shown in Chinese");
assert.match(appJs, /我正在理解这条需求：/, "CEO floating assistant should show a readable Chinese planning message");
assert.match(appJs, /pendingCeoCommand \? "思考中" : "在线"/, "CEO floating assistant status should be readable Chinese");
assert.doesNotMatch(appJs, /return `鎴戞鍦ㄧ悊瑙ｈ繖鏉￠渶姹傦細/, "CEO floating assistant must not reintroduce the corrupted planning prefix");
assert.match(appJs, /当前账号暂无交付物/, "deliverables empty state should be account-specific and readable");
assert.doesNotMatch(appJs, /杩樻病鏈\?Mission|杩樻病鏈夊彲浜や粯搴旂敤|CEO 姝ｅ湪澶勭悊|瑙勫垝涓\?/, "CEO and deliverables empty states must not render mojibake text");
assert.match(serverJs, /cloudControlPlaneRuntime/, "client state must expose cloud control plane runtime mode");
assert.match(serverJs, /external:\s*Boolean\(process\.env\.CLOUD_CONTROL_PLANE_URL\)/, "state must tell the frontend when external control plane is configured");
assert.match(serverJs, /async function handleCustomerServiceWebSocket\([\s\S]*resolveRequestWorkspaceData\(rootData, req\)/, "customer-service WebSocket must authenticate and resolve the account workspace before upgrading");
assert.match(serverJs, /if \(client\.accountId !== accountId\) continue;/, "customer-service broadcasts must stay inside the target account");
assert.doesNotMatch(serverJs, /state:\s*buildClientState\(loadData\(\)\)/, "WebSocket connect must never push the global root state");
assert.match(serverJs, /async function serveMissionOutput[\s\S]*resolveRequestWorkspaceData\(loadData\(\), req\)[\s\S]*buildClientState\(scopedData\)/, "mission outputs must resolve from the signed-in account workspace");
const socketMessageBlock = appJs.slice(
  appJs.indexOf('socket.addEventListener("message"'),
  appJs.indexOf('socket.addEventListener("close"'),
);
assert(!socketMessageBlock.includes("updateFromPayload"), "WebSocket events must refresh authoritative HTTP state instead of replacing all tenant data");
assert(socketMessageBlock.includes("scheduleCustomerServiceRealtimeStateRefresh"), "WebSocket events should trigger an account-scoped HTTP refresh");

console.log("Account UI regression passed: cloud login, device binding, and dispatch gate are wired.");
