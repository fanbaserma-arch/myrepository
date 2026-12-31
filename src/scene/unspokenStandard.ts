import { resolveMatchingVoice } from './language';
import { detectMusicMood, encodeAutoMusic } from './music';
import {
  analyzeThemePerformance,
  classifyPsychologyTheme,
  findClosestExistingMatch,
  PSYCHOLOGY_THEMES,
  PsychologyThemeId,
  QUESTION_BANK,
  QuestionHookBlueprint,
  THEME_ORDER,
} from './psychologyEngine';
import { shortenThumbnailTitle } from './thumbnailGenerator';
import {
  buildSeamlessLoopBridge,
  estimateBeatSeconds,
  extractQuotedTextForBubble,
  normalizeBeatTitle,
  sanitizeBeats,
  SilentStoryCheckResult,
  splitCommaClausesOutsideQuotes,
  splitIntoSentences,
  splitQuotesOutOfSentence,
  StoryboardValidationReport,
  validateFullStoryboard,
  validateSilentStory,
} from './timeline';
import {
  Beat,
  BeatFigure,
  BeatProp,
  ExplainerVideoRow,
  SceneLighting,
  ScenicAction,
  VideoFormat,
  VideoTempo,
} from './types';
import { HookType, YoutubeShortMetric } from './viralEngine';

export interface ResearchCitation {
  id: string;
  theme: PsychologyThemeId;
  keywords: string[];
  authors: string;
  year: number;
  title: string;
  publication: string;
  principle: string;
}

export interface HookCandidate {
  hook: string;
  hookType: HookType;
  angle: string;
  wordCount: number;
  score: number;
  maxScore: number;
  reason: string;
  beatTitle: string;
}

export interface QualityCheckItem {
  key: 'duration' | 'words' | 'hook_words' | 'max_shot' | 'no_fluff' | 'research_source';
  label: string;
  passed: boolean;
  blocking: boolean;
  actual: string;
  target: string;
  detail: string;
}

export interface QualityCheckResult {
  passedAll: boolean;
  blocked: boolean;
  blockerReasons: string[];
  needsRegeneration: boolean;
  hasVerifiedSource: boolean;
  flaggedNoSource: boolean;
  wordCount: number;
  hookWordCount: number;
  totalDurationSec: number;
  maxShotSec: number;
  checks: QualityCheckItem[];
}

export interface LearningLoopEntry {
  videoId: string;
  title: string;
  hookType: HookType;
  topic: string;
  theme: PsychologyThemeId;
  lengthSec: number;
  stayedToWatchPct: number | null;
  avgViewPercentage: number | null;
  views: number;
  source: 'youtube' | 'manual' | 'studio';
}

export interface LearningLoopAnalysis {
  sampleCount: number;
  minRequiredVideos: number;
  canDrawConclusions: boolean;
  missingMetricsCount: number;
  variedDimension: 'hook_type' | 'topic' | 'length' | 'baseline';
  varyNextExplanation: string;
  heldConstantDescription: string;
  recommendedHookType: HookType;
  recommendedTheme: PsychologyThemeId;
  recommendedTargetSec: number;
  conclusionText: string;
  entries: LearningLoopEntry[];
}

export interface UnspokenProductionRow {
  time: string;
  voiceOver: string;
  stickmanAction: string;
  emotion: string;
  soundEffect: string;
}

export interface UnspokenFactualClaim {
  claim: string;
  source: string;
  status: 'verify';
}

export interface UnspokenStandardPackage {
  title: string;
  thumbnailTitle: string;
  script: string;
  description: string;
  tags: string[];
  format: VideoFormat;
  tempo: VideoTempo;
  voice: string;
  musicPath: string;
  beats: Beat[];
  hookType: HookType;
  theme: PsychologyThemeId;
  hookCandidates: HookCandidate[];
  chosenHook: HookCandidate;
  researchCitation: ResearchCitation | null;
  qualityCheck: QualityCheckResult;
  exactSentence: string;
  researchNotes: string[];
  estimatedDurationSec: number;
  wordCount: number;
  productionTable: UnspokenProductionRow[];
  factualClaims: UnspokenFactualClaim[];
}

/**
 * Verified foundational psychology research only (real authors, years, and peer-reviewed publications).
 * Never invents studies or numerical percentages.
 */
export const PSYCHOLOGY_RESEARCH_BANK: ResearchCitation[] = [
  {
    id: 'hazan-shaver-1987',
    theme: 'liefde',
    keywords: ['chase', 'miss', 'attraction', 'attachment', 'text', 'pull back', 'needy', 'love', 'liefde', 'daten', 'aantrek'],
    authors: 'Hazan, C. & Shaver, P.',
    year: 1987,
    title: 'Romantic love conceptualized as an attachment process',
    publication: 'Journal of Personality and Social Psychology',
    principle: 'Consistent availability paired with self-trust reduces anxious chasing and fosters genuine attachment.',
  },
  {
    id: 'aron-1997',
    theme: 'liefde',
    keywords: ['chemistry', 'closeness', 'vulnerable', 'connection', 'eye contact', 'date', 'dating', 'warm'],
    authors: 'Aron, A., Melinat, E., Aron, E. N., Vallone, R. D. & Bator, R. J.',
    year: 1997,
    title: 'The experimental generation of interpersonal closeness',
    publication: 'Personality and Social Psychology Bulletin',
    principle: 'Gradual, reciprocal self-disclosure and attentive presence build interpersonal closeness faster than performance.',
  },
  {
    id: 'rogers-farson-1957',
    theme: 'gesprek',
    keywords: ['talk', 'listen', 'conversation', 'small talk', 'awkward', 'open up', 'story', 'gesprek', 'luisteren', 'praten'],
    authors: 'Rogers, C. R. & Farson, R. E.',
    year: 1957,
    title: 'Active Listening',
    publication: 'Industrial Relations Center, University of Chicago',
    principle: 'Non-judgmental reflective attention lowers social defensiveness and invites people to speak openly.',
  },
  {
    id: 'goffman-1959',
    theme: 'gesprek',
    keywords: ['impression', 'fun', 'charisma', 'social', 'group', 'boring', 'indruk'],
    authors: 'Goffman, E.',
    year: 1959,
    title: 'The Presentation of Self in Everyday Life',
    publication: 'Anchor Books',
    principle: 'Relaxed pacing and leaving conversational space invite genuine reciprocal engagement.',
  },
  {
    id: 'mehrabian-1971',
    theme: 'respect',
    keywords: ['respect', 'voice', 'tone', 'calm', 'room', 'authority', 'confident', 'stem', 'rustig', 'autoriteit'],
    authors: 'Mehrabian, A.',
    year: 1971,
    title: 'Silent Messages: Implicit Communication of Emotions and Attitudes',
    publication: 'Wadsworth Publishing',
    principle: 'When words, vocal tone, and posture align cleanly, listeners infer credibility without raised volume.',
  },
  {
    id: 'tiedens-2001',
    theme: 'respect',
    keywords: ['status', 'leadership', 'interrupted', 'disrespect', 'frame', 'argument', 'discussie'],
    authors: 'Tiedens, L. Z.',
    year: 2001,
    title: 'Anger and advancement versus sadness and subjugation',
    publication: 'Journal of Personality and Social Psychology',
    principle: 'Composed certainty and calm pacing communicate higher competence than reactive defense.',
  },
  {
    id: 'gottman-1994',
    theme: 'grenzen',
    keywords: ['boundary', 'boundaries', 'walk away', 'guilt', 'anger', 'rude', 'grens', 'grenzen', 'ruzie', 'boos'],
    authors: 'Gottman, J. M.',
    year: 1994,
    title: 'Why Marriages Succeed or Fail',
    publication: 'Simon & Schuster',
    principle: 'Direct, non-defensive boundary statements prevent physiological flooding and repetitive conflict.',
  },
  {
    id: 'cialdini-1984',
    theme: 'grenzen',
    keywords: ['say no', 'excuse', 'manipul', 'pleasing', 'nee', 'manipulatie', 'schuldgevoel'],
    authors: 'Cialdini, R. B.',
    year: 1984,
    title: 'Influence: The Psychology of Persuasion',
    publication: 'William Morrow / Harper Business',
    principle: 'Concise commitments carry stronger social weight than over-explained justifications.',
  },
  {
    id: 'wegner-1994',
    theme: 'rust',
    keywords: ['overthink', 'night', 'sleep', 'anxious', 'spiral', 'pieker', 'piekeren', 'slaap', 'angst', 'onrust'],
    authors: 'Wegner, D. M.',
    year: 1994,
    title: 'Ironic processes of mental control',
    publication: 'Psychological Review',
    principle: 'Trying to suppress intrusive thoughts increases monitoring for them; calm physical redirection lets them fade.',
  },
  {
    id: 'lieberman-2007',
    theme: 'rust',
    keywords: ['calm', 'stress', 'nervous', 'pressure', 'focus', 'breath', 'reset', 'rust', 'druk'],
    authors: 'Lieberman, M. D., Eisenberger, N. I., Crockett, M. J., Tom, S. M., Pfeifer, J. H. & Way, B. M.',
    year: 2007,
    title: 'Putting feelings into words: Affect labeling disrupts amygdala activity',
    publication: 'Psychological Science',
    principle: 'Naming an emotional state in plain concrete words lowers limbic threat reactivity.',
  },
  {
    id: 'koudenburg-2011',
    theme: 'signalen',
    keywords: ['silence', 'silent', 'pause', 'stilte', 'pauze', 'secret', 'intent'],
    authors: 'Koudenburg, N., Postmes, T. & Gordijn, E. H.',
    year: 2011,
    title: 'Disrupting the flow: How brief silences in group conversations affect social needs',
    publication: 'Journal of Experimental Social Psychology',
    principle: 'Brief conversational pauses heighten social awareness and prompt speakers to reveal or clarify intent.',
  },
  {
    id: 'ekman-2003',
    theme: 'signalen',
    keywords: ['body language', 'micro', 'read', 'trust', 'lie', 'eyes', 'smile', 'feet', 'lichaamstaal', 'oogcontact', 'signaal'],
    authors: 'Ekman, P.',
    year: 2003,
    title: 'Emotions Revealed: Recognizing Faces and Feelings to Improve Communication',
    publication: 'Times Books',
    principle: 'Brief facial and postural shifts often reflect emotional appraisal before deliberate speech catches up.',
  },
];

const FLUFF_RE =
  /\b(subscribe|like and follow|follow for more|welcome back|hey guys|thanks for watching|before we start|in this video|abonneer|volg voor meer|welkom terug|bedankt voor het kijken|in deze video)\b/i;

const KEY_POWER_WORDS = new Set([
  'never', 'stop', 'exact', 'silent', 'silence', 'calm', 'respect', 'pull', 'trust',
  'mistake', 'shift', 'walk', 'watch', 'quiet', 'truth', 'secret', 'boundary', 'pause',
  'voice', 'instead', 'actually', 'notice', 'listen', 'no', 'enough',
  'nooit', 'stop', 'exact', 'stilte', 'kalm', 'respect', 'fout', 'grens', 'pauze',
  'stem', 'waarheid', 'geheim', 'luister', 'nee', 'genoeg', 'verschil', 'rustig',
]);

