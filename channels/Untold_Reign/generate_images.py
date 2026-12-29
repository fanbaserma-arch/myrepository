#!/usr/bin/env python3
"""
Untold_Reign - Cloudflare Workers AI Image Generator
Model: @cf/black-forest-labs/flux-2-klein-4b
Output size: 768x1344 (9:16 portrait)
Required secrets: CF_ACCOUNT_ID and CF_API_TOKEN

API contract (flux-2-klein-4b):
- Must send multipart/form-data for ALL requests (even text-to-image).
- Fixed 4 distilled steps (do NOT send num_steps).
- Optional reference image(s) sent as multipart file parts named input_image_0,
  input_image_1, ... and resized to strictly smaller than 512x512 pixels.
- Generates consistent character references for KING, VILLAGER, and MODERN_VIEWER
  so every single scene stays in the exact same minimal flat round-head style
  (never stickmen, never realistic faces/noses/wrinkles).
- Fails loudly on missing secrets or API errors (never creates placeholders).
"""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from PIL import Image

MODEL_NAME = "@cf/black-forest-labs/flux-2-klein-4b"
IMAGE_WIDTH = 768
IMAGE_HEIGHT = 1344
REF_MAX_DIM = 480  # Strictly below Cloudflare's <512x512 reference input limit

STYLE_QUALITY_TAIL = (
    "Minimal 2D flat cel-shaded vector storybook cartoon with thick uniform black ink outlines, "
    "solid full-bodied cartoon characters (not stick figures), simple emoji-like circular heads "
    "with tiny black dot eyes and simple line mouths, strictly NO noses, NO ears, NO wrinkles, "
    "NO realistic skin shading, NO anime eyes, strong warm amber rim glow against a pure near-black sky, "
    "clean uncluttered composition, no text, no letters, no speech bubbles, no watermark."
)


def get_cf_credentials() -> Tuple[str, str]:
    account_id = os.environ.get("CF_ACCOUNT_ID", "").strip()
    api_token = os.environ.get("CF_API_TOKEN", "").strip()
    if not account_id or not api_token:
        raise RuntimeError(
            "ERROR: CF_ACCOUNT_ID and/or CF_API_TOKEN are missing from the environment. "
            "Set both secrets in GitHub Actions or your local shell before generating images. "
            "No placeholder images will be created."
        )
    return account_id, api_token


def build_final_prompt(raw_prompt: str, style_prefix: str = "") -> str:
    prompt = raw_prompt.strip()
    if not prompt:
        raise ValueError("Image prompt must not be empty.")
    if style_prefix and style_prefix not in prompt:
        prompt = f"{style_prefix.strip()}. {prompt}"
    if "no speech bubbles" not in prompt.lower():
        prompt = f"{prompt} {STYLE_QUALITY_TAIL}"
    return prompt


def resize_reference_image(image_bytes: bytes, max_dim: int = REF_MAX_DIM) -> bytes:
    """Resize reference image to fit strictly under 512x512 pixels as PNG bytes."""
    if max_dim >= 512:
        raise ValueError(f"max_dim must be strictly below 512, got {max_dim}")

    with Image.open(io.BytesIO(image_bytes)) as img:
        rgb = img.convert("RGB")
        rgb.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        w, h = rgb.size
        if w >= 512 or h >= 512:
            raise RuntimeError(f"Resized reference image still exceeds <512x512 limit: {w}x{h}")
        buf = io.BytesIO()
        rgb.save(buf, format="PNG", optimize=True)
        return buf.getvalue()


def _validate_generated_image(img_bytes: bytes) -> Tuple[int, int]:
    with Image.open(io.BytesIO(img_bytes)) as img:
        img.verify()
    with Image.open(io.BytesIO(img_bytes)) as img:
        w, h = img.size
        if w < 512 or h < 768 or h <= w:
            raise RuntimeError(
                f"Generated image has unexpected dimensions {w}x{h} (expected portrait >=512x768)."
            )
        return w, h


