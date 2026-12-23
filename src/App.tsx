import { useCallback, useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { createStudioClient, loadSupabaseConfig, SupabaseConfig } from '@/lib/supabase';
import { formatBytesNl, formatDateTimeNl } from '@/lib/storage';
import {
  EXPLAINER_VIDEOS_SETUP_SQL,
  isMissingTableError,
  loadAllLocalVideos,
  loadLocalVideos,
  removeLocalVideoFromAllStores,
  upsertLocalVideo,
} from '@/lib/localVideos';
import { buildSceneTimeline, sanitizeBeats, splitScriptToBeats } from '@/scene/timeline';
import { ExplainerVideoRow, videoStatusLabel } from '@/scene/types';
import { ViralShortDraft } from '@/scene/viralEngine';
import AutopilotDashboard from '@/components/AutopilotDashboard';
import LoginScreen from '@/components/LoginScreen';
import VideoEditor from '@/components/VideoEditor';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  Database,
  FileDown,
  Film,
  Folder,
  FolderOpen,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Send,
  Sun,
  Terminal,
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
  const [localOnlyIds, setLocalOnlyIds] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | 'new' | 'autopilot' | 'setup' | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataWarning, setDataWarning] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showColabHelp, setShowColabHelp] = useState(false);
  const [copiedColab, setCopiedColab] = useState(false);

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
      const locals = loadLocalVideos('local_guest');
      setVideos(locals);
      setLocalOnlyIds(new Set(locals.map((r) => r.id)));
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
      const locals = loadAllLocalVideos(session.user.id);
      setLocalOnlyIds(new Set(locals.map((r) => r.id)));
      if (isMissingTableError(error.message)) {
        // Geen databasefout tonen: schakel automatisch naar lokale opslag zodat scripts & live voorbeeld direct werken
        setDbMode('local_missing_table');
        setVideos(locals);
      } else {
        // Tijdelijk verbindingsprobleem: toon opgeslagen lokale concepten zonder harde crash
        setDataWarning(`Cloud-synchronisatie tijdelijk onbereikbaar (${error.message}). Lokale concepten blijven beschikbaar.`);
        setVideos(locals);
      }
    } else {
      setDbMode('cloud');
      const cloudRows = (data as ExplainerVideoRow[]) ?? [];
      const cloudIds = new Set(cloudRows.map((r) => r.id));
      const unsyncedLocal = loadAllLocalVideos(session.user.id).filter((r) => !cloudIds.has(r.id));
      setLocalOnlyIds(new Set(unsyncedLocal.map((r) => r.id)));
      setVideos([...cloudRows, ...unsyncedLocal]);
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
    }, 8000);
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

  const colabCellSnippet = useMemo(() => {
    const sbUrl = config.url || 'PLAK_HIER_JE_SUPABASE_URL';
    return `import os, shutil, subprocess, sys, time

os.environ["DEBIAN_FRONTEND"] = "noninteractive"
os.environ["PYTHONUNBUFFERED"] = "1"
os.environ["SUPABASE_URL"] = "${sbUrl}"
os.environ["SUPABASE_SERVICE_KEY"] = "PLAK_HIER_JE_SERVICE_ROLE_KEY"

def run_step(titel, cmd):
    print(f"\\n>>> {titel}", flush=True)
    p = subprocess.Popen(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    tail = []
    for line in p.stdout:
        tail.append(line)
        if len(tail) > 40:
            tail.pop(0)
    rc = p.wait()
    if rc != 0:
        print("".join(tail), flush=True)
        raise RuntimeError(f"Stap mislukt ({rc}): {titel}")

# Stop eventuele oude worker-processen netjes vóór herstart
subprocess.run("pkill -f 'worker/worker.py' || true", shell=True)
os.chdir("/content")
run_step("[1/4] Nieuwste code ophalen van GitHub...", "rm -rf /content/studio && git clone --depth 1 https://github.com/fanbaserma-arch/myrepository.git /content/studio")
os.chdir("/content/studio")

if shutil.which("ffmpeg") and os.path.exists("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
    print("\\n>>> [2/4] FFmpeg & lettertype staan al klaar.", flush=True)
else:
    run_step("[2/4] FFmpeg en lettertype installeren...", "apt-get update -qq && apt-get install -y -qq ffmpeg fonts-dejavu-core")

pkg_check = subprocess.run([sys.executable, "-c", "import requests, edge_tts, faster_whisper, av, PIL, numpy"], capture_output=True)
if pkg_check.returncode == 0:
    print("\\n>>> [3/4] Python-pakketten staan al klaar.", flush=True)
else:
    run_step("[3/4] Python-pakketten installeren (10-15 sec)...", 'pip install -q -r worker/requirements.txt "av<19"')

print("\\n>>> [4/4] Google Colab worker is gestart (snelle Python-renderer, zonder Chrome)!", flush=True)
p = subprocess.Popen([sys.executable, "-u", "worker/worker.py", "--loop"], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
try:
    for line in p.stdout:
        print(f"[{time.strftime('%H:%M:%S')}] {line}", end="", flush=True)
    rc = p.wait()
    if rc != 0:
        raise RuntimeError(f"Worker gestopt met foutcode {rc}")
finally:
    if p.poll() is None:
        p.terminate()`;
  }, [config.url]);

  async function handleCopyColabSnippet() {
    try {
      await navigator.clipboard.writeText(colabCellSnippet);
      setCopiedColab(true);
      window.setTimeout(() => setCopiedColab(false), 2500);
    } catch {
      setShowColabHelp(true);
    }
  }

  function handleExportColabJsonForVideo(v: ExplainerVideoRow, e: React.MouseEvent) {
    e.stopPropagation();
    setActionError(null);
    let workingBeats = Array.isArray(v.beats) && v.beats.length > 0 ? v.beats : [];
    if (workingBeats.length === 0 && v.script?.trim()) {
      workingBeats = splitScriptToBeats(v.script);
    }
    const cleanBeats = sanitizeBeats(workingBeats);
    if (cleanBeats.length === 0 || cleanBeats.some((b) => !b.say.trim())) {
      setActionError(`Concept '${v.title || 'Naamloze video'}' heeft nog geen geldig script om te exporteren.`);
      return;
    }
    const payload = {
      title: v.title || 'Naamloze video',
      script: v.script || '',
      format: v.format === '16:9' ? '16:9' : '9:16',
      target_seconds: v.target_seconds || 60,
      tempo: v.tempo || 'normaal',
      voice: v.voice || 'nl-NL-FennaNeural',
      music_path: v.music_path ?? 'auto:auto',
      beats: cleanBeats,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const safeName = (v.title || 'uitlegvideo').replace(/[^a-z0-9_-]/gi, '_');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}_colab.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setActionMessage(`Projectbestand '${safeName}_colab.json' gedownload.`);
  }

  async function handleQueueVideoFromList(v: ExplainerVideoRow, e: React.MouseEvent) {
    e.stopPropagation();
    setActionError(null);
    setActionMessage(null);
    if (!supabase || !session?.user || localOnly || dbMode === 'local_missing_table') {
      setActionError(
        'De cloud-wachtrij vereist een actieve Supabase-verbinding met de tabel explainer_videos. Klik op "Opnieuw checken" of gebruik "Colab JSON".',
      );
      return;
    }

    let workingBeats = Array.isArray(v.beats) && v.beats.length > 0 ? v.beats : [];
    if (workingBeats.length === 0 && v.script?.trim()) {
      workingBeats = splitScriptToBeats(v.script);
    }
    const cleanBeats = sanitizeBeats(workingBeats);
    if (cleanBeats.length === 0 || cleanBeats.some((b) => !b.say.trim())) {
      setActionError(`‘${v.title || 'Naamloze video'}’ mist een uitgesproken tekst per beat. Open het concept om dit te controleren.`);
      return;
    }

    const tempo = v.tempo === 'rustig' || v.tempo === 'snel' ? v.tempo : 'normaal';
    const computedTimeline = buildSceneTimeline(cleanBeats, tempo);
    const resolvedTarget = Math.min(720, Math.max(15, Math.max(v.target_seconds || 60, Math.ceil(computedTimeline.totalSeconds + 0.5))));

    try {
      setLoading(true);
      const baseFields = {
        user_id: session.user.id,
        title: v.title || 'Nieuwe uitlegvideo',
        script: v.script || cleanBeats.map((b) => b.say).join(' '),
        format: v.format === '16:9' ? '16:9' : '9:16',
        target_seconds: resolvedTarget,
        tempo,
        voice: v.voice || 'nl-NL-FennaNeural',
        music_path: v.music_path ?? 'auto:auto',
        beats: cleanBeats,
        status: 'queued' as const,
        last_completed_step: 'queued' as const,
        error_message: null,
        beat_durations: [],
        voiceover_path: null,
        voiceover_duration: null,
        whisper_words: [],
        render_progress: {},
        rendered_video_path: null,
        final_video_path: null,
        file_size_bytes: null,
      };

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.id);
      let savedInCloud = false;

      if (isUuid && !localOnlyIds.has(v.id)) {
        const { data: upData, error: upErr } = await supabase
          .from('explainer_videos')
          .update(baseFields)
          .eq('id', v.id)
          .select('id')
          .maybeSingle();
        if (upErr) throw new Error(upErr.message);
        savedInCloud = Boolean(upData?.id);
      }

      if (!savedInCloud) {
        const { error: insErr } = await supabase
          .from('explainer_videos')
          .insert({
            ...baseFields,
            ...(isUuid ? { id: v.id } : {}),
          });
        if (insErr) throw new Error(insErr.message);
      }

      removeLocalVideoFromAllStores(session.user.id, v.id);
      await refreshVideos();
      setActionMessage(`‘${v.title || 'Naamloze video'}’ staat in de wachtrij. De Google Colab-worker pakt deze automatisch op.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'In wachtrij zetten mislukt.');
    }
    setLoading(false);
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

          <nav aria-label="Hoofdnavigatie" className="flex items-center gap-4 sm:gap-6 overflow-x-auto">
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
            <button
              type="button"
              onClick={() => setSelectedId('autopilot')}
              className={`min-h-[40px] text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                selectedId === 'autopilot'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Autopilot
            </button>
            <button
              type="button"
              onClick={() => setSelectedId('setup')}
              className={`min-h-[40px] text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                selectedId === 'setup'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {selectedId === 'setup' ? (
                <FolderOpen className="h-4 w-4 shrink-0" />
              ) : (
                <Folder className="h-4 w-4 shrink-0" />
              )}
              <span>Setup</span>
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

        {actionMessage && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span>{actionMessage}</span>
            <button
              type="button"
              onClick={() => setActionMessage(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Sluit
            </button>
          </div>
        )}

        {actionError && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Sluit
            </button>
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
                const isUnsyncedLocal = localOnlyIds.has(v.id);
                const isQueuedOrBusy = ['queued', 'voicing', 'rendering', 'checking'].includes(v.status);
                return (
                  <div
                    key={v.id}
                    onClick={() => setSelectedId(v.id)}
                    className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex flex-wrap items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {v.title || 'Naamloze video'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-medium ${st.tone}`}>{st.text}</span>
                        {isUnsyncedLocal && !localOnly && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400 font-medium">Lokaal concept</span>
                          </>
                        )}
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

                    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={(e) => handleExportColabJsonForVideo(v, e)}
                        title="Exporteer projectbestand (.json) voor Google Colab"
                        className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        <span>Colab JSON</span>
                      </button>

                      {!localOnly && dbMode !== 'local_missing_table' && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={(e) => handleQueueVideoFromList(v, e)}
                          title={isQueuedOrBusy ? 'Zet opnieuw bovenaan in de wachtrij' : 'Zet in de wachtrij voor Google Colab'}
                          className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>{isQueuedOrBusy ? 'Herstart wachtrij' : 'Zet in wachtrij'}</span>
                        </button>
                      )}

                      <ChevronRight className="h-4 w-4 text-slate-400 ml-1" />
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : selectedId === 'setup' ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FolderOpen className="h-5 w-5 text-slate-700 dark:text-[#F4E34A]" />
                Setup
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Alle eenmalige koppelingen op één plek, zodat je video-overzicht overzichtelijk blijft.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-slate-500 shrink-0" />
                    Google Colab-koppeling
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Kopieer Cel 1, vul jouw Supabase <code className="font-mono text-xs">service_role</code> key in en laat het tabblad open staan. Zodra je een video in de wachtrij zet, pakt Colab hem automatisch op.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyColabSnippet}
                    className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedColab ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedColab ? 'Colab-code gekopieerd' : 'Kopieer Colab Cel 1'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowColabHelp((s) => !s)}
                    className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium"
                  >
                    {showColabHelp ? 'Verberg code' : 'Bekijk code'}
                  </button>
                </div>
              </div>

              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-400">
                <li>Klik op <strong>Kopieer Colab Cel 1</strong> en plak de code in de eerste cel van Google Colab.</li>
                <li>Vervang <code className="font-mono">PLAK_HIER_JE_SERVICE_ROLE_KEY</code> door je Supabase <code className="font-mono">service_role</code> key{config.url ? ' (je Supabase URL staat al ingevuld)' : ' en vul je Supabase URL in'}.</li>
                <li>Start de cel en laat Colab open staan; na een GitHub-update herstart je Cel 1 één keer.</li>
              </ol>

              {showColabHelp && (
                <pre className="rounded-xl bg-slate-950 text-slate-100 p-4 text-[11px] overflow-x-auto max-h-80 font-mono">
                  {colabCellSnippet}
                </pre>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Database className="h-4 w-4 text-slate-500 shrink-0" />
                    Supabase-database
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {localOnly
                      ? 'Je werkt momenteel lokaal. Log in met Supabase om de cloud-wachtrij met Colab te koppelen.'
                      : 'Verbonden met jouw Supabase-project. Hieronder kun je zo nodig opnieuw het SQL-setup script kopiëren.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedSql ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSql ? 'SQL gekopieerd' : 'Kopieer SQL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSql((s) => !s)}
                    className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium"
                  >
                    {showSql ? 'Verberg SQL' : 'Bekijk SQL'}
                  </button>
                </div>
              </div>
              {config.url && (
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  URL: {config.url}
                </p>
              )}
              {showSql && (
                <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-56 font-mono">
                  {EXPLAINER_VIDEOS_SETUP_SQL}
                </pre>
              )}
            </div>
          </div>
        ) : selectedId === 'autopilot' ? (
          <AutopilotDashboard
            supabase={localGuestMode ? null : supabase}
            userId={activeOwnerId}
            localOnly={localOnly}
            videos={videos}
            onRefreshVideos={refreshVideos}
            onOpenEditor={(id) => setSelectedId(id)}
            onCreateShortFromDraft={async (draft: ViralShortDraft) => {
              const targetSec = Math.max(18, Math.min(58, Math.ceil(draft.audit.estimatedSeconds + 1)));
              if (!localOnly && supabase && session?.user && dbMode === 'cloud') {
                const { data: created, error: insErr } = await supabase
                  .from('explainer_videos')
                  .insert({
                    user_id: session.user.id,
                    title: draft.title,
                    script: draft.script,
                    format: draft.format,
                    target_seconds: targetSec,
                    tempo: draft.tempo,
                    voice: draft.voice,
                    music_path: draft.musicPath,
                    beats: draft.beats,
                    status: 'draft',
                    last_completed_step: 'draft',
                  })
                  .select('id')
                  .single();
                if (insErr) throw new Error(insErr.message);
                await refreshVideos();
                setSelectedId(created.id);
              } else {
                const row = upsertLocalVideo({
                  userId: activeOwnerId,
                  title: draft.title,
                  script: draft.script,
                  format: draft.format,
                  targetSeconds: targetSec,
                  tempo: draft.tempo,
                  voice: draft.voice,
                  musicPath: draft.musicPath,
                  beats: draft.beats,
                });
                await refreshVideos();
                setSelectedId(row.id);
              }
            }}
          />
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
