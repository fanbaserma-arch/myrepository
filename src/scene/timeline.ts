import { defaultEmotionForPose, sanitizeEmotion, sanitizePose } from './poses';
import {
  ALLOWED_PROPS,
  Beat,
  BeatArrow,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  FigureAt,
  FigureWho,
  PoseName,
  VideoTempo,
} from './types';

export const FPS = 30;
export const SLIDE_IN_FRAMES = 12;

export function sanitizeProp(prop: unknown): BeatProp {
  if (typeof prop === 'string' && (ALLOWED_PROPS as readonly string[]).includes(prop)) {
    return prop as BeatProp;
  }
  return 'none';
}

export function normalizeBeatTitle(raw: string): string {
  const words = raw
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 4);
  return words.join(' ');
}

const STOPWORDS = new Set([
  // Nederlands
  'de', 'het', 'een', 'en', 'of', 'maar', 'want', 'dus', 'dat', 'die', 'dit', 'deze',
  'ik', 'jij', 'je', 'jou', 'jouw', 'u', 'hij', 'hem', 'zijn', 'zij', 'ze', 'haar',
  'wij', 'we', 'ons', 'jullie', 'hun', 'hen', 'men', 'iets', 'niets', 'alles',
  'in', 'op', 'aan', 'uit', 'bij', 'met', 'voor', 'naar', 'van', 'om', 'over', 'door',
  'te', 'tot', 'als', 'dan', 'toen', 'wanneer', 'omdat', 'zodat', 'terwijl', 'hoewel',
  'is', 'was', 'ben', 'bent', 'zijn', 'waren', 'wordt', 'werd', 'worden', 'heeft',
  'heb', 'hebt', 'had', 'kan', 'kunt', 'kon', 'mag', 'moet', 'moest', 'wil', 'wilt',
  'zou', 'zullen', 'zal', 'gaat', 'ging', 'gaan', 'komt', 'kwam', 'komen', 'doet',
  'deed', 'doen', 'laat', 'liet', 'laten', 'ziet', 'zag', 'zien', 'denkt', 'dacht',
  'ook', 'nog', 'wel', 'niet', 'geen', 'al', 'alleen', 'erg', 'heel', 'hele', 'zeer',
  'meer', 'minder', 'veel', 'weinig', 'vaak', 'soms', 'altijd', 'nooit', 'nu', 'hier',
  'daar', 'waar', 'hoe', 'wat', 'wie', 'welke', 'zich', 'zelf', 'elkaar', 'zoals',
  'gewoon', 'eigenlijk', 'plots', 'ineens', 'meteen', 'direct', 'misschien', 'echter',
  // Engels
  'the', 'a', 'an', 'and', 'or', 'but', 'so', 'that', 'this', 'these', 'those',
  'i', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'we', 'they', 'them', 'their',
  'it', 'its', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'from', 'by', 'as', 'into',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'just',
  'not', 'no', 'very', 'more', 'most', 'only', 'even', 'then', 'when', 'where', 'how',
  'what', 'who', 'which', 'about', 'after', 'before', 'because', 'while', 'than',
]);

const TWO_PERSON_RE = /\b(zij|ze|haar|hij|hem|vrouw|vrouwen|man|mannen|meisje|vriend|vriendin|vriendinnen|ander|anderen|mensen|iedereen|iemand|elkaar|samen|she|her|he|him|woman|women|girl|man|men|friend|friends|people|someone|everyone|they|them|each other|other person)\b/i;

