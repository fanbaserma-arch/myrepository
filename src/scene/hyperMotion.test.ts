import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_MOTION_CARD_KINDS,
  ALLOWED_STYLE_PALETTES,
  applyUnspokenStyleToBeats,
  DEFAULT_UNSPOKEN_STYLE,
  evaluateMotionCardState,
  MOTION_PALETTES,
  paceToVideoTempo,
  sanitizeMotionCard,
  sanitizeStylePalette,
  sanitizeUnspokenStyleProfile,
} from './hyperMotion';
import { sanitizeBeats } from './timeline';

test('My Style profile sanitizer validates modes, palettes, pace, and defaults to 100% coded Studio Light', () => {
  const def = sanitizeUnspokenStyleProfile(null);
  assert.deepEqual(def, DEFAULT_UNSPOKEN_STYLE);
  assert.equal(def.visualMode, 'motion_graphics');
  assert.equal(def.palette, 'studio_light');

  const custom = sanitizeUnspokenStyleProfile({
    name: '  Violet Reels  ',
    visualMode: 'hybrid',
    palette: 'violet_glass',
    pace: 'cinematic',
    enableCinematicFx: false,
    voice: 'en-GB-ThomasNeural',
  });
  assert.equal(custom.name, 'Violet Reels');
  assert.equal(custom.visualMode, 'hybrid');
  assert.equal(custom.palette, 'violet_glass');
  assert.equal(custom.pace, 'cinematic');
  assert.equal(custom.enableCinematicFx, false);
  assert.equal(custom.voice, 'en-GB-ThomasNeural');

  const invalid = sanitizeUnspokenStyleProfile({
    visualMode: 'paid_api_magic',
    palette: 'neon_pink',
    pace: 'turbo',
  });
  assert.equal(invalid.visualMode, 'motion_graphics');
  assert.equal(invalid.palette, 'studio_light');
  assert.equal(invalid.pace, 'snappy');
  assert.equal(paceToVideoTempo('snappy'), 'snel');
  assert.equal(paceToVideoTempo('cinematic'), 'normaal');
  assert.equal(paceToVideoTempo('calm'), 'rustig');
});

test('All 4 palettes expose complete color tokens including Studio Light', () => {
  assert.equal(ALLOWED_STYLE_PALETTES.length, 4);
  for (const key of ALLOWED_STYLE_PALETTES) {
    assert.equal(sanitizeStylePalette(key), key);
    const pal = MOTION_PALETTES[key];
    assert.ok(pal.bgTop.startsWith('#'));
    assert.ok(pal.accent.startsWith('#'));
    assert.ok(pal.textPrimary.startsWith('#'));
    assert.ok(pal.surfaceSubtle.length > 0);
    assert.ok(pal.positiveAccent.startsWith('#'));
  }
  assert.equal(MOTION_PALETTES.studio_light.isLight, true);
  assert.equal(MOTION_PALETTES.violet_glass.isLight, false);
  assert.equal(sanitizeStylePalette('unknown'), undefined);
});

test('sanitizeMotionCard accepts all 10 HyperFrames templates including new action/hero/pipeline/receipt fields', () => {
  assert.equal(sanitizeMotionCard(null), undefined);
  assert.equal(sanitizeMotionCard({ kind: '3d_explosion', title: 'Bad' }), undefined);
  assert.equal(sanitizeMotionCard({ kind: 'notification', title: '   ' }), undefined);
  assert.equal(ALLOWED_MOTION_CARD_KINDS.length, 10);

  for (const kind of ALLOWED_MOTION_CARD_KINDS) {
    const cleaned = sanitizeMotionCard({
      kind,
      eyebrow: 'PSYCHOLOGY',
      title: 'Why silence commands respect',
      body: 'Wait three seconds before answering.',
      meta: 'now',
      actionBefore: 'React fast',
      actionAfter: 'Stay silent',
      highlightWord: 'FREE',
      items: [
        { label: 'Step 1', detail: 'Pause' },
        { label: 'Step 2', detail: 'Hold eye contact' },
        { label: 'Step 3', detail: 'Speak once' },
      ],
      wrongLabel: 'MOST PEOPLE',
      wrongText: 'Fill every quiet second.',
      rightLabel: 'HIGH STANDARD',
      rightText: 'Let silence do the work.',
      statValue: 87,
      statSuffix: '%',
      statProgress: 0.87,
      variant: 'full_card',
      palette: 'studio_light',
    });
    assert.ok(cleaned, `Expected ${kind} to sanitize cleanly`);
    assert.equal(cleaned.kind, kind);
    assert.equal(cleaned.palette, 'studio_light');
    assert.equal(cleaned.variant, 'full_card');
    assert.equal(cleaned.actionBefore, 'React fast');
    assert.equal(cleaned.actionAfter, 'Stay silent');
    assert.equal(cleaned.highlightWord, 'FREE');
    assert.equal(cleaned.items?.length, 3);
  }
});

