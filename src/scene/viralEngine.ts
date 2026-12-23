import { estimateBeatSeconds, splitScriptToBeats } from './timeline';
import { Beat, VideoFormat, VideoTempo } from './types';

export interface YoutubeShortMetric {
  videoId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  views: number;
  likes: number;
  comments: number;
  avgViewDurationSec?: number;
  avgViewPercentage?: number;
  subscribersGained?: number;
}

export interface ChannelInsights {
  sampleSize: number;
  hasSufficientData: boolean;
  medianViews: number;
  avgViewPercentage: number | null;
  bestDurationMinSec: number;
  bestDurationMaxSec: number;
  bestTitleLengthMax: number;
  winningHookKeywords: string[];
  topVideos: YoutubeShortMetric[];
  recommendations: string[];
}

export interface RetentionAuditItem {
  key: 'hook' | 'pacing' | 'loop' | 'title' | 'duration';
  label: string;
  score: number;
  maxScore: number;
  passed: boolean;
  tip: string;
}

export interface RetentionAuditResult {
  totalScore: number;
  grade: 'A' | 'B' | 'C' | 'D';
  estimatedSeconds: number;
  hookWords: number;
  propCoveragePct: number;
  hasSeamlessLoop: boolean;
  titleLength: number;
  checks: RetentionAuditItem[];
  blockers: string[];
}

export interface ViralShortDraft {
  title: string;
  script: string;
  description: string;
  tags: string[];
  format: VideoFormat;
  tempo: VideoTempo;
  voice: string;
  musicPath: string;
  beats: Beat[];
  audit: RetentionAuditResult;
}

export interface AutopilotSettings {
  enabled: boolean;
  autoPublish: boolean;
  privacyStatus: 'private' | 'unlisted' | 'public';
  lockedVoice: string;
  language: 'nl' | 'en';
  niche: string;
  topics: string[];
  shortsPerDay: number;
  publishHourUtc: number;
  loopEndings: boolean;
  minHookScore: number;
  targetMinSec: number;
  targetMaxSec: number;
  musicMode: string;
  lastRunAt: string | null;
}

export const DEFAULT_AUTOPILOT_SETTINGS: AutopilotSettings = {
  enabled: false,
  autoPublish: false,
  privacyStatus: 'unlisted',
  lockedVoice: 'nl-NL-FennaNeural',
  language: 'nl',
  niche: 'psychologie & gedrag',
  topics: [
    'Waarom stilte mensen onzeker maakt',
    'Het psychologische effect van 3 seconden wachten',
    'Waarom mensen direct naar je handen kijken',
    'De simpele zin die respect afdwingt',
    'Waarom te veel uitleggen je zwak laat lijken',
  ],
  shortsPerDay: 1,
  publishHourUtc: 17,
  loopEndings: true,
  minHookScore: 72,
  targetMinSec: 20,
  targetMaxSec: 38,
  musicMode: 'auto:auto',
  lastRunAt: null,
};

const FILLER_OPENERS_RE =
  /^(hallo|hoi|hey|welkom|vandaag gaan we|in deze video|ik ga je|hello|hi guys|welcome|today we|in this video|let me tell you)\b/i;

const HOOK_TRIGGER_RE =
  /\b(waarom|nooit|altijd|stop|geheim|fout|truth|secret|never|always|why|stop|mistake|trick|psycholog|stilte|silence|regel|rule|3|drie|vijf|5|eerste|first|wat als|what if|deze zin|this phrase|kijk|look)\b/i;

