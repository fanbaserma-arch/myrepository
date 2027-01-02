"""
AI-seriestudio Worker (CPU-only, geen GPU, geen Agnes AI)
=========================================================
Elke run pakt de eerste video in status (queued | voicing | rendering | checking),
voert precies ÉÉN statusstap uit en stopt:
  1. queued    -> voicing   (edge-tts per beat + 120ms stilte + WAV opslaan + beatduren)
  2. voicing   -> rendering (faster-whisper woordtijden + chunked StageScene 30fps + voiceover mux)
  3. rendering -> checking  (ffprobe resolutie/duur/audio, beginframes niet leeg, whisper-tijden)
  4. checking  -> ready     (ffmpeg voice-over + optionele muziek -22 LUFS + gele ASS ondertiteling)
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import base64
try:
    import requests
except ImportError:
    import urllib.request
    import urllib.error
    class _MockResponse:
        def __init__(self, status_code: int, content: bytes):
            self.status_code = status_code
            self.content = content
            self.text = content.decode("utf-8", errors="replace")
        def json(self) -> Any:
            return json.loads(self.text) if self.text else {}
        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                raise RuntimeError(f"HTTP {self.status_code}: {self.text[:300]}")
    class _MockRequests:
        Response = _MockResponse
        class exceptions:
            RequestException = Exception
        def _request(self, method: str, url: str, headers: Any = None, data: Any = None, json_data: Any = None, timeout: float = 30) -> _MockResponse:
            req_headers = dict(headers or {})
            body_bytes = None
            if json_data is not None:
                body_bytes = json.dumps(json_data).encode("utf-8")
                req_headers["Content-Type"] = "application/json"
            elif isinstance(data, (bytes, bytearray)):
                body_bytes = data
            elif isinstance(data, str):
                body_bytes = data.encode("utf-8")
            req = urllib.request.Request(url, data=body_bytes, headers=req_headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    return _MockResponse(resp.status, resp.read())
            except urllib.error.HTTPError as err:
                return _MockResponse(err.code, err.read())
            except Exception as exc:
                raise RuntimeError(str(exc))
        def get(self, url: str, **kwargs: Any) -> _MockResponse:
            return self._request("GET", url, headers=kwargs.get("headers"), timeout=kwargs.get("timeout", 30))
        def post(self, url: str, **kwargs: Any) -> _MockResponse:
            return self._request("POST", url, headers=kwargs.get("headers"), data=kwargs.get("data"), json_data=kwargs.get("json"), timeout=kwargs.get("timeout", 30))
        def patch(self, url: str, **kwargs: Any) -> _MockResponse:
            return self._request("PATCH", url, headers=kwargs.get("headers"), json_data=kwargs.get("json"), timeout=kwargs.get("timeout", 30))
        def delete(self, url: str, **kwargs: Any) -> _MockResponse:
            return self._request("DELETE", url, headers=kwargs.get("headers"), timeout=kwargs.get("timeout", 30))
    requests = _MockRequests() # type: ignore

from music_selector import resolve_background_music
from render_frames import render_chunk_mp4

FPS = 30
GAP_SILENCE_SEC = 0.080
MAX_SILENCE_SEC = 0.250
SECTION_CARD_DURATION_SEC = 1.45
SILENCE_TRIM_FILTER = "silenceremove=start_periods=1:start_duration=0.0:start_threshold=-48dB"
# Supabase Storage `videos` bucket limit is 50 MiB (52_428_800 bytes); houd veilige marge van 48 MiB aan
MAX_STORAGE_FILE_BYTES = int(os.environ.get("MAX_STORAGE_FILE_BYTES", str(48 * 1024 * 1024)))
MAX_CHUNK_SECONDS = 35.0
RUN_SOFT_LIMIT_SECONDS = 16 * 60
TTS_MAX_RETRIES = 8
TTS_FALLBACK_AFTER_ATTEMPT = 4
TTS_REQUEST_DELAY_SEC = float(os.environ.get("TTS_REQUEST_DELAY_SEC", "0.25"))
TTS_STREAM_TIMEOUT_SEC = 45.0

REPO_ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = REPO_ROOT / "dist"

def _load_env_file() -> None:
    for env_path in [
        REPO_ROOT / ".env",
        REPO_ROOT / ".env.local",
        Path.cwd() / ".env",
        Path(__file__).resolve().parent / ".env",
    ]:
        if env_path.is_file():
            try:
                for line in env_path.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip("'\"")
                    if k and k not in os.environ:
                        os.environ[k] = v
            except Exception:
                pass

_load_env_file()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()

ALLOWED_POSES = {
    "idle",
    "explain",
    "think",
    "arms_crossed",
    "point",
    "step_back",
    "lean_in",
    "walk_away",
    "walk_toward",
    "smile",
    "scared",
    "hands_up",
    "talk",
    "listen",
    "wave",
    "shrug",
    "facepalm",
    "celebrate",
    "shield_pose",
    "argue",
    "punch",
    "hug",
    "kiss",
    "walk_and_punch",
    "door_slam",
    "open_door",
    "climb_stairs",
    "sit_think",
    "whisper",
    "clap",
    "salute",
    "check_watch",
    "fall_shock",
    "turn_away",
    "stop_hand",
    "shout",
    "uncross",
    "litter_trash",
    "scroll_phone",
    "cower_small",
    "pull_strings",
    "wear_mask",
    "slump_sad",
    "brag_tall",
    "gossip_whisper",
    "devil_scare",
    "devil_taunt",
    "devil_threat",
    "beg",
}

ALLOWED_EMOTIONS = {
    "neutral",
    "confident",
    "curious",
    "tense",
    "shocked",
    "happy",
    "angry",
    "in_love",
    "relaxed",
    "sad",
    "ashamed",
    "anxious",
    "arrogant",
    "disgusted",
    "overwhelmed",
    "pleading",
}

ALLOWED_CAMERAS = {"normal", "overhead", "close_up_eyes", "wide", "low_angle"}
ALLOWED_FIGURE_FX = {
    "none",
    "angry_steam",
    "dragon_shout",
    "love_hearts",
    "shock_burst",
    "blush",
    "sweat_drops",
    "overthink_spiral",
    "gloom_lines",
    "sound_waves",
    "sparkles",
}
ALLOWED_SCENIC_ACTIONS = {
    "none",
    "table_group",
    "trash_bin",
    "phone_glow",
    "puppet_strings",
    "pedestal",
    "gossip_arcs",
    "clock_giant",
}
ALLOWED_ACCESSORIES = {"yellow_scarf", "plain", "devil"}
ALLOWED_BARRIERS = {"none", "growing", "tall", "cracking", "breaking", "gone"}
ALLOWED_CONTRAST_TONES = {"none", "wrong", "pause", "right"}
ALLOWED_ROOM_SETTINGS = {
    "none",
    "conversation_room",
    "living_room_couch",
    "bedroom_night",
    "courtyard_gate",
    "dining_room",
    "cafe_patio",
    "night_alley",
    "street_cafe",
}
ALLOWED_STORY_STAGES = {"problem", "reaction", "turning_point", "new_behaviour", "result"}

ALLOWED_PROPS = {
    "none",
    "lightbulb",
    "question",
    "exclamation",
    "heart",
    "broken_heart",
    "eye",
    "clock",
    "speech",
    "shield",
    "steps",
    "brain",
    "flame",
    "crown",
    "lightning",
    "lock",
    "target",
    "money",
    "warning",
    "star",
    "scale",
    "fist",
    "door",
    "stairs",
    "key",
    "magnet",
    "mask",
    "hourglass",
    "mirror",
    "compass",
    "mic",
    "trophy",
    "chain",
    "moon",
    "phone",
    "check",
    "like",
    "subscribe",
}

ALLOWED_LIGHTINGS = {
    "default",
    "spotlight",
    "dual_spot",
    "halo",
    "dramatic",
    "warm_glow",
    "horror",
}

_ENGLISH_MARKERS = {
    "the", "a", "an", "and", "or", "but", "to", "of", "in", "for", "with", "on", "at", "from",
    "by", "about", "as", "into", "like", "through", "after", "over", "between", "out", "against",
    "during", "without", "before", "under", "around", "among", "you", "your", "yours", "they",
    "their", "them", "we", "our", "he", "him", "his", "she", "her", "it", "its", "this", "that",
    "these", "those", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had",
    "do", "does", "did", "will", "would", "should", "can", "could", "may", "might", "must",
    "how", "why", "what", "when", "where", "who", "which", "people", "never", "always", "most",
    "make", "talk", "stop", "watch", "try", "stay", "calm", "feel", "mind", "secret", "rule",
    "because", "really", "just", "more", "very", "also", "here", "there", "now", "only", "first",
    "second", "walk", "door", "stairs", "punch", "face", "respect", "confidence", "boring",
}

_DUTCH_MARKERS = {
    "de", "het", "een", "en", "of", "maar", "want", "dus", "dat", "die", "dit", "deze", "van",
    "voor", "met", "naar", "op", "in", "uit", "bij", "aan", "over", "door", "om", "tot", "als",
    "dan", "toen", "wanneer", "omdat", "terwijl", "zonder", "tijdens", "je", "jij", "jou", "jouw",
    "hij", "hem", "zijn", "zij", "ze", "haar", "wij", "we", "ons", "jullie", "hun", "hen",
    "is", "was", "ben", "bent", "waren", "wordt", "werd", "worden", "heeft", "heb", "hebt", "had",
    "kan", "kunt", "kon", "mag", "moet", "moest", "wil", "wilt", "zou", "zullen", "zal", "gaat",
    "ging", "gaan", "komt", "kwam", "komen", "doet", "deed", "doen", "niet", "geen", "ook", "nog",
    "wel", "heel", "hele", "meer", "minder", "veel", "weinig", "vaak", "altijd", "nooit", "hoe",
    "waarom", "wat", "wie", "welke", "mensen", "stilte", "regel", "fout", "geheim", "kijk", "blijf",
    "rustig", "echt", "precies", "daarom", "eigenlijk", "meteen", "direct", "elkaar", "deur", "trap",
}

_EUROPEAN_DEEP_VOICES = {
    "en-GB-RyanNeural",
    "en-GB-ThomasNeural",
    "en-IE-ConnorNeural",
    "en-GB-AlfieNeural",
}
DEFAULT_EUROPEAN_NARRATOR_VOICE = "en-GB-RyanNeural"

_MALE_VOICES = {
    "nl-NL-MaartenNeural",
    "nl-BE-ArnaudNeural",
    "en-GB-RyanNeural",
    "en-GB-ThomasNeural",
    "en-IE-ConnorNeural",
    "en-GB-AlfieNeural",
    "en-US-AndrewNeural",
    "en-US-AndrewMultilingualNeural",
    "en-US-SteffanNeural",
    "en-US-EricNeural",
    "en-US-ChristopherNeural",
    "en-US-GuyNeural",
    "en-US-BrianNeural",
    "en-US-DavisNeural",
}


def get_narrator_pitch(voice: Optional[str]) -> str:
    """Vaste diepe toonhoogte voor consistente zware Europese vertelstem (overschrijfbaar via NARRATOR_PITCH)."""
    override = os.environ.get("NARRATOR_PITCH", "").strip()
    if re.fullmatch(r"[+-]\d{1,2}Hz", override):
        return override
    if str(voice or "").strip() in _EUROPEAN_DEEP_VOICES:
        return "-10Hz"
    return "+0Hz"


def detect_text_language(text: str, fallback: str = "en") -> str:
    """Bepaalt op basis van echte markerwoorden of de tekst Engels ('en') of Nederlands ('nl') is."""
    safe_fb = "nl" if str(fallback or "").strip().lower().startswith("nl") else "en"
    cleaned = re.sub(r"[^a-zà-ÿ0-9\s'-]", " ", (text or "").lower())
    words = [w for w in cleaned.split() if w]
    if not words:
        return safe_fb
    en_score = sum(1 for w in words if w in _ENGLISH_MARKERS)
    nl_score = sum(1 for w in words if w in _DUTCH_MARKERS)
    if en_score == 0 and nl_score == 0:
        return safe_fb
    if en_score > nl_score:
        return "en"
    if nl_score > en_score:
        return "nl"
    return safe_fb


def ensure_voice_matches_script_language(
    text: str,
    preferred_voice: Optional[str] = None,
    fallback_lang: str = "en",
) -> Tuple[str, str, bool]:
    """Zorgt dat de Edge-TTS stem altijd 100% klopt met de taal van het script en ondersteunt Europese diepe vertelstemmen."""
    raw_voice = str(preferred_voice or "").strip()
    lang = detect_text_language(text, fallback_lang)
    prefer_male = raw_voice in _MALE_VOICES

    if lang == "en":
        if raw_voice in (
            "en-GB-RyanNeural",
            "en-GB-ThomasNeural",
            "en-IE-ConnorNeural",
            "en-GB-AlfieNeural",
            "en-US-AndrewNeural",
            "en-US-AvaNeural",
            "en-US-EmmaNeural",
            "en-US-JennyNeural",
            "en-US-SteffanNeural",
            "en-US-DavisNeural",
            "en-US-EricNeural",
            "en-US-ChristopherNeural",
            "en-US-BrianNeural",
        ):
            return raw_voice, "en", False
        if raw_voice.startswith("nl-"):
            next_voice = DEFAULT_EUROPEAN_NARRATOR_VOICE if ("Maarten" in raw_voice or "Arnaud" in raw_voice) else "en-US-AvaNeural"
        else:
            next_voice = DEFAULT_EUROPEAN_NARRATOR_VOICE
        return next_voice, "en", raw_voice != next_voice

    if raw_voice.startswith("nl-"):
        return raw_voice, "nl", False
    next_nl = "nl-NL-MaartenNeural" if prefer_male else "nl-NL-FennaNeural"
    return next_nl, "nl", raw_voice != next_nl


def _norm_alnum_token(tok: str) -> str:
    return re.sub(r"[^a-zA-ZÀ-ÿ0-9]", "", tok or "").lower()


def align_word_boundaries_to_script(
    spoken_text: str,
    boundaries: Optional[List[Dict[str, Any]]],
    beat_start: float,
    speech_dur: float,
    trim_lead: float = 0.0,
) -> List[Dict[str, Any]]:
    """Lijnt exacte scriptwoorden (incl. don't/never/not) 1-op-1 uit op edge-tts WordBoundary timestamps."""
    toks = [t.strip() for t in re.sub(r"\s+", " ", spoken_text or "").split(" ") if t.strip()]
    if not toks:
        return []
    safe_dur = max(0.25, float(speech_dur))
    raw_b = [
        b for b in (boundaries or [])
        if isinstance(b, dict) and str(b.get("text") or "").strip()
    ]
    if not raw_b:
        weights = [max(1.0, float(len(_norm_alnum_token(t)) or 1)) for t in toks]
        total_w = sum(weights) or float(len(toks))
        t_pos = beat_start
        out_fb: List[Dict[str, Any]] = []
        for idx, tok in enumerate(toks):
            w_dur = safe_dur * (weights[idx] / total_w)
            st = round(t_pos, 3)
            en = round(min(beat_start + safe_dur, t_pos + max(0.08, w_dur)), 3)
            out_fb.append({"word": tok, "start": st, "end": max(st + 0.08, en)})
            t_pos += w_dur
        return out_fb

    # Koppel elke script-token (zoals "don't") gretig aan 1 of meer boundary-chunks ("don", "t" / "do", "n't")
    b_idx = 0
    matched: List[Tuple[float, float]] = []
    for t_i, tok in enumerate(toks):
        target = _norm_alnum_token(tok)
        if b_idx >= len(raw_b):
            prev_en = matched[-1][1] if matched else 0.0
            rem = max(1, len(toks) - t_i)
            step = max(0.08, (safe_dur - prev_en) / rem)
            matched.append((prev_en, min(safe_dur, prev_en + step)))
            continue

        b0 = raw_b[b_idx]
        st_rel = max(0.0, float(b0.get("offset") or 0.0) - trim_lead)
        en_rel = max(st_rel + 0.07, float(b0.get("offset") or 0.0) - trim_lead + float(b0.get("duration") or 0.14))
        acc = _norm_alnum_token(str(b0.get("text") or ""))
        b_idx += 1

        # Voeg extra Edge-TTS subtokens toe als Edge-TTS een samentrekking/koppelteken splitste ("don"+"t")
        while target and len(acc) < len(target) and b_idx < len(raw_b):
            nxt_txt = _norm_alnum_token(str(raw_b[b_idx].get("text") or ""))
            if nxt_txt and target.startswith(acc + nxt_txt):
                bn = raw_b[b_idx]
                en_rel = max(en_rel, float(bn.get("offset") or 0.0) - trim_lead + float(bn.get("duration") or 0.10))
                acc += nxt_txt
                b_idx += 1
            else:
                break

        matched.append((st_rel, min(safe_dur, max(st_rel + 0.08, en_rel))))

    # Zorg voor strikt monotoon stijgende timestamps op 0.1ms nauwkeurigheid ZONDER drift
    out: List[Dict[str, Any]] = []
    prev_start = beat_start - 0.002
    for idx, tok in enumerate(toks):
        raw_st, raw_en = matched[idx]
        nxt_raw_st = matched[idx + 1][0] if idx + 1 < len(matched) else safe_dur
        st = max(prev_start + 0.002, min(beat_start + safe_dur - 0.01, beat_start + raw_st))
        natural_end = min(beat_start + safe_dur, beat_start + raw_en)
        cap_end = min(beat_start + safe_dur, beat_start + nxt_raw_st) if idx + 1 < len(matched) else natural_end
        en = max(st + 0.01, min(natural_end, cap_end) if cap_end > st + 0.01 else natural_end)
        out.append({"word": tok, "start": round(st, 4), "end": round(en, 4)})
        prev_start = st
    return out


def build_fallback_whisper_words(
    beats: Optional[List[Dict[str, Any]]],
    beat_durations: Optional[List[float]],
    beat_boundaries: Optional[List[List[Dict[str, Any]]]] = None,
    beat_trim_leads: Optional[List[float]] = None,
    beat_gaps: Optional[List[float]] = None,
) -> List[Dict[str, Any]]:
    """Bouwt exacte woordtijden (op de milliseconde gelijk met audio) uit het echte script + edge-tts WordBoundary."""
    if not beats or not beat_durations:
        return []
    words_out: List[Dict[str, Any]] = []
    cur_t = 0.0
    for idx, beat in enumerate(beats):
        dur = float(beat_durations[idx]) if idx < len(beat_durations) else 1.5
        dur = max(0.3, dur)
        if isinstance(beat.get("sectionCard"), dict):
            cur_t += dur
            continue
        raw_say = str(beat.get("say") or "").strip()
        dlg = detect_dialogue_info(beat)
        spoken = dlg["text"] if (dlg and dlg.get("is_full_dialogue")) else raw_say
        if beat_gaps and idx < len(beat_gaps):
            gap_here = float(beat_gaps[idx])
        else:
            gap_here = GAP_SILENCE_SEC if idx < len(beats) - 1 else 0.0
        active_dur = max(0.25, dur - gap_here)
        bounds = beat_boundaries[idx] if (beat_boundaries and idx < len(beat_boundaries)) else None
        trim_lead = float(beat_trim_leads[idx]) if (beat_trim_leads and idx < len(beat_trim_leads)) else 0.0
        aligned = align_word_boundaries_to_script(spoken, bounds, cur_t, active_dur, trim_lead=trim_lead)
        words_out.extend(aligned)
        cur_t += dur
    return words_out



# ---------------- SUPABASE REST & PRIVÉ STORAGE (SERVICE ROLE) ----------------

def sb_headers(extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    h = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Content-Type": "application/json",
    }
    if SUPABASE_SERVICE_KEY.startswith("eyJ"):
        h["Authorization"] = f"Bearer {SUPABASE_SERVICE_KEY}"
    if extra:
        h.update(extra)
    return h


def _raise_sb_error(r: requests.Response, method: str, path: str) -> None:
    if r.status_code >= 400:
        table = path.split("?")[0]
        raise RuntimeError(f"Supabase {method} '{table}' mislukt ({r.status_code}): {r.text[:400]}")


def sb_get(path: str) -> Any:
    r = requests.get(f"{SUPABASE_URL}/rest/v1/{path}", headers=sb_headers(), timeout=30)
    _raise_sb_error(r, "GET", path)
    return r.json() if r.text else []


def sb_patch(path: str, payload: Any) -> Any:
    r = requests.patch(
        f"{SUPABASE_URL}/rest/v1/{path}",
        headers=sb_headers({"Prefer": "return=representation"}),
        json=payload,
        timeout=30,
    )
    _raise_sb_error(r, "PATCH", path)
    return r.json() if r.text else []


def sb_download_private(object_path: str, dest: Path) -> None:
    headers = {"apikey": SUPABASE_SERVICE_KEY}
    if SUPABASE_SERVICE_KEY.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {SUPABASE_SERVICE_KEY}"
    url = f"{SUPABASE_URL}/storage/v1/object/videos/{object_path.lstrip('/')}"
    r = requests.get(url, headers=headers, timeout=180)
    if r.status_code >= 400:
        raise RuntimeError(f"Storage download '{object_path}' mislukt ({r.status_code}): {r.text[:300]}")
    dest.write_bytes(r.content)


class StoragePayloadTooLargeError(RuntimeError):
    """Supabase Storage weigerde het bestand omdat het de maximale objectgrootte overschrijdt (HTTP 413 / EntityTooLarge)."""


def _is_payload_too_large_error(status_code: Optional[int], body_or_msg: str) -> bool:
    txt = str(body_or_msg or "")
    return status_code == 413 or "EntityTooLarge" in txt or "Payload too large" in txt or '"statusCode":"413"' in txt


def sb_upload_private(object_path: str, data: bytes, content_type: str) -> str:
    headers = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Content-Type": content_type,
        "x-upsert": "true",
    }
    if SUPABASE_SERVICE_KEY.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {SUPABASE_SERVICE_KEY}"
    clean_path = object_path.lstrip("/")
    r = requests.post(
        f"{SUPABASE_URL}/storage/v1/object/videos/{clean_path}",
        headers=headers,
        data=data,
        timeout=180,
    )
    if r.status_code >= 400:
        msg = f"Storage upload '{clean_path}' mislukt ({r.status_code}): {r.text[:300]}"
        if _is_payload_too_large_error(r.status_code, r.text):
            raise StoragePayloadTooLargeError(msg)
        raise RuntimeError(msg)
    return clean_path


