# lamboo desktop release checklist

This checklist covers the desktop app packaging path.

## 1. Release invariant

The public website, production web runtime, and desktop installer must come from the same committed source revision.

- Never publish an installer built from uncommitted tracked files.
- Never select the public installer by modification time alone.
- Every official installer embeds `release-build.json` with the full Git commit and source tree digest.
- Every published installer is selected by `dist-desktop/desktop-release-manifest.json`.
- Upload and publication must verify the installer SHA-256 before an atomic rename.
- A web deployment is not a completed product release until the matching desktop installer passes its smoke check and the public download headers expose the same commit and SHA-256.

## 2. Build the unpacked desktop app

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
- `resources/release-build.json` identifies the exact source commit and source tree digest.

## 3. Production Control Plane config

Packaged builds require a real HTTPS Control Plane URL.

Create `desktop-config.json` next to packaged resources or provide `CLOUD_CONTROL_PLANE_URL`:

```json
{
  "cloudControlPlaneUrl": "https://control.your-domain.example",
  "modelGatewayEnforcement": "strict"
}
```

Do not put model provider keys in this file. Model keys stay only in the Cloud Control Plane.

## 4. Build the official Windows installer

```bash
npm run desktop:release
```

Output:

```text
dist-desktop/lamboo-Setup-<package-version>-x64.exe
dist-desktop/desktop-release-manifest.json
```

`desktop:release` rejects dirty tracked source, binds the installer to the current full Git SHA, builds NSIS, runs the unpacked package smoke check, hashes the installer, and writes the verified release manifest.

## 5. Manual release smoke

Before giving a build to users:

1. Start or deploy the Cloud Control Plane.
2. Verify `https://control.your-domain.example/api/control-plane/health`.
3. Configure the packaged desktop app with `desktop-config.json`.
4. Launch `dist-desktop/win-unpacked/lamboo.exe`.
5. Confirm login is required before model usage.
6. Log in, bind device, and confirm plan/quota appears.
7. Dispatch a small CEO request and confirm token usage is recorded in the admin console.

## 6. Required automated checks

```bash
npm run build
npm test
npm run check:cloud-production
npm run check:desktop-package
npm run check:desktop-pack-smoke
npm run check:desktop-release-protocol
npm run check:desktop-release
```

## 7. Public publication check

After uploading both the installer and `desktop-release-manifest.json`, verify:

```bash
curl --head --location https://lamboo.work/downloads/lamboo-windows-x64.exe
```

The response must include:

- `Content-Disposition` with the intended versioned installer name.
- `X-Lamboo-Release-Version`.
- `X-Lamboo-Release-Commit` matching the deployed source commit.
- `X-Lamboo-Installer-SHA256` matching the local manifest.

Keep the previous installer, release manifest, web images, code backup, and encrypted data backup as one rollback point.
