import { defaultEmotionForPose, getPoseGeometry, PoseGeometry, poseShouldMirrorOnRight, sanitizeEmotion } from './poses';
import { findBeatAtFrame, sanitizeProp, SceneTimeline, SLIDE_IN_FRAMES } from './timeline';
import { BeatEmotion, BeatFigure, BeatProp, FigureAt, VideoFormat } from './types';

export const STAGE_ACCENT = '#F4E34A';
export const STAGE_BG_COLOR = '#07080c';

export const GRAIN_DOTS = Array.from({ length: 76 }, (_, i) => {
  const x = (i * 29 + 11) % 64;
  const y = (i * 43 + 7) % 64;
  const light = i % 2 === 0;
  return { x, y, light };
});

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function easeOutQuint(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 5);
}

export function titleOvershootScale(localFrame: number): { scale: number; opacity: number } {
  if (localFrame < 1) {
    return { scale: 0.84, opacity: 0.35 };
  }
  if (localFrame <= 10) {
    const t = easeOutCubic((localFrame - 1) / 9);
    return { scale: 0.84 + t * (1.045 - 0.84), opacity: 0.35 + t * 0.65 };
  }
  if (localFrame <= 16) {
    const t = easeOutCubic((localFrame - 10) / 6);
    return { scale: 1.045 - t * 0.045, opacity: 1 };
  }
  return { scale: 1, opacity: 1 };
}

export function getSlotX(at: FigureAt, width: number, isVertical: boolean): number {
  if (isVertical) {
    if (at === 'left') return width * 0.27;
    if (at === 'right') return width * 0.73;
    return width * 0.5;
  }
  if (at === 'left') return width * 0.26;
  if (at === 'right') return width * 0.74;
  return width * 0.5;
}

export function wrapTitleLines(title: string, maxCharsPerLine: number): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxCharsPerLine) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

export function quadBezierLength(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
): number {
  let len = 0;
  let px = x1;
  let py = y1;
  const steps = 16;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x1 + 2 * mt * t * cx + t * t * x2;
    const y = mt * mt * y1 + 2 * mt * t * cy + t * t * y2;
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return Math.max(1, len);
}

const DIALOGUE_PREFIX_RE =
  /^\s*(hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab]))\s*:\s*(.+)$/i;
