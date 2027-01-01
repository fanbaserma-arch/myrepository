import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAIN_YELLOW_COLOR,
  SECOND_WHITE_COLOR,
  THIRD_PERSON_COLOR,
  analyzePronounRoles,
  resolveBystanderColor,
  resolveFigureColor,
} from './pronounRoles';
import { computeStageFrame } from './stageLayout';
import { buildSceneTimeline, sanitizeBeats, splitScriptToBeats } from './timeline';

test('analyzePronounRoles accurately maps EN & NL pronouns to canonical roles', () => {
  const enI = analyzePronounRoles("I know what I'm doing.");
  assert.equal(enI.hasI, true);
  assert.equal(enI.hasYou, false);
  assert.equal(enI.hasThirdPerson, false);
  assert.equal(enI.hasThey, false);
  assert.equal(enI.hasWe, false);

  const nlIk = analyzePronounRoles('Ik blijf rustig bij mijn keuze.');
  assert.equal(nlIk.hasI, true);
  assert.equal(nlIk.hasYou, false);

  const enYou = analyzePronounRoles("You're staying calm for yourself.");
  assert.equal(enYou.hasYou, true);
  assert.equal(enYou.hasI, false);

  const nlJij = analyzePronounRoles('Jij kiest wat bij jouw grenzen past.');
  assert.equal(nlJij.hasYou, true);
  assert.equal(nlJij.hasI, false);

  const enHe = analyzePronounRoles('He smiled at him.');
  assert.equal(enHe.hasThirdPerson, true);
  assert.equal(enHe.hasHe, true);
  assert.equal(enHe.thirdPersonGender, 'boy');

  const enShe = analyzePronounRoles('She guarded her peace.');
  assert.equal(enShe.hasThirdPerson, true);
  assert.equal(enShe.hasShe, true);
  assert.equal(enShe.thirdPersonGender, 'girl');

  // Dutch possessive "zijn" vs copula "zijn"
  const nlPossZijn = analyzePronounRoles('Hij verloor zijn geduld.');
  assert.equal(nlPossZijn.hasHe, true);
  assert.equal(nlPossZijn.hasThey, false);

  const nlCopulaZijn = analyzePronounRoles('We zijn vandaag sterker.');
  assert.equal(nlCopulaZijn.hasWe, true);
  assert.equal(nlCopulaZijn.hasHe, false);

  const nlCopulaDatZijn = analyzePronounRoles('Dat zijn goede regels.');
  assert.equal(nlCopulaDatZijn.hasHe, false);

  // Dutch "zij" / "ze" singular vs plural verb
  const nlZijSingular = analyzePronounRoles('Zij blijft stil en kijkt weg.');
  assert.equal(nlZijSingular.hasShe, true);
  assert.equal(nlZijSingular.hasThey, false);
  assert.equal(nlZijSingular.thirdPersonGender, 'girl');

  const nlZijPlural = analyzePronounRoles('Zij praten achter jouw rug.');
  assert.equal(nlZijPlural.hasThey, true);
  assert.equal(nlZijPlural.hasShe, false);
  assert.equal(nlZijPlural.hasYou, true);

  const nlZijAlleen = analyzePronounRoles('Zij alleen weet het antwoord.');
  assert.equal(nlZijAlleen.hasShe, true);
  assert.equal(nlZijAlleen.hasThey, false);

  const nlWe = analyzePronounRoles('Wij beschermen onze rust.');
  assert.equal(nlWe.hasWe, true);
  assert.equal(nlWe.hasThey, false);

  const enThey = analyzePronounRoles('They talked behind them.');
  assert.equal(enThey.hasThey, true);
  assert.equal(enThey.hasWe, false);
});

test('color helpers enforce yellow I, white You, blue He/She, white They group, yellow We group', () => {
  assert.equal(resolveFigureColor('a'), MAIN_YELLOW_COLOR);
  assert.equal(resolveFigureColor('b'), SECOND_WHITE_COLOR);
  assert.equal(resolveFigureColor('c'), THIRD_PERSON_COLOR);
  assert.equal(resolveBystanderColor('white'), SECOND_WHITE_COLOR);
  assert.equal(resolveBystanderColor('yellow'), MAIN_YELLOW_COLOR);
  assert.equal(resolveBystanderColor('gray'), '#828998');
});

