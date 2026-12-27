import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateSectionCardAnim,
  parseSectionHeaderLine,
  splitScriptWithSections,
  stripSectionHeaders,
  wrapSectionCardTitle,
} from './sectionCard';

test('parseSectionHeaderLine recognizes intro, numbered steps, and conclusion headers', () => {
  assert.deepEqual(parseSectionHeaderLine('[Intro]'), { kind: 'intro' });
  assert.deepEqual(parseSectionHeaderLine('[1. Ask for a small favor]'), {
    kind: 'step',
    card: { number: '1', title: 'Ask for a small favor' },
  });
  assert.deepEqual(parseSectionHeaderLine('[2. Ask the second question]'), {
    kind: 'step',
    card: { number: '2', title: 'Ask the second question' },
  });
  assert.deepEqual(parseSectionHeaderLine('[Conclusion]'), {
    kind: 'outro',
    card: { title: 'Conclusion' },
  });
  assert.deepEqual(parseSectionHeaderLine('[Step 3: Stay calm]'), {
    kind: 'step',
    card: { number: '3', title: 'Stay calm' },
  });
  // Ordinary spoken sentence must NOT become a header
  assert.equal(parseSectionHeaderLine('You want someone to like you.'), null);
  assert.equal(parseSectionHeaderLine('1. Ask someone for a pen.'), null);
});

test('splitScriptWithSections places a chapter card before every step and conclusion (none before Intro)', () => {
  const sample = `[Intro]
Someone is deciding whether they like you.
[1. Ask for a small favor]
Ask for something small.
[2. Ask the second question]
What surprised you the most?
[3. Don't hide every mistake]
Smile and keep going.
[4. Watch what you say about others]
Speak kindly.
[5. Stop assuming they didn't like you]
Say hello again.
[Conclusion]
Ask a little. Listen closely.`;

  const segments = splitScriptWithSections(sample, (t) =>
    t.split('\n').map((s) => s.trim()).filter(Boolean),
  );
  const cards = segments.filter((s) => s.kind === 'card');
  assert.equal(cards.length, 6);
  assert.deepEqual(cards[0].card, { number: '1', title: 'Ask for a small favor' });
  assert.deepEqual(cards[1].card, { number: '2', title: 'Ask the second question' });
  assert.deepEqual(cards[2].card, { number: '3', title: "Don't hide every mistake" });
  assert.deepEqual(cards[3].card, { number: '4', title: 'Watch what you say about others' });
  assert.deepEqual(cards[4].card, { number: '5', title: "Stop assuming they didn't like you" });
  assert.deepEqual(cards[5].card, { title: 'Conclusion' });

  // Intro spoken sentence comes FIRST before card 1
  assert.equal(segments[0].kind, 'clause');
  assert.equal(segments[1].kind, 'card');

  // stripSectionHeaders removes all bracket headers cleanly
  const stripped = stripSectionHeaders(sample);
  assert.ok(!stripped.includes('[Intro]'));
  assert.ok(!stripped.includes('[1.'));
  assert.ok(!stripped.includes('[Conclusion]'));
  assert.ok(stripped.includes('Someone is deciding whether they like you.'));
});

test('wrapSectionCardTitle wraps long step titles cleanly and evaluateSectionCardAnim animates smoothly', () => {
  const lines = wrapSectionCardTitle("Stop assuming they didn't like you", 18);
  assert.ok(lines.length >= 2 && lines.length <= 3);
  assert.equal(lines.join(' '), "STOP ASSUMING THEY DIDN'T LIKE YOU");

  const start = evaluateSectionCardAnim(0, 44);
  const mid = evaluateSectionCardAnim(20, 44);
  const end = evaluateSectionCardAnim(43, 44);
  assert.ok(start.numberScale < 0.85);
  assert.equal(mid.opacity, 1);
  assert.equal(mid.lineProgress, 1);
  assert.ok(end.opacity < 0.5);
});
