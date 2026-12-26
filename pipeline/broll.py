"""
B-Roll Fetcher with Fallbacks
==============================
1. Pexels API (primary) — royalty-free stock footage
2. Wikimedia Commons (secondary) — public domain images
3. Ken Burns animated cards (tertiary) — guaranteed never-fail fallback
   Generates slow zoom/pan over styled dark corporate gradients + typography
"""

import hashlib
import json
import os
import random
import time
import urllib.request
from pathlib import Path
from typing import Optional

import requests
from PIL import Image, ImageDraw, ImageFont

from pipeline.config import (
    ASSETS_DIR, FONTS_DIR, LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT,
    PEXELS_API_KEY, has_pexels_key, OUTPUT_DIR
)

BROLL_CACHE_DIR = ASSETS_DIR / "broll_cache"
BROLL_CACHE_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Color palettes for Ken Burns fallback cards
# ---------------------------------------------------------------------------
THEMES = [
    {"bg": (15, 15, 25), "accent": (200, 160, 60), "text": (240, 240, 240)},     # Gold on dark
    {"bg": (20, 10, 10), "accent": (180, 40, 40), "text": (230, 230, 230)},      # Red on charcoal
    {"bg": (10, 20, 35), "accent": (60, 140, 200), "text": (220, 230, 240)},     # Blue on navy
    {"bg": (10, 15, 10), "accent": (80, 180, 80), "text": (220, 240, 220)},      # Green on dark
    {"bg": (25, 15, 30), "accent": (180, 100, 200), "text": (240, 220, 250)},    # Purple on dark
    {"bg": (30, 25, 15), "accent": (220, 160, 60), "text": (250, 240, 210)},     # Amber on brown
]


def _content_hash(text: str) -> str:
    """Generate a short hash for caching."""
    return hashlib.md5(text.encode()).hexdigest()[:12]


# ---------------------------------------------------------------------------
# Pexels API
# ---------------------------------------------------------------------------

def search_pexels(query: str, count: int = 3) -> list[dict]:
    """
    Search Pexels for stock videos matching the query.
    Returns list of {url, thumbnail, width, height, duration}.
    Falls back to images if no videos found.
    """
    if not has_pexels_key():
        return []

    headers = {"Authorization": PEXELS_API_KEY}
    results = []

    # Try videos first
    try:
        resp = requests.get(
            "https://api.pexels.com/videos/search",
            params={"query": query, "per_page": count, "orientation": "landscape"},
            headers=headers,
            timeout=15
        )
        if resp.status_code == 200:
            data = resp.json()
            for video in data.get("videos", []):
                # Get the best HD file
                files = video.get("video_files", [])
                hd_files = [f for f in files if f.get("quality") == "hd" and f.get("width", 0) >= 1280]
                if hd_files:
                    best = max(hd_files, key=lambda f: f.get("width", 0))
                    results.append({
                        "type": "video",
                        "url": best["link"],
                        "width": best.get("width", 1920),
                        "height": best.get("height", 1080),
                        "duration": video.get("duration", 10),
                        "query": query
                    })
    except (requests.RequestException, KeyError, json.JSONDecodeError) as e:
        print(f"  [PEXELS] Video search failed: {e}")

    # Fallback to images if no videos
    if not results:
        try:
            resp = requests.get(
                "https://api.pexels.com/v1/search",
                params={"query": query, "per_page": count, "orientation": "landscape"},
                headers=headers,
                timeout=15
            )
            if resp.status_code == 200:
                data = resp.json()
                for photo in data.get("photos", []):
                    results.append({
                        "type": "image",
                        "url": photo["src"]["large2x"],
                        "width": photo.get("width", 1920),
                        "height": photo.get("height", 1080),
                        "duration": 5,
                        "query": query
                    })
        except (requests.RequestException, KeyError, json.JSONDecodeError) as e:
            print(f"  [PEXELS] Image search failed: {e}")

    return results


# ---------------------------------------------------------------------------
# Wikimedia Commons fallback
# ---------------------------------------------------------------------------

