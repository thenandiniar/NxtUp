"""
Audio Manager with Fallbacks
=============================
1. User-provided music file (--music flag)
2. Audio Library/ directory contents
3. Synthesized ambient drone via FFmpeg/numpy (never-fail fallback)
"""

import os
import subprocess
import struct
import wave
from pathlib import Path
from typing import Optional

import numpy as np

from pipeline.config import AUDIO_DIR, OUTPUT_DIR, MUSIC_VOLUME_DB, ASSET_LIBRARY

DEFAULT_AMBIENT_PATH = AUDIO_DIR / "default_ambient.mp3"

# SFX from asset library (read-only)
ASSET_SFX_DIR = ASSET_LIBRARY / "assets" / "audio"
SFX_WHOOSH = ASSET_SFX_DIR / "sfx_whoosh.wav"
SFX_IMPACT = ASSET_SFX_DIR / "sfx_impact.wav"
SFX_POP = ASSET_SFX_DIR / "sfx_pop.wav"


def find_user_music() -> Optional[Path]:
    """Look for music files in Audio Library/ directory."""
    if not AUDIO_DIR.exists():
        return None

    audio_extensions = {".mp3", ".wav", ".ogg", ".flac", ".aac", ".m4a"}
    for f in sorted(AUDIO_DIR.iterdir()):
        if f.suffix.lower() in audio_extensions and "default_ambient" not in f.name:
            return f
    return None


def synthesize_ambient_drone(
    output_path: Path = DEFAULT_AMBIENT_PATH,
    duration_seconds: int = 300,  # 5 minutes
    sample_rate: int = 44100,
) -> Path:
    """
    Synthesize an unobtrusive ambient background drone.
    Creates a warm, slow-evolving pad sound using layered sine waves
    with gentle amplitude modulation.

    This is the NEVER-FAIL fallback — pure numpy + wave, no external deps.
    """
    if output_path.exists():
        print(f"  [AUDIO] Default ambient already exists: {output_path}")
        return output_path

    print(f"  [AUDIO] Synthesizing ambient drone ({duration_seconds}s)...")

    t = np.linspace(0, duration_seconds, sample_rate * duration_seconds, endpoint=False)

    # Base drone: layered sine waves at harmonically related frequencies
    # C2 (65.41 Hz) — warm fundamental
    drone = 0.3 * np.sin(2 * np.pi * 65.41 * t)
    # G2 (98.00 Hz) — fifth
    drone += 0.2 * np.sin(2 * np.pi * 98.00 * t)
    # C3 (130.81 Hz) — octave
    drone += 0.15 * np.sin(2 * np.pi * 130.81 * t)
    # E3 (164.81 Hz) — major third for warmth
    drone += 0.1 * np.sin(2 * np.pi * 164.81 * t)

    # Slow amplitude modulation (breathing effect)
    lfo_rate = 0.05  # Very slow — 20-second cycle
    lfo = 0.5 + 0.5 * np.sin(2 * np.pi * lfo_rate * t)
    drone *= lfo

    # Second LFO for subtle movement
    lfo2_rate = 0.02
    lfo2 = 0.7 + 0.3 * np.sin(2 * np.pi * lfo2_rate * t)
    drone *= lfo2

    # Gentle high-frequency shimmer
    shimmer = 0.02 * np.sin(2 * np.pi * 523.25 * t)  # C5
    shimmer *= (0.3 + 0.7 * np.sin(2 * np.pi * 0.1 * t))  # Slow modulation
    drone += shimmer

    # Normalize to 16-bit range with headroom
    drone = drone / np.max(np.abs(drone)) * 0.6

    # Apply fade in (3 seconds) and fade out (5 seconds)
    fade_in_samples = int(3 * sample_rate)
    fade_out_samples = int(5 * sample_rate)
    fade_in = np.linspace(0, 1, fade_in_samples)
    fade_out = np.linspace(1, 0, fade_out_samples)
    drone[:fade_in_samples] *= fade_in
    drone[-fade_out_samples:] *= fade_out

    # Convert to 16-bit PCM
    audio_int16 = (drone * 32767).astype(np.int16)

    # Write WAV first
    wav_path = output_path.with_suffix(".wav")
    with wave.open(str(wav_path), "w") as wf:
        wf.setnchannels(1)  # Mono
        wf.setsampwidth(2)  # 16-bit
        wf.setframerate(sample_rate)
        wf.writeframes(audio_int16.tobytes())

    # Convert to MP3 if ffmpeg is available
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(wav_path), "-codec:a", "libmp3lame",
             "-b:a", "128k", "-ar", "44100", str(output_path)],
            capture_output=True, check=True, timeout=60
        )
        wav_path.unlink()  # Remove WAV after conversion
        print(f"  [AUDIO] Ambient drone saved: {output_path}")
    except (subprocess.CalledProcessError, FileNotFoundError, subprocess.TimeoutExpired) as e:
        # Keep the WAV file if ffmpeg isn't available
        output_path = wav_path
        print(f"  [AUDIO] ffmpeg not available, saved as WAV: {wav_path}")

    return output_path


