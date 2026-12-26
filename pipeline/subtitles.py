"""
Subtitle Generator
==================
Uses faster-whisper for word-level timestamp extraction from narration audio.
Generates SRT and ASS subtitle files with styling.
"""

import json
import re
from pathlib import Path
from typing import Optional

from pipeline.config import OUTPUT_DIR, WHISPER_MODEL, WHISPER_DEVICE


def transcribe_with_whisper(
    audio_path: Path,
    output_dir: Path = OUTPUT_DIR,
    model_size: str = WHISPER_MODEL,
    device: str = WHISPER_DEVICE,
) -> dict:
    """
    Transcribe audio using faster-whisper with word-level timestamps.

    Returns:
        {
            "text": "full transcript",
            "segments": [{"start": 0.0, "end": 2.5, "text": "...", "words": [...]}],
            "words": [{"word": "hello", "start": 0.0, "end": 0.3, "probability": 0.95}]
        }
    """
    print(f"  [WHISPER] Transcribing {audio_path.name} with model={model_size}, device={device}")

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print("  [WHISPER] faster-whisper not installed. Install with: pip install faster-whisper")
        return _fallback_transcription(audio_path, output_dir)

    model = WhisperModel(model_size, device=device, compute_type="int8" if device == "cpu" else "float16")

    segments_gen, info = model.transcribe(
        str(audio_path),
        beam_size=5,
        word_timestamps=True,
        language="en"
    )

    all_words = []
    segments = []

    for segment in segments_gen:
        seg_data = {
            "start": segment.start,
            "end": segment.end,
            "text": segment.text.strip(),
            "words": []
        }
        if segment.words:
            for word in segment.words:
                w = {
                    "word": word.word.strip(),
                    "start": word.start,
                    "end": word.end,
                    "probability": round(word.probability, 3)
                }
                seg_data["words"].append(w)
                all_words.append(w)

        segments.append(seg_data)

    result = {
        "text": " ".join(s["text"] for s in segments),
        "segments": segments,
        "words": all_words,
        "language": info.language,
        "duration": info.duration
    }

    # Save transcript
    _save_transcript(result, output_dir)

    print(f"  [WHISPER] Transcription complete: {len(all_words)} words, {info.duration:.1f}s audio")
    return result


def _fallback_transcription(audio_path: Path, output_dir: Path) -> dict:
    """
    Fallback transcription when faster-whisper is not available.
    Estimates timing based on the narration text and audio duration.
    Looks for the original script to generate approximate segment boundaries.
    """
    print("  [WHISPER] Using fallback timing estimation")

    # Try to get audio duration
    duration = _get_audio_duration(audio_path)

    # Try to load the script to get text
    script_text = ""
    from pipeline.config import SCRIPTS_DIR
    import glob
    script_files = glob.glob(str(SCRIPTS_DIR / "*.txt"))
    if script_files:
        # Use the first available script for timing estimation
        with open(script_files[0], "r", encoding="utf-8") as f:
            script_text = f.read()

    if not script_text:
        # Minimal fallback
        result = {
            "text": "",
            "segments": [],
            "words": [],
            "language": "en",
            "duration": duration,
            "fallback": True
        }
        return result

    # Parse script into rough paragraphs and distribute across audio duration
    from pipeline.script_loader import parse_script_into_scenes
    scenes = parse_script_into_scenes(script_text)

    segments = []
    words = []
    cumulative_time = 0.0
    full_text_parts = []

    for scene in scenes:
        text = scene["narration"]
        word_list = text.split()
        word_count = len(word_list)
        total_words = sum(len(s["narration"].split()) for s in scenes)

        # Distribute time proportionally to word count
        scene_duration = duration * (word_count / max(total_words, 1))

        segment = {
            "start": cumulative_time,
            "end": cumulative_time + scene_duration,
            "text": text,
            "words": []
        }

        # Create word-level timestamps
        word_dur = scene_duration / max(word_count, 1)
        for i, w in enumerate(word_list):
            word_entry = {
                "word": w,
                "start": cumulative_time + i * word_dur,
                "end": cumulative_time + (i + 1) * word_dur,
                "probability": 0.85
            }
            segment["words"].append(word_entry)
            words.append(word_entry)

        segments.append(segment)
        full_text_parts.append(text)
        cumulative_time += scene_duration

    result = {
        "text": " ".join(full_text_parts),
        "segments": segments,
        "words": words,
        "language": "en",
        "duration": duration,
        "fallback": True
    }

    # Save the transcript
    _save_transcript(result, output_dir)

    return result


def _get_audio_duration(audio_path: Path) -> float:
    """Get audio duration using ffprobe."""
    import subprocess
    try:
        result = subprocess.run(
            ["ffprobe", "-v", "quiet", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path)],
            capture_output=True, text=True, timeout=30
        )
        return float(result.stdout.strip())
    except (subprocess.CalledProcessError, ValueError, FileNotFoundError):
        return 60.0  # Default fallback