const LOOP_BRIDGE_RE =
  /\b(daarom|precies daarom|en daarom|en dat is waarom|and that's why|which is why|dat is de reden|onthoud dus|begin opnieuw|the reason|zo zie je|and remember)\b/i;

const TITLE_POWER_RE =
  /\b(waarom|nooit|altijd|stop|geheim|fout|regel|stilte|3|5|psycholog|truc|effect|signal|why|never|always|secret|mistake|rule|silence|trick|truth)\b/i;

const STOP_TITLE_WORDS = new Set([
  'de', 'het', 'een', 'en', 'of', 'maar', 'dat', 'die', 'dit', 'van', 'voor', 'met', 'naar', 'op', 'in', 'is', 'zijn', 'wordt', 'je', 'jij', 'jou',
  'the', 'a', 'an', 'and', 'or', 'but', 'that', 'this', 'of', 'for', 'with', 'to', 'on', 'in', 'is', 'are', 'your', 'you', 'how',
]);

export function lintShortTitle(rawTitle: string): {
  title: string;
  length: number;
  score: number;
  issues: string[];
} {
  const cleaned = rawTitle
    .replace(/#[\p{L}\p{N}_]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const issues: string[] = [];
  let score = 20;

  if (!cleaned) {
    return { title: '', length: 0, score: 0, issues: ['Titel ontbreekt.'] };
  }
  if (cleaned.length > 45) {
    score -= 7;
    issues.push(`Titel is ${cleaned.length} tekens (ideaal voor Shorts: max 45).`);
  } else if (cleaned.length < 14) {
    score -= 4;
    issues.push('Titel is erg kort; voeg nieuwsgierigheid of contrast toe.');
  }
  if (/#/.test(rawTitle)) {
    score -= 3;
    issues.push('Zet hashtags zoals #shorts in de beschrijving, niet in de titel.');
  }
  if (!TITLE_POWER_RE.test(cleaned)) {
    score -= 4;
    issues.push('Voeg een hook-woord toe (bijv. Waarom, Nooit, Geheim, Regel of een getal).');
  }
  if (cleaned === cleaned.toUpperCase() && cleaned.length > 10) {
    score -= 3;
    issues.push('Vermijd volledige hoofdletters in de hele titel.');
  }
  return {
    title: cleaned,
    length: cleaned.length,
    score: Math.max(0, score),
    issues,
  };
}

export function auditShortRetention(
  title: string,
  beats: Beat[],
  tempo: VideoTempo,
  targetMinSec = 18,
  targetMaxSec = 42,
): RetentionAuditResult {
  const safeBeats = beats.filter((b) => b.say.trim().length > 0);
  const estimatedSeconds = Math.round(
    safeBeats.reduce((sum, b) => sum + estimateBeatSeconds(b.say, tempo), 0) * 10,
  ) / 10;

  const firstBeat = safeBeats[0];
  const lastBeat = safeBeats[safeBeats.length - 1];
  const hookWords = firstBeat ? firstBeat.say.trim().split(/\s+/).filter(Boolean).length : 0;

  // 1. Hook (0–25)
  let hookScore = 0;
  let hookTip = 'Sterke 0–2s hook met direct contrast.';
  if (firstBeat) {
    if (!FILLER_OPENERS_RE.test(firstBeat.say.trim())) hookScore += 7;
    else hookTip = 'Verwijder trage intro ("Hallo / In deze video") — start direct met de kern.';
    if (hookWords >= 3 && hookWords <= 12) hookScore += 6;
    else if (hookWords > 12) hookTip = 'Verkort de eerste zin tot max 10–12 woorden voor minder swipes.';
    if (HOOK_TRIGGER_RE.test(firstBeat.say)) hookScore += 6;
    if (firstBeat.prop && firstBeat.prop !== 'none') hookScore += 3;
    if (firstBeat.title.trim().length > 0) hookScore += 3;
    if (hookScore < 20 && hookTip === 'Sterke 0–2s hook met direct contrast.') {
      hookTip = 'Voeg een geel symbool en korte hook-titel toe op frame 1.';
    }
  } else {
    hookTip = 'Geen openingsbeat gevonden.';
  }

  // 2. Pacing & visual variety (0–20)
  const propCount = safeBeats.filter((b) => b.prop && b.prop !== 'none').length;
  const propCoveragePct = safeBeats.length > 0 ? Math.round((propCount / safeBeats.length) * 100) : 0;
  let poseChanges = 0;
  for (let i = 1; i < safeBeats.length; i++) {
    if (safeBeats[i].figures[0]?.pose !== safeBeats[i - 1].figures[0]?.pose) poseChanges += 1;
  }
  const avgBeatSec = safeBeats.length > 0 ? estimatedSeconds / safeBeats.length : 0;
  let pacingScore = 0;
  if (safeBeats.length >= 4) pacingScore += 5;
  if (avgBeatSec >= 1.6 && avgBeatSec <= 3.8) pacingScore += 6;
  if (safeBeats.length <= 1 || poseChanges >= Math.max(1, safeBeats.length - 2)) pacingScore += 5;
  if (propCoveragePct >= 45) pacingScore += 4;
  const pacingTip =
    pacingScore >= 16
      ? 'Tempo en visuele wisselingen houden aandacht vast.'
      : 'Splits lange zinnen korter (2–3s per beat) en zet vaker een symbool aan.';

  // 3. Seamless Loop Ending (0–20)
  const hasSeamlessLoop = Boolean(
    lastBeat &&
      safeBeats.length >= 3 &&
      (LOOP_BRIDGE_RE.test(lastBeat.say) || /\.\.\.$/.test(lastBeat.say.trim()) || /\?$/.test(lastBeat.say.trim())),
  );
  const loopScore = hasSeamlessLoop ? 20 : safeBeats.length >= 3 ? 10 : 4;
  const loopTip = hasSeamlessLoop
    ? 'Laatste zin vloeit naadloos terug naar de opening voor extra herhaalde views.'
    : 'Sluit af met een open bruggetje ("En precies daarom...") zodat kijkers blijven loopen.';

  // 4. Title (0–20)
  const lint = lintShortTitle(title);
  const titleScore = lint.score;
  const titleTip = lint.issues[0] ?? 'Strakke, nieuwsgierige Short-titel onder 45 tekens.';

  // 5. Duration sweet spot (0–15)
  let durationScore = 0;
  let durationTip = `Ideale lengte voor hoge APV (${targetMinSec}–${targetMaxSec}s).`;
  if (estimatedSeconds >= targetMinSec && estimatedSeconds <= targetMaxSec) {
    durationScore = 15;
  } else if (estimatedSeconds >= 12 && estimatedSeconds <= 58) {
    durationScore = 10;
    durationTip =
      estimatedSeconds < targetMinSec
        ? `Iets kort (${estimatedSeconds}s); voeg 1 concreet voorbeeld toe.`
        : `Iets lang (${estimatedSeconds}s); trim voor hogere retentie.`;
  } else {
    durationScore = 4;
    durationTip = `Buiten het Shorts-bereik (${estimatedSeconds}s). Richt op ${targetMinSec}–${targetMaxSec}s.`;
  }

  const totalScore = Math.min(100, hookScore + pacingScore + loopScore + titleScore + durationScore);
  const grade: RetentionAuditResult['grade'] =
    totalScore >= 85 ? 'A' : totalScore >= 72 ? 'B' : totalScore >= 55 ? 'C' : 'D';

  const blockers: string[] = [];
  if (safeBeats.length < 3) blockers.push('Minimaal 3 beats nodig voor een goede Short-opbouw.');
  if (estimatedSeconds > 59.5) blockers.push('Short wordt langer dan 60 seconden.');
  if (firstBeat && FILLER_OPENERS_RE.test(firstBeat.say.trim())) {
    blockers.push('Opening bevat een trage begroeting die kijkers laat wegswipen.');
  }

  return {
    totalScore,
    grade,
    estimatedSeconds,
    hookWords,
    propCoveragePct,
    hasSeamlessLoop,
    titleLength: lint.length,
    blockers,
    checks: [
      { key: 'hook', label: '0–2s Hook', score: hookScore, maxScore: 25, passed: hookScore >= 18, tip: hookTip },
      { key: 'pacing', label: 'Tempo & Variatie', score: pacingScore, maxScore: 20, passed: pacingScore >= 14, tip: pacingTip },
      { key: 'loop', label: 'Loop-einde', score: loopScore, maxScore: 20, passed: loopScore >= 16, tip: loopTip },
      { key: 'title', label: 'Titel-check', score: titleScore, maxScore: 20, passed: titleScore >= 14, tip: titleTip },
      { key: 'duration', label: 'Lengte', score: durationScore, maxScore: 15, passed: durationScore >= 12, tip: durationTip },
    ],
  };
}

export function analyzeChannelPerformance(metrics: YoutubeShortMetric[]): ChannelInsights {
  const valid = metrics.filter((m) => m.views >= 0 && m.durationSec > 0 && m.durationSec <= 180);
  if (valid.length < 2) {
    return {
      sampleSize: valid.length,
      hasSufficientData: false,
      medianViews: valid[0]?.views ?? 0,
      avgViewPercentage: valid[0]?.avgViewPercentage ?? null,
      bestDurationMinSec: 20,
      bestDurationMaxSec: 38,
      bestTitleLengthMax: 44,
      winningHookKeywords: [],
      topVideos: valid,
      recommendations: [
        'Nog te weinig gepubliceerde Shorts voor kanaal-specifieke patronen. Het systeem start met bewezen Shorts-retentieregels (0–2s hook, 20–38s, loop-einde).',
      ],
    };
  }

  const sortedByViews = [...valid].sort((a, b) => b.views - a.views);
  const viewVals = valid.map((v) => v.views).sort((a, b) => a - b);
  const medianViews = viewVals[Math.floor(viewVals.length / 2)] ?? 0;

  const apvRows = valid.filter((v) => typeof v.avgViewPercentage === 'number' && (v.avgViewPercentage ?? 0) > 0);
  const avgViewPercentage =
    apvRows.length > 0
      ? Math.round((apvRows.reduce((s, v) => s + (v.avgViewPercentage ?? 0), 0) / apvRows.length) * 10) / 10
      : null;

  // Bepaal winnend lengtebereik o.b.v. retentie (indien beschikbaar) anders views
  const scored = [...valid].sort((a, b) => {
    const scoreA = (a.avgViewPercentage ?? 60) * 0.65 + (medianViews > 0 ? Math.min(200, (a.views / medianViews) * 50) : 0) * 0.35;
    const scoreB = (b.avgViewPercentage ?? 60) * 0.65 + (medianViews > 0 ? Math.min(200, (b.views / medianViews) * 50) : 0) * 0.35;
    return scoreB - scoreA;
  });

  const topHalf = scored.slice(0, Math.max(1, Math.ceil(scored.length / 2)));
  const durs = topHalf.map((v) => v.durationSec).sort((a, b) => a - b);
  const bestMin = Math.max(15, Math.round(durs[0] - 4));
  const bestMax = Math.min(55, Math.max(bestMin + 10, Math.round(durs[durs.length - 1] + 4)));

  const avgTopTitleLen = Math.round(topHalf.reduce((s, v) => s + v.title.length, 0) / topHalf.length);
  const bestTitleLengthMax = Math.min(48, Math.max(28, avgTopTitleLen + 4));

  const wordScores = new Map<string, number>();
  for (const v of topHalf) {
    const words = v.title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOP_TITLE_WORDS.has(w));
    const unique = new Set(words);
    unique.forEach((w) => {
      wordScores.set(w, (wordScores.get(w) ?? 0) + 1);
    });
  }
  const winningHookKeywords = [...wordScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w);

  const recommendations: string[] = [
    `Beste lengte op jouw kanaal: ${bestMin}–${bestMax} seconden (gebaseerd op je sterkste ${topHalf.length} Shorts).`,
    `Houd titels rond max ${bestTitleLengthMax} tekens zonder hashtags in de titel.`,
  ];
  if (avgViewPercentage !== null) {
    recommendations.push(
      avgViewPercentage >= 85
        ? `Sterke gemiddelde retentie (${avgViewPercentage}% APV). Houd snelle 2–3s beats en loop-eindes aan.`
        : `Gemiddelde retentie is ${avgViewPercentage}% APV. Kort de opening in tot max 8 woorden en verhoog het tempo.`,
    );
  }
  if (winningHookKeywords.length > 0) {
    recommendations.push(`Onderwerpen/woorden die beter scoren: ${winningHookKeywords.slice(0, 4).join(', ')}.`);
  }

  return {
    sampleSize: valid.length,
    hasSufficientData: true,
    medianViews,
    avgViewPercentage,
    bestDurationMinSec: bestMin,
    bestDurationMaxSec: bestMax,
    bestTitleLengthMax,
    winningHookKeywords,
    topVideos: sortedByViews.slice(0, 5),
    recommendations,
  };
}

export function generateViralShortDraft(
  topic: string,
  settings: Pick<AutopilotSettings, 'lockedVoice' | 'language' | 'loopEndings' | 'musicMode'>,
  insights?: ChannelInsights | null,
): ViralShortDraft {
  const cleanTopic = topic.trim() || (settings.language === 'en' ? 'Why silence makes people nervous' : 'Waarom stilte mensen onzeker maakt');
  const isEn = settings.language === 'en';
  const targetMin = insights?.hasSufficientData ? insights.bestDurationMinSec : 20;
  const targetMax = insights?.hasSufficientData ? insights.bestDurationMaxSec : 38;

  const rawTitle = cleanTopic.length <= 42 ? cleanTopic : cleanTopic.slice(0, 41).trim();
  const title = lintShortTitle(rawTitle).title || rawTitle;

  const sentences = isEn
    ? [
        `Stop explaining too much when ${cleanTopic.toLowerCase()}.`,
        `Most people think talking more creates trust.`,
        `In reality, it quietly hands away your control.`,
        `Look at what happens when you pause for 3 full seconds.`,
        `The other person leans in and starts filling the silence.`,
        `Stay calm, hold eye contact, and keep your answer short.`,
        settings.loopEndings
          ? `And that's exactly why you should remember this rule...`
          : `Test this once today and watch the shift.`,
      ]
    : [
        `Stop met te veel uitleggen bij: ${cleanTopic.toLowerCase()}.`,
        `De meeste mensen denken dat meer praten vertrouwen geeft.`,
        `Maar in werkelijkheid geef je dan juist je controle weg.`,
        `Kijk wat er gebeurt als je plots 3 seconden stil bent.`,
        `De ander leunt voorover en begint de stilte zelf op te vullen.`,
        `Blijf rustig, houd oogcontact en houd je antwoord kort.`,
        settings.loopEndings
          ? `En precies daarom moet je deze regel altijd onthouden...`
          : `Test dit vandaag één keer en zie direct het verschil.`,
      ];

  const script = sentences.join(' ');
  const beats = splitScriptToBeats(script);
  // Zorg dat frame 0 altijd een sterke visuele hook + prop heeft
  if (beats[0]) {
    beats[0].prop = beats[0].prop ?? 'exclamation';
    if (!beats[0].title) beats[0].title = isEn ? 'STOP THIS MISTAKE' : 'STOP DEZE FOUT';
  }
  const tempo: VideoTempo = 'snel';
  const audit = auditShortRetention(title, beats, tempo, targetMin, targetMax);
  const description = isEn
    ? `${title}. Quick psychology breakdown.\n\n#shorts #psychology #bodylanguage`
    : `${title}. Korte uitleg over psychologie en gedrag.\n\n#shorts #psychologie #gedrag`;
  const tags = isEn
    ? ['shorts', 'psychology', 'communication', 'mindset']
    : ['shorts', 'psychologie', 'gedrag', 'communicatie'];

  return {
    title,
    script,
    description,
    tags,
    format: '9:16',
    tempo,
    voice: settings.lockedVoice,
    musicPath: settings.musicMode || 'auto:auto',
    beats,
    audit,
  };
}
