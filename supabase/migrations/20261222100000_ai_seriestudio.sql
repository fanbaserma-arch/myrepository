/*
# AI-seriestudio Database Migratie (Stap 1 & 2, volledig schema voor hele studio)

1. Opschonen oude openbare/anon tabellen & policies
   - Verwijdert oude anon-policies en verouderde tabellen (jobs, plans, requests, uploads, settings).

2. Nieuwe tabellen (strikte eigenaarschap via user_id = auth.uid()):
   - characters: vaste personages met 1-3 foto's, stemfragment (4-10s), stembeschrijving, schoon referentiebeeld + goedkeuring/vergrendeling.
   - locations: locaties met beschrijving + referentiebeeld (upload of door worker gegenereerd).
   - series: verhaalbijbel, serie-instellingen, pauzeknop, en verplichte test_status ('not_started' .. 'approved').
   - episodes: testronde (is_test=true, episode_number=0) en afleveringen (1..100).
   - shots: losse shots met volgorde, seconden, spreker, personages, locatie, actie, camera, zin, agnes video_id, video_url, pogingen, controle-uitslag, status.
   - worker_runs: hervatbaar log van uitgevoerde GitHub Actions worker-runs (geen secrets).

3. Beveiliging:
   - RLS ingeschakeld op alle tabellen.
   - Geen enkele anon-policy op tabellen; alleen ingelogde eigenaar (authenticated + auth.uid() = user_id).
   - Storage buckets 'refs' en 'videos': public read (vereist zodat Agnes Video API de referentiebeelden/stemmen via URL kan ophalen), en INSERT/UPDATE/DELETE uitsluitend voor authenticated gebruiker binnen eigen <uid>/ map (worker gebruikt service_role).
*/

-- ============ OPSCHONEN OUDE TABELLEN ============

DROP TABLE IF EXISTS uploads CASCADE;
DROP TABLE IF EXISTS plans CASCADE;
DROP TABLE IF EXISTS requests CASCADE;
DROP TABLE IF EXISTS jobs CASCADE;
DROP TABLE IF EXISTS settings CASCADE;

-- ============ TABELLEN ============

CREATE TABLE IF NOT EXISTS characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  role text NOT NULL DEFAULT '',
  age text NOT NULL DEFAULT '',
  appearance text NOT NULL DEFAULT '',
  fixed_clothing text NOT NULL DEFAULT '',
  personality text NOT NULL DEFAULT '',
  mannerisms text NOT NULL DEFAULT '',
  photo_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  voice_sample_url text,
  voice_sample_duration numeric(5,2),
  voice_description text NOT NULL DEFAULT '',
  reference_image_url text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ref_requested', 'ref_generating', 'ref_ready', 'locked', 'error')),
  is_locked boolean NOT NULL DEFAULT false,
  is_fictional_confirmed boolean NOT NULL DEFAULT false,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  reference_image_url text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ref_requested', 'ref_generating', 'ready', 'error')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Mijn AI-Serie',
  story_idea text NOT NULL DEFAULT '',
  genre text NOT NULL DEFAULT '',
  visual_style text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT 'Engels',
  episode_count integer NOT NULL DEFAULT 10 CHECK (episode_count BETWEEN 1 AND 100),
  target_seconds_min integer NOT NULL DEFAULT 60,
  target_seconds_max integer NOT NULL DEFAULT 75,
  max_per_day integer NOT NULL DEFAULT 2 CHECK (max_per_day BETWEEN 1 AND 10),
  buffer_target integer NOT NULL DEFAULT 4 CHECK (buffer_target BETWEEN 1 AND 10),
  music_url text,
  story_bible jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_paused boolean NOT NULL DEFAULT true,
  test_status text NOT NULL DEFAULT 'not_started'
    CHECK (test_status IN ('not_started', 'queued', 'running', 'ready_for_review', 'approved', 'failed')),
  test_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id uuid REFERENCES series(id) ON DELETE CASCADE,
  episode_number integer NOT NULL,
  is_test boolean NOT NULL DEFAULT false,
  title text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scripting', 'queued', 'generating_shots', 'ready_for_review', 'mounting', 'ready', 'posted', 'paused', 'error')),
  video_url text,
  file_size_bytes bigint,
  error_message text,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  episode_id uuid NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  sort_order integer NOT NULL,
  seconds integer NOT NULL DEFAULT 5 CHECK (seconds BETWEEN 4 AND 12),
  speaker_character_id uuid REFERENCES characters(id) ON DELETE SET NULL,
  speaker_name text NOT NULL DEFAULT '',
  character_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  location_id uuid REFERENCES locations(id) ON DELETE SET NULL,
  location_name text NOT NULL DEFAULT '',
  action text NOT NULL DEFAULT '',
  camera text NOT NULL DEFAULT '',
  dialogue text NOT NULL DEFAULT '',
  prompt_used text NOT NULL DEFAULT '',
  seed integer NOT NULL DEFAULT 42,
  agnes_video_id text,
  video_url text,
  attempts integer NOT NULL DEFAULT 0,
  qc_result jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'submitted', 'polling', 'checking', 'approved', 'rejected', 'manual_review', 'error')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS worker_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_type text NOT NULL,
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'paused_billing', 'error')),
  message text NOT NULL DEFAULT '',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

