"""
Automatische rechtenvrije achtergrondmuziek- en SFX-kiezer voor AI-seriestudio.
1. Herkent stemming uit het script uit 8 warme, rustige en spanning opbouwende stijlen.
2. Zoekt eerst rechtenvrije CC0-instrumentals via Openverse Audio API (zonder API-sleutel).
3. Valt altijd terug op een rijke, warme procedurele soundtrack met zachte pianotonen/pads,
   lage filter en zonder schelle piepjes of onrustige effecten.
4. Genereert optioneel een zeer gecontroleerde, subtiele SFX-laag (whoosh, zachte thud,
   warme chime) op passende beat-momenten met strikte pauze (>= 2.0s) tussen effecten.
"""

from __future__ import annotations

import array
import math
import re
import subprocess
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

SAMPLE_RATE = 44100

CONCRETE_MOODS = (
    "calm",
    "relaxed",
    "tension",
    "warm_piano",
    "suspense_pulse",
    "hopeful",
    "melancholic",
    "focus",
)

SUSPENSE_RE = re.compile(
    r"\b(plot\s*twist|verraad|geheim|nacht|achtervolg|bedrog|manipul\w*|narcis\w*|"
    r"thriller|stalk\w*|gevangen|onthult|twist|betray\w*|exposed|trap|hidden)\b",
    re.IGNORECASE,
)

TENSION_RE = re.compile(
    r"\b(spanning|gevaar\w*|angst\w*|bang|fout\w*|misluk\w*|afwijz\w*|schrik\w*|donker\w*|probleem|"
    r"waarschuwing|strijd|ruzie|vecht\w*|klap|vuist|verlies|druk|keuzestress|ongemakkelijk\w*|"
    r"waarheid|realiteit|risico|tension|fear|danger|mistake|dark|problem|warn\w*|"
    r"fail\w*|pressure|fight|argue|conflict)\b",
    re.IGNORECASE,
)

MELANCHOLIC_RE = re.compile(
    r"\b(verdriet|pijn|eenzaam|afstand|verloor|breuk|huil|spijt|gemis|moe|stilte|"
    r"afscheid|wond|gebroken|sad|lonely|hurt|breakup|regret|miss|tired|goodbye|broken|empty)\b",
    re.IGNORECASE,
)

WARM_PIANO_RE = re.compile(
    r"\b(knuffel|kus|zoen|liefde|hart|samen|vertrouw|warm|gevoel|relatie|partner|"
    r"zacht|verhaal|herinner|hug|kiss|love|heart|together|trust|story|relationship|tender)\b",
    re.IGNORECASE,
)

HOPEFUL_RE = re.compile(
    r"\b(groei|beter|oplossing|succes|win|gewonnen|overwin|toekomst|droom|hoop|"
    r"sterker|vrij|kracht|gelukt|stap|resultaat|growth|better|solution|success|win|future|hope|stronger|free|power|proud)\b",
    re.IGNORECASE,
)

RELAXED_RE = re.compile(
    r"\b(relaxed|relax|chill|leuk|makkelijk|simpel|plezier|feestje|vriend|vriendin|"
    r"vrienden|weekend|lach|glimlach|zomer|koffie|geniet|gezellig|aantrek|"
    r"flirt|easy|fun|friend|happy|enjoy|smile)\b",
    re.IGNORECASE,
)

FOCUS_RE = re.compile(
    r"\b(focus|systeem|regel|principe|methode|strategie|nummer|eerste|tweede|derde|"
    r"stap|techniek|onderzoek|wetenschap|brein|psycholog|system|rule|method|strategy|research|science|brain|study)\b",
    re.IGNORECASE,
)

CALM_RE = re.compile(
    r"\b(rustig|kalm|adem|balans|helder|uitleg|begrijp|tijd|luister|geduld|"
    r"overzicht|denk|waarom|calm|breath|slow|steady|clear|explain|patient|mind)\b",
    re.IGNORECASE,
)

VOCAL_OR_HEAVY_RE = re.compile(
    r"\b(vocal|vocals|voice|speech|spoken|podcast|rap|hiphop|lyrics|singing|singer|"
    r"metal|scream|hardcore|punk|rock|drum\s*solo|sfx|sound\s*effect|glitch|dubstep|alarm|siren)\b",
    re.IGNORECASE,
)

