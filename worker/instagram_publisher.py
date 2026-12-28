"""
Instagram Graph API Reels publisher + dual-platform scheduled_posts dispatcher.

Verwachte server-side environment variables (GitHub Secrets — nooit in de browser):
  - INSTAGRAM_USER_ID         (ID van het Instagram Business/Creator-account)
  - INSTAGRAM_ACCESS_TOKEN    (long-lived Meta access token met instagram_content_publish)
  - INSTAGRAM_GRAPH_VERSION   (optioneel, standaard "v21.0")
"""

from __future__ import annotations

import io
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import requests

INSTAGRAM_MAX_CAPTION = 2200
INSTAGRAM_MAX_HASHTAGS = 30
DEFAULT_GRAPH_VERSION = "v21.0"


def _redact_secret(text: str, secret: str) -> str:
    if not text:
        return ""
    out = str(text)
    if secret and len(secret) >= 6:
        out = out.replace(secret, "[REDACTED]")
    return out[:360]


def compose_instagram_caption(caption: str, hashtags: Optional[List[str]] = None) -> str:
    clean_caption = str(caption or "").strip()
    tags_out: List[str] = []
    seen = set()
    for raw in (hashtags or []):
        tag = str(raw or "").strip().lstrip("#")
        if not tag:
            continue
        low = tag.lower()
        if low in seen:
            continue
        seen.add(low)
        tags_out.append(f"#{tag}")
        if len(tags_out) >= INSTAGRAM_MAX_HASHTAGS:
            break

    if not tags_out:
        return clean_caption[:INSTAGRAM_MAX_CAPTION]

    caption_low = clean_caption.lower()
    missing = [t for t in tags_out if t.lower() not in caption_low]
    suffix = ("\n\n" + " ".join(missing)) if missing else ""
    combined = f"{clean_caption}{suffix}".strip()
    if len(combined) <= INSTAGRAM_MAX_CAPTION:
        return combined
    max_body = max(0, INSTAGRAM_MAX_CAPTION - len(suffix) - 1)
    return f"{clean_caption[:max_body].strip()}{suffix}".strip()


def derive_overall_status(
    platforms: List[str],
    yt_status: str,
    ig_status: str,
) -> str:
    active: List[str] = []
    if "youtube" in platforms:
        active.append(yt_status)
    if "instagram" in platforms:
        active.append(ig_status)
    if not active:
        return "cancelled"
    if any(s == "publishing" for s in active):
        return "publishing"
    done_set = {"posted", "scheduled"}
    done_count = sum(1 for s in active if s in done_set)
    failed_count = sum(1 for s in active if s == "failed")
    if done_count == len(active):
        return "posted" if all(s == "posted" for s in active) else "scheduled"
    if done_count > 0 and failed_count > 0:
        return "partial"
    if failed_count == len(active):
        return "failed"
    return "scheduled"


