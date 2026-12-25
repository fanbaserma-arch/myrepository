import {
  buildVariedShortDraft,
  PsychologyThemeId,
  QuestionHookBlueprint,
} from './psychologyEngine';
import {
  AutopilotSettings,
  ChannelInsights,
  EvidenceLevel,
  HookType,
  ViralShortDraft,
  YoutubeShortMetric,
} from './viralEngine';

export interface AutopilotGoalOption {
  id: string;
  views: number;
  label: string;
  shortLabel: string;
}

export const AUTOPILOT_GOALS: AutopilotGoalOption[] = [
  { id: '1m', views: 1_000_000, label: 'Short met 1 miljoen views', shortLabel: '1M views' },
  { id: '100k', views: 100_000, label: 'Short met 100K views', shortLabel: '100K views' },
  { id: '10k', views: 10_000, label: 'Short met 10K views', shortLabel: '10K views' },
  { id: '1k', views: 1_000, label: 'Eerste 1K views', shortLabel: '1K views' },
];

export interface GoalAnalysisDataQuality {
  totalCount: number;
  apvCount: number;
  retentionCurveCount: number;
  engagedViewsCount: number;
  lastFetchedAt: string | null;
}

export interface GoalAnalysisResult {
  goalViews: number;
  goalLabel: string;
  hitCount: number;
  totalCount: number;
  bestViews: number;
  bestEngagedViews: number | null;
  gapToGoal: number;
  progressPct: number;
  evidenceLevel: EvidenceLevel;
  summary: string;
  whyAchieved: string[];
  whyMissed: string[];
  scriptTips: string[];
  dataQuality: GoalAnalysisDataQuality;
}

export interface HookTitleValidation {
  valid: boolean;
  actionWords: number;
  withoutWords: number;
  issues: string[];
}

export interface FactBasedDuration {
  targetSec: number;
  minSec: number;
  maxSec: number;
  evidenceLevel: EvidenceLevel;
  sampleCount: number;
  basisLabel: string;
}

export interface GoalHookPreset {
  id: string;
  title: string;
  topicHint: string;
  angle: string;
}

export const GOAL_HOOK_PRESETS: GoalHookPreset[] = [
  {
    id: 'fun-talk',
    title: 'How To Be Fun To Talk To (Without Being Boring)',
    topicHint: 'gesprekken leuk maken',
    angle: 'Sociaal & aantrekkingskracht',
  },
  {
    id: 'make-like',
    title: 'How To Make People Like You Instantly (Without Trying Hard)',
    topicHint: 'aardig gevonden worden',
    angle: 'Eerste indruk',
  },
  {
    id: 'earn-respect',
    title: 'How To Earn Instant Respect From Anyone (Without Being Loud)',
    topicHint: 'respect afdwingen met rust',
    angle: 'Respect & status',
  },
  {
    id: 'stop-overthinking',
    title: 'How To Stop Overthinking Every Single Night (Without Losing Focus)',
    topicHint: 'stoppen met piekeren',
    angle: 'Psychologie & rust',
  },
  {
    id: 'confident-voice',
    title: 'How To Sound Confident In Every Conversation (Without Faking It)',
    topicHint: 'zelfverzekerd klinken',
    angle: 'Lichaamstaal & stem',
  },
  {
    id: 'handle-silence',
    title: 'How To Use Silence To Gain Control (Without Being Awkward)',
    topicHint: 'stilte gebruiken in gesprekken',
    angle: 'Kracht van stilte',
  },
  {
    id: 'set-boundaries',
    title: 'How To Set Strong Personal Boundaries Fast (Without Feeling Guilty)',
    topicHint: 'grenzen stellen zonder schuldgevoel',
    angle: 'Grenzen & zelfwaarde',
  },
  {
    id: 'read-people',
    title: 'How To Read What People Really Mean (Without Guessing Wrong)',
    topicHint: 'mensen leren lezen',
    angle: 'Gedrag & signalen',
  },
];

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Validates the exact requested Shorts hook-title format:
 * "How To [4-6 words] (Without [1-3 words])"
 */
