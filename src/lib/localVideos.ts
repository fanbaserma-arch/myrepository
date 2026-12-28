import { Beat, ExplainerVideoRow, RenderProgress, VideoFormat, VideoTempo } from '@/scene/types';

export const EXPLAINER_VIDEOS_SETUP_SQL = `-- Plak dit éénmalig in Supabase -> SQL Editor -> Run
CREATE TABLE IF NOT EXISTS explainer_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  script text NOT NULL DEFAULT '',
  format text NOT NULL DEFAULT '9:16' CHECK (format IN ('9:16', '16:9')),
  target_seconds integer NOT NULL DEFAULT 60 CHECK (target_seconds BETWEEN 15 AND 720),
  tempo text NOT NULL DEFAULT 'normaal' CHECK (tempo IN ('rustig', 'normaal', 'snel')),
  voice text NOT NULL DEFAULT 'nl-NL-FennaNeural',
  music_path text,
  beats jsonb NOT NULL DEFAULT '[]'::jsonb,
  beat_durations jsonb NOT NULL DEFAULT '[]'::jsonb,
  voiceover_path text,
  voiceover_duration numeric(8,3),
  whisper_words jsonb NOT NULL DEFAULT '[]'::jsonb,
  render_progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  rendered_video_path text,
  final_video_path text,
  file_size_bytes bigint,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'queued', 'voicing', 'rendering', 'checking', 'ready', 'posted', 'failed')),
  last_completed_step text NOT NULL DEFAULT 'draft'
    CHECK (last_completed_step IN ('draft', 'queued', 'voicing', 'rendering', 'checking', 'ready')),
  error_message text,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS explainer_videos_user_status_idx
  ON explainer_videos (user_id, status, updated_at ASC);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_explainer_videos_updated ON explainer_videos;
CREATE TRIGGER trg_explainer_videos_updated
  BEFORE UPDATE ON explainer_videos
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE explainer_videos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON explainer_videos FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON explainer_videos TO authenticated;

DROP POLICY IF EXISTS "owner_all_explainer_videos" ON explainer_videos;
CREATE POLICY "owner_all_explainer_videos" ON explainer_videos
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('videos', 'videos', false, 52428800, NULL)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 52428800, allowed_mime_types = NULL;

DROP POLICY IF EXISTS "auth_select_own_storage" ON storage.objects;
DROP POLICY IF EXISTS "auth_insert_own_storage" ON storage.objects;
DROP POLICY IF EXISTS "auth_update_own_storage" ON storage.objects;
DROP POLICY IF EXISTS "auth_delete_own_storage" ON storage.objects;

CREATE POLICY "auth_select_own_storage" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "auth_insert_own_storage" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "auth_update_own_storage" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "auth_delete_own_storage" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE TABLE IF NOT EXISTS autopilot_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  auto_publish boolean NOT NULL DEFAULT false,
  privacy_status text NOT NULL DEFAULT 'unlisted' CHECK (privacy_status IN ('private', 'unlisted', 'public')),
  locked_voice text NOT NULL DEFAULT 'en-US-AndrewNeural',
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('nl', 'en')),
  niche text NOT NULL DEFAULT 'psychology & behavior',
  topics jsonb NOT NULL DEFAULT '[]'::jsonb,
  shorts_per_day integer NOT NULL DEFAULT 1 CHECK (shorts_per_day BETWEEN 1 AND 4),
  publish_hour_utc integer NOT NULL DEFAULT 17 CHECK (publish_hour_utc BETWEEN 0 AND 23),
  loop_endings boolean NOT NULL DEFAULT true,
  min_hook_score integer NOT NULL DEFAULT 72 CHECK (min_hook_score BETWEEN 40 AND 95),
  target_min_sec integer NOT NULL DEFAULT 20,
  target_max_sec integer NOT NULL DEFAULT 38,
  music_mode text NOT NULL DEFAULT 'auto:auto',
  last_run_at timestamptz,
  analysis_requested_at timestamptz,
  last_analysis_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE autopilot_settings ADD COLUMN IF NOT EXISTS analysis_requested_at timestamptz;
ALTER TABLE autopilot_settings ADD COLUMN IF NOT EXISTS last_analysis_at timestamptz;

ALTER TABLE autopilot_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON autopilot_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON autopilot_settings TO authenticated;
DROP POLICY IF EXISTS "owner_all_autopilot_settings" ON autopilot_settings;
CREATE POLICY "owner_all_autopilot_settings" ON autopilot_settings
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS youtube_analytics_snapshots (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video_id text NOT NULL,
  title text NOT NULL DEFAULT '',
  published_at timestamptz,
  duration_sec integer NOT NULL DEFAULT 0,
  views bigint NOT NULL DEFAULT 0,
  engaged_views bigint,
  likes bigint NOT NULL DEFAULT 0,
  comments bigint NOT NULL DEFAULT 0,
  shares bigint,
  subscribers_lost integer,
  studio_viewed_pct numeric(6,2),
  retention_curve jsonb,
  avg_view_duration_sec numeric(10,2),
  avg_view_percentage numeric(6,2),
  subscribers_gained integer NOT NULL DEFAULT 0,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);

ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS engaged_views bigint;
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS shares bigint;
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS subscribers_lost integer;
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS studio_viewed_pct numeric(6,2);
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS retention_curve jsonb;

ALTER TABLE youtube_analytics_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON youtube_analytics_snapshots FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON youtube_analytics_snapshots TO authenticated;
DROP POLICY IF EXISTS "owner_all_yt_snapshots" ON youtube_analytics_snapshots;
CREATE POLICY "owner_all_yt_snapshots" ON youtube_analytics_snapshots
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS scheduled_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES explainer_videos(id) ON DELETE CASCADE,
  platforms jsonb NOT NULL DEFAULT '["youtube","instagram"]'::jsonb,
  scheduled_at timestamptz NOT NULL,
  publish_now boolean NOT NULL DEFAULT false,
  timezone text NOT NULL DEFAULT 'Europe/Amsterdam',
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'publishing', 'posted', 'partial', 'failed', 'cancelled')),
  thumbnail_mode text NOT NULL DEFAULT 'custom'
    CHECK (thumbnail_mode IN ('custom', 'beat', 'upload', 'auto')),
  thumbnail_beat_index integer NOT NULL DEFAULT 0,
  thumbnail_path text,
  youtube_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  instagram_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  youtube_status text NOT NULL DEFAULT 'pending'
    CHECK (youtube_status IN ('pending', 'skipped', 'publishing', 'scheduled', 'posted', 'failed')),
  instagram_status text NOT NULL DEFAULT 'pending'
    CHECK (instagram_status IN ('pending', 'skipped', 'publishing', 'posted', 'failed')),
  youtube_video_id text,
  youtube_url text,
  youtube_error text,
  instagram_media_id text,
  instagram_permalink text,
  instagram_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scheduled_posts_user_sched_idx
  ON scheduled_posts (user_id, status, scheduled_at ASC);

CREATE INDEX IF NOT EXISTS scheduled_posts_due_idx
  ON scheduled_posts (status, scheduled_at ASC)
  WHERE status IN ('scheduled', 'publishing');

DROP TRIGGER IF EXISTS trg_scheduled_posts_updated ON scheduled_posts;
CREATE TRIGGER trg_scheduled_posts_updated
  BEFORE UPDATE ON scheduled_posts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE scheduled_posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON scheduled_posts FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON scheduled_posts TO authenticated;

DROP POLICY IF EXISTS "owner_all_scheduled_posts" ON scheduled_posts;
CREATE POLICY "owner_all_scheduled_posts" ON scheduled_posts
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';`;

