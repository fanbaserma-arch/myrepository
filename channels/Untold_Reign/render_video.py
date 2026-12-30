#!/usr/bin/env python3
"""
Untold_Reign - Video Renderer & Audio Mastering Engine
Resolution: 1080x1920 (9:16), 30 fps
- Scale to fill and crop from 2x upscale (2160x3840) for smooth eased zoom in/out.
- Hard cuts when location stays the same; 0.4 s cross-dissolve on place changes.
  Outgoing clip is extended by 0.4 s before a dissolve so total timeline and
  WordBoundary captions stay tightly synced to voiceover.wav.
- Multi-word bold 62 px captions (3-5 words, active word yellow #F4E34A, black outline) from captions.ass.
- Music: first MP3 in channels/Untold_Reign/assets/music/ if present, else render without and log it.
- Mastering: warm storyteller EQ, voice -16 LUFS, music -23 LUFS with light sidechain ducking and 1 s fade-in/out,
  final mix -14 LUFS, true peak -1 dB.
"""

from __future__ import annotations

import glob
import json
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

FPS = 30
OUT_W = 1080
OUT_H = 1920
DISSOLVE_SEC = 0.4


def run_cmd(cmd: List[str], error_prefix: str = "FFmpeg error") -> None:
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"{error_prefix} (code {res.returncode}):\n{res.stderr[-1200:]}")


def probe_duration_sec(media_path: Path) -> float:
    res = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(media_path),
        ],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        raise RuntimeError(f"ffprobe failed for {media_path}: {res.stderr.strip()}")
    return float(res.stdout.strip())


def build_transition_plan(scenes: List[Dict[str, Any]], base_durations: List[float]) -> List[Dict[str, Any]]:
    """
    Compute per-scene clip duration and transition-into-next metadata.
    When location changes between scene i and i+1, scene i is extended by DISSOLVE_SEC
    so the 0.4 s xfade overlaps without shortening the total voiceover timeline.
    """
    if len(scenes) != len(base_durations):
        raise ValueError("scenes and base_durations must have the same length.")

    plan: List[Dict[str, Any]] = []
    cumulative_start = 0.0

    for i, sc in enumerate(scenes):
        base_dur = max(0.5, float(base_durations[i]))
        curr_loc = str(sc.get("location") or "").strip().lower()
        next_loc = str(scenes[i + 1].get("location") or "").strip().lower() if i + 1 < len(scenes) else curr_loc
        dissolve_after = (i + 1 < len(scenes)) and (curr_loc != next_loc)
        overlap = DISSOLVE_SEC if dissolve_after else 0.0
        clip_dur = round(base_dur + overlap, 4)

        plan.append({
            "scene_id": int(sc["id"]),
            "location": curr_loc,
            "base_duration": round(base_dur, 4),
            "clip_duration": clip_dur,
            "dissolve_after": dissolve_after,
            "dissolve_duration": overlap,
            "timeline_start": round(cumulative_start, 4),
            "xfade_offset": round(cumulative_start + base_dur, 4) if dissolve_after else None,
        })
        cumulative_start += base_dur

    return plan


def render_scene_clip(
    image_path: Path,
    duration_sec: float,
    motion: str,
    out_mp4: Path,
    *,
    is_opening_hook: bool = False,
) -> None:
    """Render one scene full-bleed 1080x1920 with brighter contrast and smooth eased zoom."""
    if not image_path.exists() or image_path.stat().st_size < 1000:
        raise RuntimeError(f"Scene image missing or invalid: {image_path}")

    total_frames = max(15, int(round(duration_sec * FPS)))
    denom = max(1, total_frames - 1)

    # First 3 seconds: noticeably stronger motion for hook retention
    zoom_span = 0.13 if is_opening_hook else 0.09
    t_expr = f"min(1\\,max(0\\,on-1)/{denom})"
    ease = f"(1-cos(PI*{t_expr}))/2"
    if motion == "zoom_out":
        zoom_expr = f"{1.00 + zoom_span:.2f}-{zoom_span:.2f}*{ease}"
    else:
        zoom_expr = f"1.00+{zoom_span:.2f}*{ease}"

    vf_filters = [
        # Full-bleed scale & crop — guarantees zero black letterbox or pillarbox bars
        "scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840",
        # Lift dark shadows and sharpen contrast for phone readability
        "eq=brightness=0.06:contrast=1.14:saturation=1.08",
        f"zoompan=z='{zoom_expr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={total_frames}:s={OUT_W}x{OUT_H}:fps={FPS}",
        "setsar=1",
        "format=yuv420p",
    ]

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-i", str(image_path),
        "-vf", ",".join(vf_filters),
        "-frames:v", str(total_frames),
        "-r", str(FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p",
        str(out_mp4),
    ]
    run_cmd(cmd, f"Scene render failed for {image_path.name}")


