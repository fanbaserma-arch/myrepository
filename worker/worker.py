"""
AI-seriestudio Worker (GitHub Actions, CPU-only, hervatbaar)
=============================================================
Stap 1 & 2 implementatie:
- Schoon referentiebeeld maken voor personages (agnes-image-2.5-flash)
- Referentiebeeld maken voor locaties (agnes-image-2.5-flash)
- Verplichte testronde: 3 testshots genereren (agnes-video-2.5-flash, mode='reference', 720P, 9:16),
  hervatbaar via opgeslagen agnes video_id, maximaal 1 nieuwe video-aanvraag per 65s,
  kwaliteitscontrole via ffprobe + 3 frames (agnes-3.0-flash) + faster-whisper,
  en eindmontage naar 720x1280 24fps met geel oplichtende woord-ondertiteling.
"""

from __future__ import annotations

import base64
import difflib
import json
import os
import random
import re
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

AGNES_BASE = "https://apihub.agnes-ai.com"
ALLOWED_CHAT_MODEL = "agnes-3.0-flash"
ALLOWED_IMAGE_MODEL = "agnes-image-2.5-flash"
ALLOWED_VIDEO_MODEL = "agnes-video-2.5-flash"

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
AGNES_API_KEY = os.environ.get("AGNES_API_KEY", "").strip()

VIDEO_SUBMIT_COOLDOWN_SEC = 65.0
MAX_STORAGE_FILE_BYTES = 49 * 1024 * 1024  # ruim onder gratis Supabase 50 MB limiet
POLL_MAX_SECONDS_PER_RUN = 8 * 60
RUN_SOFT_LIMIT_SECONDS = 19 * 60  # stop ruim voor 25m GitHub timeout zodat status netjes bewaard blijft

_LAST_VIDEO_SUBMIT_TS = 0.0
_WHISPER_MODEL = None


class BillingError(RuntimeError):
    """Wordt gegooid zodra Agnes een betaal-, tegoed- of betaald-model-fout teruggeeft."""


class TransientApiError(RuntimeError):
    """Tijdelijke 429/503 of netwerkfout."""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------- SUPABASE REST & STORAGE (SERVICE ROLE) ----------------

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


def sb_get(path: str) -> Any:
    r = requests.get(f"{SUPABASE_URL}/rest/v1/{path}", headers=sb_headers(), timeout=30)
    r.raise_for_status()
    return r.json() if r.text else []


def sb_post(path: str, payload: Any) -> Any:
    r = requests.post(
        f"{SUPABASE_URL}/rest/v1/{path}",
        headers=sb_headers({"Prefer": "return=representation"}),
        json=payload,
        timeout=30,
    )
    r.raise_for_status()
    return r.json() if r.text else []


def sb_patch(path: str, payload: Any) -> Any:
    r = requests.patch(
        f"{SUPABASE_URL}/rest/v1/{path}",
        headers=sb_headers({"Prefer": "return=representation"}),
        json=payload,
        timeout=30,
    )
    r.raise_for_status()
    return r.json() if r.text else []


def sb_upload_bytes(bucket: str, object_path: str, data: bytes, content_type: str) -> str:
    if len(data) > MAX_STORAGE_FILE_BYTES:
        raise RuntimeError(
            f"Bestand is {len(data) / (1024*1024):.1f} MB (limiet < 50 MB voor gratis Supabase)."
        )
    headers = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Content-Type": content_type,
        "x-upsert": "true",
    }
    if SUPABASE_SERVICE_KEY.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {SUPABASE_SERVICE_KEY}"
    r = requests.post(
        f"{SUPABASE_URL}/storage/v1/object/{bucket}/{object_path}",
        headers=headers,
        data=data,
        timeout=180,
    )
    if r.status_code >= 400:
        raise RuntimeError(f"Storage upload mislukt ({r.status_code}): {r.text[:300]}")
    return f"{SUPABASE_URL}/storage/v1/object/public/{bucket}/{object_path}"


def sb_delete_storage_urls(urls: List[Optional[str]]) -> None:
    grouped: Dict[str, List[str]] = {}
    for u in urls:
        if not u:
            continue
        m = re.search(r"/storage/v1/object/public/(refs|videos)/(.+)$", u)
        if not m:
            continue
        bucket = m.group(1)
        obj_path = m.group(2).split("?")[0]
        grouped.setdefault(bucket, []).append(obj_path)

    for bucket, paths in grouped.items():
        if not paths:
            continue
        try:
            requests.delete(
                f"{SUPABASE_URL}/storage/v1/object/{bucket}",
                headers=sb_headers(),
                json={"prefixes": paths},
                timeout=30,
            )
        except Exception as exc:
            print(f"[Worker] Waarschuwing bij opschonen storage ({bucket}): {exc}")


# ---------------- AGNES API HELPERS ----------------

def agnes_headers() -> Dict[str, str]:
    return {
        "Authorization": f"Bearer {AGNES_API_KEY}",
        "Content-Type": "application/json",
    }


