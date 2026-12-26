"""
Gemini AI Enhancer
====================
Uses Google Gemini (free tier) for:
1. Script generation from a topic
2. Script enhancement/polishing
3. YouTube metadata optimization

Free tier: 15 requests/minute, 1 million tokens/day.
No cost. Get a free key at: https://aistudio.google.com/app/apikey
"""

import os
from pathlib import Path
from typing import Optional

from pipeline.config import ASSETS_DIR
BROLL_CACHE_DIR = ASSETS_DIR / "broll_cache"

from pipeline.config import ROOT_DIR


def _get_gemini_client():
    """Initialize Gemini client. Returns None if API key is missing."""
    api_key = os.getenv("GEMINI_API_KEY", "")
    if not api_key or api_key.strip() == "":
        return None

    try:
        import google.generativeai as genai
        genai.configure(api_key=api_key)
        model = genai.GenerativeModel("gemini-2.0-flash")
        return model
    except ImportError:
        print("  [GEMINI] google-generativeai not installed. Run: pip install google-generativeai")
        return None
    except Exception as e:
        print(f"  [GEMINI] Initialization failed: {e}")
        return None


def generate_script_from_topic(
    topic: str,
    hook: str = "",
    num_scenes: int = 6,
    word_count: int = 1200,
) -> str:
    """
    Generate a complete documentary script from a topic.

    Args:
        topic: The subject of the documentary (e.g., "Blockbuster Video")
        hook: A compelling opening hook (optional)
        num_scenes: Number of scenes to generate
        word_count: Target word count

    Returns:
        Complete script text in [HOOK]/[SCENE N: TITLE] format
    """
    model = _get_gemini_client()
    if not model:
        print("  [GEMINI] No API key configured. Set GEMINI_API_KEY in .env")
        print("  [GEMINI] Get a free key at: https://aistudio.google.com/app/apikey")
        return ""

    prompt = f"""You are a world-class documentary scriptwriter for a faceless YouTube channel.
Write a complete documentary script about: {topic}

Requirements:
- Target word count: approximately {word_count} words
- Number of scenes: {num_scenes} (plus a Hook and an Outro)
- Style: Narrative, dramatic, fact-based. Write like a premium Netflix documentary.
- Each scene should be 150-250 words
- The Hook must be attention-grabbing (first 30 seconds of the video)
- Include specific numbers, dates, names, and facts
- End with a clear lesson/takeaway and a subscribe CTA

Format EXACTLY like this — use these exact markers:

[HOOK]
(Your compelling opening hook here — the first 30 seconds)

[SCENE 1: TITLE]
(Scene 1 narration)

[SCENE 2: TITLE]
(Scene 2 narration)

...continue for {num_scenes} scenes...

[OUTRO]
(Closing thoughts and subscribe CTA)

{f'Opening hook direction: {hook}' if hook else ''}

Write the complete script now. Do not add any commentary outside the script markers."""

    try:
        response = model.generate_content(prompt)
        script = response.text
        if script:
            print(f"  [GEMINI] Generated {len(script.split())} word script about '{topic}'")
            return script
    except Exception as e:
        print(f"  [GEMINI] Script generation failed: {e}")

    return ""


def enhance_script(script_text: str) -> str:
    """
    Polish and enhance an existing script for better flow, drama, and engagement.

    Args:
        script_text: The raw script to enhance

    Returns:
        Enhanced script text
    """
    model = _get_gemini_client()
    if not model:
        return script_text

    prompt = f"""You are a senior documentary editor. Polish and enhance this script for a faceless YouTube channel.
Improve:
- Flow and pacing
- Dramatic tension
- Factual accuracy (flag anything that seems wrong)
- Hook strength (first paragraph must grab attention in 3 seconds)
- CTA effectiveness (end must drive subscriptions)

Do NOT change the scene structure or add/remove scenes.
Do NOT change the [HOOK], [SCENE N: TITLE], [OUTRO] markers.
Only improve the narration text within each section.

Here is the script to enhance:

{script_text[:8000]}

Return ONLY the enhanced script, preserving all markers exactly."""

    try:
        response = model.generate_content(prompt)
        enhanced = response.text
        if enhanced:
            print(f"  [GEMINI] Script enhanced ({len(enhanced)} chars)")
            return enhanced
    except Exception as e:
        print(f"  [GEMINI] Enhancement failed: {e}")

    return script_text


