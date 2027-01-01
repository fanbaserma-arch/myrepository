import assert from 'node:assert/strict';
import test from 'node:test';
import { runPreExportQualityGate, repairBeatsForQualityGate } from './exportQualityGate';
import { planBeatCinematicFx, evaluateCinematicFx } from './cinematicFx';
import { drawSubtitleChunkToContext } from './hyperMotion';
import { pickNoirRoomForBeat } from './noirBackgrounds';
import { defaultHandsForPose, getPoseGeometry, interpolatePoseGeometry } from './poses';
import { computeStageFrame } from './stageLayout';
import {
  buildSceneTimeline,
  buildSeamlessLoopBridge,
  extractQuotedTextForBubble,
  isLoopBridgeLine,
  splitIntoSentences,
  splitScriptToBeats,
  validateFullStoryboard,
  validateSceneStoryboard,
  validateSilentStory,
  writeGrammaticalSceneHeadline,
} from './timeline';
import {
  buildHowToWinAnyConversationStoryboard,
  buildMostViralVideoDraft,
  buildUnspokenStandardPackage,
  evaluateLearningLoop,
  generateFiveHooks,
  isKeyCaptionWord,
  runQualityCheckChecklist,
  runSilentStorySelfCheck,
} from './unspokenStandard';
import { YoutubeShortMetric } from './viralEngine';

test('buildUnspokenStandardPackage satisfies all Unspoken Standard constraints', () => {
  for (const lang of ['en', 'nl'] as const) {
    const pkg = buildUnspokenStandardPackage({
      topicOrTitle: lang === 'en' ? 'How To Make Them Chase You' : 'Waarom stilte respect afdwingt',
      language: lang,
      lockedVoice: lang === 'en' ? 'en-US-AndrewNeural' : 'nl-NL-FennaNeural',
    });

    assert.equal(pkg.format, '9:16');
    assert.equal(pkg.hookCandidates.length, 5);
    for (const h of pkg.hookCandidates) {
      assert.ok(h.wordCount > 0 && h.wordCount <= 9, `Hook '${h.hook}' exceeded 9 words: ${h.wordCount}`);
      assert.ok(h.score > 0 && h.score <= h.maxScore);
    }

    assert.ok(pkg.wordCount >= 55 && pkg.wordCount <= 70, `Word count ${pkg.wordCount} not in 55..70`);
    assert.ok(
      pkg.estimatedDurationSec >= 20 && pkg.estimatedDurationSec <= 26,
      `Duration ${pkg.estimatedDurationSec}s not in 20..26s`,
    );
    assert.ok(pkg.qualityCheck.hookWordCount <= 9, `Hook words ${pkg.qualityCheck.hookWordCount} > 9`);
    assert.ok(pkg.qualityCheck.maxShotSec <= 4.5, `Max shot ${pkg.qualityCheck.maxShotSec}s > 4.5s`);
    assert.equal(pkg.qualityCheck.blocked, false, `Unexpected blockers: ${pkg.qualityCheck.blockerReasons.join(', ')}`);
    assert.equal(pkg.qualityCheck.passedAll, true);
    assert.ok(pkg.researchCitation !== null, 'Expected established psychology citation');
    assert.ok(pkg.script.includes(pkg.exactSentence), 'Expected exact usable sentence inside script');
    assert.doesNotMatch(pkg.script, /\b(subscribe|welcome back|thanks for watching|abonneer)\b/i);
  }
});

test('runQualityCheckChecklist blocks violations and flags scripts without research citation', () => {
  const longBeat = {
    say: 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen.',
    title: 'LONG HOOK',
    prop: 'warning' as const,
    figures: [{ who: 'a' as const, pose: 'idle' as const, at: 'center' as const }],
  };
  const qcBlocked = runQualityCheckChecklist({
    beats: [longBeat, longBeat, longBeat, longBeat, longBeat, longBeat],
    tempo: 'rustig',
    titleOrTopic: 'Completely unknown unverified claim xyz',
    researchCitation: null,
  });

  assert.equal(qcBlocked.blocked, true);
  assert.equal(qcBlocked.needsRegeneration, true);
  assert.equal(qcBlocked.flaggedNoSource, true);
  assert.ok(qcBlocked.blockerReasons.length >= 3);
  assert.equal(qcBlocked.checks.find((c) => c.key === 'hook_words')?.blocking, true);
  assert.equal(qcBlocked.checks.find((c) => c.key === 'max_shot')?.blocking, true);
  assert.equal(qcBlocked.checks.find((c) => c.key === 'words')?.blocking, true);
  assert.equal(qcBlocked.checks.find((c) => c.key === 'research_source')?.passed, false);
});