def verify_ass_captions(ass_text: str, *, min_font_size: int = 68, max_words_per_chunk: int = 4) -> List[str]:
    """Validate ASS subtitle resolution, bold phone-readable font size, yellow highlight, and 2-4 word chunks."""
    import re

    errors: List[str] = []
    if "PlayResX: 1080" not in ass_text or "PlayResY: 1920" not in ass_text:
        errors.append("ASS ondertitels hebben geen PlayRes 1080x1920.")

    style_match = re.search(r"^Style:\s*Default,[^,]+,(\d+),[^,]*,([^,]*),[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,([0-9.]+)", ass_text, re.MULTILINE)
    if not style_match:
        errors.append("ASS Default-stijl ontbreekt.")
    else:
        font_sz = int(style_match.group(1))
        secondary_color = style_match.group(2).strip().upper()
        outline_sz = float(style_match.group(3))
        if font_sz < min_font_size:
            errors.append(f"Ondertitelgrootte te klein ({font_sz}px < {min_font_size}px).")
        if outline_sz < 5.5:
            errors.append(f"Zwarte ondertitelrand te dun ({outline_sz}px < 5.5px).")
        if "&H004AE3F4&" not in secondary_color and "&H004AE3F4&" not in ass_text.upper():
            errors.append("Gele highlight-kleur (#F4E34A) ontbreekt in ondertitels.")

    for line in ass_text.splitlines():
        if not line.startswith("Dialogue:"):
            continue
        parts = line.split(",", 9)
        if len(parts) < 10:
            continue
        plain = re.sub(r"\{[^}]*\}", "", parts[9]).strip()
        words = [w for w in plain.split() if w]
        if len(words) > max_words_per_chunk:
            errors.append(f"Ondertitelregel heeft {len(words)} woorden (max {max_words_per_chunk}): '{plain}'")
            break
    return errors


def detect_black_bars_or_frames(video_path: Path, expected_w: int = OUT_W, expected_h: int = OUT_H) -> List[str]:
    """Reject videos containing black letterbox/pillarbox bars or dead black frames."""
    import re

    errors: List[str] = []
    # Check cropdetect across the whole video to catch bars at any timestamp (including endings like 1:28)
    crop_res = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-nostats", "-i", str(video_path),
            "-vf", "fps=1,cropdetect=limit=24:round=2:reset=1",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    for m in re.finditer(r"crop=(\d+):(\d+):(\d+):(\d+)", crop_res.stderr or ""):
        cw, ch = int(m.group(1)), int(m.group(2))
        if cw < expected_w - 20 or ch < expected_h - 24:
            errors.append(f"Zwarte balken gedetecteerd (beeldgebied {cw}x{ch} i.p.v. {expected_w}x{expected_h}).")
            break

    # Check prolonged pure-black frames (> 0.15s)
    black_res = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-nostats", "-i", str(video_path),
            "-vf", "blackdetect=d=0.15:pix_th=0.05",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    bm = re.search(r"black_start:([0-9.]+)\s+black_end:([0-9.]+)", black_res.stderr or "")
    if bm:
        errors.append(f"Zwart frame/balk gedetecteerd tussen {bm.group(1)}s en {bm.group(2)}s.")

    return errors


