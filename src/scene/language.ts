export type DetectedLanguage = 'en' | 'nl';

const ENGLISH_MARKERS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'to', 'of', 'in', 'for', 'with', 'on', 'at', 'from',
  'by', 'about', 'as', 'into', 'like', 'through', 'after', 'over', 'between', 'out', 'against',
  'during', 'without', 'before', 'under', 'around', 'among', 'you', 'your', 'yours', 'they',
  'their', 'them', 'we', 'our', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'this', 'that',
  'these', 'those', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'will', 'would', 'should', 'can', 'could', 'may', 'might', 'must',
  'how', 'why', 'what', 'when', 'where', 'who', 'which', 'people', 'never', 'always', 'most',
  'make', 'talk', 'stop', 'watch', 'try', 'stay', 'calm', 'feel', 'mind', 'secret', 'rule',
  'because', 'really', 'just', 'more', 'very', 'also', 'here', 'there', 'now', 'only', 'first',
  'second', 'walk', 'door', 'stairs', 'punch', 'face', 'respect', 'confidence', 'boring',
]);

const DUTCH_MARKERS = new Set([
  'de', 'het', 'een', 'en', 'of', 'maar', 'want', 'dus', 'dat', 'die', 'dit', 'deze', 'van',
  'voor', 'met', 'naar', 'op', 'in', 'uit', 'bij', 'aan', 'over', 'door', 'om', 'tot', 'als',
  'dan', 'toen', 'wanneer', 'omdat', 'terwijl', 'zonder', 'tijdens', 'je', 'jij', 'jou', 'jouw',
  'hij', 'hem', 'zijn', 'zij', 'ze', 'haar', 'wij', 'we', 'ons', 'jullie', 'hun', 'hen',
  'is', 'was', 'ben', 'bent', 'waren', 'wordt', 'werd', 'worden', 'heeft', 'heb', 'hebt', 'had',
  'kan', 'kunt', 'kon', 'mag', 'moet', 'moest', 'wil', 'wilt', 'zou', 'zullen', 'zal', 'gaat',
  'ging', 'gaan', 'komt', 'kwam', 'komen', 'doet', 'deed', 'doen', 'niet', 'geen', 'ook', 'nog',
  'wel', 'heel', 'hele', 'meer', 'minder', 'veel', 'weinig', 'vaak', 'altijd', 'nooit', 'hoe',
  'waarom', 'wat', 'wie', 'welke', 'mensen', 'stilte', 'regel', 'fout', 'geheim', 'kijk', 'blijf',
  'rustig', 'echt', 'precies', 'daarom', 'eigenlijk', 'meteen', 'direct', 'elkaar', 'deur', 'trap',
]);

const MALE_VOICES = new Set([
  'nl-NL-MaartenNeural',
  'nl-BE-ArnaudNeural',
  'en-GB-RyanNeural',
  'en-GB-ThomasNeural',
  'en-IE-ConnorNeural',
  'en-GB-AlfieNeural',
  'en-US-AndrewNeural',
  'en-US-SteffanNeural',
  'en-US-DavisNeural',
  'en-US-EricNeural',
  'en-US-AndrewMultilingualNeural',
]);

export const DEFAULT_EUROPEAN_NARRATOR_VOICE = 'en-GB-RyanNeural';

/**
 * Counts real English vs Dutch marker words in text so TTS voice and Whisper
 * subtitles can NEVER get mismatched (which causes garbled fake-word output).
 */
export function detectTextLanguage(text: string, fallback: DetectedLanguage = 'en'): DetectedLanguage {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-zà-ÿ0-9\s'-]/gi, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return fallback;

  let enScore = 0;
  let nlScore = 0;
  for (const w of words) {
    if (ENGLISH_MARKERS.has(w)) enScore += 1;
    if (DUTCH_MARKERS.has(w)) nlScore += 1;
  }

  if (enScore === 0 && nlScore === 0) return fallback;
  if (enScore > nlScore) return 'en';
  if (nlScore > enScore) return 'nl';
  return fallback;
}

/**
 * Ensures the selected Edge-TTS voice strictly matches the spoken script language
 * (and normalizes deprecated/unstable multilingual voice IDs to rock-solid native voices).
 */
export function resolveMatchingVoice(
  text: string,
  preferredVoice?: string | null,
  fallbackLang: DetectedLanguage = 'en',
): { voice: string; language: DetectedLanguage; switched: boolean } {
  const rawVoice = (preferredVoice || '').trim();
  const lang = detectTextLanguage(text, fallbackLang);
  const preferMale = MALE_VOICES.has(rawVoice);

  if (lang === 'en') {
    if (
      rawVoice === 'en-GB-RyanNeural' ||
      rawVoice === 'en-GB-ThomasNeural' ||
      rawVoice === 'en-IE-ConnorNeural' ||
      rawVoice === 'en-GB-AlfieNeural' ||
      rawVoice === 'en-US-AndrewNeural' ||
      rawVoice === 'en-US-AvaNeural' ||
      rawVoice === 'en-US-EmmaNeural' ||
      rawVoice === 'en-US-JennyNeural' ||
      rawVoice === 'en-US-SteffanNeural' ||
      rawVoice === 'en-US-DavisNeural'
    ) {
      return { voice: rawVoice, language: 'en', switched: false };
    }
    const nextVoice =
      preferMale || !rawVoice.startsWith('nl-')
        ? DEFAULT_EUROPEAN_NARRATOR_VOICE
        : rawVoice.includes('Maarten') || rawVoice.includes('Arnaud')
          ? DEFAULT_EUROPEAN_NARRATOR_VOICE
          : 'en-US-AvaNeural';
    return { voice: nextVoice, language: 'en', switched: rawVoice !== nextVoice };
  }

  // Dutch
  if (rawVoice.startsWith('nl-')) {
    return { voice: rawVoice, language: 'nl', switched: false };
  }
  const nextNl = preferMale ? 'nl-NL-MaartenNeural' : 'nl-NL-FennaNeural';
  return { voice: nextNl, language: 'nl', switched: rawVoice !== nextNl };
}
