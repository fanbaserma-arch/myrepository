import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHookTitle, generateGoalShortDraft, calculateFactBasedDuration } from './goalPlanner';
import {
  analyzeThemePerformance,
  buildVariedShortDraft,
  classifyPsychologyTheme,
  computeTitleSimilarity,
  QUESTION_BANK,
  recommendSmartQuestions,
} from './psychologyEngine';
import { YoutubeShortMetric } from './viralEngine';

test('all 42 QUESTION_BANK titles pass strict How To [4-6] (Without [1-3]) validation and have Dutch unanswered questions', () => {
  assert.equal(QUESTION_BANK.length, 42);
  const seenTitles = new Set<string>();
  for (const bp of QUESTION_BANK) {
    const check = validateHookTitle(bp.hookTitle);
    assert.equal(check.valid, true, `Invalid hook title "${bp.hookTitle}": ${check.issues.join('; ')}`);
    assert.ok(bp.question.trim().endsWith('?'), `Expected concrete question mark for "${bp.id}"`);
    assert.equal(seenTitles.has(bp.hookTitle.toLowerCase()), false, `Duplicate title ${bp.hookTitle}`);
    seenTitles.add(bp.hookTitle.toLowerCase());
  }
});

test('classifyPsychologyTheme identifies all 6 core themes accurately', () => {
  assert.equal(classifyPsychologyTheme('How To Make Them Chase You (Without Playing Games)'), 'liefde');
  assert.equal(classifyPsychologyTheme('How To Be Fun To Talk To (Without Being Boring)'), 'gesprek');
  assert.equal(classifyPsychologyTheme('How To Earn Instant Deep Respect (Without Being Loud)'), 'respect');
  assert.equal(classifyPsychologyTheme('How To Say No With Calm (Without Feeling Guilty)'), 'grenzen');
  assert.equal(classifyPsychologyTheme('How To Quiet Nighttime Overthinking Fast (Without Fighting Thoughts)'), 'rust');
  assert.equal(classifyPsychologyTheme('How To Read Unspoken Body Language (Without Guessing Wrong)'), 'signalen');
});

test('computeTitleSimilarity catches paraphrases and blocks already-posted/similar Shorts', () => {
  const postedTitle = 'How To Be Missed Every Day (Without Texting First)';
  const simSame = computeTitleSimilarity(postedTitle, 'Make People Miss You Every Day');
  assert.ok(simSame.score >= 0.45, `Expected paraphrase similarity >= 0.45, got ${simSame.score}`);

  const snaps: YoutubeShortMetric[] = [
    { videoId: 'y1', title: postedTitle, publishedAt: '', durationSec: 27, views: 22000, likes: 500, comments: 12 },
    { videoId: 'y2', title: 'How To Make Them Chase You (Without Playing Games)', publishedAt: '', durationSec: 26, views: 19500, likes: 400, comments: 10 },
  ];
  const studioVideos = [
    { title: 'How To Say No With Calm (Without Feeling Guilty)', status: 'draft' as const },
  ];

  const plan = recommendSmartQuestions({
    snapshots: snaps,
    videos: studioVideos,
    seed: 0,
    count: 4,
  });

  const returnedTitles = plan.suggestions.map((s) => s.title);
  assert.equal(returnedTitles.includes(postedTitle), false);
  assert.equal(returnedTitles.includes('How To Make Them Chase You (Without Playing Games)'), false);
  assert.equal(returnedTitles.includes('How To Say No With Calm (Without Feeling Guilty)'), false);
  assert.ok(plan.blockedDuplicateCount >= 3);

  const customWarnPlan = recommendSmartQuestions({
    snapshots: snaps,
    videos: studioVideos,
    customTopic: 'Be Missed Every Day Fast',
    seed: 0,
  });
  assert.ok(customWarnPlan.customMatchWarning && customWarnPlan.customMatchWarning.includes('Lijkt') || customWarnPlan.customMatchWarning?.includes('lijkt'));
});

