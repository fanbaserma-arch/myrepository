"""Zichtbare handelingen per zin, zodat het verhaal ook zonder geluid en ondertitels te volgen is."""
import re

# volgorde telt: de eerste treffer wint
RULES = [
    ("free", r"\b(boundar|walk away|stop|protect|free|choose yourself|don't chase|not abuse|do not|grens|stop ermee)"),
    ("leave", r"\b(pull(s|ed)? (back|away)|withdraw|ignor|leave|left|distance|cold|silent treatment|trek\w* (je )?terug|negeer)"),
    ("shrink", r"\b(addict|crav|depend|anxious|obsess|insecure|small|doubt|verslaaf|onzeker|afhankelijk)"),
    ("wait", r"\b(wait|waiting|wonder|check(ing)? (their|your) phone|overthink|wacht)"),
    ("return", r"\b(chase|chasing|run back|beg|approval|admir|come back|goedkeuring|achterna)"),
    ("approach", r"\b(give|attention|compliment|praise|kind|love|close|warm|aandacht|geef|lief)"),
]


def annotate(beats):
    for beat in beats:
        say = str(beat.get("say") or "").lower()
        motion = beat.get("motion") or next((m for m, pat in RULES if re.search(pat, say)), None)
        if not motion:
            continue
        beat["motion"] = motion
        figs = [dict(f) for f in (beat.get("figures") or [])]
        if len(figs) == 1:
            figs[0]["at"] = "left"
            figs.append({"who": "b", "pose": "idle", "at": "right", "emotion": "neutral"})
        mood = {"approach": "in_love", "return": "anxious", "leave": "sad", "wait": "anxious",
                "shrink": "sad", "free": "happy"}[motion]
        for fig in figs:
            if fig.get("who") == "b":
                fig["emotion"] = mood
        beat["figures"] = figs
    return beats


def place(motion, who, t, x, scale, width):
    """Geeft (x, schaalfactor, grijs) voor een figuur op tijdstip t (0..1). 'a' handelt, 'b' ondergaat."""
    t = min(1.0, max(0.0, t * 1.6))
    e = t * t * (3 - 2 * t)
    side = -1 if x < width / 2 else 1
    edge = width / 2 + side * width * 0.38
    near = width / 2 + side * width * 0.13
    grey = False
    factor = 1.0
    if who == "a":
        if motion == "approach":
            x = edge + (near - edge) * e
        elif motion in ("leave", "wait", "shrink"):
            x = (near + (edge - near) * e) if motion == "leave" else edge
            factor = 1.0 - (0.25 * e if motion == "leave" else 0.25)
        elif motion == "free":
            factor = 1.0 - 0.3 * e
    else:
        if motion == "return":
            x = x + (width / 2 - x) * 0.7 * e
        elif motion == "shrink":
            factor, grey = 1.0 - 0.32 * e, e > 0.5
        elif motion == "wait":
            factor = 1.0 - 0.1 * e
        elif motion == "free":
            factor = 0.75 + 0.4 * e
    return x, scale * factor, grey
