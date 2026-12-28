import { ExplainerVideoRow } from './types';

export type PublishPlatform = 'youtube' | 'instagram';

export type ScheduledPostStatus =
  | 'scheduled'
  | 'publishing'
  | 'posted'
  | 'partial'
  | 'failed'
  | 'cancelled';

export type PlatformPostStatus =
  | 'pending'
  | 'skipped'
  | 'publishing'
  | 'scheduled'
  | 'posted'
  | 'failed';

export type ThumbnailMode = 'custom' | 'beat' | 'upload' | 'auto';

export interface YouTubePublishSettings {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  madeForKids: boolean;
  pinnedComment?: string;
}

export interface InstagramPublishSettings {
  caption: string;
  hashtags: string[];
  shareToFeed: boolean;
  thumbOffsetMs?: number;
}

export interface ScheduledPostRow {
  id: string;
  user_id: string;
  video_id: string;
  platforms: PublishPlatform[];
  scheduled_at: string;
  publish_now: boolean;
  timezone: string;
  status: ScheduledPostStatus;
  thumbnail_mode: ThumbnailMode;
  thumbnail_beat_index: number;
  thumbnail_path: string | null;
  youtube_settings: YouTubePublishSettings;
  instagram_settings: InstagramPublishSettings;
  youtube_status: PlatformPostStatus;
  instagram_status: PlatformPostStatus;
  youtube_video_id: string | null;
  youtube_url: string | null;
  youtube_error: string | null;
  instagram_media_id: string | null;
  instagram_permalink: string | null;
  instagram_error: string | null;
  created_at: string;
  updated_at: string;
  /** Optional local-only display fields when working offline / before Supabase migration */
  video_title?: string;
  thumbnail_preview_url?: string | null;
}

export const YOUTUBE_MAX_TITLE = 100;
export const YOUTUBE_MAX_DESCRIPTION = 5000;
export const INSTAGRAM_MAX_CAPTION = 2200;
export const INSTAGRAM_MAX_HASHTAGS = 30;
export const MAX_THUMBNAIL_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_THUMBNAIL_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export const PLATFORM_LABELS: Record<PublishPlatform, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
};

export const POST_STATUS_LABELS: Record<ScheduledPostStatus, string> = {
  scheduled: 'Gepland',
  publishing: 'Bezig met posten',
  posted: 'Gepost',
  partial: 'Gedeeltelijk gepost',
  failed: 'Mislukt',
  cancelled: 'Geannuleerd',
};

export const PLATFORM_STATUS_LABELS: Record<PlatformPostStatus, string> = {
  pending: 'Wacht op tijdstip',
  skipped: 'Niet gekozen',
  publishing: 'Bezig…',
  scheduled: 'Ingepland bij platform',
  posted: 'Gepost',
  failed: 'Fout',
};

export function normalizeHashtags(raw: string, maxCount = INSTAGRAM_MAX_HASHTAGS): string[] {
  const parts = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''))
    .filter(Boolean);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tag of parts) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(tag);
    if (unique.length >= maxCount) break;
  }
  return unique;
}

export function normalizeYoutubeTags(raw: string, maxCount = 15): string[] {
  const parts = raw
    .split(/[,;\n]+/)
    .map((t) => t.trim().replace(/^#+/, ''))
    .filter(Boolean);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tag of parts) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(tag.slice(0, 60));
    if (unique.length >= maxCount) break;
  }
  return unique;
}

