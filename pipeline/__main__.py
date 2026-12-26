"""
Pipeline CLI Entry Point
=========================
Usage:
    python -m pipeline --day 1
    python -m pipeline --script path/to/script.txt --title "My Title"
    python -m pipeline --day 3 --music path/to/music.mp3
    python -m pipeline --day 1 --no-broll --no-subtitles
"""

import argparse
import json
import sys
import time
from pathlib import Path

from pipeline.config import (
    OUTPUT_DIR, print_config, has_pexels_key,
    LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT, PORTRAIT_WIDTH, PORTRAIT_HEIGHT, FPS,
    GEMINI_API_KEY
)
from pipeline.script_loader import (
    load_script_for_day, load_script_from_file,
    get_day_info, parse_script_into_scenes,
    estimate_scene_duration, get_total_duration
)
from pipeline.broll import get_all_broll
from pipeline.audio import get_background_music
from pipeline.tts import generate_narration, concatenate_audio
from pipeline.subtitles import (
    transcribe_with_whisper, generate_srt, generate_ass
)
from pipeline.renderer import render_documentary
from pipeline.short import render_short
from pipeline.metadata import generate_metadata
from pipeline.gemini_enhancer import (
    is_gemini_available, generate_script_from_topic,
    enhance_script, generate_metadata as generate_metadata_with_gemini
)


