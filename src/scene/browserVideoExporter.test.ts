import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCodedExportFilename,
  extensionForMimeType,
  pickSupportedVideoMimeType,
} from './browserVideoExporter';

test('extensionForMimeType detects mp4 vs webm cleanly', () => {
  assert.equal(extensionForMimeType('video/mp4;codecs=avc1.42E01E,mp4a.40.2'), 'mp4');
  assert.equal(extensionForMimeType('video/mp4'), 'mp4');
  assert.equal(extensionForMimeType('video/webm;codecs=vp9,opus'), 'webm');
  assert.equal(extensionForMimeType(''), 'webm');
});

test('buildCodedExportFilename creates clean URL-safe filenames', () => {
  assert.equal(
    buildCodedExportFilename('Why Silence Commands Respect?!', 'video/webm;codecs=vp9,opus'),
    'why-silence-commands-respect.webm',
  );
  assert.equal(
    buildCodedExportFilename('   ', 'video/mp4'),
    'unspoken-video.mp4',
  );
});

test('pickSupportedVideoMimeType safely falls back in non-DOM test runtimes', () => {
  const mime = pickSupportedVideoMimeType();
  assert.ok(mime === 'video/webm' || mime.startsWith('video/'));
});
