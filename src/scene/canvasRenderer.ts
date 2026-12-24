import { getPoseGeometry, PoseGeometry } from './poses';
import {
  computeStageFrame,
  ComputedProp,
  GRAIN_DOTS,
  STAGE_ACCENT,
  STAGE_BG_COLOR,
} from './stageLayout';
import { SceneTimeline } from './timeline';
import { BeatEmotion, PoseName, VideoFormat } from './types';

interface StaticCanvasLayers {
  bgCanvas: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
}

const staticLayerMap = new Map<string, StaticCanvasLayers>();
let sharedFigureCanvas: HTMLCanvasElement | null = null;

function getFigureTempCanvas(): HTMLCanvasElement {
  if (!sharedFigureCanvas) {
    sharedFigureCanvas = document.createElement('canvas');
    sharedFigureCanvas.width = 480;
    sharedFigureCanvas.height = 520;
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

  bgCtx.save();
  bgCtx.translate(width * 0.5, height);
  bgCtx.scale(width * 0.68, height * 0.68);
  const glowGrad = bgCtx.createRadialGradient(0, 0, 0, 0, 0, 1);
  glowGrad.addColorStop(0, 'rgba(244, 227, 74, 0.13)');
  glowGrad.addColorStop(0.46, 'rgba(217, 155, 38, 0.045)');
  glowGrad.addColorStop(1, 'rgba(7, 8, 12, 0)');
  bgCtx.fillStyle = glowGrad;
  bgCtx.fillRect(-1.5, -1.5, 3, 2);
  bgCtx.restore();

  const floorX = width * 0.1;
  const floorW = width * 0.8;
  const floorGrad = bgCtx.createLinearGradient(floorX, floorY, floorX + floorW, floorY);
  floorGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  floorGrad.addColorStop(0.2, 'rgba(255, 255, 255, 0.14)');
  floorGrad.addColorStop(0.8, 'rgba(255, 255, 255, 0.14)');
  floorGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  bgCtx.fillStyle = floorGrad;
  bgCtx.fillRect(floorX, floorY, floorW, 2);

  const overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = width;
  overlayCanvas.height = height;
  const ovCtx = overlayCanvas.getContext('2d')!;

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = 64;
  tileCanvas.height = 64;
  const tileCtx = tileCanvas.getContext('2d')!;
  for (const d of GRAIN_DOTS) {
    tileCtx.fillStyle = d.light ? 'rgba(255, 255, 255, 0.045)' : 'rgba(0, 0, 0, 0.08)';
    tileCtx.fillRect(d.x, d.y, 1.5, 1.5);
  }
  const pat = ovCtx.createPattern(tileCanvas, 'repeat');
  if (pat) {
    ovCtx.fillStyle = pat;
    ovCtx.fillRect(0, 0, width, height);
  }

  ovCtx.save();
  ovCtx.translate(width * 0.5, height * 0.5);
  ovCtx.scale(width * 0.72, height * 0.72);
  const vigGrad = ovCtx.createRadialGradient(0, 0, 0.5, 0, 0, 1);
  vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vigGrad.addColorStop(1, 'rgba(0, 0, 0, 0.74)');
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
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mx - 6, -245);
      ctx.quadraticCurveTo(mx, -240, mx + 6, -245);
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
}