export function countSpokenWords(text: string): number {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function isKeyCaptionWord(rawWord: string): boolean {
  const clean = rawWord.toLowerCase().replace(/[^a-zà-ÿ0-9']/gi, '');
  if (!clean) return false;
  return KEY_POWER_WORDS.has(clean) || /^["“]/.test(rawWord.trim());
}

export function findVerifiedResearchSource(
  titleOrScript: string,
  themeHint?: PsychologyThemeId,
): ResearchCitation | null {
  const low = ` ${String(titleOrScript || '').toLowerCase()} `;
  let best: ResearchCitation | null = null;
  let bestHits = 0;

  for (const cite of PSYCHOLOGY_RESEARCH_BANK) {
    let hits = 0;
    for (const kw of cite.keywords) {
      if (low.includes(kw)) hits += kw.includes(' ') ? 3 : 2;
    }
    if (themeHint && cite.theme === themeHint) hits += 1;
    if (hits > bestHits) {
      bestHits = hits;
      best = cite;
    }
  }
  return bestHits >= 2 ? best : null;
}

function clampWordsMax(sentence: string, maxWords: number): string {
  const words = sentence.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  let sliced = words.slice(0, maxWords).join(' ').replace(/[,:;—-]+$/, '');
  if (!/[.!?…]$/.test(sliced)) sliced += '?';
  return sliced;
}

export function generateFiveHooks(params: {
  topic: string;
  theme: PsychologyThemeId;
  language: 'en' | 'nl';
  preferredHookType?: HookType;
  winningKeywords?: string[];
}): HookCandidate[] {
  const { topic, theme, language, preferredHookType, winningKeywords = [] } = params;
  const cleanTopic = topic
    .replace(/^how\s+to\s+/i, '')
    .replace(/\s*\(without.*$/i, '')
    .replace(/[?.!]+$/, '')
    .trim();
  const shortCore = cleanTopic.split(/\s+/).slice(0, 4).join(' ').toLowerCase() || 'calm control';

  const templatesEn: Record<PsychologyThemeId, Array<{ hook: string; hookType: HookType; angle: string; beatTitle: string; reason: string }>> = {
    liefde: [
      {
        hook: 'Why chasing fast pushes attraction straight away?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'WHY THEY PULL BACK',
        reason: 'Herkenbaar relatie-effect in 7 woorden met directe spanning.',
      },
      {
        hook: 'Never over-text when replies suddenly turn cold.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP OVER-TEXTING',
        reason: 'Stopt automatisch apengedrag binnen 2 seconden.',
      },
      {
        hook: 'Notice how their tone changes after this.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'WATCH THIS SHIFT',
        reason: 'Direct visueel moment voor koppels en dates.',
      },
      {
        hook: 'One calm boundary beats ten eager messages.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'CALM BOUNDARY',
        reason: 'Scherp contrast tussen onzekerheid en zelfrespect.',
      },
      {
        hook: 'Want genuine closeness without sounding too needy?',
        hookType: 'question_curiosity',
        angle: 'Herkenbare wens',
        beatTitle: 'REAL CLOSENESS',
        reason: 'Benoemt exact wat kijkers willen zonder trucjes.',
      },
    ],
    gesprek: [
      {
        hook: 'Why do small talk questions die instantly?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'SMALL TALK TRAP',
        reason: 'Herkent direct ongemakkelijke gesprekken in 7 woorden.',
      },
      {
        hook: 'Stop interviewing people if you want connection.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP INTERVIEWING',
        reason: 'Sterke doorbreking van een alledaagse gewoonte.',
      },
      {
        hook: 'Notice how fast people open up here.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'INSTANT WARMTH',
        reason: 'Visueel begin over echte reacties van anderen.',
      },
      {
        hook: 'One honest observation beats five polite questions.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'ONE OBSERVATION',
        reason: 'Concrete belofte zonder zweverig advies.',
      },
      {
        hook: 'Ever freeze right after saying hello?',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'AWKWARD SILENCE',
        reason: 'Spreekt een pijnlijk herkenbaar moment in 6 woorden aan.',
      },
    ],
    respect: [
      {
        hook: 'Why do calm voices command the room?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'QUIET AUTHORITY',
        reason: 'Scherpe open vraag over respect zonder schreeuwen.',
      },
      {
        hook: 'Never rush to explain yourself under pressure.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP EXPLAINING',
        reason: 'Dwingend contrast dat kijkers direct laten doorlopen.',
      },
      {
        hook: 'Watch the room settle in two seconds.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: '2 SECOND SHIFT',
        reason: 'Concreet resultaat gekoppeld aan tempo en rust.',
      },
      {
        hook: 'Getting interrupted? Try this calm one-line reset.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'STOP INTERRUPTIONS',
        reason: 'Praktische situatie waar iedereen direct een oplossing voor wil.',
      },
      {
        hook: 'Quiet certainty carries weight faster than volume.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'CALM WEIGHT',
        reason: 'Sterke kernclaim voor status en houding.',
      },
    ],
    grenzen: [
      {
        hook: 'Why do excuses weaken your boundary fast?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'BOUNDARY TRAP',
        reason: 'Legt direct uit waarom “sorry” vaak averechts werkt.',
      },
      {
        hook: 'Stop explaining why when you say no.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'NO EXCUSES',
        reason: 'Directe actie-hook in 8 woorden.',
      },
      {
        hook: 'Watch guilt-tripping drop the moment you pause.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'HOLD YOUR LINE',
        reason: 'Richt zich op zichtbare gedragsverandering.',
      },
      {
        hook: 'Being pushed around? Use this exact boundary.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'EXACT BOUNDARY',
        reason: 'Beloofde exacte zin trekt kijkers door naar 12–20s.',
      },
      {
        hook: 'Clear limits earn respect without raised voices.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'CLEAR LIMITS',
        reason: 'Positioneert grenzen als rustige kracht.',
      },
    ],
    rust: [
      {
        hook: 'Why do mistakes replay louder at midnight?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'MIDNIGHT SPIRAL',
        reason: 'Herkenbaar nachtelijk piekermoment in 7 woorden.',
      },
      {
        hook: 'Stop fighting anxious thoughts inside your head.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP FIGHTING IT',
        reason: 'Breekt direct de bekende vicieuze piekercirkel.',
      },
      {
        hook: 'Notice racing thoughts slow down right here.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'CALM RESET',
        reason: 'Richt aandacht op direct fysieke ontspanning.',
      },
      {
        hook: 'Mind spinning before sleep? Name it simply.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'NAME THE FEELING',
        reason: 'Koppelt herkenning aan een directe methode.',
      },
      {
        hook: 'One physical reset calms tension faster than logic.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'BODY FIRST',
        reason: 'Tegenintuïtieve maar bewezen insteek.',
      },
    ],
    signalen: [
      {
        hook: 'Why does three-second silence expose real intent?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: '3 SECOND SILENCE',
        reason: 'Maakt direct nieuwsgierig naar het stiltesignaal.',
      },
      {
        hook: 'Never ignore sudden hesitation behind polite smiles.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'READ THE PAUSE',
        reason: 'Alert signaal voor scherp observeren.',
      },
      {
        hook: 'Watch their posture shift in two seconds.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'POSTURE SHIFT',
        reason: 'Visuele lichaamstaal-trigger past exact bij stick-figures.',
      },
      {
        hook: 'Someone dodging the truth? Try pausing calmly.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'SILENT TRUTH',
        reason: 'Herkenbare situatie die de viewer uitnodigt te blijven kijken.',
      },
      {
        hook: 'Feet and pauses tell truths words hide.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'UNSPOKEN CUES',
        reason: 'Krachtige samenvatting van non-verbale signalen.',
      },
    ],
  };

  const templatesNl: Record<PsychologyThemeId, Array<{ hook: string; hookType: HookType; angle: string; beatTitle: string; reason: string }>> = {
    liefde: [
      {
        hook: 'Waarom duwt te snel appen iemand juist weg?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'WAAROM AFSTAND',
        reason: 'Direct herkenbaar app-dilemma in 8 woorden.',
      },
      {
        hook: 'Stop met achtervolgen zodra de aandacht afkoelt.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP ACHTERVOLGEN',
        reason: 'Doorbreekt direct onzekere impulsreactie.',
      },
      {
        hook: 'Let op hoe rust het gevoel direct herstelt.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'LET OP HET VERSCHIL',
        reason: 'Visuele belofte over emotionele dynamiek.',
      },
      {
        hook: 'Eén rustige grens weegt zwaarder dan tien appjes.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'RUSTIGE GRENS',
        reason: 'Scherp contrast in maximaal 8 woorden.',
      },
      {
        hook: 'Echte aantrekkingskracht zonder jezelf ooit kleiner maken?',
        hookType: 'question_curiosity',
        angle: 'Herkenbare wens',
        beatTitle: 'ECHTE AANTREKKING',
        reason: 'Sluit direct aan op het thema relatie en zelfrespect.',
      },
    ],
    gesprek: [
      {
        hook: 'Waarom bloedt elk beleefd koetjesgesprek snel dood?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'WAAROM HET DOODBLOEDT',
        reason: 'Benoemt direct het saaie-gesprek-probleem.',
      },
      {
        hook: 'Stop met mensen verhoren tijdens een eerste gesprek.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP MET VERHOREN',
        reason: 'Scherp beeld dat nieuwsgierig maakt naar het alternatief.',
      },
      {
        hook: 'Kijk hoe snel iemand ontspant na deze zin.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'DIRECTE OPENHEID',
        reason: 'Concreet resultaat beloofd binnen seconden.',
      },
      {
        hook: 'Eén rake observatie verslaat vijf standaard vragen.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'RAKE OBSERVATIE',
        reason: 'Helder contrast in 7 woorden.',
      },
      {
        hook: 'Valt er steeds een ongemakkelijke stilte na hoi?',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'ONGEMAKKELIJKE STILTE',
        reason: 'Specifieke situatie waar veel kijkers in vastlopen.',
      },
    ],
    respect: [
      {
        hook: 'Waarom dwingt een kalme stem meteen respect af?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'STILLE AUTORITEIT',
        reason: 'Heldere open vraag in 8 woorden.',
      },
      {
        hook: 'Leg jezelf nooit haastig uit onder sociale druk.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP MET UITLEGGEN',
        reason: 'Directe gedragsregel voor alledaagse druk.',
      },
      {
        hook: 'Merk hoe de kamer binnen twee tellen luistert.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'TWEE TELLEN RUST',
        reason: 'Visuele reactie die mensen willen zien gebeuren.',
      },
      {
        hook: 'Word je onderbroken? Gebruik rustig deze ene zin.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'STOP ONDERBREKEN',
        reason: 'Beloofde exacte zin houdt de kijker vast.',
      },
      {
        hook: 'Zachte zekerheid wint sneller dan luid gelijk halen.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'ZACHTE ZEKERHEID',
        reason: 'Tegenintuïtieve maar herkenbare boodschap.',
      },
    ],
    grenzen: [
      {
        hook: 'Waarom ondermijnt elke smoes jouw eigen duidelijke grens?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'SMOEZEN VALKUIL',
        reason: 'Direct inzicht in nee-zeggen zonder schuldgevoel.',
      },
      {
        hook: 'Stop met excuses verzinnen als jij nee zegt.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'GEEN EXCUUS MEER',
        reason: 'Directe stop-hook in 8 woorden.',
      },
      {
        hook: 'Zie schuldgevoel wegvallen zodra jij kalm pauzeert.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'HOU JE GRENS',
        reason: 'Laat directe verandering in de ander zien.',
      },
      {
        hook: 'Drijft iemand zijn zin door? Zeg precies dit.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'EXACTE GRENS',
        reason: 'Sterke cliffhanger naar de bruikbare zin.',
      },
      {
        hook: 'Kalm begrenzen werkt sneller dan boos uitleggen waarom.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'KALM BEGRENZEN',
        reason: 'Contrast tussen kracht en boosheid.',
      },
    ],
    rust: [
      {
        hook: 'Waarom klinken oude fouten midden in de nacht luider?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'NACHTELIJK PIEKEREN',
        reason: 'Iedereen herkent dit moment om 01:00 uur.',
      },
      {
        hook: 'Stop met vechten tegen onrust in je hoofd.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'STOP HET GEVECHT',
        reason: 'Benoemt de kern van Wegners paradox in 8 woorden.',
      },
      {
        hook: 'Merk hoe onrust direct zakt na één benoeming.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'DIRECTE RUST',
        reason: 'Praktische mentale reset zonder omhaal.',
      },
      {
        hook: 'Maalt je hoofd door voor het slapengaan? Kijk.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'STOP HET MALEN',
        reason: 'Directe situatie met lage drempel.',
      },
      {
        hook: 'Eén nuchtere benoeming kalmeert angst sneller dan analyseren.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'BENOEM HET SIMPEL',
        reason: 'Wetenschappelijk principe helder verwoord.',
      },
    ],
    signalen: [
      {
        hook: 'Waarom legt drie tellen stilte directe waarheid bloot?',
        hookType: 'question_curiosity',
        angle: 'Open nieuwsgierigheid',
        beatTitle: 'DRIE TELLEN STILTE',
        reason: 'Direct mysterie rond stilte en spanning.',
      },
      {
        hook: 'Negeer nooit een korte aarzeling achter een glimlach.',
        hookType: 'claim_contrast',
        angle: 'Directe fout',
        beatTitle: 'LEES DE PAUZE',
        reason: 'Scherpt direct de aandacht aan.',
      },
      {
        hook: 'Zie iemands houding binnen twee seconden kantelen.',
        hookType: 'story_situation',
        angle: 'Herkenbare situatie',
        beatTitle: 'LICHAAMSTAAL',
        reason: 'Sluit perfect aan bij stick-figure animatie.',
      },
      {
        hook: 'Ontwijkt iemand je vraag? Wacht rustig drie seconden.',
        hookType: 'question_curiosity',
        angle: 'Herkenbaar moment',
        beatTitle: 'STILLE WAARHEID',
        reason: 'Direct toepasbaar moment in elk gesprek.',
      },
      {
        hook: 'Houding en pauzes spreken eerder dan mooie woorden.',
        hookType: 'claim_contrast',
        angle: 'Contrast-principe',
        beatTitle: 'STILLE SIGNALEN',
        reason: 'Duidelijke hook onder de 9 woorden.',
      },
    ],
  };

  const baseList = (language === 'nl' ? templatesNl : templatesEn)[theme];
  const scored: HookCandidate[] = baseList.map((item, idx) => {
    const cleanHook = clampWordsMax(item.hook, 9);
    const wc = countSpokenWords(cleanHook);
    let score = 12;
    if (wc >= 5 && wc <= 8) score += 3;
    else if (wc <= 9) score += 2;
    if (preferredHookType && item.hookType === preferredHookType) score += 3;
    if (cleanHook.includes('?') || /^(never|stop|why|notice|watch|waarom|stop|merk|kijk)/i.test(cleanHook)) {
      score += 2;
    }
    const low = cleanHook.toLowerCase();
    const matchedKw = winningKeywords.find((k) => low.includes(k.toLowerCase()));
    if (matchedKw) score += 2;
    if (shortCore && low.includes(shortCore.split(' ')[0])) score += 1;
    return {
      hook: cleanHook,
      hookType: item.hookType,
      angle: item.angle,
      wordCount: wc,
      score: Math.min(20, score - (idx === 0 ? 0 : idx * 0.2)),
      maxScore: 20,
      reason: matchedKw
        ? `${item.reason} Bevat winnend kanaalwoord '${matchedKw}'.`
        : item.reason,
      beatTitle: normalizeBeatTitle(item.beatTitle),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((c) => ({ ...c, score: Number(c.score.toFixed(1)) }));
}

interface UnspokenTemplate {
  questionLine: string;
  mistakePart1: string;
  mistakePart2: string;
  shiftLead: string;
  exactSentence: string;
  payoffPart1: string;
  payoffLoop: string;
  researchKeywords: string[];
}

const TEMPLATES_EN: Record<PsychologyThemeId, UnspokenTemplate> = {
  liefde: {
    questionLine: 'Why does pulling closer after cold replies backfire?',
    mistakePart1: 'Most people panic and send double texts.',
    mistakePart2: 'That anxious energy pushes real warmth away.',
    shiftLead: 'Stay calm and send one message.',
    exactSentence: '"No rush, text me when free."',
    payoffPart1: 'Real respect returns without chasing them.',
    payoffLoop: 'And that is why you should',
    researchKeywords: ['chase', 'text', 'attraction'],
  },
  gesprek: {
    questionLine: 'What turns polite small talk dead so fast?',
    mistakePart1: 'Most people fire rapid questions nonstop.',
    mistakePart2: 'It feels like a cold job interview.',
    shiftLead: 'Drop the question and say this.',
    exactSentence: '"Looks like you had a wild morning."',
    payoffPart1: 'Their guard drops right away.',
    payoffLoop: 'And now you finally know',
    researchKeywords: ['talk', 'listen', 'conversation'],
  },
  respect: {
    questionLine: 'Why do people talk over gentle speakers?',
    mistakePart1: 'Most people rush faster and smile awkwardly.',
    mistakePart2: 'Hurrying makes your words sound uncertain.',
    shiftLead: 'Hold eye contact and say steadily.',
    exactSentence: '"Hold on, let me finish that thought."',
    payoffPart1: 'The whole room pauses to listen.',
    payoffLoop: 'And that is the exact reason',
    researchKeywords: ['respect', 'calm', 'voice'],
  },
  grenzen: {
    questionLine: 'Why do long apologies invite harder pressure?',
    mistakePart1: 'Most people invent three soft excuses.',
    mistakePart2: 'Too many reasons sound completely negotiable.',
    shiftLead: 'Skip every excuse and say calmly.',
    exactSentence: '"I cannot make that work this week."',
    payoffPart1: 'Guilt fades the instant you stand firm.',
    payoffLoop: 'And that is the exact reason',
    researchKeywords: ['boundary', 'say no', 'excuse'],
  },
  rust: {
    questionLine: 'Why does fighting anxious thoughts get louder?',
    mistakePart1: 'Most people argue with every thought.',
    mistakePart2: 'Forcing calm keeps your alarm running.',
    shiftLead: 'Exhale slowly and label it plainly.',
    exactSentence: '"My brain is guessing the worst again."',
    payoffPart1: 'Tension settles when you name it.',
    payoffLoop: 'And that is the exact reason',
    researchKeywords: ['overthink', 'night', 'calm'],
  },
  signalen: {
    questionLine: 'What happens when you stop filling silence?',
    mistakePart1: 'Most people rush to fill pauses.',
    mistakePart2: 'Nervous chatter hides what they really feel.',
    shiftLead: 'Wait three calm seconds and ask.',
    exactSentence: '"Take a second, what feels off there?"',
    payoffPart1: 'Honest intent surfaces without forcing anything.',
    payoffLoop: 'And now you finally know',
    researchKeywords: ['silence', 'pause', 'body language'],
  },
};

const TEMPLATES_NL: Record<PsychologyThemeId, UnspokenTemplate> = {
  liefde: {
    questionLine: 'Waarom werkt harder trekken bij afstand averechts?',
    mistakePart1: 'De meeste mensen raken direct onrustig.',
    mistakePart2: 'Drie appjes sturen haalt alle spanning weg.',
    shiftLead: 'Blijf kalm en stuur precies dit.',
    exactSentence: '"Geen haast, app me wanneer het lukt."',
    payoffPart1: 'Spanning herstelt zonder dat jij smeekt.',
    payoffLoop: 'En dat is precies de reden',
    researchKeywords: ['chase', 'text', 'attraction'],
  },
  gesprek: {
    questionLine: 'Wat maakt beleefde praatjes zo snel doodsaai?',
    mistakePart1: 'De meeste mensen stapelen snelle vragen.',
    mistakePart2: 'Dat voelt al snel als een kruisverhoor.',
    shiftLead: 'Sla de vraag over en zeg dit.',
    exactSentence: '"Jij hebt zeker drukke uren gehad."',
    payoffPart1: 'De ander opent zich vanzelf meteen.',
    payoffLoop: 'En nu zie je meteen',
    researchKeywords: ['talk', 'listen', 'conversation'],
  },
  respect: {
    questionLine: 'Waarom praten mensen door zachte sprekers heen?',
    mistakePart1: 'De meeste mensen gaan sneller praten.',
    mistakePart2: 'Haast maakt elke goede zin meteen lichter.',
    shiftLead: 'Kijk rustig op en zeg helder.',
    exactSentence: '"Wacht even, ik maak mijn punt af."',
    payoffPart1: 'De hele tafel valt rustig stil.',
    payoffLoop: 'En dat is precies de reden',
    researchKeywords: ['respect', 'calm', 'voice'],
  },
  grenzen: {
    questionLine: 'Waarom geven lange smoesjes nog meer druk?',
    mistakePart1: 'De meeste mensen verzinnen zachte excuses.',
    mistakePart2: 'Te veel uitleg klinkt direct onderhandelbaar.',
    shiftLead: 'Sla smoesjes over en zeg rustig.',
    exactSentence: '"Dat lukt mij deze week echt niet."',
    payoffPart1: 'Druk zakt zodra jij helder blijft.',
    payoffLoop: 'En dat is precies de reden',
    researchKeywords: ['boundary', 'say no', 'excuse'],
  },
  rust: {
    questionLine: 'Waarom maakt vechten tegen gedachten het luider?',
    mistakePart1: 'De meeste mensen discussiëren in hun hoofd.',
    mistakePart2: 'Dat houdt jouw alarmsysteem juist wakker.',
    shiftLead: 'Adem rustig uit en benoem nuchter.',
    exactSentence: '"Mijn brein maakt het nu te groot."',
    payoffPart1: 'Onrust daalt zodra je het benoemt.',
    payoffLoop: 'En dat is precies de reden',
    researchKeywords: ['overthink', 'night', 'calm'],
  },
  signalen: {
    questionLine: 'Wat gebeurt er als je stiltes laat?',
    mistakePart1: 'De meeste mensen praten spanning meteen weg.',
    mistakePart2: 'Haast verbergt wat iemand echt bedoelt.',
    shiftLead: 'Tel drie seconden en vraag kalm.',
    exactSentence: '"Neem even tijd, wat wringt er precies?"',
    payoffPart1: 'De echte bedoeling komt kalm boven.',
    payoffLoop: 'En nu zie je meteen',
    researchKeywords: ['silence', 'pause', 'body language'],
  },
};

function buildChoreographyStep(
  theme: PsychologyThemeId,
  stepIdx: number,
  section: 'hook' | 'question' | 'mistake' | 'alternative' | 'payoff',
): {
  prop: BeatProp;
  lighting: SceneLighting;
  scenicAction?: ScenicAction;
  figures: BeatFigure[];
  arrow?: { from: 'a' | 'b'; to: 'a' | 'b' };
} {
  const palettes: Record<
    PsychologyThemeId,
    Array<{ prop: BeatProp; lighting: SceneLighting; scenicAction?: ScenicAction; figures: BeatFigure[]; arrow?: { from: 'a' | 'b'; to: 'a' | 'b' } }>
  > = {
    liefde: [
      { prop: 'broken_heart', lighting: 'spotlight', figures: [{ who: 'a', pose: 'lean_in', at: 'left', emotion: 'tense', gender: 'boy' }, { who: 'b', pose: 'step_back', at: 'right', emotion: 'neutral', gender: 'girl' }] },
      { prop: 'question', lighting: 'dual_spot', figures: [{ who: 'a', pose: 'think', at: 'left', emotion: 'curious', gender: 'boy' }, { who: 'b', pose: 'arms_crossed', at: 'right', emotion: 'tense', gender: 'girl' }], arrow: { from: 'a', to: 'b' } },
      { prop: 'phone', lighting: 'dramatic', scenicAction: 'phone_glow', figures: [{ who: 'a', pose: 'scroll_phone', at: 'center', emotion: 'tense', gender: 'boy' }] },
      { prop: 'warning', lighting: 'spotlight', figures: [{ who: 'a', pose: 'walk_toward', at: 'left', emotion: 'tense', gender: 'boy' }, { who: 'b', pose: 'walk_away', at: 'right', emotion: 'tense', gender: 'girl' }] },
      { prop: 'lightbulb', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'explain', at: 'left', emotion: 'confident', gender: 'boy' }, { who: 'b', pose: 'listen', at: 'right', emotion: 'curious', gender: 'girl' }] },
      { prop: 'speech', lighting: 'spotlight', figures: [{ who: 'a', pose: 'listen', at: 'left', emotion: 'confident', gender: 'boy' }, { who: 'b', pose: 'talk', at: 'right', emotion: 'confident', gender: 'girl' }], arrow: { from: 'b', to: 'a' } },
      { prop: 'heart', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'smile', at: 'left', emotion: 'happy', gender: 'boy' }, { who: 'b', pose: 'lean_in', at: 'right', emotion: 'happy', gender: 'girl' }] },
      { prop: 'magnet', lighting: 'halo', figures: [{ who: 'a', pose: 'walk_toward', at: 'left', emotion: 'confident', gender: 'boy' }, { who: 'b', pose: 'wave', at: 'right', emotion: 'happy', gender: 'girl' }] },
    ],
    gesprek: [
      { prop: 'speech', lighting: 'spotlight', figures: [{ who: 'a', pose: 'talk', at: 'left', emotion: 'tense' }, { who: 'b', pose: 'check_watch', at: 'right', emotion: 'neutral' }] },
      { prop: 'question', lighting: 'dual_spot', figures: [{ who: 'a', pose: 'shrug', at: 'left', emotion: 'curious' }, { who: 'b', pose: 'think', at: 'right', emotion: 'curious' }] },
      { prop: 'warning', lighting: 'dramatic', figures: [{ who: 'a', pose: 'point', at: 'left', emotion: 'tense' }, { who: 'b', pose: 'step_back', at: 'right', emotion: 'tense' }], arrow: { from: 'a', to: 'b' } },
      { prop: 'clock', lighting: 'dramatic', figures: [{ who: 'a', pose: 'arms_crossed', at: 'center', emotion: 'tense' }] },
      { prop: 'lightbulb', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'lean_in', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'listen', at: 'right', emotion: 'curious' }] },
      { prop: 'star', lighting: 'spotlight', figures: [{ who: 'a', pose: 'listen', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'explain', at: 'right', emotion: 'happy' }] },
      { prop: 'heart', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'smile', at: 'left', emotion: 'happy' }, { who: 'b', pose: 'smile', at: 'right', emotion: 'happy' }] },
      { prop: 'compass', lighting: 'halo', figures: [{ who: 'a', pose: 'explain', at: 'center', emotion: 'confident' }] },
    ],
    respect: [
      { prop: 'crown', lighting: 'spotlight', figures: [{ who: 'a', pose: 'stop_hand', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'talk', at: 'right', emotion: 'tense' }] },
      { prop: 'question', lighting: 'dual_spot', figures: [{ who: 'a', pose: 'talk', at: 'left', emotion: 'tense' }, { who: 'b', pose: 'arms_crossed', at: 'right', emotion: 'confident' }] },
      { prop: 'warning', lighting: 'dramatic', figures: [{ who: 'a', pose: 'hands_up', at: 'center', emotion: 'shocked' }] },
      { prop: 'hourglass', lighting: 'dramatic', figures: [{ who: 'a', pose: 'step_back', at: 'left', emotion: 'tense' }, { who: 'b', pose: 'point', at: 'right', emotion: 'tense' }] },
      { prop: 'shield', lighting: 'spotlight', figures: [{ who: 'a', pose: 'shield_pose', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'listen', at: 'right', emotion: 'neutral' }] },
      { prop: 'mic', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'listen', at: 'left', emotion: 'neutral' }, { who: 'b', pose: 'explain', at: 'right', emotion: 'confident' }] },
      { prop: 'salute' as never, lighting: 'warm_glow', figures: [{ who: 'a', pose: 'smile', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'salute', at: 'right', emotion: 'confident' }] },
      { prop: 'crown', lighting: 'halo', figures: [{ who: 'a', pose: 'explain', at: 'center', emotion: 'confident' }] },
    ],
    grenzen: [
      { prop: 'shield', lighting: 'spotlight', figures: [{ who: 'a', pose: 'shield_pose', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'point', at: 'right', emotion: 'tense' }] },
      { prop: 'question', lighting: 'dual_spot', figures: [{ who: 'a', pose: 'think', at: 'left', emotion: 'curious' }, { who: 'b', pose: 'lean_in', at: 'right', emotion: 'tense' }] },
      { prop: 'chain', lighting: 'dramatic', figures: [{ who: 'a', pose: 'facepalm', at: 'center', emotion: 'tense' }] },
      { prop: 'door', lighting: 'dramatic', figures: [{ who: 'a', pose: 'door_slam', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'fall_shock', at: 'right', emotion: 'shocked' }] },
      { prop: 'key', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'explain', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'listen', at: 'right', emotion: 'neutral' }] },
      { prop: 'speech', lighting: 'spotlight', figures: [{ who: 'a', pose: 'listen', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'talk', at: 'right', emotion: 'confident' }] },
      { prop: 'check', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'walk_away', at: 'center', emotion: 'confident' }] },
      { prop: 'shield', lighting: 'halo', figures: [{ who: 'a', pose: 'smile', at: 'center', emotion: 'happy' }] },
    ],
    rust: [
      { prop: 'moon', lighting: 'spotlight', figures: [{ who: 'a', pose: 'sit_think', at: 'center', emotion: 'tense' }] },
      { prop: 'question', lighting: 'spotlight', figures: [{ who: 'a', pose: 'think', at: 'center', emotion: 'curious' }] },
      { prop: 'lightning', lighting: 'dramatic', figures: [{ who: 'a', pose: 'hands_up', at: 'center', emotion: 'shocked' }] },
      { prop: 'brain', lighting: 'dramatic', figures: [{ who: 'a', pose: 'facepalm', at: 'center', emotion: 'tense' }] },
      { prop: 'lightbulb', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'lean_in', at: 'center', emotion: 'curious' }] },
      { prop: 'speech', lighting: 'spotlight', figures: [{ who: 'a', pose: 'explain', at: 'center', emotion: 'confident' }] },
      { prop: 'stairs', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'climb_stairs', at: 'center', emotion: 'happy' }] },
      { prop: 'compass', lighting: 'halo', figures: [{ who: 'a', pose: 'smile', at: 'center', emotion: 'happy' }] },
    ],
    signalen: [
      { prop: 'eye', lighting: 'spotlight', figures: [{ who: 'a', pose: 'lean_in', at: 'left', emotion: 'curious' }, { who: 'b', pose: 'step_back', at: 'right', emotion: 'tense' }] },
      { prop: 'question', lighting: 'dual_spot', figures: [{ who: 'a', pose: 'think', at: 'left', emotion: 'curious' }, { who: 'b', pose: 'shrug', at: 'right', emotion: 'neutral' }] },
      { prop: 'mask', lighting: 'dramatic', figures: [{ who: 'a', pose: 'talk', at: 'left', emotion: 'tense' }, { who: 'b', pose: 'check_watch', at: 'right', emotion: 'tense' }] },
      { prop: 'hourglass', lighting: 'dramatic', figures: [{ who: 'a', pose: 'arms_crossed', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'lean_in', at: 'right', emotion: 'curious' }] },
      { prop: 'lightbulb', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'whisper', at: 'left', emotion: 'curious' }, { who: 'b', pose: 'listen', at: 'right', emotion: 'shocked' }] },
      { prop: 'speech', lighting: 'spotlight', figures: [{ who: 'a', pose: 'listen', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'talk', at: 'right', emotion: 'confident' }] },
      { prop: 'target', lighting: 'warm_glow', figures: [{ who: 'a', pose: 'smile', at: 'left', emotion: 'confident' }, { who: 'b', pose: 'smile', at: 'right', emotion: 'happy' }] },
      { prop: 'key', lighting: 'halo', figures: [{ who: 'a', pose: 'explain', at: 'center', emotion: 'confident' }] },
    ],
  };

  const list = palettes[theme];
  let idx = stepIdx % list.length;
  if (section === 'mistake') {
    const negPool = [0, 1, 2, 3].filter((i) => i < list.length);
    idx = negPool[stepIdx % negPool.length] ?? idx;
  } else if (section === 'alternative' || section === 'payoff') {
    const posPool = [4, 5, 6, 7].filter((i) => i < list.length);
    idx = posPool[stepIdx % posPool.length] ?? idx;
  }
  const base = list[idx];
  const safeProp: BeatProp = base.prop === ('salute' as never) ? 'trophy' : base.prop;
  return {
    prop: safeProp,
    lighting: section === 'hook' ? 'spotlight' : section === 'payoff' ? 'halo' : base.lighting,
    ...(base.scenicAction ? { scenicAction: base.scenicAction } : {}),
    figures: base.figures.map((f) => ({ ...f })),
    ...(base.arrow ? { arrow: { ...base.arrow } } : {}),
  };
}

