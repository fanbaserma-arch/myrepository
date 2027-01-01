import type {
  Beat,
  BeatBystanderGroup,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  BeatSpeechBubble,
  FigureGender,
  PoseName,
  VideoFormat,
} from './types';
import { analyzePronounRoles } from './pronounRoles';

export interface ParsedStructuredBeat {
  index: number;
  label: string;
  charactersRaw: string;
  hasMain: boolean;
  hasSide: boolean;
  hasGroup: boolean;
  directToCamera: boolean;
  durationSec?: number;
  action: string;
  voiceover: string;
  onScreenText?: string;
}

const BEAT_HEADER_RE = /^\s*(?:BEAT|SCENE|SCÈNE)\s+(\d+)\s*(?:[—–\-:]\s*(.+?))?\s*$/i;
const FIELD_RE =
  /^\s*(characters?|personages?|length|duration|lengte|duur|action|actie|visuals?|voice[\s-]?over|narration|tekst|vo)\s*:\s*(.*)$/i;
const ON_SCREEN_TEXT_RE =
  /(?:on[\s-]?screen\s+text(?:\s+appears)?|overlay\s+text|text\s+on\s+screen|tekst\s+in\s+beeld)\s*:\s*(?:["“]([^"”]+)["”]|['‘]([^'’]+)['’])/i;
const DURATION_RE = /(\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|seconden?|s)\b/i;

const DIRECT_CAM_RE =
  /\b(?:direct(?:ly)?\s+to\s+camera|straight\s+into\s+the\s+camera|looks?\s+(?:straight\s+)?(?:at|into)\s+the\s+camera|recht\s+in\s+de\s+camera|kijkt\s+(?:recht\s+)?in\s+de\s+camera)\b/i;
const GROUP_RE =
  /\b(?:group|people|crowd|bystanders?|friends?|others?|groep|mensen|omstanders?|vrienden|anderen)\b/i;
const SIDE_CHAR_RE =
  /\b(?:side\s+character|other\s+person|second\s+character|opponent|antagonist|they|them|hij|zij|tweede\s+persoon|tegenspeler|zijfiguur|bijfiguur)\b/i;
const MAIN_CHAR_RE = /\b(?:main\s+character|protagonist|viewer|you|hoofdpersoon|hoofdkarakter)\b/i;

const NO_BLINK_RE =
  /\b(?:without\s+blinking|no\s+blinking?|steady\s+eye\s+contact|look\s+them\s+in\s+the\s+eye|zonder\s+te\s+knipperen|strak\s+aan)\b/i;
const PAUSE_RE =
  /\b(?:pause|silence|two\s+full\s+seconds|stays?\s+quiet|goes?\s+quiet|pauze|stilte|twee\s+seconden)\b/i;
const GLANCE_GROUP_RE =
  /\b(?:group\s+(?:glances?|looks?|turns?|stares?)\s+at\s+(?:the\s+)?(?:side\s+character|them|him|her|other)|glances?\s+at\s+the\s+side\s+character|kijkt\s+naar\s+de\s+(?:tweede|ander)|stares?\s+at\s+(?:the\s+)?side)\b/i;
const GROUP_EXIT_RE =
  /\b(?:group\s+(?:exits?|leaves?|walks?\s+away)|exits?\s+the\s+frame|groep\s+loopt\s+weg)\b/i;
const GROUP_TURN_AWAY_RE =
  /\b(?:group\s+(?:slowly\s+)?turns?\s+away|turns?\s+away\s+from|keert\s+zich\s+af)\b/i;
const UNCOMFORTABLE_RE =
  /\b(?:uncomfortable|awkward|nervous|sweat\w*|shifts?\s+the\s+pressure|ongemakkelijk|nerveus)\b/i;
const CONDESCENDING_RE =
  /\b(?:condescend\w*|smirk\w*|disrespect\w*|mock\w*|taunt\w*|insult\w*|neerbuigend|grijnst|respectloos)\b/i;
const TWO_WRONG_RE =
  /\b(?:two\s+wrong\s+reactions|snap(?:ping)?\s+back|laugh(?:ing)?\s+it\s+off|twee\s+verkeerde\s+reacties)\b/i;
const CTA_RE =
  /\b(?:q\s*&\s*a|cta|loop\s+cta|drop\s+your|comment(?:s| section)?|reacties|laat\s+(?:jouw|je))\b/i;

function stripOuterQuotes(raw: string): string {
  let s = String(raw ?? '').trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith('“') && s.endsWith('”')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function normalizeWhitespace(raw: string): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Returns true when a script follows the structured multi-beat director format:
 *   BEAT 1 — HOOK
 *   Characters: ...
 *   Length: 3.0 seconds
 *   Action: ...
 *   Voiceover: "..."
 */
export function isStructuredBeatScript(script: string): boolean {
  const text = String(script ?? '').replace(/\r\n/g, '\n');
  if (!text.trim()) return false;
  const lines = text.split('\n');
  let headerCount = 0;
  let fieldCount = 0;
  for (const line of lines) {
    if (BEAT_HEADER_RE.test(line)) headerCount++;
    else if (FIELD_RE.test(line)) fieldCount++;
  }
  return headerCount >= 1 && fieldCount >= 2;
}

/**
 * Parses a structured multi-beat director script into clean typed blocks.
 */
export function parseStructuredBeatScript(script: string): ParsedStructuredBeat[] {
  const text = String(script ?? '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  interface DraftBlock {
    index: number;
    label: string;
    characters: string;
    length: string;
    action: string;
    voiceover: string;
  }

  const blocks: DraftBlock[] = [];
  let cur: DraftBlock | null = null;
  let activeField: keyof Omit<DraftBlock, 'index' | 'label'> | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const headerMatch = rawLine.match(BEAT_HEADER_RE);
    if (headerMatch) {
      if (cur) blocks.push(cur);
      cur = {
        index: Number(headerMatch[1]) || blocks.length + 1,
        label: normalizeWhitespace(headerMatch[2] || ''),
        characters: '',
        length: '',
        action: '',
        voiceover: '',
      };
      activeField = null;
      continue;
    }

    if (!cur) continue;
    if (!trimmed) {
      activeField = null;
      continue;
    }

    const fieldMatch = rawLine.match(FIELD_RE);
    if (fieldMatch) {
      const key = fieldMatch[1].toLowerCase().replace(/[\s-]+/g, '');
      const val = fieldMatch[2].trim();
      if (key.startsWith('character') || key.startsWith('personage')) {
        activeField = 'characters';
      } else if (key.startsWith('length') || key.startsWith('duration') || key.startsWith('lengte') || key.startsWith('duur')) {
        activeField = 'length';
      } else if (key.startsWith('action') || key.startsWith('actie') || key.startsWith('visual')) {
        activeField = 'action';
      } else {
        activeField = 'voiceover';
      }
      cur[activeField] = cur[activeField] ? `${cur[activeField]} ${val}` : val;
      continue;
    }

    if (activeField) {
      cur[activeField] = `${cur[activeField]} ${trimmed}`.trim();
    }
  }
  if (cur) blocks.push(cur);

  return blocks
    .map((b): ParsedStructuredBeat => {
      const charsRaw = normalizeWhitespace(b.characters);
      const actionRaw = normalizeWhitespace(b.action);
      const voRaw = stripOuterQuotes(normalizeWhitespace(b.voiceover));
      const durMatch = b.length.match(DURATION_RE);
      const parsedDur = durMatch ? Number(durMatch[1].replace(',', '.')) : undefined;
      const durationSec =
        typeof parsedDur === 'number' && Number.isFinite(parsedDur) && parsedDur > 0
          ? Math.round(Math.max(0.5, Math.min(60, parsedDur)) * 100) / 100
          : undefined;
      const ostMatch = actionRaw.match(ON_SCREEN_TEXT_RE);
      const onScreenText = ostMatch ? normalizeWhitespace(ostMatch[1] || ostMatch[2] || '') : undefined;
      const combinedCharAndAction = `${charsRaw} ${actionRaw}`;
      const directToCamera = DIRECT_CAM_RE.test(charsRaw) || DIRECT_CAM_RE.test(actionRaw);
      const hasGroup =
        GROUP_RE.test(charsRaw) ||
        (!charsRaw && GROUP_RE.test(actionRaw));
      const hasSide =
        SIDE_CHAR_RE.test(charsRaw) ||
        (!directToCamera && !charsRaw && SIDE_CHAR_RE.test(combinedCharAndAction));
      const hasMain =
        MAIN_CHAR_RE.test(charsRaw) || directToCamera || (!hasSide && !hasGroup);

      return {
        index: b.index,
        label: b.label,
        charactersRaw: charsRaw,
        hasMain,
        hasSide,
        hasGroup,
        directToCamera,
        ...(durationSec !== undefined ? { durationSec } : {}),
        action: actionRaw,
        voiceover: voRaw,
        ...(onScreenText ? { onScreenText } : {}),
      };
    })
    .filter((b) => b.voiceover.length > 0 || b.onScreenText || b.action.length > 0);
}

/**
 * Extracts strictly the spoken Voiceover text from a structured multi-beat script.
 * Director labels, characters, durations, and action notes are completely stripped.
 */
export function extractStructuredVoiceoverText(script: string): string {
  return parseStructuredBeatScript(script)
    .map((b) => b.voiceover.trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

function countWords(text: string): number {
  return String(text ?? '')
    .replace(/[—–]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/**
 * Splits a block's total duration proportionally across its sub-beats so they sum EXACTLY to totalSec.
 */
function distributeDurationsExact(chunks: string[], totalSec: number, minEach = 0.7): number[] {
  if (chunks.length === 0) return [];
  if (chunks.length === 1) return [Math.round(totalSec * 100) / 100];

  const weights = chunks.map((c) => Math.max(1.5, countWords(c)));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const safeMin = Math.min(minEach, (totalSec / chunks.length) * 0.75);

  const raw = weights.map((w) => Math.max(safeMin, (totalSec * w) / totalWeight));
  const rawSum = raw.reduce((a, b) => a + b, 0);
  const scaled = raw.map((r) => Math.round(((r * totalSec) / rawSum) * 100) / 100);
  const drift = Math.round((totalSec - scaled.reduce((a, b) => a + b, 0)) * 100) / 100;
  scaled[scaled.length - 1] = Math.round(Math.max(0.25, scaled[scaled.length - 1] + drift) * 100) / 100;
  return scaled;
}

function buildHookHeadline(voiceover: string): string {
  const raw = stripOuterQuotes(voiceover).trim();
  const howDoMatch = raw.match(/^how\s+(?:do\s+you|can\s+you|should\s+you|to)\s+([a-zA-Z]+)(?:\s+to)?/i);
  if (howDoMatch) {
    const verb = howDoMatch[1].toUpperCase();
    // If "disrespect" appears cleanly right after, pair it as crisp 4-word hook
    const disrespectMatch = raw.match(/\b(disrespect\w*|manipulation|insults?|silence|criticism|conflict|lies|gossip|betrayal)\b/i);
    if (disrespectMatch && verb === 'RESPOND') {
      const noun = disrespectMatch[1].toLowerCase().startsWith('disrespect')
        ? 'DISRESPECT'
        : disrespectMatch[1].toUpperCase();
      return `HOW TO HANDLE ${noun}`;
    }
    return `HOW TO ${verb}`;
  }
  const clean = raw
    .replace(/[?!.,;:—–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= 5) return words.join(' ');
  const stopTail = new Set([
    'TO', 'OF', 'IN', 'AT', 'ON', 'THE', 'A', 'AN', 'WHEN', 'AND', 'OR', 'FOR', 'WITH', 'IS',
    'YOU', 'ME', 'THEM', 'HIM', 'HER', 'YOUR', 'MY', 'THEIR', 'OUR', 'THAT', 'THIS', 'IT', 'FRONT',
  ]);
  const head = words.slice(0, 5);
  while (head.length > 3 && stopTail.has(head[head.length - 1])) head.pop();
  if (head.length >= 3) return head.join(' ');
  return words.slice(0, 4).join(' ');
}

function splitSentencesKeepQuotes(text: string): string[] {
  const s = normalizeWhitespace(text);
  if (!s) return [];
  const out: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const prev = i > 0 ? s[i - 1] : ' ';
    const next = i + 1 < s.length ? s[i + 1] : ' ';
    const wasInQuote = inSingle || inDouble;
    if (ch === '"' || ch === '“' || ch === '”') {
      inDouble = !inDouble;
    } else if ((ch === "'" || ch === '‘' || ch === '’') && !/[a-zA-Z]/.test(prev)) {
      if (inSingle && (/[.?!]/.test(prev) || !/[a-zA-Z]/.test(next))) {
        inSingle = false;
      } else if (!inSingle && /[a-zA-Z]/.test(next)) {
        inSingle = true;
      } else {
        inSingle = !inSingle;
      }
    } else if ((ch === "'" || ch === '‘' || ch === '’') && inSingle && !/[a-zA-Z]/.test(next)) {
      inSingle = false;
    }
    cur += ch;
    const isEnd = ch === '.' || ch === '?' || ch === '!';
    const justClosedAfterEnd = wasInQuote && !inSingle && !inDouble && /[.?!]/.test(prev);
    if ((isEnd && !inSingle && !inDouble) || justClosedAfterEnd) {
      if (isEnd && i + 1 < s.length && (s[i + 1] === '"' || s[i + 1] === "'" || s[i + 1] === '’' || s[i + 1] === '”')) {
        cur += s[i + 1];
        i++;
      }
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Splits a "Then say: 'Are you okay?'" sentence into ["Then say:", "'Are you okay?'"]
 * so the spoken bubble strictly contains only the clean quoted dialogue.
 */
function splitLeadAndQuote(sentence: string): { lead: string; quote: string; cleanQuote: string } | null {
  const m = sentence.match(/^(.*?\b(?:say|ask|reply|respond|tell\s+them|zeg|vraag|antwoord)\s*:)\s*(["“”'‘])([^"“”'’]+?[.?!]?)["“”'’]\s*$/i);
  if (!m) return null;
  const lead = m[1].trim();
  const cleanQuote = m[3].trim();
  const quote = `${m[2]}${cleanQuote}${m[2] === '“' ? '”' : m[2] === '‘' ? '’' : m[2]}`;
  if (!lead || !cleanQuote) return null;
  return { lead, quote, cleanQuote };
}

function splitWrongReactionSentence(sentence: string): [string, string] | null {
  const m = sentence.match(/^(.*?\bsnap(?:ping)?\s+back\b)\s+(or\s+.+)$/i);
  if (m) return [m[1].trim(), m[2].trim()];
  const mNl = sentence.match(/^(.*?\bterug\s*(?:snauwt?|schreeuwt?|reageert?)\b)\s+(of\s+.+)$/i);
  if (mNl) return [mNl[1].trim(), mNl[2].trim()];
  return null;
}

function makeFigure(
  who: 'a' | 'b',
  pose: PoseName,
  at: 'left' | 'center' | 'right',
  emotion: BeatEmotion,
  gender?: FigureGender,
  fx?: BeatFigure['fx'],
): BeatFigure {
  const fig: BeatFigure = {
    who,
    pose,
    at,
    emotion,
    isMain: who === 'a',
  };
  if (gender) fig.gender = gender;
  if (fx && fx !== 'none') fig.fx = fx;
  return fig;
}

export interface SplitStructuredOptions {
  defaultPrimaryGender?: FigureGender;
  defaultSecondaryGender?: FigureGender;
  format?: VideoFormat;
}

/**
 * Converts a structured multi-beat director script into studio-ready Beat objects
 * with exact per-beat duration budgets, zero metadata leakage, and faithful choreography.
 */
export function splitStructuredScriptToBeats(
  script: string,
  options?: SplitStructuredOptions,
): Beat[] {
  const blocks = parseStructuredBeatScript(script);
  if (blocks.length === 0) return [];

  const primaryGender: FigureGender = options?.defaultPrimaryGender ?? 'boy';
  const secondaryGender: FigureGender = options?.defaultSecondaryGender ?? 'neutral';
  const result: Beat[] = [];

  for (let bi = 0; bi < blocks.length; bi++) {
    const blk = blocks[bi];
    const isFirst = bi === 0;
    const isLast = bi === blocks.length - 1;
    const labelUp = blk.label.toUpperCase();
    const action = blk.action;
    const vo = blk.voiceover;
    const targetTotal = blk.durationSec ?? Math.max(2.0, Math.round(countWords(vo) * 0.36 * 100) / 100);
    const hasNoBlink = NO_BLINK_RE.test(action) || /\bwithout\s+blinking\b/i.test(vo);
    const hasPause = PAUSE_RE.test(action) || /\bpause\b/i.test(labelUp) || /\bpause\s+for\b/i.test(vo);
    const hasGroupGlance = GLANCE_GROUP_RE.test(action);
    const hasGroupExit = GROUP_EXIT_RE.test(action);
    const hasGroupTurnAway = GROUP_TURN_AWAY_RE.test(action);
    const hasUncomfortable = UNCOMFORTABLE_RE.test(action) || UNCOMFORTABLE_RE.test(vo);
    const hasCondescending = CONDESCENDING_RE.test(action) || CONDESCENDING_RE.test(vo);
    const isTwoWrong = TWO_WRONG_RE.test(action) || TWO_WRONG_RE.test(vo);
    const isCta = blk.directToCamera || Boolean(blk.onScreenText) || CTA_RE.test(labelUp);

    const voRoles = analyzePronounRoles(vo);
    const groupTone: BeatBystanderGroup['tone'] | undefined = voRoles.hasWe
      ? 'yellow'
      : voRoles.hasThey
        ? 'white'
        : undefined;
    const baseGroup: BeatBystanderGroup | undefined =
      blk.hasGroup && !blk.directToCamera
        ? {
            count: 3,
            state: hasGroupExit
              ? 'exit_frame'
              : hasGroupGlance
                ? 'glance_target'
                : hasGroupTurnAway
                  ? 'turn_away'
                  : 'listen',
            side: 'left',
            excludeTarget: true,
            ...(groupTone ? { tone: groupTone } : {}),
          }
        : undefined;

    // 1. Direct-to-camera / Q&A Loop CTA block
    if (isCta && blk.directToCamera) {
      result.push({
        say: vo,
        title: '',
        figures: [makeFigure('a', 'explain', 'center', 'confident', primaryGender)],
        prop: 'mic',
        targetDurationSec: targetTotal,
        directToCamera: true,
        ...(blk.onScreenText ? { onScreenText: blk.onScreenText } : {}),
        ...(blk.label ? { beatLabel: blk.label } : {}),
        loopEnding: isLast,
        hpcPhase: 'C',
        storyStage: 'result',
        lighting: 'warm_glow',
      });
      continue;
    }

    // 2. Hook opening block
    if (isFirst || /\bHOOK\b/i.test(labelUp)) {
      const hookTitle = buildHookHeadline(vo);
      const figA = makeFigure('a', 'arms_crossed', 'left', 'neutral', primaryGender);
      const figB = makeFigure(
        'b',
        hasCondescending ? 'point' : 'talk',
        'right',
        hasCondescending ? 'arrogant' : 'curious',
        secondaryGender,
      );
      result.push({
        say: vo,
        title: hookTitle,
        figures: blk.hasSide ? [figA, figB] : [figA],
        prop: hasCondescending ? 'warning' : 'question',
        ...(baseGroup ? { bystanderGroup: baseGroup } : {}),
        targetDurationSec: targetTotal,
        ...(blk.label ? { beatLabel: blk.label } : {}),
        hpcPhase: 'H',
        storyStage: 'problem',
        lighting: 'dramatic',
      });
      continue;
    }

    // 3. Mechanism block with two wrong reactions (quick cuts while group watches)
    if (isTwoWrong) {
      const sentences = splitSentencesKeepQuotes(vo);
      const subTexts: string[] = [];
      for (const s of sentences) {
        const splitPair = splitWrongReactionSentence(s);
        if (splitPair) {
          subTexts.push(splitPair[0], splitPair[1]);
        } else {
          subTexts.push(s);
        }
      }
      const chunks = subTexts.length > 0 ? subTexts : [vo];
      const durs = distributeDurationsExact(chunks, targetTotal, 0.85);
      chunks.forEach((chunk, ci) => {
        const isSnap = /\bsnap(?:ping)?\s+back\b|\bterug\s*snauw/i.test(chunk);
        const isLaugh = /\blaugh(?:ing)?\s+it\s+off\b|\blach(?:t|en)?\s+(?:het\s+)?weg/i.test(chunk);
        const isComposure = /\bcomposure\b|\bhand\s+over\b/i.test(chunk);
        let figA: BeatFigure;
        let figB: BeatFigure;
        let contrastTone: Beat['contrastTone'];
        let grpState: BeatBystanderGroup['state'] = 'listen';
        let beatProp: BeatProp;
        if (isSnap) {
          figA = makeFigure('a', 'argue', 'left', 'angry', primaryGender, 'angry_steam');
          figB = makeFigure('b', 'arms_crossed', 'right', 'arrogant', secondaryGender);
          contrastTone = 'wrong';
          beatProp = 'flame';
        } else if (isLaugh) {
          figA = makeFigure('a', 'shrug', 'left', 'anxious', primaryGender, 'sweat_drops');
          figB = makeFigure('b', 'smile', 'right', 'arrogant', secondaryGender);
          contrastTone = 'wrong';
          beatProp = 'mask';
        } else if (isComposure) {
          figA = makeFigure('a', 'slump_sad', 'left', 'ashamed', primaryGender);
          figB = makeFigure('b', 'brag_tall', 'right', 'arrogant', secondaryGender);
          grpState = 'listen';
          beatProp = 'scale';
        } else {
          figA = makeFigure('a', 'step_back', 'left', 'anxious', primaryGender);
          figB = makeFigure('b', 'point', 'right', 'arrogant', secondaryGender);
          grpState = 'turn_away';
          beatProp = 'crown';
        }
        result.push({
          say: chunk,
          title: '',
          figures: [figA, figB],
          prop: beatProp,
          ...(baseGroup ? { bystanderGroup: { ...baseGroup, state: grpState } } : {}),
          ...(contrastTone ? { contrastTone } : {}),
          targetDurationSec: durs[ci],
          ...(blk.label ? { beatLabel: blk.label } : {}),
          hpcPhase: 'P',
          storyStage: 'reaction',
          lighting: isSnap || isLaugh ? 'dramatic' : 'spotlight',
        });
      });
      continue;
    }

    // 4. Pause / steady eye contact block (no blink, no smile, quiet group)
    if (hasPause && (hasNoBlink || !blk.hasGroup)) {
      const sentences = splitSentencesKeepQuotes(vo);
      const chunks = sentences.length > 0 ? sentences : [vo];
      const durs = distributeDurationsExact(chunks, targetTotal, 1.2);
      chunks.forEach((chunk, ci) => {
        const isEyeLine = /\blook\s+(?:them\s+)?in\s+the\s+eye\b|\bstay\s+completely\s+calm\b|\baankijk|\boogcontact/i.test(chunk);
        const figA = makeFigure('a', 'arms_crossed', 'left', 'neutral', primaryGender);
        const figB = makeFigure('b', 'arms_crossed', 'right', 'tense', secondaryGender);
        result.push({
          say: chunk,
          title: '',
          figures: blk.hasSide ? [figA, figB] : [figA],
          prop: isEyeLine ? 'eye' : 'hourglass',
          ...(ci === 0 ? { pauseBefore: true } : {}),
          ...(hasNoBlink ? { noBlink: true } : {}),
          contrastTone: 'pause',
          camera: isEyeLine ? 'close_up_eyes' : 'normal',
          cameraFocus: 'a',
          targetDurationSec: durs[ci],
          ...(blk.label ? { beatLabel: blk.label } : {}),
          hpcPhase: 'P',
          storyStage: 'turning_point',
          lighting: 'spotlight',
        });
      });
      continue;
    }

    // 5. Response block (calm speech quote + uncomfortable side character + group glances at side)
    const sentences = splitSentencesKeepQuotes(vo);
    const expanded: Array<{ text: string; bubble?: BeatSpeechBubble; isPostQuote?: boolean }> = [];
    let sawQuote = false;
    for (const s of sentences) {
      const lq = splitLeadAndQuote(s);
      if (lq) {
        expanded.push({ text: lq.lead });
        expanded.push({
          text: lq.quote,
          bubble: {
            who: 'a',
            text: lq.cleanQuote,
            style: lq.cleanQuote.endsWith('?') ? 'question' : 'normal',
          },
        });
        sawQuote = true;
      } else {
        expanded.push({ text: s, isPostQuote: sawQuote });
      }
    }
    const items = expanded.length > 0 ? expanded : [{ text: vo }];
    const durs = distributeDurationsExact(items.map((x) => x.text), targetTotal, 0.8);

    items.forEach((item, ii) => {
      const isQuoteBeat = Boolean(item.bubble);
      const isPressureBeat = Boolean(item.isPostQuote) || hasUncomfortable;
      const figA = makeFigure(
        'a',
        isQuoteBeat ? 'explain' : 'arms_crossed',
        'left',
        'neutral',
        primaryGender,
      );
      const figB = makeFigure(
        'b',
        isQuoteBeat && hasUncomfortable
          ? 'step_back'
          : item.isPostQuote && hasUncomfortable
            ? 'cower_small'
            : hasCondescending
              ? 'point'
              : 'listen',
        'right',
        isQuoteBeat && hasUncomfortable
          ? 'anxious'
          : item.isPostQuote && hasUncomfortable
            ? 'ashamed'
            : hasCondescending
              ? 'arrogant'
              : 'tense',
        secondaryGender,
        isPressureBeat && (isQuoteBeat || item.isPostQuote) ? 'sweat_drops' : undefined,
      );
      const grpState: BeatBystanderGroup['state'] =
        baseGroup
          ? isQuoteBeat || item.isPostQuote
            ? hasGroupGlance
              ? 'glance_target'
              : baseGroup.state
            : 'listen'
          : 'listen';
      const responseProp: BeatProp = isQuoteBeat
        ? item.bubble?.style === 'question'
          ? 'question'
          : 'speech'
        : item.isPostQuote
          ? 'mirror'
          : 'speech';
      result.push({
        say: item.text,
        title: '',
        figures: blk.hasSide ? [figA, figB] : [figA],
        prop: responseProp,
        ...(item.bubble ? { speechBubbles: [item.bubble] } : {}),
        ...(isQuoteBeat && hasUncomfortable ? { targetReaction: 'flinch' as const } : {}),
        ...(baseGroup ? { bystanderGroup: { ...baseGroup, state: grpState } } : {}),
        ...(item.isPostQuote ? { contrastTone: 'right' as const } : {}),
        ...(blk.onScreenText && ii === items.length - 1 ? { onScreenText: blk.onScreenText } : {}),
        targetDurationSec: durs[ii],
        ...(blk.label ? { beatLabel: blk.label } : {}),
        hpcPhase: isLast || item.isPostQuote ? 'C' : 'P',
        storyStage: item.isPostQuote ? 'result' : 'new_behaviour',
        lighting: item.isPostQuote ? 'warm_glow' : 'dramatic',
        ...(isLast && ii === items.length - 1 ? { loopEnding: true } : {}),
      });
    });
  }

  return result;
}