const POSE_KEYWORDS: Record<PoseName, RegExp[]> = {
  walk_away: [
    /\b(loopt? weg|wegloop|weglopen|vertrek|verlaat|gaat weg|neemt afstand|excuseer|walk away|leaves?|leaving|walk out|pull away)\b/i,
  ],
  step_back: [
    /\b(stil|stilte|ongemakkelijk|schrik|deins|terug|angst|bang|gevaar|afwijz|twijfel|bevroren|bevries|fout|misluk|verlies|valkuil|gevaarlijk|manipul|schuld|awkward|fear|freeze|scared|danger|reject|step back|pull back|mistake|trap|guilt|panic|nervous|threat|against)\b/i,
  ],
  arms_crossed: [
    /\b(saai|gesloten|afwacht|koud|oordeel|verdedig|gesprek|wacht|hoop|maanden|blijft|grens|weiger|boring|cold|closed|judge|hope|waiting|months|refuse|defend|resist|stubborn|crossed|guard)\b/i,
  ],
  lean_in: [
    /\b(aantrek|leuk|interesse|geheim|dichtbij|spanning|hart|aandacht|luister|realiteit|eigenlijk|leunt|kijk goed|spiegel|attract|like[sd]?|secret|tension|heart|racing|attention|closer|listen|reality|curious|whisper|lean|mirror)\b/i,
  ],
  point: [
    /\b(leiding|leider|besluit|keuze|kies|stap|actie|nu|direct|maak|neem|feit|regel|precies|wijs|kijk|zie|eerste|tweede|derde|lead|leader|decision|choose|choice|step up|move|action|rule|truth|now|control|trick|number|first|second|third|fourth|fifth|never|always|spot)\b/i,
  ],
  explain: [
    /\b(uitleg|betekent|daarom|hierdoor|brein|psycholog|onderzoek|zegt|zeg|vraag|praat|antwoord|werken|werkt|gebruik|methode|manier|because|means|brain|mind|psychology|research|studies|explain|use|using|way|how it works|tell|ask|conversation|say)\b/i,
  ],
  think: [
    /\b(waarom|hoezo|denk|nadenk|stel je voor|misschien|vraag je af|twijfel|bewust|onbewust|wonder|why|think|imagine|suppose|subconscious|psychology|question|unsure|notice)\b/i,
  ],
  nod: [
    /\b(klopt|ja|precies|begrijp|herken|natuurlijk|volgt|accepteer|eens|knik|logisch|rustig|oké|vertrouw|yes|true|agree|follow|understand|natural|calm|trust|exact|nod)\b/i,
  ],
  hands_up: [
    /\b(plots|ineens|schok|doorbraak|wint|gewonnen|vrij|bevrijd|alles|eindelijk|verrast|overwin|krachtig|bizar|suddenly|shock|breakthrough|win|free|everything|finally|surprise|wow|insane|crazy|instant)\b/i,
  ],
  idle: [
    /\b(situatie|moment|dag|begin|eerst|example|party|situation|moment|daily|normal)\b/i,
  ],
};

interface IntentCue {
  prop: BeatProp;
  emotion: BeatEmotion;
  preferredPoses: PoseName[];
  patterns: RegExp[];
}

