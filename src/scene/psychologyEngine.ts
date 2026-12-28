import {
  BeatProp,
  ExplainerVideoRow,
  VideoTempo,
} from './types';
import {
  auditShortRetention,
  HookType,
  ViralShortDraft,
  YoutubeShortMetric,
} from './viralEngine';
import {
  buildUnspokenStandardPackage,
  HookCandidate,
  QualityCheckResult,
  ResearchCitation,
} from './unspokenStandard';

export type PsychologyThemeId =
  | 'liefde'
  | 'gesprek'
  | 'respect'
  | 'grenzen'
  | 'rust'
  | 'signalen';

export interface PsychologyThemeMeta {
  id: PsychologyThemeId;
  label: string;
  shortLabel: string;
  description: string;
  defaultProp: BeatProp;
  tags: string[];
}

export const PSYCHOLOGY_THEMES: Record<PsychologyThemeId, PsychologyThemeMeta> = {
  liefde: {
    id: 'liefde',
    label: 'Liefde & aantrekkingskracht',
    shortLabel: 'Liefde',
    description: 'Hechting, aantrekkingskracht, schaarste en emotionele spanning in relaties.',
    defaultProp: 'heart',
    tags: ['shorts', 'psychology', 'attraction', 'dating', 'relationships'],
  },
  gesprek: {
    id: 'gesprek',
    label: 'Gesprekken & connectie',
    shortLabel: 'Gesprekken',
    description: 'Vloeiende gesprekken, nieuwsgierigheid opwekken en mensen laten openen.',
    defaultProp: 'speech',
    tags: ['shorts', 'psychology', 'communication', 'charisma', 'socialskills'],
  },
  respect: {
    id: 'respect',
    label: 'Respect & status',
    shortLabel: 'Respect',
    description: 'Autoriteit, rustige uitstraling en serieus genomen worden zonder schreeuwen.',
    defaultProp: 'crown',
    tags: ['shorts', 'psychology', 'respect', 'confidence', 'mindset'],
  },
  grenzen: {
    id: 'grenzen',
    label: 'Grenzen & manipulatie',
    shortLabel: 'Grenzen',
    description: 'Nee zeggen zonder schuldgevoel, respect afdwingen en manipulatie doorzien.',
    defaultProp: 'shield',
    tags: ['shorts', 'psychology', 'boundaries', 'selfrespect', 'mindset'],
  },
  rust: {
    id: 'rust',
    label: 'Piekeren & innerlijke rust',
    shortLabel: 'Rust',
    description: 'Overthinking stoppen, stress verlagen en mentaal stabiel blijven onder druk.',
    defaultProp: 'moon',
    tags: ['shorts', 'psychology', 'overthinking', 'calm', 'mentalhealth'],
  },
  signalen: {
    id: 'signalen',
    label: 'Lichaamstaal & stille signalen',
    shortLabel: 'Signalen',
    description: 'Micro-uitdrukkingen, stilte en onuitgesproken bedoelingen leren lezen.',
    defaultProp: 'eye',
    tags: ['shorts', 'psychology', 'bodylanguage', 'behavior', 'observing'],
  },
};

export const THEME_ORDER: PsychologyThemeId[] = [
  'liefde',
  'gesprek',
  'respect',
  'grenzen',
  'rust',
  'signalen',
];

const THEME_KEYWORDS: Record<PsychologyThemeId, string[]> = {
  liefde: [
    'love', 'liefde', 'date', 'dating', 'daten', 'crush', 'attract', 'attraction',
    'aantrek', 'chase', 'miss', 'missed', 'missen', 'romantic', 'romant', 'relatie',
    'relationship', 'heart', 'hart', 'text', 'texting', 'appje', 'appjes', 'needy',
    'flirt', 'chemistry', 'chemie', 'loyal', 'trouw', 'partner', 'ex', 'verliefd',
    'replaced', 'vervangen', 'jealous', 'jaloers', 'attachment', 'hechting',
  ],
  gesprek: [
    'talk', 'talking', 'praten', 'conversation', 'gesprek', 'small talk', 'boring',
    'saai', 'fun to talk', 'listen', 'luisteren', 'story', 'stories', 'verhaal',
    'impression', 'indruk', 'open up', 'understood', 'begrepen', 'awkward silence',
    'charisma', 'social', 'sociaal', 'like you', 'aardig',
  ],
  respect: [
    'respect', 'status', 'confident', 'confidence', 'zelfverzekerd', 'authority',
    'autoriteit', 'leader', 'leider', 'room', 'gewicht', 'weight', 'disrespect',
    'value', 'waarde', 'arrogant', 'calm voice', 'heated', 'disagreement', 'discussie',
    'earn instant', 'take seriously', 'serieus',
  ],
  grenzen: [
    'boundary', 'boundaries', 'grens', 'grenzen', 'guilt', 'guilty', 'schuldgevoel',
    'say no', 'nee zeggen', 'pleasing', 'pleasen', 'manipul', 'walk away', 'weglopen',
    'dignity', 'passive aggressive', 'passief', 'toxic', 'toxisch', 'confront',
    'rude', 'argument', 'ruzie', 'anger', 'boos',
  ],
  rust: [
    'overthink', 'overthinking', 'pieker', 'piekeren', 'night', 'nacht', 'sleep', 'slaap',
    'peace', 'inner peace', 'rust', 'stress', 'nervous system', 'approval', 'goedkeuring',
    'unbothered', 'pressure', 'druk', 'paralysis', 'uitstel', 'racing thoughts',
    'meditation', 'focus', 'anxious', 'angst', 'onrust',
  ],
  signalen: [
    'body language', 'lichaamstaal', 'signal', 'signals', 'signaal', 'signalen',
    'read people', 'mensen lezen', 'silence', 'stilte', 'silent', 'eye contact',
    'oogcontact', 'unspoken', 'unsaid', 'onuitgesproken', 'micro', 'decode', 'group',
    'trust', 'vertrouwen', 'lie', 'leugen', 'leverage', 'warmth', 'foot', 'voeten',
  ],
};

export function classifyPsychologyTheme(text: string): PsychologyThemeId {
  const low = ` ${String(text || '').toLowerCase()} `;
  let bestTheme: PsychologyThemeId = 'gesprek';
  let bestScore = 0;

  for (const theme of THEME_ORDER) {
    let score = 0;
    for (const kw of THEME_KEYWORDS[theme]) {
      if (low.includes(kw)) {
        score += kw.includes(' ') ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestTheme = theme;
    }
  }
  return bestTheme;
}

const STOP_WORDS = new Set([
  'how', 'to', 'without', 'why', 'what', 'when', 'where', 'which', 'who', 'whom',
  'your', 'you', 'they', 'them', 'their', 'people', 'person', 'anyone', 'everyone',
  'someone', 'someone', 'every', 'always', 'never', 'really', 'actually', 'fast',
  'instantly', 'instant', 'make', 'made', 'get', 'getting', 'being', 'been', 'be',
  'the', 'a', 'an', 'and', 'or', 'but', 'with', 'from', 'for', 'into', 'that',
  'this', 'than', 'then', 'about', 'in', 'on', 'at', 'of', 'by', 'as', 'do', 'does',
  'doe', 'hoe', 'wat', 'waarom', 'wanneer', 'wie', 'zonder', 'met', 'voor', 'van',
  'naar', 'een', 'het', 'de', 'dat', 'die', 'dit', 'als', 'dan', 'maar', 'ook',
  'je', 'jij', 'jou', 'jouw', 'ze', 'zij', 'hen', 'hun', 'mensen', 'iemand',
  'echt', 'altijd', 'nooit', 'snel', 'direct', 'vaak', 'soms', 'wordt', 'worden',
  'blijven', 'laat', 'laten', 'zorgt', 'gebeurt',
]);

const STEM_REPLACEMENTS: Array<[RegExp, string]> = [
  [/overthinking|overthink|piekeren|piekert/g, 'overthink'],
  [/boundaries|boundary|grenzen|grens/g, 'boundari'],
  [/attraction|attracted|attract|aantrekkingskracht|aantrekken/g, 'attract'],
  [/conversations|conversation|gesprekken|gesprek/g, 'convers'],
  [/relationships|relationship|relaties|relatie/g, 'relation'],
  [/respecting|respected|respect|respecteren/g, 'respect'],
  [/confidence|confident|zelfverzekerdheid|zelfverzekerd/g, 'confid'],
  [/silently|silence|silent|stilte|stiltes/g, 'silenc'],
  [/ignoring|ignored|ignore|negeren|negeert/g, 'ignor'],
  [/texting|texted|texts|text|appjes|appje|appen/g, 'text'],
  [/missing|missed|miss|missen|mist/g, 'miss'],
  [/listening|listened|listen|luisteren|luistert/g, 'listen'],
  [/talking|talked|talk|praten|praat/g, 'talk'],
  [/pleasing|pleased|please|pleasen/g, 'pleas'],
  [/disrespectful|disrespect|respectloos/g, 'disrespect'],
  [/manipulative|manipulating|manipulation|manipulate|manipulatie|manipuleren/g, 'manipul'],
  [/guilty|guilt|schuldgevoel/g, 'guilt'],
  [/awkwardly|awkward|ongemakkelijk/g, 'awkward'],
  [/nervousness|nervous|onzeker/g, 'nervous'],
  [/signals|signal|signaal|signalen/g, 'signal'],
  [/arguing|arguments|argument|ruzie/g, 'argu'],
  [/chasing|chased|chase|achtervolg/g, 'chase'],
  [/love|liefde|verliefd/g, 'love'],
  [/calmly|calm|kalm|rustig/g, 'calm'],
  [/reading|read|lezen/g, 'read'],
  [/boring|bored|saai/g, 'bor'],
  [/trying|tries|try|proberen/g, 'try'],
  [/hard/g, 'hard'],
];

function stemWord(word: string): string {
  let w = word.toLowerCase().trim();
  for (const [pattern, target] of STEM_REPLACEMENTS) {
    w = w.replace(pattern, target);
  }
  if (w.length > 5) {
    w = w.replace(/(ing|tion|ment|ness|less|able|ful|elijk|heid|en)$/i, '');
  }
  return w;
}

export function normalizeTopicTokens(text: string): string[] {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9à-ÿ\s]/gi, ' ');
  const parts = cleaned.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (const raw of parts) {
    if (raw.length < 2 || STOP_WORDS.has(raw)) continue;
    const stemmed = stemWord(raw);
    if (stemmed.length >= 2 && !STOP_WORDS.has(stemmed)) {
      tokens.push(stemmed);
    }
  }
  return Array.from(new Set(tokens));
}

