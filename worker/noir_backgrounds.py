"""
Architecturale noir lijn-art achtergronden & warm-amber praktische belichting
voor Unspoken_Standard (CPU-geoptimaliseerd met per-room RGBA cache).

Elke achtergrond wordt maximaal één keer per (room, size, floor_y, desat, accent)
getekend en daarna razendsnel per frame geblend — zodat we de beeldkwaliteit
van de referentievideo halen zonder vertraging in de render-wachtrij.
"""

from __future__ import annotations

import math
import re
from typing import Dict, List, Optional, Tuple

NOIR_ROOM_IDS = (
    "living_room_couch",
    "bedroom_night",
    "courtyard_gate",
    "dining_room",
    "cafe_patio",
    "night_alley",
    "street_cafe",
)

AMBER_CORE_RGB = (255, 242, 178)
AMBER_GOLD_RGB = (255, 181, 61)
AMBER_DEEP_RGB = (110, 50, 8)

_LIVING_ROOM_RE = re.compile(
    r"\b(scroll|scrolling|couch|sofa|living\s*room|phone|notification|instagram|facebook|tiktok|"
    r"app|whatsapp|text(?:ing|ed)?|dm|message|bericht|telefoon|bank|woonkamer|scherm)\b",
    re.IGNORECASE,
)
_BEDROOM_RE = re.compile(
    r"\b(bed|bedroom|sleep|night|alone|midnight|pillow|blanket|window|moon|unfollow|quiet|"
    r"overthink|slaapkamer|nacht|alleen|raam|maan|pieker|starend)\b",
    re.IGNORECASE,
)
_COURTYARD_RE = re.compile(
    r"\b(gate|door|leave|leaving|enter|coming\s+in|arriving|walk\s+out|step\s+out|home|house|"
    r"poort|deur|binnen|weggaan|vertrek|huis)\b",
    re.IGNORECASE,
)
_DINING_RE = re.compile(
    r"\b(dinner|dining|eat|plate|food|meal|kitchen|table|family|parent|mother|father|wife|"
    r"husband|grant|ignored|eettafel|eten|bord|keuken|tafel|familie|moeder|vader|negeren)\b",
    re.IGNORECASE,
)
_CAFE_PATIO_RE = re.compile(
    r"\b(friends|group|party|crowd|laugh|bar|patio|terrace|celebrate|talk(?:ing)?\s+with|"
    r"vrienden|groep|feest|lachen|terras|gezellig|publiek)\b",
    re.IGNORECASE,
)
_NIGHT_ALLEY_RE = re.compile(
    r"\b(chase|chasing|run|running|alley|street|walk\s+away|left\s+behind|regret|miss(?:ing)?|"
    r"lose|losing|count(?:ing)?|achternajagen|rennen|straat|steeg|weglopen|spijt|missen|verliezen)\b",
    re.IGNORECASE,
)
_STREET_CAFE_RE = re.compile(
    r"\b(coffee|cup|stay|stayed|still\s+there|beside\s+you|support|listen|close\s+to|choose|"
    r"koffie|kopje|blijft|blijven|naast\s+je|steun|luisteren|dichtbij)\b",
    re.IGNORECASE,
)
DESATURATE_TURN_RE = re.compile(
    r"\b(losing|lose\s+the\s+people|walked\s+away|left\s+behind|no\s+one\s+left|end\s+up\s+alone|"
    r"stop\s+noticing|forget\s+who\s+stayed|verliezen|kwijtraken|helemaal\s+alleen|niemand\s+over)\b",
    re.IGNORECASE,
)

_DEFAULT_CYCLE = (
    "living_room_couch",
    "bedroom_night",
    "courtyard_gate",
    "dining_room",
    "cafe_patio",
    "night_alley",
    "street_cafe",
)


