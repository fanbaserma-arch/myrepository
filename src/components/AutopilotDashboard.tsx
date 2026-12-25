import { useEffect, useMemo, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { EXPLAINER_VIDEOS_SETUP_SQL } from '@/lib/localVideos';
import {
  analyzeAgainstGoal,
  AUTOPILOT_GOALS,
  calculateFactBasedDuration,
  generateGoalShortDraft,
  validateHookTitle,
} from '@/scene/goalPlanner';
import {
  findClosestExistingMatch,
  PSYCHOLOGY_THEMES,
  recommendSmartQuestions,
  SmartSuggestion,
} from '@/scene/psychologyEngine';
import {
  evaluateLearningLoop,
  LearningLoopEntry,
} from '@/scene/unspokenStandard';
import { shortenThumbnailTitle } from '@/scene/thumbnailGenerator';
import {
  analyzeChannelPerformance,
  AutopilotSettings,
  DEFAULT_AUTOPILOT_SETTINGS,
  EvidenceLevel,
  HookType,
  RetentionCurvePoint,
  ViralShortDraft,
  YoutubeShortMetric,
} from '@/scene/viralEngine';
import {
  buildManualShortMetric,
  mergeYoutubeMetrics,
  parseYouTubeStudioCsv,
} from '@/scene/youtubeCsvImport';
import {
  extractEdgeFunctionErrorMessage,
  formatDirectAnalysisBanner,
  isMissingEdgeFunctionError,
} from '@/scene/youtubeAnalysisEdge';
import { EDGE_TTS_VOICES, ExplainerVideoRow } from '@/scene/types';
import ApprovalQueue from './ApprovalQueue';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Image as ImageIcon,
  Lightbulb,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  userId: string;
  localOnly: boolean;
  videos: ExplainerVideoRow[];
  onRefreshVideos: () => Promise<void>;
  onOpenEditor: (id: string) => void;
  onOpenSetup?: () => void;
  onCreateShortFromDraft: (draft: ViralShortDraft) => Promise<void>;
}

function localSettingsKey(userId: string): string {
  return `seriestudio_autopilot_${userId || 'local'}`;
}

function localSnapshotsKey(userId: string): string {
  return `seriestudio_yt_snapshots_${userId || 'local'}`;
}

function readLocalSnapshots(userId: string): YoutubeShortMetric[] {
  try {
    const raw = localStorage.getItem(localSnapshotsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as YoutubeShortMetric[]) : [];
  } catch {
    return [];
  }
}

function writeLocalSnapshots(userId: string, rows: YoutubeShortMetric[]): void {
  try {
    localStorage.setItem(localSnapshotsKey(userId), JSON.stringify(rows));
  } catch {
    /* negeer opslagfout */
  }
}

