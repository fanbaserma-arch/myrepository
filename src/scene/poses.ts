import { ALLOWED_EMOTIONS, ALLOWED_POSES, BeatEmotion, PoseName } from './types';

export function sanitizePose(pose: unknown): PoseName {
  if (typeof pose === 'string' && (ALLOWED_POSES as readonly string[]).includes(pose)) {
    return pose as PoseName;
  }
  return 'idle';
}

export function sanitizeEmotion(emotion: unknown): BeatEmotion | undefined {
  if (typeof emotion === 'string' && (ALLOWED_EMOTIONS as readonly string[]).includes(emotion)) {
    return emotion as BeatEmotion;
  }
  return undefined;
}

export function defaultEmotionForPose(pose: PoseName): BeatEmotion {
  switch (pose) {
    case 'point':
    case 'explain':
      return 'confident';
    case 'think':
    case 'lean_in':
      return 'curious';
    case 'step_back':
    case 'arms_crossed':
    case 'walk_away':
      return 'tense';
    case 'hands_up':
      return 'shocked';
    case 'nod':
      return 'happy';
    default:
      return 'neutral';
  }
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
 * Alle vaste poses delen exact dezelfde hoofdstraal, romp en lijndikte.
 * Ankerpunt (0, 0) = vloer tussen de voeten; romp roteert rond de heup (0, -112) zodat benen altijd naadloos aansluiten.
 */
export function getPoseGeometry(poseInput: PoseName, beatFrame: number): PoseGeometry {
  const pose = sanitizePose(poseInput);
  const breath = Math.sin(beatFrame * 0.11) * 2.2;
  const headBreath = Math.sin(beatFrame * 0.11 - 0.5) * 1.5;
  const actionT = easeOut((beatFrame - 2) / 13);

  switch (pose) {
    case 'explain': {
      const talk = beatFrame > 14 ? Math.sin((beatFrame - 14) * 0.19) * 7 : 0;
      const talkL = beatFrame > 14 ? Math.cos((beatFrame - 14) * 0.15) * 4 : 0;
      return {
        torsoRotate: lerp(0, 4, actionT) + Math.sin(beatFrame * 0.08) * 1.2,
        torsoDy: breath * 0.8,
        headDy: headBreath,
        headRotate: Math.sin(beatFrame * 0.09) * 2.5,
        eyeOffsetX: lerp(0, 3, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -26, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 26, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -64, -162 + talkL * 0.4, -84, -142 + talkL], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 68, -166 + talk * 0.4, 114, -184 + talk], actionT),
      };
    }
    case 'think': {
      const tilt = lerp(0, -8, actionT) + Math.sin(beatFrame * 0.07) * 1.2;
      return {
        torsoRotate: lerp(0, -3, actionT),
        torsoDy: breath * 0.7,
        headDy: headBreath,
        headRotate: tilt,
        eyeOffsetX: lerp(0, 4, actionT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -52, -150, -18, -228], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 36, -152, -8, -146], actionT),
        outlineLeftArm: actionT > 0.3,
        outlineRightArm: actionT > 0.35,
      };
    }
    case 'arms_crossed': {
      const crossed = actionT > 0.35;
      return {
        torsoDy: breath * 0.7,
        headDy: headBreath * 0.6,
        headRotate: lerp(0, 4, actionT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -48, -152, 24, -148], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 48, -152, -24, -154], actionT),
        outlineLeftArm: crossed,
        outlineRightArm: crossed,
      };
    }
    case 'point': {
      const pulse = beatFrame > 15 ? Math.sin((beatFrame - 15) * 0.24) * 5 : 0;
      return {
        torsoRotate: lerp(0, 6, actionT),
        torsoDy: breath * 0.7,
        headDy: headBreath,
        eyeOffsetX: lerp(0, 6, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -30, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 28, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -194, -48, -150, -36, -108], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -194, 80, -200 + pulse * 0.3, 134, -206 + pulse], actionT),
      };
    }
    case 'step_back': {
      return {
        torsoRotate: lerp(0, -11, actionT),
        torsoDy: breath * 0.7,
        headDy: headBreath,
        headRotate: lerp(0, 5, actionT),
        eyeOffsetX: lerp(0, -5, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -40, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 38, -24], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -62, -162, -26, -154], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 62, -168, 28, -162], actionT),
        outlineLeftArm: actionT > 0.35,
        outlineRightArm: actionT > 0.35,
      };
    }
    case 'lean_in': {
      return {
        torsoRotate: lerp(0, 12, actionT),
        torsoDy: breath * 0.7,
        headDx: lerp(0, 6, actionT),
        headDy: headBreath,
        eyeOffsetX: lerp(0, 6, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -29, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 31, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -192, -12, -148, 20, -134], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 58, -156, 76, -144], actionT),
        outlineLeftArm: actionT > 0.3,
      };
    }
    case 'walk_away': {
      const cycle = beatFrame * 0.25;
      const stride = Math.sin(cycle);
      const bounce = -Math.abs(Math.cos(cycle)) * 4.5;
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
      if (beatFrame >= 8 && beatFrame <= 56) {
        nodWave = Math.sin(((beatFrame - 8) / 16) * Math.PI * 2) * 0.9;
      }
      return {
        torsoDy: breath * 0.8,
        headDy: Math.max(0, nodWave) * 10 + headBreath * 0.5,
        headRotate: nodWave * 9,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: NEUTRAL_LEFT_ARM,
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -192, 52, -162, 64, -142], actionT),
      };
    }
    case 'hands_up': {
      const energy = beatFrame > 14 ? Math.sin((beatFrame - 14) * 0.2) * 4 : 0;
      return {
        torsoDy: lerp(0, -4, actionT) + breath * 0.8,
        headDy: lerp(0, -6, actionT) + headBreath,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-17, -112, -27, -12], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [17, -112, 27, -12], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-30, -194, -72, -234, -64, -290 + energy], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [30, -194, 72, -234, 64, -290 + energy], actionT),
      };
    }
    case 'idle':
    default: {
      const sway = Math.sin(beatFrame * 0.08) * 2.0;
      return {
        torsoRotate: sway,
        torsoDy: breath,
        headDy: headBreath,
        headRotate: Math.cos(beatFrame * 0.06) * 2.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: [-30, -194, -44 - sway * 0.6, -150, -36, -108 + breath * 0.9],
        rightArm: [30, -194, 44 + sway * 0.6, -150, 36, -108 + breath * 0.9],
      };
    }
  }
}
