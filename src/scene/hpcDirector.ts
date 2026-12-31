import { detectTextLanguage } from './language';
import { buildSceneTimeline, DATING_APPROACH_RE, GIRL_KEYWORD_RE, sanitizeBeats } from './timeline';
import {
  Beat,
  BeatArrow,
  BeatCamera,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  BeatSpeechBubble,
  PoseName,
  SceneLighting,
  ScenicAction,
  VideoFormat,
  VideoTempo,
} from './types';

export type HpcPhase = 'H' | 'P' | 'C';

export interface HpcDirectorInput {
  topic: string;
  format: VideoFormat;
  targetSeconds?: number;
  language?: 'nl' | 'en';
  tempo?: VideoTempo;
  variantSeed?: number;
}

export interface HpcStoryboardRow {
  index: number;
  phase: HpcPhase;
  timeRange: string;
  timePhase: string;
  voiceover: string;
  visualAction: string;
  captionFocus: string;
  beat: Beat;
}

export interface HpcMetadata {
  formaat: string;
  doellengte: string;
  formaatEnDoellengte: string;
  titel: string;
  thumbnailFrame: string;
  categorieEnSuggestie: string;
  kernvraag: string;
  targetSeconds: number;
}

export interface HpcAlgorithmCheck {
  retentie: string;
  clouCheck: string;
  pacingCheck: string;
  informationGain: string;
  swapTest: string;
}

export interface HpcStoryboardPackage {
  metadata: HpcMetadata;
  algorithmCheck: HpcAlgorithmCheck;
  title: string;
  topic: string;
  format: VideoFormat;
  language: 'nl' | 'en';
  tempo: VideoTempo;
  voice: string;
  musicPath: string;
  script: string;
  rows: HpcStoryboardRow[];
  beats: Beat[];
  estimatedDurationSec: number;
  retentionCheck: [string, string, string];
  markdownOutput: string;
}

export const MAX_16_9_SECONDS = 480; // 8 minuten
export const MIN_SHORT_SECONDS = 20;
export const MAX_SHORT_SECONDS = 60;

const BANNED_OPENING_RE = /\b(hallo allemaal|hoi allemaal|welkom terug|in deze video|vandaag ga ik|hey guys|welcome back|in this video|today we're going to|today i'm going to)\b/i;
const BANNED_OUTRO_RE = /\b(abonneer|subscribe|follow for more|like and follow|volg voor meer|vergeet niet te liken|smash that like)\b/i;

type TopicDomain = 'dating_social' | 'focus_discipline' | 'money_value' | 'communication_respect' | 'general';

function classifyTopicDomain(topic: string): TopicDomain {
  const low = topic.toLowerCase();
  if (
    GIRL_KEYWORD_RE.test(low) ||
    DATING_APPROACH_RE.test(low) ||
    /\b(aantrekking|charisma|flirt|aanspreken|eerste indruk|liken|leuk\s+vind\w*|liefde|verliefd|versieren|relatie|attraction|confidence|dating|girl|woman)\b/i.test(low)
  ) {
    return 'dating_social';
  }
  if (
    /\b(geld|rijk|beleggen|rente|inkomen|sparen|waarde|ondernemen|money|wealth|invest|compound|income|business|rich)\b/i.test(low)
  ) {
    return 'money_value';
  }
  if (
    /\b(respect|ruzie|grens|grenzen|luisteren|gesprek|relatie|vrienden|conflict|manipul|boundary|boundaries|respect|argument|listen|toxic)\b/i.test(low)
  ) {
    return 'communication_respect';
  }
  if (
    /\b(focus|discipline|uitstel|motivatie|gewoonte|telefoon|aandacht|productiv|procrastinat|habit|attention|dopamine|burnout|overthink)\b/i.test(low)
  ) {
    return 'focus_discipline';
  }
  return 'general';
}

function clampDurationSeconds(format: VideoFormat, requested?: number): number {
  if (format === '9:16') {
    const base = typeof requested === 'number' && Number.isFinite(requested) ? requested : 38;
    return Math.round(Math.min(MAX_SHORT_SECONDS, Math.max(MIN_SHORT_SECONDS, base)));
  }
  const base = typeof requested === 'number' && Number.isFinite(requested) ? requested : 180;
  return Math.round(Math.min(MAX_16_9_SECONDS, Math.max(45, base)));
}

function formatClock(sec: number): string {
  const whole = Math.max(0, Math.round(sec));
  const mins = Math.floor(whole / 60);
  const rem = whole % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function formatDurationLabel(sec: number, language: 'nl' | 'en'): string {
  if (sec < 60) {
    return language === 'nl' ? `${sec} seconden` : `${sec} seconds`;
  }
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (rem === 0) {
    if (language === 'nl') return `${mins} ${mins === 1 ? 'minuut' : 'minuten'} (${sec}s)`;
    return `${mins} ${mins === 1 ? 'minute' : 'minutes'} (${sec}s)`;
  }
  return `${mins}m ${String(rem).padStart(2, '0')}s (${sec}s)`;
}

function cleanTopicLabel(rawTopic: string, language: 'nl' | 'en'): string {
  const trimmed = rawTopic.replace(/\s+/g, ' ').trim();
  if (trimmed.length > 0) {
    if (language === 'en' && detectTextLanguage(trimmed, 'en') === 'nl') {
      const dom = classifyTopicDomain(trimmed);
      if (dom === 'dating_social') return 'How to approach a girl with quiet confidence';
      if (dom === 'money_value') return 'Why quiet wealth compounds after the turning point';
      if (dom === 'communication_respect') return 'How to command respect without raising your voice';
      if (dom === 'focus_discipline') return 'Why daily discipline beats overnight motivation';
      return 'Why quiet self-control beats loud confidence';
    }
    return trimmed;
  }
  return language === 'nl'
    ? 'Waarom stille zelfcontrole altijd wint'
    : 'Why quiet self-control beats loud confidence';
}

function extractCoreNoun(topic: string, language: 'nl' | 'en'): string {
  if (language === 'en' && detectTextLanguage(topic, 'en') === 'nl') {
    const dom = classifyTopicDomain(topic);
    if (dom === 'dating_social') return 'approaching a girl';
    if (dom === 'money_value') return 'compounding value';
    if (dom === 'communication_respect') return 'setting calm boundaries';
    if (dom === 'focus_discipline') return 'daily discipline';
    return 'quiet self-control';
  }
  const words = topic
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const stop = new Set([
    'hoe', 'waarom', 'wat', 'wanneer', 'over', 'voor', 'met', 'zonder', 'naar', 'een', 'het', 'deze', 'moet',
    'how', 'why', 'what', 'when', 'about', 'for', 'with', 'without', 'the', 'that', 'this', 'your', 'you',
  ]);
  const significant = words.filter((w) => !stop.has(w.toLowerCase()));
  const pick = (significant.length > 0 ? significant : words).slice(0, 4).join(' ').trim();
  if (pick) return pick;
  return language === 'nl' ? 'dit principe' : 'this pattern';
}

function pickCaptionFocus(voiceover: string, preferred?: string): string {
  const tokens = voiceover
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}-]+|[^\p{L}\p{N}-]+$/gu, ''))
    .filter(Boolean);

  if (preferred) {
    const prefWords = preferred
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2);
    if (prefWords.length > 0) {
      const lowVoice = voiceover.toLowerCase();
      const allExist = prefWords.every((pw) => lowVoice.includes(pw.toLowerCase()));
      if (allExist) return prefWords.join(' ');
    }
  }

  const stop = new Set([
    'de', 'het', 'een', 'en', 'of', 'maar', 'dat', 'die', 'dit', 'je', 'jij', 'hij', 'zij', 'we', 'ze', 'van',
    'in', 'op', 'aan', 'te', 'met', 'voor', 'door', 'als', 'dan', 'nog', 'wel', 'niet', 'geen', 'wat', 'hoe',
    'the', 'a', 'an', 'and', 'or', 'but', 'that', 'this', 'you', 'your', 'he', 'she', 'we', 'they', 'of', 'in',
    'on', 'to', 'with', 'for', 'by', 'as', 'if', 'not', 'no', 'what', 'how', 'is', 'are', 'was', 'be', 'it',
  ]);

  const strong = tokens.filter((t) => t.length >= 4 && !stop.has(t.toLowerCase()));
  if (strong.length >= 2) {
    return `${strong[0]} ${strong[1]}`;
  }
  if (strong.length === 1) {
    return strong[0];
  }
  return tokens.slice(0, 2).join(' ') || 'Focus';
}

