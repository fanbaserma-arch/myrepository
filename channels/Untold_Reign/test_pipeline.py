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
    "Minimal 2D flat cel-shaded vector storybook cartoon, thick uniform black ink outlines, "
    "simple geometric emoji-like round heads, tiny black dot eyes, no nose, no ears, "
    "no realistic faces, no wrinkles, dark slate-charcoal and muted amber-gold palette, "
    "warm torchlight glow, pitch-black night sky with simple outlined dark clouds, "
    "no text, no watermark"
)
REQUIRED_KING_CORE = "flat bright-yellow circular head"


class UntoldReignPipelineTests(unittest.TestCase):
    def test_story_json_is_fictional_philosophical_fable_with_target_structure(self) -> None:
        story = json.loads((ROOT / "story.json").read_text(encoding="utf-8"))
        self.assertEqual(story["story_type"], "fictional_fable")
        self.assertTrue(str(story.get("philosophical_lesson") or "").strip())
        self.assertEqual(story["style_prefix"], REQUIRED_STYLE)

        scenes = story["scenes"]
        self.assertGreaterEqual(len(scenes), 16)
        self.assertLessEqual(len(scenes), 22)

        total_dur = sum(float(s["duration"]) for s in scenes)
        self.assertGreaterEqual(total_dur, 65.0)
        self.assertLessEqual(total_dur, 95.0)

        for sc in scenes:
            self.assertGreaterEqual(float(sc["duration"]), 3.0)
            self.assertLessEqual(float(sc["duration"]), 6.0)
            self.assertTrue(sc["narration"].strip())
            self.assertTrue(sc["image_prompt"].startswith(REQUIRED_STYLE))
            if "KING" in sc.get("characters", []):
                self.assertIn(REQUIRED_KING_CORE, sc["image_prompt"])

        # Ensure dialogue whisper beat exists
        self.assertTrue(any(bool(sc.get("whisper")) for sc in scenes))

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

    def test_ass_caption_matches_unspoken_standard_multi_word_yellow_style(self) -> None:
        words = [
            {"word": "A", "start": 0.0, "end": 0.15, "scene_id": 1},
            {"word": "king", "start": 0.15, "end": 0.45, "scene_id": 1},
            {"word": "wanted", "start": 0.45, "end": 0.78, "scene_id": 1},
            {"word": "to", "start": 0.78, "end": 0.92, "scene_id": 1},
            {"word": "win.", "start": 0.92, "end": 1.30, "scene_id": 1},
        ]
        ass = generate_audio.build_ass_subtitles(words)
        # Phone-readable Untold_Reign style: Bold DejaVu Sans 72px, white primary, #F4E34A yellow secondary, 6.5px black outline
        self.assertIn(
            "Style: Default,DejaVu Sans,72,&H00FFFFFF&,&H004AE3F4&,&H00000000&,&H00000000,-1,0,0,0,100,100,0,0,1,6.5,0,2,72,132,520,1",
            ass,
        )
        # Active word highlighted yellow #F4E34A (&H004AE3F4&)
        self.assertIn(r"{\c&H004AE3F4&\3c&H00000000&}A {\c&H00FFFFFF&\3c&H00000000&}king", ass)
        self.assertIn(r"{\c&H004AE3F4&\3c&H00000000&}king", ass)
        self.assertEqual(ass.count("Dialogue: 0,"), 5)
        self.assertEqual(render_video.verify_ass_captions(ass), [])

    def test_caption_chunking_balances_2_to_4_words(self) -> None:
        words = [{"word": f"w{i}", "start": i * 0.2, "end": i * 0.2 + 0.18} for i in range(8)]
        chunks = generate_audio.group_caption_chunks(words, max_words=4)
        self.assertEqual([len(c) for c in chunks], [4, 4])
        words_5 = [{"word": f"w{i}", "start": i * 0.2, "end": i * 0.2 + 0.18} for i in range(5)]
        self.assertEqual([len(c) for c in generate_audio.group_caption_chunks(words_5, max_words=4)], [3, 2])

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
            (imgs / "villager_reference.png").write_bytes(b"villager")
            (imgs / "modern_reference.png").write_bytes(b"modern")
            manifest_path = run_pipeline.write_scenes_manifest(ROOT / "story.json", out, imgs)
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(manifest["channel_id"], "Untold_Reign")
            self.assertEqual(manifest["story_type"], "fictional_fable")
            self.assertEqual(manifest["king_reference_image"], "images/king_reference.png")
            self.assertEqual(manifest["villager_reference_image"], "images/villager_reference.png")
            self.assertEqual(manifest["modern_reference_image"], "images/modern_reference.png")
            self.assertEqual(len(manifest["scenes"]), 20)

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
            [("king_reference.png", resized), ("villager_reference.png", resized)],
        )
        names = [k for k, _ in files]
        self.assertEqual(names, ["prompt", "width", "height", "input_image_0", "input_image_1"])

    def test_run_pipeline_parse_args_supports_optional_story_and_output_dir(self) -> None:
        default_args = run_pipeline.parse_args([])
        self.assertIsNone(default_args.story)
        self.assertIsNone(default_args.output_dir)
        custom_args = run_pipeline.parse_args([
            "--story",
            "channels/Untold_Reign/queued_story.json",
            "--output-dir",
            "channels/Untold_Reign/output_custom",
            "--skip-images",
        ])
        self.assertEqual(str(custom_args.story), "channels/Untold_Reign/queued_story.json")
        self.assertEqual(str(custom_args.output_dir), "channels/Untold_Reign/output_custom")
        self.assertTrue(custom_args.skip_images)

    def test_worker_colab_validates_uuid_paths_and_payload_limits(self) -> None:
        import worker_colab

        uid = "11111111-2222-3333-4444-555555555555"
        vid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        self.assertEqual(
            worker_colab.build_storage_object_path(uid, vid, "final.mp4"),
            f"{uid}/untold_reign/{vid}/final.mp4",
        )
        with self.assertRaises(ValueError):
            worker_colab.build_storage_object_path("../escape", vid, "final.mp4")
        with self.assertRaises(ValueError):
            worker_colab.build_storage_object_path(uid, "not-a-uuid", "final.mp4")

        self.assertTrue(worker_colab.is_payload_too_large_response(413, ""))
        self.assertTrue(
            worker_colab.is_payload_too_large_response(400, '{"code":"EntityTooLarge","message":"Payload too large"}')
        )
        self.assertFalse(worker_colab.is_payload_too_large_response(400, "Bad request"))

        fallback_story = worker_colab.resolve_story_payload({
            "title": "A Quiet King",
            "script": "A king watched his proud city. Then dawn arrived.",
            "story_json": {},
        })
        self.assertEqual(fallback_story["title"], "A Quiet King")
        self.assertEqual(len(fallback_story["scenes"]), 2)
        self.assertIn("KING", fallback_story["scenes"][0]["characters"])


if __name__ == "__main__":
    unittest.main()
