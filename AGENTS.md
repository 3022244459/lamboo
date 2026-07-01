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
- Code Agent can install a package, clone a skill, write an adapter, or configure a provider only as a reusable capability boundary.
- QA Agent must run at least a manifest registration check, mock execution, and real preflight or exact `needs_config`/`blocked` result before the capability is promoted.
- High-risk skills such as payment write actions, account automation, browser/RPA, or destructive file operations require explicit user approval and audit logging.
- CEO and Craft cannot claim that the original task is complete until the concrete deliverable manifest and QA validation prove it.
- Web/current-information lookup is also a capability, not an ad hoc escape hatch. CEO must request `web_research` when it needs public web search, source discovery, or URL reading. Real search must use a configured legal provider such as Brave, Bing, Tavily, or Serper; direct URL fetch may run without a search provider but must block localhost/private-network targets and return traceable citations.
- LLM providers such as DeepSeek, Gemini, OpenAI, or Claude are not search providers. They may reason over retrieved context, but they must not be represented as Brave/Bing/Tavily/Serper-style web search adapters.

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
- The system may add a new reusable capability such as `image_generation`, `web_research`, or `three_d_model_generation`; it must not add a one-off handler such as `teacup_icon_handler` or `birthday_pdf_handler`.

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