def _check_agnes_response_errors(resp: requests.Response) -> None:
    body_lower = (resp.text or "").lower()
    billing_keywords = (
        "insufficient_quota",
        "insufficient balance",
        "insufficient credit",
        "payment required",
        "billing",
        "no credits",
        "credit balance",
        "upgrade your plan",
        "paid tier",
    )
    if resp.status_code == 402 or any(k in body_lower for k in billing_keywords):
        raise BillingError(
            f"Agnes meldt een betaal-/tegoedmelding (HTTP {resp.status_code}). Serie is gepauzeerd."
        )
    if resp.status_code in (429, 503):
        raise TransientApiError(f"Agnes tijdelijk bezet (HTTP {resp.status_code}).")
    if resp.status_code >= 400:
        raise RuntimeError(f"Agnes API fout (HTTP {resp.status_code}): {resp.text[:400]}")


def agnes_request_with_backoff(method: str, url: str, **kwargs: Any) -> Dict[str, Any]:
    backoff = 65.0
    for attempt in range(4):
        try:
            resp = requests.request(method, url, headers=agnes_headers(), timeout=120, **kwargs)
            _check_agnes_response_errors(resp)
            return resp.json()
        except BillingError:
            raise
        except TransientApiError as err:
            if attempt >= 3:
                raise
            print(f"[Worker] {err} — wacht {int(backoff)}s voor poging {attempt + 2}...")
            time.sleep(backoff)
            backoff *= 2.0
    raise RuntimeError("Agnes aanroep mislukt na herhaalde pogingen.")


def agnes_generate_image(prompt: str, ref_urls: Optional[List[str]] = None) -> bytes:
    payload: Dict[str, Any] = {
        "model": ALLOWED_IMAGE_MODEL,
        "prompt": prompt,
        "n": 1,
    }
    clean_refs = [u for u in (ref_urls or []) if u and u.startswith("http")]
    if clean_refs:
        payload["extra_body"] = {"image": clean_refs[:5]}

    data = agnes_request_with_backoff(
        "POST",
        f"{AGNES_BASE}/v1/images/generations",
        json=payload,
    )
    items = data.get("data") or []
    if not items or not isinstance(items[0], dict):
        raise RuntimeError(f"Onverwacht antwoord van {ALLOWED_IMAGE_MODEL}: {str(data)[:250]}")

    first = items[0]
    if first.get("url"):
        img_resp = requests.get(first["url"], timeout=60)
        img_resp.raise_for_status()
        return img_resp.content
    if first.get("b64_json"):
        return base64.b64decode(first["b64_json"])
    raise RuntimeError(f"Geen afbeelding gevonden in antwoord van {ALLOWED_IMAGE_MODEL}.")


def agnes_submit_video(
    prompt: str,
    seconds: int,
    seed: int,
    image_urls: List[str],
    audio_urls: List[str],
) -> str:
    global _LAST_VIDEO_SUBMIT_TS
    elapsed = time.time() - _LAST_VIDEO_SUBMIT_TS
    if _LAST_VIDEO_SUBMIT_TS > 0 and elapsed < VIDEO_SUBMIT_COOLDOWN_SEC:
        wait_s = VIDEO_SUBMIT_COOLDOWN_SEC - elapsed
        print(f"[Worker] Rate-limit bewaking: wacht {wait_s:.1f}s voor volgende video-aanvraag...")
        time.sleep(wait_s)

    sec_clamped = max(4, min(12, int(seconds)))
    payload: Dict[str, Any] = {
        "model": ALLOWED_VIDEO_MODEL,
        "mode": "reference",
        "size": "720P",
        "aspect_ratio": "9:16",
        "seconds": str(sec_clamped),
        "seed": int(seed),
        "images": [u for u in image_urls if u][:5],
        "audios": [u for u in audio_urls if u][:3],
        "prompt": prompt,
    }
    _LAST_VIDEO_SUBMIT_TS = time.time()
    data = agnes_request_with_backoff("POST", f"{AGNES_BASE}/v1/videos", json=payload)

    vid_id = data.get("id") or data.get("video_id") or (data.get("data") or {}).get("id")
    if not vid_id:
        raise RuntimeError(f"Geen video_id ontvangen van Agnes: {str(data)[:300]}")
    return str(vid_id)


def agnes_poll_video(video_id: str) -> Tuple[str, Optional[str], Optional[str]]:
    """Retourneert (status, video_url, error_msg). Status: completed | failed | pending."""
    url = f"{AGNES_BASE}/agnesapi"
    data = agnes_request_with_backoff(
        "GET",
        url,
        params={"video_id": video_id, "model_name": ALLOWED_VIDEO_MODEL},
    )
    raw_status = str(data.get("status") or (data.get("data") or {}).get("status") or "").lower()
    if raw_status in ("completed", "succeeded", "done"):
        out_url = data.get("url") or (data.get("data") or {}).get("url")
        if not out_url:
            return "failed", None, "Agnes status is completed maar veld 'url' ontbreekt."
        return "completed", str(out_url), None
    if raw_status in ("failed", "error", "cancelled"):
        err_msg = str(data.get("error") or data.get("message") or "Agnes videogeneratie mislukt.")
        if any(k in err_msg.lower() for k in ("billing", "payment", "credit", "quota", "paid")):
            raise BillingError(err_msg)
        return "failed", None, err_msg
    return "pending", None, None


