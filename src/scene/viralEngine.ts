import { resolveMatchingVoice } from './language';
import { estimateBeatSeconds, splitScriptToBeats } from './timeline';
import { Beat, VideoFormat, VideoTempo } from './types';

export type EvidenceLevel = 'vuistregel' | 'aanwijzing' | 'getest';
export type HookType = 'claim_contrast' | 'question_curiosity' | 'story_situation';

export interface RetentionCurvePoint {
  ratio: number;
  audienceWatchRatio: number;
  relativeRetentionPerformance?: number;
}

export interface BeatDropFlag {
  beatIndex: number;
  startSec: number;
  endSec: number;
  drop: number;
  medianDrop: number;
  flagged: boolean;
  pose: string;
  prop: string;
  say: string;
}

export interface YoutubeShortMetric {
  videoId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  views: number;
  engagedViews?: number;
  likes: number;
  comments: number;
  shares?: number;
  subscribersLost?: number;
  avgViewDurationSec?: number;
  avgViewPercentage?: number;
  subscribersGained?: number;
  studioViewedPct?: number;
  hookType?: HookType;
  retentionCurve?: RetentionCurvePoint[];
}

export interface ChannelInsights {
  sampleSize: number;
  hasSufficientData: boolean;
  evidenceLevel: EvidenceLevel;
  phase: 'baseline' | 'testing' | 'optimizing';
  medianViews: number;
  medianEngagedViews: number | null;
  avgViewPercentage: number | null;
  bestDurationMinSec: number;
  bestDurationMaxSec: number;
  bestTitleLengthMax: number;
  winningHookKeywords: string[];
  hookTypeStats: Array<{ hookType: HookType; count: number; meanScore: number }>;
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

export interface TitleCandidate {
  title: string;
  score: number;
  length: number;
  angle: string;
  reason: string;
}

export interface ScheduleCandidate {
  utcIso: string;
  dutchLabel: string;
  dutchInput: string;
  slotName: string;
  score: number;
  reason: string;
}

export interface DecisionItem {
  key: 'topic' | 'hook' | 'title' | 'thumbnail' | 'schedule' | 'duration' | 'loop' | 'voice' | 'music' | 'factcheck';
  label: string;
  chosen: string;
  alternatives: string[];
  why: string;
  evidenceLevel: EvidenceLevel;
}

export interface ApprovalMetadata {
  approved: boolean;
  approvedAt: string;
  approvedTitle: string;
  approvedDescription: string;
  approvedTags: string[];
  approvedPrivacy: 'private' | 'unlisted' | 'public';
  scheduledPublishAtUtc: string;
  scheduledDutchLabel: string;
  thumbnailBeatIndex: number;
  thumbnailSlotLabel: string;
  thumbnailScore: number;
  pinnedComment: string;
  madeForKids: boolean;
  claimSourceDoi?: string;
  factcheckConfirmed?: boolean;
  studioViewedPct?: number | null;
  manualApvPct?: number | null;
  rejectionReason?: string;
  hookType?: HookType;
  templateVersion?: string;
  wordsPerSecond?: number;
  researchCitationId?: string;
  researchCitationText?: string;
  chosenHookText?: string;
  decisionSummary?: DecisionItem[];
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
  lockedVoice: 'en-US-AndrewNeural',
  language: 'en',
  niche: 'psychology & behavior',
  topics: [
    'Why silence makes people nervous',
    'The psychological effect of waiting 3 seconds',
    'Why people immediately watch your hands',
    'The simple phrase that commands instant respect',
    'Why over-explaining makes you look weak',
  ],
  shortsPerDay: 1,
  publishHourUtc: 17,
  loopEndings: true,
  minHookScore: 72,
  targetMinSec: 20,
  targetMaxSec: 26,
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
  const safeBeats = (Array.isArray(beats) ? beats : []).filter((b) => String(b?.say ?? '').trim().length > 0);
  const estimatedSeconds = Math.round(
    safeBeats.reduce((sum, b) => sum + estimateBeatSeconds(b?.say ?? '', tempo), 0) * 10,
  ) / 10;