OPENVERSE_QUERIES: Dict[str, List[str]] = {
    "tension": ["dark ambient tension instrumental", "minimal suspense drone"],
    "suspense_pulse": ["cinematic subtle suspense pulse", "minimal dark underscore"],
    "relaxed": ["lofi chill warm instrumental", "relaxed electric piano ambient"],
    "warm_piano": ["soft warm piano instrumental", "intimate felt piano minimal"],
    "hopeful": ["hopeful soft piano ambient", "uplifting gentle acoustic minimal"],
    "melancholic": ["reflective soft piano ambient", "melancholic gentle strings minimal"],
    "focus": ["minimal focus ambient pad", "calm study instrumental soft"],
    "calm": ["soft ambient piano minimal", "calm meditative pad instrumental"],
}


def detect_music_mood(script: str) -> str:
    text = (script or "").strip()
    if not text:
        return "calm"

    scores: Dict[str, float] = {
        "suspense_pulse": len(SUSPENSE_RE.findall(text)) * 2.2,
        "tension": len(TENSION_RE.findall(text)) * 2.0 + (1.0 if text.count("?") >= 3 else 0.0),
        "melancholic": len(MELANCHOLIC_RE.findall(text)) * 2.1,
        "warm_piano": len(WARM_PIANO_RE.findall(text)) * 2.1,
        "hopeful": len(HOPEFUL_RE.findall(text)) * 2.0,
        "relaxed": len(RELAXED_RE.findall(text)) * 2.0,
        "focus": len(FOCUS_RE.findall(text)) * 1.9,
        "calm": len(CALM_RE.findall(text)) * 1.8,
    }

    best = "calm"
    best_score = 0.0
    for mood, sc in scores.items():
        if sc > best_score:
            best_score = sc
            best = mood
    return best if best_score > 0.0 else "calm"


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


def _mood_palette(mood: str) -> Dict[str, Any]:
    if mood == "tension":
        return {
            "chords": [
                (73.42, 110.00, 174.61, 220.00),
                (73.42, 110.00, 164.81, 261.63),
                (65.41, 110.00, 174.61, 246.94),
                (73.42, 110.00, 174.61, 293.66),
            ],
            "bar_sec": 5.0,
            "piano": False,
            "pulse_hz": 0.72,
            "lpf_hz": 1250,
        }
    if mood == "suspense_pulse":
        return {
            "chords": [
                (65.41, 98.00, 155.56, 196.00),
                (61.74, 92.50, 146.83, 196.00),
                (55.00, 82.41, 130.81, 164.81),
                (65.41, 98.00, 155.56, 207.65),
            ],
            "bar_sec": 4.4,
            "piano": False,
            "pulse_hz": 1.02,
            "lpf_hz": 1100,
        }
    if mood == "relaxed":
        return {
            "chords": [
                (130.81, 164.81, 196.00, 246.94),
                (110.00, 130.81, 164.81, 196.00),
                (87.31, 130.81, 174.61, 220.00),
                (98.00, 146.83, 196.00, 246.94),
            ],
            "bar_sec": 4.0,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 1750,
        }
    if mood == "warm_piano":
        return {
            "chords": [
                (130.81, 196.00, 261.63, 329.63),
                (110.00, 164.81, 220.00, 261.63),
                (87.31, 174.61, 220.00, 261.63),
                (98.00, 146.83, 196.00, 293.66),
            ],
            "bar_sec": 3.8,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 1950,
        }
    if mood == "hopeful":
        return {
            "chords": [
                (196.00, 246.94, 293.66, 369.99),
                (146.83, 220.00, 293.66, 369.99),
                (164.81, 196.00, 246.94, 293.66),
                (130.81, 196.00, 261.63, 329.63),
            ],
            "bar_sec": 3.6,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 2050,
        }
    if mood == "melancholic":
        return {
            "chords": [
                (110.00, 164.81, 196.00, 261.63),
                (87.31, 130.81, 174.61, 220.00),
                (130.81, 164.81, 196.00, 261.63),
                (98.00, 146.83, 196.00, 246.94),
            ],
            "bar_sec": 4.8,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 1550,
        }
    if mood == "focus":
        return {
            "chords": [
                (164.81, 196.00, 246.94, 369.99),
                (130.81, 196.00, 246.94, 329.63),
                (110.00, 164.81, 220.00, 246.94),
                (146.83, 196.00, 220.00, 293.66),
            ],
            "bar_sec": 5.2,
            "piano": False,
            "pulse_hz": 0.0,
            "lpf_hz": 1500,
        }
    return {
        "chords": [
            (87.31, 130.81, 174.61, 207.65),
            (87.31, 130.81, 196.00, 220.00),
            (98.00, 146.83, 196.00, 220.00),
            (87.31, 130.81, 174.61, 220.00),
        ],
        "bar_sec": 6.0,
        "piano": False,
        "pulse_hz": 0.0,
        "lpf_hz": 1650,
    }


