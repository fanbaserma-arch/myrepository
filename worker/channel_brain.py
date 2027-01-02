"""Kanaalanalyse: wat werkte, welke hooks hielden kijkers vast, en een voorstel voor de volgende Short."""
import csv, json, os, statistics
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo

import requests

import autopilot as ap

TZ = ZoneInfo("Europe/Amsterdam")
MODEL = os.environ.get("GEMINI_MODEL") or "gemini-helium"


def hold_at_3s(v):
    curve, dur = v.get("retention_curve") or [], v.get("duration_sec") or 0
    if not curve or not dur:
        return None
    key = lambda p: abs(float(p.get("ratio", 0)) - 3 / dur)
    p = min(curve, key=key)
    val = p.get("audienceWatchRatio")
    return None if val is None else float(val)


def studio_stayed():
    """Exacte 'bleef kijken'-percentages uit een YouTube Studio-export (worker/studio_export.csv)."""
    path = Path(__file__).parent / "studio_export.csv"
    if not path.exists():
        return {}
    with open(path, encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    if not rows:
        return {}
    names = ("stayed to watch", "viewed (vs", "bleef kijken", "bleven kijken", "blijven kijken")
    col = next((c for c in rows[0] if c and any(n in c.lower() for n in names)), None)
    vid = next((c for c in rows[0] if c and c.lower() in ("content", "video", "inhoud")), None)
    if not col or not vid:
        raise SystemExit(f"studio_export.csv: kolom niet herkend. Gevonden: {list(rows[0])}")
    return {r[vid]: float(r[col].strip(" %").replace(",", ".")) / 100 for r in rows if (r.get(col) or "").strip()}


def app_stayed():
    """'Bleef kijken' zoals je die in de app hebt geïmporteerd of ingevuld (Supabase)."""
    if not (ap.SUPABASE_URL and ap.SUPABASE_SERVICE_KEY):
        return {}
    r = requests.get(f"{ap.SUPABASE_URL}/rest/v1/youtube_analytics_snapshots"
                     "?select=video_id,title,studio_viewed_pct&studio_viewed_pct=not.is.null",
                     headers=ap._sb_headers(), timeout=30)
    r.raise_for_status()
    out = {}
    for row in r.json():
        share = float(row["studio_viewed_pct"]) / 100
        out[row["video_id"]] = share
        if row.get("title"):
            out[row["title"].strip().lower()] = share
    return out


def stayed_share(v, exact):
    if v.get("video_id") in exact:
        return exact[v["video_id"]], "Studio"
    if str(v.get("title", "")).strip().lower() in exact:
        return exact[str(v["title"]).strip().lower()], "Studio"
    if v.get("engaged_views") is not None and v.get("views"):
        return min(1.0, v["engaged_views"] / v["views"]), "schatting"
    return None, "onbekend"


def percentile(value, values):
    return None if value is None or not values else sum(x <= value for x in values) / len(values)


def score(videos):
    exact = {**app_stayed(), **studio_stayed()}
    for v in videos:
        v["stayed"], v["stayed_source"] = stayed_share(v, exact)
    fields = {"views": lambda v: v.get("views"), "hold": hold_at_3s, "apv": lambda v: v.get("avg_view_percentage")}
    pools = {k: [f(v) for v in videos if f(v) is not None] for k, f in fields.items()}
    for v in videos:
        parts = [percentile(f(v), pools[k]) for k, f in fields.items()]
        parts = [p for p in parts if p is not None]
        rest = statistics.mean(parts) if parts else 0
        # Bleef kijken weegt het zwaarst. Exacte en geschatte waarden nooit door elkaar vergelijken.
        peers = [x["stayed"] for x in videos if x["stayed_source"] == v["stayed_source"] and x["stayed"] is not None]
        kept = percentile(v["stayed"], peers)
        v["score"] = round(100 * (rest if kept is None else 0.7 * kept + 0.3 * rest))
        v["hold_3s"] = hold_at_3s(v)
    return sorted(videos, key=lambda v: -v["score"])


def best_hour(videos):
    hours = {}
    for v in videos:
        if v.get("published_at"):
            t = datetime.fromisoformat(v["published_at"].replace("Z", "+00:00")).astimezone(TZ)
            hours.setdefault(t.hour, []).append(v["score"])
    proven = {h: statistics.mean(s) for h, s in hours.items() if len(s) >= 3}
    if not proven:
        return 18, "aanname: nog te weinig uploads per uur"
    h = max(proven, key=proven.get)
    return h, f"gemeten op {len(hours[h])} video's"


def first_lines():
    """Eerste gesproken zin per titel, uit de eigen videotabel."""
    if not (ap.SUPABASE_URL and ap.SUPABASE_SERVICE_KEY):
        return {}
    r = requests.get(f"{ap.SUPABASE_URL}/rest/v1/explainer_videos?select=title,beats&limit=500",
                     headers=ap._sb_headers(), timeout=30)
    r.raise_for_status()
    return {x["title"]: x["beats"][0].get("say", "") for x in r.json() if x.get("title") and x.get("beats")}


RULES = (
    "Verplichte regels voor het script: "
    "1) Eerste beeld zit midden in het conflict; hook onder 9 woorden en groot in beeld. "
    "2) Elke 2-3 seconden iets zichtbaars veranderen (zoom, houding of camerastandpunt). "
    "3) Beloof vroeg de ene zin die je moet zeggen en geef die pas rond 70% van de video, na een korte stilte en groot in beeld. "
    "4) Geluidsaccent of beeldschok alleen op dat keerpunt. "
    "5) De laatste zin loopt over in de eerste. "
    "6) Nooit 'like and subscribe'; geen Part 2 beloven tenzij je dat deel ook uitschrijft. "
    "7) Zet in de beschrijving een concrete vraag, zoals 'What would you have said?'. "
)


def propose(top, flop, hour):
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        return "Geen GEMINI_API_KEY: wel analyse, geen voorstel."
    keep = lambda v: {k: v.get(k) for k in ("title", "hook", "stayed", "stayed_source", "views", "hold_3s", "avg_view_percentage", "subscribers_gained")}
    prompt = (
        "Je bent de strateeg van een YouTube Shorts-kanaal. Doel nummer 1: zo veel mogelijk kijkers blijven kijken in plaats van wegswipen (stayed), dus ontwerp het eerste beeld en de eerste zin daarop. Gebruik alleen de cijfers hieronder als bewijs. "
        "Geef in het Nederlands kort wat werkte en niet werkte. Geef daarna in het Engels voor de volgende video: "
        "idee, titel, beschrijving met hashtags, hook (zelfde patroon als de beste hooks, niet letterlijk kopiëren), "
        "en een script van 30-45 seconden als tabel met per zin: tekst, beweging/houding, camera, achtergrond. "
        f"Uploadtijd: {hour}:00 Europe/Amsterdam. {RULES}\n"
        f"BEST: {json.dumps([keep(v) for v in top])}\nZWAKST: {json.dumps([keep(v) for v in flop])}"
    )
    r = requests.post(f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
                      headers={"x-goog-api-key": key}, timeout=120,
                      json={"contents": [{"parts": [{"text": prompt}]}]})
    if r.status_code != 200:
        return f"Gemini-fout {r.status_code}: {r.text[:200]}"
    return "".join(p.get("text", "") for p in r.json()["candidates"][0]["content"]["parts"])


def pct(x):
    return '-' if x is None else format(x, '.0%')


def build_report(videos, hooks):
    videos = score(videos)
    for v in videos:
        v["hook"] = hooks.get(v["title"]) or v["title"]
    n = max(1, min(5, len(videos) // 2))
    top, flop = videos[:n], videos[-n:]
    hour, why = best_hour(videos)
    row = lambda v: (f"- {v['score']}/100 · bleef kijken: {pct(v['stayed'])} ({v['stayed_source']}) · {v['views']} views · "
                     f"3s vastgehouden: {pct(v['hold_3s'])} · {v['hook']}")
    return "\n".join([
        f"# Kanaalanalyse ({len(videos)} video's)",
        "Let op: bij minder dan 20 video's zijn dit aanwijzingen, geen bewijs." if len(videos) < 20 else "",
        "## Beste hooks", *map(row, top), "## Zwakste", *map(row, flop),
        f"## Uploadtijd: {hour}:00 ({why})", "## Voorstel volgende video", propose(top, flop, hour),
    ])


def main():
    token = ap.refresh_youtube_access_token()
    if not token:
        raise SystemExit("Geen YouTube-token: controleer de drie YOUTUBE_ secrets.")
    videos = ap.fetch_youtube_channel_shorts(token)
    if len(videos) < 2:
        raise SystemExit("Nog te weinig Shorts om te vergelijken.")
    report = build_report(videos, first_lines())
    print(report)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write(report)


if __name__ == "__main__":
    main()
