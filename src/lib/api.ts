export interface Settings {
  url: string;
  key: string;
}

export type SbResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number | null; message: string };

export const NOT_CONFIGURED = 'Vul eerst de instellingen in.';

export function isConfigured(s: Settings | null): boolean {
  return !!s && s.url.trim() !== '' && s.key.trim() !== '';
}

export function authHeaders(s: Settings): Record<string, string> {
  const h: Record<string, string> = {
    apikey: s.key,
    'Content-Type': 'application/json',
  };
  if (s.key.startsWith('eyJ')) {
    h['Authorization'] = `Bearer ${s.key}`;
  }
  return h;
}

function extractMessage(data: unknown): string | null {
  if (data && typeof data === 'object' && 'message' in data) {
    const m = (data as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return null;
}

export async function sbRequest<T>(
  s: Settings,
  path: string,
  init: RequestInit = {},
): Promise<SbResult<T>> {
  if (!isConfigured(s)) {
    return { ok: false, status: null, message: NOT_CONFIGURED };
  }
  const base = s.url.trim().replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/rest/v1/${path}`, {
      ...init,
      headers: { ...authHeaders(s), ...(init.headers ?? {}) },
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, message: 'Controleer je key.' };
    }
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: res.status === 404 ? '404' : extractMessage(data) ?? `Fout ${res.status}`,
      };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: null, message: 'Netwerkfout: kon de server niet bereiken.' };
  }
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + '…';
}

export interface JobParams {
  seconds?: number;
  ar?: '9:16' | '16:9' | '1:1' | '4:5' | 'custom' | string;
  width?: number;
  height?: number;
  description?: string;
  scene_seconds?: string | number;
  characters?: Array<{ name?: string; description?: string; photo_url?: string }>;
  theme?: string;
  quality?: string;
  seed?: number | null;
  negative?: string;
  chars?: string;
  script?: string;
}

export interface PlanScene {
  n: number;
  seconds: number;
  prompt: string;
  camera: string;
  characters: string[];
}

export interface VideoPlan {
  title: string;
  improved_prompt: string;
  scenes: PlanScene[];
}

export interface Job {
  id: number;
  status: string | null;
  params: JobParams | string | null;
  video_url: string | null;
  error: string | null;
  plan?: VideoPlan | string | null;
}

export function parsePlan(p: Job['plan']): VideoPlan | null {
  if (p && typeof p === 'object') return p as VideoPlan;
  if (typeof p === 'string') {
    try {
      const parsed = JSON.parse(p);
      if (parsed && typeof parsed === 'object') return parsed as VideoPlan;
    } catch {
      return null;
    }
  }
  return null;
}

export function parseParams(p: Job['params']): JobParams {
  if (p && typeof p === 'object') return p as JobParams;
  if (typeof p === 'string') {
    try {
      const parsed = JSON.parse(p);
      if (parsed && typeof parsed === 'object') return parsed as JobParams;
    } catch {
      /* verkeerde vorm: toon leeg */
    }
  }
  return {};
}

export interface PlanEvidenceItem {
  metric?: string;
  value?: string | number;
  note?: string;
}

export interface Plan {
  id: number;
  created_at: string | null;
  status: string | null;
  title: string | null;
  description: string | null;
  tags: string | null;
  publish_at: string | null;
  params: Job['params'];
  rationale: string | null;
  confidence?: string | null;
  evidence?: PlanEvidenceItem[] | string | null;
}

export function parseEvidence(e: Plan['evidence']): PlanEvidenceItem[] {
  if (Array.isArray(e)) return e.filter((x): x is PlanEvidenceItem => !!x && typeof x === 'object');
  if (typeof e === 'string') {
    try {
      const parsed = JSON.parse(e);
      if (Array.isArray(parsed)) return parsed.filter((x): x is PlanEvidenceItem => !!x && typeof x === 'object');
    } catch {
      return [];
    }
  }
  return [];
}

export function confidenceBadge(c: string | null | undefined): { label: string; cls: string } {
  switch (c) {
    case 'laag':
      return { label: 'Betrouwbaarheid: laag', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' };
    case 'midden':
      return { label: 'Betrouwbaarheid: midden', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' };
    case 'hoog':
      return { label: 'Betrouwbaarheid: hoog', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' };
    default:
      return { label: c?.trim() || 'Onbekende betrouwbaarheid', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300' };
  }
}

export interface AutopilotData {
  enabled?: boolean;
  mode?: string;
  max_per_week?: number;
  auto_publish?: boolean;
  require_sources?: boolean;
  niche?: string;
  language?: string;
  topics_avoid?: string;
}

export interface SettingsData {
  youtube?: { connected?: boolean; channel_title?: string | null; last_check?: string | null };
  autopilot?: AutopilotData;
  [key: string]: unknown;
}

export const DEFAULT_SETTINGS_DATA: SettingsData = {
  youtube: { connected: false, channel_title: null, last_check: null },
  autopilot: {
    enabled: false,
    mode: 'approve',
    max_per_week: 3,
    auto_publish: false,
    require_sources: true,
    niche: '',
    language: 'nl',
    topics_avoid: '',
  },
};

export function mergeSettingsData(raw: unknown): SettingsData {
  const base: SettingsData = JSON.parse(JSON.stringify(DEFAULT_SETTINGS_DATA));
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as SettingsData;
  if (r.youtube && typeof r.youtube === 'object') base.youtube = { ...base.youtube, ...r.youtube };
  if (r.autopilot && typeof r.autopilot === 'object') base.autopilot = { ...base.autopilot, ...r.autopilot };
  for (const k of Object.keys(r)) {
    if (k !== 'youtube' && k !== 'autopilot') base[k] = r[k];
  }
  return base;
}

export interface RequestRow {
  id: number;
  kind?: string | null;
  status?: string | null;
  payload?: unknown;
  result?: unknown;
}

export interface UploadRow {
  id: number;
  job_id?: number | null;
  plan_id?: number | null;
  title: string | null;
  description?: string | null;
  tags?: string | null;
  status: string | null;
  publish_at: string | null;
  youtube_video_id?: string | null;
  error?: string | null;
}

export interface SettingsRow {
  id: number;
  data?: SettingsData | null;
  updated_at?: string | null;
}

export async function insertRequest(
  settings: Settings,
  body: Record<string, unknown>,
): Promise<SbResult<RequestRow[]>> {
  return sbRequest<RequestRow[]>(settings, 'requests', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function statusLabel(status: string | null): { label: string; cls: string } {
  switch (status) {
    case 'plan_requested':
      return { label: 'Plan aangevraagd', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' };
    case 'planning':
      return { label: 'Wordt gepland', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200' };
    case 'plan_ready':
      return { label: 'Plan klaar', cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200' };
    case 'queued':
      return { label: 'In wachtrij', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' };
    case 'running':
      return { label: 'Bezig', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' };
    case 'done':
      return { label: 'Klaar', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' };
    case 'cancelled':
      return { label: 'Geannuleerd', cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' };
    case 'error':
      return { label: 'Fout', cls: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' };
    default:
      if (status?.startsWith('running')) {
        return { label: `Bezig ${status.replace(/^running/, '').trim()}`.trim(), cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' };
      }
      return { label: status?.trim() || 'Onbekend', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' };
  }
}

export function parseProgress(status: string | null): { k: number; n: number } | null {
  const m = status?.match(/^running\s+(\d+)\s*\/\s*(\d+)$/);
  if (!m) return null;
  const k = Number(m[1]);
  const n = Number(m[2]);
  if (!Number.isFinite(k) || !Number.isFinite(n) || n <= 0) return null;
  return { k, n };
}

export function planStatusLabel(status: string | null): string {
  const map: Record<string, string> = {
    proposed: 'Voorgesteld',
    approved: 'Goedgekeurd',
    rejected: 'Afgewezen',
    scheduled: 'Gepland',
    published: 'Gepubliceerd',
    failed: 'Mislukt',
  };
  return status ? map[status] ?? status : 'Onbekend';
}

export async function resizeImage(file: File, max = 768): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas niet beschikbaar');
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const meta = dataUrl.slice(0, comma);
  const mime = meta.match(/:(.*?);/)?.[1] ?? 'image/jpeg';
  const bin = atob(dataUrl.slice(comma + 1));
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function randomRefName(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('') + '.jpg';
}

export async function uploadRefPhoto(
  s: Settings,
  blob: Blob,
  name: string,
): Promise<SbResult<string>> {
  if (!isConfigured(s)) {
    return { ok: false, status: null, message: NOT_CONFIGURED };
  }
  const base = s.url.trim().replace(/\/+$/, '');
  const headers: Record<string, string> = {
    apikey: s.key,
    'Content-Type': 'image/jpeg',
  };
  if (s.key.startsWith('eyJ')) {
    headers['Authorization'] = `Bearer ${s.key}`;
  }
  try {
    const res = await fetch(`${base}/storage/v1/object/refs/${name}`, {
      method: 'POST',
      headers,
      body: blob,
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, message: 'Controleer je key.' };
    }
    if (!res.ok) {
      const text = await res.text();
      let msg = `Fout ${res.status}`;
      try {
        const d = JSON.parse(text) as { message?: string };
        if (d?.message) msg = d.message;
      } catch {
        /* platte tekst */
      }
      return { ok: false, status: res.status, message: msg };
    }
    return { ok: true, data: `${base}/storage/v1/object/public/refs/${name}` };
  } catch {
    return { ok: false, status: null, message: 'Netwerkfout: kon de server niet bereiken.' };
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('nl-NL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
