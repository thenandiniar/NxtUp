"""
YouTube Short Generator — 9:16 Vertical
=========================================
Extracts the first 35–45 seconds (Hook) from the documentary,
center-crops to 9:16, burns large kinetic subtitles, and appends
a 2-second CTA overlay: "Full documentary on channel".
"""

import os
import subprocess
from pathlib import Path
from typing import Optional

from pipeline.config import (
    OUTPUT_DIR, PORTRAIT_WIDTH, PORTRAIT_HEIGHT,
    FPS, SHORT_DURATION_MIN, SHORT_DURATION_MAX, SHORT_CTA_SECONDS
)


def render_short(
    documentary_path: Path,
    transcript: dict,
    scenes: list[dict],
    output_path: Optional[Path] = None,
) -> Path:
    """
    Generate a 9:16 YouTube Short from the documentary.

    Steps:
    1. Determine hook duration (35-45s based on scene boundaries)
    2. Extract and center-crop the visual to 1080×1920
    3. Burn large centered kinetic subtitles
    4. Append 2s CTA overlay
    5. Output as short.mp4

    Args:
        documentary_path: Path to the full 16:9 documentary
        transcript: Word-level transcript data
        scenes: Scene list from script parser
        output_path: Output path (default: output/short.mp4)

    Returns:
        Path to the rendered short
    """
    if output_path is None:
        output_path = OUTPUT_DIR / "short.mp4"

    output_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"\n{'='*60}")
    print(f"  RENDERING: YouTube Short (9:16)")
    print(f"  Format: {PORTRAIT_WIDTH}×{PORTRAIT_HEIGHT} @ {FPS}fps")
    print(f"{'='*60}\n")

    # Determine hook duration
    hook_duration = _calculate_hook_duration(scenes, transcript)
    print(f"  [SHORT] Hook duration: {hook_duration:.1f}s")

    # Generate short-specific subtitle file
    short_subs_path = _generate_short_subtitles(transcript, hook_duration)

    # Try MoviePy approach first, then FFmpeg
    try:
        return _render_short_moviepy(
            documentary_path, transcript, hook_duration,
            short_subs_path, output_path
        )
    except ImportError:
        print("  [SHORT] MoviePy not available, using FFmpeg")
        return _render_short_ffmpeg(
            documentary_path, hook_duration,
            short_subs_path, output_path
        )


def _calculate_hook_duration(scenes: list[dict], transcript: dict) -> float:
    """
    Calculate the ideal hook duration (35-45s).
    Try to end at a scene boundary within the range.
    """
    from pipeline.script_loader import estimate_scene_duration

    cumulative = 0.0
    best_duration = SHORT_DURATION_MIN  # Default minimum

    for scene in scenes:
        scene_dur = estimate_scene_duration(scene["narration"])
        cumulative += scene_dur

        if cumulative >= SHORT_DURATION_MIN:
            best_duration = min(cumulative, SHORT_DURATION_MAX)
            break

    # Ensure within bounds
    best_duration = max(SHORT_DURATION_MIN, min(SHORT_DURATION_MAX, best_duration))
    return best_duration


def _generate_short_subtitles(transcript: dict, max_duration: float) -> Path:
    """
    Generate centered, high-contrast subtitles optimized for vertical viewing.
    Each subtitle shows 2-4 words at a time for kinetic effect.
    """
    from pipeline.subtitles import _ass_timestamp

    output_path = OUTPUT_DIR / "subtitles_short.ass"

    words = transcript.get("words", [])

    # If no word-level timestamps, fall back to segment-level
    if not words:
        segments = transcript.get("segments", [])
        words = []
        for seg in segments:
            seg_words = seg.get("words", [])
            if seg_words:
                words.extend(seg_words)
            else:
                # Distribute words evenly across segment
                seg_text = seg["text"].split()
                seg_dur = seg["end"] - seg["start"]
                word_dur = seg_dur / max(len(seg_text), 1)
                for i, w in enumerate(seg_text):
                    words.append({
                        "word": w,
                        "start": seg["start"] + i * word_dur,
                        "end": seg["start"] + (i + 1) * word_dur,
                        "probability": 0.9
                    })

    with open(output_path, "w", encoding="utf-8") as f:
        f.write(f"""[Script Info]
Title: YouTube Short Subtitles
ScriptType: v4.00+
PlayResX: {PORTRAIT_WIDTH}
PlayResY: {PORTRAIT_HEIGHT}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Impact,80,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,2,0,1,5,3,5,40,40,0,1
Style: Highlight,Impact,80,&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,2,0,1,5,3,5,40,40,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
""")

        # Group words into 2-4 word chunks for kinetic display
        chunk_size = 3
        i = 0
        while i < len(words):
            chunk = words[i:i + chunk_size]
            if not chunk:
                break

            start_time = chunk[0]["start"]
            end_time = chunk[-1]["end"]

            # Skip if beyond hook duration
            if start_time > max_duration:
                break

            # Clamp end time
            end_time = min(end_time, max_duration)

            # Format text with word-by-word highlighting
            text = " ".join(w["word"] for w in chunk).upper()

            # Center alignment (an=5)
            f.write(f"Dialogue: 0,{_ass_timestamp(start_time)},{_ass_timestamp(end_time)},Default,,0,0,0,,{{\\an5}}{text}\n")

            i += chunk_size

    return output_path


