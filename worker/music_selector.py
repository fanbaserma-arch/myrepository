"""
Automatische rechtenvrije filmische achtergrondmuziek- en SFX-engine voor AI-seriestudio.
1. Herkent stemming uit het script uit 9 rijke film-score stijlen (inclusief noir_cinema).
2. Zoekt eerst rechtenvrije CC0-instrumentals via Openverse Audio API (zonder API-sleutel).
3. Valt altijd terug op een warme, filmische procedurele soundtrack met felt-piano hameraanslag,
   diepe cello/sub-bass, subtiele melodie-variatie, analoge warmte en brede ruimtelijke galm.
4. Bouwt een synchrone, filmische SFX-track op basis van cinematic_fx.plan_beat_cinematic_fx:
   knip in vingers, denken-chime, notificatie-pop, hartslag-thump, whoosh, deur, voetstap,
   kloktik, sluiterblink, zucht/wind, spanningsopbouw, sub-drop, koffiekopje en warm eindakkoord.
"""

from __future__ import annotations

import array
import math
import re
import subprocess
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import requests
except ImportError:
    requests = None

SAMPLE_RATE = 44100

CONCRETE_MOODS = (
    "noir_cinema",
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
    r"thriller|stalk\w*|gevangen|onthult|twist|betray\w*|exposed|trap|hidden|"
    r"reputation|behind\s+(?:your|their|his|her)\s+back|defend(?:ed)?|turned\s+away)\b",
    re.IGNORECASE,
)

TENSION_RE = re.compile(
    r"\b(spanning|gevaar\w*|angst\w*|bang|fout\w*|misluk\w*|afwijz\w*|schrik\w*|donker\w*|probleem|"
    r"waarschuwing|strijd|ruzie|vecht\w*|klap|vuist|verlies|druk|keuzestress|ongemakkelijk\w*|"
    r"waarheid|realiteit|risico|tension|fear|danger|mistake|dark|problem|warn\w*|"
    r"fail\w*|pressure|fight|argue|conflict|ruin|reputation|cut\s+them\s+off)\b",
    re.IGNORECASE,
)

MELANCHOLIC_RE = re.compile(
    r"\b(verdriet|pijn|eenzaam|afstand|verloor|breuk|huil|spijt|gemis|moe|stilte|"
    r"afscheid|wond|gebroken|sad|lonely|hurt|breakup|regret|miss|tired|goodbye|broken|empty|unfollow|walked\s+away)\b",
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
    "noir_cinema": ["cinematic dark felt piano ambient instrumental", "minimal moody film score piano cello"],
    "tension": ["dark ambient tension instrumental", "minimal suspense underscore strings"],
    "suspense_pulse": ["cinematic subtle suspense pulse", "minimal dark film underscore"],
    "relaxed": ["lofi chill warm instrumental", "relaxed felt electric piano ambient"],
    "warm_piano": ["soft intimate felt piano instrumental", "emotional cinematic piano solo minimal"],
    "hopeful": ["hopeful soft piano strings ambient", "uplifting gentle cinema score minimal"],
    "melancholic": ["reflective soft felt piano ambient", "melancholic gentle cello piano minimal"],
    "focus": ["minimal focus ambient pad warm", "calm study cinematic instrumental"],
    "calm": ["soft ambient felt piano minimal", "calm meditative cinematic pad instrumental"],
}


