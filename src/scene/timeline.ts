import { sanitizePose } from './poses';
import { Beat, BeatArrow, BeatFigure, FigureAt, FigureWho, PoseName, VideoTempo } from './types';

export const FPS = 30;
export const SLIDE_IN_FRAMES = 12;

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

const TWO_PERSON_RE = /\b(zij|ze|haar|hij|hem|vrouw|vrouwen|man|mannen|meisje|vriend|vriendin|vriendinnen|ander|anderen|mensen|iedereen|iemand|elkaar|samen|she|her|he|him|woman|women|girl|man|men|friend|friends|people|someone|everyone|they|them|each other)\b/i;

const POSE_KEYWORDS: Record<PoseName, RegExp[]> = {
  walk_away: [
    /\b(loopt? weg|wegloop|weglopen|vertrek|verlaat|gaat weg|neemt afstand|excuseer|walk away|leaves?|leaving|back to)\b/i,
  ],
  step_back: [
    /\b(stil|stilte|ongemakkelijk|schrik|deins|terug|angst|bang|gevaar|afwijz|twijfel|bevroren|bevries|fout|misluk|verlies|silence|awkward|fear|freeze|scared|danger|reject|step back|pull back|mistake)\b/i,
  ],
  arms_crossed: [
    /\b(saai|gesloten|afwacht|koud|oordeel|verdedig|gesprek|wacht|hoop|maanden|blijft|boring|cold|closed|judge|hope|waiting|months|friend zone)\b/i,
  ],
  lean_in: [
    /\b(aantrek|leuk|interesse|geheim|dichtbij|spanning|hart|aandacht|luister|realiteit|eigenlijk|waarom|leunt|kijk goed|attract|like[sd]?|secret|tension|heart|racing|attention|closer|listen|why|reality)\b/i,
  ],
  point: [
    /\b(leiding|leider|besluit|keuze|kies|stap|actie|nu|direct|maak|neem|feit|regel|precies|wijs|doen|kijk|zie|lead|leader|decision|choose|choice|step up|move|action|rule|truth|now|control)\b/i,
  ],
  nod: [
    /\b(klopt|ja|precies|begrijp|herken|natuurlijk|volgt|accepteer|eens|knik|logisch|rustig|oké|yes|true|agree|follow|understand|natural|calm)\b/i,
  ],
  hands_up: [
    /\b(plots|ineens|schok|doorbraak|wint|gewonnen|vrij|bevrijd|alles|eindelijk|verrast|overwin|krachtig|suddenly|shock|breakthrough|win|free|everything|finally|surprise)\b/i,
  ],
  idle: [
    /\b(stel je voor|feestje|situatie|moment|dag|begin|eerst|example|party|imagine|situation|moment)\b/i,
  ],
};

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
    // Splits lange zinnen netjes op natuurlijke adempauzes (; : — ,) zodat beats vlot blijven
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

  // Kies max 2–3 krachtige kernwoorden voor strakke leesbaarheid
  const picked = pool.slice(0, pool.length >= 3 ? 3 : pool.length);
  return normalizeBeatTitle(picked.join(' '));
}

function rankPosesForSentence(sentence: string): PoseName[] {
  const scores = new Map<PoseName, number>();
  const all: PoseName[] = [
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

  // Vraagzin -> lean_in / hands_up; uitroep -> point / hands_up
  if (sentence.includes('?')) {
    scores.set('lean_in', (scores.get('lean_in') ?? 0) + 2);
    scores.set('hands_up', (scores.get('hands_up') ?? 0) + 1);
  } else if (sentence.includes('!')) {
    scores.set('point', (scores.get('point') ?? 0) + 2);
    scores.set('hands_up', (scores.get('hands_up') ?? 0) + 2);
  }

  return [...all].sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0));
}

function pickPartnerPose(poseA: PoseName, sentence: string, prevPoseB: PoseName | null): PoseName {
  const candidatesByA: Record<PoseName, PoseName[]> = {
    lean_in: ['step_back', 'nod', 'arms_crossed'],
    point: ['nod', 'step_back', 'hands_up'],
    arms_crossed: ['walk_away', 'step_back', 'idle'],
    step_back: ['lean_in', 'point', 'arms_crossed'],
    walk_away: ['arms_crossed', 'step_back', 'idle'],
    nod: ['lean_in', 'point', 'idle'],
    hands_up: ['step_back', 'nod', 'point'],
    idle: ['arms_crossed', 'nod', 'lean_in'],
  };

  if (/\b(loopt? weg|walk away|verlaat|vriendinnen)\b/i.test(sentence) && poseA !== 'walk_away') {
    return 'walk_away';
  }
  const list = candidatesByA[poseA] ?? ['nod', 'step_back', 'idle'];
  const nonRepeat = list.find((p) => p !== prevPoseB && p !== poseA);
  return nonRepeat ?? list[0];
}

