import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_MOTION_CARD_KINDS,
  MotionCardSpec,
  paceToVideoTempo,
  sanitizeMotionCard,
  sanitizeUnspokenStyleProfile,
  UnspokenStyleProfile,
} from '../src/scene/hyperMotion.ts';
import { UNSPOKEN_SCENE_LIBRARY, UNSPOKEN_SCENE_MAP } from '../src/scene/unspokenLibrary.ts';
import type { Beat, ContrastTone, RoomSetting } from '../src/scene/types.ts';

export const UNSPOKEN_GEMINI_MODEL = 'gemini-helium';

const ALLOWED_SCENE_IDS = UNSPOKEN_SCENE_LIBRARY.map((s) => s.id);
const SCENE_ID_TO_ROOM: Record<string, RoomSetting> = {
  couch_happy: 'living_room_couch',
  couch_tense: 'living_room_couch',
  bed_phone: 'bedroom_night',
  bed_lying: 'bedroom_night',
  bed_comfort: 'bedroom_night',
  gate_welcome: 'courtyard_gate',
  gate_leaving: 'courtyard_gate',
  dining_ignored: 'dining_room',
  cafe_patio: 'cafe_patio',
  street_chasing: 'street_cafe',
  alley_regret: 'night_alley',
  cafe_coffee: 'street_cafe',
  cafe_calm: 'street_cafe',
  window_reflect: 'bedroom_night',
  street_peace: 'street_cafe',
};

function createGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY ontbreekt op de server. Stel je Gemini API-sleutel in via Settings > Secrets en probeer opnieuw.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLowerCase();
  if (low.includes('api_key_invalid') || low.includes('permission_denied') || low.includes('403')) {
    return new Error(
      'Gemini API-sleutel is ongeldig of mist rechten. Controleer GEMINI_API_KEY in Settings > Secrets.',
    );
  }
  if (low.includes('resource_exhausted') || low.includes('429') || low.includes('quota')) {
    return new Error(
      'Gemini API-limiet bereikt (429 RESOURCE_EXHAUSTED). Wacht heel even en probeer opnieuw.',
    );
  }
  if (low.includes('not_found') || low.includes('404')) {
    return new Error(`Gemini-model (${UNSPOKEN_GEMINI_MODEL}) niet bereikbaar: ${msg}`);
  }
  return new Error(`Gemini API-fout: ${msg}`);
}

async function runWithBackoff<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= maxRetries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const low = String(err instanceof Error ? err.message : err).toLowerCase();
      const retryable =
        low.includes('429') ||
        low.includes('503') ||
        low.includes('500') ||
        low.includes('timeout') ||
        low.includes('econnreset');
      if (!retryable || i === maxRetries) {
        throw formatGeminiError(err);
      }
      await new Promise((res) => setTimeout(res, 650 * (i + 1)));
    }
  }
  throw formatGeminiError(lastErr);
}

const UNSPOKEN_VIDEO_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    beats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          say: { type: 'string' },
          headline: { type: 'string' },
          sceneImageId: { type: 'string' },
          contrastTone: { type: 'string' },
          motionCard: {
            type: 'object',
            properties: {
              kind: { type: 'string' },
              eyebrow: { type: 'string' },
              title: { type: 'string' },
              body: { type: 'string' },
              meta: { type: 'string' },
              actionBefore: { type: 'string' },
              actionAfter: { type: 'string' },
              highlightWord: { type: 'string' },
              wrongLabel: { type: 'string' },
              wrongText: { type: 'string' },
              rightLabel: { type: 'string' },
              rightText: { type: 'string' },
              statValue: { type: 'number' },
              statPrefix: { type: 'string' },
              statSuffix: { type: 'string' },
              statProgress: { type: 'number' },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    detail: { type: 'string' },
                  },
                  required: ['label'],
                },
              },
            },
            required: ['kind', 'title'],
          },
        },
        required: ['say', 'headline', 'contrastTone'],
      },
    },
  },
  required: ['title', 'description', 'tags', 'beats'],
};

export interface UnspokenGeneratedVideoResult {
  title: string;
  script: string;
  description: string;
  tags: string[];
  format: '9:16';
  tempo: 'snel' | 'normaal' | 'rustig';
  voice: string;
  targetSeconds: number;
  styleProfile: UnspokenStyleProfile;
  beats: Beat[];
}

