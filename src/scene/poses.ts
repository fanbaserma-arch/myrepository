import { ALLOWED_EMOTIONS, ALLOWED_POSES, BeatEmotion, HandShape, PoseName } from './types';

export function sanitizePose(pose: unknown): PoseName {
  if (pose === 'nod') return 'listen';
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
    case 'salute':
    case 'open_door':
    case 'climb_stairs':
      return 'confident';
    case 'think':
    case 'lean_in':
    case 'listen':
    case 'shrug':
    case 'sit_think':
    case 'whisper':
    case 'check_watch':
      return 'curious';
    case 'step_back':
    case 'arms_crossed':
    case 'turn_away':
    case 'walk_away':
    case 'punch':
    case 'walk_and_punch':
    case 'door_slam':
    case 'facepalm':
      return 'tense';
    case 'argue':
    case 'shout':
      return 'angry';
    case 'hands_up':
    case 'fall_shock':
      return 'shocked';
    case 'stop_hand':
      return 'confident';
    case 'uncross':
      return 'relaxed';
    case 'litter_trash':
      return 'arrogant';
    case 'scroll_phone':
      return 'neutral';
    case 'cower_small':
      return 'anxious';
    case 'pull_strings':
      return 'arrogant';
    case 'wear_mask':
      return 'ashamed';
    case 'slump_sad':
      return 'sad';
    case 'brag_tall':
      return 'arrogant';
    case 'gossip_whisper':
      return 'curious';
    case 'devil_scare':
    case 'devil_threat':
      return 'angry';
    case 'devil_taunt':
      return 'arrogant';
    case 'scared':
      return 'anxious';
    case 'smile':
    case 'wave':
    case 'celebrate':
    case 'hug':
    case 'kiss':
    case 'clap':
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
  leftHand?: HandShape;
  rightHand?: HandShape;
  /** Optional closed eyes for tender moments (hug / kiss) */
  eyesClosed?: boolean;
  /** Force talking mouth animation when character is actively speaking/arguing */
  forceTalking?: boolean;
}

export function defaultHandsForPose(pose: PoseName): { leftHand: HandShape; rightHand: HandShape } {
  switch (pose) {
    case 'shout':
    case 'argue':
      return { leftHand: 'fist', rightHand: 'fist' };
    case 'point':
      return { leftHand: 'fist', rightHand: 'point' };
    case 'punch':
    case 'walk_and_punch':
      return { leftHand: 'fist', rightHand: 'fist' };
    case 'stop_hand':
    case 'shield_pose':
    case 'wave':
      return { leftHand: 'open', rightHand: 'open' };
    case 'explain':
    case 'listen':
    case 'lean_in':
    case 'uncross':
    case 'open_door':
    case 'talk':
      return { leftHand: 'open', rightHand: 'open' };
    case 'litter_trash':
      return { leftHand: 'neutral', rightHand: 'open' };
    case 'cower_small':
      return { leftHand: 'open', rightHand: 'open' };
    case 'pull_strings':
      return { leftHand: 'open', rightHand: 'open' };
    case 'brag_tall':
      return { leftHand: 'fist', rightHand: 'fist' };
    case 'gossip_whisper':
      return { leftHand: 'neutral', rightHand: 'open' };
    case 'devil_scare':
      return { leftHand: 'open', rightHand: 'fist' };
    case 'devil_taunt':
      return { leftHand: 'neutral', rightHand: 'fist' };
    case 'devil_threat':
      return { leftHand: 'fist', rightHand: 'fist' };
    case 'smile':
      return { leftHand: 'open', rightHand: 'open' };
    case 'scared':
      return { leftHand: 'open', rightHand: 'open' };
    default:
      return { leftHand: 'neutral', rightHand: 'neutral' };
  }
}

