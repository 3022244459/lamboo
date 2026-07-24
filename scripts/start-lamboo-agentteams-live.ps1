param(
    [int]$Port = 4179
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$runtimeDir = Join-Path $projectRoot "data\runtime"
$stdoutPath = Join-Path $runtimeDir "lamboo-agentteams.stdout.log"
$stderrPath = Join-Path $runtimeDir "lamboo-agentteams.stderr.log"

function Get-HiClawSecret {
    param(
        [Parameter(Mandatory = $true)][string[]]$DockerArguments,
        [Parameter(Mandatory = $true)][string]$Label
    )

    $value = (& docker @DockerArguments 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($value) -or $value -eq "null") {
        throw "HiClaw credential is unavailable: $Label"
    }
    return $value
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker CLI is unavailable. Start Docker Desktop first."
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js is unavailable."
}

$controllerToken = Get-HiClawSecret `
    -DockerArguments @("exec", "hiclaw-manager", "printenv", "HICLAW_AUTH_TOKEN") `
    -Label "Controller service-account token"
$matrixToken = Get-HiClawSecret `
    -DockerArguments @(
        "exec", "hiclaw-manager", "jq", "-r",
        ".channels.matrix.access_token // empty",
        "/root/manager-workspace/.copaw/workspaces/default/agent.json"
    ) `
    -Label "Manager Matrix access token"
$gatewayBackendTokenPath = Join-Path $runtimeDir "agentteams-mcp-backend.token"
if (-not (Test-Path $gatewayBackendTokenPath)) {
    throw "MCP backend token is unavailable. Run scripts\configure-hiclaw-lamboo-mcp.ps1 first."
}
$gatewayBackendToken = (Get-Content -Raw $gatewayBackendTokenPath).Trim()
if ([string]::IsNullOrWhiteSpace($gatewayBackendToken)) {
    throw "MCP backend token file is empty."
}

$listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
foreach ($listener in $listeners) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
    if (-not $process -or $process.Name -notin @("node.exe", "node")) {
        throw "Port $Port is owned by a non-Lamboo process (PID $($listener.OwningProcess))."
    }
    Stop-Process -Id $listener.OwningProcess -Force
}

New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

$env:PORT = [string]$Port
$env:HOST = "127.0.0.1"
$env:LAMBOO_WORK_PACKAGE_EXECUTION_ENGINE = "agentteams"
$env:HICLAW_CONTROLLER_URL = "http://127.0.0.1:18090"
$env:HICLAW_AUTH_TOKEN = $controllerToken
$env:HICLAW_MATRIX_URL = "http://matrix-local.hiclaw.io:18080"
$env:HICLAW_MATRIX_ACCESS_TOKEN = $matrixToken
$env:HICLAW_RUNTIME_REF = "v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12"
$env:HICLAW_DEFAULT_MODEL = "deepseek-v4-pro"
$env:HICLAW_DEFAULT_WORKER_RUNTIME = "copaw"
$env:LAMBOO_AGENTTEAMS_MCP_URL = "http://aigw-local.hiclaw.io:8080/mcp-servers/mcp-lamboo-skill-runtime/mcp"
$env:LAMBOO_AGENTTEAMS_MCP_TOKEN = $gatewayBackendToken
$env:LAMBOO_AGENTTEAMS_MCP_REQUIRE_GATEWAY_CONSUMER = "1"
$env:LAMBOO_AGENTTEAMS_MCP_TRUST_HICLAW_TOKENS = "0"
$env:LAMBOO_AGENTTEAMS_MCP_ACCOUNT_ID = "acct_lamboo_agentteams"
$env:LAMBOO_AGENTTEAMS_MCP_PATH_DIAGNOSTICS = "0"

$process = Start-Process `
    -FilePath "node" `
    -ArgumentList "server.js" `
    -WorkingDirectory $projectRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutPath `
    -RedirectStandardError $stderrPath `
    -PassThru

$readyUrl = "http://127.0.0.1:$Port/api/health/ready"
$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt += 1) {
    Start-Sleep -Milliseconds 500
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $readyUrl -TimeoutSec 2
        if ($response.StatusCode -eq 200) {
            $ready = $true
            break
        }
    }
    catch {
        if ($process.HasExited) { break }
    }
}

if (-not $ready) {
    if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
    throw "Lamboo did not become ready. Inspect $stderrPath"
}

[pscustomobject]@{
    status = "ready"
    pid = $process.Id
    port = $Port
    executionEngine = "agentteams"
    mcpGatewayConsumerBinding = $true
    stdout = $stdoutPath
    stderr = $stderrPath
}