export async function generateUnspokenVideoWithGemini(params: {
  topic: string;
  styleProfile?: unknown;
  targetSeconds?: number;
}): Promise<UnspokenGeneratedVideoResult> {
  const topic = String(params.topic ?? '').replace(/\s+/g, ' ').trim();
  if (topic.length < 4) {
    throw new Error('Typ eerst een duidelijk onderwerp (minstens 4 tekens).');
  }
  const style = sanitizeUnspokenStyleProfile(params.styleProfile);
  const targetSeconds = Math.max(18, Math.min(60, Math.round(Number(params.targetSeconds) || 32)));
  const beatCount = targetSeconds <= 24 ? 8 : targetSeconds <= 38 ? 10 : 12;

  const sceneCatalog = UNSPOKEN_SCENE_LIBRARY.map(
    (s) => `- ${s.id}: ${s.label} (mood: ${s.mood})`,
  ).join('\n');

  const modeRules =
    style.visualMode === 'illustrated'
      ? `Visual mode is ILLUSTRATED ONLY: DO NOT include \`motionCard\` on any beat (omit it completely). Pick varied \`sceneImageId\` values from this library (never repeat back-to-back):\n${sceneCatalog}`
      : style.visualMode === 'motion_graphics'
        ? [
            'Visual mode is 100% CODED MOTION GRAPHICS (HyperFrames style — NO illustrations needed, omit `sceneImageId`):',
            `- EVERY beat MUST include a dynamic \`motionCard\` using varied kinds from [${ALLOWED_MOTION_CARD_KINDS.join(', ')}]:`,
            '  * `ui_action`: interactive UI card where a cursor clicks a button (`actionBefore` -> `actionAfter`). Great for hooks/CTAs!',
            '  * `kinetic_hero`: big bold statement (`title`) + 1 punchy badge phrase in `highlightWord` (e.g. "FREE", "STOP", "RESPECT").',
            '  * `pipeline_wave`: animated audio waveform + 3 live status rows (`items` with label/detail).',
            '  * `receipt_scroll`: clean 3-4 row breakdown (`items`: label + detail) + bold total in `rightLabel` & `meta`.',
            '  * `steps`: 3-4 clean numbered cards (`items`) zooming smoothly onto each step.',
            '  * `comparison`: crisp split contrast (`wrongLabel`/`wrongText` vs `rightLabel`/`rightText`).',
            '  * `stat_counter`: bold counting number (`statValue`, `statSuffix`, `statProgress`) + progress bar.',
            '  * `notification`, `checklist`, `quote_card`.',
            '- Never use the same `motionCard.kind` twice in a row. Keep card text crisp & scannable for 9:16 mobile.',
          ].join('\n')
        : `Visual mode is HYBRID (comic illustrations + HyperFrames motion cards): Pick varied \`sceneImageId\` values from:\n${sceneCatalog}\nInclude \`motionCard\` (from [${ALLOWED_MOTION_CARD_KINDS.join(', ')}]) on ~half the beats and leave pure emotional storytelling beats without \`motionCard\`.`;

  const prompt = [
    `Create a gripping, high-retention ${targetSeconds}-second vertical Short script & coded HyperFrames storyboard for "Unspoken Standard" (psychology, human behavior, respect, silent truths).`,
    `Topic: "${topic}"`,
    `Style profile ("My style"): mode=${style.visualMode}, palette=${style.palette}, pace=${style.pace}, voice=${style.voice}.`,
    '',
    'HARD RULES:',
    `- Generate EXACTLY ${beatCount} beats.`,
    '- Spoken narration (`say`): sharp, conversational English written for a deep calm British male narrator (no fluff openers like "Hey guys" or "Today we"). Beat 1 MUST be an instant hook (6-11 words). Final beat MUST deliver a crisp, memorable takeaway that loops naturally back to Beat 1.',
    '- Keep each beat between 6 and 13 spoken words so pacing hits ~2.6–3.4s per beat.',
    '- Vary `contrastTone` thoughtfully across beats using only: "none", "wrong", "pause", "right" (include at least one "pause" pivot beat for the 0.30s smooth dip-to-black beat drop).',
    '- Big screen `headline`: ONLY populate a punchy 2-4 word `headline` on Beat 0 (hook) and 2-3 pivotal turning-point/climax beats! Set `headline` to "" on all other beats so titles never repeat the subtitles chunk-by-chunk, and never output director meta-labels like "TEXT CONVERSATION".',
    `- ${modeRules}`,
    '- Return a punchy YouTube Shorts `title` (max 58 chars, no hashtags), concise `description`, and 4-6 relevant `tags`.',
    '- Output strictly valid JSON matching the schema.',
  ].join('\n');

  const ai = createGeminiClient();
  const interaction = await runWithBackoff(() =>
    ai.interactions.create({
      model: UNSPOKEN_GEMINI_MODEL,
      input: prompt,
      system_instruction:
        'You are an elite viral psychology Shorts director and HyperFrames motion-graphics coder. Write clean coded UI & motion-graphic scene specs that look like crisp studio reels. Never repeat card types back-to-back.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: UNSPOKEN_VIDEO_SCHEMA,
      },
    }),
  );

  const rawText = interaction.output_text?.trim() || '';
  if (!rawText) {
    throw new Error('Gemini gaf een leeg antwoord terug. Probeer het nog een keer.');
  }

  let parsed: {
    title?: string;
    description?: string;
    tags?: string[];
    beats?: Array<{
      say?: string;
      headline?: string;
      sceneImageId?: string;
      contrastTone?: string;
      motionCard?: unknown;
    }>;
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Gemini gaf ongeldige JSON terug. Probeer het onderwerp opnieuw te genereren.');
  }

  const rawBeats = Array.isArray(parsed.beats) ? parsed.beats : [];
  if (rawBeats.length < 4) {
    throw new Error('Gemini gaf te weinig scènes terug om een video van te maken. Probeer opnieuw.');
  }

  const fallbackCycle: MotionCardSpec['kind'][] = [
    'ui_action',
    'kinetic_hero',
    'steps',
    'comparison',
    'stat_counter',
    'pipeline_wave',
    'checklist',
    'quote_card',
  ];

  let prevSceneId = '';
  let extraHeadlineCount = 0;
  let lastHeadlineIdx = 0;
  const beats: Beat[] = rawBeats.slice(0, 14).map((rb, idx) => {
    const say = String(rb.say ?? '').replace(/\s+/g, ' ').trim();
    const rawTone = String(rb.contrastTone ?? 'none').trim().toLowerCase();
    const contrastTone: ContrastTone =
      rawTone === 'wrong' || rawTone === 'pause' || rawTone === 'right' ? rawTone : 'none';

    let sceneId: string | undefined;
    if (style.visualMode !== 'motion_graphics') {
      const candidate = typeof rb.sceneImageId === 'string' ? rb.sceneImageId.trim() : '';
      sceneId =
        UNSPOKEN_SCENE_MAP[candidate] && candidate !== prevSceneId
          ? candidate
          : ALLOWED_SCENE_IDS.find((id) => id !== prevSceneId) ?? ALLOWED_SCENE_IDS[idx % ALLOWED_SCENE_IDS.length];
      prevSceneId = sceneId;
    }

    const rawHeadline = String(rb.headline ?? '').toUpperCase().replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
    const isDirectorMeta = /^(?:TEXT CONVERSATION|HET APP-GESPREK|ACTIVE CHAT|OPEN QUESTION)$/i.test(rawHeadline);
    let finalHeadline = '';
    if (!isDirectorMeta && rawHeadline) {
      if (idx === 0) {
        finalHeadline = rawHeadline;
      } else if (
        extraHeadlineCount < 3 &&
        idx - lastHeadlineIdx >= 3 &&
        (contrastTone === 'wrong' || contrastTone === 'right' || idx === rawBeats.length - 1)
      ) {
        finalHeadline = rawHeadline;
        extraHeadlineCount += 1;
        lastHeadlineIdx = idx;
      }
    }

    const beat: Beat = {
      say: say || `Notice what happens when you stay quiet.`,
      title: finalHeadline,
      figures: [{ who: 'a', pose: idx === 0 ? 'think' : 'explain', at: 'center', emotion: contrastTone === 'wrong' ? 'tense' : contrastTone === 'right' ? 'confident' : 'neutral' }],
      prop: 'none',
      lighting: 'default',
      roomSetting: sceneId ? (SCENE_ID_TO_ROOM[sceneId] ?? 'living_room_couch') : 'living_room_couch',
      contrastTone,
      ...(sceneId ? { sceneImageId: sceneId } : {}),
      stylePalette: style.palette,
      manualOverride: true,
    };

    if (style.visualMode !== 'illustrated') {
      const sanitizedCard = sanitizeMotionCard(rb.motionCard);
      if (sanitizedCard) {
        const cardWithStyle: MotionCardSpec = {
          ...sanitizedCard,
          palette: style.palette,
          variant: style.visualMode === 'motion_graphics' ? 'full_card' : (sanitizedCard.variant ?? 'overlay'),
        };
        beat.motionCard = cardWithStyle;
      } else if (style.visualMode === 'motion_graphics') {
        const fallbackKind = fallbackCycle[idx % fallbackCycle.length];
        beat.motionCard = {
          kind: fallbackKind,
          eyebrow: idx === 0 ? 'UNSPOKEN RULE' : 'MY STYLE',
          title: beat.title || beat.say,
          body: beat.say,
          actionBefore: 'React fast',
          actionAfter: 'Pause & own it',
          highlightWord: idx === 0 ? 'SILENCE' : 'FREE',
          palette: style.palette,
          variant: 'full_card',
        };
      }
    }

    if (idx === rawBeats.length - 1) {
      beat.loopEnding = true;
    }

    return beat;
  });

  const script = beats.map((b) => b.say).join(' ');
  const title = String(parsed.title ?? topic).replace(/#[\p{L}\p{N}_]+/gu, '').trim().slice(0, 72) || topic.slice(0, 72);
  const description = String(parsed.description ?? `${title}\n\n#psychology #unspokenstandard #shorts`).trim().slice(0, 420);
  const tags = Array.isArray(parsed.tags)
    ? parsed.tags.map((t) => String(t).replace(/^#+/, '').trim()).filter(Boolean).slice(0, 8)
    : ['psychology', 'behavior', 'mindset', 'shorts'];

  return {
    title,
    script,
    description,
    tags,
    format: '9:16',
    tempo: paceToVideoTempo(style.pace),
    voice: style.voice || 'en-GB-RyanNeural',
    targetSeconds,
    styleProfile: style,
    beats,
  };
}