def search_wikimedia(query: str, count: int = 3) -> list[dict]:
    """Search Wikimedia Commons for public domain images."""
    results = []
    try:
        resp = requests.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "generator": "search",
                "gsrsearch": f"{query} file",
                "gsrnamespace": "6",
                "prop": "imageinfo",
                "iiprop": "url|size|mime",
                "iiurlwidth": "1920",
                "format": "json",
                "gsrlimit": count
            },
            timeout=15
        )
        if resp.status_code == 200:
            data = resp.json()
            pages = data.get("query", {}).get("pages", {})
            for page_id, page in pages.items():
                imageinfo = page.get("imageinfo", [{}])[0]
                mime = imageinfo.get("mime", "")
                if "image" in mime and "svg" not in mime:
                    results.append({
                        "type": "image",
                        "url": imageinfo.get("thumburl", imageinfo.get("url", "")),
                        "width": imageinfo.get("thumbwidth", 1920),
                        "height": imageinfo.get("thumbheight", 1080),
                        "duration": 5,
                        "query": query,
                        "source": "wikimedia"
                    })
    except (requests.RequestException, KeyError, json.JSONDecodeError) as e:
        print(f"  [WIKIMEDIA] Search failed: {e}")

    return results


# ---------------------------------------------------------------------------
# Ken Burns Fallback Card Generator
# ---------------------------------------------------------------------------

