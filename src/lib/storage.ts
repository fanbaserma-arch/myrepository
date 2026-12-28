import { SupabaseClient } from '@supabase/supabase-js';

export async function uploadPrivateVideoAsset(
  supabase: SupabaseClient,
  userId: string,
  videoId: string,
  filename: string,
  file: File,
): Promise<string> {
  if (file.size === 0) {
    throw new Error('Bestand is leeg.');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Muziekbestand mag maximaal 20 MB zijn.');
  }
  const cleanName = filename.replace(/[^a-z0-9._-]/gi, '_');
  const path = `${userId}/${videoId}/${cleanName}`;
  const { error } = await supabase.storage.from('videos').upload(path, file, {
    contentType: file.type || 'audio/mpeg',
    upsert: true,
  });
  if (error) {
    throw new Error(`Upload mislukt: ${error.message}`);
  }
  return path;
}

export async function uploadPrivateThumbnailAsset(
  supabase: SupabaseClient,
  userId: string,
  videoId: string,
  file: Blob,
  contentType: string,
  extension: 'jpg' | 'png' | 'webp' = 'jpg',
): Promise<string> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  const normalizedType = allowed.includes(contentType) ? contentType : 'image/jpeg';
  if (file.size === 0) {
    throw new Error('Thumbnail-afbeelding is leeg.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Thumbnail mag maximaal 5 MB zijn.');
  }
  const suffix = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : String(Date.now());
  const path = `${userId}/${videoId}/post_thumb_${suffix}.${extension}`;
  const { error } = await supabase.storage.from('videos').upload(path, file, {
    contentType: normalizedType,
    upsert: true,
  });
  if (error) {
    throw new Error(`Thumbnail uploaden mislukt: ${error.message}`);
  }
  return path;
}

export async function createSignedVideoUrl(
  supabase: SupabaseClient,
  objectPath: string | null | undefined,
  expiresSec = 3600,
  downloadFilename?: string,
): Promise<string | null> {
  if (!objectPath) return null;
  const { data, error } = await supabase.storage
    .from('videos')
    .createSignedUrl(objectPath, expiresSec, downloadFilename ? { download: downloadFilename } : undefined);
  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

export async function deletePrivateVideoFiles(
  supabase: SupabaseClient,
  paths: Array<string | null | undefined>,
): Promise<void> {
  const unique = Array.from(
    new Set(paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)),
  );
  if (unique.length === 0) return;
  const { error } = await supabase.storage.from('videos').remove(unique);
  if (error) {
    throw new Error(`Opslag opruimen mislukt: ${error.message}`);
  }
}

export function formatDateTimeNl(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatBytesNl(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}