export function drawCanvasProp(ctx: CanvasRenderingContext2D, prop: ComputedProp): void {
  ctx.save();
  ctx.globalAlpha = prop.opacity;
  ctx.translate(prop.x, prop.y);
  ctx.scale(prop.scale, prop.scale);

  // Zachte gele achtergrondgloed
  ctx.fillStyle = 'rgba(244, 227, 74, 0.07)';
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = STAGE_ACCENT;
  ctx.fillStyle = 'rgba(244, 227, 74, 0.08)';
  ctx.lineWidth = 5.5;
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
      ctx.fillStyle = STAGE_ACCENT;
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
      ctx.fillStyle = STAGE_ACCENT;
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
      ctx.fillStyle = 'rgba(244, 227, 74, 0.10)';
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
      ctx.fillStyle = STAGE_ACCENT;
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
      ctx.fillStyle = STAGE_ACCENT;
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
      ctx.fillStyle = 'rgba(244, 227, 74, 0.08)';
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
      ctx.fillStyle = 'rgba(244, 227, 74, 0.12)';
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
      ctx.fillStyle = 'rgba(244, 227, 74, 0.11)';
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
      ctx.fillStyle = 'rgba(244, 227, 74, 0.14)';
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
      ctx.fillStyle = STAGE_ACCENT;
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
      ctx.fillStyle = STAGE_ACCENT;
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
      ctx.fillStyle = 'rgba(244, 227, 74, 0.11)';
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
      ctx.fillStyle = STAGE_ACCENT;
      ctx.beginPath();
      ctx.arc(0, 16, 3.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'star': {
      ctx.fillStyle = 'rgba(244, 227, 74, 0.13)';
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
): void {
  const [sx, sy, ex, ey, hx, hy] = arm;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Continuous seamless white upper-arm -> elbow -> forearm -> hand
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = armWidth;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(ex, ey, hx, hy);
  ctx.stroke();

  if (outlineForearm) {
    drawForearmEdgeContours(ctx, arm, 0.42, armWidth, 2.6);
  }
}

function drawHandOnChin(
  ctx: CanvasRenderingContext2D,
  arm: [number, number, number, number, number, number],
  armWidth = 17,
): void {
  const [sx, sy, ex, ey, hx, hy] = arm;
  const steps = 12;
  const tStart = 0.52;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Repaint the forearm tip cleanly in front of the jawline (white fill, NO cross-cut!)
  ctx.strokeStyle = '#FFFFFF';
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

export interface DrawFigureOptions {
  pose: PoseName;
  geo?: PoseGeometry;
  emotion: BeatEmotion;
  x: number;
  y: number;
  scale: number;
  facing?: 1 | -1;
  eyeOff: number;
  opacity?: number;
  isTalking?: boolean;
  eyesClosed?: boolean;
  localFrame?: number;
  glowColor?: string;
  glowBlur?: number;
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
  const torsoRot = ((geo.torsoRotate ?? 0) * Math.PI) / 180;
  const torsoDx = geo.torsoDx ?? 0;
  const torsoDy = geo.torsoDy ?? 0;
  const headDx = geo.headDx ?? 0;
  const headDy = geo.headDy ?? 0;
  const headRot = ((geo.headRotate ?? 0) * Math.PI) / 180;
  const opacity = opts.opacity ?? 1;

  const figCanvas = getFigureTempCanvas();
  const figCtx = figCanvas.getContext('2d')!;
  const figOriginX = 240;
  const figOriginY = 440;

  figCtx.clearRect(0, 0, figCanvas.width, figCanvas.height);
  figCtx.save();
  figCtx.translate(figOriginX, figOriginY);

  // Legs (natural balanced thickness, resting cleanly on y=0)
  figCtx.strokeStyle = '#FFFFFF';
  figCtx.lineWidth = 21;
  figCtx.lineCap = 'round';
  figCtx.beginPath();
  figCtx.moveTo(geo.leftLeg[0], geo.leftLeg[1]);
  figCtx.lineTo(geo.leftLeg[2], geo.leftLeg[3]);
  figCtx.moveTo(geo.rightLeg[0], geo.rightLeg[1]);
  figCtx.lineTo(geo.rightLeg[2], geo.rightLeg[3]);
  figCtx.stroke();

  // Torso pivots cleanly around hips (0, -114)
  figCtx.translate(torsoDx, torsoDy);
  figCtx.translate(0, -114);
  figCtx.rotate(torsoRot);
  figCtx.translate(0, 114);

  // Slim smooth rounded neck connecting torso organically to head
  figCtx.fillStyle = '#FFFFFF';
  drawRoundedRectPath(figCtx, -9, -232, 18, 26, 9);
  figCtx.fill();

  // Rounded torso capsule
  drawRoundedRectPath(figCtx, -29, -214, 58, 106, 28);
  figCtx.fill();

  // Arms behind head (forearm-only separator keeps shoulders 100% seamless)
  const handInFront = opts.pose === 'think' || opts.pose === 'facepalm';
  drawSmoothArm(figCtx, geo.leftArm, Boolean(geo.outlineLeftArm));
  drawSmoothArm(figCtx, geo.rightArm, handInFront ? false : Boolean(geo.outlineRightArm));

  // Head
  figCtx.save();
  figCtx.translate(headDx, headDy);
  figCtx.translate(0, -254);
  figCtx.rotate(headRot);
  figCtx.translate(0, 254);

  figCtx.fillStyle = '#FFFFFF';
  figCtx.beginPath();
  figCtx.arc(0, -262, 37, 0, Math.PI * 2);
  figCtx.fill();

  drawFacialFeatures(
    figCtx,
    opts.emotion,
    opts.eyeOff,
    Boolean(opts.isTalking),
    localFrame,
    Boolean(opts.eyesClosed),
  );
  figCtx.restore();

  // In 'think' and 'facepalm' poses, draw the right hand gently resting in front of the face
  if (handInFront && geo.outlineRightArm) {
    drawHandOnChin(figCtx, geo.rightArm);
  }

  figCtx.restore();

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(opts.x, opts.y);
  ctx.scale((opts.facing ?? 1) * opts.scale, opts.scale);

  // Soft floor reflection shadow
  ctx.save();
  ctx.globalAlpha = opacity * 0.08;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(0, 2, 58, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.shadowColor = opts.glowColor ?? 'rgba(255, 255, 255, 0.28)';
  ctx.shadowBlur = opts.glowBlur ?? 14;
  ctx.drawImage(figCanvas, -figOriginX, -figOriginY);
  ctx.restore();
}

export function renderStageToCanvas(
  ctx: CanvasRenderingContext2D,
  format: VideoFormat,
  timeline: SceneTimeline,
  frame: number,
): void {
  const data = computeStageFrame(format, timeline, frame);
  const { width, height, floorY } = data;
  const { bgCanvas, overlayCanvas } = getStaticCanvasLayers(width, height, floorY);

  ctx.drawImage(bgCanvas, 0, 0);

  for (const fp of data.figures) {
    const eyeOff = fp.geo.eyeOffsetX !== undefined ? fp.geo.eyeOffsetX : fp.partnerBiasX;
    drawPictogramFigureToContext(ctx, {
      pose: fp.fig.pose,
      geo: fp.geo,
      emotion: fp.emotion,
      x: fp.x + fp.slideOffset,
      y: fp.y,
      scale: fp.scale,
      facing: fp.facing,
      eyeOff,
      opacity: fp.opacity,
      isTalking: fp.isTalking,
      eyesClosed: fp.eyesClosed,
      localFrame: data.localFrame,
    });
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
      });
    } else if (eff.kind === 'impact_ring') {
      ctx.save();
      ctx.globalAlpha = eff.opacity;
      ctx.translate(eff.x, eff.y);
      ctx.scale(eff.scale, eff.scale);
      ctx.strokeStyle = STAGE_ACCENT;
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

  if (data.bubble) {
    const b = data.bubble;
    const cx = b.left + b.width / 2;
    const cy = b.top + b.height / 2;
    ctx.save();
    ctx.globalAlpha = b.opacity;
    ctx.translate(cx, cy);
    ctx.scale(b.scale, b.scale);
    ctx.translate(-cx, -cy);

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = STAGE_ACCENT;
    ctx.lineWidth = 6;
    drawRoundedRectPath(ctx, b.left, b.top, b.width, b.height, 26);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(b.tailBaseLeft, b.top + b.height - 4);
    ctx.lineTo(b.tailTipX, b.tailTipY);
    ctx.lineTo(b.tailBaseRight, b.top + b.height - 4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(b.tailBaseLeft, b.top + b.height - 4);
    ctx.lineTo(b.tailTipX, b.tailTipY);
    ctx.lineTo(b.tailBaseRight, b.top + b.height - 4);
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(b.tailBaseLeft + 4, b.top + b.height - 3);
    ctx.lineTo(b.tailBaseRight - 4, b.top + b.height - 3);
    ctx.stroke();

    ctx.fillStyle = STAGE_BG_COLOR;
    ctx.font = `700 ${b.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const padY = (b.height - b.lines.length * b.lineHeight) / 2;
    b.lines.forEach((ln, idx) => {
      ctx.fillText(ln, cx, b.top + padY + b.lineHeight * (idx + 0.5));
    });
    ctx.restore();
  } else if (data.prop) {
    drawCanvasProp(ctx, data.prop);
  }

  if (data.arrow && data.arrow.visible) {
    const a = data.arrow;
    ctx.save();
    ctx.strokeStyle = STAGE_ACCENT;
    ctx.lineWidth = a.strokeWidth;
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
      ctx.beginPath();
      ctx.moveTo(a.hx1, a.hy1);
      ctx.lineTo(a.x2, a.y2);
      ctx.lineTo(a.hx2, a.hy2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (data.titleLines.length > 0) {
    ctx.save();
    ctx.globalAlpha = data.titleAnim.opacity;
    ctx.translate(width / 2, data.titleCenterY);
    ctx.scale(data.titleAnim.scale, data.titleAnim.scale);
    ctx.fillStyle = STAGE_ACCENT;
    ctx.font = `800 ${data.titleFontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '-1.5px';
    }
    for (let idx = 0; idx < data.titleLines.length; idx++) {
      const yOffset = (idx - (data.titleLines.length - 1) / 2) * data.titleLineHeight;
      ctx.fillText(data.titleLines[idx], 0, yOffset);
    }
    ctx.restore();
  }

  ctx.drawImage(overlayCanvas, 0, 0);
}
