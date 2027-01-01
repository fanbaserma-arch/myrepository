import { ContrastTone, RoomSetting, SceneLighting } from './types';

export type NoirRoomId =
  | 'living_room_couch'
  | 'bedroom_night'
  | 'courtyard_gate'
  | 'dining_room'
  | 'cafe_patio'
  | 'night_alley'
  | 'street_cafe';

export const NOIR_ROOM_IDS: readonly NoirRoomId[] = [
  'living_room_couch',
  'bedroom_night',
  'courtyard_gate',
  'dining_room',
  'cafe_patio',
  'night_alley',
  'street_cafe',
] as const;

export type DarkAccessoryId =
  | 'antique_desk'
  | 'grandfather_clock'
  | 'candle_books'
  | 'oak_mirror'
  | 'chess_pieces'
  | 'shadow_doorway'
  | 'teacup_table'
  | 'night_window';

export const DARK_ACCESSORY_IDS: readonly DarkAccessoryId[] = [
  'antique_desk',
  'grandfather_clock',
  'candle_books',
  'oak_mirror',
  'chess_pieces',
  'shadow_doorway',
  'teacup_table',
  'night_window',
] as const;

export const AMBER_CORE = '#FFF2B2';
export const AMBER_GOLD = '#FFB53D';
export const AMBER_WARM = '#F09A24';
export const AMBER_DEEP = '#6E3208';

export interface NoirLightAnchor {
  x: number;
  y: number;
  radius: number;
  intensity: number;
  color: string;
}

export interface NoirRoomMeta {
  id: NoirRoomId;
  lightAnchors: NoirLightAnchor[];
  dominantSide: 'left' | 'right' | 'center';
}

const LIVING_ROOM_RE = /\b(scroll|scrolling|couch|sofa|living\s*room|phone|notification|instagram|facebook|tiktok|app|whatsapp|text(?:ing|ed)?|dm|message|bericht|telefoon|bank|woonkamer|scherm)\b/i;
const BEDROOM_RE = /\b(bed|bedroom|sleep|night|alone|midnight|pillow|blanket|window|moon|unfollow|quiet|overthink|slaapkamer|nacht|alleen|raam|maan|pieker|starend)\b/i;
const COURTYARD_RE = /\b(gate|door|leave|leaving|enter|coming\s+in|arriving|walk\s+out|step\s+out|home|house|poort|deur|binnen|weggaan|vertrek|huis|mensen\s+die\s+gaan)\b/i;
const DINING_RE = /\b(dinner|dining|eat|plate|food|meal|kitchen|table|family|parent|mother|father|wife|husband|grant|ignored|eettafel|eten|bord|keuken|tafel|familie|moeder|vader|negeren)\b/i;
const CAFE_PATIO_RE = /\b(friends|group|party|crowd|laugh|bar|patio|terrace|celebrate|talk(?:ing)?\s+with|vrienden|groep|feest|lachen|terras|gezellig|publiek)\b/i;
const NIGHT_ALLEY_RE = /\b(chase|chasing|run|running|alley|street|walk\s+away|left\s+behind|regret|miss(?:ing)?|lose|losing|count(?:ing)?|achternajagen|rennen|straat|steeg|weglopen|spijt|missen|verliezen)\b/i;
const STREET_CAFE_RE = /\b(coffee|cup|stay|stayed|still\s+there|beside\s+you|support|listen|close\s+to|choose|koffie|kopje|blijft|blijven|naast\s+je|steun|luisteren|dichtbij)\b/i;

export const DESATURATE_TURN_RE = /\b(losing|lose\s+the\s+people|walked\s+away|left\s+behind|no\s+one\s+left|end\s+up\s+alone|stop\s+noticing|forget\s+who\s+stayed|verliezen|kwijtraken|helemaal\s+alleen|niemand\s+over)\b/i;

// Purposeful story-relevant accessory matchers (zero random decoration)
const ACC_CHESS_RE = /\b(chess|strategy|control|manipulat(?:e|ion|ing)|upper\s+hand|power|mind\s*games?|outsmart|leverage|dominate|win\s+any|trap|schaken|strategie|controle|manipulatie|macht|spel)\b/i;
const ACC_CLOCK_RE = /\b(clock|time|wait(?:ing)?|seconds?|pause|midnight|hour|patience|late|wasted|delay|timer|three\s+seconds|klok|tijd|wacht(?:en)?|seconden?|pauze|geduld|laat)\b/i;
const ACC_MIRROR_RE = /\b(mirror|reflect(?:ion)?|ego|mask|self-?respect|image|pretend|insecurity|insecurities|who\s+you\s+are|authentic|appearance|spiegel|zelfrespect|masker|imago|onzeker)\b/i;
const ACC_CANDLE_BOOKS_RE = /\b(book|truth|wisdom|lesson|study|memory|memories|quiet|overthink|journal|candle|read(?:ing)?|principle|boek|waarheid|wijsheid|les|stilte|piekeren|kaars|herinnering)\b/i;
const ACC_DESK_RE = /\b(desk|document|contract|promise|explain|excuse|letter|note|rules?|boundar(?:y|ies)|agreement|write|writing|work|office|bureau|document|belofte|uitleggen|smoes|grens|afspraak|schrijven)\b/i;
const ACC_DOOR_RE = /\b(door|gate|leave|leaving|walk\s+away|walk\s+out|enter|welcome|goodbye|exit|shut|boundary|deur|poort|weggaan|vertrekken|binnenkomen|afscheid|buitenzetten)\b/i;
const ACC_TEACUP_RE = /\b(coffee|tea|cup|friend|listen(?:ing)?|beside\s+you|support|stay(?:ed)?|warmth|conversation|koffie|thee|kopje|vriend|luisteren|steun|blijven|gesprek)\b/i;
const ACC_WINDOW_RE = /\b(window|moon|night|alone|sleep|bed|scroll(?:ing)?|phone|unfollow|couch|raam|maan|nacht|alleen|slapen|telefoon|bank)\b/i;

