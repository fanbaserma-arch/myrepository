import { ExplainerVideoRow } from './types';

export type VideoFormatFilter = 'all' | '9:16' | '16:9';
export type VideoSortMode = 'recent' | 'viral';

export interface YoutubeViewSnapshot {
  videoId?: string | null;
  video_id?: string | null;
  title?: string | null;
  views?: number | string | null;
}

export interface ViewLookup {
  byVideoId: Map<string, number>;
  byTitle: Map<string, number>;
}

function normalizeTitle(title: string | null | undefined): string {
  return (title ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseViews(raw: number | string | null | undefined): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

export function buildViewLookup(snapshots: YoutubeViewSnapshot[]): ViewLookup {
  const byVideoId = new Map<string, number>();
  const byTitle = new Map<string, number>();

  for (const snap of snapshots) {
    const views = parseViews(snap.views);
    const id = (snap.video_id ?? snap.videoId ?? '').trim();
    if (id) {
      const prev = byVideoId.get(id);
      if (prev === undefined || views > prev) {
        byVideoId.set(id, views);
      }
    }
    const normTitle = normalizeTitle(snap.title);
    if (normTitle) {
      const prev = byTitle.get(normTitle);
      if (prev === undefined || views > prev) {
        byTitle.set(normTitle, views);
      }
    }
  }

  return { byVideoId, byTitle };
}

export function resolveVideoViews(video: ExplainerVideoRow, lookup: ViewLookup): number {
  const ytId = video.render_progress?.youtube_video_id?.trim();
  if (ytId && lookup.byVideoId.has(ytId)) {
    return lookup.byVideoId.get(ytId) ?? 0;
  }
  const normTitle = normalizeTitle(video.title);
  if (normTitle && lookup.byTitle.has(normTitle)) {
    return lookup.byTitle.get(normTitle) ?? 0;
  }
  return 0;
}

export function getVideoDurationSec(video: ExplainerVideoRow): number {
  if (typeof video.voiceover_duration === 'number' && Number.isFinite(video.voiceover_duration) && video.voiceover_duration > 0) {
    return Math.round(video.voiceover_duration);
  }
  if (typeof video.target_seconds === 'number' && Number.isFinite(video.target_seconds) && video.target_seconds > 0) {
    return Math.round(video.target_seconds);
  }
  return 0;
}

export function splitVideosAndDrafts(videos: ExplainerVideoRow[]): {
  publishedOrActive: ExplainerVideoRow[];
  drafts: ExplainerVideoRow[];
} {
  const publishedOrActive: ExplainerVideoRow[] = [];
  const drafts: ExplainerVideoRow[] = [];
  for (const v of videos) {
    if (v.status === 'draft') {
      drafts.push(v);
    } else {
      publishedOrActive.push(v);
    }
  }
  return { publishedOrActive, drafts };
}

function updatedTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

export function filterAndSortVideos(
  videos: ExplainerVideoRow[],
  options: {
    format: VideoFormatFilter;
    sort: VideoSortMode;
    viewLookup: ViewLookup;
  },
): ExplainerVideoRow[] {
  const filtered =
    options.format === 'all'
      ? [...videos]
      : videos.filter((v) => v.format === options.format);

  filtered.sort((a, b) => {
    if (options.sort === 'viral') {
      const viewsDiff = resolveVideoViews(b, options.viewLookup) - resolveVideoViews(a, options.viewLookup);
      if (viewsDiff !== 0) return viewsDiff;
    }
    return updatedTimeMs(b.updated_at) - updatedTimeMs(a.updated_at);
  });

  return filtered;
}
