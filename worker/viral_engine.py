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

import math
import random
import re
from typing import Any, Dict, List, Optional, Tuple

import worker

HOOK_TYPES: Tuple[str, ...] = ("claim_contrast", "question_curiosity", "story_situation")
TEMPLATE_VERSION = "v4-unspoken-standard"
MAX_DURATION_SEC = 26.0
MIN_DURATION_SEC = 20.0
MIN_SPOKEN_WORDS = 55
MAX_SPOKEN_WORDS = 70
MAX_HOOK_WORDS = 9
MAX_SHOT_SEC = 4.5
MIN_LEARNING_LOOP_VIDEOS = 10

_FILLER_OPENERS_RE = re.compile(
    r"^(hallo|hoi|hey|welkom|vandaag gaan we|in deze video|ik ga je|hello|hi guys|welcome|today we|in this video|let me tell you)\b",
    re.IGNORECASE,
)
_OUTRO_SUBSCRIBE_RE = re.compile(
    r"\b(abonneer|abonneren|subscribe|like and subscribe|follow for more|volg me|volg voor meer|link in bio|bedankt voor het kijken|thanks for watching)\b",
    re.IGNORECASE,
)
_HOOK_TRIGGER_RE = re.compile(
    r"\b(waarom|nooit|altijd|stop|geheim|fout|truth|secret|never|always|why|mistake|trick|psycholog|stilte|silence|regel|rule|3|drie|vijf|5|eerste|first|wat als|what if|deze zin|this phrase|kijk|look)\b",
    re.IGNORECASE,
)
_LOOP_BRIDGE_RE = re.compile(
    r"\b(daarom|precies daarom|en daarom|en dat is|dat is de reden|de reden|onthoud dus|nu zie je|dat verklaart|that is the exact reason|why you should|explains the exact reason|shifts the moment|finally know|all starts when|and that's why|which is why|the reason|zo zie je|and remember)\b",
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
            last.get("loopEnding") is True
            or _LOOP_BRIDGE_RE.search(str(last["say"]))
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


_PSYCH_THEME_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "liefde": (
        "love", "liefde", "date", "dating", "daten", "crush", "attract", "attraction",
        "aantrek", "chase", "miss", "missed", "missen", "romantic", "relatie",
        "relationship", "heart", "hart", "text", "texting", "appje", "flirt",
        "chemistry", "chemie", "loyal", "partner", "verliefd", "replaced", "attachment",
    ),
    "gesprek": (
        "talk", "talking", "praten", "conversation", "gesprek", "small talk", "boring",
        "saai", "fun to talk", "listen", "luisteren", "story", "stories", "verhaal",
        "impression", "indruk", "open up", "understood", "begrepen", "awkward silence",
        "charisma", "like you", "aardig",
    ),
    "respect": (
        "respect", "status", "confident", "confidence", "zelfverzekerd", "authority",
        "autoriteit", "leader", "leider", "room", "weight", "disrespect", "value",
        "waarde", "arrogant", "calm voice", "heated", "disagreement", "discussie",
    ),
    "grenzen": (
        "boundary", "boundaries", "grens", "grenzen", "guilt", "guilty", "schuldgevoel",
        "say no", "nee zeggen", "pleasing", "pleasen", "manipul", "walk away", "weglopen",
        "dignity", "passive aggressive", "toxic", "confront", "argument", "ruzie",
    ),
    "rust": (
        "overthink", "overthinking", "pieker", "piekeren", "night", "nacht", "sleep",
        "peace", "inner peace", "rust", "stress", "nervous system", "approval",
        "unbothered", "pressure", "paralysis", "uitstel", "racing thoughts", "focus", "anxious",
    ),
    "signalen": (
        "body language", "lichaamstaal", "signal", "signals", "signaal", "signalen",
        "read people", "mensen lezen", "silence", "stilte", "silent", "eye contact",
        "oogcontact", "unspoken", "unsaid", "micro", "decode", "group", "trust", "lie",
    ),
}

_THEME_LABELS_NL: Dict[str, str] = {
    "liefde": "Liefde & aantrekkingskracht",
    "gesprek": "Gesprekken & connectie",
    "respect": "Respect & status",
    "grenzen": "Grenzen & manipulatie",
    "rust": "Piekeren & innerlijke rust",
    "signalen": "Lichaamstaal & stille signalen",
}

_SIM_STOPWORDS = {
    "how", "to", "without", "why", "what", "when", "where", "which", "who",
    "your", "you", "they", "them", "their", "people", "person", "anyone", "everyone",
    "someone", "every", "always", "never", "really", "actually", "fast", "instantly",
    "make", "made", "get", "getting", "being", "been", "be", "the", "a", "an", "and",
    "or", "but", "with", "from", "for", "into", "that", "this", "than", "then", "about",
    "in", "on", "at", "of", "by", "as", "do", "does", "hoe", "wat", "waarom", "zonder",
    "met", "voor", "van", "naar", "een", "het", "de", "dat", "die", "dit", "als", "dan",
    "maar", "je", "jij", "jou", "ze", "zij", "hen", "mensen", "iemand",
}

_STEM_RULES: Tuple[Tuple[str, str], ...] = (
    (r"overthinking|overthink|piekeren|piekert", "overthink"),
    (r"boundaries|boundary|grenzen|grens", "boundari"),
    (r"attraction|attracted|attract|aantrek", "attract"),
    (r"conversations|conversation|gesprekken|gesprek", "convers"),
    (r"relationships|relationship|relaties|relatie", "relation"),
    (r"respecting|respected|respect", "respect"),
    (r"confidence|confident|zelfverzekerd", "confid"),
    (r"silently|silence|silent|stilte", "silenc"),
    (r"texting|texted|texts|text|appjes|appje", "text"),
    (r"missing|missed|miss|missen", "miss"),
    (r"listening|listened|listen|luister", "listen"),
    (r"talking|talked|talk|praten", "talk"),
    (r"pleasing|pleased|please|pleasen", "pleas"),
    (r"manipul\w*", "manipul"),
    (r"guilty|guilt|schuldgevoel", "guilt"),
    (r"signals|signal|signaal|signalen", "signal"),
    (r"chasing|chased|chase", "chase"),
)

