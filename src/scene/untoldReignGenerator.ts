import {
  AutopilotStorySpec,
  AutopilotValidationReport,
  UNTOLD_AUTOPILOT_LIBRARY,
  UNTOLD_AUTOPILOT_STYLE,
  validateUntoldAutopilotStory,
} from './untoldReignAutopilot';
import { UntoldSceneDraft } from './untoldReignQueue';

export interface IdeaScoreBreakdown {
  curiosity_first_line: number; // 1-10: nieuwsgierigheid in de eerste zin
  surprising_twist: number;     // 1-10: verrassende wending
  instant_clarity: number;      // 1-10: direct te snappen
  relatable_lesson: number;     // 1-10: herkenbare les
}

export interface RawStoryIdea {
  title: string;
  protagonist: string;
  world: string;
  conflict: string;
  weapon_or_trick: string;
  lesson: string;
  hook: string;
  twist: string;
  plot_summary: string;
  scores: IdeaScoreBreakdown;
  explanation: string;
}

export type StoredIdeaStatus = 'selected' | 'rejected' | 'duplicate_rejected';

export interface ScoredStoryIdea extends RawStoryIdea {
  id: string;
  total_score: number;
  rank_in_batch: number;
  is_selected: boolean;
  is_top_three: boolean;
  status: StoredIdeaStatus;
  plot_signature: string;
  lesson_signature: string;
  rejection_reason?: string;
}

export interface AvoidIdeaSummary {
  title: string;
  lesson: string;
  conflict?: string;
  weapon_or_trick?: string;
  twist?: string;
  plot_summary?: string;
  plot_signature?: string;
  lesson_signature?: string;
}

export interface GeneratedSceneDraftInput {
  narration: string;
  duration: number;
  location: string;
  time_of_day: 'dawn' | 'day' | 'dusk' | 'night';
  characters: string[];
  visual: string;
  camera?: 'wide' | 'medium' | 'close';
  mood?: string;
}

export interface GeneratedScriptPayload {
  character_roles: Record<string, string>;
  scenes: GeneratedSceneDraftInput[];
}

export interface GeneratedUntoldPackage {
  batchId: string;
  story: AutopilotStorySpec;
  validation: AutopilotValidationReport;
  top3: ScoredStoryIdea[];
  allIdeas: ScoredStoryIdea[];
  rejectedDuplicatesCount: number;
  model: string;
}

export interface UntoldLlmProvider {
  model: string;
  generateTenIdeas: (avoidList: AvoidIdeaSummary[], attempt: number) => Promise<RawStoryIdea[]>;
  expandWinnerToScript: (winner: ScoredStoryIdea, feedback?: string) => Promise<GeneratedScriptPayload>;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'by',
  'with', 'without', 'into', 'over', 'under', 'through', 'before', 'after', 'until', 'while',
  'when', 'where', 'who', 'whom', 'whose', 'which', 'what', 'that', 'this', 'these', 'those',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had', 'do', 'does', 'did',
  'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must', 'your', 'you', 'his', 'her',
  'their', 'our', 'its', 'they', 'them', 'she', 'he', 'him', 'it', 'one', 'two', 'three', 'every',
  'never', 'always', 'more', 'most', 'than', 'make', 'makes', 'made', 'thing', 'things', 'way',
  'stop', 'stops', 'steal', 'steals', 'right', 'own', 'only', 'just', 'all', 'no', 'not',
  'de', 'het', 'een', 'en', 'van', 'dat', 'die', 'met', 'zonder', 'voor', 'naar', 'door', 'je',
]);

function stemToken(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith('ies') && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ing') && token.length > 6) return token.slice(0, -3);
  if (token.endsWith('ed') && token.length > 5) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 5) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 4) return token.slice(0, -1);
  return token;
}

export function extractSemanticTokens(text: string): string[] {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => stemToken(t.trim()))
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return [...new Set(cleaned)].sort();
}

export function computeLessonSignature(lesson: string): string {
  return extractSemanticTokens(lesson).join('|');
}