def agnes_vision_qc(
    frame_paths: List[Path],
    reference_urls: List[str],
    expected_desc: str,
) -> Tuple[bool, str]:
    """Stuurt 3 frames naar agnes-3.0-flash en valideert strikt het JSON-oordeel."""
    content: List[Dict[str, Any]] = [
        {
            "type": "text",
            "text": (
                "You are a strict video QC inspector for a vertical 9:16 narrative series.\n"
                "First come reference images of the character(s) and location. "
                "Then come 3 frames extracted from the generated video clip.\n"
                f"Expected scene: {expected_desc}\n\n"
                "Check ALL four criteria strictly:\n"
                "1. face_and_clothing_match: Character face and clothing clearly match the reference.\n"
                "2. upright: Image is upright (not sideways/upside-down).\n"
                "3. no_collage: Single cohesive scene (no split-screen, grid, or collage).\n"
                "4. no_weird_hands_or_text: No severely deformed hands/limbs and no garbled on-screen text.\n\n"
                "Respond ONLY with valid JSON matching this exact schema:\n"
                '{"face_and_clothing_match": true, "upright": true, "no_collage": true, '
                '"no_weird_hands_or_text": true, "approved": true, "reason": "short explanation in Dutch"}'
            ),
        }
    ]
    for r_url in reference_urls[:4]:
        if r_url:
            content.append({"type": "image_url", "image_url": {"url": r_url}})

    for fp in frame_paths:
        b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
        content.append({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}})

    try:
        data = agnes_request_with_backoff(
            "POST",
            f"{AGNES_BASE}/v1/chat/completions",
            json={
                "model": ALLOWED_CHAT_MODEL,
                "messages": [{"role": "user", "content": content}],
                "temperature": 0.1,
            },
        )
    except BillingError:
        raise
    except Exception as exc:
        return False, f"Visuele controle mislukt ({exc})"

    raw_text = ""
    try:
        raw_text = str(data["choices"][0]["message"]["content"]).strip()
        raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.IGNORECASE).strip()
        parsed = json.loads(raw_text)
    except Exception as exc:
        return False, f"Ongeldig JSON-controleantwoord van {ALLOWED_CHAT_MODEL}: {exc}"

    required_bools = (
        "face_and_clothing_match",
        "upright",
        "no_collage",
        "no_weird_hands_or_text",
        "approved",
    )
    if not isinstance(parsed, dict):
        return False, "Controleantwoord is geen JSON-object."
    for key in required_bools:
        if key not in parsed or not isinstance(parsed[key], bool):
            return False, f"Controleantwoord mist geldig boolean-veld '{key}'."

    reason = str(parsed.get("reason") or "Geen reden opgegeven.")
    ok = all(parsed[k] is True for k in required_bools)
    return ok, reason


# ---------------- MEDIA & QC TOOLS (FFPROBE, FFMPEG, FASTER-WHISPER) ----------------

def run_cmd(cmd: List[str]) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Commando mislukt ({cmd[0]}): {proc.stderr.strip()[:400]}")
    return proc


def ffprobe_video(mp4_path: Path) -> Tuple[int, int, float]:
    proc = run_cmd([
        "ffprobe", "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height",
        "-show_entries", "format=duration",
        "-of", "json",
        str(mp4_path),
    ])
    info = json.loads(proc.stdout or "{}")
    streams = info.get("streams") or [{}]
    width = int(streams[0].get("width") or 0)
    height = int(streams[0].get("height") or 0)
    duration = float((info.get("format") or {}).get("duration") or 0.0)
    return width, height, duration


def extract_frames(mp4_path: Path, duration: float, out_dir: Path) -> List[Path]:
    frames: List[Path] = []
    ratios = (0.15, 0.50, 0.85)
    for idx, r in enumerate(ratios):
        ts = max(0.1, min(max(0.2, duration - 0.1), duration * r))
        fp = out_dir / f"frame_{idx}.jpg"
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{ts:.2f}", "-i", str(mp4_path),
            "-frames:v", "1", "-q:v", "3", str(fp),
        ])
        if fp.exists():
            frames.append(fp)
    return frames


def get_whisper_model():
    global _WHISPER_MODEL
    if _WHISPER_MODEL is None:
        from faster_whisper import WhisperModel
        print("[Worker] faster-whisper (base, CPU int8) laden...")
        _WHISPER_MODEL = WhisperModel("base", device="cpu", compute_type="int8")
    return _WHISPER_MODEL