def detect_music_mood(script: str) -> str:
    text = (script or "").strip()
    if not text:
        return "noir_cinema"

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

    best = "noir_cinema"
    best_score = 0.0
    for mood, sc in scores.items():
        if sc > best_score:
            best_score = sc
            best = mood
    return best if best_score > 0.0 else "noir_cinema"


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

    queries = OPENVERSE_QUERIES.get(mood, OPENVERSE_QUERIES["noir_cinema"])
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
    """Rijke minor9/maj7/sus2 film-score akkoordpaletten + subtiele melodie-noten."""
    if mood == "noir_cinema":
        # D-minor9 -> Bbmaj7 -> Gm9 -> A7sus4 (klassieke film-noir spanning & emotie)
        return {
            "chords": [
                (73.42, 110.00, 174.61, 220.00, 329.63),
                (58.27, 116.54, 174.61, 220.00, 293.66),
                (49.00, 98.00, 146.83, 174.61, 233.08),
                (55.00, 110.00, 164.81, 196.00, 293.66),
            ],
            "motif": [587.33, 523.25, 440.00, 349.23, 392.00, 440.00, 329.63, 293.66],
            "bar_sec": 4.2,
            "piano": True,
            "pulse_hz": 0.48,
            "lpf_hz": 3200,
        }
    if mood == "tension":
        return {
            "chords": [
                (73.42, 110.00, 174.61, 220.00, 311.13),
                (73.42, 110.00, 164.81, 261.63, 329.63),
                (65.41, 110.00, 174.61, 246.94, 349.23),
                (73.42, 110.00, 174.61, 293.66, 329.63),
            ],
            "motif": [440.00, 415.30, 349.23, 329.63],
            "bar_sec": 4.6,
            "piano": True,
            "pulse_hz": 0.78,
            "lpf_hz": 2400,
        }
    if mood == "suspense_pulse":
        return {
            "chords": [
                (65.41, 98.00, 155.56, 196.00, 293.66),
                (61.74, 92.50, 146.83, 196.00, 277.18),
                (55.00, 82.41, 130.81, 164.81, 246.94),
                (65.41, 98.00, 155.56, 207.65, 293.66),
            ],
            "motif": [392.00, 369.99, 311.13, 293.66],
            "bar_sec": 4.0,
            "piano": True,
            "pulse_hz": 1.04,
            "lpf_hz": 2200,
        }
    if mood == "relaxed":
        return {
            "chords": [
                (130.81, 164.81, 196.00, 246.94, 293.66),
                (110.00, 130.81, 164.81, 196.00, 246.94),
                (87.31, 130.81, 174.61, 220.00, 261.63),
                (98.00, 146.83, 196.00, 246.94, 329.63),
            ],
            "motif": [523.25, 493.88, 392.00, 329.63, 440.00, 392.00],
            "bar_sec": 3.9,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 3600,
        }
    if mood == "warm_piano":
        return {
            "chords": [
                (130.81, 196.00, 261.63, 329.63, 392.00),
                (110.00, 164.81, 220.00, 261.63, 329.63),
                (87.31, 174.61, 220.00, 261.63, 329.63),
                (98.00, 146.83, 196.00, 293.66, 392.00),
            ],
            "motif": [659.25, 587.33, 523.25, 392.00, 440.00, 523.25],
            "bar_sec": 3.8,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 3800,
        }
    if mood == "hopeful":
        return {
            "chords": [
                (196.00, 246.94, 293.66, 369.99, 440.00),
                (146.83, 220.00, 293.66, 369.99, 440.00),
                (164.81, 196.00, 246.94, 293.66, 392.00),
                (130.81, 196.00, 261.63, 329.63, 392.00),
            ],
            "motif": [587.33, 659.25, 739.99, 587.33, 493.88, 523.25],
            "bar_sec": 3.6,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 4000,
        }
    if mood == "melancholic":
        return {
            "chords": [
                (110.00, 164.81, 196.00, 261.63, 329.63),
                (87.31, 130.81, 174.61, 220.00, 261.63),
                (130.81, 164.81, 196.00, 261.63, 293.66),
                (98.00, 146.83, 196.00, 246.94, 293.66),
            ],
            "motif": [523.25, 493.88, 440.00, 392.00, 329.63, 349.23],
            "bar_sec": 4.5,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 3000,
        }
    if mood == "focus":
        return {
            "chords": [
                (164.81, 196.00, 246.94, 369.99, 493.88),
                (130.81, 196.00, 246.94, 329.63, 392.00),
                (110.00, 164.81, 220.00, 246.94, 329.63),
                (146.83, 196.00, 220.00, 293.66, 369.99),
            ],
            "motif": [493.88, 440.00, 392.00, 369.99],
            "bar_sec": 4.8,
            "piano": True,
            "pulse_hz": 0.0,
            "lpf_hz": 2900,
        }
    return {
        "chords": [
            (87.31, 130.81, 174.61, 207.65, 261.63),
            (87.31, 130.81, 196.00, 220.00, 293.66),
            (98.00, 146.83, 196.00, 220.00, 293.66),
            (87.31, 130.81, 174.61, 220.00, 261.63),
        ],
        "motif": [440.00, 392.00, 349.23, 329.63],
        "bar_sec": 5.2,
        "piano": True,
        "pulse_hz": 0.0,
        "lpf_hz": 3100,
    }


