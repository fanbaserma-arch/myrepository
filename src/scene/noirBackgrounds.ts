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
 * Returns light source anchors for a given room so characters can receive grounded
 * contact shadows and subtle directional rim lighting matching the practical lamps.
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
          { x: width * 0.14, y: floorY - (isVert ? 460 : 340), radius: width * 0.22, intensity: 0.42, color: accentHex },
        ],
      };
    case 'bedroom_night':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.10, y: floorY - (isVert ? 310 : 240), radius: width * 0.20, intensity: 0.40, color: accentHex },
          { x: width * 0.78, y: floorY - (isVert ? 660 : 440), radius: width * 0.16, intensity: 0.22, color: accentHex },
        ],
      };
    case 'courtyard_gate':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.18, y: floorY - (isVert ? 590 : 420), radius: width * 0.20, intensity: 0.38, color: accentHex },
          { x: width * 0.50, y: floorY - (isVert ? 470 : 310), radius: width * 0.16, intensity: 0.30, color: accentHex },
        ],
      };
    case 'dining_room':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.68, y: floorY - (isVert ? 640 : 430), radius: width * 0.22, intensity: 0.42, color: accentHex },
          { x: width * 0.08, y: floorY - (isVert ? 420 : 280), radius: width * 0.16, intensity: 0.22, color: accentHex },
        ],
      };
    case 'cafe_patio':
      return {
        id: roomId,
        dominantSide: 'center',
        lightAnchors: [
          { x: width * 0.50, y: floorY - (isVert ? 640 : 440), radius: width * 0.24, intensity: 0.34, color: accentHex },
          { x: width * 0.12, y: floorY - (isVert ? 450 : 300), radius: width * 0.18, intensity: 0.34, color: accentHex },
        ],
      };
    case 'night_alley':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.80, y: floorY - (isVert ? 600 : 410), radius: width * 0.22, intensity: 0.40, color: accentHex },
          { x: width * 0.26, y: floorY - (isVert ? 430 : 290), radius: width * 0.16, intensity: 0.32, color: accentHex },
        ],
      };
    case 'street_cafe':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.86, y: floorY - (isVert ? 640 : 440), radius: width * 0.22, intensity: 0.40, color: accentHex },
          { x: width * 0.20, y: floorY - (isVert ? 450 : 300), radius: width * 0.15, intensity: 0.22, color: accentHex },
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
  stroke = 'rgba(255,255,255,0.46)',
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
  const cOuter = desaturated ? '#54545E' : AMBER_DEEP;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  grad.addColorStop(0, rgba(desaturated ? '#EFEFF4' : AMBER_CORE, Math.min(1, alpha * 0.72)));
  grad.addColorStop(0.28, rgba(cMid, alpha * 0.36));
  grad.addColorStop(0.62, rgba(cOuter, alpha * 0.12));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawBulb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  warmColor: string,
  desaturated: boolean,
): void {
  drawAmberGlow(ctx, x, y, r * 4.4, desaturated ? 0.12 : 0.28, warmColor, desaturated);
  ctx.fillStyle = desaturated ? '#DEDEE6' : AMBER_CORE;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = desaturated ? 'rgba(255,255,255,0.65)' : rgba(warmColor, 0.72);
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawStringLights(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  count: number,
  bulbR: number,
  warmColor: string,
  desaturated: boolean,
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  for (let i = 1; i < count; i++) {
    const t = i / count;
    const inv = 1 - t;
    const bx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const by = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
    line(ctx, bx, by, bx, by + bulbR * 1.4, 'rgba(255,255,255,0.24)', 1);
    drawBulb(ctx, bx, by + bulbR * 2.2, bulbR, warmColor, desaturated);
  }
  ctx.restore();
}

function drawCrescentMoon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  desaturated: boolean,
): void {
  ctx.save();
  drawAmberGlow(ctx, cx, cy, r * 2.8, desaturated ? 0.08 : 0.14, '#FFFFFF', true);
  ctx.fillStyle = '#EAEAF0';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#03040A';
  ctx.beginPath();
  ctx.arc(cx + r * 0.42, cy - r * 0.18, r * 0.86, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGlowingWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  warmColor: string,
  desaturated: boolean,
  panesX = 2,
  panesY = 3,
): void {
  ctx.save();
  drawAmberGlow(ctx, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.78, desaturated ? 0.08 : 0.22, warmColor, desaturated);
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (desaturated) {
    grad.addColorStop(0, 'rgba(130,130,140,0.65)');
    grad.addColorStop(0.5, 'rgba(84,84,94,0.58)');
    grad.addColorStop(1, 'rgba(48,48,56,0.55)');
  } else {
    grad.addColorStop(0, rgba(AMBER_CORE, 0.65));
    grad.addColorStop(0.45, rgba(warmColor, 0.55));
    grad.addColorStop(1, 'rgba(140,68,12,0.50)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.8;
  ctx.strokeRect(x, y, w, h);

  ctx.strokeStyle = '#120C06';
  ctx.lineWidth = 1.8;
  for (let i = 1; i < panesX; i++) {
    const px = x + (w * i) / panesX;
    ctx.beginPath();
    ctx.moveTo(px, y);
    ctx.lineTo(px, y + h);
    ctx.stroke();
  }
  for (let j = 1; j < panesY; j++) {
    const py = y + (h * j) / panesY;
    ctx.beginPath();
    ctx.moveTo(x, py);
    ctx.lineTo(x + w, py);
    ctx.stroke();
  }
  ctx.restore();
}

function drawVintageStreetlamp(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  lampH: number,
  dir: -1 | 1,
  scale: number,
  warmColor: string,
  desaturated: boolean,
): void {
  ctx.save();
  const topY = baseY - lampH;
  const armX = baseX + dir * 48 * scale;
  const headY = topY + 26 * scale;

  ctx.strokeStyle = 'rgba(255,255,255,0.30)';
  ctx.lineWidth = Math.max(1.5, 3.4 * scale);
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.lineTo(baseX, topY + 30 * scale);
  ctx.quadraticCurveTo(baseX, topY - 12 * scale, armX, topY + 6 * scale);
  ctx.lineTo(armX, headY - 12 * scale);
  ctx.stroke();

  ctx.fillStyle = '#060608';
  ctx.strokeStyle = 'rgba(255,255,255,0.26)';
  ctx.lineWidth = Math.max(1.2, 1.8 * scale);
  ctx.beginPath();
  ctx.moveTo(baseX - 10 * scale, baseY);
  ctx.lineTo(baseX - 5 * scale, baseY - 52 * scale);
  ctx.lineTo(baseX + 5 * scale, baseY - 52 * scale);
  ctx.lineTo(baseX + 10 * scale, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawAmberGlow(ctx, armX, headY + 12 * scale, 138 * scale, desaturated ? 0.12 : 0.36, warmColor, desaturated);

  const coneGrad = ctx.createLinearGradient(armX, headY + 12 * scale, armX, baseY + 32 * scale);
  coneGrad.addColorStop(0, desaturated ? 'rgba(210,210,220,0.06)' : rgba(warmColor, 0.09));
  coneGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(armX - 16 * scale, headY + 10 * scale);
  ctx.lineTo(armX + 16 * scale, headY + 10 * scale);
  ctx.lineTo(armX + 130 * scale, baseY + 32 * scale);
  ctx.lineTo(armX - 130 * scale, baseY + 32 * scale);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = desaturated ? '#D0D0DA' : AMBER_CORE;
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = Math.max(1.2, 1.6 * scale);
  ctx.beginPath();
  ctx.moveTo(armX - 12 * scale, headY);
  ctx.lineTo(armX + 12 * scale, headY);
  ctx.lineTo(armX + 8 * scale, headY + 26 * scale);
  ctx.lineTo(armX - 8 * scale, headY + 26 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#08080A';
  ctx.beginPath();
  ctx.moveTo(armX - 18 * scale, headY + 2 * scale);
  ctx.lineTo(armX, headY - 14 * scale);
  ctx.lineTo(armX + 18 * scale, headY + 2 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawWallLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  warmColor: string,
  desaturated: boolean,
): void {
  drawAmberGlow(ctx, x, y + 8 * scale, 108 * scale, desaturated ? 0.12 : 0.32, warmColor, desaturated);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = Math.max(1.2, 1.8 * scale);
  ctx.fillStyle = desaturated ? '#D0D0DA' : AMBER_CORE;
  ctx.beginPath();
  ctx.moveTo(x - 14 * scale, y - 5 * scale);
  ctx.lineTo(x + 14 * scale, y - 5 * scale);
  ctx.lineTo(x + 10 * scale, y + 24 * scale);
  ctx.lineTo(x - 10 * scale, y + 24 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#08080A';
  ctx.beginPath();
  ctx.moveTo(x - 20 * scale, y - 4 * scale);
  ctx.lineTo(x, y - 22 * scale);
  ctx.lineTo(x + 20 * scale, y - 4 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  line(ctx, x - 4 * scale, y - 4 * scale, x - 3 * scale, y + 22 * scale, '#120C06', 1.4 * scale);
  line(ctx, x + 4 * scale, y - 4 * scale, x + 3 * scale, y + 22 * scale, '#120C06', 1.4 * scale);
  ctx.restore();
}

function drawLeafVine(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  len: number,
  sway: number,
  scale: number,
  desaturated: boolean,
  warmTint: string,
): void {
  ctx.save();
  const steps = 10;
  let px = startX;
  let py = startY;
  ctx.strokeStyle = 'rgba(255,255,255,0.20)';
  ctx.lineWidth = 1.4 * scale;
  ctx.beginPath();
  ctx.moveTo(px, py);
  const pts: Array<[number, number]> = [[px, py]];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    px = startX + Math.sin(t * 2.8) * sway * scale + t * 14 * scale;
    py = startY + t * len * scale;
    ctx.lineTo(px, py);
    pts.push([px, py]);
  }
  ctx.stroke();

  for (let i = 1; i < pts.length; i++) {
    const [lx, ly] = pts[i];
    const side = i % 2 === 0 ? 1 : -1;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(side * 0.55);
    ctx.fillStyle = desaturated ? '#18181D' : rgba(warmTint, 0.12);
    ctx.strokeStyle = desaturated ? 'rgba(255,255,255,0.18)' : 'rgba(255,244,210,0.24)';
    ctx.lineWidth = 1.0 * scale;
    ctx.beginPath();
    ctx.ellipse(side * 10 * scale, 0, 10 * scale, 5.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawTreeBranchCorner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dirX: -1 | 1,
  scale: number,
  desaturated: boolean,
  warmColor: string,
): void {
  ctx.save();
  const s = scale;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.8 * s;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + dirX * 64 * s, y + 22 * s, x + dirX * 128 * s, y + 12 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + dirX * 46 * s, y + 14 * s);
  ctx.quadraticCurveTo(x + dirX * 82 * s, y + 46 * s, x + dirX * 116 * s, y + 58 * s);
  ctx.stroke();

  const leaves: Array<[number, number, number]> = [
    [34, 12, 0.4], [62, 18, -0.3], [88, 16, 0.2], [118, 14, -0.4],
    [72, 38, 0.6], [98, 50, -0.2], [116, 58, 0.3],
  ];
  for (const [lx, ly, rot] of leaves) {
    ctx.save();
    ctx.translate(x + dirX * lx * s, y + ly * s);
    ctx.rotate(dirX * rot);
    ctx.fillStyle = desaturated ? '#121216' : rgba(warmColor, 0.08);
    ctx.strokeStyle = desaturated ? 'rgba(255,255,255,0.16)' : rgba(AMBER_CORE, 0.20);
    ctx.lineWidth = 1.0 * s;
    ctx.beginPath();
    ctx.ellipse(0, 0, 10 * s, 4.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawPerspectiveTiles(
  ctx: CanvasRenderingContext2D,
  vx: number,
  vy: number,
  yTop: number,
  yBot: number,
  width: number,
  cols: number,
  rows: number,
  lineAlpha: number,
  warmReflect?: { x: number; y: number; r: number; color: string; desaturated: boolean },
): void {
  ctx.save();
  if (warmReflect) {
    drawAmberGlow(
      ctx,
      warmReflect.x,
      warmReflect.y,
      warmReflect.r * 0.52,
      warmReflect.desaturated ? 0.06 : 0.14,
      warmReflect.color,
      warmReflect.desaturated,
    );
  }
  ctx.strokeStyle = `rgba(255,255,255,${Math.min(lineAlpha, 0.08).toFixed(3)})`;
  ctx.lineWidth = 1.2;

  for (let r = 0; r <= rows; r++) {
    const t = Math.pow(r / rows, 1.85);
    const y = yTop + (yBot - yTop) * t;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  for (let c = -cols; c <= cols; c++) {
    const bx = vx + c * (width / (cols * 0.72));
    const tx = vx + (bx - vx) * Math.max(0.05, (yTop - vy) / Math.max(1, yBot - vy));
    ctx.beginPath();
    ctx.moveTo(tx, yTop);
    ctx.lineTo(bx, yBot);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- Individual Architectural Noir Rooms ----------

function drawLivingRoomCouch(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cornerX = w * (isV ? 0.30 : 0.32);
  const wallTopY = floorY - (isV ? 780 : 530) * s;
  const ceilLeftY = wallTopY - 160 * s;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  line(ctx, cornerX, wallTopY, cornerX, floorY - 24 * s, 'rgba(255,255,255,0.14)', 1.4 * s);
  line(ctx, 0, ceilLeftY, cornerX, wallTopY, 'rgba(255,255,255,0.12)', 1.4 * s);
  line(ctx, cornerX, wallTopY, w, wallTopY, 'rgba(255,255,255,0.12)', 1.4 * s);
  line(ctx, 0, floorY + 48 * s, cornerX, floorY - 24 * s, 'rgba(255,255,255,0.16)', 1.5 * s);
  line(ctx, cornerX, floorY - 24 * s, w, floorY - 24 * s, 'rgba(255,255,255,0.15)', 1.4 * s);

  const shX = w * 0.015;
  const shY = floorY - (isV ? 770 : 530) * s;
  const shW = 168 * s;
  const shH = 360 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(shX, shY);
  ctx.lineTo(shX + shW, shY + 44 * s);
  ctx.lineTo(shX + shW, shY + shH + 28 * s);
  ctx.lineTo(shX, shY + shH);
  ctx.closePath();
  ctx.stroke();
  for (let r = 1; r <= 3; r++) {
    const ry = shY + (shH * r) / 3.6;
    line(ctx, shX, ry, shX + shW, ry + 40 * s, 'rgba(255,255,255,0.12)', 1.2 * s);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.strokeRect(w * 0.62, floorY - (isV ? 720 : 490) * s, w * 0.28, 160 * s);

  const lampX = w * (isV ? 0.14 : 0.17);
  const lampBaseY = floorY - 20 * s;
  const shadeTopY = floorY - (isV ? 490 : 375) * s;
  drawAmberGlow(ctx, lampX, shadeTopY + 34 * s, (isV ? 165 : 145) * s, desat ? 0.14 : 0.36, warmColor, desat);
  line(ctx, lampX, lampBaseY, lampX, shadeTopY + 52 * s, 'rgba(255,255,255,0.28)', 3.2 * s);
  const sGrad = ctx.createLinearGradient(lampX, shadeTopY, lampX, shadeTopY + 66 * s);
  if (desat) {
    sGrad.addColorStop(0, '#DCDCE4');
    sGrad.addColorStop(1, '#787882');
  } else {
    sGrad.addColorStop(0, '#FFF6CC');
    sGrad.addColorStop(0.55, warmColor);
    sGrad.addColorStop(1, '#C46810');
  }
  ctx.fillStyle = sGrad;
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(lampX - 34 * s, shadeTopY);
  ctx.lineTo(lampX + 34 * s, shadeTopY);
  ctx.lineTo(lampX + 54 * s, shadeTopY + 66 * s);
  ctx.lineTo(lampX - 54 * s, shadeTopY + 66 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Low subtle couch backdrop without harsh white slicing contours across standing figures
  const cx = w * (isV ? 0.08 : 0.25);
  const cw = w * (isV ? 0.84 : 0.54);
  const seatTop = floorY - 78 * s;
  const backTop = floorY - 210 * s;
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.roundRect(cx + 22 * s, backTop, cw - 44 * s, 154 * s, 18 * s);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#060609';
  ctx.beginPath();
  ctx.roundRect(cx, seatTop, cw, 84 * s, 14 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.stroke();
}

function drawBedroomNight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cornerX = w * (isV ? 0.34 : 0.36);
  const wallTopY = floorY - (isV ? 780 : 520) * s;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  line(ctx, cornerX, wallTopY, cornerX, floorY - 22 * s, 'rgba(255,255,255,0.12)', 1.2 * s);
  line(ctx, 0, wallTopY - 140 * s, cornerX, wallTopY, 'rgba(255,255,255,0.12)', 1.2 * s);
  line(ctx, cornerX, wallTopY, w, wallTopY - 60 * s, 'rgba(255,255,255,0.12)', 1.2 * s);
  line(ctx, 0, floorY + 58 * s, cornerX, floorY - 22 * s, 'rgba(255,255,255,0.14)', 1.2 * s);
  line(ctx, cornerX, floorY - 22 * s, w, floorY - 22 * s, 'rgba(255,255,255,0.14)', 1.2 * s);

  // String lights anchored cleanly below the top centered headline zone
  const slY = floorY - (isV ? 775 : 485) * s;
  drawStringLights(ctx, 0, slY - 36 * s, cornerX * 0.55, slY + 42 * s, cornerX + 18 * s, slY + 12 * s, 6, 4.6 * s, warmColor, desat);
  drawStringLights(ctx, cornerX + 18 * s, slY + 12 * s, w * 0.55, slY + 62 * s, w * 0.72, slY + 10 * s, 5, 4.2 * s, warmColor, desat);

  const winX = w * (isV ? 0.58 : 0.63);
  const winY = floorY - (isV ? 760 : 480) * s;
  const winW = w * (isV ? 0.32 : 0.24);
  const winH = (isV ? 360 : 265) * s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  ctx.clip();
  const skyG = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  skyG.addColorStop(0, '#020308');
  skyG.addColorStop(0.65, '#070A16');
  skyG.addColorStop(1, '#101424');
  ctx.fillStyle = skyG;
  ctx.fillRect(winX, winY, winW, winH);

  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  const starSeeds = [0.12, 0.24, 0.39, 0.55, 0.71, 0.85];
  for (let i = 0; i < starSeeds.length; i++) {
    ctx.beginPath();
    ctx.arc(winX + winW * starSeeds[i], winY + winH * (0.10 + ((i * 0.11) % 0.32)), 1.4 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  drawCrescentMoon(ctx, winX + winW * 0.74, winY + winH * 0.22, 20 * s, desat);

  const buildings = [
    [0.02, 0.42, 0.18],
    [0.18, 0.32, 0.16],
    [0.34, 0.46, 0.20],
    [0.52, 0.26, 0.18],
    [0.68, 0.38, 0.17],
    [0.83, 0.30, 0.18],
  ];
  for (let bi = 0; bi < buildings.length; bi++) {
    const [bxF, bhF, bwF] = buildings[bi];
    const bx = winX + winW * bxF;
    const bw = winW * bwF;
    const bh = winH * bhF;
    const by = winY + winH - bh;
    ctx.fillStyle = '#07080F';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    const rowsW = Math.max(2, Math.floor(bh / (24 * s)));
    for (let r = 0; r < rowsW; r++) {
      for (let c = 0; c < 3; c++) {
        if ((bi * 7 + r * 3 + c * 5) % 4 === 0) {
          ctx.fillStyle = desat ? 'rgba(190,190,200,0.38)' : rgba(AMBER_GOLD, 0.55);
          ctx.fillRect(bx + (8 + c * 16) * s, by + (10 + r * 22) * s, 7 * s, 9 * s);
        }
      }
    }
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.26)';
  ctx.lineWidth = 1.8 * s;
  ctx.strokeRect(winX, winY, winW, winH);
  line(ctx, winX + winW * 0.5, winY, winX + winW * 0.5, winY + winH, 'rgba(255,255,255,0.18)', 1.4 * s);
  line(ctx, winX, winY + winH * 0.52, winX + winW, winY + winH * 0.52, 'rgba(255,255,255,0.18)', 1.4 * s);

  const fsX = w * 0.04;
  const fsY = floorY - (isV ? 640 : 420) * s;
  line(ctx, fsX, fsY, fsX + 170 * s, fsY + 34 * s, 'rgba(255,255,255,0.22)', 2 * s);
  drawLeafVine(ctx, fsX + 136 * s, fsY - 18 * s, 180 * s, 15, s, desat, warmColor);

  // Bed subtle low silhouette (no busy crosshatch lines slicing legs)
  const bX = w * (isV ? 0.16 : 0.25);
  const bW = w * (isV ? 0.68 : 0.50);
  const bTop = floorY - 96 * s;
  ctx.fillStyle = '#060609';
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.roundRect(bX, bTop, bW, 110 * s, 12 * s);
  ctx.fill();
  ctx.stroke();

  const nsX = w * 0.02;
  const nsY = floorY - 110 * s;
  ctx.fillStyle = '#050508';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(nsX, nsY, 122 * s, 136 * s);
  ctx.strokeRect(nsX, nsY, 122 * s, 136 * s);
  const tlX = nsX + 60 * s;
  const tlY = nsY - 88 * s;
  drawAmberGlow(ctx, tlX, tlY + 42 * s, 138 * s, desat ? 0.12 : 0.36, warmColor, desat);
  ctx.fillStyle = desat ? '#BEBEC8' : AMBER_GOLD;
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(tlX - 30 * s, tlY);
  ctx.lineTo(tlX + 30 * s, tlY);
  ctx.lineTo(tlX + 44 * s, tlY + 84 * s);
  ctx.lineTo(tlX - 44 * s, tlY + 84 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawCourtyardGate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  drawPerspectiveTiles(
    ctx,
    w * 0.52,
    floorY - (isV ? 420 : 280) * s,
    floorY - 60 * s,
    h,
    w,
    5,
    8,
    0.07,
    { x: w * 0.34, y: floorY + 20 * s, r: 260 * s, color: warmColor, desaturated: desat },
  );

  const dHouses = [
    { x: w * 0.54, y: floorY - 380 * s, hw: 180 * s, hh: 300 * s },
    { x: w * 0.72, y: floorY - 430 * s, hw: 240 * s, hh: 350 * s },
  ];
  for (const dh of dHouses) {
    ctx.fillStyle = '#050507';
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.4 * s;
    ctx.fillRect(dh.x, dh.y, dh.hw, dh.hh);
    ctx.strokeRect(dh.x, dh.y, dh.hw, dh.hh);
    drawGlowingWindow(ctx, dh.x + 32 * s, dh.y + 62 * s, 48 * s, 56 * s, warmColor, desat, 2, 2);
  }

  drawVintageStreetlamp(ctx, w * 0.48, floorY - 40 * s, 380 * s, 1, 0.72 * s, warmColor, desat);

  const facW = w * 0.25;
  ctx.fillStyle = '#040406';
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5 * s;
  ctx.fillRect(0, 0, facW, floorY + 20 * s);
  ctx.strokeRect(-2, -2, facW + 2, floorY + 22 * s);
  drawGlowingWindow(ctx, -12 * s, floorY - 680 * s, facW * 0.56, 260 * s, warmColor, desat, 2, 3);
  drawWallLantern(ctx, facW * 0.74, floorY - 610 * s, 1.0 * s, warmColor, desat);

  for (let i = 0; i < 6; i++) {
    const bx = facW + 28 * s + i * 20 * s;
    line(ctx, bx, floorY - 8 * s, bx, floorY - 455 * s, 'rgba(255,255,255,0.18)', 1.4 * s);
    const rx = w * 0.90 - i * 22 * s;
    line(ctx, rx, floorY - 8 * s, rx, floorY - 455 * s, 'rgba(255,255,255,0.18)', 1.4 * s);
  }

  drawTreeBranchCorner(ctx, w, floorY - (isV ? 780 : 520) * s, -1, 1.15 * s, desat, warmColor);
}

function drawDiningRoom(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const cornerX = w * 0.34;
  const wallTopY = floorY - (isV ? 780 : 520) * s;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  line(ctx, cornerX, wallTopY, cornerX, floorY - 24 * s, 'rgba(255,255,255,0.13)', 1.4 * s);
  line(ctx, 0, wallTopY - 160 * s, cornerX, wallTopY, 'rgba(255,255,255,0.12)', 1.4 * s);
  line(ctx, cornerX, wallTopY, w, wallTopY, 'rgba(255,255,255,0.12)', 1.4 * s);
  line(ctx, 0, floorY + 64 * s, cornerX, floorY - 24 * s, 'rgba(255,255,255,0.15)', 1.4 * s);
  line(ctx, cornerX, floorY - 24 * s, w, floorY - 24 * s, 'rgba(255,255,255,0.15)', 1.4 * s);

  const dX = w * 0.04;
  const dY = floorY - 540 * s;
  const dW = 185 * s;
  drawAmberGlow(ctx, dX + dW * 0.4, dY + 240 * s, 145 * s, desat ? 0.08 : 0.18, warmColor, desat);
  ctx.strokeStyle = 'rgba(255,255,255,0.20)';
  ctx.lineWidth = 1.6 * s;
  ctx.strokeRect(dX, dY, dW, 540 * s);

  drawLeafVine(ctx, cornerX + 120 * s, floorY - 620 * s, 175 * s, 15, s, desat, warmColor);

  const pX = w * (isV ? 0.68 : 0.60);
  const pBulbY = floorY - (isV ? 660 : 450) * s;
  line(ctx, pX, pBulbY - 110 * s, pX, pBulbY - 36 * s, 'rgba(255,255,255,0.28)', 1.5 * s);
  const coneG = ctx.createLinearGradient(pX, pBulbY + 8 * s, pX, floorY - 30 * s);
  coneG.addColorStop(0, desat ? 'rgba(210,210,220,0.06)' : rgba(AMBER_GOLD, 0.09));
  coneG.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coneG;
  ctx.beginPath();
  ctx.moveTo(pX - 44 * s, pBulbY + 8 * s);
  ctx.lineTo(pX + 44 * s, pBulbY + 8 * s);
  ctx.lineTo(pX + 200 * s, floorY - 30 * s);
  ctx.lineTo(pX - 190 * s, floorY - 30 * s);
  ctx.closePath();
  ctx.fill();
  drawAmberGlow(ctx, pX, pBulbY + 12 * s, 138 * s, desat ? 0.12 : 0.36, warmColor, desat);

  ctx.fillStyle = '#060608';
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth = 1.8 * s;
  ctx.beginPath();
  ctx.arc(pX, pBulbY + 6 * s, 46 * s, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const tX = w * 0.56;
  const tY = floorY - 130 * s;
  const tW = w * 0.42;
  ctx.fillStyle = '#060608';
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(tX, tY + 18 * s);
  ctx.lineTo(tX + tW, tY);
  ctx.lineTo(tX + tW + 18 * s, tY + 72 * s);
  ctx.lineTo(tX - 14 * s, tY + 84 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  line(ctx, tX + 18 * s, tY + 84 * s, tX + 18 * s, floorY + 64 * s, 'rgba(255,255,255,0.18)', 4 * s);
}

function drawCafePatio(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  drawCrescentMoon(ctx, w * 0.87, floorY - (isV ? 780 : 520) * s, 24 * s, desat);
  const bW = w * 0.24;
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.5 * s;
  ctx.fillRect(0, floorY - 720 * s, bW, 720 * s);
  ctx.strokeRect(-2, floorY - 720 * s, bW + 2, 720 * s);
  drawGlowingWindow(ctx, 18 * s, floorY - 450 * s, bW * 0.72, 220 * s, warmColor, desat, 2, 2);

  const slY = floorY - (isV ? 710 : 480) * s;
  drawStringLights(ctx, bW, slY, w * 0.56, slY + 72 * s, w + 10, slY + 18 * s, 7, 4.8 * s, warmColor, desat);
  drawStringLights(ctx, bW * 0.6, slY + 92 * s, w * 0.50, slY + 150 * s, w * 0.94, slY + 88 * s, 6, 4.2 * s, warmColor, desat);

  drawPerspectiveTiles(ctx, w * 0.5, floorY - 220 * s, floorY - 20 * s, h, w, 5, 6, 0.06, {
    x: w * 0.5,
    y: floorY + 80 * s,
    r: 240 * s,
    color: warmColor,
    desaturated: desat,
  });

  drawTreeBranchCorner(ctx, 0, floorY - (isV ? 780 : 530) * s, 1, 1.1 * s, desat, warmColor);
}

function drawNightAlley(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;
  const vx = w * 0.56;
  const vy = floorY - (isV ? 390 : 250) * s;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  drawPerspectiveTiles(ctx, vx, vy, vy + 70 * s, h, w, 6, 10, 0.08, {
    x: vx + 120 * s,
    y: floorY - 40 * s,
    r: 260 * s,
    color: warmColor,
    desaturated: desat,
  });

  ctx.fillStyle = '#040406';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(0, floorY - 760 * s);
  ctx.lineTo(vx - 110 * s, vy - 180 * s);
  ctx.lineTo(vx - 110 * s, vy + 70 * s);
  ctx.lineTo(0, floorY + 120 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawGlowingWindow(ctx, w * 0.06, floorY - 600 * s, 136 * s, 175 * s, warmColor, desat, 2, 3);
  drawGlowingWindow(ctx, w * 0.25, floorY - 460 * s, 90 * s, 122 * s, warmColor, desat, 2, 2);

  ctx.fillStyle = '#040406';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(w, floorY - 780 * s);
  ctx.lineTo(vx + 110 * s, vy - 200 * s);
  ctx.lineTo(vx + 110 * s, vy + 70 * s);
  ctx.lineTo(w, floorY + 140 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawVintageStreetlamp(ctx, w * 0.42, vy + 100 * s, 250 * s, 1, 0.54 * s, warmColor, desat);
  drawVintageStreetlamp(ctx, w * 0.90, floorY + 40 * s, 580 * s, -1, 0.96 * s, warmColor, desat);

  drawTreeBranchCorner(ctx, 0, floorY - (isV ? 780 : 530) * s, 1, 1.15 * s, desat, warmColor);
}

function drawStreetCafe(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floorY: number,
  warmColor: string,
  desat: boolean,
): void {
  const isV = h > w;
  const s = isV ? w / 1080 : h / 1080;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  drawPerspectiveTiles(ctx, w * 0.5, floorY - 180 * s, floorY - 24 * s, h, w, 5, 7, 0.07, {
    x: w * 0.72,
    y: floorY + 60 * s,
    r: 250 * s,
    color: warmColor,
    desaturated: desat,
  });

  const shopW = w * 0.56;
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.6 * s;
  ctx.fillRect(0, floorY - 760 * s, shopW, 760 * s);
  ctx.strokeRect(-2, floorY - 760 * s, shopW + 2, 760 * s);
  drawAmberGlow(ctx, shopW * 0.42, floorY - 340 * s, 155 * s, desat ? 0.08 : 0.20, warmColor, desat);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.strokeRect(48 * s, floorY - 470 * s, shopW - 110 * s, 300 * s);

  const awY = floorY - 590 * s;
  const awBot = floorY - 480 * s;
  ctx.fillStyle = '#09090D';
  ctx.strokeStyle = 'rgba(255,255,255,0.26)';
  ctx.lineWidth = 1.8 * s;
  ctx.beginPath();
  ctx.moveTo(0, awY);
  ctx.lineTo(shopW + 64 * s, awY - 24 * s);
  ctx.lineTo(shopW + 108 * s, awBot);
  ctx.lineTo(0, awBot + 20 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  for (let i = 1; i <= 6; i++) {
    const f = i / 7;
    line(
      ctx,
      f * (shopW + 64 * s),
      awY - f * 24 * s,
      f * (shopW + 108 * s),
      awBot + (1 - f) * 20 * s,
      'rgba(255,255,255,0.16)',
      1.4 * s,
    );
  }

  // Subtle bistro table tucked cleanly to the left under awning (never slicing central figures)
  const tbX = w * 0.14;
  const tbY = floorY - 116 * s;
  line(ctx, tbX, tbY, tbX, floorY + 22 * s, 'rgba(255,255,255,0.24)', 5 * s);
  ctx.fillStyle = '#060608';
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.ellipse(tbX, tbY, 84 * s, 18 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawVintageStreetlamp(ctx, w * 0.88, floorY + 12 * s, 680 * s, -1, 0.96 * s, warmColor, desat);
}

// ---------- Cached Offscreen Layer Renderer ----------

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
): void {
  const warmAllowed = isWarmColorAllowed(lighting, isDevil);
  const effColor = warmAllowed ? accentHex : '#A855F7';
  const effDesat = desaturated || !warmAllowed;
  const key = `${roomId}|${width}x${height}|${floorY}|${effColor}|${effDesat ? 1 : 0}`;

  let cached = noirCache.get(key);
  if (!cached) {
    if (noirCache.size > 24) {
      noirCache.clear();
    }
    cached = document.createElement('canvas');
    cached.width = width;
    cached.height = height;
    const cctx = cached.getContext('2d')!;
    switch (roomId) {
      case 'living_room_couch':
        drawLivingRoomCouch(cctx, width, height, floorY, effColor, effDesat);
        break;
      case 'bedroom_night':
        drawBedroomNight(cctx, width, height, floorY, effColor, effDesat);
        break;
      case 'courtyard_gate':
        drawCourtyardGate(cctx, width, height, floorY, effColor, effDesat);
        break;
      case 'dining_room':
        drawDiningRoom(cctx, width, height, floorY, effColor, effDesat);
        break;
      case 'cafe_patio':
        drawCafePatio(cctx, width, height, floorY, effColor, effDesat);
        break;
      case 'night_alley':
        drawNightAlley(cctx, width, height, floorY, effColor, effDesat);
        break;
      case 'street_cafe':
        drawStreetCafe(cctx, width, height, floorY, effColor, effDesat);
        break;
    }
    noirCache.set(key, cached);
  }
  ctx.drawImage(cached, 0, 0);
}
