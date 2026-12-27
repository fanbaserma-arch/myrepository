import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNegationCrossPlan, evaluateNegationCrossState } from './negationCue';
import { Beat, WhisperWord } from './types';

test('computeNegationCrossPlan triggers on don\'t/not with restrained spacing and cap', () => {
  const beats: Beat[] = [
    { say: "Don't ever back down.", title: '', figures: [] },
    { say: 'Do not yell at them.', title: '', figures: [] }, // skipped (cooldown)
    { say: 'You should not panic.', title: '', figures: [] }, // skipped (cooldown)
    { say: "That's not weak.", title: '', figures: [] }, // allowed (idx 3)
    { say: 'Stay calm.', title: '', figures: [] },
    { say: "Don't blink first.", title: '', figures: [] }, // capped (<=9 beats => max 2)
  ];
  const starts = [0, 2, 4, 6, 8, 10];
  const durs = [2, 2, 2, 2, 2, 2];
  const words: WhisperWord[] = [
    { word: "Don't", start: 0.25, end: 0.5 },
    { word: 'not', start: 6.45, end: 6.7 },
  ];

  const cues = computeNegationCrossPlan(beats, starts, durs, words);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].beatIndex, 0);
  assert.equal(cues[0].word, "don't");
  assert.equal(cues[0].startSec, 0.25);
  assert.equal(cues[1].beatIndex, 3);
  assert.equal(cues[1].word, 'not');
  assert.equal(cues[1].startSec, 6.45);
});

test('evaluateNegationCrossState starts hidden at frame 0, animates smoothly in, and fades out', () => {
  const cues = [{ beatIndex: 0, word: "don't", startSec: 0.35, endSec: 1.5 }];

  // Hidden before trigger (never already sitting there at frame 0)
  const before = evaluateNegationCrossState(cues, 0.0);
  assert.equal(before.visible, false);
  assert.equal(before.opacity, 0);

  // Stroke 1 drawing in
  const enter = evaluateNegationCrossState(cues, 0.42);
  assert.equal(enter.visible, true);
  assert.ok(enter.stroke1Progress > 0 && enter.stroke1Progress < 1);
  assert.equal(enter.stroke2Progress, 0);

  // Fully drawn hold
  const hold = evaluateNegationCrossState(cues, 0.9);
  assert.equal(hold.visible, true);
  assert.equal(hold.stroke1Progress, 1);
  assert.equal(hold.stroke2Progress, 1);
  assert.ok(hold.opacity > 0.98);

  // Smooth fade-out
  const exiting = evaluateNegationCrossState(cues, 1.44);
  assert.equal(exiting.visible, true);
  assert.ok(exiting.opacity < 0.7);

  // Hidden after end
  const after = evaluateNegationCrossState(cues, 1.6);
  assert.equal(after.visible, false);
});
