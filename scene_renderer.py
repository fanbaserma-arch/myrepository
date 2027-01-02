"""
Exacte Python-port van StageScene voor razendsnelle CPU-rendering zonder browser:
  - 22 poses (incl. interacties: walk_toward, talk, listen, argue, punch, hug, kiss)
  - 6 gezichtsuitdrukkingen (+ gesloten ogen bij knuffel/kus/facepalm)
  - 21 minimalistische gele iconen (+ 'none')
  - Slide-in, spiegeling naar gesprekspartner, vloergloed, korrel, vignet, pijlen en gele titels
  - Supersampled (2x) anti-aliased figuren en iconen met zachte witte gloed
  - Geoptimaliseerde NumPy-compositing naar FFmpeg rawvideo (rgb24)
"""

from __future__ import annotations

import math
import re
import subprocess
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from noir_backgrounds import (
    AMBER_GOLD_RGB,
    NOIR_ROOM_IDS,
    draw_noir_accessory_motion_onto,
    draw_noir_foreground_atmosphere_onto,
    pick_dark_story_accessories,
    pick_noir_room_for_beat,
    render_noir_room_pil,
    should_desaturate_beat,
)
from cinematic_fx import (
    compute_ken_burns_transform,
    evaluate_cinematic_fx,
    plan_beat_cinematic_fx,
)
from unspoken_library import (
    find_unspoken_asset_dir,
    pick_unspoken_scene_for_beat,
)
from hyper_motion import render_motion_card_pil

FPS = 30
SLIDE_IN_FRAMES = 12
ACCENT_RGB = (244, 227, 74)       # #F4E34A
DEVIL_PURPLE_RGB = (168, 85, 247) # #A855F7
ACCENT_GLOW_LOW = (244, 227, 74)  # #F4E34A (strict 3-color palette)
BG_RGB = (4, 4, 6)                 # #040406 pitch-black editorial canvas

LEGACY_ANIMATED_ROOMS = {
    "office_desk",
    "kitchen",
    "grand_doorway",
    "throne_room",
    "street_road",
    "car_interior",
}

ALLOWED_POSES = (
    "idle",
    "explain",
    "think",
    "arms_crossed",
    "point",
    "step_back",
    "lean_in",
    "walk_away",
    "walk_toward",
    "smile",
    "scared",
    "hands_up",
    "talk",
    "listen",
    "wave",
    "shrug",
    "facepalm",
    "celebrate",
    "shield_pose",
    "argue",
    "punch",
    "hug",
    "kiss",
    "walk_and_punch",
    "door_slam",
    "open_door",
    "climb_stairs",
    "sit_think",
    "whisper",
    "clap",
    "salute",
    "check_watch",
    "fall_shock",
    "turn_away",
    "stop_hand",
    "shout",
    "uncross",
    "litter_trash",
    "scroll_phone",
    "cower_small",
    "pull_strings",
    "wear_mask",
    "slump_sad",
    "brag_tall",
    "gossip_whisper",
    "devil_scare",
    "devil_taunt",
    "devil_threat",
    "beg",
)

ALLOWED_EMOTIONS = (
    "neutral",
    "confident",
    "curious",
    "tense",
    "shocked",
    "happy",
    "angry",
    "in_love",
    "relaxed",
    "sad",
    "ashamed",
    "anxious",
    "arrogant",
    "disgusted",
    "overwhelmed",
    "pleading",
)

ALLOWED_CAMERAS = (
    "normal",
    "overhead",
    "close_up_eyes",
    "wide",
    "low_angle",
)

ALLOWED_FIGURE_FX = (
    "none",
    "angry_steam",
    "dragon_shout",
    "love_hearts",
    "shock_burst",
    "blush",
    "sweat_drops",
    "overthink_spiral",
    "gloom_lines",
    "sound_waves",
    "sparkles",
)

ALLOWED_SCENIC_ACTIONS = (
    "none",
    "table_group",
    "trash_bin",
    "phone_glow",
    "puppet_strings",
    "pedestal",
    "gossip_arcs",
    "clock_giant",
)

ALLOWED_PROPS = (
    "none",
    "lightbulb",
    "question",
    "exclamation",
    "heart",
    "eye",
    "clock",
    "speech",
    "shield",
    "steps",
    "broken_heart",
    "brain",
    "flame",
    "crown",
    "lightning",
    "lock",
    "target",
    "money",
    "warning",
    "star",
    "scale",
    "fist",
    "door",
    "stairs",
    "key",
    "magnet",
    "mask",
    "hourglass",
    "mirror",
    "compass",
    "mic",
    "trophy",
    "chain",
    "moon",
    "phone",
    "check",
    "like",
    "subscribe",
)

ALLOWED_LIGHTINGS = (
    "default",
    "spotlight",
    "dual_spot",
    "halo",
    "dramatic",
    "warm_glow",
    "horror",
)

GRAIN_DOTS = [
    ((i * 29 + 11) % 64, (i * 43 + 7) % 64, i % 2 == 0)
    for i in range(76)
]

NEUTRAL_LEFT_LEG = (-15.0, -114.0, -20.0, -11.0)
NEUTRAL_RIGHT_LEG = (15.0, -114.0, 20.0, -11.0)
NEUTRAL_LEFT_ARM = (-22.0, -196.0, -34.0, -152.0, -30.0, -108.0)
NEUTRAL_RIGHT_ARM = (22.0, -196.0, 34.0, -152.0, 30.0, -108.0)


import story_motion


def _clamp01(t: float) -> float:
    return 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)


def _ease_out_cubic(t: float) -> float:
    c = _clamp01(t)
    return 1.0 - (1.0 - c) ** 3


def _ease_out_quint(t: float) -> float:
    c = _clamp01(t)
    return 1.0 - (1.0 - c) ** 5


def _ease_in_out_cubic(t: float) -> float:
    c = _clamp01(t)
    return 4.0 * c * c * c if c < 0.5 else 1.0 - ((-2.0 * c + 2.0) ** 3) / 2.0


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _lerp_tuple(a: Tuple[float, ...], b: Tuple[float, ...], t: float) -> Tuple[float, ...]:
    return tuple(_lerp(x, y, t) for x, y in zip(a, b))


def sanitize_pose(pose: Any) -> str:
    if pose == "nod":
        return "listen"
    return pose if isinstance(pose, str) and pose in ALLOWED_POSES else "idle"


def sanitize_lighting(lighting: Any) -> str:
    return lighting if isinstance(lighting, str) and lighting in ALLOWED_LIGHTINGS else "default"


def sanitize_camera(camera: Any) -> str:
    return camera if isinstance(camera, str) and camera in ALLOWED_CAMERAS else "normal"


def sanitize_figure_fx(fx: Any) -> Optional[str]:
    if isinstance(fx, str) and fx in ALLOWED_FIGURE_FX and fx != "none":
        return fx
    return None


def sanitize_scenic_action(action: Any) -> str:
    return action if isinstance(action, str) and action in ALLOWED_SCENIC_ACTIONS else "none"


def default_emotion_for_pose(pose: str) -> str:
    if pose in ("argue", "shout"):
        return "angry"
    if pose in ("point", "explain", "talk", "shield_pose", "walk_toward", "salute", "climb_stairs", "stop_hand"):
        return "confident"
    if pose in ("think", "lean_in", "listen", "shrug", "sit_think", "whisper", "check_watch", "open_door", "gossip_whisper"):
        return "curious"
    if pose in ("step_back", "arms_crossed", "walk_away", "punch", "walk_and_punch", "door_slam", "facepalm", "turn_away"):
        return "tense"
    if pose in ("hands_up", "fall_shock"):
        return "shocked"
    if pose == "scared":
        return "anxious"
    if pose in ("smile", "wave", "celebrate", "hug", "kiss", "clap"):
        return "happy"
    if pose == "uncross":
        return "relaxed"
    if pose in ("litter_trash", "pull_strings", "brag_tall", "devil_taunt"):
        return "arrogant"
    if pose in ("devil_scare", "devil_threat"):
        return "angry"
    if pose == "cower_small":
        return "anxious"
    if pose == "wear_mask":
        return "ashamed"
    if pose == "slump_sad":
        return "sad"
    if pose == "beg":
        return "pleading"
    return "neutral"


def pose_should_mirror_on_right(pose: str) -> bool:
    return pose in (
        "point",
        "lean_in",
        "smile",
        "scared",
        "walk_away",
        "walk_toward",
        "talk",
        "listen",
        "wave",
        "shield_pose",
        "argue",
        "punch",
        "walk_and_punch",
        "hug",
        "kiss",
        "door_slam",
        "open_door",
        "whisper",
        "climb_stairs",
        "fall_shock",
        "turn_away",
        "stop_hand",
        "shout",
        "uncross",
        "litter_trash",
        "scroll_phone",
        "cower_small",
        "pull_strings",
        "wear_mask",
        "slump_sad",
        "brag_tall",
        "gossip_whisper",
        "devil_scare",
        "devil_taunt",
        "devil_threat",
        "beg",
    )


def sanitize_emotion(emotion: Any, pose: str = "idle") -> str:
    if isinstance(emotion, str) and emotion in ALLOWED_EMOTIONS:
        return emotion
    return default_emotion_for_pose(sanitize_pose(pose))


def sanitize_prop(prop: Any) -> str:
    return prop if isinstance(prop, str) and prop in ALLOWED_PROPS else "none"


_GIRL_CONTEXT_RE = re.compile(
    r"\b(meisje|meisjes|vrouw|vrouwen|dame|dames|vriendin|vriendinnen|girl|girls|woman|women|lady|ladies|girlfriend|girlfriends|she|her)\b",
    re.IGNORECASE,
)
_DATING_APPROACH_RE = re.compile(
    r"\b(approach\w*|aanspreken|afstappen|versieren|date|dating|crush|flirt\w*|verliefd\w*|in\s+love|liefde|love|liken|likes?\s+(?:you|her|him|someone|a\s+girl|me|each\s+other)|make\s+(?:her|someone|them|people)\s+like|get\s+someone\s+to\s+like|want\s+(?:her|someone)\s+to\s+like|if\s+(?:she|someone|they)\s+likes?|whether\s+(?:she|someone|they)\s+likes?|signs?\s+(?:she|someone)\s+likes?|leuk\s+vind\w*|vindt?\s+.*?\s*leuk|attract\w*|aantrekk\w*|romant\w*|relatie|relationship|win\s+her|get\s+the\s+girl|hartjes|knuffel\w*|omhelz\w*|hugs?|hugging|kiss\w*|kus\w*|zoen\w*)\b",
    re.IGNORECASE,
)
MAX_SPEECH_BUBBLE_CHARS = 40


def _strip_outer_quotes(raw: str) -> str:
    txt = str(raw or "").strip()
    if len(txt) >= 2:
        if txt[0] in ('"', "“", "”") and txt[-1] in ('"', "“", "”"):
            return txt[1:-1].strip()
        if txt[0] in ("'", "‘", "’") and txt[-1] in ("'", "‘", "’"):
            return txt[1:-1].strip()
    return re.sub(r'^["“”]+|["“”]+$', "", txt).strip()


_DIALOGUE_PREFIX_RE = re.compile(
    r"^\s*(you|ik|me|zelf|protagonist|hoofdpersoon|hij|zij|ze|man|vrouw|vriend|vriendin|ander|baas|they|them|boss|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab])|speaker\s*([ab])|her|him|someone|partner)\s*:\s*(.+)$",
    re.IGNORECASE,
)
_FULL_QUOTE_RE = re.compile(r'^\s*["“”]([^"“”]{2,})["“”]\s*[.!?]?\s*$')
_INLINE_ATTR_QUOTE_RE = re.compile(
    r"""\b(you\s+(?:[a-z]{2,18}\s+)?(?:say|ask|think|tell(?:\s+(?:them|him|her|yourself))?)|(?:their|her|his|someone'?s|the\s+other\s+person'?s|the\s+rival'?s|the\s+listener'?s|the\s+partner'?s|your)\s+brain\s+(?:asks?|answers?|thinks?|says?|replies?)|and\s+think|smile\s+and\s+say|(?:she|her\s+friend|the\s+girl|the\s+woman|girl|woman|they|someone|somebody|the\s+other\s+person|(?:your|the)\s+(?:partner|listener|rival))\s+(?:smiles?\s+and\s+|laughs?\s+and\s+)?(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|replied|answers?|tells?|whispers?|adds?|thinks?|wonders?|assumes?|said|asked|thought)|he\s+(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|answers?|whispers?|thinks?)|hij\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht)|(?:zij|ze|het\s+meisje|de\s+vrouw|de\s+ander|iemand)\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)|(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)\s+(?:zij|ze|het\s+meisje|de\s+vrouw|hij|de\s+ander|iemand)|jij\s+(?:zegt|vraagt|denkt)|(?:[a-z]{2,18}\s+){0,2}(?:say|says|said|ask|asks|asked|reply|replies|replied|answer|answers|answered|tell(?:\s+(?:them|him|her|yourself))?|whisper|whispers|whispered|add|adds|added|think|thinks|thought|zeg|zegt|zei|vraag|vraagt|vroeg|antwoord|antwoordt|antwoordde|fluister|fluistert|fluisterde|denk|denkt|dacht))\s*[:,]?\s*(?:["“”]([^"“”]{2,})["“”]|['‘]((?:(?!['’](?![a-zA-Z])).){2,}?)['’](?=[\s.,!?;:)\]]|$))""",
    re.IGNORECASE,
)
_FEMALE_ATTR_SUBJ_RE = re.compile(
    r"\b(their\s+brain|her\s+brain|her\s+friend|she|her|they|someone|somebody|other\s+person|rival|partner|listener|girl|woman|zij|ze|haar|meisje|vrouw|vriendin|de\s+ander|iemand)\b",
    re.IGNORECASE,
)
_OTHER_PERSON_THOUGHT_RE = re.compile(
    r"\b(someone|somebody|she|her\s+brain|they|their\s+brain|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|people|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|are\s+|was\s+|were\s+|may\s+|might\s+|regularly\s+|probably\s+|secretly\s+|quietly\s+)?(deciding|decides?|thinks?|thinking|thought|wonders?|wondering|assumes?|assuming|assumed|feels?|feeling|felt|notices?|noticed|believes?|expects?|denkt|denk|dacht|twijfelt|vraagt\s+zich\s+af|besluit|vindt|voelt)\b([^.!?]*)",
    re.IGNORECASE,
)
_OTHER_PERSON_SPEECH_RE = re.compile(
    r"\b(someone|somebody|she|they|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|was\s+)?(asks?|asking|asked|says?|saying|said|tells?|telling|replies|replied|whispers?|calls?|complains?|mentions?|answers?|vraagt|zegt|roept|antwoordt|fluistert)\b([^.!?]*)",
    re.IGNORECASE,
)


def _trim_bubble_snippet(raw: str, is_question: bool = False) -> str:
    txt = re.sub(r'^[\s,:"“”\'—-]+|[\s"“”]+$', "", str(raw or "")).strip()
    txt = re.sub(r"^(?:that|whether|if|about|how|to|of|dat)\s+", "", txt, flags=re.IGNORECASE).strip()
    words = [w for w in txt.split() if w]
    if not words:
        return "?" if is_question else "..."
    kept: List[str] = []
    for w in words[:4]:
        cand = " ".join([*kept, w])
        if len(cand) <= 23:
            kept.append(w)
        else:
            break
    if not kept:
        kept = [words[0][:23]]
    out = " ".join(kept).rstrip(",;:-")
    if is_question and not out.endswith("?"):
        out = out.rstrip(".!") + "?"
    return out[:26]


def detect_dialogue_info(beat: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """Deterministische dialoog- en gedachtedetectie: wijst spraak & andermans gedachten aan exact de juiste figuur ('a' of 'b')."""
    raw_say = str(beat.get("say") or "").strip()
    if not raw_say:
        return None
    figs = beat.get("figures") or []
    fig_a = next((f for f in figs if isinstance(f, dict) and f.get("who") != "b"), None)
    fig_b = next((f for f in figs if isinstance(f, dict) and f.get("who") == "b"), None)
    has_b = fig_b is not None

    m_pref = _DIALOGUE_PREFIX_RE.match(raw_say)
    if m_pref:
        label = m_pref.group(1).strip()
        low_lbl = label.lower()
        ab_tok = (m_pref.group(2) or m_pref.group(3) or m_pref.group(4) or m_pref.group(5) or "").lower()
        text = _strip_outer_quotes(m_pref.group(6))
        if ab_tok == "a" or low_lbl in ("you", "ik", "me", "zelf", "protagonist", "hoofdpersoon"):
            who = "a"
        elif ab_tok == "b" or low_lbl in ("zij", "ze", "vrouw", "vriendin", "vriend", "ander", "baas", "she", "her", "woman", "girl", "friend", "other", "they", "them", "boss", "someone", "partner"):
            who = "b"
        elif low_lbl in ("hij", "he", "man", "guy"):
            b_is_girl = bool(fig_b and fig_b.get("gender") == "girl")
            a_passive = bool(fig_a and fig_a.get("pose") in ("idle", "listen", "step_back", "arms_crossed"))
            b_active = bool(fig_b and fig_b.get("pose") in ("talk", "explain", "point", "shout", "argue", "whisper", "gossip_whisper"))
            who = "b" if (has_b and not b_is_girl and a_passive and b_active) else "a"
        else:
            who = "b" if has_b else "a"
        return {"who": who, "text": text, "label": label, "kind": "speech"}

    m_quote = _FULL_QUOTE_RE.match(raw_say)
    if m_quote:
        text = m_quote.group(1).strip()
        bubbles = [sb for sb in (beat.get("speechBubbles") or []) if isinstance(sb, dict) and sb.get("style") != "check"]
        bubble_speaker = bubbles[0].get("who") if bubbles else None
        bubble_kind = "thought" if (bubbles and bubbles[0].get("style") == "thought") else "speech"
        a_passive = bool(fig_a and fig_a.get("pose") in ("idle", "listen", "step_back", "arms_crossed", "sit_think", "cower_small"))
        b_active = bool(fig_b and fig_b.get("pose") in ("talk", "explain", "point", "shout", "argue", "whisper", "gossip_whisper"))
        if bubble_speaker in ("a", "b"):
            who = "b" if (bubble_speaker == "b" and has_b) else "a"
        elif has_b and a_passive and b_active:
            who = "b"
        elif fig_a and fig_a.get("pose") in ("talk", "shout", "argue", "whisper"):
            who = "a"
        else:
            who = "a" if fig_a else ("b" if has_b else "a")
        return {"who": who, "text": text, "label": "", "kind": bubble_kind}

    m_inline = _INLINE_ATTR_QUOTE_RE.search(raw_say)
    if m_inline:
        attr = m_inline.group(1).lower().strip()
        text = (m_inline.group(2) or m_inline.group(3) or "").strip()
        is_brain = bool(re.search(r"\bbrain\b", attr))
        is_thought = is_brain or bool(re.search(r"\b(think|thinks|thought|wonder|wonders|assume|assumes|denkt|dacht)\b", attr))
        if (
            _FEMALE_ATTR_SUBJ_RE.search(attr)
            or "his brain" in attr
            or (is_brain and bool(re.search(r"\bwhy am i helping\b", text, re.I)))
        ):
            who = "b"
        elif any(attr.startswith(p) for p in ("you ", "your brain", "say", "ask", "tell ", "jij ")):
            who = "a"
        elif attr.startswith(("he ", "hij ")) or re.search(r"\b(?:zei|vroeg|dacht)\s+hij\b", attr):
            b_is_girl = bool(fig_b and fig_b.get("gender") == "girl")
            who = "a" if (b_is_girl or not has_b) else "b"
        else:
            who = "a"
        return {"who": who, "text": text, "label": attr, "kind": "thought" if is_thought else "speech"}

    m_other_speech = _OTHER_PERSON_SPEECH_RE.search(raw_say)
    if m_other_speech:
        subj = m_other_speech.group(1).strip()
        verb = m_other_speech.group(2).lower().strip()
        tail = m_other_speech.group(3) or ""
        snippet = _trim_bubble_snippet(tail, is_question=verb.startswith(("ask", "vraagt")))
        if snippet:
            return {"who": "b", "text": snippet, "label": subj, "kind": "speech"}

    m_other_thought = _OTHER_PERSON_THOUGHT_RE.search(raw_say)
    if m_other_thought:
        subj = m_other_thought.group(1).strip()
        verb = m_other_thought.group(2).lower().strip()
        is_feel_with_retreat = bool(
            re.match(r"^(?:feels?|feeling|felt|voelt)$", verb)
            and re.search(
                r"\b(?:pull(?:s|ed|ing)?\s+away|step(?:s|ped|ping)?\s+back|walk(?:s|ed|ing)?\s+away|turn(?:s|ed|ing)?\s+away|trekt?\s+weg|loopt?\s+weg|stapt?\s+terug|draait?\s+weg|deinst?\s+terug)\b",
                raw_say,
                re.I,
            )
        )
        if not is_feel_with_retreat:
            tail = m_other_thought.group(3) or ""
            is_q = verb.startswith(("decid", "wonder", "twijfel", "vraagt")) or ("whether" in tail.lower()) or ("?" in raw_say)
            snippet = _trim_bubble_snippet(tail, is_question=is_q)
            return {"who": "b", "text": snippet, "label": subj, "kind": "thought"}

    return None


def wrap_bubble_lines(text: str, max_chars: int = 24, max_lines: int = 3) -> List[str]:
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean:
        return []
    words = clean.split(" ")
    lines: List[str] = []
    cur = ""
    for w in words:
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= max_chars:
            cur = f"{cur} {w}"
        else:
            lines.append(cur)
            cur = w
            if len(lines) == max_lines - 1:
                break
    if len(lines) < max_lines and cur:
        lines.append(cur)
    consumed = sum(len(l.split()) for l in lines)
    if consumed < len(words) and lines:
        lines[-1] = lines[-1].rstrip(".,;:") + "…"
    return lines[:max_lines]


def get_pose_geometry(pose_input: str, beat_frame: int, action_energy: float = 1.0) -> Dict[str, Any]:
    pose = sanitize_pose(pose_input)
    # Sculptural calm stillness: barely perceptible breathing after smooth ease-in
    breath = math.sin(beat_frame * 0.04) * 0.25
    head_breath = 0.0
    speed_scale = min(1.18, action_energy) if action_energy > 1.05 else 1.0
    action_t = _ease_out_cubic((beat_frame - (1.0 if action_energy > 1.05 else 2.0)) / (13.0 / speed_scale))
    return _compute_base_pose_geometry(pose, beat_frame, breath, head_breath, action_t)


def _compute_base_pose_geometry(
    pose: str,
    beat_frame: int,
    breath: float,
    head_breath: float,
    action_t: float,
) -> Dict[str, Any]:
    if pose == "explain":
        return {
            "torsoRotate": _lerp(0.0, 3.2, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 1.2, action_t),
            "eyeOffsetX": _lerp(0.0, 3.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -23, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -52, -164, -80, -150), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -168, 96, -184), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "think":
        return {
            "torsoRotate": _lerp(0.0, -2.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 6.0, action_t),
            "eyeOffsetX": _lerp(0.0, 4.0, action_t),
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -152, 14, -152), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -198, 48, -174, 15, -218), action_t),
            "outlineLeftArm": action_t > 0.3,
            "outlineRightArm": action_t > 0.3,
        }

    if pose == "arms_crossed":
        crossed = action_t > 0.32
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 3.5, action_t),
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -38, -152, 14, -148), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 38, -154, -14, -158), action_t),
            "outlineLeftArm": crossed,
            "outlineRightArm": crossed,
        }

    if pose == "point":
        return {
            "torsoRotate": _lerp(0.0, 4.8, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, 5.5, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -26, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 25, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -154, -38, -112), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 64, -192, 106, -202), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "step_back":
        return {
            "torsoRotate": _lerp(0.0, -9.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 4.5, action_t),
            "eyeOffsetX": _lerp(0.0, -5.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -36, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 34, -22), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -54, -176, -48, -208), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 54, -170, 66, -196), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "lean_in":
        return {
            "torsoRotate": _lerp(0.0, 10.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": _lerp(0.0, 5.0, action_t),
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, 5.5, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -26, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 28, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -28, -154, 12, -142), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 48, -158, 76, -146), action_t),
            "outlineLeftArm": action_t > 0.3,
            "outlineRightArm": False,
        }

    if pose == "walk_away":
        cycle = beat_frame * 0.25
        stride = math.sin(cycle)
        bounce = -abs(math.cos(cycle)) * 4.0
        return {
            "torsoRotate": -5.5,
            "torsoDx": 0.0,
            "torsoDy": bounce,
            "headDx": 0.0,
            "headDy": bounce * 0.4,
            "headRotate": 0.0,
            "eyeOffsetX": -6.5,
            "leftLeg": (-13.0, -114.0 + bounce, -19.0 + stride * 24.0, -11.0 - max(0.0, stride) * 8.0),
            "rightLeg": (13.0, -114.0 + bounce, 19.0 - stride * 24.0, -11.0 - max(0.0, -stride) * 8.0),
            "leftArm": (-22.0, -196.0, -36.0 - stride * 18.0, -154.0, -40.0 - stride * 26.0, -112.0),
            "rightArm": (22.0, -196.0, 36.0 + stride * 18.0, -154.0, 42.0 + stride * 26.0, -112.0),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "walk_toward":
        cycle = beat_frame * 0.26
        stride = math.sin(cycle)
        bounce = -abs(math.cos(cycle)) * 4.5
        return {
            "torsoRotate": 6.5,
            "torsoDx": 0.0,
            "torsoDy": bounce,
            "headDx": 0.0,
            "headDy": bounce * 0.4,
            "headRotate": 0.0,
            "eyeOffsetX": 6.0,
            "leftLeg": (-13.0, -114.0 + bounce, -17.0 + stride * 26.0, -11.0 - max(0.0, stride) * 9.0),
            "rightLeg": (13.0, -114.0 + bounce, 17.0 - stride * 26.0, -11.0 - max(0.0, -stride) * 9.0),
            "leftArm": (-22.0, -196.0, -38.0 - stride * 18.0, -154.0, -42.0 - stride * 28.0, -114.0),
            "rightArm": (22.0, -196.0, 38.0 + stride * 18.0, -154.0, 46.0 + stride * 28.0, -118.0),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "smile":
        return {
            "torsoRotate": _lerp(0.0, 2.2, action_t),
            "torsoDx": 0.0,
            "torsoDy": _lerp(0.0, -2.5, action_t) + breath,
            "headDx": 0.0,
            "headDy": _lerp(0.0, -3.0, action_t) + head_breath,
            "headRotate": _lerp(0.0, 4.0, action_t),
            "eyeOffsetX": 2.5,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -158, -50, -124), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 46, -156, 56, -126), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "scared":
        start_tremble = math.sin(beat_frame * 0.7) * 1.4 * (1.0 - beat_frame / 12.0) if beat_frame < 12 else 0.0
        return {
            "torsoRotate": _lerp(0.0, -13.5, action_t) + start_tremble * 0.4,
            "torsoDx": _lerp(0.0, -10.0, action_t) + start_tremble * 0.5,
            "torsoDy": _lerp(0.0, 12.0, action_t),
            "headDx": _lerp(0.0, -7.0, action_t),
            "headDy": _lerp(0.0, 14.0, action_t),
            "headRotate": _lerp(0.0, -8.0, action_t),
            "eyeOffsetX": 6.5,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-16, -110, -34, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (16, -110, 28, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -14, -172, 22, -206), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 58, -178, 44, -222), action_t),
            "outlineLeftArm": action_t > 0.25,
            "outlineRightArm": action_t > 0.25,
        }

    if pose == "hands_up":
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": _lerp(0.0, -3.5, action_t) + breath,
            "headDx": 0.0,
            "headDy": _lerp(0.0, -5.0, action_t) + head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": None,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -24, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -58, -220, -56, -264), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 58, -220, 56, -264), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "talk":
        return {
            "torsoRotate": _lerp(0.0, 4.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 1.5, action_t),
            "eyeOffsetX": _lerp(0.0, 5.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -24, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -158, -28, -144), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -166, 86, -186), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "forceTalking": True,
        }

    if pose == "listen":
        return {
            "torsoRotate": _lerp(0.0, 2.8, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": _lerp(0.0, 2.5, action_t),
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 4.2, action_t),
            "eyeOffsetX": _lerp(0.0, 5.0, action_t),
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -152, 8, -146), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 46, -172, 28, -220), action_t),
            "outlineLeftArm": action_t > 0.32,
            "outlineRightArm": False,
        }

    if pose == "wave":
        wave_osc = math.sin(beat_frame * 0.36) * 11.0 * (1.0 - beat_frame / 26.0) if beat_frame < 26 else 0.0
        return {
            "torsoRotate": _lerp(0.0, 3.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 2.0, action_t),
            "eyeOffsetX": _lerp(0.0, 3.0, action_t),
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -154, -38, -112), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 62, -206, 64 + wave_osc, -258), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "shrug":
        lift = _lerp(0.0, -6.5, action_t)
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath + lift * 0.4,
            "headDx": 0.0,
            "headDy": head_breath + lift * 0.2,
            "headRotate": _lerp(0.0, -5.0, action_t),
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -56, -172 + lift, -78, -192 + lift), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -172 + lift, 78, -192 + lift), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "facepalm":
        return {
            "torsoRotate": _lerp(0.0, -3.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath + 3.0 * action_t,
            "headDx": _lerp(0.0, 4.0, action_t),
            "headDy": _lerp(0.0, 8.0, action_t),
            "headRotate": _lerp(0.0, 12.0, action_t),
            "eyeOffsetX": 2.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -38, -152, -32, -112), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -214, 18, -254), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": action_t > 0.35,
            "eyesClosed": action_t > 0.55,
        }

    if pose == "celebrate":
        jump = abs(math.sin(beat_frame * 0.26)) * -10.0 * action_t
        sway_c = math.sin(beat_frame * 0.26) * 5.0 * action_t
        return {
            "torsoRotate": sway_c,
            "torsoDx": 0.0,
            "torsoDy": jump,
            "headDx": 0.0,
            "headDy": jump * 0.35,
            "headRotate": -sway_c * 0.6,
            "eyeOffsetX": None,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -30, -14), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 30, -14), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -66, -226, -72 + sway_c * 0.4, -276), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 66, -226, 72 + sway_c * 0.4, -276), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "shield_pose":
        return {
            "torsoRotate": _lerp(0.0, -4.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, 5.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -28, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 28, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -152, 8, -144), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -182, 72, -214), action_t),
            "outlineLeftArm": action_t > 0.35,
            "outlineRightArm": False,
        }

    if pose == "argue":
        emphasis = math.sin(beat_frame * 0.45) * 4.5 * (1.0 - beat_frame / 14.0) if beat_frame < 14 else 0.0
        return {
            "torsoRotate": _lerp(0.0, 10.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": _lerp(0.0, 4.0, action_t),
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 3.0, action_t),
            "eyeOffsetX": _lerp(0.0, 6.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -30, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 30, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -48, -168, -68, -196 - emphasis * 0.4), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 62, -182, 98, -204 + emphasis), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "forceTalking": True,
        }

    if pose == "punch":
        phase = beat_frame % 42
        jab_t = 0.0
        recoil = 0.0
        if phase < 10:
            recoil = _ease_out_cubic(phase / 10.0)
        elif phase < 16:
            jab_t = _ease_out_cubic((phase - 10) / 6.0)
            recoil = 1.0 - jab_t
        elif phase < 24:
            jab_t = 1.0
        else:
            jab_t = 1.0 - _ease_out_cubic((phase - 24) / 18.0)
        fwd = jab_t * 24.0 - recoil * 10.0
        return {
            "torsoRotate": _lerp(0.0, 12.5, jab_t) - recoil * 7.5,
            "torsoDx": fwd * 0.45,
            "torsoDy": 2.0,
            "headDx": fwd * 0.3,
            "headDy": 1.5,
            "headRotate": 0.0,
            "eyeOffsetX": 6.5,
            "leftLeg": (-15.0, -114.0, -34.0, -11.0),
            "rightLeg": (15.0, -114.0, 34.0, -11.0),
            "leftArm": (-22.0, -196.0, -24.0, -158.0, 12.0, -202.0),
            "rightArm": (
                22.0,
                -196.0,
                _lerp(18.0, 68.0, jab_t) - recoil * 22.0,
                _lerp(-186.0, -194.0, jab_t),
                _lerp(24.0, 122.0, jab_t) - recoil * 34.0,
                _lerp(-190.0, -196.0, jab_t),
            ),
            "outlineLeftArm": True,
            "outlineRightArm": False,
        }

    if pose == "hug":
        return {
            "torsoRotate": _lerp(0.0, 7.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": _lerp(0.0, 5.0, action_t),
            "headDy": _lerp(0.0, 2.0, action_t) + head_breath,
            "headRotate": _lerp(0.0, 8.0, action_t),
            "eyeOffsetX": 5.0,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -22, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, 10, -172, 54, -168), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -182, 80, -188), action_t),
            "outlineLeftArm": action_t > 0.35,
            "outlineRightArm": False,
            "eyesClosed": action_t > 0.45,
        }

    if pose == "kiss":
        lean_t = _ease_out_cubic((beat_frame - 4) / 16.0)
        return {
            "torsoRotate": _lerp(0.0, 9.5, lean_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": _lerp(0.0, 8.0, lean_t),
            "headDy": _lerp(0.0, 3.0, lean_t),
            "headRotate": _lerp(0.0, 9.0, lean_t),
            "eyeOffsetX": 6.0,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -22, -11), lean_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), lean_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -152, -26, -112), lean_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 52, -184, 68, -214), lean_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "eyesClosed": lean_t > 0.4,
        }

    if pose == "walk_and_punch":
        if beat_frame < 26:
            cycle = beat_frame * 0.32
            stride = math.sin(cycle)
            bounce = -abs(math.cos(cycle)) * 5.0
            return {
                "torsoRotate": 7.5,
                "torsoDx": 0.0,
                "torsoDy": bounce,
                "headDx": 0.0,
                "headDy": bounce * 0.4,
                "headRotate": 0.0,
                "eyeOffsetX": 6.5,
                "leftLeg": (-13.0, -114.0 + bounce, -17.0 + stride * 28.0, -11.0 - max(0.0, stride) * 10.0),
                "rightLeg": (13.0, -114.0 + bounce, 17.0 - stride * 28.0, -11.0 - max(0.0, -stride) * 10.0),
                "leftArm": (-22.0, -196.0, -34.0 - stride * 20.0, -158.0, -30.0 - stride * 24.0, -122.0),
                "rightArm": (22.0, -196.0, 36.0 + stride * 20.0, -162.0, 42.0 + stride * 26.0, -132.0),
                "outlineLeftArm": False,
                "outlineRightArm": False,
            }
        p_frame = beat_frame - 26
        wind_t = _ease_out_cubic(p_frame / 8.0) if p_frame < 8 else 0.0
        if p_frame < 8:
            jab_t = 0.0
        elif p_frame < 16:
            jab_t = _ease_out_cubic((p_frame - 8) / 6.0)
        elif p_frame < 26:
            jab_t = 1.0
        else:
            jab_t = max(0.0, 1.0 - _ease_out_cubic((p_frame - 26) / 14.0))
        fwd = jab_t * 28.0 - wind_t * 12.0
        return {
            "torsoRotate": _lerp(0.0, 14.5, jab_t) - wind_t * 8.0,
            "torsoDx": fwd * 0.5,
            "torsoDy": 2.0,
            "headDx": fwd * 0.35,
            "headDy": 1.5,
            "headRotate": 0.0,
            "eyeOffsetX": 6.5,
            "leftLeg": (-15.0, -114.0, -36.0, -11.0),
            "rightLeg": (15.0, -114.0, 36.0, -11.0),
            "leftArm": (-22.0, -196.0, -24.0, -158.0, 12.0, -206.0),
            "rightArm": (
                22.0,
                -196.0,
                _lerp(18.0, 72.0, jab_t) - wind_t * 24.0,
                _lerp(-194.0, -222.0, jab_t),
                _lerp(22.0, 128.0, jab_t) - wind_t * 36.0,
                _lerp(-198.0, -238.0, jab_t),
            ),
            "outlineLeftArm": True,
            "outlineRightArm": False,
        }

    if pose == "door_slam":
        if beat_frame < 14:
            slam_t = _ease_out_cubic(beat_frame / 14.0)
        elif beat_frame < 22:
            slam_t = 1.0
        else:
            slam_t = max(0.25, 1.0 - _ease_out_cubic((beat_frame - 22) / 18.0))
        recoil = math.sin((beat_frame - 14) * 1.4) * 3.5 if 14 <= beat_frame < 22 else 0.0
        return {
            "torsoRotate": _lerp(2.0, 12.0, slam_t) + recoil * 0.5,
            "torsoDx": _lerp(0.0, 14.0, slam_t) + recoil,
            "torsoDy": breath * 0.5,
            "headDx": _lerp(0.0, 6.0, slam_t),
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": 6.0,
            "leftLeg": (-15.0, -114.0, -34.0, -11.0),
            "rightLeg": (15.0, -114.0, 34.0, -11.0),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, 18, -182, 66, -186), slam_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 62, -192, 104, -202), slam_t),
            "outlineLeftArm": True,
            "outlineRightArm": False,
        }

    if pose == "open_door":
        open_t = _ease_out_cubic(beat_frame / 18.0)
        return {
            "torsoRotate": _lerp(0.0, 4.0, open_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": 5.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 28, -11), open_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -38, -158, -28, -118), open_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 60, -178, 92, -188), open_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "climb_stairs":
        cycle = beat_frame * 0.28
        step = math.sin(cycle)
        lift_l = max(0.0, step) * 28.0
        lift_r = max(0.0, -step) * 28.0
        bob = -abs(math.cos(cycle)) * 6.0
        return {
            "torsoRotate": 11.0,
            "torsoDx": 0.0,
            "torsoDy": bob,
            "headDx": 0.0,
            "headDy": bob * 0.45,
            "headRotate": 0.0,
            "eyeOffsetX": 6.0,
            "leftLeg": (-14.0, -114.0 + bob, -14.0 + step * 24.0, -11.0 - lift_l),
            "rightLeg": (14.0, -114.0 + bob, 14.0 - step * 24.0, -11.0 - lift_r),
            "leftArm": (-22.0, -196.0, -32.0 - step * 20.0, -158.0, -20.0 - step * 28.0, -126.0 - max(0.0, step) * 14.0),
            "rightArm": (22.0, -196.0, 36.0 + step * 20.0, -162.0, 48.0 + step * 28.0, -134.0 - max(0.0, -step) * 14.0),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "sit_think":
        return {
            "torsoRotate": _lerp(5.0, 10.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": 40.0 + breath,
            "headDx": _lerp(4.0, 8.0, action_t),
            "headDy": _lerp(2.0, 6.0, action_t),
            "headRotate": _lerp(8.0, 13.0, action_t),
            "eyeOffsetX": 3.5,
            "leftLeg": (-14.0, -74.0, -52.0, -11.0),
            "rightLeg": (14.0, -74.0, 52.0, -11.0),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -12, -156, 26, -152), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 48, -168, 16, -214), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": action_t > 0.3,
        }

    if pose == "whisper":
        return {
            "torsoRotate": _lerp(0.0, 9.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": _lerp(0.0, 7.0, action_t),
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 5.0, action_t),
            "eyeOffsetX": 6.0,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -24, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 28, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -154, -26, -114), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -198, 22, -238), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": action_t > 0.35,
            "forceTalking": True,
        }

    if pose == "clap":
        clap_wave = abs(math.sin(beat_frame * 0.45))
        spread = 4.0 + clap_wave * 28.0
        return {
            "torsoRotate": math.sin(beat_frame * 0.18) * 2.5,
            "torsoDx": 0.0,
            "torsoDy": breath - clap_wave * 2.0,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": math.sin(beat_frame * 0.22) * 2.5,
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": (-22.0, -196.0, -42.0, -168.0, -spread, -184.0),
            "rightArm": (22.0, -196.0, 42.0, -168.0, spread, -184.0),
            "outlineLeftArm": True,
            "outlineRightArm": True,
        }

    if pose == "salute":
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": 2.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": (-22.0, -196.0, -30.0, -152.0, -26.0, -108.0),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 66, -214, 28, -276), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": action_t > 0.35,
        }

    if pose == "check_watch":
        return {
            "torsoRotate": _lerp(0.0, -2.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": _lerp(0.0, 3.0, action_t),
            "headDy": _lerp(0.0, 4.0, action_t),
            "headRotate": _lerp(0.0, 10.0, action_t),
            "eyeOffsetX": 3.5,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -46, -162, 10, -172), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 48, -166, 14, -176), action_t),
            "outlineLeftArm": action_t > 0.35,
            "outlineRightArm": action_t > 0.35,
        }

    if pose == "fall_shock":
        stumble = _ease_out_cubic(beat_frame / 14.0)
        return {
            "torsoRotate": _lerp(0.0, -19.0, stumble),
            "torsoDx": _lerp(0.0, -14.0, stumble),
            "torsoDy": _lerp(0.0, 12.0, stumble),
            "headDx": _lerp(0.0, -12.0, stumble),
            "headDy": _lerp(0.0, 14.0, stumble),
            "headRotate": _lerp(0.0, -14.0, stumble),
            "eyeOffsetX": 4.5,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -44, -11), stumble),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 34, -36), stumble),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -64, -206, -86, -242), stumble),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -194, 88, -220), stumble),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "turn_away":
        turn = _ease_out_cubic(min(1.0, beat_frame / 14.0))
        return {
            "torsoRotate": _lerp(-2.0, -10.0, turn),
            "torsoDx": _lerp(0.0, -12.0, turn),
            "torsoDy": breath,
            "headDx": _lerp(0.0, -10.0, turn),
            "headDy": head_breath + 2.0 * turn,
            "headRotate": _lerp(0.0, -16.0, turn),
            "eyeOffsetX": -10.0 * turn,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-22, -114, -30, -11), turn),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (12, -114, 14, -11), turn),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -148, 22, -148), turn),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 30, -148, -24, -156), turn),
            "outlineLeftArm": True,
            "outlineRightArm": True,
        }

    if pose == "stop_hand":
        raise_p = _ease_out_cubic(min(1.0, beat_frame / 10.0))
        return {
            "torsoRotate": _lerp(0.0, -2.0, raise_p),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(0.0, -2.0, raise_p),
            "eyeOffsetX": 2.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -32, -150, -28, -112), raise_p),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -214, 84, -226), raise_p),
            "outlineLeftArm": False,
            "outlineRightArm": True,
        }

    if pose == "shout":
        lunge = _ease_out_cubic(min(1.0, beat_frame / 8.0))
        return {
            "torsoRotate": _lerp(0.0, 14.0, lunge),
            "torsoDx": _lerp(0.0, 10.0, lunge),
            "torsoDy": breath - 4.0 * lunge,
            "headDx": _lerp(0.0, 12.0, lunge),
            "headDy": head_breath - 4.0 * lunge,
            "headRotate": _lerp(0.0, 8.0, lunge),
            "eyeOffsetX": 5.0,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-28, -114, -44, -11), lunge),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (22, -114, 38, -11), lunge),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -54, -214, -76, -242), lunge),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 62, -218, 98, -228), lunge),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "forceTalking": True,
        }

    if pose == "uncross":
        open_p = _ease_out_cubic(min(1.0, beat_frame / 18.0))
        return {
            "torsoRotate": _lerp(-3.0, 1.0, open_p),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": _lerp(-4.0, 2.0, open_p),
            "eyeOffsetX": 3.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple((-22, -196, -34, -148, 22, -148), (-22, -196, -42, -150, -34, -108), open_p),
            "rightArm": _lerp_tuple((22, -196, 30, -148, -24, -156), (22, -196, 42, -150, 34, -108), open_p),
            "outlineLeftArm": open_p < 0.5,
            "outlineRightArm": open_p < 0.5,
        }

    if pose == "litter_trash":
        phase = beat_frame % 48
        wind = _ease_out_cubic(phase / 10.0) if phase < 10 else 0.0
        throw_t = _ease_out_cubic((phase - 10) / 12.0) if 10 <= phase < 22 else (1.0 if phase >= 22 else 0.0)
        follow = _ease_out_cubic((phase - 34) / 14.0) if phase >= 34 else 0.0
        arm_t = throw_t * (1.0 - follow * 0.35)
        return {
            "torsoRotate": _lerp(-5.0, 13.0, arm_t) - wind * 5.0,
            "torsoDx": _lerp(0.0, 8.0, arm_t),
            "torsoDy": breath * 0.6 + arm_t * 4.0,
            "headDx": _lerp(0.0, 5.0, arm_t),
            "headDy": head_breath + arm_t * 2.0,
            "headRotate": _lerp(-2.0, 6.0, arm_t),
            "eyeOffsetX": 5.5,
            "leftLeg": (-14.0, -114.0, -30.0, -11.0),
            "rightLeg": (14.0, -114.0, 34.0, -11.0),
            "leftArm": (-22.0, -196.0, -42.0, -152.0, -46.0, -116.0),
            "rightArm": (
                22.0,
                -196.0,
                _lerp(18.0, 70.0, arm_t) - wind * 28.0,
                _lerp(-218.0, -172.0, arm_t) - wind * 14.0,
                _lerp(24.0, 118.0, arm_t) - wind * 52.0,
                _lerp(-258.0, -142.0, arm_t) - wind * 8.0,
            ),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "scroll_phone":
        return {
            "torsoRotate": _lerp(0.0, 9.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath + 3.0,
            "headDx": _lerp(0.0, 8.0, action_t),
            "headDy": _lerp(0.0, 10.0, action_t),
            "headRotate": _lerp(0.0, 19.0, action_t),
            "eyeOffsetX": 6.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, 18, -152, 50, -176), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 54, -152, 60, -178), action_t),
            "outlineLeftArm": True,
            "outlineRightArm": True,
        }

    if pose == "cower_small":
        return {
            "torsoRotate": _lerp(0.0, -12.0, action_t),
            "torsoDx": -6.0,
            "torsoDy": _lerp(0.0, 24.0, action_t),
            "headDx": -4.0,
            "headDy": _lerp(0.0, 26.0, action_t),
            "headRotate": _lerp(0.0, -10.0, action_t),
            "eyeOffsetX": 4.5,
            "leftLeg": (-14.0, -114.0, -26.0, -11.0),
            "rightLeg": (14.0, -114.0, 18.0, -11.0),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -10, -192, 26, -242), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 52, -200, 18, -246), action_t),
            "outlineLeftArm": True,
            "outlineRightArm": True,
        }

    if pose == "pull_strings":
        tug_l = math.sin(beat_frame * 0.24) * 16.0
        tug_r = math.cos(beat_frame * 0.24) * 16.0
        return {
            "torsoRotate": _lerp(0.0, 4.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath - 4.0,
            "headDx": 0.0,
            "headDy": head_breath - 2.0,
            "headRotate": _lerp(0.0, 5.0, action_t),
            "eyeOffsetX": 6.0,
            "leftLeg": (-14.0, -114.0, -28.0, -11.0),
            "rightLeg": (14.0, -114.0, 28.0, -11.0),
            "leftArm": (-22.0, -196.0, 18.0, -214.0 + tug_l * 0.3, 66.0, -242.0 + tug_l),
            "rightArm": (22.0, -196.0, 62.0, -212.0 + tug_r * 0.3, 114.0, -238.0 + tug_r),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "wear_mask":
        return {
            "torsoRotate": _lerp(0.0, 2.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": 4.0,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -152, -28, -110), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 54, -206, 22, -252), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": action_t > 0.3,
        }

    if pose == "slump_sad":
        return {
            "torsoRotate": _lerp(0.0, 14.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": _lerp(0.0, 16.0, action_t) + breath,
            "headDx": _lerp(0.0, 12.0, action_t),
            "headDy": _lerp(0.0, 22.0, action_t),
            "headRotate": _lerp(0.0, 24.0, action_t),
            "eyeOffsetX": 2.0,
            "leftLeg": (-14.0, -114.0, -22.0, -11.0),
            "rightLeg": (14.0, -114.0, 20.0, -11.0),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -16, -148, -12, -96), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 24, -146, 30, -94), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "eyesClosed": False,
        }

    if pose == "brag_tall":
        return {
            "torsoRotate": _lerp(0.0, -6.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath - 5.0,
            "headDx": _lerp(0.0, -3.0, action_t),
            "headDy": -6.0,
            "headRotate": _lerp(0.0, -9.0, action_t),
            "eyeOffsetX": 3.5,
            "leftLeg": (-14.0, -114.0, -34.0, -11.0),
            "rightLeg": (14.0, -114.0, 34.0, -11.0),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -64, -158, -28, -126), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 64, -158, 28, -126), action_t),
            "outlineLeftArm": True,
            "outlineRightArm": True,
        }

    if pose == "gossip_whisper":
        return {
            "torsoRotate": _lerp(0.0, 14.0, action_t),
            "torsoDx": _lerp(0.0, 8.0, action_t),
            "torsoDy": breath,
            "headDx": _lerp(0.0, 10.0, action_t),
            "headDy": head_breath,
            "headRotate": _lerp(0.0, 8.0, action_t),
            "eyeOffsetX": 6.5,
            "leftLeg": (-14.0, -114.0, -26.0, -11.0),
            "rightLeg": (14.0, -114.0, 30.0, -11.0),
            "leftArm": (-22.0, -196.0, -34.0, -156.0, -26.0, -114.0),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -206, 26, -238), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": action_t > 0.3,
            "forceTalking": True,
        }

    if pose == "devil_scare":
        lunge_t = _ease_out_cubic(min(1.0, beat_frame / 9.0))
        return {
            "torsoRotate": _lerp(0.0, 17.0, lunge_t),
            "torsoDx": _lerp(0.0, 22.0, lunge_t),
            "torsoDy": _lerp(0.0, 6.0, lunge_t),
            "headDx": _lerp(0.0, 18.0, lunge_t),
            "headDy": _lerp(0.0, -10.0, lunge_t),
            "headRotate": _lerp(0.0, 9.0, lunge_t),
            "eyeOffsetX": 6.5,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -44, -11), lunge_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 42, -11), lunge_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -58, -228, -78, -264), lunge_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 66, -182, 96, -196), lunge_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "forceTalking": True,
        }

    if pose == "devil_taunt":
        return {
            "torsoRotate": _lerp(0.0, -6.5, action_t),
            "torsoDx": _lerp(0.0, -4.0, action_t),
            "torsoDy": breath,
            "headDx": _lerp(0.0, -2.0, action_t),
            "headDy": head_breath,
            "headRotate": _lerp(0.0, -5.0, action_t),
            "eyeOffsetX": 5.5,
            "leftLeg": (-15.0, -114.0, -26.0, -11.0),
            "rightLeg": (15.0, -114.0, 28.0, -11.0),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -52, -160, -26, -132), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 54, -166, 72, -158), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "devil_threat":
        phase = (beat_frame % 36) / 36.0
        jab = _ease_out_cubic(phase / 0.28) if phase < 0.28 else (1.0 - _ease_out_cubic((phase - 0.28) / 0.72) * 0.55)
        return {
            "torsoRotate": _lerp(4.0, 18.0, jab),
            "torsoDx": _lerp(2.0, 18.0, jab),
            "torsoDy": _lerp(0.0, 8.0, jab),
            "headDx": _lerp(2.0, 12.0, jab),
            "headDy": _lerp(0.0, 4.0, jab),
            "headRotate": _lerp(2.0, 8.0, jab),
            "eyeOffsetX": 7.0,
            "leftLeg": (-15.0, -114.0, -38.0, -11.0),
            "rightLeg": (15.0, -114.0, 42.0, -11.0),
            "leftArm": (-22.0, -196.0, -48.0, -172.0, -62.0, -136.0),
            "rightArm": (22.0, -196.0, _lerp(44.0, 78.0, jab), _lerp(-162.0, -174.0, jab), _lerp(66.0, 114.0, jab), _lerp(-154.0, -182.0, jab)),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "beg":
        return {
            "torsoRotate": _lerp(0.0, 14.0, action_t),
            "torsoDx": _lerp(0.0, -8.0, action_t),
            "torsoDy": _lerp(0.0, 50.0, action_t) + breath * 0.4,
            "headDx": _lerp(0.0, 2.0, action_t),
            "headDy": _lerp(0.0, -2.0, action_t),
            "headRotate": _lerp(0.0, -22.0, action_t),
            "eyeOffsetX": 6.0,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-14.0, -64.0, -40.0, -11.0), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (14.0, -64.0, -22.0, -11.0), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22.0, -196.0, 16.0, -168.0, 56.0, -186.0), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22.0, -196.0, 42.0, -164.0, 62.0, -184.0), action_t),
            "outlineLeftArm": action_t > 0.35,
            "outlineRightArm": action_t > 0.35,
        }

    return {
        "torsoRotate": 0.0,
        "torsoDx": 0.0,
        "torsoDy": breath,
        "headDx": 0.0,
        "headDy": head_breath,
        "headRotate": 0.0,
        "eyeOffsetX": None,
        "leftLeg": NEUTRAL_LEFT_LEG,
        "rightLeg": NEUTRAL_RIGHT_LEG,
        "leftArm": NEUTRAL_LEFT_ARM,
        "rightArm": NEUTRAL_RIGHT_ARM,
        "outlineLeftArm": False,
        "outlineRightArm": False,
    }