test('generateFiveHooks respects 9-word cap across all hook styles', () => {
  const hooks = generateFiveHooks({
    topic: 'How To Set Strong Boundaries Without Feeling Guilty In Relationships',
    theme: 'grenzen',
    language: 'en',
  });
  assert.equal(hooks.length, 5);
  assert.ok(hooks.every((h) => h.wordCount <= 9));
  for (let i = 1; i < hooks.length; i++) {
    assert.ok(hooks[i - 1].score >= hooks[i].score);
  }
});

test('frame 0 shows hook title, stick figure, and prop immediately with zero fade-in', () => {
  const pkg = buildUnspokenStandardPackage({
    topicOrTitle: 'Why silence builds immediate authority',
    language: 'en',
    lockedVoice: 'en-US-AndrewNeural',
  });
  const timeline = buildSceneTimeline(pkg.beats, pkg.tempo);
  const frame0 = computeStageFrame('9:16', timeline, 0);

  assert.equal(frame0.beatIndex, 0);
  assert.equal(frame0.titleAnim.opacity, 1);
  assert.ok(frame0.titleAnim.scale >= 1);
  assert.ok(frame0.titleLines.length >= 1);
  assert.equal(frame0.figures[0].opacity, 1);
  if (frame0.prop) {
    assert.equal(frame0.prop.opacity, 1);
  }
});

test('evaluateLearningLoop waits until 10 videos before drawing conclusions and varies 1 thing at a time', () => {
  const makeSnap = (idx: number, hookType: 'question_curiosity' | 'claim_contrast' | 'story_situation'): YoutubeShortMetric => ({
    videoId: `vid_${idx}`,
    title: `Short ${idx} about dating silence`,
    publishedAt: '2026-12-01T12:00:00Z',
    durationSec: 23,
    views: 5000 + idx * 100,
    likes: 100,
    comments: 5,
    hookType,
    studioViewedPct: 68 + (hookType === 'question_curiosity' ? 8 : 0),
    avgViewPercentage: 55 + (hookType === 'question_curiosity' ? 14 : 0),
  });

  const smallSample = [1, 2, 3, 4].map((i) => makeSnap(i, 'claim_contrast'));
  const smallLoop = evaluateLearningLoop(smallSample, [], 10);
  assert.equal(smallLoop.sampleCount, 4);
  assert.equal(smallLoop.canDrawConclusions, false);
  assert.equal(smallLoop.variedDimension, 'hook_type');
  assert.ok(smallLoop.conclusionText.includes('4/10'));

  const tenSample = [
    ...Array.from({ length: 5 }, (_, i) => makeSnap(i, 'question_curiosity')),
    ...Array.from({ length: 5 }, (_, i) => makeSnap(i + 5, 'claim_contrast')),
  ];
  const fullLoop = evaluateLearningLoop(tenSample, [], 10);
  assert.equal(fullLoop.sampleCount, 10);
  assert.equal(fullLoop.canDrawConclusions, true);
  assert.ok(['hook_type', 'topic', 'length'].includes(fullLoop.variedDimension));
  assert.ok(fullLoop.heldConstantDescription.length > 10);
});

test('buildMostViralVideoDraft produces complete researched 9:16 video passing quality checks', () => {
  const draft = buildMostViralVideoDraft({
    snapshots: [],
    videos: [],
    lockedVoice: 'en-US-AndrewNeural',
    language: 'en',
  });
  assert.equal(draft.format, '9:16');
  assert.equal(draft.hookCandidates.length, 5);
  assert.equal(draft.qualityCheck.blocked, false);
  assert.ok(draft.researchNotes.length >= 3);
  assert.ok(draft.researchCitation !== null);
  assert.ok(draft.productionTable.length === draft.beats.length);
  assert.ok(draft.factualClaims.length >= 1 && draft.factualClaims.every((c) => c.status === 'verify'));
  assert.equal(isKeyCaptionWord('"silence"'), true);
  assert.equal(isKeyCaptionWord('because'), false);
});

test('evaluateLearningLoop handles null/missing video titles safely', () => {
  const snap: YoutubeShortMetric = {
    videoId: 'vid_1',
    title: 'Calm silence wins',
    publishedAt: '2026-12-25T10:00:00Z',
    durationSec: 23,
    views: 1000,
    likes: 50,
    comments: 2,
  };
  const brokenRow = { id: 'broken_1', title: null, status: 'posted', render_progress: null };
  const loop = evaluateLearningLoop([snap], [brokenRow as never], 10);
  assert.equal(loop.sampleCount, 2);
});

