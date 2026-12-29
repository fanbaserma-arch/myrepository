#!/usr/bin/env python3
"""
Untold_Reign - Voice-over & Caption Timestamp Generator
Voice: edge-tts en-US-AndrewNeural
Rate: -6%, Pitch: +0Hz, Volume: +0%
8 retries (5, 10, 20, 30, 45, 60, 60 s waits) bij netwerkfouten, 2 s pauze tussen scènes.

Ondertitels:
- Uit WordBoundary events (sample-nauwkeurig).
- Eén woord tegelijk.
- Wit (&H00FFFFFF&), vet, 44 px.
- Donkere rand (3.0 px outline, &H00000000&).
- Horizontaal gecentreerd op 50% hoogte (geen geel highlight, geen kaders).
"""

from __future__ import annotations

import asyncio
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

VOICE = "en-US-AndrewNeural"
RATE = "-6%"
PITCH = "+0Hz"
VOLUME = "+0%"
MAX_RETRIES = 8
RETRY_WAIT_SECONDS = (5, 10, 20, 30, 45, 60, 60)
SCENE_REQUEST_DELAY_SEC = 2.0


async def _synthesize_scene_tts(
    text: str,
    out_mp3: Path,
    voice: str = VOICE,
    rate: str = RATE,
    pitch: str = PITCH,
    volume: str = VOLUME,
) -> List[Dict[str, Any]]:
    import edge_tts

    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch, volume=volume)
    boundaries: List[Dict[str, Any]] = []
    audio_chunks: List[bytes] = []

    async for chunk in comm.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            data = chunk.get("data")
            if data:
                audio_chunks.append(data)
        elif ctype == "WordBoundary":
            w_text = str(chunk.get("text") or "").strip()
            if w_text:
                boundaries.append({
                    "text": w_text,
                    "offset": float(chunk.get("offset") or 0.0) / 10_000_000.0,
                    "duration": max(0.06, float(chunk.get("duration") or 1200000) / 10_000_000.0),
                })

    if not audio_chunks:
        raise RuntimeError("Geen audiogegevens ontvangen van edge-tts.")

    out_mp3.write_bytes(b"".join(audio_chunks))
    return boundaries


def synthesize_scene_with_retry(text: str, out_mp3: Path) -> List[Dict[str, Any]]:
    last_err: Optional[Exception] = None
    for attempt in range(MAX_RETRIES):
        try:
            if out_mp3.exists():
                out_mp3.unlink()
            bounds = asyncio.run(_synthesize_scene_tts(text, out_mp3))
            if out_mp3.exists() and out_mp3.stat().st_size > 0:
                return bounds
            raise RuntimeError("edge-tts leverde een leeg audiobestand op.")
        except Exception as exc:
            last_err = exc
            if attempt < MAX_RETRIES - 1:
                wait_sec = RETRY_WAIT_SECONDS[min(attempt, len(RETRY_WAIT_SECONDS) - 1)]
                print(
                    f"[Untold_Reign Voice] Poging {attempt + 1}/{MAX_RETRIES} mislukt: {exc} "
                    f"— wacht {wait_sec}s vóór volgende poging...",
                    file=sys.stderr,
                    flush=True,
                )
                time.sleep(wait_sec)
            else:
                print(
                    f"[Untold_Reign Voice] Poging {attempt + 1}/{MAX_RETRIES} mislukt: {exc}",
                    file=sys.stderr,
                    flush=True,
                )

    raise RuntimeError(f"edge-tts mislukt na {MAX_RETRIES} pogingen voor tekst '{text[:50]}...': {last_err}")


def _decode_pcm_mono_s16le(audio_path: Path, sample_rate: int = 44100):
    import array
    proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-i", str(audio_path),
            "-ar", str(sample_rate), "-ac", "1", "-f", "s16le", "-",
        ],
        capture_output=True,
        timeout=25,
    )
    if proc.returncode != 0 or len(proc.stdout) < 2:
        return None
    raw = proc.stdout
    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    return samples


