import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeKenBurnsTransform,
  evaluateCinematicFx,
  planBeatCinematicFx,
} from './cinematicFx';
import { LEGACY_ANIMATED_ROOMS, computeStageFrame } from './stageLayout';
import { buildSceneTimeline, sanitizeBeats } from './timeline';

test('planBeatCinematicFx pairs finger snap with smooth 0.30s dip-to-black and covers all core moods', () => {
  const snap = planBeatCinematicFx({
    say: 'And suddenly they vanish without a word.',
    beatIndex: 2,
    totalBeats: 8,
    durationSec: 2.6,
  });
  assert.equal(snap.transition, 'finger_snap_blackout');
  assert.equal(snap.transitionDurationSec, 0.3);
  assert.equal(snap.sfx, 'finger_snap');

  const nlSnap = planBeatCinematicFx({
    say: 'Met één knip in je vingers valt alles stil.',
    beatIndex: 1,
    totalBeats: 7,
    durationSec: 2.5,
  });
  assert.equal(nlSnap.transition, 'finger_snap_blackout');
  assert.equal(nlSnap.sfx, 'finger_snap');

  const phone = planBeatCinematicFx({
    say: 'Have you ever noticed Instagram notifications?',
    scenicAction: 'phone_glow',
    prop: 'phone',
    beatIndex: 0,
    totalBeats: 8,
    durationSec: 2.8,
  });
  assert.equal(phone.transition, 'phone_alert');
  assert.equal(phone.sfx, 'notification_pop');

  const heart = planBeatCinematicFx({
    say: 'You feel anxious and alone at midnight.',
    beatIndex: 3,
    totalBeats: 8,
    durationSec: 3.0,
  });
  assert.equal(heart.transition, 'heartbeat_pulse');
  assert.equal(heart.sfx, 'heartbeat_thump');

  const think = planBeatCinematicFx({
    say: 'Why do we overthink every small pause?',
    beatIndex: 2,
    totalBeats: 8,
    durationSec: 2.5,
  });
  assert.equal(think.transition, 'think_focus');
  assert.equal(think.sfx, 'think_chime');

  const shutter = planBeatCinematicFx({
    say: 'But we humans do exactly the opposite.',
    contrastTone: 'wrong',
    beatIndex: 4,
    totalBeats: 8,
    durationSec: 2.5,
  });
  assert.equal(shutter.transition, 'shutter_dip');
  assert.equal(shutter.sfx, 'shutter_blink');

  const resolve = planBeatCinematicFx({
    say: 'Stay close to the people who stay beside you.',
    contrastTone: 'right',
    beatIndex: 7,
    totalBeats: 8,
    durationSec: 3.2,
  });
  assert.equal(resolve.transition, 'warm_bloom');
  assert.equal(resolve.sfx, 'warm_resolve');

  const desat = planBeatCinematicFx({
    say: 'You end up losing the people who are still there.',
    contrastTone: 'none',
    beatIndex: 6,
    totalBeats: 8,
    durationSec: 3.0,
  });
  assert.equal(desat.transition, 'desat_drain');
  assert.equal(desat.sfx, 'bass_drop_soft');
  assert.equal(desat.secondarySfx, 'sigh_wind');

  // Contextual SFX fallbacks
  assert.equal(
    planBeatCinematicFx({ say: 'She grabbed a coffee at the quiet cafe.', beatIndex: 2, totalBeats: 8, durationSec: 2.4 }).sfx,
    'cup_clink',
  );
  assert.equal(
    planBeatCinematicFx({ say: 'Hours pass while counting the minutes.', beatIndex: 2, totalBeats: 8, durationSec: 2.4 }).sfx,
    'clock_tick',
  );
});

test('evaluateCinematicFx produces exact smooth 0.30s dip-to-black curve for finger snap and double-pulse heartbeat', () => {
  const snapPlan = planBeatCinematicFx({
    say: 'Suddenly silence hits the room.',
    beatIndex: 2,
    totalBeats: 8,
    durationSec: 2.4,
  });
  const s0 = evaluateCinematicFx(snapPlan, 0.0, 2.4);
  const sIn = evaluateCinematicFx(snapPlan, 0.04, 2.4);
  const sMid = evaluateCinematicFx(snapPlan, 0.15, 2.4);
  const sOut = evaluateCinematicFx(snapPlan, 0.26, 2.4);
  const sAfter = evaluateCinematicFx(snapPlan, 0.31, 2.4);

  assert.equal(s0.blackoutAlpha, 0);
  assert.ok(sIn.blackoutAlpha > 0.1 && sIn.blackoutAlpha < 0.9, `Expected smooth fade-in at 0.04s, got ${sIn.blackoutAlpha}`);
  assert.equal(sMid.blackoutAlpha, 1, 'Expected solid black hold at mid-blink (0.15s)');
  assert.ok(sOut.blackoutAlpha > 0.1 && sOut.blackoutAlpha < 0.9, `Expected smooth fade-out at 0.26s, got ${sOut.blackoutAlpha}`);
  assert.equal(sAfter.blackoutAlpha, 0, 'Expected blackout completely clear after 0.30s');

  const heartPlan = planBeatCinematicFx({
    say: 'Your heartbeat spikes when fear hits.',
    beatIndex: 3,
    totalBeats: 8,
    durationSec: 2.8,
  });
  const hPeak1 = evaluateCinematicFx(heartPlan, 0.16, 2.8);
  const hDip = evaluateCinematicFx(heartPlan, 0.29, 2.8);
  const hPeak2 = evaluateCinematicFx(heartPlan, 0.42, 2.8);
  assert.ok(hPeak1.zoomOffset > hDip.zoomOffset && hPeak2.zoomOffset > hDip.zoomOffset, 'Heartbeat must create double-beat lub-dub pulse');
});

