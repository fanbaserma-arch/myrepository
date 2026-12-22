import { useCallback, useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {
  createStudioClient,
  loadSupabaseConfig,
  SupabaseConfig,
} from '@/lib/supabase';
import {
  CharacterRow,
  EpisodeRow,
  LocationRow,
  SeriesRow,
  ShotRow,
  WorkerRunRow,
} from '@/lib/types';
import LoginScreen from '@/components/LoginScreen';
import CharactersTab from '@/components/CharactersTab';
import LocationsTab from '@/components/LocationsTab';
import SeriesTab from '@/components/SeriesTab';
import EpisodesTab from '@/components/EpisodesTab';
import {
  Clapperboard,
  Film,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  Sun,
  Tv,
  Users,
} from 'lucide-react';

type TabId = 'personages' | 'locaties' | 'serie' | 'afleveringen';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Users }> = [
  { id: 'personages', label: 'Personages', icon: Users },
  { id: 'locaties', label: 'Locaties', icon: MapPin },
  { id: 'serie', label: 'Serie', icon: Tv },
  { id: 'afleveringen', label: 'Afleveringen', icon: Film },
];

export default function App() {
  const [config, setConfig] = useState<SupabaseConfig>(loadSupabaseConfig);
  const supabase = useMemo(() => createStudioClient(config), [config]);

  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState<TabId>('personages');
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('seriestudio_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [characters, setCharacters] = useState<CharacterRow[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [series, setSeries] = useState<SeriesRow | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeRow[]>([]);
  const [shotsByEpisode, setShotsByEpisode] = useState<Record<string, ShotRow[]>>({});
  const [workerRuns, setWorkerRuns] = useState<WorkerRunRow[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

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

  const refreshAll = useCallback(async () => {
    if (!supabase || !session?.user) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [charsRes, locsRes, serRes, epsRes, shotsRes, runsRes] = await Promise.all([
        supabase.from('characters').select('*').order('created_at', { ascending: true }),
        supabase.from('locations').select('*').order('created_at', { ascending: true }),
        supabase.from('series').select('*').order('created_at', { ascending: true }).limit(1),
        supabase.from('episodes').select('*').order('episode_number', { ascending: true }),
        supabase.from('shots').select('*').order('sort_order', { ascending: true }),
        supabase.from('worker_runs').select('*').order('started_at', { ascending: false }).limit(10),
      ]);

      const firstErr =
        charsRes.error ||
        locsRes.error ||
        serRes.error ||
        epsRes.error ||
        shotsRes.error ||
        runsRes.error;
      if (firstErr) {
        throw new Error(firstErr.message);
      }

      setCharacters((charsRes.data as CharacterRow[]) ?? []);
      setLocations((locsRes.data as LocationRow[]) ?? []);
      setSeries(((serRes.data as SeriesRow[]) ?? [])[0] ?? null);
      setEpisodes((epsRes.data as EpisodeRow[]) ?? []);

      const grouped: Record<string, ShotRow[]> = {};
      for (const sh of (shotsRes.data as ShotRow[]) ?? []) {
        grouped[sh.episode_id] = grouped[sh.episode_id] ?? [];
        grouped[sh.episode_id].push(sh);
      }
      setShotsByEpisode(grouped);
      setWorkerRuns((runsRes.data as WorkerRunRow[]) ?? []);
    } catch (e) {
      setDataError(e instanceof Error ? e.message : 'Kon studio-gegevens niet laden.');
    }
    setLoadingData(false);
  }, [supabase, session?.user]);

  useEffect(() => {
    if (session?.user) {
      refreshAll();
    }
  }, [session?.user, refreshAll]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        Laden…
      </div>
    );
  }

  if (!supabase || !session?.user) {
    return (
      <LoginScreen
        config={config}
        supabase={supabase}
        onConfigSave={setConfig}
      />
    );
  }

  const userId = session.user.id;
  const testEpisode = episodes.find((e) => e.is_test) ?? null;
  const testShots = testEpisode ? shotsByEpisode[testEpisode.id] ?? [] : [];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto h-full px-4 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setTab('personages')}
            className="flex items-center gap-2 font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <Clapperboard className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <span>AI-seriestudio</span>
          </button>

          <nav aria-label="Hoofdnavigatie" className="hidden md:flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`min-h-[40px] text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={refreshAll}
              disabled={loadingData}
              aria-label="Ververs gegevens"
              className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? 'Lichte weergave' : 'Donkere weergave'}
              className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              className="min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Uitloggen</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-24 md:pb-12 space-y-6">
        {dataError && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200">
            Databasefout: {dataError}
          </div>
        )}

        {tab === 'personages' && (
          <CharactersTab
            supabase={supabase}
            userId={userId}
            characters={characters}
            onRefresh={refreshAll}
          />
        )}
        {tab === 'locaties' && (
          <LocationsTab
            supabase={supabase}
            userId={userId}
            locations={locations}
            onRefresh={refreshAll}
          />
        )}
        {tab === 'serie' && (
          <SeriesTab
            supabase={supabase}
            userId={userId}
            characters={characters}
            locations={locations}
            series={series}
            testEpisode={testEpisode}
            testShots={testShots}
            workerRuns={workerRuns}
            onRefresh={refreshAll}
            onOpenEpisodes={() => setTab('afleveringen')}
          />
        )}
        {tab === 'afleveringen' && (
          <EpisodesTab
            supabase={supabase}
            episodes={episodes}
            shotsByEpisode={shotsByEpisode}
            onRefresh={refreshAll}
          />
        )}
      </main>

      {/* Mobiele onderbalk binnen duimbereik (< 15% van schermhoogte) */}
      <nav
        aria-label="Mobiele navigatie"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                  active
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
