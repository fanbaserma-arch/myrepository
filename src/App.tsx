import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { createStudioClient, loadSupabaseConfig, SupabaseConfig } from '@/lib/supabase';
import {
  EXPLAINER_VIDEOS_SETUP_SQL,
  isMissingTableError,
  loadAllLocalVideos,
  loadLocalVideos,
  removeLocalVideoFromAllStores,
  upsertLocalVideo,
} from '@/lib/localVideos';
import { deletePrivateVideoFiles } from '@/lib/storage';
import { isUploadedMusicPath } from '@/scene/music';
import { buildSceneTimeline, sanitizeBeats, splitScriptToBeats } from '@/scene/timeline';
import { runPreExportQualityGate } from '@/scene/exportQualityGate';
import { ExplainerVideoRow, RenderProgress } from '@/scene/types';
import { buildUnspokenStandardPackage } from '@/scene/unspokenStandard';
import {
  buildViewLookup,
  filterAndSortVideos,
  getVideoDurationSec,
  splitVideosAndDrafts,
  VideoFormatFilter,
  VideoSortMode,
  YoutubeViewSnapshot,
} from '@/scene/videoList';
import { HookType, RetentionCurvePoint, ViralShortDraft, YoutubeShortMetric } from '@/scene/viralEngine';
import { mergeYoutubeMetrics } from '@/scene/youtubeCsvImport';
import {
  OAUTH_PLAYGROUND_REDIRECT_URI,
  YOUTUBE_OAUTH_SCOPES,
} from '@/scene/youtubeCsvImport';
import youtubeAnalysisEdgeCode from '../supabase/functions/youtube-analysis/index.ts?raw';
import checkPublishEdgeCode from '../supabase/functions/check-publish-connections/index.ts?raw';
import AutopilotDashboard from '@/components/AutopilotDashboard';
import ChannelPicker, { ChannelId } from '@/components/ChannelPicker';
import LoginScreen from '@/components/LoginScreen';
import PostVideoTab from '@/components/PostVideoTab';
import UntoldReignView from '@/components/UntoldReignView';
import VideoEditor from '@/components/VideoEditor';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Copy,
  Database,
  FileText,
  Film,
  Folder,
  FolderOpen,
  Instagram,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Rocket,
  Send,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';

