export const UNTOLD_REIGN_SETUP_SQL = `-- Plak dit éénmalig in Supabase -> SQL Editor -> Run
-- Aparte tabel voor Untold_Reign (strikt gescheiden van explainer_videos / Unspoken_Standard)
CREATE TABLE IF NOT EXISTS untold_reign_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  script text NOT NULL DEFAULT '',
  format text NOT NULL DEFAULT '9:16' CHECK (format IN ('9:16', '16:9')),
  duration_sec integer NOT NULL DEFAULT 60 CHECK (duration_sec BETWEEN 10 AND 720),
  story_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'queued', 'rendering', 'ready', 'failed')),
  queue_order integer,
  queued_at timestamptz,
  final_video_path text,
  file_size_bytes bigint,
  error_message text,
  source_story_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS untold_reign_videos_queue_idx
  ON untold_reign_videos (status, queue_order ASC NULLS LAST, queued_at ASC NULLS LAST, updated_at ASC);

CREATE INDEX IF NOT EXISTS untold_reign_videos_user_idx
  ON untold_reign_videos (user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_untold_reign_videos_updated ON untold_reign_videos;
CREATE TRIGGER trg_untold_reign_videos_updated
  BEFORE UPDATE ON untold_reign_videos
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE untold_reign_videos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON untold_reign_videos FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON untold_reign_videos TO authenticated;

DROP POLICY IF EXISTS "owner_all_untold_reign_videos" ON untold_reign_videos;
CREATE POLICY "owner_all_untold_reign_videos" ON untold_reign_videos
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Tabel voor alle AI-verhaalideeën (inclusief afgewezen & geselecteerde ideeën voor plot-/les-deduplicatie)
CREATE TABLE IF NOT EXISTS untold_reign_story_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  title text NOT NULL,
  protagonist text NOT NULL DEFAULT '',
  world text NOT NULL DEFAULT '',
  conflict text NOT NULL DEFAULT '',
  weapon_or_trick text NOT NULL DEFAULT '',
  lesson text NOT NULL,
  hook text NOT NULL DEFAULT '',
  twist text NOT NULL DEFAULT '',
  plot_summary text NOT NULL DEFAULT '',
  plot_signature text NOT NULL,
  lesson_signature text NOT NULL,
  score_curiosity numeric(3,1) NOT NULL DEFAULT 0,
  score_twist numeric(3,1) NOT NULL DEFAULT 0,
  score_clarity numeric(3,1) NOT NULL DEFAULT 0,
  score_lesson numeric(3,1) NOT NULL DEFAULT 0,
  total_score numeric(4,1) NOT NULL DEFAULT 0,
  rank_in_batch integer NOT NULL DEFAULT 10,
  is_selected boolean NOT NULL DEFAULT false,
  is_top_three boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'rejected'
    CHECK (status IN ('selected', 'rejected', 'duplicate_rejected')),
  explanation text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS untold_reign_story_ideas_user_idx
  ON untold_reign_story_ideas (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS untold_reign_story_ideas_sig_idx
  ON untold_reign_story_ideas (user_id, lesson_signature, plot_signature);

ALTER TABLE untold_reign_story_ideas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON untold_reign_story_ideas FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON untold_reign_story_ideas TO authenticated;

DROP POLICY IF EXISTS "owner_all_untold_reign_story_ideas" ON untold_reign_story_ideas;
CREATE POLICY "owner_all_untold_reign_story_ideas" ON untold_reign_story_ideas
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';`;

export function isMissingUntoldTableError(message: string | null | undefined): boolean {
  if (!message) return false;
  const low = message.toLowerCase();
  return (
    low.includes('pgrst205') ||
    low.includes('42p01') ||
    low.includes('schema cache') ||
    low.includes('could not find the table') ||
    (low.includes('untold_reign_videos') && low.includes('does not exist')) ||
    (low.includes('untold_reign_story_ideas') && low.includes('does not exist'))
  );
}
