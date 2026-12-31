import type { CaptionWordState } from './captionChunks';

export type UnspokenVisualMode = 'motion_graphics' | 'hybrid' | 'illustrated';
export type UnspokenStylePalette = 'studio_light' | 'violet_glass' | 'noir_amber' | 'midnight_gold';
export type UnspokenStylePace = 'snappy' | 'cinematic' | 'calm';

export type MotionCardKind =
  | 'ui_action'
  | 'kinetic_hero'
  | 'pipeline_wave'
  | 'receipt_scroll'
  | 'notification'
  | 'steps'
  | 'comparison'
  | 'stat_counter'
  | 'quote_card'
  | 'checklist';

export interface MotionCardStepItem {
  label: string;
  detail?: string;
}

export interface MotionCardSpec {
  kind: MotionCardKind;
  eyebrow?: string;
  title: string;
  body?: string;
  /** Used by notification / receipt cards (e.g. "now", "$3,200") */
  meta?: string;
  /** Used by steps, checklist, pipeline_wave, or receipt_scroll cards (2-4 concise items) */
  items?: MotionCardStepItem[];
  /** Used by comparison cards */
  wrongText?: string;
  rightText?: string;
  wrongLabel?: string;
  rightLabel?: string;
  /** Used by ui_action interactive cursor-click card */
  actionBefore?: string;
  actionAfter?: string;
  /** Used by kinetic_hero to pop a bright/dark pill badge around the key phrase */
  highlightWord?: string;
  /** Used by stat_counter or receipt_scroll cards */
  statValue?: number;
  statPrefix?: string;
  statSuffix?: string;
  statProgress?: number;
  /** 'full_card' renders full HyperFrames coded stage; 'overlay' floats glass card over scene */
  variant?: 'full_card' | 'overlay';
  palette?: UnspokenStylePalette;
}

export interface UnspokenStyleProfile {
  name: string;
  visualMode: UnspokenVisualMode;
  palette: UnspokenStylePalette;
  pace: UnspokenStylePace;
  enableCinematicFx: boolean;
  voice: string;
  savedAt: string;
}

export const DEFAULT_UNSPOKEN_STYLE: UnspokenStyleProfile = {
  name: 'My style',
  visualMode: 'motion_graphics',
  palette: 'studio_light',
  pace: 'snappy',
  enableCinematicFx: true,
  voice: 'en-GB-RyanNeural',
  savedAt: '',
};

export interface MotionPaletteTokens {
  id: UnspokenStylePalette;
  label: string;
  isLight: boolean;
  bgTop: string;
  bgBottom: string;
  gridColor: string;
  cardBg: string;
  cardBorder: string;
  cardBorderStrong: string;
  cardShadow: string;
  surfaceSubtle: string;
  divider: string;
  accent: string;
  accentSoft: string;
  accentGlow: string;
  accentTextOnFill: string;
  textPrimary: string;
  textMuted: string;
  negativeBg: string;
  negativeBorder: string;
  negativeAccent: string;
  positiveBg: string;
  positiveAccent: string;
}

export const MOTION_PALETTES: Record<UnspokenStylePalette, MotionPaletteTokens> = {
  studio_light: {
    id: 'studio_light',
    label: 'Studio Light (HyperFrames)',
    isLight: true,
    bgTop: '#FAF9FE',
    bgBottom: '#EAE2FA',
    gridColor: 'rgba(124, 58, 237, 0.055)',
    cardBg: 'rgba(255, 255, 255, 0.96)',
    cardBorder: 'rgba(139, 92, 246, 0.22)',
    cardBorderStrong: 'rgba(124, 58, 237, 0.56)',
    cardShadow: 'rgba(88, 52, 168, 0.16)',
    surfaceSubtle: 'rgba(124, 58, 237, 0.07)',
    divider: 'rgba(17, 17, 26, 0.08)',
    accent: '#7C3AED',
    accentSoft: 'rgba(124, 58, 237, 0.13)',
    accentGlow: 'rgba(139, 92, 246, 0.22)',
    accentTextOnFill: '#FFFFFF',
    textPrimary: '#11111A',
    textMuted: 'rgba(54, 54, 74, 0.72)',
    negativeBg: 'rgba(254, 242, 242, 0.96)',
    negativeBorder: 'rgba(239, 68, 68, 0.34)',
    negativeAccent: '#DC2626',
    positiveBg: 'rgba(236, 253, 245, 0.95)',
    positiveAccent: '#16A34A',
  },
  violet_glass: {
    id: 'violet_glass',
    label: 'Violet Glass',
    isLight: false,
    bgTop: '#0E0A1D',
    bgBottom: '#040308',
    gridColor: 'rgba(168, 85, 247, 0.08)',
    cardBg: 'rgba(20, 15, 36, 0.90)',
    cardBorder: 'rgba(168, 85, 247, 0.34)',
    cardBorderStrong: 'rgba(196, 148, 255, 0.72)',
    cardShadow: 'rgba(147, 51, 234, 0.34)',
    surfaceSubtle: 'rgba(255, 255, 255, 0.06)',
    divider: 'rgba(255, 255, 255, 0.09)',
    accent: '#A855F7',
    accentSoft: 'rgba(168, 85, 247, 0.20)',
    accentGlow: 'rgba(147, 51, 234, 0.32)',
    accentTextOnFill: '#FFFFFF',
    textPrimary: '#FFFFFF',
    textMuted: 'rgba(226, 218, 245, 0.72)',
    negativeBg: 'rgba(32, 14, 26, 0.88)',
    negativeBorder: 'rgba(244, 114, 182, 0.38)',
    negativeAccent: '#FB7185',
    positiveBg: 'rgba(16, 40, 32, 0.86)',
    positiveAccent: '#22C55E',
  },
  noir_amber: {
    id: 'noir_amber',
    label: 'Noir Amber',
    isLight: false,
    bgTop: '#08080A',
    bgBottom: '#020203',
    gridColor: 'rgba(244, 227, 74, 0.055)',
    cardBg: 'rgba(16, 16, 20, 0.92)',
    cardBorder: 'rgba(255, 198, 92, 0.28)',
    cardBorderStrong: 'rgba(244, 227, 74, 0.65)',
    cardShadow: 'rgba(255, 188, 66, 0.24)',
    surfaceSubtle: 'rgba(255, 255, 255, 0.06)',
    divider: 'rgba(255, 255, 255, 0.09)',
    accent: '#F4E34A',
    accentSoft: 'rgba(244, 227, 74, 0.14)',
    accentGlow: 'rgba(255, 188, 66, 0.24)',
    accentTextOnFill: '#07080C',
    textPrimary: '#FFFFFF',
    textMuted: 'rgba(229, 229, 234, 0.68)',
    negativeBg: 'rgba(28, 16, 18, 0.88)',
    negativeBorder: 'rgba(239, 98, 98, 0.36)',
    negativeAccent: '#F87171',
    positiveBg: 'rgba(16, 36, 28, 0.86)',
    positiveAccent: '#34D399',
  },
  midnight_gold: {
    id: 'midnight_gold',
    label: 'Midnight Gold',
    isLight: false,
    bgTop: '#0B101B',
    bgBottom: '#04060B',
    gridColor: 'rgba(228, 194, 116, 0.06)',
    cardBg: 'rgba(15, 20, 32, 0.92)',
    cardBorder: 'rgba(228, 194, 116, 0.30)',
    cardBorderStrong: 'rgba(245, 215, 138, 0.72)',
    cardShadow: 'rgba(232, 198, 107, 0.24)',
    surfaceSubtle: 'rgba(255, 255, 255, 0.06)',
    divider: 'rgba(255, 255, 255, 0.09)',
    accent: '#E8C66B',
    accentSoft: 'rgba(232, 198, 107, 0.15)',
    accentGlow: 'rgba(232, 198, 107, 0.24)',
    accentTextOnFill: '#07090F',
    textPrimary: '#FFFFFF',
    textMuted: 'rgba(218, 224, 235, 0.70)',
    negativeBg: 'rgba(30, 18, 20, 0.88)',
    negativeBorder: 'rgba(248, 113, 113, 0.36)',
    negativeAccent: '#FCA5A5',
    positiveBg: 'rgba(16, 36, 28, 0.86)',
    positiveAccent: '#34D399',
  },
};

