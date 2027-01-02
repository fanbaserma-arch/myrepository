import test from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_CAMERAS, ALLOWED_EMOTIONS, ALLOWED_FIGURE_FX, ALLOWED_LIGHTINGS, ALLOWED_POSES, ALLOWED_PROPS } from './types';
import { detectMusicMood, MUSIC_MOOD_OPTIONS } from './music';
import { splitScriptToBeats, validateSceneStoryboard } from './timeline';
import { buildUnspokenStandardPackage } from './unspokenStandard';
import {
  computeContrastRatio,
  getThumbnailDimensions,
  inferThumbnailDefaults,
  renderCustomThumbnail,
  sanitizeThumbnailFilename,
  THUMBNAIL_ACCENTS,
  THUMBNAIL_VARIANTS,
  wrapThumbnailTitle,
} from './thumbnailGenerator';

test('catalog exposes maximized poses, symbols, lightings, thumbnail styles, and calm/suspense music moods', () => {
  assert.equal(ALLOWED_POSES.length, 52, `expected 52 poses, got ${ALLOWED_POSES.length}`);
  assert.equal(ALLOWED_EMOTIONS.length, 16, `expected 16 emotions, got ${ALLOWED_EMOTIONS.length}`);
  assert.equal(ALLOWED_CAMERAS.length, 5, `expected 5 cameras, got ${ALLOWED_CAMERAS.length}`);
  assert.equal(ALLOWED_FIGURE_FX.length, 11, `expected 11 figure FX, got ${ALLOWED_FIGURE_FX.length}`);
  assert.equal(ALLOWED_PROPS.filter((p) => p !== 'none').length, 37, 'expected 37 visible symbols');
  assert.equal(ALLOWED_LIGHTINGS.length, 7, `expected 7 lightings, got ${ALLOWED_LIGHTINGS.length}`);
  assert.equal(THUMBNAIL_VARIANTS.length, 10, `expected 10 thumbnail styles, got ${THUMBNAIL_VARIANTS.length}`);
  assert.deepEqual(
    THUMBNAIL_ACCENTS.map((a) => a.hex.toUpperCase()),
    ['#F4E34A', '#A855F7', '#FFFFFF'],
    'thumbnail accents include yellow, purple (devil/horror), and white',
  );
  assert.ok(MUSIC_MOOD_OPTIONS.filter((m) => m.id !== 'auto' && m.id !== 'none').length >= 8);
});

