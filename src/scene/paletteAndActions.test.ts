import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeArticulatedLegJoints, getPoseGeometry, sanitizePose } from './poses';
import { drawPictogramFigureToContext, renderStageToCanvas } from './canvasRenderer';
import { computeStageFrame, STAGE_BG_COLOR } from './stageLayout';
import { THUMBNAIL_ACCENTS } from './thumbnailGenerator';
import {
  alignBeatChoreographyToSentence,
  buildSceneTimeline,
  isDarkPsychologyText,
  sanitizeBeats,
  splitScriptToBeats,
  writeGrammaticalSceneHeadline,
} from './timeline';
import { repairBeatsForQualityGate } from './exportQualityGate';
import { ALLOWED_POSES, ALLOWED_SCENIC_ACTIONS, Beat } from './types';

const ALLOWED_HEX = new Set(['#F4E34A', '#FFFFFF', '#07080C', '#040406', '#181818', '#262626', '#000000', '#A855F7']);

test('Strict 3-color palette enforced in TypeScript renderers and thumbnail accents', () => {
  assert.deepEqual(
    THUMBNAIL_ACCENTS.map((a) => a.hex.toUpperCase()),
    ['#F4E34A', '#A855F7', '#FFFFFF'],
  );

  for (const rel of ['src/scene/canvasRenderer.ts', 'src/scene/thumbnailGenerator.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const hexMatches = src.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    const forbiddenHex = hexMatches.filter((h) => !ALLOWED_HEX.has(h.toUpperCase()));
    assert.deepEqual(forbiddenHex, [], `Forbidden hex colors in ${rel}: ${forbiddenHex.join(', ')}`);

    const rgbMatches = [...src.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)];
    const forbiddenRgb = rgbMatches
      .map((m) => `${m[1]},${m[2]},${m[3]}`)
      .filter((rgb) => !['244,227,74', '255,255,255', '7,8,12', '4,4,6', '24,24,24', '38,38,38', '0,0,0', '168,85,247', '255,200,96', '255,165,52', '232,90,58'].includes(rgb));
    assert.deepEqual(forbiddenRgb, [], `Forbidden RGB colors in ${rel}: ${forbiddenRgb.join(', ')}`);
  }
});

