import { useEffect, useMemo, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { upsertLocalVideo } from '@/lib/localVideos';
import { createSignedVideoUrl } from '@/lib/storage';
import { detectMusicMood, moodDisplayLabel } from '@/scene/music';
import { classifyPsychologyTheme } from '@/scene/psychologyEngine';
import { sanitizeBeats, splitScriptToBeats } from '@/scene/timeline';
import { Beat, ExplainerVideoRow, RenderProgress, VideoTempo } from '@/scene/types';
import {
  buildUnspokenStandardPackage,
  findVerifiedResearchSource,
  generateFiveHooks,
  HookCandidate,
  ResearchCitation,
  runQualityCheckChecklist,
} from '@/scene/unspokenStandard';
import { runPreExportQualityGate } from '@/scene/exportQualityGate';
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
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  Type,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  userId?: string;
  localOnly: boolean;
  videos: ExplainerVideoRow[];
  insights?: ChannelInsights;
  availableTopics: string[];
  onRefreshVideos: () => Promise<void>;
  onOpenEditor: (id: string) => void;
  onRecordManualMetrics?: (metric: {
    videoId?: string;
    title: string;
    durationSec: number;
    stayedToWatchPct: number | null;
    avgViewPercentage: number | null;
    hookType?: HookType;
  }) => Promise<void>;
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
  userId = 'local_guest',
  localOnly,
  videos,
  insights,
  availableTopics,
  onRefreshVideos,
  onOpenEditor,
  onRecordManualMetrics,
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
    const fmt = activeVideo.format === '16:9' ? '16:9' : '9:16';
    const raw = Array.isArray(activeVideo.beats) && activeVideo.beats.length > 0
      ? activeVideo.beats
      : activeVideo.script?.trim()
        ? splitScriptToBeats(activeVideo.script, { format: fmt })
        : [];
    return sanitizeBeats(raw);
  }, [activeVideo]);

  const tempo: VideoTempo =
    activeVideo?.tempo === 'rustig' || activeVideo?.tempo === 'snel' ? activeVideo.tempo : 'normaal';
  const language = 'en' as const;

  const titleCandidates = useMemo(
    () => (activeVideo ? buildTitleCandidates(activeVideo.title, activeVideo.script, language) : []),
    [activeVideo, language],
  );
  const scheduleCandidates = useMemo(() => buildDutchScheduleCandidates(), []);

  const [finalVideoUrl, setFinalVideoUrl] = useState<string | null>(null);
  const [finalVideoFailed, setFinalVideoFailed] = useState(false);
  const [chosenTitle, setChosenTitle] = useState('');
  const [chosenDescription, setChosenDescription] = useState('');
  const [chosenPrivacy, setChosenPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [dutchTimeInput, setDutchTimeInput] = useState('');
  const [customTimeMode, setCustomTimeMode] = useState(false);
  const [pinnedComment, setPinnedComment] = useState('');
  const [madeForKids, setMadeForKids] = useState(false);
  const [voiceChecked, setVoiceChecked] = useState(true);
  const [subtitleChecked, setSubtitleChecked] = useState(true);
  const [claimSourceDoi, setClaimSourceDoi] = useState('');
  const [factcheckConfirmed, setFactcheckConfirmed] = useState(false);
  const [studioViewedPctInput, setStudioViewedPctInput] = useState('');
  const [manualApvPctInput, setManualApvPctInput] = useState('');
  const [chosenHookOverride, setChosenHookOverride] = useState<HookCandidate | null>(null);
  const [regenSeed, setRegenSeed] = useState(0);
  const [rejectionReason, setRejectionReason] = useState('');
  const [selectedThumb, setSelectedThumb] = useState<ThumbnailCandidate | null>(null);
  const [allThumbs, setAllThumbs] = useState<ThumbnailCandidate[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hookCandidates: HookCandidate[] = useMemo(() => {
    if (!activeVideo) return [];
    const rp = activeVideo.render_progress as RenderProgress | undefined;
    if (Array.isArray(rp?.hook_candidates) && rp.hook_candidates.length > 0) {
      return rp.hook_candidates as HookCandidate[];
    }
    return generateFiveHooks({
      topic: activeVideo.title || 'Calm respect under pressure',
      theme: classifyPsychologyTheme(`${activeVideo.title} ${activeVideo.script}`),
      language,
      preferredHookType: readExistingHookType(activeVideo),
    });
  }, [activeVideo, language]);

  const matchedCitation: ResearchCitation | null = useMemo(() => {
    if (!activeVideo) return null;
    const rp = activeVideo.render_progress as RenderProgress | undefined;
    if (rp?.research_citation && typeof rp.research_citation === 'object') {
      return rp.research_citation as ResearchCitation;
    }
    return findVerifiedResearchSource(`${chosenTitle || activeVideo.title} ${activeVideo.script}`);
  }, [activeVideo, chosenTitle]);

  const activeBeatsForPreview = useMemo(() => {
    if (!chosenHookOverride || beats.length === 0) return beats;
    const copy = [...beats];
    copy[0] = {
      ...copy[0],
      say: chosenHookOverride.hook,
      title: chosenHookOverride.beatTitle,
    };
    return copy;
  }, [beats, chosenHookOverride]);

  const qualityCheck = useMemo(() => {
    if (!activeVideo) return null;
    return runQualityCheckChecklist({
      beats: activeBeatsForPreview,
      tempo,
      script: activeBeatsForPreview.map((b) => b.say).join(' '),
      beatDurations: Array.isArray(activeVideo.beat_durations) ? activeVideo.beat_durations : undefined,
      titleOrTopic: chosenTitle || activeVideo.title,
      claimSourceText: claimSourceDoi,
      researchCitation: matchedCitation,
    });
  }, [activeVideo, activeBeatsForPreview, tempo, chosenTitle, claimSourceDoi, matchedCitation]);

  const exportGate = useMemo(() => {
    if (!activeVideo) return null;
    return runPreExportQualityGate({
      script: activeVideo.script || activeBeatsForPreview.map((b) => b.say).join(' '),
      beats: activeBeatsForPreview,
      whisperWords: Array.isArray(activeVideo.whisper_words) ? activeVideo.whisper_words : [],
      format: activeVideo.format === '16:9' ? '16:9' : '9:16',
    });
  }, [activeVideo, activeBeatsForPreview]);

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
    const rp = activeVideo.render_progress as RenderProgress | undefined;
    const citeLabel = rp?.research_citation
      ? `${rp.research_citation.authors} (${rp.research_citation.year}) — ${rp.research_citation.title}`
      : '';
    setClaimSourceDoi(existing?.claimSourceDoi ?? citeLabel);
    setFactcheckConfirmed(Boolean(existing?.factcheckConfirmed ?? Boolean(rp?.research_citation)));
    setStudioViewedPctInput(
      typeof existing?.studioViewedPct === 'number' ? String(existing.studioViewedPct) : '',
    );
    setManualApvPctInput(
      typeof existing?.manualApvPct === 'number' ? String(existing.manualApvPct) : '',
    );
    setChosenHookOverride(null);
    setRejectionReason(existing?.rejectionReason ?? '');
    setSelectedThumb(null);
    setAllThumbs([]);
  }, [activeVideo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let mounted = true;
    setFinalVideoFailed(false);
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

  const safeInsights = useMemo(
    () => insights ?? { hasSufficientData: false, bestDurationMinSec: 20, bestDurationMaxSec: 38 },
    [insights],
  );

  const titleLint = useMemo(() => lintShortTitle(chosenTitle), [chosenTitle]);
  const audit = useMemo(
    () =>
      activeVideo
        ? auditShortRetention(
            chosenTitle,
            beats,
            tempo,
            safeInsights.hasSufficientData ? safeInsights.bestDurationMinSec : 20,
            safeInsights.hasSufficientData ? safeInsights.bestDurationMaxSec : 38,
          )
        : null,
    [activeVideo, chosenTitle, beats, tempo, safeInsights],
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
      voice: activeVideo.voice?.startsWith('en-') ? activeVideo.voice : 'en-US-AndrewNeural',
      musicDesc: moodDisplayLabel(mood),
      insights: safeInsights,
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
    safeInsights,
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

  async function handleRegenerateWithinRules() {
    if (!activeVideo) return;
    setErrorMsg(null);
    setFeedback(null);
    setSaving(true);
    try {
      const nextSeed = regenSeed + 1;
      setRegenSeed(nextSeed);
      const pkg = buildUnspokenStandardPackage({
        topicOrTitle: chosenTitle || activeVideo.title || 'Calm respect under pressure',
        language: 'en',
        lockedVoice: activeVideo.voice?.startsWith('en-') ? activeVideo.voice : 'en-US-AndrewNeural',
        musicMode: activeVideo.music_path ?? 'auto:auto',
        preferredHookType:
          nextSeed % 3 === 1 ? 'claim_contrast' : nextSeed % 3 === 2 ? 'story_situation' : 'question_curiosity',
        variantSeed: nextSeed,
      });

      const nextRp: RenderProgress = {
        ...((activeVideo.render_progress as RenderProgress | undefined) ?? {}),
        hook_type: pkg.hookType,
        psychology_theme: pkg.theme,
        exact_sentence: pkg.exactSentence,
        hook_candidates: pkg.hookCandidates,
        research_citation: pkg.researchCitation,
        flagged_no_research: pkg.qualityCheck.flaggedNoSource,
        quality_check: pkg.qualityCheck as unknown as Record<string, unknown>,
      };

      const targetSec = Math.min(26, Math.max(20, Math.ceil(pkg.estimatedDurationSec)));
      if (supabase && !localOnly) {
        const { error: upErr } = await supabase
          .from('explainer_videos')
          .update({
            title: pkg.title,
            script: pkg.script,
            tempo: pkg.tempo,
            voice: pkg.voice,
            music_path: pkg.musicPath,
            target_seconds: targetSec,
            beats: pkg.beats,
            beat_durations: [],
            render_progress: nextRp,
          })
          .eq('id', activeVideo.id);
        if (upErr) throw new Error(upErr.message);
      } else {
        upsertLocalVideo({
          id: activeVideo.id,
          userId: activeVideo.user_id || userId,
          title: pkg.title,
          script: pkg.script,
          format: '9:16',
          targetSeconds: targetSec,
          tempo: pkg.tempo,
          voice: pkg.voice,
          musicPath: pkg.musicPath,
          beats: pkg.beats,
          renderProgress: nextRp,
        });
      }
      setChosenHookOverride(pkg.chosenHook);
      if (pkg.researchCitation && !claimSourceDoi.trim()) {
        setClaimSourceDoi(`${pkg.researchCitation.authors} (${pkg.researchCitation.year}) — ${pkg.researchCitation.title}`);
        setFactcheckConfirmed(true);
      }
      await onRefreshVideos();
      setFeedback(
        `Short automatisch hergegenereerd binnen alle eisen: ${pkg.wordCount} woorden · ${pkg.estimatedDurationSec.toFixed(1)}s · max shot ${pkg.qualityCheck.maxShotSec.toFixed(1)}s.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Hergenereren mislukt.');
    } finally {
      setSaving(false);
    }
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
    const parsedManualApv = manualApvPctInput.trim() === ''
      ? null
      : Number(manualApvPctInput.replace(',', '.'));
    const validManualApv =
      parsedManualApv !== null && Number.isFinite(parsedManualApv) && parsedManualApv >= 0 && parsedManualApv <= 250
        ? Math.round(parsedManualApv * 10) / 10
        : null;

    const updatedScript = activeBeatsForPreview.map((b) => b.say).join(' ').trim();
    const totalWords = updatedScript.split(/\s+/).filter(Boolean).length;
    const estSec = qualityCheck?.totalDurationSec ?? audit?.estimatedSeconds ?? 0;
    const wordsPerSecond = estSec > 0 ? Math.round((totalWords / estSec) * 100) / 100 : undefined;
    const chosenHookType = chosenHookOverride?.hookType ?? existingApproval?.hookType ?? readExistingHookType(activeVideo);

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
      manualApvPct: validManualApv,
      hookType: chosenHookType,
      chosenHookText: activeBeatsForPreview[0]?.say,
      researchCitationId: matchedCitation?.id,
      researchCitationText: matchedCitation
        ? `${matchedCitation.authors} (${matchedCitation.year}) — ${matchedCitation.title}`
        : claimSourceDoi.trim() || undefined,
      templateVersion: existingApproval?.templateVersion ?? 'v4-unspoken-standard',
      wordsPerSecond,
      decisionSummary: [
        ...decisionItems,
        {
          key: 'factcheck',
          label: 'Onderzoek & Bron',
          chosen: matchedCitation
            ? `${matchedCitation.authors} (${matchedCitation.year})`
            : claimSourceDoi.trim()
              ? `Eigen bron (${claimSourceDoi.trim()})`
              : 'Nog geen bron gekoppeld',
          alternatives: ['Ongecontroleerde claim zonder studie'],
          why: matchedCitation?.principle || 'Claims in The Unspoken Standard rusten op gevestigd psychologisch onderzoek.',
          evidenceLevel: matchedCitation || claimSourceDoi.trim() ? 'aanwijzing' : 'vuistregel',
        },
      ],
    };

    try {
      const nextProgress: RenderProgress = {
        ...((activeVideo.render_progress as RenderProgress | undefined) ?? {}),
        hook_type: chosenHookType,
        ...(matchedCitation ? { research_citation: matchedCitation } : {}),
        flagged_no_research: Boolean(qualityCheck?.flaggedNoSource),
        quality_check: qualityCheck as unknown as Record<string, unknown>,
        approval: approval as unknown as Record<string, unknown>,
      };

      if (supabase && !localOnly) {
        const { error } = await supabase
          .from('explainer_videos')
          .update({
            title: titleLint.title,
            script: updatedScript,
            beats: activeBeatsForPreview,
            render_progress: nextProgress,
          })
          .eq('id', activeVideo.id);
        if (error) throw new Error(error.message);

        // 1. Controleer bestaande scheduled_posts rijen voor deze video
        const { data: existingPosts, error: checkErr } = await supabase
          .from('scheduled_posts')
          .select('id, status')
          .eq('video_id', activeVideo.id);

        if (checkErr) {
          throw new Error(`Controleren van geplande posts mislukt: ${checkErr.message}`);
        }

        // 2. Blokkeer als de video al bezig is met publiceren of al gepost is
        const isBlocked = existingPosts?.some(
          (p) => p.status === 'publishing' || p.status === 'posted',
        );
        if (isBlocked) {
          throw new Error('Deze video wordt al gepubliceerd of is al gepost en kan niet opnieuw worden goedgekeurd of ingepland.');
        }

        const scheduledPayload = {
          user_id: activeVideo.user_id || userId,
          video_id: activeVideo.id,
          platforms: ['youtube'],
          scheduled_at: scheduledUtcIso,
          publish_now: false,
          timezone: 'Europe/Amsterdam',
          status: 'scheduled',
          thumbnail_mode: selectedThumb ? 'beat' : 'auto',
          thumbnail_beat_index: selectedThumb?.beatIndex ?? 0,
          youtube_settings: {
            title: titleLint.title,
            description: chosenDescription.trim(),
            tags: language === 'en' ? ['shorts', 'psychology', 'communication'] : ['shorts', 'psychologie', 'gedrag'],
            privacy: chosenPrivacy,
            pinned_comment: pinnedComment.trim(),
            made_for_kids: madeForKids,
          },
          instagram_settings: {},
          youtube_status: 'pending',
          instagram_status: 'skipped',
        };

        // 3. Werk bestaande 'scheduled' rij bij of maak een nieuwe aan
        const existingScheduled = existingPosts?.find((p) => p.status === 'scheduled');
        if (existingScheduled) {
          const { error: updatePostErr } = await supabase
            .from('scheduled_posts')
            .update(scheduledPayload)
            .eq('id', existingScheduled.id);
          if (updatePostErr) {
            throw new Error(`Bijwerken van bestaande planning in scheduled_posts mislukt: ${updatePostErr.message}`);
          }
        } else {
          const { error: insPostErr } = await supabase
            .from('scheduled_posts')
            .insert(scheduledPayload);
          if (insPostErr) {
            throw new Error(`Inplannen in scheduled_posts mislukt: ${insPostErr.message}`);
          }
        }
      } else {
        upsertLocalVideo({
          id: activeVideo.id,
          userId: activeVideo.user_id || userId,
          title: titleLint.title,
          script: updatedScript,
          format: activeVideo.format === '16:9' ? '16:9' : '9:16',
          targetSeconds: activeVideo.target_seconds || 24,
          tempo,
          voice: activeVideo.voice || 'en-US-AndrewNeural',
          musicPath: activeVideo.music_path,
          beats: activeBeatsForPreview,
          renderProgress: nextProgress,
        });
      }

      if (onRecordManualMetrics && (validStudioViewed !== null || validManualApv !== null)) {
        await onRecordManualMetrics({
          videoId: activeVideo.render_progress?.youtube_video_id,
          title: titleLint.title,
          durationSec: Math.round(estSec || activeVideo.target_seconds || 23),
          stayedToWatchPct: validStudioViewed,
          avgViewPercentage: validManualApv,
          hookType: chosenHookType,
        });
      }

      await onRefreshVideos();
      setFeedback(
        supabase && !localOnly
          ? `Goedgekeurd & ingepland voor ${scheduledDutchLabel} (Nederlandse tijd). GitHub Actions post hem pas zodra dat moment bereikt is.`
          : `Lokaal goedgekeurd & in Leerloop opgeslagen voor ${scheduledDutchLabel}.`,
      );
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
              {finalVideoUrl && !finalVideoFailed ? (
                <video
                  controls
                  playsInline
                  src={finalVideoUrl}
                  onError={() => setFinalVideoFailed(true)}
                  className={`w-full rounded-xl bg-black ${
                    activeVideo.format === '16:9' ? 'aspect-video' : 'aspect-[9/16] max-h-[460px] mx-auto'
                  }`}
                />
              ) : (
                <VideoPreviewPlayer
                  format={activeVideo.format === '16:9' ? '16:9' : '9:16'}
                  beats={activeBeatsForPreview}
                  tempo={tempo}
                  beatDurations={
                    Array.isArray(activeVideo.beat_durations) && activeVideo.beat_durations.length === activeBeatsForPreview.length
                      ? activeVideo.beat_durations
                      : undefined
                  }
                  voiceoverUrl={null}
                  whisperWords={[]}
                />
              )}
              {(!finalVideoUrl || finalVideoFailed) && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {finalVideoFailed
                    ? 'MP4 kon niet worden afgespeeld in deze browser; je ziet het live voorbeeld.'
                    : 'Live voorbeeld (MP4 wordt getoond zodra Colab of GitHub Actions klaar is).'}
                </p>
              )}
            </section>

            <div className="lg:col-span-7 space-y-5">
              {/* Kwaliteitscheck & bron (ingeklapt voor rustig overzicht) */}
              {(qualityCheck || matchedCitation || claimSourceDoi.trim()) && (
                <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-white select-none">
                    <span className="inline-flex items-center gap-1.5">
                      {qualityCheck?.blocked ? (
                        <ShieldAlert className="h-4 w-4 text-red-500" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-emerald-500" />
                      )}
                      Kwaliteitscheck &amp; bron
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {exportGate
                        ? `${exportGate.checks.filter((c) => c.passed).length}/${exportGate.checks.length} OK`
                        : 'Details bekijken'}
                    </span>
                  </summary>

                  <div className="mt-4 space-y-4">
                    {qualityCheck && (
                      <div className="space-y-3">
                        {qualityCheck.blocked && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                            <span>
                              {[
                                ...qualityCheck.blockerReasons,
                                ...(exportGate?.blocked ? exportGate.blockerReasons : []),
                              ].join(' ')}
                            </span>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleRegenerateWithinRules()}
                              className="min-h-[32px] rounded-lg bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] px-2.5 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Hergenereren
                            </button>
                          </div>
                        )}

                        {exportGate && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {exportGate.checks.map((chk) => (
                              <div
                                key={chk.id}
                                className={`rounded-xl border px-3 py-2 text-[11px] space-y-0.5 ${
                                  chk.passed
                                    ? 'border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20'
                                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-semibold text-slate-900 dark:text-white inline-flex items-start gap-1">
                                    {chk.passed ? (
                                      <Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                    )}
                                    <span>{chk.label}</span>
                                  </span>
                                  <span className={`font-mono text-[10px] font-bold shrink-0 ${chk.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                                    {chk.passed ? 'OK' : 'LET OP'}
                                  </span>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300 leading-snug">{chk.detail}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {qualityCheck.checks.map((chk) => (
                            <div
                              key={chk.key}
                              className={`rounded-xl border px-3 py-2 text-[11px] space-y-0.5 ${
                                chk.passed
                                  ? 'border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20'
                                  : chk.blocking
                                    ? 'border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30'
                                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white inline-flex items-start gap-1">
                                  {chk.passed ? (
                                    <Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                  ) : (
                                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                  )}
                                  <span>{chk.label}</span>
                                </span>
                                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                                  {chk.actual}
                                </span>
                              </div>
                              <p className="text-slate-500 dark:text-slate-400 leading-snug">{chk.detail}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <BookOpen className="h-3.5 w-3.5 text-slate-500" />
                        Bron
                      </p>
                      {matchedCitation ? (
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/25 p-3 text-xs space-y-1">
                          <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                            {matchedCitation.authors} ({matchedCitation.year}) — {matchedCitation.publication}
                          </p>
                          <p className="text-emerald-800 dark:text-emerald-300 italic">{matchedCitation.title}</p>
                          <p className="text-emerald-800/90 dark:text-emerald-200/90">{matchedCitation.principle}</p>
                        </div>
                      ) : claimSourceDoi.trim() ? (
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/25 p-3 text-xs text-emerald-900 dark:text-emerald-200">
                          Zelf opgegeven bron: <strong>{claimSourceDoi}</strong>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Geen vaste bron gekoppeld.</p>
                      )}
                    </div>
                  </div>
                </details>
              )}

              {/* Titel & 5 Hooks */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Type className="h-4 w-4 text-slate-500" />
                    2. Titel &amp; 5 gescoorde hooks goedkeuren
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

                {hookCandidates.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      5 gescoorde opening-hooks (0–2s, max 9 woorden — klik om de opening aan te passen):
                    </p>
                    {hookCandidates.map((cand, idx) => {
                      const normHook = cand.hook.trim().toLowerCase().replace(/\s+/g, ' ');
                      const firstBeatNorm = (activeBeatsForPreview[0]?.say ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
                      const openingPairNorm = activeBeatsForPreview
                        .slice(0, 2)
                        .map((b) => b.say)
                        .join(' ')
                        .trim()
                        .toLowerCase()
                        .replace(/\s+/g, ' ');
                      const activeHook =
                        firstBeatNorm === normHook ||
                        openingPairNorm === normHook ||
                        openingPairNorm.startsWith(normHook);
                      return (
                        <button
                          key={cand.hook}
                          type="button"
                          onClick={() => setChosenHookOverride(cand)}
                          className={`w-full text-left rounded-xl border p-2.5 text-xs transition-colors ${
                            activeHook
                              ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {idx === 0 ? '★ ' : `${idx + 1}. `}{cand.hook}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                              {cand.score}/{cand.maxScore} · {cand.wordCount}w · {cand.angle}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{cand.reason}</p>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Titel-alternatieven:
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <CalendarClock className="h-4 w-4 text-slate-500" />
                    3. Publicatietijd (Nederlandse tijd)
                  </h3>
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Gepland: <strong>{scheduledDutchLabel}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {scheduleCandidates.slice(0, 3).map((slot, idx) => {
                    const active = !customTimeMode && slot.dutchInput === dutchTimeInput;
                    return (
                      <button
                        key={slot.slotName}
                        type="button"
                        onClick={() => {
                          setCustomTimeMode(false);
                          setDutchTimeInput(slot.dutchInput);
                        }}
                        className={`text-left rounded-xl border p-3 text-[11px] space-y-0.5 transition-colors ${
                          active
                            ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {idx === 0 ? '★ ' : ''}{slot.slotName}
                        </p>
                        <p className="font-mono text-slate-600 dark:text-slate-300">{slot.dutchLabel}</p>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setCustomTimeMode(true)}
                    className={`text-left rounded-xl border p-3 text-[11px] space-y-0.5 transition-colors ${
                      customTimeMode || !scheduleCandidates.slice(0, 3).some((s) => s.dutchInput === dutchTimeInput)
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <p className="font-semibold text-slate-900 dark:text-white">4. Zelf kiezen</p>
                    <p className="text-slate-500 dark:text-slate-400">Eigen datum &amp; tijd (NL)</p>
                  </button>
                </div>

                {(customTimeMode || !scheduleCandidates.slice(0, 3).some((s) => s.dutchInput === dutchTimeInput)) && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <input
                      type="datetime-local"
                      value={dutchTimeInput}
                      onChange={(e) => setDutchTimeInput(e.target.value)}
                      className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tijdzone: Europe/Amsterdam (CET/CEST automatisch).
                    </span>
                  </div>
                )}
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

              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Blijven kijken % (Studio)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      value={studioViewedPctInput}
                      onChange={(e) => setStudioViewedPctInput(e.target.value)}
                      placeholder="bijv. 68.5"
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Gem. bekeken % (APV)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={250}
                      step={0.1}
                      value={manualApvPctInput}
                      onChange={(e) => setManualApvPctInput(e.target.value)}
                      placeholder="bijv. 82.0"
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                    />
                  </label>
                </div>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Ontbreekt een cijfer uit de API? Typ het hier zelf in zodat de Leerloop er direct op doorrekent (conclusies pas vanaf 10 video’s).
                </span>
              </div>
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
                className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving
                  ? 'Opslaan…'
                  : `Goedkeuren & inplannen (${scheduledDutchLabel})`}
              </button>
            </div>
          </section>

          {/* Beslissingslog (ingeklapt) */}
          <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <summary className="cursor-pointer list-none flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white select-none">
              <span className="inline-flex items-center gap-1.5">
                <HelpCircle className="h-4 w-4 text-slate-500" />
                Beslissingslog bekijken ({decisionItems.length})
              </span>
              <span className="text-[11px] font-normal text-slate-500">Uitleg keuzes</span>
            </summary>

            <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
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
          </details>
        </>
      )}
    </div>
  );
}
