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

// Context-strict physical/relational cues (never triggered randomly!)
const HUG_RE = /\b(knuffel\w*|omhelz\w*|vasthouden|houdt? elkaar vast|troost\w*|hugs?|hugging|embrace\w*|hold(?:s|ing)? close)\b/i;
const KISS_RE = /\b(kus\w*|zoen\w*|kiss(?:es|ed|ing)?)\b/i;
const PUNCH_RE = /\b(op de vuist|slaan|slaat|sloeg|klap\w*|stomp\w*|vuistslag|gevecht|vechten|vecht|uithalen|haalt uit|punch(?:es|ed|ing)?|slap(?:s|ped|ping)?|hit(?:s|ting)?|brawl|strike)\b/i;
const ARGUE_RE = /\b(bekvecht\w*|ruzie\w*|schreeuw\w*|verwijt\w*|felle discussie|uitscheld\w*|boos op|vloek\w*|scheld\w*|argu(?:e|es|ed|ing|ment)|yell(?:s|ed|ing)?|shout(?:s|ed|ing)?|scream(?:s|ed|ing)?|blame\w*)\b/i;
const WALK_TOWARD_RE = /\b(loopt? naar|lopen naar|komt? naar|komen naar|naar elkaar toe|stapt? op .* af|benadert|benaderen|ontmoet\w*|walk(?:s|ed|ing)? toward|approach(?:es|ed|ing)?|come(?:s)? closer|meet(?:s|ing)?)\b/i;
const WAVE_RE = /\b(zwaai\w*|hallo|hoi|groet\w*|begroet\w*|waves?|waving|greet\w*|say hi|say hello)\b/i;
const SHRUG_RE = /\b(weet het niet|geen idee|maakt niet uit|schouders? ophalen|haalt schouders? op|twijfelt? maar|shrug\w*|no idea|whatever|doesn't matter)\b/i;
const FACEPALM_RE = /\b(facepalm|gênant|genant|schaam\w*|stomme fout|oeps|spijt|had ik maar|cringe|embarrass\w*|regret\w*)\b/i;
const CELEBRATE_RE = /\b(gelukt|feest\w*|juich\w*|gewonnen|overwinning|trots|eindelijk|succes|celebrat\w*|victory|proud|nailed it)\b/i;
const SHIELD_POSE_RE = /\b(zet een grens|grens aangev|bescherm\w* jezelf|zeg nee|hou afstand|stop het|set a boundary|protect yourself|say no|hold the line)\b/i;
const DIALOGUE_RE = /\b(zegt|zeg|praat|praten|gesprek|antwoord|vraagt|vraag|vertelt|vertel|flirt|fluistert|say|says|talk|talks|talking|speak|asks?|answers?|conversation)\b/i;

const POSE_KEYWORDS: Partial<Record<PoseName, RegExp[]>> = {
  walk_away: [
    /\b(loopt? weg|wegloop|weglopen|vertrek|verlaat|gaat weg|neemt afstand|excuseer|walk away|leaves?|leaving|walk out|pull away)\b/i,
  ],
  walk_toward: [WALK_TOWARD_RE],
  hug: [HUG_RE],
  kiss: [KISS_RE],
  punch: [PUNCH_RE],
  argue: [ARGUE_RE],
  wave: [WAVE_RE],
  shrug: [SHRUG_RE],
  facepalm: [FACEPALM_RE],
  celebrate: [CELEBRATE_RE],
  shield_pose: [SHIELD_POSE_RE],
  talk: [DIALOGUE_RE],
  listen: [/\b(luister\w*|aandacht|stil luistert|listen\w*|pay attention)\b/i],
  step_back: [
    /\b(stil|stilte|ongemakkelijk|schrik|deins|terug|angst|bang|gevaar|afwijz|twijfel|bevroren|bevries|fout|misluk|verlies|valkuil|gevaarlijk|manipul|schuld|awkward|fear|freeze|scared|danger|reject|step back|pull back|mistake|trap|guilt|panic|nervous|threat|against)\b/i,
  ],
  arms_crossed: [
    /\b(saai|gesloten|afwacht|koud|oordeel|verdedig|wacht|hoop|maanden|blijft|grens|weiger|boring|cold|closed|judge|hope|waiting|months|refuse|defend|resist|stubborn|crossed|guard)\b/i,
  ],
  lean_in: [
    /\b(aantrek|leuk|interesse|geheim|dichtbij|spanning|hart|aandacht|realiteit|eigenlijk|leunt|kijk goed|spiegel|attract|like[sd]?|secret|tension|heart|racing|attention|closer|reality|curious|whisper|lean|mirror)\b/i,
  ],
  point: [
    /\b(leiding|leider|besluit|keuze|kies|stap|actie|nu|direct|maak|neem|feit|regel|precies|wijs|kijk|zie|eerste|tweede|derde|lead|leader|decision|choose|choice|step up|move|action|rule|truth|now|control|trick|number|first|second|third|fourth|fifth|never|always|spot)\b/i,
  ],
  explain: [
    /\b(uitleg|betekent|daarom|hierdoor|brein|psycholog|onderzoek|werken|werkt|gebruik|methode|manier|because|means|brain|mind|psychology|research|studies|explain|use|using|way|how it works)\b/i,
  ],
  think: [
    /\b(waarom|hoezo|denk|nadenk|stel je voor|misschien|vraag je af|twijfel|bewust|onbewust|wonder|why|think|imagine|suppose|subconscious|psychology|question|unsure|notice)\b/i,
  ],
  nod: [
    /\b(klopt|ja|precies|begrijp|herken|natuurlijk|volgt|accepteer|eens|knik|logisch|rustig|oké|vertrouw|yes|true|agree|follow|understand|natural|calm|trust|exact|nod)\b/i,
  ],
  hands_up: [
    /\b(plots|ineens|schok|doorbraak|wint|vrij|bevrijd|alles|verrast|overwin|krachtig|bizar|suddenly|shock|breakthrough|free|everything|surprise|wow|insane|crazy|instant)\b/i,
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
  { prop: 'fist', emotion: 'tense', preferredPoses: ['punch', 'argue'], patterns: [PUNCH_RE] },
  { prop: 'flame', emotion: 'tense', preferredPoses: ['argue', 'arms_crossed'], patterns: [ARGUE_RE] },
  { prop: 'broken_heart', emotion: 'tense', preferredPoses: ['facepalm', 'walk_away'], patterns: [/\b(breuk|gebroken hart|hartzeer|afgewezen|liefdesverdriet|broken heart|breakup|heartbreak|rejected)\b/i] },
  { prop: 'warning', emotion: 'shocked', preferredPoses: ['shield_pose', 'step_back'], patterns: [/\b(rode vlag\w*|red flag\w*|pas op|waarschuwing|gevaar|warning|danger)\b/i] },
  { prop: 'crown', emotion: 'confident', preferredPoses: ['point', 'arms_crossed'], patterns: [/\b(respect|status|kroon|koning\w*|leider\w*|crown|alpha|authority)\b/i] },
  { prop: 'money', emotion: 'confident', preferredPoses: ['explain', 'point'], patterns: [/\b(geld|waarde|betaal|verdien\w*|invester\w*|money|price|value|rich|worth)\b/i] },
  { prop: 'lock', emotion: 'curious', preferredPoses: ['arms_crossed', 'think'], patterns: [/\b(slot|gesloten|blokkad\w*|vertrouwensbreuk|lock|closed off|guarded)\b/i] },
  { prop: 'target', emotion: 'confident', preferredPoses: ['point', 'lean_in'], patterns: [/\b(doel|doelwit|precies|raak|target|goal|aim)\b/i] },
  { prop: 'lightning', emotion: 'shocked', preferredPoses: ['celebrate', 'hands_up'], patterns: [/\b(bliksem|vonk|energie|instant|meteen|spark|lightning|chemistry|electric)\b/i] },
  { prop: 'star', emotion: 'happy', preferredPoses: ['celebrate', 'nod'], patterns: [/\b(ster|talent|uitblink\w*|geweldig|top|star|shine|amazing)\b/i] },
  { prop: 'scale', emotion: 'curious', preferredPoses: ['shrug', 'think'], patterns: [/\b(balans|weeg|eerlijk|vergelijk|afweging|balance|compare|fair|versus|\bvs\b)\b/i] },
  { prop: 'brain', emotion: 'curious', preferredPoses: ['think', 'explain'], patterns: [/\b(brein|hersenen|psycholog\w*|mindset|onbewust|subconscious|brain|mind)\b/i] },
  { prop: 'exclamation', emotion: 'shocked', preferredPoses: ['hands_up', 'step_back'], patterns: [/\b(schok|plots|ineens|valkuil|manipul|fout|wrong|trick|trap|shock|suddenly|mistake|never|destroy)\b/i] },
  { prop: 'question', emotion: 'curious', preferredPoses: ['think', 'lean_in'], patterns: [/\?/, /\b(waarom|hoe|wat als|twijfel|onzeker|why|how|wonder|doubt|confused|mystery|question)\b/i] },
  { prop: 'lightbulb', emotion: 'confident', preferredPoses: ['explain', 'point', 'hands_up'], patterns: [/\b(geheim|idee|inzicht|oplossing|doorbraak|slim|hack|secret|idea|insight|solution|breakthrough|realize|smart|genius|power of)\b/i] },
  { prop: 'eye', emotion: 'curious', preferredPoses: ['lean_in', 'point'], patterns: [/\b(oog|ogen|oogcontact|kijk|zie|observer|letten|merk|focus|aandacht|eye|eyes|eye contact|look|watch|notice|observe|attention|spot|stare)\b/i] },
  { prop: 'heart', emotion: 'happy', preferredPoses: ['hug', 'kiss', 'lean_in', 'nod'], patterns: [HUG_RE, KISS_RE, /\b(liefde|hart|gevoel|aantrek|leuk|emotie|vertrouw|warm|love|heart|feel|feeling|attract|like|emotion|trust|empathy|bond|care|flirt)\b/i] },
  { prop: 'clock', emotion: 'tense', preferredPoses: ['arms_crossed', 'think', 'idle'], patterns: [/\b(wacht|tijd|stil|stilte|pauze|seconde|seconden|minuut|uren|dagen|maanden|langzaam|geduld|wait|time|silence|quiet|pause|seconds?|minutes?|days?|patience|hesitate)\b/i] },
  { prop: 'speech', emotion: 'confident', preferredPoses: ['talk', 'explain', 'lean_in'], patterns: [DIALOGUE_RE, /\b(woord|woorden|stem|toon|words?|voice|tone|story)\b/i] },
  { prop: 'shield', emotion: 'confident', preferredPoses: ['shield_pose', 'arms_crossed', 'point'], patterns: [SHIELD_POSE_RE, /\b(grens|grenzen|bescherm|verdedig|controle|weerstand|rustig|kalm|sterk|zelfverzekerd|boundary|boundaries|protect|defense|control|calm|strong|confident|armor)\b/i] },
  { prop: 'steps', emotion: 'confident', preferredPoses: ['point', 'explain'], patterns: [/\b(stap|stappen|regel|nummer|eerste|tweede|derde|vijf|drie|groei|niveau|resultaat|step|steps|rule|number|first|second|third|fourth|fifth|1|2|3|4|5|level|growth|result)\b/i] },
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

function isExplicitDialogueBeat(sentence: string): boolean {
  return (
    /^\s*(hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab])\s*:/i.test(sentence) ||
    /^\s*["“”][^"“”]{2,}["“”]\s*[.!?]?\s*$/.test(sentence)
  );
}

// Generic poses allowed during non-specific narration beats (keeps special actions strictly context-bound!)
const NEUTRAL_NARRATION_CYCLE: PoseName[] = [
  'explain',
  'think',
  'lean_in',
  'point',
  'arms_crossed',
  'nod',
  'listen',
  'step_back',
  'hands_up',
  'idle',
];

function rankPosesForSentence(sentence: string): PoseName[] {
  const scores = new Map<PoseName, number>();
  for (const p of NEUTRAL_NARRATION_CYCLE) scores.set(p, 0);

  for (const [pose, res] of Object.entries(POSE_KEYWORDS) as Array<[PoseName, RegExp[] | undefined]>) {
    if (!res) continue;
    for (const re of res) {
      if (re.test(sentence)) {
        scores.set(pose, (scores.get(pose) ?? 0) + 4);
      }
    }
  }

  for (const cue of SEMANTIC_INTENTS) {
    if (cue.patterns.some((p) => p.test(sentence))) {
      cue.preferredPoses.forEach((pp, i) => {
        scores.set(pp, (scores.get(pp) ?? 0) + Math.max(1, 3 - i));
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

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([pose]) => pose);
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
  if (HUG_RE.test(sentence)) return { poseB: 'hug', emotionB: 'happy' };
  if (KISS_RE.test(sentence)) return { poseB: 'kiss', emotionB: 'happy' };
  if (PUNCH_RE.test(sentence)) return { poseB: 'step_back', emotionB: 'shocked' };
  if (ARGUE_RE.test(sentence)) return { poseB: 'argue', emotionB: 'tense' };
  if (WALK_TOWARD_RE.test(sentence)) return { poseB: 'walk_toward', emotionB: 'confident' };
  if (WAVE_RE.test(sentence)) return { poseB: 'wave', emotionB: 'happy' };
  if (isExplicitDialogueBeat(sentence) || poseA === 'talk') {
    return { poseB: 'listen', emotionB: 'curious' };
  }
  if (/\b(loopt? weg|walk away|verlaat|pull away)\b/i.test(sentence) && poseA !== 'walk_away') {
    return { poseB: 'walk_away', emotionB: 'tense' };
  }

  const candidatesByA: Partial<Record<PoseName, PoseName[]>> = {
    explain: ['nod', 'listen', 'think'],
    think: ['lean_in', 'explain', 'arms_crossed'],
    lean_in: ['step_back', 'nod', 'arms_crossed'],
    point: ['step_back', 'nod', 'hands_up'],
    arms_crossed: ['explain', 'walk_away', 'step_back'],
    step_back: ['lean_in', 'point', 'arms_crossed'],
    walk_away: ['arms_crossed', 'step_back', 'think'],
    nod: ['explain', 'lean_in', 'listen'],
    hands_up: ['step_back', 'nod', 'point'],
    listen: ['talk', 'explain', 'nod'],
    shield_pose: ['step_back', 'arms_crossed', 'point'],
    shrug: ['think', 'explain', 'nod'],
    facepalm: ['shrug', 'listen', 'nod'],
    celebrate: ['wave', 'hands_up', 'nod'],
    idle: ['explain', 'nod', 'listen'],
  };

  const list = candidatesByA[poseA] ?? ['nod', 'listen', 'think'];
  const nonRepeat = list.find((p) => p !== prevPoseB && p !== poseA) ?? list[0];
  let emotionB = defaultEmotionForPose(nonRepeat);
  if (poseA === 'point' && nonRepeat === 'step_back') emotionB = 'tense';
  if (poseA === 'explain' && nonRepeat === 'nod') emotionB = 'happy';
  return { poseB: nonRepeat, emotionB };
}

/**
 * Analyseert het script lokaal tot een gecontroleerde, hybride beat-choreografie:
 * zachte dagelijkse gebaren voor uitleg, en rijke interacties (naar elkaar toe lopen,
 * praten, bekvechten, vuist, knuffel, kus) UITSLUITEND wanneer de tekst er inhoudelijk om vraagt.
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

  return clauses.map((say, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === clauses.length - 1;
    const ranked = rankPosesForSentence(say);

    const mustPair =
      HUG_RE.test(say) ||
      KISS_RE.test(say) ||
      PUNCH_RE.test(say) ||
      ARGUE_RE.test(say) ||
      WALK_TOWARD_RE.test(say) ||
      isExplicitDialogueBeat(say);

    let poseA: PoseName = ranked[0] ?? NEUTRAL_NARRATION_CYCLE[idx % NEUTRAL_NARRATION_CYCLE.length];
    if (HUG_RE.test(say)) poseA = 'hug';
    else if (KISS_RE.test(say)) poseA = 'kiss';
    else if (PUNCH_RE.test(say)) poseA = 'punch';
    else if (ARGUE_RE.test(say)) poseA = 'argue';
    else if (WALK_TOWARD_RE.test(say)) poseA = 'walk_toward';
    else if (isExplicitDialogueBeat(say)) poseA = 'talk';
    else if (poseA === prevPoseA || (idx > 0 && poseA === 'idle' && ranked[1])) {
      poseA =
        ranked.find((p) => p !== prevPoseA && NEUTRAL_NARRATION_CYCLE.includes(p)) ??
        NEUTRAL_NARRATION_CYCLE[idx % NEUTRAL_NARRATION_CYCLE.length];
    }

    const intent = detectIntentForSentence(say, poseA);
    const emotionA: BeatEmotion =
      poseA === 'hug' || poseA === 'kiss' || poseA === 'celebrate' || poseA === 'wave'
        ? 'happy'
        : poseA === 'punch' || poseA === 'argue'
          ? 'tense'
          : intent.emotion;

    let prop: BeatProp = intent.prop;
    if (prop === 'none' && (isFirst || isLast || idx % 3 === 0)) {
      const fallbackProps: BeatProp[] = ['lightbulb', 'eye', 'steps', 'brain', 'speech'];
      prop = fallbackProps[idx % fallbackProps.length];
    }
    if (prop !== 'none' && prop === prevProp) {
      prop = 'none';
    }
    // Keep intimate close-up scenes uncluttered by extra floating icons
    if (poseA === 'hug' || poseA === 'kiss') {
      prop = 'none';
    }

    const semanticTwo = mustPair || TWO_PERSON_RE.test(say);
    let useTwo = mustPair || semanticTwo || (idx % 3 === 1 && !isFirst && !isLast);
    if (!mustPair && idx > 0 && semanticTwo === prevWasTwo) {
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
      const flipRoles = !mustPair && idx % 2 === 1;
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
    const suppressArrow = poseA === 'hug' || poseA === 'kiss' || poseA === 'punch' || poseA === 'argue';
    const isDirectional =
      poseA === 'point' || poseA === 'lean_in' || poseA === 'step_back' || poseB === 'walk_away' || poseA === 'hands_up';
    if (!suppressArrow && !prevHadArrow && prop === 'none' && (isDirectional || idx % 2 === 0 || isLast)) {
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
