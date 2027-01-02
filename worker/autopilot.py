"""
Volledige Zero-Colab Autopilot voor AI-seriestudio (draait gratis op GitHub Actions).
1. Leest autopilot_settings en recente Shorts/analytics uit Supabase.
2. Vernieuwt (indien YouTube Refresh Token secrets aanwezig zijn) echte YouTube Analytics data.
3. Genereert een retentie-geoptimaliseerde Short met vaste kanaalstem als de autopilot aanstaat
   en de geplande intervaltijd verstreken is.
4. Rendert de MP4 puur met Python (geen Chrome/Colab nodig), kiest automatisch de beste thumbnail
   en doet de pre-publish Hook/Retention Audit.
5. Uploadt (alleen als auto_publish=true en secrets gezet zijn) de Short + thumbnail naar YouTube
   en schrijft het resultaat terug naar Supabase.
"""

from __future__ import annotations

import json
import os
import random
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import instagram_publisher  # noqa: E402

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "")
YT_CLIENT_ID = os.environ.get("YOUTUBE_CLIENT_ID", "")
YT_CLIENT_SECRET = os.environ.get("YOUTUBE_CLIENT_SECRET", "")
YT_REFRESH_TOKEN = os.environ.get("YOUTUBE_REFRESH_TOKEN", "")
IG_USER_ID = os.environ.get("INSTAGRAM_USER_ID", "").strip()
IG_ACCESS_TOKEN = os.environ.get("INSTAGRAM_ACCESS_TOKEN", "").strip()
WHATSAPP_PHONE = os.environ.get("WHATSAPP_PHONE", "").strip()
WHATSAPP_CALLMEBOT_APIKEY = os.environ.get("WHATSAPP_CALLMEBOT_APIKEY", "").strip()
WHATSAPP_WEBHOOK_URL = os.environ.get("WHATSAPP_WEBHOOK_URL", "").strip()
DRY_RUN = os.environ.get("AUTOPILOT_DRY_RUN", "").lower() in ("1", "true", "yes")
AUTOPILOT_MODE = (os.environ.get("AUTOPILOT_MODE", "auto") or "auto").strip().lower()


def _sb_headers(extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    h = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
    }
    if extra:
        h.update(extra)
    return h


def _parse_iso_duration(iso: str) -> int:
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    if not m:
        return 0
    return int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + int(m.group(3) or 0)


def refresh_youtube_access_token() -> Optional[str]:
    if not (YT_CLIENT_ID and YT_CLIENT_SECRET and YT_REFRESH_TOKEN):
        return None
    r = requests.post(
        "https://oauth2.googleapis.com/token",
        data={
            "client_id": YT_CLIENT_ID,
            "client_secret": YT_CLIENT_SECRET,
            "refresh_token": YT_REFRESH_TOKEN,
            "grant_type": "refresh_token",
        },
        timeout=30,
    )
    if r.status_code >= 400:
        print(f"[Autopilot] YouTube token vernieuwen mislukt ({r.status_code}): {r.text[:240]}", flush=True)
        return None
    return r.json().get("access_token")