def verify_export_quality(
    final_mp4: Path,
    ass_path: Path,
    story: Dict[str, Any],
) -> None:
    """Strict pre-export quality gate. Raises RuntimeError rejecting the video if any rule fails."""
    errors: List[str] = []

    if not final_mp4.exists() or final_mp4.stat().st_size < 10_000:
        raise RuntimeError("Kwaliteitscheck afgekeurd: final.mp4 ontbreekt of is leeg.")

    probe = subprocess.run(
        [
            "ffprobe", "-v", "error", "-print_format", "json",
            "-show_format", "-show_streams", str(final_mp4),
        ],
        capture_output=True,
        text=True,
    )
    if probe.returncode != 0:
        raise RuntimeError(f"Kwaliteitscheck afgekeurd: ffprobe mislukt ({probe.stderr.strip()})")

    info = json.loads(probe.stdout)
    streams = info.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not v_stream:
        errors.append("Videostream ontbreekt.")
    else:
        vw = int(v_stream.get("width") or 0)
        vh = int(v_stream.get("height") or 0)
        if vw != OUT_W or vh != OUT_H:
            errors.append(f"Verkeerde resolutie ({vw}x{vh}, verwacht {OUT_W}x{OUT_H}).")
    if not a_stream:
        errors.append("Audiostream ontbreekt.")

    duration = float((info.get("format") or {}).get("duration") or 0.0)
    quality_profile = str(story.get("quality_profile") or "").strip().lower()
    if quality_profile == "bread_v2":
        min_dur = float(story.get("min_duration_sec") or 50.0)
        max_dur = float(story.get("max_duration_sec") or 60.0)
    else:
        min_dur = float(story.get("min_duration_sec") or 20.0)
        max_dur = float(story.get("max_duration_sec") or 120.0)
    if duration < min_dur or duration > max_dur:
        errors.append(f"Verkeerde lengte ({duration:.1f}s, vereist {min_dur:.0f}-{max_dur:.0f}s).")

    if ass_path.exists():
        errors.extend(verify_ass_captions(ass_path.read_text(encoding="utf-8")))
    else:
        errors.append("captions.ass ontbreekt.")

    errors.extend(detect_black_bars_or_frames(final_mp4))

    if errors:
        raise RuntimeError(
            "Kwaliteitscheck afgekeurd vóór export:\n- " + "\n- ".join(errors)
        )
    print(
        f"[Untold_Reign QC] OK — {OUT_W}x{OUT_H}, {duration:.1f}s, geen zwarte balken, "
        f"telefoon-leesbare ondertitels geverifieerd.",
        flush=True,
    )


def assemble_clips_with_transitions(
    clip_paths: List[Path],
    plan: List[Dict[str, Any]],
    out_mp4: Path,
) -> None:
    """Join clips with hard cuts (concat) on same location and 0.4 s xfade dissolve on place change."""
    if not clip_paths:
        raise ValueError("No scene clips to assemble.")
    if len(clip_paths) == 1:
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(clip_paths[0]),
            "-c:v", "copy", str(out_mp4),
        ], "Single clip copy failed")
        return

    inputs: List[str] = []
    for cp in clip_paths:
        inputs.extend(["-i", str(cp)])

    filter_parts: List[str] = []
    for i in range(len(clip_paths)):
        filter_parts.append(f"[{i}:v]settb=AVTB,fps={FPS},format=yuv420p[v{i}]")

    curr_label = "[v0]"
    curr_timeline_len = float(plan[0]["clip_duration"])

    for i in range(1, len(clip_paths)):
        prev_step = plan[i - 1]
        next_label = f"[v{i}]"
        out_label = f"[m{i}]" if i < len(clip_paths) - 1 else "[vout]"

        if prev_step["dissolve_after"]:
            d = float(prev_step["dissolve_duration"])
            offset = max(0.0, curr_timeline_len - d)
            filter_parts.append(
                f"{curr_label}{next_label}xfade=transition=fade:duration={d:.3f}:offset={offset:.4f},settb=AVTB,fps={FPS}{out_label}"
            )
            curr_timeline_len = offset + float(plan[i]["clip_duration"])
        else:
            filter_parts.append(
                f"{curr_label}{next_label}concat=n=2:v=1:a=0,settb=AVTB,fps={FPS}{out_label}"
            )
            curr_timeline_len = curr_timeline_len + float(plan[i]["clip_duration"])

        curr_label = out_label

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        *inputs,
        "-filter_complex", ";".join(filter_parts),
        "-map", "[vout]",
        "-r", str(FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
        "-pix_fmt", "yuv420p",
        str(out_mp4),
    ]
    run_cmd(cmd, "Assembling clips with transitions failed")