def _get_font(size: int) -> ImageFont.FreeTypeFont:
    """Load a font, falling back to default if needed."""
    font_candidates = [
        FONTS_DIR / "Montserrat-Bold.ttf",
        FONTS_DIR / "Arial Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for fp in font_candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(str(fp), size)
            except (OSError, IOError):
                continue
    return ImageFont.load_default()


def _get_font_regular(size: int) -> ImageFont.FreeTypeFont:
    """Load a regular font, falling back to default if needed."""
    font_candidates = [
        FONTS_DIR / "Montserrat-Regular.ttf",
        FONTS_DIR / "Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for fp in font_candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(str(fp), size)
            except (OSError, IOError):
                continue
    return ImageFont.load_default()


def generate_ken_burns_card(
    scene_title: str,
    narration: str,
    scene_index: int,
    width: int = LANDSCAPE_WIDTH,
    height: int = LANDSCAPE_HEIGHT,
) -> Path:
    """
    Generate a styled Ken Burns card (static image) for a scene.
    Dark gradient background with accent typography.
    Returns path to the generated image.
    """
    theme = THEMES[scene_index % len(THEMES)]
    cache_key = _content_hash(f"{scene_title}_{scene_index}")
    output_path = BROLL_CACHE_DIR / f"kenburns_{cache_key}.png"

    if output_path.exists():
        return output_path

    # Create base image with gradient
    img = Image.new("RGB", (width, height), theme["bg"])
    draw = ImageDraw.Draw(img)

    # Draw gradient overlay
    for y in range(height):
        alpha = int(40 * (y / height))
        overlay_color = tuple(min(255, c + alpha) for c in theme["bg"])
        draw.line([(0, y), (width, y)], fill=overlay_color)

    # Draw decorative accent line
    line_y = height // 3
    accent = theme["accent"]
    draw.rectangle([(width // 6, line_y), (width - width // 6, line_y + 3)], fill=accent)

    # Draw scene title
    title_font = _get_font(72)
    # Wrap title text
    words = scene_title.split()
    lines = []
    current_line = ""
    for word in words:
        test = f"{current_line} {word}".strip()
        bbox = draw.textbbox((0, 0), test, font=title_font)
        if bbox[2] - bbox[0] > width * 0.75 and current_line:
            lines.append(current_line)
            current_line = word
        else:
            current_line = test
    if current_line:
        lines.append(current_line)

    # Center the title block
    total_height = sum(
        draw.textbbox((0, 0), line, font=title_font)[3] - draw.textbbox((0, 0), line, font=title_font)[1]
        for line in lines
    )
    y_start = (height - total_height) // 2 - 50
    for i, line in enumerate(lines[:3]):  # Max 3 lines
        bbox = draw.textbbox((0, 0), line, font=title_font)
        text_width = bbox[2] - bbox[0]
        x = (width - text_width) // 2
        # Draw shadow
        draw.text((x + 3, y_start + 3), line, font=title_font, fill=(0, 0, 0))
        draw.text((x, y_start), line, font=title_font, fill=theme["text"])
        y_start += bbox[3] - bbox[1] + 15

    # Draw subtle scene number
    num_font = _get_font(24)
    scene_label = f"SCENE {scene_index + 1}"
    bbox = draw.textbbox((0, 0), scene_label, font=num_font)
    draw.text((width // 2 - (bbox[2] - bbox[0]) // 2, height - 100), scene_label, font=num_font, fill=accent)

    # Draw decorative dots/corners
    corner_size = 40
    for cx, cy in [(60, 60), (width - 60, 60), (60, height - 60), (width - 60, height - 60)]:
        draw.ellipse([(cx - 4, cy - 4), (cx + 4, cy + 4)], fill=accent)

    img.save(str(output_path), "PNG")
    return output_path


# ---------------------------------------------------------------------------
# Main B-Roll Resolver
# ---------------------------------------------------------------------------

def get_broll_for_scene(
    scene_title: str,
    narration: str,
    scene_index: int,
    duration: float = 5.0,
    use_fallback: bool = False,
) -> dict:
    """
    Get B-roll media for a scene.

    Strategy:
    1. If use_fallback or Pexels unavailable → Ken Burns card
    2. Try Pexels API
    3. If Pexels fails/rate-limited → Wikimedia Commons
    4. If all online sources fail → Ken Burns card

    Returns: {type, path/url, duration, source}
    """
    # Extract keywords from scene
    keywords = _extract_keywords(scene_title, narration)

    # If fallback requested or no API key, go directly to Ken Burns
    if use_fallback or not has_pexels_key():
        print(f"  [B-ROLL] Scene {scene_index + 1}: Using Ken Burns fallback for '{scene_title}'")
        card_path = generate_ken_burns_card(scene_title, narration, scene_index)
        return {
            "type": "image",
            "path": str(card_path),
            "duration": duration,
            "source": "ken_burns",
            "query": keywords
        }

    # Try Pexels
    print(f"  [B-ROLL] Scene {scene_index + 1}: Searching Pexels for '{keywords}'")
    pexels_results = search_pexels(keywords, count=3)
    if pexels_results:
        result = pexels_results[0]
        result["source"] = "pexels"
        result["duration"] = duration
        # Download the media
        local_path = _download_media(result["url"], f"pexels_{_content_hash(result['url'])}")
        if local_path:
            result["path"] = str(local_path)
            return result

    # Try Wikimedia
    print(f"  [B-ROLL] Scene {scene_index + 1}: Trying Wikimedia Commons")
    wiki_results = search_wikimedia(keywords, count=3)
    if wiki_results:
        result = wiki_results[0]
        local_path = _download_media(result["url"], f"wiki_{_content_hash(result['url'])}")
        if local_path:
            result["path"] = str(local_path)
            result["duration"] = duration
            return result

    # Final fallback: Ken Burns card
    print(f"  [B-ROLL] Scene {scene_index + 1}: All online sources failed, using Ken Burns")
    card_path = generate_ken_burns_card(scene_title, narration, scene_index)
    return {
        "type": "image",
        "path": str(card_path),
        "duration": duration,
        "source": "ken_burns",
        "query": keywords
    }


def _extract_keywords(title: str, narration: str) -> str:
    """Extract meaningful search keywords from scene content."""
    # Remove common words and extract meaningful terms
    stop_words = {
        "the", "a", "an", "is", "was", "were", "are", "been", "be", "have", "has",
        "had", "do", "does", "did", "will", "would", "could", "should", "may",
        "might", "shall", "can", "to", "of", "in", "for", "on", "with", "at",
        "by", "from", "as", "into", "through", "during", "before", "after",
        "above", "below", "between", "under", "again", "further", "then",
        "once", "this", "that", "these", "those", "it", "its", "and", "but",
        "or", "not", "no", "so", "if", "than", "too", "very", "just", "about",
        "they", "their", "them", "we", "our", "he", "she", "his", "her",
        "who", "what", "when", "where", "how", "all", "each", "every", "both",
    }
    # Use title primarily, supplement with narration
    text = f"{title} {narration[:200]}"
    words = [w.strip(".,;:!?\"'()[]{}").lower() for w in text.split()]
    meaningful = [w for w in words if w.lower() not in stop_words and len(w) > 3]

    # Return top 3-4 keywords
    seen = set()
    keywords = []
    for w in meaningful:
        if w not in seen and len(keywords) < 4:
            keywords.append(w)
            seen.add(w)

    return " ".join(keywords) if keywords else "business"


def _download_media(url: str, filename: str) -> Optional[Path]:
    """Download media to cache directory."""
    ext = ".mp4" if ".mp4" in url.lower() else ".jpg"
    path = BROLL_CACHE_DIR / f"{filename}{ext}"
    if path.exists():
        return path

    try:
        urllib.request.urlretrieve(url, str(path))
        return path
    except Exception as e:
        print(f"  [DOWNLOAD] Failed: {e}")
        return None


def get_all_broll(scenes: list[dict], force_fallback: bool = False) -> list[dict]:
    """Get B-roll for all scenes in the script."""
    from pipeline.script_loader import estimate_scene_duration

    all_broll = []
    for scene in scenes:
        duration = estimate_scene_duration(scene["narration"])
        broll = get_broll_for_scene(
            scene_title=scene["title"],
            narration=scene["narration"],
            scene_index=scene["index"],
            duration=max(3.0, duration),
            use_fallback=force_fallback,
        )
        all_broll.append(broll)

    return all_broll