export function computePlotSignature(idea: {
  conflict?: string;
  weapon_or_trick?: string;
  twist?: string;
  plot_summary?: string;
  hook?: string;
}): string {
  // Explicitly ignore title & character names so renamed clones still collide cleanly
  const combined = [
    idea.conflict ?? '',
    idea.weapon_or_trick ?? '',
    idea.twist ?? '',
    idea.plot_summary ?? '',
  ]
    .join(' ')
    .trim();
  const tokens = extractSemanticTokens(combined || idea.hook || '');
  return tokens.join('|');
}

export function legacyLibraryAvoidSummaries(): AvoidIdeaSummary[] {
  return UNTOLD_AUTOPILOT_LIBRARY.map((item) => {
    const first = item.scenes[0]?.narration ?? '';
    const mid = item.scenes.slice(1, -2).map((s) => s.narration).join(' ');
    const lesson = item.philosophical_lesson || item.scenes[item.scenes.length - 2]?.narration || '';
    return {
      title: item.title,
      lesson,
      conflict: first,
      plot_summary: mid,
      plot_signature: computePlotSignature({ conflict: first, plot_summary: mid }),
      lesson_signature: computeLessonSignature(lesson),
    };
  });
}

function tokenOverlapMetrics(tokensA: string[], tokensB: string[]): {
  shared: number;
  jaccard: number;
  containment: number;
} {
  if (tokensA.length === 0 || tokensB.length === 0) {
    return { shared: 0, jaccard: 0, containment: 0 };
  }
  const setB = new Set(tokensB);
  let shared = 0;
  for (const t of tokensA) {
    if (setB.has(t)) shared += 1;
  }
  const unionSize = tokensA.length + tokensB.length - shared;
  const minSize = Math.min(tokensA.length, tokensB.length);
  return {
    shared,
    jaccard: unionSize > 0 ? shared / unionSize : 0,
    containment: minSize > 0 ? shared / minSize : 0,
  };
}

export function findMatchingDuplicateIdea(
  candidate: RawStoryIdea,
  existingList: AvoidIdeaSummary[],
): { isDuplicate: boolean; reason?: string; matchedTitle?: string } {
  const candLessonSig = computeLessonSignature(candidate.lesson);
  const candPlotSig = computePlotSignature(candidate);
  const candLessonTokens = extractSemanticTokens(candidate.lesson);
  const candPlotTokens = extractSemanticTokens(
    `${candidate.conflict} ${candidate.weapon_or_trick} ${candidate.twist} ${candidate.plot_summary}`,
  );

  for (const existing of existingList) {
    const exLessonSig = existing.lesson_signature || computeLessonSignature(existing.lesson);
    const exPlotSig =
      existing.plot_signature ||
      computePlotSignature({
        conflict: existing.conflict,
        weapon_or_trick: existing.weapon_or_trick,
        twist: existing.twist,
        plot_summary: existing.plot_summary,
      });

    if (candLessonSig && exLessonSig && candLessonSig === exLessonSig) {
      return {
        isDuplicate: true,
        matchedTitle: existing.title,
        reason: `Dezelfde levensles als '${existing.title}'`,
      };
    }

    const exLessonTokens = exLessonSig ? exLessonSig.split('|').filter(Boolean) : extractSemanticTokens(existing.lesson);
    const lessonOverlap = tokenOverlapMetrics(candLessonTokens, exLessonTokens);
    if (lessonOverlap.shared >= 3 && (lessonOverlap.jaccard >= 0.55 || lessonOverlap.containment >= 0.72)) {
      return {
        isDuplicate: true,
        matchedTitle: existing.title,
        reason: `Overlappende les met '${existing.title}' (${Math.round(lessonOverlap.containment * 100)}% overeenkomst)`,
      };
    }

    if (candPlotSig && exPlotSig && candPlotSig === exPlotSig) {
      return {
        isDuplicate: true,
        matchedTitle: existing.title,
        reason: `Zelfde plot als '${existing.title}' (ondanks andere titel)`,
      };
    }

    const exPlotTokens = exPlotSig
      ? exPlotSig.split('|').filter(Boolean)
      : extractSemanticTokens(`${existing.conflict ?? ''} ${existing.weapon_or_trick ?? ''} ${existing.twist ?? ''} ${existing.plot_summary ?? ''}`);
    const plotOverlap = tokenOverlapMetrics(candPlotTokens, exPlotTokens);
    if (plotOverlap.shared >= 4 && (plotOverlap.jaccard >= 0.45 || plotOverlap.containment >= 0.65)) {
      return {
        isDuplicate: true,
        matchedTitle: existing.title,
        reason: `Zelfde kernplot als '${existing.title}' (${Math.round(plotOverlap.containment * 100)}% overeenkomst)`,
      };
    }
  }

  return { isDuplicate: false };
}

