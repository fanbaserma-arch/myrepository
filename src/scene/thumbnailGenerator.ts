import { drawCanvasProp, drawPictogramFigureToContext, drawRoundedRectPath } from './canvasRenderer';
import { defaultEmotionForPose, getPoseGeometry } from './poses';
import { GRAIN_DOTS, STAGE_ACCENT, STAGE_BG_COLOR } from './stageLayout';
import { BeatEmotion, BeatProp, PoseName, VideoFormat } from './types';

export type ThumbnailVariant = 'spotlight' | 'duel' | 'poster';

export const THUMBNAIL_VARIANTS: Array<{ id: ThumbnailVariant; label: string; description: string }> = [
  { id: 'spotlight', label: 'Spotlight', description: 'Groot figuur in gele lichtbundel met krachtige kop' },
  { id: 'duel', label: 'Contrast', description: 'Twee figuren met gele pijl voor spanning of keuze' },
  { id: 'poster', label: 'Poster', description: 'Extra grote titel met dramatische close-up onderaan' },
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

  if (/(hij|zij|partner|relatie|vriend|afstand|negeren|vs|tegenover|verschil|conflict|manipul)/.test(text)) {
    variant = 'duel';
  } else if (/(geheim|waarheid|nooit|stop|fout|echte reden|let op|pas op|schok)/.test(text)) {
    variant = 'poster';
  }

  if (/(\?|waarom|hoe|wat als|twijfel|vraag|why|how)/.test(text)) {
    prop = 'question';
    pose = 'think';
  } else if (/(geheim|idee|inzicht|truc|slim|secret|tip|ontdek|hack)/.test(text)) {
    prop = 'lightbulb';
    pose = 'explain';
  } else if (/(liefde|hart|gevoel|aantrekk|relatie|vertrouw|love|crush)/.test(text)) {
    prop = 'heart';
    pose = 'lean_in';
  } else if (/(grens|bescherm|nee zeggen|respect|manipul|shield|toxic|narcis)/.test(text)) {
    prop = 'shield';
    pose = 'arms_crossed';
  } else if (/(tijd|wacht|minuut|seconde|uur|snel|geduld|clock|wait|time)/.test(text)) {
    prop = 'clock';
    pose = 'think';
  } else if (/(oog|kijk|merk|signaal|lichaamstaal|zie|notice|eye|read)/.test(text)) {
    prop = 'eye';
    pose = 'lean_in';
  } else if (/(zeg|gesprek|antwoord|stilte|praten|zin|say|talk|text)/.test(text)) {
    prop = 'speech';
    pose = 'explain';
  } else if (/(stap|groei|beter|niveau|resultaat|gewoonte|step|habit)/.test(text)) {
    prop = 'steps';
    pose = 'point';
  } else if (/(stop|fout|nooit|waarschuwing|danger|mistake|shock|negeer)/.test(text)) {
    prop = 'exclamation';
    pose = 'hands_up';
  }

  const emotion = defaultEmotionForPose(pose);
  return { variant, prop, pose, emotion };
}

/**
 * Wraps the full video title into up to 3 balanced, high-impact lines and picks
 * a fitting font size so the text never clips horizontally even for long Dutch words.
 */
