export const ALLOWED_POSES = [
  'idle',
  'explain',
  'think',
  'arms_crossed',
  'point',
  'step_back',
  'lean_in',
  'walk_away',
  'walk_toward',
  'nod',
  'hands_up',
  'talk',
  'listen',
  'wave',
  'shrug',
  'facepalm',
  'celebrate',
  'shield_pose',
  'argue',
  'punch',
  'hug',
  'kiss',
] as const;

export const ALLOWED_EMOTIONS = [
  'neutral',
  'confident',
  'curious',
  'tense',
  'shocked',
  'happy',
] as const;

export const ALLOWED_PROPS = [
  'none',
  'lightbulb',
  'question',
  'exclamation',
  'heart',
  'broken_heart',
  'eye',
  'clock',
  'speech',
  'shield',
  'steps',
  'brain',
  'flame',
  'crown',
  'lightning',
  'lock',
  'target',
  'money',
  'warning',
  'star',
  'scale',
  'fist',
] as const;

export type PoseName = (typeof ALLOWED_POSES)[number];
export type BeatEmotion = (typeof ALLOWED_EMOTIONS)[number];
export type BeatProp = (typeof ALLOWED_PROPS)[number];
export type FigureWho = 'a' | 'b';
export type FigureAt = 'left' | 'center' | 'right';
export type VideoFormat = '9:16' | '16:9';
export type VideoTempo = 'rustig' | 'normaal' | 'snel';

export type VideoStatus =
  | 'draft'
  | 'queued'
  | 'voicing'
  | 'rendering'
  | 'checking'
  | 'ready'
  | 'posted'
  | 'failed';

export type CompletedStep =
  | 'draft'
  | 'queued'
  | 'voicing'
  | 'rendering'
  | 'checking'
  | 'ready';

export interface BeatFigure {
  who: FigureWho;
  pose: PoseName;
  at: FigureAt;
  emotion?: BeatEmotion;
}

export interface BeatArrow {
  from: FigureWho;
  to: FigureWho;
}

export interface Beat {
  say: string;
  figures: BeatFigure[];
  arrow?: BeatArrow;
  prop?: BeatProp;
  title: string;
}

export interface WhisperWord {
  word: string;
  start: number;
  end: number;
}

export interface RenderChunkEntry {
  index: number;
  path: string;
  start_beat: number;
  end_beat: number;
}

export interface RenderProgress {
  chunks?: RenderChunkEntry[];
  completed_chunks?: number;
  total_chunks?: number;
}

export interface ExplainerVideoRow {
  id: string;
  user_id: string;
  title: string;
  script: string;
  format: VideoFormat;
  target_seconds: number;
  tempo: VideoTempo;
  voice: string;
  music_path: string | null;
  beats: Beat[];
  beat_durations: number[];
  voiceover_path: string | null;
  voiceover_duration: number | null;
  whisper_words: WhisperWord[];
  render_progress: RenderProgress;
  rendered_video_path: string | null;
  final_video_path: string | null;
  file_size_bytes: number | null;
  status: VideoStatus;
  last_completed_step: CompletedStep;
  error_message: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VoiceOption {
  id: string;
  label: string;
}

export const EDGE_TTS_VOICES: VoiceOption[] = [
  { id: 'nl-NL-FennaNeural', label: 'Nederlands · Fenna (helder, standaard)' },
  { id: 'nl-NL-ColetteNeural', label: 'Nederlands · Colette (rustig)' },
  { id: 'nl-NL-MaartenNeural', label: 'Nederlands · Maarten (mannelijk)' },
  { id: 'nl-BE-DenaNeural', label: 'Vlaams · Dena' },
  { id: 'nl-BE-ArnaudNeural', label: 'Vlaams · Arnaud' },
  { id: 'en-US-JennyNeural', label: 'Engels · Jenny' },
  { id: 'en-US-AndrewNeural', label: 'Engels · Andrew' },
];

export const POSE_LABELS: Record<PoseName, string> = {
  idle: 'Rustig (idle)',
  explain: 'Uitleggen (open hand)',
  think: 'Nadenken (hand bij kin)',
  arms_crossed: 'Armen over elkaar',
  point: 'Wijzen',
  step_back: 'Terugdeinzen',
  lean_in: 'Voorover leunen',
  walk_away: 'Weglopen',
  walk_toward: 'Naar elkaar toe lopen',
  nod: 'Knikken',
  hands_up: 'Handen omhoog',
  talk: 'Praten (met gebaar)',
  listen: 'Aandachtig luisteren',
  wave: 'Zwaaien / groeten',
  shrug: 'Schouders ophalen',
  facepalm: 'Facepalm (oeps / spijt)',
  celebrate: 'Vieren / juichen',
  shield_pose: 'Grens aangeven (afweren)',
  argue: 'Bekvechten / ruzie',
  punch: 'Uithalen / vuist',
  hug: 'Knuffel geven',
  kiss: 'Kus geven',
};

export const EMOTION_LABELS: Record<BeatEmotion, string> = {
  neutral: 'Neutraal',
  confident: 'Zelfverzekerd',
  curious: 'Nieuwsgierig',
  tense: 'Gespannen / serieus',
  shocked: 'Verrast / schok',
  happy: 'Blij / opgelucht',
};

export const PROP_LABELS: Record<BeatProp, string> = {
  none: 'Geen icoon',
  lightbulb: 'Idee / geheim (lampje)',
  question: 'Vraag / twijfel (?)',
  exclamation: 'Waarschuwing / impact (!)',
  heart: 'Gevoel / liefde (hart)',
  broken_heart: 'Afstand / breuk (gebroken hart)',
  eye: 'Focus / observeren (oog)',
  clock: 'Tijd / wachten (klok)',
  speech: 'Gesprek / tekst (wolkje)',
  shield: 'Grens / bescherming (schild)',
  steps: 'Stappen / groei (grafiek)',
  brain: 'Psychologie / mindset (brein)',
  flame: 'Passie / conflict (vlam)',
  crown: 'Status / respect (kroon)',
  lightning: 'Doorbraak / energie (bliksem)',
  lock: 'Geheim / gesloten (slot)',
  target: 'Doel / precisie (doelwit)',
  money: 'Waarde / geld (€)',
  warning: 'Rode vlag / gevaar (driehoek)',
  star: 'Talent / uitblinken (ster)',
  scale: 'Balans / keuze (weegschaal)',
  fist: 'Strijd / kracht (vuist)',
};

export function videoStatusLabel(status: VideoStatus): { text: string; tone: string } {
  switch (status) {
    case 'queued':
      return { text: 'In wachtrij (wacht op voice-over)', tone: 'text-sky-700 dark:text-sky-400' };
    case 'voicing':
      return { text: 'Voice-over klaar (wacht op render)', tone: 'text-sky-700 dark:text-sky-400' };
    case 'rendering':
      return { text: 'Gerenderd (wacht op controle)', tone: 'text-sky-700 dark:text-sky-400' };
    case 'checking':
      return { text: 'Gecontroleerd (wacht op eindmix)', tone: 'text-sky-700 dark:text-sky-400' };
    case 'ready':
      return { text: 'Klaar om te posten', tone: 'text-emerald-700 dark:text-emerald-400' };
    case 'posted':
      return { text: 'Gepost (bestanden opgeschoond)', tone: 'text-slate-500 dark:text-slate-400' };
    case 'failed':
      return { text: 'Mislukt', tone: 'text-red-700 dark:text-red-400' };
    default:
      return { text: 'Concept', tone: 'text-slate-600 dark:text-slate-400' };
  }
}
