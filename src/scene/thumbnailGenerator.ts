import { drawCanvasProp, drawPictogramFigureToContext, drawRoundedRectPath } from './canvasRenderer';
import { defaultEmotionForPose, getPoseGeometry, poseShouldMirrorOnRight } from './poses';
import { GRAIN_DOTS, STAGE_ACCENT, STAGE_BG_COLOR } from './stageLayout';
import { BeatEmotion, BeatProp, PoseName, VideoFormat } from './types';

export type ThumbnailVariant = 'spotlight' | 'duel' | 'poster' | 'cinema' | 'editorial' | 'halo';

export const THUMBNAIL_VARIANTS: Array<{ id: ThumbnailVariant; label: string; description: string }> = [
  { id: 'spotlight', label: 'Spotlight', description: 'Groot figuur in gele lichtbundel met krachtige kop' },
  { id: 'duel', label: 'Contrast', description: 'Twee figuren met gele pijl voor spanning of keuze' },
  { id: 'poster', label: 'Poster', description: 'Extra grote titel met dramatische close-up onderaan' },
  { id: 'cinema', label: 'Cinema', description: 'Filmische letterbox-balken met gouden horizon-gloed' },
  { id: 'editorial', label: 'Editorial', description: 'Magazine-indeling met verticale accentbalk, ideaal voor lange titels' },
  { id: 'halo', label: 'Halo', description: 'Stralend rond tegenlicht achter figuur en symbool' },
];

export interface ThumbnailRenderOptions {
  title: string;
  format: VideoFormat;
  variant?: ThumbnailVariant;
  prop?: BeatProp;
  pose?: PoseName;
  emotion?: BeatEmotion;
  scriptHint?: string;
}

export interface ThumbnailDimensions {
  width: number;
  height: number;
}

export interface ThumbnailDefaults {
  variant: ThumbnailVariant;
  prop: BeatProp;
  pose: PoseName;
  emotion: BeatEmotion;
}

export interface WrappedThumbnailTitle {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  accentLineIndex: number;
}

/**
 * Exact video frame resolution for the generated standalone thumbnail.
 */
export function getThumbnailDimensions(format: VideoFormat): ThumbnailDimensions {
  return format === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
}

/**
 * Sanitizes a video title into a safe downloadable PNG filename.
 */
export function sanitizeThumbnailFilename(title: string, format: VideoFormat): string {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const dim = format === '16:9' ? '16x9' : '9x16';
  return `${base || 'video'}_thumbnail_${dim}.png`;
}

/**
 * Infers a fitting standalone thumbnail style, pose, emotion, and yellow icon
 * directly from title and script text (independent of any video beat).
 */
