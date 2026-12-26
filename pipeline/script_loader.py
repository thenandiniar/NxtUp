"""
Script Loader
=============
Loads scripts from calendar.json or from individual script files.
Parses script sections into scenes for the rendering pipeline.
"""

import json
import re
import sys
from pathlib import Path
from typing import Optional

from pipeline.config import CALENDAR_FILE, SCRIPTS_DIR


def load_calendar() -> list[dict]:
    """Load the full content calendar from calendar.json."""
    if not CALENDAR_FILE.exists():
        print(f"[ERROR] Calendar file not found: {CALENDAR_FILE}")
        sys.exit(1)
    with open(CALENDAR_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)
    return data.get("days", data) if isinstance(data, dict) else data


def get_day_info(day: int) -> dict:
    """Get calendar entry for a specific day."""
    calendar = load_calendar()
    for entry in calendar:
        if entry.get("day") == day or entry.get("Day") == day:
            return entry
    print(f"[ERROR] Day {day} not found in calendar.json")
    sys.exit(1)


def load_script_for_day(day: int) -> str:
    """Load the script text for a given day number."""
    day_info = get_day_info(day)

    # Try to find the script file
    # Check calendar entry for filename first
    filename = day_info.get("filename") or day_info.get("Filename", "")
    if filename:
        script_path = SCRIPTS_DIR / filename
        if script_path.exists():
            return script_path.read_text(encoding="utf-8")

    # Try conventional naming: day_XX_slug.txt
    slug = day_info.get("slug") or day_info.get("Slug", "")
    if slug:
        script_path = SCRIPTS_DIR / f"day_{day:02d}_{slug}.txt"
        if script_path.exists():
            return script_path.read_text(encoding="utf-8")

    # Try day_XX.txt
    script_path = SCRIPTS_DIR / f"day_{day:02d}.txt"
    if script_path.exists():
        return script_path.read_text(encoding="utf-8")

    print(f"[ERROR] No script file found for Day {day}")
    print(f"  Expected: scripts/day_{day:02d}_*.txt")
    sys.exit(1)


def load_script_from_file(filepath: str) -> str:
    """Load a script from a custom file path."""
    path = Path(filepath)
    if not path.exists():
        print(f"[ERROR] Script file not found: {filepath}")
        sys.exit(1)
    return path.read_text(encoding="utf-8")


def parse_script_into_scenes(script_text: str) -> list[dict]:
    """
    Parse a script into scenes.

    Recognized section markers:
        [HOOK], [SCENE 1: TITLE], [SCENE 2], [ACT 1], [OUTRO], etc.
        --- separators
        Blank-line separated paragraphs as fallback

    Returns list of dicts: {index, title, narration}
    """
    lines = script_text.strip().split("\n")
    scenes = []
    current_title = None
    current_lines = []

    # Pattern for [HOOK], [OUTRO], [INTRODUCTION], etc. (no number, no subtitle)
    simple_label = re.compile(
        r"^\s*\[\s*(HOOK|OUTRO|INTRODUCTION|OPENING|CLOSING|CTA)\s*\]\s*$", re.I
    )

    # Pattern for [SCENE N: TITLE], [SCENE N], [ACT N: TITLE], etc.
    numbered_scene = re.compile(
        r"^\s*\[\s*(?:SCENE|ACT|CHAPTER|PART)\s+(\d+)\s*(?:[:\-]\s*(.+?))?\s*\]\s*$", re.I
    )

    # Separator
    separator = re.compile(r"^\s*-{3,}\s*$")

    for line in lines:
        stripped = line.strip()

        # Check for simple labels [HOOK], [OUTRO], etc.
        match_simple = simple_label.match(stripped)
        if match_simple:
            # Save current scene
            if current_lines:
                scenes.append({
                    "index": len(scenes),
                    "title": current_title or f"Scene {len(scenes) + 1}",
                    "narration": " ".join(current_lines)
                })
            label = match_simple.group(1).upper()
            if label == "HOOK":
                current_title = "The Hook"
            elif label == "OUTRO":
                current_title = "Outro"
            else:
                current_title = label.capitalize()
            current_lines = []
            continue

        # Check for numbered scenes [SCENE N: TITLE]
        match_numbered = numbered_scene.match(stripped)
        if match_numbered:
            # Save current scene
            if current_lines:
                scenes.append({
                    "index": len(scenes),
                    "title": current_title or f"Scene {len(scenes) + 1}",
                    "narration": " ".join(current_lines)
                })
            num = match_numbered.group(1)
            subtitle = (match_numbered.group(2) or "").strip()
            if subtitle:
                current_title = subtitle
            else:
                current_title = f"Scene {num}"
            current_lines = []
            continue

        # Check for separator
        if separator.match(stripped):
            if current_lines:
                scenes.append({
                    "index": len(scenes),
                    "title": current_title or f"Scene {len(scenes) + 1}",
                    "narration": " ".join(current_lines)
                })
                current_title = None
                current_lines = []
            continue

        # Regular content line
        if stripped:
            current_lines.append(stripped)

    # Don't forget the last scene
    if current_lines:
        scenes.append({
            "index": len(scenes),
            "title": current_title or f"Scene {len(scenes) + 1}",
            "narration": " ".join(current_lines)
        })

    # If no scene markers were found, split by double-newline (paragraphs)
    if not scenes:
        paragraphs = [p.strip() for p in script_text.split("\n\n") if p.strip()]
        for i, para in enumerate(paragraphs):
            scenes.append({
                "index": i,
                "title": f"Scene {i + 1}",
                "narration": para.replace("\n", " ")
            })

    return scenes


def estimate_scene_duration(narration: str, words_per_minute: int = 150) -> float:
    """Estimate duration of a scene based on word count."""
    word_count = len(narration.split())
    return max(2.0, (word_count / words_per_minute) * 60)


def get_total_duration(scenes: list[dict]) -> float:
    """Sum estimated durations for all scenes."""
    return sum(estimate_scene_duration(s["narration"]) for s in scenes)
