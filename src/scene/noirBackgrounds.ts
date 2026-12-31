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
}

/**
 * Pure deterministic selector assigning a contextually matched architectural noir room
 * to every Unspoken_Standard beat so backgrounds change cinematically like a short film.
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

  if (scenic === 'table_group') return 'cafe_patio';
  if (scenic === 'trash_bin') return 'night_alley';
  if (scenic === 'clock_giant') return 'bedroom_night';
  if (scenic === 'phone_glow') {
    if (BEDROOM_RE.test(say)) return 'bedroom_night';
    if (DINING_RE.test(say)) return 'dining_room';
    return idx % 2 === 0 ? 'living_room_couch' : 'bedroom_night';
  }

  if (poses.includes('door_slam') || poses.includes('open_door')) return 'courtyard_gate';
  if (poses.includes('scroll_phone')) {
    if (/\b(couch|sofa|living\s*room|bank|woonkamer)\b/i.test(say)) return 'living_room_couch';
    return BEDROOM_RE.test(say) ? 'bedroom_night' : 'living_room_couch';
  }
  if (poses.includes('sit_think')) {
    return STREET_CAFE_RE.test(say) ? 'street_cafe' : 'bedroom_night';
  }
  if (poses.includes('walk_away') || poses.includes('litter_trash')) return 'night_alley';
  if (poses.includes('hug') || poses.includes('kiss')) return 'bedroom_night';
  if (poses.includes('gossip_whisper')) return 'cafe_patio';
  if (poses.includes('argue') || poses.includes('shout')) {
    return DINING_RE.test(say) ? 'dining_room' : 'night_alley';
  }

  // Keyword matching ordered by strongest visual specificity
  if (STREET_CAFE_RE.test(say)) return 'street_cafe';
  if (DINING_RE.test(say)) return 'dining_room';
  if (COURTYARD_RE.test(say)) return 'courtyard_gate';
  if (CAFE_PATIO_RE.test(say)) return 'cafe_patio';
  if (NIGHT_ALLEY_RE.test(say)) return 'night_alley';
  if (BEDROOM_RE.test(say)) return 'bedroom_night';
  if (LIVING_ROOM_RE.test(say)) return 'living_room_couch';

  // Legacy 'conversation_room' upgrades automatically into cinematic room cycle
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
          { x: width * 0.14, y: floorY - (isVert ? 480 : 340), radius: width * 0.52, intensity: 0.92, color: accentHex },
        ],
      };
    case 'bedroom_night':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.10, y: floorY - (isVert ? 330 : 250), radius: width * 0.44, intensity: 0.88, color: accentHex },
          { x: width * 0.78, y: floorY - (isVert ? 740 : 480), radius: width * 0.28, intensity: 0.34, color: accentHex },
        ],
      };
    case 'courtyard_gate':
      return {
        id: roomId,
        dominantSide: 'left',
        lightAnchors: [
          { x: width * 0.18, y: floorY - (isVert ? 590 : 420), radius: width * 0.42, intensity: 0.86, color: accentHex },
          { x: width * 0.50, y: floorY - (isVert ? 470 : 310), radius: width * 0.28, intensity: 0.55, color: accentHex },
        ],
      };
    case 'dining_room':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.68, y: floorY - (isVert ? 660 : 430), radius: width * 0.48, intensity: 0.90, color: accentHex },
          { x: width * 0.08, y: floorY - (isVert ? 420 : 280), radius: width * 0.30, intensity: 0.38, color: accentHex },
        ],
      };
    case 'cafe_patio':
      return {
        id: roomId,
        dominantSide: 'center',
        lightAnchors: [
          { x: width * 0.50, y: floorY - (isVert ? 700 : 460), radius: width * 0.56, intensity: 0.65, color: accentHex },
          { x: width * 0.12, y: floorY - (isVert ? 460 : 300), radius: width * 0.36, intensity: 0.72, color: accentHex },
        ],
      };
    case 'night_alley':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.80, y: floorY - (isVert ? 620 : 420), radius: width * 0.46, intensity: 0.84, color: accentHex },
          { x: width * 0.26, y: floorY - (isVert ? 430 : 290), radius: width * 0.34, intensity: 0.68, color: accentHex },
        ],
      };
    case 'street_cafe':
      return {
        id: roomId,
        dominantSide: 'right',
        lightAnchors: [
          { x: width * 0.86, y: floorY - (isVert ? 680 : 460), radius: width * 0.50, intensity: 0.88, color: accentHex },
          { x: width * 0.20, y: floorY - (isVert ? 460 : 310), radius: width * 0.26, intensity: 0.35, color: accentHex },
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
  const cMid = desaturated ? '#D0D0D8' : warmColor;
  const cOuter = desaturated ? '#5A5A64' : AMBER_DEEP;
  const grad = ctx.createRadialGradient(cx, cy, radius * 0.02, cx, cy, radius);
  grad.addColorStop(0, rgba(desaturated ? '#FFFFFF' : AMBER_CORE, Math.min(1, alpha * 0.92)));
  grad.addColorStop(0.16, rgba(cMid, alpha * 0.56));
  grad.addColorStop(0.45, rgba(cOuter, alpha * 0.24));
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
  drawAmberGlow(ctx, x, y, r * 9.5, desaturated ? 0.25 : 0.72, warmColor, desaturated);
  ctx.fillStyle = desaturated ? '#EAEAEF' : AMBER_CORE;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = desaturated ? '#FFFFFF' : warmColor;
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
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  for (let i = 1; i < count; i++) {
    const t = i / count;
    const inv = 1 - t;
    const bx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const by = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
    line(ctx, bx, by, bx, by + bulbR * 1.4, 'rgba(255,255,255,0.45)', 1.2);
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
  drawAmberGlow(ctx, cx, cy, r * 3.8, desaturated ? 0.16 : 0.24, '#FFFFFF', true);
  ctx.fillStyle = '#F7F7FA';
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
  // Ambient spill outside window
  drawAmberGlow(ctx, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 1.55, desaturated ? 0.16 : 0.46, warmColor, desaturated);
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (desaturated) {
    grad.addColorStop(0, '#9A9AA4');
    grad.addColorStop(0.5, '#686872');
    grad.addColorStop(1, '#3D3D44');
  } else {
    grad.addColorStop(0, AMBER_CORE);
    grad.addColorStop(0.45, warmColor);
    grad.addColorStop(1, '#9E4C0A');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(x, y, w, h);

  ctx.strokeStyle = '#120C06';
  ctx.lineWidth = 2.4;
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

  // Pole & decorative base
  ctx.strokeStyle = 'rgba(255,255,255,0.58)';
  ctx.lineWidth = Math.max(2, 4.2 * scale);
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.lineTo(baseX, topY + 30 * scale);
  ctx.quadraticCurveTo(baseX, topY - 12 * scale, armX, topY + 6 * scale);
  ctx.lineTo(armX, headY - 12 * scale);
  ctx.stroke();

  // Base pedestal
  ctx.fillStyle = '#070709';
  ctx.strokeStyle = 'rgba(255,255,255,0.52)';
  ctx.lineWidth = Math.max(1.5, 2.2 * scale);
  ctx.beginPath();
  ctx.moveTo(baseX - 11 * scale, baseY);
  ctx.lineTo(baseX - 6 * scale, baseY - 56 * scale);
  ctx.lineTo(baseX + 6 * scale, baseY - 56 * scale);
  ctx.lineTo(baseX + 11 * scale, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Radial light pool & ground spill
  drawAmberGlow(ctx, armX, headY + 12 * scale, 220 * scale, desaturated ? 0.24 : 0.78, warmColor, desaturated);

  // Soft downward light cone
  const coneGrad = ctx.createLinearGradient(armX, headY + 12 * scale, armX, baseY + 40 * scale);
  coneGrad.addColorStop(0, desaturated ? 'rgba(210,210,220,0.16)' : rgba(warmColor, 0.24));
  coneGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(armX - 16 * scale, headY + 10 * scale);
  ctx.lineTo(armX + 16 * scale, headY + 10 * scale);
  ctx.lineTo(armX + 150 * scale, baseY + 36 * scale);
  ctx.lineTo(armX - 150 * scale, baseY + 36 * scale);
  ctx.closePath();
  ctx.fill();

  // Lantern glass housing
  ctx.fillStyle = desaturated ? '#DEDEE6' : AMBER_CORE;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.beginPath();
  ctx.moveTo(armX - 13 * scale, headY);
  ctx.lineTo(armX + 13 * scale, headY);
  ctx.lineTo(armX + 9 * scale, headY + 28 * scale);
  ctx.lineTo(armX - 9 * scale, headY + 28 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Lantern roof cap
  ctx.fillStyle = '#09090B';
  ctx.beginPath();
  ctx.moveTo(armX - 20 * scale, headY + 2 * scale);
  ctx.lineTo(armX, headY - 16 * scale);
  ctx.lineTo(armX + 20 * scale, headY + 2 * scale);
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
  drawAmberGlow(ctx, x, y + 8 * scale, 165 * scale, desaturated ? 0.22 : 0.72, warmColor, desaturated);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.fillStyle = desaturated ? '#E2E2E8' : AMBER_CORE;
  ctx.beginPath();
  ctx.moveTo(x - 16 * scale, y - 6 * scale);
  ctx.lineTo(x + 16 * scale, y - 6 * scale);
  ctx.lineTo(x + 11 * scale, y + 26 * scale);
  ctx.lineTo(x - 11 * scale, y + 26 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#08080A';
  ctx.beginPath();
  ctx.moveTo(x - 22 * scale, y - 5 * scale);
  ctx.lineTo(x, y - 24 * scale);
  ctx.lineTo(x + 22 * scale, y - 5 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Vertical mullions
  line(ctx, x - 4 * scale, y - 4 * scale, x - 3 * scale, y + 24 * scale, '#120C06', 1.5 * scale);
  line(ctx, x + 4 * scale, y - 4 * scale, x + 3 * scale, y + 24 * scale, '#120C06', 1.5 * scale);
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
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.6 * scale;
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
    ctx.fillStyle = desaturated ? '#1D1D22' : rgba(warmTint, 0.24);
    ctx.strokeStyle = desaturated ? 'rgba(255,255,255,0.38)' : 'rgba(255,244,210,0.48)';
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.ellipse(side * 12 * scale, 0, 12 * scale, 6.2 * scale, 0, 0, Math.PI * 2);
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
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + dirX * 90 * s, y + 34 * s, x + dirX * 190 * s, y + 18 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + dirX * 62 * s, y + 18 * s);
  ctx.quadraticCurveTo(x + dirX * 110 * s, y + 66 * s, x + dirX * 164 * s, y + 84 * s);
  ctx.stroke();

  const leaves: Array<[number, number, number]> = [
    [45, 16, 0.4], [82, 24, -0.3], [116, 22, 0.2], [154, 18, -0.4], [186, 18, 0.5],
    [96, 52, 0.6], [134, 70, -0.2], [164, 84, 0.3], [70, 42, -0.5],
  ];
  for (const [lx, ly, rot] of leaves) {
    ctx.save();
    ctx.translate(x + dirX * lx * s, y + ly * s);
    ctx.rotate(dirX * rot);
    ctx.fillStyle = desaturated ? '#141418' : rgba(warmColor, 0.12);
    ctx.strokeStyle = desaturated ? 'rgba(255,255,255,0.32)' : rgba(AMBER_CORE, 0.34);
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14 * s, 6.2 * s, 0, 0, Math.PI * 2);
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
    drawAmberGlow(ctx, warmReflect.x, warmReflect.y, warmReflect.r, warmReflect.desaturated ? 0.12 : 0.36, warmReflect.color, warmReflect.desaturated);
  }
  ctx.strokeStyle = `rgba(255,255,255,${lineAlpha.toFixed(3)})`;
  ctx.lineWidth = 1.5;

  // Horizontal perspective rows (exponential spacing feels authentic)
  for (let r = 0; r <= rows; r++) {
    const t = Math.pow(r / rows, 1.85);
    const y = yTop + (yBot - yTop) * t;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Radiating perspective joints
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
  const wallTopY = floorY - (isV ? 980 : 610) * s;
  const ceilLeftY = floorY - (isV ? 1240 : 760) * s;

  // Room corner walls + baseboards (crisp graphic-novel ink on pure black)
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  line(ctx, cornerX, wallTopY, cornerX, floorY, 'rgba(255,255,255,0.42)', 2.2 * s);
  line(ctx, 0, ceilLeftY, cornerX, wallTopY, 'rgba(255,255,255,0.36)', 2.2 * s);
  line(ctx, cornerX, wallTopY, w, wallTopY, 'rgba(255,255,255,0.34)', 2.0 * s);
  // Baseboards
  line(ctx, 0, floorY + 70 * s, cornerX, floorY - 36 * s, 'rgba(255,255,255,0.48)', 2.4 * s);
  line(ctx, cornerX, floorY - 36 * s, w, floorY - 36 * s, 'rgba(255,255,255,0.42)', 2.2 * s);

  // Subtle floor warmth & perspective floorboards
  drawAmberGlow(ctx, w * 0.14, floorY - 400 * s, w * 0.56, desat ? 0.20 : 0.62, warmColor, desat);
  for (let i = 0; i < 8; i++) {
    const yy = floorY + (i * 68) * s;
    line(ctx, 0, yy, w, yy - 16 * s, 'rgba(255,255,255,0.14)', 1.3 * s);
  }

  // Tall recessed bookshelf on far left wall (with jars & books line-art)
  const shX = w * 0.015;
  const shY = floorY - (isV ? 980 : 620) * s;
  const shW = 195 * s;
  const shH = 440 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(shX, shY);
  ctx.lineTo(shX + shW, shY + 56 * s);
  ctx.lineTo(shX + shW, shY + shH + 36 * s);
  ctx.lineTo(shX, shY + shH);
  ctx.closePath();
  ctx.stroke();
  for (let r = 1; r <= 3; r++) {
    const ry = shY + (shH * r) / 3.6;
    line(ctx, shX, ry, shX + shW, ry + 50 * s, 'rgba(255,255,255,0.38)', 2 * s);
    // Jars/books on each shelf
    for (let j = 0; j < 3; j++) {
      const jx = shX + (26 + j * 52) * s;
      const jy = ry + (8 + j * 13) * s - 46 * s;
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 1.8 * s;
      ctx.strokeRect(jx, jy, 28 * s, 42 * s);
    }
  }

  // Right wall subtle framed jars / niche (keeps upper right clean for chat/icons)
  const rShX = w * 0.56;
  const rShY = floorY - (isV ? 880 : 540) * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.30)';
  ctx.lineWidth = 1.8 * s;
  ctx.strokeRect(rShX, rShY, w * 0.34, 210 * s);
  line(ctx, rShX, rShY + 108 * s, rShX + w * 0.34, rShY + 108 * s, 'rgba(255,255,255,0.26)', 1.6 * s);

  // Side floor lamp casting warm amber glow behind couch
  const lampX = w * (isV ? 0.14 : 0.17);
  const lampBaseY = floorY - 30 * s;
  const shadeTopY = floorY - (isV ? 520 : 390) * s;
  // Soft floor/wall lamp halo
  drawAmberGlow(ctx, lampX, shadeTopY + 34 * s, w * (isV ? 0.44 : 0.28), desat ? 0.24 : 0.85, warmColor, desat);
  // Stand
  line(ctx, lampX, lampBaseY, lampX, shadeTopY + 58 * s, 'rgba(255,255,255,0.62)', 4.5 * s);
  ctx.strokeStyle = 'rgba(255,255,255,0.52)';
  ctx.lineWidth = 2.5 * s;
  ctx.beginPath();
  ctx.ellipse(lampX, lampBaseY, 44 * s, 12 * s, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Lamp shade glowing warm amber
  const sGrad = ctx.createLinearGradient(lampX, shadeTopY, lampX, shadeTopY + 78 * s);
  if (desat) {
    sGrad.addColorStop(0, '#EBEBF2');
    sGrad.addColorStop(1, '#82828C');
  } else {
    sGrad.addColorStop(0, '#FFF6CC');
    sGrad.addColorStop(0.55, warmColor);
    sGrad.addColorStop(1, '#C46810');
  }
  ctx.fillStyle = sGrad;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(lampX - 42 * s, shadeTopY);
  ctx.lineTo(lampX + 42 * s, shadeTopY);
  ctx.lineTo(lampX + 68 * s, shadeTopY + 80 * s);
  ctx.lineTo(lampX - 68 * s, shadeTopY + 80 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sleek dark couch silhouette behind stickmen with crisp rim-light highlights
  const cx = w * (isV ? 0.04 : 0.24);
  const cw = w * (isV ? 0.88 : 0.56);
  const seatTop = floorY - 110 * s;
  const backTop = floorY - 300 * s;
  ctx.fillStyle = '#070709';
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 2.8 * s;
  // Backrest
  ctx.beginPath();
  ctx.roundRect(cx + 28 * s, backTop, cw - 56 * s, 210 * s, 24 * s);
  ctx.fill();
  ctx.stroke();
  // Warm rim highlight along left top edge of couch backrest
  if (!desat) {
    line(ctx, cx + 48 * s, backTop + 2 * s, cx + cw * 0.42, backTop + 2 * s, rgba(AMBER_CORE, 0.72), 2.6 * s);
  }
  // Cushion divider
  line(ctx, cx + cw * 0.50, backTop + 20 * s, cx + cw * 0.50, seatTop, 'rgba(255,255,255,0.22)', 1.8 * s);
  // Seat deck
  ctx.fillStyle = '#09090C';
  ctx.beginPath();
  ctx.roundRect(cx, seatTop, cw, 118 * s, 18 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.52)';
  ctx.stroke();
  // Left & right armrests
  ctx.fillStyle = '#060608';
  ctx.beginPath();
  ctx.roundRect(cx - 10 * s, seatTop - 92 * s, 72 * s, 212 * s, 18 * s);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(cx + cw - 62 * s, seatTop - 92 * s, 72 * s, 212 * s, 18 * s);
  ctx.fill();
  ctx.stroke();

  // Foreground coffee table edge (bottom right) for crisp depth
  const tX = w * 0.66;
  const tY = floorY + (isV ? 160 : 88) * s;
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.moveTo(tX, tY);
  ctx.lineTo(w + 20, tY - 26 * s);
  ctx.lineTo(w + 20, tY + 28 * s);
  ctx.lineTo(tX + 12 * s, tY + 52 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  line(ctx, tX + 34 * s, tY + 48 * s, tX + 34 * s, h, 'rgba(255,255,255,0.34)', 4 * s);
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
  const wallTopY = floorY - (isV ? 1020 : 620) * s;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  // Corner lines & ceiling perspective
  line(ctx, cornerX, wallTopY, cornerX, floorY - 30 * s, 'rgba(255,255,255,0.22)', 2 * s);
  line(ctx, 0, wallTopY - 240 * s, cornerX, wallTopY, 'rgba(255,255,255,0.24)', 2 * s);
  line(ctx, cornerX, wallTopY, w, wallTopY - 120 * s, 'rgba(255,255,255,0.20)', 1.8 * s);
  line(ctx, 0, floorY + 90 * s, cornerX, floorY - 30 * s, 'rgba(255,255,255,0.28)', 2 * s);
  line(ctx, cornerX, floorY - 30 * s, w, floorY - 30 * s, 'rgba(255,255,255,0.24)', 1.8 * s);

  // Warm ambient glow from bedside lamp on left
  drawAmberGlow(ctx, w * 0.11, floorY - 340 * s, w * 0.46, desat ? 0.18 : 0.64, warmColor, desat);

  // String lights draped across upper walls (signature reference video mood!)
  drawStringLights(
    ctx,
    0,
    wallTopY - 120 * s,
    cornerX * 0.55,
    wallTopY + 125 * s,
    cornerX + 18 * s,
    wallTopY + 60 * s,
    7,
    6 * s,
    warmColor,
    desat,
  );
  drawStringLights(
    ctx,
    cornerX + 18 * s,
    wallTopY + 60 * s,
    w * 0.55,
    wallTopY + 170 * s,
    w * 0.72,
    wallTopY + 42 * s,
    5,
    5.5 * s,
    warmColor,
    desat,
  );

  // Open night window with city skyline & crescent moon on right wall
  const winX = w * (isV ? 0.56 : 0.62);
  const winY = floorY - (isV ? 880 : 540) * s;
  const winW = w * (isV ? 0.34 : 0.25);
  const winH = (isV ? 410 : 300) * s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  ctx.clip();
  // Night sky gradient
  const skyG = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  skyG.addColorStop(0, '#020308');
  skyG.addColorStop(0.65, '#070A16');
  skyG.addColorStop(1, '#101424');
  ctx.fillStyle = skyG;
  ctx.fillRect(winX, winY, winW, winH);

  // Stars
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  const starSeeds = [0.12, 0.24, 0.39, 0.55, 0.71, 0.85, 0.18, 0.62, 0.79];
  for (let i = 0; i < starSeeds.length; i++) {
    ctx.beginPath();
    ctx.arc(winX + winW * starSeeds[i], winY + winH * (0.08 + ((i * 0.11) % 0.36)), 1.6 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  drawCrescentMoon(ctx, winX + winW * 0.74, winY + winH * 0.22, 22 * s, desat);

  // Distant city skyline silhouettes with glowing warm amber apartment windows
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
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    // Warm lit tiny city windows
    const rowsW = Math.max(2, Math.floor(bh / (24 * s)));
    for (let r = 0; r < rowsW; r++) {
      for (let c = 0; c < 3; c++) {
        if ((bi * 7 + r * 3 + c * 5) % 4 === 0) {
          ctx.fillStyle = desat ? 'rgba(210,210,220,0.45)' : rgba(AMBER_GOLD, 0.85);
          ctx.fillRect(bx + (8 + c * 16) * s, by + (10 + r * 22) * s, 7 * s, 9 * s);
        }
      }
    }
  }
  ctx.restore();

  // Window frame, mullions & curtains
  ctx.strokeStyle = 'rgba(255,255,255,0.58)';
  ctx.lineWidth = 3 * s;
  ctx.strokeRect(winX, winY, winW, winH);
  line(ctx, winX + winW * 0.5, winY, winX + winW * 0.5, winY + winH, 'rgba(255,255,255,0.42)', 2.4 * s);
  line(ctx, winX, winY + winH * 0.52, winX + winW, winY + winH * 0.52, 'rgba(255,255,255,0.42)', 2.4 * s);
  // Curtain rod & draped side curtains
  line(ctx, winX - 42 * s, winY - 22 * s, winX + winW + 42 * s, winY - 22 * s, 'rgba(255,255,255,0.55)', 3 * s);
  for (const side of [-1, 1] as const) {
    const cx0 = side === -1 ? winX - 30 * s : winX + winW - 24 * s;
    ctx.fillStyle = '#070709';
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(cx0, winY - 22 * s);
    ctx.lineTo(cx0 + 54 * s, winY - 22 * s);
    ctx.quadraticCurveTo(cx0 + (side === -1 ? 42 : 12) * s, winY + winH * 0.55, cx0 + 58 * s, winY + winH + 40 * s);
    ctx.lineTo(cx0 - 6 * s, winY + winH + 40 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Floating wall shelf + books + cascading vine plant on left wall
  const fsX = w * 0.04;
  const fsY = floorY - (isV ? 740 : 470) * s;
  line(ctx, fsX, fsY, fsX + 190 * s, fsY + 42 * s, 'rgba(255,255,255,0.52)', 3 * s);
  // Books
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 1.6 * s;
    ctx.strokeRect(fsX + (14 + i * 22) * s, fsY - (62 - i * 4) * s, 18 * s, (62 - i * 2) * s);
  }
  // Potted vine plant
  ctx.fillStyle = '#08080A';
  ctx.strokeStyle = 'rgba(255,255,255,0.54)';
  ctx.fillRect(fsX + 126 * s, fsY - 30 * s, 40 * s, 48 * s);
  ctx.strokeRect(fsX + 126 * s, fsY - 30 * s, 40 * s, 48 * s);
  drawLeafVine(ctx, fsX + 148 * s, fsY - 22 * s, 210 * s, 18, s, desat, warmColor);

  // Small framed mountain sketch near center-left wall
  const fX = cornerX + 34 * s;
  const fY = floorY - (isV ? 660 : 430) * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 2 * s;
  ctx.strokeRect(fX, fY, 108 * s, 128 * s);
  ctx.beginPath();
  ctx.moveTo(fX + 12 * s, fY + 104 * s);
  ctx.lineTo(fX + 44 * s, fY + 54 * s);
  ctx.lineTo(fX + 68 * s, fY + 84 * s);
  ctx.lineTo(fX + 86 * s, fY + 62 * s);
  ctx.lineTo(fX + 98 * s, fY + 104 * s);
  ctx.stroke();

  // Bed in 3/4 perspective with subtle duvet crosshatch
  const bX = w * (isV ? 0.14 : 0.24);
  const bW = w * (isV ? 0.72 : 0.52);
  const bTop = floorY - 135 * s;
  ctx.fillStyle = '#08080A';
  ctx.strokeStyle = 'rgba(255,255,255,0.52)';
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  ctx.roundRect(bX, bTop, bW, 148 * s, 12 * s);
  ctx.fill();
  ctx.stroke();
  // Duvet crosshatch grid lines (matches reference crisp hand-drawn blanket)
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(bX + 6 * s, bTop + 6 * s, bW - 12 * s, 136 * s, 8 * s);
  ctx.clip();
  for (let gx = 0; gx < bW; gx += 46 * s) {
    line(ctx, bX + gx, bTop, bX + gx + 20 * s, bTop + 148 * s, 'rgba(255,255,255,0.14)', 1.2 * s);
  }
  for (let gy = 28 * s; gy < 140 * s; gy += 38 * s) {
    line(ctx, bX, bTop + gy, bX + bW, bTop + gy, 'rgba(255,255,255,0.14)', 1.2 * s);
  }
  ctx.restore();
  // Pillows
  ctx.fillStyle = '#0B0B0F';
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.beginPath();
  ctx.roundRect(bX + 22 * s, bTop - 38 * s, 136 * s, 54 * s, 16 * s);
  ctx.fill();
  ctx.stroke();

  // Floor rug under bed
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2 * s;
  ctx.strokeRect(bX - 18 * s, floorY + 26 * s, bW + 36 * s, 68 * s);

  // Nightstand & glowing woven table lamp on bottom left
  const nsX = w * 0.02;
  const nsY = floorY - 125 * s;
  ctx.fillStyle = '#060608';
  ctx.strokeStyle = 'rgba(255,255,255,0.52)';
  ctx.fillRect(nsX, nsY, 138 * s, 160 * s);
  ctx.strokeRect(nsX, nsY, 138 * s, 160 * s);
  line(ctx, nsX + 12 * s, nsY + 62 * s, nsX + 126 * s, nsY + 62 * s, 'rgba(255,255,255,0.34)', 1.6 * s);
  // Table lamp base & woven lattice shade glowing amber
  const tlX = nsX + 68 * s;
  const tlY = nsY - 102 * s;
  drawAmberGlow(ctx, tlX, tlY + 46 * s, 210 * s, desat ? 0.20 : 0.85, warmColor, desat);
  ctx.fillStyle = desat ? '#D6D6DF' : AMBER_GOLD;
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(tlX - 36 * s, tlY);
  ctx.lineTo(tlX + 36 * s, tlY);
  ctx.lineTo(tlX + 52 * s, tlY + 96 * s);
  ctx.lineTo(tlX - 52 * s, tlY + 96 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Lattice weave lines inside lamp
  for (let i = -2; i <= 2; i++) {
    line(ctx, tlX + i * 16 * s, tlY, tlX + i * 24 * s, tlY + 96 * s, '#201105', 1.4 * s);
  }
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

  // Perspective courtyard stone walkway
  drawPerspectiveTiles(
    ctx,
    w * 0.52,
    floorY - (isV ? 420 : 280) * s,
    floorY - 60 * s,
    h,
    w,
    5,
    8,
    0.16,
    { x: w * 0.34, y: floorY + 20 * s, r: w * 0.52, color: warmColor, desaturated: desat },
  );

  // Distant silhouette houses with warm amber lit windows
  const dHouses = [
    { x: w * 0.54, y: floorY - 380 * s, hw: 180 * s, hh: 300 * s },
    { x: w * 0.72, y: floorY - 430 * s, hw: 240 * s, hh: 350 * s },
  ];
  for (const dh of dHouses) {
    ctx.fillStyle = '#060608';
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.6 * s;
    ctx.fillRect(dh.x, dh.y, dh.hw, dh.hh);
    ctx.strokeRect(dh.x, dh.y, dh.hw, dh.hh);
    // Pitched roof outline
    ctx.beginPath();
    ctx.moveTo(dh.x - 16 * s, dh.y);
    ctx.lineTo(dh.x + dh.hw * 0.5, dh.y - 68 * s);
    ctx.lineTo(dh.x + dh.hw + 16 * s, dh.y);
    ctx.stroke();
    drawGlowingWindow(ctx, dh.x + 32 * s, dh.y + 62 * s, 48 * s, 56 * s, warmColor, desat, 2, 2);
    if (dh.hw > 200 * s) {
      drawGlowingWindow(ctx, dh.x + 118 * s, dh.y + 62 * s, 52 * s, 56 * s, warmColor, desat, 2, 2);
    }
  }

  // Distant curved streetlamp casting warm amber pool down the road
  drawVintageStreetlamp(ctx, w * 0.48, floorY - 40 * s, 380 * s, 1, 0.72 * s, warmColor, desat);

  // Left house facade with glowing window & wrought-iron wall lantern
  const facW = w * 0.25;
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.50)';
  ctx.lineWidth = 2.4 * s;
  ctx.fillRect(0, 0, facW, floorY + 20 * s);
  ctx.strokeRect(-2, -2, facW + 2, floorY + 22 * s);
  drawGlowingWindow(ctx, -12 * s, floorY - 680 * s, facW * 0.56, 260 * s, warmColor, desat, 2, 3);
  drawWallLantern(ctx, facW * 0.74, floorY - 610 * s, 1.05 * s, warmColor, desat);

  // Open wrought-iron double courtyard gate
  const drawGateLeaf = (px: number, leafW: number, dir: 1 | -1, tiltY: number) => {
    const gTop = floorY - 460 * s;
    const gBot = floorY - 8 * s;
    ctx.strokeStyle = 'rgba(255,255,255,0.62)';
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(px, gBot);
    ctx.lineTo(px, gTop);
    ctx.quadraticCurveTo(px + dir * leafW * 0.5, gTop - 68 * s, px + dir * leafW, gTop + tiltY);
    ctx.lineTo(px + dir * leafW, gBot + tiltY);
    ctx.lineTo(px, gBot);
    ctx.stroke();

    // Vertical spear bars
    for (let i = 1; i < 6; i++) {
      const f = i / 6;
      const bx = px + dir * leafW * f;
      const byTop = gTop - Math.sin(f * Math.PI) * 32 * s + tiltY * f;
      line(ctx, bx, gBot + tiltY * f, bx, byTop, 'rgba(255,255,255,0.44)', 2 * s);
    }
    // Horizontal crossbars
    line(ctx, px, gBot - 110 * s, px + dir * leafW, gBot - 110 * s + tiltY, 'rgba(255,255,255,0.48)', 2.2 * s);
    line(ctx, px, gTop + 120 * s, px + dir * leafW, gTop + 120 * s + tiltY, 'rgba(255,255,255,0.48)', 2.2 * s);
  };
  // Brick gate pillars
  ctx.fillStyle = '#07070A';
  ctx.fillRect(facW - 10 * s, floorY - 500 * s, 38 * s, 508 * s);
  ctx.strokeRect(facW - 10 * s, floorY - 500 * s, 38 * s, 508 * s);
  drawGateLeaf(facW + 28 * s, 118 * s, 1, 22 * s);
  drawGateLeaf(w * 0.90, 128 * s, -1, 18 * s);

  drawTreeBranchCorner(ctx, w, floorY - 900 * s, -1, 1.35 * s, desat, warmColor);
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
  const wallTopY = floorY - (isV ? 980 : 610) * s;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  // Corner walls & baseboards
  line(ctx, cornerX, wallTopY, cornerX, floorY - 26 * s, 'rgba(255,255,255,0.38)', 2.2 * s);
  line(ctx, 0, wallTopY - 220 * s, cornerX, wallTopY, 'rgba(255,255,255,0.38)', 2.2 * s);
  line(ctx, cornerX, wallTopY, w, wallTopY, 'rgba(255,255,255,0.36)', 2.2 * s);
  line(ctx, 0, floorY + 75 * s, cornerX, floorY - 26 * s, 'rgba(255,255,255,0.44)', 2.4 * s);
  line(ctx, cornerX, floorY - 26 * s, w, floorY - 26 * s, 'rgba(255,255,255,0.40)', 2.2 * s);

  // Left open doorway with subtle amber hall light spill
  const dX = w * 0.04;
  const dY = floorY - 560 * s;
  const dW = 195 * s;
  drawAmberGlow(ctx, dX + dW * 0.4, dY + 260 * s, 260 * s, desat ? 0.14 : 0.36, warmColor, desat);
  ctx.strokeStyle = 'rgba(255,255,255,0.52)';
  ctx.lineWidth = 2.6 * s;
  ctx.strokeRect(dX, dY, dW, 560 * s);
  line(ctx, dX + 24 * s, dY + 24 * s, dX + dW - 24 * s, dY + 24 * s, 'rgba(255,255,255,0.28)', 1.8 * s);
  line(ctx, dX + 24 * s, dY + 24 * s, dX + 24 * s, dY + 560 * s, 'rgba(255,255,255,0.28)', 1.8 * s);

  // Back wall hanging plant & mullioned window
  drawLeafVine(ctx, cornerX + 120 * s, floorY - 660 * s, 185 * s, 16, s, desat, warmColor);
  const wX = w * 0.68;
  const wY = floorY - 660 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 2.2 * s;
  ctx.strokeRect(wX, wY, 210 * s, 250 * s);
  line(ctx, wX + 105 * s, wY, wX + 105 * s, wY + 250 * s, 'rgba(255,255,255,0.26)', 1.8 * s);
  line(ctx, wX, wY + 125 * s, wX + 210 * s, wY + 125 * s, 'rgba(255,255,255,0.26)', 1.8 * s);

  // Hanging pendant lamp casting razor-sharp warm amber cone onto dining table!
  const pX = w * (isV ? 0.66 : 0.60);
  const pBulbY = floorY - (isV ? 690 : 470) * s;
  line(ctx, pX, 0, pX, pBulbY - 36 * s, 'rgba(255,255,255,0.55)', 2.4 * s);
  // Crisp cone of amber light
  const coneG = ctx.createLinearGradient(pX, pBulbY + 8 * s, pX, floorY - 60 * s);
  coneG.addColorStop(0, desat ? 'rgba(220,220,230,0.22)' : rgba(AMBER_GOLD, 0.34));
  coneG.addColorStop(0.7, desat ? 'rgba(180,180,190,0.08)' : rgba(warmColor, 0.14));
  coneG.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coneG;
  ctx.beginPath();
  ctx.moveTo(pX - 52 * s, pBulbY + 8 * s);
  ctx.lineTo(pX + 52 * s, pBulbY + 8 * s);
  ctx.lineTo(pX + 260 * s, floorY - 40 * s);
  ctx.lineTo(pX - 240 * s, floorY - 40 * s);
  ctx.closePath();
  ctx.fill();
  drawAmberGlow(ctx, pX, pBulbY + 12 * s, 210 * s, desat ? 0.22 : 0.85, warmColor, desat);
  // Dome shade
  ctx.fillStyle = '#070709';
  ctx.strokeStyle = 'rgba(255,255,255,0.80)';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.arc(pX, pBulbY + 6 * s, 54 * s, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = desat ? '#EFEFF5' : AMBER_CORE;
  ctx.beginPath();
  ctx.ellipse(pX, pBulbY + 6 * s, 50 * s, 9 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Perspective dining table + chairs in crisp white line-art
  const tX = w * 0.42;
  const tY = floorY - 195 * s;
  const tW = w * 0.56;
  ctx.fillStyle = '#070709';
  ctx.strokeStyle = 'rgba(255,255,255,0.62)';
  ctx.lineWidth = 2.8 * s;
  ctx.beginPath();
  ctx.moveTo(tX, tY + 26 * s);
  ctx.lineTo(tX + tW, tY);
  ctx.lineTo(tX + tW + 24 * s, tY + 95 * s);
  ctx.lineTo(tX - 18 * s, tY + 115 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Warm tabletop highlight pool directly below pendant lamp
  if (!desat) {
    ctx.fillStyle = rgba(warmColor, 0.22);
    ctx.beginPath();
    ctx.ellipse(pX, tY + 56 * s, 165 * s, 26 * s, -0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  // Legs
  line(ctx, tX + 20 * s, tY + 115 * s, tX + 20 * s, floorY + 90 * s, 'rgba(255,255,255,0.52)', 6 * s);
  line(ctx, tX + tW - 36 * s, tY + 95 * s, tX + tW - 36 * s, floorY + 80 * s, 'rgba(255,255,255,0.52)', 6 * s);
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

  // Night sky crescent moon (placed clear of upper-center headline) & stars
  drawCrescentMoon(ctx, w * 0.87, floorY - (isV ? 880 : 580) * s, 28 * s, desat);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(w * (0.28 + ((i * 0.067) % 0.68)), floorY - (isV ? 740 : 480) * s - ((i * 97) % 280) * s, (1.4 + (i % 2)) * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Left cafe brick facade + glowing amber window & awning
  const bW = w * 0.24;
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2.2 * s;
  ctx.fillRect(0, floorY - 760 * s, bW, 760 * s);
  ctx.strokeRect(-2, floorY - 760 * s, bW + 2, 760 * s);
  drawGlowingWindow(ctx, 18 * s, floorY - 470 * s, bW * 0.72, 230 * s, warmColor, desat, 2, 2);

  // Awning angled out from cafe
  ctx.fillStyle = '#08080A';
  ctx.strokeStyle = 'rgba(255,255,255,0.58)';
  ctx.beginPath();
  ctx.moveTo(0, floorY - 560 * s);
  ctx.lineTo(bW + 140 * s, floorY - 510 * s);
  ctx.lineTo(bW + 140 * s, floorY - 472 * s);
  ctx.lineTo(0, floorY - 510 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Double festive string light festoons curving across patio sky
  drawStringLights(ctx, bW, floorY - 680 * s, w * 0.56, floorY - 570 * s, w + 10, floorY - 660 * s, 8, 6.2 * s, warmColor, desat);
  drawStringLights(ctx, bW * 0.6, floorY - 560 * s, w * 0.50, floorY - 470 * s, w * 0.94, floorY - 560 * s, 6, 5.2 * s, warmColor, desat);

  // Distant crowd silhouettes along patio railing
  line(ctx, 0, floorY - 190 * s, w, floorY - 190 * s, 'rgba(255,255,255,0.22)', 2 * s);
  for (let i = 0; i < 11; i++) {
    const sx = w * (0.14 + i * 0.082);
    const sh = (92 + (i % 3) * 18) * s;
    ctx.fillStyle = 'rgba(22,22,28,0.85)';
    ctx.beginPath();
    ctx.arc(sx, floorY - 190 * s - sh * 0.72, 18 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(sx - 20 * s, floorY - 190 * s - sh * 0.52, 40 * s, sh * 0.56, 12 * s);
    ctx.fill();
  }

  // Round foreground bistro floor plane
  drawPerspectiveTiles(ctx, w * 0.5, floorY - 220 * s, floorY - 20 * s, h, w, 5, 6, 0.12, {
    x: w * 0.5,
    y: floorY + 80 * s,
    r: w * 0.54,
    color: warmColor,
    desaturated: desat,
  });

  drawTreeBranchCorner(ctx, 0, floorY - 940 * s, 1, 1.3 * s, desat, warmColor);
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

  // One-point perspective tiled alley road
  drawPerspectiveTiles(ctx, vx, vy, vy + 70 * s, h, w, 6, 10, 0.18, {
    x: vx + 120 * s,
    y: floorY - 40 * s,
    r: w * 0.58,
    color: warmColor,
    desaturated: desat,
  });

  // Left receding building facade
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.moveTo(0, floorY - 920 * s);
  ctx.lineTo(vx - 110 * s, vy - 180 * s);
  ctx.lineTo(vx - 110 * s, vy + 70 * s);
  ctx.lineTo(0, floorY + 120 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing amber lit apartment windows along left receding wall
  drawGlowingWindow(ctx, w * 0.06, floorY - 620 * s, 145 * s, 185 * s, warmColor, desat, 2, 3);
  drawGlowingWindow(ctx, w * 0.25, floorY - 470 * s, 96 * s, 130 * s, warmColor, desat, 2, 2);

  // Right receding building facade
  ctx.fillStyle = '#050507';
  ctx.strokeStyle = 'rgba(255,255,255,0.46)';
  ctx.beginPath();
  ctx.moveTo(w, floorY - 960 * s);
  ctx.lineTo(vx + 110 * s, vy - 200 * s);
  ctx.lineTo(vx + 110 * s, vy + 70 * s);
  ctx.lineTo(w, floorY + 140 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Grounded rooftop water tower silhouette with diagonal steel stilts & X-bracing
  const wtX = vx - 150 * s;
  const wtY = vy - 295 * s;
  const wtW = 68 * s;
  const wtH = 72 * s;
  const wtRoofLine = vy - 178 * s;
  ctx.fillStyle = '#040406';
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 2.0 * s;
  ctx.fillRect(wtX, wtY, wtW, wtH);
  ctx.strokeRect(wtX, wtY, wtW, wtH);
  ctx.beginPath();
  ctx.moveTo(wtX - 10 * s, wtY);
  ctx.lineTo(wtX + wtW * 0.5, wtY - 38 * s);
  ctx.lineTo(wtX + wtW + 10 * s, wtY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Tank bands
  line(ctx, wtX, wtY + 24 * s, wtX + wtW, wtY + 24 * s, 'rgba(255,255,255,0.28)', 1.2 * s);
  line(ctx, wtX, wtY + 50 * s, wtX + wtW, wtY + 50 * s, 'rgba(255,255,255,0.28)', 1.2 * s);
  // Steel stilts resting solidly on the left building roofline
  line(ctx, wtX + 8 * s, wtY + wtH, wtX + 2 * s, wtRoofLine, 'rgba(255,255,255,0.38)', 2.0 * s);
  line(ctx, wtX + wtW - 8 * s, wtY + wtH, wtX + wtW - 2 * s, wtRoofLine, 'rgba(255,255,255,0.38)', 2.0 * s);
  line(ctx, wtX + wtW * 0.5, wtY + wtH, wtX + wtW * 0.5, wtRoofLine, 'rgba(255,255,255,0.30)', 1.6 * s);
  // Cross-brace X
  line(ctx, wtX + 6 * s, wtY + wtH + 8 * s, wtX + wtW - 6 * s, wtRoofLine - 4 * s, 'rgba(255,255,255,0.26)', 1.2 * s);
  line(ctx, wtX + wtW - 6 * s, wtY + wtH + 8 * s, wtX + 6 * s, wtRoofLine - 4 * s, 'rgba(255,255,255,0.26)', 1.2 * s);

  // Overhead utility wires
  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(w * 0.10, floorY - 820 * s);
  ctx.quadraticCurveTo(vx, vy - 130 * s, w * 0.90, floorY - 780 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.16, floorY - 760 * s);
  ctx.quadraticCurveTo(vx, vy - 100 * s, w * 0.94, floorY - 710 * s);
  ctx.stroke();

  // Vintage streetlamps framing alley perspective
  drawVintageStreetlamp(ctx, w * 0.42, vy + 100 * s, 260 * s, 1, 0.56 * s, warmColor, desat);
  drawVintageStreetlamp(ctx, w * 0.90, floorY + 40 * s, 620 * s, -1, 1.05 * s, warmColor, desat);

  drawTreeBranchCorner(ctx, 0, floorY - 960 * s, 1, 1.4 * s, desat, warmColor);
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

  // Sidewalk perspective tiles
  drawPerspectiveTiles(ctx, w * 0.5, floorY - 180 * s, floorY - 24 * s, h, w, 5, 7, 0.14, {
    x: w * 0.72,
    y: floorY + 60 * s,
    r: w * 0.56,
    color: warmColor,
    desaturated: desat,
  });

  // Left cafe building & dark shopfront windows
  const shopW = w * 0.58;
  ctx.fillStyle = '#060608';
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = 2.4 * s;
  ctx.fillRect(0, floorY - 820 * s, shopW, 820 * s);
  ctx.strokeRect(-2, floorY - 820 * s, shopW + 2, 820 * s);
  // Warm interior glow inside cafe windows
  drawAmberGlow(ctx, shopW * 0.42, floorY - 340 * s, 260 * s, desat ? 0.14 : 0.34, warmColor, desat);
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.strokeRect(48 * s, floorY - 490 * s, shopW - 110 * s, 320 * s);

  // Classic striped scalloped cafe awning
  const awY = floorY - 620 * s;
  const awBot = floorY - 495 * s;
  ctx.fillStyle = '#0B0B0F';
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  ctx.moveTo(0, awY);
  ctx.lineTo(shopW + 76 * s, awY - 28 * s);
  ctx.lineTo(shopW + 132 * s, awBot);
  ctx.lineTo(0, awBot + 24 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  for (let i = 1; i <= 6; i++) {
    const f = i / 7;
    line(
      ctx,
      f * (shopW + 76 * s),
      awY - f * 28 * s,
      f * (shopW + 132 * s),
      awBot + (1 - f) * 24 * s,
      'rgba(255,255,255,0.42)',
      2.2 * s,
    );
  }

  // Round bistro table centered in foreground
  const tbX = w * 0.46;
  const tbY = floorY - 128 * s;
  line(ctx, tbX, tbY, tbX, floorY + 28 * s, 'rgba(255,255,255,0.58)', 7 * s);
  ctx.fillStyle = '#070709';
  ctx.strokeStyle = 'rgba(255,255,255,0.68)';
  ctx.lineWidth = 2.8 * s;
  ctx.beginPath();
  ctx.ellipse(tbX, tbY, 152 * s, 28 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Steaming coffee cup silhouette on table
  ctx.fillStyle = '#121216';
  ctx.fillRect(tbX + 42 * s, tbY - 26 * s, 24 * s, 22 * s);
  ctx.strokeRect(tbX + 42 * s, tbY - 26 * s, 24 * s, 22 * s);

  // Tall vintage wrought-iron streetlamp on the right casting dramatic amber light
  drawVintageStreetlamp(ctx, w * 0.88, floorY + 12 * s, 720 * s, -1, 1.05 * s, warmColor, desat);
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