const FULL_QUOTE_RE = /^\s*["“”]([^"“”]{2,})["“”]\s*[.!?]?\s*$/;

export interface DialogueInfo {
  who: 'a' | 'b';
  text: string;
  label: string;
}

export function detectDialogueInfo(beat: { say?: string; figures?: BeatFigure[] } | null): DialogueInfo | null {
  if (!beat) return null;
  const rawSay = (beat.say ?? '').trim();
  if (!rawSay) return null;
  const hasB = (beat.figures ?? []).some((f) => f.who === 'b');

  const mPref = DIALOGUE_PREFIX_RE.exec(rawSay);
  if (mPref) {
    const label = mPref[1].trim();
    const abTok = (mPref[2] || mPref[3] || mPref[4] || '').toLowerCase();
    const text = mPref[5].trim();
    const who: 'a' | 'b' = abTok === 'a' ? 'a' : abTok === 'b' && hasB ? 'b' : hasB ? 'b' : 'a';
    return { who, text, label };
  }

  const mQuote = FULL_QUOTE_RE.exec(rawSay);
  if (mQuote) {
    const text = mQuote[1].trim();
    const who: 'a' | 'b' = hasB ? 'b' : 'a';
    return { who, text, label: '' };
  }

  return null;
}

export function wrapBubbleLines(text: string, maxChars = 24, maxLines = 3): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur = `${cur} ${w}`;
    else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  const consumed = lines.reduce((s, l) => s + l.split(' ').length, 0);
  if (consumed < words.length && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:]+$/, '')}…`;
  }
  return lines.slice(0, maxLines);
}

export interface ComputedBubble {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
  tailTipX: number;
  tailTipY: number;
  tailBaseLeft: number;
  tailBaseRight: number;
  scale: number;
  opacity: number;
}

export interface ComputedFigure {
  fig: BeatFigure;
  emotion: BeatEmotion;
  x: number;
  y: number;
  scale: number;
  facing: 1 | -1;
  partnerBiasX: number;
  slideOffset: number;
  opacity: number;
  isTalking: boolean;
  eyesClosed: boolean;
  geo: PoseGeometry;
}

export interface ComputedInteractionEffect {
  kind: 'impact_ring' | 'kiss_heart';
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface ComputedArrow {
  visible: boolean;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  strokeWidth: number;
  pathLen: number;
  progress: number;
  hx1: number;
  hy1: number;
  hx2: number;
  hy2: number;
  headOpacity: number;
}

export interface ComputedProp {
  kind: Exclude<BeatProp, 'none'>;
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface ComputedStageFrame {
  width: number;
  height: number;
  isVertical: boolean;
  beatIndex: number;
  localFrame: number;
  floorY: number;
  figures: ComputedFigure[];
  arrow: ComputedArrow | null;
  prop: ComputedProp | null;
  bubble: ComputedBubble | null;
  interactionEffect: ComputedInteractionEffect | null;
  titleLines: string[];
  titleFontSize: number;
  titleLineHeight: number;
  titleCenterY: number;
  titleAnim: { scale: number; opacity: number };
}

export function computeStageFrame(
  format: VideoFormat,
  timeline: SceneTimeline,
  frame: number,
): ComputedStageFrame {
  const isVertical = format === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  const active = findBeatAtFrame(timeline, frame);
  const beat = active?.item.beat ?? null;
  const localFrame = active?.localFrame ?? 0;

  const rawFigures = beat?.figures ?? [];
  const sameAt = rawFigures.length === 2 && rawFigures[0].at === rawFigures[1].at;

  const slideProgress = easeOutQuint(localFrame / SLIDE_IN_FRAMES);
  const figOpacity = 0.2 + slideProgress * 0.8;
  const dlg = detectDialogueInfo(beat);

  const isPair = rawFigures.length === 2;
  const posesSet = new Set(rawFigures.map((f) => f.pose));
  const isHugPair = isPair && rawFigures[0].pose === 'hug' && rawFigures[1].pose === 'hug';
  const isKissPair = isPair && rawFigures[0].pose === 'kiss' && rawFigures[1].pose === 'kiss';
  const isApproachPair = isPair && (posesSet.has('walk_toward') && !isHugPair && !isKissPair);
  const isPunchPair = isPair && posesSet.has('punch');
  const isArguePair = isPair && posesSet.has('argue');

  const approachProgress = easeOutCubic(Math.min(1, localFrame / 38));
  const punchPhase = localFrame % 42;
  const punchImpact = isPunchPair && punchPhase >= 14 && punchPhase <= 26
    ? Math.max(0, 1 - (punchPhase - 14) / 12)
    : 0;

  const figures: ComputedFigure[] = rawFigures.map((fig, idx) => {
    let fx = getSlotX(fig.at, width, isVertical);
    if (sameAt) {
      fx += idx === 0 ? (isVertical ? -155 : -195) : (isVertical ? 155 : 195);
    }
    const isLeftSide = isPair
      ? (sameAt ? idx === 0 : fig.at === 'left' || (fig.at === 'center' && idx === 0))
      : false;
    const isRightSide = isPair && !isLeftSide;

    // Context-accurate physical spacing so characters truly meet during hug/kiss/walk/punch/argue
    if (isHugPair) {
      const targetOffset = isVertical ? 94 : 84;
      const startX = fx;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = startX + (endX - startX) * easeOutCubic(Math.min(1, localFrame / 28));
    } else if (isKissPair) {
      const targetOffset = isVertical ? 104 : 92;
      const startX = fx;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = startX + (endX - startX) * easeOutCubic(Math.min(1, localFrame / 30));
    } else if (isApproachPair) {
      const targetOffset = isVertical ? 148 : 162;
      const startX = fx;
      const endX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = startX + (endX - startX) * approachProgress;
    } else if (isPunchPair) {
      const targetOffset = isVertical ? 138 : 148;
      const baseX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      const stepIn = easeOutCubic(Math.min(1, localFrame / 16));
      fx = fx + (baseX - fx) * stepIn;
      if (fig.pose !== 'punch' && punchImpact > 0) {
        const pushDir = isLeftSide ? -1 : 1;
        fx += pushDir * punchImpact * (isVertical ? 28 : 24);
      }
    } else if (isArguePair) {
      const targetOffset = isVertical ? 215 : 228;
      const baseX = width * 0.5 + (isLeftSide ? -targetOffset : targetOffset);
      fx = fx + (baseX - fx) * easeOutCubic(Math.min(1, localFrame / 22));
    }

    const fy = isVertical ? 1310 : 825;
    const scale = isVertical ? 1.62 : 1.32;
    const facing: 1 | -1 = isRightSide && poseShouldMirrorOnRight(fig.pose) ? -1 : 1;
    const partnerBiasX =
      rawFigures.length === 2
        ? facing === -1
          ? 3.5
          : isLeftSide
            ? 3.5
            : isRightSide
              ? -3.5
              : 0
        : 0;
    const slideDir = isLeftSide ? -1 : 1;
    const slideOffset = isHugPair || isKissPair || isApproachPair ? 0 : (1 - slideProgress) * 56 * slideDir;
    const geo = getPoseGeometry(fig.pose, localFrame);
    const emotion = sanitizeEmotion(fig.emotion) ?? defaultEmotionForPose(fig.pose);

    return {
      fig,
      emotion,
      x: fx,
      y: fy,
      scale,
      facing,
      partnerBiasX,
      slideOffset,
      opacity: figOpacity,
      isTalking: Boolean((dlg && fig.who === dlg.who) || geo.forceTalking),
      eyesClosed: Boolean(geo.eyesClosed),
      geo,
    };
  });

  let interactionEffect: ComputedInteractionEffect | null = null;
  if (isKissPair && localFrame > 20) {
    const t = Math.min(1, (localFrame - 20) / 14);
    const bob = Math.sin(localFrame * 0.14) * 6;
    interactionEffect = {
      kind: 'kiss_heart',
      x: width * 0.5,
      y: (isVertical ? 765 : 378) - t * 24 + bob,
      scale: (isVertical ? 0.85 : 0.72) * (0.75 + 0.25 * easeOutCubic(t)),
      opacity: easeOutCubic(t),
    };
  } else if (isPunchPair && punchImpact > 0.08) {
    interactionEffect = {
      kind: 'impact_ring',
      x: width * 0.5 + (rawFigures[0].pose === 'punch' ? 28 : -28),
      y: isVertical ? 995 : 570,
      scale: (isVertical ? 1.05 : 0.9) * (0.55 + (1 - punchImpact) * 0.95),
      opacity: punchImpact * 0.9,
    };
  }

  let arrow: ComputedArrow | null = null;
  if (beat?.arrow && figures.length > 0) {
    const fromPos = figures.find((p) => p.fig.who === beat.arrow?.from) ?? figures[0];
    const toPos = figures.find((p) => p.fig.who === beat.arrow?.to) ?? figures[figures.length - 1];
    const arrowYOffset = isVertical ? -555 : -455;
    const progress = easeOutCubic((localFrame - 4) / 16);
    const strokeWidth = isVertical ? 10 : 9;

    if (fromPos && toPos && fromPos !== toPos) {
      const dir = toPos.x >= fromPos.x ? 1 : -1;
      const x1 = fromPos.x + dir * (isVertical ? 14 : 18);
      const y1 = fromPos.y + arrowYOffset;
      const x2 = toPos.x - dir * (isVertical ? 14 : 18);
      const y2 = toPos.y + arrowYOffset;
      const cx = (x1 + x2) / 2;
      const arcLift = isVertical ? 140 : 120;
      const cy = Math.min(y1, y2) - arcLift;
      const angle = Math.atan2(y2 - cy, x2 - cx);
      const pathLen = quadBezierLength(x1, y1, cx, cy, x2, y2);
      const headLen = isVertical ? 30 : 26;

      arrow = {
        visible: localFrame >= 5,
        x1,
        y1,
        cx,
        cy,
        x2,
        y2,
        strokeWidth,
        pathLen,
        progress,
        hx1: x2 - headLen * Math.cos(angle - Math.PI / 6),
        hy1: y2 - headLen * Math.sin(angle - Math.PI / 6),
        hx2: x2 - headLen * Math.cos(angle + Math.PI / 6),
        hy2: y2 - headLen * Math.sin(angle + Math.PI / 6),
        headOpacity: progress > 0.78 ? Math.min(1, (progress - 0.78) / 0.22) : 0,
      };
    } else if (fromPos) {
      const x1 = fromPos.x - 105;
      const y1 = fromPos.y + arrowYOffset - 125;
      const x2 = fromPos.x - 12;
      const y2 = fromPos.y + arrowYOffset + 10;
      const cx = fromPos.x - 20;
      const cy = y1 - 35;
      const angle = Math.atan2(y2 - cy, x2 - cx);
      const pathLen = quadBezierLength(x1, y1, cx, cy, x2, y2);
      const headLen = isVertical ? 28 : 24;

      arrow = {
        visible: localFrame >= 5,
        x1,
        y1,
        cx,
        cy,
        x2,
        y2,
        strokeWidth,
        pathLen,
        progress,
        hx1: x2 - headLen * Math.cos(angle - Math.PI / 6),
        hy1: y2 - headLen * Math.sin(angle - Math.PI / 6),
        hx2: x2 - headLen * Math.cos(angle + Math.PI / 6),
        hy2: y2 - headLen * Math.sin(angle + Math.PI / 6),
        headOpacity: progress > 0.78 ? Math.min(1, (progress - 0.78) / 0.22) : 0,
      };
    }
  }

  let prop: ComputedProp | null = null;
  const cleanProp = sanitizeProp(beat?.prop);
  if (cleanProp !== 'none' && figures.length > 0) {
    const pop = titleOvershootScale(Math.max(0, localFrame - 2));
    const floatY = Math.sin(localFrame * 0.12) * 5;
    let px = width * 0.5;
    let py = isVertical ? 655 : 370;

    if (figures.length === 1) {
      const f0 = figures[0];
      if (f0.fig.at === 'left') {
        px = f0.x + (isVertical ? 280 : 295);
        py = isVertical ? 745 : 405;
      } else if (f0.fig.at === 'right') {
        px = f0.x - (isVertical ? 280 : 295);
        py = isVertical ? 745 : 405;
      } else {
        px = f0.x + (isVertical ? 245 : 265);
        py = isVertical ? 705 : 385;
      }
    }

    const baseScale = isVertical ? 1.58 : 1.35;
    prop = {
      kind: cleanProp,
      x: px,
      y: py + floatY,
      scale: baseScale * pop.scale,
      opacity: localFrame < 2 ? 0 : pop.opacity,
    };
  }

  const titleLines = beat?.title ? wrapTitleLines(beat.title, isVertical ? 13 : 22) : [];
  const longestLen = titleLines.reduce((m, l) => Math.max(m, l.length), 0);
  const baseFontSize = isVertical ? 96 : 82;
  const maxWidthSafe = width * 0.84;
  const titleFontSize =
    longestLen > 10
      ? Math.max(54, Math.min(baseFontSize, Math.floor(maxWidthSafe / (longestLen * 0.62))))
      : baseFontSize;
  const titleLineHeight = Math.round(titleFontSize * 1.13);
  const titleAnim = titleOvershootScale(localFrame);
  const titleCenterY = isVertical ? 340 : 190;
  const floorY = isVertical ? 1316 : 830;

  let bubble: ComputedBubble | null = null;
  if (dlg) {
    const speakerFp = figures.find((f) => f.fig.who === dlg.who) ?? figures[0];
    const lines = wrapBubbleLines(dlg.text, isVertical ? 22 : 28, 3);
    if (speakerFp && lines.length > 0) {
      const pop = titleOvershootScale(localFrame);
      const floatY = Math.sin(localFrame * 0.14) * 3;
      const fontSize = isVertical ? 40 : 32;
      const lineHeight = Math.round(fontSize * 1.24);
      const padX = isVertical ? 34 : 28;
      const padY = isVertical ? 22 : 18;
      const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
      const bw = Math.min(Math.round(width * 0.72), Math.max(220, Math.round(longest * fontSize * 0.56 + padX * 2)));
      const bh = lineHeight * lines.length + padY * 2;
      const headTopY = speakerFp.y - 299 * speakerFp.scale;
      const tailH = 30;
      const bottom = headTopY - tailH - (isVertical ? 26 : 20) + floatY;
      const top = bottom - bh;
      let cx = speakerFp.x;
      if (speakerFp.fig.at === 'left') cx += 75;
      else if (speakerFp.fig.at === 'right') cx -= 75;
      const marginX = 64;
      const left = Math.max(marginX, Math.min(width - marginX - bw, cx - bw / 2));
      const right = left + bw;
      const tailTipX = Math.max(left + 38, Math.min(right - 38, speakerFp.x));
      const tailTipY = headTopY - (isVertical ? 10 : 8) + floatY;
      bubble = {
        lines,
        fontSize,
        lineHeight,
        left,
        top,
        width: bw,
        height: bh,
        tailTipX,
        tailTipY,
        tailBaseLeft: Math.max(left + 26, tailTipX - 22),
        tailBaseRight: Math.min(right - 26, tailTipX + 22),
        scale: pop.scale,
        opacity: pop.opacity,
      };
    }
  }

  return {
    width,
    height,
    isVertical,
    beatIndex: active?.item.index ?? 0,
    localFrame,
    floorY,
    figures,
    arrow,
    prop: bubble ? null : prop,
    bubble,
    interactionEffect,
    titleLines,
    titleFontSize,
    titleLineHeight,
    titleCenterY,
    titleAnim,
  };
}
