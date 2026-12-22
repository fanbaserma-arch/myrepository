import { SupabaseClient } from '@supabase/supabase-js';

export function randomFileId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function compressImageToJpeg(file: File, maxDim = 1024): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Kies een JPG-, PNG- of WebP-afbeelding.');
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Kon afbeelding niet verkleinen in deze browser.');
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88),
  );
  if (!blob) throw new Error('Afbeelding opslaan als JPEG mislukt.');
  return blob;
}

export async function measureAudioDuration(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        const d = audio.duration;
        if (Number.isFinite(d) && d > 0) resolve(d);
        else reject(new Error('Kon de duur van dit audiobestand niet lezen.'));
      };
      audio.onerror = () => reject(new Error('Ongeldig audiobestand. Gebruik MP3, WAV, M4A of OGG.'));
      audio.src = url;
    });
    return Math.round(duration * 10) / 10;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadUserAsset(
  supabase: SupabaseClient,
  userId: string,
  bucket: 'refs' | 'videos',
  folder: string,
  data: Blob | File,
  ext: string,
  contentType: string,
): Promise<string> {
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const path = `${userId}/${folder}/${randomFileId()}.${cleanExt}`;
  const { error } = await supabase.storage.from(bucket).upload(path, data, {
    contentType,
    upsert: false,
  });
  if (error) {
    throw new Error(`Upload mislukt: ${error.message}`);
  }
  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
  return pub.publicUrl;
}

export async function deleteStorageByPublicUrls(
  supabase: SupabaseClient,
  urls: Array<string | null | undefined>,
): Promise<void> {
  const grouped: Record<string, string[]> = {};
  for (const u of urls) {
    if (!u) continue;
    const m = u.match(/\/storage\/v1\/object\/public\/(refs|videos)\/(.+)$/);
    if (!m) continue;
    const bucket = m[1];
    const objectPath = decodeURIComponent(m[2].split('?')[0]);
    grouped[bucket] = grouped[bucket] ?? [];
    grouped[bucket].push(objectPath);
  }
  for (const [bucket, paths] of Object.entries(grouped)) {
    if (paths.length > 0) {
      await supabase.storage.from(bucket).remove(paths);
    }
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