def pick_noir_room_for_beat(
    room_setting: Optional[str] = None,
    scenic_action: Optional[str] = None,
    poses: Optional[List[str]] = None,
    say: str = "",
    beat_index: int = 0,
    prev_room: Optional[str] = None,
) -> str:
    """Kiest deterministisch een bijpassende architecturale noir-achtergrond per beat."""
    explicit = str(room_setting or "none").strip()
    if explicit in NOIR_ROOM_IDS:
        return explicit

    scenic = str(scenic_action or "none").strip()
    pose_list = list(poses or [])
    text = str(say or "")

    if scenic == "table_group":
        return "cafe_patio"
    if scenic == "trash_bin":
        return "night_alley"
    if scenic == "clock_giant":
        return "bedroom_night"
    if scenic == "phone_glow":
        if _BEDROOM_RE.search(text):
            return "bedroom_night"
        if _DINING_RE.search(text):
            return "dining_room"
        return "living_room_couch" if beat_index % 2 == 0 else "bedroom_night"

    if "door_slam" in pose_list or "open_door" in pose_list:
        return "courtyard_gate"
    if "scroll_phone" in pose_list:
        if re.search(r"\b(couch|sofa|living\s*room|bank|woonkamer)\b", text, re.IGNORECASE):
            return "living_room_couch"
        return "bedroom_night" if _BEDROOM_RE.search(text) else "living_room_couch"
    if "sit_think" in pose_list:
        return "street_cafe" if _STREET_CAFE_RE.search(text) else "bedroom_night"
    if "walk_away" in pose_list or "litter_trash" in pose_list:
        return "night_alley"
    if "hug" in pose_list or "kiss" in pose_list:
        return "bedroom_night"
    if "gossip_whisper" in pose_list:
        return "cafe_patio"
    if "argue" in pose_list or "shout" in pose_list:
        return "dining_room" if _DINING_RE.search(text) else "night_alley"

    if _STREET_CAFE_RE.search(text):
        return "street_cafe"
    if _DINING_RE.search(text):
        return "dining_room"
    if _COURTYARD_RE.search(text):
        return "courtyard_gate"
    if _CAFE_PATIO_RE.search(text):
        return "cafe_patio"
    if _NIGHT_ALLEY_RE.search(text):
        return "night_alley"
    if _BEDROOM_RE.search(text):
        return "bedroom_night"
    if _LIVING_ROOM_RE.search(text):
        return "living_room_couch"

    chosen = _DEFAULT_CYCLE[beat_index % len(_DEFAULT_CYCLE)]
    if prev_room and chosen == prev_room:
        chosen = _DEFAULT_CYCLE[(beat_index + 1) % len(_DEFAULT_CYCLE)]
    return chosen


def should_desaturate_beat(
    say: str,
    contrast_tone: str = "none",
    beat_index: int = 0,
    total_beats: int = 0,
) -> bool:
    """Dramatische zwart-wit desaturatie-beat vlak voor de warme afsluiting (zoals 0:31 referentie)."""
    is_late_turn = total_beats >= 5 and (total_beats - 3) <= beat_index <= (total_beats - 2)
    return bool(is_late_turn and (contrast_tone == "wrong" or DESATURATE_TURN_RE.search(say or "")))


def _clamp_u8(v: float) -> int:
    return max(0, min(255, int(round(v))))


def _draw_radial_glow(
    draw_img,
    cx: float,
    cy: float,
    radius: float,
    alpha: float,
    warm_rgb: Tuple[int, int, int],
    desat: bool,
) -> None:
    """Snelle gelaagde warme amber halo via Pillow Draw (éénmaal gecachet per kamer)."""
    from PIL import ImageDraw

    dr = ImageDraw.Draw(draw_img, "RGBA")
    core_rgb = (242, 242, 248) if desat else AMBER_CORE_RGB
    mid_rgb = (180, 180, 190) if desat else warm_rgb
    outer_rgb = (78, 78, 86) if desat else AMBER_DEEP_RGB
    steps = [
        (1.00, outer_rgb, 0.14),
        (0.76, outer_rgb, 0.22),
        (0.56, mid_rgb, 0.26),
        (0.36, mid_rgb, 0.38),
        (0.20, core_rgb, 0.48),
        (0.09, core_rgb, 0.72),
    ]
    for frac, rgb, a_mul in steps:
        r = radius * frac
        a = _clamp_u8(255.0 * alpha * a_mul)
        if a <= 0 or r < 1.0:
            continue
        dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(rgb[0], rgb[1], rgb[2], a))


def _draw_bulb(img, x: float, y: float, r: float, warm_rgb: Tuple[int, int, int], desat: bool) -> None:
    from PIL import ImageDraw

    _draw_radial_glow(img, x, y, r * 9.0, 0.24 if desat else 0.70, warm_rgb, desat)
    dr = ImageDraw.Draw(img, "RGBA")
    core = (234, 234, 240, 255) if desat else (*AMBER_CORE_RGB, 255)
    dr.ellipse((x - r, y - r, x + r, y + r), fill=core, outline=(*warm_rgb, 230), width=1)