def generate_procedural_bgm_wav(mood: str, duration_sec: float, out_wav: Path) -> Path:
    """
    Synthetiseert een warme, muzikale soundtrack zonder schelle tonen of digitale glitches.
    Bevat 8 echte akkoordpaletten met zachte piano-aanslagen (warm_piano, relaxed, hopeful, melancholic)
    of zwevende pads / subtiele puls (calm, focus, tension, suspense_pulse).
    Voor rustige moods zonder puls wordt één naadloze akkoordcyclus gerenderd en door ffmpeg herhaald,
    wat op lange video's ~10x sneller is met identieke klank.
    """
    dur = max(4.0, float(duration_sec))
    raw_wav = out_wav.with_name(f"{out_wav.stem}_raw.wav")

    pal = _mood_palette(mood)
    chords = pal["chords"]
    bar_sec = float(pal["bar_sec"])
    use_piano = bool(pal["piano"])
    pulse_hz = float(pal["pulse_hz"])
    lpf_hz = int(pal["lpf_hz"])

    cycle_sec = len(chords) * bar_sec
    loop_single_cycle = pulse_hz == 0.0 and dur > cycle_sec + 1.0
    synth_dur = cycle_sec if loop_single_cycle else dur
    total_samples = int(round(synth_dur * SAMPLE_RATE))

    chunk_frames = 44100
    fade_sec = min(0.9, dur * 0.25)
    fade_out_st = max(0.0, dur - fade_sec)
    two_pi = 2.0 * math.pi
    sin = math.sin
    exp = math.exp
    cos = math.cos
    pi = math.pi
    num_chords = len(chords)
    fade_samples = 0 if loop_single_cycle else int(0.9 * SAMPLE_RATE)

    with wave.open(str(raw_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)

        for start in range(0, total_samples, chunk_frames):
            end = min(total_samples, start + chunk_frames)
            pcm_arr = array.array("h", [0]) * (end - start)
            for idx_local, i in enumerate(range(start, end)):
                t = i / SAMPLE_RATE
                bar_pos = t / bar_sec
                c_idx = int(bar_pos) % num_chords
                next_idx = (c_idx + 1) % num_chords
                frac = bar_pos - int(bar_pos)
                bar_t = frac * bar_sec

                blend = 0.0
                if frac > 0.76:
                    x = (frac - 0.76) / 0.24
                    blend = 0.5 - 0.5 * cos(pi * x)

                c_cur = chords[c_idx]
                c_nxt = chords[next_idx]

                # Warme pad-laag
                sample = 0.0
                for n in range(4):
                    f = c_cur[n] * (1.0 - blend) + c_nxt[n] * blend
                    weight = 0.30 if n == 0 else (0.20 if n == 1 else 0.13)
                    v = (
                        0.68 * sin(two_pi * f * t)
                        + 0.32 * sin(two_pi * (f * 1.0025) * t + n * 0.7)
                    )
                    sample += weight * v

                # Zachte felt-piano/Rhodes noten binnen het akkoord voor muzikaal leven
                if use_piano:
                    for n in range(4):
                        onset = n * (bar_sec * 0.14)
                        nt = bar_t - onset
                        if nt >= 0.0:
                            atk = nt / 0.035 if nt < 0.035 else 1.0
                            dec = exp(-nt * (1.05 if n > 0 else 0.65))
                            fn = c_cur[n] * (2.0 if n == 3 else 1.0)
                            tone = (
                                0.78 * sin(two_pi * fn * nt)
                                + 0.22 * sin(two_pi * (fn * 2.0) * nt) * exp(-nt * 2.8)
                            )
                            sample += tone * atk * dec * 0.24

                # Ademende LFO
                breath = 0.84 + 0.16 * sin(two_pi * (0.14 if pulse_hz == 0 else 0.20) * t)
                sample *= breath

                # Gecontroleerde spanningsopbouw of thriller-puls
                if pulse_hz > 0.0:
                    prog = t / synth_dur
                    swell = 0.58 + 0.42 * (prog ** 1.3)
                    pulse_env = 0.84 + 0.16 * (0.5 + 0.5 * sin(two_pi * (pulse_hz + 0.25 * prog) * t)) ** 2
                    sample *= swell * pulse_env

                if fade_samples:
                    if i < fade_samples:
                        sample *= i / fade_samples
                    elif total_samples - i < fade_samples:
                        sample *= (total_samples - i) / fade_samples

                pcm = int(sample * 10800)
                if pcm > 32767:
                    pcm = 32767
                elif pcm < -32767:
                    pcm = -32767
                pcm_arr[idx_local] = pcm

            wf.writeframes(pcm_arr.tobytes())

    af_chain = (
        f"aresample=44100,aformat=channel_layouts=stereo,highpass=f=55,"
        f"lowpass=f={lpf_hz},aecho=0.8:0.86:62:0.28"
    )
    if loop_single_cycle:
        af_chain += f",afade=t=in:st=0:d={fade_sec:.3f},afade=t=out:st={fade_out_st:.3f}:d={fade_sec:.3f}"
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-stream_loop", "-1", "-i", str(raw_wav),
            "-t", f"{dur:.3f}",
            "-af", af_chain,
            "-c:a", "pcm_s16le",
            str(out_wav),
        ]
    else:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_wav),
            "-af", af_chain,
            "-c:a", "pcm_s16le",
            str(out_wav),
        ]

    proc = subprocess.run(cmd, capture_output=True, text=True)
    raw_wav.unlink(missing_ok=True)
    if proc.returncode != 0 or not out_wav.exists():
        raise RuntimeError(f"Kon procedurele achtergrondmuziek niet renderen: {proc.stderr[:300]}")
    return out_wav


