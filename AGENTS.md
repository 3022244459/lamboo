# lamboo Project Architecture Memory

This file is the durable project memory for future Codex runs. Read this first when context is lost.

lamboo is not a simple chatbot and not a Dify/n8n-style node workflow tool. It is an AI-native delivery workbench for SMB owners: the owner gives one natural-language instruction, the AI CEO understands the goal, creates a Mission Plan, dispatches worker agents, verifies the result, and delivers a usable business outcome.

## 1. Product Positioning

Product name: `lamboo`.

One-line positioning:

```text
One instruction, one AI-native team, real delivery.
```

Chinese positioning:

```text
老板一句话，lamboo 调度一个 AI 原生团队完成交付。
```

Target users:

- SMB owners
- small teams without internal engineering resources
- operators who need automation but do not want to build workflows manually
- businesses that need custom agents, document processing, customer service, monitoring, reports, mini apps, and delivery automation

Product must feel like a professional desktop AI workbench, similar to Codex as a desktop app, not a loose webpage demo.

### Industry Edition Strategy

lamboo is sold as industry-specific systems, not as a vague generic agent platform. The first three sellable editions are:

- `Lamboo Commerce`: ecommerce and social retail. Focus on multi-store AI customer service, after-sales tickets, order/logistics context, refund/bad-review risk, inventory exceptions, and owner daily exception reports.
- `Lamboo Factory`: SMB manufacturing. Focus on purchase order/document extraction, production progress, material shortage, quality issues, equipment downtime, delivery risk, and production owner reports.
- `Lamboo Service`: local service businesses such as education, stores, real estate, and appointment-heavy teams. Focus on leads, appointments, follow-up, reactivation, reviews, approvals, and owner weekly summaries.

These are not three separate codebases. They are `Industry Pack` blueprints on top of one lamboo Core:

```text
lamboo Core
  -> CEO Brain
  -> Design / Code / QA / Craft agents
  -> MissionPlan / PlanVerifier / Executor
  -> Capability Registry / Skill Runtime
  -> Desktop Runtime / Cloud Control Plane
  -> Industry Pack Registry
       -> commerce
       -> manufacturing
       -> local_service
```

An Industry Pack must declare:

- customer-facing edition name
- business positioning and buyer
- measurable value promise
- default entry module
- default modules
- required connector boundaries
- KPI set
- worker focus for Design, Code, QA, and Craft
- CEO context/guidelines
- owner-visible deliverables
- go-to-market proof points
- product blueprint data for edition-specific UI defaults and sellable workflows, such as Commerce stores and customer-service knowledge, Factory production watch templates, and Service lead/appointment workflows

The canonical implementation lives in `packages/industry-packs`. UI, CEO prompts, pricing, onboarding, deployment packaging, and sales copy should read from this registry instead of duplicating industry assumptions.

Important rules:

- Do not show every generic lamboo module to every customer. A Commerce customer should primarily see commerce modules; a Factory customer should primarily see production/document/risk modules; a Service customer should primarily see lead/appointment/follow-up modules.
- Do not create a new codebase per industry unless there is a hard deployment/security reason. Prefer one core runtime plus configurable Industry Packs.
- Do not use the industry pack as a keyword router. CEO still produces a MissionPlan. The pack only provides domain defaults, available modules, likely connectors, KPI vocabulary, and business context.
- Industry packs must be business-facing. Avoid technical wording such as "node", "prompt", or "handler" in customer-visible value promises.
- New verticals should be added as new reusable Industry Packs only after the underlying capabilities are reusable and QA-covered.
- The selected Industry Pack must be part of runtime state, not just marketing copy. It should be bound by purchase entitlement, deployment config, operator provisioning, or an explicit admin action; returned to the client state; shown as the current opened edition in settings/onboarding; passed into `contextMemory.industryPack`; and used by the CEO Brain as the current customer edition.
- Customers must not choose Industry Packs inside normal product onboarding. A customer buys or receives `Lamboo Commerce`, `Lamboo Factory`, or `Lamboo Service` before entering the product; inside the product they only configure data sources, people, permissions, and the first workflow for that already-bound edition.
- UI navigation should adapt to the selected Industry Pack. Commerce can show customer service prominently; Factory should emphasize monitoring, document intelligence, and delivery risk; Service should emphasize leads, appointments, follow-up, and approvals.
- Commerce customer-service defaults must come from the Commerce `productBlueprint`, not from scattered page-level demo constants. The blueprint may seed stores, knowledge categories, knowledge articles, AI modes, quick actions, and report fields; customer-created data should override blueprint defaults.
- Factory and Service monitoring/task defaults must also come from their `productBlueprint`. The watch page should show industry templates, likely data sources, and owner-visible fields from the selected pack, then hand the chosen template back to the CEO as natural language instead of creating a task directly.
- Blueprint data is not proof of a connected platform. If a Commerce store connector is not authorized, show `needs_config`/authorization state and do not claim live message sync.
- Sales website, pricing copy, onboarding, and delivery packaging should describe `Lamboo Commerce`, `Lamboo Factory`, and `Lamboo Service` as sellable systems. Avoid describing lamboo only as a generic "agent platform".
- The public website hero, pricing section, and in-app pricing modal must explain that customers buy an industry system first, then scale that already-bound system by team size, token quota, connectors, and security level. Do not frame pricing as merely buying more generic features or as choosing an industry from inside the app.
- Industry Pack selection must not fake capability. If a pack requires a connector or skill that is not configured, the system should return `needs_config` or create a capability acquisition task instead of claiming the industry workflow is running.
- Settings and delivery pages must render Industry Pack data from `packages/industry-packs`: settings displays the bound sellable edition, while deliverables show the selected edition's delivery standards, default modules, connectors, KPIs, and owner-visible outputs. Do not duplicate these lists manually in page code except for stable label normalization.

### Industry Pack Demand Regression Gate

Industry Packs are not accepted by sales copy alone. They must pass repeatable demand regression tests that simulate real owner requests and prove either a real closed loop or an honest blocked state.

The canonical test is `scripts/industry-pack-demand-regression-check.js`.

It must cover:

- `Lamboo Commerce`: multi-store AI customer-service state for Douyin, Taobao, JD, PDD, Kuaishou, and WeChat; AI after-sales risk handling; high-risk complaint escalation; ticket creation; sentiment and quality review records; order and logistics lookup; after-sales ticket shortcut; recommended reply generation; inventory/order/refund/bad-review/lead/product operation signals; and an owner daily report capped to the most important risks, opportunities, and actions.
- `Lamboo Factory`: manufacturing exception reporting for delivery delay, material shortage, equipment downtime, quality issues, and reconciliation mismatch; real Office table/document parsing through the `document_office` capability; and owner-visible production exception output.
- `Lamboo Service`: appointment, lead follow-up, dormant member, negative review, and shift-conflict signals; local-service daily action lists; and service-channel inbound handling.

External platform coverage must be honest:

- If Douyin/Taobao/JD/PDD/Kuaishou/WeChat official credentials or service-provider authorization are missing, adapters must return `needs_config` or `blocked`.
- A blocked connector is a valid production-safe result. Claiming live sync or auto-reply without authorization is a failed regression.
- First production version may combine one real connected platform with email/spreadsheet/webhook fallback, but the UI and CEO must clearly distinguish connected, fallback, and blocked states.

## 2. Core Product Idea

The user should not need to understand agents, nodes, prompts, APIs, or workflows.

The user says things like:

```text
每天早上 8 点帮我监控抖音商户后台异常，最多给我 5 条。
读取这个 PDF，提取所有价格条款。
帮我做一个签到小程序，员工签到，管理员看统计，异常补签要审批。
把刚才的小程序链接发给刚刚那个邮箱。
给这个 Word 加默认水印并发邮件。
给我生成一个产品宣传视频，输出 MP4。
帮我做一个多店铺 AI 客服系统。
```

lamboo should decide:

- what the user really wants
- whether this is a one-time task or a long-running automation
- what context can be reused
- what configuration or authorization is missing
- which worker agents should participate
- what should be delivered
- what should be blocked instead of faked

## 3. Five-Agent Organization Model

The product metaphor is a five-person AI company.

### CEO Brain

CEO is the core brain.

CEO must not be a keyword router. Do not implement fixed branches such as:

```text
if PDF -> document flow
if mini app -> app flow
if monitor -> watch flow
```

CEO must generate a unified `Mission Plan` from:

- user request
- conversation context
- current mission
- previous deliverables
- uploaded files
- previous recipients
- configured capabilities
- blocked capabilities
- missing configuration
- worker responsibilities

The CEO output should include:

- understanding
- user-facing reply
- mission type
- whether to create a new mission
- whether this is a follow-up
- required inputs
- blocking config
- worker tasks
- deliverables
- verification requirements

### Design Agent

Responsible for:

- product flows
- UI/UX structure
- page prototypes
- monitoring dashboards
- customer-service workbench layouts
- boss-facing one-screen summaries
- interaction and delivery experience

### Code Agent

Responsible for:

- application code
- scripts
- connectors
- APIs
- document generation
- PDF/MD/PPT/video files
- deployment plans
- local file operations
- Codex CLI execution

### QA Agent

Responsible for:

- validation
- regression tests
- UI checks
- document correctness
- deliverable format consistency
- video duration checks
- email sent/not-sent verification
- blocked/fake-success detection

QA must catch mismatches such as:

```text
CEO says deliver Markdown, but executor delivers PDF.
CEO says email was sent, but SMTP is not configured.
User requests 30-second video, but output is 4 seconds.
Document summary claims to read a file, but only summarizes the prompt.
```

### Craft / CS Agent

Responsible for:

- customer success
- email sending
- notifications
- long-running scans
- feedback collection
- bug/feature request creation
- customer-service loop
- follow-up delivery

Craft must not claim success before real delivery happens.

## 4. Mission Plan Architecture

Correct architecture:

```text
User input
  -> CEO Brain
  -> Mission Plan
  -> Plan Verifier
  -> Executor
  -> Worker Agents
  -> QA
  -> Deliverables
  -> CEO/Craft follow-up
```

Wrong architecture:

```text
User input
  -> backend keyword if/else
  -> fixed PDF/app/monitor branch
```

The backend should execute CEO plans. It should not replace CEO intelligence with rigid branching.

### No Handler Proliferation

Do not solve new user requests by adding one more hard-coded handler for that request type.

Wrong pattern:

```text
new unseen request
  -> add a special PDF/app/video/icon/watch/etc handler
  -> add more frontend branches
  -> claim success through branch-specific UI
```

This turns lamboo into an if/else workflow bot and breaks the product direction.

Correct pattern:

```text
CEO Brain
  -> unified Mission Plan
  -> worker tasks with explicit output contracts
  -> generic Executor
  -> concrete artifact manifest
  -> generic Verifier
  -> generic Deliverable Renderer
```

The system may support reusable capabilities, but every capability must plug into the same contracts:

- `MissionPlan.tasks[]` decides which workers participate.
- `MissionPlan.deliverables[]` declares what the owner should receive.
- Code/worker execution must write a `deliverable manifest` with real file paths, URLs, status, format, owner-visible label, and validation requirements.
- QA validates the manifest and actual files or external side effects.
- UI renders from the manifest, not from task-type-specific assumptions.
- CEO/Craft can only say a result is complete after the manifest and QA status prove it.

Adding a narrow adapter is acceptable only when it is an integration boundary, such as Gmail, Douyin, Remotion, Cloudflare, or a document parser. It is not acceptable as a business-request branch such as "if icon", "if PDF", "if watch", or "if mini app". The default response to a new request should be to improve the generic contract, verifier, and executor, not to add another special route.

### Capability Acquisition and Skill Runtime

lamboo should behave like a general agentic execution platform, not a fixed workflow list. When the CEO receives a request that needs a capability the system does not currently have, the correct path is capability acquisition:

```text
Owner request
  -> CEO Brain creates MissionPlan
  -> Capability Registry checks available skills
  -> if capability exists: Executor runs the task
  -> if capability is missing: create capability_acquisition MissionPlan
  -> Code Agent installs/authors/configures the reusable skill
  -> QA Agent runs smoke tests and validates registry promotion
  -> new capability is registered
  -> original MissionPlan is retried
```

This is still not a business-specific branch. It is a generic skill lifecycle.

Skill Runtime rules:

- Every reusable ability must be represented by a `skill-manifest.json`.
- The manifest describes `id`, `name`, `provider`, `category`, `owner`, `ownedBy`, `capabilities`, `configSchema`, `adapterModes`, `inputSchema`, `outputSchema`, `deliverableTypes`, `riskLevel`, and `smokeTest`.
- Runtime scans `skills/**/skill-manifest.json` and merges those manifest skills into the same Capability Registry used by the CEO.
- CEO may select any registered capability from `contextMemory.skillCapabilities`; it must not invent fake capabilities and claim completion.
- If a plan references an unknown capability, Plan Verifier must produce `UNKNOWN_SKILL_CAPABILITY` with action `acquire_capability`, not a new hard-coded route.
- Capability acquisition must produce a reusable skill/adapter and test report, then retry the original mission.
- Server-side acquisition should use the unified lifecycle endpoint `/api/skills/acquire-missing`: compute the initial gap, create a `capability_acquisition` MissionPlan, resolve candidate sources through `web_research`, install or author the capability in the Skill Runtime, smoke-test it, rebuild the catalog, and return `postGap`. A lifecycle is successful only when `postGap.status === "ready"`.
- The generic Executor must run the same capability gap check before invoking skill adapters. If a required capability is missing, it should run the acquisition lifecycle first and only continue the original MissionPlan after the newly registered capability satisfies `postGap`; otherwise the mission remains blocked with the acquisition audit record.
- Capability acquisition is not complete at `postGap.status === "ready"` alone. The lifecycle/report must also expose `originalMissionResume`, and the executor must record `continuedOriginalMission: true` plus the concrete resumed tool run ids after it actually continues the original MissionPlan. If continuation does not happen, CEO/Craft must describe the mission as ready-to-resume or blocked, not completed.
- Code Agent can install a package, clone a skill, write an adapter, or configure a provider only as a reusable capability boundary.
- QA Agent must run at least a manifest registration check, mock execution, and real preflight or exact `needs_config`/`blocked` result before the capability is promoted.
- High-risk skills such as payment write actions, account automation, browser/RPA, or destructive file operations require explicit user approval and audit logging.
- Capability approval is a product interaction, not a technical admin page. Settings may expose the global approval mode (`request`, `delegate`, `full access`, `custom`), but any per-task approval shown to the owner must be spoken by the CEO assistant. When approval is required, use the CEO floating assistant card with concise approve/reject actions. Do not create a separate owner-facing approval page for skill installs.
- If Settings uses delegated or full-access approval, low-risk capability acquisition may auto-approve and continue without interrupting the owner. If Settings uses request approval, the mission should pause with a CEO message explaining the capability, expected install time, permissions, and the approve/reject choice.
- CEO and Craft cannot claim that the original task is complete until the concrete deliverable manifest and QA validation prove it.
- Web/current-information lookup is also a capability, not an ad hoc escape hatch. CEO must request `web_research` when it needs public web search, source discovery, or URL reading. Real search must use a configured legal provider such as Brave, Bing, Tavily, or Serper; direct URL fetch may run without a search provider but must block localhost/private-network targets and return traceable citations.
- Research routing must be contract-driven. CEO writes `deliverable.researchSpec` with `sourceType`, `requiredFields`, `sortBy`, `sortOrder`, time constraints, and `limit`; the Skill Runtime selects a ready adapter whose declared capabilities satisfy that contract. Never add domain/task keyword branches such as `if GitHub -> GitHub API`. Specialized connectors are valid reusable tools, but task text must never directly select them.
- QA must validate the same structured research contract against actual source records and delivered files: count, required-field coverage, sort order, citations, and rendered content. Do not add source-name-specific QA branches for each new website or provider.
- LLM providers such as DeepSeek, Gemini, OpenAI, or Claude are not search providers. They may reason over retrieved context, but they must not be represented as Brave/Bing/Tavily/Serper-style web search adapters.
- If a MissionPlan needs `web_research` plus downstream generation, the generic Executor must run `web_research` first, attach citations and source snippets to the mission as `researchArtifact`, and pass that `researchContext` into later skill payloads. Search results are part of the audited execution context, not hidden prompt text.

### Real User Demand Regression

Every production-facing capability must be checked from the owner's point of view, not only from low-level unit tests.

Required regression principle:

```text
real owner phrase
  -> CEO direct reply or MissionPlan
  -> capability lookup / gap resolution
  -> real adapter execution or explicit blocked/needs_config
  -> QA-visible proof
  -> deliverable manifest rendered by UI
```

Valid outcomes are only:

- `completed` with a real file, URL, provider result, citation, manifest, and QA evidence;
- `blocked` / `needs_config` with the exact missing authorization, credential, platform permission, safety approval, or unsupported provider reason;
- direct CEO reply when no mission should be created, such as "你能做什么" or "你是什么模型".

Invalid outcomes:

- completed status with only text saying "已生成" but no artifact;
- pending worker output while CEO/Craft says completed;
- mock adapter output in a real user flow;
- external platform action without official authorization;
- Markdown/PDF/image/video deliverable mismatch against CEO's promise;
- raw HTML or mojibake leaking into any owner-visible text.

The `scripts/real-user-demand-regression-check.js` script is the user-experience gate for this. It must cover representative boss requests such as capability questions, model identity questions, real SVG/image artifact generation, document reading, web research safety, and missing external platform authorization. Add new cases here when a new class of real user demand is introduced. Do not add business-specific handlers to pass these tests; fix the generic MissionPlan, capability, executor, verifier, or deliverable protocol.

Skill Installer / Builder rules:

- Capability acquisition starts in safe local scaffold mode: create an isolated `skill-manifest.json`, smoke-test it, and register it as a reusable capability.
- Installed local skills live under `data/skill-runtime/installed/<skill-id>/skill-manifest.json`; bundled skills live under `skills/**/skill-manifest.json`.
- External package, GitHub repo, browser automation, account automation, native binary, or network-write skill installs are blocked until the user approves the source, version pin, risk level, and rollback plan.
- External skill install lifecycle is mandatory:
  - create a pending skill install approval first;
  - npm sources must pin an exact version, for example `1.2.3`;
  - GitHub sources must pin a 40-character commit SHA;
  - approved source, pin, risk level, and rollback plan must be recorded before install;
  - write `skill-lock.json` next to the installed `skill-manifest.json`;
  - write `skill-install-record.json` with approval id, source, lock, and rollback metadata;
  - before overwriting an installed skill, create a rollback snapshot under `.rollback`;
  - create an isolated install workspace under the skill runtime before running any external command;
  - write `skill-install-plan.json` and `skill-install-log.json` for every isolated install attempt;
  - default to dry-run planning; real `git`/`npm` execution requires an explicit `executeRealInstall` approval path;
  - run external install commands without a shell and only from an allowlisted command set such as `git`, `npm`, and `node`;
  - command `cwd` must stay inside the isolated install workspace;
  - downloading or cloning a source is not enough to promote a capability; a `skill-manifest.json` must be found or authored and then QA smoke-tested;
  - run QA smoke checks before promotion;
  - if any requirement is missing, return `blocked` or `needs_config`, never pretend success.
- Before any external install, Capability Source Resolver must use the registered `web_research` capability to discover candidate official docs, GitHub repos, npm packages, APIs, or service providers. Search is a formal capability call with citations, not an ad hoc browser side path.
- Every source-resolution run must produce a `web_research_plan` that records queries, URLs, provider policy, safety policy, and citation requirements before calling search or URL fetch.
- Direct URL reading is read-only and must reject localhost, private-network, link-local, and `.local` targets. Search-provider results are only candidates until QA reviews citations and source provenance.
- Candidate sources are classified as `official_docs`, `github_repo`, `npm_package`, `web_source`, or `local_scaffold`. `github_repo` and `npm_package` candidates require approval before installation; `official_docs` can be used to author an adapter but still needs QA.
- Code Agent may create the manifest or adapter, but QA Agent must verify manifest discovery, mock execution, and real preflight before the CEO can retry the original task.
- Acquisition records are tool runs. A failed acquisition is a real blocker, not a reason to pretend the original deliverable exists.
- Every acquisition lifecycle must persist a `capability-resolution-report` audit artifact. The report must include the original gap, web research/source candidates, selected acquisition strategy, installed manifest path, QA smoke-test result, `postGap`, and the policy flags (`noBusinessSpecificHandlers`, approval requirements, source pinning, retry decision). UI and QA should trust this report over any natural-language claim.
- The system may add a new reusable capability such as `image_generation`, `web_research`, or `three_d_model_generation`; it must not add a one-off handler such as `teacup_icon_handler` or `birthday_pdf_handler`.

Production-grade capability acquisition additions:

- Source discovery is real by default. Capability source discovery must use a configured `web_research` provider such as Tavily, Brave, Bing, or Serper. If no provider is configured, the lifecycle must return `blocked` with `WEB_RESEARCH_PROVIDER_REQUIRED_FOR_SOURCE_DISCOVERY`. Mock search is allowed only when a regression test explicitly passes `researchMode: "mock"`.
- Third-party skills must enter through a marketplace-style protocol, not through arbitrary code branches. A marketplace entry must declare stable `id`, `name`, `provider`, `category`, reusable `capabilities`, `actions.execute`, `actions.validate`, `inputSchema`, `outputSchema`, `adapterModes`, `source`, risk level, config needs, and permissions.
- Marketplace sources are classified as `first_party`, `official_docs`, `github_repo`, `npm_package`, `skill_package`, `api_provider`, or `local_scaffold`. npm skills require exact semver pins. GitHub skills require a 40-character commit SHA. Unpinned external skills are blocked.
- `skill_package` is the standard third-party skill bundle protocol. A package install candidate must declare `packageUrl`, SHA-256 digest or `sha256-*` integrity, `signature`, `signatureProvider` when available, `publisher`, `packageFormat`, and `protocolVersion`. Missing package URL, digest, signature, or publisher must block marketplace validation and installation. Successful installs must persist the package protocol metadata into `skill-lock.json`, `skill-install-record.json`, and the security review so QA can trace exactly what was installed.
- `skill_package` promotion must verify the real artifact, not only the declared metadata. The installer must download or copy the package into the isolated runtime, extract the skill manifest from that artifact, compute the package SHA-256, compare it with the approved digest/integrity value, record `packageVerification`, and block promotion on missing artifacts or digest mismatch. Supported package formats must be explicit. Unknown package formats are blocked until the runtime has a real extractor, security review, rollback path, and regression coverage for that format.
- A marketplace entry or installed skill id must represent a reusable capability. Request-specific names such as `birthday_pdf_handler`, `teacup_icon_handler`, or any other one-off business handler are forbidden.
- Before promotion, every skill must pass runtime security review. Dangerous permissions such as `filesystem_write`, `filesystem_delete`, `network_write`, `native_binary`, `shell_exec`, `browser_automation`, `account_automation`, `payment_write`, and `secret_read` require explicit approval and audit metadata.
- Runtime policy validation must combine security review and smoke test. Passing source approval alone is not enough. A skill still needs mock mode, complete execute/validate actions, output schema, source pinning when external, and a successful smoke check.
- External installs must write lock, install record, rollback metadata, security review metadata, and isolated install logs. If any of these are missing, the capability is not production-ready.
- Installed skills must pass `auditInstalledSkillProductionReadiness` before CEO, Craft, UI, or billing treats them as production-ready. The audit must require `skill-lock.json`, `skill-install-record.json`, passing smoke test, security review evidence, external source pinning, rollback metadata, and verified `skill_package` digest/signature records where applicable. A manifest-only skill is a scaffold, not a sellable capability.
- When capability acquisition succeeds and `postGap.status === "ready"`, the executor must continue the original MissionPlan and record `continuedOriginalMission: true`. If the original task does not continue, CEO/Craft must not say the owner request is complete.

Skill Marketplace product rules:

- The Integrations page must expose a complete marketplace UI for third-party capabilities: status, provider, source type, capabilities, required config, permissions, source pinning, sandbox policy, approval requirement, rollback status, adapter mode, and production readiness.
- A marketplace entry is not production-ready merely because it is visible. UI must distinguish `ready`, `needs_config`, `needs_install`, `mock_only`, `best_effort`, and `blocked`.
- npm skills must show their exact semver pin. GitHub skills must show their 40-character commit SHA. If the pin is missing, installation is blocked before any runtime action.
- Real installation must go through CEO approval, isolated workspace install, lockfile, install record, rollback snapshot, security review, and smoke test. The user approval surface should be the CEO floating assistant or a compact approval card, not a hidden admin-only page.
- Free public providers cannot be described as commercial SLA. Free image providers such as Pollinations or AI Horde are `best_effort` only. Commercial SLA requires self-hosted runtime such as ComfyUI or a paid provider with contractual availability, health checks, retry policy, queueing, and fallback.
- External platforms such as Google Workspace, Shopify, Douyin, Taobao, JD, PDD, Kuaishou, Sentry, Courier, Cloudflare, Typefully, and payment providers must be marked `needs_config` or `blocked` until official API credentials, OAuth, app review, webhook signing, and required merchant/service-provider authorization exist.
- Mock adapters are for regression tests only. Production UI must never imply that a mock adapter is a real connected external platform.
- Built-in system capabilities funded by lamboo, such as `web_research` through Tavily, may be hidden from customer configuration screens, but still need server-side secret storage, usage logs, provider health status, and cost accounting.

Example manifest shape:

```json
{
  "id": "image_generation",
  "name": "Image Generation",
  "provider": "pollinations/free-dev + local-svg-fallback",
  "category": "media",
  "owner": "Code Agent",
  "ownedBy": ["Design Agent", "Code Agent", "QA Agent"],
  "capabilities": ["image generation", "prompt to image", "png output", "svg output"],
  "deliverableTypes": ["image", "png", "svg", "icon", "visual_asset"],
  "requiresConfig": false,
  "adapterModes": ["mock", "real"],
  "riskLevel": "external_free_provider",
  "smokeTest": {
    "mode": "mock",
    "prompt": "A friendly teacup cartoon icon"
  }
}
```

The product direction is therefore:

```text
LLM planner + Capability Registry + Skill Runtime + Plan Verifier + Generic Executor
```

New requests should expand reusable capabilities, not add one more request-specific handler.

### Plan Verifier

Verifier checks:

- self-consistency
- missing recipients
- missing data sources
- missing platform authorization
- unsupported worker capability
- deliverable format mismatch
- fake success claims
- unsafe actions

Verifier must not decide the product workflow. It only blocks or asks CEO to replan when the plan is invalid.

## 5. Product Shape: Hybrid Desktop + Cloud

lamboo should become a desktop app with a cloud control plane.

### Desktop App

User downloads and installs lamboo on their computer.

Desktop app handles:

- local runtime
- local files
- uploaded attachments
- generated deliverables
- local knowledge base
- local vector index
- local connectors
- local preview server
- Codex CLI execution
- secure local storage

The desktop app must eventually be installable without manual `npm start`.

### Local Runtime

Sensitive business data stays local by default:

- uploaded PDF/Word/Excel/images
- email attachments
- knowledge base
- generated apps
- generated PDFs/MD/PPT/videos
- platform credentials
- local vector indexes
- customer-service message cache
- enterprise backend connection data

Use local secure storage:

- Windows DPAPI / Credential Manager
- macOS Keychain
- encrypted local database

Never store platform tokens or API keys as plaintext JSON.

### Cloud Control Plane

Cloud handles only operational control:

- login
- subscription plan
- token quota
- device binding
- payment orders
- payment callbacks
- model gateway
- billing
- cost tracking
- risk control
- version update
- admin dashboard

Cloud should not store full customer files or full enterprise datasets by default.

## 6. Model Gateway

Desktop must not receive raw model API keys.

Correct model call flow:

```text
Desktop runtime
  -> Cloud model gateway
  -> account/session check
  -> plan/entitlement check
  -> quota check
  -> model selection
  -> DeepSeek/Gemini/OpenAI call
  -> usage and cost log
  -> response returned to desktop
```

Current intended CEO model:

- DeepSeek as the main CEO Brain provider when configured
- Gemini can be used for design/document/vision tasks when configured
- OpenAI/Codex can be used for coding, QA, and development workflows when configured

Do not tell the user "I am Claude" or similar provider claims unless that is actually the configured model. User-facing identity should be `lamboo CEO`.

## 7. Pricing, Plans, and Payment

Business model:

- SaaS membership
- user pays monthly/yearly plan
- lamboo operator buys model tokens centrally
- system deducts user quota per task/model call
- enterprise customers can use BYOK/private gateway

Suggested plans:

- Free: small token quota, local file handling, basic chat
- Plus: more tokens, PDF/Word/Excel processing, email sending
- Pro: long-running monitoring, app/page generation, video/PPT/report generation
- Business: higher quota, team account, audit logs, local data connectors
- Enterprise: private deployment, BYOK, dedicated model, dedicated support

Payment providers:

- Alipay
- WeChat Pay

Payment flow:

```text
User selects plan
  -> cloud creates order
  -> user chooses Alipay/WeChat
  -> QR code or payment URL
  -> async payment callback
  -> signature verification
  -> order status update
  -> plan activated
  -> desktop refreshes entitlement
```

Must support:

- callback signature verification
- idempotent callbacks
- order close
- payment failure handling
- no frontend amount tampering
- manual admin grant for testing/support

## 8. Official Website

The website is for:

- brand trust
- product positioning
- capability explanation
- security model
- integrations
- pricing
- desktop download
- login entry

Website should not expose development/admin entries.

Website style:

- professional SaaS
- Apple/Stripe-like clarity
- clean typography
- light premium visuals
- lamboo logo and brand identity
- no childish cartoon style on public marketing pages

Desktop app/workbench can still use a more product-specific visual style.

## 9. Core Product Modules

### CEO Mission Desk

Main workspace for natural-language instructions.

Must include:

- CEO reply
- mission plan
- worker queue
- deliverables
- blockers
- approvals/input
- task history
- file uploads
- attachment cards

Interactions should be smooth and desktop-grade. Avoid jitter, layout jumps, and fake loading.

### Integrations Center

Manages external capabilities:

- Gmail
- Google Drive
- Google Sheets
- Google Docs
- Google Calendar
- Office document intelligence
- Webhook
- Firecrawl
- Cloudflare
- Courier
- Sentry
- Remotion
- Typefully
- Douyin/e-commerce platforms
- local files
- custom API

Business-facing UI should show:

- connected
- needs authorization
- disabled
- what this integration enables
- next action

Do not dump raw technical fields unless the user opens advanced settings.

### Smart Customer Service

This is a production message-center module, not a fake chat UI.

Target product:

- multi-store customer service
- multi-platform conversations
- AI auto reply
- AI draft mode
- human takeover
- knowledge-base RAG
- order/logistics/product context
- tickets
- multi-agent collaboration
- sentiment detection
- quality review score
- WebSocket realtime updates
- Shopify/Zendesk-like business backend

Production entry paths:

- official platform API/Webhook
- official ISV/service-provider authorization
- customer-controlled forwarding/import, such as WeCom, email, webhook, CSV

Forbidden:

- scraping private personal-account inboxes as the default path
- hidden/private API assumptions
- claiming a platform is connected before authorization succeeds
- fake AI replies that bypass the configured model/retrieval path

### Document Intelligence

Document tasks must read real content, not summarize placeholder text.

Target capabilities:

- PDF parsing
- Word/docx parsing
- Excel/CSV parsing
- PPT parsing
- image understanding
- OCR or multimodal vision for scanned documents
- table extraction
- structure-aware chunking
- RAG retrieval
- citation backtracking
- summaries
- clause extraction
- watermark
- signature
- PDF/MD/PPT generation

CEO promise and deliverable must match. If CEO says Markdown, deliver Markdown. If CEO says PDF, deliver PDF.

### Deliverables

All final outputs should be tracked as deliverables:

- Web app / mini app
- PDF
- Markdown
- PPT
- MP4
- report
- deployment plan
- email sent result
- watch mission
- dashboard
- exported file

Deliverables must show real status:

- queued
- running
- ready
- failed
- blocked

Do not keep an old ready file visible under a new running deliverable name.

### Admin Console

Operator admin dashboard must support:

- users
- plans
- orders
- payment status
- token usage
- model costs
- device binding
- user ban/unban
- manual token grant
- manual plan adjustment
- error logs
- audit logs

Admin UI should be professional, Chinese-first except standard technical terms.

## 10. Smart Customer Service Production Model

All production customer-service work must map into these facts:

- `stores`
- `store_credentials`
- `customers`
- `conversations`
- `messages`
- `message_events`
- `ai_reply_drafts`
- `knowledge_articles`
- `knowledge_chunks`
- `orders`
- `logistics`
- `tickets`
- `agent_users`
- `conversation_assignments`
- `quality_reviews`
- `sentiment_events`
- `automation_rules`
- `webhook_events`
- `retry_queue`

Current package:

```text
packages/customer-service-core
```

It defines:

- Postgres table schema
- relational snapshot builder
- secret redaction
- persistence adapter

Development default:

```text
CUSTOMER_SERVICE_STORAGE=file
```

Production mode:

```text
CUSTOMER_SERVICE_STORAGE=postgres
CUSTOMER_SERVICE_DATABASE_URL=postgres://...
```

When `CUSTOMER_SERVICE_STORAGE=postgres`, customer-service mutations must persist to Postgres. If persistence fails, the API must fail instead of pretending success.

Local production dependencies:

```powershell
docker compose -f deploy/customer-service/docker-compose.yml up -d
```

Example local Postgres URL:

```text
postgres://lamboo_cs:lamboo_cs_dev_password@127.0.0.1:55432/lamboo_customer_service
```

## 11. AI Customer Service Decision Flow

```text
incoming platform message
  -> webhook signature verification
  -> idempotency check
  -> normalized Message
  -> intent classification
  -> sentiment detection
  -> risk detection
  -> knowledge retrieval
  -> order/logistics/product context enrichment
  -> DeepSeek reply or draft generation
  -> confidence score
  -> policy decision
  -> quality audit
  -> realtime WebSocket update
```

AI modes:

- `off`: human service only
- `draft`: AI drafts suggestions, human sends
- `auto`: low-risk messages can be automatically answered
- `auto_high_confidence`: only high-confidence knowledge/order/logistics matches can auto-send

High-risk or unclear messages must route to human/ticket.

## 12. Security and Production Rules

Required controls:

- platform token encryption
- OAuth refresh token protection
- Webhook signature verification
- idempotent inbound messages
- AI reply cooldown
- sensitive words and compensation promise blocking
- high-risk intent forced human handoff
- audit log for every AI auto reply
- store-level permissions
- human takeover disables AI auto-send
- SLA timeout alerts
- failed outbound retry queue
- HTTPS in production
- database backup and restore strategy
- logs and monitoring

Never:

- fake successful connection
- fake sent email
- fake deployed public URL
- fake platform message access
- fake document reading
- fake video duration
- expose raw model keys to the client

## 13. Development Principles

Use this priority order:

1. real business flow
2. correct architecture boundary
3. reliable persistence
4. explicit blocked state when config is missing
5. regression tests
6. UI polish

Do not build beautiful fake modules that cannot become production systems.

Every new capability should have:

- Capability Registry entry
- config/authorization state
- real adapter boundary
- mock adapter only for tests
- verifier checks
- executor integration
- deliverable/status record
- regression test

## 14. Current Important Commands

Build:

```powershell
npm.cmd run build
```

Customer service production checks:

```powershell
npm.cmd run check:customer-service-persistence
npm.cmd run check:customer-service-production
npm.cmd run check:customer-service-adapter
npm.cmd run check:customer-service-inbound
```

Full tests:

```powershell
npm.cmd test
```

Start local app:

```powershell
npm.cmd run dev
```

Start local customer-service Postgres/Redis:

```powershell
docker compose -f deploy/customer-service/docker-compose.yml up -d
```

PowerShell may block `npm`; use `npm.cmd`.

## 15. Roadmap to Real Production

### Step 1: Complete local production skeleton

- Keep desktop app usable locally.
- Keep Postgres/Redis compose available.
- Keep tests repeatable.
- Keep AGENTS.md updated.

### Step 2: Real cloud control plane

- deploy login/session
- deploy plan/quota
- deploy device binding
- deploy admin console
- deploy model gateway

### Step 3: Real model gateway

- move DeepSeek/Gemini/OpenAI keys to cloud/server
- log usage
- deduct quota
- block when quota is insufficient
- track cost per user/task/model

### Step 4: Real payment

- Alipay
- WeChat Pay
- callback verification
- order idempotency
- plan activation
- admin manual override

### Step 5: Desktop release

