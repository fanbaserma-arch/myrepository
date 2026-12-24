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
    case 'talk':
    case 'shield_pose':
    case 'walk_toward':
      return 'confident';
    case 'think':
    case 'lean_in':
    case 'listen':
    case 'shrug':
      return 'curious';
    case 'step_back':
    case 'arms_crossed':
    case 'walk_away':
    case 'argue':
    case 'punch':
    case 'facepalm':
      return 'tense';
    case 'hands_up':
      return 'shocked';
    case 'nod':
    case 'wave':
    case 'celebrate':
    case 'hug':
    case 'kiss':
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
  /** Optional closed eyes for tender moments (hug / kiss) */
  eyesClosed?: boolean;
  /** Force talking mouth animation when character is actively speaking/arguing */
  forceTalking?: boolean;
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
 * Alle 22 poses delen exact dezelfde hoofdstraal, romp, nek en anatomisch kloppende botlengtes.
 * De lokale richting +X is "vooruit" (naar de gesprekspartner); stageLayout spiegelt rechts-staande
 * figuren automatisch wanneer zij een interactie-pose uitvoeren zodat iedereen elkaar aankijkt.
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
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, 14, -152], actionT),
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
        torsoRotate: -5.5,
        torsoDy: bounce,
        headDy: bounce * 0.4,
        eyeOffsetX: -6.5,
        leftLeg: [-13, -114 + bounce, -19 + stride * 24, -11 - Math.max(0, stride) * 8],
        rightLeg: [13, -114 + bounce, 19 - stride * 24, -11 - Math.max(0, -stride) * 8],
        leftArm: [-22, -196, -36 - stride * 18, -154, -40 - stride * 26, -112],
        rightArm: [22, -196, 36 + stride * 18, -154, 42 + stride * 26, -112],
      };
    }
    case 'walk_toward': {
      const cycle = beatFrame * 0.26;
      const stride = Math.sin(cycle);
      const bounce = -Math.abs(Math.cos(cycle)) * 4.5;
      return {
        torsoRotate: 6.5,
        torsoDy: bounce,
        headDy: bounce * 0.4,
        eyeOffsetX: 6.0,
        leftLeg: [-13, -114 + bounce, -17 + stride * 26, -11 - Math.max(0, stride) * 9],
        rightLeg: [13, -114 + bounce, 17 - stride * 26, -11 - Math.max(0, -stride) * 9],
        leftArm: [-22, -196, -38 - stride * 18, -154, -42 - stride * 28, -114],
        rightArm: [22, -196, 38 + stride * 18, -154, 46 + stride * 28, -118],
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
    case 'talk': {
      const g1 = Math.sin(beatFrame * 0.28) * 9;
      const g2 = Math.cos(beatFrame * 0.22) * 6;
      return {
        torsoRotate: lerp(0, 4.5, actionT) + Math.sin(beatFrame * 0.12) * 1.4,
        torsoDy: breath * 0.8,
        headDy: headBreath + Math.sin(beatFrame * 0.25) * 1.6,
        headRotate: Math.sin(beatFrame * 0.16) * 2.8,
        eyeOffsetX: lerp(0, 5, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -24, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -42, -158 + g2 * 0.4, -28, -144 + g2], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -166 + g1 * 0.35, 86, -186 + g1], actionT),
        forceTalking: true,
      };
    }
    case 'listen': {
      const nodSubtle = Math.sin(beatFrame * 0.13) * 3.0;
      return {
        torsoRotate: lerp(0, 3.0, actionT),
        torsoDy: breath * 0.65,
        headDx: lerp(0, 2.5, actionT),
        headDy: headBreath + Math.max(0, nodSubtle * 0.6),
        headRotate: lerp(0, 5.0, actionT) + nodSubtle,
        eyeOffsetX: lerp(0, 5.0, actionT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, 8, -146], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 46, -172, 28, -220], actionT),
        outlineLeftArm: actionT > 0.32,
      };
    }
    case 'wave': {
      const waveOsc = Math.sin(beatFrame * 0.38) * 14;
      return {
        torsoRotate: lerp(0, 3.0, actionT),
        torsoDy: breath * 0.8,
        headDy: headBreath,
        headRotate: Math.sin(beatFrame * 0.18) * 3.0,
        eyeOffsetX: lerp(0, 3.0, actionT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -42, -154, -38, -112], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 62, -206, 64 + waveOsc, -258 + Math.abs(waveOsc) * 0.25], actionT),
      };
    }
    case 'shrug': {
      const shrugLift = lerp(0, -6.5, actionT);
      return {
        torsoDy: breath * 0.6 + shrugLift * 0.4,
        headDy: headBreath + shrugLift * 0.2,
        headRotate: lerp(0, -5.0, actionT) + Math.sin(beatFrame * 0.1) * 1.5,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -56, -172 + shrugLift, -78, -192 + shrugLift], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -172 + shrugLift, 78, -192 + shrugLift], actionT),
      };
    }
    case 'facepalm': {
      const sigh = Math.sin(beatFrame * 0.11) * 2.5;
      return {
        torsoRotate: lerp(0, -3.5, actionT),
        torsoDy: breath * 0.5 + 3.0 * actionT,
        headDx: lerp(0, 4.0, actionT),
        headDy: lerp(0, 8.0, actionT) + sigh * 0.5,
        headRotate: lerp(0, 12.0, actionT),
        eyeOffsetX: 2.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -38, -152, -32, -112], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -214, 18, -254], actionT),
        outlineRightArm: actionT > 0.35,
        eyesClosed: actionT > 0.55,
      };
    }
    case 'celebrate': {
      const jump = Math.abs(Math.sin(beatFrame * 0.26)) * -10.0 * actionT;
      const sway = Math.sin(beatFrame * 0.26) * 5.0 * actionT;
      return {
        torsoRotate: sway,
        torsoDy: jump,
        headDy: jump * 0.35,
        headRotate: -sway * 0.6,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -30, -14], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 30, -14], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -66, -226, -72 + sway * 0.4, -276], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 66, -226, 72 + sway * 0.4, -276], actionT),
      };
    }
    case 'shield_pose': {
      return {
        torsoRotate: lerp(0, -4.0, actionT),
        torsoDy: breath * 0.5,
        headDy: headBreath,
        eyeOffsetX: lerp(0, 5.0, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -28, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 28, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, 8, -144], actionT),
        // Raised stop/boundary palm in front
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -182, 72, -214], actionT),
        outlineLeftArm: actionT > 0.35,
      };
    }
    case 'argue': {
      const shake = Math.sin(beatFrame * 0.48) * 11;
      const lean = 8.5 + Math.sin(beatFrame * 0.24) * 3.5;
      return {
        torsoRotate: lerp(0, lean, actionT),
        torsoDy: breath * 0.5 - Math.abs(Math.sin(beatFrame * 0.36)) * 2.5,
        headDx: lerp(0, 4.0, actionT),
        headDy: Math.sin(beatFrame * 0.42) * 2.2,
        headRotate: Math.sin(beatFrame * 0.32) * 4.0,
        eyeOffsetX: lerp(0, 6.0, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -30, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 30, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -48, -168, -68 + shake * 0.4, -196 - shake * 0.5], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 62, -182, 98 + shake * 0.45, -204 + shake], actionT),
        forceTalking: true,
      };
    }
    case 'punch': {
      // Controlled cinematic sequence: wind-up (0..10), crisp jab (10..17), hold & reset (17..45 loop)
      const phase = beatFrame % 42;
      let jabT = 0;
      let recoil = 0;
      if (phase < 10) {
        recoil = easeOut(phase / 10);
      } else if (phase < 16) {
        jabT = easeOut((phase - 10) / 6);
        recoil = 1 - jabT;
      } else if (phase < 24) {
        jabT = 1;
      } else {
        jabT = 1 - easeOut((phase - 24) / 18);
      }
      const fwd = jabT * 24 - recoil * 10;
      return {
        torsoRotate: lerp(0, 12.5, jabT) - recoil * 7.5,
        torsoDx: fwd * 0.45,
        torsoDy: 2.0,
        headDx: fwd * 0.3,
        headDy: 1.5,
        eyeOffsetX: 6.5,
        leftLeg: [-15, -114, -34, -11],
        rightLeg: [15, -114, 34, -11],
        // Defensive guard arm tucked near chin
        leftArm: [-22, -196, -24, -158, 12, -202],
        // Striking arm pulls back then snaps forward cleanly
        rightArm: [
          22,
          -196,
          lerp(18, 68, jabT) - recoil * 22,
          lerp(-186, -194, jabT),
          lerp(24, 122, jabT) - recoil * 34,
          lerp(-190, -196, jabT),
        ],
        outlineLeftArm: true,
      };
    }
    case 'hug': {
      const sway = Math.sin(beatFrame * 0.1) * 2.0;
      return {
        torsoRotate: lerp(0, 7.5, actionT) + sway,
        torsoDy: breath * 0.65,
        headDx: lerp(0, 5.0, actionT),
        headDy: lerp(0, 2.0, actionT) + headBreath,
        headRotate: lerp(0, 8.0, actionT) + sway * 0.7,
        eyeOffsetX: 5.0,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -22, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], actionT),
        // Both arms reach warmly forward around the partner
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, 10, -172, 54, -168], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -182, 80, -188], actionT),
        outlineLeftArm: actionT > 0.35,
        eyesClosed: actionT > 0.45,
      };
    }
    case 'kiss': {
      const leanT = easeOut((beatFrame - 4) / 16);
      const breathSmall = Math.sin(beatFrame * 0.09) * 1.2;
      return {
        torsoRotate: lerp(0, 9.5, leanT),
        torsoDy: breathSmall,
        headDx: lerp(0, 8.0, leanT),
        headDy: lerp(0, 3.0, leanT) + breathSmall * 0.4,
        headRotate: lerp(0, 9.0, leanT),
        eyeOffsetX: 6.0,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -22, -11], leanT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], leanT),
        // Gentle tender hand reaching up toward partner's shoulder/cheek
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, -26, -112], leanT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 52, -184, 68, -214], leanT),
        eyesClosed: leanT > 0.4,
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

/**
 * True when a pose has an intrinsic forward direction (+X = toward partner), so
 * a figure placed on the right slot mirrors horizontally to face the left partner.
 */
export function poseShouldMirrorOnRight(pose: PoseName): boolean {
  return (
    pose === 'point' ||
    pose === 'lean_in' ||
    pose === 'walk_away' ||
    pose === 'walk_toward' ||
    pose === 'talk' ||
    pose === 'listen' ||
    pose === 'wave' ||
    pose === 'shield_pose' ||
    pose === 'argue' ||
    pose === 'punch' ||
    pose === 'hug' ||
    pose === 'kiss'
  );
}