function readLocalYtMetrics(userId: string): YoutubeShortMetric[] {
  try {
    const raw = localStorage.getItem(`seriestudio_yt_snapshots_${userId || 'local'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as YoutubeShortMetric[]) : [];
  } catch {
    return [];
  }
}

function mapSupabaseSnapshotRows(rows: Record<string, unknown>[]): YoutubeShortMetric[] {
  return rows.map((r) => {
    const ht = r.hook_type;
    const hookType: HookType | undefined =
      ht === 'claim_contrast' || ht === 'question_curiosity' || ht === 'story_situation'
        ? ht
        : undefined;
    return {
      videoId: String(r.video_id ?? ''),
      title: String(r.title ?? ''),
      publishedAt: String(r.published_at ?? ''),
      durationSec: Number(r.duration_sec ?? 0),
      views: Number(r.views ?? 0),
      engagedViews: r.engaged_views != null ? Number(r.engaged_views) : undefined,
      likes: Number(r.likes ?? 0),
      comments: Number(r.comments ?? 0),
      shares: r.shares != null ? Number(r.shares) : undefined,
      subscribersLost: r.subscribers_lost != null ? Number(r.subscribers_lost) : undefined,
      studioViewedPct: r.studio_viewed_pct != null ? Number(r.studio_viewed_pct) : undefined,
      hookType,
      retentionCurve: Array.isArray(r.retention_curve)
        ? (r.retention_curve as RetentionCurvePoint[])
        : undefined,
      avgViewDurationSec:
        r.avg_view_duration_sec != null ? Number(r.avg_view_duration_sec) : undefined,
      avgViewPercentage:
        r.avg_view_percentage != null ? Number(r.avg_view_percentage) : undefined,
      subscribersGained:
        r.subscribers_gained != null ? Number(r.subscribers_gained) : undefined,
    };
  });
}

export default function App() {
  const [selectedChannel, setSelectedChannel] = useState<ChannelId | null>(null);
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
  const [ytMetrics, setYtMetrics] = useState<YoutubeShortMetric[]>([]);
  const [localOnlyIds, setLocalOnlyIds] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | 'new' | 'concepts' | 'autopilot' | 'post' | 'setup' | null>(null);
  const [sortMode, setSortMode] = useState<VideoSortMode>('recent');
  const [formatFilter, setFormatFilter] = useState<VideoFormatFilter>('all');
  const [loading, setLoading] = useState(false);
  const [deletingVideoId, setDeletingVideoId] = useState<string | null>(null);
  const [dataWarning, setDataWarning] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showColabHelp, setShowColabHelp] = useState(false);
  const [copiedColab, setCopiedColab] = useState(false);
  const [copiedEdgeCode, setCopiedEdgeCode] = useState(false);
  const [showEdgeCode, setShowEdgeCode] = useState(false);
  const [copiedCheckEdgeCode, setCopiedCheckEdgeCode] = useState(false);
  const [showCheckEdgeCode, setShowCheckEdgeCode] = useState(false);
  const [copiedScopes, setCopiedScopes] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const navMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setNavMenuOpen(false);
  }, [selectedId]);

  useEffect(() => {
    if (!navMenuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) {
        setNavMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setNavMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [navMenuOpen]);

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
    const timeoutId = window.setTimeout(() => {
      if (mounted) setAuthReady(true);
    }, 5000);
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          setSession(data.session ?? null);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (mounted) {
          setSession(null);
          setAuthReady(true);
        }
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) setSession(nextSession ?? null);
    });
    return () => {
      mounted = false;
      window.clearTimeout(timeoutId);
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const activeOwnerId = session?.user?.id ?? 'local_guest';
  const localOnly = localGuestMode || !supabase || !session?.user || dbMode === 'local_missing_table';

  const refreshVideos = useCallback(async () => {
    const localSnaps = readLocalYtMetrics(activeOwnerId);
    if (localGuestMode || !supabase || !session?.user) {
      const locals = loadLocalVideos('local_guest');
      setVideos(locals);
      setYtMetrics(localSnaps);
      setLocalOnlyIds(new Set(locals.map((r) => r.id)));
      setDataWarning(null);
      return;
    }
    setLoading(true);
    setDataWarning(null);
    try {
      const [vidRes, snapRes] = await Promise.all([
        supabase
          .from('explainer_videos')
          .select('*')
          .order('updated_at', { ascending: false }),
        supabase
          .from('youtube_analytics_snapshots')
          .select('*')
          .eq('user_id', session.user.id)
          .order('views', { ascending: false })
          .limit(200),
      ]);

      if (snapRes.error || !Array.isArray(snapRes.data)) {
        setYtMetrics(localSnaps);
      } else {
        const mapped = mapSupabaseSnapshotRows(snapRes.data as Record<string, unknown>[]);
        setYtMetrics(mergeYoutubeMetrics(localSnaps, mapped));
      }

      if (vidRes.error) {
        const locals = loadAllLocalVideos(session.user.id);
        setLocalOnlyIds(new Set(locals.map((r) => r.id)));
        if (isMissingTableError(vidRes.error.message)) {
          // Geen databasefout tonen: schakel automatisch naar lokale opslag zodat scripts & live voorbeeld direct werken
          setDbMode('local_missing_table');
          setVideos(locals);
        } else {
          // Tijdelijk verbindingsprobleem: toon opgeslagen lokale concepten zonder harde crash
          setDataWarning(`Cloud-synchronisatie tijdelijk onbereikbaar (${vidRes.error.message}). Lokale concepten blijven beschikbaar.`);
          setVideos(locals);
        }
      } else {
        setDbMode('cloud');
        const cloudRows = (vidRes.data as ExplainerVideoRow[]) ?? [];
        const cloudIds = new Set(cloudRows.map((r) => r.id));
        const unsyncedLocal = loadAllLocalVideos(session.user.id).filter((r) => !cloudIds.has(r.id));
        setLocalOnlyIds(new Set(unsyncedLocal.map((r) => r.id)));
        setVideos([...cloudRows, ...unsyncedLocal]);
      }
    } catch (err) {
      const locals = loadAllLocalVideos(session.user.id);
      setLocalOnlyIds(new Set(locals.map((r) => r.id)));
      setVideos(locals);
      setYtMetrics(localSnaps);
      setDataWarning(
        `Cloud-synchronisatie mislukt (${err instanceof Error ? err.message : 'netwerkfout'}). Lokale concepten blijven beschikbaar.`,
      );
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, localGuestMode, supabase, session?.user]);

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

# Gemini API Key ophalen uit Colab Secrets (sleutel-icoon links) of handmatig invullen
try:
    from google.colab import userdata
    _gkey = userdata.get("GEMINI_API_KEY") or userdata.get("GOOGLE_API_KEY")
    if _gkey:
        os.environ["GEMINI_API_KEY"] = str(_gkey).strip()
        print(">>> GEMINI_API_KEY succesvol geladen uit Colab Secrets.", flush=True)
except Exception:
    pass

if not os.environ.get("GEMINI_API_KEY"):
    os.environ["GEMINI_API_KEY"] = "PLAK_HIER_JE_GEMINI_API_KEY"

def run_step(titel, cmd):
    print(f"\\n>>> {titel}", flush=True)
    p = subprocess.Popen(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=dict(os.environ))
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

pkg_check = subprocess.run([sys.executable, "-c", "import requests, av, PIL, numpy"], capture_output=True, env=dict(os.environ))
if pkg_check.returncode == 0:
    print("\\n>>> [3/4] Python-pakketten staan al klaar.", flush=True)
else:
    run_step("[3/4] Python-pakketten installeren (10-15 sec)...", 'pip install -q -r worker/requirements.txt "av<19"')

print("\\n>>> [4/4] Google Colab worker is gestart (snelle Python-renderer, zonder Chrome)!", flush=True)
p = subprocess.Popen([sys.executable, "-u", "worker/worker.py", "--loop"], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=dict(os.environ))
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

  async function handleCopyText(text: string, setter: (v: boolean) => void) {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      window.setTimeout(() => setter(false), 2200);
    } catch {
      setActionError('Kopiëren mislukt. Selecteer en kopieer de tekst handmatig.');
    }
  }

  async function handleQueueVideoFromList(v: ExplainerVideoRow, e: React.MouseEvent) {
    e.stopPropagation();
    setActionError(null);
    setActionMessage(null);
    if (!supabase || !session?.user || localOnly) {
      setActionError(
        'De cloud-wachtrij vereist een actieve Supabase-verbinding met de tabel explainer_videos. Klik op "Opnieuw checken".',
      );
      return;
    }

    let workingBeats = Array.isArray(v.beats) && v.beats.length > 0 ? v.beats : [];
    const fmt = v.format === '16:9' ? '16:9' : '9:16';
    if (workingBeats.length === 0 && v.script?.trim()) {
      workingBeats = splitScriptToBeats(v.script, { format: fmt });
    }
    const cleanBeats = sanitizeBeats(workingBeats).filter(
      (b) => Boolean(b?.sectionCard) || String(b?.say ?? '').trim().length > 0,
    );
    if (!cleanBeats.some((b) => String(b?.say ?? '').trim().length > 0)) {
      setActionError(`‘${v.title || 'Naamloze video'}’ heeft nog geen scripttekst om in te spreken.`);
      return;
    }

    const gateReport = runPreExportQualityGate({
      script: v.script || cleanBeats.map((b) => b?.say ?? '').join(' '),
      beats: cleanBeats,
      whisperWords: Array.isArray(v.whisper_words) ? v.whisper_words : [],
      format: v.format === '16:9' ? '16:9' : '9:16',
    });
    const gateNote = gateReport.blocked
      ? ` (let op: ${gateReport.passedCount}/4 checks OK)`
      : '';

    const tempo = v.tempo === 'rustig' || v.tempo === 'snel' ? v.tempo : 'normaal';
    const computedTimeline = buildSceneTimeline(cleanBeats, tempo);
    const resolvedTarget = Math.min(720, Math.max(15, Math.max(v.target_seconds || 60, Math.ceil(computedTimeline.totalSeconds + 0.5))));

    try {
      setLoading(true);
      const baseFields = {
        user_id: session.user.id,
        title: v.title || 'Nieuwe uitlegvideo',
        script: v.script || cleanBeats.map((b) => b?.say ?? '').join(' '),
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
      setActionMessage(`‘${v.title || 'Naamloze video'}’ staat in de wachtrij${gateNote}. De Google Colab-worker pakt deze automatisch op.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'In wachtrij zetten mislukt.');
    }
    setLoading(false);
  }

  async function handleDeleteVideoFromList(v: ExplainerVideoRow, e: React.MouseEvent) {
    e.stopPropagation();
    setActionError(null);
    setActionMessage(null);
    setDeletingVideoId(v.id);
    try {
      const isCloudRow =
        Boolean(supabase && session?.user) && !localOnly && !localOnlyIds.has(v.id);

      if (isCloudRow && supabase) {
        const chunkPaths = (v.render_progress?.chunks || []).map((c) => c.path);
        await deletePrivateVideoFiles(supabase, [
          v.final_video_path,
          v.rendered_video_path,
          v.voiceover_path,
          isUploadedMusicPath(v.music_path) ? v.music_path : null,
          ...chunkPaths,
        ]);
        const { error: delErr } = await supabase
          .from('explainer_videos')
          .delete()
          .eq('id', v.id);
        if (delErr) throw new Error(delErr.message);
      }

      removeLocalVideoFromAllStores(activeOwnerId, v.id);
      if (selectedId === v.id) {
        setSelectedId(null);
      }
      await refreshVideos();
      setActionMessage(`‘${v.title || 'Naamloze video'}’ is verwijderd.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Video verwijderen mislukt.');
    } finally {
      setDeletingVideoId(null);
    }
  }

  const { publishedOrActive, drafts } = useMemo(() => splitVideosAndDrafts(videos), [videos]);
  const ytSnapshots: YoutubeViewSnapshot[] = useMemo(
    () =>
      ytMetrics.map((m) => ({
        videoId: m.videoId,
        video_id: m.videoId,
        title: m.title,
        views: m.views,
      })),
    [ytMetrics],
  );
  const viewLookup = useMemo(() => buildViewLookup(ytSnapshots), [ytSnapshots]);
  const visibleVideos = useMemo(
    () =>
      filterAndSortVideos(publishedOrActive, {
        format: formatFilter,
        sort: sortMode,
        viewLookup,
      }),
    [publishedOrActive, formatFilter, sortMode, viewLookup],
  );

  const activeVideo =
    selectedId &&
    selectedId !== 'new' &&
    selectedId !== 'concepts' &&
    selectedId !== 'autopilot' &&
    selectedId !== 'post' &&
    selectedId !== 'setup'
      ? videos.find((v) => v.id === selectedId) ?? null
      : null;

  if (selectedChannel === null) {
    return (
      <ChannelPicker
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        onSelectChannel={setSelectedChannel}
      />
    );
  }

  if (selectedChannel === 'Untold_Reign') {
    return (
      <UntoldReignView
        dark={dark}
        supabase={supabase}
        session={session}
        supabaseUrl={config.url}
        onToggleDark={() => setDark((d) => !d)}
        onBackToChannels={() => setSelectedChannel(null)}
      />
    );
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

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedChannel(null)}
              aria-label="Terug naar kanalen"
              title="Terug naar kanalen"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="flex items-center gap-2 font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
            >
              <Clapperboard className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
              <span>AI-seriestudio</span>
            </button>

            <div className="relative shrink-0" ref={navMenuRef}>
              {(() => {
                const navOptions: Array<{
                  id: string | null;
                  label: string;
                  hint: string;
                  icon: typeof Film;
                }> = [
                  { id: null, label: 'Video’s', hint: 'Overzicht & renderstatus', icon: Film },
                  { id: 'concepts', label: 'Concepten', hint: 'Opgeslagen scripts & drafts', icon: FileText },
                  { id: 'new', label: 'Nieuwe video', hint: 'Script schrijven of virale Short', icon: Plus },
                  { id: 'autopilot', label: 'Autopilot', hint: 'Analyse, genereren & plannen', icon: Rocket },
                  { id: 'post', label: 'Video posten', hint: 'Uploaden & publiceren', icon: Send },
                  { id: 'setup', label: 'Setup', hint: 'Koppelingen & instellingen', icon: Folder },
                ];
                const activeNav = navOptions.find((opt) => opt.id === selectedId);
                const triggerLabel = activeNav?.label ?? 'Menu';

                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setNavMenuOpen((open) => !open)}
                      aria-haspopup="menu"
                      aria-expanded={navMenuOpen}
                      aria-label="Navigatiemap openen"
                      data-testid="nav-folder-button"
                      className={`min-h-[38px] rounded-xl border px-3 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                        navMenuOpen
                          ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {navMenuOpen ? (
                        <FolderOpen className="h-4 w-4 shrink-0" />
                      ) : (
                        <Folder className="h-4 w-4 shrink-0" />
                      )}
                      <span>{triggerLabel}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform ${navMenuOpen ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {navMenuOpen && (
                      <nav
                        aria-label="Hoofdnavigatie"
                        role="menu"
                        className="fixed left-4 right-4 top-[60px] sm:absolute sm:left-0 sm:right-auto sm:top-[calc(100%+8px)] sm:w-64 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-50"
                      >
                        {navOptions.map((opt) => {
                          const isActive = selectedId === opt.id;
                          const Icon = isActive && opt.id === 'setup' ? FolderOpen : opt.icon;
                          return (
                            <button
                              key={opt.id ?? 'videos'}
                              type="button"
                              role="menuitem"
                              aria-current={isActive ? 'page' : undefined}
                              onClick={() => {
                                setSelectedId(opt.id);
                                setNavMenuOpen(false);
                              }}
                              className={`w-full px-3 py-2.5 flex items-center gap-3 text-left transition-colors ${
                                isActive
                                  ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                                  : 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              <Icon className={`h-4 w-4 shrink-0 ${isActive ? '' : 'text-slate-500 dark:text-slate-400'}`} />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold leading-tight">{opt.label}</span>
                                <span
                                  className={`block text-[11px] leading-tight mt-0.5 ${
                                    isActive ? 'text-white/80 dark:text-[#07080c]/75' : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {opt.hint}
                                </span>
                              </span>
                              {isActive && <Check className="h-4 w-4 shrink-0" />}
                            </button>
                          );
                        })}
                      </nav>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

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
            className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 sm:px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{localGuestMode ? 'Inloggen' : 'Uitloggen'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {selectedId === null ? (
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Video’s</h1>
          ) : selectedId === 'concepts' ? (
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Concepten</h1>
          ) : (
            <button
              type="button"
              onClick={() => setSelectedId(activeVideo?.status === 'draft' ? 'concepts' : null)}
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" />
              {activeVideo?.status === 'draft' ? 'Terug naar concepten' : 'Terug naar video’s'}
            </button>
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
            {(selectedId === null || selectedId === 'concepts') && (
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <span>Sortering</span>
                <select
                  aria-label="Sortering"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as VideoSortMode)}
                  className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-medium text-slate-900 dark:text-white"
                >
                  <option value="recent">Recent</option>
                  <option value="viral">Meest viraal (views uit YT Studio)</option>
                </select>
              </label>

              <div role="group" aria-label="Formaat filter" className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1">
                {(['all', '9:16', '16:9'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormatFilter(fmt)}
                    className={`min-h-[30px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                      formatFilter === fmt
                        ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {fmt === 'all' ? 'Alle' : fmt}
                  </button>
                ))}
              </div>
            </div>

            {visibleVideos.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <Film className="h-8 w-8 mx-auto text-slate-400" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {publishedOrActive.length === 0
                    ? 'Nog geen video’s. Concepten vind je onder het tabblad Concepten.'
                    : 'Geen video’s voor dit formaat.'}
                </p>
                {publishedOrActive.length === 0 && drafts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedId('concepts')}
                    className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Bekijk concepten
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 sm:gap-4 px-4 sm:px-5 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60">
                  <span>Titel</span>
                  <span className="text-right">Lengte</span>
                  <span className="text-right">Actie</span>
                </div>
                {visibleVideos.map((v) => (
                  <div
                    key={v.id}
                    className="w-full grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(v.id)}
                      className="min-w-0 text-left text-sm font-semibold text-slate-900 dark:text-white truncate hover:underline"
                    >
                      {v.title || 'Naamloze video'}
                    </button>
                    <span className="text-sm font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {getVideoDurationSec(v)}s
                    </span>
                    <button
                      type="button"
                      disabled={deletingVideoId === v.id}
                      onClick={(e) => handleDeleteVideoFromList(v, e)}
                      aria-label={`Verwijder video ${v.title || 'Naamloze video'}`}
                      className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{deletingVideoId === v.id ? 'Verwijderen…' : 'Verwijder video'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : selectedId === 'concepts' ? (
          drafts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <FileText className="h-8 w-8 mx-auto text-slate-400" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Nog geen concepten. Start met een nieuw script om een concept op te slaan.
              </p>
              <button
                type="button"
                onClick={() => setSelectedId('new')}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-sm font-semibold px-4 py-2 inline-flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                Nieuw concept
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {drafts.map((v) => (
                <div
                  key={v.id}
                  onClick={() => setSelectedId(v.id)}
                  className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex flex-wrap items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {v.title || 'Naamloze video'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {v.format} · {getVideoDurationSec(v)}s
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {!localOnly && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={(e) => handleQueueVideoFromList(v, e)}
                        className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Zet in wachtrij</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={deletingVideoId === v.id}
                      onClick={(e) => handleDeleteVideoFromList(v, e)}
                      aria-label={`Verwijder video ${v.title || 'Naamloze video'}`}
                      className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-2.5 sm:px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{deletingVideoId === v.id ? 'Verwijderen…' : 'Verwijder video'}</span>
                    </button>

                    <ChevronRight className="h-4 w-4 text-slate-400 ml-1" />
                  </div>
                </div>
              ))}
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
                <li>Plak je <code className="font-mono">GEMINI_API_KEY</code> bij <code className="font-mono">PLAK_HIER_JE_GEMINI_API_KEY</code> (of zet bij Colab Secrets het schuifje <strong>Notebook access</strong> aan).</li>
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

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Database className="h-4 w-4 text-slate-500 shrink-0" />
                  Directe analyse via Supabase (Edge Function)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Hiermee werkt <strong>Run analyse</strong> binnen 2 seconden zonder GitHub Actions. Maak in Supabase een Edge Function met de naam <code className="font-mono font-semibold">youtube-analysis</code> en voeg deze 3 secrets toe:
                </p>
                <ul className="space-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                  <li>• YOUTUBE_CLIENT_ID</li>
                  <li>• YOUTUBE_CLIENT_SECRET</li>
                  <li>• YOUTUBE_REFRESH_TOKEN</li>
                </ul>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyText(youtubeAnalysisEdgeCode, setCopiedEdgeCode)}
                    className="min-h-[38px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedEdgeCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedEdgeCode ? 'Code gekopieerd' : 'Kopieer Edge Function'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEdgeCode((v) => !v)}
                    className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium"
                  >
                    {showEdgeCode ? 'Verberg code' : 'Bekijk code'}
                  </button>
                </div>
                {showEdgeCode && (
                  <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-56 font-mono">
                    {youtubeAnalysisEdgeCode}
                  </pre>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Rocket className="h-4 w-4 text-slate-500 shrink-0" />
                  YouTube koppeling (GitHub Secrets)
                </h2>
                <ul className="space-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                  <li>• SUPABASE_URL</li>
                  <li>• SUPABASE_SERVICE_KEY</li>
                  <li>• YOUTUBE_CLIENT_ID</li>
                  <li>• YOUTUBE_CLIENT_SECRET</li>
                  <li>• YOUTUBE_REFRESH_TOKEN</li>
                </ul>
                <div className="space-y-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">Redirect-URL:</p>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(OAUTH_PLAYGROUND_REDIRECT_URI, setCopiedRedirect)}
                        className="text-[11px] font-semibold text-slate-700 dark:text-[#F4E34A] inline-flex items-center gap-1 hover:underline"
                      >
                        {copiedRedirect ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedRedirect ? 'Gekopieerd' : 'Kopieer'}
                      </button>
                    </div>
                    <code className="block rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 font-mono text-[11px] overflow-x-auto whitespace-nowrap">
                      {OAUTH_PLAYGROUND_REDIRECT_URI}
                    </code>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">3 YouTube-rechten:</p>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(YOUTUBE_OAUTH_SCOPES.join('\n'), setCopiedScopes)}
                        className="text-[11px] font-semibold text-slate-700 dark:text-[#F4E34A] inline-flex items-center gap-1 hover:underline"
                      >
                        {copiedScopes ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedScopes ? 'Gekopieerd' : 'Kopieer alle 3'}
                      </button>
                    </div>
                    <div className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 font-mono text-[11px] space-y-1 break-all">
                      {YOUTUBE_OAUTH_SCOPES.map((scope) => (
                        <p key={scope}>{scope}</p>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Instagram className="h-4 w-4 text-pink-600 dark:text-pink-400 shrink-0" />
                  Instagram koppeling (Reels via Graph API)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  De publicatie-workflow controleert elke 15 minuten het tabblad <strong>Video posten</strong> en plaatst geplande Reels automatisch op je Instagram Business- of Creator-account. Voeg deze secrets toe in GitHub → Settings → Secrets and variables → Actions (en optioneel in Supabase Edge Function Secrets voor live statuscheck):
                </p>
                <ul className="space-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                  <li>• INSTAGRAM_USER_ID</li>
                  <li>• INSTAGRAM_ACCESS_TOKEN</li>
                  <li>• INSTAGRAM_GRAPH_VERSION (optioneel, standaard v21.0)</li>
                </ul>
                <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-400 pt-1">
                  <li>Zet je Instagram-account om naar <strong>Business</strong> of <strong>Creator</strong> en koppel het aan een Facebook-pagina.</li>
                  <li>Maak een app aan in Meta for Developers en voeg rechten toe: <code className="font-mono">instagram_basic</code>, <code className="font-mono">instagram_content_publish</code>, <code className="font-mono">pages_show_list</code>.</li>
                  <li>Genereer een <strong>long-lived access token</strong> en haal je Instagram Account ID op via Graph API Explorer (<code className="font-mono">me/accounts?fields=instagram_business_account</code>).</li>
                  <li>Zet beide waarden als secret in GitHub Secrets — nooit in de browser of frontend-code.</li>
                </ol>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Database className="h-4 w-4 text-slate-500 shrink-0" />
                  Live statuscheck (Edge Function)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Optioneel: voeg in Supabase een Edge Function <code className="font-mono font-semibold">check-publish-connections</code> toe zodat het tabblad <strong>Video posten</strong> direct laat zien of YouTube en Instagram gekoppeld zijn, zonder tokens met de browser te delen.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyText(checkPublishEdgeCode, setCopiedCheckEdgeCode)}
                    className="min-h-[38px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedCheckEdgeCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedCheckEdgeCode ? 'Code gekopieerd' : 'Kopieer Edge Function'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCheckEdgeCode((v) => !v)}
                    className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium"
                  >
                    {showCheckEdgeCode ? 'Verberg code' : 'Bekijk code'}
                  </button>
                </div>
                {showCheckEdgeCode && (
                  <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-56 font-mono">
                    {checkPublishEdgeCode}
                  </pre>
                )}
              </div>
            </div>
          </div>
        ) : selectedId === 'post' ? (
          <PostVideoTab
            supabase={localGuestMode ? null : supabase}
            userId={activeOwnerId}
            localOnly={localOnly}
            videos={videos}
            onRefreshVideos={refreshVideos}
            onOpenSetup={() => setSelectedId('setup')}
            onOpenEditor={(id) => setSelectedId(id)}
          />
        ) : selectedId === 'autopilot' ? (
          <AutopilotDashboard
            supabase={localGuestMode ? null : supabase}
            userId={activeOwnerId}
            localOnly={localOnly}
            videos={videos}
            onRefreshVideos={refreshVideos}
            onOpenEditor={(id) => setSelectedId(id)}
            onOpenSetup={() => setSelectedId('setup')}
            onSaveAutopilotDraft={async (draft: ViralShortDraft): Promise<ExplainerVideoRow> => {
              const targetSec = Math.max(20, Math.min(26, Math.ceil(draft.audit.estimatedSeconds + 0.5)));
              const richDraft = draft as ViralShortDraft & {
                theme?: string;
                hookCandidates?: RenderProgress['hook_candidates'];
                researchCitation?: RenderProgress['research_citation'];
                qualityCheck?: { flaggedNoSource?: boolean } & Record<string, unknown>;
                exactSentence?: string;
              };
              const fallbackPkg = richDraft.hookCandidates
                ? null
                : buildUnspokenStandardPackage({
                    topicOrTitle: draft.title,
                    lockedVoice: draft.voice,
                    language: draft.voice.startsWith('en-') ? 'en' : 'nl',
                  });
              const renderProgress: RenderProgress = {
                hook_type:
                  richDraft.hookCandidates?.[0]?.hookType ??
                  fallbackPkg?.hookType ??
                  'question_curiosity',
                psychology_theme: richDraft.theme ?? fallbackPkg?.theme,
                smart_topic: draft.title,
                exact_sentence: richDraft.exactSentence ?? fallbackPkg?.exactSentence,
                hook_candidates: richDraft.hookCandidates ?? fallbackPkg?.hookCandidates,
                research_citation:
                  richDraft.researchCitation !== undefined
                    ? richDraft.researchCitation
                    : fallbackPkg?.researchCitation ?? null,
                flagged_no_research:
                  richDraft.qualityCheck?.flaggedNoSource ??
                  fallbackPkg?.qualityCheck.flaggedNoSource ??
                  false,
                quality_check: (richDraft.qualityCheck ?? fallbackPkg?.qualityCheck) as unknown as Record<string, unknown>,
              };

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
                    render_progress: renderProgress,
                    status: 'draft',
                    last_completed_step: 'draft',
                  })
                  .select('*')
                  .single();
                if (insErr) throw new Error(insErr.message);
                await refreshVideos();
                return created as ExplainerVideoRow;
              }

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
                renderProgress,
              });
              await refreshVideos();
              return row;
            }}
            onQueueAutopilotVideo={async (video: ExplainerVideoRow) => {
              if (!supabase || !session?.user || localOnly || dbMode !== 'cloud') {
                return 'local' as const;
              }
              const cleanBeats = sanitizeBeats(
                Array.isArray(video.beats) && video.beats.length > 0
                  ? video.beats
                  : splitScriptToBeats(video.script || ''),
              ).filter((b) => Boolean(b?.sectionCard) || String(b?.say ?? '').trim().length > 0);
              const tempo = video.tempo === 'rustig' || video.tempo === 'snel' ? video.tempo : 'normaal';
              const computedTimeline = buildSceneTimeline(cleanBeats, tempo);
              const resolvedTarget = Math.min(
                720,
                Math.max(15, Math.max(video.target_seconds || 24, Math.ceil(computedTimeline.totalSeconds + 0.5))),
              );
              const { error: upErr } = await supabase
                .from('explainer_videos')
                .update({
                  title: video.title || 'Nieuwe uitlegvideo',
                  script: video.script || cleanBeats.map((b) => b?.say ?? '').join(' '),
                  format: video.format === '16:9' ? '16:9' : '9:16',
                  target_seconds: resolvedTarget,
                  tempo,
                  voice: video.voice || 'en-US-AndrewNeural',
                  music_path: video.music_path ?? 'auto:auto',
                  beats: cleanBeats,
                  status: 'queued',
                  last_completed_step: 'queued',
                  error_message: null,
                  beat_durations: [],
                  voiceover_path: null,
                  voiceover_duration: null,
                  whisper_words: [],
                  rendered_video_path: null,
                  final_video_path: null,
                  file_size_bytes: null,
                })
                .eq('id', video.id);
              if (upErr) throw new Error(upErr.message);
              removeLocalVideoFromAllStores(session.user.id, video.id);
              await refreshVideos();
              return 'queued' as const;
            }}
            onCreateShortFromDraft={async (draft: ViralShortDraft) => {
              const targetSec = Math.max(20, Math.min(26, Math.ceil(draft.audit.estimatedSeconds + 0.5)));
              const richDraft = draft as ViralShortDraft & {
                theme?: string;
                hookCandidates?: RenderProgress['hook_candidates'];
                researchCitation?: RenderProgress['research_citation'];
                qualityCheck?: { flaggedNoSource?: boolean } & Record<string, unknown>;
                exactSentence?: string;
              };
              const fallbackPkg = richDraft.hookCandidates
                ? null
                : buildUnspokenStandardPackage({
                    topicOrTitle: draft.title,
                    lockedVoice: draft.voice,
                    language: draft.voice.startsWith('en-') ? 'en' : 'nl',
                  });
              const renderProgress: RenderProgress = {
                hook_type:
                  richDraft.hookCandidates?.[0]?.hookType ??
                  fallbackPkg?.hookType ??
                  'question_curiosity',
                psychology_theme: richDraft.theme ?? fallbackPkg?.theme,
                smart_topic: draft.title,
                exact_sentence: richDraft.exactSentence ?? fallbackPkg?.exactSentence,
                hook_candidates: richDraft.hookCandidates ?? fallbackPkg?.hookCandidates,
                research_citation:
                  richDraft.researchCitation !== undefined
                    ? richDraft.researchCitation
                    : fallbackPkg?.researchCitation ?? null,
                flagged_no_research:
                  richDraft.qualityCheck?.flaggedNoSource ??
                  fallbackPkg?.qualityCheck.flaggedNoSource ??
                  false,
                quality_check: (richDraft.qualityCheck ?? fallbackPkg?.qualityCheck) as unknown as Record<string, unknown>,
              };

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
                    render_progress: renderProgress,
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
                  renderProgress,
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
            snapshots={ytMetrics}
            existingVideos={videos}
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