def _render_short_moviepy(
    documentary_path: Path,
    transcript: dict,
    hook_duration: float,
    subtitles_path: Path,
    output_path: Path,
) -> Path:
    """Render short using MoviePy."""
    from moviepy.editor import (
        VideoFileClip, AudioFileClip, CompositeVideoClip,
        ImageClip, ColorClip, concatenate_videoclips, TextClip
    )
    import numpy as np

    print("  [SHORT] Processing with MoviePy...")

    # Load documentary
    doc = VideoFileClip(str(documentary_path))

    # Extract hook
    hook = doc.subclip(0, min(hook_duration, doc.duration))

    # Center crop to 9:16
    pw, ph = PORTRAIT_WIDTH, PORTRAIT_HEIGHT

    # Calculate crop region (center of frame)
    # Source is 1920x1080, target is 1080x1920
    # We need to take the center 1080px width, then scale height
    target_aspect = pw / ph  # 0.5625
    source_aspect = hook.w / hook.h  # 1.778

    if source_aspect > target_aspect:
        # Source is wider — crop width
        new_w = int(hook.h * target_aspect)
        x_center = hook.w // 2
        cropped = hook.crop(x_center=x_center, width=new_w, height=hook.h)
    else:
        # Source is taller — crop height
        new_h = int(hook.w / target_aspect)
        y_center = hook.h // 2
        cropped = hook.crop(y_center=y_center, width=hook.w, height=new_h)

    # Resize to exact portrait dimensions
    cropped = cropped.resize((pw, ph))

    # Burn subtitles
    # (MoviePy subtitle rendering is limited, use FFmpeg post-processing)
    temp_path = OUTPUT_DIR / "short_temp.mp4"
    cropped.write_videofile(
        str(temp_path),
        fps=FPS,
        codec="libx264",
        audio_codec="aac",
        preset="medium",
        threads=4,
        logger="bar"
    )

    doc.close()

    # Burn subtitles and add CTA using FFmpeg
    _add_subtitles_and_cta(temp_path, subtitles_path, output_path, hook_duration)

    if temp_path.exists():
        temp_path.unlink()

    print(f"  [SHORT] ✓ YouTube Short rendered: {output_path}")
    return output_path


def _render_short_ffmpeg(
    documentary_path: Path,
    hook_duration: float,
    subtitles_path: Path,
    output_path: Path,
) -> Path:
    """Render short using pure FFmpeg."""
    print("  [SHORT] Processing with FFmpeg...")

    temp_path = OUTPUT_DIR / "short_temp.mp4"

    # Step 1: Extract hook and center-crop to 9:16
    # Source 1920x1080 → target 1080x1920
    # Take center 607px width (1080 * 1080/1920 ≈ 607) → scale up to 1080
    # Actually: crop height first, then width
    # For center crop from 16:9 to 9:16:
    # Take 608px from center of width → scale to 1080 wide
    # Take full 1080 height → scale to 1920 tall

    crop_w = int(PORTRAIT_WIDTH * 1080 / PORTRAIT_HEIGHT)  # ~607
    crop_w = min(crop_w, 1920)

    # Crop center of 16:9 frame
    # Then pad/scale to 9:16
    subprocess.run([
        "ffmpeg", "-y",
        "-i", str(documentary_path),
        "-t", str(hook_duration),
        "-vf", (
            f"crop={crop_w}:1080:(iw-{crop_w})/2:0,"
            f"scale={PORTRAIT_WIDTH}:{PORTRAIT_HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={PORTRAIT_WIDTH}:{PORTRAIT_HEIGHT}"
        ),
        "-c:v", "libx264", "-preset", "medium", "-crf", "23",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(temp_path)
    ], capture_output=True, check=True, timeout=600)

    # Step 2: Add subtitles and CTA
    _add_subtitles_and_cta(temp_path, subtitles_path, output_path, hook_duration)

    if temp_path.exists():
        temp_path.unlink()

    print(f"  [SHORT] ✓ YouTube Short rendered: {output_path}")
    return output_path