function clampScore(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, Math.min(10, Math.round(n * 10) / 10));
}

export function isRoyalProtagonist(protagonist: string): boolean {
  return /\b(king|queen|emperor|empress|monarch|sultan|pharaoh|prince|princess|koning|koningin|keizer)\b/i.test(
    protagonist,
  );
}

export function scoreAndRankIdeaBatch(
  rawIdeas: RawStoryIdea[],
  avoidList: AvoidIdeaSummary[],
  batchId: string,
): {
  allIdeas: ScoredStoryIdea[];
  top3: ScoredStoryIdea[];
  winner: ScoredStoryIdea | null;
  rejectedDuplicatesCount: number;
} {
  const seenInBatch: AvoidIdeaSummary[] = [];
  const scored: ScoredStoryIdea[] = rawIdeas.slice(0, 10).map((raw, idx) => {
    const scores: IdeaScoreBreakdown = {
      curiosity_first_line: clampScore(raw.scores?.curiosity_first_line),
      surprising_twist: clampScore(raw.scores?.surprising_twist),
      instant_clarity: clampScore(raw.scores?.instant_clarity),
      relatable_lesson: clampScore(raw.scores?.relatable_lesson),
    };
    const totalScore = Number(
      (
        (scores.curiosity_first_line +
          scores.surprising_twist +
          scores.instant_clarity +
          scores.relatable_lesson) /
        4
      ).toFixed(1),
    );
    const plotSig = computePlotSignature(raw);
    const lessonSig = computeLessonSignature(raw.lesson);

    const dupExisting = findMatchingDuplicateIdea(raw, avoidList);
    const dupIntraBatch = !dupExisting.isDuplicate ? findMatchingDuplicateIdea(raw, seenInBatch) : { isDuplicate: false };
    const isDup = dupExisting.isDuplicate || dupIntraBatch.isDuplicate;
    const dupReason = dupExisting.reason || dupIntraBatch.reason;

    if (!isDup) {
      seenInBatch.push({
        title: raw.title,
        lesson: raw.lesson,
        conflict: raw.conflict,
        weapon_or_trick: raw.weapon_or_trick,
        twist: raw.twist,
        plot_summary: raw.plot_summary,
        plot_signature: plotSig,
        lesson_signature: lessonSig,
      });
    }

    return {
      ...raw,
      title: String(raw.title || `Untold Idea ${idx + 1}`).trim(),
      protagonist: String(raw.protagonist || 'Craftsman').trim(),
      world: String(raw.world || 'Stone Valley').trim(),
      conflict: String(raw.conflict || '').trim(),
      weapon_or_trick: String(raw.weapon_or_trick || '').trim(),
      lesson: String(raw.lesson || '').trim(),
      hook: String(raw.hook || '').trim(),
      twist: String(raw.twist || '').trim(),
      plot_summary: String(raw.plot_summary || '').trim(),
      explanation: isDup
        ? `${dupReason ?? 'Duplicaat van eerder idee'} — afgewezen.`
        : String(raw.explanation || 'Sterk nieuw concept met scherpe wending en herkenbare les.').trim(),
      scores,
      id: `${batchId}-idea-${idx + 1}`,
      total_score: isDup ? Math.min(totalScore, 3.0) : totalScore,
      rank_in_batch: idx + 1,
      is_selected: false,
      is_top_three: false,
      status: isDup ? 'duplicate_rejected' : 'rejected',
      plot_signature: plotSig,
      lesson_signature: lessonSig,
      ...(isDup ? { rejection_reason: dupReason } : {}),
    };
  });

  // Sort unique eligible ideas descending by total_score, keeping duplicate_rejected at bottom
  scored.sort((a, b) => {
    const aDup = a.status === 'duplicate_rejected' ? 1 : 0;
    const bDup = b.status === 'duplicate_rejected' ? 1 : 0;
    if (aDup !== bDup) return aDup - bDup;
    return b.total_score - a.total_score;
  });

  let winner: ScoredStoryIdea | null = null;
  scored.forEach((idea, idx) => {
    idea.rank_in_batch = idx + 1;
    if (idx === 0 && idea.status !== 'duplicate_rejected') {
      idea.is_selected = true;
      idea.status = 'selected';
      winner = idea;
    }
    if (idx < 3 && idea.status !== 'duplicate_rejected') {
      idea.is_top_three = true;
    }
  });

  const top3 = scored.filter((idea) => idea.status !== 'duplicate_rejected').slice(0, 3);
  const rejectedDuplicatesCount = scored.filter((idea) => idea.status === 'duplicate_rejected').length;

  return {
    allIdeas: scored,
    top3,
    winner,
    rejectedDuplicatesCount,
  };
}