test('Bayesian theme scoring leans gently toward liefde when liefde outperforms gesprek, without abandoning new experiments', () => {
  const snaps: YoutubeShortMetric[] = [
    { videoId: 'l1', title: 'Why romantic attraction shifts fast', publishedAt: '', durationSec: 26, views: 28000, avgViewPercentage: 92, likes: 800, comments: 20 },
    { videoId: 'l2', title: 'How texting creates emotional tension', publishedAt: '', durationSec: 25, views: 24000, avgViewPercentage: 89, likes: 600, comments: 18 },
    { videoId: 'l3', title: 'Dating psychology when they pull away', publishedAt: '', durationSec: 28, views: 31000, avgViewPercentage: 94, likes: 920, comments: 30 },
    { videoId: 'g1', title: 'Small talk trick in conversations', publishedAt: '', durationSec: 29, views: 1100, avgViewPercentage: 65, likes: 22, comments: 1 },
    { videoId: 'g2', title: 'Talk without awkward silence', publishedAt: '', durationSec: 30, views: 950, avgViewPercentage: 62, likes: 18, comments: 1 },
    { videoId: 'g3', title: 'Conversation starter tip', publishedAt: '', durationSec: 31, views: 1250, avgViewPercentage: 64, likes: 25, comments: 2 },
  ];

  const themePerf = analyzeThemePerformance(snaps);
  assert.equal(themePerf.leadingTheme?.theme, 'liefde');
  const loveStat = themePerf.themes.find((t) => t.theme === 'liefde')!;
  const talkStat = themePerf.themes.find((t) => t.theme === 'gesprek')!;
  assert.ok(loveStat.smoothedScore > talkStat.smoothedScore);
  // Shrinkage ensures raw vs smoothed is moderated (niet halsoverkop)
  assert.ok(loveStat.smoothedScore < loveStat.rawScore);

  const plan = recommendSmartQuestions({ snapshots: snaps, videos: [], seed: 0, count: 4 });
  assert.equal(plan.suggestions[0].theme, 'liefde');
  assert.equal(plan.suggestions[0].strategy, 'winnend');
  assert.ok(plan.suggestions.every((s) => Number.isFinite(s.viralScore) && s.viralScore >= 1 && s.viralScore <= 100));
  assert.ok(plan.suggestions.some((s) => s.strategy === 'experiment'));
  const expCard = plan.suggestions.find((s) => s.strategy === 'experiment')!;
  assert.notEqual(expCard.theme, 'liefde');
  assert.ok(expCard.explanation.length > 20);
});

test('buildVariedShortDraft and generateGoalShortDraft generate genuinely distinct scripts and poses per theme', () => {
  const dur = calculateFactBasedDuration(null, []);
  const loveDraft = generateGoalShortDraft({
    hookTitle: 'How To Make Them Chase You (Without Playing Games)',
    goalViews: 100_000,
    duration: dur,
    settings: { lockedVoice: 'en-US-AndrewNeural', loopEndings: true, musicMode: 'auto:auto' },
    variantSeed: 1,
    theme: 'liefde',
  });

  const boundaryDraft = generateGoalShortDraft({
    hookTitle: 'How To Walk Away With Dignity (Without Explaining Why)',
    goalViews: 100_000,
    duration: dur,
    settings: { lockedVoice: 'en-US-AndrewNeural', loopEndings: true, musicMode: 'auto:auto' },
    variantSeed: 2,
    theme: 'grenzen',
  });

  const calmDraft = buildVariedShortDraft({
    titleOrTopic: 'How To Quiet Nighttime Overthinking Fast (Without Fighting Thoughts)',
    lockedVoice: 'en-US-AndrewNeural',
    loopEndings: true,
    musicMode: 'auto:auto',
    variantSeed: 3,
    themeOverride: 'rust',
  });

  assert.notEqual(loveDraft.script, boundaryDraft.script);
  assert.notEqual(loveDraft.script, calmDraft.script);
  assert.notEqual(boundaryDraft.script, calmDraft.script);

  assert.ok(loveDraft.beats.some((b) => b.prop === 'heart'));
  assert.ok(boundaryDraft.beats.some((b) => b.figures.some((f) => f.pose === 'door_slam' || f.pose === 'walk_and_punch' || f.pose === 'shield_pose')));
  assert.ok(calmDraft.beats.some((b) => b.figures.some((f) => f.pose === 'sit_think' || f.pose === 'climb_stairs')));
  assert.equal(loveDraft.beats[0].lighting, 'spotlight');
  assert.equal(loveDraft.beats[loveDraft.beats.length - 1].lighting, 'halo');
});
