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

const NEUTRAL_LEFT_LEG: [number, number, number, number] = [-15, -114, -20, -11];
const NEUTRAL_RIGHT_LEG: [number, number, number, number] = [15, -114, 20, -11];
// Shoulder sockets seated squarely inside the rounded torso (x=±22, y=-196)
const NEUTRAL_LEFT_ARM: [number, number, number, number, number, number] = [-22, -196, -34, -152, -30, -108];
const NEUTRAL_RIGHT_ARM: [number, number, number, number, number, number] = [22, -196, 34, -152, 30, -108];

/**
 * Alle vaste poses delen exact dezelfde hoofdstraal, romp, nek en anatomisch kloppende botlengtes.
 * Ankerpunt (0, 0) = vloer tussen de voeten; romp roteert rond de heup (0, -114) zodat benen altijd naadloos aansluiten.
 * outlineLeftArm / outlineRightArm tekenen uitsluitend een subtiele scheidingslijn langs de onderarm/hand
 * (nooit bij de schouder, zodat de arm altijd natuurlijk uit de romp groeit).
 */
export function getPoseGeometry(poseInput: PoseName, beatFrame: number): PoseGeometry {
  const pose = sanitizePose(poseInput);
  const breath = Math.sin(beatFrame * 0.11) * 2.0;
  const headBreath = Math.sin(beatFrame * 0.11 - 0.5) * 1.3;
  const actionT = easeOut((beatFrame - 2) / 13);

  switch (pose) {
    case 'explain': {
      const talk = beatFrame > 14 ? Math.sin((beatFrame - 14) * 0.19) * 6 : 0;
      const talkL = beatFrame > 14 ? Math.cos((beatFrame - 14) * 0.15) * 3.5 : 0;
      return {
        torsoRotate: lerp(0, 3.5, actionT) + Math.sin(beatFrame * 0.08) * 1.1,
        torsoDy: breath * 0.75,
        headDy: headBreath,
        headRotate: Math.sin(beatFrame * 0.09) * 2.2,
        eyeOffsetX: lerp(0, 3, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -23, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -52, -164 + talkL * 0.35, -80, -150 + talkL], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -168 + talk * 0.35, 96, -184 + talk], actionT),
      };
    }
    case 'think': {
      const tilt = lerp(0, 6, actionT) + Math.sin(beatFrame * 0.07) * 1.0;
      return {
        torsoRotate: lerp(0, -2, actionT),
        torsoDy: breath * 0.65,
        headDy: headBreath,
        headRotate: tilt,
        eyeOffsetX: lerp(0, 4, actionT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        // Supporting left arm resting naturally across the waist
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, 14, -152], actionT),
        // Right arm gently bent with hand resting softly under the chin corner
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -198, 48, -174, 15, -218], actionT),
        outlineLeftArm: actionT > 0.3,
        outlineRightArm: actionT > 0.3,
      };
    }
    case 'arms_crossed': {
      const crossed = actionT > 0.32;
      return {
        torsoDy: breath * 0.65,
        headDy: headBreath * 0.6,
        headRotate: lerp(0, 3.5, actionT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -38, -152, 14, -148], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 38, -154, -14, -158], actionT),
        outlineLeftArm: crossed,
        outlineRightArm: crossed,
      };
    }
    case 'point': {
      const pulse = beatFrame > 15 ? Math.sin((beatFrame - 15) * 0.24) * 4.5 : 0;
      return {
        torsoRotate: lerp(0, 5, actionT),
        torsoDy: breath * 0.65,
        headDy: headBreath,
        eyeOffsetX: lerp(0, 5.5, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -26, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 25, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -42, -154, -38, -112], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 64, -192 + pulse * 0.25, 106, -202 + pulse], actionT),
      };
    }
    case 'step_back': {
      return {
        torsoRotate: lerp(0, -9.5, actionT),
        torsoDy: breath * 0.65,
        headDy: headBreath,
        headRotate: lerp(0, 4.5, actionT),
        eyeOffsetX: lerp(0, -5, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -36, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 34, -22], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -54, -176, -48, -208], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 54, -170, 66, -196], actionT),
      };
    }
    case 'lean_in': {
      return {
        torsoRotate: lerp(0, 10, actionT),
        torsoDy: breath * 0.65,
        headDx: lerp(0, 5, actionT),
        headDy: headBreath,
        eyeOffsetX: lerp(0, 5.5, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -26, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 28, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -28, -154, 12, -142], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 48, -158, 76, -146], actionT),
        outlineLeftArm: actionT > 0.3,
      };
    }
    case 'walk_away': {
      const cycle = beatFrame * 0.25;
      const stride = Math.sin(cycle);
      const bounce = -Math.abs(Math.cos(cycle)) * 4.0;
      return {
        torsoRotate: 5.5,
        torsoDy: bounce,
        headDy: bounce * 0.4,
        eyeOffsetX: 6.5,
        leftLeg: [-13, -114 + bounce, -19 + stride * 24, -11 - Math.max(0, stride) * 8],
        rightLeg: [13, -114 + bounce, 19 - stride * 24, -11 - Math.max(0, -stride) * 8],
        leftArm: [-22, -196, -36 - stride * 18, -154, -40 - stride * 26, -112],
        rightArm: [22, -196, 36 + stride * 18, -154, 42 + stride * 26, -112],
      };
    }
    case 'nod': {
      let nodWave = 0;
      if (beatFrame >= 8 && beatFrame <= 56) {
        nodWave = Math.sin(((beatFrame - 8) / 16) * Math.PI * 2) * 0.85;
      }
      return {
        torsoDy: breath * 0.75,
        headDy: Math.max(0, nodWave) * 9 + headBreath * 0.5,
        headRotate: nodWave * 8.5,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: NEUTRAL_LEFT_ARM,
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 44, -158, 62, -138], actionT),
      };
    }
    case 'hands_up': {
      const energy = beatFrame > 14 ? Math.sin((beatFrame - 14) * 0.2) * 4 : 0;
      return {
        torsoDy: lerp(0, -3.5, actionT) + breath * 0.7,
        headDy: lerp(0, -5, actionT) + headBreath,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -24, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -58, -220, -56, -264 + energy], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 58, -220, 56, -264 + energy], actionT),
      };
    }
    case 'idle':
    default: {
      const sway = Math.sin(beatFrame * 0.08) * 1.8;
      return {
        torsoRotate: sway,
        torsoDy: breath,
        headDy: headBreath,
        headRotate: Math.cos(beatFrame * 0.06) * 1.8,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: [-22, -196, -35 - sway * 0.5, -152, -31, -108 + breath * 0.8],
        rightArm: [22, -196, 35 + sway * 0.5, -152, 31, -108 + breath * 0.8],
      };
    }
  }
}