def generate_metadata_with_gemini(
    title: str,
    topic: str,
    description: str,
) -> dict:
    """
    Use Gemini to generate optimized YouTube metadata.

    Returns dict with: title, description, tags, hashtags
    """
    model = _get_gemini_client()
    if not model:
        return {}

    prompt = f"""You are a YouTube SEO expert. Generate optimized metadata for a documentary video.

Title: {title}
Topic: {topic}
Description: {description}

Return ONLY a JSON object with these keys (no other text):
{{
  "title": "A high-CTR title (under 60 chars, creates curiosity)",
  "description": "A compelling 2-3 sentence description with keywords",
  "tags": ["tag1", "tag2", "tag3", ... up to 20 relevant tags"],
  "hashtags": ["#Tag1", "#Tag2", ... up to 8 hashtags],
  "short_title": "A short-form title for YouTube Shorts (under 50 chars)",
  "short_description": "A short description for Shorts (under 100 chars)"
}}

Make the titles curiosity-driven. Use proven YouTube documentary hooks like "The $X Billion Mistake", "How X Lost Everything", "The Day X Died", etc.

Return ONLY the JSON, nothing else."""

    try:
        import json
        response = model.generate_content(prompt)
        text = response.text

        # Extract JSON from response (may have markdown code blocks)
        if "```" in text:
            text = text.split("```")[1]
            if text.startswith("json"):
                text = text[4:]
            text = text.strip()

        data = json.loads(text)
        print(f"  [GEMINI] Generated optimized metadata for '{title}'")
        return data
    except Exception as e:
        print(f"  [GEMINI] Metadata generation failed: {e}")
        return {}


def is_gemini_available() -> bool:
    """Check if Gemini API is configured and reachable."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return False
    try:
        client = _get_gemini_client()
        return client is not None
    except Exception:
        return False


def generate_scene_image(
    scene_title: str,
    narration: str,
    scene_index: int,
    output_path: Optional[Path] = None,
    style: str = "cinematic documentary",
) -> Optional[Path]:
    """
    Generate a cinematic image for a scene using Gemini 2.0 Flash.
    Uses REST API directly — no package dependency.

    Args:
        scene_title: Scene title (e.g., "The Empire")
        narration: Scene narration text (used for context)
        scene_index: Scene number (for theming)
        output_path: Where to save the image
        style: Visual style prompt

    Returns:
        Path to generated image, or None if failed
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    if output_path is None:
        output_path = BROLL_CACHE_DIR / f"gemini_scene_{scene_index:02d}.png"
    else:
        output_path = Path(output_path)

    # Skip if already generated
    if output_path.exists() and output_path.stat().st_size > 1000:
        return output_path

    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Build a detailed image prompt from scene context
    prompt = _build_image_prompt(scene_title, narration, scene_index, style)

    try:
        import json
        import urllib.request
        import base64

        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp-image-generation:generateContent?key={api_key}"

        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseModalities": ["TEXT", "IMAGE"]
            }
        }

        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json"}
        )

        with urllib.request.urlopen(req, timeout=60) as response:
            result = json.loads(response.read().decode("utf-8"))

        # Extract image from response
        candidates = result.get("candidates", [])
        if not candidates:
            print(f"  [GEMINI] No candidates for Scene {scene_index + 1}")
            return None

        for part in candidates[0].get("content", {}).get("parts", []):
            inline_data = part.get("inlineData", {})
            if inline_data and inline_data.get("data"):
                image_b64 = inline_data["data"]
                mime_type = inline_data.get("mimeType", "image/png")

                ext = ".png" if "png" in mime_type else ".jpg"
                final_path = output_path.with_suffix(ext)

                with open(final_path, "wb") as f:
                    f.write(base64.b64decode(image_b64))

                print(f"  [GEMINI] ✓ Generated image for Scene {scene_index + 1}: {final_path.name}")
                return final_path

        print(f"  [GEMINI] No image in response for Scene {scene_index + 1}")
        return None

    except Exception as e:
        print(f"  [GEMINI] Image generation failed for Scene {scene_index + 1}: {e}")
        return None


def _build_image_prompt(
    scene_title: str,
    narration: str,
    scene_index: int,
    style: str,
) -> str:
    """Build a detailed image generation prompt from scene context."""

    # Extract key visual elements from narration
    narration_snippet = narration[:300]  # First 300 chars for context

    # Scene-specific visual themes
    visual_themes = {
        "hook": "dramatic opening shot, bold typography, cinematic lighting",
        "empire": "grand establishing shot, golden age, prosperity, wide angle",
        "rival": "competition, two sides facing off, tension, split composition",
        "decline": "decay, emptiness, fading glory, muted colors, melancholic",
        "crisis": "chaos, urgency, red tones, dramatic shadows, high contrast",
        "fall": "ruins, abandonment, finality, dark moody atmosphere",
        "lesson": "reflective, contemplative, warm lighting, symbolic imagery",
        "outro": "cinematic closing shot, fade to black, memorable final image",
    }

    # Match scene title to theme
    theme = "cinematic"
    title_lower = scene_title.lower()
    for key, desc in visual_themes.items():
        if key in title_lower:
            theme = desc
            break

    prompt = f"""Create a cinematic documentary still image.

Style: {style}
Scene: {scene_title}
Theme: {theme}

Visual context from narration:
{narration_snippet}

Requirements:
- Photorealistic or hyper-detailed illustration
- Cinematic composition (rule of thirds, dramatic lighting)
- 16:9 aspect ratio
- No text or watermarks
- Professional documentary film quality
- Rich colors and deep contrast
- Evocative mood matching the scene's emotional tone"""

    return prompt