-- ============ INDEXEN ============

CREATE INDEX IF NOT EXISTS characters_user_status_idx ON characters (user_id, status);
CREATE INDEX IF NOT EXISTS locations_user_status_idx ON locations (user_id, status);
CREATE INDEX IF NOT EXISTS series_user_idx ON series (user_id);
CREATE INDEX IF NOT EXISTS episodes_user_series_idx ON episodes (user_id, series_id, episode_number);
CREATE INDEX IF NOT EXISTS shots_episode_order_idx ON shots (episode_id, sort_order);
CREATE INDEX IF NOT EXISTS shots_status_idx ON shots (status);
CREATE INDEX IF NOT EXISTS worker_runs_user_started_idx ON worker_runs (user_id, started_at DESC);

-- ============ UPDATED_AT TRIGGER ============

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_characters_updated ON characters;
CREATE TRIGGER trg_characters_updated BEFORE UPDATE ON characters FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_locations_updated ON locations;
CREATE TRIGGER trg_locations_updated BEFORE UPDATE ON locations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_series_updated ON series;
CREATE TRIGGER trg_series_updated BEFORE UPDATE ON series FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_episodes_updated ON episodes;
CREATE TRIGGER trg_episodes_updated BEFORE UPDATE ON episodes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_shots_updated ON shots;
CREATE TRIGGER trg_shots_updated BEFORE UPDATE ON shots FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============ RLS & AUTHENTICATED-ONLY POLICIES ============

ALTER TABLE characters ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE series ENABLE ROW LEVEL SECURITY;
ALTER TABLE episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE shots ENABLE ROW LEVEL SECURITY;
ALTER TABLE worker_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON characters, locations, series, episodes, shots, worker_runs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON characters, locations, series, episodes, shots TO authenticated;
GRANT SELECT ON worker_runs TO authenticated;

CREATE POLICY "owner_all_characters" ON characters
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all_locations" ON locations
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all_series" ON series
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all_episodes" ON episodes
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all_shots" ON shots
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_select_worker_runs" ON worker_runs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- ============ STORAGE BUCKETS (PUBLIC READ VOOR AGNES API URLS, AUTHENTICATED WRITE) ============

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('refs', 'refs', true, 52428800, NULL)
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 52428800, allowed_mime_types = NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('videos', 'videos', true, 52428800, NULL)
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 52428800, allowed_mime_types = NULL;

DROP POLICY IF EXISTS "public_read_refs" ON storage.objects;
DROP POLICY IF EXISTS "anon_insert_refs" ON storage.objects;
DROP POLICY IF EXISTS "public_read_videos" ON storage.objects;
DROP POLICY IF EXISTS "anon_insert_videos" ON storage.objects;
DROP POLICY IF EXISTS "anon_update_videos" ON storage.objects;
DROP POLICY IF EXISTS "auth_manage_refs" ON storage.objects;
DROP POLICY IF EXISTS "auth_manage_videos" ON storage.objects;

CREATE POLICY "public_read_refs_videos" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id IN ('refs', 'videos'));

CREATE POLICY "auth_insert_own_storage" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('refs', 'videos')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "auth_update_own_storage" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('refs', 'videos')
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id IN ('refs', 'videos')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "auth_delete_own_storage" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('refs', 'videos')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