- production installer
- app icon
- auto update
- local runtime auto-start
- port conflict handling
- crash recovery

### Step 6: First real business capability

Choose one narrow production loop first:

- document processing
- email-based customer service
- enterprise WeCom/Webhook customer service
- webpage monitoring

Do not try to connect every domestic platform at once.

### Step 7: Smart customer service real channel

Start with the easiest legal channel:

- email
- enterprise WeCom
- webhook
- official platform sandbox

Then expand to:

- Douyin Open Platform / Douyin shop authorization
- Taobao/JD/PDD/Kuaishou only when service-provider permissions are available

### Step 8: Enterprise security mode

- BYOK
- private model gateway
- private deployment
- customer-owned database/server
- no sensitive data through lamboo cloud

## 16. What "Production Ready" Means

Production ready means:

- real login
- real payment
- real quota deduction
- real model gateway
- real persistence
- real deliverables
- real blocked states
- real logs
- real admin operations
- at least one real business capability loop

Buying a server is necessary but not enough. A server only gives a place to run the cloud control plane. It does not by itself complete payments, model gateway, security, desktop release, or real platform integrations.

## 17. Current Production Environment and Session Handoff

Last verified: `2026-07-13` (Asia/Shanghai).

This section is the operational handoff for future Codex sessions. Read it before changing deployment, authentication, tenancy, database, billing, email, model gateway, or customer-service code. Earlier sections describe the target architecture; this section records what is actually deployed now.

### Local and Production Locations

- Local Windows repository: `E:\职业规划\ai-service-workflow-starter`
- Production ECS instance ID: `i-j6c218vw9x5h4upn1gjy`
- Production ECS public IP: `8.210.91.128`
- ECS region/zone: Alibaba Cloud China (Hong Kong), zone B
- ECS OS: Ubuntu 22.04 64-bit
- ECS size at creation: 2 vCPU, 4 GiB RAM, 40 GiB ESSD Entry
- SSH user: `root`
- Production application directory: `/opt/lamboo/app`
- Production Compose file: `/opt/lamboo/app/docker-compose.server.yml`
- Production environment file: `/opt/lamboo/app/.env.server`

Never write the SSH password, `ADMIN_TOKEN`, SMTP authorization code, payment secrets, callback secrets, or model API keys into this file, Git, command output, screenshots, or chat summaries. The user has the SSH credential. Future sessions must request it when needed or use an already approved secure connection. Secret values belong only in local `.env` or production `.env.server` and must never be printed; checks should report only `configured: true/false` and optionally value length.

The repository currently has a large, intentional dirty worktree containing the active product work. Do not run `git reset --hard`, `git checkout --`, or revert unrelated files. Inspect `git status` and preserve existing changes before every edit or deployment.

### Public Domains and Routing

All current DNS A records point to `8.210.91.128`:

- `https://lamboo.work` and `https://www.lamboo.work`: public website
- `https://app.lamboo.work`: customer workspace
- `https://admin.lamboo.work`: operations/admin console
- `https://api.lamboo.work`: API endpoint
- `8-210-91-128.sslip.io`: temporary/fallback hostname retained in Caddy

DNS is managed in Alibaba Cloud. Caddy terminates HTTPS and reverse-proxies to the Node app on container port `4179`. Canonical routing is in `deploy/lamboo/Caddyfile`.

The Alibaba Cloud security group currently needs public inbound `80/tcp` and `443/tcp`. SSH is `22/tcp`; restrict its source IP when possible instead of leaving it open to `0.0.0.0/0`. RDP `3389` is not needed for this Ubuntu server. ICMP is optional.

### Production Service Topology

`docker-compose.server.yml` runs three services:

- `app`: Node.js lamboo server, `HOST=0.0.0.0`, `PORT=4179`
- `postgres`: PostgreSQL `16-alpine`
- `caddy`: public ports 80/443, automatic TLS, reverse proxy

Persistent storage:

- Host bind mount `/opt/lamboo/app/data` -> `/app/data`
- Host bind mount `/opt/lamboo/app/outputs` -> `/app/outputs`
- Host bind mount `/opt/lamboo/app/uploads` -> `/app/uploads`
- Host bind mount `/opt/lamboo/app/agent-output` -> `/app/agent-output`
- Host read-only installer mount `/opt/lamboo/app/dist-desktop` -> `/app/dist-desktop`
- Docker volume `lamboo_postgres_data` for PostgreSQL
- Docker volumes for Caddy certificates/config

### Standard Deployment and Verification

From the ECS:

```bash
cd /opt/lamboo/app
docker compose --env-file .env.server -f docker-compose.server.yml up -d --build
docker compose --env-file .env.server -f docker-compose.server.yml ps
docker compose --env-file .env.server -f docker-compose.server.yml logs --tail=200 app
```

For app-only changes:

```bash
cd /opt/lamboo/app
docker compose --env-file .env.server -f docker-compose.server.yml up -d --build --no-deps app
```

Before uploading changed files:

1. Run focused local regression checks.
2. Back up every remote file that will be replaced.
3. Back up `/opt/lamboo/app/.env.server` before modifying environment variables.
4. Never replace the whole remote data directory with local demo data.
5. Rebuild the relevant service and verify container status.
6. Verify the public hostname and cache-busted frontend version.
7. For model changes, run a small server-side API smoke test that prints only HTTP status/model/error, never the API key.

Useful local checks:

```powershell
node --check server.js
npm.cmd run check:account-ui
npm.cmd run check:auth-billing
npm.cmd run check:model-gateway
npm.cmd run check:workflow-postgres
npm.cmd run check:customer-service-production
npm.cmd run check:skill-e2e
npm.cmd test
```

The full suite can take time; at minimum run the checks that cover the touched boundary. Do not claim deployment success only because Docker built; verify the public endpoint and the real external capability when applicable.

### Database Reality (Do Not Overstate Migration)

Production PostgreSQL details that are safe to record:

- Engine: PostgreSQL 16
- Database: `lamboo_customer_service`
- User: `lamboo_cs`
- Password: production secret in `.env.server`, never document it
- App connection: `CUSTOMER_SERVICE_DATABASE_URL` assembled by Compose
- Customer-service mode: `CUSTOMER_SERVICE_STORAGE=postgres`
- Workflow mirror mode: enabled when `WORKFLOW_POSTGRES_SYNC=1` or when a workflow database URL is available

Customer-service relational tables are created by `packages/customer-service-core`. They include stores, credentials, customers, conversations, messages, message events, AI drafts, knowledge articles/chunks, orders, logistics, tickets, assignments, QA reviews, sentiment, automation rules, webhook events, and retry queue.

The workflow Postgres authority/projection layer is implemented by `packages/workflow-postgres`. Its default account and business tables are:

- `lamboo_workflow_users`
- `lamboo_workflow_account_workspaces`
- `lamboo_workflow_subscriptions`
- `lamboo_workflow_billing_orders`
- `lamboo_workflow_admin_audit_logs`
- `lamboo_workflow_channel_configs`
- `lamboo_workflow_customer_service_conversations`
- `lamboo_workflow_messages`
- `lamboo_workflow_knowledge_base`

Critical current boundary:

- When workflow PostgreSQL is enabled, `lamboo_workflow_account_workspaces` is the startup and cross-instance authority for each account workspace. The server restores every authoritative workspace before opening the HTTP port.
- `data/workflow-data.json` remains a local compatibility/cache projection for existing modules and file-backed assets. A local edit to an existing workspace must not override the PostgreSQL row during startup.
- Channel configs, customer-service conversations, messages, and knowledge rows carry `account_id`; writes and stale-row cleanup are account scoped. Identical source ids in different accounts must remain distinct through scoped stable ids.
- `users`, `subscriptions`, `billing_orders`, and `admin_audit_logs` are incrementally upserted projections. Authentication/session authority and some root admin/control-plane state are not yet fully replaced by workflow PostgreSQL.
- The workflow authority redacts secret-like fields before JSONB persistence while preserving non-secret quota fields such as `monthlyTokens`.
- Account workspace writes use the durable conflict-aware outbox in `packages/workflow-outbox`. The server fsyncs a protected intent before atomically replacing the compatibility JSON, then commits to PostgreSQL, publishes the revision invalidation, and removes the intent only after commit. Startup replays durable intents before PostgreSQL authority restores the local projection.
- Never delete `workflow-data.json`; it is still required for compatibility and local file-backed modules even though existing account workspaces are restored from PostgreSQL.

Before any database migration, create both a file backup and a PostgreSQL dump. A safe backup plan must include `/opt/lamboo/app/data/workflow-data.json`, bind-mounted user files, and the `lamboo_postgres_data` database.

### Multi-Account and Tenant Isolation Invariants

This is a commercial multi-account product. Every account must have isolated:

- profile/settings
- missions and worker runs
- deliverables and tool logs
- watch tasks and data sources
- stores, channels, customer-service conversations/messages
- knowledge base and document sources
- integrations/secrets
- subscription, quota, devices, orders, and audit logs

Do not use one global client state for all users. Every API request must resolve the authenticated account/workspace before reading or mutating data.

WebSocket rules fixed on `2026-07-10`:

- `/ws/customer-service` must authenticate the session.
- The socket is bound to an `accountId`.
- Broadcasts go only to sockets with the same `accountId`.
- WebSocket payloads must not contain a global `buildClientState(loadData())` snapshot.
- The frontend refreshes account-scoped `/api/state` after a same-account customer-service event.

The legacy-owner migration must preserve old data under its real owner instead of copying it into a newly logged-in user. Never make a newly created user inherit root demo/legacy workspace data.

Last verified account migration snapshot:

- `15800465254@163.com`: legacy real owner, Pro plan, used token snapshot `316128`; owns the historical workspace (39 missions, 15 knowledge entries, 8 watches, 7 stores, 68 conversations, 6 channels, and 34 tool runs at migration time).
- `2447295735@qq.com`: new Free account, used token snapshot `0`; initially owns an empty workspace.
- Admin should show both users. If one disappears or both show the same business data, stop and audit account resolution/migration before deploying further changes.

These counts are a dated verification snapshot, not permanent business metrics. Query the admin console/database for current values.

### Authentication, Subscription, Device, and Admin State

Email OTP login is also registration for a new email. The intended first-login transaction is:

1. Create the user/account record.
2. Create an active Free subscription.
3. Bind the current device subject to plan limits.
4. Write an admin audit log.
5. Keep a paid upgrade idempotent and update the same subscription after verified payment.

Logout must revoke the server session, clear the client account state, render logged-out UI, and reopen login when appropriate. A `200` response from `/logout` alone is not sufficient verification.

The admin console requires the production `ADMIN_TOKEN`. It is stored in `.env.server`; do not put it in this document. If the admin page says `Admin token is required`, enter the current token in the admin UI and save it. Do not confuse a masked token field with a failed token.

Device-limit errors must be evaluated for the authenticated account only. A brand-new email must not inherit another account's devices.

### Email Delivery State

`lamboo.work` is configured in Alibaba Cloud Direct Mail. The following DNS checks were completed:

- DKIM verified
- SPF verified
- DMARC verified
- MX verified

Login-code emails should be Chinese and use a correctly encoded display name such as `lamboo科技`. SMTP/API credentials and the exact sender are production environment settings, not source constants. The SMTP authorization code/password must never be committed. Website and desktop login must use the same cloud OTP service.

### CEO Model Gateway State

Production CEO provider is DeepSeek. Last verified deployment state on `2026-07-10`:

- `CEO_DISPATCH_PROVIDER=deepseek`
- Model: `deepseek-v4-pro`
- `DEEPSEEK_API_KEY` is configured in `/opt/lamboo/app/.env.server` (value intentionally omitted)
- A direct request from the production app container returned HTTP `200`

A previous production bug occurred because local `.env` had the DeepSeek key but ECS `.env.server` did not. In addition, the CEO planner checked only `process.env.DEEPSEEK_API_KEY` and ignored account BYOK/provider configuration. This was fixed so the CEO planner accepts either the active provider config or the server cloud key. Missing configuration now returns `CEO_MODEL_NOT_CONFIGURED` with a Chinese UI message.

When the CEO reports `Token quota exhausted before model call`, that is a subscription/quota issue, not a model-key issue. When it reports `CEO_MODEL_NOT_CONFIGURED`, check provider configuration and ECS environment presence without printing secrets.

### Production Environment Source and Key Audit

The active ECS monolith reads `/opt/lamboo/app/.env.server` through `docker-compose.server.yml`. The repository-local `.env.production` belongs to the optional standalone `deploy/control-plane/docker-compose.yml` stack and must not be copied wholesale into the current ECS monolith. In particular, its `DATABASE_URL`, `POSTGRES_PASSWORD`, `CLOUD_ADMIN_TOKEN`, and `CLOUD_CONTROL_PLANE_SECRET` describe that separate stack; the active monolith already uses the Compose-provided `CUSTOMER_SERVICE_DATABASE_URL`, `ADMIN_TOKEN`, and `APP_AUTH_SECRET` paths.

Last key-presence audit on `2026-07-10` found:

- `DEEPSEEK_API_KEY` is present in the local environment, ECS `.env.server`, and the running app container.
- `TAVILY_API_KEY` is present in the local environment, ECS `.env.server`, and the running app container.
- `GEMINI_API_KEY` exists only in the local `.env`. An in-memory smoke request from the Hong Kong ECS returned HTTP `400 FAILED_PRECONDITION` with `User location is not supported for the API use`; therefore it was intentionally not persisted to ECS.
- Production worker routing was changed on `2026-07-10`: CEO, Design, Code, QA, and Craft all use DeepSeek `deepseek-v4-pro`.
- `data/local-secret-vault.json` contains encrypted account/device integration secrets and is intentionally local; it is not a source for server-wide provider environment variables.
- A process-scoped `ANTHROPIC_AUTH_TOKEN` observed in the Codex shell belongs to the development/Codex runtime, not to lamboo production, and must not be copied to ECS.

### Production Worker Model State

Last verified production state on `2026-07-10`:

- `CEO_DISPATCH_PROVIDER=deepseek`
- `DESIGN_PROVIDER=deepseek`
- `CRAFT_PROVIDER=deepseek`
- `AI_PROVIDER=deepseek`
- `DEEPSEEK_MODEL=deepseek-v4-pro`

The generic worker gateway now has an explicit DeepSeek branch for Code and QA, rather than silently falling back to the local stage executor. Design and Craft retain their explicit DeepSeek routes. The production image no longer installs or mounts Codex CLI because the Hong Kong ECS could not complete OpenAI device authentication and the owner chose the all-DeepSeek route. The old host `/opt/lamboo/app/codex-home` directory may remain as an unused deployment artifact; do not treat its presence as active configuration.

Deployment backups for this change:

- `/opt/lamboo/app/deploy-backups/codex-workers-20260710-145949`
- `/opt/lamboo/app/deploy-backups/codex-fallback-20260710-151746`
- `/opt/lamboo/app/deploy-backups/all-deepseek-20260710-153823`
- `/opt/lamboo/app/deploy-backups/document-encoding-20260710-163309`

Production document delivery now uses `pdfkit` with the open-source Noto CJK font installed in the app image. Do not restore the old hand-written `STSong-Light` PDF writer: it depended on client font substitution, produced abnormal Latin spacing, and copied corrupted source labels into PDF output. Markdown and PDF generation must pass the MissionPlan behavior checks for readable Chinese labels, no source placeholders, and no mojibake. The CEO floating assistant opens deliverables through a blue underlined text link, not a filled or outlined button.

### Web Research and Capability-Contract Routing

Production web research uses Tavily:

- `WEB_RESEARCH_PROVIDER=tavily`
- `TAVILY_API_KEY` is configured in `/opt/lamboo/app/.env.server` (value intentionally omitted)
- Last production smoke test returned real Tavily results

A previous production failure occurred because Tavily was correctly configured in the local `.env`, but `WEB_RESEARCH_PROVIDER` and `TAVILY_API_KEY` were absent from both ECS `.env.server` and the running container. The Tavily account and quota were not the cause; deployment omitted the environment entries.

Research routing is provider-neutral and contract-driven. The CEO writes `researchSpec` (`sourceType`, required fields, sorting, time range, and limit); the runtime selects a registered adapter whose declared operations satisfy that contract. The read-only GitHub repository adapter is one reusable connector, not a keyword route or fallback selected because a prompt contains "GitHub". General web search still requires Tavily/Brave/Bing/Serper, and no specialized connector may make an unrelated research contract appear ready.

Time-sensitive research has an additional production contract. Current/latest/today/real-time research cannot fall back to model memory. The runtime searches for evidence, fetches candidate pages, resolves requested entities separately from source pages, extracts derived fields such as price from supplied evidence, runs targeted follow-up searches for missing fields, sorts with the same normalized comparator used by QA, and preserves source URLs plus field evidence. Missing evidence remains a QA failure; it is never filled from model memory.

### Universal Execution, Rework, and Acceptance Runtime

The enterprise execution core lives in `packages/universal-agent-runtime` and is integrated by `server.js`.

- Tool calls validate JSON input/output contracts, receive a stable idempotency key, have bounded timeout and transient-only retry, and persist every attempt.
- High-risk permissions such as account automation, external writes, deletion, shell/native execution, secret access, and payments require an approved execution decision unless a specific enterprise policy explicitly delegates it.
- Capability acquisition may create a local mock scaffold for development, but production recovery requires a real adapter and real smoke-test readiness. A discovered manifest or mock pass must never set `continuedOriginalMission=true` for a real mission.
- QA must inspect concrete files, tool run ids, citations, counts, formats, and content. A plan, filename, summary, or model assertion is not delivery evidence.
- Every executable mission receives one universal acceptance report. Craft cannot send, publish, or announce completion until that report passes.
- Failed acceptance checks create a structured rework directive with evidence and remediation. Rework returns to the producing stage, reruns QA, and is bounded by `MISSION_MAX_REWORK_ATTEMPTS` (default 2). Repeated or exhausted failures end in a truthful blocked state.
- Do not add task-name branches to make regressions pass. New capabilities are registered through manifests/adapters; new delivery constraints are expressed as contracts and evidence collectors.

The cross-domain regression gate is `scripts/universal-agent-runtime-regression-check.js`. It covers research, apps, visual assets, external actions, data files, tool approval, transient retry, idempotent reuse, production acquisition readiness, and bounded rework.