def _title_overshoot_scale(local_frame: int, is_first_beat: bool = False, fade_hook_after_2s: bool = True) -> Tuple[float, float]:
    if is_first_beat:
        op = 1.0
        if fade_hook_after_2s:
            if local_frame >= 66:
                op = 0.0
            elif local_frame > 52:
                op = max(0.0, 1.0 - _ease_out_cubic((local_frame - 52) / 14.0))
        if local_frame <= 0:
            return 1.0, op
        if local_frame <= 10:
            t = _ease_out_cubic(local_frame / 10.0)
            return 1.0 + t * 0.035, op
        if local_frame <= 16:
            t = _ease_out_cubic((local_frame - 10) / 6.0)
            return 1.035 - t * 0.035, op
        return 1.0, op
    if local_frame < 1:
        return 0.84, 0.35
    if local_frame <= 10:
        t = _ease_out_cubic((local_frame - 1) / 9.0)
        return 0.84 + t * (1.045 - 0.84), 0.35 + t * 0.65
    if local_frame <= 16:
        t = _ease_out_cubic((local_frame - 10) / 6.0)
        return 1.045 - t * 0.045, 1.0
    return 1.0, 1.0


def _get_slot_x(at: str, width: int, is_vertical: bool) -> float:
    if is_vertical:
        if at == "left":
            return width * 0.27
        if at == "right":
            return width * 0.73
        return width * 0.5
    if at == "left":
        return width * 0.26
    if at == "right":
        return width * 0.74
    return width * 0.5


def wrap_title_lines(title: str, max_chars_per_line: int) -> List[str]:
    words = [w for w in re.split(r"\s+", title.strip()) if w][:5]
    if not words:
        return []
    lines: List[str] = []
    cur = ""
    for w in words:
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= max_chars_per_line:
            cur = f"{cur} {w}"
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines[:2]


def build_timeline_ranges(
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
) -> List[Dict[str, Any]]:
    story_motion.annotate(beats)
    cum_sec = 0.0
    prev_end = 0
    items: List[Dict[str, Any]] = []
    for idx, (beat, dur) in enumerate(zip(beats, beat_durations)):
        cum_sec += float(dur)
        end_frame = max(prev_end + 1, round(cum_sec * FPS))
        items.append({
            "index": idx,
            "beat": beat,
            "start_frame": prev_end,
            "end_frame": end_frame,
        })
        prev_end = end_frame
    return items


def find_beat_at_frame(items: List[Dict[str, Any]], frame: int) -> Tuple[int, Dict[str, Any], int]:
    if not items:
        return 0, {}, 0
    total_frames = items[-1]["end_frame"]
    clamped = max(0, min(total_frames - 1, int(frame)))
    for it in items:
        if it["start_frame"] <= clamped < it["end_frame"]:
            return it["index"], it["beat"], clamped - it["start_frame"]
    last = items[-1]
    return last["index"], last["beat"], max(0, (last["end_frame"] - last["start_frame"]) - 1)


def _find_bold_font_path() -> Optional[str]:
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def _rotate_pt(x: float, y: float, cx: float, cy: float, deg: float) -> Tuple[float, float]:
    if abs(deg) < 1e-6:
        return x, y
    rad = math.radians(deg)
    cos_a = math.cos(rad)
    sin_a = math.sin(rad)
    dx = x - cx
    dy = y - cy
    return cx + dx * cos_a - dy * sin_a, cy + dx * sin_a + dy * cos_a


def _draw_thick_round_segment(draw: Any, p1: Tuple[float, float], p2: Tuple[float, float], width: float, fill: Any) -> None:
    r = width / 2.0
    draw.line([p1, p2], fill=fill, width=max(1, int(round(width))))
    draw.ellipse((p1[0] - r, p1[1] - r, p1[0] + r, p1[1] + r), fill=fill)
    draw.ellipse((p2[0] - r, p2[1] - r, p2[0] + r, p2[1] + r), fill=fill)


def _draw_thick_round_polyline(draw: Any, pts: List[Tuple[float, float]], width: float, fill: Any) -> None:
    for i in range(len(pts) - 1):
        _draw_thick_round_segment(draw, pts[i], pts[i + 1], width, fill)


def _sample_quad_pts(
    p0: Tuple[float, float],
    c: Tuple[float, float],
    p1: Tuple[float, float],
    steps: int = 10,
) -> List[Tuple[float, float]]:
    out: List[Tuple[float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2.0 * mt * t * c[0] + t * t * p1[0]
        y = mt * mt * p0[1] + 2.0 * mt * t * c[1] + t * t * p1[1]
        out.append((x, y))
    return out


def _sample_cubic_pts(
    p0: Tuple[float, float],
    c1: Tuple[float, float],
    c2: Tuple[float, float],
    p1: Tuple[float, float],
    steps: int = 14,
) -> List[Tuple[float, float]]:
    out: List[Tuple[float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (mt**3) * p0[0] + 3 * (mt**2) * t * c1[0] + 3 * mt * (t**2) * c2[0] + (t**3) * p1[0]
        y = (mt**3) * p0[1] + 3 * (mt**2) * t * c1[1] + 3 * mt * (t**2) * c2[1] + (t**3) * p1[1]
        out.append((x, y))
    return out


def _draw_facial_features(
    bd: Any,
    xform_head: Any,
    emotion: str,
    eye_off: float,
    sc: float,
    is_talking: bool = False,
    local_frame: int = 0,
    eyes_closed: bool = False,
) -> None:
    dark = (7, 8, 12, 255)
    lx = -11.0 + eye_off
    rx = 11.0 + eye_off
    mx = eye_off * 0.65

    def dot(cx: float, cy: float, r: float) -> None:
        px, py = xform_head(cx, cy)
        pr = r * sc
        bd.ellipse((px - pr, py - pr, px + pr, py + pr), fill=dark)

    def line(x0: float, y0: float, x1: float, y1: float, w: float) -> None:
        _draw_thick_round_segment(bd, xform_head(x0, y0), xform_head(x1, y1), w * sc, dark)

    def quad(p0: Tuple[float, float], c: Tuple[float, float], p1: Tuple[float, float], w: float) -> None:
        pts = [xform_head(x, y) for x, y in _sample_quad_pts(p0, c, p1, 10)]
        _draw_thick_round_polyline(bd, pts, w * sc, dark)

    def talking_mouth() -> None:
        # Geanimeerde praatmond alleen wanneer dit personage daadwerkelijk aan het woord is
        open_amt = 0.25 + abs(math.sin(local_frame * 0.42)) * 0.75
        rx_m = 6.2 + open_amt * 2.2
        ry_m = 2.6 + open_amt * 5.8
        pts_m: List[Tuple[float, float]] = []
        for s in range(16):
            ang = (s / 16.0) * math.pi * 2.0
            pts_m.append(xform_head(mx + math.cos(ang) * rx_m, -244.0 + math.sin(ang) * ry_m))
        bd.polygon(pts_m, fill=dark)

    if eyes_closed:
        quad((lx - 5.5, -262.0), (lx, -257.5), (lx + 5.5, -262.0), 2.8)
        quad((rx - 5.5, -262.0), (rx, -257.5), (rx + 5.5, -262.0), 2.8)
        if is_talking:
            talking_mouth()
        elif emotion in ("anxious", "ashamed", "sad", "tense", "overwhelmed", "disgusted", "pleading", "angry"):
            quad((mx - 6.5, -242.0), (mx, -246.5), (mx + 6.5, -242.0), 2.6)
        else:
            quad((mx - 6.0, -245.0), (mx, -240.0), (mx + 6.0, -245.0), 2.6)
        return

    if emotion == "confident":
        dot(lx, -263.0, 4.5)
        dot(rx, -263.0, 4.5)
        line(lx - 6, -275, lx + 5, -273, 2.8)
        line(rx - 5, -276, rx + 6, -278, 2.8)
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 7, -245), (mx + 1, -240), (mx + 9, -246), 2.8)
    elif emotion == "curious":
        dot(lx, -263.0, 4.3)
        dot(rx, -264.0, 5.0)
        line(lx - 5, -274, lx + 5, -274, 2.7)
        quad((rx - 6, -277), (rx, -282), (rx + 6, -277), 2.8)
        if is_talking:
            talking_mouth()
        else:
            line(mx - 5, -243, mx + 6, -246, 2.7)
    elif emotion == "tense":
        dot(lx, -263.0, 4.2)
        dot(rx, -263.0, 4.2)
        line(lx - 6, -277, lx + 6, -272, 3.0)
        line(rx - 6, -272, rx + 6, -277, 3.0)
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 8, -242), (mx, -247), (mx + 8, -242), 2.8)
    elif emotion == "shocked":
        dot(lx, -266.0, 5.4)
        dot(rx, -266.0, 5.4)
        quad((lx - 6, -278), (lx, -283), (lx + 6, -279), 2.8)
        quad((rx - 6, -279), (rx, -283), (rx + 6, -278), 2.8)
        if is_talking:
            talking_mouth()
        else:
            pts_o: List[Tuple[float, float]] = []
            for s in range(16):
                ang = (s / 16.0) * math.pi * 2.0
                pts_o.append(xform_head(mx + math.cos(ang) * 4.4, -245.0 + math.sin(ang) * 5.8))
            bd.polygon(pts_o, fill=dark)
    elif emotion == "happy":
        dot(lx, -264.0, 4.5)
        dot(rx, -264.0, 4.5)
        quad((lx - 5, -275), (lx, -278), (lx + 5, -275), 2.5)
        quad((rx - 5, -275), (rx, -278), (rx + 5, -275), 2.5)
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 9, -247), (mx, -237), (mx + 9, -247), 3.0)
    elif emotion == "angry":
        # Strictly monochrome: slanted angry eyes + thick V brows + black roaring mouth with white jagged teeth + black vein
        dot(lx, -262.0, 4.6)
        dot(rx, -262.0, 4.6)
        line(lx - 8, -280, lx + 7, -268, 4.0)
        line(rx - 7, -268, rx + 8, -280, 4.0)
        roar = 0.6 + abs(math.sin(local_frame * 0.55)) * 0.4
        mw = 11.0 + roar * 3.5
        mh = 6.5 + roar * 7.5
        pts_m = [
            xform_head(mx + math.cos((s / 16.0) * math.pi * 2.0) * mw, -242.0 + math.sin((s / 16.0) * math.pi * 2.0) * mh)
            for s in range(16)
        ]
        bd.polygon(pts_m, fill=dark)
        for ti in range(-2, 3):
            tx = mx + ti * (mw * 0.34)
            bd.polygon(
                [
                    xform_head(tx - 2.2, -242.0 - mh * 0.72),
                    xform_head(tx, -242.0 - mh * 0.16),
                    xform_head(tx + 2.2, -242.0 - mh * 0.72),
                ],
                fill=(255, 255, 255, 255),
            )
        vx, vy = xform_head(22.0, -282.0)
        vr = 5.5 * sc
        bd.line((vx - vr, vy - vr, vx, vy), fill=dark, width=max(1, int(round(2.6 * sc))))
        bd.line((vx + vr, vy - vr, vx, vy), fill=dark, width=max(1, int(round(2.6 * sc))))
        bd.line((vx - vr, vy + vr, vx, vy), fill=dark, width=max(1, int(round(2.6 * sc))))
        bd.line((vx + vr, vy + vr, vx, vy), fill=dark, width=max(1, int(round(2.6 * sc))))
    elif emotion == "in_love":
        # Strictly monochrome: black diagonal hatch blush + pulsing black heart eyes with white sparkle dot
        pulse = 1.0 + math.sin(local_frame * 0.25) * 0.14
        for bx in (lx - 7.0, rx + 2.0):
            for hi in range(3):
                line(bx + hi * 3.8 - 1.0, -246.0, bx + hi * 3.8 + 2.4, -252.0, 1.9)
        for hx_e in (lx, rx):
            cx_e, cy_e = xform_head(hx_e, -263.0)
            hs = 5.8 * sc * pulse
            bd.ellipse((cx_e - hs, cy_e - hs * 0.85, cx_e, cy_e + hs * 0.15), fill=dark)
            bd.ellipse((cx_e, cy_e - hs * 0.85, cx_e + hs, cy_e + hs * 0.15), fill=dark)
            bd.polygon([(cx_e - hs, cy_e - hs * 0.05), (cx_e + hs, cy_e - hs * 0.05), (cx_e, cy_e + hs * 1.15)], fill=dark)
            gx, gy = xform_head(hx_e - 2.5 * pulse, -266.0)
            gr = 1.5 * sc
            bd.ellipse((gx - gr, gy - gr, gx + gr, gy + gr), fill=(255, 255, 255, 255))
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 8, -246), (mx, -237), (mx + 8, -246), 2.8)
    elif emotion == "sad":
        dot(lx, -261.0, 4.3)
        dot(rx, -261.0, 4.3)
        for ex_g in (lx, rx):
            gx, gy = xform_head(ex_g - 1.4, -262.4)
            gr = 1.3 * sc
            bd.ellipse((gx - gr, gy - gr, gx + gr, gy + gr), fill=(255, 255, 255, 255))
        line(lx - 7, -271, lx + 6, -277, 2.9)
        line(rx + 7, -271, rx - 6, -277, 2.9)
        td = (local_frame * 0.45) % 14.0
        bd.polygon(
            [xform_head(lx - 1.0, -254.0 + td), xform_head(lx - 3.8, -248.0 + td), xform_head(lx + 1.8, -248.0 + td)],
            fill=dark,
        )
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 8, -239), (mx, -249), (mx + 8, -239), 3.0)
    elif emotion == "ashamed":
        quad((lx - 5.5, -261), (lx, -257), (lx + 5.5, -261), 2.9)
        quad((rx - 5.5, -261), (rx, -257), (rx + 5.5, -261), 2.9)
        for bx in (lx - 7.0, rx + 2.0):
            for hi in range(3):
                line(bx + hi * 3.8 - 1.0, -248.0, bx + hi * 3.8 + 2.4, -254.0, 1.9)
        quad((mx - 6, -243), (mx, -246), (mx + 6, -243), 2.6)
    elif emotion == "anxious":
        j = math.sin(local_frame * 1.1) * 1.1
        for ex_a in (lx, rx):
            cx_a, cy_a = xform_head(ex_a, -263.0)
            ra = 6.2 * sc
            bd.ellipse((cx_a - ra, cy_a - ra, cx_a + ra, cy_a + ra), outline=dark, width=max(1, int(round(2.5 * sc))))
            dot(ex_a + j, -263.0, 2.3)
        line(lx - 7, -275, lx + 5, -280, 2.6)
        line(rx + 7, -275, rx - 5, -280, 2.6)
        quad((mx - 9, -243), (mx - 4.5, -247), (mx, -243), 2.6)
        quad((mx, -243), (mx + 4.5, -239), (mx + 9, -243), 2.6)
    elif emotion == "arrogant":
        line(lx - 6, -265, lx + 6, -264, 2.8)
        line(rx - 6, -264, rx + 6, -265, 2.8)
        dot(lx, -261.5, 3.2)
        dot(rx, -261.5, 3.2)
        line(lx - 6, -274, lx + 5, -271, 3.0)
        quad((rx - 5, -278), (rx + 1, -283), (rx + 7, -277), 3.0)
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 7, -244), (mx + 4, -241), (mx + 10, -249), 3.0)
    elif emotion == "disgusted":
        line(lx - 6, -265, lx + 5, -262, 3.0)
        line(lx + 5, -262, lx - 5, -259, 3.0)
        line(rx + 6, -265, rx - 5, -262, 3.0)
        line(rx - 5, -262, rx + 5, -259, 3.0)
        line(mx - 4, -253, mx + 4, -255, 2.0)
        quad((mx - 9, -241), (mx - 2, -248), (mx + 9, -244), 2.9)
    elif emotion == "overwhelmed":
        spin = local_frame * 0.22
        for ex_o in (lx, rx):
            sp_pts = []
            for st in range(17):
                ang = spin + st * 0.65
                rr = 0.8 + st * 0.4
                sp_pts.append(xform_head(ex_o + math.cos(ang) * rr, -263.0 + math.sin(ang) * rr))
            _draw_thick_round_polyline(bd, sp_pts, 2.2 * sc, dark)
        quad((mx - 9, -243), (mx - 3, -248), (mx, -243), 2.8)
        quad((mx, -243), (mx + 3, -238), (mx + 9, -243), 2.8)
    elif emotion == "pleading":
        dot(lx, -262.0, 5.2)
        dot(rx, -262.0, 5.2)
        for ex_p in (lx, rx):
            gx1, gy1 = xform_head(ex_p - 1.7, -264.0)
            gr1 = 1.8 * sc
            bd.ellipse((gx1 - gr1, gy1 - gr1, gx1 + gr1, gy1 + gr1), fill=(255, 255, 255, 255))
            gx2, gy2 = xform_head(ex_p + 1.5, -260.2)
            gr2 = 0.9 * sc
            bd.ellipse((gx2 - gr2, gy2 - gr2, gx2 + gr2, gy2 + gr2), fill=(255, 255, 255, 255))
        quad((lx - 7.0, -271.0), (lx - 1.0, -274.0), (lx + 6.0, -279.0), 2.9)
        quad((rx + 7.0, -271.0), (rx + 1.0, -274.0), (rx - 6.0, -279.0), 2.9)
        tear_pts = [xform_head(x, y) for x, y in _sample_quad_pts((lx - 3.5, -254.5), (lx - 6.4, -249.5), (lx - 3.5, -248.5), 8)]
        tear_pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((lx - 3.5, -248.5), (lx - 0.6, -249.5), (lx - 3.5, -254.5), 8)[1:])
        bd.polygon(tear_pts, fill=dark)
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 6.5, -241.0), (mx, -247.0), (mx + 6.5, -241.0), 2.8)
    elif emotion == "relaxed":
        dot(lx, -262.0, 3.9)
        dot(rx, -262.0, 3.9)
        quad((lx - 5, -274), (lx, -276), (lx + 5, -274), 2.2)
        quad((rx - 5, -274), (rx, -276), (rx + 5, -274), 2.2)
        if is_talking:
            talking_mouth()
        else:
            quad((mx - 7, -245), (mx, -240), (mx + 7, -245), 2.5)
    else:
        dot(lx, -263.0, 4.5)
        dot(rx, -263.0, 4.5)
        if is_talking:
            talking_mouth()
        else:
            line(mx - 5, -244, mx + 5, -244, 2.4)


def _draw_figure_fx_hi(
    bd: Any,
    fx: Optional[str],
    xform_head: Any,
    sc: float,
    local_frame: int,
    accent_rgb: Tuple[int, int, int] = ACCENT_RGB,
) -> None:
    if not fx or fx == "none":
        return
    dark = (7, 8, 12, 255)
    white = (255, 255, 255, 255)
    if fx == "angry_steam":
        for side in (-1.0, 1.0):
            for i in range(3):
                t = ((local_frame * 0.08) + i * 0.33 + (0.15 if side > 0 else 0.0)) % 1.0
                px, py = xform_head(side * (36.0 + t * 52.0), -268.0 - t * 38.0)
                r = (8.0 + t * 16.0) * sc
                alpha = int(round((1.0 - t) * 215))
                bd.ellipse((px - r, py - r, px + r, py + r), fill=(255, 255, 255, alpha), outline=(7, 8, 12, alpha), width=max(1, int(round(2.0 * sc))))
    elif fx == "dragon_shout":
        # Strictly monochrome: white/yellow shockwave cone + expanding arcs + diamond sparks
        ox, oy = xform_head(34.0, -246.0)
        flicker = 1.0 + math.sin(local_frame * 0.7) * 0.14
        outer_len = 155.0 * sc * flicker
        spread = 56.0 * sc * flicker
        bd.polygon([(ox, oy - 6 * sc), (ox + outer_len, oy - spread), (ox + outer_len * 0.94, oy + spread * 0.85), (ox, oy + 8 * sc)], fill=(*accent_rgb, 195))
        bd.polygon([(ox, oy - 4 * sc), (ox + outer_len * 0.56, oy - spread * 0.44), (ox + outer_len * 0.52, oy + spread * 0.40), (ox, oy + 5 * sc)], fill=(255, 255, 255, 225))
        for i in range(3):
            p_arc = ((local_frame * 0.10) + i * 0.33) % 1.0
            r_arc = (24.0 + p_arc * 135.0) * sc
            alpha_a = int(round((1.0 - p_arc) * 235))
            arc_col = (*accent_rgb, alpha_a) if i % 2 == 0 else (255, 255, 255, alpha_a)
            pts_a = [(ox + math.cos(-0.52 + (k / 10.0) * 1.04) * r_arc, oy + math.sin(-0.52 + (k / 10.0) * 1.04) * r_arc) for k in range(11)]
            _draw_thick_round_polyline(bd, pts_a, max(2.0, (4.8 - p_arc * 2.2) * sc), arc_col)
        for i in range(6):
            sp_t = ((local_frame * 0.14) + i * 0.19) % 1.0
            sx = ox + (18.0 * sc + sp_t * outer_len)
            sy = oy + math.sin(i * 2.4 + local_frame * 0.2) * spread * 0.65 * sp_t
            sr = max(2.0, (5.5 - sp_t * 2.5) * sc)
            alpha_s = int(round((1.0 - sp_t) * 255))
            bd.polygon([(sx, sy - sr), (sx + sr, sy), (sx, sy + sr), (sx - sr, sy)], fill=(*accent_rgb, alpha_s))
    elif fx == "love_hearts":
        for i in range(4):
            t = ((local_frame * 0.045) + i * 0.26) % 1.0
            px, py = xform_head(math.sin(i * 2.1 + t * 4.0) * 42.0, -298.0 - t * 76.0)
            hs = (6.0 + (1.0 - t) * 4.5) * sc
            alpha = int(round(math.sin(t * math.pi) * 240))
            col = (*accent_rgb, alpha)
            bd.ellipse((px - hs, py - hs * 0.85, px, py + hs * 0.15), fill=col)
            bd.ellipse((px, py - hs * 0.85, px + hs, py + hs * 0.15), fill=col)
            bd.polygon([(px - hs, py - hs * 0.05), (px + hs, py - hs * 0.05), (px, py + hs * 1.15)], fill=col)
    elif fx == "shock_burst":
        for i in range(8):
            ang = (i / 8.0) * math.pi * 2.0 + local_frame * 0.06
            p0 = xform_head(math.cos(ang) * 44.0, -262.0 + math.sin(ang) * 44.0)
            p1 = xform_head(math.cos(ang) * 64.0, -262.0 + math.sin(ang) * 64.0)
            bd.line([p0, p1], fill=(*accent_rgb, 235), width=max(1, int(round(3.4 * sc))))
    elif fx == "blush":
        for bx in (-20.0, 8.0):
            for hi in range(3):
                _draw_thick_round_segment(bd, xform_head(bx + hi * 4.5, -247.0), xform_head(bx + hi * 4.5 + 3.0, -255.0), 2.1 * sc, dark)
    elif fx == "sweat_drops":
        for i in range(2):
            p_s = ((local_frame * 0.08) + i * 0.5) % 1.0
            sx, sy = xform_head(-36.0 if i == 0 else 36.0, -280.0 + p_s * 30.0)
            r_s = 5.5 * sc
            alpha_w = int(round((1.0 - p_s * 0.7) * 245))
            bd.polygon([(sx, sy - r_s * 1.5), (sx - r_s, sy + r_s * 0.7), (sx + r_s, sy + r_s * 0.7)], fill=(255, 255, 255, alpha_w), outline=(7, 8, 12, alpha_w))
            bd.ellipse((sx - r_s * 0.9, sy - r_s * 0.1, sx + r_s * 0.9, sy + r_s * 1.1), fill=(255, 255, 255, alpha_w))
    elif fx == "overthink_spiral":
        spin = local_frame * 0.14
        pts_sp = []
        for st in range(36):
            ang = spin + st * 0.42
            rr = 4.0 + st * 0.92
            pts_sp.append(xform_head(math.cos(ang) * rr, -322.0 + math.sin(ang) * rr * 0.65))
        _draw_thick_round_polyline(bd, pts_sp, 3.2 * sc, (*accent_rgb, 240))
    elif fx == "gloom_lines":
        for gi in range(-2, 3):
            drop = ((local_frame * 2.2 + gi * 11.0) % 36.0) * 0.5
            _draw_thick_round_segment(bd, xform_head(gi * 16.0, -334.0 + drop), xform_head(gi * 16.0, -306.0 + drop), 3.0 * sc, (255, 255, 255, 145))
    elif fx == "sound_waves":
        ox, oy = xform_head(34.0, -248.0)
        for i in range(3):
            p_w = ((local_frame * 0.08) + i * 0.33) % 1.0
            r_w = (22.0 + p_w * 84.0) * sc
            alpha_w = int(round((1.0 - p_w) * 230))
            col_w = white[:3] + (alpha_w,) if i % 2 == 0 else (*accent_rgb, alpha_w)
            pts_w = [(ox + math.cos(-0.65 + (k / 10.0) * 1.30) * r_w, oy + math.sin(-0.65 + (k / 10.0) * 1.30) * r_w) for k in range(11)]
            _draw_thick_round_polyline(bd, pts_w, 4.0 * sc, col_w)
    elif fx == "sparkles":
        for i in range(4):
            p_sp = math.sin(local_frame * 0.14 + i * 1.6) * 0.5 + 0.5
            ang = i * 1.57 + 0.4
            sx, sy = xform_head(math.cos(ang) * 58.0, -272.0 + math.sin(ang) * 44.0)
            sz = (5.0 + p_sp * 9.0) * sc
            col_sp = (*accent_rgb, 255) if i % 2 == 0 else white
            bd.polygon([(sx, sy - sz), (sx + sz * 0.25, sy - sz * 0.25), (sx + sz, sy), (sx + sz * 0.25, sy + sz * 0.25), (sx, sy + sz), (sx - sz * 0.25, sy + sz * 0.25), (sx - sz, sy), (sx - sz * 0.25, sy - sz * 0.25)], fill=col_sp)