export function composeInstagramCaption(caption: string, hashtags: string[]): string {
  const cleanCaption = caption.trim();
  const formattedTags = hashtags
    .map((t) => t.trim().replace(/^#+/, ''))
    .filter(Boolean)
    .slice(0, INSTAGRAM_MAX_HASHTAGS)
    .map((t) => `#${t}`);

  if (formattedTags.length === 0) {
    return cleanCaption.slice(0, INSTAGRAM_MAX_CAPTION);
  }
  const existingLow = cleanCaption.toLowerCase();
  const missingTags = formattedTags.filter((tag) => !existingLow.includes(tag.toLowerCase()));
  const suffix = missingTags.length > 0 ? `\n\n${missingTags.join(' ')}` : '';
  const combined = `${cleanCaption}${suffix}`.trim();
  if (combined.length <= INSTAGRAM_MAX_CAPTION) return combined;
  const maxBody = Math.max(0, INSTAGRAM_MAX_CAPTION - suffix.length - 1);
  return `${cleanCaption.slice(0, maxBody).trim()}${suffix}`.trim();
}

export function buildDefaultPostSettings(video: ExplainerVideoRow): {
  youtube: YouTubePublishSettings;
  instagram: InstagramPublishSettings;
} {
  const rp = video.render_progress as Record<string, unknown> | undefined;
  const approval = rp?.approval as Record<string, unknown> | undefined;
  const rawTitle = String(approval?.approvedTitle || video.title || 'Nieuwe video').trim();
  const isEnglish = video.voice?.startsWith('en-') ?? false;

  const defaultTags = Array.isArray(approval?.approvedTags) && approval.approvedTags.length > 0
    ? approval.approvedTags.map(String).slice(0, 15)
    : isEnglish
      ? ['shorts', 'psychology', 'mindset', 'communication']
      : ['shorts', 'psychologie', 'gedrag', 'inzicht'];

  const defaultDesc =
    typeof approval?.approvedDescription === 'string' && approval.approvedDescription.trim()
      ? approval.approvedDescription.trim()
      : isEnglish
        ? `${rawTitle}\n\n#shorts #psychology #mindset`
        : `${rawTitle}\n\n#shorts #psychologie #gedrag`;

  const igHashtags = isEnglish
    ? ['reels', 'psychology', 'mindset', 'communication', 'selfgrowth']
    : ['reels', 'psychologie', 'gedrag', 'communicatie', 'inzicht'];

  const igCaption = isEnglish
    ? `${rawTitle}\n\nWhat do you think? Let me know below.`
    : `${rawTitle}\n\nWat vind jij hiervan? Laat het weten in de reacties.`;

  const rawPrivacy = approval?.approvedPrivacy;
  const privacyStatus: 'private' | 'unlisted' | 'public' =
    rawPrivacy === 'private' || rawPrivacy === 'unlisted' || rawPrivacy === 'public'
      ? rawPrivacy
      : 'public';

  return {
    youtube: {
      title: rawTitle.slice(0, YOUTUBE_MAX_TITLE),
      description: defaultDesc.slice(0, YOUTUBE_MAX_DESCRIPTION),
      tags: defaultTags,
      privacyStatus,
      madeForKids: Boolean(approval?.madeForKids),
      pinnedComment: typeof approval?.pinnedComment === 'string' ? approval.pinnedComment : '',
    },
    instagram: {
      caption: igCaption.slice(0, INSTAGRAM_MAX_CAPTION),
      hashtags: igHashtags,
      shareToFeed: true,
      thumbOffsetMs: 0,
    },
  };
}

export interface PublishValidationInput {
  videoId: string;
  platforms: PublishPlatform[];
  publishNow: boolean;
  scheduledAtIso: string;
  youtube: YouTubePublishSettings;
  instagram: InstagramPublishSettings;
  hasRenderedMp4: boolean;
  nowMs?: number;
}

export interface PublishValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateScheduledPostInput(input: PublishValidationInput): PublishValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const now = input.nowMs ?? Date.now();

  if (!input.videoId.trim()) {
    errors.push('Kies eerst een video om te posten.');
  }

  const uniquePlatforms = Array.from(new Set(input.platforms));
  if (uniquePlatforms.length === 0) {
    errors.push('Selecteer minimaal één platform (YouTube of Instagram).');
  }

  if (input.publishNow && !input.hasRenderedMp4) {
    errors.push('Direct posten werkt alleen met een gerenderde MP4-video. Render deze video eerst.');
  } else if (!input.hasRenderedMp4) {
    warnings.push('Deze video heeft nog geen gerenderde MP4. Zorg dat de render klaar is vóór het geplande tijdstip.');
  }

  if (!input.publishNow) {
    const dt = new Date(input.scheduledAtIso);
    if (Number.isNaN(dt.getTime())) {
      errors.push('Kies een geldige datum en tijd.');
    } else if (dt.getTime() < now - 60_000) {
      errors.push('De geplande datum en tijd liggen in het verleden.');
    }
  }

  if (uniquePlatforms.includes('youtube')) {
    const title = input.youtube.title.trim();
    if (!title) {
      errors.push('Vul een YouTube-titel in.');
    } else if (title.length > YOUTUBE_MAX_TITLE) {
      errors.push(`De YouTube-titel mag maximaal ${YOUTUBE_MAX_TITLE} tekens bevatten.`);
    }
    if (input.youtube.description.length > YOUTUBE_MAX_DESCRIPTION) {
      errors.push(`De YouTube-beschrijving mag maximaal ${YOUTUBE_MAX_DESCRIPTION} tekens bevatten.`);
    }
  }

  if (uniquePlatforms.includes('instagram')) {
    const composed = composeInstagramCaption(input.instagram.caption, input.instagram.hashtags);
    if (composed.length > INSTAGRAM_MAX_CAPTION) {
      errors.push(`Het Instagram-bijschrift inclusief hashtags mag maximaal ${INSTAGRAM_MAX_CAPTION} tekens zijn.`);
    }
    if (input.instagram.hashtags.length > INSTAGRAM_MAX_HASHTAGS) {
      errors.push(`Instagram staat maximaal ${INSTAGRAM_MAX_HASHTAGS} hashtags toe.`);
    }
    if (!composed) {
      warnings.push('Je Instagram-bijschrift is leeg. Een korte tekst + hashtags geeft meestal meer bereik.');
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateThumbnailUploadFile(file: { type: string; size: number }): string | null {
  if (!(ALLOWED_THUMBNAIL_MIME_TYPES as readonly string[]).includes(file.type)) {
    return 'Upload een PNG-, JPG- of WebP-afbeelding.';
  }
  if (file.size <= 0) {
    return 'Het gekozen afbeeldingsbestand is leeg.';
  }
  if (file.size > MAX_THUMBNAIL_UPLOAD_BYTES) {
    return 'De thumbnail mag maximaal 5 MB groot zijn.';
  }
  return null;
}

export function isSafeHttpsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isMissingScheduledPostsTableError(message: string | null | undefined): boolean {
  if (!message) return false;
  const low = message.toLowerCase();
  return (
    low.includes('scheduled_posts') &&
    (low.includes('pgrst205') ||
      low.includes('42p01') ||
      low.includes('schema cache') ||
      low.includes('does not exist') ||
      low.includes('could not find the table'))
  );
}

export function deriveOverallPostStatus(
  platforms: PublishPlatform[],
  ytStatus: PlatformPostStatus,
  igStatus: PlatformPostStatus,
): ScheduledPostStatus {
  const activeStatuses: PlatformPostStatus[] = [];
  if (platforms.includes('youtube')) activeStatuses.push(ytStatus);
  if (platforms.includes('instagram')) activeStatuses.push(igStatus);
  if (activeStatuses.length === 0) return 'cancelled';
  if (activeStatuses.some((s) => s === 'publishing')) return 'publishing';
  const doneSet = new Set<PlatformPostStatus>(['posted', 'scheduled']);
  const doneCount = activeStatuses.filter((s) => doneSet.has(s)).length;
  const failedCount = activeStatuses.filter((s) => s === 'failed').length;
  if (doneCount === activeStatuses.length) {
    return activeStatuses.every((s) => s === 'posted') ? 'posted' : 'scheduled';
  }
  if (doneCount > 0 && failedCount > 0) return 'partial';
  if (failedCount === activeStatuses.length) return 'failed';
  return 'scheduled';
}
