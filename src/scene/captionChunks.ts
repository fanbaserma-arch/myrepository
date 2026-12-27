import { WhisperWord } from './types';

export interface CaptionChunk {
  words: WhisperWord[];
  startIdx: number; // global index of words[0]
}

export interface ActiveCaptionState {
  words: { word: string; active: boolean }[];
  activeWord: string;
  chunkStartIdx: number;
  activeGlobalIdx: number;
}

const PUNCT_BREAK_RE = /[.!?,;:—…]["”’')]*$/;

/**
 * Splits timed words into compact 3–5 word display chunks.
 * Breaks naturally on sentence punctuation and long speech pauses (> 0.34s),
 * and balances 6–7 word runs (e.g. 3+3 instead of 5+1) for crisp readability.
 */
export function groupCaptionChunks(
  words: WhisperWord[],
  maxWords = 5,
  pauseThresholdSec = 0.34,
): CaptionChunk[] {
  const clean = (Array.isArray(words) ? words : []).filter(
    (w) => w && typeof w.word === 'string' && w.word.trim().length > 0,
  );
  if (clean.length === 0) return [];

  // First group into natural continuous segments split by punctuation or pauses
  const segments: { startIdx: number; items: WhisperWord[] }[] = [];
  let curStart = 0;
  let cur: WhisperWord[] = [];

  for (let i = 0; i < clean.length; i++) {
    const w = clean[i];
    if (cur.length > 0) {
      const prev = cur[cur.length - 1];
      const gap = w.start - prev.end;
      if (gap > pauseThresholdSec || PUNCT_BREAK_RE.test(prev.word.trim())) {
        segments.push({ startIdx: curStart, items: cur });
        curStart = i;
        cur = [];
      }
    }
    cur.push(w);
  }
  if (cur.length > 0) {
    segments.push({ startIdx: curStart, items: cur });
  }

  // Now split each segment evenly into chunks of at most maxWords (target 3–5)
  const cap = Math.max(3, Math.min(5, Math.floor(maxWords)));
  const chunks: CaptionChunk[] = [];

  for (const seg of segments) {
    const n = seg.items.length;
    if (n <= cap) {
      chunks.push({ startIdx: seg.startIdx, words: seg.items });
      continue;
    }
    const chunkCount = Math.ceil(n / cap);
    const baseSize = Math.floor(n / chunkCount);
    const remainder = n % chunkCount;
    let offset = 0;
    for (let c = 0; c < chunkCount; c++) {
      const size = baseSize + (c < remainder ? 1 : 0);
      chunks.push({
        startIdx: seg.startIdx + offset,
        words: seg.items.slice(offset, offset + size),
      });
      offset += size;
    }
  }

  return chunks;
}

/**
 * Returns the active 3–5 word chunk at exact currentSec (millisecond-exact handoff).
 * Active spoken word is highlighted yellow (#F4E34A); others in the chunk are white (#FFFFFF).
 */
export function findActiveCaptionChunk(
  words: WhisperWord[],
  currentSec: number,
  maxWords = 5,
): ActiveCaptionState | null {
  if (!Array.isArray(words) || words.length === 0) return null;
  const chunks = groupCaptionChunks(words, maxWords);
  if (chunks.length === 0) return null;

  for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
    const chunk = chunks[cIdx];
    const cw = chunk.words;
    const nextChunkFirst = cIdx + 1 < chunks.length ? chunks[cIdx + 1].words[0] : null;
    const chunkFirst = cw[0];
    const chunkLast = cw[cw.length - 1];

    const chunkEnd = nextChunkFirst
      ? nextChunkFirst.start <= chunkLast.end + 0.34
        ? nextChunkFirst.start
        : Math.min(nextChunkFirst.start, chunkLast.end + 0.14)
      : chunkLast.end + 0.14;

    if (currentSec < chunkFirst.start || currentSec >= chunkEnd) continue;

    // Pick the exact active spoken word using millisecond-exact start boundaries
    let localActive = -1;
    for (let i = 0; i < cw.length; i++) {
      const wStart = cw[i].start;
      const wNextStart = i + 1 < cw.length ? cw[i + 1].start : chunkEnd;
      if (currentSec >= wStart && currentSec < wNextStart) {
        localActive = i;
        break;
      }
    }
    if (localActive === -1) {
      localActive = currentSec >= chunkLast.start ? cw.length - 1 : 0;
    }

    return {
      words: cw.map((item, idx) => ({ word: item.word, active: idx === localActive })),
      activeWord: cw[localActive].word,
      chunkStartIdx: chunk.startIdx,
      activeGlobalIdx: chunk.startIdx + localActive,
    };
  }

  return null;
}

/**
 * Builds evenly distributed fallback word timings inside a beat when no WordBoundary data exists yet.
 */
export function buildBeatFallbackWords(
  spokenText: string,
  beatStartSec: number,
  beatDurSec: number,
): WhisperWord[] {
  const tokens = spokenText.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const safeDur = Math.max(0.05, beatDurSec);
  const weights = tokens.map((t) => Math.max(1, t.replace(/[^\p{L}\p{N}]/gu, '').length));
  const totalW = weights.reduce((a, b) => a + b, 0) || tokens.length;

  let cur = beatStartSec;
  return tokens.map((word, idx) => {
    const dur = safeDur * (weights[idx] / totalW);
    const start = cur;
    const end = idx === tokens.length - 1 ? beatStartSec + safeDur : cur + dur;
    cur = end;
    return { word, start, end };
  });
}
