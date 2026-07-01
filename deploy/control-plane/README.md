# lamboo Control Plane server deployment

This folder is the deployable server shape for the lamboo Cloud Control Plane.

## Files

- `Dockerfile`: builds the API service image.
- `entrypoint.cjs`: validates production config, prepares Postgres schema, then starts the service.
- `docker-compose.yml`: runs Postgres plus the Control Plane service.
- `nginx.control-plane.conf`: HTTPS reverse proxy template.
- `docker-compose.postgres-dev.yml`: local Postgres-only development helper.

## First server deployment

From the project root:

```bash
cp .env.production.example .env.production
```

Fill real values in `.env.production`, then audit it:

```bash
npm run check:cloud-env
```

Start the service:

```bash
cd deploy/control-plane
docker compose --env-file ../../.env.production up -d --build
```

Verify:

```bash
curl https://control.your-domain.example/api/control-plane/health
```

The response must include:

- `status: "ready"`
- `storage.mode: "postgres"`
- relational table names for users, orders, devices, model calls, token grants, audit events, plans, cost records, cost confirmations, and error logs.

## Nginx

Copy `nginx.control-plane.conf` to your Nginx sites directory and replace:

- `control.your-domain.example`
- `/etc/letsencrypt/live/control.your-domain.example/fullchain.pem`
- `/etc/letsencrypt/live/control.your-domain.example/privkey.pem`

The desktop Local Runtime should use:

```bash
CLOUD_CONTROL_PLANE_URL=https://control.your-domain.example
```