const NOIR_DEFAULT_CYCLE: readonly NoirRoomId[] = [
  'living_room_couch',
  'bedroom_night',
  'courtyard_gate',
  'dining_room',
  'cafe_patio',
  'night_alley',
  'street_cafe',
];

export interface PickNoirRoomInput {
  roomSetting?: RoomSetting | string;
  scenicAction?: string;
  poses?: string[];
  say?: string;
  beatIndex?: number;
  prevRoom?: NoirRoomId | null;
  totalBeats?: number;
}

export interface PickDarkAccessoriesInput {
  roomId: NoirRoomId;
  say?: string;
  prop?: string;
  scenicAction?: string;
  poses?: string[];
  contrastTone?: ContrastTone | string;
  beatIndex?: number;
}

/**
 * Pure deterministic selector assigning a contextually matched architectural noir room
 * while holding one coherent setting per story moment (switching only on explicit triggers or act boundaries).
 */
export function pickNoirRoomForBeat(input: PickNoirRoomInput): NoirRoomId {
  const explicit = String(input.roomSetting || 'none');
  if ((NOIR_ROOM_IDS as readonly string[]).includes(explicit)) {
    return explicit as NoirRoomId;
  }

  const scenic = String(input.scenicAction || 'none');
  const poses = input.poses || [];
  const say = String(input.say || '');
  const idx = input.beatIndex ?? 0;
  const totalBeats = input.totalBeats;

  let hardTrigger = false;
  let candidate: NoirRoomId | null = null;

  if (scenic === 'table_group') {
    candidate = 'cafe_patio';
    hardTrigger = true;
  } else if (scenic === 'trash_bin') {
    candidate = 'night_alley';
    hardTrigger = true;
  } else if (scenic === 'clock_giant') {
    candidate = 'bedroom_night';
    hardTrigger = true;
  } else if (scenic === 'phone_glow') {
    hardTrigger = true;
    if (BEDROOM_RE.test(say)) candidate = 'bedroom_night';
    else if (DINING_RE.test(say)) candidate = 'dining_room';
    else candidate = input.prevRoom === 'bedroom_night' ? 'bedroom_night' : 'living_room_couch';
  }

  if (candidate === null) {
    if (poses.includes('door_slam') || poses.includes('open_door')) {
      candidate = 'courtyard_gate';
      hardTrigger = true;
    } else if (poses.includes('scroll_phone')) {
      hardTrigger = true;
      if (/\b(couch|sofa|living\s*room|bank|woonkamer)\b/i.test(say)) candidate = 'living_room_couch';
      else candidate = BEDROOM_RE.test(say) ? 'bedroom_night' : 'living_room_couch';
    } else if (poses.includes('litter_trash')) {
      candidate = 'night_alley';
      hardTrigger = true;
    } else if (poses.includes('sit_think')) {
      candidate = STREET_CAFE_RE.test(say) ? 'street_cafe' : 'bedroom_night';
    } else if (poses.includes('walk_away')) {
      candidate = 'night_alley';
    } else if (poses.includes('hug') || poses.includes('kiss')) {
      candidate = 'bedroom_night';
    } else if (poses.includes('gossip_whisper')) {
      candidate = 'cafe_patio';
    } else if (poses.includes('argue') || poses.includes('shout')) {
      candidate = DINING_RE.test(say) ? 'dining_room' : 'night_alley';
    }
  }

  let hasKeyword = false;
  if (candidate === null) {
    if (STREET_CAFE_RE.test(say)) {
      candidate = 'street_cafe';
      hasKeyword = true;
    } else if (DINING_RE.test(say)) {
      candidate = 'dining_room';
      hasKeyword = true;
    } else if (COURTYARD_RE.test(say)) {
      candidate = 'courtyard_gate';
      hasKeyword = true;
    } else if (CAFE_PATIO_RE.test(say)) {
      candidate = 'cafe_patio';
      hasKeyword = true;
    } else if (NIGHT_ALLEY_RE.test(say)) {
      candidate = 'night_alley';
      hasKeyword = true;
    } else if (BEDROOM_RE.test(say)) {
      candidate = 'bedroom_night';
      hasKeyword = true;
    } else if (LIVING_ROOM_RE.test(say)) {
      candidate = 'living_room_couch';
      hasKeyword = true;
    }
  }

  if (typeof totalBeats === 'number' && totalBeats > 0 && input.prevRoom && idx > 0) {
    if (hardTrigger && candidate) return candidate;
    const actShift1 = Math.max(2, Math.floor(totalBeats / 3));
    const actShift2 = Math.max(actShift1 + 2, Math.floor((totalBeats * 2) / 3));
    const isActBoundary =
      idx === actShift1 || idx === actShift2 || (totalBeats >= 5 && idx === totalBeats - 1);
    if (isActBoundary && hasKeyword && candidate) {
      return candidate;
    }
    return input.prevRoom;
  }

  if (candidate !== null) return candidate;

  let chosen = NOIR_DEFAULT_CYCLE[idx % NOIR_DEFAULT_CYCLE.length];
  if (input.prevRoom && chosen === input.prevRoom) {
    chosen = NOIR_DEFAULT_CYCLE[(idx + 1) % NOIR_DEFAULT_CYCLE.length];
  }
  return chosen;
}

const ROOM_DEFAULT_ACCESSORY: Record<NoirRoomId, DarkAccessoryId> = {
  living_room_couch: 'night_window',
  bedroom_night: 'candle_books',
  courtyard_gate: 'shadow_doorway',
  dining_room: 'candle_books',
  cafe_patio: 'teacup_table',
  night_alley: 'grandfather_clock',
  street_cafe: 'teacup_table',
};