def _draw_string_lights(img, x1, y1, cx, cy, x2, y2, count, bulb_r, warm_rgb, desat) -> None:
    from PIL import ImageDraw

    dr = ImageDraw.Draw(img, "RGBA")
    pts = []
    for i in range(25):
        t = i / 24.0
        inv = 1.0 - t
        pts.append((inv * inv * x1 + 2 * inv * t * cx + t * t * x2, inv * inv * y1 + 2 * inv * t * cy + t * t * y2))
    dr.line(pts, fill=(255, 255, 255, 110), width=2)
    for i in range(1, count):
        t = i / float(count)
        inv = 1.0 - t
        bx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2
        by = inv * inv * y1 + 2 * inv * t * cy + t * t * y2
        dr.line([(bx, by), (bx, by + bulb_r * 1.4)], fill=(255, 255, 255, 115), width=1)
        _draw_bulb(img, bx, by + bulb_r * 2.2, bulb_r, warm_rgb, desat)


def _draw_crescent_moon(img, cx: float, cy: float, r: float, desat: bool) -> None:
    from PIL import ImageDraw

    _draw_radial_glow(img, cx, cy, r * 3.6, 0.16 if desat else 0.24, (255, 255, 255), True)
    dr = ImageDraw.Draw(img, "RGBA")
    dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(247, 247, 250, 255))
    ox, oy = cx + r * 0.42, cy - r * 0.18
    rr = r * 0.86
    dr.ellipse((ox - rr, oy - rr, ox + rr, oy + rr), fill=(3, 4, 10, 255))


def _draw_glowing_window(img, x, y, w, h, warm_rgb, desat, panes_x=2, panes_y=3) -> None:
    from PIL import ImageDraw

    _draw_radial_glow(img, x + w * 0.5, y + h * 0.5, max(w, h) * 1.5, 0.16 if desat else 0.46, warm_rgb, desat)
    dr = ImageDraw.Draw(img, "RGBA")
    fill_col = (122, 122, 132, 255) if desat else (warm_rgb[0], warm_rgb[1], warm_rgb[2], 255)
    top_col = (165, 165, 175, 255) if desat else (*AMBER_CORE_RGB, 255)
    dr.rectangle((x, y, x + w, y + h), fill=fill_col, outline=(255, 255, 255, 175), width=2)
    dr.rectangle((x + 2, y + 2, x + w - 2, y + h * 0.36), fill=top_col)
    for i in range(1, panes_x):
        px = x + (w * i) / float(panes_x)
        dr.line([(px, y), (px, y + h)], fill=(18, 12, 6, 255), width=2)
    for j in range(1, panes_y):
        py = y + (h * j) / float(panes_y)
        dr.line([(x, py), (x + w, py)], fill=(18, 12, 6, 255), width=2)


def _draw_perspective_tiles(img, vx, vy, y_top, y_bot, width, cols, rows, alpha, warm_pt=None) -> None:
    from PIL import ImageDraw

    if warm_pt is not None:
        wx, wy, wr, wrgb, wdesat = warm_pt
        _draw_radial_glow(img, wx, wy, wr, 0.12 if wdesat else 0.36, wrgb, wdesat)
    dr = ImageDraw.Draw(img, "RGBA")
    col = (255, 255, 255, _clamp_u8(255 * alpha))
    for r in range(rows + 1):
        t = (r / float(rows)) ** 1.85
        y = y_top + (y_bot - y_top) * t
        dr.line([(0, y), (width, y)], fill=col, width=1)
    for c in range(-cols, cols + 1):
        bx = vx + c * (width / (cols * 0.72))
        tx = vx + (bx - vx) * max(0.05, (y_top - vy) / max(1.0, y_bot - vy))
        dr.line([(tx, y_top), (bx, y_bot)], fill=col, width=1)


