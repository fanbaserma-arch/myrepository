import { ContrastTone, RoomSetting, SceneLighting } from './types';

export type UnspokenSceneId =
  | 'couch_happy'
  | 'couch_tense'
  | 'bed_phone'
  | 'bed_lying'
  | 'bed_comfort'
  | 'gate_welcome'
  | 'gate_leaving'
  | 'dining_ignored'
  | 'cafe_patio'
  | 'street_chasing'
  | 'alley_regret'
  | 'cafe_coffee'
  | 'cafe_calm'
  | 'window_reflect'
  | 'street_peace';

export interface UnspokenSceneEntry {
  id: UnspokenSceneId;
  label: string;
  filename: string;
  url: string;
  mood: 'warm' | 'tense' | 'sad' | 'social' | 'calm';
  category: 'living_room' | 'bedroom' | 'courtyard' | 'dining' | 'cafe' | 'street';
  summary: string;
}

export const UNSPOKEN_SCENE_LIBRARY: readonly UnspokenSceneEntry[] = [
  {
    id: 'couch_happy',
    label: 'Woonkamer · Bank (blij op telefoon)',
    filename: 'couch_happy.jpg',
    url: '/assets/unspoken/couch_happy.jpg',
    mood: 'warm',
    category: 'living_room',
    summary: 'Geel poppetje lachend op de bank met oplichtende telefoon.',
  },
  {
    id: 'couch_tense',
    label: 'Woonkamer · Bank (bezorgd / gespannen)',
    filename: 'couch_tense.jpg',
    url: '/assets/unspoken/couch_tense.jpg',
    mood: 'tense',
    category: 'living_room',
    summary: 'Geel poppetje bezorgd starend naar telefoonlicht op de bank.',
  },
  {
    id: 'bed_phone',
    label: 'Slaapkamer · Bed (melding / blij)',
    filename: 'bed_phone.jpg',
    url: '/assets/unspoken/bed_phone.jpg',
    mood: 'warm',
    category: 'bedroom',
    summary: 'Geel poppetje in kleermakerszit op bed onder lichtslinger.',
  },
  {
    id: 'bed_lying',
    label: 'Slaapkamer · Bed (liggend / teleurgesteld)',
    filename: 'bed_lying.jpg',
    url: '/assets/unspoken/bed_lying.jpg',
    mood: 'sad',
    category: 'bedroom',
    summary: 'Geel poppetje liggend op bed met donkere telefoon en maanraam.',
  },
  {
    id: 'bed_comfort',
    label: 'Slaapkamer · Troost naast bed',
    filename: 'bed_comfort.jpg',
    url: '/assets/unspoken/bed_comfort.jpg',
    mood: 'sad',
    category: 'bedroom',
    summary: 'Zwart-witte moeder troost somber geel poppetje op bedrand.',
  },
  {
    id: 'gate_welcome',
    label: 'Poort · Mensen die binnenkomen',
    filename: 'gate_welcome.jpg',
    url: '/assets/unspoken/gate_welcome.jpg',
    mood: 'warm',
    category: 'courtyard',
    summary: 'Geel poppetje verwelkomt glimlachende familie door de poort.',
  },
  {
    id: 'gate_leaving',
    label: 'Poort · Iemand die weggaat',
    filename: 'gate_leaving.jpg',
    url: '/assets/unspoken/gate_leaving.jpg',
    mood: 'sad',
    category: 'courtyard',
    summary: 'Verdrietig geel poppetje kijkt toe hoe iemand wegloopt.',
  },
  {
    id: 'dining_ignored',
    label: 'Eettafel · Negeren via telefoon',
    filename: 'dining_ignored.jpg',
    url: '/assets/unspoken/dining_ignored.jpg',
    mood: 'tense',
    category: 'dining',
    summary: 'Moeder houdt bord eten vast terwijl geel poppetje boos appt.',
  },
  {
    id: 'cafe_patio',
    label: 'Terras · Lachende vriendengroep',
    filename: 'cafe_patio.jpg',
    url: '/assets/unspoken/cafe_patio.jpg',
    mood: 'social',
    category: 'cafe',
    summary: 'Geel poppetje lacht uitbundig met vrienden onder lichtslinger.',
  },
  {
    id: 'street_chasing',
    label: 'Winkelstraat · Achteraan rennen',
    filename: 'street_chasing.jpg',
    url: '/assets/unspoken/street_chasing.jpg',
    mood: 'tense',
    category: 'street',
    summary: 'Geel poppetje rent wanhopig achter boze vrouw aan.',
  },
  {
    id: 'alley_regret',
    label: 'Steeg · Uitgeput / spijt in nacht',
    filename: 'alley_regret.jpg',
    url: '/assets/unspoken/alley_regret.jpg',
    mood: 'sad',
    category: 'street',
    summary: 'Zweteinde hoofdpersoon reikt naar verdwijnend silhouet.',
  },
  {
    id: 'cafe_coffee',
    label: 'Café · Vriend biedt koffie aan',
    filename: 'cafe_coffee.jpg',
    url: '/assets/unspoken/cafe_coffee.jpg',
    mood: 'sad',
    category: 'cafe',
    summary: 'Witte vriend in hoodie geeft warme kop koffie aan sombere hoofdpersoon.',
  },
  {
    id: 'cafe_calm',
    label: 'Café · Dankbare glimlach met koffie',
    filename: 'cafe_calm.jpg',
    url: '/assets/unspoken/cafe_calm.jpg',
    mood: 'calm',
    category: 'cafe',
    summary: 'Geel poppetje glimlacht rustig naar vriend die koffie aangeeft.',
  },
  {
    id: 'window_reflect',
    label: 'Slaapkamer · Starend uit raam (rust)',
    filename: 'window_reflect.jpg',
    url: '/assets/unspoken/window_reflect.jpg',
    mood: 'calm',
    category: 'bedroom',
    summary: 'Geel poppetje kijkt met telefoon op bed uit over de nachtelijke stad.',
  },
  {
    id: 'street_peace',
    label: 'Straat · Rustig & zelfverzekerd',
    filename: 'street_peace.jpg',
    url: '/assets/unspoken/street_peace.jpg',
    mood: 'calm',
    category: 'street',
    summary: 'Geel poppetje staat kalm en glimlachend onder warme straatlantaarns.',
  },
];