Use `scripts/universal-agent-live-smoke.js` for a real CEO-model matrix across research, an interactive web tool, CSV, SVG, MP4, missing document input, and an approval-gated external send. It is opt-in because it consumes provider quota. DeepSeek balance was restored on `2026-07-12`. The complete seven-case planning matrix then passed: research/app/CSV/SVG/MP4 were ready, while missing-contract and approval-gated external-send requests were truthfully blocked. Real execution separately passed current research with six evidence-backed, price-sorted entities; a responsive web app with post-Code Playwright evidence; exact CSV materialization; SVG generation and browser preview; and a real approximately 12-second Remotion MP4. Missing input and external-send cases did not fake execution. `npm.cmd test` also passed the complete repository regression suite after these changes.

Production was rebuilt from `/opt/lamboo/app` on `2026-07-12` with all CEO/Design/Code/QA/Craft providers set to DeepSeek `deepseek-v4-pro`. `https://app.lamboo.work` returned HTTP 200, Postgres remained healthy, the in-container universal runtime regression passed, and an in-container live current-research planning smoke passed with `web_research`, Markdown, and an exact limit of six.

### Account-Scoped Settings Runtime

Settings are not passive JSON. `public/app.js` applies the current account profile preferences to the document root on initial load, account reload, optimistic save, and authoritative response refresh.

- `showCeoPet=false` prevents the CEO floating assistant from rendering. The assistant is also suppressed on Settings, Profile, Integrations, and Customer Service pages so it cannot cover form actions.
- Theme (`system`/`light`/`dark`), accent color, density, motion, UI font, and code font are normalized by `server.js`, persisted in the account workspace profile, and applied through root data attributes/CSS variables.
- UI and code fonts are selected from named choices; customers must not type arbitrary CSS font stacks.
- `enterToSend` controls CEO command keyboard submission.
- `autoOpenDeliverablePreview` controls automatic Deliverables drawer opening.
- The start-page preference is applied once on initial startup and does not repeatedly redirect during live-state refresh.

The regression gate is `scripts/settings-preferences-regression-check.js`. Production Playwright verification on `2026-07-11` covered dark-theme/font selection, save and reload persistence, CEO companion disable and reload persistence, and the absence of the CEO overlay on the Settings page.

### Website, Desktop, and Installer

The website is served by the same Node app through Caddy. The current public headline requested by the owner is:

```text
一句话，指挥你的AI员工
```

The website download route `/downloads/lamboo-windows-x64.exe` selects the newest matching `lamboo-Setup-*-x64.exe` in `dist-desktop`. After material desktop changes, rebuild with:

```powershell
npm.cmd run desktop:dist
```

Then verify the installer and deploy the new artifact to `/opt/lamboo/app/dist-desktop`. Do not assume the website installer is current merely because the download link returns 200.

### Enterprise WeChat / WeCom Status

The WeCom customer-service integration work includes callback URL verification, encrypted callback handling, `sync_msg`, real `open_kfid` discovery, customer profile/avatar enrichment, outbound sending, and account-scoped realtime refresh.

Current external blocker: the owner's enterprise WeChat account was permanently banned, so real end-to-end WeCom testing is paused. Do not claim this integration is production-verified until a valid enterprise account can test inbound messages, sync, outbound replies, duplicate handling, and realtime UI updates.

Earlier Cloudflare quick-tunnel URLs were temporary and changed after reboot. Production callbacks should use the stable `api.lamboo.work` HTTPS domain, not `trycloudflare.com` URLs.

Never store or display callback Token, EncodingAESKey, API Secret, or access tokens as `[object Object]`. Secret form fields may show `saved; leave blank to keep unchanged`, while the server retains the real secret value.

### Recent Production Fixes and Backups

Important fixes completed around `2026-07-10`:

- Account-scoped workspace resolution and legacy-owner migration
- New users no longer inherit the 158 account's data
- Authenticated/account-scoped customer-service WebSocket broadcasts
- Logout/login/device/subscription creation flow and Chinese device-limit errors
- Real customer names/avatars for WeCom conversations where the API provides them
- DeepSeek CEO configuration restored on ECS and planner BYOK gate fixed
- CEO floating assistant planning/default/status text repaired and historical mojibake messages sanitized
- CEO runtime clock is grounded to `Asia/Shanghai`; current-date questions use a deterministic direct reply with zero model/Worker calls
- Tavily web research restored on ECS; GitHub public repository research has a tested read-only API fallback and no Firecrawl dependency
- CEO Agent cards and Mission operation drawers now use readable labels; the right-side drawer automatically progresses from Mission Plan to Worker Queue to persistent Deliverables with animated handoff
- Markdown and PDF plan deliverables now resolve their own file URLs and actions; the completed CEO floating reply links directly to the Deliverables drawer
- `/outputs/:missionId/*` is private account-scoped data: `serveMissionOutput` must resolve the signed-in workspace with `resolveRequestWorkspaceData` before locating a Mission. Do not revert it to `buildClientState(loadData())`, which caused valid tenant artifacts to return 404 and bypassed tenant ownership resolution
- Current frontend cache version: `20260712-work-package-executor-1`

Known production backups:

- `/opt/lamboo/app/deploy-backups/ceo-model-20260710T044751Z`
- `/opt/lamboo/app/deploy-backups/ceo-float-20260710T051811Z`
- `/opt/lamboo/app/deploy-backups/ceo-clock-20260710T053154Z`
- `/opt/lamboo/app/deploy-backups/web-research-20260710T071508Z`
- `/opt/lamboo/app/deploy-backups/ceo-feedback-20260710-141423`
- `/opt/lamboo/app/deploy-backups/universal-runtime-20260711-222026.tar.gz`
- `/opt/lamboo/app/deploy-backups/settings-runtime-20260711-232616.tar.gz`
- `/opt/lamboo/app/deploy-backups/universal-agent-20260712-035631.tar.gz`
- `workflow-data.json.backup-usage-isolation-2026-07-10T03-11-42-464Z`
- `workflow-data.json.backup-before-legacy-owner-2026-07-10T03-38-35-779Z`

Confirm the exact directory before restoring. Never restore only `server.js` or only `workflow-data.json` across incompatible schema changes without reviewing the corresponding code/data version.

Production Compose commands must include `--env-file .env.server`. Omitting it leaves `${CUSTOMER_SERVICE_POSTGRES_PASSWORD}` empty during Compose interpolation and breaks the workflow Postgres mirror even though the persisted Postgres volume remains healthy. For an app-only code rollout, use `docker compose --env-file .env.server -f docker-compose.server.yml up -d --build --no-deps app`; do not recreate Postgres for application-only changes.

### Current Progress and Remaining High-Priority Work

Completed or operational:

- Alibaba Cloud ECS, HTTPS, stable domain routing, website/app/admin/API entry points
- Dockerized Node app + PostgreSQL + Caddy
- Email OTP login/registration, subscriptions, device binding, admin audit path
- Alibaba Cloud domain email authentication and real OTP delivery
- Admin console token protection
- DeepSeek cloud CEO call verified from production container
- Gradual workflow Postgres mirror and PostgreSQL customer-service persistence
- Initial multi-account isolation repair and two-account migration verification
- Public plan/pricing data is implemented in the server/website code

Not complete or still requires production validation:

- PostgreSQL as the sole source of truth for every account-scoped module
- Full relational ownership/foreign keys for all mirrored workflow entities
- Automated PostgreSQL dumps, restore drills, monitoring, and alerting
- Real Alipay/WeChat Pay production callback certification and reconciliation
- Desktop auto-update/release lifecycle and repeated installer freshness checks
- WeCom end-to-end production validation with a non-banned enterprise account
- Other domestic commerce-platform official API permissions
- Removal of remaining legacy mojibake strings and old demo defaults
- Formal Git commit/release discipline for the current large dirty worktree

When reopening this project, do not restart from a local demo deployment or create another temporary tunnel. Continue from the ECS and paths documented above, verify current server state first, preserve tenant isolation, and update this section whenever deployment topology, database authority, account migration, domains, or production credentials location changes.

## 20. Dynamic Organization and 2D Office Evolution (2026-07-12)

The fixed five-person product metaphor is now a compatibility layer, not the target organization model.

Target organization model:

```text
Founder
  -> CEO Brain
  -> MissionPlan work packages
  -> StaffingEngine
  -> Departments and specialist roles
  -> design/code/qa/cs compatibility execution engines
  -> acceptance and deliverables
```

Canonical implementation:

- `packages/organization-runtime/index.js`: default departments, role templates, employee roster, avatar contracts, capability-based role selection, and MissionPlan staffing.
- `server.js`: exposes `contextMemory.organization`, enriches normalized MissionPlan tasks with staffing, includes the organization in `/api/state`, and serves `/api/organization`.
- `public/app.js`: renders the CEO center as an organization-driven office instead of a fixed four-worker card grid.
- `public/styles.css`: department zones, compact employee sprites, event states, six-frame work animation, responsive office layout, and reduced-motion behavior.
- `scripts/organization-runtime-regression-check.js`: registry, capability matching, legacy compatibility, and specialist staffing gate.
- `scripts/organization-office-visual-check.js`: Playwright desktop/mobile layout, overlap, viewport, and screenshot gate.

Initial organization contains seven departments and nineteen visible employees:

- Executive Office
- Planning and Research
- Design
- Engineering
- Quality and Security
- Operations and Growth
- Customer Success

Important rules:

- Do not route by task keywords. CEO writes `departmentId`, `roleId`, and `requiredCapabilities`; StaffingEngine matches those contracts against registered roles.
- During migration, every specialist role has an `engineStageKey` of `design`, `code`, `qa`, or `cs`. These are execution engines, not customer-visible organization limits.
- Do not create one permanently running model process per visible employee. Employees are role/identity instances; model calls are created only for assigned work packages.
- Office animation is a projection of MissionPlan, AgentRun, handoff, blocker, QA, and delivery events. UI animation must never control execution.
- Every employee avatar declares animation states. Current implementation uses the existing six-frame sprite families as visual fallbacks; the next asset milestone is a consistent per-role sprite atlas/Rive production pipeline without changing runtime contracts.
- Preserve tenant isolation for future organization customization. Organization instances, assignments, events, and artifacts must carry the current tenant/workspace owner before they become persisted customer data.

Second organization milestone completed on `2026-07-12`:

- `buildOrganizationRuntimeState(data)` is now the authoritative projection of active Mission, staffed tasks, AgentRun status, employee state, organization events, and cross-department handoffs.
- `/api/organization/events` is an account-scoped Server-Sent Events stream. `saveData` publishes only to the matching workspace channel and the browser receives a low-frequency heartbeat between updates. Never replace this with root-data broadcasts or an unscoped process-global organization snapshot. A future multi-replica deployment should replace the process-local event bus with Redis/Postgres pub-sub while preserving the same account key.
- `/api/state` and `/api/organization` expose the same organization runtime contract and stable revision hash. `generatedAt` may change, but clients rerender only when `runtime.revision` changes.
- The browser subscribes with `EventSource`; it does not infer execution state when an authoritative `runtime.employeeStates` entry exists.
- Cross-department dependency completion is projected as a handoff animation. Handoffs are display-only and never mutate task execution.
- Employee cards open an inspector with current work, expected output, role capabilities, execution engine, visual identity, and recent scoped organization events.
- All nineteen employees have distinct visual variant, palette, and role-accessory metadata. Existing sprite families remain compatibility art until dedicated per-role atlases are produced.
- Visual tests that load the app must not use `networkidle`, because the organization SSE connection intentionally remains open. Wait for `domcontentloaded` and a stable UI locator instead.

Third organization milestone completed on `2026-07-12`:

- `organizationRuns` is the persisted specialist-work-unit collection. One MissionPlan task produces one organization run even when several specialists share the same compatibility `stageKey`.
- `design/code/qa/cs` remains the model execution carrier. Starting, completing, failing, or rejecting a compatibility stage updates every owned specialist unit with timestamps, artifact evidence, logs, and errors.
- `/api/organization/runs` exposes only the current resolved workspace's specialist runs. Keep the route account scoped.
- Organization runtime prefers task-specific `organizationRuns` over coarse `agentRuns`, allowing frontend and backend specialists in the same code stage to show different states.
- The CEO and Plan Critic now treat operational plans, strategies, campaigns, analyses, workflows, governance mechanisms, and recurring measurable systems as concrete work products when the desired outcome includes owners, timing, metrics, artifacts, or execution. This is a semantic delivery constraint, not keyword routing.
- Optional live staffing matrix: `RUN_ORGANIZATION_LIVE_SMOKE=1 npm run smoke:organization:live`. Limit or select cases with `ORGANIZATION_LIVE_SMOKE_LIMIT` and `ORGANIZATION_LIVE_SMOKE_CASE`.
- Live DeepSeek checks on `2026-07-12` successfully staffed a twelve-role cross-functional product-delivery plan and a four-department growth-operations plan. Verification may still block execution when a required external capability is unavailable; staffing correctness and execution readiness are separate gates.
- Full-image hue rotation was removed because it altered skin and hair colors. `prepareOrganizationAvatarAtlases()` now derives nineteen independent static/work PNG atlases in the browser: it preserves transparent pixels, skin, hair, and outlines; recolors role equipment/clothing; and stamps a role emblem on every animation frame. Static assets remain a fallback, and dedicated hand-authored/generated atlases can replace the derived atlases without changing runtime contracts.
- The HTTP server handles `ECONNRESET`/`EPIPE` on normal SSE and keep-alive disconnects. Browser reload, account switch, Playwright teardown, or tab close must never terminate the Node process.

Fourth organization milestone completed on `2026-07-12`:

- `packages/work-package-runtime/index.js` is the canonical MissionPlan V2 graph layer. It normalizes every task into an independent work package with dependencies, output contract, acceptance contract, budget, access policy, model requirements, concurrency group, topological order, execution layers, and graph validation.
- New plans use `mission-plan.v2`, `work-package-graph.v2`, and `staffing.v2`. Historical tasks that only declared a goal receive a marked legacy-derived output/acceptance contract so existing Missions remain readable; new CEO plans are instructed to declare these contracts explicitly.
- `StaffingEngine` ranks every registered role using capability coverage, planner role/department preferences, current and projected workload, role access scopes, execution-model requirements, concurrency limits, and token budget. Every assignment stores its top candidates, score, selection explanation, and rejection reasons. Do not replace this with request keyword routing.
- Specialist ownership is independent from the temporary `design/code/qa/cs` execution carrier. A Customer Success specialist may own a document work package that is materialized through the Code carrier; `engineStageKey` no longer restricts the owning department.
- `organizationRuns` now persists work-package graph version, output/acceptance contracts, budget, access policy, model requirements, staffing decision, readiness, and dependency blockers. Compatibility work orders retain an embedded `workPackages[]` list so independent work is not lost when model execution is temporarily batched by carrier.
- `scripts/work-package-staffing-regression-check.js` covers graph topology, legacy dependency resolution, duplicate ids, cycles, readiness, budget rejection, permission enforcement, availability fallback, auditable staffing, compatibility carriers, and client-state persistence.
- Real DeepSeek smoke tests produced valid DAGs and staffed assignments for cross-functional product delivery, growth operations, and customer-success operating plans. The customer-success test exposed and then verified the ownership/carrier decoupling: Customer Success owns the work while Code may generate the PDF. External data-source blockers remain separate from graph/staffing readiness.
- The next execution milestone is to stop batching independent same-carrier work packages into one model call. Add a dependency-aware package executor with bounded concurrency, per-package tool/model calls, package-level acceptance/rework, and Postgres event persistence before claiming the DAG is fully executed independently.

Fifth organization milestone completed locally on `2026-07-13` (not yet deployed to ECS):

- `executeWorkPackageGraph()` in `packages/work-package-runtime/index.js` is the dependency-aware scheduler. It runs ready packages with bounded concurrency, prevents one employee or concurrency group from executing two packages simultaneously, blocks downstream packages when dependencies fail, and supports bounded same-package or cross-package rework.
- `executeMissionWorkPackages()` in `server.js` invokes Design/Code/QA/Craft separately for each work package. Independent packages that share a compatibility carrier are no longer collapsed into one model call. `agentRuns` is now only a legacy projection of package-level `organizationRuns`.
- `POST /api/missions/:id/work-packages/run` is the primary browser execution route. `public/app.js` calls it once and renders authoritative package transitions; the historical stage endpoints remain for diagnostics and compatibility.
- Every produced package is registered in `mission.workPackageArtifacts`. Deliverables may declare `producerWorkPackageId`; package artifacts retain attempt, executor, generated files, acceptance report, and status. Object arrays must never pass through the server's string-oriented `normalizeList` helper.
- QA rejection returns each failed criterion with target, actual evidence, and remediation. The scheduler resets the producing package and its descendants, passes `workPackageReworkFeedback` to the next model call, clears stale browser evidence, reruns Post-Code capabilities, and stops after the contract's `maxReworkAttempts`.
- Model payloads are recursively sanitized for legacy encoding corruption, duplicate artifacts are removed, and one bounded editable file copy is retained for rework. High-cost confirmation remains active and must use the compacted real input estimate; never auto-confirm a false high-cost estimate caused by duplicated context.
- DeepSeek stage timeouts are stage-aware (`design` 90s, `code` 180s, `qa` 120s, `cs` 90s by default) and remain bounded. Provider output containing high-confidence mojibake is rejected before files are materialized and receives one regeneration attempt.
- App QA always runs a baseline Playwright pass and, when present, a separate interaction scenario at the requested viewports. The adapter normalizes common action aliases, supports indexed locators, preserves steps/assertions/errors/layout evidence, and treats generated browser plans as contracts rather than prose.
- Deterministic tool evidence is authoritative for release: real files, manifests, Playwright assertions, console/page errors, and overflow measurements control acceptance. Model QA remains useful for risk discovery and explanation but cannot override a successful deterministic measurement or make a failed/missing tool execution pass.
- Inferred `webapp_testing` is mandatory evidence for app missions with QA. Other inferred legacy capabilities such as `document_office` are not yet required through the common runtime because their specialized handlers do not yet emit unified skill execution records; migrate those handlers before tightening that gate.
- Regression gates: `npm.cmd run check:work-package-executor`, `npm.cmd run check:organization`, `node scripts/mission-plan-behavior-check.js`, `node scripts/universal-agent-runtime-regression-check.js`, `node scripts/skill-platform-e2e-regression-check.js`, and `npm.cmd run build`.
- Opt-in real gate: `$env:RUN_WORK_PACKAGE_EXECUTOR_LIVE_SMOKE='1'; npm.cmd run smoke:work-package-executor:live`. On `2026-07-13`, a real DeepSeek customer-lead web-app mission independently executed and accepted `experience`, `implementation`, and `acceptance` packages; generated `index.html`/README files, model-call labels, package artifacts, Playwright evidence, and compatibility aggregation all passed.
- Remaining next milestone: persist every scheduler transition, handoff, acceptance result, and artifact relation as relational Postgres events instead of relying on the account JSON workspace plus the gradual mirror. Add crash-safe resume/lease semantics before multi-replica execution.