def measure_leading_silence_sec(mp3_path: Path, threshold_db: float = -48.0) -> float:
    try:
        samples = _decode_pcm_mono_s16le(mp3_path, 44100)
        if not samples:
            return 0.0
        thresh = max(1, int(32767.0 * (10.0 ** (threshold_db / 20.0))))
        for i, val in enumerate(samples):
            if abs(val) > thresh:
                return i / 44100.0
        return 0.0
    except Exception:
        return 0.0


def format_ass_time(sec: float) -> str:
    cs = max(0, int(round(sec * 100)))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def build_ass_single_word_captions(words: List[Dict[str, Any]], res_x: int = 1080, res_y: int = 1920) -> str:
    """
    Genereert ASS ondertitels:
    - Één woord per event (geen karaoke, geen geel highlight).
    - Wit (&H00FFFFFF&), vet, 44 px, 3.0 px donkere rand + subtiele 1.0 px schaduw.
    - Horizontaal gecentreerd op exact 50% hoogte (Alignment 5 = middle center).
    """
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {res_x}
PlayResY: {res_y}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: UntoldReignWords,DejaVu Sans,44,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H80000000,-1,0,0,0,100,100,0,0,1,3.0,1.0,5,80,80,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines: List[str] = []
    for w in words:
        tok = (
            str(w.get("word") or "")
            .replace("\\", "")
            .replace("{", "")
            .replace("}", "")
            .strip()
        )
        if not tok:
            continue
        st = max(0.0, float(w.get("start") or 0.0))
        en = max(st + 0.08, float(w.get("end") or (st + 0.20)))
        lines.append(
            f"Dialogue: 0,{format_ass_time(st)},{format_ass_time(en)},UntoldReignWords,,0,0,0,,{tok}"
        )

    return header + "\n".join(lines) + "\n"


def align_words_to_boundaries(
    raw_tokens: List[str],
    boundaries: List[Dict[str, Any]],
    scene_start_sec: float,
    scene_audio_dur_sec: float,
    trim_lead_sec: float,
    scene_id: int,
) -> List[Dict[str, Any]]:
    """Map script tokens to edge-tts WordBoundary timings monotonically with no overlaps."""
    if not raw_tokens:
        return []

    aligned: List[Dict[str, Any]] = []
    safe_dur = max(0.2, float(scene_audio_dur_sec))
    last_rel_end = 0.0

    for idx, tok in enumerate(raw_tokens):
        if idx < len(boundaries):
            b = boundaries[idx]
            rel_st = max(last_rel_end, float(b.get("offset") or 0.0) - trim_lead_sec)
            rel_dur = max(0.06, float(b.get("duration") or 0.14))
            rel_en = min(safe_dur, max(rel_st + 0.06, rel_st + rel_dur))
        else:
            remaining_tokens = max(1, len(raw_tokens) - idx)
            remaining_time = max(0.08 * remaining_tokens, safe_dur - last_rel_end)
            slot = max(0.08, remaining_time / remaining_tokens)
            rel_st = last_rel_end
            rel_en = min(safe_dur, rel_st + slot)

        if rel_en <= rel_st:
            rel_en = rel_st + 0.06

        last_rel_end = rel_en
        aligned.append({
            "word": tok,
            "start": round(scene_start_sec + rel_st, 3),
            "end": round(scene_start_sec + rel_en, 3),
            "scene_id": scene_id,
        })

    # Clamp any rounding-induced overlap between consecutive words
    for i in range(len(aligned) - 1):
        if aligned[i]["end"] > aligned[i + 1]["start"]:
            aligned[i]["end"] = round(max(aligned[i]["start"] + 0.05, aligned[i + 1]["start"]), 3)

    return aligned


