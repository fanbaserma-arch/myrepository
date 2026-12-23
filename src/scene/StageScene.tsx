import type { ReactNode } from 'react';
import { computeStageFrame, ComputedFigure, ComputedProp, STAGE_ACCENT, STAGE_BG_COLOR } from './stageLayout';
import { GRAIN_DOTS } from './stageLayout';
import { SceneTimeline } from './timeline';
import { BeatEmotion, BeatProp, VideoFormat } from './types';

interface StageSceneProps {
  format: VideoFormat;
  timeline: SceneTimeline;
  frame: number;
  className?: string;
  fastRender?: boolean;
}

const ACCENT = STAGE_ACCENT;
const BG_COLOR = STAGE_BG_COLOR;

function FacialFeatures({
  emotion,
  eyeOff,
  isTalking = false,
  localFrame = 0,
}: {
  emotion: BeatEmotion;
  eyeOff: number;
  isTalking?: boolean;
  localFrame?: number;
}) {
  const lx = -11 + eyeOff;
  const rx = 11 + eyeOff;
  const mx = eyeOff * 0.65;
  const openAmt = 0.25 + Math.abs(Math.sin(localFrame * 0.42)) * 0.75;
  const mouthNode = isTalking ? (
    <ellipse cx={mx} cy={-244} rx={6.2 + openAmt * 2.2} ry={2.6 + openAmt * 5.8} fill={BG_COLOR} />
  ) : null;

  switch (emotion) {
    case 'confident':
      return (
        <g>
          <circle cx={lx} cy={-263} r={4.5} fill={BG_COLOR} />
          <circle cx={rx} cy={-263} r={4.5} fill={BG_COLOR} />
          <line x1={lx - 6} y1={-275} x2={lx + 5} y2={-273} stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          <line x1={rx - 5} y1={-276} x2={rx + 6} y2={-278} stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          {mouthNode ?? (
            <path d={`M ${mx - 7} -245 Q ${mx + 1} -240 ${mx + 9} -246`} fill="none" stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          )}
        </g>
      );
    case 'curious':
      return (
        <g>
          <circle cx={lx} cy={-263} r={4.3} fill={BG_COLOR} />
          <circle cx={rx} cy={-264} r={5.0} fill={BG_COLOR} />
          <line x1={lx - 5} y1={-274} x2={lx + 5} y2={-274} stroke={BG_COLOR} strokeWidth={2.7} strokeLinecap="round" />
          <path d={`M ${rx - 6} -277 Q ${rx} -282 ${rx + 6} -277`} fill="none" stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          {mouthNode ?? (
            <line x1={mx - 5} y1={-243} x2={mx + 6} y2={-246} stroke={BG_COLOR} strokeWidth={2.7} strokeLinecap="round" />
          )}
        </g>
      );
    case 'tense':
      return (
        <g>
          <circle cx={lx} cy={-263} r={4.2} fill={BG_COLOR} />
          <circle cx={rx} cy={-263} r={4.2} fill={BG_COLOR} />
          <line x1={lx - 6} y1={-277} x2={lx + 6} y2={-272} stroke={BG_COLOR} strokeWidth={3.0} strokeLinecap="round" />
          <line x1={rx - 6} y1={-272} x2={rx + 6} y2={-277} stroke={BG_COLOR} strokeWidth={3.0} strokeLinecap="round" />
          {mouthNode ?? (
            <path d={`M ${mx - 8} -242 Q ${mx} -247 ${mx + 8} -242`} fill="none" stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          )}
        </g>
      );
    case 'shocked':
      return (
        <g>
          <circle cx={lx} cy={-266} r={5.4} fill={BG_COLOR} />
          <circle cx={rx} cy={-266} r={5.4} fill={BG_COLOR} />
          <path d={`M ${lx - 6} -278 Q ${lx} -283 ${lx + 6} -279`} fill="none" stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          <path d={`M ${rx - 6} -279 Q ${rx} -283 ${rx + 6} -278`} fill="none" stroke={BG_COLOR} strokeWidth={2.8} strokeLinecap="round" />
          {mouthNode ?? <ellipse cx={mx} cy={-245} rx={4.4} ry={5.8} fill={BG_COLOR} />}
        </g>
      );
    case 'happy':
      return (
        <g>
          <circle cx={lx} cy={-264} r={4.5} fill={BG_COLOR} />
          <circle cx={rx} cy={-264} r={4.5} fill={BG_COLOR} />
          <path d={`M ${lx - 5} -275 Q ${lx} -278 ${lx + 5} -275`} fill="none" stroke={BG_COLOR} strokeWidth={2.5} strokeLinecap="round" />
          <path d={`M ${rx - 5} -275 Q ${rx} -278 ${rx + 5} -275`} fill="none" stroke={BG_COLOR} strokeWidth={2.5} strokeLinecap="round" />
          {mouthNode ?? (
            <path d={`M ${mx - 9} -247 Q ${mx} -237 ${mx + 9} -247`} fill="none" stroke={BG_COLOR} strokeWidth={3.0} strokeLinecap="round" />
          )}
        </g>
      );
    case 'neutral':
    default:
      return (
        <g>
          <circle cx={lx} cy={-263} r={4.5} fill={BG_COLOR} />
          <circle cx={rx} cy={-263} r={4.5} fill={BG_COLOR} />
          {mouthNode ?? (
            <line x1={mx - 5} y1={-244} x2={mx + 5} y2={-244} stroke={BG_COLOR} strokeWidth={2.4} strokeLinecap="round" />
          )}
        </g>
      );
  }
}