def _draw_streetlamp(img, base_x, base_y, lamp_h, direction, scale, warm_rgb, desat) -> None:
    from PIL import ImageDraw

    top_y = base_y - lamp_h
    arm_x = base_x + direction * 48 * scale
    head_y = top_y + 26 * scale
    _draw_radial_glow(img, arm_x, head_y + 12 * scale, 220 * scale, 0.24 if desat else 0.78, warm_rgb, desat)

    dr = ImageDraw.Draw(img, "RGBA")
    cone_col = (210, 210, 220, 34) if desat else (*warm_rgb, 48)
    dr.polygon(
        [
            (arm_x - 16 * scale, head_y + 10 * scale),
            (arm_x + 16 * scale, head_y + 10 * scale),
            (arm_x + 150 * scale, base_y + 36 * scale),
            (arm_x - 150 * scale, base_y + 36 * scale),
        ],
        fill=cone_col,
    )
    dr.line([(base_x, base_y), (base_x, top_y + 26 * scale), (arm_x, top_y + 8 * scale), (arm_x, head_y - 12 * scale)], fill=(255, 255, 255, 150), width=max(2, int(round(4.2 * scale))))
    dr.polygon(
        [
            (base_x - 11 * scale, base_y),
            (base_x - 6 * scale, base_y - 56 * scale),
            (base_x + 6 * scale, base_y - 56 * scale),
            (base_x + 11 * scale, base_y),
        ],
        fill=(7, 7, 9, 255),
        outline=(255, 255, 255, 136),
    )
    glass_col = (224, 224, 232, 255) if desat else (*AMBER_CORE_RGB, 255)
    dr.polygon(
        [
            (arm_x - 13 * scale, head_y),
            (arm_x + 13 * scale, head_y),
            (arm_x + 9 * scale, head_y + 28 * scale),
            (arm_x - 9 * scale, head_y + 28 * scale),
        ],
        fill=glass_col,
        outline=(255, 255, 255, 210),
    )
    dr.polygon(
        [
            (arm_x - 20 * scale, head_y + 2 * scale),
            (arm_x, head_y - 16 * scale),
            (arm_x + 20 * scale, head_y + 2 * scale),
        ],
        fill=(9, 9, 11, 255),
        outline=(255, 255, 255, 210),
    )


def _draw_leaf_vine(img, start_x, start_y, length, sway, scale, desat, warm_rgb) -> None:
    from PIL import ImageDraw

    dr = ImageDraw.Draw(img, "RGBA")
    pts = []
    for i in range(11):
        t = i / 10.0
        pts.append((start_x + math.sin(t * 2.8) * sway * scale + t * 14 * scale, start_y + t * length))
    dr.line(pts, fill=(255, 255, 255, 118), width=max(1, int(round(1.6 * scale))))
    l_fill = (29, 29, 34, 220) if desat else (warm_rgb[0], warm_rgb[1], warm_rgb[2], 62)
    l_out = (255, 255, 255, 98) if desat else (255, 244, 210, 128)
    for i, (lx, ly) in enumerate(pts[1:], 1):
        side = 1 if i % 2 == 0 else -1
        rx, ry = 12 * scale, 6.2 * scale
        ox = lx + side * rx
        dr.ellipse((ox - rx, ly - ry, ox + rx, ly + ry), fill=l_fill, outline=l_out, width=1)


def _draw_branch_corner(img, x, y, dir_x, scale, desat, warm_rgb) -> None:
    from PIL import ImageDraw

    dr = ImageDraw.Draw(img, "RGBA")
    s = scale
    dr.line([(x, y), (x + dir_x * 90 * s, y + 34 * s), (x + dir_x * 190 * s, y + 18 * s)], fill=(255, 255, 255, 84), width=max(1, int(round(2.2 * s))))
    dr.line([(x + dir_x * 62 * s, y + 18 * s), (x + dir_x * 110 * s, y + 66 * s), (x + dir_x * 164 * s, y + 84 * s)], fill=(255, 255, 255, 76), width=max(1, int(round(1.8 * s))))
    l_fill = (20, 20, 24, 220) if desat else (warm_rgb[0], warm_rgb[1], warm_rgb[2], 32)
    l_out = (255, 255, 255, 82) if desat else (*AMBER_CORE_RGB, 92)
    for lx, ly in ((45, 16), (82, 24), (116, 22), (154, 18), (186, 18), (96, 52), (134, 70), (164, 84)):
        px = x + dir_x * lx * s
        py = y + ly * s
        dr.ellipse((px - 14 * s, py - 6 * s, px + 14 * s, py + 6 * s), fill=l_fill, outline=l_out, width=1)