  const firstBeat = safeBeats[0];
  const lastBeat = safeBeats[safeBeats.length - 1];
  const hookWords = firstBeat ? String(firstBeat?.say ?? '').trim().split(/\s+/).filter(Boolean).length : 0;

  // 1. Hook (0–25)
  let hookScore = 0;
  let hookTip = 'Sterke 0–2s hook met direct contrast.';
  if (firstBeat) {
    const firstSay = String(firstBeat?.say ?? '');
    if (!FILLER_OPENERS_RE.test(firstSay.trim())) hookScore += 7;
    else hookTip = 'Verwijder trage intro ("Hallo / In deze video") — start direct met de kern.';
    if (hookWords >= 3 && hookWords <= 12) hookScore += 6;
    else if (hookWords > 12) hookTip = 'Verkort de eerste zin tot max 10–12 woorden voor minder swipes.';
    if (HOOK_TRIGGER_RE.test(firstSay)) hookScore += 6;
    if (firstBeat.prop && firstBeat.prop !== 'none') hookScore += 3;
    if (String(firstBeat.title || '').trim().length > 0) hookScore += 3;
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
  const lastSay = String(lastBeat?.say ?? '');
  const hasSeamlessLoop = Boolean(
    lastBeat &&
      safeBeats.length >= 3 &&
      (LOOP_BRIDGE_RE.test(lastSay) || /\.\.\.$/.test(lastSay.trim()) || /\?$/.test(lastSay.trim())),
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
  if (firstBeat && FILLER_OPENERS_RE.test(String(firstBeat?.say ?? '').trim())) {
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

export function durationBucket(durationSec: number): 'kort (<=25s)' | 'midden (26-40s)' | 'lang (41-60s)' {
  if (durationSec <= 25) return 'kort (<=25s)';
  if (durationSec <= 40) return 'midden (26-40s)';
  return 'lang (41-60s)';
}

function qualityScore(m: YoutubeShortMetric): number {
  const rel = typeof m.retentionCurve?.[0]?.relativeRetentionPerformance === 'number'
    ? m.retentionCurve[0].relativeRetentionPerformance * 100
    : null;
  if (typeof m.studioViewedPct === 'number') return m.studioViewedPct;
  if (rel !== null) return rel;
  if (typeof m.avgViewPercentage === 'number') return m.avgViewPercentage;
  return 0;
}

export function flagWeakBeatsFromRetentionCurve(
  beats: Beat[],
  beatDurations: number[],
  curve: RetentionCurvePoint[],
): BeatDropFlag[] {
  if (!beats.length || !beatDurations.length || curve.length < 2) return [];
  const totalSec = beatDurations.reduce((s, d) => s + d, 0);
  if (totalSec <= 0) return [];
  const sorted = [...curve].sort((a, b) => a.ratio - b.ratio);
  const ratioAt = (sec: number): number => {
    const r = Math.max(0, Math.min(1, sec / totalSec));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].ratio >= r) {
        const a = sorted[i - 1];
        const b = sorted[i];
        const t = b.ratio > a.ratio ? (r - a.ratio) / (b.ratio - a.ratio) : 0;
        return a.audienceWatchRatio + (b.audienceWatchRatio - a.audienceWatchRatio) * t;
      }
    }
    return sorted[sorted.length - 1].audienceWatchRatio;
  };
  let cum = 0;
  const raw = beats.map((b, i) => {
    const startSec = cum;
    const endSec = cum + (beatDurations[i] ?? 2);
    cum = endSec;
    const drop = Math.max(0, ratioAt(startSec) - ratioAt(endSec));
    return {
      beatIndex: i,
      startSec: Math.round(startSec * 10) / 10,
      endSec: Math.round(endSec * 10) / 10,
      drop: Math.round(drop * 1000) / 1000,
      pose: b.figures[0]?.pose ?? 'idle',
      prop: b.prop ?? 'none',
      say: b.say,
    };
  });
  const drops = raw.map((r) => r.drop).sort((a, b) => a - b);
  const medianDrop = drops[Math.floor(drops.length / 2)] ?? 0;
  return raw.map((r) => ({
    ...r,
    medianDrop,
    flagged: medianDrop > 0 && r.drop > medianDrop * 1.5,
  }));
}

export function analyzeChannelPerformance(metrics: YoutubeShortMetric[]): ChannelInsights {
  const valid = metrics.filter((m) => m.views >= 0 && m.durationSec > 0 && m.durationSec <= 180);
  const hookOrder: HookType[] = ['claim_contrast', 'question_curiosity', 'story_situation'];
  const hookBuckets = new Map<HookType, number[]>();
  for (const ht of hookOrder) hookBuckets.set(ht, []);
  for (const v of valid) {
    if (v.hookType && hookBuckets.has(v.hookType)) {
      const sc = qualityScore(v);
      if (sc > 0) hookBuckets.get(v.hookType)!.push(sc);
    }
  }
  const hookTypeStats = hookOrder.map((ht) => {
    const arr = hookBuckets.get(ht)!;
    const mean = arr.length > 0 ? Math.round((arr.reduce((s, n) => s + n, 0) / arr.length) * 10) / 10 : 0;
    return { hookType: ht, count: arr.length, meanScore: mean };
  });

  const phase: ChannelInsights['phase'] =
    valid.length < 10 ? 'baseline' : valid.length < 30 ? 'testing' : 'optimizing';
  const hasPower = hookTypeStats.filter((h) => h.count >= 8).length >= 2;
  const evidenceLevel: EvidenceLevel = hasPower ? 'getest' : valid.length >= 5 ? 'aanwijzing' : 'vuistregel';

  const engagedVals = valid
    .map((v) => v.engagedViews)
    .filter((n): n is number => typeof n === 'number' && n >= 0)
    .sort((a, b) => a - b);
  const medianEngagedViews = engagedVals.length > 0 ? engagedVals[Math.floor(engagedVals.length / 2)] : null;

  if (valid.length < 5) {
    return {
      sampleSize: valid.length,
      hasSufficientData: false,
      evidenceLevel: 'vuistregel',
      phase: 'baseline',
      medianViews: valid[0]?.views ?? 0,
      medianEngagedViews,
      avgViewPercentage: valid[0]?.avgViewPercentage ?? null,
      bestDurationMinSec: 20,
      bestDurationMaxSec: 38,
      bestTitleLengthMax: 44,
      winningHookKeywords: [],
      hookTypeStats,
      topVideos: valid,
      recommendations: [
        `Basislijn-fase (${valid.length}/10 Shorts): nog niet optimaliseren op ruis. Verzamel eerst engagedViews en retentiecurves (dag 3, 7 en 28).`,
        'Alle scores en adviezen zijn nu vuistregels (nog niet bewezen op jouw kanaal).',
      ],
    };
  }

  const sortedByEngaged = [...valid].sort((a, b) => (b.engagedViews ?? b.views) - (a.engagedViews ?? a.views));
  const viewVals = valid.map((v) => v.views).sort((a, b) => a - b);
  const medianViews = viewVals[Math.floor(viewVals.length / 2)] ?? 0;

  const apvRows = valid.filter((v) => typeof v.avgViewPercentage === 'number' && (v.avgViewPercentage ?? 0) > 0);
  const avgViewPercentage =
    apvRows.length > 0
      ? Math.round((apvRows.reduce((s, v) => s + (v.avgViewPercentage ?? 0), 0) / apvRows.length) * 10) / 10
      : null;

  const ranked = [...valid].sort((a, b) => qualityScore(b) - qualityScore(a));
  const topHalf = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 2)));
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
    phase === 'baseline'
      ? `Basislijn-fase (${valid.length}/10): blijf consistent meten op dag 3, 7 en 28.`
      : phase === 'testing'
        ? `Test-fase (${valid.length}/30): test één factor (hooktype) met min. 8 video’s per variant.`
        : `Optimalisatie-fase (${valid.length} Shorts): rankt op engagedViews en relatieve retentie binnen dezelfde lengteklasse.`,
    `Voorzichtige ${evidenceLevel} (n=${valid.length}): lengte rond ${bestMin}–${bestMax}s (${durationBucket((bestMin + bestMax) / 2)}).`,
  ];
  if (medianEngagedViews !== null) {
    recommendations.push(`Mediaan engagedViews: ${medianEngagedViews.toLocaleString('nl-NL')} (kwaliteitssignaal boven autoplay-views).`);
  }
  if (winningHookKeywords.length > 0) {
    recommendations.push(`Herhalende woorden (${evidenceLevel}): ${winningHookKeywords.slice(0, 4).join(', ')}.`);
  }

  return {
    sampleSize: valid.length,
    hasSufficientData: hasPower,
    evidenceLevel,
    phase,
    medianViews,
    medianEngagedViews,
    avgViewPercentage,
    bestDurationMinSec: bestMin,
    bestDurationMaxSec: bestMax,
    bestTitleLengthMax,
    winningHookKeywords,
    hookTypeStats,
    topVideos: sortedByEngaged.slice(0, 5),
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
  const low = cleanTopic.toLowerCase();
  const isLove = /(love|liefde|date|dating|crush|miss|attract|relatie|text|appje|flirt)/.test(low);
  const isBoundary = /(boundary|boundaries|grens|grenzen|no\b|nee\b|guilt|manipul|walk away)/.test(low);
  const isStress = /(overthink|pieker|stress|sleep|slaap|calm|rust|mind|pressure)/.test(low);

  const rawTitle = cleanTopic.length <= 42 ? cleanTopic : cleanTopic.slice(0, 41).trim();
  const title = lintShortTitle(rawTitle).title || rawTitle;

  const sentences = isEn
    ? isLove
      ? [
          `Why do people lose interest right after you try too hard?`,
          `Replying in three seconds and dropping every plan erases real tension.`,
          `Attraction only grows when warm attention meets calm self-respect.`,
          `Try slowing your rhythm and leaving one moment unfinished.`,
          `Hold steady eye contact when you meet, then let them step closer.`,
          `Notice how quickly their curiosity shifts back toward you.`,
          settings.loopEndings
            ? `And that explains why this single shift changes how they pursue...`
            : `Test this shift once today and watch the difference.`,
        ]
      : isBoundary
        ? [
            `Why does saying yes too fast quietly cost you respect?`,
            `Every rushed excuse hands someone room to push your boundary again.`,
            `Boundaries only feel firm when your answer stays calm and brief.`,
            `Next time, drop the extra apology and state your line once.`,
            `Pick up your peace, protect your doorway, and step away calmly.`,
            `People adjust the second they see your standard will not bend.`,
            settings.loopEndings
              ? `Remember this exact reaction before you fold again...`
              : `Try holding one clean line today without explaining why.`,
          ]
        : isStress
          ? [
              `Why does your brain replay awkward moments louder at midnight?`,
              `Fighting racing thoughts only feeds the alarm keeping you awake.`,
              `Your nervous system drops out of panic through one physical reset.`,
              `Drop your shoulders, take one long slow exhale, and write one step down.`,
              `Step back mentally and focus only on what moves the next hour.`,
              `Clarity locks back in once your body feels grounded again.`,
              settings.loopEndings
                ? `And that explains why your focus returns the second you...`
                : `Try this physical reset tonight before overthinking starts.`,
            ]
          : [
              `Stop explaining too much during ${cleanTopic.toLowerCase()}.`,
              `Most people mistake extra words for genuine confidence.`,
              `In reality, calm restraint makes every sentence carry weight.`,
              `Look at what shifts when you hold three quiet seconds first.`,
              `The other person leans in and starts revealing what actually matters.`,
              `Stay relaxed, speak slightly slower, and end cleanly.`,
              settings.loopEndings
                ? `Which is why everything begins the exact second you pause...`
                : `Test this once today and watch the shift.`,
            ]
    : isLove
      ? [
          `Waarom zakt aandacht weg zodra jij altijd meteen beschikbaar bent?`,
          `Direct reageren en alles afzeggen haalt precies de gezonde spanning weg.`,
          `Aantrekkingskracht groeit pas waar warmte samengaat met eigenwaarde.`,
          `Houd je eigen ritme vast en rond fijne momenten op het hoogtepunt af.`,
          `Doe één kalme stap terug en laat de ander het laatste stukje lopen.`,
          `Je merkt direct hoe iemands nieuwsgierigheid weer naar jou trekt.`,
          settings.loopEndings
            ? `En precies daarom draait de dynamiek om zodra jij...`
            : `Test dit deze week één keer en let op het verschil.`,
        ]
      : isBoundary
        ? [
            `Waarom blijf je ja zeggen terwijl alles in jou nee schreeuwt?`,
            `Allerlei smoesjes verzinnen geeft de ander direct ruimte om te blijven duwen.`,
            `Een duidelijke grens voelt juist veiliger dan vage twijfel.`,
            `Zeg één korte zin zonder excuus en houd je toon volledig rustig.`,
            `Loop desnoods kalm weg in plaats van je energie weg te geven.`,
            `Mensen passen zich aan zodra ze voelen dat jouw deur echt dicht kan.`,
            settings.loopEndings
              ? `Onthoud dat moment precies voordat je weer toegeeft...`
              : `Oefen vandaag één duidelijke nee zonder verontschuldiging.`,
          ]
        : isStress
          ? [
              `Waarom speelt je brein juist laat op de avond alles steeds opnieuw af?`,
              `Tegen piekergedachten vechten zet het innerlijke alarm alleen maar harder aan.`,
              `Je hoofd zakt pas zodra je lichaam een concreet rustsignaal krijgt.`,
              `Adem twee tellen langer uit en schrijf één kleine actie voor morgen op.`,
              `Klap daarna je gedachten dicht en richt je blik op nu.`,
              `De ruis trekt weg zodra morgen ergens veilig geparkeerd staat.`,
              settings.loopEndings
                ? `En precies dat verklaart waarom rust terugkomt zodra je...`
                : `Probeer deze korte reset vanavond nog één keer.`,
            ]
          : [
              `Stop met te veel uitleggen bij ${cleanTopic.toLowerCase()}.`,
              `De meeste mensen denken dat meer woorden meteen sterker klinken.`,
              `Maar rustige beheersing geeft elke zin direct dubbel gewicht.`,
              `Kijk wat er gebeurt zodra je eerst twee rustige tellen wacht.`,
              `De ander leunt voorover en vult zelf aan wat er werkelijk speelt.`,
              `Blijf ontspannen, houd oogcontact en rond helder af.`,
              settings.loopEndings
                ? `En precies daarom begint elk sterk gesprek bij...`
                : `Test dit vandaag één keer en zie direct het verschil.`,
            ];

  const script = sentences.join(' ');
  const beats = splitScriptToBeats(script);
  if (beats[0]) {
    beats[0].prop = isLove ? 'heart' : isBoundary ? 'shield' : isStress ? 'moon' : (beats[0].prop ?? 'exclamation');
    beats[0].lighting = 'spotlight';
    if (!beats[0].title) beats[0].title = isEn ? 'STOP THIS MISTAKE' : 'STOP DEZE FOUT';
  }
  const lastBeat = beats[beats.length - 1];
  if (lastBeat) {
    lastBeat.lighting = 'halo';
  }
  const tempo: VideoTempo = 'snel';
  const audit = auditShortRetention(title, beats, tempo, targetMin, targetMax);
  const description = isEn
    ? `${title}. Quick psychology breakdown.\n\n#shorts #psychology #bodylanguage`
    : `${title}. Korte uitleg over psychologie en gedrag.\n\n#shorts #psychologie #gedrag`;
  const tags = isEn
    ? ['shorts', 'psychology', 'communication', 'mindset']
    : ['shorts', 'psychologie', 'gedrag', 'communicatie'];

  const resolved = resolveMatchingVoice(script, settings.lockedVoice, isEn ? 'en' : 'nl');
  return {
    title,
    script,
    description,
    tags,
    format: '9:16',
    tempo,
    voice: resolved.voice,
    musicPath: settings.musicMode || 'auto:auto',
    beats,
    audit,
  };
}