def generate_procedural_bgm_wav(mood: str, duration_sec: float, out_wav: Path) -> Path:
    """
    Synthetiseert een rijke, emotionele film-score soundtrack (felt piano + warme cello-pad +
    sub-bass adem + subtiele evoluerende melodielijn + analoge tanh-warmte + room air).
    """
    dur = max(4.0, float(duration_sec))
    raw_wav = out_wav.with_name(f"{out_wav.stem}_raw.wav")

    pal = _mood_palette(mood)
    chords = pal["chords"]
    motif = pal.get("motif") or ()
    bar_sec = float(pal["bar_sec"])
    use_piano = bool(pal["piano"])
    pulse_hz = float(pal["pulse_hz"])
    lpf_hz = int(pal["lpf_hz"])

    cycle_sec = len(chords) * bar_sec
    loop_single_cycle = pulse_hz == 0.0 and dur > cycle_sec + 1.0
    synth_dur = cycle_sec if loop_single_cycle else dur
    total_samples = int(round(synth_dur * SAMPLE_RATE))

    chunk_frames = 44100
    fade_sec = min(1.0, dur * 0.25)
    fade_out_st = max(0.0, dur - fade_sec)
    two_pi = 2.0 * math.pi
    sin = math.sin
    exp = math.exp
    cos = math.cos
    tanh = math.tanh
    pi = math.pi
    num_chords = len(chords)
    num_motif = len(motif)
    fade_samples = 0 if loop_single_cycle else int(0.85 * SAMPLE_RATE)

    noise_seed = 42071
    pink_state = 0.0

    with wave.open(str(raw_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)

        for start in range(0, total_samples, chunk_frames):
            end = min(total_samples, start + chunk_frames)
            pcm_arr = array.array("h", [0]) * ((end - start) * 2)
            for idx_local, i in enumerate(range(start, end)):
                t = i / SAMPLE_RATE
                bar_pos = t / bar_sec
                bar_idx = int(bar_pos)
                c_idx = bar_idx % num_chords
                next_idx = (c_idx + 1) % num_chords
                frac = bar_pos - bar_idx
                bar_t = frac * bar_sec

                blend = 0.0
                if frac > 0.72:
                    x = (frac - 0.72) / 0.28
                    blend = 0.5 - 0.5 * cos(pi * x)

                c_cur = chords[c_idx]
                c_nxt = chords[next_idx]

                # 1. Brede stereo cello- en warm-string pad (licht ontstemd voor echte bioscoopbreedte)
                pad_l = 0.0
                pad_r = 0.0
                bass_f = c_cur[0] * (1.0 - blend) + c_nxt[0] * blend
                sub_cello = (
                    0.72 * sin(two_pi * bass_f * t)
                    + 0.28 * sin(two_pi * (bass_f * 2.0) * t + 0.3)
                ) * 0.28
                for n in range(1, len(c_cur)):
                    f = c_cur[n] * (1.0 - blend) + c_nxt[n] * blend
                    det = 0.0022 * (n if n % 2 == 0 else -n)
                    w_n = 0.16 if n == 1 else (0.12 if n == 2 else 0.08)
                    vl = sin(two_pi * (f * (1.0 + det)) * t + n * 0.6)
                    vr = sin(two_pi * (f * (1.0 - det)) * t + n * 1.1)
                    # Subtiele 2e boventoon voor warme strijkersklank
                    vl += 0.20 * sin(two_pi * (f * 2.0) * t)
                    vr += 0.20 * sin(two_pi * (f * 2.001) * t + 0.4)
                    pad_l += w_n * vl
                    pad_r += w_n * vr

                sample_l = sub_cello + pad_l
                sample_r = sub_cello + pad_r

                # 2. Felt piano met zachte vilt-hamer attack + natuurlijke boventoon-versterving
                if use_piano:
                    for n in range(min(4, len(c_cur))):
                        onset = n * (bar_sec * 0.18)
                        nt = bar_t - onset
                        if 0.0 <= nt < bar_sec * 1.2:
                            atk = nt / 0.022 if nt < 0.022 else 1.0
                            dec = exp(-nt * (0.92 if n == 0 else 1.22))
                            fn = c_cur[n] * (2.0 if n >= 2 else 1.0)
                            # Warme felt-klank (onderdrukte boventonen + subtiele aanslag)
                            felt_hammer = exp(-nt * 38.0) * 0.18 * sin(two_pi * fn * 3.0 * nt)
                            note_val = (
                                0.78 * sin(two_pi * fn * nt)
                                + 0.19 * sin(two_pi * fn * 2.0 * nt) * exp(-nt * 2.2)
                                + 0.06 * sin(two_pi * fn * 3.0 * nt) * exp(-nt * 4.5)
                                + felt_hammer
                            ) * atk * dec * (0.20 if n == 0 else 0.15)
                            pan = 0.38 if n % 2 == 0 else 0.62
                            sample_l += note_val * (1.0 - pan) * 1.3
                            sample_r += note_val * pan * 1.3

                    # 3. Eenvoudige emotionele top-melodie (evolueert per maat, niet mechanisch)
                    if num_motif > 0:
                        m_slot = int(bar_t / (bar_sec * 0.5))
                        if m_slot in (0, 1):
                            mt = bar_t - m_slot * (bar_sec * 0.5) - 0.16
                            if 0.0 <= mt < 2.2:
                                m_idx = (bar_idx * 2 + m_slot) % num_motif
                                mf = motif[m_idx]
                                matk = mt / 0.028 if mt < 0.028 else 1.0
                                mdec = exp(-mt * 1.45)
                                mv = (
                                    0.84 * sin(two_pi * mf * mt)
                                    + 0.16 * sin(two_pi * mf * 2.0 * mt) * exp(-mt * 3.0)
                                ) * matk * mdec * 0.12
                                sample_l += mv * 0.55
                                sample_r += mv * 0.75

                # 4. Ultra-subtiele kamer/tape adem (voelt levend & organisch i.p.v. digitaal)
                noise_seed = (noise_seed * 1103515245 + 12345) & 0x7FFFFFFF
                wn = (noise_seed / 0x3FFFFFFF) - 1.0
                pink_state = pink_state * 0.96 + wn * 0.04
                air = pink_state * 0.012
                sample_l += air
                sample_r += air

                # Ademende LFO + subtiele filmische spanningspuls
                breath = 0.86 + 0.14 * sin(two_pi * (0.11 if pulse_hz == 0 else 0.17) * t)
                sample_l *= breath
                sample_r *= breath
                if pulse_hz > 0.0:
                    prog = t / synth_dur
                    swell = 0.66 + 0.34 * (prog ** 1.15)
                    hb = (0.5 + 0.5 * sin(two_pi * (pulse_hz + 0.14 * prog) * t)) ** 3
                    p_env = 0.84 + 0.16 * hb
                    sample_l *= swell * p_env
                    sample_r *= swell * p_env

                if fade_samples:
                    if i < fade_samples:
                        fi = i / fade_samples
                        sample_l *= fi
                        sample_r *= fi
                    elif total_samples - i < fade_samples:
                        fo = (total_samples - i) / fade_samples
                        sample_l *= fo
                        sample_r *= fo

                # Warme analoge tape-saturatie
                pl = int(tanh(sample_l * 1.15) * 14500)
                pr = int(tanh(sample_r * 1.15) * 14500)
                pcm_arr[idx_local * 2] = max(-32767, min(32767, pl))
                pcm_arr[idx_local * 2 + 1] = max(-32767, min(32767, pr))

            wf.writeframes(pcm_arr.tobytes())

    af_chain = (
        f"aresample=44100,highpass=f=48,lowpass=f={lpf_hz},"
        f"equalizer=f=210:t=q:w=1.2:g=1.8,"
        f"aecho=0.82:0.84:78|146:0.26|0.18"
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


def _lcg_noise(seed: int) -> Tuple[int, float]:
    seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
    return seed, (seed / 0x3FFFFFFF) - 1.0


def _render_soft_sfx_clip(kind: str) -> List[float]:
    """
    Rijke bibliotheek van 14 filmische SFX-clips (+ oude aliassen):
    knip in vingers, denken-chime, notificatie-pop, hartslag, whoosh, deur,
    voetstap, kloktik, sluiterblink, zucht/wind, spanningsopbouw, sub-drop,
    koffiekopje en warm eindakkoord.
    """
    two_pi = 2.0 * math.pi
    sr = SAMPLE_RATE

    if kind == "finger_snap":
        # Realistische scherpe vingerknip: knisperende noise-transiënt + houten resonantie + micro-slap echo
        dur = 0.24
        n = int(dur * sr)
        out = [0.0] * n
        seed = 9001
        hp_prev = 0.0
        for i in range(n):
            t = i / sr
            seed, white = _lcg_noise(seed)
            hp = white - hp_prev
            hp_prev = white * 0.65
            # Korte dubbele micro-transiënt (wrijving vinger + knak)
            friction = math.exp(-((t - 0.008) / 0.004) ** 2) * hp * 0.55
            pop = math.exp(-t * 68.0) * math.sin(two_pi * 1950.0 * t + 0.2) * 0.72
            body = math.exp(-t * 36.0) * math.sin(two_pi * 1120.0 * t) * 0.42
            slap_t = t - 0.048
            slap = (math.exp(-slap_t * 42.0) * math.sin(two_pi * 1650.0 * slap_t) * 0.14) if slap_t > 0 else 0.0
            out[i] = max(-0.95, min(0.95, friction + pop + body + slap))
        return out

    if kind == "think_chime":
        # Zachte glas-bel/klank voor nadenken & inzicht
        dur = 0.95
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            atk = min(1.0, t / 0.015)
            env = atk * math.exp(-t * 3.8)
            val = (
                0.62 * math.sin(two_pi * 587.33 * t)
                + 0.28 * math.sin(two_pi * 880.00 * t) * math.exp(-t * 2.2)
                + 0.14 * math.sin(two_pi * 1174.66 * t) * math.exp(-t * 4.5)
            )
            out[i] = val * env * 0.28
        return out

    if kind == "notification_pop":
        # Heldere moderne tweetoons telefoonmelding
        dur = 0.36
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            s1 = (math.sin(two_pi * 784.0 * t) * min(1.0, t / 0.006) * math.exp(-t * 16.0)) if t < 0.18 else 0.0
            t2 = t - 0.075
            s2 = (math.sin(two_pi * 1046.5 * t2) * min(1.0, t2 / 0.006) * math.exp(-t2 * 12.0)) if t2 >= 0 else 0.0
            out[i] = (s1 * 0.34 + s2 * 0.42)
        return out

    if kind == "heartbeat_thump":
        # Diepe filmische dubbele hartslag (lub-dub)
        dur = 0.72
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            b1 = 0.0
            if 0.0 <= t < 0.26:
                f1 = 76.0 - 34.0 * (t / 0.26)
                b1 = math.sin(min(1.0, t / 0.015) * math.pi * 0.5) * math.exp(-t * 15.0) * math.sin(two_pi * f1 * t)
            t2 = t - 0.25
            b2 = 0.0
            if 0.0 <= t2 < 0.28:
                f2 = 66.0 - 28.0 * (t2 / 0.28)
                b2 = 0.74 * math.sin(min(1.0, t2 / 0.016) * math.pi * 0.5) * math.exp(-t2 * 17.0) * math.sin(two_pi * f2 * t2)
            out[i] = (b1 + b2) * 0.62
        return out

    if kind == "shutter_blink":
        # Strakke mechanische filmblink/camera-klik
        dur = 0.12
        n = int(dur * sr)
        out = [0.0] * n
        seed = 5511
        for i in range(n):
            t = i / sr
            seed, white = _lcg_noise(seed)
            click1 = math.exp(-t * 140.0) * (white * 0.42 + math.sin(two_pi * 840.0 * t) * 0.38)
            t2 = t - 0.045
            click2 = (math.exp(-t2 * 130.0) * math.sin(two_pi * 620.0 * t2) * 0.26) if t2 >= 0 else 0.0
            out[i] = click1 + click2
        return out

    if kind == "clock_tick":
        # Warme zakhorloge dubbel-tik
        dur = 0.56
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            tk1 = math.exp(-t * 180.0) * math.sin(two_pi * 2400.0 * t) * 0.36
            t2 = t - 0.42
            tk2 = (math.exp(-t2 * 190.0) * math.sin(two_pi * 1980.0 * t2) * 0.28) if t2 >= 0 else 0.0
            out[i] = tk1 + tk2
        return out

    if kind == "door_thud":
        # Houten deur sluit / doffe klik
        dur = 0.36
        n = int(dur * sr)
        out = [0.0] * n
        seed = 3141
        lp = 0.0
        for i in range(n):
            t = i / sr
            seed, white = _lcg_noise(seed)
            lp = lp * 0.88 + white * 0.12
            body = math.exp(-t * 18.0) * math.sin(two_pi * (115.0 - 52.0 * (t / dur)) * t) * 0.54
            latch = math.exp(-((t - 0.04) / 0.012) ** 2) * lp * 0.52
            out[i] = body + latch
        return out

    if kind == "footstep_soft":
        # Twee zachte gedempte voetstappen op steen/hout
        dur = 0.62
        n = int(dur * sr)
        out = [0.0] * n
        seed = 777
        lp = 0.0
        for i in range(n):
            t = i / sr
            seed, white = _lcg_noise(seed)
            lp = lp * 0.90 + white * 0.10
            s1 = math.exp(-t * 45.0) * (lp * 0.65 + math.sin(two_pi * 92.0 * t) * 0.22)
            t2 = t - 0.36
            s2 = (math.exp(-t2 * 45.0) * (lp * 0.58 + math.sin(two_pi * 84.0 * t2) * 0.20)) if t2 >= 0 else 0.0
            out[i] = s1 + s2
        return out

    if kind == "cup_clink":
        # Subtiele keramische koffiekopje-tik
        dur = 0.32
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            env = min(1.0, t / 0.004) * math.exp(-t * 18.0)
            out[i] = (
                0.55 * math.sin(two_pi * 2380.0 * t)
                + 0.35 * math.sin(two_pi * 3560.0 * t)
                + 0.18 * math.sin(two_pi * 4820.0 * t)
            ) * env * 0.20
        return out

    if kind == "sigh_wind":
        # Zachte filmische zucht / koude nachtwind bij desaturatie
        dur = 1.15
        n = int(dur * sr)
        out = [0.0] * n
        seed = 2025
        lp = 0.0
        for i in range(n):
            t = i / sr
            seed, white = _lcg_noise(seed)
            lp = lp * 0.955 + white * 0.045
            env = math.sin((t / dur) * math.pi) ** 1.4
            out[i] = lp * env * 0.42
        return out

    if kind == "rise_tension":
        # Subtiele omgekeerde spanningsopbouw (cinematic riser)
        dur = 1.1
        n = int(dur * sr)
        out = [0.0] * n
        seed = 8080
        lp = 0.0
        for i in range(n):
            t = i / sr
            p = t / dur
            seed, white = _lcg_noise(seed)
            lp = lp * (0.97 - 0.12 * p) + white * (0.03 + 0.12 * p)
            tone = math.sin(two_pi * (95.0 + 185.0 * (p ** 2)) * t) * 0.24
            env = (p ** 2.2) * (1.0 - max(0.0, (p - 0.92) / 0.08))
            out[i] = (lp * 0.38 + tone) * env
        return out

    if kind == "bass_drop_soft":
        # Diepe gecontroleerde cinema sub-drop voor grote wending
        dur = 0.85
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            p = t / dur
            freq = 112.0 * (0.36 ** p) + 34.0
            atk = min(1.0, t / 0.018)
            env = atk * math.exp(-t * 3.4)
            out[i] = math.tanh(math.sin(two_pi * freq * t) * 1.4) * env * 0.56
        return out

    if kind == "warm_resolve" or kind == "warm_swell":
        # Warme slot-akkoordbloem bij de les / afsluiting
        dur = 1.35
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            env = math.sin((t / dur) * math.pi) ** 1.15
            val = (
                0.42 * math.sin(two_pi * 220.00 * t)
                + 0.30 * math.sin(two_pi * 293.66 * t)
                + 0.22 * math.sin(two_pi * 369.99 * t)
                + 0.18 * math.sin(two_pi * 440.00 * t)
            )
            out[i] = val * env * 0.26
        return out

    if kind == "thud":
        dur = 0.24
        n = int(dur * sr)
        out = [0.0] * n
        for i in range(n):
            t = i / sr
            freq = 92.0 - 44.0 * (t / dur)
            env = math.sin(min(1.0, t / 0.012) * math.pi * 0.5) * math.exp(-t * 14.0)
            out[i] = math.sin(two_pi * freq * t) * env * 0.44
        return out

    if kind == "chime":
        return _render_soft_sfx_clip("think_chime")

    if kind == "whoosh" or kind == "whoosh_soft":
        dur = 0.30
        n = int(dur * sr)
        out = [0.0] * n
        state = 0.0
        seed = 1337
        for i in range(n):
            t = i / sr
            seed, white = _lcg_noise(seed)
            state = state * 0.91 + white * 0.09
            env = math.sin((t / dur) * math.pi) ** 1.55
            out[i] = state * env * 0.34
        return out

    return []


def _add_soft_sfx(samples: List[float], start_sec: float, kind: str) -> None:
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
    Bouwt een rijke, perfect gesynchroniseerde SFX-track op basis van cinematic_fx.plan_beat_cinematic_fx.
    Elke knip in vingers (0.30s zwart), notificatie, hartslag, denk-chime, deur, voetstap,
    koffiekopje, zucht en sub-drop wordt exact op de beat getimed.
    """
    if not beats or not beat_durations:
        return None

    import cinematic_fx

    dur = max(1.0, float(total_duration_sec))
    total_samples = int(round(dur * SAMPLE_RATE))
    events: List[Tuple[int, str]] = []
    cum = 0.0
    last_sfx_t = -10.0
    has_snapped = False

    for idx, beat in enumerate(beats):
        bd = float(beat_durations[idx]) if idx < len(beat_durations) else 0.0
        poses = [str(f.get("pose") or "") for f in (beat.get("figures") or []) if isinstance(f, dict)]
        prop = str(beat.get("prop") or "none")
        scenic = str(beat.get("scenicAction") or "none")
        room = str(beat.get("roomSetting") or "none")
        tone = str(beat.get("contrastTone") or "none")
        lighting = str(beat.get("lighting") or "none")
        say = str(beat.get("say") or "")

        # Hard punch beat overrides with heavy thud
        if "punch" in poses:
            ev_t = cum + 0.45
            if ev_t < dur - 0.15:
                events.append((int(round(ev_t * SAMPLE_RATE)), "thud"))
                last_sfx_t = ev_t
            cum += bd
            continue

        plan = cinematic_fx.plan_beat_cinematic_fx(
            say=say,
            poses=poses,
            prop=prop,
            scenic_action=scenic,
            room_setting=room,
            contrast_tone=tone,
            lighting=lighting,
            beat_index=idx,
            total_beats=len(beats),
            duration_sec=bd or 2.5,
            has_previous_snap=has_snapped,
        )

        primary = plan.get("sfx")
        if primary:
            ev_t = cum + float(plan.get("sfx_offset_sec") or 0.0)
            min_gap = 0.85 if primary in ("finger_snap", "shutter_blink", "notification_pop", "bass_drop_soft") else 1.25
            if (ev_t - last_sfx_t) >= min_gap and 0.0 <= ev_t < dur - 0.1:
                # Maximaal 1 vingerknip per short
                if primary == "finger_snap":
                    if has_snapped:
                        primary = None
                    else:
                        has_snapped = True
                if primary:
                    events.append((int(round(ev_t * SAMPLE_RATE)), primary))
                    last_sfx_t = ev_t

        sec_sfx = plan.get("secondary_sfx")
        if sec_sfx:
            ev_t2 = cum + float(plan.get("secondary_sfx_offset_sec") or 0.35)
            if 0.0 <= ev_t2 < dur - 0.1:
                events.append((int(round(ev_t2 * SAMPLE_RATE)), sec_sfx))

        cum += bd

    if not events:
        return None

    clip_cache: Dict[str, List[float]] = {}
    windows: List[Tuple[int, List[float]]] = []
    for s0, kind in sorted(events, key=lambda item: item[0]):
        clip = clip_cache.get(kind)
        if clip is None:
            clip = _render_soft_sfx_clip(kind)
            clip_cache[kind] = clip
        if clip:
            windows.append((max(0, s0), clip))

    if not windows:
        return None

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
            pcm = int(v * 24000)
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

    # Behoud heldere vingerknips en chimes tot 8.5 kHz!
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
            "aresample=44100,aformat=channel_layouts=stereo,lowpass=f=8500",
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
    Bepaalt bijpassende filmische achtergrondmuziek voor 'auto:*' of None.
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

    dark = Path(__file__).parent / "dark_tension.mp3"
    if dark.exists():
        return dark, "donkere spanningstrack (dark_tension.mp3)"

    cc0_match = _try_openverse_cc0(mood, work_dir)
    if cc0_match is not None:
        return cc0_match

    synth_wav = work_dir / f"bgm_{mood}.wav"
    generate_procedural_bgm_wav(mood, duration_sec + 1.0, synth_wav)
    return synth_wav, f"filmische sfeermuziek ({mood})"