export function inferThumbnailDefaults(title: string, script = ''): ThumbnailDefaults {
  const text = `${title} ${script}`.toLowerCase();

  let prop: BeatProp = 'exclamation';
  let pose: PoseName = 'point';
  let variant: ThumbnailVariant = 'spotlight';

  if (/(knuffel|kus|zoen|hug|kiss|romant)/.test(text)) {
    variant = 'halo';
  } else if (/(ruzie|bekvecht|vecht|vuist|klap|argue|fight|punch)/.test(text)) {
    variant = 'duel';
  } else if (/(hij|zij|partner|relatie|vriend|afstand|negeren|vs|tegenover|verschil|conflict|manipul)/.test(text)) {
    variant = 'duel';
  } else if (/(geheim|waarheid|nooit|stop|fout|echte reden|let op|pas op|schok)/.test(text)) {
    variant = 'poster';
  } else if (title.trim().split(/\s+/).length >= 9) {
    variant = 'editorial';
  }

  if (/(knuffel|omhelz|hug|embrace)/.test(text)) {
    prop = 'heart';
    pose = 'hug';
  } else if (/(kus|zoen|kiss)/.test(text)) {
    prop = 'heart';
    pose = 'kiss';
  } else if (/(vuist|slaan|klap|gevecht|fight|punch|brawl)/.test(text)) {
    prop = 'fist';
    pose = 'punch';
  } else if (/(ruzie|bekvecht|schreeuw|argue|yell|shout)/.test(text)) {
    prop = 'flame';
    pose = 'argue';
  } else if (/(breuk|hartzeer|gebroken|afwijz|broken heart|breakup)/.test(text)) {
    prop = 'broken_heart';
    pose = 'facepalm';
  } else if (/(kroon|respect|status|leider|koning|crown|leader)/.test(text)) {
    prop = 'crown';
    pose = 'arms_crossed';
  } else if (/(geld|waarde|verdien|rijk|money|price|value|rich)/.test(text)) {
    prop = 'money';
    pose = 'explain';
  } else if (/(rode vlag|red flag|waarschuwing|gevaar|danger)/.test(text)) {
    prop = 'warning';
    pose = 'shield_pose';
  } else if (/(doel|focus|precies|target|goal)/.test(text)) {
    prop = 'target';
    pose = 'point';
  } else if (/(slot|gesloten|verborgen|lock|hidden)/.test(text)) {
    prop = 'lock';
    pose = 'think';
  } else if (/(bliksem|energie|snel|doorbraak|lightning|energy)/.test(text)) {
    prop = 'lightning';
    pose = 'celebrate';
  } else if (/(balans|keuze|eerlijk|vergelijk|balance|scale|choice)/.test(text)) {
    prop = 'scale';
    pose = 'shrug';
  } else if (/(ster|talent|beste|uitblink|star|shine)/.test(text)) {
    prop = 'star';
    pose = 'celebrate';
  } else if (/(brein|psycholog|mindset|gedacht|brain|mind)/.test(text)) {
    prop = 'brain';
    pose = 'think';
  } else if (/(\?|waarom|hoe|wat als|twijfel|vraag|why|how)/.test(text)) {
    prop = 'question';
    pose = 'think';
  } else if (/(geheim|idee|inzicht|truc|slim|secret|tip|ontdek|hack)/.test(text)) {
    prop = 'lightbulb';
    pose = 'explain';
  } else if (/(liefde|hart|gevoel|aantrekk|relatie|vertrouw|love|crush)/.test(text)) {
    prop = 'heart';
    pose = 'lean_in';
  } else if (/(grens|bescherm|nee zeggen|shield|toxic|narcis)/.test(text)) {
    prop = 'shield';
    pose = 'shield_pose';
  } else if (/(tijd|wacht|minuut|seconde|uur|geduld|clock|wait|time)/.test(text)) {
    prop = 'clock';
    pose = 'think';
  } else if (/(oog|kijk|merk|signaal|lichaamstaal|zie|notice|eye|read)/.test(text)) {
    prop = 'eye';
    pose = 'lean_in';
  } else if (/(zeg|gesprek|antwoord|stilte|praten|zin|say|talk|text)/.test(text)) {
    prop = 'speech';
    pose = 'talk';
  } else if (/(stap|groei|beter|niveau|resultaat|gewoonte|step|habit)/.test(text)) {
    prop = 'steps';
    pose = 'point';
  } else if (/(stop|fout|nooit|mistake|shock|negeer)/.test(text)) {
    prop = 'exclamation';
    pose = 'hands_up';
  }

  const emotion = defaultEmotionForPose(pose);
  return { variant, prop, pose, emotion };
}

