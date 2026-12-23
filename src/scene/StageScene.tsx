import type { ReactNode } from 'react';
import { getPoseGeometry } from './poses';
import { findBeatAtFrame, SceneTimeline, SLIDE_IN_FRAMES } from './timeline';
import { BeatFigure, FigureAt, VideoFormat } from './types';

interface StageSceneProps {
  format: VideoFormat;
  timeline: SceneTimeline;
  frame: number;
  className?: string;
  fastRender?: boolean;
}

const ACCENT = '#F4E34A';
const BG_COLOR = '#07080c';

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutQuint(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 5);
}

function titleOvershootScale(localFrame: number): { scale: number; opacity: number } {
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

function getSlotX(at: FigureAt, width: number, isVertical: boolean): number {
  if (isVertical) {
    if (at === 'left') return width * 0.27;
    if (at === 'right') return width * 0.73;
    return width * 0.5;
  }
  if (at === 'left') return width * 0.26;
  if (at === 'right') return width * 0.74;
  return width * 0.5;
}

function wrapTitleLines(title: string, maxCharsPerLine: number): string[] {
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

function quadBezierLength(x1: number, y1: number, cx: number, cy: number, x2: number, y2: number): number {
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

function PictogramFigure({
  fig,
  x,
  y,
  scale,
  localFrame,
  partnerBiasX,
}: {
  fig: BeatFigure;
  x: number;
  y: number;
  scale: number;
  localFrame: number;
  partnerBiasX: number;
}) {
  const geo = getPoseGeometry(fig.pose, localFrame);
  const slideProgress = easeOutQuint(localFrame / SLIDE_IN_FRAMES);
  const slideDir = fig.at === 'left' ? -1 : 1;
  const slideOffset = (1 - slideProgress) * 56 * slideDir;
  const opacity = 0.20 + slideProgress * 0.80;

  const torsoRot = geo.torsoRotate ?? 0;
  const torsoDx = geo.torsoDx ?? 0;
  const torsoDy = geo.torsoDy ?? 0;
  const headDx = geo.headDx ?? 0;
  const headDy = geo.headDy ?? 0;
  const headRot = geo.headRotate ?? 0;
  const eyeOff = geo.eyeOffsetX !== undefined ? geo.eyeOffsetX : partnerBiasX;

  return (
    <g
      transform={`translate(${x + slideOffset}, ${y}) scale(${scale})`}
      opacity={opacity}
    >
      {/* Zachte grondreflectie onder het poppetje */}
      <ellipse cx={0} cy={2} rx={58} ry={8} fill="#FFFFFF" opacity={0.07} />

      <g filter="url(#white-figure-glow)">
        {/* Benen */}
        <line
          x1={geo.leftLeg[0]}
          y1={geo.leftLeg[1]}
          x2={geo.leftLeg[2]}
          y2={geo.leftLeg[3]}
          stroke="#FFFFFF"
          strokeWidth={24}
          strokeLinecap="round"
        />
        <line
          x1={geo.rightLeg[0]}
          y1={geo.rightLeg[1]}
          x2={geo.rightLeg[2]}
          y2={geo.rightLeg[3]}
          stroke="#FFFFFF"
          strokeWidth={24}
          strokeLinecap="round"
        />

        {/* Romp & Armen (roteert rond heuppunt 0, -112 zodat benen naadloos aansluiten) */}
        <g transform={`translate(${torsoDx}, ${torsoDy}) rotate(${torsoRot}, 0, -112)`}>
          <rect
            x={-30}
            y={-212}
            width={60}
            height={110}
            rx={28}
            fill="#FFFFFF"
          />

          {/* Armen */}
          {geo.outlineLeftArm && (
            <path
              d={`M ${geo.leftArm[0]} ${geo.leftArm[1]} L ${geo.leftArm[2]} ${geo.leftArm[3]} L ${geo.leftArm[4]} ${geo.leftArm[5]}`}
              fill="none"
              stroke={BG_COLOR}
              strokeWidth={25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          <path
            d={`M ${geo.leftArm[0]} ${geo.leftArm[1]} L ${geo.leftArm[2]} ${geo.leftArm[3]} L ${geo.leftArm[4]} ${geo.leftArm[5]}`}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={21}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {geo.outlineRightArm && (
            <path
              d={`M ${geo.rightArm[0]} ${geo.rightArm[1]} L ${geo.rightArm[2]} ${geo.rightArm[3]} L ${geo.rightArm[4]} ${geo.rightArm[5]}`}
              fill="none"
              stroke={BG_COLOR}
              strokeWidth={25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          <path
            d={`M ${geo.rightArm[0]} ${geo.rightArm[1]} L ${geo.rightArm[2]} ${geo.rightArm[3]} L ${geo.rightArm[4]} ${geo.rightArm[5]}`}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={21}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Hoofd: wit vlak pictogram met alleen twee donkere oogstippen */}
          <g transform={`translate(${headDx}, ${headDy}) rotate(${headRot}, 0, -254)`}>
            <circle cx={0} cy={-262} r={37} fill="#FFFFFF" />
            <circle cx={-11 + eyeOff} cy={-262} r={4.5} fill={BG_COLOR} />
            <circle cx={11 + eyeOff} cy={-262} r={4.5} fill={BG_COLOR} />
          </g>
        </g>
      </g>
    </g>
  );
}

// Deterministische 64x64 korrelpatronen (eenmalig gebakken als lichtgewicht tegel-afbeelding i.p.v. ~39.000 losse SVG-rects per frame)
const GRAIN_DOTS = Array.from({ length: 76 }, (_, i) => {
  const x = (i * 29 + 11) % 64;
  const y = (i * 43 + 7) % 64;
  const light = i % 2 === 0;
  return { x, y, light };
});

const GRAIN_TILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">${GRAIN_DOTS.map(
  (d) =>
    `<rect x="${d.x}" y="${d.y}" width="1.5" height="1.5" fill="${d.light ? '#FFFFFF' : '#000000'}" fill-opacity="${d.light ? 0.045 : 0.08}"/>`,
).join('')}</svg>`;

const GRAIN_TILE_URI = `data:image/svg+xml;utf8,${encodeURIComponent(GRAIN_TILE_SVG)}`;

interface StaticLayerCache {
  bgUri: string;
  overlayUri: string;
}

const staticLayerCache = new Map<string, StaticLayerCache>();

function getStaticLayers(width: number, height: number, floorY: number): StaticLayerCache | null {
  if (typeof document === 'undefined') return null;
  const key = `${width}x${height}_${floorY}`;
  const cached = staticLayerCache.get(key);
  if (cached) return cached;

  try {
    // 1. Achtergrond + warme ondergloed + vloerlijn (eenmalig gerasteriseerd)
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = width;
    bgCanvas.height = height;
    const bgCtx = bgCanvas.getContext('2d');
    if (!bgCtx) return null;

    bgCtx.fillStyle = BG_COLOR;
    bgCtx.fillRect(0, 0, width, height);

    const glowRadius = Math.max(width, height) * 0.68;
    const glowGrad = bgCtx.createRadialGradient(width * 0.5, height, 0, width * 0.5, height, glowRadius);
    glowGrad.addColorStop(0, 'rgba(244, 227, 74, 0.13)');
    glowGrad.addColorStop(0.46, 'rgba(217, 155, 38, 0.045)');
    glowGrad.addColorStop(1, 'rgba(7, 8, 12, 0)');
    bgCtx.fillStyle = glowGrad;
    bgCtx.fillRect(0, 0, width, height);

    const floorX = width * 0.1;
    const floorW = width * 0.8;
    const floorGrad = bgCtx.createLinearGradient(floorX, floorY, floorX + floorW, floorY);
    floorGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    floorGrad.addColorStop(0.2, 'rgba(255, 255, 255, 0.14)');
    floorGrad.addColorStop(0.8, 'rgba(255, 255, 255, 0.14)');
    floorGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    bgCtx.fillStyle = floorGrad;
    bgCtx.fillRect(floorX, floorY, floorW, 2);

    // 2. Korrel + vignet als enkele statische overlay (eenmalig gerasteriseerd)
    const ovCanvas = document.createElement('canvas');
    ovCanvas.width = width;
    ovCanvas.height = height;
    const ovCtx = ovCanvas.getContext('2d');
    if (!ovCtx) return null;

    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = 64;
    tileCanvas.height = 64;
    const tileCtx = tileCanvas.getContext('2d');
    if (tileCtx) {
      for (const d of GRAIN_DOTS) {
        tileCtx.fillStyle = d.light ? 'rgba(255, 255, 255, 0.045)' : 'rgba(0, 0, 0, 0.08)';
        tileCtx.fillRect(d.x, d.y, 1.5, 1.5);
      }
      const pat = ovCtx.createPattern(tileCanvas, 'repeat');
      if (pat) {
        ovCtx.fillStyle = pat;
        ovCtx.fillRect(0, 0, width, height);
      }
    }

    const vigRadius = Math.hypot(width * 0.5, height * 0.5) * 1.02;
    const vigGrad = ovCtx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      vigRadius * 0.5,
      width * 0.5,
      height * 0.5,
      vigRadius,
    );
    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(1, 'rgba(0, 0, 0, 0.74)');
    ovCtx.fillStyle = vigGrad;
    ovCtx.fillRect(0, 0, width, height);

    const nextCache: StaticLayerCache = {
      bgUri: bgCanvas.toDataURL('image/png'),
      overlayUri: ovCanvas.toDataURL('image/png'),
    };
    staticLayerCache.set(key, nextCache);
    return nextCache;
  } catch {
    return null;
  }
}

export default function StageScene({ format, timeline, frame, className, fastRender = false }: StageSceneProps) {
  const isVertical = format === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  const active = findBeatAtFrame(timeline, frame);
  const beat = active?.item.beat ?? null;
  const localFrame = active?.localFrame ?? 0;

  const figures = beat?.figures ?? [];
  const sameAt = figures.length === 2 && figures[0].at === figures[1].at;

  const figPositions = figures.map((fig, idx) => {
    let fx = getSlotX(fig.at, width, isVertical);
    if (sameAt) {
      fx += idx === 0 ? (isVertical ? -155 : -195) : (isVertical ? 155 : 195);
    }
    const fy = isVertical ? 1310 : 825;
    const scale = isVertical ? 1.62 : 1.32;
    const partnerBiasX =
      figures.length === 2
        ? fig.at === 'left'
          ? 3.5
          : fig.at === 'right'
            ? -3.5
            : 0
        : 0;
    return { fig, x: fx, y: fy, scale, partnerBiasX };
  });

  // Pijl berekenen strikt BOVEN de hoofden (top hoofd = ~ -300 * scale; pijl begint op -348 * scale)
  let arrowNode: ReactNode = null;
  if (beat?.arrow && figPositions.length > 0) {
    const fromPos = figPositions.find((p) => p.fig.who === beat.arrow?.from) ?? figPositions[0];
    const toPos = figPositions.find((p) => p.fig.who === beat.arrow?.to) ?? figPositions[figPositions.length - 1];
    const arrowYOffset = isVertical ? -555 : -455;
    const arrowDrawProgress = easeOutCubic((localFrame - 4) / 16);

    if (fromPos && toPos && fromPos !== toPos) {
      const dir = toPos.x >= fromPos.x ? 1 : -1;
      const x1 = fromPos.x + dir * (isVertical ? 14 : 18);
      const y1 = fromPos.y + arrowYOffset;
      const x2 = toPos.x - dir * (isVertical ? 14 : 18);
      const y2 = toPos.y + arrowYOffset;
      const midX = (x1 + x2) / 2;
      const arcLift = isVertical ? 140 : 120;
      const cy = Math.min(y1, y2) - arcLift;

      const angle = Math.atan2(y2 - cy, x2 - midX);
      const pathLen = quadBezierLength(x1, y1, midX, cy, x2, y2);
      const headLen = isVertical ? 30 : 26;
      const hx1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const hy1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const hx2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const hy2 = y2 - headLen * Math.sin(angle + Math.PI / 6);

      arrowNode = (
        <g opacity={localFrame >= 5 ? 1 : 0}>
          <path
            d={`M ${x1} ${y1} Q ${midX} ${cy} ${x2} ${y2}`}
            fill="none"
            stroke={ACCENT}
            strokeWidth={isVertical ? 10 : 9}
            strokeLinecap="round"
            strokeDasharray={pathLen}
            strokeDashoffset={pathLen * (1 - arrowDrawProgress)}
          />
          {arrowDrawProgress > 0.78 && (
            <path
              d={`M ${hx1} ${hy1} L ${x2} ${y2} L ${hx2} ${hy2}`}
              fill="none"
              stroke={ACCENT}
              strokeWidth={isVertical ? 10 : 9}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={Math.min(1, (arrowDrawProgress - 0.78) / 0.22)}
            />
          )}
        </g>
      );
    } else if (fromPos) {
      // Zelf-pijl net boven het hoofd (wijst duidelijk naar het pictogram zonder door het hoofd te snijden)
      const x1 = fromPos.x - 105;
      const y1 = fromPos.y + arrowYOffset - 125;
      const x2 = fromPos.x - 12;
      const y2 = fromPos.y + arrowYOffset + 10;
      const cx = fromPos.x - 20;
      const cy = y1 - 35;
      const angle = Math.atan2(y2 - cy, x2 - cx);
      const pathLen = quadBezierLength(x1, y1, cx, cy, x2, y2);
      const headLen = isVertical ? 28 : 24;
      const hx1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const hy1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const hx2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const hy2 = y2 - headLen * Math.sin(angle + Math.PI / 6);

      arrowNode = (
        <g opacity={localFrame >= 5 ? 1 : 0}>
          <path
            d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
            fill="none"
            stroke={ACCENT}
            strokeWidth={isVertical ? 10 : 9}
            strokeLinecap="round"
            strokeDasharray={pathLen}
            strokeDashoffset={pathLen * (1 - arrowDrawProgress)}
          />
          {arrowDrawProgress > 0.78 && (
            <path
              d={`M ${hx1} ${hy1} L ${x2} ${y2} L ${hx2} ${hy2}`}
              fill="none"
              stroke={ACCENT}
              strokeWidth={isVertical ? 10 : 9}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={Math.min(1, (arrowDrawProgress - 0.78) / 0.22)}
            />
          )}
        </g>
      );
    }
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
  const staticLayers = getStaticLayers(width, height, floorY);

  return (
    <svg
      id="render-stage"
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      style={{ display: 'block', backgroundColor: BG_COLOR }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {/* SVG 1.1 glow-filter geoptimaliseerd met sRGB voor snelle CPU-rendering */}
        <filter
          id="white-figure-glow"
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur in="SourceAlpha" stdDeviation={fastRender ? 5.5 : 9} result="blur" />
          <feFlood floodColor="#FFFFFF" floodOpacity={fastRender ? 0.32 : 0.28} result="glowColor" />
          <feComposite in="glowColor" in2="blur" operator="in" result="softGlow" />
          <feMerge>
            <feMergeNode in="softGlow" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        {!staticLayers && (
          <>
            <radialGradient id="bottom-warm-glow" cx="50%" cy="100%" r="68%">
              <stop offset="0%" stopColor={ACCENT} stopOpacity="0.13" />
              <stop offset="46%" stopColor="#D99B26" stopOpacity="0.045" />
              <stop offset="100%" stopColor={BG_COLOR} stopOpacity="0" />
            </radialGradient>

            <linearGradient id="floor-fade" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="20%" stopColor="#FFFFFF" stopOpacity="0.14" />
              <stop offset="80%" stopColor="#FFFFFF" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>

            <radialGradient id="vignette-grad" cx="50%" cy="50%" r="72%">
              <stop offset="50%" stopColor="#000000" stopOpacity="0" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.74" />
            </radialGradient>

            <pattern id="fine-grain" width="64" height="64" patternUnits="userSpaceOnUse">
              <image href={GRAIN_TILE_URI} width="64" height="64" />
            </pattern>
          </>
        )}
      </defs>

      {staticLayers ? (
        <image href={staticLayers.bgUri} x={0} y={0} width={width} height={height} />
      ) : (
        <>
          <rect width={width} height={height} fill={BG_COLOR} />
          <rect width={width} height={height} fill="url(#bottom-warm-glow)" />
          <rect x={width * 0.1} y={floorY} width={width * 0.8} height={2} fill="url(#floor-fade)" />
        </>
      )}

      {/* Witte vlakke pictogrammen */}
      {figPositions.map((fp) => (
        <PictogramFigure
          key={`${active?.item.index ?? 0}-${fp.fig.who}`}
          fig={fp.fig}
          x={fp.x}
          y={fp.y}
          scale={fp.scale}
          localFrame={localFrame}
          partnerBiasX={fp.partnerBiasX}
        />
      ))}

      {/* Gele pijl (#F4E34A) */}
      {arrowNode}

      {/* Grote zware gele titel (#F4E34A, blijft staan tot einde beat) */}
      {titleLines.length > 0 && (
        <g
          transform={`translate(${width / 2}, ${titleCenterY}) scale(${titleAnim.scale})`}
          opacity={titleAnim.opacity}
        >
          {titleLines.map((line, idx) => {
            const yOffset = (idx - (titleLines.length - 1) / 2) * titleLineHeight;
            return (
              <text
                key={idx}
                x={0}
                y={yOffset}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ACCENT}
                fontSize={titleFontSize}
                fontWeight="800"
                fontFamily="'Plus Jakarta Sans', 'Liberation Sans', 'DejaVu Sans', sans-serif"
                letterSpacing="-1.5"
              >
                {line}
              </text>
            );
          })}
        </g>
      )}

      {/* Fijne korrel en vignette */}
      {staticLayers ? (
        <image
          href={staticLayers.overlayUri}
          x={0}
          y={0}
          width={width}
          height={height}
          pointerEvents="none"
        />
      ) : (
        <>
          <rect width={width} height={height} fill="url(#fine-grain)" pointerEvents="none" />
          <rect width={width} height={height} fill="url(#vignette-grad)" pointerEvents="none" />
        </>
      )}
    </svg>
  );
}