export function runQualityCheckChecklist(params: {
  beats: Beat[];
  tempo: VideoTempo;
  script?: string;
  beatDurations?: number[];
  titleOrTopic?: string;
  claimSourceText?: string;
  researchCitation?: ResearchCitation | null;
}): QualityCheckResult {
  const {
    beats,
    tempo,
    script,
    beatDurations,
    titleOrTopic = '',
    claimSourceText = '',
    researchCitation,
  } = params;

  const combinedText = (script?.trim() || beats.map((b) => b.say).join(' ')).trim();
  const wordCount = countSpokenWords(combinedText);
  const hookWords = beats.length > 0 ? countSpokenWords(beats[0].say) : 0;

  const perBeatSecs = beats.map((b, i) => {
    const measured = beatDurations && i < beatDurations.length ? Number(beatDurations[i]) : 0;
    return measured > 0 ? measured : estimateBeatSeconds(b.say, tempo);
  });
  const totalDurationSec = Number(perBeatSecs.reduce((s, d) => s + d, 0).toFixed(1));
  const maxShotSec = Number((perBeatSecs.length > 0 ? Math.max(...perBeatSecs) : 0).toFixed(2));
  const hasFluff = FLUFF_RE.test(combinedText);

  const resolvedCitation =
    researchCitation !== undefined
      ? researchCitation
      : findVerifiedResearchSource(`${titleOrTopic} ${combinedText}`);
  const hasManualSource = Boolean(claimSourceText && claimSourceText.trim().length >= 6);
  const hasVerifiedSource = Boolean(resolvedCitation || hasManualSource);

  const checks: QualityCheckItem[] = [
    {
      key: 'duration',
      label: 'Videoduur (20–26s)',
      passed: totalDurationSec > 0 && totalDurationSec <= 26.0,
      blocking: totalDurationSec > 26.0 || totalDurationSec === 0,
      actual: `${totalDurationSec.toFixed(1)}s`,
      target: '20–26s (max 26s)',
      detail:
        totalDurationSec > 26.0
          ? `Te lang (${totalDurationSec.toFixed(1)}s > 26.0s): blokkeer en hergenereer korter.`
          : totalDurationSec < 20.0
            ? `Iets kort (${totalDurationSec.toFixed(1)}s, ideaal 20–26s).`
            : 'Binnen het optimale 20–26s bereik voor hoge APV.',
    },
    {
      key: 'words',
      label: 'Woordaantal (55–70 woorden)',
      passed: wordCount >= 55 && wordCount <= 70,
      blocking: wordCount > 70 || wordCount === 0,
      actual: `${wordCount} woorden`,
      target: '55–70 woorden (max 70)',
      detail:
        wordCount > 70
          ? `Te veel woorden (${wordCount} > 70): blokkeer en kort in.`
          : wordCount < 55
            ? `Minder dan 55 woorden (${wordCount}); streef naar 55–70 voor 20–26s.`
            : 'Compact script (55–70 woorden) zonder vulling.',
    },
    {
      key: 'hook_words',
      label: 'Hook lengte (0–2s, max 9 woorden)',
      passed: hookWords > 0 && hookWords <= 9,
      blocking: hookWords > 9 || hookWords === 0,
      actual: `${hookWords} woorden`,
      target: 'max 9 woorden',
      detail:
        hookWords > 9
          ? `Hook te lang (${hookWords} > 9 woorden): kijkers swipen weg voor 2s.`
          : 'Hook past direct op frame 0 zonder verlies van leesbaarheid.',
    },
    {
      key: 'max_shot',
      label: 'Visuele wissel (1 zin per beat ≤ 4.5s)',
      passed: maxShotSec > 0 && maxShotSec <= 4.5,
      blocking: maxShotSec > 4.5 || maxShotSec === 0,
      actual: `${maxShotSec.toFixed(1)}s max`,
      target: '1 zin per beat (≤ 4.5s)',
      detail:
        maxShotSec > 4.5
          ? `Zin duurt ${maxShotSec.toFixed(1)}s (> 4.5s): schrijf deze zin korter in plaats van hem op te knippen.`
          : 'Elke zin vormt één natuurlijke beat zonder onderbreking.',
    },
    {
      key: 'no_fluff',
      label: 'Geen intro, outro of “subscribe”',
      passed: !hasFluff,
      blocking: hasFluff,
      actual: hasFluff ? 'Filler gevonden' : 'Schoon',
      target: '0 intro/outro/CTA',
      detail: hasFluff
        ? 'Verwijder intro/outro of subscribe-tekst om afhakers te voorkomen.'
        : 'Begint direct in de situatie en eindigt met een loop.',
    },
    {
      key: 'research_source',
      label: 'Onderbouwde psychologie-bron',
      passed: hasVerifiedSource,
      blocking: false,
      actual: resolvedCitation
        ? `${resolvedCitation.authors} (${resolvedCitation.year})`
        : hasManualSource
          ? 'Eigen bron ingevuld'
          : 'Geen bron gekoppeld',
      target: 'Geverifieerde studie/bron',
      detail: resolvedCitation
        ? `${resolvedCitation.title} — ${resolvedCitation.publication}.`
        : hasManualSource
          ? 'Door jou geverifieerde onderzoeksbron ingevuld.'
          : 'Geen gevestigde onderzoeksbron gekoppeld: controleer de claim of vul een echte bron in.',
    },
  ];

  const blockerReasons = checks.filter((c) => c.blocking).map((c) => c.detail);
  const blocked = blockerReasons.length > 0;
  return {
    passedAll: checks.every((c) => c.passed),
    blocked,
    blockerReasons,
    needsRegeneration: blocked,
    hasVerifiedSource,
    flaggedNoSource: !hasVerifiedSource,
    wordCount,
    hookWordCount: hookWords,
    totalDurationSec,
    maxShotSec,
    checks,
  };
}