export const ALLOWED_STYLE_PALETTES: readonly UnspokenStylePalette[] = [
  'studio_light',
  'violet_glass',
  'noir_amber',
  'midnight_gold',
];

export const ALLOWED_VISUAL_MODES: readonly UnspokenVisualMode[] = [
  'motion_graphics',
  'hybrid',
  'illustrated',
];

export const ALLOWED_STYLE_PACES: readonly UnspokenStylePace[] = [
  'snappy',
  'cinematic',
  'calm',
];

export const ALLOWED_MOTION_CARD_KINDS: readonly MotionCardKind[] = [
  'ui_action',
  'kinetic_hero',
  'pipeline_wave',
  'receipt_scroll',
  'notification',
  'steps',
  'comparison',
  'stat_counter',
  'quote_card',
  'checklist',
];

export function sanitizeStylePalette(raw: unknown): UnspokenStylePalette | undefined {
  if (typeof raw === 'string' && (ALLOWED_STYLE_PALETTES as readonly string[]).includes(raw)) {
    return raw as UnspokenStylePalette;
  }
  return undefined;
}

export function sanitizeMotionCard(raw: unknown): MotionCardSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const kind = typeof obj.kind === 'string' && (ALLOWED_MOTION_CARD_KINDS as readonly string[]).includes(obj.kind)
    ? (obj.kind as MotionCardKind)
    : undefined;
  if (!kind) return undefined;
  const title = typeof obj.title === 'string' ? obj.title.replace(/\s+/g, ' ').trim().slice(0, 110) : '';
  if (!title && kind !== 'comparison') return undefined;

  const spec: MotionCardSpec = {
    kind,
    title: title || 'Comparison',
  };

  if (typeof obj.eyebrow === 'string' && obj.eyebrow.trim()) {
    spec.eyebrow = obj.eyebrow.replace(/\s+/g, ' ').trim().slice(0, 42);
  }
  if (typeof obj.body === 'string' && obj.body.trim()) {
    spec.body = obj.body.replace(/\s+/g, ' ').trim().slice(0, 180);
  }
  if (typeof obj.meta === 'string' && obj.meta.trim()) {
    spec.meta = obj.meta.replace(/\s+/g, ' ').trim().slice(0, 28);
  }
  if (typeof obj.actionBefore === 'string' && obj.actionBefore.trim()) {
    spec.actionBefore = obj.actionBefore.replace(/\s+/g, ' ').trim().slice(0, 36);
  }
  if (typeof obj.actionAfter === 'string' && obj.actionAfter.trim()) {
    spec.actionAfter = obj.actionAfter.replace(/\s+/g, ' ').trim().slice(0, 36);
  }
  if (typeof obj.highlightWord === 'string' && obj.highlightWord.trim()) {
    spec.highlightWord = obj.highlightWord.replace(/\s+/g, ' ').trim().slice(0, 32);
  }
  if (Array.isArray(obj.items)) {
    const cleanedItems = obj.items
      .slice(0, 4)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const label = typeof rec.label === 'string' ? rec.label.replace(/\s+/g, ' ').trim().slice(0, 72) : '';
        if (!label) return null;
        const detail = typeof rec.detail === 'string' && rec.detail.trim()
          ? rec.detail.replace(/\s+/g, ' ').trim().slice(0, 96)
          : undefined;
        return detail ? { label, detail } : { label };
      })
      .filter((v): v is MotionCardStepItem => v !== null);
    if (cleanedItems.length > 0) {
      spec.items = cleanedItems;
    }
  }
  if (typeof obj.wrongText === 'string' && obj.wrongText.trim()) {
    spec.wrongText = obj.wrongText.replace(/\s+/g, ' ').trim().slice(0, 96);
  }
  if (typeof obj.rightText === 'string' && obj.rightText.trim()) {
    spec.rightText = obj.rightText.replace(/\s+/g, ' ').trim().slice(0, 96);
  }
  if (typeof obj.wrongLabel === 'string' && obj.wrongLabel.trim()) {
    spec.wrongLabel = obj.wrongLabel.replace(/\s+/g, ' ').trim().slice(0, 24);
  }
  if (typeof obj.rightLabel === 'string' && obj.rightLabel.trim()) {
    spec.rightLabel = obj.rightLabel.replace(/\s+/g, ' ').trim().slice(0, 24);
  }
  if (typeof obj.statValue === 'number' && Number.isFinite(obj.statValue)) {
    spec.statValue = Math.max(-999999, Math.min(999999999, obj.statValue));
  }
  if (typeof obj.statPrefix === 'string' && obj.statPrefix.trim()) {
    spec.statPrefix = obj.statPrefix.trim().slice(0, 6);
  }
  if (typeof obj.statSuffix === 'string' && obj.statSuffix.trim()) {
    spec.statSuffix = obj.statSuffix.trim().slice(0, 12);
  }
  if (typeof obj.statProgress === 'number' && Number.isFinite(obj.statProgress)) {
    spec.statProgress = Math.max(0.05, Math.min(1, obj.statProgress));
  }
  if (obj.variant === 'full_card' || obj.variant === 'overlay') {
    spec.variant = obj.variant;
  }
  const palette = sanitizeStylePalette(obj.palette);
  if (palette) {
    spec.palette = palette;
  }
  return spec;
}

