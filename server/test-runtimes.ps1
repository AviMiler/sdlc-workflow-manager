# Runs the server test suites on a chosen installed .NET runtime (6, 8, 9, 10) or on all of them. The projects target net6.0 with RollForward=LatestMajor, which always picks the newest runtime, so this script pins each test assembly's runtimeconfig.json to <major>.0.0 / LatestPatch for the run and restores it afterwards. Each run also asserts Environment.Version.Major (VT_EXPECT_RUNTIME_MAJOR).
# Usage:  powershell -ExecutionPolicy Bypass -File server/test-runtimes.ps1 -Runtime 6     (or 8, 9, 10, all)
param(
    [ValidateSet('6', '8', '9', '10', 'all')]
    [string]$Runtime = 'all',
    [string]$Configuration = 'Debug'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$projects = @('VersionTracker.Domain.Tests', 'VersionTracker.Application.Tests', 'VersionTracker.Infrastructure.Tests', 'VersionTracker.Api.Tests', 'VersionTracker.Web.Tests', 'VersionTracker.Mcp.Tests')
$aspNetProjects = @('VersionTracker.Api.Tests', 'VersionTracker.Web.Tests', 'VersionTracker.Mcp.Tests')

$listed = & dotnet --list-runtimes
function Test-Installed([string]$framework, [string]$major) {
    return [bool]($listed | Where-Object { $_ -match ('^' + [regex]::Escape($framework) + ' ' + $major + '\.') })
}

$majors = if ($Runtime -eq 'all') { @('6', '8', '9', '10') } else { @($Runtime) }
if ($Runtime -ne 'all' -and -not (Test-Installed 'Microsoft.NETCore.App' $Runtime)) {
    Write-Host ".NET $Runtime runtime (Microsoft.NETCore.App $Runtime.x) is not installed. Installed runtimes:" -ForegroundColor Red
    $listed | ForEach-Object { Write-Host "  $_" }
    exit 1
}

Write-Host "Building ($Configuration)..."
& dotnet build (Join-Path $root 'VersionTracker.sln') -c $Configuration -nologo -v q
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$summary = @()
$failed = $false
foreach ($major in $majors) {
    if (-not (Test-Installed 'Microsoft.NETCore.App' $major)) { $summary += "net$major : SKIPPED (runtime not installed)"; continue }
    foreach ($p in $projects) {
        if ($aspNetProjects -contains $p -and -not (Test-Installed 'Microsoft.AspNetCore.App' $major)) {
            $summary += "net$major $p : SKIPPED (ASP.NET Core $major runtime not installed)"
            continue
        }
        $configPath = Join-Path $root "tests/$p/bin/$Configuration/net6.0/$p.runtimeconfig.json"
        $original = Get-Content $configPath -Raw
        try {
            $json = $original | ConvertFrom-Json
            $opts = $json.runtimeOptions
            $opts.rollForward = 'LatestPatch'
            if ($opts.PSObject.Properties.Name -contains 'frameworks') { foreach ($f in $opts.frameworks) { $f.version = "$major.0.0" } }
            if ($opts.PSObject.Properties.Name -contains 'framework') { $opts.framework.version = "$major.0.0" }
            Set-Content -Path $configPath -Value ($json | ConvertTo-Json -Depth 10) -Encoding UTF8
            $env:VT_EXPECT_RUNTIME_MAJOR = $major
            & dotnet test (Join-Path $root "tests/$p/$p.csproj") -c $Configuration --no-build -nologo
            $code = $LASTEXITCODE
        }
        finally {
            Set-Content -Path $configPath -Value $original -NoNewline -Encoding UTF8
            Remove-Item Env:\VT_EXPECT_RUNTIME_MAJOR -ErrorAction SilentlyContinue
        }
        if ($code -ne 0) { $failed = $true; $summary += "net$major $p : FAILED" } else { $summary += "net$major $p : passed" }
    }
}

Write-Host ''
Write-Host 'Runtime summary:'
$summary | ForEach-Object { Write-Host "  $_" }
if ($failed) { exit 1 }
