import { GoogleGenAI } from '@google/genai';
import { generateUntoldStoryPackage } from '../src/scene/untoldReignGenerator.ts';
import type {
  AvoidIdeaSummary,
  GeneratedSceneDraftInput,
  GeneratedScriptPayload,
  GeneratedUntoldPackage,
  RawStoryIdea,
  ScoredStoryIdea,
  UntoldLlmProvider,
} from '../src/scene/untoldReignGenerator.ts';

export const UNTOLD_GEMINI_MODEL = 'gemini-helium';

const WORLD_SEED_ANCHORS = [
  'a tidal lighthouse town built on bronze stilts',
  'a subterranean glassblowing guild beneath red cliffs',
  'an alpine watchmakers pass guarding frozen trade scales',
  'a desert cistern settlement ruled by water counters',
  'a foggy salt-marsh harbor with blind lantern pilots',
  'an amber-foundry bridge suspended over a canyon wind-gap',
  'a quiet mountain ink-and-paper monastery',
  'a floating river bazaar of spice weighers and rope-makers',
  'a brass-dome observatory isolated above terraced tea slopes',
  'a coastal iron-bell quarry where storms pay wages',
];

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
      'Gemini API-limiet bereikt (429 RESOURCE_EXHAUSTED). Wacht heel even of controleer je Gemini-sleutel in Settings > Secrets.',
    );
  }
  if (low.includes('not_found') || low.includes('404')) {
    return new Error(`Gemini-model (${UNTOLD_GEMINI_MODEL}) niet bereikbaar: ${msg}`);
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
      await new Promise((res) => setTimeout(res, 700 * (i + 1)));
    }
  }
  throw formatGeminiError(lastErr);
}

const IDEAS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          protagonist: { type: 'string' },
          world: { type: 'string' },
          conflict: { type: 'string' },
          weapon_or_trick: { type: 'string' },
          twist: { type: 'string' },
          lesson: { type: 'string' },
          hook: { type: 'string' },
          plot_summary: { type: 'string' },
          explanation: { type: 'string' },
          scores: {
            type: 'object',
            properties: {
              curiosity_first_line: { type: 'number' },
              surprising_twist: { type: 'number' },
              instant_clarity: { type: 'number' },
              relatable_lesson: { type: 'number' },
            },
            required: [
              'curiosity_first_line',
              'surprising_twist',
              'instant_clarity',
              'relatable_lesson',
            ],
          },
        },
        required: [
          'title',
          'protagonist',
          'world',
          'conflict',
          'weapon_or_trick',
          'twist',
          'lesson',
          'hook',
          'plot_summary',
          'explanation',
          'scores',
        ],
      },
    },
  },
  required: ['ideas'],
};

const SCRIPT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    characters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['role', 'description'],
      },
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          narration: { type: 'string' },
          duration: { type: 'number' },
          location: { type: 'string' },
          time_of_day: { type: 'string' },
          characters: {
            type: 'array',
            items: { type: 'string' },
          },
          visual: { type: 'string' },
          camera: { type: 'string' },
        },
        required: ['narration', 'duration', 'location', 'time_of_day', 'characters', 'visual', 'camera'],
      },
    },
  },
  required: ['characters', 'scenes'],
};

