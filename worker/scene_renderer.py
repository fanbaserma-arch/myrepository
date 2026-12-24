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

FPS = 30
SLIDE_IN_FRAMES = 12
ACCENT_RGB = (244, 227, 74)       # #F4E34A
ACCENT_GLOW_LOW = (217, 155, 38)  # #D99B26
BG_RGB = (7, 8, 12)               # #07080c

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
    "nod",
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
)

ALLOWED_EMOTIONS = (
    "neutral",
    "confident",
    "curious",
    "tense",
    "shocked",
    "happy",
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
)

GRAIN_DOTS = [
    ((i * 29 + 11) % 64, (i * 43 + 7) % 64, i % 2 == 0)
    for i in range(76)
]

NEUTRAL_LEFT_LEG = (-15.0, -114.0, -20.0, -11.0)
NEUTRAL_RIGHT_LEG = (15.0, -114.0, 20.0, -11.0)
NEUTRAL_LEFT_ARM = (-22.0, -196.0, -34.0, -152.0, -30.0, -108.0)
NEUTRAL_RIGHT_ARM = (22.0, -196.0, 34.0, -152.0, 30.0, -108.0)


def _clamp01(t: float) -> float:
    return 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)


def _ease_out_cubic(t: float) -> float:
    c = _clamp01(t)
    return 1.0 - (1.0 - c) ** 3


def _ease_out_quint(t: float) -> float:
    c = _clamp01(t)
    return 1.0 - (1.0 - c) ** 5


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _lerp_tuple(a: Tuple[float, ...], b: Tuple[float, ...], t: float) -> Tuple[float, ...]:
    return tuple(_lerp(x, y, t) for x, y in zip(a, b))


def sanitize_pose(pose: Any) -> str:
    return pose if isinstance(pose, str) and pose in ALLOWED_POSES else "idle"


def default_emotion_for_pose(pose: str) -> str:
    if pose in ("point", "explain", "talk", "shield_pose", "walk_toward"):
        return "confident"
    if pose in ("think", "lean_in", "listen", "shrug"):
        return "curious"
    if pose in ("step_back", "arms_crossed", "walk_away", "argue", "punch", "facepalm"):
        return "tense"
    if pose == "hands_up":
        return "shocked"
    if pose in ("nod", "wave", "celebrate", "hug", "kiss"):
        return "happy"
    return "neutral"


def pose_should_mirror_on_right(pose: str) -> bool:
    return pose in (
        "point",
        "lean_in",
        "walk_away",
        "walk_toward",
        "talk",
        "listen",
        "wave",
        "shield_pose",
        "argue",
        "punch",
        "hug",
        "kiss",
    )


def sanitize_emotion(emotion: Any, pose: str = "idle") -> str:
    if isinstance(emotion, str) and emotion in ALLOWED_EMOTIONS:
        return emotion
    return default_emotion_for_pose(sanitize_pose(pose))


def sanitize_prop(prop: Any) -> str:
    return prop if isinstance(prop, str) and prop in ALLOWED_PROPS else "none"


_DIALOGUE_PREFIX_RE = re.compile(
    r"^\s*(hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab]))\s*:\s*(.+)$",
    re.IGNORECASE,
)
_FULL_QUOTE_RE = re.compile(r'^\s*["“”]([^"“”]{2,})["“”]\s*[.!?]?\s*$')


