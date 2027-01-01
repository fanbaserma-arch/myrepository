"""
Donkere filmische noir achtergronden & verhaalspecifieke rekwisieten
voor Unspoken_Standard (100% code-gegenereerd, CPU-geoptimaliseerd met cache).

Overwegend pikzwart & diep antraciet (#000000 -> #07070B), selectieve
gouden/amber belichting, betekenisvolle verhaalrekwisieten op basis van het
narratief en drie-laagse filmische diepte (achtergrond, middengrond, voorgrond).
"""

from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

NOIR_ROOM_IDS = (
    "living_room_couch",
    "bedroom_night",
    "courtyard_gate",
    "dining_room",
    "cafe_patio",
    "night_alley",
    "street_cafe",
)

DARK_ACCESSORY_IDS = (
    "antique_desk",
    "grandfather_clock",
    "candle_books",
    "oak_mirror",
    "chess_pieces",
    "shadow_doorway",
    "teacup_table",
    "night_window",
)

AMBER_CORE_RGB = (240, 242, 250)
AMBER_GOLD_RGB = (188, 192, 206)
AMBER_DEEP_RGB = (30, 32, 40)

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

# Purposeful story-relevant accessory matchers (exact parity met TypeScript)
_ACC_CHESS_RE = re.compile(
    r"\b(chess|strategy|control|manipulat(?:e|ion|ing)|upper\s+hand|power|mind\s*games?|outsmart|"
    r"leverage|dominate|win\s+any|trap|schaken|strategie|controle|manipulatie|macht|spel)\b",
    re.IGNORECASE,
)
_ACC_CLOCK_RE = re.compile(
    r"\b(clock|time|wait(?:ing)?|seconds?|pause|midnight|hour|patience|late|wasted|delay|timer|"
    r"three\s+seconds|klok|tijd|wacht(?:en)?|seconden?|pauze|geduld|laat)\b",
    re.IGNORECASE,
)
_ACC_MIRROR_RE = re.compile(
    r"\b(mirror|reflect(?:ion)?|ego|mask|self-?respect|image|pretend|insecurity|insecurities|"
    r"who\s+you\s+are|authentic|appearance|spiegel|zelfrespect|masker|imago|onzeker)\b",
    re.IGNORECASE,
)
_ACC_CANDLE_BOOKS_RE = re.compile(
    r"\b(book|truth|wisdom|lesson|study|memory|memories|quiet|overthink|journal|candle|read(?:ing)?|"
    r"principle|boek|waarheid|wijsheid|les|stilte|piekeren|kaars|herinnering)\b",
    re.IGNORECASE,
)
_ACC_DESK_RE = re.compile(
    r"\b(desk|document|contract|promise|explain|excuse|letter|note|rules?|boundar(?:y|ies)|"
    r"agreement|write|writing|work|office|bureau|document|belofte|uitleggen|smoes|grens|afspraak|schrijven)\b",
    re.IGNORECASE,
)
_ACC_DOOR_RE = re.compile(
    r"\b(door|gate|leave|leaving|walk\s+away|walk\s+out|enter|welcome|goodbye|exit|shut|boundary|"
    r"deur|poort|weggaan|vertrekken|binnenkomen|afscheid|buitenzetten)\b",
    re.IGNORECASE,
)
_ACC_TEACUP_RE = re.compile(
    r"\b(coffee|tea|cup|friend|listen(?:ing)?|beside\s+you|support|stay(?:ed)?|warmth|"
    r"conversation|koffie|thee|kopje|vriend|luisteren|steun|blijven|gesprek)\b",
    re.IGNORECASE,
)
_ACC_WINDOW_RE = re.compile(
    r"\b(window|moon|night|alone|sleep|bed|scroll(?:ing)?|phone|unfollow|couch|"
    r"raam|maan|nacht|alleen|slapen|telefoon|bank)\b",
    re.IGNORECASE,
)

_ROOM_DEFAULT_ACCESSORY: Dict[str, str] = {
    "living_room_couch": "night_window",
    "bedroom_night": "candle_books",
    "courtyard_gate": "shadow_doorway",
    "dining_room": "candle_books",
    "cafe_patio": "teacup_table",
    "night_alley": "grandfather_clock",
    "street_cafe": "teacup_table",
}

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
    """Kiest deterministisch een bijpassende noir-omgeving; houdt één plek per verhaalmoment."""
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


