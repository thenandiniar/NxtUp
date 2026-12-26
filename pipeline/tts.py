"""
Text-to-Speech Narration Generator
====================================
Primary: Edge TTS (Microsoft) — free, no API key, high quality
Fallback 1: gTTS (Google Translate) — free, no API key
Fallback 2: Local numpy synthesis — works offline

Edge TTS voices list:
  https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support
"""

import asyncio
import os
import struct
import subprocess
import sys
import wave
from pathlib import Path
from typing import Optional

import numpy as np

from pipeline.config import OUTPUT_DIR, TTS_VOICE, TTS_RATE, TTS_VOLUME


async def _generate_tts_edge(
    text: str,
    output_path: Path,
    voice: str,
    rate: str,
    volume: str,
) -> Path:
    """Generate TTS using edge-tts (async)."""
    import edge_tts

    communicate = edge_tts.Communicate(text, voice, rate=rate, volume=volume)
    await communicate.save(str(output_path))
    return output_path


def generate_narration(
    text: str,
    output_path: Optional[Path] = None,
    voice: Optional[str] = None,
    rate: Optional[str] = None,
    volume: Optional[str] = None,
) -> Path:
    """
    Generate narration audio from text.

    Tries in order:
    1. Edge TTS (Microsoft) — free, no API key
    2. gTTS (Google Translate) — free, no API key
    3. Local numpy synthesis — works offline

    Args:
        text: The narration text
        output_path: Where to save the audio (default: output/narration.mp3)
        voice: Edge TTS voice name (default: TTS_VOICE from config)
        rate: Speech rate adjustment (e.g., "+0%", "-10%", "+15%")
        volume: Volume adjustment (e.g., "+0%", "+20%")

    Returns:
        Path to the generated audio file
    """
    if output_path is None:
        output_path = OUTPUT_DIR / "narration.mp3"

    # Use config defaults when not explicitly provided
    voice = voice or TTS_VOICE
    rate = rate or TTS_RATE
    volume = volume or TTS_VOLUME

    output_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"  [TTS] Generating narration ({len(text)} chars) with voice: {voice}")

    # ── Attempt 1: Edge TTS ────────────────────────────────
    try:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            result = loop.run_until_complete(
                _generate_tts_edge(text, output_path, voice, rate, volume)
            )
        finally:
            loop.close()
        print(f"  [TTS] ✓ Edge TTS narration saved: {output_path}")
        return result
    except Exception as e:
        print(f"  [TTS] Edge TTS failed: {type(e).__name__}")
        print(f"  [TTS] Trying gTTS fallback...")

    # ── Attempt 2: gTTS ────────────────────────────────────
    try:
        from gtts import gTTS
        tts = gTTS(text=text, lang="en", slow=False)
        tts.save(str(output_path))
        print(f"  [TTS] ✓ gTTS narration saved: {output_path}")
        return output_path
    except ImportError:
        print(f"  [TTS] gTTS not installed")
    except Exception as e:
        print(f"  [TTS] gTTS failed: {e}")

    # ── Attempt 3: Local numpy synthesis ───────────────────
    print(f"  [TTS] Using local synthesis fallback (no internet TTS available)")
    return _synthesize_local_narration(text, output_path)


