import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pickNextAutopilotStory,
  UNTOLD_AUTOPILOT_LIBRARY,
  validateUntoldAutopilotStory,
} from './untoldReignAutopilot';

test('every Untold_Reign autopilot story passes all 9 strict quality rules', () => {
  for (const story of UNTOLD_AUTOPILOT_LIBRARY) {
    const report = validateUntoldAutopilotStory(story);
    assert.equal(
      report.allPassed,
      true,
      `Story '${story.title}' failed checks: ${report.checks
        .filter((c) => !c.passed)
        .map((c) => `${c.label} (${c.detail})`)
        .join(', ')}`,
    );
    assert.ok(report.durationSec >= 50 && report.durationSec <= 60, `${story.title}: ${report.durationSec}s`);
    assert.ok(report.wordCount >= 140 && report.wordCount <= 160, `${story.title}: ${report.wordCount} words`);
    assert.ok(story.scenes[0].duration <= 2.0, `${story.title}: scene 1 must cut within 2s`);
    assert.equal(story.quality_profile, 'bread_v2');
    assert.equal(story.export_resolution, '1080x1920');
  }
});

test('bread fable starts with exact contradiction hook and ends with lesson + question', () => {
  const bread = pickNextAutopilotStory([], 'bread-carts-gate');
  assert.equal(bread.scenes[0].narration, 'A king destroyed his enemy by feeding them.');
  assert.match(bread.scenes[0].image_prompt.toLowerCase(), /bread/);
  assert.equal(
    bread.scenes[bread.scenes.length - 2].narration,
    'Nothing is more expensive than what makes you stop trying.',
  );
  assert.equal(bread.scenes[bread.scenes.length - 1].narration, 'What did comfort take from you?');
});

test('pickNextAutopilotStory prefers unused stories on consecutive Create video clicks', () => {
  const first = pickNextAutopilotStory([]);
  const second = pickNextAutopilotStory([first.title]);
  assert.notEqual(first.id, second.id);
});