export function validateHookTitle(rawTitle: string): HookTitleValidation {
  const clean = rawTitle.replace(/\s+/g, ' ').trim();
  const match = /^how\s+to\s+(.+?)\s*\(\s*without\s+(.+?)\s*\)\s*[.!?]*$/i.exec(clean);

  if (!match) {
    return {
      valid: false,
      actionWords: 0,
      withoutWords: 0,
      issues: ['Gebruik de vorm: How To [4–6 woorden] (Without [max 3 woorden]).'],
    };
  }

  const actionWords = match[1].trim().split(/\s+/).filter(Boolean).length;
  const withoutWords = match[2].trim().split(/\s+/).filter(Boolean).length;
  const issues: string[] = [];

  if (actionWords < 4 || actionWords > 6) {
    issues.push(`Het eerste deel na "How To" heeft ${actionWords} woorden (doel: 4–6 woorden).`);
  }
  if (withoutWords < 1 || withoutWords > 3) {
    issues.push(`Het deel na "Without" heeft ${withoutWords} woorden (doel: maximaal 3 woorden).`);
  }

  return {
    valid: issues.length === 0,
    actionWords,
    withoutWords,
    issues,
  };
}

/**
 * Returns ranked hook-title candidates strictly following:
 * "How To [4-6 words] (Without [max 3 words])"
 */