const SEMANTIC_INTENTS: IntentCue[] = [
  {
    prop: 'exclamation',
    emotion: 'shocked',
    preferredPoses: ['hands_up', 'step_back'],
    patterns: [
      /\b(schok|plots|ineens|gevaar|valkuil|manipul|dark|pas op|waarschuwing|fout|wrong|trick|trap|shock|suddenly|warning|against you|mistake|never|destroy)\b/i,
    ],
  },
  {
    prop: 'question',
    emotion: 'curious',
    preferredPoses: ['think', 'lean_in'],
    patterns: [
      /\?/,
      /\b(waarom|hoe|wat als|stel je voor|twijfel|onzeker|why|how|wonder|doubt|confused|mystery|question)\b/i,
    ],
  },
  {
    prop: 'lightbulb',
    emotion: 'confident',
    preferredPoses: ['explain', 'point', 'hands_up'],
    patterns: [
      /\b(geheim|idee|inzicht|oplossing|doorbraak|brein|psycholog|slim|hack|secret|idea|insight|solution|breakthrough|brain|mind|realize|smart|genius|power of)\b/i,
    ],
  },
  {
    prop: 'eye',
    emotion: 'curious',
    preferredPoses: ['lean_in', 'point'],
    patterns: [
      /\b(oog|ogen|oogcontact|kijk|zie|observer|letten|merk|focus|aandacht|eye|eyes|eye contact|look|watch|notice|observe|attention|focus|spot|stare)\b/i,
    ],
  },
  {
    prop: 'heart',
    emotion: 'happy',
    preferredPoses: ['lean_in', 'nod'],
    patterns: [
      /\b(liefde|hart|gevoel|aantrek|leuk|emotie|vertrouw|warm|love|heart|feel|feeling|attract|like|emotion|trust|empathy|bond|care|flirt)\b/i,
    ],
  },
  {
    prop: 'clock',
    emotion: 'tense',
    preferredPoses: ['arms_crossed', 'think', 'idle'],
    patterns: [
      /\b(wacht|tijd|stil|stilte|pauze|seconde|seconden|minuut|uren|dagen|maanden|langzaam|geduld|wait|time|silence|quiet|pause|seconds?|minutes?|days?|patience|hesitate)\b/i,
    ],
  },
  {
    prop: 'speech',
    emotion: 'confident',
    preferredPoses: ['explain', 'lean_in', 'nod'],
    patterns: [
      /\b(zeg|praat|gesprek|woord|woorden|vraag|antwoord|stem|toon|say|talk|speak|conversation|words?|ask|answer|voice|tone|story)\b/i,
    ],
  },
  {
    prop: 'shield',
    emotion: 'confident',
    preferredPoses: ['arms_crossed', 'point', 'step_back'],
    patterns: [
      /\b(grens|grenzen|bescherm|verdedig|controle|weerstand|rustig|kalm|sterk|zelfverzekerd|boundary|boundaries|protect|defense|control|calm|strong|confident|respect|armor)\b/i,
    ],
  },
  {
    prop: 'steps',
    emotion: 'confident',
    preferredPoses: ['point', 'explain'],
    patterns: [
      /\b(stap|stappen|regel|nummer|eerste|tweede|derde|vijf|drie|groei|niveau|resultaat|step|steps|rule|number|first|second|third|fourth|fifth|1|2|3|4|5|level|growth|result)\b/i,
    ],
  },
];

function splitIntoClauses(script: string): string[] {
  const cleaned = script.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const clauses: string[] = [];
  for (const s of sentences) {
    const words = s.split(/\s+/);
    if (words.length <= 18) {
      clauses.push(s);
      continue;
    }
    const parts = s.split(/(?<=[;:\u2014,])\s+/).filter(Boolean);
    if (parts.length <= 1) {
      clauses.push(s);
      continue;
    }
    let acc = '';
    for (const part of parts) {
      if (!acc) {
        acc = part;
      } else if ((acc + ' ' + part).split(/\s+/).length <= 14) {
        acc = `${acc} ${part}`;
      } else {
        if (acc.split(/\s+/).length >= 4) {
          clauses.push(acc);
          acc = part;
        } else {
          acc = `${acc} ${part}`;
        }
      }
    }
    if (acc) clauses.push(acc);
  }
  return clauses;
}

function extractTitleFromSentence(sentence: string): string {
  const cleanWords = sentence
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const strong = cleanWords.filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLowerCase()));
  const pool = strong.length >= 1 ? strong : cleanWords.filter((w) => w.length >= 2);
  if (pool.length === 0) return '';

  const picked = pool.slice(0, pool.length >= 3 ? 3 : pool.length);
  return normalizeBeatTitle(picked.join(' '));
}

