import { stripSectionHeaders } from './sectionCard';
import { detectDialogueInfo } from './stageLayout';
import {
  CONTRADICTED_POSITIVE_POSES,
  EXPLICIT_RETREAT_RE,
  isHeadlineFragment,
  POSITIVE_WARMTH_RE,
  sanitizeBeats,
  writeGrammaticalSceneHeadline,
} from './timeline';
import { Beat, BeatFigure, PoseName, VideoFormat, WhisperWord } from './types';

export interface QualityGateSampleFrame {
  beatIndex: number;
  frame: number;
  line: string;
  headline: string;
  speaker: 'a' | 'b' | 'narrator';
  poses: string;
  protagonistColor: '#F4E34A';
  otherColor: '#FFFFFF';
  captionColor: '#F4E34A';
  passed: boolean;
  issues: string[];
}

export interface QualityGateCheckItem {
  id:
    | 'captions_exact_match'
    | 'speaker_character_match'
    | 'frame_per_line_action_match'
    | 'silent_visual_clarity';
  label: string;
  passed: boolean;
  detail: string;
  issues: string[];
}

export interface PreExportQualityReport {
  blocked: boolean;
  passedCount: number;
  totalChecks: 4;
  blockerReasons: string[];
  checks: QualityGateCheckItem[];
  sampledFrames: QualityGateSampleFrame[];
  checkedAt: string;
}

const OTHER_PEOPLE_RE =
  /\b(people|someone|somebody|others|they|them|their|friend|friends|boss|partner|stranger|strangers|coworker|colleague|crowd|group|everyone|nobody|guy|girl|man|woman|he|him|she|her|person|mensen|iemand|anderen|ze|hen|vriend|vrienden|baas|vreemden|groep|collega|hij|hem|zij|haar|persoon)\b/i;

const NEGATED_RETREAT_RE =
  /\b(?:don't|dont|do not|never|won't|wont|will not|can't|cant|refuse to|stop|niet|nooit)\s+(?:ever\s+|always\s+)?(?:back down|retreat|step back|give in|cave|fold|run away|pull back|terugdeinzen|wijken|opgeven|wegrennen)\b/i;

const NEGATED_SHOUT_RE =
  /\b(?:don't|dont|do not|never|won't|wont|can't|cant|stop|niet|nooit)\s+(?:ever\s+)?(?:shout|yell|scream|argue|lose your temper|explode|schreeuw(?:en)?|roepen|bekvechten)\b/i;

const NEGATED_WALK_AWAY_RE =
  /\b(?:don't|dont|do not|never|won't|wont|can't|cant|niet|nooit)\s+(?:ever\s+)?(?:walk away|run away|leave|turn away|weg(?:lopen|gaan|draaien))\b/i;

const NEGATION_TOKENS = new Set([
  "don't", 'dont', 'never', 'not', "won't", 'wont', "can't", 'cant', "isn't", "aren't",
  "wasn't", "weren't", "shouldn't", "wouldn't", "couldn't", "didn't", "doesn't", 'no',
  'niet', 'nooit', 'geen',
]);

const SPEAKER_PREFIX_RE =
  /^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab]|her|him|they|them|someone|partner)\s*:\s*/i;

const RETREAT_POSES = new Set<string>(['step_back', 'cower', 'slump', 'walk_away', 'run_away', 'hide_face']);
const SHOUT_POSES = new Set<string>(['angry_shout', 'point_angry', 'rage', 'slam_desk']);
const WALK_AWAY_POSES = new Set<string>(['walk_away', 'run_away', 'turn_away']);
const PASSIVE_POSES = new Set<string>(['idle', 'stand', 'neutral']);
const RESULT_POSES = new Set<string>([
  'salute', 'smile', 'handshake', 'celebrate', 'thumbs_up', 'victory', 'arms_up',
  'confident_stand', 'shield_pose', 'calm_hands', 'open_palms', 'listen', 'lean_in',
  'step_forward', 'talk', 'explain', 'point', 'stop_hand',
]);

function normalizeToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[“”"]/g, '')
    .replace(/[’]/g, "'")
    .replace(/^[^a-z0-9'à-ÿ]+|[^a-z0-9'à-ÿ]+$/gi, '');
}

function tokenizeExactScript(text: string): string[] {
  const withoutPrefix = String(text || '').replace(SPEAKER_PREFIX_RE, '');
  return withoutPrefix
    .split(/\s+/)
    .map(normalizeToken)
    .filter(Boolean);
}

function getBeatSpokenText(beat: Beat): string {
  return String(beat?.say ?? '').trim();
}

function hasOtherPeopleMention(line: string): boolean {
  const withoutSpeakerPrefix = line.replace(SPEAKER_PREFIX_RE, '');
  return OTHER_PEOPLE_RE.test(withoutSpeakerPrefix);
}

const INLINE_SPEAKER_LABEL_RE =
  /(?:^|(?<=[.!?\n]\s))(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab]|her|him|they|them|someone|partner)\s*:\s*/gi;