export function buildUnspokenStandardPackage(params: {
  topicOrTitle: string;
  language?: 'en' | 'nl';
  lockedVoice: string;
  musicMode?: string;
  preferredHookType?: HookType;
  winningKeywords?: string[];
  targetSec?: number;
  variantSeed?: number;
  blueprint?: QuestionHookBlueprint;
  themeOverride?: PsychologyThemeId;
  researchNotes?: string[];
  loopEndings?: boolean;
}): UnspokenStandardPackage {
  const rawTitle = params.topicOrTitle.replace(/\s+/g, ' ').trim() || 'Quiet authority under pressure';
  const theme: PsychologyThemeId =
    params.themeOverride ?? params.blueprint?.theme ?? classifyPsychologyTheme(rawTitle);
  const lang: 'en' | 'nl' =
    params.language ?? (params.lockedVoice.startsWith('en-') ? 'en' : 'nl');
  const useLoopEnding = params.loopEndings !== false;

  const hookCandidates = generateFiveHooks({
    topic: rawTitle,
    theme,
    language: lang,
    preferredHookType: params.preferredHookType,
    winningKeywords: params.winningKeywords,
  });

  const tpl = (lang === 'nl' ? TEMPLATES_NL : TEMPLATES_EN)[theme];
  const tempo: VideoTempo = 'snel';
  const researchCitation =
    findVerifiedResearchSource(`${rawTitle} ${tpl.researchKeywords.join(' ')}`, theme);

  // Build 1 full sentence per beat, enforce 55-70 words & 20-26s, hook <= 9 words, quote-only bubbles, and seamless loop ending.
  let chosenHook = hookCandidates[0];
  let beats: Beat[] = [];
  let qualityCheck: QualityCheckResult | null = null;

  for (let attempt = 0; attempt < hookCandidates.length; attempt++) {
    const candidate = hookCandidates[attempt];
    const loopLine = useLoopEnding
      ? buildSeamlessLoopBridge(candidate.hook, lang)
      : (lang === 'nl' ? 'Rust wint altijd het gesprek.' : 'Calm always wins the room.');

    const sections: Array<{
      section: 'hook' | 'question' | 'mistake' | 'alternative' | 'payoff';
      beatTitle: string;
      sentences: string[];
    }> = [
      { section: 'hook', beatTitle: candidate.beatTitle, sentences: [clampWordsMax(candidate.hook, 9)] },
      {
        section: 'question',
        beatTitle: lang === 'nl' ? 'DE VRAAG' : 'OPEN QUESTION',
        sentences: [
          params.blueprint?.question && lang === 'nl'
            ? clampWordsMax(params.blueprint.question, 11)
            : tpl.questionLine,
        ],
      },
      {
        section: 'mistake',
        beatTitle: lang === 'nl' ? 'VEELGEMAAKTE FOUT' : 'COMMON MISTAKE',
        sentences: [tpl.mistakePart1, tpl.mistakePart2],
      },
      {
        section: 'alternative',
        beatTitle: lang === 'nl' ? 'WAT WEL WERKT' : 'USE THIS LINE',
        sentences: [tpl.shiftLead, tpl.exactSentence],
      },
      {
        section: 'payoff',
        beatTitle: lang === 'nl' ? 'HET RESULTAAT' : 'THE PAYOFF',
        sentences: [tpl.payoffPart1, loopLine],
      },
    ];

    // Pad with complete short sentences (never fragments!) if under 55 words
    const extraSentences = lang === 'nl'
      ? [
          'Rustige timing verandert meteen het hele moment.',
          'Zo blijft de spanning precies aan jouw kant.',
          'Niemand voelt zich dan onder druk gezet.',
        ]
      : [
          'Quiet timing changes the whole moment immediately.',
          'Notice how fast the tension drops.',
          'Nobody feels pushed into defending themselves.',
        ];
    let extraIdx = 0;
    let wc = countSpokenWords(sections.flatMap((s) => s.sentences).join(' '));
    while (wc < 55 && extraIdx < extraSentences.length) {
      sections[2].sentences.push(extraSentences[extraIdx]);
      extraIdx++;
      wc = countSpokenWords(sections.flatMap((s) => s.sentences).join(' '));
    }

    // Drop optional filler sentences cleanly if > 70 words (never chop inside a sentence!)
    while (wc > 70 && sections[2].sentences.length > 2) {
      sections[2].sentences.pop();
      wc = countSpokenWords(sections.flatMap((s) => s.sentences).join(' '));
    }

    const builtBeats: Beat[] = [];
    let stepCursor = 0;
    for (const sec of sections) {
      // 1 zin of komma-clausule = 1 beat, en elk citaat krijgt altijd een eigen losse beat
      const sentenceList = sec.sentences.flatMap((s) =>
        sec.section === 'hook'
          ? splitCommaClausesOutsideQuotes(clampWordsMax(s, 9))
          : splitIntoSentences(s)
              .flatMap(splitQuotesOutOfSentence)
              .flatMap(splitCommaClausesOutsideQuotes),
      );
      for (let ci = 0; ci < sentenceList.length; ci++) {
        const sentenceText = sentenceList[ci].trim();
        if (!sentenceText) continue;
        const choreo = buildChoreographyStep(theme, stepCursor, sec.section);
        const mentionsOthers = /\b(people|they|them|their|others|someone|he|she|her|him|room|mensen|ander|anderen|iemand|zij|ze|hij)\b/i.test(sentenceText);
        const isRomanticPack = theme === 'liefde' || /\b(like\s+you|make\s+.*\s+like|leuk\s+vind|liken|liefde|love|crush|flirt|dating|girl|meisje|attract|knuffel|hug)\b/i.test(`${rawTitle} ${sentenceText}`);
        const figs: BeatFigure[] = choreo.figures.map((f) => ({
          ...f,
          isMain: f.who === 'a',
          ...(isRomanticPack && (!f.gender || f.gender === 'neutral')
            ? { gender: (f.who === 'b' ? 'girl' : 'boy') as 'boy' | 'girl' }
            : {}),
        }));
        if (mentionsOthers && figs.length < 2) {
          figs[0].at = 'left';
          figs.push({
            who: 'b',
            pose: 'listen',
            at: 'right',
            emotion: 'curious',
            isMain: false,
            ...(isRomanticPack ? { gender: 'girl' as const } : {}),
          });
        }
        // Only put quoted words inside speech bubble — NEVER the narrator lead-in!
        const quoteCue = extractQuotedTextForBubble(sentenceText);
        if (quoteCue) {
          const speakerIdx = quoteCue.who === 'b' && figs.length > 1 ? 1 : 0;
          figs[speakerIdx].pose = quoteCue.kind === 'thought' ? 'think' : 'talk';
          figs[speakerIdx].emotion = quoteCue.kind === 'thought' ? 'curious' : 'confident';
          if (quoteCue.kind !== 'thought') {
            figs[speakerIdx].fx = 'sound_waves';
          }
          const otherIdx = speakerIdx === 0 ? 1 : 0;
          if (figs[otherIdx]) {
            figs[otherIdx].pose = 'listen';
          }
        }
        const isPhoneScene =
          choreo.prop === 'phone' ||
          choreo.scenicAction === 'phone_glow' ||
          /\b(text|texting|txt|dm|sms|appje|app-gesprek|whatsapp|chat|message|bericht|left\s+on\s+read|seen\s+at|ghost(?:ed|ing)?)\b/i.test(sentenceText);
        const resolvedScenicAction: ScenicAction | undefined = isPhoneScene
          ? 'phone_glow'
          : choreo.scenicAction;
        if (isPhoneScene && figs[0]) {
          figs[0].pose = 'scroll_phone';
        }
        builtBeats.push({
          say: sentenceText,
          title: ci === 0 ? normalizeBeatTitle(sec.beatTitle) : normalizeBeatTitle(
            sec.section === 'alternative'
              ? (lang === 'nl' ? 'EXACTE ZIN' : 'EXACT WORDS')
              : sec.section === 'mistake'
                ? (lang === 'nl' ? 'DE VALKUIL' : 'WHY IT FAILS')
                : sec.section === 'payoff' && useLoopEnding
                  ? (lang === 'nl' ? 'NAADLOZE LOOP' : 'THE LOOP')
                  : sec.beatTitle,
          ),
          prop: isPhoneScene ? 'phone' : choreo.prop,
          lighting: choreo.lighting,
          ...(resolvedScenicAction ? { scenicAction: resolvedScenicAction } : {}),
          figures: figs,
          ...(quoteCue
            ? {
                speechBubbles: [
                  {
                    who: quoteCue.who === 'b' && figs.length > 1 ? 'b' : 'a',
                    text: quoteCue.text,
                    style: quoteCue.kind === 'thought' ? 'thought' : 'normal',
                  },
                ],
              }
            : {}),
          ...(choreo.arrow ? { arrow: choreo.arrow } : {}),
        });
        stepCursor++;
      }
    }

    if (useLoopEnding && builtBeats.length > 0) {
      builtBeats[builtBeats.length - 1].loopEnding = true;
    }

    const qc = runQualityCheckChecklist({
      beats: builtBeats,
      tempo,
      titleOrTopic: rawTitle,
      researchCitation,
    });

    if (!qc.blocked && qc.wordCount >= 55 && qc.wordCount <= 70 && qc.totalDurationSec >= 20 && qc.totalDurationSec <= 26) {
      chosenHook = candidate;
      beats = builtBeats;
      qualityCheck = qc;
      break;
    }

    if (!qualityCheck || (!qc.blocked && qualityCheck.blocked)) {
      chosenHook = candidate;
      beats = builtBeats;
      qualityCheck = qc;
    }
  }

  // Never chop sentences in half — keep 1 full sentence per beat!
  const enforcedBeats = sanitizeBeats(beats);

  const finalScript = enforcedBeats.map((b) => b.say).join(' ').replace(/\s+/g, ' ').trim();
  const finalQc = runQualityCheckChecklist({
    beats: enforcedBeats,
    tempo,
    script: finalScript,
    titleOrTopic: rawTitle,
    researchCitation,
  });

  const resolvedVoice = resolveMatchingVoice(finalScript, params.lockedVoice, lang).voice;
  const mood = detectMusicMood(`${rawTitle} ${finalScript}`);
  const musicPath = params.musicMode && params.musicMode !== 'auto:auto'
    ? params.musicMode
    : encodeAutoMusic(mood);
  const themeMeta = PSYCHOLOGY_THEMES[theme];
  const finalTitle = rawTitle;
  const sourceNote = researchCitation
    ? `Bron: ${researchCitation.authors} (${researchCitation.year}) — ${researchCitation.title}.`
    : '';
  const description =
    lang === 'nl'
      ? `${finalTitle}\n\n${sourceNote}\n\n#shorts #psychologie #gedrag`
      : `${finalTitle}\n\n${sourceNote}\n\n${themeMeta.tags.map((t) => `#${t}`).join(' ')}`;

  const soundEffectForBeat = (b: Beat, idx: number): string => {
    if (idx === 0) return 'subtle punch-in whoosh';
    if (b.prop === 'warning' || b.prop === 'exclamation') return 'soft tension thud';
    if (b.prop === 'check' || b.prop === 'star') return 'warm clean chime';
    if (b.figures.some((f) => f.pose === 'stop_hand' || f.pose === 'listen')) return 'brief mute silence';
    return 'soft rhythmic click';
  };

  let prodCursor = 0;
  const productionTable: UnspokenProductionRow[] = enforcedBeats.map((b, idx) => {
    const dur = Math.max(1.2, estimateBeatSeconds(b.say, tempo));
    const startStr = `${prodCursor.toFixed(1)}s`;
    const endStr = `${(prodCursor + dur).toFixed(1)}s`;
    prodCursor += dur;
    const primaryFig = b.figures[0];
    const partnerFig = b.figures[1];
    const stickmanAction = partnerFig
      ? `Yellow main (${primaryFig?.pose ?? 'explain'}) vs white partner (${partnerFig.pose}${partnerFig.gender === 'girl' ? ', girl' : ''})${b.prop && b.prop !== 'none' ? ` · prop: ${b.prop}` : ''}`
      : `Yellow stickman performs '${primaryFig?.pose ?? 'explain'}'${b.prop && b.prop !== 'none' ? ` · prop: ${b.prop}` : ''}`;
    return {
      time: `${startStr}–${endStr}`,
      voiceOver: b.say,
      stickmanAction,
      emotion: primaryFig?.emotion ?? 'confident',
      soundEffect: soundEffectForBeat(b, idx),
    };
  });

  const factualClaims: UnspokenFactualClaim[] = researchCitation
    ? [
        {
          claim: researchCitation.principle,
          source: `${researchCitation.authors} (${researchCitation.year}) — ${researchCitation.title}, ${researchCitation.publication}`,
          status: 'verify',
        },
      ]
    : [
        {
          claim: tpl.exactSentence,
          source: 'Practical social observation (no fabricated studies or percentages)',
          status: 'verify',
        },
      ];

  return {
    title: finalTitle,
    thumbnailTitle: shortenThumbnailTitle(finalTitle),
    script: finalScript,
    description,
    tags: themeMeta.tags,
    format: '9:16',
    tempo,
    voice: resolvedVoice,
    musicPath,
    beats: enforcedBeats,
    hookType: chosenHook.hookType,
    theme,
    hookCandidates,
    chosenHook,
    researchCitation,
    qualityCheck: finalQc,
    exactSentence: tpl.exactSentence,
    researchNotes: params.researchNotes ?? [],
    estimatedDurationSec: finalQc.totalDurationSec,
    wordCount: finalQc.wordCount,
    productionTable,
    factualClaims,
  };
}