def _add_subtitles_and_cta(
    input_path: Path,
    subtitles_path: Path,
    output_path: Path,
    hook_duration: float,
):
    """Burn subtitles and append CTA overlay."""

    # Create CTA overlay image
    cta_path = OUTPUT_DIR / "cta_overlay.png"
    _generate_cta_image(cta_path)

    # Burn subtitles
    sub_arg = ""
    if subtitles_path.exists():
        sub_escaped = str(subtitles_path).replace("'", "\\'").replace(":", "\\:")
        sub_arg = f"ass='{sub_escaped}'"

    # Calculate total duration including CTA
    total_duration = hook_duration + SHORT_CTA_SECONDS

    # Build FFmpeg command
    cmd = [
        "ffmpeg", "-y",
        "-i", str(input_path),
        "-loop", "1", "-t", str(SHORT_CTA_SECONDS), "-i", str(cta_path),
    ]

    filter_parts = []
    if sub_arg:
        filter_parts.append(f"[0:v]{sub_arg}[subtitled]")
        video_input = "[subtitled]"
    else:
        video_input = "0:v"

    # Scale CTA to match video dimensions
    filter_parts.append(
        f"[1:v]scale={PORTRAIT_WIDTH}:{PORTRAIT_HEIGHT}[cta]"
    )

    # Concatenate video + CTA
    filter_parts.append(
        f"{video_input}[cta]concat=n=2:v=1:a=0[outv]"
    )

    filter_str = ";".join(filter_parts)

    cmd.extend([
        "-filter_complex", filter_str,
        "-map", "[outv]", "-map", "0:a",
        "-c:v", "libx264", "-preset", "medium", "-crf", "23",
        "-c:a", "aac", "-b:a", "192k",
        "-t", str(total_duration),
        "-movflags", "+faststart",
        str(output_path)
    ])

    try:
        subprocess.run(cmd, capture_output=True, check=True, timeout=600)
    except subprocess.CalledProcessError:
        # Retry without subtitles
        print("  [SHORT] Retrying without subtitle burn-in...")
        cmd_fallback = [
            "ffmpeg", "-y",
            "-i", str(input_path),
            "-loop", "1", "-t", str(SHORT_CTA_SECONDS), "-i", str(cta_path),
            "-filter_complex",
            f"[1:v]scale={PORTRAIT_WIDTH}:{PORTRAIT_HEIGHT}[cta];"
            f"0:v[cta]concat=n=2:v=1:a=0[outv]",
            "-map", "[outv]", "-map", "0:a",
            "-c:v", "libx264", "-preset", "medium", "-crf", "23",
            "-c:a", "aac", "-b:a", "192k",
            "-t", str(total_duration),
            "-movflags", "+faststart",
            str(output_path)
        ]
        subprocess.run(cmd_fallback, capture_output=True, check=True, timeout=600)

    # Cleanup CTA
    if cta_path.exists():
        cta_path.unlink()


def _generate_cta_image(output_path: Path):
    """Generate the CTA overlay image."""
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (PORTRAIT_WIDTH, PORTRAIT_HEIGHT), (15, 15, 15))
    draw = ImageDraw.Draw(img)

    # Dark gradient background
    for y in range(PORTRAIT_HEIGHT):
        brightness = int(25 * (1 - abs(y - PORTRAIT_HEIGHT // 2) / (PORTRAIT_HEIGHT // 2)))
        draw.line([(0, y), (PORTRAIT_WIDTH, y)], fill=(brightness, brightness, brightness + 5))

    # Gold accent line
    accent_y = PORTRAIT_HEIGHT // 2 - 100
    draw.rectangle(
        [(PORTRAIT_WIDTH // 4, accent_y), (3 * PORTRAIT_WIDTH // 4, accent_y + 4)],
        fill=(200, 160, 60)
    )

    # CTA text
    try:
        font_large = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 72)
        font_small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 36)
    except (OSError, IOError):
        font_large = ImageFont.load_default()
        font_small = ImageFont.load_default()

    # Main CTA
    cta_text = "Full documentary"
    cta_text2 = "on channel"
    arrow = "▶"

    for text, y_offset, font in [
        (cta_text, PORTRAIT_HEIGHT // 2 - 30, font_large),
        (cta_text2, PORTRAIT_HEIGHT // 2 + 60, font_large),
        (f"SUBSCRIBE {arrow}", PORTRAIT_HEIGHT // 2 + 180, font_small),
    ]:
        bbox = draw.textbbox((0, 0), text, font=font)
        x = (PORTRAIT_WIDTH - (bbox[2] - bbox[0])) // 2
        # Shadow
        draw.text((x + 2, y_offset + 2), text, font=font, fill=(0, 0, 0))
        draw.text((x, y_offset), text, font=font, fill=(255, 255, 255))

    img.save(str(output_path), "PNG")
