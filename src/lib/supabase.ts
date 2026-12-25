import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

const STORAGE_KEY = 'seriestudio_sb_config';

export function isServiceRoleKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) return true;
  const parts = trimmed.split('.');
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '='));
    const payload = JSON.parse(json) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

export function getEnvSupabaseConfig(): SupabaseConfig | null {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';
  if (url && anonKey && !isServiceRoleKey(anonKey)) {
    return { url: url.replace(/\/+$/, ''), anonKey };
  }
  return null;
}

export function loadSupabaseConfig(): SupabaseConfig {
  const envCfg = getEnvSupabaseConfig();
  if (envCfg) return envCfg;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
      const url = typeof parsed.url === 'string' ? parsed.url.trim().replace(/\/+$/, '') : '';
      const anonKey = typeof parsed.anonKey === 'string' ? parsed.anonKey.trim() : '';
      if (url && anonKey && !isServiceRoleKey(anonKey)) {
        return { url, anonKey };
      }
    }
  } catch {
    /* localStorage niet beschikbaar */
  }
  return { url: '', anonKey: '' };
}

export function saveSupabaseConfig(cfg: SupabaseConfig): string | null {
  const cleanUrl = cfg.url.trim().replace(/\/+$/, '');
  const cleanKey = cfg.anonKey.trim();
  if (!cleanUrl.startsWith('https://')) {
    return 'De Supabase-URL moet beginnen met https://';
  }
  if (!cleanKey) {
    return 'Vul de publieke Supabase anon key in.';
  }
  if (isServiceRoleKey(cleanKey)) {
    return 'Dit is een geheime service_role-key. Gebruik in de browser alleen de publieke anon key; zet de service key alleen in GitHub Secrets.';
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
  } catch {
    return 'Kon instellingen niet opslaan in de browser.';
  }
  return null;
}

let cachedClientKey = '';
let cachedClient: SupabaseClient | null = null;

export function createStudioClient(cfg: SupabaseConfig): SupabaseClient | null {
  if (!cfg.url || !cfg.anonKey || isServiceRoleKey(cfg.anonKey)) return null;
  const cacheKey = `${cfg.url}|${cfg.anonKey}`;
  if (cachedClient && cachedClientKey === cacheKey) {
    return cachedClient;
  }
  try {
    cachedClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    cachedClientKey = cacheKey;
    return cachedClient;
  } catch (err) {
    console.warn('Supabase client init failed:', err);
    return null;
  }
}