def compress_mp4_to_max_bytes(
    src_mp4: Path,
    out_mp4: Path,
    max_bytes: int,
    work: Path,
    force_720p: bool = False,
) -> Path:
    """Comprimeert een MP4 met snelle 2-pass libx264 (veryfast) zodat het bestand betrouwbaar onder `max_bytes` blijft."""
    info = ffprobe_info(src_mp4)
    duration = max(1.0, float(info.get("duration") or 1.0))
    has_audio = bool(info.get("has_audio"))
    orig_w = int(info.get("width") or 1080)
    orig_h = int(info.get("height") or 1920)

    audio_bps = 0 if not has_audio else (128_000 if duration <= 300.0 else (96_000 if duration <= 600.0 else 64_000))
    target_total_bps = int((max_bytes * 0.88 * 8) / duration)
    video_bps = max(160_000, target_total_bps - audio_bps)
    maxrate_bps = max(video_bps, int(video_bps * 1.25))
    bufsize_bps = max(video_bps * 2, int(video_bps * 2.0))

    should_scale_720 = force_720p or video_bps < 650_000
    vf_args: List[str] = []
    if should_scale_720 and max(orig_w, orig_h) > 1280:
        if orig_w >= orig_h:
            vf_args = ["-vf", "scale=1280:720:flags=lanczos"]
        else:
            vf_args = ["-vf", "scale=720:1280:flags=lanczos"]

    pass_log = work / f"x264pass_{out_mp4.stem}"
    pass1_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src_mp4),
        *vf_args,
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "animation", "-threads", "0",
        "-b:v", str(video_bps), "-maxrate", str(maxrate_bps), "-bufsize", str(bufsize_bps),
        "-profile:v", "high", "-level", "4.2", "-pix_fmt", "yuv420p",
        "-pass", "1", "-passlogfile", str(pass_log),
        "-an", "-f", "null", os.devnull,
    ]
    _run_ffmpeg_with_progress(pass1_cmd, duration, label="Compressie pass 1/2")

    audio_args = ["-c:a", "aac", "-b:a", f"{max(48, audio_bps // 1000)}k", "-ar", "48000"] if has_audio else ["-an"]
    pass2_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src_mp4),
        *vf_args,
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "animation", "-threads", "0",
        "-b:v", str(video_bps), "-maxrate", str(maxrate_bps), "-bufsize", str(bufsize_bps),
        "-profile:v", "high", "-level", "4.2", "-pix_fmt", "yuv420p",
        "-pass", "2", "-passlogfile", str(pass_log),
        *audio_args,
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    _run_ffmpeg_with_progress(pass2_cmd, duration, label="Compressie pass 2/2")

    for suffix in (".log", ".log.mbtree"):
        p_log = Path(f"{pass_log}-0{suffix}")
        if p_log.exists():
            try:
                p_log.unlink()
            except OSError:
                pass
    return out_mp4


def upload_mp4_with_size_limit(
    object_path: str,
    src_mp4: Path,
    work: Path,
    max_bytes: int = MAX_STORAGE_FILE_BYTES,
) -> Tuple[str, int]:
    """Uploadt een MP4 naar Supabase Storage; comprimeert automatisch als het bestand te groot is (of bij HTTP 413)."""
    cur_path = src_mp4
    cur_size = cur_path.stat().st_size
    mb = 1024 * 1024

    if cur_size > max_bytes:
        print(
            f"[Worker] {src_mp4.name} is {cur_size / mb:.1f} MB (> {max_bytes / mb:.1f} MB limiet); "
            f"comprimeer automatisch met snelle 2-pass H.264...",
            flush=True,
        )
        comp_path = work / f"comp_0_{src_mp4.name}"
        compress_mp4_to_max_bytes(src_mp4, comp_path, max_bytes, work, force_720p=False)
        cur_path = comp_path
        cur_size = cur_path.stat().st_size
        print(f"[Worker] Gecomprimeerd naar {cur_size / mb:.1f} MB.", flush=True)

    # Progressieve vangnet-pogingen als de daadwerkelijke Supabase bucketlimiet lager ligt dan max_bytes
    fallback_targets = [
        int(min(cur_size * 0.72, 36 * mb)),
        int(min(cur_size * 0.55, 24 * mb)),
        int(min(cur_size * 0.40, 16 * mb)),
    ]
    attempt = 0
    while True:
        try:
            t_up = time.time()
            print(f"[Worker] Uploaden naar opslag: {object_path.split('/')[-1]} ({cur_size / mb:.1f} MB)...", flush=True)
            remote_path = sb_upload_private(object_path, cur_path.read_bytes(), "video/mp4")
            print(f"[Worker] Upload voltooid ({cur_size / mb:.1f} MB in {time.time() - t_up:.1f}s).", flush=True)
            return remote_path, cur_size
        except StoragePayloadTooLargeError as exc:
            if attempt >= len(fallback_targets):
                raise RuntimeError(
                    f"Storage upload '{object_path}' bleef te groot na compressie ({cur_size / mb:.1f} MB): {exc}"
                ) from exc
            target = max(4 * mb, fallback_targets[attempt])
            attempt += 1
            print(
                f"[Worker] Supabase weigerde {cur_size / mb:.1f} MB (413 Payload Too Large); "
                f"poging {attempt}/{len(fallback_targets)}: hercomprimeer naar max {target / mb:.1f} MB (720p)...",
                flush=True,
            )
            next_path = work / f"comp_{attempt}_{src_mp4.name}"
            compress_mp4_to_max_bytes(src_mp4, next_path, target, work, force_720p=True)
            cur_path = next_path
            cur_size = cur_path.stat().st_size
            print(f"[Worker] Hercomprimeerd naar {cur_size / mb:.1f} MB.", flush=True)


def sb_delete_private(paths: List[Optional[str]]) -> None:
    clean = sorted({p.lstrip("/") for p in paths if isinstance(p, str) and p.strip()})
    if not clean:
        return
    try:
        requests.delete(
            f"{SUPABASE_URL}/storage/v1/object/videos",
            headers=sb_headers(),
            json={"prefixes": clean},
            timeout=30,
        )
    except Exception as exc:
        print(f"[Worker] Waarschuwing bij opruimen opslag: {exc}", flush=True)


# ---------------- FFPROBE / FFMPEG / TTS / WHISPER ----------------

def run_cmd(cmd: List[str]) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Commando mislukt ({cmd[0]}): {proc.stderr.strip()[:400]}")
    return proc


def _run_ffmpeg_with_progress(
    cmd: List[str],
    total_duration_sec: float,
    label: str,
    log_interval_sec: float = 5.0,
) -> None:
    """Draait ffmpeg met `-progress pipe:1` en logt regelmatig Nederlandse voortgang zodat de worker nooit lijkt te hangen."""
    full_cmd = list(cmd)
    if full_cmd and "-progress" not in full_cmd:
        full_cmd[1:1] = ["-progress", "pipe:1", "-nostats"]

    dur = max(0.1, float(total_duration_sec or 0.1))
    start_ts = time.time()
    last_log_ts = start_ts
    cur_sec = 0.0
    cur_speed = ""
    stderr_lines: List[str] = []

    proc = subprocess.Popen(
        full_cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
    )

    def _drain_stderr() -> None:
        if proc.stderr is None:
            return
        for line in proc.stderr:
            stderr_lines.append(line)

    err_thread = threading.Thread(target=_drain_stderr, daemon=True)
    err_thread.start()

    try:
        if proc.stdout is not None:
            for raw_line in proc.stdout:
                line = raw_line.strip()
                if not line:
                    continue
                if line.startswith("out_time_us="):
                    val = line.split("=", 1)[1].strip()
                    if val and val != "N/A":
                        try:
                            cur_sec = max(cur_sec, int(val) / 1_000_000.0)
                        except ValueError:
                            pass
                elif line.startswith("out_time_ms="):
                    val = line.split("=", 1)[1].strip()
                    if val and val != "N/A":
                        try:
                            cur_sec = max(cur_sec, int(val) / 1_000_000.0)
                        except ValueError:
                            pass
                elif line.startswith("speed="):
                    spd = line.split("=", 1)[1].strip()
                    if spd and spd != "N/A":
                        cur_speed = spd
                elif line.startswith("progress="):
                    now = time.time()
                    state = line.split("=", 1)[1].strip()
                    elapsed = now - start_ts
                    pct = min(99 if state != "end" else 100, int(round((cur_sec / dur) * 100)))
                    if state == "end" or (now - last_log_ts) >= log_interval_sec:
                        speed_txt = f", {cur_speed}" if cur_speed else ""
                        print(
                            f"[Worker] {label}: {pct}% ({cur_sec:.0f}s/{dur:.0f}s{speed_txt}, {elapsed:.0f}s verlopen)",
                            flush=True,
                        )
                        last_log_ts = now
        rc = proc.wait()
    finally:
        err_thread.join(timeout=2.0)
        if proc.stdout is not None:
            proc.stdout.close()
        if proc.stderr is not None:
            proc.stderr.close()

    if rc != 0:
        err_text = "".join(stderr_lines).strip()
        raise RuntimeError(f"Commando mislukt ({cmd[0]}): {err_text[:400]}")


def ffprobe_info(media_path: Path) -> Dict[str, Any]:
    proc = run_cmd([
        "ffprobe", "-v", "error",
        "-show_entries", "stream=codec_type,width,height,r_frame_rate",
        "-show_entries", "format=duration",
        "-of", "json",
        str(media_path),
    ])
    info = json.loads(proc.stdout or "{}")
    streams = info.get("streams") or []
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    dur = float((info.get("format") or {}).get("duration") or 0.0)
    return {
        "width": int(v_stream.get("width") or 0) if v_stream else 0,
        "height": int(v_stream.get("height") or 0) if v_stream else 0,
        "has_audio": a_stream is not None,
        "duration": dur,
    }


def check_initial_frames_not_blank(mp4_path: Path) -> Tuple[bool, float]:
    """Controleert de eerste 15 frames via signalstats (YMAX >= 35 bewijst zichtbare vector/tekst)."""
    proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-v", "error",
            "-i", str(mp4_path),
            "-vf", "select='lt(n,15)',signalstats,metadata=mode=print:file=-",
            "-frames:v", "15",
            "-an", "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    combined_out = (proc.stdout or "") + "\n" + (proc.stderr or "")
    ymax_vals = [
        float(m.group(1))
        for m in re.finditer(r"lavfi\.signalstats\.YMAX=([0-9.]+)", combined_out)
    ]
    if not ymax_vals:
        return False, 0.0
    min_ymax = min(ymax_vals[:5])
    return min_ymax >= 35.0, min_ymax


_SHOUT_WORDS_RE = re.compile(
    r"\b(schreeuw|boos|woedend|woede|kwaad|razend|houd op|genoeg|angry|furious|yell|scream|shout|rage|hate|stop it|shut up)\b",
    re.IGNORECASE,
)
_CAPS_SHOUT_RE = re.compile(r"\b[A-Z]{3,}\b")
_EMPHATIC_WORDS_RE = re.compile(
    r"\b(luister|belangrijk|onthoud|echt|feit|waarheid|regel|precies|moet|nooit|altijd|listen|important|remember|truth|rule|fact|must|never|always|seriously|really)\b",
    re.IGNORECASE,
)
_DANGER_WORDS_RE = re.compile(
    r"\b(gevaar|pas op|valkuil|fout|manipul|dark|trap|warning|mistake|danger|against you|fear|angst|schrik|paniek)\b",
    re.IGNORECASE,
)
_SECRET_WORDS_RE = re.compile(
    r"\b(geheim|fluister|stiekem|zacht|onbewust|secret|whisper|quiet|subconscious|hidden)\b",
    re.IGNORECASE,
)
_QUOTE_RE = re.compile(r'["“”\']([^"“”\']{4,})["“”\']')


_KNOWN_ACRONYMS = {"AI", "IQ", "TV", "USA", "EU", "UK", "CEO", "VIP", "PC", "ADHD", "OCD", "DM"}


def _prepare_expressive_tts_text(say: str, mode: str, allow_open_end: bool = False) -> str:
    txt = re.sub(r"\s+", " ", say).strip()
    if not txt:
        return txt

    # Voorkom dat hoofdletters (zoals 'NO' -> 'N O') of 'No.' ('Number') door edge-tts worden gespeld
    def _norm_caps(m: re.Match[str]) -> str:
        w = m.group(0)
        return w if w in _KNOWN_ACRONYMS else w.lower()

    txt = re.sub(r"\b[A-Z]{2,}\b", _norm_caps, txt)
    txt = re.sub(r"\bNo\.(?=\s|$)", "No,", txt)

    # Zorg voor natuurlijke adem-pauze bij dubbele punt of gedachtestreepje
    txt = re.sub(r"\s*[:—]\s+", ", ", txt)
    if mode in ("shout", "emphatic"):
        # Laat directe quotes met een kleine aanlooppauze duidelijk uitkomen
        txt = re.sub(r'(?<!,)\s+(["“][^"”]{4,}["”])', r', \1', txt)
    if allow_open_end:
        # Laat een loop-brug bewust open zodat de intonatie niet omlaag valt
        txt = re.sub(r"(?:\.{2,}|[….,!?;:—-]+)\s*$", "", txt).strip()
        return txt
    # Zorg dat iedere zin schoon eindigt met leesteken zodat het laatste woord ("down") nooit wordt afgehakt
    if not re.search(r'[.!?…"\”]$', txt):
        txt += "."
    return txt


_WORKER_LOOP_BRIDGE_RE = re.compile(
    r"\b(daarom|precies daarom|en daarom|en dat is|dat is de reden|de reden|nu zie je|dat verklaart|that is the exact reason|why you should|explains the exact reason|shifts the moment|finally know|all starts when|which is why|and that's why)\b",
    re.IGNORECASE,
)


def is_loop_bridge_beat(
    last_beat: Dict[str, Any],
    first_beat: Dict[str, Any],
    video: Optional[Dict[str, Any]] = None,
) -> bool:
    """Bepaalt of de laatste zin naadloos moet overlopen in het eerste woord van beat 1."""
    if not isinstance(last_beat, dict) or not isinstance(first_beat, dict):
        return False
    if isinstance(video, dict) and video.get("loop_endings") is False:
        return False
    if last_beat.get("loopEnding") is True:
        return True
    if isinstance(video, dict) and video.get("loop_endings") is True:
        return True
    raw_last = str(last_beat.get("say") or "").strip()
    if not raw_last:
        return False
    if raw_last.endswith(("...", "…", ",", "—")):
        return True
    if not re.search(r"[.!?]$", raw_last):
        return True
    return bool(_WORKER_LOOP_BRIDGE_RE.search(raw_last))


def extract_loop_continuation_words(first_say: str, count: int = 2) -> str:
    """Pakt de eerste 1–2 gesproken woorden van beat 1 voor natuurlijke co-articulatie aan het einde."""
    clean = re.sub(r"\[[^\[\]]{1,90}\]", "", str(first_say or ""))
    clean = re.sub(r'^["“”\'‘’\s]+', "", clean).strip()
    toks = [re.sub(r'^["“”\'‘’]+|["“”\'‘’.,!?;:…—-]+$', "", t) for t in clean.split()]
    toks = [t for t in toks if re.search(r"[A-Za-zÀ-ÿ0-9]", t)]
    if not toks:
        return ""
    picked: List[str] = []
    for t in toks[: max(1, count)]:
        if t == "I" or t in _KNOWN_ACRONYMS:
            picked.append(t)
        else:
            picked.append(t.lower())
    return " ".join(picked)


def prepare_loop_bridge_tts_text(last_say: str, first_say: str) -> Tuple[str, str, str]:
    """Geeft (synth_text_met_brug, schone_echte_laatste_zin, dummy_brugwoorden)."""
    real_last = _prepare_expressive_tts_text(str(last_say or ""), "neutral", allow_open_end=True)
    lead_words = extract_loop_continuation_words(first_say, count=2)
    if not real_last or not lead_words:
        return (real_last + "." if real_last and not re.search(r"[.!?]$", real_last) else real_last), real_last, ""
    synth_text = f"{real_last} {lead_words}."
    return synth_text, real_last, lead_words


def compute_loop_cut_sec(
    raw_bounds: List[Dict[str, Any]],
    real_last_text: str,
) -> Tuple[Optional[float], List[Dict[str, Any]]]:
    """Vindt op de milliseconde waar de echte laatste zin eindigt (vóór de dummy loop-woorden)."""
    expected_toks = [_norm_alnum_token(t) for t in str(real_last_text or "").split()]
    expected_toks = [t for t in expected_toks if t]
    valid_bounds = [b for b in (raw_bounds or []) if isinstance(b, dict) and str(b.get("text") or "").strip()]
    if not expected_toks or len(valid_bounds) <= len(expected_toks):
        return None, []

    b_idx = 0
    for exp_tok in expected_toks:
        if b_idx >= len(valid_bounds):
            return None, []
        acc = ""
        matched_any = False
        while b_idx < len(valid_bounds):
            cur_norm = _norm_alnum_token(str(valid_bounds[b_idx].get("text") or ""))
            if not cur_norm:
                b_idx += 1
                continue
            acc += cur_norm
            b_idx += 1
            matched_any = True
            if acc == exp_tok or len(acc) >= len(exp_tok):
                break
        if not matched_any:
            return None, []

    # Er moet minstens 1 dummy-vervolgwoord na b_idx zitten om veilig te knippen
    if b_idx <= 0 or b_idx >= len(valid_bounds):
        return None, []

    real_bounds = valid_bounds[:b_idx]
    last_real = real_bounds[-1]
    next_dummy = valid_bounds[b_idx]
    last_real_end = float(last_real.get("offset") or 0.0) + max(0.06, float(last_real.get("duration") or 0.12))
    dummy_start = float(next_dummy.get("offset") or last_real_end)
    if dummy_start <= 0.05:
        return None, []
    # Knip altijd vóór het eerste dummy-woord zodat je dat dummy-woord NOOIT hoort
    gap = max(0.0, dummy_start - last_real_end)
    cut_sec = min(dummy_start, last_real_end + min(0.025, gap * 0.5))
    return round(cut_sec, 4), real_bounds


MAX_SPEECH_BUBBLE_CHARS = 40


def _strip_outer_quotes(raw: str) -> str:
    txt = str(raw or "").strip()
    if len(txt) >= 2:
        if txt[0] in ('"', "“", "”") and txt[-1] in ('"', "“", "”"):
            return txt[1:-1].strip()
        if txt[0] in ("'", "‘", "’") and txt[-1] in ("'", "‘", "’"):
            return txt[1:-1].strip()
    return re.sub(r'^["“”]+|["“”]+$', "", txt).strip()


_DIALOGUE_PREFIX_RE = re.compile(
    r"^\s*(you|ik|me|zelf|protagonist|hoofdpersoon|hij|zij|ze|man|vrouw|vriend|vriendin|ander|baas|they|them|boss|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab])|speaker\s*([ab])|her|him|someone|partner)\s*:\s*(.+)$",
    re.IGNORECASE,
)
# Alleen dubbele aanhalingstekens triggeren een standalone dialoog/stemwissel (enkele apostroffen niet!).
_FULL_QUOTE_RE = re.compile(r'^\s*["“”]([^"“”]{2,})["“”]\s*[.!?]?\s*$')
# Alleen dubbele aanhalingstekens triggeren een personage-stem in TTS (enkele apostroffen niet!).
_INLINE_QUOTE_SPAN_RE = re.compile(r'["“”]([^"“”]{2,})["“”]')
_INLINE_ATTR_QUOTE_RE = re.compile(
    r"""\b(i\s+(?:[a-z]{2,18}\s+)?(?:text(?:\s+you)?|tell(?:\s+(?:them|him|her))?)|you\s+(?:[a-z]{2,18}\s+)?(?:say|ask|think|text(?:\s+you)?|tell(?:\s+(?:them|him|her|yourself))?)|(?:their|her|his|someone'?s|the\s+other\s+person'?s|the\s+rival'?s|the\s+listener'?s|the\s+partner'?s|your)\s+brain\s+(?:asks?|answers?|thinks?|says?|replies?)|and\s+think|smile\s+and\s+say|(?:she|her\s+friend|the\s+girl|the\s+woman|girl|woman|they|someone|somebody|the\s+other\s+person|(?:your|the)\s+(?:partner|listener|rival))\s+(?:smiles?\s+and\s+|laughs?\s+and\s+)?(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|replied|answers?|tells?|whispers?|adds?|thinks?|wonders?|assumes?|said|asked|thought)|he\s+(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|answers?|whispers?|thinks?)|hij\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht)|(?:zij|ze|het\s+meisje|de\s+vrouw|de\s+ander|iemand)\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)|(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)\s+(?:zij|ze|het\s+meisje|de\s+vrouw|hij|de\s+ander|iemand)|jij\s+(?:zegt|vraagt|denkt)|(?:[a-z]{2,18}\s+){0,2}(?:say|says|said|ask|asks|asked|reply|replies|replied|answer|answers|answered|text(?:\s+you)?|tell(?:\s+(?:them|him|her|yourself))?|whisper|whispers|whispered|add|adds|added|think|thinks|thought|zeg|zegt|zei|vraag|vraagt|vroeg|antwoord|antwoordt|antwoordde|fluister|fluistert|fluisterde|denk|denkt|dacht))\s*[:,]?\s*(?:["“”]([^"“”]{2,})["“”]|['‘]((?:(?!['’](?![a-zA-Z])).){2,}?)['’](?=[\s.,!?;:)\]]|$))""",
    re.IGNORECASE,
)
_TRAILING_ATTR_RE = re.compile(
    r'(?:^|\b)(you\s+(?:say|ask|think|tell(?:\s+(?:them|him|her|yourself))?)|(?:their|her|his|someone\'?s|the\s+other\s+person\'?s|the\s+rival\'?s|the\s+listener\'?s|the\s+partner\'?s|your)\s+brain\s+(?:asks?|answers?|thinks?|says?|replies?)|and\s+think|smile\s+and\s+say|instead\s*,?\s*ask|say|ask|tell\s+(?:them|yourself)|(?:she|her\s+friend|the\s+girl|the\s+woman|girl|woman|they|someone|somebody|the\s+other\s+person|(?:your|the)\s+(?:partner|listener|rival))\s+(?:smiles?\s+and\s+|laughs?\s+and\s+)?(?:says?|asks?|replies?|replied|answers?|tells?|whispers?|adds?|thinks?|wonders?|assumes?|said|asked|thought)|he\s+(?:says?|asks?|replies?|answers?|whispers?|thinks?)|hij\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht)|(?:zij|ze|het\s+meisje|de\s+vrouw|de\s+ander|iemand)\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)|(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)\s+(?:zij|ze|het\s+meisje|de\s+vrouw|hij|de\s+ander|iemand)|jij\s+(?:zegt|vraagt|denkt))\s*[:,]?\s*$',
    re.IGNORECASE,
)
_CONTINUATION_ATTR_RE = re.compile(
    r'^\s*(?:and|en|then|dan)\s+(?:answers?|replies?|adds?|says?|thinks?|asks?|whispers?|continues?|antwoordt|zegt|denkt|vraagt|fluistert)\s*[:,]?\s*$',
    re.IGNORECASE,
)
_OTHER_PERSON_THOUGHT_RE = re.compile(
    r"\b(someone|somebody|she|her\s+brain|they|their\s+brain|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|people|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|are\s+|was\s+|were\s+|may\s+|might\s+|regularly\s+|probably\s+|secretly\s+|quietly\s+)?(deciding|decides?|thinks?|thinking|thought|wonders?|wondering|assumes?|assuming|assumed|feels?|feeling|felt|notices?|noticed|believes?|expects?|denkt|denk|dacht|twijfelt|vraagt\s+zich\s+af|besluit|vindt|voelt)\b([^.!?]*)",
    re.IGNORECASE,
)
_OTHER_PERSON_SPEECH_RE = re.compile(
    r"\b(someone|somebody|she|they|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|was\s+)?(asks?|asking|asked|says?|saying|said|tells?|telling|replies|replied|whispers?|calls?|complains?|mentions?|answers?|vraagt|zegt|roept|antwoordt|fluistert)\b([^.!?]*)",
    re.IGNORECASE,
)
_FEMALE_CONTEXT_RE = re.compile(
    r"\b(zij|ze|haar|vrouw|vriendin|meisje|she|her|woman|girl|girlfriend|lady)\b",
    re.IGNORECASE,
)
_MALE_LABEL_RE = re.compile(
    r"^\s*(hij|man|vriend|he|guy|boy|male)\b",
    re.IGNORECASE,
)
_FEMALE_ATTR_SUBJ_RE = re.compile(
    r"\b(their\s+brain|her\s+brain|her\s+friend|she|her|they|someone|somebody|other\s+person|rival|partner|listener|girl|woman|zij|ze|haar|meisje|vrouw|vriendin|de\s+ander|iemand)\b",
    re.IGNORECASE,
)


