# lamboo — GOAI Agent Infra 2026 competition runbook

## What the judges can verify

The primary case is a Commerce complaint and delivery-exception closure:

```text
owner goal
  -> CEO MissionPlan
  -> capability-based staffing from 19 identities
  -> AgentTeams / HiClaw collaboration
  -> governed business action
  -> independent QA
  -> evidence package and customer follow-up
```

The repository contains three deterministic cases:

| Case | Required outcome | What it proves |
| --- | --- | --- |
| `complaint-success` | `completed` | multi-agent happy path and verified artifacts |
| `complaint-rework` | `completed_after_rework` | QA rejects once, routes rework, then accepts |
| `complaint-approval-blocked` | `approval_required` | a high-risk write is stopped without human approval |

The deterministic cases are reproducibility fixtures; they are not described as
live external calls. Live AgentTeams, Alibaba Cloud, and enterprise-connector
claims are accepted only when their sanitized evidence files report a real
provider/runtime call.

## The four judge commands

Run from the repository root with Node.js 20 or newer:

```bash
npm run competition:preflight
npm run competition:replay:all
npm run competition:verify
npm run competition:secret-scan
```

- `preflight` checks the Mac/Linux/Windows prerequisites, Docker/HiClaw
  readiness, MCP configuration, official Skill registrations and secret scan.
- `replay:all` recreates all three cases and validates their invariants.
- `verify` validates hashes, QA results, live-runtime/provider evidence,
  enterprise-connector evidence and business-value evidence.
- `secret-scan` scans the current tree and every reachable Git blob; output is
  redacted and saved to `competition/reports/secret-scan-latest.json`.

A non-zero exit is intentional when a required live credential or runtime is
missing. It must not be changed into a simulated pass.

## macOS preparation

1. Install Node.js 20+, Docker Desktop, Python 3 and Poppler.
2. Install dependencies with `npm ci`.
3. Create `.env` from `.env.example`. All paths may stay repository-relative.
4. Start HiClaw v1.1.2. The competition runtime lock is
   `v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12`.
5. Run `npm run competition:hiclaw:configure` once. It writes tokens only to
   ignored, mode-0600 files under `data/runtime/`.
6. Run `npm run competition:agentteams:live` to seed and execute a new mission.
   The first run stops at the responsible-person approval boundary. After
   reviewing the synthetic complaint plan, continue with the exact
   `--mission-id` printed by the command:

   ```bash
   npm run competition:agentteams:live -- --mission-id <mission-id> --approve
   ```

   `--approve` records approval only for the bundled synthetic competition
   case. It does not grant or claim external financial authorization. The
   command synchronizes real HiClaw events and exports sanitized evidence only
   after independent QA passes.

Windows drive-letter paths left in a migrated `.env` are ignored on macOS.
`CODEX_OUTPUT_ROOT=./agent-output`, `CODEX_CLI_COMMAND=codex`, and the project
`.venv` are the portable defaults.

## Official Alibaba Cloud Skills

The three bundled official-skill adapters are:

- `alibabacloud-sls-query`: read-only SLS indexed log query.
- `alibabacloud-tablestore-agent-storage`: read-only Tablestore knowledge
  listing/retrieval; delete is forbidden by policy.
- `alibabacloud-iqs-search`: IQS unified public-web search.

Their manifests pin the official portal, permissions, user-agent policy,
schemas, risk and smoke tests. To create real evidence, configure the
credentials named by each manifest without committing them, then run:

```bash
npm run competition:alibaba:live
```

If credentials are absent, the runner writes an honest `needs_config` report.
For click-by-click macOS console instructions, use
[`docs/competition-live-provider-setup.md`](../docs/competition-live-provider-setup.md).

## Real enterprise connector

The competition connector uses a signed enterprise webhook contract. Configure
the endpoint and signing secret in `.env`, point it at an authorized DingTalk,
WeCom, Slack, Teams, CRM or enterprise integration gateway, then run:

```bash
npm run competition:connector:live
```

The runner sends one idempotent, non-destructive test notification and stores
only the response status, latency, request digest and provider request ID. It
never stores the endpoint, token, secret or message body in competition
evidence.

## Stable on-stage demo

Run `npm run competition:demo` before screen sharing. It starts from immutable
synthetic inputs, selects the newest valid deterministic artifacts and checks
the last live evidence without mutating external systems. The recommended
four-minute route is:

1. Show the owner complaint in the desktop workbench.
2. Open the MissionPlan, 19-identity pool and dynamically selected team.
3. Show the HiClaw team/event trace and the governed approval boundary.
4. Open the QA report and delivered PDF/evidence hashes.
5. Finish with observed run metrics and the explicitly modeled business value.

Keep the deterministic replay available as the offline fallback. Never label it
as live HiClaw or a real Alibaba Cloud call.

## Evidence map

| Evidence | Location |
| --- | --- |
| identity catalog | `competition/agentteams/identities/identity-catalog.json` |
| deterministic cases | `competition/runs/` (generated, Git-ignored) |
| live AgentTeams | `competition/evidence/agentteams-live.json` |
| Alibaba Cloud Skills | `competition/evidence/alibaba-cloud-skills.json` |
| enterprise connector | `competition/evidence/enterprise-connector.json` |
| observed and modeled value | `competition/evidence/business-value.json` |
| preflight and verification | `competition/reports/` |

## Project and data disclosure

lamboo existed before this competition. Competition-specific additions are
listed in `NOTICE`; Git history is the source of truth for dates and authorship.
All deterministic fixtures are synthetic. Credentials, customer uploads and
raw live responses are excluded by `.gitignore` and the evidence exporters.
Apache-2.0 licensing and third-party/service boundaries are documented at the
repository root.