SMART_TOPIC_BLUEPRINTS: List[Dict[str, Any]] = [
    {
        "id": "liefde-chase",
        "theme": "liefde",
        "title": "How To Make Them Chase You (Without Playing Games)",
        "question_nl": "Waarom verliezen mensen interesse zodra je altijd meteen beschikbaar bent?",
        "mistake_en": "Most people reply in three seconds and drop every plan to seem caring.",
        "mech_en": "When your time feels guaranteed, the brain stops registering value.",
        "shift_en": "Keep your own rhythm and give warm attention only when you truly arrive.",
        "payoff_en": "They start protecting your time and leaning toward you first.",
        "mistake_nl": "Veel mensen reageren direct en zeggen alles af om maar lief te lijken.",
        "mech_nl": "Zodra jouw tijd vanzelfsprekend voelt, ziet het brein er minder waarde in.",
        "shift_nl": "Houd je eigen ritme vast en geef pas volle aandacht als je er echt bent.",
        "payoff_nl": "De ander gaat jouw tijd bewaken en zoekt zelf sneller toenadering.",
    },
    {
        "id": "liefde-text-tension",
        "theme": "liefde",
        "title": "How To Text With Subtle Tension (Without Being Needy)",
        "question_nl": "Welk klein detail in een appje maakt dat iemand aan je blijft denken?",
        "mistake_en": "Sending five dry questions in a row feels like a chore to answer.",
        "mech_en": "Curiosity stays alive when a message leaves one warm picture unfinished.",
        "shift_en": "Share one specific callback from your last moment, then step back calmly.",
        "payoff_en": "Their mind keeps replaying your voice long after locking the screen.",
        "mistake_nl": "Vijf losse vragen achter elkaar sturen voelt voor de ander als een verplichting.",
        "mech_nl": "Nieuwsgierigheid blijft hangen zodra een bericht één warm beeld openlaat.",
        "shift_nl": "Noem één concreet moment van jullie laatst samen en leg daarna je telefoon weg.",
        "payoff_nl": "Diegene blijft nog uren aan jouw woorden denken nadat het scherm uit is.",
    },
    {
        "id": "liefde-missed",
        "theme": "liefde",
        "title": "How To Be Missed Every Day (Without Texting First)",
        "question_nl": "Wat triggert onbewust het gevoel dat iemand jou begint te missen?",
        "mistake_en": "Double-checking every hour erases the contrast that creates longing.",
        "mech_en": "People miss the specific emotional feeling they only experience around you.",
        "shift_en": "End good moments right at their peak instead of dragging them out.",
        "payoff_en": "That unfinished warmth pulls their thoughts straight back to you.",
        "mistake_nl": "Elk uur iets sturen haalt precies het gemis weg waar spanning uit ontstaat.",
        "mech_nl": "Mensen missen het unieke gevoel dat ze alleen bij jou ervaren.",
        "shift_nl": "Rond fijne momenten af op het hoogtepunt in plaats van ze leeg te trekken.",
        "payoff_nl": "Dat onafgemaakte warme gevoel trekt hun gedachten vanzelf terug naar jou.",
    },
    {
        "id": "liefde-fake-interest",
        "theme": "liefde",
        "title": "How To Spot Fake Romantic Interest (Without Getting Hurt)",
        "question_nl": "Hoe zie je het verschil tussen échte liefde en alleen aandacht willen?",
        "mistake_en": "Listening only to sweet midnight promises hides who shows up in daylight.",
        "mech_en": "Attention seekers love your reaction; genuine affection invests in your reality.",
        "shift_en": "Watch whether their effort stays consistent when nothing is in it for them.",
        "payoff_en": "Clarity arrives fast once you weigh patterns instead of sweet words.",
        "mistake_nl": "Alleen luisteren naar lieve appjes laat niet zien wie er overdag echt voor je staat.",
        "mech_nl": "Aandachtzoekers jagen op jouw reactie; echte liefde investeert in jouw dagelijks leven.",
        "shift_nl": "Let op of hun moeite blijft bestaan als ze niets van je nodig hebben.",
        "payoff_nl": "Zodra je gedrag volgt in plaats van beloftes, zie je direct waar je staat.",
    },
    {
        "id": "gesprek-fun",
        "theme": "gesprek",
        "title": "How To Be Fun To Talk To (Without Being Boring)",
        "question_nl": "Waarom klappen mensen dicht als je gesprekken op een vragenvuur lijken?",
        "mistake_en": "Stacking question after question turns a talk into an exhausting exam.",
        "mech_en": "People relax when you trade a short reaction before asking the next thing.",
        "shift_en": "Replace your next question with a playful observation about what they just said.",
        "payoff_en": "Suddenly they open up and start enjoying every minute with you.",
        "mistake_nl": "De ene vraag na de andere stapelen maakt een gesprek al snel een verhoor.",
        "mech_nl": "Mensen ontspannen pas zodra jij eerst een eigen reactie teruggeeft.",
        "shift_nl": "Vervang je volgende vraag door één korte observatie over wat de ander net zei.",
        "payoff_nl": "Plotseling gaan ze mee in je energie en voelt praten met jou moeiteloos.",
    },
    {
        "id": "gesprek-understood",
        "theme": "gesprek",
        "title": "How To Make People Feel Understood (Without Giving Advice)",
        "question_nl": "Hoe voelt iemand zich diep begrepen terwijl jij bijna geen advies geeft?",
        "mistake_en": "Jumping straight to solutions makes the other person feel unheard.",
        "mech_en": "Naming the emotion behind their words unlocks instant trust.",
        "shift_en": "Echo the feeling in five plain words and nod once slowly.",
        "payoff_en": "They feel closer to you than to people who talked for an hour.",
        "mistake_nl": "Metéén met oplossingen komen geeft de ander het gevoel dat hun emotie wordt overgeslagen.",
        "mech_nl": "Het gevoel achter iemands verhaal benoemen geeft direct diep vertrouwen.",
        "shift_nl": "Vat in vijf simpele woorden samen hoe dat moet voelen en knik rustig.",
        "payoff_nl": "Ze voelen zich meteen dichter bij jou dan bij mensen die een uur advies gaven.",
    },
    {
        "id": "respect-instant",
        "theme": "respect",
        "title": "How To Earn Instant Deep Respect (Without Being Loud)",
        "question_nl": "Waarom verlies je onbedoeld respect zodra je elk besluit uitgebreid gaat verdedigen?",
        "mistake_en": "Over-explaining your choices sounds like you are begging for permission.",
        "mech_en": "High-status posture stays clear, brief, and unafraid of a pause.",
        "shift_en": "State your point cleanly once and close your mouth calmly.",
        "payoff_en": "The room adjusts to your pace within seconds.",
        "mistake_nl": "Je keuzes eindeloos verdedigen klinkt alsof je om toestemming vraagt.",
        "mech_nl": "Echte autoriteit is helder, kort en niet bang voor een stilte achteraf.",
        "shift_nl": "Zeg één keer rustig hoe je erin staat en houd daarna je lippen ontspannen op elkaar.",
        "payoff_nl": "De hele ruimte past zich binnen seconden aan jouw tempo aan.",
    },
    {
        "id": "respect-disrespect",
        "theme": "respect",
        "title": "How To Shut Down Subtle Disrespect (Without Starting Drama)",
        "question_nl": "Welke reactie op een subtiele steek onder water herstelt meteen jouw respect?",
        "mistake_en": "Laughing politely at a hurtful joke invites the next bigger jab.",
        "mech_en": "Quiet neutrality forces the joke-teller to sit with their own awkwardness.",
        "shift_en": "Look calmly at them and ask plainly: what did you mean by that?",
        "payoff_en": "They scramble to backtrack while everyone respects your composure.",
        "mistake_nl": "Beleefd meelachen met een vervelende grap nodigt meteen uit tot de volgende.",
        "mech_nl": "Een kalme stilte dwingt de ander om in zijn eentje met zijn grap te blijven zitten.",
        "shift_nl": "Kijk iemand rustig aan zonder te glimlachen en vraag kalm wat ze bedoelden.",
        "payoff_nl": "Diegene krabbelt meteen terug terwijl iedereen ziet dat je stevig staat.",
    },
    {
        "id": "grenzen-no",
        "theme": "grenzen",
        "title": "How To Say No With Calm (Without Feeling Guilty)",
        "question_nl": "Waarom zeggen we toch ja als ons hele lichaam nee schreeuwt?",
        "mistake_en": "Inventing fake excuses opens a door for someone to negotiate your boundary.",
        "mech_en": "Guilt fades faster when your no is polite, warm, and completely final.",
        "shift_en": "Say simply that you cannot take it on right now, and stop justifying.",
        "payoff_en": "Good people respect clarity while takers move along immediately.",
        "mistake_nl": "Allerlei smoesjes verzinnen geeft de ander direct ruimte om te blijven onderhandelen.",
        "mech_nl": "Schuldgevoel zakt veel sneller als je nee vriendelijk, helder en zonder smoesjes is.",
        "shift_nl": "Zeg simpelweg dat het nu niet lukt en leg er geen extra verhaal achteraan.",
        "payoff_nl": "Prettige mensen accepteren dat direct en profiteurs haken vanzelf af.",
    },
    {
        "id": "grenzen-walkaway",
        "theme": "grenzen",
        "title": "How To Walk Away With Dignity (Without Explaining Why)",
        "question_nl": "Waarom dwingt rustig weglopen meer inzicht af dan een urenlange ruzie?",
        "mistake_en": "Staying to argue with someone committed to misunderstanding you drains your soul.",
        "mech_en": "Closing the door peacefully transfers all noise back to where it started.",
        "shift_en": "Pick up your coat, wish them well briefly, and actually step out.",
        "payoff_en": "Dignity stays intact the moment you protect your doorway.",
        "mistake_nl": "Blijven discussiëren met iemand die niet wil luisteren put je alleen maar uit.",
        "mech_nl": "De deur rustig dichtdoen legt alle onrust terug waar hij thuishoort.",
        "shift_nl": "Trek rustig je jas aan, wens iemand kort het beste en loop écht weg.",
        "payoff_nl": "Je eigenwaarde blijft heel zodra jij je eigen deur durft te bewaken.",
    },
    {
        "id": "rust-night",
        "theme": "rust",
        "title": "How To Quiet Nighttime Overthinking Fast (Without Fighting Thoughts)",
        "question_nl": "Waarom speelt je brein juist midden in de nacht oude gesprekken af?",
        "mistake_en": "Arguing with anxious thoughts at midnight wakes your stress center up further.",
        "mech_en": "Your mind loops unfinished topics because it sees no safe place holding them.",
        "shift_en": "Write one tiny next morning action down and close the notebook cleanly.",
        "payoff_en": "The mental alarm drops once the brain sees tomorrow has a plan.",
        "mistake_nl": "Om middernacht discussiëren met je gedachten zet je brein alleen maar verder aan.",
        "mech_nl": "Je hoofd blijft malen zolang een probleem nergens buiten je hoofd geparkeerd staat.",
        "shift_nl": "Schrijf één klein actiepunt voor morgenochtend op en klap het schriftje direct dicht.",
        "payoff_nl": "Het innerlijke alarm zakt zodra je brein ziet dat morgen is opgevangen.",
    },
    {
        "id": "signalen-body",
        "theme": "signalen",
        "title": "How To Read Unspoken Body Language (Without Guessing Wrong)",
        "question_nl": "Wat verraden iemands voeten binnen twee seconden over wat ze echt willen?",
        "mistake_en": "Staring only at someone smiling face misses where they really want to go.",
        "mech_en": "People control their face closely, while their feet stay brutally honest.",
        "shift_en": "Notice quietly whether their torso and feet angle toward you or the door.",
        "payoff_en": "Real interest or hurry shows up long before words admit it.",
        "mistake_nl": "Alleen naar een beleefde glimlach kijken verbergt vaak wat iemand echt denkt.",
        "mech_nl": "Mensen sturen hun gezicht strak aan, maar hun voeten wijzen onbewust eerlijk.",
        "shift_nl": "Kijk subtiel of iemands bovenlichaam en voeten naar jou toe wijzen of naar de uitgang.",
        "payoff_nl": "Zo zie je echte aandacht of haast al lang voordat woorden dat toegeven.",
    },
]

