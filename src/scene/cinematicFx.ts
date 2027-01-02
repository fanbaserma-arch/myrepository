import { ContrastTone, RoomSetting, SceneLighting } from './types';
import { shouldDesaturateBeat } from './noirBackgrounds';

export type CinematicTransitionKind =
  | 'none'
  | 'finger_snap_blackout'
  | 'shutter_dip'
  | 'heartbeat_pulse'
  | 'think_focus'
  | 'phone_alert'
  | 'desat_drain'
  | 'warm_bloom'
  | 'tension_rise';

export type CinematicSfxKind =
  | 'finger_snap'
  | 'think_chime'
  | 'notification_pop'
  | 'heartbeat_thump'
  | 'whoosh_soft'
  | 'door_thud'
  | 'footstep_soft'
  | 'clock_tick'
  | 'shutter_blink'
  | 'sigh_wind'
  | 'rise_tension'
  | 'bass_drop_soft'
  | 'cup_clink'
  | 'warm_resolve';

export type KenBurnsStyle =
  | 'push_in_slow'
  | 'pull_out_slow'
  | 'drift_left'
  | 'drift_right'
  | 'push_in_left'
  | 'push_in_right';

export interface BeatCinematicPlan {
  transition: CinematicTransitionKind;
  transitionOffsetSec: number;
  transitionDurationSec: number;
  sfx: CinematicSfxKind | null;
  sfxOffsetSec: number;
  secondarySfx: CinematicSfxKind | null;
  secondarySfxOffsetSec: number;
  kenBurns: KenBurnsStyle;
  ambientRain: boolean;
}

export interface EvaluatedCinematicState {
  blackoutAlpha: number;
  vignetteStrength: number;
  bloomAlpha: number;
  phonePulseProgress: number; // 0 = inactive, (0..1] = expanding ring
  desatProgress: number; // 0..1 smooth color drain
  zoomOffset: number; // additive subtle punch/heartbeat zoom
  activeTransition: CinematicTransitionKind;
}

const SNAP_BLACKOUT_RE =
  /\b(snap|snaps|snapped|finger\s*snap|instantly|suddenly|vanish(?:ed|es)?|disappear(?:ed)?|knip|knippen|vingerknip|plotseling|ineens|verdwenen)\b/i;
const HEARTBEAT_RE =
  /\b(heart|heartbeat|anxious|anxiety|panic|fear|afraid|scared|hurt|pain|alone|lonely|panic|rush|angst|bang|pijn|eenzaam|paniek|hartslag|verloren)\b/i;
const THINK_RE =
  /\b(think|thinking|thought|wonder|notice|noticed|remember|why\??|ask\s+yourself|mind|brain|overthink|denk|denken|gedacht|merk|opgemerkt|herinner|waarom|pieker|brein)\b/i;
const PHONE_ALERT_RE =
  /\b(notif|notification|follow(?:s|ed|ing)?|unfollow(?:s|ed)?|alert|ping|message|text(?:ed|ing)?|dm|instagram|facebook|tiktok|whatsapp|app|melding|bericht|volgt|ontvolgt|telefoon)\b/i;
const SHUTTER_CONTRAST_RE =
  /\b(but\s+we|instead|opposite|however|truth\s+is|actually|never|maar\s+wij|juist|tegenover|eigenlijk|toch|nooit)\b/i;
const WARM_RESOLVE_RE =
  /\b(stay\s+close|still\s+there|beside\s+you|choose\s+to\s+stay|who\s+stayed|protect|trust|peace|blijven|naast\s+je|dichtbij|vertrouw|vrede|rust)\b/i;
const DOOR_RE = /\b(door|gate|slam|close|leave|walk\s+out|deur|poort|dicht|weggaan)\b/i;
const CLOCK_RE = /\b(wait|waiting|count|counting|all\s+night|midnight|hours?|time|wacht|tellen|hele\s+nacht|tijd|uur)\b/i;
const COFFEE_RE = /\b(coffee|tea|cup|cafe|bistro|koffie|thee|kopje)\b/i;
const STEP_RE = /\b(walk|walking|chase|chasing|follow|step|run|running|lopen|achternajagen|rennen|stap)\b/i;