def fetch_youtube_channel_shorts(access_token: str, max_results: int = 50) -> List[Dict[str, Any]]:
    headers = {"Authorization": f"Bearer {access_token}"}
    ch_r = requests.get(
        "https://www.googleapis.com/youtube/v3/channels",
        params={"part": "contentDetails,snippet,statistics", "mine": "true"},
        headers=headers,
        timeout=30,
    )
    ch_r.raise_for_status()
    items = ch_r.json().get("items") or []
    if not items:
        return []
    uploads_id = items[0]["contentDetails"]["relatedPlaylists"]["uploads"]

    pl_r = requests.get(
        "https://www.googleapis.com/youtube/v3/playlistItems",
        params={"part": "contentDetails", "playlistId": uploads_id, "maxResults": min(50, max(1, max_results))},
        headers=headers,
        timeout=30,
    )
    pl_r.raise_for_status()
    vid_ids = [i["contentDetails"]["videoId"] for i in (pl_r.json().get("items") or [])]
    if not vid_ids:
        return []

    v_r = requests.get(
        "https://www.googleapis.com/youtube/v3/videos",
        params={"part": "snippet,contentDetails,statistics", "id": ",".join(vid_ids[:50])},
        headers=headers,
        timeout=30,
    )
    v_r.raise_for_status()
    raw_videos = v_r.json().get("items") or []

    # YouTube Analytics retentie (365 dagen) — sort + maxResults zijn verplicht bij dimensions=video
    apv_map: Dict[str, Dict[str, Any]] = {}
    end_d = datetime.now(timezone.utc).date()
    start_d = end_d - timedelta(days=365)

    base_an = requests.get(
        "https://youtubeanalytics.googleapis.com/v2/reports",
        params={
            "ids": "channel==MINE",
            "startDate": start_d.isoformat(),
            "endDate": end_d.isoformat(),
            "metrics": "views,averageViewDuration,averageViewPercentage,subscribersGained",
            "dimensions": "video",
            "sort": "-views",
            "maxResults": 200,
        },
        headers=headers,
        timeout=30,
    )
    if base_an.status_code == 200:
        for row in (base_an.json().get("rows") or []):
            if len(row) >= 5:
                apv_map[str(row[0])] = {
                    "views": float(row[1] or 0),
                    "avg_view_duration_sec": float(row[2] or 0),
                    "avg_view_percentage": float(row[3] or 0),
                    "subscribers_gained": float(row[4] or 0),
                }
    else:
        print(
            f"[Autopilot] YouTube Analytics (basis APV) gaf HTTP {base_an.status_code}: {base_an.text[:220]}",
            flush=True,
        )

    # Optionele Shorts-metrics (engagedViews, shares, subscribersLost) los ophalen zodat basis-APV niet faalt
    if apv_map or base_an.status_code == 200:
        ext_an = requests.get(
            "https://youtubeanalytics.googleapis.com/v2/reports",
            params={
                "ids": "channel==MINE",
                "startDate": start_d.isoformat(),
                "endDate": end_d.isoformat(),
                "metrics": "engagedViews,shares,subscribersLost",
                "dimensions": "video",
                "sort": "-engagedViews",
                "maxResults": 200,
            },
            headers=headers,
            timeout=30,
        )
        if ext_an.status_code == 200:
            for row in (ext_an.json().get("rows") or []):
                if len(row) >= 4:
                    vid_key = str(row[0])
                    if vid_key in apv_map:
                        apv_map[vid_key]["engaged_views"] = float(row[1] or 0)
                        apv_map[vid_key]["shares"] = float(row[2] or 0)
                        apv_map[vid_key]["subscribers_lost"] = float(row[3] or 0)

    # Per-video fallback (zonder dimensions=video) voor eventuele Shorts buiten top 200
    if base_an.status_code == 200:
        for vid in [v for v in vid_ids if v not in apv_map][:20]:
            one_r = requests.get(
                "https://youtubeanalytics.googleapis.com/v2/reports",
                params={
                    "ids": "channel==MINE",
                    "startDate": start_d.isoformat(),
                    "endDate": end_d.isoformat(),
                    "metrics": "views,averageViewDuration,averageViewPercentage,subscribersGained",
                    "filters": f"video=={vid}",
                },
                headers=headers,
                timeout=20,
            )
            if one_r.status_code == 200:
                rows = one_r.json().get("rows") or []
                if rows and len(rows[0]) >= 4:
                    r0 = rows[0]
                    apv_map[vid] = {
                        "views": float(r0[0] or 0),
                        "avg_view_duration_sec": float(r0[1] or 0),
                        "avg_view_percentage": float(r0[2] or 0),
                        "subscribers_gained": float(r0[3] or 0),
                    }

    # Haal per-video retentiecurve op (elapsedVideoTimeRatio) voor de top 15 Shorts
    retention_map: Dict[str, List[Dict[str, float]]] = {}
    ranked_for_curve = sorted(
        raw_videos,
        key=lambda v: int((v.get("statistics") or {}).get("viewCount") or 0),
        reverse=True,
    )
    for v in ranked_for_curve[:15]:
        vid = str(v["id"])
        dur_s = _parse_iso_duration(v.get("contentDetails", {}).get("duration", ""))
        if dur_s <= 0 or dur_s > 180:
            continue
        try:
            rc_r = requests.get(
                "https://youtubeanalytics.googleapis.com/v2/reports",
                params={
                    "ids": "channel==MINE",
                    "startDate": start_d.isoformat(),
                    "endDate": end_d.isoformat(),
                    "metrics": "audienceWatchRatio,relativeRetentionPerformance",
                    "dimensions": "elapsedVideoTimeRatio",
                    "filters": f"video=={vid}",
                },
                headers=headers,
                timeout=20,
            )
            if rc_r.status_code == 200:
                pts: List[Dict[str, float]] = []
                for row in (rc_r.json().get("rows") or []):
                    if len(row) >= 3:
                        pts.append({
                            "ratio": round(float(row[0] or 0), 3),
                            "audienceWatchRatio": round(float(row[1] or 0), 3),
                            "relativeRetentionPerformance": round(float(row[2] or 0), 3),
                        })
                if pts:
                    retention_map[vid] = pts
        except Exception as exc:
            print(f"[Autopilot] Retentiecurve overgeslagen voor {vid}: {exc}", flush=True)
            continue

    apv_hits = sum(1 for vid in vid_ids if vid in apv_map and apv_map[vid].get("avg_view_percentage") is not None)
    print(
        f"[Autopilot] YouTube Analytics dekking: {apv_hits}/{len(vid_ids)} met APV, {len(retention_map)} met retentiecurve.",
        flush=True,
    )

    out: List[Dict[str, Any]] = []
    for v in raw_videos:
        vid = str(v["id"])
        dur_s = _parse_iso_duration(v.get("contentDetails", {}).get("duration", ""))
        if dur_s <= 0 or dur_s > 180:
            continue
        st = v.get("statistics") or {}
        sn = v.get("snippet") or {}
        an = apv_map.get(vid, {})
        out.append({
            "video_id": vid,
            "title": sn.get("title", ""),
            "published_at": sn.get("publishedAt"),
            "duration_sec": dur_s,
            "views": int(an.get("views") or st.get("viewCount") or 0),
            "engaged_views": int(an["engaged_views"]) if "engaged_views" in an else None,
            "shares": int(an["shares"]) if "shares" in an else None,
            "subscribers_lost": int(an["subscribers_lost"]) if "subscribers_lost" in an else None,
            "likes": int(st.get("likeCount") or 0),
            "comments": int(st.get("commentCount") or 0),
            "avg_view_duration_sec": an.get("avg_view_duration_sec"),
            "avg_view_percentage": an.get("avg_view_percentage"),
            "subscribers_gained": int(an.get("subscribers_gained") or 0),
            "retention_curve": retention_map.get(vid),
        })
    return out


