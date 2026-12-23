"""
Slimme Thumbnail-kiezer voor Shorts/video's (100% gratis, lokaal via FFmpeg + optioneel Pillow/NumPy).
Extraheert 3 kandidaatframes (hook-opening, sterkste symbool-beat, climax) en kiest automatisch
het beeld met het hoogste contrast, gele accent (#F4E34A) en zichtbare inhoud.
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

import worker


def pick_candidate_timestamps(
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    total_duration: float,
) -> List[Dict[str, Any]]:
    safe_total = max(1.0, float(total_duration or 1.0))
    candidates: List[Dict[str, Any]] = [
        {"slot": "hook", "label": "Opening Hook", "time_sec": round(min(0.45, safe_total * 0.08), 2)},
    ]

    if beats and beat_durations and len(beats) == len(beat_durations):
        cum = 0.0
        best_prop_t = round(safe_total * 0.45, 2)
        best_prop_prio = -1
        prop_prio_map = {
            "exclamation": 5,
            "question": 4,
            "lightbulb": 4,
            "eye": 3,
            "heart": 3,
            "shield": 3,
            "clock": 2,
            "steps": 2,
            "speech": 1,
        }
        for b, dur in zip(beats, beat_durations):
            prop = str(b.get("prop") or "none")
            prio = prop_prio_map.get(prop, 0) + (1 if str(b.get("title") or "").strip() else 0)
            if prio > best_prop_prio and cum > 0.8 and cum < safe_total - 0.8:
                best_prop_prio = prio
                best_prop_t = round(cum + min(0.8, dur * 0.45), 2)
            cum += float(dur or 0.0)
        candidates.append({"slot": "peak", "label": "Hoogtepunt & Symbool", "time_sec": best_prop_t})
    else:
        candidates.append({"slot": "peak", "label": "Hoogtepunt & Symbool", "time_sec": round(safe_total * 0.45, 2)})

    candidates.append({"slot": "climax", "label": "Conclusie / Climax", "time_sec": round(max(0.6, safe_total * 0.78), 2)})
    return candidates


def score_thumbnail_image(img_path: Path) -> Dict[str, Any]:
    if not img_path.exists():
        return {"score": 0.0, "brightness": 0.0, "yellow_ratio": 0.0, "contrast": 0.0}

    try:
        import numpy as np
        from PIL import Image

        arr = np.asarray(Image.open(img_path).convert("RGB").resize((180, 320)), dtype=np.float32)
        r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
        lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
        bright_ratio = float(np.mean(lum > 180))
        yellow_mask = (r > 190) & (g > 180) & (b < 130)
        yellow_ratio = float(np.mean(yellow_mask))
        contrast = float(np.std(lum))
        # Goede thumbnail: sterke wit/geel vlakken op donkere #07080c achtergrond
        score = min(100.0, contrast * 0.9 + yellow_ratio * 950.0 + bright_ratio * 220.0)
        return {
            "score": round(score, 1),
            "brightness": round(bright_ratio * 100.0, 2),
            "yellow_ratio": round(yellow_ratio * 100.0, 2),
            "contrast": round(contrast, 1),
        }
    except ImportError:
        # Fallback op bestandsgrootte (meer JPEG detail = meer zichtbare vector/titel)
        kb = img_path.stat().st_size / 1024.0
        return {"score": round(min(100.0, kb * 1.4), 1), "brightness": 0.0, "yellow_ratio": 0.0, "contrast": 0.0}


def extract_and_pick_best_thumbnail(
    mp4_path: Path,
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    work_dir: Path,
) -> Optional[Dict[str, Any]]:
    info = worker.ffprobe_info(mp4_path)
    total_dur = float(info.get("duration") or 0.0)
    if total_dur <= 0.1:
        return None

    candidates = pick_candidate_timestamps(beats, beat_durations, total_dur)
    scored: List[Dict[str, Any]] = []
    for idx, cand in enumerate(candidates):
        out_jpg = work_dir / f"thumb_{idx}_{cand['slot']}.jpg"
        proc = subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{cand['time_sec']:.2f}",
                "-i", str(mp4_path),
                "-frames:v", "1", "-q:v", "2",
                str(out_jpg),
            ],
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0 or not out_jpg.exists():
            continue
        metrics = score_thumbnail_image(out_jpg)
        scored.append({**cand, "path": out_jpg, **metrics})

    if not scored:
        return None
    best = max(scored, key=lambda c: float(c.get("score") or 0.0))
    return {"best": best, "candidates": scored}