def _extract_image_bytes(response: requests.Response) -> bytes:
    content_type = (response.headers.get("Content-Type") or "").lower()
    body = response.content

    if "image/" in content_type and len(body) > 1000:
        return body

    try:
        payload = response.json()
    except ValueError:
        payload = None

    if isinstance(payload, dict):
        if payload.get("success") is False:
            raise RuntimeError(f"Cloudflare Workers AI returned error: {payload.get('errors')}")
        result = payload.get("result")
        if isinstance(result, dict) and isinstance(result.get("image"), str):
            decoded = base64.b64decode(result["image"])
            if len(decoded) > 1000:
                return decoded

    if len(body) > 2000:
        try:
            with Image.open(io.BytesIO(body)) as check_img:
                check_img.verify()
            return body
        except Exception:
            pass

    raise RuntimeError(
        f"Unexpected Cloudflare Workers AI response (Content-Type={content_type!r}, bytes={len(body)}): "
        f"{body[:300]!r}"
    )


def build_multipart_request(
    prompt: str,
    width: int = IMAGE_WIDTH,
    height: int = IMAGE_HEIGHT,
    reference_images: Optional[List[Tuple[str, bytes]]] = None,
) -> Tuple[Dict[str, str], List[Tuple[str, Tuple[Optional[str], Any, Optional[str]]]]]:
    """Build multipart/form-data fields compatible with flux-2-klein-4b."""
    if not prompt or not prompt.strip():
        raise ValueError("Image prompt must not be empty.")

    # Always pass via files= so requests sends multipart/form-data even without input images.
    files: List[Tuple[str, Tuple[Optional[str], Any, Optional[str]]]] = [
        ("prompt", (None, prompt.strip(), None)),
        ("width", (None, str(int(width)), None)),
        ("height", (None, str(int(height)), None)),
    ]

    for idx, (filename, img_bytes) in enumerate((reference_images or [])[:4]):
        files.append((f"input_image_{idx}", (filename, img_bytes, "image/png")))

    return {}, files


def query_cloudflare_ai(
    account_id: str,
    api_token: str,
    prompt: str,
    width: int = IMAGE_WIDTH,
    height: int = IMAGE_HEIGHT,
    reference_images: Optional[List[Tuple[str, bytes]]] = None,
    max_retries: int = 3,
) -> bytes:
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{MODEL_NAME}"
    headers = {
        "Authorization": f"Bearer {api_token}",
        "User-Agent": "UntoldReign-Generator/1.0",
    }

    last_error: Optional[Exception] = None
    for attempt in range(max_retries):
        try:
            data, files = build_multipart_request(
                prompt=prompt,
                width=width,
                height=height,
                reference_images=reference_images,
            )
            resp = requests.post(url, headers=headers, data=data, files=files, timeout=90)
            if resp.status_code >= 400:
                err_snippet = resp.text[:400]
                print(
                    f"[Cloudflare AI] Attempt {attempt + 1}/{max_retries} failed: "
                    f"HTTP {resp.status_code} - {err_snippet}",
                    file=sys.stderr,
                )
                if resp.status_code in (429, 500, 502, 503, 504):
                    time.sleep(2.5 * (attempt + 1))
                    last_error = RuntimeError(f"HTTP {resp.status_code}: {err_snippet}")
                    continue
                raise RuntimeError(f"Cloudflare Workers AI HTTP {resp.status_code}: {err_snippet}")

            img_bytes = _extract_image_bytes(resp)
            _validate_generated_image(img_bytes)
            return img_bytes

        except Exception as exc:
            last_error = exc
            if "HTTP 4" in str(exc) and "HTTP 429" not in str(exc):
                raise
            print(f"[Cloudflare AI] Attempt {attempt + 1}/{max_retries} error: {exc}", file=sys.stderr)
            if attempt + 1 < max_retries:
                time.sleep(2.0 * (attempt + 1))

    raise RuntimeError(
        f"Cloudflare Workers AI generation failed after {max_retries} attempts: {last_error}"
    )