function rankPosesForSentence(sentence: string): PoseName[] {
  const scores = new Map<PoseName, number>();
  const all: PoseName[] = [
    'explain',
    'think',
    'lean_in',
    'point',
    'arms_crossed',
    'step_back',
    'nod',
    'hands_up',
    'walk_away',
    'idle',
  ];
  for (const p of all) scores.set(p, 0);

  for (const pose of all) {
    for (const re of POSE_KEYWORDS[pose]) {
      if (re.test(sentence)) {
        scores.set(pose, (scores.get(pose) ?? 0) + 3);
      }
    }
  }

  for (const cue of SEMANTIC_INTENTS) {
    if (cue.patterns.some((p) => p.test(sentence))) {
      cue.preferredPoses.forEach((pp, i) => {
        scores.set(pp, (scores.get(pp) ?? 0) + (3 - i));
      });
    }
  }

  if (sentence.includes('?')) {
    scores.set('think', (scores.get('think') ?? 0) + 3);
    scores.set('lean_in', (scores.get('lean_in') ?? 0) + 2);
  } else if (sentence.includes('!')) {
    scores.set('hands_up', (scores.get('hands_up') ?? 0) + 2);
    scores.set('point', (scores.get('point') ?? 0) + 2);
  }

  return [...all].sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0));
}

function detectIntentForSentence(sentence: string, poseA: PoseName): { prop: BeatProp; emotion: BeatEmotion } {
  for (const cue of SEMANTIC_INTENTS) {
    if (cue.patterns.some((re) => re.test(sentence))) {
      return { prop: cue.prop, emotion: cue.emotion };
    }
  }
  return { prop: 'none', emotion: defaultEmotionForPose(poseA) };
}

function pickPartnerPose(
  poseA: PoseName,
  sentence: string,
  prevPoseB: PoseName | null,
): { poseB: PoseName; emotionB: BeatEmotion } {
  const candidatesByA: Record<PoseName, PoseName[]> = {
    explain: ['nod', 'think', 'lean_in'],
    think: ['lean_in', 'explain', 'arms_crossed'],
    lean_in: ['step_back', 'nod', 'arms_crossed'],
    point: ['step_back', 'nod', 'hands_up'],
    arms_crossed: ['explain', 'walk_away', 'step_back'],
    step_back: ['lean_in', 'point', 'arms_crossed'],
    walk_away: ['arms_crossed', 'step_back', 'think'],
    nod: ['explain', 'lean_in', 'point'],
    hands_up: ['step_back', 'nod', 'point'],
    idle: ['explain', 'nod', 'lean_in'],
  };

  if (/\b(loopt? weg|walk away|verlaat|pull away)\b/i.test(sentence) && poseA !== 'walk_away') {
    return { poseB: 'walk_away', emotionB: 'tense' };
  }
  const list = candidatesByA[poseA] ?? ['nod', 'step_back', 'think'];
  const nonRepeat = list.find((p) => p !== prevPoseB && p !== poseA) ?? list[0];
  let emotionB = defaultEmotionForPose(nonRepeat);
  if (poseA === 'point' && nonRepeat === 'step_back') emotionB = 'tense';
  if (poseA === 'explain' && nonRepeat === 'nod') emotionB = 'happy';
  return { poseB: nonRepeat, emotionB };
}

/**
 * Analyseert lokaal het script (zonder LLM) tot een expressieve, afwisselende
 * beat-choreografie die inhoudelijk meebeweegt met emotie, gebaren en visuele uitleg.
 */
