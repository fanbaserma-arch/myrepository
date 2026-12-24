export type ConcreteMusicMood =
  | 'calm'
  | 'relaxed'
  | 'tension'
  | 'warm_piano'
  | 'suspense_pulse'
  | 'hopeful'
  | 'melancholic'
  | 'focus';

export type MusicMood = 'auto' | ConcreteMusicMood | 'none';

export interface MusicMoodOption {
  id: MusicMood;
  label: string;
  hint: string;
}

export const MUSIC_MOOD_OPTIONS: MusicMoodOption[] = [
  {
    id: 'auto',
    label: 'Automatisch bijpassend (op basis van script)',
    hint: 'Kiest automatisch de warmste, rustige achtergrondmuziek + subtiele geluidseffecten.',
  },
  {
    id: 'calm',
    label: 'Kalmpjes aan (ambient pad)',
    hint: 'Zachte, minimalistische klank voor heldere en ontspannen uitleg.',
  },
  {
    id: 'relaxed',
    label: 'Lekker relaxed (warme Rhodes)',
    hint: 'Ontspannen Cmaj7–Am7–Fmaj7–G6 sfeer op laag volume.',
  },
  {
    id: 'warm_piano',
    label: 'Warme piano (intiem verhaal)',
    hint: 'Rustige akoestische piano-akkoorden voor verhalen en relaties.',
  },
  {
    id: 'hopeful',
    label: 'Hoopvol & opbouwend',
    hint: 'Lichte, stijgende melodielijn voor tips, groei en oplossingen.',
  },
  {
    id: 'focus',
    label: 'Diepe focus (neutraal & strak)',
    hint: 'Vloeiende Em9–Cmaj7 ondertoon zonder enige afleiding.',
  },
  {
    id: 'melancholic',
    label: 'Rustig reflectief (diepgang)',
    hint: 'Zachte mineur-akkoorden voor kwetsbare of serieuze thema’s.',
  },
  {
    id: 'tension',
    label: 'Opbouwende spanning',
    hint: 'Donkere, gecontroleerde ondertoon die langzaam opbouwt.',
  },
  {
    id: 'suspense_pulse',
    label: 'Subtiele thriller-puls',
    hint: 'Gedempte lage hartslag-puls met zachte spanning voor twists.',
  },
  {
    id: 'none',
    label: 'Geen achtergrondmuziek',
    hint: 'Alleen de ingesproken stem.',
  },
];

const SUSPENSE_RE =
  /\b(plot\s*twist|verraad|geheim|nacht|achtervolg|bedrog|manipul\w*|narcis\w*|thriller|stalk\w*|gevangen|onthult|twist|betray\w*|exposed|trap|hidden)\b/gi;

const TENSION_RE =
  /\b(spanning|gevaar\w*|angst\w*|bang|fout\w*|misluk\w*|afwijz\w*|schrik\w*|donker\w*|probleem|waarschuwing|strijd|ruzie|vecht\w*|klap|vuist|verlies|druk|keuzestress|ongemakkelijk\w*|waarheid|realiteit|risico|tension|fear|danger|mistake|dark|problem|warn\w*|fail\w*|pressure|fight|argue|conflict)\b/gi;

const MELANCHOLIC_RE =
  /\b(verdriet|pijn|eenzaam|afstand|verloor|breuk|huil|spijt|gemis|moe|stilte|afscheid|wond|gebroken|sad|lonely|hurt|breakup|regret|miss|tired|goodbye|broken|empty)\b/gi;

const WARM_PIANO_RE =
  /\b(knuffel|kus|zoen|liefde|hart|samen|vertrouw|warm|gevoel|relatie|partner|zacht|verhaal|herinner|hug|kiss|love|heart|together|trust|warm|story|relationship|tender)\b/gi;

const HOPEFUL_RE =
  /\b(groei|beter|oplossing|succes|win|gewonnen|overwin|toekomst|droom|hoop|sterker|vrij|kracht|gelukt|stap|resultaat|growth|better|solution|success|win|future|hope|stronger|free|power|proud)\b/gi;

const RELAXED_RE =
  /\b(relaxed|relax|chill|leuk|makkelijk|simpel|plezier|feestje|vriend|vriendin|vrienden|weekend|lach|glimlach|zomer|koffie|geniet|gezellig|aantrek|flirt|easy|fun|friend|happy|enjoy|smile)\b/gi;