function normalizeLearningHookType(raw: unknown, title: string): HookType {
  if (raw === 'claim_contrast' || raw === 'question_curiosity' || raw === 'story_situation') {
    return raw;
  }
  const low = title.toLowerCase();
  if (low.includes('?') || low.startsWith('why') || low.startsWith('waarom') || low.startsWith('what')) {
    return 'question_curiosity';
  }
  if (low.startsWith('watch') || low.startsWith('notice') || low.startsWith('kijk')) {
    return 'story_situation';
  }
  return 'claim_contrast';
}

export function evaluateLearningLoop(
  snapshots: YoutubeShortMetric[],
  videos: ExplainerVideoRow[] = [],
  minRequiredVideos = 10,
): LearningLoopAnalysis {
  const entriesById = new Map<string, LearningLoopEntry>();
  const keyByTitle = new Map<string, string>();

  const normTitle = (t: string | null | undefined) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

  for (const s of snapshots) {
    const title = (s.title || '').trim();
    if (!title) continue;
    const tKey = normTitle(title);
    const matchedVideo = videos.find(
      (v) =>
        v.render_progress?.youtube_video_id === s.videoId ||
        normTitle(v.title) === tKey,
    );
    const rp = (matchedVideo?.render_progress as Record<string, unknown> | undefined) ?? {};
    const app = (rp.approval as Record<string, unknown> | undefined) ?? {};
    const stayed =
      typeof s.studioViewedPct === 'number'
        ? s.studioViewedPct
        : typeof app.studioViewedPct === 'number'
          ? Number(app.studioViewedPct)
          : null;
    const apv =
      typeof s.avgViewPercentage === 'number'
        ? s.avgViewPercentage
        : typeof app.manualApvPct === 'number'
          ? Number(app.manualApvPct)
          : null;
    const hookType = normalizeLearningHookType(rp.hook_type, title);
    const theme = classifyPsychologyTheme(title);
    const entry: LearningLoopEntry = {
      videoId: s.videoId,
      title,
      hookType,
      topic: String(rp.smart_topic || title),
      theme,
      lengthSec: Number(s.durationSec || matchedVideo?.target_seconds || 24),
      stayedToWatchPct: stayed,
      avgViewPercentage: apv,
      views: Number(s.views || 0),
      source: s.videoId.startsWith('manual_') ? 'manual' : 'youtube',
    };

    const existingKey = keyByTitle.get(tKey);
    if (existingKey && entriesById.has(existingKey)) {
      const existing = entriesById.get(existingKey)!;
      // Prefer real YouTube entry as primary key while keeping any manual metrics filled in
      const primary = existing.source === 'manual' && entry.source === 'youtube' ? entry : existing;
      const secondary = primary === entry ? existing : entry;
      const merged: LearningLoopEntry = {
        ...primary,
        stayedToWatchPct: primary.stayedToWatchPct ?? secondary.stayedToWatchPct,
        avgViewPercentage: primary.avgViewPercentage ?? secondary.avgViewPercentage,
        views: Math.max(primary.views, secondary.views),
      };
      if (primary === entry) {
        entriesById.delete(existingKey);
        entriesById.set(entry.videoId, merged);
        keyByTitle.set(tKey, entry.videoId);
      } else {
        entriesById.set(existingKey, merged);
      }
    } else {
      entriesById.set(s.videoId, entry);
      keyByTitle.set(tKey, s.videoId);
    }
  }

  // Include studio videos with manual metrics or posted status that aren't in snapshots yet
  for (const v of videos) {
    const ytId = v.render_progress?.youtube_video_id;
    if (ytId && entriesById.has(ytId)) continue;
    const tKey = normTitle(v.title || '');
    const existingKey = tKey ? keyByTitle.get(tKey) : undefined;
    const rp = (v.render_progress as Record<string, unknown> | undefined) ?? {};
    const app = (rp.approval as Record<string, unknown> | undefined) ?? {};
    const stayed = typeof app.studioViewedPct === 'number' ? Number(app.studioViewedPct) : null;
    const manualApv = typeof app.manualApvPct === 'number' ? Number(app.manualApvPct) : null;
    if (existingKey && entriesById.has(existingKey)) {
      const existing = entriesById.get(existingKey)!;
      entriesById.set(existingKey, {
        ...existing,
        stayedToWatchPct: existing.stayedToWatchPct ?? stayed,
        avgViewPercentage: existing.avgViewPercentage ?? manualApv,
      });
      continue;
    }
    if (v.status === 'posted' || stayed !== null || manualApv !== null) {
      const safeTitle = String(v.title ?? '');
      entriesById.set(v.id, {
        videoId: v.id,
        title: safeTitle,
        hookType: normalizeLearningHookType(rp.hook_type, safeTitle),
        topic: String(rp.smart_topic || safeTitle),
        theme: classifyPsychologyTheme(safeTitle),
        lengthSec: Number(v.voiceover_duration || v.target_seconds || 24),
        stayedToWatchPct: stayed,
        avgViewPercentage: manualApv,
        views: 0,
        source: 'studio',
      });
      if (tKey) keyByTitle.set(tKey, v.id);
    }
  }

  const entries = Array.from(entriesById.values());
  const sampleCount = entries.length;
  const canDrawConclusions = sampleCount >= minRequiredVideos;
  const missingMetricsCount = entries.filter(
    (e) => e.stayedToWatchPct === null || e.avgViewPercentage === null,
  ).length;

  const themePerf = analyzeThemePerformance(snapshots);
  const leadingTheme = themePerf.leadingTheme?.theme ?? 'liefde';

  const hookRotation: HookType[] = ['question_curiosity', 'claim_contrast', 'story_situation'];
  let recommendedHookType: HookType = hookRotation[sampleCount % hookRotation.length];
  let recommendedTheme: PsychologyThemeId = leadingTheme;
  let recommendedTargetSec = 23;
  let variedDimension: LearningLoopAnalysis['variedDimension'] = 'baseline';
  let varyNextExplanation = '';
  let heldConstantDescription = '';
  let conclusionText = '';

  if (!canDrawConclusions) {
    // Baseline (<10 videos): strictly vary ONE thing at a time (hook type first while holding length ~23s)
    const last = entries[entries.length - 1];
    recommendedHookType = last
      ? hookRotation[(hookRotation.indexOf(last.hookType) + 1) % hookRotation.length]
      : 'question_curiosity';
    recommendedTheme = last?.theme ?? leadingTheme;
    recommendedTargetSec = 23;
    variedDimension = 'hook_type';
    heldConstantDescription = `Thema (${PSYCHOLOGY_THEMES[recommendedTheme].shortLabel}) en duur (22–24s) blijven gelijk.`;
    varyNextExplanation = `Stap ${sampleCount}/${minRequiredVideos}: varieer nu alleen het hook-type → ${recommendedHookType} terwijl thema en lengte gelijk blijven.`;
    conclusionText = `Nog ${minRequiredVideos - sampleCount} video('s) nodig voordat het systeem echte conclusies trekt (${sampleCount}/${minRequiredVideos} geregistreerd).`;
  } else {
    // >= 10 videos: analyze hook_type vs theme vs length & vary ONE dimension cleanly
    const hookScores = new Map<HookType, number[]>();
    for (const e of entries) {
      const score = (e.avgViewPercentage ?? 55) * 0.6 + (e.stayedToWatchPct ?? 65) * 0.4;
      const arr = hookScores.get(e.hookType) ?? [];
      arr.push(score);
      hookScores.set(e.hookType, arr);
    }
    let bestHook: HookType = 'question_curiosity';
    let bestScore = -1;
    for (const ht of hookRotation) {
      const vals = hookScores.get(ht) ?? [];
      if (vals.length === 0) {
        bestHook = ht;
        break;
      }
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      if (avg > bestScore) {
        bestScore = avg;
        bestHook = ht;
      }
    }

    const cycle = sampleCount % 3;
    if (cycle === 0) {
      variedDimension = 'hook_type';
      recommendedHookType = hookRotation[(hookRotation.indexOf(bestHook) + 1) % hookRotation.length];
      recommendedTheme = leadingTheme;
      recommendedTargetSec = 23;
      heldConstantDescription = `Thema (${PSYCHOLOGY_THEMES[recommendedTheme].shortLabel}) en duur (23s) blijven gelijk.`;
      varyNextExplanation = `Experiment op basis van ${sampleCount} video's: we testen alleen een ander hook-type (${recommendedHookType}).`;
    } else if (cycle === 1) {
      variedDimension = 'topic';
      recommendedHookType = bestHook;
      const underTested = themePerf.underTestedThemes[0]?.theme ?? THEME_ORDER[(THEME_ORDER.indexOf(leadingTheme) + 1) % THEME_ORDER.length];
      recommendedTheme = underTested;
      recommendedTargetSec = 23;
      heldConstantDescription = `Winnend hook-type (${recommendedHookType}) en duur (23s) blijven gelijk.`;
      varyNextExplanation = `Experiment: we testen alleen een nieuw onderwerpthema (${PSYCHOLOGY_THEMES[recommendedTheme].shortLabel}) met jouw winnende hook.`;
    } else {
      variedDimension = 'length';
      recommendedHookType = bestHook;
      recommendedTheme = leadingTheme;
      recommendedTargetSec = 21;
      heldConstantDescription = `Winnend hook-type (${recommendedHookType}) en thema (${PSYCHOLOGY_THEMES[recommendedTheme].shortLabel}) blijven gelijk.`;
      varyNextExplanation = `Experiment: we testen alleen een strakkere lengte (21s vs 24s).`;
    }

    conclusionText = `Gebaseerd op ${sampleCount} video's: thema '${PSYCHOLOGY_THEMES[leadingTheme].shortLabel}' en hook '${bestHook}' leiden tot de beste gecombineerde retentie.`;
  }

  return {
    sampleCount,
    minRequiredVideos,
    canDrawConclusions,
    missingMetricsCount,
    variedDimension,
    varyNextExplanation,
    heldConstantDescription,
    recommendedHookType,
    recommendedTheme,
    recommendedTargetSec,
    conclusionText,
    entries,
  };
}

