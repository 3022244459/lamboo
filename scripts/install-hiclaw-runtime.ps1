[CmdletBinding()]
param(
    [switch]$Execute,
    [string]$SourceEnvFile = ".env",
    [string]$HiClawEnvFile = "$env:USERPROFILE\hiclaw-manager.env",
    [string]$WorkspaceDir = "$env:USERPROFILE\hiclaw-manager",
    [string]$DataVolume = "",
    [int]$WelcomeTimeoutSeconds = 30
)

$ErrorActionPreference = "Stop"

if ($WelcomeTimeoutSeconds -lt 1) {
    throw "WelcomeTimeoutSeconds must be at least 1."
}

$PinnedVersion = "v1.1.2"
$PinnedCommit = "a99457830fafb99c991bdb666aa8a1eef2f83b12"
$InstallerUrl = "https://raw.githubusercontent.com/agentscope-ai/HiClaw/$PinnedVersion/install/hiclaw-install.ps1"
$InstallerSha256 = "91A616FF80677D2329A6432C2C02C97AB6E397A027922943D8A34C7B53887C09"

function Read-DotEnv([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Source environment file not found: $Path"
    }
    $values = @{}
    Get-Content -LiteralPath $Path | ForEach-Object {
        if ($_ -match '^\s*([^#][A-Za-z0-9_]+)\s*=\s*(.*)$') {
            $values[$matches[1]] = $matches[2].Trim()
        }
    }
    return $values
}

function New-HexSecret([int]$ByteCount = 32) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    return -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

function Test-EnvValueMissingOrBlank([string]$Path, [string]$Name) {
    if (-not (Test-Path -LiteralPath $Path)) {
        return $false
    }
    $matched = $false
    foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
        if ($line -match "^\s*$([regex]::Escape($Name))\s*=(.*)$") {
            $matched = $true
            $value = $matches[1].Trim().Trim('"').Trim("'")
            if ($value) {
                return $false
            }
        }
    }
    return $true
}

function Repair-BlankEnvValue([string]$Path, [string]$Name, [string]$Value) {
    if (-not (Test-Path -LiteralPath $Path)) {
        return $false
    }
    $lines = [System.Collections.Generic.List[string]]::new()
    $found = $false
    $changed = $false
    foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
        if ($line -match "^\s*$([regex]::Escape($Name))\s*=(.*)$") {
            $found = $true
            $current = $matches[1].Trim().Trim('"').Trim("'")
            if (-not $current) {
                $lines.Add("$Name=$Value")
                $changed = $true
                continue
            }
        }
        $lines.Add($line)
    }
    if (-not $found) {
        $lines.Add("$Name=$Value")
        $changed = $true
    }
    if (-not $changed) {
        return $false
    }

    $backupPath = "$Path.lamboo-backup-$(Get-Date -Format 'yyyyMMddHHmmss')"
    Copy-Item -LiteralPath $Path -Destination $backupPath
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($Path, $lines, $utf8NoBom)
    return $true
}

docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Docker engine is not ready. Start Docker Desktop first."
}

$source = Read-DotEnv -Path $SourceEnvFile
$apiKey = [string]$source["DEEPSEEK_API_KEY"]
$baseUrl = [string]$source["DEEPSEEK_BASE_URL"]
$model = [string]$source["DEEPSEEK_MODEL"]
if (-not $apiKey -or -not $baseUrl -or -not $model) {
    throw "DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, and DEEPSEEK_MODEL must be configured in $SourceEnvFile."
}

$adminUserRepairRequired = Test-EnvValueMissingOrBlank -Path $HiClawEnvFile -Name "HICLAW_ADMIN_USER"
$existingHiClawConfig = @{}
if (Test-Path -LiteralPath $HiClawEnvFile) {
    $existingHiClawConfig = Read-DotEnv -Path $HiClawEnvFile
}
$effectiveDataVolume = if ($DataVolume) {
    $DataVolume
} elseif ($existingHiClawConfig["HICLAW_DATA_DIR"]) {
    [string]$existingHiClawConfig["HICLAW_DATA_DIR"]
} else {
    "hiclaw-data"
}