test('evaluateLearningLoop deduplicates manual snapshot and matching studio video by title', () => {
  const manualSnapshot: YoutubeShortMetric = {
    videoId: 'manual_123',
    title: 'How To Make Them Chase You (Without Playing Games)',
    publishedAt: '2026-12-24T10:00:00Z',
    durationSec: 23,
    views: 0,
    likes: 0,
    comments: 0,
    studioViewedPct: 64.4,
    avgViewPercentage: 45,
  };
  const studioVideo = {
    id: 'local_abc',
    user_id: 'guest',
    title: 'How To Make Them Chase You (Without Playing Games)',
    script: 'Sample script',
    voice: 'en-US-AndrewNeural',
    format: '9:16' as const,
    style: 'stickman',
    tempo: 'normaal' as const,
    target_seconds: 23,
    voiceover_duration: 23,
    status: 'approved' as const,
    beats: [],
    beat_durations: [],
    render_progress: {
      hook_type: 'question_curiosity',
      approval: {
        studioViewedPct: 64.4,
        manualApvPct: 45,
      },
    },
    created_at: '2026-12-24T09:00:00Z',
    updated_at: '2026-12-24T10:00:00Z',
  };

  const loop = evaluateLearningLoop([manualSnapshot], [studioVideo as never], 10);
  assert.equal(loop.sampleCount, 1);
  assert.equal(loop.entries.length, 1);
  assert.equal(loop.entries[0].stayedToWatchPct, 64.4);
  assert.equal(loop.entries[0].avgViewPercentage, 45);
});

test('writeGrammaticalSceneHeadline returns grammatical 2-5 word titles', () => {
  const cases = [
    ['You do not need to argue louder when voices rise.', 'flame', 'angry'],
    ['Here is the trick to stay calm when attacked.', 'shield', 'tense'],
    ['When you ask one calm question their arms uncross.', 'question', 'curious'],
    ['Really listen and nod while they finish speaking.', 'speech', 'relaxed'],
  ] as const;
  for (const [line, prop, emotion] of cases) {
    const h = writeGrammaticalSceneHeadline(line, prop, emotion);
    const words = h.split(/\s+/).filter(Boolean);
    assert.ok(words.length >= 2 && words.length <= 5, `Headline "${h}" should be 2-5 words`);
    assert.doesNotMatch(h, /DON'T NEED ARGUE|HERE'S TRICK STAY/i);
  }
});