export function sanitizeUnspokenStyleProfile(raw: unknown): UnspokenStyleProfile {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_UNSPOKEN_STYLE };
  const obj = raw as Record<string, unknown>;
  const visualMode =
    typeof obj.visualMode === 'string' && (ALLOWED_VISUAL_MODES as readonly string[]).includes(obj.visualMode)
      ? (obj.visualMode as UnspokenVisualMode)
      : DEFAULT_UNSPOKEN_STYLE.visualMode;
  const palette = sanitizeStylePalette(obj.palette) ?? DEFAULT_UNSPOKEN_STYLE.palette;
  const pace =
    typeof obj.pace === 'string' && (ALLOWED_STYLE_PACES as readonly string[]).includes(obj.pace)
      ? (obj.pace as UnspokenStylePace)
      : DEFAULT_UNSPOKEN_STYLE.pace;
  return {
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 48) : DEFAULT_UNSPOKEN_STYLE.name,
    visualMode,
    palette,
    pace,
    enableCinematicFx: typeof obj.enableCinematicFx === 'boolean' ? obj.enableCinematicFx : true,
    voice: typeof obj.voice === 'string' && obj.voice.trim() ? obj.voice.trim().slice(0, 64) : DEFAULT_UNSPOKEN_STYLE.voice,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : '',
  };
}

export function unspokenStyleStorageKey(userId: string): string {
  return `unspoken_my_style_${userId || 'local'}`;
}

export function loadUnspokenStyleProfile(userId: string): UnspokenStyleProfile {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_UNSPOKEN_STYLE };
  try {
    const raw = localStorage.getItem(unspokenStyleStorageKey(userId));
    if (!raw) return { ...DEFAULT_UNSPOKEN_STYLE };
    return sanitizeUnspokenStyleProfile(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_UNSPOKEN_STYLE };
  }
}

export function saveUnspokenStyleProfile(userId: string, profile: UnspokenStyleProfile): UnspokenStyleProfile {
  const saved: UnspokenStyleProfile = {
    ...sanitizeUnspokenStyleProfile(profile),
    savedAt: new Date().toISOString(),
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(unspokenStyleStorageKey(userId), JSON.stringify(saved));
    } catch {
      /* negeer opslagfout */
    }
  }
  return saved;
}

export function paceToVideoTempo(pace: UnspokenStylePace): 'snel' | 'normaal' | 'rustig' {
  if (pace === 'snappy') return 'snel';
  if (pace === 'calm') return 'rustig';
  return 'normaal';
}

export function easeOutCubicMotion(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

export function easeOutBackMotion(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(clamped - 1, 3) + c1 * Math.pow(clamped - 1, 2);
}

export interface MotionCardFrameState {
  progress: number;
  enter: number;
  popScale: number;
  offsetY: number;
  activeStepCount: number;
  counterValue: number;
  barProgress: number;
  strikeProgress: number;
  checkProgress: number;
  cursorClicked: boolean;
  cursorT: number;
  clickRipple: number;
}

export function evaluateMotionCardState(spec: MotionCardSpec, rawProgress: number): MotionCardFrameState {
  const p = Math.max(0, Math.min(1, Number.isFinite(rawProgress) ? rawProgress : 0));
  const enter = easeOutCubicMotion(p / 0.24);
  const popScale = 0.96 + 0.04 * easeOutBackMotion(p / 0.30);
  const offsetY = (1 - enter) * 14;

  const itemCount = Math.max(1, spec.items?.length ?? 3);
  const revealSpan = 0.62;
  const perItem = revealSpan / itemCount;
  let activeStepCount = 0;
  for (let i = 0; i < itemCount; i++) {
    if (p >= 0.08 + i * perItem * 0.85) activeStepCount += 1;
  }

  const targetVal = spec.statValue ?? 100;
  const countT = easeOutCubicMotion((p - 0.05) / 0.65);
  const counterValue = targetVal * countT;
  const barProgress = (spec.statProgress ?? 0.78) * countT;

  const strikeProgress = easeOutCubicMotion((p - 0.16) / 0.34);
  const checkProgress = easeOutCubicMotion((p - 0.42) / 0.32);

  const cursorT = easeOutCubicMotion((p - 0.08) / 0.40);
  const cursorClicked = p >= 0.52;
  const clickRipple = cursorClicked ? Math.max(0, Math.min(1, (p - 0.52) / 0.26)) : 0;

  return {
    progress: p,
    enter,
    popScale,
    offsetY,
    activeStepCount,
    counterValue,
    barProgress,
    strikeProgress,
    checkProgress,
    cursorClicked,
    cursorT,
    clickRipple,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) {
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const consumed = lines.join(' ').split(/\s+/).length;
    if (consumed < words.length) {
      let last = lines[maxLines - 1];
      while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }
  return lines;
}

function drawCheckIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  progress: number,
  strokeColor: string,
  lineWidth: number,
): void {
  if (progress <= 0.02) return;
  const p1x = cx - radius * 0.48;
  const p1y = cy + radius * 0.02;
  const p2x = cx - radius * 0.12;
  const p2y = cy + radius * 0.38;
  const p3x = cx + radius * 0.52;
  const p3y = cy - radius * 0.34;

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(p1x, p1y);
  if (progress <= 0.45) {
    const u = progress / 0.45;
    ctx.lineTo(p1x + (p2x - p1x) * u, p1y + (p2y - p1y) * u);
  } else {
    const u = (progress - 0.45) / 0.55;
    ctx.lineTo(p2x, p2y);
    ctx.lineTo(p2x + (p3x - p2x) * u, p2y + (p3y - p2y) * u);
  }
  ctx.stroke();
  ctx.restore();
}

function drawPointerCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  isLightStage: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 44);
  ctx.lineTo(11, 34);
  ctx.lineTo(20, 50);
  ctx.lineTo(27, 46);
  ctx.lineTo(18, 30);
  ctx.lineTo(32, 30);
  ctx.closePath();
  ctx.fillStyle = isLightStage ? '#11111A' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = isLightStage ? '#FFFFFF' : '#11111A';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawAtmosphericBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: MotionPaletteTokens,
  progress: number,
  isOverlay: boolean,
): void {
  if (isOverlay) {
    ctx.fillStyle = 'rgba(4, 4, 8, 0.56)';
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient glow breathing softly behind the card
  const glowY = height * (0.36 + Math.sin(progress * Math.PI) * 0.04);
  const rad = ctx.createRadialGradient(
    width * 0.5,
    glowY,
    Math.min(width, height) * 0.04,
    width * 0.5,
    glowY,
    Math.max(width, height) * 0.58,
  );
  rad.addColorStop(0, palette.accentGlow);
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  // Crisp HyperFrames-style architectural grid drifting slowly
  const spacing = Math.max(44, Math.round(Math.min(width, height) * 0.075));
  const drift = progress * spacing * 0.35;
  ctx.save();
  ctx.strokeStyle = palette.gridColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -spacing; x < width + spacing; x += spacing) {
    const gx = Math.round(x + drift * 0.3) + 0.5;
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
  }
  for (let y = -spacing; y < height + spacing; y += spacing) {
    const gy = Math.round(y + drift) + 0.5;
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
  }
  ctx.stroke();
  ctx.restore();
}

export interface DrawMotionCardOptions {
  spec: MotionCardSpec;
  progress: number;
  width: number;
  height: number;
  fallbackPalette?: UnspokenStylePalette;
  isOverlay?: boolean;
}

