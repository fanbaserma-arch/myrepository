export type MusicMood = 'auto' | 'tension' | 'relaxed' | 'calm' | 'none';
export type ConcreteMusicMood = 'tension' | 'relaxed' | 'calm';

export interface MusicMoodOption {
  id: MusicMood;
  label: string;
  hint: string;
}

export const MUSIC_MOOD_OPTIONS: MusicMoodOption[] = [
  {
    id: 'auto',
    label: 'Automatisch bijpassend (op basis van script)',
    hint: 'Analyseert je script en zoekt subtiele rechtenvrije muziek.',
  },
  {
    id: 'tension',
    label: 'Opbouwende spanning',
    hint: 'Zachte donkere ondertoon die langzaam meebeweegt.',
  },
  {
    id: 'relaxed',
    label: 'Lekker relaxed',
    hint: 'Warme, ontspannen achtergrondklank op laag volume.',
  },
  {
    id: 'calm',
    label: 'Kalmpjes aan',
    hint: 'Rustige, minimalistische klank voor heldere uitleg.',
  },
  {
    id: 'none',
    label: 'Geen achtergrondmuziek',
    hint: 'Alleen de ingesproken stem.',
  },
];

const TENSION_RE =
  /\b(spanning|gevaar|angst|bang|fout|misluk|afwijz|schrik|donker|geheim|probleem|waarschuwing|strijd|verlies|druk|keuzestress|plots|ineens|stilte|ongemakkelijk|waarheid|realiteit|risico|tension|fear|danger|mistake|secret|dark|problem|warn|fail|pressure|silence)\b/gi;

const RELAXED_RE =
  /\b(relaxed|relax|chill|leuk|makkelijk|simpel|plezier|feestje|vriend|vriendin|vrienden|weekend|vrij|lach|glimlach|zomer|koffie|geniet|gezellig|aantrek|flirt|easy|fun|friend|party|happy|enjoy|smile|warm)\b/gi;

const CALM_RE =
  /\b(rustig|kalm|adem|balans|stap|helder|uitleg|begrijp|tijd|luister|geduld|overzicht|focus|denk|waarom|principe|methode|calm|breath|slow|steady|clear|explain|focus|patient|mind)\b/gi;

export function detectMusicMood(script: string): ConcreteMusicMood {
  const text = script.trim();
  if (!text) return 'calm';

  const tensionHits = (text.match(TENSION_RE) ?? []).length;
  const relaxedHits = (text.match(RELAXED_RE) ?? []).length;
  const calmHits = (text.match(CALM_RE) ?? []).length;

  // Vragen en uitroepen versterken licht het gevoel van spanning/urgentie
  const questionBoost = (text.match(/\?/g) ?? []).length >= 2 ? 1 : 0;
  const tScore = tensionHits * 2 + questionBoost;
  const rScore = relaxedHits * 2;
  const cScore = calmHits * 2;

  if (tScore >= rScore && tScore >= cScore && tScore > 0) return 'tension';
  if (rScore > tScore && rScore >= cScore && rScore > 0) return 'relaxed';
  return 'calm';
}

export function moodDisplayLabel(mood: ConcreteMusicMood): string {
  if (mood === 'tension') return 'Opbouwende spanning';
  if (mood === 'relaxed') return 'Lekker relaxed';
  return 'Kalmpjes aan';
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
  if (value === 'auto:auto') return 'auto';
  if (value === 'auto:tension') return 'tension';
  if (value === 'auto:relaxed') return 'relaxed';
  if (value === 'auto:calm') return 'calm';
  if (value === 'auto:none') return 'none';
  return 'auto';
}