def _default_hands_for_pose(pose: str) -> Tuple[str, str]:
    if pose in ("shout", "angry", "punch", "walk_and_punch", "turn_away", "brag_tall"):
        return ("fist", "fist")
    if pose in ("point", "argue"):
        return ("fist", "point")
    if pose == "stop_hand":
        return ("neutral", "open")
    if pose in ("litter_trash", "gossip_whisper"):
        return ("neutral", "open")
    if pose in ("listen", "lean_in", "smile", "scared", "uncross", "calm_down", "explain", "idle", "hands_up", "cower_small", "pull_strings", "beg"):
        return ("open", "open")
    return ("neutral", "neutral")


def _lerp_pose_geo(a: Dict[str, Any], b: Dict[str, Any], t: float) -> Dict[str, Any]:
    ct = max(0.0, min(1.0, t))
    e = 4.0 * ct * ct * ct if ct < 0.5 else 1.0 - ((-2.0 * ct + 2.0) ** 3) / 2.0

    def lv(va: float, vb: float) -> float:
        return va + (vb - va) * e

    def lseq(sa: Tuple[float, ...], sb: Tuple[float, ...]) -> Tuple[float, ...]:
        return tuple(lv(x, y) for x, y in zip(sa, sb))

    out = dict(b)
    for k in ("leftLeg", "rightLeg", "leftArm", "rightArm"):
        if k in a and k in b:
            out[k] = lseq(a[k], b[k])
    for k in ("torsoRotate", "torsoDx", "torsoDy", "headDx", "headDy", "headRotate"):
        out[k] = lv(float(a.get(k) or 0.0), float(b.get(k) or 0.0))
    return out


_GIRL_SIDE_VIEW_POSES = {
    "walk_toward",
    "walk_away",
    "walk_and_punch",
    "lean_in",
    "hug",
    "kiss",
    "climb_stairs",
    "punch",
    "door_slam",
    "open_door",
    "whisper",
    "gossip_whisper",
    "litter_trash",
    "scroll_phone",
    "cower_small",
    "pull_strings",
    "slump_sad",
    "fall_shock",
    "beg",
}


