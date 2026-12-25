import test from 'node:test';
import assert from 'node:assert/strict';
import { shortenThumbnailTitle } from './thumbnailGenerator';
import {
  analyzeAgainstGoal,
  calculateFactBasedDuration,
  generateGoalHookTitles,
  generateGoalShortDraft,
  GOAL_HOOK_PRESETS,
  validateHookTitle,
} from './goalPlanner';
import { detectTextLanguage, resolveMatchingVoice } from './language';
import { buildTitleCandidates, YoutubeShortMetric } from './viralEngine';

test('shortenThumbnailTitle matches user example exactly and trims verbose prefixes', () => {
  assert.equal(
    shortenThumbnailTitle('Never Ignore This Rule: How to Make People Like you'),
    "Don't Ignore: How To Make People Like You",
  );
  assert.equal(
    shortenThumbnailTitle('Stop Making This Mistake: How to Sound Confident'),
    'Stop This: How To Sound Confident',
  );
});

test('validateHookTitle enforces How To [4-6 words] (Without [max 3 words])', () => {
  const ok = validateHookTitle('How To Be Fun To Talk To (Without Being Boring)');
  assert.equal(ok.valid, true);
  assert.equal(ok.actionWords, 5);
  assert.equal(ok.withoutWords, 2);

  const tooShort = validateHookTitle('How To Win Fast (Without Fear)');
  assert.equal(tooShort.valid, false);
  assert.equal(tooShort.actionWords, 2);

  const tooManyWithout = validateHookTitle('How To Be Fun To Talk To (Without Being Super Really Boring)');
  assert.equal(tooManyWithout.valid, false);
  assert.equal(tooManyWithout.withoutWords, 4);

  const missingWithout = validateHookTitle('How To Be Fun To Talk To');
  assert.equal(missingWithout.valid, false);
});

test('every built-in GOAL_HOOK_PRESETS title satisfies the strict hook-title formula', () => {
  for (const preset of GOAL_HOOK_PRESETS) {
    const check = validateHookTitle(preset.title);
    assert.equal(check.valid, true, `preset "${preset.title}" failed: ${check.issues.join('; ')}`);
  }
});

test('generateGoalHookTitles returns rotated valid hook titles', () => {
  const listA = generateGoalHookTitles('', 0);
  const listB = generateGoalHookTitles('', 1);
  assert.equal(listA.length, 4);
  assert.notEqual(listA[0].title, listB[0].title);
  for (const item of listA) {
    assert.equal(validateHookTitle(item.title).valid, true);
  }
});

test('calculateFactBasedDuration waits for n >= 10 before concluding and locks within 20-26s', () => {
  const emptyDur = calculateFactBasedDuration(null, []);
  assert.equal(emptyDur.evidenceLevel, 'vuistregel');
  assert.equal(emptyDur.targetSec, 23);

  const snaps: YoutubeShortMetric[] = Array.from({ length: 10 }, (_, idx) => ({
    videoId: String(idx + 1),
    title: `Short ${idx + 1}`,
    publishedAt: '',
    durationSec: idx < 4 ? 22 + (idx % 3) : 45,
    views: idx < 4 ? 50000 : 2500,
    engagedViews: idx < 4 ? 40000 : 1200,
    avgViewPercentage: idx < 4 ? 93 : 45,
    likes: 1,
    comments: 0,
  }));
  const factDur = calculateFactBasedDuration(null, snaps);
  assert.equal(factDur.evidenceLevel, 'aanwijzing');
  assert.equal(factDur.sampleCount, 10);
  assert.ok(factDur.targetSec >= 20 && factDur.targetSec <= 26, `expected 20..26s winning dur, got ${factDur.targetSec}`);
});

