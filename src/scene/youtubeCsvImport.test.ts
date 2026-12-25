import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildManualShortMetric,
  mergeYoutubeMetrics,
  parseDurationToSec,
  parseYouTubeStudioCsv,
  YOUTUBE_OAUTH_SCOPES,
} from './youtubeCsvImport';

test('YOUTUBE_OAUTH_SCOPES contains the exact 3 YouTube API scopes', () => {
  assert.deepEqual([...YOUTUBE_OAUTH_SCOPES], [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/yt-analytics.readonly',
  ]);
});

test('parseDurationToSec parses mm:ss, hh:mm:ss, and raw seconds', () => {
  assert.equal(parseDurationToSec('0:28'), 28);
  assert.equal(parseDurationToSec('1:05'), 65);
  assert.equal(parseDurationToSec('0:01:12'), 72);
  assert.equal(parseDurationToSec('34'), 34);
  assert.equal(parseDurationToSec(''), 0);
});

test('parseYouTubeStudioCsv parses English YouTube Studio CSV and skips Total row', () => {
  const csv = [
    'Content,Video title,Video publish time,Duration,Views,Engaged views,Likes,Comments,Average view duration,Average percentage viewed (%),Stayed to watch (%),Subscribers',
    'Total,,,0,10000,7200,500,40,0:24,82.5,68.4,15',
    'abc123,"Waarom stilte werkt, altijd",2026-12-01,28,4200,3100,220,18,0:25,89.3,72.1,9',
    'xyz789,Zo stel je grenzen,2026-12-03,32,5800,4100,280,22,0:23,75.8,64.7,6',
  ].join('\n');

  const parsed = parseYouTubeStudioCsv(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].videoId, 'abc123');
  assert.equal(parsed[0].title, 'Waarom stilte werkt, altijd');
  assert.equal(parsed[0].durationSec, 28);
  assert.equal(parsed[0].views, 4200);
  assert.equal(parsed[0].engagedViews, 3100);
  assert.equal(parsed[0].avgViewPercentage, 89.3);
  assert.equal(parsed[0].studioViewedPct, 72.1);
  assert.equal(parsed[0].subscribersGained, 9);
});

test('parseYouTubeStudioCsv parses Dutch semicolon CSV with comma decimals and thousands dots', () => {
  const csv = [
    'Inhoud;Videotitel;Publicatietijd;Duur;Weergaven;Betrokken weergaven;Vind-ik-leuks;Reacties;Gemiddeld bekeken percentage (%)',
    'Totaal;;;0;12.400;8.100;340;19;78,2',
    'nl001;Waarom mensen afstand nemen;2026-12-05;0:26;1.250;940;82;7;94,5',
  ].join('\n');

  const parsed = parseYouTubeStudioCsv(csv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].views, 1250);
  assert.equal(parsed[0].engagedViews, 940);
  assert.equal(parsed[0].durationSec, 26);
  assert.equal(parsed[0].avgViewPercentage, 94.5);
});

test('buildManualShortMetric validates input and computes avgViewDurationSec', () => {
  assert.ok(buildManualShortMetric({ title: '', durationSec: 25, views: 100 }).error);
  assert.ok(buildManualShortMetric({ title: 'Test', durationSec: 25, views: -5 }).error);
  assert.ok(buildManualShortMetric({ title: 'Test', durationSec: 25, views: 100, studioViewedPct: 120 }).error);

  const ok = buildManualShortMetric({
    title: 'Stilte als kracht',
    durationSec: '30',
    views: '2.400',
    engagedViews: '1.850',
    avgViewPercentage: '92,5',
    studioViewedPct: '74,2',
  });
  assert.equal(ok.error, null);
  assert.ok(ok.metric);
  assert.equal(ok.metric.views, 2400);
  assert.equal(ok.metric.engagedViews, 1850);
  assert.equal(ok.metric.avgViewPercentage, 92.5);
  assert.equal(ok.metric.studioViewedPct, 74.2);
  assert.equal(ok.metric.avgViewDurationSec, 27.8);
});

test('mergeYoutubeMetrics preserves manual studioViewedPct when newer sync omits it', () => {
  const existing = [
    {
      videoId: 'v1',
      title: 'Oud',
      publishedAt: '2026-12-01',
      durationSec: 28,
      views: 1000,
      likes: 10,
      comments: 1,
      studioViewedPct: 71.5,
    },
  ];
  const incoming = [
    {
      videoId: 'v1',
      title: 'Nieuw',
      publishedAt: '2026-12-01',
      durationSec: 28,
      views: 1500,
      engagedViews: 1100,
      likes: 20,
      comments: 2,
    },
  ];
  const merged = mergeYoutubeMetrics(existing, incoming);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].views, 1500);
  assert.equal(merged[0].engagedViews, 1100);
  assert.equal(merged[0].studioViewedPct, 71.5);
});
