import assert from 'node:assert/strict';
import test from 'node:test';
import { ExplainerVideoRow } from './types';
import {
  buildViewLookup,
  filterAndSortVideos,
  getVideoDurationSec,
  resolveVideoViews,
  splitVideosAndDrafts,
} from './videoList';

function makeVideo(overrides: Partial<ExplainerVideoRow>): ExplainerVideoRow {
  return {
    id: overrides.id ?? 'v-1',
    user_id: 'u-1',
    title: overrides.title ?? 'Testvideo',
    script: '',
    format: overrides.format ?? '9:16',
    target_seconds: overrides.target_seconds ?? 30,
    tempo: 'normaal',
    voice: 'nl-NL-FennaNeural',
    music_path: 'auto:auto',
    beats: [],
    beat_durations: [],
    voiceover_path: null,
    voiceover_duration: overrides.voiceover_duration ?? null,
    whisper_words: [],
    render_progress: overrides.render_progress ?? {},
    rendered_video_path: null,
    final_video_path: null,
    file_size_bytes: null,
    status: overrides.status ?? 'ready',
    last_completed_step: 'ready',
    error_message: null,
    posted_at: null,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: overrides.updated_at ?? '2026-12-01T10:00:00Z',
  };
}

test('splitVideosAndDrafts separates draft rows from non-draft videos', () => {
  const rows = [
    makeVideo({ id: 'd1', status: 'draft' }),
    makeVideo({ id: 'r1', status: 'ready' }),
    makeVideo({ id: 'p1', status: 'posted' }),
    makeVideo({ id: 'q1', status: 'queued' }),
    makeVideo({ id: 'd2', status: 'draft' }),
    makeVideo({ id: 'f1', status: 'failed' }),
  ];

  const { publishedOrActive, drafts } = splitVideosAndDrafts(rows);
  assert.deepEqual(
    drafts.map((v) => v.id),
    ['d1', 'd2'],
  );
  assert.deepEqual(
    publishedOrActive.map((v) => v.id),
    ['r1', 'p1', 'q1', 'f1'],
  );
});

test('buildViewLookup and resolveVideoViews prefer youtube_video_id and fall back to normalized title', () => {
  const lookup = buildViewLookup([
    { video_id: 'yt_abc', title: 'Oude titel', views: 15200 },
    { videoId: 'yt_xyz', title: 'How to Stay Calm!', views: 4200 },
    { video_id: 'yt_old', title: 'How to Stay Calm', views: 9800 },
  ]);

  const byId = makeVideo({
    id: '1',
    title: 'Andere titel',
    render_progress: { youtube_video_id: 'yt_abc' },
  });
  const byTitle = makeVideo({
    id: '2',
    title: '  how to stay calm!! ',
  });
  const unmatched = makeVideo({
    id: '3',
    title: 'Nieuw filmpje zonder data',
  });

  assert.equal(resolveVideoViews(byId, lookup), 15200);
  assert.equal(resolveVideoViews(byTitle, lookup), 9800);
  assert.equal(resolveVideoViews(unmatched, lookup), 0);
});

test('getVideoDurationSec prefers rounded voiceover_duration over target_seconds', () => {
  assert.equal(getVideoDurationSec(makeVideo({ voiceover_duration: 27.6, target_seconds: 35 })), 28);
  assert.equal(getVideoDurationSec(makeVideo({ voiceover_duration: null, target_seconds: 45 })), 45);
  assert.equal(getVideoDurationSec(makeVideo({ voiceover_duration: 0, target_seconds: 19.4 })), 19);
});

test('filterAndSortVideos filters by format and sorts by viral views or recency', () => {
  const lookup = buildViewLookup([
    { video_id: 'yt_1', title: 'Short A', views: 1200 },
    { video_id: 'yt_2', title: 'Short B', views: 89000 },
    { video_id: 'yt_3', title: 'Long C', views: 54000 },
  ]);

  const videos = [
    makeVideo({
      id: 'a',
      title: 'Short A',
      format: '9:16',
      updated_at: '2026-12-03T10:00:00Z',
      render_progress: { youtube_video_id: 'yt_1' },
    }),
    makeVideo({
      id: 'b',
      title: 'Short B',
      format: '9:16',
      updated_at: '2026-12-01T10:00:00Z',
      render_progress: { youtube_video_id: 'yt_2' },
    }),
    makeVideo({
      id: 'c',
      title: 'Long C',
      format: '16:9',
      updated_at: '2026-12-02T10:00:00Z',
      render_progress: { youtube_video_id: 'yt_3' },
    }),
  ];

  assert.deepEqual(
    filterAndSortVideos(videos, { format: 'all', sort: 'recent', viewLookup: lookup }).map((v) => v.id),
    ['a', 'c', 'b'],
  );
  assert.deepEqual(
    filterAndSortVideos(videos, { format: 'all', sort: 'viral', viewLookup: lookup }).map((v) => v.id),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(
    filterAndSortVideos(videos, { format: '9:16', sort: 'viral', viewLookup: lookup }).map((v) => v.id),
    ['b', 'a'],
  );
  assert.deepEqual(
    filterAndSortVideos(videos, { format: '16:9', sort: 'recent', viewLookup: lookup }).map((v) => v.id),
    ['c'],
  );
});
