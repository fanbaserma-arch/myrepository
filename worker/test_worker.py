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
for mod_name in ("edge_tts", "requests", "playwright", "playwright.sync_api"):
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
        self.assertEqual(cleaned[0]["title"], "DIT ZIJN ZES WOORDEN")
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

        self.assertEqual(len(scene_renderer.ALLOWED_POSES), 22)
        self.assertEqual(len(scene_renderer.ALLOWED_PROPS), 22)
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("punch"))
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("hug"))
        self.assertTrue(scene_renderer.pose_should_mirror_on_right("kiss"))
        self.assertIn("explain", scene_renderer.ALLOWED_POSES)
        self.assertIn("think", scene_renderer.ALLOWED_POSES)
        self.assertEqual(scene_renderer.sanitize_prop("lightbulb"), "lightbulb")
        self.assertEqual(scene_renderer.sanitize_prop("broken_heart"), "broken_heart")
        self.assertEqual(scene_renderer.sanitize_prop("bogus"), "none")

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
            {"word": "naar", "start": 1.35, "end": 1.60},   # gat ervoor
            {"word": "jou.", "start": 1.60, "end": 2.05},
        ]
        ass_text = worker.build_ass_subtitles(words, "9:16")
        self.assertIn("Style: Default,DejaVu Sans,64,", ass_text)
        self.assertIn(",490,1", ass_text)
        self.assertIn("&H004AE3F4&", ass_text)

        dialogues = [l for l in ass_text.splitlines() if l.startswith("Dialogue:")]
        self.assertEqual(len(dialogues), 4)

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

            all_moods = ("tension", "suspense_pulse", "relaxed", "warm_piano", "hopeful", "melancholic", "focus", "calm")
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
            self.assertEqual(p["rate"], "+0%")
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
        self.assertEqual(cv, "en-US-JennyNeural")
        self.assertTrue(is_ch2)
        self.assertEqual(clean2, "Stop explaining everything.")
        dlg_sr = scene_renderer.detect_dialogue_info(quote_beat)
        self.assertIsNotNone(dlg_sr)
        self.assertEqual(dlg_sr["who"], "b")
        self.assertEqual(dlg_sr["text"], "Stop explaining everything.")

        prefix_beat = {
            "say": "Zij: Dat bedoelde ik niet.",
            "figures": [
                {"who": "a", "pose": "idle", "at": "left"},
                {"who": "b", "pose": "point", "at": "right"},
            ],
        }
        cv_nl, is_ch3, clean3 = worker.resolve_beat_speaker_voice(prefix_beat, "nl-NL-FennaNeural")
        self.assertEqual(cv_nl, "nl-NL-MaartenNeural")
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

                def fake_whisper(wav_path: Path, voice_name: str):
                    return [
                        {"word": "Rustig", "start": 0.1, "end": 0.6},
                        {"word": "uitleggen.", "start": 0.6, "end": 1.3},
                    ]

                def fake_chunk(dist_dir, fmt, beats, tempo, beat_durations, start_frame, end_frame, out_mp4):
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
                            "figures": [{"who": "a", "pose": "idle", "at": "center"}],
                            "title": "ZONDER DATABASE",
                        }
                    ],
                }
                colab_render.render_project_to_mp4(project, out_mp4, fake_dist)
                info = worker.ffprobe_info(out_mp4)
                self.assertEqual(info["width"], 1080)
                self.assertEqual(info["height"], 1920)
                self.assertTrue(info["has_audio"])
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
        self.assertEqual(payload["hook_type"], "claim_contrast")
        self.assertEqual(payload["template_version"], viral_engine.TEMPLATE_VERSION)
        self.assertGreater(payload["words_per_second"], 0)
        self.assertTrue(payload["audit"]["has_seamless_loop"])
        self.assertGreaterEqual(payload["audit"]["total_score"], 75)
        self.assertEqual(payload["audit"]["blockers"], [])

        # Controleer dat alle 3 hook-types echt andere openingszinnen genereren
        openers = {
            viral_engine.build_viral_short_payload("Waarom stilte werkt", hook_type=ht)["beats"][0]["say"]
            for ht in viral_engine.HOOK_TYPES
        }
        self.assertEqual(len(openers), 3)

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


if __name__ == "__main__":
    unittest.main(verbosity=2)
