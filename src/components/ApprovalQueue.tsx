import { useEffect, useMemo, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { createSignedVideoUrl } from '@/lib/storage';
import { detectMusicMood, moodDisplayLabel } from '@/scene/music';
import { sanitizeBeats, splitScriptToBeats } from '@/scene/timeline';
import { Beat, ExplainerVideoRow, VideoTempo } from '@/scene/types';
import {
  ApprovalMetadata,
  auditShortRetention,
  buildDecisionReport,
  buildDutchScheduleCandidates,
  buildPinnedCommentSuggestion,
  buildTitleCandidates,
  ChannelInsights,
  dateToDutchInput,
  dutchInputToUtcIso,
  EvidenceLevel,
  formatDutchDateTime,
  HookType,
  lintShortTitle,
} from '@/scene/viralEngine';
import CustomThumbnailCard from './CustomThumbnailCard';
import ThumbnailSelector, { ThumbnailCandidate } from './ThumbnailSelector';
import VideoPreviewPlayer from './VideoPreviewPlayer';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  Play,
  ThumbsDown,
  Type,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  localOnly: boolean;
  videos: ExplainerVideoRow[];
  insights: ChannelInsights;
  availableTopics: string[];
  onRefreshVideos: () => Promise<void>;
  onOpenEditor: (id: string) => void;
}

const EVIDENCE_BADGE_MAP: Record<EvidenceLevel, { label: string; cls: string }> = {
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

const REJECTION_REASONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Kies reden (optioneel, helpt leren)' },
  { value: 'hook_zwak', label: 'Hook (0–2s) te zwak' },
  { value: 'stem_raar', label: 'Stem of uitspraak klinkt raar' },
  { value: 'claim_twijfelachtig', label: 'Claim klopt niet / geen bron' },
  { value: 'te_traag', label: 'Tempo te traag' },
  { value: 'beeld_saai', label: 'Beeld of symbolen te saai' },
  { value: 'titel_zwak', label: 'Titel niet sterk genoeg' },
  { value: 'anders', label: 'Anders' },
];

function readExistingApproval(video: ExplainerVideoRow): ApprovalMetadata | null {
  const rp = video.render_progress as Record<string, unknown> | undefined;
  const app = rp?.approval;
  if (app && typeof app === 'object' && 'approved' in app) {
    return app as ApprovalMetadata;
  }
  return null;
}

function readExistingHookType(video: ExplainerVideoRow): HookType | undefined {
  const rp = video.render_progress as Record<string, unknown> | undefined;
  const ht = rp?.hook_type;
  if (ht === 'claim_contrast' || ht === 'question_curiosity' || ht === 'story_situation') {
    return ht;
  }
  return undefined;
}

