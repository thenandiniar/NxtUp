"""
Configuration & Environment Management
=======================================
Loads environment variables from .env, provides paths,
and validates required settings with sensible defaults.
"""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
ROOT_DIR = Path(__file__).resolve().parent.parent
PIPELINE_DIR = ROOT_DIR / "pipeline"
SCRIPTS_DIR = ROOT_DIR / "scripts"
AUDIO_DIR = ROOT_DIR / "Audio Library"
OUTPUT_DIR = ROOT_DIR / "output"
ASSETS_DIR = ROOT_DIR / "assets"
FONTS_DIR = ASSETS_DIR / "fonts"
CALENDAR_FILE = ROOT_DIR / "calendar.json"

# External asset library (read-only) — your professional video assets
# Override via ASSET_LIBRARY env var or .env
ASSET_LIBRARY = Path(os.getenv("ASSET_LIBRARY", r"D:\Claude-Editor\thenandiniar-video-editing"))
ASSET_BROLL = ASSET_LIBRARY / "assets" / "broll"
ASSET_OVERLAYS = ASSET_LIBRARY / "assets" / "overlays"
ASSET_MOTION = ASSET_LIBRARY / "assets" / "motion"
ASSET_FONTS = ASSET_LIBRARY / "assets" / "fonts"
ASSET_BACKGROUNDS = ASSET_LIBRARY / "assets" / "backgrounds"
ASSET_AUDIO = ASSET_LIBRARY / "assets" / "audio"

# Ensure directories exist
for d in [AUDIO_DIR, OUTPUT_DIR, ASSETS_DIR, FONTS_DIR]:
    d.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Load .env
# ---------------------------------------------------------------------------
load_dotenv(ROOT_DIR / ".env")

# ---------------------------------------------------------------------------
# API Keys & Settings
# ---------------------------------------------------------------------------
PEXELS_API_KEY = os.getenv("PEXELS_API_KEY", "")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
TTS_VOICE = os.getenv("TTS_VOICE", "en-US-ChristopherNeural")
TTS_RATE = os.getenv("TTS_RATE", "+0%")
TTS_VOLUME = os.getenv("TTS_VOLUME", "+0%")
MUSIC_VOLUME_DB = int(os.getenv("MUSIC_VOLUME_DB", "-18"))
NARRATION_VOLUME_DB = int(os.getenv("NARRATION_VOLUME_DB", "0"))
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "base")
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
SHORT_DURATION_MIN = int(os.getenv("SHORT_DURATION_MIN", "35"))
SHORT_DURATION_MAX = int(os.getenv("SHORT_DURATION_MAX", "45"))
SHORT_CTA_SECONDS = float(os.getenv("SHORT_CTA_SECONDS", "2.0"))

# Video settings
LANDSCAPE_WIDTH = 1920
LANDSCAPE_HEIGHT = 1080
PORTRAIT_WIDTH = 1080
PORTRAIT_HEIGHT = 1920
FPS = 30

# ---------------------------------------------------------------------------
# Validation helpers
# ---------------------------------------------------------------------------

def has_pexels_key() -> bool:
    """Check if a valid Pexels API key is configured."""
    return bool(PEXELS_API_KEY and PEXELS_API_KEY.strip())


def print_config():
    """Print current configuration summary."""
    from pipeline.gemini_enhancer import is_gemini_available
    print("=" * 60)
    print("  FACELESS DOCUMENTARY PIPELINE — Configuration")
    print("=" * 60)
    print(f"  Pexels API Key:   {'✓ configured' if has_pexels_key() else '✗ missing (fallback enabled)'}")
    print(f"  Gemini API Key:   {'✓ configured' if is_gemini_available() else '✗ missing (script gen disabled)'}")
    print(f"  TTS Engine:       Edge TTS (Microsoft) — free, no key")
    print(f"  TTS Voice:        {TTS_VOICE}")
    print(f"  Whisper Model:    {WHISPER_MODEL}")
    print(f"  Whisper Device:   {WHISPER_DEVICE}")
    print(f"  Music Volume:     {MUSIC_VOLUME_DB} dB")
    print(f"  Short Duration:   {SHORT_DURATION_MIN}–{SHORT_DURATION_MAX}s")
    print(f"  Output Dir:       {OUTPUT_DIR}")
    print("=" * 60)
    print()
