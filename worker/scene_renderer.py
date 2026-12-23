"""
Exacte Python-port van StageScene (?render=1) voor razendsnelle CPU-rendering
zonder headless browser:
  - Zelfde 8 poses, slide-in, vloergloed, korrel, vignet, pijlen en gele titels
  - Supersampled (2x) anti-aliased figuren met zachte witte gloed
  - Geoptimaliseerde NumPy-compositing naar FFmpeg rawvideo (rgb24)
"""

from __future__ import annotations

import math
import os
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
    "arms_crossed",
    "point",
    "step_back",
    "lean_in",
    "walk_away",
    "nod",
    "hands_up",
)

GRAIN_DOTS = [
    ((i * 29 + 11) % 64, (i * 43 + 7) % 64, i % 2 == 0)
    for i in range(76)
]

NEUTRAL_LEFT_LEG = (-17.0, -112.0, -23.0, -12.0)
NEUTRAL_RIGHT_LEG = (17.0, -112.0, 23.0, -12.0)
NEUTRAL_LEFT_ARM = (-30.0, -194.0, -42.0, -150.0, -34.0, -108.0)
NEUTRAL_RIGHT_ARM = (30.0, -194.0, 42.0, -150.0, 34.0, -108.0)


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


def get_pose_geometry(pose_input: str, beat_frame: int) -> Dict[str, Any]:
    pose = sanitize_pose(pose_input)
    breath = math.sin(beat_frame * 0.11) * 2.0
    head_breath = math.sin(beat_frame * 0.11 - 0.5) * 1.4
    action_t = _ease_out_cubic((beat_frame - 3) / 13.0)

    if pose == "arms_crossed":
        crossed = action_t > 0.35
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.7,
            "headDx": 0.0,
            "headDy": head_breath * 0.6,
            "headRotate": 0.0,
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-30, -192, -48, -152, 24, -148), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (30, -192, 48, -152, -24, -154), action_t),
            "outlineLeftArm": crossed,
            "outlineRightArm": crossed,
        }

    if pose == "point":
        pulse = math.sin((beat_frame - 16) * 0.22) * 3.0 if beat_frame > 16 else 0.0
        return {
            "torsoRotate": _lerp(0.0, 5.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.7,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, 6.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-17, -112, -28, -12), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (17, -112, 26, -12), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-30, -194, -46, -150, -34, -108), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (30, -194, 78, -200 + pulse * 0.3, 132, -205 + pulse), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "step_back":
        return {
            "torsoRotate": _lerp(0.0, -10.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.7,
            "headDx": 0.0,
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, -4.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-17, -112, -38, -12), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (17, -112, 36, -24), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-30, -192, -60, -154, -28, -138), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (30, -192, 58, -162, 26, -150), action_t),
            "outlineLeftArm": action_t > 0.35,
            "outlineRightArm": action_t > 0.35,
        }

    if pose == "lean_in":
        return {
            "torsoRotate": _lerp(0.0, 11.0, action_t),
            "torsoDx": 0.0,
            "torsoDy": breath * 0.7,
            "headDx": _lerp(0.0, 5.0, action_t),
            "headDy": head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": _lerp(0.0, 6.0, action_t),
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-17, -112, -28, -12), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (17, -112, 30, -12), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-30, -192, -14, -148, 18, -134), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (30, -192, 56, -154, 72, -140), action_t),
            "outlineLeftArm": action_t > 0.3,
            "outlineRightArm": False,
        }

    if pose == "walk_away":
        cycle = beat_frame * 0.24
        stride = math.sin(cycle)
        bounce = -abs(math.cos(cycle)) * 4.0
        return {
            "torsoRotate": 6.0,
            "torsoDx": 0.0,
            "torsoDy": bounce,
            "headDx": 0.0,
            "headDy": bounce * 0.4,
            "headRotate": 0.0,
            "eyeOffsetX": 7.0,
            "leftLeg": (-14.0, -112.0 + bounce, -22.0 + stride * 26.0, -12.0 - max(0.0, stride) * 8.0),
            "rightLeg": (14.0, -112.0 + bounce, 22.0 - stride * 26.0, -12.0 - max(0.0, -stride) * 8.0),
            "leftArm": (-30.0, -194.0, -46.0 - stride * 22.0, -150.0, -48.0 - stride * 32.0, -110.0),
            "rightArm": (30.0, -194.0, 46.0 + stride * 22.0, -150.0, 52.0 + stride * 32.0, -110.0),
            "outlineLeftArm": True,
            "outlineRightArm": True,
        }

    if pose == "nod":
        nod_wave = 0.0
        if 10 <= beat_frame <= 46:
            nod_wave = math.sin(((beat_frame - 10) / 18.0) * math.pi * 2.0) * 0.85
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": breath * 0.8,
            "headDx": 0.0,
            "headDy": max(0.0, nod_wave) * 9.0 + head_breath * 0.5,
            "headRotate": nod_wave * 8.0,
            "eyeOffsetX": None,
            "leftLeg": NEUTRAL_LEFT_LEG,
            "rightLeg": NEUTRAL_RIGHT_LEG,
            "leftArm": NEUTRAL_LEFT_ARM,
            "rightArm": NEUTRAL_RIGHT_ARM,
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    if pose == "hands_up":
        return {
            "torsoRotate": 0.0,
            "torsoDx": 0.0,
            "torsoDy": _lerp(0.0, -3.0, action_t) + breath * 0.8,
            "headDx": 0.0,
            "headDy": _lerp(0.0, -5.0, action_t) + head_breath,
            "headRotate": 0.0,
            "eyeOffsetX": None,
            "leftLeg": _lerp_tuple(NEUTRAL_LEFT_LEG, (-17, -112, -25, -12), action_t),
            "rightLeg": _lerp_tuple(NEUTRAL_RIGHT_LEG, (17, -112, 25, -12), action_t),
            "leftArm": _lerp_tuple(NEUTRAL_LEFT_ARM, (-30, -194, -68, -230, -58, -284), action_t),
            "rightArm": _lerp_tuple(NEUTRAL_RIGHT_ARM, (30, -194, 68, -230, 58, -284), action_t),
            "outlineLeftArm": False,
            "outlineRightArm": False,
        }

    sway = math.sin(beat_frame * 0.065) * 1.4
    return {
        "torsoRotate": sway,
        "torsoDx": 0.0,
        "torsoDy": breath,
        "headDx": 0.0,
        "headDy": head_breath,
        "headRotate": 0.0,
        "eyeOffsetX": None,
        "leftLeg": NEUTRAL_LEFT_LEG,
        "rightLeg": NEUTRAL_RIGHT_LEG,
        "leftArm": (-30.0, -194.0, -42.0 - sway * 0.5, -150.0, -34.0, -108.0 + breath * 0.6),
        "rightArm": (30.0, -194.0, 42.0 + sway * 0.5, -150.0, 34.0, -108.0 + breath * 0.6),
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


def _draw_rounded_polygon_rect(
    draw: Any,
    x: float,
    y: float,
    w: float,
    h: float,
    r: float,
    rot_cx: float,
    rot_cy: float,
    rot_deg: float,
    fill: Any,
) -> None:
    # Benader afgeronde rechthoek nauwkeurig als veelhoek zodat hij strak kan meedraaien
    pts: List[Tuple[float, float]] = []
    corners = [
        (x + w - r, y + r, -90, 0),
        (x + w - r, y + h - r, 0, 90),
        (x + r, y + h - r, 90, 180),
        (x + r, y + r, 180, 270),
    ]
    for ccx, ccy, a0, a1 in corners:
        for step in range(7):
            ang = math.radians(a0 + (a1 - a0) * (step / 6.0))
            px = ccx + math.cos(ang) * r
            py = ccy + math.sin(ang) * r
            pts.append(_rotate_pt(px, py, rot_cx, rot_cy, rot_deg))
    draw.polygon(pts, fill=fill)


def _render_figure_sprite(
    fig: Dict[str, Any],
    partner_bias_x: float,
    scale: float,
    local_frame: int,
    slide_opacity: float,
):
    from PIL import Image, ImageDraw, ImageFilter

    geo = get_pose_geometry(str(fig.get("pose") or "idle"), local_frame)
    # Bounding box in local fig-coords: x in [-190, 190], y in [-330, 30]
    pad_l, pad_r, pad_t, pad_b = 200.0, 200.0, 345.0, 45.0
    out_w = int(round((pad_l + pad_r) * scale))
    out_h = int(round((pad_t + pad_b) * scale))
    ss = 2  # 2x supersampling voor zijdezachte anti-aliased randen
    hi_w, hi_h = out_w * ss, out_h * ss
    sc = scale * ss
    ox = pad_l * sc
    oy = pad_t * sc

    def to_px(lx: float, ly: float) -> Tuple[float, float]:
        return ox + lx * sc, oy + ly * sc

    hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    d = ImageDraw.Draw(hi)

    # Zachte vloerreflectie
    ex, ey = to_px(0, 2)
    rx, ry = 58 * sc, 8 * sc
    d.ellipse((ex - rx, ey - ry, ex + rx, ey + ry), fill=(255, 255, 255, 18))

    body_hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(body_hi)

    # Benen
    for leg_key in ("leftLeg", "rightLeg"):
        x1, y1, x2, y2 = geo[leg_key]
        _draw_thick_round_segment(bd, to_px(x1, y1), to_px(x2, y2), 24 * sc, (255, 255, 255, 255))

    torso_dx = geo["torsoDx"]
    torso_dy = geo["torsoDy"]
    torso_rot = geo["torsoRotate"]

    def xform_torso(lx: float, ly: float) -> Tuple[float, float]:
        rx_pt, ry_pt = _rotate_pt(lx, ly, 0.0, -112.0, torso_rot)
        return to_px(rx_pt + torso_dx, ry_pt + torso_dy)

    # Romp
    pts_torso: List[Tuple[float, float]] = []
    rx_t = 28.0
    x0, y0, tw, th = -30.0, -212.0, 60.0, 110.0
    for ccx, ccy, a0, a1 in (
        (x0 + tw - rx_t, y0 + rx_t, -90, 0),
        (x0 + tw - rx_t, y0 + th - rx_t, 0, 90),
        (x0 + rx_t, y0 + th - rx_t, 90, 180),
        (x0 + rx_t, y0 + rx_t, 180, 270),
    ):
        for s in range(7):
            ang = math.radians(a0 + (a1 - a0) * (s / 6.0))
            pts_torso.append(xform_torso(ccx + math.cos(ang) * rx_t, ccy + math.sin(ang) * rx_t))
    bd.polygon(pts_torso, fill=(255, 255, 255, 255))

    # Armen (met optionele donkere snijrand)
    for arm_key, out_key in (("leftArm", "outlineLeftArm"), ("rightArm", "outlineRightArm")):
        ax1, ay1, ax2, ay2, ax3, ay3 = geo[arm_key]
        p1 = xform_torso(ax1, ay1)
        p2 = xform_torso(ax2, ay2)
        p3 = xform_torso(ax3, ay3)
        if geo[out_key]:
            _draw_thick_round_segment(bd, p1, p2, 25 * sc, (7, 8, 12, 255))
            _draw_thick_round_segment(bd, p2, p3, 25 * sc, (7, 8, 12, 255))
        _draw_thick_round_segment(bd, p1, p2, 21 * sc, (255, 255, 255, 255))
        _draw_thick_round_segment(bd, p2, p3, 21 * sc, (255, 255, 255, 255))

    # Hoofd & oogjes
    hdx, hdy, hrot = geo["headDx"], geo["headDy"], geo["headRotate"]
    eye_off = geo["eyeOffsetX"] if geo["eyeOffsetX"] is not None else partner_bias_x

    def xform_head(lx: float, ly: float) -> Tuple[float, float]:
        hrx, hry = _rotate_pt(lx, ly, 0.0, -254.0, hrot)
        return xform_torso(hrx + hdx, hry + hdy)

    hx, hy = xform_head(0.0, -262.0)
    hr = 37.0 * sc
    bd.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=(255, 255, 255, 255))

    er = 4.5 * sc
    for ex_local in (-11.0 + eye_off, 11.0 + eye_off):
        ex_pt, ey_pt = xform_head(ex_local, -262.0)
        bd.ellipse((ex_pt - er, ey_pt - er, ex_pt + er, ey_pt + er), fill=(7, 8, 12, 255))

    # Schaal terug naar 1x en voeg zachte witte gloed toe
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

        # 1. Pre-render statische achtergrond (bg + bottom warm glow + vloerlijn)
        w, h = self.width, self.height
        yy, xx = np.mgrid[0:h, 0:w]
        bg = np.empty((h, w, 3), dtype=np.float32)
        bg[..., 0] = BG_RGB[0]
        bg[..., 1] = BG_RGB[1]
        bg[..., 2] = BG_RGB[2]

        # Bottom warm glow gecentreerd op (0.5*w, h)
        dx_g = (xx - w * 0.5) / (w * 0.68)
        dy_g = (yy - h) / (h * 0.68)
        dist_g = np.clip(np.sqrt(dx_g * dx_g + dy_g * dy_g), 0.0, 1.0)

        # Piece-wise linear stops: 0->(244,227,74)@0.13, 0.46->(217,155,38)@0.045, 1.0->0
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

        # Horizontale zachte vloerlijn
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

        # 2. Precompute korrel + vignet voor supersnelle NumPy eindblend
        dx_v = (xx - w * 0.5) / (w * 0.72)
        dy_v = (yy - h * 0.5) / (h * 0.72)
        dist_v = np.sqrt(dx_v * dx_v + dy_v * dy_v)
        vig_dark = np.clip((dist_v - 0.5) / 0.5, 0.0, 1.0) * 0.74
        self.vig_fp = np.round((1.0 - vig_dark) * 256.0).astype(np.uint16)[..., None]

        # 64x64 korreltegel omzetten in snelle additieve delta na vignet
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

        # Cache per beat zodra pijl & titel uitgevouwen zijn (localFrame >= 20)
        self._settled_beat_cache: Dict[int, Any] = {}
        self._figure_cache: Dict[Tuple[Any, ...], Tuple[Any, int, int]] = {}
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

        # Sample Bezier-curve voor progressieve animatie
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

    def render_frame_rgb_bytes(self, frame_idx: int) -> bytes:
        import numpy as np

        beat_idx, beat, local_frame = find_beat_at_frame(self.items, frame_idx)
        figs = beat.get("figures") or []
        same_at = len(figs) == 2 and figs[0].get("at") == figs[1].get("at")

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

        # Teken witte pictogrammen (gecacht per figuur indien gewenst)
        slide_p = _ease_out_quint(local_frame / SLIDE_IN_FRAMES)
        slide_op = 0.20 + slide_p * 0.80
        for fp in fig_positions:
            fig = fp["fig"]
            sdir = -1.0 if fig.get("at") == "left" else 1.0
            slide_off = (1.0 - slide_p) * 56.0 * sdir
            # Klein cache-sleuteltje om onnodig opnieuw tekenen te beperken
            sprite, ax, ay = _render_figure_sprite(
                fig=fig,
                partner_bias_x=fp["bias"],
                scale=fp["scale"],
                local_frame=local_frame,
                slide_opacity=slide_op,
            )
            left = int(round(fp["x"] + slide_off)) - ax
            top = int(round(fp["y"])) - ay
            self._alpha_paste_np(frame_u8, sprite, left, top)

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
