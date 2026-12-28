import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultPostSettings,
  composeInstagramCaption,
  deriveOverallPostStatus,
  isSafeHttpsUrl,
  normalizeHashtags,
  normalizeYoutubeTags,
  validateScheduledPostInput,
  validateThumbnailUploadFile,
} from './publishQueue';
import { ExplainerVideoRow } from './types';

function makeSampleVideo(overrides: Partial<ExplainerVideoRow> = {}): ExplainerVideoRow {
  return {
    id: 'vid-1',
    user_id: 'user-1',
    title: 'Waarom stilte werkt',
    script: 'Als je drie seconden wacht na een vraag, zegt de ander vaak de waarheid.',
    format: '9:16',
    target_seconds: 30,
    tempo: 'normaal',
    voice: 'nl-NL-MaartenNeural',
    music_path: null,
    beats: [],
    beat_durations: [],
    voiceover_path: null,
    voiceover_duration: null,
    whisper_words: [],
    render_progress: {},
    rendered_video_path: null,
    final_video_path: 'user-1/vid-1/final.mp4',
    file_size_bytes: 123456,
    status: 'ready',
    last_completed_step: 'ready',
    error_message: null,
    posted_at: null,
    created_at: '2026-12-28T08:00:00Z',
    updated_at: '2026-12-28T08:00:00Z',
    ...overrides,
  };
}

test('normalizeHashtags strips hashes, deduplicates, and caps at 30', () => {
  const tags = normalizeHashtags('#Psychologie, psychologie #Mindset; reels  ##focus!');
  assert.deepEqual(tags, ['Psychologie', 'Mindset', 'reels', 'focus']);

  const many = Array.from({ length: 40 }, (_, i) => `tag${i}`).join(' ');
  assert.equal(normalizeHashtags(many).length, 30);
});

test('normalizeYoutubeTags splits by comma/newline and deduplicates', () => {
  const tags = normalizeYoutubeTags('shorts, Shorts\npsychologie; mindset');
  assert.deepEqual(tags, ['shorts', 'psychologie', 'mindset']);
});

test('composeInstagramCaption appends missing hashtags without duplicating existing ones', () => {
  const result = composeInstagramCaption('Korte les #reels', ['reels', 'psychologie', 'mindset']);
  assert.equal(result, 'Korte les #reels\n\n#psychologie #mindset');
});

test('composeInstagramCaption respects the 2200 character limit', () => {
  const longBody = 'a'.repeat(2300);
  const result = composeInstagramCaption(longBody, ['reels', 'mindset']);
  assert.ok(result.length <= 2200);
  assert.ok(result.endsWith('#reels #mindset'));
});

test('buildDefaultPostSettings respects approval metadata and language', () => {
  const video = makeSampleVideo({
    voice: 'en-US-AndrewNeural',
    render_progress: {
      approval: {
        approvedTitle: 'Wait 3 Seconds',
        approvedDescription: 'Quick breakdown #shorts',
        approvedPrivacy: 'unlisted',
        approvedTags: ['shorts', 'respect'],
        pinnedComment: 'Try this today.',
        madeForKids: false,
      },
    },
  });
  const defaults = buildDefaultPostSettings(video);
  assert.equal(defaults.youtube.title, 'Wait 3 Seconds');
  assert.equal(defaults.youtube.privacyStatus, 'unlisted');
  assert.deepEqual(defaults.youtube.tags, ['shorts', 'respect']);
  assert.equal(defaults.youtube.pinnedComment, 'Try this today.');
  assert.ok(defaults.instagram.hashtags.includes('psychology'));
  assert.equal(defaults.instagram.shareToFeed, true);
});

test('validateScheduledPostInput catches missing platforms, past dates, and unrendered publishNow', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const future = '2026-12-29T18:00:00Z';
  const past = '2026-12-27T18:00:00Z';

  const baseYt = {
    title: 'Test Titel',
    description: 'Beschrijving',
    tags: ['shorts'],
    privacyStatus: 'public' as const,
    madeForKids: false,
  };
  const baseIg = {
    caption: 'Test bijschrift',
    hashtags: ['reels'],
    shareToFeed: true,
  };

  const ok = validateScheduledPostInput({
    videoId: 'v1',
    platforms: ['youtube', 'instagram'],
    publishNow: false,
    scheduledAtIso: future,
    youtube: baseYt,
    instagram: baseIg,
    hasRenderedMp4: true,
    nowMs: now,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.errors.length, 0);

  const noPlatforms = validateScheduledPostInput({
    videoId: 'v1',
    platforms: [],
    publishNow: false,
    scheduledAtIso: future,
    youtube: baseYt,
    instagram: baseIg,
    hasRenderedMp4: true,
    nowMs: now,
  });
  assert.equal(noPlatforms.valid, false);

  const pastDate = validateScheduledPostInput({
    videoId: 'v1',
    platforms: ['instagram'],
    publishNow: false,
    scheduledAtIso: past,
    youtube: baseYt,
    instagram: baseIg,
    hasRenderedMp4: true,
    nowMs: now,
  });
  assert.equal(pastDate.valid, false);

  const unrenderedNow = validateScheduledPostInput({
    videoId: 'v1',
    platforms: ['youtube'],
    publishNow: true,
    scheduledAtIso: future,
    youtube: baseYt,
    instagram: baseIg,
    hasRenderedMp4: false,
    nowMs: now,
  });
  assert.equal(unrenderedNow.valid, false);

  const unrenderedLater = validateScheduledPostInput({
    videoId: 'v1',
    platforms: ['youtube', 'instagram'],
    publishNow: false,
    scheduledAtIso: future,
    youtube: baseYt,
    instagram: baseIg,
    hasRenderedMp4: false,
    nowMs: now,
  });
  assert.equal(unrenderedLater.valid, true);
  assert.ok(unrenderedLater.warnings.length >= 1);
});

test('validateThumbnailUploadFile validates MIME type and size', () => {
  assert.equal(validateThumbnailUploadFile({ type: 'image/png', size: 1024 }), null);
  assert.equal(validateThumbnailUploadFile({ type: 'image/jpeg', size: 2048 }), null);
  assert.ok(validateThumbnailUploadFile({ type: 'image/svg+xml', size: 100 }));
  assert.ok(validateThumbnailUploadFile({ type: 'image/png', size: 0 }));
  assert.ok(validateThumbnailUploadFile({ type: 'image/png', size: 6 * 1024 * 1024 }));
});

test('isSafeHttpsUrl blocks javascript and http schemes', () => {
  assert.equal(isSafeHttpsUrl('https://www.instagram.com/reel/abc/'), true);
  assert.equal(isSafeHttpsUrl('https://youtube.com/shorts/xyz'), true);
  assert.equal(isSafeHttpsUrl('http://example.com'), false);
  assert.equal(isSafeHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpsUrl(null), false);
});

test('deriveOverallPostStatus handles combined platform states', () => {
  assert.equal(deriveOverallPostStatus(['youtube', 'instagram'], 'posted', 'posted'), 'posted');
  assert.equal(deriveOverallPostStatus(['youtube', 'instagram'], 'scheduled', 'posted'), 'scheduled');
  assert.equal(deriveOverallPostStatus(['youtube', 'instagram'], 'scheduled', 'pending'), 'scheduled');
  assert.equal(deriveOverallPostStatus(['youtube', 'instagram'], 'posted', 'failed'), 'partial');
  assert.equal(deriveOverallPostStatus(['youtube', 'instagram'], 'failed', 'failed'), 'failed');
  assert.equal(deriveOverallPostStatus(['instagram'], 'skipped', 'posted'), 'posted');
});
