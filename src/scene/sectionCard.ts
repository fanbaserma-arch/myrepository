import { extractStructuredVoiceoverText, isStructuredBeatScript } from './structuredScript';

export interface SectionCard {
  /** Optional step number such as "1", "2", "3", omitted for sections like "Conclusion". */
  number?: string;
  /** Display name shown directly below the yellow number (or alone for Conclusion). */
  title: string;
}

export type ScriptSegment =
  | { kind: 'card'; card: SectionCard }
  | { kind: 'clause'; text: string };

export const SECTION_CARD_DURATION_SEC = 1.45;

const INTRO_HEADER_RE = /^(?:intro|introduction|inleiding|hook|opening)$/i;
const OUTRO_HEADER_RE = /^(?:conclusion|conclusie|outro|summary|samenvatting|final\s+thought|takeaway|bonus|wrap[- ]?up|epilogue)$/i;
const NUMBERED_BRACKET_RE =
  /^(?:(?:step|stap|point|punt|tip|rule|regel|habit|gewoonte|part|deel|chapter|hoofdstuk)\s*)?#?\s*(\d{1,2})\s*[.):\-—]\s*(.+)$/i;
const BARE_BRACKET_HEADER_RE = /^\s*\[\s*([^[\]]{1,90}?)\s*\]\s*$/;
const STANDALONE_NUMBERED_LINE_RE =
  /^\s*(?:(?:step|stap|point|punt|tip|rule|regel|habit|gewoonte)\s*)?#?\s*(\d{1,2})\s*[.):\-—]\s*([^.!?\n]{2,72})\s*$/i;

function cleanHeaderTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(/[:—-]+$/, '').trim();
}

/**
 * Parses a standalone script header line like "[Intro]", "[1. Ask for a small favor]",
 * or "[Conclusion]". Returns null for normal spoken sentences.
 */
export function parseSectionHeaderLine(
  line: string,
): { kind: 'intro' | 'step' | 'outro'; card?: SectionCard } | null {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return null;

  const bracket = trimmed.match(BARE_BRACKET_HEADER_RE);
  if (bracket) {
    const inner = cleanHeaderTitle(bracket[1]);
    if (!inner) return null;
    if (INTRO_HEADER_RE.test(inner)) {
      return { kind: 'intro' };
    }
    const numMatch = inner.match(NUMBERED_BRACKET_RE);
    if (numMatch) {
      const title = cleanHeaderTitle(numMatch[2]);
      if (title) {
        return { kind: 'step', card: { number: numMatch[1], title } };
      }
    }
    if (OUTRO_HEADER_RE.test(inner)) {
      return { kind: 'outro', card: { title: inner } };
    }
    // Any other concise bracketed section heading (e.g. "[Bonus tip]")
    if (inner.split(/\s+/).length <= 8) {
      return { kind: 'step', card: { title: inner } };
    }
    return null;
  }

  // Standalone short numbered header without brackets (no trailing sentence punctuation)
  const plainNum = trimmed.match(STANDALONE_NUMBERED_LINE_RE);
  if (plainNum) {
    const title = cleanHeaderTitle(plainNum[2]);
    if (title && title.split(/\s+/).length <= 9) {
      return { kind: 'step', card: { number: plainNum[1], title } };
    }
  }

  return null;
}

/**
 * Strips bracketed section headers (e.g. "[Intro]", "[1. ...]", "[Conclusion]") from a script
 * so caption fidelity checks compare strictly against spoken words.
 */
export function stripSectionHeaders(script: string): string {
  const raw = String(script ?? '');
  if (isStructuredBeatScript(raw)) {
    return extractStructuredVoiceoverText(raw);
  }
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => parseSectionHeaderLine(line) === null)
    .join('\n')
    .trim();
}

