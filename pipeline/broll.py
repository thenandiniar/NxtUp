"""
B-Roll Fetcher with Asset Library Integration
===============================================
Sources (in priority order):
1. External asset library (your professional clips) — matched by topic
2. Pexels API — stock footage (if key available)
3. Wikimedia Commons — historical public domain images
4. Enhanced Ken Burns cards — styled with overlays for cinematic look
"""

import hashlib
import os
import random
from pathlib import Path
from typing import Optional

import requests
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance

from pipeline.config import (
    ASSETS_DIR, FONTS_DIR, LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT,
    PEXELS_API_KEY, has_pexels_key, OUTPUT_DIR,
    ASSET_LIBRARY, ASSET_BROLL, ASSET_OVERLAYS, ASSET_MOTION,
    ASSET_FONTS, ASSET_BACKGROUNDS
)

BROLL_CACHE_DIR = ASSETS_DIR / "broll_cache"
BROLL_CACHE_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Topic → Asset Library Category Mapping
# ---------------------------------------------------------------------------
TOPIC_MAP = {
    # Tech keywords → asset library folders
    "technology": ["tech", "abstract-technology"],
    "tech": ["tech"],
    "computer": ["coding-and-programming", "software-developers"],
    "software": ["software-developers", "coding-and-programming"],
    "coding": ["coding-and-programming"],
    "programming": ["coding-and-programming"],
    "phone": ["smartphones-and-apps"],
    "smartphone": ["smartphones-and-apps"],
    "app": ["smartphones-and-apps"],
    "mobile": ["smartphones-and-apps"],
    "video": ["content-creation-and-video"],
    "streaming": ["content-creation-and-video"],
    "internet": ["tech", "abstract-technology"],
    "digital": ["tech", "abstract-technology"],
    "hardware": ["hardware-and-gpus"],
    "chip": ["hardware-and-gpus"],
    "data": ["tech"],
    "cloud": ["tech"],
    "ai": ["abstract-technology"],
    "robot": ["abstract-technology"],
    # Business keywords → use tech as fallback (cinematic office vibes)
    "business": ["tech"],
    "office": ["tech"],
    "corporate": ["tech"],
    "money": ["tech"],
    "finance": ["tech"],
    "store": ["tech"],
    "retail": ["tech"],
    "shop": ["tech"],
}


def _find_asset_library_clips(keywords: str, count: int = 3) -> list[Path]:
    """Search the external asset library for matching video clips."""
    if not ASSET_BROLL.exists():
        return []

    # Extract keywords and map to categories
    words = keywords.lower().split()
    categories = set()
    for word in words:
        for key, cats in TOPIC_MAP.items():
            if key in word:
                categories.update(cats)

    # Always include "tech" as fallback
    if not categories:
        categories = {"tech"}

    # Find clips in matching categories
    clips = []
    for cat in categories:
        cat_dir = ASSET_BROLL / cat
        if cat_dir.exists():
            for ext in [".mp4", ".mov", ".avi", ".mkv"]:
                clips.extend(cat_dir.glob(f"*{ext}"))

    # Shuffle and return requested count
    random.shuffle(clips)
    return clips[:count]


def _find_overlay() -> Optional[Path]:
    """Get a random overlay effect (film-grain, light-leaks, etc.)."""
    if not ASSET_OVERLAYS.exists():
        return None

    overlay_types = ["film-grain", "light-leaks", "dust-scratches", "particles"]
    valid_overlays = []

    for otype in overlay_types:
        odir = ASSET_OVERLAYS / otype
        if odir.exists():
            for ext in [".mp4", ".mov", ".png", ".jpg"]:
                valid_overlays.extend(odir.glob(f"*{ext}"))

    if valid_overlays:
        return random.choice(valid_overlays)
    return None


def _find_background() -> Optional[Path]:
    """Get a random background from the asset library."""
    if not ASSET_BACKGROUNDS.exists():
        return None

    backgrounds = []
    for ext in [".mp4", ".mov", ".png", ".jpg"]:
        backgrounds.extend(ASSET_BACKGROUNDS.glob(f"*{ext}"))
        # Also check subdirectories
        for subdir in ASSET_BACKGROUNDS.iterdir():
            if subdir.is_dir():
                backgrounds.extend(subdir.glob(f"*{ext}"))

    if backgrounds:
        return random.choice(backgrounds)
    return None


