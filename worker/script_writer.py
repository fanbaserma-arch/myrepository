"""Laat elk Short-script nieuw schrijven en keurt zwakke, kapotte of herhaalde teksten af."""
import difflib
import json
import os
import re

import requests

import viral_engine
import worker

MODEL = os.environ.get("GEMINI_MODEL") or "gemini-helium"
ATTEMPTS = 3
DUTCH = re.compile(r"\b(liefde|grenzen|rust|signalen|gesprek|het|een|niet|jij|jouw|waarom|deze|wordt|zonder)\b", re.I)


def _words(text):
    return re.findall(r"[a-z']+", str(text).lower())


def problems(data, recent_scripts, recent_hooks=()):
    """Alle redenen om een tekst af te keuren (leeg = goed)."""
    out = []
    lines = [str(x.get("say", "")).strip() for x in data.get("lines") or []]
    if not 5 <= len(lines) <= 10:
        return ["use 5 to 10 lines"]
    hook, script = lines[0], " ".join(lines)
    exact = str(data.get("exact_sentence", "")).strip().strip('"')
    title = str(data.get("title", "")).strip()
    if not 3 <= len(hook.split()) <= 9:
        out.append("the first line (hook) must be 3-9 words")
    total = len(script.split())
    if not 55 <= total <= 64:
        out.append(f"total must be 55-64 words, now {total}")
    for line in lines:
        if len(line.split()) > 12:
            out.append(f"line longer than 12 words: {line}")
        if not re.search(r'[.!?]["\u201d]?$', line):
            out.append(f"not a complete sentence: {line}")
        if re.search(r"\b(the|a|to|of|when|you should|make|and|because)[.!?]$", line, re.I):
            out.append(f"sentence stops halfway: {line}")
    if DUTCH.search(script + " " + title):
        out.append("English only, remove Dutch words")
    if re.search(r"\b(subscribe|like and|follow for|part 2|in this video)\b", script, re.I):
        out.append("no subscribe, follow, part 2 or intro talk")
    if not exact or exact.lower() not in script.lower():
        out.append("exact_sentence must appear literally in one of the lines")
    elif exact.lower() in " ".join(lines[:3]).lower():
        out.append("reveal the exact sentence later, around 70% of the video")
    if not title or len(title) > 60:
        out.append("title must be 1-60 characters")
    mine = _words(script)
    for old in recent_scripts:
        if difflib.SequenceMatcher(None, mine, _words(old), autojunk=False).ratio() > 0.35:
            out.append("too similar to an earlier video: use another situation and other wording")
            break
    for old in recent_hooks:
        if difflib.SequenceMatcher(None, _words(hook), _words(old), autojunk=False).ratio() > 0.6:
            out.append("hook resembles an earlier hook")
            break
    return out


def ask_gemini(prompt):
    key = worker._get_gemini_api_key()
    if not key:
        raise RuntimeError("Geen GEMINI_API_KEY.")
    r = requests.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        headers={"x-goog-api-key": key}, timeout=120,
        json={"contents": [{"parts": [{"text": prompt}]}],
              "generationConfig": {"responseMimeType": "application/json"}},
    )
    if r.status_code != 200:
        raise RuntimeError(f"Gemini-fout {r.status_code}: {r.text[:200]}")
    text = "".join(p.get("text", "") for p in r.json()["candidates"][0]["content"]["parts"])
    return json.loads(re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip())


def build_prompt(topic, hook_type, recent_hooks, best_hooks, feedback):
    return (
        "Write one English YouTube Short for a dark psychology / social skills channel. "
        f"Topic inspiration: {topic}. Hook style: {hook_type}.\n"
        "Rules: one concrete everyday situation (who does what, where). Line 1 is a hook of at most 9 words that drops "
        "the viewer into the conflict and that the video really delivers on. Promise one sentence the viewer can say, "
        "and reveal it at about 70%. Every line is a complete sentence of at most 12 words. 55-60 words in total. "
        "Show actions an animation can draw (gives attention, pulls back, waits, chases, shrinks, sets a boundary). "
        "The last line leads naturally back into line 1. No invented statistics or studies. "
        "No subscribe or follow talk. No advice to deceive or harm someone: show how to recognise or handle it.\n"
        f"Do NOT reuse these earlier hooks or their situations: {json.dumps(list(recent_hooks)[:20])}\n"
        f"Hooks that kept viewers best (copy the pattern, never the words): {json.dumps(list(best_hooks)[:5])}\n"
        'Answer as JSON: {"title": str, "exact_sentence": str, "question": str (a concrete question for the '
        'description), "lines": [{"say": str, "headline": str (1-3 words on screen)}]}'
        + (f"\nYour previous attempt was rejected. Fix: {'; '.join(feedback)}" if feedback else "")
    )


def write_short(topic, hook_type, recent_scripts=(), best_hooks=(), min_score=70, ask=ask_gemini, **build_args):
    """Geeft een goedgekeurde payload terug, of None. Er is bewust geen terugval op het oude sjabloon."""
    recent_hooks = [re.split(r"(?<=[.!?])\s", s.strip())[0] for s in recent_scripts if s.strip()]
    feedback = []
    for attempt in range(ATTEMPTS):
        try:
            data = ask(build_prompt(topic, hook_type, recent_hooks, best_hooks, feedback))
            feedback = problems(data, recent_scripts, recent_hooks)
            if not feedback:
                payload = viral_engine.build_viral_short_payload(
                    topic=topic, hook_type=hook_type, written=data, **build_args)
                audit, qc = payload["audit"], payload["quality_check"]
                feedback = list(qc.get("blockers") or []) + [str(b) for b in audit["blockers"]]
                if not feedback and audit["total_score"] < min_score:
                    feedback = [f"retention score {audit['total_score']} is below {min_score}: sharper hook, shorter lines"]
                if not feedback:
                    return payload
        except (RuntimeError, ValueError, KeyError, TypeError, AttributeError, requests.RequestException) as exc:
            print(f"[Schrijver] {exc}", flush=True)
            feedback = []
        print(f"[Schrijver] Poging {attempt + 1}/{ATTEMPTS} afgekeurd: {'; '.join(feedback)[:300]}", flush=True)
    return None
