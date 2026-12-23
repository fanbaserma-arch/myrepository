"""
Gratis, zelfstandige Viral Shorts & Retentie-engine (Python-variant van viralEngine.ts).
Gebaseerd op YouTube Shorts-onderzoek:
- 0-2s hook zonder dode stilte en zonder trage begroeting
- Strakke titel (< 45 tekens, hashtags alleen in beschrijving)
- 2-3.5s beat-tempo en hoge visuele symbool-dekking
- Naadloze loop-afsluiting voor hogere Average View Percentage (APV)
- Echte kanaal-inzichten uit YouTube Analytics om volgende Shorts te sturen
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

import worker

_FILLER_OPENERS_RE = re.compile(
    r"^(hallo|hoi|hey|welkom|vandaag gaan we|in deze video|ik ga je|hello|hi guys|welcome|today we|in this video|let me tell you)\b",
    re.IGNORECASE,
)
_HOOK_TRIGGER_RE = re.compile(
    r"\b(waarom|nooit|altijd|stop|geheim|fout|truth|secret|never|always|why|mistake|trick|psycholog|stilte|silence|regel|rule|3|drie|vijf|5|eerste|first|wat als|what if|deze zin|this phrase|kijk|look)\b",
    re.IGNORECASE,
)
_LOOP_BRIDGE_RE = re.compile(
    r"\b(daarom|precies daarom|en daarom|en dat is waarom|and that's why|which is why|dat is de reden|onthoud dus|the reason|zo zie je|and remember)\b",
    re.IGNORECASE,
)
_TITLE_POWER_RE = re.compile(
    r"\b(waarom|nooit|altijd|stop|geheim|fout|regel|stilte|3|5|psycholog|truc|effect|signal|why|never|always|secret|mistake|rule|silence|trick|truth)\b",
    re.IGNORECASE,
)
_STOP_TITLE_WORDS = {
    "de", "het", "een", "en", "of", "maar", "dat", "die", "dit", "van", "voor", "met",
    "naar", "op", "in", "is", "zijn", "wordt", "je", "jij", "jou",
    "the", "a", "an", "and", "or", "but", "that", "this", "of", "for", "with", "to",
    "on", "in", "is", "are", "your", "you", "how",
}


def estimate_beat_seconds(say: str, tempo: str) -> float:
    words = [w for w in say.strip().split() if w]
    if not words:
        return 1.5
    wps = 1.9 if tempo == "rustig" else 3.1 if tempo == "snel" else 2.5
    pause = 0.45 if tempo == "rustig" else 0.25 if tempo == "snel" else 0.35
    return max(1.4, round(len(words) / wps + pause, 1))


def lint_short_title(raw_title: str) -> Dict[str, Any]:
    cleaned = re.sub(r"#\w+", "", raw_title or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    issues: List[str] = []
    score = 20

    if not cleaned:
        return {"title": "", "length": 0, "score": 0, "issues": ["Titel ontbreekt."]}
    if len(cleaned) > 45:
        score -= 7
        issues.append(f"Titel is {len(cleaned)} tekens (max 45 aanbevolen voor Shorts).")
    elif len(cleaned) < 14:
        score -= 4
        issues.append("Titel is erg kort; voeg nieuwsgierigheid of contrast toe.")
    if "#" in (raw_title or ""):
        score -= 3
        issues.append("Hashtags horen in de beschrijving, niet in de titel.")
    if not _TITLE_POWER_RE.search(cleaned):
        score -= 4
        issues.append("Mist een sterk hook-woord (Waarom, Nooit, Geheim, Regel of getal).")
    if cleaned == cleaned.upper() and len(cleaned) > 10:
        score -= 3
        issues.append("Vermijd volledige hoofdletters in de titel.")
    return {"title": cleaned, "length": len(cleaned), "score": max(0, score), "issues": issues}


def audit_short_retention(
    title: str,
    beats: List[Dict[str, Any]],
    tempo: str = "snel",
    target_min_sec: int = 18,
    target_max_sec: int = 42,
) -> Dict[str, Any]:
    safe_beats = [b for b in (beats or []) if str(b.get("say", "")).strip()]
    est_sec = round(sum(estimate_beat_seconds(str(b["say"]), tempo) for b in safe_beats), 1)
    first = safe_beats[0] if safe_beats else None
    last = safe_beats[-1] if safe_beats else None
    hook_words = len(str(first["say"]).split()) if first else 0

    hook_score = 0
    if first:
        say0 = str(first["say"]).strip()
        if not _FILLER_OPENERS_RE.search(say0):
            hook_score += 7
        if 3 <= hook_words <= 12:
            hook_score += 6
        if _HOOK_TRIGGER_RE.search(say0):
            hook_score += 6
        if first.get("prop") and first.get("prop") != "none":
            hook_score += 3
        if str(first.get("title", "")).strip():
            hook_score += 3

    prop_count = sum(1 for b in safe_beats if b.get("prop") and b.get("prop") != "none")
    prop_pct = round((prop_count / len(safe_beats)) * 100) if safe_beats else 0
    pose_changes = 0
    for i in range(1, len(safe_beats)):
        p_cur = (safe_beats[i].get("figures") or [{}])[0].get("pose")
        p_prev = (safe_beats[i - 1].get("figures") or [{}])[0].get("pose")
        if p_cur != p_prev:
            pose_changes += 1
    avg_sec = est_sec / len(safe_beats) if safe_beats else 0.0
    pacing_score = 0
    if len(safe_beats) >= 4:
        pacing_score += 5
    if 1.6 <= avg_sec <= 3.8:
        pacing_score += 6
    if len(safe_beats) <= 1 or pose_changes >= max(1, len(safe_beats) - 2):
        pacing_score += 5
    if prop_pct >= 45:
        pacing_score += 4

    has_loop = bool(
        last
        and len(safe_beats) >= 3
        and (
            _LOOP_BRIDGE_RE.search(str(last["say"]))
            or str(last["say"]).strip().endswith("...")
            or str(last["say"]).strip().endswith("?")
        )
    )
    loop_score = 20 if has_loop else (10 if len(safe_beats) >= 3 else 4)

    title_lint = lint_short_title(title)
    title_score = int(title_lint["score"])

    if target_min_sec <= est_sec <= target_max_sec:
        dur_score = 15
    elif 12 <= est_sec <= 58:
        dur_score = 10
    else:
        dur_score = 4

    total = min(100, hook_score + pacing_score + loop_score + title_score + dur_score)
    grade = "A" if total >= 85 else "B" if total >= 72 else "C" if total >= 55 else "D"
    blockers: List[str] = []
    if len(safe_beats) < 3:
        blockers.append("Minimaal 3 beats vereist.")
    if est_sec > 59.5:
        blockers.append("Short is langer dan 60 seconden.")
    if first and _FILLER_OPENERS_RE.search(str(first["say"]).strip()):
        blockers.append("Opening start met trage begroeting.")

    return {
        "total_score": total,
        "grade": grade,
        "estimated_seconds": est_sec,
        "hook_words": hook_words,
        "prop_coverage_pct": prop_pct,
        "has_seamless_loop": has_loop,
        "title_length": title_lint["length"],
        "blockers": blockers,
    }


def analyze_channel_performance(metrics: List[Dict[str, Any]]) -> Dict[str, Any]:
    valid = [
        m for m in (metrics or [])
        if float(m.get("duration_sec", 0) or 0) > 0 and float(m.get("duration_sec", 0) or 0) <= 180
    ]
    if len(valid) < 2:
        return {
            "sample_size": len(valid),
            "has_sufficient_data": False,
            "best_duration_min_sec": 20,
            "best_duration_max_sec": 38,
            "best_title_length_max": 44,
            "winning_hook_keywords": [],
            "avg_view_percentage": valid[0].get("avg_view_percentage") if valid else None,
        }

    views_sorted = sorted(int(m.get("views", 0) or 0) for m in valid)
    median_views = views_sorted[len(views_sorted) // 2]

    def _score(item: Dict[str, Any]) -> float:
        apv = float(item.get("avg_view_percentage") or 60.0)
        vw = float(item.get("views") or 0)
        rel = min(200.0, (vw / median_views) * 50.0) if median_views > 0 else 0.0
        return apv * 0.65 + rel * 0.35

    scored = sorted(valid, key=_score, reverse=True)
    top_half = scored[: max(1, (len(scored) + 1) // 2)]
    durs = sorted(float(m.get("duration_sec", 30)) for m in top_half)
    best_min = max(15, round(durs[0] - 4))
    best_max = min(55, max(best_min + 10, round(durs[-1] + 4)))

    apv_vals = [float(m["avg_view_percentage"]) for m in valid if m.get("avg_view_percentage")]
    avg_apv = round(sum(apv_vals) / len(apv_vals), 1) if apv_vals else None

    word_counts: Dict[str, int] = {}
    for m in top_half:
        title_low = str(m.get("title", "")).lower()
        words = set(re.findall(r"[a-zA-ZÀ-ÿ0-9]{4,}", title_low))
        for w in words:
            if w not in _STOP_TITLE_WORDS:
                word_counts[w] = word_counts.get(w, 0) + 1
    top_words = [w for w, _ in sorted(word_counts.items(), key=lambda kv: kv[1], reverse=True)[:6]]

    avg_title_len = round(sum(len(str(m.get("title", ""))) for m in top_half) / len(top_half))
    return {
        "sample_size": len(valid),
        "has_sufficient_data": True,
        "median_views": median_views,
        "best_duration_min_sec": best_min,
        "best_duration_max_sec": best_max,
        "best_title_length_max": min(48, max(28, avg_title_len + 4)),
        "winning_hook_keywords": top_words,
        "avg_view_percentage": avg_apv,
    }


def build_viral_short_payload(
    topic: str,
    locked_voice: str = "nl-NL-FennaNeural",
    language: str = "nl",
    loop_endings: bool = True,
    music_mode: str = "auto:auto",
    insights: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    clean_topic = (topic or "").strip() or (
        "Why silence makes people nervous" if language == "en" else "Waarom stilte mensen onzeker maakt"
    )
    title = lint_short_title(clean_topic[:42])["title"] or clean_topic[:42]

    if language == "en":
        lines = [
            f"Stop explaining too much when {clean_topic.lower()}.",
            "Most people think talking more creates trust.",
            "In reality, it quietly hands away your control.",
            "Look at what happens when you pause for 3 full seconds.",
            "The other person leans in and starts filling the silence.",
            "Stay calm, hold eye contact, and keep your answer short.",
            "And that's exactly why you should remember this rule..."
            if loop_endings
            else "Test this once today and watch the shift.",
        ]
        beats = [
            {"say": lines[0], "title": "STOP THIS MISTAKE", "prop": "exclamation", "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}]},
            {"say": lines[1], "title": "COMMON MYTH", "prop": "speech", "figures": [{"who": "a", "pose": "explain", "at": "left", "emotion": "curious"}, {"who": "b", "pose": "nod", "at": "right", "emotion": "neutral"}]},
            {"say": lines[2], "title": "LOSING CONTROL", "prop": "shield", "figures": [{"who": "a", "pose": "step_back", "at": "center", "emotion": "tense"}]},
            {"say": lines[3], "title": "3 SECOND PAUSE", "prop": "clock", "figures": [{"who": "a", "pose": "arms_crossed", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "think", "at": "right", "emotion": "curious"}]},
            {"say": lines[4], "title": "THEY LEAN IN", "prop": "eye", "figures": [{"who": "a", "pose": "lean_in", "at": "right", "emotion": "curious"}, {"who": "b", "pose": "idle", "at": "left", "emotion": "tense"}]},
            {"say": lines[5], "title": "HOLD EYE CONTACT", "prop": "lightbulb", "figures": [{"who": "a", "pose": "point", "at": "center", "emotion": "confident"}]},
            {"say": lines[6], "title": "REMEMBER THIS", "prop": "steps", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}]},
        ]
        description = f"{title}. Quick psychology breakdown.\n\n#shorts #psychology #bodylanguage"
        tags = ["shorts", "psychology", "communication", "mindset"]
    else:
        lines = [
            f"Stop met te veel uitleggen bij: {clean_topic.lower()}.",
            "De meeste mensen denken dat meer praten vertrouwen geeft.",
            "Maar in werkelijkheid geef je dan juist je controle weg.",
            "Kijk wat er gebeurt als je plots 3 seconden stil bent.",
            "De ander leunt voorover en vult de stilte zelf in.",
            "Blijf rustig, houd oogcontact en houd je antwoord kort.",
            "En precies daarom moet je deze regel altijd onthouden..."
            if loop_endings
            else "Test dit vandaag één keer en zie direct het verschil.",
        ]
        beats = [
            {"say": lines[0], "title": "STOP DEZE FOUT", "prop": "exclamation", "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}]},
            {"say": lines[1], "title": "VEELGEMAAKTE FOUT", "prop": "speech", "figures": [{"who": "a", "pose": "explain", "at": "left", "emotion": "curious"}, {"who": "b", "pose": "nod", "at": "right", "emotion": "neutral"}]},
            {"say": lines[2], "title": "CONTROLE WEG", "prop": "shield", "figures": [{"who": "a", "pose": "step_back", "at": "center", "emotion": "tense"}]},
            {"say": lines[3], "title": "3 SECONDEN STIL", "prop": "clock", "figures": [{"who": "a", "pose": "arms_crossed", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "think", "at": "right", "emotion": "curious"}]},
            {"say": lines[4], "title": "ANDERE LEUNT VOOROVER", "prop": "eye", "figures": [{"who": "a", "pose": "lean_in", "at": "right", "emotion": "curious"}, {"who": "b", "pose": "idle", "at": "left", "emotion": "tense"}]},
            {"say": lines[5], "title": "HOUD OOGCONTACT", "prop": "lightbulb", "figures": [{"who": "a", "pose": "point", "at": "center", "emotion": "confident"}]},
            {"say": lines[6], "title": "ONTHOUD DEZE REGEL", "prop": "steps", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}]},
        ]
        description = f"{title}. Korte uitleg over psychologie en gedrag.\n\n#shorts #psychologie #gedrag"
        tags = ["shorts", "psychologie", "gedrag", "communicatie"]

    clean_beats = worker.sanitize_beats(beats)
    min_s = int((insights or {}).get("best_duration_min_sec") or 20)
    max_s = int((insights or {}).get("best_duration_max_sec") or 38)
    audit = audit_short_retention(title, clean_beats, "snel", min_s, max_s)

    return {
        "title": title,
        "script": " ".join(lines),
        "description": description,
        "tags": tags,
        "format": "9:16",
        "tempo": "snel",
        "voice": locked_voice,
        "music_path": music_mode or "auto:auto",
        "target_seconds": max(18, min(58, round(audit["estimated_seconds"] + 1))),
        "beats": clean_beats,
        "audit": audit,
    }


def choose_next_topic(topics: List[str], used_titles: List[str], insights: Optional[Dict[str, Any]] = None) -> str:
    clean_topics = [t.strip() for t in (topics or []) if isinstance(t, str) and t.strip()]
    if not clean_topics:
        return "Waarom stilte mensen onzeker maakt"
    used_low = {t.lower().strip() for t in (used_titles or []) if t}
    unused = [t for t in clean_topics if t.lower()[:28] not in {u[:28] for u in used_low}]
    pool = unused if unused else clean_topics

    keywords = [k.lower() for k in ((insights or {}).get("winning_hook_keywords") or [])]
    if keywords:
        def _rank(topic: str) -> Tuple[int, int]:
            low = topic.lower()
            hits = sum(1 for k in keywords if k in low)
            return (hits, -len(topic))
        return max(pool, key=_rank)
    return pool[0]
