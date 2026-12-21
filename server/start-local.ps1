# Starts the tool on this computer in one console (the page works only through this server): the data API (VersionTracker.Api) and the page's web host (VersionTracker.Web), with the web host's two origins in the API's AllowedOrigins; opens the page in Chrome once both answer. Ctrl+C stops both.
# Usage:  powershell -ExecutionPolicy Bypass -File server/start-local.ps1 -DataFolder <folder> [-ApiPort 5080] [-WebPort 5081] [-NoBrowser]
# The data folder is required (no default). Each user may run their own server on the shared data folder (owner-accepted 2026-12-21): rev checks and verify-after-write stop stale saves; only two servers writing the same file at the same instant are not locked against each other (docs/SERVER_PLAN.md section 13).
param(
    [string]$DataFolder = '',
    [int]$ApiPort = 5080,
    [int]$WebPort = 5081,
    [switch]$NoBrowser,
    [string]$Configuration = 'Debug'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$appFolder = Split-Path $root -Parent

function Fail([string]$message) {
    Write-Host $message -ForegroundColor Red
    exit 1
}

if ([string]::IsNullOrWhiteSpace($DataFolder)) { Fail 'A data folder is required: -DataFolder <folder> (the folder holding config/, versions/, ...). There is no default.' }
if (-not (Test-Path -LiteralPath $DataFolder -PathType Container)) { Fail "The data folder does not exist: $DataFolder" }
$data = (Resolve-Path -LiteralPath $DataFolder).ProviderPath
foreach ($p in @($ApiPort, $WebPort)) { if ($p -lt 1 -or $p -gt 65535) { Fail "Ports must be from 1 to 65535, got $p" } }
if ($ApiPort -eq $WebPort) { Fail 'ApiPort and WebPort must differ.' }

$apiProject = Join-Path $root 'src/VersionTracker.Api/VersionTracker.Api.csproj'
$webProject = Join-Path $root 'src/VersionTracker.Web/VersionTracker.Web.csproj'
Write-Host "Building ($Configuration)..."
foreach ($proj in @($apiProject, $webProject)) {
    & dotnet build $proj -c $Configuration -nologo -v q
    if ($LASTEXITCODE -ne 0) { Fail "Build failed: $proj" }
}
$apiDll = Join-Path $root "src/VersionTracker.Api/bin/$Configuration/net6.0/VersionTracker.Api.dll"
$webDll = Join-Path $root "src/VersionTracker.Web/bin/$Configuration/net6.0/VersionTracker.Web.dll"

$apiUrl = "http://127.0.0.1:$ApiPort"
$pageUrl = "http://localhost:$WebPort/"
$origins = "http://localhost:$WebPort;http://127.0.0.1:$WebPort"

# Windows PowerShell joins -ArgumentList without quoting, and these paths may hold spaces.
function Quote([string]$s) { return '"' + $s + '"' }

$api = $null
$web = $null
try {
    $api = Start-Process -FilePath 'dotnet' -NoNewWindow -PassThru -ArgumentList @(
        (Quote $apiDll), (Quote "--DataFolder=$data"), "--Port=$ApiPort", (Quote "--AllowedOrigins=$origins"))
    $web = Start-Process -FilePath 'dotnet' -NoNewWindow -PassThru -ArgumentList @(
        (Quote $webDll), (Quote "--AppFolder=$appFolder"), "--Port=$WebPort", "--ApiUrl=$apiUrl")

    $checks = @(
        @{ Name = 'API'; Process = $api; Url = "$apiUrl/api/health"; Up = $false },
        @{ Name = 'web host'; Process = $web; Url = "http://127.0.0.1:$WebPort/vt-server.json"; Up = $false })
    $deadline = (Get-Date).AddSeconds(60)
    while (($checks | Where-Object { -not $_.Up }).Count -gt 0) {
        foreach ($c in $checks) {
            if ($c.Up) { continue }
            if ($c.Process.HasExited) { Fail "The $($c.Name) stopped during start-up (see its message above)." }
            try {
                $r = Invoke-WebRequest -UseBasicParsing -Uri $c.Url -TimeoutSec 2
                if ($r.StatusCode -eq 200) { $c.Up = $true }
            } catch { }
        }
        if ((Get-Date) -gt $deadline) { Fail 'The API and the web host did not both answer within 60 seconds.' }
        if (($checks | Where-Object { -not $_.Up }).Count -gt 0) { Start-Sleep -Milliseconds 300 }
    }

    Write-Host ''
    Write-Host "Server mode is up. Page: $pageUrl  (API: $apiUrl, data: $data)" -ForegroundColor Green
    Write-Host 'Ctrl+C stops both.'
    if (-not $NoBrowser) {
        $chrome = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ } |
            ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' } |
            Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
        if ($chrome) { Start-Process -FilePath $chrome -ArgumentList $pageUrl }
        else { Write-Host "Chrome was not found. Open $pageUrl in Chrome." -ForegroundColor Yellow }
    }

    while (-not $api.HasExited -and -not $web.HasExited) { Start-Sleep -Milliseconds 500 }
    if ($api.HasExited) { Fail 'The API stopped; stopping the web host.' } else { Fail 'The web host stopped; stopping the API.' }
}
finally {
    foreach ($proc in @($api, $web)) {
        if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
    }
}
