-- Veilige uitbreiding voor volledige YouTube Studio retentie & on-demand analyse
ALTER TABLE autopilot_settings ADD COLUMN IF NOT EXISTS analysis_requested_at timestamptz;
ALTER TABLE autopilot_settings ADD COLUMN IF NOT EXISTS last_analysis_at timestamptz;

ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS engaged_views bigint;
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS shares bigint;
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS subscribers_lost integer;
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS studio_viewed_pct numeric(6,2);
ALTER TABLE youtube_analytics_snapshots ADD COLUMN IF NOT EXISTS retention_curve jsonb;

NOTIFY pgrst, 'reload schema';
