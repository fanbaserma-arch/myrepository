import { YoutubeShortMetric } from './viralEngine';

export const YOUTUBE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
] as const;

export const OAUTH_PLAYGROUND_REDIRECT_URI = 'https://developers.google.com/oauthplayground';

export interface ManualShortInput {
  videoId?: string;
  title: string;
  durationSec: string | number;
  views: string | number;
  engagedViews?: string | number;
  avgViewPercentage?: string | number;
  studioViewedPct?: string | number;
  likes?: string | number;
  comments?: string | number;
  publishedAt?: string;
}

function parseLocaleNumber(raw: string | number | undefined | null): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  let cleaned = raw.trim().replace(/%/g, '').replace(/\s+/g, '');
  if (!cleaned || cleaned === '—' || cleaned === '-') return undefined;

  // Distinguish Dutch "1.234,5" vs English "1,234.5" vs "64,2" vs "1,200"
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = cleaned.split('.');
    // "1.234" or "12.345" looks like a thousands separator when exactly 3 digits follow
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

export function parseDurationToSec(raw: string | number | undefined | null): number {
  if (raw === undefined || raw === null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  const s = raw.trim();
  if (!s) return 0;

  if (s.includes(':')) {
    const parts = s.split(':').map((p) => Number(p.trim()));
    if (parts.every((p) => Number.isFinite(p) && p >= 0)) {
      if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
      if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
    }
  }
  const n = parseLocaleNumber(s);
  return n !== undefined && n > 0 ? Math.round(n) : 0;
}

function makeManualId(title: string, durationSec: number): string {
  const slug = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `manual_${slug || 'short'}_${durationSec || 0}`;
}

export function buildManualShortMetric(input: ManualShortInput): {
  metric: YoutubeShortMetric | null;
  error: string | null;
} {
  const title = input.title.trim();
  if (!title) return { metric: null, error: 'Vul een videotitel in.' };

  const durationSec = parseDurationToSec(input.durationSec);
  const views = parseLocaleNumber(input.views);
  if (views === undefined || views < 0) {
    return { metric: null, error: 'Vul een geldig aantal weergaven (views) in.' };
  }

  const engagedViews = parseLocaleNumber(input.engagedViews);
  const avgViewPercentage = parseLocaleNumber(input.avgViewPercentage);
  const studioViewedPct = parseLocaleNumber(input.studioViewedPct);
  const likes = parseLocaleNumber(input.likes) ?? 0;
  const comments = parseLocaleNumber(input.comments) ?? 0;

  if (studioViewedPct !== undefined && (studioViewedPct < 0 || studioViewedPct > 100)) {
    return { metric: null, error: 'Bekeken vs. geswiped moet tussen 0 en 100% liggen.' };
  }

  const videoId = (input.videoId?.trim() || makeManualId(title, durationSec)).slice(0, 64);

  return {
    metric: {
      videoId,
      title,
      publishedAt: input.publishedAt?.trim() || new Date().toISOString(),
      durationSec,
      views: Math.round(views),
      engagedViews: engagedViews !== undefined && engagedViews >= 0 ? Math.round(engagedViews) : undefined,
      likes: Math.max(0, Math.round(likes)),
      comments: Math.max(0, Math.round(comments)),
      avgViewPercentage:
        avgViewPercentage !== undefined && avgViewPercentage >= 0 ? Number(avgViewPercentage.toFixed(1)) : undefined,
      studioViewedPct:
        studioViewedPct !== undefined ? Number(studioViewedPct.toFixed(1)) : undefined,
      avgViewDurationSec:
        durationSec > 0 && avgViewPercentage !== undefined && avgViewPercentage >= 0
          ? Number(((durationSec * avgViewPercentage) / 100).toFixed(1))
          : undefined,
    },
    error: null,
  };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function findColumn(headers: string[], patterns: RegExp[]): number {
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => pat.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

export function parseYouTubeStudioCsv(text: string): YoutubeShortMetric[] {
  const cleanText = text.replace(/^\uFEFF/, '').trim();
  if (!cleanText) return [];
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const semicolonCount = (headerLine.match(/;/g) ?? []).length;
  const commaCount = (headerLine.match(/,/g) ?? []).length;
  const tabCount = (headerLine.match(/\t/g) ?? []).length;
  const delimiter = tabCount > semicolonCount && tabCount > commaCount ? '\t' : semicolonCount > commaCount ? ';' : ',';

  const headers = splitCsvLine(headerLine, delimiter).map((h) => h.toLowerCase().trim());

  const idIdx = findColumn(headers, [/^content$/, /^video[\s_-]*id$/, /^inhoud$/]);
  const titleIdx = findColumn(headers, [/video\s*title/, /videotitel/, /^title$/, /^titel$/]);
  const pubIdx = findColumn(headers, [/publish\s*time/, /publicatietijd/, /gepubliceerd/, /^date$/, /^datum$/]);
  const durIdx = findColumn(headers, [/^duration$/, /^duur$/, /videoduur/, /length/]);
  const viewsIdx = findColumn(headers, [/^views$/, /^weergaven$/]);
  const engagedIdx = findColumn(headers, [/engaged\s*views/, /betrokken\s*weergaven/]);
  const likesIdx = findColumn(headers, [/^likes$/, /vind-ik-leuks/]);
  const commentsIdx = findColumn(headers, [/^comments$/, /^reacties$/]);
  const sharesIdx = findColumn(headers, [/^shares$/, /^gedeeld$/]);
  const avgDurIdx = findColumn(headers, [/average\s*view\s*duration/, /gemiddelde\s*weergaveduur/]);
  const avgPctIdx = findColumn(headers, [/average\s*percentage\s*viewed/, /gemiddeld\s*bekeken\s*percentage/, /^apv/]);
  const subsIdx = findColumn(headers, [/^subscribers$/, /^abonnees$/, /subscribers\s*gained/]);
  const viewedPctIdx = findColumn(headers, [/stayed\s*to\s*watch/, /^viewed\s*\(%\)$/, /bekeken\s*vs/, /blijven\s*kijken/]);

  if (titleIdx < 0 && idIdx < 0) return [];
  if (viewsIdx < 0 && engagedIdx < 0) return [];

  const results: YoutubeShortMetric[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const rawId = idIdx >= 0 ? cols[idIdx] ?? '' : '';
    const rawTitle = titleIdx >= 0 ? cols[titleIdx] ?? '' : rawId;
    const lowId = rawId.toLowerCase();
    const lowTitle = rawTitle.toLowerCase();
    if (!rawTitle.trim() && !rawId.trim()) continue;
    if (lowId === 'total' || lowId === 'totaal' || lowTitle === 'total' || lowTitle === 'totaal') continue;

    const views = viewsIdx >= 0 ? parseLocaleNumber(cols[viewsIdx]) ?? 0 : 0;
    const engagedViews = engagedIdx >= 0 ? parseLocaleNumber(cols[engagedIdx]) : undefined;
    const durationSec = durIdx >= 0 ? parseDurationToSec(cols[durIdx]) : 0;
    const avgViewDurationSec = avgDurIdx >= 0 ? parseDurationToSec(cols[avgDurIdx]) || undefined : undefined;
    const avgViewPercentage = avgPctIdx >= 0 ? parseLocaleNumber(cols[avgPctIdx]) : undefined;
    const likes = likesIdx >= 0 ? Math.max(0, Math.round(parseLocaleNumber(cols[likesIdx]) ?? 0)) : 0;
    const comments = commentsIdx >= 0 ? Math.max(0, Math.round(parseLocaleNumber(cols[commentsIdx]) ?? 0)) : 0;
    const shares = sharesIdx >= 0 ? parseLocaleNumber(cols[sharesIdx]) : undefined;
    const subscribersGained = subsIdx >= 0 ? parseLocaleNumber(cols[subsIdx]) : undefined;
    const studioViewedPct = viewedPctIdx >= 0 ? parseLocaleNumber(cols[viewedPctIdx]) : undefined;
    const publishedRaw = pubIdx >= 0 ? cols[pubIdx]?.trim() : '';

    const videoId = (rawId && !rawId.includes(' ') ? rawId : makeManualId(rawTitle, durationSec)).slice(0, 64);

    results.push({
      videoId,
      title: rawTitle.trim() || videoId,
      publishedAt: publishedRaw || new Date().toISOString(),
      durationSec,
      views: Math.max(0, Math.round(views)),
      engagedViews: engagedViews !== undefined && engagedViews >= 0 ? Math.round(engagedViews) : undefined,
      likes,
      comments,
      shares: shares !== undefined && shares >= 0 ? Math.round(shares) : undefined,
      avgViewDurationSec,
      avgViewPercentage: avgViewPercentage !== undefined && avgViewPercentage >= 0 ? Number(avgViewPercentage.toFixed(1)) : undefined,
      subscribersGained: subscribersGained !== undefined ? Math.round(subscribersGained) : undefined,
      studioViewedPct:
        studioViewedPct !== undefined && studioViewedPct >= 0 && studioViewedPct <= 100
          ? Number(studioViewedPct.toFixed(1))
          : undefined,
    });
  }

  return results;
}

export function mergeYoutubeMetrics(
  existing: YoutubeShortMetric[],
  incoming: YoutubeShortMetric[],
): YoutubeShortMetric[] {
  const map = new Map<string, YoutubeShortMetric>();
  for (const item of existing) {
    map.set(item.videoId, item);
  }
  for (const next of incoming) {
    const prev = map.get(next.videoId);
    if (!prev) {
      map.set(next.videoId, next);
    } else {
      map.set(next.videoId, {
        ...prev,
        ...next,
        engagedViews: next.engagedViews ?? prev.engagedViews,
        shares: next.shares ?? prev.shares,
        subscribersLost: next.subscribersLost ?? prev.subscribersLost,
        avgViewDurationSec: next.avgViewDurationSec ?? prev.avgViewDurationSec,
        avgViewPercentage: next.avgViewPercentage ?? prev.avgViewPercentage,
        subscribersGained: next.subscribersGained ?? prev.subscribersGained,
        studioViewedPct: next.studioViewedPct ?? prev.studioViewedPct,
        hookType: next.hookType ?? prev.hookType,
        retentionCurve: next.retentionCurve ?? prev.retentionCurve,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.engagedViews ?? b.views) - (a.engagedViews ?? a.views));
}