export function createGeminiUntoldProvider(): UntoldLlmProvider {
  const ai = createGeminiClient();
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    model: UNTOLD_GEMINI_MODEL,

    async generateTenIdeas(avoidList: AvoidIdeaSummary[], attempt: number): Promise<RawStoryIdea[]> {
      const avoidDigest = avoidList
        .slice(-120)
        .map((a, i) => `${i + 1}. "${a.title}" — lesson: "${a.lesson}" — core: ${a.plot_summary || a.conflict || ''}`)
        .join('\n');

      const seedOffset = (avoidList.length + attempt) % WORLD_SEED_ANCHORS.length;
      const featuredWorlds = [
        WORLD_SEED_ANCHORS[seedOffset],
        WORLD_SEED_ANCHORS[(seedOffset + 3) % WORLD_SEED_ANCHORS.length],
        WORLD_SEED_ANCHORS[(seedOffset + 7) % WORLD_SEED_ANCHORS.length],
      ].join('; ');

      const prompt = [
        `Creative batch ID: ${nonce} (attempt ${attempt}).`,
        'Generate exactly 10 completely original fictional parable/fable concepts for 50-60 second vertical Shorts ("Untold Reign").',
        '',
        'STRICT VARIETY RULES (DO NOT REPEAT):',
        '- NOT ALWAYS A KING: At least 8 of the 10 protagonists MUST be non-royal everyday or guild figures (e.g., clockmaker, blind cartographer, harbor pilot, apothecary, cistern counter, lens grinder, ink maker, glacier guide, weighmaster, bell founder, bridge inspector). Never default to "a king conquered an enemy".',
        `- Vary world, conflict, clever weapon/trick, shocking twist, and relatable life lesson across every single idea. Suggested inspiring textures (adapt or invent even fresher worlds): ${featuredWorlds}.`,
        '- Every opening "hook" MUST be in sharp English, 5 to 10 words maximum, starting with a counterintuitive contradiction.',
        '- Every "lesson" MUST be 1 crisp universal English sentence (max 14 words).',
        '- Every "explanation" MUST be in clear natural Dutch (1-2 sentences) explaining why the hook, twist, clarity, and lesson score as they do.',
        '- Rate honestly from 1 to 10 (use decimals or integers cleanly, reserve 9+ only for truly gripping hooks and twists): curiosity_first_line, surprising_twist, instant_clarity, relatable_lesson.',
        '',
        avoidDigest
          ? `FORBIDDEN PLOTS & LESSONS (REJECTED IF SIMILAR EVEN UNDER A DIFFERENT TITLE):\n${avoidDigest}`
          : 'No forbidden plots yet, but ensure all 10 ideas inside this batch have zero overlapping plots or lessons.',
      ].join('\n');

      const interaction = await runWithBackoff(() =>
        ai.interactions.create({
          model: UNTOLD_GEMINI_MODEL,
          input: prompt,
          system_instruction:
            'You are an elite viral short-form fable writer and brutal story editor. Return strictly valid JSON matching the schema.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: IDEAS_RESPONSE_SCHEMA,
          },
        }),
      );

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as { ideas?: RawStoryIdea[] };
      if (!Array.isArray(parsed.ideas) || parsed.ideas.length === 0) {
        throw new Error('Gemini gaf geen geldige lijst met 10 verhaalideeën terug.');
      }
      return parsed.ideas;
    },

    async expandWinnerToScript(winner: ScoredStoryIdea, feedback?: string): Promise<GeneratedScriptPayload> {
      const prompt = [
        `Expand ONLY this winning #1 concept into a tight 50-60 second voiceover storyboard script:`,
        `Title: ${winner.title}`,
        `Protagonist: ${winner.protagonist}`,
        `World: ${winner.world}`,
        `Conflict: ${winner.conflict}`,
        `Weapon/Trick: ${winner.weapon_or_trick}`,
        `Twist: ${winner.twist}`,
        `Opening Hook (MUST stay <= 10 words): ${winner.hook}`,
        `Core Lesson (MUST appear as the second-to-last scene): ${winner.lesson}`,
        '',
        'HARD SCRIPT & STORYBOARD CONSTRAINTS:',
        '1. Language: crisp English, purely fictional allegory, ZERO filler or repeated beats.',
        '2. Total narration words across ALL scenes combined: STRICTLY between 143 and 156 words (never below 140 or above 160).',
        '3. Scene count: 19 scenes (or 18–20 scenes), total duration between 52.0s and 58.0s.',
        '4. Scene 1: duration = 1.8 seconds, camera = "wide", immediate visual motion showing the paradox from the hook. Narration <= 10 words.',
        '5. Scenes 2 through second-to-last: duration strictly between 2.2 and 2.9 seconds each (6 to 9 words per scene). Deliver setup, clever weapon/trick, escalating irony, and the surprising twist.',
        '6. Second-to-last scene: crisp 1-sentence lesson (<= 14 words).',
        '7. Final scene: 1 short thought-provoking closing question ending with "?" (4 to 9 words).',
        '8. Visuals: bright cel-shaded high-contrast illustrations (no dark muddy night voids), clear symbolic objects, 1-2 character keys matching the `characters` array. Protagonist always has bright-yellow round head (#F4E34A tone), other villagers/rivals have pale-white round heads.',
        feedback ? `\nPREVIOUS VALIDATION FEEDBACK TO FIX RIGHT NOW:\n${feedback}` : '',
      ].join('\n');

      const interaction = await runWithBackoff(() =>
        ai.interactions.create({
          model: UNTOLD_GEMINI_MODEL,
          input: prompt,
          system_instruction:
            'You are a master short-form storyboard director. Every sentence must earn its seconds. Count every word carefully so the total across all scenes is 143-156 words.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SCRIPT_RESPONSE_SCHEMA,
          },
        }),
      );

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as {
        characters?: Array<{ role?: string; description?: string }>;
        scenes?: GeneratedSceneDraftInput[];
      };

      const character_roles: Record<string, string> = {};
      for (const ch of parsed.characters ?? []) {
        const key = String(ch.role ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        if (key) {
          character_roles[key] = String(ch.description ?? '').trim();
        }
      }

      return {
        character_roles,
        scenes: Array.isArray(parsed.scenes) ? parsed.scenes : [],
      };
    },
  };
}

export async function generateUntoldStoryWithGemini(
  avoidIdeas: AvoidIdeaSummary[],
): Promise<GeneratedUntoldPackage> {
  const provider = createGeminiUntoldProvider();
  return generateUntoldStoryPackage(provider, avoidIdeas);
}
