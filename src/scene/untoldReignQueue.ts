export type UntoldVideoStatus = 'test' | 'draft' | 'queued' | 'rendering' | 'ready' | 'failed';

export interface UntoldSceneDraft {
  id: number;
  duration: number;
  pause_after: number;
  rate: string;
  pitch: string;
  location: string;
  time_of_day: string;
  characters: string[];
  action: string;
  mood: string;
  camera: string;
  motion: string;
  narration: string;
  image_prompt: string;
  voice?: string;
  volume?: string;
  whisper?: boolean;
}

export interface UntoldVideoItem {
  id: string;
  title: string;
  script: string;
  format: '9:16' | '16:9';
  durationSec: number;
  status: UntoldVideoStatus;
  historicalBasis?: string;
  label?: string;
  sources?: string[];
  scenes?: UntoldSceneDraft[];
  sourceStoryId?: string;
  queuedAt?: string;
  queueOrder?: number;
  finalVideoPath?: string | null;
  fileSizeBytes?: number | null;
  errorMessage?: string | null;
  isCloudRow?: boolean;
  updatedAt: string;
}

export interface UntoldStoryTemplate {
  title: string;
  story_type?: string;
  philosophical_lesson?: string;
  historical_basis?: string;
  label?: string;
  sources?: string[];
  target_duration_sec?: number;
  style_prefix: string;
  character_bible: Record<string, string>;
  scenes: UntoldSceneDraft[];
}

export function normalizeQueueOrders(items: UntoldVideoItem[]): UntoldVideoItem[] {
  const queued = items
    .filter((item) => item.status === 'queued')
    .sort((a, b) => {
      const orderDiff = (a.queueOrder ?? Number.MAX_SAFE_INTEGER) - (b.queueOrder ?? Number.MAX_SAFE_INTEGER);
      if (orderDiff !== 0) return orderDiff;
      return (a.queuedAt ?? a.updatedAt).localeCompare(b.queuedAt ?? b.updatedAt);
    });

  const orderMap = new Map<string, number>();
  queued.forEach((item, idx) => orderMap.set(item.id, idx + 1));

  return items.map((item) =>
    item.status === 'queued'
      ? { ...item, queueOrder: orderMap.get(item.id) ?? 1 }
      : { ...item, queueOrder: undefined, queuedAt: undefined },
  );
}

export function getQueuedVideos(items: UntoldVideoItem[]): UntoldVideoItem[] {
  return normalizeQueueOrders(items)
    .filter((item) => item.status === 'queued')
    .sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0));
}

export function getDraftVideos(items: UntoldVideoItem[]): UntoldVideoItem[] {
  return items
    .filter((item) => item.status === 'draft')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function enqueueExistingVideo(
  items: UntoldVideoItem[],
  videoId: string,
  nowIso: string = new Date().toISOString(),
): UntoldVideoItem[] {
  const maxOrder = items.reduce(
    (max, item) => (item.status === 'queued' ? Math.max(max, item.queueOrder ?? 0) : max),
    0,
  );
  return normalizeQueueOrders(
    items.map((item) =>
      item.id === videoId
        ? {
            ...item,
            status: 'queued',
            queuedAt: item.queuedAt ?? nowIso,
            queueOrder: item.status === 'queued' && item.queueOrder ? item.queueOrder : maxOrder + 1,
            updatedAt: nowIso,
          }
        : item,
    ),
  );
}

export function enqueueBuiltInStory(
  items: UntoldVideoItem[],
  builtIn: UntoldVideoItem,
  nowIso: string = new Date().toISOString(),
): { items: UntoldVideoItem[]; added: boolean; queuedId: string } {
  const existing = items.find(
    (item) => item.status === 'queued' && item.sourceStoryId === builtIn.id,
  );
  if (existing) {
    return { items: normalizeQueueOrders(items), added: false, queuedId: existing.id };
  }
  const maxOrder = items.reduce(
    (max, item) => (item.status === 'queued' ? Math.max(max, item.queueOrder ?? 0) : max),
    0,
  );
  const queuedId = `untold-queue-${builtIn.id}`;
  const queueEntry: UntoldVideoItem = {
    ...builtIn,
    id: queuedId,
    sourceStoryId: builtIn.id,
    status: 'queued',
    queuedAt: nowIso,
    queueOrder: maxOrder + 1,
    updatedAt: nowIso,
  };
  const withoutOld = items.filter((item) => item.id !== queuedId);
  return {
    items: normalizeQueueOrders([...withoutOld, queueEntry]),
    added: true,
    queuedId,
  };
}

export function dequeueVideo(
  items: UntoldVideoItem[],
  videoId: string,
  nowIso: string = new Date().toISOString(),
): { items: UntoldVideoItem[]; removedBuiltInCopy: boolean } {
  const target = items.find((item) => item.id === videoId);
  if (!target) {
    return { items, removedBuiltInCopy: false };
  }
  if (target.sourceStoryId) {
    return {
      items: normalizeQueueOrders(items.filter((item) => item.id !== videoId)),
      removedBuiltInCopy: true,
    };
  }
  return {
    items: normalizeQueueOrders(
      items.map((item) =>
        item.id === videoId
          ? {
              ...item,
              status: 'draft',
              queuedAt: undefined,
              queueOrder: undefined,
              updatedAt: nowIso,
            }
          : item,
      ),
    ),
    removedBuiltInCopy: false,
  };
}

export function moveQueuedVideo(
  items: UntoldVideoItem[],
  videoId: string,
  direction: 'up' | 'down',
): UntoldVideoItem[] {
  const queued = getQueuedVideos(items);
  const idx = queued.findIndex((item) => item.id === videoId);
  if (idx === -1) return items;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= queued.length) return items;

  const reordered = [...queued];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  const newOrderMap = new Map<string, number>();
  reordered.forEach((item, i) => newOrderMap.set(item.id, i + 1));

  return items.map((item) =>
    item.status === 'queued'
      ? { ...item, queueOrder: newOrderMap.get(item.id) ?? item.queueOrder }
      : item,
  );
}

