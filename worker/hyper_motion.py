"""Exact Python Pillow parity for src/scene/hyperMotion.ts (HyperFrames-style motion cards)."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

ALLOWED_STYLE_PALETTES = ("studio_light", "violet_glass", "noir_amber", "midnight_gold")
ALLOWED_MOTION_CARD_KINDS = (
    "ui_action",
    "kinetic_hero",
    "pipeline_wave",
    "receipt_scroll",
    "notification",
    "steps",
    "comparison",
    "stat_counter",
    "quote_card",
    "checklist",
)

MOTION_PALETTES: Dict[str, Dict[str, Any]] = {
    "studio_light": {
        "is_light": True,
        "bg_top": (250, 249, 254),
        "bg_bottom": (234, 226, 250),
        "grid": (124, 58, 237, 15),
        "card_bg": (255, 255, 255, 246),
        "card_border": (139, 92, 246, 56),
        "card_border_strong": (124, 58, 237, 145),
        "surface_subtle": (124, 58, 237, 18),
        "divider": (17, 17, 26, 22),
        "accent": (124, 58, 237),
        "accent_soft": (124, 58, 237, 34),
        "accent_glow": (139, 92, 246, 56),
        "accent_text": (255, 255, 255),
        "text_primary": (17, 17, 26),
        "text_muted": (54, 54, 74, 184),
        "neg_bg": (254, 242, 242, 245),
        "neg_border": (239, 68, 68, 92),
        "neg_accent": (220, 38, 38),
        "pos_bg": (236, 253, 245, 244),
        "pos_accent": (22, 163, 74),
    },
    "violet_glass": {
        "is_light": False,
        "bg_top": (14, 10, 29),
        "bg_bottom": (4, 3, 8),
        "grid": (168, 85, 247, 22),
        "card_bg": (20, 15, 36, 228),
        "card_border": (168, 85, 247, 92),
        "card_border_strong": (196, 148, 255, 188),
        "surface_subtle": (255, 255, 255, 16),
        "divider": (255, 255, 255, 24),
        "accent": (168, 85, 247),
        "accent_soft": (168, 85, 247, 46),
        "accent_glow": (147, 51, 234, 68),
        "accent_text": (255, 255, 255),
        "text_primary": (255, 255, 255),
        "text_muted": (226, 218, 245, 184),
        "neg_bg": (32, 14, 26, 224),
        "neg_border": (244, 114, 182, 108),
        "neg_accent": (251, 113, 133),
        "pos_bg": (16, 40, 32, 220),
        "pos_accent": (34, 197, 94),
    },
    "noir_amber": {
        "is_light": False,
        "bg_top": (8, 8, 10),
        "bg_bottom": (2, 2, 3),
        "grid": (244, 227, 74, 15),
        "card_bg": (16, 16, 20, 232),
        "card_border": (255, 198, 92, 82),
        "card_border_strong": (244, 227, 74, 178),
        "surface_subtle": (255, 255, 255, 16),
        "divider": (255, 255, 255, 24),
        "accent": (244, 227, 74),
        "accent_soft": (244, 227, 74, 38),
        "accent_glow": (255, 188, 66, 54),
        "accent_text": (7, 8, 12),
        "text_primary": (255, 255, 255),
        "text_muted": (229, 229, 234, 176),
        "neg_bg": (28, 16, 18, 226),
        "neg_border": (239, 98, 98, 105),
        "neg_accent": (248, 113, 113),
        "pos_bg": (16, 36, 28, 220),
        "pos_accent": (52, 211, 153),
    },
    "midnight_gold": {
        "is_light": False,
        "bg_top": (11, 16, 27),
        "bg_bottom": (4, 6, 11),
        "grid": (228, 194, 116, 17),
        "card_bg": (15, 20, 32, 232),
        "card_border": (228, 194, 116, 86),
        "card_border_strong": (245, 215, 138, 186),
        "surface_subtle": (255, 255, 255, 16),
        "divider": (255, 255, 255, 24),
        "accent": (232, 198, 107),
        "accent_soft": (232, 198, 107, 40),
        "accent_glow": (232, 198, 107, 54),
        "accent_text": (7, 9, 15),
        "text_primary": (255, 255, 255),
        "text_muted": (218, 224, 235, 180),
        "neg_bg": (30, 18, 20, 224),
        "neg_border": (248, 113, 113, 100),
        "neg_accent": (252, 165, 165),
        "pos_bg": (16, 36, 28, 220),
        "pos_accent": (52, 211, 153),
    },
}


def sanitize_style_palette(raw: Any) -> Optional[str]:
    if isinstance(raw, str) and raw in ALLOWED_STYLE_PALETTES:
        return raw
    return None


def sanitize_motion_card(raw: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(raw, dict):
        return None
    kind = raw.get("kind")
    if not isinstance(kind, str) or kind not in ALLOWED_MOTION_CARD_KINDS:
        return None
    title = " ".join(str(raw.get("title") or "").split())[:110]
    if not title and kind != "comparison":
        return None
    out: Dict[str, Any] = {"kind": kind, "title": title or "Comparison"}
    for key, limit in (
        ("eyebrow", 42),
        ("body", 180),
        ("meta", 28),
        ("actionBefore", 36),
        ("actionAfter", 36),
        ("highlightWord", 32),
        ("wrongText", 96),
        ("rightText", 96),
        ("wrongLabel", 24),
        ("rightLabel", 24),
        ("statPrefix", 6),
        ("statSuffix", 12),
    ):
        val = raw.get(key)
        if isinstance(val, str) and val.strip():
            out[key] = " ".join(val.split())[:limit]
    if isinstance(raw.get("items"), list):
        items: List[Dict[str, str]] = []
        for entry in raw["items"][:4]:
            if isinstance(entry, dict):
                lbl = " ".join(str(entry.get("label") or "").split())[:72]
                if not lbl:
                    continue
                item_d: Dict[str, str] = {"label": lbl}
                dt = " ".join(str(entry.get("detail") or "").split())[:96]
                if dt:
                    item_d["detail"] = dt
                items.append(item_d)
        if items:
            out["items"] = items
    sv = raw.get("statValue")
    if isinstance(sv, (int, float)) and math.isfinite(float(sv)):
        out["statValue"] = max(-999999.0, min(999999999.0, float(sv)))
    sp = raw.get("statProgress")
    if isinstance(sp, (int, float)) and math.isfinite(float(sp)):
        out["statProgress"] = max(0.05, min(1.0, float(sp)))
    if raw.get("variant") in ("full_card", "overlay"):
        out["variant"] = raw["variant"]
    pal = sanitize_style_palette(raw.get("palette"))
    if pal:
        out["palette"] = pal
    return out


def _ease_out_cubic(t: float) -> float:
    c = max(0.0, min(1.0, float(t)))
    return 1.0 - (1.0 - c) ** 3


def _ease_out_back(t: float) -> float:
    c = max(0.0, min(1.0, float(t)))
    c1 = 1.70158
    c3 = c1 + 1.0
    return 1.0 + c3 * ((c - 1.0) ** 3) + c1 * ((c - 1.0) ** 2)


def _load_font(size: int, bold: bool = True):
    from PIL import ImageFont

    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for fp in candidates:
        try:
            return ImageFont.truetype(fp, max(10, int(size)))
        except OSError:
            continue
    return ImageFont.load_default()


def _wrap_lines(draw, text: str, font, max_w: float, max_lines: int) -> List[str]:
    words = (text or "").strip().split()
    if not words:
        return []
    lines: List[str] = []
    cur = ""
    for w in words:
        test = f"{cur} {w}".strip()
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
            if len(lines) >= max_lines - 1:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    return lines


def _draw_check(draw, cx: float, cy: float, radius: float, progress: float, color, width: int) -> None:
    if progress <= 0.02:
        return
    p1 = (cx - radius * 0.48, cy + radius * 0.02)
    p2 = (cx - radius * 0.12, cy + radius * 0.38)
    p3 = (cx + radius * 0.52, cy - radius * 0.34)
    if progress <= 0.45:
        u = progress / 0.45
        mid = (p1[0] + (p2[0] - p1[0]) * u, p1[1] + (p2[1] - p1[1]) * u)
        draw.line([p1, mid], fill=color, width=width)
    else:
        u = (progress - 0.45) / 0.55
        end = (p2[0] + (p3[0] - p2[0]) * u, p2[1] + (p3[1] - p2[1]) * u)
        draw.line([p1, p2, end], fill=color, width=width, joint="curve")


def _draw_pointer_cursor(draw, x: float, y: float, scale: float, is_light: bool) -> None:
    pts = [
        (0.0, 0.0),
        (0.0, 44.0),
        (11.0, 34.0),
        (20.0, 50.0),
        (27.0, 46.0),
        (18.0, 30.0),
        (32.0, 30.0),
    ]
    scaled = [(x + px * scale, y + py * scale) for px, py in pts]
    fill = (17, 17, 26, 255) if is_light else (255, 255, 255, 255)
    outline = (255, 255, 255, 255) if is_light else (17, 17, 26, 255)
    draw.polygon(scaled, fill=fill, outline=outline)


def render_motion_card_pil(
    spec: Dict[str, Any],
    progress: float,
    width: int,
    height: int,
    fallback_palette: Optional[str] = None,
    base_image=None,
    is_overlay: bool = False,
):
    """Render a HyperFrames-style animated motion card onto a PIL RGB image."""
    from PIL import Image, ImageDraw

    pal_key = spec.get("palette") or fallback_palette or "studio_light"
    pal = MOTION_PALETTES.get(pal_key, MOTION_PALETTES["studio_light"])
    is_light = bool(pal.get("is_light"))
    p = max(0.0, min(1.0, float(progress)))
    enter = _ease_out_cubic(p / 0.24)
    offset_y = (1.0 - enter) * 14.0
    is_vertical = height >= width
    u = min(width, height) / 1080.0

    if is_overlay and base_image is not None:
        canvas = base_image.convert("RGBA")
        dim = Image.new("RGBA", (width, height), (4, 4, 8, 145))
        canvas = Image.alpha_composite(canvas, dim)
    else:
        canvas = Image.new("RGBA", (width, height), (*pal["bg_top"], 255))
        bg_draw = ImageDraw.Draw(canvas, "RGBA")
        steps = 28
        for i in range(steps):
            t = i / max(1, steps - 1)
            r = int(pal["bg_top"][0] * (1 - t) + pal["bg_bottom"][0] * t)
            g = int(pal["bg_top"][1] * (1 - t) + pal["bg_bottom"][1] * t)
            b = int(pal["bg_top"][2] * (1 - t) + pal["bg_bottom"][2] * t)
            y0 = int(i * height / steps)
            y1 = int((i + 1) * height / steps) + 1
            bg_draw.rectangle([0, y0, width, y1], fill=(r, g, b, 255))
        spacing = max(44, int(min(width, height) * 0.075))
        drift = p * spacing * 0.35
        for x in range(-spacing, width + spacing, spacing):
            gx = int(x + drift * 0.3)
            bg_draw.line([(gx, 0), (gx, height)], fill=pal["grid"], width=1)
        for y in range(-spacing, height + spacing, spacing):
            gy = int(y + drift)
            bg_draw.line([(0, gy), (width, gy)], fill=pal["grid"], width=1)

    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay, "RGBA")

    card_w = width * (0.85 if is_vertical else 0.62)
    cx = width * 0.5
    base_cy = height * ((0.24 if is_vertical else 0.30) if is_overlay else (0.42 if is_vertical else 0.46))
    cy = base_cy + offset_y
    pad_x = 48 * u
    pad_y = 42 * u
    radius = int(34 * u)
    bw = max(2, int(2.6 * u))
    kind = spec.get("kind", "quote_card")

    def card_box(h: float, center_y: float = cy, center_x: float = cx, box_w: float = card_w, border=None, bg=None):
        x0 = center_x - box_w * 0.5
        y0 = center_y - h * 0.5
        x1 = center_x + box_w * 0.5
        y1 = center_y + h * 0.5
        draw.rounded_rectangle(
            [x0, y0, x1, y1],
            radius=radius,
            fill=bg or pal["card_bg"],
            outline=border or pal["card_border_strong"],
            width=bw,
        )
        return x0, y0, x1, y1

    if kind == "ui_action":
        f_eye = _load_font(int(25 * u), True)
        f_meta = _load_font(int(24 * u), False)
        f_title = _load_font(int(48 * u), True)
        f_body = _load_font(int(32 * u), False)
        f_btn = _load_font(int(33 * u), True)
        t_lines = _wrap_lines(draw, spec.get("title", ""), f_title, card_w - pad_x * 2, 2)
        b_lines = _wrap_lines(draw, spec.get("body", ""), f_body, card_w - pad_x * 2, 2) if spec.get("body") else []
        btn_h = 88 * u
        card_h = pad_y * 2 + 68 * u + len(t_lines) * 60 * u + len(b_lines) * 44 * u + (16 * u if b_lines else 0) + 30 * u + btn_h
        x0, y0, x1, y1 = card_box(card_h)
        lx = x0 + pad_x
        ry = y0 + pad_y
        draw.ellipse([lx, ry + 6 * u, lx + 22 * u, ry + 28 * u], fill=(*pal["accent"], 255))
        draw.text((lx + 34 * u, ry + 3 * u), str(spec.get("eyebrow") or "ACTION").upper(), font=f_eye, fill=(*pal["accent"], 255))
        if spec.get("meta"):
            ms = str(spec["meta"])
            mb = draw.textbbox((0, 0), ms, font=f_meta)
            mw = (mb[2] - mb[0]) + 26 * u
            draw.rounded_rectangle([x1 - pad_x - mw, ry - 2 * u, x1 - pad_x, ry + 38 * u], radius=int(18 * u), fill=pal["accent_soft"])
            draw.text((x1 - pad_x - mw + 13 * u, ry + 4 * u), ms, font=f_meta, fill=(*pal["accent"], 255))
        ry += 62 * u
        for line in t_lines:
            draw.text((lx, ry), line, font=f_title, fill=(*pal["text_primary"], 255))
            ry += 60 * u
        if b_lines:
            ry += 10 * u
            for line in b_lines:
                draw.text((lx, ry), line, font=f_body, fill=pal["text_muted"])
                ry += 44 * u
        clicked = p >= 0.52
        btn_y0 = y1 - pad_y - btn_h
        btn_w = card_w - pad_x * 2
        draw.rounded_rectangle(
            [lx, btn_y0, lx + btn_w, btn_y0 + btn_h],
            radius=int(24 * u),
            fill=(*pal["accent"], 255) if clicked else pal["neg_bg"],
            outline=None if clicked else pal["neg_border"],
            width=bw,
        )
        btn_label = str(spec.get("actionAfter") or "Done") if clicked else str(spec.get("actionBefore") or "Tap to switch")
        blb = draw.textbbox((0, 0), btn_label, font=f_btn)
        draw.text(
            (lx + (btn_w - (blb[2] - blb[0])) * 0.5, btn_y0 + (btn_h - (blb[3] - blb[1])) * 0.45),
            btn_label,
            font=f_btn,
            fill=(*pal["accent_text"], 255) if clicked else (*pal["neg_accent"], 255),
        )
        cursor_t = _ease_out_cubic((p - 0.08) / 0.40)
        tx, ty = lx + btn_w * 0.72, btn_y0 + btn_h * 0.58
        cur_x = (x1 + 48 * u) - ((x1 + 48 * u) - tx) * cursor_t
        cur_y = (y1 + 52 * u) - ((y1 + 52 * u) - ty) * cursor_t
        _draw_pointer_cursor(draw, cur_x, cur_y, 1.05 * u, is_light)

    elif kind == "kinetic_hero":
        f_eye = _load_font(int(28 * u), True)
        f_hero = _load_font(int((66 if is_vertical else 54) * u), True)
        f_pill = _load_font(int((64 if is_vertical else 52) * u), True)
        f_body = _load_font(int(32 * u), False)
        if spec.get("eyebrow"):
            eye = str(spec["eyebrow"]).upper()
            eb = draw.textbbox((0, 0), eye, font=f_eye)
            draw.text((cx - (eb[2] - eb[0]) * 0.5, cy - 220 * u), eye, font=f_eye, fill=(*pal["accent"], 255))
        h_lines = _wrap_lines(draw, str(spec.get("title") or ""), f_hero, card_w * 0.96, 3)
        lh = (84 if is_vertical else 70) * u
        hy = cy - (len(h_lines) * lh) * 0.5 - (60 * u if spec.get("highlightWord") else 0)
        for line in h_lines:
            lb = draw.textbbox((0, 0), line, font=f_hero)
            draw.text((cx - (lb[2] - lb[0]) * 0.5, hy), line, font=f_hero, fill=(*pal["text_primary"], 255))
            hy += lh
        if spec.get("highlightWord"):
            hw = str(spec["highlightWord"])
            hb = draw.textbbox((0, 0), hw, font=f_pill)
            pw = max(260 * u, (hb[2] - hb[0]) + 110 * u)
            ph = 116 * u
            pill_t = max(0.7, _ease_out_back((p - 0.18) / 0.30))
            pw_s, ph_s = pw * pill_t, ph * pill_t
            py_c = hy + 68 * u
            draw.rounded_rectangle(
                [cx - pw_s * 0.5, py_c - ph_s * 0.5, cx + pw_s * 0.5, py_c + ph_s * 0.5],
                radius=int(28 * u),
                fill=(17, 17, 26, 255) if is_light else (*pal["accent"], 255),
            )
            draw.text(
                (cx - (hb[2] - hb[0]) * 0.5, py_c - (hb[3] - hb[1]) * 0.55),
                hw,
                font=f_pill,
                fill=(255, 255, 255, 255) if is_light else (*pal["accent_text"], 255),
            )
        if spec.get("body"):
            bs = str(spec["body"])[:68]
            bb = draw.textbbox((0, 0), bs, font=f_body)
            draw.text((cx - (bb[2] - bb[0]) * 0.5, cy + 206 * u), bs, font=f_body, fill=pal["text_muted"])

    elif kind == "pipeline_wave":
        items = (spec.get("items") or [
            {"label": "Script", "detail": str(spec.get("title") or "")},
            {"label": "Voice", "detail": "Deep British narration"},
            {"label": "Animation", "detail": "Synced coded graphics"},
        ])[:3]
        row_h = 112 * u
        wave_h = 104 * u
        card_h = pad_y * 2 + 124 * u + wave_h + len(items) * row_h
        x0, y0, x1, _ = card_box(card_h)
        f_eye = _load_font(int(25 * u), True)
        f_hdr = _load_font(int(42 * u), True)
        f_lbl = _load_font(int(32 * u), True)
        f_dtl = _load_font(int(25 * u), False)
        draw.text((x0 + pad_x, y0 + pad_y), str(spec.get("eyebrow") or "CODE TO VIDEO").upper(), font=f_eye, fill=(*pal["accent"], 255))
        draw.text((x0 + pad_x, y0 + pad_y + 32 * u), str(spec.get("title") or "")[:36], font=f_hdr, fill=(*pal["text_primary"], 255))
        wave_y = y0 + pad_y + 100 * u
        wave_w = card_w - pad_x * 2
        draw.rounded_rectangle([x0 + pad_x, wave_y, x0 + pad_x + wave_w, wave_y + wave_h], radius=int(22 * u), fill=pal["surface_subtle"])
        bar_count = 28
        bar_gap = wave_w / (bar_count + 1)
        for i in range(bar_count):
            ratio = i / float(bar_count - 1)
            lit = ratio <= p * 1.05
            amp = 0.25 + 0.72 * abs(math.sin(p * 10.0 + i * 0.65) * math.cos(i * 0.37))
            bh = max(14 * u, wave_h * 0.68 * amp)
            bx = x0 + pad_x + bar_gap * (i + 0.8)
            by = wave_y + (wave_h - bh) * 0.5
            draw.rounded_rectangle([bx, by, bx + max(5 * u, bar_gap * 0.46), by + bh], radius=int(4 * u), fill=(*pal["accent"], 255) if lit else pal["card_border"])
        ry = wave_y + wave_h + 24 * u
        for i, item in enumerate(items):
            if i > 0:
                draw.line([(x0 + pad_x, ry), (x1 - pad_x, ry)], fill=pal["divider"], width=1)
            done_at = 0.22 + i * 0.24
            is_done = p >= done_at
            icx, icy = x0 + pad_x + 24 * u, ry + row_h * 0.5
            r = 22 * u
            draw.ellipse([icx - r, icy - r, icx + r, icy + r], fill=pal["pos_bg"] if is_done else pal["surface_subtle"])
            if is_done:
                _draw_check(draw, icx, icy, 17 * u, min(1.0, (p - done_at) / 0.14), (*pal["pos_accent"], 255), max(3, int(4 * u)))
            draw.text((icx + 42 * u, icy - (26 * u if item.get("detail") else 16 * u)), item["label"], font=f_lbl, fill=(*pal["text_primary"], 255))
            if item.get("detail"):
                draw.text((icx + 42 * u, icy + 8 * u), str(item["detail"])[:48], font=f_dtl, fill=pal["text_muted"])
            ry += row_h

    elif kind == "receipt_scroll":
        items = (spec.get("items") or [
            {"label": "Script & storyboard", "detail": "€0.00"},
            {"label": "Coded motion graphics", "detail": "€0.00"},
            {"label": "Captions & sound mix", "detail": "€0.00"},
        ])[:4]
        row_h = 92 * u
        total_box_h = 128 * u
        card_h = pad_y * 2 + 104 * u + len(items) * row_h + total_box_h
        x0, y0, x1, _ = card_box(card_h)
        f_eye = _load_font(int(25 * u), True)
        f_hdr = _load_font(int(44 * u), True)
        f_row = _load_font(int(30 * u), False)
        f_val = _load_font(int(30 * u), True)
        f_tot = _load_font(int(46 * u), True)
        draw.text((x0 + pad_x, y0 + pad_y), str(spec.get("eyebrow") or "BREAKDOWN").upper(), font=f_eye, fill=(*pal["accent"], 255))
        draw.text((x0 + pad_x, y0 + pad_y + 32 * u), str(spec.get("title") or "")[:34], font=f_hdr, fill=(*pal["text_primary"], 255))
        ry = y0 + pad_y + 104 * u
        for item in items:
            draw.line([(x0 + pad_x, ry), (x1 - pad_x, ry)], fill=pal["divider"], width=1)
            draw.text((x0 + pad_x, ry + 28 * u), item["label"][:34], font=f_row, fill=(*pal["text_primary"], 255))
            dt = str(item.get("detail") or "Included")
            db = draw.textbbox((0, 0), dt, font=f_val)
            draw.text((x1 - pad_x - (db[2] - db[0]), ry + 28 * u), dt, font=f_val, fill=pal["text_muted"])
            ry += row_h
        sy0 = ry + 14 * u
        draw.rounded_rectangle([x0 + pad_x, sy0, x1 - pad_x, sy0 + total_box_h - 14 * u], radius=int(22 * u), fill=pal["accent_soft"])
        draw.text((x0 + pad_x + 26 * u, sy0 + 38 * u), str(spec.get("rightLabel") or "Total cost"), font=f_val, fill=(*pal["text_primary"], 255))
        tot = str(spec.get("meta") or "€0.00")
        tb = draw.textbbox((0, 0), tot, font=f_tot)
        draw.text((x1 - pad_x - 26 * u - (tb[2] - tb[0]), sy0 + 28 * u), tot, font=f_tot, fill=(*pal["accent"], 255))

    elif kind == "notification":
        f_eye = _load_font(int(27 * u), True)
        f_meta = _load_font(int(26 * u), False)
        f_title = _load_font(int(50 * u), True)
        f_body = _load_font(int(34 * u), False)
        t_lines = _wrap_lines(draw, spec.get("title", ""), f_title, card_w - pad_x * 2, 2)
        b_lines = _wrap_lines(draw, spec.get("body", ""), f_body, card_w - pad_x * 2, 3) if spec.get("body") else []
        card_h = max(290 * u, pad_y * 2 + 78 * u + len(t_lines) * 62 * u + len(b_lines) * 44 * u + (18 * u if b_lines else 0))
        x0, y0, x1, _ = card_box(card_h)
        lx = x0 + pad_x
        ry = y0 + pad_y
        draw.ellipse([lx, ry + 5 * u, lx + 26 * u, ry + 31 * u], fill=(*pal["accent"], 255))
        draw.text((lx + 42 * u, ry + 2 * u), str(spec.get("eyebrow") or "SIGNAL").upper(), font=f_eye, fill=(*pal["accent"], 255))
        meta_s = str(spec.get("meta") or "now")
        mb = draw.textbbox((0, 0), meta_s, font=f_meta)
        draw.text((x1 - pad_x - (mb[2] - mb[0]), ry + 3 * u), meta_s, font=f_meta, fill=pal["text_muted"])
        ry += 68 * u
        for line in t_lines:
            draw.text((lx, ry), line, font=f_title, fill=(*pal["text_primary"], 255))
            ry += 62 * u
        if b_lines:
            ry += 12 * u
            for line in b_lines:
                draw.text((lx, ry), line, font=f_body, fill=pal["text_muted"])
                ry += 44 * u

    elif kind == "steps":
        items = (spec.get("items") or [{"label": spec.get("title", "Step 1")}])[:4]
        row_h = (148 if is_vertical else 112) * u
        gap = 24 * u
        header_h = 92 * u
        total_h = header_h + len(items) * row_h + (len(items) - 1) * gap
        cur_y = cy - total_h * 0.5
        f_eye = _load_font(int(28 * u), True)
        f_hdr = _load_font(int(50 * u), True)
        f_num = _load_font(int(32 * u), True)
        f_lbl = _load_font(int(36 * u), True)
        f_dtl = _load_font(int(27 * u), False)
        eye = str(spec.get("eyebrow") or "SYSTEM").upper()
        eb = draw.textbbox((0, 0), eye, font=f_eye)
        draw.text((cx - (eb[2] - eb[0]) * 0.5, cur_y), eye, font=f_eye, fill=(*pal["accent"], 255))
        title_s = str(spec.get("title") or "Steps")
        tb = draw.textbbox((0, 0), title_s, font=f_hdr)
        draw.text((cx - (tb[2] - tb[0]) * 0.5, cur_y + 34 * u), title_s, font=f_hdr, fill=(*pal["text_primary"], 255))
        cur_y += header_h + 18 * u
        active_idx = min(len(items) - 1, max(0, int((p - 0.06) / (0.62 / max(1, len(items))))))
        for i, item in enumerate(items):
            start_t = 0.06 + i * (0.58 / max(1, len(items)))
            raw_lt = _ease_out_cubic((p - start_t) / 0.22)
            lt = max(0.92, raw_lt) if i == 0 else raw_lt
            if lt > 0.02:
                is_act = i == active_idx
                w_row = card_w * (1.03 if is_act else 0.98)
                x0, y0, _, y1 = card_box(row_h, cur_y + row_h * 0.5, cx, w_row, border=pal["card_border_strong"] if is_act else pal["card_border"])
                bsz = 62 * u
                bx = x0 + 30 * u
                by = y0 + (y1 - y0 - bsz) * 0.5
                draw.rounded_rectangle([bx, by, bx + bsz, by + bsz], radius=int(18 * u), fill=(*pal["accent"], 255) if is_act else pal["accent_soft"])
                ns = str(i + 1)
                nb = draw.textbbox((0, 0), ns, font=f_num)
                draw.text((bx + (bsz - (nb[2] - nb[0])) * 0.5, by + (bsz - (nb[3] - nb[1])) * 0.44), ns, font=f_num, fill=(*pal["accent_text"], 255) if is_act else (*pal["accent"], 255))
                tx = bx + bsz + 28 * u
                if item.get("detail"):
                    draw.text((tx, y0 + row_h * 0.20), item["label"], font=f_lbl, fill=(*pal["text_primary"], 255))
                    draw.text((tx, y0 + row_h * 0.58), item["detail"], font=f_dtl, fill=pal["text_muted"])
                else:
                    draw.text((tx, y0 + row_h * 0.34), item["label"], font=f_lbl, fill=(*pal["text_primary"], 255))
            cur_y += row_h + gap

    elif kind == "comparison":
        gap = 36 * u
        sub_h = (260 if is_vertical else 210) * u
        header_h = 88 * u
        total_h = header_h + sub_h * 2 + gap
        cur_y = cy - total_h * 0.5
        f_hdr = _load_font(int(48 * u), True)
        f_tag = _load_font(int(26 * u), True)
        f_txt = _load_font(int(38 * u), True)
        hdr = str(spec.get("title") or "Comparison")
        hb = draw.textbbox((0, 0), hdr, font=f_hdr)
        draw.text((cx - (hb[2] - hb[0]) * 0.5, cur_y), hdr, font=f_hdr, fill=(*pal["text_primary"], 255))
        cur_y += header_h

        wx0, wy0, _, _ = card_box(sub_h, cur_y + sub_h * 0.5, border=pal["neg_border"], bg=pal["neg_bg"])
        draw.text((wx0 + pad_x, wy0 + 34 * u), str(spec.get("wrongLabel") or "MOST PEOPLE").upper(), font=f_tag, fill=(*pal["neg_accent"], 255))
        w_lines = _wrap_lines(draw, str(spec.get("wrongText") or "Chase who walked away."), f_txt, card_w - pad_x * 2, 2)
        strike_p = _ease_out_cubic((p - 0.16) / 0.34)
        ly = wy0 + 88 * u
        w_fill = (*pal["text_primary"], 210) if is_light else (255, 255, 255, 200)
        for line in w_lines:
            draw.text((wx0 + pad_x, ly), line, font=f_txt, fill=w_fill)
            if strike_p > 0.02:
                lb = draw.textbbox((0, 0), line, font=f_txt)
                draw.line([(wx0 + pad_x, ly + 22 * u), (wx0 + pad_x + (lb[2] - lb[0]) * strike_p, ly + 22 * u)], fill=(*pal["neg_accent"], 255), width=max(3, int(5 * u)))
            ly += 52 * u

        cur_y += sub_h + gap
        rx0, ry0, rx1, ry1 = card_box(sub_h, cur_y + sub_h * 0.5, border=pal["card_border_strong"])
        draw.text((rx0 + pad_x, ry0 + 34 * u), str(spec.get("rightLabel") or "HIGH STANDARD").upper(), font=f_tag, fill=(*pal["accent"], 255))
        r_lines = _wrap_lines(draw, str(spec.get("rightText") or "Value who stayed beside you."), f_txt, card_w - pad_x * 2 - 72 * u, 2)
        ly = ry0 + 88 * u
        for line in r_lines:
            draw.text((rx0 + pad_x, ly), line, font=f_txt, fill=(*pal["text_primary"], 255))
            ly += 52 * u
        br = 30 * u
        bcx, bcy = rx1 - pad_x - br * 0.5, (ry0 + ry1) * 0.52
        draw.ellipse([bcx - br, bcy - br, bcx + br, bcy + br], fill=pal["accent_soft"])
        _draw_check(draw, bcx, bcy, br * 0.65, _ease_out_cubic((p - 0.42) / 0.32), (*pal["accent"], 255), max(3, int(5 * u)))

    elif kind == "stat_counter":
        card_h = (520 if is_vertical else 410) * u
        x0, y0, x1, y1 = card_box(card_h)
        f_eye = _load_font(int(28 * u), True)
        f_num = _load_font(int((142 if is_vertical else 112) * u), True)
        f_ttl = _load_font(int(40 * u), True)
        eye = str(spec.get("eyebrow") or "THE REALITY").upper()
        eb = draw.textbbox((0, 0), eye, font=f_eye)
        draw.text((cx - (eb[2] - eb[0]) * 0.5, y0 + 52 * u), eye, font=f_eye, fill=(*pal["accent"], 255))
        count_t = _ease_out_cubic((p - 0.05) / 0.65)
        val = int(round(float(spec.get("statValue") or 100.0) * count_t))
        num_str = f"{spec.get('statPrefix') or ''}{val:,}{spec.get('statSuffix') or ''}"
        nb = draw.textbbox((0, 0), num_str, font=f_num)
        draw.text((cx - (nb[2] - nb[0]) * 0.5, y0 + card_h * 0.27), num_str, font=f_num, fill=(*pal["text_primary"], 255))
        t_lines = _wrap_lines(draw, str(spec.get("title") or ""), f_ttl, card_w - pad_x * 2, 2)
        ty = y0 + card_h * 0.61
        for line in t_lines:
            lb = draw.textbbox((0, 0), line, font=f_ttl)
            draw.text((cx - (lb[2] - lb[0]) * 0.5, ty), line, font=f_ttl, fill=(*pal["text_primary"], 255))
            ty += 48 * u
        bar_w = card_w - pad_x * 2
        bar_h = 22 * u
        bx0 = cx - bar_w * 0.5
        by0 = y1 - 76 * u
        draw.rounded_rectangle([bx0, by0, bx0 + bar_w, by0 + bar_h], radius=int(bar_h * 0.5), fill=pal["surface_subtle"])
        fill_w = max(bar_h, bar_w * float(spec.get("statProgress") or 0.78) * count_t)
        draw.rounded_rectangle([bx0, by0, bx0 + fill_w, by0 + bar_h], radius=int(bar_h * 0.5), fill=(*pal["accent"], 255))

    elif kind == "checklist":
        items = (spec.get("items") or [{"label": "Notice who stays"}, {"label": "Protect your energy"}])[:4]
        row_h = 112 * u
        header_h = 104 * u
        card_h = pad_y * 2 + header_h + len(items) * row_h
        x0, y0, x1, _ = card_box(card_h)
        f_eye = _load_font(int(26 * u), True)
        f_hdr = _load_font(int(44 * u), True)
        f_row = _load_font(int(35 * u), True)
        draw.text((x0 + pad_x, y0 + pad_y), str(spec.get("eyebrow") or "CHECKLIST").upper(), font=f_eye, fill=(*pal["accent"], 255))
        draw.text((x0 + pad_x, y0 + pad_y + 34 * u), str(spec.get("title") or "Checklist"), font=f_hdr, fill=(*pal["text_primary"], 255))
        ry = y0 + pad_y + header_h
        for i, item in enumerate(items):
            if i > 0:
                draw.line([(x0 + pad_x, ry), (x1 - pad_x, ry)], fill=pal["divider"], width=1)
            start_t = 0.08 + i * (0.58 / max(1, len(items)))
            chk_t = _ease_out_cubic((p - (start_t + 0.10)) / 0.22)
            icx = x0 + pad_x + 26 * u
            icy = ry + row_h * 0.5
            r = 24 * u
            draw.ellipse([icx - r, icy - r, icx + r, icy + r], fill=pal["accent_soft"] if chk_t > 0.1 else pal["surface_subtle"], outline=(*pal["accent"], 255) if chk_t > 0.1 else pal["card_border"], width=2)
            _draw_check(draw, icx, icy, 18 * u, chk_t, (*pal["accent"], 255), max(3, int(4 * u)))
            draw.text((icx + 46 * u, icy - 19 * u), item["label"], font=f_row, fill=(*pal["text_primary"], 255))
            ry += row_h

    else:  # quote_card
        f_eye = _load_font(int(26 * u), True)
        f_q = _load_font(int((54 if is_vertical else 44) * u), True)
        f_body = _load_font(int(30 * u), False)
        lines = _wrap_lines(draw, str(spec.get("title") or ""), f_q, card_w - pad_x * 2 - 42 * u, 4)
        line_h = (72 if is_vertical else 60) * u
        card_h = max(340 * u, pad_y * 2 + 80 * u + len(lines) * line_h + (54 * u if spec.get("body") else 0))
        x0, y0, _, y1 = card_box(card_h)
        bar_x = x0 + pad_x - 8 * u
        bar_top = y0 + pad_y + 4 * u
        bar_h = (y1 - y0 - pad_y * 2 - 8 * u) * max(0.15, enter)
        draw.rounded_rectangle([bar_x, bar_top, bar_x + 9 * u, bar_top + bar_h], radius=int(4 * u), fill=(*pal["accent"], 255))
        tx = bar_x + 38 * u
        draw.text((tx, bar_top), str(spec.get("eyebrow") or "UNSPOKEN RULE").upper(), font=f_eye, fill=(*pal["accent"], 255))
        qy = bar_top + 54 * u
        for line in lines:
            draw.text((tx, qy), line, font=f_q, fill=(*pal["text_primary"], 255))
            qy += line_h
        if spec.get("body"):
            draw.text((tx, qy + 10 * u), str(spec["body"])[:86], font=f_body, fill=pal["text_muted"])

    return Image.alpha_composite(canvas, overlay).convert("RGB")