function greedyWrapWords(words: string[], maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Wraps the ENTIRE video title without EVER dropping or truncating words with "...".
 * Dynamically scales font size and line count so both punchy 3-word hooks and long
 * multi-sentence titles fit crisply inside the safe headline region above the figure.
 */
export function wrapThumbnailTitle(
  rawTitle: string,
  format: VideoFormat,
  variant: ThumbnailVariant = 'spotlight',
): WrappedThumbnailTitle {
  const clean = rawTitle.replace(/\s+/g, ' ').trim();
  const isVertical = format === '9:16';
  const { width, height } = getThumbnailDimensions(format);

  if (!clean) {
    return {
      lines: [],
      fontSize: isVertical ? 96 : 86,
      lineHeight: isVertical ? 108 : 96,
      accentLineIndex: 0,
    };
  }

  const words = clean.split(' ');
  const isEditorial = variant === 'editorial';
  const safeWidth = width * (isEditorial ? (isVertical ? 0.8 : 0.56) : isVertical ? 0.88 : 0.84);
  const maxBlockHeight = height * (
    isVertical
      ? variant === 'poster' || variant === 'editorial'
        ? 0.36
        : variant === 'cinema'
          ? 0.28
          : 0.32
      : variant === 'poster' || variant === 'editorial'
        ? 0.56
        : 0.36
  );

  const baseMaxFont = isVertical
    ? variant === 'poster'
      ? 110
      : variant === 'editorial'
        ? 94
        : 98
    : variant === 'poster'
      ? 106
      : variant === 'editorial'
        ? 90
        : 92;

  const baseChars = isVertical
    ? variant === 'poster'
      ? 12
      : isEditorial
        ? 15
        : 14
    : variant === 'poster'
      ? 17
      : isEditorial
        ? 19
        : 22;

  // Test candidate wrap widths from bold/punchy up to compact/multi-line and pick the largest readable font
  let bestLines: string[] = [clean];
  let bestFont = 30;
  const maxCharsFloor = Math.max(baseChars, Math.ceil(clean.length / 6));
  const longestWord = words.reduce((m, w) => Math.max(m, w.length), 1);

  for (let chars = Math.max(baseChars, longestWord); chars <= Math.max(maxCharsFloor, 46); chars += 2) {
    const candidateLines = greedyWrapWords(words, chars);
    const longestLen = candidateLines.reduce((m, l) => Math.max(m, l.length), 1);
    const fitW = Math.floor(safeWidth / Math.max(1, longestLen * 0.59));
    const fitH = Math.floor(maxBlockHeight / Math.max(1, candidateLines.length * 1.12));
    const candidateFont = Math.min(baseMaxFont, fitW, fitH);
    if (candidateFont > bestFont || (candidateFont === bestFont && candidateLines.length < bestLines.length)) {
      bestFont = candidateFont;
      bestLines = candidateLines;
    }
  }

  const fontSize = Math.max(30, bestFont);
  const lineHeight = Math.round(fontSize * 1.12);
  const accentLineIndex = bestLines.length >= 2 ? bestLines.length - 1 : 0;

  return { lines: bestLines, fontSize, lineHeight, accentLineIndex };
}

/**
 * Relative luminance WCAG contrast ratio helper (for verifying title legibility at 120px width).
 */
export function computeContrastRatio(hexFg: string, hexBg: string): number {
  const lum = (hex: string): number => {
    const clean = hex.replace('#', '');
    const rgb = [0, 2, 4].map((idx) => {
      const c = parseInt(clean.slice(idx, idx + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const l1 = Math.max(lum(hexFg), lum(hexBg));
  const l2 = Math.min(lum(hexFg), lum(hexBg));
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 10) / 10;
}

function drawStaticFigure(
  ctx: CanvasRenderingContext2D,
  pose: PoseName,
  emotion: BeatEmotion,
  x: number,
  y: number,
  scale: number,
  facing: 1 | -1 = 1,
  eyeOffsetOverride?: number,
  localFrame = 22,
): void {
  const geo = getPoseGeometry(pose, localFrame);
  const eyeOff = eyeOffsetOverride !== undefined ? eyeOffsetOverride : (geo.eyeOffsetX ?? 0);
  drawPictogramFigureToContext(ctx, {
    pose,
    geo,
    emotion,
    x,
    y,
    scale,
    facing,
    eyeOff,
    localFrame,
    isTalking: Boolean(geo.forceTalking),
    eyesClosed: Boolean(geo.eyesClosed),
    glowColor: 'rgba(244, 227, 74, 0.34)',
    glowBlur: 28,
  });
}

function drawFilmGrainAndVignette(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = 64;
  tileCanvas.height = 64;
  const tileCtx = tileCanvas.getContext('2d');
  if (tileCtx) {
    for (const d of GRAIN_DOTS) {
      tileCtx.fillStyle = d.light ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.08)';
      tileCtx.fillRect(d.x, d.y, 1.5, 1.5);
    }
    const pat = ctx.createPattern(tileCanvas, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, width, height);
    }
  }

  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.scale(width * 0.78, height * 0.78);
  const vig = ctx.createRadialGradient(0, 0, 0.48, 0, 0, 1);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.76)');
  ctx.fillStyle = vig;
  ctx.fillRect(-1.5, -1.5, 3, 3);
  ctx.restore();
}

function drawPropBadge(
  ctx: CanvasRenderingContext2D,
  prop: BeatProp,
  propX: number,
  propY: number,
  propScale: number,
  ringRadius: number,
  isVertical: boolean,
): void {
  if (prop === 'none') return;
  ctx.save();
  ctx.fillStyle = 'rgba(244, 227, 74, 0.13)';
  ctx.strokeStyle = 'rgba(244, 227, 74, 0.46)';
  ctx.lineWidth = isVertical ? 5 : 4;
  ctx.beginPath();
  ctx.arc(propX, propY, ringRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  drawCanvasProp(ctx, {
    kind: prop,
    x: propX,
    y: propY,
    scale: propScale,
    opacity: 1,
  });
}

/**
 * Renders a standalone high-contrast thumbnail in the exact format of the video
 * (1080×1920 for 9:16 or 1920×1080 for 16:9), with the ENTIRE video title rendered clearly.
 */
export function renderCustomThumbnail(
  ctx: CanvasRenderingContext2D,
  options: ThumbnailRenderOptions,
): void {
  const { width, height } = getThumbnailDimensions(options.format);
  const isVertical = options.format === '9:16';
  const inferred = inferThumbnailDefaults(options.title, options.scriptHint ?? '');
  const variant = options.variant ?? inferred.variant;
  const prop = options.prop ?? inferred.prop;
  const pose = options.pose ?? inferred.pose;
  const emotion = options.emotion ?? defaultEmotionForPose(pose);
  const wrapped = wrapThumbnailTitle(options.title, options.format, variant);

  ctx.save();
  ctx.fillStyle = STAGE_BG_COLOR;
  ctx.fillRect(0, 0, width, height);

  // Backdrop by style
  if (variant === 'duel') {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.56, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, height);
    ctx.lineTo(width * 0.44, height);
    ctx.closePath();
    const splitGrad = ctx.createLinearGradient(width * 0.45, 0, width, height);
    splitGrad.addColorStop(0, 'rgba(244, 227, 74, 0.14)');
    splitGrad.addColorStop(0.55, 'rgba(217, 155, 38, 0.08)');
    splitGrad.addColorStop(1, 'rgba(7, 8, 12, 0.0)');
    ctx.fillStyle = splitGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(244, 227, 74, 0.35)';
    ctx.lineWidth = isVertical ? 5 : 4;
    ctx.beginPath();
    ctx.moveTo(width * 0.56, 0);
    ctx.lineTo(width * 0.44, height);
    ctx.stroke();
    ctx.restore();
  } else if (variant === 'poster') {
    ctx.save();
    ctx.translate(width * 0.5, isVertical ? height * 0.58 : height * 0.62);
    ctx.scale(width * 0.68, height * 0.48);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, 'rgba(244, 227, 74, 0.28)');
    halo.addColorStop(0.5, 'rgba(217, 155, 38, 0.08)');
    halo.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(244, 227, 74, 0.55)';
    ctx.lineWidth = isVertical ? 10 : 8;
    ctx.lineCap = 'square';
    const m = isVertical ? 48 : 44;
    const len = isVertical ? 76 : 64;
    const corners: Array<[number, number, number, number]> = [
      [m, m, 1, 1],
      [width - m, m, -1, 1],
      [m, height - m, 1, -1],
      [width - m, height - m, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * len, cy);
      ctx.stroke();
    }
    ctx.restore();
  } else if (variant === 'cinema') {
    // Horizon golden glow + subtle atmospheric bands
    ctx.save();
    const horY = isVertical ? height * 0.82 : height * 0.84;
    const horGrad = ctx.createLinearGradient(0, horY - height * 0.48, 0, height);
    horGrad.addColorStop(0, 'rgba(7, 8, 12, 0)');
    horGrad.addColorStop(0.75, 'rgba(244, 227, 74, 0.16)');
    horGrad.addColorStop(1, 'rgba(217, 155, 38, 0.05)');
    ctx.fillStyle = horGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else if (variant === 'editorial') {
    // Crisp magazine vertical accent stripe + subtle soft dot grid panel
    ctx.save();
    const stripeX = isVertical ? width * 0.06 : width * 0.055;
    const stripeTop = isVertical ? height * 0.08 : height * 0.14;
    const stripeH = isVertical ? Math.min(height * 0.36, wrapped.lines.length * wrapped.lineHeight + 36) : height * 0.72;
    ctx.fillStyle = STAGE_ACCENT;
    drawRoundedRectPath(ctx, stripeX, stripeTop, isVertical ? 14 : 16, stripeH, 8);
    ctx.fill();

    const sideGrad = ctx.createLinearGradient(width * 0.45, 0, width, 0);
    sideGrad.addColorStop(0, 'rgba(244, 227, 74, 0)');
    sideGrad.addColorStop(1, 'rgba(244, 227, 74, 0.11)');
    ctx.fillStyle = sideGrad;
    ctx.fillRect(width * 0.45, 0, width * 0.55, height);
    ctx.restore();
  } else if (variant === 'halo') {
    // Concentric radiant circular backdrop behind figure
    const cx = isVertical ? width * 0.5 : width * 0.58;
    const cy = isVertical ? height * 0.66 : height * 0.6;
    ctx.save();
    const radGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, isVertical ? 540 : 460);
    radGrad.addColorStop(0, 'rgba(244, 227, 74, 0.28)');
    radGrad.addColorStop(0.55, 'rgba(244, 227, 74, 0.09)');
    radGrad.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = radGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(244, 227, 74, 0.32)';
    ctx.lineWidth = isVertical ? 5 : 4;
    ctx.beginPath();
    ctx.arc(cx, cy, isVertical ? 320 : 285, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(244, 227, 74, 0.15)';
    ctx.lineWidth = isVertical ? 3 : 2.5;
    ctx.setLineDash([16, 18]);
    ctx.beginPath();
    ctx.arc(cx, cy, isVertical ? 395 : 350, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  } else {
    // Spotlight variant
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.34, 0);
    ctx.lineTo(width * 0.66, 0);
    ctx.lineTo(width * 0.96, height);
    ctx.lineTo(width * 0.04, height);
    ctx.closePath();
    const beam = ctx.createLinearGradient(0, 0, 0, height);
    beam.addColorStop(0, 'rgba(244, 227, 74, 0.09)');
    beam.addColorStop(0.55, 'rgba(244, 227, 74, 0.16)');
    beam.addColorStop(1, 'rgba(217, 155, 38, 0.04)');
    ctx.fillStyle = beam;
    ctx.fill();
    ctx.restore();
  }

  // Stage floor line (except poster close-up)
  const floorY = isVertical
    ? variant === 'poster'
      ? height * 0.96
      : variant === 'cinema'
        ? height * 0.84
        : height * 0.87
    : variant === 'poster'
      ? height * 0.98
      : variant === 'cinema'
        ? height * 0.85
        : height * 0.89;

  if (variant !== 'poster') {
    const floorGrad = ctx.createLinearGradient(width * 0.08, floorY, width * 0.92, floorY);
    floorGrad.addColorStop(0, 'rgba(244, 227, 74, 0)');
    floorGrad.addColorStop(0.25, 'rgba(244, 227, 74, 0.42)');
    floorGrad.addColorStop(0.75, 'rgba(244, 227, 74, 0.42)');
    floorGrad.addColorStop(1, 'rgba(244, 227, 74, 0)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(width * 0.08, floorY, width * 0.84, isVertical ? 4 : 3);
  }

  // Watermark prop circle on poster variant
  if (variant === 'poster' && prop !== 'none') {
    ctx.save();
    ctx.globalAlpha = 0.2;
    drawCanvasProp(ctx, {
      kind: prop,
      x: isVertical ? width * 0.5 : width * 0.78,
      y: isVertical ? height * 0.58 : height * 0.5,
      scale: isVertical ? 4.4 : 4.2,
      opacity: 1,
    });
    ctx.restore();
  }

  // Characters & props per style
  if (variant === 'duel') {
    const isCloseCouple = pose === 'hug' || pose === 'kiss';
    const isPunchPose = pose === 'punch';
    const leftX = isCloseCouple
      ? width * 0.5 - (isVertical ? 100 : 88)
      : isPunchPose
        ? width * 0.5 - (isVertical ? 175 : 185)
        : isVertical
          ? width * 0.27
          : width * 0.28;
    const rightX = isCloseCouple
      ? width * 0.5 + (isVertical ? 100 : 88)
      : isPunchPose
        ? width * 0.5 + (isVertical ? 175 : 185)
        : isVertical
          ? width * 0.73
          : width * 0.72;
    const figScale = isVertical ? 1.88 : 1.52;
    const secondPose: PoseName = isCloseCouple
      ? pose
      : pose === 'arms_crossed'
        ? 'point'
        : pose === 'argue'
          ? 'argue'
          : pose === 'walk_toward'
            ? 'walk_toward'
            : 'step_back';
    const secondEmotion: BeatEmotion = defaultEmotionForPose(secondPose);
    const secondFacing: 1 | -1 = poseShouldMirrorOnRight(secondPose) ? -1 : 1;

    drawStaticFigure(ctx, pose, emotion, leftX, floorY, figScale, 1, 4.2, isPunchPose ? 18 : 22);
    drawStaticFigure(ctx, secondPose, secondEmotion, rightX, floorY, figScale, secondFacing, secondFacing === -1 ? 4.2 : -4.2, isPunchPose ? 18 : 22);

    if (!isCloseCouple) {
      ctx.save();
      ctx.strokeStyle = STAGE_ACCENT;
      ctx.lineWidth = isVertical ? 12 : 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const yStart = floorY - (isVertical ? 580 : 475);
      const ax1 = leftX + (isVertical ? 78 : 90);
      const ax2 = rightX - (isVertical ? 78 : 90);
      const acx = (ax1 + ax2) / 2;
      const acy = yStart - (isVertical ? 102 : 86);
      ctx.beginPath();
      ctx.moveTo(ax1, yStart);
      ctx.quadraticCurveTo(acx, acy, ax2, yStart);
      ctx.stroke();

      const angle = Math.atan2(yStart - acy, ax2 - acx);
      const headLen = isVertical ? 36 : 28;
      ctx.beginPath();
      ctx.moveTo(ax2 - headLen * Math.cos(angle - Math.PI / 6), yStart - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(ax2, yStart);
      ctx.lineTo(ax2 - headLen * Math.cos(angle + Math.PI / 6), yStart - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
      ctx.restore();
    }

    if (prop !== 'none') {
      drawCanvasProp(ctx, {
        kind: prop,
        x: width * 0.5,
        y: isVertical ? floorY - 825 : floorY - 635,
        scale: isVertical ? 1.82 : 1.56,
        opacity: 1,
      });
    }
  } else if (variant === 'poster') {
    const figX = isVertical ? width * 0.5 : width * 0.74;
    const figY = isVertical ? height * 1.08 : height * 1.09;
    const figScale = isVertical ? 2.42 : 2.1;
    drawStaticFigure(ctx, pose, emotion, figX, figY, figScale, 1, 0);
  } else if (variant === 'cinema') {
    const figX = isVertical ? width * 0.44 : width * 0.34;
    const figScale = isVertical ? 2.06 : 1.66;
    drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale, 1, 3.5);
    drawPropBadge(
      ctx,
      prop,
      isVertical ? width * 0.77 : width * 0.72,
      isVertical ? floorY - 510 : floorY - 370,
      isVertical ? 2.55 : 2.4,
      isVertical ? 132 : 124,
      isVertical,
    );
  } else if (variant === 'editorial') {
    const figX = isVertical ? width * 0.38 : width * 0.77;
    const figScale = isVertical ? 2.05 : 1.72;
    drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale, isVertical ? 1 : -1, isVertical ? 3.5 : 3.5);
    drawPropBadge(
      ctx,
      prop,
      isVertical ? width * 0.76 : width * 0.56,
      isVertical ? floorY - 490 : floorY - 440,
      isVertical ? 2.45 : 2.05,
      isVertical ? 128 : 110,
      isVertical,
    );
  } else if (variant === 'halo') {
    const figX = isVertical ? width * 0.5 : width * 0.58;
    const figScale = isVertical ? 2.15 : 1.78;
    if (prop !== 'none') {
      drawPropBadge(
        ctx,
        prop,
        isVertical ? width * 0.79 : width * 0.82,
        isVertical ? floorY - 540 : floorY - 420,
        isVertical ? 2.35 : 2.15,
        isVertical ? 122 : 112,
        isVertical,
      );
    }
    drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale, 1, 2.5);
  } else {
    // Spotlight
    const figX = isVertical ? width * 0.44 : width * 0.34;
    const figScale = isVertical ? 2.15 : 1.75;
    drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale, 1, 3.5);
    drawPropBadge(
      ctx,
      prop,
      isVertical ? width * 0.78 : width * 0.73,
      isVertical ? floorY - 560 : floorY - 395,
      isVertical ? 2.65 : 2.45,
      isVertical ? 138 : 128,
      isVertical,
    );
  }

  // Subtle dark gradient at the top so the headline always hits max contrast
  const totalBlockH = wrapped.lines.length * wrapped.lineHeight;
  const topFadeH = Math.max(isVertical ? height * 0.4 : height * 0.46, totalBlockH + (isVertical ? 280 : 180));
  const topFade = ctx.createLinearGradient(0, 0, 0, topFadeH);
  topFade.addColorStop(0, 'rgba(7, 8, 12, 0.94)');
  topFade.addColorStop(0.72, 'rgba(7, 8, 12, 0.66)');
  topFade.addColorStop(1, 'rgba(7, 8, 12, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, width, topFadeH);

  // Title headline block (EVERY word of the title rendered cleanly!)
  if (wrapped.lines.length > 0) {
    const isLeftAligned = (variant === 'poster' && !isVertical) || variant === 'editorial';
    const textX = variant === 'editorial'
      ? (isVertical ? width * 0.1 : width * 0.09)
      : variant === 'poster' && !isVertical
        ? width * 0.08
        : width * 0.5;

    const topPadding = isVertical
      ? variant === 'cinema'
        ? height * 0.115
        : variant === 'editorial'
          ? height * 0.095
          : height * 0.085
      : variant === 'cinema'
        ? height * 0.14
        : height * 0.08;

    const blockCenterY =
      (variant === 'poster' || variant === 'editorial') && !isVertical
        ? height * 0.49
        : Math.max(topPadding + totalBlockH / 2, isVertical ? height * 0.21 : height * 0.22);

    ctx.save();
    ctx.font = `900 ${wrapped.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = isLeftAligned ? 'left' : 'center';
    ctx.textBaseline = 'middle';

    const accentIdx = wrapped.accentLineIndex;
    wrapped.lines.forEach((line, idx) => {
      const y = blockCenterY + (idx - (wrapped.lines.length - 1) / 2) * wrapped.lineHeight;
      const isAccent = idx === accentIdx;

      if (isAccent) {
        const metrics = ctx.measureText(line);
        const padX = isVertical ? 28 : 24;
        const padY = Math.round(wrapped.fontSize * 0.14);
        const boxW = Math.min(width - (isLeftAligned ? textX + 44 : 64), metrics.width + padX * 2);
        const boxH = wrapped.fontSize + padY * 1.85;
        const boxX = isLeftAligned ? textX - 10 : width * 0.5 - boxW / 2;
        const boxY = y - boxH / 2;

        ctx.save();
        ctx.fillStyle = STAGE_ACCENT;
        ctx.shadowColor = 'rgba(244, 227, 74, 0.28)';
        ctx.shadowBlur = 22;
        drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, isVertical ? 18 : 16);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = STAGE_BG_COLOR;
        ctx.fillText(line, isLeftAligned ? boxX + padX : textX, y + 2);
      } else {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(line, textX, y);
        ctx.restore();
      }
    });

    ctx.restore();
  }

  // Cinema letterbox bars rendered last so they frame the shot sharply
  if (variant === 'cinema') {
    const barH = isVertical ? height * 0.07 : height * 0.085;
    ctx.fillStyle = '#030406';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = 'rgba(244, 227, 74, 0.45)';
    ctx.fillRect(0, barH - 2, width, 2);
    ctx.fillRect(0, height - barH, width, 2);
  }

  drawFilmGrainAndVignette(ctx, width, height);
  ctx.restore();
}

/**
 * Generates a full-resolution PNG data URL matching the exact format of the video.
 */
export function generateThumbnailDataUrl(options: ThumbnailRenderOptions): string {
  const { width, height } = getThumbnailDimensions(options.format);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  renderCustomThumbnail(ctx, options);
  return canvas.toDataURL('image/png');
}