test('evaluateMotionCardState progresses deterministically including ui_action cursor click state', () => {
  const spec = {
    kind: 'ui_action' as const,
    title: 'Code to video engine',
    statValue: 100,
    statProgress: 0.8,
    items: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
  };
  const s0 = evaluateMotionCardState(spec, 0);
  const s30 = evaluateMotionCardState(spec, 0.3);
  const s50 = evaluateMotionCardState(spec, 0.5);
  const s80 = evaluateMotionCardState(spec, 0.8);
  const s100 = evaluateMotionCardState(spec, 1);

  assert.equal(s0.counterValue, 0);
  assert.equal(s0.enter, 0);
  assert.equal(s0.activeStepCount, 0);
  assert.equal(s30.cursorClicked, false);
  assert.ok(s30.cursorT > 0);
  assert.ok(s50.counterValue > 60 && s50.counterValue < 100);
  assert.equal(s50.enter, 1);
  assert.equal(s50.cursorClicked, false);
  assert.equal(s80.cursorClicked, true);
  assert.ok(s80.clickRipple > 0.99);
  assert.equal(Math.round(s100.counterValue), 100);
  assert.ok(Math.abs(s100.barProgress - 0.8) < 1e-6);
  assert.equal(s100.activeStepCount, 3);
  assert.ok(s100.strikeProgress > 0.99);
  assert.ok(s100.checkProgress > 0.99);
});

test('applyUnspokenStyleToBeats converts beats to pure full-card coded graphics without illustrations', () => {
  const raw = [
    { say: 'Stop reacting to every noise.', title: 'HOLD SILENCE', sceneImageId: 'gate_leaving', contrastTone: 'wrong' },
    { say: 'Pause three seconds before speaking.', title: 'THE PAUSE', sceneImageId: 'bed_phone', contrastTone: 'right' },
  ];
  const coded = applyUnspokenStyleToBeats(raw, DEFAULT_UNSPOKEN_STYLE);
  assert.equal(coded.length, 2);
  assert.equal(coded[0].sceneImageId, undefined);
  assert.equal(coded[0].stylePalette, 'studio_light');
  assert.equal(coded[0].motionCard?.variant, 'full_card');
  assert.equal(coded[0].motionCard?.palette, 'studio_light');
  assert.equal(coded[0].motionCard?.kind, 'comparison');
  assert.equal(coded[1].motionCard?.kind, 'receipt_scroll');

  const illustrated = applyUnspokenStyleToBeats(raw, {
    ...DEFAULT_UNSPOKEN_STYLE,
    visualMode: 'illustrated',
    palette: 'noir_amber',
  });
  assert.equal(illustrated[0].motionCard, undefined);
  assert.equal(illustrated[0].sceneImageId, 'gate_leaving');
});

test('motionCard and stylePalette survive sanitizeBeats intact', () => {
  const sanitized = sanitizeBeats([
    {
      say: 'When someone leaves quietly, notice who stays.',
      title: 'WHO STAYS',
      figures: [{ who: 'a', pose: 'think', at: 'center' }],
      sceneImageId: 'gate_leaving',
      stylePalette: 'studio_light',
      motionCard: {
        kind: 'ui_action',
        eyebrow: 'UNSPOKEN RULE',
        title: 'Switch mode',
        actionBefore: 'Paid APIs',
        actionAfter: 'Coded €0/mnd',
        highlightWord: 'FREE',
        variant: 'full_card',
        palette: 'studio_light',
      },
      manualOverride: true,
    },
  ]);

  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].sceneImageId, 'gate_leaving');
  assert.equal(sanitized[0].stylePalette, 'studio_light');
  assert.equal(sanitized[0].motionCard?.kind, 'ui_action');
  assert.equal(sanitized[0].motionCard?.variant, 'full_card');
  assert.equal(sanitized[0].motionCard?.palette, 'studio_light');
  assert.equal(sanitized[0].motionCard?.actionBefore, 'Paid APIs');
  assert.equal(sanitized[0].motionCard?.actionAfter, 'Coded €0/mnd');
  assert.equal(sanitized[0].motionCard?.highlightWord, 'FREE');
});