def detect_dialogue_info(beat: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """Zelfde dialoog-detectie als worker.py zodat elk sprekend personage automatisch een tekstwolkje + pratende mond krijgt."""
    raw_say = str(beat.get("say") or "").strip()
    if not raw_say:
        return None
    figs = beat.get("figures") or []
    has_b = any(isinstance(f, dict) and f.get("who") == "b" for f in figs)

    m_pref = _DIALOGUE_PREFIX_RE.match(raw_say)
    if m_pref:
        label = m_pref.group(1).strip()
        ab_tok = (m_pref.group(2) or m_pref.group(3) or m_pref.group(4) or "").lower()
        text = m_pref.group(5).strip()
        if ab_tok == "a":
            who = "a"
        elif ab_tok == "b" and has_b:
            who = "b"
        else:
            who = "b" if has_b else "a"
        return {"who": who, "text": text, "label": label}

    m_quote = _FULL_QUOTE_RE.match(raw_say)
    if m_quote:
        text = m_quote.group(1).strip()
        who = "b" if has_b else "a"
        return {"who": who, "text": text, "label": ""}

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


def get_pose_geometry(pose_input: str, beat_frame: int) -> Dict[str, Any]:
    pose = sanitize_pose(pose_input)
    breath = math.sin(beat_frame * 0.11) * 2.0
    head_breath = math.sin(beat_frame * 0.11 - 0.5) * 1.3
    action_t = _ease_out_cubic((beat_frame - 2) / 13.0)

    if pose == "explain":
        talk = math.sin((beat_frame - 14) * 0.19) * 6.0 if beat_frame > 14 else 0.0
        talk_l = math.cos((beat_frame - 14) * 0.15) * 3.5 if beat_frame > 14 else 0.0
        return {
            "torsoRotate": _lerp(0.0, 3.5, action_t) + math.sin(beat_frame * 0.08) * 1.1,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.75,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": math.sin(beat_frame * 0.09) * 2.2,
            "eyeOffsetX": _lerp(0.0, 3.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -23, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -52, -164 + talk_l * 0.35, -80, -150 + talk_l), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -168 + talk * 0.35, 96, -184 + talk), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "think":
        tilt = _lerp(0.0, 6.0, action_t) + math.sin(beat_frame * 0.07) * 1.0
        return {
            "torsoRotate": _lerp(0.0, -2.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": tilt,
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
            "torsoDy": breath * 0.65,
            "headDx": 0.0,
            "headDy": head_breath * 0.6,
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
        pulse = math.sin((beat_frame - 15) * 0.24) * 4.5 if beat_frame > 15 else 0.0
        return {
            "torsoRotate": _lerp(0.0, 5.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, 5.5, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -26, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 25, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -154, -38, -112), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 64, -192 + pulse * 0.25, 106, -202 + pulse), action_t),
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

    if pose == "nod":
        nod_wave = 0.0
        if 8 <= beat_frame <= 56:
            nod_wave = math.sin(((beat_frame - 8) / 16.0) * math.pi * 2.0) * 0.85
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.75,
            "headDx": 0.0,
            "headDy": max(0.0, nod_wave) * 9.0 + head_breath * 0.5,
            "headRotate": nod_wave * 8.5,
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": NEUTRAL_LEFT_ARM,
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 44, -158, 62, -138), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "hands_up":
        energy = math.sin((beat_frame - 14) * 0.2) * 4.0 if beat_frame > 14 else 0.0
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": _lerp(0.0, -3.5, action_t) + breath * 0.7,
            "headDx": 0.0,
            "headDy": _lerp(0.0, -5.0, action_t) + head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": None,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -24, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -58, -220, -56, -264 + energy), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 58, -220, 56, -264 + energy), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "talk":
        g1 = math.sin(beat_frame * 0.28) * 9.0
        g2 = math.cos(beat_frame * 0.22) * 6.0
        return {
            "torsoRotate": _lerp(0.0, 4.5, action_t) + math.sin(beat_frame * 0.12) * 1.4,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.8,
            "headDx": 0.0,
            "headDy": head_breath + math.sin(beat_frame * 0.25) * 1.6,
            "headRotate": math.sin(beat_frame * 0.16) * 2.8,
            "eyeOffsetX": _lerp(0.0, 5.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -24, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 24, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -158 + g2 * 0.4, -28, -144 + g2), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -166 + g1 * 0.35, 86, -186 + g1), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
            "forceTalking": True,
        }

    if pose == "listen":
        nod_s = math.sin(beat_frame * 0.13) * 3.0
        return {
            "torsoRotate": _lerp(0.0, 3.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": _lerp(0.0, 2.5, action_t),
            "headDy": head_breath + max(0.0, nod_s * 0.6),
            "headRotate": _lerp(0.0, 5.0, action_t) + nod_s,
            "eyeOffsetX": _lerp(0.0, 5.0, action_t),
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -34, -152, 8, -146), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 46, -172, 28, -220), action_t),
            "outlineLeftArm": action_t > 0.32,
            "outlineRightArm": False,
        }

    if pose == "wave":
        wave_osc = math.sin(beat_frame * 0.38) * 14.0
        return {
            "torsoRotate": _lerp(0.0, 3.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.8,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": math.sin(beat_frame * 0.18) * 3.0,
            "eyeOffsetX": _lerp(0.0, 3.0, action_t),
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -42, -154, -38, -112), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 62, -206, 64 + wave_osc, -258 + abs(wave_osc) * 0.25), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "shrug":
        lift = _lerp(0.0, -6.5, action_t)
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.6 + lift * 0.4,
            "headDx": 0.0,
            "headDy": head_breath + lift * 0.2,
            "headRotate": _lerp(0.0, -5.0, action_t) + math.sin(beat_frame * 0.1) * 1.5,
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -56, -172 + lift, -78, -192 + lift), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 56, -172 + lift, 78, -192 + lift), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "facepalm":
        sigh = math.sin(beat_frame * 0.11) * 2.5
        return {
            "torsoRotate": _lerp(0.0, -3.5, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.5 + 3.0 * action_t,
            "headDx": _lerp(0.0, 4.0, action_t),
            "headDy": _lerp(0.0, 8.0, action_t) + sigh * 0.5,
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
            "torsoDy": breath * 0.5,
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
        shake = math.sin(beat_frame * 0.48) * 11.0
        lean = 8.5 + math.sin(beat_frame * 0.24) * 3.5
        return {
            "torsoRotate": _lerp(0.0, lean, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.5 - abs(math.sin(beat_frame * 0.36)) * 2.5,
            "headDx": _lerp(0.0, 4.0, action_t),
            "headDy": math.sin(beat_frame * 0.42) * 2.2,
            "headRotate": math.sin(beat_frame * 0.32) * 4.0,
            "eyeOffsetX": _lerp(0.0, 6.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-15, -114, -30, -11), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (15, -114, 30, -11), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-22, -196, -48, -168, -68 + shake * 0.4, -196 - shake * 0.5), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (22, -196, 62, -182, 98 + shake * 0.45, -204 + shake), action_t),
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
        sway_h = math.sin(beat_frame * 0.1) * 2.0
        return {
            "torsoRotate": _lerp(0.0, 7.5, action_t) + sway_h,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.65,
            "headDx": _lerp(0.0, 5.0, action_t),
            "headDy": _lerp(0.0, 2.0, action_t) + head_breath,
            "headRotate": _lerp(0.0, 8.0, action_t) + sway_h * 0.7,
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
        b_small = math.sin(beat_frame * 0.09) * 1.2
        return {
            "torsoRotate": _lerp(0.0, 9.5, lean_t),
            "torsoDx": 0.0,
            "torsoDy": b_small,
            "headDx": _lerp(0.0, 8.0, lean_t),
            "headDy": _lerp(0.0, 3.0, lean_t) + b_small * 0.4,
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

    sway = math.sin(beat_frame * 0.08) * 1.8
    return {
        "torsoRotate": sway,
        "torsoDx": 0.0,
        "torsoDy": breath,
        "headDx": 0.0,
        "headDy": head_breath,
        "headRotate": math.cos(beat_frame * 0.06) * 1.8,
        "eyeOffsetX": None,
        "leftLeg": NEUTRAL_LEFT_LEG,
        "rightLeg": NEUTRAL_RIGHT_LEG,
        "leftArm": (-22.0, -196.0, -35.0 - sway * 0.5, -152.0, -31.0, -108.0 + breath * 0.8),
        "rightArm": (22.0, -196.0, 35.0 + sway * 0.5, -152.0, 31.0, -108.0 + breath * 0.8),
        "outlineLeftArm": False,
        "outlineRightArm": False,
    }


def _title_overshoot_scale(local_frame: int) -> Tuple[float, float]:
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
    words = [w for w in re.split(r"\s+", title.strip()) if w][:4]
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
    else:
        dot(lx, -263.0, 4.5)
        dot(rx, -263.0, 4.5)
        if is_talking:
            talking_mouth()
        else:
            line(mx - 5, -244, mx + 5, -244, 2.4)


def _render_figure_sprite(
    fig: Dict[str, Any],
    partner_bias_x: float,
    scale: float,
    local_frame: int,
    slide_opacity: float,
    is_talking: bool = False,
    facing: int = 1,
    eyes_closed: bool = False,
):
    from PIL import Image, ImageDraw, ImageFilter

    pose = str(fig.get("pose") or "idle")
    emotion = sanitize_emotion(fig.get("emotion"), pose)
    geo = get_pose_geometry(pose, local_frame)
    pad_l, pad_r, pad_t, pad_b = 200.0, 200.0, 345.0, 45.0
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

    ex, ey = to_px(0, 2)
    rx, ry = 58 * sc, 8 * sc
    d.ellipse((ex - rx, ey - ry, ex + rx, ey + ry), fill=(255, 255, 255, 18))

    body_hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(body_hi)

    for leg_key in ("leftLeg", "rightLeg"):
        x1, y1, x2, y2 = geo[leg_key]
        _draw_thick_round_segment(bd, to_px(x1, y1), to_px(x2, y2), 21 * sc, (255, 255, 255, 255))

    torso_dx = geo["torsoDx"]
    torso_dy = geo["torsoDy"]
    torso_rot = geo["torsoRotate"]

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
        bd.polygon(pts_c, fill=(255, 255, 255, 255))

    # Natuurlijke nek tussen romp en hoofd
    draw_rounded_capsule(-9.0, -232.0, 18.0, 26.0, 9.0)
    # Romp
    draw_rounded_capsule(-29.0, -214.0, 58.0, 106.0, 28.0)

    def draw_forearm_edges(arm: Tuple[float, ...], t_start: float, arm_w: float = 17.0, edge_w: float = 2.6) -> None:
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
        # Smooth fingertip arc connecting upper end -> lower end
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
        _draw_thick_round_polyline(bd, full_pts, 17 * sc, (255, 255, 255, 255))
        if outline_forearm:
            draw_forearm_edges(arm, t_start)

    hand_in_front = pose in ("think", "facepalm")
    draw_smooth_arm(geo["leftArm"], bool(geo["outlineLeftArm"]))
    draw_smooth_arm(geo["rightArm"], False if hand_in_front else bool(geo["outlineRightArm"]))

    hdx, hdy, hrot = geo["headDx"], geo["headDy"], geo["headRotate"]
    eye_off = geo["eyeOffsetX"] if geo["eyeOffsetX"] is not None else partner_bias_x

    def xform_head(lx: float, ly: float) -> Tuple[float, float]:
        hrx, hry = _rotate_pt(lx, ly, 0.0, -254.0, hrot)
        return xform_torso(hrx + hdx, hry + hdy)

    hx, hy = xform_head(0.0, -262.0)
    hr = 37.0 * sc
    bd.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=(255, 255, 255, 255))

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
        _draw_thick_round_polyline(bd, chin_pts, 17 * sc, (255, 255, 255, 255))
        draw_forearm_edges(geo["rightArm"], 0.54)

    body_1x = body_hi.resize((out_w, out_h), Image.Resampling.BILINEAR)
    shadow_1x = hi.resize((out_w, out_h), Image.Resampling.BILINEAR)

    alpha_mask = body_1x.getchannel("A").filter(ImageFilter.GaussianBlur(radius=max(2, round(6.5 * scale))))
    glow_alpha = alpha_mask.point(lambda p: int(p * 0.28))
    glow_img = Image.new("RGBA", (out_w, out_h), (255, 255, 255, 0))
    glow_img.putalpha(glow_alpha)

    combined = Image.alpha_composite(shadow_1x, glow_img)
    combined = Image.alpha_composite(combined, body_1x)

    if facing == -1:
        combined = combined.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    if slide_opacity < 0.999:
        ca = combined.getchannel("A").point(lambda p: int(p * slide_opacity))
        combined.putalpha(ca)

    anchor_x = int(round(pad_l * scale))
    anchor_y = int(round(pad_t * scale))
    return combined, anchor_x, anchor_y


class FastStageRenderer:
    def __init__(
        self,
        fmt: str,
        beats: List[Dict[str, Any]],
        beat_durations: List[float],
    ) -> None:
        import numpy as np
        from PIL import Image, ImageFont

        self.is_vertical = fmt != "16:9"
        self.width = 1080 if self.is_vertical else 1920
        self.height = 1920 if self.is_vertical else 1080
        self.floor_y = 1316 if self.is_vertical else 830
        self.items = build_timeline_ranges(beats, beat_durations)

        font_path = _find_bold_font_path()
        self._font_path = font_path
        self._font_cache: Dict[int, Any] = {}
        self._ImageFont = ImageFont

        w, h = self.width, self.height
        yy, xx = np.mgrid[0:h, 0:w]
        bg = np.empty((h, w, 3), dtype=np.float32)
        bg[..., 0] = BG_RGB[0]
        bg[..., 1] = BG_RGB[1]
        bg[..., 2] = BG_RGB[2]

        dx_g = (xx - w * 0.5) / (w * 0.68)
        dy_g = (yy - h) / (h * 0.68)
        dist_g = np.clip(np.sqrt(dx_g * dx_g + dy_g * dy_g), 0.0, 1.0)

        alpha_g = np.where(
            dist_g <= 0.46,
            0.13 + (0.045 - 0.13) * (dist_g / 0.46),
            0.045 * (1.0 - (dist_g - 0.46) / 0.54),
        )
        t_c = np.clip(dist_g / 0.46, 0.0, 1.0)
        glow_r = 244.0 + (217.0 - 244.0) * t_c
        glow_g = 227.0 + (155.0 - 227.0) * t_c
        glow_b = 74.0 + (38.0 - 74.0) * t_c
        bg[..., 0] = bg[..., 0] * (1.0 - alpha_g) + glow_r * alpha_g
        bg[..., 1] = bg[..., 1] * (1.0 - alpha_g) + glow_g * alpha_g
        bg[..., 2] = bg[..., 2] * (1.0 - alpha_g) + glow_b * alpha_g

        fx0 = int(round(w * 0.10))
        fx1 = int(round(w * 0.90))
        if 0 <= self.floor_y < h - 1 and fx1 > fx0:
            xs = np.linspace(0.0, 1.0, fx1 - fx0, dtype=np.float32)
            fa = np.where(xs < 0.2, xs / 0.2, np.where(xs > 0.8, (1.0 - xs) / 0.2, 1.0)) * 0.14
            bg[self.floor_y : self.floor_y + 2, fx0:fx1, :] = (
                bg[self.floor_y : self.floor_y + 2, fx0:fx1, :] * (1.0 - fa[None, :, None])
                + 255.0 * fa[None, :, None]
            )

        self.bg_u8 = np.clip(bg, 0, 255).astype(np.uint8)

        dx_v = (xx - w * 0.5) / (w * 0.72)
        dy_v = (yy - h * 0.5) / (h * 0.72)
        dist_v = np.sqrt(dx_v * dx_v + dy_v * dy_v)
        vig_dark = np.clip((dist_v - 0.5) / 0.5, 0.0, 1.0) * 0.74
        self.vig_fp = np.round((1.0 - vig_dark) * 256.0).astype(np.uint16)[..., None]

        tile = np.zeros((64, 64), dtype=np.float32)
        for gx, gy, light in GRAIN_DOTS:
            val = (255.0 * 0.045) if light else (-12.0)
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

    def _get_prop_sprite(self, kind: str, target_scale: float):
        from PIL import Image, ImageDraw

        cache_key = f"{kind}_{target_scale:.3f}"
        cached = self._prop_base_cache.get(cache_key)
        if cached is not None:
            return cached

        out_size = max(64, int(round(136 * target_scale)))
        ss = 2
        hi_size = out_size * ss
        sc = target_scale * ss
        ox = hi_size / 2.0
        oy = hi_size / 2.0

        def p(lx: float, ly: float) -> Tuple[float, float]:
            return ox + lx * sc, oy + ly * sc

        hi = Image.new("RGBA", (hi_size, hi_size), (0, 0, 0, 0))
        dr = ImageDraw.Draw(hi)

        # Subtiele warme halo en zachte vulling
        halo_r = 46.0 * sc
        dr.ellipse((ox - halo_r, oy - halo_r, ox + halo_r, oy + halo_r), fill=(*ACCENT_RGB, 18))

        stroke = (*ACCENT_RGB, 255)
        soft_fill = (*ACCENT_RGB, 22)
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
            dr.polygon(h_pts, fill=(*ACCENT_RGB, 26))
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
            dr.polygon(fl_pts, fill=(*ACCENT_RGB, 30))
            _draw_thick_round_polyline(dr, fl_pts, sw, stroke)
            in_pts = (
                [p(x, y) for x, y in _sample_cubic_pts((0, 22), (-8, 18), (-8, 4), (2, -4), 8)]
                + [p(x, y) for x, y in _sample_cubic_pts((2, -4), (10, 4), (10, 18), (0, 22), 8)]
            )
            _draw_thick_round_polyline(dr, in_pts, 4.2 * sc, stroke)
        elif kind == "crown":
            cr_pts = [p(-28, 18), p(-32, -16), p(-14, -2), p(0, -24), p(14, -2), p(32, -16), p(28, 18)]
            dr.polygon(cr_pts, fill=(*ACCENT_RGB, 28))
            _draw_thick_round_polyline(dr, cr_pts + [cr_pts[0]], sw, stroke)
            _draw_thick_round_segment(dr, p(-26, 26), p(26, 26), sw, stroke)
        elif kind == "lightning":
            lt_pts = [p(6, -34), p(-18, 4), p(-1, 4), p(-8, 34), p(20, -6), p(3, -6)]
            dr.polygon(lt_pts, fill=(*ACCENT_RGB, 36))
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
            dr.polygon(wr_pts, fill=(*ACCENT_RGB, 28))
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
            dr.polygon(st_pts, fill=(*ACCENT_RGB, 34))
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

        sprite = hi.resize((out_size, out_size), Image.Resampling.BILINEAR)
        self._prop_base_cache[cache_key] = sprite
        return sprite

    def _draw_prop_onto(
        self,
        canvas_u8: Any,
        beat: Dict[str, Any],
        fig_positions: List[Dict[str, Any]],
        local_frame: int,
    ) -> None:
        clean_prop = sanitize_prop(beat.get("prop"))
        if clean_prop == "none" or not fig_positions or local_frame < 2:
            return

        pop_scale, pop_op = _title_overshoot_scale(max(0, local_frame - 2))
        float_y = math.sin(local_frame * 0.12) * 5.0
        px = self.width * 0.5
        py = 655.0 if self.is_vertical else 370.0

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
                px = f0["x"] + (245.0 if self.is_vertical else 265.0)
                py = 705.0 if self.is_vertical else 385.0

        base_scale = 1.58 if self.is_vertical else 1.35
        eff_scale = base_scale * pop_scale
        sprite = self._get_prop_sprite(clean_prop, eff_scale)

        if pop_op < 0.999:
            sprite = sprite.copy()
            ca = sprite.getchannel("A").point(lambda p: int(p * pop_op))
            sprite.putalpha(ca)

        sw, sh = sprite.size
        left = int(round(px - sw / 2.0))
        top = int(round((py + float_y) - sh / 2.0))
        self._alpha_paste_np(canvas_u8, sprite, left, top)

    def _draw_arrow_onto(self, canvas_u8: Any, beat: Dict[str, Any], fig_positions: List[Dict[str, Any]], local_frame: int) -> None:
        from PIL import Image, ImageDraw

        arrow = beat.get("arrow")
        if not isinstance(arrow, dict) or not fig_positions or local_frame < 5:
            return

        from_pos = next((p for p in fig_positions if p["fig"]["who"] == arrow.get("from")), fig_positions[0])
        to_pos = next((p for p in fig_positions if p["fig"]["who"] == arrow.get("to")), fig_positions[-1])
        arrow_y_off = -555.0 if self.is_vertical else -455.0
        progress = _ease_out_cubic((local_frame - 4) / 16.0)
        sw = 10.0 if self.is_vertical else 9.0

        if from_pos is not to_pos:
            d = 1.0 if to_pos["x"] >= from_pos["x"] else -1.0
            x1 = from_pos["x"] + d * (14.0 if self.is_vertical else 18.0)
            y1 = from_pos["y"] + arrow_y_off
            x2 = to_pos["x"] - d * (14.0 if self.is_vertical else 18.0)
            y2 = to_pos["y"] + arrow_y_off
            cx = (x1 + x2) / 2.0
            cy = min(y1, y2) - (140.0 if self.is_vertical else 120.0)
            head_len = 30.0 if self.is_vertical else 26.0
        else:
            x1 = from_pos["x"] - 105.0
            y1 = from_pos["y"] + arrow_y_off - 125.0
            x2 = from_pos["x"] - 12.0
            y2 = from_pos["y"] + arrow_y_off + 10.0
            cx = from_pos["x"] - 20.0
            cy = y1 - 35.0
            head_len = 28.0 if self.is_vertical else 24.0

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
        col = (*ACCENT_RGB, 255)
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
            hcol = (*ACCENT_RGB, h_op)
            tip = ((x2 - bx0) * ss, (y2 - by0) * ss)
            _draw_thick_round_segment(dr, ((hx1 - bx0) * ss, (hy1 - by0) * ss), tip, sw * ss, hcol)
            _draw_thick_round_segment(dr, tip, ((hx2 - bx0) * ss, (hy2 - by0) * ss), sw * ss, hcol)

        ov_1x = ov.resize((bw, bh), Image.Resampling.BILINEAR)
        self._alpha_paste_np(canvas_u8, ov_1x, bx0, by0)

    def _draw_title_onto(self, canvas_u8: Any, beat: Dict[str, Any], local_frame: int) -> None:
        from PIL import Image, ImageDraw

        raw_title = str(beat.get("title") or "").upper().strip()
        title_lines = wrap_title_lines(raw_title, 13 if self.is_vertical else 22)
        if not title_lines:
            return

        longest = max(len(l) for l in title_lines)
        base_fs = 96 if self.is_vertical else 82
        max_w_safe = self.width * 0.84
        fs = max(54, min(base_fs, int(math.floor(max_w_safe / (longest * 0.62))))) if longest > 10 else base_fs
        t_scale, t_opacity = _title_overshoot_scale(local_frame)
        eff_fs = max(24, int(round(fs * t_scale)))
        line_h = int(round(eff_fs * 1.13))
        center_y = 340 if self.is_vertical else 190

        font = self._get_font(eff_fs)
        alpha_val = int(round(t_opacity * 255))
        box_h = line_h * len(title_lines) + 80
        by0 = max(0, center_y - box_h // 2)
        by1 = min(self.height, by0 + box_h)
        bh = by1 - by0
        if bh <= 0:
            return

        img = Image.new("RGBA", (self.width, bh), (0, 0, 0, 0))
        dr = ImageDraw.Draw(img)
        for idx, line in enumerate(title_lines):
            y_pos = (center_y - by0) + (idx - (len(title_lines) - 1) / 2.0) * line_h
            try:
                dr.text((self.width / 2.0, y_pos), line, font=font, fill=(*ACCENT_RGB, alpha_val), anchor="mm")
            except ValueError:
                bbox = dr.textbbox((0, 0), line, font=font)
                tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
                dr.text((self.width / 2.0 - tw / 2.0, y_pos - th / 2.0), line, font=font, fill=(*ACCENT_RGB, alpha_val))

        self._alpha_paste_np(canvas_u8, img, 0, by0)

    def _draw_speech_bubble_onto(
        self,
        canvas_u8: Any,
        dlg: Dict[str, str],
        speaker_fp: Dict[str, Any],
        local_frame: int,
    ) -> None:
        from PIL import Image, ImageDraw

        lines = wrap_bubble_lines(dlg.get("text", ""), max_chars=22 if self.is_vertical else 28, max_lines=3)
        if not lines:
            return
        pop_scale, pop_op = _title_overshoot_scale(local_frame)
        float_y = math.sin(local_frame * 0.14) * 3.0

        fs = 40 if self.is_vertical else 32
        font = self._get_font(fs)
        tmp_img = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
        tmp_dr = ImageDraw.Draw(tmp_img)
        max_tw = max((tmp_dr.textbbox((0, 0), ln, font=font)[2] - tmp_dr.textbbox((0, 0), ln, font=font)[0]) for ln in lines)
        line_h = int(round(fs * 1.24))
        pad_x = 34 if self.is_vertical else 28
        pad_y = 22 if self.is_vertical else 18
        bw = min(int(self.width * 0.72), max(220, int(max_tw + pad_x * 2)))
        bh = int(line_h * len(lines) + pad_y * 2)

        head_top_y = speaker_fp["y"] - 299.0 * speaker_fp["scale"]
        tail_h = 30.0
        box_bottom = head_top_y - tail_h - (26.0 if self.is_vertical else 20.0) + float_y
        box_top = box_bottom - bh

        cx = speaker_fp["x"]
        if speaker_fp["fig"].get("at") == "left":
            cx += 75.0
        elif speaker_fp["fig"].get("at") == "right":
            cx -= 75.0
        margin_x = 64.0
        box_left = max(margin_x, min(self.width - margin_x - bw, cx - bw / 2.0))
        box_right = box_left + bw

        tail_tip_x = max(box_left + 38.0, min(box_right - 38.0, speaker_fp["x"]))
        tail_tip_y = head_top_y - (10.0 if self.is_vertical else 8.0) + float_y
        tail_base_l = max(box_left + 26.0, tail_tip_x - 22.0)
        tail_base_r = min(box_right - 26.0, tail_tip_x + 22.0)

        # Render in compact sprite with subtle scale animation
        pad = 24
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
        alpha_val = int(round(max(0.0, min(1.0, pop_op)) * 255))
        fill_white = (255, 255, 255, alpha_val)
        border_yellow = (*ACCENT_RGB, alpha_val)
        tail_poly = [
            (tail_base_l - sx0, ly1 - 4),
            (tail_tip_x - sx0, tail_tip_y - sy0),
            (tail_base_r - sx0, ly1 - 4),
        ]

        dr.rounded_rectangle((lx0, ly0, lx1, ly1), radius=26, fill=fill_white, outline=border_yellow, width=6)
        dr.polygon(tail_poly, fill=fill_white)
        dr.line([tail_poly[0], tail_poly[1], tail_poly[2]], fill=border_yellow, width=6)
        # Naadloze binnenovergang tussen staart en ballon
        dr.line([(tail_base_l - sx0 + 4, ly1 - 3), (tail_base_r - sx0 - 4, ly1 - 3)], fill=fill_white, width=8)

        text_col = (7, 8, 12, alpha_val)
        text_cx = (lx0 + lx1) / 2.0
        for idx, ln in enumerate(lines):
            ty = ly0 + pad_y + line_h * (idx + 0.5)
            try:
                dr.text((text_cx, ty), ln, font=font, fill=text_col, anchor="mm")
            except ValueError:
                bb = dr.textbbox((0, 0), ln, font=font)
                dr.text((text_cx - (bb[2] - bb[0]) / 2.0, ty - (bb[3] - bb[1]) / 2.0), ln, font=font, fill=text_col)

        if abs(pop_scale - 1.0) > 0.01:
            nw = max(4, int(round(sw * pop_scale)))
            nh = max(4, int(round(sh * pop_scale)))
            ov = ov.resize((nw, nh), Image.Resampling.BILINEAR)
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
    ) -> None:
        from PIL import Image, ImageDraw

        if opacity <= 0.04:
            return
        if kind == "kiss_heart":
            sprite = self._get_prop_sprite("heart", scale)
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
            col = (*ACCENT_RGB, alpha_v)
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
            sprite = hi.resize((size, size), Image.Resampling.BILINEAR)
            self._alpha_paste_np(canvas_u8, sprite, int(round(x - size / 2.0)), int(round(y - size / 2.0)))

    def render_frame_rgb_bytes(self, frame_idx: int) -> bytes:
        import numpy as np

        beat_idx, beat, local_frame = find_beat_at_frame(self.items, frame_idx)
        figs = beat.get("figures") or []
        same_at = len(figs) == 2 and figs[0].get("at") == figs[1].get("at")
        dlg = detect_dialogue_info(beat)

        is_pair = len(figs) == 2
        poses_set = {str(f.get("pose") or "idle") for f in figs}
        is_hug_pair = is_pair and figs[0].get("pose") == "hug" and figs[1].get("pose") == "hug"
        is_kiss_pair = is_pair and figs[0].get("pose") == "kiss" and figs[1].get("pose") == "kiss"
        is_approach_pair = is_pair and ("walk_toward" in poses_set and not is_hug_pair and not is_kiss_pair)
        is_punch_pair = is_pair and ("punch" in poses_set)
        is_argue_pair = is_pair and ("argue" in poses_set)

        approach_p = _ease_out_cubic(min(1.0, local_frame / 38.0))
        punch_phase = local_frame % 42
        punch_impact = (
            max(0.0, 1.0 - (punch_phase - 14) / 12.0)
            if (is_punch_pair and 14 <= punch_phase <= 26)
            else 0.0
        )

        fig_positions: List[Dict[str, Any]] = []
        for idx, fig in enumerate(figs):
            pose = sanitize_pose(fig.get("pose"))
            fx = _get_slot_x(str(fig.get("at") or "center"), self.width, self.is_vertical)
            if same_at:
                fx += (-155.0 if self.is_vertical else -195.0) if idx == 0 else (155.0 if self.is_vertical else 195.0)
            is_left_side = is_pair and ((idx == 0) if same_at else (fig.get("at") == "left" or (fig.get("at") == "center" and idx == 0)))
            is_right_side = is_pair and not is_left_side

            if is_hug_pair:
                target_off = 94.0 if self.is_vertical else 84.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * _ease_out_cubic(min(1.0, local_frame / 28.0))
            elif is_kiss_pair:
                target_off = 104.0 if self.is_vertical else 92.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * _ease_out_cubic(min(1.0, local_frame / 30.0))
            elif is_approach_pair:
                target_off = 148.0 if self.is_vertical else 162.0
                end_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (end_x - fx) * approach_p
            elif is_punch_pair:
                target_off = 138.0 if self.is_vertical else 148.0
                base_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (base_x - fx) * _ease_out_cubic(min(1.0, local_frame / 16.0))
                if pose != "punch" and punch_impact > 0.0:
                    fx += (-1.0 if is_left_side else 1.0) * punch_impact * (28.0 if self.is_vertical else 24.0)
            elif is_argue_pair:
                target_off = 215.0 if self.is_vertical else 228.0
                base_x = self.width * 0.5 + (-target_off if is_left_side else target_off)
                fx = fx + (base_x - fx) * _ease_out_cubic(min(1.0, local_frame / 22.0))

            fy = 1310.0 if self.is_vertical else 825.0
            sc = 1.62 if self.is_vertical else 1.32
            facing = -1 if (is_right_side and pose_should_mirror_on_right(pose)) else 1
            if is_pair:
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

        # Basislaag (statische beat-achtergrond cachen zodra titel + pijl volledig staan)
        is_settled = local_frame >= 20
        if is_settled and beat_idx in self._settled_beat_cache:
            frame_u8 = self._settled_beat_cache[beat_idx].copy()
        else:
            frame_u8 = self.bg_u8.copy()
            self._draw_arrow_onto(frame_u8, beat, fig_positions, local_frame)
            self._draw_title_onto(frame_u8, beat, local_frame)
            if is_settled:
                self._settled_beat_cache[beat_idx] = frame_u8.copy()

        # Teken witte pictogrammen met emotie (mond beweegt bij dialoog of talk/argue)
        slide_p = _ease_out_quint(local_frame / SLIDE_IN_FRAMES)
        slide_op = 0.20 + slide_p * 0.80
        speaker_fp: Optional[Dict[str, Any]] = None
        for fp in fig_positions:
            fig = fp["fig"]
            geo = get_pose_geometry(str(fig.get("pose") or "idle"), local_frame)
            is_dlg_speaker = bool(dlg and fig.get("who") == dlg["who"])
            is_talking = is_dlg_speaker or bool(geo.get("forceTalking"))
            if is_dlg_speaker:
                speaker_fp = fp
            sdir = -1.0 if fp["is_left_side"] else 1.0
            slide_off = 0.0 if (is_hug_pair or is_kiss_pair or is_approach_pair) else (1.0 - slide_p) * 56.0 * sdir
            sprite, ax, ay = _render_figure_sprite(
                fig=fig,
                partner_bias_x=fp["bias"],
                scale=fp["scale"],
                local_frame=local_frame,
                slide_opacity=slide_op,
                is_talking=is_talking,
                facing=fp["facing"],
                eyes_closed=bool(geo.get("eyesClosed")),
            )
            left = int(round(fp["x"] + slide_off)) - ax
            top = int(round(fp["y"])) - ay
            self._alpha_paste_np(frame_u8, sprite, left, top)

        # Subtiele interactie-effecten (hartje bij kus, impactring bij klap)
        if is_kiss_pair and local_frame > 20:
            t_k = min(1.0, (local_frame - 20) / 14.0)
            bob = math.sin(local_frame * 0.14) * 6.0
            self._draw_interaction_effect_onto(
                frame_u8,
                "kiss_heart",
                self.width * 0.5,
                (765.0 if self.is_vertical else 378.0) - t_k * 24.0 + bob,
                (0.85 if self.is_vertical else 0.72) * (0.75 + 0.25 * _ease_out_cubic(t_k)),
                _ease_out_cubic(t_k),
            )
        elif is_punch_pair and punch_impact > 0.08:
            dir_off = 28.0 if figs[0].get("pose") == "punch" else -28.0
            self._draw_interaction_effect_onto(
                frame_u8,
                "impact_ring",
                self.width * 0.5 + dir_off,
                995.0 if self.is_vertical else 570.0,
                (1.05 if self.is_vertical else 0.90) * (0.55 + (1.0 - punch_impact) * 0.95),
                punch_impact * 0.90,
            )

        # Teken tekstwolkje als een personage spreekt; anders het zwevende gele uitleg-icoon
        if dlg and speaker_fp is not None:
            self._draw_speech_bubble_onto(frame_u8, dlg, speaker_fp, local_frame)
        else:
            self._draw_prop_onto(frame_u8, beat, fig_positions, local_frame)

        # Past vignet & fijne korrel razendsnel toe via vooraf berekende NumPy-tabellen
        out_i16 = ((frame_u8.astype(np.uint16) * self.vig_fp) >> 8).astype(np.int16) + self.grain_i16
        out_u8 = np.clip(out_i16, 0, 255).astype(np.uint8)
        return out_u8.tobytes()


def render_chunk_pillow_mp4(
    fmt: str,
    beats: List[Dict[str, Any]],
    beat_durations: List[float],
    start_frame: int,
    end_frame: int,
    out_mp4: Path,
    frame_step: int = 2,
) -> None:
    renderer = FastStageRenderer(fmt=fmt, beats=beats, beat_durations=beat_durations)
    w, h = renderer.width, renderer.height
    total_chunk_frames = max(1, end_frame - start_frame)
    step = max(1, frame_step)

    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-framerate", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-g", str(FPS), "-bf", "0", "-pix_fmt", "yuv420p",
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