def get_background_music(
    custom_path: Optional[str] = None,
    min_duration: float = 60.0,
) -> Path:
    """
    Get background music, trying in order:
    1. Custom path provided by user
    2. First file found in Audio Library/
    3. Synthesized ambient drone (never fails)

    Returns path to the audio file.
    """
    # 1. Custom path
    if custom_path:
        path = Path(custom_path)
        if path.exists():
            print(f"  [AUDIO] Using custom music: {path}")
            return path
        else:
            print(f"  [AUDIO] Custom music not found: {custom_path}, falling back")

    # 2. Audio Library
    user_music = find_user_music()
    if user_music:
        print(f"  [AUDIO] Using library music: {user_music}")
        return user_music

    # 3. Synthesize ambient drone
    print("  [AUDIO] No music found. Generating ambient drone...")
    # Generate long enough for the video
    duration = max(300, int(min_duration * 1.2))  # At least 5 min or 120% of video
    return synthesize_ambient_drone(
        output_path=DEFAULT_AMBIENT_PATH,
        duration_seconds=duration
    )


def loop_audio_to_duration(audio_path: Path, target_duration: float, output_path: Path) -> Path:
    """
    Loop an audio file to match a target duration.
    Uses ffmpeg if available, otherwise returns original path.
    """
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-stream_loop", "-1", "-i", str(audio_path),
             "-t", str(target_duration), "-c:a", "libmp3lame", "-b:a", "128k",
             str(output_path)],
            capture_output=True, check=True, timeout=120
        )
        return output_path
    except (subprocess.CalledProcessError, FileNotFoundError, subprocess.TimeoutExpired):
        print(f"  [AUDIO] Could not loop audio, using original")
        return audio_path


# ---------------------------------------------------------------------------
# SFX Management
# ---------------------------------------------------------------------------

def get_sfx(sfx_type: str = "whoosh") -> Optional[Path]:
    """Get an SFX file from the asset library."""
    sfx_map = {
        "whoosh": SFX_WHOOSH,
        "impact": SFX_IMPACT,
        "pop": SFX_POP,
    }
    path = sfx_map.get(sfx_type)
    if path and path.exists():
        return path
    return None


def generate_transition_sfx(
    output_path: Path,
    duration: float = 0.5,
    sfx_type: str = "whoosh",
) -> Path:
    """
    Generate a transition SFX if asset library file is missing.
    Creates a sweep/whoosh sound using numpy.
    """
    if output_path.exists():
        return output_path

    sample_rate = 44100
    num_samples = int(duration * sample_rate)
    t = np.linspace(0, duration, num_samples, endpoint=False)

    if sfx_type == "whoosh":
        # Frequency sweep from low to high (whoosh effect)
        freq_start, freq_end = 200, 2000
        freq = freq_start + (freq_end - freq_start) * (t / duration)
        signal = 0.3 * np.sin(2 * np.pi * freq * t)
        # Add noise for airiness
        signal += 0.1 * np.random.randn(num_samples)
        # Amplitude envelope: quick attack, slow decay
        envelope = np.exp(-3 * t / duration)
        signal *= envelope
    elif sfx_type == "impact":
        # Low frequency boom with decay
        signal = 0.5 * np.sin(2 * np.pi * 60 * t) * np.exp(-5 * t)
        signal += 0.2 * np.random.randn(num_samples) * np.exp(-8 * t)
    elif sfx_type == "pop":
        # Short pop sound
        signal = 0.4 * np.sin(2 * np.pi * 800 * t) * np.exp(-20 * t)
        signal += 0.15 * np.sin(2 * np.pi * 1200 * t) * np.exp(-15 * t)
    else:
        signal = np.zeros(num_samples)

    signal = signal / np.max(np.abs(signal)) * 0.8
    audio_int16 = (signal * 32767).astype(np.int16)

    wav_output = output_path.with_suffix(".wav")
    with wave.open(str(wav_output), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(audio_int16.tobytes())

    return wav_output