test('analyzeAgainstGoal reports why videos did or did not reach 1M views and generates script tips', () => {
  const noData = analyzeAgainstGoal([], 1_000_000, null);
  assert.equal(noData.hitCount, 0);
  assert.equal(noData.evidenceLevel, 'vuistregel');
  assert.ok(noData.scriptTips.length >= 2);
  assert.equal(noData.dataQuality.apvCount, 0);

  const snaps: YoutubeShortMetric[] = [
    { videoId: '1', title: 'Hit', publishedAt: '', durationSec: 26, views: 1_250_000, engagedViews: 900_000, avgViewPercentage: 94, studioViewedPct: 76, likes: 1, comments: 0 },
    {
      videoId: '2',
      title: 'Miss',
      publishedAt: '',
      durationSec: 40,
      views: 12_000,
      engagedViews: 7_000,
      avgViewPercentage: 62,
      studioViewedPct: 58,
      likes: 1,
      comments: 0,
      retentionCurve: [
        { ratio: 0.0, audienceWatchRatio: 1.0 },
        { ratio: 0.25, audienceWatchRatio: 0.85 },
        { ratio: 0.5, audienceWatchRatio: 0.42 },
        { ratio: 1.0, audienceWatchRatio: 0.3 },
      ],
    },
  ];
  const res = analyzeAgainstGoal(snaps, 1_000_000, null, '2026-12-24T12:00:00Z');
  assert.equal(res.hitCount, 1);
  assert.equal(res.totalCount, 2);
  assert.equal(res.dataQuality.apvCount, 2);
  assert.equal(res.dataQuality.retentionCurveCount, 1);
  assert.equal(res.dataQuality.engagedViewsCount, 2);
  assert.equal(res.dataQuality.lastFetchedAt, '2026-12-24T12:00:00Z');
  assert.ok(res.whyAchieved.length >= 1);
  assert.ok(res.whyMissed.some((line) => line.includes('seconde 20')));
  assert.ok(res.scriptTips.length >= 2);

  // When APV is missing, still explains honestly and gives concrete script tips
  const noApv = analyzeAgainstGoal(
    [
      { videoId: 'a', title: 'How To Win Any Conversation', publishedAt: '', durationSec: 25, views: 1389, likes: 12, comments: 0 },
      { videoId: 'b', title: 'Slow Intro Video', publishedAt: '', durationSec: 42, views: 150, likes: 1, comments: 0 },
    ],
    10_000,
    null,
  );
  assert.equal(noApv.dataQuality.apvCount, 0);
  assert.ok(noApv.whyMissed.some((line) => line.includes('1.389')));
  assert.ok(noApv.whyMissed.some((line) => line.includes('APV')));
  assert.ok(noApv.scriptTips.length >= 3);
});

test('generateGoalShortDraft keeps exact hook title and shortened thumbnailTitle', () => {
  const dur = calculateFactBasedDuration(null, []);
  const draft = generateGoalShortDraft({
    hookTitle: 'How To Be Fun To Talk To (Without Being Boring)',
    goalViews: 1_000_000,
    duration: dur,
    settings: { lockedVoice: 'en-US-AndrewMultilingualNeural', loopEndings: true, musicMode: 'auto:auto' },
  });
  assert.equal(draft.title, 'How To Be Fun To Talk To (Without Being Boring)');
  assert.equal(draft.format, '9:16');
  assert.equal(draft.voice, 'en-US-AndrewNeural');
  assert.equal(draft.beats[0].lighting, 'spotlight');
  assert.equal(draft.beats[draft.beats.length - 1].lighting, 'halo');
  assert.ok(draft.beats.length >= 5);
  assert.ok(draft.thumbnailTitle.length > 0);
});

test('detectTextLanguage and resolveMatchingVoice prevent Dutch/English mismatches', () => {
  assert.equal(detectTextLanguage('How to make people respect you without begging'), 'en');
  assert.equal(detectTextLanguage('Waarom stilte mensen direct onzeker maakt'), 'nl');

  const fixLegacy = resolveMatchingVoice('How to stay calm under pressure', 'en-US-AndrewMultilingualNeural', 'en');
  assert.equal(fixLegacy.voice, 'en-US-AndrewNeural');
  assert.equal(fixLegacy.language, 'en');

  const fixEnWithNl = resolveMatchingVoice('How to be fun to talk to without being boring', 'nl-NL-FennaNeural', 'nl');
  assert.equal(fixEnWithNl.voice, 'en-US-JennyNeural');
  assert.equal(fixEnWithNl.language, 'en');
  assert.equal(fixEnWithNl.switched, true);

  const fixNlWithEn = resolveMatchingVoice('Waarom mensen altijd blijven praten als je stil bent', 'en-US-AndrewNeural', 'en');
  assert.equal(fixNlWithEn.voice, 'nl-NL-MaartenNeural');
  assert.equal(fixNlWithEn.language, 'nl');
  assert.equal(fixNlWithEn.switched, true);
});

test('buildTitleCandidates preserves exact How To (Without) title as #1 with zero mid-word truncation', () => {
  const cands = buildTitleCandidates('How To Be Fun To Talk To (Without Being Boring)', 'Test script.', 'en');
  assert.equal(cands[0].title, 'How To Be Fun To Talk To (Without Being Boring)');
  assert.equal(cands[0].score, 20);
  assert.equal(cands[1].title, 'How To Be Fun To Talk To');
});
