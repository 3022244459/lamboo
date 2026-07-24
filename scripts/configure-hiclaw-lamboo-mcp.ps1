param(
    [string]$BackendUrl = "http://host.docker.internal:4179/api/mcp/agentteams",
    [switch]$RotateBackendToken
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$proxyScript = Join-Path $projectRoot "scripts\hiclaw-controller-proxy.py"
$provisionScript = Join-Path $projectRoot "scripts\hiclaw-mcp-provision.py"
$runtimeDir = Join-Path $projectRoot "data\runtime"
$backendTokenFile = Join-Path $runtimeDir "agentteams-mcp-backend.token"
$consumerFile = Join-Path $runtimeDir "hiclaw-mcp-extra-consumers.json"

if (-not (Test-Path $proxyScript)) {
    throw "Missing internal TCP proxy: $proxyScript"
}
if (-not (Test-Path $provisionScript)) {
    throw "Missing MCP provisioner: $provisionScript"
}

New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
$workerConsumers = @(
    "manager"
    & docker ps --format "{{.Names}}" |
        Where-Object { $_ -match '^hiclaw-worker-(.+)$' } |
        ForEach-Object { "worker-$($Matches[1])" }
) | Sort-Object -Unique
$consumerPayload = @{ consumers = $workerConsumers } | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText($consumerFile, $consumerPayload, [Text.UTF8Encoding]::new($false))
if ($RotateBackendToken -or -not (Test-Path $backendTokenFile)) {
    $tokenBytes = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($tokenBytes) } finally { $random.Dispose() }
    $backendToken = [BitConverter]::ToString($tokenBytes).Replace("-", "").ToLowerInvariant()
    [IO.File]::WriteAllText($backendTokenFile, $backendToken, [Text.UTF8Encoding]::new($false))
}

$consoleStatus = (& docker exec hiclaw-manager curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8001/ 2>$null | Out-String).Trim()
if ($consoleStatus -ne "200") {
    & docker cp $proxyScript "hiclaw-manager:/tmp/hiclaw-console-proxy.py" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not copy the internal Higress console proxy." }

    & docker exec -d `
        -e HICLAW_PROXY_UPSTREAM_HOST=hiclaw-controller `
        -e HICLAW_PROXY_UPSTREAM_PORT=8001 `
        -e HICLAW_PROXY_LISTEN_PORT=8001 `
        hiclaw-manager python /tmp/hiclaw-console-proxy.py | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not start the internal Higress console proxy." }

    Start-Sleep -Seconds 1
    $consoleStatus = (& docker exec hiclaw-manager curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8001/ 2>$null | Out-String).Trim()
    if ($consoleStatus -ne "200") { throw "Higress console is not reachable from HiClaw Manager." }
}

& docker cp $provisionScript "hiclaw-manager:/tmp/hiclaw-mcp-provision.py" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not copy the HiClaw MCP provisioner." }
& docker cp $backendTokenFile "hiclaw-manager:/tmp/lamboo-mcp-backend.token" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not stage the Lamboo MCP backend token." }
& docker cp $consumerFile "hiclaw-manager:/tmp/lamboo-mcp-extra-consumers.json" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not stage the current HiClaw Worker consumer list." }

& docker exec hiclaw-manager python /tmp/hiclaw-mcp-provision.py `
    --backend-url $BackendUrl `
    --backend-token-file /tmp/lamboo-mcp-backend.token
if ($LASTEXITCODE -ne 0) { throw "HiClaw MCP proxy provisioning failed." }

& docker exec -d hiclaw-manager python /tmp/hiclaw-mcp-provision.py `
    --sync-consumers-watch `
    --watch-interval 5 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not start the dynamic HiClaw MCP consumer synchronizer." }

[pscustomobject]@{
    status = "configured"
    backendUrl = $BackendUrl
    gatewayUrl = "http://aigw-local.hiclaw.io:8080/mcp-servers/mcp-lamboo-skill-runtime/mcp"
    authorizedConsumerCount = $workerConsumers.Count
    existingWorkersAuthorized = $true
    dynamicWorkerAuthorization = "watching"
    backendTokenRotated = [bool]$RotateBackendToken
}