const FOCUS_RE =
  /\b(focus|systeem|regel|principe|methode|strategie|nummer|eerste|tweede|derde|stap|techniek|onderzoek|wetenschap|brein|psycholog|system|rule|method|strategy|research|science|brain|study)\b/gi;

const CALM_RE =
  /\b(rustig|kalm|adem|balans|helder|uitleg|begrijp|tijd|luister|geduld|overzicht|denk|waarom|calm|breath|slow|steady|clear|explain|patient|mind)\b/gi;

export function detectMusicMood(script: string): ConcreteMusicMood {
  const text = script.trim();
  if (!text) return 'calm';

  const scores: Record<ConcreteMusicMood, number> = {
    suspense_pulse: (text.match(SUSPENSE_RE) ?? []).length * 2.2,
    tension: (text.match(TENSION_RE) ?? []).length * 2 + ((text.match(/\?/g) ?? []).length >= 3 ? 1 : 0),
    melancholic: (text.match(MELANCHOLIC_RE) ?? []).length * 2.1,
    warm_piano: (text.match(WARM_PIANO_RE) ?? []).length * 2.1,
    hopeful: (text.match(HOPEFUL_RE) ?? []).length * 2,
    relaxed: (text.match(RELAXED_RE) ?? []).length * 2,
    focus: (text.match(FOCUS_RE) ?? []).length * 1.9,
    calm: (text.match(CALM_RE) ?? []).length * 1.8,
  };

  let best: ConcreteMusicMood = 'calm';
  let bestScore = 0;
  for (const [mood, sc] of Object.entries(scores) as Array<[ConcreteMusicMood, number]>) {
    if (sc > bestScore) {
      bestScore = sc;
      best = mood;
    }
  }
  return bestScore > 0 ? best : 'calm';
}

export function moodDisplayLabel(mood: ConcreteMusicMood): string {
  switch (mood) {
    case 'tension':
      return 'Opbouwende spanning';
    case 'suspense_pulse':
      return 'Subtiele thriller-puls';
    case 'relaxed':
      return 'Lekker relaxed';
    case 'warm_piano':
      return 'Warme piano';
    case 'hopeful':
      return 'Hoopvol & opbouwend';
    case 'melancholic':
      return 'Rustig reflectief';
    case 'focus':
      return 'Diepe focus';
    case 'calm':
    default:
      return 'Kalmpjes aan';
  }
}

export function isAutoMusicValue(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith('auto:');
}

export function isUploadedMusicPath(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !isAutoMusicValue(value);
}

export function encodeAutoMusic(mood: MusicMood): string {
  return `auto:${mood}`;
}

export function decodeAutoMusic(value: string | null | undefined): MusicMood {
  if (!value) return 'none';
  if (value === 'auto:none') return 'none';
  if (value === 'auto:auto') return 'auto';
  const candidate = value.startsWith('auto:') ? value.slice(5) : '';
  const valid: ConcreteMusicMood[] = [
    'calm',
    'relaxed',
    'tension',
    'warm_piano',
    'suspense_pulse',
    'hopeful',
    'melancholic',
    'focus',
  ];
  if ((valid as string[]).includes(candidate)) {
    return candidate as ConcreteMusicMood;
  }
  return 'auto';
}

/**
 * Chord palettes in Hz for clean, warm browser Web Audio previews (lowpass-filtered,
 * soft attack/release, strictly zero harsh beeps or chaotic frequencies).
 */