test('thumbnail dimensions match exact video format', () => {
  assert.deepEqual(getThumbnailDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(getThumbnailDimensions('16:9'), { width: 1920, height: 1080 });
});

test('sanitizeThumbnailFilename creates clean downloadable PNG names', () => {
  assert.equal(
    sanitizeThumbnailFilename('Waarom hij écht afstand neemt!', '9:16'),
    'waarom_hij_echt_afstand_neemt_thumbnail_9x16.png',
  );
  assert.equal(
    sanitizeThumbnailFilename('', '16:9'),
    'video_thumbnail_16x9.png',
  );
});

test('inferThumbnailDefaults picks distinct prop, pose, and style from title keywords', () => {
  const rel = inferThumbnailDefaults('Waarom hij ineens afstand neemt?');
  assert.equal(rel.variant, 'duel');
  assert.equal(rel.prop, 'question');
  assert.equal(rel.pose, 'think');

  const secret = inferThumbnailDefaults('Het echte geheim van zelfvertrouwen');
  assert.equal(secret.variant, 'noir');
  assert.equal(secret.prop, 'lightbulb');
  assert.equal(secret.pose, 'explain');

  const boundary = inferThumbnailDefaults('Zo stel je een gezonde grens');
  assert.equal(boundary.prop, 'shield');
  assert.equal(boundary.pose, 'shield_pose');

  const hug = inferThumbnailDefaults('Een warme knuffel lost meer op dan woorden');
  assert.equal(hug.variant, 'halo');
  assert.equal(hug.pose, 'hug');
  assert.equal(hug.prop, 'heart');

  const girlHugBoy = inferThumbnailDefaults('Een meisje die de jongen een knuffel geeft');
  assert.equal(girlHugBoy.showSecondPerson, true);
  assert.equal(girlHugBoy.gender, 'boy');
  assert.equal(girlHugBoy.secondGender, 'girl');
  assert.equal(girlHugBoy.pose, 'hug');
  assert.equal(girlHugBoy.secondPose, 'hug');

  const fist = inferThumbnailDefaults('Waarom ruzie soms op de vuist gaat');
  assert.equal(fist.variant, 'split_vs');
  assert.equal(fist.pose, 'punch');
  assert.equal(fist.prop, 'fist');

  const stairs = inferThumbnailDefaults('Zo klim je de trap omhoog naar rust');
  assert.equal(stairs.variant, 'stairs');
  assert.equal(stairs.pose, 'climb_stairs');
  assert.equal(stairs.prop, 'stairs');

  const broken = inferThumbnailDefaults('Na een pijnlijke breuk opnieuw beginnen');
  assert.equal(broken.prop, 'broken_heart');
  assert.equal(broken.pose, 'facepalm');

  const begging = inferThumbnailDefaults('Stop met smeken op de knieën');
  assert.equal(begging.prop, 'broken_heart');
  assert.equal(begging.pose, 'beg');

  const sub = inferThumbnailDefaults('Don’t forget to subscribe');
  assert.equal(sub.prop, 'subscribe');

  const likeBtn = inferThumbnailDefaults('Hit the like button now');
  assert.equal(likeBtn.prop, 'like');

  // Romantic / like / love topics ALWAYS default to boy (yellow) + girl (white)
  const loveDef = inferThumbnailDefaults('How to make someone like you');
  assert.equal(loveDef.showSecondPerson, true);
  assert.equal(loveDef.gender, 'boy');
  assert.equal(loveDef.secondGender, 'girl');

  const loveBeats = splitScriptToBeats(
    'Als je iemand leuk vindt, blijf rustig ademhalen. Observeer het moment. Zet dan een kleine stap vooruit.',
  );
  for (const lb of loveBeats) {
    const aFig = lb.figures.find((f) => f.who === 'a');
    const bFig = lb.figures.find((f) => f.who === 'b');
    assert.equal(aFig?.gender, 'boy');
    if (bFig) {
      assert.equal(bFig.gender, 'girl');
      assert.equal(aFig?.at, 'left');
      assert.equal(bFig?.at, 'right');
    }
  }

  const pkg = buildUnspokenStandardPackage({
    topicOrTitle: 'How to make a girl like you',
    lockedVoice: 'en-US-AndrewMultilingualNeural',
    language: 'en',
  });
  const pairBeat = pkg.beats.find((b) => b.figures.length === 2);
  assert.ok(pairBeat, 'expected paired beat in liefde package');
  assert.equal(pairBeat?.figures.find((f) => f.who === 'a')?.gender, 'boy');
  assert.equal(pairBeat?.figures.find((f) => f.who === 'b')?.gender, 'girl');

  const likeScene = validateSceneStoryboard(
    {
      say: 'Tap like if you noticed this.',
      title: 'HIT LIKE NOW',
      prop: 'like',
      figures: [{ who: 'a', pose: 'smile', at: 'center', emotion: 'happy' }],
    },
    0,
    'snel',
  );
  assert.equal(likeScene.ok, true, `unexpected like validation issues: ${likeScene.issues.join('; ')}`);

  const subScene = validateSceneStoryboard(
    {
      say: 'Keep watching every week.',
      title: 'JOIN THE CHANNEL',
      prop: 'subscribe',
      figures: [{ who: 'a', pose: 'point', at: 'center', emotion: 'confident' }],
    },
    0,
    'snel',
  );
  assert.equal(subScene.ok, true, `unexpected subscribe validation issues: ${subScene.issues.join('; ')}`);
});

test('wrapThumbnailTitle preserves EVERY word of long Dutch titles with zero truncation', () => {
  const shortTitle = wrapThumbnailTitle('Stop met pleasen', '9:16', 'spotlight');
  assert.ok(shortTitle.lines.length >= 1 && shortTitle.lines.length <= 2);
  assert.ok(shortTitle.fontSize >= 58 && shortTitle.fontSize <= 116);

  const longRaw =
    'Waarom slimme mensen altijd even stil zijn voordat ze reageren op kritiek tijdens een moeilijk gesprek met iemand';
  for (const variant of THUMBNAIL_VARIANTS.map((v) => v.id)) {
    for (const fmt of ['9:16', '16:9'] as const) {
      const wrapped = wrapThumbnailTitle(longRaw, fmt, variant);
      const rejoined = wrapped.lines.join(' ').replace(/\s+/g, ' ').trim();
      assert.equal(rejoined, longRaw, `title lost words in ${fmt}/${variant}`);
      assert.ok(!rejoined.includes('…'), `unexpected ellipsis in ${fmt}/${variant}`);
      assert.ok(wrapped.fontSize >= 30, `font too small in ${fmt}/${variant}: ${wrapped.fontSize}`);
    }
  }
});

test('splitScriptToBeats applies dramatic interactions ONLY when context explicitly calls for them', () => {
  const neutralBeats = splitScriptToBeats(
    'Adem rustig in. Focus op het proces. Blijf helder nadenken. Houd overzicht over je eigen tijd.',
  );
  const dramatic = new Set(['hug', 'kiss', 'punch', 'argue', 'walk_toward']);
  for (const beat of neutralBeats) {
    for (const f of beat.figures) {
      assert.ok(
        !dramatic.has(f.pose),
        `neutral script should never trigger dramatic pose '${f.pose}' on '${beat.say}'`,
      );
    }
  }

  const hugBeats = splitScriptToBeats('Hij loopt naar haar toe en geeft haar een warme knuffel.');
  assert.equal(hugBeats[0].figures.length, 2);
  assert.equal(hugBeats[0].figures[0].pose, 'hug');
  assert.equal(hugBeats[0].figures[1].pose, 'hug');
  assert.ok(!hugBeats[0].prop || hugBeats[0].prop === 'none');

  const kissBeats = splitScriptToBeats('Ze geven elkaar een zachte kus.');
  assert.equal(kissBeats[0].figures.length, 2);
  assert.equal(kissBeats[0].figures[0].pose, 'kiss');
  assert.equal(kissBeats[0].figures[1].pose, 'kiss');
  assert.ok(!kissBeats[0].prop || kissBeats[0].prop === 'none');

  const fightBeats = splitScriptToBeats('Ze gaan op de vuist in een hevig gevecht.');
  assert.equal(fightBeats[0].figures.length, 2);
  assert.ok(fightBeats[0].figures.some((f) => f.pose === 'punch'));

  const argueBeats = splitScriptToBeats('Ze staan fel te bekvechten over de waarheid.');
  assert.equal(argueBeats[0].figures.length, 2);
  assert.equal(argueBeats[0].figures[0].pose, 'argue');
  assert.equal(argueBeats[0].figures[1].pose, 'argue');

  const walkPunchBeats = splitScriptToBeats('He walks up and punches him in the face.');
  assert.equal(walkPunchBeats[0].figures.length, 2);
  assert.ok(walkPunchBeats[0].figures.some((f) => f.pose === 'walk_and_punch'));
  assert.ok(walkPunchBeats[0].figures.some((f) => f.pose === 'fall_shock'));

  const slamBeats = splitScriptToBeats('He slams the door and leaves.');
  assert.equal(slamBeats[0].figures[0].pose, 'door_slam');

  const stairsBeats = splitScriptToBeats('She walks up the stairs to the top.');
  assert.equal(stairsBeats[0].figures[0].pose, 'climb_stairs');

  const whisperBeats = splitScriptToBeats('She leans in and whispers a secret.');
  assert.equal(whisperBeats[0].figures.length, 2);
  assert.ok(whisperBeats[0].figures.some((f) => f.pose === 'whisper'));
  assert.ok(whisperBeats[0].figures.some((f) => f.pose === 'listen'));

  const sitBeats = splitScriptToBeats('He sits alone and thinks deeply about it.');
  assert.equal(sitBeats[0].figures[0].pose, 'sit_think');
});

test('detectMusicMood routes Dutch scripts to fitting warm or suspenseful moods', () => {
  assert.equal(detectMusicMood('Na die plot twist en het verraad viel alles op zijn plek.'), 'suspense_pulse');
  assert.equal(detectMusicMood('Een warme knuffel en liefde maken elke relatie sterker.'), 'warm_piano');
  assert.equal(detectMusicMood('Deze strategie en het systeem geven rust in je brein.'), 'focus');
  assert.equal(detectMusicMood('Na het verdriet en de breuk bleef er alleen gemis.'), 'melancholic');
});

test('accent bar contrast ratio exceeds WCAG AA large and normal thresholds', () => {
  const ratioYellowOnDark = computeContrastRatio('#F4E34A', '#07080c');
  const ratioWhiteOnDark = computeContrastRatio('#FFFFFF', '#07080c');
  assert.ok(ratioYellowOnDark >= 14, `expected high yellow/dark contrast, got ${ratioYellowOnDark}`);
  assert.ok(ratioWhiteOnDark >= 18, `expected high white/dark contrast, got ${ratioWhiteOnDark}`);
});

test('renderCustomThumbnail scales primary and secondary characters cleanly across variants', () => {
  const makeMockCtx = () => {
    const figureScales: number[] = [];
    const gradient = { addColorStop: () => undefined };
    const ctx: Record<string, unknown> = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '16px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      closePath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      quadraticCurveTo: () => undefined,
      bezierCurveTo: () => undefined,
      arc: () => undefined,
      ellipse: () => undefined,
      rect: () => undefined,
      roundRect: () => undefined,
      clip: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      fillRect: () => undefined,
      strokeRect: () => undefined,
      clearRect: () => undefined,
      fillText: () => undefined,
      drawImage: () => undefined,
      translate: () => undefined,
      rotate: () => undefined,
      scale: (x: number, y: number) => {
        if (Math.abs(x) > 0.3 && Math.abs(x) < 10 && Math.abs(Math.abs(x) - Math.abs(y)) < 0.001) {
          figureScales.push(Math.abs(x));
        }
      },
      setLineDash: () => undefined,
      measureText: (t: string) => ({ width: String(t).length * 24 }),
      createRadialGradient: () => gradient,
      createLinearGradient: () => gradient,
      createPattern: () => ({}),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, figureScales };
  };

  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      const offscreen = makeMockCtx();
      return { width: 0, height: 0, getContext: () => offscreen.ctx };
    },
  };

  try {
    const captureScales = (characterScale: number, variant: 'spotlight' | 'duel' | 'halo' | 'poster') => {
      const mock = makeMockCtx();
      renderCustomThumbnail(mock.ctx, {
        title: 'Hold On',
        format: '9:16',
        variant,
        accentHex: '#F4E34A',
        pose: 'hug',
        emotion: 'calm',
        prop: 'none',
        showSecondPerson: variant === 'duel' || variant === 'halo',
        secondPose: 'hug',
        characterScale,
        secondCharacterScale: 0.75,
      });
      return mock.figureScales;
    };

    for (const variant of ['spotlight', 'duel', 'halo', 'poster'] as const) {
      const smallScales = captureScales(0.7, variant);
      const largeScales = captureScales(1.45, variant);
      assert.ok(smallScales.length >= 1, `expected figure scale call for ${variant}`);
      assert.ok(largeScales.length >= 1, `expected figure scale call for ${variant}`);
      const maxSmall = Math.max(...smallScales);
      const maxLarge = Math.max(...largeScales);
      assert.ok(maxLarge > maxSmall, `expected larger figure scale (${maxLarge}) > smaller (${maxSmall}) on ${variant}`);
    }
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

test('renderCustomThumbnail honors primarySide and secondSide across solo, swapped, and same-side layouts', () => {
  interface PlacedFigure {
    x: number;
    isMain: boolean;
  }

  const makeCapturingCtx = () => {
    const figures: PlacedFigure[] = [];
    let lastTranslateX = 0;
    const gradient = { addColorStop: () => undefined };
    const ctx: Record<string, unknown> = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '16px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      closePath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      quadraticCurveTo: () => undefined,
      bezierCurveTo: () => undefined,
      arc: () => undefined,
      ellipse: () => undefined,
      rect: () => undefined,
      roundRect: () => undefined,
      clip: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      fillRect: () => undefined,
      strokeRect: () => undefined,
      clearRect: () => undefined,
      fillText: () => undefined,
      drawImage: () => {
        const sc = String(ctx.shadowColor);
        const isMain = sc.includes('244, 227, 74')
          ? true
          : sc.includes('255, 255, 255')
            ? false
            : null;
        if (isMain === null || Number(ctx.shadowBlur) <= 0) return;
        const prev = figures[figures.length - 1];
        if (prev && prev.isMain === isMain && Math.abs(prev.x - lastTranslateX) < 0.01) {
          return;
        }
        figures.push({ x: lastTranslateX, isMain });
      },
      translate: (x: number) => {
        lastTranslateX = x;
      },
      rotate: () => undefined,
      scale: () => undefined,
      setLineDash: () => undefined,
      measureText: (t: string) => ({ width: String(t).length * 24 }),
      createRadialGradient: () => gradient,
      createLinearGradient: () => gradient,
      createPattern: () => ({}),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, figures };
  };

  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      const offscreen = makeCapturingCtx();
      return { width: 0, height: 0, getContext: () => offscreen.ctx };
    },
  };

  try {
    const capture = (opts: Parameters<typeof renderCustomThumbnail>[1]) => {
      const mock = makeCapturingCtx();
      renderCustomThumbnail(mock.ctx, opts);
      return mock.figures;
    };

    for (const format of ['9:16', '16:9'] as const) {
      const width = format === '9:16' ? 1080 : 1920;

      // Solo: yellow protagonist moves cleanly to left or right half across variants
      for (const variant of ['spotlight', 'cinema', 'editorial', 'halo', 'poster', 'duel', 'split_vs'] as const) {
        const leftFig = capture({
          title: 'Test Titel',
          format,
          variant,
          pose: 'point',
          emotion: 'calm',
          prop: 'lightbulb',
          showSecondPerson: false,
          primarySide: 'left',
        });
        const rightFig = capture({
          title: 'Test Titel',
          format,
          variant,
          pose: 'point',
          emotion: 'calm',
          prop: 'lightbulb',
          showSecondPerson: false,
          primarySide: 'right',
        });
        assert.equal(leftFig.length, 1, `expected 1 figure for solo ${variant} (${format})`);
        assert.equal(rightFig.length, 1, `expected 1 figure for solo ${variant} (${format})`);
        assert.ok(leftFig[0].x < width * 0.5, `solo primarySide=left on ${variant} (${format}) got x=${leftFig[0].x}`);
        assert.ok(rightFig[0].x > width * 0.5, `solo primarySide=right on ${variant} (${format}) got x=${rightFig[0].x}`);
      }

      // Two persons swapped: yellow right + white left
      for (const variant of ['duel', 'spotlight', 'halo', 'editorial'] as const) {
        const swapped = capture({
          title: 'Twee Personen',
          format,
          variant,
          pose: 'explain',
          secondPose: 'listen',
          showSecondPerson: true,
          primarySide: 'right',
          secondSide: 'left',
        });
        const yellow = swapped.find((f) => f.isMain);
        const white = swapped.find((f) => !f.isMain);
        assert.ok(yellow && white, `expected both characters on ${variant} (${format})`);
        assert.ok(yellow.x > width * 0.5, `swapped yellow should be on right (${yellow.x} vs ${width})`);
        assert.ok(white.x < width * 0.5, `swapped white should be on left (${white.x} vs ${width})`);

        // Both on the right side without overlapping
        const bothRight = capture({
          title: 'Beide Rechts',
          format,
          variant,
          pose: 'explain',
          secondPose: 'listen',
          showSecondPerson: true,
          primarySide: 'right',
          secondSide: 'right',
        });
        const yR = bothRight.find((f) => f.isMain)!;
        const wR = bothRight.find((f) => !f.isMain)!;
        assert.ok(yR.x > width * 0.5 && wR.x > width * 0.5, `both right should stay in right half (${yR.x}, ${wR.x})`);
        assert.ok(Math.abs(yR.x - wR.x) >= 80, `same-side figures must not overlap (${yR.x} vs ${wR.x})`);

        // Both on the left side without overlapping
        const bothLeft = capture({
          title: 'Beide Links',
          format,
          variant,
          pose: 'explain',
          secondPose: 'listen',
          showSecondPerson: true,
          primarySide: 'left',
          secondSide: 'left',
        });
        const yL = bothLeft.find((f) => f.isMain)!;
        const wL = bothLeft.find((f) => !f.isMain)!;
        assert.ok(yL.x < width * 0.5 && wL.x < width * 0.5, `both left should stay in left half (${yL.x}, ${wL.x})`);
        assert.ok(Math.abs(yL.x - wL.x) >= 80, `same-side figures must not overlap (${yL.x} vs ${wL.x})`);
      }
    }
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

test('renderCustomThumbnail honors arrowDirection (left_to_right, right_to_left, none, auto)', () => {
  interface ArrowSpan {
    startX: number;
    endX: number;
  }

  const makeArrowCtx = (recordArrows: boolean) => {
    const arrows: ArrowSpan[] = [];
    let lastMoveX = 0;
    let pendingQuad: ArrowSpan | null = null;
    const gradient = { addColorStop: () => undefined };
    const ctx: Record<string, unknown> = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '16px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => {
        pendingQuad = null;
      },
      closePath: () => undefined,
      moveTo: (x: number) => {
        lastMoveX = x;
      },
      lineTo: () => undefined,
      quadraticCurveTo: (_cx: number, _cy: number, x: number) => {
        pendingQuad = { startX: lastMoveX, endX: x };
      },
      bezierCurveTo: () => undefined,
      arc: () => undefined,
      ellipse: () => undefined,
      rect: () => undefined,
      roundRect: () => undefined,
      clip: () => undefined,
      fill: () => {
        pendingQuad = null;
      },
      stroke: () => {
        if (
          recordArrows &&
          pendingQuad &&
          String(ctx.strokeStyle).toUpperCase() === '#F4E34A' &&
          (Number(ctx.lineWidth) === 12 || Number(ctx.lineWidth) === 10)
        ) {
          arrows.push(pendingQuad);
        }
        pendingQuad = null;
      },
      fillRect: () => undefined,
      strokeRect: () => undefined,
      clearRect: () => undefined,
      fillText: () => undefined,
      drawImage: () => undefined,
      translate: () => undefined,
      rotate: () => undefined,
      scale: () => undefined,
      setLineDash: () => undefined,
      measureText: (t: string) => ({ width: String(t).length * 24 }),
      createRadialGradient: () => gradient,
      createLinearGradient: () => gradient,
      createPattern: () => ({}),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, arrows };
  };

  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      const offscreen = makeArrowCtx(false);
      return { width: 0, height: 0, getContext: () => offscreen.ctx };
    },
  };

  try {
    const capture = (opts: Parameters<typeof renderCustomThumbnail>[1]) => {
      const mock = makeArrowCtx(true);
      renderCustomThumbnail(mock.ctx, opts);
      return mock.arrows;
    };

    const ltrDuel = capture({
      title: 'Pijl test',
      format: '9:16',
      variant: 'duel',
      prop: 'none',
      showSecondPerson: true,
      arrowDirection: 'left_to_right',
    });
    assert.equal(ltrDuel.length, 1);
    assert.ok(ltrDuel[0].endX > ltrDuel[0].startX, `expected left_to_right (${ltrDuel[0].startX} -> ${ltrDuel[0].endX})`);

    const rtlDuel = capture({
      title: 'Pijl test',
      format: '9:16',
      variant: 'duel',
      prop: 'none',
      showSecondPerson: true,
      arrowDirection: 'right_to_left',
    });
    assert.equal(rtlDuel.length, 1);
    assert.ok(rtlDuel[0].endX < rtlDuel[0].startX, `expected right_to_left (${rtlDuel[0].startX} -> ${rtlDuel[0].endX})`);

    const noneDuel = capture({
      title: 'Pijl test',
      format: '9:16',
      variant: 'duel',
      prop: 'none',
      showSecondPerson: true,
      arrowDirection: 'none',
    });
    assert.equal(noneDuel.length, 0, 'arrowDirection=none should suppress arrow in duel');

    const rtlSpotlightSolo = capture({
      title: 'Solo pijl',
      format: '16:9',
      variant: 'spotlight',
      prop: 'none',
      showSecondPerson: false,
      arrowDirection: 'right_to_left',
    });
    assert.equal(rtlSpotlightSolo.length, 1);
    assert.ok(rtlSpotlightSolo[0].endX < rtlSpotlightSolo[0].startX);
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

test('renderCustomThumbnail inserts yellow, white, or gray bystander group cleanly', () => {
  const figures: Array<{ x: number; isMain: boolean; shadowColor: string }> = [];
  let lastTranslateX = 0;
  const gradient = { addColorStop: () => undefined };
  const ctx: Record<string, unknown> = {
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    bezierCurveTo: () => undefined,
    arc: () => undefined,
    ellipse: () => undefined,
    rect: () => undefined,
    roundRect: () => undefined,
    clip: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    fillRect: () => undefined,
    strokeRect: () => undefined,
    clearRect: () => undefined,
    fillText: () => undefined,
    drawImage: () => {
      const sc = String(ctx.shadowColor);
      const isMain = sc.includes('244, 227, 74')
        ? true
        : sc.includes('255, 255, 255')
          ? false
          : null;
      if (Number(ctx.shadowBlur) <= 0) return;
      const prev = figures[figures.length - 1];
      if (prev && Math.abs(prev.x - lastTranslateX) < 0.01) {
        return;
      }
      figures.push({ x: lastTranslateX, isMain: Boolean(isMain), shadowColor: sc });
    },
    translate: (x: number) => {
      lastTranslateX = x;
    },
    rotate: () => undefined,
    scale: () => undefined,
    setLineDash: () => undefined,
    measureText: (t: string) => ({ width: String(t).length * 24 }),
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
    createPattern: () => ({}),
  };

  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx as unknown as CanvasRenderingContext2D }),
  };

  try {
    figures.length = 0;
    renderCustomThumbnail(ctx as unknown as CanvasRenderingContext2D, {
      title: 'Groep Test',
      format: '9:16',
      variant: 'spotlight',
      primarySide: 'left',
      groupTone: 'white',
    });
    // Should have 1 main figure on left + 3 group figures on right = 4 total figures
    assert.equal(figures.length, 4, `expected 4 figures (1 main + 3 group), got ${figures.length}`);
    const main = figures[0];
    const groupFigs = figures.slice(1);
    assert.ok(main.x < 540, 'main should be on left');
    assert.ok(groupFigs.every((f) => f.x > 540), 'group figures should be on right');

    // Also test groupTone = 'none' -> only 1 figure
    figures.length = 0;
    renderCustomThumbnail(ctx as unknown as CanvasRenderingContext2D, {
      title: 'Solo Test',
      format: '9:16',
      variant: 'spotlight',
      primarySide: 'left',
      groupTone: 'none',
    });
    assert.equal(figures.length, 1);
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