def pick_dark_story_accessories(
    room_id: str,
    say: str = "",
    prop: str = "none",
    scenic_action: str = "none",
    poses: Optional[Sequence[str]] = None,
) -> Tuple[str, ...]:
    """Kiest maximaal 1–2 doelbewuste verhaalrekwisieten die uit de duisternis opdoemen."""
    text = str(say or "")
    p = str(prop or "none")
    scenic = str(scenic_action or "none")
    pose_set = set(poses or ())

    picked: List[str] = []

    def add(acc_id: str) -> None:
        if acc_id not in picked and len(picked) < 2:
            picked.append(acc_id)

    if _ACC_CHESS_RE.search(text) or "pull_strings" in pose_set or scenic == "puppet_strings" or p == "crown":
        add("chess_pieces")
    if _ACC_CLOCK_RE.search(text) or scenic == "clock_giant" or p in ("clock", "hourglass") or "check_watch" in pose_set:
        add("grandfather_clock")
    if _ACC_MIRROR_RE.search(text) or "wear_mask" in pose_set or p == "mask":
        add("oak_mirror")
    if _ACC_CANDLE_BOOKS_RE.search(text) or p in ("brain", "lightbulb") or "sit_think" in pose_set:
        add("candle_books")
    if _ACC_DESK_RE.search(text) or p in ("key", "shield"):
        add("antique_desk")
    if _ACC_DOOR_RE.search(text) or "door_slam" in pose_set or "open_door" in pose_set or "walk_away" in pose_set or p == "door":
        add("shadow_doorway")
    if _ACC_TEACUP_RE.search(text) or scenic == "table_group" or "hug" in pose_set:
        add("teacup_table")
    if _ACC_WINDOW_RE.search(text) or p == "moon" or scenic == "phone_glow" or "scroll_phone" in pose_set:
        add("night_window")

    if not picked:
        add(_ROOM_DEFAULT_ACCESSORY.get(room_id, "candle_books"))

    return tuple(picked)


def get_noir_room_dominant_side(room_id: str) -> str:
    if room_id in ("dining_room", "cafe_patio", "night_alley"):
        return "right"
    return "left"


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
    draw_img: Any,
    cx_or_draw: Any,
    cy: float,
    radius: float,
    alpha_or_rgb: Any,
    warm_rgb_or_alpha: Any = AMBER_GOLD_RGB,
    desat: bool = False,
) -> None:
    """Vloeiende radial gradient gloed zonder harde concentrische ringen.
    Ondersteunt zowel (img, cx, cy, radius, alpha, warm_rgb, desat) als
    legacy test-signature (img, dr, cx, cy, radius, warm_rgb, alpha).
    """
    from PIL import Image

    if not isinstance(cx_or_draw, (int, float)):
        # Legacy test signature: (img, dr, cx, cy, radius, warm_rgb, alpha)
        cx = float(cy)
        cy_v = float(radius)
        r = float(alpha_or_rgb)
        warm_rgb = tuple(warm_rgb_or_alpha)
        alpha = float(desat)
        desat_flag = False
    else:
        cx = float(cx_or_draw)
        cy_v = float(cy)
        r = float(radius)
        alpha = float(alpha_or_rgb)
        warm_rgb = tuple(warm_rgb_or_alpha) if isinstance(warm_rgb_or_alpha, (tuple, list)) else AMBER_GOLD_RGB
        desat_flag = bool(desat)

    if r < 2.0 or alpha <= 0.005:
        return

    w, h = draw_img.size
    x0 = max(0, int(math.floor(cx - r)))
    y0 = max(0, int(math.floor(cy_v - r)))
    x1 = min(w, int(math.ceil(cx + r)))
    y1 = min(h, int(math.ceil(cy_v + r)))
    if x1 <= x0 or y1 <= y0:
        return

    core_rgb = (242, 242, 248) if desat_flag else AMBER_CORE_RGB
    mid_rgb = (176, 176, 186) if desat_flag else (int(warm_rgb[0]), int(warm_rgb[1]), int(warm_rgb[2]))
    outer_rgb = (78, 78, 86) if desat_flag else AMBER_DEEP_RGB

    try:
        import numpy as np

        yy, xx = np.mgrid[y0:y1, x0:x1]
        dist = np.hypot(xx.astype(np.float32) - cx, yy.astype(np.float32) - cy_v) / r
        t = np.clip(1.0 - dist, 0.0, 1.0)
        a_norm = (t ** 2.65) * max(0.0, min(1.0, alpha))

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
        lx, ly = cx - x0, cy_v - y0
        r_mid = r * 0.48
        r_core = r * 0.20
        dr.ellipse((lx - r_mid, ly - r_mid, lx + r_mid, ly + r_mid), fill=(*mid_rgb, _clamp_u8(255.0 * alpha * 0.42)))
        dr.ellipse((lx - r_core, ly - r_core, lx + r_core, ly + r_core), fill=(*core_rgb, _clamp_u8(255.0 * alpha * 0.65)))
        ov = ov.filter(ImageFilter.GaussianBlur(radius=max(4.0, r * 0.26)))
        crop = draw_img.crop((x0, y0, x1, y1))
        draw_img.paste(Image.alpha_composite(crop, ov), (x0, y0))


