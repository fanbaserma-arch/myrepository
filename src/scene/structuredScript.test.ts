import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractStructuredVoiceoverText,
  isStructuredBeatScript,
  parseStructuredBeatScript,
} from './structuredScript';
import { buildSceneTimeline, sanitizeBeats, splitScriptToBeats } from './timeline';
import { computeStageFrame } from './stageLayout';
import { runPreExportQualityGate } from './exportQualityGate';

const SAMPLE_5_BEAT_SCRIPT = `BEAT 1 — HOOK
Characters: Main character, side character, small group of people
Length: 3.0 seconds
Action: Group is talking casually; side character makes a condescending remark toward main character and smirks at the group. Main character stays completely still and calm.
Voiceover: "How do you respond when someone disrespects you in front of others?"

BEAT 2 — THE MECHANISM
Characters: Main character, side character, small group of people
Length: 6.5 seconds
Action: Quick cut showing two wrong reactions (snapping back angrily, then awkwardly laughing it off) while the group watches.
Voiceover: "Most people either snap back or laugh it off. Both hand over your composure. The moment you react emotionally, they control the room."

BEAT 3 — THE PAUSE
Characters: Main character, side character
Length: 4.5 seconds
Action: Main character holds steady eye contact with the side character for two full seconds without blinking or smiling. The group goes quiet.
Voiceover: "Instead, pause for two full seconds. Look them in the eye, and stay completely calm."

BEAT 4 — THE RESPONSE
Characters: Main character, side character, small group of people
Length: 6.5 seconds
Action: Main character speaks calmly to the side character so the group hears it clearly. Side character suddenly looks uncomfortable; the group glances at the side character.
Voiceover: "Then say: 'Are you okay?' That silence forces them to sit with what they just said, and shifts the pressure back onto them."

BEAT 5 — Q&A LOOP CTA
Characters: Main character (direct to camera)
Length: 4.0 seconds
Action: Main character looks straight into the camera as on-screen text appears: "Drop your situation below — maybe it's next."
Voiceover: "I'm breaking down real social situations from the comments—so drop yours below, and maybe it's next."`;

test('detects and parses the 5-beat structured script cleanly without leaking metadata', () => {
  assert.equal(isStructuredBeatScript(SAMPLE_5_BEAT_SCRIPT), true);
  assert.equal(isStructuredBeatScript('Just a normal sentence. Another sentence.'), false);

  const blocks = parseStructuredBeatScript(SAMPLE_5_BEAT_SCRIPT);
  assert.equal(blocks.length, 5);
  assert.deepEqual(
    blocks.map((b) => b.durationSec),
    [3.0, 6.5, 4.5, 6.5, 4.0],
  );
  assert.equal(blocks[2].hasGroup, false);
  assert.equal(blocks[4].directToCamera, true);
  assert.equal(blocks[4].onScreenText, "Drop your situation below — maybe it's next.");

  const vo = extractStructuredVoiceoverText(SAMPLE_5_BEAT_SCRIPT);
  assert.ok(!/BEAT\s+\d+/i.test(vo));
  assert.ok(!/\bCharacters:/i.test(vo));
  assert.ok(!/\bLength:/i.test(vo));
  assert.ok(!/\bAction:/i.test(vo));
  assert.ok(!/\bVoiceover:/i.test(vo));
  assert.ok(vo.includes('How do you respond when someone disrespects you in front of others?'));
  assert.ok(vo.includes("Then say: 'Are you okay?'"));
  assert.ok(vo.includes("drop yours below, and maybe it's next."));
});