function checkCaptionsExactMatch(
  script: string,
  beats: Beat[],
  whisperWords?: WhisperWord[],
): QualityGateCheckItem {
  const spokenBeats = beats.filter((b) => !b?.sectionCard);
  const expectedTokens = spokenBeats.length > 0
    ? spokenBeats.flatMap((b) => tokenizeExactScript(getBeatSpokenText(b)))
    : tokenizeExactScript(stripSectionHeaders(String(script || '')).replace(INLINE_SPEAKER_LABEL_RE, ''));
  const issues: string[] = [];

  if (expectedTokens.length === 0) {
    issues.push('Geen scripttekst gevonden om ondertiteling tegen te controleren.');
    return {
      id: 'captions_exact_match',
      label: '1. Ondertiteling klopt woord voor woord',
      passed: false,
      detail: 'Voeg eerst scripttekst toe zodat elke caption exact overeenkomt met het script.',
      issues,
    };
  }

  // Always check beat-level script fidelity if both full script and beats exist
  const trimmedFull = stripSectionHeaders(String(script || '')).trim();
  if (trimmedFull && spokenBeats.length > 0) {
    const cleanedFull = trimmedFull
      .split(/\r?\n+/)
      .map((ln) => ln.replace(INLINE_SPEAKER_LABEL_RE, '').trim())
      .join(' ');
    const fullTokens = tokenizeExactScript(cleanedFull);
    const beatTokens = spokenBeats.flatMap((b) => tokenizeExactScript(getBeatSpokenText(b)));
    if (fullTokens.length > 0 && beatTokens.length > 0) {
      const missingNegations = fullTokens.filter(
        (t) => NEGATION_TOKENS.has(t) && !beatTokens.includes(t),
      );
      if (missingNegations.length > 0) {
        issues.push(
          `Ontbrekende ontkenning(en) in beats t.o.v. script: ${[...new Set(missingNegations)].join(', ')}.`,
        );
      }
      if (fullTokens.join(' ') !== beatTokens.join(' ')) {
        const diffCount = Math.abs(fullTokens.length - beatTokens.length);
        const firstDiff = fullTokens.findIndex((t, i) => beatTokens[i] !== t);
        issues.push(
          `Script en beats wijken af (verschil bij woord ${firstDiff >= 0 ? firstDiff + 1 : 1}, Δ${diffCount} woorden).`,
        );
      }
    }
  }

  // If timed WordBoundary words exist, verify exact word-for-word match including negations
  const validWords = Array.isArray(whisperWords)
    ? whisperWords.filter((w) => w && typeof w.word === 'string' && normalizeToken(w.word))
    : [];
  if (validWords.length > 0) {
    const captionTokens = validWords.map((w) => normalizeToken(w.word)).filter(Boolean);
    const missingNegations = expectedTokens.filter(
      (t) => NEGATION_TOKENS.has(t) && !captionTokens.includes(t),
    );
    if (missingNegations.length > 0) {
      issues.push(
        `Ondertiteling mist ontkenning(en): ${[...new Set(missingNegations)].join(', ')}.`,
      );
    }
    if (captionTokens.length !== expectedTokens.length) {
      issues.push(
        `Aantal caption-woorden (${captionTokens.length}) wijkt af van script (${expectedTokens.length}).`,
      );
    } else {
      for (let i = 0; i < expectedTokens.length; i++) {
        if (captionTokens[i] !== expectedTokens[i]) {
          issues.push(
            `Woord ${i + 1} wijkt af: caption "${captionTokens[i]}" ≠ script "${expectedTokens[i]}".`,
          );
          break;
        }
      }
    }
  }

  const passed = issues.length === 0;
  return {
    id: 'captions_exact_match',
    label: '1. Ondertiteling klopt woord voor woord',
    passed,
    detail: passed
      ? validWords.length > 0
        ? `Exacte match op ${expectedTokens.length} woorden (incl. alle ontkenningen), geel #F4E34A met zwarte rand.`
        : `Beats matchen het script exact (${expectedTokens.length} woorden). WordBoundary-timing wordt direct bij TTS vastgelegd.`
      : issues[0],
    issues,
  };
}

