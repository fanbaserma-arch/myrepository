#!/usr/bin/env python3
"""
Untold_Reign - Automatic Google Colab Polling Worker
Polls strictly the dedicated `untold_reign_videos` Supabase table (never `explainer_videos`).
For each queued row:
1. Atomically claims the job (queued -> rendering)
2. Writes `story_json` to a temporary file
3. Runs `channels/Untold_Reign/run_pipeline.py --story <file> --output-dir <dir>`
4. Uploads `final.mp4` privately to Supabase Storage at `{user_id}/untold_reign/{video_id}/final.mp4`
   with automatic compression if the file exceeds the 48 MiB safety cap or returns HTTP 413
5. Updates status to `ready` (or `failed` with error details)
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

try:
    import requests
except ImportError:
    requests = None  # type: ignore[assignment]

UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
TABLE_NAME = "untold_reign_videos"
STORAGE_BUCKET = "videos"
MAX_STORAGE_FILE_BYTES = int(os.environ.get("MAX_STORAGE_FILE_BYTES", str(48 * 1024 * 1024)))
HERE = Path(__file__).resolve().parent


class StoragePayloadTooLargeError(RuntimeError):
    """Raised when Supabase Storage rejects an upload due to file size (HTTP 413 / EntityTooLarge)."""


def _require_requests() -> Any:
    if requests is None:
        raise RuntimeError("Python package 'requests' is required. Install worker/requirements.txt.")
    return requests


def _get_env_config() -> Tuple[str, str]:
    sb_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    sb_key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not sb_url or not sb_key:
        raise RuntimeError("FOUT: SUPABASE_URL en SUPABASE_SERVICE_KEY moeten gezet zijn.")
    if "PLAK_HIER" in sb_url or "PLAK_HIER" in sb_key:
        raise RuntimeError("FOUT: Vervang de placeholder door je echte SUPABASE_URL en SUPABASE_SERVICE_KEY.")
    return sb_url, sb_key


def _check_cf_secrets() -> None:
    cf_acc = os.environ.get("CF_ACCOUNT_ID", "").strip()
    cf_tok = os.environ.get("CF_API_TOKEN", "").strip()
    if not cf_acc or not cf_tok or "PLAK_HIER" in cf_acc or "PLAK_HIER" in cf_tok:
        raise RuntimeError("FOUT: CF_ACCOUNT_ID en CF_API_TOKEN moeten gezet zijn voor Cloudflare Workers AI.")


def build_storage_object_path(user_id: str, video_id: str, filename: str = "final.mp4") -> str:
    if not UUID_RE.match(str(user_id or "")):
        raise ValueError(f"Ongeldige user_id (UUID verwacht): {user_id!r}")
    if not UUID_RE.match(str(video_id or "")):
        raise ValueError(f"Ongeldige video_id (UUID verwacht): {video_id!r}")
    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", filename).lstrip(".") or "final.mp4"
    return f"{user_id}/untold_reign/{video_id}/{safe_name}"


def _sb_headers(sb_key: str, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    headers = {
        "apikey": sb_key,
        "Authorization": f"Bearer {sb_key}",
    }
    if extra:
        headers.update(extra)
    return headers


def sb_fetch_next_queued(sb_url: str, sb_key: str) -> Optional[Dict[str, Any]]:
    req = _require_requests()
    query = (
        f"{TABLE_NAME}?status=eq.queued"
        "&order=queue_order.asc.nullslast,queued_at.asc.nullslast,updated_at.asc"
        "&limit=1"
    )
    resp = req.get(
        f"{sb_url}/rest/v1/{query}",
        headers=_sb_headers(sb_key, {"Accept": "application/json"}),
        timeout=30,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Supabase GET {TABLE_NAME} mislukt ({resp.status_code}): {resp.text[:300]}")
    rows = resp.json()
    return rows[0] if isinstance(rows, list) and rows else None


def sb_patch_row(
    sb_url: str,
    sb_key: str,
    video_id: str,
    payload: Dict[str, Any],
    extra_filter: str = "",
) -> List[Dict[str, Any]]:
    if not UUID_RE.match(str(video_id or "")):
        raise ValueError(f"Ongeldige video_id: {video_id!r}")
    req = _require_requests()
    resp = req.patch(
        f"{sb_url}/rest/v1/{TABLE_NAME}?id=eq.{video_id}{extra_filter}",
        headers=_sb_headers(
            sb_key,
            {
                "Content-Type": "application/json",
                "Prefer": "return=representation",
            },
        ),
        data=json.dumps(payload),
        timeout=30,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Supabase PATCH {TABLE_NAME} mislukt ({resp.status_code}): {resp.text[:300]}")
    data = resp.json()
    return data if isinstance(data, list) else []


def claim_queued_job(sb_url: str, sb_key: str, video_id: str) -> Optional[Dict[str, Any]]:
    rows = sb_patch_row(
        sb_url,
        sb_key,
        video_id,
        {"status": "rendering", "error_message": None},
        extra_filter="&status=eq.queued",
    )
    return rows[0] if rows else None


def is_payload_too_large_response(status_code: int, body_text: str) -> bool:
    if status_code == 413:
        return True
    low = (body_text or "").lower()
    return "entitytoolarge" in low or "payload too large" in low or "maximum allowed size" in low


def sb_upload_private_mp4(sb_url: str, sb_key: str, object_path: str, file_path: Path) -> str:
    req = _require_requests()
    encoded_path = "/".join(quote(part, safe="") for part in object_path.lstrip("/").split("/"))
    url = f"{sb_url}/storage/v1/object/{STORAGE_BUCKET}/{encoded_path}"
    with open(file_path, "rb") as fh:
        resp = req.post(
            url,
            headers=_sb_headers(
                sb_key,
                {
                    "Content-Type": "video/mp4",
                    "x-upsert": "true",
                },
            ),
            data=fh,
            timeout=180,
        )
    if is_payload_too_large_response(resp.status_code, resp.text):
        raise StoragePayloadTooLargeError(f"HTTP {resp.status_code}: {resp.text[:250]}")
    if resp.status_code >= 400:
        raise RuntimeError(
            f"Storage upload '{object_path}' mislukt ({resp.status_code}): {resp.text[:300]}"
        )
    return object_path


def _probe_duration_sec(video_path: Path) -> float:
    res = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(video_path),
        ],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        return 60.0
    try:
        return max(1.0, float(res.stdout.strip()))
    except ValueError:
        return 60.0


def compress_mp4_to_max_bytes(src: Path, dst: Path, max_bytes: int) -> Path:
    duration = _probe_duration_sec(src)
    total_kbps = max(250, int((max_bytes * 8 * 0.88) / duration / 1000))
    audio_kbps = 96
    video_kbps = max(180, total_kbps - audio_kbps)
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-threads",
        "0",
        "-b:v",
        f"{video_kbps}k",
        "-maxrate",
        f"{int(video_kbps * 1.25)}k",
        "-bufsize",
        f"{int(video_kbps * 2.0)}k",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        f"{audio_kbps}k",
        "-movflags",
        "+faststart",
        str(dst),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Compressie mislukt: {res.stderr[-500:]}")
    return dst


def upload_mp4_with_limit(
    sb_url: str,
    sb_key: str,
    object_path: str,
    src_mp4: Path,
    work_dir: Path,
    max_bytes: int = MAX_STORAGE_FILE_BYTES,
) -> Tuple[str, int]:
    cur_path = src_mp4
    cur_size = cur_path.stat().st_size
    mb = 1024 * 1024

    if cur_size > max_bytes:
        print(
            f"[Untold_Reign] final.mp4 is {cur_size / mb:.1f} MB (> {max_bytes / mb:.1f} MB); comprimeren...",
            flush=True,
        )
        cur_path = compress_mp4_to_max_bytes(src_mp4, work_dir / "compressed_0.mp4", max_bytes)
        cur_size = cur_path.stat().st_size

    fallback_targets = [
        int(min(cur_size * 0.72, 36 * mb)),
        int(min(cur_size * 0.55, 24 * mb)),
        int(min(cur_size * 0.40, 16 * mb)),
    ]
    attempt = 0
    while True:
        try:
            print(f"[Untold_Reign] Uploaden naar opslag ({cur_size / mb:.1f} MB)...", flush=True)
            remote = sb_upload_private_mp4(sb_url, sb_key, object_path, cur_path)
            return remote, cur_size
        except StoragePayloadTooLargeError as exc:
            if attempt >= len(fallback_targets):
                raise RuntimeError(f"Bestand bleef te groot na compressie ({cur_size / mb:.1f} MB): {exc}") from exc
            target = max(4 * mb, fallback_targets[attempt])
            attempt += 1
            print(
                f"[Untold_Reign] Supabase weigerde {cur_size / mb:.1f} MB (413); hercomprimeer naar {target / mb:.1f} MB...",
                flush=True,
            )
            cur_path = compress_mp4_to_max_bytes(src_mp4, work_dir / f"compressed_{attempt}.mp4", target)
            cur_size = cur_path.stat().st_size


def resolve_story_payload(row: Dict[str, Any]) -> Dict[str, Any]:
    raw_story = row.get("story_json")
    if isinstance(raw_story, dict) and isinstance(raw_story.get("scenes"), list) and raw_story["scenes"]:
        return raw_story

    default_story_path = HERE / "story.json"
    template = json.loads(default_story_path.read_text(encoding="utf-8"))
    script = str(row.get("script") or "").strip()
    if not script:
        return template

    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", script) if s.strip()]
    if not sentences:
        sentences = [script]
    scenes = []
    for idx, text in enumerate(sentences, start=1):
        words = len(text.split())
        dur = round(min(6.0, max(3.0, words / 2.6)), 1)
        scenes.append({
            "id": idx,
            "duration": dur,
            "pause_after": 0.45 if idx == len(sentences) else 0.3,
            "rate": "-6%",
            "pitch": "-4Hz",
            "location": "castle_courtyard",
            "time_of_day": "dawn" if idx == len(sentences) else "night",
            "characters": ["KING" if "king" in text.lower() else "VILLAGER"],
            "action": text,
            "mood": "paradox_hook" if idx == 1 else "story_beat",
            "camera": "medium",
            "motion": "zoom_in" if idx % 2 == 1 else "zoom_out",
            "narration": text,
            "image_prompt": f"{template['style_prefix']}. Scene depicting: {text}",
        })
    return {
        "title": row.get("title") or template.get("title") or "Untold_Reign Story",
        "story_type": "fictional_fable",
        "philosophical_lesson": "",
        "historical_basis": "Queued via Untold_Reign Studio.",
        "label": "Untold_Reign · Queued Story",
        "sources": [],
        "target_duration_sec": round(sum(s["duration"] for s in scenes), 1),
        "style_prefix": template["style_prefix"],
        "character_bible": template.get("character_bible", {}),
        "scenes": scenes,
    }


def process_one_job(sb_url: str, sb_key: str, *, skip_images: bool = False) -> Tuple[int, bool]:
    try:
        candidate = sb_fetch_next_queued(sb_url, sb_key)
    except Exception as exc:
        print(f"[Untold_Reign] Fout bij ophalen wachtrij: {exc}", flush=True)
        return 1, False

    if not candidate:
        return 0, False

    vid = str(candidate.get("id") or "")
    uid = str(candidate.get("user_id") or "")
    title = str(candidate.get("title") or vid)

    claimed = claim_queued_job(sb_url, sb_key, vid)
    if not claimed:
        return 0, False

    print(f"\n[Untold_Reign] Start render voor '{title}' ({vid})", flush=True)
    t_start = time.time()

    try:
        story_payload = resolve_story_payload(claimed)
        object_path = build_storage_object_path(uid, vid, "final.mp4")

        with tempfile.TemporaryDirectory(prefix="untold_reign_") as td:
            work_dir = Path(td)
            story_path = work_dir / "story.json"
            out_dir = work_dir / "output"
            story_path.write_text(json.dumps(story_payload, indent=2, ensure_ascii=False), encoding="utf-8")

            cmd = [
                sys.executable,
                "-u",
                str(HERE / "run_pipeline.py"),
                "--story",
                str(story_path),
                "--output-dir",
                str(out_dir),
            ]
            if skip_images:
                cmd.append("--skip-images")

            res = subprocess.run(cmd)
            if res.returncode != 0:
                raise RuntimeError(f"Untold_Reign pipeline gestopt met foutcode {res.returncode}")

            final_mp4 = out_dir / "final.mp4"
            if not final_mp4.exists() or final_mp4.stat().st_size < 10_000:
                raise RuntimeError("final.mp4 ontbreekt of is leeg na renderen.")

            remote_path, file_size = upload_mp4_with_limit(sb_url, sb_key, object_path, final_mp4, work_dir)

        sb_patch_row(
            sb_url,
            sb_key,
            vid,
            {
                "status": "ready",
                "final_video_path": remote_path,
                "file_size_bytes": file_size,
                "error_message": None,
                "queue_order": None,
            },
        )
        print(
            f"[Untold_Reign] Klaar: '{title}' ({file_size / (1024 * 1024):.1f} MB in {time.time() - t_start:.1f}s).",
            flush=True,
        )
        return 0, True
    except Exception as exc:
        err_msg = str(exc)[:700]
        print(f"[Untold_Reign] FOUT bij '{title}': {err_msg}", flush=True)
        try:
            sb_patch_row(
                sb_url,
                sb_key,
                vid,
                {
                    "status": "failed",
                    "error_message": err_msg,
                },
            )
        except Exception as patch_exc:
            print(f"[Untold_Reign] Kon foutstatus niet opslaan: {patch_exc}", file=sys.stderr, flush=True)
        return 1, False


def main(argv: Optional[List[str]] = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)

    args = sys.argv[1:] if argv is None else argv
    loop_mode = "--loop" in args
    skip_images = "--skip-images" in args

    try:
        sb_url, sb_key = _get_env_config()
        _check_cf_secrets()
    except Exception as exc:
        print(str(exc), flush=True)
        print(str(exc), file=sys.stderr, flush=True)
        return 1

    print("[Untold_Reign Worker] Gestart (pollt uitsluitend tabel 'untold_reign_videos').", flush=True)

    if not loop_mode:
        rc, _ = process_one_job(sb_url, sb_key, skip_images=skip_images)
        return rc

    print("[Untold_Reign Worker] Wacht op video's in de wachtrij (elke 8s)...", flush=True)
    while True:
        rc, worked = process_one_job(sb_url, sb_key, skip_images=skip_images)
        if worked:
            time.sleep(1.0)
        else:
            time.sleep(10.0 if rc != 0 else 8.0)


if __name__ == "__main__":
    raise SystemExit(main())
