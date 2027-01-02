import type { MotionCardSpec, UnspokenStylePalette } from './hyperMotion';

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
  'smile',
  'scared',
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
  'walk_and_punch',
  'hug',
  'kiss',
  'door_slam',
  'open_door',
  'climb_stairs',
  'sit_think',
  'whisper',
  'clap',
  'salute',
  'check_watch',
  'fall_shock',
  'turn_away',
  'stop_hand',
  'shout',
  'uncross',
  'litter_trash',
  'scroll_phone',
  'cower_small',
  'pull_strings',
  'wear_mask',
  'slump_sad',
  'brag_tall',
  'gossip_whisper',
  'walk_fast',
  'sit_throne',
  'wear_crown',
  'devil_scare',
  'devil_taunt',
  'devil_threat',
  'beg',
] as const;

export const ALLOWED_EMOTIONS = [
  'neutral',
  'confident',
  'curious',
  'tense',
  'shocked',
  'happy',
  'angry',
  'in_love',
  'relaxed',
  'sad',
  'ashamed',
  'anxious',
  'arrogant',
  'disgusted',
  'overwhelmed',
  'pleading',
] as const;

export const ALLOWED_CAMERAS = [
  'normal',
  'overhead',
  'close_up_eyes',
  'wide',
  'low_angle',
] as const;

export const ALLOWED_FIGURE_FX = [
  'none',
  'angry_steam',
  'dragon_shout',
  'love_hearts',
  'shock_burst',
  'blush',
  'sweat_drops',
  'overthink_spiral',
  'gloom_lines',
  'sound_waves',
  'sparkles',
] as const;

export const ALLOWED_SCENIC_ACTIONS = [
  'none',
  'table_group',
  'trash_bin',
  'phone_glow',
  'puppet_strings',
  'pedestal',
  'gossip_arcs',
  'clock_giant',
  'throne_chair',
  'grand_doorway',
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
  'door',
  'stairs',
  'key',
  'magnet',
  'mask',
  'hourglass',
  'mirror',
  'compass',
  'mic',
  'trophy',
  'chain',
  'moon',
  'phone',
  'check',
  'like',
  'subscribe',
] as const;

export const ALLOWED_LIGHTINGS = [
  'default',
  'spotlight',
  'dual_spot',
  'halo',
  'dramatic',
  'warm_glow',
  'horror',
] as const;

export type PoseName = (typeof ALLOWED_POSES)[number];
export type BeatEmotion = (typeof ALLOWED_EMOTIONS)[number];
export type BeatProp = (typeof ALLOWED_PROPS)[number];
export type SceneLighting = (typeof ALLOWED_LIGHTINGS)[number];
export type BeatCamera = (typeof ALLOWED_CAMERAS)[number];
export type FigureFx = (typeof ALLOWED_FIGURE_FX)[number];
export type ScenicAction = (typeof ALLOWED_SCENIC_ACTIONS)[number];
export type SpeechBubbleStyle = 'normal' | 'shout' | 'question' | 'check' | 'thought';
export type CharacterAccessory = 'yellow_scarf' | 'plain' | 'devil';
export type FigureGender = 'neutral' | 'girl' | 'boy';
export type BarrierState = 'none' | 'growing' | 'tall' | 'cracking' | 'breaking' | 'gone';
export type ContrastTone = 'none' | 'wrong' | 'pause' | 'right';
export const ALLOWED_ROOM_SETTINGS = [
  'none',
  'conversation_room',
  'living_room_couch',
  'bedroom_night',
  'courtyard_gate',
  'dining_room',
  'cafe_patio',
  'night_alley',
  'street_cafe',
  'office_desk',
  'kitchen',
  'grand_doorway',
  'throne_room',
  'street_road',
  'car_interior',
] as const;

