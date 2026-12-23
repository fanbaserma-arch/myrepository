import { useEffect, useMemo, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { EXPLAINER_VIDEOS_SETUP_SQL } from '@/lib/localVideos';
import {
  analyzeChannelPerformance,
  AutopilotSettings,
  DEFAULT_AUTOPILOT_SETTINGS,
  EvidenceLevel,
  generateViralShortDraft,
  HookType,
  RetentionCurvePoint,
  ViralShortDraft,
  YoutubeShortMetric,
} from '@/scene/viralEngine';
import { EDGE_TTS_VOICES, ExplainerVideoRow } from '@/scene/types';
import ApprovalQueue from './ApprovalQueue';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Database,
  Play,
  Rocket,
  Save,
  Sparkles,
  TrendingUp,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  userId: string;
  localOnly: boolean;
  videos: ExplainerVideoRow[];
  onRefreshVideos: () => Promise<void>;
  onOpenEditor: (id: string) => void;
  onCreateShortFromDraft: (draft: ViralShortDraft) => Promise<void>;
}

function localSettingsKey(userId: string): string {
  return `seriestudio_autopilot_${userId || 'local'}`;
}

const PHASE_LABELS: Record<'baseline' | 'testing' | 'optimizing', string> = {
  baseline: 'Basislijn (1–10)',
  testing: 'Testfase (11–30)',
  optimizing: 'Optimalisatie (30+)',
};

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
  onCreateShortFromDraft,
}: Props) {
  const [subTab, setSubTab] = useState<'approve' | 'settings'>('approve');
  const [settings, setSettings] = useState<AutopilotSettings>(DEFAULT_AUTOPILOT_SETTINGS);
  const [topicsText, setTopicsText] = useState(DEFAULT_AUTOPILOT_SETTINGS.topics.join('\n'));
  const [snapshots, setSnapshots] = useState<YoutubeShortMetric[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [missingTables, setMissingTables] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [quickTopic, setQuickTopic] = useState('');
  const [generating, setGenerating] = useState(false);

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

    if (!supabase || localOnly) {
      loadLocal();
      setSnapshots([]);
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
          .limit(30),
      ]);
      if (!active) return;

      if (cfgRes.error || snapRes.error) {
        const msg = `${cfgRes.error?.message ?? ''} ${snapRes.error?.message ?? ''}`.toLowerCase();
        if (msg.includes('does not exist') || msg.includes('pgrst205') || msg.includes('schema cache')) {
          setMissingTables(true);
        }
        loadLocal();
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
            lockedVoice: String(d.locked_voice || 'nl-NL-FennaNeural'),
            language: d.language === 'en' ? 'en' : 'nl',
            niche: String(d.niche || 'psychologie & gedrag'),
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
          const mapped: YoutubeShortMetric[] = snapRes.data.map((r: Record<string, unknown>) => {
            const ht = r.hook_type;
            const hookType: HookType | undefined =
              ht === 'claim_contrast' || ht === 'question_curiosity' || ht === 'story_situation'
                ? ht
                : undefined;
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
          setSnapshots(mapped);
        }
      }
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [supabase, userId, localOnly]);

  const insights = useMemo(() => analyzeChannelPerformance(snapshots), [snapshots]);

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
        target_min_sec: insights.hasSufficientData ? insights.bestDurationMinSec : nextSettings.targetMinSec,
        target_max_sec: insights.hasSufficientData ? insights.bestDurationMaxSec : nextSettings.targetMaxSec,
        music_mode: nextSettings.musicMode,
      });
      if (upErr) {
        setError(`Kon autopilot-instellingen niet in Supabase opslaan: ${upErr.message}`);
        setSaving(false);
        return;
      }
      setMessage('Autopilot-instellingen opgeslagen in Supabase. GitHub Actions gebruikt deze bij de volgende run.');
    } else {
      setMessage('Instellingen lokaal opgeslagen. Draai de SQL in Supabase om automatische runs te activeren.');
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

  async function handleQuickGenerate() {
    setError(null);
    setGenerating(true);
    try {
      const chosenTopic =
        quickTopic.trim() ||
        topicsText
          .split('\n')
          .map((t) => t.trim())
          .filter(Boolean)[0] ||
        'Waarom stilte mensen onzeker maakt';
      const draft = generateViralShortDraft(chosenTopic, settings, insights);
      await onCreateShortFromDraft(draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Genereren mislukt.');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Bot className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
            Autopilot &amp; YouTube Analyse (Shorts)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Volledig gratis zonder Colab: de GitHub Actions-worker analyseert echte YouTube-retentie,
            kiest het sterkste onderwerp, rendert de Short met vaste stem en selecteert automatisch de beste thumbnail.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('approve')}
            className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold border transition-colors ${
              subTab === 'approve'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] border-transparent'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Goedkeuren ({videos.filter((v) => v.status === 'ready' || v.status === 'draft').length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold border transition-colors ${
              subTab === 'settings'
                ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] border-transparent'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Analyse &amp; Instellingen
          </button>
        </div>
      </div>

      {subTab === 'approve' ? (
        <ApprovalQueue
          supabase={supabase}
          localOnly={localOnly}
          videos={videos}
          insights={insights}
          availableTopics={topicsText.split('\n').map((t) => t.trim()).filter(Boolean)}
          onRefreshVideos={onRefreshVideos}
          onOpenEditor={onOpenEditor}
        />
      ) : (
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
            onClick={handleCopySql}
            className="min-h-[38px] rounded-xl bg-amber-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-xs font-semibold px-3.5 py-2 inline-flex items-center gap-1.5"
          >
            {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedSql ? 'SQL gekopieerd' : 'Kopieer SQL'}
          </button>
        </div>
      )}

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

      {/* Echte YouTube Analytics + Koppeling */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-slate-500" />
              Kanaal-analyse &amp; Retentie-inzichten
            </h2>
            <div className="flex items-center gap-2">
              <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                {PHASE_LABELS[insights.phase]}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${EVIDENCE_STYLES[insights.evidenceLevel].cls}`}
              >
                {EVIDENCE_STYLES[insights.evidenceLevel].label}
              </span>
              {loading && <span className="text-xs text-slate-400">Laden…</span>}
            </div>
          </div>

          {snapshots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Nog geen YouTube-gegevens binnengehaald
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Zodra je YouTube-koppeling (op <span className="font-mono">shivangoat@gmail.com</span>) actief is,
                verschijnen hier automatisch je echte engagedViews, retentiecurves en fasevoortgang (basislijn 1–10, daarna testfase 11–30).
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Shorts geanalyseerd</p>
                  <p className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {insights.sampleSize}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Mediaan engagedViews</p>
                  <p className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {insights.medianEngagedViews !== null
                      ? insights.medianEngagedViews.toLocaleString('nl-NL')
                      : insights.medianViews.toLocaleString('nl-NL')}
                  </p>
                  {insights.medianEngagedViews !== null && (
                    <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                      views: {insights.medianViews.toLocaleString('nl-NL')}
                    </p>
                  )}
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Gem. retentie (APV)</p>
                  <p className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-[#F4E34A]">
                    {insights.avgViewPercentage !== null ? `${insights.avgViewPercentage}%` : '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Beste lengte</p>
                  <p className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {insights.bestDurationMinSec}–{insights.bestDurationMaxSec}s
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                {insights.recommendations.map((rec, i) => (
                  <p key={i} className="text-xs text-slate-600 dark:text-slate-300">
                    • {rec}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Direct 1-klik Viral Short */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-500" />
            Directe Viral Short
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Genereer meteen een Short met 0–2s hook, grote gele symbolen, loop-einde en jouw vaste stem.
          </p>
          <input
            type="text"
            value={quickTopic}
            onChange={(e) => setQuickTopic(e.target.value)}
            placeholder="Onderwerp (bijv. Waarom stilte werkt)"
            className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={generating}
            onClick={handleQuickGenerate}
            className="w-full min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 text-xs font-semibold px-4 py-2 inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {generating ? 'Bezig…' : 'Maak & open in editor'}
          </button>
        </section>
      </div>

      {/* Instellingen + Zero-Colab checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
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
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Automatisch posten</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Direct uploaden naar YouTube</p>
              </div>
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
                value={settings.lockedVoice}
                onChange={(e) => setSettings((s) => ({ ...s, lockedVoice: e.target.value }))}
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
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Zichtbaarheid bij upload</span>
              <select
                value={settings.privacyStatus}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    privacyStatus: e.target.value as AutopilotSettings['privacyStatus'],
                  }))
                }
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
              >
                <option value="unlisted">Verborgen (aanrader om te starten)</option>
                <option value="private">Privé</option>
                <option value="public">Openbaar</option>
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

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Minimale hook-score</span>
              <input
                type="number"
                min={50}
                max={95}
                value={settings.minHookScore}
                onChange={(e) => setSettings((s) => ({ ...s, minHookScore: Number(e.target.value) || 72 }))}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.loopEndings}
              onChange={(e) => setSettings((s) => ({ ...s, loopEndings: e.target.checked }))}
              className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
            />
            <span>Gebruik naadloze loop-eindes (kijkers blijven kijken voor &gt;100% APV)</span>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Onderwerpenlijst (1 per regel — autopilot kiest slim op basis van jouw analyses)
            </span>
            <textarea
              rows={5}
              value={topicsText}
              onChange={(e) => setTopicsText(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-xs leading-relaxed"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Opslaan…' : 'Instellingen opslaan'}
            </button>
          </div>
        </section>

        {/* Zero-Colab GitHub Actions checklist */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Rocket className="h-4 w-4 text-slate-500" />
            Geen Colab meer nodig
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            De workflow <code className="font-mono text-[11px]">.github/workflows/autopilot.yml</code> draait gratis om de 3 uur op GitHub Actions (zonder Chrome).
          </p>
          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 pt-1">
            Eenmalig toevoegen bij GitHub → Settings → Secrets → Actions:
          </p>
          <ul className="space-y-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            <li>• SUPABASE_URL</li>
            <li>• SUPABASE_SERVICE_KEY</li>
            <li>• YOUTUBE_CLIENT_ID</li>
            <li>• YOUTUBE_CLIENT_SECRET</li>
            <li>• YOUTUBE_REFRESH_TOKEN</li>
          </ul>
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            <p className="font-semibold text-slate-800 dark:text-slate-100">
              Geen pc nodig (direct in je browser):
            </p>
            <p>
              1. Voeg in Google Cloud Console (type <em>Web application</em>) deze redirect-URL toe:{' '}
              <code className="font-mono break-all">https://developers.google.com/oauthplayground</code>
            </p>
            <p>
              2. Open OAuth 2.0 Playground, klik rechtsboven op het tandwiel, vink{' '}
              <em>Use your own OAuth credentials</em> aan en vul je Client ID &amp; Secret in.
            </p>
            <p>
              3. Plak de 3 YouTube-rechten, klik <em>Authorize APIs</em> met{' '}
              <span className="font-mono text-slate-800 dark:text-slate-100">shivangoat@gmail.com</span>{' '}
              en kopieer daarna het <code className="font-mono">refresh_token</code> naar GitHub Secrets.
            </p>
          </div>
        </section>
      </div>
        </>
      )}
    </div>
  );
}