export function interpolatePoseGeometry(a: PoseGeometry, b: PoseGeometry, t: number): PoseGeometry {
  const c = easeInOutCubic(t);
  if (c >= 0.999) return b;
  if (c <= 0.001) return a;
  return {
    torsoRotate: lerp(a.torsoRotate ?? 0, b.torsoRotate ?? 0, c),
    torsoDx: lerp(a.torsoDx ?? 0, b.torsoDx ?? 0, c),
    torsoDy: lerp(a.torsoDy ?? 0, b.torsoDy ?? 0, c),
    headDx: lerp(a.headDx ?? 0, b.headDx ?? 0, c),
    headDy: lerp(a.headDy ?? 0, b.headDy ?? 0, c),
    headRotate: lerp(a.headRotate ?? 0, b.headRotate ?? 0, c),
    eyeOffsetX: a.eyeOffsetX !== undefined && b.eyeOffsetX !== undefined
      ? lerp(a.eyeOffsetX, b.eyeOffsetX, c)
      : b.eyeOffsetX,
    leftLeg: lerpLeg(a.leftLeg, b.leftLeg, c),
    rightLeg: lerpLeg(a.rightLeg, b.rightLeg, c),
    leftArm: lerpArm(a.leftArm, b.leftArm, c),
    rightArm: lerpArm(a.rightArm, b.rightArm, c),
    outlineLeftArm: c < 0.45 ? a.outlineLeftArm : b.outlineLeftArm,
    outlineRightArm: c < 0.45 ? a.outlineRightArm : b.outlineRightArm,
    leftHand: c < 0.45 ? a.leftHand : b.leftHand,
    rightHand: c < 0.45 ? a.rightHand : b.rightHand,
    eyesClosed: b.eyesClosed,
    forceTalking: b.forceTalking,
  };
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function easeOut(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutBack(t: number, overshoot = 1.35): number {
  const c = clamp01(t);
  return 1 + (overshoot + 1) * Math.pow(c - 1, 3) + overshoot * Math.pow(c - 1, 2);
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
export function getPoseGeometry(poseInput: PoseName, beatFrame: number, actionEnergy = 1): PoseGeometry {
  const pose = sanitizePose(poseInput);
  // Calm, poised breathing: subtle enough to feel alive without fidgety jitter
  const breath = Math.sin(beatFrame * 0.055) * 1.1;
  const headBreath = Math.sin(beatFrame * 0.055 - 0.4) * 0.6;
  const speedScale = actionEnergy > 1.05 ? Math.min(1.18, actionEnergy) : 1;
  const actionT = easeOut((beatFrame - (actionEnergy > 1.05 ? 1 : 2)) / (15 / speedScale));
  const raw = computeBasePoseGeometry(pose, beatFrame, breath, headBreath, actionT);
  if (actionEnergy <= 1.05) {
    return raw;
  }
  const boost = Math.min(0.28, (actionEnergy - 1) * 0.45);
  const waveA = Math.sin(beatFrame * 0.07) * 2.2 * boost;
  const waveB = Math.cos(beatFrame * 0.062) * 1.9 * boost;
  const isLockedContact =
    pose === 'punch' ||
    pose === 'walk_and_punch' ||
    pose === 'hug' ||
    pose === 'kiss' ||
    pose === 'door_slam' ||
    pose === 'sit_think' ||
    pose === 'arms_crossed' ||
    pose === 'think' ||
    pose === 'listen';
  const armWaveScale = isLockedContact ? 0.15 : 0.65;
  return {
    ...raw,
    torsoRotate: (raw.torsoRotate ?? 0) + Math.sin(beatFrame * 0.06) * 0.7 * boost,
    torsoDy: (raw.torsoDy ?? 0) + Math.sin(beatFrame * 0.065) * 0.9 * boost,
    headRotate: (raw.headRotate ?? 0) + Math.cos(beatFrame * 0.058) * 0.55 * boost,
    leftArm: [
      raw.leftArm[0],
      raw.leftArm[1],
      raw.leftArm[2] - waveB * 0.25 * armWaveScale,
      raw.leftArm[3] + waveA * 0.28 * armWaveScale,
      raw.leftArm[4] - waveB * 0.4 * armWaveScale,
      raw.leftArm[5] + waveA * 0.45 * armWaveScale,
    ],
    rightArm: [
      raw.rightArm[0],
      raw.rightArm[1],
      raw.rightArm[2] + waveA * 0.25 * armWaveScale,
      raw.rightArm[3] + waveB * 0.28 * armWaveScale,
      raw.rightArm[4] + waveA * 0.45 * armWaveScale,
      raw.rightArm[5] + waveB * 0.5 * armWaveScale,
    ],
  };
}

function computeBasePoseGeometry(
  pose: PoseName,
  beatFrame: number,
  breath: number,
  headBreath: number,
  actionT: number,
): PoseGeometry {

  switch (pose) {
    case 'explain': {
      const talk = beatFrame > 16 ? Math.sin((beatFrame - 16) * 0.11) * 2.5 : 0;
      const talkL = beatFrame > 16 ? Math.cos((beatFrame - 16) * 0.09) * 1.6 : 0;
      return {
        torsoRotate: lerp(0, 3.2, actionT) + Math.sin(beatFrame * 0.055) * 0.45,
        torsoDy: breath * 0.65,
        headDy: headBreath * 0.7,
        headRotate: Math.sin(beatFrame * 0.06) * 0.9,
        eyeOffsetX: lerp(0, 3, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -23, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -52, -164 + talkL * 0.3, -80, -150 + talkL], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -168 + talk * 0.3, 96, -184 + talk], actionT),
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
      const pulse = beatFrame > 16 ? Math.sin((beatFrame - 16) * 0.12) * 1.8 : 0;
      return {
        torsoRotate: lerp(0, 4.8, actionT),
        torsoDy: breath * 0.55,
        headDy: headBreath * 0.65,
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
    case 'smile': {
      const lift = Math.sin(beatFrame * 0.1) * 2.2;
      const tilt = Math.sin(beatFrame * 0.08) * 2.6;
      return {
        torsoRotate: lerp(0, 2.2, actionT) + Math.sin(beatFrame * 0.07) * 0.8,
        torsoDy: lerp(0, -2.5, actionT) + breath * 0.75 + lift * 0.45,
        headDy: lerp(0, -3.5, actionT) + headBreath * 0.6,
        headRotate: lerp(0, 4.5, actionT) + tilt,
        eyeOffsetX: 2.5,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -42, -158, -50, -124 + lift * 0.5], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 46, -156, 56, -126 - lift * 0.5], actionT),
        leftHand: 'open',
        rightHand: 'open',
      };
    }
    case 'scared': {
      const trembleX = Math.sin(beatFrame * 1.15) * 2.8;
      const trembleY = Math.cos(beatFrame * 1.4) * 1.4;
      return {
        torsoRotate: lerp(0, -13.5, actionT) + trembleX * 0.45,
        torsoDx: lerp(0, -10, actionT) + trembleX * 0.8,
        torsoDy: lerp(0, 12, actionT) + trembleY,
        headDx: lerp(0, -7, actionT) + trembleX * 0.6,
        headDy: lerp(0, 14, actionT) + trembleY * 0.7,
        headRotate: lerp(0, -8, actionT) + trembleX * 0.5,
        eyeOffsetX: 6.5,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-16, -110, -34, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [16, -110, 28, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -14, -172, 22, -206 + trembleY * 1.6], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 58, -178, 44, -222 - trembleY * 1.6], actionT),
        outlineLeftArm: actionT > 0.25,
        outlineRightArm: actionT > 0.25,
        leftHand: 'open',
        rightHand: 'open',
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
      const g1 = Math.sin(beatFrame * 0.12) * 3.4;
      const g2 = Math.cos(beatFrame * 0.10) * 2.2;
      return {
        torsoRotate: lerp(0, 4.0, actionT) + Math.sin(beatFrame * 0.065) * 0.55,
        torsoDy: breath * 0.65,
        headDy: headBreath * 0.7 + Math.sin(beatFrame * 0.11) * 0.7,
        headRotate: Math.sin(beatFrame * 0.08) * 1.1,
        eyeOffsetX: lerp(0, 5, actionT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -24, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 24, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -42, -158 + g2 * 0.35, -28, -144 + g2], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -166 + g1 * 0.3, 86, -186 + g1], actionT),
        forceTalking: true,
      };
    }
    case 'listen': {
      const nodSubtle = Math.sin(beatFrame * 0.08) * 1.4;
      return {
        torsoRotate: lerp(0, 2.8, actionT),
        torsoDy: breath * 0.5,
        headDx: lerp(0, 2.5, actionT),
        headDy: headBreath * 0.6 + Math.max(0, nodSubtle * 0.45),
        headRotate: lerp(0, 4.2, actionT) + nodSubtle,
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
    case 'walk_and_punch': {
      // Phase 1 (0..26): brisk confident walk toward opponent. Phase 2 (26..34): crisp wind-up. Phase 3 (34..42): face-height punch.
      if (beatFrame < 26) {
        const cycle = beatFrame * 0.32;
        const stride = Math.sin(cycle);
        const bounce = -Math.abs(Math.cos(cycle)) * 5.0;
        return {
          torsoRotate: 7.5,
          torsoDy: bounce,
          headDy: bounce * 0.4,
          eyeOffsetX: 6.5,
          leftLeg: [-13, -114 + bounce, -17 + stride * 28, -11 - Math.max(0, stride) * 10],
          rightLeg: [13, -114 + bounce, 17 - stride * 28, -11 - Math.max(0, -stride) * 10],
          leftArm: [-22, -196, -34 - stride * 20, -158, -30 - stride * 24, -122],
          rightArm: [22, -196, 36 + stride * 20, -162, 42 + stride * 26, -132],
        };
      }
      const pFrame = beatFrame - 26;
      const windT = pFrame < 8 ? easeOut(pFrame / 8) : 0;
      const jabT = pFrame >= 8 && pFrame < 16 ? easeOut((pFrame - 8) / 6) : pFrame >= 16 && pFrame < 26 ? 1 : pFrame >= 26 ? Math.max(0, 1 - easeOut((pFrame - 26) / 14)) : 0;
      const fwd = jabT * 28 - windT * 12;
      return {
        torsoRotate: lerp(0, 14.5, jabT) - windT * 8.0,
        torsoDx: fwd * 0.5,
        torsoDy: 2.0,
        headDx: fwd * 0.35,
        headDy: 1.5,
        eyeOffsetX: 6.5,
        leftLeg: [-15, -114, -36, -11],
        rightLeg: [15, -114, 36, -11],
        leftArm: [-22, -196, -24, -158, 12, -206],
        // Aimed cleanly at face height (y ≈ -232)
        rightArm: [
          22,
          -196,
          lerp(18, 72, jabT) - windT * 24,
          lerp(-194, -222, jabT),
          lerp(22, 128, jabT) - windT * 36,
          lerp(-198, -238, jabT),
        ],
        outlineLeftArm: true,
      };
    }
    case 'door_slam': {
      const slamT = beatFrame < 14 ? easeOut(beatFrame / 14) : beatFrame < 22 ? 1 : Math.max(0.25, 1 - easeOut((beatFrame - 22) / 18));
      const recoil = beatFrame >= 14 && beatFrame < 22 ? Math.sin((beatFrame - 14) * 1.4) * 3.5 : 0;
      return {
        torsoRotate: lerp(2, 12, slamT) + recoil * 0.5,
        torsoDx: lerp(0, 14, slamT) + recoil,
        torsoDy: breath * 0.5,
        headDx: lerp(0, 6, slamT),
        headDy: headBreath,
        eyeOffsetX: 6.0,
        leftLeg: [-15, -114, -34, -11],
        rightLeg: [15, -114, 34, -11],
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, 18, -182, 66, -186], slamT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 62, -192, 104, -202], slamT),
        outlineLeftArm: true,
      };
    }
    case 'open_door': {
      const openT = easeOut(beatFrame / 18);
      return {
        torsoRotate: lerp(0, 4.0, openT),
        torsoDy: breath * 0.65,
        headDy: headBreath,
        eyeOffsetX: 5.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 28, -11], openT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -38, -158, -28, -118], openT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 60, -178, 92, -188], openT),
      };
    }
    case 'climb_stairs': {
      const cycle = beatFrame * 0.28;
      const step = Math.sin(cycle);
      const liftL = Math.max(0, step) * 28;
      const liftR = Math.max(0, -step) * 28;
      const bob = -Math.abs(Math.cos(cycle)) * 6.0;
      return {
        torsoRotate: 11.0,
        torsoDy: bob,
        headDy: bob * 0.45,
        eyeOffsetX: 6.0,
        leftLeg: [-14, -114 + bob, -14 + step * 24, -11 - liftL],
        rightLeg: [14, -114 + bob, 14 - step * 24, -11 - liftR],
        leftArm: [-22, -196, -32 - step * 20, -158, -20 - step * 28, -126 - Math.max(0, step) * 14],
        rightArm: [22, -196, 36 + step * 20, -162, 48 + step * 28, -134 - Math.max(0, -step) * 14],
      };
    }
    case 'sit_think': {
      // Keep hip anchor and torso permanently connected (torsoDy=42 matches seated hip height)
      const slump = Math.sin(beatFrame * 0.08) * 1.4;
      const sitT = actionT;
      return {
        torsoRotate: lerp(5.0, 10.0, sitT),
        torsoDy: 40.0 + slump,
        headDx: lerp(4.0, 8.0, sitT),
        headDy: lerp(2.0, 6.0, sitT) + slump * 0.6,
        headRotate: lerp(8.0, 13.0, sitT),
        eyeOffsetX: 3.5,
        // Legs are hip-anchored in renderer; offsets represent feet relative to floor/hip
        leftLeg: [-14, -74, -52, -11],
        rightLeg: [14, -74, 52, -11],
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -12, -156, 26, -152], sitT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 48, -168, 16, -214], sitT),
        outlineRightArm: sitT > 0.3,
      };
    }
    case 'whisper': {
      const tilt = lerp(0, 9.0, actionT) + Math.sin(beatFrame * 0.14) * 1.2;
      return {
        torsoRotate: tilt,
        torsoDy: breath * 0.6,
        headDx: lerp(0, 7.0, actionT),
        headDy: headBreath,
        headRotate: lerp(0, 5.0, actionT),
        eyeOffsetX: 6.0,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -24, -11], actionT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 28, -11], actionT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -154, -26, -114], actionT),
        // Hand cupped naturally beside mouth
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -198, 22, -238], actionT),
        outlineRightArm: actionT > 0.35,
        forceTalking: true,
      };
    }
    case 'clap': {
      const clapWave = Math.abs(Math.sin(beatFrame * 0.45));
      const spread = 4 + clapWave * 28;
      return {
        torsoRotate: Math.sin(beatFrame * 0.18) * 2.5,
        torsoDy: breath * 0.6 - clapWave * 2.0,
        headDy: headBreath,
        headRotate: Math.sin(beatFrame * 0.22) * 2.5,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: [-22, -196, -42, -168, -spread, -184],
        rightArm: [22, -196, 42, -168, spread, -184],
        outlineLeftArm: true,
        outlineRightArm: true,
      };
    }
    case 'salute': {
      return {
        torsoRotate: 0,
        torsoDy: breath * 0.5,
        headDy: headBreath * 0.5,
        eyeOffsetX: 2.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: [-22, -196, -30, -152, -26, -108],
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 66, -214, 28, -276], actionT),
        outlineRightArm: actionT > 0.35,
      };
    }
    case 'check_watch': {
      const tap = Math.sin(beatFrame * 0.3) * 3.0;
      return {
        torsoRotate: lerp(0, -2.5, actionT),
        torsoDy: breath * 0.6,
        headDx: lerp(0, 3.0, actionT),
        headDy: lerp(0, 4.0, actionT),
        headRotate: lerp(0, 10.0, actionT),
        eyeOffsetX: 3.5,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -46, -162, 10, -172], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 48, -166, 14, -176 + tap], actionT),
        outlineLeftArm: actionT > 0.35,
        outlineRightArm: actionT > 0.35,
      };
    }
    case 'fall_shock': {
      const stumble = easeOut(beatFrame / 14);
      const wobble = Math.sin(beatFrame * 0.32) * 3.0 * stumble;
      return {
        torsoRotate: lerp(0, -19.0, stumble) + wobble,
        torsoDx: lerp(0, -14.0, stumble),
        torsoDy: lerp(0, 12.0, stumble),
        headDx: lerp(0, -12.0, stumble),
        headDy: lerp(0, 14.0, stumble),
        headRotate: lerp(0, -14.0, stumble),
        eyeOffsetX: 4.5,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -44, -11], stumble),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 34, -36], stumble),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -64, -206, -86, -242], stumble),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -194, 88, -220], stumble),
      };
    }
    case 'turn_away': {
      // Crossed arms + body/head turned coldly away from partner
      const awayT = easeOut(beatFrame / 10);
      return {
        torsoRotate: lerp(0, -10.5, awayT),
        torsoDx: lerp(0, -10, awayT),
        torsoDy: breath * 0.5,
        headDx: lerp(0, -8, awayT),
        headDy: headBreath * 0.5,
        headRotate: lerp(0, -9, awayT),
        eyeOffsetX: lerp(0, -8.5, awayT),
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -26, -11], awayT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 14, -11], awayT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -38, -152, 12, -150], awayT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 36, -154, -16, -158], awayT),
        outlineLeftArm: awayT > 0.25,
        outlineRightArm: awayT > 0.25,
        leftHand: 'fist',
        rightHand: 'fist',
      };
    }
    case 'stop_hand': {
      // Calm raised open hand gesturing "stop myself / pause first"
      const raiseT = easeOut(beatFrame / 9);
      const steady = Math.sin(beatFrame * 0.14) * 2.0;
      return {
        torsoRotate: lerp(0, 1.5, raiseT),
        torsoDy: breath * 0.65,
        headDy: headBreath,
        headRotate: lerp(0, -2, raiseT),
        eyeOffsetX: lerp(0, 3.5, raiseT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -36, -150, -30, -112], raiseT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 62, -190 + steady * 0.2, 86, -238 + steady], raiseT),
        leftHand: 'open',
        rightHand: 'open',
      };
    }
    case 'shout': {
      // Intense leaning-forward angry dragon shout with clenched fists
      const shake = Math.sin(beatFrame * 0.85) * 3.0;
      const thrust = Math.sin(beatFrame * 0.42) * 4.5;
      return {
        torsoRotate: 14.5 + Math.sin(beatFrame * 0.45) * 2.5,
        torsoDx: 10 + thrust * 0.4,
        torsoDy: breath * 0.4 + Math.abs(shake) * 0.4,
        headDx: 11 + thrust * 0.5,
        headDy: -2 + shake * 0.3,
        headRotate: 6 + Math.sin(beatFrame * 0.5) * 3.0,
        eyeOffsetX: 6.5,
        leftLeg: [-15, -114, -40, -11],
        rightLeg: [15, -114, 38, -11],
        leftArm: [-22, -196, -54, -182 + shake, -76, -220 - shake],
        rightArm: [22, -196, 64, -194 + thrust * 0.3, 108, -212 + thrust],
        leftHand: 'fist',
        rightHand: 'fist',
        forceTalking: true,
      };
    }
    case 'uncross': {
      // Smoothly unfolds arms from crossed defensive guard to open relaxed stance
      const openT = easeOut(Math.min(1, beatFrame / 22));
      return {
        torsoRotate: lerp(-4.0, 2.5, openT),
        torsoDy: breath * 0.75,
        headDy: headBreath,
        headRotate: lerp(-4.0, 2.0, openT),
        eyeOffsetX: lerp(-4.0, 4.5, openT),
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm([-22, -196, -38, -152, 14, -148], [-22, -196, -46, -156, -54, -118], openT),
        rightArm: lerpArm([22, -196, 38, -154, -14, -158], [22, -196, 48, -158, 58, -124], openT),
        outlineLeftArm: openT < 0.45,
        outlineRightArm: openT < 0.45,
        leftHand: openT < 0.4 ? 'neutral' : 'open',
        rightHand: openT < 0.4 ? 'neutral' : 'open',
      };
    }
    case 'litter_trash': {
      // Cocky toss: pulls back briefly then flings trash carelessly forward/downward
      const phase = beatFrame % 48;
      const wind = phase < 10 ? easeOut(phase / 10) : 0;
      const throwT = phase >= 10 && phase < 22 ? easeOut((phase - 10) / 12) : phase >= 22 ? 1 : 0;
      const follow = phase >= 34 ? easeOut((phase - 34) / 14) : 0;
      const armT = throwT * (1 - follow * 0.35);
      return {
        torsoRotate: lerp(-5, 13, armT) - wind * 5,
        torsoDx: lerp(0, 8, armT),
        torsoDy: breath * 0.6 + armT * 4,
        headDx: lerp(0, 5, armT),
        headDy: headBreath + armT * 2,
        headRotate: lerp(-2, 6, armT),
        eyeOffsetX: 5.5,
        leftLeg: [-14, -114, -30, -11],
        rightLeg: [14, -114, 34, -11],
        leftArm: [-22, -196, -42, -152, -46, -116],
        rightArm: [
          22,
          -196,
          lerp(18, 70, armT) - wind * 28,
          lerp(-218, -172, armT) - wind * 14,
          lerp(24, 118, armT) - wind * 52,
          lerp(-258, -142, armT) - wind * 8,
        ],
        leftHand: 'neutral',
        rightHand: 'open',
      };
    }
    case 'scroll_phone': {
      // Head bowed, absorbed in glowing handheld phone while ignoring surroundings
      const thumb = Math.sin(beatFrame * 0.55) * 4;
      return {
        torsoRotate: lerp(0, 10.5, actionT),
        torsoDy: breath * 0.5 + 3,
        headDx: lerp(0, 9, actionT),
        headDy: lerp(0, 11, actionT) + headBreath * 0.4,
        headRotate: lerp(0, 23, actionT),
        eyeOffsetX: 6.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, 16, -152, 54, -184], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 54, -152, 62, -180 + thumb], actionT),
        outlineLeftArm: true,
        outlineRightArm: true,
        leftHand: 'neutral',
        rightHand: 'neutral',
      };
    }
    case 'cower_small': {
      // Hunched defensively, shoulders raised, shielding head from towering force
      const tremble = Math.sin(beatFrame * 0.8) * 2.2;
      return {
        torsoRotate: lerp(0, -12, actionT) + tremble * 0.4,
        torsoDx: -6 + tremble * 0.6,
        torsoDy: lerp(0, 24, actionT),
        headDx: -4 + tremble * 0.5,
        headDy: lerp(0, 26, actionT),
        headRotate: lerp(0, -10, actionT),
        eyeOffsetX: 4.5,
        leftLeg: [-14, -114, -26, -11],
        rightLeg: [14, -114, 18, -11],
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -10, -192, 26, -242], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 52, -200, 18, -246], actionT),
        outlineLeftArm: true,
        outlineRightArm: true,
        leftHand: 'open',
        rightHand: 'open',
      };
    }
    case 'pull_strings': {
      // Tall manipulating posture raising both hands to pull invisible marionette strings
      const tugL = Math.sin(beatFrame * 0.24) * 16;
      const tugR = Math.cos(beatFrame * 0.24) * 16;
      return {
        torsoRotate: lerp(0, 4, actionT),
        torsoDy: breath * 0.5 - 4,
        headDy: headBreath - 2,
        headRotate: lerp(0, 5, actionT),
        eyeOffsetX: 6.0,
        leftLeg: [-14, -114, -28, -11],
        rightLeg: [14, -114, 28, -11],
        leftArm: [-22, -196, 18, -214 + tugL * 0.3, 66, -242 + tugL],
        rightArm: [22, -196, 62, -212 + tugR * 0.3, 114, -238 + tugR],
        leftHand: 'open',
        rightHand: 'open',
      };
    }
    case 'wear_mask': {
      // Holding a calm smiling mask right in front of face
      const sway = Math.sin(beatFrame * 0.14) * 2.5;
      return {
        torsoRotate: lerp(0, 2, actionT),
        torsoDy: breath * 0.6,
        headDy: headBreath,
        headRotate: sway,
        eyeOffsetX: 4.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, -28, -110], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 54, -206, 22, -252], actionT),
        outlineRightArm: actionT > 0.3,
        leftHand: 'neutral',
        rightHand: 'open',
      };
    }
    case 'slump_sad': {
      // Deep defeated slump, head drooping forward, limp heavy arms
      const sigh = Math.sin(beatFrame * 0.08) * 3.0;
      return {
        torsoRotate: lerp(0, 14, actionT),
        torsoDy: lerp(0, 16, actionT) + sigh * 0.5,
        headDx: lerp(0, 12, actionT),
        headDy: lerp(0, 22, actionT) + sigh * 0.7,
        headRotate: lerp(0, 24, actionT),
        eyeOffsetX: 2.0,
        leftLeg: [-14, -114, -22, -11],
        rightLeg: [14, -114, 20, -11],
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -16, -148, -12, -96], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 24, -146, 30, -94], actionT),
        eyesClosed: false,
      };
    }
    case 'brag_tall': {
      // Chest puffed, chin high, both fists planted boldly on hips
      const bob = Math.sin(beatFrame * 0.14) * 2.5;
      return {
        torsoRotate: lerp(0, -6.5, actionT),
        torsoDy: breath * 0.5 - 5 + bob * 0.3,
        headDx: lerp(0, -3, actionT),
        headDy: -6 + bob * 0.4,
        headRotate: lerp(0, -9, actionT),
        eyeOffsetX: 3.5,
        leftLeg: [-14, -114, -34, -11],
        rightLeg: [14, -114, 34, -11],
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -64, -158, -28, -126], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 64, -158, 28, -126], actionT),
        outlineLeftArm: true,
        outlineRightArm: true,
        leftHand: 'fist',
        rightHand: 'fist',
      };
    }
    case 'walk_fast': {
      // Dynamic leaning forward stride rushing rapidly through doorways
      const stride = Math.sin(beatFrame * 0.45) * 22;
      const bob = Math.abs(Math.sin(beatFrame * 0.45)) * 8;
      return {
        torsoRotate: 18 + Math.sin(beatFrame * 0.22) * 3,
        torsoDx: 14 + stride * 0.2,
        torsoDy: breath * 0.4 - bob,
        headDx: 12,
        headDy: -4,
        headRotate: 6,
        eyeOffsetX: 6.0,
        leftLeg: [-16, -114, -38 + stride, -11],
        rightLeg: [16, -114, 42 - stride, -11],
        leftArm: [-22, -196, -46 - stride * 0.5, -162, -62 - stride * 0.8, -132],
        rightArm: [22, -196, 48 + stride * 0.5, -162, 72 + stride * 0.8, -132],
        leftHand: 'swing',
        rightHand: 'swing',
      };
    }
    case 'sit_throne': {
      // Powerful relaxed posture seated in a grand king's throne, legs crossed/relaxed, arm resting
      const breathSit = Math.sin(beatFrame * 0.08) * 1.5;
      return {
        torsoRotate: -2,
        torsoDy: 32 + breathSit,
        headDy: -28 + breathSit * 0.5,
        headRotate: -2,
        eyeOffsetX: 4.0,
        leftLeg: [-18, -48, -32, 0],
        rightLeg: [18, -48, 12, -22], // crossed ankle on throne
        leftArm: [-22, -136, -52, -104, -76, -72], // arm resting on throne armrest
        rightArm: [22, -136, 46, -112, 64, -84],
        leftHand: 'open',
        rightHand: 'fist',
      };
    }
    case 'wear_crown': {
      // Majestic crowning gesture placing or adjusting crown on head with pride
      const crownT = easeOut(Math.min(1, beatFrame / 14));
      return {
        torsoRotate: lerp(0, -4, crownT),
        torsoDy: breath * 0.6 - 3,
        headDy: headBreath - 2,
        headRotate: lerp(0, -5, crownT),
        eyeOffsetX: 5.0,
        leftLeg: NEUTRAL_LEFT_LEG,
        rightLeg: NEUTRAL_RIGHT_LEG,
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -34, -152, -28, -110], crownT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 32, -224, 4, -264], crownT),
        outlineRightArm: true,
        leftHand: 'neutral',
        rightHand: 'open',
      };
    }
    case 'gossip_whisper': {
      // Leaning forward conspiratorially with hand cupped around mouth
      const jitter = Math.sin(beatFrame * 0.34) * 2.5;
      return {
        torsoRotate: lerp(0, 14, actionT),
        torsoDx: lerp(0, 8, actionT),
        torsoDy: breath * 0.6,
        headDx: lerp(0, 10, actionT),
        headDy: headBreath + jitter * 0.3,
        headRotate: lerp(0, 8, actionT),
        eyeOffsetX: 6.5,
        leftLeg: [-14, -114, -26, -11],
        rightLeg: [14, -114, 30, -11],
        leftArm: [-22, -196, -34, -156, -26, -114],
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 56, -206, 26, -238 + jitter], actionT),
        outlineRightArm: actionT > 0.3,
        leftHand: 'neutral',
        rightHand: 'open',
        forceTalking: true,
      };
    }
    case 'devil_scare': {
      // Sudden menacing jump-scare lunge forward with wide arms & trembling thrust
      const lungeT = easeOut(Math.min(1, beatFrame / 9));
      const tremor = Math.sin(beatFrame * 0.92) * 3.0 * lungeT;
      return {
        torsoRotate: lerp(0, 17, lungeT) + tremor * 0.3,
        torsoDx: lerp(0, 22, lungeT) + tremor * 0.5,
        torsoDy: lerp(0, 6, lungeT) + Math.abs(tremor) * 0.3,
        headDx: lerp(0, 18, lungeT) + tremor * 0.6,
        headDy: lerp(0, -10, lungeT),
        headRotate: lerp(0, 9, lungeT) + tremor * 0.5,
        eyeOffsetX: 6.5,
        leftLeg: lerpLeg(NEUTRAL_LEFT_LEG, [-15, -114, -44, -11], lungeT),
        rightLeg: lerpLeg(NEUTRAL_RIGHT_LEG, [15, -114, 42, -11], lungeT),
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -58, -228 + tremor, -78, -264 - tremor], lungeT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 66, -182 + tremor * 0.5, 96, -196 + tremor], lungeT),
        leftHand: 'open',
        rightHand: 'fist',
        forceTalking: true,
      };
    }
    case 'devil_taunt': {
      // Cocky leaning-back evil chuckle holding trident high & swaying menacingly
      const laugh = Math.sin(beatFrame * 0.45) * 4.2;
      const swayT = Math.sin(beatFrame * 0.18) * 3.0;
      return {
        torsoRotate: lerp(0, -6.5, actionT) + swayT * 0.4,
        torsoDx: lerp(0, -4, actionT),
        torsoDy: Math.abs(laugh) * 0.6,
        headDx: lerp(0, -2, actionT),
        headDy: laugh * 0.85,
        headRotate: lerp(0, -5, actionT) + swayT * 0.6,
        eyeOffsetX: 5.5,
        leftLeg: [-15, -114, -26, -11],
        rightLeg: [15, -114, 28, -11],
        leftArm: lerpArm(NEUTRAL_LEFT_ARM, [-22, -196, -52, -160, -26, -132], actionT),
        rightArm: lerpArm(NEUTRAL_RIGHT_ARM, [22, -196, 54, -166 + laugh * 0.4, 72, -158 + laugh * 0.5], actionT),
        leftHand: 'neutral',
        rightHand: 'fist',
      };
    }
    case 'devil_threat': {
      // Aggressive intimidation jab forward thrusting the pitchfork toward the victim
      const phase = (beatFrame % 36) / 36;
      const jab = phase < 0.28 ? easeOut(phase / 0.28) : 1 - easeOut((phase - 0.28) / 0.72) * 0.55;
      return {
        torsoRotate: lerp(4, 18, jab),
        torsoDx: lerp(2, 18, jab),
        torsoDy: lerp(0, 8, jab),
        headDx: lerp(2, 12, jab),
        headDy: lerp(0, 4, jab),
        headRotate: lerp(2, 8, jab),
        eyeOffsetX: 7.0,
        leftLeg: [-15, -114, -38, -11],
        rightLeg: [15, -114, 42, -11],
        leftArm: [-22, -196, -48, -172, -62, -136],
        rightArm: [22, -196, lerp(44, 78, jab), lerp(-162, -174, jab), lerp(66, 114, jab), lerp(-154, -182, jab)],
        leftHand: 'fist',
        rightHand: 'fist',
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
    pose === 'shout' ||
    pose === 'turn_away' ||
    pose === 'stop_hand' ||
    pose === 'uncross' ||
    pose === 'punch' ||
    pose === 'walk_and_punch' ||
    pose === 'hug' ||
    pose === 'kiss' ||
    pose === 'door_slam' ||
    pose === 'open_door' ||
    pose === 'climb_stairs' ||
    pose === 'sit_think' ||
    pose === 'whisper' ||
    pose === 'fall_shock' ||
    pose === 'litter_trash' ||
    pose === 'scroll_phone' ||
    pose === 'cower_small' ||
    pose === 'pull_strings' ||
    pose === 'wear_mask' ||
    pose === 'slump_sad' ||
    pose === 'brag_tall' ||
    pose === 'gossip_whisper' ||
    pose === 'scared' ||
    pose === 'smile' ||
    pose === 'walk_fast' ||
    pose === 'sit_throne' ||
    pose === 'wear_crown' ||
    pose === 'devil_scare' ||
    pose === 'devil_taunt' ||
    pose === 'devil_threat'
  );
}