/**
 * Selects 1–2 purposeful, narrative-relevant accessories so every object in the dark
 * environment serves the specific story rather than acting as random decoration.
 */
export function pickDarkStoryAccessories(input: PickDarkAccessoriesInput): DarkAccessoryId[] {
  const say = String(input.say || '');
  const prop = String(input.prop || 'none');
  const scenic = String(input.scenicAction || 'none');
  const poses = input.poses || [];

  const picked: DarkAccessoryId[] = [];
  const add = (id: DarkAccessoryId) => {
    if (!picked.includes(id) && picked.length < 2) {
      picked.push(id);
    }
  };

  if (ACC_CHESS_RE.test(say) || poses.includes('pull_strings') || scenic === 'puppet_strings' || prop === 'crown') {
    add('chess_pieces');
  }
  if (
    ACC_CLOCK_RE.test(say) ||
    scenic === 'clock_giant' ||
    prop === 'clock' ||
    prop === 'hourglass' ||
    poses.includes('check_watch')
  ) {
    add('grandfather_clock');
  }
  if (ACC_MIRROR_RE.test(say) || poses.includes('wear_mask') || prop === 'mask') {
    add('oak_mirror');
  }
  if (ACC_CANDLE_BOOKS_RE.test(say) || prop === 'brain' || prop === 'lightbulb' || poses.includes('sit_think')) {
    add('candle_books');
  }
  if (ACC_DESK_RE.test(say) || prop === 'key' || prop === 'shield') {
    add('antique_desk');
  }
  if (
    ACC_DOOR_RE.test(say) ||
    poses.includes('door_slam') ||
    poses.includes('open_door') ||
    poses.includes('walk_away') ||
    prop === 'door'
  ) {
    add('shadow_doorway');
  }
  if (ACC_TEACUP_RE.test(say) || scenic === 'table_group' || poses.includes('hug')) {
    add('teacup_table');
  }
  if (ACC_WINDOW_RE.test(say) || prop === 'moon' || scenic === 'phone_glow' || poses.includes('scroll_phone')) {
    add('night_window');
  }

  if (picked.length === 0) {
    add(ROOM_DEFAULT_ACCESSORY[input.roomId]);
  }

  return picked;
}

export function shouldDesaturateBeat(
  say: string,
  contrastTone?: ContrastTone | string,
  beatIndex?: number,
  totalBeats?: number,
): boolean {
  const isLateTurningPoint =
    typeof beatIndex === 'number' &&
    typeof totalBeats === 'number' &&
    totalBeats >= 5 &&
    beatIndex >= totalBeats - 3 &&
    beatIndex <= totalBeats - 2;
  if (isLateTurningPoint && (contrastTone === 'wrong' || DESATURATE_TURN_RE.test(say))) {
    return true;
  }
  return false;
}

function isWarmColorAllowed(lighting: SceneLighting | string | undefined, isDevil: boolean): boolean {
  if (isDevil || lighting === 'horror') return false;
  return true;
}

/**
 * Returns selective light source anchors for grounded contact shadows & warm golden rim highlights
 * matching the dark cinematic environment.
 */
export function getNoirRoomMeta(
  roomId: NoirRoomId,
  width: number,
  height: number,
  floorY: number,
  accentHex = AMBER_GOLD,
): NoirRoomMeta {
  const isVert = height > width;
  switch (roomId) {
    case 'living_room_couch':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.16, y: floorY - (isVert ? 380 : 280), radius: width * 0.19, intensity: 0.32, color: accentHex },
        ],
      };
    case 'bedroom_night':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.15, y: floorY - (isVert ? 270 : 210), radius: width * 0.18, intensity: 0.30, color: accentHex },
          { x: width * 0.84, y: floorY - (isVert ? 540 : 370), radius: width * 0.15, intensity: 0.18, color: accentHex },
        ],
      };
    case 'courtyard_gate':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.18, y: floorY - (isVert ? 420 : 300), radius: width * 0.20, intensity: 0.30, color: accentHex },
          { x: width * 0.50, y: floorY - (isVert ? 320 : 220), radius: width * 0.15, intensity: 0.20, color: accentHex },
        ],
      };
    case 'dining_room':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.82, y: floorY - (isVert ? 380 : 270), radius: width * 0.19, intensity: 0.30, color: accentHex },
        ],
      };
    case 'cafe_patio':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.83, y: floorY - (isVert ? 300 : 220), radius: width * 0.18, intensity: 0.28, color: accentHex },
          { x: width * 0.18, y: floorY - (isVert ? 460 : 310), radius: width * 0.15, intensity: 0.18, color: accentHex },
        ],
      };
    case 'night_alley':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.83, y: floorY - (isVert ? 440 : 310), radius: width * 0.19, intensity: 0.30, color: accentHex },
        ],
      };
    case 'street_cafe':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.17, y: floorY - (isVert ? 270 : 200), radius: width * 0.18, intensity: 0.30, color: accentHex },
        ],
      };
  }
}