export function generateGoalHookTitles(customTopic = '', seed = 0): GoalHookPreset[] {
  const topic = customTopic.trim();
  if (topic) {
    const cleaned = topic
      .replace(/^how\s+to\s+/i, '')
      .replace(/\s*\(without.*$/i, '')
      .replace(/[?!.]+$/g, '')
      .trim();
    const words = cleaned.split(/\s+/).filter(Boolean);
    const hasCustomEnglish = /^[a-zA-Z0-9\s',-]+$/.test(cleaned) && words.length >= 4 && words.length <= 6;
    if (hasCustomEnglish) {
      const cap = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
      const customPreset: GoalHookPreset = {
        id: 'custom-hook',
        title: `How To ${cap} (Without Trying Hard)`,
        topicHint: topic,
        angle: 'Op jouw onderwerp',
      };
      const rotated = [
        ...GOAL_HOOK_PRESETS.slice(seed % GOAL_HOOK_PRESETS.length),
        ...GOAL_HOOK_PRESETS.slice(0, seed % GOAL_HOOK_PRESETS.length),
      ];
      return [customPreset, ...rotated.slice(0, 3)];
    }
  }

  const offset = Math.abs(seed) % GOAL_HOOK_PRESETS.length;
  const rotated = [...GOAL_HOOK_PRESETS.slice(offset), ...GOAL_HOOK_PRESETS.slice(0, offset)];
  return rotated.slice(0, 4);
}

/**
 * Calculates the target video duration (seconds) from real channel snapshots
 * whenever enough data exists, and honestly labels rule-of-thumb when n < 5.
 */
export function calculateFactBasedDuration(
  insights: ChannelInsights | null | undefined,
  snapshots: YoutubeShortMetric[],
): FactBasedDuration {
  const valid = snapshots.filter((s) => s.durationSec >= 8 && s.durationSec <= 180);
  if (valid.length >= 10) {
    const ranked = [...valid].sort((a, b) => {
      const scoreA = (a.engagedViews ?? a.views) * ((a.avgViewPercentage ?? 60) / 100);
      const scoreB = (b.engagedViews ?? b.views) * ((b.avgViewPercentage ?? 60) / 100);
      return scoreB - scoreA;
    });
    const topSlice = ranked.slice(0, Math.max(4, Math.ceil(ranked.length * 0.4)));
    const topDurs = topSlice.map((s) => s.durationSec);
    const rawTarget = Math.round(median(topDurs));
    const targetSec = Math.max(20, Math.min(26, rawTarget));
    const minSec = 20;
    const maxSec = 26;
    const ev: EvidenceLevel = insights?.evidenceLevel ?? (valid.length >= 16 ? 'getest' : 'aanwijzing');
    return {
      targetSec,
      minSec,
      maxSec,
      evidenceLevel: ev,
      sampleCount: valid.length,
      basisLabel: `Gebaseerd op ${valid.length} video's (top ${topSlice.length} op engagedViews × APV, begrensd binnen 20–26s).`,
    };
  }

  return {
    targetSec: 23,
    minSec: 20,
    maxSec: 26,
    evidenceLevel: 'vuistregel',
    sampleCount: valid.length,
    basisLabel:
      valid.length > 0
        ? `Nog ${Math.max(0, 10 - valid.length)} video('s) nodig voor harde conclusies (${valid.length}/10). Vaste richtwaarde: 20–26s.`
        : 'Nog 10 video’s nodig voor conclusies (0/10). Vaste richtwaarde: 20–26s en 55–70 woorden.',
  };
}

interface RetentionDropMoment {
  videoTitle: string;
  second: number;
  ratio: number;
  dropPct: number;
  phaseLabel: 'hook (0–3s)' | 'opbouw' | 'middenstuk' | 'slot / loop';
}

function findSteepestRetentionDrop(snapshots: YoutubeShortMetric[]): RetentionDropMoment | null {
  let worst: RetentionDropMoment | null = null;
  for (const s of snapshots) {
    const curve = s.retentionCurve;
    if (!Array.isArray(curve) || curve.length < 3 || s.durationSec <= 0) continue;
    const sorted = [...curve].sort((a, b) => a.ratio - b.ratio);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const drop = prev.audienceWatchRatio - curr.audienceWatchRatio;
      const dropPct = Math.round(drop * 100);
      if (dropPct < 5) continue;
      if (!worst || dropPct > worst.dropPct) {
        const second = Math.max(1, Math.round(curr.ratio * s.durationSec));
        const phaseLabel: RetentionDropMoment['phaseLabel'] =
          second <= 3
            ? 'hook (0–3s)'
            : curr.ratio < 0.35
              ? 'opbouw'
              : curr.ratio < 0.78
                ? 'middenstuk'
                : 'slot / loop';
        worst = {
          videoTitle: s.title || 'Jouw Short',
          second,
          ratio: curr.ratio,
          dropPct,
          phaseLabel,
        };
      }
    }
  }
  return worst;
}

/**
 * Compares the channel's actual performance against the chosen goal (e.g. 1M views)
 * and explains clearly why videos DID or DID NOT reach the target, plus concrete script tips.
 */
export function analyzeAgainstGoal(
  snapshots: YoutubeShortMetric[],
  goalViews: number,
  insights?: ChannelInsights | null,
  lastFetchedAt: string | null = null,
): GoalAnalysisResult {
  const goalOpt = AUTOPILOT_GOALS.find((g) => g.views === goalViews);
  const goalLabel = goalOpt?.label ?? `Short met ${goalViews.toLocaleString('nl-NL')} views`;
  const valid = snapshots.filter((s) => s.views >= 0);

  const apvCount = valid.filter((s) => typeof s.avgViewPercentage === 'number').length;
  const retentionCurveCount = valid.filter((s) => Array.isArray(s.retentionCurve) && s.retentionCurve.length >= 2).length;
  const engagedViewsCount = valid.filter((s) => typeof s.engagedViews === 'number').length;
  const dataQuality: GoalAnalysisDataQuality = {
    totalCount: valid.length,
    apvCount,
    retentionCurveCount,
    engagedViewsCount,
    lastFetchedAt,
  };

  if (valid.length === 0) {
    return {
      goalViews,
      goalLabel,
      hitCount: 0,
      totalCount: 0,
      bestViews: 0,
      bestEngagedViews: null,
      gapToGoal: goalViews,
      progressPct: 0,
      evidenceLevel: 'vuistregel',
      summary: 'Er zijn nog geen geanalyseerde Shorts beschikbaar. Klik op "Run analyse" zodra YouTube Studio is gesynchroniseerd.',
      whyAchieved: [],
      whyMissed: [
        'Nog geen echte views, retentie (APV) of "blijven kijken"-percentages gemeten.',
        'Richt de eerste 10 Shorts eerst op basislijn-data voordat je harde conclusies trekt.',
      ],
      scriptTips: [
        'Begin zin 1 direct met spanning of contrast (max. 7–8 woorden, geen "hey/welkom").',
        'Wissel elke 2–3 seconden van pose, symbool of spotlight zodat kijkers blijven hangen.',
        'Eindig met een open loop-zin ("And that is the exact reason why...") die aansluit op het begin.',
      ],
      dataQuality,
    };
  }

  const hits = valid.filter((s) => s.views >= goalViews);
  const misses = valid.filter((s) => s.views < goalViews);
  const sortedByViews = [...valid].sort((a, b) => b.views - a.views);
  const best = sortedByViews[0];
  const progressPct = Math.min(100, Number(((best.views / Math.max(1, goalViews)) * 100).toFixed(1)));
  const ev: EvidenceLevel = insights?.evidenceLevel ?? (valid.length >= 16 ? 'aanwijzing' : 'vuistregel');

  const apvVals = valid.map((s) => s.avgViewPercentage).filter((v): v is number => typeof v === 'number');
  const medApv = apvVals.length > 0 ? Number(median(apvVals).toFixed(1)) : null;

  const avgDurVals = valid
    .map((s) => s.avgViewDurationSec)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const medAvgDur = avgDurVals.length > 0 ? Number(median(avgDurVals).toFixed(1)) : null;

  const viewedVals = valid.map((s) => s.studioViewedPct).filter((v): v is number => typeof v === 'number');
  const medViewed = viewedVals.length > 0 ? Number(median(viewedVals).toFixed(1)) : null;

  const engVals = valid.map((s) => s.engagedViews).filter((v): v is number => typeof v === 'number');
  const bestEng = engVals.length > 0 ? Math.max(...engVals) : null;

  const whyAchieved: string[] = [];
  const whyMissed: string[] = [];
  const scriptTips: string[] = [];

  if (hits.length > 0) {
    const hitApv = hits.map((s) => s.avgViewPercentage).filter((v): v is number => typeof v === 'number');
    whyAchieved.push(`${hits.length} van ${valid.length} Shorts haalden het doel van ${goalViews.toLocaleString('nl-NL')} views.`);
    if (hitApv.length > 0) {
      whyAchieved.push(`Top-Shorts hielden een gemiddelde APV van ${median(hitApv).toFixed(1)}% vast.`);
    }
  } else {
    whyMissed.push(`Beste Short staat op ${best.views.toLocaleString('nl-NL')} views (nog ${(goalViews - best.views).toLocaleString('nl-NL')} onder het doel).`);
  }

  if (medApv !== null) {
    if (medApv >= 85) {
      whyAchieved.push(`Sterke basisretentie: mediaan APV is ${medApv}% (kijkers kijken bijna alles of herkijken).`);
      scriptTips.push(`Je retentie is sterk (${medApv}% APV): schaal nu met variaties op dezelfde titelformule als "${best.title.slice(0, 48)}".`);
    } else if (medApv < 70) {
      whyMissed.push(`Mediaan APV is ${medApv}% — kijkers haken te vroeg af. Kort het midden in en maak het einde naadloos.`);
      scriptTips.push(
        medAvgDur !== null
          ? `Kijkers haken gemiddeld al af rond ${medAvgDur}s: zet de belangrijkste clou vóór seconde ${Math.max(4, Math.floor(medAvgDur * 0.85))} en schrap opvulzinnen.`
          : 'Schrap inleidingen in je script en zet elke 2–3 seconden een nieuwe beat met duidelijke handeling.',
      );
    } else {
      whyMissed.push(`Mediaan APV is ${medApv}% — solide basis, maar voor ${goalViews.toLocaleString('nl-NL')} views helpt een hogere herkijk-score.`);
      scriptTips.push(`Til je APV van ${medApv}% richting 85%+: laat de laatste zin inhoudelijk naadloos teruglopen in zin 1 zodat kijkers opnieuw beginnen.`);
    }
  } else {
    whyMissed.push('Geen retentiepercentage (APV) beschikbaar om afhaakmomenten precies aan te wijzen.');
    scriptTips.push('YouTube Studio levert APV meestal 24–48 uur na publicatie; draai daarna opnieuw "Run analyse" (of GitHub Actions → mode: analyze) zodat exacte afhaaksecondes meelopen.');
  }

  const dropMoment = findSteepestRetentionDrop(valid);
  if (dropMoment) {
    whyMissed.push(
      `Grootste dip in de retentiecurve: -${dropMoment.dropPct}% rond seconde ${dropMoment.second} (${dropMoment.phaseLabel}) in "${dropMoment.videoTitle.slice(0, 42)}".`,
    );
    if (dropMoment.phaseLabel === 'hook (0–3s)') {
      scriptTips.push(`Fix je opening (dip rond ${dropMoment.second}s): begin direct met een herkenbare conflictzin + spotlight en één visueel symbool in frame 1.`);
    } else if (dropMoment.phaseLabel === 'opbouw') {
      scriptTips.push(`De opbouw lekt kijkers rond ${dropMoment.second}s: vervang uitlegzinnen door één concreet voorbeeld en voeg een extra beweging toe (bijv. naar elkaar toe lopen of deur).`);
    } else if (dropMoment.phaseLabel === 'middenstuk') {
      scriptTips.push(`Het middenstuk zakt in rond ${dropMoment.second}s: knip 1–2 zinnen uit het midden of voeg een plotwending toe ("But here is what actually happens...").`);
    } else {
      scriptTips.push(`Kijkers verlaten je Short vlak voor het einde (seconde ${dropMoment.second}): haal samenvattingen weg en maak de laatste zin een open brug naar de eerste.`);
    }
  }

  if (medViewed !== null) {
    if (medViewed >= 70) {
      whyAchieved.push(`Goede 0–2s hook: ${medViewed}% bleef kijken in plaats van direct wegswipen.`);
    } else {
      whyMissed.push(`Slechts ${medViewed}% bleef kijken (Studio). Verscherp het eerste frame en de eerste zin.`);
      scriptTips.push(`Zet je "blijven kijken"-score omhoog vanaf ${medViewed}%: open met een directe belofte of waarschuwing in maximaal 7 woorden en gebruik geen trage intro.`);
    }
  }

  // Engagement signals (always available via YouTube Data API)
  const totalViews = valid.reduce((sum, s) => sum + s.views, 0);
  const totalLikes = valid.reduce((sum, s) => sum + (s.likes || 0), 0);
  const totalComments = valid.reduce((sum, s) => sum + (s.comments || 0), 0);
  const totalShares = valid.reduce((sum, s) => sum + (s.shares || 0), 0);
  if (totalViews >= 200) {
    const likeRate = (totalLikes / totalViews) * 100;
    const commentRate = (totalComments / totalViews) * 100;
    const shareRate = (totalShares / totalViews) * 100;
    if (likeRate < 2.0) {
      scriptTips.push(`Like-ratio is ${likeRate.toFixed(1)}% (laag): verwerk een scherp contrast of herkenbaar gedragspatroon waar kijkers zich meteen in herkennen.`);
    } else if (likeRate >= 4.0) {
      whyAchieved.push(`Sterke betrokkenheid: ${likeRate.toFixed(1)}% like-ratio over ${valid.length} Shorts.`);
    }
    if (commentRate < 0.15) {
      scriptTips.push('Weinig reacties: stel één korte stelling of keuzenvraag in je vastgezette reactie of slotzin zodat kijkers reageren.');
    }
    if (totalShares > 0 && shareRate >= 0.4) {
      whyAchieved.push(`Kijkers delen jouw Shorts actief (${shareRate.toFixed(1)}% share-ratio).`);
    }
  }

  // Duration & title contrast between top and lower performers
  if (misses.length > 0 && best.durationSec > 0) {
    const missAvgDur = Math.round(median(misses.map((s) => s.durationSec)));
    if (Math.abs(missAvgDur - best.durationSec) >= 6) {
      whyMissed.push(
        `Gemiste Shorts duren gemiddeld ${missAvgDur}s, terwijl jouw beste Short ${best.durationSec}s duurt.`,
      );
      scriptTips.push(`Richt je volgende script op ~${best.durationSec}s (niet ${missAvgDur}s): jouw best presterende Short hield dat tempo het beste vast.`);
    }
  }

  // Title pattern signal
  const howToBest = /^how\s+to\b/i.test(best.title);
  if (best.title && howToBest) {
    scriptTips.push(`Je beste Short werkt met een "How To"-hoek ("${best.title.slice(0, 48)}"): bouw voort op dezelfde structuur: How To [4–6 woorden] (Without [max 3 woorden]).`);
  } else if (valid.length >= 2) {
    scriptTips.push('Test de directe formule "How To [4–6 woorden] (Without [max 3 woorden])" — die benoemt zowel de winst als de fout in één oogopslag.');
  }

  if (insights?.winningHookKeywords && insights.winningHookKeywords.length > 0) {
    scriptTips.push(`Sterkste woorden in jouw best scorende titels: ${insights.winningHookKeywords.slice(0, 4).join(', ')}.`);
  }

  // Always include one crisp structural tip if list is short
  if (scriptTips.length < 3) {
    scriptTips.push('Houd zinnen kort (max. 10–12 woorden) met elke 2–3 seconden een duidelijke pose- of symboolwissel en een naadloos loop-einde.');
  }

  const summary =
    hits.length > 0
      ? `${hits.length}/${valid.length} Shorts hebben het doel (${goalLabel}) behaald.`
      : `0/${valid.length} Shorts haalden ${goalLabel}. Hoogste score tot nu toe: ${best.views.toLocaleString('nl-NL')} views (${progressPct}%).`;

  return {
    goalViews,
    goalLabel,
    hitCount: hits.length,
    totalCount: valid.length,
    bestViews: best.views,
    bestEngagedViews: bestEng,
    gapToGoal: Math.max(0, goalViews - best.views),
    progressPct,
    evidenceLevel: ev,
    summary,
    whyAchieved,
    whyMissed,
    scriptTips: Array.from(new Set(scriptTips)).slice(0, 6),
    dataQuality,
  };
}

/**
 * Generates a complete Short draft tailored to the chosen goal, exact
 * "How To [4-6 words] (Without [max 3 words])" hook title, and fact-based duration.
 */
export function generateGoalShortDraft(params: {
  hookTitle: string;
  goalViews: number;
  duration: FactBasedDuration;
  settings: Pick<AutopilotSettings, 'lockedVoice' | 'loopEndings' | 'musicMode'>;
  variantSeed?: number;
  theme?: PsychologyThemeId;
  hookType?: HookType;
  blueprint?: QuestionHookBlueprint;
}): ViralShortDraft & { thumbnailTitle: string } {
  const title = params.hookTitle.replace(/\s+/g, ' ').trim() || GOAL_HOOK_PRESETS[0].title;
  return buildVariedShortDraft({
    titleOrTopic: title,
    goalViews: params.goalViews,
    language: 'en',
    lockedVoice: params.settings.lockedVoice,
    loopEndings: params.settings.loopEndings,
    musicMode: params.settings.musicMode,
    targetMinSec: params.duration.minSec,
    targetMaxSec: params.duration.maxSec,
    targetSec: params.duration.targetSec,
    variantSeed: params.variantSeed,
    hookType: params.hookType,
    blueprint: params.blueprint,
    themeOverride: params.theme,
    preserveExactTitle: true,
  });
}