test('splitScriptToBeats & computeStageFrame render 3 distinct characters, white they-group, yellow we-group, and opposing groups', () => {
  // 1. I + you + him -> 3 distinct foreground figures with non-overlapping x positions
  const trioBeat = splitScriptToBeats('I stay calm while you point at him.')[0];
  assert.ok(trioBeat);
  assert.deepEqual(
    trioBeat.figures.map((f) => f.who),
    ['a', 'b', 'c'],
  );
  assert.equal(trioBeat.figures.find((f) => f.who === 'c')?.gender, 'boy');

  const trioTl = buildSceneTimeline(sanitizeBeats([trioBeat]), 'normaal');
  const trioFrame = computeStageFrame('9:16', trioTl, 16);
  assert.equal(trioFrame.figures.length, 3);
  const xs = trioFrame.figures.map((f) => f.x).sort((x, y) => x - y);
  assert.ok(xs[1] - xs[0] >= 240, `Expected clear left-center separation: ${xs.join(', ')}`);
  assert.ok(xs[2] - xs[1] >= 240, `Expected clear center-right separation: ${xs.join(', ')}`);

  // 2. They talk behind your back -> white figure b + white group
  const theyBeat = splitScriptToBeats('They talk behind your back.')[0];
  assert.ok(theyBeat);
  assert.equal(theyBeat.bystanderGroup?.tone, 'white');
  assert.ok(theyBeat.figures.some((f) => f.who === 'b'));
  const theyFrame = computeStageFrame('9:16', buildSceneTimeline(sanitizeBeats([theyBeat]), 'normaal'), 16);
  assert.equal(theyFrame.bystanders.length, 3);
  assert.ok(theyFrame.bystanders.every((bg) => bg.color === SECOND_WHITE_COLOR));

  // 3. We stay quiet while they panic -> yellow group left vs white group right
  const duelGroups = splitScriptToBeats('We stay quiet while they panic.')[0];
  assert.ok(duelGroups);
  assert.equal(duelGroups.figures.length, 0);
  assert.equal(duelGroups.bystanderGroup?.tone, 'yellow');
  assert.equal(duelGroups.bystanderGroup?.side, 'left');
  assert.equal(duelGroups.opposingGroup?.tone, 'white');
  assert.equal(duelGroups.opposingGroup?.side, 'right');

  const duelFrame = computeStageFrame('9:16', buildSceneTimeline(sanitizeBeats([duelGroups]), 'normaal'), 16);
  assert.equal(duelFrame.bystanders.length, 6);
  const yellows = duelFrame.bystanders.filter((bg) => bg.color === MAIN_YELLOW_COLOR);
  const whites = duelFrame.bystanders.filter((bg) => bg.color === SECOND_WHITE_COLOR);
  assert.equal(yellows.length, 3);
  assert.equal(whites.length, 3);
  assert.ok(Math.max(...yellows.map((g) => g.x)) < Math.min(...whites.map((g) => g.x)));

  // 4. Dutch pure "Wij blijven sterk." -> centered group of 3 yellow figures
  const wijBeat = splitScriptToBeats('Wij blijven sterk.')[0];
  assert.ok(wijBeat);
  assert.equal(wijBeat.figures.length, 0);
  assert.equal(wijBeat.bystanderGroup?.tone, 'yellow');
  assert.equal(wijBeat.bystanderGroup?.side, 'center');
  const wijFrame = computeStageFrame('9:16', buildSceneTimeline(sanitizeBeats([wijBeat]), 'normaal'), 16);
  assert.equal(wijFrame.bystanders.length, 3);
  assert.ok(wijFrame.bystanders.every((bg) => bg.color === MAIN_YELLOW_COLOR));

  // 5. Dutch I + you + she -> yellow a, white b, steel-blue girl c
  const nlTrio = splitScriptToBeats('Ik vertrouw jou, maar zij liegt.')[0];
  assert.ok(nlTrio);
  const nlAll = splitScriptToBeats('Ik vertrouw jou terwijl zij liegt.')[0];
  assert.deepEqual(
    nlAll.figures.map((f) => f.who),
    ['a', 'b', 'c'],
  );
  assert.equal(nlAll.figures.find((f) => f.who === 'c')?.gender, 'girl');

  // 6. Solo pure "you" beat -> white figure b centered
  const pureYou = splitScriptToBeats('You stay completely calm.')[0];
  assert.ok(pureYou);
  assert.equal(pureYou.figures.length, 1);
  assert.equal(pureYou.figures[0].who, 'b');
  assert.equal(pureYou.figures[0].isMain, false);

  // 7. sanitizeBeats preserves c, arrow, speechBubbles, tone, opposingGroup
  const sanitized = sanitizeBeats([
    {
      say: 'I tell you about him.',
      figures: [
        { who: 'a', pose: 'talk', at: 'left', isMain: true },
        { who: 'b', pose: 'listen', at: 'center', isMain: false },
        { who: 'c', pose: 'smile', at: 'right', isMain: false, gender: 'boy' },
      ],
      speechBubbles: [{ who: 'c', text: 'Hi!', style: 'normal' }],
      arrow: { from: 'a', to: 'c' },
      bystanderGroup: { count: 3, state: 'listen', side: 'left', tone: 'yellow' },
      opposingGroup: { count: 3, state: 'listen', side: 'right', tone: 'white' },
    },
  ]);
  assert.equal(sanitized[0].figures.length, 3);
  assert.equal(sanitized[0].figures[2].who, 'c');
  assert.equal(sanitized[0].speechBubbles?.[0].who, 'c');
  assert.deepEqual(sanitized[0].arrow, { from: 'a', to: 'c' });
  assert.equal(sanitized[0].bystanderGroup?.tone, 'yellow');
  assert.equal(sanitized[0].opposingGroup?.tone, 'white');
});