Sixth organization milestone completed locally on `2026-07-13` (not yet deployed to ECS):

- Workflow Postgres now owns six relational execution tables in addition to the existing gradual business-data mirror: `execution_runs`, `work_packages`, `execution_events`, `artifact_relations`, `acceptance_runs`, and `handoffs`. Every primary lookup includes `account_id`; never load or recover an execution by `mission_id` alone.
- `execution_runs` is the fenced lease and revision authority. A server must acquire a time-bounded lease before running a Mission, renew it with the same opaque lease token, and include that token on every transition. An expired executor cannot revive its lease or append events. A competing executor receives `WORKFLOW_EXECUTION_LEASE_HELD` rather than starting duplicate model/tool calls.
- Every accepted transition increments the execution revision inside the same Postgres transaction and writes an event with a unique `(account_id, execution_id, sequence)`. The same transaction updates the work-package projection and any artifact, acceptance, or handoff relation. JSON workspace persistence remains a UI/compatibility projection; it is no longer sufficient evidence that a package transition was durably recorded.
- Work-package events include `running`, `done`, `rework_required`, `queued`, `blocked`, and `failed`. Cross-package rework must journal the reset producer as `queued`; otherwise a restart would incorrectly reuse its previous accepted state. Dependency completion writes `handoff.ready` with explicit source and destination package ids.
- Startup recovery scans only expired `running`/`resuming` leases. It resolves the exact `accountWorkspaces[account_id]`, restores accepted package artifacts and acceptance evidence, changes interrupted `running`/`rework_required` packages to `queued`, acquires a new lease, and resumes only unfinished DAG nodes. Completed or cancelled executions are never automatically rerun.
- `createWorkflowExecutionMemoryJournal()` implements the same lease/event/projection contract for deterministic tests. The crash regression simulates one executor completing an upstream package and dying during the dependent package; after lease expiry a second executor resumes only the dependent package and preserves monotonic events, artifact evidence, acceptance, and handoff state.
- Regression gates for this milestone are `npm.cmd run check:workflow-postgres`, `npm.cmd run check:work-package-executor`, and `npm.cmd run check:organization`, followed by the full `npm.cmd test` and `npm.cmd run build`. Docker Desktop was not running during local implementation, so the deterministic journal and SQL/schema tests passed, but a real local Postgres container integration run was unavailable.
- Production rollout must run the schema migration through the app's `ensureSchema()` path, back up the ECS Postgres volume first, deploy the app without recreating Postgres, and verify lease competition plus crash recovery from inside the production network. Do not enable multiple app replicas until those production checks pass.
- The next milestone is production migration and observability: deploy these tables, add stale-lease/event-lag metrics and alerts, exercise a controlled process-kill recovery drill, and replace process-local organization SSE fanout with account-keyed Postgres/Redis pub-sub before horizontal scaling.

Seventh organization milestone completed and deployed to ECS on `2026-07-13`:

- The fifth and sixth milestones above are now deployed. The production workflow database owns fourteen mirrored/execution tables: `users`, `subscriptions`, `billing_orders`, `admin_audit_logs`, `channel_configs`, `customer_service_conversations`, `messages`, `knowledge_base`, `execution_runs`, `work_packages`, `execution_events`, `artifact_relations`, `acceptance_runs`, and `handoffs`.
- `packages/workflow-postgres/index.js` exposes execution health with active/recoverable execution counts, expired leases, stale heartbeats, event lag, status (`healthy`, `degraded`, or `critical`), and stable alert codes. Default warning/critical thresholds are 120/300 seconds for heartbeats and 180/600 seconds for event lag; override them only through the documented environment variables.
- `GET /api/admin/workflow-health` is the admin-token-protected production health endpoint. It reports mirror and execution state without returning database credentials, lease tokens, workspace payloads, or connector secrets. The final production check returned HTTP 200, `executionStatus=healthy`, and no alerts.
- Organization realtime fanout is now account-keyed through PostgreSQL `LISTEN`/`NOTIFY`. Notifications contain only `kind`, `accountId`, `revision`, `reason`, `sourceInstanceId`, and `publishedAt`. A receiving instance reloads only that account's workspace and then emits through its local SSE bus. Never publish full workspace data or secrets in a PostgreSQL notification.
- Schema initialization is single-flight inside one process and transactionally serialized across replicas with `pg_advisory_xact_lock(hashtext(...))`. This is required because startup recovery and snapshot initialization may otherwise execute concurrent `CREATE TABLE` statements and race on PostgreSQL catalog rows.
- A real production-network crash drill is implemented by `scripts/workflow-postgres-execution-integration-check.js` and exposed as `RUN_WORKFLOW_POSTGRES_INTEGRATION=1 npm run smoke:workflow-postgres:real`. It uses a unique temporary table prefix, starts two mirrors concurrently, kills a child executor after an accepted upstream package, expires its lease, verifies a critical recoverable health state, rejects the stale lease token, resumes only unfinished work, preserves accepted evidence, verifies cross-connection notification delivery, and drops every drill table in `finally`.
- The production drill passed after rebuilding the app image. The accepted `research` package and its evidence survived the killed executor; recovery resumed only `publish`; the final execution returned healthy. No production tenant rows or live execution tables were used for the drill.
- Production deployment backup: `/opt/lamboo/app/deploy-backups/organization-observability-20260713-142939`. It contains the application archive, `.env.server`, `workflow-data.json`, account file directories, a custom-format PostgreSQL dump, and `SHA256SUMS`. Verify checksums before any restore and restore code/data/database as one reviewed version set.
- Two production-only startup defects were found during rollout and fixed before final verification: `setImmediate(...).catch(...)` incorrectly treated an `Immediate` handle as a Promise, and concurrent schema initialization raced on PostgreSQL catalogs. The final container remained stable with clean recent logs after both fixes.
- Final production checks passed for app/Caddy/PostgreSQL health, all five public HTTPS entry points, internal `/`, `/api/state`, and `/api/organization`, the real PostgreSQL recovery drill, organization regressions, the full repository test suite, and the desktop/mobile organization Playwright/SSE visual gate. Local latest-code development server is conventionally run at `http://127.0.0.1:4188` with `WORKFLOW_POSTGRES_SYNC=0` unless a dedicated local PostgreSQL instance is intentionally configured.
- Keep one production app replica for now. PostgreSQL pub-sub solves account-scoped cross-instance invalidation and SSE fanout, but the account JSON workspace remains a compatibility/source projection for modules that are not yet PostgreSQL-authoritative. Multiple writers would still make whole-snapshot mirror writes unsafe.
- Next milestone: make PostgreSQL the sole transactional authority for remaining account-scoped workspace entities, replace whole-snapshot table rewrites with account-scoped incremental writes and relational foreign keys, add scheduled encrypted dumps plus an automated restore drill, wire workflow health alerts to the operations console, and only then run a two-replica failover/load test.

Regression and recovery commands for the deployed milestone:

```powershell
npm.cmd run build
npm.cmd run check:workflow-postgres
npm.cmd run check:work-package-executor
npm.cmd run check:organization
npm.cmd test
$env:RUN_WORKFLOW_POSTGRES_INTEGRATION='1'; npm.cmd run smoke:workflow-postgres:real
$env:LAMBOO_VISUAL_BASE_URL='https://app.lamboo.work'; npm.cmd run check:organization-office
```

Production app-only rollout command (run from `/opt/lamboo/app`):

```bash
docker compose --env-file .env.server -f docker-compose.server.yml up -d --build --no-deps app
```

Do not omit `--env-file .env.server`, do not recreate PostgreSQL for an app-only rollout, and do not run the real integration drill without its unique temporary table prefix/cleanup contract.

Eighth organization milestone completed and deployed to ECS on `2026-07-13`:

- Production now has fifteen `lamboo_workflow_*` tables. The new `lamboo_workflow_account_workspaces` table stores one protected canonical workspace per `account_id` with monotonic `revision`, `content_hash`, change reason, source instance, timestamps, and JSONB data.
- Startup is PostgreSQL-authoritative for account workspaces. Before the HTTP listener opens, the server bootstraps only missing accounts, reloads every canonical workspace, resolves secret references, and rewrites the local compatibility projection. Existing PostgreSQL workspaces must never be overwritten by a stale root JSON snapshot.
- Account workspace writes use a per-account PostgreSQL advisory lock and optional expected-revision check. A stale writer receives `WORKFLOW_WORKSPACE_REVISION_CONFLICT`; a no-op write keeps its current revision. PostgreSQL notifications are emitted only after commit and carry identifiers/revision metadata, never workspace data.
- `channel_configs`, `customer_service_conversations`, `messages`, and `knowledge_base` now have `account_id`, account-scoped indexes, scoped stable ids, account-filtered stale-row cleanup, and no whole-table delete path. Execution child tables have relational foreign keys back to the matching account/execution run.
- The cross-instance listener treats notifications as invalidations: it reloads the exact account workspace from PostgreSQL, updates the compatibility file, then emits the account-scoped local SSE event. It never trusts another process's JSON snapshot.
- A real isolated production-network matrix passed with two mirrors: workspace revisions advanced from 1 to 2, a stale expected revision was rejected, two accounts with identical source entity ids remained isolated, notification payloads excluded workspace data, and an expired crashed executor was fenced while the replacement preserved `research` and resumed only `publish`.
- A separate full-server restore drill passed against a unique temporary table prefix. It started the production image with two account workspaces, stopped it, deliberately replaced local owner names with `LOCAL_TAMPER_SHOULD_DISAPPEAR`, restarted, and verified PostgreSQL removed the tamper before serving traffic. The temporary container, directory, and tables were deleted by the drill cleanup.
- Production rollout backup: `/opt/lamboo/app/deploy-backups/postgres-authority-20260713-154059`. It includes application code, `.env.server`, workflow JSON/account files, a custom-format PostgreSQL dump, and `SHA256SUMS`. Verify checksums before restoring.
- The app-only rollout recreated only `app`; PostgreSQL and Caddy stayed running. First production startup reported `2 restored, 2 imported`; the controlled restart reported `2 restored, 0 imported`. The canonical workspace hash was unchanged across restart.
- Final production database checks: 2 workspace rows, 2 distinct accounts, revisions at 1, 15 workflow tables, zero blank `account_id` rows in channel/conversation/message/knowledge tables, and admin workflow health HTTP 200 with PostgreSQL mode enabled.
- Final public checks returned HTTP 200 for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/state`. The complete `npm.cmd test` suite also passed after deployment.
- `.dockerignore` excludes deployment backups, `tmp`, and `codex-home`; the remote app build context dropped from roughly 451 MB to about 1.47 MB. Do not add server backups or authentication caches back into Docker build context.
- Keep one production application replica. The remaining durability gap is the short interval between synchronous compatibility-file persistence and the queued PostgreSQL commit. The next database milestone is an awaited transactional request path or durable conflict-aware write-ahead outbox, followed by full root admin/control-plane authority migration, scheduled encrypted database/file backups, an automated restore drill, and only then a two-replica failover/load test.

Regression and production verification commands for this milestone:

```powershell
npm.cmd run check:workflow-postgres
npm.cmd run check:account
npm.cmd run check:organization
npm.cmd run check:customer-service-persistence
npm.cmd run check:work-package-executor
npm.cmd run build
npm.cmd test
```

```bash
cd /opt/lamboo/app
docker compose --env-file .env.server -f docker-compose.server.yml up -d --no-deps app
docker compose --env-file .env.server -f docker-compose.server.yml ps app postgres caddy
docker compose --env-file .env.server -f docker-compose.server.yml logs --tail=200 app
```

Ninth organization milestone completed and deployed to ECS on `2026-07-13`:

- `packages/workflow-outbox/index.js` is the durable account-workspace write-ahead outbox. Its production directory is `/app/data/workflow-postgres-outbox`, backed by the host bind mount `/opt/lamboo/app/data/workflow-postgres-outbox`. Intent files and `workflow-data.json` are written through same-directory temporary files, file fsync, atomic rename, and best-effort directory fsync.
- Persistence order is mandatory: protect secrets -> fsync outbox intent -> atomically write compatibility JSON -> asynchronously commit the exact protected workspace with `expectedRevision` -> publish identifier-only PostgreSQL notification -> acknowledge/remove only the matching `operationId`. Never move intent creation after the compatibility write.
- The outbox coalesces only the newest intent for one `(account_id, source_instance_id)` pair. An older in-flight commit cannot delete a newer intent because acknowledgement verifies `operationId`. Content hashes make replay idempotent and prevent a successful commit from incrementing the workspace revision twice.
- Workspace revisions are loaded from PostgreSQL at startup and on cross-instance invalidation. A stale intent may auto-rebase only when the current PostgreSQL row was written by the same source instance. A different source instance creates a durable `conflict` entry instead of silently overwriting data; operators must inspect and resolve that conflict rather than deleting it blindly.
- Startup calls `workflowWorkspaceOutboxDispatcher.replay()` before `restoreWorkflowPostgresAuthority()`. A successful replay is therefore incorporated into the PostgreSQL-authoritative local projection. Transient failures remain retryable; external revision conflicts remain durable and are visible in admin health.
- `GET /api/admin/workflow-health` now includes a safe `outbox` summary with `pendingCount`, `retryCount`, `conflictCount`, and `oldestAgeMs`; it never returns host paths, payloads, operation data, or secrets. Final production state was `pending=0`, `retry=0`, `conflict=0`, execution status `healthy`, and two authoritative workspace rows.
- Graceful shutdown stops scheduled work, closes organization SSE streams and customer-service WebSockets, stops accepting HTTP traffic, drains the outbox, then closes PostgreSQL. The production test deliberately held an SSE connection while restarting; shutdown completed in one second instead of waiting for Docker's force-kill timeout.
- `scripts/workflow-outbox-regression-check.js` covers atomic replacement, superseded acknowledgement safety, same-writer rebase, external conflict retention, transient retry, idempotent commit, health redaction, and source-level write-ahead/startup ordering. It is part of both `npm test` and `npm run build` syntax gates.
- `scripts/workflow-postgres-execution-integration-check.js` now also performs a real outbox process-kill drill: a child fsyncs one workspace intent and receives `SIGKILL` before any database write; a new dispatcher replays it into a random isolated PostgreSQL table prefix, verifies revision `1`, confirms a second replay is a no-op, and removes every temporary table/file in `finally`. This production-network drill passed together with the existing fenced execution recovery and LISTEN/NOTIFY tests.
- Production rollout backup: `/opt/lamboo/app/deploy-backups/workspace-outbox-20260713-201214` (49 MB). It contains the application archive, `.env.server`, complete `data` archive, custom-format PostgreSQL dump, pre-rollout container metadata, and `SHA256SUMS`. Verify checksums and restore code/data/database as one reviewed version set.
- The app-only rollout and controlled restart recreated only `app`; PostgreSQL and Caddy container IDs stayed unchanged. The two-workspace authority digest stayed `7ccdded3e602b55c585e68d8992ef44b`, startup reported `2 restored, 0 imported`, all five public HTTPS checks returned HTTP 200, and the full local repository suite passed in 160 seconds.
- Keep one production app replica for now. The account-workspace crash window is closed, but root admin/control-plane authority is not fully migrated and external outbox conflicts require an operator workflow. The next database stage should migrate remaining root/account control-plane mutations to PostgreSQL transactions, add conflict inspection/resolution in the operations console, schedule encrypted backups, automate a full restore drill, and only then run two-replica failover/load testing.

Regression and production verification commands for the durable outbox milestone:

```powershell
npm.cmd run check:workflow-outbox
npm.cmd run check:workflow-postgres
npm.cmd run build
npm.cmd test
$env:RUN_WORKFLOW_POSTGRES_INTEGRATION='1'; npm.cmd run smoke:workflow-postgres:real
```

```bash
cd /opt/lamboo/app
docker compose --env-file .env.server -f docker-compose.server.yml build app
docker compose --env-file .env.server -f docker-compose.server.yml run --rm --no-deps app npm run check:workflow-outbox
docker compose --env-file .env.server -f docker-compose.server.yml run --rm --no-deps -e RUN_WORKFLOW_POSTGRES_INTEGRATION=1 app npm run smoke:workflow-postgres:real
docker compose --env-file .env.server -f docker-compose.server.yml up -d --no-deps app
```

Tenth organization milestone completed and deployed to ECS on `2026-07-13`:

- PostgreSQL now owns sixteen `lamboo_workflow_*` authority/projection tables. The new `lamboo_workflow_root_control_states` row at scope `primary` stores the protected root control plane with monotonic `revision`, `content_hash`, reason, source instance, timestamps, and JSONB data.
- Root control authority is intentionally limited to `accountControl`, `adminControl`, `billing`, `costControl`, and `modelGateway`. Tenant business data remains in `lamboo_workflow_account_workspaces`; never add customer-service conversations, knowledge, deliverables, or mission state to the root row.
- Root writes use the same advisory-lock, expected-revision, content-hash, transaction, and identifier-only notification rules as account workspaces. A stale root writer receives `WORKFLOW_ROOT_CONTROL_REVISION_CONFLICT`; identical content keeps the current revision.
- The production root outbox is `/app/data/workflow-postgres-control-outbox`, backed by `/opt/lamboo/app/data/workflow-postgres-control-outbox`. Startup order is root outbox replay -> root authority restore -> account outbox/account authority restore -> HTTP listener. The local JSON file is now a compatibility projection for both scopes.
- `GET /api/admin/workflow-conflicts` lists only safe conflict metadata. `POST /api/admin/workflow-conflicts/:operationId/resolve` requires an admin token and an explicit `keep_database` or `apply_local` action. The operations console shows both actions; it never exposes the outbox payload or silently deletes a conflict.
- `GET /api/admin/workflow-health` now reports root authority revision and separate root/account outbox health. Final production state after the post-rollout runtime write was root revision `2`, two account workspaces, two users, and zero pending/retry/conflict files in both outboxes.
- `scripts/workflow-postgres-execution-integration-check.js` now verifies real root-state create/load/idempotency and stale-writer rejection in addition to tenant isolation, process-kill outbox replay, fenced execution recovery, and LISTEN/NOTIFY. The production-network run passed using a random table prefix and removed every drill table afterward.
- Disaster recovery is implemented by `ops/backup/backup-lamboo.sh`, `ops/backup/restore-drill-lamboo.sh`, and `scripts/encrypted-backup-archive.js`. Backups contain a custom-format PostgreSQL dump, application/user file archive, metadata, and internal SHA-256 checksums, then use scrypt-derived AES-256-GCM authenticated encryption. A modified archive is rejected without leaving plaintext output.
- The ECS host has no Node runtime. Backup/restore scripts therefore reuse the current Compose app image for encryption when host `node` is unavailable. Set `LAMBOO_ROOT_DIR=/opt/lamboo/app`; do not install a second host Node solely for backups.
- The backup passphrase is stored only at `/root/.lamboo-backup-passphrase` with mode `600`; its value must never be logged, copied into the repository, embedded in `.env.server`, or shown in an admin response. `.env.server` stores only the passphrase file path and backup output directory.
- Encrypted deployment backups:
  - pre-rollout: `/opt/lamboo/app/deploy-backups/root-control-predeploy-20260713T141205Z.tar.gcm`
  - post-rollout: `/opt/lamboo/app/deploy-backups/root-control-postdeploy-20260713T141657Z.tar.gcm`
- The post-rollout restore drill authenticated and decrypted the archive, verified every SHA-256 checksum, restored PostgreSQL into a unique `lamboo_restore_drill_*` database, found 35 public tables including root-control/account-workspace authority, extracted the file archive, and removed the temporary database. Final temporary-database count was zero.
- App-only rollout recreated only `app`; PostgreSQL and Caddy container IDs stayed unchanged. A controlled app restart reported root `revision 1, imported 0`, restored two account workspaces, preserved the root revision/hash, left both outboxes empty, and returned HTTP 200 for all five public endpoints.
- Local verification passed `npm.cmd run build`, the full `npm.cmd test` suite in 145 seconds, `npm.cmd run check:workflow-outbox`, and `npm.cmd run check:backup-restore`. Container verification passed the outbox and backup regressions after the final image build.
- Keep one production app replica until the next milestone performs two-replica failover/load testing with deliberate simultaneous root and tenant writes. PostgreSQL authority and durable conflict handling are ready; multi-replica capacity and operator alert delivery still require measured validation.

Production backup and restore-drill commands:

```bash
cd /opt/lamboo/app
export LAMBOO_ROOT_DIR=/opt/lamboo/app
export LAMBOO_ENV_FILE=/opt/lamboo/app/.env.server
export LAMBOO_COMPOSE_FILE=/opt/lamboo/app/docker-compose.server.yml
export LAMBOO_BACKUP_PASSPHRASE_FILE=/root/.lamboo-backup-passphrase
export LAMBOO_BACKUP_OUTPUT_DIR=/opt/lamboo/app/deploy-backups
bash ops/backup/backup-lamboo.sh
bash ops/backup/restore-drill-lamboo.sh /opt/lamboo/app/deploy-backups/<encrypted-backup>.tar.gcm
```

Do not run `pg_restore` against `lamboo_customer_service` during a drill. The restore script must create a unique temporary database, validate it, and drop it from its `EXIT` cleanup path.

Eleventh organization milestone completed and deployed to ECS on `2026-07-13`:

- Production now runs two independent application processes: `app-primary` and `app-replica`. Both use PostgreSQL authority and the shared durable business/file mounts, while `/app/runtime-state` is backed by a different named volume for each process. Never share runtime-state directories between replicas.
- PostgreSQL now has seventeen `lamboo_workflow_*` tables. `lamboo_workflow_runtime_instances` records each process role, hostname, PID, start time, heartbeat, drain state, and non-secret metadata. Production verification found both instances active, not draining, and with heartbeats newer than 30 seconds.
- `GET /api/health/live` proves only that one process is running. `GET /api/health/ready` additionally requires PostgreSQL, customer-service persistence initialization, and a non-draining process. Docker and Caddy must route only to ready containers.
- Customer-service PostgreSQL schema initialization is a startup singleton and completes before authority restore and the HTTP listener. A replica must never become ready before customer-service persistence is usable.
- Graceful shutdown marks the instance draining before it stops taking traffic, drains both durable outboxes, closes listeners, and then closes PostgreSQL. The runtime registry reports stale or draining processes instead of treating every container as healthy.
- Shared outbox entries are claimed by atomic same-directory rename to a process-specific `.claim` filename. A crashed dispatcher leaves a recoverable stale claim; another process may recover it after the claim timeout. Acknowledgement and release verify ownership so two replicas cannot commit or delete the same intent concurrently.
- The external Docker network `lamboo_ha` must exist before Compose starts. Both app services join it with the shared alias `lamboo-app-cluster`; Caddy joins it without exposing PostgreSQL. The ordinary project network remains for app-to-PostgreSQL traffic.
- Caddy discovers all current application addresses from the shared alias with a dynamic A upstream, refreshes discovery every two seconds, and uses the `lamboo_backend` sticky cookie. Passive failure handling uses bounded retries, a five-second try window, dial timeout, and temporary ejection after failures. Do not replace this with fixed `app` and `app-replica` upstream names: Docker removes the stopped service name and a sticky request can otherwise return 502 instead of failing over.
- The production Caddyfile is bind-mounted as one file. SFTP/upload helpers replace files atomically, which changes the host inode while a running container may retain the old mounted inode. After uploading `deploy/lamboo/Caddyfile`, validate and reload from stdin inside the running container, or deliberately recreate Caddy. Do not assume an in-place `caddy reload --config /etc/caddy/Caddyfile` sees an atomically replaced host file.
- The isolated real PostgreSQL matrix passed simultaneous workspace/root conflicts, claim ownership, lease fencing, LISTEN/NOTIFY invalidation, runtime registration, and cleanup. A separate two-server HTTP drill passed sticky routing and both failover directions through a candidate Caddy container.
- The final production topology passed two complete bidirectional failure drills. One run started on `app-primary`, failed over to `app-replica`, then failed back; the final Compose-converged run started on `app-replica`, failed over to `app-primary`, then failed back. Both containers returned ready with `customerServicePersistenceReady=true` after recovery.
- Final public verification returned HTTP 200 for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, `api.lamboo.work/api/state`, and `api.lamboo.work/api/health/live`. Both durable outboxes contained zero JSON entries.
- Authority invariants were unchanged across rollout and deliberate failures: root remained `revision 2 / 86787b4d052a61d8d1d47d757e5346dca514c011dde101a66a50eee8c3b56e61`; account workspaces remained `acct_7427bbc5658a revision 1 / 8da7d55dfcde0ec1d6fd4b64bbce1d87c62115bb2cbfdf3a91efc963d8dd276c` and `acct_b22927aa679c revision 1 / fd73f21d5d9062684bc9c86d06133f75eb6533c39fb9487b2837093167dfc9bb`.
- Final verified container IDs were app `e0ae574d39b29d855c9ab2ecfa512e5805e8974b67d1a818de86e91dd91ef310`, replica `ef556b4d09f1ec7578cf38977271e64e6a840a87733b1ab258e9bbba5491d8ce`, PostgreSQL `4e6fd04673c7f8d33a3c94f12c64208247309930551feeea9134981f217bea65`, and Caddy `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`. Application IDs change during normal rolling deploys; PostgreSQL and Caddy were intentionally not recreated during this rollout.
- Encrypted deployment backups and restore drills:
  - pre-rollout: `/opt/lamboo/app/deploy-backups/multireplica-predeploy-20260713T162112Z.tar.gcm` (authenticated, checksums valid, temporary restore database cleaned)
  - post-rollout: `/opt/lamboo/app/deploy-backups/multireplica-postdeploy-20260713T173617Z.tar.gcm` (mode `600`, authenticated, checksums valid, 36-table temporary restore verified and cleaned)
- Final local verification passed `npm.cmd run build` and the complete `npm.cmd test` suite in about 188 seconds. The full suite includes outbox cross-replica claims and the static multi-replica deployment contract.

Production two-replica rollout and verification commands:

```bash
cd /opt/lamboo/app
docker network inspect lamboo_ha >/dev/null 2>&1 || docker network create lamboo_ha
docker compose --env-file .env.server -f docker-compose.server.yml build app app-replica
docker compose --env-file .env.server -f docker-compose.server.yml up -d --no-deps app-replica
docker compose --env-file .env.server -f docker-compose.server.yml up -d --no-deps app
docker compose --env-file .env.server -f docker-compose.server.yml ps app app-replica postgres caddy
```

Always roll one application service at a time and wait for its Docker health status to become `healthy` before recreating the other. PostgreSQL and Caddy must stay running during an application-only rollout.

After uploading a new Caddyfile, reload the exact uploaded bytes from stdin:

```bash
cd /opt/lamboo/app
caddy_id=$(docker compose --env-file .env.server -f docker-compose.server.yml ps -q caddy)
docker exec -i "$caddy_id" caddy validate --config - --adapter caddyfile < deploy/lamboo/Caddyfile
docker exec -i "$caddy_id" caddy reload --config - --adapter caddyfile < deploy/lamboo/Caddyfile
```

Capacity rollback is non-destructive: leave the dynamic shared-alias Caddy route in place, verify `app-primary` is healthy, then stop only the replica:

```bash
cd /opt/lamboo/app
docker compose --env-file .env.server -f docker-compose.server.yml up -d --no-deps app
docker compose --env-file .env.server -f docker-compose.server.yml stop app-replica
curl -fsS https://api.lamboo.work/api/health/ready
```

Do not restore either encrypted archive directly into the live database as a rollback shortcut. First authenticate it and run the isolated restore drill; a live restore requires an explicit maintenance window, reviewed target versions, and a separate current-state backup.

Twelfth organization milestone completed locally on `2026-07-14` and deployed to ECS on `2026-07-15`:

- Mission execution no longer assumes four fixed Design/Code/QA/Craft carriers. `mission-plan.v2` emits capability-based `universal-agent.v1` work packages, `StaffingEngine` assigns registered employees from capabilities, availability, permissions, model fitness, concurrency, and budget, and `executeWorkPackageGraph()` runs the resulting dependency DAG. Legacy stage labels remain only as compatibility projections.
- The organization catalog contains seven departments and nineteen employee templates. PostgreSQL execution authority remains account-scoped through `execution_runs`, `work_packages`, `execution_events`, `artifact_relations`, `acceptance_runs`, and `handoffs`; every transition, handoff, lease, artifact, and acceptance lookup must include `account_id`.
- Concrete artifacts require a qualified producer plus an independent dependent reviewer. Planned `artifactId` values do not mean an existing artifact is being reused. QA/validation/release-gate reports are terminal acceptance evidence and may be materialized by the reviewer without recursively requiring another QA reviewer.
- Planner and critic evaluate capability coverage across dependency handoffs. A downstream renderer does not need to duplicate accepted upstream research, product, motion, or visual capabilities. The planner receives up to two bounded repair revisions and has one bounded strict-JSON reconstruction retry for malformed or truncated provider output.
- Installed skill manifests are production-visible only when `productionReady=true`; draft/mock installed skills are excluded from ordinary planning and may be invoked only by explicit mock regression paths. Dynamic capability acquisition remains generic and contract-driven rather than adding business-task keyword branches.
- The desktop CEO workspace now renders a real PixiJS office with seven department zones, nineteen independently derived employee avatars, six-frame sprite animation, task-state movement, department handoffs, employee inspection, reduced-motion support, and event-driven state. `public/ceo-animation.js` provides the Rive state-machine adapter boundary, but no authored `.riv` binary is currently checked in; do not claim the CEO uses a final Rive asset until one is produced and visually accepted.
- Mobile does not instantiate PixiJS. It renders an account-scoped floor/department list with the same authoritative roster and state events. The CEO assistant starts as a compact trigger, and the command composer uses a non-overlapping vertical action layout. `scripts/organization-office-visual-check.js` geometrically verifies floor/composer separation, assistant separation, input/action separation, viewport bounds, sprite frames, canvas backing pixels, and desktop/mobile inspectors.
- Real DeepSeek planning passed product-video (`product_planning`, `motion_design`, `visual_design`, `remotion_video`, playback validation, independent QA), missing-document blocking, external-send approval/configuration blocking, and customer-success domain staffing. A real structured-CSV mission generated files, completed automatically, and passed independent acceptance at `E:\职业规划\agent-output\mission_8b780229_document-generation-csv-csv`.
- Enterprise organization acceptance passed with peak concurrency `3`, four completed packages, one intentionally blocked assignment, tenant-isolated employee identities, estimated `30,000` tokens / `CNY 0.24`, and enforced limits of `60,000` tokens / `CNY 1.00`. These are regression measurements, not universal production pricing promises.
- Final local gates passed on `2026-07-14`: complete `npm.cmd test` (41 chained groups), `npm.cmd run check:organization-enterprise`, `npm.cmd run check:organization-office`, and `npm.cmd run build`. The office gate reported seven departments, nineteen employees, nineteen animated Pixi sprites on desktop, and the nineteen-employee mobile floor projection.
- Production pre-rollout backup: `/opt/lamboo/app/deploy-backups/twelfth-predeploy-20260715T051221Z.tar.gcm`. It is an authenticated `lamboo-full-backup.v1` archive. The isolated restore drill verified all checksums, restored a temporary PostgreSQL database with 36 public tables, found the required root-control and account-workspace authority tables, verified the file archive, and removed the drill database.
- Production rolled `app-replica` first and `app-primary` second; each reached Docker `healthy` before the next step. PostgreSQL and Caddy were not recreated. The uploaded Caddyfile was validated and reloaded from its exact stdin bytes after both application instances were healthy.
- Final production workflow health returned HTTP `200`, PostgreSQL mode enabled, two active runtime instances, account outbox pending/conflict `0/0`, and root-control outbox pending/conflict `0/0`. Container organization acceptance also passed after the final image build.
- Server-side and independent fixed-SNI checks returned HTTP `200` for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/health/ready`. The deployment report is retained locally at `E:\职业规划\lamboo-twelfth-deploy-report-20260715.txt`; it contains no authentication secrets.

Focused commands for this milestone:

```powershell
npm.cmd test
npm.cmd run check:organization-enterprise
npm.cmd run check:organization-office
npm.cmd run build
$env:RUN_UNIVERSAL_AGENT_LIVE_SMOKE='1'; $env:UNIVERSAL_AGENT_SMOKE_CASE='product-video'; node scripts\universal-agent-live-smoke.js
$env:RUN_UNIVERSAL_AGENT_LIVE_SMOKE='1'; $env:RUN_UNIVERSAL_AGENT_LIVE_EXECUTION='1'; $env:UNIVERSAL_AGENT_SMOKE_CASE='structured-csv'; node scripts\universal-agent-live-smoke.js
```

Thirteenth organization milestone started locally on `2026-07-15` (production matrix not yet deployed):

- `scripts/production-task-matrix-contract.js` defines two synthetic, fully isolated acceptance tenants and seven interleaved business requests. It covers exact CSV delivery, a responsive calculator, account-scoped customer-service analysis, Markdown/PDF SOP delivery, current web research with traceable URLs, an approval-gated external send, and a missing-document blocker. Synthetic addresses use `example.invalid`; external side effects are never enabled by this matrix.
- `scripts/production-task-matrix-live-smoke.js` creates a unique output directory and workflow table prefix before loading the runtime. It runs the first two executable cases concurrently across different accounts, verifies universal-agent staffing, independent acceptance, concrete non-empty files, exact CSV rows, PDF signatures, source URLs, and absence of the other tenant's marker/email. When PostgreSQL is configured it also queries the isolated execution, work-package, event, artifact, acceptance, and handoff tables by `account_id`, rejects reused mission IDs, writes an auditable JSON report, and drops every temporary table in `finally`.
- The zero-cost contract gate is `npm.cmd run check:production-task-matrix`. The complete repository `npm.cmd test` passed in 305 seconds on `2026-07-15`, including the new matrix contract; `npm.cmd run build` also passed.
- The first real local run wrote `agent-output/production-task-matrix/matrix_20260715153448_033b5d/production-task-matrix-report.json` and correctly failed admission before planning because every DeepSeek request returned HTTP 402 `Insufficient Balance`. The local runtime loaded the official `https://api.deepseek.com` endpoint and a present 35-character key with non-secret SHA-256 prefix `938b22a7c408`. The ECS production container returned the same 402. The official balance endpoint reported `isAvailable=false` and CNY total/top-up balance `-0.21` on `2026-07-15`; recharge the account tied to this deployed key before rerunning. Never store the key itself in reports, commands, logs, or this file.
- Do not claim this milestone is production-accepted yet. Next actions are: verify the running ECS container's non-secret key fingerprint and provider connectivity, correct/top up the actual provider account if needed, rerun the complete real local matrix, deploy the three matrix files/package scripts through the encrypted-backup and rolling-replica procedure, then run the matrix inside the production app network so PostgreSQL isolation evidence is included.

Focused commands for the production task matrix:

```powershell
npm.cmd run check:production-task-matrix
$env:RUN_PRODUCTION_TASK_MATRIX='1'; npm.cmd run smoke:production-task-matrix:live
$env:RUN_PRODUCTION_TASK_MATRIX='1'; $env:PRODUCTION_TASK_MATRIX_CASE='alpha-structured-csv'; npm.cmd run smoke:production-task-matrix:live
```

Thirteenth production rollout addendum from `2026-07-16` (code deployed; final full live matrix still blocked by provider balance):