export type RoomSetting = (typeof ALLOWED_ROOM_SETTINGS)[number];
export type StoryStage = 'problem' | 'reaction' | 'turning_point' | 'new_behaviour' | 'result';
export type HandShape = 'neutral' | 'fist' | 'open' | 'point';
export type FigureWho = 'a' | 'b' | 'c';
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
  /** Persistent visual identity marker so characters stay recognizable across every shot */
  accessory?: CharacterAccessory;
  /** Emotional size multiplier (0.45 = tiny/overwhelmed, 1.0 = normal, 1.45 = dominant) */
  scale?: number;
  /** Expressive human-like effect (steam, dragon shout, love hearts, etc.) */
  fx?: FigureFx;
  /** Gender presentation: 'girl' displays long hair and a flared skirt */
  gender?: FigureGender;
  /** Explicit protagonist flag (defaults to true for Figure A, rendered in signature yellow) */
  isMain?: boolean;
}

export interface BeatSpeechBubble {
  who: FigureWho;
  text: string;
  style?: SpeechBubbleStyle;
}

export interface BeatArrow {
  from: FigureWho;
  to: FigureWho;
}

export interface SectionCard {
  number?: string;
  title: string;
}

export type BystanderGroupState = 'listen' | 'turn_away' | 'exit_frame' | 'glance_target';
export type BystanderGroupTone = 'gray' | 'white' | 'yellow';

export interface BeatBystanderGroup {
  count: number;
  state: BystanderGroupState;
  side: 'left' | 'right' | 'center';
  excludeTarget?: boolean;
  tone?: BystanderGroupTone;
}

