"""
Deterministische filmische FX-, transitie-, Ken Burns- en SFX-planner voor Unspoken_Standard.
Spiegelt exact src/scene/cinematicFx.ts zodat audio-effecten (knip in vingers, denken, hartslag,
notificatie, deur, koffie, voetstap, klok) en beeldtransities (o.a. smooth 0.30s zwart bij knip)
tot op de milliseconde synchroon lopen tussen live preview en MP4-export.
"""

from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional

SNAP_BLACKOUT_RE = re.compile(
    r"\b(snap|snaps|snapped|finger\s*snap|instantly|suddenly|vanish(?:ed|es)?|disappear(?:ed)?|"
    r"knip|knippen|vingerknip|plotseling|ineens|verdwenen)\b",
    re.IGNORECASE,
)
HEARTBEAT_RE = re.compile(
    r"\b(heart|heartbeat|anxious|anxiety|panic|fear|afraid|scared|hurt|pain|alone|lonely|"
    r"rush|angst|bang|pijn|eenzaam|paniek|hartslag|verloren)\b",
    re.IGNORECASE,
)
THINK_RE = re.compile(
    r"\b(think|thinking|thought|wonder|notice|noticed|remember|why\??|ask\s+yourself|mind|"
    r"brain|overthink|denk|denken|gedacht|merk|opgemerkt|herinner|waarom|pieker|brein)\b",
    re.IGNORECASE,
)
PHONE_ALERT_RE = re.compile(
    r"\b(notif|notification|follow(?:s|ed|ing)?|unfollow(?:s|ed)?|alert|ping|message|"
    r"text(?:ed|ing)?|dm|instagram|facebook|tiktok|whatsapp|app|melding|bericht|volgt|"
    r"ontvolgt|telefoon)\b",
    re.IGNORECASE,
)
SHUTTER_CONTRAST_RE = re.compile(
    r"\b(but\s+we|instead|opposite|however|truth\s+is|actually|never|maar\s+wij|juist|"
    r"tegenover|eigenlijk|toch|nooit)\b",
    re.IGNORECASE,
)
WARM_RESOLVE_RE = re.compile(
    r"\b(stay\s+close|still\s+there|beside\s+you|choose\s+to\s+stay|who\s+stayed|protect|"
    r"trust|peace|blijven|naast\s+je|dichtbij|vertrouw|vrede|rust)\b",
    re.IGNORECASE,
)
DOOR_RE = re.compile(r"\b(door|gate|slam|close|leave|walk\s+out|deur|poort|dicht|weggaan)\b", re.IGNORECASE)
CLOCK_RE = re.compile(r"\b(wait|waiting|count|counting|all\s+night|midnight|hours?|time|wacht|tellen|hele\s+nacht|tijd|uur)\b", re.IGNORECASE)
COFFEE_RE = re.compile(r"\b(coffee|tea|cup|cafe|bistro|koffie|thee|kopje)\b", re.IGNORECASE)
STEP_RE = re.compile(r"\b(walk|walking|chase|chasing|follow|step|run|running|lopen|achternajagen|rennen|stap)\b", re.IGNORECASE)

KEN_BURNS_CYCLE = (
    "push_in_slow",
    "drift_right",
    "pull_out_slow",
    "push_in_left",
    "drift_left",
    "push_in_right",
)


def _ease_in_out_quad(t: float) -> float:
    c = max(0.0, min(1.0, t))
    return 2.0 * c * c if c < 0.5 else 1.0 - ((-2.0 * c + 2.0) ** 2) / 2.0