// ---------- Canvas2D Drawing Primitives ----------

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 255,
    parseInt(clean.slice(2, 4), 16) || 181,
    parseInt(clean.slice(4, 6), 16) || 61,
  ];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function line(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  stroke = 'rgba(255,255,255,0.28)',
  w = 2,
): void {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawAmberGlow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  alpha: number,
  warmColor: string,
  desaturated: boolean,
): void {
  const cMid = desaturated ? '#C6C6D0' : warmColor;
  const cOuter = desaturated ? '#4A4A54' : AMBER_DEEP;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  grad.addColorStop(0, rgba(desaturated ? '#EFEFF4' : AMBER_CORE, Math.min(1, alpha * 0.68)));
  grad.addColorStop(0.28, rgba(cMid, alpha * 0.34));
  grad.addColorStop(0.62, rgba(cOuter, alpha * 0.11));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawFloorPool(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
  warmColor: string,
  desat: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / Math.max(1, rx));
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  grad.addColorStop(0, rgba(desat ? '#D6D6DF' : warmColor, alpha));
  grad.addColorStop(0.45, rgba(desat ? '#60606A' : AMBER_DEEP, alpha * 0.42));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ---------- Layer 1: Predominantly Black Atmospheric Background ----------

function drawDarkBaseBackdrop(
  ctx: CanvasRenderingContext2D,
  roomId: NoirRoomId,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;

  // Pitch black canvas base
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  // Subtle charcoal atmospheric depth in middle/lower horizon (top title zone stays pitch dark)
  const atmos = ctx.createRadialGradient(
    w * 0.5,
    floorY - (isV ? 250 : 170) * s,
    40 * s,
    w * 0.5,
    floorY - (isV ? 180 : 120) * s,
    w * (isV ? 0.85 : 0.62),
  );
  atmos.addColorStop(0, desat ? 'rgba(28, 28, 34, 0.42)' : 'rgba(20, 15, 10, 0.48)');
  atmos.addColorStop(0.55, 'rgba(8, 8, 12, 0.24)');
  atmos.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, w, h);

  // Faint floor shadow grounding strip (zero busy grid lines)
  const floorShadow = ctx.createLinearGradient(0, floorY - 40 * s, 0, floorY + 130 * s);
  floorShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
  floorShadow.addColorStop(0.32, desat ? 'rgba(255,255,255,0.045)' : rgba(warmColor, 0.055));
  floorShadow.addColorStop(0.6, 'rgba(6, 6, 9, 0.65)');
  floorShadow.addColorStop(1, 'rgba(0, 0, 0, 0.96)');
  ctx.fillStyle = floorShadow;
  ctx.fillRect(0, floorY - 40 * s, w, 170 * s);

  // Subtle central stage floor spotlight pool so yellow/white characters stand out cleanly
  drawFloorPool(
    ctx,
    w * 0.5,
    floorY + 10 * s,
    w * (isV ? 0.40 : 0.30),
    (isV ? 68 : 54) * s,
    desat ? 0.14 : 0.20,
    warmColor,
    desat,
  );

  // Restrained distant depth cue per environment (blurred bokeh/slit fading into black)
  if (roomId === 'night_alley' || roomId === 'courtyard_gate') {
    const slitX = roomId === 'night_alley' ? w * 0.78 : w * 0.22;
    drawAmberGlow(ctx, slitX, floorY - (isV ? 420 : 280) * s, 145 * s, desat ? 0.06 : 0.14, warmColor, desat);
  } else if (roomId === 'cafe_patio' || roomId === 'street_cafe') {
    drawAmberGlow(ctx, w * 0.20, floorY - (isV ? 480 : 310) * s, 56 * s, desat ? 0.05 : 0.12, warmColor, desat);
    drawAmberGlow(ctx, w * 0.80, floorY - (isV ? 520 : 340) * s, 44 * s, desat ? 0.04 : 0.10, warmColor, desat);
  }
}

// ---------- Layer 2: Purposeful Story-Relevant Accessories ----------

