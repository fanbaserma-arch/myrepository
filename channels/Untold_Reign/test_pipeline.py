"""Unit tests for the Untold_Reign test pipeline."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import generate_audio  # noqa: E402
import render_video  # noqa: E402
import run_pipeline  # noqa: E402

REQUIRED_STYLE = (
    "2D cel-shaded storybook cartoon, thick black outlines, muted dark palette, "
    "deep red and gold accents, warm torch light, near-black sky, detailed medieval setting, "
    "no text, no watermark"
)
REQUIRED_KING = (
    "round yellow head, black beard, gold crown with red gems, "
    "burgundy cloak with white fur collar"
)


class UntoldReignPipelineTests(unittest.TestCase):
    def test_story_json_meets_structure_and_prompt_rules(self) -> None:
        story = json.loads((ROOT / "story.json").read_text(encoding="utf-8"))
        scenes = story["scenes"]
        self.assertGreaterEqual(len(scenes), 14)
        self.assertLessEqual(len(scenes), 18)

        total_dur = sum(float(s["duration"]) for s in scenes)
        self.assertGreaterEqual(total_dur, 60.0)
        self.assertLessEqual(total_dur, 70.0)

        self.assertEqual(story["style_prefix"], REQUIRED_STYLE)
        self.assertTrue(len(story["sources"]) >= 2)
        for url in story["sources"]:
            self.assertTrue(url.startswith("https://"), f"Source must be HTTPS: {url}")

        for sc in scenes:
            self.assertGreaterEqual(float(sc["duration"]), 3.0)
            self.assertLessEqual(float(sc["duration"]), 6.0)
            self.assertTrue(sc["narration"].strip())
            self.assertTrue(sc["image_prompt"].startswith(REQUIRED_STYLE))
            if "KING" in sc.get("characters", []):
                self.assertIn(REQUIRED_KING, sc["image_prompt"])

    def test_word_boundary_alignment_is_monotonic_and_non_overlapping(self) -> None:
        tokens = ["One", "two", "three", "four", "five"]
        short_bounds = [
            {"text": "One", "offset": 0.1, "duration": 0.25},
            {"text": "two", "offset": 0.30, "duration": 0.30},
        ]
        aligned = generate_audio.align_words_to_boundaries(
            raw_tokens=tokens,
            boundaries=short_bounds,
            scene_start_sec=5.0,
            scene_audio_dur_sec=2.0,
            trim_lead_sec=0.05,
            scene_id=1,
        )
        self.assertEqual(len(aligned), 5)
        for i, w in enumerate(aligned):
            self.assertGreater(w["end"], w["start"])
            if i > 0:
                self.assertGreaterEqual(w["start"], aligned[i - 1]["end"])

    def test_ass_caption_style_and_escaping(self) -> None:
        ass = generate_audio.build_ass_single_word_captions([
            {"word": "King\\{Test}", "start": 0.1, "end": 0.5, "scene_id": 1},
        ])
        self.assertIn(
            "Style: UntoldReignWords,DejaVu Sans,44,&H00FFFFFF&,&H00FFFFFF&,&H00000000&",
            ass,
        )
        self.assertIn(",5,80,80,0,1", ass)
        self.assertIn("Dialogue: 0,0:00:00.10,0:00:00.50,UntoldReignWords,,0,0,0,,KingTest", ass)

    def test_transition_plan_preserves_exact_voiceover_timeline(self) -> None:
        story = json.loads((ROOT / "story.json").read_text(encoding="utf-8"))
        scenes = story["scenes"]
        base_durs = [float(s["duration"]) for s in scenes]
        plan = render_video.build_transition_plan(scenes, base_durs)

        dissolves = [p for p in plan if p["dissolve_after"]]
        hard_cuts = [p for p in plan[:-1] if not p["dissolve_after"]]
        self.assertGreater(len(dissolves), 0)
        self.assertGreater(len(hard_cuts), 0)

        sim_len = plan[0]["clip_duration"]
        for i in range(1, len(plan)):
            if plan[i - 1]["dissolve_after"]:
                offset = sim_len - plan[i - 1]["dissolve_duration"]
                sim_len = offset + plan[i]["clip_duration"]
            else:
                sim_len += plan[i]["clip_duration"]
        self.assertAlmostEqual(sim_len, sum(base_durs), places=3)

    def test_scenes_manifest_export(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            imgs = out / "images"
            imgs.mkdir()
            (imgs / "king_reference.png").write_bytes(b"king")
            (imgs / "modern_reference.png").write_bytes(b"modern")
            manifest_path = run_pipeline.write_scenes_manifest(ROOT / "story.json", out, imgs)
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(manifest["channel_id"], "Untold_Reign")
            self.assertEqual(manifest["king_reference_image"], "images/king_reference.png")
            self.assertEqual(manifest["modern_reference_image"], "images/modern_reference.png")
            self.assertEqual(len(manifest["scenes"]), 16)

    def test_image_generator_multipart_and_resize_when_deps_present(self) -> None:
        try:
            from PIL import Image
            import generate_images
        except ImportError:
            self.skipTest("Pillow/requests not installed in this environment")

        buf = io.BytesIO()
        Image.new("RGB", (768, 1344), (30, 15, 15)).save(buf, format="PNG")
        resized = generate_images.resize_reference_image(buf.getvalue())
        with Image.open(io.BytesIO(resized)) as r:
            self.assertLess(r.size[0], 512)
            self.assertLess(r.size[1], 512)

        _, files = generate_images.build_multipart_request(
            "test prompt",
            768,
            1344,
            [("king_reference.png", resized), ("modern_reference.png", resized)],
        )
        names = [k for k, _ in files]
        self.assertEqual(names, ["prompt", "width", "height", "input_image_0", "input_image_1"])


if __name__ == "__main__":
    unittest.main()
