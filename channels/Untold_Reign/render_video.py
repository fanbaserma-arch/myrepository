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
) -> None:
    """Render one scene with smooth cosine-eased zoom in/out from a 2x upscaled frame."""
    if not image_path.exists() or image_path.stat().st_size < 1000:
        raise RuntimeError(f"Scene image missing or invalid: {image_path}")

    total_frames = max(15, int(round(duration_sec * FPS)))
    denom = max(1, total_frames - 1)

    # Smooth ease-in-out curve: (1 - cos(PI * t)) / 2 where t in [0, 1]
    t_expr = f"min(1\\,max(0\\,on-1)/{denom})"
    ease = f"(1-cos(PI*{t_expr}))/2"
    if motion == "zoom_out":
        zoom_expr = f"1.08-0.08*{ease}"
    else:
        zoom_expr = f"1.00+0.08*{ease}"

    vf_filters = [
        "scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840",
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

    for sc, step in zip(scenes, plan):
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
        render_scene_clip(img_path, step["clip_duration"], motion, clip_path)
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