def generate_story_audio_and_captions(story_path: Path, output_dir: Path) -> Dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    with open(story_path, "r", encoding="utf-8") as f:
        story = json.load(f)

    scenes: List[Dict[str, Any]] = story.get("scenes", [])
    if not scenes:
        raise ValueError("Geen scènes in story.json")

    import array
    import wave

    sample_rate = 44100
    combined_pcm = array.array("h")
    all_words: List[Dict[str, Any]] = []
    scene_audio_timings: List[Dict[str, Any]] = []

    temp_audio_dir = output_dir / "temp_audio"
    temp_audio_dir.mkdir(parents=True, exist_ok=True)

    print(f"[Untold_Reign Voice] Starten van inspreken met {VOICE} (rate={RATE}, pitch={PITCH}, volume={VOLUME})...", flush=True)

    synthesized_count = 0
    for idx, sc in enumerate(scenes):
        scene_id = int(sc["id"])
        narration = str(sc.get("narration") or "").strip()
        if not narration:
            continue

        if synthesized_count > 0:
            time.sleep(SCENE_REQUEST_DELAY_SEC)

        mp3_path = temp_audio_dir / f"scene_{scene_id:02d}.mp3"
        print(f"[Untold_Reign Voice] Scène {scene_id}/{len(scenes)}: \"{narration}\"", flush=True)

        boundaries = synthesize_scene_with_retry(narration, mp3_path)
        synthesized_count += 1
        trim_lead_sec = measure_leading_silence_sec(mp3_path)
        samples = _decode_pcm_mono_s16le(mp3_path, sample_rate)
        if not samples:
            raise RuntimeError(f"Kon PCM audio niet decoderen voor scène {scene_id}")

        lead_idx = max(0, int(round(trim_lead_sec * sample_rate)))
        trimmed_samples = samples[lead_idx:]
        trimmed_dur_sec = len(trimmed_samples) / float(sample_rate)

        scene_start_sec = len(combined_pcm) / float(sample_rate)

        raw_tokens = [t.strip() for t in re.sub(r"\s+", " ", narration).split(" ") if t.strip()]
        scene_words = align_words_to_boundaries(
            raw_tokens=raw_tokens,
            boundaries=boundaries,
            scene_start_sec=scene_start_sec,
            scene_audio_dur_sec=trimmed_dur_sec,
            trim_lead_sec=trim_lead_sec,
            scene_id=scene_id,
        )
        all_words.extend(scene_words)

        combined_pcm.extend(trimmed_samples)
        # Korte natuurlijke pauze van 0.12s tussen scènes
        pause_samples = array.array("h", [0] * int(0.12 * sample_rate))
        combined_pcm.extend(pause_samples)

        scene_end_sec = len(combined_pcm) / float(sample_rate)
        scene_audio_timings.append({
            "scene_id": scene_id,
            "start": round(scene_start_sec, 3),
            "end": round(scene_end_sec, 3),
            "duration": round(scene_end_sec - scene_start_sec, 3),
        })

    # Sla de samengevoegde voiceover.wav op
    vo_wav = output_dir / "voiceover.wav"
    with wave.open(str(vo_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(combined_pcm.tobytes())

    total_voice_duration = len(combined_pcm) / float(sample_rate)
    print(f"[Untold_Reign Voice] Voice-over gereed: {vo_wav} (duur: {total_voice_duration:.2f} s)", flush=True)

    # Schrijf captions.json en captions.ass
    captions_json = output_dir / "captions.json"
    captions_json.write_text(json.dumps(all_words, indent=2, ensure_ascii=False), encoding="utf-8")

    captions_ass = output_dir / "captions.ass"
    ass_content = build_ass_single_word_captions(all_words)
    captions_ass.write_text(ass_content, encoding="utf-8")

    timings_json = output_dir / "scene_timings.json"
    timings_json.write_text(json.dumps(scene_audio_timings, indent=2), encoding="utf-8")

    return {
        "voiceover_wav": str(vo_wav),
        "total_duration": total_voice_duration,
        "captions_json": str(captions_json),
        "captions_ass": str(captions_ass),
        "scene_timings": scene_audio_timings,
    }


if __name__ == "__main__":
    current_dir = Path(__file__).resolve().parent
    story_json = current_dir / "story.json"
    output_dir = current_dir / "output"
    try:
        res = generate_story_audio_and_captions(story_json, output_dir)
        print(f"\n[Untold_Reign Voice] Succesvol afgerond! Totale duur: {res['total_duration']:.2f} s")
    except Exception as exc:
        print(f"\n[Untold_Reign Voice] FATALE FOUT bij audiogeneratie: {exc}", file=sys.stderr)
        sys.exit(1)