def _ensure_character_reference(
    *,
    account_id: str,
    api_token: str,
    output_dir: Path,
    base_name: str,
    prompt: str,
) -> Tuple[bytes, bool]:
    ref_path = output_dir / f"{base_name}.png"
    ref_input_path = output_dir / f"{base_name}_input.png"
    generated = False

    if ref_path.exists() and ref_path.stat().st_size > 5000:
        print(f"[Untold_Reign] Reusing existing reference image: {ref_path.name}", flush=True)
        raw_bytes = ref_path.read_bytes()
    else:
        print(f"[Untold_Reign] Generating reference image: {ref_path.name}...", flush=True)
        raw_bytes = query_cloudflare_ai(account_id, api_token, prompt)
        ref_path.write_bytes(raw_bytes)
        generated = True
        print(f"[Untold_Reign] Saved {ref_path.name} ({len(raw_bytes)} bytes).", flush=True)

    resized_bytes = resize_reference_image(raw_bytes, max_dim=REF_MAX_DIM)
    ref_input_path.write_bytes(resized_bytes)
    with Image.open(io.BytesIO(resized_bytes)) as rimg:
        print(
            f"[Untold_Reign] Prepared {ref_input_path.name}: {rimg.size[0]}x{rimg.size[1]} "
            f"({len(resized_bytes)} bytes, <512x512).",
            flush=True,
        )
    return resized_bytes, generated