function normalizeSceneDurations(rawDurations: number[], narrations: string[]): number[] {
  if (rawDurations.length === 0) return [];
  const wordCounts = narrations.map((n) => Math.max(4, n.trim().split(/\s+/).filter(Boolean).length));
  const out = rawDurations.map((d, idx) => {
    if (idx === 0) return Math.min(2.0, Math.max(1.5, Number((d || 1.8).toFixed(1))));
    const base = Number.isFinite(d) && d >= 2.0 && d <= 3.0 ? d : 2.1 + Math.min(0.8, wordCounts[idx] * 0.08);
    return Number(Math.min(3.0, Math.max(2.0, base)).toFixed(1));
  });

  let total = out.reduce((s, d) => s + d, 0);
  // Nudge non-hook scenes in tiny 0.1s increments inside [2.0, 3.0] so total lands safely inside 50.0..60.0s
  let safety = 0;
  while (total < 50.5 && safety < 200) {
    let changed = false;
    for (let i = 1; i < out.length && total < 52.0; i++) {
      if (out[i] < 2.95) {
        out[i] = Number((out[i] + 0.1).toFixed(1));
        total += 0.1;
        changed = true;
      }
    }
    if (!changed) break;
    safety += 1;
  }
  safety = 0;
  while (total > 59.5 && safety < 200) {
    let changed = false;
    for (let i = 1; i < out.length && total > 58.0; i++) {
      if (out[i] > 2.05) {
        out[i] = Number((out[i] - 0.1).toFixed(1));
        total -= 0.1;
        changed = true;
      }
    }
    if (!changed) break;
    safety += 1;
  }
  return out;
}

