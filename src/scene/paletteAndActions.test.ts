import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeArticulatedLegJoints, getPoseGeometry } from './poses';
import { computeStageFrame } from './stageLayout';
import { THUMBNAIL_ACCENTS } from './thumbnailGenerator';
import { buildSceneTimeline, splitScriptToBeats } from './timeline';
import { ALLOWED_POSES, ALLOWED_SCENIC_ACTIONS } from './types';

const ALLOWED_HEX = new Set(['#F4E34A', '#FFFFFF', '#07080C', '#181818', '#262626', '#000000']);

test('Strict 3-color palette enforced in TypeScript renderers and thumbnail accents', () => {
  assert.deepEqual(
    THUMBNAIL_ACCENTS.map((a) => a.hex.toUpperCase()),
    ['#F4E34A', '#FFFFFF'],
  );

  for (const rel of ['src/scene/canvasRenderer.ts', 'src/scene/thumbnailGenerator.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const hexMatches = src.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    const forbiddenHex = hexMatches.filter((h) => !ALLOWED_HEX.has(h.toUpperCase()));
    assert.deepEqual(forbiddenHex, [], `Forbidden hex colors in ${rel}: ${forbiddenHex.join(', ')}`);

    const rgbMatches = [...src.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)];
    const forbiddenRgb = rgbMatches
      .map((m) => `${m[1]},${m[2]},${m[3]}`)
      .filter((rgb) => !['244,227,74', '255,255,255', '7,8,12', '24,24,24', '38,38,38', '0,0,0'].includes(rgb));
    assert.deepEqual(forbiddenRgb, [], `Forbidden RGB colors in ${rel}: ${forbiddenRgb.join(', ')}`);
  }
});

test('All poses produce valid finite limb geometry and sit_think starts seated', () => {
  assert.equal(ALLOWED_POSES.length, 44);
  assert.equal(ALLOWED_SCENIC_ACTIONS.length, 8);

  for (const pose of ALLOWED_POSES) {
    const g0 = getPoseGeometry(pose, 0);
    const g18 = getPoseGeometry(pose, 18);
    for (const key of ['leftLeg', 'rightLeg', 'leftArm', 'rightArm'] as const) {
      for (const n of g0[key]) {
        assert.ok(Number.isFinite(n), `${pose} frame 0 ${key} has non-finite coord`);
      }
      for (const n of g18[key]) {
        assert.ok(Number.isFinite(n), `${pose} frame 18 ${key} has non-finite coord`);
      }
    }
  }

  const sitF0 = getPoseGeometry('sit_think', 0);
  assert.ok((sitF0.torsoDy ?? 0) >= 35, `sit_think torsoDy at frame 0 must stay aligned (${sitF0.torsoDy})`);
});

test('Articulated knees never cross inward like an X on standing or seated poses', () => {
  const walkingPoses = new Set(['walk_toward', 'walk_away', 'climb_stairs', 'walk_and_punch']);
  for (const pose of ALLOWED_POSES) {
    if (walkingPoses.has(pose)) continue;
    for (const frame of [0, 12, 24, 48]) {
      const geo = getPoseGeometry(pose, frame);
      const rad = ((geo.torsoRotate ?? 0) * Math.PI) / 180;
      const dx = geo.torsoDx ?? 0;
      const dy = geo.torsoDy ?? 0;
      const lHipX = dx - 13 * Math.cos(rad);
      const lHipY = -114 + dy - 13 * Math.sin(rad);
      const rHipX = dx + 13 * Math.cos(rad);
      const rHipY = -114 + dy + 13 * Math.sin(rad);

      const left = computeArticulatedLegJoints(pose, 'left', lHipX, lHipY, geo.leftLeg[2], geo.leftLeg[3]);
      const right = computeArticulatedLegJoints(pose, 'right', rHipX, rHipY, geo.rightLeg[2], geo.rightLeg[3]);
      assert.ok(
        left.kneeX < right.kneeX - 10,
        `${pose} f=${frame}: knees crossed or too close (left=${left.kneeX.toFixed(1)}, right=${right.kneeX.toFixed(1)})`,
      );
      if (pose === 'stop_hand' || pose === 'idle') {
        assert.ok(
          Math.abs(left.kneeX - left.footX) < 10 && Math.abs(right.kneeX - right.footX) < 10,
          `${pose} standing legs must stay natural/straight (left=${left.kneeX.toFixed(1)} vs ${left.footX.toFixed(1)})`,
        );
      }
      if (pose === 'sit_think') {
        assert.ok(
          left.kneeX < -30 && right.kneeX > 30,
          `sit_think knees should flare symmetrically outward (left=${left.kneeX.toFixed(1)}, right=${right.kneeX.toFixed(1)})`,
        );
      }
    }
  }
});

