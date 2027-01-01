import type { BystanderGroupTone, FigureGender, FigureWho } from './types';

/**
 * Exact canonical Unspoken Standard pronoun-to-character color rules:
 * - I / Ik            -> yellow main figure   ('a', #F4E34A)
 * - You / Jij         -> white second figure  ('b', #FFFFFF)
 * - He / She / Hij / Zij (singular) -> distinct third person ('c', #7EA8E6)
 * - They / Hen / Hun / Zij (plural) -> group of white figures (tone: 'white')
 * - We / Wij / Ons    -> group of yellow figures (tone: 'yellow')
 */
export const MAIN_YELLOW_COLOR = '#F4E34A';
export const SECOND_WHITE_COLOR = '#FFFFFF';
export const THIRD_PERSON_COLOR = '#7EA8E6';
export const NEUTRAL_BYSTANDER_COLOR = '#828998';

export const BYSTANDER_TONE_COLORS: Record<BystanderGroupTone, string> = {
  gray: NEUTRAL_BYSTANDER_COLOR,
  white: SECOND_WHITE_COLOR,
  yellow: MAIN_YELLOW_COLOR,
};

export interface PronounRoleAnalysis {
  hasI: boolean;
  hasYou: boolean;
  hasHe: boolean;
  hasShe: boolean;
  hasThirdPerson: boolean;
  thirdPersonGender: FigureGender;
  hasThey: boolean;
  hasWe: boolean;
}

const I_PRONOUN_RE =
  /\b(?:i|i['’]m|i['’]d|i['’]ll|i['’]ve|me|my|mine|myself|ik|mij|mijn|mezelf)\b/i;

const YOU_PRONOUN_RE =
  /\b(?:you|you['’]re|you['’]d|you['’]ll|you['’]ve|your|yours|yourself|jij|je|jou|jouw|jezelf)\b/i;