def _synthesize_local_narration(text: str, output_path: Path) -> Path:
    """
    Local narration fallback when no online TTS is available.
    Generates a warm tonal audio track paced to the text length.

    Install edge-tts for real speech synthesis:
        pip install edge-tts
    """
    import numpy as np
    import wave

    print(f"  [TTS] Synthesizing local narration tone ({len(text)} chars)")
    print(f"  [TTS] HINT: Install edge-tts (pip install edge-tts) for real speech")

    sample_rate = 44100
    # Estimate ~150 WPM reading speed
    word_count = len(text.split())
    duration = max(10.0, (word_count / 150) * 60)
    num_samples = int(duration * sample_rate)

    # Generate a warm, speech-paced tonal pattern
    t = np.linspace(0, duration, num_samples, endpoint=False)

    # Base tone (male voice fundamental range ~100-150 Hz)
    base_freq = 120
    signal = 0.3 * np.sin(2 * np.pi * base_freq * t)

    # Add harmonics for warmth
    signal += 0.15 * np.sin(2 * np.pi * base_freq * 2 * t)
    signal += 0.08 * np.sin(2 * np.pi * base_freq * 3 * t)

    # Simulate speech rhythm: amplitude modulation at ~3-4 Hz (syllable rate)
    syllable_rate = 3.5
    rhythm = 0.5 + 0.5 * np.sin(2 * np.pi * syllable_rate * t)
    signal *= rhythm

    # Add slight pitch variation (prosody)
    vibrato = 1.0 + 0.02 * np.sin(2 * np.pi * 0.3 * t)
    signal = 0.3 * np.sin(2 * np.pi * base_freq * vibrato * t)
    signal += 0.15 * np.sin(2 * np.pi * base_freq * 2 * vibrato * t)
    signal *= rhythm

    # Fade in/out
    fade_samples = int(0.5 * sample_rate)
    fade_in = np.linspace(0, 1, min(fade_samples, num_samples))
    fade_out = np.linspace(1, 0, min(fade_samples, num_samples))
    signal[:len(fade_in)] *= fade_in
    signal[-len(fade_out):] *= fade_out

    # Normalize
    signal = signal / np.max(np.abs(signal)) * 0.7
    audio_int16 = (signal * 32767).astype(np.int16)

    # Write as WAV
    wav_output = output_path.with_suffix(".wav")
    with wave.open(str(wav_output), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(audio_int16.tobytes())

    # Try to convert to MP3
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(wav_output), "-codec:a", "libmp3lame",
             "-b:a", "128k", str(output_path)],
            capture_output=True, check=True, timeout=30
        )
        wav_output.unlink()
    except (subprocess.CalledProcessError, FileNotFoundError, subprocess.TimeoutExpired):
        output_path = wav_output

    print(f"  [TTS] Local narration saved: {output_path}")
    print(f"  [TTS] Duration: ~{duration:.0f}s (estimated from {word_count} words)")
    return output_path


def generate_scene_narrations(
    scenes: list[dict],
    output_dir: Optional[Path] = None,
    voice: Optional[str] = None,
    rate: Optional[str] = None,
    volume: Optional[str] = None,
) -> list[Path]:
    """
    Generate individual narration files for each scene.
    Returns list of paths to audio files.
    """
    if output_dir is None:
        output_dir = OUTPUT_DIR / "scene_audio"
    output_dir.mkdir(parents=True, exist_ok=True)

    voice = voice or TTS_VOICE
    rate = rate or TTS_RATE
    volume = volume or TTS_VOLUME

    narration_paths = []
    for scene in scenes:
        scene_num = scene["index"] + 1
        scene_path = output_dir / f"scene_{scene_num:02d}.mp3"

        if scene_path.exists():
            print(f"  [TTS] Scene {scene_num} already cached: {scene_path}")
            narration_paths.append(scene_path)
            continue

        print(f"  [TTS] Generating narration for Scene {scene_num}: {scene['title'][:40]}...")
        path = generate_narration(
            text=scene["narration"],
            output_path=scene_path,
            voice=voice,
            rate=rate,
            volume=volume
        )
        narration_paths.append(path)

    return narration_paths


def concatenate_audio(input_files: list[Path], output_path: Path) -> Path:
    """
    Concatenate multiple audio files into one.
    Uses ffmpeg concat demuxer.
    """
    if not input_files:
        raise ValueError("No input files provided")

    if len(input_files) == 1:
        import shutil
        shutil.copy2(str(input_files[0]), str(output_path))
        return output_path

    # Write a concat file list for ffmpeg
    concat_file = output_path.parent / "concat_list.txt"
    with open(concat_file, "w") as f:
        for path in input_files:
            f.write(f"file '{path}'\n")

    try:
        subprocess.run(
            ["ffmpeg", "-y", "-f", "concat", "-safe", "0",
             "-i", str(concat_file), "-c:a", "libmp3lame", "-b:a", "192k",
             str(output_path)],
            capture_output=True, check=True, timeout=300
        )
        return output_path
    except (subprocess.CalledProcessError, FileNotFoundError):
        raise RuntimeError("Cannot concatenate audio files. Ensure ffmpeg is installed.")
