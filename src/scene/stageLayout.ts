import {
  defaultEmotionForPose,
  defaultHandsForPose,
  easeInOutCubic,
  easeOutBack,
  getPoseGeometry,
  interpolatePoseGeometry,
  PoseGeometry,
  poseShouldMirrorOnRight,
  sanitizeEmotion,
} from './poses';
import {
  findBeatAtFrame,
  MAX_SPEECH_BUBBLE_CHARS,
  sanitizeCamera,
  sanitizeFigureFx,
  sanitizeLighting,
  sanitizeProp,
  SceneTimeline,
  SLIDE_IN_FRAMES,
  stripOuterQuotes,
} from './timeline';
import {
  ALLOWED_SCENIC_ACTIONS,
  BarrierState,
  BeatCamera,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  CharacterAccessory,
  ContrastTone,
  FigureAt,
  FigureFx,
  FigureGender,
  HandShape,
  RoomSetting,
  SceneLighting,
  ScenicAction,
  SpeechBubbleStyle,
  VideoFormat,
} from './types';

const GIRL_CONTEXT_RE = /\b(meisje|meisjes|vrouw|vrouwen|dame|dames|vriendin|vriendinnen|girl|girls|woman|women|lady|ladies|girlfriend|girlfriends|she|her)\b/i;
const DATING_APPROACH_RE = /\b(approach\w*|aanspreken|afstappen|versieren|date|dating|crush|flirt\w*|verliefd\w*|in\s+love|liefde|love|liken|likes?\s+(?:you|her|him|someone|a\s+girl|me|each\s+other)|make\s+(?:her|someone|them|people)\s+like|get\s+someone\s+to\s+like|want\s+(?:her|someone)\s+to\s+like|if\s+(?:she|someone|they)\s+likes?|whether\s+(?:she|someone|they)\s+likes?|signs?\s+(?:she|someone)\s+likes?|leuk\s+vind\w*|vindt?\s+.*?\s*leuk|attract\w*|aantrekk\w*|romant\w*|relatie|relationship|win\s+her|get\s+the\s+girl|hartjes|knuffel\w*|omhelz\w*|hugs?|hugging|kiss\w*|kus\w*|zoen\w*)\b/i;

const POSE_TRANSITION_FRAMES = 10;

export const STAGE_ACCENT = '#F4E34A';
export const STAGE_BG_COLOR = '#07080c';
export const DEVIL_PURPLE = '#A855F7';

export const GRAIN_DOTS = Array.from({ length: 76 }, (_, i) => {
  const x = (i * 29 + 11) % 64;
  const y = (i * 43 + 7) % 64;
  const light = i % 2 === 0;
  return { x, y, light };
});

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function easeOutQuint(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 5);
}

export function titleOvershootScale(localFrame: number, isFirstBeat = false): { scale: number; opacity: number } {
  if (isFirstBeat) {
    // Beat 0 hook title MUST appear at full 1.0 opacity on frame 0 (zero fade-in).
    if (localFrame <= 8) {
      const t = easeOutCubic(localFrame / 8);
      return { scale: 1.03 - t * 0.03, opacity: 1 };
    }
    return { scale: 1, opacity: 1 };
  }
  if (localFrame < 1) {
    return { scale: 0.84, opacity: 0.35 };
  }
  if (localFrame <= 10) {
    const t = easeOutCubic((localFrame - 1) / 9);
    return { scale: 0.84 + t * (1.045 - 0.84), opacity: 0.35 + t * 0.65 };
  }
  if (localFrame <= 16) {
    const t = easeOutCubic((localFrame - 10) / 6);
    return { scale: 1.045 - t * 0.045, opacity: 1 };
  }
  return { scale: 1, opacity: 1 };
}

export function getSlotX(at: FigureAt, width: number, isVertical: boolean): number {
  if (isVertical) {
    if (at === 'left') return width * 0.27;
    if (at === 'right') return width * 0.73;
    return width * 0.5;
  }
  if (at === 'left') return width * 0.26;
  if (at === 'right') return width * 0.74;
  return width * 0.5;
}

export function wrapTitleLines(title: string, maxCharsPerLine: number): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxCharsPerLine) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

export function quadBezierLength(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
): number {
  let len = 0;
  let px = x1;
  let py = y1;
  const steps = 16;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x1 + 2 * mt * t * cx + t * t * x2;
    const y = mt * mt * y1 + 2 * mt * t * cy + t * t * y2;
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return Math.max(1, len);
}

const DIALOGUE_PREFIX_RE =
  /^\s*(you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|baas|they|them|boss|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab])|speaker\s*([ab])|her|him|someone|partner)\s*:\s*(.+)$/i;