function mapSnapshotRows(rows: Record<string, unknown>[]): {
  mapped: YoutubeShortMetric[];
  latestFetchedAt: string | null;
} {
  let latestFetchedAt: string | null = null;
  const mapped: YoutubeShortMetric[] = rows.map((r) => {
    const ht = r.hook_type;
    const hookType: HookType | undefined =
      ht === 'claim_contrast' || ht === 'question_curiosity' || ht === 'story_situation'
        ? ht
        : undefined;
    const fetchedRaw = typeof r.fetched_at === 'string' ? r.fetched_at : null;
    if (fetchedRaw && (!latestFetchedAt || fetchedRaw > latestFetchedAt)) {
      latestFetchedAt = fetchedRaw;
    }
    return {
      videoId: String(r.video_id),
      title: String(r.title || ''),
      publishedAt: String(r.published_at || ''),
      durationSec: Number(r.duration_sec || 0),
      views: Number(r.views || 0),
      engagedViews: r.engaged_views != null ? Number(r.engaged_views) : undefined,
      likes: Number(r.likes || 0),
      comments: Number(r.comments || 0),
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
  return { mapped, latestFetchedAt };
}

function formatDutchTimestamp(iso: string | null): string {
  if (!iso) return 'nog niet opgehaald';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'nog niet opgehaald';
  return new Intl.DateTimeFormat('nl-NL', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

const EVIDENCE_STYLES: Record<EvidenceLevel, { label: string; cls: string }> = {
  vuistregel: {
    label: 'Vuistregel',
    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
  aanwijzing: {
    label: 'Aanwijzing',
    cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
  },
  getest: {
    label: 'Getest',
    cls: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
  },
};

export default function AutopilotDashboard({
  supabase,
  userId,
  localOnly,
  videos,
  onRefreshVideos,
  onOpenEditor,
  onOpenSetup,
  onCreateShortFromDraft,
}: Props) {
  const [subTab, setSubTab] = useState<'goal' | 'approve' | 'settings'>('goal');
  const [goalViews, setGoalViews] = useState<number>(1_000_000);
  const [titleSeed, setTitleSeed] = useState(0);
  const [hookTitleInput, setHookTitleInput] = useState('How To Make Them Chase You (Without Playing Games)');
  const [selectedSuggestionId, setSelectedSuggestionId] = useState<string | null>(null);
  const [customTopicHint, setCustomTopicHint] = useState('');
  const [browserNotifyState, setBrowserNotifyState] = useState<'default' | 'granted' | 'denied' | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const [settings, setSettings] = useState<AutopilotSettings>(DEFAULT_AUTOPILOT_SETTINGS);
  const [topicsText, setTopicsText] = useState(DEFAULT_AUTOPILOT_SETTINGS.topics.join('\n'));
  const [snapshots, setSnapshots] = useState<YoutubeShortMetric[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [missingTables, setMissingTables] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDuration, setManualDuration] = useState('28');
  const [manualViews, setManualViews] = useState('');
  const [manualEngaged, setManualEngaged] = useState('');
  const [manualApv, setManualApv] = useState('');
  const [manualViewedPct, setManualViewedPct] = useState('');
  const [generating, setGenerating] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [analysisBanner, setAnalysisBanner] = useState<string | null>(null);
  const [loopInputs, setLoopInputs] = useState<Record<string, { stayed: string; apv: string; saving?: boolean }>>({});

  const reviewCount = useMemo(
    () => videos.filter((v) => v.status === 'ready' || v.status === 'draft').length,
    [videos],
  );

  useEffect(() => {
    let active = true;
    const loadLocal = () => {
      try {
        const raw = localStorage.getItem(localSettingsKey(userId));
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<AutopilotSettings>;
          const merged = { ...DEFAULT_AUTOPILOT_SETTINGS, ...parsed };
          setSettings(merged);
          setTopicsText((merged.topics ?? []).join('\n'));
        }
      } catch {
        /* negeer opslagfout */
      }
    };

    const localSnaps = readLocalSnapshots(userId);
    if (!supabase || localOnly) {
      loadLocal();
      setSnapshots(localSnaps);
      return;
    }

    setLoading(true);
    setMissingTables(false);
    (async () => {
      const [cfgRes, snapRes] = await Promise.all([
        supabase.from('autopilot_settings').select('*').eq('user_id', userId).maybeSingle(),
        supabase
          .from('youtube_analytics_snapshots')
          .select('*')
          .eq('user_id', userId)
          .order('views', { ascending: false })
          .limit(50),
      ]);
      if (!active) return;

      if (cfgRes.error || snapRes.error) {
        const msg = `${cfgRes.error?.message ?? ''} ${snapRes.error?.message ?? ''}`.toLowerCase();
        if (msg.includes('does not exist') || msg.includes('pgrst205') || msg.includes('schema cache')) {
          setMissingTables(true);
        }
        loadLocal();
        setSnapshots(localSnaps);
      } else {
        if (cfgRes.data) {
          const d = cfgRes.data as Record<string, unknown>;
          const loaded: AutopilotSettings = {
            enabled: Boolean(d.enabled),
            autoPublish: Boolean(d.auto_publish),
            privacyStatus:
              d.privacy_status === 'public' || d.privacy_status === 'private'
                ? d.privacy_status
                : 'unlisted',
            lockedVoice: String(d.locked_voice || 'en-US-AndrewNeural'),
            language: d.language === 'nl' ? 'nl' : 'en',
            niche: String(d.niche || 'psychology & behavior'),
            topics: Array.isArray(d.topics) ? d.topics.map(String) : DEFAULT_AUTOPILOT_SETTINGS.topics,
            shortsPerDay: Number(d.shorts_per_day || 1),
            publishHourUtc: Number(d.publish_hour_utc ?? 17),
            loopEndings: d.loop_endings !== false,
            minHookScore: Number(d.min_hook_score || 72),
            targetMinSec: Number(d.target_min_sec || 20),
            targetMaxSec: Number(d.target_max_sec || 38),
            musicMode: String(d.music_mode || 'auto:auto'),
            lastRunAt: typeof d.last_run_at === 'string' ? d.last_run_at : null,
          };
          setSettings(loaded);
          setTopicsText(loaded.topics.join('\n'));
          if (typeof d.last_analysis_at === 'string') {
            setLastFetchedAt(d.last_analysis_at);
          }
        }
        if (Array.isArray(snapRes.data)) {
          const { mapped, latestFetchedAt } = mapSnapshotRows(snapRes.data as Record<string, unknown>[]);
          if (latestFetchedAt) {
            setLastFetchedAt((prev) => (!prev || latestFetchedAt > prev ? latestFetchedAt : prev));
          }
          setSnapshots(mergeYoutubeMetrics(localSnaps, mapped));
        } else {
          setSnapshots(localSnaps);
        }
      }
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [supabase, userId, localOnly]);

  const insights = useMemo(() => analyzeChannelPerformance(snapshots), [snapshots]);
  const goalAnalysis = useMemo(
    () => analyzeAgainstGoal(snapshots, goalViews, insights, lastFetchedAt),
    [snapshots, goalViews, insights, lastFetchedAt],
  );
  const factDuration = useMemo(
    () => calculateFactBasedDuration(insights, snapshots),
    [insights, snapshots],
  );
  const learningLoop = useMemo(
    () => evaluateLearningLoop(snapshots, videos, 10),
    [snapshots, videos],
  );
  const smartPlan = useMemo(
    () =>
      recommendSmartQuestions({
        snapshots,
        videos,
        customTopic: customTopicHint,
        seed: titleSeed,
        count: 4,
      }),
    [snapshots, videos, customTopicHint, titleSeed],
  );
  const hookSuggestions = smartPlan.suggestions;
  const activeSuggestion = useMemo(
    () =>
      hookSuggestions.find((s) => s.id === selectedSuggestionId) ??
      hookSuggestions.find((s) => s.title === hookTitleInput) ??
      null,
    [hookSuggestions, selectedSuggestionId, hookTitleInput],
  );
  const inputDuplicateMatch = useMemo(
    () => findClosestExistingMatch(hookTitleInput, snapshots, videos, 0.46),
    [hookTitleInput, snapshots, videos],
  );
  const titleCheck = useMemo(() => validateHookTitle(hookTitleInput), [hookTitleInput]);
  const shortThumbPreview = useMemo(() => shortenThumbnailTitle(hookTitleInput), [hookTitleInput]);

  useEffect(() => {
    if (hookSuggestions.length === 0) return;
    const currentStillDuplicate = findClosestExistingMatch(hookTitleInput, snapshots, videos, 0.52);
    if (!selectedSuggestionId && currentStillDuplicate) {
      setHookTitleInput(hookSuggestions[0].title);
      setSelectedSuggestionId(hookSuggestions[0].id);
    }
  }, [hookSuggestions, hookTitleInput, snapshots, videos, selectedSuggestionId]);

  async function handleRequestBrowserNotify() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserNotifyState('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserNotifyState(perm);
    if (perm === 'granted') {
      setMessage('Browsermeldingen staan aan — je krijgt direct bericht zodra een video klaarstaat.');
    }
  }

  async function handleRunAnalysis() {
    setError(null);
    setAnalysisBanner(null);
    setRunningAnalysis(true);
    try {
      const localSnaps = readLocalSnapshots(userId);
      if (!supabase || localOnly) {
        setSnapshots(localSnaps);
        const refreshed = analyzeAgainstGoal(localSnaps, goalViews, analyzeChannelPerformance(localSnaps), lastFetchedAt);
        setAnalysisBanner(
          refreshed.totalCount > 0
            ? `Lokale analyse bijgewerkt (${refreshed.totalCount} Shorts, ${refreshed.dataQuality.apvCount} met APV). Voor directe YouTube Studio-sync log je in met Supabase.`
            : 'Nog geen YouTube Studio-cijfers lokaal aanwezig. Log in met Supabase om direct te synchroniseren.',
        );
        return;
      }

      const fnRes = await supabase.functions.invoke<{
        ok?: boolean;
        error?: string;
        fetchedAt?: string;
        count?: number;
        apvCount?: number;
        curveCount?: number;
        analyticsWarning?: string | null;
        rows?: Record<string, unknown>[];
      }>('youtube-analysis', { body: {} });

      if (!fnRes.error && fnRes.data?.ok && Array.isArray(fnRes.data.rows)) {
        const { mapped, latestFetchedAt } = mapSnapshotRows(fnRes.data.rows);
        const merged = mergeYoutubeMetrics(localSnaps, mapped);
        setSnapshots(merged);
        writeLocalSnapshots(userId, merged);
        const syncTs = fnRes.data.fetchedAt ?? latestFetchedAt ?? new Date().toISOString();
        setLastFetchedAt(syncTs);
        setAnalysisBanner(
          formatDirectAnalysisBanner({
            count: fnRes.data.count ?? mapped.length,
            apvCount: fnRes.data.apvCount ?? merged.filter((s) => typeof s.avgViewPercentage === 'number').length,
            curveCount:
              fnRes.data.curveCount ??
              merged.filter((s) => Array.isArray(s.retentionCurve) && s.retentionCurve.length >= 2).length,
            analyticsWarning: fnRes.data.analyticsWarning,
          }),
        );
        return;
      }

      let edgeNotDeployed = false;
      if (fnRes.error) {
        if (isMissingEdgeFunctionError(fnRes.error)) {
          edgeNotDeployed = true;
        } else {
          const edgeMsg = await extractEdgeFunctionErrorMessage(fnRes.error, fnRes.data);
          if (edgeMsg) {
            throw new Error(edgeMsg);
          }
        }
      }

      const [snapRes] = await Promise.all([
        supabase
          .from('youtube_analytics_snapshots')
          .select('*')
          .eq('user_id', userId)
          .order('views', { ascending: false })
          .limit(50),
        supabase
          .from('autopilot_settings')
          .update({ analysis_requested_at: new Date().toISOString() })
          .eq('user_id', userId)
          .then(() => undefined, () => undefined),
      ]);

      if (snapRes.error) {
        throw new Error(snapRes.error.message);
      }

      const { mapped, latestFetchedAt } = mapSnapshotRows(
        (snapRes.data ?? []) as Record<string, unknown>[],
      );
      const merged = mergeYoutubeMetrics(localSnaps, mapped);
      setSnapshots(merged);
      const syncTs = latestFetchedAt ?? new Date().toISOString();
      setLastFetchedAt(syncTs);

      const apvCount = merged.filter((s) => typeof s.avgViewPercentage === 'number').length;
      const curveCount = merged.filter((s) => Array.isArray(s.retentionCurve) && s.retentionCurve.length >= 2).length;

      if (edgeNotDeployed) {
        setAnalysisBanner(
          'Edge Function "youtube-analysis" staat nog niet in Supabase. Open Setup → Directe analyse via Supabase om deze aan te zetten.',
        );
      } else if (merged.length === 0) {
        setAnalysisBanner(
          'Analyse-verzoek klaargezet. Open Setup → Directe analyse via Supabase voor directe sync, of laat GitHub Actions draaien.',
        );
      } else if (apvCount === 0) {
        setAnalysisBanner(
          `Analyse bijgewerkt (${merged.length} Shorts), maar YouTube Studio gaf nog geen APV door.`,
        );
      } else {
        setAnalysisBanner(
          `Analyse bijgewerkt: ${merged.length} Shorts (${apvCount} met APV, ${curveCount} met retentiecurve) — scripttips zijn ververst.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analyse verversen mislukt.');
    } finally {
      setRunningAnalysis(false);
    }
  }

  async function handleCreateGoalShort() {
    setError(null);
    setMessage(null);
    setGenerating(true);
    try {
      const draft = generateGoalShortDraft({
        hookTitle: hookTitleInput,
        goalViews,
        duration: factDuration,
        settings,
        variantSeed: activeSuggestion?.variantSeed ?? titleSeed,
        theme: activeSuggestion?.theme,
        blueprint: activeSuggestion?.blueprint,
      });
      await onCreateShortFromDraft(draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kon de Short niet aanmaken.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSave() {
    setError(null);
    setMessage(null);
    setSaving(true);
    const parsedTopics = topicsText
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean);
    const nextSettings: AutopilotSettings = {
      ...settings,
      topics: parsedTopics.length > 0 ? parsedTopics : DEFAULT_AUTOPILOT_SETTINGS.topics,
    };
    setSettings(nextSettings);

    try {
      localStorage.setItem(localSettingsKey(userId), JSON.stringify(nextSettings));
    } catch {
      /* opslag niet beschikbaar */
    }

    if (supabase && !localOnly && !missingTables) {
      const { error: upErr } = await supabase.from('autopilot_settings').upsert({
        user_id: userId,
        enabled: nextSettings.enabled,
        auto_publish: nextSettings.autoPublish,
        privacy_status: nextSettings.privacyStatus,
        locked_voice: nextSettings.lockedVoice,
        language: nextSettings.language,
        niche: nextSettings.niche,
        topics: nextSettings.topics,
        shorts_per_day: nextSettings.shortsPerDay,
        publish_hour_utc: nextSettings.publishHourUtc,
        loop_endings: nextSettings.loopEndings,
        min_hook_score: nextSettings.minHookScore,
        target_min_sec: factDuration.minSec,
        target_max_sec: factDuration.maxSec,
        music_mode: nextSettings.musicMode,
      });
      if (upErr) {
        setError(`Kon autopilot-instellingen niet in Supabase opslaan: ${upErr.message}`);
        setSaving(false);
        return;
      }
      setMessage('Instellingen opgeslagen in Supabase.');
    } else {
      setMessage('Instellingen lokaal opgeslagen.');
    }
    setSaving(false);
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(EXPLAINER_VIDEOS_SETUP_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setError('Kopiëren mislukt.');
    }
  }

  async function persistMetrics(incoming: YoutubeShortMetric[], feedbackLabel: string) {
    const merged = mergeYoutubeMetrics(snapshots, incoming);
    setSnapshots(merged);
    writeLocalSnapshots(userId, merged);

    if (supabase && !localOnly && !missingTables) {
      const nowIso = new Date().toISOString();
      const baseRows = incoming.map((m) => ({
        user_id: userId,
        video_id: m.videoId,
        title: m.title,
        published_at: m.publishedAt || nowIso,
        duration_sec: Math.round(m.durationSec || 0),
        views: Math.round(m.views || 0),
        likes: Math.round(m.likes || 0),
        comments: Math.round(m.comments || 0),
        avg_view_duration_sec: m.avgViewDurationSec ?? null,
        avg_view_percentage: m.avgViewPercentage ?? null,
        subscribers_gained: Math.round(m.subscribersGained || 0),
        fetched_at: nowIso,
      }));
      const { error: upErr } = await supabase
        .from('youtube_analytics_snapshots')
        .upsert(baseRows, { onConflict: 'user_id,video_id' });
      if (upErr) {
        setMessage(`${feedbackLabel} (lokaal opgeslagen; cloud-sync wacht op Supabase-tabel).`);
        return;
      }
      setMessage(`${feedbackLabel} en opgeslagen in je account.`);
      return;
    }
    setMessage(`${feedbackLabel} (opgeslagen in deze browser).`);
  }

  async function handleSaveLearningLoopMetric(entry: LearningLoopEntry) {
    const draft = loopInputs[entry.videoId] ?? { stayed: '', apv: '' };
    const stayedRaw = draft.stayed.trim().replace(',', '.').replace('%', '');
    const apvRaw = draft.apv.trim().replace(',', '.').replace('%', '');
    const parsedStayed = stayedRaw ? Number(stayedRaw) : entry.stayedToWatchPct;
    const parsedApv = apvRaw ? Number(apvRaw) : entry.avgViewPercentage;

    if (
      (stayedRaw && (!Number.isFinite(parsedStayed) || (parsedStayed ?? 0) < 0 || (parsedStayed ?? 0) > 100)) ||
      (apvRaw && (!Number.isFinite(parsedApv) || (parsedApv ?? 0) < 0 || (parsedApv ?? 0) > 200))
    ) {
      setError('Vul geldige percentages in (bijv. 64.4 en 45).');
      return;
    }

    setError(null);
    setLoopInputs((prev) => ({
      ...prev,
      [entry.videoId]: { ...draft, saving: true },
    }));
    const existing = snapshots.find((s) => s.videoId === entry.videoId || s.title === entry.title);
    const updatedMetric: YoutubeShortMetric = existing
      ? {
          ...existing,
          hookType: existing.hookType ?? entry.hookType,
          ...(parsedStayed !== null && Number.isFinite(parsedStayed) ? { studioViewedPct: Number(parsedStayed) } : {}),
          ...(parsedApv !== null && Number.isFinite(parsedApv) ? { avgViewPercentage: Number(parsedApv) } : {}),
        }
      : {
          videoId: entry.videoId,
          title: entry.title,
          publishedAt: new Date().toISOString(),
          durationSec: Math.round(entry.lengthSec || 24),
          views: entry.views || 0,
          likes: 0,
          comments: 0,
          hookType: entry.hookType,
          ...(parsedStayed !== null && Number.isFinite(parsedStayed) ? { studioViewedPct: Number(parsedStayed) } : {}),
          ...(parsedApv !== null && Number.isFinite(parsedApv) ? { avgViewPercentage: Number(parsedApv) } : {}),
        };
    await persistMetrics([updatedMetric], `Leerloop-cijfers voor "${entry.title}" opgeslagen`);
    setLoopInputs((prev) => ({
      ...prev,
      [entry.videoId]: {
        stayed: parsedStayed !== null ? String(parsedStayed) : '',
        apv: parsedApv !== null ? String(parsedApv) : '',
        saving: false,
      },
    }));
  }

  async function handleRecordApprovalManualMetrics(payload: {
    videoId?: string;
    title: string;
    durationSec: number;
    stayedToWatchPct: number | null;
    avgViewPercentage: number | null;
    hookType?: HookType;
  }) {
    const existing = snapshots.find(
      (s) =>
        (payload.videoId && s.videoId === payload.videoId) ||
        String(s.title || '').trim().toLowerCase() === String(payload.title || '').trim().toLowerCase(),
    );
    const nextMetric: YoutubeShortMetric = existing
      ? {
          ...existing,
          hookType: payload.hookType ?? existing.hookType,
          ...(payload.stayedToWatchPct !== null ? { studioViewedPct: payload.stayedToWatchPct } : {}),
          ...(payload.avgViewPercentage !== null ? { avgViewPercentage: payload.avgViewPercentage } : {}),
        }
      : {
          videoId: payload.videoId || `manual_${Date.now()}`,
          title: payload.title,
          publishedAt: new Date().toISOString(),
          durationSec: Math.round(payload.durationSec || 24),
          views: 0,
          likes: 0,
          comments: 0,
          hookType: payload.hookType,
          ...(payload.stayedToWatchPct !== null ? { studioViewedPct: payload.stayedToWatchPct } : {}),
          ...(payload.avgViewPercentage !== null ? { avgViewPercentage: payload.avgViewPercentage } : {}),
        };
    await persistMetrics([nextMetric], `Cijfers voor "${payload.title}" toegevoegd aan leerloop`);
  }

  async function handleAddManualMetric() {
    setError(null);
    setMessage(null);
    const { metric, error: valErr } = buildManualShortMetric({
      title: manualTitle,
      durationSec: manualDuration,
      views: manualViews,
      engagedViews: manualEngaged,
      avgViewPercentage: manualApv,
      studioViewedPct: manualViewedPct,
    });
    if (valErr || !metric) {
      setError(valErr || 'Vul geldige gegevens in.');
      return;
    }
    await persistMetrics([metric], `Short "${metric.title}" toegevoegd`);
    setManualTitle('');
    setManualViews('');
    setManualEngaged('');
    setManualApv('');
    setManualViewedPct('');
  }

  async function handleCsvFileChange(file: File | undefined) {
    if (!file) return;
    setError(null);
    setMessage(null);
    try {
      const text = await file.text();
      const parsed = parseYouTubeStudioCsv(text);
      if (parsed.length === 0) {
        setError(
          'Geen geldige Shorts-rijen gevonden in deze CSV. Exporteer in YouTube Studio → Analyse → Geavanceerde modus → Exporteren (CSV).',
        );
        return;
      }
      await persistMetrics(parsed, `${parsed.length} Shorts uit CSV geïmporteerd`);
    } catch {
      setError('Kon het CSV-bestand niet lezen.');
    }
  }

  async function handleRemoveSnapshot(videoId: string) {
    const next = snapshots.filter((s) => s.videoId !== videoId);
    setSnapshots(next);
    writeLocalSnapshots(userId, next);
    if (supabase && !localOnly && !missingTables) {
      await supabase
        .from('youtube_analytics_snapshots')
        .delete()
        .eq('user_id', userId)
        .eq('video_id', videoId);
    }
  }

  return (
    <div className="space-y-6">
      {/* Compacte, overzichtelijke kop met 3 duidelijke tabs */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Target className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
            Autopilot
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kies je doel, bekijk de analyse, genereer je Short en plan de beste Nederlandse tijd in.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('goal')}
            className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold border transition-colors ${
              subTab === 'goal'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] border-transparent'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            1. Maak Short
          </button>
          <button
            type="button"
            onClick={() => setSubTab('approve')}
            className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold border transition-colors ${
              subTab === 'approve'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] border-transparent'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            2. Goedkeuren ({reviewCount})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
              subTab === 'settings'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] border-transparent'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Instellingen
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {subTab === 'goal' && (
        <div className="space-y-5">
          {/* Stap 1: Doel kiezen */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                1
              </span>
              Wat is het doel van deze Short?
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {AUTOPILOT_GOALS.map((g) => {
                const active = goalViews === g.views;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGoalViews(g.views)}
                    className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                      active
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-800 dark:text-slate-100 hover:border-slate-400'
                    }`}
                  >
                    <p className="text-xs font-semibold leading-snug">{g.label}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Stap 2: Analyse vs doel */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                  2
                </span>
                Waar sta je nu t.o.v. {goalAnalysis.goalLabel}?
              </h2>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${EVIDENCE_STYLES[goalAnalysis.evidenceLevel].cls}`}
                >
                  {EVIDENCE_STYLES[goalAnalysis.evidenceLevel].label}
                </span>
                <button
                  type="button"
                  disabled={runningAnalysis}
                  onClick={() => void handleRunAnalysis()}
                  className="min-h-[34px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${runningAnalysis ? 'animate-spin' : ''}`} />
                  {runningAnalysis ? 'Analyseren…' : 'Run analyse'}
                </button>
              </div>
            </div>

            {analysisBanner && (
              <div className="rounded-xl border border-sky-200 dark:border-sky-900/70 bg-sky-50/70 dark:bg-sky-950/30 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200">
                {analysisBanner}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Beste Short tot nu toe</p>
                <p className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {goalAnalysis.bestViews.toLocaleString('nl-NL')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {goalAnalysis.totalCount} Shorts gemeten
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Doel behaald</p>
                <p className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-[#F4E34A]">
                  {goalAnalysis.hitCount}/{goalAnalysis.totalCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {goalAnalysis.progressPct}% van het doel
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Berekende lengte</p>
                <p className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {factDuration.targetSec}s
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {factDuration.minSec}–{factDuration.maxSec}s ideaal
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {goalAnalysis.whyAchieved.length > 0 && (
                <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 space-y-1.5">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-300">Waarom het wél lukte</p>
                  {goalAnalysis.whyAchieved.map((item, idx) => (
                    <p key={idx} className="text-emerald-800 dark:text-emerald-200 leading-snug">
                      • {item}
                    </p>
                  ))}
                </div>
              )}
              <div className={`rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25 p-3.5 space-y-1.5 ${goalAnalysis.whyAchieved.length === 0 ? 'md:col-span-2' : ''}`}>
                <p className="font-semibold text-amber-900 dark:text-amber-300">Waarom het doel nog niet is behaald</p>
                {goalAnalysis.whyMissed.map((item, idx) => (
                  <p key={idx} className="text-amber-800 dark:text-amber-200 leading-snug">
                    • {item}
                  </p>
                ))}
              </div>
            </div>

            {/* Tips & trucs voor je script op basis van YouTube Studio */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-3.5 space-y-2 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                Tips &amp; trucs voor je volgende script
              </p>
              <div className="space-y-1.5">
                {goalAnalysis.scriptTips.map((tip, idx) => (
                  <p key={idx} className="text-slate-700 dark:text-slate-200 leading-snug">
                    • {tip}
                  </p>
                ))}
              </div>
            </div>

            {/* Psychologie per thema & voorzichtige bijsturing */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Psychologie achter jouw kijkcijfers
                </p>
                {smartPlan.themeSummary.leadingTheme && (
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    Sterkste richting: {smartPlan.themeSummary.leadingTheme.label}
                  </span>
                )}
              </div>
              <p className="text-slate-700 dark:text-slate-200 leading-snug">
                {smartPlan.themeSummary.headline}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {smartPlan.themeSummary.cautionNote}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                {smartPlan.themeSummary.themes.slice(0, 6).map((t) => (
                  <div
                    key={t.theme}
                    className="rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/60 px-2.5 py-2 space-y-0.5"
                  >
                    <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {t.shortLabel}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {t.count > 0 ? `${t.avgViews.toLocaleString('nl-NL')} views (${t.count}×)` : 'Nog ongetest'}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {factDuration.basisLabel} · Sync: {formatDutchTimestamp(goalAnalysis.dataQuality.lastFetchedAt)}
                  {goalAnalysis.dataQuality.totalCount > 0 && (
                    <> · {goalAnalysis.dataQuality.apvCount}/{goalAnalysis.dataQuality.totalCount} APV</>
                  )}
                  {goalAnalysis.dataQuality.retentionCurveCount > 0 && (
                    <> · {goalAnalysis.dataQuality.retentionCurveCount} retentiecurve</>
                  )}
                </span>
              </span>
              <button
                type="button"
                onClick={() => (onOpenSetup ? onOpenSetup() : setSubTab('settings'))}
                className="font-semibold text-slate-700 dark:text-[#F4E34A] hover:underline"
              >
                YouTube-koppeling bekijken →
              </button>
            </div>
          </section>

          {/* Leerloop: 1 variabele tegelijk, pas conclusies vanaf 10 video's */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-slate-700 dark:text-[#F4E34A]" />
                  Leerloop ({learningLoop.sampleCount}/{learningLoop.minRequiredVideos} video’s · 1 variabele tegelijk)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {learningLoop.conclusionText}
                </p>
              </div>
              <span
                className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                  learningLoop.canDrawConclusions
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                    : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                }`}
              >
                {learningLoop.canDrawConclusions
                  ? 'Conclusies actief (≥ 10 video’s)'
                  : `Nog ${learningLoop.minRequiredVideos - learningLoop.sampleCount} tot conclusies`}
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-slate-900 dark:bg-[#F4E34A] transition-all"
                style={{
                  width: `${Math.min(100, Math.round((learningLoop.sampleCount / learningLoop.minRequiredVideos) * 100))}%`,
                }}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-1">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Volgende gecontroleerde variatie
                </p>
                <p className="text-slate-700 dark:text-slate-200 leading-snug">
                  {learningLoop.varyNextExplanation}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-1">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Constant gehouden variabelen
                </p>
                <p className="text-slate-700 dark:text-slate-200 leading-snug">
                  {learningLoop.heldConstantDescription}
                </p>
              </div>
            </div>

            {learningLoop.entries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400">
                Nog geen Shorts met leerloop-data. Klik op <strong>Run analyse</strong> of voeg ontbrekende Studio-cijfers toe bij Goedkeuren of Instellingen.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 px-3 font-medium">Titel</th>
                      <th className="py-2 px-2 font-medium">Hook-type</th>
                      <th className="py-2 px-2 font-medium">Thema</th>
                      <th className="py-2 px-2 font-medium">Duur</th>
                      <th className="py-2 px-2 font-medium">Blijven kijken %</th>
                      <th className="py-2 px-2 font-medium">APV %</th>
                      <th className="py-2 px-3 font-medium text-right">Actie</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {learningLoop.entries.slice(0, 12).map((entry) => {
                      const draftVal = loopInputs[entry.videoId];
                      const stayedDisplay =
                        draftVal?.stayed ?? (entry.stayedToWatchPct !== null ? String(entry.stayedToWatchPct) : '');
                      const apvDisplay =
                        draftVal?.apv ?? (entry.avgViewPercentage !== null ? String(entry.avgViewPercentage) : '');
                      const hasPendingEdit = Boolean(
                        draftVal &&
                          (draftVal.stayed !== (entry.stayedToWatchPct !== null ? String(entry.stayedToWatchPct) : '') ||
                            draftVal.apv !== (entry.avgViewPercentage !== null ? String(entry.avgViewPercentage) : '')),
                      );
                      const needsManual = entry.stayedToWatchPct === null || entry.avgViewPercentage === null;
                      return (
                        <tr key={entry.videoId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 max-w-[200px] truncate">
                            {entry.title}
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-600 dark:text-slate-300">
                            {entry.hookType}
                          </td>
                          <td className="py-2 px-2 text-slate-600 dark:text-slate-300">
                            {PSYCHOLOGY_THEMES[entry.theme].shortLabel}
                          </td>
                          <td className="py-2 px-2 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {entry.lengthSec}s
                          </td>
                          <td className="py-1.5 px-2">
                            {entry.stayedToWatchPct !== null && !draftVal ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLoopInputs((p) => ({
                                    ...p,
                                    [entry.videoId]: {
                                      stayed: String(entry.stayedToWatchPct),
                                      apv: entry.avgViewPercentage !== null ? String(entry.avgViewPercentage) : '',
                                    },
                                  }))
                                }
                                className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300 hover:underline"
                              >
                                {entry.stayedToWatchPct}%
                              </button>
                            ) : (
                              <input
                                type="text"
                                inputMode="decimal"
                                value={stayedDisplay}
                                onChange={(e) =>
                                  setLoopInputs((p) => ({
                                    ...p,
                                    [entry.videoId]: {
                                      stayed: e.target.value,
                                      apv: p[entry.videoId]?.apv ?? (entry.avgViewPercentage !== null ? String(entry.avgViewPercentage) : ''),
                                    },
                                  }))
                                }
                                placeholder="64.4"
                                className="w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-[11px] font-mono tabular-nums"
                              />
                            )}
                          </td>
                          <td className="py-1.5 px-2">
                            {entry.avgViewPercentage !== null && !draftVal ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLoopInputs((p) => ({
                                    ...p,
                                    [entry.videoId]: {
                                      stayed: entry.stayedToWatchPct !== null ? String(entry.stayedToWatchPct) : '',
                                      apv: String(entry.avgViewPercentage),
                                    },
                                  }))
                                }
                                className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300 hover:underline"
                              >
                                {entry.avgViewPercentage}%
                              </button>
                            ) : (
                              <input
                                type="text"
                                inputMode="decimal"
                                value={apvDisplay}
                                onChange={(e) =>
                                  setLoopInputs((p) => ({
                                    ...p,
                                    [entry.videoId]: {
                                      stayed: p[entry.videoId]?.stayed ?? (entry.stayedToWatchPct !== null ? String(entry.stayedToWatchPct) : ''),
                                      apv: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="45"
                                className="w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-[11px] font-mono tabular-nums"
                              />
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            {(hasPendingEdit || needsManual) ? (
                              <button
                                type="button"
                                disabled={Boolean(draftVal?.saving)}
                                onClick={() => void handleSaveLearningLoopMetric(entry)}
                                className="rounded-md bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] px-2 py-1 text-[10px] font-semibold hover:opacity-90 disabled:opacity-50"
                              >
                                Opslaan
                              </button>
                            ) : (
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400">Compleet</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Stap 3: Concrete onbeantwoorde vraag & hook-titel */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                    3
                  </span>
                  Concrete vraag &amp; hook-titel bedenken
                </h2>
                {smartPlan.blockedDuplicateCount > 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {smartPlan.blockedDuplicateCount} al geposte of sterk lijkende video’s automatisch overgeslagen.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextSeed = titleSeed + 1;
                  setTitleSeed(nextSeed);
                  const nextPlan = recommendSmartQuestions({
                    snapshots,
                    videos,
                    customTopic: customTopicHint,
                    seed: nextSeed,
                    count: 4,
                  });
                  if (nextPlan.suggestions[0]) {
                    setHookTitleInput(nextPlan.suggestions[0].title);
                    setSelectedSuggestionId(nextPlan.suggestions[0].id);
                  }
                }}
                className="min-h-[34px] rounded-xl border border-slate-200 dark:border-slate-700 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Andere ideeën
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Formule: <span className="font-mono text-slate-700 dark:text-slate-200">How To [4–6 woorden] (Without [max 3 woorden])</span>
              </label>
              <input
                type="text"
                value={hookTitleInput}
                onChange={(e) => {
                  setHookTitleInput(e.target.value);
                  setSelectedSuggestionId(null);
                }}
                placeholder="How To Make Them Chase You (Without Playing Games)"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white"
              />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                {titleCheck.valid ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Perfect formaat ({titleCheck.actionWords} woorden + Without {titleCheck.withoutWords} woorden)
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">
                    {titleCheck.issues[0]}
                  </span>
                )}
                {inputDuplicateMatch && (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Lijkt sterk ({Math.round(inputDuplicateMatch.similarity * 100)}%) op &ldquo;{inputDuplicateMatch.matchedTitle}&rdquo;
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {hookSuggestions.map((preset: SmartSuggestion) => {
                const active = preset.title === hookTitleInput;
                const badgeCls =
                  preset.strategy === 'winnend'
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : preset.strategy === 'experiment'
                      ? 'bg-violet-50 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300 border-violet-200 dark:border-violet-800'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setHookTitleInput(preset.title);
                      setSelectedSuggestionId(preset.id);
                    }}
                    className={`rounded-xl border p-3.5 text-left transition-colors space-y-1.5 ${
                      active
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {preset.themeLabel}
                      </span>
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${badgeCls}`}>
                        {preset.strategyLabel}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white leading-snug">
                      {preset.unansweredQuestion}
                    </p>
                    <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 leading-snug">
                      {preset.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5">
                      {preset.explanation}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <ImageIcon className="h-4 w-4 text-amber-500" />
                Korte tekst op thumbnail:
              </span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {shortThumbPreview || hookTitleInput}
              </span>
            </div>

            <div className="space-y-1">
              <input
                type="text"
                value={customTopicHint}
                onChange={(e) => setCustomTopicHint(e.target.value)}
                placeholder="Optioneel eigen Engels onderwerp (4–6 woorden, bijv. Stay Calm During Arguments)"
                className="w-full min-h-[38px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-transparent px-3 text-xs text-slate-700 dark:text-slate-200"
              />
              {smartPlan.customMatchWarning && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{smartPlan.customMatchWarning}</span>
                </p>
              )}
            </div>
          </section>

          {/* Stap 4: Maken & melding */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-lg">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                  4
                </span>
                Script, thumbnail &amp; video maken
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daarna keur je goed of af bij <strong>Goedkeuren</strong> en kies je één van de <strong>3 beste Nederlandse tijden</strong> (of zelf kiezen).
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  WhatsApp-melding zodra klaar (via GitHub Secrets)
                </span>
                {browserNotifyState === 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestBrowserNotify()}
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-[#F4E34A] hover:underline"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Zet browsermelding aan
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleCreateGoalShort()}
              className="min-h-[46px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {generating ? 'Bezig met maken…' : 'Maak video'}
            </button>
          </section>
        </div>
      )}

      {subTab === 'approve' && (
        <ApprovalQueue
          supabase={supabase}
          userId={userId}
          localOnly={localOnly}
          videos={videos}
          insights={insights}
          availableTopics={topicsText.split('\n').map((t) => t.trim()).filter(Boolean)}
          onRefreshVideos={onRefreshVideos}
          onOpenEditor={onOpenEditor}
          onRecordManualMetrics={handleRecordApprovalManualMetrics}
        />
      )}

      {subTab === 'settings' && (
        <>
          {missingTables && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Database className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Voer éénmalig de bijgewerkte SQL uit in Supabase → SQL Editor om de tabellen{' '}
                  <code className="font-mono">autopilot_settings</code> en{' '}
                  <code className="font-mono">youtube_analytics_snapshots</code> aan te maken.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="min-h-[38px] rounded-xl bg-amber-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-xs font-semibold px-3.5 py-2 inline-flex items-center gap-1.5"
              >
                {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSql ? 'SQL gekopieerd' : 'Kopieer SQL'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Linkerkolom: Kanaal-data & Instellingen */}
            <div className="lg:col-span-2 space-y-6">
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-slate-500" />
                    YouTube-statistieken &amp; Studio CSV
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowImportPanel((v) => !v)}
                    className="min-h-[32px] rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                  >
                    {showImportPanel ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    {showImportPanel ? 'Sluit invoer' : 'Studio-data toevoegen / CSV'}
                  </button>
                </div>

                {showImportPanel && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Upload een CSV-export uit YouTube Studio (Analyse → Geavanceerde modus → Exporteren) of voeg handmatig een Short toe.
                      </p>
                      <label className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                        <Upload className="h-3.5 w-3.5" />
                        Kies Studio CSV
                        <input
                          type="file"
                          accept=".csv,text/csv,.tsv"
                          className="sr-only"
                          onChange={(e) => {
                            void handleCsvFileChange(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                      <label className="sm:col-span-3 space-y-1">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Videotitel</span>
                        <input
                          type="text"
                          value={manualTitle}
                          onChange={(e) => setManualTitle(e.target.value)}
                          placeholder="Bijv. How To Be Fun To Talk To"
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs"
                        />
                      </label>
                      <label className="sm:col-span-1 space-y-1">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Duur (s)</span>
                        <input
                          type="text"
                          value={manualDuration}
                          onChange={(e) => setManualDuration(e.target.value)}
                          placeholder="28"
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono"
                        />
                      </label>
                      <label className="sm:col-span-1 space-y-1">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Views</span>
                        <input
                          type="text"
                          value={manualViews}
                          onChange={(e) => setManualViews(e.target.value)}
                          placeholder="1200"
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono"
                        />
                      </label>
                      <label className="sm:col-span-1 space-y-1">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Engaged</span>
                        <input
                          type="text"
                          value={manualEngaged}
                          onChange={(e) => setManualEngaged(e.target.value)}
                          placeholder="850"
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono"
                        />
                      </label>
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Gem. bekeken % (APV)</span>
                        <input
                          type="text"
                          value={manualApv}
                          onChange={(e) => setManualApv(e.target.value)}
                          placeholder="88,5"
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono"
                        />
                      </label>
                      <label className="sm:col-span-2 space-y-1">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Blijven kijken % (Studio)</span>
                        <input
                          type="text"
                          value={manualViewedPct}
                          onChange={(e) => setManualViewedPct(e.target.value)}
                          placeholder="72,0"
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono"
                        />
                      </label>
                      <div className="sm:col-span-2 flex items-end">
                        <button
                          type="button"
                          onClick={() => void handleAddManualMetric()}
                          className="w-full min-h-[38px] rounded-lg bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-xs font-semibold px-3 hover:opacity-90"
                        >
                          Voeg Short toe
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {loading ? (
                  <p className="text-xs text-slate-400">Laden…</p>
                ) : snapshots.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nog geen Shorts-cijfers opgeslagen. Zodra je YouTube-koppeling draait of je een CSV importeert, verschijnen ze hier.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {snapshots.map((s) => (
                      <div key={s.videoId} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-medium text-slate-800 dark:text-slate-100">{s.title}</span>
                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span>{s.durationSec}s</span>
                          <span>{(s.engagedViews ?? s.views).toLocaleString('nl-NL')}</span>
                          <span className="w-12 text-right">
                            {s.avgViewPercentage !== undefined ? `${s.avgViewPercentage}%` : '—'}
                          </span>
                          <button
                            type="button"
                            title="Verwijder uit analyse"
                            onClick={() => void handleRemoveSnapshot(s.videoId)}
                            className="text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Autopilot-instellingen (vaste stem &amp; schema)
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">Autopilot aan</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Automatisch maken &amp; renderen</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enabled}
                      onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
                      className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">Direct posten na goedkeuring</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Zonder je akkoord nooit openbaar</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.autoPublish}
                      onChange={(e) => setSettings((s) => ({ ...s, autoPublish: e.target.checked }))}
                      className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Taal van script &amp; ondertiteling</span>
                    <select
                      value={settings.language}
                      onChange={(e) => {
                        const nextLang = e.target.value === 'nl' ? 'nl' : 'en';
                        setSettings((s) => ({
                          ...s,
                          language: nextLang,
                          lockedVoice: nextLang === 'en'
                            ? (s.lockedVoice.startsWith('en-') ? s.lockedVoice : 'en-US-AndrewNeural')
                            : (s.lockedVoice.startsWith('nl-') ? s.lockedVoice : 'nl-NL-FennaNeural'),
                        }));
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    >
                      <option value="en">Engels (standaard voor bereik)</option>
                      <option value="nl">Nederlands</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Vaste kanaalstem</span>
                    <select
                      value={settings.lockedVoice}
                      onChange={(e) => {
                        const nextVoice = e.target.value;
                        const nextLang = nextVoice.startsWith('en-') ? 'en' : 'nl';
                        setSettings((s) => ({ ...s, lockedVoice: nextVoice, language: nextLang }));
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    >
                      {EDGE_TTS_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Shorts per dag</span>
                    <select
                      value={settings.shortsPerDay}
                      onChange={(e) => setSettings((s) => ({ ...s, shortsPerDay: Number(e.target.value) }))}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    >
                      <option value={1}>1 Short per dag</option>
                      <option value={2}>2 Shorts per dag</option>
                      <option value={3}>3 Shorts per dag</option>
                    </select>
                  </label>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.loopEndings}
                    onChange={(e) => setSettings((s) => ({ ...s, loopEndings: e.target.checked }))}
                    className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                  />
                  <span>Naadloze loop-eindes gebruiken</span>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Onderwerpenlijst (1 per regel)</span>
                  <textarea
                    rows={4}
                    value={topicsText}
                    onChange={(e) => setTopicsText(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-xs leading-relaxed"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Opslaan…' : 'Instellingen opslaan'}
                  </button>
                </div>
              </section>
            </div>

            {/* Rechterkolom: WhatsApp + snelkoppeling naar Setup */}
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  WhatsApp-melding (als video klaar is)
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Zodra een Short klaarstaat voor goedkeuring stuurt GitHub Actions automatisch een WhatsApp-bericht als je deze secrets toevoegt:
                </p>
                <ul className="space-y-1 text-[11px] font-mono text-slate-700 dark:text-slate-200">
                  <li>• WHATSAPP_PHONE</li>
                  <li>• WHATSAPP_CALLMEBOT_APIKEY</li>
                </ul>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  (Gratis via CallMeBot, of gebruik een eigen <span className="font-mono">WHATSAPP_WEBHOOK_URL</span> secret.)
                </p>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