export interface Beat {
  say: string;
  figures: BeatFigure[];
  arrow?: BeatArrow;
  prop?: BeatProp;
  lighting?: SceneLighting;
  title: string;
  /** Optional camera angle/perspective for dramatic storytelling */
  camera?: BeatCamera;
  /** Which character the camera focuses on for close-up / overhead shots */
  cameraFocus?: FigureWho | 'center';
  /** Multiple or custom short speech bubbles (e.g. clashing shout bubbles, ?, check mark) */
  speechBubbles?: BeatSpeechBubble[];
  /** Physical barrier wall growing/cracking/breaking between the two characters */
  barrier?: BarrierState;
  /** Contrast mood marking wrong way vs turning point vs right way in the same room */
  contrastTone?: ContrastTone;
  /** Consistent background room silhouette across scenes */
  roomSetting?: RoomSetting;
  /** Exaggerated situational backdrop/props making the action clear without sound */
  scenicAction?: ScenicAction;
  /** Group silhouettes (gray neutral bystanders, white for 'they', yellow for 'we') */
  bystanderGroup?: BeatBystanderGroup;
  /** Optional opposing group when both 'we' (yellow group) and 'they' (white group) appear together */
  opposingGroup?: BeatBystanderGroup;
  /** Subtle micro-reaction on target figure ('b') such as brief flinch on receiving a text */
  targetReaction?: 'none' | 'flinch';
  /** Subtle red/amber warning highlight for closing self-check question */
  warningAccent?: boolean;
  /** Insert restrained silence pause before this beat in voiceover */
  pauseBefore?: boolean;
  /** Optional target beat duration in seconds from structured Length: X seconds directives */
  targetDurationSec?: number;
  /** Suppress blinking for steady eye-contact hold beats */
  noBlink?: boolean;
  /** Center solo main character facing straight into the camera (CTA / direct address) */
  directToCamera?: boolean;
  /** Clean editorial on-screen text overlay specified explicitly by director script (never spoken) */
  onScreenText?: string;
  /** Internal structured beat label (e.g. HOOK, THE PAUSE) — never spoken or rendered */
  beatLabel?: string;
  /** Arc role for silent-story structure verification */
  storyStage?: StoryStage;
  /** Purely visual description (no voice-over allowed) used for silent self-check */
  silentVisual?: string;
  /** HPC phase marker: Hook, Progression, or Climax */
  hpcPhase?: 'H' | 'P' | 'C';
  /** 1-2 focus words to highlight in gold captions during this beat */
  captionFocus?: string;
  /** Silent chapter transition card displayed between numbered script steps (big yellow number + title below) */
  sectionCard?: SectionCard;
  /** When true, the user manually edited this beat and auto-choreography MUST NOT overwrite their choices */
  manualOverride?: boolean;
  /** When true, voiceover synthesizes this beat with open-ended prosody flowing seamlessly into beat 1 */
  loopEnding?: boolean;
  /** Optional preset ID from UNSPOKEN_SCENE_LIBRARY for full-bleed 9:16 noir comic illustration mode */
  sceneImageId?: string;
  /** Optional custom image URL or data URI overriding the default illustrated scene panel */
  sceneImageUrl?: string;
  /** Optional HyperFrames-style animated motion graphic card rendered in full-card or hybrid overlay mode */
  motionCard?: MotionCardSpec;
  /** Optional style palette key for HyperFrames-style motion cards */
  stylePalette?: UnspokenStylePalette;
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
  youtube_video_id?: string;
  hook_type?: 'claim_contrast' | 'question_curiosity' | 'story_situation';
  psychology_theme?: string;
  smart_topic?: string;
  exact_sentence?: string;
  default_character_a?: FigureGender;
  default_character_b?: FigureGender;
  hook_candidates?: Array<{
    hook: string;
    hookType: 'claim_contrast' | 'question_curiosity' | 'story_situation';
    angle: string;
    wordCount: number;
    score: number;
    maxScore: number;
    reason: string;
    beatTitle: string;
  }>;
  research_citation?: {
    id: string;
    theme: string;
    authors: string;
    year: number;
    title: string;
    publication: string;
    principle: string;
  } | null;
  flagged_no_research?: boolean;
  quality_check?: Record<string, unknown>;
  approval?: Record<string, unknown>;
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
  { id: 'en-GB-RyanNeural', label: 'Engels (UK) · Ryan (zware verteller, standaard)' },
  { id: 'en-GB-ThomasNeural', label: 'Engels (UK) · Thomas (diep & rustig)' },
  { id: 'en-IE-ConnorNeural', label: 'Engels (IE) · Connor (warme verteller)' },
  { id: 'en-GB-AlfieNeural', label: 'Engels (UK) · Alfie (helder)' },
  { id: 'en-US-AndrewNeural', label: 'Engels (US) · Andrew (verteller)' },
  { id: 'en-US-AvaNeural', label: 'Engels · Ava (natuurlijk meisje)' },
  { id: 'en-US-JennyNeural', label: 'Engels · Jenny (neutraal)' },
  { id: 'nl-NL-MaartenNeural', label: 'Nederlands · Maarten (mannelijk)' },
  { id: 'nl-NL-FennaNeural', label: 'Nederlands · Fenna (helder)' },
  { id: 'nl-NL-ColetteNeural', label: 'Nederlands · Colette (rustig)' },
  { id: 'nl-BE-ArnaudNeural', label: 'Vlaams · Arnaud' },
  { id: 'nl-BE-DenaNeural', label: 'Vlaams · Dena (zacht meisje)' },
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
  smile: 'Glimlachen',
  scared: 'Bang',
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
  walk_and_punch: 'Lopen & stoot in gezicht',
  hug: 'Knuffel geven',
  kiss: 'Kus geven',
  door_slam: 'Deur dichtgooien',
  open_door: 'Deur openen / binnenlaten',
  climb_stairs: 'Trap oplopen',
  sit_think: 'Zittend nadenken',
  whisper: 'Fluisteren / geheim',
  clap: 'Klappen / applaus',
  salute: 'Respect / saluut',
  check_watch: 'Op horloge kijken',
  fall_shock: 'Achteruit deinzen / schok',
  turn_away: 'Wegdraaien (koud / defensief)',
  stop_hand: 'Hand opsteken (stop jezelf)',
  shout: 'Schreeuwen (boos / schokgolf)',
  uncross: 'Armen openen (ontspannen)',
  litter_trash: 'Afval op straat gooien',
  scroll_phone: 'Negeert via telefoon',
  cower_small: 'Ineenkrimpen (geïntimideerd)',
  pull_strings: 'Aan touwtjes trekken (manipulatie)',
  wear_mask: 'Masker voor gezicht (schijn)',
  slump_sad: 'Ineengezakt / verdrietig',
  brag_tall: 'Opscheppen / hoogmoedig',
  gossip_whisper: 'Achter rug om roddelen',
  devil_scare: 'Duivel: afschrikken',
  devil_taunt: 'Duivel: uitlachen / spotten',
  devil_threat: 'Duivel: bedreigen met drietand',
  beg: 'Smeken (op de grond / knieën)',
};