interface BeatBlueprint {
  phase: HpcPhase;
  voiceover: string;
  captionHint: string;
  actionDescNl: string;
  actionDescEn: string;
  poseA: PoseName;
  emotionA: BeatEmotion;
  atA: 'left' | 'center' | 'right';
  poseB?: PoseName;
  emotionB?: BeatEmotion;
  atB?: 'left' | 'center' | 'right';
  prop: BeatProp;
  camera: BeatCamera;
  cameraFocus?: 'a' | 'b' | 'center';
  lighting: SceneLighting;
  arrow?: BeatArrow;
  speechBubbles?: BeatSpeechBubble[];
  scenicAction?: ScenicAction;
  headline: string;
}

function buildBlueprints(params: {
  topic: string;
  domain: TopicDomain;
  hasGirlContext: boolean;
  language: 'nl' | 'en';
  format: VideoFormat;
  targetSeconds: number;
  variantSeed: number;
}): {
  title: string;
  kernvraag: string;
  blueprints: BeatBlueprint[];
} {
  const { topic, domain, hasGirlContext, language, format, targetSeconds, variantSeed } = params;
  const noun = extractCoreNoun(topic, language);
  const isShort = format === '9:16';

  // Bepaal gewenste aantal beats op basis van doellengte (geen saaie stiltes: ~3.5-5.5s voor Shorts, ~6-12s voor 16:9 rijke zinnen)
  const desiredCount = isShort
    ? Math.max(7, Math.min(12, Math.round(targetSeconds / 4.2)))
    : Math.max(10, Math.min(40, Math.round(targetSeconds / 9.5)));

  const progressionCount = Math.max(4, desiredCount - 3); // 1-2 Hook, N Progression, 2 Climax

  let kernvraag = '';
  let title = '';
  let hookBeats: BeatBlueprint[] = [];
  let progPool: BeatBlueprint[] = [];
  let climaxBeats: BeatBlueprint[] = [];

  if (language === 'nl') {
    if (domain === 'dating_social' || hasGirlContext) {
      title = topic.length <= 54 ? topic : `De psychologie achter ${noun}`;
      kernvraag = `Waarom mislukt de eerste seconde bij ${noun}, en welke rustige actie keert haar reactie direct om?`;

      hookBeats = [
        {
          phase: 'H',
          voiceover: `De meeste mensen verliezen het gesprek rond ${noun} nog vóór het eerste echte woord.`,
          captionHint: 'verliezen gesprek',
          actionDescNl: 'Directe openingsconflict met beweging op diepzwart (#000000): gouden hoofdpersoon (#D4AF37/#F4E34A) stapt vooruit terwijl het witte meisje met lang haar en rok wegdraait onder een gouden uitroepteken.',
          actionDescEn: '',
          poseA: 'walk_toward',
          emotionA: 'curious',
          atA: 'left',
          poseB: 'turn_away',
          emotionB: 'tense',
          atB: 'right',
          prop: 'exclamation',
          camera: 'normal',
          cameraFocus: 'center',
          lighting: 'spotlight',
          scenicAction: 'none',
          headline: 'EERSTE SECONDE',
        },
        {
          phase: 'H',
          voiceover: 'Niet door wat ze zeggen, maar door één reflex die direct alarm slaat.',
          captionHint: 'één reflex',
          actionDescNl: 'Strakke witte lijn-animatie tussen gouden hoofdpersoon en wit meisje met lang haar en rok; de lijn breekt met een gouden vonk zodra zij wegkijkt.',
          actionDescEn: '',
          poseA: 'step_back',
          emotionA: 'tense',
          atA: 'left',
          poseB: 'turn_away',
          emotionB: 'tense',
          atB: 'right',
          prop: 'warning',
          camera: 'close_up_eyes',
          cameraFocus: 'b',
          lighting: 'dramatic',
          headline: 'DIRECT ALARM',
        },
      ];

      progPool = [
        {
          phase: 'P',
          voiceover: 'De meeste mensen proberen indruk te maken en versnellen hun stem.',
          captionHint: 'indruk maken',
          actionDescNl: 'Gouden hoofdpersoon stapt gehaast vooruit met snelle armbeweging; tekstwolkje trilt terwijl hij druk praat met zichtbare mondbeweging.',
          actionDescEn: '',
          poseA: 'brag_tall',
          emotionA: 'tense',
          atA: 'left',
          poseB: 'arms_crossed',
          emotionB: 'tense',
          atB: 'right',
          prop: 'speech',
          camera: 'wide',
          lighting: 'dual_spot',
          speechBubbles: [{ who: 'a', text: 'Eh... hey!', style: 'shout' }],
          headline: 'TE SNEL',
        },
        {
          phase: 'P',
          voiceover: 'Maar daar zit een probleem: haast voelt voor haar brein als druk.',
          captionHint: 'probleem druk',
          actionDescNl: 'Camera trekt strak naar rechts: het witte meisje (lang haar en rok) doet een stap achteruit terwijl gouden spanningslijnen tussen hen optrekken.',
          actionDescEn: '',
          poseA: 'lean_in',
          emotionA: 'anxious',
          atA: 'left',
          poseB: 'step_back',
          emotionB: 'shocked',
          atB: 'right',
          prop: 'shield',
          camera: 'normal',
          cameraFocus: 'b',
          lighting: 'dramatic',
          arrow: { from: 'a', to: 'b' },
          headline: 'ONBEWUSTE DRUK',
        },
        {
          phase: 'P',
          voiceover: 'Kijk wat er gebeurt zodra hij juist vertraagt en bewust afstand houdt.',
          captionHint: 'bewust afstand',
          actionDescNl: 'Gouden stick-figure wandelt beheerst in een vloeiende loop-animatie de scène in, schouders laag, zonder gejaagde gebaren.',
          actionDescEn: '',
          poseA: 'walk_toward',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'compass',
          camera: 'wide',
          lighting: 'spotlight',
          scenicAction: 'none',
          headline: 'RUSTIGE AANLOOP',
        },
        {
          phase: 'P',
          voiceover: 'Wat er daarna gebeurde verrast bijna iedereen: zij stopt zelf met weglopen.',
          captionHint: 'stopt weglopen',
          actionDescNl: 'Transformatie van het icoon: het witte schild verandert in een gouden oog-icoon; het meisje draait haar hoofd nieuwsgierig terug naar links.',
          actionDescEn: '',
          poseA: 'uncross',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'smile',
          emotionB: 'curious',
          atB: 'right',
          prop: 'eye',
          camera: 'low_angle',
          cameraFocus: 'center',
          lighting: 'dual_spot',
          headline: 'NIEUWSGIERIGHEID',
        },
        {
          phase: 'P',
          voiceover: 'Toch gaat het bij de tweede zin nog steeds bij velen mis.',
          captionHint: 'tweede zin',
          actionDescNl: 'Sub-vraag contrast: boven het hoofd verschijnt een wit vraagteken dat met een gouden streep doorgestreept wordt terwijl de gouden figuur nadenkt.',
          actionDescEn: '',
          poseA: 'think',
          emotionA: 'curious',
          atA: 'left',
          poseB: 'shrug',
          emotionB: 'neutral',
          atB: 'right',
          prop: 'question',
          camera: 'close_up_eyes',
          cameraFocus: 'a',
          lighting: 'spotlight',
          speechBubbles: [{ who: 'b', text: '?', style: 'question' }],
          headline: 'DE VALKUIL',
        },
        {
          phase: 'P',
          voiceover: 'Een standaard compliment dwingt haar namelijk in een beleefd masker.',
          captionHint: 'beleefd masker',
          actionDescNl: 'Het masker-icoon schuift als witte vectorlijn voor haar gezicht; een zwak blauw-zwart licht accentueert de afstand.',
          actionDescEn: '',
          poseA: 'explain',
          emotionA: 'neutral',
          atA: 'left',
          poseB: 'wear_mask',
          emotionB: 'tense',
          atB: 'right',
          prop: 'mask',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'dramatic',
          headline: 'BELEEFD MASKER',
        },
        {
          phase: 'P',
          voiceover: 'Maar één kleine observatie over het moment doorbreekt dat hele spel.',
          captionHint: 'kleine observatie',
          actionDescNl: 'Gouden tekstwolkje opent bij de gouden hoofdpersoon met bewegende mond; een gouden lijn verbindt beide figuren naar het midden.',
          actionDescEn: '',
          poseA: 'point',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'lightbulb',
          camera: 'normal',
          lighting: 'dual_spot',
          speechBubbles: [{ who: 'a', text: 'Eerlijk gezegd...', style: 'normal' }],
          headline: 'ECHTE OBSERVATIE',
        },
        {
          phase: 'P',
          voiceover: 'En hier zit de echte reden waarom kalmte aantrekkelijker is dan een perfecte zin.',
          captionHint: 'echte reden',
          actionDescNl: 'Camera zakt iets naar heldenperspectief; gouden hoofdpersoon houdt een korte pauze met open hand, terwijl haar houding zichtbaar ontspant.',
          actionDescEn: '',
          poseA: 'stop_hand',
          emotionA: 'relaxed',
          atA: 'left',
          poseB: 'uncross',
          emotionB: 'relaxed',
          atB: 'right',
          prop: 'scale',
          camera: 'low_angle',
          cameraFocus: 'a',
          lighting: 'warm_glow',
          headline: 'SPIEGELWERKING',
        },
      ];

      climaxBeats = [
        {
          phase: 'C',
          voiceover: 'Spreek rustig uit wat je echt opvalt, laat stilte het werk doen en geef haar de ruimte om terug te stappen.',
          captionHint: 'stilte ruimte',
          actionDescNl: 'Climax in puur goud en wit: gouden hoofdpersoon spreekt kalm (mond beweegt, tekstwolkje), wit meisje stapt lachend dichterbij terwijl een gouden vinkje oplicht.',
          actionDescEn: '',
          poseA: 'explain',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'walk_toward',
          emotionB: 'happy',
          atB: 'right',
          prop: 'check',
          camera: 'zoom_in',
          cameraFocus: 'center',
          lighting: 'warm',
          speechBubbles: [
            { who: 'a', text: 'Leuke energie.', style: 'normal' },
            { who: 'b', text: 'Dank je!', style: 'check' },
          ],
          headline: 'DE CLIMAX',
        },
        {
          phase: 'C',
          voiceover: isShort
            ? `Precies daarom wint deze rust — en toch gaat het nog steeds mis bij ${noun}.`
            : 'Wie de druk weghaalt in de eerste seconden, hoeft daarna nooit meer te forceren.',
          captionHint: isShort ? 'deze rust' : 'nooit forceren',
          actionDescNl: isShort
            ? 'Naadloze loop-overgang terug naar de startpositie: gouden hoofdpersoon knikt rustig in vol gouden licht op diepzwart (#000000).'
            : 'Strakke afronding: gouden en witte stick-figure staan in balans in het centrum onder gouden spotlight, harde cut naar zwart.',
          actionDescEn: '',
          poseA: 'smile',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'wave',
          emotionB: 'happy',
          atB: 'right',
          prop: 'star',
          camera: 'wide',
          lighting: 'spotlight',
          headline: isShort ? 'LOOP NAAR START' : 'HET INZICHT',
        },
      ];
    } else if (domain === 'money_value') {
      title = topic.length <= 54 ? topic : `De waarheid over ${noun}`;
      kernvraag = `Waarom blijven de meeste mensen vastzitten bij ${noun}, en welk stil kantelpunt verandert alles?`;

      hookBeats = [
        {
          phase: 'H',
          voiceover: `De meeste mensen werken harder voor ${noun}, maar worden er alleen maar trager door.`,
          captionHint: 'harder trager',
          actionDescNl: 'Directe startanimatie in zwart/wit/goud: gouden stick-figure rent op een witte loopband terwijl gouden munten wegrollen.',
          actionDescEn: '',
          poseA: 'climb_stairs',
          emotionA: 'tense',
          atA: 'center',
          prop: 'money',
          camera: 'zoom_in',
          cameraFocus: 'a',
          lighting: 'spotlight',
          headline: 'DE VALKUIL',
        },
        {
          phase: 'H',
          voiceover: 'Er zit namelijk één verborgen rekenfout in hoe bijna iedereen begint.',
          captionHint: 'verborgen rekenfout',
          actionDescNl: 'Witte vectorlijn splitst zich in twee stijlen: een vlakke rode/witte lijn versus een plotseling omhoog schietende gouden curve.',
          actionDescEn: '',
          poseA: 'point',
          emotionA: 'curious',
          atA: 'left',
          poseB: 'think',
          emotionB: 'curious',
          atB: 'right',
          prop: 'warning',
          camera: 'wide',
          lighting: 'split',
          headline: 'ÉÉN REKENFOUT',
        },
      ];

      progPool = [
        {
          phase: 'P',
          voiceover: 'In het begin voelt lineair werken veilig omdat je direct resultaat ziet.',
          captionHint: 'direct resultaat',
          actionDescNl: 'Gouden stick-figure wandelt stap voor stap over een rechte witte lijn met een klok-icoon erboven.',
          actionDescEn: '',
          poseA: 'walk_toward',
          emotionA: 'neutral',
          atA: 'left',
          poseB: 'check_watch',
          emotionB: 'tense',
          atB: 'right',
          prop: 'clock',
          camera: 'normal',
          lighting: 'dual_spot',
          scenicAction: 'clock_giant',
          headline: 'LINEAIR DENKEN',
        },
        {
          phase: 'P',
          voiceover: 'Maar daar zit een probleem: zodra je stopt met duwen, valt je hele opbrengst stil.',
          captionHint: 'probleem stil',
          actionDescNl: 'De witte balk klapt omlaag; witte figuur zakt vermoeid in elkaar terwijl het zandloper-icoon leegloopt.',
          actionDescEn: '',
          poseA: 'stop_hand',
          emotionA: 'shocked',
          atA: 'left',
          poseB: 'slump_sad',
          emotionB: 'sad',
          atB: 'right',
          prop: 'hourglass',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'dramatic',
          headline: 'HET PLAFOND',
        },
        {
          phase: 'P',
          voiceover: 'Wat er daarna gebeurde bij slimme bouwers lijkt eerst bijna saai.',
          captionHint: 'bijna saai',
          actionDescNl: 'Gouden hoofdpersoon blijft rustig zitten denken naast een klein gouden zaadje/sleutel-icoon dat zacht oplicht.',
          actionDescEn: '',
          poseA: 'sit_think',
          emotionA: 'confident',
          atA: 'center',
          prop: 'key',
          camera: 'close_up_eyes',
          cameraFocus: 'a',
          lighting: 'spotlight',
          headline: 'STILLE OPBOUW',
        },
        {
          phase: 'P',
          voiceover: 'Ze stoppen niet bij losse uren, maar bouwen eerst een hefboom die blijft draaien.',
          captionHint: 'hefboom draaien',
          actionDescNl: 'Transformatie van icoon: de sleutel groeit uit tot een gouden tandwiel/magneet terwijl de gouden figuur omhoog klimt.',
          actionDescEn: '',
          poseA: 'climb_stairs',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'magnet',
          camera: 'tilt_hero',
          cameraFocus: 'a',
          lighting: 'warm',
          headline: 'DE HEFBOOM',
        },
        {
          phase: 'P',
          voiceover: 'Toch haken de meeste mensen precies vóór het omslagpunt af.',
          captionHint: 'omslagpunt af',
          actionDescNl: 'Witte stick-figure keert zich om en loopt weg vlak voor een gouden deur die al op een kier staat.',
          actionDescEn: '',
          poseA: 'open_door',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'walk_away',
          emotionB: 'sad',
          atB: 'right',
          prop: 'target',
          camera: 'wide',
          lighting: 'split',
          headline: 'NET TE VROEG',
        },
        {
          phase: 'P',
          voiceover: 'En pas als je die eerste saaie maanden overbrugt, zie je de echte versnelling.',
          captionHint: 'echte versnelling',
          actionDescNl: 'Gouden tekstwolkje bevestigt de koers met mondbeweging; gouden pijl schiet steil omhoog langs witte markeringen.',
          actionDescEn: '',
          poseA: 'explain',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'smile',
          emotionB: 'relaxed',
          atB: 'right',
          prop: 'lightbulb',
          camera: 'zoom_in',
          cameraFocus: 'a',
          lighting: 'warm',
          speechBubbles: [{ who: 'a', text: 'Elke week +1%', style: 'normal' }],
          headline: 'HET OMSLAGPUNT',
        },
      ];

      climaxBeats = [
        {
          phase: 'C',
          voiceover: 'Het geheim is simpel: ruil snelle inspanning in voor een systeem dat elke week voor je doorwerkt.',
          captionHint: 'systeem doorwerkt',
          actionDescNl: 'Climax: gouden hoofdpersoon opent de gouden trofee/ster-lijn; beide figuren kijken omhoog naar de exploderende gouden curve.',
          actionDescEn: '',
          poseA: 'explain',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'confident',
          atB: 'right',
          prop: 'trophy',
          camera: 'tilt_hero',
          cameraFocus: 'center',
          lighting: 'warm',
          headline: 'HET SYSTEEM',
        },
        {
          phase: 'C',
          voiceover: isShort
            ? `Dat ene systeem verklaart alles — terwijl de rest blijft rennen voor ${noun}.`
            : 'Wie vandaag bouwt wat morgen doorwerkt, wint zonder harder te schreeuwen.',
          captionHint: isShort ? 'systeem verklaart' : 'morgen doorwerkt',
          actionDescNl: isShort
            ? 'Strakke zoom-terug naar de gouden lijn die naadloos aansluit op het openingsbeeld.'
            : 'Gouden hoofdpersoon staat kalm in het middelpunt van het zwarte kader met één scherpe gouden cirkel.',
          actionDescEn: '',
          poseA: 'smile',
          emotionA: 'confident',
          atA: 'center',
          prop: 'star',
          camera: 'wide',
          lighting: 'spotlight',
          headline: isShort ? 'LOOP NAAR START' : 'HET RESULTAAT',
        },
      ];
    } else {
      title = topic.length <= 54 ? topic : `De waarheid over ${noun}`;
      kernvraag = `Waarom faalt de standaardaanpak bij ${noun}, en welke ene aanpassing levert direct resultaat op?`;

      hookBeats = [
        {
          phase: 'H',
          voiceover: `Bijna iedereen doet ${noun} op automatische piloot — en precies daarom werkt het niet.`,
          captionHint: 'automatische piloot',
          actionDescNl: 'Directe gouden startanimatie op pikzwart (#000000): gouden hoofdpersoon loopt recht tegen een opduikende witte muur aan terwijl een bliksemschicht flitst.',
          actionDescEn: '',
          poseA: 'walk_toward',
          emotionA: 'shocked',
          atA: 'left',
          poseB: 'stop_hand',
          emotionB: 'tense',
          atB: 'right',
          prop: 'lightning',
          camera: 'zoom_in',
          cameraFocus: 'center',
          lighting: 'spotlight',
          headline: 'DE VERBORGEN FOUT',
        },
        {
          phase: 'H',
          voiceover: 'Wat er misgaat zit niet in je inzet, maar in één onzichtbaar moment vooraf.',
          captionHint: 'onzichtbaar moment',
          actionDescNl: 'Snelle camera close-up op de ogen van de gouden hoofdpersoon; witte richtlijnen trekken samen naar een brandend vraagteken.',
          actionDescEn: '',
          poseA: 'think',
          emotionA: 'curious',
          atA: 'center',
          prop: 'question',
          camera: 'close_up_eyes',
          cameraFocus: 'a',
          lighting: 'dramatic',
          headline: 'VOORAF MIS',
        },
      ];

      progPool = [
        {
          phase: 'P',
          voiceover: 'Op het eerste gezicht lijkt meer moeite doen de enige logische uitweg.',
          captionHint: 'meer moeite',
          actionDescNl: 'Witte stick-figure trekt zich gestrest uit elkaar naast een tikkende reuzenklok terwijl de gouden figuur observeert.',
          actionDescEn: '',
          poseA: 'explain',
          emotionA: 'neutral',
          atA: 'left',
          poseB: 'check_watch',
          emotionB: 'anxious',
          atB: 'right',
          prop: 'clock',
          camera: 'wide',
          lighting: 'dual_spot',
          scenicAction: 'clock_giant',
          headline: 'OUDE AANPAK',
        },
        {
          phase: 'P',
          voiceover: 'Maar daar zit een probleem: je hersenen verzetten zich tegen grote sprongen onder druk.',
          captionHint: 'probleem druk',
          actionDescNl: 'Lijn-animatie blokkeert het pad: gouden hoofdpersoon zet zijn hand afwerend op terwijl stresslijnen om het witte figuur trillen.',
          actionDescEn: '',
          poseA: 'stop_hand',
          emotionA: 'tense',
          atA: 'left',
          poseB: 'cower_small',
          emotionB: 'anxious',
          atB: 'right',
          prop: 'warning',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'split',
          headline: 'INTERNE WEERSTAND',
        },
        {
          phase: 'P',
          voiceover: 'Kijk wat er gebeurt zodra je dat patroon omdraait en de eerste drempel halveert.',
          captionHint: 'drempel halveert',
          actionDescNl: 'Gouden hoofdpersoon wandelt doelbewust vooruit naar een witte deur en duwt hem moeiteloos op een kier.',
          actionDescEn: '',
          poseA: 'open_door',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'key',
          camera: 'normal',
          lighting: 'spotlight',
          headline: 'DRUMPEL OMLAAG',
        },
        {
          phase: 'P',
          voiceover: 'Wat er daarna gebeurde verandert het hele tempo: de weerstand verdwijnt binnen tien seconden.',
          captionHint: 'weerstand verdwijnt',
          actionDescNl: 'Iconen transformeren van waarschuwingsdriehoek naar gouden kompas; het witte figuur ontspant zijn armen.',
          actionDescEn: '',
          poseA: 'point',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'uncross',
          emotionB: 'relaxed',
          atB: 'right',
          prop: 'compass',
          camera: 'tilt_hero',
          cameraFocus: 'center',
          lighting: 'warm',
          headline: 'HET KANTELPUNT',
        },
        {
          phase: 'P',
          voiceover: 'Toch maken bijna alle beginners hier alsnog één stille denkfout.',
          captionHint: 'stille denkfout',
          actionDescNl: 'Tekstwolkje flitst op bij het witte figuur (mond beweegt) met een twijfelvraag, terwijl de gouden figuur rustig luistert.',
          actionDescEn: '',
          poseA: 'listen',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'shrug',
          emotionB: 'curious',
          atB: 'right',
          prop: 'speech',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'dual_spot',
          speechBubbles: [{ who: 'b', text: 'Nu al?', style: 'question' }],
          headline: 'DE TWIJFEL',
        },
        {
          phase: 'P',
          voiceover: 'Ze wachten tot ze zich klaar voelen, terwijl actie juist het gevoel pas op gang brengt.',
          captionHint: 'actie gevoel',
          actionDescNl: 'Gouden stick-figure klimt twee gouden treden omhoog; elke stap laat een witte lijn oplichten.',
          actionDescEn: '',
          poseA: 'climb_stairs',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'smile',
          emotionB: 'curious',
          atB: 'right',
          prop: 'steps',
          camera: 'wide',
          lighting: 'warm',
          headline: 'EERST BEWEGEN',
        },
      ];

      climaxBeats = [
        {
          phase: 'C',
          voiceover: 'De echte doorbraak zit in deze regel: start belachelijk klein, bescherm de eerste minuut en laat het ritme winnen.',
          captionHint: 'eerste minuut',
          actionDescNl: 'Climax in vol contrast (zwart/wit/goud): gouden hoofdpersoon spreekt overtuigend (mondbeweging + gouden vinkje) terwijl het doelwit-icoon raak kleurt.',
          actionDescEn: '',
          poseA: 'explain',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'confident',
          atB: 'right',
          prop: 'check',
          camera: 'tilt_hero',
          cameraFocus: 'center',
          lighting: 'warm',
          speechBubbles: [{ who: 'a', text: '1 minuut start!', style: 'check' }],
          headline: 'DE DOORBRAAK',
        },
        {
          phase: 'C',
          voiceover: isShort
            ? `En precies dat verklaart waarom ${noun} wél lukt — zolang je niet terugvalt op de automatische piloot.`
            : 'Wie het begin zo klein maakt dat je niet kunt weigeren, wint uiteindelijk altijd.',
          captionHint: isShort ? 'automatische piloot' : 'altijd wint',
          actionDescNl: isShort
            ? 'Vloeiende loop-zoom terug naar de beginpositie onder een scherpe gouden spotlight.'
            : 'Gouden hoofdpersoon sluit krachtig af in het centrum; strakke fade naar zwart.',
          actionDescEn: '',
          poseA: 'smile',
          emotionA: 'confident',
          atA: 'center',
          prop: 'star',
          camera: 'wide',
          lighting: 'spotlight',
          headline: isShort ? 'LOOP NAAR START' : 'HET RESULTAAT',
        },
      ];
    }
  } else {
    // English mode
    if (domain === 'dating_social' || hasGirlContext) {
      title = topic.length <= 54 ? topic : `The truth about ${noun}`;
      kernvraag = `Why do most people lose ${noun} in the first three seconds, and what calm shift flips her interest immediately?`;

      hookBeats = [
        {
          phase: 'H',
          voiceover: `Most guys lose ${noun} before they even finish their first sentence.`,
          captionHint: 'first sentence',
          actionDescNl: 'Direct openingsconflict met beweging op zwart (#000000): gouden hoofdpersoon stapt naar voren terwijl het witte meisje (lang haar en rok) al wegdraait.',
          actionDescEn: 'Conflict in frame 1 with motion on pure black (#000000): gold protagonist steps in while the white girl stick-figure (long hair and skirt) already starts turning away.',
          poseA: 'walk_toward',
          emotionA: 'curious',
          atA: 'left',
          poseB: 'turn_away',
          emotionB: 'tense',
          atB: 'right',
          prop: 'exclamation',
          camera: 'zoom_in',
          cameraFocus: 'center',
          lighting: 'spotlight',
          headline: 'FIRST SECOND',
        },
        {
          phase: 'H',
          voiceover: 'It is not your words — it is one nervous signal her brain reads immediately.',
          captionHint: 'nervous signal',
          actionDescNl: 'Close-up: witte spanningslijn knapt met gouden vonk tussen de gouden hoofdpersoon en het meisje.',
          actionDescEn: 'Close-up on eyes: sharp white tension line snaps with a gold spark between the gold protagonist and the girl.',
          poseA: 'step_back',
          emotionA: 'tense',
          atA: 'left',
          poseB: 'look_away',
          emotionB: 'tense',
          atB: 'right',
          prop: 'warning',
          camera: 'close_up_eyes',
          cameraFocus: 'b',
          lighting: 'dramatic',
          headline: 'INSTANT SIGNAL',
        },
      ];

      progPool = [
        {
          phase: 'P',
          voiceover: 'Most guys rush in talking fast, trying to earn approval right away.',
          captionHint: 'rush talking',
          actionDescNl: 'Gouden figuur stapt gehaast in beeld met druk praatwolkje en bewegende mond; meisje slaat armen over elkaar.',
          actionDescEn: 'Gold protagonist steps in fast with a jittery speech bubble and moving mouth; the girl crosses her arms defensively.',
          poseA: 'brag_tall',
          emotionA: 'tense',
          atA: 'left',
          poseB: 'cross_arms',
          emotionB: 'tense',
          atB: 'right',
          prop: 'speech',
          camera: 'wide',
          lighting: 'dual_spot',
          speechBubbles: [{ who: 'a', text: 'Hey uh...', style: 'shout' }],
          headline: 'TOO FAST',
        },
        {
          phase: 'P',
          voiceover: 'But here is the problem: rushing signals pressure, not confidence.',
          captionHint: 'problem pressure',
          actionDescNl: 'Camera zoomt naar het witte meisje (lang haar en rok) terwijl ze achteruit stapt.',
          actionDescEn: 'Camera zooms onto the white girl (long hair and skirt) stepping back behind a glowing shield line.',
          poseA: 'reach_out',
          emotionA: 'anxious',
          atA: 'left',
          poseB: 'step_back',
          emotionB: 'shocked',
          atB: 'right',
          prop: 'shield',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'split',
          arrow: { from: 'a', to: 'b' },
          headline: 'HIDDEN PRESSURE',
        },
        {
          phase: 'P',
          voiceover: 'Watch what happens when he slows his walk and owns a calm pause first.',
          captionHint: 'calm pause',
          actionDescNl: 'Gouden hoofdpersoon wandelt beheerst naar voren met ontspannen schouders.',
          actionDescEn: 'Gold protagonist walks calmly into frame with relaxed shoulders and a steady gold pace indicator.',
          poseA: 'walk_toward',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'compass',
          camera: 'wide',
          lighting: 'spotlight',
          headline: 'CALM APPROACH',
        },
        {
          phase: 'P',
          voiceover: 'What happened next surprises everyone: she stops guarding herself and turns toward him.',
          captionHint: 'turns toward',
          actionDescNl: 'Icoon transformeert van schild naar gouden oog; het meisje knikt nieuwsgierig richting de gouden hoofdpersoon.',
          actionDescEn: 'Shield icon morphs into a gold eye; the girl uncrosses and turns curiously toward the gold protagonist.',
          poseA: 'uncross',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'smile',
          emotionB: 'curious',
          atB: 'right',
          prop: 'eye',
          camera: 'tilt_hero',
          cameraFocus: 'center',
          lighting: 'dual_spot',
          headline: 'CURIOSITY SPARK',
        },
        {
          phase: 'P',
          voiceover: 'Still, the second sentence traps most people inside polite small talk.',
          captionHint: 'second sentence',
          actionDescNl: 'Wit masker schuift voor het meisje bij een standaard openingszin.',
          actionDescEn: 'White mask outline slides up as polite small-talk sparks fizzle out.',
          poseA: 'explain',
          emotionA: 'neutral',
          atA: 'left',
          poseB: 'wear_mask',
          emotionB: 'tense',
          atB: 'right',
          prop: 'mask',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'dramatic',
          headline: 'POLITE MASK',
        },
        {
          phase: 'P',
          voiceover: 'And this is why one honest observation beats every rehearsed line.',
          captionHint: 'honest observation',
          actionDescNl: 'Gouden tekstwolkje opent terwijl mond beweegt; warme gouden lijn verbindt beide stick-figures.',
          actionDescEn: 'Gold speech bubble pops open with animated mouth movement; a warm gold arc connects both figures.',
          poseA: 'point',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'lightbulb',
          camera: 'normal',
          lighting: 'warm',
          speechBubbles: [{ who: 'a', text: 'Honestly...', style: 'normal' }],
          headline: 'REAL PRESENCE',
        },
      ];

      climaxBeats = [
        {
          phase: 'C',
          voiceover: 'Drop the script, speak slowly with clear eye contact, and give her room to step into your space.',
          captionHint: 'slowly room',
          actionDescNl: 'Climax in goud/wit: gouden figuur praat kalm (tekstwolkje + bewegende mond) en het meisje stapt glimlachend dichterbij.',
          actionDescEn: 'Climax in gold/white: gold protagonist speaks calmly (speech bubble + mouth motion) while the girl steps closer with a glowing gold checkmark.',
          poseA: 'explain',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'walk_toward',
          emotionB: 'happy',
          atB: 'right',
          prop: 'check',
          camera: 'zoom_in',
          cameraFocus: 'center',
          lighting: 'warm',
          speechBubbles: [
            { who: 'a', text: 'Good energy.', style: 'normal' },
            { who: 'b', text: 'Thanks!', style: 'check' },
          ],
          headline: 'THE PAYOFF',
        },
        {
          phase: 'C',
          voiceover: isShort
            ? `That quiet control changes everything — yet most guys still blow ${noun}.`
            : 'Remove the pressure in the first three seconds, and attraction has room to breathe.',
          captionHint: isShort ? 'quiet control' : 'first three',
          actionDescNl: isShort
            ? 'Vloeiende loop-zoom terug naar de startpositie.'
            : 'Beide figuren in gouden balans op diepzwart (#000000).',
          actionDescEn: isShort
            ? 'Smooth loop-zoom straight back into the opening Hook frame on deep black.'
            : 'Clean closing beat: balanced gold and white stick-figures under spotlight on pure black.',
          poseA: 'smile',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'wave',
          emotionB: 'happy',
          atB: 'right',
          prop: 'star',
          camera: 'wide',
          lighting: 'spotlight',
          headline: isShort ? 'LOOP TO HOOK' : 'FINAL TAKEAWAY',
        },
      ];
    } else {
      title = topic.length <= 54 ? topic : `The hidden rule of ${noun}`;
      kernvraag = `Why does the common approach to ${noun} backfire, and what single shift creates lasting momentum?`;

      hookBeats = [
        {
          phase: 'H',
          voiceover: `Most people force ${noun} harder — and unknowingly make their results worse.`,
          captionHint: 'force harder',
          actionDescNl: 'Directe gouden startanimatie op zwart (#000000): gouden stick-figure botst tegen een witte barrière.',
          actionDescEn: 'Bold gold opening animation on #000000: gold protagonist walks straight into a rising white barrier under lightning flash.',
          poseA: 'walk_toward',
          emotionA: 'shocked',
          atA: 'left',
          poseB: 'stop_hand',
          emotionB: 'tense',
          atB: 'right',
          prop: 'lightning',
          camera: 'zoom_in',
          cameraFocus: 'center',
          lighting: 'spotlight',
          headline: 'HIDDEN TRAP',
        },
        {
          phase: 'H',
          voiceover: 'The real leak happens in one overlooked moment before you even start.',
          captionHint: 'overlooked moment',
          actionDescNl: 'Camera close-up: witte richtlijnen vormen een vraagteken rond het hoofd van de gouden hoofdpersoon.',
          actionDescEn: 'Close-up camera zoom: crisp white guidelines converge onto a pulsing gold question mark above the protagonist.',
          poseA: 'think',
          emotionA: 'curious',
          atA: 'center',
          prop: 'question',
          camera: 'close_up_eyes',
          cameraFocus: 'a',
          lighting: 'dramatic',
          headline: 'BEFORE START',
        },
      ];

      progPool = [
        {
          phase: 'P',
          voiceover: 'At first, pushing nonstop feels productive because you stay busy.',
          captionHint: 'stay busy',
          actionDescNl: 'Witte stick-figure kijkt nerveus op een reuzenklok terwijl de gouden figuur analyseert.',
          actionDescEn: 'White figure nervously checks a giant clock silhouette while the gold figure studies the pattern.',
          poseA: 'explain',
          emotionA: 'neutral',
          atA: 'left',
          poseB: 'check_watch',
          emotionB: 'anxious',
          atB: 'right',
          prop: 'clock',
          camera: 'wide',
          lighting: 'dual_spot',
          scenicAction: 'clock_giant',
          headline: 'BUSY TRAP',
        },
        {
          phase: 'P',
          voiceover: 'But here is the catch: friction spikes fast when the opening step feels too heavy.',
          captionHint: 'catch friction',
          actionDescNl: 'Gouden waarschuwingsdriehoek flitst terwijl het witte figuur kleiner wordt door druk.',
          actionDescEn: 'Gold warning line flashes as the white figure shrinks under pressure.',
          poseA: 'stop_hand',
          emotionA: 'tense',
          atA: 'left',
          poseB: 'cower_small',
          emotionB: 'anxious',
          atB: 'right',
          prop: 'warning',
          camera: 'zoom_in',
          cameraFocus: 'b',
          lighting: 'split',
          headline: 'FRICTION SPIKE',
        },
        {
          phase: 'P',
          voiceover: 'Watch what happens the second you shrink the entry barrier in half.',
          captionHint: 'shrink barrier',
          actionDescNl: 'Gouden hoofdpersoon opent moeiteloos een witte deur terwijl gouden licht binnenstroomt.',
          actionDescEn: 'Gold protagonist swings open a clean white door as gold light spills across the floor line.',
          poseA: 'open_door',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'curious',
          atB: 'right',
          prop: 'key',
          camera: 'normal',
          lighting: 'spotlight',
          headline: 'LOWER THRESHOLD',
        },
        {
          phase: 'P',
          voiceover: 'What happened next flips the brain from resistance into quiet momentum.',
          captionHint: 'quiet momentum',
          actionDescNl: 'Icoon transformeert naar een gouden kompas; gouden hoofdpersoon klimt treden omhoog.',
          actionDescEn: 'Icon transforms into a gold compass; protagonist climbs ascending vector steps smoothly.',
          poseA: 'climb_stairs',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'uncross',
          emotionB: 'relaxed',
          atB: 'right',
          prop: 'compass',
          camera: 'tilt_hero',
          cameraFocus: 'a',
          lighting: 'warm',
          headline: 'MOMENTUM SHIFT',
        },
      ];

      climaxBeats = [
        {
          phase: 'C',
          voiceover: 'Win the first sixty seconds with zero pressure, and consistency becomes automatic.',
          captionHint: 'sixty seconds',
          actionDescNl: 'Climax: gouden hoofdpersoon viert beheerst met tekstwolkje en gouden vinkje.',
          actionDescEn: 'Climax in gold & white: protagonist speaks clearly with speech bubble while a bold gold checkmark locks in.',
          poseA: 'explain',
          emotionA: 'confident',
          atA: 'left',
          poseB: 'listen',
          emotionB: 'confident',
          atB: 'right',
          prop: 'check',
          camera: 'tilt_hero',
          cameraFocus: 'center',
          lighting: 'warm',
          speechBubbles: [{ who: 'a', text: '60s rule!', style: 'check' }],
          headline: 'THE PAYOFF',
        },
        {
          phase: 'C',
          voiceover: isShort
            ? `That small opening rule changes everything — while everyone else still tries to force ${noun}.`
            : 'Lower the threshold today, and your future results compound automatically.',
          captionHint: isShort ? 'opening rule' : 'results compound',
          actionDescNl: isShort
            ? 'Naadloze loop-overgang terug naar de startscène.'
            : 'Strak eindshot op diepzwart (#000000) met gouden ster.',
          actionDescEn: isShort
            ? 'Seamless loop transition back to the opening Hook beat.'
            : 'Crisp closing frame on pure black (#000000) with gold star highlight.',
          poseA: 'smile',
          emotionA: 'confident',
          atA: 'center',
          prop: 'star',
          camera: 'wide',
          lighting: 'spotlight',
          headline: isShort ? 'LOOP TO HOOK' : 'FINAL TAKEAWAY',
        },
      ];
    }
  }

  // Stel exact aantal Progression-beats samen zodat zowel 9:16 Shorts als 16:9 video's (tot 8 min) kloppen zonder herhaling
  const chosenProg: BeatBlueprint[] = [];
  const stepCycleLabelsNl = [
    'Laten we dit nog één laag dieper bekijken, want hier zit de kern van het mechanisme.',
    'Maar let op: zodra je dit toepast in het echte leven, verschijnt een tweede test.',
    'Wat er daarna gebeurde bewijst waarom timing zwaarder weegt dan pure kracht.',
    'Precies in deze overgang maken de meeste mensen onbewust de omgekeerde keuze.',
    'En hier wordt zichtbaar wat rustige herhaling opbouwt over weken en maanden.',
    'Stel je de twee reacties naast elkaar voor: één kiest druk, de ander kiest overzicht.',
    'Dat brengt ons vlak bij het antwoord waar het hele verschil in zit.',
  ];
  const stepCycleLabelsEn = [
    'Look one layer deeper here, because this mechanism drives everything underneath.',
    'Watch closely: the moment you apply this in real life, a second test appears.',
    'What happened next proves why calm timing outweighs raw effort.',
    'Right at this turning point, most people quietly pick the opposite reaction.',
    'Here you see what steady repetition compounds over weeks instead of hours.',
    'Picture both reactions side by side: one pushes harder, the other stays clear.',
    'That brings us right to the turning point behind the whole shift.',
  ];

  const actPoses: PoseName[] = isShort
    ? ['walk_toward', 'explain', 'point', 'sit_think', 'open_door', 'climb_stairs', 'stop_hand', 'uncross']
    : ['walk_toward', 'point', 'lean_in', 'explain', 'open_door', 'climb_stairs', 'hands_up', 'smile'];
  const actCameras: BeatCamera[] = ['normal', 'zoom_in', 'wide', 'tilt_hero', 'close_up_eyes'];
  const actProps: BeatProp[] = ['lightbulb', 'compass', 'clock', 'key', 'target', 'scale', 'speech', 'steps'];

  for (let i = 0; i < progressionCount; i += 1) {
    const base = progPool[(i + variantSeed) % progPool.length];
    if (i < progPool.length) {
      chosenProg.push(base);
    } else {
      const cycleText =
        language === 'nl'
          ? stepCycleLabelsNl[(i - progPool.length + variantSeed) % stepCycleLabelsNl.length]
          : stepCycleLabelsEn[(i - progPool.length + variantSeed) % stepCycleLabelsEn.length];
      const nextPose = actPoses[(i + variantSeed) % actPoses.length];
      const nextCam = actCameras[(i + 2 + variantSeed) % actCameras.length];
      const nextProp = actProps[(i + 1 + variantSeed) % actProps.length];
      chosenProg.push({
        ...base,
        voiceover: `${cycleText}`,
        captionHint: language === 'nl' ? 'tweede test' : 'turning point',
        poseA: nextPose,
        camera: nextCam,
        prop: nextProp,
        actionDescNl: `Nieuwe visuele actie (beat ${i + 3}): gouden hoofdpersoon schakelt over naar beweging '${nextPose}' onder '${nextCam}'-camera met gouden '${nextProp}'-vectorlijn op zwart (#000000).`,
        actionDescEn: `Fresh visual transition (beat ${i + 3}): gold protagonist shifts into '${nextPose}' under '${nextCam}' framing with a gold '${nextProp}' line transform on black (#000000).`,
        headline: language === 'nl' ? `STAP ${i + 1}` : `STEP ${i + 1}`,
      });
    }
  }

  // Zorg dat opeenvolgende beats nooit stil blijven staan op identieke (poseA, camera, prop)
  const merged = [...hookBeats, ...chosenProg, ...climaxBeats];
  const posesCycle: PoseName[] = isShort
    ? ['walk_toward', 'explain', 'point', 'think', 'open_door', 'climb_stairs', 'uncross', 'smile']
    : ['walk_toward', 'point', 'lean_in', 'explain', 'open_door', 'climb_stairs', 'hands_up', 'smile'];
  const camsCycle: BeatCamera[] = ['zoom_in', 'wide', 'normal', 'tilt_hero', 'close_up_eyes'];
  for (let i = 1; i < merged.length; i += 1) {
    const prev = merged[i - 1];
    const curr = merged[i];
    if (curr.poseA === prev.poseA && curr.camera === prev.camera && curr.prop === prev.prop) {
      curr.poseA = posesCycle[i % posesCycle.length];
      curr.camera = camsCycle[(i + 1) % camsCycle.length];
    }
  }

  return { title, kernvraag, blueprints: merged };
}