def _normalize_privacy_status(privacy_status: Optional[str]) -> str:
    """Veilige expliciete privacy-waarde (sinds 2 nov 2026 forceert YouTube niet meer automatisch privé)."""
    clean = str(privacy_status or "").strip().lower()
    return clean if clean in ("private", "unlisted", "public") else "private"


def send_whatsapp_notification(message: str) -> bool:
    """Stuurt een WhatsApp-melding zodra een Short klaarstaat (alleen via server-side secrets)."""
    text = str(message or "").strip()
    if not text:
        return False
    try:
        if WHATSAPP_WEBHOOK_URL:
            r = requests.post(WHATSAPP_WEBHOOK_URL, json={"message": text, "text": text}, timeout=20)
            if r.status_code < 400:
                print("[Autopilot] WhatsApp-webhook melding verzonden.", flush=True)
                return True
            print(f"[Autopilot] WhatsApp-webhook waarschuwing ({r.status_code}).", flush=True)
            return False
        if WHATSAPP_PHONE and WHATSAPP_CALLMEBOT_APIKEY:
            r = requests.get(
                "https://api.callmebot.com/whatsapp.php",
                params={
                    "phone": WHATSAPP_PHONE,
                    "text": text,
                    "apikey": WHATSAPP_CALLMEBOT_APIKEY,
                },
                timeout=20,
            )
            if r.status_code < 400:
                print("[Autopilot] WhatsApp-melding verzonden via CallMeBot.", flush=True)
                return True
            print(f"[Autopilot] CallMeBot waarschuwing ({r.status_code}): {r.text[:160]}", flush=True)
            return False
    except Exception as exc:
        print(f"[Autopilot] WhatsApp-melding overgeslagen: {exc}", flush=True)
    return False


