# Lamboo Plugin Runtime Upgrade

This document is the implementation ledger for the Codex-style plugin runtime upgrade. It separates shipped foundations from future provider integrations so the product never mistakes a marketplace card for a working capability.

## Product invariant

```text
Marketplace discovery
  -> verified package source
  -> workspace installation
  -> provider connection
  -> health and smoke verification
  -> effective capability registry
  -> CEO Planner / Executor
```

Only the final registry may be read as an executable capability. A discoverable provider such as Canva is not installable or callable until Lamboo has a signed package or trusted adapter, authorization flow, runtime registration, and a passing smoke test.

## Current implementation status

| Foundation | Status | Evidence |
| --- | --- | --- |
| Marketplace catalog | Implemented | Complete discoverable directory, provider icons, search, categories, detail view, and honest availability labels |
| Plugin package registry | Implemented foundation | Package registry excludes catalog-only entries and requires a concrete package source, exact version, integrity, approval, install record, and smoke evidence |
| Workspace installations | Implemented foundation | Installations are separate from the marketplace and cannot be created by a UI-only state change |
| Connections / credentials | Integrated | Runtime connections retain their own `needs_auth`/verified status and owner action |
| Effective Capability Registry | Implemented | Only ready, enabled runtime skills enter `effectiveCapabilities`; the planner is instructed to read this layer only |
| Capability Resolver | Implemented | Resolves `ready`, `needs_auth`, `installable`, `discoverable`, and `missing`; chooses use, connect, approve/auto-install, fallback, or acquisition |
| Plugin Manifest protocol | Implemented foundation | `lamboo.plugin.v1`, JSON schema, normalizer, validator, package/source rules, component bundles, action-level permissions, health and smoke contracts |
| Eight-state lifecycle | Implemented foundation | `not_installed`, `installing`, `installed_unauthorized`, `available`, `running`, `degraded`, `disabled`, `revoked`, with legal transition enforcement and audit events |
| Auto-install policy | Implemented foundation | Verified low-risk plugins may auto-install under delegated policy; OAuth, secret, write, native, payment, account, and other high-risk permissions require approval |
| Mission wait and resume | Integrated foundation | Missing/unavailable capabilities persist `waiting_capability`, resolution evidence, resume location, and `continuedOriginalMission`; existing configuration/acquisition completion resumes the original Mission instead of opening a new one |
| Planner and verifier boundary | Implemented | Planner prompt treats marketplace metadata as discovery only; verifier raises `MARKETPLACE_PLUGIN_NOT_AVAILABLE` instead of fake install/success |
| Marketplace UX | Implemented | Catalog-only entries show “尚未接入”, have no install action, and explain the missing package/adapter boundary |
| MCP runtime | Phase 2 implemented | Verified manifests can declare Streamable HTTP MCP servers; install registration discovers and namespaces tools, validates schemas/headers, blocks private endpoints and unreviewed stdio, and promotes only policy-authorized tools |
| Plugin policy inheritance | Phase 2 implemented | `System -> Organization -> Workspace -> Role -> User -> Mission` policy resolution is enforced for install, capability resolution, MCP registration, and execution; lower scopes cannot override an upper-scope deny |
| Dynamic plugin orchestration | Phase 4 implemented | Planning/execution/recovery resolution, exact Mission checkpoints, safe auto-install policy, OAuth/config pause, and verified continuation of the original Mission |
| Provider competition and fallback | Phase 4 implemented | Providers are ranked by semantic match, verification, recent success rate, latency, price, policy, and circuit state; automatic fallback is limited to read-only or explicitly idempotent equivalent writes |
| Recommendations and commerce | Phase 4 implemented | Mission-aware recommendations, directory-only suppression, pricing manifests, quotes, workspace entitlements, and provider-contact-backed usage ledger |

## 27-point plan ledger