test('buildHowToWinAnyConversationStoryboard satisfies all renderer & validation rules', () => {
  const sb = buildHowToWinAnyConversationStoryboard();
  assert.equal(sb.validation.ok, true, JSON.stringify({ summary: sb.validation.summaryIssues, scenes: sb.validation.scenes.filter((s) => !s.ok) }));
  assert.equal(sb.qualityCheck.blocked, false, sb.qualityCheck.blockerReasons.join('; '));
  assert.ok(sb.totalDurationSec >= 20 && sb.totalDurationSec <= 26, `Expected 20-26s, got ${sb.totalDurationSec}s`);
  assert.ok(sb.wordCount >= 55 && sb.wordCount <= 70, `Expected 55-70 words, got ${sb.wordCount}`);
  assert.ok(sb.validation.maxShotSec <= 2.5, `Expected max shot <= 2.5s, got ${sb.validation.maxShotSec}s`);
  assert.equal(sb.validation.hasForbiddenOutro, false);
  assert.doesNotMatch(sb.script, /follow for more|subscribe|abonneer/i);

  // Verify no figure repeats the exact same pose in consecutive scenes
  for (let i = 1; i < sb.beats.length; i++) {
    const prev = sb.beats[i - 1].figures;
    const cur = sb.beats[i].figures;
    for (const f of cur) {
      const pf = prev.find((p) => p.who === f.who);
      if (pf) {
        assert.notEqual(f.pose, pf.pose, `Figure ${f.who} held pose "${f.pose}" across scenes ${i} and ${i + 1}`);
      }
    }
  }

  // Verify silent-story checks (two persistent characters, room setting, barrier arc, contrast, zero decorative props)
  assert.equal(sb.silentCheck.ok, true, sb.silentCheck.issues.join('; '));
  assert.equal(sb.silentCheck.hasTwoConsistentCharacters, true);
  assert.equal(sb.silentCheck.hasConsistentPositions, true);
  assert.equal(sb.silentCheck.hasConsistentSetting, true);
  assert.equal(sb.silentCheck.hasContrastPair, true);
  assert.equal(sb.silentCheck.hasDecorativeProps, false);
  assert.equal(sb.silentCheck.hasAllFiveStages, true);
  assert.equal(sb.silentCheck.hasBarrierArc, true);
  assert.equal(sb.silentSelfCheck.matchesIntendedMessage, true);
  assert.ok(sb.silentSelfCheck.blindGuess.toLowerCase().includes('wall'));

  // Verify exact frame-0 hook, clashing shout bubbles, expressive FX, accessories, barrier, overhead, and check ending
  const timeline = buildSceneTimeline(sb.beats, sb.tempo);
  const f0 = computeStageFrame('9:16', timeline, 0);
  assert.equal(f0.titleAnim.opacity, 1);
  assert.equal(f0.figures[0].opacity, 1);
  assert.equal(f0.figures[1].opacity, 1);
  assert.equal(f0.figures[0].accessory, 'yellow_scarf');
  assert.equal(f0.figures[1].accessory, 'plain');
  assert.equal(f0.figures[0].leftHand, 'fist');
  assert.equal(f0.barrier, 'growing');
  assert.equal(f0.contrastTone, 'wrong');
  assert.equal(f0.roomSetting, 'conversation_room');
  assert.equal(f0.bubbles.length, 2);
  assert.equal(f0.bubbles[0].style, 'shout');
  assert.equal(f0.bubbles[1].style, 'shout');
  assert.equal(f0.figures[0].fx, 'dragon_shout');
  assert.equal(f0.figures[1].fx, 'angry_steam');

  const overheadIdx = sb.beats.findIndex((b) => b.camera === 'overhead');
  assert.ok(overheadIdx >= 0);
  const fOverhead = computeStageFrame('9:16', timeline, timeline.items[overheadIdx].startFrame + 2);
  assert.equal(fOverhead.camera, 'overhead');
  assert.equal(fOverhead.contrastTone, 'pause');
  assert.equal(fOverhead.figures.length, 2);

  const breakingIdx = sb.beats.findIndex((b) => b.barrier === 'breaking');
  assert.ok(breakingIdx >= 0);
  const fBreaking = computeStageFrame('9:16', timeline, timeline.items[breakingIdx].startFrame + 12);
  assert.equal(fBreaking.barrier, 'breaking');
  assert.ok(fBreaking.barrierProgress > 0 && fBreaking.barrierProgress < 1);

  const last = sb.beats[sb.beats.length - 1];
  assert.ok(last.figures.every((f) => f.emotion === 'relaxed'));
  assert.equal(last.barrier, 'gone');
  assert.equal(last.contrastTone, 'right');
  assert.equal(last.speechBubbles?.[0]?.style, 'check');
});

test('validateSilentStory rejects solo shots, swapped positions, and decorative props', () => {
  const sb = buildHowToWinAnyConversationStoryboard();
  const soloBroken = sb.beats.map((b, i) => (i === 4 ? { ...b, figures: [b.figures[0]] } : b));
  assert.equal(validateSilentStory(soloBroken).hasTwoConsistentCharacters, false);
  assert.equal(validateSilentStory(soloBroken).ok, false);

  const swapped = sb.beats.map((b, i) =>
    i === 2
      ? {
          ...b,
          figures: [
            { ...b.figures[0], at: 'right' as const },
            { ...b.figures[1], at: 'left' as const },
          ],
        }
      : b,
  );
  assert.equal(validateSilentStory(swapped).hasConsistentPositions, false);

  const decorative = sb.beats.map((b, i) => (i === 0 ? { ...b, prop: 'heart' as const } : b));
  assert.equal(validateSilentStory(decorative).hasDecorativeProps, true);
  assert.equal(validateSilentStory(decorative).ok, false);

  assert.equal(runSilentStorySelfCheck(decorative).matchesIntendedMessage, false);
});

test('pose interpolation and hand shapes smoothly bridge actions', () => {
  const shout = getPoseGeometry('shout', 0);
  const listen = getPoseGeometry('listen', 0);
  const mid = interpolatePoseGeometry(shout, listen, 0.5);
  assert.ok(mid.torsoRotate !== undefined);
  assert.equal(defaultHandsForPose('shout').leftHand, 'fist');
  assert.equal(defaultHandsForPose('point').rightHand, 'point');
  assert.equal(defaultHandsForPose('stop_hand').rightHand, 'open');
  assert.equal(defaultHandsForPose('listen').leftHand, 'open');
});