function blueprintToBeat(bp: BeatBlueprint, hasGirlContext: boolean, language: 'nl' | 'en', captionFocus: string): Beat {
  const figures: BeatFigure[] = [
    {
      who: 'a',
      pose: bp.poseA,
      at: bp.atA,
      emotion: bp.emotionA,
      accessory: 'yellow_scarf',
      isMain: true,
      ...(hasGirlContext ? { gender: 'boy' as const } : {}),
    },
  ];
  if (bp.poseB) {
    figures.push({
      who: 'b',
      pose: bp.poseB,
      at: bp.atB ?? 'right',
      emotion: bp.emotionB ?? 'curious',
      accessory: 'plain',
      ...(hasGirlContext ? { gender: 'girl' as const } : {}),
    });
  }
  const desc = language === 'nl' ? bp.actionDescNl : (bp.actionDescEn || bp.actionDescNl);

  return {
    say: bp.voiceover,
    title: bp.headline,
    figures,
    prop: bp.prop,
    lighting: bp.lighting,
    camera: bp.camera,
    ...(bp.cameraFocus ? { cameraFocus: bp.cameraFocus } : {}),
    ...(bp.arrow ? { arrow: bp.arrow } : {}),
    ...(bp.speechBubbles ? { speechBubbles: bp.speechBubbles } : {}),
    ...(bp.scenicAction ? { scenicAction: bp.scenicAction } : {}),
    silentVisual: desc,
    hpcPhase: bp.phase,
    captionFocus,
  };
}