function drawAntiqueDesk(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const dir = side === 'left' ? 1 : -1;
  const edgeX = side === 'left' ? -8 * s : w + 8 * s;
  const innerX = side === 'left' ? w * (isV ? 0.26 : 0.22) : w * (isV ? 0.74 : 0.78);
  const deskY = floorY - 122 * s;
  const topW = Math.abs(innerX - edgeX);
  const leftX = Math.min(edgeX, innerX);

  ctx.save();
  // Selective warm banker's lamp glow over parchment
  const lampX = innerX - dir * 68 * s;
  const lampTopY = deskY - 98 * s;
  drawAmberGlow(ctx, lampX, lampTopY + 34 * s, 128 * s, desat ? 0.10 : 0.30, warmColor, desat);

  // Dark antique desk silhouette disappearing into outer shadow
  const deskGrad = ctx.createLinearGradient(innerX, deskY, edgeX, deskY);
  deskGrad.addColorStop(0, '#0C0B10');
  deskGrad.addColorStop(1, '#020203');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(leftX, deskY, topW, 134 * s);

  // Selective golden rim highlight on top & inner leg edge facing light
  const rimCol = desat ? 'rgba(220,220,230,0.30)' : rgba(AMBER_GOLD, 0.42);
  line(ctx, leftX, deskY, leftX + topW, deskY, rimCol, 2 * s);
  line(ctx, innerX - dir * 16 * s, deskY + 12 * s, innerX - dir * 16 * s, floorY + 12 * s, 'rgba(255,255,255,0.16)', 4 * s);

  // Parchment document & pen resting cleanly in lamp light
  const docX = lampX - dir * 32 * s;
  ctx.fillStyle = desat ? 'rgba(180,180,190,0.22)' : 'rgba(255,240,200,0.24)';
  ctx.strokeStyle = desat ? 'rgba(230,230,240,0.32)' : rgba(AMBER_CORE, 0.45);
  ctx.lineWidth = 1.1 * s;
  ctx.beginPath();
  ctx.moveTo(docX - 26 * s, deskY - 2 * s);
  ctx.lineTo(docX + 28 * s, deskY - 2 * s);
  ctx.lineTo(docX + 36 * s, deskY - 11 * s);
  ctx.lineTo(docX - 18 * s, deskY - 11 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Slender brass banker's lamp stem & hood
  line(ctx, lampX, deskY, lampX, lampTopY + 26 * s, 'rgba(255,255,255,0.26)', 2.4 * s);
  ctx.fillStyle = desat ? '#B8B8C2' : '#D98E2B';
  ctx.strokeStyle = desat ? 'rgba(255,255,255,0.38)' : rgba(AMBER_CORE, 0.55);
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.ellipse(lampX, lampTopY + 18 * s, 26 * s, 11 * s, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawGrandfatherClock(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cx = side === 'left' ? w * (isV ? 0.13 : 0.11) : w * (isV ? 0.87 : 0.89);
  const clockH = (isV ? 470 : 350) * s;
  const clockW = 92 * s;
  const topY = floorY - clockH;

  ctx.save();
  // Selective warm halo around clock face
  const dialY = topY + 62 * s;
  drawAmberGlow(ctx, cx, dialY, 108 * s, desat ? 0.10 : 0.28, warmColor, desat);

  // Dark carved oak silhouette body
  ctx.fillStyle = '#060609';
  ctx.strokeStyle = desat ? 'rgba(220,220,230,0.24)' : rgba(warmColor, 0.34);
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.roundRect(cx - clockW * 0.5, topY + 18 * s, clockW, clockH - 12 * s, [24 * s, 24 * s, 4 * s, 4 * s]);
  ctx.fill();
  ctx.stroke();

  // Glass pendulum window recess
  ctx.fillStyle = '#020204';
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.1 * s;
  ctx.fillRect(cx - 22 * s, dialY + 52 * s, 44 * s, clockH - 160 * s);
  ctx.strokeRect(cx - 22 * s, dialY + 52 * s, 44 * s, clockH - 160 * s);

  // Luminous subtle clock dial
  ctx.fillStyle = '#0D0C10';
  ctx.strokeStyle = desat ? 'rgba(235,235,245,0.52)' : rgba(AMBER_CORE, 0.68);
  ctx.lineWidth = 1.8 * s;
  ctx.beginPath();
  ctx.arc(cx, dialY, 31 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Clock hands (11:55 dramatic stillness)
  const handCol = desat ? '#E5E5EE' : AMBER_CORE;
  line(ctx, cx, dialY, cx - 10 * s, dialY - 14 * s, handCol, 2 * s);
  line(ctx, cx, dialY, cx + 16 * s, dialY - 6 * s, handCol, 1.6 * s);
  ctx.restore();
}

function drawCandleAndBooks(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cx = side === 'left' ? w * (isV ? 0.14 : 0.12) : w * (isV ? 0.86 : 0.88);
  const standTopY = floorY - 118 * s;

  ctx.save();
  // Dark narrow bedside/pedestal table
  ctx.fillStyle = '#060609';
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.3 * s;
  ctx.fillRect(cx - 52 * s, standTopY, 104 * s, 124 * s);
  ctx.strokeRect(cx - 52 * s, standTopY, 104 * s, 124 * s);

  // Stacked antique books with warm rim highlight
  const books = [
    { bw: 76 * s, bh: 15 * s, offX: -2 * s, y: standTopY - 15 * s },
    { bw: 66 * s, bh: 14 * s, offX: 3 * s, y: standTopY - 29 * s },
    { bw: 56 * s, bh: 13 * s, offX: -1 * s, y: standTopY - 42 * s },
  ];
  for (const b of books) {
    ctx.fillStyle = '#0B0A0F';
    ctx.strokeStyle = desat ? 'rgba(220,220,230,0.28)' : rgba(warmColor, 0.36);
    ctx.lineWidth = 1.2 * s;
    ctx.fillRect(cx - b.bw * 0.5 + b.offX, b.y, b.bw, b.bh);
    ctx.strokeRect(cx - b.bw * 0.5 + b.offX, b.y, b.bw, b.bh);
  }

  // Brass holder + tallow candle
  const candleBaseY = standTopY - 42 * s;
  const flameY = candleBaseY - 44 * s;
  drawAmberGlow(ctx, cx, flameY, 118 * s, desat ? 0.12 : 0.34, warmColor, desat);

  ctx.fillStyle = '#18161C';
  ctx.strokeStyle = desat ? 'rgba(230,230,240,0.40)' : rgba(AMBER_GOLD, 0.55);
  ctx.lineWidth = 1.3 * s;
  ctx.fillRect(cx - 7 * s, candleBaseY - 34 * s, 14 * s, 34 * s);
  ctx.strokeRect(cx - 7 * s, candleBaseY - 34 * s, 14 * s, 34 * s);

  // Subtle static base flame (live breathing pulse added in foreground atmosphere pass)
  ctx.fillStyle = desat ? '#EAEAF2' : AMBER_CORE;
  ctx.beginPath();
  ctx.ellipse(cx, flameY + 2 * s, 4.2 * s, 7.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawOakMirror(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cx = side === 'left' ? w * (isV ? 0.13 : 0.11) : w * (isV ? 0.87 : 0.89);
  const mh = (isV ? 390 : 295) * s;
  const mw = 104 * s;
  const topY = floorY - mh - 14 * s;

  ctx.save();
  drawAmberGlow(ctx, cx, topY + mh * 0.38, 125 * s, desat ? 0.08 : 0.22, warmColor, desat);

  // Standing frame legs
  line(ctx, cx - mw * 0.42, topY + mh - 20 * s, cx - mw * 0.52, floorY + 8 * s, 'rgba(255,255,255,0.20)', 3 * s);
  line(ctx, cx + mw * 0.42, topY + mh - 20 * s, cx + mw * 0.52, floorY + 8 * s, 'rgba(255,255,255,0.20)', 3 * s);

  // Dark arched oak mirror frame
  ctx.fillStyle = '#040509';
  ctx.strokeStyle = desat ? 'rgba(225,225,235,0.34)' : rgba(warmColor, 0.45);
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.roundRect(cx - mw * 0.5, topY, mw, mh - 16 * s, [mw * 0.5, mw * 0.5, 6 * s, 6 * s]);
  ctx.fill();
  ctx.stroke();

  // Faint diagonal specular glass gleam
  const gleam = ctx.createLinearGradient(cx - mw * 0.3, topY + 40 * s, cx + mw * 0.3, topY + mh * 0.72);
  gleam.addColorStop(0, 'rgba(0,0,0,0)');
  gleam.addColorStop(0.5, desat ? 'rgba(255,255,255,0.08)' : rgba(AMBER_CORE, 0.11));
  gleam.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gleam;
  ctx.beginPath();
  ctx.roundRect(cx - mw * 0.4, topY + 12 * s, mw * 0.8, mh - 40 * s, [mw * 0.4, mw * 0.4, 4 * s, 4 * s]);
  ctx.fill();
  ctx.restore();
}

function drawChessPieces(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cx = side === 'left' ? w * (isV ? 0.14 : 0.12) : w * (isV ? 0.86 : 0.88);
  const boardY = floorY - 102 * s;

  ctx.save();
  drawAmberGlow(ctx, cx, boardY - 40 * s, 136 * s, desat ? 0.12 : 0.34, warmColor, desat);

  // Dark pedestal / chess table slab emerging from darkness
  ctx.fillStyle = '#09090D';
  ctx.strokeStyle = desat ? 'rgba(220,220,230,0.24)' : rgba(warmColor, 0.30);
  ctx.lineWidth = 1.5 * s;
  ctx.fillRect(cx - 13 * s, boardY + 10 * s, 26 * s, 100 * s);
  ctx.strokeRect(cx - 13 * s, boardY + 10 * s, 26 * s, 100 * s);
  ctx.beginPath();
  ctx.moveTo(cx - 78 * s, boardY + 10 * s);
  ctx.lineTo(cx + 78 * s, boardY + 10 * s);
  ctx.lineTo(cx + 62 * s, boardY - 6 * s);
  ctx.lineTo(cx - 62 * s, boardY - 6 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const drawPiece = (px: number, ph: number, isKing: boolean) => {
    const base = boardY - 4 * s;
    ctx.fillStyle = '#121018';
    ctx.strokeStyle = desat ? 'rgba(235,235,245,0.58)' : rgba(AMBER_GOLD, 0.78);
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.moveTo(px - 11.5 * s, base);
    ctx.lineTo(px + 11.5 * s, base);
    ctx.lineTo(px + 5.5 * s, base - ph * 0.72);
    ctx.lineTo(px - 5.5 * s, base - ph * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, base - ph * 0.80, (isKing ? 9 : 6.8) * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (isKing) {
      line(ctx, px, base - ph - 5 * s, px, base - ph + 9 * s, desat ? '#EAEAF2' : AMBER_CORE, 2.0 * s);
      line(ctx, px - 5.5 * s, base - ph + 1 * s, px + 5.5 * s, base - ph + 1 * s, desat ? '#EAEAF2' : AMBER_CORE, 2.0 * s);
    }
  };

  drawPiece(cx - 26 * s, 60 * s, true);
  drawPiece(cx + 12 * s, 44 * s, false);
  drawPiece(cx + 40 * s, 34 * s, false);
  ctx.restore();
}

function drawShadowDoorway(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const dir = side === 'left' ? 1 : -1;
  const frameOuterX = side === 'left' ? w * 0.04 : w * 0.96;
  const doorW = (isV ? 156 : 138) * s;
  const doorH = (isV ? 470 : 350) * s;
  const topY = floorY - doorH;
  const x0 = Math.min(frameOuterX, frameOuterX + dir * doorW);

  ctx.save();
  // Warm golden doorway light spill diagonally onto dark floor
  const spill = ctx.createLinearGradient(x0 + doorW * 0.5, topY + doorH * 0.4, x0 + doorW * 0.5 + dir * 210 * s, floorY + 75 * s);
  spill.addColorStop(0, desat ? 'rgba(220,220,232,0.22)' : rgba(warmColor, 0.28));
  spill.addColorStop(0.65, desat ? 'rgba(130,130,145,0.08)' : rgba(AMBER_DEEP, 0.12));
  spill.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spill;
  ctx.beginPath();
  ctx.moveTo(frameOuterX + dir * doorW * 0.65, topY);
  ctx.lineTo(frameOuterX + dir * doorW, topY);
  ctx.lineTo(frameOuterX + dir * (doorW + 170 * s), floorY + 75 * s);
  ctx.lineTo(frameOuterX + dir * 28 * s, floorY + 28 * s);
  ctx.closePath();
  ctx.fill();

  // Door frame silhouette
  ctx.strokeStyle = desat ? 'rgba(220,220,230,0.34)' : rgba(AMBER_GOLD, 0.46);
  ctx.lineWidth = 2 * s;
  ctx.strokeRect(x0, topY, doorW, doorH);

  // Half-open dark door panel inside frame
  ctx.fillStyle = '#050508';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(frameOuterX, topY);
  ctx.lineTo(frameOuterX + dir * doorW * 0.65, topY + 22 * s);
  ctx.lineTo(frameOuterX + dir * doorW * 0.65, floorY - 12 * s);
  ctx.lineTo(frameOuterX, floorY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawTeacupTable(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cx = side === 'left' ? w * (isV ? 0.15 : 0.13) : w * (isV ? 0.85 : 0.87);
  const tbY = floorY - 108 * s;

  ctx.save();
  drawAmberGlow(ctx, cx, tbY - 22 * s, 118 * s, desat ? 0.10 : 0.28, warmColor, desat);

  // Slender dark bistro table
  line(ctx, cx, tbY + 6 * s, cx, floorY + 8 * s, 'rgba(255,255,255,0.20)', 4 * s);
  line(ctx, cx - 32 * s, floorY + 8 * s, cx + 32 * s, floorY + 8 * s, 'rgba(255,255,255,0.18)', 3 * s);
  ctx.fillStyle = '#07070A';
  ctx.strokeStyle = desat ? 'rgba(220,220,230,0.32)' : rgba(warmColor, 0.42);
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.ellipse(cx, tbY, 64 * s, 13 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm porcelain teacup silhouette
  ctx.fillStyle = '#121016';
  ctx.strokeStyle = desat ? 'rgba(240,240,248,0.52)' : rgba(AMBER_CORE, 0.68);
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.roundRect(cx - 12 * s, tbY - 22 * s, 24 * s, 20 * s, [2 * s, 2 * s, 8 * s, 8 * s]);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 13 * s, tbY - 12 * s, 6 * s, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.stroke();
  ctx.restore();
}

function drawNightWindow(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const winW = (isV ? 132 : 122) * s;
  const winH = (isV ? 290 : 220) * s;
  const winX = side === 'left' ? w * 0.05 : w * 0.95 - winW;
  // Positioned cleanly below centered top title zone
  const winY = floorY - (isV ? 600 : 410) * s;

  ctx.save();
  drawAmberGlow(ctx, winX + winW * 0.5, winY + winH * 0.45, 135 * s, desat ? 0.07 : 0.16, warmColor, desat);

  // Subtle recessed dark window glass with crescent moon
  ctx.fillStyle = '#03050C';
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.6 * s;
  ctx.fillRect(winX, winY, winW, winH);
  ctx.strokeRect(winX, winY, winW, winH);

  // Faint crescent moon in corner of pane
  const mx = winX + winW * 0.68;
  const my = winY + winH * 0.24;
  ctx.fillStyle = 'rgba(235, 238, 248, 0.72)';
  ctx.beginPath();
  ctx.arc(mx, my, 12 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#03050C';
  ctx.beginPath();
  ctx.arc(mx + 5 * s, my - 2 * s, 10.5 * s, 0, Math.PI * 2);
  ctx.fill();

  // Window mullions
  line(ctx, winX + winW * 0.5, winY, winX + winW * 0.5, winY + winH, 'rgba(255,255,255,0.16)', 1.2 * s);
  line(ctx, winX, winY + winH * 0.52, winX + winW, winY + winH * 0.52, 'rgba(255,255,255,0.16)', 1.2 * s);

  // Soft oblique light beam spilling downward from window onto dark stage
  const beam = ctx.createLinearGradient(winX + winW * 0.5, winY + winH, winX + winW * 0.5 + (side === 'left' ? 170 : -170) * s, floorY + 20 * s);
  beam.addColorStop(0, desat ? 'rgba(210,215,230,0.09)' : rgba(warmColor, 0.11));
  beam.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(winX, winY + winH);
  ctx.lineTo(winX + winW, winY + winH);
  ctx.lineTo(winX + winW + (side === 'left' ? 190 : -40) * s, floorY + 20 * s);
  ctx.lineTo(winX + (side === 'left' ? 30 : -190) * s, floorY + 20 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawAccessoryById(
  ctx: CanvasRenderingContext2D,
  id: DarkAccessoryId,
  side: 'left' | 'right',
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  switch (id) {
    case 'antique_desk':
      drawAntiqueDesk(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'grandfather_clock':
      drawGrandfatherClock(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'candle_books':
      drawCandleAndBooks(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'oak_mirror':
      drawOakMirror(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'chess_pieces':
      drawChessPieces(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'shadow_doorway':
      drawShadowDoorway(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'teacup_table':
      drawTeacupTable(ctx, side, w, h, floorY, warmColor, desat);
      break;
    case 'night_window':
      drawNightWindow(ctx, side, w, h, floorY, warmColor, desat);
      break;
  }
}

// ---------- Cached Offscreen Dark Environment Renderer ----------

const noirCache = new Map<string, HTMLCanvasElement>();

export function drawNoirBackgroundCached(
  ctx: CanvasRenderingContext2D,
  roomId: NoirRoomId,
  width: number,
  height: number,
  floorY: number,
  lighting: SceneLighting | undefined,
  isDevil: boolean,
  desaturated: boolean,
  accentHex = AMBER_GOLD,
  accessories?: DarkAccessoryId[],
): void {
  const warmAllowed = isWarmColorAllowed(lighting, isDevil);
  const effColor = warmAllowed ? accentHex : '#A855F7';
  const effDesat = desaturated || !warmAllowed;
  const resolvedAccessories = accessories && accessories.length > 0
    ? accessories.slice(0, 2)
    : [ROOM_DEFAULT_ACCESSORY[roomId]];
  const meta = getNoirRoomMeta(roomId, width, height, floorY, effColor);
  const primarySide: 'left' | 'right' = meta.dominantSide === 'right' ? 'right' : 'left';
  const secondarySide: 'left' | 'right' = primarySide === 'left' ? 'right' : 'left';

  const key = `${roomId}|${resolvedAccessories.join(',')}|${width}x${height}|${floorY}|${effColor}|${effDesat ? 1 : 0}`;
  let cached = noirCache.get(key);
  if (!cached) {
    if (noirCache.size > 32) {
      noirCache.clear();
    }
    cached = document.createElement('canvas');
    cached.width = width;
    cached.height = height;
    const cctx = cached.getContext('2d')!;
    drawDarkBaseBackdrop(cctx, roomId, width, height, floorY, effColor, effDesat);
    if (resolvedAccessories[0]) {
      drawAccessoryById(cctx, resolvedAccessories[0], primarySide, width, height, floorY, effColor, effDesat);
    }
    if (resolvedAccessories[1]) {
      drawAccessoryById(cctx, resolvedAccessories[1], secondarySide, width, height, floorY, effColor, effDesat);
    }
    noirCache.set(key, cached);
  }
  ctx.drawImage(cached, 0, 0);
}

// ---------- World-Locked Accessory Motion (runs inside background transform) ----------

export function drawNoirAccessoryMotion(
  ctx: CanvasRenderingContext2D,
  roomId: NoirRoomId,
  width: number,
  height: number,
  floorY: number,
  localFrame: number,
  desaturated: boolean,
  isDevil: boolean,
  accessories: DarkAccessoryId[],
  accentHex = AMBER_GOLD,
): void {
  const isV = height > width;
  const s = isV ? width / 1080 : height / 1080;
  const effColor = isDevil ? '#A855F7' : accentHex;
  const meta = getNoirRoomMeta(roomId, width, height, floorY, effColor);
  const primarySide: 'left' | 'right' = meta.dominantSide === 'right' ? 'right' : 'left';
  const secondarySide: 'left' | 'right' = primarySide === 'left' ? 'right' : 'left';
  const resolved = accessories.length > 0 ? accessories.slice(0, 2) : [ROOM_DEFAULT_ACCESSORY[roomId]];

  ctx.save();
  resolved.forEach((acc, idx) => {
    const side = idx === 0 ? primarySide : secondarySide;
    if (acc === 'candle_books') {
      const cx = side === 'left' ? width * (isV ? 0.14 : 0.12) : width * (isV ? 0.86 : 0.88);
      const flameY = floorY - 118 * s - 42 * s - 44 * s;
      const flicker = 0.85 + Math.sin(localFrame * 0.24) * 0.15 + Math.cos(localFrame * 0.39) * 0.06;
      const swayX = Math.sin(localFrame * 0.17) * 1.4 * s;
      drawAmberGlow(
        ctx,
        cx + swayX,
        flameY,
        62 * s * flicker,
        desaturated ? 0.06 : 0.18 * flicker,
        effColor,
        desaturated,
      );
    } else if (acc === 'grandfather_clock') {
      const cx = side === 'left' ? width * (isV ? 0.13 : 0.11) : width * (isV ? 0.87 : 0.89);
      const clockH = (isV ? 470 : 350) * s;
      const pivotY = floorY - clockH + 114 * s;
      const swing = Math.sin(localFrame * 0.085) * 9 * s;
      const bobY = pivotY + Math.min(125 * s, clockH * 0.34);
      line(ctx, cx, pivotY, cx + swing, bobY, desaturated ? 'rgba(220,220,230,0.28)' : rgba(AMBER_GOLD, 0.40), 1.4 * s);
      ctx.fillStyle = desaturated ? '#CFCFD9' : AMBER_GOLD;
      ctx.beginPath();
      ctx.arc(cx + swing, bobY, 6.5 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (acc === 'teacup_table') {
      const cx = side === 'left' ? width * (isV ? 0.15 : 0.13) : width * (isV ? 0.85 : 0.87);
      const cupTopY = floorY - 130 * s;
      for (let wIdx = 0; wIdx < 2; wIdx++) {
        const phase = ((localFrame * 0.016 + wIdx * 0.5) % 1);
        const wy = cupTopY - phase * 42 * s;
        const wx = cx + Math.sin(phase * 5.0 + wIdx * 2.1) * 5 * s;
        const wa = Math.sin(phase * Math.PI) * 0.22;
        ctx.fillStyle = desaturated ? `rgba(220,220,230,${wa.toFixed(3)})` : rgba(AMBER_CORE, wa);
        ctx.beginPath();
        ctx.arc(wx, wy, (3.2 + phase * 3.0) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  ctx.restore();
}

// ---------- Layer 3: Screen-Space Dust Motes & Foreground Depth Shadow ----------

export function drawNoirForegroundAtmosphere(
  ctx: CanvasRenderingContext2D,
  _roomId: NoirRoomId,
  width: number,
  height: number,
  floorY: number,
  localFrame: number,
  desaturated: boolean,
  isDevil: boolean,
  _accessories: DarkAccessoryId[],
  accentHex = AMBER_GOLD,
): void {
  const isV = height > width;
  const s = isV ? width / 1080 : height / 1080;
  const moteHex = isDevil ? '#D8B4FE' : (accentHex === AMBER_GOLD ? AMBER_CORE : accentHex);

  ctx.save();

  // 1. Slow drifting golden dust motes catching light in the foreground depth plane
  const moteCount = 12;
  for (let i = 0; i < moteCount; i++) {
    const seedX = ((i * 197 + 43) % 100) / 100;
    const baseY = floorY - (80 + ((i * 131 + 29) % (isV ? 640 : 410))) * s;
    const mx = width * (0.12 + seedX * 0.76) + Math.sin(localFrame * 0.022 + i * 1.3) * 14 * s;
    const my = baseY - ((localFrame * (0.28 + (i % 3) * 0.12) + i * 19) % (120 * s));
    const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(localFrame * 0.05 + i * 2.1));
    const ma = (desaturated ? 0.14 : 0.24) * pulse;
    const mr = (1.3 + (i % 3) * 0.55) * s;
    ctx.fillStyle = desaturated ? `rgba(235,235,245,${ma.toFixed(3)})` : rgba(moteHex, ma);
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Soft dark foreground corner framing shadow (cinematic lens depth without obscuring center faces)
  const fgBot = ctx.createLinearGradient(0, floorY + 75 * s, 0, height);
  fgBot.addColorStop(0, 'rgba(0, 0, 0, 0)');
  fgBot.addColorStop(1, 'rgba(0, 0, 0, 0.72)');
  ctx.fillStyle = fgBot;
  ctx.fillRect(0, floorY + 75 * s, width, height - (floorY + 75 * s));

  ctx.restore();
}