def _future_publish_at_iso(sched_raw: Optional[str], now_utc: Optional[datetime] = None) -> Optional[str]:
    if not sched_raw:
        return None
    try:
        dt = datetime.fromisoformat(str(sched_raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        ref = now_utc or datetime.now(timezone.utc)
        # YouTube publishAt vereist een tijdstip in de toekomst
        if dt > ref + timedelta(minutes=2):
            return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return None
    return None


def upload_short_to_youtube(
    access_token: str,
    mp4_path: Path,
    thumbnail_path: Optional[Path],
    title: str,
    description: str,
    tags: List[str],
    privacy_status: str = "private",
    publish_at_iso: Optional[str] = None,
) -> str:
    future_iso = _future_publish_at_iso(publish_at_iso)
    # Voor geplande YouTube-publicatie moet privacyStatus altijd "private" zijn + publishAt in UTC
    clean_privacy = "private" if future_iso else _normalize_privacy_status(privacy_status)
    status_obj: Dict[str, Any] = {
        "privacyStatus": clean_privacy,
        "selfDeclaredMadeForKids": False,
    }
    if future_iso:
        status_obj["publishAt"] = future_iso

    meta = {
        "snippet": {
            "title": title[:95],
            "description": description[:4900],
            "tags": tags[:15],
            "categoryId": "27",
        },
        "status": status_obj,
    }

    init_r = requests.post(
        "https://www.googleapis.com/upload/youtube/v3/videos",
        params={"uploadType": "resumable", "part": "snippet,status"},
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": "video/mp4",
            "X-Upload-Content-Length": str(mp4_path.stat().st_size),
        },
        json=meta,
        timeout=60,
    )
    init_r.raise_for_status()
    upload_url = init_r.headers["Location"]

    with mp4_path.open("rb") as fh:
        up_r = requests.put(
            upload_url,
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "video/mp4",
            },
            data=fh,
            timeout=300,
        )
    up_r.raise_for_status()
    video_id = str(up_r.json()["id"])

    if thumbnail_path and thumbnail_path.exists():
        th_r = requests.post(
            "https://www.googleapis.com/upload/youtube/v3/thumbnails/set",
            params={"videoId": video_id, "uploadType": "media"},
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "image/jpeg",
            },
            data=thumbnail_path.read_bytes(),
            timeout=60,
        )
        if th_r.status_code >= 400:
            print(f"[Autopilot] Thumbnail upload overgeslagen ({th_r.status_code}): {th_r.text[:200]}", flush=True)

    return video_id


def _load_autopilot_settings(include_disabled: bool = False) -> List[Dict[str, Any]]:
    params: Dict[str, str] = {"select": "*"}
    if not include_disabled:
        params["enabled"] = "eq.true"
    r = requests.get(
        f"{SUPABASE_URL}/rest/v1/autopilot_settings",
        params=params,
        headers=_sb_headers(),
        timeout=30,
    )
    if r.status_code in (400, 404):
        print("[Autopilot] Tabel autopilot_settings ontbreekt nog in Supabase. Sla autopilot-run over.", flush=True)
        return []
    r.raise_for_status()
    return r.json() or []


def _upsert_analytics_snapshots(user_id: str, rows: List[Dict[str, Any]]) -> None:
    if not rows:
        return
    base_cols = (
        "video_id", "title", "published_at", "duration_sec", "views",
        "likes", "comments", "avg_view_duration_sec", "avg_view_percentage", "subscribers_gained",
    )
    extended_cols = base_cols + ("engaged_views", "shares", "subscribers_lost", "retention_curve")
    now_iso = datetime.now(timezone.utc).isoformat()
    ext_payload = [
        {**{k: r.get(k) for k in extended_cols}, "user_id": user_id, "fetched_at": now_iso}
        for r in rows
    ]
    r = requests.post(
        f"{SUPABASE_URL}/rest/v1/youtube_analytics_snapshots",
        params={"on_conflict": "user_id,video_id"},
        headers=_sb_headers({"Prefer": "resolution=merge-duplicates"}),
        json=ext_payload,
        timeout=30,
    )
    if r.status_code < 400:
        return

    # Fallback als de extra kolommen (engaged_views, shares, subscribers_lost, retention_curve) nog niet in Supabase staan
    print(
        f"[Autopilot] Uitgebreide analytics-kolommen nog niet beschikbaar ({r.status_code}); sla basiskolommen inclusief APV op.",
        flush=True,
    )
    base_payload = [
        {**{k: r.get(k) for k in base_cols}, "user_id": user_id, "fetched_at": now_iso}
        for r in rows
    ]
    r_fb = requests.post(
        f"{SUPABASE_URL}/rest/v1/youtube_analytics_snapshots",
        params={"on_conflict": "user_id,video_id"},
        headers=_sb_headers({"Prefer": "resolution=merge-duplicates"}),
        json=base_payload,
        timeout=30,
    )
    if r_fb.status_code >= 400:
        print(f"[Autopilot] Opslaan YouTube-statistieken waarschuwing ({r_fb.status_code}): {r_fb.text[:200]}", flush=True)


def _mark_analysis_completed(user_id: str, now_iso: str) -> None:
    """Werkt optioneel last_analysis_at bij en wist analysis_requested_at indien de kolommen bestaan."""
    r = requests.patch(
        f"{SUPABASE_URL}/rest/v1/autopilot_settings",
        params={"user_id": f"eq.{user_id}"},
        headers=_sb_headers(),
        json={"last_analysis_at": now_iso, "analysis_requested_at": None},
        timeout=20,
    )
    if r.status_code >= 400:
        # Niet fataal als oudere Supabase-tabellen deze kolommen nog niet hebben
        return