function quadSubpathD(
  arm: [number, number, number, number, number, number],
  tStart: number,
  steps = 10,
): string {
  const [sx, sy, ex, ey, hx, hy] = arm;
  const parts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = tStart + (1 - tStart) * (i / steps);
    const mt = 1 - t;
    const x = mt * mt * sx + 2 * mt * t * ex + t * t * hx;
    const y = mt * mt * sy + 2 * mt * t * ey + t * t * hy;
    parts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return parts.join(' ');
}

function forearmEdgeD(
  arm: [number, number, number, number, number, number],
  tStart: number,
  armWidth = 17,
  edgeWidth = 2.6,
): string {
  const [sx, sy, ex, ey, hx, hy] = arm;
  const steps = 14;
  const r = armWidth / 2 + edgeWidth * 0.45;
  const upper: string[] = [];
  const lower: string[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = tStart + (1 - tStart) * (i / steps);
    const mt = 1 - t;
    const px = mt * mt * sx + 2 * mt * t * ex + t * t * hx;
    const py = mt * mt * sy + 2 * mt * t * ey + t * t * hy;
    const dx = 2 * mt * (ex - sx) + 2 * t * (hx - ex);
    const dy = 2 * mt * (ey - sy) + 2 * t * (hy - ey);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    upper.push(`${(px + nx * r).toFixed(1)},${(py + ny * r).toFixed(1)}`);
    lower.push(`${(px - nx * r).toFixed(1)},${(py - ny * r).toFixed(1)}`);
  }

  // Continuous U-shaped contour running along edge 1, curving smoothly around the fingertip, back along edge 2
  const lowerRev = [...lower].reverse();
  const [lx, ly] = lowerRev[0].split(',');
  return `M ${upper.join(' L ')} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 0 ${lx},${ly} L ${lowerRev.slice(1).join(' L ')}`;
}

