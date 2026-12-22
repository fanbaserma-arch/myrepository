import { useCallback, useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { createStudioClient, loadSupabaseConfig, SupabaseConfig } from '@/lib/supabase';
import { formatBytesNl, formatDateTimeNl } from '@/lib/storage';
import {
  EXPLAINER_VIDEOS_SETUP_SQL,
  isMissingTableError,
  loadLocalVideos,
} from '@/lib/localVideos';
import { ExplainerVideoRow, videoStatusLabel } from '@/scene/types';
import LoginScreen from '@/components/LoginScreen';
import VideoEditor from '@/components/VideoEditor';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  Database,
  Film,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Sun,
} from 'lucide-react';

export default function App() {
  const [config, setConfig] = useState<SupabaseConfig>(loadSupabaseConfig);
  const supabase = useMemo(() => createStudioClient(config), [config]);

  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [localGuestMode, setLocalGuestMode] = useState(false);
  const [dbMode, setDbMode] = useState<'cloud' | 'local_missing_table'>('cloud');
  const [copiedSql, setCopiedSql] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('seriestudio_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [videos, setVideos] = useState<ExplainerVideoRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | 'new' | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataWarning, setDataWarning] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('seriestudio_theme', dark ? 'dark' : 'light');
    } catch {
      /* opslag niet beschikbaar */
    }
  }, [dark]);

  useEffect(() => {
    if (!supabase) {
      setSession(null);
      setAuthReady(true);
      return;
    }
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session ?? null);
        setAuthReady(true);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) setSession(nextSession ?? null);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const activeOwnerId = session?.user?.id ?? 'local_guest';
  const localOnly = localGuestMode || !supabase || !session?.user || dbMode === 'local_missing_table';

  const refreshVideos = useCallback(async () => {
    if (localGuestMode || !supabase || !session?.user) {
      setVideos(loadLocalVideos('local_guest'));
      setDataWarning(null);
      return;
    }
    setLoading(true);
    setDataWarning(null);
    const { data, error } = await supabase
      .from('explainer_videos')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error.message)) {
        // Geen databasefout tonen: schakel automatisch naar lokale opslag zodat scripts & live voorbeeld direct werken
        setDbMode('local_missing_table');
        setVideos(loadLocalVideos(session.user.id));
      } else {
        // Tijdelijk verbindingsprobleem: toon opgeslagen lokale concepten zonder harde crash
        setDataWarning(`Cloud-synchronisatie tijdelijk onbereikbaar (${error.message}). Lokale concepten blijven beschikbaar.`);
        setVideos(loadLocalVideos(session.user.id));
      }
    } else {
      setDbMode('cloud');
      setVideos((data as ExplainerVideoRow[]) ?? []);
    }
    setLoading(false);
  }, [localGuestMode, supabase, session?.user]);

  useEffect(() => {
    if (session?.user || localGuestMode) {
      refreshVideos();
    }
  }, [session?.user, localGuestMode, refreshVideos]);

  const hasActiveQueue = useMemo(
    () => !localOnly && videos.some((v) => ['queued', 'voicing', 'rendering', 'checking'].includes(v.status)),
    [localOnly, videos],
  );

  useEffect(() => {
    if (!session?.user || localOnly || !hasActiveQueue) return;
    const id = window.setInterval(() => {
      refreshVideos();
    }, 15000);
    return () => window.clearInterval(id);
  }, [session?.user, localOnly, hasActiveQueue, refreshVideos]);

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(EXPLAINER_VIDEOS_SETUP_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setShowSql(true);
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        Laden…
      </div>
    );
  }

  if (!localGuestMode && (!supabase || !session?.user)) {
    return (
      <LoginScreen
        config={config}
        supabase={supabase}
        onConfigSave={setConfig}
        onEnterLocalPreview={() => {
          setLocalGuestMode(true);
          setSelectedId(null);
        }}
      />
    );
  }

  const activeVideo =
    selectedId && selectedId !== 'new'
      ? videos.find((v) => v.id === selectedId) ?? null
      : null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto h-full px-4 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="flex items-center gap-2 font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <Clapperboard className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
            <span>AI-seriestudio</span>
          </button>

          <nav aria-label="Hoofdnavigatie" className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className={`min-h-[40px] text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                selectedId === null
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Video’s
            </button>
            <button
              type="button"
              onClick={() => setSelectedId('new')}
              className={`min-h-[40px] text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                selectedId === 'new'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Nieuwe video
            </button>
          </nav>

          <button
            type="button"
            onClick={() => {
              if (localGuestMode) {
                setLocalGuestMode(false);
                setSelectedId(null);
              } else if (supabase) {
                supabase.auth.signOut();
              }
            }}
            className="min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{localGuestMode ? 'Inloggen' : 'Uitloggen'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {selectedId !== null ? (
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" />
              Terug naar video’s
            </button>
          ) : (
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Uitlegvideo’s</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Schrijf of upload een script, laat het systeem poses en muziek kiezen en bekijk direct het voorbeeld.
              </p>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshVideos}
              disabled={loading}
              aria-label="Ververs lijst"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? 'Lichte weergave' : 'Donkere weergave'}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {selectedId === null && (
              <button
                type="button"
                onClick={() => setSelectedId('new')}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 text-sm font-semibold px-4 py-2 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Nieuwe video
              </button>
            )}
          </div>
        </div>

        {dbMode === 'local_missing_table' && !localGuestMode && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <p className="text-sm font-semibold text-amber-950 dark:text-amber-200 flex items-center gap-2">
                  <Database className="h-4 w-4 shrink-0" />
                  Lokale voorbeeldmodus actief (Supabase-tabel ontbreekt nog)
                </p>
                <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
                  Voor het schrijven van scripts en het live voorbeeld heb je geen database nodig. Alleen als je een echte MP4 wilt laten renderen door de GitHub-worker, plak je éénmalig onderstaande SQL in Supabase → SQL Editor.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="min-h-[40px] rounded-xl bg-amber-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-xs font-semibold px-3.5 py-2 inline-flex items-center gap-1.5"
                >
                  {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedSql ? 'SQL gekopieerd' : 'Kopieer SQL'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSql((s) => !s)}
                  className="min-h-[40px] rounded-xl border border-amber-300 dark:border-amber-800 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  {showSql ? 'Verberg SQL' : 'Bekijk SQL'}
                </button>
                <button
                  type="button"
                  onClick={refreshVideos}
                  className="min-h-[40px] rounded-xl border border-amber-300 dark:border-amber-800 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  Opnieuw checken
                </button>
              </div>
            </div>
            {showSql && (
              <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-56 font-mono">
                {EXPLAINER_VIDEOS_SETUP_SQL}
              </pre>
            )}
          </div>
        )}

        {localGuestMode && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              Je werkt lokaal in je browser (zonder database). Scripts, poses en live voorbeeld werken volledig; voor MP4-export door de worker log je in met Supabase.
            </span>
          </div>
        )}

        {dataWarning && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
            {dataWarning}
          </div>
        )}

        {selectedId === null ? (
          videos.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <Film className="h-8 w-8 mx-auto text-slate-400" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Nog geen uitlegvideo’s. Start met een nieuw script en laat het systeem zelf de animaties, lengte en muziek kiezen.
              </p>
              <button
                type="button"
                onClick={() => setSelectedId('new')}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-sm font-semibold px-4 py-2 inline-flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                Eerste video maken
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {videos.map((v) => {
                const st = videoStatusLabel(v.status);
                const beatCount = Array.isArray(v.beats) ? v.beats.length : 0;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedId(v.id)}
                    className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {v.title || 'Naamloze video'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-medium ${st.tone}`}>{st.text}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{v.format}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{v.target_seconds}s</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{beatCount} beats</span>
                        {v.file_size_bytes && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatBytesNl(v.file_size_bytes)}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTimeNl(v.updated_at)}</span>
                      </div>
                      {v.status === 'failed' && v.error_message && (
                        <p className="text-xs text-red-600 dark:text-red-400 truncate">
                          {v.error_message}
                        </p>
                      )}
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <VideoEditor
            supabase={localGuestMode ? null : supabase}
            userId={activeOwnerId}
            localOnly={localOnly}
            video={activeVideo}
            onSaved={async (id) => {
              await refreshVideos();
              setSelectedId(id);
            }}
            onDeleted={async () => {
              await refreshVideos();
              setSelectedId(null);
            }}
          />
        )}
      </main>
    </div>
  );
}