export function computeTitleSimilarity(a: string, b: string): {
  score: number;
  sharedTokens: string[];
} {
  const normA = String(a || '').toLowerCase().replace(/[^a-z0-9à-ÿ\s]/gi, ' ').replace(/\s+/g, ' ').trim();
  const normB = String(b || '').toLowerCase().replace(/[^a-z0-9à-ÿ\s]/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return { score: 0, sharedTokens: [] };
  if (normA === normB) return { score: 1, sharedTokens: normalizeTopicTokens(normA) };
  if (
    (normA.length >= 16 && normB.includes(normA)) ||
    (normB.length >= 16 && normA.includes(normB))
  ) {
    return { score: 0.92, sharedTokens: normalizeTopicTokens(normA) };
  }

  const tokA = normalizeTopicTokens(normA);
  const tokB = normalizeTopicTokens(normB);
  if (tokA.length === 0 || tokB.length === 0) return { score: 0, sharedTokens: [] };

  const setB = new Set(tokB);
  const shared = tokA.filter((t) => setB.has(t));
  const unionSize = new Set([...tokA, ...tokB]).size;
  const jaccard = unionSize > 0 ? shared.length / unionSize : 0;
  const containment = shared.length / Math.min(tokA.length, tokB.length);
  const blended = 0.55 * jaccard + 0.45 * containment;

  return { score: Number(blended.toFixed(3)), sharedTokens: shared };
}

export interface ExistingTitleMatch {
  matchedTitle: string;
  similarity: number;
  source: 'youtube' | 'studio';
  sharedTokens: string[];
}

export function findClosestExistingMatch(
  candidateText: string,
  snapshots: YoutubeShortMetric[],
  videos: Array<Pick<ExplainerVideoRow, 'title' | 'status'>> = [],
  threshold = 0.46,
): ExistingTitleMatch | null {
  let best: ExistingTitleMatch | null = null;
  const candidates: Array<{ title: string; source: 'youtube' | 'studio' }> = [];

  for (const s of snapshots) {
    if (s.title && s.title.trim()) {
      candidates.push({ title: s.title.trim(), source: 'youtube' });
    }
  }
  for (const v of videos) {
    if (v.title && v.title.trim()) {
      candidates.push({ title: v.title.trim(), source: 'studio' });
    }
  }

  for (const existing of candidates) {
    const sim = computeTitleSimilarity(candidateText, existing.title);
    if (sim.score >= threshold && (!best || sim.score > best.similarity)) {
      best = {
        matchedTitle: existing.title,
        similarity: sim.score,
        source: existing.source,
        sharedTokens: sim.sharedTokens,
      };
    }
  }
  return best;
}

export interface ThemePerformanceStat {
  theme: PsychologyThemeId;
  label: string;
  shortLabel: string;
  count: number;
  avgViews: number;
  avgEngagedViews: number | null;
  avgApv: number | null;
  rawScore: number;
  smoothedScore: number;
  confidence: 'ongetest' | 'voorzichtig' | 'bewezen';
  shareAdvice: string;
}

export interface ThemeAnalysisSummary {
  themes: ThemePerformanceStat[];
  leadingTheme: ThemePerformanceStat | null;
  underTestedThemes: ThemePerformanceStat[];
  channelMeanScore: number;
  headline: string;
  cautionNote: string;
}

function scoreSnapshot(s: YoutubeShortMetric): number {
  const viewScore = Math.log10(Math.max(10, s.views || 0)) * 20;
  const engRate =
    typeof s.engagedViews === 'number' && s.views > 0
      ? Math.min(1, s.engagedViews / s.views)
      : null;
  const apvBonus =
    typeof s.avgViewPercentage === 'number'
      ? Math.min(40, Math.max(0, (s.avgViewPercentage / 100) * 32))
      : 14;
  const engBonus = engRate !== null ? engRate * 14 : 6;
  return viewScore + apvBonus + engBonus;
}

/**
 * Bayesian shrinkage scoring per psychology theme.
 * Keeps prior weight k = 3 so one lucky video gently nudges direction without
 * jumping head-over-heels ("niet halsoverkop") into a single category.
 */
export function analyzeThemePerformance(
  snapshots: YoutubeShortMetric[],
): ThemeAnalysisSummary {
  const valid = snapshots.filter((s) => (s.title || '').trim().length > 0);
  const priorK = 3;

  if (valid.length === 0) {
    const emptyStats: ThemePerformanceStat[] = THEME_ORDER.map((theme) => ({
      theme,
      label: PSYCHOLOGY_THEMES[theme].label,
      shortLabel: PSYCHOLOGY_THEMES[theme].shortLabel,
      count: 0,
      avgViews: 0,
      avgEngagedViews: null,
      avgApv: null,
      rawScore: 55,
      smoothedScore: 55,
      confidence: 'ongetest',
      shareAdvice: 'Nog niet getest — goed startthema om data op te bouwen.',
    }));
    return {
      themes: emptyStats,
      leadingTheme: null,
      underTestedThemes: emptyStats,
      channelMeanScore: 55,
      headline: 'Nog geen geposte Shorts per thema geanalyseerd.',
      cautionNote:
        'We starten gebalanceerd over verschillende psychologische invalshoeken zodat je rustig ontdekt wat jouw kijkers pakt.',
    };
  }

  const allScores = valid.map(scoreSnapshot);
  const channelMean =
    allScores.reduce((acc, v) => acc + v, 0) / Math.max(1, allScores.length);

  const grouped: Record<PsychologyThemeId, YoutubeShortMetric[]> = {
    liefde: [],
    gesprek: [],
    respect: [],
    grenzen: [],
    rust: [],
    signalen: [],
  };
  for (const snap of valid) {
    const theme = classifyPsychologyTheme(snap.title);
    grouped[theme].push(snap);
  }

  const stats: ThemePerformanceStat[] = THEME_ORDER.map((theme) => {
    const rows = grouped[theme];
    const count = rows.length;
    const avgViews =
      count > 0 ? Math.round(rows.reduce((sum, r) => sum + (r.views || 0), 0) / count) : 0;
    const engRows = rows.filter((r) => typeof r.engagedViews === 'number');
    const avgEngagedViews =
      engRows.length > 0
        ? Math.round(
            engRows.reduce((sum, r) => sum + (r.engagedViews || 0), 0) / engRows.length,
          )
        : null;
    const apvRows = rows.filter((r) => typeof r.avgViewPercentage === 'number');
    const avgApv =
      apvRows.length > 0
        ? Number(
            (
              apvRows.reduce((sum, r) => sum + (r.avgViewPercentage || 0), 0) /
              apvRows.length
            ).toFixed(1),
          )
        : null;

    const rawScore =
      count > 0
        ? Number(
            (
              rows.reduce((sum, r) => sum + scoreSnapshot(r), 0) / count
            ).toFixed(1),
          )
        : Number(channelMean.toFixed(1));

    const sumScore = rows.reduce((sum, r) => sum + scoreSnapshot(r), 0);
    const smoothedScore = Number(
      ((sumScore + priorK * channelMean) / (count + priorK)).toFixed(1),
    );
    const confidence: ThemePerformanceStat['confidence'] =
      count === 0 ? 'ongetest' : count < 3 ? 'voorzichtig' : 'bewezen';

    const shareAdvice =
      count === 0
        ? 'Nog niet getest — 1 testvideo helpt bepalen of dit aanslaat.'
        : confidence === 'voorzichtig'
          ? `Eerste signaal (${count} Short${count > 1 ? 's' : ''}, gem. ${avgViews.toLocaleString('nl-NL')} views) — we sturen hier voorzichtig op bij.`
          : `${count} Shorts getest (gem. ${avgViews.toLocaleString('nl-NL')} views${avgApv !== null ? `, ${avgApv}% APV` : ''}).`;

    return {
      theme,
      label: PSYCHOLOGY_THEMES[theme].label,
      shortLabel: PSYCHOLOGY_THEMES[theme].shortLabel,
      count,
      avgViews,
      avgEngagedViews,
      avgApv,
      rawScore,
      smoothedScore,
      confidence,
      shareAdvice,
    };
  });

  const sorted = [...stats].sort((a, b) => {
    if (b.smoothedScore !== a.smoothedScore) return b.smoothedScore - a.smoothedScore;
    return b.avgViews - a.avgViews;
  });

  const tested = sorted.filter((s) => s.count > 0);
  const leadingTheme = tested[0] ?? null;
  const runnerUp = tested[1] ?? null;
  const underTestedThemes = stats.filter((s) => s.count <= 1);

  let headline = 'Psychologie-verdeling in evenwicht.';
  let cautionNote =
    'Elke nieuwe reeks combineert bewezen onderwerpen met één bewust test-thema zodat je niet blijft hangen in één kunstje.';

  if (leadingTheme && runnerUp) {
    const viewRatio =
      runnerUp.avgViews > 0 ? leadingTheme.avgViews / runnerUp.avgViews : 1;
    if (leadingTheme.count < 3) {
      headline = `${leadingTheme.label} staat voorlopig bovenaan (${leadingTheme.avgViews.toLocaleString('nl-NL')} gem. views bij ${leadingTheme.count} Short${leadingTheme.count > 1 ? 's' : ''}).`;
      cautionNote = `Omdat dit thema nog maar ${leadingTheme.count}× is getest, leunt het systeem hier voorzichtig naartoe en test daarnaast ${underTestedThemes[0]?.shortLabel ?? runnerUp.shortLabel}.`;
    } else if (viewRatio >= 1.35) {
      headline = `${leadingTheme.label} presteert sterker (${leadingTheme.avgViews.toLocaleString('nl-NL')} vs ${runnerUp.avgViews.toLocaleString('nl-NL')} gem. views bij ${runnerUp.shortLabel}).`;
      cautionNote = `Suggesties leunen daarom vaker richting ${leadingTheme.shortLabel}, maar we bewaren ruimte voor variatie en één nieuw experiment.`;
    } else {
      headline = `${leadingTheme.label} en ${runnerUp.label} liggen dicht bij elkaar.`;
      cautionNote = 'We verdiepen beide richtingen en blijven ongeteste psychologische vragen meenemen.';
    }
  } else if (leadingTheme) {
    headline = `${leadingTheme.label} heeft ${leadingTheme.count} geposte Short${leadingTheme.count > 1 ? 's' : ''} (${leadingTheme.avgViews.toLocaleString('nl-NL')} gem. views).`;
    cautionNote = 'Er worden bewust nieuwe psychologische invalshoeken naast gezet om sneller winnaars te vinden.';
  }

  return {
    themes: sorted,
    leadingTheme,
    underTestedThemes,
    channelMeanScore: Number(channelMean.toFixed(1)),
    headline,
    cautionNote,
  };
}

export type SceneFlavor =
  | 'attraction_pull'
  | 'conversation_spark'
  | 'authority_stance'
  | 'boundary_exit'
  | 'mind_calm'
  | 'micro_signal';

export interface QuestionHookBlueprint {
  id: string;
  theme: PsychologyThemeId;
  question: string;
  hookTitle: string;
  hookAngleEn: string;
  mistakeEn: string;
  mistakeNl: string;
  mechanismEn: string;
  mechanismNl: string;
  shiftEn: string;
  shiftNl: string;
  payoffEn: string;
  payoffNl: string;
  sceneFlavor: SceneFlavor;
}

export const QUESTION_BANK: QuestionHookBlueprint[] = [
  // LIEFDE & AANTREKKINGSKRACHT (7)
  {
    id: 'liefde-chase',
    theme: 'liefde',
    question: 'Waarom verliezen mensen interesse zodra je altijd meteen beschikbaar bent?',
    hookTitle: 'How To Make Them Chase You (Without Playing Games)',
    hookAngleEn: 'make someone chase your presence naturally',
    mistakeEn: 'Most people reply in three seconds and drop every plan to seem caring.',
    mistakeNl: 'Veel mensen reageren direct en zeggen alles af om maar lief te lijken.',
    mechanismEn: 'When your time feels guaranteed, the brain stops registering value.',
    mechanismNl: 'Zodra jouw tijd vanzelfsprekend voelt, ziet het brein er minder waarde in.',
    shiftEn: 'Keep your own rhythm and give warm attention only when you truly arrive.',
    shiftNl: 'Houd je eigen ritme vast en geef pas volle aandacht als je er echt bent.',
    payoffEn: 'They start protecting your time and leaning toward you first.',
    payoffNl: 'De ander gaat jouw tijd bewaken en zoekt zelf sneller toenadering.',
    sceneFlavor: 'attraction_pull',
  },
  {
    id: 'liefde-text-tension',
    theme: 'liefde',
    question: 'Welk klein detail in een appje maakt dat iemand aan je blijft denken?',
    hookTitle: 'How To Text With Subtle Tension (Without Being Needy)',
    hookAngleEn: 'send texts that linger in their mind',
    mistakeEn: 'Sending five dry questions in a row feels like a chore to answer.',
    mistakeNl: 'Vijf losse vragen achter elkaar sturen voelt voor de ander als een verplichting.',
    mechanismEn: 'Curiosity stays alive when a message leaves one warm picture unfinished.',
    mechanismNl: 'Nieuwsgierigheid blijft hangen zodra een bericht één warm beeld openlaat.',
    shiftEn: 'Share one specific callback from your last moment, then step back calmly.',
    shiftNl: 'Noem één concreet moment van jullie laatst samen en leg daarna je telefoon weg.',
    payoffEn: 'Their mind keeps replaying your voice long after locking the screen.',
    payoffNl: 'Diegene blijft nog uren aan jouw woorden denken nadat het scherm uit is.',
    sceneFlavor: 'attraction_pull',
  },
  {
    id: 'liefde-emotional-pull',
    theme: 'liefde',
    question: 'Waarom voelt liefde soms sterker na één rustige stap terug dan na extra moeite?',
    hookTitle: 'How To Spark Deeper Emotional Attraction (Without Chasing Anyone)',
    hookAngleEn: 'spark deep emotional attraction without chasing',
    mistakeEn: 'When someone pulls back slightly, panic tells you to push twice as hard.',
    mistakeNl: 'Zodra iemand iets afstand neemt, duwt onzekerheid je vaak om harder te trekken.',
    mechanismEn: 'Emotional breathing room lets someone actually notice what you bring.',
    mechanismNl: 'Emotionele ruimte zorgt dat iemand pas echt voelt wat jij toevoegt.',
    shiftEn: 'Smile warmly, take one calm step back, and let them cross the room.',
    shiftNl: 'Glimlach rustig, doe één stap terug en laat de ander het laatste stukje lopen.',
    payoffEn: 'Real closeness grows only when both people choose to step forward.',
    payoffNl: 'Echte aantrekkingskracht groeit pas wanneer allebei vrijwillig naar elkaar toe stappen.',
    sceneFlavor: 'attraction_pull',
  },
  {
    id: 'liefde-fake-interest',
    theme: 'liefde',
    question: 'Hoe zie je het verschil tussen échte liefde en alleen aandacht willen?',
    hookTitle: 'How To Spot Fake Romantic Interest (Without Getting Hurt)',
    hookAngleEn: 'spot fake romantic interest early on',
    mistakeEn: 'Listening only to sweet midnight promises hides who shows up in daylight.',
    mistakeNl: 'Alleen luisteren naar lieve appjes laat niet zien wie er overdag echt voor je staat.',
    mechanismEn: 'Attention seekers love your reaction; genuine affection invests in your reality.',
    mechanismNl: 'Aandachtzoekers jagen op jouw reactie; echte liefde investeert in jouw dagelijks leven.',
    shiftEn: 'Watch whether their effort stays consistent when nothing is in it for them.',
    shiftNl: 'Let op of hun moeite blijft bestaan op momenten dat ze niets van je nodig hebben.',
    payoffEn: 'Clarity arrives fast once you weigh patterns instead of sweet words.',
    payoffNl: 'Zodra je gedrag volgt in plaats van beloftes, zie je direct waar je staat.',
    sceneFlavor: 'attraction_pull',
  },
  {
    id: 'liefde-missed',
    theme: 'liefde',
    question: 'Wat triggert onbewust het gevoel dat iemand jou begint te missen?',
    hookTitle: 'How To Be Missed Every Day (Without Texting First)',
    hookAngleEn: 'make someone genuinely miss your presence',
    mistakeEn: 'Double-checking every hour erases the contrast that creates longing.',
    mistakeNl: 'Elk uur iets sturen haalt precies het gemis weg waar spanning uit ontstaat.',
    mechanismEn: 'People miss the specific emotional feeling they only experience around you.',
    mechanismNl: 'Mensen missen niet jouw berichten, maar het unieke gevoel dat ze bij jou ervaren.',
    shiftEn: 'End good moments right at their peak instead of dragging them out.',
    shiftNl: 'Rond fijne momenten af op het hoogtepunt in plaats van ze leeg te trekken.',
    payoffEn: 'That unfinished warmth pulls their thoughts straight back to you.',
    payoffNl: 'Dat onafgemaakte warme gevoel trekt hun gedachten vanzelf terug naar jou.',
    sceneFlavor: 'attraction_pull',
  },
  {
    id: 'liefde-replaced',
    theme: 'liefde',
    question: 'Waarom worden juist de liefste partners vaak als vanzelfsprekend gezien?',
    hookTitle: 'How To Stop Being Easily Replaced (Without Turning Cold)',
    hookAngleEn: 'keep high emotional value in relationships',
    mistakeEn: 'Swallowing every hurt just to keep peace slowly trains someone to neglect you.',
    mistakeNl: 'Elke pijn inslikken voor de lieve vrede leert de ander dat jouw grens buigzaam is.',
    mechanismEn: 'Warmth without standards feels soft; warmth with standards feels unforgettable.',
    mechanismNl: 'Liefde zonder eigen maatstaf voelt vrijblijvend; warmte met ruggengraat maakt indruk.',
    shiftEn: 'Name what hurts calmly once, then protect your peace through action.',
    shiftNl: 'Benoem rustig één keer wat schuurt en laat daarna aan je houding zien dat je meent wat je zegt.',
    payoffEn: 'Real respect and tenderness return together.',
    payoffNl: 'Zo komen respect en oprechte warmte allebei terug in de relatie.',
    sceneFlavor: 'attraction_pull',
  },
  {
    id: 'liefde-date-chem',
    theme: 'liefde',
    question: 'Hoe verandert één onverwachte vraag een standaard date in echte chemie?',
    hookTitle: 'How To Create Unforgettable Date Chemistry (Without Trying Hard)',
    hookAngleEn: 'create real chemistry on a date',
    mistakeEn: 'Interviewing each other about work and hobbies kills romantic tension fast.',
    mistakeNl: 'Elkaar uithoren over werk en woonplaats dooft romantische spanning meteen.',
    mechanismEn: 'Attraction sparks through playful teasing and shared emotion, not a resume.',
    mechanismNl: 'Chemie ontstaat door speelse plagerij en gedeelde emotie, niet door een cv-gesprek.',
    shiftEn: 'Lean in closer, drop a playful guess about their personality, and pause.',
    shiftNl: 'Leun iets dichterbij, maak een speelse gok over hoe iemand écht is en wacht lachend af.',
    payoffEn: 'The air shifts from polite small talk to real butterflies.',
    payoffNl: 'Binnen seconden verandert beleefd gepraat in echte kriebels.',
    sceneFlavor: 'attraction_pull',
  },

  // GESPREKKEN & CONNECTIE (7)
  {
    id: 'gesprek-fun',
    theme: 'gesprek',
    question: 'Waarom klappen mensen dicht als je gesprekken op een vragenvuur lijken?',
    hookTitle: 'How To Be Fun To Talk To (Without Being Boring)',
    hookAngleEn: 'make conversations playful instead of an interview',
    mistakeEn: 'Stacking question after question turns a talk into an exhausting exam.',
    mistakeNl: 'De ene vraag na de andere stapelen maakt een gesprek al snel een verhoor.',
    mechanismEn: 'People relax when you trade a short reaction before asking the next thing.',
    mechanismNl: 'Mensen ontspannen pas zodra jij eerst een eigen reactie of gevoel teruggeeft.',
    shiftEn: 'Replace your next question with a playful observation about what they just said.',
    shiftNl: 'Vervang je volgende vraag door één korte observatie over wat de ander net zei.',
    payoffEn: 'Suddenly they open up and start enjoying every minute with you.',
    payoffNl: 'Plotseling gaan ze mee in je energie en voelt praten met jou moeiteloos.',
    sceneFlavor: 'conversation_spark',
  },
  {
    id: 'gesprek-smalltalk',
    theme: 'gesprek',
    question: 'Welke kleine reactie breekt binnen drie seconden het ijs bij vreemden?',
    hookTitle: 'How To Start Natural Small Talk (Without Feeling Awkward)',
    hookAngleEn: 'start natural conversations with strangers effortlessly',
    mistakeEn: 'Waiting for a clever opening line traps you inside your own head.',
    mistakeNl: 'Wachten op een geniale openingszin zet je alleen maar vast in je eigen hoofd.',
    mechanismEn: 'Shared surroundings already give you permission to speak without pressure.',
    mechanismNl: 'De gedeelde ruimte om je heen is al genoeg reden om zonder druk iets te zeggen.',
    shiftEn: 'Comment lightly on one detail right in front of both of you, with relaxed shoulders.',
    shiftNl: 'Benoem ontspannen één klein ding dat jullie allebei zien, zonder iets terug te verwachten.',
    payoffEn: 'Defenses drop before anyone even thinks about being shy.',
    payoffNl: 'De spanning zakt weg voordat iemand er erg in heeft.',
    sceneFlavor: 'conversation_spark',
  },
  {
    id: 'gesprek-understood',
    theme: 'gesprek',
    question: 'Hoe voelt iemand zich diep begrepen terwijl jij bijna geen advies geeft?',
    hookTitle: 'How To Make People Feel Understood (Without Giving Advice)',
    hookAngleEn: 'make anyone feel deeply understood quickly',
    mistakeEn: 'Jumping straight to solutions makes the other person feel unheard.',
    mistakeNl: 'Metéén met oplossingen komen geeft de ander het gevoel dat hun emotie wordt overgeslagen.',
    mechanismEn: 'Naming the emotion behind their words unlocks instant trust.',
    mechanismNl: 'Het gevoel achter iemands verhaal benoemen geeft direct diep vertrouwen.',
    shiftEn: 'Echo the feeling in five plain words and nod once slowly.',
    shiftNl: 'Vat in vijf simpele woorden samen hoe dat moet voelen en knik rustig.',
    payoffEn: 'They feel closer to you than to people who talked for an hour.',
    payoffNl: 'Ze voelen zich meteen dichter bij jou dan bij mensen die een uur advies gaven.',
    sceneFlavor: 'conversation_spark',
  },
  {
    id: 'gesprek-impression',
    theme: 'gesprek',
    question: 'Wat doe je in vijf seconden waardoor mensen jouw energie lang onthouden?',
    hookTitle: 'How To Leave A Lasting Impression (Without Showing Off)',
    hookAngleEn: 'leave an unforgettable first impression naturally',
    mistakeEn: 'Bragging about achievements screams insecurity rather than confidence.',
    mistakeNl: 'Opscheppen over successen straalt vaak onzekerheid uit in plaats van kracht.',
    mechanismEn: 'Warm curiosity about the other person makes them associate you with pride.',
    mechanismNl: 'Oprechte nieuwsgierigheid geeft de ander een goed gevoel over zichzelf — en daarmee over jou.',
    shiftEn: 'Hold genuine eye contact, greet them by name once, and lower your tone slightly.',
    shiftNl: 'Maak rustig oogcontact, gebruik één keer iemands naam en spreek iets lager.',
    payoffEn: 'They walk away remembering how good it felt to talk with you.',
    payoffNl: 'Diegene loopt weg met het gevoel dat een gesprek met jou bijzonder fijn was.',
    sceneFlavor: 'conversation_spark',
  },
  {
    id: 'gesprek-stories',
    theme: 'gesprek',
    question: 'Waarom klinken sommige gewone verhalen direct boeiend voor een hele groep?',
    hookTitle: 'How To Tell Stories People Love (Without Exaggerating Facts)',
    hookAngleEn: 'tell everyday stories that captivate everyone',
    mistakeEn: 'Starting with ten minutes of boring background ruins the punchline early.',
    mistakeNl: 'Beginnen met eindeloze context zorgt dat iedereen afhaakt vóór de clou komt.',
    mechanismEn: 'A brain locks onto tension, not chronology.',
    mechanismNl: 'Het brein haakt alleen aan op spanning, niet op een opsomming van feiten.',
    shiftEn: 'Open right in the middle of the awkward moment, then reveal how it happened.',
    shiftNl: 'Begin midden in het gekke moment zelf en leg daarna pas kort uit hoe het kwam.',
    payoffEn: 'Every pair of eyes stays fixed until your last word.',
    payoffNl: 'Zo blijven alle ogen gericht op jouw verhaal tot je laatste zin.',
    sceneFlavor: 'conversation_spark',
  },
  {
    id: 'gesprek-awkward',
    theme: 'gesprek',
    question: 'Hoe red je een plotseling stilgevallen gesprek zonder ongemakkelijke grapjes?',
    hookTitle: 'How To Save An Awkward Silence (Without Panic Talking)',
    hookAngleEn: 'turn awkward pauses into warm connection',
    mistakeEn: 'Blurting random trivia just to kill quiet air makes tension obvious.',
    mistakeNl: 'Uit paniek willekeurige feitjes roepen vergroot het ongemak juist meteen.',
    mechanismEn: 'Calmly acknowledging the quiet moment signals total social comfort.',
    mechanismNl: 'Rustig blijven tijdens de pauze laat zien dat jij je sociaal volledig op je gemak voelt.',
    shiftEn: 'Hold an easy half-smile for two seconds, then pick up the most interesting thread.',
    shiftNl: 'Glimlach twee tellen ontspannen en pak dan het leukste eerdere onderwerp weer op.',
    payoffEn: 'Silence turns from tension into comfortable breathing room.',
    payoffNl: 'De stilte verandert direct van spanning naar een ontspannen ademruimte.',
    sceneFlavor: 'conversation_spark',
  },
  {
    id: 'gesprek-openup',
    theme: 'gesprek',
    question: 'Welke rustige gewoonte zorgt dat mensen jou uit zichzelf eerlijke geheimen vertellen?',
    hookTitle: 'How To Make People Open Up (Without Forcing Answers)',
    hookAngleEn: 'encourage honest conversation without prying',
    mistakeEn: 'Pushing someone for details closes every emotional door on the spot.',
    mistakeNl: 'Blijven doorvragen naar details sluit bij de ander meteen elke deur.',
    mechanismEn: 'People share deeper truths when you offer a safe two-second pause after they finish.',
    mechanismNl: 'Mensen vertellen hun echte verhaal pas in de twee seconden stilte nádat ze uitgesproken zijn.',
    shiftEn: 'Wait two calm heartbeats after their sentence before saying anything.',
    shiftNl: 'Wacht twee rustige tellen nadat ze klaar zijn voordat jij reageert.',
    payoffEn: 'They almost always add the real truth right after.',
    payoffNl: 'Bijna altijd komt vlak daarna pas wat er werkelijk speelt.',
    sceneFlavor: 'conversation_spark',
  },

  // RESPECT & STATUS (7)
  {
    id: 'respect-instant',
    theme: 'respect',
    question: 'Waarom verlies je onbedoeld respect zodra je elk besluit uitgebreid gaat verdedigen?',
    hookTitle: 'How To Earn Instant Deep Respect (Without Being Loud)',
    hookAngleEn: 'command deep respect through quiet steadiness',
    mistakeEn: 'Over-explaining your choices sounds like you are begging for permission.',
    mistakeNl: 'Je keuzes eindeloos verdedigen klinkt alsof je om toestemming vraagt.',
    mechanismEn: 'High-status posture stays clear, brief, and unafraid of a pause.',
    mechanismNl: 'Echte autoriteit is helder, kort en niet bang voor een stilte achteraf.',
    shiftEn: 'State your point cleanly once and close your mouth calmly.',
    shiftNl: 'Zeg één keer rustig hoe je erin staat en houd daarna je lippen ontspannen op elkaar.',
    payoffEn: 'The room adjusts to your pace within seconds.',
    payoffNl: 'De hele ruimte past zich binnen seconden aan jouw tempo aan.',
    sceneFlavor: 'authority_stance',
  },
  {
    id: 'respect-room',
    theme: 'respect',
    question: 'Wat ziet een kamer binnen één seconde aan je houding vóór je iets zegt?',
    hookTitle: 'How To Command A Quiet Room (Without Saying Anything)',
    hookAngleEn: 'carry quiet authority before speaking',
    mistakeEn: 'Rushing through the doorway with tight shoulders whispers anxiety.',
    mistakeNl: 'Gehast binnenlopen met opgetrokken schouders straalt direct haast en onrust uit.',
    mechanismEn: 'Controlled movement tells every nervous system in the room you belong there.',
    mechanismNl: 'Beheerste beweging laat elk brein in de kamer meteen zien dat jij op je plek bent.',
    shiftEn: 'Slow your walk by ten percent, drop your shoulders, and scan the room smoothly.',
    shiftNl: 'Vertraag je pas iets, laat je schouders zakken en kijk de ruimte rustig rond.',
    payoffEn: 'Eyes turn toward you before you speak your first word.',
    payoffNl: 'Mensen kijken je aan nog voordat je één woord hebt uitgesproken.',
    sceneFlavor: 'authority_stance',
  },
  {
    id: 'respect-voice',
    theme: 'respect',
    question: 'Waarom klinken sommige mensen direct zelfverzekerd door alleen het einde van hun zin?',
    hookTitle: 'How To Sound Calm And Confident (Without Faking It)',
    hookAngleEn: 'project calm vocal confidence immediately',
    mistakeEn: 'Raising your pitch at the end turns every statement into a nervous question.',
    mistakeNl: 'Aan het eind van je zin omhoog gaan met je stem maakt van elke mening een twijfelvraag.',
    mechanismEn: 'A downward tone signals certainty deep in the listener brain.',
    mechanismNl: 'Een dalende stemtoon aan het eind van je zin geeft het brein meteen zekerheid.',
    shiftEn: 'Drop your inflection gently on the last two words of every key point.',
    shiftNl: 'Laat je toon op de laatste twee woorden rustig zakken in plaats van omhoog.',
    payoffEn: 'People listen closer and challenge you half as much.',
    payoffNl: 'Mensen luisteren aandachtiger en twijfelen veel minder snel aan je woorden.',
    sceneFlavor: 'authority_stance',
  },
  {
    id: 'respect-heated',
    theme: 'respect',
    question: 'Hoe blijf je het sterkst tijdens een verhitte discussie zonder je stem te verheffen?',
    hookTitle: 'How To Handle Heated Disagreements Calmly (Without Losing Cool)',
    hookAngleEn: 'stay grounded in tense arguments',
    mistakeEn: 'Matching someone else anger makes both of you look out of control.',
    mistakeNl: 'Net zo hard terugschreeuwen zorgt dat allebei de regie kwijt lijken.',
    mechanismEn: 'Whoever keeps the slowest breathing automatically steers the room.',
    mechanismNl: 'Degene met de kalmste ademhaling neemt vanzelf de leiding in een conflict.',
    shiftEn: 'Speak twenty percent softer than the angry voice across from you.',
    shiftNl: 'Ga twintig procent zachter en langzamer praten zodra de ander zijn stem verheft.',
    payoffEn: 'They feel their own noise and slow down to hear you.',
    payoffNl: 'Ze horen opeens hun eigen volume en schakelen vanzelf een tandje terug.',
    sceneFlavor: 'authority_stance',
  },
  {
    id: 'respect-value',
    theme: 'respect',
    question: 'Waarom voelt echte zelfwaarde totaal anders dan arrogantie in de ogen van anderen?',
    hookTitle: 'How To Project Quiet High Value (Without Acting Arrogant)',
    hookAngleEn: 'show quiet confidence without arrogance',
    mistakeEn: 'Comparing yourself out loud reveals how badly you need applause.',
    mistakeNl: 'Jezelf voortdurend vergelijken of bewijzen laat zien hoe hard je applaus zoekt.',
    mechanismEn: 'True security has enough spare warmth to lift other people up.',
    mechanismNl: 'Echte eigenwaarde heeft rust genoeg om anderen ruimte en waardering te gunnen.',
    shiftEn: 'Celebrate others openly while holding steady standards for yourself.',
    shiftNl: 'Geef anderen ruim complimenten terwijl je zelf kalm vasthoudt aan je eigen standaard.',
    payoffEn: 'Both warmth and respect lock around your name.',
    payoffNl: 'Zo koppel je warmte en respect tegelijk aan wie je bent.',
    sceneFlavor: 'authority_stance',
  },
  {
    id: 'respect-disrespect',
    theme: 'respect',
    question: 'Welke reactie op een subtiele steek onder water herstelt meteen jouw respect?',
    hookTitle: 'How To Shut Down Subtle Disrespect (Without Starting Drama)',
    hookAngleEn: 'stop subtle disrespect cleanly on the spot',
    mistakeEn: 'Laughing politely at a hurtful joke invites the next bigger jab.',
    mistakeNl: 'Beleefd meelachen met een vervelende grap nodigt meteen uit tot de volgende.',
    mechanismEn: 'Quiet neutrality forces the joke-teller to sit with their own awkwardness.',
    mechanismNl: 'Een kalme stilte dwingt de ander om in zijn eentje met zijn ongemakkelijke grap te blijven zitten.',
    shiftEn: 'Look calmly at them, keep a flat face, and ask: "What did you mean by that?"',
    shiftNl: 'Kijk iemand rustig aan zonder te glimlachen en vraag kalm: "Wat bedoelde je daarmee?"',
    payoffEn: 'They scramble to backtrack while everyone respects your composure.',
    payoffNl: 'Diegene krabbelt meteen terug terwijl iedereen ziet dat je stevig staat.',
    sceneFlavor: 'authority_stance',
  },
  {
    id: 'respect-weight',
    theme: 'respect',
    question: 'Hoe krijg je vaker je punt erdoorheen door juist minder zinnen te gebruiken?',
    hookTitle: 'How To Speak With Real Weight (Without Talking More)',
    hookAngleEn: 'make fewer words carry twice the weight',
    mistakeEn: 'Wrapping one strong idea inside five nervous disclaimers weakens it.',
    mistakeNl: 'Één sterk idee verpakken in vijf twijfelzinnetjes haalt alle kracht eruit.',
    mechanismEn: 'Scarcity of words makes people treat every sentence like a headline.',
    mechanismNl: 'Wie zuinig praat, maakt van iedere zin automatisch iets belangrijks.',
    shiftEn: 'Wait until the main points pass, then drop one crisp bottom-line insight.',
    shiftNl: 'Laat anderen eerst uitpraten en geef daarna één heldere kernzin.',
    payoffEn: 'Everyone stops scrolling notes and leans toward your view.',
    payoffNl: 'Iedereen kijkt op en neemt jouw samenvatting meteen over.',
    sceneFlavor: 'authority_stance',
  },

  // GRENZEN & MANIPULATIE (7)
  {
    id: 'grenzen-no',
    theme: 'grenzen',
    question: 'Waarom zeggen we toch "ja" als ons hele lichaam "nee" schreeuwt?',
    hookTitle: 'How To Say No With Calm (Without Feeling Guilty)',
    hookAngleEn: 'say no calmly without drowning in guilt',
    mistakeEn: 'Inventing fake excuses opens a door for someone to negotiate your boundary.',
    mistakeNl: 'Allerlei smoesjes verzinnen geeft de ander direct ruimte om te blijven onderhandelen.',
    mechanismEn: 'Guilt fades faster when your no is polite, warm, and completely final.',
    mechanismNl: 'Schuldgevoel zakt veel sneller als je nee vriendelijk, helder en zonder smoesjes is.',
    shiftEn: 'Say simply: "I cannot take that on right now," and stop justifying.',
    shiftNl: 'Zeg simpelweg: "Dat lukt mij nu niet," en leg er geen extra verhaal achteraan.',
    payoffEn: 'Good people respect clarity; takers move along immediately.',
    payoffNl: 'Prettige mensen accepteren dat direct en profiteurs haken vanzelf af.',
    sceneFlavor: 'boundary_exit',
  },
  {
    id: 'grenzen-guilt',
    theme: 'grenzen',
    question: 'Hoe ontmantel je iemand die schuldgevoel gebruikt om jou te sturen?',
    hookTitle: 'How To Block Subtle Guilt Trips (Without Getting Angry)',
    hookAngleEn: 'disarm emotional guilt trips without anger',
    mistakeEn: 'Defending your character pulls you straight into their emotional trap.',
    mistakeNl: 'Bewijzen dat je heus een goed mens bent trekt je recht hun val in.',
    mechanismEn: 'Guilt trips only work while you scramble to rescue their mood.',
    mechanismNl: 'Chantage via schuldgevoel werkt alleen zolang jij hun bui probeert te redden.',
    shiftEn: 'Acknowledge their disappointment calmly without changing your answer.',
    shiftNl: 'Erken rustig dat het jammer voor ze is, zonder dat jouw besluit meebeweegt.',
    payoffEn: 'Manipulation loses power the second you stay steady.',
    payoffNl: 'Manipulatie verliest meteen zijn kracht zodra jij kalm bij je punt blijft.',
    sceneFlavor: 'boundary_exit',
  },
  {
    id: 'grenzen-tests',
    theme: 'grenzen',
    question: 'Hoe herken je het moment waarop iemand ongemerkt jouw grenzen test?',
    hookTitle: 'How To Spot Silent Boundary Tests (Without Confrontation)',
    hookAngleEn: 'notice tiny boundary tests before they grow',
    mistakeEn: 'Letting small disrespect slide because "it is not a big deal" creates big problems.',
    mistakeNl: 'Kleine grensoverschrijdingen laten gaan omdat het "vast onschuldig is" groeit later groot.',
    mechanismEn: 'Boundaries are tested with tiny pinches long before anyone slams a door.',
    mechanismNl: 'Mensen testen je grenzen bijna altijd met kleine speldenprikjes voor ze echt over je heen lopen.',
    shiftEn: 'Correct minor crossings early with a light but unmistakable line.',
    shiftNl: 'Corrigeer de eerste kleine prik direct op een rustige maar glasheldere manier.',
    payoffEn: 'You prevent ninety percent of future conflicts before they start.',
    payoffNl: 'Zo voorkom je bijna alle grote botsingen nog voordat ze beginnen.',
    sceneFlavor: 'boundary_exit',
  },
  {
    id: 'grenzen-walkaway',
    theme: 'grenzen',
    question: 'Waarom dwingt rustig weglopen meer inzicht af dan een urenlange ruzie?',
    hookTitle: 'How To Walk Away With Dignity (Without Explaining Why)',
    hookAngleEn: 'walk away with dignity instead of begging',
    mistakeEn: 'Staying to argue with someone committed to misunderstanding you drains your soul.',
    mistakeNl: 'Blijven discussiëren met iemand die niet wil luisteren put je alleen maar uit.',
    mechanismEn: 'Closing the door peacefully transfers all noise back to where it started.',
    mechanismNl: 'De deur rustig dichtdoen legt alle onrust terug waar hij thuishoort.',
    shiftEn: 'Pick up your coat, wish them well briefly, and actually step out.',
    shiftNl: 'Trek rustig je jas aan, wens iemand kort het beste en loop écht weg.',
    payoffEn: 'Dignity stays intact the moment you protect your doorway.',
    payoffNl: 'Je eigenwaarde blijft heel zodra jij je eigen deur durft te bewaken.',
    sceneFlavor: 'boundary_exit',
  },
  {
    id: 'grenzen-firm',
    theme: 'grenzen',
    question: 'Hoe bescherm je je energie wanneer iemand telkens over jouw grens heen praat?',
    hookTitle: 'How To Hold Firm Personal Boundaries (Without Being Rude)',
    hookAngleEn: 'hold firm boundaries with zero rudeness',
    mistakeEn: 'Waiting until you explode makes your calm boundary look like a sudden tantrum.',
    mistakeNl: 'Wachten tot de emmer overloopt laat jouw grens plotseling als boosheid overkomen.',
    mechanismEn: 'Repetition without raised emotion works like a solid brick wall.',
    mechanismNl: 'Rustige herhaling zonder verheffen werkt als een stevige muur.',
    shiftEn: 'Use the exact same calm sentence twice instead of arguing louder.',
    shiftNl: 'Herhaal rustig exact dezelfde zin zonder bozer te klinken.',
    payoffEn: 'People realize the wall will not move.',
    payoffNl: 'De ander merkt meteen dat er niets te verschuiven valt.',
    sceneFlavor: 'boundary_exit',
  },
  {
    id: 'grenzen-pleasing',
    theme: 'grenzen',
    question: 'Wat gebeurt er zodra je stopt met pleasen op de momenten dat je bang bent?',
    hookTitle: 'How To Stop People Pleasing Fast (Without Losing Friends)',
    hookAngleEn: 'break the people-pleasing reflex safely',
    mistakeEn: 'Saying yes automatically buys fake harmony at the cost of hidden resentment.',
    mistakeNl: 'Altijd maar aardig knikken koopt schijnvrede maar stapelt stiekeme frustratie op.',
    mechanismEn: 'Real friends want the real you, not an exhausted performer.',
    mechanismNl: 'Echte vrienden willen weten wie jij bent, geen uitgeputte toneelspeler.',
    shiftEn: 'Pause five seconds before agreeing to any favor and check your gut first.',
    shiftNl: 'Wacht vijf seconden voor je ergens ja op zegt en voel eerst even wat je zelf wilt.',
    payoffEn: 'Fake ties fade away while honest friendships deepen fast.',
    payoffNl: 'Oppervlakkige banden vallen weg en echte vriendschappen worden juist sterker.',
    sceneFlavor: 'boundary_exit',
  },
  {
    id: 'grenzen-passive',
    theme: 'grenzen',
    question: 'Hoe reageer je op passief-agressieve sneren zodat de ander zichzelf corrigeert?',
    hookTitle: 'How To Handle Passive Aggressive Remarks (Without Fighting Back)',
    hookAngleEn: 'neutralize passive-aggressive digs with ease',
    mistakeEn: 'Guessing their hidden anger rewards indirect communication.',
    mistakeNl: 'Zelf gaan gissen wat iemand dwarszit beloont alleen maar indirect gedrag.',
    mechanismEn: 'Taking sneaky words at calm face value breaks the coded game.',
    mechanismNl: 'Sneaky opmerkingen letterlijk en kalm nemen stopt het spelletje onmiddellijk.',
    shiftEn: 'Respond literally, keep an open posture, and let them speak plainly if needed.',
    shiftNl: 'Reageer kalm op wat er letterlijk werd gezegd zodat de ander zich moet uitspreken.',
    payoffEn: 'Hidden jabs collapse without you lifting a finger in anger.',
    payoffNl: 'Onderhuidse steken zakken in elkaar zonder dat jij boos hoeft te worden.',
    sceneFlavor: 'boundary_exit',
  },

  // PIEKEREN & INNERLIJKE RUST (7)
  {
    id: 'rust-night',
    theme: 'rust',
    question: 'Waarom speelt je brein juist midden in de nacht oude gesprekken eindeloos af?',
    hookTitle: 'How To Quiet Nighttime Overthinking Fast (Without Fighting Thoughts)',
    hookAngleEn: 'quiet late-night overthinking spirals quickly',
    mistakeEn: 'Arguing with anxious thoughts at midnight wakes your stress center up further.',
    mistakeNl: 'Om middernacht discussiëren met je gedachten zet je brein alleen maar verder aan.',
    mechanismEn: 'Your mind loops unfinished topics because it sees no safe place holding them.',
    mechanismNl: 'Je hoofd blijft malen zolang een probleem nergens op papier of buiten je hoofd geparkeerd staat.',
    shiftEn: 'Write one tiny next morning action down and close the notebook cleanly.',
    shiftNl: 'Schrijf één klein actiepunt voor morgenochtend op en klap het schriftje direct dicht.',
    payoffEn: 'The mental alarm drops once the brain sees tomorrow has a plan.',
    payoffNl: 'Het innerlijke alarm zakt zodra je brein ziet dat morgen is opgevangen.',
    sceneFlavor: 'mind_calm',
  },
  {
    id: 'rust-approval',
    theme: 'rust',
    question: 'Waarom check je steeds of anderen boos op je zijn — en hoe stop je dat?',
    hookTitle: 'How To Stop Seeking Constant Approval (Without Isolating Yourself)',
    hookAngleEn: 'release the constant need for approval',
    mistakeEn: 'Scanning every tone shift for rejection turns every room into a courtroom.',
    mistakeNl: 'Elke stemwisseling analyseren op afwijzing maakt van elk gesprek een rechtbank.',
    mechanismEn: 'Most neutral moods belong to someone own tired day, not your fault.',
    mechanismNl: 'Een korte toon van een ander gaat in 90% van de gevallen over hun eigen dag, niet over jou.',
    shiftEn: 'Ask calmly: "Am I judging my day by a mood that is not mine?"',
    shiftNl: 'Vraag jezelf rustig af: "Draag ik nu het humeur van iemand anders op mijn schouders?"',
    payoffEn: 'Peace returns the second you hand back weight you never owned.',
    payoffNl: 'Zodra je dat loslaat komt je eigen ontspanning meteen terug.',
    sceneFlavor: 'mind_calm',
  },
  {
    id: 'rust-pressure',
    theme: 'rust',
    question: 'Hoe blijf je mentaal onverstoorbaar als mensen om je heen in paniek schieten?',
    hookTitle: 'How To Stay Unbothered Under Pressure (Without Shutting Down)',
    hookAngleEn: 'stay mentally steady under heavy pressure',
    mistakeEn: 'Speeding up your thoughts matches chaos instead of solving it.',
    mistakeNl: 'Sneller denken tijdens chaos gooit alleen maar olie op het vuur.',
    mechanismEn: 'One long physical exhale flips your nervous system out of panic gear.',
    mechanismNl: 'Eén trage uitademing schakelt je zenuwstelsel fysiologisch uit de paniekstand.',
    shiftEn: 'Exhale twice as long as you inhale and focus on one single step.',
    shiftNl: 'Adem dubbel zo lang uit als in en kies bewust één allerkleinste volgende stap.',
    payoffEn: 'Clarity rises while everyone else spins in noise.',
    payoffNl: 'Je hoofd klaart direct op terwijl anderen blijven draaien.',
    sceneFlavor: 'mind_calm',
  },
  {
    id: 'rust-slow',
    theme: 'rust',
    question: 'Waarom maakt voortdurende haast elke keuze onzeker en slechter?',
    hookTitle: 'How To Slow Down Racing Thoughts (Without Meditation Apps)',
    hookAngleEn: 'slow down racing thoughts right away',
    mistakeEn: 'Trying to think yourself out of exhaustion uses the very engine that is tired.',
    mistakeNl: 'Je vermoeide hoofd proberen weg te redeneren vraagt juist extra werk van een lege accu.',
    mechanismEn: 'Attention shifts faster through physical stairs, water, or movement than theory.',
    mechanismNl: 'Je brein komt sneller tot stilstand door even op te staan dan door stil te blijven piekeren.',
    shiftEn: 'Stand up, walk up one flight slowly, and notice three real physical sounds.',
    shiftNl: 'Sta op, loop rustig een trap op en noem drie echte geluiden die je om je heen hoort.',
    payoffEn: 'Racing thoughts lose grip when your senses enter the room.',
    payoffNl: 'Malende gedachten verliezen meteen hun grip zodra je zintuigen landen.',
    sceneFlavor: 'mind_calm',
  },
  {
    id: 'rust-paralysis',
    theme: 'rust',
    question: 'Hoe breek je uitstelgedrag open als een taak in je hoofd te groot voelt?',
    hookTitle: 'How To Break Mental Paralysis Today (Without Forcing Motivation)',
    hookAngleEn: 'break mental paralysis without fake motivation',
    mistakeEn: 'Waiting to feel inspired keeps you stuck watching hours slip by.',
    mistakeNl: 'Wachten tot je zin krijgt houdt je urenlang vast op dezelfde plek.',
    mechanismEn: 'Momentum comes after the first two tiny minutes, never before.',
    mechanismNl: 'Motivatie ontstaat bijna altijd nádat je twee minuten begonnen bent, niet ervoor.',
    shiftEn: 'Promise yourself just ninety clumsy seconds on the smallest piece.',
    shiftNl: 'Spreek met jezelf af dat je maar negentig seconden slordig hoeft te beginnen.',
    payoffEn: 'Starting breaks the fog that planning never touched.',
    payoffNl: 'Dat kleine begin breekt direct de drempel die eindeloos plannen nooit raakte.',
    sceneFlavor: 'mind_calm',
  },
  {
    id: 'rust-stress',
    theme: 'rust',
    question: 'Waarom blijft één nare opmerking vijf keer langer hangen dan tien complimenten?',
    hookTitle: 'How To Release Lingering Mental Stress (Without Avoiding Reality)',
    hookAngleEn: 'stop replaying one negative comment endlessly',
    mistakeEn: 'Replaying someone stingy words hands them free rent inside your head.',
    mistakeNl: 'Één nare opmerking eindeloos herhalen geeft die persoon gratis huur in jouw hoofd.',
    mechanismEn: 'The survival brain magnifies danger signals even when the threat already passed.',
    mechanismNl: 'Je overlevingsbrein vergroot dreiging vijf keer uit, zelfs als het moment al lang voorbij is.',
    shiftEn: 'Ask one reality check: "Will this still matter thirty days from today?"',
    shiftNl: 'Stel jezelf één nuchtere vraag: "Doet dit er over dertig dagen nog iets toe?"',
    payoffEn: 'Perspective shrinks stale sting back to its true size.',
    payoffNl: 'Die simpele vraag krimpt het gewicht meteen terug naar de echte maat.',
    sceneFlavor: 'mind_calm',
  },
  {
    id: 'rust-peace',
    theme: 'rust',
    question: 'Hoe blijf je emotioneel stabiel op dagen dat niets volgens plan verloopt?',
    hookTitle: 'How To Guard Your Inner Peace (Without Turning Cold)',
    hookAngleEn: 'guard calm inner peace on chaotic days',
    mistakeEn: 'Tying your peace to flawless days guarantees stress every single week.',
    mistakeNl: 'Jouw rust koppelen aan foutloze dagen betekent dat je elke week onder stroom staat.',
    mechanismEn: 'Resilience treats setbacks like weather rather than personal failure.',
    mechanismNl: 'Mentale veerkracht behandelt tegenslag als slecht weer, niet als persoonlijk falen.',
    shiftEn: 'Pause at the doorway, loosen your jaw, and reset your next hour.',
    shiftNl: 'Adem even stil uit bij een wisselmoment, ontspan je kaak en begin je volgende uur schoon.',
    payoffEn: 'Chaos stays outside instead of taking over your mood.',
    payoffNl: 'Zo blijft chaos buiten je deur in plaats van in je hoofd.',
    sceneFlavor: 'mind_calm',
  },

  // LICHAAMSTAAL & STILLE SIGNALEN (7)
  {
    id: 'signalen-body',
    theme: 'signalen',
    question: 'Wat verraden iemands voeten binnen twee seconden over wat ze écht willen?',
    hookTitle: 'How To Read Unspoken Body Language (Without Guessing Wrong)',
    hookAngleEn: 'spot honest body language cues effortlessly',
    mistakeEn: 'Staring only at someone smiling face misses where they really want to go.',
    mistakeNl: 'Alleen naar een beleefde glimlach kijken verbergt vaak wat iemand echt denkt.',
    mechanismEn: 'People control their face closely, while their feet stay brutally honest.',
    mechanismNl: 'Mensen sturen hun gezicht strak aan, maar hun voeten wijzen onbewust eerlijk.',
    shiftEn: 'Notice quietly whether their torso and feet angle toward you or the door.',
    shiftNl: 'Kijk subtiel of iemands bovenlichaam en voeten naar jou toe wijzen of naar de uitgang.',
    payoffEn: 'Real interest or hurry shows up long before words admit it.',
    payoffNl: 'Zo zie je echte aandacht of haast al lang voordat woorden dat toegeven.',
    sceneFlavor: 'micro_signal',
  },
  {
    id: 'signalen-micro',
    theme: 'signalen',
    question: 'Wat betekent het psychologisch als iemand na een vraag plotseling even slikt?',
    hookTitle: 'How To Notice Hidden Micro Signals (Without Staring Hard)',
    hookAngleEn: 'notice hidden micro signals without staring',
    mistakeEn: 'Missing tiny hesitation signals leaves you trusting fake agreement.',
    mistakeNl: 'Kleine twijfelsignalen missen zorgt dat je schijn-instemming voor waar aanneemt.',
    mechanismEn: 'A micro-pause or dry swallow marks emotional friction before the polite lie.',
    mechanismNl: 'Een korte pauze of slikbeweging verraadt innerlijke frictie vlak voor een beleefd antwoord.',
    shiftEn: 'Stay warm, offer a calm out, and watch their shoulders drop.',
    shiftNl: 'Geef iemand rustig een veilige uitweg zonder druk en zie hun schouders meteen zakken.',
    payoffEn: 'Honest truth surfaces effortlessly when no one feels cornered.',
    payoffNl: 'De waarheid komt vanzelf naar boven zodra niemand zich klem voelt zitten.',
    sceneFlavor: 'micro_signal',
  },
  {
    id: 'signalen-silence',
    theme: 'signalen',
    question: 'Waarom dwingt drie seconden kalme stilte meer eerlijkheid af dan doorvragen?',
    hookTitle: 'How To Use Silence For Leverage (Without Being Awkward)',
    hookAngleEn: 'use three-second silence for quiet leverage',
    mistakeEn: 'Rushing to soften your own question signals you doubt what you asked.',
    mistakeNl: 'Je eigen vraag meteen afzwakken laat zien dat je zelf al terugkrabbelt.',
    mechanismEn: 'Quiet pressure sits politely until the other side reveals their real margin.',
    mechanismNl: 'Kalme stilte houdt het gesprek open tot de ander meer eerlijke kaarten op tafel legt.',
    shiftEn: 'Deliver your question clearly, stay relaxed, and hold three calm seconds.',
    shiftNl: 'Stel je vraag helder, houd oogcontact en tel in je hoofd drie rustige tellen.',
    payoffEn: 'People reveal what five follow-up questions never uncovered.',
    payoffNl: 'Mensen delen precies dat ene detail dat vijf extra vragen nooit loskregen.',
    sceneFlavor: 'micro_signal',
  },
  {
    id: 'signalen-warmth',
    theme: 'signalen',
    question: 'Hoe zie je in één blik het verschil tussen echte warmte en beleefde glimlachjes?',
    hookTitle: 'How To Spot Genuine Social Warmth (Without Overanalyzing)',
    hookAngleEn: 'tell real warmth apart from fake smiles',
    mistakeEn: 'Trusting bright teeth alone overlooks cold eyes that never joined.',
    mistakeNl: 'Alleen afgaan op een brede mond mist ogen die helemaal niet meelachen.',
    mechanismEn: 'Genuine warmth lifts the outer corners of the eyes effortlessly.',
    mechanismNl: 'Echte warmte raakt de buitenste ooghoeken, terwijl een plichtlach bij de mond blijft.',
    shiftEn: 'Look for soft crinkled eye corners and unhurried breathing.',
    shiftNl: 'Let ontspannen op de lachrimpeltjes rond iemands ogen en hun rustige adem.',
    payoffEn: 'You instantly know who truly lights up around you.',
    payoffNl: 'Binnen één seconde weet je wie zich echt blij voelt om jou te zien.',
    sceneFlavor: 'micro_signal',
  },
  {
    id: 'signalen-unsaid',
    theme: 'signalen',
    question: 'Welke plotselinge omslag in spreektempo verraadt dat iemand iets achterhoudt?',
    hookTitle: 'How To Hear What Remains Unsaid (Without Accusing Anyone)',
    hookAngleEn: 'catch what people avoid saying out loud',
    mistakeEn: 'Hearing only the loud sentence misses the topic they suddenly rushed past.',
    mistakeNl: 'Alleen luisteren naar de inhoud mist waar iemand opeens veel te snel overheen praat.',
    mechanismEn: 'Sudden speed or overly detailed excuses protect a hidden sore spot.',
    mechanismNl: 'Plots sneller praten of té veel details noemen dekt vaak precies het gevoelige punt af.',
    shiftEn: 'Gently echo the single word they skipped over and listen quietly.',
    shiftNl: 'Herhaal vriendelijk dat ene woord waar ze snel langs liepen en luister rustig.',
    payoffEn: 'The hidden core lands right in the open.',
    payoffNl: 'Zo komt de echte kern zonder strijd op tafel.',
    sceneFlavor: 'micro_signal',
  },
  {
    id: 'signalen-group',
    theme: 'signalen',
    question: 'Waar kijken mensen als eerste naartoe als een groep plotseling begint te lachen?',
    hookTitle: 'How To Decode Group Power Dynamics (Without Saying Words)',
    hookAngleEn: 'read unseen dynamics inside any group',
    mistakeEn: 'Assuming the loudest voice leads the room is wrong half the time.',
    mistakeNl: 'Denken dat de luidste prater de groep leidt klopt in de helft van de gevallen niet.',
    mechanismEn: 'Right after a group laughs, eyes naturally flick toward whoever holds trust.',
    mechanismNl: 'Zodra een groep lacht, kijken mensen onbewust eerst naar degene aan wie ze het meeste waarde hechten.',
    shiftEn: 'Notice the split-second glance each person sends right after laughter.',
    shiftNl: 'Observeer heel subtiel wie ieders eerste blik zoekt vlak na een gezamenlijke lach.',
    payoffEn: 'Alliances and quiet influence become crystal clear.',
    payoffNl: 'Binnen vijf seconden zie je wie de echte verbinder of leider in de groep is.',
    sceneFlavor: 'micro_signal',
  },
  {
    id: 'signalen-mirror',
    theme: 'signalen',
    question: 'Waarom neemt iemand onbewust jouw houding over zodra het écht klikt?',
    hookTitle: 'How To Build Instant Subconscious Trust (Without Tricks)',
    hookAngleEn: 'build natural subconscious rapport with anyone',
    mistakeEn: 'Mimicking gestures robotically looks creepy the instant anyone spots it.',
    mistakeNl: 'Iemands gebaren houterig nadoen voelt meteen gemaakt zodra het opvalt.',
    mechanismEn: 'Subtle pacing of breath and tone whispers safety to the social brain.',
    mechanismNl: 'Het subtiel matchen van tempo en adem geeft het brein meteen een gevoel van herkenning.',
    shiftEn: 'Match their energy first, then lead gently into calmer stillness.',
    shiftNl: 'Sluit eerst rustig aan bij hun tempo en zak daarna zachtjes naar kalmere rust.',
    payoffEn: 'People trust you quickly without ever knowing quite why.',
    payoffNl: 'Mensen vertrouwen je sneller zonder dat ze precies kunnen aanwijzen waarom.',
    sceneFlavor: 'micro_signal',
  },
];

export type SuggestionStrategy = 'winnend' | 'verdieping' | 'variatie' | 'experiment' | 'eigen';

export interface SmartSuggestion {
  id: string;
  title: string;
  unansweredQuestion: string;
  theme: PsychologyThemeId;
  themeLabel: string;
  strategy: SuggestionStrategy;
  strategyLabel: string;
  viralScore: number;
  explanation: string;
  variantSeed: number;
  duplicateWarning: string | null;
  blueprint?: QuestionHookBlueprint;
}

const STRATEGY_BADGE_LABELS: Record<SuggestionStrategy, string> = {
  winnend: 'Winnend thema',
  verdieping: 'Verdieping',
  variatie: 'Slimme variatie',
  experiment: 'Nieuw thema testen',
  eigen: 'Jouw onderwerp',
};

function computeSuggestionViralScore(params: {
  id: string;
  title: string;
  strategy: SuggestionStrategy;
  themeStat?: ThemePerformanceStat;
  channelMeanScore: number;
  hasDuplicateWarning: boolean;
  blueprint?: QuestionHookBlueprint;
}): number {
  const baseByStrategy: Record<SuggestionStrategy, number> = {
    winnend: 89,
    verdieping: 86,
    variatie: 82,
    experiment: 78,
    eigen: 81,
  };
  let score = baseByStrategy[params.strategy];

  if (params.themeStat && params.themeStat.count > 0) {
    const delta = params.themeStat.smoothedScore - params.channelMeanScore;
    score += Math.max(-6, Math.min(7, Math.round(delta * 0.45)));
  }

  const lower = `${params.title} ${params.blueprint?.hookAngleEn ?? ''}`.toLowerCase();
  if (lower.includes('without')) score += 2;
  if (/\b(why|silent|chase|respect|calm|never|fast|instant)\b/.test(lower)) score += 2;
  if (params.title.length >= 28 && params.title.length <= 54) score += 2;
  if (params.hasDuplicateWarning) score -= 12;

  let hash = 0;
  for (let i = 0; i < params.id.length; i += 1) {
    hash = (hash * 31 + params.id.charCodeAt(i)) % 997;
  }
  score += (hash % 4) - 1;
  return Math.max(62, Math.min(98, Math.round(score)));
}

function makeCustomHookTitle(rawTopic: string): {
  validTitle: string;
  theme: PsychologyThemeId;
  question: string;
} {
  const cleaned = rawTopic
    .replace(/^how\s+to\s+/i, '')
    .replace(/\s*\(without.*$/i, '')
    .replace(/[?!.]+$/g, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  const theme = classifyPsychologyTheme(cleaned);

  const withoutByTheme: Record<PsychologyThemeId, string> = {
    liefde: 'Chasing Too Hard',
    gesprek: 'Being Awkward',
    respect: 'Being Loud',
    grenzen: 'Feeling Guilty',
    rust: 'Losing Focus',
    signalen: 'Guessing Wrong',
  };

  const coreWords = words.slice(0, 6);
  if (coreWords.length < 4) {
    const padWords: Record<PsychologyThemeId, string[]> = {
      liefde: ['Attract', 'Real', 'Love', 'Naturally'],
      gesprek: ['Make', 'Every', 'Talk', 'Natural'],
      respect: ['Earn', 'Quiet', 'Deep', 'Respect'],
      grenzen: ['Set', 'Firm', 'Calm', 'Boundaries'],
      rust: ['Calm', 'Your', 'Mind', 'Fast'],
      signalen: ['Read', 'Silent', 'People', 'Fast'],
    };
    const fallback = padWords[theme];
    while (coreWords.length < 4) {
      coreWords.push(fallback[coreWords.length % fallback.length]);
    }
  }

  const capCore = coreWords.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const validTitle = `How To ${capCore} (Without ${withoutByTheme[theme]})`;
  const question = `Welke psychologie verklaart "${rawTopic.trim()}" — en wat werkt écht zonder forceren?`;
  return { validTitle, theme, question };
}

export function recommendSmartQuestions(params: {
  snapshots: YoutubeShortMetric[];
  videos?: Array<Pick<ExplainerVideoRow, 'title' | 'status'>>;
  customTopic?: string;
  seed?: number;
  count?: number;
}): {
  suggestions: SmartSuggestion[];
  themeSummary: ThemeAnalysisSummary;
  blockedDuplicateCount: number;
  customMatchWarning: string | null;
} {
  const { snapshots, videos = [], customTopic = '', seed = 0, count = 4 } = params;
  const themeSummary = analyzeThemePerformance(snapshots);

  let blockedDuplicateCount = 0;
  const available = QUESTION_BANK.filter((bp) => {
    const matchTitle = findClosestExistingMatch(bp.hookTitle, snapshots, videos, 0.44);
    const matchQuestion = findClosestExistingMatch(bp.question, snapshots, videos, 0.5);
    if (matchTitle || matchQuestion) {
      blockedDuplicateCount += 1;
      return false;
    }
    return true;
  });

  // Fallback in rare theoretical case all 42 have been posted: filter exact only
  const pool =
    available.length >= 4
      ? available
      : QUESTION_BANK.filter(
          (bp) => !findClosestExistingMatch(bp.hookTitle, snapshots, videos, 0.85),
        );

  const byTheme = new Map<PsychologyThemeId, QuestionHookBlueprint[]>();
  for (const t of THEME_ORDER) byTheme.set(t, []);
  for (const item of pool) {
    byTheme.get(item.theme)?.push(item);
  }

  const sortedThemes = [...themeSummary.themes];
  const leading = themeSummary.leadingTheme;
  const testedThemes = sortedThemes.filter((t) => t.count > 0);
  const untestedOrLow = [...sortedThemes]
    .sort((a, b) => a.count - b.count || a.smoothedScore - b.smoothedScore)
    .filter((t) => (byTheme.get(t.theme)?.length ?? 0) > 0);

  const chosenIds = new Set<string>();
  const pickFromTheme = (
    theme: PsychologyThemeId,
    offset: number,
  ): QuestionHookBlueprint | null => {
    const list = (byTheme.get(theme) ?? []).filter((b) => !chosenIds.has(b.id));
    if (list.length === 0) return null;
    const picked = list[Math.abs(offset) % list.length];
    chosenIds.add(picked.id);
    return picked;
  };

  const pickFallback = (offset: number): QuestionHookBlueprint | null => {
    const rest = pool.filter((b) => !chosenIds.has(b.id));
    if (rest.length === 0) return null;
    const picked = rest[Math.abs(offset) % rest.length];
    chosenIds.add(picked.id);
    return picked;
  };

  const suggestions: SmartSuggestion[] = [];
  const trimmedCustom = customTopic.trim();
  let customMatchWarning: string | null = null;

  if (trimmedCustom) {
    const existingMatch = findClosestExistingMatch(trimmedCustom, snapshots, videos, 0.44);
    if (existingMatch) {
      const origin = existingMatch.source === 'youtube' ? 'al op YouTube' : 'al in je studio';
      customMatchWarning = `Let op: dit lijkt sterk (${Math.round(existingMatch.similarity * 100)}%) op "${existingMatch.matchedTitle}" (${origin}). Kies liever één van de onbeantwoorde suggesties hieronder.`;
    }
    const { validTitle, theme, question } = makeCustomHookTitle(trimmedCustom);
    const meta = PSYCHOLOGY_THEMES[theme];
    const stat = themeSummary.themes.find((t) => t.theme === theme);
    suggestions.push({
      id: `custom-${theme}-${seed}`,
      title: validTitle,
      unansweredQuestion: question,
      theme,
      themeLabel: meta.label,
      strategy: 'eigen',
      strategyLabel: STRATEGY_BADGE_LABELS.eigen,
      viralScore: computeSuggestionViralScore({
        id: `custom-${theme}-${seed}`,
        title: validTitle,
        strategy: 'eigen',
        themeStat: stat,
        channelMeanScore: themeSummary.channelMeanScore,
        hasDuplicateWarning: Boolean(customMatchWarning),
      }),
      explanation: existingMatch
        ? `Gebaseerd op jouw invoer — lijkt al op "${existingMatch.matchedTitle}", dus pas de invalshoek aan om herhaling te voorkomen.`
        : `Ingedeeld onder ${meta.shortLabel} en direct vertaald naar een concrete vraag die nog niet in jouw kanaal staat.`,
      variantSeed: Math.abs(seed),
      duplicateWarning: customMatchWarning,
    });
  }

  // Slot 1: Top smoothed theme (gentle lean, not reckless)
  if (suggestions.length < count) {
    const primaryStat = leading ?? sortedThemes[0];
    const bp = pickFromTheme(primaryStat.theme, seed) ?? pickFallback(seed);
    if (bp) {
      const stat = themeSummary.themes.find((t) => t.theme === bp.theme)!;
      const strategy: SuggestionStrategy = leading ? 'winnend' : 'verdieping';
      const explanation =
        leading && leading.count >= 3
          ? `${stat.label} scoort gemiddeld ${stat.avgViews.toLocaleString('nl-NL')} views (${stat.count} Shorts) — dit is een nieuwe vraag die nog niet op je kanaal staat.`
          : leading && leading.count >= 1
            ? `${stat.label} toont een voorzichtig eerste signaal (${stat.avgViews.toLocaleString('nl-NL')} views bij ${stat.count} Short${stat.count > 1 ? 's' : ''}) — rustig verder testen zonder halsoverkop alles om te gooien.`
            : `Nieuwe, nog onbeantwoorde psychologische vraag binnen ${stat.label}.`;
      suggestions.push({
        id: bp.id,
        title: bp.hookTitle,
        unansweredQuestion: bp.question,
        theme: bp.theme,
        themeLabel: PSYCHOLOGY_THEMES[bp.theme].label,
        strategy,
        strategyLabel: STRATEGY_BADGE_LABELS[strategy],
        viralScore: computeSuggestionViralScore({
          id: bp.id,
          title: bp.hookTitle,
          strategy,
          themeStat: stat,
          channelMeanScore: themeSummary.channelMeanScore,
          hasDuplicateWarning: false,
          blueprint: bp,
        }),
        explanation,
        variantSeed: Math.abs(seed),
        duplicateWarning: null,
        blueprint: bp,
      });
    }
  }

  // Slot 2: Deepening winning theme OR #2 strong theme if leading has small sample (< 3)
  if (suggestions.length < count) {
    const useSecond =
      !leading || leading.count < 2
        ? (sortedThemes.find((t) => t.theme !== suggestions[0]?.theme) ?? sortedThemes[0])
        : leading;
    const bp = pickFromTheme(useSecond.theme, seed + 1) ?? pickFallback(seed + 1);
    if (bp) {
      const stat = themeSummary.themes.find((t) => t.theme === bp.theme)!;
      suggestions.push({
        id: bp.id,
        title: bp.hookTitle,
        unansweredQuestion: bp.question,
        theme: bp.theme,
        themeLabel: PSYCHOLOGY_THEMES[bp.theme].label,
        strategy: 'verdieping',
        strategyLabel: STRATEGY_BADGE_LABELS.verdieping,
        viralScore: computeSuggestionViralScore({
          id: bp.id,
          title: bp.hookTitle,
          strategy: 'verdieping',
          themeStat: stat,
          channelMeanScore: themeSummary.channelMeanScore,
          hasDuplicateWarning: false,
          blueprint: bp,
        }),
        explanation:
          bp.theme === leading?.theme
            ? `Andere psychologische laag binnen ${stat.shortLabel} zodat je niet steeds dezelfde uitleg herhaalt.`
            : `Sterk tweede spoor (${stat.label}) om spreiding te houden naast ${leading?.shortLabel ?? 'je hoofdthema'}.`,
        variantSeed: Math.abs(seed + 1),
        duplicateWarning: null,
        blueprint: bp,
      });
    }
  }

  // Slot 3: Complementary mid-theme variation
  if (suggestions.length < count) {
    const usedThemes = new Set(suggestions.map((s) => s.theme));
    const midCandidate =
      sortedThemes.find((t) => !usedThemes.has(t.theme)) ??
      testedThemes[testedThemes.length - 1] ??
      sortedThemes[2];
    const bp = pickFromTheme(midCandidate.theme, seed + 2) ?? pickFallback(seed + 2);
    if (bp) {
      const stat = themeSummary.themes.find((t) => t.theme === bp.theme)!;
      suggestions.push({
        id: bp.id,
        title: bp.hookTitle,
        unansweredQuestion: bp.question,
        theme: bp.theme,
        themeLabel: PSYCHOLOGY_THEMES[bp.theme].label,
        strategy: 'variatie',
        strategyLabel: STRATEGY_BADGE_LABELS.variatie,
        viralScore: computeSuggestionViralScore({
          id: bp.id,
          title: bp.hookTitle,
          strategy: 'variatie',
          themeStat: stat,
          channelMeanScore: themeSummary.channelMeanScore,
          hasDuplicateWarning: false,
          blueprint: bp,
        }),
        explanation: `Houdt je kanaal gevarieerd met ${stat.label} — zo blijft het algoritme breed testen zonder vast te roesten.`,
        variantSeed: Math.abs(seed + 2),
        duplicateWarning: null,
        blueprint: bp,
      });
    }
  }

  // Slot 4: Deliberate exploration experiment on least-tested/untested psychology theme
  if (suggestions.length < count) {
    const usedThemes = new Set(suggestions.map((s) => s.theme));
    const expTheme =
      untestedOrLow.find((t) => !usedThemes.has(t.theme)) ?? untestedOrLow[0] ?? sortedThemes[sortedThemes.length - 1];
    const expOffset = Math.floor(seed / 1);
    const bp = pickFromTheme(expTheme.theme, expOffset) ?? pickFallback(seed + 3);
    if (bp) {
      const stat = themeSummary.themes.find((t) => t.theme === bp.theme)!;
      const reason =
        stat.count === 0
          ? `Bewust experiment op een nog ongetest thema (${stat.label}): zo zie je met één concrete vraag of dit publiek óók hard loopt naast ${leading?.shortLabel ?? 'andere thema’s'}.`
          : `Nieuwe test binnen onderbelicht thema (${stat.label}, pas ${stat.count} Short): een frisse vraag geeft eerlijke vergelijking zonder halsoverkop te gokken.`;
      suggestions.push({
        id: bp.id,
        title: bp.hookTitle,
        unansweredQuestion: bp.question,
        theme: bp.theme,
        themeLabel: PSYCHOLOGY_THEMES[bp.theme].label,
        strategy: 'experiment',
        strategyLabel: STRATEGY_BADGE_LABELS.experiment,
        viralScore: computeSuggestionViralScore({
          id: bp.id,
          title: bp.hookTitle,
          strategy: 'experiment',
          themeStat: stat,
          channelMeanScore: themeSummary.channelMeanScore,
          hasDuplicateWarning: false,
          blueprint: bp,
        }),
        explanation: reason,
        variantSeed: Math.abs(seed + 3),
        duplicateWarning: null,
        blueprint: bp,
      });
    }
  }

  while (suggestions.length < count) {
    const bp = pickFallback(seed + suggestions.length);
    if (!bp) break;
    const stat = themeSummary.themes.find((t) => t.theme === bp.theme);
    suggestions.push({
      id: bp.id,
      title: bp.hookTitle,
      unansweredQuestion: bp.question,
      theme: bp.theme,
      themeLabel: PSYCHOLOGY_THEMES[bp.theme].label,
      strategy: 'variatie',
      strategyLabel: STRATEGY_BADGE_LABELS.variatie,
      viralScore: computeSuggestionViralScore({
        id: bp.id,
        title: bp.hookTitle,
        strategy: 'variatie',
        themeStat: stat,
        channelMeanScore: themeSummary.channelMeanScore,
        hasDuplicateWarning: false,
        blueprint: bp,
      }),
      explanation: `Onbeantwoorde psychologische vraag binnen ${PSYCHOLOGY_THEMES[bp.theme].label}.`,
      variantSeed: Math.abs(seed + suggestions.length),
      duplicateWarning: null,
      blueprint: bp,
    });
  }

  return {
    suggestions: suggestions.slice(0, count),
    themeSummary,
    blockedDuplicateCount,
    customMatchWarning,
  };
}

export function findBlueprintForHook(titleOrTopic: string): QuestionHookBlueprint | undefined {
  const clean = String(titleOrTopic || '').trim().toLowerCase();
  const exact = QUESTION_BANK.find(
    (b) =>
      b.hookTitle.toLowerCase() === clean ||
      b.question.toLowerCase() === clean ||
      b.hookAngleEn.toLowerCase() === clean,
  );
  if (exact) return exact;

  let best: QuestionHookBlueprint | undefined;
  let bestScore = 0;
  for (const bp of QUESTION_BANK) {
    const sim = computeTitleSimilarity(clean, bp.hookTitle).score;
    if (sim > 0.55 && sim > bestScore) {
      bestScore = sim;
      best = bp;
    }
  }
  return best;
}

export function buildVariedShortDraft(params: {
  titleOrTopic: string;
  goalViews?: number;
  language?: 'en' | 'nl';
  lockedVoice: string;
  loopEndings: boolean;
  musicMode: string;
  targetMinSec?: number;
  targetMaxSec?: number;
  targetSec?: number;
  variantSeed?: number;
  hookType?: HookType;
  blueprint?: QuestionHookBlueprint;
  themeOverride?: PsychologyThemeId;
  preserveExactTitle?: boolean;
}): ViralShortDraft & {
  thumbnailTitle: string;
  theme: PsychologyThemeId;
  hookCandidates?: HookCandidate[];
  researchCitation?: ResearchCitation | null;
  qualityCheck?: QualityCheckResult;
  exactSentence?: string;
} {
  const rawTitle = params.titleOrTopic.replace(/\s+/g, ' ').trim();
  const matchedBp = params.blueprint ?? findBlueprintForHook(rawTitle);
  const pkg = buildUnspokenStandardPackage({
    topicOrTitle: rawTitle,
    language: params.language,
    lockedVoice: params.lockedVoice,
    musicMode: params.musicMode,
    preferredHookType: params.hookType,
    targetSec: params.targetSec,
    variantSeed: params.variantSeed,
    blueprint: matchedBp,
    themeOverride: params.themeOverride,
  });

  const tempo: VideoTempo = 'snel';
  const audit = auditShortRetention(
    pkg.title,
    pkg.beats,
    tempo,
    params.targetMinSec ?? 20,
    params.targetMaxSec ?? 26,
  );
  const goalLine = params.goalViews
    ? `\n\nGoal: ${params.goalViews.toLocaleString('en-US')} views.`
    : '';
  const description = pkg.description + goalLine;

  return {
    title: pkg.title,
    thumbnailTitle: pkg.thumbnailTitle,
    theme: pkg.theme,
    script: pkg.script,
    description,
    tags: pkg.tags,
    format: '9:16',
    tempo,
    voice: pkg.voice,
    musicPath: pkg.musicPath,
    beats: pkg.beats,
    audit,
    hookCandidates: pkg.hookCandidates,
    researchCitation: pkg.researchCitation,
    qualityCheck: pkg.qualityCheck,
    exactSentence: pkg.exactSentence,
  };
}