def _draw_floor_pool(img, cx: float, cy: float, rx: float, ry: float, alpha: float, warm_rgb: Tuple[int, int, int], desat: bool) -> None:
    from PIL import Image

    if rx < 4 or ry < 4 or alpha <= 0.005:
        return
    pad = int(math.ceil(max(rx, ry)))
    patch_w = max(8, pad * 2)
    patch = Image.new("RGBA", (patch_w, patch_w), (0, 0, 0, 0))
    _draw_radial_glow(patch, pad, pad, rx, alpha, warm_rgb, desat)
    squashed = patch.resize((max(8, int(round(rx * 2))), max(8, int(round(ry * 2)))), Image.Resampling.BILINEAR)
    px = int(round(cx - squashed.width * 0.5))
    py = int(round(cy - squashed.height * 0.5))
    x0, y0 = max(0, px), max(0, py)
    x1, y1 = min(img.width, px + squashed.width), min(img.height, py + squashed.height)
    if x1 <= x0 or y1 <= y0:
        return
    sub = squashed.crop((x0 - px, y0 - py, x1 - px, y1 - py))
    crop = img.crop((x0, y0, x1, y1))
    img.paste(Image.alpha_composite(crop, sub), (x0, y0))


def _draw_dark_base_backdrop(img, room_id: str, width: int, height: int, floor_y: float, warm_rgb: Tuple[int, int, int], desat: bool) -> None:
    from PIL import Image, ImageDraw

    is_v = height > width
    s = (width / 1080.0) if is_v else (height / 1080.0)
    w, h = float(width), float(height)
    fy = float(floor_y)

    # Subtiele antraciet atmosfeer in het midden-ondergebied; bovenste titelzone blijft pikzwart
    _draw_radial_glow(
        img,
        w * 0.5,
        fy - (210 if is_v else 145) * s,
        w * (0.78 if is_v else 0.55),
        0.10 if desat else 0.11,
        (46, 46, 56) if desat else (58, 42, 24),
        desat,
    )

    # Zachte vloerlichtband & centrale podiumgloed voor de karakters
    ov = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ov, "RGBA")
    y_band0 = int(round(fy - 12 * s))
    y_band1 = int(round(fy + 96 * s))
    for yy in range(max(0, y_band0), min(height, y_band1)):
        t = (yy - y_band0) / max(1.0, float(y_band1 - y_band0))
        if t < 0.35:
            a = int(round(16 * (t / 0.35)))
            col = (220, 220, 230, a) if desat else (*warm_rgb, a)
        else:
            a = int(round(12 * (1.0 - (t - 0.35) / 0.65)))
            col = (140, 140, 150, max(0, a)) if desat else (90, 48, 12, max(0, a))
        dr.line([(0, yy), (width, yy)], fill=col, width=1)
    img.paste(Image.alpha_composite(img, ov), (0, 0))

    _draw_floor_pool(
        img,
        w * 0.5,
        fy + 10 * s,
        w * (0.38 if is_v else 0.28),
        (64 if is_v else 50) * s,
        0.14 if desat else 0.20,
        warm_rgb,
        desat,
    )

    if room_id in ("night_alley", "courtyard_gate"):
        slit_x = w * 0.78 if room_id == "night_alley" else w * 0.22
        _draw_radial_glow(img, slit_x, fy - (420 if is_v else 280) * s, 140 * s, 0.06 if desat else 0.14, warm_rgb, desat)
    elif room_id in ("cafe_patio", "street_cafe"):
        _draw_radial_glow(img, w * 0.20, fy - (480 if is_v else 310) * s, 54 * s, 0.05 if desat else 0.12, warm_rgb, desat)
        _draw_radial_glow(img, w * 0.80, fy - (520 if is_v else 340) * s, 44 * s, 0.04 if desat else 0.10, warm_rgb, desat)


