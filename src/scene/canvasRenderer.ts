import {
  computeStageFrame,
  GRAIN_DOTS,
  STAGE_ACCENT,
  STAGE_BG_COLOR,
} from './stageLayout';
import { SceneTimeline } from './timeline';
import { VideoFormat } from './types';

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

  // 1. Achtergrond + warme ondergloed + vloerlijn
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

  // 2. Korrel + vignet overlay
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

function drawRoundedRectPath(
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

export function renderStageToCanvas(
  ctx: CanvasRenderingContext2D,
  format: VideoFormat,
  timeline: SceneTimeline,
  frame: number,
): void {
  const data = computeStageFrame(format, timeline, frame);
  const { width, height, floorY } = data;
  const { bgCanvas, overlayCanvas } = getStaticCanvasLayers(width, height, floorY);

  // 1. Statische achtergrond + warme vloergloed
  ctx.drawImage(bgCanvas, 0, 0);

  // 2. Witte vlakke pictogrammen
  const figCanvas = getFigureTempCanvas();
  const figCtx = figCanvas.getContext('2d')!;
  const figOriginX = 240;
  const figOriginY = 440;

  for (const fp of data.figures) {
    const { geo } = fp;
    const torsoRot = ((geo.torsoRotate ?? 0) * Math.PI) / 180;
    const torsoDx = geo.torsoDx ?? 0;
    const torsoDy = geo.torsoDy ?? 0;
    const headDx = geo.headDx ?? 0;
    const headDy = geo.headDy ?? 0;
    const headRot = ((geo.headRotate ?? 0) * Math.PI) / 180;
    const eyeOff = geo.eyeOffsetX !== undefined ? geo.eyeOffsetX : fp.partnerBiasX;

    // Teken poppetje in klein scherp offscreen-canvas zodat cutout-lijnen schoon blijven vóór glow-blit
    figCtx.clearRect(0, 0, figCanvas.width, figCanvas.height);
    figCtx.save();
    figCtx.translate(figOriginX, figOriginY);

    // Benen
    figCtx.strokeStyle = '#FFFFFF';
    figCtx.lineWidth = 24;
    figCtx.lineCap = 'round';
    figCtx.beginPath();
    figCtx.moveTo(geo.leftLeg[0], geo.leftLeg[1]);
    figCtx.lineTo(geo.leftLeg[2], geo.leftLeg[3]);
    figCtx.moveTo(geo.rightLeg[0], geo.rightLeg[1]);
    figCtx.lineTo(geo.rightLeg[2], geo.rightLeg[3]);
    figCtx.stroke();

    // Romp & armen rond heuppunt (0, -112)
    figCtx.translate(torsoDx, torsoDy);
    figCtx.translate(0, -112);
    figCtx.rotate(torsoRot);
    figCtx.translate(0, 112);

    figCtx.fillStyle = '#FFFFFF';
    drawRoundedRectPath(figCtx, -30, -212, 60, 110, 28);
    figCtx.fill();

    figCtx.lineJoin = 'round';
    figCtx.lineCap = 'round';

    if (geo.outlineLeftArm) {
      figCtx.strokeStyle = STAGE_BG_COLOR;
      figCtx.lineWidth = 25;
      figCtx.beginPath();
      figCtx.moveTo(geo.leftArm[0], geo.leftArm[1]);
      figCtx.lineTo(geo.leftArm[2], geo.leftArm[3]);
      figCtx.lineTo(geo.leftArm[4], geo.leftArm[5]);
      figCtx.stroke();
    }
    figCtx.strokeStyle = '#FFFFFF';
    figCtx.lineWidth = 21;
    figCtx.beginPath();
    figCtx.moveTo(geo.leftArm[0], geo.leftArm[1]);
    figCtx.lineTo(geo.leftArm[2], geo.leftArm[3]);
    figCtx.lineTo(geo.leftArm[4], geo.leftArm[5]);
    figCtx.stroke();

    if (geo.outlineRightArm) {
      figCtx.strokeStyle = STAGE_BG_COLOR;
      figCtx.lineWidth = 25;
      figCtx.beginPath();
      figCtx.moveTo(geo.rightArm[0], geo.rightArm[1]);
      figCtx.lineTo(geo.rightArm[2], geo.rightArm[3]);
      figCtx.lineTo(geo.rightArm[4], geo.rightArm[5]);
      figCtx.stroke();
    }
    figCtx.strokeStyle = '#FFFFFF';
    figCtx.lineWidth = 21;
    figCtx.beginPath();
    figCtx.moveTo(geo.rightArm[0], geo.rightArm[1]);
    figCtx.lineTo(geo.rightArm[2], geo.rightArm[3]);
    figCtx.lineTo(geo.rightArm[4], geo.rightArm[5]);
    figCtx.stroke();

    // Hoofd + donkere oogstippen
    figCtx.translate(headDx, headDy);
    figCtx.translate(0, -254);
    figCtx.rotate(headRot);
    figCtx.translate(0, 254);

    figCtx.fillStyle = '#FFFFFF';
    figCtx.beginPath();
    figCtx.arc(0, -262, 37, 0, Math.PI * 2);
    figCtx.fill();

    figCtx.fillStyle = STAGE_BG_COLOR;
    figCtx.beginPath();
    figCtx.arc(-11 + eyeOff, -262, 4.5, 0, Math.PI * 2);
    figCtx.arc(11 + eyeOff, -262, 4.5, 0, Math.PI * 2);
    figCtx.fill();

    figCtx.restore();

    // Blit figuur naar hoofdcanvas met subtiele grondreflectie en zachte witte gloed
    ctx.save();
    ctx.globalAlpha = fp.opacity;
    ctx.translate(fp.x + fp.slideOffset, fp.y);
    ctx.scale(fp.scale, fp.scale);

    ctx.save();
    ctx.globalAlpha = fp.opacity * 0.07;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(0, 2, 58, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.shadowColor = 'rgba(255, 255, 255, 0.28)';
    ctx.shadowBlur = 14;
    ctx.drawImage(figCanvas, -figOriginX, -figOriginY);
    ctx.restore();
  }

  // 3. Gele pijl (#F4E34A)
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

  // 4. Grote zware gele titel (#F4E34A)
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

  // 5. Statische korrel + vignet overlay
  ctx.drawImage(overlayCanvas, 0, 0);
}