| # | Plan item | Current state |
| ---: | --- | --- |
| 1 | Five-layer architecture | Phase 1 implemented |
| 2 | Real plugin software packages | GitHub, Gmail, Google Drive, Figma, and Canva first-party release-locked bundles implemented |
| 3 | Plugin Manifest | Phase 1 implemented |
| 4 | Capability Resolver | Phase 1 implemented |
| 5 | Missing-capability decision tree | Implemented for use/connect/install/discover/acquire |
| 6 | Auto-install policies | Foundation implemented |
| 7 | Real install lifecycle | First-party package integrity, install record, smoke contract, and workspace installation implemented; external packages retain isolated approval flow |
| 8 | Eight plugin states | Phase 1 implemented |
| 9 | Mission pause/resume | Foundation integrated |
| 10 | Dynamic discovery during execution | Resolver distinguishes install, OAuth, provider preflight, ready, and acquisition; provider completion returns to the original Mission |
| 11 | Dependency resolution | Manifest field and validation foundation; graph installer remains |
| 12 | Version channels and compatibility | Implemented with reviewed release channels, runtime compatibility checks, update plans and rollback snapshots |
| 13 | Permissions model | Manifest and approval policy implemented |
| 14 | Action-level permissions | Runtime enforcement implemented: read actions run with `network_read`; write actions pause before provider contact until approved. Full admin policy UI remains |
| 15 | Global/role/user inheritance | Phase 2 implemented across System, Organization, Workspace, Role, User, and Mission scopes; deny and action restrictions are monotonic |
| 16 | Installation/connection/capability data models | Runtime layer DTOs implemented; production database migration remains |
| 17 | Capability Registry | Phase 1 implemented |
| 18 | Abstract planner capability selection | Prompt and resolver implemented; broader semantic aliases/evals remain |
| 19 | Plugin Manager Agent | Phase 4 orchestration layer implemented inside the generic Executor; a separate decorative agent persona is intentionally not required |
| 20 | Marketplace page | Phase 1 implemented |
| 21 | Plugin detail page | Phase 1 implemented in marketplace detail panel |
| 22 | Source strategy | Catalog/runtime/source metadata foundation implemented |
| 23 | Private plugins | Skill Runtime supports local/external packages; enterprise publishing UI remains |
| 24 | MCP as first-class runtime | Phase 2 implemented for MCP 2026-07-28 Streamable HTTP: verified-package registration, safe endpoint checks, JSON/SSE requests, tool discovery/caching, namespacing, action permission binding, policy-gated calls, and unified audit runs. Local stdio remains blocked until explicit security approval |
| 25 | Errors, retry, fallback | Honest blocked/fallback/acquire states, provider health telemetry, circuit breaker, safe provider fallback, rotating refresh-token persistence, and provider preflight invalidation implemented |
| 26 | Final architecture | Core layers are now present; remaining phases deepen provider/runtime coverage |
| 27 | Four-phase delivery plan | All four architecture phases now have executable foundations and regression gates; broader provider-by-provider production integrations and persistent database migration remain rollout work |

## Provider truth table

The first real provider packages named in the plan are GitHub, Gmail, Google Drive, Figma, and Canva. Their package, install, OAuth, read-only smoke, refresh-token, and Effective Capability Registry paths are now implemented. Production use still requires registering official OAuth clients and completing the provider consent flow; absence of those credentials is an explicit configuration state, never simulated success.

| Provider | Marketplace | Install package | Connection | Runtime verified | CEO executable |
| --- | --- | --- | --- | --- | --- |
| GitHub | Installable | First-party verified bundle | OAuth or workspace token | `GET /user` | Only after preflight |
| Gmail | Installable | First-party verified bundle | Official Google OAuth | Gmail profile | Only after preflight |
| Google Drive | Installable | First-party verified bundle | Official Google OAuth | Drive `about.user` | Only after preflight |
| Figma | Installable | First-party verified bundle | Official Figma OAuth | `GET /v1/me` | Only after preflight |
| Canva | Installable | First-party verified bundle | Official Canva OAuth + PKCE | profile endpoint | Only after preflight |

Runtime state is intentionally progressive: `可安装` -> `已安装 · 待授权` -> `已授权 · 待验证` -> `已验证 · 可用`. OAuth callback alone never promotes a capability. Resource selection and a real read-only provider response are required, and any credential change invalidates the previous verification.

## Provider OAuth deployment configuration

Use `.env.example` for local callbacks and `.env.server.example` for the production HTTPS origin. The server supports dedicated OAuth clients for:

- `LAMBOO_GITHUB_OAUTH_*`
- `LAMBOO_GMAIL_OAUTH_*`
- `LAMBOO_GOOGLE_DRIVE_OAUTH_*`
- `LAMBOO_FIGMA_OAUTH_*`
- `LAMBOO_CANVA_OAUTH_*`