/**
 * Analyseert lokaal het script (zonder LLM) tot een gevarieerde, vloeiende
 * beat-choreografie: niet te kaal, niet te druk, met ritmische afwisseling in poses,
 * 1- vs 2-persoons compositie, spaarzame pijlen en kernachtige titels.
 */
export function splitScriptToBeats(script: string): Beat[] {
  const clauses = splitIntoClauses(script);
  if (clauses.length === 0) return [];

  const soloPositions: FigureAt[] = ['center', 'left', 'center', 'right'];
  let soloPosCursor = 0;
  let prevPoseA: PoseName | null = null;
  let prevPoseB: PoseName | null = null;
  let prevWasTwo = false;
  let sameLayoutStreak = 0;
  let prevHadArrow = false;
  let consecutiveTitles = 0;

  return clauses.map((say, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === clauses.length - 1;
    const ranked = rankPosesForSentence(say);

    // Zorg voor variatie: voorkom herhaling van dezelfde hoofdpose achter elkaar
    let poseA: PoseName = ranked[0];
    if (poseA === prevPoseA) {
      poseA = ranked.find((p) => p !== prevPoseA) ?? 'lean_in';
    }
    // Als er geen specifieke trefwoorden matchten bij latere beats, wissel dynamische poses af
    if (
      idx > 0 &&
      ranked[0] === 'lean_in' &&
      !POSE_KEYWORDS.lean_in.some((re) => re.test(say)) &&
      !say.includes('?')
    ) {
      const cycle: PoseName[] = ['idle', 'lean_in', 'point', 'arms_crossed', 'nod', 'step_back', 'hands_up'];
      const candidate = cycle[(idx * 2) % cycle.length];
      poseA = candidate === prevPoseA ? cycle[(idx * 2 + 1) % cycle.length] : candidate;
    }

    // Bepaal 1 of 2 figuren: twee figuren bij sociale/relationele zinnen, maar voorkom eentonigheid
    const semanticTwo = TWO_PERSON_RE.test(say);
    let useTwo = semanticTwo;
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
      poseB = pickPartnerPose(poseA, say, prevPoseB);
      // Af en toe wisselen (B actievoerder links vs rechts) of vaste rustige dialoog-as links->rechts
      const flipRoles = idx % 5 === 3;
      figures = flipRoles
        ? [
            { who: 'a', pose: poseA, at: 'right' },
            { who: 'b', pose: poseB, at: 'left' },
          ]
        : [
            { who: 'a', pose: poseA, at: 'left' },
            { who: 'b', pose: poseB, at: 'right' },
          ];
    } else {
      const at = soloPositions[soloPosCursor % soloPositions.length];
      soloPosCursor += 1;
      figures = [{ who: 'a', pose: poseA, at }];
    }

    // Pijl: spaarzaam en doelgericht (~35–45%, nooit twee beats direct na elkaar tenzij sterke wissel)
    let arrow: BeatArrow | undefined;
    const isDirectionalPose =
      poseA === 'point' || poseA === 'lean_in' || poseA === 'step_back' || poseB === 'walk_away';
    if (!prevHadArrow && (useTwo ? isDirectionalPose || idx % 3 === 1 : poseA === 'point' || isLast)) {
      if (useTwo) {
        arrow = poseA === 'step_back' ? { from: 'b', to: 'a' } : { from: 'a', to: 'b' };
      } else if (poseA === 'point' || isLast) {
        arrow = { from: 'a', to: 'a' };
      }
    }

    // Titel: eerste beat (hook), laatste beat (punchline), en sterke wendingen (~55%), nooit meer dan 2 op rij
    const hasTurnCue = /\b(maar|eigenlijk|realiteit|waarheid|oplossing|geheim|actie|leiding|stilte|but|truth|secret|lead)\b/i.test(say);
    const wantsTitle = isFirst || isLast || (consecutiveTitles < 2 && (hasTurnCue || idx % 2 === 0));
    const title = wantsTitle ? extractTitleFromSentence(say) : '';

    prevPoseA = poseA;
    prevPoseB = poseB;
    prevWasTwo = useTwo;
    prevHadArrow = Boolean(arrow);
    consecutiveTitles = title ? consecutiveTitles + 1 : 0;

    return {
      say,
      figures,
      ...(arrow ? { arrow } : {}),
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

    const figures: BeatFigure[] = rawFigs.map((f, idx) => ({
      who: f.who === 'b' ? 'b' : idx === 1 ? 'b' : 'a',
      pose: sanitizePose(f.pose),
      at: f.at === 'left' || f.at === 'right' || f.at === 'center' ? f.at : 'center',
    }));

    const out: Beat = {
      say: String(b.say || '').trim(),
      figures,
      title: normalizeBeatTitle(String(b.title || '')),
    };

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
