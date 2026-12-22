"""
Automatische rechtenvrije achtergrondmuziek-kiezer voor AI-seriestudio.
1. Herkent stemming uit het script ('tension', 'relaxed', 'calm') of volgt gekozen stemming.
2. Zoekt eerst rechtenvrije CC0-instrumentals via Openverse Audio API (zonder API-sleutel).
3. Valt altijd terug op een warme procedurele ambient-pad in dezelfde stemming als Openverse
   geen geschikte instrumentale track geeft of onbereikbaar is.
"""

from __future__ import annotations

import math
import re
import struct
import subprocess
import wave
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests

SAMPLE_RATE = 44100

TENSION_RE = re.compile(
    r"\b(spanning|gevaar|angst|bang|fout|misluk|afwijz|schrik|donker|geheim|probleem|"
    r"waarschuwing|strijd|verlies|druk|keuzestress|plots|ineens|stilte|ongemakkelijk|"
    r"waarheid|realiteit|risico|tension|fear|danger|mistake|secret|dark|problem|warn|"
    r"fail|pressure|silence)\b",
    re.IGNORECASE,
)

RELAXED_RE = re.compile(
    r"\b(relaxed|relax|chill|leuk|makkelijk|simpel|plezier|feestje|vriend|vriendin|"
    r"vrienden|weekend|vrij|lach|glimlach|zomer|koffie|geniet|gezellig|aantrek|"
    r"flirt|easy|fun|friend|party|happy|enjoy|smile|warm)\b",
    re.IGNORECASE,
)

CALM_RE = re.compile(
    r"\b(rustig|kalm|adem|balans|stap|helder|uitleg|begrijp|tijd|luister|geduld|"
    r"overzicht|focus|denk|waarom|principe|methode|calm|breath|slow|steady|clear|"
    r"explain|focus|patient|mind)\b",
    re.IGNORECASE,
)

VOCAL_OR_HEAVY_RE = re.compile(
    r"\b(vocal|vocals|voice|speech|spoken|podcast|rap|hiphop|lyrics|singing|singer|"
    r"metal|scream|hardcore|punk|rock|drum\s*solo|sfx|sound\s*effect)\b",
    re.IGNORECASE,
)

OPENVERSE_QUERIES: Dict[str, List[str]] = {
    "tension": ["dark ambient tension instrumental", "minimal suspense drone"],
    "relaxed": ["lofi chill ambient instrumental", "warm relaxed acoustic minimal"],
    "calm": ["soft ambient piano minimal", "calm meditative pad instrumental"],
}


def detect_music_mood(script: str) -> str:
    text = (script or "").strip()
    if not text:
        return "calm"

    t_hits = len(TENSION_RE.findall(text))
    r_hits = len(RELAXED_RE.findall(text))
    c_hits = len(CALM_RE.findall(text))
    q_boost = 1 if text.count("?") >= 2 else 0

    t_score = t_hits * 2 + q_boost
    r_score = r_hits * 2
    c_score = c_hits * 2

    if t_score >= r_score and t_score >= c_score and t_score > 0:
        return "tension"
    if r_score > t_score and r_score >= c_score and r_score > 0:
        return "relaxed"
    return "calm"


def _ffprobe_audio_duration(path: Path) -> float:
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        return 0.0
    try:
        return float((proc.stdout or "").strip() or 0.0)
    except ValueError:
        return 0.0


def _try_openverse_cc0(mood: str, work_dir: Path) -> Optional[Tuple[Path, str]]:
    if not hasattr(requests, "get"):
        return None

    queries = OPENVERSE_QUERIES.get(mood, OPENVERSE_QUERIES["calm"])
    headers = {"User-Agent": "AI-Seriestudio-Worker/1.0 (+https://github.com)"}

    for q in queries:
        try:
            resp = requests.get(
                "https://api.openverse.org/v1/audio/",
                params={
                    "q": q,
                    "license": "cc0",
                    "category": "music",
                    "page_size": 12,
                },
                headers=headers,
                timeout=8,
            )
            if resp.status_code != 200:
                continue
            results = (resp.json() or {}).get("results") or []
        except Exception:
            continue

        for item in results:
            title = str(item.get("title") or "")
            tags = " ".join(str(t.get("name") or "") for t in (item.get("tags") or []) if isinstance(t, dict))
            meta_blob = f"{title} {tags}"
            if VOCAL_OR_HEAVY_RE.search(meta_blob):
                continue

            dur_ms = int(item.get("duration") or 0)
            if dur_ms and dur_ms < 14000:
                continue

            audio_url = str(item.get("url") or "").strip()
            if not audio_url.startswith("https://"):
                continue

            ext = ".mp3"
            low_u = audio_url.lower().split("?")[0]
            if low_u.endswith(".wav"):
                ext = ".wav"
            elif low_u.endswith(".ogg"):
                ext = ".ogg"
            elif low_u.endswith(".flac"):
                ext = ".flac"

            cand = work_dir / f"openverse_{mood}{ext}"
            try:
                dl = requests.get(audio_url, headers=headers, timeout=12)
                if dl.status_code != 200 or len(dl.content) < 16_000 or len(dl.content) > 18 * 1024 * 1024:
                    continue
                cand.write_bytes(dl.content)
                if _ffprobe_audio_duration(cand) >= 12.0:
                    return cand, f"Openverse CC0 '{title or mood}'"
            except Exception:
                continue

    return None