_THEME_CHOREOGRAPHY: Dict[str, List[Dict[str, Any]]] = {
    "liefde": [
        {"prop": "heart", "lighting": "spotlight", "figures": [{"who": "a", "pose": "walk_toward", "at": "left", "emotion": "curious", "gender": "boy"}, {"who": "b", "pose": "idle", "at": "right", "emotion": "neutral", "gender": "girl"}]},
        {"prop": "phone", "lighting": "dramatic", "scenicAction": "phone_glow", "figures": [{"who": "a", "pose": "scroll_phone", "at": "center", "emotion": "tense", "gender": "boy"}]},
        {"prop": "broken_heart", "lighting": "dramatic", "figures": [{"who": "a", "pose": "step_back", "at": "left", "emotion": "shocked", "gender": "boy"}, {"who": "b", "pose": "walk_away", "at": "right", "emotion": "neutral", "gender": "girl"}]},
        {"prop": "magnet", "lighting": "dual_spot", "figures": [{"who": "a", "pose": "whisper", "at": "left", "emotion": "confident", "gender": "boy"}, {"who": "b", "pose": "lean_in", "at": "right", "emotion": "curious", "gender": "girl"}]},
        {"prop": "heart", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "hug", "at": "left", "emotion": "happy", "gender": "boy"}, {"who": "b", "pose": "hug", "at": "right", "emotion": "happy", "gender": "girl"}]},
        {"prop": "star", "lighting": "spotlight", "figures": [{"who": "a", "pose": "lean_in", "at": "center", "emotion": "confident", "gender": "boy"}]},
        {"prop": "key", "lighting": "halo", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident", "gender": "boy"}]},
    ],
    "gesprek": [
        {"prop": "speech", "lighting": "spotlight", "figures": [{"who": "a", "pose": "hands_up", "at": "left", "emotion": "shocked"}, {"who": "b", "pose": "step_back", "at": "right", "emotion": "tense"}]},
        {"prop": "question", "lighting": "dual_spot", "figures": [{"who": "a", "pose": "argue", "at": "left", "emotion": "tense"}, {"who": "b", "pose": "arms_crossed", "at": "right", "emotion": "tense"}]},
        {"prop": "lightbulb", "lighting": "spotlight", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "curious"}]},
        {"prop": "mic", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "talk", "at": "left", "emotion": "happy"}, {"who": "b", "pose": "nod", "at": "right", "emotion": "curious"}]},
        {"prop": "magnet", "lighting": "dual_spot", "figures": [{"who": "a", "pose": "lean_in", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "listen", "at": "right", "emotion": "happy"}]},
        {"prop": "star", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "explain", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "listen", "at": "right", "emotion": "curious"}]},
        {"prop": "key", "lighting": "halo", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}]},
    ],
    "respect": [
        {"prop": "crown", "lighting": "spotlight", "figures": [{"who": "a", "pose": "walk_toward", "at": "center", "emotion": "confident"}]},
        {"prop": "warning", "lighting": "dramatic", "figures": [{"who": "a", "pose": "shrug", "at": "left", "emotion": "tense"}, {"who": "b", "pose": "point", "at": "right", "emotion": "shocked"}]},
        {"prop": "scale", "lighting": "spotlight", "figures": [{"who": "a", "pose": "arms_crossed", "at": "center", "emotion": "confident"}]},
        {"prop": "stairs", "lighting": "dual_spot", "figures": [{"who": "a", "pose": "climb_stairs", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "idle", "at": "right", "emotion": "curious"}]},
        {"prop": "eye", "lighting": "spotlight", "figures": [{"who": "a", "pose": "point", "at": "center", "emotion": "confident"}]},
        {"prop": "trophy", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "salute", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "nod", "at": "right", "emotion": "confident"}]},
        {"prop": "crown", "lighting": "halo", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}]},
    ],
    "grenzen": [
        {"prop": "shield", "lighting": "spotlight", "figures": [{"who": "a", "pose": "shield_pose", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "argue", "at": "right", "emotion": "tense"}]},
        {"prop": "chain", "lighting": "dramatic", "figures": [{"who": "a", "pose": "facepalm", "at": "center", "emotion": "tense"}]},
        {"prop": "warning", "lighting": "dramatic", "figures": [{"who": "a", "pose": "walk_and_punch", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "fall_shock", "at": "right", "emotion": "shocked"}]},
        {"prop": "door", "lighting": "spotlight", "figures": [{"who": "a", "pose": "door_slam", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "step_back", "at": "right", "emotion": "shocked"}]},
        {"prop": "shield", "lighting": "dual_spot", "figures": [{"who": "a", "pose": "walk_away", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "idle", "at": "right", "emotion": "tense"}]},
        {"prop": "door", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "open_door", "at": "center", "emotion": "happy"}]},
        {"prop": "key", "lighting": "halo", "figures": [{"who": "a", "pose": "arms_crossed", "at": "center", "emotion": "confident"}]},
    ],
    "rust": [
        {"prop": "moon", "lighting": "spotlight", "figures": [{"who": "a", "pose": "sit_think", "at": "center", "emotion": "tense"}]},
        {"prop": "lightning", "lighting": "dramatic", "figures": [{"who": "a", "pose": "hands_up", "at": "center", "emotion": "shocked"}]},
        {"prop": "brain", "lighting": "spotlight", "figures": [{"who": "a", "pose": "think", "at": "center", "emotion": "curious"}]},
        {"prop": "stairs", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "climb_stairs", "at": "center", "emotion": "confident"}]},
        {"prop": "hourglass", "lighting": "spotlight", "figures": [{"who": "a", "pose": "stop_hand", "at": "center", "emotion": "confident"}]},
        {"prop": "compass", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "nod", "at": "center", "emotion": "happy"}]},
        {"prop": "star", "lighting": "halo", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "happy"}]},
    ],
    "signalen": [
        {"prop": "eye", "lighting": "spotlight", "figures": [{"who": "a", "pose": "lean_in", "at": "left", "emotion": "curious"}, {"who": "b", "pose": "step_back", "at": "right", "emotion": "tense"}]},
        {"prop": "mask", "lighting": "dramatic", "figures": [{"who": "a", "pose": "point", "at": "left", "emotion": "curious"}, {"who": "b", "pose": "shrug", "at": "right", "emotion": "neutral"}]},
        {"prop": "mirror", "lighting": "dual_spot", "figures": [{"who": "a", "pose": "think", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "check_watch", "at": "right", "emotion": "tense"}]},
        {"prop": "speech", "lighting": "spotlight", "figures": [{"who": "a", "pose": "whisper", "at": "left", "emotion": "curious"}, {"who": "b", "pose": "listen", "at": "right", "emotion": "shocked"}]},
        {"prop": "hourglass", "lighting": "dramatic", "figures": [{"who": "a", "pose": "arms_crossed", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "lean_in", "at": "right", "emotion": "curious"}]},
        {"prop": "target", "lighting": "warm_glow", "figures": [{"who": "a", "pose": "nod", "at": "left", "emotion": "confident"}, {"who": "b", "pose": "nod", "at": "right", "emotion": "happy"}]},
        {"prop": "key", "lighting": "halo", "figures": [{"who": "a", "pose": "explain", "at": "center", "emotion": "confident"}]},
    ],
}


def classify_psychology_theme(text: str) -> str:
    low = f" {str(text or '').lower()} "
    best_theme = "gesprek"
    best_score = 0
    for theme, keywords in _PSYCH_THEME_KEYWORDS.items():
        score = 0
        for kw in keywords:
            if kw in low:
                score += 3 if " " in kw else 2
        if score > best_score:
            best_score = score
            best_theme = theme
    return best_theme


def normalize_topic_tokens(text: str) -> List[str]:
    cleaned = re.sub(r"[^a-z0-9à-ÿ\s]", " ", str(text or "").lower())
    out: List[str] = []
    seen = set()
    for raw in cleaned.split():
        if len(raw) < 2 or raw in _SIM_STOPWORDS:
            continue
        tok = raw
        for pat, repl in _STEM_RULES:
            tok = re.sub(pat, repl, tok)
        if len(tok) > 5:
            tok = re.sub(r"(ing|tion|ment|ness|less|able|ful|elijk|heid|en)$", "", tok)
        if len(tok) >= 2 and tok not in _SIM_STOPWORDS and tok not in seen:
            seen.add(tok)
            out.append(tok)
    return out


def compute_title_similarity(a: str, b: str) -> float:
    na = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9à-ÿ\s]", " ", str(a or "").lower())).strip()
    nb = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9à-ÿ\s]", " ", str(b or "").lower())).strip()
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if (len(na) >= 16 and na in nb) or (len(nb) >= 16 and nb in na):
        return 0.92
    ta = normalize_topic_tokens(na)
    tb = normalize_topic_tokens(nb)
    if not ta or not tb:
        return 0.0
    shared = set(ta) & set(tb)
    union = set(ta) | set(tb)
    jaccard = len(shared) / len(union) if union else 0.0
    containment = len(shared) / min(len(ta), len(tb))
    return round(0.55 * jaccard + 0.45 * containment, 3)


def is_too_similar_to_any(candidate: str, existing_titles: List[str], threshold: float = 0.46) -> bool:
    for ex in existing_titles or []:
        if ex and compute_title_similarity(candidate, ex) >= threshold:
            return True
    return False


def _theme_snapshot_score(item: Dict[str, Any]) -> float:
    views = max(10, int(item.get("views") or 0))
    view_score = math.log10(views) * 20.0
    apv = item.get("avg_view_percentage")
    apv_bonus = min(40.0, max(0.0, (float(apv) / 100.0) * 32.0)) if apv is not None else 14.0
    eng = item.get("engaged_views")
    eng_bonus = min(1.0, float(eng) / views) * 14.0 if (eng is not None and views > 0) else 6.0
    return view_score + apv_bonus + eng_bonus


