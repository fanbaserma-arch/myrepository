"""
Exacte Python-port van StageScene voor razendsnelle CPU-rendering zonder browser:
  - 10 poses (incl. explain & think), 6 gezichtsuitdrukkingen, 9 minimalistische gele iconen
  - Slide-in, vloergloed, korrel, vignet, pijlen en gele titels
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
    "nod",
    "hands_up",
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
    if pose in ("point", "explain"):
        return "confident"
    if pose in ("think", "lean_in"):
        return "curious"
    if pose in ("step_back", "arms_crossed", "walk_away"):
        return "tense"
    if pose == "hands_up":
        return "shocked"
    if pose == "nod":
        return "happy"
    return "neutral"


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
            "torsoRotate": 5.5,
            "torsoDx": 0.0,
            "torsoDy": bounce,
            "headDx": 0.0,
            "headDy": bounce * 0.4,
            "headRotate": 0.0,
            "eyeOffsetX": 6.5,
            "leftLeg": (-13.0, -114.0 + bounce, -19.0 + stride * 24.0, -11.0 - max(0.0, stride) * 8.0),
            "rightLeg": (13.0, -114.0 + bounce, 19.0 - stride * 24.0, -11.0 - max(0.0, -stride) * 8.0),
            "leftArm": (-22.0, -196.0, -36.0 - stride * 18.0, -154.0, -40.0 - stride * 26.0, -112.0),
            "rightArm": (22.0, -196.0, 36.0 + stride * 18.0, -154.0, 42.0 + stride * 26.0, -112.0),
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

    draw_smooth_arm(geo["leftArm"], bool(geo["outlineLeftArm"]))
    draw_smooth_arm(geo["rightArm"], False if pose == "think" else bool(geo["outlineRightArm"]))

    hdx, hdy, hrot = geo["headDx"], geo["headDy"], geo["headRotate"]
    eye_off = geo["eyeOffsetX"] if geo["eyeOffsetX"] is not None else partner_bias_x

    def xform_head(lx: float, ly: float) -> Tuple[float, float]:
        hrx, hry = _rotate_pt(lx, ly, 0.0, -254.0, hrot)
        return xform_torso(hrx + hdx, hry + hdy)

    hx, hy = xform_head(0.0, -262.0)
    hr = 37.0 * sc
    bd.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=(255, 255, 255, 255))

    _draw_facial_features(bd, xform_head, emotion, eye_off, sc, is_talking=is_talking, local_frame=local_frame)

    if pose == "think" and geo["outlineRightArm"]:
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

    def render_frame_rgb_bytes(self, frame_idx: int) -> bytes:
        import numpy as np

        beat_idx, beat, local_frame = find_beat_at_frame(self.items, frame_idx)
        figs = beat.get("figures") or []
        same_at = len(figs) == 2 and figs[0].get("at") == figs[1].get("at")
        dlg = detect_dialogue_info(beat)

        fig_positions: List[Dict[str, Any]] = []
        for idx, fig in enumerate(figs):
            fx = _get_slot_x(str(fig.get("at") or "center"), self.width, self.is_vertical)
            if same_at:
                fx += (-155.0 if self.is_vertical else -195.0) if idx == 0 else (155.0 if self.is_vertical else 195.0)
            fy = 1310.0 if self.is_vertical else 825.0
            sc = 1.62 if self.is_vertical else 1.32
            bias = (3.5 if fig.get("at") == "left" else (-3.5 if fig.get("at") == "right" else 0.0)) if len(figs) == 2 else 0.0
            fig_positions.append({"fig": fig, "x": fx, "y": fy, "scale": sc, "bias": bias})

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

        # Teken witte pictogrammen met emotie (alleen sprekend personage heeft pratende mond)
        slide_p = _ease_out_quint(local_frame / SLIDE_IN_FRAMES)
        slide_op = 0.20 + slide_p * 0.80
        speaker_fp: Optional[Dict[str, Any]] = None
        for fp in fig_positions:
            fig = fp["fig"]
            is_talking = bool(dlg and fig.get("who") == dlg["who"])
            if is_talking:
                speaker_fp = fp
            sdir = -1.0 if fig.get("at") == "left" else 1.0
            slide_off = (1.0 - slide_p) * 56.0 * sdir
            sprite, ax, ay = _render_figure_sprite(
                fig=fig,
                partner_bias_x=fp["bias"],
                scale=fp["scale"],
                local_frame=local_frame,
                slide_opacity=slide_op,
                is_talking=is_talking,
            )
            left = int(round(fp["x"] + slide_off)) - ax
            top = int(round(fp["y"])) - ay
            self._alpha_paste_np(frame_u8, sprite, left, top)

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