export const UNSPOKEN_SCENE_MAP: Readonly<Record<string, UnspokenSceneEntry>> = Object.fromEntries(
  UNSPOKEN_SCENE_LIBRARY.map((entry) => [entry.id, entry]),
);

const DEFAULT_STORY_ARC_CYCLE: readonly UnspokenSceneId[] = [
  'couch_happy',
  'bed_phone',
  'bed_lying',
  'gate_welcome',
  'gate_leaving',
  'dining_ignored',
  'cafe_patio',
  'street_chasing',
  'bed_comfort',
  'alley_regret',
  'cafe_coffee',
  'cafe_calm',
  'window_reflect',
  'street_peace',
  'couch_tense',
];

const COUCH_HAPPY_RE = /\b(noticed|have you ever|scroll(?:ing)?|facebook|instagram|tiktok|whatsapp|happy|smiling|exciting|like(?:s|d)?\s+you|opgemerkt|heb je ooit|app-gesprek|leuk)\b/i;
const COUCH_TENSE_RE = /\b(anxious|anxiety|panic|double\s*text|left\s+on\s+read|no\s+reply|ignored|stress|worried|check(?:ing)?\s+your\s+phone|spam|angst|paniek|geen\s+reactie|op\s+gelezen|gespannen|bezorgd)\b/i;
const BED_PHONE_RE = /\b(follow(?:s|ed)?\s+you|notif(?:y|ies|ied|ication)|alert|ping|immediately|new\s+follower|melding|volgt|berichtje)\b/i;
const BED_LYING_RE = /\b(unfollow(?:s|ed)?|silent|silence|doesn.?t\s+say\s+a\s+single\s+word|ghost(?:ed|ing)?|nothing|quiet|blank|stilte|geen\s+woord|ontvolgt|leeg)\b/i;
const BED_COMFORT_RE = /\b(beside\s+us|beside\s+you|still\s+standing|barely\s+notic|comfort|mother|mom|family\s+who|stay\s+close|choose\s+to\s+stay|troost|moeder|naast\s+je|dichtbij|blijven\s+staan)\b/i;
const GATE_WELCOME_RE = /\b(coming\s+into|walk(?:s|ing)?\s+in|enter(?:s|ing)?|arriv(?:e|es|ing)|welcome|open\s+the\s+door|new\s+people|binnenkom|welkom|nieuwe\s+mensen|openen)\b/i;
const GATE_LEAVING_RE = /\b(ones?\s+leaving|people\s+leaving|walk(?:s|ed|ing)?\s+out|left\s+your\s+life|goodbye|exit|depart|weggaan|vertrek|afscheid|die\s+gaan)\b/i;
const DINING_RE = /\b(take\s+(?:the\s+)?people|for\s+granted|dinner|dining|eat|plate|food|meal|table|mother|parents?|partner\s+at\s+home|disrespect|ignore\s+the|eettafel|eten|bord|familie|vanzelfsprekend|negeer)\b/i;
const CAFE_PATIO_RE = /\b(?!all\s+your\s+friends\s+gone)(friends?(?!\s+gone)|group|party|crowd|laugh(?:s|ing)?|popular|table\s+of|social|surface|fake\s+friends?|vrienden(?!\s+kwijt)|groep|lachen|feest|gezellig)\b/i;
const STREET_CHASING_RE = /\b(chase|chasing|run(?:s|ning)?\s+after|beg|begging|pursue|desperate|win\s+(?:her|him|them)\s+back|achternajagen|rennen|smeken|achter\s+aan)\b/i;
const ALLEY_RE = /\b(all\s+your\s+friends\s+gone|friends\s+gone|no\s+one\s+left|keep(?:ing)?\s+track|count(?:ing)?\s+(?:the\s+)?ones|everyone\s+who.?s\s+leaving|exhausted|regret|tired|alone\s+at\s+night|lose\s+everyone|alleen|spijt|uitgeput|kwijtraken|steeg|tel(?:len)?)\b/i;
const CAFE_COFFEE_RE = /\b(losing\s+the\s+people|lose\s+the\s+people|might\s+end\s+up\s+losing|coffee|cup|still\s+there|real\s+friend|show(?:s|ed)?\s+up|koffie|kopje|echte\s+vriend|die\s+blijft)\b/i;
const CAFE_CALM_RE = /\b(grateful|appreciate|value|true\s+friend|support|listen(?:s|ing)?|talk\s+calmly|dankbaar|waardeer|luisteren|steun|echte\s+connectie)\b/i;
const WINDOW_REFLECT_RE = /\b(midnight|all\s+night|remember|think(?:s|ing)?|overthink|reflect|wonder|why\??|realize|put\s+the\s+phone\s+down|nacht|raam|maan|pieker|beseffen|nadenken)\b/i;
const STREET_PEACE_RE = /\b(calm|peace|self-?respect|boundary|boundaries|upper\s+hand|confidence|confident|walk\s+away\s+calm|let\s+them\s+go|move\s+on|rust|kalm|zelfrespect|grens|loslaten|vrede|sterk)\b/i;

