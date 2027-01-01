import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isValidCustomImageUrl,
  pickUnspokenSceneForBeat,
  UNSPOKEN_SCENE_LIBRARY,
  UNSPOKEN_SCENE_MAP,
  UnspokenSceneId,
} from './unspokenLibrary';
import { sanitizeBeats } from './timeline';

function resolveSceneAssetPath(entryId: string, url: string): string | null {
  const pubPath = path.resolve(process.cwd(), 'public', url.replace(/^\/+/, ''));
  if (fs.existsSync(pubPath)) return pubPath;
  const imgDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
  if (!fs.existsSync(imgDir)) return null;
  const prefix = `unspoken_${entryId}_`;
  const match = fs.readdirSync(imgDir).find((f) => f.startsWith(prefix) && f.endsWith('.jpg'));
  return match ? path.join(imgDir, match) : null;
}

test('All 15 illustrated Unspoken Standard 9:16 assets exist on disk and are valid non-empty JPEGs', () => {
  assert.equal(UNSPOKEN_SCENE_LIBRARY.length, 15);
  for (const entry of UNSPOKEN_SCENE_LIBRARY) {
    const absPath = resolveSceneAssetPath(entry.id, entry.url);
    assert.ok(absPath && fs.existsSync(absPath), `Missing asset for ${entry.id} (${entry.url})`);
    const stats = fs.statSync(absPath);
    assert.ok(stats.size > 100_000, `Asset ${entry.filename} unexpectedly small (${stats.size} bytes)`);
    const header = fs.readFileSync(absPath).subarray(0, 3);
    assert.deepEqual([...header], [0xff, 0xd8, 0xff], `${entry.filename} is not a valid JPEG`);
  }
});

test('pickUnspokenSceneForBeat tracks the reference story arc with zero consecutive duplicates', () => {
  const story = [
    'Have you ever noticed something about Facebook and Instagram?',
    'When someone follows you, the platform notifies you immediately.',
    'But when someone unfollows you, Instagram doesn’t say a single word.',
    'Because it wants you to focus on the people coming into your life.',
    'Not the ones leaving.',
    'We take the people who stay with us for granted.',
    'Laughing with friends at the table all night.',
    'We chase the people who left.',
    'While barely noticing the ones still standing right beside us.',
    'And if you keep keeping track of everyone who’s leaving,',
    'you might end up losing the people who are still there.',
    'Stay grateful for the true friend who listens calmly.',
  ];

  let prev: UnspokenSceneId | null = null;
  const picks: string[] = [];
  for (let i = 0; i < story.length; i++) {
    const res = pickUnspokenSceneForBeat({
      say: story[i],
      beatIndex: i,
      totalBeats: story.length,
      prevSceneId: prev,
    });
    assert.notEqual(res.sceneId, prev, `Beat ${i} repeated scene ${prev}`);
    assert.ok(res.sceneId !== 'custom' && UNSPOKEN_SCENE_MAP[res.sceneId]);
    picks.push(res.sceneId);
    prev = res.sceneId === 'custom' ? null : res.sceneId;
  }

  assert.equal(picks[0], 'couch_happy');
  assert.equal(picks[1], 'bed_phone');
  assert.equal(picks[2], 'bed_lying');
  assert.equal(picks[3], 'gate_welcome');
  assert.equal(picks[4], 'gate_leaving');
  assert.equal(picks[5], 'dining_ignored');
  assert.equal(picks[6], 'cafe_patio');
  assert.equal(picks[7], 'street_chasing');
  assert.equal(picks[9], 'alley_regret');
  assert.equal(picks[10], 'cafe_coffee');
});

test('Explicit sceneImageId and custom sceneImageUrl override auto-matching and survive sanitizeBeats', () => {
  assert.equal(isValidCustomImageUrl('/assets/unspoken/couch_happy.jpg'), true);
  assert.equal(isValidCustomImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isValidCustomImageUrl('javascript:alert(1)'), false);

  const byId = pickUnspokenSceneForBeat({
    say: 'Have you ever noticed?',
    sceneImageId: 'street_peace',
  });
  assert.equal(byId.sceneId, 'street_peace');
  assert.equal(byId.url, '/assets/unspoken/street_peace.jpg');

  const customData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const byUrl = pickUnspokenSceneForBeat({
    say: 'Have you ever noticed?',
    sceneImageUrl: customData,
  });
  assert.equal(byUrl.sceneId, 'custom');
  assert.equal(byUrl.url, customData);

  const sanitized = sanitizeBeats([
    {
      say: 'Custom panel test.',
      sceneImageId: 'cafe_coffee',
      sceneImageUrl: customData,
      manualOverride: true,
      figures: [{ who: 'a', pose: 'idle', at: 'center' }],
    },
  ]);
  assert.equal(sanitized[0].sceneImageId, 'cafe_coffee');
  assert.equal(sanitized[0].sceneImageUrl, customData);
});