test('All poses produce valid finite limb geometry and sit_think starts seated', () => {
  assert.equal(ALLOWED_POSES.length, 52);
  assert.ok(!(ALLOWED_POSES as readonly string[]).includes('nod'));
  assert.ok((ALLOWED_POSES as readonly string[]).includes('smile'));
  assert.ok((ALLOWED_POSES as readonly string[]).includes('scared'));
  assert.equal(ALLOWED_SCENIC_ACTIONS.length, 10);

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
    {
      text: 'Hij gaat op de knieën smeken om vergiffenis.',
      check: (beats) => {
        assert.ok(
          beats.some((b) => b.figures.some((f) => f.pose === 'beg' && f.emotion === 'pleading')),
          'Expected Dutch begging sentence to trigger beg + pleading',
        );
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

test('Other-person speech & thoughts attribute to b with thought cloud on think lines and never emit contradicting retreat poses on warm beats', () => {
  const thoughtBeat = splitScriptToBeats('Someone is deciding whether they like you.')[0];
  assert.ok(thoughtBeat);
  const tlThought = buildSceneTimeline([thoughtBeat], 'normaal');
  const stageThought = computeStageFrame('9:16', tlThought, 6);
  assert.equal(stageThought.figures.length, 1);
  assert.equal(stageThought.bystanders.length, 3);
  assert.ok(stageThought.bystanders.every((bg) => bg.color === '#FFFFFF'), 'Expected white group for "they"');
  const bThought = stageThought.figures.find((f) => f.fig.who === 'b');
  assert.ok(bThought, 'Expected b (white you) to be spawned on stage');
  assert.equal(bThought.isTalking, false, 'Thinking figure must not open mouth as talking');
  assert.notEqual(bThought.fig.fx, 'sound_waves');
  assert.equal(stageThought.bubbles[0]?.who, 'b');
  assert.equal(stageThought.bubbles[0]?.style, 'thought');

  const speechBeat = splitScriptToBeats('Someone says, "I just got back from Japan."')[0];
  assert.ok(speechBeat);
  const tlSpeech = buildSceneTimeline([speechBeat], 'normaal');
  const stageSpeech = computeStageFrame('9:16', tlSpeech, 6);
  const bSpeech = stageSpeech.figures.find((f) => f.fig.who === 'b');
  assert.ok(bSpeech, 'Expected b to be spawned for someone speech');
  assert.equal(bSpeech.isTalking, true);
  assert.equal(bSpeech.fig.fx, 'sound_waves');
  assert.equal(stageSpeech.bubbles[0]?.who, 'b');
  assert.equal(stageSpeech.bubbles[0]?.style, 'normal');

  for (const warmLine of [
    'She warms up and starts liking you more.',
    'A small mistake makes a skilled person feel human.',
  ]) {
    const warmBeats = splitScriptToBeats(warmLine);
    assert.ok(warmBeats.length >= 1);
    for (const warmBeat of warmBeats) {
      for (const fig of warmBeat.figures) {
        assert.ok(
          !['step_back', 'walk_away', 'arms_crossed', 'turn_away'].includes(fig.pose),
          `Unexpected retreating/closed pose ${fig.pose} on warm beat "${warmBeat.say}"`,
        );
      }
      assert.notEqual(warmBeat.prop, 'broken_heart');
    }
  }
});

test('Canvas renderer draws all 4 girl silhouette views (front, left, right, back) and thought clouds without errors or outer black border', () => {
  const ops: Array<{ op: string; strokeStyle?: string; globalCompositeOperation?: string }> = [];
  const makeMockCtx = () =>
    new Proxy(
      {
        canvas: { width: 1080, height: 1920 },
        fillStyle: '#07080c',
        strokeStyle: '#FFFFFF',
        globalCompositeOperation: 'source-over',
        lineWidth: 1,
        lineCap: 'round',
        lineJoin: 'round',
        globalAlpha: 1,
        font: '400 24px sans-serif',
        textAlign: 'center',
        textBaseline: 'middle',
        stroke() {
          ops.push({
            op: 'stroke',
            strokeStyle: String((this as { strokeStyle?: string }).strokeStyle ?? ''),
            globalCompositeOperation: String((this as { globalCompositeOperation?: string }).globalCompositeOperation ?? ''),
          });
        },
        fill() {
          ops.push({
            op: 'fill',
            globalCompositeOperation: String((this as { globalCompositeOperation?: string }).globalCompositeOperation ?? ''),
          });
        },
        createLinearGradient: () => ({ addColorStop: () => undefined }),
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        measureText: (t: string) => ({ width: t.length * 14 }),
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
          return () => undefined;
        },
        set(target, prop, value) {
          (target as Record<string | symbol, unknown>)[prop] = value;
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;

  const mockCtx = makeMockCtx();
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 1080,
      height: 1920,
      getContext: () => makeMockCtx(),
    }),
  };

  try {
    const views = [
      { pose: 'explain' as const, facing: 1 as const, bubble: { who: 'b' as const, text: 'Deciding...', style: 'thought' as const } },
      { pose: 'walk_toward' as const, facing: 1 as const, bubble: { who: 'b' as const, text: 'Japan!', style: 'normal' as const } },
      { pose: 'lean_in' as const, facing: -1 as const, bubble: { who: 'a' as const, text: 'Tell me more', style: 'question' as const } },
      { pose: 'turn_away' as const, facing: -1 as const, bubble: { who: 'b' as const, text: 'Walking away', style: 'thought' as const } },
    ];

    for (const v of views) {
      drawPictogramFigureToContext(mockCtx, {
        x: 540,
        y: 1100,
        scale: 1,
        pose: v.pose,
        emotion: 'curious',
        gender: 'girl',
        facing: v.facing,
        isMain: false,
      });

      const tl = buildSceneTimeline(
        [
          {
            say: 'Someone thinks quietly.',
            title: 'TESTING ALL VIEWS',
            figures: [
              { who: 'a', at: 'left', pose: 'explain', emotion: 'confident', gender: 'boy' },
              { who: 'b', at: 'right', pose: v.pose, emotion: 'curious', gender: 'girl' },
            ],
            speechBubbles: [v.bubble],
          },
        ],
        'normaal',
      );
      renderStageToCanvas(mockCtx, '9:16', tl, 8);
    }

    assert.ok(
      ops.some((o) => o.op === 'stroke' && o.globalCompositeOperation === 'destination-out'),
      'Expected destination-out transparent cutout strokes on girl arms / back ponytail',
    );
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

test('their brain asks routes to person b as thought cloud, and 5-habits cues match script semantics', () => {
  const brainBeats = splitScriptToBeats(
    'Franklin asked a rival to lend him a rare book, and the man warmed up to him. One explanation: their brain asks, "Why am I helping this person?" and answers, "Maybe I like them."',
  );
  const brainLead = brainBeats.find((b) => b.say.includes('their brain asks'));
  assert.ok(brainLead, 'Expected lead-in beat for "their brain asks"');
  const brainBeat = brainBeats.find((b) => b.say.includes('Why am I helping this person?'));
  assert.ok(brainBeat, 'Expected standalone quote beat for "Why am I helping this person?"');
  assert.notEqual(brainLead, brainBeat);
  const bFig = brainBeat.figures.find((f) => f.who === 'b');
  assert.ok(bFig, 'Expected figure b on "Why am I helping this person?"');
  assert.equal(bFig.pose, 'think');
  assert.equal(bFig.emotion, 'curious');
  assert.notEqual(bFig.fx, 'sound_waves');
  assert.equal(brainBeat.speechBubbles?.[0]?.who, 'b');
  assert.equal(brainBeat.speechBubbles?.[0]?.style, 'thought');

  const habits = splitScriptToBeats(
    'Someone is deciding whether they like you. Here are five habits worth trying. You spill your coffee in a meeting. Your instinct is to panic. So send that message. Don\'t reject yourself on their behalf.',
  );
  const deciding = habits.find((b) => b.say.includes('deciding whether'));
  assert.equal(deciding?.figures.find((f) => f.who === 'b')?.pose, 'think');

  const worth = habits.find((b) => b.say.includes('worth trying'));
  assert.notEqual(worth?.prop, 'money');

  const sendMsg = habits.find((b) => b.say.includes('send that message'));
  assert.equal(sendMsg?.figures.find((f) => f.who === 'a')?.pose, 'scroll_phone');
  assert.equal(sendMsg?.prop, 'phone');

  const noReject = habits.find((b) => b.say.includes('reject yourself'));
  assert.notEqual(noReject?.figures.find((f) => f.who === 'a')?.pose, 'step_back');
  assert.notEqual(noReject?.figures.find((f) => f.who === 'a')?.pose, 'cower_small');
});

test('manualOverride preserves user edits across sanitizeBeats, alignBeatChoreographyToSentence, repairBeatsForQualityGate, and computeStageFrame', () => {
  const manualBeat: Beat = {
    say: 'She warms up and starts liking you more.',
    title: 'CUSTOM USER TITLE',
    prop: 'broken_heart',
    manualOverride: true,
    figures: [
      { who: 'a', pose: 'step_back', at: 'center', emotion: 'sad', gender: 'boy' },
    ],
    speechBubbles: [],
  };

  // alignBeatChoreographyToSentence must leave manualOverride untouched
  const aligned = alignBeatChoreographyToSentence(manualBeat);
  assert.deepEqual(aligned, manualBeat);

  // sanitizeBeats must preserve manualOverride, solo figure A, custom pose/emotion/prop, and empty speechBubbles
  const sanitized = sanitizeBeats([manualBeat]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].manualOverride, true);
  assert.equal(sanitized[0].prop, 'broken_heart');
  assert.equal(sanitized[0].figures.length, 1);
  assert.equal(sanitized[0].figures[0].pose, 'step_back');
  assert.equal(sanitized[0].figures[0].emotion, 'sad');
  assert.deepEqual(sanitized[0].speechBubbles, []);

  // repairBeatsForQualityGate must NOT overwrite manualOverride beats
  const repaired = repairBeatsForQualityGate([manualBeat]);
  assert.equal(repaired[0].manualOverride, true);
  assert.equal(repaired[0].figures.length, 1);
  assert.equal(repaired[0].figures[0].pose, 'step_back');
  assert.equal(repaired[0].prop, 'broken_heart');
  assert.deepEqual(repaired[0].speechBubbles, []);

  // computeStageFrame must NOT auto-spawn figure B or re-add speech bubbles when manualOverride is true
  const tl = buildSceneTimeline(sanitized, 'normaal');
  const stage = computeStageFrame('9:16', tl, 6);
  assert.equal(stage.figures.length, 1);
  assert.equal(stage.figures[0].fig.who, 'a');
  assert.equal(stage.figures[0].fig.pose, 'step_back');
  assert.deepEqual(stage.bubbles, []);

  // Also test solo A with explicit dialogue text + manualOverride keeps bubbles cleared & no B spawned
  const manualDlg: Beat = {
    say: 'Someone says, "I just got back from Japan."',
    manualOverride: true,
    figures: [{ who: 'a', pose: 'smile', at: 'center', emotion: 'relaxed', gender: 'boy' }],
    speechBubbles: [],
  };
  const stageDlg = computeStageFrame('9:16', buildSceneTimeline(sanitizeBeats([manualDlg]), 'normaal'), 6);
  assert.equal(stageDlg.figures.length, 1);
  assert.deepEqual(stageDlg.bubbles, []);
});

test('Automatic role detection assigns he/she to c, you to b, they to white group, and never misparses "steps back" as stairs', () => {
  const pullsAway = splitScriptToBeats('She pulls away and looks uneasy.')[0];
  const cPull = pullsAway?.figures.find((f) => f.who === 'c');
  assert.ok(cPull, 'Expected third-person figure c for "She pulls away"');
  assert.equal(cPull.gender, 'girl');
  assert.ok(['step_back', 'walk_away', 'turn_away'].includes(cPull.pose), `Unexpected c pose: ${cPull.pose}`);

  const stepsBack = splitScriptToBeats('The other person feels pressured and steps back.')[0];
  assert.notEqual(stepsBack?.prop, 'stairs', '"steps back" must never trigger stairs prop');
  assert.ok(stepsBack?.figures.every((f) => f.pose !== 'climb_stairs'), '"steps back" must never trigger climb_stairs');
  const bStep = stepsBack?.figures.find((f) => f.who === 'b');
  assert.ok(bStep, 'Expected figure b for "The other person ... steps back"');
  assert.ok(['step_back', 'walk_away', 'turn_away'].includes(bStep.pose), `Expected retreat pose for b, got ${bStep.pose}`);

  const listener = splitScriptToBeats('Your listener may connect that word with you.')[0];
  assert.ok(listener?.figures.some((f) => f.who === 'b'), 'Expected figure b for "Your listener"');

  const warmsUp = splitScriptToBeats('She warms up and starts smiling.')[0];
  const cWarm = warmsUp?.figures.find((f) => f.who === 'c');
  assert.ok(cWarm, 'Expected third-person figure c for "She warms up"');
  assert.ok(!['step_back', 'walk_away', 'turn_away', 'arms_crossed'].includes(cWarm.pose), `Unexpected retreat pose ${cWarm.pose}`);

  const theyThink = splitScriptToBeats('They think you are confident.')[0];
  assert.equal(theyThink?.bystanderGroup?.tone, 'white', 'Expected white group for "They"');
  const bThink = theyThink?.figures.find((f) => f.who === 'b');
  assert.ok(bThink, 'Expected white figure b for "you"');
  assert.equal(bThink.pose, 'think');

  const talking = splitScriptToBeats("And once they're talking, don't waste it.")[0];
  assert.equal(talking?.bystanderGroup?.tone, 'white', 'Expected white group for "they\'re"');
  assert.equal(talking?.figures.length, 0, 'Pure "they" beat should show white group cleanly');

  const nlWalk = splitScriptToBeats('Zij loopt weg omdat je te veel praat.')[0];
  const cNl = nlWalk?.figures.find((f) => f.who === 'c');
  const bNl = nlWalk?.figures.find((f) => f.who === 'b');
  assert.ok(cNl, 'Expected third-person figure c for "Zij loopt weg"');
  assert.ok(bNl, 'Expected white figure b for "je"');
  assert.equal(cNl.pose, 'walk_away');
});

test('Character 2 boy gender persists across romantic scripts, sanitizeBeats, and repairBeatsForQualityGate', () => {
  assert.equal(sanitizePose('nod'), 'listen');
  const script = 'Love makes you nervous around him. She warns you to stay calm.';
  const opts = { defaultPrimaryGender: 'boy' as const, defaultSecondaryGender: 'boy' as const };
  const split = splitScriptToBeats(script, opts);
  const sanitized = sanitizeBeats(split, opts);
  const repaired = repairBeatsForQualityGate(sanitized, script, opts);
  for (const b of repaired) {
    for (const f of b.figures) {
      if (f.who === 'c' && /\b(?:she|zij|haar)\b/i.test(b.say)) {
        assert.equal(f.gender, 'girl', `Expected literal "She" third-person c to be girl on "${b.say}"`);
      } else {
        assert.equal(f.gender, 'boy', `Expected boy to persist on beat "${b.say}" for ${f.who}, got ${f.gender}`);
      }
    }
  }
});

test('Virtual camera pushes in, punches in, widens on entry, and emits non-overlapping topic arcs & pickup flights', () => {
  const beats = sanitizeBeats([
    {
      say: 'You stand alone for a second.',
      figures: [{ who: 'a', pose: 'sit_think', at: 'center', emotion: 'tense', gender: 'boy' }],
    },
    {
      say: 'Then he walks in and notices your calm tone.',
      prop: 'lightbulb',
      figures: [
        { who: 'a', pose: 'explain', at: 'left', emotion: 'confident', gender: 'boy' },
        { who: 'b', pose: 'listen', at: 'right', emotion: 'curious', gender: 'boy' },
      ],
    },
    {
      say: 'Wait, why did that work?',
      prop: 'exclamation',
      figures: [
        { who: 'a', pose: 'talk', at: 'left', emotion: 'confident', gender: 'boy' },
        { who: 'b', pose: 'scared', at: 'right', emotion: 'anxious', gender: 'boy' },
      ],
      speechBubbles: [{ who: 'a', text: 'Watch his eyes', style: 'normal' }],
    },
  ]);
  const tl = buildSceneTimeline(beats, 'normaal');

  const b0Start = computeStageFrame('9:16', tl, tl.items[0].startFrame);
  const b0End = computeStageFrame('9:16', tl, tl.items[0].startFrame + tl.items[0].durationFrames - 1);
  assert.ok(b0Start.cameraZoom >= 0.99 && b0Start.cameraZoom <= 1.02, `Beat 0 start zoom=${b0Start.cameraZoom}`);
  assert.ok(b0End.cameraZoom >= 1.06 && b0End.cameraZoom <= 1.095, `Beat 0 end zoom=${b0End.cameraZoom}`);

  const b1Start = computeStageFrame('9:16', tl, tl.items[1].startFrame);
  assert.ok(b1Start.cameraZoom < 0.92, `Expected wide shot when new person enters, got ${b1Start.cameraZoom}`);
  const b1Mid = computeStageFrame('9:16', tl, tl.items[1].startFrame + 22);
  assert.ok(b1Mid.topicArcs.length >= 1, 'Expected staggered flowing topic arcs on 2-figure beat');
  const headTopMax = Math.min(...b1Mid.figures.map((f) => f.y - 299 * f.scale));
  for (const arc of b1Mid.topicArcs) {
    assert.ok(Number.isFinite(arc.x) && Number.isFinite(arc.y));
    assert.ok(arc.y < headTopMax, `Topic arc y=${arc.y} must stay above headTop=${headTopMax}`);
  }

  const b2Punch = computeStageFrame('9:16', tl, tl.items[2].startFrame + 13);
  assert.ok(b2Punch.cameraZoom >= 1.18 && b2Punch.cameraZoom <= 1.22, `Expected ~1.20 punch-in, got ${b2Punch.cameraZoom}`);
  const b2Pickup = computeStageFrame('9:16', tl, tl.items[2].startFrame + 28);
  assert.ok(b2Pickup.pickupFlight !== null, 'Expected listener pickupFlight when speech bubble exists');
});

test('16:9 videos have stronger kinetic pose motion, horizontal travel, and wider camera zoom sweeps', () => {
  const beats = sanitizeBeats([
    {
      say: 'You walk straight into the room and make your move.',
      figures: [{ who: 'a', pose: 'walk_toward', at: 'left', emotion: 'confident', gender: 'boy' }],
    },
    {
      say: 'Notice what shifts in the conversation.',
      figures: [
        { who: 'a', pose: 'explain', at: 'left', emotion: 'confident', gender: 'boy' },
        { who: 'b', pose: 'listen', at: 'right', emotion: 'curious', gender: 'girl' },
      ],
    },
    {
      say: 'Explain the truth clearly right now!',
      prop: 'exclamation',
      figures: [
        { who: 'a', pose: 'point', at: 'left', emotion: 'confident', gender: 'boy' },
        { who: 'b', pose: 'step_back', at: 'right', emotion: 'shocked', gender: 'girl' },
      ],
    },
  ]);
  const tl = buildSceneTimeline(beats, 'normaal');

  const w0Start = computeStageFrame('16:9', tl, tl.items[0].startFrame);
  const w0End = computeStageFrame('16:9', tl, tl.items[0].startFrame + tl.items[0].durationFrames - 1);
  const v0Start = computeStageFrame('9:16', tl, tl.items[0].startFrame);
  const v0End = computeStageFrame('9:16', tl, tl.items[0].startFrame + tl.items[0].durationFrames - 1);

  assert.ok(Math.abs(w0End.figures[0].x - w0Start.figures[0].x) >= 50, '16:9 walk_toward travels across the wide stage');
  assert.ok(Math.abs(v0End.figures[0].x - v0Start.figures[0].x) < 1, '9:16 walk_toward remains centered vertically');
  assert.ok((w0End.cameraZoom - w0Start.cameraZoom) >= 0.04 && (w0End.cameraZoom - w0Start.cameraZoom) <= 0.09, `16:9 camera glide should be calm and steady, got ${w0End.cameraZoom - w0Start.cameraZoom}`);

  const w2Punch = computeStageFrame('16:9', tl, tl.items[2].startFrame + 14);
  assert.ok(w2Punch.cameraZoom >= 1.11 && w2Punch.cameraZoom <= 1.16, `Expected controlled 16:9 reveal push-in (~1.13), got ${w2Punch.cameraZoom}`);

  const script = 'Look at this pattern today. Then notice how people react. Finally shift your response.';
  const beats16 = splitScriptToBeats(script, { format: '16:9' });
  assert.ok(beats16.some((b) => b.figures.some((f) => ['walk_toward', 'point', 'lean_in', 'explain', 'celebrate', 'hands_up'].includes(f.pose))));
});

test('Dark psychology scripts automatically enable horror lighting and devil figure A', () => {
  assert.equal(isDarkPsychologyText('Dark psychology: how narcissists manipulate you'), true);
  assert.equal(isDarkPsychologyText('Donkere psychologie en manipulatie'), true);
  assert.equal(isDarkPsychologyText('How to stay calm and speak clearly in English'), false);

  const darkBeats = splitScriptToBeats('Dark psychology exposes how a manipulator scares your mind. They threaten you when you pull away.');
  assert.ok(darkBeats.length >= 2);
  for (const b of darkBeats) {
    assert.equal(b.lighting, 'horror');
    assert.equal(b.figures[0]?.accessory, 'devil');
  }
  assert.equal(darkBeats[0]?.figures[0]?.pose, 'devil_scare');
  assert.equal(darkBeats[0]?.figures[1]?.pose, 'fall_shock');
  assert.equal(darkBeats[1]?.figures[0]?.pose, 'devil_threat');

  const tauntBeats = splitScriptToBeats('Dark psychology: how a narcissist taunts you with a cold smirk.');
  assert.equal(tauntBeats[0]?.figures[0]?.pose, 'devil_taunt');

  const calmBeats = splitScriptToBeats('Speak calmly and listen carefully to your partner.');
  assert.ok(calmBeats.every((b) => b.lighting !== 'horror' && b.figures[0]?.accessory !== 'devil'));

  const sanitized = sanitizeBeats([
    {
      say: 'He smiles while hiding the trap.',
      lighting: 'horror',
      figures: [
        { who: 'a', pose: 'devil_scare', at: 'left', accessory: 'devil' },
        { who: 'b', pose: 'fall_shock', at: 'right', emotion: 'shocked' },
      ],
    },
  ]);
  assert.equal(sanitized[0]?.lighting, 'horror');
  assert.equal(sanitized[0]?.figures[0]?.accessory, 'devil');
  assert.equal(sanitized[0]?.figures[0]?.pose, 'devil_scare');
});

test('Editorial obsidian stage, calm pose breathing, and focal speaker dimming stay intact', () => {
  assert.equal(STAGE_BG_COLOR.toUpperCase(), '#040406');

  // Calm poised poses keep torso breathing tight across frames
  for (const pose of ['explain', 'talk', 'listen', 'point'] as const) {
    const g0 = getPoseGeometry(pose, 0);
    const g24 = getPoseGeometry(pose, 24);
    const dyDelta = Math.abs((g24.torsoDy ?? 0) - (g0.torsoDy ?? 0));
    assert.ok(dyDelta < 4.5, `${pose} torsoDy jitter too high: ${dyDelta.toFixed(2)}`);
  }

  // Focal speaker dimming lowers inactive listener opacity in a 2-person dialogue beat
  const timeline = buildSceneTimeline(
    [
      {
        say: 'Hold eye contact and wait.',
        durationFrames: 45,
        figures: [
          { who: 'a', pose: 'explain', at: 'left' },
          { who: 'b', pose: 'listen', at: 'right' },
        ],
        speechBubbles: [{ who: 'a', text: 'HOLD STILL', style: 'shout' }],
      },
    ],
    'normaal',
  );
  const frame = computeStageFrame('16:9', timeline, 25);
  const figA = frame.figures.find((f) => f.fig.who === 'a');
  const figB = frame.figures.find((f) => f.fig.who === 'b');
  assert.ok(figA && figB, 'expected both figures rendered');
  assert.ok(figA.opacity > 0.95, `active speaker should stay full brightness (${figA.opacity})`);
  assert.ok(figB.opacity <= 0.85 && figB.opacity < figA.opacity, `inactive listener should stay visible while dimming softly (${figB.opacity})`);
});

test('Grounded calm poses, app-gesprek phone perspective + chatThread, smart beneficiary logic, and silent headlines', () => {
  // 1. Calm standing poses hold rock-steady without fidgeting sine waves once settled
  for (const pose of ['explain', 'talk', 'listen', 'scroll_phone'] as const) {
    const g18 = getPoseGeometry(pose, 18);
    const g42 = getPoseGeometry(pose, 42);
    assert.ok(Math.abs((g42.torsoDy ?? 0) - (g18.torsoDy ?? 0)) <= 0.6, `${pose} torsoDy should stay grounded`);
    assert.ok(Math.abs(g42.leftArm[2] - g18.leftArm[2]) <= 0.6, `${pose} left hand tip should stay steady`);
    assert.ok(Math.abs(g42.rightArm[2] - g18.rightArm[2]) <= 0.6, `${pose} right hand tip should stay steady`);
  }

  // 2. Standing explain / argue beats do NOT slide horizontally across frames in 16:9
  const staticTl = buildSceneTimeline(
    [
      {
        say: 'Hold your frame calmly.',
        durationFrames: 45,
        figures: [
          { who: 'a', pose: 'explain', at: 'left' },
          { who: 'b', pose: 'argue', at: 'right' },
        ],
      },
    ],
    'normaal',
  );
  const fStart = computeStageFrame('16:9', staticTl, 10);
  const fLater = computeStageFrame('16:9', staticTl, 38);
  assert.ok(Math.abs(fLater.figures[0].x - fStart.figures[0].x) < 0.01, '16:9 explain figure should not slide horizontally');
  assert.ok(Math.abs(fLater.figures[1].x - fStart.figures[1].x) < 0.01, '16:9 argue figure should not slide horizontally');

  // 3. App-gesprek / texting beats route to scroll_phone + phone_glow + readable chatThread with depth perspective
  const nlChatBeats = splitScriptToBeats('In een app-gesprek stuur je één kort bericht.');
  assert.equal(nlChatBeats[0]?.figures[0]?.pose, 'scroll_phone');
  assert.equal(nlChatBeats[0]?.scenicAction, 'phone_glow');

  const enReadBeats = splitScriptToBeats('Texting back too fast leaves you on read with she ignoring your phone.');
  assert.equal(enReadBeats[0]?.figures[0]?.pose, 'scroll_phone');
  assert.equal(enReadBeats[0]?.scenicAction, 'phone_glow');

  const phoneTl = buildSceneTimeline(
    [
      {
        say: 'In een app-gesprek stuur je "Hey, morgen koffie?" en je wacht rustig.',
        durationFrames: 50,
        scenicAction: 'phone_glow',
        prop: 'phone',
        figures: [
          { who: 'a', pose: 'scroll_phone', at: 'left' },
          { who: 'b', pose: 'listen', at: 'right', emotion: 'curious' },
        ],
        speechBubbles: [{ who: 'a', text: 'Hey, morgen koffie?', style: 'normal' }],
      },
    ],
    'normaal',
  );
  const phoneFrame = computeStageFrame('16:9', phoneTl, 26);
  assert.equal(phoneFrame.scenicProp?.kind, 'phone_glow');
  assert.ok(phoneFrame.scenicProp?.chatThread, 'expected phone_glow scenicProp to attach structured chatThread');
  assert.ok((phoneFrame.scenicProp?.chatThread?.messages.length ?? 0) >= 1);
  assert.ok(
    !phoneFrame.scenicProp?.chatThread?.messages.some((m) => /short\s*&\s*calm\s*reply|kort\s*&\s*rustig/i.test(m.text)),
    'chatThread must never inject fake reply labels',
  );
  assert.equal(phoneFrame.bubbles.length, 0, 'phone chat beat must suppress duplicate floating speech bubbles');
  assert.equal(phoneFrame.bubble, null);
  const phoneA = phoneFrame.figures.find((f) => f.fig.who === 'a');
  const phoneB = phoneFrame.figures.find((f) => f.fig.who === 'b');
  assert.ok(phoneA && phoneB);
  assert.ok(phoneA.scale > phoneB.scale, `foreground phone holder (${phoneA.scale}) must be larger than background partner (${phoneB.scale})`);
  assert.ok(phoneB.opacity <= 0.84 && phoneB.opacity < phoneA.opacity, `background partner opacity (${phoneB.opacity}) must dim without turning invisible`);

  // 4. Smart beneficiary rule: when yellow protagonist benefits, white partner does NOT cheer/clap/smile
  for (const benefitSay of [
    'This works really well for you in high-pressure moments.',
    'Dit werkt heel goed voor jou zodra je kalm blijft.',
  ]) {
    const fixed = alignBeatChoreographyToSentence({
      say: benefitSay,
      figures: [
        { who: 'a', pose: 'explain', at: 'left', emotion: 'confident' },
        { who: 'b', pose: 'celebrate', at: 'right', emotion: 'happy' },
      ],
    });
    const partner = fixed.figures.find((f) => f.who === 'b');
    assert.ok(partner);
    assert.ok(!['celebrate', 'clap', 'smile'].includes(partner.pose), `Partner must not cheer/smile on A-benefit beat: ${partner.pose}`);
    assert.notEqual(partner.emotion, 'happy', 'Partner emotion must not be happy on A-benefit beat');
  }

  // Genuine partner warmth still lets B smile / stay warm
  const genuineWarm = alignBeatChoreographyToSentence({
    say: 'She warms up and starts smiling back at you.',
    figures: [
      { who: 'a', pose: 'lean_in', at: 'left' },
      { who: 'b', pose: 'step_back', at: 'right', emotion: 'tense' },
    ],
  });
  const warmPartner = genuineWarm.figures.find((f) => f.who === 'b');
  assert.ok(warmPartner && warmPartner.emotion === 'happy');

  // 5. Selective clarity: Beat 0 (hook) ALWAYS has a crisp headline; total titled beats stay selective (1..4) with zero director labels
  const multi = splitScriptToBeats(
    'Most people double text after silence. Calm pacing gives you the upper hand. Wait one day and keep it light.',
    { format: '16:9' },
  );
  assert.ok(multi.length >= 3);
  assert.ok((multi[0].title ?? '').trim().length >= 3, `Expected visible hook headline on beat 0: "${multi[0].say}"`);
  const multiTitles = multi.map((b) => (b.title ?? '').trim()).filter(Boolean);
  assert.ok(multiTitles.length >= 1 && multiTitles.length <= 4, `Expected selective headlines (1..4), got ${multiTitles.length}`);
  for (const t of multiTitles) {
    assert.doesNotMatch(t, /TEXT CONVERSATION|HET APP-GESPREK|ACTIVE CHAT|OPEN QUESTION/i);
  }

  // 6. Clean split-quote phone chat card without director labels (both 16:9 and 9:16 clear above head)
  const nlBeats = splitScriptToBeats(
    'In een app-gesprek stuur je "Hey, morgen koffie?" en je wacht rustig. Dit werkt heel goed voor jou terwijl de ander rustig luistert.',
    { format: '9:16' },
  );
  assert.ok((nlBeats[0]?.title ?? '').trim().length >= 3);

  const splitPhoneTl = buildSceneTimeline(
    [
      {
        say: 'In een app-gesprek stuur je',
        scenicAction: 'phone_glow',
        figures: [
          { who: 'a', pose: 'scroll_phone', at: 'center' },
          { who: 'b', pose: 'listen', at: 'right' },
        ],
      },
      {
        say: '"Hey, morgen koffie?" en je wacht rustig.',
        figures: [{ who: 'a', pose: 'idle', at: 'center' }],
      },
    ],
    'normaal',
  );
  const vPhoneFrame = computeStageFrame('9:16', splitPhoneTl, 20);
  assert.equal(vPhoneFrame.scenicProp?.kind, 'phone_glow');
  const vCt = vPhoneFrame.scenicProp?.chatThread;
  assert.ok(vCt, 'Expected chatThread on 9:16 phone_glow frame');
  assert.equal(vCt?.cardX, Math.round(1080 * 0.5));
  assert.ok((vCt?.cardY ?? 9999) < 1920 * 0.36, 'Expected 9:16 chat card cleanly in upper stage above figure');
  assert.ok(((vCt?.cardY ?? 0) + (vCt?.cardH ?? 0) * 0.5) < 785, 'Expected 9:16 chat card bottom to clear figure head completely');
  assert.ok(
    (vPhoneFrame.scenicProp?.y ?? 0) - ((vCt?.cardY ?? 0) + (vCt?.cardH ?? 0) * 0.5) > 200,
    'Expected 9:16 chat card bottom to clear handheld phone top',
  );
  assert.ok(
    vCt?.messages.some((m) => m.text.includes('Hey, morgen koffie?')),
    'Expected split quote from next beat to populate chat card',
  );
  assert.equal(vCt?.contactLabel ?? '', '');
  assert.doesNotMatch(vCt?.statusLabel ?? '', /ACTIEF GESPREK|ACTIVE CHAT|CHAT ·/i);
});

test('Begging pose (beg) kneels flat on ground with upward pleading gaze and no leg/FX glitches for boy & girl', () => {
  const begGeo = getPoseGeometry('beg', 24);
  assert.ok((begGeo.torsoDy ?? 0) >= 48, `beg torsoDy should kneel low near floor, got ${begGeo.torsoDy}`);
  assert.ok((begGeo.headRotate ?? 0) <= -15, `beg headRotate should tilt upward pleadingly, got ${begGeo.headRotate}`);
  assert.equal(begGeo.leftLeg[3], -11);
  assert.equal(begGeo.rightLeg[3], -11);

  const rad = ((begGeo.torsoRotate ?? 0) * Math.PI) / 180;
  const dx = begGeo.torsoDx ?? 0;
  const dy = begGeo.torsoDy ?? 0;
  const lHipX = dx - 13 * Math.cos(rad);
  const lHipY = -114 + dy - 13 * Math.sin(rad);
  const rHipX = dx + 13 * Math.cos(rad);
  const rHipY = -114 + dy + 13 * Math.sin(rad);
  const leftJoint = computeArticulatedLegJoints('beg', 'left', lHipX, lHipY, begGeo.leftLeg[2], begGeo.leftLeg[3]);
  const rightJoint = computeArticulatedLegJoints('beg', 'right', rHipX, rHipY, begGeo.rightLeg[2], begGeo.rightLeg[3]);
  assert.ok(Math.abs(leftJoint.kneeY - -11) < 1, `left kneeling knee must rest on ground (-11), got ${leftJoint.kneeY}`);
  assert.ok(Math.abs(rightJoint.kneeY - -11) < 1, `right kneeling knee must rest on ground (-11), got ${rightJoint.kneeY}`);
  assert.ok(leftJoint.kneeX < rightJoint.kneeX - 15, 'kneeling knees must stay cleanly separated');

  const enBeats = splitScriptToBeats('He drops on his knees begging her to stay.');
  assert.ok(enBeats[0]?.figures.some((f) => f.pose === 'beg' && f.emotion === 'pleading'));

  const makeMockCtx = () =>
    new Proxy(
      {
        canvas: { width: 1080, height: 1920 },
        fillStyle: '#07080c',
        strokeStyle: '#FFFFFF',
        globalCompositeOperation: 'source-over',
        lineWidth: 1,
        lineCap: 'round',
        lineJoin: 'round',
        globalAlpha: 1,
        font: '400 24px sans-serif',
        textAlign: 'center',
        textBaseline: 'middle',
        createLinearGradient: () => ({ addColorStop: () => undefined }),
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        measureText: (t: string) => ({ width: t.length * 14 }),
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
          return () => undefined;
        },
        set(target, prop, value) {
          (target as Record<string | symbol, unknown>)[prop] = value;
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;

  const mockCtx = makeMockCtx();
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 1080, height: 1920, getContext: () => makeMockCtx() }),
  };

  try {
    for (const gender of ['neutral', 'boy', 'girl'] as const) {
      drawPictogramFigureToContext(mockCtx, {
        x: 540,
        y: 1200,
        scale: 1,
        pose: 'beg',
        emotion: 'pleading',
        gender,
        facing: 1,
        isMain: true,
      });
    }
    const tl = buildSceneTimeline(
      [
        {
          say: 'Op je knieën smeken werkt averechts.',
          title: 'SMEEK NOOIT ZO',
          figures: [
            { who: 'a', pose: 'beg', at: 'left', emotion: 'pleading', gender: 'boy' },
            { who: 'b', pose: 'arms_crossed', at: 'right', emotion: 'tense', gender: 'girl' },
          ],
        },
      ],
      'normaal',
    );
    renderStageToCanvas(mockCtx, '9:16', tl, 24);
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});