def main():
    parser = argparse.ArgumentParser(
        description="Faceless Documentary Pipeline — Generate 16:9 docs and 9:16 Shorts",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python -m pipeline --day 1              # Render Day 1 (Blockbuster)
  python -m pipeline --day 3 --music bg.mp3  # Custom music
  python -m pipeline --script custom.txt --title "My Doc"
  python -m pipeline --day 1 --force-fallback  # Skip online B-roll
  python -m pipeline --list               # List all calendar days
        """
    )

    # Input source (mutually exclusive)
    input_group = parser.add_mutually_exclusive_group(required=True)
    input_group.add_argument("--day", type=int, help="Day number from calendar.json (1-36)")
    input_group.add_argument("--script", type=str, help="Path to a custom script file")
    input_group.add_argument("--list", action="store_true", help="List all calendar days")
    input_group.add_argument("--topic", type=str, help="Generate script from topic using Gemini (free)")

    # Options
    parser.add_argument("--title", type=str, help="Override title (required with --script)")
    parser.add_argument("--music", type=str, help="Path to background music file")
    parser.add_argument("--voice", type=str, help="TTS voice name (default: en-US-ChristopherNeural)")
    parser.add_argument("--whisper-model", type=str, help="Whisper model size (tiny/base/small/medium/large)")
    parser.add_argument("--force-fallback", action="store_true", help="Skip online B-roll, use Ken Burns only")
    parser.add_argument("--no-subtitles", action="store_true", help="Skip subtitle generation")
    parser.add_argument("--no-short", action="store_true", help="Skip YouTube Short generation")
    parser.add_argument("--enhance", action="store_true", help="Use Gemini to polish the script before rendering")
    parser.add_argument("--output", type=str, help="Custom output directory")

    args = parser.parse_args()

    # Handle --list
    if args.list:
        _list_calendar()
        return

    start_time = time.time()

    # Override output directory
    if args.output:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print()
    print("╔══════════════════════════════════════════════════════════╗")
    print("║        FACELESS DOCUMENTARY PIPELINE v1.0.0            ║")
    print("║   16:9 Documentary + 9:16 YouTube Short + Metadata     ║")
    print("╚══════════════════════════════════════════════════════════╝")
    print()

    print_config()

    # ─── Step 1: Load / Generate script ───────────────────────
    print("─" * 60)
    print("  STEP 1: Preparing script...")
    print("─" * 60)

    script_text = ""
    title = ""
    day_info = {"day": 0, "title": "", "hook": "", "topic": "", "keywords": ""}

    if args.topic:
        # Generate script from topic using Gemini
        print(f"  Topic: {args.topic}")
        print(f"  [GEMINI] Generating documentary script...")
        title = args.title or args.topic
        hook = ""  # Could be derived from calendar
        script_text = generate_script_from_topic(
            topic=args.topic,
            hook=hook,
            num_scenes=6,
            word_count=1200,
        )
        if not script_text:
            print("  [ERROR] Gemini script generation failed. Set GEMINI_API_KEY in .env")
            sys.exit(1)
        day_info = {
            "day": 0,
            "title": title,
            "hook": "",
            "topic": args.topic,
            "keywords": args.topic,
            "filename": f"generated_{args.topic.replace(' ', '_')}.txt"
        }
        print(f"  Title: {title}")
    elif args.day:
        day_info = get_day_info(args.day)
        script_text = load_script_for_day(args.day)
        title = day_info.get("title") or day_info.get("Title", f"Day {args.day} Documentary")
        print(f"  Day: {args.day}")
        print(f"  Title: {title}")
    else:
        script_text = load_script_from_file(args.script)
        title = args.title or "Custom Documentary"
        day_info = {
            "day": 0,
            "title": title,
            "hook": title,
            "topic": title,
            "keywords": "",
            "filename": Path(args.script).name
        }
        print(f"  Custom script: {args.script}")
        print(f"  Title: {title}")

    # Optional: Enhance script with Gemini
    if args.enhance and script_text:
        if is_gemini_available():
            print(f"  [GEMINI] Enhancing script with AI...")
            script_text = enhance_script(script_text)
        else:
            print(f"  [WARN] --enhance requested but GEMINI_API_KEY not set. Skipping.")

    # Parse into scenes
    scenes = parse_script_into_scenes(script_text)
    total_duration = get_total_duration(scenes)
    print(f"  Scenes: {len(scenes)}")
    print(f"  Estimated duration: {total_duration / 60:.1f} minutes")
    print()

    for scene in scenes:
        dur = estimate_scene_duration(scene["narration"])
        print(f"    [{scene['index'] + 1:2d}] {scene['title'][:40]:<40s} ({dur:.0f}s)")
    print()

    # ─── Step 2: Generate narration (TTS) ─────────────────────
    print("─" * 60)
    print("  STEP 2: Generating narration...")
    print("─" * 60)

    full_narration_text = "\n\n".join(s["narration"] for s in scenes)
    narration_path = OUTPUT_DIR / "narration.mp3"

    voice = args.voice if args.voice else None  # Use config default if not specified
    narration_path = generate_narration(
        text=full_narration_text,
        output_path=narration_path,
        voice=voice,
    )
    print()

    # ─── Step 3: Transcribe for word-level timestamps ─────────
    print("─" * 60)
    print("  STEP 3: Transcribing narration (word-level timestamps)...")
    print("─" * 60)

    whisper_model = args.whisper_model or "base"
    transcript = transcribe_with_whisper(
        narration_path,
        OUTPUT_DIR,
        model_size=whisper_model,
    )
    print()

    # ─── Step 4: Generate subtitles ───────────────────────────
    print("─" * 60)
    print("  STEP 4: Generating subtitles...")
    print("─" * 60)

    srt_path = OUTPUT_DIR / "subtitles.srt"
    ass_path = OUTPUT_DIR / "subtitles.ass"

    if not args.no_subtitles:
        srt_path = generate_srt(transcript, srt_path)
        ass_path = generate_ass(transcript, ass_path, style="landscape")
        print(f"  SRT: {srt_path}")
        print(f"  ASS: {ass_path}")
    else:
        print("  Subtitles skipped (--no-subtitles)")
    print()

    # ─── Step 5: Get B-roll ───────────────────────────────────
    print("─" * 60)
    print("  STEP 5: Fetching B-roll footage...")
    print("─" * 60)

    broll_clips = get_all_broll(scenes, force_fallback=args.force_fallback)
    print(f"  ✓ Got B-roll for {len(broll_clips)} scenes")
    print()

    # ─── Step 6: Get background music ─────────────────────────
    print("─" * 60)
    print("  STEP 6: Preparing background music...")
    print("─" * 60)

    music_path = get_background_music(
        custom_path=args.music,
        min_duration=total_duration
    )
    print()

    # ─── Step 7: Render documentary (16:9) ────────────────────
    print("─" * 60)
    print("  STEP 7: Rendering 16:9 documentary...")
    print("─" * 60)

    documentary_path = render_documentary(
        narration_path=narration_path,
        broll_clips=broll_clips,
        subtitles_path=ass_path if not args.no_subtitles else OUTPUT_DIR / "nonexistent.ass",
        music_path=music_path,
        transcript=transcript,
        output_path=OUTPUT_DIR / "documentary.mp4",
        title=title,
        scenes=scenes,
    )
    print()

    # ─── Step 8: Render YouTube Short (9:16) ──────────────────
    if not args.no_short:
        print("─" * 60)
        print("  STEP 8: Rendering 9:16 YouTube Short...")
        print("─" * 60)

        short_path = render_short(
            documentary_path=documentary_path,
            transcript=transcript,
            scenes=scenes,
            output_path=OUTPUT_DIR / "short.mp4",
        )
        print()

    # ─── Step 9: Generate metadata ────────────────────────────
    print("─" * 60)
    print("  STEP 9: Generating YouTube metadata...")
    print("─" * 60)

    metadata_path = generate_metadata(
        day_info=day_info,
        transcript=transcript,
        scenes=scenes,
        output_path=OUTPUT_DIR / "metadata.txt",
    )
    print()

    # ─── Summary ──────────────────────────────────────────────
    elapsed = time.time() - start_time
    minutes = int(elapsed // 60)
    seconds = int(elapsed % 60)

    print()
    print("╔══════════════════════════════════════════════════════════╗")
    print("║                  PIPELINE COMPLETE                       ║")
    print("╠══════════════════════════════════════════════════════════╣")
    print(f"║  Title:    {title[:46]:<46s} ║")
    print(f"║  Duration: {total_duration / 60:.1f} minutes{' ' * (36 - len(f'{total_duration/60:.1f} minutes'))}║")
    print(f"║  Time:     {minutes}m {seconds}s{' ' * (38 - len(f'{minutes}m {seconds}s'))}║")
    print("╠══════════════════════════════════════════════════════════╣")
    print("║  Output files:                                           ║")

    output_files = [
        ("documentary.mp4", "16:9 Full documentary"),
        ("short.mp4", "9:16 YouTube Short"),
        ("transcript.md", "Word-level transcript"),
        ("metadata.txt", "YouTube upload metadata"),
        ("subtitles.srt", "SRT subtitles"),
        ("subtitles.ass", "ASS styled subtitles"),
    ]

    for fname, desc in output_files:
        fpath = OUTPUT_DIR / fname
        status = "✓" if fpath.exists() else "✗"
        line = f"║  [{status}] {fname:<20s} {desc:<25s}  ║"
        print(line)

    print("╚══════════════════════════════════════════════════════════╝")
    print()


def _list_calendar():
    """Print the content calendar."""
    from pipeline.script_loader import load_calendar

    calendar = load_calendar()
    print()
    print("╔══════════════════════════════════════════════════════════════════╗")
    print("║                    36-DAY CONTENT CALENDAR                       ║")
    print("╠══════════════════════════════════════════════════════════════════╣")
    print("║  Day  │ Title                                      │ Status     ║")
    print("╠═══════╪════════════════════════════════════════════╪════════════╣")

    for entry in calendar:
        day = entry.get("day") or entry.get("Day", "?")
        title = entry.get("title") or entry.get("Title", "Untitled")
        filename = entry.get("filename") or entry.get("Filename", "")

        # Check if script exists
        script_exists = ""
        if filename:
            from pipeline.config import SCRIPTS_DIR
            if (SCRIPTS_DIR / filename).exists():
                script_exists = "✓ Script"
            else:
                script_exists = "✗ Missing"
        else:
            script_exists = "— No file"

        line = f"║  {day:>3}  │ {title[:40]:<40s} │ {script_exists:<10s} ║"
        print(line)

    print("╚══════════════════════════════════════════════════════════════════╝")
    print()
    print("  Run: python -m pipeline --day [N]    to render any day")
    print()


if __name__ == "__main__":
    main()