/**
 * Generates the deeply-researched "Meest virale video" package for Nieuwe video.
 */
export function buildMostViralVideoDraft(params: {
  snapshots: YoutubeShortMetric[];
  videos: ExplainerVideoRow[];
  lockedVoice: string;
  language?: 'en' | 'nl';
}): UnspokenStandardPackage {
  const { snapshots, videos, lockedVoice, language } = params;
  const lang: 'en' | 'nl' =
    language ?? (lockedVoice.startsWith('en-') ? 'en' : 'nl');
  const learning = evaluateLearningLoop(snapshots, videos);
  const themePerf = analyzeThemePerformance(snapshots);

  const chosenTheme = learning.recommendedTheme;
  const candidatePool = QUESTION_BANK.filter((q) => q.theme === chosenTheme);
  const fallbackPool = QUESTION_BANK;

  const scoredTopics = (candidatePool.length > 0 ? candidatePool : fallbackPool)
    .map((bp) => {
      const dup = findClosestExistingMatch(bp.hookTitle, snapshots, videos, 0.42);
      const themeStat = themePerf.themes.find((t) => t.theme === bp.theme);
      let viralScore = themeStat?.smoothedScore ?? 55;
      if (dup) viralScore -= 80;
      if (bp.theme === chosenTheme) viralScore += 18;
      if (learning.sampleCount === 0 && bp.theme === 'liefde') viralScore += 6;
      return { bp, dup, viralScore };
    })
    .sort((a, b) => b.viralScore - a.viralScore);

  const picked = scoredTopics[0];
  const researchNotes = [
    `Onderwerpscan: "${picked.bp.hookTitle}" gekozen als onbehandeld thema (${PSYCHOLOGY_THEMES[picked.bp.theme].shortLabel}).`,
    `Leerloop (${learning.sampleCount}/${learning.minRequiredVideos} video's): ${learning.varyNextExplanation}`,
    `Eén variabele tegelijk: ${learning.heldConstantDescription}`,
    'Structuur & retentie: 55–70 woorden, 20–26s, hook ≤ 9 woorden en elke visuele wissel ≤ 2.5s.',
  ];

  return buildUnspokenStandardPackage({
    topicOrTitle: lang === 'nl' ? picked.bp.question : picked.bp.hookTitle,
    language: lang,
    lockedVoice,
    preferredHookType: learning.recommendedHookType,
    blueprint: picked.bp,
    themeOverride: picked.bp.theme,
    targetSec: learning.recommendedTargetSec,
    researchNotes,
  });
}