function SmoothArm({
  arm,
  outlineForearm,
}: {
  arm: [number, number, number, number, number, number];
  outlineForearm: boolean;
}) {
  const fullD = `M ${arm[0]} ${arm[1]} Q ${arm[2]} ${arm[3]} ${arm[4]} ${arm[5]}`;
  return (
    <g>
      <path d={fullD} fill="none" stroke="#FFFFFF" strokeWidth={17} strokeLinecap="round" strokeLinejoin="round" />
      {outlineForearm && (
        <path
          d={forearmEdgeD(arm, 0.42)}
          fill="none"
          stroke={BG_COLOR}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </g>
  );
}

function PictogramFigure({ fp, localFrame }: { fp: ComputedFigure; localFrame: number }) {
  const { geo, emotion } = fp;
  const torsoRot = geo.torsoRotate ?? 0;
  const torsoDx = geo.torsoDx ?? 0;
  const torsoDy = geo.torsoDy ?? 0;
  const headDx = geo.headDx ?? 0;
  const headDy = geo.headDy ?? 0;
  const headRot = geo.headRotate ?? 0;
  const eyeOff = geo.eyeOffsetX !== undefined ? geo.eyeOffsetX : fp.partnerBiasX;
  const isThink = fp.fig.pose === 'think';

  return (
    <g
      transform={`translate(${fp.x + fp.slideOffset}, ${fp.y}) scale(${fp.scale})`}
      opacity={fp.opacity}
    >
      {/* Zachte grondreflectie onder het poppetje */}
      <ellipse cx={0} cy={2} rx={58} ry={8} fill="#FFFFFF" opacity={0.08} />

      <g filter="url(#white-figure-glow)">
        {/* Benen */}
        <line
          x1={geo.leftLeg[0]}
          y1={geo.leftLeg[1]}
          x2={geo.leftLeg[2]}
          y2={geo.leftLeg[3]}
          stroke="#FFFFFF"
          strokeWidth={21}
          strokeLinecap="round"
        />
        <line
          x1={geo.rightLeg[0]}
          y1={geo.rightLeg[1]}
          x2={geo.rightLeg[2]}
          y2={geo.rightLeg[3]}
          stroke="#FFFFFF"
          strokeWidth={21}
          strokeLinecap="round"
        />

        {/* Romp, nek & armen (roteert rond heuppunt 0, -114 zodat benen naadloos aansluiten) */}
        <g transform={`translate(${torsoDx}, ${torsoDy}) rotate(${torsoRot}, 0, -114)`}>
          {/* Natuurlijke nek tussen romp en hoofd */}
          <rect x={-9} y={-232} width={18} height={26} rx={9} fill="#FFFFFF" />
          <rect x={-29} y={-214} width={58} height={106} rx={28} fill="#FFFFFF" />

          {/* Vloeiende armen (dunne randlijnen langs de onderarm, nooit een snee door schouder of elleboog) */}
          <SmoothArm arm={geo.leftArm} outlineForearm={Boolean(geo.outlineLeftArm)} />
          <SmoothArm arm={geo.rightArm} outlineForearm={isThink ? false : Boolean(geo.outlineRightArm)} />

          {/* Hoofd */}
          <g transform={`translate(${headDx}, ${headDy}) rotate(${headRot}, 0, -254)`}>
            <circle cx={0} cy={-262} r={37} fill="#FFFFFF" />
            <FacialFeatures emotion={emotion} eyeOff={eyeOff} isTalking={fp.isTalking} localFrame={localFrame} />
          </g>

          {/* Bij 'think' rust de rechterhand naadloos vóór de kaaklijn */}
          {isThink && geo.outlineRightArm && (
            <g>
              <path
                d={quadSubpathD(geo.rightArm, 0.52)}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={17}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={forearmEdgeD(geo.rightArm, 0.54)}
                fill="none"
                stroke={BG_COLOR}
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}
        </g>
      </g>
    </g>
  );
}

function PropVector({ kind }: { kind: Exclude<BeatProp, 'none'> }) {
  const sw = 5.5;
  switch (kind) {
    case 'lightbulb':
      return (
        <g stroke={ACCENT} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M -11 10 C -11 2 -22 -4 -22 -14 A 22 22 0 1 1 22 -14 C 22 -4 11 2 11 10 Z" fill="rgba(244,227,74,0.08)" />
          <line x1={-9} y1={18} x2={9} y2={18} />
          <line x1={-5} y1={26} x2={5} y2={26} />
          <line x1={0} y1={-43} x2={0} y2={-51} />
          <line x1={-29} y1={-29} x2={-36} y2={-35} />
          <line x1={29} y1={-29} x2={36} y2={-35} />
        </g>
      );
    case 'question':
      return (
        <g stroke={ACCENT} strokeWidth={6.2} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M -14 -20 C -14 -37 16 -37 16 -19 C 16 -7 0 -3 0 9" />
          <circle cx={0} cy={24} r={4.2} fill={ACCENT} stroke="none" />
        </g>
      );
    case 'exclamation':
      return (
        <g stroke={ACCENT} strokeWidth={6.2} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <line x1={0} y1={-31} x2={0} y2={8} />
          <circle cx={0} cy={23} r={4.5} fill={ACCENT} stroke="none" />
          <line x1={-27} y1={-16} x2={-18} y2={-11} strokeWidth={4.8} />
          <line x1={27} y1={-16} x2={18} y2={-11} strokeWidth={4.8} />
        </g>
      );
    case 'heart':
      return (
        <path
          d="M 0 25 C -26 7 -36 -15 -20 -27 C -9 -34 0 -22 0 -16 C 0 -22 9 -34 20 -27 C 36 -15 26 7 0 25 Z"
          fill="rgba(244,227,74,0.10)"
          stroke={ACCENT}
          strokeWidth={sw}
          strokeLinejoin="round"
        />
      );
    case 'eye':
      return (
        <g stroke={ACCENT} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M -34 0 Q 0 -25 34 0 Q 0 25 -34 0 Z" fill="rgba(244,227,74,0.08)" />
          <circle cx={0} cy={0} r={11} />
          <circle cx={0} cy={0} r={4} fill={ACCENT} stroke="none" />
        </g>
      );
    case 'clock':
      return (
        <g stroke={ACCENT} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx={0} cy={0} r={28} fill="rgba(244,227,74,0.08)" />
          <line x1={0} y1={0} x2={0} y2={-16} />
          <line x1={0} y1={0} x2={13} y2={6} />
        </g>
      );
    case 'speech':
      return (
        <g stroke={ACCENT} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path
            d="M -27 -22 H 27 Q 35 -22 35 -14 V 10 Q 35 18 27 18 H -4 L -18 30 L -15 18 H -27 Q -35 18 -35 10 V -14 Q -35 -22 -27 -22 Z"
            fill="rgba(244,227,74,0.08)"
          />
          <circle cx={-13} cy={-2} r={3.2} fill={ACCENT} stroke="none" />
          <circle cx={0} cy={-2} r={3.2} fill={ACCENT} stroke="none" />
          <circle cx={13} cy={-2} r={3.2} fill={ACCENT} stroke="none" />
        </g>
      );
    case 'shield':
      return (
        <g stroke={ACCENT} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path
            d="M 0 -31 L 26 -19 V 2 C 26 18 12 28 0 33 C -12 28 -26 18 -26 2 V -19 Z"
            fill="rgba(244,227,74,0.08)"
          />
          <path d="M -10 1 L -2 9 L 12 -8" strokeWidth={5} />
        </g>
      );
    case 'steps':
      return (
        <g stroke={ACCENT} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M -28 22 V 6 H -10 V -10 H 8 V -26 H 28" />
          <line x1={-32} y1={22} x2={32} y2={22} />
          <path d="M 19 -33 L 28 -26 L 19 -19" strokeWidth={4.8} />
        </g>
      );
  }
}

function StagePropNode({ prop }: { prop: ComputedProp }) {
  return (
    <g
      transform={`translate(${prop.x}, ${prop.y}) scale(${prop.scale})`}
      opacity={prop.opacity}
    >
      <circle cx={0} cy={0} r={46} fill={ACCENT} opacity={0.07} />
      <PropVector kind={prop.kind} />
    </g>
  );
}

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
  const stage = computeStageFrame(format, timeline, frame);
  const { width, height, floorY, figures, arrow, prop, bubble, localFrame, titleLines, titleFontSize, titleLineHeight, titleCenterY, titleAnim } = stage;
  const staticLayers = getStaticLayers(width, height, floorY);

  let arrowNode: ReactNode = null;
  if (arrow) {
    arrowNode = (
      <g opacity={arrow.visible ? 1 : 0}>
        <path
          d={`M ${arrow.x1} ${arrow.y1} Q ${arrow.cx} ${arrow.cy} ${arrow.x2} ${arrow.y2}`}
          fill="none"
          stroke={ACCENT}
          strokeWidth={arrow.strokeWidth}
          strokeLinecap="round"
          strokeDasharray={arrow.pathLen}
          strokeDashoffset={arrow.pathLen * (1 - arrow.progress)}
        />
        {arrow.headOpacity > 0 && (
          <path
            d={`M ${arrow.hx1} ${arrow.hy1} L ${arrow.x2} ${arrow.y2} L ${arrow.hx2} ${arrow.hy2}`}
            fill="none"
            stroke={ACCENT}
            strokeWidth={arrow.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={arrow.headOpacity}
          />
        )}
      </g>
    );
  }

  return (
    <svg
      id="render-stage"
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      style={{ display: 'block', backgroundColor: BG_COLOR }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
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

      {/* Witte vlakke pictogrammen met subtiele emotie */}
      {figures.map((fp) => (
        <PictogramFigure key={`${stage.beatIndex}-${fp.fig.who}`} fp={fp} localFrame={localFrame} />
      ))}

      {/* Tekstwolkje bij sprekend personage; anders minimalistisch geel uitleg-icoon (#F4E34A) */}
      {bubble ? (
        <g
          transform={`translate(${bubble.left + bubble.width / 2}, ${bubble.top + bubble.height / 2}) scale(${bubble.scale}) translate(${-(bubble.left + bubble.width / 2)}, ${-(bubble.top + bubble.height / 2)})`}
          opacity={bubble.opacity}
        >
          <rect
            x={bubble.left}
            y={bubble.top}
            width={bubble.width}
            height={bubble.height}
            rx={26}
            fill="#FFFFFF"
            stroke={ACCENT}
            strokeWidth={6}
          />
          <polygon
            points={`${bubble.tailBaseLeft},${bubble.top + bubble.height - 4} ${bubble.tailTipX},${bubble.tailTipY} ${bubble.tailBaseRight},${bubble.top + bubble.height - 4}`}
            fill="#FFFFFF"
          />
          <polyline
            points={`${bubble.tailBaseLeft},${bubble.top + bubble.height - 4} ${bubble.tailTipX},${bubble.tailTipY} ${bubble.tailBaseRight},${bubble.top + bubble.height - 4}`}
            fill="none"
            stroke={ACCENT}
            strokeWidth={6}
            strokeLinejoin="round"
          />
          <line
            x1={bubble.tailBaseLeft + 4}
            y1={bubble.top + bubble.height - 3}
            x2={bubble.tailBaseRight - 4}
            y2={bubble.top + bubble.height - 3}
            stroke="#FFFFFF"
            strokeWidth={8}
          />
          {bubble.lines.map((ln, idx) => {
            const padY = (bubble.height - bubble.lines.length * bubble.lineHeight) / 2;
            return (
              <text
                key={idx}
                x={bubble.left + bubble.width / 2}
                y={bubble.top + padY + bubble.lineHeight * (idx + 0.5)}
                textAnchor="middle"
                dominantBaseline="central"
                fill={BG_COLOR}
                fontSize={bubble.fontSize}
                fontWeight="700"
                fontFamily="'Plus Jakarta Sans', 'Liberation Sans', 'DejaVu Sans', sans-serif"
              >
                {ln}
              </text>
            );
          })}
        </g>
      ) : (
        prop && <StagePropNode prop={prop} />
      )}

      {/* Gele pijl (#F4E34A) */}
      {arrowNode}

      {/* Grote zware gele titel (#F4E34A) */}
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