def _is_due_for_instagram(scheduled_at_raw: str, publish_now: bool, now_utc: Optional[datetime] = None) -> bool:
    if publish_now:
        return True
    if not scheduled_at_raw:
        return True
    try:
        dt = datetime.fromisoformat(str(scheduled_at_raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        ref = now_utc or datetime.now(timezone.utc)
        # Allow a tiny 2-minute early window to compensate for cron jitter
        return (dt - ref).total_seconds() <= 120
    except ValueError:
        return False


def _create_signed_storage_url(
    supabase_url: str,
    service_key: str,
    object_path: str,
    expires_in: int = 3600,
) -> str:
    clean_path = str(object_path).lstrip("/")
    r = requests.post(
        f"{supabase_url}/storage/v1/object/sign/videos/{clean_path}",
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
        },
        json={"expiresIn": expires_in},
        timeout=30,
    )
    r.raise_for_status()
    data = r.json() or {}
    signed_rel = str(data.get("signedURL") or data.get("signedUrl") or "")
    if not signed_rel:
        raise RuntimeError("Supabase gaf geen signed URL terug voor het mediabestand.")
    if signed_rel.startswith("http://") or signed_rel.startswith("https://"):
        return signed_rel
    if not signed_rel.startswith("/storage/v1"):
        signed_rel = f"/storage/v1{signed_rel if signed_rel.startswith('/') else '/' + signed_rel}"
    return f"{supabase_url}{signed_rel}"


def _convert_image_bytes_to_jpeg(raw_bytes: bytes, out_path: Path, max_bytes: int = 1_900_000) -> Optional[Path]:
    """Converts PNG/WebP/JPEG bytes into a compliant JPEG file (<= 2 MB for YouTube thumbnails)."""
    if not raw_bytes:
        return None
    try:
        from PIL import Image  # type: ignore

        with Image.open(io.BytesIO(raw_bytes)) as img:
            rgb = img.convert("RGB")
            for quality in (92, 84, 74, 62):
                buf = io.BytesIO()
                rgb.save(buf, format="JPEG", quality=quality, optimize=True)
                data = buf.getvalue()
                if len(data) <= max_bytes or quality == 62:
                    out_path.write_bytes(data)
                    return out_path
    except Exception:
        # Fallback: write raw bytes if already JPEG
        if raw_bytes[:3] == b"\xff\xd8\xff":
            out_path.write_bytes(raw_bytes)
            return out_path
    return None


def publish_reel_to_instagram(
    ig_user_id: str,
    access_token: str,
    video_url: str,
    caption: str,
    cover_url: Optional[str] = None,
    share_to_feed: bool = True,
    thumb_offset_ms: int = 0,
    graph_version: Optional[str] = None,
    poll_interval_sec: float = 5.0,
    max_poll_attempts: int = 36,
) -> Dict[str, Any]:
    """
    Publiceert een video als Instagram Reel via de officiële Meta Instagram Graph API.
    Retourneert {"media_id": str, "permalink": str | None}.
    """
    ver = (graph_version or os.environ.get("INSTAGRAM_GRAPH_VERSION") or DEFAULT_GRAPH_VERSION).strip()
    base = f"https://graph.facebook.com/{ver}"

    create_payload: Dict[str, Any] = {
        "media_type": "REELS",
        "video_url": video_url,
        "caption": caption[:INSTAGRAM_MAX_CAPTION],
        "share_to_feed": "true" if share_to_feed else "false",
        "access_token": access_token,
    }
    if cover_url:
        create_payload["cover_url"] = cover_url
    elif thumb_offset_ms and int(thumb_offset_ms) > 0:
        create_payload["thumb_offset"] = str(int(thumb_offset_ms))

    create_r = requests.post(
        f"{base}/{ig_user_id}/media",
        data=create_payload,
        timeout=60,
    )
    if create_r.status_code >= 400:
        raise RuntimeError(
            f"Instagram container aanmaken mislukt ({create_r.status_code}): "
            f"{_redact_secret(create_r.text, access_token)}"
        )
    creation_id = str((create_r.json() or {}).get("id") or "").strip()
    if not creation_id:
        raise RuntimeError("Instagram gaf geen creation_id terug.")

    # Poll until Instagram finishes downloading & transcoding the video
    status_code = "IN_PROGRESS"
    for _ in range(max_poll_attempts):
        st_r = requests.get(
            f"{base}/{creation_id}",
            params={
                "fields": "status_code,status",
                "access_token": access_token,
            },
            timeout=30,
        )
        if st_r.status_code >= 400:
            raise RuntimeError(
                f"Instagram status check mislukt ({st_r.status_code}): "
                f"{_redact_secret(st_r.text, access_token)}"
            )
        st_data = st_r.json() or {}
        status_code = str(st_data.get("status_code") or "").upper()
        if status_code == "FINISHED":
            break
        if status_code in ("ERROR", "EXPIRED"):
            detail = _redact_secret(str(st_data.get("status") or status_code), access_token)
            raise RuntimeError(f"Instagram videoverwerking mislukt ({status_code}): {detail}")
        time.sleep(poll_interval_sec)

    if status_code != "FINISHED":
        raise RuntimeError(
            f"Instagram videoverwerking duurde te lang (laatste status: {status_code}). Probeer later opnieuw."
        )

    pub_r = requests.post(
        f"{base}/{ig_user_id}/media_publish",
        data={
            "creation_id": creation_id,
            "access_token": access_token,
        },
        timeout=60,
    )
    if pub_r.status_code >= 400:
        raise RuntimeError(
            f"Instagram publiceren mislukt ({pub_r.status_code}): "
            f"{_redact_secret(pub_r.text, access_token)}"
        )
    media_id = str((pub_r.json() or {}).get("id") or "").strip()
    if not media_id:
        raise RuntimeError("Instagram gaf geen media_id terug na publicatie.")

    permalink: Optional[str] = None
    try:
        perm_r = requests.get(
            f"{base}/{media_id}",
            params={"fields": "permalink", "access_token": access_token},
            timeout=20,
        )
        if perm_r.status_code == 200:
            raw_link = str((perm_r.json() or {}).get("permalink") or "").strip()
            if raw_link.startswith("https://"):
                permalink = raw_link
    except Exception:
        permalink = None

    return {"media_id": media_id, "permalink": permalink}


def _patch_scheduled_post(
    supabase_url: str,
    service_key: str,
    post_id: str,
    patch: Dict[str, Any],
) -> None:
    requests.patch(
        f"{supabase_url}/rest/v1/scheduled_posts",
        params={"id": f"eq.{post_id}"},
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
        },
        json=patch,
        timeout=30,
    )