export function buildTitleCandidates(baseTitle: string, script: string, language: 'nl' | 'en' = 'nl'): TitleCandidate[] {
  const rawBase = baseTitle.replace(/\s+/g, ' ').trim();
  const isGoalHookTitle = /^how\s+to\s+.+\(\s*without\s+.+\)\s*$/i.test(rawBase);
  if (isGoalHookTitle) {
    const cleanLen = rawBase.length;
    const withoutStripped = rawBase.replace(/\s*\(\s*without.*$/i, '').trim();
    return [
      {
        title: rawBase,
        score: 20,
        length: cleanLen,
        angle: 'Jouw hook-titel (How To / Without)',
        reason: 'Volgt exact de gekozen formule: How To [4–6 woorden] (Without [max 3 woorden]).',
      },
      {
        title: withoutStripped,
        score: 17,
        length: withoutStripped.length,
        angle: 'Korte versie zonder haakjes',
        reason: 'Kortere variant voor maximale leesbaarheid op smalle mobiele schermen.',
      },
    ];
  }

  const cleanBase = lintShortTitle(baseTitle).title || (language === 'en' ? 'Why silence works' : 'Waarom stilte werkt');
  const firstClause = (script || '').split(/[.!?]/)[0]?.trim() || '';
  const hasSilence = /\b(stilte|stil|silence|pause|3 second)/i.test(`${cleanBase} ${firstClause}`);
  const isEn = language === 'en';
  const safeSliceWords = (text: string, maxLen: number) => {
    if (text.length <= maxLen) return text;
    const cut = text.slice(0, maxLen);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > 8 ? cut.slice(0, lastSpace) : cut).trim();
  };

  const rawPool: Array<{ title: string; angle: string }> = isEn
    ? [
        { title: cleanBase, angle: 'Directe kern' },
        {
          title: hasSilence
            ? 'Why 3 Seconds of Silence Wins'
            : `Don't Ignore: ${safeSliceWords(cleanBase, 29)}`,
          angle: 'Nieuwsgierigheid + contrast',
        },
        {
          title: `The Secret Behind ${safeSliceWords(cleanBase.replace(/^(why|stop|never|the)\s+/i, ''), 26)}`,
          angle: 'Geheim / contrast',
        },
      ]
    : [
        { title: cleanBase, angle: 'Directe kern' },
        {
          title: hasSilence
            ? 'Waarom 3 seconden stilte werkt'
            : `Maak nooit deze fout: ${safeSliceWords(cleanBase, 21)}`,
          angle: 'Nieuwsgierigheid + contrast',
        },
        {
          title: `Het geheim van ${safeSliceWords(cleanBase.replace(/^(waarom|stop|nooit|de|het)\s+/i, ''), 27)}`,
          angle: 'Geheim / hook-woord',
        },
      ];

  const seen = new Set<string>();
  const unique: TitleCandidate[] = [];
  for (const item of rawPool) {
    const lint = lintShortTitle(item.title);
    const key = lint.title.toLowerCase();
    if (!lint.title || seen.has(key)) continue;
    seen.add(key);
    const reason =
      lint.issues.length === 0
        ? `${lint.length} tekens (binnen 45), sterk hook-woord, geen hashtags in de titel.`
        : lint.issues[0];
    unique.push({
      title: lint.title,
      score: lint.score,
      length: lint.length,
      angle: item.angle,
      reason,
    });
  }
  return unique.sort((a, b) => b.score - a.score || a.length - b.length);
}

function getAmsterdamParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Amsterdam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  const hour = get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: hour === 24 ? 0 : hour,
    minute: get('minute'),
  };
}

export function formatDutchDateTime(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('nl-NL', {
    timeZone: 'Europe/Amsterdam',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function dateToDutchInput(date: Date): string {
  const p = getAmsterdamParts(date);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export function dutchInputToUtcIso(dutchInput: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(dutchInput.trim());
  if (!m) return new Date(Date.now() + 3600_000).toISOString();
  const [, yStr, moStr, dStr, hStr, miStr] = m;
  const targetY = Number(yStr);
  const targetMo = Number(moStr);
  const targetD = Number(dStr);
  const targetH = Number(hStr);
  const targetMi = Number(miStr);

  // Start met UTC-gok en corrigeer exact met Europe/Amsterdam offset (werkt voor zowel CET +1 als CEST +2)
  const utcGuess = Date.UTC(targetY, targetMo - 1, targetD, targetH, targetMi);
  const p = getAmsterdamParts(new Date(utcGuess));
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  const offsetMs = asIfUtc - utcGuess;
  return new Date(utcGuess - offsetMs).toISOString();
}

export function buildDutchScheduleCandidates(now: Date = new Date()): ScheduleCandidate[] {
  const pNow = getAmsterdamParts(now);
  const pad = (n: number) => String(n).padStart(2, '0');

  const slotDefs: Array<{ hour: number; minute: number; slotName: string; score: number; reason: string }> = [
    {
      hour: 18,
      minute: 30,
      slotName: 'Avondpiek NL (18:30)',
      score: 94,
      reason: 'Beste NL Shorts-piek na werk/school: kijkers scrollen langer, minder ochtend-afhakers dan 08:00.',
    },
    {
      hour: 20,
      minute: 0,
      slotName: 'Late avond NL (20:00)',
      score: 88,
      reason: 'Sterke tweede piek voor herhaalde views & reacties op psychologie/uitleg-Shorts.',
    },
    {
      hour: 12,
      minute: 15,
      slotName: 'Lunchpauze NL (12:15)',
      score: 81,
      reason: 'Snelle piek in de middagpauze; goed als je 2 Shorts per dag plant.',
    },
  ];

  const out: ScheduleCandidate[] = slotDefs.map((s) => {
    const todayInput = `${pNow.year}-${pad(pNow.month)}-${pad(pNow.day)}T${pad(s.hour)}:${pad(s.minute)}`;
    let utcIso = dutchInputToUtcIso(todayInput);
    let chosenInput = todayInput;
    if (new Date(utcIso).getTime() <= now.getTime() + 15 * 60_000) {
      const tomorrow = new Date(Date.UTC(pNow.year, pNow.month - 1, pNow.day + 1));
      const pTom = getAmsterdamParts(tomorrow);
      chosenInput = `${pTom.year}-${pad(pTom.month)}-${pad(pTom.day)}T${pad(s.hour)}:${pad(s.minute)}`;
      utcIso = dutchInputToUtcIso(chosenInput);
    }
    return {
      utcIso,
      dutchLabel: formatDutchDateTime(utcIso),
      dutchInput: chosenInput,
      slotName: s.slotName,
      score: s.score,
      reason: s.reason,
    };
  });

  return out.sort((a, b) => b.score - a.score);
}

export function buildPinnedCommentSuggestion(title: string, language: 'nl' | 'en' = 'nl'): string {
  const clean = lintShortTitle(title).title || title;
  if (language === 'en') {
    return `Have you noticed this happening in real life? Drop your take below 👇 (${clean})`;
  }
  return `Herken je dit in het dagelijks leven? Laat hieronder weten wat jij in zo'n moment doet 👇`;
}

export function buildDecisionReport(params: {
  topic: string;
  availableTopics?: string[];
  titleCandidates: TitleCandidate[];
  chosenTitle: string;
  scheduleCandidates: ScheduleCandidate[];
  chosenScheduleLabel: string;
  bestThumbLabel: string;
  bestThumbScore: number;
  runnerUpThumbLabel?: string;
  runnerUpThumbScore?: number;
  audit: RetentionAuditResult;
  voice: string;
  musicDesc: string;
  insights?: ChannelInsights | null;
}): DecisionItem[] {
  const otherTopics = (params.availableTopics ?? []).filter((t) => t.trim() && t.trim() !== params.topic.trim()).slice(0, 2);
  const altTitles = params.titleCandidates
    .filter((c) => c.title !== params.chosenTitle)
    .map((c) => `"${c.title}" (${c.score}/20)`);
  const altTimes = params.scheduleCandidates
    .filter((s) => s.dutchLabel !== params.chosenScheduleLabel)
    .map((s) => `${s.slotName} (${s.score}/100)`);
  const winnerTitle = params.titleCandidates.find((c) => c.title === params.chosenTitle) ?? params.titleCandidates[0];
  const winnerTime = params.scheduleCandidates.find((s) => s.dutchLabel === params.chosenScheduleLabel) ?? params.scheduleCandidates[0];
  const hookCheck = params.audit.checks.find((c) => c.key === 'hook');
  const loopCheck = params.audit.checks.find((c) => c.key === 'loop');
  const durCheck = params.audit.checks.find((c) => c.key === 'duration');

  const ev: EvidenceLevel = params.insights?.evidenceLevel ?? 'vuistregel';
  return [
    {
      key: 'topic',
      label: 'Onderwerp',
      chosen: params.topic,
      alternatives: otherTopics.length > 0 ? otherTopics : ['(geen andere ongebruikte onderwerpen)'],
      why: params.insights?.hasSufficientData
        ? `Gekozen op basis van engagedViews en retentie (n=${params.insights.sampleSize}).`
        : 'Eerste ongebruikte onderwerp in de basislijn/testfase (nog niet geoptimaliseerd op ruis).',
      evidenceLevel: ev,
    },
    {
      key: 'title',
      label: 'Titel',
      chosen: `"${params.chosenTitle}"`,
      alternatives: altTitles,
      why: winnerTitle?.reason ?? 'Korter dan 45 tekens met sterk hook-woord en zonder hashtags in de titel.',
      evidenceLevel: 'vuistregel',
    },
    {
      key: 'thumbnail',
      label: 'Thumbnail / Eerste frame',
      chosen: `${params.bestThumbLabel} (score ${params.bestThumbScore})`,
      alternatives: params.runnerUpThumbLabel
        ? [`${params.runnerUpThumbLabel} (score ${params.runnerUpThumbScore ?? 0})`]
        : [],
      why: 'In de swipe-feed telt vooral het eerste frame; dit helpt bij zoeken/kanaalpagina. Meet contrast & leesbaarheid op 120px breed.',
      evidenceLevel: 'vuistregel',
    },
    {
      key: 'schedule',
      label: 'Publicatietijd (NL)',
      chosen: params.chosenScheduleLabel,
      alternatives: altTimes,
      why: winnerTime?.reason ?? 'Afgestemd op Nederlandse kijktijden (Europe/Amsterdam, CET/CEST automatisch).',
      evidenceLevel: 'vuistregel',
    },
    {
      key: 'hook',
      label: '0–2s Opening',
      chosen: `${params.audit.hookWords} woorden (${hookCheck?.score ?? 0}/25)`,
      alternatives: ['Trage intro ("Hallo / In deze video") afgewezen'],
      why: `${hookCheck?.tip ?? 'Direct beginnen voorkomt wegswipen.'} Werkelijke hookscore komt later uit audienceWatchRatio op 2s + Studio "Viewed vs swiped".`,
      evidenceLevel: 'vuistregel',
    },
    {
      key: 'duration',
      label: 'Lengte',
      chosen: `${params.audit.estimatedSeconds}s (${durationBucket(params.audit.estimatedSeconds)})`,
      alternatives: ['Vergelijk APV alleen binnen dezelfde lengteklasse'],
      why: durCheck?.tip ?? 'Duur vertekent kijktijd; vergelijk alleen met Shorts uit dezelfde lengteklasse.',
      evidenceLevel: ev,
    },
    {
      key: 'loop',
      label: 'Loop-einde',
      chosen: params.audit.hasSeamlessLoop ? 'Aan (open brug naar begin)' : 'Uit (vaste afsluiting)',
      alternatives: params.audit.hasSeamlessLoop ? ['Vaste "Bedankt voor het kijken" afgewezen'] : ['Open brug-einde beschikbaar'],
      why: loopCheck?.tip ?? 'Hypothese om herkijken (APV > 100%) te stimuleren; toets op je eigen retentiecurves.',
      evidenceLevel: 'vuistregel',
    },
    {
      key: 'voice',
      label: 'Stem & intonatie',
      chosen: params.voice,
      alternatives: ['Grote pitch-sprongen afgewezen (klonk als andere verteller)'],
      why: 'Vaste kanaalstem met pitch op 0–3Hz voor één herkenbare verteller; aparte stem alleen bij directe personage-dialoog.',
      evidenceLevel: 'vuistregel',
    },
    {
      key: 'music',
      label: 'Achtergrondmuziek',
      chosen: params.musicDesc,
      alternatives: ['Harde muziek of geen sfeer afgewezen'],
      why: 'Op -27 LUFS achter de spraak gemixt zodat emotie meebeweegt zonder de stem te overstemmen.',
      evidenceLevel: 'vuistregel',
    },
  ];
}