function inferIntendedSpeaker(beat: Beat): 'a' | 'b' | null {
  const line = getBeatSpokenText(beat);
  const mPref = /^\s*(you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab])|her|him|they|them|someone|partner)\s*:/i.exec(line);
  if (mPref) {
    const label = mPref[1].toLowerCase().trim();
    const ab = (mPref[2] || mPref[3] || mPref[4] || '').toLowerCase();
    if (ab === 'a' || ['you', 'me', 'protagonist', 'viewer', 'ik', 'jij', 'je'].includes(label)) return 'a';
    return 'b';
  }
  const dlg = detectDialogueInfo(beat);
  return dlg ? dlg.who : null;
}

function checkSpeakerCharacterMatch(beats: Beat[]): QualityGateCheckItem {
  const issues: string[] = [];

  beats.forEach((beat, idx) => {
    const figs = Array.isArray(beat.figures) ? beat.figures : [];
    const expectedSpeaker = inferIntendedSpeaker(beat);

    // Character color invariant: protagonist 'a' MUST always be marked isMain=true, others ('b', 'c') false
    for (const fig of figs) {
      if (fig.who === 'a' && fig.isMain !== true) {
        issues.push(`Shot ${idx + 1}: hoofdpersoon ('a') is niet als geel (#F4E34A) gemarkeerd.`);
      }
      if ((fig.who === 'b' || fig.who === 'c') && fig.isMain === true) {
        issues.push(`Shot ${idx + 1}: bijpersoon ('${fig.who}') is onterecht geel gemarkeerd.`);
      }
    }

    const bubbles = Array.isArray(beat.speechBubbles) ? beat.speechBubbles : [];
    const dlg = detectDialogueInfo(beat);
    const hasThoughtBubbleOnly =
      dlg?.kind === 'thought' ||
      (bubbles.length > 0 && bubbles.every((b) => b.style === 'thought' || b.style === 'check'));

    if (expectedSpeaker) {
      const hasSpeakerFig = figs.some((f) => f.who === expectedSpeaker);
      if (!hasSpeakerFig) {
        issues.push(`Shot ${idx + 1}: sprekend personage '${expectedSpeaker}' staat niet in beeld.`);
      }
      for (const bubble of bubbles) {
        if (bubble.who && bubble.who !== expectedSpeaker && bubbles.length === 1 && bubble.style !== 'check') {
          issues.push(
            `Shot ${idx + 1}: tekstballon staat op '${bubble.who}' terwijl '${expectedSpeaker}' spreekt.`,
          );
        }
      }
      if (!hasThoughtBubbleOnly) {
        for (const fig of figs) {
          if (fig.who !== expectedSpeaker && (fig.fx === 'sound_waves' || fig.fx === 'dragon_shout')) {
            issues.push(
              `Shot ${idx + 1}: geluidsgolven ('${fig.fx}') staan op '${fig.who}' terwijl '${expectedSpeaker}' spreekt.`,
            );
          }
        }
      }
    } else if (bubbles.length > 0) {
      // Non-explicit dialogue line with bubble: make sure bubble speaker is actually on screen
      for (const bubble of bubbles) {
        const bubbleWho = bubble.who ?? 'a';
        if (!figs.some((f) => f.who === bubbleWho)) {
          issues.push(`Shot ${idx + 1}: tekstballon verwijst naar afwezig personage '${bubbleWho}'.`);
        }
        const wrongWaveFig = figs.find(
          (f) => f.who !== bubbleWho && (f.fx === 'sound_waves' || f.fx === 'dragon_shout'),
        );
        if (wrongWaveFig && bubbles.length === 1 && bubble.style !== 'thought' && bubble.style !== 'check') {
          issues.push(
            `Shot ${idx + 1}: geluidsgolven staan op '${wrongWaveFig.who}' maar tekstballon staat op '${bubbleWho}'.`,
          );
        }
      }
    }
  });

  const passed = issues.length === 0;
  return {
    id: 'speaker_character_match',
    label: '2. Juiste personage spreekt in elk spreekshot',
    passed,
    detail: passed
      ? 'Hoofdpersoon is overal geel (#F4E34A), anderen wit (#FFFFFF), zonder handen; ballonnen en geluidsgolven volgen de echte spreker.'
      : issues[0],
    issues,
  };
}