export function splitScriptToBeats(script: string): Beat[] {
  const clauses = splitIntoClauses(script);
  if (clauses.length === 0) return [];

  const soloPositions: FigureAt[] = ['center', 'left', 'right', 'center'];
  let soloPosCursor = 0;
  let prevPoseA: PoseName | null = null;
  let prevPoseB: PoseName | null = null;
  let prevWasTwo = false;
  let sameLayoutStreak = 0;
  let prevHadArrow = false;
  let prevProp: BeatProp = 'none';
  let consecutiveTitles = 0;

  const dynamicCycle: PoseName[] = [
    'explain',
    'think',
    'lean_in',
    'point',
    'arms_crossed',
    'step_back',
    'nod',
    'hands_up',
    'walk_away',
    'idle',
  ];

  return clauses.map((say, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === clauses.length - 1;
    const ranked = rankPosesForSentence(say);

    let poseA: PoseName = ranked[0];
    if (poseA === prevPoseA || (idx > 0 && poseA === 'idle' && ranked[1])) {
      poseA = ranked.find((p) => p !== prevPoseA) ?? dynamicCycle[idx % dynamicCycle.length];
    }
    if (idx > 0 && poseA === prevPoseA) {
      poseA = dynamicCycle[(idx * 3) % dynamicCycle.length];
    }

    const intent = detectIntentForSentence(say, poseA);
    const emotionA: BeatEmotion = intent.emotion;
    let prop: BeatProp = intent.prop;
    if (prop === 'none' && (isFirst || isLast || idx % 3 === 0)) {
      const fallbackProps: BeatProp[] = ['lightbulb', 'eye', 'steps', 'speech'];
      prop = fallbackProps[idx % fallbackProps.length];
    }
    // Voorkom 2x exact hetzelfde icoon na elkaar zodat elke beat fris blijft
    if (prop !== 'none' && prop === prevProp) {
      prop = 'none';
    }

    const semanticTwo = TWO_PERSON_RE.test(say);
    let useTwo = semanticTwo || (idx % 3 === 1 && !isFirst && !isLast);
    if (idx > 0 && semanticTwo === prevWasTwo) {
      sameLayoutStreak += 1;
      if (sameLayoutStreak >= 2) {
        useTwo = !prevWasTwo;
        sameLayoutStreak = 0;
      }
    } else {
      sameLayoutStreak = 0;
    }

    let figures: BeatFigure[];
    let poseB: PoseName | null = null;
    if (useTwo) {
      const partner = pickPartnerPose(poseA, say, prevPoseB);
      poseB = partner.poseB;
      const flipRoles = idx % 2 === 1;
      figures = flipRoles
        ? [
            { who: 'a', pose: poseA, at: 'right', emotion: emotionA },
            { who: 'b', pose: poseB, at: 'left', emotion: partner.emotionB },
          ]
        : [
            { who: 'a', pose: poseA, at: 'left', emotion: emotionA },
            { who: 'b', pose: poseB, at: 'right', emotion: partner.emotionB },
          ];
    } else {
      const at = soloPositions[soloPosCursor % soloPositions.length];
      soloPosCursor += 1;
      figures = [{ who: 'a', pose: poseA, at, emotion: emotionA }];
    }

    let arrow: BeatArrow | undefined;
    const isDirectional =
      poseA === 'point' || poseA === 'lean_in' || poseA === 'step_back' || poseB === 'walk_away' || poseA === 'hands_up';
    if (!prevHadArrow && prop === 'none' && (isDirectional || idx % 2 === 0 || isLast)) {
      if (useTwo) {
        arrow = poseA === 'step_back' ? { from: 'b', to: 'a' } : { from: 'a', to: 'b' };
      } else {
        arrow = { from: 'a', to: 'a' };
      }
    }

    const hasCue = /\b(maar|eigenlijk|realiteit|waarheid|oplossing|geheim|actie|leiding|stilte|but|truth|secret|lead|power|trick)\b/i.test(say);
    const wantsTitle = isFirst || isLast || (consecutiveTitles < 2 && (hasCue || idx % 2 === 0));
    const title = wantsTitle ? extractTitleFromSentence(say) : '';

    prevPoseA = poseA;
    prevPoseB = poseB;
    prevWasTwo = useTwo;
    prevHadArrow = Boolean(arrow);
    prevProp = prop;
    consecutiveTitles = title ? consecutiveTitles + 1 : 0;

    return {
      say,
      figures,
      ...(arrow ? { arrow } : {}),
      ...(prop !== 'none' ? { prop } : {}),
      title,
    };
  });
}