def transcribe_and_compare(
    mp4_path: Path,
    expected_dialogue: str,
    work_dir: Path,
) -> Tuple[bool, str, float, List[Dict[str, Any]]]:
    wav_path = work_dir / "audio_qc.wav"
    proc = subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(mp4_path), "-vn", "-ac", "1", "-ar", "16000", str(wav_path),
        ],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0 or not wav_path.exists():
        if not expected_dialogue.strip():
            return True, "", 1.0, []
        return False, "", 0.0, []

    model = get_whisper_model()
    segments, _ = model.transcribe(str(wav_path), word_timestamps=True, vad_filter=True)
    words_out: List[Dict[str, Any]] = []
    texts: List[str] = []
    for seg in segments:
        texts.append((seg.text or "").strip())
        for w in (seg.words or []):
            tok = (w.word or "").strip()
            if tok:
                words_out.append({
                    "word": tok,
                    "start": round(float(w.start), 3),
                    "end": round(float(w.end), 3),
                })

    transcript = re.sub(r"\s+", " ", " ".join(texts)).strip()
    if not expected_dialogue.strip():
        return True, transcript, 1.0, words_out

    norm_exp = re.findall(r"[a-z0-9à-ÿ']+", expected_dialogue.lower())
    norm_got = re.findall(r"[a-z0-9à-ÿ']+", transcript.lower())
    if not norm_got:
        return False, transcript, 0.0, words_out

    seq_ratio = difflib.SequenceMatcher(None, norm_exp, norm_got).ratio()
    overlap = len(set(norm_exp) & set(norm_got)) / max(1, len(set(norm_exp)))
    score = round(max(seq_ratio, overlap), 3)
    return score >= 0.45, transcript, score, words_out