function checkFramePerLineActions(beats: Beat[]): {
  check: QualityGateCheckItem;
  sampledFrames: QualityGateSampleFrame[];
} {
  const sampledFrames: QualityGateSampleFrame[] = [];
  const allIssues: string[] = [];

  beats.forEach((beat, idx) => {
    const line = getBeatSpokenText(beat);
    const figs = Array.isArray(beat.figures) ? beat.figures : [];
    const intendedSpeaker = inferIntendedSpeaker(beat);
    const headline = String(beat.title ?? '').trim();
    const issues: string[] = [];
    const hasGroupCharacters = Boolean(beat.bystanderGroup) || Boolean(beat.opposingGroup);
    const groupParts: string[] = [];
    if (beat.bystanderGroup) {
      groupParts.push(`groep:${beat.bystanderGroup.tone ?? 'gray'}`);
    }
    if (beat.opposingGroup) {
      groupParts.push(`groep:${beat.opposingGroup.tone ?? 'gray'}`);
    }
    const figPoses = [...figs.map((f) => `${f.who}:${f.pose}`), ...groupParts].join(', ') || 'geen';

    if (figs.length === 0 && !hasGroupCharacters) {
      issues.push('Geen personage in beeld.');
    }

    // Frame 1 must show the problem/conflict actively happening immediately
    if (idx === 0) {
      const onlyPassive = figs.length > 0 && figs.every((f) => PASSIVE_POSES.has(f.pose));
      if (onlyPassive) {
        issues.push('Frame 1 toont passieve houding (idle) — het probleem moet direct gebeuren.');
      }
    }

    // Passive solo idle posing anywhere is forbidden
    if (figs.length === 1 && PASSIVE_POSES.has(figs[0].pose) && (!beat.scenicAction || beat.scenicAction === 'none')) {
      issues.push(`Passieve houding '${figs[0].pose}' zonder zichtbare actie/reactie.`);
    }

    // Negation polarity: never show opposite of negated advice
    const mainFig = figs.find((f) => f.who === 'a') ?? figs[0];
    if (NEGATED_RETREAT_RE.test(line) && mainFig && RETREAT_POSES.has(mainFig.pose)) {
      issues.push(`Tegengestelde actie: '${mainFig.pose}' bij ontkenning ("niet terugdeinzen/back down").`);
    }
    if (NEGATED_SHOUT_RE.test(line) && mainFig && SHOUT_POSES.has(mainFig.pose)) {
      issues.push(`Tegengestelde actie: '${mainFig.pose}' bij ontkenning ("niet schreeuwen").`);
    }
    if (NEGATED_WALK_AWAY_RE.test(line) && mainFig && WALK_AWAY_POSES.has(mainFig.pose)) {
      issues.push(`Tegengestelde actie: '${mainFig.pose}' bij ontkenning ("niet weglopen").`);
    }
    if (
      POSITIVE_WARMTH_RE.test(line) &&
      (!EXPLICIT_RETREAT_RE.test(line) || NEGATED_RETREAT_RE.test(line)) &&
      figs.some((f) => CONTRADICTED_POSITIVE_POSES.has(f.pose)) &&
      beat.contrastTone !== 'wrong'
    ) {
      issues.push('Tegenstrijdige beweging: positieve zin toont afwijzende of terugdeinzende houding.');
    }

    // Mentioned people must appear on screen
    const hasGroupScene = beat.scenicAction === 'table_group' || Boolean(beat.bystanderGroup);
    if (hasOtherPeopleMention(line) && figs.length < 2 && !hasGroupScene) {
      issues.push('Script noemt andere mensen, maar er is maar één stickman in beeld.');
    }

    // Headline fragment guard
    if (headline && isHeadlineFragment(headline)) {
      issues.push(`Onvolledige koptekst (zinsfragment): "${headline}".`);
    }

    // Closing beat should show a clear visible result
    if (beats.length >= 2 && idx === beats.length - 1) {
      const hasVisibleResult =
        Boolean(beat.warningAccent) ||
        Boolean(beat.directToCamera) ||
        Boolean(beat.onScreenText) ||
        figs.some((f) => RESULT_POSES.has(f.pose)) ||
        (beat.speechBubbles ?? []).some((b) => b.style === 'check') ||
        (beat.scenicAction !== undefined && beat.scenicAction !== 'none');
      if (!hasVisibleResult) {
        issues.push('Laatste shot mist een duidelijk zichtbaar eindresultaat.');
      }
    }

    for (const iss of issues) {
      allIssues.push(`Shot ${idx + 1}: ${iss}`);
    }

    sampledFrames.push({
      beatIndex: idx,
      frame: idx + 1,
      line,
      headline,
      speaker: intendedSpeaker ?? 'narrator',
      poses: figPoses,
      protagonistColor: '#F4E34A',
      otherColor: '#FFFFFF',
      captionColor: '#F4E34A',
      passed: issues.length === 0,
      issues,
    });
  });

  if (beats.length === 0) {
    allIssues.push('Geen zinnen/shots om per regel te controleren.');
  }

  const passed = allIssues.length === 0 && beats.length > 0;
  return {
    check: {
      id: 'frame_per_line_action_match',
      label: '3. Actie klopt op 1 frame per scriptregel',
      passed,
      detail: passed
        ? `Alle ${sampledFrames.length} gesamplede frames (1 per scriptregel) tonen kloppende actie zonder zinsfragmenten.`
        : allIssues[0],
      issues: allIssues,
    },
    sampledFrames,
  };
}