def _draw_night_sky(img, width: int, height: int, floor_y: float) -> None:
    from PIL import Image, ImageDraw
    """Rustige sterrenhemel in het bovenste deel; vaste seed zodat niets flikkert."""
    import random
    rng = random.Random(7)
    sky = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    dr = ImageDraw.Draw(sky)
    for _ in range(130):
        x, y = rng.uniform(0, width), rng.uniform(0, floor_y * 0.62)
        r = rng.choice((1.2, 1.5, 2.0, 2.8))
        dr.ellipse((x - r, y - r, x + r, y + r), fill=(235, 240, 255, rng.randint(60, 190)))
    img.alpha_composite(sky)


def _draw_accessory_pil(img, acc_id: str, side: str, width: int, height: int, floor_y: float, warm_rgb: Tuple[int, int, int], desat: bool) -> None:
    from PIL import ImageDraw

    is_v = height > width
    s = (width / 1080.0) if is_v else (height / 1080.0)
    w, h = float(width), float(height)
    fy = float(floor_y)
    direction = 1.0 if side == "left" else -1.0
    rim_col = (220, 220, 230, 92) if desat else (*AMBER_GOLD_RGB, 118)
    core_col = (240, 240, 248, 170) if desat else (*AMBER_CORE_RGB, 178)

    if acc_id == "antique_desk":
        edge_x = -8 * s if side == "left" else w + 8 * s
        inner_x = w * (0.26 if is_v else 0.22) if side == "left" else w * (0.74 if is_v else 0.78)
        desk_y = fy - 122 * s
        lamp_x = inner_x - direction * 68 * s
        lamp_top_y = desk_y - 98 * s
        _draw_radial_glow(img, lamp_x, lamp_top_y + 34 * s, 128 * s, 0.10 if desat else 0.30, warm_rgb, desat)
        dr = ImageDraw.Draw(img, "RGBA")
        lx0, lx1 = min(edge_x, inner_x), max(edge_x, inner_x)
        dr.rectangle((lx0, desk_y, lx1, desk_y + 134 * s), fill=(10, 9, 14, 255))
        dr.line([(lx0, desk_y), (lx1, desk_y)], fill=rim_col, width=max(1, int(round(2 * s))))
        dr.line([(inner_x - direction * 16 * s, desk_y + 12 * s), (inner_x - direction * 16 * s, fy + 12 * s)], fill=(255, 255, 255, 42), width=max(1, int(round(4 * s))))
        doc_x = lamp_x - direction * 32 * s
        dr.polygon(
            [(doc_x - 26 * s, desk_y - 2 * s), (doc_x + 28 * s, desk_y - 2 * s), (doc_x + 36 * s, desk_y - 11 * s), (doc_x - 18 * s, desk_y - 11 * s)],
            fill=(180, 180, 190, 56) if desat else (255, 240, 200, 62),
            outline=core_col,
        )
        dr.line([(lamp_x, desk_y), (lamp_x, lamp_top_y + 26 * s)], fill=(255, 255, 255, 68), width=max(1, int(round(2.4 * s))))
        dr.pieslice((lamp_x - 26 * s, lamp_top_y + 7 * s, lamp_x + 26 * s, lamp_top_y + 29 * s), 180, 360, fill=(180, 180, 190, 230) if desat else (217, 142, 43, 240), outline=core_col)

    elif acc_id == "grandfather_clock":
        cx = w * (0.13 if is_v else 0.11) if side == "left" else w * (0.87 if is_v else 0.89)
        clock_h = (470 if is_v else 350) * s
        clock_w = 92 * s
        top_y = fy - clock_h
        dial_y = top_y + 62 * s
        _draw_radial_glow(img, cx, dial_y, 108 * s, 0.10 if desat else 0.28, warm_rgb, desat)
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rounded_rectangle((cx - clock_w * 0.5, top_y + 18 * s, cx + clock_w * 0.5, top_y + clock_h + 6 * s), radius=int(18 * s), fill=(6, 6, 9, 255), outline=rim_col, width=max(1, int(round(1.6 * s))))
        dr.rectangle((cx - 22 * s, dial_y + 52 * s, cx + 22 * s, top_y + clock_h - 56 * s), fill=(2, 2, 4, 255), outline=(255, 255, 255, 32))
        dr.ellipse((cx - 31 * s, dial_y - 31 * s, cx + 31 * s, dial_y + 31 * s), fill=(13, 12, 16, 255), outline=core_col, width=max(1, int(round(1.8 * s))))
        dr.line([(cx, dial_y), (cx - 10 * s, dial_y - 14 * s)], fill=core_col, width=max(1, int(round(2 * s))))
        dr.line([(cx, dial_y), (cx + 16 * s, dial_y - 6 * s)], fill=core_col, width=max(1, int(round(1.6 * s))))

    elif acc_id == "candle_books":
        cx = w * (0.14 if is_v else 0.12) if side == "left" else w * (0.86 if is_v else 0.88)
        stand_y = fy - 118 * s
        candle_base_y = stand_y - 42 * s
        flame_y = candle_base_y - 44 * s
        _draw_radial_glow(img, cx, flame_y, 118 * s, 0.12 if desat else 0.34, warm_rgb, desat)
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rectangle((cx - 52 * s, stand_y, cx + 52 * s, stand_y + 124 * s), fill=(6, 6, 9, 255), outline=(255, 255, 255, 42))
        for bw, bh, ox, by in ((76 * s, 15 * s, -2 * s, stand_y - 15 * s), (66 * s, 14 * s, 3 * s, stand_y - 29 * s), (56 * s, 13 * s, -1 * s, stand_y - 42 * s)):
            dr.rectangle((cx - bw * 0.5 + ox, by, cx + bw * 0.5 + ox, by + bh), fill=(11, 10, 15, 255), outline=rim_col)
        dr.rectangle((cx - 7 * s, candle_base_y - 34 * s, cx + 7 * s, candle_base_y), fill=(24, 22, 28, 255), outline=core_col)
        dr.ellipse((cx - 4.2 * s, flame_y - 5.5 * s, cx + 4.2 * s, flame_y + 9.5 * s), fill=core_col)

    elif acc_id == "oak_mirror":
        cx = w * (0.13 if is_v else 0.11) if side == "left" else w * (0.87 if is_v else 0.89)
        mh = (390 if is_v else 295) * s
        mw = 104 * s
        top_y = fy - mh - 14 * s
        _draw_radial_glow(img, cx, top_y + mh * 0.38, 125 * s, 0.08 if desat else 0.22, warm_rgb, desat)
        dr = ImageDraw.Draw(img, "RGBA")
        dr.line([(cx - mw * 0.42, top_y + mh - 20 * s), (cx - mw * 0.52, fy + 8 * s)], fill=(255, 255, 255, 52), width=max(1, int(round(3 * s))))
        dr.line([(cx + mw * 0.42, top_y + mh - 20 * s), (cx + mw * 0.52, fy + 8 * s)], fill=(255, 255, 255, 52), width=max(1, int(round(3 * s))))
        dr.rounded_rectangle((cx - mw * 0.5, top_y, cx + mw * 0.5, top_y + mh - 16 * s), radius=int(mw * 0.48), fill=(4, 5, 9, 255), outline=rim_col, width=max(1, int(round(2.4 * s))))

    elif acc_id == "chess_pieces":
        cx = w * (0.14 if is_v else 0.12) if side == "left" else w * (0.86 if is_v else 0.88)
        board_y = fy - 102 * s
        _draw_radial_glow(img, cx, board_y - 40 * s, 136 * s, 0.12 if desat else 0.34, warm_rgb, desat)
        dr = ImageDraw.Draw(img, "RGBA")
        ped_col = (220, 220, 230, 62) if desat else (*warm_rgb, 78)
        dr.rectangle((cx - 13 * s, board_y + 10 * s, cx + 13 * s, board_y + 110 * s), fill=(9, 9, 13, 255), outline=ped_col)
        dr.polygon([(cx - 78 * s, board_y + 10 * s), (cx + 78 * s, board_y + 10 * s), (cx + 62 * s, board_y - 6 * s), (cx - 62 * s, board_y - 6 * s)], fill=(9, 9, 13, 255), outline=ped_col)
        piece_rim = (235, 235, 245, 148) if desat else (*AMBER_GOLD_RGB, 198)
        for px, ph, is_king in ((cx - 26 * s, 60 * s, True), (cx + 12 * s, 44 * s, False), (cx + 40 * s, 34 * s, False)):
            base = board_y - 4 * s
            dr.polygon([(px - 11.5 * s, base), (px + 11.5 * s, base), (px + 5.5 * s, base - ph * 0.72), (px - 5.5 * s, base - ph * 0.72)], fill=(18, 16, 24, 255), outline=piece_rim)
            rad = (9 if is_king else 6.8) * s
            cy_p = base - ph * 0.80
            dr.ellipse((px - rad, cy_p - rad, px + rad, cy_p + rad), fill=(18, 16, 24, 255), outline=piece_rim)
            if is_king:
                dr.line([(px, base - ph - 5 * s), (px, base - ph + 9 * s)], fill=core_col, width=max(1, int(round(2.0 * s))))
                dr.line([(px - 5.5 * s, base - ph + 1 * s), (px + 5.5 * s, base - ph + 1 * s)], fill=core_col, width=max(1, int(round(2.0 * s))))

    elif acc_id == "shadow_doorway":
        outer_x = w * 0.04 if side == "left" else w * 0.96
        door_w = (156 if is_v else 138) * s
        door_h = (470 if is_v else 350) * s
        top_y = fy - door_h
        x0 = min(outer_x, outer_x + direction * door_w)
        x1 = max(outer_x, outer_x + direction * door_w)
        dr = ImageDraw.Draw(img, "RGBA")
        spill_col = (220, 220, 232, 42) if desat else (*warm_rgb, 56)
        dr.polygon(
            [
                (outer_x + direction * door_w * 0.65, top_y),
                (outer_x + direction * door_w, top_y),
                (outer_x + direction * (door_w + 170 * s), fy + 75 * s),
                (outer_x + direction * 28 * s, fy + 28 * s),
            ],
            fill=spill_col,
        )
        dr.rectangle((x0, top_y, x1, top_y + door_h), outline=rim_col, width=max(1, int(round(2 * s))))
        dr.polygon(
            [
                (outer_x, top_y),
                (outer_x + direction * door_w * 0.65, top_y + 22 * s),
                (outer_x + direction * door_w * 0.65, fy - 12 * s),
                (outer_x, fy),
            ],
            fill=(5, 5, 8, 255),
            outline=(255, 255, 255, 48),
        )

    elif acc_id == "teacup_table":
        cx = w * (0.15 if is_v else 0.13) if side == "left" else w * (0.85 if is_v else 0.87)
        tb_y = fy - 108 * s
        _draw_radial_glow(img, cx, tb_y - 22 * s, 118 * s, 0.10 if desat else 0.28, warm_rgb, desat)
        dr = ImageDraw.Draw(img, "RGBA")
        dr.line([(cx, tb_y + 6 * s), (cx, fy + 8 * s)], fill=(255, 255, 255, 52), width=max(1, int(round(4 * s))))
        dr.line([(cx - 32 * s, fy + 8 * s), (cx + 32 * s, fy + 8 * s)], fill=(255, 255, 255, 46), width=max(1, int(round(3 * s))))
        dr.ellipse((cx - 64 * s, tb_y - 13 * s, cx + 64 * s, tb_y + 13 * s), fill=(7, 7, 10, 255), outline=rim_col, width=max(1, int(round(1.6 * s))))
        dr.rounded_rectangle((cx - 12 * s, tb_y - 22 * s, cx + 12 * s, tb_y - 2 * s), radius=int(4 * s), fill=(18, 16, 22, 255), outline=core_col, width=max(1, int(round(1.5 * s))))

    elif acc_id == "night_window":
        win_w = (132 if is_v else 122) * s
        win_h = (290 if is_v else 220) * s
        win_x = w * 0.05 if side == "left" else w * 0.95 - win_w
        win_y = fy - (600 if is_v else 410) * s
        dr = ImageDraw.Draw(img, "RGBA")
        dr.rectangle((win_x, win_y, win_x + win_w, win_y + win_h), fill=(3, 5, 12, 255), outline=(255, 255, 255, 58), width=max(1, int(round(1.6 * s))))
        mx = win_x + win_w * 0.68
        my = win_y + win_h * 0.24
        dr.ellipse((mx - 12 * s, my - 12 * s, mx + 12 * s, my + 12 * s), fill=(235, 238, 248, 185))
        dr.ellipse((mx - 5.5 * s, my - 12.5 * s, mx + 15.5 * s, my + 8.5 * s), fill=(3, 5, 12, 255))
        dr.line([(win_x + win_w * 0.5, win_y), (win_x + win_w * 0.5, win_y + win_h)], fill=(255, 255, 255, 42), width=1)
        dr.line([(win_x, win_y + win_h * 0.52), (win_x + win_w, win_y + win_h * 0.52)], fill=(255, 255, 255, 42), width=1)