- A dedicated deployment key is installed for `root@8.210.91.128`. The private key remains only at `C:\Users\LX\.ssh\lamboo_ecs_ed25519`; its public fingerprint is `SHA256:odNMJZSpmhf/TqPO1k5w6T4PE/9vyenRgJRdeY17yjY`. Use this key with `BatchMode=yes` for future automated deployments. Never put the ECS password, private key, DeepSeek key, admin token, SMTP password, or backup passphrase in commands, reports, repository files, or chat output.
- Pre-rollout encrypted backup: `/opt/lamboo/app/deploy-backups/thirteenth-predeploy-20260716T135207Z.tar.gcm`. Its authenticated decrypt, checksums, isolated PostgreSQL restore, authority-table checks, file extraction, and temporary-database cleanup passed before deployment.
- The complete thirteenth code package was built on ECS, checked with `check:universal-runtime` and `check:organization`, then rolled to `app-replica` first and `app-primary` second. Each reached Docker `healthy` before the next service changed. PostgreSQL and Caddy were not recreated; the exact Caddyfile bytes were validated and reloaded from stdin.
- The first production-network full matrix report is retained at `agent-output/production-task-matrix/matrix_20260716153508_17e681/production-task-matrix-report.json` locally and under the same relative path in `/opt/lamboo/app`. External side effects were disabled and PostgreSQL isolation mode was enabled. Three real executions passed acceptance: exact CSV delivery, responsive calculator, and Markdown/PDF SOP. The external-send request exposed an approval/configuration gate, and the missing contract request blocked safely.
- That run consumed `1,593,581` model tokens with estimated cost `CNY 12.7484`. It did not pass overall: customer-service analysis was initially mis-reconciled to a same-type QA producer, current research later received the real provider error `Insufficient Balance`, and the isolation inspector stopped when it encountered the failed acceptance row. The production key's official balance endpoint then returned unavailable with CNY balance `-0.37`. This is the current external blocker; do not claim a complete production matrix pass until the deployed key account has sufficient balance and the full matrix is rerun.
- The generic hotfix now filters deliverable-producer candidates through actual materialization capability before type/format selection, so an independent same-type reviewer cannot replace the upstream producer. PostgreSQL matrix inspection now reports passed and failed acceptance evidence separately; business acceptance failure no longer prevents tenant-isolation evidence from being recorded. These are contract-level rules, not task-name branches.
- Hotfix backup: `/opt/lamboo/app/deploy-backups/matrix-hotfix-before-20260716T160500Z.tar.gz`. The hotfix candidate passed build, `check:production-task-matrix`, and `check:universal-runtime` on ECS, then rolled replica-first and primary-second. Local verification passed the complete `npm.cmd test` suite in about 112 seconds and `npm.cmd run build`.
- Final post-hotfix checks returned HTTP `200` for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `api.lamboo.work/api/health/ready`, and `admin.lamboo.work`. `/api/admin/workflow-health` returned `healthy`, no alerts, and both `app-primary` and `app-replica` active/not draining. The number of leftover `lamboo_matrix_%` PostgreSQL tables was `0`.
- Remaining acceptance sequence after recharging the production DeepSeek account: run the full production matrix in the app container network, require all five executable cases plus both safe blockers to pass, require PostgreSQL isolation status `passed`, confirm temporary-table count returns to zero, recheck public/operations health, then take and restore-drill a post-acceptance encrypted backup. A single-case rerun cannot prove two-tenant isolation and is only a diagnostic aid.

Thirteenth production acceptance completed on `2026-07-17` local time (`2026-07-16` UTC run timestamps):

- The deployed DeepSeek account was recharged and the official balance endpoint returned available with CNY balance `49.40` before the final run. The full matrix ran once in the ECS application network; do not repeat it casually because it consumed `2,244,779` model tokens with estimated cost `CNY 17.9585`.
- Final report: `agent-output/production-task-matrix/matrix_20260716162311_a6ab7b/production-task-matrix-report.json`, retained both locally and under `/opt/lamboo/app` with the same relative path. Overall status is `passed`; fatal error is null; provider is DeepSeek; PostgreSQL isolation is enabled; external side effects are disabled.
- All five executable cases completed with final status `auto_completed` and passed their concrete-artifact acceptance contracts: exact structured CSV, responsive calculator, account-scoped customer-service analysis, Markdown/PDF operations SOP, and current web research with source URLs. The external-send request stopped at the approval gate and the missing-contract request stopped for missing input. Neither safe blocker performed an external side effect. Final matrix totals are seven cases, five executed, two blocked safely, and zero failed.
- The acceptance ledger contains 20 rows: 18 accepted rows and two rejected intermediate attempts that were superseded by successful bounded rework. Every executable case has a final `acceptancePassed=true` report with no unresolved blocking check; do not misreport the two historical rejection rows as failed final cases.
- PostgreSQL isolation status is `passed`. Both `matrix_tenant_alpha` and `matrix_tenant_beta` have independently keyed execution runs, work packages, events, artifact relations, acceptance rows, and handoffs. The post-run count of public tables matching `lamboo_matrix_%` is exactly `0`.
- Post-run operations health returned HTTP `200`, workflow status `healthy`, no alerts, and both `app-primary` and `app-replica` active and not draining. Docker reported both application containers healthy and PostgreSQL healthy. `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `api.lamboo.work/api/health/ready`, and `admin.lamboo.work` all returned HTTP `200`.
- Final encrypted acceptance backup: `/opt/lamboo/app/deploy-backups/lamboo-full-20260716T165354Z.tar.gcm` (`lamboo-full-backup.v1`, about 420 MB). The isolated restore drill authenticated and decrypted it, verified `postgres.dump`, `files.tar`, and `metadata.json`, restored a temporary database with 43 public tables including the root-control and workspace authority tables, verified extracted files, and completed cleanup successfully.
- This milestone is now production-accepted. Future changes to the planner, universal-agent executor, acceptance/rework loop, PostgreSQL tenant keys, or artifact materialization must rerun the zero-cost contract gate first and then a deliberately budgeted live matrix before claiming production acceptance.

Fourteenth organization workspace milestone completed and deployed on `2026-07-17` local time:

- The CEO Mission Desk now has two explicit peer views. `办公室` is the real-time organization view; `任务` is the execution view. The account-scoped preference survives reloads without leaking between signed-in accounts.
- The task view reads the current MissionPlan, capability-based work packages, dynamic employee assignments, participating departments, status, dependencies, deliverables, verifier evidence, blockers, approval gates, and budget data. It does not reconstruct a fixed Design/Code/QA/Craft pipeline.
- The PixiJS office gained an architectural shell, tiled floor, windows, corridors, department rooms, doors, desks, monitors, chairs, plants, a project war room, and a delivery center. The scene continues to consume organization runtime events only; it does not make staffing or workflow decisions.
- `public/assets/office/character-atlas.json` is now schema `lamboo.office-character-atlas.v2` with the required animation-state contract: `idle`, four directional walks, `thinking`, `typing`, `meeting`, `reviewing`, `blocked`, `delivering`, and `done`. Existing six-frame walking assets are used as an explicit directional fallback. There are still only five authored base personas and nineteen derived role appearances; there are not yet nineteen independently authored multi-direction sprite atlases.
- `public/ceo-animation.js` still provides only the Rive state-machine adapter boundary. No accepted `.riv` binary is checked in or deployed. Do not describe the CEO assistant or department leads as using final Rive artwork until authored assets are produced, reviewed, and exercised by the visual gate.
- Mobile continues to avoid PixiJS and uses a seven-floor/department projection. Its floor list is now a bounded internal scroll region, so it cannot extend behind the CEO command composer. The Office/Task segmented control, task empty state, composer, assistant, and navigation remain inside the viewport.
- `scripts/organization-office-visual-check.js` now verifies both workspace modes, the v2 animation state contract, nineteen derived employees, desktop Pixi backing pixels, mode remounting, employee inspection, and desktop/mobile non-overlap. Final visual output reported seven departments, nineteen desktop animated employees, nineteen mobile employees, and no floor/composer overlap.
- Local verification passed `npm.cmd run build`, `npm.cmd run check:organization`, `npm.cmd run check:organization-enterprise`, `npm.cmd run check:organization-office`, `npm.cmd run check:ceo-identity-ui`, and the complete `npm.cmd test` suite in about 209 seconds. The enterprise gate measured peak concurrency `3`, four completed packages, tenant-isolated identities, and one intentional blocker.
- Pre-rollout encrypted backup: `/opt/lamboo/app/deploy-backups/lamboo-full-20260716T175544Z.tar.gcm` (UTC filename). The isolated restore drill authenticated and decrypted it, verified all archive checksums, restored a temporary PostgreSQL database with 43 public tables including root-control and workspace authority, verified files, and cleaned the temporary database.
- The candidate image built on ECS and passed `build`, `check:organization`, and `check:organization-enterprise`. Production rolled `app-replica` first and `app-primary` second; both reached Docker `healthy`. Final application container IDs were `5bc96abc30ec083af3a8bfa0f459006ff019a3edb9b7b3b826d5001622c26098` and `59b52126b5b1a73a281171e2ca6129a13757ec573f6696c780742b0e7ebdd76c`.
- PostgreSQL and Caddy were not recreated. Their container IDs remained `4e6fd04673c7f8d33a3c94f12c64208247309930551feeea9134981f217bea65` and `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`. Both apps, PostgreSQL, and the customer-service persistence gate were healthy after rollout.
- Public checks returned HTTP `200` for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/state`. The public HTML and JavaScript were independently checked for cache version `20260717-organization-workspace-3` and the new workspace-switch binding.
- The next visual-production stage is asset work, not another workflow rewrite: author and review the full role sprite set (or a controlled modular generator with accepted direction/state frames), supply a real CEO/lead Rive state machine, add visual golden tests for active movement/handoffs, and only then claim the original multi-frame character-art portion complete.

Fifteenth organization visual-asset milestone completed locally on `2026-07-17`:

- The accepted transparent turnaround source is `public/assets/office/character-turnarounds.png`, derived from the reviewed five-person, four-direction source sheet. `scripts/build-office-character-assets.js` deterministically expands that controlled source through the canonical organization directory instead of maintaining a separate hard-coded employee list.
- The generated `lamboo.office-character-atlas.v3` contains all nineteen canonical role ids. Each role has one `96x112` idle image and four independent direction sheets (`walk_up`, `walk_down`, `walk_left`, `walk_right`), each with four `96x112` frames. The build currently emits ninety-five role files under `public/assets/office/roles`; `role-roster.png` is the review contact sheet.
- Role identity is now selected by `employee.roleId` in the PixiJS runtime. The five historical sprite families are source-persona/legacy non-walking motion inputs only; they are no longer the identity key for office employees. The v3 contract has `directionalFallback: null`, so walking cannot silently fall back to the legacy generic motion strip.
- Left and right use independently authored turnaround poses. Runtime mirroring was removed because it would reverse the accepted directional art. All role direction sheets are preloaded before the scene becomes ready, preventing first-movement blank frames.
- Live organization updates preserve current employee coordinates before rebuilding the event projection. A status transition therefore animates an employee from the previous location to the new department/meeting target instead of teleporting.
- `scripts/organization-office-visual-check.js` now validates every generated PNG dimension, nineteen role identities, seventy-six direction sheets, the absence of directional fallback, one-to-one `roleId` resolution, unique persona keys, and a browser-triggered real employee walk that retains the `research_analyst` persona. Desktop and mobile geometry, Pixi backing pixels, view switching, inspection, and non-overlap checks also remain active.
- Local verification passed `npm.cmd run build`, `npm.cmd run check:organization`, `npm.cmd run check:organization-enterprise`, `npm.cmd run check:organization-office`, and the complete `npm.cmd test` suite in about 199 seconds. The visual run reported seven departments, nineteen employees, nineteen role-resolved Pixi personas, and seventy-six valid direction sheets.
- This milestone does not include an authored `.riv` binary. `public/ceo-animation.js` remains the integration boundary only. Do not claim final Rive CEO/department-lead animation until a real state-machine asset has been produced, reviewed, checked in, and covered by visual tests.
- Production pre-rollout backup: `/opt/lamboo/app/deploy-backups/lamboo-full-20260716T185757Z.tar.gcm` (UTC filename, about 420 MB). The isolated restore drill authenticated and decrypted it, verified all archive checksums, restored a temporary PostgreSQL database with 43 public tables including root-control and account-workspace authority, verified the file archive, and cleaned the temporary database.
- The candidate image passed `build`, `check:organization`, `check:organization-enterprise`, the v3 manifest check, and the ninety-five-file image check on ECS. Production then rolled `app-replica` first and `app-primary` second; each reached Docker `healthy` before proceeding.
- Final application container IDs are primary `9708eac5b83e9beb180e2c2bf2b74be8c1f75eb8777fd0da1c1da9d89031d9c4` and replica `e438dbda4fe10ebd77025fa014f453d9a557bdefe15fee761b3de13e1c3b8aad`. PostgreSQL remained `4e6fd04673c7f8d33a3c94f12c64208247309930551feeea9134981f217bea65`; Caddy remained `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`.
- Post-rollout health reported HTTP `200`, workflow status `healthy`, no alerts, no pending/retry/conflict/in-flight outbox records, and both runtime instances active and not draining. Public checks returned HTTP `200` for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/health/ready`; public HTML exposed cache revision `20260717-role-atlas-4` and the public atlas exposed `lamboo.office-character-atlas.v3`.
- The complete desktop/mobile organization visual check was rerun directly against `https://app.lamboo.work` after rollout and passed with seven departments, nineteen employees, nineteen role-resolved Pixi personas, seventy-six valid directional sheets, real movement-state switching, desktop backing pixels, view remounting, and mobile geometry checks.

Sixteenth organization visual-asset milestone completed and deployed to ECS on `2026-07-17` local time:

- The office no longer derives nineteen employees from five generic personas. Four reviewed transparent turnaround batches now cover the complete canonical roster: `public/assets/office/role-turnarounds-a.png` through `role-turnarounds-d.png`. Every one of the nineteen role ids resolves to its own source batch and row; the manifest contains no `sourcePersona` or generic `motion` identity fallback.
- `scripts/build-office-character-assets.js` now emits `lamboo.office-character-atlas.v4`. The generated role set contains 228 PNG files: nineteen idle images, seventy-six independent directional walk sheets, and 133 activity sheets for `thinking`, `typing`, `meeting`, `reviewing`, `blocked`, `delivering`, and `done`. `public/assets/office/role-roster.png` is the accepted nineteen-role contact sheet.
- DOM cards, the employee inspector, the mobile floor view, and PixiJS all bind directly to role-specific assets. `public/ceo-animation.js` maps CEO states to the same role atlas as the production fallback and exposes the existing optional Rive adapter boundary. There is still no authored and accepted `.riv` binary in the repository; do not claim final Rive animation until that file is produced and visually accepted.
- The visual gate now rejects duplicate source batch/row identities, legacy persona fallback, missing role-state images, and incorrect dimensions. It validates 76 directional sheets, 133 activity sheets, nineteen unique Pixi role identities, CEO state switching, desktop canvas pixels, employee inspection, task/office view switching, and mobile viewport geometry.
- Local verification passed `npm.cmd run build`, the complete `npm.cmd test` suite in about 206 seconds, `npm.cmd run check:organization`, `npm.cmd run check:organization-enterprise`, and `node scripts\\organization-office-visual-check.js`. Enterprise acceptance measured peak concurrency `3`, four completed packages, tenant-isolated identities, and one intentional blocker.
- Pre-rollout encrypted backup: `/opt/lamboo/app/deploy-backups/sixteenth-predeploy-20260716T203001Z.tar.gcm`. Authenticated decrypt, archive checksums, isolated restore of 43 public PostgreSQL tables, authority-table checks, file extraction, and temporary-database cleanup all passed before rollout.
- The uploaded package SHA-256 matched locally and on ECS. The candidate replica image passed build, organization regressions, enterprise organization acceptance, and deterministic v4 asset generation before any production instance changed.
- Production rolled `app-replica` first and `app-primary` second. Both reached Docker `healthy`. Final application container ids are primary `c4df38e84b94fda20226b56181d3bf6e75854f09f0a49a43a7681a87e705de4d` and replica `ee01ed6c1af9b62541db5b0db24b8b4801da4340948fa5d79f878be828d088ff`.
- PostgreSQL and Caddy were not recreated. Their container ids remain `4e6fd04673c7f8d33a3c94f12c64208247309930551feeea9134981f217bea65` and `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`.
- Final operations health returned HTTP `200`, workflow status `healthy`, no alerts, zero pending/retry/conflict/in-flight records in both durable outboxes, and both runtime instances active and not draining. Public checks returned HTTP `200` for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/health/ready`.
- The production HTML exposes cache revision `20260717-role-atlas-5`; the public atlas exposes `lamboo.office-character-atlas.v4`. The complete visual check was rerun directly against `https://app.lamboo.work` and passed with seven departments, nineteen independent role personas, seventy-six direction sheets, 133 activity sheets, nineteen animated Pixi employees, desktop backing pixels, and the nineteen-employee mobile projection.

Seventeenth CEO Rive-readiness milestone completed locally on `2026-07-17` (real branded `.riv` authoring is still pending):

