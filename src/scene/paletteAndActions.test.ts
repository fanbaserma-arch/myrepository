import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeArticulatedLegJoints, getPoseGeometry } from './poses';
import { computeStageFrame } from './stageLayout';
import { THUMBNAIL_ACCENTS } from './thumbnailGenerator';
import { buildSceneTimeline, splitScriptToBeats, writeGrammaticalSceneHeadline } from './timeline';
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

test('Scene headlines derive from actual script content instead of READ THE ROOM or AVOID THIS TRAP', () => {
  const customLines: Array<[string, RegExp]> = [
    ['Stop even en kijk naar je eigen reactie terwijl de ander terugdeinst.', /REACTIE|TERUGDEINST|KIJK/i],
    ['Afval op straat gooien uit onverantwoordelijkheid.', /ONVERANTWOORD|AFVAL/i],
    ['Mensen vergeten altijd kleine signalen op te merken.', /KLEINE SIGNALEN|VERGETEN|SIGNALEN/i],
    ['Always watch how someone treats strangers at dinner.', /TREATS STRANGERS|ALWAYS WATCH|DINNER/i],
    ['Hij verbergt zijn fouten achter een mooie glimlach.', /MOOIE GLIMLACH|ZIJN FOUTEN|VERBERGT/i],
  ];

  for (const [line, expectedWordRe] of customLines) {
    const headline = writeGrammaticalSceneHeadline(line, 'warning', 'tense');
    assert.doesNotMatch(headline, /READ THE ROOM|AVOID THIS TRAP|HOUD DE REGIE|PAS OP HIERMEE/);
    assert.match(headline, expectedWordRe, `Headline "${headline}" should reflect sentence "${line}"`);
    const words = headline.split(/\s+/).filter(Boolean);
    assert.ok(words.length >= 2 && words.length <= 5, `Headline "${headline}" should be 2-5 words`);
  }

  const beats = splitScriptToBeats(
    'Mensen vergeten altijd kleine signalen op te merken. Hij verbergt zijn fouten achter een mooie glimlach.',
  );
  for (const beat of beats) {
    if (beat.title) {
      assert.doesNotMatch(beat.title, /READ THE ROOM|AVOID THIS TRAP/);
    }
  }
});

test('Door slams and openings match reliably, render a visible scenic door prop, and place partner on outside right', () => {
  const slamScript = 'Hij gooit keihard de deur dicht voor haar neus. Bij het dichtgooien van de deur valt alles stil.';
  const slamBeats = splitScriptToBeats(slamScript);
  assert.ok(slamBeats.length >= 2);
  for (const b of slamBeats) {
    assert.ok(
      b.figures.some((f) => f.pose === 'door_slam'),
      `Expected door_slam pose for "${b.say}", got ${b.figures.map((f) => f.pose).join(',')}`,
    );
    assert.ok(b.figures.length === 2, `Expected 2 figures on door_slam beat "${b.say}"`);
  }

  const slamTl = buildSceneTimeline(slamBeats, 'normaal');
  const slamStage = computeStageFrame('9:16', slamTl, 18);
  assert.equal(slamStage.scenicProp?.kind, 'door_closed');
  assert.equal(slamStage.figures.length, 2);
  assert.ok(slamStage.figures[0].x < slamStage.scenicProp.x, 'Door slammer should stand left of the door');
  assert.ok(slamStage.figures[1].x > slamStage.scenicProp.x, 'Locked-out partner should stand outside right of the door');

  const openBeats = splitScriptToBeats('Zij doet de deur open voor een nieuw begin.');
  assert.ok(openBeats[0]?.figures.some((f) => f.pose === 'open_door'));
  const openStage = computeStageFrame('9:16', buildSceneTimeline(openBeats, 'normaal'), 18);
  assert.equal(openStage.scenicProp?.kind, 'door_open');
  assert.notEqual(openStage.camera, 'overhead');
  assert.notEqual(openStage.camera, 'close_up_eyes');
});

test('Solo punch and walk_and_punch automatically spawn an opponent and impact ring in computeStageFrame', () => {
  for (const punchPose of ['punch', 'walk_and_punch'] as const) {
    const manualBeats = [
      {
        say: 'Hij haalt uit met een vuist.',
        title: 'STOP DIT GEWELD',
        figures: [{ who: 'a' as const, pose: punchPose, at: 'center' as const, emotion: 'angry' as const }],
      },
    ];
    const tl = buildSceneTimeline(manualBeats, 'normaal');
    const impactFrame = punchPose === 'walk_and_punch' ? 38 : 16;
    const stage = computeStageFrame('9:16', tl, impactFrame);
    assert.equal(stage.figures.length, 2, `${punchPose} must render two fighting figures`);
    assert.equal(stage.figures[1].fig.pose, 'fall_shock');
    assert.ok(stage.figures[0].facing !== stage.figures[1].facing, 'Fighters should face each other');
    assert.equal(stage.interactionEffect?.kind, 'impact_ring');
  }
});

test('Multi-situation script chooses varied poses and camera angles instead of repeating the same defaults', () => {
  const richScript = [
    'Hij haalt keihard uit met zijn vuist.',
    'Ze draait zich walgend om en zet een grens.',
    'Daarna gooit hij woedend de deur dicht.',
    'Soms moet je even stoppen en tot tien tellen.',
    'Wie echte discipline toont loopt zelf de trap op.',
    'Uiteindelijk kijkt ze ontspannen met liefde in haar ogen.',
  ].join(' ');
  const beats = splitScriptToBeats(richScript);
  assert.ok(beats.length >= 6);

  const primaryPoses = beats.map((b) => b.figures[0]?.pose);
  assert.ok(new Set(primaryPoses).size >= 5, `Expected at least 5 distinct poses, got: ${primaryPoses.join(', ')}`);
  for (let i = 1; i < primaryPoses.length; i++) {
    assert.notEqual(primaryPoses[i], primaryPoses[i - 1], `Adjacent beats ${i - 1} and ${i} repeated pose ${primaryPoses[i]}`);
  }

  const cameras = new Set(beats.map((b) => b.camera ?? 'normal'));
  assert.ok(cameras.size >= 2, `Expected varied camera angles, got: ${[...cameras].join(', ')}`);
});