export function buildAutopilotStorySpecFromGeneratedScript(
  winner: ScoredStoryIdea,
  payload: GeneratedScriptPayload,
  batchId: string,
): AutopilotStorySpec {
  const characterBible: Record<string, string> = {};
  for (const [k, desc] of Object.entries(payload.character_roles ?? {})) {
    const cleanKey = k.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_') || 'PROTAGONIST';
    characterBible[cleanKey] = String(desc || '').trim() ||
      'flat bright-yellow or pale-white circular head, small black dot eyes, no nose, no ears, simple geometric medieval outfit';
  }
  if (Object.keys(characterBible).length === 0) {
    characterBible.PROTAGONIST =
      'flat bright-yellow circular head, small black dot eyes, simple determined brow, no nose, no ears, simple distinct craftsman cloak';
    characterBible.RIVAL =
      'flat pale-white circular head, small black dot eyes, simple line mouth, no nose, no ears, dark slate coat';
  }

  const rawScenes = Array.isArray(payload.scenes) ? payload.scenes : [];
  const cleanNarrations = rawScenes.map((s) => String(s.narration || '').replace(/\s+/g, ' ').trim());
  const normalizedDurations = normalizeSceneDurations(
    rawScenes.map((s) => Number(s.duration)),
    cleanNarrations,
  );

  const scenes: UntoldSceneDraft[] = rawScenes.map((sc, idx) => {
    const chars = (Array.isArray(sc.characters) ? sc.characters : [])
      .map((c) => String(c).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_'))
      .filter((c) => Boolean(characterBible[c]));
    const charDesc = chars.map((c) => characterBible[c]).join('; ');
    const visual = String(sc.visual || '').trim();
    const safeVisual =
      visual.length >= 25
        ? visual
        : `Dramatic bright cel-shaded scene showing ${cleanNarrations[idx]} in ${sc.location || winner.world}`;

    const timeOfDay =
      sc.time_of_day === 'dawn' ||
      sc.time_of_day === 'day' ||
      sc.time_of_day === 'dusk' ||
      sc.time_of_day === 'night'
        ? sc.time_of_day
        : idx === 0
          ? 'dawn'
          : 'day';
    const camera =
      sc.camera === 'wide' || sc.camera === 'medium' || sc.camera === 'close'
        ? sc.camera
        : idx === 0
          ? 'wide'
          : idx % 3 === 0
            ? 'close'
            : 'medium';

    return {
      id: idx + 1,
      duration: normalizedDurations[idx] ?? (idx === 0 ? 1.8 : 2.6),
      pause_after: idx === rawScenes.length - 1 ? 0.25 : idx === 0 ? 0.08 : 0.12,
      rate: '+4%',
      pitch: '-4Hz',
      location: String(sc.location || winner.world || 'town_square').trim().toLowerCase().replace(/\s+/g, '_'),
      time_of_day: timeOfDay,
      characters: chars.length > 0 ? chars : [Object.keys(characterBible)[0]],
      action: safeVisual,
      mood: sc.mood || (idx === 0 ? 'paradox_hook' : idx === rawScenes.length - 1 ? 'closing_question' : 'story_beat'),
      camera,
      motion: idx === 0 ? 'zoom_in' : idx % 2 === 0 ? 'zoom_in' : 'zoom_out',
      narration: cleanNarrations[idx],
      image_prompt: `${UNTOLD_AUTOPILOT_STYLE}. ${safeVisual}${charDesc ? `. Characters: ${charDesc}` : ''}. Bright clear rim light, high contrast silhouettes, no black borders.`,
    };
  });

  const slug = winner.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const totalSec = Number(scenes.reduce((acc, sc) => acc + sc.duration, 0).toFixed(1));

  return {
    id: `${slug || 'untold-story'}-${batchId.slice(0, 8)}`,
    title: winner.title,
    story_type: 'fictional_fable',
    philosophical_lesson: winner.lesson,
    historical_basis: `Original fictional allegory (${winner.protagonist} · ${winner.world}) generated by Gemini AI.`,
    label: 'Untold_Reign · Gemini AI Automaat (50-60s)',
    sources: [],
    target_duration_sec: totalSec,
    style_prefix: UNTOLD_AUTOPILOT_STYLE,
    character_bible: characterBible,
    quality_profile: 'bread_v2',
    min_duration_sec: 50,
    max_duration_sec: 60,
    export_resolution: '1080x1920',
    caption_style: {
      font_size: 72,
      outline_w: 6.5,
      max_words: 4,
      active_color: '#F4E34A',
    },
    scenes,
  };
}

export function validateGeneratedStoryStrict(story: AutopilotStorySpec): {
  report: AutopilotValidationReport;
  strictErrors: string[];
} {
  const report = validateUntoldAutopilotStory(story);
  const strictErrors: string[] = report.checks
    .filter((c) => !c.passed)
    .map((c) => `${c.label} (${c.detail})`);

  const firstScene = story.scenes[0];
  const hookWords = (firstScene?.narration ?? '').trim().split(/\s+/).filter(Boolean).length;
  if (hookWords > 10 || hookWords < 3) {
    strictErrors.push(`Openingshook moet 3–10 woorden zijn (nu ${hookWords})`);
  }
  const secondLast = story.scenes[story.scenes.length - 2];
  if (!secondLast || secondLast.narration.trim().length < 10) {
    strictErrors.push('Een-na-laatste scène mist één heldere les');
  }

  return { report, strictErrors };
}

export async function generateUntoldStoryPackage(
  provider: UntoldLlmProvider,
  existingAvoidIdeas: AvoidIdeaSummary[],
  options?: { batchId?: string; maxIdeaAttempts?: number; maxScriptAttempts?: number },
): Promise<GeneratedUntoldPackage> {
  const batchId =
    options?.batchId ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const maxIdeaAttempts = options?.maxIdeaAttempts ?? 3;
  const maxScriptAttempts = options?.maxScriptAttempts ?? 3;

  const combinedAvoid: AvoidIdeaSummary[] = [...legacyLibraryAvoidSummaries(), ...existingAvoidIdeas];

  let allIdeas: ScoredStoryIdea[] = [];
  let top3: ScoredStoryIdea[] = [];
  let winner: ScoredStoryIdea | null = null;
  let totalDupCount = 0;

  for (let attempt = 1; attempt <= maxIdeaAttempts; attempt++) {
    const rawBatch = await provider.generateTenIdeas(combinedAvoid, attempt);
    if (!Array.isArray(rawBatch) || rawBatch.length < 5) {
      throw new Error(`Gemini gaf te weinig ideeën terug (${Array.isArray(rawBatch) ? rawBatch.length : 0}/10).`);
    }

    const royalCount = rawBatch.filter((i) => isRoyalProtagonist(i.protagonist)).length;
    if (royalCount > Math.ceil(rawBatch.length * 0.4) && attempt < maxIdeaAttempts) {
      // Push rejected monotonous royal ideas onto avoid list and request fresher archetypes
      for (const r of rawBatch) {
        combinedAvoid.push({
          title: r.title,
          lesson: r.lesson,
          conflict: r.conflict,
          weapon_or_trick: r.weapon_or_trick,
          twist: r.twist,
          plot_summary: r.plot_summary,
        });
      }
      continue;
    }

    const ranked = scoreAndRankIdeaBatch(rawBatch, combinedAvoid, batchId);
    allIdeas = ranked.allIdeas;
    top3 = ranked.top3;
    winner = ranked.winner;
    totalDupCount += ranked.rejectedDuplicatesCount;

    if (winner && top3.length >= 1) {
      break;
    }
    for (const rej of ranked.allIdeas) {
      combinedAvoid.push({
        title: rej.title,
        lesson: rej.lesson,
        conflict: rej.conflict,
        weapon_or_trick: rej.weapon_or_trick,
        twist: rej.twist,
        plot_summary: rej.plot_summary,
      });
    }
  }

  if (!winner) {
    throw new Error(
      'Alle 10 gegenereerde ideeën lijken op een al bestaande les of plot. Probeer opnieuw voor een vers concept.',
    );
  }

  let feedback: string | undefined;
  let lastSpec: AutopilotStorySpec | null = null;
  let lastErrors: string[] = [];

  for (let sAttempt = 1; sAttempt <= maxScriptAttempts; sAttempt++) {
    const draftPayload = await provider.expandWinnerToScript(winner, feedback);
    const candidateSpec = buildAutopilotStorySpecFromGeneratedScript(winner, draftPayload, batchId);
    const { report, strictErrors } = validateGeneratedStoryStrict(candidateSpec);

    if (report.allPassed && strictErrors.length === 0) {
      return {
        batchId,
        story: candidateSpec,
        validation: report,
        top3,
        allIdeas,
        rejectedDuplicatesCount: totalDupCount,
        model: provider.model,
      };
    }

    lastSpec = candidateSpec;
    lastErrors = strictErrors;
    feedback = `Fix these exact issues cleanly while keeping the same story and characters: ${strictErrors.join('; ')}. Current word count=${report.wordCount} (MUST be 140-160), duration=${report.durationSec}s (MUST be 50-60s), hook words=${(candidateSpec.scenes[0]?.narration ?? '').split(/\s+/).filter(Boolean).length} (MUST be <= 10 words).`;
  }

  throw new Error(
    `Gegenereerd script voldeed niet aan alle kwaliteitsregels (${lastSpec ? `${lastSpec.target_duration_sec}s` : 'ongeldig'}): ${lastErrors.join(', ')}`,
  );
}