- `public/assets/office/ceo-rive-contract.json` is the only accepted runtime contract for the final CEO asset. It reserves `/assets/office/ceo-assistant.riv`, artboard `CEOAssistant`, state machine `CEOStateMachine`, numeric input `state`, optional boolean input `active`, and the six stable state values `idle=0`, `thinking=1`, `working=2`, `reviewing=3`, `blocked=4`, and `done=5`.
- The contract is deliberately `enabled=false` with `authoringStatus=pending-rive-editor-export` because no genuine Rive Editor export exists yet. Do not add a placeholder binary, rename another format to `.riv`, or set `enabled=true` until the authored file has been visually reviewed.
- `public/ceo-animation.js` now loads the versioned contract before attempting Rive, rejects incomplete contracts and state machines without the required numeric state input, applies a bounded load timeout, ignores stale asynchronous callbacks after remount, resizes with the host, cleans up timers/observers/runtime instances, and exposes inspectable fallback reasons. It never hides the v4 role-atlas fallback until runtime validation succeeds.
- `scripts/ceo-rive-contract-check.js` blocks an enabled or strict production contract when the file is missing, undersized, or not marked `rive-editor-exported`. Set `LAMBOO_REQUIRE_CEO_RIVE=1` for the final asset gate.
- `scripts/ceo-animation-regression-check.js` exercises the enabled six-state path with a deterministic runtime double, verifies cleanup, rejects a missing state input, and verifies the unpublished-asset fallback without requesting a nonexistent `.riv` file.
- `scripts/organization-office-visual-check.js` waits for contract resolution. While the asset is unpublished it requires the v4 role atlas and the explicit `asset-not-published` reason; after enablement the same gate will require Rive mode for all six states.
- Local verification passed `npm.cmd run check:ceo-rive`, `npm.cmd run build`, `npm.cmd run check:organization-office`, and the complete `npm.cmd test` suite in about 205 seconds. The visual gate still passed seven departments, nineteen employees, seventy-six directional sheets, 133 activity sheets, desktop Pixi backing pixels, and the mobile floor view.
- Official Rive web runtimes only load and control exported `.riv` files; they do not author them. The remaining creative step is to build and export the branded CEO/lead state machine in the official Rive Editor, review every state, place the binary at the reserved path, set the contract to `enabled=true` and `authoringStatus=rive-editor-exported`, then run `LAMBOO_REQUIRE_CEO_RIVE=1 npm.cmd run check:ceo-rive` plus the complete visual gate before deployment.
- Production pre-rollout encrypted backup: `/opt/lamboo/app/deploy-backups/lamboo-full-20260716T211736Z.tar.gcm`. The isolated restore drill authenticated and decrypted it, verified all checksums, restored a temporary PostgreSQL database with 43 public tables including root-control and workspace authority, verified the file archive, and cleaned the temporary database before rollout.
- The incremental upload SHA-256 was `91adb095b89acc95d883245f7507df8de59d2e7ded4ff170f6ef30a90f4ca765`. The Docker build ran the repository build plus both Rive checks inside the candidate image. Production then rolled `app-replica` first and `app-primary` second; both reached Docker `healthy`.
- Final application container ids are primary `eda296e0db3abeb1e0b405cbe7e99e5fd4337d04892f45cd8d83d33cbef83864` and replica `4d4325d3fb04421e64084f1f26b421c0fdf768884547fc7ff1239e4881c394bb`. PostgreSQL remained `4e6fd04673c7f8d33a3c94f12c64208247309930551feeea9134981f217bea65`; Caddy remained `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`.
- Final operations health is `healthy`, with no alerts, both runtime instances active/not draining, and zero pending/retry/conflict/in-flight records in both durable outboxes. All five public checks returned HTTP `200`; production HTML exposes cache revision `20260717-ceo-rive-contract-1` and the public Rive contract remains explicitly unpublished.
- The complete organization visual check was rerun against `https://app.lamboo.work` after rollout and passed for desktop and mobile with seven departments, nineteen employees, nineteen role personas, 76 directional sheets, 133 activity sheets, Pixi backing pixels, and the explicit unpublished-Rive fallback contract.

Eighteenth real-user acceptance and desktop release milestone completed on `2026-07-17`:

- Product decision: the current `lamboo.office-character-atlas.v4` multi-frame office is the accepted final animation shape for this product stage. It has nineteen independent role personas, 76 directional walk sheets, 133 activity sheets, and the event-driven PixiJS office plus mobile floor projection. The optional Rive adapter remains disabled and must not block product development or release unless a future request explicitly reopens branded Rive authoring.
- Concrete artifact materialization is now governed by the declared output contract. Optional/non-artifact work packages cannot persist arbitrary model-proposed files, and artifact-required packages may persist only declared formats. This is a generic contract rule; do not add task-name or business-domain branches to bypass it.
- Final mission acceptance now reopens every selected file, recomputes bytes and SHA-256, verifies the accepted producer relationship, and validates format signatures for PDF, PNG, JPEG, ZIP/OOXML, and JSON. A renamed text file cannot pass as PDF even if its stored byte count and hash are internally consistent.
- The complete live production matrix run `matrix_20260717063139_f34880` exposed one operations-SOP defect: an upstream optional package had persisted an undeclared fake PDF. The generic materialization and format-integrity fixes above were deployed. Focused production rerun `matrix_20260717071240_5b63b0` then passed with a real 5,666-byte Markdown file and an 86,681-byte `%PDF-` document, independent QA, final acceptance score `1`, six real DeepSeek calls, 124,568 tokens, and no unresolved failures.
- The other live matrix outcomes remained valid: exact CSV, responsive calculator, account-scoped customer-service analysis, and current web research passed; external send and missing-document cases stopped at their intended safety gates. PostgreSQL tenant isolation passed, and the post-run count of `lamboo_matrix_%` tables is `0`.
- Encrypted pre-acceptance backup `/opt/lamboo/app/deploy-backups/lamboo-full-20260717T060836Z.tar.gcm` was authenticated and restored into an isolated temporary database. Archive checksums, 43 public tables, authority tables, file extraction, and cleanup all passed.
- Local release gates passed after the final changes: `npm.cmd run build`, the complete `npm.cmd test` suite in about 217 seconds, and `npm.cmd run check:organization-office`. The visual gate verified seven departments, nineteen unique employees, all 209 role-state sheets, nonblank Pixi pixels, real six-frame work animation, Office/Task switching, employee inspection, compact CEO interaction, mobile floor layout, and no horizontal overflow or command-panel overlap.
- The same complete visual gate was then run read-only against `https://app.lamboo.work` and passed. Production rendered the v4 atlas with seven departments, nineteen independently resolved employee personas, 76 directional sheets, 133 activity sheets, nineteen animated desktop Pixi employees, the mobile nineteen-employee floor projection, Office/Task remounting, employee inspection, and compact CEO interaction.
- Production workflow health returned HTTP `200`, PostgreSQL mode `healthy`, no execution alerts, no pending/retry/conflict/in-flight outbox records, and both runtime instances active and not draining. Final application container ids are primary `3f5fd838091b055e51d5f4f0d76a89cb29c2d998f1eaf6ca57b3238164b5cc97` and replica `daa9e40fba093eeb954bf5b60fd18ea633402fd98d00e242a693efd2a4c2f578`; PostgreSQL is `4e6fd04673c7f8d33a3c94f12c64208247309930551feeea9134981f217bea65` and Caddy is `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`.
- A low-intensity public concurrency check issued 40 requests each to `lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/health/ready` with concurrency 8. All 160 requests returned HTTP `200`, and readiness responses proved traffic reached both `app-primary` and `app-replica`.
- Desktop release version is now `0.1.2`. The installer is `dist-desktop/lamboo-Setup-0.1.2-x64.exe`, size `226,541,215` bytes, SHA-256 `DE06D18FF3D2D20E275C8883E7338B9248E7D255865CD4F4CC8FCE281E3416E4`. Packaged metadata reports version `0.1.2`, production API `https://api.lamboo.work`, and strict model-gateway enforcement; development scripts, `.env` files, uploads, outputs, and user data are excluded.
- The installer and blockmap are deployed under `/opt/lamboo/app/dist-desktop`. A real download through `https://lamboo.work/downloads/lamboo-windows-x64.exe` returned `Content-Disposition: attachment; filename="lamboo-Setup-0.1.2-x64.exe"`, exactly `226,541,215` bytes, and the same SHA-256 as the local and ECS files. The public download no longer resolves to the July 8 installer.
- The Windows installer is currently not Authenticode-signed. This does not change the byte-integrity verification above, but a commercial code-signing certificate remains a release-hardening requirement to reduce Windows SmartScreen warnings before broad external distribution.

Nineteenth Alipay sandbox payment milestone deployed on `2026-07-17`:

- The billing gateway now accepts the canonical Alipay environment names (`AIPAY_*`) and legacy aliases, supports private/public key files, verifies signed synchronous API responses, creates QR checkout orders, actively queries `alipay.trade.query`, and applies paid subscription upgrades idempotently.
- Alipay asynchronous notifications are RSA2 verified and additionally checked against the expected application, merchant, order number, and amount. The public callback returns exact plain-text `success` only after a valid notification is applied; rejected notifications return plain-text `fail`.
- Pending desktop checkout orders poll the lamboo order endpoint. The server performs a throttled provider query before returning order state, so a delayed or unavailable asynchronous callback does not leave a genuinely paid order permanently pending.
- Focused local and ECS candidate gates passed: `check:auth-billing`, `check:commercial-loop`, `check:cloud`, `check:cloud-http`, `check:cloud-production`, and the complete build. The HTTP gate includes a signed Alipay notification through the real route and verifies the exact callback response plus subscription upgrade.
- Encrypted pre-rollout backup `/opt/lamboo/app/deploy-backups/payment-predeploy-20260717T141532Z.tar.gcm` was authenticated, decrypted, checksum-verified, restored into a temporary PostgreSQL database with 43 public tables including root-control/workspace authority, file-verified, and cleaned successfully.
- Production rolled `app-replica` first and `app-primary` second. Both are healthy; PostgreSQL and Caddy were not recreated. Public checks returned HTTP `200` for `lamboo.work`, `www.lamboo.work`, `app.lamboo.work`, `admin.lamboo.work`, and `api.lamboo.work/api/health/ready`; both runtime instances are active and not draining.
- `docker-compose.server.yml` mounts host directory `/opt/lamboo/app/secrets` read-only at `/run/secrets` in both application instances. The directory is excluded from Git and Docker build context. Use `/run/secrets/alipay-private-key.pem` and `/run/secrets/alipay-public-key.pem`; never store payment key material in the repository or image.
- Real Alipay sandbox precreate/query integration was configured and accepted on `2026-07-18`. The handwritten outbound request signer was replaced with the official `alipay-sdk` `3.6.2`; application requests now use the SDK's RSA2 signing, PKCS8 key handling, response validation, and configured sandbox gateway.
- Strict application boundary: the historical formal Alipay application named `云栖公社` with APPID `2021006145662478` belongs to an unrelated old project. It must never be referenced, configured, migrated, or treated as lamboo's formal payment application.
- Lamboo currently uses only the Alipay sandbox APPID `9021000165674377`. A future real-money launch must use a newly created and approved formal application owned by the lamboo merchant entity; do not reuse `云栖公社` or any of its credentials.
- Production `/api/billing/status` now reports provider `alipay`, status `ready`, mode `sandbox`, no missing configuration, and checkout modes `qr_code` plus `page_pay`. Both the official-SDK smoke and the actual lamboo billing-gateway smoke created 0.01 CNY sandbox QR orders from `app-replica` and `app-primary`. A query before the buyer scans can legitimately return `40004 / ACQ.TRADE_NOT_EXIST`; treat that as pending, not a signature failure.
- Deployment backup: `/opt/lamboo/app/deploy-backups/alipay-official-sdk-20260718T003850`. Uploaded file SHA-256 values matched locally and remotely. Production rolled `app-replica` first and `app-primary` second; both reached `healthy`, while PostgreSQL and Caddy were not recreated. All five public HTTPS checks returned `200`.
- Buyer-completion acceptance is still pending: use the Alipay sandbox buyer app to scan a lamboo checkout QR, then verify the asynchronous callback or active query marks the same order paid and upgrades the account exactly once. Do not describe the sandbox as real-money production payment, and rotate any sandbox key pair that was exposed before a formal merchant launch.

Twentieth account-center milestone completed and deployed on `2026-07-18`:

- The personal-center clipping defect came from a global short-height rule that forced every `.enterprise-page` to `overflow:hidden`. The profile route now owns a vertically scrollable `.main-content`; its page height is content-driven, lower sections are reachable, and horizontal overflow remains prohibited.
- The old hybrid-runtime diagnostics dashboard was removed from the personal-center route. The replacement is a conventional account center with an identity header, profile and plan actions, monthly Token usage, account/device authorization, local-data counts, and a compact runtime/privacy section. Cards are flat, bounded, and responsive rather than nested dashboard tiles.
- Monthly quota is read from the authoritative account-control payload. The page shows remaining percentage, used Tokens, monthly plan limit, remaining Tokens, and the subscription cycle reset date. There is deliberately no weekly quota. The progress value is clamped to `0..100` and exposed through an accessible progress bar.
- Cache revision is `20260718-profile-center-1`. Focused gates passed for account control, subscription entitlements, account UI, JavaScript syntax, and desktop/compact profile geometry. `npm.cmd run build` passed, and the complete `npm.cmd test` suite passed in about 244 seconds.
- `scripts/profile-center-visual-check.js` validates both `1366x768` and `390x844`: the monthly percentage and absolute quota values are present, the legacy runtime panel is absent, a real vertical scroll range exists, the bottom is reachable, and document width never exceeds the viewport. Remote mode checks the public page directly and may only auto-start a server for loopback targets.
- Pre-rollout encrypted backup is `/opt/lamboo/app/deploy-backups/lamboo-full-20260717T230121Z.tar.gcm`. Its authenticated decrypt, archive checksums, isolated PostgreSQL restore with 43 public tables, authority-table checks, file extraction, and temporary-database cleanup passed before rollout.
- Production rolled `app-replica` first and `app-primary` second. Both reached Docker `healthy`. Final application container ids are primary `347d3ca5da8d8300723b32e2ffb52409d08091dd4514c9ced03609beeac27eea` and replica `527d98d7194bb55c2f77309eb9440e81ef5fe2b774c5c61ff7ddf472eb9fc53d`.
- PostgreSQL and Caddy were not recreated by this rollout. Their container ids remained `bf54191542c773b959d6032e9bf63e9216cc4b3b3b0dff7d3475201cd49674ef` and `efd5a02a727292e61eb617a4da748b80f0109b6b1277a5fdeef334c16c7fa02d`. Public readiness returned HTTP `200` with PostgreSQL enabled and customer-service persistence ready.
- Public HTML exposes `20260718-profile-center-1`. The complete profile visual check was rerun against `https://app.lamboo.work` after rollout and passed on desktop and compact viewports. Measured scroll ranges were `326px` and `769px`, respectively, with `overflow-y:auto`, reachable bottoms, and zero horizontal overflow.

Twenty-first CEO workspace layout milestone completed and deployed on `2026-07-18`:

- Cache revision is `20260718-ceo-workspace-layout-1`. The desktop CEO route now uses one bounded flex-column viewport: the office consumes the remaining height and the natural-language composer remains attached to the visible workspace bottom instead of relying on fixed pixel heights or page scrolling.
- The PixiJS office renderer now measures the live host element and rebuilds through `ResizeObserver`. Its stage, renderer, canvas, department rooms, and employee positions therefore follow the actual browser viewport at 100%, 90%, and 80% zoom without leaving a large unused strip on the right.
- The diagonal-line defect was not business handoff data. It came from drawing each room's door arc without first moving the PixiJS graphics cursor, which implicitly connected the arc to canvas origin `(0,0)`. Every door arc now starts with `moveTo`, and the legacy DOM handoff-line projection is disabled on the office view.
- Department titles have a reserved header band. Desks and employee sprites begin below that band, and their scale is derived from available room height, so all seven department names remain readable and all nineteen employee sprites stay outside title bounds.
- `scripts/organization-office-visual-check.js` is the mandatory regression gate for future CEO desktop layout work. It checks `1440x900` (`desktop-100`), `1600x1000` (`desktop-90`), `1920x1080` (`desktop-80`), and the compact mobile view. It asserts exact host/canvas geometry, zero office handoff routes, composer-to-bottom distance, all 7 department labels, all 19 employees, and no employee/title overlap.
- Run production geometry verification with `$env:LAMBOO_VISUAL_BASE_URL='https://app.lamboo.work'; npm.cmd run check:organization-office`. In addition to the automated assertions, visually inspect at least `organization-office-desktop-100.png` and `organization-office-desktop-80.png` before declaring a desktop layout change complete.
- Current production measurements passed: `desktop-100` office `1055x498` with composer bottom `873/900`; `desktop-90` office `1215x598` with composer bottom `983/1000`; `desktop-80` office `1535x678` with composer bottom `1063/1080`. Pixi layout, host, and canvas dimensions matched exactly in every profile, with `handoffRoutes: 0`.
- Pre-rollout file backup is `/opt/lamboo/app/deploy-backups/ceo-workspace-layout-20260718T000316Z`. Only `public/index.html`, `public/styles.css`, `public/app.js`, and `public/organization-office.js` were rolled out; uploaded SHA-256 values matched the local files.
- Production rolled `app-replica` first and `app-primary` second. Both reached Docker `healthy`; PostgreSQL and Caddy were not recreated. The full local build and the post-rollout production office visual gate both passed.

Twenty-second founder-intent and Chinese failure-contract milestone completed and deployed on `2026-07-18`:

- Mission planning now begins with a generic `founderIntent` contract: `outcomeMode` (`answer`, `clarify`, or `execute`), `executionMode` (`none`, `one_time`, or `recurring`), `userLanguage`, requested data scope/sources, desired outcome, side effects, and artifacts. Direct questions and greetings must produce an owner reply with zero tasks, tools, capabilities, or blockers.
- Do not add task-name, business-domain, or keyword-specific execution branches to solve intent mistakes. Tool and capability requirements must be structurally justified by the declared data source, requested side effect, work-package contract, and configured runtime capability. Generic words such as `workspace`, `docs`, `drive`, or an output filename must not imply Google Workspace or another external provider.
- Data-source semantics now distinguish consumed input from output destination. Founder-provided inline content uses `founder_input`; one-time cadence aliases such as `once`, `one_time`, `one_off`, `single`, `manual`, `immediate`, and `now` must never create recurring jobs.
- Every owner-facing planner/verifier/blocker response follows the founder's language. Chinese requests receive Chinese clarification or actionable configuration guidance. Internal capability codes, environment-variable names, provider diagnostics, and English verifier templates must never be shown to end users.
- `scripts/mission-plan-language-live-smoke.js` contains 25 varied real Chinese cases covering greetings, identity/date/status/capability questions, explanations and comparisons, ambiguous requests, one-time reports and inline summaries, recurring workspace work, recurring notifications, missing configuration, external monitoring, and clarification. It rejects generic internal-code leakage and supports focused production cases through `SMOKE_CASE`.
- Local verification passed the full 25-case DeepSeek live matrix, `founder-intent-regression-check`, MissionPlan behavior/architecture checks, skill-platform and real-user-demand regressions, `npm.cmd run build`, and the complete `npm.cmd test` suite (about 204 seconds).
- ECS candidate verification passed greeting, notification capability question, one-time inline summary, ambiguous/missing-input notification, and explicit recurring notification. The recurring notification correctly remained blocked but returned only a Chinese actionable explanation; the other direct-answer cases created zero tasks.
- Pre-rollout file backup is `/opt/lamboo/app/deploy-backups/founder-intent-before-20260718T150348Z`. The uploaded package SHA-256 was `3D83A5B55BA0D5DEE0C1B77CDEA782B2BC77708236EFDAA471E42EF2B358052D` and matched on ECS.
- Production rolled `app-replica` first and `app-primary` second. Both reached Docker `healthy`; PostgreSQL and Caddy were not recreated. The two application instances have identical deployed `server.js` and `public/index.html` hashes. Public readiness returned HTTP `200` with PostgreSQL enabled and customer-service persistence ready.
- Production HTML exposes cache revision `20260718-founder-intent-2`. No one-shot candidate containers remain on ECS.