export interface SilentStorySelfCheckScene {
  index: number;
  storyStage: string;
  contrastTone: string;
  barrier: string;
  silentVisual: string;
}

export interface SilentStorySelfCheck {
  scenes: SilentStorySelfCheckScene[];
  blindGuess: string;
  intendedMessage: string;
  matchesIntendedMessage: boolean;
  validation: SilentStoryCheckResult;
}

/**
 * Blind self-check: synthesizes a story guess strictly from the visible
 * silent-frame properties (barrier progression, contrast tones, body language)
 * without reading ANY voice-over lines.
 */
export function runSilentStorySelfCheck(
  beats: Beat[],
  intendedMessage = 'Fighting and blaming builds a wall between two people; pausing, listening, and asking calmly tears it down.',
): SilentStorySelfCheck {
  const validation = validateSilentStory(beats);
  const scenes: SilentStorySelfCheckScene[] = beats.map((b, index) => ({
    index,
    storyStage: b.storyStage ?? 'unspecified',
    contrastTone: b.contrastTone ?? 'none',
    barrier: b.barrier ?? 'none',
    silentVisual: (b.silentVisual ?? '').trim(),
  }));

  const sawWrong = beats.some((b) => b.contrastTone === 'wrong');
  const sawPause = beats.some((b) => b.contrastTone === 'pause');
  const sawRight = beats.some((b) => b.contrastTone === 'right');
  const sawWallGrow = beats.some((b) => b.barrier === 'growing' || b.barrier === 'tall');
  const sawWallBreak = beats.some((b) => b.barrier === 'cracking' || b.barrier === 'breaking' || b.barrier === 'gone');
  const sawShoutOrPoint = beats.some((b) => b.figures.some((f) => f.pose === 'shout' || f.pose === 'argue' || f.pose === 'point'));
  const sawDefense = beats.some((b) => b.figures.some((f) => f.pose === 'arms_crossed' || f.pose === 'turn_away'));
  const sawStop = beats.some((b) => b.figures.some((f) => f.pose === 'stop_hand'));
  const sawListen = beats.some((b) => b.figures.some((f) => f.pose === 'lean_in' || f.pose === 'listen' || f.pose === 'nod'));
  const sawOpenEnd = (() => {
    const last = beats[beats.length - 1];
    return Boolean(last && last.figures.length === 2 && last.figures.every((f) => f.emotion === 'relaxed'));
  })();

  const parts: string[] = [];
  if (sawWrong && sawShoutOrPoint && sawWallGrow) {
    parts.push('When the yellow-scarf person shouts and points, a wall grows between them');
  }
  if (sawDefense) {
    parts.push('and the plain person shuts down by crossing their arms and turning away');
  }
  if (sawPause && sawStop) {
    parts.push('Then the yellow-scarf person pauses and raises a hand to stop themselves');
  }
  if (sawRight && sawListen && sawWallBreak) {
    parts.push('When they lean in, nod, and ask calmly instead, the other person uncrosses their arms and the wall cracks and breaks down');
  }
  if (sawOpenEnd) {
    parts.push('leaving them relaxed and facing each other with the wall gone.');
  }

  const blindGuess =
    parts.length > 0
      ? `${parts.join(', ').replace(/, Then /, '. Then ').replace(/, When /, '. When ').replace(/\.+$/, '')}.`
      : 'Insufficient silent visual cues to infer a clear cause-and-effect story.';

  const matchesIntendedMessage =
    validation.ok &&
    sawWrong &&
    sawRight &&
    sawWallGrow &&
    sawWallBreak &&
    sawShoutOrPoint &&
    sawDefense &&
    sawListen &&
    sawOpenEnd;

  return {
    scenes,
    blindGuess,
    intendedMessage,
    matchesIntendedMessage,
    validation,
  };
}