export interface PickUnspokenSceneInput {
  sceneImageId?: string;
  sceneImageUrl?: string;
  say?: string;
  poses?: string[];
  emotions?: string[];
  scenicAction?: string;
  roomSetting?: RoomSetting | string;
  contrastTone?: ContrastTone | string;
  lighting?: SceneLighting | string;
  beatIndex?: number;
  totalBeats?: number;
  prevSceneId?: UnspokenSceneId | null;
}

export interface ResolvedUnspokenVisual {
  sceneId: UnspokenSceneId | 'custom';
  url: string;
}

export function isValidCustomImageUrl(url: string | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:')
  );
}

/**
 * Picks the exact 9:16 noir illustrated comic panel matching a beat's meaning, emotion,
 * setting, and arc position so consecutive beats never repeat the same static image.
 */
export function pickUnspokenSceneForBeat(input: PickUnspokenSceneInput): ResolvedUnspokenVisual {
  if (isValidCustomImageUrl(input.sceneImageUrl)) {
    const matched = UNSPOKEN_SCENE_LIBRARY.find((e) => e.url === input.sceneImageUrl!.trim());
    return {
      sceneId: matched ? matched.id : 'custom',
      url: input.sceneImageUrl.trim(),
    };
  }

  if (input.sceneImageId && UNSPOKEN_SCENE_MAP[input.sceneImageId]) {
    const entry = UNSPOKEN_SCENE_MAP[input.sceneImageId];
    return { sceneId: entry.id, url: entry.url };
  }

  const say = String(input.say || '');
  const poses = input.poses ?? [];
  const emotions = input.emotions ?? [];
  const scenic = String(input.scenicAction || 'none');
  const room = String(input.roomSetting || 'none');
  const tone = String(input.contrastTone || 'none');
  const idx = input.beatIndex ?? 0;
  const total = Math.max(1, input.totalBeats ?? 1);
  const prev = input.prevSceneId ?? null;

  const choose = (candidates: UnspokenSceneId[]): ResolvedUnspokenVisual => {
    const picked = candidates.find((id) => id !== prev) ?? candidates[0];
    return { sceneId: picked, url: UNSPOKEN_SCENE_MAP[picked].url };
  };

  // Strong semantic & emotional matching mirroring the reference video storyboard
  if (BED_COMFORT_RE.test(say) && idx >= Math.floor(total * 0.55)) {
    return choose(idx >= total - 2 ? ['bed_comfort', 'cafe_calm', 'window_reflect'] : ['bed_comfort', 'cafe_coffee']);
  }
  if (CAFE_COFFEE_RE.test(say)) {
    return choose(emotions.includes('happy') || tone === 'right' ? ['cafe_calm', 'cafe_coffee'] : ['cafe_coffee', 'cafe_calm']);
  }
  if (STREET_CHASING_RE.test(say)) {
    return choose(['street_chasing', 'alley_regret']);
  }
  if (ALLEY_RE.test(say)) {
    return choose(['alley_regret', 'street_chasing', 'window_reflect']);
  }
  if (GATE_LEAVING_RE.test(say)) {
    return choose(['gate_leaving', 'alley_regret']);
  }
  if (GATE_WELCOME_RE.test(say)) {
    return choose(['gate_welcome', 'cafe_patio']);
  }
  if (CAFE_PATIO_RE.test(say) || scenic === 'table_group') {
    return choose(['cafe_patio', 'gate_welcome']);
  }
  if (DINING_RE.test(say)) {
    return choose(['dining_ignored', 'couch_tense']);
  }
  if (BED_LYING_RE.test(say)) {
    return choose(['bed_lying', 'window_reflect', 'couch_tense']);
  }
  if (BED_PHONE_RE.test(say)) {
    return choose(['bed_phone', 'couch_happy']);
  }
  if (COUCH_TENSE_RE.test(say)) {
    return choose(['couch_tense', 'bed_lying', 'dining_ignored']);
  }
  if (CAFE_CALM_RE.test(say)) {
    return choose(['cafe_calm', 'street_peace', 'bed_comfort']);
  }
  if (WINDOW_REFLECT_RE.test(say) || scenic === 'clock_giant') {
    return choose(['window_reflect', 'bed_lying', 'couch_tense']);
  }
  if (STREET_PEACE_RE.test(say)) {
    return choose(['street_peace', 'window_reflect', 'cafe_calm']);
  }
  if (COUCH_HAPPY_RE.test(say) || scenic === 'phone_glow' || poses.includes('scroll_phone')) {
    return choose(tone === 'wrong' || emotions.includes('anxious') || emotions.includes('angry')
      ? ['couch_tense', 'dining_ignored', 'bed_lying']
      : idx === 0
        ? ['couch_happy', 'bed_phone']
        : ['bed_phone', 'couch_happy']);
  }

  // Room/pose/emotion fallback hints
  if (room === 'dining_room') return choose(['dining_ignored', 'couch_tense']);
  if (room === 'courtyard_gate' || poses.includes('door_slam')) return choose(['gate_leaving', 'gate_welcome']);
  if (room === 'cafe_patio') return choose(['cafe_patio', 'cafe_calm']);
  if (room === 'street_cafe') return choose(['cafe_coffee', 'cafe_calm']);
  if (room === 'night_alley') return choose(['alley_regret', 'street_chasing']);
  if (room === 'bedroom_night' || poses.includes('sit_think')) return choose(['window_reflect', 'bed_lying', 'bed_comfort']);
  if (room === 'living_room_couch') return choose(['couch_happy', 'couch_tense']);

  if (poses.includes('walk_away') || poses.includes('turn_away')) return choose(['gate_leaving', 'street_chasing', 'alley_regret']);
  if (poses.includes('hug') || poses.includes('kiss')) return choose(['bed_comfort', 'cafe_calm']);
  if (poses.includes('argue') || poses.includes('shout')) return choose(['dining_ignored', 'street_chasing']);
  if (poses.includes('slump_sad') || emotions.includes('sad')) return choose(['bed_comfort', 'cafe_coffee', 'bed_lying']);
  if (emotions.includes('happy') || tone === 'right') return choose(['street_peace', 'cafe_calm', 'cafe_patio']);
  if (tone === 'wrong' || emotions.includes('angry') || emotions.includes('anxious')) {
    return choose(['couch_tense', 'dining_ignored', 'street_chasing']);
  }

  // Hook & closing anchors
  if (idx === 0) return { sceneId: 'couch_happy', url: UNSPOKEN_SCENE_MAP.couch_happy.url };
  if (idx === total - 1 && total >= 3) {
    return choose(['bed_comfort', 'street_peace', 'window_reflect']);
  }

  const cycleId = DEFAULT_STORY_ARC_CYCLE[idx % DEFAULT_STORY_ARC_CYCLE.length];
  if (cycleId === prev) {
    const nextId = DEFAULT_STORY_ARC_CYCLE[(idx + 1) % DEFAULT_STORY_ARC_CYCLE.length];
    return { sceneId: nextId, url: UNSPOKEN_SCENE_MAP[nextId].url };
  }
  return { sceneId: cycleId, url: UNSPOKEN_SCENE_MAP[cycleId].url };
}