def _draw_girl_dress_hi(
    bd: Any,
    xform_torso: Any,
    body_rgba: Tuple[int, int, int, int],
    sc: float,
    is_side_view: bool,
    dir_sign: int = 1,
    is_back_view: bool = False,
) -> None:
    d = float(dir_sign)
    if is_side_view:
        pts: List[Tuple[float, float]] = [xform_torso(-11.0 * d, -213.0)]
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((-11.0 * d, -213.0), (0.0, -217.0), (11.0 * d, -213.0), 8)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((11.0 * d, -213.0), (23.0 * d, -191.0), (11.0 * d, -162.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((11.0 * d, -162.0), (24.0 * d, -127.0), (37.0 * d, -91.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((37.0 * d, -91.0), (0.0, -85.0), (-34.0 * d, -91.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((-34.0 * d, -91.0), (-24.0 * d, -127.0), (-15.0 * d, -162.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((-15.0 * d, -162.0), (-17.0 * d, -192.0), (-11.0 * d, -213.0), 10)[1:])
    else:
        neck_depth = -203.0 if is_back_view else -186.0
        pts = [xform_torso(-20.0, -213.0), xform_torso(-13.0, -215.0)]
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((-13.0, -215.0), (-9.5, neck_depth), (0.0, neck_depth), 8)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((0.0, neck_depth), (9.5, neck_depth), (13.0, -215.0), 8)[1:])
        pts.append(xform_torso(20.0, -213.0))
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((20.0, -213.0), (19.0, -184.0), (15.5, -162.0), 8)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((15.5, -162.0), (29.0, -127.0), (41.0, -91.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((41.0, -91.0), (0.0, -85.0), (-41.0, -91.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((-41.0, -91.0), (-29.0, -127.0), (-15.5, -162.0), 10)[1:])
        pts.extend(xform_torso(x, y) for x, y in _sample_quad_pts((-15.5, -162.0), (-19.0, -184.0), (-20.0, -213.0), 8)[1:])
    bd.polygon(pts, fill=body_rgba)


def _draw_girl_ponytail_hi(
    bd: Any,
    xform_head: Any,
    body_rgba: Tuple[int, int, int, int],
    sc: float,
    local_frame: int,
    is_side_view: bool,
    dir_sign: int = 1,
    is_back_view: bool = False,
) -> None:
    sway = math.sin(local_frame * 0.1) * 1.1 if is_back_view else math.sin(local_frame * 0.12) * (2.6 if is_side_view else 1.8)
    d = float(dir_sign)
    if is_back_view:
        pts: List[Tuple[float, float]] = [xform_head(-8.0, -280.0)]
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-8.0, -280.0), (0.0, -288.0), (8.0, -280.0), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((8.0, -280.0), (16.5, -264.0), (14.0, -242.0), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((14.0, -242.0), (19.0, -220.0), (12.5, -198.0), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((12.5, -198.0), (11.0, -186.0), (15.0 + sway, -177.0), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((15.0 + sway, -177.0), (7.0 + sway * 0.7, -178.0), (1.5 + sway * 0.6, -184.0), 5)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((1.5 + sway * 0.6, -184.0), (-4.0 + sway * 0.7, -173.0), (-15.0 + sway, -166.0), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-15.0 + sway, -166.0), (-11.0 + sway * 0.4, -186.0), (-14.5, -208.0), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-14.5, -208.0), (-19.5, -234.0), (-15.0, -258.0), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-15.0, -258.0), (-14.0, -271.0), (-8.0, -280.0), 6)[1:])
    elif is_side_view:
        pts = [xform_head(-39.0 * d, -281.0)]
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-39.0 * d, -281.0), (-63.0 * d, -288.0), (-68.0 * d, -256.0), 10)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-68.0 * d, -256.0), (-74.0 * d, -225.0), (-100.0 * d, -222.0 + sway), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-100.0 * d, -222.0 + sway), (-81.0 * d, -214.0 + sway * 0.9), (-71.0 * d, -226.0 + sway * 0.8), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-71.0 * d, -226.0 + sway * 0.8), (-73.0 * d, -212.0 + sway), (-84.0 * d, -212.0 + sway), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-84.0 * d, -212.0 + sway), (-56.0 * d, -206.0 + sway * 0.5), (-51.0 * d, -242.0), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-51.0 * d, -242.0), (-49.0 * d, -259.0), (-41.0 * d, -265.0), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((-41.0 * d, -265.0), (-44.0 * d, -274.0), (-39.0 * d, -281.0), 5)[1:])
    else:
        pts = [xform_head(35.5, -282.0)]
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((35.5, -282.0), (54.0, -284.0), (57.0, -253.0), 10)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((57.0, -253.0), (61.0, -224.0), (85.0, -222.0 + sway), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((85.0, -222.0 + sway), (68.0, -215.0 + sway * 0.9), (59.0, -226.0 + sway * 0.8), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((59.0, -226.0 + sway * 0.8), (61.0, -212.0 + sway), (72.0, -212.0 + sway), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((72.0, -212.0 + sway), (47.0, -207.0 + sway * 0.5), (43.0, -241.0), 8)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((43.0, -241.0), (42.0, -259.0), (38.0, -266.0), 6)[1:])
        pts.extend(xform_head(x, y) for x, y in _sample_quad_pts((38.0, -266.0), (40.0, -274.0), (35.5, -282.0), 5)[1:])
    if is_back_view:
        _draw_thick_round_polyline(bd, pts + [pts[0]], max(2.0, 6.2 * sc), (0, 0, 0, 0))
    bd.polygon(pts, fill=body_rgba)


def _draw_yellow_scarf_hi(
    bd: Any,
    xform_torso: Any,
    sc: float,
    local_frame: int,
) -> None:
    sway = math.sin(local_frame * 0.16) * 6.0
    dark = (7, 8, 12, 255)
    tail = [
        xform_torso(-14, -214),
        xform_torso(-40, -196 + sway * 0.5),
        xform_torso(-56, -158 + sway),
        xform_torso(-34, -154 + sway * 0.9),
        xform_torso(-2, -208),
    ]
    bd.polygon(tail, fill=(*ACCENT_RGB, 255), outline=dark)
    band = [
        xform_torso(-33, -229),
        xform_torso(33, -229),
        xform_torso(33, -209),
        xform_torso(-33, -209),
    ]
    bd.polygon(band, fill=(*ACCENT_RGB, 255), outline=dark)
    _draw_thick_round_segment(bd, xform_torso(-20, -221), xform_torso(18, -221), 2.5 * sc, (255, 255, 255, 255))
    knot = [
        xform_torso(4, -212),
        xform_torso(20, -212),
        xform_torso(20, -176),
        xform_torso(4, -176),
    ]
    bd.polygon(knot, fill=(*ACCENT_RGB, 255), outline=dark)


def _draw_devil_tail_hi(
    bd: Any,
    xform_torso: Any,
    sc: float,
    local_frame: int,
    body_rgb: Tuple[int, int, int],
    pose: str = "idle",
) -> None:
    speed = 0.28 if pose in ("devil_scare", "devil_threat") else 0.14
    amp = 14.0 if pose in ("devil_scare", "devil_threat") else 9.0
    sway = math.sin(local_frame * speed) * amp
    tip_x = -104.0 + sway * 0.5
    tip_y = -182.0 + math.cos(local_frame * speed * 0.85) * 6.0
    body_col = (*body_rgb, 255)

    cp1 = (-56.0, -62.0 + sway * 0.25)
    cp2 = (-86.0, -112.0 + sway * 0.45)
    mid = (-94.0 + sway * 0.35, -142.0 + sway * 0.3)
    ctrl_q = (-102.0 + sway * 0.45, -168.0)

    pts_s = [xform_torso(x, y) for x, y in _sample_cubic_pts((-18.0, -118.0), cp1, cp2, mid, 16)]
    pts_s.extend(xform_torso(x, y) for x, y in _sample_quad_pts(mid, ctrl_q, (tip_x, tip_y), 8)[1:])
    _draw_thick_round_polyline(bd, pts_s, max(2.0, 8.5 * sc), body_col)

    ang = math.atan2(tip_y - ctrl_q[1], tip_x - ctrl_q[0])
    ca, sa = math.cos(ang), math.sin(ang)

    def _tip(lx: float, ly: float) -> Tuple[float, float]:
        return xform_torso(tip_x + lx * ca - ly * sa, tip_y + lx * sa + ly * ca)

    spade = [
        _tip(22.0, 0.0),
        _tip(-8.0, -14.0),
        _tip(-4.0, 0.0),
        _tip(-8.0, 14.0),
    ]
    bd.polygon(spade, fill=body_col)


def _draw_devil_trident_hi(
    bd: Any,
    xform_torso: Any,
    hand_x: float,
    hand_y: float,
    sc: float,
    local_frame: int,
    body_rgb: Tuple[int, int, int],
    pose: str = "idle",
) -> None:
    if pose == "devil_threat":
        angle = 0.92 + math.sin(local_frame * 0.25) * 0.06
    elif pose == "devil_scare":
        angle = 0.56 + math.sin(local_frame * 0.65) * 0.08
    elif pose == "devil_taunt":
        angle = -0.14 + math.sin(local_frame * 0.22) * 0.1
    else:
        angle = 0.16 + math.sin(local_frame * 0.08) * 0.03

    ca, sa = math.cos(angle), math.sin(angle)
    body_col = (*body_rgb, 255)

    def _pt(lx: float, ly: float) -> Tuple[float, float]:
        return xform_torso(hand_x + lx * ca - ly * sa, hand_y + lx * sa + ly * ca)

    # Long shaft
    _draw_thick_round_segment(bd, _pt(0.0, 144.0), _pt(0.0, -142.0), max(2.2, 9.0 * sc), body_col)
    # U-shaped outer fork curve
    u_pts = [_pt(x, y) for x, y in _sample_cubic_pts((-36.0, -124.0), (-36.0, -74.0), (36.0, -74.0), (36.0, -124.0), 16)]
    _draw_thick_round_polyline(bd, u_pts, max(2.0, 8.5 * sc), body_col)
    _draw_thick_round_segment(bd, _pt(-36.0, -124.0), _pt(-36.0, -138.0), max(2.0, 8.5 * sc), body_col)
    _draw_thick_round_segment(bd, _pt(36.0, -124.0), _pt(36.0, -138.0), max(2.0, 8.5 * sc), body_col)

    for tx, ty, scl, tilt in ((0.0, -146.0, 1.08, 0.0), (-36.0, -138.0, 0.94, -0.06), (36.0, -138.0, 0.94, 0.06)):
        ct, st = math.cos(tilt), math.sin(tilt)
        tri = []
        for vx, vy in ((0.0, -22.0), (-10.5, 4.0), (10.5, 4.0)):
            rx_v = (vx * ct - vy * st) * scl
            ry_v = (vx * st + vy * ct) * scl
            tri.append(_pt(tx + rx_v, ty + ry_v))
        bd.polygon(tri, fill=body_col)


def _draw_devil_horns_hi(
    bd: Any,
    xform_head: Any,
    body_rgb: Tuple[int, int, int],
) -> None:
    for side in (-1.0, 1.0):
        outer = _sample_cubic_pts((14.0, -289.0), (22.0, -298.0), (28.0, -308.0), (28.0, -322.0), 10)
        inner = _sample_cubic_pts((28.0, -322.0), (36.0, -308.0), (39.0, -292.0), (31.0, -274.0), 10)
        horn_pts = [xform_head(x * side, y) for x, y in (outer + inner[1:])]
        bd.polygon(horn_pts, fill=(*body_rgb, 255))


def _draw_devil_face_hi(
    bd: Any,
    xform_head: Any,
    emotion: str,
    eye_off: float,
    sc: float,
    is_talking: bool,
    local_frame: int,
    pose: str = "idle",
) -> None:
    ox = eye_off * 0.65
    lx = -13.0 + ox
    rx = 13.0 + ox
    mx = ox * 0.72
    is_scaring = pose in ("devil_scare", "devil_threat")
    eye_r = (6.4 if is_scaring else 5.6) * sc
    dark = (7, 8, 12, 255)

    for ex in (lx, rx):
        px, py = xform_head(ex, -262.0)
        bd.ellipse((px - eye_r, py - eye_r, px + eye_r, py + eye_r), fill=dark)

    brow_drop = 4.0 if is_scaring else (math.sin(local_frame * 0.45) * 2.2 if pose == "devil_taunt" else 0.0)
    _draw_thick_round_segment(bd, xform_head(lx - 10.0, -278.0 + brow_drop * 0.3), xform_head(lx + 7.0, -269.0 + brow_drop), max(1.8, 4.6 * sc), dark)
    _draw_thick_round_segment(bd, xform_head(rx + 10.0, -278.0 + brow_drop * 0.3), xform_head(rx - 7.0, -269.0 + brow_drop), max(1.8, 4.6 * sc), dark)

    if is_scaring or (is_talking and math.sin(local_frame * 0.45) > 0.15) or emotion == "angry":
        open_amt = 7.0 if is_scaring else (4.5 + abs(math.sin(local_frame * 0.45)) * 4.0)
        lower = _sample_quad_pts((mx - 15.0, -248.0), (mx, -234.0 + open_amt), (mx + 15.0, -244.0), 10)
        upper = _sample_quad_pts((mx + 15.0, -244.0), (mx, -241.0), (mx - 15.0, -248.0), 10)
        grin = [xform_head(x, y) for x, y in (lower + upper[1:])]
        bd.polygon(grin, fill=dark)
    else:
        sm_pts = [xform_head(x, y) for x, y in _sample_quad_pts((mx - 14.0, -248.0), (mx - 2.0, -236.0), (mx + 14.0, -243.0), 12)]
        _draw_thick_round_polyline(bd, sm_pts, max(1.8, 4.6 * sc), dark)


def _render_figure_sprite(
    fig: Dict[str, Any],
    partner_bias_x: float,
    scale: float,
    local_frame: int,
    slide_opacity: float,
    is_talking: bool = False,
    facing: int = 1,
    eyes_closed: bool = False,
    camera: str = "normal",
    geo_override: Optional[Dict[str, Any]] = None,
    accent_rgb: Tuple[int, int, int] = ACCENT_RGB,
    color_override_rgb: Optional[Tuple[int, int, int]] = None,
):
    from PIL import Image, ImageDraw, ImageFilter

    pose = str(fig.get("pose") or "idle")
    emotion = sanitize_emotion(fig.get("emotion"), pose)
    accessory = str(fig.get("accessory") or "plain")
    fx = sanitize_figure_fx(fig.get("fx"))
    # Hoofdpersoon ('a') is geel (#F4E34A) of paars (#A855F7 bij duivel/horror), alle andere poppetjes ('b') zijn ALTIJD wit (#FFFFFF)
    is_main = fig.get("who") != "b"
    is_girl = fig.get("gender") == "girl"
    is_girl_back_view = is_girl and pose == "turn_away"
    is_girl_side_view = is_girl and (not is_girl_back_view) and pose in _GIRL_SIDE_VIEW_POSES
    is_devil = is_main and (accessory == "devil" or pose in ("devil_scare", "devil_taunt", "devil_threat") or accent_rgb == DEVIL_PURPLE_RGB)
    body_rgb = color_override_rgb if color_override_rgb is not None else ((255, 255, 255) if not is_main else (DEVIL_PURPLE_RGB if is_devil else accent_rgb))
    body_rgba = (*body_rgb, 255)
    geo = geo_override if geo_override is not None else get_pose_geometry(pose, local_frame)
    pad_l, pad_r, pad_t, pad_b = 240.0, 240.0, 360.0, 60.0
    out_w = int(round((pad_l + pad_r) * scale))
    out_h = int(round((pad_t + pad_b) * scale))
    ss = 2
    hi_w, hi_h = out_w * ss, out_h * ss
    sc = scale * ss
    ox = pad_l * sc
    oy = pad_t * sc

    def to_px(lx: float, ly: float) -> Tuple[float, float]:
        return ox + lx * sc, oy + ly * sc

    hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    d = ImageDraw.Draw(hi)

    if camera == "overhead":
        # True bird's-eye top-down silhouette looking straight down at crown + shoulders
        body_hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
        bd = ImageDraw.Draw(body_hi)
        cx, cy = to_px(0.0, -145.0)
        bob = math.sin(local_frame * 0.12) * 3.0 * sc
        sh_rx, sh_ry = 98.0 * sc, 64.0 * sc
        d.ellipse((cx - sh_rx * 1.15, cy - sh_ry * 1.15, cx + sh_rx * 1.15, cy + sh_ry * 1.15), fill=(*body_rgb, 26))
        if is_devil:
            sway_d = math.sin(local_frame * 0.14) * 8.0 * sc
            tail_pts = [
                (cx + x * sc, cy + y * sc + bob)
                for x, y in _sample_quad_pts((-2.0, 22.0), (-24.0, 52.0 + sway_d / sc), (-44.0, 72.0 + sway_d / sc), 10)
            ]
            _draw_thick_round_polyline(bd, tail_pts, max(2.0, 7.0 * sc), (*body_rgb, 255))
            bd.polygon([(cx - 52.0 * sc, cy + 80.0 * sc + sway_d), (cx - 34.0 * sc, cy + 68.0 * sc + sway_d), (cx - 42.0 * sc, cy + 60.0 * sc + sway_d)], fill=(*body_rgb, 255))
        if is_girl:
            bd.ellipse((cx - 48.0 * sc, cy - 36.0 * sc + bob, cx + 48.0 * sc, cy + 36.0 * sc + bob), fill=(*body_rgb, 210))
        # Subtle shoulder ellipse
        bd.ellipse((cx - 58.0 * sc, cy - 28.0 * sc + bob, cx + 58.0 * sc, cy + 28.0 * sc + bob), fill=body_rgba)
        # Stop arm extending forward if pose == stop_hand
        if pose == "stop_hand":
            _draw_thick_round_segment(bd, (cx + 42.0 * sc, cy - 4.0 * sc), (cx + 78.0 * sc, cy - 52.0 * sc), 16.0 * sc, body_rgba)
        if accessory == "yellow_scarf":
            sway = math.sin(local_frame * 0.16) * 5.0 * sc
            sr = 42.0 * sc
            bd.ellipse((cx - sr, cy - sr + bob, cx + sr, cy + sr + bob), outline=(*ACCENT_RGB, 255), width=max(2, int(round(10.0 * sc))))
            bd.polygon([(cx - 24 * sc, cy + 16 * sc + bob), (cx - 56 * sc, cy + 48 * sc + bob + sway), (cx - 40 * sc, cy + 54 * sc + bob + sway), (cx - 12 * sc, cy + 22 * sc + bob)], fill=(*ACCENT_RGB, 255))
        if is_girl:
            hair_sway = math.sin(local_frame * 0.12) * 3.0
            oh_pts = [(cx + x * sc, cy + y * sc + bob) for x, y in _sample_quad_pts((-26.0, -12.0), (-56.0, -2.0), (-62.0, 30.0 + hair_sway), 8)]
            oh_pts.extend((cx + x * sc, cy + y * sc + bob) for x, y in _sample_quad_pts((-62.0, 30.0 + hair_sway), (-48.0, 22.0 + hair_sway), (-42.0, 16.0 + hair_sway), 5)[1:])
            oh_pts.extend((cx + x * sc, cy + y * sc + bob) for x, y in _sample_quad_pts((-42.0, 16.0 + hair_sway), (-40.0, 28.0 + hair_sway), (-42.0, 38.0 + hair_sway), 5)[1:])
            oh_pts.extend((cx + x * sc, cy + y * sc + bob) for x, y in _sample_quad_pts((-42.0, 38.0 + hair_sway), (-28.0, 20.0 + hair_sway), (-24.0, 6.0), 6)[1:])
            bd.polygon(oh_pts, fill=body_rgba)
            _draw_thick_round_polyline(bd, oh_pts + [oh_pts[0]], max(1.5, 3.0 * sc), (0, 0, 0, 0))
        # Head crown on top
        hr = 38.0 * sc
        bd.ellipse((cx - hr, cy - hr + bob, cx + hr, cy + hr + bob), fill=body_rgba)
        if is_devil:
            for side in (-1.0, 1.0):
                outer_oh = _sample_quad_pts((side * 16.0, -24.0), (side * 30.0, -34.0), (side * 32.0, -52.0), 8)
                inner_oh = _sample_quad_pts((side * 32.0, -52.0), (side * 38.0, -32.0), (side * 28.0, -10.0), 8)
                hpts = [(cx + hx_o * sc, cy + hy_o * sc + bob) for hx_o, hy_o in (outer_oh + inner_oh[1:])]
                bd.polygon(hpts, fill=(*body_rgb, 255))
        bd.ellipse((cx - 14.0 * sc, cy - 18.0 * sc + bob, cx + 14.0 * sc, cy + 6.0 * sc + bob), fill=(*body_rgb, 45))
        body_1x = body_hi.resize((out_w, out_h), Image.Resampling.LANCZOS)
        shadow_1x = hi.resize((out_w, out_h), Image.Resampling.LANCZOS)
        combined = Image.alpha_composite(shadow_1x, body_1x)
        if slide_opacity < 0.999:
            combined.putalpha(combined.getchannel("A").point(lambda p: int(p * slide_opacity)))
        return combined, int(round(pad_l * scale)), int(round(pad_t * scale))

    if is_devil:
        ex, ey = to_px(8.0, 2.0)
        rx, ry = 76.0 * sc, 10.0 * sc
        d.ellipse((ex - rx, ey - ry, ex + rx, ey + ry), fill=(*body_rgb, 56))
    else:
        ex, ey = to_px(0.0, 2.0)
        rx, ry = 58.0 * sc, 8.0 * sc
        d.ellipse((ex - rx, ey - ry, ex + rx, ey + ry), fill=(*body_rgb, 24))

    body_hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(body_hi)

    torso_dx = geo["torsoDx"]
    torso_dy = geo["torsoDy"]
    torso_rot = 0.0 if is_girl_back_view else geo["torsoRotate"]
    torso_rad = math.radians(torso_rot)
    cos_t = math.cos(torso_rad)
    sin_t = math.sin(torso_rad)

    def draw_articulated_leg(hip_off_x: float, foot_x: float, foot_y: float, side: str) -> None:
        hip_x = torso_dx + hip_off_x * cos_t
        hip_y = -114.0 + torso_dy + hip_off_x * sin_t
        dx_l = foot_x - hip_x
        dy_l = foot_y - hip_y
        dist = math.hypot(dx_l, dy_l) or 1.0
        max_len = 116.0
        if dist > max_len:
            dx_l = (dx_l / dist) * max_len
            dy_l = (dy_l / dist) * max_len
            dist = max_len
        clamped_fx = hip_x + dx_l
        clamped_fy = hip_y + dy_l
        half_leg = 53.0
        raw_bend = math.sqrt(max(0.0, half_leg * half_leg - (dist * 0.5) * (dist * 0.5)))
        is_walking_forward = (
            pose in ("walk_toward", "climb_stairs")
            or (pose == "walk_and_punch" and dist < 101.0 and abs(clamped_fx) < 32.0)
        )
        is_walking_back = pose == "walk_away"
        bend_factor = 0.55 if pose in ("sit_think", "cower_small", "fall_shock") else 0.42
        bend_amt = min(24.0, raw_bend * bend_factor)
        bend_dir = -1.0 if is_walking_forward else (1.0 if is_walking_back else (1.0 if side == "left" else -1.0))
        nx_l = -dy_l / dist
        ny_l = dx_l / dist
        knee_x = (hip_x + clamped_fx) * 0.5 + nx_l * bend_amt * bend_dir
        knee_y = (hip_y + clamped_fy) * 0.5 + ny_l * bend_amt * bend_dir
        if pose == "beg":
            kneel_mix = _clamp01((hip_y + 105.0) / 38.0)
            knee_x = _lerp(knee_x, hip_x + 26.0, kneel_mix)
            knee_y = _lerp(knee_y, -11.0, kneel_mix)
        _draw_thick_round_polyline(
            bd,
            [to_px(hip_x, hip_y), to_px(knee_x, knee_y), to_px(clamped_fx, clamped_fy)],
            (18.5 if is_girl else 21.0) * sc,
            body_rgba,
        )

    def draw_straight_leg(lx_s: float, top_y: float, bot_y: float) -> None:
        _draw_thick_round_polyline(bd, [to_px(lx_s, top_y), to_px(lx_s, bot_y)], 17.5 * sc, body_rgba)

    lx2, ly2 = geo["leftLeg"][2], geo["leftLeg"][3]
    rx2, ry2 = geo["rightLeg"][2], geo["rightLeg"][3]
    girl_stand_side = pose != "beg" and is_girl_side_view and abs(lx2 - rx2) < 24.0 and ly2 > -22.0 and ry2 > -22.0
    girl_stand_front = pose != "beg" and is_girl and (not is_girl_side_view) and (is_girl_back_view or (abs(lx2) <= 22.0 and abs(rx2) <= 22.0 and ly2 > -22.0 and ry2 > -22.0))
    girl_leg_off = (2.5 if girl_stand_side else 6.0) if is_girl_side_view else 12.5
    if girl_stand_front:
        draw_straight_leg(torso_dx - 13.0, -108.0 + torso_dy, -11.0)
        draw_straight_leg(torso_dx + 13.0, -108.0 + torso_dy, -11.0)
    elif girl_stand_side:
        draw_straight_leg(torso_dx - 2.5, -108.0 + torso_dy, -11.0)
        draw_straight_leg(torso_dx + 2.5, -108.0 + torso_dy, -11.0)
    else:
        draw_articulated_leg(-girl_leg_off if is_girl else -13.0, lx2, ly2, "left")
        draw_articulated_leg(girl_leg_off if is_girl else 13.0, rx2, ry2, "right")

    def xform_torso(lx: float, ly: float) -> Tuple[float, float]:
        rx_pt, ry_pt = _rotate_pt(lx, ly, 0.0, -114.0, torso_rot)
        return to_px(rx_pt + torso_dx, ry_pt + torso_dy)

    def draw_rounded_capsule(x0: float, y0: float, tw: float, th: float, rad: float) -> None:
        pts_c: List[Tuple[float, float]] = []
        for ccx, ccy, a0, a1 in (
            (x0 + tw - rad, y0 + rad, -90, 0),
            (x0 + tw - rad, y0 + th - rad, 0, 90),
            (x0 + rad, y0 + th - rad, 90, 180),
            (x0 + rad, y0 + rad, 180, 270),
        ):
            for s in range(7):
                ang = math.radians(a0 + (a1 - a0) * (s / 6.0))
                pts_c.append(xform_torso(ccx + math.cos(ang) * rad, ccy + math.sin(ang) * rad))
        bd.polygon(pts_c, fill=body_rgba)

    arm_w = 15.5 if is_girl else 17.0
    eye_off = geo["eyeOffsetX"] if geo["eyeOffsetX"] is not None else partner_bias_x
    girl_facing_dir = -1 if (is_girl_side_view and eye_off < -3.5) else 1

    def draw_forearm_edges(arm: Tuple[float, ...], t_start: float, edge_w: float = 2.6) -> None:
        ax1, ay1, ax2, ay2, ax3, ay3 = arm
        r = arm_w / 2.0 + edge_w * 0.45
        upper_pts: List[Tuple[float, float]] = []
        lower_pts: List[Tuple[float, float]] = []
        steps = 14
        for i in range(steps + 1):
            t = t_start + (1.0 - t_start) * (i / steps)
            mt = 1.0 - t
            qx = mt * mt * ax1 + 2.0 * mt * t * ax2 + t * t * ax3
            qy = mt * mt * ay1 + 2.0 * mt * t * ay2 + t * t * ay3
            dx = 2.0 * mt * (ax2 - ax1) + 2.0 * t * (ax3 - ax2)
            dy = 2.0 * mt * (ay2 - ay1) + 2.0 * t * (ay3 - ay2)
            ln = math.hypot(dx, dy) or 1.0
            nx, ny = -dy / ln, dx / ln
            upper_pts.append(xform_torso(qx + nx * r, qy + ny * r))
            lower_pts.append(xform_torso(qx - nx * r, qy - ny * r))
        # Smooth rounded capsule tip (stickmen have NO hands)
        dx_e = 2.0 * (ax3 - ax2)
        dy_e = 2.0 * (ay3 - ay2)
        ln_e = math.hypot(dx_e, dy_e) or 1.0
        tx_e, ty_e = dx_e / ln_e, dy_e / ln_e
        nx_e, ny_e = -ty_e, tx_e
        cap_pts: List[Tuple[float, float]] = []
        for s in range(1, 8):
            ang = (s / 8.0) * math.pi
            cx_d = math.cos(ang) * nx_e + math.sin(ang) * tx_e
            cy_d = math.cos(ang) * ny_e + math.sin(ang) * ty_e
            cap_pts.append(xform_torso(ax3 + cx_d * r, ay3 + cy_d * r))
        contour = upper_pts + cap_pts + list(reversed(lower_pts))
        _draw_thick_round_polyline(bd, contour, edge_w * sc, (7, 8, 12, 255))

    def draw_smooth_arm(arm: Tuple[float, ...], outline_forearm: bool, t_start: float = 0.42) -> None:
        ax1, ay1, ax2, ay2, ax3, ay3 = arm
        full_pts = [xform_torso(x, y) for x, y in _sample_quad_pts((ax1, ay1), (ax2, ay2), (ax3, ay3), 16)]
        _draw_thick_round_polyline(bd, full_pts, arm_w * sc, body_rgba)
        if outline_forearm:
            draw_forearm_edges(arm, t_start)

    def draw_outlined_girl_arm(arm: Tuple[float, ...]) -> None:
        pts_a = [xform_torso(x, y) for x, y in _sample_quad_pts((arm[0], arm[1]), (arm[2], arm[3]), (arm[4], arm[5]), 16)]
        _draw_thick_round_polyline(bd, pts_a, (arm_w + 5.4) * sc, (0, 0, 0, 0))
        draw_smooth_arm(arm, False)

    hand_in_front = (not is_girl_back_view) and pose in ("think", "facepalm", "whisper", "gossip_whisper", "salute", "wear_mask")
    if is_girl:
        if is_girl_side_view and not bool(geo["outlineLeftArm"]):
            far_arm = (
                4.0 * girl_facing_dir,
                -197.0,
                geo["leftArm"][2] * 0.5 + 8.0 * girl_facing_dir,
                geo["leftArm"][3],
                geo["leftArm"][4] * 0.72,
                geo["leftArm"][5],
            )
            draw_smooth_arm(far_arm, False)
        _draw_girl_dress_hi(bd, xform_torso, body_rgba, sc, is_girl_side_view, girl_facing_dir, is_girl_back_view)
        if is_girl_side_view:
            if bool(geo["outlineLeftArm"]):
                draw_outlined_girl_arm(geo["leftArm"])
            side_neutral_hang = abs(geo["rightArm"][4]) < 46.0 and geo["rightArm"][5] > -135.0 and pose not in ("walk_toward", "walk_away")
            if side_neutral_hang:
                near_arm = (-1.5 * girl_facing_dir, -201.0, -6.5 * girl_facing_dir, -162.0, 2.5 * girl_facing_dir, -124.0)
            else:
                shift_sx = (4.0 if abs(geo["rightArm"][4] - geo["rightArm"][0]) > 46.0 else 2.0) * girl_facing_dir
                shift_ex = geo["rightArm"][2] * (0.82 if pose in ("hug", "point", "punch", "door_slam", "open_door", "beg") else 0.38)
                shift_hx = geo["rightArm"][4] * (0.48 if pose in ("walk_toward", "walk_away", "walk_and_punch") else 1.0)
                near_arm = (shift_sx, -197.0, shift_ex, geo["rightArm"][3], shift_hx, geo["rightArm"][5])
            if not hand_in_front:
                draw_outlined_girl_arm(near_arm)
            else:
                draw_smooth_arm(near_arm, False)
        else:
            neutral_l = is_girl_back_view or (abs(geo["leftArm"][4]) < 48.0 and geo["leftArm"][5] > -132.0)
            neutral_r = is_girl_back_view or (abs(geo["rightArm"][4]) < 48.0 and geo["rightArm"][5] > -132.0)
            front_left = (-27.0, -201.0, -35.5, -160.0, -40.0, -120.0) if neutral_l else (
                -26.0,
                -199.0,
                geo["leftArm"][2] - 2.0 if geo["leftArm"][2] < -20.0 else geo["leftArm"][2],
                geo["leftArm"][3],
                geo["leftArm"][4],
                geo["leftArm"][5],
            )
            front_right = (27.0, -201.0, 35.5, -160.0, 40.0, -120.0) if neutral_r else (
                26.0,
                -199.0,
                geo["rightArm"][2] + 2.0 if geo["rightArm"][2] > 20.0 else geo["rightArm"][2],
                geo["rightArm"][3],
                geo["rightArm"][4],
                geo["rightArm"][5],
            )
            draw_outlined_girl_arm(front_left)
            if not hand_in_front:
                draw_outlined_girl_arm(front_right)
            else:
                draw_smooth_arm(front_right, False)
    else:
        # Clean floating head for devil (matching reference pictogram), smooth neck otherwise
        if not is_devil:
            draw_rounded_capsule(-9.0, -232.0, 18.0, 26.0, 9.0)
        # Romp (klassieke stickman voor jongen / neutraal)
        draw_rounded_capsule(-29.0, -214.0, 58.0, 106.0, 28.0)
        if is_devil:
            _draw_devil_tail_hi(bd, xform_torso, sc, local_frame, body_rgb, pose=pose)
        draw_smooth_arm(geo["leftArm"], bool(geo["outlineLeftArm"]))
        draw_smooth_arm(geo["rightArm"], False if hand_in_front else bool(geo["outlineRightArm"]))
        if is_devil:
            gx, gy = geo["rightArm"][4], geo["rightArm"][5]
            _draw_devil_trident_hi(bd, xform_torso, gx, gy, sc, local_frame, body_rgb, pose=pose)
            hx_grip, hy_grip = xform_torso(gx, gy)
            gr_grip = 10.5 * sc
            bd.ellipse((hx_grip - gr_grip, hy_grip - gr_grip, hx_grip + gr_grip, hy_grip + gr_grip), fill=body_rgba)
    # Stickmen hebben GEEN handen: nooit aparte handvormen tekenen
    if accessory == "yellow_scarf":
        _draw_yellow_scarf_hi(bd, xform_torso, sc, local_frame)
    elif is_devil and is_girl:
        _draw_devil_tail_hi(bd, xform_torso, sc, local_frame, body_rgb, pose=pose)

    hdx, hdy = geo["headDx"], geo["headDy"]
    hrot = 0.0 if is_girl_back_view else geo["headRotate"]

    def xform_head(lx: float, ly: float) -> Tuple[float, float]:
        hrx, hry = _rotate_pt(lx, ly, 0.0, -254.0, hrot)
        return xform_torso(hrx + hdx, hry + hdy)

    if is_girl and not is_girl_back_view:
        _draw_girl_ponytail_hi(bd, xform_head, body_rgba, sc, local_frame, is_girl_side_view, girl_facing_dir, False)

    if is_devil:
        _draw_devil_horns_hi(bd, xform_head, body_rgb)

    hx, hy = xform_head(0.0, -262.0)
    hr = 37.0 * sc
    bd.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=body_rgba)

    if is_girl_back_view:
        _draw_girl_ponytail_hi(bd, xform_head, body_rgba, sc, local_frame, False, 1, True)
    elif is_devil and pose != "wear_mask":
        _draw_devil_face_hi(bd, xform_head, emotion, eye_off, sc, is_talking=is_talking, local_frame=local_frame, pose=pose)
    else:
        _draw_facial_features(
            bd,
            xform_head,
            emotion,
            eye_off,
            sc,
            is_talking=is_talking,
            local_frame=local_frame,
            eyes_closed=eyes_closed or bool(geo.get("eyesClosed")),
        )

    if pose == "wear_mask":
        def xform_mask(mx: float, my: float) -> Tuple[float, float]:
            mrx, mry = _rotate_pt(mx, my, 0.0, 0.0, hrot * 0.6)
            return xform_torso(hdx + 18.0 + mrx, -260.0 + hdy + mry)

        mask_pts = [xform_mask(math.cos(a) * 26.0, math.sin(a) * 30.0) for a in [i * math.pi * 2.0 / 28.0 for i in range(29)]]
        bd.polygon(mask_pts, fill=(255, 255, 255, 255))
        _draw_thick_round_polyline(bd, mask_pts, 4.0 * sc, (*accent_rgb, 255))
        for ex_m in (-8.0, 8.0):
            epx, epy = xform_mask(ex_m, -7.0)
            er_m = 3.2 * sc
            bd.ellipse((epx - er_m, epy - er_m, epx + er_m, epy + er_m), fill=(7, 8, 12, 255))
        sm_pts = [xform_mask(x, y) for x, y in _sample_quad_pts((-12.0, 6.0), (0.0, 20.0), (12.0, 6.0), 10)]
        _draw_thick_round_polyline(bd, sm_pts, 3.0 * sc, (7, 8, 12, 255))

    if hand_in_front and geo["outlineRightArm"]:
        ax1, ay1, ax2, ay2, ax3, ay3 = geo["rightArm"]
        chin_pts: List[Tuple[float, float]] = []
        t_start = 0.52
        for i in range(13):
            t = t_start + (1.0 - t_start) * (i / 12.0)
            mt = 1.0 - t
            qx = mt * mt * ax1 + 2.0 * mt * t * ax2 + t * t * ax3
            qy = mt * mt * ay1 + 2.0 * mt * t * ay2 + t * t * ay3
            chin_pts.append(xform_torso(qx, qy))
        _draw_thick_round_polyline(bd, chin_pts, arm_w * sc, body_rgba)
        draw_forearm_edges(geo["rightArm"], 0.54)

    _draw_figure_fx_hi(bd, fx, xform_head, sc, local_frame, accent_rgb=accent_rgb)

    body_1x = body_hi.resize((out_w, out_h), Image.Resampling.LANCZOS)
    shadow_1x = hi.resize((out_w, out_h), Image.Resampling.LANCZOS)

    # 2-layer crisp outer neon-bloom halo glow so silhouettes radiate off pure black
    outer_r = max(6, round(15.0 * scale))
    inner_r = max(2, round(5.5 * scale))
    outer_op = 0.34 if is_devil else (0.28 if is_main else 0.24)
    inner_op = 0.62 if is_devil else (0.54 if is_main else 0.50)

    a_src = body_1x.getchannel("A")
    outer_mask = a_src.filter(ImageFilter.GaussianBlur(radius=outer_r))
    outer_img = Image.new("RGBA", (out_w, out_h), (*body_rgb, 0))
    outer_img.putalpha(outer_mask.point(lambda p: int(p * outer_op)))

    inner_mask = a_src.filter(ImageFilter.GaussianBlur(radius=inner_r))
    inner_img = Image.new("RGBA", (out_w, out_h), (*body_rgb, 0))
    inner_img.putalpha(inner_mask.point(lambda p: int(p * inner_op)))

    combined = Image.alpha_composite(shadow_1x, outer_img)
    combined = Image.alpha_composite(combined, inner_img)
    combined = Image.alpha_composite(combined, body_1x)

    if facing == -1:
        combined = combined.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    if slide_opacity < 0.999:
        ca = combined.getchannel("A").point(lambda p: int(p * slide_opacity))
        combined.putalpha(ca)

    anchor_x = int(round(pad_l * scale))
    anchor_y = int(round(pad_t * scale))
    return combined, anchor_x, anchor_y


_NEGATION_CROSS_WORD_RE = re.compile(r"^(?:don't|dont|not|never|won't|wont|can't|cant|no|niet|nooit|geen)$", re.I)
_NEGATION_CROSS_PRIORITY = {
    "don't": 5, "dont": 5, "not": 5, "niet": 5,
    "never": 4, "nooit": 4,
    "won't": 3, "wont": 3, "can't": 3, "cant": 3,
    "no": 2, "geen": 2,
}
_NEG_SPEAKER_PREFIX_RE = re.compile(
    r"^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab]|her|him|they|them|someone|partner)\s*:\s*",
    re.I,
)


def _clean_neg_token(raw: str) -> str:
    s = str(raw or "").lower().replace("’", "'")
    return re.sub(r"^[^a-z0-9'à-ÿ]+|[^a-z0-9'à-ÿ]+$", "", s)


def compute_negation_cross_plan(
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    whisper_words: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    if not beats:
        return []
    max_crosses = 2 if len(beats) <= 9 else 3
    min_gap_beats = 3
    cues: List[Dict[str, Any]] = []
    last_idx = -999
    cur_t = 0.0
    for i, beat in enumerate(beats):
        dur = max(0.5, float(beat_durations[i]) if i < len(beat_durations) else 2.0)
        b_start, b_end = cur_t, cur_t + dur
        cur_t += dur
        if len(cues) >= max_crosses or (i - last_idx) < min_gap_beats:
            continue

        hit_word = ""
        hit_sec: Optional[float] = None
        if whisper_words:
            best_prio = -1
            for wd in whisper_words:
                if not isinstance(wd, dict):
                    continue
                st = float(wd.get("start") or -1.0)
                if st < b_start - 0.04 or st >= b_end - 0.08:
                    continue
                norm = _clean_neg_token(str(wd.get("word") or ""))
                if _NEGATION_CROSS_WORD_RE.match(norm):
                    prio = _NEGATION_CROSS_PRIORITY.get(norm, 1)
                    if prio > best_prio:
                        best_prio = prio
                        hit_word = norm
                        hit_sec = max(b_start + 0.04, st)

        if hit_sec is None:
            spoken = _NEG_SPEAKER_PREFIX_RE.sub("", str(beat.get("say") or "")).strip()
            toks = [t for t in spoken.split() if t]
            best_idx = -1
            best_prio = -1
            for ti, tok in enumerate(toks):
                norm = _clean_neg_token(tok)
                if _NEGATION_CROSS_WORD_RE.match(norm):
                    prio = _NEGATION_CROSS_PRIORITY.get(norm, 1)
                    if prio > best_prio:
                        best_prio = prio
                        best_idx = ti
                        hit_word = norm
            if best_idx >= 0 and toks:
                frac = max(0.0, min(0.75, best_idx / max(1, len(toks))))
                hit_sec = b_start + max(0.09, dur * frac)

        if hit_sec is not None:
            start_s = min(b_end - 0.35, max(b_start + 0.08, hit_sec))
            end_s = min(b_end - 0.04, start_s + 1.15)
            if end_s > start_s + 0.24:
                cues.append({"beat_index": i, "word": hit_word, "start_sec": round(start_s, 3), "end_sec": round(end_s, 3)})
                last_idx = i
    return cues


def evaluate_negation_cross_state(cues: List[Dict[str, Any]], current_sec: float) -> Dict[str, Any]:
    cue = next((c for c in cues if c["start_sec"] <= current_sec <= c["end_sec"]), None)
    if cue is None:
        return {"visible": False, "stroke1": 0.0, "stroke2": 0.0, "scale": 1.0, "opacity": 0.0}
    elapsed = current_sec - cue["start_sec"]
    total = max(0.24, cue["end_sec"] - cue["start_sec"])
    remaining = cue["end_sec"] - current_sec

    s1 = _ease_out_cubic(max(0.0, min(1.0, elapsed / 0.20)))
    s2 = _ease_out_cubic(max(0.0, min(1.0, (elapsed - 0.09) / 0.22)))
    enter_t = _ease_out_cubic(max(0.0, min(1.0, elapsed / 0.28)))
    scale = 0.86 + enter_t * 0.14
    if 0.12 < elapsed < 0.34:
        scale += math.sin(((elapsed - 0.12) / 0.22) * math.pi) * 0.08
    opacity = min(1.0, _ease_out_cubic(max(0.0, min(1.0, elapsed / 0.12))))
    fade_out_dur = min(0.26, total * 0.32)
    if remaining < fade_out_dur:
        out_t = max(0.0, remaining / fade_out_dur)
        opacity *= _ease_out_cubic(out_t)
        scale *= 0.94 + 0.06 * out_t
    return {"visible": opacity > 0.02, "stroke1": s1, "stroke2": s2, "scale": scale, "opacity": opacity}


def _extract_chat_thread_for_phone_beat(
    beat: Dict[str, Any],
    scroller_x: float,
    width: int,
    height: int,
    is_vertical: bool,
    next_beat: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    say = str(beat.get("say") or "").strip()
    is_nl_chat = bool(
        re.search(r"\b(een|je|jij|app[- ]?gesprek|appje|stuur|wacht|rustig|geen|reactie|bericht|telefoon|morgen|afspreken)\b", say, re.I)
    )
    contrast_tone = str(beat.get("contrastTone") or "none")
    raw_bubbles = beat.get("speechBubbles")
    explicit_bubbles = [
        sb for sb in (raw_bubbles if isinstance(raw_bubbles, list) else [])
        if isinstance(sb, dict) and sb.get("style") != "check" and str(sb.get("text") or "").strip()
    ]
    next_say = str((next_beat or {}).get("say") or "")
    next_quotes = [m.strip() for m in re.findall(r'["“\'«]([^"”\'»]{3,46})["”\'»]', next_say) if m.strip()] if next_beat else []
    next_sb = ((next_beat or {}).get("speechBubbles") or [{}])[0] if isinstance((next_beat or {}).get("speechBubbles"), list) and (next_beat or {}).get("speechBubbles") else {}
    next_first_bubble = str(next_sb.get("text") or "").strip()
    messages: List[Dict[str, str]] = []
    if explicit_bubbles:
        for sb in explicit_bubbles[:3]:
            messages.append({
                "who": "b" if sb.get("who") == "b" else "a",
                "text": str(sb.get("text") or "").strip()[:42],
            })
        if len(messages) == 1:
            no_reply_cue = contrast_tone == "wrong" or bool(
                re.search(r"\b(no reply|on read|seen|ignore|geen reactie|op gelezen|negeren)\b", say, re.I)
            )
            if no_reply_cue:
                messages.append({
                    "who": "b" if messages[0]["who"] == "a" else "a",
                    "text": ("Gelezen — geen reactie" if is_nl_chat else "Seen — no reply")
                    if messages[0]["who"] == "a"
                    else ("Hallo?? Heb je dit gezien?" if is_nl_chat else "Hello?? Did you see this?"),
                })
    else:
        quotes = [m.strip() for m in re.findall(r'["“\'«]([^"”\'»]{3,46})["”\'»]', say) if m.strip()]
        merged_quotes = quotes or next_quotes or ([next_first_bubble] if next_first_bubble else [])
        if len(merged_quotes) >= 2:
            messages.append({"who": "b", "text": merged_quotes[0][:42]})
            messages.append({"who": "a", "text": merged_quotes[1][:42]})
        elif len(merged_quotes) == 1:
            from_b = (not bool(re.search(r"\b(i\s+text|i\s+defended|they\s+talked)\b", say, re.I))) and bool(
                re.search(r"\b(she|he|they|zij|hij|die persoon|other)\b", say, re.I)
            )
            messages.append({"who": "b" if from_b else "a", "text": merged_quotes[0][:42]})
            if contrast_tone == "wrong":
                messages.append({
                    "who": "a" if from_b else "b",
                    "text": "Gelezen — geen reactie" if is_nl_chat else "Seen — no reply",
                })
        elif contrast_tone == "wrong" or re.search(
            r"\b(double text|spam|over-text|panic|too fast|chasing|no reply|left on read|ignored|te snel|blijf sturen|geen reactie|negeren)\b",
            say,
            re.I,
        ):
            messages = [
                {"who": "a", "text": "Hey??"},
                {"who": "a", "text": "Heb je mijn bericht gezien?" if is_nl_chat else "Did you see my text?"},
                {"who": "a", "text": "Hallo???" if is_nl_chat else "Hello???"},
            ]
        elif contrast_tone == "right" or re.search(
            r"\b(calm|short|wait|brief|space|boundary|rustig|kort|wacht|antwoord|grens|duidelijk)\b",
            say,
            re.I,
        ):
            messages = [
                {"who": "b", "text": "Vanavond nog tijd?" if is_nl_chat else "Free later tonight?"},
                {"who": "a", "text": "Tot 8 bezig. Daarna prima." if is_nl_chat else "Busy till 8. After works."},
            ]
        else:
            messages = [
                {"who": "b", "text": "Hey, hoe gaat het?" if is_nl_chat else "Hey, what are you up to?"},
                {"who": "a", "text": "Net klaar, spreek je zo." if is_nl_chat else "Wrapping up, talk soon."},
            ]

    is_wrong = contrast_tone == "wrong" or (len(messages) >= 2 and all(m["who"] == "a" for m in messages))
    # Geen regie-labels of @HER-tekst als chatkop; alleen 'READ · NO REPLY' bij genegeerde berichten
    status_label = ("GELEZEN · GEEN REACTIE" if is_nl_chat else "READ · NO REPLY") if is_wrong else ""
    contact_label = ""
    has_header = bool(contact_label or status_label)
    is_compact_single = is_vertical and (not has_header) and len(messages) == 1
    card_w = int(round(width * (0.62 if is_compact_single else (0.78 if is_vertical else 0.34))))
    card_h = min(304 if is_vertical else 300, (92 if has_header else (48 if is_compact_single else 48)) + len(messages) * (76 if is_compact_single else 68))
    scroller_on_right = scroller_x > width * 0.55
    if is_vertical:
        card_x = float(round(width * 0.50))
    elif scroller_on_right:
        card_x = max(card_w * 0.5 + 36.0, width * 0.31)
    else:
        card_x = min(width - card_w * 0.5 - 36.0, width * 0.67)
    card_y = float(round(height * (0.325 if is_vertical else 0.49)))
    return {
        "contactLabel": contact_label,
        "statusLabel": status_label,
        "messages": messages,
        "contrastTone": contrast_tone,
        "cardX": card_x,
        "cardY": card_y,
        "cardW": card_w,
        "cardH": card_h,
    }


class FastStageRenderer:
    def __init__(
        self,
        fmt: str,
        beats: List[Dict[str, Any]],
        beat_durations: List[float],
        whisper_words: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        import numpy as np
        from PIL import Image, ImageFont

        self.is_vertical = fmt != "16:9"
        self.width = 1080 if self.is_vertical else 1920
        self.height = 1920 if self.is_vertical else 1080
        self.floor_y = 1316 if self.is_vertical else 830
        self.items = build_timeline_ranges(beats, beat_durations)
        self.negation_cues = compute_negation_cross_plan(beats, beat_durations, whisper_words=whisper_words)

        font_path = _find_bold_font_path()
        self._font_path = font_path
        self._font_cache: Dict[int, Any] = {}
        self._noir_bg_cache: Dict[Tuple[str, Tuple[int, int, int], bool], Any] = {}
        self._illustrated_cache: Dict[str, Any] = {}
        self._unspoken_asset_dir: Optional[Path] = find_unspoken_asset_dir()
        self._ImageFont = ImageFont
        self._resolved_noir_rooms: List[Optional[str]] = []
        seq_prev: Optional[str] = None
        total_items = len(self.items)
        for idx_it, it in enumerate(self.items):
            b_it = it.get("beat") or {}
            rs_it = str(b_it.get("roomSetting") or "none")
            if rs_it in LEGACY_ANIMATED_ROOMS:
                self._resolved_noir_rooms.append(None)
                continue
            resolved = pick_noir_room_for_beat(
                room_setting=rs_it,
                scenic_action=str(b_it.get("scenicAction") or "none"),
                poses=[sanitize_pose(f.get("pose")) for f in (b_it.get("figures") or [])],
                say=str(b_it.get("say") or ""),
                beat_index=idx_it,
                prev_room=seq_prev,
                total_beats=total_items,
            )
            self._resolved_noir_rooms.append(resolved)
            seq_prev = resolved

        w, h = self.width, self.height
        yy, xx = np.mgrid[0:h, 0:w]
        bg = np.empty((h, w, 3), dtype=np.float32)
        bg[..., 0] = BG_RGB[0]
        bg[..., 1] = BG_RGB[1]
        bg[..., 2] = BG_RGB[2]

        # Subtle monochrome architectural square grid (zero blue/red/green leak, strict 3-color compliant)
        grid_step = 72 if self.is_vertical else 80
        gx_off = int(round((w % grid_step) * 0.5))
        gy_off = int(round((h % grid_step) * 0.5))
        grid_line = np.float32(11.0)
        for gx in range(gx_off, w, grid_step):
            bg[:, gx : gx + 1, :] = np.minimum(255.0, bg[:, gx : gx + 1, :] + grid_line)
        for gy in range(gy_off, h, grid_step):
            bg[gy : gy + 1, :, :] = np.minimum(255.0, bg[gy : gy + 1, :, :] + grid_line)

        # Whisper-thin centered floor reference line (no muddy yellow fog wash)
        fx0 = int(round(w * 0.08))
        fx1 = int(round(w * 0.92))
        if 0 <= self.floor_y < h - 1 and fx1 > fx0:
            xs = np.linspace(0.0, 1.0, fx1 - fx0, dtype=np.float32)
            fa = np.where(xs < 0.18, xs / 0.18, np.where(xs > 0.82, (1.0 - xs) / 0.18, 1.0)) * 0.12
            bg[self.floor_y : self.floor_y + 2, fx0:fx1, :] = (
                bg[self.floor_y : self.floor_y + 2, fx0:fx1, :] * (1.0 - fa[None, :, None])
                + 255.0 * fa[None, :, None]
            )

        self.bg_u8 = np.clip(bg, 0, 255).astype(np.uint8)

        dx_v = (xx - w * 0.5) / (w * 0.78)
        dy_v = (yy - h * 0.5) / (h * 0.78)
        dist_v = np.sqrt(dx_v * dx_v + dy_v * dy_v)
        vig_dark = np.clip((dist_v - 0.54) / 0.46, 0.0, 1.0) * 0.42
        self.vig_fp = np.round((1.0 - vig_dark) * 256.0).astype(np.uint16)[..., None]

        # Heavy oppressive radial horror-film vignette cached for 'horror' beats
        min_dim = float(min(w, h))
        max_dim = float(max(w, h))
        hdx_v = xx - w * 0.5
        hdy_v = yy - h * 0.48
        hdist = np.sqrt(hdx_v * hdx_v + hdy_v * hdy_v)
        ht = np.clip((hdist - min_dim * 0.24) / max(1.0, max_dim * 0.72 - min_dim * 0.24), 0.0, 1.0)
        horror_dark = np.where(ht < 0.62, (ht / 0.62) * 0.34, 0.34 + ((ht - 0.62) / 0.38) * 0.50)
        self.horror_vig_fp = np.round((1.0 - horror_dark) * 256.0).astype(np.uint16)[..., None]

        tile = np.zeros((64, 64), dtype=np.float32)
        for gx, gy, light in GRAIN_DOTS:
            val = (255.0 * 0.022) if light else (-6.0)
            for dy in range(2):
                for dx in range(2):
                    if gy + dy < 64 and gx + dx < 64:
                        w_sub = 1.0 if (dx == 0 and dy == 0) else 0.35
                        tile[gy + dy, gx + dx] += val * w_sub
        reps_y = (h + 63) // 64
        reps_x = (w + 63) // 64
        grain_full = np.tile(tile, (reps_y, reps_x))[:h, :w]
        self.grain_i16 = np.round(grain_full * (1.0 - vig_dark)).astype(np.int16)[..., None]

        self._settled_beat_cache: Dict[int, Any] = {}
        self._prop_base_cache: Dict[str, Any] = {}
        self._Image = Image

    def _get_font(self, size: int):
        if size not in self._font_cache:
            if self._font_path:
                self._font_cache[size] = self._ImageFont.truetype(self._font_path, size=size)
            else:
                self._font_cache[size] = self._ImageFont.load_default()
        return self._font_cache[size]

    def _alpha_paste_np(self, canvas_u8: Any, sprite_rgba: Any, left: int, top: int) -> None:
        import numpy as np

        sw, sh = sprite_rgba.size
        x0 = max(0, left)
        y0 = max(0, top)
        x1 = min(self.width, left + sw)
        y1 = min(self.height, top + sh)
        if x1 <= x0 or y1 <= y0:
            return

        sx0, sy0 = x0 - left, y0 - top
        sx1, sy1 = sx0 + (x1 - x0), sy0 + (y1 - y0)
        sp = np.asarray(sprite_rgba)[sy0:sy1, sx0:sx1]
        alpha = sp[..., 3:4].astype(np.uint16)
        inv = 255 - alpha
        dst = canvas_u8[y0:y1, x0:x1].astype(np.uint16)
        canvas_u8[y0:y1, x0:x1] = ((dst * inv + sp[..., :3].astype(np.uint16) * alpha + 127) // 255).astype(np.uint8)

    def _get_prop_sprite(self, kind: str, target_scale: float, accent_rgb: Tuple[int, int, int] = ACCENT_RGB):
        from PIL import Image, ImageDraw

        cache_key = f"{kind}_{target_scale:.3f}_{accent_rgb[0]}_{accent_rgb[1]}_{accent_rgb[2]}"
        cached = self._prop_base_cache.get(cache_key)
        if cached is not None:
            return cached

        base_px = 168 if kind in ("like", "subscribe") else 136
        out_size = max(64, int(round(base_px * target_scale)))
        ss = 2
        hi_size = out_size * ss
        sc = target_scale * ss
        ox = hi_size / 2.0
        oy = hi_size / 2.0

        def p(lx: float, ly: float) -> Tuple[float, float]:
            return ox + lx * sc, oy + ly * sc

        hi = Image.new("RGBA", (hi_size, hi_size), (0, 0, 0, 0))
        dr = ImageDraw.Draw(hi)

        # Subtiele warme halo en zachte vulling (geen cirkel achter Like/Subscribe-knop)
        if kind not in ("like", "subscribe"):
            halo_r = 46.0 * sc
            dr.ellipse((ox - halo_r, oy - halo_r, ox + halo_r, oy + halo_r), fill=(*accent_rgb, 18))

        stroke = (*accent_rgb, 255)
        soft_fill = (*accent_rgb, 22)
        sw = 5.5 * sc

        if kind == "lightbulb":
            poly: List[Tuple[float, float]] = [p(-11, 10)]
            poly.extend(p(x, y) for x, y in _sample_cubic_pts((-11, 10), (-11, 2), (-22, -4), (-22, -14), 10))
            for s in range(1, 20):
                ang = math.pi + (s / 20.0) * math.pi
                poly.append(p(math.cos(ang) * 22.0, -14.0 + math.sin(ang) * 22.0))
            poly.extend(p(x, y) for x, y in _sample_cubic_pts((22, -14), (22, -4), (11, 2), (11, 10), 10))
            dr.polygon(poly, fill=soft_fill)
            _draw_thick_round_polyline(dr, poly + [poly[0]], sw, stroke)
            _draw_thick_round_segment(dr, p(-9, 18), p(9, 18), sw, stroke)
            _draw_thick_round_segment(dr, p(-5, 26), p(5, 26), sw, stroke)
            _draw_thick_round_segment(dr, p(0, -43), p(0, -51), sw, stroke)
            _draw_thick_round_segment(dr, p(-29, -29), p(-36, -35), sw, stroke)
            _draw_thick_round_segment(dr, p(29, -29), p(36, -35), sw, stroke)
        elif kind == "question":
            q_pts = [p(x, y) for x, y in _sample_cubic_pts((-14, -20), (-14, -37), (16, -37), (16, -19), 12)]
            q_pts.extend(p(x, y) for x, y in _sample_cubic_pts((16, -19), (16, -7), (0, -3), (0, 9), 10))
            _draw_thick_round_polyline(dr, q_pts, 6.2 * sc, stroke)
            dx, dy = p(0, 24)
            dr.ellipse((dx - 4.4 * sc, dy - 4.4 * sc, dx + 4.4 * sc, dy + 4.4 * sc), fill=stroke)
        elif kind == "exclamation":
            _draw_thick_round_segment(dr, p(0, -31), p(0, 8), 6.2 * sc, stroke)
            dx, dy = p(0, 23)
            dr.ellipse((dx - 4.6 * sc, dy - 4.6 * sc, dx + 4.6 * sc, dy + 4.6 * sc), fill=stroke)
            _draw_thick_round_segment(dr, p(-27, -16), p(-18, -11), 4.8 * sc, stroke)
            _draw_thick_round_segment(dr, p(27, -16), p(18, -11), 4.8 * sc, stroke)
        elif kind == "heart":
            h_pts = [p(x, y) for x, y in _sample_cubic_pts((0, 25), (-26, 7), (-36, -15), (-20, -27), 12)]
            h_pts.extend(p(x, y) for x, y in _sample_cubic_pts((-20, -27), (-9, -34), (0, -22), (0, -16), 8))
            h_pts.extend(p(x, y) for x, y in _sample_cubic_pts((0, -16), (0, -22), (9, -34), (20, -27), 8))
            h_pts.extend(p(x, y) for x, y in _sample_cubic_pts((20, -27), (36, -15), (26, 7), (0, 25), 12))
            dr.polygon(h_pts, fill=(*accent_rgb, 26))
            _draw_thick_round_polyline(dr, h_pts, sw, stroke)
        elif kind == "eye":
            e_top = [p(x, y) for x, y in _sample_quad_pts((-34, 0), (0, -25), (34, 0), 14)]
            e_bot = [p(x, y) for x, y in _sample_quad_pts((34, 0), (0, 25), (-34, 0), 14)]
            e_poly = e_top + e_bot[1:]
            dr.polygon(e_poly, fill=soft_fill)
            _draw_thick_round_polyline(dr, e_poly, sw, stroke)
            iris_pts = [p(math.cos(a) * 11.0, math.sin(a) * 11.0) for a in [i * math.pi * 2 / 24 for i in range(25)]]
            _draw_thick_round_polyline(dr, iris_pts, sw, stroke)
            cx, cy = p(0, 0)
            dr.ellipse((cx - 4.2 * sc, cy - 4.2 * sc, cx + 4.2 * sc, cy + 4.2 * sc), fill=stroke)
        elif kind == "clock":
            r = 28.0 * sc
            dr.ellipse((ox - r, oy - r, ox + r, oy + r), fill=soft_fill)
            c_pts = [p(math.cos(a) * 28.0, math.sin(a) * 28.0) for a in [i * math.pi * 2 / 32 for i in range(33)]]
            _draw_thick_round_polyline(dr, c_pts, sw, stroke)
            _draw_thick_round_segment(dr, p(0, 0), p(0, -16), sw, stroke)
            _draw_thick_round_segment(dr, p(0, 0), p(13, 6), sw, stroke)
        elif kind == "speech":
            sp_pts = [
                p(-27, -22), p(27, -22),
                *[p(x, y) for x, y in _sample_quad_pts((27, -22), (35, -22), (35, -14), 5)],
                p(35, 10),
                *[p(x, y) for x, y in _sample_quad_pts((35, 10), (35, 18), (27, 18), 5)],
                p(-4, 18), p(-18, 30), p(-15, 18), p(-27, 18),
                *[p(x, y) for x, y in _sample_quad_pts((-27, 18), (-35, 18), (-35, 10), 5)],
                p(-35, -14),
                *[p(x, y) for x, y in _sample_quad_pts((-35, -14), (-35, -22), (-27, -22), 5)],
            ]
            dr.polygon(sp_pts, fill=soft_fill)
            _draw_thick_round_polyline(dr, sp_pts, sw, stroke)
            for dx_l in (-13.0, 0.0, 13.0):
                px, py = p(dx_l, -2.0)
                dr.ellipse((px - 3.3 * sc, py - 3.3 * sc, px + 3.3 * sc, py + 3.3 * sc), fill=stroke)
        elif kind == "shield":
            sh_pts = [
                p(0, -31), p(26, -19), p(26, 2),
                *[p(x, y) for x, y in _sample_cubic_pts((26, 2), (26, 18), (12, 28), (0, 33), 8)],
                *[p(x, y) for x, y in _sample_cubic_pts((0, 33), (-12, 28), (-26, 18), (-26, 2), 8)],
                p(-26, -19), p(0, -31),
            ]
            dr.polygon(sh_pts, fill=soft_fill)
            _draw_thick_round_polyline(dr, sh_pts, sw, stroke)
            _draw_thick_round_polyline(dr, [p(-10, 1), p(-2, 9), p(12, -8)], 5.0 * sc, stroke)
        elif kind == "steps":
            _draw_thick_round_polyline(
                dr,
                [p(-28, 22), p(-28, 6), p(-10, 6), p(-10, -10), p(8, -10), p(8, -26), p(28, -26)],
                sw,
                stroke,
            )
            _draw_thick_round_segment(dr, p(-32, 22), p(32, 22), sw, stroke)
            _draw_thick_round_polyline(dr, [p(19, -33), p(28, -26), p(19, -19)], 4.8 * sc, stroke)
        elif kind == "broken_heart":
            bh_pts = [p(x, y) for x, y in _sample_cubic_pts((0, 26), (-26, 8), (-36, -15), (-20, -27), 12)]
            bh_pts.extend(p(x, y) for x, y in _sample_cubic_pts((-20, -27), (-9, -34), (0, -22), (0, -16), 8))
            bh_pts.extend(p(x, y) for x, y in _sample_cubic_pts((0, -16), (0, -22), (9, -34), (20, -27), 8))
            bh_pts.extend(p(x, y) for x, y in _sample_cubic_pts((20, -27), (36, -15), (26, 8), (0, 26), 12))
            dr.polygon(bh_pts, fill=soft_fill)
            _draw_thick_round_polyline(dr, bh_pts, sw, stroke)
            _draw_thick_round_polyline(dr, [p(1, -15), p(-6, -4), p(5, 6), p(-2, 20)], 4.4 * sc, stroke)
        elif kind == "brain":
            br_pts = (
                [p(x, y) for x, y in _sample_cubic_pts((0, -24), (-12, -28), (-22, -22), (-21, -11), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((-21, -11), (-29, -8), (-30, 8), (-20, 12), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((-20, 12), (-19, 24), (-6, 26), (0, 19), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((0, 19), (6, 26), (19, 24), (20, 12), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((20, 12), (30, 8), (29, -8), (21, -11), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((21, -11), (22, -22), (12, -28), (0, -24), 8)]
            )
            dr.polygon(br_pts, fill=soft_fill)
            _draw_thick_round_polyline(dr, br_pts, sw, stroke)
            _draw_thick_round_segment(dr, p(0, -24), p(0, 19), 4.0 * sc, stroke)
            for p0, c, p1 in (
                ((-14, -7), (-7, -11), (0, -5)),
                ((-15, 5), (-8, 1), (0, 7)),
                ((14, -7), (7, -11), (0, -5)),
                ((15, 5), (8, 1), (0, 7)),
            ):
                _draw_thick_round_polyline(dr, [p(x, y) for x, y in _sample_quad_pts(p0, c, p1, 8)], 4.0 * sc, stroke)
        elif kind == "flame":
            fl_pts = (
                [p(x, y) for x, y in _sample_cubic_pts((0, 30), (-24, 28), (-28, 4), (-14, -10), 10)]
                + [p(x, y) for x, y in _sample_cubic_pts((-14, -10), (-8, -16), (-2, -26), (2, -33), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((2, -33), (6, -19), (14, -16), (16, -2), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((16, -2), (22, -6), (24, -13), (22, -18), 6)]
                + [p(x, y) for x, y in _sample_cubic_pts((22, -18), (32, 0), (26, 28), (0, 30), 10)]
            )
            dr.polygon(fl_pts, fill=(*accent_rgb, 30))
            _draw_thick_round_polyline(dr, fl_pts, sw, stroke)
            in_pts = (
                [p(x, y) for x, y in _sample_cubic_pts((0, 22), (-8, 18), (-8, 4), (2, -4), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((2, -4), (10, 4), (10, 18), (0, 22), 8)]
            )
            _draw_thick_round_polyline(dr, in_pts, 4.2 * sc, stroke)
        elif kind == "crown":
            cr_pts = [p(-28, 18), p(-32, -16), p(-14, -2), p(0, -24), p(14, -2), p(32, -16), p(28, 18)]
            dr.polygon(cr_pts, fill=(*accent_rgb, 28))
            _draw_thick_round_polyline(dr, cr_pts + [cr_pts[0]], sw, stroke)
            _draw_thick_round_segment(dr, p(-26, 26), p(26, 26), sw, stroke)
        elif kind == "lightning":
            lt_pts = [p(6, -34), p(-18, 4), p(-1, 4), p(-8, 34), p(20, -6), p(3, -6)]
            dr.polygon(lt_pts, fill=(*accent_rgb, 36))
            _draw_thick_round_polyline(dr, lt_pts + [lt_pts[0]], sw, stroke)
        elif kind == "lock":
            shk = [p(math.cos(a) * 13.0, -14.0 + math.sin(a) * 13.0) for a in [math.pi + (i / 14.0) * math.pi for i in range(15)]]
            _draw_thick_round_polyline(dr, [p(-13, -2), p(-13, -14)] + shk + [p(13, -2)], sw, stroke)
            bx0, by0 = p(-24, -2)
            bx1, by1 = p(24, 30)
            dr.rounded_rectangle((bx0, by0, bx1, by1), radius=8 * sc, fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            kx, ky = p(0, 12)
            dr.ellipse((kx - 4.4 * sc, ky - 4.4 * sc, kx + 4.4 * sc, ky + 4.4 * sc), fill=stroke)
            _draw_thick_round_segment(dr, p(0, 14), p(0, 22), 4.2 * sc, stroke)
        elif kind == "target":
            c_out = [p(math.cos(a) * 29.0, math.sin(a) * 29.0) for a in [i * math.pi * 2 / 32 for i in range(33)]]
            _draw_thick_round_polyline(dr, c_out, sw, stroke)
            r_mid = 18.0 * sc
            dr.ellipse((ox - r_mid, oy - r_mid, ox + r_mid, oy + r_mid), fill=soft_fill)
            c_mid = [p(math.cos(a) * 18.0, math.sin(a) * 18.0) for a in [i * math.pi * 2 / 28 for i in range(29)]]
            _draw_thick_round_polyline(dr, c_mid, sw, stroke)
            dr.ellipse((ox - 6.5 * sc, oy - 6.5 * sc, ox + 6.5 * sc, oy + 6.5 * sc), fill=stroke)
            _draw_thick_round_segment(dr, p(18, -18), p(33, -33), 4.6 * sc, stroke)
            _draw_thick_round_polyline(dr, [p(22, -31), p(33, -33), p(31, -22)], 4.6 * sc, stroke)
        elif kind == "money":
            r_m = 29.0 * sc
            dr.ellipse((ox - r_m, oy - r_m, ox + r_m, oy + r_m), fill=soft_fill)
            c_m = [p(math.cos(a) * 29.0, math.sin(a) * 29.0) for a in [i * math.pi * 2 / 32 for i in range(33)]]
            _draw_thick_round_polyline(dr, c_m, sw, stroke)
            eur_pts = [p(3 + math.cos(a) * 12.0, math.sin(a) * 12.0) for a in [math.pi * 0.25 + (i / 18.0) * math.pi * 1.5 for i in range(19)]]
            _draw_thick_round_polyline(dr, eur_pts, 5.0 * sc, stroke)
            _draw_thick_round_segment(dr, p(-16, -4), p(4, -4), 5.0 * sc, stroke)
            _draw_thick_round_segment(dr, p(-16, 4), p(4, 4), 5.0 * sc, stroke)
        elif kind == "warning":
            wr_pts = [p(0, -30), p(31, 24), p(-31, 24)]
            dr.polygon(wr_pts, fill=(*accent_rgb, 28))
            _draw_thick_round_polyline(dr, wr_pts + [wr_pts[0]], sw, stroke)
            _draw_thick_round_segment(dr, p(0, -10), p(0, 8), 5.4 * sc, stroke)
            wx, wy = p(0, 16)
            dr.ellipse((wx - 3.6 * sc, wy - 3.6 * sc, wx + 3.6 * sc, wy + 3.6 * sc), fill=stroke)
        elif kind == "star":
            st_pts: List[Tuple[float, float]] = []
            for i in range(10):
                ang = -math.pi / 2.0 + (i * math.pi) / 5.0
                rr = 31.0 if i % 2 == 0 else 13.0
                st_pts.append(p(math.cos(ang) * rr, math.sin(ang) * rr))
            dr.polygon(st_pts, fill=(*accent_rgb, 34))
            _draw_thick_round_polyline(dr, st_pts + [st_pts[0]], sw, stroke)
        elif kind == "scale":
            _draw_thick_round_segment(dr, p(0, -24), p(0, 26), 4.8 * sc, stroke)
            _draw_thick_round_segment(dr, p(-16, 26), p(16, 26), 4.8 * sc, stroke)
            _draw_thick_round_segment(dr, p(-26, -14), p(26, -14), 4.8 * sc, stroke)
            _draw_thick_round_polyline(dr, [p(-26, -14), p(-34, 6), p(-18, 6), p(-26, -14)], 4.8 * sc, stroke)
            _draw_thick_round_polyline(dr, [p(26, -14), p(18, 6), p(34, 6), p(26, -14)], 4.8 * sc, stroke)
        elif kind == "fist":
            fx0, fy0 = p(-20, -18)
            fx1, fy1 = p(20, 14)
            dr.rounded_rectangle((fx0, fy0, fx1, fy1), radius=10 * sc, fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            for kx_l in (-10, 0, 10):
                _draw_thick_round_segment(dr, p(kx_l, -18), p(kx_l, -4), 4.6 * sc, stroke)
            _draw_thick_round_segment(dr, p(-20, -2), p(-6, 4), 4.6 * sc, stroke)
            _draw_thick_round_polyline(dr, [p(-12, 14), p(-12, 26), p(12, 26), p(12, 14)], 4.6 * sc, stroke)
        elif kind == "door":
            dx0, dy0 = p(-18, -32)
            dx1, dy1 = p(18, 28)
            dr.rounded_rectangle((dx0, dy0, dx1, dy1), radius=4 * sc, fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            _draw_thick_round_segment(dr, p(-26, 28), p(26, 28), sw, stroke)
            kx, ky = p(10, 2)
            dr.ellipse((kx - 3.8 * sc, ky - 3.8 * sc, kx + 3.8 * sc, ky + 3.8 * sc), fill=stroke)
        elif kind == "stairs":
            _draw_thick_round_polyline(
                dr,
                [p(-30, 26), p(-14, 26), p(-14, 10), p(2, 10), p(2, -6), p(18, -6), p(18, -22), p(30, -22)],
                sw,
                stroke,
            )
            _draw_thick_round_segment(dr, p(-30, 26), p(30, -22), sw, stroke)
        elif kind == "key":
            kx, ky = p(-14, 0)
            kr = 13.0 * sc
            dr.ellipse((kx - kr, ky - kr, kx + kr, ky + kr), fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            _draw_thick_round_segment(dr, p(-1, 0), p(30, 0), sw, stroke)
            _draw_thick_round_segment(dr, p(16, 0), p(16, 12), sw, stroke)
            _draw_thick_round_segment(dr, p(26, 0), p(26, 10), sw, stroke)
        elif kind == "magnet":
            arc_pts = [p(math.cos(a) * 20.0, 4.0 + math.sin(a) * 20.0) for a in [math.pi - (i / 18.0) * math.pi for i in range(19)]]
            _draw_thick_round_polyline(dr, [p(-20, -24), p(-20, 4)] + arc_pts + [p(20, -24)], 7.0 * sc, stroke)
            _draw_thick_round_segment(dr, p(-26, -16), p(-14, -16), 4.6 * sc, stroke)
            _draw_thick_round_segment(dr, p(14, -16), p(26, -16), 4.6 * sc, stroke)
        elif kind == "mask":
            mk_pts = (
                [p(-28, -20), p(28, -20)]
                + [p(x, y) for x, y in _sample_quad_pts((28, -20), (28, 22), (0, 30), 10)]
                + [p(x, y) for x, y in _sample_quad_pts((0, 30), (-28, 22), (-28, -20), 10)]
            )
            dr.polygon(mk_pts, fill=soft_fill)
            _draw_thick_round_polyline(dr, mk_pts, sw, stroke)
            for ex_m in (-11, 11):
                mx, my = p(ex_m, -4)
                dr.ellipse((mx - 5.2 * sc, my - 3.4 * sc, mx + 5.2 * sc, my + 3.4 * sc), fill=stroke)
            _draw_thick_round_polyline(dr, [p(x, y) for x, y in _sample_quad_pts((-10, 13), (0, 19), (10, 13), 8)], 4.2 * sc, stroke)
        elif kind == "hourglass":
            _draw_thick_round_segment(dr, p(-20, -28), p(20, -28), sw, stroke)
            _draw_thick_round_segment(dr, p(-20, 28), p(20, 28), sw, stroke)
            _draw_thick_round_segment(dr, p(-16, -28), p(16, 28), sw, stroke)
            _draw_thick_round_segment(dr, p(16, -28), p(-16, 28), sw, stroke)
            dr.polygon([p(-9, 24), p(9, 24), p(0, 8)], fill=stroke)
        elif kind == "mirror":
            rx_m, ry_m = 21.0 * sc, 28.0 * sc
            cx_m, cy_m = p(0, -4)
            dr.ellipse((cx_m - rx_m, cy_m - ry_m, cx_m + rx_m, cy_m + ry_m), fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            _draw_thick_round_segment(dr, p(-10, -14), p(-2, -22), 3.8 * sc, stroke)
            _draw_thick_round_segment(dr, p(-10, -2), p(8, -20), 3.8 * sc, stroke)
        elif kind == "compass":
            r_c = 29.0 * sc
            dr.ellipse((ox - r_c, oy - r_c, ox + r_c, oy + r_c), fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            dia = [p(0, -19), p(8, 0), p(0, 19), p(-8, 0)]
            _draw_thick_round_polyline(dr, dia + [dia[0]], 4.4 * sc, stroke)
            dr.polygon([p(0, -19), p(7, 0), p(-7, 0)], fill=stroke)
        elif kind == "mic":
            mx0, my0 = p(-11, -30)
            mx1, my1 = p(11, 4)
            dr.rounded_rectangle((mx0, my0, mx1, my1), radius=11 * sc, fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            u_pts = [p(math.cos(a) * 19.0, -4.0 + math.sin(a) * 19.0) for a in [(i / 18.0) * math.pi for i in range(19)]]
            _draw_thick_round_polyline(dr, u_pts, sw, stroke)
            _draw_thick_round_segment(dr, p(0, 15), p(0, 28), sw, stroke)
            _draw_thick_round_segment(dr, p(-13, 28), p(13, 28), sw, stroke)
        elif kind == "trophy":
            tr_pts = [p(-18, -26), p(18, -26), p(13, 2)] + [p(x, y) for x, y in _sample_quad_pts((13, 2), (0, 14), (-13, 2), 8)] + [p(-18, -26)]
            dr.polygon(tr_pts, fill=soft_fill)
            _draw_thick_round_polyline(dr, tr_pts, sw, stroke)
            _draw_thick_round_polyline(dr, [p(x, y) for x, y in _sample_quad_pts((-18, -18), (-31, -16), (-18, -2), 8)], 4.4 * sc, stroke)
            _draw_thick_round_polyline(dr, [p(x, y) for x, y in _sample_quad_pts((18, -18), (31, -16), (18, -2), 8)], 4.4 * sc, stroke)
            _draw_thick_round_segment(dr, p(0, 9), p(0, 24), sw, stroke)
            _draw_thick_round_segment(dr, p(-14, 24), p(14, 24), sw, stroke)
        elif kind == "chain":
            c1x0, c1y0 = p(-28, -12)
            c1x1, c1y1 = p(0, 8)
            dr.rounded_rectangle((c1x0, c1y0, c1x1, c1y1), radius=10 * sc, outline=stroke, width=max(1, int(round(5.4 * sc))))
            c2x0, c2y0 = p(0, -8)
            c2x1, c2y1 = p(28, 12)
            dr.rounded_rectangle((c2x0, c2y0, c2x1, c2y1), radius=10 * sc, outline=stroke, width=max(1, int(round(5.4 * sc))))
        elif kind == "moon":
            mn_pts = [p(4 + math.cos(a) * 26.0, math.sin(a) * 26.0) for a in [math.pi * 0.25 + (i / 22.0) * math.pi * 1.5 for i in range(23)]]
            mn_pts.extend(p(x, y) for x, y in _sample_quad_pts((4 + math.cos(math.pi * 1.75) * 26.0, math.sin(math.pi * 1.75) * 26.0), (-14, 0), (4 + math.cos(math.pi * 0.25) * 26.0, math.sin(math.pi * 0.25) * 26.0), 12))
            dr.polygon(mn_pts, fill=(*accent_rgb, 34))
            _draw_thick_round_polyline(dr, mn_pts, sw, stroke)
        elif kind == "phone":
            px0, py0 = p(-17, -30)
            px1, py1 = p(17, 30)
            dr.rounded_rectangle((px0, py0, px1, py1), radius=7 * sc, fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            hx_p, hy_p = p(0, 21)
            dr.ellipse((hx_p - 3.4 * sc, hy_p - 3.4 * sc, hx_p + 3.4 * sc, hy_p + 3.4 * sc), fill=stroke)
            _draw_thick_round_segment(dr, p(-7, -21), p(7, -21), 3.8 * sc, stroke)
        elif kind == "check":
            r_ck = 28.0 * sc
            dr.ellipse((ox - r_ck, oy - r_ck, ox + r_ck, oy + r_ck), fill=soft_fill, outline=stroke, width=max(1, int(round(sw))))
            _draw_thick_round_polyline(dr, [p(-12, 1), p(-3, 11), p(14, -10)], 6.2 * sc, stroke)
        elif kind == "like":
            px0, py0 = p(-48, -23)
            px1, py1 = p(48, 23)
            dr.rounded_rectangle((px0, py0, px1, py1), radius=23 * sc, fill=(*accent_rgb, 56), outline=stroke, width=max(1, int(round(4.2 * sc))))
            cx0, cy0 = p(-35, -2)
            cx1, cy1 = p(-26.5, 14)
            dr.rounded_rectangle((cx0, cy0, cx1, cy1), radius=2.5 * sc, fill=stroke)
            thumb_poly = [
                p(-24, -2), p(-17, -14), p(-12, -16), p(-12, -4),
                p(-3, -4), p(-1, 0), p(-3.5, 12), p(-8, 14), p(-23, 14),
            ]
            dr.polygon(thumb_poly, fill=stroke)
            fnt_like = self._get_font(max(11, int(round(15 * sc))))
            tx, ty = p(19, 1)
            dr.text((tx, ty), "LIKE", fill=(255, 255, 255, 255), font=fnt_like, anchor="mm")
        elif kind == "subscribe":
            px0, py0 = p(-66, -23)
            px1, py1 = p(66, 23)
            dr.rounded_rectangle((px0, py0, px1, py1), radius=23 * sc, fill=(*accent_rgb, 255), outline=(7, 8, 12, 255), width=max(1, int(round(3.2 * sc))))
            dr.polygon([p(-51, -7.5), p(-51, 7.5), p(-39, 0)], fill=(7, 8, 12, 255))
            fnt_sub = self._get_font(max(11, int(round(15 * sc))))
            tx, ty = p(10, 1)
            dr.text((tx, ty), "SUBSCRIBE", fill=(7, 8, 12, 255), font=fnt_sub, anchor="mm")

        sprite = hi.resize((out_size, out_size), Image.Resampling.LANCZOS)
        self._prop_base_cache[cache_key] = sprite
        return sprite

    def _draw_prop_onto(
        self,
        canvas_u8: Any,
        beat: Dict[str, Any],
        fig_positions: List[Dict[str, Any]],
        local_frame: int,
        is_first_beat: bool = False,
        accent_rgb: Tuple[int, int, int] = ACCENT_RGB,
    ) -> None:
        clean_prop = sanitize_prop(beat.get("prop"))
        is_static_structured = bool(beat.get("beatLabel"))
        if clean_prop == "none" or not fig_positions or (not is_static_structured and not is_first_beat and local_frame < 2):
            return

        if is_static_structured:
            pop_scale, pop_op = 1.0, 1.0
            float_y = 0.0
        else:
            pop_scale, pop_op = (
                (1.0, 1.0)
                if is_first_beat and local_frame <= 0
                else _title_overshoot_scale(max(0, local_frame if is_first_beat else local_frame - 2), is_first_beat=is_first_beat, fade_hook_after_2s=False)
            )
            float_y = math.sin(local_frame * 0.12) * 5.0
        px = self.width * 0.5
        py = 655.0 if self.is_vertical else (328.0 if len(fig_positions) >= 2 else 370.0)

        if len(fig_positions) == 1:
            f0 = fig_positions[0]
            at = f0["fig"].get("at")
            if at == "left":
                px = f0["x"] + (280.0 if self.is_vertical else 295.0)
                py = 745.0 if self.is_vertical else 405.0
            elif at == "right":
                px = f0["x"] - (280.0 if self.is_vertical else 295.0)
                py = 745.0 if self.is_vertical else 405.0
            else:
                px = f0["x"] + (255.0 if self.is_vertical else 265.0)
                py = 710.0 if self.is_vertical else 385.0

        base_scale = 1.58 if self.is_vertical else 1.35
        eff_scale = base_scale * pop_scale
        sprite = self._get_prop_sprite(clean_prop, eff_scale, accent_rgb=accent_rgb)

        if pop_op < 0.999:
            sprite = sprite.copy()
            ca = sprite.getchannel("A").point(lambda p: int(p * pop_op))
            sprite.putalpha(ca)

        sw, sh = sprite.size
        left = int(round(px - sw / 2.0))
        top = int(round((py + float_y) - sh / 2.0))
        self._alpha_paste_np(canvas_u8, sprite, left, top)

    def _draw_arrow_onto(self, canvas_u8: Any, beat: Dict[str, Any], fig_positions: List[Dict[str, Any]], local_frame: int, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        from PIL import Image, ImageDraw

        arrow = beat.get("arrow")
        if not isinstance(arrow, dict) or not fig_positions or local_frame < 5:
            return

        from_pos = next((p for p in fig_positions if p["fig"]["who"] == arrow.get("from")), fig_positions[0])
        to_pos = next((p for p in fig_positions if p["fig"]["who"] == arrow.get("to")), fig_positions[-1])
        arrow_y_off = -555.0 if self.is_vertical else -455.0
        progress = _ease_out_cubic((local_frame - 4) / 16.0)
        sw = 4.6 if self.is_vertical else 4.2

        if from_pos is not to_pos:
            d = 1.0 if to_pos["x"] >= from_pos["x"] else -1.0
            x1 = from_pos["x"] + d * (14.0 if self.is_vertical else 18.0)
            y1 = from_pos["y"] + arrow_y_off
            x2 = to_pos["x"] - d * (14.0 if self.is_vertical else 18.0)
            y2 = to_pos["y"] + arrow_y_off
            cx = (x1 + x2) / 2.0
            cy = min(y1, y2) - (140.0 if self.is_vertical else 120.0)
            head_len = 24.0 if self.is_vertical else 22.0
        else:
            x1 = from_pos["x"] - 105.0
            y1 = from_pos["y"] + arrow_y_off - 125.0
            x2 = from_pos["x"] - 12.0
            y2 = from_pos["y"] + arrow_y_off + 10.0
            cx = from_pos["x"] - 20.0
            cy = y1 - 35.0
            head_len = 22.0 if self.is_vertical else 20.0

        angle = math.atan2(y2 - cy, x2 - cx)
        hx1 = x2 - head_len * math.cos(angle - math.pi / 6.0)
        hy1 = y2 - head_len * math.sin(angle - math.pi / 6.0)
        hx2 = x2 - head_len * math.cos(angle + math.pi / 6.0)
        hy2 = y2 - head_len * math.sin(angle + math.pi / 6.0)

        steps = 28
        pts: List[Tuple[float, float]] = []
        max_t = max(0.02, progress)
        for i in range(steps + 1):
            t = max_t * (i / steps)
            mt = 1.0 - t
            px = mt * mt * x1 + 2.0 * mt * t * cx + t * t * x2
            py = mt * mt * y1 + 2.0 * mt * t * cy + t * t * y2
            pts.append((px, py))

        all_x = [p[0] for p in pts] + [hx1, hx2, x2]
        all_y = [p[1] for p in pts] + [hy1, hy2, y2]
        pad = 24
        bx0 = max(0, int(math.floor(min(all_x))) - pad)
        by0 = max(0, int(math.floor(min(all_y))) - pad)
        bx1 = min(self.width, int(math.ceil(max(all_x))) + pad)
        by1 = min(self.height, int(math.ceil(max(all_y))) + pad)
        bw, bh = bx1 - bx0, by1 - by0
        if bw <= 0 or bh <= 0:
            return

        ss = 2
        ov = Image.new("RGBA", (bw * ss, bh * ss), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        # Sleek crisp white curved editorial arc + accent arrowhead
        col = (255, 255, 255, 235)
        for i in range(len(pts) - 1):
            _draw_thick_round_segment(
                dr,
                ((pts[i][0] - bx0) * ss, (pts[i][1] - by0) * ss),
                ((pts[i + 1][0] - bx0) * ss, (pts[i + 1][1] - by0) * ss),
                sw * ss,
                col,
            )

        if progress > 0.78:
            h_op = int(round(min(1.0, (progress - 0.78) / 0.22) * 255))
            hcol = (*accent_rgb, h_op)
            tip = ((x2 - bx0) * ss, (y2 - by0) * ss)
            _draw_thick_round_segment(dr, ((hx1 - bx0) * ss, (hy1 - by0) * ss), tip, (sw + 0.8) * ss, hcol)
            _draw_thick_round_segment(dr, tip, ((hx2 - bx0) * ss, (hy2 - by0) * ss), (sw + 0.8) * ss, hcol)

        ov_1x = ov.resize((bw, bh), Image.Resampling.LANCZOS)
        self._alpha_paste_np(canvas_u8, ov_1x, bx0, by0)

    def _draw_on_screen_text_onto(self, canvas_u8: Any, text: str, local_frame: int, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        from PIL import Image, ImageDraw

        clean = str(text or "").strip()
        if not clean:
            return
        max_chars = 24 if self.is_vertical else 38
        words = clean.split()
        lines: List[str] = []
        cur = ""
        for w in words:
            if not cur:
                cur = w
            elif len(cur) + 1 + len(w) <= max_chars:
                cur = f"{cur} {w}"
            else:
                lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
        lines = lines[:3]
        if not lines:
            return

        enter_t = min(1.0, max(0.2, local_frame / 10.0))
        fs = 46 if self.is_vertical else 42
        line_h = int(round(fs * 1.24))
        pad_x = 36 if self.is_vertical else 42
        pad_y = 24 if self.is_vertical else 20
        font = self._get_font(fs)
        probe = ImageDraw.Draw(Image.new("RGBA", (16, 16)))
        max_w = max(float(probe.textbbox((0, 0), ln, font=font)[2] - probe.textbbox((0, 0), ln, font=font)[0]) for ln in lines)
        box_w = int(min(self.width - (96 if self.is_vertical else 160), max_w + pad_x * 2))
        box_h = len(lines) * line_h + pad_y * 2
        center_y = 365 if self.is_vertical else 195
        x0 = (self.width - box_w) // 2
        y0 = center_y - box_h // 2

        ov = Image.new("RGBA", (box_w, box_h), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        bg_a = int(round(220 * enter_t))
        stroke_a = int(round(140 * enter_t))
        fg_a = int(round(255 * enter_t))
        dr.rounded_rectangle((0, 0, box_w - 1, box_h - 1), radius=16, fill=(4, 4, 6, bg_a), outline=(*accent_rgb, stroke_a), width=3)
        ty = pad_y + line_h * 0.5
        for idx, ln in enumerate(lines):
            bb = dr.textbbox((0, 0), ln, font=font)
            tw = bb[2] - bb[0]
            dr.text((int(round((box_w - tw) / 2.0)), int(round(ty + idx * line_h - (bb[3] - bb[1]) / 2.0 - bb[1]))), ln, font=font, fill=(255, 255, 255, fg_a))
        bar_w = int(min(box_w - pad_x * 1.5, box_w * 0.72) * min(1.0, max(0.35, local_frame / 16.0)))
        bx0 = (box_w - bar_w) // 2
        dr.rectangle((bx0, box_h - 8, bx0 + bar_w, box_h - 4), fill=(*accent_rgb, fg_a))
        self._alpha_paste_np(canvas_u8, ov, x0, y0)

    def _draw_title_onto(self, canvas_u8: Any, beat: Dict[str, Any], local_frame: int, is_first_beat: bool = False, accent_rgb: Tuple[int, int, int] = ACCENT_RGB, contrast_tone: str = "none") -> None:
        from PIL import Image, ImageDraw

        raw_title = str(beat.get("title") or "").upper().strip()
        title_lines = wrap_title_lines(raw_title, 13 if self.is_vertical else 22)
        if not title_lines:
            return

        longest = max(len(l) for l in title_lines)
        base_fs = 96 if self.is_vertical else 82
        max_w_safe = self.width * 0.84
        fs = max(54, min(base_fs, int(math.floor(max_w_safe / (longest * 0.62))))) if longest > 10 else base_fs
        t_scale, t_opacity = _title_overshoot_scale(local_frame, is_first_beat=is_first_beat, fade_hook_after_2s=True)
        if t_opacity <= 0.01:
            return
        eff_fs = max(24, int(round(fs * t_scale)))
        line_h = int(round(eff_fs * 1.13))
        center_y = 340 if self.is_vertical else 190

        font = self._get_font(eff_fs)
        alpha_val = int(round(t_opacity * 255))
        box_h = line_h * len(title_lines) + 96
        by0 = max(0, center_y - box_h // 2)
        by1 = min(self.height, by0 + box_h)
        bh = by1 - by0
        if bh <= 0:
            return

        img = Image.new("RGBA", (self.width, bh), (0, 0, 0, 0))
        dr = ImageDraw.Draw(img)
        max_lw = 0.0
        for line in title_lines:
            bb = dr.textbbox((0, 0), line, font=font)
            lw = float(bb[2] - bb[0])
            if lw > max_lw:
                max_lw = lw

        local_cy = center_y - by0
        total_h = line_h * len(title_lines)
        is_right = contrast_tone == "right"
        is_wrong = contrast_tone == "wrong"

        if is_right and max_lw > 10.0:
            # Razor-sharp inverted accent highlight strip (border-radius: 0px) with bold black uppercase text
            pad_x = 28.0 if self.is_vertical else 34.0
            pad_y = 14.0 if self.is_vertical else 16.0
            dr.rectangle(
                (self.width / 2.0 - max_lw / 2.0 - pad_x, local_cy - total_h / 2.0 - pad_y, self.width / 2.0 + max_lw / 2.0 + pad_x, local_cy + total_h / 2.0 + pad_y),
                fill=(*accent_rgb, alpha_val),
            )
            txt_col = (*BG_RGB, alpha_val)
        elif is_wrong:
            txt_col = (255, 255, 255, alpha_val)
        else:
            txt_col = (*accent_rgb, alpha_val)

        for idx, line in enumerate(title_lines):
            y_pos = local_cy + (idx - (len(title_lines) - 1) / 2.0) * line_h
            try:
                dr.text((self.width / 2.0, y_pos), line, font=font, fill=txt_col, anchor="mm")
            except ValueError:
                bbox = dr.textbbox((0, 0), line, font=font)
                tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
                dr.text((self.width / 2.0 - tw / 2.0, y_pos - th / 2.0), line, font=font, fill=txt_col)

        if not is_right and max_lw > 10.0:
            bar_p = 1.0 if is_first_beat else _clamp01((local_frame - 4.0) / 14.0)
            if bar_p > 0.02:
                if is_wrong:
                    # Animated horizontal strike-through bar slicing cleanly across rejected title
                    sx0 = self.width / 2.0 - max_lw / 2.0 - 14.0
                    sw_b = (max_lw + 28.0) * bar_p
                    dr.rectangle((sx0, local_cy - 3.0, sx0 + sw_b, local_cy + 3.0), fill=(*accent_rgb, alpha_val))
                else:
                    # Signature animated yellow underline bar gliding left-to-right beneath headline
                    capped_w = min(max_lw, self.width * 0.72)
                    ux0 = self.width / 2.0 - capped_w * 0.5
                    uw_b = capped_w * bar_p
                    uy0 = local_cy + total_h / 2.0 + 8.0
                    dr.rectangle((ux0, uy0, ux0 + uw_b, uy0 + 5.0), fill=(*accent_rgb, alpha_val))

        self._alpha_paste_np(canvas_u8, img, 0, by0)

    def _draw_speech_bubble_onto(
        self,
        canvas_u8: Any,
        dlg: Dict[str, Any],
        speaker_fp: Dict[str, Any],
        local_frame: int,
        is_first_beat: bool = False,
        slot_index: int = 0,
        camera: str = "normal",
        accent_rgb: Tuple[int, int, int] = ACCENT_RGB,
        warning_accent: bool = False,
    ) -> None:
        from PIL import Image, ImageDraw

        style = str(dlg.get("style") or "normal")
        raw_text = str(dlg.get("text") or "").strip()
        lines = wrap_bubble_lines(raw_text, max_chars=22 if self.is_vertical else 28, max_lines=3)
        if not lines:
            return
        pop_scale, pop_op = (1.0, 1.0) if is_first_beat else _title_overshoot_scale(local_frame)
        float_y = math.sin(local_frame * 0.09 + slot_index * 1.4) * 2.2

        fs = (42 if style in ("question", "check") else 38) if self.is_vertical else (42 if style in ("question", "check") else 31)
        font = self._get_font(fs)
        tmp_img = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
        tmp_dr = ImageDraw.Draw(tmp_img)
        max_tw = max((tmp_dr.textbbox((0, 0), ln, font=font)[2] - tmp_dr.textbbox((0, 0), ln, font=font)[0]) for ln in lines)
        line_h = int(round(fs * 1.28))
        pad_x = 40 if (self.is_vertical and style == "thought") else (34 if style == "thought" else (36 if self.is_vertical else 32))
        pad_y = 26 if (self.is_vertical and style == "thought") else (22 if style == "thought" else (24 if self.is_vertical else 20))
        min_bw = 128 if style in ("question", "check") and len(raw_text) <= 2 else (200 if style == "thought" else 184)
        bw = min(int(self.width * (0.72 if self.is_vertical else 0.56)), max(min_bw, int(max_tw + pad_x * 2)))
        bh = int(line_h * len(lines) + pad_y * 2)

        head_top_y = (
            (1050.0 if self.is_vertical else 590.0) - 96.0 * speaker_fp["scale"]
            if camera == "overhead"
            else speaker_fp["y"] - 299.0 * speaker_fp["scale"]
        )
        tail_h = 48.0 if style == "thought" else 26.0
        stagger_y = -20.0 if slot_index == 1 else 0.0
        title_clearance = (410.0 if self.is_vertical else 255.0)
        box_bottom = head_top_y - tail_h - (22.0 if self.is_vertical else 20.0) + float_y + stagger_y
        box_top = max(title_clearance, box_bottom - bh)
        box_bottom = box_top + bh

        cx = speaker_fp["x"]
        if speaker_fp["fig"].get("at") == "left":
            cx += 26.0
        elif speaker_fp["fig"].get("at") == "right":
            cx -= 26.0
        margin_x = 48.0 if self.is_vertical else 72.0
        box_left = max(margin_x, min(self.width - margin_x - bw, cx - bw / 2.0))
        box_right = box_left + bw

        tail_tip_x = max(box_left + 44.0, min(box_right - 44.0, speaker_fp["x"]))
        tail_tip_y = max(
            box_bottom + (30.0 if style == "thought" else 12.0),
            head_top_y - ((12.0 if self.is_vertical else 10.0) if style == "thought" else (10.0 if self.is_vertical else 8.0)) + float_y,
        )
        tail_base_l = max(box_left + 32.0, tail_tip_x - 15.0)
        tail_base_r = min(box_right - 32.0, tail_tip_x + 15.0)

        pad = 28
        sx0 = max(0, int(math.floor(box_left)) - pad)
        sy0 = max(0, int(math.floor(box_top)) - pad)
        sx1 = min(self.width, int(math.ceil(box_right)) + pad)
        sy1 = min(self.height, int(math.ceil(tail_tip_y)) + pad)
        sw, sh = sx1 - sx0, sy1 - sy0
        if sw <= 10 or sh <= 10:
            return

        ov = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        lx0, ly0, lx1, ly1 = box_left - sx0, box_top - sy0, box_right - sx0, box_bottom - sy0
        text_cx = (lx0 + lx1) / 2.0
        text_cy = (ly0 + ly1) / 2.0
        alpha_val = int(round(max(0.0, min(1.0, pop_op)) * 255))
        fill_white = (255, 255, 255, alpha_val)
        fill_check = (*accent_rgb, alpha_val)
        fill_dark = (*BG_RGB, int(round(alpha_val * 0.88)))

        # Crisp curved editorial leader line connecting speaker crown/mouth to callout
        if style != "check":
            tip_lx = tail_tip_x - sx0
            tip_ly = max(ly1 + 4.0, tail_tip_y - sy0)
            ctrl_lx = tip_lx + (text_cx - tip_lx) * 0.2
            ctrl_ly = (tip_ly + ly1) * 0.5
            leader_pts = _sample_quad_pts((tip_lx, tip_ly), (ctrl_lx, ctrl_ly), (text_cx, ly1), 16)
            if style == "thought":
                for i in range(0, len(leader_pts) - 1, 2):
                    dr.line([leader_pts[i], leader_pts[i + 1]], fill=(255, 255, 255, int(round(alpha_val * 0.65))), width=3)
            else:
                _draw_thick_round_polyline(dr, leader_pts, 3.0, (255, 255, 255, int(round(alpha_val * 0.88))))
            dot_col = (255, 255, 255, alpha_val) if style == "thought" else (*accent_rgb, alpha_val)
            dr.ellipse((tip_lx - 3.5, tip_ly - 3.5, tip_lx + 3.5, tip_ly + 3.5), fill=dot_col)

        if style == "check":
            # Razor-sharp inverted accent badge (border-radius: 0px)
            dr.rectangle((lx0, ly0, lx1, ly1), fill=fill_check)
            if raw_text in ("✓", "✔", "check", "ok", "OK"):
                s_chk = min(lx1 - lx0, ly1 - ly0) * 0.28
                dr.line(
                    [(text_cx - s_chk * 0.9, text_cy + s_chk * 0.05), (text_cx - s_chk * 0.2, text_cy + s_chk * 0.72), (text_cx + s_chk * 0.95, text_cy - s_chk * 0.65)],
                    fill=(*BG_RGB, alpha_val),
                    width=9,
                    joint="curve",
                )
            else:
                for idx, ln in enumerate(lines):
                    ty = ly0 + pad_y + line_h * (idx + 0.5)
                    try:
                        dr.text((text_cx, ty), ln.upper(), font=font, fill=(*BG_RGB, alpha_val), anchor="mm")
                    except ValueError:
                        bb = dr.textbbox((0, 0), ln.upper(), font=font)
                        dr.text((text_cx - (bb[2] - bb[0]) / 2.0, ty - (bb[3] - bb[1]) / 2.0), ln.upper(), font=font, fill=(*BG_RGB, alpha_val))
        elif style == "shout":
            # Signature inverted sharp-cornered white highlight strip with bold black uppercase text
            dr.rectangle((lx0, ly0, lx1, ly1), fill=fill_white)
            for idx, ln in enumerate(lines):
                ty = ly0 + pad_y + line_h * (idx + 0.5)
                try:
                    dr.text((text_cx, ty), ln.upper(), font=font, fill=(*BG_RGB, alpha_val), anchor="mm")
                except ValueError:
                    bb = dr.textbbox((0, 0), ln.upper(), font=font)
                    dr.text((text_cx - (bb[2] - bb[0]) / 2.0, ty - (bb[3] - bb[1]) / 2.0), ln.upper(), font=font, fill=(*BG_RGB, alpha_val))
        elif style == "thought":
            # Clean dark minimal thought tag with hairline border
            dr.rectangle((lx0, ly0, lx1, ly1), fill=fill_dark, outline=(255, 255, 255, int(round(alpha_val * 0.48))), width=2)
            t_col = (255, 255, 255, int(round(alpha_val * 0.94)))
            for idx, ln in enumerate(lines):
                ty = ly0 + pad_y + line_h * (idx + 0.5)
                try:
                    dr.text((text_cx, ty), ln.upper(), font=font, fill=t_col, anchor="mm")
                except ValueError:
                    bb = dr.textbbox((0, 0), ln.upper(), font=font)
                    dr.text((text_cx - (bb[2] - bb[0]) / 2.0, ty - (bb[3] - bb[1]) / 2.0), ln.upper(), font=font, fill=t_col)
        else:
            # Signature floating uppercase white dialogue callout + animated left-to-right yellow (or red/amber warning) underline
            dr.rectangle((lx0 + 6.0, ly0 + 6.0, max(lx0 + 26.0, lx1 - 6.0), max(ly0 + 26.0, ly1 - 6.0)), fill=(*BG_RGB, int(round(alpha_val * 0.68))))
            for idx, ln in enumerate(lines):
                ty = ly0 + pad_y + line_h * (idx + 0.5)
                try:
                    dr.text((text_cx, ty), ln.upper(), font=font, fill=fill_white, anchor="mm")
                except ValueError:
                    bb = dr.textbbox((0, 0), ln.upper(), font=font)
                    dr.text((text_cx - (bb[2] - bb[0]) / 2.0, ty - (bb[3] - bb[1]) / 2.0), ln.upper(), font=font, fill=fill_white)
            sweep_p = max(0.25, min(1.0, local_frame / 14.0))
            ul_w = max(12.0, ((lx1 - lx0) - 28.0) * sweep_p)
            if warning_accent:
                dr.rectangle(
                    (lx0 + 6.0, ly0 + 6.0, max(lx0 + 26.0, lx1 - 6.0), max(ly0 + 26.0, ly1 - 6.0)),
                    outline=(232, 90, 58, int(round(alpha_val * 0.80))),
                    width=2,
                )
                dr.rectangle((lx0 + 14.0, ly1 - 8.0, lx0 + 14.0 + ul_w, ly1 - 4.0), fill=(255, 181, 61, alpha_val))
            else:
                dr.rectangle((lx0 + 14.0, ly1 - 8.0, lx0 + 14.0 + ul_w, ly1 - 4.0), fill=(*accent_rgb, alpha_val))

        if abs(pop_scale - 1.0) > 0.01:
            nw = max(4, int(round(sw * pop_scale)))
            nh = max(4, int(round(sh * pop_scale)))
            ov = ov.resize((nw, nh), Image.Resampling.LANCZOS)
            sx0 += (sw - nw) // 2
            sy0 += (sh - nh) // 2

        self._alpha_paste_np(canvas_u8, ov, sx0, sy0)

    def _draw_interaction_effect_onto(
        self,
        canvas_u8: Any,
        kind: str,
        x: float,
        y: float,
        scale: float,
        opacity: float,
        accent_rgb: Tuple[int, int, int] = ACCENT_RGB,
    ) -> None:
        from PIL import Image, ImageDraw

        if opacity <= 0.04:
            return
        if kind == "kiss_heart":
            sprite = self._get_prop_sprite("heart", scale, accent_rgb=accent_rgb)
            if opacity < 0.999:
                sprite = sprite.copy()
                sprite.putalpha(sprite.getchannel("A").point(lambda p: int(p * opacity)))
            sw, sh = sprite.size
            self._alpha_paste_np(canvas_u8, sprite, int(round(x - sw / 2.0)), int(round(y - sh / 2.0)))
        elif kind == "impact_ring":
            size = max(64, int(round(160 * scale)))
            ss = 2
            hi_size = size * ss
            sc = scale * ss
            cx = hi_size / 2.0
            cy = hi_size / 2.0
            hi = Image.new("RGBA", (hi_size, hi_size), (0, 0, 0, 0))
            dr = ImageDraw.Draw(hi)
            alpha_v = int(round(max(0.0, min(1.0, opacity)) * 255))
            col = (*accent_rgb, alpha_v)
            ring_pts = [(cx + math.cos(a) * 42.0 * sc, cy + math.sin(a) * 42.0 * sc) for a in [i * math.pi * 2 / 32 for i in range(33)]]
            _draw_thick_round_polyline(dr, ring_pts, 6.0 * sc, col)
            for i in range(6):
                ang = (i * math.pi) / 3.0 + 0.25
                _draw_thick_round_segment(
                    dr,
                    (cx + math.cos(ang) * 50.0 * sc, cy + math.sin(ang) * 50.0 * sc),
                    (cx + math.cos(ang) * 68.0 * sc, cy + math.sin(ang) * 68.0 * sc),
                    4.0 * sc,
                    col,
                )
            sprite = hi.resize((size, size), Image.Resampling.LANCZOS)
            self._alpha_paste_np(canvas_u8, sprite, int(round(x - size / 2.0)), int(round(y - size / 2.0)))

    def _draw_ambient_motes(self, dr: Any, local_frame: int, color_rgb: Tuple[int, int, int], count: int = 12) -> None:
        w, h = self.width, self.height
        for i in range(count):
            seed = (i + 1) * 97.31
            x = ((math.sin(seed * 1.1) * 0.5 + 0.5) * 0.8 + 0.1) * w
            drift = math.sin(local_frame * 0.04 + seed) * 14.0
            base_y = ((seed * 13.7) % 100.0) / 100.0
            y = ((base_y - local_frame * 0.0022 + 10.0) % 1.0) * h * 0.88 + h * 0.06
            r = 2.0 + (i % 3) * 1.6
            a = int(round((0.08 + ((math.sin(local_frame * 0.08 + seed) + 1.0) * 0.5) * 0.16) * 255))
            dr.ellipse((x + drift - r, y - r, x + drift + r, y + r), fill=(*color_rgb, a))

    def _draw_lighting_onto(self, canvas_u8: Any, lighting: str, local_frame: int, focus_xs: List[float], accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        from PIL import Image, ImageDraw

        clean_l = sanitize_lighting(lighting)
        w, h = self.width, self.height
        fy = self.floor_y
        if clean_l == "default":
            dw, dh = w // 2, h // 2
            sx, sy = 0.5, 0.5
            ov = Image.new("RGBA", (dw, dh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            cx = focus_xs[0] if focus_xs else w * 0.5
            cy = fy - (360.0 if self.is_vertical else 240.0)
            # Minimal dark studio focus rim glow (keeps pitch-black contrast sharp)
            for rr, col, alpha_v in ((w * 0.34, (255, 255, 255), 8), (w * 0.20, accent_rgb, 6)):
                dr.ellipse(((cx - rr) * sx, (cy - rr) * sy, (cx + rr) * sx, (cy + rr) * sy), fill=(*col, alpha_v))
            ov_full = ov.resize((w, h), Image.Resampling.BILINEAR)
            self._alpha_paste_np(canvas_u8, ov_full, 0, 0)
            return
        dw, dh = w // 2, h // 2
        sx, sy = 0.5, 0.5
        ov = Image.new("RGBA", (dw, dh), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)

        if clean_l == "spotlight":
            cx = focus_xs[0] if focus_xs else w * 0.5
            top_w = w * 0.14
            bot_w = w * 0.42
            for layer_i in range(3):
                frac = 1.0 - layer_i * 0.28
                alpha_v = 18 + layer_i * 10
                dr.polygon([
                    ((cx - top_w * frac) * sx, 0),
                    ((cx + top_w * frac) * sx, 0),
                    ((cx + bot_w * frac) * sx, (fy + 12) * sy),
                    ((cx - bot_w * frac) * sx, (fy + 12) * sy),
                ], fill=(*accent_rgb, alpha_v))
            prx = bot_w * 0.62 * sx
            pry = 18.0 * sy
            dr.ellipse((cx * sx - prx, (fy + 6) * sy - pry, cx * sx + prx, (fy + 6) * sy + pry), fill=(*accent_rgb, 46))
        elif clean_l == "dual_spot":
            spots = focus_xs[:2] if len(focus_xs) >= 2 else [w * 0.28, w * 0.72]
            for cx in spots:
                top_w = w * 0.09
                bot_w = w * 0.24
                dr.polygon([
                    ((cx - top_w) * sx, 0),
                    ((cx + top_w) * sx, 0),
                    ((cx + bot_w) * sx, (fy + 10) * sy),
                    ((cx - bot_w) * sx, (fy + 10) * sy),
                ], fill=(*accent_rgb, 32))
        elif clean_l == "halo":
            cx = focus_xs[0] if len(focus_xs) == 1 else w * 0.5
            cy = fy - (420.0 if self.is_vertical else 300.0)
            for rr, alpha_v in ((w * 0.40, 18), (w * 0.28, 28), (w * 0.16, 40)):
                dr.ellipse(((cx - rr) * sx, (cy - rr) * sy, (cx + rr) * sx, (cy + rr) * sy), fill=(*accent_rgb, alpha_v))
            r1 = (260.0 if self.is_vertical else 225.0) * sx
            r2 = (320.0 if self.is_vertical else 275.0) * sx
            dr.ellipse((cx * sx - r1, cy * sy - r1, cx * sx + r1, cy * sy + r1), outline=(*accent_rgb, 68), width=2)
            dr.ellipse((cx * sx - r2, cy * sy - r2, cx * sx + r2, cy * sy + r2), outline=(*accent_rgb, 36), width=1)
        elif clean_l == "dramatic":
            for band in range(6):
                t0 = band / 6.0
                y0 = int((fy - h * 0.42 + t0 * h * 0.52) * sy)
                y1 = int((fy - h * 0.42 + (t0 + 1.0 / 6.0) * h * 0.52) * sy)
                alpha_v = int(8 + t0 * 28)
                dr.rectangle((0, y0, dw, min(dh, y1 + 1)), fill=(*accent_rgb, alpha_v))
        elif clean_l == "warm_glow":
            cx, cy = w * 0.5, fy - 260.0
            for rr, col, alpha_v in ((w * 0.48, accent_rgb, 24), (w * 0.34, (255, 255, 255), 14)):
                dr.ellipse(((cx - rr) * sx, (cy - rr) * sy, (cx + rr) * sx, (cy + rr) * sy), fill=(*col, alpha_v))
        elif clean_l == "horror":
            flicker = 0.84 + 0.16 * math.sin(local_frame * 0.23) * math.cos(local_frame * 0.09)
            cx = focus_xs[0] if focus_xs else w * 0.5
            cy = fy - (420.0 if self.is_vertical else 280.0)
            # Backlit eclipse halo looming behind the devil figure
            for rr, col, base_a in (
                (w * 0.48, DEVIL_PURPLE_RGB, 22),
                (w * 0.32, DEVIL_PURPLE_RGB, 34),
                (w * 0.18, (255, 255, 255), 18),
            ):
                dr.ellipse(
                    ((cx - rr) * sx, (cy - rr) * sy, (cx + rr) * sx, (cy + rr) * sy),
                    fill=(*col, max(0, min(255, int(round(base_a * flicker))))),
                )
            # Sharp eerie overhead horror beam cutting down through darkness
            top_w = w * 0.08
            bot_w = w * 0.34
            for layer_i in range(3):
                frac = 1.0 - layer_i * 0.28
                col_b = DEVIL_PURPLE_RGB if layer_i < 2 else (255, 255, 255)
                alpha_b = max(0, min(255, int(round((12 + layer_i * 7) * flicker))))
                dr.polygon([
                    ((cx - top_w * frac) * sx, 0),
                    ((cx + top_w * frac) * sx, 0),
                    ((cx + bot_w * frac) * sx, (fy + 20) * sy),
                    ((cx - bot_w * frac) * sx, (fy + 20) * sy),
                ], fill=(*col_b, alpha_b))
            # Jagged eclipse ring behind figure A
            er = (235.0 if self.is_vertical else 195.0) * sx
            ring_a = max(0, min(255, int(round(56 * flicker))))
            dr.ellipse((cx * sx - er, cy * sy - er, cx * sx + er, cy * sy + er), outline=(*DEVIL_PURPLE_RGB, ring_a), width=2)
            # Creeping low-lying fog drifting across the ground plane
            fog_shift = math.sin(local_frame * 0.03) * 44.0
            for i in range(4):
                fx_f = w * (0.18 + i * 0.22) + (fog_shift if i % 2 == 0 else -fog_shift)
                fy_f = fy + 12.0 + (i % 2) * 18.0
                dr.ellipse(
                    ((fx_f - w * 0.26) * sx, (fy_f - 52.0) * sy, (fx_f + w * 0.26) * sx, (fy_f + 52.0) * sy),
                    fill=(255, 255, 255, 20),
                )
            # Jagged ground crack / shadow shards radiating outward
            crack_a = (*DEVIL_PURPLE_RGB, 48)
            for pts_c in (
                [(cx - 28, fy + 2), (cx - 110, fy + 12), (cx - 175, fy + 4)],
                [(cx + 28, fy + 2), (cx + 128, fy + 15), (cx + 215, fy + 6)],
                [(cx + 80, fy + 10), (cx + 115, fy + 42)],
            ):
                _draw_thick_round_polyline(dr, [(px * sx, py * sy) for px, py in pts_c], 1.5, crack_a)
            # Subtle vintage horror film vertical scratch
            if local_frame % 7 < 3:
                s1 = ((local_frame * 173 + 91) % max(1, w - 40)) + 20
                dr.line([(s1 * sx, 0), ((s1 + 3) * sx, dh)], fill=(255, 255, 255, 18), width=1)

        ov_full = ov.resize((w, h), Image.Resampling.BILINEAR)
        mote_ov = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        mdr = ImageDraw.Draw(mote_ov)
        self._draw_ambient_motes(mdr, local_frame, DEVIL_PURPLE_RGB if clean_l == "horror" else accent_rgb, count=20 if clean_l == "horror" else 12)
        self._alpha_paste_np(canvas_u8, ov_full, 0, 0)
        self._alpha_paste_np(canvas_u8, mote_ov, 0, 0)

    def _draw_scenic_prop_onto(self, canvas_u8: Any, scenic: Dict[str, Any], accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        from PIL import Image, ImageDraw

        kind = scenic.get("kind")
        px = float(scenic.get("x") or self.width * 0.5)
        py = float(scenic.get("y") or self.floor_y)
        sc = float(scenic.get("scale") or 1.0)
        prog = float(scenic.get("progress") or 1.0)
        lf = int(scenic.get("localFrame") or 0)
        facing = float(scenic.get("facing") or 1.0)

        if kind in ("door_closed", "door_open"):
            is_open = kind == "door_open"
            p = max(0.0, min(1.0, prog))
            bw = int(round(280 * sc))
            bh = int(round(430 * sc))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = bw / 2.0
            oy = bh - 62.0 * sc
            _draw_thick_round_segment(dr, (ox - 92 * sc, oy), (ox + 92 * sc, oy), max(2.0, 5 * sc), (255, 255, 255, 145))
            frame_fill = (*accent_rgb, 50) if is_open else (7, 8, 12, 255)
            dr.rounded_rectangle(
                (ox - 68 * sc, oy - 346 * sc, ox + 68 * sc, oy),
                radius=max(2, int(round(8 * sc))),
                fill=frame_fill,
                outline=(*accent_rgb, 255),
                width=max(2, int(round(6 * sc))),
            )
            if is_open:
                dr.polygon(
                    [(ox - 60 * sc, oy), (ox + 60 * sc, oy), (ox + 132 * sc, oy + 54 * sc), (ox - 96 * sc, oy + 54 * sc)],
                    fill=(*accent_rgb, 48),
                )
            dr.rounded_rectangle(
                (ox - 60 * sc, oy - 338 * sc, ox + 60 * sc, oy - 2 * sc),
                radius=max(2, int(round(4 * sc))),
                outline=(255, 255, 255, 255),
                width=max(2, int(round(3 * sc))),
            )
            if is_open:
                swing = 0.25 + p * 0.60
                leaf_w = max(44.0, 116.0 * (1.0 - swing * 0.56))
                skew = swing * 24.0
                hx = ox - 58.0 * sc
                kx_top = hx + leaf_w * sc
                leaf_poly = [
                    (hx, oy - 334 * sc),
                    (kx_top, oy - (334 - skew * 0.55) * sc),
                    (kx_top, oy - (2 + skew * 0.85) * sc),
                    (hx, oy - 2 * sc),
                ]
                dr.polygon(leaf_poly, fill=(38, 38, 38, 255))
                _draw_thick_round_polyline(dr, leaf_poly + [leaf_poly[0]], max(2.0, 5 * sc), (255, 255, 255, 255))
                pan_poly = [
                    (hx + leaf_w * 0.22 * sc, oy - (304 - skew * 0.14) * sc),
                    (hx + leaf_w * 0.78 * sc, oy - (304 - skew * 0.42) * sc),
                    (hx + leaf_w * 0.78 * sc, oy - (192 - skew * 0.18) * sc),
                    (hx + leaf_w * 0.22 * sc, oy - 192 * sc),
                ]
                _draw_thick_round_polyline(dr, pan_poly + [pan_poly[0]], max(1.5, 2.5 * sc), (255, 255, 255, 145))
                kx = hx + leaf_w * 0.78 * sc
                ky = oy - (158 + skew * 0.2) * sc
                dr.ellipse((kx - 7.5 * sc, ky - 7.5 * sc, kx + 7.5 * sc, ky + 7.5 * sc), fill=(*accent_rgb, 255))
            else:
                rattle = math.sin(lf * 2.4) * 2.5 if (p > 0.78 and lf < 26) else 0.0
                ajar_f = (1.0 - p / 0.78) if p < 0.78 else 0.0
                leaf_w = max(58.0, 116.0 * (1.0 - ajar_f * 0.46))
                leaf_left = ox + (-58.0 + rattle) * sc
                dr.rounded_rectangle(
                    (leaf_left, oy - 336 * sc, leaf_left + leaf_w * sc, oy - 2 * sc),
                    radius=max(2, int(round(4 * sc))),
                    fill=(38, 38, 38, 255),
                    outline=(255, 255, 255, 255),
                    width=max(2, int(round(5 * sc))),
                )
                pan_m = max(8.0, leaf_w * 0.16)
                pan_w = max(18.0, leaf_w - pan_m * 2.0)
                dr.rounded_rectangle(
                    (leaf_left + pan_m * sc, oy - 310 * sc, leaf_left + (pan_m + pan_w) * sc, oy - 192 * sc),
                    radius=max(1, int(round(3 * sc))),
                    fill=(24, 24, 24, 255),
                    outline=(255, 255, 255, 175),
                    width=max(1, int(round(3 * sc))),
                )
                dr.rounded_rectangle(
                    (leaf_left + pan_m * sc, oy - 138 * sc, leaf_left + (pan_m + pan_w) * sc, oy - 26 * sc),
                    radius=max(1, int(round(3 * sc))),
                    fill=(24, 24, 24, 255),
                    outline=(255, 255, 255, 175),
                    width=max(1, int(round(3 * sc))),
                )
                dr.rectangle((leaf_left - 3 * sc, oy - 290 * sc, leaf_left + 4 * sc, oy - 266 * sc), fill=(*accent_rgb, 255))
                dr.rectangle((leaf_left - 3 * sc, oy - 95 * sc, leaf_left + 4 * sc, oy - 71 * sc), fill=(*accent_rgb, 255))
                kx = leaf_left + (leaf_w - max(14.0, leaf_w * 0.2)) * sc
                ky = oy - 162 * sc
                dr.ellipse((kx - 7.5 * sc, ky - 7.5 * sc, kx + 7.5 * sc, ky + 7.5 * sc), fill=(*accent_rgb, 255))
                _draw_thick_round_segment(dr, (kx, ky), (kx - 18 * sc, ky), max(2.0, 5 * sc), (*accent_rgb, 255))
                if ajar_f <= 0.08:
                    _draw_thick_round_segment(dr, (ox + 74 * sc, oy - 224 * sc), (ox + 98 * sc, oy - 242 * sc), max(2.0, 5 * sc), (*accent_rgb, 255))
                    _draw_thick_round_segment(dr, (ox + 76 * sc, oy - 168 * sc), (ox + 106 * sc, oy - 168 * sc), max(2.0, 5 * sc), (*accent_rgb, 255))
                    _draw_thick_round_segment(dr, (ox + 74 * sc, oy - 112 * sc), (ox + 98 * sc, oy - 94 * sc), max(2.0, 5 * sc), (*accent_rgb, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))
        elif kind == "stairs":
            bw = int(round(430 * sc))
            bh = int(round(280 * sc))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = 20.0 * sc
            oy = bh - 14.0 * sc
            pts = [(ox, oy)]
            for i in range(4):
                sx = ox + i * 95.0 * sc
                sy = oy - i * 48.0 * sc
                pts.append((sx, sy - 48.0 * sc))
                pts.append((sx + 95.0 * sc, sy - 48.0 * sc))
            pts.append((ox + 380.0 * sc, oy))
            dr.polygon(pts, fill=(24, 24, 24, 255))
            _draw_thick_round_polyline(dr, pts + [pts[0]], max(2.0, 6.0 * sc), (*accent_rgb, 255))
            for i in range(4):
                sx = ox + i * 95.0 * sc
                top_y = oy - (i + 1) * 48.0 * sc
                _draw_thick_round_segment(dr, (sx + 4 * sc, top_y), (sx + 92 * sc, top_y), max(2.0, 5 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox + 24 * sc, oy - 48 * sc), (ox + 24 * sc, oy - 108 * sc), max(2.0, 5 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox + 335 * sc, oy - 192 * sc), (ox + 335 * sc, oy - 252 * sc), max(2.0, 5 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox + 24 * sc, oy - 108 * sc), (ox + 335 * sc, oy - 252 * sc), max(2.0, 5 * sc), (255, 255, 255, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))
        elif kind == "bench":
            bw = int(round(180 * sc))
            bh = int(round(150 * sc))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = bw / 2.0
            oy = bh - 10.0 * sc
            dr.rounded_rectangle(
                (ox - 64 * sc, oy - 128 * sc, ox + 64 * sc, oy - 110 * sc),
                radius=max(2, int(round(5 * sc))),
                fill=(24, 24, 24, 255),
                outline=(255, 255, 255, 255),
                width=max(2, int(round(4.5 * sc))),
            )
            _draw_thick_round_segment(dr, (ox - 48 * sc, oy - 110 * sc), (ox - 48 * sc, oy - 78 * sc), max(2.0, 4.5 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox + 48 * sc, oy - 110 * sc), (ox + 48 * sc, oy - 78 * sc), max(2.0, 4.5 * sc), (255, 255, 255, 255))
            dr.rounded_rectangle(
                (ox - 70 * sc, oy - 78 * sc, ox + 70 * sc, oy - 60 * sc),
                radius=max(2, int(round(6 * sc))),
                fill=(38, 38, 38, 255),
                outline=(255, 255, 255, 255),
                width=max(2, int(round(4.5 * sc))),
            )
            _draw_thick_round_segment(dr, (ox - 62 * sc, oy - 74 * sc), (ox + 62 * sc, oy - 74 * sc), max(1.5, 3 * sc), (*accent_rgb, 255))
            _draw_thick_round_segment(dr, (ox - 48 * sc, oy - 60 * sc), (ox - 48 * sc, oy), max(2.0, 6 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox + 48 * sc, oy - 60 * sc), (ox + 48 * sc, oy), max(2.0, 6 * sc), (255, 255, 255, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))
        elif kind == "table_group":
            bw = max(64, int(round(500 * sc)))
            bh = max(64, int(round(260 * sc)))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = bw / 2.0
            oy = bh - 16.0 * sc
            seats = (-135.0, -45.0, 45.0, 135.0)
            for idx_s, sx_off in enumerate(seats):
                jitter = math.sin(lf * 0.9 + idx_s * 1.9) * 2.2
                duck = (4.0 if idx_s % 2 == 0 else 0.0) + abs(math.sin(lf * 0.4 + idx_s)) * 3.0
                dr.rounded_rectangle(
                    (ox + (sx_off - 26) * sc, oy - 155 * sc, ox + (sx_off + 26) * sc, oy - 85 * sc),
                    radius=max(2, int(round(8 * sc))),
                    fill=(24, 24, 24, 255),
                    outline=(255, 255, 255, 255),
                    width=max(2, int(round(3 * sc))),
                )
                fx_s = ox + (sx_off + jitter) * sc
                fy_s = oy + (-110.0 + duck) * sc
                dr.rounded_rectangle(
                    (fx_s - 19 * sc, fy_s - 56 * sc, fx_s + 19 * sc, fy_s + 6 * sc),
                    radius=max(3, int(round(14 * sc))),
                    fill=(255, 255, 255, 255),
                )
                _draw_thick_round_segment(dr, (fx_s - 14 * sc, fy_s - 44 * sc), (fx_s - 24 * sc, fy_s - 68 * sc), max(2.0, 8 * sc), (255, 255, 255, 255))
                _draw_thick_round_segment(dr, (fx_s + 14 * sc, fy_s - 44 * sc), (fx_s + 24 * sc, fy_s - 68 * sc), max(2.0, 8 * sc), (255, 255, 255, 255))
                hr_s = 22.0 * sc
                dr.ellipse((fx_s - hr_s, fy_s - 82 * sc - hr_s, fx_s + hr_s, fy_s - 82 * sc + hr_s), fill=(255, 255, 255, 255))
                for ex_o in (-9.0, 2.0):
                    er_s = 3.2 * sc
                    dr.ellipse((fx_s + ex_o * sc - er_s, fy_s - 85 * sc - er_s, fx_s + ex_o * sc + er_s, fy_s - 85 * sc + er_s), fill=(7, 8, 12, 255))
                _draw_thick_round_segment(dr, (fx_s - 9 * sc, fy_s - 73 * sc), (fx_s + 1 * sc, fy_s - 71 * sc), max(1.5, 2 * sc), (7, 8, 12, 255))
                _draw_thick_round_segment(dr, (fx_s + 22 * sc, fy_s - 98 * sc), (fx_s + 30 * sc, fy_s - 104 * sc), max(1.5, 2.5 * sc), (*accent_rgb, 255))
                _draw_thick_round_segment(dr, (fx_s + 24 * sc, fy_s - 88 * sc), (fx_s + 34 * sc, fy_s - 89 * sc), max(1.5, 2.5 * sc), (*accent_rgb, 255))
            dr.rounded_rectangle(
                (ox - 210 * sc, oy - 112 * sc, ox + 210 * sc, oy - 90 * sc),
                radius=max(2, int(round(6 * sc))),
                fill=(24, 24, 24, 255),
                outline=(255, 255, 255, 255),
                width=max(2, int(round(5 * sc))),
            )
            _draw_thick_round_segment(dr, (ox - 202 * sc, oy - 108 * sc), (ox + 202 * sc, oy - 108 * sc), max(2.0, 3 * sc), (*accent_rgb, 255))
            _draw_thick_round_segment(dr, (ox - 175 * sc, oy - 90 * sc), (ox - 175 * sc, oy), max(2.0, 8 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox + 175 * sc, oy - 90 * sc), (ox + 175 * sc, oy), max(2.0, 8 * sc), (255, 255, 255, 255))
            # Fallen cup on table
            dr.polygon(
                [
                    (ox - 94 * sc, oy - 130 * sc),
                    (ox - 78 * sc, oy - 124 * sc),
                    (ox - 82 * sc, oy - 114 * sc),
                    (ox - 98 * sc, oy - 120 * sc),
                ],
                fill=(255, 255, 255, 255),
            )
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))
        elif kind == "trash_bin":
            bw = max(120, int(round(720 * sc)))
            bh = max(120, int(round(360 * sc)))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = 500.0 * sc
            oy = bh - 24.0 * sc
            _draw_thick_round_segment(dr, (ox - 460 * sc, oy), (ox + 180 * sc, oy), max(2.0, 4 * sc), (255, 255, 255, 90))
            bin_poly = [(ox - 48 * sc, oy - 128 * sc), (ox - 36 * sc, oy), (ox + 36 * sc, oy), (ox + 48 * sc, oy - 128 * sc)]
            dr.polygon(bin_poly, fill=(24, 24, 24, 255))
            _draw_thick_round_polyline(dr, bin_poly + [bin_poly[0]], max(2.0, 5 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox - 54 * sc, oy - 128 * sc), (ox + 54 * sc, oy - 128 * sc), max(2.0, 6 * sc), (*accent_rgb, 255))
            _draw_thick_round_segment(dr, (ox - 16 * sc, oy - 104 * sc), (ox - 12 * sc, oy - 18 * sc), max(1.5, 3 * sc), (255, 255, 255, 115))
            _draw_thick_round_segment(dr, (ox + 16 * sc, oy - 104 * sc), (ox + 12 * sc, oy - 18 * sc), max(1.5, 3 * sc), (255, 255, 255, 115))

            def draw_crumpled(cpx: float, cpy: float, rot: float, sz: float) -> None:
                raw_pts = [(-sz, -sz * 0.2), (-sz * 0.3, -sz), (sz * 0.7, -sz * 0.7), (sz, sz * 0.2), (sz * 0.2, sz * 0.9), (-sz * 0.8, sz * 0.6)]
                r_pts = []
                ca, sa = math.cos(rot), math.sin(rot)
                for rx_p, ry_p in raw_pts:
                    r_pts.append((ox + (cpx + rx_p * ca - ry_p * sa) * sc, oy + (cpy + rx_p * sa + ry_p * ca) * sc))
                dr.polygon(r_pts, fill=(255, 255, 255, 255), outline=(7, 8, 12, 255))

            draw_crumpled(-150.0, -12.0, 0.3, 15.0)
            draw_crumpled(-95.0, -10.0, -0.5, 13.0)
            t_fly = ((lf % 48) - 10) / 34.0
            if 0.0 <= t_fly <= 1.0:
                start_x, start_y, land_x = -260.0, -200.0, -115.0
                fx_p = start_x + (land_x - start_x) * min(1.0, t_fly * 1.15)
                if t_fly < 0.7:
                    arc = t_fly / 0.7
                    fy_p = start_y + (-14.0 - start_y) * arc - math.sin(arc * math.pi) * 120.0
                else:
                    bounce = (t_fly - 0.7) / 0.3
                    fy_p = -14.0 - math.sin(bounce * math.pi) * 26.0
                draw_crumpled(fx_p, fy_p, lf * 0.28, 16.0)
                _draw_thick_round_segment(dr, (ox + (fx_p - 34) * sc, oy + (fy_p - 13) * sc), (ox + (fx_p - 16) * sc, oy + (fy_p - 6) * sc), max(1.5, 3 * sc), (*accent_rgb, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))
        elif kind == "phone_glow":
            # Layer 1: Angled handheld phone + face-glow cone at scroller's hands
            bw = max(90, int(round(140 * sc)))
            bh = max(110, int(round(170 * sc)))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = bw / 2.0
            oy = bh - 36.0 * sc
            dr.polygon(
                [(ox - 12 * sc, oy - 18 * sc), (ox - 54 * sc, oy - 118 * sc), (ox + 44 * sc, oy - 118 * sc), (ox + 12 * sc, oy - 18 * sc)],
                fill=(*accent_rgb, 56),
            )
            dr.rounded_rectangle(
                (ox - 16 * sc, oy - 30 * sc, ox + 16 * sc, oy + 26 * sc),
                radius=max(2, int(round(6 * sc))),
                fill=(7, 8, 12, 255),
                outline=(255, 255, 255, 255),
                width=max(2, int(round(3.2 * sc))),
            )
            dr.rounded_rectangle(
                (ox - 12 * sc, oy - 24 * sc, ox + 12 * sc, oy + 20 * sc),
                radius=max(1, int(round(3.5 * sc))),
                fill=(24, 24, 24, 255),
                outline=(*accent_rgb, 255),
                width=max(1, int(round(2.0 * sc))),
            )
            dr.rectangle((ox - 5 * sc, oy - 27.5 * sc, ox + 5 * sc, oy - 25.5 * sc), fill=(255, 255, 255, 255))
            dr.rounded_rectangle((ox - 9 * sc, oy - 18 * sc, ox + 4 * sc, oy - 13 * sc), radius=max(1, int(round(1.5 * sc))), fill=(255, 255, 255, 200))
            dr.rounded_rectangle((ox - 4 * sc, oy - 10 * sc, ox + 9 * sc, oy - 5 * sc), radius=max(1, int(round(1.5 * sc))), fill=(*accent_rgb, 255))
            dr.rounded_rectangle((ox - 9 * sc, oy - 2 * sc, ox + 3 * sc, oy + 3 * sc), radius=max(1, int(round(1.5 * sc))), fill=(255, 255, 255, 180))
            dr.rounded_rectangle((ox - 3 * sc, oy + 6 * sc, ox + 9 * sc, oy + 11 * sc), radius=max(1, int(round(1.5 * sc))), fill=(*accent_rgb, 255))
            # Stationary two-thumb grip on bezels
            dr.ellipse((ox - 19 * sc, oy + 1 * sc, ox - 11 * sc, oy + 13 * sc), fill=(255, 255, 255, 255))
            dr.ellipse((ox + 11 * sc, oy + 1 * sc, ox + 19 * sc, oy + 13 * sc), fill=(255, 255, 255, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))

            # Layer 2: Diagonal projection beam + Obsidian-Glass Chat Conversation Card
            ct = scenic.get("chatThread")
            if isinstance(ct, dict):
                enter_p = _ease_out_cubic(min(1.0, lf / 12.0))
                if enter_p > 0.04:
                    ov_card = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
                    dc = ImageDraw.Draw(ov_card)
                    card_cx = float(ct["cardX"])
                    card_cy = float(ct["cardY"])
                    card_w = float(ct["cardW"])
                    card_h = float(ct["cardH"])
                    c_left = card_cx - card_w * 0.5
                    c_top = card_cy - card_h * 0.5
                    c_right = card_cx + card_w * 0.5
                    c_bot = card_cy + card_h * 0.5
                    is_card_above_phone = py - c_bot > 40.0
                    beam_x = card_cx if is_card_above_phone else (c_left + 6.0 if card_cx >= px else c_right - 6.0)
                    alpha_c = int(round(enter_p * 240))
                    if is_card_above_phone:
                        dc.polygon(
                            [(px - 16.0 * sc, py - 10.0 * sc), (c_left + 44.0, c_bot), (c_right - 44.0, c_bot), (px + 16.0 * sc, py - 10.0 * sc)],
                            fill=(*accent_rgb, int(round(enter_p * 32))),
                        )
                    else:
                        dc.polygon(
                            [(px, py - 16.0 * sc), (beam_x, c_top + 26.0), (beam_x, c_bot - 26.0), (px, py + 16.0 * sc)],
                            fill=(*accent_rgb, int(round(enter_p * 32))),
                        )
                    ct_tone = str(ct.get("contrastTone") or "none")
                    is_right_c = ct_tone == "right"
                    is_wrong_c = ct_tone == "wrong"
                    border_col = (*accent_rgb, alpha_c) if is_right_c else ((255, 255, 255, int(round(alpha_c * 0.68))) if is_wrong_c else (*AMBER_GOLD_RGB, int(round(alpha_c * 0.80))))
                    dc.rounded_rectangle(
                        (c_left - 4, c_top - 4, c_right + 4, c_bot + 4),
                        radius=22,
                        outline=(*AMBER_GOLD_RGB, int(round(enter_p * (34 if is_wrong_c else 68)))),
                        width=8,
                    )
                    dc.rounded_rectangle(
                        (c_left, c_top, c_right, c_bot),
                        radius=20,
                        fill=(7, 8, 12, alpha_c),
                        outline=border_col,
                        width=4 if is_right_c else 3,
                    )
                    contact_txt = str(ct.get("contactLabel") or "").strip()
                    status_txt = str(ct.get("statusLabel") or "").strip()
                    has_header = bool(contact_txt or status_txt)
                    header_h = 56.0 if has_header else 18.0
                    font_hdr = self._get_font(22)
                    font_st = self._get_font(16)
                    font_msg = self._get_font(24)
                    if has_header:
                        dc.rounded_rectangle((c_left + 2, c_top + 2, c_right - 2, c_top + header_h), radius=14, fill=(24, 24, 24, alpha_c))
                        dc.rectangle((c_left + 2, c_top + header_h - 12, c_right - 2, c_top + header_h), fill=(24, 24, 24, alpha_c))
                        if contact_txt:
                            dc.ellipse((c_left + 20, c_top + header_h * 0.5 - 14, c_left + 48, c_top + header_h * 0.5 + 14), fill=(38, 38, 38, alpha_c), outline=(255, 255, 255, alpha_c), width=2)
                            try:
                                dc.text((c_left + 58, c_top + header_h * 0.5), contact_txt, font=font_hdr, fill=(255, 255, 255, alpha_c), anchor="lm")
                            except ValueError:
                                dc.text((c_left + 58, c_top + header_h * 0.5 - 10), contact_txt, font=font_hdr, fill=(255, 255, 255, alpha_c))
                        if status_txt:
                            s_bb = dc.textbbox((0, 0), status_txt, font=font_st)
                            s_w = min(270.0, float(s_bb[2] - s_bb[0]) + 32.0)
                            s_left = c_right - s_w - 14.0
                            s_top = c_top + 13.0
                            dc.rounded_rectangle((s_left, s_top, s_left + s_w, s_top + 30.0), radius=8, fill=(*accent_rgb, alpha_c) if is_right_c else (38, 38, 38, alpha_c))
                            st_col = (*BG_RGB, alpha_c) if is_right_c else ((*accent_rgb, alpha_c) if is_wrong_c else (255, 255, 255, alpha_c))
                            try:
                                dc.text((s_left + s_w * 0.5, c_top + header_h * 0.5), status_txt, font=font_st, fill=st_col, anchor="mm")
                            except ValueError:
                                dc.text((s_left + 12, c_top + 20), status_txt, font=font_st, fill=st_col)

                    msgs_list = ct.get("messages") or []
                    is_compact_msg = (not has_header) and len(msgs_list) == 1
                    cur_y = c_top + (header_h + 20.0 if has_header else 24.0)
                    max_bub_w = (card_w - 44.0) if is_compact_msg else (card_w - 76.0)
                    for m_idx, msg in enumerate(msgs_list):
                        m_start = 3 + m_idx * 7
                        m_p = _ease_out_cubic(max(0.0, min(1.0, (lf - m_start) / 10.0)))
                        if m_p <= 0.01:
                            continue
                        wrapped = wrap_bubble_lines(str(msg.get("text") or ""), max_chars=(34 if is_compact_msg else 26), max_lines=2)
                        if not wrapped:
                            continue
                        longest_w = max(float(dc.textbbox((0, 0), ln, font=font_msg)[2] - dc.textbbox((0, 0), ln, font=font_msg)[0]) for ln in wrapped)
                        b_w = min(max_bub_w, max(132.0, longest_w + 44.0))
                        b_h = 24.0 + len(wrapped) * 30.0
                        is_out = msg.get("who") == "a"
                        b_left = (c_left + (card_w - b_w) * 0.5) if is_compact_msg else ((c_right - 24.0 - b_w) if is_out else (c_left + 24.0))
                        y_off_m = (c_top + (card_h - b_h) * 0.5 if is_compact_msg else cur_y) + (1.0 - m_p) * 14.0
                        m_alpha = int(round(enter_p * m_p * 255))
                        if is_out:
                            dc.rounded_rectangle((b_left, y_off_m, b_left + b_w, y_off_m + b_h), radius=14, fill=(*accent_rgb, m_alpha))
                            t_col_m = (*BG_RGB, m_alpha)
                        else:
                            dc.rounded_rectangle((b_left, y_off_m, b_left + b_w, y_off_m + b_h), radius=14, fill=(24, 24, 24, m_alpha), outline=(255, 255, 255, int(round(m_alpha * 0.55))), width=2)
                            t_col_m = (255, 255, 255, m_alpha)
                        for l_i, ln_txt in enumerate(wrapped):
                            ty_m = y_off_m + 12.0 + (l_i + 0.5) * 30.0
                            try:
                                if is_compact_msg:
                                    dc.text((b_left + b_w * 0.5, ty_m), ln_txt, font=font_msg, fill=t_col_m, anchor="mm")
                                else:
                                    dc.text((b_left + 22.0, ty_m), ln_txt, font=font_msg, fill=t_col_m, anchor="lm")
                            except ValueError:
                                dc.text((b_left + 22.0, ty_m - 12.0), ln_txt, font=font_msg, fill=t_col_m)
                        cur_y += b_h + 14.0
                    self._alpha_paste_np(canvas_u8, ov_card, 0, 0)
        elif kind == "puppet_strings":
            tx = float(scenic.get("targetX") or (px + 280.0))
            ty = float(scenic.get("targetY") or (py + 180.0))
            ov = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            sway = math.sin(lf * 0.24) * 10.0
            hand_pts = [(px + facing * 64.0, py - 8.0 + sway), (px + facing * 124.0, py - 2.0 - sway)]
            tgt_pts = [(tx - 28.0, ty - 38.0), (tx + 22.0, ty + 16.0), (tx - 16.0, ty + 22.0), (tx + 32.0, ty - 26.0)]
            for idx_s, tpt in enumerate(tgt_pts):
                hpt = hand_pts[idx_s % 2]
                for seg in range(8):
                    if seg % 2 == 1:
                        continue
                    t0, t1 = seg / 8.0, (seg + 0.65) / 8.0
                    p0 = (hpt[0] + (tpt[0] - hpt[0]) * t0, hpt[1] + (tpt[1] - hpt[1]) * t0)
                    p1 = (hpt[0] + (tpt[0] - hpt[0]) * t1, hpt[1] + (tpt[1] - hpt[1]) * t1)
                    _draw_thick_round_segment(dr, p0, p1, 3.5, (*accent_rgb, 240))
            _draw_thick_round_segment(dr, (hand_pts[0][0] - 10.0, hand_pts[0][1]), (hand_pts[1][0] + 10.0, hand_pts[1][1]), 6.0, (255, 255, 255, 255))
            self._alpha_paste_np(canvas_u8, ov, 0, 0)
        elif kind == "pedestal":
            bw = max(120, int(round(230 * sc)))
            bh = max(80, int(round(130 * sc)))
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox = bw / 2.0
            oy = bh - 12.0 * sc
            dr.rounded_rectangle(
                (ox - 95 * sc, oy - 96 * sc, ox + 95 * sc, oy),
                radius=max(2, int(round(6 * sc))),
                fill=(24, 24, 24, 255),
                outline=(255, 255, 255, 255),
                width=max(2, int(round(5 * sc))),
            )
            dr.rectangle((ox - 95 * sc, oy - 96 * sc, ox + 95 * sc, oy - 82 * sc), fill=(*accent_rgb, 255))
            font_num = self._get_font(max(20, int(round(42 * sc))))
            try:
                dr.text((ox, oy - 42 * sc), "#1", font=font_num, fill=(*accent_rgb, 255), anchor="mm")
            except ValueError:
                dr.text((ox - 24 * sc, oy - 62 * sc), "#1", font=font_num, fill=(*accent_rgb, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))
        elif kind == "gossip_arcs":
            tx = float(scenic.get("targetX") or (px + 220.0))
            dx_g = tx - px
            ov = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            count = 4
            for i in range(count):
                p = ((lf * 0.04) + i / float(count)) % 1.0
                r = (24.0 + p * min(220.0, abs(dx_g) * 0.9)) * sc
                alpha_v = int(round((1.0 - p) * 215))
                col_g = (*accent_rgb, alpha_v) if i % 2 == 0 else (255, 255, 255, alpha_v)
                a0, a1 = (-0.55, 0.55) if facing > 0 else (math.pi - 0.55, math.pi + 0.55)
                arc_pts = [(px + math.cos(a0 + (a1 - a0) * (s / 12.0)) * r, py + math.sin(a0 + (a1 - a0) * (s / 12.0)) * r) for s in range(13)]
                for s_i in range(0, len(arc_pts) - 1, 2):
                    _draw_thick_round_segment(dr, arc_pts[s_i], arc_pts[s_i + 1], 5.0 * sc, col_g)
            self._alpha_paste_np(canvas_u8, ov, 0, 0)
        elif kind == "clock_giant":
            bw = max(140, int(round(230 * sc)))
            bh = bw
            ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ov)
            ox, oy = bw / 2.0, bh / 2.0
            r_clk = 96.0 * sc
            dr.ellipse((ox - r_clk, oy - r_clk, ox + r_clk, oy + r_clk), fill=(7, 8, 12, 255), outline=(*accent_rgb, 255), width=max(3, int(round(10 * sc))))
            for i in range(12):
                ang = (i * math.pi) / 6.0
                _draw_thick_round_segment(
                    dr,
                    (ox + math.cos(ang) * 74 * sc, oy + math.sin(ang) * 74 * sc),
                    (ox + math.cos(ang) * 86 * sc, oy + math.sin(ang) * 86 * sc),
                    max(2.0, 5 * sc),
                    (255, 255, 255, 255),
                )
            min_ang = lf * 0.14 - math.pi / 2.0
            hr_ang = lf * 0.025 - math.pi / 2.0
            _draw_thick_round_segment(dr, (ox, oy), (ox + math.cos(hr_ang) * 44 * sc, oy + math.sin(hr_ang) * 44 * sc), max(2.0, 7 * sc), (255, 255, 255, 255))
            _draw_thick_round_segment(dr, (ox, oy), (ox + math.cos(min_ang) * 68 * sc, oy + math.sin(min_ang) * 68 * sc), max(2.0, 5 * sc), (*accent_rgb, 255))
            c_r = 8.0 * sc
            dr.ellipse((ox - c_r, oy - c_r, ox + c_r, oy + c_r), fill=(*accent_rgb, 255))
            self._alpha_paste_np(canvas_u8, ov, int(round(px - ox)), int(round(py - oy)))

    def _draw_room_setting_onto(self, canvas_u8: Any, room_setting: str, contrast_tone: str, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        if room_setting != "conversation_room":
            return
        from PIL import Image, ImageDraw
        ov = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        fy = int(self.floor_y)
        dr.rectangle((-int(self.width * 0.5), fy, int(self.width * 1.5), int(self.height * 1.5)), fill=(255, 255, 255, 18))
        base_col = (255, 255, 255, 82) if contrast_tone == "wrong" else ((*accent_rgb, 105) if contrast_tone == "right" else (255, 255, 255, 56))
        dr.line((-int(self.width * 0.5), fy, int(self.width * 1.5), fy), fill=base_col, width=3)
        wall_top = fy - (700 if self.is_vertical else 480)
        pad_x = int(self.width * 0.07)
        for px in (pad_x, pad_x + 26, self.width - pad_x, self.width - pad_x - 26):
            dr.line((px, wall_top, px, fy), fill=(255, 255, 255, 36), width=3)
        win_w = 250 if self.is_vertical else 280
        win_h = 210 if self.is_vertical else 170
        wx = int(self.width * 0.5 - win_w / 2)
        wy = fy - (590 if self.is_vertical else 400)
        wfill = (0, 0, 0, 115) if contrast_tone == "wrong" else ((*accent_rgb, 30) if contrast_tone == "right" else (255, 255, 255, 15))
        dr.rounded_rectangle((wx, wy, wx + win_w, wy + win_h), radius=6, fill=wfill, outline=(255, 255, 255, 45), width=3)
        dr.line((wx + win_w // 2, wy, wx + win_w // 2, wy + win_h), fill=(255, 255, 255, 45), width=3)
        dr.line((wx, wy + win_h // 2, wx + win_w, wy + win_h // 2), fill=(255, 255, 255, 45), width=3)
        self._alpha_paste_np(canvas_u8, ov, 0, 0)

    def _draw_barrier_wall_onto(self, canvas_u8: Any, barrier: str, progress: float, local_frame: int, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        if barrier == "none":
            return
        from PIL import Image, ImageDraw
        ov = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        cx = self.width * 0.5
        wall_w = 96.0 if self.is_vertical else 86.0
        brick_h = 48.0 if self.is_vertical else 38.0
        rows = 12
        full_h = rows * brick_h
        fy = self.floor_y

        if barrier == "gone":
            for dx, dy, bw, bh in ((-62, -6, 20, 11), (-34, -9, 26, 14), (-4, -5, 18, 9), (26, -10, 28, 13), (58, -6, 22, 11)):
                dr.rounded_rectangle((cx + dx - bw / 2, fy + dy - bh / 2, cx + dx + bw / 2, fy + dy + bh / 2), radius=3, fill=(38, 38, 38, 255), outline=(7, 8, 12, 255), width=2)
            self._alpha_paste_np(canvas_u8, ov, 0, 0)
            return

        if barrier == "breaking":
            p = _clamp01(progress)
            fade = int(round((1.0 - p * 0.65) * 255))
            for row in range(rows):
                y_base = fy - (row + 0.5) * brick_h
                cols = 2 if row % 2 == 0 else 3
                bw = wall_w / cols - 4.0
                for col in range(cols):
                    bx = cx - wall_w / 2.0 + col * (wall_w / cols) + bw / 2.0 + 2.0
                    d_dir = -1.0 if bx < cx else 1.0
                    spread = (40.0 + row * 12.0 + (col % 2) * 28.0) * p * p
                    drop = p * p * (260.0 + row * 24.0) - p * (1.0 - p) * (140.0 + row * 14.0)
                    px = bx + d_dir * spread
                    py = min(fy - 8.0, y_base + drop)
                    col_fill = (38, 38, 38, fade) if row % 2 == 0 else (24, 24, 24, fade)
                    dr.rounded_rectangle((px - bw / 2, py - brick_h / 2 + 2, px + bw / 2, py + brick_h / 2 - 2), radius=4, fill=col_fill, outline=(7, 8, 12, fade), width=2)
            self._alpha_paste_np(canvas_u8, ov, 0, 0)
            return

        jitter = math.sin(local_frame * 1.8) * 2.5 if barrier == "cracking" else 0.0
        vis_rows = max(1, int(math.ceil(rows * progress))) if barrier == "growing" else rows
        for row in range(vis_rows):
            ry = fy - (row + 1) * brick_h
            cols = 3 if row % 2 == 1 else 2
            cw = wall_w / cols
            for col in range(cols):
                bx = cx + jitter - wall_w / 2.0 + col * cw
                cfill = (38, 38, 38, 255) if (row + col) % 2 == 0 else (24, 24, 24, 255)
                dr.rounded_rectangle((bx + 1.5, ry + 1.5, bx + cw - 1.5, ry + brick_h - 1.5), radius=4, fill=cfill, outline=(7, 8, 12, 255), width=3)

        if barrier == "cracking":
            cd = full_h * (0.35 + 0.65 * progress)
            pts = [
                (cx + jitter + 2, fy - full_h),
                (cx + jitter - 18, fy - full_h + cd * 0.25),
                (cx + jitter + 14, fy - full_h + cd * 0.50),
                (cx + jitter - 16, fy - full_h + cd * 0.78),
                (cx + jitter + 6, fy - full_h + cd),
            ]
            dr.line(pts, fill=(*accent_rgb, 255), width=5)
        self._alpha_paste_np(canvas_u8, ov, 0, 0)

    def _draw_contrast_badge_onto(self, canvas_u8: Any, contrast_tone: str, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        if contrast_tone == "none":
            return
        from PIL import Image, ImageDraw
        ov = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        r = 32 if self.is_vertical else 24
        cx = self.width - (82 if self.is_vertical else 68)
        cy = 148 if self.is_vertical else 88
        is_right = contrast_tone == "right"
        fill_col = (*accent_rgb, 255) if is_right else (7, 8, 12, 240)
        outline_col = (*accent_rgb, 255) if is_right else (255, 255, 255, 255)
        stroke_col = (7, 8, 12, 255) if is_right else (255, 255, 255, 255)
        dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=fill_col, outline=outline_col, width=5)
        if contrast_tone == "wrong":
            s = int(r * 0.38)
            dr.line((cx - s, cy - s, cx + s, cy + s), fill=stroke_col, width=7)
            dr.line((cx + s, cy - s, cx - s, cy + s), fill=stroke_col, width=7)
        elif contrast_tone == "pause":
            dx, h = int(r * 0.22), int(r * 0.38)
            dr.line((cx - dx, cy - h, cx - dx, cy + h), fill=stroke_col, width=7)
            dr.line((cx + dx, cy - h, cx + dx, cy + h), fill=stroke_col, width=7)
        elif is_right:
            dr.line([(cx - int(r * 0.38), cy + int(r * 0.04)), (cx - int(r * 0.1), cy + int(r * 0.34)), (cx + int(r * 0.4), cy - int(r * 0.28))], fill=stroke_col, width=7)
        self._alpha_paste_np(canvas_u8, ov, 0, 0)

    def _load_illustrated_cover_pil(self, chosen: Dict[str, str]) -> Any:
        """Loads and cover-crops a 9:16 noir comic illustration (local asset, data URI, or HTTP URL)."""
        import base64
        import io
        import urllib.request
        from PIL import Image

        cache_key = chosen.get("scene_id") if chosen.get("scene_id") != "custom" else chosen.get("url", "")
        if not cache_key:
            return None
        if cache_key in self._illustrated_cache:
            return self._illustrated_cache[cache_key]

        raw_img = None
        fname = chosen.get("filename") or ""
        url = chosen.get("url") or ""
        try:
            if fname and self._unspoken_asset_dir is not None:
                local_path = self._unspoken_asset_dir / fname
                if not local_path.is_file():
                    sid = chosen.get("scene_id") or ""
                    if sid:
                        matches = sorted(self._unspoken_asset_dir.glob(f"unspoken_{sid}_*.jpg"))
                        if matches:
                            local_path = matches[0]
                if local_path.is_file():
                    raw_img = Image.open(local_path).convert("RGB")
            elif url.startswith("data:image/") and "," in url:
                _, b64 = url.split(",", 1)
                raw_img = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")
            elif url.startswith(("https://", "http://")):
                req = urllib.request.Request(url, headers={"User-Agent": "UnspokenStandardWorker/1.0"})
                with urllib.request.urlopen(req, timeout=12) as resp:
                    raw_img = Image.open(io.BytesIO(resp.read())).convert("RGB")
        except Exception:
            raw_img = None

        if raw_img is None:
            self._illustrated_cache[cache_key] = None
            return None

        iw, ih = raw_img.size
        src_ratio = iw / max(1.0, float(ih))
        dst_ratio = self.width / max(1.0, float(self.height))
        if src_ratio > dst_ratio:
            sw = ih * dst_ratio
            sx = (iw - sw) * 0.5
            crop_box = (sx, 0.0, sx + sw, float(ih))
        else:
            sh = iw / max(0.01, dst_ratio)
            sy = max(0.0, (ih - sh) * 0.36)
            crop_box = (0.0, sy, float(iw), sy + sh)

        fitted = raw_img.resize((self.width, self.height), Image.Resampling.LANCZOS, box=crop_box)
        if len(self._illustrated_cache) > 24:
            self._illustrated_cache.clear()
        self._illustrated_cache[cache_key] = fitted
        return fitted

    def render_frame_rgb_bytes(self, frame_idx: int, silent_mode: bool = False) -> bytes:
        import numpy as np
        from PIL import Image

        beat_idx, beat, local_frame = find_beat_at_frame(self.items, frame_idx)
        beat_item = self.items[beat_idx] if self.items else None
        beat_dur_frames = max(1, (beat_item["end_frame"] - beat_item["start_frame"])) if beat_item else 60
        sc = beat.get("sectionCard")
        if isinstance(sc, dict) and str(sc.get("title") or "").strip():
            timeline_is_devil = any(
                sanitize_lighting(it["beat"].get("lighting")) == "horror"
                or any(
                    str(f.get("accessory") or "") == "devil"
                    or sanitize_pose(f.get("pose")) in ("devil_scare", "devil_taunt", "devil_threat")
                    for f in (it["beat"].get("figures") or [])
                )
                for it in self.items
            )
            return self._render_section_card_rgb_bytes(sc, local_frame, beat_dur_frames, accent_rgb=DEVIL_PURPLE_RGB if timeline_is_devil else ACCENT_RGB)
        raw_figs = list(beat.get("figures") or [])
        if len(raw_figs) == 1:
            f0 = dict(raw_figs[0])
            p0 = sanitize_pose(f0.get("pose"))
            partner_map = {
                "punch": ("fall_shock", "shocked", None),
                "walk_and_punch": ("fall_shock", "shocked", None),
                "hug": ("hug", "happy", None),
                "kiss": ("kiss", "in_love", None),
                "argue": ("argue", "angry", None),
                "whisper": ("listen", "curious", None),
                "pull_strings": ("cower_small", "anxious", 0.76),
                "gossip_whisper": ("turn_away", "sad", None),
                "door_slam": ("step_back", "shocked", None),
                "devil_scare": ("fall_shock", "shocked", None),
                "devil_threat": ("cower_small", "anxious", 0.82),
                "devil_taunt": ("scared", "anxious", None),
            }
            if p0 in partner_map:
                p_pose, p_emo, p_scale = partner_map[p0]
                partner_at = "left" if f0.get("at") == "right" else "right"
                f0["at"] = "right" if f0.get("at") == "right" else "left"
                p_fig: Dict[str, Any] = {"who": "b", "pose": p_pose, "at": partner_at, "emotion": p_emo}
                if p_scale is not None:
                    p_fig["scale"] = p_scale
                figs = [f0, p_fig]
            else:
                figs = raw_figs
        else:
            figs = raw_figs
        is_manual = beat.get("manualOverride") is True
        dlg = detect_dialogue_info(beat)
        if is_manual:
            figs = raw_figs
        elif dlg and dlg.get("who") == "b" and not any(f.get("who") == "b" for f in figs) and len(figs) > 0:
            f0_mod = dict(figs[0])
            f0_mod["at"] = "left"
            figs = [
                f0_mod,
                {
                    "who": "b",
                    "pose": "think" if dlg.get("kind") == "thought" else "talk",
                    "at": "right",
                    "emotion": "curious" if dlg.get("kind") == "thought" else "confident",
                },
            ]
        same_at = len(figs) == 2 and figs[0].get("at") == figs[1].get("at")

        is_pair = len(figs) == 2
        poses_set = {sanitize_pose(f.get("pose")) for f in figs}
        is_hug_pair = is_pair and figs[0].get("pose") == "hug" and figs[1].get("pose") == "hug"
        is_kiss_pair = is_pair and figs[0].get("pose") == "kiss" and figs[1].get("pose") == "kiss"
        is_whisper_pair = is_pair and ("whisper" in poses_set)
        is_approach_pair = is_pair and ("walk_toward" in poses_set and not is_hug_pair and not is_kiss_pair)
        is_walk_punch_pair = is_pair and ("walk_and_punch" in poses_set)
        is_punch_pair = is_pair and ("punch" in poses_set or is_walk_punch_pair)
        is_argue_pair = is_pair and ("argue" in poses_set or "shout" in poses_set)
        raw_camera = sanitize_camera(beat.get("camera"))
        raw_bubbles = beat.get("speechBubbles")
        active_bubbles: List[Dict[str, Any]] = []
        if isinstance(raw_bubbles, list) and len(raw_bubbles) > 0:
            for sb in raw_bubbles[:2]:
                if isinstance(sb, dict) and str(sb.get("text") or "").strip():
                    active_bubbles.append({
                        "who": "b" if sb.get("who") == "b" else "a",
                        "text": str(sb.get("text")).strip()[:MAX_SPEECH_BUBBLE_CHARS],
                        "style": sb.get("style") if sb.get("style") in ("normal", "shout", "question", "check", "thought") else "normal",
                    })
        elif dlg and not is_manual:
            active_bubbles.append({
                "who": dlg["who"],
                "text": str(dlg["text"])[:MAX_SPEECH_BUBBLE_CHARS],
                "style": "thought" if dlg.get("kind") == "thought" else "normal",
            })

        has_shout_fx = any(
            sanitize_pose(f.get("pose")) == "shout" or sanitize_figure_fx(f.get("fx")) == "dragon_shout"
            for f in figs
        )
        has_door_slam = "door_slam" in poses_set
        has_open_door = "open_door" in poses_set
        has_climb_stairs = "climb_stairs" in poses_set
        has_sit_think = "sit_think" in poses_set
        has_litter_trash = "litter_trash" in poses_set
        has_scroll_phone = "scroll_phone" in poses_set
        has_pull_strings = "pull_strings" in poses_set
        has_brag_tall = "brag_tall" in poses_set
        has_gossip_whisper = "gossip_whisper" in poses_set
        requested_scenic = sanitize_scenic_action(beat.get("scenicAction"))
        is_table_group_scene = requested_scenic == "table_group"
        is_pedestal_scene = requested_scenic == "pedestal" or has_brag_tall
        has_any_scenic_scene = (
            requested_scenic != "none"
            or has_door_slam
            or has_open_door
            or has_climb_stairs
            or has_sit_think
            or has_litter_trash
            or has_scroll_phone
            or has_pull_strings
            or has_brag_tall
            or has_gossip_whisper
        )
        block_close_or_overhead = (
            raw_camera == "overhead"
            and has_any_scenic_scene
        ) or (
            raw_camera == "close_up_eyes"
            and requested_scenic in ("phone_glow", "table_group")
        )
        camera = "normal" if block_close_or_overhead else raw_camera

        approach_p = _ease_out_cubic(min(1.0, local_frame / 38.0))
        punch_phase = max(0, local_frame - 26) if is_walk_punch_pair else (local_frame % 42)
        if is_punch_pair:
            if is_walk_punch_pair:
                punch_impact = max(0.0, 1.0 - (local_frame - 36) / 13.0) if 36 <= local_frame <= 49 else 0.0
            else:
                punch_impact = max(0.0, 1.0 - (punch_phase - 14) / 12.0) if 14 <= punch_phase <= 26 else 0.0
        else:
            punch_impact = 0.0
        door_slam_impact = max(0.0, 1.0 - (local_frame - 13) / 11.0) if (has_door_slam and 13 <= local_frame <= 24) else 0.0

        is_first_beat = (beat_idx == 0)
        beat_ratio = _clamp01(local_frame / float(beat_dur_frames))
        is_reveal_or_key = (
            has_door_slam
            or is_punch_pair
            or has_shout_fx
            or "devil_scare" in poses_set
            or "devil_threat" in poses_set
            or "fall_shock" in poses_set
            or str(beat.get("prop") or "none") in ("exclamation", "lightning", "warning", "lightbulb", "key", "check")
        )
        smooth_ratio = _ease_in_out_cubic(beat_ratio)
        if camera == "close_up_eyes":
            camera_zoom = (2.22 if self.is_vertical else 1.92) + _ease_in_out_cubic(min(1.0, local_frame / 28.0)) * 0.16
        elif camera == "wide":
            camera_zoom = 0.86 + smooth_ratio * (0.05 if self.is_vertical else 0.055)
        elif camera == "low_angle":
            camera_zoom = (1.08 if self.is_vertical else 1.07) + smooth_ratio * (0.045 if self.is_vertical else 0.04)
        elif camera == "overhead":
            camera_zoom = 1.0 + smooth_ratio * 0.045
        elif not self.is_vertical:
            if is_reveal_or_key:
                punch_start = 10 if has_door_slam else (26 if is_walk_punch_pair else 0)
                punch_in_t = _ease_in_out_cubic(max(0.0, min(1.0, (local_frame - punch_start) / 14.0)))
                hold_decay = _ease_in_out_cubic(_clamp01((local_frame - punch_start - 28) / 34.0)) if local_frame > punch_start + 28 else 0.0
                camera_zoom = 1.0 + punch_in_t * 0.13 - hold_decay * 0.03
            elif is_first_beat:
                camera_zoom = 1.0 + smooth_ratio * 0.065
            else:
                subtle_amp = 0.065 if (beat_idx % 2 == 0) else 0.048
                camera_zoom = 1.0 + smooth_ratio * subtle_amp
        else:
            if is_first_beat:
                camera_zoom = 1.0 + smooth_ratio * 0.075
            else:
                subtle_amp = 0.075 if (beat_idx % 2 == 0) else 0.055
                camera_zoom = 1.0 + smooth_ratio * subtle_amp
        devil_scare_impact = (
            max(0.0, 1.0 - (local_frame - 6) / 14.0) if ("devil_scare" in poses_set and 6 <= local_frame <= 20)
            else (max(0.0, 1.0 - (local_frame - 8) / 10.0) * 0.45 if ("devil_threat" in poses_set and 8 <= local_frame <= 18) else 0.0)
        )
        # Keep only crisp physical impact shakes; eliminate jittery continuous shout shake
        impact_mag = max(punch_impact, door_slam_impact * 0.72, devil_scare_impact * 0.65)
        shake_x = math.sin(local_frame * 2.6) * impact_mag * (10.0 if self.is_vertical else 12.0) if impact_mag > 0.08 else 0.0
        shake_y = math.cos(local_frame * 2.9) * impact_mag * (6.0 if self.is_vertical else 7.0) if impact_mag > 0.08 else 0.0

        is_triple = len(figs) == 3
        fig_positions: List[Dict[str, Any]] = []
        for idx, fig in enumerate(figs):
            pose = sanitize_pose(fig.get("pose"))
            if is_triple:
                t_slot = (0.19 if self.is_vertical else 0.21) if idx == 0 else (0.5 if idx == 1 else (0.81 if self.is_vertical else 0.79))
                fx = self.width * t_slot
            else:
                fx = _get_slot_x(str(fig.get("at") or "center"), self.width, self.is_vertical)
            if same_at:
                fx += (-155.0 if self.is_vertical else -195.0) if idx == 0 else (155.0 if self.is_vertical else 195.0)
            is_left_side = (idx == 0) if is_triple else (is_pair and ((idx == 0) if same_at else (fig.get("at") == "left" or (fig.get("at") == "center" and idx == 0))))
            is_right_side = (idx == 2) if is_triple else (is_pair and not is_left_side)
            fy = 1310.0 if self.is_vertical else 825.0

            if is_hug_pair:
                target_off = 94.0 if self.is_vertical else 84.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * _ease_out_cubic(min(1.0, local_frame / 28.0))
            elif is_kiss_pair:
                target_off = 104.0 if self.is_vertical else 92.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * _ease_out_cubic(min(1.0, local_frame / 30.0))
            elif is_whisper_pair and not isinstance(beat.get("bystanderGroup"), dict):
                target_off = 116.0 if self.is_vertical else 112.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * _ease_out_cubic(min(1.0, local_frame / 24.0))
            elif is_approach_pair:
                target_off = 148.0 if self.is_vertical else 162.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * approach_p
            elif is_walk_punch_pair:
                target_off = 136.0 if self.is_vertical else 146.0
                if pose == "walk_and_punch":
                    start_x = self.width * (0.16 if is_left_side else 0.84)
                    end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                    fx = start_x + (end_x - start_x) * _ease_out_cubic(min(1.0, local_frame / 26.0))
                else:
                    base_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                    fx = base_x + (-1.0 if is_left_side else 1.0) * punch_impact * (48.0 if self.is_vertical else 58.0)
            elif is_punch_pair:
                target_off = 138.0 if self.is_vertical else 148.0
                base_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (base_x - fx) * _ease_out_cubic(min(1.0, local_frame / 16.0))
                if pose != "punch" and punch_impact > 0.0:
                    fx += (-1.0 if is_left_side else 1.0) * punch_impact * (32.0 if self.is_vertical else 38.0)
            elif is_argue_pair:
                target_off = 265.0 if self.is_vertical else 280.0
                base_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (base_x - fx) * _ease_out_cubic(min(1.0, local_frame / 22.0))
            elif pose == "climb_stairs":
                climb_t = min(1.0, local_frame / max(36.0, beat_dur_frames * 0.85))
                start_x = self.width * (0.28 if self.is_vertical else 0.25)
                end_x = self.width * (0.62 if self.is_vertical else 0.68)
                rise = 210.0 if self.is_vertical else 205.0
                fx = start_x + (end_x - start_x) * climb_t
                fy -= rise * climb_t
            elif pose in ("door_slam", "open_door"):
                fx = self.width * (0.36 if self.is_vertical else 0.40)
            elif has_door_slam or has_open_door:
                fx = self.width * (0.83 if self.is_vertical else 0.76)
            elif requested_scenic == "phone_glow" or has_scroll_phone:
                if is_pair:
                    if pose == "scroll_phone" or fig.get("who") != "b":
                        fx = self.width * (0.27 if self.is_vertical else 0.23)
                    else:
                        fx = self.width * (0.83 if self.is_vertical else 0.86)
                        fy -= 24.0 if self.is_vertical else 18.0
                else:
                    fx = self.width * (0.29 if self.is_vertical else 0.26)
            elif beat.get("directToCamera") is True and len(figs) == 1:
                fx = self.width * 0.5
            elif isinstance(beat.get("bystanderGroup"), dict):
                if is_triple:
                    t_slot = (0.19 if self.is_vertical else 0.21) if idx == 0 else (0.5 if idx == 1 else (0.81 if self.is_vertical else 0.79))
                    fx = self.width * t_slot
                elif is_pair:
                    if fig.get("who") == "a" or fig.get("at") == "left":
                        fx = self.width * (0.21 if self.is_vertical else 0.22)
                    else:
                        fx = self.width * (0.81 if self.is_vertical else 0.82)
                else:
                    g_side = beat["bystanderGroup"].get("side")
                    fx = self.width * ((0.22 if self.is_vertical else 0.23) if g_side == "right" else ((0.78 if self.is_vertical else 0.77) if g_side == "left" else 0.5))
            elif is_table_group_scene and fig.get("who") != "b":
                fx = self.width * (0.24 if self.is_vertical else 0.28)
            elif has_litter_trash and len(figs) == 1:
                fx = self.width * (0.30 if self.is_vertical else 0.34)
            elif is_pedestal_scene and pose == "brag_tall":
                fy -= 112.0 if self.is_vertical else 94.0
            elif not self.is_vertical and not has_any_scenic_scene and not is_hug_pair and not is_kiss_pair and not is_whisper_pair:
                move_dir = (1.0 if is_left_side else -1.0) if is_pair else (-1.0 if fig.get("at") == "right" else 1.0)
                if pose == "walk_toward":
                    fx += move_dir * _ease_out_cubic(beat_ratio) * 64.0
                elif pose == "walk_away":
                    fx -= move_dir * _ease_out_cubic(beat_ratio) * 64.0
                elif pose == "step_back":
                    fx -= move_dir * _ease_out_cubic(min(1.0, local_frame / 16.0)) * 28.0

            is_phone_scene = requested_scenic == "phone_glow" or has_scroll_phone
            speaking_who_early = {b["who"] for b in active_bubbles if b.get("style") not in ("check", "thought")}
            if dlg and not is_manual and dlg.get("kind") != "thought" and not speaking_who_early:
                speaking_who_early = {dlg["who"]}
            exp_focus_early = beat.get("cameraFocus") if beat.get("cameraFocus") not in (None, "", "center") else None
            who_early = "b" if fig.get("who") == "b" else "a"
            one_speaker_early = is_pair and (
                (len(speaking_who_early) == 1 and who_early not in speaking_who_early)
                or (len(speaking_who_early) == 0 and exp_focus_early is not None and exp_focus_early != who_early)
            )
            is_depth_dialogue = is_pair and not is_phone_scene and not is_hug_pair and not is_kiss_pair and not is_punch_pair and not is_walk_punch_pair and not is_argue_pair and not has_door_slam and not has_open_door and not has_pull_strings

            base_sc = 1.62 if self.is_vertical else 1.32
            raw_fig_scale = fig.get("scale")
            fig_mult = max(0.45, min(1.85, float(raw_fig_scale))) if isinstance(raw_fig_scale, (int, float)) else 1.0
            if is_table_group_scene and fig.get("who") != "b":
                fig_mult = max(fig_mult, 1.48)
            elif has_pull_strings and pose == "pull_strings":
                fig_mult = max(fig_mult, 1.24)
            elif has_pull_strings and pose != "pull_strings":
                fig_mult = min(fig_mult, 0.78)
            elif is_phone_scene:
                if pose == "scroll_phone" or who_early == "a":
                    fig_mult *= 1.15
                else:
                    fig_mult *= 0.78
            elif is_depth_dialogue:
                if one_speaker_early:
                    fig_mult *= 0.90
                    fy -= 12.0 if self.is_vertical else 10.0
                elif len(speaking_who_early) == 1 and who_early in speaking_who_early:
                    fig_mult *= 1.05
            if camera == "overhead":
                fig_mult *= 0.96
            if is_triple:
                fig_mult *= (0.82 if self.is_vertical else 0.92)
            sc = base_sc * fig_mult
            if (has_door_slam or has_open_door) and pose not in ("door_slam", "open_door"):
                facing = -1
            elif pose in ("door_slam", "open_door"):
                facing = 1
            else:
                facing = -1 if (is_right_side and pose_should_mirror_on_right(pose)) else 1
            if beat.get("directToCamera") is True:
                bias = 0.0
            elif is_pair:
                bias = 3.5 if facing == -1 else (3.5 if is_left_side else -3.5)
            else:
                bias = 0.0
            fig_positions.append({
                "fig": fig,
                "x": fx,
                "y": fy,
                "scale": sc,
                "bias": bias,
                "facing": facing,
                "is_left_side": is_left_side,
            })

        lighting = sanitize_lighting(beat.get("lighting"))
        is_devil_scene = lighting == "horror" or any(
            str(f.get("accessory") or "") == "devil"
            or sanitize_pose(f.get("pose")) in ("devil_scare", "devil_taunt", "devil_threat")
            for f in figs
        )
        accent_rgb = DEVIL_PURPLE_RGB if is_devil_scene else ACCENT_RGB
        room_setting = str(beat.get("roomSetting") or "none")
        contrast_tone = str(beat.get("contrastTone") or "none")
        barrier = str(beat.get("barrier") or "none")
        prev_barrier = str(self.items[beat_idx - 1]["beat"].get("barrier") or "none") if beat_idx > 0 else "none"
        br = _ease_out_cubic(min(1.0, local_frame / max(24.0, beat_dur_frames * 0.85)))
        lin_r = min(1.0, local_frame / max(24.0, beat_dur_frames * 0.85))
        barrier_progress = (
            (0.44 + 0.34 * br if prev_barrier == "growing" else 0.16 + 0.26 * br)
            if barrier == "growing"
            else (0.52 + 0.46 * lin_r if prev_barrier == "breaking" else 0.14 + 0.38 * lin_r)
            if barrier == "breaking"
            else (0.55 + 0.45 * br if prev_barrier == "cracking" else 0.25 + 0.45 * br)
            if barrier == "cracking"
            else 1.0
        )
        legacy_dedicated = {"office_desk", "kitchen", "grand_doorway", "throne_room", "street_road", "car_interior"}
        use_noir_bg = room_setting not in legacy_dedicated
        is_desat_beat = False
        noir_room_id: Optional[str] = None
        noir_accessories: Tuple[str, ...] = ()
        fx_plan: Optional[Dict[str, Any]] = None
        fx_state: Dict[str, float] = {
            "blackout_alpha": 0.0,
            "vignette_strength": 0.0,
            "bloom_alpha": 0.0,
            "zoom_offset": 0.0,
        }
        kb_zoom = 1.0
        kb_pan_x = 0.0
        kb_pan_y = 0.0
        beat_dur_sec = max(0.6, float(beat_dur_frames) / float(FPS))
        local_sec = float(local_frame) / float(FPS)
        if use_noir_bg:
            noir_room_id = (
                self._resolved_noir_rooms[beat_idx]
                if 0 <= beat_idx < len(self._resolved_noir_rooms)
                else pick_noir_room_for_beat(
                    room_setting=room_setting,
                    scenic_action=requested_scenic,
                    poses=[sanitize_pose(f.get("pose")) for f in figs],
                    say=str(beat.get("say") or ""),
                    beat_index=beat_idx,
                    total_beats=len(self.items),
                )
            )
            noir_accessories = pick_dark_story_accessories(
                noir_room_id,
                say=str(beat.get("say") or ""),
                prop=str(beat.get("prop") or "none"),
                scenic_action=requested_scenic,
                poses=[sanitize_pose(f.get("pose")) for f in figs],
            )
            fx_plan = plan_beat_cinematic_fx(
                say=str(beat.get("say") or ""),
                poses=[sanitize_pose(f.get("pose")) for f in figs],
                prop=str(beat.get("prop") or "none"),
                scenic_action=requested_scenic,
                room_setting=noir_room_id or room_setting,
                contrast_tone=contrast_tone,
                lighting=lighting,
                beat_index=beat_idx,
                total_beats=len(self.items),
                duration_sec=beat_dur_sec,
                has_previous_snap=(beat_idx > 1),
            )
            fx_state = evaluate_cinematic_fx(fx_plan, local_sec, beat_dur_sec)
            kb = compute_ken_burns_transform(
                fx_plan["ken_burns"],
                _clamp01(float(local_frame) / float(max(1, beat_dur_frames))),
                self.width,
                self.height,
            )
            kb_zoom = kb["zoom"]
            kb_pan_x = kb["pan_x"]
            kb_pan_y = kb["pan_y"]
            is_desat_beat = (not is_devil_scene) and should_desaturate_beat(
                str(beat.get("say") or ""),
                contrast_tone,
                beat_idx,
                len(self.items),
            )
            # Full-bleed illustrated panel mode for Unspoken Standard (matches reference comic verbatim;
            # ONLY ASS subtitles are composited later in FFmpeg — zero stickmen, headlines, badges, or arrows).
            if not is_devil_scene:
                prev_scene_id = None
                if beat_idx > 0 and self.items:
                    pb = self.items[beat_idx - 1]["beat"]
                    prev_pick = pick_unspoken_scene_for_beat(
                        scene_image_id=pb.get("sceneImageId"),
                        scene_image_url=pb.get("sceneImageUrl"),
                        say=str(pb.get("say") or ""),
                        poses=[sanitize_pose(pf.get("pose")) for pf in (pb.get("figures") or [])],
                        emotions=[str(pf.get("emotion") or "") for pf in (pb.get("figures") or [])],
                        scenic_action=str(pb.get("scenicAction") or "none"),
                        room_setting=str(pb.get("roomSetting") or "none"),
                        contrast_tone=str(pb.get("contrastTone") or "none"),
                        beat_index=beat_idx - 1,
                        total_beats=len(self.items),
                    )
                    if prev_pick["scene_id"] != "custom":
                        prev_scene_id = prev_pick["scene_id"]
                chosen_scene = pick_unspoken_scene_for_beat(
                    scene_image_id=beat.get("sceneImageId"),
                    scene_image_url=beat.get("sceneImageUrl"),
                    say=str(beat.get("say") or ""),
                    poses=[sanitize_pose(f.get("pose")) for f in figs],
                    emotions=[str(f.get("emotion") or "") for f in figs],
                    scenic_action=requested_scenic,
                    room_setting=room_setting,
                    contrast_tone=contrast_tone,
                    beat_index=beat_idx,
                    total_beats=len(self.items),
                    prev_scene_id=prev_scene_id,
                )
                motion_card = beat.get("motionCard")
                is_full_card = isinstance(motion_card, dict) and motion_card.get("variant") == "full_card"
                raw_scene_id = str(beat.get("sceneImageId") or "").strip()
                raw_scene_url = str(beat.get("sceneImageUrl") or "").strip()
                has_explicit_scene_image = (len(raw_scene_id) > 0 and raw_scene_id != "auto") or len(raw_scene_url) > 0
                beat_progress = max(0.0, min(1.0, float(local_frame) / float(max(1, beat_dur_frames - 1)))) if beat_dur_frames > 1 else 0.0
                ill_pil = self._load_illustrated_cover_pil(chosen_scene) if (not is_full_card and has_explicit_scene_image) else None
                if is_full_card or ill_pil is not None:
                    if is_full_card and isinstance(motion_card, dict):
                        card_pil = render_motion_card_pil(
                            motion_card,
                            beat_progress,
                            self.width,
                            self.height,
                            fallback_palette=beat.get("stylePalette"),
                            base_image=None,
                            is_overlay=False,
                        )
                        frame_u8 = np.asarray(card_pil, dtype=np.uint8).copy()
                    else:
                        eff_ill_zoom = max(1.0, float(kb_zoom) + float(fx_state.get("zoom_offset", 0.0)))
                        cw = self.width / eff_ill_zoom
                        ch = self.height / eff_ill_zoom
                        cx0 = max(0.0, min(self.width - cw, self.width * 0.5 - float(kb_pan_x) - cw * 0.5))
                        cy0 = max(0.0, min(self.height - ch, self.height * 0.5 - float(kb_pan_y) - ch * 0.5))
                        cropped_pil = ill_pil.resize(
                            (self.width, self.height),
                            Image.Resampling.BICUBIC,
                            box=(cx0, cy0, cx0 + cw, cy0 + ch),
                        )
                        frame_u8 = np.asarray(cropped_pil, dtype=np.uint8).copy()
                        if is_desat_beat:
                            desat_amt = 1.0
                            if fx_plan.get("transition") == "desat_drain":
                                desat_amt = float(fx_state.get("desat_progress", 0.0))
                            gray = (
                                frame_u8[..., 0].astype(np.uint16) * 77
                                + frame_u8[..., 1].astype(np.uint16) * 150
                                + frame_u8[..., 2].astype(np.uint16) * 29
                            ) >> 8
                            gray_f = np.clip((gray.astype(np.float32) - 128.0) * (1.0 + 0.06 * desat_amt) + 128.0, 0.0, 255.0)
                            if desat_amt >= 0.98:
                                frame_u8 = np.repeat(gray_f.astype(np.uint8)[..., None], 3, axis=2)
                            elif desat_amt > 0.01:
                                frame_u8 = np.clip(
                                    frame_u8.astype(np.float32) * (1.0 - desat_amt) + gray_f[..., None] * desat_amt,
                                    0.0,
                                    255.0,
                                ).astype(np.uint8)
                        if isinstance(motion_card, dict):
                            card_pil = render_motion_card_pil(
                                motion_card,
                                beat_progress,
                                self.width,
                                self.height,
                                fallback_palette=beat.get("stylePalette"),
                                base_image=Image.fromarray(frame_u8),
                                is_overlay=True,
                            )
                            frame_u8 = np.asarray(card_pil, dtype=np.uint8).copy()
                    out_f = frame_u8.astype(np.float32)
                    resolved_pal = (motion_card.get("palette") if isinstance(motion_card, dict) else None) or beat.get("stylePalette")
                    is_light_full_card = is_full_card and resolved_pal == "studio_light"
                    if not is_light_full_card:
                        vig_extra = float(fx_state.get("vignette_strength", 0.0))
                        if vig_extra > 0.01:
                            edge_t = np.clip(1.0 - (self.vig_fp.astype(np.float32) / 256.0), 0.0, 1.0)
                            out_f *= np.clip(1.0 - edge_t * (vig_extra * 1.15) - vig_extra * 0.08, 0.16, 1.0)
                        bloom_a = float(fx_state.get("bloom_alpha", 0.0))
                        if bloom_a > 0.008:
                            amber_vec = np.array([236.0, 238.0, 248.0], dtype=np.float32)
                            out_f = out_f * (1.0 - bloom_a * 0.45) + amber_vec * (bloom_a * 0.45)
                    return np.clip(out_f, 0, 255).astype(np.uint8).tobytes()
            warm_rgb = DEVIL_PURPLE_RGB if is_devil_scene else AMBER_GOLD_RGB
            cache_key = (
                noir_room_id,
                warm_rgb,
                is_desat_beat and fx_plan.get("transition") != "desat_drain",
                noir_accessories,
            )
            cached_bg = self._noir_bg_cache.get(cache_key)
            if cached_bg is None:
                if len(self._noir_bg_cache) > 16:
                    self._noir_bg_cache.clear()
                pil_bg = render_noir_room_pil(
                    noir_room_id,
                    self.width,
                    self.height,
                    self.floor_y,
                    warm_rgb=warm_rgb,
                    desaturated=(is_desat_beat and fx_plan.get("transition") != "desat_drain"),
                    accessories=noir_accessories,
                ).convert("RGB")
                cached_bg = np.asarray(pil_bg, dtype=np.uint8).copy()
                self._noir_bg_cache[cache_key] = cached_bg
            frame_u8 = cached_bg.copy()
            if camera != "overhead":
                draw_noir_accessory_motion_onto(
                    frame_u8,
                    noir_room_id,
                    self.width,
                    self.height,
                    self.floor_y,
                    local_frame,
                    is_desat_beat and fx_plan.get("transition") != "desat_drain",
                    is_devil_scene,
                    noir_accessories,
                    warm_rgb=warm_rgb,
                )
        else:
            frame_u8 = self.bg_u8.copy()
            self._draw_room_setting_onto(frame_u8, room_setting, contrast_tone, accent_rgb=accent_rgb)
        if lighting != "default" and (not use_noir_bg or lighting == "horror" or is_devil_scene):
            self._draw_lighting_onto(frame_u8, lighting, 18 if use_noir_bg else local_frame, [fp["x"] for fp in fig_positions], accent_rgb=accent_rgb)

        if is_table_group_scene and camera != "overhead":
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "table_group",
                "x": self.width * (0.67 if self.is_vertical else 0.64),
                "y": self.floor_y,
                "scale": 1.18 if self.is_vertical else 1.08,
                "progress": 1.0,
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)
        elif (requested_scenic == "trash_bin" or has_litter_trash) and camera != "overhead":
            thrower = next((fp for fp in fig_positions if sanitize_pose(fp["fig"].get("pose")) == "litter_trash"), fig_positions[0] if fig_positions else None)
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "trash_bin",
                "x": self.width * (0.72 if self.is_vertical else 0.66),
                "y": self.floor_y,
                "scale": 1.30 if self.is_vertical else 1.15,
                "progress": 1.0,
                "localFrame": local_frame,
                "targetX": (thrower["x"] + thrower["facing"] * 95 * thrower["scale"]) if thrower else self.width * 0.36,
                "targetY": (thrower["y"] - 165 * thrower["scale"]) if thrower else self.floor_y - 260,
            }, accent_rgb=accent_rgb)
        elif (requested_scenic == "puppet_strings" or has_pull_strings) and camera != "overhead":
            puppeteer = next((fp for fp in fig_positions if sanitize_pose(fp["fig"].get("pose")) == "pull_strings"), fig_positions[0] if fig_positions else None)
            puppet = next((fp for fp in fig_positions if fp is not puppeteer), None)
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "puppet_strings",
                "x": puppeteer["x"] if puppeteer else self.width * 0.28,
                "y": (puppeteer["y"] - 242 * puppeteer["scale"]) if puppeteer else self.floor_y - 480,
                "scale": 1.0,
                "facing": puppeteer["facing"] if puppeteer else 1,
                "progress": 1.0,
                "localFrame": local_frame,
                "targetX": puppet["x"] if puppet else self.width * 0.72,
                "targetY": (puppet["y"] - 210 * puppet["scale"]) if puppet else self.floor_y - 300,
            }, accent_rgb=accent_rgb)
        elif (requested_scenic == "phone_glow" or has_scroll_phone) and camera != "overhead":
            # Rendered right after figures so both hands grip the phone visibly and Chat Card overlays clearly
            pass
        elif is_pedestal_scene and camera != "overhead":
            bragger = next((fp for fp in fig_positions if sanitize_pose(fp["fig"].get("pose")) == "brag_tall"), fig_positions[0] if fig_positions else None)
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "pedestal",
                "x": bragger["x"] if bragger else self.width * 0.5,
                "y": self.floor_y,
                "scale": 1.18 if self.is_vertical else 1.0,
                "progress": 1.0,
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)
        elif (requested_scenic == "gossip_arcs" or has_gossip_whisper) and camera != "overhead":
            gossiper = next((fp for fp in fig_positions if sanitize_pose(fp["fig"].get("pose")) == "gossip_whisper"), fig_positions[0] if fig_positions else None)
            target = next((fp for fp in fig_positions if fp is not gossiper), None)
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "gossip_arcs",
                "x": (gossiper["x"] + gossiper["facing"] * 72 * gossiper["scale"]) if gossiper else self.width * 0.35,
                "y": (gossiper["y"] - 246 * gossiper["scale"]) if gossiper else self.floor_y - 380,
                "scale": 1.10 if self.is_vertical else 0.96,
                "facing": gossiper["facing"] if gossiper else 1,
                "progress": 1.0,
                "localFrame": local_frame,
                "targetX": target["x"] if target else self.width * 0.72,
                "targetY": (target["y"] - 245 * target["scale"]) if target else self.floor_y - 380,
            }, accent_rgb=accent_rgb)
        elif requested_scenic == "clock_giant" and camera != "overhead":
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "clock_giant",
                "x": self.width * (0.5 if self.is_vertical else 0.66),
                "y": self.floor_y - (620 if self.is_vertical else 430),
                "scale": 1.25 if self.is_vertical else 1.05,
                "progress": 1.0,
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)
        elif has_door_slam:
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "door_closed",
                "x": self.width * (0.60 if self.is_vertical else 0.56),
                "y": self.floor_y,
                "scale": 1.55 if self.is_vertical else 1.25,
                "progress": _ease_out_cubic(min(1.0, local_frame / 16.0)),
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)
        elif has_open_door:
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "door_open",
                "x": self.width * (0.60 if self.is_vertical else 0.56),
                "y": self.floor_y,
                "scale": 1.55 if self.is_vertical else 1.25,
                "progress": _ease_out_cubic(min(1.0, local_frame / 22.0)),
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)
        elif has_climb_stairs:
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "stairs",
                "x": self.width * (0.24 if self.is_vertical else 0.30),
                "y": self.floor_y,
                "scale": 1.10 if self.is_vertical else 0.96,
                "progress": 1.0,
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)
        elif has_sit_think:
            sitter = next((fp for fp in fig_positions if sanitize_pose(fp["fig"].get("pose")) == "sit_think"), fig_positions[0] if fig_positions else None)
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "bench",
                "x": sitter["x"] if sitter else self.width * 0.5,
                "y": self.floor_y,
                "scale": 1.50 if self.is_vertical else 1.25,
                "progress": 1.0,
                "localFrame": local_frame,
            }, accent_rgb=accent_rgb)

        self._draw_arrow_onto(frame_u8, beat, fig_positions, local_frame, accent_rgb=accent_rgb)

        speaking_bubbles = [b for b in active_bubbles if b.get("style") not in ("check", "thought")]
        thinking_bubbles = [b for b in active_bubbles if b.get("style") == "thought"]
        speaking_who_set = {b["who"] for b in speaking_bubbles}
        thinking_who_set = {b["who"] for b in thinking_bubbles}
        if dlg and not is_manual:
            if dlg.get("kind") == "thought":
                thinking_who_set.add(dlg["who"])
            elif not speaking_who_set:
                speaking_who_set = {dlg["who"]}
        has_explicit_speech = len(speaking_who_set) > 0
        beat_say_txt = str(beat.get("say") or "")
        beat_girl_ctx = bool(_GIRL_CONTEXT_RE.search(beat_say_txt) or _DATING_APPROACH_RE.search(beat_say_txt))

        slide_p = 1.0 if is_first_beat else _ease_out_quint(local_frame / SLIDE_IN_FRAMES)
        slide_op = 1.0 if is_first_beat else (0.86 + slide_p * 0.14)
        fp_by_who: Dict[str, Dict[str, Any]] = {}
        prev_item = self.items[beat_idx - 1] if beat_idx > 0 else None
        prev_beat = prev_item["beat"] if prev_item else None
        prev_dur = max(1, prev_item["end_frame"] - prev_item["start_frame"]) if prev_item else 1
        action_energy = 1.0 if self.is_vertical else 1.18
        # Still-photo Ken Burns mode for Unspoken_Standard noir: lock crisp hero keyframe 18 (zero limb flailing/slide-in)
        pose_sample_frame = 18 if use_noir_bg else local_frame
        # Render pronoun/context groups: gray bystanders, white for 'they', yellow for 'we', plus opposingGroup
        def _render_group_spec(g_spec: Dict[str, Any], has_opposing: bool) -> None:
            b_count = max(2, min(3, int(g_spec.get("count") or 3)))
            b_state = str(g_spec.get("state") or "listen")
            g_side = str(g_spec.get("side") or "left")
            g_tone = str(g_spec.get("tone") or "gray")
            group_rgb = (255, 255, 255) if g_tone == "white" else ((244, 227, 74) if g_tone == "yellow" else (130, 137, 152))
            has_two_fg = len(figs) >= 2
            is_right_solo = g_side == "right" and not has_two_fg
            is_left_solo = g_side == "left" and not has_two_fg
            is_center_solo = g_side == "center"
            if has_opposing:
                b_slots = ((0.68, 0.81) if b_count == 2 else (0.64, 0.75, 0.86)) if g_side == "right" else ((0.19, 0.32) if b_count == 2 else (0.14, 0.25, 0.36))
                b_depths = (0.88, 0.84) if b_count == 2 else (0.84, 0.90, 0.84)
            elif is_center_solo:
                b_slots = (0.40, 0.60) if b_count == 2 else (0.34, 0.50, 0.66)
                b_depths = (0.96, 0.96) if b_count == 2 else (0.92, 0.98, 0.92)
            elif is_right_solo:
                b_slots = (0.60, 0.75) if b_count == 2 else (0.56, 0.69, 0.82)
                b_depths = (0.86, 0.81) if b_count == 2 else (0.86, 0.80, 0.84)
            elif is_left_solo:
                b_slots = (0.25, 0.40) if b_count == 2 else (0.18, 0.31, 0.44)
                b_depths = (0.86, 0.81) if b_count == 2 else (0.86, 0.80, 0.84)
            else:
                b_slots = (0.43, 0.54) if b_count == 2 else (0.40, 0.49, 0.58)
                b_depths = (0.86, 0.81) if b_count == 2 else (0.86, 0.80, 0.84)
            default_facing = (1 if g_side == "left" else -1) if has_opposing else (1 if (is_center_solo or is_left_solo) else -1)
            base_op = 0.96 if g_tone in ("white", "yellow") else 0.88
            base_b_scale = 1.60 if self.is_vertical else 1.30
            b_floor_y = 1296.0 if self.is_vertical else 815.0
            for bi in range(b_count):
                base_bx = self.width * b_slots[bi]
                by = b_floor_y - ((14.0 if self.is_vertical else 10.0) if bi == 1 else 0.0)
                bx = base_bx
                b_op = base_op
                b_pose = "listen"
                b_facing = default_facing
                b_emo = "curious"
                b_sample_f = 18
                if b_state == "turn_away":
                    turn_t = _ease_out_cubic(min(1.0, local_frame / 20.0))
                    bx = base_bx + (-1.0 if default_facing > 0 else 1.0) * turn_t * ((22.0 if self.is_vertical else 26.0) + bi * 5.0)
                    b_pose = "turn_away"
                    b_emo = "tense"
                elif b_state == "glance_target":
                    glance_t = _ease_out_cubic(min(1.0, local_frame / 16.0))
                    bx = base_bx + glance_t * ((14.0 if self.is_vertical else 16.0) + bi * 4.0)
                    b_pose = "listen"
                    b_facing = 1
                    b_emo = "tense"
                elif b_state == "exit_frame":
                    exit_dur = max(24.0, min(34.0, beat_dur_frames * 0.65))
                    exit_t = _ease_in_out_cubic(min(1.0, max(0.0, local_frame - bi * 3.0) / exit_dur))
                    exit_dir = 1.0 if g_side == "right" else -1.0
                    travel = (base_bx + 220.0) if exit_dir < 0 else (self.width - base_bx + 220.0)
                    bx = base_bx + exit_dir * exit_t * travel
                    b_op = max(0.0, base_op * (1.0 - exit_t * 1.12))
                    b_pose = "walk_away"
                    b_sample_f = local_frame
                if b_op > 0.01:
                    b_sprite, bax, bay = _render_figure_sprite(
                        fig={"who": "b", "pose": b_pose, "emotion": b_emo, "accessory": "plain", "gender": "neutral"},
                        partner_bias_x=(4.5 if b_facing > 0 else -3.5),
                        scale=base_b_scale * b_depths[bi],
                        local_frame=b_sample_f,
                        slide_opacity=b_op,
                        is_talking=False,
                        facing=b_facing,
                        eyes_closed=False,
                        camera=camera,
                        geo_override=get_pose_geometry(b_pose, b_sample_f, 1.0),
                        accent_rgb=accent_rgb,
                        color_override_rgb=group_rgb,
                    )
                    self._alpha_paste_np(frame_u8, b_sprite, int(round(bx)) - bax, int(round(by)) - bay)

        bg_spec = beat.get("bystanderGroup")
        og_spec = beat.get("opposingGroup")
        if isinstance(bg_spec, dict) and camera not in ("close_up_eyes", "overhead"):
            _render_group_spec(bg_spec, isinstance(og_spec, dict))
        if isinstance(og_spec, dict) and camera not in ("close_up_eyes", "overhead"):
            _render_group_spec(og_spec, isinstance(bg_spec, dict))

        for fp in fig_positions:
            fig = fp["fig"]
            raw_who_id = fig.get("who")
            who_id = raw_who_id if raw_who_id in ("a", "b", "c") else "a"
            fp_by_who[who_id] = fp
            pose = sanitize_pose(fig.get("pose"))
            raw_geo = get_pose_geometry(pose, pose_sample_frame, action_energy)
            geo = dict(raw_geo)
            prev_fig = None
            if not use_noir_bg and not is_first_beat and prev_beat and local_frame < 14:
                prev_fig = next((pf for pf in (prev_beat.get("figures") or []) if ("b" if pf.get("who") == "b" else "a") == who_id), None)
                if prev_fig is not None:
                    prev_geo = get_pose_geometry(sanitize_pose(prev_fig.get("pose")), prev_dur, action_energy)
                    geo = dict(_lerp_pose_geo(prev_geo, raw_geo, local_frame / 14.0))
            has_flinch = who_id == "b" and beat.get("targetReaction") == "flinch"
            flinch_env = math.sin(((local_frame - 6) / 24.0) * math.pi) if (has_flinch and 6 <= local_frame <= 30) else 0.0
            if flinch_env > 0.0:
                geo["torsoDx"] = float(geo.get("torsoDx") or 0.0) + flinch_env * 10.0
                geo["torsoRotate"] = float(geo.get("torsoRotate") or 0.0) + flinch_env * 5.0
                geo["headDx"] = float(geo.get("headDx") or 0.0) + flinch_env * 12.0
                geo["headRotate"] = float(geo.get("headRotate") or 0.0) + flinch_env * 8.0
            is_dlg_speaker = who_id in speaking_who_set
            is_thinking = (who_id in thinking_who_set) and not is_dlg_speaker
            # Spreek-mond en geluidsgolven horen strikt bij het daadwerkelijk sprekende personage (nooit bij denken)
            is_talking = False if is_thinking else (is_dlg_speaker if has_explicit_speech else bool(geo.get("forceTalking")))
            sdir = -1.0 if fp["is_left_side"] else 1.0
            no_slide = use_noir_bg or is_first_beat or prev_fig is not None or is_hug_pair or is_kiss_pair or is_approach_pair or is_walk_punch_pair or pose == "climb_stairs"
            slide_off = 0.0 if no_slide else (1.0 - slide_p) * (28.0 if self.is_vertical else 48.0) * sdir
            fig_for_sprite = dict(fig)
            is_devil_pose = pose in ("devil_scare", "devil_taunt", "devil_threat")
            if who_id == "a" and is_devil_scene:
                fig_for_sprite["accessory"] = "devil"
            elif who_id == "b" and fig_for_sprite.get("accessory") == "devil":
                fig_for_sprite["accessory"] = "plain"
            if not fig_for_sprite.get("gender") and beat_girl_ctx:
                fig_for_sprite["gender"] = "girl" if who_id == "b" else "boy"
            explicit_fx = sanitize_figure_fx(fig.get("fx"))
            if is_thinking:
                if explicit_fx in ("sound_waves", "dragon_shout"):
                    fig_for_sprite["fx"] = "none"
            elif has_explicit_speech:
                if is_dlg_speaker:
                    if not explicit_fx or explicit_fx == "none":
                        fig_for_sprite["fx"] = "dragon_shout" if pose == "shout" else "sound_waves"
                elif explicit_fx in ("sound_waves", "dragon_shout"):
                    fig_for_sprite["fx"] = "none"
            elif not explicit_fx or explicit_fx == "none":
                eff_emo = sanitize_emotion(fig.get("emotion"), pose)
                if eff_emo == "angry":
                    fig_for_sprite["fx"] = "dragon_shout" if pose == "shout" else "angry_steam"
                elif eff_emo == "in_love":
                    fig_for_sprite["fx"] = "love_hearts"
                elif eff_emo == "sad":
                    fig_for_sprite["fx"] = "gloom_lines"
                elif eff_emo in ("anxious", "ashamed"):
                    fig_for_sprite["fx"] = "sweat_drops"
                elif eff_emo == "overwhelmed":
                    fig_for_sprite["fx"] = "overthink_spiral"
            # Depth-of-focus spotlighting: gently dim inactive listener when one speaker owns the beat or sits behind phone focal view
            explicit_focus_who = beat.get("cameraFocus") if beat.get("cameraFocus") not in (None, "", "center") else None
            one_speaker_active = is_pair and (
                (len(speaking_who_set) == 1 and who_id not in speaking_who_set)
                or (len(speaking_who_set) == 0 and explicit_focus_who is not None and explicit_focus_who != who_id)
            )
            focus_dim_t = 1.0 if is_first_beat else _ease_in_out_cubic(min(1.0, local_frame / 14.0))
            is_phone_bg_fig = (requested_scenic == "phone_glow" or has_scroll_phone) and is_pair and pose != "scroll_phone" and who_id != "a"
            raw_target_op = 0.80 if is_phone_bg_fig else (0.82 if one_speaker_active else 1.0)
            target_op = 1.0 if (camera == "close_up_eyes" and explicit_focus_who == who_id) else raw_target_op
            final_op = slide_op * (1.0 + (target_op - 1.0) * focus_dim_t)
            flinch_blink = bool(has_flinch and 10 <= local_frame <= 18)
            flinch_x_off = flinch_env * (14.0 if self.is_vertical else 16.0)
            fig_x, fig_scale = fp["x"], fp["scale"]
            figure_rgb = (126, 168, 230) if who_id == "c" else None
            if beat.get("motion") and camera not in ("close_up_eyes", "overhead"):
                span = max(1, beat_item["end_frame"] - beat_item["start_frame"])
                fig_x, fig_scale, is_grey = story_motion.place(beat["motion"], who_id, local_frame / span, fig_x, fig_scale, self.width)
                if is_grey:
                    figure_rgb = (120, 120, 128)
            sprite, ax, ay = _render_figure_sprite(
                fig=fig_for_sprite,
                partner_bias_x=fp["bias"],
                scale=fig_scale,
                local_frame=pose_sample_frame,
                slide_opacity=final_op,
                is_talking=is_talking,
                facing=fp["facing"],
                eyes_closed=(False if beat.get("noBlink") is True else (bool(geo.get("eyesClosed")) or flinch_blink)),
                camera=camera,
                geo_override=geo,
                accent_rgb=accent_rgb,
                color_override_rgb=figure_rgb,
            )
            left = int(round(fig_x + slide_off + flinch_x_off)) - ax
            top = int(round(fp["y"])) - ay
            self._alpha_paste_np(frame_u8, sprite, left, top)

        suppress_bubbles_for_phone = False
        if (requested_scenic == "phone_glow" or has_scroll_phone) and camera != "overhead":
            scroller = next((fp for fp in fig_positions if sanitize_pose(fp["fig"].get("pose")) == "scroll_phone"), fig_positions[0] if fig_positions else None)
            phone_x = (scroller["x"] + scroller["facing"] * 52.0 * scroller["scale"]) if scroller else self.width * 0.28
            phone_y = (scroller["y"] - 183.0 * scroller["scale"]) if scroller else self.floor_y - 285.0
            next_beat = self.items[beat_idx + 1]["beat"] if beat_idx + 1 < len(self.items) else None
            chat_thread = _extract_chat_thread_for_phone_beat(beat, phone_x, self.width, self.height, self.is_vertical, next_beat=next_beat)
            self._draw_scenic_prop_onto(frame_u8, {
                "kind": "phone_glow",
                "x": phone_x,
                "y": phone_y,
                "scale": scroller["scale"] if scroller else 1.4,
                "facing": scroller["facing"] if scroller else 1,
                "progress": 1.0,
                "localFrame": local_frame,
                "targetX": chat_thread["cardX"],
                "targetY": chat_thread["cardY"],
                "chatThread": chat_thread,
            }, accent_rgb=accent_rgb)
            suppress_bubbles_for_phone = True

        if barrier != "none" and camera != "close_up_eyes":
            self._draw_barrier_wall_onto(frame_u8, barrier, barrier_progress, local_frame, accent_rgb=accent_rgb)

        if is_kiss_pair and local_frame > 20:
            t_k = min(1.0, (local_frame - 20) / 14.0)
            bob = math.sin(local_frame * 0.14) * 6.0
            self._draw_interaction_effect_onto(
                frame_u8,
                "kiss_heart",
                self.width * 0.5,
                (765.0 if self.is_vertical else 378.0) - t_k * 24.0 + bob,
                (0.85 if self.is_vertical else 0.90) * (0.75 + 0.25 * _ease_out_cubic(t_k)),
                _ease_out_cubic(t_k),
                accent_rgb=accent_rgb,
            )
        elif is_punch_pair and punch_impact > 0.08:
            attacker_left = figs[0].get("pose") in ("punch", "walk_and_punch")
            dir_off = 44.0 if attacker_left else -44.0
            impact_y = (930.0 if self.is_vertical else 515.0) if is_walk_punch_pair else (995.0 if self.is_vertical else 570.0)
            self._draw_interaction_effect_onto(
                frame_u8,
                "impact_ring",
                self.width * 0.5 + dir_off,
                impact_y,
                (1.18 if self.is_vertical else 1.22) * (0.55 + (1.0 - punch_impact) * 0.95),
                punch_impact * 0.95,
                accent_rgb=accent_rgb,
            )
        elif has_door_slam and door_slam_impact > 0.08:
            self._draw_interaction_effect_onto(
                frame_u8,
                "impact_ring",
                self.width * (0.60 if self.is_vertical else 0.56),
                1040.0 if self.is_vertical else 600.0,
                (1.0 if self.is_vertical else 1.08) * (0.65 + (1.0 - door_slam_impact) * 0.80),
                door_slam_impact * 0.85,
                accent_rgb=accent_rgb,
            )

        if active_bubbles and not suppress_bubbles_for_phone and camera != "close_up_eyes":
            # Keep thematic prop symbol visible as a smaller flanking icon when speech bubble is active
            flank_prop = sanitize_prop(beat.get("prop"))
            if flank_prop != "none" and fig_positions:
                sp_first = fp_by_who.get(active_bubbles[0]["who"]) or fig_positions[0]
                flank_x = min(self.width - 135.0, self.width * 0.84) if sp_first["x"] < self.width * 0.5 else max(135.0, self.width * 0.16)
                flank_bob = 0.0 if beat.get("beatLabel") else math.sin(local_frame * 0.11) * 6.0
                flank_y = (715.0 if self.is_vertical else 355.0) + flank_bob
                f_sprite = self._get_prop_sprite(flank_prop, (1.16 if self.is_vertical else 1.00), accent_rgb=accent_rgb)
                fsw, fsh = f_sprite.size
                self._alpha_paste_np(frame_u8, f_sprite, int(round(flank_x - fsw / 2.0)), int(round(flank_y - fsh / 2.0)))
            for b_i, b_obj in enumerate(active_bubbles):
                sp_fp = fp_by_who.get(b_obj["who"]) or (fig_positions[0] if fig_positions else None)
                if sp_fp is not None:
                    self._draw_speech_bubble_onto(
                        frame_u8,
                        b_obj,
                        sp_fp,
                        local_frame,
                        is_first_beat=is_first_beat,
                        slot_index=b_i,
                        camera=camera,
                        accent_rgb=accent_rgb,
                        warning_accent=bool(beat.get("warningAccent")),
                    )
        elif camera != "close_up_eyes" and not suppress_bubbles_for_phone:
            self._draw_prop_onto(frame_u8, beat, fig_positions, local_frame, is_first_beat=is_first_beat, accent_rgb=accent_rgb)

        use_kb_cam = use_noir_bg and camera == "normal"
        eff_target_zoom = (kb_zoom if use_kb_cam else camera_zoom) + float(fx_state.get("zoom_offset", 0.0))
        eff_pan_x = kb_pan_x if use_kb_cam else 0.0
        eff_pan_y = kb_pan_y if use_kb_cam else 0.0
        if eff_target_zoom > 1.002 or abs(shake_x + eff_pan_x) > 0.5 or abs(shake_y + eff_pan_y) > 0.5:
            eff_zoom = max(1.0, eff_target_zoom)
            cw = self.width / eff_zoom
            ch = self.height / eff_zoom
            focus_x = self.width * 0.5 - eff_pan_x
            focus_y = self.height * 0.5 - eff_pan_y
            if camera == "close_up_eyes" and fig_positions:
                cam_focus_who = beat.get("cameraFocus")
                target_fp = fp_by_who.get(cam_focus_who) if isinstance(cam_focus_who, str) else fig_positions[0]
                if target_fp is not None:
                    focus_x = float(target_fp["x"])
                    focus_y = float(target_fp["y"] - 236.0 * target_fp["scale"])
            elif not self.is_vertical and not use_kb_cam and fig_positions:
                active_fp = None
                cam_focus_who = beat.get("cameraFocus")
                if isinstance(cam_focus_who, str) and cam_focus_who != "center":
                    active_fp = fp_by_who.get(cam_focus_who)
                if active_fp is None and dlg:
                    active_fp = fp_by_who.get(dlg["who"])
                if active_fp is None:
                    active_fp = next(
                        (
                            fp for fp in fig_positions
                            if sanitize_pose(fp["fig"].get("pose")) in ("talk", "point", "door_slam", "punch", "walk_and_punch", "shout", "argue")
                        ),
                        fig_positions[0] if len(fig_positions) == 1 else None,
                    )
                if active_fp is not None:
                    pan_t = 1.0 if is_first_beat else _ease_in_out_cubic(min(1.0, local_frame / 28.0))
                    target_fx = self.width * 0.5 + (float(active_fp["x"]) - self.width * 0.5) * 0.20
                    focus_x = self.width * 0.5 + (target_fx - self.width * 0.5) * pan_t
                focus_y = self.height * 0.5 - min(30.0, max(0.0, eff_zoom - 1.0) * 145.0)
            cx0 = focus_x - cw * 0.5 - shake_x
            cy0 = focus_y - ch * 0.5 - shake_y
            cx0 = max(0.0, min(self.width - cw, cx0))
            cy0 = max(0.0, min(self.height - ch, cy0))
            pil_f = Image.fromarray(frame_u8, mode="RGB")
            # Sub-pixel BICUBIC float crop box for razor-sharp smooth Ken Burns zooms with zero stepping
            frame_u8 = np.asarray(
                pil_f.resize((self.width, self.height), Image.Resampling.BICUBIC, box=(cx0, cy0, cx0 + cw, cy0 + ch)),
                dtype=np.uint8,
            ).copy()

        # Layer 3 foreground depth (candle flicker, clock pendulum, teacup steam, dust motes)
        if use_noir_bg and noir_room_id and camera != "overhead":
            draw_noir_foreground_atmosphere_onto(
                frame_u8,
                noir_room_id,
                self.width,
                self.height,
                self.floor_y,
                local_frame,
                is_desat_beat and fx_plan.get("transition") != "desat_drain",
                is_devil_scene,
                noir_accessories,
                warm_rgb=DEVIL_PURPLE_RGB if is_devil_scene else AMBER_GOLD_RGB,
            )

        # Draw headline / on-screen text in screen-space so dramatic zooms never clip it
        if not silent_mode:
            self._draw_title_onto(frame_u8, beat, local_frame, is_first_beat=is_first_beat, accent_rgb=accent_rgb, contrast_tone=contrast_tone)
            ost_val = str(beat.get("onScreenText") or "").strip()
            if ost_val:
                self._draw_on_screen_text_onto(frame_u8, ost_val, local_frame, accent_rgb=accent_rgb)
        self._draw_contrast_badge_onto(frame_u8, contrast_tone, accent_rgb=accent_rgb)
        self._draw_negation_cross_onto(frame_u8, frame_idx / float(FPS), accent_rgb=accent_rgb)

        if is_desat_beat:
            desat_amt = 1.0
            if fx_plan and fx_plan.get("transition") == "desat_drain":
                desat_amt = _clamp01((local_sec - float(fx_plan.get("transition_offset_sec", 0.0))) / max(0.25, float(fx_plan.get("transition_duration_sec", 0.55))))
            gray = (
                frame_u8[..., 0].astype(np.uint16) * 77
                + frame_u8[..., 1].astype(np.uint16) * 150
                + frame_u8[..., 2].astype(np.uint16) * 29
            ) >> 8
            gray_f = np.clip((gray.astype(np.float32) - 128.0) * (1.0 + 0.06 * desat_amt) + 128.0, 0.0, 255.0)
            if desat_amt >= 0.98:
                frame_u8 = np.repeat(gray_f.astype(np.uint8)[..., None], 3, axis=2)
            elif desat_amt > 0.01:
                blended = frame_u8.astype(np.float32) * (1.0 - desat_amt) + gray_f[..., None] * desat_amt
                frame_u8 = np.clip(blended, 0.0, 255.0).astype(np.uint8)

        vig_mask = self.horror_vig_fp if lighting == "horror" else self.vig_fp
        out_i16 = ((frame_u8.astype(np.uint16) * vig_mask) >> 8).astype(np.int16) + self.grain_i16
        out_f = np.clip(out_i16, 0, 255).astype(np.float32)

        # Synced cinematic FX overlays (thinking/heartbeat vignette, warm resolve bloom, 0.30s smooth dip-to-black)
        vig_extra = float(fx_state.get("vignette_strength", 0.0))
        if vig_extra > 0.01:
            edge_t = np.clip(1.0 - (self.vig_fp.astype(np.float32) / 256.0), 0.0, 1.0)
            out_f *= np.clip(1.0 - edge_t * (vig_extra * 0.90) - vig_extra * 0.04, 0.66, 1.0)
        bloom_a = float(fx_state.get("bloom_alpha", 0.0))
        if bloom_a > 0.008:
            amber_vec = np.array([236.0, 238.0, 248.0], dtype=np.float32)
            out_f = out_f * (1.0 - bloom_a * 0.45) + amber_vec * (bloom_a * 0.45)
        if beat.get("warningAccent") is True:
            edge_t = np.clip(1.0 - (self.vig_fp.astype(np.float32) / 256.0), 0.0, 1.0)
            warn_pulse = 0.85 + 0.15 * math.sin(local_frame * 0.2)
            warn_w = np.clip(edge_t * (0.28 * warn_pulse), 0.0, 0.22)[..., None]
            warn_rgb = np.array([232.0, 118.0, 58.0], dtype=np.float32)
            out_f = out_f * (1.0 - warn_w) + warn_rgb * warn_w

        return np.clip(out_f, 0, 255).astype(np.uint8).tobytes()

    def _render_section_card_rgb_bytes(self, card: Dict[str, Any], local_frame: int, total_frames: int, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> bytes:
        import numpy as np
        from PIL import Image, ImageDraw

        def _ease_out_cubic(t: float) -> float:
            c = max(0.0, min(1.0, t))
            return 1.0 - (1.0 - c) ** 3

        def _ease_out_back(t: float) -> float:
            c = max(0.0, min(1.0, t))
            c1 = 1.6
            c3 = c1 + 1.0
            return 1.0 + c3 * ((c - 1.0) ** 3) + c1 * ((c - 1.0) ** 2)

        def _wrap(text: str, max_chars: int) -> List[str]:
            words = str(text or "").upper().strip().split()
            if not words:
                return []
            lines: List[str] = []
            cur = ""
            for w in words:
                if not cur:
                    cur = w
                elif len(cur) + 1 + len(w) <= max_chars:
                    cur = f"{cur} {w}"
                else:
                    lines.append(cur)
                    cur = w
            if cur:
                lines.append(cur)
            if len(lines) >= 2 and len(lines[-1]) <= 6 and len(lines[-2].split()) >= 3:
                pw = lines[-2].split()
                moved = pw.pop()
                cand_last = f"{moved} {lines[-1]}"
                if len(cand_last) <= max_chars + 3:
                    lines[-2] = " ".join(pw)
                    lines[-1] = cand_last
            return lines[:3]

        safe_total = max(12, total_frames)
        f = max(0, local_frame)
        enter_t = _ease_out_cubic(f / 8.0)
        pop_t = _ease_out_back(f / 11.0)
        line_t = _ease_out_cubic((f - 3) / 10.0)
        title_t = _ease_out_cubic((f - 5) / 9.0)
        fade_out_f = min(6, max(3, safe_total // 6))
        rem = safe_total - 1 - f
        out_op = _ease_out_cubic(max(0.0, rem) / float(fade_out_f)) if rem < fade_out_f else 1.0
        opacity = enter_t * out_op
        num_scale = 0.72 + pop_t * 0.28
        title_op = title_t * out_op
        title_off_y = (1.0 - title_t) * 24.0

        img = Image.new("RGB", (self.width, self.height), BG_RGB)
        dr = ImageDraw.Draw(img, "RGBA")
        # Subtle architectural monochrome square grid matching stage scenes
        grid_step = 72 if self.is_vertical else 80
        gx_off = int(round((self.width % grid_step) * 0.5))
        gy_off = int(round((self.height % grid_step) * 0.5))
        grid_rgba = (255, 255, 255, 12)
        for gx in range(gx_off, self.width, grid_step):
            dr.line([(gx, 0), (gx, self.height)], fill=grid_rgba, width=1)
        for gy in range(gy_off, self.height, grid_step):
            dr.line([(0, gy), (self.width, gy)], fill=grid_rgba, width=1)

        center_y = int(round(self.height * (0.45 if self.is_vertical else 0.47)))
        num_str = str(card.get("number") or "").strip()
        title_lines = _wrap(str(card.get("title") or ""), 19 if self.is_vertical else 28)

        # Subtiele studio rim-glow (zonder zware mistige cirkel)
        glow_cy = center_y - (40 if num_str else 0)
        glow_r = int(round((360 if self.is_vertical else 320) * (0.85 + enter_t * 0.15)))
        for step in range(3, 0, -1):
            frac = step / 3.0
            rr = int(glow_r * frac)
            ga = int(round(20 * (1.0 - frac * 0.72) * opacity))
            if ga > 0:
                dr.ellipse((self.width // 2 - rr, glow_cy - rr, self.width // 2 + rr, glow_cy + rr), fill=(*accent_rgb, ga))

        if num_str:
            num_px = max(32, int(round((280 if self.is_vertical else 230) * num_scale)))
            num_font = self._get_font(num_px)
            num_y = center_y - (132 if self.is_vertical else 112)
            dr.text(
                (self.width // 2, num_y),
                num_str,
                font=num_font,
                fill=(*accent_rgb, int(round(255 * opacity))),
                anchor="mm",
            )
            bar_w = int(round((240 if self.is_vertical else 260) * line_t))
            bar_y = center_y + (40 if self.is_vertical else 34)
            if bar_w > 4:
                dr.rectangle(
                    (self.width // 2 - bar_w // 2, bar_y - 2, self.width // 2 + bar_w // 2, bar_y + 2),
                    fill=(*accent_rgb, int(round(255 * opacity))),
                )
            t_px = (60 if len(title_lines) >= 3 else 68 if len(title_lines) == 2 else 78) if self.is_vertical else (64 if len(title_lines) >= 2 else 78)
            t_font = self._get_font(t_px)
            t_lh = int(round(t_px * 1.15))
            t_start_y = bar_y + (82 if self.is_vertical else 72) + int(round(title_off_y))
            for i, ln in enumerate(title_lines):
                dr.text(
                    (self.width // 2, t_start_y + i * t_lh),
                    ln,
                    font=t_font,
                    fill=(255, 255, 255, int(round(255 * title_op))),
                    anchor="mm",
                )
        else:
            t_px = 96 if self.is_vertical else 98
            t_font = self._get_font(t_px)
            t_lh = int(round(t_px * 1.15))
            block_h = max(1, len(title_lines)) * t_lh
            bar_w = int(round((220 if self.is_vertical else 280) * line_t))
            for i, ln in enumerate(title_lines):
                y_off = int(round((i - (len(title_lines) - 1) / 2.0) * t_lh + title_off_y * 0.5))
                dr.text(
                    (self.width // 2, center_y + y_off),
                    ln,
                    font=t_font,
                    fill=(255, 255, 255, int(round(255 * title_op))),
                    anchor="mm",
                )
            if bar_w > 4:
                by = center_y + block_h // 2 + 28
                dr.rectangle(
                    (self.width // 2 - bar_w // 2, by, self.width // 2 + bar_w // 2, by + 5),
                    fill=(*accent_rgb, int(round(255 * opacity))),
                )

        return np.asarray(img, dtype=np.uint8).tobytes()

    def _draw_negation_cross_onto(self, frame_u8: Any, current_sec: float, accent_rgb: Tuple[int, int, int] = ACCENT_RGB) -> None:
        state = evaluate_negation_cross_state(self.negation_cues, current_sec)
        if not state["visible"]:
            return
        import numpy as np
        from PIL import Image, ImageDraw

        half = int(round((54 if self.is_vertical else 44) * state["scale"]))
        fg_w = max(8, int(round((15 if self.is_vertical else 13) * state["scale"])))
        bg_w = fg_w + 8
        pad = bg_w + 18
        box = half * 2 + pad * 2
        cx = int(round(self.width * (0.80 if self.is_vertical else 0.82)))
        cy = int(round(self.height * (0.33 if self.is_vertical else 0.28)))
        x0 = max(0, cx - box // 2)
        y0 = max(0, cy - box // 2)
        x1 = min(self.width, x0 + box)
        y1 = min(self.height, y0 + box)
        if x1 <= x0 or y1 <= y0:
            return

        ov = Image.new("RGBA", (box, box), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov)
        mid = box // 2
        alpha = int(round(255 * max(0.0, min(1.0, state["opacity"]))))

        def _arm(ax1: float, ay1: float, ax2: float, ay2: float, prog: float) -> None:
            if prog <= 0.01:
                return
            tx = ax1 + (ax2 - ax1) * prog
            ty = ay1 + (ay2 - ay1) * prog
            # Zwarte rand voor strak contrast
            dr.line([(ax1, ay1), (tx, ty)], fill=(0, 0, 0, alpha), width=bg_w, joint="curve")
            for px, py in ((ax1, ay1), (tx, ty)):
                r = bg_w * 0.5
                dr.ellipse((px - r, py - r, px + r, py + r), fill=(0, 0, 0, alpha))
            # Opvallend geel kruis
            dr.line([(ax1, ay1), (tx, ty)], fill=(*accent_rgb, alpha), width=fg_w, joint="curve")
            for px, py in ((ax1, ay1), (tx, ty)):
                r = fg_w * 0.5
                dr.ellipse((px - r, py - r, px + r, py + r), fill=(*accent_rgb, alpha))

        _arm(mid - half, mid - half, mid + half, mid + half, state["stroke1"])
        _arm(mid + half, mid - half, mid - half, mid + half, state["stroke2"])

        ov_arr = np.asarray(ov, dtype=np.float32)
        src_x0 = x0 - (cx - box // 2)
        src_y0 = y0 - (cy - box // 2)
        patch = ov_arr[src_y0 : src_y0 + (y1 - y0), src_x0 : src_x0 + (x1 - x0)]
        a = patch[..., 3:4] / 255.0
        dst = frame_u8[y0:y1, x0:x1].astype(np.float32)
        frame_u8[y0:y1, x0:x1] = np.clip(dst * (1.0 - a) + patch[..., :3] * a, 0, 255).astype(np.uint8)


def render_chunk_pillow_mp4(
    fmt: str,
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    start_frame: int,
    end_frame: int,
    out_mp4: Path,
    frame_step: int = 2,
    whisper_words: Optional[List[Dict[str, Any]]] = None,
) -> None:
    renderer = FastStageRenderer(fmt=fmt, beats=beats, beat_durations=beat_durations, whisper_words=whisper_words)
    w, h = renderer.width, renderer.height
    total_chunk_frames = max(1, end_frame - start_frame)
    step = max(1, frame_step)

    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-framerate", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "15", "-g", str(FPS), "-bf", "0", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ]
    ff_proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert ff_proc.stdin is not None

    t0 = time.perf_counter()
    written = 0
    next_log = 120
    try:
        for f in range(start_frame, end_frame, step):
            rgb_bytes = renderer.render_frame_rgb_bytes(f)
            repeat = min(step, end_frame - f)
            for _ in range(repeat):
                ff_proc.stdin.write(rgb_bytes)
            written += repeat
            if written >= next_log or written >= total_chunk_frames:
                elapsed = max(0.1, time.perf_counter() - t0)
                pct = min(100, int(round((written / total_chunk_frames) * 100)))
                eta_s = max(0, int(round((total_chunk_frames - written) / max(0.1, written / elapsed))))
                print(
                    f"[Renderer] Frames {written}/{total_chunk_frames} ({pct}%) · {elapsed:.1f}s (~{eta_s}s resterend)",
                    flush=True,
                )
                next_log = written + 120

        ff_proc.stdin.close()
        stderr_out = (ff_proc.stderr.read() if ff_proc.stderr else b"").decode("utf-8", errors="ignore")
        rc = ff_proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg chunk render mislukt ({rc}): {stderr_out[:400]}")
    except Exception:
        try:
            ff_proc.kill()
        except Exception:
            pass
        raise
