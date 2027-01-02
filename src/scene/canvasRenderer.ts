import { computeArticulatedLegJoints, defaultHandsForPose, getPoseGeometry, PoseGeometry } from './poses';
import {
  computeStageFrame,
  ComputedProp,
  ComputedScenicProp,
  DEVIL_PURPLE,
  easeOutCubic,
  GRAIN_DOTS,
  LEGACY_ANIMATED_ROOMS,
  STAGE_ACCENT,
  STAGE_BG_COLOR,
  wrapBubbleLines,
} from './stageLayout';
import { computeNegationCrossPlan, evaluateNegationCrossState, NegationCrossVisualState } from './negationCue';
import { evaluateSectionCardAnim, SectionCard, wrapSectionCardTitle } from './sectionCard';
import { findBeatAtFrame, SceneTimeline } from './timeline';
import { resolveFigureColor } from './pronounRoles';
import {
  AMBER_GOLD,
  DarkAccessoryId,
  drawNoirAccessoryMotion,
  drawNoirBackgroundCached,
  drawNoirForegroundAtmosphere,
  getNoirRoomMeta,
  pickDarkStoryAccessories,
  pickNoirRoomForBeat,
  shouldDesaturateBeat,
} from './noirBackgrounds';
import {
  computeKenBurnsTransform,
  evaluateCinematicFx,
  planBeatCinematicFx,
} from './cinematicFx';
import { pickUnspokenSceneForBeat } from './unspokenLibrary';
import { drawMotionCardToContext } from './hyperMotion';
import {
  BarrierState,
  BeatEmotion,
  CharacterAccessory,
  ContrastTone,
  FigureFx,
  FigureGender,
  HandShape,
  PoseName,
  RoomSetting,
  SceneLighting,
  VideoFormat,
  WhisperWord,
} from './types';

interface StaticCanvasLayers {
  bgCanvas: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
}

const staticLayerMap = new Map<string, StaticCanvasLayers>();
let sharedFigureCanvas: HTMLCanvasElement | null = null;
const unspokenImageCache = new Map<string, HTMLImageElement>();
const unspokenImageListeners = new Set<() => void>();

export function onUnspokenSceneImageLoaded(cb: () => void): () => void {
  unspokenImageListeners.add(cb);
  return () => {
    unspokenImageListeners.delete(cb);
  };
}

