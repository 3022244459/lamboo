# Real API Setup

This project now uses a CEO Mission Planner architecture:

```text
Founder command -> DeepSeek CEO MissionPlan -> Plan Verifier -> Task Executor -> Worker Agents
```

The backend should not classify requests with hard-coded branches such as "PDF flow", "mini-app flow", or "watch flow". The CEO model decides the worker tasks and deliverables, and the backend executes the returned `MissionPlan`.

## 1. Configure `.env`

Copy the example file:

```powershell
Copy-Item .env.example .env
```

Recommended CEO brain configuration:

```env
CEO_DISPATCH_PROVIDER=deepseek
DEEPSEEK_API_KEY=sk-your-deepseek-key-here
DEEPSEEK_MODEL=deepseek-v4-pro
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_HTTP_CLIENT=fetch
CEO_PLAN_TIMEOUT_MS=120000
CEO_CRITIC_TIMEOUT_MS=90000
```

`fetch` is the default path for the CEO Brain. Only switch `DEEPSEEK_HTTP_CLIENT=curl` if your local network/proxy blocks Node's built-in fetch and you have verified `curl.exe` can call the DeepSeek API without Windows credential errors.

## 2. Worker providers

You can run workers locally, with model APIs, or with Codex CLI.

Local deterministic mode:

```env
AI_PROVIDER=mock
```

Codex CLI mode for Code / QA:

```env
AI_PROVIDER=codex-cli
CODEX_HOME=C:\Users\LX\.codex
CODEX_CLI_COMMAND=codex
CODEX_CLI_STAGES=code,qa
CODEX_OUTPUT_ROOT=E:\职业规划\agent-output
CODEX_SANDBOX=workspace-write
CODEX_TIMEOUT_MS=900000
```

Before using Codex CLI:

```powershell
codex login
```

`codex login` can use ChatGPT subscription access. Treat `C:\Users\LX\.codex\auth.json` like a password.

Optional Design model provider:

```env
DESIGN_PROVIDER=gemini
GEMINI_API_KEY=your-gemini-key
GEMINI_MODEL=gemini-2.5-flash-lite
GEMINI_HTTP_CLIENT=curl
```

Optional Craft model provider:

```env
CRAFT_PROVIDER=deepseek
```

If `CRAFT_PROVIDER` is omitted, Craft follows `CEO_DISPATCH_PROVIDER`.

## 3. Start

```powershell
npm run dev
```

Open:

```text
http://127.0.0.1:4179
```

## 4. How the CEO flow works

Use the CEO workbench and type a natural command, for example:

```text
每天早上 8 点帮我监控抖音商户后台，重点看退款率异常、新增差评、线索未跟进、成交下降，最多给我 5 条。
```

The backend sends the command plus Context Memory to DeepSeek. The CEO returns a `MissionPlan` with:

- `understanding`
- `missionType`
- `shouldCreateNewMission`
- `requiresUserInput`
- `blockingConfig`
- `ceoReply`
- `tasks[]`
- `deliverables[]`

The Plan Verifier checks only consistency and safety. It does not replace CEO planning decisions.

## 5. Important routes

Unified CEO command endpoint:

```text
POST /api/ceo/command
```

Legacy mission and follow-up routes delegate to the same CEO command executor:

```text
POST /api/missions
POST /api/missions/:id/follow-up
```

Worker execution endpoints:

```text
POST /api/missions/:id/design
POST /api/missions/:id/code
POST /api/missions/:id/qa
POST /api/missions/:id/cs
```

Run state for polling:

```text
GET /api/agent-runs
GET /api/agent-runs?missionId=xxx
GET /api/agent-runs/:id
```

## 6. Codex CLI behavior

- Code Agent and QA Agent run with `codex exec`.
- The backend creates one mission-specific child folder under `CODEX_OUTPUT_ROOT`.
- Follow-up commands in the same context reuse that mission folder only when the CEO MissionPlan says `shouldCreateNewMission=false`.
- New commands create new missions when the CEO MissionPlan says `shouldCreateNewMission=true`.
- Code / QA only write inside the mission workdir.
- `CODEX_SANDBOX=workspace-write` is recommended. On Windows it can trigger `codex-windows-sandbox-setup.exe` UAC until the sandbox helper is installed.

Do not point `CODEX_OUTPUT_ROOT` at the orchestrator project unless you intentionally want generated customer apps mixed into this app.

## 7. Delivery behavior

Frontend delivery UI is driven by `MissionPlan.deliverables[]`:

- `watch_mission`: show Watch Mission status and scan actions.
- `pdf` / `document` / `file`: show PDF / manifest / email state.
- `web_app` / `tool`: show app launch only after Code, QA, and required delivery checks pass.
- `owner_reply`: show CEO reply only.

Old `dispatchStages` and `toolAction` are compatibility data only.

## 8. Verification

Run offline architecture and behavior checks:

```powershell
npm run check:mission-plan
```

Run the regular end-to-end selftest:

```powershell
npm run selftest
```

The selftest should exit with code `0` and verifies the local MissionPlan execution path.

Run a live CEO Brain smoke test against the configured DeepSeek model:

```powershell
$env:RUN_LIVE_MISSION_PLAN_SMOKE="1"
npm run smoke:mission-plan:live
```

This smoke test only plans. It does not send emails, publish apps, or write customer deliverables. It checks that the CEO can:

- Treat a new app request inside a PDF conversation as a new app MissionPlan.
- Reuse the previous PDF recipient when the founder says "刚刚那个邮箱".
- Create a `watch_mission` for Douyin monitoring and block on missing data-source configuration instead of generating a fake app.

For slower models, run a single case:

```powershell
$env:RUN_LIVE_MISSION_PLAN_SMOKE="1"
$env:SMOKE_CASE="new-app-inside-pdf-context"
npm run smoke:mission-plan:live
```
