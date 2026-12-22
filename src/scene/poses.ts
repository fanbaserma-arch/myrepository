import { ALLOWED_POSES, PoseName } from './types';

export function sanitizePose(pose: unknown): PoseName {
  if (typeof pose === 'string' && (ALLOWED_POSES as readonly string[]).includes(pose)) {
    return pose as PoseName;
  }
  return 'idle';
}

export interface PoseGeometry {
  torsoRotate?: number;
  torsoDx?: number;
  torsoDy?: number;
  headDx?: number;
  headDy?: number;
  headRotate?: number;
  eyeOffsetX?: number;
  leftLeg: [number, number, number, number];
  rightLeg: [number, number, number, number];
  leftArm: [number, number, number, number, number, number];
  rightArm: [number, number, number, number, number, number];
  outlineLeftArm?: boolean;
  outlineRightArm?: boolean;
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function easeOut(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpLeg(
  a: [number, number, number, number],
  b: [number, number, number, number],
  t: number,
): [number, number, number, number] {
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
    lerp(a[3], b[3], t),
  ];
}

function lerpArm(
  a: [number, number, number, number, number, number],
  b: [number, number, number, number, number, number],
  t: number,
): [number, number, number, number, number, number] {
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
    lerp(a[3], b[3], t),
    lerp(a[4], b[4], t),
    lerp(a[5], b[5], t),
  ];
}

const NEUTRAL_LEFT_LEG: [number, number, number, number] = [-17, -112, -23, -12];
const NEUTRAL_RIGHT_LEG: [number, number, number, number] = [17, -112, 23, -12];
const NEUTRAL_LEFT_ARM: [number, number, number, number, number, number] = [-30, -194, -42, -150, -34, -108];
const NEUTRAL_RIGHT_ARM: [number, number, number, number, number, number] = [30, -194, 42, -150, 34, -108];

/**
 * Alle 8 vaste poses delen exact dezelfde hoofdstraal, romp en lijndikte.
 * Ankerpunt (0, 0) = vloer tussen de voeten; romp roteert rond de heup (0, -112) zodat benen altijd naadloos aansluiten.
 */
export function getPoseGeometry(poseInput: PoseName, beatFrame: number): PoseGeometry {
  const pose = sanitizePose(poseInput);
  const breath = Math.sin(beatFrame * 0.11) * 2.0;
  const headBreath = Math.sin(beatFrame * 0.11 - 0.5) * 1.4;
  const actionT = easeOut((beatFrame - 3) / 13);

  switch (pose) {
    case 'arms_crossed': {
      const crossed = actionT > 0.35;
      return {
        torsoDy: breath * 0.7,
        headDy: headBreath * 0.6,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -48, -152, 24, -148], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 48, -152, -24, -154], actionT),
        outlineLeftArm: crossed,
        outlineRightArm: crossed,
      };
    }
    case 'point': {
      const pulse = beatFrame > 16 ? Math.sin((beatFrame - 16) * 0.22) * 3 : 0;
      return {
        torsoRotate: lerp(0, 5, actionT),
        torsoDy: breath * 0.7,
        headDy: headBreath,
        eyeOffsetX: lerp(0, 6, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -28, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 26, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -194, -46, -150, -34, -108], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -194, 78, -200 + pulse * 0.3, 132, -205 + pulse], actionT),
      };
    }
    case 'step_back': {
      return {
        torsoRotate: lerp(0, -10, actionT),
        torsoDy: breath * 0.7,
        headDy: headBreath,
        eyeOffsetX: lerp(0, -4, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -38, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 36, -24], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -60, -154, -28, -138], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 58, -162, 26, -150], actionT),
        outlineLeftArm: actionT > 0.35,
        outlineRightArm: actionT > 0.35,
      };
    }
    case 'lean_in': {
      return {
        torsoRotate: lerp(0, 11, actionT),
        torsoDy: breath * 0.7,
        headDx: lerp(0, 5, actionT),
        headDy: headBreath,
        eyeOffsetX: lerp(0, 6, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -28, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 30, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -14, -148, 18, -134], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 56, -154, 72, -140], actionT),
        outlineLeftArm: actionT > 0.3,
      };
    }
    case 'walk_away': {
      const cycle = beatFrame * 0.24;
      const stride = Math.sin(cycle);
      const bounce = -Math.abs(Math.cos(cycle)) * 4;
      return {
        torsoRotate: 6,
        torsoDy: bounce,
        headDy: bounce * 0.4,
        eyeOffsetX: 7,
        leftLeg: [-14, -112 + bounce, -22 + stride * 26, -12 - Math.max(0, stride) * 8],
        rightLeg: [14, -112 + bounce, 22 - stride * 26, -12 - Math.max(0, -stride) * 8],
        leftArm: [-30, -194, -46 - stride * 22, -150, -48 - stride * 32, -110],
        rightArm: [30, -194, 46 + stride * 22, -150, 52 + stride * 32, -110],
        outlineLeftArm: true,
        outlineRightArm: true,
      };
    }
    case 'nod': {
      let nodWave = 0;
      if (beatFrame >= 10 && beatFrame <= 46) {
        nodWave = Math.sin(((beatFrame - 10) / 18) * Math.PI * 2) * 0.85;
      }
      return {
        torsoDy: breath * 0.8,
        headDy: Math.max(0, nodWave) * 9 + headBreath * 0.5,
        headRotate: nodWave * 8,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: NEUTRAL_LEFT_ARM,
        rightArm: NEUTRAL_RIGHT_ARM,
      };
    }
    case 'hands_up': {
      return {
        torsoDy: lerp(0, -3, actionT) + breath * 0.8,
        headDy: lerp(0, -5, actionT) + headBreath,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -25, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 25, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -194, -68, -230, -58, -284], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -194, 68, -230, 58, -284], actionT),
      };
    }
    case 'idle':
    default: {
      const sway = Math.sin(beatFrame * 0.065) * 1.4;
      return {
        torsoRotate: sway,
        torsoDy: breath,
        headDy: headBreath,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: [-30, -194, -42 - sway * 0.5, -150, -34, -108 + breath * 0.6],
        rightArm: [30, -194, 42 + sway * 0.5, -150, 34, -108 + breath * 0.6],
      };
    }
  }
}
