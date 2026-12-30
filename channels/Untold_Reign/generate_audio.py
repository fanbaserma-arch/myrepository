#!/usr/bin/env python3
"""
Untold_Reign - Voice-over & Caption Timestamp Generator
Default voice: edge-tts en-US-AndrewNeural (rate=-6%, pitch=-4Hz, volume=+0%)
Supports per-scene expressive overrides: voice, rate, pitch, volume, pause_after, whisper.
8 retries (wait min(60, 5 * (attempt + 1)) s) on network errors, 2 s delay between scenes.
Fails loudly on any error (no silent or fallback audio).

Ondertitels — telefoon-leesbare Untold_Reign stijl:
- 2–4 woorden tegelijk in beeld (gegroepeerd op leestekens en pauzes > 0.30 s).
- Actief gesproken woord geel (#F4E34A = &H004AE3F4&).
- Overige woorden wit (#FFFFFF = &H00FFFFFF&).
- Bold DejaVu Sans, 72 px, dikke zwarte rand (6.5 px, &H00000000&), geen achtergrondkader.
- YouTube Shorts / Reels safe zone (Alignment=2, MarginL=72, MarginR=132, MarginV=520).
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
PITCH = "-4Hz"
VOLUME = "+0%"
MAX_RETRIES = 8
SCENE_REQUEST_DELAY_SEC = 2.0
DEFAULT_PAUSE_AFTER_SEC = 0.24

_ASS_PUNCT_BREAK_RE = re.compile(r"""[.!?,;:—…]["”’')]*$""")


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


def synthesize_scene_with_retry(
    text: str,
    out_mp3: Path,
    voice: str = VOICE,
    rate: str = RATE,
    pitch: str = PITCH,
    volume: str = VOLUME,
) -> List[Dict[str, Any]]:
    last_err: Optional[Exception] = None
    for attempt in range(MAX_RETRIES):
        try:
            if out_mp3.exists():
                out_mp3.unlink()
            bounds = asyncio.run(
                _synthesize_scene_tts(text, out_mp3, voice=voice, rate=rate, pitch=pitch, volume=volume)
            )
            if out_mp3.exists() and out_mp3.stat().st_size > 0:
                return bounds
            raise RuntimeError("edge-tts leverde een leeg audiobestand op.")
        except Exception as exc:
            last_err = exc
            if attempt < MAX_RETRIES - 1:
                wait_sec = min(60, 5 * (attempt + 1))
                print(
                    f"[Untold_Reign Voice] Poging {attempt + 1}/{MAX_RETRIES} mislukt ({voice}): {exc} "
                    f"— wacht {wait_sec}s vóór volgende poging...",
                    file=sys.stderr,
                    flush=True,
                )
                time.sleep(wait_sec)
            else:
                print(
                    f"[Untold_Reign Voice] Poging {attempt + 1}/{MAX_RETRIES} mislukt ({voice}): {exc}",
                    file=sys.stderr,
                    flush=True,
                )

    raise RuntimeError(f"edge-tts mislukt na {MAX_RETRIES} pogingen voor tekst '{text[:50]}...': {last_err}")


def _decode_pcm_mono_s16le(audio_path: Path, sample_rate: int = 44100, whisper: bool = False):
    import array

    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(audio_path)]
    if whisper:
        # Subtle hushed/intimate filter for whispered dialogue lines (no loudness loss beyond dramatic drop)
        cmd.extend([
            "-af",
            "highpass=f=240,lowpass=f=5200,equalizer=f=3200:width_type=o:width=1.4:g=3.5,volume=0.72",
        ])
    cmd.extend(["-ar", str(sample_rate), "-ac", "1", "-f", "s16le", "-"])

    proc = subprocess.run(cmd, capture_output=True, timeout=25)
    if proc.returncode != 0 or len(proc.stdout) < 2:
        return None
    raw = proc.stdout
    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    return samples


def measure_leading_silence_sec(mp3_path: Path, threshold_db: float = -48.0) -> float:
    try:
        samples = _decode_pcm_mono_s16le(mp3_path, 44100, whisper=False)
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