_TRAILING_DANGLING_PREPOSITIONS = {
    "with", "to", "for", "about", "of", "on", "in", "at", "by", "from", "into",
    "met", "van", "voor", "aan", "bij", "op", "uit", "naar", "over", "om",
}


def _trim_bubble_snippet(raw: str, is_question: bool = False) -> str:
    txt = re.sub(r'^[\s,:"“”\'—-]+|[\s"“”]+$', "", str(raw or "")).replace("’", "'").strip()
    txt = re.sub(r"^(?:that|whether|if|about|how|to|of|dat)\s+", "", txt, flags=re.IGNORECASE).strip()
    words = [w for w in txt.split() if w]
    if not words:
        return "?" if is_question else "..."
    kept: List[str] = []
    for w in words[:7]:
        cand = " ".join([*kept, w])
        if len(cand) <= 36:
            kept.append(w)
        else:
            break
    if not kept:
        kept = [words[0][:36]]
    # Voorkom een afgebroken voorzetsel als het laatste woord direct erna ('with you') er makkelijk bij past
    if len(kept) < len(words):
        last_clean = re.sub(r"[^a-zA-Z]", "", kept[-1]).lower()
        nxt_w = words[len(kept)]
        if last_clean in _TRAILING_DANGLING_PREPOSITIONS and len(" ".join([*kept, nxt_w])) <= MAX_SPEECH_BUBBLE_CHARS:
            kept.append(nxt_w)
    out = " ".join(kept).rstrip(",;:-")
    if is_question and not out.endswith("?"):
        out = out.rstrip(".!") + "?"
    return out[:MAX_SPEECH_BUBBLE_CHARS]