export function drawMotionCardToContext(
  ctx: CanvasRenderingContext2D,
  opts: DrawMotionCardOptions,
): void {
  const { spec, width, height } = opts;
  const paletteKey = spec.palette ?? opts.fallbackPalette ?? 'studio_light';
  const pal = MOTION_PALETTES[paletteKey] ?? MOTION_PALETTES.studio_light;
  const isVertical = height >= width;
  const isOverlay = Boolean(opts.isOverlay ?? spec.variant === 'overlay');
  const st = evaluateMotionCardState(spec, opts.progress);

  const fontStack = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  const u = Math.min(width, height) / 1080;

  ctx.save();
  drawAtmosphericBackdrop(ctx, width, height, pal, st.progress, isOverlay);

  // Keep full cards centered safely above subtitles; keep overlay cards in upper third
  const cardW = isVertical ? width * 0.85 : width * 0.62;
  const centerX = width * 0.5;
  const centerY = isOverlay
    ? (isVertical ? height * 0.24 : height * 0.30)
    : (isVertical ? height * 0.42 : height * 0.46);

  ctx.globalAlpha = Math.min(1, 0.9 + st.enter * 0.1);
  ctx.translate(centerX, centerY + st.offsetY);
  ctx.scale(st.popScale, st.popScale);

  const padX = 48 * u;
  const padY = 42 * u;
  const radius = 34 * u;

  const drawGlassSurface = (
    w: number,
    h: number,
    yCenterOffset = 0,
    borderColor = pal.cardBorder,
    bgColor = pal.cardBg,
  ) => {
    const x = -w * 0.5;
    const y = yCenterOffset - h * 0.5;
    ctx.save();
    ctx.shadowColor = pal.cardShadow;
    ctx.shadowBlur = pal.isLight ? 48 * u : 42 * u;
    ctx.shadowOffsetY = pal.isLight ? 16 * u : 0;
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = Math.max(1.5, 2.4 * u);
    ctx.stroke();

    if (!pal.isLight) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = Math.max(1, 1.5 * u);
      ctx.beginPath();
      ctx.moveTo(x + radius, y + 1.5);
      ctx.lineTo(x + w - radius, y + 1.5);
      ctx.stroke();
    }
    ctx.restore();
    return { x, y, w, h };
  };

  if (spec.kind === 'ui_action') {
    const titleFont = `800 ${Math.round(50 * u)}px ${fontStack}`;
    const bodyFont = `500 ${Math.round(33 * u)}px ${fontStack}`;
    ctx.font = titleFont;
    const titleLines = wrapTextLines(ctx, spec.title, cardW - padX * 2, 2);
    ctx.font = bodyFont;
    const bodyLines = spec.body ? wrapTextLines(ctx, spec.body, cardW - padX * 2, 2) : [];
    const btnH = 88 * u;
    const cardH =
      padY * 2 +
      68 * u +
      titleLines.length * 60 * u +
      bodyLines.length * 44 * u +
      (bodyLines.length > 0 ? 16 * u : 0) +
      30 * u +
      btnH;

    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);
    const left = box.x + padX;
    let curY = box.y + padY;

    // Eyebrow dot + tag + status pill on right
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(left + 12 * u, curY + 18 * u, 10 * u, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `700 ${Math.round(25 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText((spec.eyebrow || 'ACTION').toUpperCase(), left + 34 * u, curY + 18 * u);

    if (spec.meta) {
      ctx.font = `600 ${Math.round(24 * u)}px ${fontStack}`;
      const mw = ctx.measureText(spec.meta).width + 26 * u;
      drawRoundedRectPath(ctx, box.x + box.w - padX - mw, curY - 2 * u, mw, 40 * u, 20 * u);
      ctx.fillStyle = pal.accentSoft;
      ctx.fill();
      ctx.fillStyle = pal.accent;
      ctx.textAlign = 'center';
      ctx.fillText(spec.meta, box.x + box.w - padX - mw * 0.5, curY + 18 * u);
    }

    curY += 64 * u;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = titleFont;
    ctx.fillStyle = pal.textPrimary;
    for (const line of titleLines) {
      ctx.fillText(line, left, curY);
      curY += 60 * u;
    }

    if (bodyLines.length > 0) {
      curY += 10 * u;
      ctx.font = bodyFont;
      ctx.fillStyle = pal.textMuted;
      for (const line of bodyLines) {
        ctx.fillText(line, left, curY);
        curY += 44 * u;
      }
    }

    // Interactive CTA button flipping on cursor click
    const btnY = box.y + box.h - padY - btnH;
    const btnW = box.w - padX * 2;
    const btnX = left;
    const clickPulse =
      st.cursorClicked && st.progress < 0.62
        ? 0.96 + 0.04 * Math.abs(Math.sin((st.progress - 0.52) * 30))
        : 1.0;

    ctx.save();
    ctx.translate(btnX + btnW * 0.5, btnY + btnH * 0.5);
    ctx.scale(clickPulse, clickPulse);
    drawRoundedRectPath(ctx, -btnW * 0.5, -btnH * 0.5, btnW, btnH, 24 * u);
    ctx.fillStyle = st.cursorClicked ? pal.accent : pal.negativeBg;
    ctx.fill();
    if (!st.cursorClicked) {
      ctx.strokeStyle = pal.negativeBorder;
      ctx.lineWidth = Math.max(1.5, 2 * u);
      ctx.stroke();
    }

    const label = st.cursorClicked
      ? spec.actionAfter || 'Done'
      : spec.actionBefore || 'Tap to switch';
    ctx.font = `800 ${Math.round(34 * u)}px ${fontStack}`;
    ctx.fillStyle = st.cursorClicked ? pal.accentTextOnFill : pal.negativeAccent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1 * u);
    ctx.restore();

    // Click ripple & animated cursor
    const targetX = btnX + btnW * 0.72;
    const targetY = btnY + btnH * 0.58;
    if (st.clickRipple > 0 && st.clickRipple < 1) {
      ctx.save();
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = (1 - st.clickRipple) * 0.65;
      ctx.lineWidth = Math.max(2, 4 * u);
      ctx.beginPath();
      ctx.arc(targetX, targetY, (18 + st.clickRipple * 68) * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const cursorX = box.x + box.w + 48 * u - (box.x + box.w + 48 * u - targetX) * st.cursorT;
    const cursorY = box.y + box.h + 52 * u - (box.y + box.h + 52 * u - targetY) * st.cursorT;
    drawPointerCursor(ctx, cursorX, cursorY, 1.05 * u, pal.isLight);
  } else if (spec.kind === 'kinetic_hero') {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (spec.eyebrow) {
      ctx.font = `700 ${Math.round(28 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.accent;
      ctx.fillText(spec.eyebrow.toUpperCase(), 0, -210 * u);
    }

    const heroFont = `800 ${Math.round((isVertical ? 70 : 58) * u)}px ${fontStack}`;
    ctx.font = heroFont;
    const lines = wrapTextLines(ctx, spec.title, cardW * 0.96, 3);
    const lineH = (isVertical ? 88 : 74) * u;
    let curY = -((lines.length - 1) * lineH) * 0.5 - (spec.highlightWord ? 54 * u : 0);

    for (let i = 0; i < lines.length; i++) {
      const rawLt = easeOutCubicMotion((st.progress - i * 0.09) / 0.26);
      const lt = i === 0 ? Math.max(0.92, rawLt) : Math.max(0.24, rawLt);
      ctx.save();
      ctx.globalAlpha = Math.min(1, lt);
      ctx.translate(0, (1 - lt) * 14 * u);
      ctx.fillStyle = pal.textPrimary;
      ctx.fillText(lines[i], 0, curY);
      ctx.restore();
      curY += lineH;
    }

    if (spec.highlightWord) {
      const pillT = easeOutBackMotion((st.progress - 0.18) / 0.30);
      const pillW = Math.max(260 * u, ctx.measureText(spec.highlightWord).width + 120 * u);
      const pillH = 122 * u;
      const py = curY + 46 * u;
      ctx.save();
      ctx.translate(0, py);
      ctx.scale(Math.max(0.7, pillT), Math.max(0.7, pillT));
      ctx.shadowColor = pal.accentGlow;
      ctx.shadowBlur = 46 * u;
      drawRoundedRectPath(ctx, -pillW * 0.5, -pillH * 0.5, pillW, pillH, 28 * u);
      ctx.fillStyle = pal.isLight ? '#11111A' : pal.accent;
      ctx.fill();
      ctx.font = `900 ${Math.round((isVertical ? 68 : 56) * u)}px ${fontStack}`;
      ctx.fillStyle = pal.isLight ? '#FFFFFF' : pal.accentTextOnFill;
      ctx.fillText(spec.highlightWord, 0, 2 * u);
      ctx.restore();
    }

    if (spec.body) {
      ctx.font = `600 ${Math.round(33 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(wrapTextLines(ctx, spec.body, cardW * 0.94, 1)[0] || '', 0, 224 * u);
    }
  } else if (spec.kind === 'pipeline_wave') {
    const items = (spec.items && spec.items.length > 0
      ? spec.items
      : [
          { label: 'Script', detail: spec.title },
          { label: 'Voice', detail: 'Deep British narration' },
          { label: 'Animation', detail: 'Synced 30fps coded graphics' },
        ]
    ).slice(0, 3);

    const rowH = 112 * u;
    const waveH = 104 * u;
    const cardH = padY * 2 + 124 * u + waveH + items.length * rowH;
    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(25 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.eyebrow || 'CODE TO VIDEO').toUpperCase(), box.x + padX, box.y + padY);
    ctx.font = `800 ${Math.round(44 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText(wrapTextLines(ctx, spec.title, box.w - padX * 2, 1)[0] || '', box.x + padX, box.y + padY + 32 * u);

    // Animated waveform strip
    const waveY = box.y + padY + 100 * u;
    const waveW = box.w - padX * 2;
    drawRoundedRectPath(ctx, box.x + padX, waveY, waveW, waveH, 22 * u);
    ctx.fillStyle = pal.surfaceSubtle;
    ctx.fill();

    const barCount = 28;
    const barGap = waveW / (barCount + 1);
    for (let i = 0; i < barCount; i++) {
      const ratio = i / (barCount - 1);
      const isLit = ratio <= st.progress * 1.05;
      const amp = 0.25 + 0.72 * Math.abs(Math.sin(st.progress * 10 + i * 0.65) * Math.cos(i * 0.37));
      const bh = Math.max(14 * u, waveH * 0.68 * amp);
      const bx = box.x + padX + barGap * (i + 0.8);
      const by = waveY + (waveH - bh) * 0.5;
      drawRoundedRectPath(ctx, bx, by, Math.max(5 * u, barGap * 0.46), bh, 4 * u);
      ctx.fillStyle = isLit ? pal.accent : pal.cardBorder;
      ctx.fill();
    }

    // Pipeline status rows
    let ry = waveY + waveH + 24 * u;
    for (let i = 0; i < items.length; i++) {
      const doneAt = 0.22 + i * 0.24;
      const rowT = easeOutCubicMotion((st.progress - doneAt * 0.4) / 0.22);
      const isDone = st.progress >= doneAt;
      if (i > 0) {
        ctx.strokeStyle = pal.divider;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(box.x + padX, ry);
        ctx.lineTo(box.x + box.w - padX, ry);
        ctx.stroke();
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0.22, rowT);
      const cy = ry + rowH * 0.5;
      const icx = box.x + padX + 24 * u;
      ctx.fillStyle = isDone ? pal.positiveBg : pal.surfaceSubtle;
      ctx.beginPath();
      ctx.arc(icx, cy, 22 * u, 0, Math.PI * 2);
      ctx.fill();
      if (isDone) {
        drawCheckIcon(ctx, icx, cy, 17 * u, Math.min(1, (st.progress - doneAt) / 0.14), pal.positiveAccent, Math.max(2.5, 4 * u));
      }
      ctx.font = `700 ${Math.round(32 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(items[i].label, icx + 42 * u, cy - (items[i].detail ? 15 * u : 0));
      if (items[i].detail) {
        ctx.font = `500 ${Math.round(25 * u)}px ${fontStack}`;
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(wrapTextLines(ctx, items[i].detail || '', box.w - padX * 2 - 90 * u, 1)[0] || '', icx + 42 * u, cy + 20 * u);
      }
      ctx.restore();
      ry += rowH;
    }
  } else if (spec.kind === 'receipt_scroll') {
    const items = (spec.items && spec.items.length > 0
      ? spec.items
      : [
          { label: 'Script & storyboard', detail: '€0.00' },
          { label: 'Coded motion graphics', detail: '€0.00' },
          { label: 'Captions & sound mix', detail: '€0.00' },
        ]
    ).slice(0, 4);

    const rowH = 92 * u;
    const totalBoxH = 128 * u;
    const cardH = padY * 2 + 104 * u + items.length * rowH + totalBoxH;
    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(25 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.eyebrow || 'BREAKDOWN').toUpperCase(), box.x + padX, box.y + padY);
    ctx.font = `800 ${Math.round(46 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText(wrapTextLines(ctx, spec.title, box.w - padX * 2, 1)[0] || '', box.x + padX, box.y + padY + 32 * u);

    let ry = box.y + padY + 104 * u;
    for (let i = 0; i < items.length; i++) {
      const lt = easeOutCubicMotion((st.progress - i * 0.1) / 0.24);
      ctx.save();
      ctx.globalAlpha = Math.max(0.16, lt);
      ctx.translate(0, (1 - lt) * 18 * u);
      ctx.strokeStyle = pal.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(box.x + padX, ry);
      ctx.lineTo(box.x + box.w - padX, ry);
      ctx.stroke();

      ctx.font = `600 ${Math.round(31 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(wrapTextLines(ctx, items[i].label, box.w * 0.58, 1)[0] || '', box.x + padX, ry + rowH * 0.5);

      ctx.font = `700 ${Math.round(31 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'right';
      ctx.fillText(items[i].detail || 'Included', box.x + box.w - padX, ry + rowH * 0.5);
      ctx.restore();
      ry += rowH;
    }

    // Highlighted bottom total strip
    const sumY = ry + 14 * u;
    const sumPop = easeOutBackMotion((st.progress - 0.32) / 0.32);
    ctx.save();
    ctx.translate(0, sumY + (totalBoxH - 14 * u) * 0.5);
    ctx.scale(0.96 + 0.04 * sumPop, 0.96 + 0.04 * sumPop);
    drawRoundedRectPath(ctx, box.x + padX, -(totalBoxH - 14 * u) * 0.5, box.w - padX * 2, totalBoxH - 14 * u, 22 * u);
    ctx.fillStyle = pal.accentSoft;
    ctx.fill();
    ctx.font = `700 ${Math.round(30 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.rightLabel || 'Total cost', box.x + padX + 26 * u, 0);

    ctx.font = `900 ${Math.round(48 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.textAlign = 'right';
    ctx.fillText(spec.meta || '€0.00', box.x + box.w - padX - 26 * u, 2 * u);
    ctx.restore();
  } else if (spec.kind === 'notification') {
    const titleFont = `700 ${Math.round(52 * u)}px ${fontStack}`;
    const bodyFont = `500 ${Math.round(35 * u)}px ${fontStack}`;
    ctx.font = titleFont;
    const titleLines = wrapTextLines(ctx, spec.title, cardW - padX * 2, 2);
    ctx.font = bodyFont;
    const bodyLines = spec.body ? wrapTextLines(ctx, spec.body, cardW - padX * 2, 3) : [];
    const cardH = Math.max(290 * u, padY * 2 + 78 * u + titleLines.length * 64 * u + bodyLines.length * 46 * u + (bodyLines.length > 0 ? 18 * u : 0));

    // Animated ring pulse around card
    const pulse = (st.progress * 1.4) % 1;
    ctx.save();
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha = (1 - pulse) * 0.34;
    ctx.lineWidth = Math.max(1.5, 3 * u);
    drawRoundedRectPath(ctx, -cardW * 0.5 - pulse * 26 * u, -cardH * 0.5 - pulse * 26 * u, cardW + pulse * 52 * u, cardH + pulse * 52 * u, radius + pulse * 14 * u);
    ctx.stroke();
    ctx.restore();

    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);
    const left = box.x + padX;
    let curY = box.y + padY;

    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(left + 16 * u, curY + 18 * u, 13 * u, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `700 ${Math.round(27 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText((spec.eyebrow || 'SIGNAL').toUpperCase(), left + 44 * u, curY + 19 * u);

    ctx.font = `500 ${Math.round(26 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = 'right';
    ctx.fillText(spec.meta || 'now', box.x + box.w - padX, curY + 19 * u);

    curY += 68 * u;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = titleFont;
    ctx.fillStyle = pal.textPrimary;
    for (const line of titleLines) {
      ctx.fillText(line, left, curY);
      curY += 64 * u;
    }

    if (bodyLines.length > 0) {
      curY += 12 * u;
      ctx.font = bodyFont;
      ctx.fillStyle = pal.textMuted;
      for (const line of bodyLines) {
        ctx.fillText(line, left, curY);
        curY += 46 * u;
      }
    }
  } else if (spec.kind === 'steps') {
    const items = (spec.items && spec.items.length > 0
      ? spec.items
      : [
          { label: spec.title, detail: spec.body },
          { label: 'Stay calm', detail: 'Pause before reacting.' },
          { label: 'Own the frame', detail: 'Silence speaks loudest.' },
        ]
    ).slice(0, 4);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const headerH = 92 * u;
    const rowH = (isVertical ? 148 : 112) * u;
    const gap = 24 * u;
    const totalH = headerH + items.length * rowH + (items.length - 1) * gap;
    let curY = -totalH * 0.5;

    ctx.font = `700 ${Math.round(28 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.eyebrow || 'SYSTEM').toUpperCase(), 0, curY);
    ctx.font = `800 ${Math.round(52 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText(spec.title, 0, curY + 34 * u);
    curY += headerH + 18 * u;

    for (let i = 0; i < items.length; i++) {
      const revealStart = 0.06 + i * (0.58 / items.length);
      const rawLocalT = easeOutCubicMotion((st.progress - revealStart) / 0.22);
      const localT = i === 0 ? Math.max(0.92, rawLocalT) : rawLocalT;
      if (localT > 0.01) {
        const isActive = i === Math.max(0, st.activeStepCount - 1);
        const focusScale = isActive ? 1.03 : 0.985;
        ctx.save();
        ctx.globalAlpha = Math.min(1, localT) * (isActive ? 1 : 0.86);
        ctx.translate((1 - localT) * -32 * u, 0);
        ctx.scale(focusScale, focusScale);
        const box = drawGlassSurface(
          cardW,
          rowH,
          curY + rowH * 0.5,
          isActive ? pal.cardBorderStrong : pal.cardBorder,
        );

        const badgeSize = 62 * u;
        const bx = box.x + 30 * u;
        const by = box.y + (box.h - badgeSize) * 0.5;
        drawRoundedRectPath(ctx, bx, by, badgeSize, badgeSize, 18 * u);
        ctx.fillStyle = isActive ? pal.accent : pal.accentSoft;
        ctx.fill();

        ctx.font = `800 ${Math.round(32 * u)}px ${fontStack}`;
        ctx.fillStyle = isActive ? pal.accentTextOnFill : pal.accent;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), bx + badgeSize * 0.5, by + badgeSize * 0.5 + 1 * u);

        const tx = bx + badgeSize + 28 * u;
        ctx.textAlign = 'left';
        ctx.font = `700 ${Math.round(38 * u)}px ${fontStack}`;
        ctx.fillStyle = pal.textPrimary;
        const maxTW = box.w - (tx - box.x) - 34 * u;
        if (items[i].detail) {
          ctx.fillText(wrapTextLines(ctx, items[i].label, maxTW, 1)[0] || '', tx, box.y + box.h * 0.36);
          ctx.font = `500 ${Math.round(28 * u)}px ${fontStack}`;
          ctx.fillStyle = pal.textMuted;
          ctx.fillText(wrapTextLines(ctx, items[i].detail || '', maxTW, 1)[0] || '', tx, box.y + box.h * 0.68);
        } else {
          ctx.fillText(wrapTextLines(ctx, items[i].label, maxTW, 1)[0] || '', tx, box.y + box.h * 0.5);
        }
        ctx.restore();
      }
      curY += rowH + gap;
    }
  } else if (spec.kind === 'comparison') {
    const gap = 36 * u;
    const subH = (isVertical ? 260 : 210) * u;
    const headerH = 88 * u;
    const totalH = headerH + subH * 2 + gap;
    let curY = -totalH * 0.5;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 ${Math.round(48 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText(spec.title, 0, curY);
    curY += headerH;

    const wrongBox = drawGlassSurface(cardW, subH, curY + subH * 0.5, pal.negativeBorder, pal.negativeBg);
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(26 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.negativeAccent;
    ctx.fillText((spec.wrongLabel || 'MOST PEOPLE').toUpperCase(), wrongBox.x + padX, wrongBox.y + 34 * u);

    ctx.font = `700 ${Math.round(40 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.isLight ? 'rgba(17, 17, 26, 0.78)' : 'rgba(255, 255, 255, 0.78)';
    const wrongLines = wrapTextLines(ctx, spec.wrongText || 'Chase who walked away.', wrongBox.w - padX * 2, 2);
    let wy = wrongBox.y + 88 * u;
    for (const line of wrongLines) {
      const mW = ctx.measureText(line).width;
      ctx.fillText(line, wrongBox.x + padX, wy);
      if (st.strikeProgress > 0.02) {
        ctx.save();
        ctx.strokeStyle = pal.negativeAccent;
        ctx.lineWidth = Math.max(3, 5 * u);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(wrongBox.x + padX, wy + 22 * u);
        ctx.lineTo(wrongBox.x + padX + mW * st.strikeProgress, wy + 22 * u);
        ctx.stroke();
        ctx.restore();
      }
      wy += 54 * u;
    }

    curY += subH + gap;

    const rightReveal = easeOutCubicMotion((st.progress - 0.24) / 0.28);
    ctx.save();
    ctx.globalAlpha = Math.max(0.18, rightReveal);
    ctx.translate(0, (1 - rightReveal) * 28 * u);
    const rightBox = drawGlassSurface(cardW, subH, curY + subH * 0.5, pal.cardBorderStrong);
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(26 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.rightLabel || 'HIGH STANDARD').toUpperCase(), rightBox.x + padX, rightBox.y + 34 * u);

    ctx.font = `700 ${Math.round(42 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    const rightLines = wrapTextLines(ctx, spec.rightText || 'Value who stayed beside you.', rightBox.w - padX * 2 - 72 * u, 2);
    let ry = rightBox.y + 88 * u;
    for (const line of rightLines) {
      ctx.fillText(line, rightBox.x + padX, ry);
      ry += 54 * u;
    }

    const badgeR = 30 * u;
    const bcx = rightBox.x + rightBox.w - padX - badgeR * 0.5;
    const bcy = rightBox.y + rightBox.h * 0.52;
    ctx.fillStyle = pal.accentSoft;
    ctx.beginPath();
    ctx.arc(bcx, bcy, badgeR, 0, Math.PI * 2);
    ctx.fill();
    drawCheckIcon(ctx, bcx, bcy, badgeR * 0.65, st.checkProgress, pal.accent, Math.max(3, 5 * u));
    ctx.restore();
  } else if (spec.kind === 'stat_counter') {
    const cardH = (isVertical ? 520 : 410) * u;
    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(28 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.eyebrow || 'THE REALITY').toUpperCase(), 0, box.y + 72 * u);

    const roundedVal = Math.round(st.counterValue);
    const numStr = `${spec.statPrefix || ''}${roundedVal.toLocaleString('en-US')}${spec.statSuffix || ''}`;
    ctx.font = `800 ${Math.round((isVertical ? 148 : 118) * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText(numStr, 0, box.y + box.h * 0.42);

    ctx.font = `700 ${Math.round(42 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    const tLines = wrapTextLines(ctx, spec.title, box.w - padX * 2, 2);
    let ty = box.y + box.h * 0.66;
    for (const line of tLines) {
      ctx.fillText(line, 0, ty);
      ty += 50 * u;
    }

    const barW = box.w - padX * 2;
    const barH = 22 * u;
    const barX = -barW * 0.5;
    const barY = box.y + box.h - 72 * u;
    drawRoundedRectPath(ctx, barX, barY, barW, barH, barH * 0.5);
    ctx.fillStyle = pal.surfaceSubtle;
    ctx.fill();

    const fillW = Math.max(barH, barW * st.barProgress);
    drawRoundedRectPath(ctx, barX, barY, fillW, barH, barH * 0.5);
    ctx.fillStyle = pal.accent;
    ctx.fill();
  } else if (spec.kind === 'quote_card') {
    const qFont = `800 ${Math.round((isVertical ? 58 : 48) * u)}px ${fontStack}`;
    ctx.font = qFont;
    const lines = wrapTextLines(ctx, spec.title, cardW - padX * 2 - 36 * u, 4);
    const lineH = (isVertical ? 76 : 64) * u;
    const cardH = Math.max(340 * u, padY * 2 + 80 * u + lines.length * lineH + (spec.body ? 56 * u : 0));
    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);

    const barX = box.x + padX - 8 * u;
    const barTop = box.y + padY + 4 * u;
    const fullBarH = box.h - padY * 2 - 8 * u;
    drawRoundedRectPath(ctx, barX, barTop, 9 * u, fullBarH * Math.max(0.15, st.enter), 4.5 * u);
    ctx.fillStyle = pal.accent;
    ctx.fill();

    const textX = barX + 38 * u;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(26 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.eyebrow || 'UNSPOKEN RULE').toUpperCase(), textX, barTop);

    ctx.font = qFont;
    ctx.fillStyle = pal.textPrimary;
    let qy = barTop + 56 * u;
    for (let i = 0; i < lines.length; i++) {
      const rawLineT = easeOutCubicMotion((st.progress - i * 0.12) / 0.28);
      const lineT = i === 0 ? Math.max(0.92, rawLineT) : Math.max(0.24, rawLineT);
      ctx.save();
      ctx.globalAlpha = Math.min(1, lineT);
      ctx.translate(0, (1 - lineT) * 14 * u);
      ctx.fillText(lines[i], textX, qy);
      ctx.restore();
      qy += lineH;
    }

    if (spec.body) {
      ctx.font = `500 ${Math.round(30 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(wrapTextLines(ctx, spec.body, box.w - (textX - box.x) - padX, 1)[0] || '', textX, qy + 12 * u);
    }
  } else if (spec.kind === 'checklist') {
    const items = (spec.items && spec.items.length > 0
      ? spec.items
      : [
          { label: 'Notice who stays' },
          { label: 'Stop chasing silence' },
          { label: 'Protect your energy' },
        ]
    ).slice(0, 4);

    const rowH = 112 * u;
    const headerH = 104 * u;
    const cardH = padY * 2 + headerH + items.length * rowH;
    const box = drawGlassSurface(cardW, cardH, 0, pal.cardBorderStrong);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(26 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText((spec.eyebrow || 'CHECKLIST').toUpperCase(), box.x + padX, box.y + padY);
    ctx.font = `800 ${Math.round(46 * u)}px ${fontStack}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText(spec.title, box.x + padX, box.y + padY + 34 * u);

    let ry = box.y + padY + headerH;
    for (let i = 0; i < items.length; i++) {
      const startT = 0.08 + i * (0.58 / items.length);
      const rawRowT = easeOutCubicMotion((st.progress - startT) / 0.24);
      const rowT = i === 0 ? Math.max(0.88, rawRowT) : rawRowT;
      const chkT = easeOutCubicMotion((st.progress - (startT + 0.10)) / 0.22);

      if (i > 0) {
        ctx.strokeStyle = pal.divider;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(box.x + padX, ry);
        ctx.lineTo(box.x + box.w - padX, ry);
        ctx.stroke();
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0.14, rowT);
      ctx.translate((1 - rowT) * -28 * u, 0);

      const cx = box.x + padX + 26 * u;
      const cy = ry + rowH * 0.5;
      ctx.fillStyle = chkT > 0.1 ? pal.accentSoft : pal.surfaceSubtle;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = chkT > 0.1 ? pal.accent : pal.cardBorder;
      ctx.lineWidth = Math.max(1.5, 2.2 * u);
      ctx.stroke();
      drawCheckIcon(ctx, cx, cy, 18 * u, chkT, pal.accent, Math.max(2.5, 4.2 * u));

      ctx.font = `700 ${Math.round(36 * u)}px ${fontStack}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.textBaseline = 'middle';
      ctx.fillText(
        wrapTextLines(ctx, items[i].label, box.w - padX * 2 - 78 * u, 1)[0] || '',
        cx + 46 * u,
        cy,
      );
      ctx.restore();
      ry += rowH;
    }
  }

  ctx.restore();
}

export function drawSubtitleChunkToContext(
  ctx: CanvasRenderingContext2D,
  words: CaptionWordState[],
  width: number,
  height: number,
  isVertical: boolean,
  isDevilScene = false,
): void {
  if (!Array.isArray(words) || words.length === 0) return;
  const u = Math.min(width, height) / 1080;
  const fontSize = Math.round((isVertical ? 82 : 66) * u);
  const gap = Math.round(24 * u);
  const fontStack = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  const y = isVertical ? height * 0.79 : height * 0.87;

  ctx.save();
  ctx.font = `900 ${fontSize}px ${fontStack}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const upper = words.map((w) => ({
    text: String(w.word || '').toUpperCase(),
    active: Boolean(w.active),
  }));
  const widths = upper.map((w) => ctx.measureText(w.text).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, upper.length - 1);

  let curX = (width - totalW) * 0.5;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(6, Math.round(14 * u));

  for (let i = 0; i < upper.length; i++) {
    const item = upper[i];
    ctx.strokeText(item.text, curX, y);
    ctx.fillStyle = item.active ? (isDevilScene ? '#A855F7' : '#F4E34A') : '#FFFFFF';
    ctx.fillText(item.text, curX, y);
    curX += widths[i] + gap;
  }
  ctx.restore();
}

export interface StyleableBeatLike {
  say: string;
  title?: string;
  contrastTone?: string;
  sceneImageId?: string;
  stylePalette?: UnspokenStylePalette;
  motionCard?: MotionCardSpec;
  [key: string]: unknown;
}

const CODED_STYLE_SEQUENCE: readonly MotionCardKind[] = [
  'ui_action',
  'kinetic_hero',
  'steps',
  'comparison',
  'stat_counter',
  'pipeline_wave',
  'receipt_scroll',
  'quote_card',
];

function buildStyledCardForBeat(
  beat: StyleableBeatLike,
  idx: number,
  total: number,
  style: UnspokenStyleProfile,
  variant: 'full_card' | 'overlay',
): MotionCardSpec {
  const existing = beat.motionCard;
  if (existing) {
    return {
      ...existing,
      palette: style.palette,
      variant,
    };
  }
  const kind =
    beat.contrastTone === 'wrong'
      ? 'comparison'
      : idx === 0
        ? 'ui_action'
        : idx === total - 1
          ? 'receipt_scroll'
          : CODED_STYLE_SEQUENCE[idx % CODED_STYLE_SEQUENCE.length];
  const headline = (beat.title || beat.say || 'Unspoken Standard').trim();
  const shortSay = String(beat.say || '').trim();
  const words = shortSay.split(/\s+/).filter(Boolean);
  const punchWord = (words[words.length - 1] || 'FREE').replace(/[^a-zA-Z0-9-]/g, '').toUpperCase() || 'RULE';

  const base: MotionCardSpec = {
    kind,
    eyebrow: idx === 0 ? 'UNSPOKEN HOOK' : idx === total - 1 ? 'ZERO COST RULE' : 'BEHAVIOR CODE',
    title: headline.length > 4 ? headline : shortSay.slice(0, 64),
    body: shortSay.slice(0, 140),
    palette: style.palette,
    variant,
  };

  if (kind === 'ui_action') {
    base.meta = idx === 0 ? 'now' : `${idx + 1}/${total}`;
    base.actionBefore = 'React fast';
    base.actionAfter = 'Stay silent';
  } else if (kind === 'kinetic_hero') {
    base.highlightWord = punchWord.slice(0, 14);
  } else if (kind === 'comparison') {
    base.wrongLabel = 'MOST PEOPLE';
    base.wrongText = shortSay.slice(0, 72) || 'Fill every quiet second.';
    base.rightLabel = 'HIGH STANDARD';
    base.rightText = 'Hold calm silence and let actions speak.';
  } else if (kind === 'stat_counter') {
    base.statValue = 87;
    base.statSuffix = '%';
    base.statProgress = 0.87;
  } else if (kind === 'receipt_scroll') {
    base.meta = '€0.00';
    base.rightLabel = 'Total cost';
    base.items = [
      { label: words.slice(0, 4).join(' ') || 'Script & storyboard', detail: '€0.00' },
      { label: words.slice(4, 8).join(' ') || 'Coded animations', detail: 'Included' },
      { label: words.slice(8, 12).join(' ') || 'Captions & sound', detail: 'Ready' },
    ];
  } else if (kind === 'steps' || kind === 'checklist' || kind === 'pipeline_wave') {
    base.items = [
      { label: words.slice(0, 4).join(' ') || 'Notice the room', detail: 'Step 1' },
      { label: words.slice(4, 8).join(' ') || 'Pause three seconds', detail: 'Step 2' },
      { label: words.slice(8, 12).join(' ') || 'Speak with intent', detail: 'Step 3' },
    ];
  } else if (kind === 'notification') {
    base.meta = 'now';
  }

  return base;
}

export function applyUnspokenStyleToBeats<T extends StyleableBeatLike>(
  beats: T[],
  rawStyle: UnspokenStyleProfile,
): T[] {
  const style = sanitizeUnspokenStyleProfile(rawStyle);
  const total = Math.max(1, beats.length);
  return beats.map((beat, idx) => {
    const next: T = {
      ...beat,
      stylePalette: style.palette,
    };
    if (style.visualMode === 'illustrated') {
      delete next.motionCard;
      return next;
    }
    if (style.visualMode === 'motion_graphics') {
      delete next.sceneImageId;
      next.motionCard = buildStyledCardForBeat(beat, idx, total, style, 'full_card');
      return next;
    }
    // hybrid: keep illustration + overlay motion cards on alternating beats
    if (beat.motionCard || idx % 2 === 0) {
      next.motionCard = buildStyledCardForBeat(beat, idx, total, style, 'overlay');
    } else {
      delete next.motionCard;
    }
    return next;
  });
}

