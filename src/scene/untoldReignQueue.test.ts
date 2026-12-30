import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUntoldStoryPayload,
  dequeueVideo,
  enqueueBuiltInStory,
  enqueueExistingVideo,
  getDraftVideos,
  getQueuedVideos,
  moveQueuedVideo,
  slugifyStoryFilename,
  UntoldStoryTemplate,
  UntoldVideoItem,
} from './untoldReignQueue';

const TEMPLATE: UntoldStoryTemplate = {
  title: 'Template Story',
  style_prefix: 'Minimal 2D flat cel-shaded vector storybook cartoon, no text',
  character_bible: {
    KING: 'flat bright-yellow circular head',
    VILLAGER: 'flat pale-white circular head',
    GENERAL: 'flat pale-white circular head with helmet',
    MODERN_VIEWER: 'flat bright-yellow circular head in charcoal hoodie',
  },
  scenes: [],
};

function makeDraft(id: string, title: string, updatedAt = '2026-12-30T10:00:00.000Z'): UntoldVideoItem {
  return {
    id,
    title,
    script: 'A king wanted peace in his proud city. So he listened to his people before dawn.',
    format: '9:16',
    durationSec: 20,
    status: 'draft',
    updatedAt,
  };
}

test('enqueueExistingVideo moves draft to queue with sequential ordering', () => {
  const items = [makeDraft('a', 'First'), makeDraft('b', 'Second')];
  const after1 = enqueueExistingVideo(items, 'a', '2026-12-30T10:01:00.000Z');
  const after2 = enqueueExistingVideo(after1, 'b', '2026-12-30T10:02:00.000Z');

  assert.equal(getDraftVideos(after2).length, 0);
  const queued = getQueuedVideos(after2);
  assert.deepEqual(
    queued.map((q) => [q.id, q.queueOrder]),
    [
      ['a', 1],
      ['b', 2],
    ],
  );
});

test('enqueueBuiltInStory prevents duplicate queued copies and dequeueVideo removes built-in copy', () => {
  const builtIn: UntoldVideoItem = {
    id: 'untold-story-001',
    title: 'The King Who Never Fought Back',
    script: 'A king wanted to ruin the proudest city.',
    format: '9:16',
    durationSec: 78,
    status: 'test',
    updatedAt: '2026-12-29T00:00:00.000Z',
  };

  const first = enqueueBuiltInStory([], builtIn, '2026-12-30T10:00:00.000Z');
  assert.equal(first.added, true);
  assert.equal(getQueuedVideos(first.items).length, 1);

  const duplicate = enqueueBuiltInStory(first.items, builtIn, '2026-12-30T10:01:00.000Z');
  assert.equal(duplicate.added, false);
  assert.equal(getQueuedVideos(duplicate.items).length, 1);

  const removed = dequeueVideo(duplicate.items, first.queuedId);
  assert.equal(removed.removedBuiltInCopy, true);
  assert.equal(removed.items.length, 0);
});

test('dequeueVideo returns user concept to drafts and re-numbers remaining queue', () => {
  let items = [makeDraft('a', 'One'), makeDraft('b', 'Two'), makeDraft('c', 'Three')];
  items = enqueueExistingVideo(items, 'a', '2026-12-30T10:01:00.000Z');
  items = enqueueExistingVideo(items, 'b', '2026-12-30T10:02:00.000Z');
  items = enqueueExistingVideo(items, 'c', '2026-12-30T10:03:00.000Z');

  const res = dequeueVideo(items, 'b', '2026-12-30T10:04:00.000Z');
  assert.equal(res.removedBuiltInCopy, false);
  assert.deepEqual(getDraftVideos(res.items).map((d) => d.id), ['b']);
  assert.deepEqual(
    getQueuedVideos(res.items).map((q) => [q.id, q.queueOrder]),
    [
      ['a', 1],
      ['c', 2],
    ],
  );
});

test('moveQueuedVideo swaps queue positions cleanly and ignores out-of-bounds moves', () => {
  let items = [makeDraft('a', 'One'), makeDraft('b', 'Two'), makeDraft('c', 'Three')];
  items = enqueueExistingVideo(items, 'a');
  items = enqueueExistingVideo(items, 'b');
  items = enqueueExistingVideo(items, 'c');

  const up = moveQueuedVideo(items, 'c', 'up');
  assert.deepEqual(getQueuedVideos(up).map((q) => q.id), ['a', 'c', 'b']);

  const down = moveQueuedVideo(up, 'a', 'down');
  assert.deepEqual(getQueuedVideos(down).map((q) => q.id), ['c', 'a', 'b']);

  const clamped = moveQueuedVideo(down, 'c', 'up');
  assert.deepEqual(getQueuedVideos(clamped).map((q) => q.id), ['c', 'a', 'b']);
});

test('buildUntoldStoryPayload builds valid pipeline scenes and filename slug', () => {
  const draft = makeDraft('x', 'The King Who Waited!');
  const payload = buildUntoldStoryPayload(draft, TEMPLATE);

  assert.equal(payload.title, 'The King Who Waited!');
  assert.equal(payload.style_prefix, TEMPLATE.style_prefix);
  assert.ok(payload.scenes.length >= 2);
  assert.ok(payload.scenes[0].image_prompt.startsWith(TEMPLATE.style_prefix));
  assert.ok(payload.scenes[0].characters.includes('KING'));
  assert.ok(payload.scenes[0].duration >= 3.0 && payload.scenes[0].duration <= 6.0);
  assert.equal(slugifyStoryFilename('The King Who Waited!'), 'the_king_who_waited.json');
});
