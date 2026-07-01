# lamboo desktop release checklist

This checklist covers the desktop app packaging path.

## 1. Build the unpacked desktop app

```bash
npm run desktop:pack
npm run check:desktop-pack-smoke
```

Output:

```text
dist-desktop/win-unpacked/lamboo.exe
```

The smoke check verifies:

- `lamboo.exe` exists.
- Electron main entry is packaged.
- production config example is shipped in `resources/desktop-config.production.example.json`.
- `.env`, uploads, outputs, local data, scripts, and `agent-output` are not packaged.

## 2. Production Control Plane config

Packaged builds require a real HTTPS Control Plane URL.

Create `desktop-config.json` next to packaged resources or provide `CLOUD_CONTROL_PLANE_URL`:

```json
{
  "cloudControlPlaneUrl": "https://control.your-domain.example",
  "modelGatewayEnforcement": "strict"
}
```

Do not put model provider keys in this file. Model keys stay only in the Cloud Control Plane.

## 3. Build Windows installer

```bash
npm run desktop:dist
```

Output:

```text
dist-desktop/lamboo-Setup-0.1.0-x64.exe
```

## 4. Manual release smoke

Before giving a build to users:

1. Start or deploy the Cloud Control Plane.
2. Verify `https://control.your-domain.example/api/control-plane/health`.
3. Configure the packaged desktop app with `desktop-config.json`.
4. Launch `dist-desktop/win-unpacked/lamboo.exe`.
5. Confirm login is required before model usage.
6. Log in, bind device, and confirm plan/quota appears.
7. Dispatch a small CEO request and confirm token usage is recorded in the admin console.

## 5. Required automated checks

```bash
npm run build
npm test
npm run check:cloud-production
npm run check:desktop-package
npm run check:desktop-pack-smoke
```
