import { useEffect, useMemo, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { EXPLAINER_VIDEOS_SETUP_SQL, upsertLocalVideo } from '@/lib/localVideos';
import {
  calculateFactBasedDuration,
  generateGoalShortDraft,
} from '@/scene/goalPlanner';
import {
  PSYCHOLOGY_THEMES,
  recommendSmartQuestions,
  SmartSuggestion,
} from '@/scene/psychologyEngine';
import { buildSceneTimeline, sanitizeBeats } from '@/scene/timeline';
import {
  analyzeChannelPerformance,
  auditShortRetention,
  AutopilotSettings,
  DEFAULT_AUTOPILOT_SETTINGS,
  HookType,
  RetentionCurvePoint,
  ViralShortDraft,
  YoutubeShortMetric,
} from '@/scene/viralEngine';
import {
  applyUnspokenStyleToBeats,
  loadUnspokenStyleProfile,
  MOTION_PALETTES,
  paceToVideoTempo,
  saveUnspokenStyleProfile,
  UnspokenStylePace,
  UnspokenStylePalette,
  UnspokenStyleProfile,
  UnspokenVisualMode,
} from '@/scene/hyperMotion';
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
import { Beat, EDGE_TTS_VOICES, ExplainerVideoRow } from '@/scene/types';
import ApprovalQueue from './ApprovalQueue';
import CustomThumbnailCard from './CustomThumbnailCard';
import VideoPreviewPlayer from './VideoPreviewPlayer';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Copy,
  Database,
  Lightbulb,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  userId: string;
  localOnly: boolean;
  videos: ExplainerVideoRow[];
  onRefreshVideos: () => Promise<void>;
  onOpenEditor: (id: string) => void;
  onOpenSetup?: () => void;
  onSaveAutopilotDraft?: (draft: ViralShortDraft) => Promise<ExplainerVideoRow>;
  onQueueAutopilotVideo?: (video: ExplainerVideoRow) => Promise<'queued' | 'local'>;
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

function scoreBadgeClass(score: number, isTop: boolean): string {
  if (isTop) {
    return 'bg-[#07080c] text-[#F4E34A] dark:bg-[#F4E34A] dark:text-[#07080c]';
  }
  if (score >= 88) {
    return 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300';
  }
  return 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200';
}

export default function AutopilotDashboard({
  supabase,
  userId,
  localOnly,
  videos,
  onRefreshVideos,
  onOpenEditor,
  onOpenSetup,
  onSaveAutopilotDraft,
  onQueueAutopilotVideo,
  onCreateShortFromDraft,
}: Props) {
  const [subTab, setSubTab] = useState<'ideas' | 'approve' | 'settings'>('ideas');
  const [titleSeed, setTitleSeed] = useState(0);
  const [customTopicHint, setCustomTopicHint] = useState('');

  const [settings, setSettings] = useState<AutopilotSettings>(DEFAULT_AUTOPILOT_SETTINGS);
  const [topicsText, setTopicsText] = useState(DEFAULT_AUTOPILOT_SETTINGS.topics.join('\n'));
  const [snapshots, setSnapshots] = useState<YoutubeShortMetric[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [missingTables, setMissingTables] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const [manualTitle, setManualTitle] = useState('');
  const [manualDuration, setManualDuration] = useState('24');
  const [manualViews, setManualViews] = useState('');
  const [manualEngaged, setManualEngaged] = useState('');
  const [manualApv, setManualApv] = useState('');
  const [manualViewedPct, setManualViewedPct] = useState('');
  const [runningAnalysis, setRunningAnalysis] = useState(false);

  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<ExplainerVideoRow | null>(null);
  const [previewScore, setPreviewScore] = useState<number | null>(null);
  const [queuing, setQueuing] = useState(false);
  const [queuedDone, setQueuedDone] = useState(false);
  const [myStyle, setMyStyle] = useState<UnspokenStyleProfile>(() => loadUnspokenStyleProfile(userId));
  const [styleSavedBadge, setStyleSavedBadge] = useState(false);
  const [freeTopic, setFreeTopic] = useState('');
  const [generatingFreeVideo, setGeneratingFreeVideo] = useState(false);
  const [showSceneCode, setShowSceneCode] = useState(false);
  const [sceneCodeDraft, setSceneCodeDraft] = useState('');
  const [sceneCodeError, setSceneCodeError] = useState<string | null>(null);

  useEffect(() => {
    setSceneCodeError(null);
    if (previewVideo && Array.isArray(previewVideo.beats)) {
      setSceneCodeDraft(JSON.stringify(previewVideo.beats, null, 2));
    } else {
      setSceneCodeDraft('');
      setShowSceneCode(false);
    }
  }, [previewVideo]);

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
            lockedVoice: String(d.locked_voice || '').startsWith('en-') ? String(d.locked_voice) : 'en-US-AndrewNeural',
            language: 'en',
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
        }
        if (Array.isArray(snapRes.data)) {
          const { mapped } = mapSnapshotRows(snapRes.data as Record<string, unknown>[]);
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
  const factDuration = useMemo(
    () => calculateFactBasedDuration(insights, snapshots),
    [insights, snapshots],
  );

  const smartPlan = useMemo(
    () =>
      recommendSmartQuestions({
        snapshots,
        videos,
        customTopic: customTopicHint,
        seed: titleSeed,
        count: 6,
      }),
    [snapshots, videos, customTopicHint, titleSeed],
  );

  const rankedIdeas = useMemo(
    () => [...smartPlan.suggestions].sort((a, b) => b.viralScore - a.viralScore),
    [smartPlan.suggestions],
  );

  const previewBeats: Beat[] = useMemo(
    () => (Array.isArray(previewVideo?.beats) ? (previewVideo.beats as Beat[]) : []),
    [previewVideo],
  );

  const previewTimeline = useMemo(
    () =>
      buildSceneTimeline(
        previewBeats,
        previewVideo?.tempo === 'rustig' || previewVideo?.tempo === 'snel' ? previewVideo.tempo : 'snel',
      ),
    [previewBeats, previewVideo?.tempo],
  );

  async function handleRunAnalysis() {
    setError(null);
    setMessage(null);
    setRunningAnalysis(true);
    try {
      const localSnaps = readLocalSnapshots(userId);
      if (!supabase || localOnly) {
        setSnapshots(localSnaps);
        setMessage(
          localSnaps.length > 0
            ? `Scores bijgewerkt op basis van ${localSnaps.length} Shorts.`
            : 'Scores staan klaar. Upload eventueel Studio-cijfers onder Instellingen.',
        );
        return;
      }

      const fnRes = await supabase.functions.invoke<{
        ok?: boolean;
        fetchedAt?: string;
        count?: number;
        apvCount?: number;
        curveCount?: number;
        analyticsWarning?: string | null;
        rows?: Record<string, unknown>[];
      }>('youtube-analysis', { body: {} });

      if (!fnRes.error && fnRes.data?.ok && Array.isArray(fnRes.data.rows)) {
        const { mapped } = mapSnapshotRows(fnRes.data.rows);
        const merged = mergeYoutubeMetrics(localSnaps, mapped);
        setSnapshots(merged);
        writeLocalSnapshots(userId, merged);
        setMessage(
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
          if (edgeMsg) throw new Error(edgeMsg);
        }
      }

      const snapRes = await supabase
        .from('youtube_analytics_snapshots')
        .select('*')
        .eq('user_id', userId)
        .order('views', { ascending: false })
        .limit(50);
      if (snapRes.error) throw new Error(snapRes.error.message);

      const { mapped } = mapSnapshotRows((snapRes.data ?? []) as Record<string, unknown>[]);
      const merged = mergeYoutubeMetrics(localSnaps, mapped);
      setSnapshots(merged);
      setMessage(
        edgeNotDeployed
          ? 'Directe YouTube-koppeling nog niet actief; lokale scores zijn bijgewerkt.'
          : `Scores ververst (${merged.length} Shorts).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analyse verversen mislukt.');
    } finally {
      setRunningAnalysis(false);
    }
  }

  async function handleAssembleIdea(idea: SmartSuggestion) {
    setError(null);
    setMessage(null);
    setQueuedDone(false);
    setGeneratingId(idea.id);
    try {
      const rawDraft = generateGoalShortDraft({
        hookTitle: idea.title,
        goalViews: 1_000_000,
        duration: factDuration,
        settings: {
          ...settings,
          language: 'en',
          lockedVoice: settings.lockedVoice.startsWith('en-') ? settings.lockedVoice : 'en-GB-RyanNeural',
        },
        variantSeed: idea.variantSeed,
        theme: idea.theme,
        blueprint: idea.blueprint,
      });

      const styledBeats = applyUnspokenStyleToBeats(rawDraft.beats, myStyle);
      const styledTempo = paceToVideoTempo(myStyle.pace);
      const draft: ViralShortDraft = {
        ...rawDraft,
        tempo: styledTempo,
        beats: styledBeats,
        audit: auditShortRetention(rawDraft.title, styledBeats, styledTempo, 18, 48),
      };

      if (onSaveAutopilotDraft) {
        const created = await onSaveAutopilotDraft(draft);
        setPreviewVideo(created);
        setPreviewScore(idea.viralScore);
      } else {
        await onCreateShortFromDraft(draft);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kon de video niet samenstellen.');
    } finally {
      setGeneratingId(null);
    }
  }

  async function handleApplySceneCode() {
    if (!previewVideo) return;
    setSceneCodeError(null);
    setError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(sceneCodeDraft);
    } catch {
      setSceneCodeError('Ongeldige JSON-syntaxis in scene-code.');
      return;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      setSceneCodeError('De scene-code moet een JSON-lijst met minstens 1 beat zijn.');
      return;
    }
    const rawCleaned = sanitizeBeats(parsed);
    if (rawCleaned.length === 0) {
      setSceneCodeError('Geen geldige scènes gevonden in de aangepaste code.');
      return;
    }
    const cleanedBeats = rawCleaned.map((b) => {
      if (myStyle.visualMode !== 'motion_graphics' || !b.motionCard) return b;
      const next = { ...b };
      delete next.sceneImageId;
      next.stylePalette = b.motionCard.palette ?? b.stylePalette ?? myStyle.palette;
      next.motionCard = {
        ...b.motionCard,
        variant: b.motionCard.variant ?? 'full_card',
        palette: b.motionCard.palette ?? b.stylePalette ?? myStyle.palette,
      };
      return next;
    });
    const nextScript = cleanedBeats.map((b) => b.say).filter(Boolean).join(' ') || previewVideo.script;
    const nextRow: ExplainerVideoRow = {
      ...previewVideo,
      beats: cleanedBeats,
      script: nextScript,
    };

    try {
      if (supabase && !localOnly) {
        await supabase
          .from('explainer_videos')
          .update({ beats: cleanedBeats, script: nextScript })
          .eq('id', previewVideo.id);
      } else {
        upsertLocalVideo({
          id: previewVideo.id,
          userId,
          title: previewVideo.title,
          script: nextScript,
          format: previewVideo.format,
          targetSeconds: previewVideo.target_seconds,
          tempo: previewVideo.tempo,
          voice: previewVideo.voice,
          musicPath: previewVideo.music_path,
          beats: cleanedBeats,
          renderProgress: previewVideo.render_progress,
        });
      }
      await onRefreshVideos();
    } catch {
      /* houd lokale preview bijgewerkt ook als database-opslag faalt */
    }
    setPreviewVideo(nextRow);
    setMessage('Scene-code bijgewerkt en direct in de video geladen.');
  }

  function updateMyStyle(patch: Partial<UnspokenStyleProfile>) {
    setMyStyle((prev) => {
      const next = saveUnspokenStyleProfile(userId, { ...prev, ...patch });
      return next;
    });
    setStyleSavedBadge(true);
    window.setTimeout(() => setStyleSavedBadge(false), 1800);
  }

  async function handleGenerateFreeVideo() {
    const cleanTopic = freeTopic.trim();
    if (cleanTopic.length < 4) {
      setError('Typ eerst een onderwerp (minstens 4 tekens).');
      return;
    }
    setError(null);
    setMessage(null);
    setQueuedDone(false);
    setGeneratingFreeVideo(true);
    try {
      const resp = await fetch('/api/unspoken/generate-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          styleProfile: {
            ...myStyle,
            voice: settings.lockedVoice || myStyle.voice || 'en-GB-RyanNeural',
          },
          targetSeconds: 32,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(
          typeof data?.error === 'string' && data.error.trim()
            ? data.error
            : `Gratis video genereren mislukt (HTTP ${resp.status}).`,
        );
      }
      const beats = Array.isArray(data.beats) ? (data.beats as Beat[]) : [];
      const tempo = data.tempo === 'rustig' || data.tempo === 'snel' ? data.tempo : 'normaal';
      const title = String(data.title || cleanTopic).trim();
      const draft: ViralShortDraft = {
        title,
        script: String(data.script || beats.map((b) => b.say).join(' ')),
        description: String(data.description || ''),
        tags: Array.isArray(data.tags) ? data.tags : ['psychology', 'shorts'],
        format: '9:16',
        tempo,
        voice: String(data.voice || myStyle.voice || 'en-GB-RyanNeural'),
        musicPath: settings.musicMode || 'auto:auto',
        beats,
        audit: auditShortRetention(title, beats, tempo, 18, 48),
      };
      if (onSaveAutopilotDraft) {
        const created = await onSaveAutopilotDraft(draft);
        setPreviewVideo(created);
        setPreviewScore(draft.audit.totalScore);
      } else {
        await onCreateShortFromDraft(draft);
      }
      setMessage(`Gratis video gemaakt met My Style (${myStyle.visualMode}, ${MOTION_PALETTES[myStyle.palette].label}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gratis video genereren is mislukt.');
    } finally {
      setGeneratingFreeVideo(false);
    }
  }

  async function handlePushPreviewToQueue() {
    if (!previewVideo) return;
    setError(null);
    setMessage(null);
    setQueuing(true);
    try {
      if (onQueueAutopilotVideo) {
        const res = await onQueueAutopilotVideo(previewVideo);
        setQueuedDone(true);
        if (res === 'queued') {
          setMessage(`‘${previewVideo.title}’ staat in de wachtrij en wordt nu gerenderd.`);
        } else {
          setMessage(`‘${previewVideo.title}’ is opgeslagen in je concepten en staat klaar.`);
        }
      } else {
        setQueuedDone(true);
        setMessage(`‘${previewVideo.title}’ is opgeslagen.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'In wachtrij zetten mislukt.');
    } finally {
      setQueuing(false);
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
      language: 'en',
      lockedVoice: settings.lockedVoice.startsWith('en-') ? settings.lockedVoice : 'en-US-AndrewNeural',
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
        setError(`Kon instellingen niet opslaan: ${upErr.message}`);
        setSaving(false);
        return;
      }
      setMessage('Instellingen opgeslagen.');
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
        setMessage(`${feedbackLabel} (lokaal opgeslagen).`);
        return;
      }
      setMessage(`${feedbackLabel}.`);
      return;
    }
    setMessage(`${feedbackLabel} (lokaal opgeslagen).`);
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
    await persistMetrics([nextMetric], `Cijfers voor "${payload.title}" opgeslagen`);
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
        setError('Geen geldige Shorts-rijen gevonden in deze CSV.');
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
    <div className="space-y-5">
      {/* Strakke bovenbalk */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setSubTab('ideas')}
            className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              subTab === 'ideas'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            1. Kies idee
          </button>
          <button
            type="button"
            onClick={() => setSubTab('approve')}
            className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              subTab === 'approve'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>2. Wachtrij</span>
            {reviewCount > 0 && (
              <span className="rounded-md bg-amber-500 text-black px-1.5 py-0.5 text-[10px] font-bold">
                {reviewCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              subTab === 'settings'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Instellingen
          </button>
        </div>

        <button
          type="button"
          disabled={runningAnalysis}
          onClick={() => void handleRunAnalysis()}
          className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${runningAnalysis ? 'animate-spin' : ''}`} />
          {runningAnalysis ? 'Scores verversen…' : 'Ververs scores'}
        </button>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {message}
          </span>
          {queuedDone && (
            <button
              type="button"
              onClick={() => setSubTab('approve')}
              className="font-semibold underline shrink-0"
            >
              Bekijk wachtrij →
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: KIES VIRAL IDEE -> VIDEO SAMENSTELLEN -> INLINE BEKIJKEN VOOR WACHTRIJ */}
      {subTab === 'ideas' && (
        previewVideo ? (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewVideo(null);
                    setQueuedDone(false);
                  }}
                  className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Ander idee
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {previewScore !== null && (
                      <span className="rounded-md bg-[#07080c] text-[#F4E34A] dark:bg-[#F4E34A] dark:text-[#07080c] px-2 py-0.5 text-[11px] font-mono font-bold shrink-0">
                        Score {previewScore}/100
                      </span>
                    )}
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {previewVideo.title}
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    {previewTimeline.totalSeconds.toFixed(1)}s · {previewBeats.length} beats · {settings.loopEndings ? 'Naadloze loop' : 'Los einde'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenEditor(previewVideo.id)}
                  className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Bewerk in editor
                </button>
                <button
                  type="button"
                  disabled={queuing || queuedDone}
                  onClick={() => void handlePushPreviewToQueue()}
                  className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {queuedDone ? <Check className="h-4 w-4" /> : <Send className="h-3.5 w-3.5" />}
                  {queuing ? 'In wachtrij zetten…' : queuedDone ? 'Staat in wachtrij' : 'Zet in wachtrij'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Video preview speler */}
              <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Play className="h-3.5 w-3.5 text-slate-500" />
                  Bekijk video
                </h3>
                <VideoPreviewPlayer
                  title={previewVideo.title || 'unspoken-video'}
                  format={previewVideo.format === '16:9' ? '16:9' : '9:16'}
                  beats={previewBeats}
                  tempo={previewVideo.tempo === 'rustig' || previewVideo.tempo === 'snel' ? previewVideo.tempo : 'snel'}
                  voiceoverUrl={null}
                  whisperWords={[]}
                />
              </div>

              {/* Script per beat / Scene-code JSON + Thumbnail maker */}
              <div className="lg:col-span-7 space-y-5">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                      Gecodeerde scènes ({previewBeats.length} beats)
                    </h3>
                    <button
                      type="button"
                      data-testid="toggle-scene-code-button"
                      onClick={() => setShowSceneCode((v) => !v)}
                      className="min-h-[32px] rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      {showSceneCode ? 'Toon tekstregels' : 'Bekijk / bewerk scene-code'}
                    </button>
                  </div>

                  {showSceneCode ? (
                    <div className="space-y-2.5">
                      <textarea
                        value={sceneCodeDraft}
                        onChange={(e) => setSceneCodeDraft(e.target.value)}
                        rows={11}
                        spellCheck={false}
                        aria-label="Scene-code JSON"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 text-slate-100 p-3 font-mono text-[11px] leading-relaxed"
                      />
                      {sceneCodeError && (
                        <p className="text-xs text-red-600 dark:text-red-400">{sceneCodeError}</p>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Pas tekst, <code className="font-mono">motionCard.kind</code> of palet direct in code aan.
                        </span>
                        <button
                          type="button"
                          data-testid="apply-scene-code-button"
                          onClick={() => void handleApplySceneCode()}
                          className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3.5 text-xs font-bold shrink-0"
                        >
                          Pas code toe
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto pr-1">
                      {previewBeats.map((b, idx) => {
                        const bubbleText = b.speechBubbles?.[0]?.text;
                        return (
                          <div key={idx} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3 text-xs">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="font-mono text-[11px] text-slate-400 shrink-0 w-5 pt-0.5">
                                {idx + 1}.
                              </span>
                              <div className="min-w-0">
                                <p className="text-slate-900 dark:text-slate-100 leading-snug">{b.say}</p>
                                {b.motionCard && (
                                  <span className="mt-1 inline-block rounded bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                                    {b.motionCard.kind} · {b.motionCard.palette ?? b.stylePalette ?? 'studio_light'}
                                  </span>
                                )}
                              </div>
                            </div>
                            {bubbleText && (
                              <span className="shrink-0 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-200 max-w-[44%] truncate">
                                “{bubbleText}”
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <CustomThumbnailCard
                    title={previewVideo.title || 'Nieuwe Short'}
                    script={previewVideo.script || ''}
                    format={previewVideo.format === '16:9' ? '16:9' : '9:16'}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Stap 3 & 4: Gratis Code-naar-Video Studio (My Style -> Typ onderwerp -> Video) */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-violet-500" />
                    Gratis Studio · My Style (€0/mnd)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    100% gecodeerde animaties (geen illustraties nodig) · Onbeperkt &amp; €0/mnd · Direct te downloaden als video.
                  </p>
                </div>
                {styleSavedBadge && (
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                    <Check className="h-3.5 w-3.5" />
                    My Style opgeslagen
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Beeldstijl
                  </span>
                  <select
                    value={myStyle.visualMode}
                    onChange={(e) => updateMyStyle({ visualMode: e.target.value as UnspokenVisualMode })}
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-medium"
                  >
                    <option value="motion_graphics">Gecodeerde video (geen illustraties)</option>
                    <option value="hybrid">Hybride (illustraties + cards)</option>
                    <option value="illustrated">Alleen 15 illustraties</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Kleurenpalet
                  </span>
                  <select
                    value={myStyle.palette}
                    onChange={(e) => updateMyStyle({ palette: e.target.value as UnspokenStylePalette })}
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-medium"
                  >
                    <option value="studio_light">Studio Light (HyperFrames-stijl)</option>
                    <option value="violet_glass">Violet Glass</option>
                    <option value="noir_amber">Noir Amber (klassiek)</option>
                    <option value="midnight_gold">Midnight Gold</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Tempo
                  </span>
                  <select
                    value={myStyle.pace}
                    onChange={(e) => updateMyStyle({ pace: e.target.value as UnspokenStylePace })}
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-medium"
                  >
                    <option value="snappy">Snel (Shorts)</option>
                    <option value="cinematic">Cinematic</option>
                    <option value="calm">Rustig</option>
                  </select>
                </label>

                <div className="flex flex-col justify-end">
                  <label className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={myStyle.enableCinematicFx}
                      onChange={(e) => updateMyStyle({ enableCinematicFx: e.target.checked })}
                      className="rounded"
                    />
                    <span>Dip-to-black &amp; SFX</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                <input
                  type="text"
                  value={freeTopic}
                  onChange={(e) => setFreeTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !generatingFreeVideo) {
                      void handleGenerateFreeVideo();
                    }
                  }}
                  placeholder="Stap 4: Typ je onderwerp (bijv. Why silence commands instant respect)…"
                  className="flex-1 min-w-[240px] min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-sm"
                />
                <button
                  type="button"
                  disabled={generatingFreeVideo}
                  onClick={() => void handleGenerateFreeVideo()}
                  className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 shrink-0"
                >
                  {generatingFreeVideo ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {generatingFreeVideo ? 'Video maken…' : 'Maak gratis video'}
                </button>
              </div>
            </div>

            {/* Compacte filter- & vernieuwbalk */}
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={customTopicHint}
                onChange={(e) => setCustomTopicHint(e.target.value)}
                placeholder="Eigen onderwerp (optioneel)…"
                className="flex-1 min-w-[220px] min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setTitleSeed((s) => s + 1)}
                className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Nieuwe ideeën
              </button>
            </div>

            {smartPlan.customMatchWarning && (
              <p className="text-xs text-amber-700 dark:text-amber-300 px-1">
                {smartPlan.customMatchWarning}
              </p>
            )}

            {/* Gesorteerde lijst met virale ideeën & score */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {rankedIdeas.map((idea, idx) => {
                const isTop = idx === 0;
                const isBuilding = generatingId === idea.id;
                const themeMeta = PSYCHOLOGY_THEMES[idea.theme];
                return (
                  <div
                    key={idea.id}
                    className={`p-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 transition-colors ${
                      isTop ? 'bg-amber-50/40 dark:bg-amber-950/15' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div
                        className={`rounded-xl px-2.5 py-1.5 text-center shrink-0 min-w-[64px] ${scoreBadgeClass(
                          idea.viralScore,
                          isTop,
                        )}`}
                      >
                        <div className="text-sm font-mono font-bold tabular-nums leading-none">
                          {idea.viralScore}
                        </div>
                        <div className="text-[9px] uppercase tracking-wider opacity-75 mt-0.5">
                          /100
                        </div>
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isTop && (
                            <span className="rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-bold">
                              Beste score
                            </span>
                          )}
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {themeMeta?.shortLabel ?? idea.themeLabel}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                          {idea.title}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={generatingId !== null}
                      onClick={() => void handleAssembleIdea(idea)}
                      className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {isBuilding ? 'Samenstellen…' : 'Maak & bekijk'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )
      )}

      {/* TAB 2: WACHTRIJ & GOEDKEURING */}
      {subTab === 'approve' && (
        <ApprovalQueue
          supabase={supabase}
          userId={userId}
          localOnly={localOnly}
          videos={videos}
          insights={insights}
          snapshots={snapshots}
          lockedVoice={settings.lockedVoice}
          onRefreshVideos={onRefreshVideos}
          onOpenEditor={onOpenEditor}
          onOpenSetup={onOpenSetup}
          onRecordManualMetrics={handleRecordApprovalManualMetrics}
        />
      )}

      {/* TAB 3: COMPACTE INSTELLINGEN */}
      {subTab === 'settings' && (
        <div className="space-y-5">
          {missingTables && !localOnly && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-amber-900 dark:text-amber-200 inline-flex items-center gap-2">
                <Database className="h-4 w-4 shrink-0" />
                Voer éénmalig de SQL uit in Supabase om autopilot-instellingen op te slaan.
              </span>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="min-h-[36px] rounded-xl bg-amber-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-xs font-semibold px-3 inline-flex items-center gap-1.5"
              >
                {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSql ? 'Gekopieerd' : 'Kopieer SQL'}
              </button>
            </div>
          )}

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Autopilot-instellingen
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">Autopilot aan</span>
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
                  className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">Direct posten na goedkeuring</span>
                <input
                  type="checkbox"
                  checked={settings.autoPublish}
                  onChange={(e) => setSettings((s) => ({ ...s, autoPublish: e.target.checked }))}
                  className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Vaste kanaalstem</span>
                <select
                  value={settings.lockedVoice.startsWith('en-') ? settings.lockedVoice : 'en-US-AndrewNeural'}
                  onChange={(e) => setSettings((s) => ({ ...s, lockedVoice: e.target.value, language: 'en' }))}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                >
                  {EDGE_TTS_VOICES.filter((v) => v.id.startsWith('en-')).map((v) => (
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
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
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
                rows={3}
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
                className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Opslaan…' : 'Opslaan'}
              </button>
            </div>
          </section>

          <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-100 select-none">
              YouTube Studio-data / CSV ({snapshots.length})
            </summary>
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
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

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Videotitel"
                  className="sm:col-span-3 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 text-xs"
                />
                <input
                  type="text"
                  value={manualDuration}
                  onChange={(e) => setManualDuration(e.target.value)}
                  placeholder="Duur (s)"
                  className="sm:col-span-1 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 text-xs font-mono"
                />
                <input
                  type="text"
                  value={manualViews}
                  onChange={(e) => setManualViews(e.target.value)}
                  placeholder="Views"
                  className="sm:col-span-1 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => void handleAddManualMetric()}
                  className="sm:col-span-1 min-h-[36px] rounded-lg bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-xs font-semibold px-3 inline-flex items-center justify-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Voeg toe
                </button>
              </div>

              {!loading && snapshots.length > 0 && (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {snapshots.map((s) => (
                    <div key={s.videoId} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-slate-800 dark:text-slate-100">{s.title}</span>
                      <div className="flex items-center gap-2 shrink-0 font-mono text-slate-500">
                        <span>{s.views.toLocaleString('nl-NL')}</span>
                        <button
                          type="button"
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
            </div>
          </details>

          <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 select-none">
              <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
              WhatsApp-melding instellen
            </summary>
            <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Secrets in GitHub: WHATSAPP_PHONE · WHATSAPP_CALLMEBOT_APIKEY (of WHATSAPP_WEBHOOK_URL)
            </p>
          </details>
        </div>
      )}
    </div>
  );
}