export default function ApprovalQueue({
  supabase,
  localOnly,
  videos,
  insights,
  availableTopics,
  onRefreshVideos,
  onOpenEditor,
}: Props) {
  const reviewable = useMemo(
    () =>
      videos.filter((v) => v.status === 'ready' || v.status === 'draft'),
    [videos],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId && reviewable.length > 0) {
      const readyFirst = reviewable.find((v) => v.status === 'ready') ?? reviewable[0];
      setSelectedId(readyFirst.id);
    } else if (selectedId && !reviewable.some((v) => v.id === selectedId)) {
      setSelectedId(reviewable[0]?.id ?? null);
    }
  }, [reviewable, selectedId]);

  const activeVideo = useMemo(
    () => reviewable.find((v) => v.id === selectedId) ?? null,
    [reviewable, selectedId],
  );

  const beats: Beat[] = useMemo(() => {
    if (!activeVideo) return [];
    const raw = Array.isArray(activeVideo.beats) && activeVideo.beats.length > 0
      ? activeVideo.beats
      : activeVideo.script?.trim()
        ? splitScriptToBeats(activeVideo.script)
        : [];
    return sanitizeBeats(raw);
  }, [activeVideo]);

  const tempo: VideoTempo =
    activeVideo?.tempo === 'rustig' || activeVideo?.tempo === 'snel' ? activeVideo.tempo : 'normaal';
  const language: 'nl' | 'en' = activeVideo?.voice?.startsWith('en-') ? 'en' : 'nl';

  const titleCandidates = useMemo(
    () => (activeVideo ? buildTitleCandidates(activeVideo.title, activeVideo.script, language) : []),
    [activeVideo, language],
  );
  const scheduleCandidates = useMemo(() => buildDutchScheduleCandidates(), []);

  const [finalVideoUrl, setFinalVideoUrl] = useState<string | null>(null);
  const [chosenTitle, setChosenTitle] = useState('');
  const [chosenDescription, setChosenDescription] = useState('');
  const [chosenPrivacy, setChosenPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [dutchTimeInput, setDutchTimeInput] = useState('');
  const [pinnedComment, setPinnedComment] = useState('');
  const [madeForKids, setMadeForKids] = useState(false);
  const [voiceChecked, setVoiceChecked] = useState(true);
  const [subtitleChecked, setSubtitleChecked] = useState(true);
  const [claimSourceDoi, setClaimSourceDoi] = useState('');
  const [factcheckConfirmed, setFactcheckConfirmed] = useState(false);
  const [studioViewedPctInput, setStudioViewedPctInput] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [selectedThumb, setSelectedThumb] = useState<ThumbnailCandidate | null>(null);
  const [allThumbs, setAllThumbs] = useState<ThumbnailCandidate[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!activeVideo) return;
    setFeedback(null);
    setErrorMsg(null);
    const existing = readExistingApproval(activeVideo);
    const defTitle = existing?.approvedTitle ?? titleCandidates[0]?.title ?? activeVideo.title ?? '';
    setChosenTitle(defTitle);
    setChosenDescription(
      existing?.approvedDescription ??
        (language === 'en'
          ? `${defTitle}. Quick psychology breakdown.\n\n#shorts #psychology #mindset`
          : `${defTitle}. Korte uitleg over psychologie en gedrag.\n\n#shorts #psychologie #gedrag`),
    );
    setChosenPrivacy(existing?.approvedPrivacy ?? 'private');
    const defUtc = existing?.scheduledPublishAtUtc ?? scheduleCandidates[0]?.utcIso;
    setDutchTimeInput(defUtc ? dateToDutchInput(new Date(defUtc)) : scheduleCandidates[0]?.dutchInput ?? '');
    setPinnedComment(existing?.pinnedComment ?? buildPinnedCommentSuggestion(defTitle, language));
    setMadeForKids(Boolean(existing?.madeForKids));
    setVoiceChecked(true);
    setSubtitleChecked(true);
    setClaimSourceDoi(existing?.claimSourceDoi ?? '');
    setFactcheckConfirmed(Boolean(existing?.factcheckConfirmed));
    setStudioViewedPctInput(
      typeof existing?.studioViewedPct === 'number' ? String(existing.studioViewedPct) : '',
    );
    setRejectionReason(existing?.rejectionReason ?? '');
    setSelectedThumb(null);
    setAllThumbs([]);
  }, [activeVideo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let mounted = true;
    if (!supabase || localOnly || !activeVideo?.final_video_path) {
      setFinalVideoUrl(null);
      return;
    }
    createSignedVideoUrl(supabase, activeVideo.final_video_path, 3600).then((url) => {
      if (mounted) setFinalVideoUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [supabase, localOnly, activeVideo?.final_video_path]);

  const titleLint = useMemo(() => lintShortTitle(chosenTitle), [chosenTitle]);
  const audit = useMemo(
    () =>
      activeVideo
        ? auditShortRetention(
            chosenTitle,
            beats,
            tempo,
            insights.hasSufficientData ? insights.bestDurationMinSec : 20,
            insights.hasSufficientData ? insights.bestDurationMaxSec : 38,
          )
        : null,
    [activeVideo, chosenTitle, beats, tempo, insights],
  );

  const scheduledUtcIso = useMemo(() => dutchInputToUtcIso(dutchTimeInput), [dutchTimeInput]);
  const scheduledDutchLabel = useMemo(() => formatDutchDateTime(scheduledUtcIso), [scheduledUtcIso]);

  const decisionItems = useMemo(() => {
    if (!activeVideo || !audit) return [];
    const rankedThumbs = [...allThumbs].sort((a, b) => b.score - a.score);
    const bestThumb = rankedThumbs[0];
    const runnerUp = rankedThumbs[1];
    const mood = detectMusicMood(activeVideo.script || '');
    return buildDecisionReport({
      topic: activeVideo.title || 'Nieuwe Short',
      availableTopics,
      titleCandidates,
      chosenTitle: chosenTitle || activeVideo.title,
      scheduleCandidates,
      chosenScheduleLabel: scheduledDutchLabel,
      bestThumbLabel: selectedThumb?.label ?? bestThumb?.label ?? 'Shot 1',
      bestThumbScore: selectedThumb?.score ?? bestThumb?.score ?? 0,
      runnerUpThumbLabel: runnerUp?.label,
      runnerUpThumbScore: runnerUp?.score,
      audit,
      voice: activeVideo.voice || 'nl-NL-FennaNeural',
      musicDesc: moodDisplayLabel(mood),
      insights,
    });
  }, [
    activeVideo,
    audit,
    allThumbs,
    availableTopics,
    titleCandidates,
    chosenTitle,
    scheduleCandidates,
    scheduledDutchLabel,
    selectedThumb,
    insights,
  ]);

  if (reviewable.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
        <ClipboardCheck className="h-7 w-7 mx-auto text-slate-400" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Geen video’s klaar om goed te keuren
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Zodra een Short door Colab of GitHub Actions gerenderd is (status <em>Klaar</em>) of als concept klaarstaat, verschijnt hij hier voor controle. Er wordt nooit iets gepost zonder jouw akkoord.
        </p>
      </div>
    );
  }

  async function handleApprove() {
    if (!activeVideo) return;
    setErrorMsg(null);
    setFeedback(null);
    if (!titleLint.title) {
      setErrorMsg('Vul eerst een geldige titel in.');
      return;
    }
    setSaving(true);
    const existingApproval = readExistingApproval(activeVideo);
    const parsedStudioViewed = studioViewedPctInput.trim() === ''
      ? null
      : Number(studioViewedPctInput.replace(',', '.'));
    const validStudioViewed =
      parsedStudioViewed !== null && Number.isFinite(parsedStudioViewed) && parsedStudioViewed >= 0 && parsedStudioViewed <= 100
        ? Math.round(parsedStudioViewed * 10) / 10
        : null;
    const totalWords = (activeVideo.script || '').trim().split(/\s+/).filter(Boolean).length;
    const estSec = audit?.estimatedSeconds ?? 0;
    const wordsPerSecond = estSec > 0 ? Math.round((totalWords / estSec) * 100) / 100 : undefined;

    const approval: ApprovalMetadata = {
      approved: true,
      approvedAt: new Date().toISOString(),
      approvedTitle: titleLint.title,
      approvedDescription: chosenDescription.trim(),
      approvedTags: language === 'en'
        ? ['shorts', 'psychology', 'communication']
        : ['shorts', 'psychologie', 'gedrag'],
      approvedPrivacy: chosenPrivacy,
      scheduledPublishAtUtc: scheduledUtcIso,
      scheduledDutchLabel,
      thumbnailBeatIndex: selectedThumb?.beatIndex ?? existingApproval?.thumbnailBeatIndex ?? 0,
      thumbnailSlotLabel: selectedThumb?.label ?? existingApproval?.thumbnailSlotLabel ?? 'Shot 1',
      thumbnailScore: selectedThumb?.score ?? existingApproval?.thumbnailScore ?? 0,
      pinnedComment: pinnedComment.trim(),
      madeForKids,
      claimSourceDoi: claimSourceDoi.trim() || undefined,
      factcheckConfirmed,
      studioViewedPct: validStudioViewed,
      hookType: existingApproval?.hookType ?? readExistingHookType(activeVideo),
      templateVersion: existingApproval?.templateVersion ?? 'v2-anti-template',
      wordsPerSecond,
      decisionSummary: [
        ...decisionItems,
        {
          key: 'factcheck',
          label: 'Factcheck-gate',
          chosen: factcheckConfirmed
            ? (claimSourceDoi.trim() ? `Bevestigd (${claimSourceDoi.trim()})` : 'Bevestigd door maker')
            : 'Nog niet bevestigd',
          alternatives: ['Ongecontroleerde claim zonder bron'],
          why: 'Psychologie-claims met eigen bronvermelding verminderen sjabloon- en desinformatierisico.',
          evidenceLevel: factcheckConfirmed && claimSourceDoi.trim() ? 'aanwijzing' : 'vuistregel',
        },
      ],
    };

    try {
      if (supabase && !localOnly) {
        const nextProgress = {
          ...((activeVideo.render_progress as Record<string, unknown>) ?? {}),
          approval,
        };
        const { error } = await supabase
          .from('explainer_videos')
          .update({
            title: titleLint.title,
            render_progress: nextProgress,
          })
          .eq('id', activeVideo.id);
        if (error) throw new Error(error.message);
        await onRefreshVideos();
        setFeedback(
          `Goedgekeurd & ingepland voor ${scheduledDutchLabel} (Nederlandse tijd). GitHub Actions post hem pas zodra dat moment bereikt is.`,
        );
      } else {
        setFeedback(
          `Lokaal goedgekeurd voor ${scheduledDutchLabel}. Koppel Supabase om het ook automatisch door GitHub Actions te laten inplannen.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Opslaan van goedkeuring mislukt.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRejectToDraft() {
    if (!activeVideo) return;
    setErrorMsg(null);
    setFeedback(null);
    setSaving(true);
    try {
      if (supabase && !localOnly) {
        const nextProgress = {
          ...((activeVideo.render_progress as Record<string, unknown>) ?? {}),
          approval: {
            approved: false,
            rejectedAt: new Date().toISOString(),
            rejectionReason: rejectionReason || 'anders',
          },
        };
        await supabase
          .from('explainer_videos')
          .update({ render_progress: nextProgress })
          .eq('id', activeVideo.id);
        await onRefreshVideos();
      }
      onOpenEditor(activeVideo.id);
    } finally {
      setSaving(false);
    }
  }

  const existingApproval = activeVideo ? readExistingApproval(activeVideo) : null;

  return (
    <div className="space-y-5">
      {/* Selector balk */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-slate-900 dark:text-[#F4E34A]" />
            Goedkeuring vóór publicatie ({reviewable.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Autopilot maakt de video klaar, maar post pas nadat jij alles hieronder hebt goedgekeurd.
          </p>
        </div>

        <select
          value={selectedId ?? ''}
          onChange={(e) => setSelectedId(e.target.value)}
          className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium max-w-xs"
        >
          {reviewable.map((v) => {
            const app = readExistingApproval(v);
            return (
              <option key={v.id} value={v.id}>
                [{v.status === 'ready' ? 'MP4 klaar' : 'Concept'}] {v.title || 'Naamloos'}{app?.approved ? ' ✓ Ingepland' : ''}
              </option>
            );
          })}
        </select>
      </div>

      {existingApproval?.approved && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            Goedgekeurd op <strong>{formatDutchDateTime(existingApproval.approvedAt)}</strong> · gepland voor{' '}
            <strong>{existingApproval.scheduledDutchLabel}</strong> · thumbnail{' '}
            <strong>{existingApproval.thumbnailSlotLabel}</strong>.
          </span>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {activeVideo && (
        <>
          {/* Stap 1: Eigen gegenereerde thumbnail (los PNG in videoformaat) + keuze uit shots */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
            <CustomThumbnailCard
              title={chosenTitle || activeVideo.title || 'Nieuwe uitlegvideo'}
              script={activeVideo.script || ''}
              format={activeVideo.format === '16:9' ? '16:9' : '9:16'}
            />
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <ThumbnailSelector
                beats={beats}
                format={activeVideo.format === '16:9' ? '16:9' : '9:16'}
                tempo={tempo}
                beatDurations={activeVideo.beat_durations}
                mode="all_beats"
                selectedBeatIndex={existingApproval?.thumbnailBeatIndex ?? null}
                onSelect={setSelectedThumb}
                onCandidatesReady={setAllThumbs}
              />
            </div>
          </section>

          {/* Stap 2 (Video) + Stap 3 & 4 (Titel & Tijd NL) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Play className="h-4 w-4 text-slate-500" />
                  1. Video bekijken
                </h3>
                {audit && (
                  <span className="text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-[#F4E34A]">
                    Score {audit.totalScore}/100 ({audit.grade})
                  </span>
                )}
              </div>
              {finalVideoUrl ? (
                <video
                  controls
                  playsInline
                  src={finalVideoUrl}
                  className={`w-full rounded-xl bg-black ${
                    activeVideo.format === '16:9' ? 'aspect-video' : 'aspect-[9/16] max-h-[460px] mx-auto'
                  }`}
                />
              ) : (
                <VideoPreviewPlayer
                  format={activeVideo.format === '16:9' ? '16:9' : '9:16'}
                  beats={beats}
                  tempo={tempo}
                  beatDurations={
                    Array.isArray(activeVideo.beat_durations) && activeVideo.beat_durations.length === beats.length
                      ? activeVideo.beat_durations
                      : undefined
                  }
                  voiceoverUrl={null}
                  whisperWords={[]}
                />
              )}
              {!finalVideoUrl && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Live voorbeeld (MP4 wordt getoond zodra Colab of GitHub Actions klaar is).
                </p>
              )}
            </section>

            <div className="lg:col-span-7 space-y-5">
              {/* Titel */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Type className="h-4 w-4 text-slate-500" />
                    2. Titel goedkeuren of aanpassen
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {titleLint.length}/45 tekens
                  </span>
                </div>

                <input
                  type="text"
                  value={chosenTitle}
                  onChange={(e) => setChosenTitle(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-medium"
                />

                {titleLint.issues.length > 0 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">{titleLint.issues[0]}</p>
                )}

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Alternatieven &amp; waarom het systeem koos voor #1:
                  </p>
                  {titleCandidates.map((cand, idx) => {
                    const active = cand.title === chosenTitle;
                    return (
                      <button
                        key={cand.title}
                        type="button"
                        onClick={() => setChosenTitle(cand.title)}
                        className={`w-full text-left rounded-xl border p-2.5 text-xs transition-colors ${
                          active
                            ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {idx === 0 ? '★ ' : ''}{cand.title}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 shrink-0">
                            {cand.score}/20 · {cand.angle}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{cand.reason}</p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Publicatietijd NL */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CalendarClock className="h-4 w-4 text-slate-500" />
                  3. Publicatietijd (Nederlandse tijd · Europe/Amsterdam)
                </h3>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="datetime-local"
                    value={dutchTimeInput}
                    onChange={(e) => setDutchTimeInput(e.target.value)}
                    className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                  />
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Gepland: <strong>{scheduledDutchLabel}</strong> (NL)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {scheduleCandidates.map((slot, idx) => {
                    const active = slot.dutchInput === dutchTimeInput;
                    return (
                      <button
                        key={slot.slotName}
                        type="button"
                        onClick={() => setDutchTimeInput(slot.dutchInput)}
                        className={`text-left rounded-xl border p-2.5 text-[11px] space-y-0.5 transition-colors ${
                          active
                            ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {idx === 0 ? '★ ' : ''}{slot.slotName}
                        </p>
                        <p className="font-mono text-slate-500">{slot.dutchLabel}</p>
                        <p className="text-slate-500 dark:text-slate-400 leading-snug">{slot.reason}</p>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>

          {/* Stap 4: "Ben ik nog iets vergeten?" checklist */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Check className="h-4 w-4 text-slate-500" />
              4. Laatste check vóór posten (wat je snel vergeet)
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Beschrijving &amp; max 3 hashtags
                </span>
                <textarea
                  rows={3}
                  value={chosenDescription}
                  onChange={(e) => setChosenDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Gepinde eerste reactie (extra comments &amp; bereik)
                </span>
                <textarea
                  rows={3}
                  value={pinnedComment}
                  onChange={(e) => setPinnedComment(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-500">Zichtbaarheid</span>
                <select
                  value={chosenPrivacy}
                  onChange={(e) => setChosenPrivacy(e.target.value as 'private' | 'unlisted' | 'public')}
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                  <option value="unlisted">Verborgen (veilige test)</option>
                  <option value="private">Privé</option>
                  <option value="public">Openbaar (op geplande tijd)</option>
                </select>
              </label>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!madeForKids}
                  onChange={(e) => setMadeForKids(!e.target.checked)}
                  className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                />
                <span>Niet voor kinderen (verplicht)</span>
              </label>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={voiceChecked}
                  onChange={(e) => setVoiceChecked(e.target.checked)}
                  className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                />
                <span>Vaste stem &amp; toon kloppen</span>
              </label>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={subtitleChecked}
                  onChange={(e) => setSubtitleChecked(e.target.checked)}
                  className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                />
                <span>Ondertiteling boven titel</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Factcheck-bron / DOI (psychologie-claim)
                  </span>
                  <input
                    type="text"
                    value={claimSourceDoi}
                    onChange={(e) => setClaimSourceDoi(e.target.value)}
                    placeholder="bijv. doi:10.1037/... of URL naar studie"
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={factcheckConfirmed}
                    onChange={(e) => setFactcheckConfirmed(e.target.checked)}
                    className="h-4 w-4 accent-slate-900 dark:accent-[#F4E34A]"
                  />
                  <span>Ik heb gecontroleerd dat de claim klopt (geen overdreven belofte)</span>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  YouTube Studio &ldquo;Viewed vs. Swiped Away&rdquo; (%) — optioneel achteraf
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={studioViewedPctInput}
                  onChange={(e) => setStudioViewedPctInput(e.target.value)}
                  placeholder="bijv. 68.5 (alleen zichtbaar in Studio)"
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                />
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Alleen handmatig uit YouTube Studio te halen; betrouwbaarder dan API-benadering.
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  aria-label="Afkeurreden"
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                >
                  {REJECTION_REASONS.map((r) => (
                    <option key={r.value || 'none'} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRejectToDraft}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ThumbsDown className="h-3.5 w-3.5" />
                  Afkeuren &amp; aanpassen
                </button>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleApprove}
                className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving ? 'Opslaan…' : `Goedkeuren & inplannen (${scheduledDutchLabel})`}
              </button>
            </div>
          </section>

          {/* Volledige beslissingslog */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <HelpCircle className="h-4 w-4 text-slate-500" />
              Waarom maakte het systeem elke keuze? (en niet iets anders)
            </h3>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {decisionItems.map((d) => {
                const badge = EVIDENCE_BADGE_MAP[d.evidenceLevel];
                return (
                  <div key={d.key} className="py-2.5 first:pt-0 last:pb-0 grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
                    <div className="md:col-span-2 space-y-1">
                      <div className="font-semibold text-slate-900 dark:text-white">{d.label}</div>
                      <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="md:col-span-4 space-y-0.5">
                      <p className="font-medium text-emerald-700 dark:text-emerald-400">
                        Gekozen: {d.chosen}
                      </p>
                      {d.alternatives.length > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Niet gekozen: {d.alternatives.join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="md:col-span-6 text-slate-600 dark:text-slate-300 leading-relaxed">
                      {d.why}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
