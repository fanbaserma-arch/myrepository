#!/usr/bin/env python3
"""
Untold_Reign - Master Pipeline Runner
Steps:
1. Voice-over & WordBoundary single-word captions (edge-tts en-US-AndrewNeural)
2. Scene images via Cloudflare Workers AI (@cf/black-forest-labs/flux-2-klein-4b)
3. Video assembly (2x eased zoom, hard cuts / 0.4 s dissolve on place change, burned captions, mastered mix)
4. Export output/scenes.json manifest with timings, transition metadata, and image paths
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List


def write_scenes_manifest(story_path: Path, output_dir: Path, images_dir: Path) -> Path:
    with open(story_path, "r", encoding="utf-8") as f:
        story = json.load(f)

    timings_by_id: Dict[int, Dict[str, Any]] = {}
    timings_path = output_dir / "scene_timings.json"
    if timings_path.exists():
        for row in json.loads(timings_path.read_text(encoding="utf-8")):
            timings_by_id[int(row["scene_id"])] = row

    transitions_by_id: Dict[int, Dict[str, Any]] = {}
    plan_path = output_dir / "transition_plan.json"
    if plan_path.exists():
        for row in json.loads(plan_path.read_text(encoding="utf-8")):
            transitions_by_id[int(row["scene_id"])] = row

    enriched_scenes: List[Dict[str, Any]] = []
    for sc in story.get("scenes", []):
        sid = int(sc["id"])
        timing = timings_by_id.get(sid)
        trans = transitions_by_id.get(sid)
        img_file = images_dir / f"scene_{sid:02d}.png"
        enriched_scenes.append({
            **sc,
            "image_file": f"images/{img_file.name}" if img_file.exists() else None,
            "actual_start_sec": timing["start"] if timing else None,
            "actual_end_sec": timing["end"] if timing else None,
            "actual_duration_sec": timing["duration"] if timing else None,
            "transition_after": (
                "dissolve_0.4s" if (trans and trans.get("dissolve_after")) else "hard_cut"
            ),
        })

    manifest = {
        "channel_id": "Untold_Reign",
        "title": story.get("title"),
        "story_type": story.get("story_type"),
        "philosophical_lesson": story.get("philosophical_lesson"),
        "historical_basis": story.get("historical_basis"),
        "label": story.get("label"),
        "sources": story.get("sources", []),
        "style_prefix": story.get("style_prefix"),
        "character_bible": story.get("character_bible", {}),
        "king_reference_image": "images/king_reference.png"
        if (images_dir / "king_reference.png").exists()
        else None,
        "villager_reference_image": "images/villager_reference.png"
        if (images_dir / "villager_reference.png").exists()
        else None,
        "modern_reference_image": "images/modern_reference.png"
        if (images_dir / "modern_reference.png").exists()
        else None,
        "scenes": enriched_scenes,
    }

    scenes_json_path = output_dir / "scenes.json"
    scenes_json_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    return scenes_json_path


def parse_args(argv: List[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Untold_Reign Test Video Pipeline")
    parser.add_argument("--skip-images", action="store_true", help="Reuse existing generated scene images")
    parser.add_argument("--skip-audio", action="store_true", help="Reuse existing voiceover.wav and timings")
    parser.add_argument(
        "--story",
        type=Path,
        default=None,
        help="Optional path to a queued story JSON file (defaults to channels/Untold_Reign/story.json)",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=None,
        help="Optional output directory (defaults to channels/Untold_Reign/output)",
    )
    return parser.parse_args(argv)


def main(argv: List[str] | None = None) -> int:
    args = parse_args(argv)

    root_dir = Path(__file__).resolve().parent
    story_json = args.story.resolve() if args.story else root_dir / "story.json"
    if not story_json.exists():
        print(f"[Untold_Reign] ERROR: story JSON not found: {story_json}", file=sys.stderr)
        return 1
    output_dir = args.output_dir.resolve() if args.output_dir else root_dir / "output"
    images_dir = output_dir / "images"
    music_dir = root_dir / "assets" / "music"

    output_dir.mkdir(parents=True, exist_ok=True)
    images_dir.mkdir(parents=True, exist_ok=True)
    music_dir.mkdir(parents=True, exist_ok=True)

    print("=" * 65)
    print(" UNTOLD_REIGN PIPELINE RUNNER ")
    print("=" * 65)

    # Step 1: Audio & Captions
    if not args.skip_audio:
        from generate_audio import generate_story_audio_and_captions

        print("\n>>> STEP 1: Generating voice-over and WordBoundary captions...")
        audio_res = generate_story_audio_and_captions(story_json, output_dir)
        print(f"[Untold_Reign] Voice-over ready ({audio_res['total_duration']:.2f} s).")
    else:
        print("\n>>> STEP 1: Skipped audio (--skip-audio).")

    # Step 2: Images
    if not args.skip_images:
        from generate_images import generate_all_story_images

        print("\n>>> STEP 2: Generating scene images via Cloudflare Workers AI...")
        images = generate_all_story_images(story_json, images_dir)
        print(f"[Untold_Reign] {len(images)} scene images ready.")
    else:
        print("\n>>> STEP 2: Skipped images (--skip-images).")

    # Step 3: Render & Master
    from render_video import assemble_and_mix_video

    print("\n>>> STEP 3: Rendering video, transitions, captions & audio master...")
    final_video = assemble_and_mix_video(story_json, images_dir, output_dir, music_dir)

    # Step 4: Export scenes.json manifest
    scenes_manifest = write_scenes_manifest(story_json, output_dir, images_dir)
    print(f"[Untold_Reign] Exported manifest: {scenes_manifest}")

    print("\n" + "=" * 65)
    print(" PIPELINE COMPLETED SUCCESSFULLY ")
    print(f" Final video: {final_video}")
    print(f" Manifest:    {scenes_manifest}")
    print("=" * 65)
    return 0


if __name__ == "__main__":
    sys.exit(main())