def group_caption_chunks(
    words: List[Dict[str, Any]],
    max_words: int = 4,
    pause_threshold_sec: float = 0.30,
) -> List[List[Dict[str, Any]]]:
    """Groepeert getimede woorden in gebalanceerde blokjes van 2–4 woorden voor hoge telefoonleesbaarheid."""
    clean = [w for w in (words or []) if isinstance(w, dict) and str(w.get("word") or "").strip()]
    if not clean:
        return []

    segments: List[List[Dict[str, Any]]] = []
    cur: List[Dict[str, Any]] = []
    for w in clean:
        if cur:
            prev = cur[-1]
            gap = float(w["start"]) - float(prev["end"])
            if gap > pause_threshold_sec or _ASS_PUNCT_BREAK_RE.search(str(prev["word"]).strip()):
                segments.append(cur)
                cur = []
        cur.append(w)
    if cur:
        segments.append(cur)

    cap = max(2, min(4, int(max_words)))
    chunks: List[List[Dict[str, Any]]] = []
    for seg in segments:
        n = len(seg)
        if n <= cap:
            chunks.append(seg)
            continue
        chunk_count = (n + cap - 1) // cap
        base_size = n // chunk_count
        remainder = n % chunk_count
        offset = 0
        for c in range(chunk_count):
            size = base_size + (1 if c < remainder else 0)
            chunks.append(seg[offset : offset + size])
            offset += size
    return chunks


