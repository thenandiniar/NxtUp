#!/usr/bin/env pwsh
# ============================================================
#  FACELESS DOCUMENTARY PIPELINE — PowerShell Runner
#  Usage:
#    .\run.ps1 -Day 1              Render Day 1 (Blockbuster)
#    .\run.ps1 -Day 3              Render Day 3 (Yahoo)
#    .\run.ps1 -Script "path.txt"  Render custom script
#    .\run.ps1 -List               List all calendar days
#    .\run.ps1 -Day 1 -Music bg.mp3  With custom music
#    .\run.ps1 -Day 1 -Fallback    Skip online B-roll
# ============================================================

param(
    [int]$Day = 0,
    [string]$Script = "",
    [string]$Title = "",
    [string]$Music = "",
    [string]$Voice = "",
    [switch]$Fallback,
    [switch]$NoShort,
    [switch]$List,
    [switch]$Setup
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  ============================================================" -ForegroundColor Cyan
Write-Host "   FACELESS DOCUMENTARY PIPELINE — PowerShell Launcher" -ForegroundColor Cyan
Write-Host "  ============================================================" -ForegroundColor Cyan
Write-Host ""

# ── Check Python ──────────────────────────────────────────────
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
    Write-Host "  [ERROR] Python 3 not found. Install from python.org" -ForegroundColor Red
    Write-Host "  Make sure 'Add Python to PATH' is checked during install." -ForegroundColor Yellow
    exit 1
}

Write-Host "  [OK] Python: $pythonCmd" -ForegroundColor Green

# ── Check FFmpeg ──────────────────────────────────────────────
try {
    $ffmpegVer = & ffmpeg -version 2>&1 | Select-Object -First 1
    Write-Host "  [OK] FFmpeg: $ffmpegVer" -ForegroundColor Green
} catch {
    Write-Host "  [WARNING] FFmpeg not found. Video rendering requires FFmpeg." -ForegroundColor Yellow
    Write-Host "  Install from: https://ffmpeg.org/download.html" -ForegroundColor Yellow
    Write-Host ""
}

# ── Virtual Environment ───────────────────────────────────────
$venvDir = Join-Path $PSScriptRoot ".venv"
$venvPython = Join-Path $venvDir "Scripts\python.exe"
$venvPip = Join-Path $venvDir "Scripts\pip.exe"

if (-not (Test-Path $venvDir)) {
    Write-Host ""
    Write-Host "  [SETUP] Creating virtual environment..." -ForegroundColor Yellow
    & $pythonCmd -m venv $venvDir
    Write-Host "  [SETUP] Installing dependencies..." -ForegroundColor Yellow
    & $venvPip install --upgrade pip 2>&1 | Out-Null
    & $venvPip install -r (Join-Path $PSScriptRoot "requirements.txt")
    Write-Host "  [SETUP] Dependencies installed." -ForegroundColor Green
    Write-Host ""
} else {
    $pythonCmd = $venvPython
}

# ── .env file ─────────────────────────────────────────────────
$envFile = Join-Path $PSScriptRoot ".env"
$envExample = Join-Path $PSScriptRoot ".env.example"

if (-not (Test-Path $envFile)) {
    Write-Host "  [SETUP] Creating .env from .env.example..." -ForegroundColor Yellow
    Copy-Item $envExample $envFile
    Write-Host "  [SETUP] Edit .env to add your PEXELS_API_KEY for B-roll footage." -ForegroundColor Yellow
    Write-Host ""
}

# ── Handle --list ─────────────────────────────────────────────
if ($List) {
    & $pythonCmd -m pipeline --list
    exit 0
}

# ── Handle --setup only ───────────────────────────────────────
if ($Setup) {
    Write-Host "  [DONE] Setup complete. Virtual environment is ready." -ForegroundColor Green
    exit 0
}

# ── Build command arguments ───────────────────────────────────
$args_ = @()

if ($Day -gt 0) {
    $args_ += "--day"
    $args_ += $Day.ToString()
} elseif ($Script -ne "") {
    $args_ += "--script"
    $args_ += $Script
} else {
    Write-Host "  Usage:" -ForegroundColor Cyan
    Write-Host "    .\run.ps1 -Day 1              # Render Day 1"
    Write-Host "    .\run.ps1 -Day 3              # Render Day 3"
    Write-Host "    .\run.ps1 -Script 'path.txt'  # Custom script"
    Write-Host "    .\run.ps1 -List               # List all days"
    Write-Host ""
    Write-Host "  Options:" -ForegroundColor Cyan
    Write-Host "    -Title 'My Title'   Override title (with -Script)"
    Write-Host "    -Music 'bg.mp3'     Custom background music"
    Write-Host "    -Voice 'en-US-...'  Custom TTS voice"
    Write-Host "    -Fallback           Skip online B-roll, use Ken Burns"
    Write-Host "    -NoShort            Skip YouTube Short generation"
    Write-Host ""
    exit 0
}

if ($Title -ne "") {
    $args_ += "--title"
    $args_ += $Title
}

if ($Music -ne "") {
    $args_ += "--music"
    $args_ += $Music
}

if ($Voice -ne "") {
    $args_ += "--voice"
    $args_ += $Voice
}

if ($Fallback) {
    $args_ += "--force-fallback"
}

if ($NoShort) {
    $args_ += "--no-short"
}

# ── Run pipeline ──────────────────────────────────────────────
Write-Host ""
if ($Day -gt 0) {
    Write-Host "  [PIPELINE] Rendering Day $Day..." -ForegroundColor Cyan
} else {
    Write-Host "  [PIPELINE] Rendering custom script..." -ForegroundColor Cyan
}
Write-Host ""

& $pythonCmd -m pipeline $args_

$exitCode = $LASTEXITCODE

Write-Host ""
if ($exitCode -eq 0) {
    Write-Host "  [DONE] Output files are in the output\ folder." -ForegroundColor Green
} else {
    Write-Host "  [ERROR] Pipeline failed with exit code $exitCode." -ForegroundColor Red
}
Write-Host ""

exit $exitCode
