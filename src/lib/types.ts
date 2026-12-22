export type CharacterStatus =
  | 'draft'
  | 'ref_requested'
  | 'ref_generating'
  | 'ref_ready'
  | 'locked'
  | 'error';

export type LocationStatus =
  | 'draft'
  | 'ref_requested'
  | 'ref_generating'
  | 'ready'
  | 'error';

export type TestStatus =
  | 'not_started'
  | 'queued'
  | 'running'
  | 'ready_for_review'
  | 'approved'
  | 'failed';

export type EpisodeStatus =
  | 'draft'
  | 'scripting'
  | 'queued'
  | 'generating_shots'
  | 'ready_for_review'
  | 'mounting'
  | 'ready'
  | 'posted'
  | 'paused'
  | 'error';

export type ShotStatus =
  | 'pending'
  | 'submitted'
  | 'polling'
  | 'checking'
  | 'approved'
  | 'rejected'
  | 'manual_review'
  | 'error';

export interface CharacterRow {
  id: string;
  user_id: string;
  name: string;
  role: string;
  age: string;
  appearance: string;
  fixed_clothing: string;
  personality: string;
  mannerisms: string;
  photo_urls: string[];
  voice_sample_url: string | null;
  voice_sample_duration: number | null;
  voice_description: string;
  reference_image_url: string | null;
  status: CharacterStatus;
  is_locked: boolean;
  is_fictional_confirmed: boolean;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface LocationRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  reference_image_url: string | null;
  status: LocationStatus;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface SeriesRow {
  id: string;
  user_id: string;
  title: string;
  story_idea: string;
  genre: string;
  visual_style: string;
  language: string;
  episode_count: number;
  target_seconds_min: number;
  target_seconds_max: number;
  max_per_day: number;
  buffer_target: number;
  music_url: string | null;
  story_bible: Record<string, unknown>;
  is_paused: boolean;
  test_status: TestStatus;
  test_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface EpisodeRow {
  id: string;
  user_id: string;
  series_id: string | null;
  episode_number: number;
  is_test: boolean;
  title: string;
  summary: string;
  status: EpisodeStatus;
  video_url: string | null;
  file_size_bytes: number | null;
  error_message: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShotQcResult {
  ffprobe_ok?: boolean;
  width?: number;
  height?: number;
  duration?: number;
  vision_ok?: boolean;
  vision_reason?: string;
  whisper_ok?: boolean;
  transcript?: string;
  word_match_ratio?: number;
  thumb_url?: string;
  reason?: string;
}

export interface ShotRow {
  id: string;
  user_id: string;
  episode_id: string;
  sort_order: number;
  seconds: number;
  speaker_character_id: string | null;
  speaker_name: string;
  character_ids: string[];
  location_id: string | null;
  location_name: string;
  action: string;
  camera: string;
  dialogue: string;
  prompt_used: string;
  seed: number;
  agnes_video_id: string | null;
  video_url: string | null;
  attempts: number;
  qc_result: ShotQcResult;
  status: ShotStatus;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkerRunRow {
  id: string;
  user_id: string;
  task_type: string;
  status: 'running' | 'completed' | 'paused_billing' | 'error';
  message: string;
  started_at: string;
  finished_at: string | null;
}