def build_ass_subtitles(
    words: List[Dict[str, Any]],
    res_x: int = 1080,
    res_y: int = 1920,
    *,
    font_size: int = 72,
    outline_w: float = 6.5,
    max_words: int = 4,
) -> str:
    """
    Genereert grote, vette telefoon-leesbare ASS ondertitels:
    - 2–4 woorden tegelijk in beeld.
    - Actief gesproken woord geel (#F4E34A = &H004AE3F4&), overige wit (&H00FFFFFF&).
    - Bold DejaVu Sans, 72 px, 6.5 px zwarte rand, YouTube Shorts / Reels safe zone.
    """
    margin_l = 72
    margin_r = 132
    margin_v = 520

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {res_x}
PlayResY: {res_y}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,{font_size},&H00FFFFFF&,&H004AE3F4&,&H00000000&,&H00000000,-1,0,0,0,100,100,0,0,1,{outline_w},0,2,{margin_l},{margin_r},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    if not words:
        return header

    # Normaliseer woordtijden strikt monotoon zonder cumulatieve drift
    norm: List[Dict[str, Any]] = []
    prev_start = -0.002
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
        raw_st = max(0.0, float(w.get("start") or 0.0))
        st = max(prev_start + 0.002, raw_st)
        en = max(st + 0.01, float(w.get("end") or (st + 0.12)))
        norm.append({"word": tok, "start": st, "end": en})
        prev_start = st

    if not norm:
        return header

    chunks = group_caption_chunks(norm, max_words=max_words)
    lines: List[str] = []
    prev_end_cs = 0
    for c_idx, chunk in enumerate(chunks):
        next_chunk_first = chunks[c_idx + 1][0] if c_idx + 1 < len(chunks) else None
        chunk_last = chunk[-1]
        if next_chunk_first is not None:
            chunk_end = (
                next_chunk_first["start"]
                if next_chunk_first["start"] <= chunk_last["end"] + 0.34
                else min(next_chunk_first["start"], chunk_last["end"] + 0.14)
            )
        else:
            chunk_end = chunk_last["end"] + 0.14

        for w_idx, active_w in enumerate(chunk):
            st_raw = active_w["start"]
            en_raw = chunk[w_idx + 1]["start"] if w_idx + 1 < len(chunk) else chunk_end
            st_cs = max(prev_end_cs, int(round(st_raw * 100)))
            en_cs = max(st_cs + 1, int(round(en_raw * 100)))
            prev_end_cs = en_cs

            parts: List[str] = []
            for j, item in enumerate(chunk):
                color_tag = (
                    r"\c&H004AE3F4&\3c&H00000000&" if j == w_idx else r"\c&H00FFFFFF&\3c&H00000000&"
                )
                parts.append(f"{{{color_tag}}}{item['word']}")
            line_text = " ".join(parts)
            lines.append(
                f"Dialogue: 0,{format_ass_time(st_cs / 100.0)},{format_ass_time(en_cs / 100.0)},Default,,0,0,0,,{line_text}"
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

    quality_profile = str(story.get("quality_profile") or "").strip().lower()
    is_fast_profile = quality_profile == "bread_v2"
    default_rate = "+4%" if is_fast_profile else RATE
    default_pause = 0.14 if is_fast_profile else DEFAULT_PAUSE_AFTER_SEC

    print(
        f"[Untold_Reign Voice] Starten van inspreken (default {VOICE}, rate={default_rate}, pitch={PITCH}, volume={VOLUME}, profile={quality_profile or 'standard'})...",
        flush=True,
    )

    synthesized_count = 0
    for sc in scenes:
        scene_id = int(sc["id"])
        narration = str(sc.get("narration") or "").strip()
        if not narration:
            continue

        if synthesized_count > 0:
            time.sleep(SCENE_REQUEST_DELAY_SEC)

        sc_voice = str(sc.get("voice") or VOICE).strip()
        sc_rate = str(sc.get("rate") or default_rate).strip()
        sc_pitch = str(sc.get("pitch") or PITCH).strip()
        sc_volume = str(sc.get("volume") or VOLUME).strip()
        sc_whisper = bool(sc.get("whisper", False))
        pause_after = max(0.08, min(1.2, float(sc.get("pause_after", default_pause))))

        mp3_path = temp_audio_dir / f"scene_{scene_id:02d}.mp3"
        print(
            f"[Untold_Reign Voice] Scène {scene_id}/{len(scenes)} ({sc_voice}, rate={sc_rate}, "
            f"pitch={sc_pitch}, whisper={sc_whisper}): \"{narration}\"",
            flush=True,
        )

        boundaries = synthesize_scene_with_retry(
            narration,
            mp3_path,
            voice=sc_voice,
            rate=sc_rate,
            pitch=sc_pitch,
            volume=sc_volume,
        )
        synthesized_count += 1
        trim_lead_sec = measure_leading_silence_sec(mp3_path)
        samples = _decode_pcm_mono_s16le(mp3_path, sample_rate, whisper=sc_whisper)
        if not samples:
            raise RuntimeError(f"Kon PCM audio niet decoderen voor scène {scene_id}")

        lead_idx = max(0, int(round(trim_lead_sec * sample_rate)))
        trimmed_samples = samples[lead_idx:]
        trimmed_dur_sec = len(trimmed_samples) / float(sample_rate)

        scene_start_sec = len(combined_pcm) / float(sample_rate)

        raw_tokens = [
            t.strip()
            for t in re.sub(r"\s+", " ", narration).split(" ")
            if t.strip() and t.strip() not in ("—", "–", "-")
        ]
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
        # Dramatische pauze na elke scène (afgestemd op het verhaalritme)
        pause_samples = array.array("h", [0] * int(round(pause_after * sample_rate)))
        combined_pcm.extend(pause_samples)

        scene_end_sec = len(combined_pcm) / float(sample_rate)
        scene_audio_timings.append({
            "scene_id": scene_id,
            "start": round(scene_start_sec, 3),
            "end": round(scene_end_sec, 3),
            "duration": round(scene_end_sec - scene_start_sec, 3),
        })

    vo_wav = output_dir / "voiceover.wav"
    with wave.open(str(vo_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(combined_pcm.tobytes())

    total_voice_duration = len(combined_pcm) / float(sample_rate)
    print(f"[Untold_Reign Voice] Voice-over gereed: {vo_wav} (duur: {total_voice_duration:.2f} s)", flush=True)

    captions_json = output_dir / "captions.json"
    captions_json.write_text(json.dumps(all_words, indent=2, ensure_ascii=False), encoding="utf-8")

    captions_ass = output_dir / "captions.ass"
    ass_content = build_ass_subtitles(all_words)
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