/**
 * Computes hip->knee->foot joint positions with proper half-leg segment geometry
 * so standing legs never over-bend or cross knees inward like an X.
 */
export function computeArticulatedLegJoints(
  pose: PoseName,
  side: 'left' | 'right',
  hipX: number,
  hipY: number,
  footX: number,
  footY: number,
): { kneeX: number; kneeY: number; footX: number; footY: number } {
  let dx = footX - hipX;
  let dy = footY - hipY;
  const maxLen = 116;
  let dist = Math.hypot(dx, dy) || 1;
  if (dist > maxLen) {
    dx = (dx / dist) * maxLen;
    dy = (dy / dist) * maxLen;
    dist = maxLen;
  }
  const clampedFx = hipX + dx;
  const clampedFy = hipY + dy;

  const halfLeg = 53;
  const rawBend = Math.sqrt(Math.max(0, halfLeg * halfLeg - dist * 0.5 * (dist * 0.5)));
  const isWalkingForward =
    pose === 'walk_toward' ||
    pose === 'climb_stairs' ||
    (pose === 'walk_and_punch' && dist < 101 && Math.abs(clampedFx) < 32);
  const isWalkingBack = pose === 'walk_away';
  const bendFactor =
    pose === 'sit_think' || pose === 'cower_small' || pose === 'fall_shock' ? 0.55 : 0.42;
  const bendAmt = Math.min(24, rawBend * bendFactor);

  // Normal nx = -dy/dist points LEFT (-X) when dy > 0:
  // bendDir = +1 pushes knee LEFT (-X); bendDir = -1 pushes knee RIGHT (+X).
  // Standing & seated poses always bend OUTWARD so knees never cross inward into an X.
  const bendDir = isWalkingForward ? -1 : isWalkingBack ? 1 : side === 'left' ? 1 : -1;

  const nx = -dy / dist;
  const ny = dx / dist;
  const kneeX = (hipX + clampedFx) * 0.5 + nx * bendAmt * bendDir;
  const kneeY = (hipY + clampedFy) * 0.5 + ny * bendAmt * bendDir;
  return { kneeX, kneeY, footX: clampedFx, footY: clampedFy };
}

