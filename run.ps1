param(
    [int]$Day = 0,
    [string]$Script = "",
    [string]$Title = "",
    [string]$Music = "",
    [string]$Voice = "",
    [switch]$Fallback,
    [switch]$NoShort,
    [switch]$List,
    [switch]$Topic,
    [switch]$Enhance
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  FACELESS DOCUMENTARY PIPELINE - PowerShell Launcher"
Write-Host ""

$pythonCmd = $null
foreach ($cmd in @("python", "python3", "py")) {
    try {
        $ver = & $cmd --version 2>&1
        if ($LASTEXITCODE -eq 0 -and $ver -match "Python 3") {
            $pythonCmd = $cmd
            break
        }
    } catch { continue }
}

if (-not $pythonCmd) {
    Write-Host "  [ERROR] Python 3 not found. Install from python.org"
    exit 1
}

Write-Host "  [OK] Python found: $pythonCmd"

try {
    $ffmpegVer = & ffmpeg -version 2>&1 | Select-Object -First 1
    Write-Host "  [OK] FFmpeg: $ffmpegVer"
} catch {
    Write-Host "  [WARNING] FFmpeg not found. Video rendering requires FFmpeg."
}

$venvDir = Join-Path $PSScriptRoot ".venv"
$venvPython = Join-Path $venvDir "Scripts\python.exe"

if (-not (Test-Path $venvDir)) {
    Write-Host "  [SETUP] Creating virtual environment..."
    & $pythonCmd -m venv $venvDir
    $venvPip = Join-Path $venvDir "Scripts\pip.exe"
    & $venvPip install -r (Join-Path $PSScriptRoot "requirements.txt")
    Write-Host "  [SETUP] Dependencies installed."
}

$envFile = Join-Path $PSScriptRoot ".env"
$envExample = Join-Path $PSScriptRoot ".env.example"
if (-not (Test-Path $envFile)) {
    if (Test-Path $envExample) {
        Copy-Item $envExample $envFile
        Write-Host "  [SETUP] Created .env from .env.example"
    }
}

if ($List) {
    & $pythonCmd -m pipeline --list
    exit 0
}

$args_ = @()

if ($Day -gt 0) {
    $args_ += "--day"
    $args_ += $Day.ToString()
} elseif ($Script -ne "") {
    $args_ += "--script"
    $args_ += $Script
} elseif ($Topic) {
    Write-Host "  [ERROR] -Topic requires a topic name. Use: .\run.ps1 -Day 1"
    exit 1
} else {
    Write-Host "  Usage:"
    Write-Host "    .\run.ps1 -Day 1"
    Write-Host "    .\run.ps1 -Day 3 -Fallback"
    Write-Host "    .\run.ps1 -Script 'path.txt'"
    Write-Host "    .\run.ps1 -List"
    exit 0
}

if ($Title -ne "") { $args_ += "--title"; $args_ += $Title }
if ($Music -ne "") { $args_ += "--music"; $args_ += $Music }
if ($Voice -ne "") { $args_ += "--voice"; $args_ += $Voice }
if ($Fallback) { $args_ += "--force-fallback" }
if ($NoShort) { $args_ += "--no-short" }
if ($Enhance) { $args_ += "--enhance" }

$runPython = if (Test-Path $venvPython) { $venvPython } else { $pythonCmd }

Write-Host ""
if ($Day -gt 0) { Write-Host "  Rendering Day $Day..." }
Write-Host ""

& $runPython -m pipeline $args_
$exitCode = $LASTEXITCODE

Write-Host ""
if ($exitCode -eq 0) {
    Write-Host "  [DONE] Output files are in the output\ folder."
} else {
    Write-Host "  [ERROR] Pipeline failed with exit code $exitCode."
}
Write-Host ""

exit $exitCode
