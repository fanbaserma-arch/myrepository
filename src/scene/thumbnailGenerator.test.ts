import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContrastRatio,
  getThumbnailDimensions,
  inferThumbnailDefaults,
  sanitizeThumbnailFilename,
  wrapThumbnailTitle,
} from './thumbnailGenerator';

test('thumbnail dimensions match exact video format', () => {
  assert.deepEqual(getThumbnailDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(getThumbnailDimensions('16:9'), { width: 1920, height: 1080 });
});

test('sanitizeThumbnailFilename creates clean downloadable PNG names', () => {
  assert.equal(
    sanitizeThumbnailFilename('Waarom hij écht afstand neemt!', '9:16'),
    'waarom_hij_echt_afstand_neemt_thumbnail_9x16.png',
  );
  assert.equal(
    sanitizeThumbnailFilename('', '16:9'),
    'video_thumbnail_16x9.png',
  );
});

test('inferThumbnailDefaults picks distinct prop, pose, and style from title keywords', () => {
  const rel = inferThumbnailDefaults('Waarom hij ineens afstand neemt?');
  assert.equal(rel.variant, 'duel');
  assert.equal(rel.prop, 'question');
  assert.equal(rel.pose, 'think');

  const secret = inferThumbnailDefaults('Het echte geheim van zelfvertrouwen');
  assert.equal(secret.variant, 'poster');
  assert.equal(secret.prop, 'lightbulb');
  assert.equal(secret.pose, 'explain');

  const boundary = inferThumbnailDefaults('Zo stel je een gezonde grens');
  assert.equal(boundary.prop, 'shield');
  assert.equal(boundary.pose, 'arms_crossed');
});

test('wrapThumbnailTitle wraps long titles to max 3 balanced lines with safe font size', () => {
  const shortTitle = wrapThumbnailTitle('Stop met pleasen', '9:16', 'spotlight');
  assert.ok(shortTitle.lines.length >= 1 && shortTitle.lines.length <= 2);
  assert.ok(shortTitle.fontSize >= 58 && shortTitle.fontSize <= 116);

  const longTitle = wrapThumbnailTitle(
    'Waarom slimme mensen altijd even stil zijn voordat ze reageren op kritiek',
    '9:16',
    'spotlight',
  );
  assert.equal(longTitle.lines.length, 3);
  assert.ok(longTitle.lines[2].endsWith('…'));
  assert.ok(longTitle.fontSize >= 58);

  const landscape = wrapThumbnailTitle('De drie signalen dat iemand liegt', '16:9', 'poster');
  assert.ok(landscape.lines.length >= 1 && landscape.lines.length <= 3);
  assert.ok(landscape.fontSize >= 54 && landscape.fontSize <= 112);
});

test('accent bar contrast ratio exceeds WCAG AA large and normal thresholds', () => {
  const ratioYellowOnDark = computeContrastRatio('#F4E34A', '#07080c');
  const ratioWhiteOnDark = computeContrastRatio('#FFFFFF', '#07080c');
  assert.ok(ratioYellowOnDark >= 14, `expected high yellow/dark contrast, got ${ratioYellowOnDark}`);
  assert.ok(ratioWhiteOnDark >= 18, `expected high white/dark contrast, got ${ratioWhiteOnDark}`);
});