Canva always uses PKCE S256. OAuth state is account/workspace bound, signed, expiring, and one-time use. Provider OAuth client secrets stay in server environment configuration; workspace access tokens, refresh tokens, guided-setup secrets, and PKCE verifiers are protected by the local secret store and redacted from browser state. Rotating refresh tokens are persisted before later calls reuse the connection.

## Phase 2 MCP and workspace policy

MCP is a runtime transport, not proof that a marketplace card is usable. Lamboo only auto-registers MCP servers from an installed manifest whose package and publisher were verified. Remote registration currently follows MCP `2026-07-28` Streamable HTTP semantics: every JSON-RPC request is a separate POST carrying protocol/client metadata, tool calls mirror method/name and approved `x-mcp-header` parameters, and both JSON and request-scoped SSE responses are accepted. Endpoints must use HTTPS; credentials in URLs, redirects, and private/link-local destinations are rejected. Local `stdio` declarations stay blocked until the native-process security review and approval flow is explicitly completed.

Discovered tools are excluded when names or schemas are invalid, header annotations are unsafe, a name collides, the manifest did not declare action-level permission, or policy filters the action. Valid tools receive stable ids shaped as `plugin.server.tool` and enter the same Effective Capability Registry that the CEO reads. Failed, disabled, expired, or `needs_config` registrations never enter that registry.

Plugin policy is inherited in this order:

```text
System -> Organization -> Workspace -> Role -> User -> Mission
```

More specific scopes may further restrict a plugin or action, but cannot reopen a plugin denied by an upper scope. The Integration Center can change the Workspace rule; role/user rules remain server-side policy data. The same computed policy gates installation, MCP registration, capability resolution, native/provider execution, and MCP tool calls. High-risk or destructive MCP actions still require explicit approval even when the plugin itself is enabled.

## Acceptance gates

Run:

```bash
npm run check:plugin-runtime
node scripts/mission-plan-architecture-check.js
node scripts/mission-plan-behavior-check.js
node scripts/real-user-demand-regression-check.js
```

Visual QA also requires opening the real local app, opening Integration Center → Plugin Marketplace, checking catalog and detail states, verifying all icons load, confirming there is no horizontal clipping, and confirming catalog-only providers have no Install button.

## Phase 3: community and private plugin delivery

Phase 3 adds two layers that did not exist in the catalog-only implementation:

```text
Community / Enterprise developer
  -> Lamboo Plugin SDK
  -> signed .lamboo-plugin.json package
  -> publisher trust registry
  -> package + security review
  -> public / organization / workspace release
  -> isolated workspace installation
  -> Runtime registration and smoke evidence
  -> Effective Capability Registry
```

Key modules:

- `packages/plugin-sdk`: project validation, safe file collection, SHA-256 file integrity, Ed25519 signing/verification, extraction, secret-file rejection, and scaffold generation.
- `packages/plugin-registry`: publisher identities, public/community/private visibility, tenant ACLs, submissions, security review, release channels, compatibility, dependency checks, upgrade planning, and rollback history.
- `scripts/lamboo-plugin.js`: developer CLI for `init`, `validate`, `keygen`, `pack`, and `verify`.

Example local SDK flow:

```bash
npm run plugin -- init ./my-plugin --id my_company_erp --name "My Company ERP" --publisher "My Company"
npm run plugin -- validate ./my-plugin --visibility workspace
npm run plugin -- keygen /secure/path/lamboo-plugin-keys
npm run plugin -- pack ./my-plugin \
  --private-key /secure/path/lamboo-plugin-keys/ed25519-xxx.private.pem \
  --public-key /secure/path/lamboo-plugin-keys/ed25519-xxx.public.pem \
  --visibility workspace
```

Private signing keys must stay outside the plugin project and must never be uploaded in the plugin package.

The server verifies publisher trust, Ed25519 signature, package digest, and every file digest before persisting an immutable artifact. Runtime state stores only package metadata and the artifact reference; it does not duplicate the full Base64 package envelope.

### Publishing states

```text
draft
  -> review_pending
  -> changes_requested | rejected | approved
  -> published
  -> yanked
```

Visibility is an authorization boundary:

- `public`: visible to all workspaces after review.
- `organization`: visible only to allowed organization ids.
- `workspace`: visible only to allowed organization and workspace ids, with optional role restrictions.