function getUnspokenSceneImage(url: string): HTMLImageElement | null {
  if (typeof Image === 'undefined' || !url) return null;
  const cached = unspokenImageCache.get(url);
  if (cached) {
    return cached.complete && cached.naturalWidth > 0 ? cached : null;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => {
    for (const listener of unspokenImageListeners) {
      try {
        listener();
      } catch {
        // Ignore individual listener errors
      }
    }
  };
  img.onerror = () => {
    // Leave failed entry cached so we do not spam retries every frame
  };
  img.src = url;
  unspokenImageCache.set(url, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
): void {
  const iw = img.naturalWidth || targetW;
  const ih = img.naturalHeight || targetH;
  const srcRatio = iw / Math.max(1, ih);
  const dstRatio = targetW / Math.max(1, targetH);
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (srcRatio > dstRatio) {
    sw = ih * dstRatio;
    sx = (iw - sw) * 0.5;
  } else {
    sh = iw / Math.max(0.01, dstRatio);
    // Slight upper-center framing preserves faces/heads on 16:9 crops
    sy = Math.max(0, (ih - sh) * 0.36);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
}

function getFigureTempCanvas(): HTMLCanvasElement {
  if (!sharedFigureCanvas) {
    sharedFigureCanvas = document.createElement('canvas');
    sharedFigureCanvas.width = 560;
    sharedFigureCanvas.height = 600;
  }
  return sharedFigureCanvas;
}

function getStaticCanvasLayers(
  width: number,
  height: number,
  floorY: number,
): StaticCanvasLayers {
  const key = `${width}x${height}_${floorY}`;
  const existing = staticLayerMap.get(key);
  if (existing) return existing;

  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bgCtx = bgCanvas.getContext('2d')!;

  bgCtx.fillStyle = STAGE_BG_COLOR;
  bgCtx.fillRect(0, 0, width, height);

  // Subtle architectural monochrome square grid (reference dark editorial aesthetic, strictly 3-color compliant)
  const gridStep = height > width ? 72 : 80;
  bgCtx.save();
  bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.042)';
  bgCtx.lineWidth = 1;
  bgCtx.beginPath();
  for (let gx = (width % gridStep) * 0.5; gx < width; gx += gridStep) {
    const px = Math.round(gx) + 0.5;
    bgCtx.moveTo(px, 0);
    bgCtx.lineTo(px, height);
  }
  for (let gy = (height % gridStep) * 0.5; gy < height; gy += gridStep) {
    const py = Math.round(gy) + 0.5;
    bgCtx.moveTo(0, py);
    bgCtx.lineTo(width, py);
  }
  bgCtx.stroke();
  bgCtx.restore();

  // Whisper-thin centered floor reference line (no muddy yellow fog wash)
  const floorX = width * 0.08;
  const floorW = width * 0.84;
  const floorGrad = bgCtx.createLinearGradient(floorX, floorY, floorX + floorW, floorY);
  floorGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  floorGrad.addColorStop(0.18, 'rgba(255, 255, 255, 0.12)');
  floorGrad.addColorStop(0.82, 'rgba(255, 255, 255, 0.12)');
  floorGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  bgCtx.fillStyle = floorGrad;
  bgCtx.fillRect(floorX, floorY, floorW, 1.5);

  const overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = width;
  overlayCanvas.height = height;
  const ovCtx = overlayCanvas.getContext('2d')!;

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = 64;
  tileCanvas.height = 64;
  const tileCtx = tileCanvas.getContext('2d')!;
  for (const d of GRAIN_DOTS) {
    tileCtx.fillStyle = d.light ? 'rgba(255, 255, 255, 0.022)' : 'rgba(0, 0, 0, 0.05)';
    tileCtx.fillRect(d.x, d.y, 1.2, 1.2);
  }
  const pat = ovCtx.createPattern(tileCanvas, 'repeat');
  if (pat) {
    ovCtx.fillStyle = pat;
    ovCtx.fillRect(0, 0, width, height);
  }

  ovCtx.save();
  ovCtx.translate(width * 0.5, height * 0.5);
  ovCtx.scale(width * 0.78, height * 0.78);
  const vigGrad = ovCtx.createRadialGradient(0, 0, 0.48, 0, 0, 1);
  vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vigGrad.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
  ovCtx.fillStyle = vigGrad;
  ovCtx.fillRect(-1.5, -1.5, 3, 3);
  ovCtx.restore();

  const created = { bgCanvas, overlayCanvas };
  staticLayerMap.set(key, created);
  return created;
}

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawFacialFeatures(
  ctx: CanvasRenderingContext2D,
  emotion: BeatEmotion,
  eyeOff: number,
  isTalking = false,
  localFrame = 0,
  eyesClosed = false,
  isGirl = false,
): void {
  const lx = -11 + eyeOff;
  const rx = 11 + eyeOff;
  const mx = eyeOff * 0.65;

  ctx.fillStyle = STAGE_BG_COLOR;
  ctx.strokeStyle = STAGE_BG_COLOR;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawTalkingMouth = () => {
    const openAmt = 0.25 + Math.abs(Math.sin(localFrame * 0.42)) * 0.75;
    ctx.beginPath();
    ctx.ellipse(mx, -244, 6.2 + openAmt * 2.2, 2.6 + openAmt * 5.8, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  if (eyesClosed) {
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(lx - 5.5, -262);
    ctx.quadraticCurveTo(lx, -257.5, lx + 5.5, -262);
    ctx.moveTo(rx - 5.5, -262);
    ctx.quadraticCurveTo(rx, -257.5, rx + 5.5, -262);
    ctx.stroke();
    if (isTalking) drawTalkingMouth();
    else {
      const isUncomfortable =
        emotion === 'anxious' ||
        emotion === 'ashamed' ||
        emotion === 'sad' ||
        emotion === 'tense' ||
        emotion === 'overwhelmed' ||
        emotion === 'disgusted' ||
        emotion === 'pleading' ||
        emotion === 'angry';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (isUncomfortable) {
        ctx.moveTo(mx - 6.5, -242);
        ctx.quadraticCurveTo(mx, -246.5, mx + 6.5, -242);
      } else {
        ctx.moveTo(mx - 6, -245);
        ctx.quadraticCurveTo(mx, -240, mx + 6, -245);
      }
      ctx.stroke();
    }
    return;
  }

  switch (emotion) {
    case 'confident': {
      ctx.beginPath();
      ctx.arc(lx, -263, 4.5, 0, Math.PI * 2);
      ctx.arc(rx, -263, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(lx - 6, -275);
      ctx.lineTo(lx + 5, -273);
      ctx.moveTo(rx - 5, -276);
      ctx.lineTo(rx + 6, -278);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.moveTo(mx - 7, -245);
        ctx.quadraticCurveTo(mx + 1, -240, mx + 9, -246);
        ctx.stroke();
      }
      break;
    }
    case 'curious': {
      ctx.beginPath();
      ctx.arc(lx, -263, 4.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(rx, -264, 5.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(lx - 5, -274);
      ctx.lineTo(lx + 5, -274);
      ctx.moveTo(rx - 6, -277);
      ctx.quadraticCurveTo(rx, -282, rx + 6, -277);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.moveTo(mx - 5, -243);
        ctx.lineTo(mx + 6, -246);
        ctx.stroke();
      }
      break;
    }
    case 'tense': {
      ctx.beginPath();
      ctx.arc(lx, -263, 4.2, 0, Math.PI * 2);
      ctx.arc(rx, -263, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(lx - 6, -277);
      ctx.lineTo(lx + 6, -272);
      ctx.moveTo(rx - 6, -272);
      ctx.lineTo(rx + 6, -277);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.moveTo(mx - 8, -242);
        ctx.quadraticCurveTo(mx, -247, mx + 8, -242);
        ctx.stroke();
      }
      break;
    }
    case 'shocked': {
      ctx.beginPath();
      ctx.arc(lx, -266, 5.4, 0, Math.PI * 2);
      ctx.arc(rx, -266, 5.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(lx - 6, -278);
      ctx.quadraticCurveTo(lx, -283, lx + 6, -279);
      ctx.moveTo(rx - 6, -279);
      ctx.quadraticCurveTo(rx, -283, rx + 6, -278);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.ellipse(mx, -245, 4.4, 5.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'happy': {
      ctx.beginPath();
      ctx.arc(lx, -264, 4.5, 0, Math.PI * 2);
      ctx.arc(rx, -264, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(lx - 5, -275);
      ctx.quadraticCurveTo(lx, -278, lx + 5, -275);
      ctx.moveTo(rx - 5, -275);
      ctx.quadraticCurveTo(rx, -278, rx + 5, -275);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(mx - 9, -247);
        ctx.quadraticCurveTo(mx, -237, mx + 9, -247);
        ctx.stroke();
      }
      break;
    }
    case 'angry': {
      // Strictly monochrome: fierce slanted eyes, thick V-brows, huge black roaring mouth with jagged white teeth, black pulsing vein
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.ellipse(lx, -262, 5.2, 3.6, 0.28, 0, Math.PI * 2);
      ctx.ellipse(rx, -262, 5.2, 3.6, -0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(lx - 8, -280);
      ctx.lineTo(lx + 7, -268);
      ctx.moveTo(rx + 8, -280);
      ctx.lineTo(rx - 7, -268);
      ctx.stroke();
      const roar = 0.6 + Math.abs(Math.sin(localFrame * 0.55)) * 0.4;
      const mw = 11 + roar * 3.5;
      const mh = 6.5 + roar * 7.5;
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.ellipse(mx, -242, mw, mh, 0, 0, Math.PI * 2);
      ctx.fill();
      // White jagged upper & lower teeth inside roaring black mouth (zero red!)
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const tx = mx + i * (mw * 0.34);
        ctx.moveTo(tx - 2.2, -242 - mh * 0.72);
        ctx.lineTo(tx, -242 - mh * 0.16);
        ctx.lineTo(tx + 2.2, -242 - mh * 0.72);
      }
      ctx.fill();
      // Pulsing angular black vein mark on forehead
      const veinPulse = 0.85 + Math.sin(localFrame * 0.55) * 0.18;
      ctx.save();
      ctx.translate(22, -282);
      ctx.scale(veinPulse, veinPulse);
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-6, -2); ctx.quadraticCurveTo(-2, -2, -2, -6);
      ctx.moveTo(6, -2); ctx.quadraticCurveTo(2, -2, 2, -6);
      ctx.moveTo(-6, 2); ctx.quadraticCurveTo(-2, 2, -2, 6);
      ctx.moveTo(6, 2); ctx.quadraticCurveTo(2, 2, 2, 6);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'in_love': {
      // Strictly monochrome: black diagonal hatch blush + pulsing black heart eyes with white sparkle dot
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (const bx of [lx - 7, rx + 2]) {
        for (let i = 0; i < 3; i++) {
          ctx.moveTo(bx + i * 3.8 - 1, -246);
          ctx.lineTo(bx + i * 3.8 + 2.4, -252);
        }
      }
      ctx.stroke();
      const pulse = 1 + Math.sin(localFrame * 0.25) * 0.14;
      for (const ex of [lx, rx]) {
        ctx.save();
        ctx.translate(ex, -263);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = STAGE_BG_COLOR;
        ctx.beginPath();
        ctx.moveTo(0, 6.2);
        ctx.bezierCurveTo(-10, -1, -10, -9, 0, -3.5);
        ctx.bezierCurveTo(10, -9, 10, -1, 0, 6.2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-2.5, -3.0, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (isTalking) drawTalkingMouth();
      else {
        ctx.strokeStyle = STAGE_BG_COLOR;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(mx - 8, -246);
        ctx.quadraticCurveTo(mx, -237, mx + 8, -246);
        ctx.stroke();
      }
      break;
    }
    case 'sad': {
      // Droopy angled brows, sad eyes with crisp white glint & small black tear outline, deep downturn frown
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.arc(lx, -261, 4.3, 0, Math.PI * 2);
      ctx.arc(rx, -261, 4.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(lx - 1.4, -262.4, 1.3, 0, Math.PI * 2);
      ctx.arc(rx - 1.4, -262.4, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.moveTo(lx - 7, -271);
      ctx.lineTo(lx + 6, -277);
      ctx.moveTo(rx + 7, -271);
      ctx.lineTo(rx - 6, -277);
      ctx.stroke();
      // Monochrome teardrop rolling gently down left cheek
      const tearDrop = (localFrame * 0.45) % 14;
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.moveTo(lx - 1, -254 + tearDrop);
      ctx.quadraticCurveTo(lx - 4.2, -248 + tearDrop, lx - 1, -247 + tearDrop);
      ctx.quadraticCurveTo(lx + 2.2, -248 + tearDrop, lx - 1, -254 + tearDrop);
      ctx.fill();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(mx - 8, -239);
        ctx.quadraticCurveTo(mx, -249, mx + 8, -239);
        ctx.stroke();
      }
      break;
    }
    case 'ashamed': {
      // Downcast squinting eyes, black hatch blush, small tight mouth
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.moveTo(lx - 5.5, -261);
      ctx.quadraticCurveTo(lx, -257, lx + 5.5, -261);
      ctx.moveTo(rx - 5.5, -261);
      ctx.quadraticCurveTo(rx, -257, rx + 5.5, -261);
      ctx.stroke();
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (const bx of [lx - 7, rx + 2]) {
        for (let i = 0; i < 3; i++) {
          ctx.moveTo(bx + i * 3.8 - 1, -248);
          ctx.lineTo(bx + i * 3.8 + 2.4, -254);
        }
      }
      ctx.stroke();
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mx - 6, -243);
      ctx.quadraticCurveTo(mx, -246, mx + 6, -243);
      ctx.stroke();
      break;
    }
    case 'anxious': {
      // Wide white-ringed black eyes with tiny jittering pupils + wavy trembling mouth
      const j = Math.sin(localFrame * 1.1) * 1.1;
      for (const ex of [lx, rx]) {
        ctx.strokeStyle = STAGE_BG_COLOR;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ex, -263, 6.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = STAGE_BG_COLOR;
        ctx.beginPath();
        ctx.arc(ex + j, -263, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(lx - 7, -275);
      ctx.lineTo(lx + 5, -280);
      ctx.moveTo(rx + 7, -275);
      ctx.lineTo(rx - 5, -280);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mx - 9, -243);
      ctx.quadraticCurveTo(mx - 4.5, -247, mx, -243);
      ctx.quadraticCurveTo(mx + 4.5, -239, mx + 9, -243);
      ctx.stroke();
      break;
    }
    case 'arrogant': {
      // Half-lidded condescending eyes, cocked asymmetric brows, high smirk
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(lx - 6, -265);
      ctx.lineTo(lx + 6, -264);
      ctx.moveTo(rx - 6, -264);
      ctx.lineTo(rx + 6, -265);
      ctx.stroke();
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.arc(lx, -261.5, 3.2, 0, Math.PI * 2);
      ctx.arc(rx, -261.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(lx - 6, -274);
      ctx.lineTo(lx + 5, -271);
      ctx.moveTo(rx - 5, -278);
      ctx.quadraticCurveTo(rx + 1, -283, rx + 7, -277);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.moveTo(mx - 7, -244);
        ctx.quadraticCurveTo(mx + 4, -241, mx + 10, -249);
        ctx.stroke();
      }
      break;
    }
    case 'disgusted': {
      // Squinting unequal eyes, nose wrinkle line, crooked grimace
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(lx - 6, -265);
      ctx.lineTo(lx + 5, -262);
      ctx.lineTo(lx - 5, -259);
      ctx.moveTo(rx + 6, -265);
      ctx.lineTo(rx - 5, -262);
      ctx.lineTo(rx + 5, -259);
      ctx.stroke();
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(mx - 4, -253);
      ctx.lineTo(mx + 4, -255);
      ctx.stroke();
      ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.moveTo(mx - 9, -241);
      ctx.quadraticCurveTo(mx - 2, -248, mx + 9, -244);
      ctx.stroke();
      break;
    }
    case 'overwhelmed': {
      // Animated spinning spiral eyes + dizzy wide wavy mouth
      const spin = localFrame * 0.22;
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.2;
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        for (let t = 0; t <= 16; t++) {
          const ang = spin + t * 0.65;
          const r = 0.8 + t * 0.4;
          const px = ex + Math.cos(ang) * r;
          const py = -263 + Math.sin(ang) * r;
          if (t === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(mx - 9, -243);
      ctx.bezierCurveTo(mx - 3, -249, mx + 3, -237, mx + 9, -243);
      ctx.stroke();
      break;
    }
    case 'pleading': {
      // Big watery pleading eyes with double white glint, high upturned inner brows, teardrop & trembling pleading mouth
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.arc(lx, -262, 5.2, 0, Math.PI * 2);
      ctx.arc(rx, -262, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(lx - 1.7, -264.0, 1.8, 0, Math.PI * 2);
      ctx.arc(rx - 1.7, -264.0, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx + 1.5, -260.2, 0.9, 0, Math.PI * 2);
      ctx.arc(rx + 1.5, -260.2, 0.9, 0, Math.PI * 2);
      ctx.fill();
      // Steep upturned inner pleading eyebrows
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.moveTo(lx - 7, -271);
      ctx.quadraticCurveTo(lx - 1, -274, lx + 6, -279);
      ctx.moveTo(rx + 7, -271);
      ctx.quadraticCurveTo(rx + 1, -274, rx - 6, -279);
      ctx.stroke();
      // Subtle monochrome teardrop welling beneath outer eye
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.moveTo(lx - 3.5, -254.5);
      ctx.quadraticCurveTo(lx - 6.4, -249.5, lx - 3.5, -248.5);
      ctx.quadraticCurveTo(lx - 0.6, -249.5, lx - 3.5, -254.5);
      ctx.fill();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(mx - 6.5, -241);
        ctx.quadraticCurveTo(mx, -247, mx + 6.5, -241);
        ctx.stroke();
      }
      break;
    }
    case 'relaxed': {
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.arc(lx, -262, 4.1, 0, Math.PI * 2);
      ctx.arc(rx, -262, 4.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(lx - 5, -273);
      ctx.quadraticCurveTo(lx, -276, lx + 5, -273);
      ctx.moveTo(rx - 5, -273);
      ctx.quadraticCurveTo(rx, -276, rx + 5, -273);
      ctx.stroke();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(mx - 7, -245);
        ctx.quadraticCurveTo(mx, -239, mx + 7, -245);
        ctx.stroke();
      }
      break;
    }
    case 'neutral':
    default: {
      ctx.beginPath();
      ctx.arc(lx, -263, 4.5, 0, Math.PI * 2);
      ctx.arc(rx, -263, 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (isTalking) drawTalkingMouth();
      else {
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(mx - 5, -244);
        ctx.lineTo(mx + 5, -244);
        ctx.stroke();
      }
      break;
    }
  }

  if (isGirl && !eyesClosed) {
    ctx.strokeStyle = STAGE_BG_COLOR;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx - 4.5, -265);
    ctx.lineTo(lx - 8, -268);
    ctx.moveTo(rx + 4.5, -265);
    ctx.lineTo(rx + 8, -268);
    ctx.stroke();
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return `rgba(244, 227, 74, ${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function drawCanvasProp(
  ctx: CanvasRenderingContext2D,
  prop: ComputedProp,
  accentColor: string = STAGE_ACCENT,
  secondaryColor: string = '#FFFFFF',
): void {
  ctx.save();
  ctx.globalAlpha = prop.opacity;
  ctx.translate(prop.x, prop.y);
  ctx.scale(prop.scale, prop.scale);

  // Luxury editorial medallion frame
  if (prop.kind !== 'like' && prop.kind !== 'subscribe') {
    const outerGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, 50);
    outerGrad.addColorStop(0, hexToRgba(accentColor, 0.14));
    outerGrad.addColorStop(0.65, hexToRgba(accentColor, 0.05));
    outerGrad.addColorStop(1, hexToRgba(accentColor, 0));
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 50, 0, Math.PI * 2);
    ctx.fill();

    // Subtle crisp double hairline ring + 4 cardinal diamond accents
    ctx.strokeStyle = hexToRgba(accentColor, 0.28);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(secondaryColor, 0.22);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, 39, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = accentColor;
    for (const [dx, dy] of [
      [0, -44],
      [44, 0],
      [0, 44],
      [-44, 0],
    ] as Array<[number, number]>) {
      ctx.beginPath();
      ctx.moveTo(dx, dy - 3.2);
      ctx.lineTo(dx + 3.2, dy);
      ctx.lineTo(dx, dy + 3.2);
      ctx.lineTo(dx - 3.2, dy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.strokeStyle = accentColor;
  ctx.fillStyle = hexToRgba(accentColor, 0.12);
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (prop.kind) {
    case 'lightbulb': {
      ctx.beginPath();
      ctx.moveTo(-11, 10);
      ctx.bezierCurveTo(-11, 2, -22, -4, -22, -14);
      ctx.arc(0, -14, 22, Math.PI, 0, false);
      ctx.bezierCurveTo(22, -4, 11, 2, 11, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-9, 18);
      ctx.lineTo(9, 18);
      ctx.moveTo(-5, 26);
      ctx.lineTo(5, 26);
      ctx.moveTo(0, -43);
      ctx.lineTo(0, -51);
      ctx.moveTo(-29, -29);
      ctx.lineTo(-36, -35);
      ctx.moveTo(29, -29);
      ctx.lineTo(36, -35);
      ctx.stroke();
      break;
    }
    case 'question': {
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(-14, -20);
      ctx.bezierCurveTo(-14, -37, 16, -37, 16, -19);
      ctx.bezierCurveTo(16, -7, 0, -3, 0, 9);
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 24, 4.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'exclamation': {
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(0, -31);
      ctx.lineTo(0, 8);
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 23, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4.8;
      ctx.beginPath();
      ctx.moveTo(-27, -16);
      ctx.lineTo(-18, -11);
      ctx.moveTo(27, -16);
      ctx.lineTo(18, -11);
      ctx.stroke();
      break;
    }
    case 'heart': {
      ctx.fillStyle = hexToRgba(accentColor, 0.10);
      ctx.beginPath();
      ctx.moveTo(0, 25);
      ctx.bezierCurveTo(-26, 7, -36, -15, -20, -27);
      ctx.bezierCurveTo(-9, -34, 0, -22, 0, -16);
      ctx.bezierCurveTo(0, -22, 9, -34, 20, -27);
      ctx.bezierCurveTo(36, -15, 26, 7, 0, 25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'eye': {
      ctx.beginPath();
      ctx.moveTo(-34, 0);
      ctx.quadraticCurveTo(0, -25, 34, 0);
      ctx.quadraticCurveTo(0, 25, -34, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'clock': {
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -16);
      ctx.moveTo(0, 0);
      ctx.lineTo(13, 6);
      ctx.stroke();
      break;
    }
    case 'speech': {
      ctx.beginPath();
      ctx.moveTo(-27, -22);
      ctx.lineTo(27, -22);
      ctx.quadraticCurveTo(35, -22, 35, -14);
      ctx.lineTo(35, 10);
      ctx.quadraticCurveTo(35, 18, 27, 18);
      ctx.lineTo(-4, 18);
      ctx.lineTo(-18, 30);
      ctx.lineTo(-15, 18);
      ctx.lineTo(-27, 18);
      ctx.quadraticCurveTo(-35, 18, -35, 10);
      ctx.lineTo(-35, -14);
      ctx.quadraticCurveTo(-35, -22, -27, -22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentColor;
      for (const dx of [-13, 0, 13]) {
        ctx.beginPath();
        ctx.arc(dx, -2, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'shield': {
      ctx.beginPath();
      ctx.moveTo(0, -31);
      ctx.lineTo(26, -19);
      ctx.lineTo(26, 2);
      ctx.bezierCurveTo(26, 18, 12, 28, 0, 33);
      ctx.bezierCurveTo(-12, 28, -26, 18, -26, 2);
      ctx.lineTo(-26, -19);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-10, 1);
      ctx.lineTo(-2, 9);
      ctx.lineTo(12, -8);
      ctx.stroke();
      break;
    }
    case 'steps': {
      ctx.beginPath();
      ctx.moveTo(-28, 22);
      ctx.lineTo(-28, 6);
      ctx.lineTo(-10, 6);
      ctx.lineTo(-10, -10);
      ctx.lineTo(8, -10);
      ctx.lineTo(8, -26);
      ctx.lineTo(28, -26);
      ctx.moveTo(-32, 22);
      ctx.lineTo(32, 22);
      ctx.stroke();
      ctx.lineWidth = 4.8;
      ctx.beginPath();
      ctx.moveTo(19, -33);
      ctx.lineTo(28, -26);
      ctx.lineTo(19, -19);
      ctx.stroke();
      break;
    }
    case 'broken_heart': {
      ctx.fillStyle = hexToRgba(accentColor, 0.08);
      ctx.beginPath();
      ctx.moveTo(0, 26);
      ctx.bezierCurveTo(-26, 8, -36, -15, -20, -27);
      ctx.bezierCurveTo(-9, -34, 0, -22, 0, -16);
      ctx.bezierCurveTo(0, -22, 9, -34, 20, -27);
      ctx.bezierCurveTo(36, -15, 26, 8, 0, 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.moveTo(1, -15);
      ctx.lineTo(-6, -4);
      ctx.lineTo(5, 6);
      ctx.lineTo(-2, 20);
      ctx.stroke();
      break;
    }
    case 'brain': {
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.bezierCurveTo(-12, -28, -22, -22, -21, -11);
      ctx.bezierCurveTo(-29, -8, -30, 8, -20, 12);
      ctx.bezierCurveTo(-19, 24, -6, 26, 0, 19);
      ctx.bezierCurveTo(6, 26, 19, 24, 20, 12);
      ctx.bezierCurveTo(30, 8, 29, -8, 21, -11);
      ctx.bezierCurveTo(22, -22, 12, -28, 0, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(0, 19);
      ctx.moveTo(-14, -7);
      ctx.quadraticCurveTo(-7, -11, 0, -5);
      ctx.moveTo(-15, 5);
      ctx.quadraticCurveTo(-8, 1, 0, 7);
      ctx.moveTo(14, -7);
      ctx.quadraticCurveTo(7, -11, 0, -5);
      ctx.moveTo(15, 5);
      ctx.quadraticCurveTo(8, 1, 0, 7);
      ctx.stroke();
      break;
    }
    case 'flame': {
      ctx.fillStyle = hexToRgba(accentColor, 0.12);
      ctx.beginPath();
      ctx.moveTo(0, 30);
      ctx.bezierCurveTo(-24, 28, -28, 4, -14, -10);
      ctx.bezierCurveTo(-8, -16, -2, -26, 2, -33);
      ctx.bezierCurveTo(6, -19, 14, -16, 16, -2);
      ctx.bezierCurveTo(22, -6, 24, -13, 22, -18);
      ctx.bezierCurveTo(32, 0, 26, 28, 0, 30);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.bezierCurveTo(-8, 18, -8, 4, 2, -4);
      ctx.bezierCurveTo(10, 4, 10, 18, 0, 22);
      ctx.stroke();
      break;
    }
    case 'crown': {
      ctx.fillStyle = hexToRgba(accentColor, 0.11);
      ctx.beginPath();
      ctx.moveTo(-28, 18);
      ctx.lineTo(-32, -16);
      ctx.lineTo(-14, -2);
      ctx.lineTo(0, -24);
      ctx.lineTo(14, -2);
      ctx.lineTo(32, -16);
      ctx.lineTo(28, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-26, 26);
      ctx.lineTo(26, 26);
      ctx.stroke();
      break;
    }
    case 'lightning': {
      ctx.fillStyle = hexToRgba(accentColor, 0.14);
      ctx.beginPath();
      ctx.moveTo(6, -34);
      ctx.lineTo(-18, 4);
      ctx.lineTo(-1, 4);
      ctx.lineTo(-8, 34);
      ctx.lineTo(20, -6);
      ctx.lineTo(3, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'lock': {
      ctx.beginPath();
      ctx.arc(0, -14, 13, Math.PI, 0, false);
      ctx.lineTo(13, -2);
      ctx.moveTo(-13, -14);
      ctx.lineTo(-13, -2);
      ctx.stroke();
      drawRoundedRectPath(ctx, -24, -2, 48, 32, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 12, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(0, 22);
      ctx.stroke();
      break;
    }
    case 'target': {
      ctx.beginPath();
      ctx.arc(0, 0, 29, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(18, -18);
      ctx.lineTo(33, -33);
      ctx.moveTo(22, -31);
      ctx.lineTo(33, -33);
      ctx.lineTo(31, -22);
      ctx.stroke();
      break;
    }
    case 'money': {
      ctx.beginPath();
      ctx.arc(0, 0, 29, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 5.0;
      ctx.beginPath();
      ctx.arc(3, 0, 12, Math.PI * 0.25, Math.PI * 1.75, false);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-16, -4);
      ctx.lineTo(4, -4);
      ctx.moveTo(-16, 4);
      ctx.lineTo(4, 4);
      ctx.stroke();
      break;
    }
    case 'warning': {
      ctx.fillStyle = hexToRgba(accentColor, 0.11);
      ctx.beginPath();
      ctx.moveTo(0, -30);
      ctx.lineTo(31, 24);
      ctx.lineTo(-31, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(0, 8);
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 16, 3.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'star': {
      ctx.fillStyle = hexToRgba(accentColor, 0.13);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 === 0 ? 31 : 13;
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'scale': {
      ctx.lineWidth = 4.8;
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(0, 26);
      ctx.moveTo(-16, 26);
      ctx.lineTo(16, 26);
      ctx.moveTo(-26, -14);
      ctx.lineTo(26, -14);
      ctx.moveTo(-26, -14);
      ctx.lineTo(-34, 6);
      ctx.lineTo(-18, 6);
      ctx.closePath();
      ctx.moveTo(26, -14);
      ctx.lineTo(18, 6);
      ctx.lineTo(34, 6);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'fist': {
      drawRoundedRectPath(ctx, -20, -18, 40, 32, 10);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(-10, -18);
      ctx.lineTo(-10, -4);
      ctx.moveTo(0, -18);
      ctx.lineTo(0, -4);
      ctx.moveTo(10, -18);
      ctx.lineTo(10, -4);
      ctx.moveTo(-20, -2);
      ctx.lineTo(-6, 4);
      ctx.moveTo(-12, 14);
      ctx.lineTo(-12, 26);
      ctx.lineTo(12, 26);
      ctx.lineTo(12, 14);
      ctx.stroke();
      break;
    }
    case 'door': {
      drawRoundedRectPath(ctx, -18, -32, 36, 60, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-26, 28);
      ctx.lineTo(26, 28);
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(10, 2, 3.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'stairs': {
      ctx.beginPath();
      ctx.moveTo(-30, 26);
      ctx.lineTo(-14, 26);
      ctx.lineTo(-14, 10);
      ctx.lineTo(2, 10);
      ctx.lineTo(2, -6);
      ctx.lineTo(18, -6);
      ctx.lineTo(18, -22);
      ctx.lineTo(30, -22);
      ctx.moveTo(-30, 26);
      ctx.lineTo(30, -22);
      ctx.stroke();
      break;
    }
    case 'key': {
      ctx.beginPath();
      ctx.arc(-14, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-1, 0);
      ctx.lineTo(30, 0);
      ctx.moveTo(16, 0);
      ctx.lineTo(16, 12);
      ctx.moveTo(26, 0);
      ctx.lineTo(26, 10);
      ctx.stroke();
      break;
    }
    case 'magnet': {
      ctx.lineWidth = 7.0;
      ctx.beginPath();
      ctx.moveTo(-20, -24);
      ctx.lineTo(-20, 4);
      ctx.arc(0, 4, 20, Math.PI, 0, true);
      ctx.lineTo(20, -24);
      ctx.stroke();
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(-26, -16);
      ctx.lineTo(-14, -16);
      ctx.moveTo(14, -16);
      ctx.lineTo(26, -16);
      ctx.stroke();
      break;
    }
    case 'mask': {
      ctx.beginPath();
      ctx.moveTo(-28, -20);
      ctx.lineTo(28, -20);
      ctx.quadraticCurveTo(28, 22, 0, 30);
      ctx.quadraticCurveTo(-28, 22, -28, -20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.ellipse(-11, -4, 5.2, 3.2, 0.2, 0, Math.PI * 2);
      ctx.ellipse(11, -4, 5.2, 3.2, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(-10, 13);
      ctx.quadraticCurveTo(0, 19, 10, 13);
      ctx.stroke();
      break;
    }
    case 'hourglass': {
      ctx.beginPath();
      ctx.moveTo(-20, -28);
      ctx.lineTo(20, -28);
      ctx.moveTo(-20, 28);
      ctx.lineTo(20, 28);
      ctx.moveTo(-16, -28);
      ctx.lineTo(16, 28);
      ctx.moveTo(16, -28);
      ctx.lineTo(-16, 28);
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.moveTo(-9, 24);
      ctx.lineTo(9, 24);
      ctx.lineTo(0, 8);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'mirror': {
      ctx.beginPath();
      ctx.ellipse(0, -4, 21, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.lineTo(-2, -22);
      ctx.moveTo(-10, -2);
      ctx.lineTo(8, -20);
      ctx.stroke();
      break;
    }
    case 'compass': {
      ctx.beginPath();
      ctx.arc(0, 0, 29, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.moveTo(0, -19);
      ctx.lineTo(8, 0);
      ctx.lineTo(0, 19);
      ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -19);
      ctx.lineTo(7, 0);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'mic': {
      drawRoundedRectPath(ctx, -11, -30, 22, 34, 11);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -4, 19, 0, Math.PI, false);
      ctx.moveTo(0, 15);
      ctx.lineTo(0, 28);
      ctx.moveTo(-13, 28);
      ctx.lineTo(13, 28);
      ctx.stroke();
      break;
    }
    case 'trophy': {
      ctx.beginPath();
      ctx.moveTo(-18, -26);
      ctx.lineTo(18, -26);
      ctx.lineTo(13, 2);
      ctx.quadraticCurveTo(0, 14, -13, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-18, -18);
      ctx.quadraticCurveTo(-31, -16, -18, -2);
      ctx.moveTo(18, -18);
      ctx.quadraticCurveTo(31, -16, 18, -2);
      ctx.moveTo(0, 9);
      ctx.lineTo(0, 24);
      ctx.moveTo(-14, 24);
      ctx.lineTo(14, 24);
      ctx.stroke();
      break;
    }
    case 'chain': {
      ctx.lineWidth = 5.4;
      drawRoundedRectPath(ctx, -28, -12, 28, 20, 10);
      ctx.stroke();
      drawRoundedRectPath(ctx, 0, -8, 28, 20, 10);
      ctx.stroke();
      break;
    }
    case 'moon': {
      ctx.fillStyle = hexToRgba(accentColor, 0.14);
      ctx.beginPath();
      ctx.arc(4, 0, 26, Math.PI * 0.25, Math.PI * 1.75, false);
      ctx.quadraticCurveTo(-14, 0, 4 + Math.cos(Math.PI * 0.25) * 26, Math.sin(Math.PI * 0.25) * 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'phone': {
      drawRoundedRectPath(ctx, -17, -30, 34, 60, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(0, 21, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(-7, -21);
      ctx.lineTo(7, -21);
      ctx.stroke();
      break;
    }
    case 'check': {
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(-12, 1);
      ctx.lineTo(-3, 11);
      ctx.lineTo(14, -10);
      ctx.stroke();
      break;
    }
    case 'like': {
      // Minimalist YouTube-style Like pill button with crisp thumbs-up icon
      drawRoundedRectPath(ctx, -48, -23, 96, 46, 23);
      ctx.fillStyle = hexToRgba(accentColor, 0.22);
      ctx.fill();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4.2;
      ctx.stroke();

      // Thumbs-up cuff
      ctx.fillStyle = accentColor;
      drawRoundedRectPath(ctx, -35, -2, 8.5, 16, 2.5);
      ctx.fill();

      // Thumbs-up palm & thumb
      ctx.beginPath();
      ctx.moveTo(-24, -2);
      ctx.lineTo(-17, -14);
      ctx.quadraticCurveTo(-14, -18, -11, -14);
      ctx.lineTo(-12, -4);
      ctx.lineTo(-4, -4);
      ctx.quadraticCurveTo(-0.5, -4, -1.5, 0.5);
      ctx.lineTo(-3.5, 10.5);
      ctx.quadraticCurveTo(-4.5, 14, -8.5, 14);
      ctx.lineTo(-22, 14);
      ctx.quadraticCurveTo(-24, 14, -24, 11);
      ctx.closePath();
      ctx.fill();

      // Crisp LIKE label with generous padding
      ctx.font = '800 15px "Plus Jakarta Sans", "Liberation Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = secondaryColor;
      ctx.fillText('LIKE', 19, 1);
      break;
    }
    case 'subscribe': {
      // High-contrast Subscribe pill button with yellow fill and crisp dark label + play icon
      drawRoundedRectPath(ctx, -66, -23, 132, 46, 23);
      ctx.fillStyle = accentColor;
      ctx.fill();
      ctx.strokeStyle = '#07080c';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Crisp play triangle on left
      ctx.fillStyle = '#07080c';
      ctx.beginPath();
      ctx.moveTo(-51, -7.5);
      ctx.lineTo(-51, 7.5);
      ctx.lineTo(-39, 0);
      ctx.closePath();
      ctx.fill();

      ctx.font = '900 15px "Plus Jakarta Sans", "Liberation Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#07080c';
      ctx.fillText('SUBSCRIBE', 10, 1);
      break;
    }
  }

  ctx.restore();
}

function quadPoint(
  p0x: number,
  p0y: number,
  cx: number,
  cy: number,
  p2x: number,
  p2y: number,
  t: number,
): [number, number] {
  const mt = 1 - t;
  return [
    mt * mt * p0x + 2 * mt * t * cx + t * t * p2x,
    mt * mt * p0y + 2 * mt * t * cy + t * t * p2y,
  ];
}

function quadTangent(
  p0x: number,
  p0y: number,
  cx: number,
  cy: number,
  p2x: number,
  p2y: number,
  t: number,
): [number, number] {
  const mt = 1 - t;
  const dx = 2 * mt * (cx - p0x) + 2 * t * (p2x - cx);
  const dy = 2 * mt * (cy - p0y) + 2 * t * (p2y - cy);
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

/**
 * Draws crisp subtle dark edge lines ONLY along the two outer sides of a forearm
 * (and smoothly around the rounded hand tip), NEVER slicing across the middle of
 * the elbow or shoulder joint.
 */
function drawForearmEdgeContours(
  ctx: CanvasRenderingContext2D,
  arm: [number, number, number, number, number, number],
  tStart: number,
  armWidth = 17,
  edgeWidth = 2.6,
): void {
  const [sx, sy, ex, ey, hx, hy] = arm;
  const steps = 14;
  const r = armWidth / 2 + edgeWidth * 0.45;
  const upperPts: Array<[number, number]> = [];
  const lowerPts: Array<[number, number]> = [];

  for (let i = 0; i <= steps; i++) {
    const t = tStart + (1 - tStart) * (i / steps);
    const [px, py] = quadPoint(sx, sy, ex, ey, hx, hy, t);
    const [tx, ty] = quadTangent(sx, sy, ex, ey, hx, hy, t);
    const nx = -ty;
    const ny = tx;
    upperPts.push([px + nx * r, py + ny * r]);
    lowerPts.push([px - nx * r, py - ny * r]);
  }

  ctx.save();
  ctx.strokeStyle = STAGE_BG_COLOR;
  ctx.lineWidth = edgeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Side edge 1
  ctx.beginPath();
  upperPts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.stroke();

  // Side edge 2
  ctx.beginPath();
  lowerPts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.stroke();

  // Smooth rounded cap only around the fingertip (never at tStart!)
  const [endX, endY] = quadPoint(sx, sy, ex, ey, hx, hy, 1);
  const [etx, ety] = quadTangent(sx, sy, ex, ey, hx, hy, 1);
  const startAngle = Math.atan2(etx, -ety);
  ctx.beginPath();
  ctx.arc(endX, endY, r, startAngle, startAngle - Math.PI, true);
  ctx.stroke();
  ctx.restore();
}

function drawSmoothArm(
  ctx: CanvasRenderingContext2D,
  arm: [number, number, number, number, number, number],
  outlineForearm: boolean,
  armWidth = 17,
  bodyColor = '#FFFFFF',
  tStart = 0.42,
): void {
  const [sx, sy, ex, ey, hx, hy] = arm;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Continuous seamless upper-arm -> elbow -> forearm -> hand
  ctx.strokeStyle = bodyColor;
  ctx.lineWidth = armWidth;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(ex, ey, hx, hy);
  ctx.stroke();

  if (outlineForearm) {
    drawForearmEdgeContours(ctx, arm, tStart, armWidth, 2.6);
  }
}

function drawHandOnChin(
  ctx: CanvasRenderingContext2D,
  arm: [number, number, number, number, number, number],
  armWidth = 17,
  bodyColor = '#FFFFFF',
): void {
  const [sx, sy, ex, ey, hx, hy] = arm;
  const steps = 12;
  const tStart = 0.52;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Repaint the forearm tip cleanly in front of the jawline (bodyColor fill, NO cross-cut!)
  ctx.strokeStyle = bodyColor;
  ctx.lineWidth = armWidth;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = tStart + (1 - tStart) * (i / steps);
    const [px, py] = quadPoint(sx, sy, ex, ey, hx, hy, t);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Only side edge contours + fingertip arc (continuous from the elbow!)
  drawForearmEdgeContours(ctx, arm, 0.54, armWidth, 2.6);
  ctx.restore();
}

function drawDevilTail(
  ctx: CanvasRenderingContext2D,
  color: string,
  localFrame: number,
  pose: PoseName,
): void {
  const speed = pose === 'devil_scare' || pose === 'devil_threat' ? 0.28 : 0.14;
  const amp = pose === 'devil_scare' || pose === 'devil_threat' ? 14 : 9;
  const sway = Math.sin(localFrame * speed) * amp;
  const tipX = -104 + sway * 0.5;
  const tipY = -182 + Math.cos(localFrame * speed * 0.85) * 6;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Clean S-curve yellow tail starting from the lower left hip matching the reference image
  const cp1x = -56;
  const cp1y = -62 + sway * 0.25;
  const cp2x = -86;
  const cp2y = -112 + sway * 0.45;
  const midX = -94 + sway * 0.35;
  const midY = -142 + sway * 0.3;

  ctx.strokeStyle = color;
  ctx.lineWidth = 8.5;
  ctx.beginPath();
  ctx.moveTo(-18, -118);
  ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, midX, midY);
  ctx.quadraticCurveTo(-102 + sway * 0.45, -168, tipX, tipY);
  ctx.stroke();

  // Sharp solid yellow triangular arrowhead tip pointing up-left
  const ang = Math.atan2(tipY - (-168), tipX - (-102 + sway * 0.45));
  ctx.translate(tipX, tipY);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(-8, -14);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-8, 14);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawDevilTrident(
  ctx: CanvasRenderingContext2D,
  color: string,
  handX: number,
  handY: number,
  pose: PoseName,
  localFrame: number,
): void {
  let angle = 0.16 + Math.sin(localFrame * 0.08) * 0.03;
  if (pose === 'devil_threat') {
    const thrust = Math.sin(localFrame * 0.25) * 0.06;
    angle = 0.92 + thrust;
  } else if (pose === 'devil_scare') {
    angle = 0.56 + Math.sin(localFrame * 0.65) * 0.08;
  } else if (pose === 'devil_taunt') {
    angle = -0.14 + Math.sin(localFrame * 0.22) * 0.1;
  }

  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Long slightly tilted yellow shaft reaching down near floor and up to fork head
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(0, 144);
  ctx.lineTo(0, -142);
  ctx.stroke();

  // U-shaped outer fork curve matching reference image
  ctx.lineWidth = 8.5;
  ctx.beginPath();
  ctx.moveTo(-36, -124);
  ctx.bezierCurveTo(-36, -74, 36, -74, 36, -124);
  ctx.stroke();

  // Short vertical side prong stems connecting up into arrowheads
  ctx.beginPath();
  ctx.moveTo(-36, -124);
  ctx.lineTo(-36, -138);
  ctx.moveTo(36, -124);
  ctx.lineTo(36, -138);
  ctx.stroke();

  // Three crisp solid yellow triangular prong arrowheads
  const drawTip = (tx: number, ty: number, scale: number, tilt: number) => {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(tilt);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(-10.5, 4);
    ctx.lineTo(10.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawTip(0, -146, 1.08, 0);
  drawTip(-36, -138, 0.94, -0.06);
  drawTip(36, -138, 0.94, 0.06);

  ctx.restore();
}

function drawDevilHorns(
  ctx: CanvasRenderingContext2D,
  color: string,
): void {
  // Seamless pure yellow curved devil horns growing smoothly out of the round head
  ctx.save();
  ctx.fillStyle = color;
  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(14, -289);
    ctx.bezierCurveTo(22, -298, 28, -308, 28, -322);
    ctx.bezierCurveTo(36, -308, 39, -292, 31, -274);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawDevilFace(
  ctx: CanvasRenderingContext2D,
  emotion: BeatEmotion,
  eyeOff: number,
  isTalking: boolean,
  localFrame: number,
  pose: PoseName,
): void {
  const ox = eyeOff * 0.65;
  const lx = -13 + ox;
  const rx = 13 + ox;
  const mx = ox * 0.72;
  const isScaring = pose === 'devil_scare' || pose === 'devil_threat';
  const eyeR = isScaring ? 6.4 : 5.6;

  ctx.save();
  // Clean solid dark round eyes matching reference image
  ctx.fillStyle = '#07080c';
  ctx.beginPath();
  ctx.arc(lx, -262, eyeR, 0, Math.PI * 2);
  ctx.arc(rx, -262, eyeR, 0, Math.PI * 2);
  ctx.fill();

  // Thick dark slanted evil V-eyebrows angled inward toward center
  const browDrop = isScaring ? 4 : pose === 'devil_taunt' ? Math.sin(localFrame * 0.45) * 2.2 : 0;
  ctx.strokeStyle = '#07080c';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(lx - 10, -278 + browDrop * 0.3);
  ctx.lineTo(lx + 7, -269 + browDrop);
  ctx.moveTo(rx + 10, -278 + browDrop * 0.3);
  ctx.lineTo(rx - 7, -269 + browDrop);
  ctx.stroke();

  // Classic mischievous asymmetric curved smirk matching the reference image
  ctx.strokeStyle = '#07080c';
  ctx.fillStyle = '#07080c';
  ctx.lineWidth = 4.6;
  if (isScaring || (isTalking && Math.sin(localFrame * 0.45) > 0.15) || emotion === 'angry') {
    const open = isScaring ? 7 : 4.5 + Math.abs(Math.sin(localFrame * 0.45)) * 4;
    ctx.beginPath();
    ctx.moveTo(mx - 15, -248);
    ctx.quadraticCurveTo(mx, -234 + open, mx + 15, -244);
    ctx.quadraticCurveTo(mx, -241, mx - 15, -248);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(mx - 14, -248);
    ctx.quadraticCurveTo(mx - 2, -236, mx + 14, -243);
    ctx.stroke();
  }
  ctx.restore();
}

function drawYellowScarf(
  ctx: CanvasRenderingContext2D,
  localFrame: number,
): void {
  const sway = Math.sin(localFrame * 0.16) * 6;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Trailing tail flowing slightly behind the shoulder/neck (strictly yellow #F4E34A)
  ctx.fillStyle = STAGE_ACCENT;
  ctx.strokeStyle = STAGE_BG_COLOR;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-14, -214);
  ctx.quadraticCurveTo(-40, -196 + sway * 0.5, -56, -158 + sway);
  ctx.lineTo(-34, -154 + sway * 0.9);
  ctx.quadraticCurveTo(-24, -184 + sway * 0.4, -2, -208);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Snug neck wrap band (distinct bright yellow #F4E34A)
  ctx.fillStyle = STAGE_ACCENT;
  ctx.beginPath();
  drawRoundedRectPath(ctx, -33, -229, 66, 20, 10);
  ctx.fill();
  ctx.stroke();

  // Crisp white folded highlight stripe on scarf wrap
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-20, -221);
  ctx.lineTo(18, -221);
  ctx.stroke();

  // Small front knot/drop tail on chest
  ctx.fillStyle = STAGE_ACCENT;
  ctx.strokeStyle = STAGE_BG_COLOR;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  drawRoundedRectPath(ctx, 4, -212, 16, 36, 7);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const GIRL_SIDE_VIEW_POSES = new Set<PoseName>([
  'walk_toward',
  'walk_away',
  'walk_and_punch',
  'lean_in',
  'hug',
  'kiss',
  'climb_stairs',
  'punch',
  'door_slam',
  'open_door',
  'whisper',
  'gossip_whisper',
  'litter_trash',
  'scroll_phone',
  'cower_small',
  'pull_strings',
  'slump_sad',
  'fall_shock',
  'beg',
]);

function drawGirlDress(
  ctx: CanvasRenderingContext2D,
  bodyColor: string,
  isSideView: boolean,
  dir: 1 | -1 = 1,
  isBackView = false,
): void {
  ctx.save();
  ctx.fillStyle = bodyColor;

  ctx.beginPath();
  if (isSideView) {
    // LINKERZIJKANT / RECHTERZIJKANT: curved top shoulder, natural bust contour, tapered waist, flared A-line hem
    ctx.moveTo(-11 * dir, -213);
    ctx.quadraticCurveTo(0, -217, 11 * dir, -213);
    ctx.quadraticCurveTo(23 * dir, -191, 11 * dir, -162);
    ctx.quadraticCurveTo(24 * dir, -127, 37 * dir, -91);
    ctx.quadraticCurveTo(0, -85, -34 * dir, -91);
    ctx.quadraticCurveTo(-24 * dir, -127, -15 * dir, -162);
    ctx.quadraticCurveTo(-17 * dir, -192, -11 * dir, -213);
  } else {
    // VOORKANT (deep scoop neck) or ACHTERKANT (higher back scoop neck)
    const neckDepth = isBackView ? -203 : -186;
    ctx.moveTo(-20, -213);
    ctx.lineTo(-13, -215);
    ctx.quadraticCurveTo(-9.5, neckDepth, 0, neckDepth);
    ctx.quadraticCurveTo(9.5, neckDepth, 13, -215);
    ctx.lineTo(20, -213);
    ctx.quadraticCurveTo(19, -184, 15.5, -162);
    ctx.quadraticCurveTo(29, -127, 41, -91);
    ctx.quadraticCurveTo(0, -85, -41, -91);
    ctx.quadraticCurveTo(-29, -127, -15.5, -162);
    ctx.quadraticCurveTo(-19, -184, -20, -213);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawGirlPonytail(
  ctx: CanvasRenderingContext2D,
  bodyColor: string,
  localFrame: number,
  isSideView: boolean,
  dir: 1 | -1 = 1,
  isBackView = false,
): void {
  const sway = isBackView ? Math.sin(localFrame * 0.1) * 1.1 : Math.sin(localFrame * 0.12) * (isSideView ? 2.6 : 1.8);
  ctx.save();
  ctx.beginPath();
  if (isBackView) {
    // ACHTERKANT: rounded high tie, organic hourglass wave down mid-back ending above waist flare with asymmetric flicked V-tips
    ctx.moveTo(-8, -280);
    ctx.quadraticCurveTo(0, -288, 8, -280);
    ctx.quadraticCurveTo(16.5, -264, 14, -242);
    ctx.quadraticCurveTo(19, -220, 12.5, -198);
    ctx.quadraticCurveTo(11, -186, 15 + sway, -177);
    ctx.quadraticCurveTo(7 + sway * 0.7, -178, 1.5 + sway * 0.6, -184);
    ctx.quadraticCurveTo(-4 + sway * 0.7, -173, -15 + sway, -166);
    ctx.quadraticCurveTo(-11 + sway * 0.4, -186, -14.5, -208);
    ctx.quadraticCurveTo(-19.5, -234, -15, -258);
    ctx.quadraticCurveTo(-14, -271, -8, -280);
  } else if (isSideView) {
    // LINKERZIJKANT / RECHTERZIJKANT: clean gap behind head, graceful S-wave belly dipping lower with upward-curling crescent tips
    ctx.moveTo(-39 * dir, -281);
    ctx.quadraticCurveTo(-63 * dir, -288, -68 * dir, -256);
    ctx.quadraticCurveTo(-74 * dir, -225, -100 * dir, -222 + sway);
    ctx.quadraticCurveTo(-81 * dir, -214 + sway * 0.9, -71 * dir, -226 + sway * 0.8);
    ctx.quadraticCurveTo(-73 * dir, -212 + sway, -84 * dir, -212 + sway);
    ctx.quadraticCurveTo(-56 * dir, -206 + sway * 0.5, -51 * dir, -242);
    ctx.quadraticCurveTo(-49 * dir, -259, -41 * dir, -265);
    ctx.quadraticCurveTo(-44 * dir, -274, -39 * dir, -281);
  } else {
    // VOORKANT: high attachment off viewer-right side of head, full S-wave belly, horizontal upturned crescent tips
    ctx.moveTo(35.5, -282);
    ctx.quadraticCurveTo(54, -284, 57, -253);
    ctx.quadraticCurveTo(61, -224, 85, -222 + sway);
    ctx.quadraticCurveTo(68, -215 + sway * 0.9, 59, -226 + sway * 0.8);
    ctx.quadraticCurveTo(61, -212 + sway, 72, -212 + sway);
    ctx.quadraticCurveTo(47, -207 + sway * 0.5, 43, -241);
    ctx.quadraticCurveTo(42, -259, 38, -266);
    ctx.quadraticCurveTo(40, -274, 35.5, -282);
  }
  ctx.closePath();

  if (isBackView) {
    // Transparent cutout ONLY where ponytail overlaps white head/dress on back view — zero outer black border
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = 6.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = bodyColor;
  ctx.fill();
  ctx.restore();
}

export interface DrawFigureOptions {
  pose: PoseName;
  geo?: PoseGeometry;
  emotion: BeatEmotion;
  accessory?: CharacterAccessory;
  leftHand?: HandShape;
  rightHand?: HandShape;
  x: number;
  y: number;
  scale: number;
  facing?: 1 | -1;
  eyeOff: number;
  opacity?: number;
  isTalking?: boolean;
  eyesClosed?: boolean;
  noBlink?: boolean;
  localFrame?: number;
  glowColor?: string;
  glowBlur?: number;
  isMain?: boolean;
  color?: string;
  secondaryColor?: string;
  gender?: FigureGender;
}

/**
 * Shared natural pictogram figure renderer used identically by both the video
 * preview/frame renderer and the standalone custom thumbnail generator.
 */
export function drawPictogramFigureToContext(
  ctx: CanvasRenderingContext2D,
  opts: DrawFigureOptions,
): void {
  const localFrame = opts.localFrame ?? 18;
  const geo = opts.geo ?? getPoseGeometry(opts.pose, localFrame);
  const isMain = opts.isMain ?? (opts.color === STAGE_ACCENT || opts.color === DEVIL_PURPLE);
  const isDevilPose = opts.pose === 'devil_scare' || opts.pose === 'devil_taunt' || opts.pose === 'devil_threat';
  const isDevil = isMain && (opts.accessory === 'devil' || isDevilPose || opts.color === DEVIL_PURPLE);
  const secondaryColor = '#FFFFFF';
  const defaultBodyColor = isMain ? (isDevil ? DEVIL_PURPLE : STAGE_ACCENT) : '#FFFFFF';
  const bodyColor = opts.color ?? defaultBodyColor;
  const isGirl = opts.gender === 'girl';
  const isGirlBackView = isGirl && opts.pose === 'turn_away';
  const isGirlSideView = isGirl && !isGirlBackView && GIRL_SIDE_VIEW_POSES.has(opts.pose);
  const girlFacingDir: 1 | -1 = isGirlSideView && opts.eyeOff < -3.5 ? -1 : 1;
  const torsoRot = ((isGirlBackView ? 0 : (geo.torsoRotate ?? 0)) * Math.PI) / 180;
  const torsoDx = geo.torsoDx ?? 0;
  const torsoDy = geo.torsoDy ?? 0;
  const headDx = geo.headDx ?? 0;
  const headDy = geo.headDy ?? 0;
  const headRot = ((geo.headRotate ?? 0) * Math.PI) / 180;
  const opacity = opts.opacity ?? 1;

  const figCanvas = getFigureTempCanvas();
  const figCtx = figCanvas.getContext('2d')!;
  const figOriginX = 280;
  const figOriginY = 480;

  figCtx.clearRect(0, 0, figCanvas.width, figCanvas.height);
  figCtx.save();
  figCtx.translate(figOriginX, figOriginY);

  // Anchor legs directly to the rotated/translated bottom of the torso so limbs NEVER detach!
  const cosT = Math.cos(torsoRot);
  const sinT = Math.sin(torsoRot);
  const drawArticulatedLeg = (
    hipOffsetX: number,
    footX: number,
    footY: number,
    side: 'left' | 'right',
  ) => {
    const hipX = torsoDx + hipOffsetX * cosT;
    const hipY = -114 + torsoDy + hipOffsetX * sinT;
    const joints = computeArticulatedLegJoints(opts.pose, side, hipX, hipY, footX, footY);
    figCtx.beginPath();
    figCtx.moveTo(hipX, hipY);
    figCtx.lineTo(joints.kneeX, joints.kneeY);
    figCtx.lineTo(joints.footX, joints.footY);
    figCtx.stroke();
  };

  figCtx.strokeStyle = bodyColor;
  figCtx.lineWidth = isGirl ? 17.5 : 21;
  figCtx.lineCap = 'round';
  figCtx.lineJoin = 'round';
  const drawStraightLeg = (lx: number, topY: number, botY: number) => {
    figCtx.beginPath();
    figCtx.moveTo(lx, topY);
    figCtx.lineTo(lx, botY);
    figCtx.stroke();
  };
  const girlStandSide =
    isGirlSideView &&
    opts.pose !== 'beg' &&
    Math.abs(geo.leftLeg[2] - geo.rightLeg[2]) < 24 &&
    geo.leftLeg[3] > -22 &&
    geo.rightLeg[3] > -22;
  const girlStandFront =
    isGirl &&
    !isGirlSideView &&
    opts.pose !== 'beg' &&
    (isGirlBackView ||
      (Math.abs(geo.leftLeg[2]) <= 22 &&
        Math.abs(geo.rightLeg[2]) <= 22 &&
        geo.leftLeg[3] > -22 &&
        geo.rightLeg[3] > -22));
  const girlLegOffset = isGirlSideView ? (girlStandSide ? 2.5 : 6) : 12.5;
  if (girlStandFront) {
    drawStraightLeg(torsoDx - 13, -108 + torsoDy, -11);
    drawStraightLeg(torsoDx + 13, -108 + torsoDy, -11);
  } else if (girlStandSide) {
    drawStraightLeg(torsoDx - 2.5, -108 + torsoDy, -11);
    drawStraightLeg(torsoDx + 2.5, -108 + torsoDy, -11);
  } else {
    drawArticulatedLeg(isGirl ? -girlLegOffset : -13, geo.leftLeg[2], geo.leftLeg[3], 'left');
    drawArticulatedLeg(isGirl ? girlLegOffset : 13, geo.rightLeg[2], geo.rightLeg[3], 'right');
  }

  // Torso pivots cleanly around hips (0, -114)
  figCtx.translate(torsoDx, torsoDy);
  figCtx.translate(0, -114);
  figCtx.rotate(torsoRot);
  figCtx.translate(0, 114);

  const handInFront =
    !isGirlBackView &&
    (opts.pose === 'think' ||
      opts.pose === 'facepalm' ||
      opts.pose === 'whisper' ||
      opts.pose === 'gossip_whisper' ||
      opts.pose === 'salute' ||
      opts.pose === 'wear_mask');
  const armWidth = isGirl ? 15.5 : 17;

  const drawOutlinedGirlArm = (arm: [number, number, number, number, number, number]) => {
    figCtx.save();
    figCtx.globalCompositeOperation = 'destination-out';
    figCtx.strokeStyle = 'rgba(0,0,0,1)';
    figCtx.lineWidth = armWidth + 5.4;
    figCtx.lineCap = 'round';
    figCtx.lineJoin = 'round';
    figCtx.beginPath();
    figCtx.moveTo(arm[0], arm[1]);
    figCtx.quadraticCurveTo(arm[2], arm[3], arm[4], arm[5]);
    figCtx.stroke();
    figCtx.restore();
    drawSmoothArm(figCtx, arm, false, armWidth, bodyColor);
  };

  if (isGirl) {
    // Far-side arm sits cleanly behind the side-profile dress
    if (isGirlSideView && !geo.outlineLeftArm) {
      const farArm: [number, number, number, number, number, number] = [
        4 * girlFacingDir,
        -197,
        geo.leftArm[2] * 0.5 + 8 * girlFacingDir,
        geo.leftArm[3],
        geo.leftArm[4] * 0.72,
        geo.leftArm[5],
      ];
      drawSmoothArm(figCtx, farArm, false, armWidth, bodyColor);
    }

    // Floating round head & sleeveless dress (VOORKANT, ZIJ, or ACHTERKANT)
    drawGirlDress(figCtx, bodyColor, isGirlSideView, girlFacingDir, isGirlBackView);

    if (isGirlSideView) {
      if (geo.outlineLeftArm) {
        drawOutlinedGirlArm(geo.leftArm);
      }
      // Neutral hanging side-arm snaps cleanly into 1:1 slightly bent vertical profile across dress
      const sideNeutralHang =
        Math.abs(geo.rightArm[4]) < 46 && geo.rightArm[5] > -135 && opts.pose !== 'walk_toward' && opts.pose !== 'walk_away';
      const shiftShoulderX = Math.abs(geo.rightArm[4] - geo.rightArm[0]) > 46 ? 4 * girlFacingDir : 2 * girlFacingDir;
      const shiftElbowX =
        opts.pose === 'hug' || opts.pose === 'point' || opts.pose === 'punch' || opts.pose === 'door_slam' || opts.pose === 'open_door' || opts.pose === 'beg'
          ? geo.rightArm[2] * 0.82
          : geo.rightArm[2] * 0.38;
      const nearArm: [number, number, number, number, number, number] = sideNeutralHang
        ? [-1.5 * girlFacingDir, -201, -6.5 * girlFacingDir, -162, 2.5 * girlFacingDir, -124]
        : [
            shiftShoulderX,
            -197,
            shiftElbowX,
            geo.rightArm[3],
            opts.pose === 'walk_toward' || opts.pose === 'walk_away' || opts.pose === 'walk_and_punch'
              ? geo.rightArm[4] * 0.48
              : geo.rightArm[4],
            geo.rightArm[5],
          ];
      if (!handInFront) {
        drawOutlinedGirlArm(nearArm);
      } else {
        drawSmoothArm(figCtx, nearArm, false, armWidth, bodyColor);
      }
    } else {
      const neutralLeftHang = isGirlBackView || (Math.abs(geo.leftArm[4]) < 48 && geo.leftArm[5] > -132);
      const neutralRightHang = isGirlBackView || (Math.abs(geo.rightArm[4]) < 48 && geo.rightArm[5] > -132);
      // Front/back view: symmetrically bowed arms alongside sleeveless straps with crisp black separation outline
      const frontLeft: [number, number, number, number, number, number] = neutralLeftHang
        ? [-27, -201, -35.5, -160, -40, -120]
        : [
            -26,
            -199,
            geo.leftArm[2] < -20 ? geo.leftArm[2] - 2 : geo.leftArm[2],
            geo.leftArm[3],
            geo.leftArm[4],
            geo.leftArm[5],
          ];
      const frontRight: [number, number, number, number, number, number] = neutralRightHang
        ? [27, -201, 35.5, -160, 40, -120]
        : [
            26,
            -199,
            geo.rightArm[2] > 20 ? geo.rightArm[2] + 2 : geo.rightArm[2],
            geo.rightArm[3],
            geo.rightArm[4],
            geo.rightArm[5],
          ];
      drawOutlinedGirlArm(frontLeft);
      if (!handInFront) {
        drawOutlinedGirlArm(frontRight);
      } else {
        drawSmoothArm(figCtx, frontRight, false, armWidth, bodyColor);
      }
    }
  } else {
    // Clean floating head for devil (matching reference pictogram), smooth neck otherwise
    if (!isDevil) {
      figCtx.fillStyle = bodyColor;
      drawRoundedRectPath(figCtx, -9, -232, 18, 26, 9);
      figCtx.fill();
    }

    // Rounded torso capsule (boy/neutral classic stickman)
    figCtx.fillStyle = bodyColor;
    drawRoundedRectPath(figCtx, -29, -214, 58, 106, 28);
    figCtx.fill();

    // Devil S-curve tail flowing cleanly out of the lower left hip
    if (isDevil) {
      drawDevilTail(figCtx, bodyColor, localFrame, opts.pose);
    }

    drawSmoothArm(figCtx, geo.leftArm, Boolean(geo.outlineLeftArm), armWidth, bodyColor);
    drawSmoothArm(figCtx, geo.rightArm, handInFront ? false : Boolean(geo.outlineRightArm), armWidth, bodyColor);

    // Devil pitchfork/trident gripped firmly in the right hand
    if (isDevil) {
      const gx = geo.rightArm[4];
      const gy = geo.rightArm[5];
      drawDevilTrident(figCtx, bodyColor, gx, gy, opts.pose, localFrame);
      // Small rounded hand fist gripping the shaft so shaft looks held naturally
      figCtx.fillStyle = bodyColor;
      figCtx.beginPath();
      figCtx.arc(gx, gy, 10.5, 0, Math.PI * 2);
      figCtx.fill();
    }
  }

  // Distinct character identity scarf (wraps cleanly below chin, above torso)
  if (opts.accessory === 'yellow_scarf') {
    drawYellowScarf(figCtx, localFrame);
  }

  // Head
  figCtx.save();
  figCtx.translate(headDx, headDy);
  figCtx.translate(0, -254);
  figCtx.rotate(isGirlBackView ? 0 : headRot);
  figCtx.translate(0, 254);

  if (isDevil) {
    drawDevilHorns(figCtx, bodyColor);
  }

  if (isGirl && !isGirlBackView) {
    drawGirlPonytail(figCtx, bodyColor, localFrame, isGirlSideView, girlFacingDir, false);
  }

  figCtx.fillStyle = bodyColor;
  figCtx.beginPath();
  figCtx.arc(0, -262, 37, 0, Math.PI * 2);
  figCtx.fill();

  if (isGirlBackView) {
    // ACHTERKANT: ponytail sits cleanly OVER the back of the head & upper back, with zero facial features
    drawGirlPonytail(figCtx, bodyColor, localFrame, false, 1, true);
  } else if (opts.accessory === 'devil' && opts.pose !== 'wear_mask') {
    drawDevilFace(figCtx, opts.emotion, opts.eyeOff, Boolean(opts.isTalking), localFrame, opts.pose);
  } else {
    // Natural independent blinking per character (offset so two characters never blink in lockstep)
    const blinkCycle = (localFrame + (isMain ? 18 : 63)) % 96;
    const autoBlink = !opts.noBlink && !opts.eyesClosed && blinkCycle >= 91 && blinkCycle <= 94;
    drawFacialFeatures(
      figCtx,
      opts.emotion,
      opts.eyeOff,
      Boolean(opts.isTalking),
      localFrame,
      Boolean(opts.eyesClosed) || autoBlink,
      isGirl,
    );
  }
  figCtx.restore();

  // Visible luxury wristwatch dial on raised wrist during 'check_watch'
  if (opts.pose === 'check_watch') {
    const wx = geo.leftArm[4] - 2;
    const wy = geo.leftArm[5];
    figCtx.save();
    figCtx.translate(wx, wy);
    figCtx.fillStyle = STAGE_BG_COLOR;
    figCtx.strokeStyle = STAGE_ACCENT;
    figCtx.lineWidth = 3.2;
    figCtx.fillRect(-10, -5, 20, 10);
    figCtx.beginPath();
    figCtx.arc(0, 0, 9.5, 0, Math.PI * 2);
    figCtx.fillStyle = secondaryColor;
    figCtx.fill();
    figCtx.stroke();
    // Moving watch hands
    const ang = (localFrame * 0.08) % (Math.PI * 2);
    figCtx.strokeStyle = STAGE_BG_COLOR;
    figCtx.lineWidth = 2.0;
    figCtx.lineCap = 'round';
    figCtx.beginPath();
    figCtx.moveTo(0, 0);
    figCtx.lineTo(Math.cos(ang - Math.PI / 2) * 5.8, Math.sin(ang - Math.PI / 2) * 5.8);
    figCtx.moveTo(0, 0);
    figCtx.lineTo(0, -4.0);
    figCtx.stroke();
    figCtx.restore();
  }

  // Draw crisp monochrome fake smiling mask held in front of face during 'wear_mask'
  if (opts.pose === 'wear_mask') {
    figCtx.save();
    figCtx.translate(headDx + 18, headDy - 260);
    figCtx.rotate(headRot * 0.6);
    figCtx.fillStyle = secondaryColor;
    figCtx.strokeStyle = STAGE_ACCENT;
    figCtx.lineWidth = 4;
    figCtx.beginPath();
    figCtx.ellipse(0, 0, 26, 30, 0, 0, Math.PI * 2);
    figCtx.fill();
    figCtx.stroke();
    // Over-exaggerated fake smile & blank round eyes on mask
    figCtx.fillStyle = STAGE_BG_COLOR;
    figCtx.strokeStyle = STAGE_BG_COLOR;
    figCtx.lineWidth = 3;
    figCtx.beginPath();
    figCtx.arc(-8, -7, 3.2, 0, Math.PI * 2);
    figCtx.arc(8, -7, 3.2, 0, Math.PI * 2);
    figCtx.fill();
    figCtx.beginPath();
    figCtx.moveTo(-12, 6);
    figCtx.quadraticCurveTo(0, 20, 12, 6);
    figCtx.stroke();
    figCtx.restore();
  }

  // In 'think', 'facepalm', 'whisper', 'gossip_whisper', 'salute', 'wear_mask', draw right hand cleanly in front
  if (handInFront && geo.outlineRightArm) {
    drawHandOnChin(figCtx, geo.rightArm, armWidth, bodyColor);
  }

  figCtx.restore();

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(opts.x, opts.y);
  ctx.scale((opts.facing ?? 1) * opts.scale, opts.scale);

  // Soft floor reflection shadow (extra-long creeping horror shadow for devil figure)
  ctx.save();
  if (opts.accessory === 'devil') {
    ctx.globalAlpha = opacity * 0.24;
    ctx.fillStyle = DEVIL_PURPLE;
    ctx.beginPath();
    ctx.ellipse(8, 2, 76, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.globalAlpha = opacity * (isMain ? 0.16 : 0.10);
    ctx.fillStyle = isMain ? (bodyColor === DEVIL_PURPLE ? DEVIL_PURPLE : STAGE_ACCENT) : '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(0, 2, 58, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 2-layer crisp outer neon-bloom halo glow so silhouettes radiate off pure black
  const isPurple = bodyColor === DEVIL_PURPLE;
  const outerBloom = isMain
    ? isPurple
      ? 'rgba(168, 85, 247, 0.28)'
      : 'rgba(244, 227, 74, 0.18)'
    : 'rgba(255, 255, 255, 0.14)';
  const rimGlow = isMain
    ? isPurple
      ? 'rgba(168, 85, 247, 0.48)'
      : 'rgba(244, 227, 74, 0.34)'
    : 'rgba(255, 255, 255, 0.26)';
  const baseBlur = opts.glowBlur ?? (isMain ? (isPurple ? 26 : 18) : 14);
  // Layer 1: restrained atmospheric halo (never washes out crisp vector silhouette)
  ctx.shadowColor = opts.glowColor ?? outerBloom;
  ctx.shadowBlur = baseBlur;
  ctx.drawImage(figCanvas, -figOriginX, -figOriginY);
  // Layer 2: tight warm rim edge
  ctx.shadowColor = opts.glowColor ?? rimGlow;
  ctx.shadowBlur = Math.max(5, baseBlur * 0.32);
  ctx.drawImage(figCanvas, -figOriginX, -figOriginY);
  // Layer 3: razor-sharp un-blurred foreground silhouette
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.drawImage(figCanvas, -figOriginX, -figOriginY);
  ctx.restore();
}

function drawAmbientMotes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  localFrame: number,
  accentColor: string,
  count = 14,
): void {
  ctx.save();
  for (let i = 0; i < count; i++) {
    const seed = (i + 1) * 97.31;
    const x = ((Math.sin(seed * 1.1) * 0.5 + 0.5) * 0.8 + 0.1) * width;
    const drift = Math.sin(localFrame * 0.04 + seed) * 14;
    const baseY = ((seed * 13.7) % 100) / 100;
    const y = ((baseY - localFrame * 0.0022 + 10) % 1) * height * 0.88 + height * 0.06;
    const r = 2 + (i % 3) * 1.6;
    const a = 0.08 + ((Math.sin(localFrame * 0.08 + seed) + 1) * 0.5) * 0.16;
    ctx.fillStyle = hexToRgba(accentColor, a);
    ctx.beginPath();
    ctx.arc(x + drift, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawLightingLayer(
  ctx: CanvasRenderingContext2D,
  lighting: SceneLighting,
  width: number,
  height: number,
  floorY: number,
  localFrame: number,
  focusXs: number[],
  accentColor: string = STAGE_ACCENT,
): void {
  if (lighting === 'default') {
    // Minimal dark studio focus glow behind active subject (lets outer neon-bloom shine on pitch black)
    ctx.save();
    const cx = focusXs[0] ?? width * 0.5;
    const cy = floorY - (height > width ? 360 : 240);
    const soft = ctx.createRadialGradient(cx, cy, 20, cx, cy, width * 0.38);
    soft.addColorStop(0, 'rgba(255, 255, 255, 0.045)');
    soft.addColorStop(0.55, hexToRgba(accentColor, 0.025));
    soft.addColorStop(1, 'rgba(4, 4, 6, 0)');
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }
  ctx.save();
  if (lighting === 'spotlight') {
    const cx = focusXs[0] ?? width * 0.5;
    const topW = width * 0.14;
    const botW = width * 0.42;
    const beam = ctx.createLinearGradient(cx, 0, cx, floorY + 20);
    beam.addColorStop(0, hexToRgba(accentColor, 0.14));
    beam.addColorStop(0.65, hexToRgba(accentColor, 0.18));
    beam.addColorStop(1, hexToRgba(accentColor, 0.02));
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(cx - topW, 0);
    ctx.lineTo(cx + topW, 0);
    ctx.lineTo(cx + botW, floorY + 12);
    ctx.lineTo(cx - botW, floorY + 12);
    ctx.closePath();
    ctx.fill();

    // Floor spotlight pool
    ctx.fillStyle = hexToRgba(accentColor, 0.18);
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 6, botW * 0.62, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    drawAmbientMotes(ctx, width, height, localFrame, accentColor, 12);
  } else if (lighting === 'dual_spot') {
    const spots = focusXs.length >= 2 ? focusXs : [width * 0.28, width * 0.72];
    for (const cx of spots) {
      const topW = width * 0.09;
      const botW = width * 0.24;
      const beam = ctx.createLinearGradient(cx, 0, cx, floorY + 10);
      beam.addColorStop(0, hexToRgba(accentColor, 0.10));
      beam.addColorStop(0.7, hexToRgba(accentColor, 0.13));
      beam.addColorStop(1, hexToRgba(accentColor, 0.01));
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(cx - topW, 0);
      ctx.lineTo(cx + topW, 0);
      ctx.lineTo(cx + botW, floorY + 10);
      ctx.lineTo(cx - botW, floorY + 10);
      ctx.closePath();
      ctx.fill();
    }
    drawAmbientMotes(ctx, width, height, localFrame, accentColor, 10);
  } else if (lighting === 'halo') {
    const cx = focusXs.length === 1 ? focusXs[0] : width * 0.5;
    const cy = floorY - (height > width ? 420 : 300);
    const rad = ctx.createRadialGradient(cx, cy, 40, cx, cy, width * 0.42);
    rad.addColorStop(0, hexToRgba(accentColor, 0.24));
    rad.addColorStop(0.55, hexToRgba(accentColor, 0.08));
    rad.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = hexToRgba(accentColor, 0.26);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, height > width ? 260 : 225, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([14, 18]);
    ctx.strokeStyle = hexToRgba(accentColor, 0.14);
    ctx.beginPath();
    ctx.arc(cx, cy, height > width ? 320 : 275, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    drawAmbientMotes(ctx, width, height, localFrame, accentColor, 14);
  } else if (lighting === 'dramatic') {
    const rad = ctx.createLinearGradient(0, floorY - height * 0.45, 0, height);
    rad.addColorStop(0, 'rgba(7, 8, 12, 0)');
    rad.addColorStop(0.75, hexToRgba(accentColor, 0.16));
    rad.addColorStop(1, hexToRgba(accentColor, 0.05));
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
    drawAmbientMotes(ctx, width, height, localFrame, accentColor, 10);
  } else if (lighting === 'warm_glow') {
    const rad = ctx.createRadialGradient(width * 0.5, floorY - 260, 30, width * 0.5, floorY - 260, width * 0.55);
    rad.addColorStop(0, hexToRgba(accentColor, 0.20));
    rad.addColorStop(0.55, 'rgba(255, 255, 255, 0.06)');
    rad.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
    drawAmbientMotes(ctx, width, height, localFrame, accentColor, 12);
  } else if (lighting === 'horror') {
    // Organic eerie horror flicker (slow harmonics, never rapid strobe) using purple instead of white
    const flicker = 0.84 + 0.16 * Math.sin(localFrame * 0.23) * mathCos(localFrame);
    const cx = focusXs[0] ?? width * 0.5;
    const cy = floorY - (height > width ? 420 : 280);

    // Backlit purple eclipse halo looming behind the devil figure
    const halo = ctx.createRadialGradient(cx, cy, 40, cx, cy, width * 0.48);
    halo.addColorStop(0, hexToRgba(DEVIL_PURPLE, 0.24 * flicker));
    halo.addColorStop(0.45, hexToRgba(DEVIL_PURPLE, 0.12 * flicker));
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, width, height);

    // Sharp eerie overhead purple horror beam cutting down through darkness
    const topW = width * 0.08;
    const botW = width * 0.34;
    const beam = ctx.createLinearGradient(cx, 0, cx, floorY + 20);
    beam.addColorStop(0, hexToRgba(DEVIL_PURPLE, 0.22 * flicker));
    beam.addColorStop(0.55, hexToRgba(DEVIL_PURPLE, 0.11 * flicker));
    beam.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(cx - topW, 0);
    ctx.lineTo(cx + topW, 0);
    ctx.lineTo(cx + botW, floorY + 20);
    ctx.lineTo(cx - botW, floorY + 20);
    ctx.closePath();
    ctx.fill();

    // Jagged dark eclipse ring + purple inner aura ring behind figure A
    ctx.strokeStyle = hexToRgba(DEVIL_PURPLE, 0.30 * flicker);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, height > width ? 235 : 195, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(DEVIL_PURPLE, 0.20 * flicker);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, height > width ? 270 : 225, 0, Math.PI * 2);
    ctx.stroke();

    // Creeping low-lying purple horror fog drifting across the ground plane
    const fogShift = Math.sin(localFrame * 0.03) * 44;
    for (let i = 0; i < 4; i++) {
      const fx = width * (0.18 + i * 0.22) + (i % 2 === 0 ? fogShift : -fogShift);
      const fy = floorY + 12 + (i % 2) * 18;
      const fg = ctx.createRadialGradient(fx, fy, 12, fx, fy, width * 0.26);
      fg.addColorStop(0, hexToRgba(DEVIL_PURPLE, 0.18));
      fg.addColorStop(0.6, hexToRgba(DEVIL_PURPLE, 0.05));
      fg.addColorStop(1, 'rgba(7, 8, 12, 0)');
      ctx.fillStyle = fg;
      ctx.fillRect(fx - width * 0.28, fy - 70, width * 0.56, 140);
    }

    // Creeping jagged ground crack / shadow shards radiating outward from devil
    ctx.strokeStyle = hexToRgba(DEVIL_PURPLE, 0.32);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 28, floorY + 2);
    ctx.lineTo(cx - 110, floorY + 12);
    ctx.lineTo(cx - 175, floorY + 4);
    ctx.moveTo(cx + 28, floorY + 2);
    ctx.lineTo(cx + 128, floorY + 15);
    ctx.lineTo(cx + 215, floorY + 6);
    ctx.moveTo(cx + 80, floorY + 10);
    ctx.lineTo(cx + 115, floorY + 42);
    ctx.stroke();

    // Subtle vintage horror film vertical scratch lines in purple
    const s1 = ((localFrame * 173 + 91) % Math.max(1, width - 40)) + 20;
    if (localFrame % 7 < 3) {
      ctx.strokeStyle = hexToRgba(DEVIL_PURPLE, 0.14);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(s1, 0);
      ctx.lineTo(s1 + 3, height);
      ctx.stroke();
    }

    drawAmbientMotes(ctx, width, height, localFrame, DEVIL_PURPLE, 18);
  }
  ctx.restore();
}

function mathCos(localFrame: number): number {
  return Math.cos(localFrame * 0.09);
}

export function drawScenicProp(
  ctx: CanvasRenderingContext2D,
  prop: ComputedScenicProp,
  secondaryColor = '#FFFFFF',
  accentColor: string = STAGE_ACCENT,
): void {
  ctx.save();
  ctx.translate(prop.x, prop.y);
  ctx.scale(prop.facing * prop.scale, prop.scale);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (prop.kind === 'door_closed' || prop.kind === 'door_open') {
    const isOpen = prop.kind === 'door_open';
    const lf = prop.localFrame ?? 0;
    const p = Math.max(0, Math.min(1, prop.progress));
    // Ground threshold bar anchoring the doorway in space
    ctx.strokeStyle = hexToRgba(secondaryColor, 0.55);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-92, 0);
    ctx.lineTo(92, 0);
    ctx.stroke();

    // Doorframe interior & architectural casing
    ctx.fillStyle = isOpen ? (accentColor === DEVIL_PURPLE ? 'rgba(168, 85, 247, 0.20)' : 'rgba(244, 227, 74, 0.20)') : '#07080c';
    drawRoundedRectPath(ctx, -68, -346, 136, 346, 8);
    ctx.fill();

    if (isOpen) {
      // Light spill across the threshold so opening reads immediately
      const spill = ctx.createLinearGradient(0, -10, 0, 56);
      spill.addColorStop(0, accentColor === DEVIL_PURPLE ? 'rgba(168, 85, 247, 0.22)' : 'rgba(244, 227, 74, 0.22)');
      spill.addColorStop(1, accentColor === DEVIL_PURPLE ? 'rgba(168, 85, 247, 0)' : 'rgba(244, 227, 74, 0)');
      ctx.fillStyle = spill;
      ctx.beginPath();
      ctx.moveTo(-60, 0);
      ctx.lineTo(60, 0);
      ctx.lineTo(132, 54);
      ctx.lineTo(-96, 54);
      ctx.closePath();
      ctx.fill();
    }

    // Outer casing highlight
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6;
    drawRoundedRectPath(ctx, -68, -346, 136, 346, 8);
    ctx.stroke();

    // Inner secondary door jamb
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, -60, -338, 120, 336, 4);
    ctx.stroke();

    if (isOpen) {
      // 3D perspective swinging door leaf hinged at left jamb (-58)
      const swing = 0.25 + p * 0.60;
      const leafW = Math.max(44, 116 * (1 - swing * 0.56));
      const skew = swing * 24;
      const hx = -58;
      const kxTop = hx + leafW;
      ctx.fillStyle = '#262626';
      ctx.strokeStyle = secondaryColor;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(hx, -334);
      ctx.lineTo(kxTop, -334 + skew * 0.55);
      ctx.lineTo(kxTop, -2 - skew * 0.85);
      ctx.lineTo(hx, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Foreshortened recessed door panels
      ctx.strokeStyle = hexToRgba(secondaryColor, 0.55);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(hx + leafW * 0.22, -304 + skew * 0.14);
      ctx.lineTo(hx + leafW * 0.78, -304 + skew * 0.42);
      ctx.lineTo(hx + leafW * 0.78, -192 + skew * 0.18);
      ctx.lineTo(hx + leafW * 0.22, -192);
      ctx.closePath();
      ctx.stroke();

      // Bright yellow handle
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(hx + leafW * 0.78, -158 - skew * 0.2, 7.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Door slamming shut: starts partially ajar (p=0 -> 58px wide) and SLAMS flush to 116px wide
      const rattle = p > 0.78 && lf < 26 ? Math.sin(lf * 2.4) * 2.5 : 0;
      const ajarFactor = p < 0.78 ? 1 - p / 0.78 : 0;
      const leafW = Math.max(58, 116 * (1 - ajarFactor * 0.46));
      const leafLeft = -58 + rattle;

      // Solid dark-gray door slab with crisp perimeter so it pops off #07080c
      ctx.fillStyle = '#262626';
      ctx.strokeStyle = secondaryColor;
      ctx.lineWidth = 5;
      drawRoundedRectPath(ctx, leafLeft, -336, leafW, 334, 4);
      ctx.fill();
      ctx.stroke();

      // Upper & lower recessed panels + handle for instant "door" readability
      const panMargin = Math.max(8, leafW * 0.16);
      const panW = Math.max(18, leafW - panMargin * 2);
      ctx.fillStyle = '#181818';
      ctx.strokeStyle = hexToRgba(secondaryColor, 0.70);
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, leafLeft + panMargin, -310, panW, 118, 3);
      ctx.fill();
      ctx.stroke();
      drawRoundedRectPath(ctx, leafLeft + panMargin, -138, panW, 112, 3);
      ctx.fill();
      ctx.stroke();

      // Visible hinges on left edge & yellow lever handle on latch edge
      ctx.fillStyle = accentColor;
      ctx.fillRect(leafLeft - 3, -290, 7, 24);
      ctx.fillRect(leafLeft - 3, -95, 7, 24);
      const knobX = leafLeft + leafW - Math.max(14, leafW * 0.2);
      ctx.beginPath();
      ctx.arc(knobX, -162, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(knobX, -162);
      ctx.lineTo(knobX - 18, -162);
      ctx.stroke();

      // Slam motion swoosh & impact lines at the latch edge
      if (ajarFactor > 0.08) {
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 7]);
        ctx.beginPath();
        ctx.arc(leafLeft, -168, leafW + 18, -0.35, 0.25);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(74, -224);
        ctx.lineTo(98, -242);
        ctx.moveTo(76, -168);
        ctx.lineTo(106, -168);
        ctx.moveTo(74, -112);
        ctx.lineTo(98, -94);
        ctx.stroke();
      }
    }
  } else if (prop.kind === 'stairs') {
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 0; i < 4; i++) {
      const sx = i * 95;
      const sy = -i * 48;
      ctx.lineTo(sx, sy - 48);
      ctx.lineTo(sx + 95, sy - 48);
    }
    ctx.lineTo(380, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Crisp tread tops & handrail for immediate staircase readability
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const sx = i * 95;
      const topY = -(i + 1) * 48;
      ctx.moveTo(sx + 4, topY);
      ctx.lineTo(sx + 92, topY);
    }
    ctx.moveTo(24, -48);
    ctx.lineTo(24, -108);
    ctx.moveTo(335, -192);
    ctx.lineTo(335, -252);
    ctx.moveTo(24, -108);
    ctx.lineTo(335, -252);
    ctx.stroke();
  } else if (prop.kind === 'bench') {
    // Solid bench with backrest rail & sturdy legs
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 4.5;
    drawRoundedRectPath(ctx, -64, -128, 128, 18, 5);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-48, -110);
    ctx.lineTo(-48, -78);
    ctx.moveTo(48, -110);
    ctx.lineTo(48, -78);
    ctx.stroke();
    ctx.fillStyle = '#262626';
    drawRoundedRectPath(ctx, -70, -78, 140, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-62, -74);
    ctx.lineTo(62, -74);
    ctx.stroke();
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-48, -60);
    ctx.lineTo(-48, 0);
    ctx.moveTo(48, -60);
    ctx.lineTo(48, 0);
    ctx.stroke();
  } else if (prop.kind === 'table_group') {
    const lf = prop.localFrame ?? 0;
    // 4 small seated nervous figures behind a long conference/dining table (strictly monochrome!)
    const seats = [-135, -45, 45, 135];
    for (let i = 0; i < seats.length; i++) {
      const sx = seats[i];
      const jitter = Math.sin(lf * 0.9 + i * 1.9) * 2.2;
      const duck = (i % 2 === 0 ? 4 : 0) + Math.abs(Math.sin(lf * 0.4 + i)) * 3;
      // Chair back silhouette
      ctx.fillStyle = '#181818';
      ctx.strokeStyle = secondaryColor;
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, sx - 26, -155, 52, 70, 8);
      ctx.fill();
      ctx.stroke();
      // Small seated figure cowering slightly away from towering shouter
      ctx.save();
      ctx.translate(sx + jitter, -110 + duck);
      ctx.fillStyle = secondaryColor;
      // Hunched shoulders/torso
      drawRoundedRectPath(ctx, -19, -56, 38, 62, 16);
      ctx.fill();
      // Raised protective arms
      ctx.strokeStyle = secondaryColor;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-14, -44);
      ctx.lineTo(-24, -68);
      ctx.moveTo(14, -44);
      ctx.lineTo(24, -68);
      ctx.stroke();
      // Head looking up fearfully toward the left
      ctx.beginPath();
      ctx.arc(0, -82, 22, 0, Math.PI * 2);
      ctx.fill();
      // Wide scared eyes looking up-left
      ctx.fillStyle = STAGE_BG_COLOR;
      ctx.beginPath();
      ctx.arc(-9, -85, 3.2, 0, Math.PI * 2);
      ctx.arc(2, -85, 3.2, 0, Math.PI * 2);
      ctx.fill();
      // Small wavy worried mouth
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-9, -73);
      ctx.lineTo(1, -71);
      ctx.stroke();
      // Nervous sweat tick beside head
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(22, -98);
      ctx.lineTo(30, -104);
      ctx.moveTo(24, -88);
      ctx.lineTo(34, -89);
      ctx.stroke();
      ctx.restore();
    }
    // Long table surface drawn in front of seated torsos
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 5;
    drawRoundedRectPath(ctx, -210, -112, 420, 22, 6);
    ctx.fill();
    ctx.stroke();
    // Subtle yellow top edge accent line
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-202, -108);
    ctx.lineTo(202, -108);
    ctx.stroke();
    // Table legs resting flush on y=0
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-175, -90);
    ctx.lineTo(-175, 0);
    ctx.moveTo(175, -90);
    ctx.lineTo(175, 0);
    ctx.stroke();
    // Fallen cup/paper on table emphasizing shock
    ctx.fillStyle = secondaryColor;
    ctx.save();
    ctx.translate(-86, -120);
    ctx.rotate(0.45);
    ctx.fillRect(-8, -10, 16, 12);
    ctx.restore();
  } else if (prop.kind === 'trash_bin') {
    const lf = prop.localFrame ?? 0;
    // Sidewalk curb line
    ctx.strokeStyle = hexToRgba(secondaryColor, 0.35);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-460, 0);
    ctx.lineTo(180, 0);
    ctx.stroke();
    // Open trash bin silhouette on the right
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-48, -128);
    ctx.lineTo(-36, 0);
    ctx.lineTo(36, 0);
    ctx.lineTo(48, -128);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Yellow rim & vertical bin ribs
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-54, -128);
    ctx.lineTo(54, -128);
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(secondaryColor, 0.45);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-16, -104);
    ctx.lineTo(-12, -18);
    ctx.moveTo(16, -104);
    ctx.lineTo(12, -18);
    ctx.stroke();
    // Scattered trash already sitting carelessly on the street
    const drawCrumpledPaper = (px: number, py: number, rot: number, sz = 14) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillStyle = secondaryColor;
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-sz, -sz * 0.2);
      ctx.lineTo(-sz * 0.3, -sz);
      ctx.lineTo(sz * 0.7, -sz * 0.7);
      ctx.lineTo(sz, sz * 0.2);
      ctx.lineTo(sz * 0.2, sz * 0.9);
      ctx.lineTo(-sz * 0.8, sz * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawCrumpledPaper(-150, -12, 0.3, 15);
    drawCrumpledPaper(-95, -10, -0.5, 13);
    // Animated crumpled trash flying from hand right past the bin & bouncing on the ground!
    const t = ((lf % 48) - 10) / 34;
    if (t >= 0 && t <= 1) {
      const startX = -260;
      const startY = -200;
      const landX = -115;
      const x = startX + (landX - startX) * Math.min(1, t * 1.15);
      let y: number;
      if (t < 0.7) {
        const arc = t / 0.7;
        y = startY + (-14 - startY) * arc - Math.sin(arc * Math.PI) * 120;
      } else {
        const bounce = (t - 0.7) / 0.3;
        y = -14 - Math.sin(bounce * Math.PI) * 26;
      }
      drawCrumpledPaper(x, y, lf * 0.28, 16);
      // Motion trail dashes
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(x - 36, y - 14);
      ctx.lineTo(x - 14, y - 6);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (prop.kind === 'phone_glow') {
    const lf = prop.localFrame ?? 0;
    const f = prop.facing || 1;
    // Soft upward light cone illuminating the bowed face
    const cone = ctx.createLinearGradient(0, -18, 0, -124);
    cone.addColorStop(0, hexToRgba(accentColor, 0.30));
    cone.addColorStop(0.55, hexToRgba(accentColor, 0.10));
    cone.addColorStop(1, hexToRgba(accentColor, 0));
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(-12, -18);
    ctx.lineTo(-54, -118);
    ctx.lineTo(44, -118);
    ctx.lineTo(12, -18);
    ctx.closePath();
    ctx.fill();

    // Realistic angled handheld smartphone held crisply in both hands
    ctx.save();
    ctx.rotate(f * -0.22);
    // Outer metallic frame
    ctx.fillStyle = '#07080c';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 3.2;
    drawRoundedRectPath(ctx, -16, -30, 32, 56, 6);
    ctx.fill();
    ctx.stroke();
    // Glowing inner screen
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.0;
    drawRoundedRectPath(ctx, -12, -24, 24, 44, 3.5);
    ctx.fill();
    ctx.stroke();
    // Top speaker notch & crisp mini chat bubbles on the phone screen itself
    ctx.fillStyle = secondaryColor;
    ctx.fillRect(-5, -27.5, 10, 2);
    ctx.fillStyle = hexToRgba(secondaryColor, 0.78);
    drawRoundedRectPath(ctx, -9, -18, 13, 5, 1.5);
    ctx.fill();
    ctx.fillStyle = accentColor;
    drawRoundedRectPath(ctx, -4, -10, 13, 5, 1.5);
    ctx.fill();
    ctx.fillStyle = hexToRgba(secondaryColor, 0.70);
    drawRoundedRectPath(ctx, -9, -2, 12, 5, 1.5);
    ctx.fill();
    ctx.fillStyle = accentColor;
    drawRoundedRectPath(ctx, -3, 6, 12, 5, 1.5);
    ctx.fill();
    // Steady two-thumb grip silhouettes on left & right bezel (no nervous jitter)
    ctx.fillStyle = secondaryColor;
    ctx.beginPath();
    ctx.ellipse(-15, 7, 3.8, 5.8, 0.25, 0, Math.PI * 2);
    ctx.ellipse(15, 7, 3.8, 5.8, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Projected holographic Chat Conversation Card showing the real app-gesprek cleanly on stage
    if (prop.chatThread) {
      const ct = prop.chatThread;
      const enterP = easeOutCubic(Math.min(1, lf / 12));
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, enterP);

      const cardLeft = ct.cardX - ct.cardW * 0.5;
      const cardTop = ct.cardY - ct.cardH * 0.5;
      const cardRight = ct.cardX + ct.cardW * 0.5;
      const cardBottom = ct.cardY + ct.cardH * 0.5;
      const isCardAbovePhone = prop.y - cardBottom > 40;
      const beamAttachX = isCardAbovePhone ? ct.cardX : (ct.cardX >= prop.x ? cardLeft + 6 : cardRight - 6);

      // Diagonal or upward editorial projection beam linking handheld screen to the visible Chat Card
      const beamGrad = ctx.createLinearGradient(prop.x, prop.y, beamAttachX, isCardAbovePhone ? cardBottom : ct.cardY);
      beamGrad.addColorStop(0, hexToRgba(accentColor, 0.24));
      beamGrad.addColorStop(1, hexToRgba(accentColor, 0.02));
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      if (isCardAbovePhone) {
        ctx.moveTo(prop.x - 16 * prop.scale, prop.y - 10 * prop.scale);
        ctx.lineTo(cardLeft + 44, cardBottom);
        ctx.lineTo(cardRight - 44, cardBottom);
        ctx.lineTo(prop.x + 16 * prop.scale, prop.y - 10 * prop.scale);
      } else {
        ctx.moveTo(prop.x, prop.y - 16 * prop.scale);
        ctx.lineTo(beamAttachX, cardTop + 26);
        ctx.lineTo(beamAttachX, cardBottom - 26);
        ctx.lineTo(prop.x, prop.y + 16 * prop.scale);
      }
      ctx.closePath();
      ctx.fill();

      // Card container (Obsidian Glass #07080c with warm amber notification halo matching reference)
      const isWrongCard = ct.contrastTone === 'wrong';
      const isRightCard = ct.contrastTone === 'right';
      ctx.save();
      ctx.shadowColor = hexToRgba(isWrongCard ? secondaryColor : AMBER_GOLD, isWrongCard ? 0.22 : 0.42);
      ctx.shadowBlur = 40;
      ctx.fillStyle = 'rgba(7, 8, 12, 0.94)';
      drawRoundedRectPath(ctx, cardLeft, cardTop, ct.cardW, ct.cardH, 20);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = isRightCard
        ? accentColor
        : isWrongCard
          ? hexToRgba(secondaryColor, 0.68)
          : hexToRgba(AMBER_GOLD, 0.78);
      ctx.lineWidth = isRightCard ? 3.5 : 2.6;
      drawRoundedRectPath(ctx, cardLeft, cardTop, ct.cardW, ct.cardH, 20);
      ctx.stroke();

      const hasHeader = Boolean(ct.contactLabel || ct.statusLabel);
      const headerH = hasHeader ? 48 : 0;
      if (hasHeader) {
        if (ct.contactLabel) {
          ctx.fillStyle = '#181818';
          drawRoundedRectPath(ctx, cardLeft + 2, cardTop + 2, ct.cardW - 4, headerH, 14);
          ctx.fill();
          ctx.fillRect(cardLeft + 2, cardTop + headerH - 12, ct.cardW - 4, 14);

          ctx.fillStyle = secondaryColor;
          ctx.font = '800 20px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(ct.contactLabel, cardLeft + 24, cardTop + headerH * 0.5);
        }

        if (ct.statusLabel) {
          ctx.font = '800 16px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif';
          const statusW = Math.min(270, ctx.measureText(ct.statusLabel).width + 32);
          const statusLeft = cardRight - statusW - 16;
          const statusTop = cardTop + 12;
          ctx.fillStyle = isRightCard ? accentColor : '#262626';
          drawRoundedRectPath(ctx, statusLeft, statusTop, statusW, 28, 8);
          ctx.fill();
          ctx.fillStyle = isRightCard ? STAGE_BG_COLOR : isWrongCard ? accentColor : secondaryColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ct.statusLabel, statusLeft + statusW * 0.5, statusTop + 14.5);
        }
      }

      // Message bubbles stacked cleanly with staggered subtle entrance
      const isCompactSingle = !hasHeader && ct.messages.length === 1;
      let curY = cardTop + (hasHeader ? headerH + 14 : 22);
      const msgPadX = 24;
      const maxBubbleW = isCompactSingle ? ct.cardW - 44 : ct.cardW - 76;
      ct.messages.forEach((msg, mIdx) => {
        const msgStart = 3 + mIdx * 7;
        const msgP = easeOutCubic(Math.max(0, Math.min(1, (lf - msgStart) / 10)));
        if (msgP <= 0.01) return;

        ctx.save();
        ctx.globalAlpha = enterP * msgP;
        ctx.translate(0, (1 - msgP) * 14);
        ctx.font = '700 24px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif';
        const wrapped = wrapBubbleLines(msg.text, isCompactSingle ? 34 : 26, 2);
        const longestLineW = wrapped.reduce((mx, ln) => Math.max(mx, ctx.measureText(ln).width), 0);
        const bW = Math.min(maxBubbleW, Math.max(132, Math.round(longestLineW + 44)));
        const bH = 24 + wrapped.length * 30;
        const isOutgoing = msg.who === 'a';
        const bLeft = isCompactSingle
          ? cardLeft + (ct.cardW - bW) * 0.5
          : (isOutgoing ? cardRight - msgPadX - bW : cardLeft + msgPadX);
        const bTop = isCompactSingle ? cardTop + (ct.cardH - bH) * 0.5 : curY;

        if (isOutgoing) {
          ctx.fillStyle = accentColor;
          drawRoundedRectPath(ctx, bLeft, bTop, bW, bH, 14);
          ctx.fill();
          ctx.fillStyle = STAGE_BG_COLOR;
        } else {
          ctx.fillStyle = '#181818';
          ctx.strokeStyle = hexToRgba(secondaryColor, 0.55);
          ctx.lineWidth = 2;
          drawRoundedRectPath(ctx, bLeft, bTop, bW, bH, 14);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = secondaryColor;
        }

        ctx.textAlign = isCompactSingle ? 'center' : 'left';
        ctx.textBaseline = 'middle';
        wrapped.forEach((ln, li) => {
          ctx.fillText(ln, isCompactSingle ? bLeft + bW * 0.5 : bLeft + 22, bTop + 12 + (li + 0.5) * 30);
        });
        ctx.restore();
        curY += bH + 14;
      });
    }
  } else if (prop.kind === 'puppet_strings') {
    // Draw diagonal yellow control strings from puppeteer's hands down to puppet
    const lf = prop.localFrame ?? 0;
    const dx = (prop.targetX ?? prop.x + 280) - prop.x;
    const dy = (prop.targetY ?? prop.y + 180) - prop.y;
    const sway = Math.sin(lf * 0.24) * 10;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3.5;
    ctx.setLineDash([10, 6]);
    const handOffsets = [
      [prop.facing * 64, -8 + sway],
      [prop.facing * 124, -2 - sway],
    ];
    const targetOffsets = [
      [dx - 28, dy - 38],
      [dx + 22, dy + 16],
      [dx - 16, dy + 22],
      [dx + 32, dy - 26],
    ];
    ctx.beginPath();
    for (let i = 0; i < targetOffsets.length; i++) {
      const h = handOffsets[i % handOffsets.length];
      const tgt = targetOffsets[i];
      ctx.moveTo(h[0], h[1]);
      ctx.lineTo(tgt[0], tgt[1]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // Crossbar handle in puppeteer's hands
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(handOffsets[0][0] - 10, handOffsets[0][1]);
    ctx.lineTo(handOffsets[1][0] + 10, handOffsets[1][1]);
    ctx.stroke();
  } else if (prop.kind === 'pedestal') {
    // Tall podium block elevating the arrogant/bragging figure above everyone else
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 5;
    drawRoundedRectPath(ctx, -95, -96, 190, 96, 6);
    ctx.fill();
    ctx.stroke();
    // Bold yellow top trim stripe
    ctx.fillStyle = accentColor;
    ctx.fillRect(-95, -96, 190, 14);
    // Bold "#1" emblem on front
    ctx.fillStyle = accentColor;
    ctx.font = '900 42px "Plus Jakarta Sans", "Liberation Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('#1', 0, -42);
  } else if (prop.kind === 'gossip_arcs') {
    // Concentric dashed whisper waves curving behind someone's back
    const lf = prop.localFrame ?? 0;
    const tx = (prop.targetX ?? prop.x + 220) - prop.x;
    const count = 4;
    for (let i = 0; i < count; i++) {
      const p = ((lf * 0.04) + i / count) % 1;
      const r = 24 + p * Math.min(220, Math.abs(tx) * 0.9);
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.strokeStyle = i % 2 === 0 ? accentColor : secondaryColor;
      ctx.lineWidth = 5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, r, -0.55, 0.55);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  } else if (prop.kind === 'clock_giant') {
    // Towering ticking clock above procrastinating/anxious figure
    const lf = prop.localFrame ?? 0;
    ctx.fillStyle = '#07080c';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 96, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 12 dial ticks
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 5;
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 74, Math.sin(ang) * 74);
      ctx.lineTo(Math.cos(ang) * 86, Math.sin(ang) * 86);
      ctx.stroke();
    }
    // Fast-spinning minute hand + slow hour hand
    const minAng = lf * 0.14 - Math.PI / 2;
    const hrAng = lf * 0.025 - Math.PI / 2;
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(hrAng) * 44, Math.sin(hrAng) * 44);
    ctx.stroke();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(minAng) * 68, Math.sin(minAng) * 68);
    ctx.stroke();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'throne_chair') {
    // Grand king's throne with high royal backrest, plush dark upholstery, and golden crown emblem
    ctx.fillStyle = '#181818';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 6;
    drawRoundedRectPath(ctx, -76, -310, 152, 310, 20);
    ctx.fill();
    ctx.stroke();

    // Royal gold trim accents around the throne backrest
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    drawRoundedRectPath(ctx, -66, -300, 132, 290, 14);
    ctx.stroke();

    // High golden crown emblem carved at the very top of the throne
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(-24, -310);
    ctx.lineTo(-30, -342);
    ctx.lineTo(-12, -326);
    ctx.lineTo(0, -348);
    ctx.lineTo(12, -326);
    ctx.lineTo(30, -342);
    ctx.lineTo(24, -310);
    ctx.closePath();
    ctx.fill();

    // Sturdy armrests
    ctx.fillStyle = '#262626';
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 5;
    drawRoundedRectPath(ctx, -94, -140, 36, 120, 10);
    drawRoundedRectPath(ctx, 58, -140, 36, 120, 10);
    ctx.fill();
    ctx.stroke();
  } else if (prop.kind === 'grand_doorway') {
    // Majestic open doorway for walking fast through doorways
    ctx.fillStyle = hexToRgba(accentColor, 0.22);
    drawRoundedRectPath(ctx, -90, -370, 180, 370, 16);
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 8;
    drawRoundedRectPath(ctx, -90, -370, 180, 370, 16);
    ctx.stroke();

    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 4;
    drawRoundedRectPath(ctx, -78, -358, 156, 356, 10);
    ctx.stroke();

    // Bright accent light rays streaming through doorway
    const ray = ctx.createLinearGradient(0, -20, 0, 80);
    ray.addColorStop(0, hexToRgba(accentColor, 0.35));
    ray.addColorStop(1, hexToRgba(accentColor, 0));
    ctx.fillStyle = ray;
    ctx.beginPath();
    ctx.moveTo(-80, 0);
    ctx.lineTo(80, 0);
    ctx.lineTo(160, 75);
    ctx.lineTo(-160, 75);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawOverheadFigure(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  facing: 1 | -1,
  emotion: BeatEmotion,
  localFrame: number,
  accessory: CharacterAccessory = 'plain',
  isMain = true,
  gender: FigureGender = 'neutral',
  secondaryColor = '#FFFFFF',
  primaryColor = STAGE_ACCENT,
): void {
  const breath = Math.sin(localFrame * 0.1) * 2.5;
  const isDevil = isMain && accessory === 'devil';
  const resolvedPrimary = isDevil ? DEVIL_PURPLE : primaryColor;
  const bodyColor = isMain ? resolvedPrimary : secondaryColor;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * facing, scale);

  // Overhead ground shadow ring
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.beginPath();
  ctx.ellipse(0, 14, 72, 42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle floor ring around figure: warm yellow/purple for main, soft white for others
  ctx.strokeStyle = isMain ? (bodyColor === DEVIL_PURPLE ? 'rgba(168, 85, 247, 0.45)' : 'rgba(244, 227, 74, 0.35)') : 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 6, 98, 56, 0, 0, Math.PI * 2);
  ctx.stroke();

  // If girl: skirt flare visible from above around hips
  if (gender === 'girl') {
    ctx.fillStyle = bodyColor;
    ctx.strokeStyle = '#07080c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 16, 52, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Shoulders & outstretched arms seen from directly above
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = bodyColor;
  ctx.lineCap = 'round';
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.moveTo(-54 - breath, 0);
  ctx.lineTo(54 + breath, 0);
  ctx.stroke();

  // If girl: ponytail flowing gracefully behind crown/shoulder from overhead
  if (gender === 'girl') {
    const hairSway = Math.sin(localFrame * 0.12) * 3;
    ctx.fillStyle = bodyColor;
    ctx.strokeStyle = '#07080c';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-26, -12);
    ctx.quadraticCurveTo(-56, -2, -62, 30 + hairSway);
    ctx.quadraticCurveTo(-48, 22 + hairSway, -42, 16 + hairSway);
    ctx.quadraticCurveTo(-40, 28 + hairSway, -42, 38 + hairSway);
    ctx.quadraticCurveTo(-28, 20 + hairSway, -24, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Yellow scarf ring & tail visible from overhead perspective
  if (accessory === 'yellow_scarf') {
    const sway = Math.sin(localFrame * 0.16) * 5;
    ctx.strokeStyle = STAGE_ACCENT;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(0, -4, 38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = STAGE_ACCENT;
    ctx.beginPath();
    ctx.moveTo(-24, 18);
    ctx.quadraticCurveTo(-48, 32 + sway, -58, 48 + sway);
    ctx.lineTo(-42, 54 + sway);
    ctx.quadraticCurveTo(-30, 38 + sway, -12, 24);
    ctx.closePath();
    ctx.fill();
  }

  // Devil horns and tail visible from overhead perspective
  if (isDevil) {
    const sway = Math.sin(localFrame * 0.14) * 8;
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-2, 22);
    ctx.quadraticCurveTo(-24, 52 + sway, -44, 72 + sway);
    ctx.stroke();
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.moveTo(-52, 80 + sway);
    ctx.lineTo(-34, 68 + sway);
    ctx.lineTo(-42, 60 + sway);
    ctx.closePath();
    ctx.fill();
  }

  // Round head crown looking slightly upward/forward
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.arc(0, -4, 34, 0, Math.PI * 2);
  ctx.fill();

  if (isDevil) {
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.moveTo(side * 16, -24);
      ctx.quadraticCurveTo(side * 30, -34, side * 32, -52);
      ctx.quadraticCurveTo(side * 38, -32, side * 28, -10);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Tiny hint of eyes/nose ridge at the front edge of the crown (strictly black)
  ctx.fillStyle = STAGE_BG_COLOR;
  ctx.beginPath();
  ctx.arc(-9, -28, 3.2, 0, Math.PI * 2);
  ctx.arc(9, -28, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRoomSetting(
  ctx: CanvasRenderingContext2D,
  roomSetting: RoomSetting,
  width: number,
  height: number,
  floorY: number,
  contrastTone: ContrastTone,
  secondaryColor = '#FFFFFF',
  accentHex: string = STAGE_ACCENT,
): void {
  if (roomSetting === 'none') return;
  ctx.save();

  const accentColor = contrastTone === 'right' ? hexToRgba(accentHex, 0.45) : hexToRgba(secondaryColor, 0.25);

  if (roomSetting === 'office_desk') {
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + height * 0.5);
    floorGrad.addColorStop(0, hexToRgba(secondaryColor, 0.08));
    floorGrad.addColorStop(1, 'rgba(7, 8, 12, 0.95)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-width * 0.5, floorY, width * 2, height);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(width, floorY);
    ctx.stroke();

    // Bookshelf on wall
    ctx.strokeRect(width * 0.08, floorY - 260, 150, 260);
    ctx.beginPath();
    ctx.moveTo(width * 0.08, floorY - 170); ctx.lineTo(width * 0.08 + 150, floorY - 170);
    ctx.moveTo(width * 0.08, floorY - 85); ctx.lineTo(width * 0.08 + 150, floorY - 85);
    ctx.stroke();

    // Office Desk & computer monitor
    const deskX = width * 0.58;
    const deskY = floorY - 135;
    ctx.fillStyle = hexToRgba(secondaryColor, 0.12);
    ctx.fillRect(deskX - 110, deskY, 220, 135);
    ctx.strokeRect(deskX - 110, deskY, 220, 135);
    ctx.fillStyle = hexToRgba(secondaryColor, 0.22);
    ctx.fillRect(deskX - 55, deskY - 95, 110, 80);
    ctx.strokeRect(deskX - 55, deskY - 95, 110, 80);
    ctx.fillRect(deskX - 10, deskY - 15, 20, 15);
  } else if (roomSetting === 'kitchen') {
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + height * 0.5);
    floorGrad.addColorStop(0, hexToRgba(secondaryColor, 0.08));
    floorGrad.addColorStop(1, 'rgba(7, 8, 12, 0.95)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-width * 0.5, floorY, width * 2, height);

    // Counter
    ctx.fillStyle = hexToRgba(secondaryColor, 0.14);
    ctx.fillRect(width * 0.05, floorY - 140, 280, 140);
    ctx.strokeRect(width * 0.05, floorY - 140, 280, 140);
    ctx.strokeRect(width * 0.05, floorY - 300, 280, 100);
    // Table
    ctx.strokeRect(width * 0.62, floorY - 115, 200, 115);
  } else if (roomSetting === 'grand_doorway') {
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + height * 0.5);
    floorGrad.addColorStop(0, hexToRgba(secondaryColor, 0.10));
    floorGrad.addColorStop(1, 'rgba(7, 8, 12, 0.95)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-width * 0.5, floorY, width * 2, height);

    const doorW = 240;
    const doorH = 400;
    const doorX = width * 0.5 - doorW / 2;
    const doorY = floorY - doorH;

    const beam = ctx.createRadialGradient(width * 0.5, floorY - doorH * 0.5, 20, width * 0.5, floorY, doorW * 1.6);
    beam.addColorStop(0, hexToRgba(accentHex, 0.30));
    beam.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(doorX - 120, doorY, doorW + 240, doorH);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(doorX, doorY, doorW, doorH);
    ctx.beginPath();
    ctx.moveTo(doorX, doorY);
    ctx.lineTo(doorX - 60, doorY + 45);
    ctx.lineTo(doorX - 60, doorY + doorH - 45);
    ctx.lineTo(doorX, doorY + doorH);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(width * 0.5, doorY, doorW / 2, Math.PI, 0);
    ctx.stroke();
  } else if (roomSetting === 'throne_room') {
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + height * 0.5);
    floorGrad.addColorStop(0, hexToRgba(accentHex, 0.12));
    floorGrad.addColorStop(1, 'rgba(7, 8, 12, 0.95)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-width * 0.5, floorY, width * 2, height);

    ctx.fillStyle = hexToRgba(accentHex, 0.16);
    ctx.fillRect(width * 0.32, floorY, width * 0.36, height * 0.4);

    const tX = width * 0.5;
    const tY = floorY - 260;
    ctx.fillStyle = hexToRgba(secondaryColor, 0.15);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.fillRect(tX - 80, tY, 160, 260);
    ctx.strokeRect(tX - 80, tY, 160, 260);
    ctx.beginPath();
    ctx.moveTo(tX - 80, tY);
    ctx.lineTo(tX, tY - 70);
    ctx.lineTo(tX + 80, tY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (roomSetting === 'street_road') {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, floorY);
    skyGrad.addColorStop(0, 'rgba(7, 8, 12, 1)');
    skyGrad.addColorStop(1, hexToRgba(secondaryColor, 0.08));
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, floorY);

    ctx.fillStyle = hexToRgba(secondaryColor, 0.06);
    ctx.fillRect(width * 0.04, floorY - 300, 180, 300);
    ctx.fillRect(width * 0.74, floorY - 360, 200, 360);

    ctx.fillStyle = '#07080C';
    ctx.beginPath();
    ctx.moveTo(width * 0.15, floorY);
    ctx.lineTo(width * 0.85, floorY);
    ctx.lineTo(width * 0.96, floorY + height * 0.5);
    ctx.lineTo(width * 0.04, floorY + height * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 15]);
    ctx.beginPath();
    ctx.moveTo(width * 0.5, floorY);
    ctx.lineTo(width * 0.5, floorY + height * 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (roomSetting === 'car_interior') {
    ctx.fillStyle = 'rgba(7, 8, 12, 0.92)';
    ctx.fillRect(0, floorY - 90, width, height - floorY + 90);
    ctx.strokeStyle = secondaryColor;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(width * 0.5, floorY + 45, 95, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(width * 0.08, 30, width * 0.84, floorY - 130);
  } else {
    // conversation_room
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + height * 0.6);
    floorGrad.addColorStop(0, hexToRgba(secondaryColor, 0.08));
    floorGrad.addColorStop(1, 'rgba(7, 8, 12, 0.90)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-width * 0.6, floorY, width * 2.2, height * 1.1);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-width * 0.5, floorY);
    ctx.lineTo(width * 1.5, floorY);
    ctx.stroke();

    const winW = 300;
    const winH = 190;
    const winX = width * 0.5 - winW / 2;
    const winY = floorY - 400;
    ctx.fillStyle = hexToRgba(secondaryColor, 0.06);
    ctx.strokeStyle = hexToRgba(secondaryColor, 0.18);
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, winX, winY, winW, winH, 6);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawContrastWash(
  ctx: CanvasRenderingContext2D,
  contrastTone: ContrastTone,
  width: number,
  height: number,
  secondaryColor = '#FFFFFF',
): void {
  if (contrastTone === 'none') return;
  ctx.save();
  if (contrastTone === 'wrong') {
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.56, width * 0.2, width * 0.5, height * 0.56, width * 0.85);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (contrastTone === 'pause') {
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.54, width * 0.16, width * 0.5, height * 0.54, width * 0.82);
    grad.addColorStop(0, hexToRgba(secondaryColor, 0.05));
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (contrastTone === 'right') {
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.54, width * 0.12, width * 0.5, height * 0.54, width * 0.82);
    grad.addColorStop(0, hexToRgba(STAGE_ACCENT, 0.12));
    grad.addColorStop(0.6, hexToRgba(STAGE_ACCENT, 0.05));
    grad.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function drawContrastBadge(
  ctx: CanvasRenderingContext2D,
  contrastTone: ContrastTone,
  width: number,
  isVertical: boolean,
  secondaryColor = '#FFFFFF',
  accentColor: string = STAGE_ACCENT,
): void {
  if (contrastTone === 'none') return;
  const r = isVertical ? 32 : 24;
  const cx = width - (isVertical ? 82 : 68);
  const cy = isVertical ? 148 : 88;
  ctx.save();
  ctx.fillStyle = contrastTone === 'right' ? accentColor : STAGE_BG_COLOR;
  ctx.strokeStyle = contrastTone === 'right' ? accentColor : secondaryColor;
  ctx.lineWidth = isVertical ? 5 : 4;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = contrastTone === 'right' ? STAGE_BG_COLOR : secondaryColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = isVertical ? 7 : 5.5;
  if (contrastTone === 'wrong') {
    const s = r * 0.38;
    ctx.beginPath();
    ctx.moveTo(cx - s, cy - s);
    ctx.lineTo(cx + s, cy + s);
    ctx.moveTo(cx + s, cy - s);
    ctx.lineTo(cx - s, cy + s);
    ctx.stroke();
  } else if (contrastTone === 'pause') {
    const dx = r * 0.22;
    const h = r * 0.38;
    ctx.beginPath();
    ctx.moveTo(cx - dx, cy - h);
    ctx.lineTo(cx - dx, cy + h);
    ctx.moveTo(cx + dx, cy - h);
    ctx.lineTo(cx + dx, cy + h);
    ctx.stroke();
  } else if (contrastTone === 'right') {
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.38, cy + r * 0.04);
    ctx.lineTo(cx - r * 0.1, cy + r * 0.34);
    ctx.lineTo(cx + r * 0.4, cy - r * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBarrierWall(
  ctx: CanvasRenderingContext2D,
  barrier: BarrierState,
  progress: number,
  width: number,
  floorY: number,
  isVertical: boolean,
  localFrame: number,
  isOverhead = false,
  accentColor: string = STAGE_ACCENT,
): void {
  if (barrier === 'none') return;
  const cx = width * 0.5;
  const wallW = isVertical ? 96 : 86;

  // Clean top-down architectural stone barrier dividing left & right characters in overhead view
  if (isOverhead) {
    const cy = isVertical ? 1050 : 590;
    const stripW = isVertical ? 68 : 60;
    const stripH = isVertical ? 360 : 280;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillRect(cx - stripW / 2 + 10, cy - stripH / 2 + 14, stripW, stripH);
    const blocks = 6;
    const bh = stripH / blocks;
    for (let i = 0; i < blocks; i++) {
      const by = cy - stripH / 2 + i * bh;
      ctx.fillStyle = i % 2 === 0 ? '#262626' : '#181818';
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, cx - stripW / 2 + 2, by + 2, stripW - 4, bh - 4, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - stripW / 2 + 8, by + 7);
      ctx.lineTo(cx + stripW / 2 - 8, by + 7);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const brickH = isVertical ? 48 : 38;
  const rows = 12;
  const fullH = rows * brickH;

  ctx.save();

  if (barrier === 'gone') {
    // Low scattered monochrome stone rubble showing clearly the wall broke and is gone
    const crumbs: Array<[number, number, number, number, number]> = [
      [-62, -6, 20, 11, -0.25],
      [-34, -9, 26, 14, 0.18],
      [-4, -5, 18, 9, -0.1],
      [26, -10, 28, 13, 0.22],
      [58, -6, 22, 11, -0.3],
    ];
    ctx.fillStyle = '#262626';
    ctx.strokeStyle = STAGE_BG_COLOR;
    ctx.lineWidth = 2.5;
    for (const [dx, dy, bw, bh, rot] of crumbs) {
      ctx.save();
      ctx.translate(cx + dx, floorY + dy);
      ctx.rotate(rot);
      drawRoundedRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  if (barrier === 'breaking') {
    const p = Math.max(0, Math.min(1, progress));
    const fade = 1 - p * 0.65;
    for (let row = 0; row < rows; row++) {
      const yBase = floorY - (row + 0.5) * brickH;
      const sideCount = row % 2 === 0 ? 2 : 3;
      for (let col = 0; col < sideCount; col++) {
        const bw = wallW / sideCount - 4;
        const bxBase = cx - wallW / 2 + col * (wallW / sideCount) + bw / 2 + 2;
        const dir = bxBase < cx ? -1 : 1;
        const spread = (40 + row * 12 + (col % 2) * 28) * p * p;
        const drop = (p * p * (260 + row * 24)) - (p * (1 - p) * (140 + row * 14));
        const rot = dir * p * (1.2 + row * 0.18 + col * 0.3);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(bxBase + dir * spread, Math.min(floorY - 8, yBase + drop));
        ctx.rotate(rot);
        ctx.fillStyle = row % 2 === 0 ? '#262626' : '#181818';
        ctx.strokeStyle = STAGE_BG_COLOR;
        ctx.lineWidth = 2.5;
        drawRoundedRectPath(ctx, -bw / 2, -brickH / 2 + 2, bw, brickH - 4, 4);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    for (let i = 0; i < 6; i++) {
      const dp = ((p * 1.15) + i * 0.08) % 1;
      const dx = (i - 2.5) * 42 * dp;
      const dy = -12 - dp * 56;
      ctx.globalAlpha = Math.max(0, (1 - p) * 0.55);
      ctx.beginPath();
      ctx.arc(cx + dx, floorY + dy, 16 + dp * 26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // growing, tall, or cracking solid brick wall
  const jitterX = barrier === 'cracking' ? Math.sin(localFrame * 1.8) * 2.5 : 0;
  const visibleRows = barrier === 'growing' ? Math.max(1, Math.ceil(rows * progress)) : rows;
  const clipH = barrier === 'growing' ? Math.max(brickH * 0.6, fullH * progress) : fullH;

  ctx.save();
  ctx.translate(jitterX, 0);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(cx - wallW / 2 - 8, floorY - clipH, wallW + 16, clipH);

  ctx.beginPath();
  ctx.rect(cx - wallW / 2 - 6, floorY - clipH - 6, wallW + 12, clipH + 10);
  ctx.clip();

  for (let row = 0; row < visibleRows; row++) {
    const ry = floorY - (row + 1) * brickH;
    const isStagger = row % 2 === 1;
    const cols = isStagger ? 3 : 2;
    const colW = wallW / cols;
    for (let col = 0; col < cols; col++) {
      const bx = cx - wallW / 2 + col * colW;
      ctx.fillStyle = (row + col) % 2 === 0 ? '#262626' : '#181818';
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, bx + 1.5, ry + 1.5, colW - 3, brickH - 3, 4);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 6, ry + 5);
      ctx.lineTo(bx + colW - 6, ry + 5);
      ctx.stroke();
    }
  }

  if (barrier === 'cracking') {
    const crackDepth = fullH * (0.35 + 0.65 * progress);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = accentColor;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(cx + 2, floorY - fullH);
    ctx.lineTo(cx - 18, floorY - fullH + crackDepth * 0.25);
    ctx.lineTo(cx + 14, floorY - fullH + crackDepth * 0.50);
    ctx.lineTo(cx - 16, floorY - fullH + crackDepth * 0.78);
    ctx.lineTo(cx + 6, floorY - fullH + crackDepth);
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 14, floorY - fullH + crackDepth * 0.50);
    ctx.lineTo(cx + 38, floorY - fullH + crackDepth * 0.66);
    ctx.moveTo(cx - 18, floorY - fullH + crackDepth * 0.25);
    ctx.lineTo(cx - 42, floorY - fullH + crackDepth * 0.36);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.restore();

  if (barrier === 'growing' && progress < 0.96) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    const topY = floorY - clipH;
    for (let i = 0; i < 4; i++) {
      const dx = (i - 1.5) * 28;
      ctx.beginPath();
      ctx.arc(cx + dx, topY + 6, 10 + (i % 2) * 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawFigureFx(
  ctx: CanvasRenderingContext2D,
  fx: FigureFx,
  x: number,
  y: number,
  scale: number,
  facing: 1 | -1,
  localFrame: number,
  secondaryColor = '#FFFFFF',
  accentColor: string = STAGE_ACCENT,
): void {
  const headX = x + facing * 6 * scale;
  const headY = y - 260 * scale;
  ctx.save();
  if (fx === 'angry_steam') {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const phase = ((localFrame * 0.09 + i * 0.34) % 1);
        const px = headX + side * (36 + phase * 58) * scale;
        const py = headY - (6 + phase * 38) * scale;
        const r = (9 + phase * 18) * scale;
        ctx.globalAlpha = (1 - phase) * 0.85;
        ctx.fillStyle = secondaryColor;
        ctx.strokeStyle = STAGE_BG_COLOR;
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else if (fx === 'dragon_shout') {
    // Strictly monochrome: roaring white/purple + accent shockwave cone + expanding blast arcs + angular sparks
    const mouthX = headX + facing * 34 * scale;
    const mouthY = headY + 14 * scale;
    const pulse = 0.92 + Math.sin(localFrame * 0.7) * 0.14;
    const len = 165 * scale * pulse;
    const spread = 62 * scale * pulse;

    const grad = ctx.createLinearGradient(mouthX, mouthY, mouthX + facing * len, mouthY);
    grad.addColorStop(0, hexToRgba(secondaryColor, 0.95));
    grad.addColorStop(0.45, hexToRgba(accentColor, 0.85));
    grad.addColorStop(1, hexToRgba(accentColor, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(mouthX, mouthY - 8 * scale);
    ctx.lineTo(mouthX + facing * len, mouthY - spread);
    ctx.lineTo(mouthX + facing * (len * 1.12), mouthY + Math.sin(localFrame * 0.8) * 12 * scale);
    ctx.lineTo(mouthX + facing * len, mouthY + spread * 0.85);
    ctx.lineTo(mouthX, mouthY + 10 * scale);
    ctx.closePath();
    ctx.fill();

    // Expanding comic shockwave arcs pushing outward
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const p = ((localFrame * 0.1 + i * 0.33) % 1);
      const r = (24 + p * 145) * scale;
      ctx.globalAlpha = (1 - p) * 0.95;
      ctx.strokeStyle = i % 2 === 0 ? accentColor : secondaryColor;
      ctx.lineWidth = (5 - p * 2.5) * scale;
      ctx.beginPath();
      if (facing === 1) ctx.arc(mouthX, mouthY, r, -0.52, 0.52);
      else ctx.arc(mouthX, mouthY, r, Math.PI - 0.52, Math.PI + 0.52);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Sharp yellow angular sparks
    ctx.fillStyle = accentColor;
    for (let i = 0; i < 6; i++) {
      const p = ((localFrame * 0.14 + i * 0.19) % 1);
      const sx = mouthX + facing * (20 + p * 155) * scale;
      const sy = mouthY + (Math.sin(i * 2.4 + localFrame * 0.2) * 38 * p) * scale;
      const sz = (5.5 - p * 2.5) * scale;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.moveTo(sx, sy - sz);
      ctx.lineTo(sx + sz, sy);
      ctx.lineTo(sx, sy + sz);
      ctx.lineTo(sx - sz, sy);
      ctx.closePath();
      ctx.fill();
    }
  } else if (fx === 'love_hearts') {
    for (let i = 0; i < 4; i++) {
      const p = ((localFrame * 0.045 + i * 0.26) % 1);
      const hx = headX + (Math.sin(i * 2.1 + p * 4) * 48) * scale;
      const hy = headY - (42 + p * 92) * scale;
      const hs = (1.05 + (1 - p) * 0.45) * scale;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.scale(hs, hs);
      ctx.globalAlpha = Math.max(0.28, Math.sin(p * Math.PI) * 0.96);
      ctx.fillStyle = accentColor;
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, 8.5);
      ctx.bezierCurveTo(-13, -1.5, -13, -12, 0, -4.5);
      ctx.bezierCurveTo(13, -12, 13, -1.5, 0, 8.5);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (fx === 'shock_burst') {
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4 * scale;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const r0 = 46 * scale;
      const r1 = (66 + (Math.sin(localFrame * 0.5) * 6)) * scale;
      ctx.beginPath();
      ctx.moveTo(headX + Math.cos(ang) * r0, headY + Math.sin(ang) * r0);
      ctx.lineTo(headX + Math.cos(ang) * r1, headY + Math.sin(ang) * r1);
      ctx.stroke();
    }
  } else if (fx === 'blush') {
    // Strictly monochrome diagonal hatch blush ticks
    ctx.strokeStyle = STAGE_BG_COLOR;
    ctx.lineWidth = 2.2 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const bx of [headX - 20 * scale, headX + 8 * scale]) {
      for (let i = 0; i < 3; i++) {
        ctx.moveTo(bx + i * 4.5 * scale, headY + 13 * scale);
        ctx.lineTo(bx + (i * 4.5 + 3) * scale, headY + 5 * scale);
      }
    }
    ctx.stroke();
  } else if (fx === 'sweat_drops') {
    for (let i = 0; i < 2; i++) {
      const p = ((localFrame * 0.08 + i * 0.5) % 1);
      const sx = headX + (i === 0 ? -36 : 36) * scale;
      const sy = headY - (20 - p * 32) * scale;
      ctx.globalAlpha = 1 - p * 0.7;
      ctx.fillStyle = secondaryColor;
      ctx.strokeStyle = STAGE_BG_COLOR;
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 9 * scale);
      ctx.quadraticCurveTo(sx - 6 * scale, sy + 2 * scale, sx, sy + 6 * scale);
      ctx.quadraticCurveTo(sx + 6 * scale, sy + 2 * scale, sx, sy - 9 * scale);
      ctx.fill();
      ctx.stroke();
    }
  } else if (fx === 'overthink_spiral') {
    const cx = headX;
    const cy = headY - 62 * scale;
    const spin = localFrame * 0.14;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3.2 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let t = 0; t <= 36; t++) {
      const ang = spin + t * 0.42;
      const r = (4 + t * 0.95) * scale;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r * 0.65;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (fx === 'gloom_lines') {
    // Classic vertical monochrome gloom rain lines above shoulders
    ctx.strokeStyle = hexToRgba(secondaryColor, 0.58);
    ctx.lineWidth = 3 * scale;
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      const drop = ((localFrame * 2.2 + i * 11) % 36) * scale;
      const lx = headX + i * 16 * scale;
      const ly = headY - 76 * scale + drop * 0.5;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx, ly + 28 * scale);
      ctx.stroke();
    }
  } else if (fx === 'sound_waves') {
    const ox = headX + facing * 34 * scale;
    const oy = headY + 12 * scale;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const p = ((localFrame * 0.08 + i * 0.33) % 1);
      const r = (22 + p * 84) * scale;
      ctx.globalAlpha = (1 - p) * 0.9;
      ctx.strokeStyle = i % 2 === 0 ? secondaryColor : accentColor;
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      if (facing === 1) ctx.arc(ox, oy, r, -0.65, 0.65);
      else ctx.arc(ox, oy, r, Math.PI - 0.65, Math.PI + 0.65);
      ctx.stroke();
    }
  } else if (fx === 'sparkles') {
    for (let i = 0; i < 4; i++) {
      const p = Math.sin(localFrame * 0.14 + i * 1.6) * 0.5 + 0.5;
      const ang = i * 1.57 + 0.4;
      const sx = headX + Math.cos(ang) * 58 * scale;
      const sy = headY - 12 * scale + Math.sin(ang) * 44 * scale;
      const sz = (5 + p * 9) * scale;
      ctx.fillStyle = i % 2 === 0 ? accentColor : secondaryColor;
      ctx.beginPath();
      ctx.moveTo(sx, sy - sz);
      ctx.lineTo(sx + sz * 0.25, sy - sz * 0.25);
      ctx.lineTo(sx + sz, sy);
      ctx.lineTo(sx + sz * 0.25, sy + sz * 0.25);
      ctx.lineTo(sx, sy + sz);
      ctx.lineTo(sx - sz * 0.25, sy + sz * 0.25);
      ctx.lineTo(sx - sz, sy);
      ctx.lineTo(sx - sz * 0.25, sy - sz * 0.25);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawNegationCross(
  ctx: CanvasRenderingContext2D,
  state: NegationCrossVisualState,
  width: number,
  height: number,
  isVertical: boolean,
  accentColor: string = STAGE_ACCENT,
): void {
  if (!state.visible || state.opacity <= 0.02) return;
  const cx = width * (isVertical ? 0.8 : 0.82);
  const cy = height * (isVertical ? 0.33 : 0.28);
  const half = isVertical ? 54 : 44;
  const fgWidth = isVertical ? 15 : 13;
  const bgWidth = fgWidth + 8;

  ctx.save();
  ctx.globalAlpha = state.opacity;
  ctx.translate(cx, cy);
  ctx.scale(state.scale, state.scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawArm = (x1: number, y1: number, x2: number, y2: number, progress: number) => {
    if (progress <= 0.01) return;
    const tx = x1 + (x2 - x1) * progress;
    const ty = y1 + (y2 - y1) * progress;
    // Crisp black backing stroke for sharp contrast against lights/icons
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = bgWidth;
    ctx.shadowColor = hexToRgba(accentColor, 0.38);
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Eye-catching accent foreground stroke
    ctx.shadowBlur = 0;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = fgWidth;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  };

  drawArm(-half, -half, half, half, state.stroke1Progress);
  drawArm(half, -half, -half, half, state.stroke2Progress);
  ctx.restore();
}

export interface RenderStageOptions {
  silentMode?: boolean;
  exactSec?: number;
  whisperWords?: WhisperWord[];
}

function drawSectionCard(
  ctx: CanvasRenderingContext2D,
  card: SectionCard,
  width: number,
  height: number,
  isVertical: boolean,
  localFrame: number,
  durationFrames: number,
  accentColor: string = STAGE_ACCENT,
): void {
  const anim = evaluateSectionCardAnim(localFrame, durationFrames);
  ctx.save();
  ctx.fillStyle = STAGE_BG_COLOR;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural monochrome square grid matching stage scenes
  const gridStep = isVertical ? 72 : 80;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.048)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = (width % gridStep) * 0.5; gx < width; gx += gridStep) {
    const px = Math.round(gx) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
  }
  for (let gy = (height % gridStep) * 0.5; gy < height; gy += gridStep) {
    const py = Math.round(gy) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(width, py);
  }
  ctx.stroke();

  const centerY = isVertical ? height * 0.45 : height * 0.47;
  // Whisper-thin studio rim glow behind headline (zero muddy fog blob)
  const glowR = (isVertical ? 380 : 340) * anim.glowScale;
  const grad = ctx.createRadialGradient(width / 2, centerY - (card.number ? 40 : 0), 10, width / 2, centerY - (card.number ? 40 : 0), glowR);
  grad.addColorStop(0, hexToRgba(accentColor, 0.09 * anim.opacity));
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.025)');
  grad.addColorStop(1, 'rgba(4, 4, 6, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const marginX = isVertical ? 84 : 140;
  const maxTitleChars = isVertical ? 19 : 28;
  const titleLines = wrapSectionCardTitle(card.title, maxTitleChars);
  const titleFontSize = isVertical
    ? (titleLines.length >= 3 ? 60 : titleLines.length === 2 ? 68 : 78)
    : (titleLines.length >= 2 ? 64 : 78);
  const titleLineH = Math.round(titleFontSize * 1.15);

  if (card.number) {
    // Crisp high-contrast inverted step badge number + razor-sharp typography
    const numFontSize = isVertical ? 280 : 230;
    const numY = centerY - (isVertical ? 132 : 112);
    ctx.save();
    ctx.globalAlpha = anim.opacity;
    ctx.translate(width / 2, numY);
    ctx.scale(anim.numberScale, anim.numberScale);
    ctx.font = `900 ${numFontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = hexToRgba(accentColor, 0.45);
    ctx.shadowBlur = 36;
    ctx.fillStyle = accentColor;
    ctx.fillText(card.number, 0, 0);
    ctx.shadowBlur = 0;
    ctx.fillText(card.number, 0, 0);
    ctx.restore();

    // Razor-sharp horizontal underline sweeping outward from center (sharp corners!)
    const barW = (isVertical ? 240 : 260) * anim.lineProgress;
    const barY = centerY + (isVertical ? 40 : 34);
    ctx.save();
    ctx.globalAlpha = anim.opacity;
    ctx.fillStyle = accentColor;
    ctx.fillRect(width / 2 - barW / 2, barY - 2, barW, 4);
    ctx.restore();

    // Sharp uppercase editorial title underneath
    const titleStartY = barY + (isVertical ? 82 : 72) + anim.titleOffsetY;
    ctx.save();
    ctx.globalAlpha = anim.titleOpacity;
    ctx.font = `900 ${titleFontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '2.5px';
    }
    ctx.shadowColor = 'rgba(255, 255, 255, 0.25)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#FFFFFF';
    for (let i = 0; i < titleLines.length; i++) {
      ctx.fillText(titleLines[i], width / 2, titleStartY + i * titleLineH, width - marginX * 2);
    }
    ctx.restore();
  } else {
    // Unnumbered kinetic punch card ("USUALLY" / "CONCLUSION" editorial style)
    const blockH = titleLines.length * titleLineH;
    const barW = (isVertical ? 220 : 280) * anim.lineProgress;
    const botBarY = centerY + blockH / 2 + 28;
    ctx.save();
    ctx.globalAlpha = anim.titleOpacity;
    ctx.translate(width / 2, centerY + anim.titleOffsetY * 0.5);
    ctx.scale(0.92 + 0.08 * anim.numberScale, 0.92 + 0.08 * anim.numberScale);
    ctx.font = `900 ${isVertical ? 96 : 98}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '3px';
    }
    ctx.shadowColor = 'rgba(255, 255, 255, 0.30)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#FFFFFF';
    for (let i = 0; i < titleLines.length; i++) {
      const yOff = (i - (titleLines.length - 1) / 2) * titleLineH;
      ctx.fillText(titleLines[i], 0, yOff, width - marginX * 2);
    }
    ctx.shadowBlur = 0;
    ctx.restore();

    // Crisp sweeping yellow underline bar beneath kinetic word
    ctx.save();
    ctx.globalAlpha = anim.opacity;
    ctx.fillStyle = accentColor;
    ctx.fillRect(width / 2 - barW / 2, botBarY, barW, 5);
    ctx.restore();
  }

  ctx.restore();
}

export function renderStageToCanvas(
  ctx: CanvasRenderingContext2D,
  format: VideoFormat,
  timeline: SceneTimeline,
  frame: number,
  opts?: RenderStageOptions,
): void {
  const activeHit = findBeatAtFrame(timeline, frame);
  if (activeHit?.item.beat.sectionCard) {
    const isVert = format === '9:16';
    const w = isVert ? 1080 : 1920;
    const h = isVert ? 1920 : 1080;
    const timelineIsDevil = timeline.items.some(
      (it) =>
        it.beat.lighting === 'horror' ||
        it.beat.figures.some(
          (f) =>
            f.accessory === 'devil' ||
            f.pose === 'devil_scare' ||
            f.pose === 'devil_taunt' ||
            f.pose === 'devil_threat',
        ),
    );
    drawSectionCard(
      ctx,
      activeHit.item.beat.sectionCard,
      w,
      h,
      isVert,
      activeHit.localFrame,
      activeHit.item.durationFrames,
      timelineIsDevil ? DEVIL_PURPLE : STAGE_ACCENT,
    );
    return;
  }

  const data = computeStageFrame(format, timeline, frame);
  const { width, height, floorY } = data;
  const { bgCanvas, overlayCanvas } = getStaticCanvasLayers(width, height, floorY);
  const isDevilScene =
    data.lighting === 'horror' ||
    data.figures.some(
      (f) =>
        f.accessory === 'devil' ||
        f.fig.pose === 'devil_scare' ||
        f.fig.pose === 'devil_taunt' ||
        f.fig.pose === 'devil_threat',
    );
  const stageAccent = isDevilScene ? DEVIL_PURPLE : STAGE_ACCENT;
  const stageSecondary = '#FFFFFF';
  const useNoirBackdrop = !LEGACY_ANIMATED_ROOMS.has(data.roomSetting);
  const activeBeatItem = timeline.items[data.beatIndex];
  const activeBeat = activeBeatItem?.beat;
  const beatDurSec = Math.max(0.6, (activeBeatItem?.durationFrames ?? 60) / 30);
  const localSec = data.localFrame / 30;
  const beatProgress01 = Math.max(0, Math.min(1, data.localFrame / Math.max(1, activeBeatItem?.durationFrames ?? 60)));
  let activeNoirRoom: ReturnType<typeof pickNoirRoomForBeat> | null = null;
  if (useNoirBackdrop) {
    let seqPrev: ReturnType<typeof pickNoirRoomForBeat> | null = null;
    for (let bi = 0; bi <= data.beatIndex; bi++) {
      const bItem = timeline.items[bi]?.beat;
      if (!bItem) continue;
      seqPrev = pickNoirRoomForBeat({
        roomSetting: bItem.roomSetting,
        scenicAction: bItem.scenicAction,
        poses: bItem.figures.map((f) => f.pose),
        say: bItem.say || '',
        beatIndex: bi,
        prevRoom: seqPrev,
        totalBeats: timeline.items.length,
      });
    }
    activeNoirRoom = seqPrev;
  }
  const fxPlan = useNoirBackdrop
    ? planBeatCinematicFx({
        say: activeBeat?.say || '',
        poses: data.figures.map((f) => f.fig.pose),
        prop: activeBeat?.prop,
        scenicAction: activeBeat?.scenicAction,
        roomSetting: activeNoirRoom ?? data.roomSetting,
        contrastTone: data.contrastTone,
        lighting: data.lighting,
        beatIndex: data.beatIndex,
        totalBeats: timeline.items.length,
        durationSec: beatDurSec,
        hasPreviousSnap: data.beatIndex > 1,
      })
    : null;
  const fxState = evaluateCinematicFx(fxPlan, localSec, beatDurSec);
  const isDesaturatedBeat =
    useNoirBackdrop &&
    !isDevilScene &&
    shouldDesaturateBeat(
      activeBeat?.say || '',
      data.contrastTone,
      data.beatIndex,
      timeline.items.length,
    );
  const activeDesatAmount = isDesaturatedBeat
    ? (fxPlan?.transition === 'desat_drain' ? fxState.desatProgress : 1)
    : 0;
  const noirMeta = activeNoirRoom ? getNoirRoomMeta(activeNoirRoom, width, height, floorY, isDevilScene ? DEVIL_PURPLE : AMBER_GOLD) : null;
  const activeNoirAccessories: DarkAccessoryId[] = activeNoirRoom
    ? pickDarkStoryAccessories({
        roomId: activeNoirRoom,
        say: activeBeat?.say || '',
        prop: activeBeat?.prop,
        scenicAction: activeBeat?.scenicAction,
        poses: data.figures.map((f) => f.fig.pose),
        contrastTone: data.contrastTone,
        beatIndex: data.beatIndex,
      })
    : [];
  const kb = activeNoirRoom && fxPlan
    ? computeKenBurnsTransform(fxPlan.kenBurns, beatProgress01, width, height)
    : { zoom: 1, panX: 0, panY: 0 };
  const useKenBurnsCam = Boolean(activeNoirRoom && data.camera === 'normal');
  const stageCamZoom = (useKenBurnsCam ? kb.zoom : data.cameraZoom) + fxState.zoomOffset;
  const stagePanX = useKenBurnsCam ? kb.panX : 0;
  const stagePanY = useKenBurnsCam ? kb.panY : 0;
  const bgParallaxZoom = useKenBurnsCam ? 1.0 + (stageCamZoom - 1.0) * 0.72 : data.cameraZoom;
  const bgParallaxPanX = useKenBurnsCam ? stagePanX * 0.70 : 0;
  const bgParallaxPanY = useKenBurnsCam ? stagePanY * 0.70 : 0;

  // Full-bleed illustrated panel mode for Unspoken Standard:
  // Replicates the reference comic look verbatim (yellow emoji-head red-t-shirt hero,
  // monochrome side characters, crisp white line-art on black, warm amber lamps).
  // ONLY our own subtitles overlay this frame (zero stickmen, headlines, badges, or arrows).
  if (useNoirBackdrop && !isDevilScene && activeBeat) {
    const prevSceneResolved =
      data.beatIndex > 0 && timeline.items[data.beatIndex - 1]?.beat
        ? pickUnspokenSceneForBeat({
            sceneImageId: timeline.items[data.beatIndex - 1].beat.sceneImageId,
            sceneImageUrl: timeline.items[data.beatIndex - 1].beat.sceneImageUrl,
            say: timeline.items[data.beatIndex - 1].beat.say,
            poses: timeline.items[data.beatIndex - 1].beat.figures.map((f) => f.pose),
            emotions: timeline.items[data.beatIndex - 1].beat.figures.map((f) => f.emotion ?? ''),
            scenicAction: timeline.items[data.beatIndex - 1].beat.scenicAction,
            roomSetting: timeline.items[data.beatIndex - 1].beat.roomSetting,
            contrastTone: timeline.items[data.beatIndex - 1].beat.contrastTone,
            beatIndex: data.beatIndex - 1,
            totalBeats: timeline.items.length,
          })
        : null;
    const chosenScene = pickUnspokenSceneForBeat({
      sceneImageId: activeBeat.sceneImageId,
      sceneImageUrl: activeBeat.sceneImageUrl,
      say: activeBeat.say,
      poses: data.figures.map((f) => f.fig.pose),
      emotions: data.figures.map((f) => f.emotion),
      scenicAction: activeBeat.scenicAction,
      roomSetting: data.roomSetting,
      contrastTone: data.contrastTone,
      beatIndex: data.beatIndex,
      totalBeats: timeline.items.length,
      prevSceneId: prevSceneResolved && prevSceneResolved.sceneId !== 'custom' ? prevSceneResolved.sceneId : null,
    });
    const hasExplicitSceneImage = Boolean(
      (typeof activeBeat.sceneImageId === 'string' && activeBeat.sceneImageId.trim().length > 0 && activeBeat.sceneImageId !== 'auto') ||
      (typeof activeBeat.sceneImageUrl === 'string' && activeBeat.sceneImageUrl.trim().length > 0),
    );
    const hasMotionCard = Boolean(activeBeat.motionCard);
    const isFullMotionCard = hasMotionCard && activeBeat.motionCard?.variant === 'full_card';
    const effPalette = activeBeat.motionCard?.palette ?? activeBeat.stylePalette;
    const isLightFullCard = isFullMotionCard && effPalette === 'studio_light';
    const beatProgress = beatProgress01;
    const sceneImg = (!isFullMotionCard && hasExplicitSceneImage) ? getUnspokenSceneImage(chosenScene.url) : null;
    if (isFullMotionCard || sceneImg) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (isFullMotionCard && activeBeat.motionCard) {
        drawMotionCardToContext(ctx, {
          spec: activeBeat.motionCard,
          progress: beatProgress,
          width,
          height,
          fallbackPalette: activeBeat.stylePalette,
          isOverlay: false,
        });
      } else if (sceneImg) {
        const illZoom = Math.max(1.0, kb.zoom + fxState.zoomOffset);
        if (activeDesatAmount > 0.02 && 'filter' in ctx) {
          ctx.filter = `grayscale(${(activeDesatAmount * 0.94).toFixed(3)}) contrast(${(1 + activeDesatAmount * 0.07).toFixed(3)})`;
        }
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.translate(width * 0.5 + kb.panX, height * 0.5 + kb.panY);
        ctx.scale(illZoom, illZoom);
        ctx.translate(-width * 0.5, -height * 0.5);
        drawCoverImage(ctx, sceneImg, width, height);
        ctx.restore();

        if (activeBeat.motionCard) {
          if ('filter' in ctx) ctx.filter = 'none';
          drawMotionCardToContext(ctx, {
            spec: activeBeat.motionCard,
            progress: beatProgress,
            width,
            height,
            fallbackPalette: activeBeat.stylePalette,
            isOverlay: true,
          });
        }
      }
      ctx.restore();

      // Synced cinematic FX overlays (subtle vignette focus, warm resolve bloom, phone ripple, 0.30s smooth dip-to-black)
      if (!isFullMotionCard && fxState.phonePulseProgress > 0) {
        const px = width * 0.52;
        const py = height * 0.44;
        const p = fxState.phonePulseProgress;
        const radius = (data.isVertical ? 80 : 64) + p * (data.isVertical ? 260 : 200);
        const alpha = (1 - p) * 0.54;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 200, 96, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(2, (1 - p) * 7);
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 165, 52, ${(alpha * 0.42).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, (1 - p) * 3.5);
        ctx.beginPath();
        ctx.arc(px, py, radius * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (!isLightFullCard && fxState.vignetteStrength > 0.01) {
        const fv = ctx.createRadialGradient(
          width * 0.5,
          height * 0.48,
          Math.min(width, height) * (0.38 - fxState.vignetteStrength * 0.16),
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.72,
        );
        fv.addColorStop(0, 'rgba(0, 0, 0, 0)');
        fv.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.84, fxState.vignetteStrength * 1.4).toFixed(3)})`);
        ctx.fillStyle = fv;
        ctx.fillRect(0, 0, width, height);
      }

      if (!isLightFullCard && fxState.bloomAlpha > 0.008) {
        const bl = ctx.createRadialGradient(
          width * 0.5,
          height * 0.46,
          Math.min(width, height) * 0.06,
          width * 0.5,
          height * 0.46,
          Math.max(width, height) * 0.62,
        );
        bl.addColorStop(0, `rgba(255, 200, 96, ${fxState.bloomAlpha.toFixed(3)})`);
        bl.addColorStop(0.55, `rgba(255, 165, 52, ${(fxState.bloomAlpha * 0.42).toFixed(3)})`);
        bl.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = bl;
        ctx.fillRect(0, 0, width, height);
      }

      if (fxState.blackoutAlpha > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, fxState.blackoutAlpha).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
      return;
    }
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (activeDesatAmount > 0.02 && 'filter' in ctx) {
    ctx.filter = `grayscale(${(activeDesatAmount * 0.94).toFixed(3)}) contrast(${(1 + activeDesatAmount * 0.07).toFixed(3)})`;
  }
  ctx.fillStyle = useNoirBackdrop ? '#000000' : STAGE_BG_COLOR;
  ctx.fillRect(0, 0, width, height);
  if (!useNoirBackdrop) {
    ctx.drawImage(bgCanvas, 0, 0);
  }
  if (isDevilScene && !useNoirBackdrop) {
    // Replace white floor hairline with subtle purple glow floor line in devil/horror scenes
    ctx.fillStyle = STAGE_BG_COLOR;
    ctx.fillRect(width * 0.1, floorY, width * 0.8, 2);
    const pFloorGrad = ctx.createLinearGradient(width * 0.1, floorY, width * 0.9, floorY);
    pFloorGrad.addColorStop(0, hexToRgba(DEVIL_PURPLE, 0));
    pFloorGrad.addColorStop(0.2, hexToRgba(DEVIL_PURPLE, 0.24));
    pFloorGrad.addColorStop(0.8, hexToRgba(DEVIL_PURPLE, 0.24));
    pFloorGrad.addColorStop(1, hexToRgba(DEVIL_PURPLE, 0));
    ctx.fillStyle = pFloorGrad;
    ctx.fillRect(width * 0.1, floorY, width * 0.8, 2);
  }
  drawContrastWash(ctx, data.contrastTone, width, height, stageSecondary);

  // Subtle multi-plane parallax background for Ken Burns still-photo depth
  if (activeNoirRoom) {
    ctx.save();
    ctx.translate(width / 2 + data.cameraShakeX + bgParallaxPanX, height / 2 + data.cameraShakeY + bgParallaxPanY);
    ctx.scale(bgParallaxZoom, bgParallaxZoom);
    ctx.translate(-data.cameraFocusX, -data.cameraFocusY);
    drawNoirBackgroundCached(
      ctx,
      activeNoirRoom,
      width,
      height,
      floorY,
      data.lighting,
      isDevilScene,
      activeDesatAmount > 0.5,
      isDevilScene ? DEVIL_PURPLE : AMBER_GOLD,
      activeNoirAccessories,
    );
    drawNoirAccessoryMotion(
      ctx,
      activeNoirRoom,
      width,
      height,
      floorY,
      data.localFrame,
      activeDesatAmount > 0.5,
      isDevilScene,
      activeNoirAccessories,
      isDevilScene ? DEVIL_PURPLE : AMBER_GOLD,
    );
    ctx.restore();
  }

  // Camera zoom anchored cleanly at focal point (Ken Burns smooth pan+zoom in noir mode; captions remain screen-space)
  ctx.translate(width / 2 + data.cameraShakeX + stagePanX, height / 2 + data.cameraShakeY + stagePanY);
  ctx.scale(stageCamZoom, stageCamZoom);
  ctx.translate(-data.cameraFocusX, -data.cameraFocusY);

  if (!activeNoirRoom) {
    // Extended floor hairline so wide shots & camera pans never clip the floor line
    if (data.cameraZoom < 0.99 || Math.abs(data.cameraFocusX - width * 0.5) > 20) {
      const extFloorGrad = ctx.createLinearGradient(-width * 0.25, floorY, width * 1.25, floorY);
      extFloorGrad.addColorStop(0, hexToRgba(stageSecondary, 0));
      extFloorGrad.addColorStop(0.25, hexToRgba(stageSecondary, isDevilScene ? 0.22 : 0.14));
      extFloorGrad.addColorStop(0.75, hexToRgba(stageSecondary, isDevilScene ? 0.22 : 0.14));
      extFloorGrad.addColorStop(1, hexToRgba(stageSecondary, 0));
      ctx.fillStyle = extFloorGrad;
      ctx.fillRect(-width * 0.25, floorY, width * 1.5, 2);
    }
    drawRoomSetting(ctx, data.roomSetting, width, height, floorY, data.contrastTone, stageSecondary, stageAccent);
  }

  // Practical amber lamps/windows/streetlamps own the lighting in architectural noir scenes
  if (!activeNoirRoom) {
    drawLightingLayer(
      ctx,
      data.lighting,
      width,
      height,
      floorY,
      data.localFrame,
      data.figures.map((f) => f.x),
      stageAccent,
    );
  } else if (data.lighting === 'horror' || isDevilScene) {
    drawLightingLayer(
      ctx,
      'horror',
      width,
      height,
      floorY,
      data.localFrame,
      data.figures.map((f) => f.x),
      stageAccent,
    );
  }

  if (data.scenicProp && data.scenicProp.kind !== 'phone_glow' && data.camera !== 'overhead') {
    drawScenicProp(ctx, data.scenicProp, stageSecondary, stageAccent);
  }

  const stillSampleFrame = useNoirBackdrop ? 18 : data.localFrame;
  for (const b of data.bystanders) {
    if (useNoirBackdrop && data.camera !== 'overhead') {
      const shRx = 48 * b.scale;
      const shRy = 9 * b.scale;
      ctx.save();
      const shadowG = ctx.createRadialGradient(b.x, b.y + 4, 2, b.x, b.y + 4, shRx);
      shadowG.addColorStop(0, `rgba(0,0,0,${(0.42 * b.opacity).toFixed(3)})`);
      shadowG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shadowG;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 4, shRx, shRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const bPoseName =
      b.pose === 'exit_frame'
        ? 'walk_away'
        : b.pose === 'glance_target'
          ? 'listen'
          : b.pose;
    const bHands = defaultHandsForPose(bPoseName);
    drawPictogramFigureToContext(ctx, {
      pose: bPoseName,
      geo: b.geo,
      emotion: b.emotion,
      accessory: 'plain',
      leftHand: b.geo.leftHand ?? bHands.leftHand,
      rightHand: b.geo.rightHand ?? bHands.rightHand,
      x: b.x,
      y: b.y,
      scale: b.scale,
      facing: b.facing,
      eyeOff: b.facing > 0 ? 4.5 : -3.5,
      opacity: b.opacity,
      isTalking: false,
      eyesClosed: false,
      noBlink: false,
      localFrame: b.pose === 'exit_frame' ? data.localFrame : stillSampleFrame,
      isMain: false,
      color: b.color,
      secondaryColor: b.color,
      gender: 'neutral',
    });
  }
  for (const fp of data.figures) {
    const drawX = fp.x + fp.slideOffset;
    const isDevilFigure = fp.isMain && (isDevilScene || fp.accessory === 'devil');
    const figureColor = resolveFigureColor(fp.fig.who, stageAccent);
    // Grounded contact shadow & directional warm amber rim glow tying our stickman into the noir environment
    if (useNoirBackdrop && data.camera !== 'overhead') {
      const shRx = 62 * fp.scale;
      const shRy = 11 * fp.scale;
      ctx.save();
      const shadowG = ctx.createRadialGradient(drawX, fp.y + 4, 2, drawX, fp.y + 4, shRx);
      shadowG.addColorStop(0, 'rgba(0,0,0,0.48)');
      shadowG.addColorStop(0.55, 'rgba(0,0,0,0.16)');
      shadowG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shadowG;
      ctx.beginPath();
      ctx.ellipse(drawX, fp.y + 4, shRx, shRy, 0, 0, Math.PI * 2);
      ctx.fill();

      if (noirMeta && noirMeta.lightAnchors.length > 0 && !isDesaturatedBeat && !isDevilScene) {
        const l0 = noirMeta.lightAnchors[0];
        const rimDir = l0.x < drawX ? -1 : 1;
        const rimX = drawX + rimDir * 18 * fp.scale;
        const rimY = fp.y - 170 * fp.scale;
        const rimG = ctx.createRadialGradient(rimX, rimY, 12, rimX, rimY, 195 * fp.scale);
        rimG.addColorStop(0, 'rgba(255, 200, 96, 0.22)');
        rimG.addColorStop(0.55, 'rgba(255, 165, 52, 0.08)');
        rimG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rimG;
        ctx.beginPath();
        ctx.arc(rimX, rimY, 195 * fp.scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (data.camera === 'overhead') {
      drawOverheadFigure(
        ctx,
        drawX,
        data.isVertical ? 1050 : 590,
        fp.scale,
        fp.facing,
        fp.emotion,
        stillSampleFrame,
        isDevilFigure ? 'devil' : 'plain',
        fp.isMain,
        fp.gender,
        '#FFFFFF',
        figureColor,
      );
    } else {
      const eyeOff = data.directToCamera
        ? 0
        : fp.geo.eyeOffsetX !== undefined
          ? fp.geo.eyeOffsetX
          : fp.partnerBiasX;
      drawPictogramFigureToContext(ctx, {
        pose: fp.fig.pose,
        geo: fp.geo,
        emotion: fp.emotion,
        accessory: isDevilFigure ? 'devil' : (fp.accessory === 'devil' ? 'plain' : fp.accessory),
        leftHand: fp.leftHand,
        rightHand: fp.rightHand,
        x: drawX,
        y: fp.y,
        scale: fp.scale,
        facing: fp.facing,
        eyeOff,
        opacity: fp.opacity,
        isTalking: fp.isTalking,
        eyesClosed: fp.eyesClosed,
        noBlink: data.noBlink,
        localFrame: stillSampleFrame,
        isMain: fp.isMain,
        color: figureColor,
        secondaryColor: '#FFFFFF',
        gender: fp.gender,
      });
    }
    const fxX = data.camera === 'overhead' ? drawX : drawX + fp.facing * ((fp.geo.torsoDx ?? 0) + (fp.geo.headDx ?? 0)) * fp.scale;
    const fxY = data.camera === 'overhead'
      ? (data.isVertical ? 1050 : 590) + 260 * fp.scale
      : fp.y + ((fp.geo.torsoDy ?? 0) + (fp.geo.headDy ?? 0)) * fp.scale;
    if (fp.fx) {
      drawFigureFx(ctx, fp.fx, fxX, fxY, fp.scale, fp.facing, stillSampleFrame, stageSecondary, stageAccent);
    } else if (fp.emotion === 'angry') {
      drawFigureFx(ctx, fp.fig.pose === 'shout' ? 'dragon_shout' : 'angry_steam', fxX, fxY, fp.scale, fp.facing, stillSampleFrame, stageSecondary, stageAccent);
    } else if (fp.emotion === 'in_love') {
      drawFigureFx(ctx, 'love_hearts', fxX, fxY, fp.scale, fp.facing, stillSampleFrame, stageSecondary, stageAccent);
    } else if (fp.emotion === 'sad') {
      drawFigureFx(ctx, 'gloom_lines', fxX, fxY, fp.scale, fp.facing, stillSampleFrame, stageSecondary, stageAccent);
    } else if (fp.emotion === 'anxious' || fp.emotion === 'ashamed') {
      drawFigureFx(ctx, 'sweat_drops', fxX, fxY, fp.scale, fp.facing, stillSampleFrame, stageSecondary, stageAccent);
    } else if (fp.emotion === 'overwhelmed') {
      drawFigureFx(ctx, 'overthink_spiral', fxX, fxY, fp.scale, fp.facing, stillSampleFrame, stageSecondary, stageAccent);
    }
  }

  // Draw handheld phone + projected Chat Conversation Card cleanly over foreground hands & stage
  if (data.scenicProp && data.scenicProp.kind === 'phone_glow' && data.camera !== 'close_up_eyes') {
    drawScenicProp(ctx, data.scenicProp, stageSecondary, stageAccent);
  }

  // Animated causal barrier wall between Figure A and Figure B
  if (data.barrier !== 'none' && data.camera !== 'close_up_eyes') {
    drawBarrierWall(
      ctx,
      data.barrier,
      data.barrierProgress,
      width,
      floorY,
      data.isVertical,
      data.localFrame,
      data.camera === 'overhead',
      stageAccent,
    );
  }

  if (data.interactionEffect) {
    const eff = data.interactionEffect;
    if (eff.kind === 'kiss_heart') {
      drawCanvasProp(ctx, {
        kind: 'heart',
        x: eff.x,
        y: eff.y,
        scale: eff.scale,
        opacity: eff.opacity,
      }, stageAccent, stageSecondary);
    } else if (eff.kind === 'impact_ring') {
      ctx.save();
      ctx.globalAlpha = eff.opacity;
      ctx.translate(eff.x, eff.y);
      ctx.scale(eff.scale, eff.scale);
      ctx.strokeStyle = stageAccent;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 + 0.25;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 50, Math.sin(ang) * 50);
        ctx.lineTo(Math.cos(ang) * 68, Math.sin(ang) * 68);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  if (data.bubbles.length > 0) {
    // Keep thematic prop symbol visible as a clean flanking accent instead of hiding it completely
    if (data.prop && data.camera !== 'close_up_eyes') {
      const firstBubble = data.bubbles[0];
      const bCenter = firstBubble.left + firstBubble.width * 0.5;
      const flankX = bCenter < width * 0.5 ? Math.min(width - 135, width * 0.84) : Math.max(135, width * 0.16);
      const flankY = data.isVertical ? 715 : 355;
      drawCanvasProp(ctx, {
        ...data.prop,
        x: flankX,
        y: flankY + (data.staticProps ? 0 : Math.sin(data.localFrame * 0.11) * 6),
        scale: data.prop.scale * 0.72,
        opacity: Math.min(0.88, data.prop.opacity * 0.92),
      }, stageAccent, stageSecondary);
    }

    for (const b of data.bubbles) {
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      ctx.save();
      ctx.globalAlpha = b.opacity;
      ctx.translate(cx, cy);
      ctx.scale(b.scale, b.scale);
      ctx.translate(-cx, -cy);

      const isShout = b.style === 'shout';
      const isCheck = b.style === 'check';
      const isThought = b.style === 'thought';
      const x0 = b.left;
      const y0 = b.top;
      const w = b.width;
      const h = b.height;
      const y1 = y0 + h;
      const tipX = b.tailTipX;
      const tipY = b.tailTipY;

      // Crisp curved editorial leader line connecting speaker crown/mouth straight to callout
      const leaderStartY = Math.max(y1 + 4, tipY);
      const leaderEndY = y1;
      const leaderCtrlX = tipX + (cx - tipX) * 0.2;
      const leaderCtrlY = (leaderStartY + leaderEndY) * 0.5;
      if (!isCheck) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = isThought ? hexToRgba(stageSecondary, 0.65) : hexToRgba(stageSecondary, 0.88);
        ctx.lineWidth = isThought ? 2.4 : 2.8;
        if (isThought) {
          ctx.setLineDash([5, 7]);
        }
        ctx.beginPath();
        ctx.moveTo(tipX, leaderStartY);
        ctx.quadraticCurveTo(leaderCtrlX, leaderCtrlY, cx, leaderEndY);
        ctx.stroke();
        ctx.setLineDash([]);
        // Anchor dot at speaker origin for crisp architectural polish
        ctx.fillStyle = isThought ? stageSecondary : stageAccent;
        ctx.beginPath();
        ctx.arc(tipX, leaderStartY, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (isCheck) {
        // Razor-sharp inverted accent badge (border-radius: 0px) with bold black checkmark
        ctx.save();
        ctx.shadowColor = hexToRgba(stageAccent, 0.42);
        ctx.shadowBlur = 18;
        ctx.fillStyle = stageAccent;
        ctx.fillRect(x0, y0, w, h);
        ctx.restore();
        if (b.lines.length === 1 && (b.lines[0] === '✓' || b.lines[0].toLowerCase() === 'ok')) {
          ctx.strokeStyle = STAGE_BG_COLOR;
          ctx.lineWidth = 10;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(cx - 24, cy + 2);
          ctx.lineTo(cx - 5, cy + 20);
          ctx.lineTo(cx + 26, cy - 18);
          ctx.stroke();
        } else {
          ctx.fillStyle = STAGE_BG_COLOR;
          ctx.font = `900 ${b.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const padY = (h - b.lines.length * b.lineHeight) / 2;
          b.lines.forEach((ln, idx) => {
            ctx.fillText(ln.toUpperCase(), cx, y0 + padY + b.lineHeight * (idx + 0.5));
          });
        }
      } else if (isShout) {
        // Signature editorial inverted highlight strip: solid white sharp rectangle + bold black uppercase text
        ctx.save();
        ctx.shadowColor = 'rgba(255, 255, 255, 0.34)';
        ctx.shadowBlur = 22;
        ctx.fillStyle = stageSecondary;
        ctx.fillRect(x0, y0, w, h);
        ctx.restore();
        ctx.fillStyle = STAGE_BG_COLOR;
        ctx.font = `900 ${b.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx) {
          (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.2px';
        }
        const padY = (h - b.lines.length * b.lineHeight) / 2;
        b.lines.forEach((ln, idx) => {
          ctx.fillText(ln.toUpperCase(), cx, y0 + padY + b.lineHeight * (idx + 0.5));
        });
      } else if (isThought) {
        // Clean editorial dark glass thought tag with subtle hairline border & uppercase copy
        ctx.fillStyle = 'rgba(4, 4, 6, 0.88)';
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = hexToRgba(stageSecondary, 0.48);
        ctx.lineWidth = 2;
        ctx.strokeRect(x0, y0, w, h);
        ctx.fillStyle = hexToRgba(stageSecondary, 0.94);
        ctx.font = `800 ${Math.round(b.fontSize * 0.92)}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx) {
          (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
        }
        const padY = (h - b.lines.length * b.lineHeight) / 2;
        b.lines.forEach((ln, idx) => {
          ctx.fillText(ln.toUpperCase(), cx, y0 + padY + b.lineHeight * (idx + 0.5));
        });
      } else {
        // Reference signature dialogue callout: floating bold uppercase white text + glowing left-to-right yellow underline!
        ctx.save();
        ctx.fillStyle = 'rgba(4, 4, 6, 0.68)';
        ctx.fillRect(x0 + 6, y0 + 6, Math.max(20, w - 12), Math.max(20, h - 12));
        ctx.font = `800 ${b.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx) {
          (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.2px';
        }
        const padY = (h - b.lines.length * b.lineHeight) / 2;
        ctx.fillStyle = stageSecondary;
        ctx.shadowColor = 'rgba(255, 255, 255, 0.22)';
        ctx.shadowBlur = 12;
        b.lines.forEach((ln, idx) => {
          ctx.fillText(ln.toUpperCase(), cx, y0 + padY + b.lineHeight * (idx + 0.5));
        });
        ctx.shadowBlur = 0;

        // Animated sweeping yellow (or amber/red warning) underline right underneath the callout text
        const sweepP = Math.max(0.25, Math.min(1, data.localFrame / 14));
        const lineW = (w - 28) * sweepP;
        if (data.warningAccent) {
          ctx.strokeStyle = 'rgba(232, 90, 58, 0.78)';
          ctx.lineWidth = 2.4;
          ctx.strokeRect(x0 + 6, y0 + 6, Math.max(20, w - 12), Math.max(20, h - 12));
          ctx.fillStyle = 'rgba(255, 165, 52, 1)';
          ctx.fillRect(x0 + 14, y1 - 8, lineW, 4);
        } else {
          ctx.fillStyle = stageAccent;
          ctx.fillRect(x0 + 14, y1 - 8, lineW, 4);
        }
        ctx.restore();
      }
      ctx.restore();
    }
  } else if (data.prop && data.camera !== 'close_up_eyes') {
    drawCanvasProp(ctx, data.prop, stageAccent, stageSecondary);
  }

  if (data.arrow && data.arrow.visible) {
    const a = data.arrow;
    ctx.save();
    // Sleek crisp white/accent editorial curved connector arc
    ctx.strokeStyle = stageSecondary;
    ctx.lineWidth = Math.max(3.2, a.strokeWidth * 0.45);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([a.pathLen]);
    ctx.lineDashOffset = a.pathLen * (1 - a.progress);
    ctx.beginPath();
    ctx.moveTo(a.x1, a.y1);
    ctx.quadraticCurveTo(a.cx, a.cy, a.x2, a.y2);
    ctx.stroke();

    if (a.headOpacity > 0) {
      ctx.setLineDash([]);
      ctx.globalAlpha = a.headOpacity;
      ctx.strokeStyle = stageAccent;
      ctx.lineWidth = Math.max(3.5, a.strokeWidth * 0.5);
      ctx.beginPath();
      ctx.moveTo(a.hx1, a.hy1);
      ctx.lineTo(a.x2, a.y2);
      ctx.lineTo(a.hx2, a.hy2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Flowing topics: curved dashed arc trail + staggered mini luxury icons flying above heads (zero face overlap)
  if (!data.pickupFlight && data.topicArcs.length > 0 && data.camera !== 'close_up_eyes') {
    const firstArc = data.topicArcs[0];
    ctx.save();
    ctx.strokeStyle = hexToRgba(stageAccent, 0.28);
    ctx.lineWidth = 2.6;
    ctx.setLineDash([8, 9]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(firstArc.startX, firstArc.startY);
    ctx.quadraticCurveTo(firstArc.ctrlX, firstArc.ctrlY, firstArc.endX, firstArc.endY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    for (const arc of data.topicArcs) {
      drawCanvasProp(ctx, {
        kind: arc.kind,
        x: arc.x,
        y: arc.y,
        scale: arc.scale,
        opacity: arc.opacity,
      }, stageAccent, stageSecondary);
    }
  }

  // Listener pickup flight: glowing detail leaves speaker's bubble, arcs over heads, morphs into listener's question
  if (data.pickupFlight && data.camera !== 'close_up_eyes') {
    const pf = data.pickupFlight;
    ctx.save();
    // Glowing curved trajectory behind the flying pickup badge
    ctx.strokeStyle = hexToRgba(stageAccent, 0.34);
    ctx.lineWidth = 3.2;
    ctx.setLineDash([7, 8]);
    ctx.beginPath();
    ctx.moveTo(pf.startX, pf.startY);
    ctx.quadraticCurveTo(pf.ctrlX, pf.ctrlY, pf.endX, pf.endY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.globalAlpha = pf.opacity;
    ctx.translate(pf.x, pf.y);
    ctx.scale(pf.scale, pf.scale);
    // Soft lit halo expanding as detail lifts off the speech bubble
    ctx.fillStyle = hexToRgba(stageAccent, 0.22 * pf.lit);
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    // Crisp dark medallion badge with accent frame
    ctx.fillStyle = STAGE_BG_COLOR;
    ctx.strokeStyle = stageAccent;
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (pf.morphToQuestion < 0.5) {
      // Glowing spark dot representing picked-up detail
      ctx.fillStyle = stageSecondary;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(4, -4);
      ctx.lineTo(10, 0);
      ctx.lineTo(4, 4);
      ctx.lineTo(0, 10);
      ctx.lineTo(-4, 4);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-4, -4);
      ctx.closePath();
      ctx.fill();
    } else {
      // Morphed into crisp next-question mark for listener
      ctx.fillStyle = stageAccent;
      ctx.font = '900 28px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
    }
    ctx.restore();
  }

  ctx.restore();

  if (activeNoirRoom && data.camera !== 'overhead') {
    drawNoirForegroundAtmosphere(
      ctx,
      activeNoirRoom,
      width,
      height,
      floorY,
      data.localFrame,
      activeDesatAmount > 0.5,
      isDevilScene,
      activeNoirAccessories,
      isDevilScene ? DEVIL_PURPLE : AMBER_GOLD,
    );
  }

  if (!opts?.silentMode && data.titleLines.length > 0 && data.titleAnim.opacity > 0.01) {
    if (useNoirBackdrop) {
      const scrimH = data.titleCenterY + data.titleLineHeight * 1.4 + 40;
      const topScrim = ctx.createLinearGradient(0, 0, 0, scrimH);
      topScrim.addColorStop(0, `rgba(0, 0, 0, ${(0.72 * data.titleAnim.opacity).toFixed(3)})`);
      topScrim.addColorStop(0.68, `rgba(0, 0, 0, ${(0.48 * data.titleAnim.opacity).toFixed(3)})`);
      topScrim.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, width, scrimH);
    }
    ctx.save();
    ctx.globalAlpha = data.titleAnim.opacity;
    ctx.translate(width / 2, data.titleCenterY);
    ctx.scale(data.titleAnim.scale, data.titleAnim.scale);
    ctx.font = `900 ${data.titleFontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '2px';
    }
    let maxLineW = 0;
    for (let idx = 0; idx < data.titleLines.length; idx++) {
      const wLine = ctx.measureText(data.titleLines[idx]).width;
      if (wLine > maxLineW) maxLineW = wLine;
    }

    // Contrast-aware editorial headline treatment:
    // - 'right' -> sharp inverted accent highlight strip (bold black uppercase on solid yellow/purple)
    // - 'wrong' -> crisp white uppercase + animated horizontal strike-through bar
    // - default -> glowing editorial accent uppercase + animated left-to-right underline bar
    const isRightTone = data.contrastTone === 'right';
    const isWrongTone = data.contrastTone === 'wrong';
    const totalH = data.titleLines.length * data.titleLineHeight;
    if (isRightTone && maxLineW > 10) {
      const padX = data.isVertical ? 28 : 34;
      const padY = data.isVertical ? 14 : 16;
      ctx.save();
      ctx.shadowColor = hexToRgba(stageAccent, 0.32);
      ctx.shadowBlur = 24;
      ctx.fillStyle = stageAccent;
      ctx.fillRect(-maxLineW / 2 - padX, -totalH / 2 - padY, maxLineW + padX * 2, totalH + padY * 2);
      ctx.restore();
      ctx.fillStyle = STAGE_BG_COLOR;
    } else {
      ctx.fillStyle = isWrongTone ? stageSecondary : stageAccent;
      ctx.shadowColor = isWrongTone ? 'rgba(255, 255, 255, 0.25)' : hexToRgba(stageAccent, 0.30);
      ctx.shadowBlur = 18;
    }

    for (let idx = 0; idx < data.titleLines.length; idx++) {
      const yOffset = (idx - (data.titleLines.length - 1) / 2) * data.titleLineHeight;
      ctx.fillText(data.titleLines[idx], 0, yOffset);
    }
    ctx.shadowBlur = 0;

    if (!isRightTone && maxLineW > 10) {
      const isFirst = data.beatIndex === 0;
      const barP = isFirst ? 1 : Math.max(0, Math.min(1, (data.localFrame - 4) / 14));
      if (barP > 0.02) {
        if (isWrongTone) {
          // Animated crisp horizontal strike-through slicing straight across rejected concept
          const sx0 = -maxLineW / 2 - 14;
          const sw = (maxLineW + 28) * barP;
          ctx.fillStyle = stageAccent;
          ctx.fillRect(sx0, -3, sw, 6);
        } else {
          // Signature animated yellow underline gliding smoothly beneath headline
          const ux0 = -Math.min(maxLineW * 0.5, width * 0.36);
          const uw = Math.min(maxLineW, width * 0.72) * barP;
          ctx.fillStyle = stageAccent;
          ctx.fillRect(ux0, totalH / 2 + 8, uw, 5);
        }
      }
    }
    ctx.restore();
  }

  if (!opts?.silentMode && data.onScreenText) {
    const ostText = data.onScreenText.trim();
    const maxChars = data.isVertical ? 24 : 38;
    const words = ostText.split(/\s+/).filter(Boolean);
    const ostLines: string[] = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if (`${cur} ${w}`.length <= maxChars) cur = `${cur} ${w}`;
      else {
        ostLines.push(cur);
        cur = w;
      }
    }
    if (cur) ostLines.push(cur);
    const displayLines = ostLines.slice(0, 3);
    if (displayLines.length > 0) {
      const enterT = Math.min(1, Math.max(0.2, data.localFrame / 10));
      const fontSize = data.isVertical ? 46 : 42;
      const lineH = Math.round(fontSize * 1.24);
      const padX = data.isVertical ? 36 : 42;
      const padY = data.isVertical ? 24 : 20;
      ctx.save();
      ctx.globalAlpha = enterT;
      ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let maxW = 0;
      for (const ln of displayLines) {
        maxW = Math.max(maxW, ctx.measureText(ln).width);
      }
      const boxW = Math.min(width - (data.isVertical ? 96 : 160), maxW + padX * 2);
      const boxH = displayLines.length * lineH + padY * 2;
      const centerY = data.isVertical ? 365 : 195;
      const x0 = (width - boxW) / 2;
      const y0 = centerY - boxH / 2;
      ctx.fillStyle = 'rgba(4, 4, 6, 0.86)';
      drawRoundedRectPath(ctx, x0, y0, boxW, boxH, 16);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(stageAccent, 0.55);
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = stageSecondary;
      const textStartY = y0 + padY + lineH * 0.5;
      displayLines.forEach((ln, idx) => {
        ctx.fillText(ln, width / 2, textStartY + idx * lineH, boxW - padX * 1.2);
      });
      const barW = Math.min(boxW - padX * 1.5, boxW * 0.72) * Math.min(1, Math.max(0.35, data.localFrame / 16));
      ctx.fillStyle = stageAccent;
      ctx.fillRect((width - barW) / 2, y0 + boxH - 8, barW, 4);
      ctx.restore();
    }
  }

  drawContrastBadge(ctx, data.contrastTone, width, data.isVertical, stageSecondary, stageAccent);

  const beats = timeline.items.map((it) => it.beat);
  const beatStarts = timeline.items.map((it) => it.startFrame / 30);
  const beatDurs = timeline.items.map((it) => it.durationFrames / 30);
  const currentSec = typeof opts?.exactSec === 'number' ? opts.exactSec : frame / 30;
  const negCues = computeNegationCrossPlan(beats, beatStarts, beatDurs, opts?.whisperWords);
  const negState = evaluateNegationCrossState(negCues, currentSec);
  drawNegationCross(ctx, negState, width, height, data.isVertical, stageAccent);

  // Heavy oppressive horror-film vignette wrapping the edges tightly on 'horror' beats
  if (data.lighting === 'horror') {
    const hv = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      Math.min(width, height) * 0.24,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    );
    hv.addColorStop(0, 'rgba(0, 0, 0, 0)');
    hv.addColorStop(0.62, 'rgba(0, 0, 0, 0.34)');
    hv.addColorStop(1, 'rgba(0, 0, 0, 0.84)');
    ctx.fillStyle = hv;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle restrained red/amber warning accent edge framing on final check beat
  if (data.warningAccent) {
    const pulse = 0.85 + 0.15 * Math.sin(data.localFrame * 0.2);
    const wg = ctx.createRadialGradient(
      width * 0.5,
      height * 0.46,
      Math.min(width, height) * 0.26,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.74,
    );
    wg.addColorStop(0, 'rgba(0, 0, 0, 0)');
    wg.addColorStop(0.68, `rgba(232, 90, 58, ${(0.07 * pulse).toFixed(3)})`);
    wg.addColorStop(1, `rgba(255, 165, 52, ${(0.14 * pulse).toFixed(3)})`);
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.drawImage(overlayCanvas, 0, 0);

  // Synced cinematic FX overlays (phone notification ripple, thinking vignette focus, golden bloom, 0.30s smooth dip-to-black on finger snap)
  if (fxState.phonePulseProgress > 0) {
    const px = data.scenicProp?.kind === 'phone_glow' ? (data.scenicProp.targetX ?? width * 0.5) : width * 0.5;
    const py = data.scenicProp?.kind === 'phone_glow' ? (data.scenicProp.targetY ?? height * 0.34) : height * 0.36;
    const p = fxState.phonePulseProgress;
    const radius = (data.isVertical ? 90 : 72) + p * (data.isVertical ? 280 : 220);
    const alpha = (1 - p) * 0.58;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 200, 96, ${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(2, (1 - p) * 8);
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 165, 52, ${(alpha * 0.45).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.5, (1 - p) * 4);
    ctx.beginPath();
    ctx.arc(px, py, radius * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (fxState.vignetteStrength > 0.01) {
    const fv = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      Math.min(width, height) * (0.38 - fxState.vignetteStrength * 0.16),
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    );
    fv.addColorStop(0, 'rgba(0, 0, 0, 0)');
    fv.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.34, fxState.vignetteStrength * 1.10).toFixed(3)})`);
    ctx.fillStyle = fv;
    ctx.fillRect(0, 0, width, height);
  }

  if (fxState.bloomAlpha > 0.008) {
    const bl = ctx.createRadialGradient(
      width * 0.5,
      height * 0.46,
      Math.min(width, height) * 0.06,
      width * 0.5,
      height * 0.46,
      Math.max(width, height) * 0.62,
    );
    bl.addColorStop(0, `rgba(255, 200, 96, ${fxState.bloomAlpha.toFixed(3)})`);
    bl.addColorStop(0.55, `rgba(255, 165, 52, ${(fxState.bloomAlpha * 0.42).toFixed(3)})`);
    bl.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bl;
    ctx.fillRect(0, 0, width, height);
  }

  if (fxState.blackoutAlpha > 0.005) {
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, fxState.blackoutAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}