export function wrapThumbnailTitle(
  rawTitle: string,
  format: VideoFormat,
  variant: ThumbnailVariant = 'spotlight',
): WrappedThumbnailTitle {
  const clean = rawTitle.replace(/\s+/g, ' ').trim();
  const isVertical = format === '9:16';
  const { width } = getThumbnailDimensions(format);

  if (!clean) {
    return {
      lines: [],
      fontSize: isVertical ? 96 : 86,
      lineHeight: isVertical ? 108 : 96,
      accentLineIndex: 0,
    };
  }

  const maxCharsPerLine = isVertical
    ? variant === 'poster'
      ? 11
      : 13
    : variant === 'poster'
      ? 18
      : 21;
  const maxLines = 3;

  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  let truncated = false;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxCharsPerLine) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) {
        // Put remaining words onto final line up to limit; mark truncated if overflowing
        const rest = words.slice(i).join(' ');
        if (rest.length <= maxCharsPerLine + 5) {
          cur = rest;
        } else {
          let finalLine = w;
          let j = i + 1;
          while (j < words.length && finalLine.length + 1 + words[j].length <= maxCharsPerLine + 2) {
            finalLine += ` ${words[j]}`;
            j += 1;
          }
          cur = finalLine;
          truncated = j < words.length;
        }
        break;
      }
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(cur);
  }
  if (truncated && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:!?]+$/, '')}…`;
  }

  const longestLen = lines.reduce((m, l) => Math.max(m, l.length), 1);
  const safeWidth = width * (isVertical ? 0.86 : 0.82);
  const baseFont = isVertical
    ? variant === 'poster'
      ? 116
      : 102
    : variant === 'poster'
      ? 112
      : 96;
  const minFont = isVertical ? 58 : 54;
  // Approximate uppercase bold glyph width factor of 0.62
  const fitFont = Math.floor(safeWidth / Math.max(1, longestLen * 0.61));
  const linePenalty = lines.length === 3 ? 0.92 : 1;
  const fontSize = Math.max(minFont, Math.min(baseFont, Math.round(fitFont * linePenalty)));
  const lineHeight = Math.round(fontSize * 1.1);
  const accentLineIndex = lines.length >= 2 ? lines.length - 1 : 0;

  return { lines, fontSize, lineHeight, accentLineIndex };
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
  eyeOffsetOverride?: number,
  localFrame = 18,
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
    eyeOff,
    localFrame,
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

/**
 * Renders a standalone high-contrast thumbnail in the exact format of the video
 * (1080×1920 for 9:16 or 1920×1080 for 16:9), with the video title boldly rendered on top.
 * This artwork does NOT need to appear inside the video itself.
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
  // Base dark studio canvas
  ctx.fillStyle = STAGE_BG_COLOR;
  ctx.fillRect(0, 0, width, height);

  if (variant === 'duel') {
    // Diagonal split contrast backdrop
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
    // Strong radial amber halo behind the headline + subtle grid framing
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

    // Subtle crisp yellow accent frame corners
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
  } else {
    // Spotlight variant: focused vertical beam + golden rim glow behind hero figure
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
      : height * 0.85
    : variant === 'poster'
      ? height * 0.98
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
      y: isVertical ? height * 0.56 : height * 0.5,
      scale: isVertical ? 4.4 : 4.2,
      opacity: 1,
    });
    ctx.restore();
  }

  // Characters
  if (variant === 'duel') {
    const leftX = isVertical ? width * 0.27 : width * 0.28;
    const rightX = isVertical ? width * 0.73 : width * 0.72;
    const figScale = isVertical ? 1.92 : 1.55;
    drawStaticFigure(ctx, pose, emotion, leftX, floorY, figScale, 4.2);
    const secondPose: PoseName = pose === 'arms_crossed' ? 'point' : 'step_back';
    const secondEmotion: BeatEmotion = secondPose === 'step_back' ? 'tense' : 'confident';
    drawStaticFigure(ctx, secondPose, secondEmotion, rightX, floorY, figScale, -4.2);

    // Bold yellow tension arrow between both characters
    ctx.save();
    ctx.strokeStyle = STAGE_ACCENT;
    ctx.lineWidth = isVertical ? 14 : 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const yStart = floorY - (isVertical ? 610 : 495);
    const ax1 = leftX + (isVertical ? 75 : 90);
    const ax2 = rightX - (isVertical ? 75 : 90);
    const acx = (ax1 + ax2) / 2;
    const acy = yStart - (isVertical ? 145 : 120);
    ctx.beginPath();
    ctx.moveTo(ax1, yStart);
    ctx.quadraticCurveTo(acx, acy, ax2, yStart);
    ctx.stroke();

    const angle = Math.atan2(yStart - acy, ax2 - acx);
    const headLen = isVertical ? 42 : 34;
    ctx.beginPath();
    ctx.moveTo(ax2 - headLen * Math.cos(angle - Math.PI / 6), yStart - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(ax2, yStart);
    ctx.lineTo(ax2 - headLen * Math.cos(angle + Math.PI / 6), yStart - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
    ctx.restore();

    if (prop !== 'none') {
      drawCanvasProp(ctx, {
        kind: prop,
        x: width * 0.5,
        y: isVertical ? floorY - 760 : floorY - 585,
        scale: isVertical ? 2.1 : 1.75,
        opacity: 1,
      });
    }
  } else if (variant === 'poster') {
    const figX = isVertical ? width * 0.5 : width * 0.74;
    const figY = isVertical ? height * 1.07 : height * 1.08;
    const figScale = isVertical ? 2.55 : 2.15;
    drawStaticFigure(ctx, pose, emotion, figX, figY, figScale, 0);
  } else {
    // Spotlight single hero + prominent yellow symbol beside head
    const figX = isVertical ? width * 0.44 : width * 0.34;
    const figScale = isVertical ? 2.25 : 1.78;
    drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale, 3.5);

    if (prop !== 'none') {
      const propX = isVertical ? width * 0.78 : width * 0.73;
      const propY = isVertical ? floorY - 590 : floorY - 405;
      const propScale = isVertical ? 2.75 : 2.55;

      // Crisp yellow accent badge ring behind prop for instant mobile pop
      ctx.save();
      ctx.fillStyle = 'rgba(244, 227, 74, 0.14)';
      ctx.strokeStyle = 'rgba(244, 227, 74, 0.45)';
      ctx.lineWidth = isVertical ? 5 : 4;
      ctx.beginPath();
      ctx.arc(propX, propY, isVertical ? 142 : 132, 0, Math.PI * 2);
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
  }

  // Subtle dark gradient at the top so the headline always hits max contrast
  const topFadeH = isVertical ? height * 0.42 : height * 0.48;
  const topFade = ctx.createLinearGradient(0, 0, 0, topFadeH);
  topFade.addColorStop(0, 'rgba(7, 8, 12, 0.92)');
  topFade.addColorStop(0.68, 'rgba(7, 8, 12, 0.62)');
  topFade.addColorStop(1, 'rgba(7, 8, 12, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, width, topFadeH);

  // Title headline block
  if (wrapped.lines.length > 0) {
    const isPosterLeft = variant === 'poster' && !isVertical;
    const textX = isPosterLeft ? width * 0.08 : width * 0.5;
    const blockCenterY = isVertical
      ? variant === 'poster'
        ? height * 0.27
        : height * 0.21
      : variant === 'poster'
        ? height * 0.44
        : height * 0.21;

    ctx.save();
    ctx.font = `900 ${wrapped.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = isPosterLeft ? 'left' : 'center';
    ctx.textBaseline = 'middle';

    // Yellow highlight bar behind the accent line (maximum visual hook even at 120px wide)
    const accentIdx = wrapped.accentLineIndex;
    wrapped.lines.forEach((line, idx) => {
      const y = blockCenterY + (idx - (wrapped.lines.length - 1) / 2) * wrapped.lineHeight;
      const isAccent = idx === accentIdx;

      if (isAccent) {
        const metrics = ctx.measureText(line);
        const padX = isVertical ? 32 : 26;
        const padY = Math.round(wrapped.fontSize * 0.14);
        const boxW = Math.min(width - (isPosterLeft ? 120 : 80), metrics.width + padX * 2);
        const boxH = wrapped.fontSize + padY * 1.9;
        const boxX = isPosterLeft ? textX : width * 0.5 - boxW / 2;
        const boxY = y - boxH / 2;

        ctx.save();
        ctx.fillStyle = STAGE_ACCENT;
        ctx.shadowColor = 'rgba(244, 227, 74, 0.28)';
        ctx.shadowBlur = 24;
        drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, isVertical ? 20 : 18);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = STAGE_BG_COLOR;
        ctx.fillText(line, isPosterLeft ? boxX + padX : textX, y + 3);
      } else {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(line, textX, y);
        ctx.restore();
      }
    });

    ctx.restore();
  }

  // Final film grain & vignette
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