def plan_beat_cinematic_fx(
    say: str,
    poses: Optional[List[str]] = None,
    prop: str = "none",
    scenic_action: str = "none",
    room_setting: str = "none",
    contrast_tone: str = "none",
    lighting: str = "none",
    beat_index: int = 0,
    total_beats: int = 1,
    duration_sec: float = 2.5,
    has_previous_snap: bool = False,
) -> Dict[str, Any]:
    """Koppelt elke beat deterministisch aan een filmtransitie, Ken Burns-camera en SFX."""
    import noir_backgrounds

    text = str(say or "").strip()
    pose_set = set(poses or [])
    dur = max(0.6, float(duration_sec or 2.5))
    total = max(1, int(total_beats or 1))
    is_last = beat_index == total - 1 and total >= 3
    is_desat = noir_backgrounds.should_desaturate_beat(text, contrast_tone, beat_index, total)
    is_outdoor = room_setting in ("courtyard_gate", "night_alley", "street_cafe", "cafe_patio")

    transition = "none"
    trans_off = 0.0
    trans_dur = 0.3
    sfx: Optional[str] = None
    sfx_off = 0.02
    secondary_sfx: Optional[str] = None
    secondary_off = 0.35

    if is_desat:
        transition = "desat_drain"
        trans_dur = min(0.55, dur * 0.35)
        sfx = "bass_drop_soft"
        sfx_off = 0.04
        secondary_sfx = "sigh_wind"
        secondary_off = 0.14
    elif is_last and (WARM_RESOLVE_RE.search(text) or lighting == "halo" or contrast_tone == "right"):
        transition = "warm_bloom"
        trans_dur = min(0.75, dur * 0.45)
        sfx = "warm_resolve"
        sfx_off = 0.08
    elif (not has_previous_snap) and (beat_index == 1 or (beat_index > 0 and SNAP_BLACKOUT_RE.search(text))):
        # Vingerknip direct na de intro/hook (beat 1) of bij expliciete knip-trigger; maximaal 1 keer per short
        transition = "finger_snap_blackout"
        trans_dur = 0.3
        sfx = "finger_snap"
        sfx_off = 0.02
    elif scenic_action == "phone_glow" or prop == "phone" or PHONE_ALERT_RE.search(text):
        transition = "phone_alert"
        trans_off = 0.1
        trans_dur = 0.65
        sfx = "notification_pop"
        sfx_off = 0.1
    elif HEARTBEAT_RE.search(text) or "scared" in pose_set or "fall_shock" in pose_set:
        transition = "heartbeat_pulse"
        trans_off = 0.08
        trans_dur = min(1.15, dur * 0.72)
        sfx = "heartbeat_thump"
        sfx_off = 0.08
    elif beat_index > 0 and (SHUTTER_CONTRAST_RE.search(text) or contrast_tone == "wrong"):
        transition = "shutter_dip"
        trans_dur = 0.18
        sfx = "shutter_blink"
        sfx_off = 0.0
    elif THINK_RE.search(text) or prop in ("lightbulb", "question") or "sit_think" in pose_set:
        transition = "think_focus"
        trans_off = 0.05
        trans_dur = min(1.1, dur * 0.65)
        sfx = "think_chime"
        sfx_off = 0.12
    elif beat_index > 0 and beat_index == total - 4 and total >= 6:
        transition = "tension_rise"
        trans_dur = dur
        sfx = "rise_tension"
        sfx_off = max(0.0, dur - 1.1)

    if not sfx:
        if "door_slam" in pose_set or DOOR_RE.search(text):
            sfx = "door_thud"
            sfx_off = 0.16
        elif CLOCK_RE.search(text) or scenic_action == "clock_giant":
            sfx = "clock_tick"
            sfx_off = 0.1
        elif COFFEE_RE.search(text) or room_setting == "street_cafe":
            sfx = "cup_clink"
            sfx_off = 0.22
        elif STEP_RE.search(text) or "walk_away" in pose_set or "walk_toward" in pose_set:
            sfx = "footstep_soft"
            sfx_off = 0.12
        elif beat_index > 0:
            sfx = "whoosh_soft"
            sfx_off = 0.0

    return {
        "transition": transition,
        "transition_offset_sec": trans_off,
        "transition_duration_sec": trans_dur,
        "sfx": sfx,
        "sfx_offset_sec": sfx_off,
        "secondary_sfx": secondary_sfx,
        "secondary_sfx_offset_sec": secondary_off,
        "ken_burns": KEN_BURNS_CYCLE[beat_index % len(KEN_BURNS_CYCLE)],
        "ambient_rain": is_outdoor,
    }


