@echo off
REM ============================================================
REM  FACELESS DOCUMENTARY PIPELINE — Windows Batch Runner
REM  Usage:
REM    run.bat 1              Render Day 1 (Blockbuster)
REM    run.bat 3              Render Day 3 (Yahoo)
REM    run.bat --script path  Render custom script
REM    run.bat --list         List all calendar days
REM ============================================================

setlocal

echo.
echo  ============================================================
echo   FACELESS DOCUMENTARY PIPELINE — Windows Launcher
echo  ============================================================
echo.

REM Check Python
python --version >nul 2>&1
if errorlevel 1 (
    echo  [ERROR] Python not found. Install Python 3.10+ from python.org
    echo  Make sure "Add Python to PATH" is checked during install.
    pause
    exit /b 1
)

REM Check FFmpeg
ffmpeg -version >nul 2>&1
if errorlevel 1 (
    echo  [WARNING] FFmpeg not found. Video rendering will fail.
    echo  Install from: https://ffmpeg.org/download.html
    echo  Make sure ffmpeg is in your PATH.
    echo.
)

REM Check virtual environment
if not exist ".venv" (
    echo  [SETUP] Creating virtual environment...
    python -m venv .venv
    echo  [SETUP] Activating virtual environment...
    call .venv\Scripts\activate.bat
    echo  [SETUP] Installing dependencies...
    pip install -r requirements.txt
) else (
    call .venv\Scripts\activate.bat
)

REM Check .env file
if not exist ".env" (
    echo  [SETUP] Creating .env from .env.example...
    copy .env.example .env >nul
    echo  [SETUP] Edit .env to add your PEXELS_API_KEY for B-roll footage.
    echo.
)

REM Parse arguments
if "%~1"=="" (
    echo  Usage: run.bat [DAY_NUMBER]
    echo  Example: run.bat 1
    echo.
    echo  Other options:
    echo    run.bat --list          List all calendar days
    echo    run.bat --script FILE   Use a custom script
    echo.
    pause
    exit /b 0
)

if "%~1"=="--list" (
    python -m pipeline --list
    pause
    exit /b 0
)

if "%~1"=="--script" (
    if "%~2"=="" (
        echo  [ERROR] Please provide a script path after --script
        echo  Usage: run.bat --script path\to\script.txt
        pause
        exit /b 1
    )
    python -m pipeline --script "%~2"
    pause
    exit /b 0
)

REM Default: treat first arg as day number
echo  [PIPELINE] Rendering Day %~1...
echo.
python -m pipeline --day %~1

echo.
echo  [DONE] Output files are in the output\ folder.
echo.
pause
