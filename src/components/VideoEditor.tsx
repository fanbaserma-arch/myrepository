import { useEffect, useMemo, useRef, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  createSignedVideoUrl,
  deletePrivateVideoFiles,
  formatBytesNl,
  formatDateTimeNl,
  uploadPrivateVideoAsset,
} from '@/lib/storage';
import {
  deleteLocalVideo,
  removeLocalVideoFromAllStores,
  upsertLocalVideo,
} from '@/lib/localVideos';
import {
  decodeAutoMusic,
  detectMusicMood,
  encodeAutoMusic,
  isUploadedMusicPath,
  moodDisplayLabel,
  MUSIC_MOOD_OPTIONS,
  MusicMood,
  playMusicMoodPreview,
  stopMusicMoodPreview,
} from '@/scene/music';
import { defaultEmotionForPose, sanitizeEmotion, sanitizePose } from '@/scene/poses';
import {
  buildSceneTimeline,
  estimateBeatSeconds,
  normalizeBeatTitle,
  sanitizeBeats,
  sanitizeCamera,
  sanitizeLighting,
  sanitizeProp,
  sanitizeScenicAction,
  splitScriptToBeats,
} from '@/scene/timeline';
import {
  ALLOWED_CAMERAS,
  ALLOWED_EMOTIONS,
  ALLOWED_LIGHTINGS,
  ALLOWED_POSES,
  ALLOWED_PROPS,
  ALLOWED_ROOM_SETTINGS,
  ALLOWED_SCENIC_ACTIONS,
  Beat,
  BeatArrow,
  BeatCamera,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  BeatSpeechBubble,
  CAMERA_LABELS,
  EMOTION_LABELS,
  ExplainerVideoRow,
  FigureAt,
  FigureGender,
  FigureWho,
  LIGHTING_LABELS,
  POSE_LABELS,
  PoseName,
  PROP_LABELS,
  RenderProgress,
  ROOM_SETTING_LABELS,
  RoomSetting,
  SCENIC_ACTION_LABELS,
  SceneLighting,
  ScenicAction,
  SpeechBubbleStyle,
  VideoFormat,
  VideoTempo,
  videoStatusLabel,
} from '@/scene/types';
import {
  buildMostViralVideoDraft,
  buildUnspokenStandardPackage,
  HookCandidate,
  ResearchCitation,
  runQualityCheckChecklist,
  UnspokenFactualClaim,
  UnspokenProductionRow,
} from '@/scene/unspokenStandard';
import { repairBeatsForQualityGate, runPreExportQualityGate } from '@/scene/exportQualityGate';
import { generateHpcStoryboardPackage, HpcStoryboardPackage } from '@/scene/hpcDirector';
import { auditShortRetention, YoutubeShortMetric } from '@/scene/viralEngine';
import CustomThumbnailCard from './CustomThumbnailCard';
import HpcDirectorPanel from './HpcDirectorPanel';
import ThumbnailSelector from './ThumbnailSelector';
import VideoPreviewPlayer from './VideoPreviewPlayer';
import { UNSPOKEN_SCENE_LIBRARY } from '@/scene/unspokenLibrary';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Clapperboard,
  Download,
  FileText,
  Loader2,
  Music,
  PenLine,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Split,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  userId: string;
  localOnly: boolean;
  video: ExplainerVideoRow | null;
  snapshots?: YoutubeShortMetric[];
  existingVideos?: ExplainerVideoRow[];
  onSaved: (selectedId: string) => Promise<void>;
  onDeleted: () => Promise<void>;
}

function speechSignature(beats: Beat[], tempo: VideoTempo, voice: string): string {
  const safeBeats = Array.isArray(beats) ? beats : [];
  return JSON.stringify({
    tempo,
    voice,
    says: safeBeats.map((b) =>
      b?.sectionCard
        ? `§card:${b.sectionCard.number ?? ''}:${b.sectionCard.title}`
        : (b?.say ?? '').trim(),
    ),
  });
}

function beatsVisualSignature(beats: Beat[]): string {
  const safeBeats = Array.isArray(beats) ? beats : [];
  return JSON.stringify(sanitizeBeats(safeBeats));
}