def process_scheduled_posts(
    supabase_url: str,
    service_key: str,
    yt_token: Optional[str],
    upload_youtube_fn: Callable[..., str],
    future_iso_fn: Callable[[Optional[str]], Optional[str]],
    extract_beat_thumb_fn: Callable[..., Optional[Path]],
    ig_user_id: Optional[str] = None,
    ig_access_token: Optional[str] = None,
    dry_run: bool = False,
) -> int:
    """
    Verwerkt alle openstaande rijen uit `scheduled_posts` voor zowel YouTube als Instagram.
    Retourneert het aantal verwerkte rijen.
    """
    ig_uid = (ig_user_id if ig_user_id is not None else os.environ.get("INSTAGRAM_USER_ID", "")).strip()
    ig_tok = (ig_access_token if ig_access_token is not None else os.environ.get("INSTAGRAM_ACCESS_TOKEN", "")).strip()

    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    r = requests.get(
        f"{supabase_url}/rest/v1/scheduled_posts",
        params={
            "select": "*",
            "status": "in.(scheduled,publishing)",
            "order": "scheduled_at.asc",
            "limit": "20",
        },
        headers=headers,
        timeout=30,
    )
    if r.status_code in (400, 404):
        print("[Publish] Tabel scheduled_posts ontbreekt nog in Supabase. Sla over.", flush=True)
        return 0
    r.raise_for_status()
    posts = r.json() or []
    if not posts:
        print("[Publish] Geen openstaande geplande posts in wachtrij.", flush=True)
        return 0

    processed = 0
    import tempfile

    for post in posts:
        post_id = str(post.get("id") or "")
        video_id = str(post.get("video_id") or "")
        if not post_id or not video_id:
            continue

        platforms = [str(p).lower() for p in (post.get("platforms") or [])]
        want_yt = "youtube" in platforms
        want_ig = "instagram" in platforms
        publish_now = bool(post.get("publish_now"))
        scheduled_at_raw = str(post.get("scheduled_at") or "")

        yt_status = str(post.get("youtube_status") or ("pending" if want_yt else "skipped"))
        ig_status = str(post.get("instagram_status") or ("pending" if want_ig else "skipped"))

        # Check if anything actually needs to run right now
        yt_should_run = want_yt and yt_status == "pending"
        ig_should_run = want_ig and ig_status == "pending" and _is_due_for_instagram(scheduled_at_raw, publish_now)
        if not yt_should_run and not ig_should_run:
            continue

        # Load linked explainer_video
        vr = requests.get(
            f"{supabase_url}/rest/v1/explainer_videos",
            params={"select": "*", "id": f"eq.{video_id}", "limit": "1"},
            headers=headers,
            timeout=30,
        )
        if vr.status_code != 200 or not (vr.json() or []):
            print(f"[Publish] Gekoppelde video {video_id} niet gevonden voor post {post_id}.", flush=True)
            continue
        video_row = vr.json()[0]
        final_path = video_row.get("final_video_path")
        if not final_path:
            print(f"[Publish] Video {video_id} heeft nog geen gerenderde MP4; wacht op render.", flush=True)
            continue

        if dry_run:
            print(f"[Publish] Dry-run: zou post {post_id} verwerken (YT={yt_should_run}, IG={ig_should_run}).", flush=True)
            processed += 1
            continue

        patch: Dict[str, Any] = {}
        yt_video_id = post.get("youtube_video_id")
        yt_url = post.get("youtube_url")
        yt_error = post.get("youtube_error")
        ig_media_id = post.get("instagram_media_id")
        ig_permalink = post.get("instagram_permalink")
        ig_error = post.get("instagram_error")

        thumb_storage_path = post.get("thumbnail_path")
        thumb_mode = str(post.get("thumbnail_mode") or "custom")
        thumb_beat_idx = int(post.get("thumbnail_beat_index") or 0)

        with tempfile.TemporaryDirectory(prefix="dualpub_") as tmp:
            work = Path(tmp)
            local_mp4: Optional[Path] = None
            local_thumb_jpg: Optional[Path] = None
            signed_cover_url: Optional[str] = None

            if thumb_storage_path:
                try:
                    th_dl = requests.get(
                        f"{supabase_url}/storage/v1/object/videos/{str(thumb_storage_path).lstrip('/')}",
                        headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
                        timeout=60,
                    )
                    if th_dl.status_code == 200 and th_dl.content:
                        local_thumb_jpg = _convert_image_bytes_to_jpeg(th_dl.content, work / "custom_thumb.jpg")
                except Exception as exc:
                    print(f"[Publish] Eigen thumbnail ophalen overgeslagen: {exc}", flush=True)

            # ---- YOUTUBE ----
            if yt_should_run:
                if not yt_token:
                    yt_error = "YouTube-secrets ontbreken of token is verlopen."
                    yt_status = "failed"
                else:
                    try:
                        dl = requests.get(
                            f"{supabase_url}/storage/v1/object/videos/{str(final_path).lstrip('/')}",
                            headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
                            timeout=180,
                        )
                        dl.raise_for_status()
                        local_mp4 = work / "final.mp4"
                        local_mp4.write_bytes(dl.content)

                        if not local_thumb_jpg and thumb_mode == "beat":
                            local_thumb_jpg = extract_beat_thumb_fn(
                                local_mp4,
                                video_row.get("beats") or [],
                                str(video_row.get("tempo") or "snel"),
                                thumb_beat_idx,
                                work / "beat_thumb.jpg",
                            )

                        yt_cfg = post.get("youtube_settings") or {}
                        future_iso = None if publish_now else future_iso_fn(scheduled_at_raw)
                        new_yt_id = upload_youtube_fn(
                            access_token=yt_token,
                            mp4_path=local_mp4,
                            thumbnail_path=local_thumb_jpg,
                            title=str(yt_cfg.get("title") or video_row.get("title") or "Short"),
                            description=str(yt_cfg.get("description") or ""),
                            tags=list(yt_cfg.get("tags") or ["shorts"]),
                            privacy_status=str(yt_cfg.get("privacyStatus") or "public"),
                            publish_at_iso=future_iso,
                        )
                        yt_video_id = new_yt_id
                        is_short = str(video_row.get("format") or "9:16") == "9:16"
                        yt_url = f"https://youtube.com/shorts/{new_yt_id}" if is_short else f"https://youtu.be/{new_yt_id}"
                        yt_status = "scheduled" if future_iso else "posted"
                        yt_error = None
                        print(f"[Publish] YouTube {yt_status}: {yt_url}", flush=True)
                    except Exception as exc:
                        yt_status = "failed"
                        yt_error = str(exc)[:360]
                        print(f"[Publish] YouTube mislukt voor {post_id}: {yt_error}", flush=True)

            # ---- INSTAGRAM REELS ----
            if ig_should_run:
                if not ig_uid or not ig_tok:
                    ig_error = "INSTAGRAM_USER_ID of INSTAGRAM_ACCESS_TOKEN ontbreekt in GitHub Secrets."
                    ig_status = "failed"
                else:
                    try:
                        signed_video_url = _create_signed_storage_url(
                            supabase_url, service_key, str(final_path), expires_in=3600
                        )
                        if thumb_storage_path:
                            try:
                                signed_cover_url = _create_signed_storage_url(
                                    supabase_url, service_key, str(thumb_storage_path), expires_in=3600
                                )
                            except Exception:
                                signed_cover_url = None
                        elif local_thumb_jpg and local_thumb_jpg.exists():
                            # Upload extracted beat frame briefly so Meta can fetch cover_url
                            tmp_cover_path = f"{video_row.get('user_id')}/{video_id}/ig_cover_{post_id}.jpg"
                            up_cov = requests.post(
                                f"{supabase_url}/storage/v1/object/videos/{tmp_cover_path}",
                                headers={
                                    "apikey": service_key,
                                    "Authorization": f"Bearer {service_key}",
                                    "Content-Type": "image/jpeg",
                                    "x-upsert": "true",
                                },
                                data=local_thumb_jpg.read_bytes(),
                                timeout=60,
                            )
                            if up_cov.status_code < 400:
                                signed_cover_url = _create_signed_storage_url(
                                    supabase_url, service_key, tmp_cover_path, expires_in=3600
                                )

                        ig_cfg = post.get("instagram_settings") or {}
                        caption = compose_instagram_caption(
                            str(ig_cfg.get("caption") or video_row.get("title") or ""),
                            list(ig_cfg.get("hashtags") or []),
                        )
                        ig_res = publish_reel_to_instagram(
                            ig_user_id=ig_uid,
                            access_token=ig_tok,
                            video_url=signed_video_url,
                            caption=caption,
                            cover_url=signed_cover_url,
                            share_to_feed=bool(ig_cfg.get("shareToFeed", True)),
                            thumb_offset_ms=int(ig_cfg.get("thumbOffsetMs") or 0),
                        )
                        ig_media_id = ig_res["media_id"]
                        ig_permalink = ig_res.get("permalink")
                        ig_status = "posted"
                        ig_error = None
                        print(f"[Publish] Instagram Reel gepost: {ig_permalink or ig_media_id}", flush=True)
                    except Exception as exc:
                        ig_status = "failed"
                        ig_error = _redact_secret(str(exc), ig_tok)
                        print(f"[Publish] Instagram mislukt voor {post_id}: {ig_error}", flush=True)

        overall_status = derive_overall_status(platforms, yt_status, ig_status)
        patch = {
            "status": overall_status,
            "youtube_status": yt_status,
            "instagram_status": ig_status,
            "youtube_video_id": yt_video_id,
            "youtube_url": yt_url,
            "youtube_error": yt_error,
            "instagram_media_id": ig_media_id,
            "instagram_permalink": ig_permalink,
            "instagram_error": ig_error,
        }
        _patch_scheduled_post(supabase_url, service_key, post_id, patch)
        processed += 1

    return processed