def _find_font(size: int, style: str = "bold") -> ImageFont.FreeTypeFont:
    """Load a professional font from the asset library."""
    # Try asset library fonts first
    font_dirs = [ASSET_FONTS]
    if ASSET_FONTS.exists():
        for subdir in ASSET_FONTS.iterdir():
            if subdir.is_dir():
                font_dirs.append(subdir)

    font_names_bold = ["Montserrat-Bold", "Anton-Regular", "BarlowCondensed-Bold",
                       "Outfit-Bold", "SpaceGrotesk-Bold", "Archivo-Bold",
                       "DM-Sans-Bold", "Futura-Bold", "Impact"]
    font_names_regular = ["Montserrat-Regular", "Outfit-Regular", "SpaceGrotesk-Regular",
                          "DM-Sans-Regular", "Inter-Regular", "Roboto-Regular"]

    candidates = font_names_bold if style == "bold" else font_names_regular

    for font_dir in font_dirs:
        for name in candidates:
            for ext in [".ttf", ".otf"]:
                fp = font_dir / f"{name}{ext}"
                if fp.exists():
                    try:
                        return ImageFont.truetype(str(fp), size)
                    except (OSError, IOError):
                        continue

    # Fallback to system fonts
    system_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
    ]
    for fp in system_candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(str(fp), size)
            except (OSError, IOError):
                continue

    return ImageFont.load_default()


# ---------------------------------------------------------------------------
# Enhanced Ken Burns Card Generator
# ---------------------------------------------------------------------------

