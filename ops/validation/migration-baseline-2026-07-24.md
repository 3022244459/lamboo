# Lamboo macOS Migration Baseline

Captured on: 2026-07-24
Repository: `ai-service-workflow-starter`
Branch: `main`
HEAD: `e7009aff930e55c3880e8c075955c853aa0a6437`
Ahead/behind `origin/main`: `3/0`

## Safety boundary

This repository already contained important uncommitted work before validation
and release work resumed on the new Mac. Do not reset, clean, overwrite, or
mass-checkout the worktree.

Baseline counts:

- modified tracked paths: 45
- untracked paths: 65
- validation replay outputs under `validation/runs/` are ignored generated evidence

## Modified tracked paths

- `.dockerignore`
- `.env.example`
- `.env.server.example`
- `.gitignore`
- `AGENTS.md`
- `cloud-control-plane/index.js`
- `cloud-control-plane/server.js`
- `deploy/lamboo/Caddyfile`
- `docker-compose.server.yml`
- `package-lock.json`
- `package.json`
- `packages/account-control/index.js`
- `packages/admin-control/index.js`
- `packages/billing-gateway/index.js`
- `packages/hybrid-runtime/index.js`
- `packages/industry-packs/index.js`
- `packages/skill-runtime/index.js`
- `packages/workflow-postgres/index.js`
- `public/admin.css`
- `public/admin.html`
- `public/admin.js`
- `public/app.js`
- `public/index.html`
- `public/styles.css`
- `scripts/account-control-regression-check.js`
- `scripts/account-ui-regression-check.js`
- `scripts/admin-control-regression-check.js`
- `scripts/auth-billing-regression-check.js`
- `scripts/ceo-identity-ui-regression-check.js`
- `scripts/cloud-control-plane-http-regression-check.js`
- `scripts/cloud-control-plane-regression-check.js`
- `scripts/cloud-production-env-audit.cjs`
- `scripts/commercial-loop-regression-check.js`
- `scripts/goal-coverage-audit.js`
- `scripts/mission-plan-architecture-check.js`
- `scripts/mission-plan-behavior-check.js`
- `scripts/real-user-demand-regression-check.js`
- `scripts/render-pdf.js`
- `scripts/skill-capability-regression-check.js`
- `scripts/skill-platform-e2e-regression-check.js`
- `scripts/skill-runtime-regression-check.js`
- `scripts/workflow-postgres-mirror-regression-check.js`
- `server.js`
- `skills/image-generation/skill-manifest.json`
- `skills/web-research/skill-manifest.json`

## Critical pre-existing untracked work

- `.env.alipay-sandbox.example`
- `.venv/`
- `validation/`
- `data/`
- `docs/product-validation-and-release.md`
- `docs/agentteams-adapter.md`
- `ops/`
- `packages/agentteams-adapter/`
- `packages/industry-packs/complaint-closure.js`
- `packages/organization-runtime/`
- `packages/universal-agent-runtime/`
- `packages/work-package-runtime/`
- `packages/workflow-outbox/`
- `public/assets/office/`
- `public/ceo-animation.js`
- `public/organization-office.js`
- `scripts/agentteams-adapter-live-smoke.js`
- `scripts/agentteams-adapter-regression-check.js`
- `scripts/agentteams-mcp-bridge-regression-check.js`
- `scripts/alipay-billing-gateway-live-smoke.js`
- `scripts/alipay-official-sdk-live-smoke.js`
- `scripts/backup-restore-regression-check.js`
- `scripts/build-office-character-assets.js`
- `scripts/ceo-animation-regression-check.js`
- `scripts/ceo-rive-contract-check.js`
- `scripts/complaint-closure-regression-check.js`
- `scripts/configure-hiclaw-lamboo-mcp.ps1`
- `scripts/deepseek-connectivity-check.js`
- `scripts/encrypted-backup-archive.js`
- `scripts/founder-intent-regression-check.js`
- `scripts/hiclaw-controller-proxy.py`
- `scripts/hiclaw-mcp-provision.py`
- `scripts/hiclaw-worker-mcp-probe.py`
- `scripts/install-hiclaw-runtime.ps1`
- `scripts/mission-plan-language-live-smoke.js`
- `scripts/organization-enterprise-acceptance-check.js`
- `scripts/organization-live-staffing-smoke.js`
- `scripts/organization-office-visual-check.js`
- `scripts/organization-runtime-regression-check.js`
- `scripts/production-task-matrix-contract.js`
- `scripts/production-task-matrix-live-smoke.js`
- `scripts/production-task-matrix-regression-check.js`
- `scripts/profile-center-visual-check.js`
- `scripts/run-agentteams-mission-live.js`
- `scripts/seed-complaint-closure-replay.js`
- `scripts/settings-preferences-regression-check.js`
- `scripts/start-lamboo-agentteams-live.ps1`
- `scripts/sync-office-vendors.js`
- `scripts/universal-agent-live-smoke.js`
- `scripts/universal-agent-runtime-regression-check.js`
- `scripts/work-package-executor-live-smoke.js`
- `scripts/work-package-executor-regression-check.js`
- `scripts/work-package-staffing-regression-check.js`
- `scripts/workflow-multireplica-postgres-smoke.js`
- `scripts/workflow-multireplica-regression-check.js`
- `scripts/workflow-outbox-regression-check.js`
- `scripts/workflow-postgres-execution-integration-check.js`
- `skills/artifact-verification/`
- `skills/case-delivery-packager/`
- `skills/complaint-intake-normalizer/`
- `skills/enterprise-context-retrieval/`
- `skills/governed-business-action/`
- `skills/resolution-policy-planner/`
- `tools/`

## Environment audit

- Docker Desktop 4.83.0 is running on Apple Silicon (`linux/arm64` engine).
- HiClaw v1.1.2 Controller, Manager, proxy, and existing Worker containers are running.
- Lamboo's local `.env` does not currently expose the HiClaw/Matrix/MCP connection settings.
- Alibaba Cloud access, SLS, OSS, and Tablestore settings are not configured.
- Tavily and DeepSeek are configured; values were not read into this report.
- The prior Windows output path produced a generated `E:\职业规划\agent-output`
  directory on macOS during migration testing. It was moved intact to
  `/private/tmp/lamboo-stale-windows-output-20260724`.