def render_noir_room_pil(
    room_id: str,
    width: int,
    height: int,
    floor_y: float,
    warm_rgb: Tuple[int, int, int] = AMBER_GOLD_RGB,
    desaturated: bool = False,
    accessories: Optional[Sequence[str]] = None,
):
    """Bouwt één overwegend pikzwarte, filmische noir achtergrond met doelbewuste verhaalrekwisieten."""
    from PIL import Image

    img = Image.new("RGBA", (width, height), (0, 0, 0, 255))
    _draw_dark_base_backdrop(img, room_id, width, height, floor_y, warm_rgb, desaturated)
    _draw_night_sky(img, width, height, floor_y)

    resolved = tuple(accessories)[:2] if accessories else (_ROOM_DEFAULT_ACCESSORY.get(room_id, "candle_books"),)
    primary_side = get_noir_room_dominant_side(room_id)
    secondary_side = "right" if primary_side == "left" else "left"

    if len(resolved) >= 1:
        _draw_accessory_pil(img, resolved[0], primary_side, width, height, floor_y, warm_rgb, desaturated)
    if len(resolved) >= 2:
        _draw_accessory_pil(img, resolved[1], secondary_side, width, height, floor_y, warm_rgb, desaturated)

    return img


def get_noir_room_base(room_id: str, width: int, height: int, is_vertical: bool = True):
    """Compatibele helper voor tests: rendert donkere noir basislaag."""
    fy = height * (0.76 if is_vertical else 0.78)
    return render_noir_room_pil(room_id, width, height, fy, AMBER_GOLD_RGB, False)