test('computeKenBurnsTransform stays finite and varies across consecutive beats', () => {
  const styles = ['push_in_slow', 'drift_right', 'pull_out_slow', 'push_in_left', 'drift_left', 'push_in_right'] as const;
  for (const style of styles) {
    const a = computeKenBurnsTransform(style, 0, 1080, 1920);
    const b = computeKenBurnsTransform(style, 1, 1080, 1920);
    for (const v of [a.zoom, a.panX, a.panY, b.zoom, b.panX, b.panY]) {
      assert.ok(Number.isFinite(v), `${style} produced non-finite value`);
    }
    assert.ok(a.zoom >= 1.0 && b.zoom >= 1.0, `${style} zoom must never expose black edges (< 1.0)`);
    assert.ok(
      Math.abs(b.zoom - a.zoom) > 0.02 || Math.abs(b.panX - a.panX) > 20,
      `${style} must provide gentle continuous still-photo camera motion`,
    );
  }
});

test('Unspoken_Standard noir still-photo mode freezes goofy looping limb poses while Untold_Reign legacy rooms remain animated', () => {
  // Noir still mode (roomSetting='conversation_room' / default)
  const noirBeats = sanitizeBeats([
    {
      say: 'He celebrates way too soon in front of everyone.',
      roomSetting: 'conversation_room',
      figures: [
        { who: 'a', pose: 'celebrate', at: 'left', emotion: 'happy' },
        { who: 'b', pose: 'wave', at: 'right', emotion: 'happy' },
      ],
    },
  ]);
  const noirTl = buildSceneTimeline(noirBeats, 'normaal');
  const f12 = computeStageFrame('9:16', noirTl, 12);
  const f28 = computeStageFrame('9:16', noirTl, 28);
  const f44 = computeStageFrame('9:16', noirTl, 44);
  assert.deepEqual(f12.figures[0].geo.leftArm, f28.figures[0].geo.leftArm, 'Noir celebrate pose must stay rock-solid still');
  assert.deepEqual(f28.figures[0].geo.torsoDy, f44.figures[0].geo.torsoDy, 'Noir celebrate pose must not jump up/down');
  assert.deepEqual(f12.figures[1].geo.rightArm, f44.figures[1].geo.rightArm, 'Noir wave pose must not flap continuously');
  assert.equal(f12.figures[0].slideOffset, 0, 'Noir still mode must not slide characters in');

  // Legacy Untold Reign animated room stays live-animated
  assert.ok(LEGACY_ANIMATED_ROOMS.has('throne_room'));
  const reignBeats = sanitizeBeats([
    {
      say: 'The king waves his hand.',
      roomSetting: 'throne_room',
      figures: [{ who: 'a', pose: 'celebrate', at: 'center', emotion: 'happy' }],
    },
  ]);
  const reignTl = buildSceneTimeline(reignBeats, 'normaal');
  const r12 = computeStageFrame('9:16', reignTl, 12);
  const r22 = computeStageFrame('9:16', reignTl, 22);
  assert.notEqual(r12.figures[0].geo.torsoDy, r22.figures[0].geo.torsoDy, 'Legacy Untold Reign room should preserve live motion');
});

test('finger snap triggers directly after intro/hook (beat 1) and at most once per short', () => {
  // Beat 0: Intro/hook
  const hookFx = planBeatCinematicFx({
    say: 'Most people think confidence is loud.',
    beatIndex: 0,
    totalBeats: 6,
    durationSec: 2.8,
  });
  assert.notEqual(hookFx.transition, 'finger_snap_blackout', 'Hook itself should not have finger snap');

  // Beat 1: Immediately after intro/hook -> triggers finger snap blackout + SFX
  const postHookFx = planBeatCinematicFx({
    say: 'It is not. Real confidence is a quiet decision.',
    beatIndex: 1,
    totalBeats: 6,
    durationSec: 2.6,
  });
  assert.equal(postHookFx.transition, 'finger_snap_blackout');
  assert.equal(postHookFx.sfx, 'finger_snap');

  // Beat 2..N: When hasPreviousSnap is true, finger snap is suppressed (max 1 per short)
  const laterBeatFx = planBeatCinematicFx({
    say: 'And suddenly everything snaps into focus.',
    beatIndex: 2,
    totalBeats: 6,
    durationSec: 2.5,
    hasPreviousSnap: true,
  });
  assert.notEqual(laterBeatFx.transition, 'finger_snap_blackout');
  assert.notEqual(laterBeatFx.sfx, 'finger_snap');
});

