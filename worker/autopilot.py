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
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import colab_render  # noqa: E402
import thumbnail_picker  # noqa: E402
import viral_engine  # noqa: E402
import worker  # noqa: E402

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "")
YT_CLIENT_ID = os.environ.get("YOUTUBE_CLIENT_ID", "")
YT_CLIENT_SECRET = os.environ.get("YOUTUBE_CLIENT_SECRET", "")
YT_REFRESH_TOKEN = os.environ.get("YOUTUBE_REFRESH_TOKEN", "")
DRY_RUN = os.environ.get("AUTOPILOT_DRY_RUN", "").lower() in ("1", "true", "yes")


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


def fetch_youtube_channel_shorts(access_token: str, max_results: int = 20) -> List[Dict[str, Any]]:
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
        params={"part": "contentDetails", "playlistId": uploads_id, "maxResults": max_results},
        headers=headers,
        timeout=30,
    )
    pl_r.raise_for_status()
    vid_ids = [i["contentDetails"]["videoId"] for i in (pl_r.json().get("items") or [])]
    if not vid_ids:
        return []

    v_r = requests.get(
        "https://www.googleapis.com/youtube/v3/videos",
        params={"part": "snippet,contentDetails,statistics", "id": ",".join(vid_ids)},
        headers=headers,
        timeout=30,
    )
    v_r.raise_for_status()
    raw_videos = v_r.json().get("items") or []

    # YouTube Analytics retentie (APV & gemiddelde kijkduur) ophalen
    apv_map: Dict[str, Dict[str, float]] = {}
    end_d = datetime.now(timezone.utc).date()
    start_d = end_d - timedelta(days=90)
    an_r = requests.get(
        "https://youtubeanalytics.googleapis.com/v2/reports",
        params={
            "ids": "channel==MINE",
            "startDate": start_d.isoformat(),
            "endDate": end_d.isoformat(),
            "metrics": "views,averageViewDuration,averageViewPercentage,subscribersGained",
            "dimensions": "video",
            "filters": f"video=={','.join(vid_ids)}",
        },
        headers=headers,
        timeout=30,
    )
    if an_r.status_code == 200:
        for row in (an_r.json().get("rows") or []):
            if len(row) >= 5:
                apv_map[str(row[0])] = {
                    "views": float(row[1] or 0),
                    "avg_view_duration_sec": float(row[2] or 0),
                    "avg_view_percentage": float(row[3] or 0),
                    "subscribers_gained": float(row[4] or 0),
                }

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
            "likes": int(st.get("likeCount") or 0),
            "comments": int(st.get("commentCount") or 0),
            "avg_view_duration_sec": an.get("avg_view_duration_sec"),
            "avg_view_percentage": an.get("avg_view_percentage"),
            "subscribers_gained": int(an.get("subscribers_gained") or 0),
        })
    return out


def upload_short_to_youtube(
    access_token: str,
    mp4_path: Path,
    thumbnail_path: Optional[Path],
    title: str,
    description: str,
    tags: List[str],
    privacy_status: str = "unlisted",
) -> str:
    clean_privacy = privacy_status if privacy_status in ("private", "unlisted", "public") else "unlisted"
    meta = {
        "snippet": {
            "title": title[:95],
            "description": description[:4900],
            "tags": tags[:15],
            "categoryId": "27",
        },
        "status": {
            "privacyStatus": clean_privacy,
            "selfDeclaredMadeForKids": False,
        },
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


def _load_autopilot_settings() -> List[Dict[str, Any]]:
    r = requests.get(
        f"{SUPABASE_URL}/rest/v1/autopilot_settings",
        params={"select": "*", "enabled": "eq.true"},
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
    payload = [{**r, "user_id": user_id, "fetched_at": datetime.now(timezone.utc).isoformat()} for r in rows]
    r = requests.post(
        f"{SUPABASE_URL}/rest/v1/youtube_analytics_snapshots",
        params={"on_conflict": "user_id,video_id"},
        headers=_sb_headers({"Prefer": "resolution=merge-duplicates"}),
        json=payload,
        timeout=30,
    )
    if r.status_code >= 400:
        print(f"[Autopilot] Opslaan YouTube-statistieken waarschuwing ({r.status_code}): {r.text[:200]}", flush=True)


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


def run_autopilot() -> int:
    if not (SUPABASE_URL and SUPABASE_SERVICE_KEY):
        print("[Autopilot] SUPABASE_URL of SUPABASE_SERVICE_KEY ontbreekt in secrets.", flush=True)
        return 0

    settings_rows = _load_autopilot_settings()
    if not settings_rows:
        print("[Autopilot] Geen actieve autopilot-instellingen gevonden.", flush=True)
        return 0

    yt_token = refresh_youtube_access_token()
    yt_metrics: List[Dict[str, Any]] = []
    if yt_token:
        try:
            yt_metrics = fetch_youtube_channel_shorts(yt_token)
            print(f"[Autopilot] {len(yt_metrics)} YouTube Shorts-statistieken opgehaald.", flush=True)
        except Exception as exc:
            print(f"[Autopilot] Fout bij ophalen YouTube Analytics: {exc}", flush=True)

    insights = viral_engine.analyze_channel_performance(yt_metrics)
    print(f"[Autopilot] Kanaal-inzichten: {json.dumps(insights, ensure_ascii=False)}", flush=True)

    for setting in settings_rows:
        user_id = str(setting["user_id"])
        if yt_metrics:
            _upsert_analytics_snapshots(user_id, yt_metrics)

        if not _should_generate_now(setting):
            print(f"[Autopilot] Nog niet aan de beurt voor gebruiker {user_id}.", flush=True)
            continue

        used_titles = _fetch_recent_video_titles(user_id)
        topic = viral_engine.choose_next_topic(setting.get("topics") or [], used_titles, insights)
        payload = viral_engine.build_viral_short_payload(
            topic=topic,
            locked_voice=str(setting.get("locked_voice") or "nl-NL-FennaNeural"),
            language=str(setting.get("language") or "nl"),
            loop_endings=bool(setting.get("loop_endings", True)),
            music_mode=str(setting.get("music_mode") or "auto:auto"),
            insights=insights,
        )
        audit = payload["audit"]
        min_score = int(setting.get("min_hook_score") or 70)
        print(
            f"[Autopilot] Gegenereerd: '{payload['title']}' | Score: {audit['total_score']}/100 ({audit['grade']}) | Blokkers: {audit['blockers']}",
            flush=True,
        )
        if audit["blockers"] or audit["total_score"] < min_score:
            print(f"[Autopilot] Short overgeslagen omdat score {audit['total_score']} < {min_score} of blokkers actief zijn.", flush=True)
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

            yt_video_id: Optional[str] = None
            status = "ready"
            if bool(setting.get("auto_publish")) and yt_token:
                yt_video_id = upload_short_to_youtube(
                    access_token=yt_token,
                    mp4_path=out_mp4,
                    thumbnail_path=best_thumb,
                    title=payload["title"],
                    description=payload["description"],
                    tags=payload["tags"],
                    privacy_status=str(setting.get("privacy_status") or "unlisted"),
                )
                status = "posted"
                print(f"[Autopilot] Geüpload naar YouTube: https://youtube.com/shorts/{yt_video_id}", flush=True)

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