An organization owner may review and publish that organization's private plugins. Public community releases require an independent `registry_admin` or `system_admin`; workspace owners cannot self-award `Official` or `Verified Partner` publisher status.

Server endpoints:

- `POST /api/plugin-registry/publishers`
- `POST /api/plugin-registry/submissions`
- `POST /api/plugin-registry/submissions/:id/review`
- `POST /api/plugin-registry/submissions/:id/publish`
- `POST /api/plugin-registry/plugins/:id/install`
- `POST /api/plugin-registry/plugins/:id/update-plan`
- `POST /api/plugin-registry/plugins/:id/update`
- `POST /api/plugin-registry/plugins/:id/rollback`

The owner-visible marketplace distinguishes `community_registry` from `private_plugin_registry`, shows the installed and latest version, and only exposes update or rollback actions when the registry has matching evidence.

### Production boundary

Package installation is not capability activation. A release can be:

```text
published
  -> installed_pending_runtime
  -> installed_unauthorized
  -> available
```

`installed_pending_runtime` never enters `Effective Capability Registry`. The package must still register a real MCP server or native adapter and produce passing Runtime smoke evidence. If authorization is required, it stays `installed_unauthorized` until the connection is verified. This prevents a signed but non-functional private plugin from being represented as an executable CEO capability.

Updates use staged, atomic activation: Lamboo verifies and extracts the candidate release, performs Runtime registration without replacing the active registration, and switches `active-release.json` only after the candidate passes. If the candidate Runtime fails, the old release stays active and the candidate remains staged; no rollback action is needed to restore service.

### Phase 3 acceptance gates

```bash
node scripts/plugin-sdk-regression-check.js
node scripts/plugin-registry-regression-check.js
node scripts/plugin-phase3-server-regression-check.js
npm run check:plugin-runtime
```

These gates cover signature trust, tamper detection, forbidden secret files, tenant isolation, private publishing, install state, version updates, rollback, and the rule that an installed-but-unregistered plugin is not CEO-callable.

## Phase 4: dynamic orchestration, fallback, recommendation, and commerce

Phase 4 adds a generic execution protocol rather than one provider-specific handler:

```text
Mission capability requirement
  -> Effective Capability Registry
  -> verified Provider competition
  -> use | install | connect | quote | acquire
  -> exact Mission checkpoint
  -> verified readiness event
  -> continue the same MissionPlan
```

The Provider selector ranks only ready and verified implementations. Recent real execution telemetry produces success-rate and latency evidence plus a circuit breaker after repeated retryable provider failures. The Executor may switch Provider automatically only for read-only actions, or for writes carrying an idempotency key, equivalent semantics, and an explicit fallback policy. Payments, destructive actions, ordinary writes, configuration errors, and policy denials never change Provider silently.

Recommendations are derived from current Mission requirements. Ecosystem-directory cards without a real install source remain future options and are never recommended as working solutions. The marketplace detail surface shows the recommendation reason, declared price, Provider health evidence, and verified fallback availability.

Pricing is part of the plugin manifest. Paid plugins require a generated quote and active workspace entitlement before installation or billable execution. The entitlement endpoint accepts only a paid order persisted by the server and linked to the exact quote, workspace, amount, currency, and verified provider transaction; browser-supplied `paid` flags are never trusted. Usage is recorded only after a completed ToolRun that actually contacted the Provider; blocked, mock-only, and preflight-before-contact runs are not billable.

Server endpoints:

- `POST /api/plugin-orchestrator/resolve`
- `GET /api/plugin-orchestrator/recommendations`
- `POST /api/plugin-marketplace/:id/quote`
- `POST /api/plugin-marketplace/:id/checkout`
- `POST /api/plugin-marketplace/entitlements/activate`

### Phase 4 acceptance gates

```bash
node scripts/plugin-orchestrator-regression-check.js
node scripts/plugin-phase4-server-regression-check.js
npm run check:plugin-runtime
```

The checks cover Provider competition, circuit breaking, safe and unsafe fallback, low-risk installation decisions, recommendation truthfulness, paid quote/entitlement/usage rules, Mission pause checkpoints, original-Mission continuation hooks, marketplace health/price UX, and the prohibition on installing paid plugins without active workspace entitlement.
