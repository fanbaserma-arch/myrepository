/*
# Uitlegvideo Studio Migratie

1. Laat bestaande oude tabellen met rust (zodat eerdere migraties niet breken),
   maar niets in UI of worker gebruikt ze nog.
2. Nieuwe tabel `explainer_videos`: één rij = één uitlegvideo.
3. Strikt eigenaarschap via `auth.uid() = user_id` voor `authenticated`, geen `anon` toegang.
4. Storage bucket `videos` (en eventueel `refs`) wordt PRIVÉ (`public = false`).
   - De worker leest en schrijft met `SUPABASE_SERVICE_KEY` (service role).
   - De browser gebruikt ingelogde tijdelijke signed URLs voor afspelen/downloaden.
*/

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

-- ============ PRIVÉ STORAGE ============

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('videos', 'videos', false, 52428800, NULL)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 52428800, allowed_mime_types = NULL;

UPDATE storage.buckets SET public = false WHERE id = 'refs';

DROP POLICY IF EXISTS "public_read_refs_videos" ON storage.objects;
DROP POLICY IF EXISTS "public_read_refs" ON storage.objects;
DROP POLICY IF EXISTS "public_read_videos" ON storage.objects;
DROP POLICY IF EXISTS "auth_select_own_storage" ON storage.objects;
DROP POLICY IF EXISTS "auth_insert_own_storage" ON storage.objects;
DROP POLICY IF EXISTS "auth_update_own_storage" ON storage.objects;
DROP POLICY IF EXISTS "auth_delete_own_storage" ON storage.objects;

CREATE POLICY "auth_select_own_storage" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "auth_insert_own_storage" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "auth_update_own_storage" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "auth_delete_own_storage" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