function inferCharacters(sentence: string): string[] {
  const lower = sentence.toLowerCase();
  const chars: string[] = [];
  if (/\b(king|queen|crown|throne|ruler|emperor)\b/.test(lower)) chars.push('KING');
  if (/\b(general|commander|captain)\b/.test(lower)) chars.push('GENERAL');
  if (/\b(phone|scroll|modern|bedroom|sofa|you|your|friend|today)\b/.test(lower)) {
    chars.push('MODERN_VIEWER');
  }
  if (chars.length === 0 || /\b(city|guard|guards|people|villager|citizen|crowd|army|builder)\b/.test(lower)) {
    if (!chars.includes('MODERN_VIEWER')) chars.push('VILLAGER');
  }
  return chars;
}

function splitScriptIntoSceneTexts(script: string): string[] {
  const cleaned = script.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawSentences = cleaned.match(/[^.!?]+[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [cleaned];
  const merged: string[] = [];

  for (const sentence of rawSentences) {
    const words = sentence.split(/\s+/).length;
    if (merged.length > 0 && words < 6 && merged[merged.length - 1].split(/\s+/).length + words <= 18) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${sentence}`;
    } else if (words > 22) {
      const parts = sentence.split(/\s+/);
      for (let i = 0; i < parts.length; i += 14) {
        merged.push(parts.slice(i, i + 14).join(' '));
      }
    } else {
      merged.push(sentence);
    }
  }
  return merged;
}

export function buildUntoldStoryPayload(
  video: UntoldVideoItem,
  template: UntoldStoryTemplate,
): UntoldStoryTemplate {
  if (video.scenes && video.scenes.length > 0) {
    const total = Number(video.scenes.reduce((acc, sc) => acc + sc.duration, 0).toFixed(1));
    return {
      ...template,
      title: video.title,
      historical_basis: video.historicalBasis ?? template.historical_basis,
      label: video.label ?? template.label,
      sources: video.sources ?? template.sources ?? [],
      target_duration_sec: total,
      scenes: video.scenes,
    };
  }

  const lines = splitScriptIntoSceneTexts(video.script);
  const scenes: UntoldSceneDraft[] = lines.map((line, idx) => {
    const words = line.split(/\s+/).filter(Boolean).length;
    const duration = Number(Math.min(6.0, Math.max(3.0, words / 2.6)).toFixed(1));
    const characters = inferCharacters(line);
    const charDesc = characters
      .map((c) => template.character_bible[c])
      .filter(Boolean)
      .join('; ');
    const isModern = characters.includes('MODERN_VIEWER');
    const location = isModern ? 'modern_room' : 'castle_courtyard';
    return {
      id: idx + 1,
      duration,
      pause_after: idx === lines.length - 1 ? 0.5 : 0.3,
      rate: '-6%',
      pitch: '-4Hz',
      location,
      time_of_day: idx === lines.length - 1 ? 'dawn' : 'night',
      characters,
      action: line,
      mood: idx === 0 ? 'paradox_hook' : idx === lines.length - 1 ? 'closing_wisdom' : 'story_beat',
      camera: idx === 0 ? 'medium' : idx % 3 === 0 ? 'wide' : 'medium',
      motion: idx % 2 === 0 ? 'zoom_in' : 'zoom_out',
      narration: line,
      image_prompt: `${template.style_prefix}. Scene depicting: ${line}${charDesc ? `. Characters: ${charDesc}` : ''}`,
    };
  });

  const totalSec = Number(scenes.reduce((acc, sc) => acc + sc.duration, 0).toFixed(1));
  return {
    title: video.title,
    story_type: 'fictional_fable',
    philosophical_lesson: '',
    historical_basis: video.historicalBasis ?? 'User-created Untold_Reign queued story.',
    label: video.label ?? 'Untold_Reign · Queued Story',
    sources: video.sources ?? [],
    target_duration_sec: totalSec,
    style_prefix: template.style_prefix,
    character_bible: template.character_bible,
    scenes,
  };
}

export function slugifyStoryFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `${slug || 'untold_reign_story'}.json`;
}
