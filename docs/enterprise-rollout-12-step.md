# lamboo 12-step enterprise rollout checklist

This checklist turns lamboo from a local prototype into a hybrid SaaS + local runtime product.

## 1. Brand and product shell

- Product name: lamboo.
- Product form: desktop app with a local runtime and a cloud control plane.
- Status: implemented at the shell level.

## 2. Local Runtime

- Electron starts `server.js` with `DESKTOP_RUNTIME=1`.
- The desktop shell now creates a stable local `APP_DEVICE_ID`.
- Single-instance lock is enabled so the local runtime is not started twice.
- Verification: `npm run check:desktop`.

## 3. Account control

- Email login, logout, account state, workspace identity, and device binding are present.
- Device limit is tied to the current subscription.
- Verification: `npm run check:account`.

## 4. Subscription plans

- Plans are defined in `packages/hybrid-runtime/index.js`.
- Current plans: Free, Plus, Pro, Business, Enterprise.
- Each plan controls token quota, seats, local runtime, long-running tasks, audit, BYOK, and private deployment.

## 5. Mainland payments

- Primary production payment methods are Alipay and WeChat Pay.
- Checkout creates provider-specific orders.
- Notify callbacks activate the subscription only after verified payment notification.
- Required environment variables are documented in `.env.example`.
- Verification: `npm run check:auth-billing`.

## 5.5. Cloud Control Plane deployment shape

- `cloud-control-plane/server.js` can run as an independent service.
- Local development can run split mode with `npm run dev:local-cloud`.
- Production storage supports Postgres through `CLOUD_CONTROL_PLANE_STORAGE=postgres`.
- File storage remains available only for local development and regression tests.
- Postgres now creates relational projection tables for users, orders, devices, model calls, token grants, audit events, plans, cost records, cost confirmations, and error logs while keeping the JSONB state for backward compatibility.
- Docker deployment runs schema preparation in `deploy/control-plane/entrypoint.cjs` before starting the production control plane. Non-Docker deployment can still run `npm run cloud:migrate` manually.
- Run `npm run check:cloud-env` before deployment to reject placeholder domains, weak secrets, dev OTP responses, HTTP payment callbacks, and non-Postgres production storage.
- Run `npm run check:cloud-postgres-smoke -- --require-db` against a real Postgres connection before pointing desktop clients at the service.
- Production startup is blocked when database, admin token, auth secret, SMTP, payment, or model gateway settings are missing.
- Deployment files live in `deploy/control-plane`.
- HTTPS reverse proxy template: `deploy/control-plane/nginx.control-plane.conf`.
- Production environment template: `.env.production.example`.
- Deployment notes: `docs/cloud-control-plane-production.md`.
- Verification: `npm run check:cloud-production`.

## 5.6. Desktop production configuration

- Packaged desktop builds require a real HTTPS Cloud Control Plane URL.
- Desktop config template: `desktop/desktop-config.production.example.json`.
- Desktop release checklist: `docs/desktop-release.md`.
- Config can come from `CLOUD_CONTROL_PLANE_URL`, `LAMBOO_CLOUD_CONTROL_PLANE_URL`, or `desktop-config.json`.
- Packaged desktop builds reject missing, localhost, or non-HTTPS Control Plane URLs by default.
- The desktop app still never receives provider model API keys; model keys stay in the Cloud Control Plane.

## 6. Model Gateway

- Model calls go through preflight and post-usage accounting.
- `MODEL_GATEWAY_ENFORCEMENT=advisory` records usage without blocking local development.
- `MODEL_GATEWAY_ENFORCEMENT=strict` requires login, bound device, and enough quota before model calls.
- Covered call sites: CEO Mission Plan, Plan Critic, worker artifact generation, document summaries, and Craft inbox classification.
- Verification: `npm run check:model-gateway`.

## 7. Privacy boundary

- Local-only classes: uploads, outputs, knowledge, document sources, vector index, integration secrets, runtime logs.
- Cloud-allowed classes: account, subscription, token usage, model calls, sanitized mission context, non-sensitive audit summary.
- Never-upload classes: raw CRM database, raw mailbox archive, backend cookies, SMTP password, OAuth refresh token, private key, full customer table.
- Verification: `npm run check:hybrid`.

## 8. Security audit

- `hybridRuntime.securityAudit` exposes only non-sensitive summaries.
- Model gateway logs store provider, model, label, reason, missionId, token count, and timestamp.
- It does not store raw prompts, raw attachments, secrets, or provider API keys.
- Verification: `npm run check:hybrid`.

## 9. Skill platform

- Capability Registry, skill configuration, mock/real adapters, and skill execution audits are wired.
- Verification: `npm run check:skills` and `npm run check:skill-e2e`.

## 10. Document Intelligence

- Uploads and email attachments can become `DocumentSource` records.
- Local parsing, chunking, retrieval, summaries, and image/vision fallback tests are present.
- Verification: `npm run check:docreader` and `npm run check:docreader:vision`.

## 11. Product UI

- CEO workbench, integration center, subscription modal, account menu, and local runtime status are implemented in the web shell.
- Desktop packaging is the next UI hardening target.

## 12. Release gate

Run before shipping:

```bash
npm run build
npm test
npm run desktop:release
npm run check:desktop-release-protocol
npm run check:desktop-release
```

The production web runtime and public desktop installer must be built from the same full Git commit. The download endpoint must serve the installer declared by `desktop-release-manifest.json` and expose its commit and SHA-256 in response headers. A web-only deployment is not a completed product release.

Production environment must include:

- `MODEL_GATEWAY_ENFORCEMENT=strict`
- Real Alipay or WeChat Pay merchant credentials
- Real login email settings
- Real model provider API keys
- A desktop build/signing pipeline
- Data backup and update policy for the local runtime