export function estimateBeatSeconds(say: string, tempo: VideoTempo): number {
  const words = say.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1.5;
  const wps = tempo === 'rustig' ? 1.9 : tempo === 'snel' ? 3.1 : 2.5;
  const pause = tempo === 'rustig' ? 0.45 : tempo === 'snel' ? 0.25 : 0.35;
  return Math.max(1.4, Math.round((words / wps + pause) * 10) / 10);
}

export function sanitizeBeats(beats: Beat[]): Beat[] {
  return beats.map((b) => {
    const rawFigs = Array.isArray(b.figures) && b.figures.length > 0
      ? b.figures.slice(0, 2)
      : [{ who: 'a' as FigureWho, pose: 'idle' as const, at: 'center' as FigureAt }];

    const figures: BeatFigure[] = rawFigs.map((f, idx) => {
      const cleanPose = sanitizePose(f.pose);
      const cleanEmotion = sanitizeEmotion(f.emotion) ?? defaultEmotionForPose(cleanPose);
      return {
        who: f.who === 'b' ? 'b' : idx === 1 ? 'b' : 'a',
        pose: cleanPose,
        at: f.at === 'left' || f.at === 'right' || f.at === 'center' ? f.at : 'center',
        emotion: cleanEmotion,
      };
    });

    const out: Beat = {
      say: String(b.say || '').trim(),
      figures,
      title: normalizeBeatTitle(String(b.title || '')),
    };

    const cleanProp = sanitizeProp(b.prop);
    if (cleanProp !== 'none') {
      out.prop = cleanProp;
    }

    if (b.arrow && (b.arrow.from === 'a' || b.arrow.from === 'b') && (b.arrow.to === 'a' || b.arrow.to === 'b')) {
      out.arrow = { from: b.arrow.from, to: b.arrow.to };
    }
    return out;
  });
}

export interface TimelineBeat {
  index: number;
  beat: Beat;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  durationSec: number;
}

export interface SceneTimeline {
  fps: number;
  totalFrames: number;
  totalSeconds: number;
  items: TimelineBeat[];
}

export function buildSceneTimeline(
  beats: Beat[],
  tempo: VideoTempo,
  realDurations?: number[] | null,
): SceneTimeline {
  const safeBeats = sanitizeBeats(beats);
  const items: TimelineBeat[] = [];
  let cumSec = 0;
  let prevEndFrame = 0;

  for (let i = 0; i < safeBeats.length; i++) {
    const beat = safeBeats[i];
    const hasReal = Array.isArray(realDurations) && typeof realDurations[i] === 'number' && realDurations[i] > 0;
    const durSec = hasReal ? realDurations[i] : estimateBeatSeconds(beat.say, tempo);
    cumSec += durSec;
    const endFrame = Math.max(prevEndFrame + 1, Math.round(cumSec * FPS));
    items.push({
      index: i,
      beat,
      startFrame: prevEndFrame,
      endFrame,
      durationFrames: endFrame - prevEndFrame,
      durationSec: durSec,
    });
    prevEndFrame = endFrame;
  }

  return {
    fps: FPS,
    totalFrames: Math.max(1, prevEndFrame),
    totalSeconds: Math.round(cumSec * 100) / 100,
    items,
  };
}

export function findBeatAtFrame(timeline: SceneTimeline, frame: number): { item: TimelineBeat; localFrame: number } | null {
  if (timeline.items.length === 0) return null;
  const clamped = Math.max(0, Math.min(timeline.totalFrames - 1, Math.floor(frame)));
  for (const item of timeline.items) {
    if (clamped >= item.startFrame && clamped < item.endFrame) {
      return { item, localFrame: clamped - item.startFrame };
    }
  }
  const last = timeline.items[timeline.items.length - 1];
  return { item: last, localFrame: Math.max(0, last.durationFrames - 1) };
}