export interface ExpressiveStoryboardResult {
  title: string;
  tempo: VideoTempo;
  totalDurationSec: number;
  wordCount: number;
  script: string;
  beats: Beat[];
  validation: StoryboardValidationReport;
  silentCheck: SilentStoryCheckResult;
  silentSelfCheck: SilentStorySelfCheck;
  qualityCheck: QualityCheckResult;
  researchCitation: ResearchCitation | null;
}

/**
 * Silent-first storyboard for "How to Win Any Conversation":
 * Written as a two-character visual mini-story FIRST (problem -> reaction ->
 * turning_point -> new_behaviour -> result), then paired with voice-over.
 * - Figure A (yellow scarf) always on the left
 * - Figure B (plain white) always on the right
 * - Same conversation_room setting across every scene
 * - Causal brick barrier wall arc: growing -> tall -> cracking -> breaking -> gone
 * - Wrong / Pause / Right contrast washes & corner badges
 * - Zero decorative props (no hearts, stars, exclamation, lightning, or loose '?')
 */
export function buildHowToWinAnyConversationStoryboard(): ExpressiveStoryboardResult {
  const title = 'How to Win Any Conversation';
  const tempo: VideoTempo = 'snel';

  const beats: Beat[] = [
    {
      storyStage: 'problem',
      contrastTone: 'wrong',
      roomSetting: 'conversation_room',
      barrier: 'growing',
      say: 'Stop arguing. Try this instead.',
      title: 'STOP ARGUING NOW',
      prop: 'none',
      lighting: 'dual_spot',
      camera: 'normal',
      silentVisual:
        'Same dark room with red X badge. Left figure (yellow scarf) leans forward with clenched fists breathing fire; right figure (plain) shouts back with spiky clashing speech bubbles. A brick wall starts rising from the floor between them.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'shout', at: 'left', emotion: 'angry', scale: 1.04, fx: 'dragon_shout' },
        { who: 'b', accessory: 'plain', pose: 'shout', at: 'right', emotion: 'angry', scale: 1.04, fx: 'angry_steam' },
      ],
      speechBubbles: [
        { who: 'a', text: 'NO, YOU!', style: 'shout' },
        { who: 'b', text: 'NOT TRUE!', style: 'shout' },
      ],
    },
    {
      storyStage: 'problem',
      contrastTone: 'wrong',
      roomSetting: 'conversation_room',
      barrier: 'growing',
      say: 'Why do fights get louder?',
      title: 'VOLUME KEEPS RISING',
      prop: 'none',
      lighting: 'dramatic',
      camera: 'wide',
      silentVisual:
        'Wide view of the same room (red X). Yellow scarf leans in pointing hard with steam rising; plain figure shouts back. The brick wall climbs higher between them.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'argue', at: 'left', emotion: 'angry', scale: 1.08, fx: 'angry_steam' },
        { who: 'b', accessory: 'plain', pose: 'point', at: 'right', emotion: 'angry', scale: 1.0, fx: 'dragon_shout' },
      ],
      speechBubbles: [
        { who: 'a', text: 'LISTEN!', style: 'shout' },
        { who: 'b', text: 'NO!', style: 'shout' },
      ],
    },
    {
      storyStage: 'reaction',
      contrastTone: 'wrong',
      roomSetting: 'conversation_room',
      barrier: 'tall',
      say: 'When someone feels attacked, watch.',
      title: 'FEEL ATTACKED',
      prop: 'none',
      lighting: 'dramatic',
      camera: 'normal',
      silentVisual:
        'Red X badge. Yellow scarf aggressively points at the other figure with steam coming out. Behind a now full-height solid brick wall, the plain figure pulls back and crosses both arms tightly.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'point', at: 'left', emotion: 'angry', scale: 1.1, fx: 'angry_steam' },
        { who: 'b', accessory: 'plain', pose: 'arms_crossed', at: 'right', emotion: 'tense', scale: 0.94 },
      ],
      speechBubbles: [{ who: 'a', text: 'YOUR FAULT!', style: 'shout' }],
    },
    {
      storyStage: 'reaction',
      contrastTone: 'wrong',
      roomSetting: 'conversation_room',
      barrier: 'tall',
      say: 'They cross arms and turn away.',
      title: 'WALLS GO UP',
      prop: 'none',
      lighting: 'dramatic',
      camera: 'normal',
      silentVisual:
        'Red X badge. Yellow scarf stays hunched and arguing on the left side of the tall solid brick wall. On the right, the plain figure turns completely away with closed shoulders.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'argue', at: 'left', emotion: 'tense', scale: 1.04 },
        { who: 'b', accessory: 'plain', pose: 'turn_away', at: 'right', emotion: 'tense', scale: 0.92 },
      ],
    },
    {
      storyStage: 'turning_point',
      contrastTone: 'pause',
      roomSetting: 'conversation_room',
      barrier: 'tall',
      say: 'So stop yourself right there.',
      title: 'PAUSE BEFORE REACTING',
      prop: 'none',
      lighting: 'spotlight',
      camera: 'overhead',
      cameraFocus: 'center',
      silentVisual:
        'Straight overhead view of the same room (cool hush + pause badge). Yellow scarf stops on the left, steam gone, raising an open hand behind the tall wall while the plain figure sits guarded with crossed arms on the right.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'stop_hand', at: 'left', emotion: 'confident', scale: 0.92 },
        { who: 'b', accessory: 'plain', pose: 'arms_crossed', at: 'right', emotion: 'tense', scale: 0.9 },
      ],
    },
    {
      storyStage: 'turning_point',
      contrastTone: 'pause',
      roomSetting: 'conversation_room',
      barrier: 'tall',
      say: 'Pause and breathe before speaking.',
      title: 'CHECK YOUR EGO',
      prop: 'none',
      lighting: 'spotlight',
      camera: 'normal',
      silentVisual:
        'Cool hush + pause badge in the same room. Yellow scarf lowers the raised hand to their chin and thinks calmly with softened shoulders on the left; plain figure turns away behind the solid wall on the right.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'think', at: 'left', emotion: 'curious', scale: 1.0 },
        { who: 'b', accessory: 'plain', pose: 'turn_away', at: 'right', emotion: 'tense', scale: 0.94 },
      ],
    },
    {
      storyStage: 'new_behaviour',
      contrastTone: 'right',
      roomSetting: 'conversation_room',
      barrier: 'cracking',
      say: 'Now lean in and listen.',
      title: 'REALLY LISTEN',
      prop: 'none',
      lighting: 'warm_glow',
      camera: 'normal',
      silentVisual:
        'Same room shifts to warm glow with green checkmark badge. Yellow scarf leans forward gently to listen with open posture. Plain figure turns back toward the center to speak. Glowing cracks split down the brick wall.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'lean_in', at: 'left', emotion: 'curious', scale: 1.0 },
        { who: 'b', accessory: 'plain', pose: 'talk', at: 'right', emotion: 'curious', scale: 1.0 },
      ],
    },
    {
      storyStage: 'new_behaviour',
      contrastTone: 'right',
      roomSetting: 'conversation_room',
      barrier: 'cracking',
      say: 'Nod while they finish speaking.',
      title: 'NOD AND HEAR',
      prop: 'none',
      lighting: 'warm_glow',
      camera: 'normal',
      silentVisual:
        'Warm green checkmark mode. Yellow scarf nods calmly with relaxed shoulders while the plain figure opens up and explains. Cracks spread wider through the brick wall.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'smile', at: 'left', emotion: 'relaxed', scale: 1.02 },
        { who: 'b', accessory: 'plain', pose: 'explain', at: 'right', emotion: 'confident', scale: 1.02 },
      ],
    },
    {
      storyStage: 'new_behaviour',
      contrastTone: 'right',
      roomSetting: 'conversation_room',
      barrier: 'breaking',
      say: 'Ask: what actually hurt you?',
      title: 'ASK ONE QUESTION',
      prop: 'none',
      lighting: 'dual_spot',
      camera: 'low_angle',
      silentVisual:
        'Low angle, warm green checkmark mode. Yellow scarf offers a calm question speech bubble ("?"); plain figure visibly uncrosses both arms. Bricks burst outward and tumble down between them.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'lean_in', at: 'left', emotion: 'curious', scale: 1.02 },
        { who: 'b', accessory: 'plain', pose: 'uncross', at: 'right', emotion: 'curious', scale: 1.0 },
      ],
      speechBubbles: [{ who: 'a', text: '?', style: 'question' }],
    },
    {
      storyStage: 'new_behaviour',
      contrastTone: 'right',
      roomSetting: 'conversation_room',
      barrier: 'breaking',
      say: 'Watch their crossed arms drop.',
      title: 'ARMS UNCROSS FAST',
      prop: 'none',
      lighting: 'warm_glow',
      camera: 'normal',
      silentVisual:
        'Warm green checkmark mode. Yellow scarf holds open listening posture; plain figure lowers arms completely and nods back as the last bricks fall to dust between them.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'listen', at: 'left', emotion: 'relaxed', scale: 1.0 },
        { who: 'b', accessory: 'plain', pose: 'smile', at: 'right', emotion: 'relaxed', scale: 1.02 },
      ],
    },
    {
      storyStage: 'result',
      contrastTone: 'right',
      roomSetting: 'conversation_room',
      barrier: 'gone',
      say: 'Calm curiosity tears every wall down.',
      title: 'BREAK THE WALL',
      prop: 'none',
      lighting: 'halo',
      camera: 'normal',
      silentVisual:
        'Warm halo glow and green checkmark badge. Only tiny rubble stays on the floor where the wall used to be. Both figures face each other with open relaxed shoulders, yellow scarf nodding with a green check speech bubble.',
      figures: [
        { who: 'a', accessory: 'yellow_scarf', pose: 'smile', at: 'left', emotion: 'relaxed', scale: 1.02 },
        { who: 'b', accessory: 'plain', pose: 'idle', at: 'right', emotion: 'relaxed', scale: 1.02 },
      ],
      speechBubbles: [{ who: 'a', text: '✓', style: 'check' }],
    },
  ];

  const script = beats.map((b) => b.say).join(' ');
  const researchCitation = findVerifiedResearchSource(`${title} listen defensiveness conversation`, 'gesprek');
  const validation = validateFullStoryboard(beats, tempo);
  const silentSelfCheck = runSilentStorySelfCheck(beats);
  const qualityCheck = runQualityCheckChecklist({
    beats,
    tempo,
    script,
    titleOrTopic: title,
    researchCitation,
  });

  return {
    title,
    tempo,
    totalDurationSec: validation.totalDurationSec,
    wordCount: countSpokenWords(script),
    script,
    beats,
    validation,
    silentCheck: silentSelfCheck.validation,
    silentSelfCheck,
    qualityCheck,
    researchCitation,
  };
}