const INLINE_ATTR_QUOTE_RE =
  /\b(you\s+(?:[a-z]{2,18}\s+)?(?:say|ask|think|tell(?:\s+(?:them|him|her|yourself))?)|(?:their|her|his|someone'?s|the\s+other\s+person'?s|the\s+rival'?s|the\s+listener'?s|the\s+partner'?s|your)\s+brain\s+(?:asks?|answers?|thinks?|says?|replies?)|and\s+think|smile\s+and\s+say|(?:she|her\s+friend|the\s+girl|the\s+woman|girl|woman|they|someone|somebody|the\s+other\s+person|(?:your|the)\s+(?:partner|listener|rival))\s+(?:smiles?\s+and\s+|laughs?\s+and\s+)?(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|replied|answers?|tells?|whispers?|adds?|thinks?|wonders?|assumes?|said|asked|thought)|he\s+(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|answers?|whispers?|thinks?)|hij\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht)|(?:zij|ze|het\s+meisje|de\s+vrouw|de\s+ander|iemand)\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)|(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)\s+(?:zij|ze|het\s+meisje|de\s+vrouw|hij|de\s+ander|iemand)|jij\s+(?:zegt|vraagt|denkt)|(?:[a-z]{2,18}\s+){0,2}(?:say|says|said|ask|asks|asked|reply|replies|replied|answer|answers|answered|tell(?:\s+(?:them|him|her|yourself))?|whisper|whispers|whispered|add|adds|added|think|thinks|thought|zeg|zegt|zei|vraag|vraagt|vroeg|antwoord|antwoordt|antwoordde|fluister|fluistert|fluisterde|denk|denkt|dacht))\s*[:,]?\s*(?:["“”]([^"“”]{2,})["“”]|['‘]((?:(?!['’](?![a-zA-Z])).){2,}?)['’](?=[\s.,!?;:)\]]|$))/i;
const FEMALE_ATTR_SUBJ_RE =
  /\b(their\s+brain|her\s+brain|her\s+friend|she|her|they|someone|somebody|other\s+person|rival|partner|listener|girl|woman|zij|ze|haar|meisje|vrouw|vriendin|de\s+ander|iemand)\b/i;
const OTHER_PERSON_THOUGHT_RE =
  /\b(someone|somebody|she|her\s+brain|they|their\s+brain|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|people|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|are\s+|was\s+|were\s+|may\s+|might\s+|regularly\s+|probably\s+|secretly\s+|quietly\s+)?(deciding|decides?|thinks?|thinking|thought|wonders?|wondering|assumes?|assuming|assumed|feels?|feeling|felt|notices?|noticed|believes?|expects?|denkt|denk|dacht|twijfelt|vraagt\s+zich\s+af|besluit|vindt|voelt)\b([^.!?]*)/i;
const OTHER_PERSON_SPEECH_RE =
  /\b(someone|somebody|she|they|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|was\s+)?(asks?|asking|asked|says?|saying|said|tells?|telling|replies|replied|whispers?|calls?|complains?|mentions?|answers?|vraagt|zegt|roept|antwoordt|fluistert)\b([^.!?]*)/i;
const FULL_QUOTE_RE =
  /^\s*["“”]([^"“”]{2,})["“”]\s*[.!?]?\s*$/;
const PROTAGONIST_LABELS = new Set(['you', 'me', 'zelf', 'protagonist', 'hoofdpersoon', 'viewer', 'ik', 'jij', 'je']);

function trimBubbleSnippet(raw: string, isQuestion = false): string {
  let txt = String(raw || '').replace(/^[\s,:"“”'—-]+|[\s"“”]+$/g, '').trim();
  txt = txt.replace(/^(?:that|whether|if|about|how|to|of|dat)\s+/i, '').trim();
  const words = txt.split(/\s+/).filter(Boolean);
  if (words.length === 0) return isQuestion ? '?' : '...';
  const kept: string[] = [];
  for (const w of words.slice(0, 4)) {
    const cand = [...kept, w].join(' ');
    if (cand.length <= 23) {
      kept.push(w);
    } else {
      break;
    }
  }
  if (kept.length === 0) {
    kept.push(words[0].slice(0, 23));
  }
  let out = kept.join(' ').replace(/[,;:-]+$/, '');
  if (isQuestion && !out.endsWith('?')) {
    out = out.replace(/[.!]+$/, '') + '?';
  }
  return out.slice(0, 26);
}

export interface DialogueInfo {
  who: 'a' | 'b';
  text: string;
  label: string;
  isFullDialogue: boolean;
  kind: 'speech' | 'thought';
}

export function detectDialogueInfo(
  beat: { say?: string; figures?: BeatFigure[]; speechBubbles?: { who: 'a' | 'b'; text: string; style?: string }[] } | null,
): DialogueInfo | null {
  if (!beat) return null;
  const rawSay = (beat.say ?? '').trim();
  if (!rawSay) return null;
  const figs = beat.figures ?? [];
  const figA = figs.find((f) => f.who !== 'b');
  const figB = figs.find((f) => f.who === 'b');
  const hasB = Boolean(figB);

  const mPref = DIALOGUE_PREFIX_RE.exec(rawSay);
  if (mPref) {
    const label = mPref[1].trim();
    const low = label.toLowerCase();
    const abTok = (mPref[2] || mPref[3] || mPref[4] || mPref[5] || '').toLowerCase();
    const text = stripOuterQuotes(mPref[6]);
    let who: 'a' | 'b' = 'a';
    if (abTok === 'a' || PROTAGONIST_LABELS.has(low)) {
      who = 'a';
    } else if (
      abTok === 'b' ||
      ['zij', 'ze', 'vrouw', 'vriendin', 'vriend', 'ander', 'baas', 'she', 'her', 'woman', 'girl', 'friend', 'other', 'they', 'them', 'boss', 'someone', 'partner'].includes(low)
    ) {
      who = 'b';
    } else if (['hij', 'he', 'man', 'guy'].includes(low)) {
      const bIsGirl = figB?.gender === 'girl';
      const aPassive = Boolean(figA && ['idle', 'listen', 'step_back', 'arms_crossed'].includes(figA.pose));
      const bActive = Boolean(figB && ['talk', 'explain', 'point', 'shout', 'argue', 'whisper', 'gossip_whisper'].includes(figB.pose));
      who = hasB && !bIsGirl && aPassive && bActive ? 'b' : 'a';
    } else {
      who = hasB ? 'b' : 'a';
    }
    return { who, text, label, isFullDialogue: true, kind: 'speech' };
  }

  const mQuote = FULL_QUOTE_RE.exec(rawSay);
  if (mQuote) {
    const text = mQuote[1].trim();
    const firstBubble = (beat.speechBubbles ?? []).find((sb) => sb.style !== 'check');
    const bubbleSpeaker = firstBubble?.who;
    const poseA = figA?.pose;
    const poseB = figB?.pose;
    let who: 'a' | 'b' = 'a';
    if (bubbleSpeaker === 'a' || bubbleSpeaker === 'b') {
      who = bubbleSpeaker === 'b' && hasB ? 'b' : 'a';
    } else if (
      hasB &&
      poseA &&
      ['idle', 'listen', 'step_back', 'arms_crossed', 'sit_think', 'cower_small'].includes(poseA) &&
      poseB &&
      ['talk', 'explain', 'point', 'shout', 'argue', 'whisper', 'gossip_whisper'].includes(poseB)
    ) {
      who = 'b';
    } else if (poseA === 'talk' || poseA === 'shout' || poseA === 'argue' || poseA === 'whisper') {
      who = 'a';
    } else {
      who = figA ? 'a' : hasB ? 'b' : 'a';
    }
    return {
      who,
      text,
      label: '',
      isFullDialogue: true,
      kind: firstBubble?.style === 'thought' ? 'thought' : 'speech',
    };
  }

  const mInline = INLINE_ATTR_QUOTE_RE.exec(rawSay);
  if (mInline) {
    const attr = mInline[1].toLowerCase().trim();
    const text = (mInline[2] || mInline[3] || '').trim();
    const isBrain = /\bbrain\b/.test(attr);
    const isThought = isBrain || /\b(think|thinks|thought|wonder|wonders|assume|assumes|denkt|dacht)\b/.test(attr);
    let who: 'a' | 'b' = 'a';
    if (
      FEMALE_ATTR_SUBJ_RE.test(attr) ||
      attr.includes('his brain') ||
      (isBrain && /\bwhy am i helping\b/i.test(text))
    ) {
      who = 'b';
    } else if (attr.startsWith('he ') || attr.startsWith('hij ') || /\b(?:zei|vroeg|dacht)\s+hij\b/.test(attr)) {
      const bIsGirl = figB?.gender === 'girl';
      who = bIsGirl || !hasB ? 'a' : 'b';
    }
    return {
      who,
      text,
      label: attr,
      isFullDialogue: false,
      kind: isThought ? 'thought' : 'speech',
    };
  }

  const mOtherSpeech = OTHER_PERSON_SPEECH_RE.exec(rawSay);
  if (mOtherSpeech) {
    const subj = mOtherSpeech[1].trim();
    const verb = mOtherSpeech[2].toLowerCase().trim();
    const tail = mOtherSpeech[3] || '';
    const snippet = trimBubbleSnippet(tail, verb.startsWith('ask') || verb.startsWith('vraagt'));
    if (snippet) {
      return { who: 'b', text: snippet, label: subj, isFullDialogue: false, kind: 'speech' };
    }
  }

  const mOtherThought = OTHER_PERSON_THOUGHT_RE.exec(rawSay);
  if (mOtherThought) {
    const subj = mOtherThought[1].trim();
    const verb = mOtherThought[2].toLowerCase().trim();
    const isFeelWithRetreat =
      /^(?:feels?|feeling|felt|voelt)$/.test(verb) &&
      /\b(?:pull(?:s|ed|ing)?\s+away|step(?:s|ped|ping)?\s+back|walk(?:s|ed|ing)?\s+away|turn(?:s|ed|ing)?\s+away|trekt?\s+weg|loopt?\s+weg|stapt?\s+terug|draait?\s+weg|deinst?\s+terug)\b/i.test(rawSay);
    if (!isFeelWithRetreat) {
      const tail = mOtherThought[3] || '';
      const isQ =
        verb.startsWith('decid') ||
        verb.startsWith('wonder') ||
        verb.startsWith('twijfel') ||
        verb.startsWith('vraagt') ||
        tail.toLowerCase().includes('whether') ||
        rawSay.includes('?');
      const snippet = trimBubbleSnippet(tail, isQ);
      return { who: 'b', text: snippet, label: subj, isFullDialogue: false, kind: 'thought' };
    }
  }

  return null;
}

export function wrapBubbleLines(text: string, maxChars = 24, maxLines = 3): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur = `${cur} ${w}`;
    else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  const consumed = lines.reduce((s, l) => s + l.split(' ').length, 0);
  if (consumed < words.length && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:]+$/, '')}…`;
  }
  return lines.slice(0, maxLines);
}

export interface ComputedBubble {
  who: 'a' | 'b';
  style: SpeechBubbleStyle;
  lines: string[];
  fontSize: number;
  lineHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
  tailTipX: number;
  tailTipY: number;
  tailBaseLeft: number;
  tailBaseRight: number;
  scale: number;
  opacity: number;
}

export interface ComputedFigure {
  fig: BeatFigure;
  accessory: CharacterAccessory;
  emotion: BeatEmotion;
  fx?: FigureFx;
  x: number;
  y: number;
  scale: number;
  facing: 1 | -1;
  partnerBiasX: number;
  slideOffset: number;
  opacity: number;
  isTalking: boolean;
  eyesClosed: boolean;
  leftHand: HandShape;
  rightHand: HandShape;
  geo: PoseGeometry;
  isMain: boolean;
  gender: FigureGender;
}

export interface ComputedInteractionEffect {
  kind: 'impact_ring' | 'kiss_heart';
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface ComputedArrow {
  visible: boolean;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  strokeWidth: number;
  pathLen: number;
  progress: number;
  hx1: number;
  hy1: number;
  hx2: number;
  hy2: number;
  headOpacity: number;
}

export interface ComputedProp {
  kind: Exclude<BeatProp, 'none'>;
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface ComputedScenicProp {
  kind:
    | 'door_closed'
    | 'door_open'
    | 'stairs'
    | 'bench'
    | 'table_group'
    | 'trash_bin'
    | 'phone_glow'
    | 'puppet_strings'
    | 'pedestal'
    | 'gossip_arcs'
    | 'clock_giant';
  x: number;
  y: number;
  scale: number;
  facing: 1 | -1;
  progress: number;
  localFrame?: number;
  /** Optional target anchor for puppet strings or phone glow */
  targetX?: number;
  targetY?: number;
}

export interface ComputedTopicArc {
  kind: BeatProp;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  /** 0..1 position along curve */
  progress: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  direction: 1 | -1;
}

export interface ComputedPickupFlight {
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  progress: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  lit: number;
  morphToQuestion: number;
}

export interface ComputedStageFrame {
  width: number;
  height: number;
  isVertical: boolean;
  beatIndex: number;
  localFrame: number;
  floorY: number;
  lighting: SceneLighting;
  camera: BeatCamera;
  cameraZoom: number;
  cameraFocusX: number;
  cameraFocusY: number;
  cameraShakeX: number;
  cameraShakeY: number;
  barrier: BarrierState;
  barrierProgress: number;
  contrastTone: ContrastTone;
  roomSetting: RoomSetting;
  scenicProp: ComputedScenicProp | null;
  figures: ComputedFigure[];
  arrow: ComputedArrow | null;
  prop: ComputedProp | null;
  bubble: ComputedBubble | null;
  bubbles: ComputedBubble[];
  interactionEffect: ComputedInteractionEffect | null;
  topicArcs: ComputedTopicArc[];
  pickupFlight: ComputedPickupFlight | null;
  titleLines: string[];
  titleFontSize: number;
  titleLineHeight: number;
  titleCenterY: number;
  titleAnim: { scale: number; opacity: number };
}

export function ensureInteractivePartner(rawFigures: BeatFigure[]): BeatFigure[] {
  if (rawFigures.length !== 1) return rawFigures;
  const f0 = rawFigures[0];
  const partnerAt: FigureAt = f0.at === 'right' ? 'left' : 'right';
  const mainAt: FigureAt = f0.at === 'right' ? 'right' : 'left';
  const makeMain = (): BeatFigure => ({ ...f0, at: mainAt });
  switch (f0.pose) {
    case 'punch':
    case 'walk_and_punch':
      return [makeMain(), { who: 'b', pose: 'fall_shock', at: partnerAt, emotion: 'shocked' }];
    case 'hug':
      return [makeMain(), { who: 'b', pose: 'hug', at: partnerAt, emotion: 'happy' }];
    case 'kiss':
      return [makeMain(), { who: 'b', pose: 'kiss', at: partnerAt, emotion: 'in_love' }];
    case 'argue':
      return [makeMain(), { who: 'b', pose: 'argue', at: partnerAt, emotion: 'angry' }];
    case 'whisper':
      return [makeMain(), { who: 'b', pose: 'listen', at: partnerAt, emotion: 'curious' }];
    case 'pull_strings':
      return [makeMain(), { who: 'b', pose: 'cower_small', at: partnerAt, emotion: 'anxious', scale: 0.76 }];
    case 'gossip_whisper':
      return [makeMain(), { who: 'b', pose: 'turn_away', at: partnerAt, emotion: 'sad' }];
    case 'door_slam':
      return [makeMain(), { who: 'b', pose: 'step_back', at: partnerAt, emotion: 'shocked' }];
    case 'devil_scare':
      return [makeMain(), { who: 'b', pose: 'fall_shock', at: partnerAt, emotion: 'shocked' }];
    case 'devil_threat':
      return [makeMain(), { who: 'b', pose: 'cower_small', at: partnerAt, emotion: 'anxious', scale: 0.82 }];
    case 'devil_taunt':
      return [makeMain(), { who: 'b', pose: 'scared', at: partnerAt, emotion: 'anxious' }];
    default:
      return rawFigures;
  }
}

export function computeStageFrame(
  format: VideoFormat,
  timeline: SceneTimeline,
  frame: number,
): ComputedStageFrame {
  const isVertical = format === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  const active = findBeatAtFrame(timeline, frame);
  const beat = active?.item.beat ?? null;
  const localFrame = active?.localFrame ?? 0;

  const timelineSecondaryGender: FigureGender | undefined = (() => {
    for (const item of timeline.items) {
      for (const f of item.beat.figures ?? []) {
        if (f.who === 'b' && (f.gender === 'boy' || f.gender === 'girl')) {
          return f.gender;
        }
      }
    }
    return undefined;
  })();

  const isManual = Boolean(beat?.manualOverride);
  const dlg = detectDialogueInfo(beat);
  let rawFigures = isManual ? (beat?.figures ?? []) : ensureInteractivePartner(beat?.figures ?? []);
  if (!isManual && dlg?.who === 'b' && !rawFigures.some((f) => f.who === 'b') && rawFigures.length > 0) {
    rawFigures = [
      { ...rawFigures[0], at: 'left' },
      {
        who: 'b',
        pose: dlg.kind === 'thought' ? 'think' : 'talk',
        at: 'right',
        emotion: dlg.kind === 'thought' ? 'curious' : 'confident',
        ...(timelineSecondaryGender ? { gender: timelineSecondaryGender } : {}),
      },
    ];
  }
  const sameAt = rawFigures.length === 2 && rawFigures[0].at === rawFigures[1].at;

  const activeBeatIndex = active?.item.index ?? 0;
  const isFirstBeat = activeBeatIndex === 0;
  const slideProgress = isFirstBeat ? 1 : easeInOutCubic(Math.min(1, localFrame / SLIDE_IN_FRAMES));
  // Keep every scene crisp & readable — zero dark fade-in on frame 0, smooth settle after
  const figOpacity = isFirstBeat ? 1 : 0.88 + slideProgress * 0.12;
  const rawCamera: BeatCamera = sanitizeCamera(beat?.camera);

  const isPair = rawFigures.length === 2;
  const posesSet = new Set(rawFigures.map((f) => f.pose));
  const isHugPair = isPair && rawFigures[0].pose === 'hug' && rawFigures[1].pose === 'hug';
  const isKissPair = isPair && rawFigures[0].pose === 'kiss' && rawFigures[1].pose === 'kiss';
  const isWhisperPair = isPair && posesSet.has('whisper');
  const isApproachPair = isPair && posesSet.has('walk_toward') && !isHugPair && !isKissPair;
  const isWalkPunchPair = isPair && posesSet.has('walk_and_punch');
  const isPunchPair = isPair && (posesSet.has('punch') || isWalkPunchPair);
  const isArguePair = isPair && (posesSet.has('argue') || posesSet.has('shout'));
  const hasShoutFx = rawFigures.some((f) => f.pose === 'shout' || f.fx === 'dragon_shout');
  const hasDoorSlam = posesSet.has('door_slam');
  const hasOpenDoor = posesSet.has('open_door');
  const hasClimbStairs = posesSet.has('climb_stairs');
  const hasSitThink = posesSet.has('sit_think');
  const hasLitterTrash = posesSet.has('litter_trash');
  const hasScrollPhone = posesSet.has('scroll_phone');
  const hasPullStrings = posesSet.has('pull_strings');
  const hasBragTall = posesSet.has('brag_tall');
  const hasGossipWhisper = posesSet.has('gossip_whisper');

  const rawScenic = beat?.scenicAction;
  const requestedScenic: ScenicAction =
    typeof rawScenic === 'string' && (ALLOWED_SCENIC_ACTIONS as readonly string[]).includes(rawScenic)
      ? (rawScenic as ScenicAction)
      : 'none';
  const isTableGroupScene = requestedScenic === 'table_group';
  const isPedestalScene = requestedScenic === 'pedestal' || hasBragTall;
  const hasAnyScenicScene =
    requestedScenic !== 'none' ||
    hasDoorSlam ||
    hasOpenDoor ||
    hasClimbStairs ||
    hasSitThink ||
    hasLitterTrash ||
    hasScrollPhone ||
    hasPullStrings ||
    hasBragTall ||
    hasGossipWhisper;
  const camera: BeatCamera =
    hasAnyScenicScene && (rawCamera === 'overhead' || rawCamera === 'close_up_eyes') ? 'normal' : rawCamera;

  const approachProgress = easeOutCubic(Math.min(1, localFrame / 38));
  const punchPhase = isWalkPunchPair ? Math.max(0, localFrame - 26) : localFrame % 42;
  const punchImpact = isPunchPair && (isWalkPunchPair ? localFrame >= 36 && localFrame <= 49 : punchPhase >= 14 && punchPhase <= 26)
    ? Math.max(0, 1 - (isWalkPunchPair ? (localFrame - 36) / 13 : (punchPhase - 14) / 12))
    : 0;
  const doorSlamImpact = hasDoorSlam && localFrame >= 13 && localFrame <= 24
    ? Math.max(0, 1 - (localFrame - 13) / 11)
    : 0;

  const beatDurationFrames = active?.item.durationFrames ?? 60;
  const beatRatio = Math.max(0, Math.min(1, localFrame / Math.max(1, beatDurationFrames)));
  const prevBeatItemForCam = activeBeatIndex > 0 ? timeline.items[activeBeatIndex - 1] : null;
  const prevBeatForCam = prevBeatItemForCam?.beat ?? null;
  const prevFigCount = prevBeatForCam?.figures?.length ?? 0;
  const isNewPersonOrIdea =
    !isFirstBeat &&
    ((prevFigCount < 2 && rawFigures.length >= 2) ||
      Boolean(prevBeatForCam?.sectionCard) ||
      (Boolean(requestedScenic !== 'none') && requestedScenic !== (prevBeatForCam?.scenicAction ?? 'none')));
  const isRevealOrKeyWord =
    hasDoorSlam ||
    isPunchPair ||
    hasShoutFx ||
    posesSet.has('devil_scare') ||
    posesSet.has('devil_threat') ||
    posesSet.has('fall_shock') ||
    beat?.prop === 'exclamation' ||
    beat?.prop === 'lightning' ||
    beat?.prop === 'warning' ||
    beat?.prop === 'lightbulb' ||
    beat?.prop === 'key' ||
    beat?.prop === 'check' ||
    Boolean(beat?.captionFocus && beat?.contrastTone === 'right');
  const isTenseOrPersonal =
    rawFigures.some((f) => {
      const e = f.emotion ?? 'neutral';
      return (
        e === 'tense' ||
        e === 'anxious' ||
        e === 'sad' ||
        e === 'ashamed' ||
        e === 'in_love' ||
        e === 'overwhelmed' ||
        f.pose === 'whisper' ||
        f.pose === 'scared' ||
        f.pose === 'sit_think' ||
        f.pose === 'wear_mask'
      );
    }) ||
    beat?.prop === 'heart' ||
    beat?.prop === 'broken_heart' ||
    Boolean(beat?.speechBubbles?.some((sb) => sb.style === 'thought'));

  // Smooth virtual camera choreography:
  // - Calm S-curve easing (easeInOutCubic) eliminates jarring velocity snaps between beats
  // - New person or idea enters -> smooth wide establish gliding in gently
  // - Key word / reveal -> fluid S-curve push-in (no harsh frame-0 slam) with soft hold settle
  // - Tense / personal line -> slow breathing push-in
  // - Otherwise -> gentle organic drift (calm, fluid, never hurried)
  const smoothRatio = easeInOutCubic(beatRatio);
  const camPattern = activeBeatIndex % 6;
  let cameraZoom = 1.0 + smoothRatio * (isVertical ? 0.085 : 0.165);
  if (isNewPersonOrIdea) {
    const settleT = easeInOutCubic(Math.min(1, localFrame / (isVertical ? 34 : 28)));
    cameraZoom = isVertical
      ? 0.88 + settleT * 0.11 + smoothRatio * 0.035
      : 0.85 + settleT * 0.15 + smoothRatio * 0.04;
  } else if (isRevealOrKeyWord) {
    const punchStart = hasDoorSlam ? 10 : isWalkPunchPair ? 26 : isVertical ? 2 : 0;
    const punchFrames = isVertical ? 11 : 10;
    const punchInT = easeInOutCubic(Math.max(0, Math.min(1, (localFrame - punchStart) / punchFrames)));
    const holdDecay =
      localFrame > punchStart + 26
        ? easeInOutCubic(Math.min(1, (localFrame - punchStart - 26) / 30))
        : 0;
    cameraZoom = isVertical
      ? 1.0 + punchInT * 0.2 - holdDecay * 0.06
      : 1.0 + punchInT * 0.26 - holdDecay * 0.07;
  } else if (isTenseOrPersonal) {
    cameraZoom = 1.0 + smoothRatio * (isVertical ? 0.095 : 0.15);
  } else if (!isVertical) {
    if (camPattern === 0) {
      cameraZoom = 1.0 + smoothRatio * 0.165;
    } else if (camPattern === 1) {
      cameraZoom = 1.15 - smoothRatio * 0.14;
    } else if (camPattern === 2) {
      cameraZoom = 1.02 + Math.sin(beatRatio * Math.PI) * 0.125;
    } else if (camPattern === 3) {
      cameraZoom = 0.96 + smoothRatio * 0.15;
    } else if (camPattern === 4) {
      cameraZoom = 1.13 - Math.sin(beatRatio * Math.PI) * 0.095;
    } else {
      cameraZoom = 1.0 + smoothRatio * 0.13 + Math.sin(beatRatio * Math.PI) * 0.03;
    }
  } else {
    if (camPattern === 0) {
      cameraZoom = 1.0 + smoothRatio * 0.085;
    } else if (camPattern === 1) {
      cameraZoom = 1.10 - smoothRatio * 0.09;
    } else if (camPattern === 2) {
      cameraZoom = 1.02 + Math.sin(beatRatio * Math.PI) * 0.085;
    } else if (camPattern === 3) {
      cameraZoom = 0.97 + smoothRatio * 0.105;
    } else if (camPattern === 4) {
      cameraZoom = 1.09 - Math.sin(beatRatio * Math.PI) * 0.075;
    } else {
      cameraZoom = 1.01 + smoothRatio * 0.095;
    }
  }

  if (camera === 'close_up_eyes') {
    cameraZoom = 2.48 + easeInOutCubic(Math.min(1, localFrame / 28)) * 0.36;
  } else if (camera === 'wide') {
    cameraZoom = 0.78 + smoothRatio * (isVertical ? 0.075 : 0.11);
  } else if (camera === 'low_angle') {
    cameraZoom = (isVertical ? 1.11 : 1.14) + smoothRatio * (isVertical ? 0.075 : 0.10);
  } else if (camera === 'overhead') {
    cameraZoom = 1.0 + smoothRatio * (isVertical ? 0.065 : 0.10);
  }

  const devilScareImpact =
    posesSet.has('devil_scare') && localFrame >= 6 && localFrame <= 20
      ? Math.max(0, 1 - (localFrame - 6) / 14)
      : posesSet.has('devil_threat') && localFrame >= 8 && localFrame <= 18
        ? Math.max(0, 1 - (localFrame - 8) / 10) * 0.55
        : 0;
  const shoutShake = hasShoutFx ? Math.sin(localFrame * 1.9) * (isVertical ? 3.5 : 5.5) : 0;
  const impactMag = Math.max(punchImpact, doorSlamImpact * 0.85, devilScareImpact * 0.78);
  const cameraShakeX =
    impactMag > 0.05 ? Math.sin(localFrame * 2.8) * impactMag * (isVertical ? 14 : 18) : shoutShake;
  const cameraShakeY =
    impactMag > 0.05 ? Math.cos(localFrame * 3.1) * impactMag * (isVertical ? 9 : 11) : shoutShake * 0.45;

  const figures: ComputedFigure[] = rawFigures.map((fig, idx) => {
    let fx = getSlotX(fig.at, width, isVertical);
    if (sameAt) {
      fx += idx === 0 ? (isVertical ? -155 : -195) : (isVertical ? 155 : 195);
    }
    const isLeftSide = isPair
      ? (sameAt ? idx === 0 : fig.at === 'left' || (fig.at === 'center' && idx === 0))
      : false;
    const isRightSide = isPair && !isLeftSide;

    let fy = isVertical ? 1310 : 825;

    // Context-accurate physical spacing so characters truly meet during hug/kiss/walk/punch/argue/stairs
    if (isHugPair) {
      const targetOffset = isVertical ? 94 : 84;
      const startX = fx;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = startX + (endX - startX) * easeOutCubic(Math.min(1, localFrame / 28));
    } else if (isKissPair) {
      const targetOffset = isVertical ? 104 : 92;
      const startX = fx;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = startX + (endX - startX) * easeOutCubic(Math.min(1, localFrame / 30));
    } else if (isWhisperPair) {
      const targetOffset = isVertical ? 116 : 112;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = fx + (endX - fx) * easeOutCubic(Math.min(1, localFrame / 24));
    } else if (isApproachPair) {
      const targetOffset = isVertical ? 148 : 162;
      const startX = fx;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = startX + (endX - startX) * approachProgress;
    } else if (isWalkPunchPair) {
      const targetOffset = isVertical ? 136 : 146;
      const isAttacker = fig.pose === 'walk_and_punch';
      if (isAttacker) {
        const startX = isLeftSide ? width * 0.16 : width * 0.84;
        const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
        const walkT = easeOutCubic(Math.min(1, localFrame / 26));
        fx = startX + (endX - startX) * walkT;
      } else {
        const baseX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
        fx = baseX + (isLeftSide ? -1 : 1) * punchImpact * (isVertical ? 48 : 58);
      }
    } else if (isPunchPair) {
      const targetOffset = isVertical ? 138 : 148;
      const baseX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      const stepIn = easeOutCubic(Math.min(1, localFrame / 16));
      fx = fx + (baseX - fx) * stepIn;
      if (fig.pose !== 'punch' && punchImpact > 0) {
        const pushDir = isLeftSide ? -1 : 1;
        fx += pushDir * punchImpact * (isVertical ? 32 : 38);
      }
    } else if (isArguePair) {
      const targetOffset = isVertical ? 275 : 290;
      const baseX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = isFirstBeat ? baseX : fx + (baseX - fx) * easeOutCubic(Math.min(1, localFrame / 18));
      if (!isVertical) {
        fx += (isLeftSide ? 1 : -1) * Math.sin(localFrame * 0.25) * 18;
      }
    } else if (fig.pose === 'climb_stairs') {
      const climbT = Math.min(1, localFrame / Math.max(36, beatDurationFrames * 0.85));
      const startX = isVertical ? width * 0.28 : width * 0.25;
      const endX = isVertical ? width * 0.62 : width * 0.68;
      const rise = isVertical ? 210 : 205;
      fx = startX + (endX - startX) * climbT;
      fy -= rise * climbT;
    } else if (fig.pose === 'door_slam' || fig.pose === 'open_door') {
      fx = isVertical ? width * 0.36 : width * 0.40;
    } else if (hasDoorSlam || hasOpenDoor) {
      fx = isVertical ? width * 0.83 : width * 0.76;
    } else if (isTableGroupScene && fig.who === 'a') {
      fx = isVertical ? width * 0.24 : width * 0.28;
    } else if (hasLitterTrash && rawFigures.length === 1) {
      fx = isVertical ? width * 0.30 : width * 0.34;
    } else if (isPedestalScene && fig.pose === 'brag_tall') {
      fy -= isVertical ? 112 : 94;
    } else if (!isVertical && !hasAnyScenicScene && !isHugPair && !isKissPair && !isWhisperPair) {
      // Livelier widescreen horizontal stage travel so 16:9 characters use the wider stage dynamically
      const moveDir = isPair ? (isLeftSide ? 1 : -1) : (fig.at === 'right' ? -1 : 1);
      if (fig.pose === 'walk_toward') {
        fx += moveDir * easeInOutCubic(beatRatio) * 64;
      } else if (fig.pose === 'walk_away') {
        fx -= moveDir * easeInOutCubic(beatRatio) * 64;
      } else if (
        fig.pose === 'explain' ||
        fig.pose === 'talk' ||
        fig.pose === 'point' ||
        fig.pose === 'lean_in' ||
        fig.pose === 'celebrate' ||
        fig.pose === 'clap' ||
        fig.pose === 'stop_hand' ||
        fig.pose === 'shield_pose'
      ) {
        fx += moveDir * Math.sin(beatRatio * Math.PI) * (isPair ? 18 : 26);
      } else if (fig.pose === 'step_back') {
        fx -= moveDir * easeOutCubic(Math.min(1, localFrame / 16)) * 28;
      }
    }

    const emotionRaw = sanitizeEmotion(fig.emotion) ?? defaultEmotionForPose(fig.pose);
    // Every script line gets visible action + subtle reaction from the partner
    const partnerSpeakingOrActive =
      isPair &&
      rawFigures.some(
        (other) =>
          other !== fig &&
          (other.pose === 'talk' ||
            other.pose === 'shout' ||
            other.pose === 'explain' ||
            other.pose === 'argue' ||
            other.pose === 'point' ||
            (dlg && dlg.who === other.who)),
      );
    const effectivePose =
      fig.pose === 'idle' && partnerSpeakingOrActive ? 'listen' : fig.pose;
    const prevBeatItem = activeBeatIndex > 0 ? timeline.items[activeBeatIndex - 1] : null;
    const prevFig = prevBeatItem?.beat.figures.find((pf) => pf.who === fig.who) ?? null;

    // Confidence-driven posture scale: confident characters grow & straighten, unsure shrink slightly
    const confidenceTarget = (pose: string, emo: string): number => {
      if (
        pose === 'brag_tall' ||
        pose === 'celebrate' ||
        pose === 'salute' ||
        emo === 'confident' ||
        emo === 'arrogant' ||
        emo === 'happy'
      ) {
        return 1.055;
      }
      if (
        pose === 'cower_small' ||
        pose === 'scared' ||
        pose === 'slump_sad' ||
        emo === 'anxious' ||
        emo === 'ashamed' ||
        emo === 'sad' ||
        emo === 'overwhelmed'
      ) {
        return 0.92;
      }
      return 1.0;
    };
    const prevConf = prevFig
      ? confidenceTarget(prevFig.pose, sanitizeEmotion(prevFig.emotion) ?? defaultEmotionForPose(prevFig.pose))
      : confidenceTarget(effectivePose, emotionRaw);
    const currConf = confidenceTarget(effectivePose, emotionRaw);
    const confT = isFirstBeat ? 1 : easeInOutCubic(Math.min(1, localFrame / 18));
    const confScale = prevConf + (currConf - prevConf) * confT;

    // Smooth continuity: carry X position & scale gently from previous beat when character persists
    if (
      !isFirstBeat &&
      prevFig &&
      !isHugPair &&
      !isKissPair &&
      !isWalkPunchPair &&
      effectivePose !== 'climb_stairs' &&
      !hasDoorSlam &&
      !hasOpenDoor
    ) {
      const prevSlotX = getSlotX(prevFig.at, width, isVertical);
      const carryT = easeInOutCubic(Math.min(1, localFrame / 14));
      fx = prevSlotX + (fx - prevSlotX) * carryT;
    }

    const baseScale = isVertical ? 1.62 : 1.32;
    let sizeMult = typeof fig.scale === 'number' && Number.isFinite(fig.scale) ? fig.scale : 1;
    if (isTableGroupScene && fig.who === 'a') {
      sizeMult = Math.max(sizeMult, 1.48);
    } else if (hasPullStrings && fig.pose === 'pull_strings') {
      sizeMult = Math.max(sizeMult, 1.24);
    } else if (hasPullStrings && fig.pose !== 'pull_strings') {
      sizeMult = Math.min(sizeMult, 0.78);
    }
    const overheadMult = camera === 'overhead' ? 0.96 : 1;
    const scale = baseScale * sizeMult * overheadMult * confScale;
    const facing: 1 | -1 =
      (hasDoorSlam || hasOpenDoor) && fig.pose !== 'door_slam' && fig.pose !== 'open_door'
        ? -1
        : fig.pose === 'door_slam' || fig.pose === 'open_door'
          ? 1
          : isRightSide && poseShouldMirrorOnRight(effectivePose)
            ? -1
            : 1;
    const partnerBiasX =
      rawFigures.length === 2
        ? facing === -1
          ? 4.0
          : isLeftSide
            ? 4.0
            : isRightSide
              ? -4.0
              : 0
        : 0;
    const slideDir = isLeftSide ? -1 : 1;
    const slideOffset =
      isFirstBeat || isHugPair || isKissPair || isApproachPair || isWalkPunchPair || fig.pose === 'climb_stairs'
        ? 0
        : (1 - slideProgress) * (isVertical ? 38 : 74) * slideDir;
    const actionEnergy = isVertical ? 1 : 1.45;
    const rawGeo = getPoseGeometry(effectivePose, localFrame, actionEnergy);
    let geo = rawGeo;
    if (!isFirstBeat && prevFig && prevBeatItem && localFrame < POSE_TRANSITION_FRAMES) {
      const prevGeo = getPoseGeometry(prevFig.pose, prevBeatItem.durationFrames, actionEnergy);
      geo = interpolatePoseGeometry(prevGeo, rawGeo, localFrame / POSE_TRANSITION_FRAMES);
    }
    const defaultHands = defaultHandsForPose(effectivePose);
    const leftHand: HandShape = geo.leftHand ?? defaultHands.leftHand;
    const rightHand: HandShape = geo.rightHand ?? defaultHands.rightHand;
    const emotion = emotionRaw;
    const rawFxKind = sanitizeFigureFx(fig.fx);
    const beatLightingEarly = sanitizeLighting(beat?.lighting);
    const isDevilPose =
      effectivePose === 'devil_scare' || effectivePose === 'devil_taunt' || effectivePose === 'devil_threat';
    const accessory: CharacterAccessory =
      fig.accessory ?? (fig.who === 'a' && (beatLightingEarly === 'horror' || isDevilPose) ? 'devil' : 'plain');
    const smoothSlide = !isFirstBeat && prevFig ? 0 : slideOffset;
    // Viewer / protagonist ('a') is ALWAYS yellow (#F4E34A); others ('b') ALWAYS white (#FFFFFF)
    const isMain = fig.who === 'a';
    const beatSay = beat?.say ?? '';
    const isGirlContext = GIRL_CONTEXT_RE.test(beatSay) || DATING_APPROACH_RE.test(beatSay);
    const gender: FigureGender =
      fig.gender ??
      (fig.who === 'b'
        ? (timelineSecondaryGender ?? (isGirlContext ? 'girl' : 'neutral'))
        : isGirlContext
          ? 'boy'
          : 'neutral');

    const speakingWhoSet = new Set<'a' | 'b'>();
    const thinkingWhoSet = new Set<'a' | 'b'>();
    if (!isManual && dlg) {
      if (dlg.kind === 'thought') thinkingWhoSet.add(dlg.who);
      else speakingWhoSet.add(dlg.who);
    }
    for (const sb of beat?.speechBubbles ?? []) {
      if (!sb || sb.style === 'check') continue;
      if (sb.style === 'thought') thinkingWhoSet.add(sb.who);
      else speakingWhoSet.add(sb.who);
    }
    const isThinking = thinkingWhoSet.has(fig.who) && !speakingWhoSet.has(fig.who);
    const isTalking = isThinking
      ? false
      : speakingWhoSet.size > 0
        ? speakingWhoSet.has(fig.who)
        : Boolean(geo.forceTalking && (fig.pose === 'talk' || fig.pose === 'shout' || fig.pose === 'argue'));
    const fxKind =
      (isThinking || (speakingWhoSet.size > 0 && !speakingWhoSet.has(fig.who))) &&
      (rawFxKind === 'sound_waves' || rawFxKind === 'dragon_shout')
        ? undefined
        : rawFxKind;

    return {
      fig: effectivePose === fig.pose ? fig : { ...fig, pose: effectivePose },
      accessory,
      emotion,
      ...(fxKind ? { fx: fxKind } : {}),
      x: fx,
      y: fy,
      scale,
      facing,
      partnerBiasX,
      slideOffset: smoothSlide,
      opacity: figOpacity,
      isTalking,
      eyesClosed: Boolean(geo.eyesClosed),
      leftHand,
      rightHand,
      geo,
      isMain,
      gender,
    };
  });

  // Camera focal point: smoothly pan toward active speaker while strictly clamping
  // so heads, active objects, and bottom captions are NEVER cut off!
  let cameraFocusX = width * 0.5;
  let cameraFocusY = height * 0.5;
  if (camera === 'close_up_eyes' && figures.length > 0) {
    const focusWho = beat?.cameraFocus;
    const target = focusWho && focusWho !== 'center'
      ? figures.find((f) => f.fig.who === focusWho) ?? figures[0]
      : figures[0];
    cameraFocusX = target.x;
    cameraFocusY = target.y - 268 * target.scale;
  } else if (camera === 'overhead' && figures.length > 0) {
    cameraFocusX = width * 0.5;
    cameraFocusY = isVertical ? 1050 : 590;
  } else if (figures.length > 0) {
    const activeSpeaker = (() => {
      if (beat?.cameraFocus && beat.cameraFocus !== 'center') {
        return figures.find((f) => f.fig.who === beat.cameraFocus) ?? figures[0];
      }
      if (dlg) {
        return figures.find((f) => f.fig.who === dlg.who) ?? figures[0];
      }
      const talker = figures.find((f) => f.isTalking || f.fig.pose === 'point' || f.fig.pose === 'door_slam' || f.fig.pose === 'punch');
      if (talker) return talker;
      return figures.length === 1 ? figures[0] : null;
    })();
    const desiredPanX = activeSpeaker
      ? width * 0.5 + (activeSpeaker.x - width * 0.5) * (!isVertical ? 0.45 : isPair ? 0.34 : 0.25)
      : width * 0.5;
    const prevCamX = prevBeatForCam?.figures?.length === 1
      ? getSlotX(prevBeatForCam.figures[0].at, width, isVertical)
      : width * 0.5;
    const startPanX = width * 0.5 + (prevCamX - width * 0.5) * (!isVertical ? 0.32 : 0.2);
    const panT = isFirstBeat ? 1 : easeInOutCubic(Math.min(1, localFrame / 30));
    const rawFocusX = startPanX + (desiredPanX - startPanX) * panT;

    // Gentle upward vertical pan during push-in/punch-in to keep faces hero-centered above captions
    const zoomBiasY = cameraZoom > 1.04
      ? -Math.min(isVertical ? 88 : 54, (cameraZoom - 1.0) * (isVertical ? 320 : 190))
      : 0;
    const rawFocusY = height * 0.5 + zoomBiasY;

    // Safe viewport clamping: ensure head top, feet, and sides stay visible at current cameraZoom
    const halfViewW = (width * 0.5) / Math.max(0.7, cameraZoom);
    const halfViewH = (height * 0.5) / Math.max(0.7, cameraZoom);
    const minFigX = Math.min(...figures.map((f) => f.x - 100 * f.scale));
    const maxFigX = Math.max(...figures.map((f) => f.x + 100 * f.scale));
    const minHeadY = Math.min(...figures.map((f) => f.y - 318 * f.scale));
    const maxFootY = Math.max(...figures.map((f) => f.y + (isVertical ? 260 : 150)));
    const safeMinFocusX = Math.max(0 + halfViewW * 0.65, maxFigX - halfViewW + 70);
    const safeMaxFocusX = Math.min(width - halfViewW * 0.65, minFigX + halfViewW - 70);
    if (safeMinFocusX <= safeMaxFocusX) {
      cameraFocusX = Math.max(safeMinFocusX, Math.min(safeMaxFocusX, rawFocusX));
    } else {
      cameraFocusX = (minFigX + maxFigX) * 0.5;
    }
    const safeMinFocusY = minHeadY + halfViewH - (isVertical ? 220 : 140);
    const safeMaxFocusY = maxFootY - halfViewH + (isVertical ? 140 : 90);
    if (safeMaxFocusY <= safeMinFocusY) {
      cameraFocusY = Math.max(safeMaxFocusY, Math.min(safeMinFocusY, rawFocusY));
    } else {
      cameraFocusY = Math.min(height * 0.5, Math.max(height * 0.42, rawFocusY));
    }
  }

  const baseFloorY = isVertical ? 1316 : 830;
  let scenicProp: ComputedScenicProp | null = null;
  if (isTableGroupScene) {
    scenicProp = {
      kind: 'table_group',
      x: isVertical ? width * 0.67 : width * 0.64,
      y: baseFloorY,
      scale: isVertical ? 1.18 : 1.08,
      facing: 1,
      progress: 1,
      localFrame,
    };
  } else if (requestedScenic === 'trash_bin' || hasLitterTrash) {
    const thrower = figures.find((f) => f.fig.pose === 'litter_trash') ?? figures[0];
    scenicProp = {
      kind: 'trash_bin',
      x: isVertical ? width * 0.72 : width * 0.66,
      y: baseFloorY,
      scale: isVertical ? 1.3 : 1.15,
      facing: 1,
      progress: 1,
      localFrame,
      targetX: thrower ? thrower.x + thrower.facing * 95 * thrower.scale : width * 0.36,
      targetY: thrower ? thrower.y - 165 * thrower.scale : baseFloorY - 260,
    };
  } else if (requestedScenic === 'puppet_strings' || hasPullStrings) {
    const puppeteer = figures.find((f) => f.fig.pose === 'pull_strings') ?? figures[0];
    const puppet = figures.find((f) => f !== puppeteer);
    scenicProp = {
      kind: 'puppet_strings',
      x: puppeteer ? puppeteer.x : width * 0.28,
      y: puppeteer ? puppeteer.y - 242 * puppeteer.scale : baseFloorY - 480,
      scale: 1,
      facing: puppeteer ? puppeteer.facing : 1,
      progress: 1,
      localFrame,
      targetX: puppet ? puppet.x : width * 0.72,
      targetY: puppet ? puppet.y - 210 * puppet.scale : baseFloorY - 300,
    };
  } else if (requestedScenic === 'phone_glow' || hasScrollPhone) {
    const scroller = figures.find((f) => f.fig.pose === 'scroll_phone') ?? figures[0];
    scenicProp = {
      kind: 'phone_glow',
      x: scroller ? scroller.x + scroller.facing * 59 * scroller.scale : width * 0.5,
      y: scroller ? scroller.y - 183 * scroller.scale : baseFloorY - 285,
      scale: scroller ? scroller.scale : 1.4,
      facing: scroller ? scroller.facing : 1,
      progress: 1,
      localFrame,
    };
  } else if (isPedestalScene) {
    const bragger = figures.find((f) => f.fig.pose === 'brag_tall') ?? figures[0];
    scenicProp = {
      kind: 'pedestal',
      x: bragger ? bragger.x : width * 0.5,
      y: baseFloorY,
      scale: isVertical ? 1.18 : 1.0,
      facing: 1,
      progress: 1,
      localFrame,
    };
  } else if (requestedScenic === 'gossip_arcs' || hasGossipWhisper) {
    const gossiper = figures.find((f) => f.fig.pose === 'gossip_whisper') ?? figures[0];
    const target = figures.find((f) => f !== gossiper);
    scenicProp = {
      kind: 'gossip_arcs',
      x: gossiper ? gossiper.x + gossiper.facing * 72 * gossiper.scale : width * 0.35,
      y: gossiper ? gossiper.y - 246 * gossiper.scale : baseFloorY - 380,
      scale: isVertical ? 1.1 : 0.96,
      facing: gossiper ? gossiper.facing : 1,
      progress: 1,
      localFrame,
      targetX: target ? target.x : width * 0.72,
      targetY: target ? target.y - 245 * target.scale : baseFloorY - 380,
    };
  } else if (requestedScenic === 'clock_giant') {
    scenicProp = {
      kind: 'clock_giant',
      x: isVertical ? width * 0.5 : width * 0.66,
      y: isVertical ? baseFloorY - 620 : baseFloorY - 430,
      scale: isVertical ? 1.25 : 1.05,
      facing: 1,
      progress: 1,
      localFrame,
    };
  } else if (hasDoorSlam) {
    scenicProp = {
      kind: 'door_closed',
      x: isVertical ? width * 0.60 : width * 0.56,
      y: baseFloorY,
      scale: isVertical ? 1.55 : 1.25,
      facing: 1,
      progress: easeOutCubic(Math.min(1, localFrame / 16)),
      localFrame,
    };
  } else if (hasOpenDoor) {
    scenicProp = {
      kind: 'door_open',
      x: isVertical ? width * 0.60 : width * 0.56,
      y: baseFloorY,
      scale: isVertical ? 1.55 : 1.25,
      facing: 1,
      progress: easeOutCubic(Math.min(1, localFrame / 22)),
      localFrame,
    };
  } else if (hasClimbStairs) {
    scenicProp = {
      kind: 'stairs',
      x: isVertical ? width * 0.24 : width * 0.3,
      y: baseFloorY,
      scale: isVertical ? 1.1 : 0.96,
      facing: 1,
      progress: 1,
      localFrame,
    };
  } else if (hasSitThink) {
    const sitter = figures.find((f) => f.fig.pose === 'sit_think') ?? figures[0];
    scenicProp = {
      kind: 'bench',
      x: sitter ? sitter.x : width * 0.5,
      y: baseFloorY,
      scale: isVertical ? 1.5 : 1.25,
      facing: 1,
      progress: 1,
      localFrame,
    };
  }

  let interactionEffect: ComputedInteractionEffect | null = null;
  if (isKissPair && localFrame > 20) {
    const t = Math.min(1, (localFrame - 20) / 14);
    const bob = Math.sin(localFrame * 0.14) * 6;
    interactionEffect = {
      kind: 'kiss_heart',
      x: width * 0.5,
      y: (isVertical ? 765 : 378) - t * 24 + bob,
      scale: (isVertical ? 0.85 : 0.90) * (0.75 + 0.25 * easeOutCubic(t)),
      opacity: easeOutCubic(t),
    };
  } else if (isPunchPair && punchImpact > 0.08) {
    const attackerIsLeft = rawFigures[0].pose === 'punch' || rawFigures[0].pose === 'walk_and_punch';
    interactionEffect = {
      kind: 'impact_ring',
      x: width * 0.5 + (attackerIsLeft ? 44 : -44),
      y: isWalkPunchPair ? (isVertical ? 930 : 515) : (isVertical ? 995 : 570),
      scale: (isVertical ? 1.18 : 1.22) * (0.55 + (1 - punchImpact) * 0.95),
      opacity: punchImpact * 0.95,
    };
  } else if (hasDoorSlam && doorSlamImpact > 0.08) {
    interactionEffect = {
      kind: 'impact_ring',
      x: isVertical ? width * 0.60 : width * 0.56,
      y: isVertical ? 1040 : 600,
      scale: (isVertical ? 1.0 : 1.08) * (0.65 + (1 - doorSlamImpact) * 0.8),
      opacity: doorSlamImpact * 0.85,
    };
  }

  let arrow: ComputedArrow | null = null;
  if (beat?.arrow && figures.length > 0) {
    const fromPos = figures.find((p) => p.fig.who === beat.arrow?.from) ?? figures[0];
    const toPos = figures.find((p) => p.fig.who === beat.arrow?.to) ?? figures[figures.length - 1];
    const arrowYOffset = isVertical ? -555 : -455;
    const progress = easeOutCubic((localFrame - 4) / 16);
    const strokeWidth = isVertical ? 10 : 9;

    if (fromPos && toPos && fromPos !== toPos) {
      const dir = toPos.x >= fromPos.x ? 1 : -1;
      const x1 = fromPos.x + dir * (isVertical ? 14 : 18);
      const y1 = fromPos.y + arrowYOffset;
      const x2 = toPos.x - dir * (isVertical ? 14 : 18);
      const y2 = toPos.y + arrowYOffset;
      const cx = (x1 + x2) / 2;
      const arcLift = isVertical ? 140 : 120;
      const cy = Math.min(y1, y2) - arcLift;
      const angle = Math.atan2(y2 - cy, x2 - cx);
      const pathLen = quadBezierLength(x1, y1, cx, cy, x2, y2);
      const headLen = isVertical ? 30 : 26;

      arrow = {
        visible: localFrame >= 5,
        x1,
        y1,
        cx,
        cy,
        x2,
        y2,
        strokeWidth,
        pathLen,
        progress,
        hx1: x2 - headLen * Math.cos(angle - Math.PI / 6),
        hy1: y2 - headLen * Math.sin(angle - Math.PI / 6),
        hx2: x2 - headLen * Math.cos(angle + Math.PI / 6),
        hy2: y2 - headLen * Math.sin(angle + Math.PI / 6),
        headOpacity: progress > 0.78 ? Math.min(1, (progress - 0.78) / 0.22) : 0,
      };
    } else if (fromPos) {
      const x1 = fromPos.x - 105;
      const y1 = fromPos.y + arrowYOffset - 125;
      const x2 = fromPos.x - 12;
      const y2 = fromPos.y + arrowYOffset + 10;
      const cx = fromPos.x - 20;
      const cy = y1 - 35;
      const angle = Math.atan2(y2 - cy, x2 - cx);
      const pathLen = quadBezierLength(x1, y1, cx, cy, x2, y2);
      const headLen = isVertical ? 28 : 24;

      arrow = {
        visible: localFrame >= 5,
        x1,
        y1,
        cx,
        cy,
        x2,
        y2,
        strokeWidth,
        pathLen,
        progress,
        hx1: x2 - headLen * Math.cos(angle - Math.PI / 6),
        hy1: y2 - headLen * Math.sin(angle - Math.PI / 6),
        hx2: x2 - headLen * Math.cos(angle + Math.PI / 6),
        hy2: y2 - headLen * Math.sin(angle + Math.PI / 6),
        headOpacity: progress > 0.78 ? Math.min(1, (progress - 0.78) / 0.22) : 0,
      };
    }
  }

  let prop: ComputedProp | null = null;
  const cleanProp = sanitizeProp(beat?.prop);
  if (cleanProp !== 'none' && figures.length > 0) {
    const pop = titleOvershootScale(isFirstBeat ? localFrame : Math.max(0, localFrame - 2), isFirstBeat);
    const floatY = Math.sin(localFrame * 0.12) * 5;
    let px = width * 0.5;
    let py = isVertical ? 655 : 370;

    if (figures.length === 1) {
      const f0 = figures[0];
      if (f0.fig.at === 'left') {
        px = f0.x + (isVertical ? 280 : 295);
        py = isVertical ? 745 : 405;
      } else if (f0.fig.at === 'right') {
        px = f0.x - (isVertical ? 280 : 295);
        py = isVertical ? 745 : 405;
      } else {
        px = f0.x + (isVertical ? 245 : 265);
        py = isVertical ? 705 : 385;
      }
    }

    const baseScale = isVertical ? 1.68 : 1.42;
    prop = {
      kind: cleanProp,
      x: px,
      y: py + floatY,
      scale: baseScale * pop.scale,
      opacity: isFirstBeat ? 1 : localFrame < 2 ? 0 : pop.opacity,
    };
  }

  const titleLines = beat?.title ? wrapTitleLines(beat.title, isVertical ? 13 : 22) : [];
  const longestLen = titleLines.reduce((m, l) => Math.max(m, l.length), 0);
  const baseFontSize = isVertical ? 96 : 82;
  const maxWidthSafe = width * 0.84;
  const titleFontSize =
    longestLen > 10
      ? Math.max(54, Math.min(baseFontSize, Math.floor(maxWidthSafe / (longestLen * 0.62))))
      : baseFontSize;
  const titleLineHeight = Math.round(titleFontSize * 1.13);
  const titleAnim = titleOvershootScale(localFrame, isFirstBeat);
  const titleCenterY = isVertical ? 340 : 190;
  const floorY = isVertical ? 1316 : 830;

  // Support explicit multi-bubbles (clashing shouts, question bubble, check mark) or legacy single dialogue bubble
  const rawBubbles =
    Array.isArray(beat?.speechBubbles) && beat.speechBubbles.length > 0
      ? beat.speechBubbles
      : !isManual && dlg
        ? [{ who: dlg.who, text: dlg.text.slice(0, MAX_SPEECH_BUBBLE_CHARS), style: (dlg.kind === 'thought' ? 'thought' : 'normal') as SpeechBubbleStyle }]
        : [];

  const bubbles: ComputedBubble[] = [];
  if (rawBubbles.length > 0 && camera !== 'close_up_eyes') {
    const popScale = isFirstBeat ? 1 : Math.max(0.01, easeOutBack(Math.min(1, localFrame / 14), 1.3));
    const pop = { scale: popScale, opacity: isFirstBeat ? 1 : Math.min(1, localFrame / 8) };
    const isClash = rawBubbles.length >= 2;
    rawBubbles.slice(0, 2).forEach((sb, bi) => {
      const speakerFp = figures.find((f) => f.fig.who === sb.who) ?? figures[bi] ?? figures[0];
      if (!speakerFp) return;
      const style: SpeechBubbleStyle = sb.style ?? 'normal';
      const maxChars = isClash ? (isVertical ? 14 : 18) : (isVertical ? 20 : 26);
      const lines = wrapBubbleLines(sb.text, maxChars, isClash ? 2 : 3);
      if (lines.length === 0) return;

      const floatY = Math.sin(localFrame * (style === 'shout' ? 0.45 : 0.14) + bi * 1.7) * (style === 'shout' ? 4 : 3);
      const fontSize = style === 'check' || style === 'question'
        ? (isVertical ? 54 : 44)
        : isClash
          ? (isVertical ? 36 : 30)
          : (isVertical ? 40 : 32);
      const lineHeight = Math.round(fontSize * 1.22);
      const padX =
        style === 'thought'
          ? (isVertical ? 42 : 36)
          : isClash
            ? (isVertical ? 26 : 22)
            : (isVertical ? 34 : 28);
      const padY =
        style === 'thought'
          ? (isVertical ? 26 : 22)
          : isClash
            ? (isVertical ? 18 : 14)
            : (isVertical ? 22 : 18);
      const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
      const bw = Math.min(
        isClash ? Math.round(width * 0.44) : Math.round(width * 0.7),
        Math.max(style === 'check' || style === 'question' ? 140 : (style === 'thought' ? 210 : 190), Math.round(longest * fontSize * 0.58 + padX * 2)),
      );
      const bh = lineHeight * lines.length + padY * 2;
      const headTopY =
        camera === 'overhead'
          ? (isVertical ? 1050 : 590) - 96 * speakerFp.scale
          : speakerFp.y - 299 * speakerFp.scale;
      const tailH = style === 'thought' ? 52 : 28;
      // Stagger colliding bubbles slightly vertically for crisp visual tension
      const staggerY = isClash ? (bi === 0 ? -36 : 22) : 0;
      const bottom = headTopY - tailH - (isVertical ? 22 : 18) + floatY + staggerY;
      const top = Math.max(titleCenterY + titleLineHeight + 12, bottom - bh);
      let cx = speakerFp.x;
      if (isClash) {
        cx = bi === 0 ? Math.min(speakerFp.x + 28, width * 0.28) : Math.max(speakerFp.x - 28, width * 0.72);
      } else if (speakerFp.fig.at === 'left') {
        cx += 65;
      } else if (speakerFp.fig.at === 'right') {
        cx -= 65;
      }
      const marginX = 36;
      const left = Math.max(marginX, Math.min(width - marginX - bw, cx - bw / 2));
      const right = left + bw;
      const tailTipX = Math.max(left + 32, Math.min(right - 32, speakerFp.x));
      const tailTipY = Math.max(
        top + bh + (style === 'thought' ? 32 : 12),
        headTopY - (style === 'thought' ? (isVertical ? 12 : 10) : (isVertical ? 8 : 6)) + floatY,
      );
      bubbles.push({
        who: sb.who,
        style,
        lines,
        fontSize,
        lineHeight,
        left,
        top,
        width: bw,
        height: bh,
        tailTipX,
        tailTipY,
        tailBaseLeft: Math.max(left + 22, tailTipX - 18),
        tailBaseRight: Math.min(right - 22, tailTipX + 18),
        scale: pop.scale,
        opacity: isFirstBeat ? 1 : pop.opacity,
      });
    });
  }
  const bubble = bubbles[0] ?? null;

  const lighting: SceneLighting = sanitizeLighting(beat?.lighting);
  const barrier: BarrierState = beat?.barrier ?? 'none';
  const prevBarrier: BarrierState =
    activeBeatIndex > 0 ? (timeline.items[activeBeatIndex - 1]?.beat.barrier ?? 'none') : 'none';
  const beatRatioForBarrier = easeOutCubic(Math.min(1, localFrame / Math.max(24, beatDurationFrames * 0.85)));
  const barrierProgress =
    barrier === 'growing'
      ? prevBarrier === 'growing'
        ? 0.44 + 0.34 * beatRatioForBarrier
        : 0.16 + 0.26 * beatRatioForBarrier
      : barrier === 'breaking'
        ? prevBarrier === 'breaking'
          ? 0.52 + 0.46 * Math.min(1, localFrame / Math.max(24, beatDurationFrames * 0.85))
          : 0.14 + 0.38 * Math.min(1, localFrame / Math.max(24, beatDurationFrames * 0.85))
        : barrier === 'cracking'
          ? prevBarrier === 'cracking'
            ? 0.55 + 0.45 * beatRatioForBarrier
            : 0.25 + 0.45 * beatRatioForBarrier
          : 1;
  const contrastTone: ContrastTone = beat?.contrastTone ?? 'none';
  const roomSetting: RoomSetting = beat?.roomSetting ?? 'none';

  // Flowing topic arcs: staggered luxury topic icons curving high between speaker and listener (never overlapping faces!)
  const topicArcs: ComputedTopicArc[] = [];
  if (
    figures.length === 2 &&
    camera !== 'close_up_eyes' &&
    camera !== 'overhead' &&
    !isHugPair &&
    !isKissPair &&
    !isPunchPair &&
    !hasDoorSlam &&
    !hasOpenDoor
  ) {
    const primaryKind: BeatProp =
      prop?.kind && prop.kind !== 'none'
        ? prop.kind
        : prevBeatForCam?.prop && prevBeatForCam.prop !== 'none'
          ? sanitizeProp(prevBeatForCam.prop)
          : 'lightbulb';
    if (primaryKind !== 'none' && primaryKind !== 'like' && primaryKind !== 'subscribe') {
      const speakerFp =
        (beat?.arrow
          ? figures.find((f) => f.fig.who === beat.arrow?.from)
          : dlg
            ? figures.find((f) => f.fig.who === dlg.who)
            : figures.find((f) => f.isTalking)) ?? figures[0];
      const listenerFp = figures.find((f) => f !== speakerFp) ?? figures[1];
      const direction: 1 | -1 = listenerFp.x >= speakerFp.x ? 1 : -1;
      const topClearY = Math.min(
        speakerFp.y - 325 * speakerFp.scale,
        listenerFp.y - 325 * listenerFp.scale,
      );
      const startX = speakerFp.x + direction * 46 * speakerFp.scale;
      const startY = topClearY + (isVertical ? 12 : 10);
      const endX = listenerFp.x - direction * 46 * listenerFp.scale;
      const endY = topClearY + (isVertical ? 16 : 12);
      const ctrlX = (startX + endX) * 0.5;
      const arcPeakLift = isVertical ? 175 : 135;
      const ctrlY = Math.max(titleCenterY + titleLineHeight + 56, topClearY - arcPeakLift);

      const secondKind: BeatProp =
        prevBeatForCam?.prop && prevBeatForCam.prop !== 'none' && prevBeatForCam.prop !== primaryKind
          ? sanitizeProp(prevBeatForCam.prop)
          : primaryKind === 'heart'
            ? 'star'
            : primaryKind === 'question'
              ? 'lightbulb'
              : 'speech';
      const kinds: BeatProp[] =
        secondKind !== 'none' && secondKind !== 'like' && secondKind !== 'subscribe'
          ? [primaryKind, secondKind]
          : [primaryKind];

      kinds.forEach((kind, idx) => {
        const delay = idx * 10 + 5;
        const travelDur = Math.max(26, Math.min(48, beatDurationFrames * 0.68));
        const rawT = (localFrame - delay) / travelDur;
        if (rawT >= 0 && rawT <= 1.08) {
          const t = easeInOutCubic(Math.min(1, rawT));
          const u = 1 - t;
          const x = u * u * startX + 2 * u * t * ctrlX + t * t * endX;
          const y = u * u * startY + 2 * u * t * ctrlY + t * t * endY;
          const popIn = easeOutBack(Math.min(1, rawT / 0.18), 1.2);
          const fadeOut = rawT > 0.86 ? Math.max(0, 1 - (rawT - 0.86) / 0.22) : 1;
          topicArcs.push({
            kind,
            startX,
            startY,
            ctrlX,
            ctrlY,
            endX,
            endY,
            progress: t,
            x,
            y,
            scale: (isVertical ? 0.52 : 0.44) * (idx === 0 ? 1 : 0.82) * popIn,
            opacity: Math.min(1, rawT / 0.12) * fadeOut * (idx === 0 ? 0.96 : 0.78),
            direction,
          });
        }
      });
    }
  }

  // Listener pickup flight: a detail lights up, leaves speaker's bubble, flies in an arc,
  // and turns into the listener's next question mark above their head
  let pickupFlight: ComputedPickupFlight | null = null;
  if (
    figures.length === 2 &&
    camera !== 'close_up_eyes' &&
    camera !== 'overhead' &&
    bubbles.length > 0
  ) {
    const srcBubble = bubbles[0];
    const speakerFp = figures.find((f) => f.fig.who === srcBubble.who) ?? figures[0];
    const listenerFp = figures.find((f) => f !== speakerFp);
    if (listenerFp) {
      const flightStartFrame = Math.min(18, Math.floor(beatDurationFrames * 0.3));
      const flightDur = Math.max(24, Math.min(38, beatDurationFrames * 0.52));
      const rawT = (localFrame - flightStartFrame) / flightDur;
      if (rawT >= 0 && rawT <= 1.25) {
        const t = easeInOutCubic(Math.min(1, rawT));
        const startX = srcBubble.left + srcBubble.width * (listenerFp.x >= speakerFp.x ? 0.86 : 0.14);
        const startY = srcBubble.top + srcBubble.height * 0.35;
        const endX = listenerFp.x;
        const endY = listenerFp.y - 340 * listenerFp.scale;
        const ctrlX = (startX + endX) * 0.5;
        const ctrlY = Math.max(
          titleCenterY + titleLineHeight + 48,
          Math.min(startY, endY) - (isVertical ? 140 : 105),
        );
        const u = 1 - t;
        const x = u * u * startX + 2 * u * t * ctrlX + t * t * endX;
        const y = u * u * startY + 2 * u * t * ctrlY + t * t * endY;
        const fadeOut = rawT > 0.98 ? Math.max(0, 1 - (rawT - 0.98) / 0.27) : 1;
        pickupFlight = {
          startX,
          startY,
          ctrlX,
          ctrlY,
          endX,
          endY,
          progress: t,
          x,
          y,
          scale: (isVertical ? 0.96 : 0.84) * easeOutBack(Math.min(1, rawT / 0.2), 1.3),
          opacity: Math.min(1, rawT / 0.12) * fadeOut,
          lit: Math.sin(Math.min(1, rawT) * Math.PI) * 0.85 + 0.15,
          morphToQuestion: Math.max(0, Math.min(1, (t - 0.58) / 0.32)),
        };
      }
    }
  }

  return {
    width,
    height,
    isVertical,
    beatIndex: active?.item.index ?? 0,
    localFrame,
    floorY,
    lighting,
    camera,
    cameraZoom,
    cameraFocusX,
    cameraFocusY,
    cameraShakeX,
    cameraShakeY,
    barrier,
    barrierProgress,
    contrastTone,
    roomSetting,
    scenicProp,
    figures,
    arrow,
    prop: bubbles.length > 0 || camera === 'close_up_eyes' ? null : prop,
    bubble,
    bubbles,
    interactionEffect,
    topicArcs,
    pickupFlight,
    titleLines,
    titleFontSize,
    titleLineHeight,
    titleCenterY,
    titleAnim,
  };
}