def draw_noir_accessory_motion_onto(
    frame_u8: Any,
    room_id: str,
    width: int,
    height: int,
    floor_y: float,
    local_frame: int,
    desaturated: bool,
    is_devil: bool,
    accessories: Sequence[str],
    warm_rgb: Tuple[int, int, int] = AMBER_GOLD_RGB,
) -> None:
    """Wereld-vergrendelde animatie voor kaarsflikkering, slingerklok en theekopstoom (vóór Ken Burns crop)."""
    import numpy as np
    from PIL import Image, ImageDraw

    is_v = height > width
    s = (width / 1080.0) if is_v else (height / 1080.0)
    ov = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    primary_side = get_noir_room_dominant_side(room_id)
    secondary_side = "right" if primary_side == "left" else "left"
    resolved = tuple(accessories)[:2] if accessories else (_ROOM_DEFAULT_ACCESSORY.get(room_id, "candle_books"),)

    for idx, acc in enumerate(resolved):
        side = primary_side if idx == 0 else secondary_side
        if acc == "candle_books":
            cx = width * (0.14 if is_v else 0.12) if side == "left" else width * (0.86 if is_v else 0.88)
            flame_y = floor_y - 118 * s - 42 * s - 44 * s
            flicker = 0.85 + math.sin(local_frame * 0.24) * 0.15 + math.cos(local_frame * 0.39) * 0.06
            sway_x = math.sin(local_frame * 0.17) * 1.4 * s
            _draw_radial_glow(ov, cx + sway_x, flame_y, 60 * s * flicker, 0.06 if desaturated else 0.18 * flicker, warm_rgb, desaturated)
        elif acc == "grandfather_clock":
            cx = width * (0.13 if is_v else 0.11) if side == "left" else width * (0.87 if is_v else 0.89)
            clock_h = (470 if is_v else 350) * s
            pivot_y = floor_y - clock_h + 114 * s
            swing = math.sin(local_frame * 0.085) * 9 * s
            bob_y = pivot_y + min(125 * s, clock_h * 0.34)
            col = (220, 220, 230, 80) if desaturated else (*warm_rgb, 110)
            dr = ImageDraw.Draw(ov, "RGBA")
            dr.line([(cx, pivot_y), (cx + swing, bob_y)], fill=col, width=max(1, int(round(1.4 * s))))
            dr.ellipse((cx + swing - 6.5 * s, bob_y - 6.5 * s, cx + swing + 6.5 * s, bob_y + 6.5 * s), fill=(210, 210, 220, 220) if desaturated else (*warm_rgb, 230))
        elif acc == "teacup_table":
            cx = width * (0.15 if is_v else 0.13) if side == "left" else width * (0.85 if is_v else 0.87)
            cup_top_y = floor_y - 130 * s
            dr = ImageDraw.Draw(ov, "RGBA")
            for w_idx in range(2):
                phase = (local_frame * 0.016 + w_idx * 0.5) % 1.0
                wy = cup_top_y - phase * 42 * s
                wx = cx + math.sin(phase * 5.0 + w_idx * 2.1) * 5 * s
                wa = _clamp_u8(255 * math.sin(phase * math.pi) * 0.22)
                r_w = (3.2 + phase * 3.0) * s
                w_col = (220, 220, 230, wa) if desaturated else (*AMBER_CORE_RGB, wa)
                dr.ellipse((wx - r_w, wy - r_w, wx + r_w, wy + r_w), fill=w_col)

    ov_arr = np.asarray(ov, dtype=np.float32)
    a = ov_arr[..., 3:4] / 255.0
    dst = frame_u8.astype(np.float32)
    np.copyto(frame_u8, np.clip(dst * (1.0 - a) + ov_arr[..., :3] * a, 0, 255).astype(np.uint8))


