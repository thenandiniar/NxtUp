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