test('validateSceneStoryboard flags emotion-symbol mismatch and forbidden outro CTA', () => {
  const bad = validateSceneStoryboard(
    {
      say: 'He started yelling angrily. Follow for more!',
      title: "DON'T NEED ARGUE",
      prop: 'heart',
      figures: [{ who: 'a', pose: 'shout', at: 'center', emotion: 'angry' }],
    },
    0,
    'snel',
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((i) => i.includes('word-stripped')));
  assert.ok(bad.issues.some((i) => i.includes('forbidden outro')));
  assert.ok(bad.issues.some((i) => i.includes('clashes with emotion')));
});

test('validateFullStoryboard flags total duration outside 20-26s', () => {
  const rep = validateFullStoryboard(
    [
      {
        say: 'Stop arguing right now.',
        title: 'STOP ARGUING NOW',
        prop: 'flame',
        figures: [{ who: 'a', pose: 'shout', at: 'center', emotion: 'angry' }],
      },
    ],
    'snel',
  );
  assert.equal(rep.ok, false);
  assert.ok(rep.summaryIssues.some((i) => i.includes('20-26s')));
});

test('1 sentence or comma clause = 1 beat, preserves quotes for bubbles only, and creates seamless loop endings', () => {
  const input =
    "Why do people respect silence? Steadly say: 'Hold On, let me finish that thought' And notice how calm you feel, right away.";
  const sentences = splitIntoSentences(input);
  assert.equal(sentences.length, 2, `Expected 2 sentences (no mid-sentence split), got: ${JSON.stringify(sentences)}`);
  assert.equal(sentences[0], 'Why do people respect silence?');
  assert.ok(sentences[1].includes("Steadly say: 'Hold On, let me finish that thought'"));

  const multi =
    "Steadly say: 'Hold On, let me finish that thought.' And then breathe, slowly.";
  const beats = splitScriptToBeats(multi);
  assert.equal(beats.length, 4, `Expected 4 beats, got ${beats.length}: ${beats.map((b) => b.say).join(' | ')}`);
  assert.equal(beats[0].say, 'Steadly say:');
  assert.equal(beats[0].speechBubbles ?? undefined, undefined);
  assert.equal(beats[1].say, '"Hold On, let me finish that thought."');
  assert.equal(beats[1].speechBubbles?.[0]?.text, 'Hold On, let me finish that thought.');
  assert.ok((beats[1].speechBubbles?.[0]?.text.length ?? 0) <= 40);
  assert.equal(beats[2].say, 'And then breathe,');
  assert.equal(beats[2].speechBubbles ?? undefined, undefined);
  assert.equal(beats[3].say, 'slowly.');
  assert.equal(beats[3].speechBubbles ?? undefined, undefined);

  const numBeats = splitScriptToBeats('He saved $1,000, then walked away.');
  assert.equal(numBeats.length, 2);
  assert.equal(numBeats[0].say, 'He saved $1,000,');
  assert.equal(numBeats[1].say, 'then walked away.');

  const quotedBubble = extractQuotedTextForBubble("Steadly say: 'Hold On, let me finish that thought'");
  assert.ok(quotedBubble);
  assert.equal(quotedBubble.text, 'Hold On, let me finish that thought');
  assert.ok(!/steadly/i.test(quotedBubble.text));

  for (const lang of ['en', 'nl'] as const) {
    const pkg = buildUnspokenStandardPackage({
      topicOrTitle: lang === 'en' ? 'Why calm silence earns instant respect' : 'Waarom rustige stilte direct respect afdwingt',
      language: lang,
      lockedVoice: lang === 'en' ? 'en-US-AndrewNeural' : 'nl-NL-FennaNeural',
      loopEndings: true,
    });
    assert.ok(pkg.beats.length >= 5);
    const quoteBeats = pkg.beats.filter((b) => (b.speechBubbles?.length ?? 0) > 0);
    assert.equal(quoteBeats.length, 1, 'Expected standalone quote beat with speech bubble');
    assert.ok(pkg.qualityCheck.wordCount >= 55 && pkg.qualityCheck.wordCount <= 70);
    for (let i = 0; i < pkg.beats.length - 1; i++) {
      const say = pkg.beats[i].say.trim();
      assert.match(say, /[,.!?]["”'’]?$/, `Beat ${i} did not end with sentence or comma punctuation: "${say}"`);
      const bubble = pkg.beats[i].speechBubbles?.[0]?.text;
      if (bubble) {
        assert.ok(bubble.length <= 40, `Bubble exceeded 40 chars: ${bubble}`);
        assert.doesNotMatch(bubble, /^(steadly|calmly|softly|firmly|zeg|say)\b.*:/i);
      }
    }
    const last = pkg.beats[pkg.beats.length - 1];
    assert.equal(last.loopEnding, true);
    assert.doesNotMatch(last.say.trim(), /(\.\.\.|…|[.!?])$/, `Loop ending should stay open: "${last.say}"`);
    assert.equal(isLoopBridgeLine(last.say), true);
  }

  assert.equal(buildSeamlessLoopBridge('Why do calm people win?', 'en'), 'And that is the exact reason');
  assert.equal(buildSeamlessLoopBridge('Waarom werkt stilte zo goed?', 'nl'), 'En dat is precies de reden');
});

test('Claude video critique fixes: apostrophes, full bubbles, selective headlines, close-up punches, no blackout on gone, room continuity, and 1.5x subtitles', () => {
  const script =
    "If I wanted to ruin your reputation, I wouldn't talk behind your back—I'd defend you. " +
    'One bad day, one snap at a friend. Next day I tell everyone, "Be nice, she\'s going through a lot." ' +
    'Sounds sweet, right? Now they think something\'s wrong with you. ' +
    'That night I text you: "They talked, I defended you." ' +
    'You cut them off, and I tell them, "See? Told you." ' +
    'Zero bad words, all your friends gone. ' +
    'If someone says, "I defended you," ask, "What did they say?"';

  const beats = splitScriptToBeats(script, { format: '9:16' });
  assert.ok(beats.length >= 6);

  // 1. Zero meta / director text in any beat title or bubble
  for (const b of beats) {
    const title = (b.title ?? '').trim();
    assert.doesNotMatch(title, /\b(TEXT CONVERSATION|HET APP-GESPREK|ACTIVE CHAT|ACTIEF GESPREK|OPEN QUESTION)\b/i);
    assert.doesNotMatch(title, /\b(ID DEFEND|SOMETHINGS)\b/);
    for (const sb of b.speechBubbles ?? []) {
      assert.doesNotMatch(sb.text, /short\s*&\s*calm\s*reply|chat\s*·\s*@|active\s*chat/i);
      assert.doesNotMatch(sb.text, /\b(WITH|FOR|TO|OF|FROM)\s*$/i, `Dangling preposition in bubble: "${sb.text}"`);
    }
  }

  // 2. Headline apostrophe preservation
  const hDefend = writeGrammaticalSceneHeadline("I wouldn't talk behind your back—I'd defend you.", 'speech', 'confident');
  assert.doesNotMatch(hDefend, /\bID\b/);
  const hSomething = writeGrammaticalSceneHeadline("Now they think something's wrong with you.", 'question', 'tense');
  assert.doesNotMatch(hSomething, /\bSOMETHINGS\b/);

  // 3. Selective headlines: Beat 0 (hook) has a title; total titled beats <= 4 across long multi-beat script
  assert.ok((beats[0].title ?? '').trim().length >= 3);
  const titledCount = beats.filter((b) => (b.title ?? '').trim().length > 0).length;
  assert.ok(titledCount >= 1 && titledCount <= 4, `Expected <= 4 selective headlines, got ${titledCount}`);

  // 4. Punchline close-ups & visibility on "all your friends gone" + "Told you."
  const goneIdx = beats.findIndex((b) => /all your friends gone/i.test(b.say));
  assert.ok(goneIdx >= 0, 'Expected beat for "all your friends gone"');
  assert.equal(beats[goneIdx].camera, 'close_up_eyes');
  const goneFx = planBeatCinematicFx({
    say: beats[goneIdx].say,
    beatIndex: goneIdx,
    totalBeats: beats.length,
    durationSec: 2.0,
  });
  assert.notEqual(goneFx.transition, 'finger_snap_blackout', 'Must never crush "all your friends gone" to near-black');
  assert.equal(evaluateCinematicFx(goneFx, 0.15, 2.0).blackoutAlpha, 0);

  const tl = buildSceneTimeline(beats, 'normaal');
  const goneFrame = computeStageFrame('9:16', tl, tl.items[goneIdx].startFrame + 18);
  assert.equal(goneFrame.camera, 'close_up_eyes');
  assert.ok(goneFrame.cameraZoom >= 1.55, `Expected punchline close-up zoom >= 1.55, got ${goneFrame.cameraZoom}`);
  assert.ok(goneFrame.figures.every((f) => f.opacity >= 0.76), 'Characters must remain clearly visible on dark turning points');

  // 5. Phone chat beat has no meta header text
  const textIdx = beats.findIndex((b) => /text you/i.test(b.say));
  assert.ok(textIdx >= 0);
  const textFrame = computeStageFrame('9:16', tl, tl.items[textIdx].startFrame + 20);
  assert.equal(textFrame.scenicProp?.chatThread?.contactLabel ?? '', '');
  assert.equal(textFrame.scenicProp?.chatThread?.statusLabel ?? '', '');

  // 6. Coherent room continuity across sequential beats (holds room >= 3 beats unless strong location trigger)
  let previousRoom: ReturnType<typeof pickNoirRoomForBeat> | undefined;
  let holds = 0;
  for (let i = 0; i < beats.length; i++) {
    const rm = pickNoirRoomForBeat({
      say: beats[i].say,
      beatIndex: i,
      totalBeats: beats.length,
      prevRoom: previousRoom,
    });
    if (previousRoom && rm === previousRoom) holds++;
    previousRoom = rm;
  }
  assert.ok(holds >= 3, `Expected coherent room holding across multi-beat narrative, holds=${holds}`);

  // 7. Larger 1.5x mobile subtitle font size verified in canvas subtitle helper
  const measuredFonts: string[] = [];
  const fakeCtx = {
    save() {},
    restore() {},
    measureText: (t: string) => ({ width: t.length * 24 }),
    strokeText() {},
    fillText() {},
    set font(v: string) {
      measuredFonts.push(v);
    },
    get font() {
      return measuredFonts[measuredFonts.length - 1] ?? '';
    },
    textAlign: 'center',
    textBaseline: 'middle',
    lineJoin: 'round',
    miterLimit: 2,
    lineWidth: 1,
    strokeStyle: '#000',
    fillStyle: '#fff',
    shadowColor: 'transparent',
    shadowBlur: 0,
  } as unknown as CanvasRenderingContext2D;
  drawSubtitleChunkToContext(
    fakeCtx,
    [
      { word: 'all', active: false },
      { word: 'your', active: false },
      { word: 'friends', active: false },
      { word: 'gone', active: true },
    ],
    1080,
    1920,
    true,
  );
  assert.ok(measuredFonts.some((f) => /\b82px\b/.test(f)), `Expected ~82px vertical subtitle font, got ${measuredFonts.join(', ')}`);
});

test('Reputation isolation: clear I/you/they roles, hook fade after 2s, phone flinch, bystanders exit, and closing warningAccent', () => {
  const script =
    "If I wanted to ruin your reputation, I wouldn't talk behind your back. I'd defend you. " +
    'One bad day, one snap at a friend. Next day I tell everyone, "Be nice, she\'s going through a lot." ' +
    'Sounds sweet, right? Now they think something\'s wrong with you. ' +
    'That night I text you: "They talked, I defended you." ' +
    'You cut them off, and I tell them, "See? Told you." ' +
    'Zero bad words, all your friends gone. ' +
    'If someone says, "I defended you," ask, "What did they say?"';

  const beats = splitScriptToBeats(script, { format: '9:16' });
  const tl = buildSceneTimeline(beats, 'normaal');

  // 1. Beat 0 hook fades out after ~2s
  assert.ok((beats[0].title ?? '').trim().length >= 3, 'Beat 0 must have a hook title');
  const hookStart = computeStageFrame('9:16', tl, tl.items[0].startFrame);
  assert.equal(hookStart.titleAnim.opacity, 1);
  const hookFadeFrame = tl.items[0].startFrame + Math.min(68, tl.items[0].durationFrames - 1);
  const hookEnd = computeStageFrame('9:16', tl, hookFadeFrame);
  if (tl.items[0].durationFrames > 66) {
    assert.equal(hookEnd.titleAnim.opacity, 0);
  }

  // 2. Behind-the-back bystanderGroup progression: listen -> turn_away -> exit_frame
  const tellIdx = beats.findIndex((b) => /tell everyone/i.test(b.say));
  const doubtIdx = beats.findIndex((b) => /something's wrong with you/i.test(b.say));
  const cutIdx = beats.findIndex((b) => /cut them off/i.test(b.say));
  const exitIdx = beats.findIndex((b) => /zero bad words/i.test(b.say));
  assert.ok(tellIdx >= 0 && doubtIdx > tellIdx && cutIdx > doubtIdx && exitIdx > cutIdx, 'Expected progression beats');

  assert.equal(beats[tellIdx].bystanderGroup?.state, 'listen');
  assert.equal(beats[doubtIdx].bystanderGroup?.state, 'turn_away');
  assert.equal(beats[cutIdx].bystanderGroup?.state, 'turn_away');
  assert.equal(beats[exitIdx].bystanderGroup?.state, 'exit_frame');

  const tellFrame = computeStageFrame('9:16', tl, tl.items[tellIdx].startFrame + 18);
  assert.equal(tellFrame.bystanders.length, 3);
  assert.ok(tellFrame.bystanders.every((bg) => bg.color === '#828998'));
  const tellFigA = tellFrame.figures.find((f) => f.fig.who === 'a');
  const tellFigB = tellFrame.figures.find((f) => f.fig.who === 'b');
  assert.ok(tellFigA && tellFigB);
  assert.equal(tellFigA.fig.isMain, true);
  assert.ok(tellFigB.x - tellFigA.x >= 450, `Expected clear separation between manipulator (${tellFigA.x}) and excluded target (${tellFigB.x})`);

  const exitLateFrame = computeStageFrame('9:16', tl, tl.items[exitIdx].startFrame + tl.items[exitIdx].durationFrames - 2);
  assert.equal(exitLateFrame.bystanders.length, 0, 'Gray bystanders must exit frame completely by end of exit_frame beat');

  // 3. No physical punch for verbal snap, no giant clock on "One bad day" / "Next day"
  const snapIdx = beats.findIndex((b) => /snap at a friend/i.test(b.say));
  assert.ok(snapIdx >= 0);
  assert.ok(!beats[snapIdx].figures?.some((f) => f.pose === 'punch' || f.pose === 'walk_and_punch'));
  const badDayIdx = beats.findIndex((b) => /one bad day/i.test(b.say));
  if (badDayIdx >= 0) {
    assert.notEqual(beats[badDayIdx].scenicAction, 'clock_giant');
  }
  assert.notEqual(beats[tellIdx].scenicAction, 'clock_giant');

  // 4. Phone notification "They talked, I defended you." -> who: 'a', phone_glow, targetReaction: 'flinch' on 'b'
  const phoneIdx = beats.findIndex((b) => /they talked/i.test(b.say));
  assert.ok(phoneIdx >= 4, `Expected phone beat at index > 3, got ${phoneIdx}`);
  const phoneBeat = beats[phoneIdx];
  assert.equal(phoneBeat.scenicAction, 'phone_glow');
  assert.equal(phoneBeat.targetReaction, 'flinch');
  const phoneFrame = computeStageFrame('9:16', tl, tl.items[phoneIdx].startFrame + 14);
  assert.equal(phoneFrame.scenicProp?.kind, 'phone_glow');
  assert.equal(phoneFrame.scenicProp?.chatThread?.messages[0]?.who, 'a');
  assert.match(phoneFrame.scenicProp?.chatThread?.messages[0]?.text ?? '', /They talked/i);
  const flinchB = phoneFrame.figures.find((f) => f.fig.who === 'b');
  assert.ok(flinchB, 'Target b must appear during phone notification flinch');
  assert.equal(flinchB.eyesClosed, true);

  // notification_pop SFX fires even when phone beat idx > 3
  const phoneFx = planBeatCinematicFx({
    say: phoneBeat.say,
    beatIndex: phoneIdx,
    totalBeats: beats.length,
    durationSec: 2.4,
    scenicAction: phoneBeat.scenicAction,
  });
  assert.equal(phoneFx.sfx, 'notification_pop');

  // 5. "See? Told you." keeps camera normal and shows 'a' bubble
  const toldIdx = beats.findIndex((b) => /told you/i.test(b.say));
  assert.ok(toldIdx >= 0);
  assert.equal(beats[toldIdx].camera ?? 'normal', 'normal');
  assert.equal(beats[toldIdx].speechBubbles?.[0]?.who, 'a');

  // 6. Closing "What did they say?" has warningAccent, pauseBefore, normal camera, 'b' question bubble, zero topicArcs
  const askIdx = beats.findIndex((b) => /what did they say/i.test(b.say));
  assert.ok(askIdx >= 0);
  const askBeat = beats[askIdx];
  assert.equal(askBeat.warningAccent, true);
  assert.equal(askBeat.pauseBefore, true);
  assert.equal(askBeat.camera ?? 'normal', 'normal');
  assert.equal(askBeat.speechBubbles?.[0]?.who, 'b');
  assert.equal(askBeat.speechBubbles?.[0]?.style, 'question');

  const askFrame = computeStageFrame('9:16', tl, tl.items[askIdx].startFrame + 16);
  assert.equal(askFrame.warningAccent, true);
  assert.equal(askFrame.topicArcs.length, 0);
  assert.equal(askFrame.pickupFlight, null);

  // Quality gate & repair preserve warningAccent and bystanderGroup cleanly
  const repaired = repairBeatsForQualityGate(beats, script);
  assert.equal(repaired[askIdx].warningAccent, true);
  const report = runPreExportQualityGate({ script, beats: repaired, format: '9:16' });
  assert.equal(report.blocked, false, `Quality gate blocked: ${report.blockerReasons.join(' | ')}`);
});