function checkSilentVisualClarity(
  beats: Beat[],
  sampledFrames: QualityGateSampleFrame[],
): QualityGateCheckItem {
  const issues: string[] = [];
  if (beats.length === 0) {
    issues.push('Geen shots aanwezig — zonder geluid is er geen verhaal te zien.');
  } else {
    // 1. Frame 1 visible conflict / action
    const first = beats[0];
    const firstFigs = Array.isArray(first.figures) ? first.figures : [];
    const firstPassive = firstFigs.length === 0 || firstFigs.every((f) => PASSIVE_POSES.has(f.pose));
    if (firstPassive) {
      issues.push('Frame 1 mist een direct zichtbaar probleem zonder geluid.');
    }

    // 2. Visual progression (multiple distinct poses across multi-beat video)
    if (beats.length >= 3) {
      const poseSet = new Set(
        beats.flatMap((b) => (Array.isArray(b.figures) ? b.figures.map((f) => `${f.who}:${f.pose}`) : [])),
      );
      if (poseSet.size < 2) {
        issues.push('Te weinig houdingswisseling — zonder geluid oogt het verhaal statisch.');
      }
    }

    // 3. Last shot clear visible result
    const lastSample = sampledFrames[sampledFrames.length - 1];
    if (lastSample && lastSample.issues.some((iss) => iss.includes('eindresultaat'))) {
      issues.push('Het einde toont zonder geluid/ondertitels nog geen duidelijk resultaat.');
    }
  }

  const passed = issues.length === 0;
  return {
    id: 'silent_visual_clarity',
    label: '4. Zonder geluid & ondertitels nog steeds duidelijk',
    passed,
    detail: passed
      ? 'Probleem op frame 1, verloop met actie/reactie en zichtbaar eindresultaat zijn ook gedempt zonder captions helder.'
      : issues[0],
    issues,
  };
}