def _render_soft_sfx_clip(kind: str) -> List[float]:
    """Synthetiseert één kort, warm en zacht SFX-fragment als float-lijst."""
    if kind == "thud":
        dur = 0.24
        n = int(dur * SAMPLE_RATE)
        out = [0.0] * n
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 92.0 - 44.0 * (t / dur)
            env = math.sin(min(1.0, t / 0.012) * math.pi * 0.5) * math.exp(-t * 14.0)
            out[i] = math.sin(2.0 * math.pi * freq * t) * env * 0.34
        return out
    if kind == "chime":
        dur = 0.65
        n = int(dur * SAMPLE_RATE)
        out = [0.0] * n
        for i in range(n):
            t = i / SAMPLE_RATE
            atk = min(1.0, t / 0.02)
            env = atk * math.exp(-t * 5.2)
            val = 0.68 * math.sin(2.0 * math.pi * 523.25 * t) + 0.32 * math.sin(2.0 * math.pi * 659.25 * t)
            out[i] = val * env * 0.14
        return out
    if kind == "warm_swell":
        dur = 0.90
        n = int(dur * SAMPLE_RATE)
        out = [0.0] * n
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.sin((t / dur) * math.pi) ** 1.4
            val = 0.6 * math.sin(2.0 * math.pi * 261.63 * t) + 0.4 * math.sin(2.0 * math.pi * 329.63 * t)
            out[i] = val * env * 0.13
        return out
    if kind == "whoosh":
        dur = 0.28
        n = int(dur * SAMPLE_RATE)
        out = [0.0] * n
        state = 0.0
        seed = 1337
        for i in range(n):
            t = i / SAMPLE_RATE
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            white = (seed / 0x3FFFFFFF) - 1.0
            state = state * 0.93 + white * 0.07
            env = math.sin((t / dur) * math.pi) ** 1.6
            out[i] = state * env * 0.22
        return out
    return []


def _add_soft_sfx(samples: List[float], start_sec: float, kind: str) -> None:
    """Voegt een uiterst gecontroleerd, warm en zacht geluidseffect toe zonder pieken."""
    clip = _render_soft_sfx_clip(kind)
    if not clip:
        return
    total = len(samples)
    s0 = max(0, int(round(start_sec * SAMPLE_RATE)))
    limit = min(len(clip), total - s0)
    for i in range(limit):
        samples[s0 + i] += clip[i]