/**
 * Splits a script into ordered visual section cards and spoken sentence clauses.
 * - "[Intro]" is stripped without inserting a card before Frame 1.
 * - "[1. ...]".."[N. ...]" insert a chapter card right before that step's first sentence.
 * - "[Conclusion]" inserts a chapter card right before the conclusion.
 * - Scripts with no section headers behave identically to plain clause splitting.
 */
export function splitScriptWithSections(
  script: string,
  clauseSplitter: (text: string) => string[],
): ScriptSegment[] {
  const cleaned = String(script ?? '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const lines = cleaned.split('\n');
  const segments: ScriptSegment[] = [];
  let buffer: string[] = [];

  const flushBuffer = () => {
    const chunk = buffer.join('\n').trim();
    buffer = [];
    if (!chunk) return;
    for (const clause of clauseSplitter(chunk)) {
      if (clause.trim()) {
        segments.push({ kind: 'clause', text: clause.trim() });
      }
    }
  };

  for (const rawLine of lines) {
    // Handle inline bracket headers accidentally placed right before spoken text on the same line
    const inlineMatch = rawLine.match(/^\s*(\[[^[\]]{1,90}\])\s+(.+)$/);
    if (inlineMatch) {
      const parsedInline = parseSectionHeaderLine(inlineMatch[1]);
      if (parsedInline) {
        flushBuffer();
        if (parsedInline.card) {
          segments.push({ kind: 'card', card: parsedInline.card });
        }
        buffer.push(inlineMatch[2]);
        continue;
      }
    }

    const parsed = parseSectionHeaderLine(rawLine);
    if (parsed) {
      flushBuffer();
      if (parsed.card) {
        segments.push({ kind: 'card', card: parsed.card });
      }
      continue;
    }
    buffer.push(rawLine);
  }
  flushBuffer();

  return segments;
}

/**
 * Wraps a chapter card title cleanly into balanced uppercase lines (1–3 lines max).
 */
export function wrapSectionCardTitle(title: string, maxCharsPerLine: number): string[] {
  const words = String(title ?? '').toUpperCase().trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const cap = Math.max(10, maxCharsPerLine);

  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= cap) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);

  // Avoid an awkward single short orphan word on the last line when rebalancing helps
  if (lines.length >= 2) {
    const last = lines[lines.length - 1];
    const prevWords = lines[lines.length - 2].split(' ');
    if (last.length <= 6 && prevWords.length >= 3) {
      const moved = prevWords.pop() as string;
      const candPrev = prevWords.join(' ');
      const candLast = `${moved} ${last}`;
      if (candLast.length <= cap + 3) {
        lines[lines.length - 2] = candPrev;
        lines[lines.length - 1] = candLast;
      }
    }
  }

  return lines.slice(0, 3);
}

export interface SectionCardAnimState {
  opacity: number;
  numberScale: number;
  lineProgress: number;
  titleOffsetY: number;
  titleOpacity: number;
  glowScale: number;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.6;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

export function evaluateSectionCardAnim(
  localFrame: number,
  totalFrames: number,
): SectionCardAnimState {
  const safeTotal = Math.max(12, totalFrames);
  const f = Math.max(0, localFrame);
  const enterT = easeOutCubic(f / 8);
  const popT = easeOutBack(f / 11);
  const lineT = easeOutCubic((f - 3) / 10);
  const titleT = easeOutCubic((f - 5) / 9);

  const fadeOutFrames = Math.min(6, Math.max(3, Math.floor(safeTotal * 0.16)));
  const remaining = safeTotal - 1 - f;
  const outOpacity = remaining < fadeOutFrames ? easeOutCubic(Math.max(0, remaining) / fadeOutFrames) : 1;

  return {
    opacity: enterT * outOpacity,
    numberScale: 0.72 + popT * 0.28,
    lineProgress: lineT,
    titleOffsetY: (1 - titleT) * 24,
    titleOpacity: titleT * outOpacity,
    glowScale: 0.85 + enterT * 0.15,
  };
}
