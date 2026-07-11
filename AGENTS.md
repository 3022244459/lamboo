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

Last verified: `2026-07-10` (Asia/Shanghai).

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
docker compose --env-file .env.server -f docker-compose.server.yml up -d --build app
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

The gradual workflow Postgres mirror is implemented by `packages/workflow-postgres`. Its default tables are:

- `lamboo_workflow_users`
- `lamboo_workflow_subscriptions`
- `lamboo_workflow_billing_orders`
- `lamboo_workflow_admin_audit_logs`
- `lamboo_workflow_channel_configs`
- `lamboo_workflow_customer_service_conversations`
- `lamboo_workflow_messages`
- `lamboo_workflow_knowledge_base`

Critical current boundary:

- `data/workflow-data.json` is still the main compatibility/runtime state used to assemble account workspaces.
- PostgreSQL is active for customer-service persistence and for a sanitized workflow mirror.
- PostgreSQL is not yet the single authoritative read source for every module.
- The workflow mirror redacts secret-like fields before writing JSONB.
- Future migration work must add account/workspace ownership columns and account-filtered reads before switching modules to Postgres as source of truth.
- Never delete `workflow-data.json` or assume a successful mirror means the JSON compatibility path can be removed.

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

### Web Research and GitHub Public Fallback

Production web research uses Tavily:

- `WEB_RESEARCH_PROVIDER=tavily`
- `TAVILY_API_KEY` is configured in `/opt/lamboo/app/.env.server` (value intentionally omitted)
- Last production smoke test returned real Tavily results

A previous production failure occurred because Tavily was correctly configured in the local `.env`, but `WEB_RESEARCH_PROVIDER` and `TAVILY_API_KEY` were absent from both ECS `.env.server` and the running container. The Tavily account and quota were not the cause; deployment omitted the environment entries.

For public GitHub repository/Agent Skill research, `web_research` now has a read-only GitHub REST Search API fallback. If Tavily is missing, rate-limited, or fails, GitHub-specific public searches can continue through `github_public_api`. Public GitHub research must not require `firecrawl_web_access`. General web search still requires Tavily/Brave/Bing/Serper and must not be falsely marked ready merely because the GitHub fallback exists.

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
- Current frontend cache version: `20260710-ceo-execution-feedback-1`

Known production backups:

- `/opt/lamboo/app/deploy-backups/ceo-model-20260710T044751Z`
- `/opt/lamboo/app/deploy-backups/ceo-float-20260710T051811Z`
- `/opt/lamboo/app/deploy-backups/ceo-clock-20260710T053154Z`
- `/opt/lamboo/app/deploy-backups/web-research-20260710T071508Z`
- `/opt/lamboo/app/deploy-backups/ceo-feedback-20260710-141423`
- `workflow-data.json.backup-usage-isolation-2026-07-10T03-11-42-464Z`
- `workflow-data.json.backup-before-legacy-owner-2026-07-10T03-38-35-779Z`

Confirm the exact directory before restoring. Never restore only `server.js` or only `workflow-data.json` across incompatible schema changes without reviewing the corresponding code/data version.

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