test('splitScriptToBeats budgets exact durations and preserves all 5 director beats', () => {
  const beats = splitScriptToBeats(SAMPLE_5_BEAT_SCRIPT, { format: '9:16' });
  const safe = sanitizeBeats(beats, { format: '9:16' });
  const tl = buildSceneTimeline(safe, 'normaal');

  // Exact total duration = 3.0 + 6.5 + 4.5 + 6.5 + 4.0 = 24.5s
  assert.ok(Math.abs(tl.totalSeconds - 24.5) < 0.05, `Expected ~24.5s, got ${tl.totalSeconds}`);

  // No director metadata leaked into spoken text, titles, or speech bubbles
  for (const b of safe) {
    assert.ok(!/\bBEAT\s+\d+\b/i.test(b.say), `Leaked BEAT in say: ${b.say}`);
    assert.ok(!/\b(Characters|Length|Action|Voiceover):/i.test(b.say), `Leaked directive in say: ${b.say}`);
    assert.ok(!/\b(BEAT\s+\d+|HOOK|MECHANISM|PAUSE|RESPONSE|Q&A|LOOP CTA)\b/i.test(b.title), `Leaked label in title: ${b.title}`);
  }

  // Beat 1: Hook with main calm, side arrogant/pointing, 3 muted gray bystanders
  assert.equal(safe[0].bystanderGroup?.count, 3);
  assert.equal(safe[0].bystanderGroup?.state, 'listen');
  assert.equal(safe[0].figures[0].who, 'a');
  assert.equal(safe[0].figures[1].who, 'b');
  assert.equal(safe[0].figures[1].emotion, 'arrogant');

  // Beat 2: Two wrong reactions (snap back angry + laugh it off awkward)
  const snapBeat = safe.find((b) => /snap back/i.test(b.say));
  const laughBeat = safe.find((b) => /laugh it off/i.test(b.say));
  assert.ok(snapBeat, 'Expected snap back sub-beat');
  assert.ok(laughBeat, 'Expected laugh it off sub-beat');
  assert.equal(snapBeat.contrastTone, 'wrong');
  assert.equal(snapBeat.figures[0].emotion, 'angry');
  assert.equal(laughBeat.contrastTone, 'wrong');
  assert.equal(laughBeat.figures[0].pose, 'shrug');

  // Beat 3: Pause & steady eye contact (no blink, no smile, no group)
  const pauseBeats = safe.filter((b) => b.beatLabel === 'THE PAUSE');
  assert.ok(pauseBeats.length >= 2);
  assert.equal(pauseBeats[0].pauseBefore, true);
  assert.ok(pauseBeats.every((b) => b.noBlink === true && !b.bystanderGroup));
  assert.ok(pauseBeats.every((b) => b.figures[0].emotion === 'neutral'));
  assert.ok(pauseBeats.some((b) => b.camera === 'close_up_eyes'));

  // Beat 4: Calm "Are you okay?" bubble + side character uncomfortable + group glances at side character
  const quoteBeat = safe.find((b) => /Are you okay\?/i.test(b.say));
  assert.ok(quoteBeat, 'Expected Are you okay? quote beat');
  assert.equal(quoteBeat.speechBubbles?.[0]?.who, 'a');
  assert.equal(quoteBeat.speechBubbles?.[0]?.text, 'Are you okay?');
  assert.equal(quoteBeat.speechBubbles?.[0]?.style, 'question');
  assert.equal(quoteBeat.targetReaction, 'flinch');
  assert.equal(quoteBeat.bystanderGroup?.state, 'glance_target');

  // Beat 5: Solo direct-to-camera main character + on-screen CTA text
  const last = safe[safe.length - 1];
  assert.equal(last.directToCamera, true);
  assert.equal(last.figures.length, 1);
  assert.equal(last.figures[0].who, 'a');
  assert.equal(last.onScreenText, "Drop your situation below — maybe it's next.");
  assert.ok(!last.bystanderGroup);

  // Stage layout verification: glance_target faces right (+1), noBlink keeps eyes open, directToCamera centers at width/2
  const quoteItem = tl.items.find((it) => it.beat.say === quoteBeat.say)!;
  const quoteStage = computeStageFrame('9:16', tl, quoteItem.startFrame + 20);
  assert.equal(quoteStage.bystanders.length, 3);
  assert.ok(quoteStage.bystanders.every((by) => by.facing === 1 && by.pose === 'glance_target'));

  const eyeItem = tl.items.find((it) => it.beat.noBlink && it.beat.camera === 'close_up_eyes')!;
  const eyeStage = computeStageFrame('9:16', tl, eyeItem.startFrame + 12);
  assert.equal(eyeStage.noBlink, true);
  assert.ok(eyeStage.figures.every((f) => f.eyesClosed === false));

  const ctaItem = tl.items[tl.items.length - 1];
  const ctaStage = computeStageFrame('9:16', tl, ctaItem.startFrame + 15);
  assert.equal(ctaStage.directToCamera, true);
  assert.equal(ctaStage.onScreenText, "Drop your situation below — maybe it's next.");
  assert.equal(Math.round(ctaStage.figures[0].x), 540);
  assert.equal(ctaStage.figures[0].partnerBiasX, 0);
  assert.equal(ctaStage.pickupFlight, null);
  assert.equal(ctaStage.topicArcs.length, 0);

  // Quality gate passes 4/4 checks!
  const gate = runPreExportQualityGate({
    script: SAMPLE_5_BEAT_SCRIPT,
    beats: safe,
    format: '9:16',
  });
  assert.equal(gate.blocked, false, `Expected gate pass, got blockers: ${gate.blockerReasons.join(' | ')}`);
  assert.equal(gate.passedCount, 4);

  // Every structured beat carries a story-relevant symbol without bobbing/popping/flying motion
  assert.equal(safe[0].prop, 'warning');
  assert.equal(snapBeat.prop, 'flame');
  assert.equal(laughBeat.prop, 'mask');
  assert.equal(safe.find((b) => /composure/i.test(b.say))?.prop, 'scale');
  assert.equal(pauseBeats[0].prop, 'hourglass');
  assert.equal(quoteBeat.prop, 'question');
  assert.equal(safe.find((b) => /shifts the pressure/i.test(b.say))?.prop, 'mirror');
  assert.equal(last.prop, 'mic');

  for (const item of tl.items) {
    const fEarly = computeStageFrame('9:16', tl, item.startFrame + 4);
    const fLate = computeStageFrame('9:16', tl, item.startFrame + Math.min(30, Math.max(8, item.durationFrames - 2)));
    assert.equal(fEarly.staticProps, true);
    assert.equal(fEarly.topicArcs.length, 0, `Unexpected topicArcs on beat ${item.index}`);
    assert.equal(fEarly.pickupFlight, null, `Unexpected pickupFlight on beat ${item.index}`);
    assert.equal(fLate.topicArcs.length, 0, `Unexpected late topicArcs on beat ${item.index}`);
    assert.equal(fLate.pickupFlight, null, `Unexpected late pickupFlight on beat ${item.index}`);
    if (fEarly.prop && fLate.prop) {
      assert.equal(fEarly.prop.x, fLate.prop.x, `Prop X moved on beat ${item.index}`);
      assert.equal(fEarly.prop.y, fLate.prop.y, `Prop Y floated on beat ${item.index}`);
      assert.equal(fEarly.prop.scale, fLate.prop.scale, `Prop scale popped on beat ${item.index}`);
      assert.equal(fEarly.prop.opacity, fLate.prop.opacity, `Prop opacity faded on beat ${item.index}`);
    }
  }
});
