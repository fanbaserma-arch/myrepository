"""
Architecturale noir lijn-art achtergronden & warm-amber praktische belichting
voor Unspoken_Standard (CPU-geoptimaliseerd met per-room RGBA cache).

Elke achtergrond wordt maximaal één keer per (room, size, floor_y, desat, accent)
getekend met vloeiende radial gradients (zonder harde ringen), subtiele achtergrond-
contrastverhouding, schone titelzone en coherente ruimtekeuze per verhaalmoment.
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
    total_beats: Optional[int] = None,
) -> str:
    """Kiest deterministisch een bijpassende architecturale noir-achtergrond; houdt één plek per verhaalmoment."""
    explicit = str(room_setting or "none").strip()
    if explicit in NOIR_ROOM_IDS:
        return explicit

    scenic = str(scenic_action or "none").strip()
    pose_list = list(poses or [])
    text = str(say or "")

    hard_trigger = False
    candidate: Optional[str] = None

    if scenic == "table_group":
        candidate = "cafe_patio"
        hard_trigger = True
    elif scenic == "trash_bin":
        candidate = "night_alley"
        hard_trigger = True
    elif scenic == "clock_giant":
        candidate = "bedroom_night"
        hard_trigger = True
    elif scenic == "phone_glow":
        hard_trigger = True
        if _BEDROOM_RE.search(text):
            candidate = "bedroom_night"
        elif _DINING_RE.search(text):
            candidate = "dining_room"
        else:
            candidate = "bedroom_night" if prev_room == "bedroom_night" else "living_room_couch"

    if candidate is None:
        if "door_slam" in pose_list or "open_door" in pose_list:
            candidate = "courtyard_gate"
            hard_trigger = True
        elif "scroll_phone" in pose_list:
            hard_trigger = True
            if re.search(r"\b(couch|sofa|living\s*room|bank|woonkamer)\b", text, re.IGNORECASE):
                candidate = "living_room_couch"
            else:
                candidate = "bedroom_night" if _BEDROOM_RE.search(text) else "living_room_couch"
        elif "litter_trash" in pose_list:
            candidate = "night_alley"
            hard_trigger = True
        elif "sit_think" in pose_list:
            candidate = "street_cafe" if _STREET_CAFE_RE.search(text) else "bedroom_night"
        elif "walk_away" in pose_list:
            candidate = "night_alley"
        elif "hug" in pose_list or "kiss" in pose_list:
            candidate = "bedroom_night"
        elif "gossip_whisper" in pose_list:
            candidate = "cafe_patio"
        elif "argue" in pose_list or "shout" in pose_list:
            candidate = "dining_room" if _DINING_RE.search(text) else "night_alley"

    has_keyword = False
    if candidate is None:
        if _STREET_CAFE_RE.search(text):
            candidate = "street_cafe"
            has_keyword = True
        elif _DINING_RE.search(text):
            candidate = "dining_room"
            has_keyword = True
        elif _COURTYARD_RE.search(text):
            candidate = "courtyard_gate"
            has_keyword = True
        elif _CAFE_PATIO_RE.search(text):
            candidate = "cafe_patio"
            has_keyword = True
        elif _NIGHT_ALLEY_RE.search(text):
            candidate = "night_alley"
            has_keyword = True
        elif _BEDROOM_RE.search(text):
            candidate = "bedroom_night"
            has_keyword = True
        elif _LIVING_ROOM_RE.search(text):
            candidate = "living_room_couch"
            has_keyword = True

    if total_beats is not None and total_beats > 0 and prev_room and beat_index > 0:
        # Houd dezelfde kamer vast binnen een verhaalmoment; wissel alleen bij harde locatiewissel of akte-overgang
        if hard_trigger and candidate:
            return candidate
        act_shift_1 = max(2, total_beats // 3)
        act_shift_2 = max(act_shift_1 + 2, (total_beats * 2) // 3)
        is_act_boundary = beat_index in (act_shift_1, act_shift_2) or (total_beats >= 5 and beat_index == total_beats - 1)
        if is_act_boundary and has_keyword and candidate:
            return candidate
        return prev_room

    if candidate is not None:
        return candidate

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
    """Dramatische zwart-wit desaturatie-beat vlak voor de warme afsluiting."""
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
    """Vloeiende, traploze radial gradient gloed zonder harde concentrische ringen."""
    from PIL import Image

    r = float(radius)
    if r < 2.0 or alpha <= 0.005:
        return

    w, h = draw_img.size
    x0 = max(0, int(math.floor(cx - r)))
    y0 = max(0, int(math.floor(cy - r)))
    x1 = min(w, int(math.ceil(cx + r)))
    y1 = min(h, int(math.ceil(cy + r)))
    if x1 <= x0 or y1 <= y0:
        return

    core_rgb = (242, 242, 248) if desat else AMBER_CORE_RGB
    mid_rgb = (176, 176, 186) if desat else warm_rgb
    outer_rgb = (78, 78, 86) if desat else AMBER_DEEP_RGB

    try:
        import numpy as np

        yy, xx = np.mgrid[y0:y1, x0:x1]
        dist = np.hypot(xx.astype(np.float32) - float(cx), yy.astype(np.float32) - float(cy)) / r
        t = np.clip(1.0 - dist, 0.0, 1.0)
        # Vloeiend exponentieel verloop zodat randen onzichtbaar wegsmelten in zwart
        a_norm = (t ** 2.65) * max(0.0, min(1.0, float(alpha)))

        core_mix = t ** 3.2
        outer_mix = np.clip((0.55 - t) / 0.55, 0.0, 1.0) ** 1.4
        patch = np.empty((y1 - y0, x1 - x0, 4), dtype=np.uint8)
        for ch in range(3):
            col_f = (
                float(mid_rgb[ch]) * (1.0 - core_mix - outer_mix * 0.55)
                + float(core_rgb[ch]) * core_mix
                + float(outer_rgb[ch]) * (outer_mix * 0.55)
            )
            patch[..., ch] = np.clip(col_f, 0.0, 255.0).astype(np.uint8)
        patch[..., 3] = np.clip(a_norm * 255.0, 0.0, 255.0).astype(np.uint8)
        ov_patch = Image.fromarray(patch, mode="RGBA")
        crop = draw_img.crop((x0, y0, x1, y1))
        draw_img.paste(Image.alpha_composite(crop, ov_patch), (x0, y0))
    except ImportError:
        from PIL import ImageDraw, ImageFilter

        ov = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
        dr = ImageDraw.Draw(ov, "RGBA")
        lx, ly = cx - x0, cy - y0
        r_mid = r * 0.48
        r_core = r * 0.20
        dr.ellipse((lx - r_mid, ly - r_mid, lx + r_mid, ly + r_mid), fill=(*mid_rgb, _clamp_u8(255.0 * alpha * 0.42)))
        dr.ellipse((lx - r_core, ly - r_core, lx + r_core, ly + r_core), fill=(*core_rgb, _clamp_u8(255.0 * alpha * 0.65)))
        ov = ov.filter(ImageFilter.GaussianBlur(radius=max(4.0, r * 0.26)))
        crop = draw_img.crop((x0, y0, x1, y1))
        draw_img.paste(Image.alpha_composite(crop, ov), (x0, y0))


def _draw_bulb(img, x: float, y: float, r: float, warm_rgb: Tuple[int, int, int], desat: bool) -> None:
    from PIL import ImageDraw

    _draw_radial_glow(img, x, y, r * 4.4, 0.12 if desat else 0.28, warm_rgb, desat)
    dr = ImageDraw.Draw(img, "RGBA")
    core = (224, 224, 232, 230) if desat else (*AMBER_CORE_RGB, 235)
    dr.ellipse((x - r, y - r, x + r, y + r), fill=core, outline=(*warm_rgb, 175), width=1)


def _draw_string_lights(img, x1, y1, cx, cy, x2, y2, count, bulb_r, warm_rgb, desat) -> None:
    from PIL import ImageDraw

    dr = ImageDraw.Draw(img, "RGBA")
    pts = []
    for i in range(25):
        t = i / 24.0
        inv = 1.0 - t
        pts.append((inv * inv * x1 + 2 * inv * t * cx + t * t * x2, inv * inv * y1 + 2 * inv * t * cy + t * t * y2))
    dr.line(pts, fill=(255, 255, 255, 58), width=1)
    for i in range(1, count):
        t = i / float(count)
        inv = 1.0 - t
        bx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2
        by = inv * inv * y1 + 2 * inv * t * cy + t * t * y2
        dr.line([(bx, by), (bx, by + bulb_r * 1.4)], fill=(255, 255, 255, 64), width=1)
        _draw_bulb(img, bx, by + bulb_r * 2.2, bulb_r, warm_rgb, desat)


def _draw_crescent_moon(img, cx: float, cy: float, r: float, desat: bool) -> None:
    from PIL import ImageDraw

    _draw_radial_glow(img, cx, cy, r * 2.8, 0.08 if desat else 0.14, (255, 255, 255), True)
    dr = ImageDraw.Draw(img, "RGBA")
    dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(235, 235, 240, 225))
    ox, oy = cx + r * 0.42, cy - r * 0.18
    rr = r * 0.86
    dr.ellipse((ox - rr, oy - rr, ox + rr, oy + rr), fill=(3, 4, 10, 255))


def _draw_glowing_window(img, x, y, w, h, warm_rgb, desat, panes_x=2, panes_y=3) -> None:
    from PIL import ImageDraw

    _draw_radial_glow(img, x + w * 0.5, y + h * 0.5, max(w, h) * 0.78, 0.08 if desat else 0.22, warm_rgb, desat)
    dr = ImageDraw.Draw(img, "RGBA")
    fill_col = (84, 84, 92, 175) if desat else (warm_rgb[0], warm_rgb[1], warm_rgb[2], 145)
    top_col = (120, 120, 130, 185) if desat else (*AMBER_CORE_RGB, 165)
    dr.rectangle((x, y, x + w, y + h), fill=fill_col, outline=(255, 255, 255, 76), width=2)
    dr.rectangle((x + 2, y + 2, x + w - 2, y + h * 0.36), fill=top_col)
    for i in range(1, panes_x):
        px = x + (w * i) / float(panes_x)
        dr.line([(px, y), (px, y + h)], fill=(14, 10, 6, 235), width=2)
    for j in range(1, panes_y):
        py = y + (h * j) / float(panes_y)
        dr.line([(x, py), (x + w, py)], fill=(14, 10, 6, 235), width=2)


def _draw_perspective_tiles(img, vx, vy, y_top, y_bot, width, cols, rows, alpha, warm_pt=None) -> None:
    from PIL import ImageDraw

    if warm_pt is not None:
        wx, wy, wr, wrgb, wdesat = warm_pt
        _draw_radial_glow(img, wx, wy, wr * 0.52, 0.06 if wdesat else 0.14, wrgb, wdesat)
    dr = ImageDraw.Draw(img, "RGBA")
    col = (255, 255, 255, _clamp_u8(255 * min(alpha, 0.08)))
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
    _draw_radial_glow(img, arm_x, head_y + 12 * scale, 138 * scale, 0.12 if desat else 0.36, warm_rgb, desat)

    dr = ImageDraw.Draw(img, "RGBA")
    cone_col = (210, 210, 220, 14) if desat else (*warm_rgb, 20)
    dr.polygon(
        [
            (arm_x - 16 * scale, head_y + 10 * scale),
            (arm_x + 16 * scale, head_y + 10 * scale),
            (arm_x + 130 * scale, base_y + 32 * scale),
            (arm_x - 130 * scale, base_y + 32 * scale),
        ],
        fill=cone_col,
    )
    dr.line([(base_x, base_y), (base_x, top_y + 26 * scale), (arm_x, top_y + 8 * scale), (arm_x, head_y - 12 * scale)], fill=(255, 255, 255, 76), width=max(1, int(round(3.4 * scale))))
    dr.polygon(
        [
            (base_x - 10 * scale, base_y),
            (base_x - 5 * scale, base_y - 52 * scale),
            (base_x + 5 * scale, base_y - 52 * scale),
            (base_x + 10 * scale, base_y),
        ],
        fill=(6, 6, 8, 255),
        outline=(255, 255, 255, 68),
    )
    glass_col = (210, 210, 220, 220) if desat else (*AMBER_CORE_RGB, 235)
    dr.polygon(
        [
            (arm_x - 12 * scale, head_y),
            (arm_x + 12 * scale, head_y),
            (arm_x + 8 * scale, head_y + 26 * scale),
            (arm_x - 8 * scale, head_y + 26 * scale),
        ],
        fill=glass_col,
        outline=(255, 255, 255, 110),
    )
    dr.polygon(
        [
            (arm_x - 18 * scale, head_y + 2 * scale),
            (arm_x, head_y - 14 * scale),
            (arm_x + 18 * scale, head_y + 2 * scale),
        ],
        fill=(8, 8, 10, 255),
        outline=(255, 255, 255, 110),
    )


def _draw_leaf_vine(img, start_x, start_y, length, sway, scale, desat, warm_rgb) -> None:
    from PIL import ImageDraw

    dr = ImageDraw.Draw(img, "RGBA")
    pts = []
    for i in range(11):
        t = i / 10.0
        pts.append((start_x + math.sin(t * 2.8) * sway * scale + t * 14 * scale, start_y + t * length))
    dr.line(pts, fill=(255, 255, 255, 52), width=max(1, int(round(1.4 * scale))))
    l_fill = (24, 24, 28, 180) if desat else (warm_rgb[0], warm_rgb[1], warm_rgb[2], 30)
    l_out = (255, 255, 255, 48) if desat else (255, 244, 210, 62)
    for i, (lx, ly) in enumerate(pts[1:], 1):
        side = 1 if i % 2 == 0 else -1
        rx, ry = 10 * scale, 5.2 * scale
        ox = lx + side * rx
        dr.ellipse((ox - rx, ly - ry, ox + rx, ly + ry), fill=l_fill, outline=l_out, width=1)


def _draw_branch_corner(img, x, y, dir_x, scale, desat, warm_rgb) -> None:
    from PIL import ImageDraw

    dr = ImageDraw.Draw(img, "RGBA")
    s = scale
    # Compact gehouden in buitenste hoek (max ~135*s) zodat gecentreerde titels altijd 100% vrij blijven
    dr.line([(x, y), (x + dir_x * 64 * s, y + 22 * s), (x + dir_x * 128 * s, y + 12 * s)], fill=(255, 255, 255, 42), width=max(1, int(round(1.8 * s))))
    dr.line([(x + dir_x * 46 * s, y + 14 * s), (x + dir_x * 82 * s, y + 46 * s), (x + dir_x * 116 * s, y + 58 * s)], fill=(255, 255, 255, 38), width=max(1, int(round(1.4 * s))))
    l_fill = (18, 18, 22, 180) if desat else (warm_rgb[0], warm_rgb[1], warm_rgb[2], 18)
    l_out = (255, 255, 255, 42) if desat else (*AMBER_CORE_RGB, 48)
    for lx, ly in ((34, 12), (62, 18), (88, 16), (118, 14), (72, 38), (98, 50), (116, 58)):
        px = x + dir_x * lx * s
        py = y + ly * s
        dr.ellipse((px - 10 * s, py - 4.5 * s, px + 10 * s, py + 4.5 * s), fill=l_fill, outline=l_out, width=1)


def render_noir_room_pil(
    room_id: str,
    width: int,
    height: int,
    floor_y: float,
    warm_rgb: Tuple[int, int, int] = AMBER_GOLD_RGB,
    desaturated: bool = False,
):
    """Bouwt één complete, subtiele architecturale noir achtergrond als RGBA Pillow Image."""
    from PIL import Image, ImageDraw

    img = Image.new("RGBA", (width, height), (2, 2, 3, 255))
    dr = ImageDraw.Draw(img, "RGBA")
    is_v = height > width
    s = (width / 1080.0) if is_v else (height / 1080.0)
    w, h = float(width), float(height)
    fy = float(floor_y)

    if room_id == "living_room_couch":
        corner_x = w * (0.30 if is_v else 0.32)
        wall_top = fy - (780 if is_v else 530) * s
        dr.line([(corner_x, wall_top), (corner_x, fy - 24 * s)], fill=(255, 255, 255, 34), width=1)
        dr.line([(0, wall_top - 160 * s), (corner_x, wall_top), (w, wall_top)], fill=(255, 255, 255, 28), width=1)
        dr.line([(0, fy + 48 * s), (corner_x, fy - 24 * s), (w, fy - 24 * s)], fill=(255, 255, 255, 38), width=1)
        # Subtiele boekenkast links en kader rechts (buiten titelzone)
        sh_x, sh_y, sh_w, sh_h = w * 0.015, fy - (770 if is_v else 530) * s, 168 * s, 360 * s
        dr.polygon([(sh_x, sh_y), (sh_x + sh_w, sh_y + 44 * s), (sh_x + sh_w, sh_y + sh_h + 28 * s), (sh_x, sh_y + sh_h)], outline=(255, 255, 255, 32))
        for r in range(1, 4):
            ry = sh_y + (sh_h * r) / 3.6
            dr.line([(sh_x, ry), (sh_x + sh_w, ry + 40 * s)], fill=(255, 255, 255, 28), width=1)
        dr.rectangle((w * 0.62, fy - (720 if is_v else 490) * s, w * 0.90, fy - (560 if is_v else 360) * s), outline=(255, 255, 255, 24), width=1)
        # Vloerlamp met kleine, zachte halo
        lx = w * (0.14 if is_v else 0.17)
        st_y = fy - (490 if is_v else 375) * s
        _draw_radial_glow(img, lx, st_y + 34 * s, 165 * s if is_v else 145 * s, 0.14 if desaturated else 0.36, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        dr.line([(lx, fy - 20 * s), (lx, st_y + 52 * s)], fill=(255, 255, 255, 72), width=max(1, int(round(3.2 * s))))
        shade_col = (180, 180, 190, 220) if desaturated else (*warm_rgb, 230)
        dr.polygon([(lx - 34 * s, st_y), (lx + 34 * s, st_y), (lx + 54 * s, st_y + 66 * s), (lx - 54 * s, st_y + 66 * s)], fill=shade_col, outline=(255, 255, 255, 110))
        # Zacht achtergrond-silhouet van bank laag geplaatst met lage contrastlijnen zodat poppetjes loskomen
        cx, cw = w * (0.08 if is_v else 0.25), w * (0.84 if is_v else 0.54)
        dr.rounded_rectangle((cx + 22 * s, fy - 210 * s, cx + cw - 22 * s, fy - 56 * s), radius=int(18 * s), fill=(5, 5, 7, 255), outline=(255, 255, 255, 42), width=1)
        dr.rounded_rectangle((cx, fy - 78 * s, cx + cw, fy + 6 * s), radius=int(14 * s), fill=(6, 6, 9, 255), outline=(255, 255, 255, 48), width=1)

    elif room_id == "bedroom_night":
        corner_x = w * (0.34 if is_v else 0.36)
        wall_top = fy - (780 if is_v else 520) * s
        dr.line([(corner_x, wall_top), (corner_x, fy - 22 * s)], fill=(255, 255, 255, 30), width=1)
        dr.line([(0, wall_top - 140 * s), (corner_x, wall_top), (w, wall_top - 60 * s)], fill=(255, 255, 255, 28), width=1)
        dr.line([(0, fy + 58 * s), (corner_x, fy - 22 * s), (w, fy - 22 * s)], fill=(255, 255, 255, 34), width=1)
        # Lichtsnoer ruim onder de gecentreerde titelzone (y > 520 in 9:16, y > 300 in 16:9)
        sl_y = fy - (775 if is_v else 485) * s
        _draw_string_lights(img, 0, sl_y - 36 * s, corner_x * 0.55, sl_y + 42 * s, corner_x + 18 * s, sl_y + 12 * s, 6, 4.6 * s, warm_rgb, desaturated)
        _draw_string_lights(img, corner_x + 18 * s, sl_y + 12 * s, w * 0.55, sl_y + 62 * s, w * 0.72, sl_y + 10 * s, 5, 4.2 * s, warm_rgb, desaturated)
        # Raam + nachtelijke skyline + maan
        win_x, win_y = w * (0.58 if is_v else 0.63), fy - (760 if is_v else 480) * s
        win_w, win_h = w * (0.32 if is_v else 0.24), (360 if is_v else 265) * s
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rectangle((win_x, win_y, win_x + win_w, win_y + win_h), fill=(7, 10, 22, 255), outline=(255, 255, 255, 68), width=2)
        _draw_crescent_moon(img, win_x + win_w * 0.74, win_y + win_h * 0.22, 20 * s, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        for bi, (bx_f, bh_f, bw_f) in enumerate(((0.02, 0.42, 0.18), (0.18, 0.32, 0.16), (0.34, 0.46, 0.20), (0.52, 0.26, 0.18), (0.68, 0.38, 0.17), (0.83, 0.30, 0.18))):
            bx, bw, bh = win_x + win_w * bx_f, win_w * bw_f, win_h * bh_f
            by = win_y + win_h - bh
            dr.rectangle((bx, by, bx + bw, by + bh), fill=(7, 8, 15, 255), outline=(255, 255, 255, 26))
            for r in range(max(2, int(bh / (24 * s)))):
                for c in range(3):
                    if (bi * 7 + r * 3 + c * 5) % 4 == 0:
                        wc = (190, 190, 200, 96) if desaturated else (*AMBER_GOLD_RGB, 140)
                        dr.rectangle((bx + (8 + c * 16) * s, by + (10 + r * 22) * s, bx + (15 + c * 16) * s, by + (19 + r * 22) * s), fill=wc)
        dr.line([(win_x + win_w * 0.5, win_y), (win_x + win_w * 0.5, win_y + win_h)], fill=(255, 255, 255, 48), width=1)
        dr.line([(win_x, win_y + win_h * 0.52), (win_x + win_w, win_y + win_h * 0.52)], fill=(255, 255, 255, 48), width=1)
        # Plank + hangplant links
        fs_x, fs_y = w * 0.04, fy - (640 if is_v else 420) * s
        dr.line([(fs_x, fs_y), (fs_x + 170 * s, fs_y + 34 * s)], fill=(255, 255, 255, 58), width=2)
        _draw_leaf_vine(img, fs_x + 136 * s, fs_y - 18 * s, 180 * s, 15, s, desaturated, warm_rgb)
        # Bed subtiel op de achtergrond (zonder kruislings raster door benen)
        dr = ImageDraw.Draw(img, "RGBA")
        bx, bw, btop = w * (0.16 if is_v else 0.25), w * (0.68 if is_v else 0.50), fy - 96 * s
        dr.rounded_rectangle((bx, btop, bx + bw, btop + 110 * s), radius=int(12 * s), fill=(6, 6, 9, 255), outline=(255, 255, 255, 44), width=1)
        # Nachtkastje & bescheiden tafellamp uiterst links
        ns_x, ns_y = w * 0.02, fy - 110 * s
        dr.rectangle((ns_x, ns_y, ns_x + 122 * s, ns_y + 136 * s), fill=(5, 5, 8, 255), outline=(255, 255, 255, 48), width=1)
        tl_x, tl_y = ns_x + 60 * s, ns_y - 88 * s
        _draw_radial_glow(img, tl_x, tl_y + 42 * s, 138 * s, 0.12 if desaturated else 0.36, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        tl_col = (188, 188, 198, 225) if desaturated else (*warm_rgb, 230)
        dr.polygon([(tl_x - 30 * s, tl_y), (tl_x + 30 * s, tl_y), (tl_x + 44 * s, tl_y + 84 * s), (tl_x - 44 * s, tl_y + 84 * s)], fill=tl_col, outline=(255, 255, 255, 110))

    elif room_id == "courtyard_gate":
        _draw_perspective_tiles(img, w * 0.52, fy - (420 if is_v else 280) * s, fy - 60 * s, h, w, 5, 8, 0.07, (w * 0.34, fy + 20 * s, 260 * s, warm_rgb, desaturated))
        dr = ImageDraw.Draw(img, "RGBA")
        for hx, hy, hw, hh in ((w * 0.54, fy - 380 * s, 180 * s, 300 * s), (w * 0.72, fy - 430 * s, 240 * s, 350 * s)):
            dr.rectangle((hx, hy, hx + hw, hy + hh), fill=(5, 5, 7, 255), outline=(255, 255, 255, 34), width=1)
            _draw_glowing_window(img, hx + 32 * s, hy + 62 * s, 48 * s, 56 * s, warm_rgb, desaturated, 2, 2)
        _draw_streetlamp(img, w * 0.48, fy - 40 * s, 380 * s, 1, 0.72 * s, warm_rgb, desaturated)
        fac_w = w * 0.25
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rectangle((0, 0, fac_w, fy + 20 * s), fill=(4, 4, 6, 255), outline=(255, 255, 255, 56), width=1)
        _draw_glowing_window(img, -10 * s, fy - 680 * s, fac_w * 0.56, 260 * s, warm_rgb, desaturated, 2, 3)
        _draw_radial_glow(img, fac_w * 0.74, fy - 600 * s, 108 * s, 0.12 if desaturated else 0.32, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        for i in range(6):
            bx = fac_w + 28 * s + i * 20 * s
            dr.line([(bx, fy - 8 * s), (bx, fy - 455 * s)], fill=(255, 255, 255, 48), width=1)
            rx = w * 0.90 - i * 22 * s
            dr.line([(rx, fy - 8 * s), (rx, fy - 455 * s)], fill=(255, 255, 255, 48), width=1)
        _draw_branch_corner(img, w, fy - (780 if is_v else 520) * s, -1, 1.15 * s, desaturated, warm_rgb)

    elif room_id == "dining_room":
        corner_x = w * 0.34
        wall_top = fy - (780 if is_v else 520) * s
        dr.line([(corner_x, wall_top), (corner_x, fy - 24 * s)], fill=(255, 255, 255, 32), width=1)
        dr.line([(0, wall_top - 160 * s), (corner_x, wall_top), (w, wall_top)], fill=(255, 255, 255, 30), width=1)
        dr.line([(0, fy + 64 * s), (corner_x, fy - 24 * s), (w, fy - 24 * s)], fill=(255, 255, 255, 38), width=1)
        dr.rectangle((w * 0.04, fy - 540 * s, w * 0.04 + 185 * s, fy), outline=(255, 255, 255, 52), width=2)
        _draw_radial_glow(img, w * 0.11, fy - 300 * s, 145 * s, 0.08 if desaturated else 0.18, warm_rgb, desaturated)
        _draw_leaf_vine(img, corner_x + 120 * s, fy - 620 * s, 175 * s, 15, s, desaturated, warm_rgb)
        px = w * (0.68 if is_v else 0.60)
        py = fy - (660 if is_v else 450) * s
        _draw_radial_glow(img, px, py + 12 * s, 138 * s, 0.12 if desaturated else 0.36, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        cone_col = (210, 210, 220, 14) if desaturated else (*warm_rgb, 20)
        dr.polygon([(px - 44 * s, py + 8 * s), (px + 44 * s, py + 8 * s), (px + 200 * s, fy - 30 * s), (px - 190 * s, fy - 30 * s)], fill=cone_col)
        dr.line([(px, py - 110 * s), (px, py - 36 * s)], fill=(255, 255, 255, 72), width=1)
        dr.pieslice((px - 46 * s, py - 42 * s, px + 46 * s, py + 50 * s), 180, 360, fill=(6, 6, 8, 255), outline=(255, 255, 255, 96), width=2)
        # Eettafel zacht en subtiel zonder harde snijlijn over poppetjes
        tx, ty, tw = w * 0.56, fy - 130 * s, w * 0.42
        dr.polygon([(tx, ty + 18 * s), (tx + tw, ty), (tx + tw + 18 * s, ty + 72 * s), (tx - 14 * s, ty + 84 * s)], fill=(6, 6, 8, 255), outline=(255, 255, 255, 54))
        dr.line([(tx + 18 * s, ty + 84 * s), (tx + 18 * s, fy + 64 * s)], fill=(255, 255, 255, 48), width=max(1, int(round(4 * s))))

    elif room_id == "cafe_patio":
        _draw_crescent_moon(img, w * 0.87, fy - (780 if is_v else 520) * s, 24 * s, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        bw = w * 0.24
        dr.rectangle((0, fy - 720 * s, bw, fy), fill=(5, 5, 7, 255), outline=(255, 255, 255, 48), width=1)
        _draw_glowing_window(img, 18 * s, fy - 450 * s, bw * 0.72, 220 * s, warm_rgb, desaturated, 2, 2)
        sl_y = fy - (710 if is_v else 480) * s
        _draw_string_lights(img, bw, sl_y, w * 0.56, sl_y + 72 * s, w + 10, sl_y + 18 * s, 7, 4.8 * s, warm_rgb, desaturated)
        _draw_string_lights(img, bw * 0.6, sl_y + 92 * s, w * 0.50, sl_y + 150 * s, w * 0.94, sl_y + 88 * s, 6, 4.2 * s, warm_rgb, desaturated)
        _draw_perspective_tiles(img, w * 0.5, fy - 220 * s, fy - 20 * s, h, w, 5, 6, 0.06, (w * 0.5, fy + 80 * s, 240 * s, warm_rgb, desaturated))
        _draw_branch_corner(img, 0, fy - (780 if is_v else 530) * s, 1, 1.1 * s, desaturated, warm_rgb)

    elif room_id == "night_alley":
        vx, vy = w * 0.56, fy - (390 if is_v else 250) * s
        _draw_perspective_tiles(img, vx, vy, vy + 70 * s, h, w, 6, 10, 0.08, (vx + 120 * s, fy - 40 * s, 260 * s, warm_rgb, desaturated))
        dr = ImageDraw.Draw(img, "RGBA")
        dr.polygon([(0, fy - 760 * s), (vx - 110 * s, vy - 180 * s), (vx - 110 * s, vy + 70 * s), (0, fy + 120 * s)], fill=(4, 4, 6, 255), outline=(255, 255, 255, 48))
        dr.polygon([(w, fy - 780 * s), (vx + 110 * s, vy - 200 * s), (vx + 110 * s, vy + 70 * s), (w, fy + 140 * s)], fill=(4, 4, 6, 255), outline=(255, 255, 255, 46))
        _draw_glowing_window(img, w * 0.06, fy - 600 * s, 136 * s, 175 * s, warm_rgb, desaturated, 2, 3)
        _draw_glowing_window(img, w * 0.25, fy - 460 * s, 90 * s, 122 * s, warm_rgb, desaturated, 2, 2)
        _draw_streetlamp(img, w * 0.42, vy + 100 * s, 250 * s, 1, 0.54 * s, warm_rgb, desaturated)
        _draw_streetlamp(img, w * 0.90, fy + 40 * s, 580 * s, -1, 0.96 * s, warm_rgb, desaturated)
        _draw_branch_corner(img, 0, fy - (780 if is_v else 530) * s, 1, 1.15 * s, desaturated, warm_rgb)

    elif room_id == "street_cafe":
        _draw_perspective_tiles(img, w * 0.5, fy - 180 * s, fy - 24 * s, h, w, 5, 7, 0.07, (w * 0.72, fy + 60 * s, 250 * s, warm_rgb, desaturated))
        dr = ImageDraw.Draw(img, "RGBA")
        sw = w * 0.56
        dr.rectangle((0, fy - 760 * s, sw, fy), fill=(5, 5, 7, 255), outline=(255, 255, 255, 46), width=1)
        _draw_radial_glow(img, sw * 0.42, fy - 340 * s, 155 * s, 0.08 if desaturated else 0.20, warm_rgb, desaturated)
        dr = ImageDraw.Draw(img, "RGBA")
        aw_y, aw_bot = fy - 590 * s, fy - 480 * s
        dr.polygon([(0, aw_y), (sw + 64 * s, aw_y - 24 * s), (sw + 108 * s, aw_bot), (0, aw_bot + 20 * s)], fill=(9, 9, 13, 255), outline=(255, 255, 255, 68))
        for i in range(1, 7):
            f = i / 7.0
            dr.line([(f * (sw + 64 * s), aw_y - f * 24 * s), (f * (sw + 108 * s), aw_bot + (1 - f) * 20 * s)], fill=(255, 255, 255, 42), width=1)
        # Klein cafétafeltje uiterst links onder de luifel (snijdt nooit dwars door centrale karakters)
        tb_x, tb_y = w * 0.14, fy - 116 * s
        dr.line([(tb_x, tb_y), (tb_x, fy + 22 * s)], fill=(255, 255, 255, 62), width=max(1, int(round(5 * s))))
        dr.ellipse((tb_x - 84 * s, tb_y - 18 * s, tb_x + 84 * s, tb_y + 18 * s), fill=(6, 6, 8, 255), outline=(255, 255, 255, 72), width=1)
        _draw_streetlamp(img, w * 0.88, fy + 12 * s, 680 * s, -1, 0.96 * s, warm_rgb, desaturated)

    return img