export const EMOTION_LABELS: Record<BeatEmotion, string> = {
  neutral: 'Neutraal',
  confident: 'Zelfverzekerd',
  curious: 'Nieuwsgierig',
  tense: 'Gespannen / serieus',
  shocked: 'Verrast / schok',
  happy: 'Blij / opgelucht',
  angry: 'Boos / furieus',
  in_love: 'Verliefd (hartjesogen)',
  relaxed: 'Ontspannen / kalm',
  sad: 'Verdrietig / somber',
  ashamed: 'Beschaamd / schuldig',
  anxious: 'Angstig / onzeker',
  arrogant: 'Arrogant / neerkijkend',
  disgusted: 'Afkeer / walgend',
  overwhelmed: 'Overweldigd / duizelig',
  pleading: 'Smekend / wanhopig',
};

export const CAMERA_LABELS: Record<BeatCamera, string> = {
  normal: 'Normaal (vooraanzicht)',
  overhead: 'Van boven (klein op vloer)',
  close_up_eyes: 'Close-up op ogen',
  wide: 'Wijd (klein in grote ruimte)',
  low_angle: 'Laag standpunt (imposant)',
};

export const FX_LABELS: Record<FigureFx, string> = {
  none: 'Geen effect',
  angry_steam: 'Stoom uit hoofd',
  dragon_shout: 'Schokgolf-schreeuw',
  love_hearts: 'Zwevende hartjes (geel)',
  shock_burst: 'Schok-flits',
  blush: 'Blozen (arcering)',
  sweat_drops: 'Zweetdruppels',
  overthink_spiral: 'Pieker-spiraal',
  gloom_lines: 'Sombere regenstrepen',
  sound_waves: 'Geluidsgolven / gebrul',
  sparkles: 'Glinsters (succes)',
};

export const SCENIC_ACTION_LABELS: Record<ScenicAction, string> = {
  none: 'Automatisch / geen',
  table_group: 'Groep mensen aan tafel',
  trash_bin: 'Prullenbak & afval',
  phone_glow: 'Oplichtend telefoonscherm',
  puppet_strings: 'Marionettentouwtjes',
  pedestal: 'Voetstuk / podium',
  gossip_arcs: 'Fluistergolven achter rug',
  clock_giant: 'Grote tikkende klok',
};

export const ROOM_SETTING_LABELS: Record<RoomSetting, string> = {
  none: 'Standaard achtergrond',
  conversation_room: 'Stijlvolle kamer met raam',
  office_desk: 'Kantoor met bureau & pc',
  kitchen: 'Keuken met aanrecht & tafel',
  grand_doorway: 'Majestueuze deuropening',
  throne_room: 'Koninklijke troonzaal',
  street_road: 'Stedelijke straat & weg',
  car_interior: 'Auto interieur & uitzicht',
};

export const LIGHTING_LABELS: Record<SceneLighting, string> = {
  default: 'Standaard gloed',
  spotlight: 'Spotlight (lichtbundel)',
  dual_spot: 'Dubbele spotlight',
  halo: 'Stralende halo',
  dramatic: 'Dramatisch contrast',
  warm_glow: 'Warme sfeer',
  horror: 'Horror / Dark Psychology',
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
  warning: 'Waarschuwing / gevaar (driehoek)',
  star: 'Talent / uitblinken (ster)',
  scale: 'Balans / keuze (weegschaal)',
  fist: 'Strijd / kracht (vuist)',
  door: 'Deur (grens / vertrek)',
  stairs: 'Trap (groei / niveau)',
  key: 'Sleutel (oplossing)',
  magnet: 'Magneet (aantrekkingskracht)',
  mask: 'Masker (schijn / nep)',
  hourglass: 'Zandloper (geduld)',
  mirror: 'Spiegel (zelfreflectie)',
  compass: 'Kompas (richting)',
  mic: 'Microfoon (stem / spreken)',
  trophy: 'Trofee (overwinning)',
  chain: 'Ketting (gewoonte / vast)',
  moon: 'Maan (nacht / piekeren)',
  phone: 'Telefoon (bericht / stilte)',
  check: 'Vinkje (bewezen / klaar)',
  like: 'Like-knop (duim omhoog)',
  subscribe: 'Subscribe-knop (abonneren)',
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