def generate_subtle_sfx_wav(
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    total_duration_sec: float,
    out_wav: Path,
) -> Optional[Path]:
    """
    Bouwt een subtiele, goed getimede SFX-track op basis van beats/poses.
    Minimaal 2.0 seconden tussen effecten zodat het nooit wild of druk klinkt.
    Gebruikt spaarzame actieve vensters + nul-bytes voor stiltes (100x sneller op lange video's).
    """
    if not beats or not beat_durations:
        return None

    dur = max(1.0, float(total_duration_sec))
    total_samples = int(round(dur * SAMPLE_RATE))
    events: List[Tuple[int, str]] = []
    cum = 0.0
    last_sfx_t = -10.0

    for idx, beat in enumerate(beats):
        bd = float(beat_durations[idx]) if idx < len(beat_durations) else 0.0
        poses = {str(f.get("pose") or "") for f in (beat.get("figures") or []) if isinstance(f, dict)}
        prop = str(beat.get("prop") or "none")

        sfx_kind: Optional[str] = None
        offset = 0.05
        if "punch" in poses:
            sfx_kind = "thud"
            offset = 0.45
        elif "hug" in poses or "kiss" in poses or prop == "heart":
            sfx_kind = "warm_swell"
            offset = 0.25
        elif prop in ("lightbulb", "crown", "star", "steps"):
            sfx_kind = "chime"
            offset = 0.12
        elif prop in ("warning", "exclamation", "fist"):
            sfx_kind = "thud"
            offset = 0.08
        elif idx > 0 and ("argue" in poses or "walk_away" in poses or "step_back" in poses):
            sfx_kind = "whoosh"
            offset = 0.02

        event_t = cum + offset
        if sfx_kind and (event_t - last_sfx_t) >= 2.0 and event_t < dur - 0.2:
            s0 = max(0, int(round(event_t * SAMPLE_RATE)))
            if s0 < total_samples:
                events.append((s0, sfx_kind))
                last_sfx_t = event_t
        cum += bd

    if not events:
        return None

    # Cache elk uniek SFX-type éénmalig
    clip_cache: Dict[str, List[float]] = {}
    windows: List[Tuple[int, List[float]]] = []
    for s0, kind in sorted(events, key=lambda item: item[0]):
        clip = clip_cache.get(kind)
        if clip is None:
            clip = _render_soft_sfx_clip(kind)
            clip_cache[kind] = clip
        if clip:
            windows.append((s0, clip))

    if not windows:
        return None

    # Voeg overlappende vensters samen en schrijf stiltes direct als zero-bytes
    raw_wav = out_wav.with_name(f"{out_wav.stem}_raw.wav")
    zero_block = bytes(SAMPLE_RATE * 2)

    def _write_silence(wf_obj: wave.Wave_write, count: int) -> None:
        rem = count
        while rem > 0:
            step = SAMPLE_RATE if rem > SAMPLE_RATE else rem
            wf_obj.writeframes(zero_block if step == SAMPLE_RATE else bytes(step * 2))
            rem -= step

    def _write_active(wf_obj: wave.Wave_write, buf_f: List[float]) -> None:
        pcm_arr = array.array("h", [0]) * len(buf_f)
        for idx_s, v in enumerate(buf_f):
            pcm = int(v * 22000)
            if pcm > 32767:
                pcm = 32767
            elif pcm < -32767:
                pcm = -32767
            pcm_arr[idx_s] = pcm
        wf_obj.writeframes(pcm_arr.tobytes())

    with wave.open(str(raw_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)

        cursor = 0
        cur_start: Optional[int] = None
        cur_buf: List[float] = []

        for s0, clip in windows:
            s1 = min(total_samples, s0 + len(clip))
            if s1 <= s0:
                continue
            if cur_start is None:
                cur_start = s0
                cur_buf = list(clip[: s1 - s0])
            elif s0 <= cur_start + len(cur_buf):
                cur_end = cur_start + len(cur_buf)
                if s1 > cur_end:
                    cur_buf.extend([0.0] * (s1 - cur_end))
                off = s0 - cur_start
                for i in range(s1 - s0):
                    cur_buf[off + i] += clip[i]
            else:
                if cur_start > cursor:
                    _write_silence(wf, cur_start - cursor)
                _write_active(wf, cur_buf)
                cursor = cur_start + len(cur_buf)
                cur_start = s0
                cur_buf = list(clip[: s1 - s0])

        if cur_start is not None:
            if cur_start > cursor:
                _write_silence(wf, cur_start - cursor)
            _write_active(wf, cur_buf)
            cursor = cur_start + len(cur_buf)

        if cursor < total_samples:
            _write_silence(wf, total_samples - cursor)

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
            "aresample=44100,aformat=channel_layouts=stereo,lowpass=f=2100",
            "-c:a",
            "pcm_s16le",
            str(out_wav),
        ],
        capture_output=True,
        text=True,
    )
    raw_wav.unlink(missing_ok=True)
    if proc.returncode != 0 or not out_wav.exists():
        return None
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

    candidate = spec.split(":", 1)[1] if spec.startswith("auto:") else ""
    if candidate in CONCRETE_MOODS:
        mood = candidate
    else:
        mood = detect_music_mood(script)

    cc0_match = _try_openverse_cc0(mood, work_dir)
    if cc0_match is not None:
        return cc0_match

    synth_wav = work_dir / f"bgm_{mood}.wav"
    generate_procedural_bgm_wav(mood, duration_sec + 1.0, synth_wav)
    return synth_wav, f"procedurele sfeermuziek ({mood})"