const MOOD_CHORDS: Record<ConcreteMusicMood, { barSec: number; chords: number[][]; arpeggio: boolean; pulseHz?: number }> = {
  calm: {
    barSec: 3.4,
    arpeggio: false,
    chords: [
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 329.63],
      [146.83, 174.61, 220.0, 261.63],
      [130.81, 196.0, 246.94, 293.66],
    ],
  },
  relaxed: {
    barSec: 2.8,
    arpeggio: true,
    chords: [
      [130.81, 164.81, 196.0, 246.94],
      [110.0, 164.81, 196.0, 261.63],
      [87.31, 130.81, 174.61, 220.0],
      [98.0, 146.83, 196.0, 246.94],
    ],
  },
  warm_piano: {
    barSec: 2.8,
    arpeggio: true,
    chords: [
      [130.81, 196.0, 261.63, 329.63],
      [110.0, 164.81, 220.0, 261.63],
      [87.31, 174.61, 220.0, 261.63],
      [98.0, 146.83, 196.0, 293.66],
    ],
  },
  hopeful: {
    barSec: 2.6,
    arpeggio: true,
    chords: [
      [196.0, 246.94, 293.66, 369.99],
      [146.83, 220.0, 293.66, 369.99],
      [164.81, 196.0, 246.94, 293.66],
      [130.81, 196.0, 261.63, 329.63],
    ],
  },
  focus: {
    barSec: 3.6,
    arpeggio: false,
    chords: [
      [164.81, 196.0, 246.94, 369.99],
      [130.81, 196.0, 246.94, 329.63],
      [110.0, 164.81, 220.0, 246.94],
      [146.83, 196.0, 220.0, 293.66],
    ],
  },
  melancholic: {
    barSec: 3.4,
    arpeggio: true,
    chords: [
      [110.0, 164.81, 196.0, 261.63],
      [87.31, 130.81, 174.61, 220.0],
      [130.81, 164.81, 196.0, 261.63],
      [98.0, 146.83, 196.0, 246.94],
    ],
  },
  tension: {
    barSec: 3.2,
    arpeggio: false,
    pulseHz: 0.72,
    chords: [
      [73.42, 110.0, 174.61, 220.0],
      [73.42, 110.0, 164.81, 261.63],
      [65.41, 110.0, 174.61, 246.94],
      [73.42, 110.0, 174.61, 293.66],
    ],
  },
  suspense_pulse: {
    barSec: 3.0,
    arpeggio: false,
    pulseHz: 1.05,
    chords: [
      [65.41, 98.0, 155.56, 196.0],
      [61.74, 92.5, 146.83, 196.0],
      [55.0, 82.41, 130.81, 164.81],
      [65.41, 98.0, 155.56, 207.65],
    ],
  },
};

let activePreviewCtx: AudioContext | null = null;
let activePreviewTimer: number | null = null;

export function stopMusicMoodPreview(): void {
  if (activePreviewTimer !== null) {
    window.clearTimeout(activePreviewTimer);
    activePreviewTimer = null;
  }
  if (activePreviewCtx) {
    activePreviewCtx.close().catch(() => {});
    activePreviewCtx = null;
  }
}

/**
 * Plays a gentle 10-second Web Audio preview of the chosen music mood directly in the browser.
 * Everything passes through a warm lowpass filter with slow attack/release for a pleasant feel.
 */
export function playMusicMoodPreview(mood: ConcreteMusicMood, onEnded?: () => void): void {
  stopMusicMoodPreview();
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  const ctx = new AudioCtx();
  activePreviewCtx = ctx;
  const cfg = MOOD_CHORDS[mood];

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, ctx.currentTime);
  master.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 0.55);
  master.gain.setValueAtTime(0.24, ctx.currentTime + 9.2);
  master.gain.linearRampToValueAtTime(0.0008, ctx.currentTime + 10.6);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(mood === 'tension' || mood === 'suspense_pulse' ? 900 : 1450, ctx.currentTime);
  lpf.Q.setValueAtTime(0.7, ctx.currentTime);

  master.connect(lpf);
  lpf.connect(ctx.destination);

  const now = ctx.currentTime;
  cfg.chords.forEach((chord, ci) => {
    const start = now + ci * cfg.barSec;
    const dur = cfg.barSec + 0.8;
    chord.forEach((freq, ni) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ni === 0 ? 'sine' : 'triangle';
      const noteStart = cfg.arpeggio ? start + ni * 0.28 : start;
      osc.frequency.setValueAtTime(freq, noteStart);
      const peak = ni === 0 ? 0.26 : ni === 1 ? 0.16 : 0.11;
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.linearRampToValueAtTime(peak, noteStart + (cfg.arpeggio ? 0.08 : 0.65));
      gain.gain.exponentialRampToValueAtTime(0.0008, noteStart + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(noteStart);
      osc.stop(noteStart + dur + 0.05);
    });
  });

  if (cfg.pulseHz) {
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(mood === 'suspense_pulse' ? 58 : 65, now);
    subGain.gain.setValueAtTime(0.14, now);
    lfo.frequency.setValueAtTime(cfg.pulseHz, now);
    lfoGain.gain.setValueAtTime(0.12, now);
    lfo.connect(lfoGain);
    lfoGain.connect(subGain.gain);
    subOsc.connect(subGain);
    subGain.connect(master);
    subOsc.start(now);
    lfo.start(now);
    subOsc.stop(now + 10.6);
    lfo.stop(now + 10.6);
  }

  activePreviewTimer = window.setTimeout(() => {
    stopMusicMoodPreview();
    onEnded?.();
  }, 10800);
}