const EN_HE_RE = /\b(?:he|he['’]s|he['’]d|he['’]ll|him|his|himself)\b/i;
const NL_HE_RE = /\b(?:hij|hem)\b/i;
// Dutch "zijn" can be verb ("to be") or possessive ("his"); skip clear copula subjects.
const NL_POSSESSIVE_ZIJN_RE =
  /(?<!\b(?:zij|ze|we|wij|jullie|het|er|die|dat|dit|niet|ook|zo|dan|kan|mag|moet|wil|zal|zou)\s)\bzijn\s+[a-z\u00C0-\u017F]{2,}\b/i;

const EN_SHE_RE = /\b(?:she|she['’]s|she['’]d|she['’]ll|her|hers|herself)\b/i;
const NL_HAAR_RE = /\bhaar\b/i;

const EN_THEY_RE =
  /\b(?:they|they['’]re|they['’]d|they['’]ll|they['’]ve|them|their|theirs|themselves)\b/i;
const NL_THEY_ALWAYS_RE = /\b(?:hen|hun)\b/i;

const WE_PRONOUN_RE =
  /\b(?:we|we['’]re|we['’]d|we['’]ll|we['’]ve|us|our|ours|ourselves|wij|ons|onze|onszelf)\b/i;

// Dutch "zij"/"ze" followed by a plural verb means "they" (white group), not "she" (third person).
const NL_PLURAL_VERB_LIST =
  'zijn|hebben|doen|gaan|zeggen|kijken|lopen|staan|zitten|vinden|denken|praten|worden|kunnen|moeten|willen|lachen|wijzen|rennen|blijven|lijken|halen|geven|nemen|zien|horen|voelen|komen|stoppen|mogen|zullen|weten|maken|blijven|spreken|luisteren|reageren|liegen|roddelen|fluisteren|weglopen|terugpraten|snappen|begrijpen|geloven|haten|verlaten|negeren|gebruiken|kiezen|wachten|vragen|antwoorden|roepen|schreeuwen|huilen|glimlachen|vechten|spelen|werken|leren|lezen|schrijven|slapen|eten|drinken|kopen|verkopen|betalen|helpen|redden|steunen|verraden|manipuleren';
const NL_ZIJ_PLURAL_RE = new RegExp(
  `\\b(?:zij|ze)\\s+(?:[a-z\\u00C0-\\u017F]+\\s+){0,1}(?:${NL_PLURAL_VERB_LIST}|[a-z\\u00C0-\\u017F]{3,}en)\\b`,
  'i',
);
// Exclude common Dutch singular adverbs/prepositions ending in -en right after zij/ze (e.g. "zij alleen")
const NL_ZIJ_NOT_PLURAL_FOLLOW_RE =
  /\b(?:zij|ze)\s+(?:alleen|samen|eigenlijk|meteen|boven|beneden|binnen|buiten|tussen|tegen|zonder|tijdens|even|morgen|gisteren|vaak|zelden|nooit|misschien|ook|altijd)\b/i;
const NL_ZIJ_SINGULAR_RE = /\b(?:zij|ze)\b/i;

// Exclude Dutch "we" only when clearly used inside English? Wait: English doesn't have "we" meaning anything else!
// In both EN & NL, "we" unambiguously means "we / wij" (yellow group).

function hasDutchPluralZij(text: string): boolean {
  const m = text.match(NL_ZIJ_PLURAL_RE);
  if (!m) return false;
  if (NL_ZIJ_NOT_PLURAL_FOLLOW_RE.test(m[0])) return false;
  // Exclude "ze een / zij een" where "een" ends in -en!
  if (/\b(?:zij|ze)\s+(?:een|geen|zijn|haar|hun|mijn|jouw|onze)\b/i.test(m[0]) && !/\b(?:zij|ze)\s+zijn\b/i.test(m[0])) {
    return false;
  }
  return true;
}

export function analyzePronounRoles(rawText: string): PronounRoleAnalysis {
  const text = String(rawText ?? '');
  if (!text.trim()) {
    return {
      hasI: false,
      hasYou: false,
      hasHe: false,
      hasShe: false,
      hasThirdPerson: false,
      thirdPersonGender: 'neutral',
      hasThey: false,
      hasWe: false,
    };
  }

  const hasI = I_PRONOUN_RE.test(text);
  const hasYou = YOU_PRONOUN_RE.test(text);
  const hasWe = WE_PRONOUN_RE.test(text);

  const nlPluralZij = hasDutchPluralZij(text);
  const hasThey = EN_THEY_RE.test(text) || NL_THEY_ALWAYS_RE.test(text) || nlPluralZij;

  const hasHe =
    EN_HE_RE.test(text) ||
    NL_HE_RE.test(text) ||
    (!hasThey && !hasWe && NL_POSSESSIVE_ZIJN_RE.test(text));

  const hasSingularNlZij = NL_ZIJ_SINGULAR_RE.test(text) && !nlPluralZij;
  const hasShe = EN_SHE_RE.test(text) || NL_HAAR_RE.test(text) || hasSingularNlZij;

  const hasThirdPerson = hasHe || hasShe;
  const thirdPersonGender: FigureGender = hasShe && !hasHe ? 'girl' : hasHe ? 'boy' : 'neutral';

  return {
    hasI,
    hasYou,
    hasHe,
    hasShe,
    hasThirdPerson,
    thirdPersonGender,
    hasThey,
    hasWe,
  };
}

export function resolveFigureColor(who: FigureWho, accentColor: string = MAIN_YELLOW_COLOR): string {
  if (who === 'a') return accentColor;
  if (who === 'c') return THIRD_PERSON_COLOR;
  return SECOND_WHITE_COLOR;
}

export function resolveBystanderColor(tone?: BystanderGroupTone): string {
  return BYSTANDER_TONE_COLORS[tone ?? 'gray'] ?? NEUTRAL_BYSTANDER_COLOR;
}