test('Behavioral phrase matcher assigns exaggerated visual actions and scenic props', () => {
  const cases: Array<{
    text: string;
    check: (beats: ReturnType<typeof splitScriptToBeats>) => void;
  }> = [
    {
      text: 'Afval op straat gooien uit onverantwoordelijkheid.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'litter_trash') && b.scenicAction === 'trash_bin'));
      },
    },
    {
      text: 'Geen controle hebben over jezelf en iemand slaan.',
      check: (beats) => {
        assert.ok(
          beats.some(
            (b) =>
              b.figures.some((f) => f.pose === 'walk_and_punch' || f.pose === 'punch') &&
              b.figures.some((f) => f.pose === 'fall_shock' || f.pose === 'step_back'),
          ),
        );
      },
    },
    {
      text: 'Boos schreeuwen tegen een groep mensen aan tafel.',
      check: (beats) => {
        assert.ok(
          beats.some(
            (b) =>
              b.scenicAction === 'table_group' &&
              b.figures.some((f) => f.pose === 'shout' && f.emotion === 'angry' && (f.scale ?? 1) >= 1.4),
          ),
        );
      },
    },
    {
      text: 'Steeds op je telefoon kijken en iemand negeren.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'scroll_phone') && b.scenicAction === 'phone_glow'));
      },
    },
    {
      text: 'Mensen manipuleren via schuldgevoel.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'pull_strings') && b.scenicAction === 'puppet_strings'));
      },
    },
    {
      text: 'Een masker opzetten en glimlachen terwijl je liegt.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'wear_mask')));
      },
    },
    {
      text: 'De hele nacht piekeren over één fout.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.emotion === 'overwhelmed' || f.fx === 'overthink_spiral')));
      },
    },
    {
      text: 'Jezelf klein maken en iedereen maar pleasen.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'cower_small')));
      },
    },
    {
      text: 'Opscheppen om je beter te voelen dan anderen.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'brag_tall') && b.scenicAction === 'pedestal'));
      },
    },
    {
      text: 'Achter iemands rug stiekem roddelen.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'gossip_whisper') && b.scenicAction === 'gossip_arcs'));
      },
    },
    {
      text: 'Alles uitstellen tot het te laat is.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.scenicAction === 'clock_giant'));
      },
    },
    {
      text: 'Je alleen en verdrietig voelen in de stilte.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.pose === 'slump_sad' && f.emotion === 'sad')));
      },
    },
    {
      text: 'Stapelverliefd staren met vlinders in je buik.',
      check: (beats) => {
        assert.ok(beats.some((b) => b.figures.some((f) => f.emotion === 'in_love')));
      },
    },
  ];

  for (const tc of cases) {
    const beats = splitScriptToBeats(tc.text);
    assert.ok(beats.length >= 1, `No beats produced for "${tc.text}"`);
    tc.check(beats);

    // Stage layout should compute cleanly without throwing
    const tl = buildSceneTimeline(beats, 'normaal');
    const stage = computeStageFrame('9:16', tl, 15);
    assert.ok(stage.figures.length >= 1);
  }
});
