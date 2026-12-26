"""
Video Renderer — 16:9 Documentary
===================================
Assembles narration + B-roll + subtitles + background music into a
full 1920×1080 landscape documentary video using MoviePy + FFmpeg.
"""

import os
import subprocess
import sys
from pathlib import Path
from typing import Optional

from pipeline.config import (
    OUTPUT_DIR, LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT, FPS,
    MUSIC_VOLUME_DB, NARRATION_VOLUME_DB, ASSET_FONTS
)


def render_documentary(
    narration_path: Path,
    broll_clips: list[dict],
    subtitles_path: Path,
    music_path: Path,
    transcript: dict,
    output_path: Optional[Path] = None,
    title: str = "Documentary",
    scenes: list[dict] = None,
) -> Path:
    """
    Render the full 16:9 documentary.

    Strategy:
    - If MoviePy is available, use it for compositing
    - Otherwise, fall back to pure FFmpeg

    Args:
        narration_path: Path to the full narration audio
        broll_clips: List of broll dicts with {path, duration, type}
        subtitles_path: Path to ASS/SRT subtitle file
        music_path: Path to background music
        transcript: Transcription result dict
        output_path: Output video path (default: output/documentary.mp4)
        title: Video title for logging

    Returns:
        Path to the rendered video
    """
    if output_path is None:
        output_path = OUTPUT_DIR / "documentary.mp4"

    output_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"\n{'='*60}")
    print(f"  RENDERING: {title}")
    print(f"  Format: {LANDSCAPE_WIDTH}×{LANDSCAPE_HEIGHT} @ {FPS}fps")
    print(f"{'='*60}\n")

    try:
        return _render_with_moviepy(
            narration_path, broll_clips, subtitles_path,
            music_path, transcript, output_path
        )
    except ImportError:
        print("  [RENDER] MoviePy not available, using FFmpeg-only pipeline")
        return _render_with_ffmpeg(
            narration_path, broll_clips, subtitles_path,
            music_path, transcript, output_path, scenes
        )


def _render_with_moviepy(
    narration_path: Path,
    broll_clips: list[dict],
    subtitles_path: Path,
    music_path: Path,
    transcript: dict,
    output_path: Path,
) -> Path:
    """Render using MoviePy for compositing."""
    from moviepy.editor import (
        AudioFileClip, CompositeAudioClip, CompositeVideoClip,
        ImageClip, VideoFileClip, concatenate_videoclips
    )
    from moviepy.video.fx.all import resize
    import numpy as np
    from PIL import Image

    print("  [RENDER] Building video with MoviePy...")

    video_clips = []
    target_size = (LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT)

    for i, broll in enumerate(broll_clips):
        clip_path = Path(broll.get("path", ""))
        duration = broll.get("duration", 5.0)

        if not clip_path.exists():
            # Create a black placeholder
            print(f"  [RENDER] Warning: B-roll {i+1} not found, using placeholder")
            clip = ImageClip(np.zeros((LANDSCAPE_HEIGHT, LANDSCAPE_WIDTH, 3), dtype=np.uint8))
            clip = clip.set_duration(duration)
        elif broll.get("overlay"):
            # Clip with overlay effect
            overlay_path = broll.get("overlay")
            clip = _load_clip_with_overlay(str(clip_path), str(overlay_path), duration, target_size)
        elif clip_path.suffix in {".mp4", ".mov", ".webm", ".avi"}:
            # Video clip
            clip = VideoFileClip(str(clip_path))
            # Resize to fill frame
            clip = _resize_fill(clip, target_size)
            # Set or trim duration
            if clip.duration > duration:
                clip = clip.subclip(0, duration)
            elif clip.duration < duration:
                clip = clip.loop(duration=duration)
        else:
            # Image — apply Ken Burns effect
            clip = _ken_burns_effect(str(clip_path), target_size, duration)

        video_clips.append(clip)

    if not video_clips:
        raise ValueError("No video clips to compose")

    # Concatenate all video clips
    final_video = concatenate_videoclips(video_clips, method="compose")

    # Match narration duration
    narration_clip = AudioFileClip(str(narration_path))
    target_duration = narration_clip.duration
    print(f"  [RENDER] Target duration: {target_duration:.1f}s (from narration)")

    # Adjust video to match narration length
    if final_video.duration > target_duration:
        final_video = final_video.subclip(0, target_duration)
    elif final_video.duration < target_duration:
        # Loop the last clip to fill
        last_clip = video_clips[-1]
        remaining = target_duration - final_video.duration
        if remaining > 0:
            fill = last_clip.loop(duration=remaining) if hasattr(last_clip, 'loop') else last_clip.set_duration(remaining)
            final_video = concatenate_videoclips([final_video, fill], method="compose")

    # Mix audio: narration + background music
    music_clip = AudioFileClip(str(music_path))
    if music_clip.duration < target_duration:
        music_clip = music_clip.loop(duration=target_duration)
    else:
        music_clip = music_clip.subclip(0, target_duration)

    # Adjust volumes
    narration_audio = narration_clip.volumex(1.0)  # Full volume
    music_audio = music_clip.volumex(0.15)  # 15% volume for background

    final_audio = CompositeAudioClip([narration_audio, music_audio])
    final_video = final_video.set_audio(final_audio)

    # Write output with subtitles burned in
    print(f"  [RENDER] Writing final video to {output_path}...")

    # Try to use ASS subtitles for better styling
    sub_path = str(subtitles_path) if subtitles_path.exists() else None

    if sub_path and sub_path.endswith(".ass"):
        # Burn subtitles using FFmpeg post-processing
        _write_video_then_burn_subs(final_video, sub_path, output_path)
    else:
        final_video.write_videofile(
            str(output_path),
            fps=FPS,
            codec="libx264",
            audio_codec="aac",
            audio_bitrate="192k",
            preset="medium",
            threads=4,
            logger="bar"
        )

    # Cleanup
    final_video.close()
    narration_clip.close()
    music_clip.close()

    print(f"  [RENDER] ✓ Documentary rendered: {output_path}")
    return output_path