def analyze_theme_performance(metrics: List[Dict[str, Any]], prior_k: float = 3.0) -> Dict[str, Any]:
    """Bayesian krimp-score per psychologie-thema zodat 1 piekvideo niet halsoverkop alles bepaalt."""
    valid = [m for m in (metrics or []) if str(m.get("title") or "").strip()]
    if not valid:
        return {
            "leading_theme": None,
            "channel_mean_score": 55.0,
            "themes": {
                t: {"theme": t, "label": _THEME_LABELS_NL[t], "count": 0, "avg_views": 0, "smoothed_score": 55.0}
                for t in _PSYCH_THEME_KEYWORDS
            },
        }
    all_scores = [_theme_snapshot_score(m) for m in valid]
    channel_mean = sum(all_scores) / len(all_scores)
    grouped: Dict[str, List[Dict[str, Any]]] = {t: [] for t in _PSYCH_THEME_KEYWORDS}
    for m in valid:
        grouped[classify_psychology_theme(str(m.get("title") or ""))].append(m)

    themes_out: Dict[str, Dict[str, Any]] = {}
    for t, rows in grouped.items():
        cnt = len(rows)
        avg_views = round(sum(int(r.get("views") or 0) for r in rows) / cnt) if cnt > 0 else 0
        sum_sc = sum(_theme_snapshot_score(r) for r in rows)
        smoothed = round((sum_sc + prior_k * channel_mean) / (cnt + prior_k), 2)
        themes_out[t] = {
            "theme": t,
            "label": _THEME_LABELS_NL[t],
            "count": cnt,
            "avg_views": avg_views,
            "smoothed_score": smoothed,
        }

    tested = [v for v in themes_out.values() if v["count"] > 0]
    leading = max(tested, key=lambda v: (v["smoothed_score"], v["avg_views"])) if tested else None
    return {
        "leading_theme": leading["theme"] if leading else None,
        "channel_mean_score": round(channel_mean, 2),
        "themes": themes_out,
    }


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

    theme_analysis = analyze_theme_performance(valid)
    n = len(valid)
    conclusions_unlocked = n >= MIN_LEARNING_LOOP_VIDEOS
    phase = "baseline" if not conclusions_unlocked else ("testing" if n < 30 else "optimizing")
    has_power = conclusions_unlocked and sum(1 for s in hook_type_stats if s["count"] >= 4) >= 2
    evidence_level = "getest" if has_power else ("aanwijzing" if conclusions_unlocked else "vuistregel")

    variables = ("hook_type", "topic", "length")
    active_variable = variables[n % len(variables)]
    locked_variables = [v for v in variables if v != active_variable]
    learning_loop = {
        "video_count": n,
        "min_required_videos": MIN_LEARNING_LOOP_VIDEOS,
        "conclusions_unlocked": conclusions_unlocked,
        "active_variable": active_variable,
        "locked_variables": locked_variables,
        "summary_nl": (
            f"Pas vanaf {MIN_LEARNING_LOOP_VIDEOS} gemeten video's trekken we conclusies ({n}/{MIN_LEARNING_LOOP_VIDEOS}). Nu wordt telkens maar één variabele ({active_variable}) aangepast."
            if not conclusions_unlocked
            else f"Leerloop actief ({n} video's): we testen nu één variabele ({active_variable}) terwijl {', '.join(locked_variables)} stabiel blijven."
        ),
    }

    engaged_vals = sorted(
        int(m["engaged_views"])
        for m in valid
        if m.get("engaged_views") is not None and int(m.get("engaged_views") or 0) >= 0
    )
    median_engaged = engaged_vals[len(engaged_vals) // 2] if engaged_vals else None

    if not conclusions_unlocked:
        views_small = sorted(int(m.get("views", 0) or 0) for m in valid)
        return {
            "sample_size": n,
            "has_sufficient_data": False,
            "conclusions_unlocked": False,
            "evidence_level": "vuistregel",
            "phase": "baseline",
            "median_views": views_small[len(views_small) // 2] if views_small else 0,
            "median_engaged_views": median_engaged,
            "best_duration_min_sec": int(MIN_DURATION_SEC),
            "best_duration_max_sec": int(MAX_DURATION_SEC),
            "best_duration_bucket": duration_bucket(23),
            "best_title_length_max": 44,
            "winning_hook_keywords": [],
            "hook_type_stats": hook_type_stats,
            "hook_arms": hook_arms,
            "avg_view_percentage": valid[0].get("avg_view_percentage") if valid else None,
            "theme_summary": theme_analysis,
            "learning_loop": learning_loop,
        }

    views_sorted = sorted(int(m.get("views", 0) or 0) for m in valid)
    median_views = views_sorted[len(views_sorted) // 2]

    scored = sorted(valid, key=_quality_score, reverse=True)
    top_half = scored[: max(1, (len(scored) + 1) // 2)]
    durs = sorted(float(m.get("duration_sec", 23)) for m in top_half)
    best_min = max(int(MIN_DURATION_SEC), min(int(MAX_DURATION_SEC) - 3, round(durs[0] - 2)))
    best_max = min(int(MAX_DURATION_SEC), max(best_min + 3, round(durs[-1] + 2)))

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
        "conclusions_unlocked": conclusions_unlocked,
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
        "theme_summary": theme_analysis,
        "learning_loop": learning_loop,
    }


def _find_blueprint_for_topic(topic: str) -> Optional[Dict[str, Any]]:
    clean = str(topic or "").strip()
    if not clean:
        return None
    best_bp: Optional[Dict[str, Any]] = None
    best_sim = 0.0
    for bp in SMART_TOPIC_BLUEPRINTS:
        sim = max(
            compute_title_similarity(clean, bp["title"]),
            compute_title_similarity(clean, bp["question_nl"]),
        )
        if sim > best_sim:
            best_sim = sim
            best_bp = bp
    return best_bp if best_sim >= 0.35 else None


PSYCHOLOGY_RESEARCH_BANK: List[Dict[str, Any]] = [
    {
        "id": "hazan-shaver-1987",
        "theme": "liefde",
        "authors": "Hazan & Shaver",
        "year": 1987,
        "title": "Romantic Love Conceptualized as an Attachment Process",
        "publication": "Journal of Personality and Social Psychology",
        "principle": "Volwassen aantrekkingskracht volgt voorspelbare hechtingspatronen; onrustig najagen vergroot juist emotionele afstand.",
        "keywords": ("love", "liefde", "chase", "attract", "miss", "text", "app", "attachment", "distance"),
    },
    {
        "id": "aron-1997",
        "theme": "gesprek",
        "authors": "Aron, Melinat, Aron, Vallone & Bator",
        "year": 1997,
        "title": "The Experimental Generation of Interpersonal Closeness",
        "publication": "Personality and Social Psychology Bulletin",
        "principle": "Wederzijdse open vragen en gedeelde emotie bouwen veel sneller nabijheid op dan feitelijke small talk.",
        "keywords": ("talk", "gesprek", "conversation", "closeness", "question", "boring", "fun", "open"),
    },
    {
        "id": "rogers-farson-1957",
        "theme": "gesprek",
        "authors": "Rogers & Farson",
        "year": 1957,
        "title": "Active Listening",
        "publication": "University of Chicago Industrial Relations Center",
        "principle": "Het gevoel achter iemands woorden benoemen zonder ongevraagd advies verlaagt weerstand en wekt direct vertrouwen.",
        "keywords": ("listen", "understood", "advice", "feeling", "echo", "begrepen", "luister", "advies"),
    },
    {
        "id": "goffman-1959",
        "theme": "grenzen",
        "authors": "Erving Goffman",
        "year": 1959,
        "title": "The Presentation of Self in Everyday Life",
        "publication": "Anchor Books",
        "principle": "Interacties volgen sociale grenzen; rustig zonder over-uitleg reageren behoudt waardigheid en rolhelderheid.",
        "keywords": ("boundary", "boundaries", "grens", "grenzen", "walk away", "say no", "dignity", "excuse"),
    },
    {
        "id": "tiedens-2001",
        "theme": "respect",
        "authors": "Larissa Z. Tiedens",
        "year": 2001,
        "title": "Anger and Advancement Versus Sadness and Subjugation",
        "publication": "Journal of Personality and Social Psychology",
        "principle": "Beheerste, duidelijke taal zonder verontschuldiging straalt meer ervaren competentie en status uit.",
        "keywords": ("respect", "status", "authority", "confident", "disrespect", "calm", "room"),
    },
    {
        "id": "cialdini-1984",
        "theme": "liefde",
        "authors": "Robert B. Cialdini",
        "year": 1984,
        "title": "Influence: Science and Practice",
        "publication": "HarperCollins",
        "principle": "Schaarste-perceptie verhoogt waargenomen waarde wanneer tijd en aandacht authentiek begrensd blijven.",
        "keywords": ("available", "scarcity", "value", "timing", "busy", "tempo", "chase", "miss"),
    },
    {
        "id": "wegner-1994",
        "theme": "rust",
        "authors": "Daniel M. Wegner",
        "year": 1994,
        "title": "Ironic Processes of Mental Control",
        "publication": "Psychological Review",
        "principle": "Actief vechten tegen opdringerige gedachten vergroot ze; één concrete kleine vervolgstap doorbreekt de lus.",
        "keywords": ("overthink", "pieker", "night", "thoughts", "sleep", "spiral", "calm", "rust"),
    },
    {
        "id": "lieberman-2007",
        "theme": "rust",
        "authors": "Lieberman et al.",
        "year": 2007,
        "title": "Putting Feelings Into Words: Affect Labeling Disrupts Amygdala Activity",
        "publication": "Psychological Science",
        "principle": "Een onrustige toestand rustig in eenvoudige woorden benoemen dempt de emotionele alarmreactie in de hersenen.",
        "keywords": ("emotion", "label", "calm", "nervous", "stress", "anxious", "notebook", "rust"),
    },
    {
        "id": "koudenburg-2011",
        "theme": "signalen",
        "authors": "Koudenburg, Postmes & Gordijn",
        "year": 2011,
        "title": "Disrupting the Flow: How Brief Silences in Conversation Affect Social Needs",
        "publication": "Journal of Experimental Social Psychology",
        "principle": "Korte stiltes van enkele seconden doorbreken de automatische beleefdheidspilot en maken echte spanning direct zichtbaar.",
        "keywords": ("silence", "stilte", "pause", "signal", "signalen", "read", "mask", "unspoken"),
    },
    {
        "id": "mehrabian-1971",
        "theme": "signalen",
        "authors": "Albert Mehrabian",
        "year": 1971,
        "title": "Silent Messages: Implicit Communication of Emotions and Attitudes",
        "publication": "Wadsworth",
        "principle": "Wanneer toon, houding en richting botsen met beleefde woorden, vertrouwen luisteraars vooral de lichaamstaal.",
        "keywords": ("body language", "lichaamstaal", "feet", "posture", "smile", "eye contact", "tone"),
    },
]


def find_verified_research_source(topic_or_script: str, theme: Optional[str] = None) -> Optional[Dict[str, Any]]:
    low = str(topic_or_script or "").lower()
    best: Optional[Dict[str, Any]] = None
    best_score = 0
    for src in PSYCHOLOGY_RESEARCH_BANK:
        sc = 0
        for kw in src["keywords"]:
            if kw in low:
                sc += 3 if " " in kw else 2
        if theme and src["theme"] == theme and sc > 0:
            sc += 2
        if sc > best_score:
            best_score = sc
            best = src
    if best and best_score >= 2:
        return best
    if theme:
        for src in PSYCHOLOGY_RESEARCH_BANK:
            if src["theme"] == theme and any(k in low for k in src["keywords"]):
                return src
    return None


def _clamp_hook_words(text: str, max_words: int = MAX_HOOK_WORDS) -> str:
    words = [w for w in str(text or "").strip().split() if w]
    if len(words) <= max_words:
        return " ".join(words)
    trimmed = " ".join(words[:max_words]).rstrip(",;:")
    return trimmed if trimmed.endswith((".", "?", "!")) else f"{trimmed}."


def _score_hook(hook_text: str, hook_type: str) -> int:
    words = [w for w in hook_text.split() if w]
    wc = len(words)
    score = 62
    if 4 <= wc <= MAX_HOOK_WORDS:
        score += 18
    elif wc <= MAX_HOOK_WORDS:
        score += 10
    else:
        score -= 22
    if _HOOK_TRIGGER_RE.search(hook_text):
        score += 10
    if any(ch in hook_text for ch in ("?", "!", "—")):
        score += 5
    if hook_type == "claim_contrast":
        score += 4
    elif hook_type == "question_curiosity":
        score += 3
    if _FILLER_OPENERS_RE.search(hook_text):
        score -= 25
    return max(0, min(100, score))


def generate_five_hooks(topic: str, theme: str, language: str, bp: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    core = re.sub(r"\s*\(without.*$", "", re.sub(r"^how\s+to\s+", "", str(topic or "").strip(), flags=re.I), flags=re.I).strip()
    core_short = " ".join(core.split()[:5]).lower() or ("keep calm control" if language == "en" else "dit gesprek")

    if language == "en":
        raw = [
            ("claim_contrast", f"Stop forcing connection when trying to {core_short}."),
            ("question_curiosity", f"Why do people pull back right when you {core_short}?"),
            ("story_situation", f"Watch their face shift in three seconds right here."),
            ("claim_contrast", f"This tiny habit quietly ruins your {theme} results."),
            ("question_curiosity", f"Wait—why does one pause beat ten explanations?"),
        ]
    else:
        raw = [
            ("claim_contrast", (bp.get("title") if bp else None) or f"Stop deze fout direct bij {core_short}."),
            ("question_curiosity", (bp.get("question_nl") if bp else None) or f"Waarom draait reactie direct om bij {core_short}?"),
            ("story_situation", f"Let op wat in twee tellen omslaat aan tafel."),
            ("claim_contrast", f"Deze kleine fout kost je nu onbewust {theme}."),
            ("question_curiosity", "Wacht—waarom werkt één rustige zin beter dan uitleggen?"),
        ]

    hooks: List[Dict[str, Any]] = []
    seen = set()
    for htype, htext in raw:
        clamped = _clamp_hook_words(htext, MAX_HOOK_WORDS)
        if clamped.lower() in seen:
            continue
        seen.add(clamped.lower())
        wc = len(clamped.split())
        hooks.append({
            "text": clamped,
            "hook_type": htype,
            "words": wc,
            "score": _score_hook(clamped, htype),
            "chosen": False,
        })
    hooks.sort(key=lambda h: h["score"], reverse=True)
    if hooks:
        hooks[0]["chosen"] = True
    return hooks[:5]


def _split_sentences_outside_quotes(text: str) -> List[str]:
    """Splits strikt op zinseinden (. ! ? buiten quotes) — nooit midden in een zin of citaat."""
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip()
    if not cleaned:
        return []
    out: List[str] = []
    quote_char: Optional[str] = None
    cur: List[str] = []
    n = len(cleaned)
    for i, ch in enumerate(cleaned):
        prev_ch = cleaned[i - 1] if i > 0 else ""
        next_ch = cleaned[i + 1] if i + 1 < n else ""
        is_dbl = ch in ('"', "“", "”")
        is_sgl = ch in ("'", "‘", "’")
        is_sgl_open = (
            is_sgl
            and quote_char is None
            and (i == 0 or prev_ch in " \t:,—-([")
            and bool(re.match(r"[A-Za-zÀ-ÿ0-9]", next_ch))
        )
        is_sgl_close = (
            is_sgl
            and quote_char == "single"
            and not bool(re.match(r"[A-Za-zÀ-ÿ]", next_ch))
        )
        if is_dbl and quote_char != "single":
            was_dbl = quote_char == "double"
            quote_char = None if was_dbl else "double"
            cur.append(ch)
            if was_dbl and prev_ch in ".!?" and next_ch.isspace():
                if not re.match(r"^[a-zà-ÿ]", cleaned[i + 1:].lstrip()):
                    seg = "".join(cur).strip()
                    if seg:
                        out.append(seg)
                    cur = []
            continue
        if is_sgl_open:
            quote_char = "single"
            cur.append(ch)
            continue
        if is_sgl_close:
            quote_char = None
            cur.append(ch)
            if prev_ch in ".!?" and next_ch.isspace():
                if not re.match(r"^[a-zà-ÿ]", cleaned[i + 1:].lstrip()):
                    seg = "".join(cur).strip()
                    if seg:
                        out.append(seg)
                    cur = []
            continue
        cur.append(ch)
        if quote_char is None and ch in ".!?" and next_ch.isspace():
            # Splits niet midden in een weglatingsteken ("...")
            if ch == "." and (prev_ch == "." or next_ch == "."):
                continue
            seg = "".join(cur).strip()
            if seg:
                out.append(seg)
            cur = []
    tail = "".join(cur).strip()
    if tail:
        out.append(tail)
    return out


def build_seamless_loop_bridge(first_sentence: str, lang: str) -> str:
    clean_first = re.sub(r'^["“”\'‘’]+', "", str(first_sentence or "")).strip().lower()
    first_word = re.sub(r"[^a-zà-ÿ'-]", "", (clean_first.split() or [""])[0])
    if lang == "nl":
        if first_word == "waarom":
            return "En dat is precies de reden"
        if first_word == "wat":
            return "En nu zie je meteen"
        if first_word == "hoe":
            return "En precies daarom snap je"
        if first_word == "stop":
            return "En precies daarom zeg ik"
        if first_word in ("nooit", "altijd"):
            return "En precies daarom geldt"
        if first_word in ("wanneer", "als", "zodra"):
            return "En alles verandert meteen"
        if first_word in ("de", "mensen"):
            return "En precies daarom begrijp je"
        return "En dat is de reden voor"
    if first_word == "why":
        return "And that is the exact reason"
    if first_word == "what":
        return "And now you finally know"
    if first_word == "how":
        return "And that is simply"
    if first_word in ("stop", "never", "don't", "dont"):
        return "And that is why you should"
    if first_word in ("when", "if"):
        return "And everything shifts the moment"
    if first_word in ("most", "people"):
        return "Which explains the exact reason"
    return "And it all starts when"


_INLINE_DBL_QUOTE_RE = re.compile(r'["“]([^"“”]{2,})["”]')


def _split_quotes_into_beats(sentence: str) -> List[str]:
    """Maakt van elk citaat een eigen losse beat (buiten dialoog-prefixes en losse enkele aanhalingstekens)."""
    raw = re.sub(r"\s+", " ", str(sentence or "")).strip()
    if not raw:
        return []
    if worker._DIALOGUE_PREFIX_RE.match(raw) or worker._FULL_QUOTE_RE.match(raw):
        return [raw]

    parts: List[str] = []
    cursor = raw
    for _ in range(6):
        if not cursor:
            break
        m_attr = worker._INLINE_ATTR_QUOTE_RE.search(cursor)
        m_dbl = _INLINE_DBL_QUOTE_RE.search(cursor)
        chosen: Optional[str] = None
        if m_attr and m_dbl:
            chosen = "attr" if m_attr.start() <= m_dbl.start() else "dbl"
        elif m_attr:
            chosen = "attr"
        elif m_dbl:
            chosen = "dbl"
        else:
            parts.append(cursor.strip())
            break

        if chosen == "attr" and m_attr is not None:
            attr_end = m_attr.start() + len(m_attr.group(1))
            rel_open = re.search(r"[\"“”'‘’]", cursor[attr_end : m_attr.end()])
            quote_char_idx = attr_end + (rel_open.start() if rel_open else 0)
            lead_in = cursor[:quote_char_idx].strip()
            inner_raw = (m_attr.group(2) or m_attr.group(3) or "").strip()
            after = cursor[m_attr.end() :]
            if after and after[0] in "\"“”'‘’":
                after = after[1:]
            m_punct = re.match(r"^\s*([.!?]+)(?=\s|$)", after)
            if m_punct:
                if not re.search(r"[.!?]$", inner_raw):
                    inner_raw += m_punct.group(1)
                after = after[m_punct.end() :]
            after = re.sub(r"^\s*[,;—-]\s*", "", after).strip()
            if lead_in:
                parts.append(lead_in)
            if inner_raw:
                parts.append(f'"{inner_raw}"')
            cursor = after
        elif m_dbl is not None:
            lead_in = cursor[: m_dbl.start()].strip()
            inner_raw = m_dbl.group(1).strip()
            after = cursor[m_dbl.end() :]
            m_punct = re.match(r"^\s*([.!?]+)(?=\s|$)", after)
            if m_punct:
                if not re.search(r"[.!?]$", inner_raw):
                    inner_raw += m_punct.group(1)
                after = after[m_punct.end() :]
            after = re.sub(r"^\s*[,;—-]\s*", "", after).strip()
            if lead_in:
                parts.append(lead_in)
            if inner_raw:
                parts.append(f'"{inner_raw}"')
            cursor = after

    return [p for p in parts if p.strip()]


def _split_comma_clauses_outside_quotes(text: str) -> List[str]:
    """Splits niet-citaat tekst ook na een komma (buiten aanhalingstekens en getallen)."""
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip()
    if not cleaned:
        return []
    if worker._FULL_QUOTE_RE.match(cleaned):
        return [cleaned]
    out: List[str] = []
    quote_char: Optional[str] = None
    cur: List[str] = []
    n = len(cleaned)
    for i, ch in enumerate(cleaned):
        prev_ch = cleaned[i - 1] if i > 0 else ""
        next_ch = cleaned[i + 1] if i + 1 < n else ""
        is_dbl = ch in ('"', "“", "”")
        is_sgl = ch in ("'", "‘", "’")
        is_sgl_open = (
            is_sgl
            and quote_char is None
            and (i == 0 or prev_ch in " \t:,—-([")
            and bool(re.match(r"[A-Za-zÀ-ÿ0-9]", next_ch))
        )
        is_sgl_close = (
            is_sgl
            and quote_char == "single"
            and not bool(re.match(r"[A-Za-zÀ-ÿ]", next_ch))
        )
        if is_dbl and quote_char != "single":
            quote_char = None if quote_char == "double" else "double"
            cur.append(ch)
            continue
        if is_sgl_open:
            quote_char = "single"
            cur.append(ch)
            continue
        if is_sgl_close:
            quote_char = None
            cur.append(ch)
            continue
        cur.append(ch)
        if quote_char is None and ch == "," and next_ch.isspace() and not (prev_ch.isdigit() and next_ch.isdigit()):
            seg = "".join(cur).strip()
            if seg:
                out.append(seg)
            cur = []
    tail = "".join(cur).strip()
    if tail:
        out.append(tail)
    return out


def _split_for_short_shots(text: str, tempo: str, max_words: int = 12) -> List[str]:
    """Splits op zinseinden (. ! ?), na komma's (buiten citaten), en zet elk citaat op een losse beat."""
    _ = (tempo, max_words)
    out: List[str] = []
    for sent in _split_sentences_outside_quotes(text):
        for part in _split_quotes_into_beats(sent):
            out.extend(_split_comma_clauses_outside_quotes(part))
    return out


def run_quality_check(
    title: str,
    beats: List[Dict[str, Any]],
    tempo: str = "snel",
    research_citation: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    safe_beats = [b for b in (beats or []) if str(b.get("say", "")).strip()]
    script_text = " ".join(str(b["say"]).strip() for b in safe_beats)
    words = [w for w in script_text.split() if w]
    word_count = len(words)
    beat_secs = [estimate_beat_seconds(str(b["say"]), tempo) for b in safe_beats]
    est_sec = round(sum(beat_secs), 1)
    max_shot_sec = round(max(beat_secs) if beat_secs else 0.0, 1)
    hook_words = len(str(safe_beats[0]["say"]).split()) if safe_beats else 0
    has_filler_intro = bool(safe_beats and _FILLER_OPENERS_RE.search(str(safe_beats[0]["say"]).strip()))
    has_outro_fluff = bool(_OUTRO_SUBSCRIBE_RE.search(script_text))

    blockers: List[str] = []
    warnings: List[str] = []
    if est_sec > MAX_DURATION_SEC:
        blockers.append(f"Duur is {est_sec}s (max {int(MAX_DURATION_SEC)}s toegestaan).")
    elif est_sec < MIN_DURATION_SEC:
        warnings.append(f"Duur is {est_sec}s (streef naar {int(MIN_DURATION_SEC)}–{int(MAX_DURATION_SEC)}s).")
    if word_count > MAX_SPOKEN_WORDS:
        blockers.append(f"Script telt {word_count} woorden (max {MAX_SPOKEN_WORDS}).")
    elif word_count < MIN_SPOKEN_WORDS:
        warnings.append(f"Script telt {word_count} woorden (streef naar {MIN_SPOKEN_WORDS}–{MAX_SPOKEN_WORDS}).")
    if hook_words > MAX_HOOK_WORDS:
        blockers.append(f"Hook is {hook_words} woorden (max {MAX_HOOK_WORDS} woorden).")
    if max_shot_sec > MAX_SHOT_SEC:
        blockers.append(f"Langste shot is {max_shot_sec}s (max {MAX_SHOT_SEC}s tussen visuele wissels).")
    if has_filler_intro or has_outro_fluff:
        blockers.append("Bevat verboden intro, outro of 'subscribe'-tekst.")
    if not research_citation:
        warnings.append("Geen onderbouwde psychologie-bron gevonden; gemarkeerd voor controle.")

    checks = [
        {"id": "duration", "label": f"Lengte 20–26s ({est_sec}s)", "passed": est_sec <= MAX_DURATION_SEC and est_sec >= MIN_DURATION_SEC, "blocking": est_sec > MAX_DURATION_SEC},
        {"id": "words", "label": f"55–70 woorden ({word_count})", "passed": MIN_SPOKEN_WORDS <= word_count <= MAX_SPOKEN_WORDS, "blocking": word_count > MAX_SPOKEN_WORDS},
        {"id": "hook_words", "label": f"Hook <= {MAX_HOOK_WORDS} woorden ({hook_words})", "passed": 0 < hook_words <= MAX_HOOK_WORDS, "blocking": hook_words > MAX_HOOK_WORDS},
        {"id": "max_shot", "label": f"Elke shot <= {MAX_SHOT_SEC}s (max {max_shot_sec}s)", "passed": 0 < max_shot_sec <= MAX_SHOT_SEC, "blocking": max_shot_sec > MAX_SHOT_SEC},
        {"id": "no_fluff", "label": "Geen intro/outro/subscribe", "passed": not has_filler_intro and not has_outro_fluff, "blocking": has_filler_intro or has_outro_fluff},
        {"id": "research", "label": "Psychologie-bron geverifieerd", "passed": bool(research_citation), "blocking": False},
    ]

    return {
        "blocked": len(blockers) > 0,
        "blockers": blockers,
        "warnings": warnings,
        "flagged_no_research": not bool(research_citation),
        "estimated_seconds": est_sec,
        "word_count": word_count,
        "hook_words": hook_words,
        "max_shot_sec": max_shot_sec,
        "checks": checks,
    }


def build_viral_short_payload(
    topic: str,
    locked_voice: str = "en-GB-RyanNeural",
    language: str = "en",
    loop_endings: bool = True,
    music_mode: str = "auto:auto",
    insights: Optional[Dict[str, Any]] = None,
    hook_type: Optional[str] = None,
    written: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    pref_lang = "nl" if str(language or "").strip().lower().startswith("nl") else "en"
    raw_topic = (topic or "").strip()
    clean_topic = raw_topic or (
        "Waarom stilte mensen onzeker maakt" if pref_lang == "nl" else "Why silence makes people nervous"
    )
    resolved_lang = worker.detect_text_language(clean_topic, pref_lang)
    chosen_hook = hook_type if hook_type in HOOK_TYPES else HOOK_TYPES[0]
    bp = _find_blueprint_for_topic(clean_topic)
    theme = bp["theme"] if bp else classify_psychology_theme(clean_topic)
    variant_seed = sum(ord(c) for c in clean_topic) + HOOK_TYPES.index(chosen_hook)

    is_how_to = bool(re.match(r"^how\s+to\b", clean_topic, re.IGNORECASE))
    if is_how_to and len(clean_topic) <= 72:
        title = clean_topic
    else:
        title = lint_short_title(clean_topic[:42])["title"] or clean_topic[:42]

    core_en = re.sub(r"\s*\(without.*$", "", re.sub(r"^how\s+to\s+", "", clean_topic, flags=re.I), flags=re.I).strip().lower()
    if not core_en:
        core_en = "keep calm social control"

    hook_candidates = generate_five_hooks(clean_topic, theme, resolved_lang, bp=bp)
    # Zoek evt. beste hook die past bij gevraagde hook_type voor afwisselende A/B variatie
    matching_hooks = [h for h in hook_candidates if h["hook_type"] == chosen_hook]
    opener = (
        matching_hooks[0]["text"]
        if (hook_type in HOOK_TYPES and matching_hooks)
        else (hook_candidates[0]["text"] if hook_candidates else clean_topic)
    )

    if resolved_lang == "en":
        if chosen_hook == "question_curiosity":
            opener_title = "WHY IT HAPPENS"
        elif chosen_hook == "story_situation":
            opener_title = "WATCH THIS SHIFT"
        else:
            opener_title = "STOP THIS TRAP"

        # 5-delige Unspoken Standard opbouw:
        # 1) Hook (0-2s, <=9w) 2) Open vraag (2-6s) 3) Veelgemaakte fout (6-12s)
        # 4) Beter alternatief + EXACT te gebruiken zin (12-20s) 5) Payoff die terugloopt (20-26s)
        exact_sentence = (
            '"Let me sleep on this tonight."'
            if theme == "grenzen"
            else '"No rush, text me when free."'
            if theme == "liefde"
            else '"Tell me plainly what you mean."'
            if theme == "respect"
            else '"One calm step tomorrow is enough."'
            if theme == "rust"
            else '"That sounds heavy, tell me more."'
        )
        loop_bridge_en = build_seamless_loop_bridge(opener, "en") if loop_endings else "Calm always wins the room."
        theme_scripts_en = {
            "liefde": (
                "Why do people pull away when you try harder?",
                "Most reply instantly and drop every boundary right away.",
                f"Hold your pace and send calmly. {exact_sentence}",
                "Warmth returns once pressure vanishes.",
            ),
            "grenzen": (
                "Why do we say yes and resent it later?",
                "Fake excuses invite others to push past your line.",
                f"Skip excuses and say calmly. {exact_sentence}",
                "Good people respect calm boundaries fast.",
            ),
            "rust": (
                "Why does your brain replay mistakes at midnight?",
                "Fighting anxious thoughts feeds your inner alarm harder.",
                f"Park one step and tell yourself. {exact_sentence}",
                "Your mind settles once tomorrow is held.",
            ),
            "respect": (
                "Why do louder voices rarely own the room?",
                "Laughing off subtle jabs invites the next one fast.",
                f"Pause two seconds and ask plainly. {exact_sentence}",
                "Composure shifts the whole table toward you.",
            ),
            "signalen": (
                "Why do polite smiles hide what people mean?",
                "Watching only faces misses tense feet pointing away.",
                f"Wait three calm seconds and ask. {exact_sentence}",
                "True motives surface cleanly in silence.",
            ),
            "gesprek": (
                "Why do rapid questions turn talks stiff fast?",
                "Cold solutions leave the other person quietly unheard.",
                f"Share one warm line first. {exact_sentence}",
                "People open up deeper when heard first.",
            ),
        }
        open_q, mistake, better_alt, payoff = theme_scripts_en.get(theme, theme_scripts_en["gesprek"])
        description = f"{title}.\nPsychology research-backed Short.\n\n#shorts #psychology #{theme}"
        tags = ["shorts", "psychology", theme, "theunspokenstandard"]
        stage_specs = [
            (opener, opener_title),
            (open_q, "OPEN QUESTION"),
            (mistake, "COMMON MISTAKE"),
            (better_alt, "EXACT LINE"),
            (payoff, "THE PAYOFF"),
            (loop_bridge_en, "THE LOOP" if loop_endings else "KEY TAKEAWAY"),
        ]
    else:
        if chosen_hook == "question_curiosity":
            opener_title = "WAAROM DIT WERKT"
        elif chosen_hook == "story_situation":
            opener_title = "LET OP DIT MOMENT"
        else:
            opener_title = "STOP DEZE FOUT"

        exact_sentence = (
            '"Ik kom hier morgen rustig op terug."'
            if theme == "grenzen"
            else '"Geen haast, app me wanneer het lukt."'
            if theme == "liefde"
            else '"Wat bedoelde je daar precies mee?"'
            if theme == "respect"
            else '"Eén klein plan voor morgen is genoeg."'
            if theme == "rust"
            else '"Dat klinkt eerlijk gezegd best zwaar."'
        )
        loop_bridge_nl = build_seamless_loop_bridge(opener, "nl") if loop_endings else "Rust wint altijd het gesprek."
        theme_scripts_nl = {
            "liefde": (
                "Waarom trekt iemand weg als jij harder rent?",
                "Metéén alles aanpassen maakt warmte gehaast en gewoontjes.",
                f"Houd je ritme en stuur kalm. {exact_sentence}",
                "Nieuwsgierigheid keert meteen terug zonder duwen.",
            ),
            "grenzen": (
                "Waarom zeg je ja terwijl je nee voelt?",
                "Lange smoesjes maken jouw grens meteen onderhandelbaar.",
                f"Blijf vriendelijk en zeg rustig. {exact_sentence}",
                "Mensen voelen direct waar jouw lijn ligt.",
            ),
            "rust": (
                "Waarom speelt je brein laat fouten opnieuw af?",
                "Vechten tegen gedachten zet je stress-alarm harder aan.",
                f"Schrijf één taak op en zeg. {exact_sentence}",
                "Je hoofd komt meteen sneller tot rust.",
            ),
            "respect": (
                "Waarom wekt de rustigste spreker het meeste respect?",
                "Beleefd meelachen nodigt direct de volgende prik uit.",
                f"Wacht twee tellen en vraag kalm. {exact_sentence}",
                "De spanning valt meteen stil aan tafel.",
            ),
            "signalen": (
                "Waarom liegt een beleefde glimlach zo vaak?",
                "Alleen woorden horen mist wat het lichaam laat zien.",
                f"Houd drie tellen stilte en vraag. {exact_sentence}",
                "De echte reactie komt vanzelf boven.",
            ),
            "gesprek": (
                "Waarom klapt een gesprek dicht bij veel vragen?",
                "Metéén oplossingen geven laat het gevoel links liggen.",
                f"Reageer eerst warm met deze zin. {exact_sentence}",
                "Mensen openen zich zodra jij echt luistert.",
            ),
        }
        open_q, mistake, better_alt, payoff = theme_scripts_nl.get(theme, theme_scripts_nl["gesprek"])
        description = f"{title}.\nPsychologisch onderbouwde Short.\n\n#shorts #psychologie #{theme}"
        tags = ["shorts", "psychologie", theme, "theunspokenstandard"]
        stage_specs = [
            (opener, opener_title),
            (open_q, "OPEN VRAAG"),
            (mistake, "DE VALKUIL"),
            (better_alt, "EXACTE ZIN"),
            (payoff, "HET RESULTAAT"),
            (loop_bridge_nl, "NAADLOZE LOOP" if loop_endings else "ONTHOUD DIT"),
        ]

    # Nieuw geschreven script (script_writer) vervangt de vaste sjabloonteksten
    if written:
        title = str(written["title"]).strip()
        stage_specs = [
            (str(x["say"]).strip(), str(x.get("headline") or "").strip().upper() or "WATCH")
            for x in written["lines"]
        ]
        opener = stage_specs[0][0]
        exact_sentence = str(written["exact_sentence"]).strip().strip('"')
        description = f"{title}.\n\n#shorts #psychology"
        hook_candidates = [{"text": opener, "hook_type": chosen_hook, "words": len(opener.split()),
                            "score": _score_hook(opener, chosen_hook), "chosen": True}]

    # 1 volledige zin = 1 beat, en een citaat krijgt altijd een eigen losse beat
    choreo = _THEME_CHOREOGRAPHY.get(theme, _THEME_CHOREOGRAPHY["gesprek"])
    shot_pairs: List[Tuple[str, str]] = []
    for st_idx, (seg_text, seg_title) in enumerate(stage_specs):
        src_seg = _clamp_hook_words(seg_text, MAX_HOOK_WORDS) if st_idx == 0 else seg_text
        sub = _split_for_short_shots(src_seg, "snel")
        for p in sub:
            shot_pairs.append((p, seg_title))

    # Voeg complete korte zinnen toe (nooit halve zinnen!) tot minimaal 55 woorden
    pad_count = 0
    pad_phrases = (
        (
            "That single shift lowers quiet resistance immediately.",
            "Your tone stays steady without extra words.",
            "Nobody feels pushed into defending themselves.",
        )
        if resolved_lang == "en"
        else (
            "Dat kleine verschil haalt direct spanning weg.",
            "Je toon blijft rustig zonder extra uitleg.",
            "Niemand voelt zich zo onder druk gezet.",
        )
    )
    while not written and (
        (
            sum(len(p[0].split()) for p in shot_pairs) < max(MIN_SPOKEN_WORDS, 59)
            or sum(estimate_beat_seconds(p[0], "snel") for p in shot_pairs) < 20.5
        )
        and pad_count < len(pad_phrases)
    ):
        ins_pos = max(2, len(shot_pairs) - 2)
        pad_title = "QUIET CONTROL" if resolved_lang == "en" else "STILLE CONTROLE"
        shot_pairs.insert(ins_pos, (pad_phrases[pad_count], pad_title))
        pad_count += 1

    # Verwijder eventuele opvulzin als > 70 woorden — hak NOOIT midden in een zin!
    pad_set = set(pad_phrases)
    while sum(len(p[0].split()) for p in shot_pairs) > MAX_SPOKEN_WORDS:
        drop_idx = next((i for i in range(len(shot_pairs) - 1, -1, -1) if shot_pairs[i][0] in pad_set), None)
        if drop_idx is None:
            break
        shot_pairs.pop(drop_idx)

    def _assemble_beats(pairs: List[Tuple[str, str]]) -> List[Dict[str, Any]]:
        out_beats: List[Dict[str, Any]] = []
        total_b = len(pairs)
        is_romantic_pack = theme == "liefde" or bool(worker._ROMANTIC_GIRL_RE.search(f"{clean_topic} {title}"))
        for idx, (say_line, beat_title) in enumerate(pairs):
            is_first = idx == 0
            is_last = idx == total_b - 1
            is_warm_line = bool(worker._POSITIVE_WARMTH_RE.search(say_line)) and not bool(worker._EXPLICIT_RETREAT_RE.search(say_line))
            is_mistake_line = bool(re.search(r"\b(mistake|wrong|push|instant|drop|fake|argue|pull away|afstand|verkeerd|fout)\b", say_line, re.I)) and not is_warm_line
            if is_last:
                c_idx = len(choreo) - 1
            elif is_warm_line:
                warm_indices = [
                    ci for ci, cp in enumerate(choreo)
                    if cp.get("prop") not in ("broken_heart", "warning", "fist", "chain")
                    and not any(f.get("pose") in worker._CONTRADICTED_POSITIVE_POSES for f in cp.get("figures", []))
                ]
                c_idx = warm_indices[idx % len(warm_indices)] if warm_indices else (len(choreo) - 1)
            elif is_mistake_line:
                mistake_indices = [
                    ci for ci, cp in enumerate(choreo)
                    if cp.get("lighting") == "dramatic" or cp.get("prop") in ("broken_heart", "warning", "phone", "chain")
                ]
                c_idx = mistake_indices[idx % len(mistake_indices)] if mistake_indices else (idx % max(1, len(choreo) - 1))
            else:
                c_idx = idx % max(1, len(choreo) - 1)
            preset = choreo[c_idx]
            figs = [dict(f) for f in preset["figures"]]
            if worker._OTHER_PEOPLE_RE.search(say_line) and len(figs) < 2:
                figs[0]["at"] = "left"
                figs.append({"who": "b", "pose": "listen", "at": "right", "emotion": "curious"})
            if is_romantic_pack:
                for fobj in figs:
                    if not fobj.get("gender") or fobj.get("gender") == "neutral":
                        fobj["gender"] = "girl" if fobj.get("who") == "b" else "boy"
            beat_obj: Dict[str, Any] = {
                "say": say_line,
                "title": beat_title,
                "prop": preset["prop"],
                "lighting": "spotlight" if is_first else ("halo" if is_last else preset["lighting"]),
                "figures": figs,
            }
            if preset.get("scenicAction"):
                beat_obj["scenicAction"] = preset["scenicAction"]
            if is_last and loop_endings:
                beat_obj["loopEnding"] = True
            # Zet alleen de geciteerde woorden in het tekstwolkje (zonder aanloopzin!)
            dlg_info = worker.detect_dialogue_info(beat_obj)
            if dlg_info and dlg_info.get("text"):
                b_style = "thought" if dlg_info.get("kind") == "thought" else "normal"
                b_who = dlg_info["who"] if (dlg_info["who"] == "a" or len(figs) > 1) else "a"
                beat_obj["speechBubbles"] = [{
                    "who": b_who,
                    "text": str(dlg_info["text"])[:worker.MAX_SPEECH_BUBBLE_CHARS],
                    "style": b_style,
                }]
            out_beats.append(beat_obj)
        return worker.sanitize_beats(out_beats)

    clean_beats = _assemble_beats(shot_pairs)
    # Het keerpunt (de exacte zin) krijgt als enige een dramatisch accent
    for beat in clean_beats[1:-1]:
        if exact_sentence.strip('"') in beat.get("say", ""):
            beat["lighting"] = "dramatic"
    question = "Wat had jij gezegd?" if resolved_lang == "nl" else "What would you have said?"
    if written:
        question = str(written.get("question") or question).strip()
    description = f"{question}\n{description}"
    script_text = " ".join(b["say"] for b in clean_beats)
    research_citation = find_verified_research_source(f"{clean_topic} {script_text}", theme=theme)
    quality_check = run_quality_check(title, clean_beats, "snel", research_citation)

    min_s = int(MIN_DURATION_SEC)
    max_s = int(MAX_DURATION_SEC)
    audit = audit_short_retention(title, clean_beats, "snel", min_s, max_s)
    matched_voice, matched_lang, _ = worker.ensure_voice_matches_script_language(
        script_text,
        locked_voice,
        fallback_lang=resolved_lang,
    )
    word_count = len([w for w in script_text.split() if w])
    wps = round(word_count / audit["estimated_seconds"], 2) if audit["estimated_seconds"] > 0 else 0.0

    return {
        "title": title,
        "theme": theme,
        "script": script_text,
        "language": matched_lang,
        "description": description,
        "tags": tags,
        "format": "9:16",
        "tempo": "snel",
        "voice": matched_voice,
        "music_path": music_mode or "auto:auto",
        "target_seconds": max(int(MIN_DURATION_SEC), min(int(MAX_DURATION_SEC), round(audit["estimated_seconds"]))),
        "beats": clean_beats,
        "hook_type": chosen_hook,
        "hook_candidates": hook_candidates,
        "exact_sentence": exact_sentence.strip('"'),
        "research_citation": research_citation,
        "flagged_no_research": not bool(research_citation),
        "quality_check": quality_check,
        "template_version": TEMPLATE_VERSION,
        "words_per_second": wps,
        "audit": audit,
    }


def select_smart_topic_with_reason(
    topics: List[str],
    used_titles: List[str],
    insights: Optional[Dict[str, Any]] = None,
    yt_metrics: Optional[List[Dict[str, Any]]] = None,
    rng: Optional[random.Random] = None,
) -> Dict[str, Any]:
    """
    Kiest een nog niet behandelde, niet-gelijkende vraag/onderwerp met zachte krimp-sturing
    richting best presterende psychologie-thema's + bewuste ~25% exploratie van ongeteste thema's.
    """
    all_existing = [str(t).strip() for t in (used_titles or []) if str(t).strip()]
    for m in (yt_metrics or []):
        mt = str(m.get("title") or "").strip()
        if mt:
            all_existing.append(mt)

    user_topics = [t.strip() for t in (topics or []) if isinstance(t, str) and t.strip()]
    blueprint_titles = [bp["title"] for bp in SMART_TOPIC_BLUEPRINTS]
    combined: List[str] = []
    for cand in [*user_topics, *blueprint_titles]:
        if cand not in combined:
            combined.append(cand)

    fresh = [c for c in combined if not is_too_similar_to_any(c, all_existing, threshold=0.46)]
    pool = fresh if fresh else combined

    theme_summary = (insights or {}).get("theme_summary") or analyze_theme_performance(yt_metrics or [])
    themes_map = theme_summary.get("themes") or {}
    generator = rng or random

    # Bepaal of we vandaag bewust een onderbelicht/ongetest thema testen (~25% kans)
    under_tested = [
        t for t, stat in themes_map.items()
        if int(stat.get("count") or 0) <= 1 and any(classify_psychology_theme(c) == t for c in pool)
    ]
    if under_tested and generator.random() < 0.25:
        chosen_theme = under_tested[0]
        exp_pool = [c for c in pool if classify_psychology_theme(c) == chosen_theme]
        if exp_pool:
            picked = exp_pool[0]
            return {
                "topic": picked,
                "theme": chosen_theme,
                "strategy": "experiment",
                "reason": f"Nieuw psychologie-thema testen ({_THEME_LABELS_NL.get(chosen_theme, chosen_theme)}) zodat het kanaal blijft leren naast de koploper.",
            }

    keywords = [k.lower() for k in ((insights or {}).get("winning_hook_keywords") or [])]

    def _score_candidate(cand: str) -> Tuple[float, int, int]:
        th = classify_psychology_theme(cand)
        th_score = float((themes_map.get(th) or {}).get("smoothed_score") or 55.0)
        low = cand.lower()
        kw_hits = sum(1 for k in keywords if k in low)
        # Geef blueprints met concrete How To-structuur lichte voorsprong bij gelijkspel
        how_to_bonus = 1 if re.match(r"^how\s+to\b", low) else 0
        return (round(th_score, 2), kw_hits, how_to_bonus)

    picked = max(pool, key=_score_candidate)
    picked_theme = classify_psychology_theme(picked)
    lead = theme_summary.get("leading_theme")
    strategy = "winnend" if lead and picked_theme == lead else "gevarieerd"
    reason = (
        f"Leunt voorzichtig richting {_THEME_LABELS_NL.get(picked_theme, picked_theme)} op basis van kanaalprestaties."
        if strategy == "winnend"
        else f"Frisse onbeantwoorde psychologische vraag binnen {_THEME_LABELS_NL.get(picked_theme, picked_theme)}."
    )
    return {
        "topic": picked,
        "theme": picked_theme,
        "strategy": strategy,
        "reason": reason,
    }


def choose_next_topic(
    topics: List[str],
    used_titles: List[str],
    insights: Optional[Dict[str, Any]] = None,
    yt_metrics: Optional[List[Dict[str, Any]]] = None,
) -> str:
    return str(select_smart_topic_with_reason(topics, used_titles, insights, yt_metrics)["topic"])


_EMOTION_SYMBOL_ALLOWLIST: Dict[str, Tuple[str, ...]] = {
    "angry": ("flame", "warning", "exclamation", "fist", "lightning", "none", "speech"),
    "tense": ("warning", "flame", "shield", "clock", "hourglass", "broken_heart", "chain", "exclamation", "lock", "phone", "speech", "none"),
    "shocked": ("exclamation", "warning", "lightning", "question", "none", "speech"),
    "curious": ("question", "eye", "lightbulb", "brain", "mirror", "phone", "mask", "scale", "speech", "none", "clock", "like", "subscribe"),
    "confident": ("shield", "crown", "target", "key", "lightbulb", "speech", "check", "compass", "mic", "stairs", "steps", "trophy", "none", "magnet", "money", "clock", "hourglass", "like", "subscribe"),
    "happy": ("heart", "check", "star", "trophy", "magnet", "lightbulb", "speech", "none", "like", "subscribe"),
    "in_love": ("heart", "star", "magnet", "none", "eye", "speech"),
    "relaxed": ("check", "heart", "speech", "compass", "lightbulb", "shield", "crown", "none", "like", "subscribe"),
}


def validate_storyboard(
    beats: List[Dict[str, Any]],
    tempo: str = "snel",
    real_durations: Optional[List[float]] = None,
) -> Dict[str, Any]:
    """Validate 2-5 word grammatical headlines, emotion-symbol alignment, <=2.5s shots, 20-26s total, and zero outro CTA."""
    scenes: List[Dict[str, Any]] = []
    total_sec = 0.0
    max_shot = 0.0
    has_outro = False
    for i, b in enumerate(beats or []):
        issues: List[str] = []
        say = str(b.get("say") or "").strip()
        title = str(b.get("title") or "").strip()
        words = [w for w in title.split() if w]
        if len(words) < 2 or len(words) > 5:
            issues.append(f"Headline '{title}' should be 2-5 words (got {len(words)}).")
        if re.search(r"\b(DON'T NEED ARGUE|HERE'S TRICK STAY)\b", title, re.IGNORECASE):
            issues.append(f"Headline '{title}' looks word-stripped instead of grammatical.")
        dur = float(real_durations[i]) if (real_durations and i < len(real_durations) and real_durations[i] > 0) else estimate_beat_seconds(say, tempo)
        total_sec += dur
        max_shot = max(max_shot, dur)
        if dur > MAX_SHOT_SEC:
            issues.append(f"Shot duration {dur:.1f}s exceeds {MAX_SHOT_SEC}s limit.")
        if _OUTRO_SUBSCRIBE_RE.search(say):
            has_outro = True
            issues.append("Contains forbidden outro CTA.")
        figs = b.get("figures") or []
        if not figs:
            issues.append("Scene must specify at least one figure with pose and emotion.")
        else:
            emotion = str(figs[0].get("emotion") or "neutral")
            prop = str(b.get("prop") or "none")
            allow = _EMOTION_SYMBOL_ALLOWLIST.get(emotion)
            if allow and prop != "none" and prop not in allow:
                issues.append(f"Symbol '{prop}' clashes with emotion '{emotion}'.")
        scenes.append({"index": i, "headline": title, "duration_sec": round(dur, 2), "issues": issues, "ok": len(issues) == 0})
    total_sec = round(total_sec, 1)
    summary_issues: List[str] = []
    if total_sec < MIN_DURATION_SEC or total_sec > MAX_DURATION_SEC:
        summary_issues.append(f"Total duration {total_sec}s is outside {MIN_DURATION_SEC:.0f}-{MAX_DURATION_SEC:.0f}s target.")
    if max_shot > MAX_SHOT_SEC:
        summary_issues.append(f"Longest shot is {max_shot:.1f}s (> {MAX_SHOT_SEC}s limit).")
    if has_outro:
        summary_issues.append("Script contains forbidden outro CTA.")
    return {
        "ok": len(summary_issues) == 0 and all(s["ok"] for s in scenes),
        "total_duration_sec": total_sec,
        "max_shot_sec": round(max_shot, 2),
        "has_forbidden_outro": has_outro,
        "scenes": scenes,
        "summary_issues": summary_issues,
    }


_DECORATIVE_PROPS = {"heart", "broken_heart", "question", "exclamation", "star", "lightning"}
_REQUIRED_STORY_STAGES = ("problem", "reaction", "turning_point", "new_behaviour", "result")


def validate_silent_story(beats: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Verify silent-first visual storytelling rules without sound, captions, or headlines."""
    safe = list(beats or [])
    issues: List[str] = []

    has_two = len(safe) > 0 and all(
        any(f.get("who") == "a" and f.get("accessory") == "yellow_scarf" for f in (b.get("figures") or []))
        and any(f.get("who") == "b" and f.get("accessory") == "plain" for f in (b.get("figures") or []))
        for b in safe
    )
    if not has_two:
        issues.append("Every scene must show both Figure A (yellow scarf) and Figure B (plain).")

    has_pos = len(safe) > 0 and all(
        any(f.get("who") == "a" and f.get("at") == "left" for f in (b.get("figures") or []))
        and any(f.get("who") == "b" and f.get("at") == "right" for f in (b.get("figures") or []))
        for b in safe
    )
    if not has_pos:
        issues.append("Characters must keep consistent screen positions (A left, B right).")

    has_setting = len(safe) > 0 and all(b.get("roomSetting") == "conversation_room" for b in safe)
    if not has_setting:
        issues.append("All scenes must share the same roomSetting='conversation_room'.")

    has_contrast = any(b.get("contrastTone") == "wrong" for b in safe) and any(b.get("contrastTone") == "right" for b in safe)
    if not has_contrast:
        issues.append("Must contrast wrong and right ways in the same setting.")

    has_decorative = any((b.get("prop") or "none") in _DECORATIVE_PROPS for b in safe)
    if has_decorative:
        issues.append("Remove decorative props (heart, question, exclamation, star, lightning).")

    present_stages = {b.get("storyStage") for b in safe if b.get("storyStage")}
    has_stages = all(st in present_stages for st in _REQUIRED_STORY_STAGES)
    if not has_stages:
        issues.append("Story must include all 5 stages: problem, reaction, turning_point, new_behaviour, result.")

    has_barrier_arc = (
        any(b.get("barrier") in ("growing", "tall") for b in safe)
        and any(b.get("barrier") in ("cracking", "breaking", "gone") for b in safe)
    )
    if not has_barrier_arc:
        issues.append("Barrier must visibly build up and break down.")

    described = sum(1 for b in safe if str(b.get("silentVisual") or "").strip())
    if described < len(safe):
        issues.append("Every scene must include a silentVisual description.")

    return {
        "ok": len(issues) == 0,
        "issues": issues,
        "has_two_consistent_characters": has_two,
        "has_consistent_positions": has_pos,
        "has_consistent_setting": has_setting,
        "has_contrast_pair": has_contrast,
        "has_decorative_props": has_decorative,
        "has_all_five_stages": has_stages,
        "has_barrier_arc": has_barrier_arc,
        "scenes_with_descriptions": described,
        "total_scenes": len(safe),
    }