const KEN_BURNS_CYCLE: readonly KenBurnsStyle[] = [
  'push_in_slow',
  'drift_right',
  'pull_out_slow',
  'push_in_left',
  'drift_left',
  'push_in_right',
];

export interface PlanBeatFxInput {
  say: string;
  poses?: string[];
  prop?: string;
  scenicAction?: string;
  roomSetting?: RoomSetting | string;
  contrastTone?: ContrastTone | string;
  lighting?: SceneLighting | string;
  beatIndex: number;
  totalBeats: number;
  durationSec: number;
  hasPreviousSnap?: boolean;
}

/**
 * Pure deterministic planner pairing every beat with an intentional film transition,
 * Ken Burns photo-camera move, and synced procedural SFX cue.
 */
export function planBeatCinematicFx(input: PlanBeatFxInput): BeatCinematicPlan {
  const say = (input.say || '').trim();
  const poses = input.poses ?? [];
  const prop = String(input.prop || 'none');
  const scenic = String(input.scenicAction || 'none');
  const room = String(input.roomSetting || 'none');
  const tone = String(input.contrastTone || 'none');
  const idx = input.beatIndex;
  const total = Math.max(1, input.totalBeats);
  const dur = Math.max(0.6, input.durationSec || 2.5);
  const isLast = idx === total - 1 && total >= 3;
  const isDesat = shouldDesaturateBeat(say, tone, idx, total);
  const isOutdoor = room === 'courtyard_gate' || room === 'night_alley' || room === 'street_cafe' || room === 'cafe_patio';

  let transition: CinematicTransitionKind = 'none';
  let transitionOffsetSec = 0.0;
  let transitionDurationSec = 0.3;
  let sfx: CinematicSfxKind | null = null;
  let sfxOffsetSec = 0.02;
  let secondarySfx: CinematicSfxKind | null = null;
  let secondarySfxOffsetSec = 0.35;

  if (isDesat) {
    transition = 'desat_drain';
    transitionOffsetSec = 0.0;
    transitionDurationSec = Math.min(0.55, dur * 0.35);
    sfx = 'bass_drop_soft';
    sfxOffsetSec = 0.04;
    secondarySfx = 'sigh_wind';
    secondarySfxOffsetSec = 0.14;
  } else if (isLast && (WARM_RESOLVE_RE.test(say) || input.lighting === 'halo' || tone === 'right')) {
    transition = 'warm_bloom';
    transitionOffsetSec = 0.0;
    transitionDurationSec = Math.min(0.75, dur * 0.45);
    sfx = 'warm_resolve';
    sfxOffsetSec = 0.08;
  } else if (!input.hasPreviousSnap && (idx === 1 || (idx > 0 && SNAP_BLACKOUT_RE.test(say)))) {
    // Vingerknip direct na de intro/hook (beat 1) of bij expliciete knip-trigger; maximaal 1 keer per short
    transition = 'finger_snap_blackout';
    transitionOffsetSec = 0.0;
    transitionDurationSec = 0.3;
    sfx = 'finger_snap';
    sfxOffsetSec = 0.02;
  } else if (scenic === 'phone_glow' || prop === 'phone' || PHONE_ALERT_RE.test(say)) {
    transition = 'phone_alert';
    transitionOffsetSec = 0.1;
    transitionDurationSec = 0.65;
    sfx = 'notification_pop';
    sfxOffsetSec = 0.1;
  } else if (HEARTBEAT_RE.test(say) || poses.includes('scared') || poses.includes('fall_shock')) {
    transition = 'heartbeat_pulse';
    transitionOffsetSec = 0.08;
    transitionDurationSec = Math.min(1.15, dur * 0.72);
    sfx = 'heartbeat_thump';
    sfxOffsetSec = 0.08;
  } else if (idx > 0 && (SHUTTER_CONTRAST_RE.test(say) || tone === 'wrong')) {
    transition = 'shutter_dip';
    transitionOffsetSec = 0.0;
    transitionDurationSec = 0.18;
    sfx = 'shutter_blink';
    sfxOffsetSec = 0.0;
  } else if (THINK_RE.test(say) || prop === 'lightbulb' || prop === 'question' || poses.includes('sit_think')) {
    transition = 'think_focus';
    transitionOffsetSec = 0.05;
    transitionDurationSec = Math.min(1.1, dur * 0.65);
    sfx = 'think_chime';
    sfxOffsetSec = 0.12;
  } else if (idx > 0 && idx === total - 4 && total >= 6) {
    transition = 'tension_rise';
    transitionOffsetSec = 0.0;
    transitionDurationSec = dur;
    sfx = 'rise_tension';
    sfxOffsetSec = Math.max(0.0, dur - 1.1);
  }

  // Contextual scene/action SFX when no primary FX claimed the beat
  if (!sfx) {
    if (poses.includes('door_slam') || DOOR_RE.test(say)) {
      sfx = 'door_thud';
      sfxOffsetSec = 0.16;
    } else if (CLOCK_RE.test(say) || scenic === 'clock_giant') {
      sfx = 'clock_tick';
      sfxOffsetSec = 0.1;
    } else if (COFFEE_RE.test(say) || room === 'street_cafe') {
      sfx = 'cup_clink';
      sfxOffsetSec = 0.22;
    } else if (STEP_RE.test(say) || poses.includes('walk_away') || poses.includes('walk_toward')) {
      sfx = 'footstep_soft';
      sfxOffsetSec = 0.12;
    } else if (idx > 0) {
      sfx = 'whoosh_soft';
      sfxOffsetSec = 0.0;
    }
  }

  const kenBurns = KEN_BURNS_CYCLE[idx % KEN_BURNS_CYCLE.length];

  return {
    transition,
    transitionOffsetSec,
    transitionDurationSec,
    sfx,
    sfxOffsetSec,
    secondarySfx,
    secondarySfxOffsetSec,
    kenBurns,
    ambientRain: isOutdoor,
  };
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

/**
 * Evaluates frame-accurate cinematic FX overlays (smooth 0.3s dip-to-black on finger snap,
 * heartbeat zoom pulse, thinking vignette focus, phone alert ripple, monochrome drain, golden bloom).
 */
export function evaluateCinematicFx(
  plan: BeatCinematicPlan | null | undefined,
  localSec: number,
  durationSec: number,
): EvaluatedCinematicState {
  const base: EvaluatedCinematicState = {
    blackoutAlpha: 0,
    vignetteStrength: 0,
    bloomAlpha: 0,
    phonePulseProgress: 0,
    desatProgress: 0,
    zoomOffset: 0,
    activeTransition: plan?.transition ?? 'none',
  };
  if (!plan || plan.transition === 'none') return base;

  const t = localSec - plan.transitionOffsetSec;
  const dur = Math.max(0.08, plan.transitionDurationSec);
  const p = t / dur;

  switch (plan.transition) {
    case 'finger_snap_blackout': {
      // Smooth 0.30s blink: ease-in 0.08s -> pitch black hold 0.14s -> smooth ease-out 0.08s
      if (t >= 0 && t <= dur) {
        const enterEnd = dur * 0.27;
        const holdEnd = dur * 0.73;
        if (t < enterEnd) {
          base.blackoutAlpha = easeInOutQuad(t / Math.max(0.01, enterEnd));
        } else if (t <= holdEnd) {
          base.blackoutAlpha = 1;
        } else {
          base.blackoutAlpha = 1 - easeInOutQuad((t - holdEnd) / Math.max(0.01, dur - holdEnd));
        }
        // Subtle crisp optical pinch right across the blackout
        base.zoomOffset = Math.sin(Math.max(0, Math.min(1, p)) * Math.PI) * 0.025;
      }
      break;
    }
    case 'shutter_dip': {
      if (t >= 0 && t <= dur) {
        base.blackoutAlpha = Math.sin(p * Math.PI) * 0.88;
        base.zoomOffset = Math.sin(p * Math.PI) * 0.018;
      }
      break;
    }
    case 'heartbeat_pulse': {
      if (t >= 0 && t <= dur) {
        // Classic cinematic double-beat lub-dub
        const b1 = Math.exp(-Math.pow((t - 0.08) / 0.075, 2));
        const b2 = Math.exp(-Math.pow((t - 0.34) / 0.085, 2)) * 0.72;
        const b3 = durationSec > 2.2 ? Math.exp(-Math.pow((t - 0.88) / 0.08, 2)) * 0.55 : 0;
        const pulse = Math.max(b1, b2, b3);
        base.zoomOffset = pulse * 0.036;
        base.vignetteStrength = 0.08 + pulse * 0.08;
      }
      break;
    }
    case 'think_focus': {
      if (t >= 0 && t <= dur) {
        const wave = Math.sin(Math.min(1, p) * Math.PI);
        base.vignetteStrength = wave * 0.14;
        base.zoomOffset = easeInOutQuad(Math.min(1, p)) * 0.018;
      }
      break;
    }
    case 'phone_alert': {
      if (t >= 0 && t <= dur) {
        base.phonePulseProgress = Math.max(0.001, Math.min(1, p));
      }
      break;
    }
    case 'desat_drain': {
      base.desatProgress = Math.max(0, Math.min(1, easeInOutQuad(Math.max(0, t) / Math.max(0.25, dur))));
      base.vignetteStrength = base.desatProgress * 0.12;
      break;
    }
    case 'warm_bloom': {
      if (t >= 0) {
        const b = Math.min(1, t / Math.max(0.25, dur));
        base.bloomAlpha = easeInOutQuad(b) * 0.22;
      }
      break;
    }
    case 'tension_rise': {
      const rp = Math.max(0, Math.min(1, localSec / Math.max(0.5, durationSec)));
      base.vignetteStrength = rp * 0.15;
      base.zoomOffset = rp * 0.035;
      break;
    }
  }

  return base;
}

/**
 * Photo-style Ken Burns zoom + gentle lateral pan transform for composed still frames.
 */
export function computeKenBurnsTransform(
  style: KenBurnsStyle,
  progress01: number,
  width: number,
  height: number,
): { zoom: number; panX: number; panY: number } {
  const p = Math.max(0, Math.min(1, progress01));
  const e = 0.5 - 0.5 * Math.cos(Math.PI * p); // silky cosine ease
  const driftX = width * 0.024;
  const driftY = height * 0.011;

  switch (style) {
    case 'push_in_slow':
      return { zoom: 1.0 + 0.075 * e, panX: 0, panY: -driftY * 0.7 * e };
    case 'pull_out_slow':
      return { zoom: 1.075 - 0.068 * e, panX: 0, panY: driftY * 0.5 * (1 - e) };
    case 'drift_right':
      return { zoom: 1.04 + 0.03 * e, panX: -driftX * 0.6 + driftX * 1.2 * e, panY: 0 };
    case 'drift_left':
      return { zoom: 1.04 + 0.03 * e, panX: driftX * 0.6 - driftX * 1.2 * e, panY: 0 };
    case 'push_in_left':
      return { zoom: 1.01 + 0.07 * e, panX: -driftX * 0.9 * e, panY: -driftY * 0.5 * e };
    case 'push_in_right':
      return { zoom: 1.01 + 0.07 * e, panX: driftX * 0.9 * e, panY: -driftY * 0.5 * e };
  }
}
