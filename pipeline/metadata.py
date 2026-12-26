"""
YouTube Metadata Generator
===========================
Generates upload-ready metadata for both documentary and Short:
- Title, description with chapters, tags, hashtags
- Separate Shorts metadata
"""

import json
from datetime import datetime
from pathlib import Path
from typing import Optional

from pipeline.config import OUTPUT_DIR, CALENDAR_FILE
from pipeline.script_loader import load_calendar, get_day_info


def generate_metadata(
    day_info: dict,
    transcript: dict,
    scenes: list[dict],
    output_path: Optional[Path] = None,
) -> Path:
    """
    Generate upload-ready YouTube metadata.

    Args:
        day_info: Calendar entry for this day
        transcript: Word-level transcript data
        scenes: Parsed scene list
        output_path: Output path (default: output/metadata.txt)

    Returns:
        Path to the metadata file
    """
    if output_path is None:
        output_path = OUTPUT_DIR / "metadata.txt"

    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Extract info from calendar
    title = day_info.get("title") or day_info.get("Title", "Documentary")
    hook = day_info.get("hook") or day_info.get("Hook", "")
    topic = day_info.get("topic") or day_info.get("Topic", "")
    keywords = day_info.get("keywords") or day_info.get("Target Keywords", "")
    day_num = day_info.get("day") or day_info.get("Day", 0)

    # Generate chapters from scenes
    chapters = _generate_chapters(scenes, transcript)

    # Generate tags
    tags = _generate_tags(keywords, topic, title)
    hashtags = _generate_hashtags(keywords, topic)

    # Shorts-specific metadata
    short_title = _generate_short_title(title, hook)
    short_tags = _generate_short_tags(keywords, topic)

    with open(output_path, "w", encoding="utf-8") as f:
        f.write("=" * 60 + "\n")
        f.write("  YOUTUBE UPLOAD METADATA\n")
        f.write(f"  Day {day_num}: {title}\n")
        f.write(f"  Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")
        f.write("=" * 60 + "\n\n")

        # ─── DOCUMENTARY ───────────────────────────────────────
        f.write("━" * 60 + "\n")
        f.write("  DOCUMENTARY (16:9 — output/documentary.mp4)\n")
        f.write("━" * 60 + "\n\n")

        f.write("TITLE:\n")
        f.write(f"  {title}\n\n")

        f.write("DESCRIPTION:\n")
        f.write(f"  {hook}\n\n")

        f.write(f"  In this documentary, we explore the rise and fall of {topic}. "
                f"This is the story of ambition, innovation, and the forces that "
                f"reshaped an industry forever.\n\n")

        f.write("CHAPTERS:\n")
        for ch in chapters:
            timestamp = _seconds_to_youtube_time(ch["time"])
            f.write(f"  {timestamp} {ch['title']}\n")
        f.write("\n")

        f.write("SOURCES:\n")
        f.write("  All footage sourced from public domain and royalty-free libraries.\n")
        f.write("  Historical information compiled from verified public records.\n\n")

        f.write("TAGS:\n")
        f.write(f"  {', '.join(tags)}\n\n")

        f.write("HASHTAGS:\n")
        f.write(f"  {' '.join(hashtags)}\n\n")

        # ─── YOUTUBE SHORT ─────────────────────────────────────
        f.write("━" * 60 + "\n")
        f.write("  YOUTUBE SHORT (9:16 — output/short.mp4)\n")
        f.write("━" * 60 + "\n\n")

        f.write("TITLE:\n")
        f.write(f"  {short_title}\n\n")

        f.write("DESCRIPTION:\n")
        f.write(f"  {hook[:100]}...\n\n")
        f.write(f"  📺 Full documentary on our channel!\n")
        f.write(f"  🔔 Subscribe for daily business documentaries\n\n")

        f.write("TAGS:\n")
        f.write(f"  {', '.join(short_tags)}\n\n")

        f.write("HASHTAGS:\n")
        f.write(f"  {' '.join(hashtags[:5])} #Shorts #YouTubeShorts\n\n")

        # ─── TIMING INFO ────────────────────────────────────────
        f.write("━" * 60 + "\n")
        f.write("  TECHNICAL DETAILS\n")
        f.write("━" * 60 + "\n\n")

        f.write(f"  Documentary: {LANDSCAPE_INFO}\n")
        f.write(f"  Short: {PORTRAIT_INFO}\n")
        total_words = len(transcript.get("words", []))
        duration = transcript.get("duration", 0)
        f.write(f"  Narration: {total_words} words, ~{duration:.0f}s\n")
        f.write(f"  Scenes: {len(scenes)}\n")
        f.write(f"  Chapters: {len(chapters)}\n")

    print(f"  [METADATA] ✓ Metadata saved: {output_path}")
    return output_path


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