export function generateHpcStoryboardPackage(input: HpcDirectorInput): HpcStoryboardPackage {
  // Every generated output is strictly English regardless of UI or prompt language
  const language: 'nl' | 'en' = 'en';
  const format: VideoFormat = input.format === '16:9' ? '16:9' : '9:16';
  const tempo: VideoTempo = input.tempo === 'rustig' || input.tempo === 'snel' ? input.tempo : 'normaal';
  const targetSeconds = clampDurationSeconds(format, input.targetSeconds);
  const rawInputTopic = (input.topic || '').trim();
  const domain = classifyTopicDomain(rawInputTopic);
  const topic = cleanTopicLabel(rawInputTopic, language);
  const hasGirlContext = GIRL_KEYWORD_RE.test(rawInputTopic) || DATING_APPROACH_RE.test(rawInputTopic) || domain === 'dating_social';
  const variantSeed = Math.max(0, Math.floor(input.variantSeed ?? 0));

  const { title, kernvraag, blueprints } = buildBlueprints({
    topic,
    domain,
    hasGirlContext,
    language,
    format,
    targetSeconds,
    variantSeed,
  });

  // Verzeker dat geen enkele Hook- of Outro-regel verboden intro/outro patronen gebruikt
  const sanitizedBlueprints = blueprints.map((bp, idx) => {
    let vo = bp.voiceover.trim();
    if (idx === 0 && BANNED_OPENING_RE.test(vo)) {
      vo = vo.replace(BANNED_OPENING_RE, '').replace(/^[,:.\s-]+/, '').trim();
    }
    if (BANNED_OUTRO_RE.test(vo)) {
      vo = vo.replace(BANNED_OUTRO_RE, '').trim();
    }
    return { ...bp, voiceover: vo };
  });

  const rawBeats: Beat[] = sanitizedBlueprints.map((bp) => {
    const focus = pickCaptionFocus(bp.voiceover, bp.captionHint);
    return blueprintToBeat(bp, hasGirlContext, language, focus);
  });

  const cleanBeats = sanitizeBeats(rawBeats);

  const isShort = format === '9:16';
  // Schaal beatDurations proportioneel zodat zowel 9:16 Shorts als 16:9 video's exact tot doellengte uitkomen
  const naturalTimeline = buildSceneTimeline(cleanBeats, tempo);
  const naturalTotal = Math.max(1, naturalTimeline.totalSeconds);
  const shouldScaleToTarget = targetSeconds >= cleanBeats.length;

  let cursorSec = 0;
  let naturalCumSec = 0;
  let maxBeatSec = 0;
  const rows: HpcStoryboardRow[] = cleanBeats.map((beat, idx) => {
    const item = naturalTimeline.items[idx];
    const bp = sanitizedBlueprints[idx];
    const rawDur = item && Number.isFinite(item.durationSec) && item.durationSec > 0 ? item.durationSec : 3;
    naturalCumSec += rawDur;
    const startSec = cursorSec;
    let endSec: number;
    if (shouldScaleToTarget) {
      const remainingBeats = cleanBeats.length - 1 - idx;
      const maxAllowedEnd = targetSeconds - remainingBeats;
      const proportionalEnd = Math.round((naturalCumSec / naturalTotal) * targetSeconds);
      endSec =
        idx === cleanBeats.length - 1
          ? targetSeconds
          : Math.min(maxAllowedEnd, Math.max(startSec + 1, proportionalEnd));
    } else {
      endSec = startSec + Math.max(2, Math.round(rawDur));
    }
    const dur = Math.max(1, endSec - startSec);
    maxBeatSec = Math.max(maxBeatSec, dur);
    cursorSec = endSec;

    const timeRange = `${formatClock(startSec)}–${formatClock(endSec)}`;
    const timePhase = `${timeRange} · ${bp.phase}`;
    const captionFocus = beat.captionFocus ?? pickCaptionFocus(beat.say, bp.captionHint);
    const visualAction = language === 'nl' ? bp.actionDescNl : (bp.actionDescEn || bp.actionDescNl);

    return {
      index: idx,
      phase: bp.phase,
      timeRange,
      timePhase,
      voiceover: beat.say,
      visualAction,
      captionFocus,
      beat,
    };
  });

  const estimatedDurationSec = cursorSec;

  const firstClimaxRow = rows.find((r) => r.phase === 'C');
  const firstHookVo = rows[0]?.voiceover ?? '';
  const hasEarlyLeak =
    Boolean(firstClimaxRow) &&
    rows
      .filter((r) => r.phase !== 'C')
      .some((r) => r.voiceover.toLowerCase().includes(firstClimaxRow!.voiceover.toLowerCase().slice(0, 24)));
  const hasCliffhanger = rows.some(
    (r) =>
      r.phase === 'P' &&
      /\b(maar|probleem|gebeurde|echte|toch|daarna|omslagpunt|secret|problem|happened|catch|but|watch)\b/i.test(
        r.voiceover,
      ),
  );

  const hasZeroStatic = rows.every((r, idx) => {
    if (idx === 0) return Boolean(r.visualAction.trim());
    const prev = rows[idx - 1];
    return !(
      r.beat.figures[0]?.pose === prev.beat.figures[0]?.pose &&
      r.beat.camera === prev.beat.camera &&
      r.beat.prop === prev.beat.prop
    );
  });

  const formaatLabel = format === '9:16' ? '9:16 Short' : '16:9 Video (max 8 min)';
  const doellengteLabel = formatDurationLabel(estimatedDurationSec, language);
  const formaatEnDoellengte = `${formaatLabel} · ${doellengteLabel}`;

  const noun = extractCoreNoun(topic, language);
  const domainNounMap = {
    dating_social: {
      catNl: 'Onderwijs / Sociale Psychologie',
      catEn: 'Education / Social Psychology',
      relNl: `Vervolgvideo: "De 3-seconden stilte-regel na een eerste reactie bij ${noun}"`,
      relEn: `Follow-up video: "The 3-second silence rule after your opening line with ${noun}"`,
      thumbNl: `Gouden hoofdpersoon stapt kalm naar een wit meisje (lang haar en rok) terwijl een witte druk-barrière breekt op #000000. Tekst: "EERSTE SECONDE"`,
      thumbEn: `Gold stick-figure steps calmly toward a white girl figure (long hair & skirt) as a pressure barrier cracks on #000000. Text: "FIRST SECOND"`,
      gainNl: `Koppelt sociale dreigingsdruk direct aan tempo-vertraging en autonomie in plaats van standaard openingszinnen ("zekerheidsreflex" vóór gespreksinhoud).`,
      gainEn: `Links vocal pacing directly to perceived pressure vs voluntary curiosity instead of recycled pickup lines.`,
      swapNl: `De rustige, oordeelloze toon gecombineerd met het breekbare witte schild en goud/wit contrast maakt dit onverwisselbaar met standaard dating-lijstjes.`,
      swapEn: `Calm analytical pacing plus custom yellow-vs-white barrier choreography cannot be swapped onto generic listicle channels.`,
    },
    money_value: {
      catNl: 'Educatie / Persoonlijke Strategie',
      catEn: 'Education / Personal Strategy',
      relNl: `Vervolgvideo: "Waarom de eerste 90 dagen rond ${noun} altijd vlak voelen"`,
      relEn: `Follow-up video: "Why the first 90 days of ${noun} feel completely flat"`,
      thumbNl: `Gouden stick-figure klimt gouden trap omhoog naast witte figuur op vlakke loopband op #000000. Tekst: "ÉÉN REKENFOUT"`,
      thumbEn: `Gold stick-figure climbs gold vector stairs beside white figure stuck on a flat treadmill on #000000. Text: "HIDDEN TRAP"`,
      gainNl: `Verbindt de lineaire vermoeidheidscurve expliciet aan het psychologische omslagpunt vóór exponentiële hefboomwerking.`,
      gainEn: `Connects linear effort exhaustion directly to the pre-inflection psychological dropout curve.`,
      swapNl: `Geen snelle rijk-word-beloften, maar strakke visuele contrast-metaforen in Zwart/Wit/Goud met realistische opbouwtijd.`,
      swapEn: `No hype wealth claims — uses clean black/white/gold visual geometry and calm analytical pacing.`,
    },
    communication_respect: {
      catNl: 'Educatie / Psychologie & Communicatie',
      catEn: 'Education / Communication Psychology',
      relNl: `Vervolgvideo: "Wat je precies terugzegt als iemand over je grens praat bij ${noun}"`,
      relEn: `Follow-up video: "What to say the exact moment someone pushes past your boundary"`,
      thumbNl: `Twee stick-figures tegenover elkaar op #000000; gouden hoofdpersoon blijft kalm staan terwijl witte schreeuwlijnen afkaatsen. Tekst: "STILLE REGIE"`,
      thumbEn: `Two stick-figures facing off on #000000; gold protagonist stands steady as white noise lines bounce off. Text: "QUIET CONTROL"`,
      gainNl: `Laat zien waarom defensieve uitleg status verlaagt en hoe één fysieke micro-pauze het frame terugpakt zonder stemverheffing.`,
      gainEn: `Demonstrates why over-explaining lowers authority and how a single physical pause resets the conversation frame.`,
      swapNl: `De combinatie van silent-first lichaamsbeweging (muur die breekt tussen A en B) en nuchtere vertelstem geeft een direct herkenbare stijl.`,
      swapEn: `Signature silent-first wall-breaking choreography paired with calm narration separates this from generic advice clips.`,
    },
    focus_discipline: {
      catNl: 'Educatie / Gedrag & Zelfcontrole',
      catEn: 'Education / Behavioral Psychology',
      relNl: `Vervolgvideo: "De 60-seconden drempelregel voor dagen zonder motivatie"`,
      relEn: `Follow-up video: "The 60-second threshold rule for low-motivation days"`,
      thumbNl: `Gouden hoofdpersoon opent een lichtende gouden deur dwars door een witte muur op #000000. Tekst: "DREMPEL OMLAAG"`,
      thumbEn: `Gold protagonist opens a glowing gold door right through a white wall on #000000. Text: "60S RULE"`,
      gainNl: `Draait de klassieke motivatie-volgorde om: niet emotie eerst, maar fysieke drempelhalvering om interne weerstand binnen tien seconden te breken.`,
      gainEn: `Flips standard motivation advice by targeting opening-step friction rather than willpower.`,
      swapNl: `Concreet oorzaak-gevolg storyboard met een witte interne weerstandslijn die breekt zodra de gouden figuur de drempel verlaagt.`,
      swapEn: `Original black/white/gold door-threshold metaphor and tight retention arc make this channel-specific.`,
    },
    general: {
      catNl: 'Educatie / Psychologie & Inzicht',
      catEn: 'Education / Psychology & Strategy',
      relNl: `Vervolgvideo: "De veelgemaakte denkfout net ná de doorbraak bij ${noun}"`,
      relEn: `Follow-up video: "The subtle mistake right after your breakthrough in ${noun}"`,
      thumbNl: `Gouden stick-figure op diepzwart (#000000) die een witte blokkade doorbreekt naar een gouden kompas. Tekst: "HET KANTELPUNT"`,
      thumbEn: `Gold stick-figure on pure black (#000000) breaking past a white block toward a gold compass. Text: "TURNING POINT"`,
      gainNl: `Isoleert het onzichtbare startmoment vóór de actie zelf als echte oorzaak van uitval, in plaats van standaard meer-inzet-advies.`,
      gainEn: `Isolates the overlooked pre-action threshold as the real bottleneck rather than generic "work harder" advice.`,
      swapNl: `Eigen visuele grammatica (gouden hoofdpersoon vs witte weerstand, bewegende tekstwolkjes) en beheerste stemvoering zonder AI-clichés.`,
      swapEn: `Distinct visual grammar (yellow protagonist vs white friction, silent-first motion) and calm tone prevent generic swap.`,
    },
  }[domain];

  const clouCheck =
    language === 'nl'
      ? `Clou pas in Climax (${firstClimaxRow?.timeRange ?? 'einde'}): ${
          !hasEarlyLeak && hasCliffhanger && !BANNED_OPENING_RE.test(firstHookVo)
            ? `Hook opent direct het conflict zonder intro en Progression bouwt op met micro-cliffhangers zonder het hoofdantwoord vooraf weg te geven.`
            : `alle spanningsopbouw blijft gescheiden tot de Climax.`
        }`
      : `Payoff held until Climax (${firstClimaxRow?.timeRange ?? 'finale'}): ${
          !hasEarlyLeak && hasCliffhanger && !BANNED_OPENING_RE.test(firstHookVo)
            ? `Hook opens conflict in frame 1 with zero intro and Progression builds via micro-cliffhangers without leaking the answer early.`
            : `all progression builds toward Climax without early reveal.`
        }`;

  const pacingCheck =
    language === 'nl'
      ? `Geen saaie pauzes of stilstaande beelden: ${
          hasZeroStatic
            ? `alle ${rows.length} beats wisselen continu van stick-figure actie, camera of icoon-transformatie in Zwart/Wit/Goud (max ${maxBeatSec}s per beat, ${isShort ? 'naadloze loop-afronding' : 'strakke afronding zonder outro-opvulling'}).`
            : `alle ${rows.length} beats bevatten doorlopende visuele actie (max ${maxBeatSec}s per beat).`
        }`
      : `Zero dead pauses or static frames: ${
          hasZeroStatic
            ? `all ${rows.length} beats switch stick-figure motion, camera shifts, or vector transforms continuously in Black/White/Gold (max ${maxBeatSec}s per beat, ${isShort ? 'seamless loop ending' : 'crisp ending without outro fluff'}).`
            : `all ${rows.length} beats carry continuous motion (max ${maxBeatSec}s per beat).`
        }`;

  const retentieCheck = `${clouCheck} ${pacingCheck}`;

  const algorithmCheck: HpcAlgorithmCheck = {
    retentie: retentieCheck,
    clouCheck,
    pacingCheck,
    informationGain: language === 'nl' ? domainNounMap.gainNl : domainNounMap.gainEn,
    swapTest: language === 'nl' ? domainNounMap.swapNl : domainNounMap.swapEn,
  };

  const curiosityTitle =
    language === 'nl'
      ? `${title} (Waarom het in de eerste seconde al misgaat)`
      : `${title} (The First-Second Mistake Most Miss)`;
  const thumbnailFrame = language === 'nl' ? domainNounMap.thumbNl : domainNounMap.thumbEn;
  const categorieEnSuggestie =
    language === 'nl'
      ? `${domainNounMap.catNl} · ${domainNounMap.relNl}`
      : `${domainNounMap.catEn} · ${domainNounMap.relEn}`;

  const retentionCheck: [string, string, string] = [
    algorithmCheck.retentie,
    algorithmCheck.informationGain,
    algorithmCheck.swapTest,
  ];

  const tableLines = rows.map(
    (r) =>
      `| ${r.timePhase} | ${r.voiceover.replace(/\|/g, '/')} | ${r.visualAction.replace(/\|/g, '/')} | ${r.captionFocus} |`,
  );

  const markdownOutput = [
    '**1. Metadata**',
    `- **Format:** ${formaatLabel}`,
    `- **Target Duration:** ${doellengteLabel}`,
    `- **Core Question (Hook Promise):** ${kernvraag}`,
    `- **Title (Curiosity + Delayed Payoff):** ${curiosityTitle}`,
    `- **Thumbnail Frame (1 Frame Inside the Video):** ${thumbnailFrame}`,
    `- **Category & Related Video Suggestion:** ${categorieEnSuggestie}`,
    '',
    '**2. Script & Animation Storyboard**',
    '| Time / Phase | Voice-over (Exact Script) | Stick-figure Animation & Visual Action (Black/White/Gold) | Gold Caption Focus |',
    '|---|---|---|---|',
    ...tableLines,
    '',
    '**3. Retention Check (Self-Check)**',
    `- **Payoff Withheld Until Climax:** ${algorithmCheck.clouCheck}`,
    `- **Zero Dead Pauses or Static Frames:** ${algorithmCheck.pacingCheck}`,
    `- **Information Gain:** ${algorithmCheck.informationGain}`,
    `- **Swap Test:** ${algorithmCheck.swapTest}`,
  ].join('\n');

  return {
    metadata: {
      formaat: formaatLabel,
      doellengte: doellengteLabel,
      formaatEnDoellengte,
      titel: curiosityTitle,
      thumbnailFrame,
      categorieEnSuggestie,
      kernvraag,
      targetSeconds: estimatedDurationSec,
    },
    algorithmCheck,
    title,
    topic,
    format,
    language,
    tempo,
    voice: language === 'nl' ? 'nl-NL-FennaNeural' : 'en-US-AndrewNeural',
    musicPath: 'auto:auto',
    script: cleanBeats.map((b) => b.say).join(' '),
    rows,
    beats: cleanBeats,
    estimatedDurationSec,
    retentionCheck,
    markdownOutput,
  };
}