def draw_noir_foreground_atmosphere_onto(
    frame_u8: Any,
    room_id: str,
    width: int,
    height: int,
    floor_y: float,
    local_frame: int,
    desaturated: bool,
    is_devil: bool,
    accessories: Sequence[str],
    warm_rgb: Tuple[int, int, int] = AMBER_GOLD_RGB,
) -> None:
    """Laag 3: subtiele voorgrond-diepte met zacht zwevende stofdeeltjes in schermruimte."""
    import numpy as np
    from PIL import Image, ImageDraw

    is_v = height > width
    s = (width / 1080.0) if is_v else (height / 1080.0)
    ov = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ov, "RGBA")
    for i in range(12):
        seed_x = ((i * 197 + 43) % 100) / 100.0
        base_y = floor_y - (80 + ((i * 131 + 29) % (640 if is_v else 410))) * s
        mx = width * (0.12 + seed_x * 0.76) + math.sin(local_frame * 0.022 + i * 1.3) * 14 * s
        my = base_y - ((local_frame * (0.28 + (i % 3) * 0.12) + i * 19) % (120 * s))
        pulse = 0.35 + 0.65 * (0.5 + 0.5 * math.sin(local_frame * 0.05 + i * 2.1))
        ma = _clamp_u8(255 * (0.14 if desaturated else 0.24) * pulse)
        mr = (1.3 + (i % 3) * 0.55) * s
        m_col = (235, 235, 245, ma) if desaturated else (*AMBER_CORE_RGB, ma)
        dr.ellipse((mx - mr, my - mr, mx + mr, my + mr), fill=m_col)

    ov_arr = np.asarray(ov, dtype=np.float32)
    a = ov_arr[..., 3:4] / 255.0
    dst = frame_u8.astype(np.float32)
    np.copyto(frame_u8, np.clip(dst * (1.0 - a) + ov_arr[..., :3] * a, 0, 255).astype(np.uint8))
