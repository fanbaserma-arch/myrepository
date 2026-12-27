import assert from 'node:assert/strict';
import test from 'node:test';
import { repairBeatsForQualityGate, runPreExportQualityGate } from './exportQualityGate';
import { splitScriptToBeats } from './timeline';
import { Beat } from './types';

test('runPreExportQualityGate passes clean dialogue & negation storyboard', () => {
  const script =
    "Don't ever back down when people push you. You: I am not stepping back. Respect grows fast.";
  const beats = splitScriptToBeats(script);
  const words = beats.flatMap((b, bi) => {
    const clean = b.say.replace(/^\s*(?:you|ik)\s*:\s*/i, '');
    return clean.split(/\s+/).filter(Boolean).map((word, wi) => ({
      word,
      start: bi * 3 + wi * 0.35,
      end: bi * 3 + wi * 0.35 + 0.3,
    }));
  });

  const report = runPreExportQualityGate({ script, beats, whisperWords: words, format: '9:16' });
  assert.equal(report.totalChecks, 4);
  assert.equal(report.blocked, false, `Unexpected blockers: ${report.blockerReasons.join('; ')}`);
  assert.equal(report.passedCount, 4);
  assert.equal(report.sampledFrames.length, beats.length);
  for (const frame of report.sampledFrames) {
    assert.equal(frame.protagonistColor, '#F4E34A');
    assert.equal(frame.otherColor, '#FFFFFF');
    assert.equal(frame.captionColor, '#F4E34A');
    assert.equal(frame.passed, true);
  }
});