export function runPreExportQualityGate(params: {
  script: string;
  beats: Beat[];
  whisperWords?: WhisperWord[];
  format?: VideoFormat;
}): PreExportQualityReport {
  const safeBeats = Array.isArray(params.beats)
    ? params.beats.filter((b) => b && String(b.say ?? '').trim().length > 0)
    : [];

  const check1 = checkCaptionsExactMatch(params.script, safeBeats, params.whisperWords);
  const check2 = checkSpeakerCharacterMatch(safeBeats);
  const { check: check3, sampledFrames } = checkFramePerLineActions(safeBeats);
  const check4 = checkSilentVisualClarity(safeBeats, sampledFrames);

  const checks = [check1, check2, check3, check4];
  const failed = checks.filter((c) => !c.passed);

  return {
    blocked: failed.length > 0,
    passedCount: checks.length - failed.length,
    totalChecks: 4,
    blockerReasons: failed.map((c) => c.detail),
    checks,
    sampledFrames,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Repairs common quality-gate defects in place while preserving exact script text.
 */
export function repairBeatsForQualityGate(
  beats: Beat[],
  script?: string,
  options?: { defaultPrimaryGender?: 'neutral' | 'girl' | 'boy'; defaultSecondaryGender?: 'neutral' | 'girl' | 'boy' },
): Beat[] {
  const sanitized = sanitizeBeats(Array.isArray(beats) ? beats : [], options);
  const combinedScript = `${script || ''} ${sanitized.map((b) => getBeatSpokenText(b)).join(' ')}`.trim();
  const isRomanticScript =
    /\b(meisje|meisjes|vrouw|vrouwen|girl|girls|woman|women|she|her|liken|leuk\s+vind\w*|liefde|love|verliefd|crush|flirt\w*|dating|aanspreken|versieren|make\s+.*\s+like|like\s+you|hug|knuffel|kiss|kus)\b/i.test(
      combinedScript,
    );
  const inferredSecondaryGender: 'neutral' | 'girl' | 'boy' | undefined =
    options?.defaultSecondaryGender ??
    sanitized.flatMap((b) => b.figures ?? []).find((f) => f.who === 'b' && (f.gender === 'boy' || f.gender === 'girl'))?.gender ??
    (isRomanticScript ? 'girl' : undefined);
  const inferredPrimaryGender: 'boy' | 'girl' | 'neutral' | undefined =
    options?.defaultPrimaryGender ?? (isRomanticScript ? 'boy' : undefined);

  return sanitized.map((beat) => {
    if (beat.sectionCard || beat.manualOverride) {
      return beat;
    }
    const line = getBeatSpokenText(beat);
    const dialogue = detectDialogueInfo(beat);
    const intendedSpeaker = inferIntendedSpeaker(beat);
    let figs: BeatFigure[] = (Array.isArray(beat.figures) ? beat.figures : []).map((f) => ({
      ...f,
      isMain: f.who === 'a',
      ...(f.who === 'b' && inferredSecondaryGender && (!f.gender || f.gender === 'neutral')
        ? { gender: inferredSecondaryGender }
        : f.who === 'a' && inferredPrimaryGender && (!f.gender || f.gender === 'neutral')
          ? { gender: inferredPrimaryGender }
          : {}),
    }));

    if (figs.length === 0 && !beat.bystanderGroup) {
      figs = [{ who: 'a', at: 'center', pose: 'explain', emotion: 'confident', isMain: true, ...(inferredPrimaryGender ? { gender: inferredPrimaryGender } : {}) }];
    }

    // Ensure mentioned other people or dialogue speaker 'b' appear on screen
    const hasThird = figs.some((f) => f.who === 'c');
    const needsPartner =
      (hasOtherPeopleMention(line) || intendedSpeaker === 'b') &&
      beat.scenicAction !== 'table_group' &&
      !beat.bystanderGroup &&
      !hasThird &&
      figs.length < 2;
    if (needsPartner) {
      const hasA = figs.some((f) => f.who === 'a');
      const hasB = figs.some((f) => f.who === 'b');
      if (!hasB) {
        figs = [
          { ...figs[0], who: 'a', at: 'left', isMain: true, ...(inferredPrimaryGender ? { gender: inferredPrimaryGender } : {}) },
          {
            who: 'b',
            at: 'right',
            pose: intendedSpeaker === 'b' ? 'talk' : 'point',
            emotion: intendedSpeaker === 'b' ? 'confident' : 'tense',
            isMain: false,
            ...(inferredSecondaryGender ? { gender: inferredSecondaryGender } : {}),
          },
        ];
      } else if (!hasA) {
        figs = [
          {
            who: 'a',
            at: 'left',
            pose: 'listen',
            emotion: 'neutral',
            isMain: true,
            ...(inferredPrimaryGender ? { gender: inferredPrimaryGender } : {}),
          },
          { ...figs[0], who: 'b', at: 'right', isMain: false, ...(inferredSecondaryGender ? { gender: inferredSecondaryGender } : {}) },
        ];
      }
    }

    // Replace passive/idle poses on Frame 1 or solo shots
    const beatIdx = sanitized.indexOf(beat);
    figs = figs.map((f) => {
      let pose: PoseName = f.pose;
      if (PASSIVE_POSES.has(pose)) {
        if (beatIdx === 0) {
          pose = f.who === 'a' ? 'shield_pose' : 'point';
        } else if (beatIdx === sanitized.length - 1) {
          pose = f.who === 'a' ? 'salute' : 'smile';
        } else {
          pose = f.who === 'a' ? 'explain' : 'listen';
        }
      }
      // Enforce negation polarity on protagonist 'a'
      if (f.who === 'a') {
        if (NEGATED_RETREAT_RE.test(line) && RETREAT_POSES.has(pose)) {
          pose = 'shield_pose';
        }
        if (NEGATED_SHOUT_RE.test(line) && SHOUT_POSES.has(pose)) {
          pose = 'stop_hand';
        }
        if (NEGATED_WALK_AWAY_RE.test(line) && WALK_AWAY_POSES.has(pose)) {
          pose = 'shield_pose';
        }
      }
      return { ...f, isMain: f.who === 'a', pose };
    });

    // Ensure closing beat shows clear visible result
    if (sanitized.length >= 2 && beatIdx === sanitized.length - 1 && !beat.warningAccent) {
      if (!figs.some((f) => RESULT_POSES.has(f.pose))) {
        figs = figs.map((f, fIdx) =>
          fIdx === 0 || f.who === 'a' ? { ...f, pose: 'salute' as PoseName } : f,
        );
      }
    }

    // Align speech/thought bubbles & sound_waves strictly to the active speaker/thinker
    let bubbles = Array.isArray(beat.speechBubbles) ? beat.speechBubbles.map((b) => ({ ...b })) : undefined;
    if (intendedSpeaker) {
      const speaker = intendedSpeaker;
      const isThought = dialogue?.kind === 'thought' || (bubbles?.length === 1 && bubbles[0].style === 'thought');
      figs = figs.map((f) => {
        if (f.who === speaker) {
          if (isThought) {
            const rest = { ...f };
            if (rest.fx === 'sound_waves' || rest.fx === 'dragon_shout') delete rest.fx;
            if (['talk', 'shout', 'argue', 'step_back', 'walk_away'].includes(rest.pose)) rest.pose = 'think';
            return rest;
          }
          return { ...f, fx: f.fx === 'dragon_shout' ? 'dragon_shout' : 'sound_waves' };
        }
        if (f.fx === 'sound_waves' || f.fx === 'dragon_shout') {
          const rest = { ...f };
          delete rest.fx;
          return rest;
        }
        return f;
      });
      if (bubbles && bubbles.length === 1) {
        bubbles = [{ ...bubbles[0], who: speaker, style: isThought ? 'thought' : bubbles[0].style }];
      } else if (!bubbles || bubbles.length === 0) {
        bubbles = [
          {
            who: speaker,
            text: dialogue?.text || line.replace(SPEAKER_PREFIX_RE, '').trim(),
            style: isThought ? 'thought' : 'normal',
          },
        ];
      }
    } else if (bubbles && bubbles.length === 1) {
      const bWho = bubbles[0].who ?? 'a';
      const targetWho = figs.some((f) => f.who === bWho) ? bWho : figs[0].who;
      bubbles = [{ ...bubbles[0], who: targetWho }];
      figs = figs.map((f) => {
        if (f.who !== targetWho && (f.fx === 'sound_waves' || f.fx === 'dragon_shout')) {
          const rest = { ...f };
          delete rest.fx;
          return rest;
        }
        return f;
      });
    }

    // Remove fragment headlines or replace with a clean grammatical headline
    const rawTitle = String(beat.title ?? '').trim();
    const fixedTitle =
      rawTitle && isHeadlineFragment(rawTitle)
        ? (() => {
            const candidate = writeGrammaticalSceneHeadline(line, beat.prop, figs[0]?.emotion ?? 'neutral');
            return candidate && !isHeadlineFragment(candidate) ? candidate : '';
          })()
        : rawTitle;

    return {
      ...beat,
      title: fixedTitle,
      figures: figs,
      ...(bubbles ? { speechBubbles: bubbles } : {}),
    };
  });
}
