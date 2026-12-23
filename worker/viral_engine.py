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

import random
import re
from typing import Any, Dict, List, Optional, Tuple

import worker

HOOK_TYPES: Tuple[str, ...] = ("claim_contrast", "question_curiosity", "story_situation")
TEMPLATE_VERSION = "v2-anti-template"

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


def duration_bucket(duration_sec: float) -> str:
    if duration_sec <= 25:
        return "kort (<=25s)"
    if duration_sec <= 40:
        return "midden (26-40s)"
    return "lang (41-60s)"


def pick_hook_type_bandit(
    arms: Dict[str, List[float]],
    mu0: float = 50.0,
    sd: float = 15.0,
    k: int = 5,
    floor: float = 0.2,
    rng: Optional[random.Random] = None,
) -> str:
    """Thompson sampling met krimp richting het gemiddelde (Claude-recept voor kleine N)."""
    if not arms:
        return HOOK_TYPES[0]
    generator = rng or random
    if generator.random() < floor:
        return generator.choice(list(arms.keys()))

    def _draw(scores: List[float]) -> float:
        n = len(scores) + k
        mean = (sum(scores) + k * mu0) / n
        sigma = sd / (n ** 0.5)
        return generator.gauss(mean, sigma)

    return max(arms.keys(), key=lambda name: _draw(arms[name]))