LANDSCAPE_INFO = "1920×1080 (Full HD 16:9), H.264, AAC audio"
PORTRAIT_INFO = "1080×1920 (Full HD 9:16), H.264, AAC audio"


def _generate_chapters(scenes: list[dict], transcript: dict) -> list[dict]:
    """Generate chapter markers with timestamps."""
    from pipeline.script_loader import estimate_scene_duration

    chapters = []
    cumulative_time = 0.0

    for scene in scenes:
        chapters.append({
            "time": cumulative_time,
            "title": scene["title"]
        })
        scene_dur = estimate_scene_duration(scene["narration"])
        cumulative_time += scene_dur

    # If we have actual word timestamps, try to refine
    if transcript.get("words"):
        # Use segment boundaries if available
        segments = transcript.get("segments", [])
        if len(segments) >= len(scenes):
            # Map scenes to actual audio positions
            words_per_scene = []
            all_words = transcript["words"]
            words_per_scene_approx = len(all_words) // max(len(scenes), 1)

            cumulative = 0.0
            refined_chapters = []
            for i, scene in enumerate(scenes):
                word_idx = min(i * words_per_scene_approx, len(all_words) - 1)
                if word_idx < len(all_words):
                    t = all_words[word_idx]["start"]
                else:
                    t = cumulative
                refined_chapters.append({"time": t, "title": scene["title"]})
                scene_dur = estimate_scene_duration(scene["narration"])
                cumulative = t + scene_dur
            return refined_chapters

    return chapters


def _seconds_to_youtube_time(seconds: float) -> str:
    """Convert seconds to YouTube chapter format: M:SS or H:MM:SS"""
    seconds = int(seconds)
    if seconds < 3600:
        mins = seconds // 60
        secs = seconds % 60
        return f"{mins}:{secs:02d}"
    else:
        hours = seconds // 3600
        mins = (seconds % 3600) // 60
        secs = seconds % 60
        return f"{hours}:{mins:02d}:{secs:02d}"


def _generate_tags(keywords: str, topic: str, title: str) -> list[str]:
    """Generate YouTube tags."""
    base_tags = [
        "documentary", "business documentary", "company history",
        "rise and fall", "business story", "corporate documentary",
        "faceless documentary", "narrated documentary",
        "business history", "american business",
    ]

    topic_tags = []
    if topic:
        topic_tags = [topic.lower(), f"{topic.lower()} documentary", f"{topic.lower()} story"]

    keyword_tags = []
    if keywords:
        keyword_tags = [k.strip().lower() for k in keywords.split(",") if k.strip()]

    # Deduplicate while preserving order
    seen = set()
    all_tags = []
    for tag in topic_tags + keyword_tags + base_tags:
        if tag.lower() not in seen:
            seen.add(tag.lower())
            all_tags.append(tag)

    return all_tags[:30]  # YouTube allows up to 30 tags (500 chars)


def _generate_hashtags(keywords: str, topic: str) -> list[str]:
    """Generate hashtags for description."""
    tags = ["#Documentary", "#Business", "#BusinessDocumentary"]

    if topic:
        topic_clean = topic.replace(" ", "").replace("'", "")
        tags.append(f"#{topic_clean}")
        tags.append(f"#{topic_clean}Story")

    if keywords:
        for kw in keywords.split(",")[:3]:
            kw_clean = kw.strip().replace(" ", "").replace("'", "")
            if kw_clean:
                tags.append(f"#{kw_clean}")

    tags.extend(["#History", "#Corporate", "#RiseAndFall", "#Narrated"])
    return tags


def _generate_short_title(title: str, hook: str) -> str:
    """Generate a catchy short title."""
    # Extract key phrase from hook (first 50 chars + ...)
    short_hook = hook[:50].rstrip()
    if len(hook) > 50:
        short_hook += "..."

    # Title formats that perform well for Shorts
    return f"{short_hook} 📺 Full doc on channel"


def _generate_short_tags(keywords: str, topic: str) -> list[str]:
    """Generate tags optimized for YouTube Shorts."""
    tags = [
        "shorts", "youtube shorts", "business shorts",
        "documentary shorts", "did you know", "business facts",
        "company history", "viral business",
    ]

    if topic:
        tags.append(f"{topic.lower()} shorts")

    if keywords:
        for kw in keywords.split(",")[:3]:
            tags.append(kw.strip().lower())

    return tags[:20]
