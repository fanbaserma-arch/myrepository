// Supabase Edge Function: youtube-analysis
// Haalt direct YouTube Data + YouTube Studio Analytics (incl. APV en retentiecurves) op
// en slaat deze per ingelogde gebruiker op in `youtube_analytics_snapshots`.

declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface AnalyticsRow {
  views: number;
  engaged_views?: number;
  shares?: number;
  subscribers_lost?: number;
  avg_view_duration_sec?: number;
  avg_view_percentage?: number;
  subscribers_gained: number;
}

interface RetentionPoint {
  ratio: number;
  audienceWatchRatio: number;
  relativeRetentionPerformance: number;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

function parseIsoDurationSec(iso: string): number {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

async function verifyUserId(
  supabaseUrl: string,
  anonOrServiceKey: string,
  authHeader: string,
): Promise<string | null> {
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const r = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: anonOrServiceKey,
      Authorization: authHeader,
    },
  });
  if (!r.ok) return null;
  const user = (await r.json()) as { id?: string };
  return typeof user.id === 'string' && user.id ? user.id : null;
}

async function refreshYoutubeToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Promise<string> {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!r.ok) {
    const txt = await r.text();
    throw new Error(`YouTube OAuth-token vernieuwen mislukt (${r.status}): ${txt.slice(0, 180)}`);
  }
  const data = (await r.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error('YouTube gaf geen geldige access_token terug.');
  }
  return data.access_token;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Gebruik POST.' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || serviceKey;

    if (!supabaseUrl || !serviceKey) {
      return jsonResponse({ error: 'Supabase-omgeving niet geconfigureerd in Edge Function.' }, 500);
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const userId = await verifyUserId(supabaseUrl, anonKey, authHeader);
    if (!userId) {
      return jsonResponse({ error: 'Niet ingelogd of sessie verlopen. Log opnieuw in.' }, 401);
    }

    const ytClientId = (Deno.env.get('YOUTUBE_CLIENT_ID') ?? '').trim();
    const ytClientSecret = (Deno.env.get('YOUTUBE_CLIENT_SECRET') ?? '').trim();
    const ytRefreshToken = (Deno.env.get('YOUTUBE_REFRESH_TOKEN') ?? '').trim();

    if (!ytClientId || !ytClientSecret || !ytRefreshToken) {
      return jsonResponse(
        {
          error:
            'YouTube secrets (YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN) ontbreken nog in Supabase → Edge Functions → Secrets.',
        },
        400,
      );
    }

    const ytToken = await refreshYoutubeToken(ytClientId, ytClientSecret, ytRefreshToken);
    const ytHeaders = { Authorization: `Bearer ${ytToken}` };

    const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
    chUrl.searchParams.set('part', 'contentDetails,snippet,statistics');
    chUrl.searchParams.set('mine', 'true');
    const chRes = await fetch(chUrl, { headers: ytHeaders });
    if (!chRes.ok) {
      throw new Error(`YouTube kanaal ophalen mislukt (${chRes.status}).`);
    }
    const chData = (await chRes.json()) as {
      items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
    };
    const uploadsId = chData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) {
      return jsonResponse({
        ok: true,
        fetchedAt: new Date().toISOString(),
        count: 0,
        apvCount: 0,
        curveCount: 0,
        rows: [],
      });
    }

    const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
    plUrl.searchParams.set('part', 'contentDetails');
    plUrl.searchParams.set('playlistId', uploadsId);
    plUrl.searchParams.set('maxResults', '50');
    const plRes = await fetch(plUrl, { headers: ytHeaders });
    if (!plRes.ok) {
      throw new Error(`YouTube uploads-lijst ophalen mislukt (${plRes.status}).`);
    }
    const plData = (await plRes.json()) as {
      items?: Array<{ contentDetails?: { videoId?: string } }>;
    };
    const videoIds = (plData.items ?? [])
      .map((i) => i.contentDetails?.videoId ?? '')
      .filter(Boolean);

    if (videoIds.length === 0) {
      return jsonResponse({
        ok: true,
        fetchedAt: new Date().toISOString(),
        count: 0,
        apvCount: 0,
        curveCount: 0,
        rows: [],
      });
    }

    const vUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    vUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
    vUrl.searchParams.set('id', videoIds.slice(0, 50).join(','));
    const vRes = await fetch(vUrl, { headers: ytHeaders });
    if (!vRes.ok) {
      throw new Error(`YouTube videogegevens ophalen mislukt (${vRes.status}).`);
    }
    const vData = (await vRes.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; publishedAt?: string };
        contentDetails?: { duration?: string };
        statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
      }>;
    };
    const rawVideos = vData.items ?? [];

    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - 365 * 86400_000);
    const startStr = startDate.toISOString().slice(0, 10);
    const endStr = endDate.toISOString().slice(0, 10);

    const apvMap = new Map<string, AnalyticsRow>();
    let analyticsWarning: string | null = null;

    // Stap 1: Kanaalbreed top-200 rapport (verplicht: sort + maxResults bij dimensions=video)
    const baseAnUrl = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
    baseAnUrl.searchParams.set('ids', 'channel==MINE');
    baseAnUrl.searchParams.set('startDate', startStr);
    baseAnUrl.searchParams.set('endDate', endStr);
    baseAnUrl.searchParams.set(
      'metrics',
      'views,averageViewDuration,averageViewPercentage,subscribersGained',
    );
    baseAnUrl.searchParams.set('dimensions', 'video');
    baseAnUrl.searchParams.set('sort', '-views');
    baseAnUrl.searchParams.set('maxResults', '200');

    const baseAnRes = await fetch(baseAnUrl, { headers: ytHeaders });
    if (baseAnRes.ok) {
      const anJson = (await baseAnRes.json()) as { rows?: Array<Array<string | number>> };
      for (const row of anJson.rows ?? []) {
        if (row.length >= 5) {
          apvMap.set(String(row[0]), {
            views: Number(row[1] || 0),
            avg_view_duration_sec: Number(row[2] || 0),
            avg_view_percentage: Number(row[3] || 0),
            subscribers_gained: Number(row[4] || 0),
          });
        }
      }
    } else {
      const errTxt = await baseAnRes.text();
      let detail = errTxt.slice(0, 200);
      try {
        const errJson = JSON.parse(errTxt) as { error?: { message?: string; status?: string } };
        if (errJson?.error?.message) {
          detail = errJson.error.message;
        }
      } catch {
        /* platte tekst behouden */
      }
      analyticsWarning = `YouTube Analytics HTTP ${baseAnRes.status}: ${detail}`;
    }

    // Stap 2: Aanvullende Shorts-metrics (engagedViews, shares, subscribersLost) los ophalen zodat basis-APV nooit faalt
    if (apvMap.size > 0 || !analyticsWarning) {
      const extUrl = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
      extUrl.searchParams.set('ids', 'channel==MINE');
      extUrl.searchParams.set('startDate', startStr);
      extUrl.searchParams.set('endDate', endStr);
      extUrl.searchParams.set('metrics', 'engagedViews,shares,subscribersLost');
      extUrl.searchParams.set('dimensions', 'video');
      extUrl.searchParams.set('sort', '-engagedViews');
      extUrl.searchParams.set('maxResults', '200');
      const extRes = await fetch(extUrl, { headers: ytHeaders });
      if (extRes.ok) {
        const extJson = (await extRes.json()) as { rows?: Array<Array<string | number>> };
        for (const row of extJson.rows ?? []) {
          if (row.length >= 4) {
            const vid = String(row[0]);
            const existing = apvMap.get(vid);
            if (existing) {
              existing.engaged_views = Number(row[1] || 0);
              existing.shares = Number(row[2] || 0);
              existing.subscribers_lost = Number(row[3] || 0);
            }
          }
        }
      }
    }

    // Stap 3: Fallback per video (zonder dimensions=video) voor Shorts die buiten top 200 vielen
    const shortsRaw = rawVideos.filter((v) => {
      const dur = parseIsoDurationSec(v.contentDetails?.duration ?? '');
      return dur > 0 && dur <= 180;
    });

    if (!analyticsWarning) {
      const missingShorts = shortsRaw.filter((v) => !apvMap.has(v.id)).slice(0, 20);
      await Promise.all(
        missingShorts.map(async (v) => {
          try {
            const oneUrl = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
            oneUrl.searchParams.set('ids', 'channel==MINE');
            oneUrl.searchParams.set('startDate', startStr);
            oneUrl.searchParams.set('endDate', endStr);
            oneUrl.searchParams.set(
              'metrics',
              'views,averageViewDuration,averageViewPercentage,subscribersGained',
            );
            oneUrl.searchParams.set('filters', `video==${v.id}`);
            const oneRes = await fetch(oneUrl, { headers: ytHeaders });
            if (!oneRes.ok) return;
            const oneJson = (await oneRes.json()) as { rows?: Array<Array<string | number>> };
            const row = oneJson.rows?.[0];
            if (row && row.length >= 4) {
              apvMap.set(v.id, {
                views: Number(row[0] || 0),
                avg_view_duration_sec: Number(row[1] || 0),
                avg_view_percentage: Number(row[2] || 0),
                subscribers_gained: Number(row[3] || 0),
              });
            }
          } catch {
            /* optionele fallback */
          }
        }),
      );
    }

    const topForCurves = [...shortsRaw]
      .sort((a, b) => Number(b.statistics?.viewCount || 0) - Number(a.statistics?.viewCount || 0))
      .slice(0, 15);

    const retentionMap = new Map<string, RetentionPoint[]>();
    await Promise.all(
      topForCurves.map(async (v) => {
        try {
          const rcUrl = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
          rcUrl.searchParams.set('ids', 'channel==MINE');
          rcUrl.searchParams.set('startDate', startStr);
          rcUrl.searchParams.set('endDate', endStr);
          rcUrl.searchParams.set('metrics', 'audienceWatchRatio,relativeRetentionPerformance');
          rcUrl.searchParams.set('dimensions', 'elapsedVideoTimeRatio');
          rcUrl.searchParams.set('filters', `video==${v.id}`);
          const rcRes = await fetch(rcUrl, { headers: ytHeaders });
          if (!rcRes.ok) return;
          const rcJson = (await rcRes.json()) as { rows?: Array<Array<string | number>> };
          const pts: RetentionPoint[] = [];
          for (const row of rcJson.rows ?? []) {
            if (row.length >= 3) {
              pts.push({
                ratio: Math.round(Number(row[0] || 0) * 1000) / 1000,
                audienceWatchRatio: Math.round(Number(row[1] || 0) * 1000) / 1000,
                relativeRetentionPerformance: Math.round(Number(row[2] || 0) * 1000) / 1000,
              });
            }
          }
          if (pts.length > 0) retentionMap.set(v.id, pts);
        } catch {
          /* retentiecurve optioneel */
        }
      }),
    );

    const nowIso = new Date().toISOString();
    const fullRows = shortsRaw.map((v) => {
      const durSec = parseIsoDurationSec(v.contentDetails?.duration ?? '');
      const an = apvMap.get(v.id);
      const st = v.statistics ?? {};
      return {
        user_id: userId,
        video_id: v.id,
        title: v.snippet?.title ?? '',
        published_at: v.snippet?.publishedAt ?? nowIso,
        duration_sec: durSec,
        views: Math.round(an?.views ?? Number(st.viewCount || 0)),
        engaged_views: an?.engaged_views !== undefined ? Math.round(an.engaged_views) : null,
        shares: an?.shares !== undefined ? Math.round(an.shares) : null,
        subscribers_lost: an?.subscribers_lost !== undefined ? Math.round(an.subscribers_lost) : null,
        likes: Number(st.likeCount || 0),
        comments: Number(st.commentCount || 0),
        avg_view_duration_sec: an?.avg_view_duration_sec ?? null,
        avg_view_percentage: an?.avg_view_percentage ?? null,
        subscribers_gained: Math.round(an?.subscribers_gained ?? 0),
        retention_curve: retentionMap.get(v.id) ?? null,
        fetched_at: nowIso,
      };
    });

    if (fullRows.length > 0) {
      const sbHeaders = {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      };
      const upRes = await fetch(
        `${supabaseUrl}/rest/v1/youtube_analytics_snapshots?on_conflict=user_id,video_id`,
        {
          method: 'POST',
          headers: sbHeaders,
          body: JSON.stringify(fullRows),
        },
      );
      if (upRes.status === 400) {
        const coreRows = fullRows.map((r) => ({
          user_id: r.user_id,
          video_id: r.video_id,
          title: r.title,
          published_at: r.published_at,
          duration_sec: r.duration_sec,
          views: r.views,
          likes: r.likes,
          comments: r.comments,
          avg_view_duration_sec: r.avg_view_duration_sec,
          avg_view_percentage: r.avg_view_percentage,
          subscribers_gained: r.subscribers_gained,
          fetched_at: r.fetched_at,
        }));
        const fbUp = await fetch(
          `${supabaseUrl}/rest/v1/youtube_analytics_snapshots?on_conflict=user_id,video_id`,
          {
            method: 'POST',
            headers: sbHeaders,
            body: JSON.stringify(coreRows),
          },
        );
        if (!fbUp.ok) {
          throw new Error(`Opslaan in youtube_analytics_snapshots mislukt (${fbUp.status}).`);
        }
      } else if (!upRes.ok) {
        throw new Error(`Opslaan in youtube_analytics_snapshots mislukt (${upRes.status}).`);
      }
    }

    await fetch(`${supabaseUrl}/rest/v1/autopilot_settings?user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        last_analysis_at: nowIso,
        analysis_requested_at: null,
      }),
    }).catch(() => undefined);

    const apvCount = fullRows.filter((r) => typeof r.avg_view_percentage === 'number').length;
    const curveCount = fullRows.filter((r) => Array.isArray(r.retention_curve) && r.retention_curve.length >= 2).length;

    return jsonResponse({
      ok: true,
      fetchedAt: nowIso,
      count: fullRows.length,
      apvCount,
      curveCount,
      analyticsWarning,
      rows: fullRows,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Onbekende fout bij YouTube-analyse.';
    return jsonResponse({ error: msg }, 500);
  }
});