def evaluate_cinematic_fx(plan: Optional[Dict[str, Any]], local_sec: float, duration_sec: float) -> Dict[str, float]:
    out = {
        "blackout_alpha": 0.0,
        "vignette_strength": 0.0,
        "bloom_alpha": 0.0,
        "zoom_offset": 0.0,
    }
    if not plan or plan.get("transition", "none") == "none":
        return out

    trans = plan["transition"]
    t = local_sec - float(plan.get("transition_offset_sec", 0.0))
    dur = max(0.08, float(plan.get("transition_duration_sec", 0.3)))
    p = t / dur

    if trans == "finger_snap_blackout" and 0.0 <= t <= dur:
        e_end = dur * 0.27
        h_end = dur * 0.73
        if t < e_end:
            out["blackout_alpha"] = _ease_in_out_quad(t / max(0.01, e_end))
        elif t <= h_end:
            out["blackout_alpha"] = 1.0
        else:
            out["blackout_alpha"] = 1.0 - _ease_in_out_quad((t - h_end) / max(0.01, dur - h_end))
        out["zoom_offset"] = math.sin(max(0.0, min(1.0, p)) * math.pi) * 0.025
    elif trans == "shutter_dip" and 0.0 <= t <= dur:
        out["blackout_alpha"] = math.sin(p * math.pi) * 0.88
        out["zoom_offset"] = math.sin(p * math.pi) * 0.018
    elif trans == "heartbeat_pulse" and 0.0 <= t <= dur:
        b1 = math.exp(-((t - 0.08) / 0.075) ** 2)
        b2 = math.exp(-((t - 0.34) / 0.085) ** 2) * 0.72
        b3 = math.exp(-((t - 0.88) / 0.08) ** 2) * 0.55 if duration_sec > 2.2 else 0.0
        pulse = max(b1, b2, b3)
        out["zoom_offset"] = pulse * 0.036
        out["vignette_strength"] = 0.08 + pulse * 0.08
    elif trans == "think_focus" and 0.0 <= t <= dur:
        wave = math.sin(min(1.0, p) * math.pi)
        out["vignette_strength"] = wave * 0.14
        out["zoom_offset"] = _ease_in_out_quad(min(1.0, p)) * 0.018
    elif trans == "desat_drain":
        d = max(0.0, min(1.0, _ease_in_out_quad(max(0.0, t) / max(0.25, dur))))
        out["vignette_strength"] = d * 0.12
    elif trans == "warm_bloom" and t >= 0.0:
        b = min(1.0, t / max(0.25, dur))
        out["bloom_alpha"] = _ease_in_out_quad(b) * 0.22
    elif trans == "tension_rise":
        rp = max(0.0, min(1.0, local_sec / max(0.5, duration_sec)))
        out["vignette_strength"] = rp * 0.15
        out["zoom_offset"] = rp * 0.035
    return out


def compute_ken_burns_transform(style: str, progress01: float, width: int, height: int) -> Dict[str, float]:
    p = max(0.0, min(1.0, progress01))
    e = 0.5 - 0.5 * math.cos(math.pi * p)
    dx = width * 0.024
    dy = height * 0.011
    if style == "push_in_slow":
        return {"zoom": 1.0 + 0.075 * e, "pan_x": 0.0, "pan_y": -dy * 0.7 * e}
    if style == "pull_out_slow":
        return {"zoom": 1.075 - 0.068 * e, "pan_x": 0.0, "pan_y": dy * 0.5 * (1.0 - e)}
    if style == "drift_right":
        return {"zoom": 1.04 + 0.03 * e, "pan_x": -dx * 0.6 + dx * 1.2 * e, "pan_y": 0.0}
    if style == "drift_left":
        return {"zoom": 1.04 + 0.03 * e, "pan_x": dx * 0.6 - dx * 1.2 * e, "pan_y": 0.0}
    if style == "push_in_left":
        return {"zoom": 1.01 + 0.07 * e, "pan_x": -dx * 0.9 * e, "pan_y": -dy * 0.5 * e}
    return {"zoom": 1.01 + 0.07 * e, "pan_x": dx * 0.9 * e, "pan_y": -dy * 0.5 * e}