def _render_with_ffmpeg(
    narration_path: Path,
    broll_clips: list[dict],
    subtitles_path: Path,
    music_path: Path,
    transcript: dict,
    output_path: Path,
    scenes: list[dict] = None,
) -> Path:
    """Pure FFmpeg rendering pipeline (no MoviePy dependency)."""
    print("  [RENDER] Building video with FFmpeg...")

    # Step 1: Create individual clip segments from images/videos
    clip_files = []
    temp_dir = OUTPUT_DIR / "temp_clips"
    temp_dir.mkdir(parents=True, exist_ok=True)

    for i, broll in enumerate(broll_clips):
        clip_path = Path(broll.get("path", ""))
        duration = broll.get("duration", 5.0)
        clip_out = temp_dir / f"clip_{i:03d}.mp4"

        if not clip_path.exists():
            # Black placeholder
            _ffmpeg_black_clip(clip_out, duration, LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT)
        elif clip_path.suffix in {".mp4", ".mov", ".webm", ".avi"}:
            _ffmpeg_video_to_clip(clip_path, clip_out, duration)
        else:
            # Image with Ken Burns zoom
            overlay = Path(broll["overlay"]) if broll.get("overlay") else None
            _ffmpeg_kenburns_clip(clip_path, clip_out, duration, overlay)

        clip_files.append(clip_out)

    # Step 2: Concatenate clips
    concat_list = temp_dir / "concat.txt"
    with open(concat_list, "w") as f:
        for cf in clip_files:
            f.write(f"file '{cf}'\n")

    concat_video = temp_dir / "concat.mp4"
    subprocess.run([
        "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list),
        "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p",
        str(concat_video)
    ], capture_output=True, check=True, timeout=600)

    # Step 3: Get narration duration
    narration_duration = _get_audio_duration(narration_path)

    # Step 4: Mix narration + music
    mixed_audio = temp_dir / "mixed_audio.mp3"
    subprocess.run([
        "ffmpeg", "-y",
        "-i", str(narration_path),
        "-stream_loop", "-1", "-i", str(music_path),
        "-filter_complex",
        f"[0:a]volume=1.0[narr];[1:a]volume=0.15,atrim=0:{narration_duration}[music];[narr][music]amix=inputs=2:duration=first[out]",
        "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "192k",
        str(mixed_audio)
    ], capture_output=True, check=True, timeout=300)

    # Step 5: Combine video + audio + subtitles
    vf_base = f"scale={LANDSCAPE_WIDTH}:{LANDSCAPE_HEIGHT}:force_original_aspect_ratio=decrease,pad={LANDSCAPE_WIDTH}:{LANDSCAPE_HEIGHT}:(ow-iw)/2:(oh-ih)/2"

    subtitle_filter = ""
    if subtitles_path.exists():
        # Escape Windows path for FFmpeg ASS filter: backslashes become double backslashes, colons escaped
        sub_str = str(subtitles_path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
        if subtitles_path.suffix == ".ass":
            subtitle_filter = f",{vf_base},ass='{sub_str}'"
        else:
            subtitle_filter = f",{vf_base},subtitles='{sub_str}'"

    def _build_cmd(vf: str) -> list:
        return [
            "ffmpeg", "-y",
            "-i", str(concat_video),
            "-i", str(mixed_audio),
            "-t", str(narration_duration),
            "-vf", vf,
            "-c:v", "libx264", "-preset", "medium", "-crf", "23",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest",
            "-movflags", "+faststart",
            str(output_path)
        ]

    # Try with subtitles first — use fontfile parameter for Windows compatibility
    if subtitle_filter:
        # Find a font that exists on Windows
        font_paths = [
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/calibri.ttf",
        ]
        if ASSET_FONTS.exists():
            for f in ASSET_FONTS.glob("*.ttf"):
                font_paths.insert(0, str(f).replace("\\", "/"))

        font_file = None
        for fp in font_paths:
            if Path(fp).exists():
                font_file = fp
                break

        # Build subtitle filter with explicit font
        if font_file and subtitles_path.suffix == ".srt":
            sub_str = str(subtitles_path).replace("\\", "/").replace(":", "\\:")
            font_str = font_file.replace("\\", "/")
            subtitle_filter = f",{vf_base},subtitles='{sub_str}':force_style='FontName=Arial,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,Alignment=2,MarginV=30'"
        elif font_file and subtitles_path.suffix == ".ass":
            sub_str = str(subtitles_path).replace("\\", "/").replace(":", "\\:")
            subtitle_filter = f",{vf_base},ass='{sub_str}'"

        try:
            subprocess.run(_build_cmd(subtitle_filter), capture_output=True, check=True, timeout=900)
            print(f"  [RENDER] Video with subtitles rendered")
            return output_path
        except subprocess.CalledProcessError as e:
            print(f"  [RENDER] Subtitle burn failed (exit {e.returncode}), retrying without subtitles...")

    # Fallback: render without subtitles
    subprocess.run(_build_cmd(vf_base), capture_output=True, check=True, timeout=900)
    print(f"  [RENDER] Video rendered (no subtitle burn)")

    # Cleanup temp files
    import shutil
    shutil.rmtree(temp_dir, ignore_errors=True)

    print(f"  [RENDER] ✓ Documentary rendered: {output_path}")
    return output_path


# ---------------------------------------------------------------------------
# Helper functions
# ---------------------------------------------------------------------------

def _resize_fill(clip, target_size):
    """Resize clip to fill target dimensions, cropping if needed."""
    from moviepy.video.fx.all import resize
    tw, th = target_size
    cw, ch = clip.size

    # Scale to fill
    scale = max(tw / cw, th / ch)
    clip = resize(clip, newsize=(int(cw * scale), int(ch * scale)))

    # Center crop
    if clip.w > tw or clip.h > th:
        x_center = clip.w / 2
        y_center = clip.h / 2
        clip = clip.crop(x_center=x_center, y_center=y_center, width=tw, height=th)

    return clip


def _ken_burns_effect(image_path: str, target_size: tuple, duration: float):
    """Apply Ken Burns (slow zoom/pan) effect to a static image."""
    from moviepy.editor import ImageClip
    from PIL import Image
    import numpy as np

    img = Image.open(image_path).convert("RGB")

    # Resize image larger than target for zoom effect
    tw, th = target_size
    scale = 1.3  # Start zoomed out, zoom in
    big_w, big_h = int(tw * scale), int(th * scale)
    img = img.resize((big_w, big_h), Image.LANCZOS)
    img_array = np.array(img)

    def make_frame(t):
        progress = t / max(duration, 0.001)
        # Slow zoom from edges to center
        zoom = 1.0 + 0.15 * progress  # 0% to 15% zoom
        crop_w = int(tw / zoom)
        crop_h = int(th / zoom)
        x1 = (big_w - crop_w) // 2
        y1 = (big_h - crop_h) // 2
        frame = img_array[y1:y1+crop_h, x1:x1+crop_w]
        # Resize back to target
        pil_frame = Image.fromarray(frame).resize((tw, th), Image.LANCZOS)
        return np.array(pil_frame)

    clip = ImageClip(image_path).set_duration(duration)
    clip = clip.fl(make_frame) if hasattr(clip, 'fl') else clip.transform(lambda get_frame, t: make_frame(t))
    return clip.set_duration(duration)


def _write_video_then_burn_subs(video, subs_path: str, output_path: Path):
    """Write video first, then burn subtitles via FFmpeg."""
    temp_video = output_path.with_suffix(".temp.mp4")
    video.write_videofile(
        str(temp_video),
        fps=FPS,
        codec="libx264",
        audio_codec="aac",
        audio_bitrate="192k",
        preset="medium",
        threads=4,
        logger="bar"
    )

    # Burn subtitles
    sub_escaped = subs_path.replace("'", "\\'").replace(":", "\\:")
    cmd = [
        "ffmpeg", "-y", "-i", str(temp_video),
        "-vf", f"ass='{sub_escaped}'",
        "-c:v", "libx264", "-preset", "medium", "-crf", "23",
        "-c:a", "copy", "-movflags", "+faststart",
        str(output_path)
    ]

    try:
        subprocess.run(cmd, capture_output=True, check=True, timeout=600)
        temp_video.unlink()
    except subprocess.CalledProcessError:
        # If subtitle burn fails, just rename the temp
        import shutil
        shutil.move(str(temp_video), str(output_path))


def _ffmpeg_black_clip(output: Path, duration: float, width: int, height: int):
    """Generate a black video clip."""
    subprocess.run([
        "ffmpeg", "-y", "-f", "lavfi", "-i",
        f"color=c=black:s={width}x{height}:d={duration}:r={FPS}",
        "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p",
        str(output)
    ], capture_output=True, check=True, timeout=60)


def _ffmpeg_video_to_clip(input_path: Path, output: Path, duration: float):
    """Convert/resize a video clip to target specs."""
    subprocess.run([
        "ffmpeg", "-y", "-i", str(input_path),
        "-t", str(duration),
        "-vf", f"scale={LANDSCAPE_WIDTH}:{LANDSCAPE_HEIGHT}:force_original_aspect_ratio=increase,"
               f"crop={LANDSCAPE_WIDTH}:{LANDSCAPE_HEIGHT}",
        "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p",
        "-an", str(output)
    ], capture_output=True, check=True, timeout=120)


def _ffmpeg_kenburns_clip(image_path: Path, output: Path, duration: float, overlay_path: Optional[Path] = None):
    """Create a Ken Burns clip from an image using FFmpeg zoompan."""
    total_frames = int(duration * FPS)
    base_filter = f"scale=2560:-1,zoompan=z='min(zoom+0.0015,1.3)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={total_frames}:s={LANDSCAPE_WIDTH}x{LANDSCAPE_HEIGHT}:fps={FPS}"

    if overlay_path and overlay_path.exists():
        overlay_str = str(overlay_path).replace("\\", "/")
        # Blend overlay on top with reduced opacity for cinematic effect
        filter_complex = (
            f"[0:v]{base_filter}[base];"
            f"[1:v]scale={LANDSCAPE_WIDTH}:{LANDSCAPE_HEIGHT},format=rgba,colorchannelmixer=aa=0.3[overlay];"
            f"[base][overlay]overlay=0:0[out]"
        )
        subprocess.run([
            "ffmpeg", "-y", "-i", str(image_path), "-i", str(overlay_path),
            "-filter_complex", filter_complex,
            "-map", "[out]",
            "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p",
            "-t", str(duration), str(output)
        ], capture_output=True, check=True, timeout=120)
    else:
        subprocess.run([
            "ffmpeg", "-y", "-i", str(image_path),
            "-vf", base_filter,
            "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p",
            "-t", str(duration), str(output)
        ], capture_output=True, check=True, timeout=120)


def _get_audio_duration(audio_path: Path) -> float:
    """Get audio duration using ffprobe."""
    try:
        result = subprocess.run(
            ["ffprobe", "-v", "quiet", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path)],
            capture_output=True, text=True, timeout=30
        )
        return float(result.stdout.strip())
    except (subprocess.CalledProcessError, ValueError, FileNotFoundError):
        return 60.0


