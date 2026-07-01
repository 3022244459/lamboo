# lamboo Cloud Control Plane production deployment

This document describes the production shape for lamboo:

- Desktop app and Local Runtime keep customer files, uploads, outputs, knowledge base, vector index, and integration secrets on the user's machine.
- Cloud Control Plane owns login, subscription, orders, payment callbacks, device license, token usage, model gateway, admin console, and audit summary.
- The desktop/runtime talks to the cloud service through `CLOUD_CONTROL_PLANE_URL`.

## Local split-mode development

Run both services on the same machine:

```bash
npm run dev:local-cloud
```

This starts:

- Cloud Control Plane: `http://127.0.0.1:4180`
- Local Runtime: `http://127.0.0.1:4179`

The local runtime automatically points to `http://127.0.0.1:4180` for account, billing, admin, and model gateway APIs.

For local development with the same Postgres storage path used in production, start the full local stack:

```bash
npm run dev:local-cloud:postgres
```

This command starts the Docker Postgres service, runs the Cloud Control Plane schema migration, then starts:

- Cloud Control Plane: `http://127.0.0.1:4180`
- Local Runtime: `http://127.0.0.1:4179`

Use this mode when testing login, subscriptions, quota, billing orders, model gateway usage logs, device binding, and admin dashboard data against real Postgres instead of local JSON files.

Electron desktop development now uses the same shape by default. When `npm run desktop:dev` starts and no Local Runtime is already healthy on `127.0.0.1:4179`, the shell boots `scripts/local-cloud-postgres-dev.cjs`, waits longer for Docker/Postgres startup, and then opens the Local Runtime UI. Set `LAMBOO_DESKTOP_LOCAL_CLOUD=0` to skip this helper and start only `server.js`.

## Production service

1. Copy the production template:

```bash
copy .env.production.example .env.production
```

2. Fill real values:

- `DATABASE_URL` or `CLOUD_DATABASE_URL`
- `POSTGRES_PASSWORD` when using `deploy/control-plane/docker-compose.yml`
- `APP_AUTH_SECRET` / `CLOUD_CONTROL_PLANE_SECRET`
- `ADMIN_TOKEN` or `CLOUD_ADMIN_TOKEN`
- login email SMTP values
- one model provider key
- Alipay or WeChat Pay credentials and HTTPS notify URL

3. Audit the production env file before starting:

```bash
npm run check:cloud-env
```

This rejects placeholder domains, weak secrets, HTTP payment callbacks, dev OTP responses, and non-Postgres production storage.

4. Start with Docker Compose:

```bash
cd deploy/control-plane
docker compose --env-file ../../.env.production up -d --build
```

The container entrypoint validates production config, prepares the Postgres schema, then starts `cloud-control-plane/server.js`.

For non-Docker deployment, run the schema migration before starting the service:

```bash
npm run cloud:migrate
node cloud-control-plane/server.js
```

5. Put Nginx or another HTTPS reverse proxy in front of the service. A template is available at:

```bash
deploy/control-plane/nginx.control-plane.conf
```

Replace `control.your-domain.example` and the certificate paths.

6. Verify health:

```bash
curl https://control.your-domain.example/api/control-plane/health
```

The response must report `storage.mode=postgres`.

The health payload also includes `storage.relationalTables`, which are the production tables for users, orders, devices, model calls, token grants, audit events, plans, cost records, cost confirmations, and error logs.

## Real Postgres smoke check

After the database URL is available, run a real Postgres smoke check before pointing desktop clients at the service:

For local development, start a Postgres-only Docker service first:

```bash
cd deploy/control-plane
docker compose -f docker-compose.postgres-dev.yml up -d
```

Then run the smoke check from the project root:

```bash
set DATABASE_URL=postgres://lamboo:password@host:5432/lamboo_control_plane
npm run check:cloud-postgres-smoke -- --require-db
```

The smoke check:

- creates isolated `lamboo_smoke_*` tables with a temporary table prefix;
- runs the same schema path as `cloud:migrate`;
- writes one sample user, order, model call, device, cost record, audit event, and error log;
- reads back `/api/admin/dashboard` and `/api/admin/sections/users` through the Postgres relational adapter;
- drops the temporary smoke tables by default.

Use `--keep-tables` only when you intentionally want to inspect the generated smoke tables:

```bash
npm run check:cloud-postgres-smoke -- --require-db --keep-tables
```

Do not run write smoke checks against a production database unless the temporary table prefix behavior is preserved.

## Production startup gate

When `NODE_ENV=production` or `CLOUD_CONTROL_PLANE_REQUIRE_PRODUCTION_READY=1`, the control plane refuses to start unless:

- Postgres storage is enabled.
- Database URL is configured.
- Admin token is configured.
- Session/auth signing secret is configured.
- Login email SMTP is configured.
- OTP dev-code return is disabled.
- Payment notify URL uses production configuration.
- At least one model provider key is configured.

This avoids a dangerous state where payment, login, or quota appears available but is still local/mock.

## Desktop/runtime configuration

For a production desktop build, the local runtime should receive:

```bash
CLOUD_CONTROL_PLANE_URL=https://control.your-domain.example
MODEL_GATEWAY_ENFORCEMENT=strict
DESKTOP_RUNTIME=1
```

The packaged desktop app resolves the Cloud Control Plane URL in this order:

1. `CLOUD_CONTROL_PLANE_URL` or `LAMBOO_CLOUD_CONTROL_PLANE_URL` environment variable.
2. User-level `desktop-config.json` in the Electron user data directory.
3. `desktop-config.json` next to packaged resources.
4. Development-only project config files.

Use this template:

```bash
desktop/desktop-config.production.example.json
```

Desktop release checklist:

```bash
docs/desktop-release.md
```

For a production package, create a real `desktop-config.json` with:

```json
{
  "cloudControlPlaneUrl": "https://control.your-domain.example",
  "modelGatewayEnforcement": "strict"
}
```

Packaged desktop builds reject missing, localhost, or non-HTTPS Control Plane URLs unless `LAMBOO_DESKTOP_ALLOW_INSECURE_CONTROL_PLANE=1` is explicitly set for staging.

The desktop app must not receive provider API keys. Model keys stay only in the Cloud Control Plane.

Packaged desktop builds do not start the Docker/Postgres development helper. They expect a real `CLOUD_CONTROL_PLANE_URL` and only run the customer's Local Runtime on the device.

## Data boundary

Cloud allowed:

- account profile
- subscription plan
- order/payment status
- token usage
- device license metadata
- sanitized model context
- model usage/cost summary

Local-only:

- uploaded files
- raw email attachments
- generated outputs
- knowledge base
- vector index
- integration credentials
- OAuth refresh tokens
- SMTP password
- backend cookies
- raw CRM/mailbox/customer tables

## Regression checks

Run before deployment:

```bash
npm run build
npm test
npm run check:cloud-env
npm run check:cloud-production
npm run check:cloud-postgres-smoke -- --require-db
```