def format_ass_time(sec: float) -> str:
    cs = max(0, int(round(sec * 100)))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def build_karaoke_ass_from_words(words: List[Dict[str, Any]]) -> str:
    header = """[Script Info]
ScriptType: v4.00+
PlayResX: 720
PlayResY: 1280
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,46,&H00FFFFFF,&H0000E5FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3.5,1.5,2,42,42,175,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    if not words:
        return header

    lines: List[str] = []
    chunks = [words[i : i + 4] for i in range(0, len(words), 4)]
    for chunk in chunks:
        for active_idx, active_word in enumerate(chunk):
            st = float(active_word["start"])
            en = max(st + 0.12, float(active_word["end"]))
            rendered: List[str] = []
            for j, w in enumerate(chunk):
                tok = str(w["word"]).replace("{", "").replace("}", "")
                if j == active_idx:
                    rendered.append(f"{{\\c&H0000E5FF&}}{tok}{{\\c&H00FFFFFF&}}")
                else:
                    rendered.append(tok)
            lines.append(
                f"Dialogue: 0,{format_ass_time(st)},{format_ass_time(en)},Default,,0,0,0,,{' '.join(rendered)}"
            )
    return header + "\n".join(lines) + "\n"


# ---------------- TAAKVERWERKERS (STAP 1 & 2) ----------------

def handle_billing_pause(series_list: List[Dict[str, Any]], episode_id: Optional[str], err_msg: str) -> None:
    print(f"[Worker] BETAALMELDING GEDETECTEERD: {err_msg}")
    for ser in series_list:
        sb_patch(f"series?id=eq.{ser['id']}", {
            "is_paused": True,
            "test_status": "failed" if ser.get("test_status") in ("queued", "running") else ser.get("test_status"),
            "test_error": err_msg[:800],
        })
    if episode_id:
        sb_patch(f"episodes?id=eq.{episode_id}", {
            "status": "paused",
            "error_message": err_msg[:800],
        })


def process_character_refs(user_id: str) -> int:
    rows = sb_get(f"characters?user_id=eq.{user_id}&status=eq.ref_requested&order=created_at.asc")
    count = 0
    for c in rows:
        cid = c["id"]
        print(f"[Worker] Schoon referentiebeeld maken voor personage '{c['name']}'...")
        sb_patch(f"characters?id=eq.{cid}", {"status": "ref_generating", "error_message": None})
        try:
            photos = [u for u in (c.get("photo_urls") or []) if isinstance(u, str) and u.startswith("http")]
            if not photos:
                raise RuntimeError("Geen geüploade foto's gevonden bij dit personage.")
            prompt = (
                "Clean full-body and clear upper-body character reference sheet on a neutral light gray studio background, "
                "sharp facial likeness matching the input photos, natural studio lighting, photorealistic. "
                f"Character: {c['name']}, age {c.get('age') or 'adult'}. "
                f"Appearance: {c.get('appearance') or ''}. "
                f"Fixed clothing: {c.get('fixed_clothing') or ''}. "
                "No text, no labels, single person standing naturally."
            )
            img_bytes = agnes_generate_image(prompt, photos)
            ref_url = sb_upload_bytes(
                "refs",
                f"{user_id}/characters/clean/{cid}_{int(time.time())}.jpg",
                img_bytes,
                "image/jpeg",
            )
            sb_patch(f"characters?id=eq.{cid}", {
                "reference_image_url": ref_url,
                "status": "ref_ready",
                "error_message": None,
            })
            count += 1
        except BillingError:
            sb_patch(f"characters?id=eq.{cid}", {"status": "error", "error_message": "Betaalmelding ontvangen van Agnes."})
            raise
        except Exception as exc:
            print(f"[Worker] Fout bij personage '{c['name']}': {exc}")
            sb_patch(f"characters?id=eq.{cid}", {"status": "error", "error_message": str(exc)[:600]})
    return count


def process_location_refs(user_id: str) -> int:
    rows = sb_get(f"locations?user_id=eq.{user_id}&status=eq.ref_requested&order=created_at.asc")
    count = 0
    for loc in rows:
        lid = loc["id"]
        print(f"[Worker] Referentiebeeld maken voor locatie '{loc['name']}'...")
        sb_patch(f"locations?id=eq.{lid}", {"status": "ref_generating", "error_message": None})
        try:
            prompt = (
                "Vertical 9:16 photorealistic empty film location establishing background plate, cinematic lighting, "
                "no people in foreground, no text or watermarks. "
                f"Location '{loc['name']}': {loc.get('description') or loc['name']}."
            )
            img_bytes = agnes_generate_image(prompt, None)
            ref_url = sb_upload_bytes(
                "refs",
                f"{user_id}/locations/{lid}_{int(time.time())}.jpg",
                img_bytes,
                "image/jpeg",
            )
            sb_patch(f"locations?id=eq.{lid}", {
                "reference_image_url": ref_url,
                "status": "ready",
                "error_message": None,
            })
            count += 1
        except BillingError:
            sb_patch(f"locations?id=eq.{lid}", {"status": "error", "error_message": "Betaalmelding ontvangen van Agnes."})
            raise
        except Exception as exc:
            print(f"[Worker] Fout bij locatie '{loc['name']}': {exc}")
            sb_patch(f"locations?id=eq.{lid}", {"status": "error", "error_message": str(exc)[:600]})
    return count


def build_shot_prompt_and_refs(
    shot: Dict[str, Any],
    chars_by_id: Dict[str, Dict[str, Any]],
    locs_by_id: Dict[str, Dict[str, Any]],
) -> Tuple[str, List[str], List[str]]:
    """Bouwt exact Agnes reference-prompt met <Picture N>, <Audio 1>, vaste tekst & dialoog in aanhalingstekens."""
    images: List[str] = []
    pic_notes: List[str] = []

    char_ids = [str(x) for x in (shot.get("character_ids") or [])][:2]
    speaker_id = str(shot.get("speaker_character_id") or "")
    if speaker_id and speaker_id not in char_ids:
        char_ids = [speaker_id] + char_ids[:1]

    for cid in char_ids:
        ch = chars_by_id.get(cid)
        if not ch or not ch.get("reference_image_url"):
            continue
        images.append(ch["reference_image_url"])
        idx = len(images)
        pic_notes.append(
            f"<Picture {idx}> is {ch['name']} (appearance: {ch.get('appearance', '')}; "
            f"fixed clothing: {ch.get('fixed_clothing', '')})"
        )

    loc_id = str(shot.get("location_id") or "")
    loc = locs_by_id.get(loc_id)
    if loc and loc.get("reference_image_url") and len(images) < 5:
        images.append(loc["reference_image_url"])
        idx = len(images)
        pic_notes.append(f"<Picture {idx}> is the setting ({loc['name']}: {loc.get('description', '')})")

    audios: List[str] = []
    audio_note = ""
    speaker_char = chars_by_id.get(speaker_id)
    if speaker_char and speaker_char.get("voice_sample_url"):
        audios.append(speaker_char["voice_sample_url"])
        audio_note = f"Use <Audio 1> exclusively as the voice of {speaker_char['name']}."

    dialogue = str(shot.get("dialogue") or "").strip()
    speech_part = f'{shot.get("speaker_name") or "The character"} speaks clearly: "{dialogue}".' if dialogue else "Silent emotional reaction shot, no spoken dialogue."

    prompt = (
        f"Photorealistic 9:16 live-action vertical film shot. "
        f"{' '.join(pic_notes)}. "
        f"Camera: {shot.get('camera') or 'medium shot'}. "
        f"Action: {shot.get('action') or 'natural expressive movement'}. "
        f"{speech_part} {audio_note} "
        "Keep faces and fixed clothing identical to the reference pictures, upright framing, no on-screen text or subtitles."
    ).strip()

    return prompt, images, audios


def process_single_shot(
    shot: Dict[str, Any],
    chars_by_id: Dict[str, Dict[str, Any]],
    locs_by_id: Dict[str, Dict[str, Any]],
    run_start_ts: float,
) -> bool:
    """Verwerkt 1 shot hervatbaar. Retourneert True als het shot afgerond (approved/manual_review/error) is."""
    sid = shot["id"]
    uid = shot["user_id"]
    status = shot["status"]

    if status in ("approved", "manual_review"):
        return True

    prompt, images, audios = build_shot_prompt_and_refs(shot, chars_by_id, locs_by_id)

    # 1. Nog niet ingediend -> submit bij Agnes (max 1 per 65s)
    if status in ("pending", "rejected"):
        if not images:
            sb_patch(f"shots?id=eq.{sid}", {
                "status": "error",
                "error_message": "Minimaal 1 referentiebeeld vereist voor reference-mode.",
            })
            return True

        vid_id = agnes_submit_video(
            prompt=prompt,
            seconds=int(shot.get("seconds") or 5),
            seed=int(shot.get("seed") or 42),
            image_urls=images,
            audio_urls=audios,
        )
        sb_patch(f"shots?id=eq.{sid}", {
            "prompt_used": prompt,
            "agnes_video_id": vid_id,
            "status": "submitted",
            "error_message": None,
        })
        shot["agnes_video_id"] = vid_id
        shot["status"] = "submitted"
        status = "submitted"

    # 2. Polling op opgeslagen agnes_video_id
    if status in ("submitted", "polling"):
        vid_id = shot.get("agnes_video_id")
        if not vid_id:
            sb_patch(f"shots?id=eq.{sid}", {"status": "pending"})
            return False

        sb_patch(f"shots?id=eq.{sid}", {"status": "polling"})
        poll_deadline = min(time.time() + POLL_MAX_SECONDS_PER_RUN, run_start_ts + RUN_SOFT_LIMIT_SECONDS)
        out_url: Optional[str] = None

        while time.time() < poll_deadline:
            p_status, p_url, p_err = agnes_poll_video(vid_id)
            if p_status == "completed" and p_url:
                out_url = p_url
                break
            if p_status == "failed":
                attempts = int(shot.get("attempts") or 0) + 1
                next_status = "manual_review" if attempts >= 3 else "pending"
                sb_patch(f"shots?id=eq.{sid}", {
                    "attempts": attempts,
                    "seed": random.randint(10000, 99999),
                    "agnes_video_id": None,
                    "status": next_status,
                    "error_message": p_err,
                })
                return next_status == "manual_review"
            time.sleep(12)

        if not out_url:
            # Tijdlimiet voor deze run bereikt; volgende run hervat direct met opgeslagen agnes_video_id!
            print(f"[Worker] Shot {shot['sort_order']} nog bezig bij Agnes (video_id={vid_id}); volgende run hervat.")
            return False

        # Download & sla direct op in Supabase
        dl = requests.get(out_url, timeout=180)
        dl.raise_for_status()
        vid_bytes = dl.content
        attempts = int(shot.get("attempts") or 0)
        stored_url = sb_upload_bytes(
            "videos",
            f"{uid}/shots/{sid}_a{attempts}_{int(time.time())}.mp4",
            vid_bytes,
            "video/mp4",
        )
        sb_patch(f"shots?id=eq.{sid}", {
            "video_url": stored_url,
            "status": "checking",
            "error_message": None,
        })
        shot["video_url"] = stored_url
        status = "checking"

    # 3. Kwaliteitscontrole: ffprobe + 3 frames via agnes-3.0-flash + faster-whisper
    if status == "checking":
        v_url = shot.get("video_url")
        if not v_url:
            sb_patch(f"shots?id=eq.{sid}", {"status": "pending", "agnes_video_id": None})
            return False

        with tempfile.TemporaryDirectory(prefix="qc_") as tmp:
            work = Path(tmp)
            mp4_path = work / "shot.mp4"
            dl = requests.get(v_url, timeout=180)
            dl.raise_for_status()
            mp4_path.write_bytes(dl.content)

            w, h, dur = ffprobe_video(mp4_path)
            target_sec = float(shot.get("seconds") or 5)
            ffprobe_ok = (w == 720 and h == 1280 and abs(dur - target_sec) <= 1.5)

            frames = extract_frames(mp4_path, dur, work)
            thumb_url = None
            if frames:
                thumb_url = sb_upload_bytes(
                    "refs",
                    f"{uid}/thumbs/{sid}.jpg",
                    frames[len(frames) // 2].read_bytes(),
                    "image/jpeg",
                )

            expected_desc = (
                f"Character(s): {', '.join((chars_by_id.get(str(c), {}).get('name', '') for c in (shot.get('character_ids') or [])))} "
                f"at {shot.get('location_name', '')}. Action: {shot.get('action', '')}."
            )
            vision_ok, vision_reason = agnes_vision_qc(frames, images, expected_desc)

            whisper_ok, transcript, word_ratio, words_ts = transcribe_and_compare(
                mp4_path, str(shot.get("dialogue") or ""), work
            )

            all_ok = ffprobe_ok and vision_ok and whisper_ok
            reasons: List[str] = []
            if not ffprobe_ok:
                reasons.append(f"ffprobe afwijkend ({w}x{h}, {dur:.1f}s i.p.v. 720x1280 {target_sec}s)")
            if not vision_ok:
                reasons.append(f"Beeld afgekeurd: {vision_reason}")
            if not whisper_ok:
                reasons.append(f"Spraak komt onvoldoende overeen ({int(word_ratio * 100)}%)")

            qc_payload = {
                "ffprobe_ok": ffprobe_ok,
                "width": w,
                "height": h,
                "duration": round(dur, 2),
                "vision_ok": vision_ok,
                "vision_reason": vision_reason,
                "whisper_ok": whisper_ok,
                "transcript": transcript,
                "word_match_ratio": word_ratio,
                "words": words_ts,
                "thumb_url": thumb_url,
                "reason": "Goedgekeurd op formaat, beeld en spraak." if all_ok else " · ".join(reasons),
            }

            if all_ok:
                sb_patch(f"shots?id=eq.{sid}", {
                    "qc_result": qc_payload,
                    "status": "approved",
                    "error_message": None,
                })
                return True

            attempts = int(shot.get("attempts") or 0) + 1
            if attempts >= 3:
                sb_patch(f"shots?id=eq.{sid}", {
                    "attempts": attempts,
                    "qc_result": qc_payload,
                    "status": "manual_review",
                    "error_message": qc_payload["reason"],
                })
                return True

            # Nieuwe seed voor herkansing
            sb_patch(f"shots?id=eq.{sid}", {
                "attempts": attempts,
                "seed": random.randint(10000, 99999),
                "agnes_video_id": None,
                "qc_result": qc_payload,
                "status": "pending",
                "error_message": qc_payload["reason"],
            })
            return False

    return False


def mount_episode_video(
    ep: Dict[str, Any],
    shots: List[Dict[str, Any]],
    series_row: Optional[Dict[str, Any]],
) -> None:
    """Monteert goedgekeurde shots tot 720x1280 24fps met geel oplichtende karaoke-ondertiteling en optionele muziek."""
    ep_id = ep["id"]
    uid = ep["user_id"]
    print(f"[Worker] Monteren van '{ep['title']}' ({len(shots)} shots)...")
    sb_patch(f"episodes?id=eq.{ep_id}", {"status": "mounting"})

    with tempfile.TemporaryDirectory(prefix="mount_") as tmp:
        work = Path(tmp)
        normalized_clips: List[Path] = []
        all_words: List[Dict[str, Any]] = []
        t_offset = 0.0
        old_shot_urls: List[Optional[str]] = []

        for idx, sh in enumerate(sorted(shots, key=lambda x: x["sort_order"])):
            v_url = sh.get("video_url")
            if not v_url:
                raise RuntimeError(f"Shot {sh['sort_order']} mist een videobestand.")
            old_shot_urls.append(v_url)
            raw_mp4 = work / f"raw_{idx}.mp4"
            dl = requests.get(v_url, timeout=180)
            dl.raise_for_status()
            raw_mp4.write_bytes(dl.content)

            norm_mp4 = work / f"norm_{idx}.mp4"
            run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(raw_mp4),
                "-vf", "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,fps=24,setsar=1",
                "-af", "aresample=44100,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=9",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "128k",
                str(norm_mp4),
            ])
            normalized_clips.append(norm_mp4)
            _, _, clip_dur = ffprobe_video(norm_mp4)

            qc = sh.get("qc_result") or {}
            for w in (qc.get("words") or []):
                all_words.append({
                    "word": w["word"],
                    "start": round(float(w["start"]) + t_offset, 3),
                    "end": round(float(w["end"]) + t_offset, 3),
                })
            t_offset += clip_dur

        concat_txt = work / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in normalized_clips), encoding="utf-8")
        stitched_mp4 = work / "stitched.mp4"
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:v", "copy", "-c:a", "copy", str(stitched_mp4),
        ])

        mixed_mp4 = work / "mixed.mp4"
        music_url = (series_row or {}).get("music_url")
        if music_url and str(music_url).startswith("http"):
            bgm_path = work / "bgm_input"
            m_dl = requests.get(music_url, timeout=60)
            m_dl.raise_for_status()
            bgm_path.write_bytes(m_dl.content)
            run_cmd([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(stitched_mp4),
                "-stream_loop", "-1", "-i", str(bgm_path),
                "-filter_complex",
                "[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.14[bg];"
                "[0:a]aresample=44100,aformat=channel_layouts=stereo,asplit=2[voice][sc];"
                "[bg][sc]sidechaincompress=threshold=0.02:ratio=5:attack=40:release=350[bgduck];"
                "[voice][bgduck]amix=inputs=2:duration=first:dropout_transition=2[aout]",
                "-map", "0:v:0", "-map", "[aout]",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest",
                str(mixed_mp4),
            ])
        else:
            mixed_mp4 = stitched_mp4

        ass_path = work / "subs.ass"
        ass_path.write_text(build_karaoke_ass_from_words(all_words), encoding="utf-8")

        final_mp4 = work / "final.mp4"
        run_cmd([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(mixed_mp4),
            "-vf", f"ass='{ass_path.as_posix()}'",
            "-c:v", "libx264", "-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p",
            "-c:a", "copy", "-movflags", "+faststart",
            str(final_mp4),
        ])

        final_bytes = final_mp4.read_bytes()
        final_url = sb_upload_bytes(
            "videos",
            f"{uid}/episodes/{'test' if ep.get('is_test') else ep['episode_number']}_{ep_id}_{int(time.time())}.mp4",
            final_bytes,
            "video/mp4",
        )

        # Verwijder zware losse shot-mp4's uit Supabase Storage na montage (bij testronde pas na goedkeuring/Gepost zodat opnieuw proberen per shot altijd werkt)
        if not ep.get("is_test"):
            sb_delete_storage_urls(old_shot_urls)
            for sh in shots:
                sb_patch(f"shots?id=eq.{sh['id']}", {"video_url": None})

        sb_patch(f"episodes?id=eq.{ep_id}", {
            "video_url": final_url,
            "file_size_bytes": len(final_bytes),
            "status": "ready_for_review" if ep.get("is_test") else "ready",
            "error_message": None,
        })
        if ep.get("is_test") and series_row:
            sb_patch(f"series?id=eq.{series_row['id']}", {
                "test_status": "ready_for_review",
                "test_error": None,
            })


def process_test_episodes(user_id: str, run_start_ts: float) -> None:
    eps = sb_get(
        f"episodes?user_id=eq.{user_id}&is_test=eq.true&status=in.(queued,generating_shots)&order=created_at.desc&limit=1"
    )
    if not eps:
        return

    ep = eps[0]
    ep_id = ep["id"]
    series_rows = sb_get(f"series?user_id=eq.{user_id}&order=created_at.asc&limit=1")
    series_row = series_rows[0] if series_rows else None

    sb_patch(f"episodes?id=eq.{ep_id}", {"status": "generating_shots"})
    if series_row:
        sb_patch(f"series?id=eq.{series_row['id']}", {"test_status": "running", "test_error": None})

    chars = sb_get(f"characters?user_id=eq.{user_id}")
    locs = sb_get(f"locations?user_id=eq.{user_id}")
    chars_by_id = {c["id"]: c for c in chars}
    locs_by_id = {l["id"]: l for l in locs}

    shots = sb_get(f"shots?episode_id=eq.{ep_id}&order=sort_order.asc")
    if not shots:
        sb_patch(f"episodes?id=eq.{ep_id}", {"status": "error", "error_message": "Testronde bevat geen shots."})
        return

    try:
        for sh in shots:
            if (time.time() - run_start_ts) >= RUN_SOFT_LIMIT_SECONDS:
                print("[Worker] Run-tijdslimiet bereikt; resterende shots volgen in volgende run.")
                return
            process_single_shot(sh, chars_by_id, locs_by_id, run_start_ts)

        # Herlaad actuele shot-statussen
        refreshed = sb_get(f"shots?episode_id=eq.{ep_id}&order=sort_order.asc")
        statuses = [s["status"] for s in refreshed]

        if all(st == "approved" for st in statuses):
            mount_episode_video(ep, refreshed, series_row)
        elif all(st in ("approved", "manual_review", "error") for st in statuses):
            sb_patch(f"episodes?id=eq.{ep_id}", {"status": "ready_for_review"})
            if series_row:
                sb_patch(f"series?id=eq.{series_row['id']}", {
                    "test_status": "ready_for_review",
                    "test_error": "Een of meer testshots vereisen handmatige controle onder Afleveringen.",
                })
    except BillingError as b_err:
        handle_billing_pause(series_rows, ep_id, str(b_err))
        raise


def main() -> int:
    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY or not AGNES_API_KEY:
        print("FOUT: SUPABASE_URL, SUPABASE_SERVICE_KEY en AGNES_API_KEY moeten gezet zijn in GitHub Secrets.", file=sys.stderr)
        return 1

    run_start_ts = time.time()
    print("[Worker] Gestart zonder GPU (GitHub Actions).")

    # Verzamel alle actieve eigenaars uit characters/locations/series
    user_ids: List[str] = []
    for table in ("characters", "locations", "series", "episodes"):
        rows = sb_get(f"{table}?select=user_id")
        for r in rows:
            uid = r.get("user_id")
            if uid and uid not in user_ids:
                user_ids.append(uid)

    if not user_ids:
        print("[Worker] Nog geen personages, locaties of serie gevonden.")
        return 0

    for uid in user_ids:
        run_row = sb_post("worker_runs", {
            "user_id": uid,
            "task_type": "series_tick",
            "status": "running",
            "message": "Controleren op openstaande referentiebeelden en 3 testshots…",
        })
        run_id = run_row[0]["id"] if run_row else None

        try:
            c_done = process_character_refs(uid)
            l_done = process_location_refs(uid)
            process_test_episodes(uid, run_start_ts)

            msg = f"Klaar: {c_done} personagebeeld(en), {l_done} locatiebeeld(en) verwerkt."
            if run_id:
                sb_patch(f"worker_runs?id=eq.{run_id}", {
                    "status": "completed",
                    "message": msg,
                    "finished_at": now_iso(),
                })
            print(f"[Worker] {msg}")
        except BillingError as b_err:
            if run_id:
                sb_patch(f"worker_runs?id=eq.{run_id}", {
                    "status": "paused_billing",
                    "message": str(b_err)[:500],
                    "finished_at": now_iso(),
                })
            return 0
        except Exception as exc:
            print(f"[Worker] Fout voor gebruiker: {exc}", file=sys.stderr)
            if run_id:
                sb_patch(f"worker_runs?id=eq.{run_id}", {
                    "status": "error",
                    "message": str(exc)[:500],
                    "finished_at": now_iso(),
                })
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
