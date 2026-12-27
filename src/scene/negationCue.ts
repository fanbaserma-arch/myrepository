import { Beat, WhisperWord } from './types';

export interface NegationCrossCue {
  beatIndex: number;
  word: string;
  startSec: number;
  endSec: number;
}

export interface NegationCrossVisualState {
  visible: boolean;
  stroke1Progress: number; // 0..1 diagonal "\" draw-in
  stroke2Progress: number; // 0..1 diagonal "/" draw-in
  scale: number;
  opacity: number;
}

const SPEAKER_PREFIX_RE =
  /^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab]|her|him|they|them|someone|partner)\s*:\s*/i;

export const NEGATION_WORD_RE = /^(?:don't|dont|not|never|won't|wont|can't|cant|no|niet|nooit|geen)$/i;

const NEGATION_PRIORITY: Record<string, number> = {
  "don't": 5,
  dont: 5,
  not: 5,
  niet: 5,
  never: 4,
  nooit: 4,
  "won't": 3,
  wont: 3,
  "can't": 3,
  cant: 3,
  no: 2,
  geen: 2,
};

function cleanToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^a-z0-9'à-ÿ]+|[^a-z0-9'à-ÿ]+$/gi, '');
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Selects restrained, high-impact negation moments ("don't", "not", etc.) so the yellow
 * cross edits in cleanly without ever being overused (min 3-beat spacing, capped per video).
 */
export function computeNegationCrossPlan(
  beats: Beat[],
  beatStarts: number[],
  beatDurations: number[],
  whisperWords?: WhisperWord[],
): NegationCrossCue[] {
  if (!Array.isArray(beats) || beats.length === 0) return [];
  const maxCrosses = beats.length <= 9 ? 2 : 3;
  const minGapBeats = 3;
  const cues: NegationCrossCue[] = [];
  let lastBeatIdx = -999;

  for (let i = 0; i < beats.length; i++) {
    if (cues.length >= maxCrosses) break;
    if (i - lastBeatIdx < minGapBeats) continue;

    const beatStart = beatStarts[i] ?? 0;
    const beatDur = Math.max(0.5, beatDurations[i] ?? 2.0);
    const beatEnd = beatStart + beatDur;

    // 1. Prefer exact WordBoundary negation timestamp inside this beat
    let hitWord = '';
    let hitSec: number | null = null;
    if (Array.isArray(whisperWords) && whisperWords.length > 0) {
      let bestPrio = -1;
      for (const w of whisperWords) {
        if (!w || typeof w.word !== 'string') continue;
        const st = Number(w.start);
        if (!Number.isFinite(st) || st < beatStart - 0.04 || st >= beatEnd - 0.08) continue;
        const norm = cleanToken(w.word);
        if (NEGATION_WORD_RE.test(norm)) {
          const prio = NEGATION_PRIORITY[norm] ?? 1;
          if (prio > bestPrio) {
            bestPrio = prio;
            hitWord = norm;
            hitSec = Math.max(beatStart + 0.04, st);
          }
        }
      }
    }

    // 2. Fallback: find strongest negation word proportionally inside the spoken beat text
    if (hitSec === null) {
      const spoken = String(beats[i]?.say ?? '').replace(SPEAKER_PREFIX_RE, '').trim();
      const tokens = spoken.split(/\s+/).filter(Boolean);
      let bestIdx = -1;
      let bestPrio = -1;
      for (let ti = 0; ti < tokens.length; ti++) {
        const norm = cleanToken(tokens[ti]);
        if (NEGATION_WORD_RE.test(norm)) {
          const prio = NEGATION_PRIORITY[norm] ?? 1;
          if (prio > bestPrio) {
            bestPrio = prio;
            bestIdx = ti;
            hitWord = norm;
          }
        }
      }
      if (bestIdx >= 0 && tokens.length > 0) {
        // Ensure cross is NOT already visible on frame 0 — edit in right as the negation word enters
        const frac = Math.max(0, Math.min(0.75, bestIdx / Math.max(1, tokens.length)));
        hitSec = beatStart + Math.max(0.09, beatDur * frac);
      }
    }

    if (hitSec !== null) {
      const startSec = Math.min(beatEnd - 0.35, Math.max(beatStart + 0.08, hitSec));
      const endSec = Math.min(beatEnd - 0.04, startSec + 1.15);
      if (endSec > startSec + 0.24) {
        cues.push({
          beatIndex: i,
          word: hitWord,
          startSec: Number(startSec.toFixed(3)),
          endSec: Number(endSec.toFixed(3)),
        });
        lastBeatIdx = i;
      }
    }
  }

  return cues;
}

/**
 * Evaluates smooth draw-in, pop-settle, hold, and fade-out for a negation cross at currentSec.
 */
export function evaluateNegationCrossState(
  cues: NegationCrossCue[],
  currentSec: number,
): NegationCrossVisualState {
  const hidden: NegationCrossVisualState = {
    visible: false,
    stroke1Progress: 0,
    stroke2Progress: 0,
    scale: 1,
    opacity: 0,
  };
  if (!Array.isArray(cues) || cues.length === 0) return hidden;

  const cue = cues.find((c) => currentSec >= c.startSec && currentSec <= c.endSec);
  if (!cue) return hidden;

  const elapsed = currentSec - cue.startSec;
  const total = Math.max(0.24, cue.endSec - cue.startSec);
  const remaining = cue.endSec - currentSec;

  // Smooth two-stroke edit-in (~0.20s stroke 1, ~0.23s overlapping stroke 2)
  const stroke1Progress = easeOutCubic(elapsed / 0.2);
  const stroke2Progress = easeOutCubic((elapsed - 0.09) / 0.22);

  // Subtle spring pop-settle on entry, clean ease-out on exit
  const enterT = easeOutCubic(elapsed / 0.28);
  let scale = 0.86 + enterT * 0.14;
  if (elapsed > 0.12 && elapsed < 0.34) {
    const bump = Math.sin(((elapsed - 0.12) / 0.22) * Math.PI);
    scale += bump * 0.08;
  }

  let opacity = Math.min(1, easeOutCubic(elapsed / 0.12));
  const fadeOutDur = Math.min(0.26, total * 0.32);
  if (remaining < fadeOutDur) {
    const outT = Math.max(0, remaining / fadeOutDur);
    opacity *= easeOutCubic(outT);
    scale *= 0.94 + 0.06 * outT;
  }

  return {
    visible: opacity > 0.02,
    stroke1Progress,
    stroke2Progress,
    scale,
    opacity,
  };
}