export function isMissingTableError(message: string | null | undefined): boolean {
  if (!message) return false;
  const low = message.toLowerCase();
  return (
    low.includes('pgrst205') ||
    low.includes('42p01') ||
    low.includes('schema cache') ||
    low.includes('could not find the table') ||
    low.includes('relation "public.explainer_videos" does not exist') ||
    low.includes('relation "explainer_videos" does not exist')
  );
}

function storageKey(ownerId: string): string {
  return `seriestudio_local_videos_${ownerId || 'local'}`;
}

export function loadLocalVideos(ownerId: string): ExplainerVideoRow[] {
  try {
    const raw = localStorage.getItem(storageKey(ownerId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ExplainerVideoRow => Boolean(r && typeof r === 'object' && typeof r.id === 'string'),
    );
  } catch {
    return [];
  }
}

function saveLocalVideos(ownerId: string, rows: ExplainerVideoRow[]): void {
  try {
    localStorage.setItem(storageKey(ownerId), JSON.stringify(rows));
  } catch {
    /* localStorage niet beschikbaar */
  }
}

export interface LocalVideoDraftInput {
  id?: string;
  userId: string;
  title: string;
  script: string;
  format: VideoFormat;
  targetSeconds: number;
  tempo: VideoTempo;
  voice: string;
  musicPath: string | null;
  beats: Beat[];
  renderProgress?: RenderProgress;
}

export function upsertLocalVideo(input: LocalVideoDraftInput): ExplainerVideoRow {
  const rows = loadLocalVideos(input.userId);
  const now = new Date().toISOString();
  const id = input.id || (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `local_${Date.now()}`);
  const existing = rows.find((r) => r.id === id);

  const row: ExplainerVideoRow = {
    id,
    user_id: input.userId,
    title: input.title,
    script: input.script,
    format: input.format,
    target_seconds: input.targetSeconds,
    tempo: input.tempo,
    voice: input.voice,
    music_path: input.musicPath,
    beats: input.beats,
    beat_durations: existing?.beat_durations ?? [],
    voiceover_path: existing?.voiceover_path ?? null,
    voiceover_duration: existing?.voiceover_duration ?? null,
    whisper_words: existing?.whisper_words ?? [],
    render_progress: input.renderProgress ?? existing?.render_progress ?? {},
    rendered_video_path: existing?.rendered_video_path ?? null,
    final_video_path: existing?.final_video_path ?? null,
    file_size_bytes: existing?.file_size_bytes ?? null,
    status: 'draft',
    last_completed_step: 'draft',
    error_message: null,
    posted_at: null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };

  const next = [row, ...rows.filter((r) => r.id !== id)];
  saveLocalVideos(input.userId, next);
  return row;
}

export function deleteLocalVideo(ownerId: string, videoId: string): void {
  const rows = loadLocalVideos(ownerId).filter((r) => r.id !== videoId);
  saveLocalVideos(ownerId, rows);
}

export function loadAllLocalVideos(userId: string): ExplainerVideoRow[] {
  const seen = new Set<string>();
  const merged: ExplainerVideoRow[] = [];
  for (const owner of [userId, 'local_guest']) {
    if (!owner) continue;
    for (const row of loadLocalVideos(owner)) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        merged.push(row);
      }
    }
  }
  return merged;
}

export function removeLocalVideoFromAllStores(userId: string, videoId: string): void {
  for (const owner of [userId, 'local_guest']) {
    if (!owner) continue;
    const current = loadLocalVideos(owner);
    if (current.some((r) => r.id === videoId)) {
      saveLocalVideos(owner, current.filter((r) => r.id !== videoId));
    }
  }
}
