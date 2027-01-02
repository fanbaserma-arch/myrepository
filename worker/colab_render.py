"""
Standalone Google Colab / lokale MP4-renderer ZONDER Supabase.
Leest een uit de browser geëxporteerd *_colab.json bestand en voert alle 4 stappen
achter elkaar uit:
  1. edge-tts spraak + 120ms stilte
  2. faster-whisper woordtijden
  3. StageScene 30fps video-render (chunked) + ffprobe/signalstats controle
  4. Subtiele achtergrondmuziek (-27 LUFS) + gele ASS-ondertiteling -> final.mp4
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
import music_selector  # noqa: E402
import render_frames  # noqa: E402
import worker  # noqa: E402


def render_project_to_mp4(
    project: Dict[str, Any],
    out_mp4: Path,
    dist_dir: Path,
    custom_music: Optional[Path] = None,
) -> Path:
    beats = worker.sanitize_beats(project.get("beats"))
    if not beats or any((not b["say"] and not isinstance(b.get("sectionCard"), dict)) for b in beats):
        raise RuntimeError("Het JSON-project bevat geen geldige beats met ingesproken tekst.")

    fmt = "16:9" if project.get("format") == "16:9" else "9:16"
    tempo = str(project.get("tempo") or "normaal")
    music_spec = project.get("music_path")
    script_text = str(project.get("script") or " ".join(b["say"] for b in beats if b["say"]))
    voice, detected_lang, switched = worker.ensure_voice_matches_script_language(
        script_text,
        str(project.get("voice") or "").strip() or None,
        fallback_lang="en",
    )
    if switched:
        print(f"[Colab] Taalcheck ({detected_lang}): stem automatisch gewisseld naar {voice}.", flush=True)
    profiles = [worker.compute_beat_voice_profile(b, tempo) for b in beats]

    if render_frames.RENDER_ENGINE == "chrome" and not dist_dir.exists():
        raise RuntimeError(
            f"Map '{dist_dir}' ontbreekt. Draai eerst 'npm install && npm run build' in de projectmap."
        )

    with tempfile.TemporaryDirectory(prefix="colab_ren_") as tmp:
        work = Path(tmp)
        print(f"[Colab 1/4] Spraak dynamisch genereren voor {len(beats)} beats ({voice})...", flush=True)
        silence_wav = work / "silence_120ms.wav"
        silence_dramatic_wav = work / "silence_220ms.wav"
        worker.run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono:d={worker.GAP_SILENCE_SEC:.3f}",
            "-c:a", "pcm_s16le", str(silence_wav),
        ])
        worker.run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=0.220",
            "-c:a", "pcm_s16le", str(silence_dramatic_wav),
        ])

        silence_card_wav = work / "silence_card.wav"
        worker.run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono:d={worker.SECTION_CARD_DURATION_SEC:.3f}",
            "-c:a", "pcm_s16le", str(silence_card_wav),
        ])
        concat_parts: List[Path] = []
        beat_durations: List[float] = []
        beat_boundaries: List[List[Dict[str, Any]]] = []
        beat_trim_leads: List[float] = []
        beat_gaps: List[float] = []
        tts_voice_remap: Dict[str, str] = {}
        allow_dialogue_switch = os.environ.get("ALLOW_DIALOGUE_VOICE_SWITCH", "0").strip() == "1"
        narrator_pitch = worker.get_narrator_pitch(voice)
        synthesized_count = 0
        for idx, beat in enumerate(beats):
            if isinstance(beat.get("sectionCard"), dict):
                beat_boundaries.append([])
                beat_trim_leads.append(0.0)
                concat_parts.append(silence_card_wav)
                beat_durations.append(worker.SECTION_CARD_DURATION_SEC)
                beat_gaps.append(worker.SECTION_CARD_DURATION_SEC)
                continue
            prof = profiles[idx]
            if allow_dialogue_switch:
                speaker_voice, is_char, clean_spoken = worker.resolve_beat_speaker_voice(beat, voice)
                spoken_text = worker._prepare_expressive_tts_text(clean_spoken, "neutral") if is_char else prof["text"]
                if is_char:
                    print(f"[Colab] Beat {idx + 1}: personagedialoog -> stemwissel {speaker_voice} + tekstwolkje.", flush=True)
            else:
                speaker_voice = voice
                is_char = False
                spoken_text = prof["text"]
            mp3_p = work / f"beat_{idx:03d}.mp3"
            wav_p = work / f"beat_{idx:03d}.wav"
            if synthesized_count > 0:
                time.sleep(0.25)
            synthesized_count += 1
            bounds = worker.generate_beat_tts_mp3(
                spoken_text,
                speaker_voice,
                prof["rate"],
                mp3_p,
                pitch=narrator_pitch,
                volume="+0%",
                voice_remap=tts_voice_remap,
            )
            beat_boundaries.append(bounds if isinstance(bounds, list) else [])
            trim_lead = worker.convert_beat_mp3_to_wav(mp3_p, wav_p, "")
            beat_trim_leads.append(trim_lead if isinstance(trim_lead, (int, float)) else 0.0)
            speech_dur = worker.ffprobe_info(wav_p)["duration"]
            if speech_dur <= 0:
                raise RuntimeError(f"Beat {idx + 1} leverde een audioduur van 0s op.")
            concat_parts.append(wav_p)
            if idx < len(beats) - 1 and not isinstance(beats[idx + 1].get("sectionCard"), dict):
                use_dramatic = bool(profiles[idx + 1]["pause_before"])
                gap_sec = 0.220 if use_dramatic else worker.GAP_SILENCE_SEC
                concat_parts.append(silence_dramatic_wav if use_dramatic else silence_wav)
                beat_durations.append(round(speech_dur + gap_sec, 4))
                beat_gaps.append(gap_sec)
            else:
                beat_durations.append(round(speech_dur, 4))
                beat_gaps.append(0.0)

        concat_txt = work / "vo_concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in concat_parts), encoding="utf-8")
        vo_wav = work / "voiceover.wav"
        worker.run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:a", "pcm_s16le", str(vo_wav),
        ])
        vo_dur = worker.ffprobe_info(vo_wav)["duration"]

        print(f"[Colab 2/4] Exacte script-woordtijden uit edge-tts WordBoundary ({vo_dur:.1f}s, {detected_lang})...", flush=True)
        whisper_words = worker.run_whisper_timestamps(
            vo_wav,
            voice,
            script_text=script_text,
            beats=beats,
            beat_durations=beat_durations,
            beat_boundaries=beat_boundaries,
            beat_trim_leads=beat_trim_leads,
            beat_gaps=beat_gaps,
        )

        gate = worker.run_pre_export_quality_gate({**project, "beats": beats}, whisper_words=whisper_words)
        for chk in gate["checks"]:
            mark = "PASS" if chk["passed"] else "WARN"
            print(f"[Colab Quality Check] [{mark}] {chk['label']}", flush=True)
        if not gate["passed"]:
            print(f"[Colab Quality Check] Aandachtspunten (geen blokkade, render gaat door): {' · '.join(gate['blocker_reasons'][:5])}", flush=True)

        print(f"[Colab 3/4] Beelden renderen op {fmt} 30fps...", flush=True)
        chunks_plan = worker.compute_frame_chunks(beat_durations)
        chunk_files: List[Path] = []
        for c in chunks_plan:
            c_mp4 = work / f"chunk_{c['index']:03d}.mp4"
            render_frames.render_chunk_mp4(
                dist_dir=dist_dir,
                fmt=fmt,
                beats=beats,
                tempo=tempo,
                beat_durations=beat_durations,
                start_frame=c["start_frame"],
                end_frame=c["end_frame"],
                out_mp4=c_mp4,
                whisper_words=whisper_words,
            )
            chunk_files.append(c_mp4)

        if len(chunk_files) == 1:
            stitched = chunk_files[0]
        else:
            c_txt = work / "chunks.txt"
            c_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in chunk_files), encoding="utf-8")
            stitched = work / "stitched.mp4"
            worker.run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", str(c_txt),
                "-c", "copy", str(stitched),
            ])

        ok_frames, min_y = worker.check_initial_frames_not_blank(stitched)
        if not ok_frames:
            raise RuntimeError(f"Beginframes zijn te donker/leeg (min YMAX={min_y:.1f}).")

        print("[Colab 4/4] Achtergrondmuziek (-27 LUFS) en gele ondertiteling met zwarte rand mixen...", flush=True)
        ass_path = work / "subs.ass"
        ass_path.write_text(worker.build_ass_subtitles(whisper_words, fmt), encoding="utf-8")

        bgm_path: Optional[Path] = None
        if custom_music is not None and custom_music.exists():
            bgm_path = custom_music
            print(f"[Colab] Eigen muziekbestand gebruikt: {custom_music.name}", flush=True)
        else:
            bgm_path, bgm_desc = music_selector.resolve_background_music(
                music_spec if isinstance(music_spec, str) else "auto:auto",
                script_text,
                vo_dur,
                work,
            )
            print(f"[Colab] Achtergrondmuziek gekozen: {bgm_desc}", flush=True)

        sfx_path: Optional[Path] = None
        if music_spec != "auto:none":
            sfx_path = music_selector.generate_subtle_sfx_wav(
                beats,
                beat_durations,
                vo_dur,
                work / "sfx_subtle.wav",
            )
            if sfx_path is not None:
                print("[Colab] Subtiele geluidseffecten toegevoegd (zacht en gedoseerd).", flush=True)

        out_mp4.parent.mkdir(parents=True, exist_ok=True)
        hook_dur = float(beat_durations[0]) if beat_durations and float(beat_durations[0]) > 0.5 else None
        worker.mix_final_video(stitched, vo_wav, ass_path, out_mp4, work, bgm_path, sfx_path, hook_duration_sec=hook_dur)
        print(f"[Colab] Klaar! Video opgeslagen als: {out_mp4}", flush=True)
        return out_mp4


def main() -> int:
    parser = argparse.ArgumentParser(description="Render een AI-seriestudio JSON-project zonder Supabase.")
    parser.add_argument("--project", required=True, help="Pad naar *_colab.json bestand uit de browser")
    parser.add_argument("--out", default="uitlegvideo.mp4", help="Uitvoerbestand (.mp4)")
    parser.add_argument("--dist", default=str(Path(__file__).resolve().parent.parent / "dist"), help="Pad naar dist/")
    parser.add_argument("--music", default="", help="Optioneel lokaal MP3/WAV-bestand als eigen muziek")
    args = parser.parse_args()

    proj_path = Path(args.project)
    if not proj_path.exists():
        print(f"FOUT: Projectbestand niet gevonden: {proj_path}", file=sys.stderr)
        return 1

    project = json.loads(proj_path.read_text(encoding="utf-8"))
    custom_music = Path(args.music) if args.music.strip() else None
    render_project_to_mp4(project, Path(args.out), Path(args.dist), custom_music)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
