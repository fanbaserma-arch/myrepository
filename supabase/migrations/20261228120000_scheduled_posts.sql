-- Dual-platform publishing queue (YouTube + Instagram Reels)
-- Supports scheduling both platforms together with per-platform status tracking.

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

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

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

NOTIFY pgrst, 'reload schema';