def _add_sfx_to_video(video_path: Path, scenes: list[dict], transcript: dict):
    """
    Add SFX at scene transitions: whoosh between scenes, impact at dramatic moments.
    Modifies the video in-place by creating a temp file and replacing.
    """
    from pipeline.audio import get_sfx, generate_transition_sfx

    whoosh_sfx = get_sfx("whoosh")
    impact_sfx = get_sfx("impact")

    if not whoosh_sfx and not impact_sfx:
        # Generate fallback SFX
        whoosh_sfx = generate_transition_sfx(OUTPUT_DIR / "sfx_whoosh.wav", 0.5, "whoosh")
        impact_sfx = generate_transition_sfx(OUTPUT_DIR / "sfx_impact.wav", 0.8, "impact")

    # Calculate scene transition times from transcript
    transition_times = []
    if transcript.get("segments"):
        for i, seg in enumerate(transcript["segments"]):
            if i > 0:  # Skip first scene
                transition_times.append(seg["start"])

    if not transition_times:
        # Fallback: estimate from scene count
        total_dur = _get_audio_duration(video_path)
        num_scenes = len(scenes)
        if num_scenes > 1:
            spacing = total_dur / num_scenes
            transition_times = [spacing * i for i in range(1, num_scenes)]

    if not transition_times:
        return

    # Build FFmpeg command to overlay SFX at transition points
    temp_output = video_path.with_suffix(".temp_sfx.mp4")

    # Build filter: overlay whoosh at each transition, impact at dramatic scenes
    filter_inputs = [f"-i", str(video_path)]
    sfx_inputs = []
    filter_parts = [f"[0:a]"]

    for i, t in enumerate(transition_times):
        sfx_file = whoosh_sfx if whoosh_sfx else impact_sfx
        if not sfx_file:
            continue
        sfx_inputs.extend(["-i", str(sfx_file)])
        # Delay SFX to transition time, reduce volume
        filter_parts.append(f"[{i+1}:a]adelay={int(t*1000)}|{int(t*1000)},volume=0.4[sfx{i}]")
        filter_parts[0] = filter_parts[0] + f"[sfx{i}]"

    if len(sfx_inputs) == 0:
        return

    # Mix all SFX with original audio
    mix_inputs = "".join(filter_parts)
    amix_inputs = len(transition_times) + 1
    filter_complex = ";".join(filter_parts[:-1]) if len(filter_parts) > 2 else filter_parts[0]

    # Simpler approach: use amerge/amix
    cmd = ["ffmpeg", "-y"]
    cmd.extend(["-i", str(video_path)])
    for sfx_file in [whoosh_sfx] * len(transition_times):
        if sfx_file:
            cmd.extend(["-i", str(sfx_file)])

    # Build filter to delay each SFX to its transition point and mix
    filter_str = "[0:a]"
    for i, t in enumerate(transition_times):
        filter_str += f"[{i+1}:a]adelay={int(t*1000)}|{int(t*1000)},volume=0.3,apad[sfx{i}];"
    filter_str = filter_str.rstrip(";")

    # Mix original audio with all delayed SFX
    all_inputs = "[0:a]" + "".join(f"[sfx{i}]" for i in range(len(transition_times)))
    filter_str += f";{all_inputs}amix=inputs={len(transition_times)+1}:duration=first[outa]"

    cmd.extend([
        "-filter_complex", filter_str,
        "-map", "0:v", "-map", "[outa]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-shortest",
        str(temp_output)
    ])

    try:
        subprocess.run(cmd, capture_output=True, check=True, timeout=300)
        temp_output.replace(video_path)
        print(f"  [RENDER] Added {len(transition_times)} transition SFX")
    except subprocess.CalledProcessError:
        if temp_output.exists():
            temp_output.unlink()
        print(f"  [RENDER] SFX overlay failed, keeping original audio")