def generate_all_story_images(story_path: Path, output_dir: Path) -> List[Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    with open(story_path, "r", encoding="utf-8") as f:
        story = json.load(f)

    scenes: List[Dict[str, Any]] = story.get("scenes", [])
    if not scenes:
        raise ValueError(f"No scenes found in {story_path}")

    account_id, api_token = get_cf_credentials()
    bible = story.get("character_bible", {})
    king_desc = bible.get(
        "KING",
        "flat bright-yellow circular head, simple slanted black eyebrows, small black dot eyes, "
        "no nose, no ears, neat solid black rounded beard, simple flat gold crown with tiny red gem dots, "
        "deep emerald-green royal cloak with gold trim and white spotted fur collar",
    )
    villager_desc = bible.get(
        "VILLAGER",
        "flat pale-white circular head, simple black dot eyes, simple small line mouth, "
        "no nose, no ears, no beard, no wrinkles, simple dark charcoal medieval tunic",
    )
    modern_desc = bible.get(
        "MODERN_VIEWER",
        "flat bright-yellow circular head, simple black dot eyes, simple curved line mouth, "
        "no nose, no ears, dark charcoal hoodie with white drawstrings, dark pants, simple black-and-white sneakers",
    )
    style_prefix = story.get("style_prefix", "").strip()
    generated_count = 0

    # 1. Generate KING reference portrait
    king_ref_prompt = build_final_prompt(
        f"{style_prefix}. Single character reference portrait of the King: {king_desc}. "
        "Front three-quarter view standing calmly in a dark stone medieval hall, warm orange torch light on both sides, "
        "centered upper body, bold uniform black ink outlines, pitch-black shadow behind.",
        style_prefix=style_prefix,
    )
    king_ref_bytes, king_new = _ensure_character_reference(
        account_id=account_id,
        api_token=api_token,
        output_dir=output_dir,
        base_name="king_reference",
        prompt=king_ref_prompt,
    )
    if king_new:
        generated_count += 1

    # 2. Generate VILLAGER/GUARD reference portrait so side characters NEVER turn realistic
    uses_villager = any(
        c in ("VILLAGER", "GENERAL", "NOBLES", "GUARDS")
        for sc in scenes
        for c in sc.get("characters", [])
    )
    villager_ref_bytes: Optional[bytes] = None
    if uses_villager:
        villager_ref_prompt = build_final_prompt(
            f"{style_prefix}. Single character reference portrait of a medieval citizen: {villager_desc}. "
            "Front view standing calmly in a dark stone courtyard with soft warm amber torchlight, "
            "centered full body, clean minimal flat vector style, pitch-black background.",
            style_prefix=style_prefix,
        )
        villager_ref_bytes, villager_new = _ensure_character_reference(
            account_id=account_id,
            api_token=api_token,
            output_dir=output_dir,
            base_name="villager_reference",
            prompt=villager_ref_prompt,
        )
        if villager_new:
            generated_count += 1

    # 3. Generate MODERN_VIEWER reference portrait
    uses_modern = any("MODERN_VIEWER" in sc.get("characters", []) for sc in scenes)
    modern_ref_bytes: Optional[bytes] = None
    if uses_modern:
        modern_ref_prompt = build_final_prompt(
            f"{style_prefix}. Single character reference portrait of the modern character: {modern_desc}. "
            "Front three-quarter view standing calmly in a dimly lit dark slate room with warm golden lamp glow, "
            "centered full body, bold clean outlines, near-black background.",
            style_prefix=style_prefix,
        )
        modern_ref_bytes, modern_new = _ensure_character_reference(
            account_id=account_id,
            api_token=api_token,
            output_dir=output_dir,
            base_name="modern_reference",
            prompt=modern_ref_prompt,
        )
        if modern_new:
            generated_count += 1

    generated_paths: List[Path] = []

    # 4. Generate images for each scene with matching character reference(s)
    for scene in scenes:
        scene_id = int(scene["id"])
        target_file = output_dir / f"scene_{scene_id:02d}.png"

        if target_file.exists() and target_file.stat().st_size > 5000:
            print(f"[Untold_Reign] Reusing existing scene {scene_id}: {target_file.name}", flush=True)
            generated_paths.append(target_file)
            continue

        chars = scene.get("characters", [])
        refs: List[Tuple[str, bytes]] = []
        if "KING" in chars:
            refs.append(("king_reference.png", king_ref_bytes))
        if villager_ref_bytes is not None and any(
            c in ("VILLAGER", "GENERAL", "NOBLES", "GUARDS") for c in chars
        ):
            refs.append(("villager_reference.png", villager_ref_bytes))
        if "MODERN_VIEWER" in chars and modern_ref_bytes is not None:
            refs.append(("modern_reference.png", modern_ref_bytes))

        final_prompt = build_final_prompt(str(scene.get("image_prompt") or ""), style_prefix=style_prefix)
        ref_names = ",".join(name for name, _ in refs) or "none"

        print(
            f"[Untold_Reign] Generating scene {scene_id}/{len(scenes)} "
            f"({scene.get('location', 'scene')}, refs={ref_names})...",
            flush=True,
        )
        img_bytes = query_cloudflare_ai(
            account_id,
            api_token,
            prompt=final_prompt,
            width=IMAGE_WIDTH,
            height=IMAGE_HEIGHT,
            reference_images=refs or None,
        )
        target_file.write_bytes(img_bytes)
        generated_count += 1
        print(f"[Untold_Reign] Scene {scene_id} saved ({len(img_bytes)} bytes).", flush=True)
        generated_paths.append(target_file)
        time.sleep(1.0)

    print(
        f"[Untold_Reign] Image stage complete: {generated_count} new image(s) generated, "
        f"{len(generated_paths)} scene image(s) ready.",
        flush=True,
    )
    return generated_paths


if __name__ == "__main__":
    current_dir = Path(__file__).resolve().parent
    story_json = current_dir / "story.json"
    images_dir = current_dir / "output" / "images"
    try:
        results = generate_all_story_images(story_json, images_dir)
        print(f"\n[Untold_Reign] Ready: {len(results)} scene images in {images_dir}.")
    except Exception as exc:
        print(f"\n[Untold_Reign] FATAL image generation error: {exc}", file=sys.stderr)
        sys.exit(1)