def assemble_and_mix_video(
    story_path: Path,
    images_dir: Path,
    output_dir: Path,
    music_dir: Path,
) -> Path:
    with open(story_path, "r", encoding="utf-8") as f:
        story = json.load(f)

    scenes: List[Dict[str, Any]] = story.get("scenes", [])
    if not scenes:
        raise ValueError("No scenes found in story.json.")

    timings_file = output_dir / "scene_timings.json"
    if not timings_file.exists():
        raise RuntimeError("scene_timings.json missing. Run generate_audio.py first.")

    with open(timings_file, "r", encoding="utf-8") as f:
        timings = json.load(f)

    timing_map = {int(t["scene_id"]): float(t["duration"]) for t in timings}
    base_durations = [timing_map.get(int(sc["id"]), float(sc.get("duration", 4.0))) for sc in scenes]
    plan = build_transition_plan(scenes, base_durations)

    scene_clips_dir = output_dir / "temp_clips"
    scene_clips_dir.mkdir(parents=True, exist_ok=True)

    rendered_clips: List[Path] = []
    dissolve_count = sum(1 for p in plan if p["dissolve_after"])
    print(
        f"[Untold_Reign Render] Rendering {len(scenes)} clips at {OUT_W}x{OUT_H} @ {FPS}fps "
        f"({dissolve_count} place-change dissolve(s), {len(scenes) - 1 - dissolve_count} hard cut(s))...",
        flush=True,
    )

    for idx, (sc, step) in enumerate(zip(scenes, plan)):
        scene_id = int(sc["id"])
        img_path = images_dir / f"scene_{scene_id:02d}.png"
        motion = "zoom_out" if str(sc.get("motion", "zoom_in")) == "zoom_out" else "zoom_in"
        clip_path = scene_clips_dir / f"clip_{scene_id:02d}.mp4"
        trans_label = "0.4s dissolve after" if step["dissolve_after"] else "hard cut after"

        print(
            f"[Untold_Reign Render] Scene {scene_id} "
            f"(base={step['base_duration']:.2f}s, clip={step['clip_duration']:.2f}s, {motion}, {trans_label})...",
            flush=True,
        )
        render_scene_clip(
            img_path,
            step["clip_duration"],
            motion,
            clip_path,
            is_opening_hook=(idx == 0),
        )
        rendered_clips.append(clip_path)

    raw_assembled_mp4 = output_dir / "assembled_raw.mp4"
    print("[Untold_Reign Render] Assembling scene clips with transitions...", flush=True)
    assemble_clips_with_transitions(rendered_clips, plan, raw_assembled_mp4)

    vo_wav = output_dir / "voiceover.wav"
    if not vo_wav.exists():
        raise RuntimeError(f"Voiceover missing: {vo_wav}")

    vo_duration = probe_duration_sec(vo_wav)

    # Normalize voiceover to -16 LUFS
    vo_norm = output_dir / "vo_norm.wav"
    run_cmd([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(vo_wav),
        "-af",
        "aresample=44100,aformat=channel_layouts=stereo,"
        "highpass=f=70,"
        "equalizer=f=135:width_type=o:width=1.2:g=2.5,"
        "equalizer=f=3200:width_type=o:width=1.5:g=1.2,"
        "acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120,"
        "loudnorm=I=-16:TP=-1.5:LRA=9",
        "-c:a", "pcm_s16le", str(vo_norm),
    ], "Voiceover normalization failed")

    # Find first MP3 in channels/Untold_Reign/assets/music/
    music_files = sorted(glob.glob(str(music_dir / "*.mp3")))
    bgm_norm: Optional[Path] = None

    if music_files:
        bgm_src = Path(music_files[0])
        fade_out_start = max(0.0, vo_duration - 1.0)
        print(f"[Untold_Reign Render] Using background music: {bgm_src.name}", flush=True)
        bgm_norm = output_dir / "music_norm.wav"
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-stream_loop", "-1", "-i", str(bgm_src),
            "-t", f"{vo_duration:.3f}",
            "-af",
            "aresample=44100,aformat=channel_layouts=stereo,"
            "lowpass=f=2800,"
            "loudnorm=I=-23:TP=-3.0:LRA=8,"
            f"afade=t=in:st=0:d=1.0,afade=t=out:st={fade_out_start:.3f}:d=1.0",
            "-c:a", "pcm_s16le", str(bgm_norm),
        ], "Background music processing failed")
    else:
        print(
            "[Untold_Reign Render] NO MP3 found in channels/Untold_Reign/assets/music/ — "
            "rendering WITHOUT background music.",
            flush=True,
        )

    ass_path = output_dir / "captions.ass"
    if not ass_path.exists():
        raise RuntimeError("captions.ass missing. Run generate_audio.py first.")
    ass_filter_path = ass_path.as_posix().replace(":", "\\:").replace("'", "\\'")

    final_mp4 = output_dir / "final.mp4"

    # Master final mix to -14 LUFS, true peak -1 dB
    if bgm_norm is not None and bgm_norm.exists():
        filter_complex = (
            "[1:a]asplit=2[vo1][vo2];"
            "[2:a][vo2]sidechaincompress=threshold=0.08:ratio=3:attack=25:release=350[ducked_bgm];"
            "[vo1][ducked_bgm]amix=inputs=2:duration=first:dropout_transition=0,"
            "loudnorm=I=-14:TP=-1.0:LRA=6[aout]"
        )
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_assembled_mp4),
            "-i", str(vo_norm),
            "-i", str(bgm_norm),
            "-filter_complex", filter_complex,
            "-map", "0:v:0", "-map", "[aout]",
            "-vf", f"ass='{ass_filter_path}'",
            "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest", "-movflags", "+faststart",
            str(final_mp4),
        ]
    else:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_assembled_mp4),
            "-i", str(vo_norm),
            "-af", "loudnorm=I=-14:TP=-1.0:LRA=6",
            "-map", "0:v:0", "-map", "1:a:0",
            "-vf", f"ass='{ass_filter_path}'",
            "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest", "-movflags", "+faststart",
            str(final_mp4),
        ]

    print("[Untold_Reign Render] Burning captions and mastering final.mp4...", flush=True)
    run_cmd(cmd, "Final render failed")

    # Strict pre-export quality gate (rule 9): reject if duration, resolution, captions, or black bars fail
    verify_export_quality(final_mp4, ass_path, story)

    # Save transition plan alongside output for inspection/scenes.json export
    (output_dir / "transition_plan.json").write_text(json.dumps(plan, indent=2), encoding="utf-8")

    print(
        f"\n[Untold_Reign Render] SUCCESS: {final_mp4} "
        f"({final_mp4.stat().st_size / (1024 * 1024):.2f} MB)"
    )
    return final_mp4


if __name__ == "__main__":
    current_dir = Path(__file__).resolve().parent
    story_json = current_dir / "story.json"
    images_dir = current_dir / "output" / "images"
    output_dir = current_dir / "output"
    music_dir = current_dir / "assets" / "music"
    try:
        assemble_and_mix_video(story_json, images_dir, output_dir, music_dir)
    except Exception as exc:
        print(f"\n[Untold_Reign Render] FATAL error: {exc}", file=sys.stderr)
        sys.exit(1)
