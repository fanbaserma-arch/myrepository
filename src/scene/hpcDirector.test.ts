import assert from 'node:assert/strict';
import test from 'node:test';
import { generateHpcStoryboardPackage, MAX_16_9_SECONDS } from './hpcDirector';
import { buildSceneTimeline } from './timeline';

test('generateHpcStoryboardPackage creates valid 9:16 Short with H->P->C structure and loop ending in English', () => {
  const pkg = generateHpcStoryboardPackage({
    topic: 'How to approach a girl without awkwardness',
    format: '9:16',
    targetSeconds: 36,
    language: 'nl', // even if nl is passed, output must strictly be English
  });

  assert.equal(pkg.language, 'en');
  assert.equal(pkg.voice, 'en-US-AndrewNeural');
  assert.equal(pkg.metadata.formaat, '9:16 Short');
  assert.ok(Number.isFinite(pkg.estimatedDurationSec) && pkg.estimatedDurationSec > 10);
  assert.equal(/NaN/.test(pkg.metadata.doellengte), false);
  assert.equal(/NaN/.test(pkg.markdownOutput), false);
  assert.ok(pkg.rows.length >= 7);
  assert.equal(pkg.rows[0].phase, 'H');
  assert.equal(pkg.rows[pkg.rows.length - 1].phase, 'C');

  // Strict H -> P -> C monotonicity
  const order = { H: 0, P: 1, C: 2 } as const;
  for (let i = 1; i < pkg.rows.length; i += 1) {
    assert.ok(
      order[pkg.rows[i].phase] >= order[pkg.rows[i - 1].phase],
      `Expected non-decreasing phase order at index ${i}`,
    );
  }
  assert.ok(pkg.rows.some((r) => r.phase === 'P'), 'Expected Progression rows');
  assert.ok(pkg.rows.some((r) => r.phase === 'C'), 'Expected Climax rows');

  // No banned intros like "Hey guys" or "Welcome back"
  assert.doesNotMatch(pkg.rows[0].voiceover, /\b(hallo allemaal|in deze video|hey guys|welcome back)\b/i);

  // Girl context must render Figure B as girl (long hair & skirt) and Figure A as main yellow protagonist
  const hasGirlFigure = pkg.beats.some((b) => b.figures.some((f) => f.gender === 'girl'));
  const hasMainYellow = pkg.beats.some((b) => b.figures.some((f) => f.isMain === true));
  assert.equal(hasGirlFigure, true);
  assert.equal(hasMainYellow, true);

  // Caption focus strictly 1-2 words per row
  for (const row of pkg.rows) {
    const wc = row.captionFocus.trim().split(/\s+/).filter(Boolean).length;
    assert.ok(wc >= 1 && wc <= 2, `Expected 1-2 caption words, got "${row.captionFocus}"`);
    assert.ok(row.visualAction.length > 20, 'Expected detailed stick-figure visual action');
  }

  // Zero invented percentages or fake studies
  assert.doesNotMatch(pkg.script, /\b(procent|percent|\d+%)\b/i);

  // Exact 3 algorithm self-check bullets + English markdown output
  assert.equal(pkg.retentionCheck.length, 3);
  assert.ok(pkg.algorithmCheck.clouCheck.length > 20);
  assert.ok(pkg.algorithmCheck.pacingCheck.length > 20);
  assert.ok(pkg.algorithmCheck.informationGain.length > 20);
  assert.ok(pkg.algorithmCheck.swapTest.length > 20);
  assert.match(pkg.markdownOutput, /\*\*1\. Metadata\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Format:\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Target Duration:\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Core Question \(Hook Promise\):\*\*/);
  assert.match(pkg.markdownOutput, /\*\*2\. Script & Animation Storyboard\*\*/);
  assert.match(
    pkg.markdownOutput,
    /\| Time \/ Phase \| Voice-over \(Exact Script\) \| Stick-figure Animation & Visual Action \(Black\/White\/Gold\) \| Gold Caption Focus \|/,
  );
  assert.match(pkg.markdownOutput, /\*\*3\. Retention Check \(Self-Check\)\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Payoff Withheld Until Climax:\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Zero Dead Pauses or Static Frames:\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Information Gain:\*\*/);
  assert.match(pkg.markdownOutput, /\*\*Swap Test:\*\*/);

  // Timeline compiles cleanly
  const timeline = buildSceneTimeline(pkg.beats, pkg.tempo);
  assert.equal(timeline.items.length, pkg.beats.length);
  assert.ok(timeline.totalSeconds > 0);
});

test('generateHpcStoryboardPackage translates Dutch prompt into pure English 16:9 video up to 8 min (480s)', () => {
  const pkgMax = generateHpcStoryboardPackage({
    topic: 'Waarom discipline altijd wint van motivatie',
    format: '16:9',
    targetSeconds: 900, // should clamp to 480s (8 min)
  });

  assert.equal(pkgMax.language, 'en');
  assert.equal(pkgMax.voice, 'en-US-AndrewNeural');
  assert.doesNotMatch(pkgMax.script, /\b(waarom|discipline altijd|motivatie)\b/i);
  assert.equal(pkgMax.metadata.formaat, '16:9 Video (max 8 min)');
  assert.ok(pkgMax.rows.length >= 20, 'Expected rich multi-beat progression for 8-min 16:9 video');
  assert.ok(pkgMax.estimatedDurationSec <= MAX_16_9_SECONDS + 15);
  assert.ok(pkgMax.metadata.targetSeconds <= MAX_16_9_SECONDS + 15);

  // Ensure zero identical consecutive beats (no static pacing)
  for (let i = 1; i < pkgMax.beats.length; i += 1) {
    const prev = pkgMax.beats[i - 1];
    const curr = pkgMax.beats[i];
    const sameMainPose = curr.figures[0]?.pose === prev.figures[0]?.pose;
    const sameCam = curr.camera === prev.camera;
    const sameProp = curr.prop === prev.prop;
    assert.equal(
      sameMainPose && sameCam && sameProp,
      false,
      `Static beat repeat detected between beat ${i - 1} and ${i}`,
    );
  }
});

test('generateHpcStoryboardPackage handles arbitrary English topics with walking and speech bubbles', () => {
  const pkg = generateHpcStoryboardPackage({
    topic: 'Why compound habits beat overnight motivation',
    format: '16:9',
    targetSeconds: 180,
    language: 'en',
  });

  assert.equal(pkg.language, 'en');
  assert.equal(pkg.voice, 'en-US-AndrewNeural');
  assert.ok(pkg.beats.some((b) => b.figures.some((f) => f.pose === 'walk_toward' || f.pose === 'climb_stairs')));
  assert.ok(pkg.beats.some((b) => Array.isArray(b.speechBubbles) && b.speechBubbles.length > 0));
});
