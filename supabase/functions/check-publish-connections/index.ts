// Supabase Edge Function: check-publish-connections
// Controleert veilig server-side of YouTube- en Instagram-secrets geldig zijn,
// zonder ooit tokens of sleutels terug te sturen naar de browser.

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

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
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
      return jsonResponse({ error: 'Supabase-omgeving niet geconfigureerd.' }, 500);
    }

    const userId = await verifyUserId(
      supabaseUrl,
      anonKey,
      req.headers.get('Authorization') ?? '',
    );
    if (!userId) {
      return jsonResponse({ error: 'Niet ingelogd of sessie verlopen.' }, 401);
    }

    let youtubeConnected = false;
    let youtubeChannelTitle: string | null = null;
    const ytClientId = (Deno.env.get('YOUTUBE_CLIENT_ID') ?? '').trim();
    const ytClientSecret = (Deno.env.get('YOUTUBE_CLIENT_SECRET') ?? '').trim();
    const ytRefreshToken = (Deno.env.get('YOUTUBE_REFRESH_TOKEN') ?? '').trim();

    if (ytClientId && ytClientSecret && ytRefreshToken) {
      try {
        const tokRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: ytClientId,
            client_secret: ytClientSecret,
            refresh_token: ytRefreshToken,
            grant_type: 'refresh_token',
          }).toString(),
        });
        if (tokRes.ok) {
          const tokData = (await tokRes.json()) as { access_token?: string };
          if (tokData.access_token) {
            const chRes = await fetch(
              'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
              { headers: { Authorization: `Bearer ${tokData.access_token}` } },
            );
            if (chRes.ok) {
              const chData = (await chRes.json()) as {
                items?: Array<{ snippet?: { title?: string } }>;
              };
              youtubeConnected = true;
              youtubeChannelTitle = chData.items?.[0]?.snippet?.title ?? null;
            }
          }
        }
      } catch {
        youtubeConnected = false;
      }
    }

    let instagramConnected = false;
    let instagramUsername: string | null = null;
    const igUserId = (Deno.env.get('INSTAGRAM_USER_ID') ?? '').trim();
    const igToken = (Deno.env.get('INSTAGRAM_ACCESS_TOKEN') ?? '').trim();
    const igVersion = (Deno.env.get('INSTAGRAM_GRAPH_VERSION') ?? 'v21.0').trim();

    if (igUserId && igToken) {
      try {
        const igUrl = new URL(`https://graph.facebook.com/${igVersion}/${encodeURIComponent(igUserId)}`);
        igUrl.searchParams.set('fields', 'id,username');
        igUrl.searchParams.set('access_token', igToken);
        const igRes = await fetch(igUrl.toString());
        if (igRes.ok) {
          const igData = (await igRes.json()) as { id?: string; username?: string };
          if (igData.id) {
            instagramConnected = true;
            instagramUsername = igData.username ?? null;
          }
        }
      } catch {
        instagramConnected = false;
      }
    }

    return jsonResponse({
      ok: true,
      youtubeConnected,
      youtubeChannelTitle,
      instagramConnected,
      instagramUsername,
    });
  } catch {
    return jsonResponse({ error: 'Kon verbindingsstatus niet controleren.' }, 500);
  }
});