function joinSpokenScript(beats: Beat[]): string {
  return beats
    .filter((b) => !b?.sectionCard)
    .map((b) => String(b?.say ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

export default function VideoEditor({
  supabase,
  userId,
  localOnly,
  video,
  snapshots = [],
  existingVideos = [],
  onSaved,
  onDeleted,
}: Props) {
  const [creationMode, setCreationMode] = useState<'eigen' | 'viral' | 'hpc'>('eigen');
  const [hpcPackage, setHpcPackage] = useState<HpcStoryboardPackage | null>(null);
  const [showHpcOnExisting, setShowHpcOnExisting] = useState(false);
  const [title, setTitle] = useState('');
  const [script, setScript] = useState('');
  const [format, setFormat] = useState<VideoFormat>('9:16');
  const [autoLength, setAutoLength] = useState<boolean>(true);
  const [targetSeconds, setTargetSeconds] = useState<number>(60);
  const [tempo, setTempo] = useState<VideoTempo>('normaal');
  const [voice, setVoice] = useState<string>('en-US-AndrewNeural');
  const [musicPath, setMusicPath] = useState<string | null>('auto:auto');
  const [beats, setBeats] = useState<Beat[]>([]);
  const [hookCandidates, setHookCandidates] = useState<HookCandidate[]>([]);
  const [researchCitation, setResearchCitation] = useState<ResearchCitation | null>(null);
  const [exactSentence, setExactSentence] = useState<string>('');
  const [researchNotes, setResearchNotes] = useState<string[]>([]);
  const [unspokenTable, setUnspokenTable] = useState<UnspokenProductionRow[]>([]);
  const [unspokenClaims, setUnspokenClaims] = useState<UnspokenFactualClaim[]>([]);
  const [viralVariantIdx, setViralVariantIdx] = useState<number>(0);
  const [partnerGender, setPartnerGender] = useState<'girl' | 'boy'>('girl');

  const [musicSignedUrl, setMusicSignedUrl] = useState<string | null>(null);
  const [voiceoverSignedUrl, setVoiceoverSignedUrl] = useState<string | null>(null);
  const [finalSignedUrl, setFinalSignedUrl] = useState<string | null>(null);
  const [finalDownloadUrl, setFinalDownloadUrl] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [previewingMusic, setPreviewingMusic] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prevVideoIdRef = useRef<string | null | undefined>(undefined);

  function applyPartnerGenderToBeatsList(list: Beat[], secondaryGender: 'girl' | 'boy'): Beat[] {
    return list.map((b) =>
      b.manualOverride
        ? b
        : {
            ...b,
            figures: b.figures.map((f) => ({
              ...f,
              gender: f.who === 'b' ? secondaryGender : 'boy',
            })),
          },
    );
  }

  function applyHpcPackage(pkg: HpcStoryboardPackage, infoMessage?: string) {
    setHpcPackage(pkg);
    setTitle(pkg.title);
    setScript(pkg.script);
    setFormat(pkg.format);
    setAutoLength(false);
    setTargetSeconds(pkg.metadata.targetSeconds);
    setTempo(pkg.tempo);
    setVoice(pkg.voice);
    setMusicPath(pkg.musicPath);
    setBeats(sanitizeBeats(applyPartnerGenderToBeatsList(pkg.beats, partnerGender), splitOpts));
    setHookCandidates([]);
    setResearchCitation(null);
    setExactSentence('');
    setResearchNotes([]);
    setUnspokenTable([]);
    setUnspokenClaims([]);
    setError(null);
    setMessage(
      infoMessage ??
        `HPC-storyboard klaar (${pkg.metadata.formaat} · ${pkg.metadata.doellengte} · ${pkg.rows.length} beats): direct geladen in editor & live voorbeeld.`,
    );
  }

  function applyUnspokenPackage(pkg: ReturnType<typeof buildMostViralVideoDraft>, infoMessage: string) {
    setHpcPackage(null);
    setTitle(pkg.title);
    setScript(pkg.script);
    setFormat(pkg.format);
    setAutoLength(false);
    setTargetSeconds(Math.min(26, Math.max(20, Math.ceil(pkg.estimatedDurationSec))));
    setTempo(pkg.tempo);
    setVoice(pkg.voice);
    setMusicPath(pkg.musicPath);
    setBeats(sanitizeBeats(applyPartnerGenderToBeatsList(pkg.beats, partnerGender), splitOpts));
    setHookCandidates(pkg.hookCandidates);
    setResearchCitation(pkg.researchCitation);
    setExactSentence(pkg.exactSentence);
    setResearchNotes(pkg.researchNotes);
    setUnspokenTable(pkg.productionTable ?? []);
    setUnspokenClaims(pkg.factualClaims ?? []);
    setError(null);
    setMessage(infoMessage);
  }

  function handleSelectCreationMode(nextMode: 'eigen' | 'viral' | 'hpc', variantSeedOverride?: number) {
    setCreationMode(nextMode);
    if (nextMode === 'eigen') {
      setHpcPackage(null);
      setError(null);
      setMessage(null);
      if (!video) {
        setTitle('');
        setScript('');
        setFormat('9:16');
        setAutoLength(true);
        setTargetSeconds(60);
        setTempo('normaal');
        setVoice('en-US-AndrewNeural');
        setMusicPath('auto:auto');
        setBeats([]);
        setHookCandidates([]);
        setResearchCitation(null);
        setExactSentence('');
        setResearchNotes([]);
      }
      return;
    }

    if (nextMode === 'hpc') {
      const pkg = generateHpcStoryboardPackage({
        topic: title.trim() || 'Why quiet self-control beats loud confidence',
        format,
        targetSeconds: format === '16:9' ? Math.min(480, Math.max(45, targetSeconds)) : 38,
        language: 'en',
        tempo,
      });
      applyHpcPackage(pkg);
      return;
    }

    const seed = variantSeedOverride ?? viralVariantIdx;
    const basePkg = buildMostViralVideoDraft({
      snapshots,
      videos: existingVideos,
      lockedVoice: voice.startsWith('en-') ? voice : 'en-US-AndrewNeural',
      language: 'en',
    });
    const pkg =
      seed > 0
        ? buildUnspokenStandardPackage({
            topicOrTitle: basePkg.title,
            language: 'en',
            lockedVoice: basePkg.voice,
            musicMode: basePkg.musicPath,
            preferredHookType:
              seed % 3 === 1 ? 'claim_contrast' : seed % 3 === 2 ? 'story_situation' : 'question_curiosity',
            variantSeed: seed,
            researchNotes: basePkg.researchNotes,
          })
        : basePkg;
    applyUnspokenPackage(
      pkg,
      `Meest virale video onderzocht (${pkg.wordCount} woorden · ~${pkg.estimatedDurationSec.toFixed(1)}s): titel, 5 hooks, script, poses, muziek en bron staan klaar.`,
    );
  }

  useEffect(() => {
    const nextId = video?.id ?? null;
    if (prevVideoIdRef.current !== nextId) {
      setError(null);
      setMessage(null);
      setHpcPackage(null);
      setShowHpcOnExisting(false);
      prevVideoIdRef.current = nextId;
    }
    if (video) {
      setCreationMode('eigen');
      setTitle(video.title || '');
      setScript(video.script || '');
      setFormat(video.format === '16:9' ? '16:9' : '9:16');
      setAutoLength(true);
      setTargetSeconds(video.target_seconds || 60);
      setTempo(video.tempo === 'rustig' || video.tempo === 'snel' ? video.tempo : 'normaal');
      setVoice(video.voice || 'en-US-AndrewNeural');
      setMusicPath(video.music_path ?? 'auto:auto');
      const rp = video.render_progress as RenderProgress | undefined;
      const savedBeatsRaw = Array.isArray(video.beats) ? video.beats : [];
      const savedPartnerGen: 'girl' | 'boy' | undefined =
        rp?.default_character_b === 'boy' || rp?.default_character_b === 'girl'
          ? rp.default_character_b
          : (() => {
              for (const b of savedBeatsRaw) {
                const fb = Array.isArray(b?.figures) ? b.figures.find((f) => f?.who === 'b') : undefined;
                if (fb?.gender === 'boy' || fb?.gender === 'girl') return fb.gender;
              }
              return undefined;
            })();
      const resolvedPartnerGen: 'girl' | 'boy' = savedPartnerGen ?? 'girl';
      setPartnerGender(resolvedPartnerGen);
      setBeats(
        sanitizeBeats(savedBeatsRaw, {
          defaultPrimaryGender: 'boy',
          defaultSecondaryGender: resolvedPartnerGen,
        }),
      );
      setHookCandidates(Array.isArray(rp?.hook_candidates) ? (rp.hook_candidates as HookCandidate[]) : []);
      setResearchCitation((rp?.research_citation as ResearchCitation | null | undefined) ?? null);
      setExactSentence(typeof rp?.exact_sentence === 'string' ? rp.exact_sentence : '');
      setResearchNotes([]);
    } else {
      setCreationMode('eigen');
      setTitle('');
      setScript('');
      setFormat('9:16');
      setAutoLength(true);
      setTargetSeconds(60);
      setTempo('normaal');
      setVoice('en-US-AndrewNeural');
      setMusicPath('auto:auto');
      setBeats([]);
      setHookCandidates([]);
      setResearchCitation(null);
      setExactSentence('');
      setResearchNotes([]);
    }
  }, [video]);

  useEffect(() => {
    let active = true;
    if (!supabase || localOnly) {
      setMusicSignedUrl(null);
      setVoiceoverSignedUrl(null);
      setFinalSignedUrl(null);
      setFinalDownloadUrl(null);
      return;
    }
    const dlName = `${(video?.title || 'uitlegvideo').replace(/[^a-z0-9_-]/gi, '_')}.mp4`;
    const uploadedMusic = isUploadedMusicPath(musicPath) ? musicPath : null;
    (async () => {
      const [mUrl, vUrl, fUrl, fDlUrl] = await Promise.all([
        createSignedVideoUrl(supabase, uploadedMusic, 3600),
        createSignedVideoUrl(supabase, video?.voiceover_path, 3600),
        createSignedVideoUrl(supabase, video?.final_video_path, 3600),
        createSignedVideoUrl(supabase, video?.final_video_path, 3600, dlName),
      ]);
      if (!active) return;
      setMusicSignedUrl(mUrl);
      setVoiceoverSignedUrl(vUrl);
      setFinalSignedUrl(fUrl);
      setFinalDownloadUrl(fDlUrl);
    })();
    return () => {
      active = false;
    };
  }, [supabase, localOnly, musicPath, video?.voiceover_path, video?.final_video_path, video?.title]);

  const savedSpeechMatches = useMemo(() => {
    if (!video) return false;
    const savedBeats = sanitizeBeats(Array.isArray(video.beats) ? video.beats : []);
    return (
      speechSignature(savedBeats, video.tempo, video.voice) ===
      speechSignature(sanitizeBeats(beats), tempo, voice)
    );
  }, [video, beats, tempo, voice]);

  const beatDurations = useMemo(() => {
    if (
      savedSpeechMatches &&
      video &&
      Array.isArray(video.beat_durations) &&
      video.beat_durations.length === beats.length
    ) {
      return video.beat_durations;
    }
    return undefined;
  }, [savedSpeechMatches, video, beats.length]);

  const splitOpts = useMemo(
    () => ({ defaultPrimaryGender: 'boy' as const, defaultSecondaryGender: partnerGender, format }),
    [partnerGender, format],
  );

  const previewBeats = useMemo(
    () => (beats.length > 0 ? beats : script.trim() ? splitScriptToBeats(script, splitOpts) : []),
    [beats, script, splitOpts],
  );

  const timeline = useMemo(
    () => buildSceneTimeline(beats, tempo, beatDurations),
    [beats, tempo, beatDurations],
  );

  const autoTargetSeconds = useMemo(() => {
    const sourceSecs =
      beats.length > 0
        ? timeline.totalSeconds
        : script.trim()
          ? buildSceneTimeline(splitScriptToBeats(script, splitOpts), tempo).totalSeconds
          : 30;
    return Math.min(720, Math.max(15, Math.ceil(sourceSecs + 0.5)));
  }, [beats.length, timeline.totalSeconds, script, tempo, splitOpts]);

  const clampedTarget = autoLength
    ? autoTargetSeconds
    : Math.min(720, Math.max(15, Number(targetSeconds) || 60));
  const remainingSec = Math.round((clampedTarget - timeline.totalSeconds) * 10) / 10;
  const safeBeats = Array.isArray(beats) ? beats : [];
  const hasEmptyBeatSay = safeBeats.some((b) => !b?.sectionCard && !String(b?.say ?? '').trim());
  const exceedsLength = autoLength
    ? timeline.totalSeconds > 720
    : timeline.totalSeconds > clampedTarget;
  const detectedMood = useMemo(() => detectMusicMood(script), [script]);
  const hasUploadedMusic = isUploadedMusicPath(musicPath);
  const retentionAudit = useMemo(() => {
    const activeBeats = beats.length > 0 ? beats : script.trim() ? splitScriptToBeats(script, splitOpts) : [];
    if (activeBeats.length === 0) return null;
    return auditShortRetention(title, activeBeats, tempo);
  }, [beats, script, title, tempo, splitOpts]);
  const qualityCheck = useMemo(() => {
    const activeBeats = beats.length > 0 ? beats : script.trim() ? splitScriptToBeats(script, splitOpts) : [];
    if (activeBeats.length === 0) return null;
    return runQualityCheckChecklist({
      beats: activeBeats,
      tempo,
      script,
      beatDurations,
      titleOrTopic: title,
      researchCitation: researchCitation ?? undefined,
    });
  }, [beats, script, tempo, beatDurations, title, researchCitation, splitOpts]);
  const exportGate = useMemo(() => {
    const activeBeats = beats.length > 0 ? beats : script.trim() ? splitScriptToBeats(script, splitOpts) : [];
    return runPreExportQualityGate({
      script: script.trim() || activeBeats.map((b) => b.say).join(' '),
      beats: activeBeats,
      whisperWords: beats.length > 0 && savedSpeechMatches ? (video?.whisper_words ?? []) : [],
      format,
    });
  }, [beats, script, savedSpeechMatches, video?.whisper_words, format, splitOpts]);
  const [showSampledFrames, setShowSampledFrames] = useState(true);
  const selectedMusicMood: MusicMood = decodeAutoMusic(musicPath);

  useEffect(() => {
    return () => {
      stopMusicMoodPreview();
    };
  }, []);

  useEffect(() => {
    stopMusicMoodPreview();
    setPreviewingMusic(false);
  }, [selectedMusicMood, hasUploadedMusic]);

  function handleToggleMusicPreview() {
    if (previewingMusic) {
      stopMusicMoodPreview();
      setPreviewingMusic(false);
      return;
    }
    if (selectedMusicMood === 'none') return;
    const moodToPlay = selectedMusicMood === 'auto' ? detectedMood : selectedMusicMood;
    setPreviewingMusic(true);
    playMusicMoodPreview(moodToPlay, () => setPreviewingMusic(false));
  }

  const isWorkerActive =
    video !== null &&
    ['queued', 'voicing', 'rendering', 'checking'].includes(video.status);

  function handleSplitSentences(
    sourceScript = script,
    overridePartnerGender: 'girl' | 'boy' = partnerGender,
  ) {
    setError(null);
    const next = splitScriptToBeats(sourceScript, {
      defaultPrimaryGender: 'boy',
      defaultSecondaryGender: overridePartnerGender,
      format,
    });
    if (next.length === 0) {
      setError('Plak of upload eerst een script om te analyseren.');
      return;
    }
    const nextTl = buildSceneTimeline(next, tempo);
    setBeats(next);
    setMessage(
      `Script geanalyseerd in ${next.length} gevarieerde beats (~${nextTl.totalSeconds.toFixed(1)} s automatisch bepaald).`,
    );
  }

  async function handleScriptFileUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setMessage(null);
    if (file.size > 512 * 1024) {
      setError('Scriptbestand mag maximaal 512 KB zijn.');
      return;
    }
    const text = (await file.text()).trim();
    if (!text) {
      setError('Het geüploade scriptbestand is leeg.');
      return;
    }
    setScript(text);
    if (!title.trim()) {
      const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (baseName) setTitle(baseName);
    }
    handleSplitSentences(text);
  }

  function updateBeat(idx: number, patch: Partial<Beat>, markManual = false) {
    const manualKeys: Array<keyof Beat> = [
      'say',
      'title',
      'prop',
      'lighting',
      'camera',
      'cameraFocus',
      'arrow',
      'speechBubbles',
      'scenicAction',
      'roomSetting',
      'sceneImageId',
      'sceneImageUrl',
      'motionCard',
      'stylePalette',
      'barrier',
      'contrastTone',
      'figures',
      'sectionCard',
      'loopEnding',
    ];
    const touchesManual = markManual || manualKeys.some((k) => k in patch);
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== idx) return b;
        const merged: Beat = { ...b, ...patch };
        if (typeof patch.title === 'string') {
          merged.title = patch.title.toUpperCase();
        }
        if (touchesManual && !b.sectionCard) {
          merged.manualOverride = true;
        }
        return merged;
      }),
    );
    if ('say' in patch) {
      const nextBeats = beats.map((b, i) => (i === idx ? { ...b, ...patch } : b));
      setScript(joinSpokenScript(nextBeats));
    }
  }

  function updateFigure(beatIdx: number, figIdx: number, patch: Partial<BeatFigure>) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx) return b;
        let nextFigs: BeatFigure[] = b.figures.map((f, j) => {
          if (j !== figIdx) return f;
          const nextPose = patch.pose !== undefined ? sanitizePose(patch.pose) : f.pose;
          const prevDefault = defaultEmotionForPose(f.pose);
          const nextEmotion =
            patch.emotion !== undefined
              ? (sanitizeEmotion(patch.emotion) ?? defaultEmotionForPose(nextPose))
              : patch.pose !== undefined && (!f.emotion || f.emotion === prevDefault)
                ? defaultEmotionForPose(nextPose)
                : f.emotion;
          const nextFx =
            patch.pose !== undefined && nextPose === 'shout' && !f.fx
              ? 'dragon_shout'
              : f.fx;
          return {
            ...f,
            ...patch,
            pose: nextPose,
            ...(nextEmotion ? { emotion: nextEmotion } : {}),
            ...(nextFx ? { fx: nextFx } : {}),
          };
        });

        let nextScenic = b.scenicAction;
        let nextCamera = b.camera;
        if (patch.pose !== undefined) {
          const chosenPose = sanitizePose(patch.pose);
          // Voeg alleen automatisch een tegenspeler toe als er nog geen poppetje B is
          const partnerTemplates: Partial<Record<PoseName, Omit<BeatFigure, 'who' | 'at'>>> = {
            punch: { pose: 'fall_shock', emotion: 'shocked' },
            walk_and_punch: { pose: 'fall_shock', emotion: 'shocked' },
            hug: { pose: 'hug', emotion: 'happy' },
            kiss: { pose: 'kiss', emotion: 'in_love' },
            argue: { pose: 'argue', emotion: 'angry' },
            whisper: { pose: 'listen', emotion: 'curious' },
            pull_strings: { pose: 'cower_small', emotion: 'anxious', scale: 0.76 },
            gossip_whisper: { pose: 'turn_away', emotion: 'sad' },
            door_slam: { pose: 'step_back', emotion: 'shocked' },
            open_door: { pose: 'walk_toward', emotion: 'curious' },
          };
          const partnerSpec = partnerTemplates[chosenPose];
          if (partnerSpec && nextFigs.length === 1 && figIdx === 0 && !b.manualOverride) {
            const f0 = nextFigs[0];
            const mainAt: FigureAt = f0.at === 'right' ? 'right' : 'left';
            const partnerAt: FigureAt = mainAt === 'right' ? 'left' : 'right';
            nextFigs = [
              { ...f0, at: mainAt },
              { who: 'b', ...partnerSpec, at: partnerAt },
            ];
          }

          const poseScenicMap: Partial<Record<PoseName, ScenicAction>> = {
            litter_trash: 'trash_bin',
            scroll_phone: 'phone_glow',
            pull_strings: 'puppet_strings',
            brag_tall: 'pedestal',
            gossip_whisper: 'gossip_arcs',
            check_watch: 'clock_giant',
          };
          if (poseScenicMap[chosenPose]) {
            nextScenic = poseScenicMap[chosenPose];
          }
          const hasScenicPose =
            Boolean(poseScenicMap[chosenPose]) ||
            chosenPose === 'door_slam' ||
            chosenPose === 'open_door' ||
            chosenPose === 'climb_stairs' ||
            chosenPose === 'sit_think';
          if (hasScenicPose && (nextCamera === 'overhead' || nextCamera === 'close_up_eyes')) {
            nextCamera = 'normal';
          }
        }

        return {
          ...b,
          figures: nextFigs,
          ...(nextScenic !== undefined ? { scenicAction: nextScenic } : {}),
          ...(nextCamera !== undefined ? { camera: nextCamera } : {}),
          manualOverride: true,
        };
      }),
    );
  }

  function swapFigures(beatIdx: number) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx || b.figures.length < 2) return b;
        const [fA, fB] = b.figures;
        const nextA: BeatFigure = {
          ...fA,
          pose: fB.pose,
          emotion: fB.emotion,
          ...(fB.fx ? { fx: fB.fx } : { fx: undefined }),
          ...(fB.scale !== undefined ? { scale: fB.scale } : { scale: undefined }),
        };
        const nextB: BeatFigure = {
          ...fB,
          pose: fA.pose,
          emotion: fA.emotion,
          ...(fA.fx ? { fx: fA.fx } : { fx: undefined }),
          ...(fA.scale !== undefined ? { scale: fA.scale } : { scale: undefined }),
        };
        const nextBubbles = Array.isArray(b.speechBubbles)
          ? b.speechBubbles.map((sb) => ({ ...sb, who: (sb.who === 'b' ? 'a' : 'b') as FigureWho }))
          : undefined;
        const nextArrow: BeatArrow | undefined = b.arrow
          ? {
              from: b.arrow.from === 'b' ? 'a' : 'b',
              to: b.arrow.to === 'b' ? 'a' : 'b',
            }
          : undefined;
        return {
          ...b,
          figures: [nextA, nextB],
          ...(nextBubbles ? { speechBubbles: nextBubbles } : {}),
          ...(nextArrow ? { arrow: nextArrow } : {}),
          manualOverride: true,
        };
      }),
    );
  }

  function addSpeechBubble(beatIdx: number, who: FigureWho) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx) return b;
        const cur = Array.isArray(b.speechBubbles) ? b.speechBubbles : [];
        if (cur.length >= 2) return b;
        let nextFigs = b.figures;
        if (who === 'b' && !nextFigs.some((f) => f.who === 'b')) {
          nextFigs = [
            nextFigs[0] ? { ...nextFigs[0], at: nextFigs[0].at === 'center' ? 'left' : nextFigs[0].at, gender: 'boy' } : { who: 'a', pose: 'listen', at: 'left', emotion: 'curious', gender: 'boy' },
            { who: 'b', pose: 'think', at: 'right', emotion: 'curious', gender: partnerGender },
          ];
        }
        const nextBubbles: BeatSpeechBubble[] = [
          ...cur,
          { who, text: who === 'b' ? 'Hmm...' : 'Echt?', style: who === 'b' ? 'thought' : 'normal' },
        ];
        return { ...b, figures: nextFigs, speechBubbles: nextBubbles, manualOverride: true };
      }),
    );
  }

  function updateSpeechBubble(beatIdx: number, bubbleIdx: number, patch: Partial<BeatSpeechBubble>) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx) return b;
        const cur = Array.isArray(b.speechBubbles) ? b.speechBubbles : [];
        const nextBubbles = cur.map((sb, j) => (j === bubbleIdx ? { ...sb, ...patch } : sb));
        return { ...b, speechBubbles: nextBubbles, manualOverride: true };
      }),
    );
  }

  function removeSpeechBubble(beatIdx: number, bubbleIdx: number) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx) return b;
        const cur = Array.isArray(b.speechBubbles) ? b.speechBubbles : [];
        const nextBubbles = cur.filter((_, j) => j !== bubbleIdx);
        return { ...b, speechBubbles: nextBubbles, manualOverride: true };
      }),
    );
  }

  function resetBeatToAuto(beatIdx: number) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx) return b;
        if (!b.sectionCard) {
          const auto = splitScriptToBeats(b.say, splitOpts);
          if (auto.length > 0) {
            return { ...auto[0], say: b.say };
          }
        }
        const rest: Beat = { ...b };
        delete rest.manualOverride;
        const [realigned] = sanitizeBeats([{ ...rest, speechBubbles: undefined }], splitOpts);
        return realigned ?? rest;
      }),
    );
  }

  function toggleSecondFigure(beatIdx: number) {
    setBeats((prev) =>
      prev.map((b, i) => {
        if (i !== beatIdx) return b;
        if (b.figures.length >= 2) {
          const onlyA = b.figures.slice(0, 1);
          const keptBubbles = Array.isArray(b.speechBubbles)
            ? b.speechBubbles.filter((sb) => sb.who !== 'b')
            : undefined;
          return {
            ...b,
            figures: onlyA,
            arrow: undefined,
            ...(keptBubbles ? { speechBubbles: keptBubbles } : {}),
            manualOverride: true,
          };
        }
        return {
          ...b,
          figures: [
            b.figures[0] ? { ...b.figures[0], gender: 'boy' } : { who: 'a', pose: 'idle', at: 'left', emotion: 'neutral', gender: 'boy' },
            { who: 'b', pose: 'listen', at: 'right', emotion: 'curious', gender: partnerGender },
          ],
          manualOverride: true,
        };
      }),
    );
  }

  function addEmptyBeat() {
    setBeats((prev) => [
      ...prev,
      { say: '', figures: [{ who: 'a', pose: 'idle', at: 'center' }], title: '' },
    ]);
  }

  function removeBeat(idx: number) {
    const next = beats.filter((_, i) => i !== idx);
    setBeats(next);
    setScript(joinSpokenScript(next));
  }

  function arrowValue(arrow?: BeatArrow): string {
    if (!arrow) return 'none';
    return `${arrow.from}->${arrow.to}`;
  }

  function parseArrowValue(val: string): BeatArrow | undefined {
    if (val === 'none') return undefined;
    const [from, to] = val.split('->') as [FigureWho, FigureWho];
    if ((from === 'a' || from === 'b') && (to === 'a' || to === 'b')) {
      return { from, to };
    }
    return undefined;
  }

  function handlePickHookCandidate(cand: HookCandidate) {
    setError(null);
    const working = beats.length > 0 ? [...beats] : splitScriptToBeats(script, splitOpts);
    if (working.length > 0) {
      working[0] = {
        ...working[0],
        say: cand.hook,
        title: cand.beatTitle,
        manualOverride: true,
      };
      const sanitized = sanitizeBeats(working, splitOpts);
      setBeats(sanitized);
      setScript(joinSpokenScript(sanitized));
      setMessage(`Hook gewisseld naar: “${cand.hook}” (${cand.score}/20).`);
    }
  }

  function handleAutoRegenerateWithinRules() {
    const pkg = buildUnspokenStandardPackage({
      topicOrTitle: title.trim() || 'Calm respect under pressure',
      language: 'en',
      lockedVoice: voice.startsWith('en-') ? voice : 'en-US-AndrewNeural',
      musicMode: musicPath ?? 'auto:auto',
      variantSeed: viralVariantIdx + 1,
      researchNotes,
    });
    setViralVariantIdx((n) => n + 1);
    applyUnspokenPackage(
      pkg,
      `Hergeschreven binnen alle Shorts-regels: ${pkg.wordCount} woorden · ${pkg.estimatedDurationSec.toFixed(1)}s · max shot ${pkg.qualityCheck.maxShotSec.toFixed(1)}s.`,
    );
  }

  async function saveVideoRow(nextStatus?: 'draft' | 'queued'): Promise<string> {
    let workingBeats = beats;
    if (workingBeats.length === 0 && script.trim()) {
      workingBeats = splitScriptToBeats(script, splitOpts);
    }
    const savedBeatsRaw = video && Array.isArray(video.beats) ? video.beats : [];
    const lockedWorkingBeats = video
      ? workingBeats.map((b, i) => {
          if (b.sectionCard || b.manualOverride) return b;
          const orig = savedBeatsRaw[i];
          if (!orig || JSON.stringify(b) !== JSON.stringify(orig)) {
            return { ...b, manualOverride: true };
          }
          return b;
        })
      : workingBeats;
    const cleanBeats = sanitizeBeats(lockedWorkingBeats, splitOpts);
    setBeats(cleanBeats);
    const cleanTitle = title.trim() || 'Untitled Explainer';
    const computedTimeline = buildSceneTimeline(cleanBeats, tempo);
    const resolvedTarget = autoLength
      ? Math.min(720, Math.max(15, Math.ceil(computedTimeline.totalSeconds + 0.5)))
      : clampedTarget;

    let queuedBeats = cleanBeats;
    if (nextStatus === 'queued') {
      queuedBeats = cleanBeats.filter(
        (b) => Boolean(b?.sectionCard) || String(b?.say ?? '').trim().length > 0,
      );
      if (!queuedBeats.some((b) => String(b?.say ?? '').trim().length > 0)) {
        throw new Error('Plak of upload eerst een script voordat je de video in de wachtrij zet.');
      }
    }
    const effectiveBeats = nextStatus === 'queued' ? queuedBeats : cleanBeats;
    const effectiveTimeline = nextStatus === 'queued' ? buildSceneTimeline(effectiveBeats, tempo) : computedTimeline;
    const effectiveTarget =
      nextStatus === 'queued'
        ? Math.min(720, Math.max(15, Math.max(resolvedTarget, Math.ceil(effectiveTimeline.totalSeconds + 0.5))))
        : resolvedTarget;

    const currentQc = runQualityCheckChecklist({
      beats: effectiveBeats,
      tempo,
      script: script.trim() || effectiveBeats.map((b) => b?.say ?? '').join(' '),
      titleOrTopic: cleanTitle,
      researchCitation: researchCitation ?? undefined,
    });

    const savedVisualsMatch = video
      ? beatsVisualSignature(savedBeatsRaw) === beatsVisualSignature(effectiveBeats)
      : false;

    const existingRp = (video?.render_progress as RenderProgress | undefined) ?? {};
    const keptRp: RenderProgress =
      nextStatus === 'queued' || !savedSpeechMatches || !savedVisualsMatch
        ? { ...existingRp, chunks: undefined }
        : { ...existingRp };
    const nextRenderProgress: RenderProgress = {
      ...(nextStatus === 'queued' ? {} : keptRp),
      ...(hookCandidates.length > 0 ? { hook_candidates: hookCandidates } : {}),
      ...(researchCitation ? { research_citation: researchCitation } : {}),
      flagged_no_research: currentQc.flaggedNoSource,
      exact_sentence: exactSentence || undefined,
      quality_check: currentQc as unknown as Record<string, unknown>,
      default_character_a: 'boy',
      default_character_b: partnerGender,
    };

    if (localOnly || !supabase) {
      if (nextStatus === 'queued') {
        throw new Error('Zet eerst éénmalig de Supabase-tabel klaar (zie knop bovenaan) om naar de cloud-worker te sturen.');
      }
      const saved = upsertLocalVideo({
        id: video?.id,
        userId,
        title: cleanTitle,
        script: script.trim(),
        format,
        targetSeconds: effectiveTarget,
        tempo,
        voice,
        musicPath,
        beats: effectiveBeats,
        renderProgress: nextRenderProgress,
      });
      return saved.id;
    }

    const basePayload = {
      user_id: userId,
      title: cleanTitle,
      script: script.trim(),
      format,
      target_seconds: effectiveTarget,
      tempo,
      voice,
      music_path: musicPath,
      beats: effectiveBeats,
      render_progress: nextRenderProgress,
    };

    if (!video) {
      const insertPayload = {
        ...basePayload,
        status: nextStatus ?? 'draft',
        last_completed_step: nextStatus === 'queued' ? 'queued' : 'draft',
        error_message: null,
      };
      const { data, error: insErr } = await supabase
        .from('explainer_videos')
        .insert(insertPayload)
        .select('id')
        .single();
      if (insErr || !data) throw new Error(insErr?.message || 'Kon video niet opslaan.');
      return data.id as string;
    }

    const updatePayload: Record<string, unknown> = { ...basePayload };
    if (nextStatus === 'queued') {
      updatePayload.status = 'queued';
      updatePayload.last_completed_step = 'queued';
      updatePayload.error_message = null;
      updatePayload.beat_durations = [];
      updatePayload.voiceover_path = null;
      updatePayload.voiceover_duration = null;
      updatePayload.whisper_words = [];
      updatePayload.render_progress = nextRenderProgress;
      updatePayload.rendered_video_path = null;
      updatePayload.final_video_path = null;
      updatePayload.file_size_bytes = null;
    } else if (nextStatus === 'draft') {
      updatePayload.status = 'draft';
      if (!savedSpeechMatches) {
        updatePayload.beat_durations = [];
        updatePayload.voiceover_path = null;
        updatePayload.voiceover_duration = null;
        updatePayload.whisper_words = [];
        updatePayload.render_progress = nextRenderProgress;
        updatePayload.rendered_video_path = null;
        updatePayload.final_video_path = null;
        updatePayload.file_size_bytes = null;
        updatePayload.last_completed_step = 'draft';
      } else if (!savedVisualsMatch) {
        updatePayload.render_progress = nextRenderProgress;
        updatePayload.rendered_video_path = null;
        updatePayload.final_video_path = null;
        updatePayload.file_size_bytes = null;
        updatePayload.last_completed_step = video.voiceover_path ? 'voicing' : 'draft';
      }
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(video.id);
    if (isUuid) {
      const { data: updatedRow, error: upErr } = await supabase
        .from('explainer_videos')
        .update(updatePayload)
        .eq('id', video.id)
        .select('id')
        .maybeSingle();
      if (upErr) throw new Error(upErr.message);
      if (updatedRow?.id) {
        removeLocalVideoFromAllStores(userId, video.id);
        return updatedRow.id as string;
      }
    }

    const insertPayload = {
      ...basePayload,
      ...(isUuid ? { id: video.id } : {}),
      status: nextStatus ?? 'draft',
      last_completed_step: nextStatus === 'queued' ? 'queued' : 'draft',
      error_message: null,
    };
    const { data: insData, error: insErr } = await supabase
      .from('explainer_videos')
      .insert(insertPayload)
      .select('id')
      .single();
    if (insErr || !insData) throw new Error(insErr?.message || 'Kon video niet opslaan in Supabase.');
    removeLocalVideoFromAllStores(userId, video.id);
    return insData.id as string;
  }

  async function handleSaveDraft() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const id = await saveVideoRow('draft');
      setMessage(localOnly ? 'Concept lokaal opgeslagen in je browser.' : 'Concept opgeslagen in Supabase.');
      await onSaved(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opslaan mislukt.');
    }
    setBusy(false);
  }

  function handleRepairQualityGate() {
    const sourceBeats = beats.length > 0 ? beats : script.trim() ? splitScriptToBeats(script, splitOpts) : [];
    if (sourceBeats.length === 0) {
      setError('Voeg eerst scripttekst toe om automatisch te kunnen herstellen.');
      return;
    }
    const repaired = repairBeatsForQualityGate(sourceBeats, script, splitOpts);
    setBeats(repaired);
    setError(null);
    setMessage('Kwaliteitscheck automatisch hersteld: geel hoofdpersonage, juiste spreker, actieve houdingen en geldige kopteksten.');
  }

  async function handleQueue() {
    if (localOnly || !supabase) {
      setError('De cloud-wachtrij vereist een actieve Supabase-verbinding en database. Controleer bovenaan de SQL-tabel.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const id = await saveVideoRow('queued');
      const hasWarnings = exportGate.blocked || (format === '9:16' && Boolean(qualityCheck?.blocked));
      setMessage(
        hasWarnings
          ? 'Video staat in de wachtrij (met aandachtspunten uit de kwaliteitscheck). De Colab-worker pakt hem direct op.'
          : 'Video staat in de wachtrij (status: In wachtrij). De Colab-worker pakt dit concept automatisch op.',
      );
      await onSaved(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'In wachtrij zetten mislukt.');
    }
    setBusy(false);
  }

  async function handleRetry() {
    if (!video || !supabase || localOnly) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const savedBeatsRetry = Array.isArray(video.beats) ? video.beats : [];
      const lockedRetryBeats = beats.map((b, i) => {
        if (b.sectionCard || b.manualOverride) return b;
        const orig = savedBeatsRetry[i];
        if (!orig || JSON.stringify(b) !== JSON.stringify(orig)) {
          return { ...b, manualOverride: true };
        }
        return b;
      });
      const cleanBeats = sanitizeBeats(lockedRetryBeats, splitOpts);
      setBeats(cleanBeats);
      const speechValid = savedSpeechMatches && Boolean(video.voiceover_path);
      const visualsValid = beatsVisualSignature(savedBeatsRetry) === beatsVisualSignature(cleanBeats);
      const resumeStep =
        speechValid && visualsValid && video.last_completed_step && video.last_completed_step !== 'draft'
          ? video.last_completed_step
          : speechValid
            ? 'voicing'
            : 'queued';

      const existingRpRetry = (video.render_progress as RenderProgress | undefined) ?? {};
      const patch: Record<string, unknown> = {
        title: title.trim() || 'Nieuwe uitlegvideo',
        script: script.trim() || joinSpokenScript(cleanBeats),
        format,
        target_seconds: clampedTarget,
        tempo,
        voice,
        music_path: musicPath,
        beats: cleanBeats,
        render_progress: {
          ...existingRpRetry,
          ...(!speechValid || !visualsValid ? { chunks: undefined } : {}),
          default_character_a: 'boy',
          default_character_b: partnerGender,
        },
        status: resumeStep,
        last_completed_step: resumeStep,
        error_message: null,
      };
      if (!speechValid) {
        patch.beat_durations = [];
        patch.voiceover_path = null;
        patch.voiceover_duration = null;
        patch.whisper_words = [];
        patch.render_progress = {};
        patch.rendered_video_path = null;
        patch.final_video_path = null;
        patch.file_size_bytes = null;
      } else if (!visualsValid) {
        patch.rendered_video_path = null;
        patch.final_video_path = null;
        patch.file_size_bytes = null;
      }

      const { error: upErr } = await supabase
        .from('explainer_videos')
        .update(patch)
        .eq('id', video.id);
      if (upErr) throw upErr;
      setMessage(`Status teruggezet naar '${resumeStep}'. De volgende run hervat vanaf deze stap.`);
      await onSaved(video.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Herstarten mislukt.');
    }
    setBusy(false);
  }

  async function handleCancelQueue() {
    if (!video || !supabase || localOnly) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const { error: upErr } = await supabase
        .from('explainer_videos')
        .update({
          status: 'draft',
          last_completed_step: 'draft',
          error_message: null,
        })
        .eq('id', video.id);
      if (upErr) throw upErr;
      setMessage('Video uit de wachtrij gehaald en gepauzeerd als concept.');
      await onSaved(video.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uit wachtrij halen mislukt.');
    }
    setBusy(false);
  }

  async function handleMusicUpload(file: File | undefined) {
    if (!file) return;
    if (!supabase || localOnly) {
      setError('Eigen muziek uploaden gebruikt Supabase Storage. Automatische sfeermuziek werkt wel direct.');
      return;
    }
    setUploadingMusic(true);
    setError(null);
    setMessage(null);
    try {
      const id = video?.id ?? (await saveVideoRow('draft'));
      const prevPath = isUploadedMusicPath(musicPath) ? musicPath : null;
      const ext = (file.name.split('.').pop() || 'mp3').toLowerCase();
      const nextPath = await uploadPrivateVideoAsset(supabase, userId, id, `music.${ext}`, file);
      if (prevPath && prevPath !== nextPath) {
        await deletePrivateVideoFiles(supabase, [prevPath]).catch(() => {});
      }
      const { error: upErr } = await supabase
        .from('explainer_videos')
        .update({ music_path: nextPath })
        .eq('id', id);
      if (upErr) throw new Error(upErr.message);
      setMusicPath(nextPath);
      setMessage('Muziekbestand opgeslagen in privé-opslag.');
      await onSaved(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Muziek uploaden mislukt.');
    }
    setUploadingMusic(false);
  }

  async function handleRemoveMusic() {
    if (!isUploadedMusicPath(musicPath)) return;
    setBusy(true);
    setError(null);
    try {
      if (supabase && !localOnly) {
        await deletePrivateVideoFiles(supabase, [musicPath]);
      }
      setMusicPath('auto:auto');
      if (video && supabase && !localOnly) {
        await supabase.from('explainer_videos').update({ music_path: 'auto:auto' }).eq('id', video.id);
        await onSaved(video.id);
      }
      setMessage('Eigen muziekbestand verwijderd; teruggezet naar automatische sfeermuziek.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Muziek verwijderen mislukt.');
    }
    setBusy(false);
  }

  async function handleMarkPosted() {
    if (!video || !supabase || localOnly) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const chunkPaths = (video.render_progress?.chunks || []).map((c) => c.path);
      await deletePrivateVideoFiles(supabase, [
        video.final_video_path,
        video.rendered_video_path,
        video.voiceover_path,
        isUploadedMusicPath(video.music_path) ? video.music_path : null,
        ...chunkPaths,
      ]);

      const { error: upErr } = await supabase
        .from('explainer_videos')
        .update({
          status: 'posted',
          last_completed_step: 'ready',
          final_video_path: null,
          rendered_video_path: null,
          voiceover_path: null,
          music_path: 'auto:auto',
          file_size_bytes: null,
          render_progress: {},
          posted_at: new Date().toISOString(),
        })
        .eq('id', video.id);
      if (upErr) throw upErr;
      setMusicPath('auto:auto');
      setMessage('Gemarkeerd als gepost. MP4, WAV en muziek zijn gewist; titel en beats blijven bewaard.');
      await onSaved(video.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opschonen mislukt.');
    }
    setBusy(false);
  }

  async function handleDeleteVideo() {
    if (!video) return;
    setBusy(true);
    setError(null);
    try {
      if (localOnly || !supabase) {
        deleteLocalVideo(userId, video.id);
        await onDeleted();
        setBusy(false);
        return;
      }
      const chunkPaths = (video.render_progress?.chunks || []).map((c) => c.path);
      await deletePrivateVideoFiles(supabase, [
        video.final_video_path,
        video.rendered_video_path,
        video.voiceover_path,
        isUploadedMusicPath(video.music_path) ? video.music_path : null,
        ...chunkPaths,
      ]);
      const { error: delErr } = await supabase.from('explainer_videos').delete().eq('id', video.id);
      if (delErr) throw delErr;
      await onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verwijderen mislukt.');
    }
    setBusy(false);
  }

  const statusMeta = video ? videoStatusLabel(video.status) : null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_290px] lg:grid-cols-[minmax(0,1fr)_360px] gap-5 lg:gap-6 items-start">
      {/* LINKERKOLOM: INSTELLINGEN + BEATS */}
      <div className="order-2 md:order-none md:col-start-1 md:row-start-1 space-y-6 min-w-0">
        {message && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
            {message}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {video && isWorkerActive && (
          <div className="rounded-2xl border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-semibold text-sky-950 dark:text-sky-200 flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>{statusMeta?.text || 'In wachtrij'}</span>
              </p>
              <p className="text-xs text-sky-900/80 dark:text-sky-200/80">
                Laat Google Colab open staan — de worker controleert Supabase automatisch.
                {video.render_progress?.total_chunks
                  ? ` Voortgang: ${video.render_progress.completed_chunks ?? 0}/${video.render_progress.total_chunks} blokken gerenderd.`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleCancelQueue}
              className="min-h-[40px] rounded-xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-900 dark:text-sky-200 text-xs font-semibold px-3.5 py-2 shrink-0 disabled:opacity-50"
            >
              Uit wachtrij halen
            </button>
          </div>
        )}

        {video?.status === 'failed' && (
          <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-semibold text-red-900 dark:text-red-200">Worker-fout bij stap: {video.last_completed_step}</p>
              <p className="text-xs text-red-700 dark:text-red-300 break-words">{video.error_message || 'Onbekende fout.'}</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleRetry}
              className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold px-4 py-2 inline-flex items-center gap-2 shrink-0"
            >
              <RefreshCw className="h-4 w-4" />
              Opnieuw vanaf {video.last_completed_step}
            </button>
          </div>
        )}

        {!video && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Hoe wil je deze nieuwe video maken?
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kies <strong>Eigen idee</strong> om zelf te schrijven, of <strong>Meest virale video</strong> voor een compleet onderzocht pakket (titel, 5 hooks, script, poses, muziek &amp; bron).
                </p>
              </div>
              {creationMode === 'viral' && (
                <button
                  type="button"
                  onClick={() => {
                    const nextSeed = viralVariantIdx + 1;
                    setViralVariantIdx(nextSeed);
                    handleSelectCreationMode('viral', nextSeed);
                  }}
                  className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Nieuw onderzoek / andere hook
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => handleSelectCreationMode('eigen')}
                aria-pressed={creationMode === 'eigen'}
                className={`rounded-xl border p-3.5 text-left transition-colors space-y-1 ${
                  creationMode === 'eigen'
                    ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <PenLine className="h-4 w-4 shrink-0" />
                  <span>Eigen idee</span>
                </div>
                <p className={`text-xs ${creationMode === 'eigen' ? 'text-white/80 dark:text-[#07080c]/80' : 'text-slate-500 dark:text-slate-400'}`}>
                  Schrijf of plak je eigen script zoals je gewend bent (9:16 of 16:9).
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectCreationMode('hpc')}
                aria-pressed={creationMode === 'hpc'}
                className={`rounded-xl border p-3.5 text-left transition-colors space-y-1 ${
                  creationMode === 'hpc'
                    ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Clapperboard className="h-4 w-4 shrink-0" />
                  <span>HPC Regisseur</span>
                </div>
                <p className={`text-xs ${creationMode === 'hpc' ? 'text-white/80 dark:text-[#07080c]/80' : 'text-slate-500 dark:text-slate-400'}`}>
                  Hook → Progression → Climax storyboard (9:16 &amp; 16:9 tot 8 min) met 4-koloms regietabel.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectCreationMode('viral')}
                aria-pressed={creationMode === 'viral'}
                className={`rounded-xl border p-3.5 text-left transition-colors space-y-1 ${
                  creationMode === 'viral'
                    ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span>Meest virale video</span>
                </div>
                <p className={`text-xs ${creationMode === 'viral' ? 'text-white/80 dark:text-[#07080c]/80' : 'text-slate-500 dark:text-slate-400'}`}>
                  Door analyse onderzocht: titel, 5 hooks, 55–70 woorden, 20–26s, muziek, poses &amp; psychologie-bron.
                </p>
              </button>
            </div>
          </section>
        )}

        {(creationMode === 'hpc' || showHpcOnExisting) && (
          <HpcDirectorPanel
            initialTopic={title}
            initialFormat={format}
            initialTempo={tempo}
            activePackage={hpcPackage}
            onApplyPackage={(pkg) => applyHpcPackage(pkg)}
          />
        )}

        {(hookCandidates.length > 0 || researchNotes.length > 0 || exactSentence || researchCitation) && (
          <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-white select-none">
              <span className="inline-flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-slate-500" />
                Hooks, bron &amp; productietabel
              </span>
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                {hookCandidates.length > 0 ? `${hookCandidates.length} hooks` : 'Details bekijken'}
              </span>
            </summary>

            <div className="mt-4 space-y-4">
              {exactSentence && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-2.5 py-1.5 text-xs">
                  <span className="font-semibold text-amber-900 dark:text-amber-200">Bruikbare zin: </span>
                  <span className="text-amber-800 dark:text-amber-100 font-medium">{exactSentence}</span>
                </div>
              )}

              {researchCitation && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs space-y-0.5">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Onderbouwde bron: {researchCitation.authors} ({researchCitation.year})
                  </p>
                  <p className="text-emerald-800 dark:text-emerald-300">
                    <em>{researchCitation.title}</em> — {researchCitation.publication}
                  </p>
                  <p className="text-emerald-800/90 dark:text-emerald-200/90">{researchCitation.principle}</p>
                </div>
              )}

              {researchNotes.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  {researchNotes.map((note, idx) => (
                    <p key={idx} className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-3 py-2 leading-snug">
                      • {note}
                    </p>
                  ))}
                </div>
              )}

              {hookCandidates.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    5 gescoorde hooks:
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {hookCandidates.map((cand, idx) => {
                      const normHook = cand.hook.trim().toLowerCase().replace(/\s+/g, ' ');
                      const safeCandidateBeats = Array.isArray(beats) ? beats : [];
                      const firstBeatNorm = (safeCandidateBeats[0]?.say ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
                      const openingPairNorm = safeCandidateBeats.slice(0, 2).map((b) => b?.say ?? '').join(' ').trim().toLowerCase().replace(/\s+/g, ' ');
                      const active =
                        firstBeatNorm === normHook ||
                        openingPairNorm === normHook ||
                        openingPairNorm.startsWith(normHook);
                      return (
                        <button
                          key={cand.hook}
                          type="button"
                          disabled={isWorkerActive}
                          onClick={() => handlePickHookCandidate(cand)}
                          className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition-colors ${
                            active
                              ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {idx === 0 ? '★ ' : `${idx + 1}. `}{cand.hook}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                              {cand.score}/{cand.maxScore} · {cand.wordCount}w
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {unspokenTable.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Productietabel:
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Time</th>
                          <th className="py-2 px-2.5 font-semibold min-w-[140px]">Voice-over</th>
                          <th className="py-2 px-2.5 font-semibold min-w-[180px]">What the stickman does</th>
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Emotion</th>
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Sound effect</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {unspokenTable.map((r, rIdx) => (
                          <tr key={rIdx} className="bg-white dark:bg-slate-900 align-top">
                            <td className="py-2 px-2.5 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">{r.time}</td>
                            <td className="py-2 px-2.5 text-slate-900 dark:text-white">{r.voiceOver}</td>
                            <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300">{r.stickmanAction}</td>
                            <td className="py-2 px-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">{r.emotion}</td>
                            <td className="py-2 px-2.5 whitespace-nowrap font-mono text-slate-500 dark:text-slate-400">{r.soundEffect}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {unspokenClaims.length > 0 && (
                <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Feitelijke claims:</p>
                  {unspokenClaims.map((fc, fcIdx) => (
                    <p key={fcIdx} className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5">
                      <span className="font-mono font-bold uppercase text-amber-700 dark:text-[#F4E34A] mr-1.5">
                        [{fc.status}]
                      </span>
                      {fc.claim} — <span className="text-slate-500 dark:text-slate-400">{fc.source}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          </details>
        )}

        {/* BASISINSTELLINGEN */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                {video ? video.title || 'Naamloze video' : creationMode === 'viral' ? 'Meest virale Short (ontwerp)' : 'Nieuwe uitlegvideo'}
              </h2>
              {statusMeta && video && (
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5">
                  <span className={`font-medium ${statusMeta.tone}`}>{statusMeta.text}</span>
                  {video.file_size_bytes && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytesNl(video.file_size_bytes)}</span>
                    </>
                  )}
                  {video.posted_at && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Gepost op {formatDateTimeNl(video.posted_at)}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {video && (
                <button
                  type="button"
                  onClick={() => setShowHpcOnExisting((s) => !s)}
                  className="min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Clapperboard className="h-3.5 w-3.5" />
                  {showHpcOnExisting ? 'Sluit HPC Regisseur' : 'HPC Regisseur'}
                </button>
              )}
              {video && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDeleteVideo}
                  className="min-h-[40px] rounded-lg px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Verwijder
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Titel</span>
              <input
                type="text"
                disabled={isWorkerActive}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Bijv. Waarom keuzestress je focus breekt"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Formaat</span>
              <select
                disabled={isWorkerActive}
                value={format}
                onChange={(e) => setFormat(e.target.value === '16:9' ? '16:9' : '9:16')}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm disabled:opacity-60"
              >
                <option value="9:16">9:16 · Verticaal (1080×1920)</option>
                <option value="16:9">16:9 · Horizontaal (1920×1080)</option>
              </select>
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {autoLength ? 'Videolengte (automatisch)' : 'Max. lengte (15–720 s)'}
                </span>
                {!isWorkerActive && (
                  <button
                    type="button"
                    onClick={() => setAutoLength((a) => !a)}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:underline"
                  >
                    {autoLength ? 'Handmatig limiet' : 'Automatisch'}
                  </button>
                )}
              </div>
              {autoLength ? (
                <div className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 text-sm font-mono tabular-nums flex items-center justify-between">
                  <span>{clampedTarget} s</span>
                  <span className="text-xs font-sans text-slate-500 dark:text-slate-400">bepaald o.b.v. script</span>
                </div>
              ) : (
                <input
                  type="number"
                  min={15}
                  max={720}
                  disabled={isWorkerActive}
                  value={Number.isFinite(targetSeconds) ? targetSeconds : 60}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setTargetSeconds(Number.isFinite(next) && next > 0 ? next : 60);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-mono tabular-nums disabled:opacity-60"
                />
              )}
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Tempo</span>
              <select
                disabled={isWorkerActive}
                value={tempo}
                onChange={(e) => setTempo(e.target.value as VideoTempo)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm disabled:opacity-60"
              >
                <option value="rustig">Rustig</option>
                <option value="normaal">Normaal</option>
                <option value="snel">Snel</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">2e personage (wit)</span>
              <select
                disabled={isWorkerActive}
                value={partnerGender}
                onChange={(e) => {
                  const nextGen = e.target.value as 'girl' | 'boy';
                  setPartnerGender(nextGen);
                  if (beats.length > 0) {
                    setBeats((prev) =>
                      sanitizeBeats(applyPartnerGenderToBeatsList(prev, nextGen), {
                        defaultPrimaryGender: 'boy',
                        defaultSecondaryGender: nextGen,
                      }),
                    );
                  } else if (script.trim()) {
                    handleSplitSentences(script, nextGen);
                  }
                }}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm disabled:opacity-60"
              >
                <option value="girl">Meisje (wit)</option>
                <option value="boy">Jongen (wit)</option>
              </select>
            </label>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Script (platte tekst; systeem kiest zelf gevarieerde poses, pijlen &amp; duur)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {!isWorkerActive && (
                  <label className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <FileText className="h-3.5 w-3.5" />
                    <span>Upload .txt</span>
                    <input
                      type="file"
                      accept=".txt,.md,text/plain"
                      className="sr-only"
                      onChange={(e) => {
                        handleScriptFileUpload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  disabled={isWorkerActive || !script.trim()}
                  onClick={() => handleSplitSentences()}
                  className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Split className="h-3.5 w-3.5" />
                  Analyseer &amp; verdeel in zinnen
                </button>
              </div>
            </div>
            <textarea
              rows={5}
              disabled={isWorkerActive}
              value={script}
              onChange={(e) => setScript(e.target.value)}
              placeholder="Plak, typ of upload hier je script. Het systeem verdeelt het lokaal in gevarieerde beats en bepaalt zelf de videoduur."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm disabled:opacity-60"
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                <Music className="h-4 w-4 text-slate-400" />
                Achtergrondmuziek (subtiel onder de stem op −27 LUFS)
              </span>
            </div>

            {hasUploadedMusic ? (
              <div className="flex flex-wrap items-center gap-3">
                {musicSignedUrl && <audio controls src={musicSignedUrl} className="h-10 flex-1 min-w-[200px]" />}
                {!isWorkerActive && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRemoveMusic}
                    className="min-h-[40px] px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                  >
                    Eigen muziek verwijderen
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-start">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                    <select
                      disabled={isWorkerActive}
                      value={selectedMusicMood}
                      onChange={(e) => setMusicPath(encodeAutoMusic(e.target.value as MusicMood))}
                      aria-label="Achtergrondmuziek kiezen"
                      className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm disabled:opacity-60"
                    >
                      {MUSIC_MOOD_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={selectedMusicMood === 'none'}
                      onClick={handleToggleMusicPreview}
                      aria-pressed={previewingMusic}
                      className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        previewingMusic
                          ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-900 dark:hover:border-slate-400'
                      }`}
                    >
                      {previewingMusic ? <Square className="h-3.5 w-3.5 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
                      {previewingMusic ? 'Stop preview' : 'Beluister sfeer'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedMusicMood === 'auto'
                      ? script.trim()
                        ? `Herkende sfeer bij dit script: ${moodDisplayLabel(detectedMood)} (warme achtergrondmuziek + subtiele geluidseffecten).`
                        : 'Het systeem kiest automatisch warme, rustige achtergrondmuziek + subtiele geluidseffecten zodra je een script invoert.'
                      : MUSIC_MOOD_OPTIONS.find((o) => o.id === selectedMusicMood)?.hint}
                  </p>
                </div>

                {!localOnly && (
                  <label className="min-h-[44px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3.5 py-2 inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer hover:border-slate-900 dark:hover:border-slate-400 whitespace-nowrap">
                    {uploadingMusic ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    <span>Of eigen MP3/WAV</span>
                    <input
                      type="file"
                      accept="audio/*"
                      className="sr-only"
                      disabled={uploadingMusic || isWorkerActive}
                      onChange={(e) => {
                        handleMusicUpload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </section>

        {/* BEATS LIJST */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Beats ({beats.length})
              </h3>
              <p className="text-xs font-mono tabular-nums mt-0.5 text-slate-600 dark:text-slate-400">
                {autoLength ? (
                  <>
                    Duur: <strong>{timeline.totalSeconds.toFixed(1)}s</strong>{' '}
                    <span className="font-sans text-slate-500">(automatisch bepaald; max 720s)</span>
                  </>
                ) : (
                  <>
                    Duur: <strong>{timeline.totalSeconds.toFixed(1)}s</strong> / {clampedTarget}s{' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span className={remainingSec < 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                      Resttijd: {remainingSec.toFixed(1)}s
                    </span>
                  </>
                )}
              </p>
            </div>

            {!isWorkerActive && (
              <button
                type="button"
                onClick={addEmptyBeat}
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Beat toevoegen
              </button>
            )}
          </div>

          {exceedsLength && (
            <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              {autoLength
                ? 'Het script duurt langer dan 720 seconden (12 minuten).'
                : `De beats duren samen langer dan ${clampedTarget} seconden. Bij in de wachtrij zetten wordt de lengte automatisch verruimd.`}
            </p>
          )}

          {hasEmptyBeatSay && (
            <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              Lege beats worden automatisch overgeslagen wanneer je de video in de wachtrij zet.
            </p>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {beats.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Nog geen beats. Upload een .txt-bestand of klik op <strong>Analyseer &amp; verdeel in zinnen</strong> (of zet direct in de wachtrij).
              </p>
            ) : (
              (Array.isArray(beats) ? beats : []).map((b, idx) => {
                const estSec =
                  beatDurations?.[idx] ??
                  (b?.sectionCard ? 1.45 : estimateBeatSeconds(b?.say ?? '', tempo));
                if (b?.sectionCard) {
                  const card = b.sectionCard;
                  return (
                    <div
                      key={idx}
                      data-testid={`section-card-beat-${idx}`}
                      className="py-4 first:pt-0 last:pb-0 space-y-2.5 bg-amber-50/40 dark:bg-amber-950/15 -mx-2 px-2 rounded-xl"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md bg-[#F4E34A] px-1.5 text-xs font-black text-slate-950">
                            {card.number || '★'}
                          </span>
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Hoofdstuk-tussenscherm · {estSec.toFixed(1)} s
                          </span>
                        </div>
                        {!isWorkerActive && (
                          <button
                            type="button"
                            onClick={() => removeBeat(idx)}
                            aria-label={`Tussenscherm ${idx + 1} verwijderen`}
                            className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                          >
                            Verwijder
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-[100px_1fr] gap-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-slate-500">Nummer</span>
                          <input
                            type="text"
                            disabled={isWorkerActive}
                            value={card.number ?? ''}
                            maxLength={4}
                            onChange={(e) => {
                              const num = e.target.value.trim();
                              const nextCard = num
                                ? { number: num, title: card.title }
                                : { title: card.title };
                              updateBeat(idx, {
                                sectionCard: nextCard,
                                title: num ? `${num}. ${card.title}` : card.title,
                              });
                            }}
                            placeholder="bijv. 2"
                            className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-center disabled:opacity-60"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-slate-500">Naam onder nummer</span>
                          <input
                            type="text"
                            disabled={isWorkerActive}
                            value={card.title}
                            maxLength={90}
                            onChange={(e) => {
                              const nextTitle = e.target.value;
                              const nextCard = card.number
                                ? { number: card.number, title: nextTitle }
                                : { title: nextTitle };
                              updateBeat(idx, {
                                sectionCard: nextCard,
                                title: card.number ? `${card.number}. ${nextTitle}` : nextTitle,
                              });
                            }}
                            placeholder="bijv. Ask the second question"
                            className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                          />
                        </label>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-500">
                          Beat {idx + 1} · {estSec.toFixed(1)} s
                        </span>
                        {b.manualOverride && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                            Handmatig
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {!isWorkerActive && b.manualOverride && (
                          <button
                            type="button"
                            onClick={() => resetBeatToAuto(idx)}
                            className="text-xs font-medium text-amber-700 dark:text-amber-300 hover:underline"
                          >
                            Herstel auto
                          </button>
                        )}
                        {!isWorkerActive && b.figures.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => swapFigures(idx)}
                            aria-label={`Wissel acties van A en B in beat ${idx + 1}`}
                            className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                          >
                            Wissel A ↔ B
                          </button>
                        )}
                        {!isWorkerActive && (
                          <button
                            type="button"
                            onClick={() => toggleSecondFigure(idx)}
                            className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline"
                          >
                            {b.figures.length >= 2 ? 'Alleen poppetje A' : '+ Poppetje B'}
                          </button>
                        )}
                        {!isWorkerActive && (
                          <button
                            type="button"
                            onClick={() => removeBeat(idx)}
                            aria-label={`Beat ${idx + 1} verwijderen`}
                            className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                          >
                            Verwijder
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      disabled={isWorkerActive}
                      value={b?.say ?? ''}
                      onChange={(e) => updateBeat(idx, { say: e.target.value })}
                      placeholder="Uitgesproken zin…"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm disabled:opacity-60"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-500">Titel in beeld (max 5 woorden)</span>
                        <input
                          type="text"
                          disabled={isWorkerActive}
                          value={b.title}
                          onChange={(e) => updateBeat(idx, { title: e.target.value })}
                          onBlur={(e) => updateBeat(idx, { title: normalizeBeatTitle(e.target.value) })}
                          placeholder="BIJV. EERSTE STAP"
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold uppercase disabled:opacity-60"
                        />
                      </label>

                      <div className="space-y-1.5">
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-500">Visueel icoon ({ALLOWED_PROPS.length - 1})</span>
                          <select
                            disabled={isWorkerActive}
                            value={sanitizeProp(b.prop)}
                            onChange={(e) => {
                              const nextProp = sanitizeProp(e.target.value as BeatProp);
                              updateBeat(idx, { prop: nextProp === 'none' ? undefined : nextProp });
                            }}
                            aria-label={`Visueel icoon beat ${idx + 1}`}
                            className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                          >
                            {ALLOWED_PROPS.map((p) => (
                              <option key={p} value={p}>
                                {PROP_LABELS[p]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Snelle iconen beat ${idx + 1}`}>
                          {(
                            [
                              { id: 'like', label: 'Like' },
                              { id: 'subscribe', label: 'Subscribe' },
                              { id: 'heart', label: 'Hart' },
                              { id: 'none', label: 'Geen' },
                            ] as const
                          ).map((quick) => {
                            const active = sanitizeProp(b.prop) === quick.id;
                            return (
                              <button
                                key={quick.id}
                                type="button"
                                disabled={isWorkerActive}
                                aria-pressed={active}
                                onClick={() =>
                                  updateBeat(idx, { prop: quick.id === 'none' ? undefined : quick.id })
                                }
                                className={`min-h-[28px] rounded-lg border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                                  active
                                    ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                                }`}
                              >
                                {quick.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-500">Camera-standpunt</span>
                        <select
                          disabled={isWorkerActive}
                          value={sanitizeCamera(b.camera)}
                          onChange={(e) => {
                            const nextCam = sanitizeCamera(e.target.value as BeatCamera);
                            updateBeat(idx, { camera: nextCam === 'normal' ? undefined : nextCam });
                          }}
                          aria-label={`Camera beat ${idx + 1}`}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          {ALLOWED_CAMERAS.map((cam) => (
                            <option key={cam} value={cam}>
                              {CAMERA_LABELS[cam]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-500">Scène-decor / Situatie</span>
                        <select
                          disabled={isWorkerActive}
                          value={sanitizeScenicAction(b.scenicAction) ?? 'none'}
                          onChange={(e) => {
                            const nextSc = sanitizeScenicAction(e.target.value as ScenicAction);
                            updateBeat(idx, {
                              scenicAction: nextSc,
                              ...(nextSc && (b.camera === 'overhead' || b.camera === 'close_up_eyes')
                                ? { camera: undefined }
                                : {}),
                            });
                          }}
                          aria-label={`Scène-decor beat ${idx + 1}`}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          {ALLOWED_SCENIC_ACTIONS.map((sa) => (
                            <option key={sa} value={sa}>
                              {SCENIC_ACTION_LABELS[sa]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-500">Ruimte / Omgeving</span>
                        <select
                          disabled={isWorkerActive}
                          value={b.roomSetting ?? 'none'}
                          onChange={(e) => {
                            const nextRoom = e.target.value as RoomSetting;
                            updateBeat(idx, { roomSetting: nextRoom === 'none' ? undefined : nextRoom });
                          }}
                          aria-label={`Ruimte beat ${idx + 1}`}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          {ALLOWED_ROOM_SETTINGS.map((rs) => (
                            <option key={rs} value={rs}>
                              {ROOM_SETTING_LABELS[rs]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="space-y-1">
                        <span className="block text-xs font-medium text-slate-500">Illustratie (9:16 scène)</span>
                        <div className="flex items-center gap-1.5">
                          <select
                            disabled={isWorkerActive}
                            value={b.sceneImageUrl ? '__custom__' : (b.sceneImageId ?? 'auto')}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'auto') {
                                updateBeat(idx, { sceneImageId: undefined, sceneImageUrl: undefined });
                              } else if (val !== '__custom__') {
                                updateBeat(idx, { sceneImageId: val, sceneImageUrl: undefined });
                              }
                            }}
                            aria-label={`Illustratie beat ${idx + 1}`}
                            className="flex-1 min-w-0 min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs disabled:opacity-60"
                          >
                            <option value="auto">Automatisch (passend bij zin)</option>
                            {UNSPOKEN_SCENE_LIBRARY.map((sc) => (
                              <option key={sc.id} value={sc.id}>
                                {sc.label}
                              </option>
                            ))}
                            {b.sceneImageUrl && <option value="__custom__">Eigen afbeelding</option>}
                          </select>
                          <label
                            className={`shrink-0 inline-flex items-center justify-center min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer hover:border-amber-400 ${isWorkerActive ? 'opacity-50 pointer-events-none' : ''}`}
                            title="Eigen PNG/JPG uploaden voor deze beat"
                          >
                            Upload
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="sr-only"
                              disabled={isWorkerActive}
                              onChange={(ev) => {
                                const file = ev.target.files?.[0];
                                ev.target.value = '';
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
                                    updateBeat(idx, { sceneImageUrl: reader.result, sceneImageId: undefined });
                                  }
                                };
                                reader.readAsDataURL(file);
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-500">Belichting / Spotlight</span>
                        <select
                          disabled={isWorkerActive}
                          value={sanitizeLighting(b.lighting)}
                          onChange={(e) => {
                            const nextLight = sanitizeLighting(e.target.value as SceneLighting);
                            updateBeat(idx, { lighting: nextLight === 'default' ? undefined : nextLight });
                          }}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          {ALLOWED_LIGHTINGS.map((lt) => (
                            <option key={lt} value={lt}>
                              {LIGHTING_LABELS[lt]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-500">Pijl</span>
                        <select
                          disabled={isWorkerActive}
                          value={arrowValue(b.arrow)}
                          onChange={(e) => updateBeat(idx, { arrow: parseArrowValue(e.target.value) })}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          <option value="none">Geen pijl</option>
                          <option value="a->b">Van A naar B</option>
                          <option value="b->a">Van B naar A</option>
                          <option value="a->a">Focus op A</option>
                          <option value="b->b">Focus op B</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {b.figures.map((fig, figIdx) => {
                        const resolvedEmotion = sanitizeEmotion(fig.emotion) ?? defaultEmotionForPose(fig.pose);
                        const isA = fig.who === 'a';
                        const isC = fig.who === 'c';
                        return (
                          <div
                            key={figIdx}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${isA ? 'bg-amber-400' : isC ? 'bg-sky-400' : 'bg-white border border-slate-400'}`}
                              />
                              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                {isA
                                  ? 'Poppetje A (Geel · I / Ik)'
                                  : isC
                                    ? 'Poppetje C (Blauw · He / She)'
                                    : 'Poppetje B (Wit · You / Jij)'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                disabled={isWorkerActive}
                                value={fig.pose}
                                onChange={(e) =>
                                  updateFigure(idx, figIdx, { pose: e.target.value as PoseName })
                                }
                                aria-label={`Pose poppetje ${fig.who}`}
                                className="flex-1 min-w-[135px] min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs disabled:opacity-60"
                              >
                                {ALLOWED_POSES.map((p) => (
                                  <option key={p} value={p}>
                                    {POSE_LABELS[p]}
                                  </option>
                                ))}
                              </select>
                              <select
                                disabled={isWorkerActive}
                                value={resolvedEmotion}
                                onChange={(e) =>
                                  updateFigure(idx, figIdx, { emotion: e.target.value as BeatEmotion })
                                }
                                aria-label={`Emotie poppetje ${fig.who}`}
                                className="w-32 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs disabled:opacity-60"
                              >
                                {ALLOWED_EMOTIONS.map((em) => (
                                  <option key={em} value={em}>
                                    {EMOTION_LABELS[em]}
                                  </option>
                                ))}
                              </select>
                              <select
                                disabled={isWorkerActive}
                                value={fig.at}
                                onChange={(e) =>
                                  updateFigure(idx, figIdx, { at: e.target.value as FigureAt })
                                }
                                aria-label={`Plek poppetje ${fig.who}`}
                                className="w-24 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs disabled:opacity-60"
                              >
                                <option value="left">Links</option>
                                <option value="center">Midden</option>
                                <option value="right">Rechts</option>
                              </select>
                              <select
                                disabled={isWorkerActive}
                                value={fig.gender ?? 'neutral'}
                                onChange={(e) =>
                                  updateFigure(idx, figIdx, { gender: e.target.value as FigureGender })
                                }
                                aria-label={`Geslacht poppetje ${fig.who}`}
                                className="w-24 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs disabled:opacity-60"
                              >
                                <option value="boy">Jongen</option>
                                <option value="girl">Meisje</option>
                                <option value="neutral">Neutraal</option>
                              </select>
                              <select
                                disabled={isWorkerActive}
                                value={fig.accessory ?? (b.lighting === 'horror' && isA ? 'devil' : 'plain')}
                                onChange={(e) => {
                                  const nextAcc = e.target.value as 'plain' | 'devil' | 'yellow_scarf';
                                  updateFigure(idx, figIdx, { accessory: nextAcc === 'plain' ? 'plain' : nextAcc });
                                }}
                                aria-label={`Stijl poppetje ${fig.who}`}
                                className="w-36 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs disabled:opacity-60"
                              >
                                <option value="plain">Standaard</option>
                                <option value="devil">Duivel (hoorns &amp; staart)</option>
                                <option value="yellow_scarf">Gele sjaal</option>
                              </select>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Tekst- &amp; gedachtewolkjes
                        </span>
                        {!isWorkerActive && (b.speechBubbles?.length ?? 0) < 2 && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => addSpeechBubble(idx, 'a')}
                              className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
                            >
                              + Wolkje A
                            </button>
                            <button
                              type="button"
                              onClick={() => addSpeechBubble(idx, 'b')}
                              className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:underline"
                            >
                              + Wolkje B
                            </button>
                          </div>
                        )}
                      </div>
                      {(b.speechBubbles?.length ?? 0) === 0 ? (
                        <p className="text-[11px] text-slate-400">
                          Geen wolkje in beeld{b.manualOverride ? ' (handmatig leeggehaald)' : ''}.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {(b.speechBubbles ?? []).map((sb, sbIdx) => (
                            <div key={sbIdx} className="flex flex-wrap items-center gap-2">
                              <select
                                disabled={isWorkerActive}
                                value={sb.who}
                                onChange={(e) =>
                                  updateSpeechBubble(idx, sbIdx, { who: e.target.value as FigureWho })
                                }
                                aria-label={`Wie zegt/denkt wolkje ${sbIdx + 1} in beat ${idx + 1}`}
                                className="w-28 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs disabled:opacity-60"
                              >
                                <option value="a">A (Geel)</option>
                                <option value="b">B (Wit)</option>
                              </select>
                              <select
                                disabled={isWorkerActive}
                                value={sb.style ?? 'normal'}
                                onChange={(e) =>
                                  updateSpeechBubble(idx, sbIdx, { style: e.target.value as SpeechBubbleStyle })
                                }
                                aria-label={`Type wolkje ${sbIdx + 1} in beat ${idx + 1}`}
                                className="w-28 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs disabled:opacity-60"
                              >
                                <option value="normal">Spraak</option>
                                <option value="thought">Gedachte</option>
                                <option value="shout">Roep</option>
                                <option value="question">Vraag</option>
                                <option value="check">Vinkje</option>
                              </select>
                              <input
                                type="text"
                                disabled={isWorkerActive}
                                maxLength={40}
                                value={sb.text}
                                onChange={(e) =>
                                  updateSpeechBubble(idx, sbIdx, { text: e.target.value })
                                }
                                placeholder="Korte tekst in wolkje…"
                                aria-label={`Tekst wolkje ${sbIdx + 1} in beat ${idx + 1}`}
                                className="flex-1 min-w-[140px] min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs disabled:opacity-60"
                              />
                              {!isWorkerActive && (
                                <button
                                  type="button"
                                  onClick={() => removeSpeechBubble(idx, sbIdx)}
                                  aria-label={`Verwijder wolkje ${sbIdx + 1} in beat ${idx + 1}`}
                                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline px-1"
                                >
                                  Verwijder
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={busy || isWorkerActive}
              onClick={handleSaveDraft}
              className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-sm font-medium disabled:opacity-40"
            >
              {localOnly ? 'Lokaal opslaan' : 'Concept opslaan'}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleQueue}
              data-testid="queue-render-button"
              className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-5 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {isWorkerActive ? 'Opnieuw in wachtrij zetten' : 'Zet in de wachtrij'}
            </button>

            <span className="text-xs text-slate-500 dark:text-slate-400 block w-full pt-1">
              {exportGate.blocked
                ? `Aandachtspunt (${exportGate.passedCount}/4 OK): ${exportGate.blockerReasons[0]} — je bepaalt zelf wanneer je hem naar de worker stuurt.`
                : 'Zodra een video op In wachtrij staat, pakt de actieve Google Colab-worker hem automatisch op.'}
            </span>
          </div>
        </section>
      </div>

      {/* RECHTERKOLOM: LIVE VOORBEELD + KLARE MP4 */}
      <aside className="contents md:block md:col-start-2 md:row-start-1 md:sticky md:top-20 md:space-y-6">
        <section className="order-first md:order-none rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Live voorbeeld</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Zelfde code en poses als de mp4-renderer van de worker.
            </p>
          </div>

          <VideoPreviewPlayer
            title={title || 'uitlegvideo'}
            format={format}
            beats={previewBeats}
            tempo={tempo}
            beatDurations={beats.length > 0 ? beatDurations : undefined}
            voiceoverUrl={beats.length > 0 && savedSpeechMatches ? voiceoverSignedUrl : null}
            whisperWords={beats.length > 0 && savedSpeechMatches ? (video?.whisper_words ?? []) : []}
            emptyActionLabel={!video ? 'Laad voorbeeld (Meest virale video)' : undefined}
            onEmptyAction={!video ? () => handleSelectCreationMode('viral') : undefined}
          />
          {beats.length === 0 && previewBeats.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Automatisch voorbeeld op basis van je script. Klik op <strong>Analyseer &amp; verdeel in zinnen</strong> om beats handmatig te bewerken.
            </p>
          )}
        </section>

        {/* Adviserende 4-punts kwaliteitscheck (geen blokkade — jij bepaalt zelf) */}
        <section
          data-testid="export-quality-gate"
          className="order-3 md:order-none rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {exportGate.blocked ? (
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
              )}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Kwaliteitscheck ({exportGate.passedCount}/4)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {exportGate.blocked
                    ? 'Aandachtspunten — jij bepaalt zelf wanneer je rendert.'
                    : 'Alle 4 controles geslaagd. Klaar om te renderen.'}
                </p>
              </div>
            </div>
            {exportGate.blocked && !isWorkerActive && exportGate.sampledFrames.length > 0 && (
              <button
                type="button"
                data-testid="repair-quality-gate-button"
                onClick={handleRepairQualityGate}
                className="min-h-[32px] rounded-lg bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] px-2.5 text-[11px] font-semibold shrink-0"
              >
                Herstel automatisch
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {exportGate.checks.map((item) => (
              <div
                key={item.id}
                data-testid={`gate-check-${item.id}`}
                data-passed={item.passed ? 'true' : 'false'}
                className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                  item.passed
                    ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-amber-300 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/35'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-start gap-1.5">
                    {item.passed ? (
                      <Check className="h-3.5 w-3.5 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    )}
                    <span>{item.label}</span>
                  </span>
                  <span
                    className={`font-mono text-[10px] font-bold shrink-0 ${
                      item.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {item.passed ? 'OK' : 'LET OP'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 mt-1 leading-snug">{item.detail}</p>
              </div>
            ))}
          </div>

          {exportGate.sampledFrames.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => setShowSampledFrames((prev) => !prev)}
                className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200"
              >
                <span>Frame-controle per scriptregel ({exportGate.sampledFrames.length} frames)</span>
                <span className="font-mono text-slate-500">{showSampledFrames ? 'Verberg' : 'Toon'}</span>
              </button>
              {showSampledFrames && (
                <div data-testid="sampled-frames-report" className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {exportGate.sampledFrames.map((sf) => (
                    <div
                      key={sf.beatIndex}
                      className={`rounded-lg border px-2 py-1.5 text-[10px] leading-snug ${
                        sf.passed
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
                          : 'border-red-300 dark:border-red-900 bg-red-50/60 dark:bg-red-950/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          F{sf.frame} · {sf.poses}
                        </span>
                        <span className={sf.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          {sf.passed ? 'PASS' : 'FAIL'} · {sf.speaker}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 truncate">{sf.line}</p>
                      {sf.headline && (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">Kop: {sf.headline}</p>
                      )}
                      {!sf.passed && (
                        <p className="text-red-700 dark:text-red-300 font-medium mt-0.5">{sf.issues.join(' ')}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {qualityCheck && format === '9:16' && creationMode !== 'hpc' && (
          <section className="order-3 md:order-none rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {qualityCheck.blocked ? (
                  <ShieldAlert className="h-4 w-4 text-red-500 shrink-0" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
                )}
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Shorts Kwaliteitscheck
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {qualityCheck.blocked
                      ? 'Aandachtspunten — je mag toch in de wachtrij zetten.'
                      : 'Voldoet aan alle 20–26s retentie-regels.'}
                  </p>
                </div>
              </div>
              {qualityCheck.blocked && !isWorkerActive && (
                <button
                  type="button"
                  onClick={handleAutoRegenerateWithinRules}
                  className="min-h-[32px] rounded-lg bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] px-2.5 text-[11px] font-semibold shrink-0"
                >
                  Hergenereren
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {qualityCheck.checks.map((item) => (
                <div
                  key={item.key}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    item.passed
                      ? 'border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : item.blocking
                        ? 'border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                      {item.passed ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}
                      {item.label}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                      {item.actual}
                    </span>
                  </div>
                  {!item.passed && (
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">{item.detail}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {retentionAudit && format === '9:16' && (
          <section className="order-3 md:order-none rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Viral Shorts-check
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hook, tempo, loop-einde en titel vóór publicatie.
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-[#F4E34A]">
                  {retentionAudit.totalScore}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">/100 ({retentionAudit.grade})</span>
              </div>
            </div>

            <div className="space-y-1.5">
              {retentionAudit.checks.map((c) => (
                <div key={c.key} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{c.label}</span>
                    <span className={`font-mono tabular-nums ${c.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {c.score}/{c.maxScore}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{c.tip}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {beats.length > 0 && (
          <section className="order-3 md:order-none rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <ThumbnailSelector beats={beats} format={format} tempo={tempo} />
          </section>
        )}

        <section className="order-3 md:order-none rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <CustomThumbnailCard
            title={title || 'Nieuwe uitlegvideo'}
            script={script}
            format={format}
            defaultGender="boy"
            defaultSecondGender={partnerGender}
            compact
          />
        </section>

        {video?.status === 'ready' && finalSignedUrl && (
          <section className="order-3 md:order-none rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              Definitieve mp4 klaar
            </h3>
            <video
              controls
              playsInline
              src={finalSignedUrl}
              className={`w-full rounded-xl bg-black ${
                format === '9:16' ? 'aspect-[9/16] max-h-[420px] mx-auto' : 'aspect-video'
              }`}
            />
            <div className="flex flex-wrap gap-2">
              <a
                href={finalDownloadUrl || finalSignedUrl}
                download={`${(video.title || 'uitlegvideo').replace(/[^a-z0-9_-]/gi, '_')}.mp4`}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold px-3 py-2 inline-flex items-center justify-center gap-1.5"
              >
                <Download className="h-4 w-4" />
                Download
              </a>
              <button
                type="button"
                disabled={busy}
                onClick={handleMarkPosted}
                className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-2 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Gepost
              </button>
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