def generate_ken_burns_card(
    scene_title: str,
    narration: str,
    scene_index: int,
    width: int = LANDSCAPE_WIDTH,
    height: int = LANDSCAPE_HEIGHT,
) -> Path:
    """
    Generate a professional Ken Burns card with:
    - Cinematic gradient backgrounds
    - Scene-specific color themes
    - Professional typography
    - Decorative elements (lines, dots, numbers)
    """
    # Select theme based on scene
    theme_idx = scene_index % 6
    themes = [
        {"bg": (10, 10, 12), "accent": (212, 175, 55), "text": (245, 245, 245)},     # Gold premium
        {"bg": (20, 18, 15), "accent": (184, 134, 11), "text": (220, 210, 190)},      # Sepia historical
        {"bg": (8, 12, 20), "accent": (192, 192, 192), "text": (230, 235, 240)},     # Silver corporate
        {"bg": (15, 5, 5), "accent": (220, 50, 50), "text": (250, 250, 250)},        # Red dramatic
        {"bg": (5, 15, 20), "accent": (0, 200, 200), "text": (200, 240, 255)},       # Cyan tech
        {"bg": (15, 18, 10), "accent": (240, 230, 140), "text": (245, 240, 200)},    # Cream vintage
    ]
    theme = themes[theme_idx]

    cache_key = hashlib.md5(f"{scene_title}_{scene_index}".encode()).hexdigest()[:12]
    output_path = BROLL_CACHE_DIR / f"kenburns_{cache_key}.png"

    if output_path.exists():
        return output_path

    # Create base image with gradient
    img = Image.new("RGB", (width, height), theme["bg"])
    draw = ImageDraw.Draw(img)

    # Draw radial gradient effect
    for y in range(height):
        for x in range(0, width, 4):  # Step by 4 for performance
            dist = ((x - width/2)**2 + (y - height/2)**2) ** 0.5
            max_dist = (width**2 + height**2) ** 0.5 / 2
            factor = 1 - (dist / max_dist) * 0.3
            r = int(theme["bg"][0] * factor)
            g = int(theme["bg"][1] * factor)
            b = int(theme["bg"][2] * factor)
            draw.line([(x, y), (x+3, y)], fill=(r, g, b))

    # Draw decorative elements
    accent = theme["accent"]

    # Top accent line
    line_y = height // 3
    draw.rectangle([(width // 6, line_y), (width - width // 6, line_y + 3)], fill=accent)

    # Corner decorations
    corner_size = 40
    for cx, cy in [(60, 60), (width - 60, 60), (60, height - 60), (width - 60, height - 60)]:
        draw.ellipse([(cx - 4, cy - 4), (cx + 4, cy + 4)], fill=accent)

    # Scene number
    num_font = _find_font(28, "regular")
    scene_label = f"SCENE {scene_index + 1}"
    bbox = draw.textbbox((0, 0), scene_label, font=num_font)
    draw.text((width // 2 - (bbox[2] - bbox[0]) // 2, height - 120), scene_label, font=num_font, fill=accent)

    # Draw title with word wrapping
    title_font = _find_font(72, "bold")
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
    for i, line in enumerate(lines[:3]):
        bbox = draw.textbbox((0, 0), line, font=title_font)
        text_width = bbox[2] - bbox[0]
        x = (width - text_width) // 2
        # Draw shadow for depth
        draw.text((x + 3, y_start + 3), line, font=title_font, fill=(0, 0, 0))
        draw.text((x, y_start), line, font=title_font, fill=theme["text"])
        y_start += bbox[3] - bbox[1] + 15

    # Apply subtle blur for cinematic feel
    img = img.filter(ImageFilter.GaussianBlur(radius=0.5))

    img.save(str(output_path), "PNG", quality=95)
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

    Priority:
    1. External asset library (your professional clips)
    2. Gemini AI-generated images (free, your API key)
    3. Pexels API (if key available)
    4. Wikimedia Commons
    5. Enhanced Ken Burns cards with overlays
    """
    keywords = _extract_keywords(scene_title, narration)

    # 1. Try Gemini AI image generation FIRST (FREE, uses your existing API key)
    if not use_fallback:
        print(f"  [B-ROLL] Scene {scene_index + 1}: Generating AI image with Gemini...")
        from pipeline.gemini_enhancer import generate_scene_image, is_gemini_available
        if is_gemini_available():
            gemini_img = generate_scene_image(scene_title, narration, scene_index)
            if gemini_img and gemini_img.exists():
                print(f"  [B-ROLL] Scene {scene_index + 1}: ✓ Gemini image generated")
                return {
                    "type": "image",
                    "path": str(gemini_img),
                    "duration": duration,
                    "source": "gemini_ai",
                    "query": keywords,
                    "overlay": _find_overlay()
                }
            else:
                print(f"  [B-ROLL] Scene {scene_index + 1}: Gemini returned no image, trying asset library...")

    # 2. Try asset library second
    if not use_fallback and ASSET_BROLL.exists():
        clips = _find_asset_library_clips(keywords, count=3)
        if clips:
            clip = clips[0]
            print(f"  [B-ROLL] Scene {scene_index + 1}: Using asset library clip: {clip.name}")
            return {
                "type": "video",
                "path": str(clip),
                "duration": duration,
                "source": "asset_library",
                "query": keywords,
                "overlay": _find_overlay()
            }

    # 3. Try Pexels
    if not use_fallback and has_pexels_key():
        print(f"  [B-ROLL] Scene {scene_index + 1}: Searching Pexels for '{keywords}'")
        pexels_results = search_pexels(keywords, count=3)
        if pexels_results:
            result = pexels_results[0]
            result["source"] = "pexels"
            result["duration"] = duration
            result["overlay"] = _find_overlay()
            local_path = _download_media(result["url"], f"pexels_{hashlib.md5(result['url'].encode()).hexdigest()[:12]}")
            if local_path:
                result["path"] = str(local_path)
                return result

    # 4. Try Wikimedia
    if not use_fallback:
        print(f"  [B-ROLL] Scene {scene_index + 1}: Trying Wikimedia Commons")
        wiki_results = search_wikimedia(keywords, count=3)
        if wiki_results:
            result = wiki_results[0]
            local_path = _download_media(result["url"], f"wiki_{hashlib.md5(result['url'].encode()).hexdigest()[:12]}")
            if local_path:
                result["path"] = str(local_path)
                result["duration"] = duration
                result["source"] = "wikimedia"
                result["overlay"] = _find_overlay()
                return result

    # 5. Enhanced Ken Burns fallback
    print(f"  [B-ROLL] Scene {scene_index + 1}: Using enhanced Ken Burns card")
    card_path = generate_ken_burns_card(scene_title, narration, scene_index)
    return {
        "type": "image",
        "path": str(card_path),
        "duration": duration,
        "source": "ken_burns",
        "query": keywords,
        "overlay": _find_overlay()
    }


def _extract_keywords(title: str, narration: str) -> str:
    """Extract meaningful search keywords from scene content."""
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
    text = f"{title} {narration[:200]}"
    words = [w.strip(".,;:!?\"'()[]{}").lower() for w in text.split()]
    meaningful = [w for w in words if w.lower() not in stop_words and len(w) > 3]

    seen = set()
    keywords = []
    for w in meaningful:
        if w not in seen and len(keywords) < 4:
            keywords.append(w)
            seen.add(w)

    return " ".join(keywords) if keywords else "business"


def search_pexels(query: str, count: int = 3) -> list[dict]:
    """Search Pexels for stock footage."""
    if not has_pexels_key():
        return []
    # Implementation same as before
    headers = {"Authorization": PEXELS_API_KEY}
    results = []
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
    except Exception:
        pass
    return results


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
    except Exception:
        pass
    return results


def _download_media(url: str, filename: str) -> Optional[Path]:
    """Download media to cache directory."""
    ext = ".mp4" if ".mp4" in url.lower() else ".jpg"
    path = BROLL_CACHE_DIR / f"{filename}{ext}"
    if path.exists():
        return path
    try:
        urllib.request.urlretrieve(url, str(path))
        return path
    except Exception:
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
