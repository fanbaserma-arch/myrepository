-- Aparte ideeën-tabel voor Untold_Reign AI-verhaalgenerator (slaat ALLE 10 ideeën op, inclusief afgewezen en duplicaten)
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

NOTIFY pgrst, 'reload schema';
