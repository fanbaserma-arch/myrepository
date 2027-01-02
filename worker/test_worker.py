"""
Lokale integratie- en eenheidstesten voor worker.py (zonder Supabase-calls).
Test beat-sanitatie, chunking, ASS-ondertiteling (geen overlap), ffprobe,
signalstats beginframe-check en FFmpeg eindmix (-16 LUFS spraak + -22 LUFS muziek).
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

# Mock externe netwerkpakketten indien lokaal niet geïnstalleerd (alleen FFmpeg-tests)
for mod_name in ("requests", "playwright", "playwright.sync_api"):
    if mod_name not in sys.modules:
        import types
        dummy = types.ModuleType(mod_name)
        if mod_name == "playwright.sync_api":
            dummy.sync_playwright = lambda: None
        sys.modules[mod_name] = dummy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import re  # noqa: E402
import colab_render  # noqa: E402
import music_selector  # noqa: E402
import scene_renderer  # noqa: E402
import worker  # noqa: E402


class WorkerLogicTests(unittest.TestCase):
    def test_sanitize_beats_enforces_poses_and_title_limit(self) -> None:
        raw = [
            {
                "say": "  Ze stopt plots met praten.  ",
                "title": "dit zijn zes woorden in totaal",
                "prop": "lightbulb",
                "figures": [
                    {"who": "a", "pose": "onbekende_ai_pose", "at": "left", "emotion": "curious"},
                    {"who": "b", "pose": "think", "at": "right", "emotion": "onbekende_emotie"},
                ],
                "arrow": {"from": "a", "to": "b"},
            }
        ]
        cleaned = worker.sanitize_beats(raw)
        self.assertEqual(len(cleaned), 1)
        self.assertEqual(cleaned[0]["say"], "Ze stopt plots met praten.")
        self.assertEqual(cleaned[0]["title"], "DIT ZIJN ZES WOORDEN IN")
        self.assertEqual(cleaned[0]["prop"], "lightbulb")
        self.assertEqual(cleaned[0]["figures"][0]["pose"], "idle")
        self.assertEqual(cleaned[0]["figures"][0].get("emotion"), "curious")
        self.assertEqual(cleaned[0]["figures"][1]["pose"], "think")
        self.assertNotIn("emotion", cleaned[0]["figures"][1])
        self.assertEqual(cleaned[0]["arrow"], {"from": "a", "to": "b"})

    def test_scene_renderer_geometry_and_timeline(self) -> None:
        for pose in scene_renderer.ALLOWED_POSES:
            g = scene_renderer.get_pose_geometry(pose, 18)
            self.assertEqual(len(g["leftLeg"]), 4)
            self.assertEqual(len(g["leftArm"]), 6)
            self.assertIn(scene_renderer.sanitize_emotion(None, pose), scene_renderer.ALLOWED_EMOTIONS)

        self.assertEqual(len(scene_renderer.ALLOWED_POSES), 49)
        self.assertEqual(len(scene_renderer.ALLOWED_EMOTIONS), 16)
        self.assertEqual(len(scene_renderer.ALLOWED_CAMERAS), 5)
        self.assertEqual(len(scene_renderer.ALLOWED_FIGURE_FX), 11)
        self.assertEqual(len(scene_renderer.ALLOWED_SCENIC_ACTIONS), 8)
        self.assertEqual(len(scene_renderer.ALLOWED_PROPS), 38)
        self.assertEqual(len(scene_renderer.ALLOWED_LIGHTINGS), 7)
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("punch"))
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("walk_and_punch"))
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("door_slam"))
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("hug"))
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("kiss"))
        self.assertIn("explain", scene_renderer.ALLOWED_POSES)
        self.assertIn("think", scene_renderer.ALLOWED_POSES)
        self.assertIn("climb_stairs", scene_renderer.ALLOWED_POSES)
        self.assertIn("whisper", scene_renderer.ALLOWED_POSES)
        self.assertEqual(scene_renderer.sanitize_prop("lightbulb"), "lightbulb")
        self.assertEqual(scene_renderer.sanitize_prop("broken_heart"), "broken_heart")
        self.assertEqual(scene_renderer.sanitize_prop("hourglass"), "hourglass")
        self.assertEqual(scene_renderer.sanitize_prop("like"), "like")
        self.assertEqual(scene_renderer.sanitize_prop("subscribe"), "subscribe")
        self.assertEqual(scene_renderer.sanitize_prop("bogus"), "none")
        self.assertEqual(scene_renderer.sanitize_lighting("spotlight"), "spotlight")
        self.assertEqual(scene_renderer.sanitize_lighting("horror"), "horror")
        self.assertEqual(scene_renderer.sanitize_lighting("bogus"), "default")

        lines = scene_renderer.wrap_title_lines("DIT IS EEN TESTTITEL", 13)
        self.assertEqual(lines, ["DIT IS EEN", "TESTTITEL"])

        beats = [
            {
                "say": "Een.",
                "title": "EEN",
                "prop": "lightbulb",
                "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}],
            },
            {
                "say": "Twee.",
                "title": "TWEE",
                "prop": "question",
                "figures": [{"who": "a", "pose": "think", "at": "left", "emotion": "curious"}],
            },
        ]
        ranges = scene_renderer.build_timeline_ranges(beats, [1.5, 2.0])
        self.assertEqual(ranges[0]["start_frame"], 0)
        self.assertEqual(ranges[-1]["end_frame"], round(3.5 * 30))
        b_idx, b_obj, lf = scene_renderer.find_beat_at_frame(ranges, 50)
        self.assertEqual(b_idx, 1)
        self.assertEqual(b_obj["title"], "TWEE")
        self.assertGreaterEqual(lf, 0)

        try:
            import PIL  # noqa: F401
            import numpy  # noqa: F401
        except ImportError:
            return

        with tempfile.TemporaryDirectory(prefix="piltest_") as tmp:
            out_mp4 = Path(tmp) / "pil.mp4"
            scene_renderer.render_chunk_pillow_mp4("9:16", beats, [1.5, 2.0], 0, 45, out_mp4, frame_step=2)
            info = worker.ffprobe_info(out_mp4)
            self.assertEqual(info["width"], 1080)
            self.assertEqual(info["height"], 1920)
            self.assertAlmostEqual(info["duration"], 1.5, delta=0.06)
            ok_blank, _ = worker.check_initial_frames_not_blank(out_mp4)
            self.assertTrue(ok_blank)

            action_beats = [
                {"say": "Walk and punch.", "title": "IMPACT", "prop": "fist", "lighting": "spotlight", "figures": [{"who": "a", "pose": "walk_and_punch", "at": "left"}, {"who": "b", "pose": "fall_shock", "at": "right"}]},
                {"say": "Slam door.", "title": "DOOR", "prop": "door", "lighting": "dramatic", "figures": [{"who": "a", "pose": "door_slam", "at": "left"}]},
                {"say": "Climb stairs.", "title": "LEVEL UP", "prop": "stairs", "lighting": "halo", "figures": [{"who": "a", "pose": "climb_stairs", "at": "left"}]},
                {"say": "Sit and think.", "title": "REFLECT", "prop": "hourglass", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "sit_think", "at": "center"}]},
            ]
            r_act = scene_renderer.FastStageRenderer("9:16", action_beats, [2.0, 1.5, 2.0, 1.5])
            for fr in (40, 75, 130, 185):
                buf = r_act.render_frame_rgb_bytes(fr)
                self.assertEqual(len(buf), 1080 * 1920 * 3)

            # Expressive upgrade: dragon shout, angry steam, clashing bubbles, overhead, close_up_eyes, check ending
            expr_beats = [
                {
                    "say": "Stop arguing now.",
                    "title": "STOP ARGUING NOW",
                    "prop": "flame",
                    "lighting": "dual_spot",
                    "camera": "normal",
                    "figures": [
                        {"who": "a", "pose": "shout", "at": "left", "emotion": "angry", "scale": 1.08, "fx": "dragon_shout"},
                        {"who": "b", "pose": "shout", "at": "right", "emotion": "angry", "scale": 1.08, "fx": "angry_steam"},
                    ],
                    "speechBubbles": [
                        {"who": "a", "text": "NO, YOU!", "style": "shout"},
                        {"who": "b", "text": "NOT TRUE!", "style": "shout"},
                    ],
                },
                {
                    "say": "Stop yourself right there.",
                    "title": "PAUSE BEFORE REACTING",
                    "prop": "clock",
                    "camera": "overhead",
                    "figures": [{"who": "a", "pose": "stop_hand", "at": "center", "emotion": "confident", "scale": 0.82}],
                },
                {
                    "say": "Watch their eyes.",
                    "title": "CHECK THEIR EYES",
                    "prop": "heart",
                    "camera": "close_up_eyes",
                    "cameraFocus": "a",
                    "figures": [{"who": "a", "pose": "think", "at": "center", "emotion": "in_love", "fx": "love_hearts"}],
                },
                {
                    "say": "Both feel relaxed now.",
                    "title": "WIN THE ROOM",
                    "prop": "check",
                    "camera": "normal",
                    "figures": [
                        {"who": "a", "pose": "nod", "at": "left", "emotion": "relaxed"},
                        {"who": "b", "pose": "uncross", "at": "right", "emotion": "relaxed"},
                    ],
                    "speechBubbles": [{"who": "a", "text": "✓", "style": "check"}],
                },
            ]
            r_expr = scene_renderer.FastStageRenderer("9:16", expr_beats, [1.8, 1.8, 1.8, 1.8])
            for fr in (0, 65, 120, 180):
                buf = r_expr.render_frame_rgb_bytes(fr)
                self.assertEqual(len(buf), 1080 * 1920 * 3)

            # Strikte 3-kleurencontrole (geel #F4E34A, wit #FFFFFF, zwart #07080c) + alle nieuwe overdreven acties/emoties
            scenic_beats = [
                {
                    "say": "Schreeuwen tegen groep aan tafel.",
                    "title": "NIET SCHREEUWEN",
                    "scenicAction": "table_group",
                    "lighting": "dramatic",
                    "figures": [{"who": "a", "pose": "shout", "at": "left", "emotion": "angry", "scale": 1.52, "fx": "dragon_shout"}],
                    "speechBubbles": [{"who": "a", "text": "NU LUISTEREN!", "style": "shout"}],
                },
                {
                    "say": "Afval op straat gooien.",
                    "title": "ONVERANTWOORD",
                    "scenicAction": "trash_bin",
                    "figures": [{"who": "a", "pose": "litter_trash", "at": "left", "emotion": "disgusted"}],
                },
                {
                    "say": "Manipuleren en masker dragen.",
                    "title": "CONTROLE EN SCHIJN",
                    "scenicAction": "puppet_strings",
                    "contrastTone": "wrong",
                    "figures": [
                        {"who": "a", "pose": "pull_strings", "at": "left", "emotion": "arrogant", "scale": 1.3},
                        {"who": "b", "pose": "wear_mask", "at": "right", "emotion": "ashamed", "scale": 0.78},
                    ],
                },
                {
                    "say": "Opscheppen en piekeren.",
                    "title": "EGO OF RUST",
                    "scenicAction": "pedestal",
                    "contrastTone": "right",
                    "figures": [
                        {"who": "a", "pose": "brag_tall", "at": "left", "emotion": "arrogant", "fx": "sparkles"},
                        {"who": "b", "pose": "cower_small", "at": "right", "emotion": "overwhelmed", "fx": "overthink_spiral"},
                    ],
                    "speechBubbles": [{"who": "a", "text": "✓", "style": "check"}],
                },
                {
                    "say": "Roddelen, telefoon staren, klok en verdriet.",
                    "title": "STILLE WAARHEID",
                    "scenicAction": "clock_giant",
                    "lighting": "warm_glow",
                    "figures": [
                        {"who": "a", "pose": "gossip_whisper", "at": "left", "emotion": "anxious", "fx": "sweat_drops"},
                        {"who": "b", "pose": "slump_sad", "at": "right", "emotion": "sad", "fx": "gloom_lines"},
                    ],
                },
                {
                    "say": "Alleen op telefoon staren.",
                    "title": "SCHERMGLANS",
                    "scenicAction": "phone_glow",
                    "figures": [{"who": "a", "pose": "scroll_phone", "at": "center", "emotion": "in_love"}],
                },
            ]
            sanitized_scenic = worker.sanitize_beats(scenic_beats)
            self.assertEqual(sanitized_scenic[0].get("scenicAction"), "table_group")
            self.assertEqual(sanitized_scenic[1]["figures"][0]["pose"], "litter_trash")
            self.assertEqual(sanitized_scenic[2]["figures"][1]["pose"], "wear_mask")

            import numpy as np

            r_sc = scene_renderer.FastStageRenderer("9:16", sanitized_scenic, [1.8] * len(sanitized_scenic))
            for fr in (15, 70, 125, 180, 235, 290):
                buf = r_sc.render_frame_rgb_bytes(fr)
                self.assertEqual(len(buf), 1080 * 1920 * 3)
                arr = np.frombuffer(buf, dtype=np.uint8).reshape(1920, 1080, 3).astype(np.int16)
                r_ch, g_ch, b_ch = arr[..., 0], arr[..., 1], arr[..., 2]
                # Sta warm-amber verlichting toe (R >= G >= B), maar strikt geen neon rood/roze, puur groen of felblauw
                vivid_red = np.count_nonzero((r_ch - g_ch > 90) & (g_ch < 90))
                vivid_green = np.count_nonzero((g_ch - r_ch > 25) & (g_ch - b_ch > 25))
                vivid_blue = np.count_nonzero((b_ch - r_ch > 25) & (b_ch - g_ch > 25))
                self.assertEqual(vivid_red, 0, f"Niet-toegestaan neon rood/roze gedetecteerd op frame {fr}")
                self.assertEqual(vivid_green, 0, f"Niet-toegestaan groen gedetecteerd op frame {fr}")
                self.assertEqual(vivid_blue, 0, f"Niet-toegestaan blauw gedetecteerd op frame {fr}")

        import viral_engine
        bad = viral_engine.validate_storyboard([
            {
                "say": "Yelling loudly. Follow for more!",
                "title": "DON'T NEED ARGUE",
                "prop": "heart",
                "figures": [{"who": "a", "pose": "shout", "at": "center", "emotion": "angry"}],
            }
        ])
        self.assertFalse(bad["ok"])
        self.assertTrue(bad["has_forbidden_outro"])
        self.assertTrue(any("clashes" in x for x in bad["scenes"][0]["issues"]))

    def test_compute_frame_chunks_splits_over_limit(self) -> None:
        durations = [12.0, 12.0, 12.0, 12.0, 12.0]  # 60s totaal bij MAX_CHUNK_SECONDS=35 -> 3 chunks (24s, 24s, 12s)
        chunks = worker.compute_frame_chunks(durations)
        self.assertEqual(len(chunks), 3)
        self.assertEqual(chunks[0]["start_frame"], 0)
        self.assertEqual(chunks[0]["end_frame"], chunks[1]["start_frame"])
        self.assertEqual(chunks[1]["end_frame"], chunks[2]["start_frame"])
        self.assertEqual(chunks[-1]["end_frame"], round(60.0 * worker.FPS))

    def test_mjpeg_image2pipe_frame_doubling_duration(self) -> None:
        with tempfile.TemporaryDirectory(prefix="mjtest_") as tmp:
            work = Path(tmp)
            frame_jpg = work / "frame.jpg"
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=#07080c:s=1080x1920:d=0.1",
                "-vf", "drawbox=x=440:y=700:w=200:h=400:color=white:t=fill",
                "-frames:v", "1", "-q:v", "3", str(frame_jpg),
            ])
            jpg_bytes = frame_jpg.read_bytes()
            out_mp4 = work / "pipe_out.mp4"
            proc = subprocess.Popen(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", "30", "-i", "-",
                    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p",
                    str(out_mp4),
                ],
                stdin=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            assert proc.stdin is not None
            total_frames = 45  # 1.50s op 30fps (oneven om laatste restframe te testen)
            for f in range(0, total_frames, 2):
                for _ in range(min(2, total_frames - f)):
                    proc.stdin.write(jpg_bytes)
            proc.stdin.close()
            rc = proc.wait()
            self.assertEqual(rc, 0)
            info = worker.ffprobe_info(out_mp4)
            self.assertEqual(info["width"], 1080)
            self.assertEqual(info["height"], 1920)
            self.assertAlmostEqual(info["duration"], 1.5, delta=0.08)
            ok_blank, _ = worker.check_initial_frames_not_blank(out_mp4)
            self.assertTrue(ok_blank)

    def test_render_bridge_http_post_streams_to_ffmpeg(self) -> None:
        import http.client
        import render_frames

        with tempfile.TemporaryDirectory(prefix="brtest_") as tmp:
            work = Path(tmp)
            (work / "index.html").write_text("<html>ok</html>", encoding="utf-8")
            frame_jpg = work / "frame.jpg"
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=#07080c:s=1080x1920:d=0.1",
                "-vf", "drawbox=x=440:y=700:w=200:h=400:color=white:t=fill",
                "-frames:v", "1", "-q:v", "3", str(frame_jpg),
            ])
            jpg_bytes = frame_jpg.read_bytes()
            out_mp4 = work / "bridge_out.mp4"
            proc = subprocess.Popen(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", "30", "-i", "-",
                    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p",
                    str(out_mp4),
                ],
                stdin=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            assert proc.stdin is not None
            state = {"stdin": proc.stdin, "written": 0, "total": 30, "next_log": 120, "t0": 0.0}
            httpd, port = render_frames._start_bridge_server(work, state)
            conn_idle = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            conn_post = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                # Simuleer open keep-alive verbinding #1 zoals Chrome dat doet voor HTML/JS
                conn_idle.request("GET", "/index.html")
                r_idle = conn_idle.getresponse()
                r_idle.read()
                self.assertEqual(r_idle.status, 200)

                for _ in range(15):
                    conn_post.request(
                        "POST",
                        "/frame?repeat=2",
                        body=jpg_bytes,
                        headers={"Content-Type": "image/jpeg", "Content-Length": str(len(jpg_bytes))},
                    )
                    resp = conn_post.getresponse()
                    self.assertEqual(resp.status, 200)
                    self.assertEqual(resp.read(), b"ok")
                proc.stdin.close()
                self.assertEqual(proc.wait(), 0)
            finally:
                conn_idle.close()
                conn_post.close()
                httpd.shutdown()
                httpd.server_close()

            info = worker.ffprobe_info(out_mp4)
            self.assertEqual(info["width"], 1080)
            self.assertEqual(info["height"], 1920)
            self.assertAlmostEqual(info["duration"], 1.0, delta=0.06)

    def test_ass_subtitles_monotonic_no_overlap(self) -> None:
        words = [
            {"word": "Iedereen", "start": 0.20, "end": 0.85},
            {"word": "kijkt", "start": 0.80, "end": 1.10},  # bewuste overlap van Whisper
            {"word": "stilte", "start": 1.35, "end": 1.60}, # sleutelwoord + gat ervoor
            {"word": "toe.", "start": 1.60, "end": 2.05},
        ]
        ass_text = worker.build_ass_subtitles(words, "9:16")
        self.assertIn("Style: Default,DejaVu Sans,90,", ass_text)
        self.assertIn(",48,76,450,1", ass_text)
        self.assertIn("&H004AE3F4&", ass_text)
        self.assertIn("&H00FFFFFF&", ass_text)
        self.assertIn("&H00000000&", ass_text)

        dialogues = [l for l in ass_text.splitlines() if l.startswith("Dialogue:")]
        # 1 dialogue event per word (4 woorden), waarbij telkens alleen het gesproken woord geel is en de rest wit
        self.assertEqual(len(dialogues), 4)
        for d in dialogues:
            self.assertEqual(d.count(r"\c&H004AE3F4&"), 1)
            self.assertGreaterEqual(d.count(r"\c&H00FFFFFF&"), 1)
        self.assertTrue(any(r"{\c&H004AE3F4&\3c&H00000000&}stilte" in d for d in dialogues))

        def to_cs(ts: str) -> int:
            h, m, rest = ts.split(":")
            s, cs = rest.split(".")
            return int(h) * 360000 + int(m) * 6000 + int(s) * 100 + int(cs)

        prev_end = 0
        for line in dialogues:
            parts = line.split(",", 9)
            st = to_cs(parts[1])
            en = to_cs(parts[2])
            self.assertGreater(en, st)
            self.assertGreaterEqual(st, prev_end)
            prev_end = en

    def test_music_mood_detection_and_synthesis(self) -> None:
        self.assertEqual(
            music_selector.detect_music_mood("Plots valt er een ongemakkelijke stilte en neemt angst het over."),
            "tension",
        )
        self.assertEqual(
            music_selector.detect_music_mood("Na die plot twist en het verraad kwam het geheim uit."),
            "suspense_pulse",
        )
        self.assertEqual(
            music_selector.detect_music_mood("Een warme knuffel en liefde maken de relatie sterker."),
            "warm_piano",
        )
        self.assertEqual(
            music_selector.detect_music_mood("Op een gezellig feestje met vrienden wordt het gesprek lekker relaxed."),
            "relaxed",
        )
        self.assertEqual(
            music_selector.detect_music_mood("Adem rustig in en luister kalm met geduld."),
            "calm",
        )
        self.assertEqual(
            music_selector.detect_music_mood("Bekijk dit principe en de strategie stap voor stap."),
            "focus",
        )
        self.assertEqual(
            music_selector.detect_music_mood("Na al het verdriet en de breuk bleef alleen gemis."),
            "melancholic",
        )

        with tempfile.TemporaryDirectory(prefix="mtest_") as tmp:
            work = Path(tmp)
            none_path, _ = music_selector.resolve_background_music("auto:none", "Test", 5.0, work)
            self.assertIsNone(none_path)

            all_moods = ("noir_cinema", "tension", "suspense_pulse", "relaxed", "warm_piano", "hopeful", "melancholic", "focus", "calm")
            for mood in all_moods:
                p = music_selector.generate_procedural_bgm_wav(mood, 3.2, work / f"{mood}.wav")
                self.assertTrue(p.exists())
                info = worker.ffprobe_info(p)
                self.assertTrue(info["has_audio"])
                self.assertGreaterEqual(info["duration"], 2.8)

            sfx_beats = [
                {"say": "Eerste.", "prop": "lightbulb", "figures": [{"who": "a", "pose": "explain", "at": "center"}]},
                {"say": "Tweede.", "prop": "fist", "figures": [{"who": "a", "pose": "punch", "at": "left"}, {"who": "b", "pose": "step_back", "at": "right"}]},
                {"say": "Derde.", "prop": "heart", "figures": [{"who": "a", "pose": "hug", "at": "left"}, {"who": "b", "pose": "hug", "at": "right"}]},
            ]
            sfx_p = music_selector.generate_subtle_sfx_wav(sfx_beats, [2.5, 2.5, 2.5], 7.5, work / "sfx.wav")
            self.assertIsNotNone(sfx_p)
            sfx_info = worker.ffprobe_info(sfx_p)
            self.assertTrue(sfx_info["has_audio"])
            self.assertGreaterEqual(sfx_info["duration"], 7.0)

    def test_beat_voice_profile_variation(self) -> None:
        # Strikte stemvergrendeling: ELKE vertelbeat krijgt exact dezelfde rate, pitch (+0Hz), volume (+0%) en geen per-beat EQ
        narrator_beats = [
            {"say": "STOP daar nu meteen mee!", "prop": "exclamation", "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}]},
            {"say": 'En toen zei ze: "Dit moet je echt onthouden."', "figures": [{"who": "a", "pose": "point", "at": "left", "emotion": "confident"}]},
            {"say": "Waarom werkt dat eigenlijk zo?", "figures": [{"who": "a", "pose": "think", "at": "center", "emotion": "curious"}]},
            {"say": "Let goed op dit gevaar.", "figures": [{"who": "a", "pose": "step_back", "at": "center", "emotion": "tense"}]},
            {"say": "Het grootste geheim zit vanbinnen.", "figures": [{"who": "a", "pose": "lean_in", "at": "center"}]},
            {"say": "Dat voelt meteen veel fijner.", "prop": "heart", "figures": [{"who": "a", "pose": "nod", "at": "center", "emotion": "happy"}]},
        ]
        profiles = [worker.compute_beat_voice_profile(b, "normaal") for b in narrator_beats]
        for p in profiles:
            self.assertEqual(p["rate"], "-6%")
            self.assertEqual(p["pitch"], "+0Hz")
            self.assertEqual(p["volume"], "+0%")
            self.assertEqual(p["af"], "")
            self.assertFalse(p["pause_before"])
            self.assertEqual(p["mode"], "narrator")

        # Enkele aanhalingstekens triggeren GEEN stemwissel meer (voorkomt ongewenste stemglitch)
        nv_sq, is_sq, _ = worker.resolve_beat_speaker_voice({"say": "'Soms denk je dat het helpt.'"}, "nl-NL-FennaNeural")
        self.assertEqual(nv_sq, "nl-NL-FennaNeural")
        self.assertFalse(is_sq)
        self.assertIsNone(scene_renderer.detect_dialogue_info({"say": "'Soms denk je dat het helpt.'"}))

        # Vertelzinnen blijven altijd op de hoofdstem; alleen expliciete dialoog schakelt over + krijgt tekstwolkje
        nv, is_ch, _ = worker.resolve_beat_speaker_voice({"say": "De meeste mensen blijven dan stil."}, "en-US-AndrewNeural")
        self.assertEqual(nv, "en-US-AndrewNeural")
        self.assertFalse(is_ch)

        quote_beat = {
            "say": '"Stop explaining everything."',
            "figures": [
                {"who": "a", "pose": "idle", "at": "left"},
                {"who": "b", "pose": "explain", "at": "right"},
            ],
        }
        cv, is_ch2, clean2 = worker.resolve_beat_speaker_voice(quote_beat, "en-US-AndrewNeural")
        self.assertEqual(cv, "en-US-AvaNeural")
        self.assertTrue(is_ch2)
        self.assertEqual(clean2, "Stop explaining everything.")
        dlg_sr = scene_renderer.detect_dialogue_info(quote_beat)
        self.assertIsNotNone(dlg_sr)
        self.assertEqual(dlg_sr["who"], "b")
        self.assertEqual(dlg_sr["text"], "Stop explaining everything.")

        # Gele hoofdpersoon ('a') krijgt ALTIJD een lichte mannelijke stem die ANDERS is dan de verteller
        main_char_beat = {
            "say": "You: Never back down cleanly.",
            "figures": [
                {"who": "a", "pose": "shield_pose", "at": "left"},
                {"who": "b", "pose": "step_back", "at": "right"},
            ],
        }
        mv_en, is_ch_en, clean_en = worker.resolve_beat_speaker_voice(main_char_beat, "en-US-AndrewNeural")
        self.assertEqual(mv_en, "en-US-SteffanNeural")
        self.assertNotEqual(mv_en, "en-US-AndrewNeural")
        self.assertTrue(is_ch_en)
        self.assertEqual(clean_en, "Never back down cleanly.")
        mv_en2, _, _ = worker.resolve_beat_speaker_voice(main_char_beat, "en-US-SteffanNeural")
        self.assertEqual(mv_en2, "en-US-DavisNeural")
        mv_nl, is_ch_nl, _ = worker.resolve_beat_speaker_voice(main_char_beat, "nl-NL-FennaNeural")
        self.assertEqual(mv_nl, "nl-NL-MaartenNeural")
        mv_nl2, _, _ = worker.resolve_beat_speaker_voice(main_char_beat, "nl-NL-MaartenNeural")
        self.assertEqual(mv_nl2, "nl-BE-ArnaudNeural")

        # Gedachten en uitspraken van 'someone'/'she'/'they'/'the other person' worden aan persoon 'b' toegeschreven
        thought_beat = {
            "say": "Someone is deciding whether they like you.",
            "figures": [{"who": "a", "pose": "walk_toward", "at": "center"}],
        }
        sanitized_thought = worker.sanitize_beats([thought_beat])[0]
        self.assertEqual(len(sanitized_thought["figures"]), 2)
        self.assertEqual(sanitized_thought["figures"][1]["who"], "b")
        self.assertEqual(sanitized_thought["figures"][1]["pose"], "think")
        self.assertEqual(sanitized_thought["speechBubbles"][0]["who"], "b")
        self.assertEqual(sanitized_thought["speechBubbles"][0]["style"], "thought")

        # Positieve gevoelens mogen NOOIT een terugdeinzende 'step_back'/'walk_away'/'broken_heart' actie krijgen
        contradictory_beat = {
            "say": "She warms up and starts liking you more.",
            "prop": "broken_heart",
            "figures": [
                {"who": "a", "pose": "lean_in", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "step_back", "at": "right", "emotion": "tense", "gender": "girl"},
            ],
        }
        sanitized_warm = worker.sanitize_beats([contradictory_beat])[0]
        self.assertNotIn(sanitized_warm["figures"][1]["pose"], ("step_back", "walk_away", "arms_crossed", "turn_away"))
        self.assertEqual(sanitized_warm["figures"][1]["emotion"], "happy")
        self.assertEqual(sanitized_warm["prop"], "heart")

        prefix_beat = {
            "say": "Zij: Dat bedoelde ik niet.",
            "figures": [
                {"who": "a", "pose": "idle", "at": "left"},
                {"who": "b", "pose": "point", "at": "right"},
            ],
        }
        cv_nl, is_ch3, clean3 = worker.resolve_beat_speaker_voice(prefix_beat, "nl-NL-FennaNeural")
        self.assertEqual(cv_nl, "nl-BE-DenaNeural")
        self.assertTrue(is_ch3)
        self.assertEqual(clean3, "Dat bedoelde ik niet.")
        self.assertEqual(scene_renderer.detect_dialogue_info(prefix_beat)["who"], "b")

        # Controleer dat tekstwolkje + pratende mond renderen zonder fouten
        lines = scene_renderer.wrap_bubble_lines("Dat bedoelde ik helemaal niet hoor!", max_chars=18, max_lines=3)
        self.assertGreaterEqual(len(lines), 2)
        self.assertLessEqual(len(lines), 3)

        try:
            import PIL  # noqa: F401
            import numpy  # noqa: F401
            r = scene_renderer.FastStageRenderer("9:16", [prefix_beat], [2.0])
            buf = r.render_frame_rgb_bytes(10)
            self.assertEqual(len(buf), 1080 * 1920 * 3)
        except ImportError:
            pass

        with tempfile.TemporaryDirectory(prefix="vftest_") as tmp:
            work = Path(tmp)
            sample_mp3 = work / "sample.mp3"
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "sine=frequency=320:sample_rate=44100:duration=0.4",
                "-c:a", "libmp3lame", str(sample_mp3),
            ])
            out_wav = work / "narrator.wav"
            worker.convert_beat_mp3_to_wav(sample_mp3, out_wav, "")
            info = worker.ffprobe_info(out_wav)
            self.assertTrue(info["has_audio"])
            self.assertGreater(info["duration"], 0.2)

    def test_tts_no_pronunciation_normalization(self) -> None:
        beat = {
            "say": "NO! STOP using AI blindly. No. Just say no.",
            "prop": "exclamation",
            "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}],
        }
        profile = worker.compute_beat_voice_profile(beat, "normaal")
        self.assertEqual(profile["mode"], "narrator")
        self.assertEqual(profile["pitch"], "+0Hz")
        self.assertEqual(profile["volume"], "+0%")
        spoken = worker._prepare_expressive_tts_text(beat["say"], profile["mode"])
        self.assertNotIn("NO", spoken)
        self.assertNotIn("STOP", spoken)
        self.assertNotIn("No.", spoken)
        self.assertIn("no!", spoken)
        self.assertIn("stop", spoken)
        self.assertIn("AI", spoken)
        self.assertIn("No,", spoken)

    def test_colab_render_pipeline_without_supabase(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ctest_") as tmp:
            work = Path(tmp)
            fake_dist = work / "dist"
            fake_dist.mkdir()
            out_mp4 = work / "colab_out.mp4"

            orig_tts = worker.generate_beat_tts_mp3
            orig_wh = worker.run_whisper_timestamps
            orig_ren = colab_render.render_frames.render_chunk_mp4
            try:
                def fake_tts(text: str, voice: str, rate: str, out_mp3: Path, **_kwargs) -> None:
                    worker.run_cmd([
                        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                        "-f", "lavfi", "-i", "sine=frequency=240:sample_rate=44100:duration=1.6",
                        "-c:a", "libmp3lame", str(out_mp3),
                    ])

                def fake_whisper(wav_path: Path, voice_name: str, **_kwargs):
                    return [
                        {"word": "Rustig", "start": 0.05, "end": 0.45},
                        {"word": "uitleggen", "start": 0.45, "end": 0.90},
                        {"word": "zonder", "start": 0.90, "end": 1.25},
                        {"word": "database.", "start": 1.25, "end": 1.60},
                    ]

                def fake_chunk(dist_dir, fmt, beats, tempo, beat_durations, start_frame, end_frame, out_mp4, **_kwargs):
                    dur = max(1.0, (end_frame - start_frame) / 30.0)
                    worker.run_cmd([
                        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                        "-f", "lavfi", "-i", f"color=c=#07080c:s=1080x1920:r=30:d={dur:.2f}",
                        "-vf", "drawbox=x=440:y=700:w=200:h=400:color=white:t=fill",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(out_mp4),
                    ])

                worker.generate_beat_tts_mp3 = fake_tts
                worker.run_whisper_timestamps = fake_whisper
                colab_render.render_frames.render_chunk_mp4 = fake_chunk

                project = {
                    "title": "Colab Test",
                    "script": "Rustig uitleggen zonder database.",
                    "format": "9:16",
                    "tempo": "normaal",
                    "voice": "nl-NL-FennaNeural",
                    "music_path": "auto:calm",
                    "beats": [
                        {
                            "say": "Rustig uitleggen zonder database.",
                            "figures": [{"who": "a", "pose": "explain", "at": "center"}],
                            "title": "ZONDER DATABASE",
                        }
                    ],
                }
                colab_render.render_project_to_mp4(project, out_mp4, fake_dist)
                info = worker.ffprobe_info(out_mp4)
                self.assertEqual(info["width"], 1080)
                self.assertEqual(info["height"], 1920)
                self.assertTrue(info["has_audio"])

                # Verifieer dat waarschuwing uit kwaliteitscheck (passief idle frame 1) het renderen NIET blokkeert
                warn_project = {
                    **project,
                    "beats": [{"say": "Rustig uitleggen zonder database.", "figures": [{"who": "a", "pose": "idle", "at": "center"}], "title": ""}],
                }
                warn_out = work / "with_warning.mp4"
                colab_render.render_project_to_mp4(warn_project, warn_out, fake_dist)
                self.assertTrue(warn_out.exists() and warn_out.stat().st_size > 0)
            finally:
                worker.generate_beat_tts_mp3 = orig_tts
                worker.run_whisper_timestamps = orig_wh
                colab_render.render_frames.render_chunk_mp4 = orig_ren

    def test_ffmpeg_checking_and_final_mix_pipeline(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wtest_") as tmp:
            work = Path(tmp)
            # 1. Test dat een puur zwart frame afgekeurd wordt
            blank_mp4 = work / "blank.mp4"
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=#07080c:s=1080x1920:r=30:d=1.0",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", str(blank_mp4),
            ])
            ok_blank, ymax_blank = worker.check_initial_frames_not_blank(blank_mp4)
            self.assertFalse(ok_blank, f"Zwart frame had afgekeurd moeten worden (YMAX={ymax_blank})")

            # 2. Test helder beeld (wit blok zoals pictogram + gele titel) -> moet slagen
            lit_mp4 = work / "lit.mp4"
            vo_wav = work / "vo.wav"
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=#07080c:s=1080x1920:r=30:d=4.0",
                "-vf", "drawbox=x=440:y=700:w=200:h=400:color=white:t=fill",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", str(lit_mp4),
            ])
            ok_lit, ymax_lit = worker.check_initial_frames_not_blank(lit_mp4)
            self.assertTrue(ok_lit, f"Zichtbaar beeld had moeten slagen (YMAX={ymax_lit})")

            # 3. Genereer synthetische stem en procedurele muziek om volledige mix + subtiel niveau te testen
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "sine=frequency=220:sample_rate=44100:duration=4.0",
                "-c:a", "pcm_s16le", str(vo_wav),
            ])
            bgm_wav, desc = music_selector.resolve_background_music(
                "auto:tension",
                "Plots neemt spanning toe en maak je een fout.",
                4.0,
                work,
            )
            self.assertIsNotNone(bgm_wav)
            self.assertTrue(desc)

            ass_path = work / "subs.ass"
            ass_path.write_text(
                worker.build_ass_subtitles(
                    [
                        {"word": "Stilte", "start": 0.1, "end": 0.6},
                        {"word": "is", "start": 0.6, "end": 0.9},
                        {"word": "een", "start": 0.9, "end": 1.2},
                        {"word": "uitnodiging.", "start": 1.2, "end": 1.8},
                    ],
                    "9:16",
                ),
                encoding="utf-8",
            )
            final_mp4 = work / "final_music.mp4"
            worker.mix_final_video(lit_mp4, vo_wav, ass_path, final_mp4, work, bgm_wav)
            info = worker.ffprobe_info(final_mp4)
            self.assertEqual(info["width"], 1080)
            self.assertEqual(info["height"], 1920)
            self.assertTrue(info["has_audio"])
            self.assertLess(abs(info["duration"] - 4.0), 0.25)

            # Controleer via ebur128 dat music_norm veel zachter is dan voice_norm (subtiele achtergrond)
            def measure_lufs(p: Path) -> float:
                proc = subprocess.run(
                    ["ffmpeg", "-hide_banner", "-i", str(p), "-af", "ebur128", "-f", "null", "-"],
                    capture_output=True,
                    text=True,
                )
                matches = re.findall(r"I:\s*(-?[0-9.]+)\s*LUFS", proc.stderr or "")
                return float(matches[-1])

            vo_lufs = measure_lufs(work / "voice_norm.wav")
            bgm_lufs = measure_lufs(work / "music_norm.wav")
            self.assertGreater(vo_lufs - bgm_lufs, 8.0, f"Muziek ({bgm_lufs}) moet veel zachter zijn dan stem ({vo_lufs})")

            final_nomusic = work / "final_nomusic.mp4"
            worker.mix_final_video(lit_mp4, vo_wav, ass_path, final_nomusic, work, None)
            info2 = worker.ffprobe_info(final_nomusic)
            self.assertTrue(info2["has_audio"])

    def test_viral_engine_and_thumbnail_picker(self) -> None:
        import autopilot
        import thumbnail_picker
        import viral_engine

        lint_bad = viral_engine.lint_short_title("DIT IS EEN VEEL TE LANGE TITEL MET #SHORTS ERIN VOOR TESTEN")
        self.assertNotIn("#SHORTS", lint_bad["title"])
        self.assertLess(lint_bad["score"], 20)

        payload = viral_engine.build_viral_short_payload(
            "Waarom stilte werkt",
            locked_voice="nl-NL-FennaNeural",
            language="nl",
            loop_endings=True,
        )
        self.assertEqual(payload["voice"], "nl-NL-FennaNeural")
        self.assertEqual(payload["format"], "9:16")
        self.assertIn(payload["hook_type"], viral_engine.HOOK_TYPES)
        self.assertEqual(payload["template_version"], viral_engine.TEMPLATE_VERSION)
        self.assertEqual(len(payload["hook_candidates"]), 5)
        self.assertTrue(all(h["words"] <= 9 for h in payload["hook_candidates"]))
        self.assertIsNotNone(payload["research_citation"])
        self.assertFalse(payload["quality_check"]["blocked"])
        self.assertTrue(55 <= payload["quality_check"]["word_count"] <= 70)
        self.assertTrue(20.0 <= payload["quality_check"]["estimated_seconds"] <= 26.0)
        self.assertLessEqual(payload["quality_check"]["max_shot_sec"], 4.5)
        self.assertGreater(payload["words_per_second"], 0)
        self.assertTrue(payload["audit"]["has_seamless_loop"])
        self.assertGreaterEqual(payload["audit"]["total_score"], 75)
        self.assertEqual(payload["audit"]["blockers"], [])

        # Kwaliteitscheck blokkeert overtredingen (te lang, >70 woorden, hook >9 woorden, shot >2.5s)
        bad_beat = {"say": " ".join(["woord"] * 18), "figures": [{"who": "a", "pose": "idle", "at": "center"}]}
        bad_qc = viral_engine.run_quality_check(
            "Test titel",
            [bad_beat] * 5,
            tempo="rustig",
            research_citation=None,
        )
        self.assertTrue(bad_qc["blocked"])
        self.assertTrue(bad_qc["flagged_no_research"])

        # Engels topic met per ongeluk NL-stem moet automatisch naar Engels + Andrew/Jenny schakelen
        en_payload = viral_engine.build_viral_short_payload(
            "How to make people respect you without begging",
            locked_voice="nl-NL-MaartenNeural",
            language="nl",
        )
        self.assertEqual(en_payload["language"], "en")
        self.assertEqual(en_payload["voice"], "en-GB-RyanNeural")
        self.assertEqual(en_payload["beats"][0].get("lighting"), "spotlight")
        self.assertEqual(en_payload["beats"][-1].get("lighting"), "halo")
        self.assertFalse(en_payload["quality_check"]["blocked"])

        fb_words = worker.build_fallback_whisper_words(en_payload["beats"][:2], [2.0, 2.5])
        self.assertGreater(len(fb_words), 5)
        self.assertEqual(worker.detect_text_language(" ".join(w["word"] for w in fb_words), "nl"), "en")

        # Controleer dat alle 3 hook-types echt andere openingszinnen genereren
        openers = {
            viral_engine.build_viral_short_payload("Why silence works", hook_type=ht)["beats"][0]["say"]
            for ht in viral_engine.HOOK_TYPES
        }
        self.assertGreaterEqual(len(openers), 2)

        # Kleine steekproef (< 5 / < 10) blijft eerlijk 'baseline' / 'vuistregel'
        insights_small = viral_engine.analyze_channel_performance([
            {"video_id": "v1", "title": "Waarom stilte respect afdwingt", "duration_sec": 26, "views": 18000, "engaged_views": 9500, "avg_view_percentage": 96.0},
            {"video_id": "v2", "title": "De 3 seconden stilte regel", "duration_sec": 29, "views": 14000, "engaged_views": 7200, "avg_view_percentage": 91.5},
            {"video_id": "v3", "title": "Veel te lange uitleg", "duration_sec": 56, "views": 1200, "engaged_views": 500, "avg_view_percentage": 52.0},
        ])
        self.assertFalse(insights_small["has_sufficient_data"])
        self.assertEqual(insights_small["phase"], "baseline")
        self.assertEqual(insights_small["evidence_level"], "vuistregel")
        self.assertEqual(insights_small["median_engaged_views"], 7200)

        # Voldoende power (>=8 per variant in 2 varianten) -> 'getest'
        powered_rows = []
        for i in range(8):
            powered_rows.append({
                "video_id": f"a{i}",
                "title": "Waarom stilte respect afdwingt",
                "duration_sec": 26,
                "views": 15000,
                "engaged_views": 8000,
                "avg_view_percentage": 92.0,
                "hook_type": "claim_contrast",
            })
            powered_rows.append({
                "video_id": f"b{i}",
                "title": "Veel te lange uitleg over alles",
                "duration_sec": 52,
                "views": 3000,
                "engaged_views": 1100,
                "avg_view_percentage": 54.0,
                "hook_type": "question_curiosity",
            })
        insights_pow = viral_engine.analyze_channel_performance(powered_rows)
        self.assertTrue(insights_pow["has_sufficient_data"])
        self.assertEqual(insights_pow["evidence_level"], "getest")
        self.assertIn("stilte", insights_pow["winning_hook_keywords"])
        self.assertLessEqual(insights_pow["best_duration_max_sec"], 36)

        # Lengteklassen (D2Q)
        self.assertEqual(viral_engine.duration_bucket(20), "kort (<=25s)")
        self.assertEqual(viral_engine.duration_bucket(32), "midden (26-40s)")
        self.assertEqual(viral_engine.duration_bucket(48), "lang (41-60s)")

        # Thompson sampling bandit kiest geldige arm en benut hoge scores bij floor=0
        import random
        chosen_arm = viral_engine.pick_hook_type_bandit(
            {"claim_contrast": [90.0] * 12, "question_curiosity": [25.0] * 12},
            floor=0.0,
            rng=random.Random(42),
        )
        self.assertEqual(chosen_arm, "claim_contrast")

        # Retentiecurve koppelen aan beats (flagt daling > 1.5x mediaan)
        sample_beats = [
            {"say": "Eerste.", "prop": "exclamation", "figures": [{"who": "a", "pose": "hands_up", "at": "center"}]},
            {"say": "Tweede.", "prop": "clock", "figures": [{"who": "a", "pose": "think", "at": "center"}]},
            {"say": "Derde.", "prop": "lightbulb", "figures": [{"who": "a", "pose": "point", "at": "center"}]},
        ]
        curve = [
            {"ratio": 0.0, "audienceWatchRatio": 1.0},
            {"ratio": 0.33, "audienceWatchRatio": 0.90},
            {"ratio": 0.67, "audienceWatchRatio": 0.45},  # grote daling van 0.45 in beat 2!
            {"ratio": 1.0, "audienceWatchRatio": 0.38},
        ]
        flags, hook_2s = viral_engine.flag_weak_beats_from_retention_curve(sample_beats, [3.0, 3.0, 3.0], curve)
        self.assertIsNotNone(hook_2s)
        self.assertEqual(len(flags), 3)
        self.assertFalse(flags[0]["flagged"])
        self.assertTrue(flags[1]["flagged"])
        self.assertFalse(flags[2]["flagged"])

        # Strikte private fallback voor YouTube uploads (beleid sinds 2 nov 2026)
        self.assertEqual(autopilot._normalize_privacy_status(None), "private")
        self.assertEqual(autopilot._normalize_privacy_status(""), "private")
        self.assertEqual(autopilot._normalize_privacy_status("invalid_value"), "private")
        self.assertEqual(autopilot._normalize_privacy_status("unlisted"), "unlisted")
        self.assertEqual(autopilot._normalize_privacy_status("public"), "public")

        cands = thumbnail_picker.pick_candidate_timestamps(payload["beats"], [2.2] * len(payload["beats"]), 15.4)
        self.assertEqual(len(cands), 3)
        self.assertEqual([c["slot"] for c in cands], ["hook", "peak", "climax"])

        self.assertEqual(autopilot._parse_iso_duration("PT1M12S"), 72)
        self.assertEqual(autopilot._parse_iso_duration("PT28S"), 28)
        self.assertTrue(autopilot._should_generate_now({"shorts_per_day": 1, "last_run_at": None}))
        self.assertFalse(
            autopilot._should_generate_now({
                "shorts_per_day": 1,
                "last_run_at": "2099-01-01T00:00:00+00:00",
            })
        )

        import connect_youtube

        url = connect_youtube.build_auth_url("cid123", "st456", "shivangoat@gmail.com")
        self.assertIn("login_hint=shivangoat%40gmail.com", url)
        self.assertIn("access_type=offline", url)
        self.assertIn("youtube.upload", url)
        self.assertIn("yt-analytics.readonly", url)

        self.assertFalse(autopilot._is_approval_due({"approved": False, "scheduledPublishAtUtc": "2020-01-01T00:00:00Z"}))
        self.assertFalse(autopilot._is_approval_due({"approved": True, "scheduledPublishAtUtc": "2099-01-01T00:00:00Z"}))
        self.assertTrue(autopilot._is_approval_due({"approved": True, "scheduledPublishAtUtc": "2020-01-01T00:00:00Z"}))

    def test_upsert_analytics_snapshots_fallback(self) -> None:
        import autopilot

        captured = []

        class FakeResp:
            def __init__(self, status_code: int, text: str = ""):
                self.status_code = status_code
                self.text = text

        def fake_post(url, params=None, headers=None, json=None, timeout=None):
            captured.append(json)
            if len(captured) == 1:
                return FakeResp(400, "column retention_curve does not exist")
            return FakeResp(200, "ok")

        had_post = hasattr(autopilot.requests, "post")
        orig_post = getattr(autopilot.requests, "post", None)
        orig_url = autopilot.SUPABASE_URL
        orig_key = autopilot.SUPABASE_SERVICE_KEY
        try:
            autopilot.SUPABASE_URL = "https://example.supabase.co"
            autopilot.SUPABASE_SERVICE_KEY = "test-key"
            autopilot.requests.post = fake_post
            autopilot._upsert_analytics_snapshots("u1", [{
                "video_id": "vid1",
                "title": "Test Short",
                "published_at": "2026-12-20T00:00:00Z",
                "duration_sec": 28,
                "views": 1389,
                "engaged_views": 980,
                "shares": 14,
                "subscribers_lost": 1,
                "likes": 45,
                "comments": 3,
                "avg_view_duration_sec": 24.5,
                "avg_view_percentage": 87.5,
                "subscribers_gained": 9,
                "retention_curve": [{"ratio": 0.0, "audienceWatchRatio": 1.0}],
            }])
        finally:
            if had_post:
                autopilot.requests.post = orig_post
            else:
                delattr(autopilot.requests, "post")
            autopilot.SUPABASE_URL = orig_url
            autopilot.SUPABASE_SERVICE_KEY = orig_key

        self.assertEqual(len(captured), 2)
        self.assertIn("retention_curve", captured[0][0])
        self.assertIn("engaged_views", captured[0][0])
        self.assertNotIn("retention_curve", captured[1][0])
        self.assertEqual(captured[1][0]["avg_view_percentage"], 87.5)

    def test_smart_topic_psychology_and_script_variety(self) -> None:
        import random
        import viral_engine

        # Similarity voorkomt herhaling van reeds geposte Shorts
        sim = viral_engine.compute_title_similarity(
            "How To Be Missed Every Day (Without Texting First)",
            "Make People Miss You Every Day",
        )
        self.assertGreaterEqual(sim, 0.45)

        yt_metrics = [
            {"video_id": "a1", "title": "How To Make Them Chase You (Without Playing Games)", "duration_sec": 26, "views": 32000, "avg_view_percentage": 92.0},
            {"video_id": "a2", "title": "Dating chemistry without chasing", "duration_sec": 25, "views": 26000, "avg_view_percentage": 90.0},
            {"video_id": "a3", "title": "Attraction through calm love tension", "duration_sec": 27, "views": 29000, "avg_view_percentage": 91.0},
            {"video_id": "b1", "title": "Fun conversation small talk tips", "duration_sec": 29, "views": 1100, "avg_view_percentage": 64.0},
            {"video_id": "b2", "title": "How to talk without awkward silence", "duration_sec": 30, "views": 980, "avg_view_percentage": 61.0},
            {"video_id": "b3", "title": "Make conversation feel fun", "duration_sec": 31, "views": 1200, "avg_view_percentage": 63.0},
        ]
        insights = viral_engine.analyze_channel_performance(yt_metrics)
        self.assertEqual(insights["theme_summary"]["leading_theme"], "liefde")

        # Met lage rng (geen explore) kiest systeem voorzichtig een NIEUWE vraag uit liefde
        pick_win = viral_engine.select_smart_topic_with_reason(
            topics=[],
            used_titles=["How To Be Missed Every Day (Without Texting First)"],
            insights=insights,
            yt_metrics=yt_metrics,
            rng=random.Random(10),  # 0.57 > 0.25 -> kiest winnende richting
        )
        self.assertEqual(pick_win["theme"], "liefde")
        self.assertNotIn("chase", pick_win["topic"].lower())
        self.assertNotIn("missed every day", pick_win["topic"].lower())

        # Thema-gevarieerde scripts zijn wezenlijk verschillend
        p_love = viral_engine.build_viral_short_payload("How To Text With Subtle Tension (Without Being Needy)")
        p_bound = viral_engine.build_viral_short_payload("How To Walk Away With Dignity (Without Explaining Why)")
        self.assertNotEqual(p_love["script"], p_bound["script"])
        self.assertTrue(any(b.get("prop") == "heart" for b in p_love["beats"]))
        self.assertTrue(any(any(f.get("pose") in ("door_slam", "walk_and_punch", "shield_pose") for f in b.get("figures", [])) for b in p_bound["beats"]))

    def test_unspoken_standard_frame0_and_silence_trim(self) -> None:
        # 1. Stiltes > 0.25s worden daadwerkelijk uit de voice-over geknipt
        with tempfile.TemporaryDirectory(prefix="siltest_") as tmp:
            work = Path(tmp)
            p1 = work / "p1.wav"
            sil = work / "sil.wav"
            p2 = work / "p2.wav"
            combined_mp3 = work / "combined.mp3"
            trimmed_wav = work / "trimmed.wav"

            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "sine=frequency=340:sample_rate=44100:duration=0.45",
                "-c:a", "pcm_s16le", str(p1),
            ])
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                "-t", "0.95", "-c:a", "pcm_s16le", str(sil),
            ])
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=0.45",
                "-c:a", "pcm_s16le", str(p2),
            ])
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(sil), "-i", str(p1), "-i", str(p2), "-i", str(sil),
                "-filter_complex", "[0:a][1:a][2:a][3:a]concat=n=4:v=0:a=1[aout]",
                "-map", "[aout]", "-c:a", "libmp3lame", str(combined_mp3),
            ])
            before_info = worker.ffprobe_info(combined_mp3)
            trim_lead = worker.convert_beat_mp3_to_wav(combined_mp3, trimmed_wav, "", trim_silence=True)
            after_info = worker.ffprobe_info(trimmed_wav)
            # Aanloop- en uitloopstilte worden exact weggeknipt (geen interne pauzes verwijderd!)
            self.assertGreater(trim_lead, 0.85)
            self.assertLess(after_info["duration"], before_info["duration"] - 1.5)

        # 2. Frame 0 hook-titel is direct volledig zichtbaar (geen fade-in)
        try:
            import numpy as np
        except ImportError:
            return
        beats = [
            {
                "say": "Never beg for attention when silence speaks louder.",
                "title": "STOP CHASING",
                "prop": "broken_heart",
                "lighting": "spotlight",
                "figures": [{"who": "a", "pose": "lean_in", "at": "center"}],
            }
        ]
        renderer = scene_renderer.FastStageRenderer("9:16", beats, [2.0])
        buf = renderer.render_frame_rgb_bytes(0)
        arr = np.frombuffer(buf, dtype=np.uint8).reshape((1920, 1080, 3))
        top_title_band = arr[80:460, :, :]
        bright_pixels = int(np.sum(np.max(top_title_band, axis=2) > 170))
        self.assertGreater(bright_pixels, 200, "Hook-titel op frame 0 had direct fel zichtbaar moeten zijn zonder fade-in")

    def test_silent_story_sanitization_and_validation(self) -> None:
        import viral_engine

        raw_beats = [
            {
                "say": "Stop arguing right now.",
                "title": "STOP ARGUING NOW",
                "roomSetting": "conversation_room",
                "storyStage": "problem",
                "contrastTone": "wrong",
                "barrier": "growing",
                "silentVisual": "Yellow scarf shouts left; plain figure shouts right; wall rises.",
                "figures": [
                    {"who": "a", "accessory": "yellow_scarf", "pose": "shout", "at": "left", "emotion": "angry"},
                    {"who": "b", "accessory": "plain", "pose": "shout", "at": "right", "emotion": "angry"},
                ],
            },
            {
                "say": "They shut down fast.",
                "title": "WALLS GO UP",
                "roomSetting": "conversation_room",
                "storyStage": "reaction",
                "contrastTone": "wrong",
                "barrier": "tall",
                "silentVisual": "Plain figure turns away behind tall wall.",
                "figures": [
                    {"who": "a", "accessory": "yellow_scarf", "pose": "point", "at": "left", "emotion": "angry"},
                    {"who": "b", "accessory": "plain", "pose": "turn_away", "at": "right", "emotion": "tense"},
                ],
            },
            {
                "say": "Pause before reacting.",
                "title": "PAUSE FIRST",
                "roomSetting": "conversation_room",
                "storyStage": "turning_point",
                "contrastTone": "pause",
                "barrier": "tall",
                "silentVisual": "Yellow scarf stops hand up behind tall wall.",
                "figures": [
                    {"who": "a", "accessory": "yellow_scarf", "pose": "stop_hand", "at": "left", "emotion": "confident"},
                    {"who": "b", "accessory": "plain", "pose": "arms_crossed", "at": "right", "emotion": "tense"},
                ],
            },
            {
                "say": "Listen with calm curiosity.",
                "title": "REALLY LISTEN",
                "roomSetting": "conversation_room",
                "storyStage": "new_behaviour",
                "contrastTone": "right",
                "barrier": "breaking",
                "silentVisual": "Yellow scarf leans in; plain figure uncrosses arms; bricks fall.",
                "figures": [
                    {"who": "a", "accessory": "yellow_scarf", "pose": "lean_in", "at": "left", "emotion": "curious"},
                    {"who": "b", "accessory": "plain", "pose": "uncross", "at": "right", "emotion": "curious"},
                ],
            },
            {
                "say": "Every wall comes down.",
                "title": "WALL GONE",
                "roomSetting": "conversation_room",
                "storyStage": "result",
                "contrastTone": "right",
                "barrier": "gone",
                "silentVisual": "Rubble on floor; both relaxed facing each other.",
                "figures": [
                    {"who": "a", "accessory": "yellow_scarf", "pose": "nod", "at": "left", "emotion": "relaxed"},
                    {"who": "b", "accessory": "plain", "pose": "idle", "at": "right", "emotion": "relaxed"},
                ],
            },
        ]
        sanitized = worker.sanitize_beats(raw_beats)
        self.assertEqual(sanitized[0]["figures"][0]["accessory"], "yellow_scarf")
        self.assertEqual(sanitized[0]["barrier"], "growing")
        self.assertEqual(sanitized[0]["contrastTone"], "wrong")
        self.assertEqual(sanitized[0]["roomSetting"], "conversation_room")
        check = viral_engine.validate_silent_story(sanitized)
        self.assertTrue(check["ok"], check["issues"])

        bad = [dict(sanitized[0], prop="heart"), *sanitized[1:]]
        self.assertFalse(viral_engine.validate_silent_story(bad)["ok"])

    def test_wordboundary_alignment_yellow_protagonist_no_hands_and_quality_gate(self) -> None:
        # 1. WordBoundary uitlijning houdt élk woord intact incl. negaties (don't / never / not / down)
        bounds = [
            {"text": "Don", "offset": 0.05, "duration": 0.14},
            {"text": "t", "offset": 0.19, "duration": 0.08},
            {"text": "ever", "offset": 0.30, "duration": 0.22},
            {"text": "back", "offset": 0.56, "duration": 0.24},
            {"text": "down", "offset": 0.84, "duration": 0.32},
        ]
        aligned = worker.align_word_boundaries_to_script("Don't ever back down.", bounds, 0.0, 1.4)
        self.assertEqual([w["word"] for w in aligned], ["Don't", "ever", "back", "down."])
        self.assertAlmostEqual(aligned[0]["start"], 0.05, places=2)
        self.assertLess(aligned[0]["end"], aligned[1]["start"] + 0.001)

        # 2. Geen handen in scene_renderer + gele hoofdpersoon (#F4E34A) en witte tegenspeler (#FFFFFF)
        self.assertFalse(hasattr(scene_renderer, "_draw_hand_shape_hi"))
        try:
            import numpy as np
            two_fig_beats = [
                {
                    "say": "You: Never back down around bullies.",
                    "title": "HOLD YOUR LINE",
                    "prop": "shield",
                    "figures": [
                        {"who": "a", "pose": "shield_pose", "at": "left", "emotion": "confident"},
                        {"who": "b", "pose": "point", "at": "right", "emotion": "angry"},
                    ],
                },
                {
                    "say": "They step back immediately.",
                    "title": "RESPECT EARNED",
                    "prop": "check",
                    "figures": [
                        {"who": "a", "pose": "nod", "at": "left", "emotion": "confident"},
                        {"who": "b", "pose": "step_back", "at": "right", "emotion": "shocked"},
                    ],
                },
            ]
            renderer = scene_renderer.FastStageRenderer("9:16", two_fig_beats, [2.0, 2.0])
            buf = renderer.render_frame_rgb_bytes(10)
            arr = np.frombuffer(buf, dtype=np.uint8).reshape((1920, 1080, 3))
            lower_left = arr[820:1360, 40:500, :]
            lower_right = arr[820:1360, 580:1040, :]
            # Gele hoofdpersoon links (#F4E34A -> R>210, G>200, B<120)
            yellow_a = int(np.sum((lower_left[:, :, 0] > 210) & (lower_left[:, :, 1] > 200) & (lower_left[:, :, 2] < 120)))
            # Witte tegenspeler rechts (R>225, G>225, B>225) en geen gele pixels rechts
            white_b = int(np.sum((lower_right[:, :, 0] > 225) & (lower_right[:, :, 1] > 225) & (lower_right[:, :, 2] > 225)))
            yellow_b = int(np.sum((lower_right[:, :, 0] > 210) & (lower_right[:, :, 1] > 200) & (lower_right[:, :, 2] < 120)))
            self.assertGreater(yellow_a, 800)
            self.assertGreater(white_b, 800)
            self.assertLess(yellow_b, 80)
        except ImportError:
            pass

        # 3. 4-punts quality gate blokkeert: ontbrekende ontkenning, fragment-kop, tegengesteld advies, ontbrekende mensen, verkeerde spreker
        good_beats = [
            {
                "say": "Never back down when people push you.",
                "title": "STAND YOUR GROUND",
                "prop": "shield",
                "figures": [
                    {"who": "a", "pose": "shield_pose", "at": "left", "emotion": "confident"},
                    {"who": "b", "pose": "argue", "at": "right", "emotion": "angry"},
                ],
            },
            {
                "say": "You: Back off right now.",
                "title": "CLEAR BOUNDARY",
                "speechBubbles": [{"who": "a", "text": "Back off right now.", "style": "normal"}],
                "figures": [
                    {"who": "a", "pose": "stop_hand", "at": "left", "emotion": "confident", "fx": "sound_waves"},
                    {"who": "b", "pose": "step_back", "at": "right", "emotion": "shocked"},
                ],
            },
            {
                "say": "Respect stays locked in.",
                "title": "RESPECT EARNED",
                "prop": "check",
                "figures": [
                    {"who": "a", "pose": "nod", "at": "center", "emotion": "confident"},
                ],
            },
        ]
        good_words = worker.build_fallback_whisper_words(good_beats, [2.0, 2.0, 2.0])
        self.assertTrue(worker.run_pre_export_quality_gate({"beats": good_beats}, whisper_words=good_words)["passed"])

        # Ontbrekende 'never' in captions wordt geblokkeerd
        dropped_words = [w for w in good_words if w["word"].lower() != "never"]
        self.assertFalse(worker.run_pre_export_quality_gate({"beats": good_beats}, whisper_words=dropped_words)["passed"])

        # Fragment-kop "IN THE" of "WHY YOU" geblokkeerd
        bad_title = [dict(good_beats[0], title="WHEN PEOPLE PUSH TO"), *good_beats[1:]]
        self.assertFalse(worker.run_pre_export_quality_gate({"beats": bad_title}, whisper_words=good_words)["passed"])

        # Tegengestelde pose op 'never back down' (step_back i.p.v. standhouden) geblokkeerd
        bad_opp = [dict(good_beats[0], figures=[{"who": "a", "pose": "step_back", "at": "left"}, {"who": "b", "pose": "argue", "at": "right"}]), *good_beats[1:]]
        self.assertFalse(worker.run_pre_export_quality_gate({"beats": bad_opp}, whisper_words=good_words)["passed"])

        # Verkeerd tekstwolkje op luisteraar geblokkeerd
        bad_spk = [good_beats[0], dict(good_beats[1], speechBubbles=[{"who": "b", "text": "Back off", "style": "normal"}]), good_beats[2]]
        self.assertFalse(worker.run_pre_export_quality_gate({"beats": bad_spk}, whisper_words=good_words)["passed"])

    def test_millisecond_caption_sync_and_negation_cross(self) -> None:
        # 1. WordBoundary timestamps: exact trim_lead subtraction en geen cumulatieve drift op snelle woorden
        bounds = [
            {"text": "Don't", "offset": 0.140, "duration": 0.070},
            {"text": "ever", "offset": 0.200, "duration": 0.040},
            {"text": "back", "offset": 0.240, "duration": 0.050},
            {"text": "down", "offset": 0.290, "duration": 0.310},
        ]
        aligned = worker.align_word_boundaries_to_script(
            "Don't ever back down.",
            bounds,
            beat_start=1.000,
            speech_dur=2.000,
            trim_lead=0.120,
        )
        self.assertEqual([w["word"] for w in aligned], ["Don't", "ever", "back", "down."])
        self.assertAlmostEqual(aligned[0]["start"], 1.020, places=3)
        self.assertAlmostEqual(aligned[1]["start"], 1.080, places=3)
        self.assertAlmostEqual(aligned[2]["start"], 1.120, places=3)
        self.assertAlmostEqual(aligned[3]["start"], 1.170, places=3)

        # 2. ASS ondertitels: geen cumulatieve start-drift wanneer een woord korter dan 80ms is
        ass_text = worker.build_ass_subtitles(
            [
                {"word": "I", "start": 0.500, "end": 0.540},
                {"word": "am", "start": 0.540, "end": 0.590},
                {"word": "not", "start": 0.590, "end": 0.850},
            ],
            "9:16",
        )
        self.assertIn("0:00:00.50,0:00:00.54", ass_text)
        self.assertIn("0:00:00.54,0:00:00.59", ass_text)
        self.assertIn("0:00:00.59,0:00:00.99", ass_text)

        # 2b. Sample-exacte trimming ZONDER numpy en ZONDER interne pauzes te verwijderen (0.000ms drift!)
        import array
        import wave
        with tempfile.TemporaryDirectory(prefix="sync_") as td:
            sr = 44100
            sig = array.array("h", [0] * (sr * 2))
            for i in range(4410, 13230):     # 0.10s..0.30s woord 1
                sig[i] = 15000
            for i in range(33075, 41895):    # 0.75s..0.95s woord 2 (450ms interne pauze!)
                sig[i] = 15000
            in_wav = Path(td) / "in.wav"
            out_wav = Path(td) / "out.wav"
            with wave.open(str(in_wav), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(sr)
                wf.writeframes(sig.tobytes())
            lead_sec = worker.convert_beat_mp3_to_wav(in_wav, out_wav, "", trim_silence=True)
            self.assertAlmostEqual(lead_sec, 0.100, places=4)
            trimmed = worker._decode_pcm_mono_s16le(out_wav, sr)
            self.assertIsNotNone(trimmed)
            # Zoek start van woord 2 in getrimde WAV: exact 0.6500s (0.7500 - 0.1000) -> 0.0ms drift!
            w2 = next(i for i in range(10000, len(trimmed)) if abs(trimmed[i]) > 2000)
            self.assertAlmostEqual(w2 / float(sr), 0.6500, places=4)

        # 3. Geel ontkenningskruis: niet al aanwezig op frame 0, getimed op 'don't', met cooldown
        beats = [
            {"say": "Don't ever back down when people push you."},
            {"say": "I am not stepping back."},
            {"say": "Stay calm and steady."},
            {"say": "Never hand away your peace."},
            {"say": "Do not chase approval."},
        ]
        durs = [2.0, 2.0, 2.0, 2.0, 2.0]
        ww = [
            {"word": "Don't", "start": 0.35, "end": 0.60},
            {"word": "not", "start": 2.40, "end": 2.65},
            {"word": "Never", "start": 6.20, "end": 6.50},
            {"word": "not", "start": 8.40, "end": 8.70},
        ]
        cues = scene_renderer.compute_negation_cross_plan(beats, durs, ww)
        self.assertEqual([c["beat_index"] for c in cues], [0, 3])
        self.assertAlmostEqual(cues[0]["start_sec"], 0.35, places=3)
        self.assertFalse(scene_renderer.evaluate_negation_cross_state(cues, 0.0)["visible"])
        mid = scene_renderer.evaluate_negation_cross_state(cues, 0.55)
        self.assertTrue(mid["visible"])
        self.assertGreater(mid["opacity"], 0.9)
        self.assertGreater(mid["stroke1"], 0.8)
        self.assertFalse(scene_renderer.evaluate_negation_cross_state(cues, 3.0)["visible"])

    def test_romantic_boy_girl_and_like_subscribe_props(self) -> None:
        san = worker.sanitize_beats([
            {
                "say": "When you really like someone, stay calm.",
                "prop": "like",
                "figures": [
                    {"who": "a", "pose": "lean_in", "at": "left"},
                    {"who": "b", "pose": "listen", "at": "right"},
                ],
            },
            {
                "say": "Hit subscribe for the next lesson.",
                "prop": "subscribe",
                "figures": [{"who": "a", "pose": "point", "at": "center"}],
            },
        ])
        self.assertEqual(san[0]["prop"], "like")
        self.assertEqual(san[0]["figures"][0]["gender"], "boy")
        self.assertEqual(san[0]["figures"][1]["gender"], "girl")
        self.assertEqual(san[1]["prop"], "subscribe")

        # Controleer dat zowel 'like' als 'subscribe' probleemloos renderen in Pillow
        try:
            import PIL  # noqa: F401
            import numpy  # noqa: F401
        except ImportError:
            return
        renderer = scene_renderer.FastStageRenderer("9:16", san, [2.0, 2.0])
        b1 = renderer.render_frame_rgb_bytes(10)
        b2 = renderer.render_frame_rgb_bytes(70)
        self.assertEqual(len(b1), 1080 * 1920 * 3)
        self.assertEqual(len(b2), 1080 * 1920 * 3)

    def test_section_card_chapter_transitions(self) -> None:
        raw_beats = [
            {
                "say": "Someone is deciding whether they like you.",
                "title": "FIRST IMPRESSION",
                "figures": [{"who": "a", "pose": "point", "at": "left"}, {"who": "b", "pose": "listen", "at": "right"}],
            },
            {
                "say": "",
                "title": "2. ASK THE SECOND QUESTION",
                "figures": [{"who": "a", "pose": "idle", "at": "center"}],
                "sectionCard": {"number": "2", "title": "Ask the second question"},
            },
            {
                "say": "Ask what surprised them the most.",
                "title": "FOLLOW UP",
                "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "nod", "at": "right"}],
            },
            {
                "say": "",
                "title": "CONCLUSION",
                "figures": [{"who": "a", "pose": "idle", "at": "center"}],
                "sectionCard": {"title": "Conclusion"},
            },
            {
                "say": "Ask a little and listen closely.",
                "title": "LIKING GROWS",
                "prop": "check",
                "figures": [{"who": "a", "pose": "nod", "at": "left"}, {"who": "b", "pose": "nod", "at": "right"}],
            },
        ]
        san = worker.sanitize_beats(raw_beats)
        self.assertEqual(san[1]["sectionCard"], {"number": "2", "title": "Ask the second question"})
        self.assertEqual(san[3]["sectionCard"], {"title": "Conclusion"})

        # Ondertiteling slaat sectionCard-beats over en verschuift de tijd exact mee (+1.45s)
        durs = [2.0, worker.SECTION_CARD_DURATION_SEC, 2.0, worker.SECTION_CARD_DURATION_SEC, 2.0]
        ww = worker.build_fallback_whisper_words(san, durs, beat_gaps=[0.0, 1.45, 0.0, 1.45, 0.0])
        self.assertTrue(all(w["word"].lower() != "conclusion" for w in ww))
        first_step2 = next(w for w in ww if w["word"] == "Ask")
        self.assertGreaterEqual(first_step2["start"], 3.44)

        # Alle 4 kwaliteitschecks slagen schoon zonder sectionCard-beats als passief 'idle' te bestempelen
        gate = worker.run_pre_export_quality_gate({"beats": san}, whisper_words=ww)
        self.assertTrue(gate["passed"], f"Gate failed: {gate}")
        for chk in gate["checks"]:
            self.assertTrue(chk["passed"], f"{chk['key']}: {chk['issues']}")

        # Controleer Pillow-rendering voor zowel genummerde kaart (gele 2) als Conclusion
        try:
            import PIL  # noqa: F401
            import numpy as np
        except ImportError:
            return
        renderer = scene_renderer.FastStageRenderer("9:16", san, durs)
        buf_num = renderer.render_frame_rgb_bytes(78)  # midden in kaart '2'
        arr_num = np.frombuffer(buf_num, dtype=np.uint8).reshape((1920, 1080, 3))
        yellow_px = int(np.sum((arr_num[:, :, 0] > 210) & (arr_num[:, :, 1] > 195) & (arr_num[:, :, 2] < 110)))
        white_px = int(np.sum((arr_num[:, :, 0] > 220) & (arr_num[:, :, 1] > 220) & (arr_num[:, :, 2] > 220)))
        self.assertGreater(yellow_px, 4000)
        self.assertGreater(white_px, 2000)

    def test_romantic_script_whole_boy_girl_and_boy_hair_render(self) -> None:
        raw_beats = [
            {
                "say": "When someone likes you, watch what happens.",
                "title": "WATCH THIS",
                "prop": "like",
                "figures": [
                    {"who": "a", "pose": "lean_in", "at": "left", "emotion": "curious"},
                    {"who": "b", "pose": "listen", "at": "right", "emotion": "curious"},
                ],
            },
            {
                "say": "Notice the calm eye contact in that moment.",
                "title": "CALM TIMING",
                "prop": "subscribe",
                "figures": [
                    {"who": "a", "pose": "hug", "at": "left", "emotion": "happy"},
                    {"who": "b", "pose": "hug", "at": "right", "emotion": "in_love"},
                ],
            },
        ]
        san = worker.sanitize_beats(raw_beats)
        # Ook beat 2 (zonder eigen liefde-trefwoord) erft boy/girl vanuit het hele script
        self.assertEqual(san[0]["figures"][0]["gender"], "boy")
        self.assertEqual(san[0]["figures"][1]["gender"], "girl")
        self.assertEqual(san[1]["figures"][0]["gender"], "boy")
        self.assertEqual(san[1]["figures"][1]["gender"], "girl")

        try:
            import PIL  # noqa: F401
            import numpy  # noqa: F401
        except ImportError:
            return
        renderer = scene_renderer.FastStageRenderer("9:16", san, [2.0, 2.0])
        buf_hug = renderer.render_frame_rgb_bytes(85)
        self.assertEqual(len(buf_hug), 1080 * 1920 * 3)

    def test_their_brain_asks_routes_to_other_person_as_thought(self) -> None:
        raw_beats = [
            {
                "say": 'One explanation: their brain asks, "Why am I helping this person?" and answers, "Maybe I like them."',
                "title": "WHY HELP",
                "figures": [
                    {"who": "a", "pose": "talk", "at": "left", "emotion": "confident"},
                ],
            },
            {
                "say": "Someone is deciding whether they like you.",
                "title": "DECIDING NOW",
                "figures": [
                    {"who": "a", "pose": "lean_in", "at": "left", "emotion": "curious"},
                    {"who": "b", "pose": "nod", "at": "right", "emotion": "happy"},
                ],
            },
        ]
        san = worker.sanitize_beats(raw_beats)
        dlg0 = worker.detect_dialogue_info(san[0])
        self.assertIsNotNone(dlg0)
        assert dlg0 is not None
        self.assertEqual(dlg0["who"], "b")
        self.assertEqual(dlg0["kind"], "thought")
        fig_b0 = next(f for f in san[0]["figures"] if f["who"] == "b")
        self.assertEqual(fig_b0["pose"], "think")
        self.assertEqual(san[0]["speechBubbles"][0]["who"], "b")
        self.assertEqual(san[0]["speechBubbles"][0]["style"], "thought")

        fig_b1 = next(f for f in san[1]["figures"] if f["who"] == "b")
        self.assertEqual(fig_b1["pose"], "think")
        self.assertEqual(fig_b1["emotion"], "curious")

    def test_girl_always_gets_female_voice_and_stitching(self) -> None:
        # 1. Volledig citaat met tekstwolk op 'b' krijgt vrouwenstem (ook als b glimlacht/vooroverleunt i.p.v. 'talk')
        full_q_girl = {
            "say": '"I just got back from Japan."',
            "figures": [
                {"who": "a", "pose": "lean_in", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "nod", "at": "right", "gender": "girl"},
            ],
            "speechBubbles": [{"who": "b", "text": "I just got back from Japan.", "style": "normal"}],
        }
        v_fq, is_ch_fq, spoken_fq = worker.resolve_beat_speaker_voice(full_q_girl, "en-US-AndrewNeural")
        self.assertEqual(v_fq, "en-US-AvaNeural")
        self.assertTrue(is_ch_fq)
        self.assertEqual(spoken_fq, "I just got back from Japan.")
        self.assertEqual(scene_renderer.detect_dialogue_info(full_q_girl)["who"], "b")

        # 2. Inline citaat van 'someone' / 'she' / 'the girl' splitst in verteller + natuurlijke jonge vrouwenstem
        inline_japan = {
            "say": 'Someone says, "I just got back from Japan."',
            "figures": [
                {"who": "a", "pose": "listen", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "talk", "at": "right", "gender": "girl"},
            ],
        }
        segs_jp = worker.split_beat_tts_segments(inline_japan, "en-US-AndrewNeural")
        self.assertEqual(len(segs_jp), 2)
        self.assertEqual(segs_jp[0]["voice"], "en-US-AndrewNeural")
        self.assertEqual(segs_jp[0]["who"], "narrator")
        self.assertEqual(segs_jp[0]["text"], "Someone says.")
        self.assertEqual(segs_jp[1]["voice"], "en-US-AvaNeural")
        self.assertEqual(segs_jp[1]["pitch"], "+2Hz")
        self.assertEqual(segs_jp[1]["who"], "b")
        self.assertTrue(segs_jp[1]["is_char"])
        self.assertEqual(segs_jp[1]["text"], "I just got back from Japan.")

        # Als verteller al Ava is, kiest de app een alternatieve jonge vrouwenstem (Emma)
        segs_jp_alt = worker.split_beat_tts_segments(inline_japan, "en-US-AvaNeural")
        self.assertEqual(segs_jp_alt[1]["voice"], "en-US-EmmaNeural")

        # 3. Twee citaten achter elkaar ("their/your brain asks, ... and answers, ...") gaan BEIDE naar vrouwenstem
        brain_beat = {
            "say": 'One explanation: their brain asks, "Why am I helping this person?" and answers, "Maybe I like them."',
            "figures": [
                {"who": "a", "pose": "listen", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "think", "at": "right", "gender": "girl"},
            ],
        }
        segs_br = worker.split_beat_tts_segments(brain_beat, "en-US-AndrewNeural")
        self.assertEqual(len(segs_br), 4)
        self.assertEqual([s["who"] for s in segs_br], ["narrator", "b", "narrator", "b"])
        self.assertNotIn(",.", segs_br[0]["text"])
        self.assertNotIn(",.", segs_br[2]["text"])
        self.assertEqual(segs_br[1]["voice"], "en-US-AvaNeural")
        self.assertEqual(segs_br[3]["voice"], "en-US-AvaNeural")
        self.assertIn("Why am I helping", segs_br[1]["text"])
        self.assertIn("Maybe I like them", segs_br[3]["text"])

        # Ook 'your brain asks, "Why am I helping..."' moet naar het meisje ('b')
        your_brain_beat = {
            "say": 'One explanation: your brain asks, "Why am I helping this person?" and answers, "Maybe I like them."',
            "figures": [
                {"who": "a", "pose": "listen", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "think", "at": "right", "gender": "girl"},
            ],
        }
        segs_yb = worker.split_beat_tts_segments(your_brain_beat, "en-US-AndrewNeural")
        self.assertEqual([s["who"] for s in segs_yb], ["narrator", "b", "narrator", "b"])
        self.assertEqual(segs_yb[1]["voice"], "en-US-AvaNeural")
        self.assertEqual(segs_yb[3]["voice"], "en-US-AvaNeural")

        # 4. Nederlands inline citaat met omgekeerde woordvolgorde ("En toen zei ze: ...")
        nl_girl = {
            "say": 'En toen zei ze: "Dit moet je echt onthouden."',
            "figures": [
                {"who": "a", "pose": "listen", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "talk", "at": "right", "gender": "girl"},
            ],
        }
        segs_nl_m = worker.split_beat_tts_segments(nl_girl, "nl-NL-MaartenNeural")
        self.assertEqual(len(segs_nl_m), 2)
        self.assertEqual(segs_nl_m[1]["voice"], "nl-NL-FennaNeural")
        segs_nl_f = worker.split_beat_tts_segments(nl_girl, "nl-NL-FennaNeural")
        self.assertEqual(segs_nl_f[1]["voice"], "nl-BE-DenaNeural")
        self.assertEqual(scene_renderer.detect_dialogue_info(nl_girl)["who"], "b")

        # 5. Losse quote direct na een zin over haar ("She laughed. \"No way!\"")
        she_beat = {
            "say": 'She laughed softly. "No way!"',
            "figures": [
                {"who": "a", "pose": "idle", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "laugh", "at": "right", "gender": "girl"},
            ],
        }
        segs_she = worker.split_beat_tts_segments(she_beat, "en-US-AndrewNeural")
        self.assertEqual([s["voice"] for s in segs_she], ["en-US-AndrewNeural", "en-US-AvaNeural"])

        # 6. Jongen ('a') inline citaat houdt lichte, aparte mannenstem (+4Hz)
        boy_inline = {
            "say": 'Smile and say, "Well, that was smooth."',
            "figures": [
                {"who": "a", "pose": "talk", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "listen", "at": "right", "gender": "girl"},
            ],
        }
        segs_boy = worker.split_beat_tts_segments(boy_inline, "en-US-AndrewNeural")
        self.assertEqual(len(segs_boy), 2)
        self.assertEqual(segs_boy[1]["voice"], "en-US-SteffanNeural")
        self.assertEqual(segs_boy[1]["pitch"], "+4Hz")

        # 7. Gewone vertelling zonder dubbele aanhalingstekens blijft vergrendeld op 1 vertelstem
        plain = worker.split_beat_tts_segments({"say": "Someone is deciding whether they like you."}, "en-US-AndrewNeural")
        self.assertEqual(len(plain), 1)
        self.assertEqual(plain[0]["voice"], "en-US-AndrewNeural")
        self.assertFalse(plain[0]["is_char"])

        # 8. Prefix 'Her:' routes naar meisje ('b') met vrouwenstem
        her_pref = {
            "say": "Her: That was actually really sweet.",
            "figures": [
                {"who": "a", "pose": "idle", "at": "left", "gender": "boy"},
                {"who": "b", "pose": "talk", "at": "right", "gender": "girl"},
            ],
        }
        self.assertEqual(worker.resolve_beat_speaker_voice(her_pref, "en-US-AndrewNeural")[0], "en-US-AvaNeural")
        self.assertEqual(scene_renderer.detect_dialogue_info(her_pref)["who"], "b")
        self.assertEqual(scene_renderer.detect_dialogue_info(her_pref)["who"], "b")

        # 9. Sample-precieze stitching + WordBoundary verschuiving
        import array
        import tempfile
        import wave
        from unittest import mock

        sr = 44100
        lead_sil = array.array("h", [0] * int(0.050 * sr))
        tone_a = array.array("h", [12000] * int(0.200 * sr))
        tone_b = array.array("h", [15000] * int(0.300 * sr))
        with tempfile.TemporaryDirectory() as tmp:
            p0 = Path(tmp) / "s0.wav"
            p1 = Path(tmp) / "s1.wav"
            out = Path(tmp) / "merged.wav"
            for p, data in ((p0, lead_sil + tone_a), (p1, lead_sil + tone_b)):
                with wave.open(str(p), "wb") as wf:
                    wf.setnchannels(1)
                    wf.setsampwidth(2)
                    wf.setframerate(sr)
                    wf.writeframes(data.tobytes())

            def _fake_decode(path: Path, sample_rate: int = 44100):
                with wave.open(str(path), "rb") as wf:
                    arr = array.array("h")
                    arr.frombytes(wf.readframes(wf.getnframes()))
                    return arr

            with mock.patch.object(worker, "_decode_pcm_mono_s16le", side_effect=_fake_decode):
                shifted = worker._stitch_segment_wavs_and_boundaries(
                    [p0, p1],
                    [
                        [{"text": "Someone", "offset": 0.050, "duration": 0.100}, {"text": "says", "offset": 0.150, "duration": 0.090}],
                        [{"text": "Hi", "offset": 0.050, "duration": 0.120}, {"text": "there", "offset": 0.170, "duration": 0.140}],
                    ],
                    out,
                    pause_sec=0.065,
                    trail_pad_sec=0.090,
                    sample_rate=sr,
                )

            self.assertEqual(len(shifted), 4)
            self.assertAlmostEqual(shifted[0]["offset"], 0.0, places=3)
            self.assertAlmostEqual(shifted[2]["offset"], 0.265, places=3)
            with wave.open(str(out), "rb") as wf:
                dur = wf.getnframes() / float(sr)
            self.assertAlmostEqual(dur, 0.200 + 0.065 + 0.300 + 0.090, places=3)

    def test_manual_override_preserved_in_sanitize_and_renderer(self) -> None:
        raw_beats = [
            {
                "say": "She warms up and starts liking you more.",
                "title": "USER TITLE",
                "prop": "broken_heart",
                "manualOverride": True,
                "figures": [
                    {"who": "a", "pose": "step_back", "at": "center", "emotion": "sad", "gender": "boy"},
                ],
                "speechBubbles": [],
            },
            {
                "say": "Someone is deciding whether they like you.",
                "manualOverride": True,
                "figures": [
                    {"who": "a", "pose": "explain", "at": "left", "emotion": "confident", "gender": "boy"},
                    {"who": "b", "pose": "walk_away", "at": "right", "emotion": "tense", "gender": "boy"},
                ],
                "speechBubbles": [],
            },
        ]
        cleaned = worker.sanitize_beats(raw_beats)
        self.assertEqual(len(cleaned), 2)

        b0 = cleaned[0]
        self.assertTrue(b0.get("manualOverride"))
        self.assertEqual(b0.get("prop"), "broken_heart")
        self.assertEqual(len(b0["figures"]), 1)
        self.assertEqual(b0["figures"][0]["pose"], "step_back")
        self.assertEqual(b0["figures"][0]["emotion"], "sad")
        self.assertEqual(b0.get("speechBubbles"), [])

        b1 = cleaned[1]
        self.assertTrue(b1.get("manualOverride"))
        self.assertEqual(b1["figures"][1]["pose"], "walk_away")
        self.assertEqual(b1["figures"][1]["emotion"], "tense")
        self.assertEqual(b1["figures"][1]["gender"], "boy")
        self.assertEqual(b1.get("speechBubbles"), [])

        # Verify _align_beat_choreography_to_sentence also returns untouched copy when manualOverride is True
        self.assertEqual(worker._align_beat_choreography_to_sentence(b0), b0)

        # Verify FastStageRenderer renders manualOverride beats without injecting figure b or bubbles
        try:
            import PIL  # noqa: F401
            import numpy  # noqa: F401
            r = scene_renderer.FastStageRenderer("9:16", cleaned, [2.0, 2.0])
            buf0 = r.render_frame_rgb_bytes(10)
            buf1 = r.render_frame_rgb_bytes(70)
            self.assertEqual(len(buf0), 1080 * 1920 * 3)
            self.assertEqual(len(buf1), 1080 * 1920 * 3)
        except ImportError:
            pass

    def test_speech_bubble_40_char_limit_and_quote_extraction(self) -> None:
        exact_40 = "1234567890123456789012345678901234567890"
        over_45 = "123456789012345678901234567890123456789012345"
        cleaned = worker.sanitize_beats(
            [
                {
                    "say": "Hello.",
                    "title": "TEST",
                    "figures": [{"who": "a", "pose": "talk", "at": "center"}],
                    "speechBubbles": [{"who": "a", "text": exact_40, "style": "normal"}],
                },
                {
                    "say": "Hello again.",
                    "title": "TEST",
                    "figures": [{"who": "a", "pose": "talk", "at": "center"}],
                    "speechBubbles": [{"who": "a", "text": over_45, "style": "normal"}],
                },
            ]
        )
        self.assertEqual(cleaned[0]["speechBubbles"][0]["text"], exact_40)
        self.assertEqual(len(cleaned[0]["speechBubbles"][0]["text"]), 40)
        self.assertEqual(cleaned[1]["speechBubbles"][0]["text"], over_45[:40])
        self.assertEqual(len(cleaned[1]["speechBubbles"][0]["text"]), 40)

        cases = [
            ("Steadly say: 'Hold On, let me finish that thought'", "a", "Hold On, let me finish that thought", "speech"),
            ("Calmly say: 'Hold on, don't cut me off'", "a", "Hold on, don't cut me off", "speech"),
            ('Calmly say: "Wait a second, let\'s check"', "a", "Wait a second, let's check", "speech"),
            ("Steadly say: ‘Hold On, let me finish that thought’", "a", "Hold On, let me finish that thought", "speech"),
            ('"Hold On, let me finish that thought"', "a", "Hold On, let me finish that thought", "speech"),
            ("You: 'Hold on, let me finish'", "a", "Hold on, let me finish", "speech"),
            ("She calmly says: 'Wait a minute'", "b", "Wait a minute", "speech"),
            ("Calmly think: 'Stay sharp'", "a", "Stay sharp", "thought"),
        ]
        for say, exp_who, exp_text, exp_kind in cases:
            beat = {
                "say": say,
                "figures": [
                    {"who": "a", "pose": "talk", "at": "left"},
                    {"who": "b", "pose": "listen", "at": "right"},
                ],
            }
            for mod in (worker, scene_renderer):
                dlg = mod.detect_dialogue_info(beat)
                self.assertIsNotNone(dlg, f"{mod.__name__} failed to detect dialogue for: {say}")
                assert dlg is not None
                self.assertEqual(dlg["who"], exp_who, f"{mod.__name__} who mismatch for: {say}")
                self.assertEqual(dlg["text"], exp_text, f"{mod.__name__} text mismatch for: {say}")
                self.assertEqual(dlg["kind"], exp_kind, f"{mod.__name__} kind mismatch for: {say}")

        for non_quote in (
            "You don't know why you can't stop.",
            "It's important that you don't react when someone's rude.",
            "We're sure you won't regret it.",
            "'Soms denk je dat het helpt.'",
        ):
            beat = {"say": non_quote, "figures": [{"who": "a", "pose": "explain", "at": "center"}]}
            self.assertIsNone(worker.detect_dialogue_info(beat), f"worker false match: {non_quote}")
            self.assertIsNone(scene_renderer.detect_dialogue_info(beat), f"scene_renderer false match: {non_quote}")

        # Verify leaked attribution prefix in bubble text is cleaned up by align_beat_choreography_to_sentence
        aligned = worker._align_beat_choreography_to_sentence(
            {
                "say": "Steadly say: 'Hold On, let me finish that thought'",
                "title": "HOLD ON",
                "figures": [{"who": "a", "pose": "talk", "at": "center"}],
                "speechBubbles": [{"who": "a", "text": "Steadly say: 'Hold On, let me fi", "style": "normal"}],
            }
        )
        self.assertEqual(aligned["speechBubbles"][0]["text"], "Hold On, let me finish that thought")

    def test_one_sentence_per_beat_quotes_and_seamless_loop(self) -> None:
        import viral_engine

        for lang, voice, topic in (
            ("en", "en-US-AndrewNeural", "Why calm silence commands respect"),
            ("nl", "nl-NL-FennaNeural", "Waarom rustige stilte direct respect afdwingt"),
        ):
            payload = viral_engine.build_viral_short_payload(
                topic,
                locked_voice=voice,
                language=lang,
                loop_endings=True,
            )
            beats = payload["beats"]
            self.assertGreaterEqual(len(beats), 4)
            # 1 zin of komma-clausule = 1 beat: alle beats vóór de loop-brug eindigen op , / . / ! / ?
            for idx, b in enumerate(beats[:-1]):
                say = str(b.get("say") or "").strip()
                self.assertRegex(say, r"[,.!?][\"”'’]?$", f"Beat {idx} ({lang}) lijkt onverwacht geknipt: {say!r}")
                bubbles = b.get("speechBubbles") or []
                for bub in bubbles:
                    btext = str(bub.get("text") or "")
                    self.assertLessEqual(len(btext), worker.MAX_SPEECH_BUBBLE_CHARS)
                    self.assertIsNone(re.search(r"^(steadly|calmly|softly|say|zeg)\b.*:", btext, re.IGNORECASE))
            # Naadloze loop op de laatste beat (zonder punt of ...)
            last = beats[-1]
            self.assertTrue(last.get("loopEnding"))
            self.assertNotRegex(str(last.get("say") or "").strip(), r"(\.\.\.|…|[.!?])$")
            self.assertTrue(worker.is_loop_bridge_beat(last, beats[0], payload))

            # Citaat staat altijd als een losse beat (met tekstwolkje alleen op dat citaat)
            quote_beats = [b for b in beats if (b.get("speechBubbles") or [])]
            self.assertEqual(len(quote_beats), 1, f"Verwacht 1 losse citaat-beat voor {lang}")

        # Citaat krijgt altijd een eigen losse beat (komma in citaat splitst niet); komma's erbuiten splitsen wél
        split = viral_engine._split_for_short_shots(
            "Steadly say: 'Hold On, let me finish that thought.' And then breathe, slowly.",
            "snel",
        )
        self.assertEqual(len(split), 4)
        self.assertEqual(split[0], "Steadly say:")
        self.assertEqual(split[1], '"Hold On, let me finish that thought."')
        self.assertEqual(split[2], "And then breathe,")
        self.assertEqual(split[3], "slowly.")

        num_split = viral_engine._split_for_short_shots("He saved $1,000, then walked away.", "snel")
        self.assertEqual(num_split, ["He saved $1,000,", "then walked away."])

        # Open loop TTS tekst krijgt geen punt erachter
        open_txt = worker._prepare_expressive_tts_text(
            "And that is why you should...",
            "neutral",
            allow_open_end=True,
        )
        self.assertEqual(open_txt, "And that is why you should")

        # Co-articulatie plakt eerste 1-2 woorden van beat 1 achter laatste zin
        synth, real_last, dummy = worker.prepare_loop_bridge_tts_text(
            "And that is why you should",
            "Stop chasing people who don't text back.",
        )
        self.assertEqual(real_last, "And that is why you should")
        self.assertEqual(dummy, "stop chasing")
        self.assertEqual(synth, "And that is why you should stop chasing.")

        # Exact knippen vóór het eerste dummy-woord + dummy-woorden uit captions filteren
        raw_bounds = [
            {"text": "And", "offset": 0.00, "duration": 0.14},
            {"text": "that", "offset": 0.15, "duration": 0.16},
            {"text": "is", "offset": 0.32, "duration": 0.10},
            {"text": "why", "offset": 0.43, "duration": 0.18},
            {"text": "you", "offset": 0.62, "duration": 0.12},
            {"text": "should", "offset": 0.75, "duration": 0.24},
            {"text": "stop", "offset": 1.03, "duration": 0.22},
            {"text": "chasing", "offset": 1.26, "duration": 0.30},
        ]
        cut_sec, real_bounds = worker.compute_loop_cut_sec(raw_bounds, "And that is why you should")
        self.assertIsNotNone(cut_sec)
        assert cut_sec is not None
        self.assertGreaterEqual(cut_sec, 0.99)
        self.assertLessEqual(cut_sec, 1.03)
        self.assertEqual([b["text"] for b in real_bounds], ["And", "that", "is", "why", "you", "should"])

        # Contraction-tokenisatie wordt ook netjes herkend
        contraction_bounds = [
            {"text": "So", "offset": 0.00, "duration": 0.14},
            {"text": "don", "offset": 0.15, "duration": 0.12},
            {"text": "'t", "offset": 0.27, "duration": 0.09},
            {"text": "wait", "offset": 0.40, "duration": 0.22},
        ]
        cut_c, bounds_c = worker.compute_loop_cut_sec(contraction_bounds, "So don't")
        self.assertIsNotNone(cut_c)
        assert cut_c is not None
        self.assertLessEqual(cut_c, 0.40)
        self.assertEqual(len(bounds_c), 3)

        # Veilige fallback wanneer dummy-woorden ontbreken
        cut_none, bounds_none = worker.compute_loop_cut_sec(raw_bounds[:6], "And that is why you should")
        self.assertIsNone(cut_none)
        self.assertEqual(bounds_none, [])

        # Controleer dat convert_beat_mp3_to_wav met cut_after_sec + trail_pad_sec=0.0 exact trimt
        with tempfile.TemporaryDirectory(prefix="looptrim_") as tmp:
            work = Path(tmp)
            src_mp3 = work / "loop_src.mp3"
            out_wav = work / "loop_out.wav"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=2.0",
                    "-c:a", "libmp3lame", "-q:a", "4", str(src_mp3),
                ],
                check=True,
            )
            trim_lead = worker.convert_beat_mp3_to_wav(
                src_mp3,
                out_wav,
                trim_silence=False,
                cut_after_sec=1.0,
                fade_out_sec=0.012,
                trail_pad_sec=0.0,
            )
            self.assertEqual(trim_lead, 0.0)
            actual_dur = worker.ffprobe_info(out_wav)["duration"]
            self.assertAlmostEqual(actual_dur, 1.0, delta=0.06)

    def test_16_9_smaller_subtitles_and_livelier_action(self) -> None:
        words = [
            {"word": "First", "start": 0.10, "end": 0.40},
            {"word": "step", "start": 0.42, "end": 0.70},
            {"word": "forward.", "start": 0.72, "end": 1.05},
        ]
        ass_16_9 = worker.build_ass_subtitles(words, "16:9")
        self.assertIn("PlayResX: 1920", ass_16_9)
        self.assertIn("PlayResY: 1080", ass_16_9)
        self.assertIn("Style: Default,DejaVu Sans,72,", ass_16_9)
        self.assertIn(",1,5.5,2.0,2,110,110,52,1", ass_16_9)

        geo_norm = scene_renderer.get_pose_geometry("explain", 5, 1.0)
        geo_16_9 = scene_renderer.get_pose_geometry("explain", 5, 1.45)
        self.assertNotEqual(geo_norm["rightArm"], geo_16_9["rightArm"])
        self.assertNotEqual(geo_norm["torsoRotate"], geo_16_9["torsoRotate"])

        import importlib.util
        if importlib.util.find_spec("numpy") is not None:
            beats = [
                {
                    "say": "Step forward right now.",
                    "prop": "exclamation",
                    "figures": [{"who": "a", "pose": "walk_toward", "at": "left", "emotion": "confident"}],
                }
            ]
            r_16_9 = scene_renderer.FastStageRenderer("16:9", beats, [2.0])
            f_start = r_16_9.render_frame_rgb_bytes(0)
            f_mid = r_16_9.render_frame_rgb_bytes(25)
            self.assertNotEqual(f_start, f_mid)

    def test_tts_retries_sequential_pacing_and_voice_fallback(self) -> None:
        import asyncio
        from unittest.mock import patch

        en_cands = worker._build_tts_voice_candidates("en-GB-RyanNeural")
        self.assertEqual(en_cands[0], "en-GB-RyanNeural")
        self.assertEqual(len(en_cands), len(set(en_cands)))
        self.assertTrue(all(v.startswith(("en-GB-", "en-IE-", "en-US-")) and v in worker._MALE_VOICES for v in en_cands))

        nl_f_cands = worker._build_tts_voice_candidates("nl-NL-FennaNeural")
        self.assertEqual(nl_f_cands, ["nl-NL-FennaNeural", "nl-BE-DenaNeural"])

        # First 4 attempts keep requested voice; attempts 4..7 rotate through deep European backup voices first
        self.assertEqual(
            [worker._pick_retry_voice("en-GB-RyanNeural", i) for i in range(4)],
            ["en-GB-RyanNeural"] * 4,
        )
        self.assertEqual(worker._pick_retry_voice("en-GB-RyanNeural", 4), "en-GB-ThomasNeural")
        self.assertEqual(worker._pick_retry_voice("en-GB-RyanNeural", 5), "en-IE-ConnorNeural")

        # Simulated 1006 turn.start drop on primary voice across 4 attempts recovers with backup voice
        # and locks voice_remap so beat 2 immediately uses the exact same backup voice.
        calls: list[tuple[int, str]] = []
        sleeps: list[float] = []
        remap: dict[str, str] = {}

        async def fake_tts_to_mp3(text: str, voice: str, rate: str, out_mp3: Path, pitch: str = "+0Hz", volume: str = "+0%"):
            calls.append((int(out_mp3.stem.split("_")[1]), voice))
            if voice == "en-US-AndrewNeural":
                raise RuntimeError("close code 1006, received: turn.start, response")
            out_mp3.write_bytes(b"FAKE_MP3")
            return [{"text": text.split()[0], "offset": 0.0, "duration": 0.2}]

        async def fake_sleep(sec: float) -> None:
            sleeps.append(sec)

        with tempfile.TemporaryDirectory(prefix="tts_retry_") as tmp:
            p0 = Path(tmp) / "beat_000.mp3"
            p1 = Path(tmp) / "beat_001.mp3"
            jobs = [
                (0, "en-US-AndrewNeural", "Hello world", "+0%", "+0Hz", "+0%", p0),
                (1, "en-US-AndrewNeural", "Second beat", "+0%", "+0Hz", "+0%", p1),
            ]
            with patch.object(worker, "_tts_to_mp3", side_effect=fake_tts_to_mp3), patch.object(
                asyncio, "sleep", side_effect=fake_sleep
            ):
                bounds = asyncio.run(
                    worker._tts_batch_async(jobs, concurrency=1, request_delay_sec=2.0, voice_remap=remap)
                )

        self.assertEqual(set(bounds.keys()), {0, 1})
        self.assertEqual(remap.get("en-US-AndrewNeural"), "en-GB-RyanNeural")
        # Beat 0 tries Andrew 4 times then succeeds on Ryan (deep EU narrator); beat 1 goes straight to Ryan!
        self.assertEqual(calls, [
            (0, "en-US-AndrewNeural"),
            (0, "en-US-AndrewNeural"),
            (0, "en-US-AndrewNeural"),
            (0, "en-US-AndrewNeural"),
            (0, "en-GB-RyanNeural"),
            (1, "en-GB-RyanNeural"),
        ])
        # Backoff waits 5, 10, 15, 20s + 2s inter-beat pause
        self.assertEqual(sleeps, [5.0, 10.0, 15.0, 20.0, 2.0])

        # Exhausting all 8 retries must raise loudly (no silent audio)
        async def always_fail(*_args, **_kwargs):
            raise RuntimeError("close code 1006")

        with tempfile.TemporaryDirectory(prefix="tts_fail_") as tmp:
            p0 = Path(tmp) / "beat_000.mp3"
            jobs = [(0, "en-US-AndrewNeural", "Always fails", "+0%", "+0Hz", "+0%", p0)]
            with patch.object(worker, "_tts_to_mp3", side_effect=always_fail), patch.object(
                asyncio, "sleep", side_effect=fake_sleep
            ):
                with self.assertRaisesRegex(RuntimeError, "Gemini TTS mislukt bij beat 1"):
                    asyncio.run(worker._tts_batch_async(jobs, concurrency=1, request_delay_sec=0.0))

    def test_horror_lighting_and_devil_accessory_sanitize_and_render(self) -> None:
        raw = [
            {
                "say": "Dark psychology exposes how manipulation works.",
                "title": "DARK PSYCHOLOGY",
                "lighting": "horror",
                "figures": [
                    {"who": "a", "pose": "explain", "at": "left", "emotion": "confident", "accessory": "devil"},
                    {"who": "b", "pose": "step_back", "at": "right", "emotion": "scared"},
                ],
            }
        ]
        cleaned = worker.sanitize_beats(raw)
        self.assertEqual(cleaned[0]["lighting"], "horror")
        self.assertEqual(cleaned[0]["figures"][0]["accessory"], "devil")

        import importlib.util
        if importlib.util.find_spec("numpy") is not None and importlib.util.find_spec("PIL") is not None:
            normal_beat = [
                {
                    "say": "Speak calmly and listen carefully.",
                    "title": "SPEAK CALMLY",
                    "lighting": "default",
                    "figures": [
                        {"who": "a", "pose": "explain", "at": "left", "emotion": "confident"},
                        {"who": "b", "pose": "step_back", "at": "right", "emotion": "scared"},
                    ],
                }
            ]
            r_horror = scene_renderer.FastStageRenderer("9:16", cleaned, [2.0])
            r_normal = scene_renderer.FastStageRenderer("9:16", normal_beat, [2.0])
            f_horror = r_horror.render_frame_rgb_bytes(18)
            f_normal = r_normal.render_frame_rgb_bytes(18)
            self.assertNotEqual(f_horror, f_normal)
            # Also confirm auto-devil fallback when lighting=horror and accessory omitted
            auto_beat = [
                {
                    "say": "Hidden manipulation.",
                    "lighting": "horror",
                    "figures": [{"who": "a", "pose": "idle", "at": "center", "emotion": "angry"}],
                }
            ]
            r_auto = scene_renderer.FastStageRenderer("9:16", auto_beat, [2.0])
            f_auto = r_auto.render_frame_rgb_bytes(10)
            self.assertGreater(len(f_auto), 0)
            # Confirm overhead camera and all 3 devilish action poses render cleanly
            for d_pose in ("devil_scare", "devil_taunt", "devil_threat"):
                dp_beat = [
                    {
                        "say": f"Devil action {d_pose}.",
                        "lighting": "horror",
                        "figures": [{"who": "a", "pose": d_pose, "at": "left", "accessory": "devil"}],
                    }
                ]
                dp_clean = worker.sanitize_beats(dp_beat)
                self.assertEqual(dp_clean[0]["figures"][0]["pose"], d_pose)
                r_dp = scene_renderer.FastStageRenderer("9:16", dp_clean, [2.0])
                f_dp = r_dp.render_frame_rgb_bytes(12)
                self.assertGreater(len(f_dp), 0)

            oh_beat = [
                {
                    "say": "He watches from above.",
                    "lighting": "horror",
                    "camera": "overhead",
                    "figures": [{"who": "a", "pose": "idle", "at": "center", "accessory": "devil"}],
                }
            ]
            r_oh = scene_renderer.FastStageRenderer("9:16", oh_beat, [2.0])
            f_oh = r_oh.render_frame_rgb_bytes(12)
            self.assertGreater(len(f_oh), 0)

    def test_grounded_poses_phone_chat_perspective_and_smart_beneficiary(self) -> None:
        # 1. Calm poses hold steady without continuous sine wobble once settled
        for pose in ("explain", "talk", "listen", "scroll_phone"):
            g18 = scene_renderer.get_pose_geometry(pose, 18)
            g42 = scene_renderer.get_pose_geometry(pose, 42)
            self.assertLessEqual(abs((g42.get("torsoDy") or 0) - (g18.get("torsoDy") or 0)), 0.6)
            self.assertLessEqual(abs(g42["leftArm"][2] - g18["leftArm"][2]), 0.6)
            self.assertLessEqual(abs(g42["rightArm"][2] - g18["rightArm"][2]), 0.6)

        # 2. App-gesprek / texting beats automatically route to scroll_phone + phone_glow
        chat_beat = worker.sanitize_beats([
            {
                "say": 'In een app-gesprek stuur je "Hey, morgen koffie?" en je wacht rustig.',
                "figures": [
                    {"who": "a", "pose": "idle", "at": "center"},
                    {"who": "b", "pose": "celebrate", "at": "right", "emotion": "happy"},
                ],
            }
        ])[0]
        self.assertEqual(chat_beat.get("scenicAction"), "phone_glow")
        self.assertEqual(chat_beat.get("prop"), "phone")
        self.assertEqual(chat_beat["figures"][0]["pose"], "scroll_phone")
        self.assertNotIn(chat_beat["figures"][1]["pose"], ("celebrate", "clap", "smile"))

        # Verify chatThread extraction in pure Python (zero fake reply buttons / @HER meta labels)
        chat_thread = scene_renderer._extract_chat_thread_for_phone_beat(chat_beat, 540.0, 1920, 1080, False)
        self.assertGreaterEqual(len(chat_thread["messages"]), 1)
        self.assertFalse(any("short & calm reply" in m["text"].lower() or "kort & rustig" in m["text"].lower() for m in chat_thread["messages"]))
        self.assertEqual(chat_thread["contactLabel"], "")
        self.assertNotIn("ACTIEF GESPREK", chat_thread["statusLabel"])

        split_first = {"say": "In een app-gesprek stuur je", "scenicAction": "phone_glow"}
        split_second = {"say": '"Hey, morgen koffie?" en je wacht rustig.'}
        v_thread = scene_renderer._extract_chat_thread_for_phone_beat(split_first, 540.0, 1080, 1920, True, next_beat=split_second)
        self.assertEqual(v_thread["cardX"], 540.0)
        self.assertLess(v_thread["cardY"], 1920 * 0.36)
        self.assertLess(v_thread["cardY"] + v_thread["cardH"] * 0.5, 785.0)
        self.assertTrue(any("Hey, morgen koffie?" in m["text"] for m in v_thread["messages"]))
        self.assertEqual(v_thread["contactLabel"], "")
        self.assertEqual(v_thread["statusLabel"], "")

        import importlib.util
        if importlib.util.find_spec("numpy") is not None and importlib.util.find_spec("PIL") is not None:
            r_chat = scene_renderer.FastStageRenderer("16:9", [chat_beat], [2.5])
            frame_state = r_chat.compute_frame_state(30)
            scenic = frame_state.get("scenicProp") or {}
            self.assertEqual(scenic.get("kind"), "phone_glow")
            self.assertIsNotNone(scenic.get("chatThread"))
            self.assertEqual(frame_state.get("speechBubbles"), [])
            figs_by_who = {f["fig"]["who"]: f for f in frame_state["figures"]}
            self.assertGreater(figs_by_who["a"]["scale"], figs_by_who["b"]["scale"])
            self.assertLessEqual(figs_by_who["b"]["opacity"], 0.82)
            self.assertLess(figs_by_who["b"]["opacity"], figs_by_who["a"]["opacity"])

            # Horizontal stillness on standing 16:9 explain/argue beats
            stand_beat = {
                "say": "Hold eye contact without fidgeting.",
                "figures": [
                    {"who": "a", "pose": "explain", "at": "left"},
                    {"who": "b", "pose": "argue", "at": "right"},
                ],
            }
            r_stand = scene_renderer.FastStageRenderer("16:9", [stand_beat], [2.0])
            fs0 = r_stand.compute_frame_state(10)["figures"]
            fs1 = r_stand.compute_frame_state(38)["figures"]
            self.assertAlmostEqual(fs0[0]["x"], fs1[0]["x"], places=2)
            self.assertAlmostEqual(fs0[1]["x"], fs1[1]["x"], places=2)

        # 4. Smart beneficiary rule: benefit solely for yellow A never causes white B to cheer/clap/smile
        for benefit_say in (
            "This works really well for you in tough talks.",
            "Dit werkt heel goed voor jou zodra je stil blijft.",
        ):
            cleaned = worker.sanitize_beats([
                {
                    "say": benefit_say,
                    "figures": [
                        {"who": "a", "pose": "explain", "at": "left", "emotion": "confident"},
                        {"who": "b", "pose": "celebrate", "at": "right", "emotion": "happy"},
                    ],
                }
            ])[0]
            partner = cleaned["figures"][1]
            self.assertNotIn(partner["pose"], ("celebrate", "clap", "smile"))
            self.assertNotEqual(partner.get("emotion"), "happy")

    def test_noir_backgrounds_and_european_voice_lock(self) -> None:
        import noir_backgrounds

        self.assertEqual(len(noir_backgrounds.NOIR_ROOM_IDS), 7)
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="Scrolling on the couch", poses=["scroll_phone"], beat_index=0),
            "living_room_couch",
        )
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="Lying alone in bed by the window moon", beat_index=1),
            "bedroom_night",
        )
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="Watching people leave through the gate", beat_index=2),
            "courtyard_gate",
        )
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="We ignore dinner at the table", beat_index=3),
            "dining_room",
        )
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="Friends laughing", scenic_action="table_group", beat_index=4),
            "cafe_patio",
        )
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="Chasing everyone who walked away down the alley", beat_index=5),
            "night_alley",
        )
        self.assertEqual(
            noir_backgrounds.pick_noir_room_for_beat(say="Coffee with someone who stays beside you", beat_index=6),
            "street_cafe",
        )

        # Desaturation triggers only on late turning-point loss beats
        self.assertFalse(noir_backgrounds.should_desaturate_beat("You end up losing the people", "wrong", 0, 8))
        self.assertTrue(noir_backgrounds.should_desaturate_beat("You end up losing the people", "wrong", 6, 8))
        self.assertFalse(noir_backgrounds.should_desaturate_beat("You end up losing the people", "wrong", 7, 8))

        # Deep European narrator voices are preserved and pitched uniformly to -10Hz
        for eu_voice in ("en-GB-RyanNeural", "en-GB-ThomasNeural", "en-IE-ConnorNeural", "en-GB-AlfieNeural"):
            resolved, lang, switched = worker.ensure_voice_matches_script_language(
                "Have you ever noticed why people only remember who left?",
                eu_voice,
                fallback_lang="en",
            )
            self.assertEqual(resolved, eu_voice)
            self.assertEqual(lang, "en")
            self.assertFalse(switched)
            self.assertEqual(worker.get_narrator_pitch(eu_voice), "-10Hz")

    def test_cinematic_fx_and_rich_sfx_library(self) -> None:
        import cinematic_fx

        # Default mood is now warm film-score noir_cinema when no narrow keyword dominates
        self.assertEqual(music_selector.detect_music_mood("Have you ever noticed what stays quiet?"), "noir_cinema")

        # Finger snap -> exact smooth 0.30s dip-to-black curve
        snap = cinematic_fx.plan_beat_cinematic_fx(
            say="And suddenly they vanish without a word.",
            beat_index=2,
            total_beats=8,
            duration_sec=2.6,
        )
        self.assertEqual(snap["transition"], "finger_snap_blackout")
        self.assertEqual(snap["sfx"], "finger_snap")
        self.assertEqual(cinematic_fx.evaluate_cinematic_fx(snap, 0.0, 2.6)["blackout_alpha"], 0.0)
        in_alpha = cinematic_fx.evaluate_cinematic_fx(snap, 0.04, 2.6)["blackout_alpha"]
        self.assertTrue(0.1 < in_alpha < 0.9, f"Expected smooth ramp-in, got {in_alpha}")
        self.assertEqual(cinematic_fx.evaluate_cinematic_fx(snap, 0.15, 2.6)["blackout_alpha"], 1.0)
        out_alpha = cinematic_fx.evaluate_cinematic_fx(snap, 0.26, 2.6)["blackout_alpha"]
        self.assertTrue(0.1 < out_alpha < 0.9, f"Expected smooth ramp-out, got {out_alpha}")
        self.assertEqual(cinematic_fx.evaluate_cinematic_fx(snap, 0.31, 2.6)["blackout_alpha"], 0.0)

        # Beat 1 (direct na intro/hook) triggert altijd vingerknip
        beat1_snap = cinematic_fx.plan_beat_cinematic_fx(
            say="Het is een stille beslissing.",
            beat_index=1,
            total_beats=6,
            duration_sec=2.5,
        )
        self.assertEqual(beat1_snap["transition"], "finger_snap_blackout")
        self.assertEqual(beat1_snap["sfx"], "finger_snap")

        # Latere beats met has_previous_snap=True worden nooit een dubbele vingerknip (max 1 per short)
        beat2_no_snap = cinematic_fx.plan_beat_cinematic_fx(
            say="En ineens valt alles stil.",
            beat_index=2,
            total_beats=6,
            duration_sec=2.5,
            has_previous_snap=True,
        )
        self.assertNotEqual(beat2_no_snap["transition"], "finger_snap_blackout")
        self.assertNotEqual(beat2_no_snap["sfx"], "finger_snap")

        # Heartbeat double pulse
        heart = cinematic_fx.plan_beat_cinematic_fx(
            say="Anxiety and fear make your heart race alone.",
            beat_index=3,
            total_beats=8,
            duration_sec=2.8,
        )
        self.assertEqual(heart["transition"], "heartbeat_pulse")
        self.assertEqual(heart["sfx"], "heartbeat_thump")
        h1 = cinematic_fx.evaluate_cinematic_fx(heart, 0.16, 2.8)["zoom_offset"]
        hd = cinematic_fx.evaluate_cinematic_fx(heart, 0.29, 2.8)["zoom_offset"]
        h2 = cinematic_fx.evaluate_cinematic_fx(heart, 0.42, 2.8)["zoom_offset"]
        self.assertTrue(h1 > hd and h2 > hd)

        # All 14 procedural SFX clips synthesize non-empty finite PCM samples
        all_sfx = (
            "finger_snap",
            "think_chime",
            "notification_pop",
            "heartbeat_thump",
            "whoosh_soft",
            "door_thud",
            "footstep_soft",
            "clock_tick",
            "shutter_blink",
            "sigh_wind",
            "rise_tension",
            "bass_drop_soft",
            "cup_clink",
            "warm_resolve",
        )
        for kind in all_sfx:
            clip = music_selector._render_soft_sfx_clip(kind)
            self.assertGreater(len(clip), 2000, f"SFX {kind} too short: {len(clip)}")
            peak = max(abs(x) for x in clip)
            self.assertTrue(0.02 < peak <= 1.0, f"SFX {kind} unexpected peak={peak}")

        # End-to-end stereo noir_cinema BGM & synced multi-transition SFX WAV generation
        with tempfile.TemporaryDirectory(prefix="fxaudio_") as tmp:
            import wave
            work = Path(tmp)
            bgm_p = music_selector.generate_procedural_bgm_wav("noir_cinema", 4.0, work / "noir.wav")
            with wave.open(str(bgm_p), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 2, "Expected warm stereo BGM")
                self.assertGreaterEqual(wf.getnframes() / wf.getframerate(), 3.8)
            fx_beats = [
                {"say": "Have you noticed notifications?", "scenicAction": "phone_glow", "prop": "phone", "figures": [{"who": "a", "pose": "scroll_phone", "at": "center"}]},
                {"say": "Suddenly everything goes silent.", "figures": [{"who": "a", "pose": "idle", "at": "center"}]},
                {"say": "Why do we overthink this?", "figures": [{"who": "a", "pose": "sit_think", "at": "center"}]},
                {"say": "You feel anxious and alone.", "figures": [{"who": "a", "pose": "scared", "at": "center"}]},
                {"say": "Stay close to those who stay beside you.", "contrastTone": "right", "figures": [{"who": "a", "pose": "smile", "at": "center"}]},
            ]
            sfx_p = music_selector.generate_subtle_sfx_wav(fx_beats, [2.2, 2.0, 2.2, 2.4, 2.5], 11.3, work / "fx_sfx.wav")
            self.assertIsNotNone(sfx_p)
            sfx_info = worker.ffprobe_info(sfx_p)
            self.assertTrue(sfx_info["has_audio"])
            self.assertGreaterEqual(sfx_info["duration"], 11.0)

            # Test plan_blackouts: maximaal 1 blackout per short, direct na de intro/hook
            with tempfile.NamedTemporaryFile(suffix=".wav") as tmp_wav:
                worker.run_cmd(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=12.0", "-c:a", "pcm_s16le", tmp_wav.name])
                bo = worker.plan_blackouts(Path(tmp_wav.name), 12.0, hook_dur=2.8)
                self.assertLessEqual(len(bo), 1, "Mag maximaal 1 keer per short voorkomen")
                if bo:
                    self.assertAlmostEqual(bo[0], 2.8, delta=0.5, msg="Blackout moet direct na de intro/hook vallen")

    def test_hyper_motion_studio_light_and_ten_templates(self) -> None:
        import hyper_motion

        self.assertEqual(len(hyper_motion.ALLOWED_STYLE_PALETTES), 4)
        self.assertIn("studio_light", hyper_motion.ALLOWED_STYLE_PALETTES)
        self.assertTrue(hyper_motion.MOTION_PALETTES["studio_light"]["is_light"])
        self.assertEqual(len(hyper_motion.ALLOWED_MOTION_CARD_KINDS), 10)
        for kind in hyper_motion.ALLOWED_MOTION_CARD_KINDS:
            cleaned = hyper_motion.sanitize_motion_card(
                {
                    "kind": kind,
                    "title": "Code to video",
                    "eyebrow": "HYPERFRAMES",
                    "actionBefore": "Paid API",
                    "actionAfter": "Coded €0",
                    "highlightWord": "FREE",
                    "variant": "full_card",
                    "palette": "studio_light",
                }
            )
            self.assertIsNotNone(cleaned)
            self.assertEqual(cleaned["kind"], kind)
            self.assertEqual(cleaned["palette"], "studio_light")

    def test_claude_video_critique_regression_fixes(self) -> None:
        import importlib.util
        import cinematic_fx
        import noir_backgrounds

        raw_beats = [
            {"say": "If I wanted to ruin your reputation,", "title": "RUIN YOUR REPUTATION", "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "listen", "at": "right"}]},
            {"say": "I wouldn't talk behind your back—I'd defend you.", "title": "ID DEFEND", "figures": [{"who": "a", "pose": "whisper", "at": "left"}, {"who": "b", "pose": "worried", "at": "right"}]},
            {"say": "One bad day, one snap at a friend.", "title": "ONE BAD DAY", "figures": [{"who": "a", "pose": "point", "at": "left"}, {"who": "b", "pose": "step_back", "at": "right"}]},
            {"say": "Next day I tell everyone,", "title": "DAY I TELL EVERYONE", "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "listen", "at": "right"}]},
            {"say": "Be nice, she's going through a lot.", "title": "GOING THROUGH A LOT", "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "think", "at": "right"}]},
            {"say": "Now they think something's wrong with you.", "title": "SOMETHINGS WRONG", "speechBubbles": [{"who": "a", "text": "Something's wrong with"}], "figures": [{"who": "a", "pose": "point", "at": "left"}, {"who": "b", "pose": "think", "at": "right"}]},
            {"say": 'That night I text you: "They talked, I defended you."', "title": "TEXT CONVERSATION", "scenicAction": "phone_glow", "figures": [{"who": "a", "pose": "scroll_phone", "at": "left"}, {"who": "b", "pose": "listen", "at": "right"}]},
            {"say": 'You cut them off, and I tell them, "Told you."', "title": "CUT THEM OFF", "figures": [{"who": "a", "pose": "shout", "at": "left"}, {"who": "b", "pose": "turn_away", "at": "right"}]},
            {"say": "Zero bad words, all your friends gone.", "title": "ALL YOUR FRIENDS GONE", "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "worried", "at": "right"}]},
        ]
        cleaned = worker.sanitize_beats(raw_beats)

        # 1. Apostrophes healed & zero meta titles
        healed_single = worker.sanitize_beats([raw_beats[1]])
        self.assertEqual(healed_single[0]["title"], "I'D DEFEND")
        for b in cleaned:
            self.assertNotIn(b["title"], ("TEXT CONVERSATION", "HET APP-GESPREK", "ACTIVE CHAT", "ACTIEF GESPREK", "SOMETHINGS WRONG"))
            for sb in b.get("speechBubbles") or []:
                self.assertNotRegex(sb["text"], r"\b(WITH|FOR|TO|OF)\s*$")

        # 2. Selective headlines <= 4 on >= 5 beats while hook beat 0 stays titled
        self.assertTrue(cleaned[0]["title"])
        titled = [b for b in cleaned if str(b.get("title") or "").strip()]
        self.assertLessEqual(len(titled), 4)

        # 3. Punchline close-ups & never crush "all your friends gone" to blackout
        gone_beat = cleaned[8]
        self.assertEqual(gone_beat.get("camera"), "close_up_eyes")
        fx_gone = cinematic_fx.plan_beat_cinematic_fx(gone_beat["say"], beat_index=8, total_beats=len(cleaned), duration_sec=2.4)
        self.assertNotEqual(fx_gone["transition"], "finger_snap_blackout")
        self.assertEqual(cinematic_fx.evaluate_cinematic_fx(fx_gone, 0.15, 2.4)["blackout_alpha"], 0.0)

        # 4. Coherent room continuity across multi-beat narrative
        prev_r = None
        holds = 0
        for i, b in enumerate(cleaned):
            r_id = noir_backgrounds.pick_noir_room_for_beat(
                say=b["say"],
                scenic_action=b.get("scenicAction") or "",
                poses=[f["pose"] for f in b.get("figures") or []],
                beat_index=i,
                prev_room=prev_r,
                total_beats=len(cleaned),
            )
            if prev_r is not None and r_id == prev_r:
                holds += 1
            prev_r = r_id
        self.assertGreaterEqual(holds, 3)

        # 5. Smooth radial gradient glow + clean title zone + renderer state when numpy & PIL are present
        if importlib.util.find_spec("numpy") is not None and importlib.util.find_spec("PIL") is not None:
            import numpy as np
            from PIL import Image, ImageDraw

            ov = Image.new("RGBA", (600, 600), (0, 0, 0, 0))
            noir_backgrounds._draw_radial_glow(ov, ImageDraw.Draw(ov), 300.0, 300.0, 140.0, (240, 154, 36), 0.36)
            alpha_col = np.asarray(ov)[:, 300, 3]
            center_a = int(alpha_col[300])
            mid_a = int(alpha_col[365])
            edge_a = int(alpha_col[435])
            self.assertGreater(center_a, mid_a)
            self.assertGreater(mid_a, edge_a)
            self.assertLessEqual(edge_a, 8)

            room_bedroom = noir_backgrounds.get_noir_room_base("bedroom_night", 1080, 1920, True)
            arr_room = np.asarray(room_bedroom)
            title_zone_max = int(arr_room[180:485, 220:860, :3].max())
            self.assertLess(title_zone_max, 90, f"Title zone has distracting bright decor max={title_zone_max}")

            renderer = scene_renderer.FastStageRenderer("9:16", cleaned, [2.0] * len(cleaned))
            fs_gone = renderer.compute_frame_state(8 * 60 + 24)
            self.assertEqual(fs_gone["camera"], "close_up_eyes")
            self.assertGreaterEqual(fs_gone["cameraZoom"], 1.55)
            for fig_st in fs_gone["figures"]:
                self.assertGreaterEqual(fig_st["opacity"], 0.76)

        # 6. Audio export sample rate == 48000 Hz and peak <= -1.0 dB
        with tempfile.TemporaryDirectory(prefix="audiocap_") as tmp:
            work = Path(tmp)
            silent_mp4 = work / "silent.mp4"
            vo_wav = work / "vo.wav"
            bgm_wav = work / "bgm.wav"
            ass_file = work / "subs.ass"
            out_mp4 = work / "out.mp4"
            worker.run_cmd(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=#08090d:s=640x360:r=30:d=2.0", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(silent_mp4)])
            # Deliberately hot 0 dBFS sine voice + BGM to verify limiter caps output peaks <= -1.0 dB
            worker.run_cmd(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:sample_rate=96000:duration=2.0,volume=1.0", "-c:a", "pcm_s16le", str(vo_wav)])
            worker.run_cmd(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=110:sample_rate=96000:duration=2.0,volume=0.8", "-c:a", "pcm_s16le", str(bgm_wav)])
            ass_file.write_text(worker.build_ass_subtitles([{"word": "Test", "start": 0.1, "end": 1.5}], "16:9"), encoding="utf-8")
            worker.mix_final_video(silent_mp4, vo_wav, ass_file, out_mp4, work, bgm_wav)

            sr_out = subprocess.check_output(
                ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "default=nw=1:nokey=1", str(out_mp4)],
                text=True,
            ).strip()
            self.assertEqual(sr_out, "48000")

            vol_proc = subprocess.run(
                ["ffmpeg", "-i", str(out_mp4), "-af", "volumedetect", "-f", "null", "-"],
                capture_output=True,
                text=True,
                check=True,
            )
            m_peak = re.search(r"max_volume:\s*([-+]?\d+(?:\.\d+)?)\s*dB", vol_proc.stderr)
            self.assertIsNotNone(m_peak, f"Could not parse max_volume from {vol_proc.stderr}")
            self.assertLessEqual(float(m_peak.group(1)), -1.0, f"Expected audio peak <= -1.0 dB, got {m_peak.group(1)} dB")

    def test_dark_cinematic_accessories_parity_and_lighting(self):
        import importlib.util
        import noir_backgrounds

        self.assertEqual(len(noir_backgrounds.DARK_ACCESSORY_IDS), 8)
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "living_room_couch", say="Every manipulation is just strategy for control"
            ),
            ("chess_pieces",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "bedroom_night", say="Wait three seconds and pause in silence"
            ),
            ("grandfather_clock",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "bedroom_night", say="Drop the mask and confront your own ego"
            ),
            ("oak_mirror",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "dining_room", say="Read the quiet truth and study the lesson"
            ),
            ("candle_books",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "dining_room", say="No document or written promise excuses crossed boundaries"
            ),
            ("antique_desk",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "courtyard_gate", say="Watch them walk out the door and leave"
            ),
            ("shadow_doorway",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "street_cafe", say="Share warm coffee with a friend who stayed beside you"
            ),
            ("teacup_table",),
        )
        self.assertEqual(
            noir_backgrounds.pick_dark_story_accessories(
                "living_room_couch", say="Scrolling the phone alone under the moon", poses=["scroll_phone"]
            ),
            ("night_window",),
        )

        capped = noir_backgrounds.pick_dark_story_accessories(
            "bedroom_night",
            say="Strategy and control, wait for the clock, look in the mirror, read the book, sign the contract",
        )
        self.assertEqual(len(capped), 2)

        for room in noir_backgrounds.NOIR_ROOM_IDS:
            fb = noir_backgrounds.pick_dark_story_accessories(room, say="abstract neutral line")
            self.assertEqual(len(fb), 1)
            self.assertIn(fb[0], noir_backgrounds.DARK_ACCESSORY_IDS)

        if importlib.util.find_spec("numpy") is not None and importlib.util.find_spec("PIL") is not None:
            import numpy as np

            room_img = noir_backgrounds.render_noir_room_pil(
                "dining_room", 1080, 1920, 1460.0, accessories=("antique_desk", "candle_books")
            ).convert("RGB")
            arr = np.asarray(room_img, dtype=np.uint8)
            dark_fraction = float((arr.max(axis=2) < 28).mean())
            self.assertGreater(dark_fraction, 0.70, f"Scene should remain predominantly black/dark, got {dark_fraction:.2f}")
            # Confirm warm golden highlights exist around accessory pools
            amber_pixels = int(((arr[..., 0] > 140) & (arr[..., 1] > 80) & (arr[..., 0] > arr[..., 2] + 40)).sum())
            self.assertGreater(amber_pixels, 200)

    def test_reputation_isolation_roles_pause_and_music(self) -> None:
        import cinematic_fx

        raw_beats = [
            {
                "say": "If I wanted to ruin your reputation, I wouldn't talk behind your back.",
                "title": "HOW TO DESTROY SOMEONE'S REPUTATION",
                "figures": [{"who": "a", "pose": "whisper", "at": "left"}, {"who": "b", "pose": "listen", "at": "right"}],
            },
            {
                "say": 'Next day I tell everyone, "Be nice, she\'s going through a lot."',
                "bystanderGroup": {"state": "listen", "count": 3, "side": "left"},
                "figures": [{"who": "a", "pose": "whisper", "at": "left"}, {"who": "b", "pose": "think", "at": "right"}],
            },
            {
                "say": "Now they think something's wrong with you.",
                "bystanderGroup": {"state": "turn_away", "count": 3, "side": "left"},
                "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "step_back", "at": "right"}],
            },
            {
                "say": "One snap at a friend.",
                "figures": [{"who": "a", "pose": "argue", "at": "left"}, {"who": "b", "pose": "step_back", "at": "right"}],
            },
            {
                "say": 'That night I text you: "They talked, I defended you."',
                "scenicAction": "phone_glow",
                "targetReaction": "flinch",
                "figures": [{"who": "a", "pose": "scroll_phone", "at": "left"}, {"who": "b", "pose": "step_back", "at": "right"}],
            },
            {
                "say": 'You cut them off, and I tell them, "See? Told you."',
                "bystanderGroup": {"state": "exit_frame", "count": 3, "side": "left"},
                "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "turn_away", "at": "right"}],
            },
            {
                "say": "Zero bad words, all your friends gone.",
                "camera": "close_up_eyes",
                "figures": [{"who": "a", "pose": "explain", "at": "left"}, {"who": "b", "pose": "worried", "at": "right"}],
            },
            {
                "say": 'ask, "What did they say?"',
                "warningAccent": True,
                "pauseBefore": True,
                "camera": "normal",
                "speechBubbles": [{"who": "b", "text": "What did they say?", "style": "question"}],
                "figures": [{"who": "a", "pose": "idle", "at": "left"}, {"who": "b", "pose": "think", "at": "right"}],
            },
        ]
        cleaned = worker.sanitize_beats(raw_beats)

        # 1. Preserve bystanderGroup, targetReaction, warningAccent, pauseBefore, and HOW TO headline
        self.assertEqual(cleaned[0]["title"], "HOW TO DESTROY SOMEONE'S REPUTATION")
        self.assertEqual(cleaned[1].get("bystanderGroup", {}).get("state"), "listen")
        self.assertEqual(cleaned[2].get("bystanderGroup", {}).get("state"), "turn_away")
        self.assertEqual(cleaned[4].get("targetReaction"), "flinch")
        self.assertEqual(cleaned[5].get("bystanderGroup", {}).get("state"), "exit_frame")
        self.assertEqual(cleaned[6].get("camera"), "close_up_eyes")
        self.assertTrue(cleaned[7].get("warningAccent"))
        self.assertTrue(cleaned[7].get("pauseBefore"))
        self.assertIn(cleaned[7].get("camera"), (None, "normal"))

        # 2. Voice profile respects pauseBefore
        vp = worker.compute_beat_voice_profile(cleaned[7], "normaal")
        self.assertTrue(vp.get("pause_before"))

        # 3. Quality gate accepts warningAccent + bystanderGroup beats
        script = " ".join(b["say"] for b in cleaned)
        gate_res = worker.run_pre_export_quality_gate({"script": script, "beats": cleaned})
        self.assertFalse(gate_res.get("blocked"), f"Quality gate blocked: {gate_res}")

        # 4. Phone notification chime fires even when beat_index > 3
        fx_phone = cinematic_fx.plan_beat_cinematic_fx(
            cleaned[4]["say"],
            beat_index=4,
            total_beats=len(cleaned),
            duration_sec=2.4,
            scenic_action=cleaned[4].get("scenicAction") or "",
        )
        self.assertEqual(fx_phone.get("sfx"), "notification_pop")

        # 5. Music mood selects dark suspense/tension pulse for reputation manipulation script
        mood = music_selector.detect_music_mood(script)
        self.assertIn(mood, ("suspense_pulse", "tension", "noir_cinema"))

        # 6. Hook title fades cleanly after ~2s while prop scale does not fade
        _, op_start = scene_renderer._title_overshoot_scale(0, is_first_beat=True)
        _, op_end = scene_renderer._title_overshoot_scale(66, is_first_beat=True)
        _, op_prop = scene_renderer._title_overshoot_scale(66, is_first_beat=True, fade_hook_after_2s=False)
        self.assertEqual(op_start, 1.0)
        self.assertEqual(op_end, 0.0)
        self.assertEqual(op_prop, 1.0)

        # 7. Phone chat attributes "They talked, I defended you." to manipulator 'a' with compact expanded cardH
        thread = scene_renderer._extract_chat_thread_for_phone_beat(cleaned[4], 320.0, 1080, 1920, True)
        self.assertIsNotNone(thread)
        self.assertEqual(thread["messages"][0]["who"], "a")
        self.assertEqual(thread["cardH"], 124)


class TestStructuredBeatDirectives(unittest.TestCase):
    def test_preserves_structured_fields_and_renders_cleanly(self):
        raw = [
            {
                "say": "How do you respond when someone disrespects you in front of others?",
                "title": "HOW TO HANDLE DISRESPECT",
                "beatLabel": "HOOK",
                "targetDurationSec": 3.0,
                "bystanderGroup": {"count": 3, "state": "listen", "side": "left", "excludeTarget": True},
                "figures": [
                    {"who": "a", "pose": "arms_crossed", "at": "left", "emotion": "neutral"},
                    {"who": "b", "pose": "point", "at": "right", "emotion": "arrogant"},
                ],
            },
            {
                "say": "Instead, pause for two full seconds.",
                "title": "",
                "beatLabel": "THE PAUSE",
                "targetDurationSec": 2.2,
                "pauseBefore": True,
                "noBlink": True,
                "contrastTone": "pause",
                "figures": [
                    {"who": "a", "pose": "arms_crossed", "at": "left", "emotion": "neutral"},
                    {"who": "b", "pose": "arms_crossed", "at": "right", "emotion": "tense"},
                ],
            },
            {
                "say": "'Are you okay?'",
                "title": "",
                "beatLabel": "THE RESPONSE",
                "targetDurationSec": 1.8,
                "targetReaction": "flinch",
                "bystanderGroup": {"count": 3, "state": "glance_target", "side": "left", "excludeTarget": True},
                "speechBubbles": [{"who": "a", "text": "Are you okay?", "style": "question"}],
                "figures": [
                    {"who": "a", "pose": "explain", "at": "left", "emotion": "confident"},
                    {"who": "b", "pose": "step_back", "at": "right", "emotion": "anxious", "fx": "sweat_drops"},
                ],
            },
            {
                "say": "I'm breaking down real social situations from the comments—so drop yours below, and maybe it's next.",
                "title": "",
                "beatLabel": "Q&A LOOP CTA",
                "targetDurationSec": 4.0,
                "directToCamera": True,
                "onScreenText": "Drop your situation below — maybe it's next.",
                "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}],
            },
        ]
        cleaned = worker.sanitize_beats(raw)
        self.assertEqual(cleaned[0]["targetDurationSec"], 3.0)
        self.assertEqual(cleaned[0]["beatLabel"], "HOOK")
        self.assertTrue(cleaned[1]["noBlink"])
        self.assertTrue(cleaned[1]["pauseBefore"])
        self.assertEqual(cleaned[2]["bystanderGroup"]["state"], "glance_target")
        self.assertEqual(cleaned[2]["speechBubbles"][0]["text"], "Are you okay?")
        self.assertTrue(cleaned[3]["directToCamera"])
        self.assertEqual(cleaned[3]["onScreenText"], "Drop your situation below — maybe it's next.")
        self.assertEqual(len(cleaned[3]["figures"]), 1)

        gate = worker.run_pre_export_quality_gate({"beats": cleaned})
        self.assertFalse(gate.get("blocked"), f"Quality gate blocked: {gate}")

        durs = [b["targetDurationSec"] for b in cleaned]
        ranges = scene_renderer.build_timeline_ranges(cleaned, durs)
        self.assertEqual(len(ranges), 4)
        self.assertEqual(ranges[-1]["end_frame"], round(sum(durs) * scene_renderer.FPS))
        try:
            import numpy as _np  # noqa: F401
            from PIL import Image as _Img  # noqa: F401
        except ImportError:
            return
        renderer = scene_renderer.FastStageRenderer(fmt="9:16", beats=cleaned, beat_durations=durs)
        for item in renderer.items:
            raw_bytes = renderer.render_frame_rgb_bytes(item["start_frame"] + 12)
            self.assertEqual(len(raw_bytes), 1080 * 1920 * 3)

    def test_pronoun_roles_and_group_tones_parity(self) -> None:
        raw = [
            {
                "say": "I stay calm while you point at him.",
                "figures": [
                    {"who": "a", "pose": "explain", "at": "left", "emotion": "confident", "isMain": True},
                    {"who": "b", "pose": "point", "at": "center", "emotion": "tense", "isMain": False},
                    {"who": "c", "pose": "listen", "at": "right", "emotion": "neutral", "isMain": False, "gender": "boy"},
                ],
                "speechBubbles": [{"who": "c", "text": "Wait.", "style": "normal"}],
                "arrow": {"from": "a", "to": "c"},
            },
            {
                "say": "We stay quiet while they panic.",
                "figures": [],
                "bystanderGroup": {"count": 3, "state": "listen", "side": "left", "tone": "yellow"},
                "opposingGroup": {"count": 3, "state": "listen", "side": "right", "tone": "white"},
            },
            {
                "say": "Wij blijven sterk.",
                "figures": [],
                "bystanderGroup": {"count": 3, "state": "listen", "side": "center", "tone": "yellow"},
            },
            {
                "say": "They talk behind your back.",
                "figures": [{"who": "b", "pose": "listen", "at": "left", "emotion": "confident", "isMain": False}],
                "bystanderGroup": {"count": 3, "state": "listen", "side": "right", "tone": "white"},
            },
        ]
        cleaned = worker.sanitize_beats(raw)
        self.assertEqual(len(cleaned[0]["figures"]), 3)
        self.assertEqual([f["who"] for f in cleaned[0]["figures"]], ["a", "b", "c"])
        self.assertFalse(cleaned[0]["figures"][2]["isMain"])
        self.assertEqual(cleaned[0]["figures"][2]["gender"], "boy")
        self.assertEqual(cleaned[0]["speechBubbles"][0]["who"], "c")
        self.assertEqual(cleaned[0]["arrow"], {"from": "a", "to": "c"})

        self.assertEqual(cleaned[1]["figures"], [])
        self.assertEqual(cleaned[1]["bystanderGroup"]["tone"], "yellow")
        self.assertEqual(cleaned[1]["bystanderGroup"]["side"], "left")
        self.assertEqual(cleaned[1]["opposingGroup"]["tone"], "white")
        self.assertEqual(cleaned[1]["opposingGroup"]["side"], "right")

        self.assertEqual(cleaned[2]["figures"], [])
        self.assertEqual(cleaned[2]["bystanderGroup"]["side"], "center")
        self.assertEqual(cleaned[2]["bystanderGroup"]["tone"], "yellow")

        self.assertEqual(cleaned[3]["figures"][0]["who"], "b")
        self.assertEqual(cleaned[3]["bystanderGroup"]["tone"], "white")

        try:
            import numpy as _np  # noqa: F401
            from PIL import Image as _Img  # noqa: F401
        except ImportError:
            return
        durs = [2.0, 2.0, 2.0, 2.0]
        renderer = scene_renderer.FastStageRenderer(fmt="9:16", beats=cleaned, beat_durations=durs)
        for item in renderer.items:
            raw_bytes = renderer.render_frame_rgb_bytes(item["start_frame"] + 16)
            self.assertEqual(len(raw_bytes), 1080 * 1920 * 3)

    def test_beg_pose_and_pleading_emotion_render(self) -> None:
        self.assertIn("beg", scene_renderer.ALLOWED_POSES)
        self.assertIn("pleading", scene_renderer.ALLOWED_EMOTIONS)
        self.assertIn("beg", worker.ALLOWED_POSES)
        self.assertIn("pleading", worker.ALLOWED_EMOTIONS)
        self.assertEqual(scene_renderer.default_emotion_for_pose("beg"), "pleading")
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("beg"))

        geo = scene_renderer.get_pose_geometry("beg", 24)
        self.assertGreaterEqual(geo["torsoDy"], 48.0)
        self.assertLessEqual(geo["headRotate"], -15.0)
        self.assertEqual(geo["leftLeg"][3], -11.0)
        self.assertEqual(geo["rightLeg"][3], -11.0)

        cleaned = worker.sanitize_beats(
            [
                {
                    "say": "Hij smeekt op zijn knieën.",
                    "figures": [
                        {"who": "a", "pose": "beg", "at": "left", "emotion": "pleading", "gender": "boy"},
                        {"who": "b", "pose": "arms_crossed", "at": "right", "emotion": "tense", "gender": "girl"},
                    ],
                }
            ]
        )
        self.assertEqual(cleaned[0]["figures"][0]["pose"], "beg")
        self.assertEqual(cleaned[0]["figures"][0]["emotion"], "pleading")

        try:
            import numpy as _np  # noqa: F401
            from PIL import Image as _Img  # noqa: F401
        except ImportError:
            return
        for gender in ("neutral", "girl"):
            sprite, ox, oy = scene_renderer._render_figure_sprite(
                {"who": "a", "pose": "beg", "emotion": "pleading", "gender": gender},
                partner_bias_x=5.0,
                scale=1.0,
                local_frame=24,
                slide_opacity=1.0,
            )
            self.assertGreater(sprite.width, 0)
            self.assertGreater(ox, 0)
            self.assertGreater(oy, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)




