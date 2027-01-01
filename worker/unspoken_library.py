"""Exact Python parity of src/scene/unspokenLibrary.ts for Colab illustrated rendering."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

UNSPOKEN_SCENE_IDS: Tuple[str, ...] = (
    "couch_happy",
    "couch_tense",
    "bed_phone",
    "bed_lying",
    "bed_comfort",
    "gate_welcome",
    "gate_leaving",
    "dining_ignored",
    "cafe_patio",
    "street_chasing",
    "alley_regret",
    "cafe_coffee",
    "cafe_calm",
    "window_reflect",
    "street_peace",
)

UNSPOKEN_SCENE_FILENAMES: Dict[str, str] = {sid: f"{sid}.jpg" for sid in UNSPOKEN_SCENE_IDS}

_DEFAULT_STORY_ARC_CYCLE: Tuple[str, ...] = (
    "couch_happy",
    "bed_phone",
    "bed_lying",
    "gate_welcome",
    "gate_leaving",
    "dining_ignored",
    "cafe_patio",
    "street_chasing",
    "bed_comfort",
    "alley_regret",
    "cafe_coffee",
    "cafe_calm",
    "window_reflect",
    "street_peace",
    "couch_tense",
)

_COUCH_HAPPY_RE = re.compile(r"\b(noticed|have you ever|scroll(?:ing)?|facebook|instagram|tiktok|whatsapp|happy|smiling|exciting|like(?:s|d)?\s+you|opgemerkt|heb je ooit|app-gesprek|leuk)\b", re.I)
_COUCH_TENSE_RE = re.compile(r"\b(anxious|anxiety|panic|double\s*text|left\s+on\s+read|no\s+reply|ignored|stress|worried|check(?:ing)?\s+your\s+phone|spam|angst|paniek|geen\s+reactie|op\s+gelezen|gespannen|bezorgd)\b", re.I)
_BED_PHONE_RE = re.compile(r"\b(follow(?:s|ed)?\s+you|notif(?:y|ies|ied|ication)|alert|ping|immediately|new\s+follower|melding|volgt|berichtje)\b", re.I)
_BED_LYING_RE = re.compile(r"\b(unfollow(?:s|ed)?|silent|silence|doesn.?t\s+say\s+a\s+single\s+word|ghost(?:ed|ing)?|nothing|quiet|blank|stilte|geen\s+woord|ontvolgt|leeg)\b", re.I)
_BED_COMFORT_RE = re.compile(r"\b(beside\s+us|beside\s+you|still\s+standing|barely\s+notic|comfort|mother|mom|family\s+who|stay\s+close|choose\s+to\s+stay|troost|moeder|naast\s+je|dichtbij|blijven\s+staan)\b", re.I)
_GATE_WELCOME_RE = re.compile(r"\b(coming\s+into|walk(?:s|ing)?\s+in|enter(?:s|ing)?|arriv(?:e|es|ing)|welcome|open\s+the\s+door|new\s+people|binnenkom|welkom|nieuwe\s+mensen|openen)\b", re.I)
_GATE_LEAVING_RE = re.compile(r"\b(ones?\s+leaving|people\s+leaving|walk(?:s|ed|ing)?\s+out|left\s+your\s+life|goodbye|exit|depart|weggaan|vertrek|afscheid|die\s+gaan)\b", re.I)
_DINING_RE = re.compile(r"\b(take\s+(?:the\s+)?people|for\s+granted|dinner|dining|eat|plate|food|meal|table|mother|parents?|partner\s+at\s+home|disrespect|ignore\s+the|eettafel|eten|bord|familie|vanzelfsprekend|negeer)\b", re.I)
_CAFE_PATIO_RE = re.compile(r"\b(friends?|group|party|crowd|laugh(?:s|ing)?|popular|table\s+of|social|surface|fake\s+friends?|vrienden|groep|lachen|feest|gezellig)\b", re.I)
_STREET_CHASING_RE = re.compile(r"\b(chase|chasing|run(?:s|ning)?\s+after|beg|begging|pursue|desperate|win\s+(?:her|him|them)\s+back|achternajagen|rennen|smeken|achter\s+aan)\b", re.I)
_ALLEY_RE = re.compile(r"\b(keep(?:ing)?\s+track|count(?:ing)?\s+(?:the\s+)?ones|everyone\s+who.?s\s+leaving|exhausted|regret|tired|alone\s+at\s+night|lose\s+everyone|alleen|spijt|uitgeput|kwijtraken|steeg|tel(?:len)?)\b", re.I)
_CAFE_COFFEE_RE = re.compile(r"\b(losing\s+the\s+people|lose\s+the\s+people|might\s+end\s+up\s+losing|coffee|cup|still\s+there|real\s+friend|show(?:s|ed)?\s+up|koffie|kopje|echte\s+vriend|die\s+blijft)\b", re.I)
_CAFE_CALM_RE = re.compile(r"\b(grateful|appreciate|value|true\s+friend|support|listen(?:s|ing)?|talk\s+calmly|dankbaar|waardeer|luisteren|steun|echte\s+connectie)\b", re.I)
_WINDOW_REFLECT_RE = re.compile(r"\b(midnight|all\s+night|remember|think(?:s|ing)?|overthink|reflect|wonder|why\??|realize|put\s+the\s+phone\s+down|nacht|raam|maan|pieker|beseffen|nadenken)\b", re.I)
_STREET_PEACE_RE = re.compile(r"\b(calm|peace|self-?respect|boundary|boundaries|upper\s+hand|confidence|confident|walk\s+away\s+calm|let\s+them\s+go|move\s+on|rust|kalm|zelfrespect|grens|loslaten|vrede|sterk)\b", re.I)


def find_unspoken_asset_dir() -> Optional[Path]:
    """Locate public/assets/unspoken or src/assets/images relative to worker/ or cwd."""
    here = Path(__file__).resolve().parent
    candidates = [
        here.parent / "public" / "assets" / "unspoken",
        here / "assets" / "unspoken",
        Path.cwd() / "public" / "assets" / "unspoken",
        here.parent / "src" / "assets" / "images",
        Path.cwd() / "src" / "assets" / "images",
    ]
    for c in candidates:
        if c.is_dir():
            return c
    return None


def pick_unspoken_scene_for_beat(
    *,
    scene_image_id: Optional[str] = None,
    scene_image_url: Optional[str] = None,
    say: str = "",
    poses: Optional[List[str]] = None,
    emotions: Optional[List[str]] = None,
    scenic_action: str = "none",
    room_setting: str = "none",
    contrast_tone: str = "none",
    beat_index: int = 0,
    total_beats: int = 1,
    prev_scene_id: Optional[str] = None,
) -> Dict[str, str]:
    if isinstance(scene_image_url, str) and scene_image_url.strip():
        clean_url = scene_image_url.strip()
        for sid, fname in UNSPOKEN_SCENE_FILENAMES.items():
            if clean_url.endswith(f"/assets/unspoken/{fname}"):
                return {"scene_id": sid, "url": clean_url, "filename": fname}
        return {"scene_id": "custom", "url": clean_url, "filename": ""}

    if isinstance(scene_image_id, str) and scene_image_id in UNSPOKEN_SCENE_FILENAMES:
        fname = UNSPOKEN_SCENE_FILENAMES[scene_image_id]
        return {"scene_id": scene_image_id, "url": f"/assets/unspoken/{fname}", "filename": fname}

    poses_l = poses or []
    emotions_l = emotions or []
    total = max(1, total_beats)
    idx = max(0, beat_index)

    def choose(candidates: List[str]) -> Dict[str, str]:
        picked = next((cid for cid in candidates if cid != prev_scene_id), candidates[0])
        fname = UNSPOKEN_SCENE_FILENAMES[picked]
        return {"scene_id": picked, "url": f"/assets/unspoken/{fname}", "filename": fname}

    if _BED_COMFORT_RE.search(say) and idx >= int(total * 0.55):
        return choose(["bed_comfort", "cafe_calm", "window_reflect"] if idx >= total - 2 else ["bed_comfort", "cafe_coffee"])
    if _CAFE_COFFEE_RE.search(say):
        return choose(["cafe_calm", "cafe_coffee"] if ("happy" in emotions_l or contrast_tone == "right") else ["cafe_coffee", "cafe_calm"])
    if _STREET_CHASING_RE.search(say):
        return choose(["street_chasing", "alley_regret"])
    if _ALLEY_RE.search(say):
        return choose(["alley_regret", "street_chasing", "window_reflect"])
    if _GATE_LEAVING_RE.search(say):
        return choose(["gate_leaving", "alley_regret"])
    if _GATE_WELCOME_RE.search(say):
        return choose(["gate_welcome", "cafe_patio"])
    if _CAFE_PATIO_RE.search(say) or scenic_action == "table_group":
        return choose(["cafe_patio", "gate_welcome"])
    if _DINING_RE.search(say):
        return choose(["dining_ignored", "couch_tense"])
    if _BED_LYING_RE.search(say):
        return choose(["bed_lying", "window_reflect", "couch_tense"])
    if _BED_PHONE_RE.search(say):
        return choose(["bed_phone", "couch_happy"])
    if _COUCH_TENSE_RE.search(say):
        return choose(["couch_tense", "bed_lying", "dining_ignored"])
    if _CAFE_CALM_RE.search(say):
        return choose(["cafe_calm", "street_peace", "bed_comfort"])
    if _WINDOW_REFLECT_RE.search(say) or scenic_action == "clock_giant":
        return choose(["window_reflect", "bed_lying", "couch_tense"])
    if _STREET_PEACE_RE.search(say):
        return choose(["street_peace", "window_reflect", "cafe_calm"])
    if _COUCH_HAPPY_RE.search(say) or scenic_action == "phone_glow" or "scroll_phone" in poses_l:
        if contrast_tone == "wrong" or "anxious" in emotions_l or "angry" in emotions_l:
            return choose(["couch_tense", "dining_ignored", "bed_lying"])
        return choose(["couch_happy", "bed_phone"] if idx == 0 else ["bed_phone", "couch_happy"])

    if room_setting == "dining_room":
        return choose(["dining_ignored", "couch_tense"])
    if room_setting == "courtyard_gate" or "door_slam" in poses_l:
        return choose(["gate_leaving", "gate_welcome"])
    if room_setting == "cafe_patio":
        return choose(["cafe_patio", "cafe_calm"])
    if room_setting == "street_cafe":
        return choose(["cafe_coffee", "cafe_calm"])
    if room_setting == "night_alley":
        return choose(["alley_regret", "street_chasing"])
    if room_setting == "bedroom_night" or "sit_think" in poses_l:
        return choose(["window_reflect", "bed_lying", "bed_comfort"])
    if room_setting == "living_room_couch":
        return choose(["couch_happy", "couch_tense"])

    if "walk_away" in poses_l or "turn_away" in poses_l:
        return choose(["gate_leaving", "street_chasing", "alley_regret"])
    if "hug" in poses_l or "kiss" in poses_l:
        return choose(["bed_comfort", "cafe_calm"])
    if "argue" in poses_l or "shout" in poses_l:
        return choose(["dining_ignored", "street_chasing"])
    if "slump_sad" in poses_l or "sad" in emotions_l:
        return choose(["bed_comfort", "cafe_coffee", "bed_lying"])
    if "happy" in emotions_l or contrast_tone == "right":
        return choose(["street_peace", "cafe_calm", "cafe_patio"])
    if contrast_tone == "wrong" or "angry" in emotions_l or "anxious" in emotions_l:
        return choose(["couch_tense", "dining_ignored", "street_chasing"])

    if idx == 0:
        return {"scene_id": "couch_happy", "url": "/assets/unspoken/couch_happy.jpg", "filename": "couch_happy.jpg"}
    if idx == total - 1 and total >= 3:
        return choose(["bed_comfort", "street_peace", "window_reflect"])

    cycle_id = _DEFAULT_STORY_ARC_CYCLE[idx % len(_DEFAULT_STORY_ARC_CYCLE)]
    if cycle_id == prev_scene_id:
        cycle_id = _DEFAULT_STORY_ARC_CYCLE[(idx + 1) % len(_DEFAULT_STORY_ARC_CYCLE)]
    fname = UNSPOKEN_SCENE_FILENAMES[cycle_id]
    return {"scene_id": cycle_id, "url": f"/assets/unspoken/{fname}", "filename": fname}