def render_noir_room_pil(
    room_id: str,
    width: int,
    height: int,
    floor_y: float,
    warm_rgb: Tuple[int, int, int] = AMBER_GOLD_RGB,
    desaturated: bool = False,
):
    """Bouwt één complete architecturale noir achtergrond als RGBA Pillow Image."""
    from PIL import Image, ImageDraw

    img = Image.new("RGBA", (width, height), (2, 2, 3, 255))
    dr = ImageDraw.Draw(img, "RGBA")
    is_v = height > width
    s = (width / 1080.0) if is_v else (height / 1080.0)
    w, h = float(width), float(height)
    fy = float(floor_y)

    if room_id == "living_room_couch":
        corner_x = w * (0.30 if is_v else 0.32)
        wall_top = fy - (980 if is_v else 610) * s
        dr.line([(corner_x, wall_top), (corner_x, fy - 36 * s)], fill=(255, 255, 255, 72), width=2)
        dr.line([(0, wall_top - 260 * s), (corner_x, wall_top), (w, wall_top)], fill=(255, 255, 255, 58), width=2)
        dr.line([(0, fy + 70 * s), (corner_x, fy - 36 * s), (w, fy - 36 * s)], fill=(255, 255, 255, 86), width=2)
        _draw_radial_glow(img, w * 0.14, fy - 400 * s, w * 0.56, 0.20 if desaturated else 0.62, warm_rgb, desaturated)
        # Left bookshelf & right niche
        dr = ImageDraw.Draw(img, "RGBA")
        sh_x, sh_y, sh_w, sh_h = w * 0.015, fy - (980 if is_v else 620) * s, 195 * s, 440 * s
        dr.polygon([(sh_x, sh_y), (sh_x + sh_w, sh_y + 56 * s), (sh_x + sh_w, sh_y + sh_h + 36 * s), (sh_x, sh_y + sh_h)], outline=(255, 255, 255, 72))
        for r in range(1, 4):
            ry = sh_y + (sh_h * r) / 3.6
            dr.line([(sh_x, ry), (sh_x + sh_w, ry + 50 * s)], fill=(255, 255, 255, 62), width=2)
        dr.rectangle((w * 0.56, fy - (880 if is_v else 540) * s, w * 0.90, fy - (670 if is_v else 390) * s), outline=(255, 255, 255, 42), width=2)
        # Floor lamp
        lx = w * (0.14 if is_v else 0.17)
        st_y = fy - (520 if is_v else 390) * s
        _draw_radial_glow(img, lx, st_y + 34 * s, w * (0.44 if is_v else 0.28), 0.24 if desaturated else 0.85, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        dr.line([(lx, fy - 30 * s), (lx, st_y + 58 * s)], fill=(255, 255, 255, 160), width=max(2, int(round(4.5 * s))))
        shade_col = (210, 210, 218, 255) if desaturated else (*warm_rgb, 255)
        dr.polygon([(lx - 42 * s, st_y), (lx + 42 * s, st_y), (lx + 68 * s, st_y + 80 * s), (lx - 68 * s, st_y + 80 * s)], fill=shade_col, outline=(255, 255, 255, 220))
        # Dark couch silhouette
        cx, cw = w * (0.04 if is_v else 0.24), w * (0.88 if is_v else 0.56)
        dr.rounded_rectangle((cx + 28 * s, fy - 300 * s, cx + cw - 28 * s, fy - 90 * s), radius=int(24 * s), fill=(7, 7, 9, 255), outline=(255, 255, 255, 126), width=2)
        dr.rounded_rectangle((cx, fy - 110 * s, cx + cw, fy + 8 * s), radius=int(18 * s), fill=(9, 9, 12, 255), outline=(255, 255, 255, 134), width=2)
        # Coffee table corner
        tx, ty = w * 0.66, fy + (160 if is_v else 88) * s
        dr.polygon([(tx, ty), (w + 20, ty - 26 * s), (w + 20, ty + 28 * s), (tx + 12 * s, ty + 52 * s)], fill=(5, 5, 7, 255), outline=(255, 255, 255, 118))

    elif room_id == "bedroom_night":
        corner_x = w * (0.34 if is_v else 0.36)
        wall_top = fy - (1020 if is_v else 620) * s
        dr.line([(corner_x, wall_top), (corner_x, fy - 30 * s)], fill=(255, 255, 255, 58), width=2)
        dr.line([(0, wall_top - 240 * s), (corner_x, wall_top), (w, wall_top - 120 * s)], fill=(255, 255, 255, 58), width=2)
        dr.line([(0, fy + 90 * s), (corner_x, fy - 30 * s), (w, fy - 30 * s)], fill=(255, 255, 255, 72), width=2)
        _draw_radial_glow(img, w * 0.11, fy - 340 * s, w * 0.46, 0.18 if desaturated else 0.64, warm_rgb, desaturated)
        _draw_string_lights(img, 0, wall_top - 120 * s, corner_x * 0.55, wall_top + 125 * s, corner_x + 18 * s, wall_top + 60 * s, 7, 6.0 * s, warm_rgb, desaturated)
        _draw_string_lights(img, corner_x + 18 * s, wall_top + 60 * s, w * 0.55, wall_top + 170 * s, w * 0.72, wall_top + 42 * s, 5, 5.4 * s, warm_rgb, desaturated)
        # Window + city skyline + moon
        win_x, win_y = w * (0.56 if is_v else 0.62), fy - (880 if is_v else 540) * s
        win_w, win_h = w * (0.34 if is_v else 0.25), (410 if is_v else 300) * s
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rectangle((win_x, win_y, win_x + win_w, win_y + win_h), fill=(7, 10, 22, 255), outline=(255, 255, 255, 148), width=3)
        _draw_crescent_moon(img, win_x + win_w * 0.74, win_y + win_h * 0.22, 22 * s, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        for bi, (bx_f, bh_f, bw_f) in enumerate(((0.02, 0.42, 0.18), (0.18, 0.32, 0.16), (0.34, 0.46, 0.20), (0.52, 0.26, 0.18), (0.68, 0.38, 0.17), (0.83, 0.30, 0.18))):
            bx, bw, bh = win_x + win_w * bx_f, win_w * bw_f, win_h * bh_f
            by = win_y + win_h - bh
            dr.rectangle((bx, by, bx + bw, by + bh), fill=(7, 8, 15, 255), outline=(255, 255, 255, 42))
            for r in range(max(2, int(bh / (24 * s)))):
                for c in range(3):
                    if (bi * 7 + r * 3 + c * 5) % 4 == 0:
                        wc = (210, 210, 220, 140) if desaturated else (*AMBER_GOLD_RGB, 220)
                        dr.rectangle((bx + (8 + c * 16) * s, by + (10 + r * 22) * s, bx + (15 + c * 16) * s, by + (19 + r * 22) * s), fill=wc)
        dr.line([(win_x + win_w * 0.5, win_y), (win_x + win_w * 0.5, win_y + win_h)], fill=(255, 255, 255, 110), width=2)
        dr.line([(win_x, win_y + win_h * 0.52), (win_x + win_w, win_y + win_h * 0.52)], fill=(255, 255, 255, 110), width=2)
        # Left shelf + vine
        fs_x, fs_y = w * 0.04, fy - (740 if is_v else 470) * s
        dr.line([(fs_x, fs_y), (fs_x + 190 * s, fs_y + 42 * s)], fill=(255, 255, 255, 134), width=3)
        _draw_leaf_vine(img, fs_x + 148 * s, fs_y - 22 * s, 210 * s, 18, s, desaturated, warm_rgb)
        # Bed with duvet crosshatch
        dr = ImageDraw.Draw(img, "RGBA")
        bx, bw, btop = w * (0.14 if is_v else 0.24), w * (0.72 if is_v else 0.52), fy - 135 * s
        dr.rounded_rectangle((bx, btop, bx + bw, btop + 148 * s), radius=int(12 * s), fill=(8, 8, 10, 255), outline=(255, 255, 255, 134), width=2)
        for gx in range(int(46 * s), int(bw), int(46 * s)):
            dr.line([(bx + gx, btop + 4), (bx + gx + 14 * s, btop + 144 * s)], fill=(255, 255, 255, 36), width=1)
        # Nightstand & woven lamp
        ns_x, ns_y = w * 0.02, fy - 125 * s
        dr.rectangle((ns_x, ns_y, ns_x + 138 * s, ns_y + 160 * s), fill=(6, 6, 8, 255), outline=(255, 255, 255, 134), width=2)
        tl_x, tl_y = ns_x + 68 * s, ns_y - 102 * s
        _draw_radial_glow(img, tl_x, tl_y + 46 * s, 210 * s, 0.20 if desaturated else 0.85, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        tl_col = (214, 214, 224, 255) if desaturated else (*warm_rgb, 255)
        dr.polygon([(tl_x - 36 * s, tl_y), (tl_x + 36 * s, tl_y), (tl_x + 52 * s, tl_y + 96 * s), (tl_x - 52 * s, tl_y + 96 * s)], fill=tl_col, outline=(255, 255, 255, 210))

    elif room_id == "courtyard_gate":
        _draw_perspective_tiles(img, w * 0.52, fy - (420 if is_v else 280) * s, fy - 60 * s, h, w, 5, 8, 0.16, (w * 0.34, fy + 20 * s, w * 0.52, warm_rgb, desaturated))
        dr = ImageDraw.Draw(img, "RGBA")
        for hx, hy, hw, hh in ((w * 0.54, fy - 380 * s, 180 * s, 300 * s), (w * 0.72, fy - 430 * s, 240 * s, 350 * s)):
            dr.rectangle((hx, hy, hx + hw, hy + hh), fill=(6, 6, 8, 255), outline=(255, 255, 255, 58), width=2)
            _draw_glowing_window(img, hx + 32 * s, hy + 62 * s, 48 * s, 56 * s, warm_rgb, desaturated, 2, 2)
        _draw_streetlamp(img, w * 0.48, fy - 40 * s, 380 * s, 1, 0.72 * s, warm_rgb, desaturated)
        fac_w = w * 0.25
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rectangle((0, 0, fac_w, fy + 20 * s), fill=(5, 5, 7, 255), outline=(255, 255, 255, 130), width=2)
        _draw_glowing_window(img, -10 * s, fy - 680 * s, fac_w * 0.56, 260 * s, warm_rgb, desaturated, 2, 3)
        _draw_radial_glow(img, fac_w * 0.74, fy - 600 * s, 165 * s, 0.22 if desaturated else 0.72, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        # Open gate bars
        for i in range(6):
            bx = fac_w + 28 * s + i * 20 * s
            dr.line([(bx, fy - 8 * s), (bx, fy - 455 * s)], fill=(255, 255, 255, 118), width=2)
            rx = w * 0.90 - i * 22 * s
            dr.line([(rx, fy - 8 * s), (rx, fy - 455 * s)], fill=(255, 255, 255, 118), width=2)
        _draw_branch_corner(img, w, fy - 900 * s, -1, 1.35 * s, desaturated, warm_rgb)

    elif room_id == "dining_room":
        corner_x = w * 0.34
        wall_top = fy - (980 if is_v else 610) * s
        dr.line([(corner_x, wall_top), (corner_x, fy - 26 * s)], fill=(255, 255, 255, 58), width=2)
        dr.line([(0, wall_top - 220 * s), (corner_x, wall_top), (w, wall_top)], fill=(255, 255, 255, 62), width=2)
        dr.line([(0, fy + 75 * s), (corner_x, fy - 26 * s), (w, fy - 26 * s)], fill=(255, 255, 255, 72), width=2)
        dr.rectangle((w * 0.04, fy - 560 * s, w * 0.04 + 195 * s, fy), outline=(255, 255, 255, 134), width=3)
        _draw_radial_glow(img, w * 0.11, fy - 300 * s, 260 * s, 0.14 if desaturated else 0.36, warm_rgb, desaturated)
        _draw_leaf_vine(img, corner_x + 120 * s, fy - 660 * s, 185 * s, 16, s, desaturated, warm_rgb)
        px = w * (0.66 if is_v else 0.60)
        py = fy - (690 if is_v else 470) * s
        _draw_radial_glow(img, px, py + 12 * s, 210 * s, 0.22 if desaturated else 0.85, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        cone_col = (220, 220, 230, 42) if desaturated else (*warm_rgb, 64)
        dr.polygon([(px - 52 * s, py + 8 * s), (px + 52 * s, py + 8 * s), (px + 260 * s, fy - 40 * s), (px - 240 * s, fy - 40 * s)], fill=cone_col)
        dr.line([(px, 0), (px, py - 36 * s)], fill=(255, 255, 255, 145), width=2)
        dr.pieslice((px - 54 * s, py - 48 * s, px + 54 * s, py + 60 * s), 180, 360, fill=(7, 7, 9, 255), outline=(255, 255, 255, 204), width=2)
        tx, ty, tw = w * 0.42, fy - 195 * s, w * 0.56
        dr.polygon([(tx, ty + 26 * s), (tx + tw, ty), (tx + tw + 24 * s, ty + 95 * s), (tx - 18 * s, ty + 115 * s)], fill=(7, 7, 9, 255), outline=(255, 255, 255, 158))
        dr.line([(tx + 20 * s, ty + 115 * s), (tx + 20 * s, fy + 90 * s)], fill=(255, 255, 255, 134), width=max(2, int(round(6 * s))))

    elif room_id == "cafe_patio":
        _draw_crescent_moon(img, w * 0.87, fy - (880 if is_v else 580) * s, 28 * s, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        bw = w * 0.24
        dr.rectangle((0, fy - 760 * s, bw, fy), fill=(5, 5, 7, 255), outline=(255, 255, 255, 118), width=2)
        _draw_glowing_window(img, 18 * s, fy - 470 * s, bw * 0.72, 230 * s, warm_rgb, desaturated, 2, 2)
        _draw_string_lights(img, bw, fy - 680 * s, w * 0.56, fy - 570 * s, w + 10, fy - 660 * s, 8, 6.2 * s, warm_rgb, desaturated)
        _draw_string_lights(img, bw * 0.6, fy - 560 * s, w * 0.50, fy - 470 * s, w * 0.94, fy - 560 * s, 6, 5.2 * s, warm_rgb, desaturated)
        _draw_perspective_tiles(img, w * 0.5, fy - 220 * s, fy - 20 * s, h, w, 5, 6, 0.12, (w * 0.5, fy + 80 * s, w * 0.54, warm_rgb, desaturated))
        _draw_branch_corner(img, 0, fy - 940 * s, 1, 1.3 * s, desaturated, warm_rgb)

    elif room_id == "night_alley":
        vx, vy = w * 0.56, fy - (390 if is_v else 250) * s
        _draw_perspective_tiles(img, vx, vy, vy + 70 * s, h, w, 6, 10, 0.18, (vx + 120 * s, fy - 40 * s, w * 0.58, warm_rgb, desaturated))
        dr = ImageDraw.Draw(img, "RGBA")
        dr.polygon([(0, fy - 920 * s), (vx - 110 * s, vy - 180 * s), (vx - 110 * s, vy + 70 * s), (0, fy + 120 * s)], fill=(5, 5, 7, 255), outline=(255, 255, 255, 124))
        dr.polygon([(w, fy - 960 * s), (vx + 110 * s, vy - 200 * s), (vx + 110 * s, vy + 70 * s), (w, fy + 140 * s)], fill=(5, 5, 7, 255), outline=(255, 255, 255, 120))
        _draw_glowing_window(img, w * 0.06, fy - 620 * s, 145 * s, 185 * s, warm_rgb, desaturated, 2, 3)
        _draw_glowing_window(img, w * 0.25, fy - 470 * s, 96 * s, 130 * s, warm_rgb, desaturated, 2, 2)
        _draw_streetlamp(img, w * 0.42, vy + 100 * s, 260 * s, 1, 0.56 * s, warm_rgb, desaturated)
        _draw_streetlamp(img, w * 0.90, fy + 40 * s, 620 * s, -1, 1.05 * s, warm_rgb, desaturated)
        _draw_branch_corner(img, 0, fy - 960 * s, 1, 1.4 * s, desaturated, warm_rgb)

    elif room_id == "street_cafe":
        _draw_perspective_tiles(img, w * 0.5, fy - 180 * s, fy - 24 * s, h, w, 5, 7, 0.14, (w * 0.72, fy + 60 * s, w * 0.56, warm_rgb, desaturated))
        dr = ImageDraw.Draw(img, "RGBA")
        sw = w * 0.58
        dr.rectangle((0, fy - 820 * s, sw, fy), fill=(6, 6, 8, 255), outline=(255, 255, 255, 114), width=2)
        _draw_radial_glow(img, sw * 0.42, fy - 340 * s, 260 * s, 0.14 if desaturated else 0.34, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        aw_y, aw_bot = fy - 620 * s, fy - 495 * s
        dr.polygon([(0, aw_y), (sw + 76 * s, aw_y - 28 * s), (sw + 132 * s, aw_bot), (0, aw_bot + 24 * s)], fill=(11, 11, 15, 255), outline=(255, 255, 255, 184))
        for i in range(1, 7):
            f = i / 7.0
            dr.line([(f * (sw + 76 * s), aw_y - f * 28 * s), (f * (sw + 132 * s), aw_bot + (1 - f) * 24 * s)], fill=(255, 255, 255, 110), width=2)
        tb_x, tb_y = w * 0.46, fy - 128 * s
        dr.line([(tb_x, tb_y), (tb_x, fy + 28 * s)], fill=(255, 255, 255, 150), width=max(2, int(round(7 * s))))
        dr.ellipse((tb_x - 152 * s, tb_y - 28 * s, tb_x + 152 * s, tb_y + 28 * s), fill=(7, 7, 9, 255), outline=(255, 255, 255, 174), width=2)
        _draw_streetlamp(img, w * 0.88, fy + 12 * s, 720 * s, -1, 1.05 * s, warm_rgb, desaturated)

    return img
