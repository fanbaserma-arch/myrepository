export interface Character {
  name: string;
  description: string;
  photo_url: string;
  face: string;
  hair: string;
  eyes: string;
  body: string;
  clothing: string;
  accessories: string;
  voice: string;
  speech: string;
  emotions: string;
}

export function emptyCharacter(): Character {
  return {
    name: '',
    description: '',
    photo_url: '',
    face: '',
    hair: '',
    eyes: '',
    body: '',
    clothing: '',
    accessories: '',
    voice: '',
    speech: '',
    emotions: '',
  };
}

export interface DirectorSettings {
  language: string;
  fps: string;
  export_res: string;
  codec: string;
  bitrate: string;
  audio_format: string;
  sample_rate: string;
  channels: string;
  subtitles: string;
  subtitle_size: string;
  subtitle_pos: string;
  video_model: string;
  image_model: string;
  voice_model: string;
  upscaling: string;
  interpolation: string;
  motion: string;
  camera: string;
  transition: string;
}

export const DEFAULT_DIRECTOR: DirectorSettings = {
  language: 'nl',
  fps: 'auto',
  export_res: 'auto',
  codec: 'auto',
  bitrate: '',
  audio_format: 'auto',
  sample_rate: 'auto',
  channels: 'auto',
  subtitles: 'none',
  subtitle_size: '',
  subtitle_pos: 'onder',
  video_model: 'auto',
  image_model: 'auto',
  voice_model: 'auto',
  upscaling: 'auto',
  interpolation: 'auto',
  motion: 'auto',
  camera: '',
  transition: 'hard',
};

export interface FormState {
  seconds: number;
  ar: '9:16' | '16:9' | '1:1' | '4:5' | 'custom';
  width: number;
  height: number;
  description: string;
  scene_seconds: string;
  characters: Character[];
  theme: string;
  quality: string;
  seed: string;
  negative: string;
  mode: 'plan' | 'direct';
  script: string;
  strict_refs: boolean;
  director: DirectorSettings;
}

export const INITIAL_FORM: FormState = {
  seconds: 12,
  ar: '9:16',
  width: 512,
  height: 896,
  description: '',
  scene_seconds: 'auto',
  characters: [],
  theme: '',
  quality: 'normaal',
  seed: '',
  negative: '',
  mode: 'plan',
  script: '',
  strict_refs: true,
  director: { ...DEFAULT_DIRECTOR },
};

const AR_VALUES: FormState['ar'][] = ['9:16', '16:9', '1:1', '4:5', 'custom'];

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export function formFromParams(p: Record<string, unknown>): FormState {
  const ar = str(p.ar, '9:16');
  const scenes = p.scene_seconds === 'auto' || p.scene_seconds == null ? 'auto' : str(p.scene_seconds);
  const d = (p.director && typeof p.director === 'object' ? p.director : {}) as Record<string, unknown>;
  return {
    ...INITIAL_FORM,
    seconds: typeof p.seconds === 'number' ? p.seconds : INITIAL_FORM.seconds,
    ar: (AR_VALUES as string[]).includes(ar) ? (ar as FormState['ar']) : '9:16',
    width: typeof p.width === 'number' ? p.width : INITIAL_FORM.width,
    height: typeof p.height === 'number' ? p.height : INITIAL_FORM.height,
    description: str(p.description),
    scene_seconds: scenes,
    characters: Array.isArray(p.characters)
      ? (p.characters as Array<Record<string, unknown>>).slice(0, 4).map((c) => ({
          name: str(c.name),
          description: str(c.description),
          photo_url: str(c.photo_url),
          face: str(c.face),
          hair: str(c.hair),
          eyes: str(c.eyes),
          body: str(c.body),
          clothing: str(c.clothing),
          accessories: str(c.accessories),
          voice: str(c.voice),
          speech: str(c.speech),
          emotions: str(c.emotions),
        }))
      : [],
    theme: str(p.theme),
    quality: ['draft', 'normaal', 'hoog'].includes(str(p.quality)) ? str(p.quality, 'normaal') : 'normaal',
    seed: p.seed == null ? '' : String(p.seed),
    negative: str(p.negative),
    script: str(p.script),
    strict_refs: p.strict_refs !== false,
    director: {
      ...DEFAULT_DIRECTOR,
      ...Object.fromEntries(
        Object.entries(DEFAULT_DIRECTOR).map(([k, v]) => [k, typeof v === 'boolean' ? d[k] === true : str(d[k], v)]),
      ),
    },
  };
}