def _save_transcript(result: dict, output_dir: Path):
    """Save transcript in multiple formats."""
    output_dir.mkdir(parents=True, exist_ok=True)

    # Save as Markdown with timestamps
    md_path = output_dir / "transcript.md"
    with open(md_path, "w", encoding="utf-8") as f:
        f.write("# Transcript\n\n")
        f.write(f"**Language**: {result.get('language', 'en')}\n")
        f.write(f"**Duration**: {result.get('duration', 0):.1f}s\n")
        f.write(f"**Words**: {len(result.get('words', []))}\n\n")
        f.write("---\n\n")

        for seg in result.get("segments", []):
            start = _format_timestamp(seg["start"])
            end = _format_timestamp(seg["end"])
            f.write(f"**[{start} → {end}]** {seg['text']}\n\n")

            if seg.get("words"):
                f.write("Word-level: ")
                word_strs = []
                for w in seg["words"]:
                    ws = _format_timestamp(w["start"])
                    word_strs.append(f"`{w['word']}`@{ws}")
                f.write(" | ".join(word_strs))
                f.write("\n\n")

    # Save as JSON
    json_path = output_dir / "transcript.json"
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2, ensure_ascii=False)

    print(f"  [WHISPER] Transcript saved: {md_path}")


def generate_srt(transcript: dict, output_path: Optional[Path] = None) -> Path:
    """Generate SRT subtitle file from transcript."""
    if output_path is None:
        output_path = OUTPUT_DIR / "subtitles.srt"

    with open(output_path, "w", encoding="utf-8") as f:
        for i, seg in enumerate(transcript.get("segments", []), 1):
            start = _srt_timestamp(seg["start"])
            end = _srt_timestamp(seg["end"])
            text = seg["text"]

            f.write(f"{i}\n")
            f.write(f"{start} --> {end}\n")
            f.write(f"{text}\n\n")

    return output_path


def generate_ass(
    transcript: dict,
    output_path: Optional[Path] = None,
    style: str = "landscape"
) -> Path:
    """
    Generate ASS subtitle file with styling.

    Styles:
        - landscape: Bottom-center, white with black outline
        - portrait: Center-screen, large kinetic text for Shorts
    """
    if output_path is None:
        if style == "portrait":
            output_path = OUTPUT_DIR / "subtitles_short.ass"
        else:
            output_path = OUTPUT_DIR / "subtitles.ass"

    if style == "portrait":
        # Large centered subtitles for vertical video
        style_def = _ass_style_portrait()
        alignment = 5  # Center
        margin_v = 0
    else:
        # Bottom-center for landscape
        style_def = _ass_style_landscape()
        alignment = 2  # Bottom center
        margin_v = 40

    with open(output_path, "w", encoding="utf-8") as f:
        f.write(_ass_header())
        f.write(style_def)
        f.write("[Events]\n")
        f.write("Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")

        for seg in transcript.get("segments", []):
            start = _ass_timestamp(seg["start"])
            end = _ass_timestamp(seg["end"])
            text = seg["text"].replace("\n", "\\N")

            f.write(f"Dialogue: 0,{start},{end},Default,,0,0,{margin_v},,{{\\an{alignment}}}{text}\n")

    return output_path


def _format_timestamp(seconds: float) -> str:
    """Format seconds to MM:SS.ms"""
    mins = int(seconds // 60)
    secs = seconds % 60
    return f"{mins:02d}:{secs:05.2f}"


def _srt_timestamp(seconds: float) -> str:
    """Format seconds to SRT timestamp: HH:MM:SS,mmm"""
    hours = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    ms = int((seconds % 1) * 1000)
    return f"{hours:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def _ass_timestamp(seconds: float) -> str:
    """Format seconds to ASS timestamp: H:MM:SS.cc"""
    hours = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    cs = int((seconds % 1) * 100)
    return f"{hours}:{mins:02d}:{secs:02d}.{cs:02d}"


def _ass_header() -> str:
    return """[Script Info]
Title: Faceless Documentary Subtitles
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0

"""


def _ass_style_landscape() -> str:
    return """[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Montserrat,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,20,20,40,1

"""


def _ass_style_portrait() -> str:
    return """[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Montserrat,72,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,1,0,1,4,2,5,40,40,0,1

"""


def generate_chapter_markers(transcript: dict, scenes: list[dict]) -> list[dict]:
    """
    Generate chapter markers from scene transitions.
    Returns list of {time, title} for YouTube chapters.
    """
    chapters = []
    cumulative_time = 0.0

    for scene in scenes:
        chapters.append({
            "time": cumulative_time,
            "title": scene["title"]
        })
        # Estimate scene duration from transcript words
        scene_words = len(scene["narration"].split())
        duration = (scene_words / 150) * 60  # 150 WPM
        cumulative_time += duration

    # If we have actual word timestamps, use them
    if transcript.get("words"):
        # Try to align scene boundaries with actual audio positions
        pass

    return chapters