$installerPath = Join-Path $env:TEMP "hiclaw-install-$PinnedVersion.ps1"
Invoke-WebRequest -Uri $InstallerUrl -OutFile $installerPath
$actualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $installerPath).Hash.ToUpperInvariant()
if ($actualHash -ne $InstallerSha256) {
    throw "HiClaw installer checksum mismatch. Expected $InstallerSha256, got $actualHash."
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$utf8WithBom = New-Object System.Text.UTF8Encoding($true)
$installerText = [System.IO.File]::ReadAllText($installerPath, $utf8NoBom)

# HiClaw v1.1.2's Keep-All upgrade loader omits HICLAW_ADMIN_USER. The
# configuration steps are then skipped and an empty Matrix identifier is saved.
# Patch only the verified temporary execution copy; the downloaded source and
# its pinned checksum remain untouched and auditable.
$compatNeedle = '            if ($_ -match "^HICLAW_LLM_PROVIDER=(.*)$") {'
$compatPatch = @'
            if ($_ -match "^HICLAW_ADMIN_USER=(.*)$") {
                $loadedAdminUser = $Matches[1].Trim()
                $script:config.ADMIN_USER = if ($env:HICLAW_ADMIN_USER) { $env:HICLAW_ADMIN_USER } elseif ($loadedAdminUser) { $loadedAdminUser } else { "admin" }
            }
            if ($_ -match "^HICLAW_ADMIN_PASSWORD=(.*)$") {
                $loadedAdminPassword = $Matches[1].Trim()
                $script:config.ADMIN_PASSWORD = if ($env:HICLAW_ADMIN_PASSWORD) { $env:HICLAW_ADMIN_PASSWORD } else { $loadedAdminPassword }
            }
            if ($_ -match "^HICLAW_LLM_API_KEY=(.*)$") {
                $loadedLlmApiKey = $Matches[1].Trim()
                $script:config.LLM_API_KEY = if ($env:HICLAW_LLM_API_KEY) { $env:HICLAW_LLM_API_KEY } else { $loadedLlmApiKey }
            }
'@
if (-not $installerText.Contains($compatNeedle)) {
    throw "HiClaw installer compatibility patch target was not found. Refusing to execute an unknown source shape."
}
$installerText = $installerText.Replace($compatNeedle, $compatPatch + [Environment]::NewLine + $compatNeedle)
$installerExecutionPath = Join-Path $env:TEMP "hiclaw-install-$PinnedVersion-lamboo.ps1"
$executionEncoding = if ($PSVersionTable.PSVersion.Major -lt 7) { $utf8WithBom } else { $utf8NoBom }
[System.IO.File]::WriteAllText($installerExecutionPath, $installerText, $executionEncoding)

$plan = [ordered]@{
    status = if ($Execute) { "executing" } else { "planned" }
    version = $PinnedVersion
    commit = $PinnedCommit
    installerSha256 = $actualHash
    dockerReady = $true
    provider = "openai-compat"
    model = $model
    apiKeyConfigured = $true
    localOnly = $true
    matrixE2EE = $false
    upgradeKeepAll = $true
    compatibilityPatches = @("hiclaw-v1.1.2-keep-all-required-config")
    welcomeTimeoutSeconds = $WelcomeTimeoutSeconds
    dataVolume = $effectiveDataVolume
    envFile = $HiClawEnvFile
    workspaceDir = $WorkspaceDir
    adminUserRepairRequired = $adminUserRepairRequired
    secretMaterialIncluded = $false
}
$plan | ConvertTo-Json
if (-not $Execute) {
    exit 0
}

$adminUserRepaired = $false
if ($adminUserRepairRequired) {
    # The upstream in-place-upgrade path preserves an existing blank entry and
    # passes it into Matrix even when the process environment contains a valid
    # default. Repair only this non-secret field and keep a timestamped backup.
    $adminUserRepaired = Repair-BlankEnvValue -Path $HiClawEnvFile -Name "HICLAW_ADMIN_USER" -Value "admin"
}

$adminPassword = [string]$existingHiClawConfig["HICLAW_ADMIN_PASSWORD"]
if (-not $adminPassword) {
    $adminPassword = "lb-" + (New-HexSecret -ByteCount 16)
}
$managerGatewayKey = [string]$existingHiClawConfig["HICLAW_MANAGER_GATEWAY_KEY"]
if (-not $managerGatewayKey) {
    $managerGatewayKey = New-HexSecret -ByteCount 32
}
$sensitiveValues = @($apiKey, $adminPassword, $managerGatewayKey) | Where-Object { $_ }

$previous = @{}
$runtimeEnvironment = [ordered]@{
    HICLAW_NON_INTERACTIVE = "1"
    HICLAW_VERSION = $PinnedVersion
    # Keep the official one-click upgrade path; the verified temporary installer
    # copy above fills its single missing ADMIN_USER mapping.
    HICLAW_UPGRADE_KEEP_ALL = "1"
    HICLAW_WELCOME_TIMEOUT = [string]$WelcomeTimeoutSeconds
    # An interrupted non-interactive install can persist an empty value. The
    # official default is "admin", but an existing blank env entry bypasses
    # that prompt default and Matrix rejects the resulting empty identifier.
    HICLAW_ADMIN_USER = "admin"
    HICLAW_LLM_PROVIDER = "openai-compat"
    HICLAW_LLM_API_KEY = $apiKey
    HICLAW_OPENAI_BASE_URL = $baseUrl
    HICLAW_DEFAULT_MODEL = $model
    HICLAW_ADMIN_PASSWORD = $adminPassword
    HICLAW_MANAGER_GATEWAY_KEY = $managerGatewayKey
    HICLAW_DATA_DIR = $effectiveDataVolume
    HICLAW_LOCAL_ONLY = "1"
    HICLAW_MATRIX_E2EE = "0"
    HICLAW_ENV_FILE = $HiClawEnvFile
    HICLAW_WORKSPACE_DIR = $WorkspaceDir
}

try {
    foreach ($entry in $runtimeEnvironment.GetEnumerator()) {
        $previous[$entry.Key] = [Environment]::GetEnvironmentVariable($entry.Key, "Process")
        [Environment]::SetEnvironmentVariable($entry.Key, [string]$entry.Value, "Process")
    }
    $previousErrorActionPreference = $ErrorActionPreference
    try {
        # The official installer intentionally probes absent Docker objects and
        # branches on LASTEXITCODE; Stop would abort those expected probes.
        $ErrorActionPreference = "Continue"
        & $installerExecutionPath -NonInteractive 2>&1 | ForEach-Object {
            $line = [string]$_
            foreach ($secret in $sensitiveValues) {
                $line = $line.Replace($secret, "[REDACTED]")
            }
            Write-Output $line
        }
        $installerExitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($installerExitCode -ne 0) {
        throw "HiClaw installer exited with code $installerExitCode."
    }
} finally {
    foreach ($entry in $runtimeEnvironment.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $previous[$entry.Key], "Process")
    }
}

[ordered]@{
    status = "installed"
    version = $PinnedVersion
    commit = $PinnedCommit
    envFileExists = Test-Path -LiteralPath $HiClawEnvFile
    workspaceExists = Test-Path -LiteralPath $WorkspaceDir
    adminUserRepaired = $adminUserRepaired
    secretMaterialIncluded = $false
} | ConvertTo-Json