def _fetch_recent_video_titles(user_id: str) -> List[str]:
    r = requests.get(
        f"{SUPABASE_URL}/rest/v1/explainer_videos",
        params={"select": "title", "user_id": f"eq.{user_id}", "order": "created_at.desc", "limit": 50},
        headers=_sb_headers(),
        timeout=30,
    )
    if r.status_code != 200:
        return []
    return [str(row.get("title") or "") for row in (r.json() or [])]


def _fetch_recent_scripts(user_id: str) -> List[str]:
    r = requests.get(
        f"{SUPABASE_URL}/rest/v1/explainer_videos?select=script&user_id=eq.{user_id}&order=created_at.desc&limit=60",
        headers=_sb_headers(), timeout=30,
    )
    r.raise_for_status()
    return [str(x.get("script") or "") for x in r.json() if x.get("script")]


def _best_hooks(yt_metrics: List[Dict[str, Any]]) -> List[str]:
    """Eerste zinnen van de video's die volgens channel_brain het best vasthielden."""
    if len(yt_metrics or []) < 4:
        return []
    try:
        import channel_brain

        ranked = channel_brain.score([dict(v) for v in yt_metrics])
        lines = channel_brain.first_lines()
        return [lines.get(v.get("title")) or v.get("title") or "" for v in ranked[: min(5, len(ranked) // 2)]]
    except Exception as exc:
        print(f"[Autopilot] Beste hooks niet beschikbaar: {exc}", flush=True)
        return []


def _should_generate_now(setting: Dict[str, Any]) -> bool:
    per_day = max(1, min(4, int(setting.get("shorts_per_day") or 1)))
    interval_hours = max(4.0, 24.0 / per_day - 0.5)
    last_raw = setting.get("last_run_at")
    if not last_raw:
        return True
    try:
        last_dt = datetime.fromisoformat(str(last_raw).replace("Z", "+00:00"))
        elapsed_h = (datetime.now(timezone.utc) - last_dt).total_seconds() / 3600.0
        return elapsed_h >= interval_hours
    except ValueError:
        return True


def _extract_beat_thumbnail_jpg(mp4_path: Path, beats: List[Dict[str, Any]], tempo: str, beat_index: int, out_jpg: Path) -> Optional[Path]:
    import viral_engine  # noqa: E402
    durs = [viral_engine.estimate_beat_seconds(str(b.get("say", "")), tempo) for b in beats]
    safe_idx = max(0, min(len(durs) - 1, int(beat_index))) if durs else 0
    t_sec = sum(durs[:safe_idx]) + (durs[safe_idx] * 0.48 if durs else 0.4)
    proc = subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{max(0.1, t_sec):.2f}",
            "-i", str(mp4_path),
            "-frames:v", "1", "-q:v", "2",
            str(out_jpg),
        ],
        capture_output=True,
        text=True,
    )
    return out_jpg if proc.returncode == 0 and out_jpg.exists() else None


def _is_approval_due(approval: Dict[str, Any], now_utc: Optional[datetime] = None) -> bool:
    if not isinstance(approval, dict) or not approval.get("approved"):
        return False
    sched_raw = approval.get("scheduledPublishAtUtc")
    if not sched_raw:
        return True
    try:
        sched_dt = datetime.fromisoformat(str(sched_raw).replace("Z", "+00:00"))
        ref = now_utc or datetime.now(timezone.utc)
        return sched_dt <= ref
    except ValueError:
        return False


def _publish_due_approved_shorts(user_id: str, yt_token: str) -> None:
    r = requests.get(
        f"{SUPABASE_URL}/rest/v1/explainer_videos",
        params={"select": "*", "user_id": f"eq.{user_id}", "status": "eq.ready"},
        headers=_sb_headers(),
        timeout=30,
    )
    if r.status_code != 200:
        return
    for row in (r.json() or []):
        rp = row.get("render_progress") or {}
        approval = rp.get("approval") if isinstance(rp, dict) else None
        if not isinstance(approval, dict) or not approval.get("approved"):
            continue
        final_path = row.get("final_video_path")
        if not final_path:
            continue
        vid = str(row["id"])
        scheduled_iso = _future_publish_at_iso(approval.get("scheduledPublishAtUtc"))
        # Upload direct als de video een geplande tijd in de toekomst heeft (YouTube zet hem dan zelf live)
        if not scheduled_iso and not _is_approval_due(approval):
            continue
        dl = requests.get(
            f"{SUPABASE_URL}/storage/v1/object/videos/{str(final_path).lstrip('/')}",
            headers={"apikey": SUPABASE_SERVICE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}"},
            timeout=180,
        )
        if dl.status_code >= 400:
            print(f"[Autopilot] Download goedgekeurde video {vid} mislukt ({dl.status_code}).", flush=True)
            continue

        with tempfile.TemporaryDirectory(prefix="pub_") as tmp:
            work = Path(tmp)
            mp4_path = work / "final.mp4"
            mp4_path.write_bytes(dl.content)
            thumb_path = _extract_beat_thumbnail_jpg(
                mp4_path,
                row.get("beats") or [],
                str(row.get("tempo") or "snel"),
                int(approval.get("thumbnailBeatIndex") or 0),
                work / "approved_thumb.jpg",
            )
            yt_id = upload_short_to_youtube(
                access_token=yt_token,
                mp4_path=mp4_path,
                thumbnail_path=thumb_path,
                title=str(approval.get("approvedTitle") or row.get("title") or "Short"),
                description=str(approval.get("approvedDescription") or ""),
                tags=list(approval.get("approvedTags") or ["shorts"]),
                privacy_status=_normalize_privacy_status(approval.get("approvedPrivacy")),
                publish_at_iso=scheduled_iso,
            )
            if scheduled_iso:
                print(f"[Autopilot] Goedgekeurde Short ingepland op YouTube ({scheduled_iso}): https://youtube.com/shorts/{yt_id}", flush=True)
            else:
                print(f"[Autopilot] Goedgekeurde Short gepost: https://youtube.com/shorts/{yt_id}", flush=True)
            requests.patch(
                f"{SUPABASE_URL}/rest/v1/explainer_videos",
                params={"id": f"eq.{vid}"},
                headers=_sb_headers(),
                json={
                    "status": "posted",
                    "posted_at": datetime.now(timezone.utc).isoformat(),
                    "render_progress": {**rp, "youtube_video_id": yt_id},
                },
                timeout=30,
            )


def run_autopilot() -> int:
    if not (SUPABASE_URL and SUPABASE_SERVICE_KEY):
        print("[Autopilot] SUPABASE_URL of SUPABASE_SERVICE_KEY ontbreekt in secrets.", flush=True)
        return 0

    yt_token = refresh_youtube_access_token()

    # Snelle publicatiemodus (gebruikt door publish_queue.yml elke 15 min, zonder FFmpeg/Whisper)
    if AUTOPILOT_MODE == "publish":
        count = instagram_publisher.process_scheduled_posts(
            supabase_url=SUPABASE_URL,
            service_key=SUPABASE_SERVICE_KEY,
            yt_token=yt_token,
            upload_youtube_fn=upload_short_to_youtube,
            future_iso_fn=_future_publish_at_iso,
            extract_beat_thumb_fn=_extract_beat_thumbnail_jpg,
            ig_user_id=IG_USER_ID,
            ig_access_token=IG_ACCESS_TOKEN,
            dry_run=DRY_RUN,
        )
        print(f"[Publish] Klaar — {count} geplande post(s) verwerkt.", flush=True)
        return 0

    import colab_render  # noqa: E402
    import thumbnail_picker  # noqa: E402
    import script_writer  # noqa: E402
    import viral_engine  # noqa: E402

    # Verwerk eerst eventuele openstaande dual-platform posts uit "Video posten"
    if not DRY_RUN:
        try:
            instagram_publisher.process_scheduled_posts(
                supabase_url=SUPABASE_URL,
                service_key=SUPABASE_SERVICE_KEY,
                yt_token=yt_token,
                upload_youtube_fn=upload_short_to_youtube,
                future_iso_fn=_future_publish_at_iso,
                extract_beat_thumb_fn=_extract_beat_thumbnail_jpg,
                ig_user_id=IG_USER_ID,
                ig_access_token=IG_ACCESS_TOKEN,
                dry_run=DRY_RUN,
            )
        except Exception as exc:
            print(f"[Autopilot] Fout bij verwerken scheduled_posts: {exc}", flush=True)

    analyze_only = AUTOPILOT_MODE == "analyze"
    # Laad ook uitgeschakelde profielen zodat een aangevraagde analyse (Run analyse) altijd draait
    settings_rows = _load_autopilot_settings(include_disabled=True)
    if not settings_rows:
        print("[Autopilot] Geen autopilot-instellingen gevonden.", flush=True)
        return 0

    active_rows = [
        s for s in settings_rows
        if analyze_only or bool(s.get("enabled")) or bool(s.get("analysis_requested_at"))
    ]
    if not active_rows:
        print("[Autopilot] Geen actieve autopilot-instellingen of openstaande analyse-verzoeken gevonden.", flush=True)
        return 0

    yt_metrics: List[Dict[str, Any]] = []
    if yt_token:
        try:
            yt_metrics = fetch_youtube_channel_shorts(yt_token)
            print(f"[Autopilot] {len(yt_metrics)} YouTube Shorts-statistieken opgehaald.", flush=True)
        except Exception as exc:
            print(f"[Autopilot] Fout bij ophalen YouTube Analytics: {exc}", flush=True)
    else:
        print("[Autopilot] Geen geldige YouTube access token beschikbaar; controleer YouTube secrets.", flush=True)

    insights = viral_engine.analyze_channel_performance(yt_metrics)
    print(f"[Autopilot] Kanaal-inzichten: {json.dumps(insights, ensure_ascii=False)}", flush=True)
    now_iso = datetime.now(timezone.utc).isoformat()

    for setting in active_rows:
        user_id = str(setting["user_id"])
        if yt_metrics:
            _upsert_analytics_snapshots(user_id, yt_metrics)
            _mark_analysis_completed(user_id, now_iso)
        elif analyze_only or bool(setting.get("analysis_requested_at")):
            _mark_analysis_completed(user_id, now_iso)

        if analyze_only or not bool(setting.get("enabled")):
            print(f"[Autopilot] Alleen YouTube Studio-analyse bijgewerkt voor gebruiker {user_id}.", flush=True)
            continue

        # STRIKTE VEILIGHEID: Geen rechtstreekse publicatie vanuit explainer_videos.
        # Alle publicaties lopen uitsluitend via de goedgekeurde scheduled_posts rijen in process_scheduled_posts.

        if not _should_generate_now(setting):
            print(f"[Autopilot] Nog niet aan de beurt voor gebruiker {user_id}.", flush=True)
            continue

        used_titles = _fetch_recent_video_titles(user_id)
        topic_pick = viral_engine.select_smart_topic_with_reason(
            setting.get("topics") or [],
            used_titles,
            insights,
            yt_metrics=yt_metrics,
        )
        topic = str(topic_pick["topic"])
        print(
            f"[Autopilot] Thema-keuze ({topic_pick['strategy']} · {topic_pick['theme']}): {topic} — {topic_pick['reason']}",
            flush=True,
        )
        phase = str(insights.get("phase") or "baseline")
        if phase == "baseline":
            hook_type = viral_engine.HOOK_TYPES[len(used_titles) % len(viral_engine.HOOK_TYPES)]
        else:
            hook_type = viral_engine.pick_hook_type_bandit(insights.get("hook_arms") or {})
        # Wissel het onderwerp af; elk script wordt nieuw geschreven en gecontroleerd
        pool = list(setting.get("topics") or []) + [bp["title"] for bp in viral_engine.SMART_TOPIC_BLUEPRINTS]
        if random.random() < 0.5:
            topic = random.choice(pool)
        recent_scripts = _fetch_recent_scripts(user_id)
        payload = script_writer.write_short(
            topic=topic,
            recent_scripts=recent_scripts,
            best_hooks=_best_hooks(yt_metrics),
            min_score=int(setting.get("min_hook_score") or 70),
            locked_voice=str(setting.get("locked_voice") or "en-GB-RyanNeural"),
            language=str(setting.get("language") or "en"),
            loop_endings=bool(setting.get("loop_endings", True)),
            music_mode=str(setting.get("music_mode") or "auto:auto"),
            insights=insights,
            hook_type=hook_type,
        )
        if payload is None:
            print("[Autopilot] Geen goed nieuw script: deze ronde geen video (liever niets dan een herhaling).", flush=True)
            continue
        audit = payload["audit"]
        qc = payload.get("quality_check") or {}
        min_score = int(setting.get("min_hook_score") or 70)
        print(
            f"[Autopilot] Gegenereerd: '{payload['title']}' | Score: {audit['total_score']}/100 ({audit['grade']}) | Quality blocked: {qc.get('blocked')} | Blokkers: {qc.get('blockers') or audit['blockers']}",
            flush=True,
        )
        if qc.get("blocked") or audit["blockers"] or audit["total_score"] < min_score:
            print(f"[Autopilot] Short overgeslagen omdat quality check/score niet gehaald is.", flush=True)
            continue

        if DRY_RUN:
            print("[Autopilot] Dry-run actief: render & upload overgeslagen.", flush=True)
            continue

        with tempfile.TemporaryDirectory(prefix="autopilot_") as tmp:
            work = Path(tmp)
            out_mp4 = work / "short.mp4"
            colab_render.render_project_to_mp4(payload, out_mp4, work)
            thumb_res = thumbnail_picker.extract_and_pick_best_thumbnail(
                out_mp4,
                payload["beats"],
                [viral_engine.estimate_beat_seconds(b["say"], payload["tempo"]) for b in payload["beats"]],
                work,
            )
            best_thumb: Optional[Path] = thumb_res["best"]["path"] if thumb_res else None
            if thumb_res:
                print(
                    f"[Autopilot] Beste thumbnail gekozen: {thumb_res['best']['slot']} (score {thumb_res['best']['score']})",
                    flush=True,
                )

            # STRIKTE VEILIGHEID: Nooit automatisch direct uploaden zonder goedkeuring.
            # Elke video wordt als 'ready' opgeslagen in de wachtrij zodat de gebruiker
            # deze eerst kan beoordelen. Publicatie gebeurt UITSLUITEND via een goedgekeurde scheduled_posts rij.
            yt_video_id: Optional[str] = None
            status = "ready"
            print(f"[Autopilot] Video gegenereerd en gereed gezet voor goedkeuring (ID: {payload['title']}). Geen automatische upload zonder goedkeuring.", flush=True)

            # Bewaar video-record in Supabase
            row_body: Dict[str, Any] = {
                "user_id": user_id,
                "title": payload["title"],
                "script": payload["script"],
                "format": "9:16",
                "target_seconds": payload["target_seconds"],
                "tempo": payload["tempo"],
                "voice": payload["voice"],
                "music_path": payload["music_path"],
                "beats": payload["beats"],
                "status": status,
                "last_completed_step": "ready",
                "file_size_bytes": out_mp4.stat().st_size,
                "render_progress": {
                    "hook_score": audit["total_score"],
                    "hook_type": payload["hook_type"],
                    "hook_candidates": payload.get("hook_candidates") or [],
                    "exact_sentence": payload.get("exact_sentence"),
                    "research_citation": payload.get("research_citation"),
                    "flagged_no_research": bool(payload.get("flagged_no_research")),
                    "quality_check": qc,
                    "learning_loop": insights.get("learning_loop"),
                    "psychology_theme": payload.get("theme") or topic_pick["theme"],
                    "selection_strategy": topic_pick["strategy"],
                    "selection_reason": topic_pick["reason"],
                    "template_version": payload["template_version"],
                    "words_per_second": payload["words_per_second"],
                    "analysis_phase": phase,
                    "evidence_level": insights.get("evidence_level", "vuistregel"),
                    "youtube_video_id": yt_video_id,
                    "thumbnail_slot": thumb_res["best"]["slot"] if thumb_res else None,
                    "thumbnail_score": thumb_res["best"]["score"] if thumb_res else None,
                },
                "posted_at": datetime.now(timezone.utc).isoformat() if yt_video_id else None,
            }
            ins_r = requests.post(
                f"{SUPABASE_URL}/rest/v1/explainer_videos",
                headers=_sb_headers({"Prefer": "return=representation"}),
                json=row_body,
                timeout=30,
            )
            ins_r.raise_for_status()
            created_id = str((ins_r.json() or [{}])[0].get("id") or "")

            # Upload MP4 naar private opslag als hij nog niet op YouTube staat
            if status == "ready" and created_id:
                obj_path = f"{user_id}/{created_id}/final.mp4"
                up_r = requests.post(
                    f"{SUPABASE_URL}/storage/v1/object/videos/{obj_path}",
                    headers={
                        "apikey": SUPABASE_SERVICE_KEY,
                        "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
                        "Content-Type": "video/mp4",
                        "x-upsert": "true",
                    },
                    data=out_mp4.read_bytes(),
                    timeout=180,
                )
                if up_r.status_code < 400:
                    requests.patch(
                        f"{SUPABASE_URL}/rest/v1/explainer_videos",
                        params={"id": f"eq.{created_id}"},
                        headers=_sb_headers(),
                        json={"final_video_path": obj_path},
                        timeout=30,
                    )
                send_whatsapp_notification(
                    f"Nieuwe Short klaar om goed te keuren: {payload['title']} "
                    f"(score {audit['total_score']}/100). Open je AI-seriestudio om goed/af te keuren en de NL-tijd te kiezen."
                )

            requests.patch(
                f"{SUPABASE_URL}/rest/v1/autopilot_settings",
                params={"user_id": f"eq.{user_id}"},
                headers=_sb_headers(),
                json={"last_run_at": datetime.now(timezone.utc).isoformat()},
                timeout=30,
            )

    return 0


if __name__ == "__main__":
    raise SystemExit(run_autopilot())