test('runPreExportQualityGate blocks missing negations in captions', () => {
  const script = "Don't ever back down when people push you.";
  const beats: Beat[] = [
    {
      say: script,
      title: 'STAND YOUR GROUND',
      prop: 'shield',
      figures: [
        { who: 'a', at: 'left', pose: 'shield_pose', emotion: 'confident', isMain: true },
        { who: 'b', at: 'right', pose: 'point', emotion: 'angry', isMain: false },
      ],
    },
  ];
  const brokenWords = [
    { word: 'ever', start: 0.1, end: 0.3 },
    { word: 'back', start: 0.3, end: 0.5 },
    { word: 'down', start: 0.5, end: 0.8 },
    { word: 'when', start: 0.8, end: 1.0 },
    { word: 'people', start: 1.0, end: 1.3 },
    { word: 'push', start: 1.3, end: 1.6 },
    { word: 'you.', start: 1.6, end: 1.9 },
  ];

  const report = runPreExportQualityGate({ script, beats, whisperWords: brokenWords });
  assert.equal(report.blocked, true);
  const c1 = report.checks.find((c) => c.id === 'captions_exact_match');
  assert.equal(c1?.passed, false);
  assert.match(c1?.detail ?? '', /don't|ontkenning/i);
});

test('runPreExportQualityGate blocks wrong speaker bubble/waves, opposite negation pose, fragment headline, passive idle, and missing people', () => {
  const script =
    "Don't ever back down when people push you. You: I am not stepping back. Keep standing.";
  const brokenBeats: Beat[] = [
    {
      say: "Don't ever back down when people push you.",
      title: 'WHEN PEOPLE PUSH TO', // fragment headline
      prop: 'none',
      figures: [
        { who: 'a', at: 'center', pose: 'step_back', emotion: 'fear', isMain: false }, // wrong color + opposite action + missing 'b'
      ],
    },
    {
      say: 'You: I am not stepping back.',
      title: '',
      prop: 'none',
      figures: [
        { who: 'a', at: 'left', pose: 'listen', emotion: 'neutral', isMain: true },
        { who: 'b', at: 'right', pose: 'talk', emotion: 'angry', fx: 'sound_waves', isMain: false }, // wrong wave speaker
      ],
      speechBubbles: [{ who: 'b', text: 'I am not stepping back.', style: 'normal' }], // wrong bubble speaker
    },
    {
      say: 'Keep standing.',
      title: 'KEEP',
      prop: 'none',
      figures: [{ who: 'a', at: 'center', pose: 'idle', emotion: 'neutral', isMain: true }], // passive idle + no result
    },
  ];

  const report = runPreExportQualityGate({ script, beats: brokenBeats });
  assert.equal(report.blocked, true);
  assert.equal(report.checks[1].passed, false);
  assert.equal(report.checks[2].passed, false);

  // Repair fixes all structural/visual defects so the gate passes
  const repaired = repairBeatsForQualityGate(brokenBeats, script);
  const rechecked = runPreExportQualityGate({ script, beats: repaired });
  assert.equal(rechecked.blocked, false, `Still blocked after repair: ${rechecked.blockerReasons.join('; ')}`);
  assert.equal(rechecked.passedCount, 4);
  assert.equal(rechecked.sampledFrames[0].headline, 'STAND YOUR GROUND');
  assert.equal(repaired[1].speechBubbles?.[0].who, 'a');
  assert.equal(repaired[1].figures.find((f) => f.who === 'b')?.fx, undefined);
  assert.equal(repaired[1].figures.find((f) => f.who === 'a')?.fx, 'sound_waves');
  assert.equal(repaired[0].figures.find((f) => f.who === 'a')?.isMain, true);
});

test('runPreExportQualityGate blocks passive idle on frame 1', () => {
  const script = 'Silence makes pressure visible. Stay calm. They fold first.';
  const beats: Beat[] = [
    {
      say: 'Silence makes pressure visible.',
      title: 'PRESSURE IS VISIBLE',
      prop: 'clock',
      figures: [{ who: 'a', at: 'center', pose: 'idle', emotion: 'neutral', isMain: true }],
    },
    {
      say: 'Stay calm.',
      title: 'STAY CALM',
      prop: 'shield',
      figures: [{ who: 'a', at: 'center', pose: 'shield_pose', emotion: 'confident', isMain: true }],
    },
    {
      say: 'They fold first.',
      title: 'THEY FOLD FIRST',
      prop: 'none',
      figures: [
        { who: 'a', at: 'left', pose: 'salute', emotion: 'confident', isMain: true },
        { who: 'b', at: 'right', pose: 'step_back', emotion: 'fear', isMain: false },
      ],
    },
  ];

  const report = runPreExportQualityGate({ script, beats });
  assert.equal(report.blocked, true);
  assert.equal(report.checks[2].passed, false);
  assert.equal(report.checks[3].passed, false);
});

test('repairBeatsForQualityGate preserves sectionCard beats and passes gate for structured 5-step script', () => {
  const script = `[Intro]
Someone is deciding whether they like you.
[1. Ask for a small favor]
Ask for something small.
[2. Ask the second question]
What surprised you the most?
[Conclusion]
Ask a little and listen closely.`;

  const beats = splitScriptToBeats(script);
  const cardIndices = beats
    .map((b, i) => (b.sectionCard ? i : -1))
    .filter((i) => i >= 0);
  assert.equal(cardIndices.length, 3);

  const repaired = repairBeatsForQualityGate(beats, script);
  for (const idx of cardIndices) {
    assert.deepEqual(repaired[idx].sectionCard, beats[idx].sectionCard);
    assert.equal(repaired[idx].say, '');
    assert.equal(repaired[idx].speechBubbles, undefined);
    assert.equal(repaired[idx].figures[0]?.pose, 'idle');
  }

  const spokenWords = repaired
    .filter((b) => !b.sectionCard)
    .flatMap((b, bi) =>
      b.say.split(/\s+/).filter(Boolean).map((word, wi) => ({
        word,
        start: bi * 2 + wi * 0.25,
        end: bi * 2 + wi * 0.25 + 0.2,
      })),
    );
  const report = runPreExportQualityGate({ script, beats: repaired, whisperWords: spokenWords });
  assert.equal(report.blocked, false, `Unexpected blockers: ${report.blockerReasons.join('; ')}`);
  assert.equal(report.passedCount, 4);
});

test('runPreExportQualityGate flags warm lines paired with retreating poses and repairBeatsForQualityGate fixes them', () => {
  const script =
    'Someone is deciding whether they like you. She warms up and starts liking you more.';
  const broken: Beat[] = [
    {
      say: 'Someone is deciding whether they like you.',
      title: 'DECIDING IF THEY LIKE YOU',
      figures: [
        { who: 'a', at: 'left', pose: 'explain', emotion: 'curious', isMain: true },
        { who: 'b', at: 'right', pose: 'talk', emotion: 'neutral', fx: 'sound_waves', gender: 'girl' },
      ],
      speechBubbles: [{ who: 'a', text: 'Deciding', style: 'normal' }],
    },
    {
      say: 'She warms up and starts liking you more.',
      title: 'WARMING UP TO YOU',
      prop: 'broken_heart',
      figures: [
        { who: 'a', at: 'left', pose: 'explain', emotion: 'confident', isMain: true },
        { who: 'b', at: 'right', pose: 'step_back', emotion: 'disgusted', gender: 'girl' },
      ],
    },
  ];

  const initialReport = runPreExportQualityGate({ script, beats: broken });
  assert.equal(initialReport.blocked, true);

  const repaired = repairBeatsForQualityGate(broken, script);
  assert.equal(repaired[0].speechBubbles?.[0]?.who, 'b');
  assert.equal(repaired[0].speechBubbles?.[0]?.style, 'thought');
  const b0 = repaired[0].figures.find((f) => f.who === 'b');
  assert.equal(b0?.pose, 'think');
  assert.equal(b0?.fx, undefined);

  const b1 = repaired[1].figures.find((f) => f.who === 'b');
  assert.notEqual(b1?.pose, 'step_back');
  assert.notEqual(b1?.pose, 'walk_away');
  assert.notEqual(b1?.pose, 'arms_crossed');
  assert.notEqual(repaired[1].prop, 'broken_heart');

  const fixedReport = runPreExportQualityGate({ script, beats: repaired });
  assert.equal(fixedReport.blocked, false, `Still blocked: ${fixedReport.blockerReasons.join('; ')}`);
});