def generate_procedural_bgm_wav(mood: str, duration_sec: float, out_wav: Path) -> Path:
    """
    Synthetiseert een warme, rustige ambient soundtrack zonder harde pieken.
    - tension : D-mineur drone + langzaam opbouwende vijfde/octaaf-spaningsboog
    - relaxed : zachte Cmaj7 -> Am7 -> Fmaj7 -> G6 akkoordenstroom
    - calm    : minimalistische Fmaj9 zwevende klank
    """
    dur = max(4.0, float(duration_sec))
    total_samples = int(round(dur * SAMPLE_RATE))
    raw_wav = out_wav.with_name(f"{out_wav.stem}_raw.wav")

    # Akkoordenschema per stemming (frequenties in Hz, lage warme registers)
    if mood == "tension":
        chords = [
            (73.42, 110.00, 174.61, 220.00),   # Dm
            (73.42, 110.00, 164.81, 261.63),   # Dm(add9)
            (65.41, 110.00, 174.61, 246.94),   # tension shift
            (73.42, 110.00, 174.61, 293.66),   # rising D5 octave
        ]
        bar_sec = 5.0
    elif mood == "relaxed":
        chords = [
            (130.81, 164.81, 196.00, 246.94),  # Cmaj7
            (110.00, 130.81, 164.81, 196.00),  # Am7
            (87.31, 130.81, 174.61, 220.00),   # Fmaj7
            (98.00, 146.83, 196.00, 246.94),   # G6
        ]
        bar_sec = 4.0
    else:  # calm
        chords = [
            (87.31, 130.81, 174.61, 207.65),   # F(warm)
            (87.31, 130.81, 196.00, 220.00),   # Fmaj9
            (98.00, 146.83, 196.00, 220.00),   # Gsus2
            (87.31, 130.81, 174.61, 220.00),   # F
        ]
        bar_sec = 6.0

    # Genereer in blokken voor snelheid en laag geheugen
    chunk_frames = 44100
    fade_samples = int(0.8 * SAMPLE_RATE)

    with wave.open(str(raw_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)

        for start in range(0, total_samples, chunk_frames):
            end = min(total_samples, start + chunk_frames)
            buf = bytearray()
            for i in range(start, end):
                t = i / SAMPLE_RATE
                prog = t / dur

                bar_pos = t / bar_sec
                c_idx = int(bar_pos) % len(chords)
                next_idx = (c_idx + 1) % len(chords)
                frac = bar_pos - int(bar_pos)

                # Zachte crossfade tussen akkoorden over 25% van de maat
                blend = 0.0
                if frac > 0.75:
                    x = (frac - 0.75) / 0.25
                    blend = 0.5 - 0.5 * math.cos(math.pi * x)

                c_cur = chords[c_idx]
                c_nxt = chords[next_idx]

                # Warme detuned grondtonen + lichte tweede boventoon
                sample = 0.0
                for n in range(4):
                    f = c_cur[n] * (1.0 - blend) + c_nxt[n] * blend
                    weight = 0.34 if n == 0 else (0.24 if n == 1 else 0.16)
                    # Subtiele zweving voor analoog gevoel
                    v = (
                        0.65 * math.sin(2.0 * math.pi * f * t)
                        + 0.35 * math.sin(2.0 * math.pi * (f * 1.003) * t + n)
                    )
                    sample += weight * v

                # Ademende LFO
                breath = 0.80 + 0.20 * math.sin(2.0 * math.pi * (0.14 if mood != "tension" else 0.22) * t)
                sample *= breath

                # Opbouwende spanning: geleidelijke warme gloed + diepe puls in de tweede helft
                if mood == "tension":
                    swell = 0.55 + 0.45 * (prog ** 1.35)
                    pulse = 0.88 + 0.12 * math.sin(2.0 * math.pi * (0.65 + 0.45 * prog) * t)
                    sample *= swell * pulse
                elif mood == "relaxed":
                    # Zachte groove-golving zonder scherpe drum-transients
                    lilt = 0.90 + 0.10 * math.sin(2.0 * math.pi * 0.85 * t)
                    sample *= lilt

                # Begin/eind fade tegen klikjes
                if i < fade_samples:
                    sample *= i / fade_samples
                elif total_samples - i < fade_samples:
                    sample *= (total_samples - i) / fade_samples

                pcm = max(-32767, min(32767, int(sample * 11500)))
                buf.extend(struct.pack("<h", pcm))

            wf.writeframes(buf)

    # Maak extra warm en ruimtelijk met FFmpeg lowpass + zachte reverb
    proc = subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(raw_wav),
            "-af",
            "aresample=44100,aformat=channel_layouts=stereo,highpass=f=55,lowpass=f=1900,aecho=0.8:0.86:55:0.30",
            "-c:a",
            "pcm_s16le",
            str(out_wav),
        ],
        capture_output=True,
        text=True,
    )
    raw_wav.unlink(missing_ok=True)
    if proc.returncode != 0 or not out_wav.exists():
        raise RuntimeError(f"Kon procedurele achtergrondmuziek niet renderen: {proc.stderr[:300]}")
    return out_wav


def resolve_background_music(
    music_spec: Optional[str],
    script: str,
    duration_sec: float,
    work_dir: Path,
) -> Tuple[Optional[Path], str]:
    """
    Bepaalt bijpassende subtiele achtergrondmuziek voor 'auto:*' of None.
    Retourneert (pad, omschrijving) of (None, 'geen muziek') bij 'auto:none'.
    """
    spec = (music_spec or "auto:auto").strip()
    if spec == "auto:none":
        return None, "geen achtergrondmuziek gekozen"

    if spec in ("auto:tension", "auto:relaxed", "auto:calm"):
        mood = spec.split(":", 1)[1]
    else:
        mood = detect_music_mood(script)

    cc0_match = _try_openverse_cc0(mood, work_dir)
    if cc0_match is not None:
        return cc0_match

    synth_wav = work_dir / f"bgm_{mood}.wav"
    generate_procedural_bgm_wav(mood, duration_sec + 1.0, synth_wav)
    return synth_wav, f"procedurele sfeermuziek ({mood})"