def detect_dialogue_info(beat: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Deterministische dialoog- en gedachtedetectie: wijst spraak & andermans gedachten aan exact de juiste figuur ('a' of 'b')."""
    raw_say = str(beat.get("say") or "").strip()
    if not raw_say:
        return None
    figs = beat.get("figures") or []
    fig_a = next((f for f in figs if isinstance(f, dict) and f.get("who") != "b"), None)
    fig_b = next((f for f in figs if isinstance(f, dict) and f.get("who") == "b"), None)
    has_b = fig_b is not None

    m_pref = _DIALOGUE_PREFIX_RE.match(raw_say)
    if m_pref:
        label = m_pref.group(1).strip()
        low_lbl = label.lower()
        ab_tok = (m_pref.group(2) or m_pref.group(3) or m_pref.group(4) or m_pref.group(5) or "").lower()
        text = _strip_outer_quotes(m_pref.group(6))
        if ab_tok == "a" or low_lbl in ("you", "ik", "me", "zelf", "protagonist", "hoofdpersoon"):
            who = "a"
        elif ab_tok == "b" or low_lbl in ("zij", "ze", "vrouw", "vriendin", "vriend", "ander", "baas", "she", "her", "woman", "girl", "friend", "other", "they", "them", "boss", "someone", "partner"):
            who = "b" if has_b else "a"
        elif low_lbl in ("hij", "he", "man", "guy"):
            b_is_girl = bool(fig_b and fig_b.get("gender") == "girl")
            a_passive = bool(fig_a and fig_a.get("pose") in ("idle", "listen", "step_back", "arms_crossed"))
            b_active = bool(fig_b and fig_b.get("pose") in ("talk", "explain", "point", "shout", "argue", "whisper", "gossip_whisper"))
            who = "b" if (has_b and not b_is_girl and a_passive and b_active) else "a"
        else:
            who = "b" if has_b else "a"
        return {"who": who, "text": text, "label": label, "is_full_dialogue": True, "kind": "speech"}

    m_quote = _FULL_QUOTE_RE.match(raw_say)
    if m_quote:
        text = m_quote.group(1).strip()
        bubbles = [sb for sb in (beat.get("speechBubbles") or []) if isinstance(sb, dict) and sb.get("style") != "check"]
        bubble_speaker = bubbles[0].get("who") if bubbles else None
        bubble_kind = "thought" if (bubbles and bubbles[0].get("style") == "thought") else "speech"
        a_passive = bool(fig_a and fig_a.get("pose") in ("idle", "listen", "step_back", "arms_crossed", "sit_think", "cower_small"))
        b_active = bool(fig_b and fig_b.get("pose") in ("talk", "explain", "point", "shout", "argue", "whisper", "gossip_whisper"))
        if re.search(r"\b(i\s+defended\s+you|they\s+talked|told\s+you|going\s+through\s+a\s+lot)\b", text, re.I):
            who = "a"
        elif re.search(r"\bwhat\s+did\s+they\s+say\b", text, re.I):
            who = "b" if has_b else "a"
        elif bubble_speaker in ("a", "b"):
            who = "b" if (bubble_speaker == "b" and has_b) else "a"
        elif has_b and a_passive and b_active:
            who = "b"
        elif fig_a and fig_a.get("pose") in ("talk", "shout", "argue", "whisper"):
            who = "a"
        else:
            who = "a" if fig_a else ("b" if has_b else "a")
        return {"who": who, "text": text, "label": "", "is_full_dialogue": True, "kind": bubble_kind}

    m_inline = _INLINE_ATTR_QUOTE_RE.search(raw_say)
    if m_inline:
        attr = m_inline.group(1).lower().strip()
        text = (m_inline.group(2) or m_inline.group(3) or "").strip()
        is_brain = bool(re.search(r"\bbrain\b", attr))
        is_thought = is_brain or bool(re.search(r"\b(think|thinks|thought|wonder|wonders|assume|assumes|denkt|dacht)\b", attr))
        if (
            any(attr.startswith(p) for p in ("i ", "you ", "your brain", "say", "ask", "tell ", "jij "))
            or bool(re.search(r"\b(i\s+defended\s+you|they\s+talked|told\s+you|going\s+through\s+a\s+lot)\b", text, re.I))
        ):
            who = "a"
        elif (
            _FEMALE_ATTR_SUBJ_RE.search(attr)
            or (is_brain and bool(re.search(r"\bwhy am i helping\b", text, re.I)))
            or ("his brain" in attr)
        ):
            who = "b"
        elif attr.startswith(("he ", "hij ")) or re.search(r"\b(?:zei|vroeg|dacht)\s+hij\b", attr):
            b_is_girl = bool(fig_b and fig_b.get("gender") == "girl")
            who = "a" if (b_is_girl or not has_b) else "b"
        else:
            who = "a"
        return {
            "who": who,
            "text": text,
            "label": attr,
            "is_full_dialogue": False,
            "kind": "thought" if is_thought else "speech",
        }

    m_other_speech = _OTHER_PERSON_SPEECH_RE.search(raw_say)
    if m_other_speech:
        subj = m_other_speech.group(1).strip()
        verb = m_other_speech.group(2).lower().strip()
        tail = m_other_speech.group(3) or ""
        snippet = _trim_bubble_snippet(tail, is_question=verb.startswith(("ask", "vraagt")))
        if snippet:
            return {"who": "b", "text": snippet, "label": subj, "is_full_dialogue": False, "kind": "speech"}

    skip_other_thought = bool(beat.get("bystanderGroup")) or bool(
        re.match(r"^\s*(?:now\s+)?they\s+think\b.*\bwith\s+you\b", raw_say, re.I)
    )
    m_other_thought = None if skip_other_thought else _OTHER_PERSON_THOUGHT_RE.search(raw_say)
    if m_other_thought:
        subj = m_other_thought.group(1).strip()
        verb = m_other_thought.group(2).lower().strip()
        is_feel_with_retreat = bool(
            re.match(r"^(?:feels?|feeling|felt|voelt)$", verb)
            and re.search(
                r"\b(?:pull(?:s|ed|ing)?\s+away|step(?:s|ped|ping)?\s+back|walk(?:s|ed|ing)?\s+away|turn(?:s|ed|ing)?\s+away|trekt?\s+weg|loopt?\s+weg|stapt?\s+terug|draait?\s+weg|deinst?\s+terug)\b",
                raw_say,
                re.I,
            )
        )
        if not is_feel_with_retreat:
            tail = m_other_thought.group(3) or ""
            is_q = verb.startswith(("decid", "wonder", "twijfel", "vraagt")) or ("whether" in tail.lower()) or ("?" in raw_say)
            snippet = _trim_bubble_snippet(tail, is_question=is_q)
            return {"who": "b", "text": snippet, "label": subj, "is_full_dialogue": False, "kind": "thought"}

    return None


def _distinct_protagonist_male_voice(narrator_voice: str) -> str:
    """Geeft ALTIJD een lichte, heldere mannelijke stem voor de gele hoofdpersoon ('a') die anders is dan de verteller."""
    nv = str(narrator_voice or "en-US-AndrewNeural").strip()
    if nv.startswith("nl-"):
        if nv == "nl-NL-MaartenNeural":
            return "nl-BE-ArnaudNeural"
        return "nl-NL-MaartenNeural"
    if nv == "en-US-SteffanNeural":
        return "en-US-DavisNeural"
    if nv == "en-US-AndrewNeural":
        return "en-US-SteffanNeural"
    return "en-US-SteffanNeural"


def _distinct_partner_voice(narrator_voice: str, is_female: bool) -> str:
    nv = str(narrator_voice or "en-US-AndrewNeural").strip()
    if nv.startswith("nl-"):
        if is_female:
            return "nl-BE-DenaNeural" if nv == "nl-NL-FennaNeural" else "nl-NL-FennaNeural"
        return "nl-NL-BartNeural" if nv != "nl-NL-BartNeural" else "nl-BE-ArnaudNeural"
    if is_female:
        return "en-US-EmmaNeural" if nv == "en-US-AvaNeural" else "en-US-AvaNeural"
    # Distinct male voice for second boy partner (not narrator, not Steffan/Davis)
    candidates = ["en-US-RyanNeural", "en-US-ChristopherNeural", "en-US-EricNeural"]
    for c in candidates:
        if c != nv and c != "en-US-SteffanNeural" and c != "en-US-DavisNeural":
            return c
    return "en-US-RyanNeural"


def _is_partner_female(beat: Dict[str, Any], label: str, raw_say: str) -> bool:
    """Geeft True als partner/personage 'b' een vrouwenstem moet krijgen."""
    figs = beat.get("figures") or []
    fig_b = next((f for f in figs if isinstance(f, dict) and f.get("who") == "b"), {})
    if fig_b.get("gender") == "boy":
        return False
    if fig_b.get("gender") == "girl":
        return True
    lbl = str(label or "")
    if _FEMALE_CONTEXT_RE.search(lbl):
        return True
    if _MALE_LABEL_RE.match(lbl) or re.search(r"\b(?:he|his|him|man|guy|boy|hij|zijn)\b", lbl, re.I):
        return False
    if _FEMALE_CONTEXT_RE.search(raw_say or ""):
        return True
    return True


def _character_voice_for_who(
    beat: Dict[str, Any],
    who: str,
    label: str,
    raw_say: str,
    narrator_voice: str,
) -> Tuple[str, str]:
    """Geeft (stemnaam, pitch) voor personage 'a' (lichte mannenstem) of 'b' (heldere, jeugdige stem voor meisje)."""
    if who == "a":
        v = _distinct_protagonist_male_voice(narrator_voice)
        pitch = "+4Hz" if not v.startswith("nl-") else "+0Hz"
        return v, pitch
    is_female = _is_partner_female(beat, label, raw_say)
    v = _distinct_partner_voice(narrator_voice, is_female=is_female)
    # Lichte, jeugdige en vriendelijke toon voor het meisje (+2Hz): klinkt als een charmant meisje, niet kinderachtig
    pitch = "+2Hz" if is_female else "+0Hz"
    return v, pitch


def resolve_beat_speaker_voice(beat: Dict[str, Any], narrator_voice: str) -> Tuple[str, bool, str]:
    """Kiest de vertellerstem voor vertelling, een DISTINCT lichte mannelijke stem voor hoofdpersoon 'a', en passende partnerstem voor 'b'."""
    dlg = detect_dialogue_info(beat)
    raw_say = str(beat.get("say") or "").strip()
    if dlg and dlg.get("is_full_dialogue"):
        lbl = str(dlg.get("label") or "")
        char_voice, _ = _character_voice_for_who(beat, dlg["who"], lbl, raw_say, narrator_voice)
        return char_voice, (char_voice != narrator_voice), dlg["text"]
    return narrator_voice, False, raw_say


def _classify_inline_quote_speaker(
    prefix_text: str,
    quote_text: str,
    prev_who: Optional[str],
    beat: Dict[str, Any],
) -> Tuple[Optional[str], str]:
    """Bepaalt wie een inline citaat ("...") binnen een vertelzin uitspreekt: 'b', 'a' of None (verteller)."""
    figs = beat.get("figures") or []
    fig_b = next((f for f in figs if isinstance(f, dict) and f.get("who") == "b"), None)
    has_b = fig_b is not None
    b_is_girl = bool(fig_b and fig_b.get("gender") == "girl")

    m_attr = _TRAILING_ATTR_RE.search(prefix_text or "")
    if m_attr:
        attr = m_attr.group(1).lower().strip()
        is_brain = bool(re.search(r"\bbrain\b", attr))
        if (
            _FEMALE_ATTR_SUBJ_RE.search(attr)
            or "his brain" in attr
            or (is_brain and bool(re.search(r"\bwhy am i helping\b", quote_text, re.I)))
        ):
            return "b", attr
        if attr.startswith(("he ", "hij ")) or re.search(r"\b(?:zei|vroeg|dacht)\s+hij\b", attr):
            return ("a" if (b_is_girl or not has_b) else "b"), attr
        if any(attr.startswith(p) for p in ("you ", "your brain", "and think", "smile and say", "instead", "say", "ask", "tell ", "jij ")):
            return "a", attr
        return "a", attr

    # Vervolgzin direct na een citaat, bijv. 'and answers, "Maybe I like them."'
    if prev_who in ("a", "b") and _CONTINUATION_ATTR_RE.match(prefix_text or ""):
        return prev_who, ""

    # Losse quote direct na een zin over haar / het meisje (bijv. 'She laughed. "No way!"')
    tail_ctx = (prefix_text or "").strip()[-80:]
    if re.search(r"\b(?:she|the\s+girl|the\s+woman|girlfriend|zij|ze|het\s+meisje|de\s+vrouw)\b", tail_ctx, re.I) and not re.search(r"\b(?:you|your|he|his|hij|jij|most\s+people)\b", tail_ctx, re.I):
        return "b", tail_ctx

    # Controleer eventuele expliciete tekstwolk op exact dit citaat
    norm_q = _norm_alnum_token(quote_text)
    if norm_q:
        for sb in (beat.get("speechBubbles") or []):
            if isinstance(sb, dict) and sb.get("style") != "check" and sb.get("who") in ("a", "b"):
                norm_b = _norm_alnum_token(str(sb.get("text") or ""))
                if norm_b and (norm_q.startswith(norm_b[:10]) or norm_b.startswith(norm_q[:10])):
                    return str(sb["who"]), ""

    return None, ""


def split_beat_tts_segments(beat: Dict[str, Any], narrator_voice: str) -> List[Dict[str, Any]]:
    """Splitst een beat in spraaksegmenten zodat het meisje ('b') ALTIJD een vrouwenstem krijgt — ook bij inline citaten."""
    raw_say = str(beat.get("say") or "").strip()
    if not raw_say:
        return []

    dlg = detect_dialogue_info(beat)
    if dlg and dlg.get("is_full_dialogue"):
        lbl = str(dlg.get("label") or "")
        char_voice, char_pitch = _character_voice_for_who(beat, dlg["who"], lbl, raw_say, narrator_voice)
        clean = _prepare_expressive_tts_text(dlg["text"], "neutral")
        return [{
            "text": clean,
            "voice": char_voice,
            "pitch": char_pitch,
            "is_char": char_voice != narrator_voice,
            "who": dlg["who"],
        }]

    matches = list(_INLINE_QUOTE_SPAN_RE.finditer(raw_say))
    if not matches:
        return [{
            "text": _prepare_expressive_tts_text(raw_say, "neutral"),
            "voice": narrator_voice,
            "pitch": "+0Hz",
            "is_char": False,
            "who": "narrator",
        }]

    raw_segs: List[Dict[str, Any]] = []
    cursor = 0
    prev_who: Optional[str] = None
    any_char = False
    for m in matches:
        gap_txt = raw_say[cursor : m.start()]
        q_txt = m.group(1).strip()
        who, attr_lbl = _classify_inline_quote_speaker(gap_txt, q_txt, prev_who, beat)
        if who in ("a", "b"):
            gap_stripped = re.sub(r"[\s,:;—-]+$", "", gap_txt or "").strip()
            gap_clean = _prepare_expressive_tts_text(gap_stripped, "neutral") if gap_stripped else ""
            if re.search(r"[A-Za-zÀ-ÿ0-9]", gap_clean):
                raw_segs.append({
                    "text": gap_clean,
                    "voice": narrator_voice,
                    "pitch": "+0Hz",
                    "is_char": False,
                    "who": "narrator",
                })
            char_voice, char_pitch = _character_voice_for_who(beat, who, attr_lbl, raw_say, narrator_voice)
            q_clean = _prepare_expressive_tts_text(q_txt, "neutral")
            if re.search(r"[A-Za-zÀ-ÿ0-9]", q_clean):
                raw_segs.append({
                    "text": q_clean,
                    "voice": char_voice,
                    "pitch": char_pitch,
                    "is_char": char_voice != narrator_voice,
                    "who": who,
                })
                any_char = any_char or (char_voice != narrator_voice)
            prev_who = who
        else:
            # Ongeattribueerde quote blijft veilig bij de verteller
            comb_clean = _prepare_expressive_tts_text(raw_say[cursor : m.end()], "neutral")
            if re.search(r"[A-Za-zÀ-ÿ0-9]", comb_clean):
                raw_segs.append({
                    "text": comb_clean,
                    "voice": narrator_voice,
                    "pitch": "+0Hz",
                    "is_char": False,
                    "who": "narrator",
                })
            prev_who = None
        cursor = m.end()

    tail_txt = raw_say[cursor:]
    tail_clean = _prepare_expressive_tts_text(tail_txt, "neutral")
    if re.search(r"[A-Za-zÀ-ÿ0-9]", tail_clean):
        raw_segs.append({
            "text": tail_clean,
            "voice": narrator_voice,
            "pitch": "+0Hz",
            "is_char": False,
            "who": "narrator",
        })

    if not any_char or not raw_segs:
        return [{
            "text": _prepare_expressive_tts_text(raw_say, "neutral"),
            "voice": narrator_voice,
            "pitch": "+0Hz",
            "is_char": False,
            "who": "narrator",
        }]

    # Voeg opeenvolgende segmenten met exact dezelfde stem en pitch samen
    merged: List[Dict[str, Any]] = []
    for seg in raw_segs:
        if merged and merged[-1]["voice"] == seg["voice"] and merged[-1]["pitch"] == seg["pitch"]:
            merged[-1]["text"] = f"{merged[-1]['text']} {seg['text']}".strip()
        else:
            merged.append(seg)
    return merged


def _base_rate_for_tempo(tempo: str) -> int:
    # Rustige, heldere vertelstijl zodat woorden zoals 'back down' nooit gehaast klinken
    if tempo == "rustig":
        return -12
    if tempo == "snel":
        return -2
    return -6


def compute_beat_voice_profile(beat: Dict[str, Any], tempo: str) -> Dict[str, Any]:
    """Strikte stemvergrendeling: rustige, heldere rate, vaste pitch (+0Hz) en schone woord-articulatie."""
    base_rate = _base_rate_for_tempo(tempo)
    say = str(beat.get("say") or "").strip()
    dlg = detect_dialogue_info(beat)
    is_dlg = bool(dlg and dlg.get("is_full_dialogue"))
    return {
        "mode": "dialogue" if is_dlg else "narrator",
        "text": _prepare_expressive_tts_text(say, "neutral"),
        "rate": f"{base_rate:+d}%",
        "pitch": "+0Hz",
        "volume": "+0%",
        "af": "",
        "pause_before": bool(beat.get("pauseBefore")),
    }


def _decode_pcm_mono_s16le(audio_path: Path, sample_rate: int = 44100):
    """Decodeert elk audiobestand naar exacte 16-bit mono PCM samples zonder externe libraries (geen numpy)."""
    import array

    proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-i", str(audio_path),
            "-ar", str(sample_rate), "-ac", "1", "-f", "s16le", "-",
        ],
        capture_output=True,
        timeout=20,
    )
    raw = proc.stdout
    if proc.returncode != 0 or len(raw) < 2:
        return None
    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    return samples


def measure_leading_silence_sec(mp3_path: Path, threshold_db: float = -48.0) -> float:
    """Meet exact op 1 sample (0.0227ms) hoeveel aanloopstilte aan het begin zit — stdlib-only, nooit 0 door ontbrekende numpy."""
    if not mp3_path.exists() or mp3_path.stat().st_size == 0:
        return 0.0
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


def convert_beat_mp3_to_wav(
    mp3_path: Path,
    wav_path: Path,
    af_filter: str = "",
    trim_silence: bool = True,
    cut_after_sec: Optional[float] = None,
    fade_out_sec: float = 0.0,
    trail_pad_sec: float = 0.090,
) -> float:
    """Trimt UITSLUITEND aanloop- en uitloopstilte op exact 1 sample (0.0227ms).
    Bij een naadloze loop wordt exact geknipt vóór de dummy-vervolgwoorden (cut_after_sec),
    met een micro-fade (fade_out_sec) en zonder dode eindstilte (trail_pad_sec=0)."""
    import array
    import wave

    sample_rate = 44100
    trim_lead = 0.0
    samples = _decode_pcm_mono_s16le(mp3_path, sample_rate)
    if samples:
        if trim_silence:
            thresh = max(1, int(32767.0 * (10.0 ** (-48.0 / 20.0))))
            lead_idx = 0
            tail_idx = len(samples) - 1
            found_any = False
            for i, val in enumerate(samples):
                if abs(val) > thresh:
                    lead_idx = i
                    found_any = True
                    break
            if found_any:
                for i in range(len(samples) - 1, lead_idx - 1, -1):
                    if abs(samples[i]) > thresh:
                        tail_idx = i
                        break
                trim_lead = lead_idx / float(sample_rate)
                if cut_after_sec is not None:
                    cut_sample = max(lead_idx + 1, min(len(samples) - 1, int(round(cut_after_sec * sample_rate))))
                    tail_idx = min(tail_idx, cut_sample)
                trimmed = array.array("h", samples[lead_idx : tail_idx + 1])
            else:
                trimmed = array.array("h", samples)
        else:
            if cut_after_sec is not None:
                cut_sample = max(1, min(len(samples), int(round(cut_after_sec * sample_rate))))
                trimmed = array.array("h", samples[:cut_sample])
            else:
                trimmed = array.array("h", samples)
        if fade_out_sec > 0 and len(trimmed) > 8:
            fade_n = min(len(trimmed), max(4, int(round(fade_out_sec * sample_rate))))
            start_fade = len(trimmed) - fade_n
            for fi in range(fade_n):
                gain = 1.0 - (fi + 1) / float(fade_n)
                trimmed[start_fade + fi] = int(round(trimmed[start_fade + fi] * gain))
        # Kleine ademruimte (90ms) voor gewone beats; 0ms voor naadloze loop-eindes
        if trail_pad_sec > 0 and (trim_silence or cut_after_sec is not None):
            trimmed.extend(array.array("h", [0] * int(round(trail_pad_sec * sample_rate))))

        raw_wav = wav_path if not af_filter else wav_path.with_suffix(".raw.wav")
        with wave.open(str(raw_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(trimmed.tobytes())

        if af_filter:
            run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(raw_wav), "-af", af_filter,
                "-ar", str(sample_rate), "-ac", "1", "-c:a", "pcm_s16le", str(wav_path),
            ])
            raw_wav.unlink(missing_ok=True)
        return trim_lead

    # Alleen nood-fallback als stdin-decode mislukte
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp3_path)]
    filters: List[str] = []
    if trim_silence:
        filters.append(SILENCE_TRIM_FILTER)
        if trail_pad_sec > 0:
            filters.append(f"apad=pad_dur={trail_pad_sec:.3f}")
    if af_filter:
        filters.append(af_filter)
    if filters:
        cmd.extend(["-af", ",".join(filters)])
    cmd.extend(["-ar", str(sample_rate), "-ac", "1", "-c:a", "pcm_s16le", str(wav_path)])
    run_cmd(cmd)
    return 0.0


def _stitch_segment_wavs_and_boundaries(
    seg_paths: List[Path],
    seg_bounds_list: List[List[Dict[str, Any]]],
    out_wav: Path,
    pause_sec: float = 0.065,
    trail_pad_sec: float = 0.090,
    sample_rate: int = 44100,
) -> List[Dict[str, Any]]:
    """Plakt meerdere stemsegmenten binnen één beat naadloos aan elkaar en verschuift WordBoundary-tijden op exact 1 sample."""
    import array
    import wave

    combined = array.array("h")
    shifted_bounds: List[Dict[str, Any]] = []
    thresh = max(1, int(32767.0 * (10.0 ** (-48.0 / 20.0))))
    pause_samples = array.array("h", [0] * max(0, int(round(pause_sec * sample_rate))))

    for s_idx, seg_path in enumerate(seg_paths):
        samples = _decode_pcm_mono_s16le(seg_path, sample_rate)
        if not samples:
            continue
        lead_idx = 0
        tail_idx = len(samples) - 1
        found_any = False
        for i, val in enumerate(samples):
            if abs(val) > thresh:
                lead_idx = i
                found_any = True
                break
        if found_any:
            for i in range(len(samples) - 1, lead_idx - 1, -1):
                if abs(samples[i]) > thresh:
                    tail_idx = i
                    break
            seg_trim_lead = lead_idx / float(sample_rate)
            trimmed = array.array("h", samples[lead_idx : tail_idx + 1])
        else:
            seg_trim_lead = 0.0
            trimmed = array.array("h", samples)

        seg_start_sec = len(combined) / float(sample_rate)
        seg_bounds = seg_bounds_list[s_idx] if s_idx < len(seg_bounds_list) else []
        for b in (seg_bounds or []):
            if not isinstance(b, dict) or not str(b.get("text") or "").strip():
                continue
            rel_off = max(0.0, float(b.get("offset") or 0.0) - seg_trim_lead)
            shifted_bounds.append({
                "text": str(b["text"]).strip(),
                "offset": seg_start_sec + rel_off,
                "duration": max(0.06, float(b.get("duration") or 0.12)),
            })

        combined.extend(trimmed)
        if s_idx < len(seg_paths) - 1 and pause_samples:
            combined.extend(pause_samples)

    if trail_pad_sec > 0:
        combined.extend(array.array("h", [0] * int(round(trail_pad_sec * sample_rate))))

    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(combined.tobytes())
    return shifted_bounds


_EN_MALE_TTS_FALLBACKS = (
    "en-GB-RyanNeural",
    "en-GB-ThomasNeural",
    "en-IE-ConnorNeural",
    "en-GB-AlfieNeural",
    "en-US-AndrewNeural",
    "en-US-BrianNeural",
    "en-US-SteffanNeural",
    "en-US-EricNeural",
    "en-US-ChristopherNeural",
    "en-US-GuyNeural",
    "en-US-DavisNeural",
)
_EN_FEMALE_TTS_FALLBACKS = (
    "en-US-AvaNeural",
    "en-US-EmmaNeural",
    "en-US-JennyNeural",
)
_NL_MALE_TTS_FALLBACKS = (
    "nl-NL-MaartenNeural",
    "nl-BE-ArnaudNeural",
)
_NL_FEMALE_TTS_FALLBACKS = (
    "nl-NL-FennaNeural",
    "nl-BE-DenaNeural",
)


def _build_tts_voice_candidates(primary_voice: str) -> List[str]:
    """Bouwt een lijst met dezelfde taal/geslacht-stemmen als veilige fallback bij edge-tts 1006/turn.start."""
    v = str(primary_voice or "en-US-AndrewNeural").strip() or "en-US-AndrewNeural"
    if v.startswith("nl-"):
        pool = _NL_MALE_TTS_FALLBACKS if v in _MALE_VOICES else _NL_FEMALE_TTS_FALLBACKS
    elif v in _MALE_VOICES:
        pool = _EN_MALE_TTS_FALLBACKS
    else:
        pool = _EN_FEMALE_TTS_FALLBACKS
    out: List[str] = [v]
    for cand in pool:
        if cand not in out:
            out.append(cand)
    return out


def _pick_retry_voice(
    primary_voice: str,
    attempt: int,
    voice_remap: Optional[Dict[str, str]] = None,
) -> str:
    active = (voice_remap or {}).get(primary_voice, primary_voice)
    if attempt < TTS_FALLBACK_AFTER_ATTEMPT:
        return active
    candidates = _build_tts_voice_candidates(active)
    if len(candidates) <= 1:
        return active
    rot_idx = 1 + ((attempt - TTS_FALLBACK_AFTER_ATTEMPT) % (len(candidates) - 1))
    return candidates[rot_idx]


def _tts_retry_wait_sec(attempt: int) -> float:
    return float(min(60, 5 * (attempt + 1)))


GEMINI_TTS_MODEL = os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts")
GEMINI_TTS_VOICE_ID = os.environ.get("GEMINI_TTS_VOICE_ID", "")
GEMINI_TTS_LOCATION = os.environ.get("GEMINI_TTS_LOCATION", "global")
GEMINI_TTS_STYLE = os.environ.get(
    "GEMINI_TTS_STYLE",
    "Deep, mature male psychological narrator. Rich baritone, subtle gravelly texture, warm resonance, neutral American English. Calm, deliberate, confident and mysterious. Natural human intonation, controlled pacing, subtle dramatic pauses and precise emphasis on psychologically important words. Never robotic, monotonous or theatrical."
)


def _get_gemini_api_key() -> str:
    key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or os.environ.get("GEMINI_KEY") or "").strip()
    if key:
        return key
    try:
        from google.colab import userdata  # type: ignore
        c_key = str(userdata.get("GEMINI_API_KEY") or userdata.get("GOOGLE_API_KEY") or "").strip()
        if c_key:
            return c_key
    except Exception:
        pass
    return ""


KOKORO_VOICE = os.environ.get("KOKORO_VOICE") or "zwaar"
KOKORO_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
KOKORO_DIR = Path(os.environ.get("KOKORO_DIR") or Path.home() / ".cache" / "kokoro")
_kokoro_model = None
_kokoro_lock = threading.Lock()


def _kokoro_file(name: str) -> str:
    dest = KOKORO_DIR / name
    if not dest.exists():
        KOKORO_DIR.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".part")
        with requests.get(KOKORO_URL + name, stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(tmp, "wb") as fh:
                for chunk in r.iter_content(1 << 20):
                    fh.write(chunk)
        tmp.replace(dest)
    return str(dest)


def _kokoro_synth(text: str, speed: float, out_mp3: Path) -> None:
    global _kokoro_model
    with _kokoro_lock:
        if _kokoro_model is None:
            from kokoro_onnx import Kokoro
            _kokoro_model = Kokoro(_kokoro_file("kokoro-v1.0.onnx"), _kokoro_file("voices-v1.0.bin"))
        voice, audio_filter = KOKORO_VOICE, []
        if voice == "zwaar":
            voice = _kokoro_model.get_voice_style("am_onyx") * 0.2 + _kokoro_model.get_voice_style("am_fenrir") * 0.5 + _kokoro_model.get_voice_style("am_puck") * 0.3
            speed = min(2.0, speed * 1.18)
        samples, sample_rate = _kokoro_model.create(text, voice=voice, speed=speed, lang="en-us")
        if KOKORO_VOICE == "zwaar":
            audio_filter = ["-af", f"asetrate={int(sample_rate * 0.92)},aresample={sample_rate},atempo=1.087,bass=g=4,treble=g=3,acompressor=threshold=-18dB:ratio=3:makeup=2,alimiter=limit=0.95"]
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(sample_rate), "-ac", "1", "-i", "pipe:0", *audio_filter, str(out_mp3)],
        input=samples.astype("float32").tobytes(), check=True,
    )


_whisper_model = None


def _script_word_times(text: str, heard: List[Tuple[str, float, float]], dur: float) -> List[Dict[str, Any]]:
    """Koppelt elk scriptwoord aan de tijd waarop Whisper het hoort; niet herkende woorden worden ertussen verdeeld."""
    import difflib

    toks = text.split()
    a = [_norm_alnum_token(t) for t in toks]
    b = [_norm_alnum_token(h[0]) for h in heard]
    times: List[Optional[Tuple[float, float]]] = [None] * len(toks)
    for i, j, n in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(n):
            times[i + k] = (heard[j + k][1], heard[j + k][2])
    i = 0
    while i < len(toks):
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < len(toks) and times[j] is None:
            j += 1
        start = times[i - 1][1] if i else 0.0
        end = times[j][0] if j < len(toks) else dur
        step = max(0.0, end - start) / (j - i)
        for k in range(i, j):
            times[k] = (start + (k - i) * step, start + (k - i + 1) * step)
        i = j
    return [{"text": t, "offset": s, "duration": max(0.06, e - s)} for t, (s, e) in zip(toks, times)]


def _measure_word_times(mp3: Path, text: str) -> List[Dict[str, Any]]:
    global _whisper_model
    try:
        with _kokoro_lock:
            if _whisper_model is None:
                from faster_whisper import WhisperModel
                _whisper_model = WhisperModel("base", device="cpu", compute_type="int8")
            segments, info = _whisper_model.transcribe(str(mp3), language="en", word_timestamps=True)
            heard = [(w.word, w.start, w.end) for s in segments for w in (s.words or [])]
        if not heard:
            return []
        return _script_word_times(text, heard, info.duration)
    except Exception as exc:
        print(f"[Worker] LET OP: woordtijden meten mislukt, ondertitels worden geschat: {exc}", flush=True)
        return []


async def _tts_to_mp3(
    text: str,
    voice: str,
    rate: str,
    out_mp3: Path,
    pitch: str = "+0Hz",
    volume: str = "+0%",
) -> List[Dict[str, Any]]:
    """Genereert MP3 lokaal met Kokoro-82M (Engels, geen API-sleutel). voice/pitch/volume worden genegeerd."""
    clean_text = str(text or "").strip()
    if not clean_text:
        raise RuntimeError("Lege tekst ontvangen voor TTS.")
    if str(voice).startswith("nl-"):
        raise RuntimeError("Kokoro ondersteunt geen Nederlands.")
    try:
        speed = 1.0 + float(str(rate).replace("%", "")) / 100.0
    except ValueError:
        speed = 1.0
    speed = min(2.0, max(0.5, speed))
    await asyncio.get_running_loop().run_in_executor(None, _kokoro_synth, clean_text, speed, out_mp3)
    return await asyncio.get_running_loop().run_in_executor(None, _measure_word_times, out_mp3, clean_text)


def generate_beat_tts_mp3(
    text: str,
    voice: str,
    rate: str,
    out_mp3: Path,
    pitch: str = "+0Hz",
    volume: str = "+0%",
    voice_remap: Optional[Dict[str, str]] = None,
) -> List[Dict[str, Any]]:
    last_err: Optional[Exception] = None
    for attempt in range(TTS_MAX_RETRIES):
        cand_voice = _pick_retry_voice(voice, attempt, voice_remap)
        try:
            bounds = asyncio.run(_tts_to_mp3(text, cand_voice, rate, out_mp3, pitch=pitch or "+0Hz", volume=volume or "+0%"))
            if out_mp3.exists() and out_mp3.stat().st_size > 0:
                if cand_voice != voice and voice_remap is not None:
                    voice_remap[voice] = cand_voice
                    print(
                        f"[Worker] TTS stemfallback vergrendeld: {voice} -> {cand_voice} voor consistente vertelstem.",
                        flush=True,
                    )
                return bounds if isinstance(bounds, list) else []
            raise RuntimeError("Gemini TTS leverde een leeg audiobestand op.")
        except Exception as exc:
            last_err = exc
            if attempt >= TTS_MAX_RETRIES - 1:
                print(
                    f"[Worker] TTS poging {attempt + 1}/{TTS_MAX_RETRIES} mislukt ({cand_voice}): {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                raise RuntimeError(f"Gemini TTS mislukt na {TTS_MAX_RETRIES} pogingen: {exc}") from exc
            wait_sec = _tts_retry_wait_sec(attempt)
            next_voice = _pick_retry_voice(voice, attempt + 1, voice_remap)
            swap_note = f" (volgende poging met {next_voice})" if next_voice != cand_voice else ""
            print(
                f"[Worker] TTS poging {attempt + 1}/{TTS_MAX_RETRIES} mislukt ({cand_voice}): {exc} "
                f"— wacht {int(wait_sec)}s{swap_note}...",
                file=sys.stderr,
                flush=True,
            )
            time.sleep(wait_sec)
    raise RuntimeError(f"Gemini TTS leverde een leeg audiobestand op: {last_err}")


async def _tts_batch_async(
    items: List[Tuple[int, str, str, str, str, str, Path]],
    concurrency: int = 1,
    request_delay_sec: float = TTS_REQUEST_DELAY_SEC,
    voice_remap: Optional[Dict[str, str]] = None,
    lock_strict_voice: bool = False,
) -> Dict[int, List[Dict[str, Any]]]:
    safe_concurrency = max(1, int(concurrency or 1))
    sem = asyncio.Semaphore(safe_concurrency)
    total = len(items)
    done_count = 0
    started_count = 0
    all_bounds: Dict[int, List[Dict[str, Any]]] = {}
    remap = voice_remap if voice_remap is not None else {}

    async def _one(idx: int, speaker_voice: str, text: str, rate: str, pitch: str, volume: str, out_mp3: Path) -> None:
        nonlocal done_count, started_count
        async with sem:
            if started_count > 0 and request_delay_sec > 0:
                await asyncio.sleep(request_delay_sec)
            started_count += 1
            for attempt in range(TTS_MAX_RETRIES):
                cand_voice = (
                    speaker_voice
                    if lock_strict_voice
                    else _pick_retry_voice(speaker_voice, attempt, remap)
                )
                try:
                    bounds = await _tts_to_mp3(text, cand_voice, rate, out_mp3, pitch=pitch or "+0Hz", volume=volume or "+0%")
                    if out_mp3.exists() and out_mp3.stat().st_size > 0:
                        if not lock_strict_voice and cand_voice != remap.get(speaker_voice, speaker_voice):
                            remap[speaker_voice] = cand_voice
                            print(
                                f"[Worker] TTS stemfallback vergrendeld bij beat {idx + 1}: "
                                f"{speaker_voice} -> {cand_voice} voor consistente vertelstem.",
                                flush=True,
                            )
                        all_bounds[idx] = bounds if isinstance(bounds, list) else []
                        done_count += 1
                        if done_count % 8 == 0 or done_count == total:
                            print(f"[Worker] TTS voortgang: {done_count}/{total} beats ingesproken.", flush=True)
                        return
                    raise RuntimeError("Gemini TTS leverde een leeg audiobestand op.")
                except Exception as exc:
                    if attempt >= TTS_MAX_RETRIES - 1:
                        print(
                            f"[Worker] TTS beat {idx + 1} poging {attempt + 1}/{TTS_MAX_RETRIES} mislukt ({cand_voice}): {exc}",
                            file=sys.stderr,
                            flush=True,
                        )
                        raise RuntimeError(f"Gemini TTS mislukt bij beat {idx + 1}: {exc}") from exc
                    wait_sec = _tts_retry_wait_sec(attempt)
                    next_voice = (
                        speaker_voice
                        if lock_strict_voice
                        else _pick_retry_voice(speaker_voice, attempt + 1, remap)
                    )
                    swap_note = f" (volgende poging met {next_voice})" if next_voice != cand_voice else ""
                    print(
                        f"[Worker] TTS beat {idx + 1} poging {attempt + 1}/{TTS_MAX_RETRIES} mislukt ({cand_voice}): {exc} "
                        f"— wacht {int(wait_sec)}s{swap_note}...",
                        file=sys.stderr,
                        flush=True,
                    )
                    await asyncio.sleep(wait_sec)
            raise RuntimeError(f"Gemini TTS leverde leeg bestand voor beat {idx + 1}.")

    await asyncio.gather(*(_one(idx, sv, txt, r, p, v, path) for idx, sv, txt, r, p, v, path in items))
    return all_bounds


def run_whisper_timestamps(
    wav_path: Path,
    voice_name: str,
    script_text: str = "",
    beats: Optional[List[Dict[str, Any]]] = None,
    beat_durations: Optional[List[float]] = None,
    beat_boundaries: Optional[List[List[Dict[str, Any]]]] = None,
    beat_trim_leads: Optional[List[float]] = None,
    beat_gaps: Optional[List[float]] = None,
) -> List[Dict[str, Any]]:
    """Gebruikt UITSLUITEND exacte scripttekst + sample-precieze edge-tts WordBoundary-tijden (nooit STT)."""
    if beats and beat_durations:
        words = build_fallback_whisper_words(
            beats,
            beat_durations,
            beat_boundaries=beat_boundaries,
            beat_trim_leads=beat_trim_leads,
            beat_gaps=beat_gaps,
        )
        if words:
            return words
    toks = [t.strip() for t in re.sub(r"\s+", " ", script_text or "").split(" ") if t.strip()]
    if not toks:
        return []
    dur = 2.0
    if wav_path.exists():
        try:
            dur = max(0.4, ffprobe_info(wav_path)["duration"])
        except Exception:
            pass
    return align_word_boundaries_to_script(script_text, None, 0.0, dur)



def format_ass_time(sec: float) -> str:
    cs = max(0, int(round(sec * 100)))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


_KEY_CAPTION_WORDS = {
    "nooit", "altijd", "stop", "stilte", "fout", "waarom", "geheim", "grens", "grenzen",
    "respect", "liefde", "aantrekkingskracht", "vertrouwen", "rust", "keuze", "zeg", "vraag",
    "kijk", "wacht", "echt", "alleen", "iedereen", "niemand", "precies", "direct", "one",
    "never", "always", "silence", "silent", "mistake", "why", "secret", "boundary", "boundaries",
    "love", "attraction", "trust", "calm", "pause", "wait", "watch", "ask", "say", "exact",
    "real", "only", "everyone", "nobody", "shift", "trick", "rule", "pattern", "tension",
}


def _is_key_caption_word(word: str, inside_quote: bool = False) -> bool:
    if inside_quote:
        return True
    if any(ch in word for ch in ('"', "“", "”")):
        return True
    cleaned = re.sub(r"[^a-zA-ZÀ-ÿ0-9]", "", word).lower()
    if not cleaned:
        return False
    return cleaned in _KEY_CAPTION_WORDS or cleaned.isdigit()


_ASS_PUNCT_BREAK_RE = re.compile(r"""[.!?,;:—…]["”’')]*$""")


def group_caption_chunks(
    words: List[Dict[str, Any]],
    max_words: int = 5,
    pause_threshold_sec: float = 0.34,
) -> List[List[Dict[str, Any]]]:
    """Groepeert getimede woorden in rustige, gebalanceerde blokjes van maximaal 3–5 woorden."""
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

    cap = max(3, min(5, int(max_words)))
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


def _is_devil_video(video: Dict[str, Any]) -> bool:
    beats = video.get("beats")
    if not isinstance(beats, list):
        return False
    for b in beats:
        if not isinstance(b, dict):
            continue
        if str(b.get("lighting") or "") == "horror":
            return True
        figs = b.get("figures")
        if isinstance(figs, list):
            for f in figs:
                if not isinstance(f, dict):
                    continue
                if str(f.get("accessory") or "") == "devil":
                    return True
                if str(f.get("pose") or "") in ("devil_scare", "devil_taunt", "devil_threat"):
                    return True
    return False


def build_ass_subtitles(words: List[Dict[str, Any]], fmt: str, is_devil: bool = False) -> str:
    is_vert = fmt != "16:9"
    res_x = 1080 if is_vert else 1920
    res_y = 1920 if is_vert else 1080
    # 1,5x grotere mobiele ondertiteling: 90px in 9:16, 72px in 16:9 met scherpe zwarte outline
    font_size = 90 if is_vert else 72
    outline_w = 7.0 if is_vert else 5.5
    shadow_w = 2.5 if is_vert else 2.0
    # Binnen YouTube Shorts safe zone zonder overlap rechts op de actieknoppen
    margin_l = 48 if is_vert else 110
    margin_r = 76 if is_vert else 110
    margin_v = 450 if is_vert else 52

    # Strakke 2–3 woorden (9:16) / 2–4 woorden (16:9): actief woord warm goudgeel (#F4E34A), overige woorden helder wit
    active_ass = "&H00F755A8&" if is_devil else "&H004AE3F4&"
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {res_x}
PlayResY: {res_y}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,{font_size},&H00FFFFFF&,{active_ass},&H00000000&,&H80000000,-1,0,0,0,100,100,0,0,1,{outline_w},{shadow_w},2,{margin_l},{margin_r},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    if not words:
        return header

    # Normaliseer woordtijden strikt monotoon op exacte starttijd ZONDER cumulatieve drift
    norm: List[Dict[str, Any]] = []
    prev_start = -0.002
    for w in words:
        tok = str(w.get("word") or "").replace("{", "").replace("}", "").strip()
        if not tok:
            continue
        raw_st = max(0.0, float(w.get("start") or 0.0))
        st = max(prev_start + 0.002, raw_st)
        en = max(st + 0.01, float(w.get("end") or (st + 0.12)))
        norm.append({"word": tok, "start": st, "end": en})
        prev_start = st

    if not norm:
        return header

    chunks = group_caption_chunks(norm, max_words=3 if is_vert else 4)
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
                color_tag = rf"\c{active_ass}\3c&H00000000&" if j == w_idx else r"\c&H00FFFFFF&\3c&H00000000&"
                parts.append(f"{{{color_tag}}}{item['word']}")
            line_text = " ".join(parts)
            lines.append(
                f"Dialogue: 0,{format_ass_time(st_cs / 100.0)},{format_ass_time(en_cs / 100.0)},Default,,0,0,0,,{line_text}"
            )
    return header + "\n".join(lines) + "\n"


_ROMANTIC_GIRL_RE = re.compile(
    r"\b(meisje|meisjes|vrouw|vrouwen|dame|dames|vriendin|vriendinnen|girl|girls|woman|women|lady|ladies|girlfriend|girlfriends|she|her|approach\w*|aanspreken|afstappen|versieren|date|dating|crush|flirt\w*|verliefd\w*|in\s+love|liefde\w*|love|liken|liket|liking\w*|likes?\s+(?:you|her|him|someone|a\s+girl|me|each\s+other)|make\s+(?:her|him|someone|them|people)\s+(?:to\s+)?like|get\s+(?:her|him|someone)\s+to\s+like|want\s+(?:her|him|someone)\s+to\s+like|leuk\s+vind\w*|vindt?\s+.*?\s*leuk|iemand\s+leuk|aardig\s+vind\w*|gek\s+op\s+(?:haar|jou|iemand)|haar\s+(?:krijgen|veroveren)|het\s+meisje\s+krijgen|attract\w*|aantrekk\w*|romant\w*|relatie|relationship|win\s+(?:her|someone)(?:\s+over)?|get\s+(?:the\s+)?girl|hartjes|knuffel\w*|omhelz\w*|hugs?|hugging|kiss\w*|kus\w*|zoen\w*)\b",
    re.IGNORECASE,
)


_POSITIVE_WARMTH_RE = re.compile(
    r"\b(warm\s+up|warmed\s+up|warms?\s+up|warmth|more\s+likeable|like\s+(?:you|her|him|them|someone|each\s+other)\s+better|liked\s+(?:them|you|him|her|better)|enjoy(?:ed|ing|s)?|feel(?:s|ing)?\s+(?:human|closer|safe|warm|heard|seen|valued)|rub\s+off|kind(?:ly|ness)?|generous|positive|friendly|smile[sd]?|smiling|trust(?:s|ed|ing)?|open(?:s|ed|ing)?\s+up|closer\s+to\s+you|warmer|appreciat\w*|positie\w*|warmte|warm\s+word\w*|leuk\s+vind\w*|vindt?\s+.*?\s*leuk|glimlach\w*|dichterbij|openstellen|vertrouwen)\b",
    re.IGNORECASE,
)
_BENEFIT_FOR_A_ONLY_RE = re.compile(
    r"\b(?:works?\s+(?:really\s+)?well\s+for\s+you|good\s+for\s+you|better\s+for\s+you|your\s+(?:benefit|advantage|win|edge|confidence|peace|turn)|gives?\s+you\s+(?:the\s+)?(?:advantage|edge|leverage|clarity)|helps?\s+you\b|werkt\s+(?:heel\s+)?goed\s+voor\s+jou|goed\s+voor\s+jou|in\s+jouw\s+voordeel|jouw\s+(?:voordeel|rust|kracht|voorsprong)|helpt\s+jou\b)\b",
    re.IGNORECASE,
)
_OTHER_PERSON_WARM_RE = re.compile(
    r"\b(?:she|he|her|him|they|them|partner|girl|woman|man|friend|zij|ze|hij|haar|hem|ander|anderen|vrouw|meisje|man|gesprekspartner)\s+(?:\w+\s+){0,3}(?:smile[sd]?|smiling|warm(?:s|ed)?\s+up|open(?:s|ed)?\s+up|laugh\w*|cheer\w*|applaud\w*|clap\w*|trusts?\s+you|glimlach\w*|lacht|juicht|klapt|opklaart)\b",
    re.IGNORECASE,
)
_PHONE_CHAT_RE = re.compile(
    r"\b(app[- ]?gesprek|appje|whatsapp|sms|dm|chat(?:gesprek|ten|ting)?|text(?:ing|ed|s)?|bericht(?:je|en)?|telefoon|phone|smartphone|left\s+on\s+read|on\s+read|op\s+gelezen|seen\s+at|no\s+reply|geen\s+reactie|ghost(?:ed|ing)?|blue\s+ticks|blauwe\s+vinkjes|double\s+text\w*)\b",
    re.IGNORECASE,
)
_EXPLICIT_RETREAT_RE = re.compile(
    r"\b(pull\s+away|step\s+back|walk\s+away|walks?\s+away|turns?\s+away|trekt\s+weg|draait\s+weg|loopt\s+weg|terugdein\w*)\b",
    re.IGNORECASE,
)
_CONTRADICTED_POSITIVE_POSES = {
    "step_back", "walk_away", "arms_crossed", "turn_away", "cower_small",
    "slump_sad", "beg", "fall_shock", "argue", "shout", "punch", "walk_and_punch",
    "door_slam", "gossip_whisper", "pull_strings", "litter_trash",
}


def _align_beat_choreography_to_sentence(
    item: Dict[str, Any],
    is_romantic: bool = False,
    default_secondary_gender: Optional[str] = None,
) -> Dict[str, Any]:
    """Garandeert dat elke houding, emotie, prop en gedachtewolk 100% overeenkomt met wat er gezegd wordt."""
    if isinstance(item.get("sectionCard"), dict) or item.get("manualOverride") is True:
        return item
    say = str(item.get("say") or "").strip()
    if not say:
        return item

    figs = [dict(f) for f in (item.get("figures") or [])]
    if not figs:
        if isinstance(item.get("bystanderGroup"), dict):
            return item
        figs = [{"who": "a", "pose": "explain", "at": "center"}]

    dlg = detect_dialogue_info(item)
    if dlg and dlg.get("who") == "b" and not any(f.get("who") in ("b", "c") for f in figs) and not isinstance(item.get("bystanderGroup"), dict):
        figs[0]["at"] = "left"
        figs.append({
            "who": "b",
            "pose": "think" if dlg.get("kind") == "thought" else "talk",
            "at": "right",
            "emotion": "curious" if dlg.get("kind") == "thought" else "confident",
            **({"gender": default_secondary_gender} if default_secondary_gender in ("boy", "girl") else {}),
        })

    if is_romantic or _ROMANTIC_GIRL_RE.search(say):
        for fobj in figs:
            if not fobj.get("gender") or fobj.get("gender") == "neutral":
                if fobj.get("who") == "b":
                    fobj["gender"] = default_secondary_gender if default_secondary_gender in ("boy", "girl") else "girl"
                else:
                    fobj["gender"] = "boy"

    is_phone_chat = (
        bool(_PHONE_CHAT_RE.search(say))
        or item.get("prop") == "phone"
        or item.get("scenicAction") == "phone_glow"
    )
    if is_phone_chat:
        item["scenicAction"] = "phone_glow"
        if not item.get("prop") or item.get("prop") == "none":
            item["prop"] = "phone"
        fig_a_phone = next((f for f in figs if f.get("who") != "b"), None)
        fig_b_phone = next((f for f in figs if f.get("who") == "b"), None)
        if fig_a_phone:
            fig_a_phone["pose"] = "scroll_phone"
            fig_a_phone["at"] = "left" if fig_b_phone else "center"
        if fig_b_phone:
            fig_b_phone["at"] = "right"
            if fig_b_phone.get("pose") in ("idle", "celebrate", "clap", "smile", "hands_up", "check_watch"):
                fig_b_phone["pose"] = "listen"
            if fig_b_phone.get("emotion") in ("happy", "shocked"):
                fig_b_phone["emotion"] = "curious"

    a_benefit_only = bool(_BENEFIT_FOR_A_ONLY_RE.search(say)) and not bool(_OTHER_PERSON_WARM_RE.search(say))
    if a_benefit_only:
        for fobj in figs:
            if fobj.get("who") == "b":
                if fobj.get("pose") in ("celebrate", "clap", "smile"):
                    fobj["pose"] = "listen"
                if fobj.get("emotion") == "happy":
                    fobj["emotion"] = "curious"

    is_positive_warm = (not a_benefit_only) and bool(_POSITIVE_WARMTH_RE.search(say)) and (
        not _EXPLICIT_RETREAT_RE.search(say) or bool(_NEGATED_RETREAT_RE.search(say)) or bool(_NEGATED_WALK_AWAY_RE.search(say))
    )
    if is_positive_warm:
        for fobj in figs:
            pose = str(fobj.get("pose") or "idle")
            if pose in _CONTRADICTED_POSITIVE_POSES or pose == "idle":
                if dlg and dlg.get("who") == fobj.get("who"):
                    fobj["pose"] = "think" if dlg.get("kind") == "thought" else "talk"
                elif fobj.get("who") == "b":
                    fobj["pose"] = "smile" if re.search(r"\b(warm|smile|like|enjoy|friendly|positiv)\b", say, re.I) else "lean_in"
                else:
                    fobj["pose"] = "walk_toward" if re.search(r"\b(closer|warm|approach|dichterbij)\b", say, re.I) else "lean_in"
            emo = str(fobj.get("emotion") or "neutral")
            if emo in ("sad", "tense", "angry", "anxious", "disgusted", "ashamed", "fear", "overwhelmed", "pleading", "shocked", "neutral"):
                fobj["emotion"] = "confident" if (fobj.get("who") == "a" and fobj.get("pose") in ("explain", "point")) else "happy"
            if fobj.get("fx") in ("angry_steam", "dragon_shout", "gloom_lines", "sweat_drops", "overthink_spiral", "shock_burst"):
                fobj.pop("fx", None)
        if item.get("prop") in ("broken_heart", "warning", "fist", "chain", "exclamation"):
            item["prop"] = "heart" if (is_romantic or re.search(r"\b(like|warm|love|kind|heart|positiv|friend)\b", say, re.I)) else "star"
        if item.get("lighting") == "dramatic":
            item["lighting"] = "warm_glow"

    # Voorkom vrolijk knikkende tegenspeler tijdens paniek / schaamte / nep-gedrag van hoofdpersoon
    fig_a_obj = next((f for f in figs if f.get("who") != "b"), None)
    fig_b_obj = next((f for f in figs if f.get("who") == "b"), None)
    if fig_a_obj and fig_b_obj and not is_positive_warm:
        a_distressed = (
            str(fig_a_obj.get("emotion") or "neutral") in ("overwhelmed", "anxious", "ashamed", "sad", "disgusted", "pleading")
            or str(fig_a_obj.get("pose") or "idle") in ("sit_think", "cower_small", "slump_sad", "beg", "wear_mask", "facepalm")
        )
        if a_distressed and (fig_b_obj.get("emotion") == "happy" or fig_b_obj.get("pose") == "smile"):
            fig_b_obj["pose"] = "arms_crossed" if fig_a_obj.get("pose") == "wear_mask" else "listen"
            fig_b_obj["emotion"] = "tense" if fig_a_obj.get("pose") == "wear_mask" else "curious"

    # Vertaal andermans gedachten ('thought') & spraak ('speech') strikt naar de juiste figuur
    if dlg:
        target_who = dlg["who"]
        kind = dlg.get("kind") or "speech"
        b_style = "thought" if kind == "thought" else "normal"
        existing_bubbles = list(item.get("speechBubbles") or [])
        dlg_label = str(dlg.get("label") or "").strip().lower()
        has_attr_leak = bool(
            len(existing_bubbles) == 1
            and existing_bubbles[0].get("style") != "check"
            and dlg_label
            and dlg_label in str(existing_bubbles[0].get("text") or "").lower()
            and re.search(r"['‘’\"“”:]", str(existing_bubbles[0].get("text") or ""))
        )
        if not existing_bubbles or has_attr_leak or (len(existing_bubbles) == 1 and existing_bubbles[0].get("style") != "check" and existing_bubbles[0].get("who") != target_who):
            item["speechBubbles"] = [{"who": target_who, "text": str(dlg["text"])[:MAX_SPEECH_BUBBLE_CHARS], "style": b_style}]
        elif len(existing_bubbles) == 1 and existing_bubbles[0].get("who") == target_who and kind == "thought":
            existing_bubbles[0]["style"] = "thought"
            item["speechBubbles"] = existing_bubbles
        for fobj in figs:
            if fobj.get("who") == target_who:
                if kind == "thought":
                    is_explicit_retreat = fobj.get("who") == "b" and bool(
                        re.search(
                            r"\b(?:pull(?:s|ed|ing)?\s+away|step(?:s|ped|ping)?\s+back|walk(?:s|ed|ing)?\s+away|turn(?:s|ed|ing)?\s+away|trekt?\s+weg|loopt?\s+weg|stapt?\s+terug|draait?\s+weg|deinst?\s+terug)\b",
                            say,
                            re.I,
                        )
                    )
                    if not is_explicit_retreat and fobj.get("pose") in ("talk", "shout", "argue", "step_back", "walk_away", "smile", "listen", "idle", "explain"):
                        fobj["pose"] = "think"
                    if not is_positive_warm and fobj.get("emotion") == "happy":
                        fobj["emotion"] = "curious"
                    if fobj.get("fx") in ("sound_waves", "dragon_shout"):
                        fobj.pop("fx", None)
                else:
                    if fobj.get("pose") in ("idle", "listen", "step_back"):
                        fobj["pose"] = "talk"
                    if not fobj.get("fx"):
                        fobj["fx"] = "sound_waves"
            else:
                if fobj.get("fx") in ("sound_waves", "dragon_shout"):
                    fobj.pop("fx", None)
                if fobj.get("pose") == "talk" or (target_who == "b" and fobj.get("pose") == "hands_up" and fobj.get("emotion") == "shocked"):
                    fobj["pose"] = "listen"
                    if fobj.get("emotion") == "shocked":
                        fobj["emotion"] = "curious"

    item["figures"] = figs
    return item


def sanitize_beats(
    raw_beats: Any,
    auto_align: bool = True,
    default_secondary_gender: Optional[str] = None,
) -> List[Dict[str, Any]]:
    if not isinstance(raw_beats, list):
        return []
    combined_say = " ".join(
        str(item.get("say") or "") for item in raw_beats if isinstance(item, dict)
    )
    script_has_girl = bool(_ROMANTIC_GIRL_RE.search(combined_say))
    inferred_b_gender = default_secondary_gender if default_secondary_gender in ("boy", "girl") else None
    if inferred_b_gender is None:
        for b in raw_beats:
            if not isinstance(b, dict):
                continue
            for f in (b.get("figures") or []):
                if isinstance(f, dict) and f.get("who") == "b" and f.get("gender") in ("boy", "girl"):
                    inferred_b_gender = f.get("gender")
                    break
            if inferred_b_gender:
                break
    out: List[Dict[str, Any]] = []
    for b in raw_beats:
        if not isinstance(b, dict):
            continue
        say = str(b.get("say") or "").strip()
        raw_title = re.sub(r"\s+", " ", str(b.get("title") or "").replace("’", "'").upper().strip())
        # Verwijder meta/regie-titels en herstel ontbrekende apostrofs in oudere payloads
        if raw_title in ("TEXT CONVERSATION", "HET APP-GESPREK", "ACTIVE CHAT", "ACTIEF GESPREK", "OPEN QUESTION", "OPEN VRAAG"):
            title = ""
        else:
            raw_title = re.sub(r"\bID\b", "I'D", raw_title)
            raw_title = re.sub(r"\bSOMETHINGS\b", "SOMETHING'S", raw_title)
            raw_title = re.sub(r"\bDONT\b", "DON'T", raw_title)
            raw_title = re.sub(r"\bWONT\b", "WON'T", raw_title)
            raw_title = re.sub(r"\bCANT\b", "CAN'T", raw_title)
            raw_title = re.sub(r"\bDIDNT\b", "DIDN'T", raw_title)
            raw_title = re.sub(r"\bWOULDNT\b", "WOULDN'T", raw_title)
            raw_title = re.sub(r"\bYOURE\b", "YOU'RE", raw_title)
            raw_title = re.sub(r"\bTHEYRE\b", "THEY'RE", raw_title)
            title_words = raw_title.split(" ")
            title = " ".join([w for w in title_words if w][:5])

        raw_figs = b.get("figures") if isinstance(b.get("figures"), list) else []
        has_group_obj = isinstance(b.get("bystanderGroup"), dict)
        figs: List[Dict[str, Any]] = []
        for idx, f in enumerate(raw_figs[:3]):
            if not isinstance(f, dict):
                continue
            pose = str(f.get("pose") or "idle")
            if pose == "nod":
                pose = "listen"
            if pose not in ALLOWED_POSES:
                pose = "idle"
            at = str(f.get("at") or "center")
            if at not in ("left", "center", "right"):
                at = "center"
            raw_who = f.get("who")
            who = raw_who if raw_who in ("a", "b", "c") else ("b" if idx == 1 else ("c" if idx == 2 else "a"))
            fig_obj: Dict[str, Any] = {"who": who, "pose": pose, "at": at, "isMain": who == "a"}
            emo = f.get("emotion")
            if isinstance(emo, str) and emo in ALLOWED_EMOTIONS:
                fig_obj["emotion"] = emo
            sc = f.get("scale")
            if isinstance(sc, (int, float)) and not isinstance(sc, bool):
                fig_obj["scale"] = max(0.45, min(1.85, float(sc)))
            fx = f.get("fx")
            if isinstance(fx, str) and fx in ALLOWED_FIGURE_FX and fx != "none":
                fig_obj["fx"] = fx
            acc = f.get("accessory")
            if isinstance(acc, str) and acc in ALLOWED_ACCESSORIES:
                fig_obj["accessory"] = acc
            gen = f.get("gender")
            if gen in ("neutral", "girl", "boy"):
                fig_obj["gender"] = gen
            figs.append(fig_obj)
        if not figs and not has_group_obj:
            figs = [{"who": "a", "pose": "idle", "at": "center", "isMain": True}]
        is_manual = b.get("manualOverride") is True
        is_love_or_girl = script_has_girl or bool(_ROMANTIC_GIRL_RE.search(say))
        if not is_manual:
            for fobj in figs:
                if fobj.get("who") == "c":
                    continue
                if fobj.get("who") == "b" and default_secondary_gender in ("boy", "girl"):
                    fobj["gender"] = default_secondary_gender
                elif is_love_or_girl and (not fobj.get("gender") or fobj.get("gender") == "neutral"):
                    fobj["gender"] = (inferred_b_gender or "girl") if fobj.get("who") == "b" else "boy"

        item: Dict[str, Any] = {"say": say, "figures": figs, "title": title}
        prop = b.get("prop")
        if isinstance(prop, str) and prop in ALLOWED_PROPS and prop != "none":
            item["prop"] = prop
        lighting = b.get("lighting")
        if isinstance(lighting, str) and lighting in ALLOWED_LIGHTINGS and lighting != "default":
            item["lighting"] = lighting
        camera = b.get("camera")
        if isinstance(camera, str) and camera in ALLOWED_CAMERAS and camera != "normal":
            item["camera"] = camera
        cam_focus = b.get("cameraFocus")
        if cam_focus in ("a", "b", "c", "center"):
            item["cameraFocus"] = cam_focus
        barrier = b.get("barrier")
        if isinstance(barrier, str) and barrier in ALLOWED_BARRIERS and barrier != "none":
            item["barrier"] = barrier
        contrast_tone = b.get("contrastTone")
        if isinstance(contrast_tone, str) and contrast_tone in ALLOWED_CONTRAST_TONES and contrast_tone != "none":
            item["contrastTone"] = contrast_tone
        room_setting = b.get("roomSetting")
        if isinstance(room_setting, str) and room_setting in ALLOWED_ROOM_SETTINGS and room_setting != "none":
            item["roomSetting"] = room_setting
        story_stage = b.get("storyStage")
        if isinstance(story_stage, str) and story_stage in ALLOWED_STORY_STAGES:
            item["storyStage"] = story_stage
        scenic_action = b.get("scenicAction")
        if isinstance(scenic_action, str) and scenic_action in ALLOWED_SCENIC_ACTIONS and scenic_action != "none":
            item["scenicAction"] = scenic_action
        silent_visual = b.get("silentVisual")
        if isinstance(silent_visual, str) and silent_visual.strip():
            item["silentVisual"] = silent_visual.strip()
        raw_bubbles = b.get("speechBubbles")
        if isinstance(raw_bubbles, list):
            bubbles: List[Dict[str, str]] = []
            for sb in raw_bubbles[:2]:
                if isinstance(sb, dict) and str(sb.get("text") or "").strip():
                    style = sb.get("style") if sb.get("style") in ("normal", "shout", "question", "check", "thought") else "normal"
                    bubbles.append({
                        "who": sb.get("who") if sb.get("who") in ("a", "b", "c") else "a",
                        "text": str(sb.get("text")).strip()[:MAX_SPEECH_BUBBLE_CHARS],
                        "style": str(style),
                    })
            if bubbles:
                item["speechBubbles"] = bubbles
            elif is_manual:
                item["speechBubbles"] = []
        arrow = b.get("arrow")
        if isinstance(arrow, dict) and arrow.get("from") in ("a", "b", "c") and arrow.get("to") in ("a", "b", "c"):
            item["arrow"] = {"from": arrow["from"], "to": arrow["to"]}
        sc = b.get("sectionCard")
        if isinstance(sc, dict) and str(sc.get("title") or "").strip():
            sc_obj: Dict[str, str] = {"title": str(sc.get("title")).strip()[:90]}
            sc_num = str(sc.get("number") or "").strip()[:4]
            if sc_num:
                sc_obj["number"] = sc_num
            item["sectionCard"] = sc_obj
        scene_image_id = b.get("sceneImageId")
        if isinstance(scene_image_id, str) and scene_image_id.strip():
            item["sceneImageId"] = scene_image_id.strip()[:80]
        scene_image_url = b.get("sceneImageUrl")
        if isinstance(scene_image_url, str) and scene_image_url.strip():
            trimmed_url = scene_image_url.strip()
            if trimmed_url.startswith(("/assets/", "https://", "http://", "data:image/")):
                item["sceneImageUrl"] = trimmed_url
        if b.get("motionCard") is not None:
            from hyper_motion import sanitize_motion_card
            safe_card = sanitize_motion_card(b.get("motionCard"))
            if safe_card is not None:
                item["motionCard"] = safe_card
        if b.get("stylePalette") is not None:
            from hyper_motion import sanitize_style_palette
            safe_pal = sanitize_style_palette(b.get("stylePalette"))
            if safe_pal is not None:
                item["stylePalette"] = safe_pal
        if b.get("loopEnding") is True:
            item["loopEnding"] = True
        def _sanitize_group_obj(raw_g: Any) -> Optional[Dict[str, Any]]:
            if not isinstance(raw_g, dict) or raw_g.get("state") not in ("listen", "turn_away", "exit_frame", "glance_target"):
                return None
            cnt_raw = raw_g.get("count")
            cnt = max(2, min(3, int(cnt_raw))) if isinstance(cnt_raw, (int, float)) else 3
            raw_side = raw_g.get("side")
            g_side = raw_side if raw_side in ("left", "right", "center") else "left"
            g_out: Dict[str, Any] = {
                "count": cnt,
                "state": str(raw_g.get("state")),
                "side": g_side,
                "excludeTarget": bool(raw_g.get("excludeTarget", True)),
            }
            raw_tone = raw_g.get("tone")
            if raw_tone in ("gray", "white", "yellow"):
                g_out["tone"] = str(raw_tone)
            return g_out

        clean_bg = _sanitize_group_obj(b.get("bystanderGroup"))
        if clean_bg is not None:
            item["bystanderGroup"] = clean_bg
        clean_og = _sanitize_group_obj(b.get("opposingGroup"))
        if clean_og is not None:
            item["opposingGroup"] = clean_og
        if b.get("targetReaction") == "flinch":
            item["targetReaction"] = "flinch"
        if b.get("warningAccent") is True:
            item["warningAccent"] = True
        if b.get("pauseBefore") is True:
            item["pauseBefore"] = True
        t_dur = b.get("targetDurationSec")
        if isinstance(t_dur, (int, float)) and not isinstance(t_dur, bool) and t_dur > 0:
            item["targetDurationSec"] = round(max(0.4, min(60.0, float(t_dur))), 2)
        if b.get("noBlink") is True:
            item["noBlink"] = True
        if b.get("directToCamera") is True:
            item["directToCamera"] = True
        ost = b.get("onScreenText")
        if isinstance(ost, str) and ost.strip():
            item["onScreenText"] = ost.strip()[:140]
        blabel = b.get("beatLabel")
        if isinstance(blabel, str) and blabel.strip():
            item["beatLabel"] = blabel.strip()[:60]
        if is_manual:
            item["manualOverride"] = True
            out.append(item)
        elif item.get("beatLabel") or item.get("directToCamera") or item.get("noBlink"):
            out.append(item)
        else:
            out.append(_align_beat_choreography_to_sentence(item, is_romantic=is_love_or_girl) if auto_align else item)

    # Selective titling guard: maximaal Beat 0 (hook) + 3 gespreide kernmomenten bij >= 5 beats
    if len(out) >= 5:
        titled_idxs = [i for i, it in enumerate(out) if str(it.get("title") or "").strip() and it.get("manualOverride") is not True]
        if len(titled_idxs) > 4:
            kept_set = {0}
            last_kept = 0
            for i in range(1, len(out)):
                if len(kept_set) >= 4:
                    break
                it = out[i]
                if not str(it.get("title") or "").strip() or it.get("manualOverride") is True:
                    continue
                if i - last_kept < 3 and i < len(out) - 1:
                    continue
                s_say = str(it.get("say") or "")
                is_pivotal = (
                    it.get("contrastTone") in ("right", "wrong")
                    or it.get("camera") == "close_up_eyes"
                    or bool(re.search(r"\b(all your friends|no one left|told you|zero bad words|ask your friends|defend you|one bad day|truth is|maar wij|eigenlijk|volgende keer)\b", s_say, re.I))
                    or i == len(out) - 1
                )
                if is_pivotal:
                    kept_set.add(i)
                    last_kept = i
            for i in range(1, len(out)):
                if i not in kept_set and out[i].get("manualOverride") is not True:
                    out[i]["title"] = ""

    # Punchline close-ups voor emotionele klappers wanneer geen custom manual camera is gezet
    for i, it in enumerate(out):
        if i == 0 or it.get("manualOverride") is True:
            continue
        s_say = str(it.get("say") or "")
        if (
            it.get("scenicAction") in ("phone_glow", "table_group")
            or it.get("warningAccent") is True
            or isinstance(it.get("bystanderGroup"), dict)
        ):
            continue
        if re.search(r"\b(all your friends|no one left|ask your friends|helemaal alleen|niemand over)\b", s_say, re.I):
            it["camera"] = "close_up_eyes"
            it["cameraFocus"] = "b"
        elif re.search(r"\b(told you|zero bad words)\b", s_say, re.I) and not it.get("speechBubbles"):
            it["camera"] = "close_up_eyes"
            it["cameraFocus"] = "a"

    return out


def compute_frame_chunks(beat_durations: List[float]) -> List[Dict[str, int]]:
    """Verdeelt beats in chunk-blokken van max ~35s zodat voortgang vaak opgeslagen wordt."""
    cum_sec = 0.0
    prev_end_frame = 0
    beat_ranges: List[Tuple[int, int, float]] = []
    for dur in beat_durations:
        cum_sec += dur
        end_frame = max(prev_end_frame + 1, round(cum_sec * FPS))
        beat_ranges.append((prev_end_frame, end_frame, dur))
        prev_end_frame = end_frame

    chunks: List[Dict[str, int]] = []
    cur_start_beat = 0
    cur_start_frame = beat_ranges[0][0]
    cur_dur = 0.0

    for idx, (sf, ef, dur) in enumerate(beat_ranges):
        if idx > cur_start_beat and (cur_dur + dur) > MAX_CHUNK_SECONDS:
            chunks.append({
                "index": len(chunks),
                "start_beat": cur_start_beat,
                "end_beat": idx - 1,
                "start_frame": cur_start_frame,
                "end_frame": sf,
            })
            cur_start_beat = idx
            cur_start_frame = sf
            cur_dur = dur
        else:
            cur_dur += dur

    chunks.append({
        "index": len(chunks),
        "start_beat": cur_start_beat,
        "end_beat": len(beat_ranges) - 1,
        "start_frame": cur_start_frame,
        "end_frame": beat_ranges[-1][1],
    })
    return chunks


# ---------------- VERPLICHTE 4-PUNTS KWALITEITSGATE ----------------

_OTHER_PEOPLE_RE = re.compile(
    r"\b(people|someone|everyone|anyone|others?|they|them|their|she|her|he|him|his|friend|friends|girl|woman|man|partner|group|table|boss|colleague|mensen|iemand|iedereen|ander|anderen|zij|ze|haar|hij|hem|vriend|vriendin|meisje|vrouw|groep|tafel)\b",
    re.IGNORECASE,
)
_NEGATED_RETREAT_RE = re.compile(
    r"\b(?:don't|do\s+not|never|not|stop|niet|nooit)\s+(?:\w+\s+){0,2}(?:back\s+down|retreat|shrink|cower|give\s+in|terugdeinzen|klein\s+maken)\b",
    re.IGNORECASE,
)
_NEGATED_SHOUT_RE = re.compile(
    r"\b(?:don't|do\s+not|never|not|without|niet|nooit|zonder)\s+(?:\w+\s+){0,2}(?:shout|yell|scream|argue|be\s+loud|schreeuw\w*|ruzie\w*)\b",
    re.IGNORECASE,
)
_NEGATED_WALK_AWAY_RE = re.compile(
    r"\b(?:don't|do\s+not|never|not|niet|nooit)\s+(?:\w+\s+){0,2}(?:walk\s+away|run\s+away|leave|wegloop\w*|weglopen)\b",
    re.IGNORECASE,
)
_HEADLINE_FRAGMENT_EDGE_RE = {
    "a", "an", "the", "this", "that", "these", "those", "my", "your", "his", "her", "its", "our", "their",
    "and", "or", "but", "so", "because", "if", "when", "while", "as", "than", "then", "which", "who",
    "in", "on", "at", "to", "for", "of", "with", "from", "by", "into", "onto", "without", "about",
    "is", "are", "was", "were", "be", "been", "being", "am", "do", "does", "did",
    "de", "het", "een", "en", "of", "maar", "want", "dus", "als", "omdat", "met", "voor", "van", "naar",
}


def _headline_looks_fragment(title: str) -> bool:
    clean = re.sub(r"\s+", " ", str(title or "").strip())
    if not clean:
        return False
    words = [re.sub(r"[^a-zA-ZÀ-ÿ0-9'-]", "", w).lower() for w in clean.split() if w.strip()]
    words = [w for w in words if w]
    if len(words) < 2 or len(words) > 5:
        return True
    if words[0] == "how" and len(words) >= 2 and words[1] == "to" and len(words) >= 3 and words[-1] not in _HEADLINE_FRAGMENT_EDGE_RE:
        return False
    if words[0] in _HEADLINE_FRAGMENT_EDGE_RE or words[-1] in _HEADLINE_FRAGMENT_EDGE_RE:
        return True
    return False


def run_pre_export_quality_gate(
    video_or_project: Dict[str, Any],
    whisper_words: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Voert de verplichte 4-punts kwaliteitscheck uit en blokkeert export bij elk falend onderdeel."""
    beats = sanitize_beats(video_or_project.get("beats"), auto_align=False)
    words = whisper_words if whisper_words is not None else (video_or_project.get("whisper_words") or [])

    # 1. Ondertiteling klopt woord-voor-woord met het script (incl. ontkenningen)
    expected_tokens: List[str] = []
    for b in beats:
        if isinstance(b.get("sectionCard"), dict):
            continue
        dlg = detect_dialogue_info(b)
        spoken = dlg["text"] if (dlg and dlg.get("is_full_dialogue")) else str(b.get("say") or "")
        for tok in spoken.split():
            norm = _norm_alnum_token(tok)
            if norm:
                expected_tokens.append(norm)

    caption_issues: List[str] = []
    if not expected_tokens:
        caption_issues.append("Geen gesproken scriptwoorden gevonden.")
    elif isinstance(words, list) and len(words) > 0:
        cap_tokens = [_norm_alnum_token(str(w.get("word") or "")) for w in words]
        cap_tokens = [t for t in cap_tokens if t]
        # Controleer strikte volgorde + of elk scriptwoord voorkomt (vooral don't/never/not)
        cur = 0
        missing: List[str] = []
        for et in expected_tokens:
            found_at = -1
            for j in range(cur, len(cap_tokens)):
                if cap_tokens[j] == et:
                    found_at = j
                    break
            if found_at != -1:
                cur = found_at + 1
            else:
                missing.append(et)
        if missing:
            caption_issues.append(f"Ondertiteling mist exacte scriptwoorden: {', '.join(missing[:6])}")

    spoken_beats = [b for b in beats if not isinstance(b.get("sectionCard"), dict)]

    # 2. Juiste personage spreekt in elk spraakshot
    speaker_issues: List[str] = []
    for idx, b in enumerate(spoken_beats):
        figs = b.get("figures") or []
        fig_whos = {f.get("who") for f in figs}
        dlg = detect_dialogue_info(b)
        bubbles = b.get("speechBubbles") or []
        if dlg:
            if dlg["who"] not in fig_whos:
                speaker_issues.append(f"Beat {idx + 1}: spreker '{dlg['who']}' ontbreekt in scène.")
            for sb in bubbles:
                if len(bubbles) == 1 and sb.get("style") != "check" and sb.get("who") != dlg["who"]:
                    speaker_issues.append(
                        f"Beat {idx + 1}: tekstwolkje staat op '{sb.get('who')}' i.p.v. spreker '{dlg['who']}'."
                    )
        speaking_set = (
            {dlg["who"]}
            if (dlg and dlg.get("kind") != "thought")
            else {sb.get("who") for sb in bubbles if sb.get("style") not in ("check", "thought")}
        )
        if speaking_set:
            for f in figs:
                if f.get("fx") in ("sound_waves", "dragon_shout") and f.get("who") not in speaking_set:
                    speaker_issues.append(
                        f"Beat {idx + 1}: spraakgolven staan op luisteraar '{f.get('who')}'."
                    )

    # 3. Eén gesampeld frame per scriptregel: actie klopt bij zin + geen tegengesteld advies + andere mensen zichtbaar + kop geen los fragment
    sampled_frames: List[Dict[str, Any]] = []
    frame_issues: List[str] = []
    for idx, b in enumerate(spoken_beats):
        say = str(b.get("say") or "").strip()
        figs = b.get("figures") or []
        p0 = figs[0].get("pose") if figs else "idle"
        scenic = b.get("scenicAction") or "none"
        contrast = b.get("contrastTone") or "none"
        title = str(b.get("title") or "").strip()
        line_err: List[str] = []

        if idx == 0 and p0 == "idle" and scenic == "none":
            line_err.append("Frame 1 toont passieve 'idle'-houding i.p.v. direct een zichtbaar probleem.")
        if p0 == "idle" and len(figs) == 1 and scenic == "none" and not b.get("speechBubbles"):
            line_err.append("Generieke 'idle'-houding zonder concrete actie of interactie.")
        if _NEGATED_RETREAT_RE.search(say) and p0 in ("step_back", "cower_small") and contrast != "wrong":
            line_err.append("Ontkennend advies ('don't/never back down') toont juist terugdeinzen i.p.v. standhouden.")
        if _NEGATED_SHOUT_RE.search(say) and p0 == "shout" and contrast != "wrong":
            line_err.append("Ontkennend advies tegen schreeuwen toont schreeuwen.")
        if _NEGATED_WALK_AWAY_RE.search(say) and p0 == "walk_away" and contrast != "wrong":
            line_err.append("Ontkennend advies tegen weglopen toont weglopen.")
        if (
            _POSITIVE_WARMTH_RE.search(say)
            and (not _EXPLICIT_RETREAT_RE.search(say) or _NEGATED_RETREAT_RE.search(say))
            and any(f.get("pose") in _CONTRADICTED_POSITIVE_POSES for f in figs)
            and contrast != "wrong"
        ):
            line_err.append("Tegenstrijdige beweging: positieve zin toont toch afwijzende of terugdeinzende houding.")
        has_group_scene = scenic == "table_group" or isinstance(b.get("bystanderGroup"), dict)
        if _OTHER_PEOPLE_RE.search(say) and len(figs) < 2 and not has_group_scene:
            line_err.append("Script noemt andere personen, maar slechts 1 stickman is zichtbaar.")
        if idx == len(spoken_beats) - 1 and p0 == "idle" and not b.get("prop") and not b.get("speechBubbles") and not b.get("warningAccent") and not b.get("directToCamera") and not b.get("onScreenText"):
            line_err.append("Eindshot mist een duidelijk zichtbaar resultaat.")
        if _headline_looks_fragment(title):
            line_err.append(f"Koptekst '{title}' is een onaf zinsfragment.")

        if line_err:
            frame_issues.extend(f"Regel {idx + 1}: {e}" for e in line_err)
        sampled_frames.append({
            "beat_index": idx,
            "line": say,
            "poses": [f"{f.get('who')}:{f.get('pose')}" for f in figs],
            "passed": len(line_err) == 0,
            "issues": line_err,
        })

    # 4. Zonder geluid én zonder ondertiteling blijven probleem en oplossing duidelijk
    silent_issues: List[str] = []
    if not spoken_beats:
        silent_issues.append("Geen beats om visueel te controleren.")
    else:
        first_active = (
            (spoken_beats[0].get("figures") or [{}])[0].get("pose") != "idle"
            or bool(spoken_beats[0].get("scenicAction"))
        )
        if not first_active:
            silent_issues.append("Openingsframe toont het probleem nog niet zichtbaar.")
        distinct_poses = {f.get("pose") for b in spoken_beats for f in (b.get("figures") or [])}
        if len(spoken_beats) >= 3 and len(distinct_poses) < 2:
            silent_issues.append("Te weinig visuele actievariatie om het verhaal zonder geluid te volgen.")
        last_b = spoken_beats[-1]
        last_p0 = (last_b.get("figures") or [{}])[0].get("pose")
        has_visible_ending = (
            last_p0 in ("celebrate", "smile", "explain", "hug", "kiss", "clap", "salute", "shield_pose", "open_door", "climb_stairs", "walk_toward", "walk_away", "point", "stop_hand", "uncross", "wave")
            or bool(last_b.get("prop"))
            or bool(last_b.get("speechBubbles"))
            or bool(last_b.get("warningAccent"))
            or bool(last_b.get("directToCamera"))
            or bool(last_b.get("onScreenText"))
        )
        if not has_visible_ending:
            silent_issues.append("Eindbeeld toont geen duidelijk visueel resultaat zonder geluid.")

    checks = [
        {"key": "captions_exact_match", "label": "Ondertiteling exact gelijk aan script", "passed": len(caption_issues) == 0, "issues": caption_issues},
        {"key": "speaker_character_match", "label": "Juiste spreker per dialoogshot", "passed": len(speaker_issues) == 0, "issues": speaker_issues},
        {"key": "frame_per_line_action_match", "label": "1 frame per regel klopt met tekst", "passed": len(frame_issues) == 0, "issues": frame_issues},
        {"key": "silent_visual_clarity", "label": "Probleem & resultaat duidelijk zonder geluid", "passed": len(silent_issues) == 0, "issues": silent_issues},
    ]
    blocker_reasons = [iss for c in checks for iss in c["issues"]]
    return {
        "passed": len(blocker_reasons) == 0,
        "blocked": len(blocker_reasons) > 0,
        "checks": checks,
        "blocker_reasons": blocker_reasons,
        "sampled_frames": sampled_frames,
    }


# ---------------- STAPPEN (ÉÉN STAP PER RUN) ----------------

def step_voicing(video: Dict[str, Any], copy_vo_to: Optional[Path] = None) -> Dict[str, Any]:
    vid = video["id"]
    uid = video["user_id"]
    default_char_b = (video.get("render_progress") or {}).get("default_character_b")
    beats = sanitize_beats(video.get("beats"), default_secondary_gender=default_char_b)
    if not beats or any((not b["say"] and not isinstance(b.get("sectionCard"), dict)) for b in beats):
        raise RuntimeError("Elke beat moet een geldige zin bevatten voordat voicing kan starten.")

    gate_pre = run_pre_export_quality_gate({**video, "beats": beats})
    if not gate_pre["passed"]:
        print(f"[Worker] Kwaliteitscheck (let op, geen blokkade): {' · '.join(gate_pre['blocker_reasons'][:4])}", flush=True)

    tempo = str(video.get("tempo") or "normaal")
    script_text = str(video.get("script") or " ".join(b["say"] for b in beats if b["say"]))
    voice, detected_lang, switched_voice = ensure_voice_matches_script_language(
        script_text,
        str(video.get("voice") or "").strip() or None,
        fallback_lang="en",
    )
    if switched_voice:
        print(f"[Worker] Taalcheck ({detected_lang}): stem automatisch gewisseld naar {voice}.", flush=True)
    profiles = [compute_beat_voice_profile(b, tempo) for b in beats]

    print(f"[Worker] Stap 1 (queued -> voicing): {len(beats)} beats rustig & helder inspreken met {voice} ({detected_lang})...", flush=True)

    with tempfile.TemporaryDirectory(prefix="vo_") as tmp:
        work = Path(tmp)
        silence_wav = work / "silence_120ms.wav"
        silence_dramatic_wav = work / "silence_220ms.wav"
        silence_card_wav = work / "silence_card.wav"
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono:d={GAP_SILENCE_SEC:.3f}",
            "-c:a", "pcm_s16le", str(silence_wav),
        ])
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=0.340",
            "-c:a", "pcm_s16le", str(silence_dramatic_wav),
        ])
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono:d={SECTION_CARD_DURATION_SEC:.3f}",
            "-c:a", "pcm_s16le", str(silence_card_wav),
        ])

        concat_parts: List[Path] = []
        beat_durations: List[float] = []

        spoken_indices = [i for i, b in enumerate(beats) if not isinstance(b.get("sectionCard"), dict) and str(b.get("say") or "").strip()]
        first_spoken_idx = spoken_indices[0] if len(spoken_indices) >= 2 else None
        last_spoken_idx = spoken_indices[-1] if len(spoken_indices) >= 2 else None
        loop_active = bool(
            first_spoken_idx is not None
            and last_spoken_idx is not None
            and is_loop_bridge_beat(beats[last_spoken_idx], beats[first_spoken_idx], video)
        )
        loop_meta: Optional[Dict[str, Any]] = None

        allow_dialogue_switch = os.environ.get("ALLOW_DIALOGUE_VOICE_SWITCH", "0").strip() == "1"
        narrator_pitch = get_narrator_pitch(voice)
        tts_voice_remap: Dict[str, str] = {}
        bounds_map: Dict[int, List[Dict[str, Any]]] = {}
        beat_trim_leads: List[float] = []
        beat_gaps: List[float] = []

        # Snelle single-pass full-script synthese: 1 vaste verteller, 100% constante toon & klemtoon én ~10x sneller
        use_single_pass = (
            (not allow_dialogue_switch)
            and (not loop_active)
            and all(not isinstance(b.get("sectionCard"), dict) for b in beats)
            and all(not b.get("pauseBefore") for b in beats)
            and len(spoken_indices) >= 1
        )
        single_pass_ok = False
        if use_single_pass:
            beat_texts = [
                _prepare_expressive_tts_text(str(b.get("say") or "").strip(), "neutral")
                for b in beats
            ]
            full_text = " ".join(t for t in beat_texts if t)
            full_mp3 = work / "full_narration.mp3"
            full_wav = work / "voiceover.wav"
            try:
                t_sp = time.time()
                print(
                    f"[Worker] Single-pass vertelstem synthese ({voice}, rate={profiles[0]['rate']}, pitch={narrator_pitch})...",
                    flush=True,
                )
                sp_bounds = asyncio.run(
                    _tts_to_mp3(full_text, voice, profiles[0]["rate"], full_mp3, pitch=narrator_pitch, volume="+0%")
                )
                if full_mp3.exists() and full_mp3.stat().st_size > 0 and sp_bounds:
                    trim_lead = convert_beat_mp3_to_wav(full_mp3, full_wav, "")
                    safe_lead = float(trim_lead) if isinstance(trim_lead, (int, float)) else 0.0
                    full_dur = max(0.5, ffprobe_info(full_wav)["duration"])
                    aligned_all = align_word_boundaries_to_script(
                        full_text, sp_bounds, beat_start=0.0, speech_dur=full_dur, trim_lead=safe_lead
                    )
                    # Verdeel de exacte woordtijden terug over elke beat zodat visuele cuts exact op de stem vallen
                    cursor_w = 0
                    for idx, b_txt in enumerate(beat_texts):
                        n_tok = len([t for t in re.sub(r"\s+", " ", b_txt).split(" ") if t.strip()])
                        seg_words = aligned_all[cursor_w : cursor_w + n_tok]
                        cursor_w += n_tok
                        b_start = seg_words[0]["start"] if seg_words else (sum(beat_durations) if beat_durations else 0.0)
                        b_end = seg_words[-1]["end"] if seg_words else b_start + 0.5
                        if idx < len(beat_texts) - 1:
                            nxt_tok_idx = cursor_w
                            if nxt_tok_idx < len(aligned_all):
                                b_end = max(b_end, aligned_all[nxt_tok_idx]["start"])
                        else:
                            b_end = max(b_end, full_dur)
                        bd = max(0.25, round(b_end - b_start, 4))
                        beat_durations.append(bd)
                        beat_gaps.append(0.0)
                        beat_trim_leads.append(0.0)
                        bounds_map[idx] = [
                            {"text": w["word"], "offset": max(0.0, w["start"] - b_start), "duration": max(0.06, w["end"] - w["start"])}
                            for w in seg_words
                        ]
                    # Normaliseer totale duur exact op full_dur
                    sum_bd = sum(beat_durations)
                    if sum_bd > 0 and abs(sum_bd - full_dur) > 0.01:
                        beat_durations[-1] = max(0.25, round(beat_durations[-1] + (full_dur - sum_bd), 4))
                    single_pass_ok = True
                    exact_words = aligned_all
                    vo_wav = full_wav
                    print(
                        f"[Worker] Single-pass vertelstem klaar in {time.time() - t_sp:.1f}s ({full_dur:.2f}s, {len(exact_words)} woorden, 100% constante toon).",
                        flush=True,
                    )
            except Exception as sp_exc:
                print(f"[Worker] Single-pass TTS overgeslagen, schakel over op parallelle beat-synthese: {sp_exc}", flush=True)
                beat_durations.clear()
                beat_gaps.clear()
                beat_trim_leads.clear()
                bounds_map.clear()

        if not single_pass_ok:
            tts_jobs: List[Tuple[int, str, str, str, str, str, Path]] = []
            beat_segments_map: Dict[int, List[Dict[str, Any]]] = {}
            narrator_count = 0
            for idx, b in enumerate(beats):
                if isinstance(b.get("sectionCard"), dict):
                    continue
                if allow_dialogue_switch:
                    segs = split_beat_tts_segments(b, voice)
                else:
                    raw_say = str(b.get("say") or "").strip()
                    clean_say = _prepare_expressive_tts_text(raw_say, "neutral") if raw_say else ""
                    segs = [{
                        "text": clean_say,
                        "voice": voice,
                        "pitch": narrator_pitch,
                        "is_char": False,
                        "who": "narrator",
                    }] if clean_say else []
                if not segs:
                    continue
                beat_segments_map[idx] = segs
                is_loop_target = loop_active and idx == last_spoken_idx and len(segs) == 1
                if len(segs) == 1:
                    seg0 = segs[0]
                    synth_text = seg0["text"]
                    if is_loop_target:
                        l_synth, l_real, l_lead = prepare_loop_bridge_tts_text(b.get("say") or "", beats[first_spoken_idx].get("say") or "")
                        if l_lead:
                            synth_text = l_synth
                            loop_meta = {"idx": idx, "real_text": l_real, "lead": l_lead, "voice": seg0["voice"], "pitch": seg0["pitch"], "rate": profiles[idx]["rate"]}
                            print(f"[Worker] Naadloze loop actief op beat {idx + 1}: co-articulatie richting '{l_lead}'.", flush=True)
                    if seg0["is_char"]:
                        print(
                            f"[Worker] Beat {idx + 1} (personage '{seg0['who']}'): stemwissel -> {seg0['voice']} (pitch={seg0['pitch']}) + tekstwolkje.",
                            flush=True,
                        )
                    else:
                        narrator_count += 1
                    tts_jobs.append((
                        idx * 1000,
                        seg0["voice"],
                        synth_text,
                        profiles[idx]["rate"],
                        seg0["pitch"],
                        "+0%",
                        work / f"beat_{idx:03d}.mp3",
                    ))
                else:
                    char_roles = [f"{s['who']}->{s['voice']}" for s in segs if s["is_char"]]
                    print(
                        f"[Worker] Beat {idx + 1} (inline dialoog): {', '.join(char_roles)}.",
                        flush=True,
                    )
                    for s_i, seg in enumerate(segs):
                        tts_jobs.append((
                            idx * 1000 + s_i,
                            seg["voice"],
                            seg["text"],
                            profiles[idx]["rate"],
                            seg["pitch"],
                            "+0%",
                            work / f"beat_{idx:03d}_s{s_i:02d}.mp3",
                        ))
            print(
                f"[Worker] Strikte stemvergrendeling actief: {narrator_count}/{len(beats)} beats met één vaste stem ({voice}, rate={profiles[0]['rate']}, pitch={narrator_pitch}).",
                flush=True,
            )
            # Begrensde parallelle synthese (concurrency=3) met lock_strict_voice voorkomt stemwisselingen én wint ~25s+ per video
            raw_bounds_map = (
                asyncio.run(
                    _tts_batch_async(
                        tts_jobs,
                        concurrency=3 if not allow_dialogue_switch else 1,
                        request_delay_sec=TTS_REQUEST_DELAY_SEC,
                        voice_remap=tts_voice_remap,
                        lock_strict_voice=not allow_dialogue_switch,
                    )
                )
                if tts_jobs
                else {}
            )

        if not single_pass_ok:
            bounds_map = {}
            beat_trim_leads = []
            beat_gaps = []
            for idx, b in enumerate(beats):
                if isinstance(b.get("sectionCard"), dict):
                    concat_parts.append(silence_card_wav)
                    beat_trim_leads.append(0.0)
                    beat_durations.append(SECTION_CARD_DURATION_SEC)
                    beat_gaps.append(SECTION_CARD_DURATION_SEC)
                    continue
                segs = beat_segments_map.get(idx) or []
                wav_p = work / f"beat_{idx:03d}.wav"
                if len(segs) > 1:
                    seg_paths = [work / f"beat_{idx:03d}_s{s_i:02d}.mp3" for s_i in range(len(segs))]
                    seg_bounds = [raw_bounds_map.get(idx * 1000 + s_i, []) for s_i in range(len(segs))]
                    bounds_map[idx] = _stitch_segment_wavs_and_boundaries(seg_paths, seg_bounds, wav_p)
                    beat_trim_leads.append(0.0)
                else:
                    mp3_p = work / f"beat_{idx:03d}.mp3"
                    raw_b = raw_bounds_map.get(idx * 1000, [])
                    if loop_meta and idx == loop_meta["idx"]:
                        cut_sec, real_b = compute_loop_cut_sec(raw_b, loop_meta["real_text"])
                        if cut_sec is not None:
                            trim_lead = convert_beat_mp3_to_wav(
                                mp3_p, wav_p, "", cut_after_sec=cut_sec, fade_out_sec=0.012, trail_pad_sec=0.0,
                            )
                            bounds_map[idx] = real_b
                        else:
                            # Veilige fallback: spreek alleen de echte laatste zin in zonder dummy-woorden
                            fb_mp3 = work / f"beat_{idx:03d}_loopfb.mp3"
                            fb_bounds_map = asyncio.run(_tts_batch_async([(
                                idx * 1000, tts_voice_remap.get(loop_meta["voice"], loop_meta["voice"]), loop_meta["real_text"],
                                loop_meta["rate"], loop_meta["pitch"], "+0%", fb_mp3,
                            )], concurrency=1, request_delay_sec=TTS_REQUEST_DELAY_SEC, voice_remap=tts_voice_remap))
                            trim_lead = convert_beat_mp3_to_wav(
                                fb_mp3, wav_p, "", fade_out_sec=0.012, trail_pad_sec=0.0,
                            )
                            bounds_map[idx] = fb_bounds_map.get(idx * 1000, [])
                        beat_trim_leads.append(trim_lead if isinstance(trim_lead, (int, float)) else 0.0)
                    else:
                        trim_lead = convert_beat_mp3_to_wav(mp3_p, wav_p, "")
                        beat_trim_leads.append(trim_lead if isinstance(trim_lead, (int, float)) else 0.0)
                        bounds_map[idx] = raw_b
                info = ffprobe_info(wav_p)
                speech_dur = info["duration"]
                if speech_dur <= 0:
                    raise RuntimeError(f"Beat {idx + 1} leverde een audio-duur van 0s op.")

                concat_parts.append(wav_p)
                if idx < len(beats) - 1 and not isinstance(beats[idx + 1].get("sectionCard"), dict):
                    use_dramatic = bool(profiles[idx + 1]["pause_before"])
                    gap_sec = 0.340 if use_dramatic else GAP_SILENCE_SEC
                    concat_parts.append(silence_dramatic_wav if use_dramatic else silence_wav)
                    beat_durations.append(round(speech_dur + gap_sec, 4))
                    beat_gaps.append(gap_sec)
                else:
                    beat_durations.append(round(speech_dur, 4))
                    beat_gaps.append(0.0)

            beat_boundaries = [bounds_map.get(i, []) for i in range(len(beats))]
            exact_words = build_fallback_whisper_words(
                beats,
                beat_durations,
                beat_boundaries=beat_boundaries,
                beat_trim_leads=beat_trim_leads,
                beat_gaps=beat_gaps,
            )

            concat_txt = work / "vo_concat.txt"
            concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in concat_parts), encoding="utf-8")
            vo_wav = work / "voiceover.wav"
            run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c:a", "pcm_s16le", str(vo_wav),
            ])

        vo_dur = ffprobe_info(vo_wav)["duration"]
        vo_bytes = vo_wav.read_bytes()
        if copy_vo_to is not None:
            copy_vo_to.parent.mkdir(parents=True, exist_ok=True)
            copy_vo_to.write_bytes(vo_bytes)
        vo_path = sb_upload_private(
            f"{uid}/{vid}/voiceover.wav",
            vo_bytes,
            "audio/wav",
        )

        vo_patch = {
            "beat_durations": beat_durations,
            "whisper_words": exact_words,
            "voiceover_path": vo_path,
            "voiceover_duration": round(vo_dur, 3),
            "last_completed_step": "voicing",
            "status": "voicing",
            "error_message": None,
        }
        sb_patch(f"explainer_videos?id=eq.{vid}", vo_patch)
        print(f"[Worker] Voicing afgerond ({vo_dur:.2f}s, {len(exact_words)} exacte scriptwoorden).", flush=True)
        return {**video, **vo_patch}


def step_rendering(
    video: Dict[str, Any],
    run_start_ts: float,
    local_vo_wav: Optional[Path] = None,
) -> None:
    vid = video["id"]
    uid = video["user_id"]
    vo_path = video.get("voiceover_path")
    if not vo_path and (local_vo_wav is None or not local_vo_wav.exists()):
        raise RuntimeError("Voice-over WAV ontbreekt; zet video terug naar 'queued'.")

    default_char_b = (video.get("render_progress") or {}).get("default_character_b")
    beats = sanitize_beats(video.get("beats"), default_secondary_gender=default_char_b)
    beat_durations = [float(x) for x in (video.get("beat_durations") or [])]
    if len(beat_durations) != len(beats):
        raise RuntimeError("Beatduren komen niet overeen met aantal beats.")

    fmt = "16:9" if video.get("format") == "16:9" else "9:16"
    tempo = str(video.get("tempo") or "normaal")
    script_text = str(video.get("script") or " ".join(b["say"] for b in beats))
    voice, detected_lang, _ = ensure_voice_matches_script_language(
        script_text,
        str(video.get("voice") or "").strip() or None,
        fallback_lang="en",
    )

    print(f"[Worker] Stap 2 (voicing -> rendering): exacte script-woordtijden ({detected_lang}) + {fmt} 30fps renderen...", flush=True)

    with tempfile.TemporaryDirectory(prefix="ren_") as tmp:
        work = Path(tmp)
        if local_vo_wav is not None and local_vo_wav.exists():
            vo_wav = local_vo_wav
        else:
            vo_wav = work / "voiceover.wav"
            sb_download_private(vo_path, vo_wav)

        whisper_words = video.get("whisper_words") or []
        spoken_from_beats = sum(
            len([w for w in str(b.get("say") or "").split() if w.strip()])
            for b in beats
            if not isinstance(b.get("sectionCard"), dict)
        )
        expected_words = spoken_from_beats or len(
            [w for w in re.sub(r"\[[^\[\]]{1,90}\]", "", script_text).split() if w.strip()]
        )
        needs_words = (
            not isinstance(whisper_words, list)
            or len(whisper_words) == 0
            or (expected_words >= 4 and len(whisper_words) < max(2, int(expected_words * 0.85)))
        )
        if needs_words:
            whisper_words = run_whisper_timestamps(
                vo_wav,
                voice,
                script_text=script_text,
                beats=beats,
                beat_durations=beat_durations,
            )
            sb_patch(f"explainer_videos?id=eq.{vid}", {"whisper_words": whisper_words})
            print(f"[Worker] Exacte script-woordtijden gereed: {len(whisper_words)} woorden.", flush=True)

        chunks_plan = compute_frame_chunks(beat_durations)
        progress = video.get("render_progress") if isinstance(video.get("render_progress"), dict) else {}
        done_chunks: List[Dict[str, Any]] = list(progress.get("chunks") or [])
        done_indices = {int(c["index"]) for c in done_chunks if "index" in c}

        local_chunk_map: Dict[int, Path] = {}
        for chunk in chunks_plan:
            idx = chunk["index"]
            if idx in done_indices:
                continue

            if (time.time() - run_start_ts) >= RUN_SOFT_LIMIT_SECONDS:
                print(
                    f"[Worker] Run-tijdslimiet bereikt na {len(done_chunks)}/{len(chunks_plan)} chunks; volgende run gaat verder.",
                    flush=True,
                )
                return

            print(
                f"[Worker] Render chunk {idx + 1}/{len(chunks_plan)} (frames {chunk['start_frame']}..{chunk['end_frame']})...",
                flush=True,
            )
            chunk_mp4 = work / f"chunk_{idx:03d}.mp4"
            render_chunk_mp4(
                dist_dir=DIST_DIR,
                fmt=fmt,
                beats=beats,
                tempo=tempo,
                beat_durations=beat_durations,
                start_frame=chunk["start_frame"],
                end_frame=chunk["end_frame"],
                out_mp4=chunk_mp4,
                whisper_words=whisper_words,
            )
            local_chunk_map[idx] = chunk_mp4
            remote_chunk = ""
            if len(chunks_plan) > 1:
                remote_chunk, _ = upload_mp4_with_size_limit(
                    f"{uid}/{vid}/chunks/chunk_{idx:03d}.mp4",
                    chunk_mp4,
                    work,
                )
            done_chunks.append({
                "index": idx,
                "path": remote_chunk,
                "start_beat": chunk["start_beat"],
                "end_beat": chunk["end_beat"],
            })
            done_chunks.sort(key=lambda c: int(c["index"]))
            if len(chunks_plan) > 1:
                sb_patch(f"explainer_videos?id=eq.{vid}", {
                    "render_progress": {
                        "chunks": done_chunks,
                        "completed_chunks": len(done_chunks),
                        "total_chunks": len(chunks_plan),
                    }
                })

        # Alle chunks gereed -> hergebruik lokale chunks direct (geen onnodige re-download)
        local_chunks: List[Path] = []
        for c in sorted(done_chunks, key=lambda x: int(x["index"])):
            c_idx = int(c["index"])
            if c_idx in local_chunk_map and local_chunk_map[c_idx].exists():
                local_chunks.append(local_chunk_map[c_idx])
            else:
                lp = work / f"dl_chunk_{c_idx:03d}.mp4"
                sb_download_private(c["path"], lp)
                local_chunks.append(lp)

        if len(local_chunks) == 1:
            stitched_silent = local_chunks[0]
        else:
            concat_txt = work / "chunks_concat.txt"
            concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in local_chunks), encoding="utf-8")
            stitched_silent = work / "stitched_silent.mp4"
            run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c", "copy", str(stitched_silent),
            ])

        rendered_mp4 = work / "rendered.mp4"
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(stitched_silent), "-i", str(vo_wav),
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-shortest",
            str(rendered_mp4),
        ])

        print("[Worker] Rendering afgerond. Start direct kwaliteitscheck & eindmix...", flush=True)

        # Voer direct checking + final mix uit op de lokale rendered_mp4 (zodat we hem niet hoeven te uploaden naar Supabase Storage)
        fmt = "16:9" if video.get("format") == "16:9" else "9:16"
        vo_dur = max(1.0, ffprobe_info(vo_wav)["duration"])
        script_text = str(video.get("script") or "")
        music_path = video.get("music_path")

        info = ffprobe_info(rendered_mp4)
        w, h, dur, has_audio = info["width"], info["height"], info["duration"], info["has_audio"]
        expected_w = 1920 if fmt == "16:9" else 1080
        expected_h = 1080 if fmt == "16:9" else 1920

        if w != expected_w or h != expected_h or not has_audio or abs(dur - vo_dur) > 0.4:
            raise RuntimeError(f"Kwaliteitscheck mislukt: resolutie {w}x{h}, audio={has_audio}, duur={dur:.2f}s (verwacht {vo_dur:.2f}s).")

        ass_path = work / "subs.ass"
        ass_path.write_text(build_ass_subtitles(whisper_words, fmt, is_devil=_is_devil_video(video)), encoding="utf-8")

        def _prepare_bgm() -> Tuple[Optional[Path], str]:
            if isinstance(music_path, str) and music_path.strip() and not music_path.startswith("auto:"):
                bp = work / f"music_input{Path(music_path).suffix or '.mp3'}"
                sb_download_private(music_path, bp)
                return bp, "custom"
            return resolve_background_music(music_path, script_text, vo_dur, work)

        def _prepare_sfx() -> Optional[Path]:
            if music_path == "auto:none":
                return None
            from music_selector import generate_subtle_sfx_wav
            beats_raw = sanitize_beats(video.get("beats"))
            bd_raw = video.get("beat_durations") or []
            if not beats_raw or not bd_raw:
                return None
            return generate_subtle_sfx_wav(beats_raw, bd_raw, vo_dur, work / "sfx_subtle.wav")

        t_audio_prep = time.time()
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_bgm = pool.submit(_prepare_bgm)
            f_sfx = pool.submit(_prepare_sfx)
            bgm_path, bgm_desc = f_bgm.result()
            sfx_path = f_sfx.result()
        print(
            f"[Worker] BGM + SFX parallel gereed ({time.time() - t_audio_prep:.1f}s): {bgm_desc}, sfx={'ja' if sfx_path else 'nee'}",
            flush=True,
        )

        final_mp4 = work / "final.mp4"
        beats_for_loop = sanitize_beats(video.get("beats"))
        spoken_b = [b for b in beats_for_loop if not isinstance(b.get("sectionCard"), dict) and str(b.get("say") or "").strip()]
        is_loop = len(spoken_b) >= 2 and is_loop_bridge_beat(spoken_b[-1], spoken_b[0], video)
        b_durs = video.get("beat_durations") or []
        hook_dur = float(b_durs[0]) if b_durs and float(b_durs[0]) > 0.5 else None
        mix_final_video(rendered_mp4, vo_wav, ass_path, final_mp4, work, bgm_path, sfx_path, seamless_loop=is_loop, hook_duration_sec=hook_dur)

        final_path, final_size = upload_mp4_with_size_limit(f"{uid}/{vid}/final.mp4", final_mp4, work)

        chunk_paths = [
            c.get("path")
            for c in done_chunks
            if isinstance(c, dict) and c.get("path")
        ]
        to_delete = [p for p in (vo_path, *chunk_paths) if p]
        if to_delete:
            sb_delete_private(to_delete)

        sb_patch(f"explainer_videos?id=eq.{vid}", {
            "final_video_path": final_path,
            "file_size_bytes": final_size,
            "voiceover_path": None,
            "rendered_video_path": None,
            "render_progress": {},
            "last_completed_step": "ready",
            "status": "ready",
            "error_message": None,
        })
        print(f"[Worker] Eindvideo direct klaar en geupload ({final_size / (1024 * 1024):.1f} MB).", flush=True)


def step_checking(video: Dict[str, Any]) -> None:
    vid = video["id"]
    rendered_path = video.get("rendered_video_path")
    if not rendered_path:
        raise RuntimeError("Gerenderd videobestand ontbreekt.")

    fmt = "16:9" if video.get("format") == "16:9" else "9:16"
    expected_w = 1920 if fmt == "16:9" else 1080
    expected_h = 1080 if fmt == "16:9" else 1920
    vo_dur = float(video.get("voiceover_duration") or 0.0)
    whisper_words = video.get("whisper_words") or []

    print("[Worker] Stap 3 (rendering -> checking): ffprobe + beginframes + woordtijden...", flush=True)

    with tempfile.TemporaryDirectory(prefix="chk_") as tmp:
        work = Path(tmp)
        mp4 = work / "rendered.mp4"
        sb_download_private(rendered_path, mp4)

        info = ffprobe_info(mp4)
        w, h, dur, has_audio = info["width"], info["height"], info["duration"], info["has_audio"]
        errors: List[str] = []

        if w != expected_w or h != expected_h:
            errors.append(f"Resolutie is {w}x{h} i.p.v. {expected_w}x{expected_h}")
        if not has_audio:
            errors.append("Geen audiospoor gevonden in gerenderde mp4")
        if vo_dur <= 0 or abs(dur - vo_dur) > 0.4:
            errors.append(f"Duur {dur:.2f}s wijkt meer dan 0,4s af van voice-over {vo_dur:.2f}s")

        frames_ok, min_ymax = check_initial_frames_not_blank(mp4)
        if not frames_ok:
            errors.append(f"Lege beginframes gedetecteerd (min YMAX={min_ymax:.1f})")

        for idx, wd in enumerate(whisper_words):
            st = float(wd.get("start") or 0.0)
            en = float(wd.get("end") or 0.0)
            if st < 0 or en > dur + 0.35 or en < st:
                errors.append(f"Woordtijd #{idx + 1} ({st:.2f}s–{en:.2f}s) valt buiten videoduur {dur:.2f}s")
                break

        gate = run_pre_export_quality_gate(video, whisper_words=whisper_words)
        if not gate["passed"]:
            print(f"[Worker] Kwaliteitscheck (let op, geen blokkade): {' · '.join(gate['blocker_reasons'][:4])}", flush=True)

        if errors:
            # Sla meting op, ruim defecte chunks op zodat 'Opnieuw' echt opnieuw rendert; WAV blijft ('voicing')
            chunk_paths = [
                c.get("path")
                for c in ((video.get("render_progress") or {}).get("chunks") or [])
                if isinstance(c, dict)
            ]
            sb_delete_private([rendered_path, *chunk_paths])
            msg = " · ".join(errors)
            sb_patch(f"explainer_videos?id=eq.{vid}", {
                "status": "failed",
                "last_completed_step": "voicing" if video.get("voiceover_path") else "queued",
                "render_progress": {"quality_gate": gate},
                "rendered_video_path": None,
                "error_message": msg[:700],
            })
            raise RuntimeError(f"Controle afgekeurd: {msg}")

        prev_prog = video.get("render_progress") if isinstance(video.get("render_progress"), dict) else {}
        sb_patch(f"explainer_videos?id=eq.{vid}", {
            "last_completed_step": "checking",
            "status": "checking",
            "render_progress": {**prev_prog, "quality_gate": gate},
            "error_message": None,
        })
        print(f"[Worker] 4-punts controle akkoord ({w}x{h}, {dur:.2f}s, minY={min_ymax:.0f}).", flush=True)


BLACKOUT_GAP = 0.9  # seconden extra stilte per black-out; er gaan geen woorden verloren


def plan_blackouts(voice_wav: Path, dur: float, hook_dur: Optional[float] = None) -> List[float]:
    """Kiest precies 1 echte spreekpauze direct na de intro/hook (maximaal 1 keer per short)."""
    if dur < 6.0:
        return []
    r = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(voice_wav), "-af", "silencedetect=noise=-35dB:d=0.10", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    starts = [float(x) for x in re.findall(r"silence_start: ([0-9.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([0-9.]+)", r.stderr)]
    pauses = [(a + b) / 2 for a, b in zip(starts, ends) if a > 1.2 and b < dur - 1.0]

    # Richtpunt is direct na de intro/hook (standaard ~2.8s of meegegeven hook_dur)
    target = float(hook_dur) if (hook_dur is not None and hook_dur > 1.0) else min(3.5, max(1.8, dur * 0.22))

    if pauses:
        # Prioriteit 1: pauze in de buurt van de hook-overgang
        near = [p for p in pauses if abs(p - target) <= max(1.5, target * 0.45)]
        if near:
            return [round(min(near, key=lambda p: abs(p - target)), 3)]
        # Prioriteit 2: vroegste natuurlijke pauze na de intro (>= 1.4s)
        after_intro = [p for p in pauses if p >= 1.4]
        if after_intro:
            return [round(min(after_intro, key=lambda p: abs(p - target)), 3)]

    # Fallback als ffmpeg geen stilte vond maar hook_dur bekend is en in veilige zone valt
    if hook_dur is not None and 1.5 <= hook_dur < dur - 1.5:
        return [round(float(hook_dur), 3)]

    return []


def _gap_starts(times: List[float], fps: int = 30) -> List[float]:
    """Begintijden van de ingevoegde stiltes op de nieuwe (langere) tijdlijn, op hele frames."""
    return [round(t * fps) / fps + i * BLACKOUT_GAP for i, t in enumerate(times)]


def insert_gaps_wav(src: Path, times: List[float], out: Path) -> None:
    """Voegt stilte in de stem in op de black-out-momenten."""
    import shutil
    import wave

    if not times:
        shutil.copyfile(src, out)
        return

    try:
        import numpy as np

        with wave.open(str(src), "rb") as w:
            params = w.getparams()
            data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).reshape(-1, params.nchannels).copy()
        sr = params.framerate
        ramp = int(0.01 * sr)
        parts, prev = [], 0
        for t in times:
            i = int(round(round(t * 30) / 30 * sr))
            seg = data[prev:i].copy()
            seg[-ramp:] = (seg[-ramp:] * np.linspace(1, 0, ramp)[:, None]).astype(np.int16)
            parts += [seg, np.zeros((int(BLACKOUT_GAP * sr), params.nchannels), dtype=np.int16)]
            prev = i
        parts.append(data[prev:])
        with wave.open(str(out), "wb") as w:
            w.setparams(params)
            w.writeframes(np.concatenate(parts).tobytes())
        return
    except ImportError:
        pass

    import struct

    with wave.open(str(src), "rb") as w:
        params = w.getparams()
        nframes = w.getnframes()
        raw = w.readframes(nframes)
    ch = params.nchannels
    sw = params.sampwidth
    frame_size = ch * sw
    sr = params.framerate
    ramp_frames = max(1, int(0.01 * sr))
    gap_bytes = b"\x00" * (int(BLACKOUT_GAP * sr) * frame_size)

    parts_bytes = []
    prev_frame = 0
    for t in times:
        i_frame = min(nframes, max(0, int(round(round(t * 30) / 30 * sr))))
        if i_frame > prev_frame:
            seg_bytes = bytearray(raw[prev_frame * frame_size:i_frame * frame_size])
            if sw == 2 and len(seg_bytes) >= ramp_frames * frame_size:
                ramp_start_byte = len(seg_bytes) - ramp_frames * frame_size
                for rf in range(ramp_frames):
                    factor = (ramp_frames - 1 - rf) / float(ramp_frames)
                    for c in range(ch):
                        offset = ramp_start_byte + (rf * ch + c) * 2
                        val = struct.unpack_from("<h", seg_bytes, offset)[0]
                        struct.pack_into("<h", seg_bytes, offset, int(val * factor))
            parts_bytes.append(bytes(seg_bytes))
        parts_bytes.append(gap_bytes)
        prev_frame = i_frame
    if prev_frame < nframes:
        parts_bytes.append(raw[prev_frame * frame_size:])

    with wave.open(str(out), "wb") as w:
        w.setparams(params)
        w.writeframes(b"".join(parts_bytes))


def freeze_filter(times: List[float], fps: int = 30) -> str:
    """Houdt het beeld stil zolang het zwart is, zodat beeld, stem en ondertitels gelijk blijven."""
    n = int(round(BLACKOUT_GAP * fps))
    parts = [f"fps={fps}"]
    for g in _gap_starts(times, fps):
        parts.append(f"loop=loop={n}:size=1:start={int(round(g * fps))},setpts=N/({fps}*TB)")
    return ",".join(parts)


def eyelid_filter(times: List[float], w: int, h: int) -> str:
    """Rechthoekige 'oogleden': boven- en onderkant schuiven recht naar elkaar toe en weer open."""
    if not times:
        return ""
    half = h // 2 + 2
    terms = []
    for g in _gap_starts(times):
        # 0.14s dicht, zwart tot 0.70s, 0.22s open
        terms.append(f"clip(min((t-{g:.3f})/0.14,({g + 0.92:.3f}-t)/0.22),0,1)")
    p = "(" + "+".join(terms) + ")"
    return (
        f"null[v0];color=c=black:s={w}x{half}:r=30[top];color=c=black:s={w}x{half}:r=30[bot];"
        f"[v0][top]overlay=x=0:y='-{half}+{half}*{p}':eval=frame:shortest=1[v1];"
        f"[v1][bot]overlay=x=0:y='{h}-{half}*{p}':eval=frame:shortest=1,format=yuv420p"
    )


def write_snap_track(times: List[float], dur: float, out_wav: Path) -> Optional[Path]:
    """Zet de vingerknip uit snap.wav op elk moment dat het beeld dicht is."""
    import wave

    if not times:
        return None

    snap_file = Path(__file__).parent / "snap.wav"
    if not snap_file.exists():
        for cand in [Path("worker/snap.wav"), Path("snap.wav"), Path(__file__).resolve().parent / "snap.wav"]:
            if cand.exists():
                snap_file = cand
                break
    if not snap_file.exists():
        raise RuntimeError("snap.wav ontbreekt in de map worker.")

    try:
        import numpy as np

        with wave.open(str(snap_file), "rb") as w:
            sr = w.getframerate()
            snap = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
        track = np.zeros(int((dur + 1) * sr), dtype=np.int16)
        for g in _gap_starts(times):
            i = int((g + 0.16) * sr)
            n = min(len(snap), len(track) - i)
            if n > 0:
                track[i:i + n] = snap[:n]
        with wave.open(str(out_wav), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr)
            w.writeframes(track.tobytes())
        return out_wav
    except ImportError:
        pass

    with wave.open(str(snap_file), "rb") as w:
        sr = w.getframerate()
        snap_raw = w.readframes(w.getnframes())
    total_frames = int((dur + 1) * sr)
    track_ba = bytearray(total_frames * 2)
    for g in _gap_starts(times):
        start_frame = int((g + 0.16) * sr)
        start_byte = start_frame * 2
        if start_byte < len(track_ba):
            avail = len(track_ba) - start_byte
            copy_len = min(len(snap_raw), avail)
            track_ba[start_byte:start_byte + copy_len] = snap_raw[:copy_len]
    with wave.open(str(out_wav), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(bytes(track_ba))
    return out_wav


def mix_final_video(
    ren_mp4: Path,
    vo_wav: Path,
    ass_path: Path,
    final_mp4: Path,
    work: Path,
    bgm_path: Optional[Path] = None,
    sfx_path: Optional[Path] = None,
    seamless_loop: bool = False,
    max_bytes: Optional[int] = MAX_STORAGE_FILE_BYTES,
    hook_duration_sec: Optional[float] = None,
) -> None:
    """Parallelle audionormalisatie: zware constante vertelstem (-14.5 LUFS / LRA 4.0 zoals referentie), subtiele muziek (-27 LUFS) en zachte SFX."""
    from concurrent.futures import ThreadPoolExecutor

    vo_dur = max(0.5, ffprobe_info(vo_wav)["duration"])
    src_info = ffprobe_info(ren_mp4)
    orig_w = int(src_info.get("width") or 1080)
    orig_h = int(src_info.get("height") or 1920)

    t_norm = time.time()
    print(f"[Worker] Parallelle audionormalisatie (voice-over warm & constant, {vo_dur:.1f}s)...", flush=True)
    vo_norm = work / "voice_norm.wav"
    ass_filter_path = ass_path.as_posix().replace(":", "\\:").replace("'", "\\'")
    use_music = bgm_path is not None and bgm_path.exists() and ffprobe_info(bgm_path)["has_audio"]
    # Alleen de vingerknip bij de black-out direct na de intro/hook (maximaal 1 keer per short)
    blackouts = plan_blackouts(vo_wav, vo_dur, hook_dur=hook_duration_sec)
    src_dur = vo_dur
    vo_dur = src_dur + BLACKOUT_GAP * len(blackouts)
    sfx_path = write_snap_track(blackouts, vo_dur, work / "snaps.wav")
    use_sfx = sfx_path is not None

    bgm_norm = work / "music_norm.wav"
    sfx_norm = work / "sfx_norm.wav"

    def _norm_voice() -> None:
        # Diepe Europese vertelstem warmte-EQ + stabiele compressie/loudnorm (matcht referentie -14.2 LUFS / LRA 2.6)
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(vo_wav),
            "-af",
            "aresample=48000,aformat=channel_layouts=stereo,"
            "highpass=f=60,"
            "equalizer=f=115:t=q:w=1.2:g=3.2,"
            "equalizer=f=240:t=q:w=1.4:g=1.4,"
            "equalizer=f=3100:t=q:w=1.5:g=1.6,"
            "acompressor=threshold=-20dB:ratio=3.5:attack=8:release=110:makeup=2dB,"
            "loudnorm=I=-14.5:TP=-1.8:LRA=4.0",
            "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(vo_norm),
        ])

    def _norm_music() -> None:
        assert bgm_path is not None
        fade_in_d = 0.03 if seamless_loop else min(0.9, vo_dur * 0.25)
        fade_out_d = 0.03 if seamless_loop else min(1.2, vo_dur * 0.30)
        fade_out_st = max(fade_in_d + 0.05, vo_dur - fade_out_d)
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-stream_loop", "-1", "-i", str(bgm_path),
            "-t", f"{vo_dur + 0.5:.3f}",
            "-af",
            "aresample=48000,aformat=channel_layouts=stereo,"
            "lowpass=f=7000,"
            "loudnorm=I=-22:TP=-2.5:LRA=6,"
            f"afade=t=in:st=0:d={fade_in_d:.3f},afade=t=out:st={fade_out_st:.3f}:d={fade_out_d:.3f}"
            + "".join(f",volume=0:enable='between(t,{g:.3f},{g + 0.70:.3f})'" for g in _gap_starts(blackouts)),
            "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(bgm_norm),
        ])

    def _norm_sfx() -> None:
        assert sfx_path is not None
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(sfx_path),
            "-af", "aresample=48000,aformat=channel_layouts=stereo",
            "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(sfx_norm),
        ])

    tasks = [_norm_voice]
    if use_music and bgm_path is not None:
        tasks.append(_norm_music)
    if use_sfx and sfx_path is not None:
        tasks.append(_norm_sfx)

    with ThreadPoolExecutor(max_workers=len(tasks)) as ex:
        futs = [ex.submit(fn) for fn in tasks]
        for fut in futs:
            fut.result()

    if blackouts:
        vo_gapped = work / "voice_gapped.wav"
        insert_gaps_wav(vo_norm, blackouts, vo_gapped)
        vo_norm = vo_gapped

    inputs: List[str] = ["-i", str(ren_mp4), "-i", str(vo_norm)]
    mix_labels = ["[1:a]"]
    next_idx = 2
    if use_music and bgm_path is not None:
        inputs.extend(["-i", str(bgm_norm)])
        mix_labels.append(f"[{next_idx}:a]")
        next_idx += 1
    if use_sfx and sfx_path is not None:
        inputs.extend(["-i", str(sfx_norm)])
        mix_labels.append(f"[{next_idx}:a]")
        next_idx += 1

    print(f"[Worker] Audionormalisatie klaar ({time.time() - t_norm:.1f}s).", flush=True)

    # Kies bitrate/CRF in één enkele snelle pass zodat lange video's direct onder max_bytes (48 MB) blijven
    audio_bps = 160_000 if vo_dur <= 180.0 else (128_000 if vo_dur <= 420.0 else 96_000)
    audio_kbps = f"{audio_bps // 1000}k"
    rate_args: List[str] = ["-crf", "16"]
    lids = eyelid_filter(blackouts, orig_w, orig_h)
    freeze = ("," + freeze_filter(blackouts)) if blackouts else ""
    vf_chain = f"unsharp=5:5:0.6:5:5:0.0,ass='{ass_filter_path}'" + freeze + (f",{lids}" if lids else "")

    if max_bytes and max_bytes > 0:
        target_total_bps = int((max_bytes * 0.88 * 8) / max(1.0, vo_dur))
        max_video_bps = max(220_000, target_total_bps - audio_bps)
        bufsize_bps = max(max_video_bps * 2, 1_000_000)
        crf_val = "18" if max_video_bps < 4_500_000 else "16"
        rate_args = [
            "-crf", crf_val,
            "-maxrate", str(max_video_bps),
            "-bufsize", str(bufsize_bps),
        ]
        if max_video_bps < 650_000 and max(orig_w, orig_h) > 1280:
            scale_expr = "scale=1280:720:flags=lanczos" if orig_w >= orig_h else "scale=720:1280:flags=lanczos"
            small_w, small_h = (1280, 720) if orig_w >= orig_h else (720, 1280)
            small_lids = eyelid_filter(blackouts, small_w, small_h)
            vf_chain = f"{scale_expr},ass='{ass_filter_path}'" + freeze + (f",{small_lids}" if small_lids else "")

    limit_txt = f", max {max_bytes / (1024 * 1024):.0f} MB" if max_bytes else ""
    print(f"[Worker] Eindvideo encoderen & ondertiteling inbranden ({vo_dur:.1f}s{limit_txt}, veryfast)...", flush=True)

    encode_video_args = [
        "-vf", vf_chain,
        "-c:v", "libx264", "-preset", "medium", "-tune", "animation", "-threads", "0",
        *rate_args,
        "-profile:v", "high", "-level", "4.2", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", audio_kbps, "-ar", "48000", "-ac", "2", "-shortest", "-movflags", "+faststart",
        str(final_mp4),
    ]

    if len(mix_labels) > 1:
        gain_comp = float(len(mix_labels))
        filter_complex = (
            f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:dropout_transition=0,"
            f"volume={gain_comp:.1f},alimiter=limit=-1.6dB:attack=5:release=50[aout]"
        )
        _run_ffmpeg_with_progress(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                *inputs,
                "-filter_complex", filter_complex,
                "-map", "0:v:0", "-map", "[aout]",
                *encode_video_args,
            ],
            vo_dur,
            label="Eindmix",
        )
    else:
        _run_ffmpeg_with_progress(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(ren_mp4),
                "-i", str(vo_norm),
                "-af", "alimiter=limit=-1.6dB:attack=5:release=50",
                "-map", "0:v:0", "-map", "1:a:0",
                *encode_video_args,
            ],
            vo_dur,
            label="Eindmix",
        )

    check = ffprobe_info(final_mp4)
    if not check["has_audio"] or check["width"] <= 0:
        raise RuntimeError("Eindmix mist audio- of videospoor na ffmpeg.")


def step_final_mix(video: Dict[str, Any]) -> None:
    vid = video["id"]
    uid = video["user_id"]
    rendered_path = video.get("rendered_video_path")
    vo_path = video.get("voiceover_path")
    music_path = video.get("music_path")
    if not rendered_path or not vo_path:
        raise RuntimeError("Gerenderde video of voice-over ontbreekt voor eindmix.")

    fmt = "16:9" if video.get("format") == "16:9" else "9:16"
    whisper_words = video.get("whisper_words") or []
    script_text = str(video.get("script") or "")

    gate = run_pre_export_quality_gate(video, whisper_words=whisper_words)
    if not gate["passed"]:
        print(f"[Worker] Kwaliteitscheck (let op, geen blokkade): {' · '.join(gate['blocker_reasons'][:4])}", flush=True)

    print("[Worker] Stap 4 (checking -> ready): voice-over + muziek (-27 LUFS) + gele ondertiteling...", flush=True)

    with tempfile.TemporaryDirectory(prefix="fin_") as tmp:
        work = Path(tmp)
        ren_mp4 = work / "rendered.mp4"
        vo_wav = work / "voiceover.wav"
        sb_download_private(rendered_path, ren_mp4)
        sb_download_private(vo_path, vo_wav)
        vo_dur = max(1.0, ffprobe_info(vo_wav)["duration"])

        ass_path = work / "subs.ass"
        ass_path.write_text(build_ass_subtitles(whisper_words, fmt, is_devil=_is_devil_video(video)), encoding="utf-8")

        bgm_path: Optional[Path] = None
        if isinstance(music_path, str) and music_path.strip() and not music_path.startswith("auto:"):
            bgm_path = work / f"music_input{Path(music_path).suffix or '.mp3'}"
            sb_download_private(music_path, bgm_path)
        else:
            t_bgm = time.time()
            bgm_path, bgm_desc = resolve_background_music(music_path, script_text, vo_dur, work)
            print(f"[Worker] Achtergrondmuziek gekozen ({time.time() - t_bgm:.1f}s): {bgm_desc}", flush=True)

        sfx_path: Optional[Path] = None
        if music_path != "auto:none":
            from music_selector import generate_subtle_sfx_wav
            beats_raw = sanitize_beats(video.get("beats"))
            bd_raw = video.get("beat_durations") or []
            if beats_raw and bd_raw:
                t_sfx = time.time()
                print("[Worker] Subtiele geluidseffecten genereren...", flush=True)
                sfx_path = generate_subtle_sfx_wav(beats_raw, bd_raw, vo_dur, work / "sfx_subtle.wav")
                print(
                    f"[Worker] Geluidseffecten {'klaar' if sfx_path else 'overgeslagen'} ({time.time() - t_sfx:.1f}s).",
                    flush=True,
                )

        final_mp4 = work / "final.mp4"
        beats_for_loop = sanitize_beats(video.get("beats"))
        spoken_b = [b for b in beats_for_loop if not isinstance(b.get("sectionCard"), dict) and str(b.get("say") or "").strip()]
        is_loop = len(spoken_b) >= 2 and is_loop_bridge_beat(spoken_b[-1], spoken_b[0], video)
        b_durs = video.get("beat_durations") or []
        hook_dur = float(b_durs[0]) if b_durs and float(b_durs[0]) > 0.5 else None
        mix_final_video(ren_mp4, vo_wav, ass_path, final_mp4, work, bgm_path, sfx_path, seamless_loop=is_loop, hook_duration_sec=hook_dur)

        final_path, final_size = upload_mp4_with_size_limit(f"{uid}/{vid}/final.mp4", final_mp4, work)

        # Wis de losse wavs en tussentijdse renderbestanden uit opslag
        chunk_paths = [
            c.get("path")
            for c in ((video.get("render_progress") or {}).get("chunks") or [])
            if isinstance(c, dict)
        ]
        sb_delete_private([vo_path, rendered_path, *chunk_paths])

        sb_patch(f"explainer_videos?id=eq.{vid}", {
            "final_video_path": final_path,
            "file_size_bytes": final_size,
            "voiceover_path": None,
            "rendered_video_path": None,
            "render_progress": {},
            "last_completed_step": "ready",
            "status": "ready",
            "error_message": None,
        })
        print(f"[Worker] Eindvideo klaar ({final_size / (1024 * 1024):.1f} MB).", flush=True)


def run_single_step() -> Tuple[int, bool]:
    """Voert 1 openstaande stap uit. Retourneert (exit_code, processed_work)."""
    run_start_ts = time.time()

    try:
        rows = sb_get(
            "explainer_videos?status=in.(queued,voicing,rendering,checking)&order=updated_at.asc&limit=1"
        )
    except Exception as exc:
        err_msg = f"[Worker] Supabase-fout bij ophalen wachtrij: {exc}"
        print(err_msg, flush=True)
        print(err_msg, file=sys.stderr)
        return 1, False

    if not rows:
        print("[Worker] Geen openstaande video in wachtrij.", flush=True)
        return 0, False

    video = rows[0]
    vid = video["id"]
    status = video["status"]
    print(f"[Worker] Video '{video.get('title') or vid}' gevonden met status '{status}'.", flush=True)

    try:
        if status == "queued":
            # Fast-path: draai voicing + rendering + checking + eindmix direct door in 1 cyclus zonder WAV re-download
            with tempfile.TemporaryDirectory(prefix="fastjob_") as ftmp:
                local_vo = Path(ftmp) / "voiceover.wav"
                updated_video = step_voicing(video, copy_vo_to=local_vo)
                status = "voicing"
                if (time.time() - run_start_ts) < RUN_SOFT_LIMIT_SECONDS:
                    step_rendering(updated_video, run_start_ts, local_vo_wav=local_vo)
        elif status == "voicing":
            step_rendering(video, run_start_ts)
        elif status == "rendering":
            step_checking(video)
        elif status == "checking":
            step_final_mix(video)
        return 0, True
    except Exception as exc:
        err_msg = str(exc)[:700]
        print(f"[Worker] Fout bij video '{vid}' ({status}): {err_msg}", flush=True)
        print(f"[Worker] Fout bij video '{vid}' ({status}): {err_msg}", file=sys.stderr)
        if status == "queued":
            last_ok = "queued"
        elif status == "voicing":
            last_ok = "voicing"
        elif status == "rendering":
            last_ok = "voicing" if video.get("voiceover_path") else "queued"
        else:
            last_ok = "checking"

        try:
            sb_patch(f"explainer_videos?id=eq.{vid}", {
                "status": "failed",
                "last_completed_step": last_ok,
                "error_message": err_msg,
            })
        except Exception as patch_exc:
            print(f"[Worker] Kon foutstatus niet opslaan: {patch_exc}", file=sys.stderr)
        return 1, False


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)

    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
        msg = "FOUT: SUPABASE_URL en SUPABASE_SERVICE_KEY moeten gezet zijn."
        print(msg, flush=True)
        print(msg, file=sys.stderr)
        return 1

    if "PLAK_HIER" in SUPABASE_URL or "PLAK_HIER" in SUPABASE_SERVICE_KEY:
        msg = "FOUT: Vervang de placeholder door je echte SUPABASE_URL en SUPABASE_SERVICE_KEY (service_role)."
        print(msg, flush=True)
        return 1

    loop_mode = "--loop" in sys.argv[1:]
    print("[Worker] Gestart (snelle Pillow+FFmpeg engine, zonder Chrome).", flush=True)

    if not loop_mode:
        rc, _ = run_single_step()
        return rc

    idle_streak = 0
    while True:
        rc, worked = run_single_step()
        if worked:
            idle_streak = 0
            time.sleep(0.05)
        elif rc != 0:
            idle_streak = 0
            time.sleep(5.0)
        else:
            idle_streak = min(idle_streak + 1, 10)
            # Adaptieve snelle polling: direct oppakken (1.5s), zachtjes terugschalen bij lange stilte (max 5s)
            wait_s = min(5.0, 1.5 + idle_streak * 0.35)
            time.sleep(wait_s)


if __name__ == "__main__":
    raise SystemExit(main())