def flag_weak_beats_from_retention_curve(
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    curve: List[Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], Optional[float]]:
    """Koppelt dalingen in de YouTube-retentiecurve aan beats en berekent hook_retention_2s."""
    if not beats or not beat_durations or len(curve) < 2:
        return [], None
    total_sec = sum(float(d) for d in beat_durations)
    if total_sec <= 0:
        return [], None

    pts = sorted(
        [
            {
                "ratio": float(p.get("ratio", p.get("elapsedVideoTimeRatio", 0.0))),
                "watch": float(p.get("audienceWatchRatio", p.get("watch", 0.0))),
            }
            for p in curve
        ],
        key=lambda x: x["ratio"],
    )

    def _watch_at_sec(sec: float) -> float:
        r = max(0.0, min(1.0, sec / total_sec))
        if r <= pts[0]["ratio"]:
            return pts[0]["watch"]
        for i in range(1, len(pts)):
            if pts[i]["ratio"] >= r:
                a, b = pts[i - 1], pts[i]
                t = (r - a["ratio"]) / (b["ratio"] - a["ratio"]) if b["ratio"] > a["ratio"] else 0.0
                return a["watch"] + (b["watch"] - a["watch"]) * t
        return pts[-1]["watch"]

    hook_retention_2s = round(_watch_at_sec(min(2.0, total_sec)), 3)

    cum = 0.0
    raw: List[Dict[str, Any]] = []
    for idx, beat in enumerate(beats):
        dur = float(beat_durations[idx]) if idx < len(beat_durations) else 2.0
        start_s = cum
        end_s = cum + dur
        cum = end_s
        drop = max(0.0, _watch_at_sec(start_s) - _watch_at_sec(end_s))
        figs = beat.get("figures") or [{}]
        raw.append({
            "beat_index": idx,
            "start_sec": round(start_s, 1),
            "end_sec": round(end_s, 1),
            "drop": round(drop, 3),
            "pose": figs[0].get("pose", "idle"),
            "prop": beat.get("prop", "none"),
            "say": str(beat.get("say", "")),
        })

    drops_sorted = sorted(r["drop"] for r in raw)
    median_drop = drops_sorted[len(drops_sorted) // 2] if drops_sorted else 0.0
    flagged = [
        {**r, "median_drop": median_drop, "flagged": bool(median_drop > 0 and r["drop"] > median_drop * 1.5)}
        for r in raw
    ]
    return flagged, hook_retention_2s


def _quality_score(item: Dict[str, Any]) -> float:
    studio_pct = item.get("studio_viewed_pct")
    if studio_pct is not None:
        return float(studio_pct)
    curve = item.get("retention_curve") or []
    if curve and isinstance(curve[0], dict) and curve[0].get("relativeRetentionPerformance") is not None:
        return float(curve[0]["relativeRetentionPerformance"]) * 100.0
    apv = item.get("avg_view_percentage")
    if apv is not None:
        return float(apv)
    return 0.0


def analyze_channel_performance(metrics: List[Dict[str, Any]]) -> Dict[str, Any]:
    valid = [
        m for m in (metrics or [])
        if float(m.get("duration_sec", 0) or 0) > 0 and float(m.get("duration_sec", 0) or 0) <= 180
    ]

    hook_arms: Dict[str, List[float]] = {ht: [] for ht in HOOK_TYPES}
    for m in valid:
        ht = str(m.get("hook_type") or "")
        if ht in hook_arms:
            sc = _quality_score(m)
            if sc > 0:
                hook_arms[ht].append(sc)

    hook_type_stats = [
        {
            "hook_type": ht,
            "count": len(vals),
            "mean_score": round(sum(vals) / len(vals), 1) if vals else 0.0,
        }
        for ht, vals in hook_arms.items()
    ]

    n = len(valid)
    phase = "baseline" if n < 10 else ("testing" if n < 30 else "optimizing")
    has_power = sum(1 for s in hook_type_stats if s["count"] >= 8) >= 2
    evidence_level = "getest" if has_power else ("aanwijzing" if n >= 5 else "vuistregel")

    engaged_vals = sorted(
        int(m["engaged_views"])
        for m in valid
        if m.get("engaged_views") is not None and int(m.get("engaged_views") or 0) >= 0
    )
    median_engaged = engaged_vals[len(engaged_vals) // 2] if engaged_vals else None

    if n < 5:
        views_small = sorted(int(m.get("views", 0) or 0) for m in valid)
        return {
            "sample_size": n,
            "has_sufficient_data": False,
            "evidence_level": "vuistregel",
            "phase": "baseline",
            "median_views": views_small[len(views_small) // 2] if views_small else 0,
            "median_engaged_views": median_engaged,
            "best_duration_min_sec": 20,
            "best_duration_max_sec": 38,
            "best_duration_bucket": duration_bucket(29),
            "best_title_length_max": 44,
            "winning_hook_keywords": [],
            "hook_type_stats": hook_type_stats,
            "hook_arms": hook_arms,
            "avg_view_percentage": valid[0].get("avg_view_percentage") if valid else None,
        }

    views_sorted = sorted(int(m.get("views", 0) or 0) for m in valid)
    median_views = views_sorted[len(views_sorted) // 2]

    scored = sorted(valid, key=_quality_score, reverse=True)
    top_half = scored[: max(1, (len(scored) + 1) // 2)]
    durs = sorted(float(m.get("duration_sec", 30)) for m in top_half)
    best_min = max(15, round(durs[0] - 4))
    best_max = min(55, max(best_min + 10, round(durs[-1] + 4)))

    apv_vals = [float(m["avg_view_percentage"]) for m in valid if m.get("avg_view_percentage") is not None]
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
        "sample_size": n,
        "has_sufficient_data": has_power,
        "evidence_level": evidence_level,
        "phase": phase,
        "median_views": median_views,
        "median_engaged_views": median_engaged,
        "best_duration_min_sec": best_min,
        "best_duration_max_sec": best_max,
        "best_duration_bucket": duration_bucket((best_min + best_max) / 2.0),
        "best_title_length_max": min(48, max(28, avg_title_len + 4)),
        "winning_hook_keywords": top_words,
        "hook_type_stats": hook_type_stats,
        "hook_arms": hook_arms,
        "avg_view_percentage": avg_apv,
    }


def build_viral_short_payload(
    topic: str,
    locked_voice: str = "nl-NL-FennaNeural",
    language: str = "nl",
    loop_endings: bool = True,
    music_mode: str = "auto:auto",
    insights: Optional[Dict[str, Any]] = None,
    hook_type: Optional[str] = None,
) -> Dict[str, Any]:
    clean_topic = (topic or "").strip() or (
        "Why silence makes people nervous" if language == "en" else "Waarom stilte mensen onzeker maakt"
    )
    chosen_hook = hook_type if hook_type in HOOK_TYPES else HOOK_TYPES[0]
    title = lint_short_title(clean_topic[:42])["title"] or clean_topic[:42]

    if language == "en":
        if chosen_hook == "question_curiosity":
            opener, opener_title = f"Why do people freeze when {clean_topic.lower()}?", "WHY IT WORKS"
        elif chosen_hook == "story_situation":
            opener, opener_title = f"Watch this 3-second shift during {clean_topic.lower()}.", "3 SECOND SHIFT"
        else:
            opener, opener_title = f"Stop explaining too much when {clean_topic.lower()}.", "STOP THIS MISTAKE"
        lines = [
            opener,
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
            {"say": lines[0], "title": opener_title, "prop": "exclamation", "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}]},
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
        if chosen_hook == "question_curiosity":
            opener, opener_title = f"Waarom gebeurt dit direct bij: {clean_topic.lower()}?", "WAAROM DIT WERKT"
        elif chosen_hook == "story_situation":
            opener, opener_title = f"Kijk wat er in 3 seconden gebeurt: {clean_topic.lower()}.", "3 SECONDEN EFFECT"
        else:
            opener, opener_title = f"Stop met te veel uitleggen bij: {clean_topic.lower()}.", "STOP DEZE FOUT"
        lines = [
            opener,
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
            {"say": lines[0], "title": opener_title, "prop": "exclamation", "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}]},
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
    script_text = " ".join(lines)
    word_count = len([w for w in script_text.split() if w])
    wps = round(word_count / audit["estimated_seconds"], 2) if audit["estimated_seconds"] > 0 else 0.0

    return {
        "title": title,
        "script": script_text,
        "description": description,
        "tags": tags,
        "format": "9:16",
        "tempo": "snel",
        "voice": locked_voice,
        "music_path": music_mode or "auto:auto",
        "target_seconds": max(18, min(58, round(audit["estimated_seconds"] + 1))),
        "beats": clean_beats,
        "hook_type": chosen_hook,
        "template_version": TEMPLATE_VERSION,
        "words_per_second": wps,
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
