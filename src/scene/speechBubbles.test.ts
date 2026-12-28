import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDialogueInfo } from './stageLayout';
import {
  alignBeatChoreographyToSentence,
  MAX_SPEECH_BUBBLE_CHARS,
  sanitizeBeats,
  splitScriptToBeats,
} from './timeline';

test('speech bubble max length is 40 characters', () => {
  assert.equal(MAX_SPEECH_BUBBLE_CHARS, 40);
  const exactly40 = '1234567890123456789012345678901234567890';
  const fortyFive = '123456789012345678901234567890123456789012345';

  const sanitized = sanitizeBeats([
    {
      say: 'Hello.',
      title: 'TEST',
      figures: [{ who: 'a', pose: 'talk', at: 'center' }],
      speechBubbles: [{ who: 'a', text: exactly40, style: 'normal' }],
    },
    {
      say: 'Hello again.',
      title: 'TEST',
      figures: [{ who: 'a', pose: 'talk', at: 'center' }],
      speechBubbles: [{ who: 'a', text: fortyFive, style: 'normal' }],
    },
  ]);

  assert.equal(sanitized[0].speechBubbles?.[0]?.text, exactly40);
  assert.equal(sanitized[0].speechBubbles?.[0]?.text.length, 40);
  assert.equal(sanitized[1].speechBubbles?.[0]?.text.length, 40);
  assert.equal(sanitized[1].speechBubbles?.[0]?.text, fortyFive.slice(0, 40));
});

test('extracts quoted text only for Steadly say single-quoted sentence', () => {
  const line = "Steadly say: 'Hold On, let me finish that thought'";
  const dlg = detectDialogueInfo({
    say: line,
    figures: [{ who: 'a', pose: 'talk', at: 'center' }],
  });
  assert.ok(dlg);
  assert.equal(dlg.who, 'a');
  assert.equal(dlg.kind, 'speech');
  assert.equal(dlg.text, 'Hold On, let me finish that thought');
  assert.ok(dlg.text.length <= 40);

  const beats = splitScriptToBeats(line);
  assert.equal(beats.length, 2);
  assert.equal(beats[0].say, 'Steadly say:');
  assert.equal(beats[0].speechBubbles ?? undefined, undefined);
  assert.equal(beats[1].say, '"Hold On, let me finish that thought"');
  assert.equal(beats[1].speechBubbles?.[0]?.who, 'a');
  assert.equal(beats[1].speechBubbles?.[0]?.text, 'Hold On, let me finish that thought');

  const sheBeats = splitScriptToBeats("She calmly says: 'Wait a minute'");
  assert.equal(sheBeats.length, 2);
  assert.equal(sheBeats[0].say, 'She calmly says:');
  assert.equal(sheBeats[0].speechBubbles ?? undefined, undefined);
  assert.equal(sheBeats[1].speechBubbles?.[0]?.who, 'b');
  assert.equal(sheBeats[1].speechBubbles?.[0]?.text, 'Wait a minute');

  const thinkBeats = splitScriptToBeats("Calmly think: 'Stay sharp'");
  assert.equal(thinkBeats.length, 2);
  assert.equal(thinkBeats[1].speechBubbles?.[0]?.style, 'thought');
  assert.equal(thinkBeats[1].speechBubbles?.[0]?.text, 'Stay sharp');
});

test('handles contractions inside quotes, curly/double quotes, prefix quotes, and female attribution', () => {
  const cases: Array<{ say: string; who: 'a' | 'b'; text: string; kind: 'speech' | 'thought' }> = [
    {
      say: "Calmly say: 'Hold on, don't cut me off'",
      who: 'a',
      text: "Hold on, don't cut me off",
      kind: 'speech',
    },
    {
      say: "Steadly say: 'I'm ready, let's finish.'",
      who: 'a',
      text: "I'm ready, let's finish.",
      kind: 'speech',
    },
    {
      say: 'Calmly say: "Wait a second, let\'s check"',
      who: 'a',
      text: "Wait a second, let's check",
      kind: 'speech',
    },
    {
      say: 'Steadly say: ‘Hold On, let me finish that thought’',
      who: 'a',
      text: 'Hold On, let me finish that thought',
      kind: 'speech',
    },
    {
      say: '"Hold On, let me finish that thought"',
      who: 'a',
      text: 'Hold On, let me finish that thought',
      kind: 'speech',
    },
    {
      say: "You: 'Hold on, let me finish'",
      who: 'a',
      text: 'Hold on, let me finish',
      kind: 'speech',
    },
    {
      say: "She calmly says: 'Wait a minute'",
      who: 'b',
      text: 'Wait a minute',
      kind: 'speech',
    },
    {
      say: "Calmly think: 'Stay sharp'",
      who: 'a',
      text: 'Stay sharp',
      kind: 'thought',
    },
  ];

  for (const tc of cases) {
    const dlg = detectDialogueInfo({
      say: tc.say,
      figures: [
        { who: 'a', pose: 'talk', at: 'left' },
        { who: 'b', pose: 'listen', at: 'right' },
      ],
    });
    assert.ok(dlg, `Expected dialogue for: ${tc.say}`);
    assert.equal(dlg.who, tc.who, `who mismatch for: ${tc.say}`);
    assert.equal(dlg.text, tc.text, `text mismatch for: ${tc.say}`);
    assert.equal(dlg.kind, tc.kind, `kind mismatch for: ${tc.say}`);
  }
});

test('does not falsely extract contractions or unattributed single-quoted narration as quotes', () => {
  const nonQuotes = [
    "You don't know why you can't stop.",
    "It's important that you don't react when someone's rude.",
    "We're sure you won't regret it.",
    "'Soms denk je dat het helpt.'",
  ];
  for (const say of nonQuotes) {
    const dlg = detectDialogueInfo({
      say,
      figures: [{ who: 'a', pose: 'explain', at: 'center' }],
    });
    assert.equal(dlg, null, `Should not match non-quote: ${say}`);
  }
});

test('alignBeatChoreographyToSentence strips leaked attribution prefix from bubble', () => {
  const aligned = alignBeatChoreographyToSentence({
    say: "Steadly say: 'Hold On, let me finish that thought'",
    title: 'HOLD ON',
    figures: [{ who: 'a', pose: 'talk', at: 'center' }],
    speechBubbles: [{ who: 'a', text: "Steadly say: 'Hold On, let me fi", style: 'normal' }],
  });
  assert.equal(aligned.speechBubbles?.[0]?.text, 'Hold On, let me finish that thought');
});
