import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Session, SupabaseClient } from '@supabase/supabase-js';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  Film,
  Folder,
  FolderOpen,
  Loader2,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import storyData from '../../channels/Untold_Reign/story.json';
import { createSignedVideoUrl, deletePrivateVideoFiles, formatBytesNl } from '@/lib/storage';
import { isMissingUntoldTableError, UNTOLD_REIGN_SETUP_SQL } from '@/lib/untoldReignSql';
import {
  buildUntoldStoryPayload,
  dequeueVideo,
  enqueueBuiltInStory,
  enqueueExistingVideo,
  getDraftVideos,
  getQueuedVideos,
  moveQueuedVideo,
  normalizeQueueOrders,
  slugifyStoryFilename,
  UntoldStoryTemplate,
  UntoldVideoItem,
  UntoldVideoStatus,
} from '../scene/untoldReignQueue';
import {
  AutopilotStorySpec,
  AutopilotValidationReport,
  validateUntoldAutopilotStory,
} from '../scene/untoldReignAutopilot';
import {
  AvoidIdeaSummary,
  computeLessonSignature,
  computePlotSignature,
  GeneratedUntoldPackage,
  ScoredStoryIdea,
  StoredIdeaStatus,
} from '../scene/untoldReignGenerator';

type TabId = 'videos' | 'concepts' | 'new' | 'autopilot' | 'post' | 'setup' | 'detail';
type FormatFilter = 'all' | '9:16' | '16:9';
type SortMode = 'recent' | 'viral';
type CloudMode = 'checking' | 'cloud' | 'local_missing_table' | 'local_signed_out';

const LOCAL_CONCEPTS_KEY = 'untold_reign_concepts_v1';
const LOCAL_IDEAS_KEY = 'untold_reign_story_ideas_v1';
const STORY_TEMPLATE = storyData as UntoldStoryTemplate;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StoredIdeaRecord {
  id: string;
  batchId: string;
  title: string;
  protagonist: string;
  world: string;
  conflict: string;
  weaponOrTrick: string;
  lesson: string;
  hook: string;
  twist: string;
  plotSummary: string;
  plotSignature: string;
  lessonSignature: string;
  totalScore: number;
  status: StoredIdeaStatus;
  isSelected: boolean;
  isTopThree: boolean;
  explanation: string;
  createdAt: string;
}

function loadLocalIdeas(): StoredIdeaRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_IDEAS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredIdeaRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalIdeas(ideas: StoredIdeaRecord[]) {
  try {
    localStorage.setItem(LOCAL_IDEAS_KEY, JSON.stringify(ideas.slice(0, 400)));
  } catch {
    /* opslag niet beschikbaar */
  }
}

function mapCloudIdeaRow(row: Record<string, unknown>): StoredIdeaRecord {
  const rawStatus = String(row.status ?? 'rejected');
  const status: StoredIdeaStatus =
    rawStatus === 'selected' || rawStatus === 'duplicate_rejected' ? rawStatus : 'rejected';
  return {
    id: String(row.id ?? ''),
    batchId: String(row.batch_id ?? ''),
    title: String(row.title ?? ''),
    protagonist: String(row.protagonist ?? ''),
    world: String(row.world ?? ''),
    conflict: String(row.conflict ?? ''),
    weaponOrTrick: String(row.weapon_or_trick ?? ''),
    lesson: String(row.lesson ?? ''),
    hook: String(row.hook ?? ''),
    twist: String(row.twist ?? ''),
    plotSummary: String(row.plot_summary ?? ''),
    plotSignature: String(row.plot_signature ?? ''),
    lessonSignature: String(row.lesson_signature ?? ''),
    totalScore: Number(row.total_score ?? 0),
    status,
    isSelected: Boolean(row.is_selected),
    isTopThree: Boolean(row.is_top_three),
    explanation: String(row.explanation ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function toStoredIdeaRecord(idea: ScoredStoryIdea, batchId: string, createdAt: string): StoredIdeaRecord {
  return {
    id: idea.id,
    batchId,
    title: idea.title,
    protagonist: idea.protagonist,
    world: idea.world,
    conflict: idea.conflict,
    weaponOrTrick: idea.weapon_or_trick,
    lesson: idea.lesson,
    hook: idea.hook,
    twist: idea.twist,
    plotSummary: idea.plot_summary,
    plotSignature: idea.plot_signature,
    lessonSignature: idea.lesson_signature,
    totalScore: idea.total_score,
    status: idea.status,
    isSelected: idea.is_selected,
    isTopThree: idea.is_top_three,
    explanation: idea.explanation,
    createdAt,
  };
}

function loadLocalItems(): UntoldVideoItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CONCEPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeQueueOrders(parsed as UntoldVideoItem[]);
  } catch {
    return [];
  }
}

function saveLocalItems(items: UntoldVideoItem[]) {
  try {
    localStorage.setItem(LOCAL_CONCEPTS_KEY, JSON.stringify(items));
  } catch {
    /* opslag niet beschikbaar */
  }
}

function mapCloudRow(row: Record<string, unknown>): UntoldVideoItem {
  const rawStatus = String(row.status ?? 'draft');
  const status: UntoldVideoStatus =
    rawStatus === 'queued' ||
    rawStatus === 'rendering' ||
    rawStatus === 'ready' ||
    rawStatus === 'failed'
      ? rawStatus
      : 'draft';
  const storyJson =
    row.story_json && typeof row.story_json === 'object'
      ? (row.story_json as Partial<UntoldStoryTemplate>)
      : null;

  return {
    id: String(row.id ?? ''),
    title: String(row.title ?? 'Naamloze video'),
    script: String(row.script ?? ''),
    format: row.format === '16:9' ? '16:9' : '9:16',
    durationSec: Number(row.duration_sec ?? 60),
    status,
    historicalBasis:
      typeof storyJson?.historical_basis === 'string' ? storyJson.historical_basis : undefined,
    label: typeof storyJson?.label === 'string' ? storyJson.label : undefined,
    sources: Array.isArray(storyJson?.sources) ? storyJson.sources : undefined,
    scenes: Array.isArray(storyJson?.scenes) ? storyJson.scenes : undefined,
    sourceStoryId: typeof row.source_story_id === 'string' ? row.source_story_id : undefined,
    queuedAt: typeof row.queued_at === 'string' ? row.queued_at : undefined,
    queueOrder: row.queue_order != null ? Number(row.queue_order) : undefined,
    finalVideoPath: typeof row.final_video_path === 'string' ? row.final_video_path : null,
    fileSizeBytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : null,
    errorMessage: typeof row.error_message === 'string' ? row.error_message : null,
    isCloudRow: true,
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

interface Props {
  dark: boolean;
  supabase: SupabaseClient | null;
  session: Session | null;
  supabaseUrl: string;
  onToggleDark: () => void;
  onBackToChannels: () => void;
}

export default function UntoldReignView({
  dark,
  supabase,
  session,
  supabaseUrl,
  onToggleDark,
  onBackToChannels,
}: Props) {
  const [activeTab, setActiveTab] = useState<TabId>('videos');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [storedItems, setStoredItems] = useState<UntoldVideoItem[]>(loadLocalItems);
  const [cloudMode, setCloudMode] = useState<CloudMode>(
    supabase && session?.user ? 'checking' : 'local_signed_out',
  );
  const [syncing, setSyncing] = useState(false);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [signedVideoUrl, setSignedVideoUrl] = useState<string | null>(null);
  const [signedDownloadUrl, setSignedDownloadUrl] = useState<string | null>(null);
  const [copiedPromptId, setCopiedPromptId] = useState<number | null>(null);
  const [copiedWorkflowPath, setCopiedWorkflowPath] = useState(false);
  const [copiedColab, setCopiedColab] = useState(false);
  const [showColab, setShowColab] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftScript, setDraftScript] = useState('');
  const [draftFormat, setDraftFormat] = useState<'9:16' | '16:9'>('9:16');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [storedIdeas, setStoredIdeas] = useState<StoredIdeaRecord[]>(loadLocalIdeas);
  const [generatingAutopilot, setGeneratingAutopilot] = useState(false);
  const [generatedPackage, setGeneratedPackage] = useState<GeneratedUntoldPackage | null>(null);
  const [generatedStory, setGeneratedStory] = useState<AutopilotStorySpec | null>(null);
  const [generatedReport, setGeneratedReport] = useState<AutopilotValidationReport | null>(null);
  const [showAllBatchIdeas, setShowAllBatchIdeas] = useState(false);
  const [showSavedIdeasHistory, setShowSavedIdeasHistory] = useState(false);
  const [showAutopilotScenes, setShowAutopilotScenes] = useState(false);

  const builtInVideos: UntoldVideoItem[] = useMemo(() => {
    const totalSec = Math.round(STORY_TEMPLATE.scenes.reduce((acc, sc) => acc + sc.duration, 0));
    return [
      {
        id: 'untold-story-001',
        title: STORY_TEMPLATE.title,
        script: STORY_TEMPLATE.scenes.map((s) => s.narration).join(' '),
        format: '9:16',
        durationSec: totalSec,
        status: 'test',
        historicalBasis: STORY_TEMPLATE.historical_basis,
        label: STORY_TEMPLATE.label,
        sources: STORY_TEMPLATE.sources,
        scenes: STORY_TEMPLATE.scenes,
        updatedAt: '2026-12-29T00:00:00.000Z',
      },
    ];
  }, []);

  const refreshCloudOrLocal = useCallback(async () => {
    if (!supabase || !session?.user) {
      setCloudMode('local_signed_out');
      setStoredItems(loadLocalItems());
      setStoredIdeas(loadLocalIdeas());
      return;
    }
    setSyncing(true);
    try {
      const [videosRes, ideasRes] = await Promise.all([
        supabase
          .from('untold_reign_videos')
          .select('*')
          .order('updated_at', { ascending: false }),
        supabase
          .from('untold_reign_story_ideas')
          .select(
            'id, batch_id, title, protagonist, world, conflict, weapon_or_trick, lesson, hook, twist, plot_summary, plot_signature, lesson_signature, total_score, status, is_selected, is_top_three, explanation, created_at',
          )
          .order('created_at', { ascending: false })
          .limit(300),
      ]);

      if (videosRes.error) {
        if (isMissingUntoldTableError(videosRes.error.message)) {
          setCloudMode('local_missing_table');
        } else {
          setErrorMsg(`Cloud-synchronisatie tijdelijk onbereikbaar: ${videosRes.error.message}`);
        }
        setStoredItems(loadLocalItems());
        setStoredIdeas(loadLocalIdeas());
        return;
      }

      if (ideasRes.error) {
        if (isMissingUntoldTableError(ideasRes.error.message)) {
          setCloudMode('local_missing_table');
          setStoredItems(normalizeQueueOrders(((videosRes.data ?? []) as Record<string, unknown>[]).map(mapCloudRow)));
          setStoredIdeas(loadLocalIdeas());
          return;
        }
        setErrorMsg(`Ideeën-overzicht laden mislukt: ${ideasRes.error.message}`);
      }

      setCloudMode('cloud');
      const mappedVideos = ((videosRes.data ?? []) as Record<string, unknown>[]).map(mapCloudRow);
      setStoredItems(normalizeQueueOrders(mappedVideos));
      if (!ideasRes.error && Array.isArray(ideasRes.data)) {
        setStoredIdeas((ideasRes.data as Record<string, unknown>[]).map(mapCloudIdeaRow));
      }
    } catch (err) {
      setErrorMsg(
        `Cloud-synchronisatie mislukt (${err instanceof Error ? err.message : 'netwerkfout'}).`,
      );
      setStoredItems(loadLocalItems());
      setStoredIdeas(loadLocalIdeas());
    } finally {
      setSyncing(false);
    }
  }, [supabase, session?.user]);

  useEffect(() => {
    refreshCloudOrLocal();
  }, [refreshCloudOrLocal]);

  const hasActiveCloudQueue = useMemo(
    () =>
      cloudMode === 'cloud' &&
      storedItems.some((item) => item.status === 'queued' || item.status === 'rendering'),
    [cloudMode, storedItems],
  );

  useEffect(() => {
    if (!hasActiveCloudQueue) return;
    const id = window.setInterval(() => {
      refreshCloudOrLocal();
    }, 8000);
    return () => window.clearInterval(id);
  }, [hasActiveCloudQueue, refreshCloudOrLocal]);

  const renderingVideos = useMemo(
    () => storedItems.filter((item) => item.status === 'rendering'),
    [storedItems],
  );
  const queuedVideos = useMemo(() => getQueuedVideos(storedItems), [storedItems]);
  const activeQueueItems = useMemo(
    () => [...renderingVideos, ...queuedVideos],
    [renderingVideos, queuedVideos],
  );
  const drafts = useMemo(() => getDraftVideos(storedItems), [storedItems]);
  const finishedOrFailedVideos = useMemo(
    () =>
      storedItems
        .filter((item) => item.status === 'ready' || item.status === 'failed')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [storedItems],
  );

  const queuedBuiltInMap = useMemo(() => {
    const map = new Map<string, UntoldVideoItem>();
    activeQueueItems.forEach((q) => {
      if (q.sourceStoryId) map.set(q.sourceStoryId, q);
    });
    return map;
  }, [activeQueueItems]);

  const allVideos = useMemo(() => [...builtInVideos, ...storedItems], [builtInVideos, storedItems]);

  const visibleLibraryVideos = useMemo(() => {
    const combined = [...finishedOrFailedVideos, ...builtInVideos];
    const filtered = combined.filter((v) =>
      formatFilter === 'all' ? true : v.format === formatFilter,
    );
    return [...filtered].sort((a, b) =>
      sortMode === 'recent' ? b.updatedAt.localeCompare(a.updatedAt) : b.durationSec - a.durationSec,
    );
  }, [builtInVideos, finishedOrFailedVideos, formatFilter, sortMode]);

  const selectedVideo = useMemo(
    () => allVideos.find((v) => v.id === selectedVideoId) ?? builtInVideos[0],
    [allVideos, builtInVideos, selectedVideoId],
  );

  useEffect(() => {
    let active = true;
    setSignedVideoUrl(null);
    setSignedDownloadUrl(null);
    if (
      activeTab !== 'detail' ||
      !supabase ||
      selectedVideo?.status !== 'ready' ||
      !selectedVideo.finalVideoPath
    ) {
      return;
    }
    const dlName = `${slugifyStoryFilename(selectedVideo.title).replace(/\.json$/, '')}.mp4`;
    Promise.all([
      createSignedVideoUrl(supabase, selectedVideo.finalVideoPath, 3600),
      createSignedVideoUrl(supabase, selectedVideo.finalVideoPath, 3600, dlName),
    ]).then(([playUrl, dlUrl]) => {
      if (active) {
        setSignedVideoUrl(playUrl);
        setSignedDownloadUrl(dlUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [activeTab, selectedVideo?.finalVideoPath, selectedVideo?.status, selectedVideo?.title, supabase]);

  function persistLocal(next: UntoldVideoItem[]) {
    setStoredItems(next);
    saveLocalItems(next);
  }

  function openVideo(video: UntoldVideoItem) {
    setSelectedVideoId(video.id);
    setActiveTab('detail');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function nextCloudQueueOrder(): number {
    return (
      queuedVideos.reduce((max, item) => Math.max(max, item.queueOrder ?? 0), 0) + 1
    );
  }

  async function handleCreateVideo(targetStatus: 'draft' | 'queued') {
    setErrorMsg(null);
    setFeedback(null);
    const title = draftTitle.trim();
    const script = draftScript.trim();
    if (!title || !script) {
      setErrorMsg('Vul eerst een titel en scripttekst in.');
      return;
    }
    const nowIso = new Date().toISOString();
    const wordCount = script.split(/\s+/).filter(Boolean).length;
    const estSeconds = Math.min(720, Math.max(15, Math.round(wordCount / 2.3)));

    const draftItem: UntoldVideoItem = {
      id: `untold-${targetStatus === 'queued' ? 'queue' : 'draft'}-${Date.now()}`,
      title,
      script,
      format: draftFormat,
      durationSec: estSeconds,
      status: 'draft',
      updatedAt: nowIso,
    };
    const storyPayload = buildUntoldStoryPayload(draftItem, STORY_TEMPLATE);

    if (cloudMode === 'cloud' && supabase && session?.user) {
      setSyncing(true);
      try {
        const order = targetStatus === 'queued' ? nextCloudQueueOrder() : null;
        const { error } = await supabase.from('untold_reign_videos').insert({
          user_id: session.user.id,
          title,
          script,
          format: draftFormat,
          duration_sec: estSeconds,
          story_json: storyPayload,
          status: targetStatus,
          queue_order: order,
          queued_at: targetStatus === 'queued' ? nowIso : null,
          error_message: null,
        });
        if (error) throw new Error(error.message);
        await refreshCloudOrLocal();
        setDraftTitle('');
        setDraftScript('');
        if (targetStatus === 'queued') {
          setFeedback(
            `‘${title}’ staat in de cloud-wachtrij (#${order}). De Colab-worker pakt deze automatisch op.`,
          );
          setActiveTab('videos');
        } else {
          setFeedback(`‘${title}’ is opgeslagen onder Concepten.`);
          setActiveTab('concepts');
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Opslaan mislukt.');
      } finally {
        setSyncing(false);
      }
      return;
    }

    const next =
      targetStatus === 'queued'
        ? enqueueExistingVideo([draftItem, ...storedItems], draftItem.id, nowIso)
        : [draftItem, ...storedItems];
    persistLocal(next);
    setDraftTitle('');
    setDraftScript('');
    if (targetStatus === 'queued') {
      const pos = getQueuedVideos(next).find((q) => q.id === draftItem.id)?.queueOrder ?? 1;
      setFeedback(`‘${title}’ staat in de lokale wachtrij (#${pos}).`);
      setActiveTab('videos');
    } else {
      setFeedback(`‘${title}’ is lokaal opgeslagen onder Concepten.`);
      setActiveTab('concepts');
    }
  }

  function handleSaveDraft(e: FormEvent) {
    e.preventDefault();
    void handleCreateVideo('draft');
  }

  async function handleQueueConcept(video: UntoldVideoItem) {
    setErrorMsg(null);
    setFeedback(null);
    const nowIso = new Date().toISOString();
    const storyPayload = buildUntoldStoryPayload(video, STORY_TEMPLATE);

    if (cloudMode === 'cloud' && supabase && session?.user && UUID_RE.test(video.id)) {
      setSyncing(true);
      try {
        const order = nextCloudQueueOrder();
        const updatePayload: Record<string, unknown> = {
          status: 'queued',
          queue_order: order,
          queued_at: nowIso,
          error_message: null,
        };
        if (!video.scenes || video.scenes.length === 0) {
          updatePayload.story_json = storyPayload;
        }
        const { error } = await supabase
          .from('untold_reign_videos')
          .update(updatePayload)
          .eq('id', video.id);
        if (error) throw new Error(error.message);
        await refreshCloudOrLocal();
        setFeedback(`‘${video.title}’ staat in de cloud-wachtrij (#${order}).`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'In wachtrij zetten mislukt.');
      } finally {
        setSyncing(false);
      }
      return;
    }

    const next = enqueueExistingVideo(storedItems, video.id, nowIso);
    persistLocal(next);
    const pos = getQueuedVideos(next).find((q) => q.id === video.id)?.queueOrder ?? 1;
    setFeedback(`‘${video.title}’ staat in de wachtrij (#${pos}).`);
  }

  async function handleQueueBuiltIn(video: UntoldVideoItem) {
    setErrorMsg(null);
    setFeedback(null);
    if (queuedBuiltInMap.has(video.id)) {
      const existing = queuedBuiltInMap.get(video.id)!;
      setFeedback(`‘${video.title}’ staat al in de wachtrij (#${existing.queueOrder ?? 1}).`);
      return;
    }

    if (cloudMode === 'cloud' && supabase && session?.user) {
      setSyncing(true);
      try {
        const nowIso = new Date().toISOString();
        const order = nextCloudQueueOrder();
        const { error } = await supabase.from('untold_reign_videos').insert({
          user_id: session.user.id,
          title: video.title,
          script: video.script,
          format: video.format,
          duration_sec: Math.min(720, Math.max(10, video.durationSec)),
          story_json: STORY_TEMPLATE,
          status: 'queued',
          queue_order: order,
          queued_at: nowIso,
          source_story_id: video.id,
          error_message: null,
        });
        if (error) throw new Error(error.message);
        await refreshCloudOrLocal();
        setFeedback(
          `‘${video.title}’ staat in de cloud-wachtrij (#${order}). De Colab-worker pakt deze automatisch op.`,
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'In wachtrij zetten mislukt.');
      } finally {
        setSyncing(false);
      }
      return;
    }

    const res = enqueueBuiltInStory(storedItems, video);
    persistLocal(res.items);
    const pos = getQueuedVideos(res.items).find((q) => q.id === res.queuedId)?.queueOrder ?? 1;
    setFeedback(`‘${video.title}’ staat in de wachtrij (#${pos}).`);
  }

  async function handleRemoveFromQueue(video: UntoldVideoItem) {
    setErrorMsg(null);
    setFeedback(null);

    if (cloudMode === 'cloud' && supabase && session?.user && UUID_RE.test(video.id)) {
      setSyncing(true);
      try {
        if (video.sourceStoryId) {
          const { error } = await supabase
            .from('untold_reign_videos')
            .delete()
            .eq('id', video.id);
          if (error) throw new Error(error.message);
          if (selectedVideoId === video.id) {
            setSelectedVideoId(video.sourceStoryId);
          }
          setFeedback(`‘${video.title}’ is uit de wachtrij gehaald.`);
        } else {
          const { error } = await supabase
            .from('untold_reign_videos')
            .update({ status: 'draft', queue_order: null, queued_at: null })
            .eq('id', video.id);
          if (error) throw new Error(error.message);
          setFeedback(`‘${video.title}’ is uit de wachtrij gehaald en teruggezet naar Concepten.`);
        }
        await refreshCloudOrLocal();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Uit wachtrij halen mislukt.');
      } finally {
        setSyncing(false);
      }
      return;
    }

    const res = dequeueVideo(storedItems, video.id);
    persistLocal(res.items);
    if (res.removedBuiltInCopy) {
      if (selectedVideoId === video.id) {
        setSelectedVideoId(video.sourceStoryId ?? null);
      }
      setFeedback(`‘${video.title}’ is uit de wachtrij gehaald.`);
    } else {
      setFeedback(`‘${video.title}’ is uit de wachtrij gehaald en teruggezet naar Concepten.`);
    }
  }

  async function handleMoveQueueItem(id: string, direction: 'up' | 'down') {
    setErrorMsg(null);
    const next = moveQueuedVideo(storedItems, id, direction);
    if (cloudMode === 'cloud' && supabase && session?.user) {
      const updatedQueued = getQueuedVideos(next);
      setStoredItems(next);
      try {
        await Promise.all(
          updatedQueued
            .filter((item) => UUID_RE.test(item.id))
            .map((item, idx) =>
              supabase
                .from('untold_reign_videos')
                .update({ queue_order: idx + 1 })
                .eq('id', item.id),
            ),
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Volgorde opslaan mislukt.');
        await refreshCloudOrLocal();
      }
      return;
    }
    persistLocal(next);
  }

  async function handleDeleteVideo(video: UntoldVideoItem) {
    setErrorMsg(null);
    setFeedback(null);
    if (cloudMode === 'cloud' && supabase && session?.user && UUID_RE.test(video.id)) {
      setSyncing(true);
      try {
        if (video.finalVideoPath) {
          await deletePrivateVideoFiles(supabase, [video.finalVideoPath]);
        }
        const { error } = await supabase.from('untold_reign_videos').delete().eq('id', video.id);
        if (error) throw new Error(error.message);
        if (selectedVideoId === video.id) {
          setSelectedVideoId(null);
          setActiveTab(video.status === 'draft' ? 'concepts' : 'videos');
        }
        await refreshCloudOrLocal();
        setFeedback(`‘${video.title}’ is verwijderd.`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Verwijderen mislukt.');
      } finally {
        setSyncing(false);
      }
      return;
    }

    const next = normalizeQueueOrders(storedItems.filter((c) => c.id !== video.id));
    persistLocal(next);
    if (selectedVideoId === video.id) {
      setSelectedVideoId(null);
      setActiveTab('concepts');
    }
    setFeedback(`‘${video.title}’ is verwijderd.`);
  }

  async function handleDownloadCloudMp4(video: UntoldVideoItem) {
    if (!supabase || !video.finalVideoPath) return;
    const dlName = `${slugifyStoryFilename(video.title).replace(/\.json$/, '')}.mp4`;
    const url = await createSignedVideoUrl(supabase, video.finalVideoPath, 3600, dlName);
    if (!url) {
      setErrorMsg('Kon downloadlink niet aanmaken. Probeer het opnieuw.');
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = dlName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handleDownloadStoryJson(video: UntoldVideoItem) {
    const payload = buildUntoldStoryPayload(video, STORY_TEMPLATE);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = slugifyStoryFilename(video.title);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback(`‘${slugifyStoryFilename(video.title)}’ gedownload.`);
  }

  function handleDownloadAutopilotJson(story: AutopilotStorySpec) {
    const filename = slugifyStoryFilename(story.title);
    const blob = new Blob([JSON.stringify(story, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback(`‘${filename}’ gedownload (inclusief bread_v2 kwaliteitscontrole).`);
  }

  async function handleGenerateAutopilotVideo() {
    if (generatingAutopilot) return;
    setErrorMsg(null);
    setFeedback(null);
    setGeneratedPackage(null);
    setGeneratedStory(null);
    setGeneratedReport(null);
    setShowAllBatchIdeas(false);
    setShowAutopilotScenes(false);
    setActiveTab('autopilot');
    setGeneratingAutopilot(true);

    try {
      const avoidFromIdeas: AvoidIdeaSummary[] = storedIdeas.map((idea) => ({
        title: idea.title,
        lesson: idea.lesson,
        conflict: idea.conflict,
        weapon_or_trick: idea.weaponOrTrick,
        twist: idea.twist,
        plot_summary: idea.plotSummary,
        plot_signature: idea.plotSignature || computePlotSignature(idea),
        lesson_signature: idea.lessonSignature || computeLessonSignature(idea.lesson),
      }));

      const seenTitles = new Set(avoidFromIdeas.map((i) => i.title.trim().toLowerCase()));
      const avoidFromVideos: AvoidIdeaSummary[] = storedItems
        .filter((v) => v.title && !seenTitles.has(v.title.trim().toLowerCase()))
        .map((v) => ({
          title: v.title,
          lesson: '',
          plot_summary: v.script.slice(0, 260),
          plot_signature: computePlotSignature({ plot_summary: v.script }),
          lesson_signature: '',
        }));

      const response = await fetch('/api/untold/generate-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          avoidIdeas: [...avoidFromIdeas, ...avoidFromVideos],
        }),
      });

      const rawBody = await response.json().catch(() => ({}));
      if (!response.ok) {
        const apiError =
          rawBody && typeof rawBody.error === 'string' && rawBody.error.trim()
            ? rawBody.error
            : `Gemini API gaf foutstatus ${response.status}.`;
        throw new Error(apiError);
      }

      const pkg = rawBody as GeneratedUntoldPackage;
      if (!pkg?.story || !Array.isArray(pkg.allIdeas) || pkg.allIdeas.length === 0) {
        throw new Error('Onvolledig antwoord ontvangen van de server-verhaalgenerator.');
      }

      const nowIso = new Date().toISOString();
      const newIdeaRecords = pkg.allIdeas.map((idea) => toStoredIdeaRecord(idea, pkg.batchId, nowIso));

      if (supabase && session?.user && (cloudMode === 'cloud' || cloudMode === 'checking')) {
        const rows = pkg.allIdeas.map((idea) => ({
          user_id: session.user.id,
          batch_id: pkg.batchId,
          title: idea.title,
          protagonist: idea.protagonist,
          world: idea.world,
          conflict: idea.conflict,
          weapon_or_trick: idea.weapon_or_trick,
          lesson: idea.lesson,
          hook: idea.hook,
          twist: idea.twist,
          plot_summary: idea.plot_summary,
          plot_signature: idea.plot_signature,
          lesson_signature: idea.lesson_signature,
          score_curiosity: idea.scores.curiosity_first_line,
          score_twist: idea.scores.surprising_twist,
          score_clarity: idea.scores.instant_clarity,
          score_lesson: idea.scores.relatable_lesson,
          total_score: idea.total_score,
          rank_in_batch: idea.rank_in_batch,
          is_selected: idea.is_selected,
          is_top_three: idea.is_top_three,
          status: idea.status,
          explanation: idea.explanation,
        }));

        const { error: insertErr } = await supabase
          .from('untold_reign_story_ideas')
          .insert(rows);

        if (insertErr) {
          if (isMissingUntoldTableError(insertErr.message)) {
            setCloudMode('local_missing_table');
            const updatedLocal = [...newIdeaRecords, ...storedIdeas];
            setStoredIdeas(updatedLocal);
            saveLocalIdeas(updatedLocal);
          } else {
            throw new Error(
              `Alle ${pkg.allIdeas.length} ideeën konden niet in Supabase worden opgeslagen: ${insertErr.message}`,
            );
          }
        } else {
          setStoredIdeas((prev) => [...newIdeaRecords, ...prev]);
        }
      } else {
        const updatedLocal = [...newIdeaRecords, ...storedIdeas];
        setStoredIdeas(updatedLocal);
        saveLocalIdeas(updatedLocal);
      }

      const report = validateUntoldAutopilotStory(pkg.story);
      setGeneratedPackage({ ...pkg, validation: report });
      setGeneratedStory(pkg.story);
      setGeneratedReport(report);

      if (!report.allPassed) {
        const failed = report.checks
          .filter((c) => !c.passed)
          .map((c) => `${c.label} (${c.detail})`)
          .join(', ');
        setErrorMsg(`Gegenereerde video afgekeurd door kwaliteitscontrole: ${failed}`);
      } else {
        setFeedback(
          `10 nieuwe ideeën beoordeeld met ${pkg.model}. Alle 10 opgeslagen tegen duplicaten; #1 ‘${pkg.story.title}’ is uitgewerkt (${report.wordCount} woorden · ${report.durationSec.toFixed(1)}s).`,
        );
      }
    } catch (err) {
      // Nooit stil terugvallen op vaste verhalen: altijd expliciete foutmelding tonen
      setGeneratedPackage(null);
      setGeneratedStory(null);
      setGeneratedReport(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Verhaal genereren via Gemini API is mislukt.',
      );
    } finally {
      setGeneratingAutopilot(false);
    }
  }

  async function handleQueueAutopilotStory(story: AutopilotStorySpec) {
    setErrorMsg(null);
    setFeedback(null);
    const report = validateUntoldAutopilotStory(story);
    setGeneratedReport(report);
    if (!report.allPassed) {
      const failed = report.checks
        .filter((c) => !c.passed)
        .map((c) => `${c.label} (${c.detail})`)
        .join(', ');
      setErrorMsg(`Niet in wachtrij gezet — video afgekeurd: ${failed}`);
      return;
    }

    const nowIso = new Date().toISOString();
    const script = story.scenes.map((sc) => sc.narration).join(' ');
    const estSeconds = Math.round(report.durationSec);

    if (cloudMode === 'cloud' && supabase && session?.user) {
      setSyncing(true);
      try {
        const order = nextCloudQueueOrder();
        const { error } = await supabase.from('untold_reign_videos').insert({
          user_id: session.user.id,
          title: story.title,
          script,
          format: '9:16',
          duration_sec: estSeconds,
          story_json: story,
          status: 'queued',
          queue_order: order,
          queued_at: nowIso,
          source_story_id: story.id,
          error_message: null,
        });
        if (error) throw new Error(error.message);
        await refreshCloudOrLocal();
        setFeedback(
          `‘${story.title}’ staat in de cloud-wachtrij (#${order}) — alle 9 regels goedgekeurd.`,
        );
        setActiveTab('videos');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'In wachtrij zetten mislukt.');
      } finally {
        setSyncing(false);
      }
      return;
    }

    const localItem: UntoldVideoItem = {
      id: `untold-auto-${Date.now()}`,
      title: story.title,
      script,
      format: '9:16',
      durationSec: estSeconds,
      status: 'draft',
      historicalBasis: story.historical_basis,
      label: story.label,
      sources: story.sources,
      scenes: story.scenes,
      sourceStoryId: story.id,
      updatedAt: nowIso,
    };
    const next = enqueueExistingVideo([localItem, ...storedItems], localItem.id, nowIso);
    persistLocal(next);
    const pos = getQueuedVideos(next).find((q) => q.id === localItem.id)?.queueOrder ?? 1;
    setFeedback(
      `‘${story.title}’ staat in de lokale wachtrij (#${pos}) — alle 9 regels goedgekeurd.`,
    );
    setActiveTab('videos');
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(UNTOLD_REIGN_SETUP_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setShowSql(true);
    }
  }

  function handleCopyPrompt(id: number, prompt: string) {
    navigator.clipboard?.writeText(prompt).catch(() => {});
    setCopiedPromptId(id);
    window.setTimeout(() => setCopiedPromptId(null), 2000);
  }

  const colabSnippet = useMemo(() => {
    const sbUrl = supabaseUrl || 'PLAK_HIER_JE_SUPABASE_URL';
    return `import os, shutil, subprocess, sys, time

os.environ["DEBIAN_FRONTEND"] = "noninteractive"
os.environ["PYTHONUNBUFFERED"] = "1"
os.environ["SUPABASE_URL"] = "${sbUrl}"
os.environ["SUPABASE_SERVICE_KEY"] = "PLAK_HIER_JE_SERVICE_ROLE_KEY"
os.environ["CF_ACCOUNT_ID"] = "PLAK_HIER_JE_CF_ACCOUNT_ID"
os.environ["CF_API_TOKEN"] = "PLAK_HIER_JE_CF_API_TOKEN"

subprocess.run("pkill -f 'Untold_Reign/worker_colab.py' || true", shell=True)
os.chdir("/content")
subprocess.run("rm -rf /content/studio && git clone --depth 1 https://github.com/fanbaserma-arch/myrepository.git /content/studio", shell=True, check=True)
os.chdir("/content/studio")

if not os.path.exists("channels/Untold_Reign/worker_colab.py"):
    raise RuntimeError(
        "channels/Untold_Reign/worker_colab.py staat nog niet op GitHub. "
        "Push/sync eerst de laatste wijzigingen vanuit AI Studio naar fanbaserma-arch/myrepository en draai Cel 1 opnieuw."
    )

if not (shutil.which("ffmpeg") and os.path.exists("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")):
    subprocess.run("apt-get update -qq && apt-get install -y -qq ffmpeg fonts-dejavu-core", shell=True, check=True)

subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", "worker/requirements.txt", "edge-tts==7.4.3"], check=True)

print("\\n>>> Untold_Reign Colab-worker gestart (pollt uitsluitend tabel untold_reign_videos)!", flush=True)
p = subprocess.Popen([sys.executable, "-u", "channels/Untold_Reign/worker_colab.py", "--loop"], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
try:
    for line in p.stdout:
        print(f"[{time.strftime('%H:%M:%S')}] {line}", end="", flush=True)
    rc = p.wait()
    if rc != 0:
        raise RuntimeError(f"Untold_Reign worker gestopt met foutcode {rc}")
finally:
    if p.poll() is None:
        p.terminate()`;
  }, [supabaseUrl]);

  function handleCopyColabSnippet() {
    navigator.clipboard
      ?.writeText(colabSnippet)
      .then(() => {
        setCopiedColab(true);
        window.setTimeout(() => setCopiedColab(false), 2500);
      })
      .catch(() => setShowColab(true));
  }

  function handleCopyWorkflowPath() {
    navigator.clipboard?.writeText('.github/workflows/untold_reign_test.yml').catch(() => {});
    setCopiedWorkflowPath(true);
    window.setTimeout(() => setCopiedWorkflowPath(false), 2000);
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 md:h-14 flex flex-col md:flex-row md:items-center md:justify-between md:gap-8">
          <div className="h-12 md:h-auto flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onBackToChannels}
                aria-label="Terug naar kanalen"
                title="Terug naar kanalen"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('videos')}
                className="flex items-center gap-2 font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
              >
                <Clapperboard className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
                <span>Untold_Reign</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onBackToChannels}
              className="md:hidden min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Kanalen</span>
            </button>
          </div>

          <nav
            aria-label="Hoofdnavigatie"
            className="flex items-center justify-between md:justify-center gap-1.5 sm:gap-5 md:gap-6 border-t border-slate-100 dark:border-slate-800/80 md:border-t-0 overflow-x-auto"
          >
            {([
              ['videos', 'Video’s'],
              ['concepts', 'Concepten'],
              ['new', 'Nieuwe video'],
              ['autopilot', 'Autopilot'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  activeTab === id
                    ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveTab('post')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors inline-flex items-center gap-1 ${
                activeTab === 'post'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Send className="hidden sm:block h-3.5 w-3.5 shrink-0" />
              <span>Video posten</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors inline-flex items-center gap-1 ${
                activeTab === 'setup'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {activeTab === 'setup' ? (
                <FolderOpen className="hidden sm:block h-4 w-4 shrink-0" />
              ) : (
                <Folder className="hidden sm:block h-4 w-4 shrink-0" />
              )}
              <span>Setup</span>
            </button>
          </nav>

          <button
            type="button"
            onClick={onBackToChannels}
            className="hidden md:inline-flex min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Kanalen</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {activeTab === 'videos' ? (
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Video’s</h1>
          ) : activeTab === 'concepts' ? (
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Concepten</h1>
          ) : (
            <button
              type="button"
              onClick={() =>
                setActiveTab(
                  activeTab === 'detail' && selectedVideo?.status === 'draft' ? 'concepts' : 'videos',
                )
              }
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" />
              {activeTab === 'detail' && selectedVideo?.status === 'draft'
                ? 'Terug naar concepten'
                : 'Terug naar video’s'}
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshCloudOrLocal()}
              disabled={syncing}
              aria-label="Ververs lijst"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Lichte weergave' : 'Donkere weergave'}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {(activeTab === 'videos' || activeTab === 'concepts') && (
              <>
                <button
                  type="button"
                  disabled={generatingAutopilot}
                  onClick={() => void handleGenerateAutopilotVideo()}
                  className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 text-sm font-semibold px-4 py-2 inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {generatingAutopilot ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {generatingAutopilot ? 'Verhaal genereren…' : 'Create video'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('new')}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold px-3.5 py-2 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Nieuwe video
                </button>
              </>
            )}
          </div>
        </div>

        {cloudMode === 'local_missing_table' && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <p className="text-sm font-semibold text-amber-950 dark:text-amber-200 flex items-center gap-2">
                  <Database className="h-4 w-4 shrink-0" />
                  Eenmalige Supabase-tabellen voor Untold_Reign ontbreken nog
                </p>
                <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
                  Plak onderstaande SQL éénmalig in Supabase → SQL Editor → Run om de aparte tabellen{' '}
                  <code className="font-mono">untold_reign_videos</code> en{' '}
                  <code className="font-mono">untold_reign_story_ideas</code> aan te maken. Daarna blijven de wachtrij en alle 10 beoordeelde verhaalideeën per run bewaard in Supabase.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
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
                  onClick={() => void refreshCloudOrLocal()}
                  className="min-h-[40px] rounded-xl border border-amber-300 dark:border-amber-800 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  Opnieuw checken
                </button>
              </div>
            </div>
            {showSql && (
              <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-56 font-mono">
                {UNTOLD_REIGN_SETUP_SQL}
              </pre>
            )}
          </div>
        )}

        {cloudMode === 'local_signed_out' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
            Je werkt lokaal in je browser. Log eerst in via <strong>Unspoken_Standard</strong> (of koppel Supabase) om de automatische cloud-wachtrij met Google Colab te activeren.
          </div>
        )}

        {feedback && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Sluit
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Sluit
            </button>
          </div>
        )}

        {activeTab === 'videos' && (
          <div className="space-y-4">
            {activeQueueItems.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Wachtrij ({activeQueueItems.length})
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {cloudMode === 'cloud'
                      ? 'Gekoppeld aan Google Colab (untold_reign_videos)'
                      : 'Lokale wachtrij'}
                  </span>
                </div>
                {activeQueueItems.map((v) => {
                  const isRendering = v.status === 'rendering';
                  const qIdx = queuedVideos.findIndex((item) => item.id === v.id);
                  return (
                    <div
                      key={v.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openVideo(v)}
                        className="min-w-0 flex-1 text-left flex items-center gap-3"
                      >
                        {isRendering ? (
                          <Loader2 className="h-4 w-4 text-sky-600 dark:text-[#F4E34A] animate-spin shrink-0" />
                        ) : (
                          <span className="text-xs font-mono tabular-nums font-semibold text-slate-500 dark:text-[#F4E34A] shrink-0">
                            #{v.queueOrder ?? qIdx + 1}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate hover:underline">
                            {v.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {isRendering ? 'Bezig met renderen…' : 'In wachtrij'} · {v.format} · {v.durationSec}s
                          </p>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!isRendering && (
                          <>
                            <button
                              type="button"
                              disabled={qIdx <= 0 || syncing}
                              onClick={() => void handleMoveQueueItem(v.id, 'up')}
                              aria-label={`Zet ${v.title} hoger in wachtrij`}
                              title="Omhoog"
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={qIdx === -1 || qIdx >= queuedVideos.length - 1 || syncing}
                              onClick={() => void handleMoveQueueItem(v.id, 'down')}
                              aria-label={`Zet ${v.title} lager in wachtrij`}
                              title="Omlaag"
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadStoryJson(v)}
                          className="min-h-[34px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">story.json</span>
                        </button>
                        {!isRendering && (
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => void handleRemoveFromQueue(v)}
                            className="min-h-[34px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Uit wachtrij</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <span>Sortering</span>
                <select
                  aria-label="Sortering"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-medium text-slate-900 dark:text-white"
                >
                  <option value="recent">Recent</option>
                  <option value="viral">Langste eerst</option>
                </select>
              </label>

              <div
                role="group"
                aria-label="Formaat filter"
                className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1"
              >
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

            {visibleLibraryVideos.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <Film className="h-8 w-8 mx-auto text-slate-400" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Geen video’s voor dit formaat.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 sm:gap-4 px-4 sm:px-5 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60">
                  <span>Titel</span>
                  <span className="text-right">Lengte</span>
                  <span className="text-right">Actie</span>
                </div>
                {visibleLibraryVideos.map((v) => {
                  const isBuiltIn = v.status === 'test';
                  const queuedCopy = isBuiltIn ? queuedBuiltInMap.get(v.id) : undefined;
                  return (
                    <div
                      key={v.id}
                      className="w-full flex flex-wrap sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] items-center justify-between gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openVideo(v)}
                        className="min-w-0 flex-1 text-left space-y-0.5"
                      >
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate hover:underline">
                          {v.title}
                        </p>
                        {v.status === 'ready' && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                            Klaar om te bekijken{v.fileSizeBytes ? ` · ${formatBytesNl(v.fileSizeBytes)}` : ''}
                          </p>
                        )}
                        {v.status === 'failed' && (
                          <p className="text-xs text-red-700 dark:text-red-400 truncate">
                            Mislukt: {v.errorMessage || 'Onbekende fout'}
                          </p>
                        )}
                      </button>

                      <span className="text-sm font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {v.durationSec}s
                      </span>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                        {isBuiltIn &&
                          (queuedCopy ? (
                            <button
                              type="button"
                              disabled={syncing || queuedCopy.status === 'rendering'}
                              onClick={() => void handleRemoveFromQueue(queuedCopy)}
                              className="min-h-[36px] rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 px-3 py-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>
                                {queuedCopy.status === 'rendering'
                                  ? 'Bezig…'
                                  : `In wachtrij (#${queuedCopy.queueOrder ?? 1})`}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={syncing}
                              onClick={() => void handleQueueBuiltIn(v)}
                              className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Zet in wachtrij</span>
                            </button>
                          ))}

                        {v.status === 'ready' && v.finalVideoPath && (
                          <button
                            type="button"
                            onClick={() => void handleDownloadCloudMp4(v)}
                            className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download MP4</span>
                          </button>
                        )}

                        {v.status === 'failed' && (
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => void handleQueueConcept(v)}
                            className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Opnieuw</span>
                          </button>
                        )}

                        {!isBuiltIn && (
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => void handleDeleteVideo(v)}
                            aria-label={`Verwijder video ${v.title}`}
                            className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openVideo(v)}
                          className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <span>Openen</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'concepts' &&
          (drafts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <FileText className="h-8 w-8 mx-auto text-slate-400" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {activeQueueItems.length > 0
                  ? 'Alle opgeslagen concepten staan in de wachtrij op het tabblad Video’s.'
                  : 'Nog geen concepten voor Untold_Reign. Start met een nieuw script om een concept op te slaan.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {activeQueueItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('videos')}
                    className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Bekijk wachtrij ({activeQueueItems.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('new')}
                  className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-sm font-semibold px-4 py-2 inline-flex items-center gap-2"
                >
                  <Plus className="h-4 w-4" />
                  Nieuw concept
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {drafts.map((v) => (
                <div
                  key={v.id}
                  onClick={() => openVideo(v)}
                  className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex flex-wrap items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {v.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {v.format} · {v.durationSec}s
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleQueueConcept(v)}
                      className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Zet in wachtrij</span>
                    </button>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleDeleteVideo(v)}
                      aria-label={`Verwijder video ${v.title}`}
                      className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Verwijder video</span>
                    </button>
                    <ChevronRight className="h-4 w-4 text-slate-400 ml-1" />
                  </div>
                </div>
              ))}
            </div>
          ))}

        {activeTab === 'new' && (
          <form
            onSubmit={handleSaveDraft}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
                Nieuwe video (Untold_Reign)
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {cloudMode === 'cloud'
                  ? 'Zet direct in de cloud-wachtrij zodat Google Colab de video automatisch rendert en opslaat.'
                  : 'Sla op als concept of zet in de wachtrij (strikt gescheiden van Unspoken_Standard).'}
              </p>
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Titel</span>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Bijv. The King Who Gave Everything Away"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Formaat</span>
              <select
                value={draftFormat}
                onChange={(e) => setDraftFormat(e.target.value as '9:16' | '16:9')}
                className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
              >
                <option value="9:16">9:16 (Shorts)</option>
                <option value="16:9">16:9 (Landscape)</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Script (Engels verhaal)
              </span>
              <textarea
                rows={7}
                value={draftScript}
                onChange={(e) => setDraftScript(e.target.value)}
                placeholder="A king wanted to crush his enemies. So he gave them everything..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleCreateVideo('queued')}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Zet in wachtrij
              </button>
              <button
                type="submit"
                disabled={syncing}
                className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Opslaan als concept
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('videos')}
                className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-sm font-medium"
              >
                Annuleren
              </button>
            </div>
          </form>
        )}

        {activeTab === 'autopilot' && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
                  Automaat · Gemini AI Verhaalgenerator
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Elke klik op <strong>Create video</strong> bedenkt eerst 10 uiteenlopende fictieve ideeën via de Gemini API (variërend in hoofdpersoon, wereld, conflict, wapen/truc en les), beoordeelt ze van 1–10 en werkt alleen de #1 uit tot een strak 50–60s script (140–160 woorden). Alle 10 ideeën worden opgeslagen tegen dubbele plots en lessen.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={generatingAutopilot}
                    onClick={() => void handleGenerateAutopilotVideo()}
                    className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-5 py-2 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
                  >
                    {generatingAutopilot ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    {generatingAutopilot
                      ? '10 ideeën bedenken & beste script schrijven…'
                      : generatedStory
                        ? 'Nieuw verhaal genereren'
                        : 'Create video'}
                  </button>

                  {storedIdeas.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSavedIdeasHistory((prev) => !prev)}
                      className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-2"
                    >
                      <Database className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {storedIdeas.length} beoordeelde ideeën opgeslagen ({cloudMode === 'cloud' ? 'Supabase' : 'lokaal'})
                      </span>
                      {showSavedIdeasHistory ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {showSavedIdeasHistory && storedIdeas.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {storedIdeas.slice(0, 40).map((idea) => (
                    <div key={idea.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {idea.title}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400 truncate">
                          {idea.protagonist} · Les: {idea.lesson}
                        </p>
                      </div>
                      <span
                        className={`rounded-lg px-2 py-0.5 font-mono font-semibold shrink-0 ${
                          idea.status === 'selected'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : idea.status === 'duplicate_rejected'
                              ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {idea.status === 'selected'
                          ? `Gekozen · ${idea.totalScore}/10`
                          : idea.status === 'duplicate_rejected'
                            ? 'Duplicaat geweigerd'
                            : `Afgewezen · ${idea.totalScore}/10`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {generatingAutopilot && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
                <Loader2 className="h-7 w-7 mx-auto animate-spin text-slate-900 dark:text-[#F4E34A]" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    10 originele verhalen bedenken, scoren en dubbele lessen filteren…
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Daarna schrijft Gemini AI alleen het #1 beste idee uit tot een 140–160 woorden script.
                  </p>
                </div>
              </div>
            )}

            {generatedPackage && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Top 3 beste ideeën van deze lichting (10 beoordeeld)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Alleen #1 wordt uitgewerkt tot script. Alle {generatedPackage.allIdeas.length} ideeën zijn opgeslagen zodat dubbele plots of lessen worden geweigerd.
                    </p>
                  </div>
                  {generatedPackage.rejectedDuplicatesCount > 0 && (
                    <span className="rounded-lg bg-amber-100 dark:bg-amber-950/60 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-300">
                      {generatedPackage.rejectedDuplicatesCount} dubbele plot/les geweigerd
                    </span>
                  )}
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {generatedPackage.top3.map((idea, idx) => (
                    <div
                      key={idea.id}
                      className={`p-5 space-y-3 ${
                        idx === 0 ? 'bg-amber-50/40 dark:bg-[#F4E34A]/[0.05]' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-lg px-2 py-0.5 text-xs font-mono font-bold ${
                                idx === 0
                                  ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              #{idx + 1} {idx === 0 ? '· Gekozen & uitgewerkt' : '· Opgeslagen (niet gekozen)'}
                            </span>
                            <span className="text-xs font-mono font-semibold text-slate-600 dark:text-slate-300">
                              Gemiddeld {idea.total_score.toFixed(1)}/10
                            </span>
                          </div>
                          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                            {idea.title}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {idea.protagonist} · {idea.world} · Truc: {idea.weapon_or_trick}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Nieuwsgierigheid zin 1</p>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">
                            {idea.scores.curiosity_first_line.toFixed(1)}/10
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Verrassende wending</p>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">
                            {idea.scores.surprising_twist.toFixed(1)}/10
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Direct te snappen</p>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">
                            {idea.scores.instant_clarity.toFixed(1)}/10
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Herkenbare les</p>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">
                            {idea.scores.relatable_lesson.toFixed(1)}/10
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs">
                        <p className="text-slate-700 dark:text-slate-200">
                          <strong>Hook:</strong> “{idea.hook}” · <strong>Les:</strong> “{idea.lesson}”
                        </p>
                        <p className="text-slate-600 dark:text-slate-400">
                          {idea.explanation}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="px-6 py-3 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAllBatchIdeas((prev) => !prev)}
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:underline"
                  >
                    {showAllBatchIdeas ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    {showAllBatchIdeas
                      ? 'Verberg alle 10 ideeën'
                      : `Bekijk alle ${generatedPackage.allIdeas.length} beoordeelde ideeën`}
                  </button>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Model: {generatedPackage.model}
                  </span>
                </div>

                {showAllBatchIdeas && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                    {generatedPackage.allIdeas.map((idea) => (
                      <div key={idea.id} className="px-6 py-3 flex flex-wrap items-start justify-between gap-3 text-xs">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            #{idea.rank_in_batch} · {idea.title}
                          </p>
                          <p className="text-slate-600 dark:text-slate-400">
                            {idea.protagonist} · {idea.world} · Les: {idea.lesson}
                          </p>
                          {idea.rejection_reason && (
                            <p className="text-red-700 dark:text-red-400 font-medium">
                              Reden: {idea.rejection_reason}
                            </p>
                          )}
                        </div>
                        <span
                          className={`rounded-lg px-2 py-0.5 font-mono font-semibold shrink-0 ${
                            idea.status === 'selected'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : idea.status === 'duplicate_rejected'
                                ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {idea.status === 'selected'
                            ? `Gekozen (${idea.total_score.toFixed(1)})`
                            : idea.status === 'duplicate_rejected'
                              ? 'Duplicaat geweigerd'
                              : `Afgewezen (${idea.total_score.toFixed(1)})`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {generatedStory && generatedReport && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="p-6 border-b border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p
                        className={`text-xs font-semibold flex items-center gap-1.5 ${
                          generatedReport.allPassed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        <ShieldCheck className="h-4 w-4" />
                        {generatedReport.allPassed
                          ? `Goedgekeurd (${generatedReport.passedCount}/${generatedReport.totalCount} regels)`
                          : `Afgekeurd (${generatedReport.passedCount}/${generatedReport.totalCount} regels)`}
                      </p>
                      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                        {generatedStory.title}
                      </h2>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {generatedReport.wordCount} woorden · {generatedReport.durationSec.toFixed(1)}s · {generatedStory.scenes.length} scènes · 1080×1920 (9:16)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!generatedReport.allPassed || syncing}
                        onClick={() => void handleQueueAutopilotStory(generatedStory)}
                        className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Send className="h-4 w-4" />
                        Zet in wachtrij
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadAutopilotJson(generatedStory)}
                        className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download story.json
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Openingshook &amp; beeld 1 ({generatedStory.scenes[0]?.duration.toFixed(1)}s · {generatedStory.scenes[0]?.motion})
                    </p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      “{generatedStory.scenes[0]?.narration}”
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {generatedStory.scenes[0]?.action}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Kwaliteitscontrole vóór wachtrij &amp; vóór export
                    </p>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {generatedReport.checks.map((check) => (
                        <div
                          key={check.id}
                          className={`rounded-xl border px-3 py-2.5 flex items-start gap-2 text-xs ${
                            check.passed
                              ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
                              : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                          }`}
                        >
                          {check.passed ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold leading-snug">{check.label}</p>
                            <p className="opacity-80 font-mono text-[11px]">{check.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="px-6 py-3 bg-slate-50 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAutopilotScenes((prev) => !prev)}
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:underline"
                  >
                    {showAutopilotScenes ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    {showAutopilotScenes
                      ? 'Verberg scènes'
                      : `Bekijk scènes (${generatedStory.scenes.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('setup')}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    Colab-worker instellen
                  </button>
                </div>

                {showAutopilotScenes && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                    {generatedStory.scenes.map((sc) => (
                      <div key={sc.id} className="px-6 py-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Scène {sc.id} · {sc.location}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {sc.duration.toFixed(1)}s · {sc.motion}
                          </span>
                        </div>
                        <p className="text-sm text-slate-800 dark:text-slate-100">
                          “{sc.narration}”
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          {sc.action}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'post' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Video posten</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Automatisch uploaden naar YouTube (met eigen <code>YOUTUBE_REFRESH_TOKEN_UNTOLD_REIGN</code>) staat in deze versie bewust uit. Instagram blijft uit voor Untold_Reign.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gerenderde video’s kun je direct bekijken en downloaden onder <strong>Video’s</strong>.
            </p>
          </div>
        )}

        {activeTab === 'setup' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FolderOpen className="h-5 w-5 text-slate-700 dark:text-[#F4E34A]" />
                Setup
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Koppel Untold_Reign aan Google Colab zodat de wachtrij volledig automatisch rendert.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-slate-500 shrink-0" />
                    Google Colab (automatische wachtrij)
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Kopieer Cel 1, vul jouw Supabase <code className="font-mono text-xs">service_role</code> key, <code className="font-mono text-xs">CF_ACCOUNT_ID</code> en <code className="font-mono text-xs">CF_API_TOKEN</code> in en laat het Colab-tabblad open staan. Elke video die je in de wachtrij zet wordt automatisch opgepakt, gecontroleerd (1080×1920, 50–60s, 72px 2–4 woorden, geen zwarte balken) en teruggezet in de app.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyColabSnippet}
                    className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedColab ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedColab ? 'Cel 1 gekopieerd' : 'Kopieer Cel 1'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowColab((prev) => !prev)}
                    className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium"
                  >
                    {showColab ? 'Verberg code' : 'Bekijk code'}
                  </button>
                </div>
              </div>
              {showColab && (
                <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-64 font-mono">
                  {colabSnippet}
                </pre>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Database className="h-4 w-4 text-slate-500 shrink-0" />
                    Eenmalige Supabase-tabellen (untold_reign_videos + story_ideas)
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Plak deze SQL éénmalig in Supabase → SQL Editor → Run. Dit maakt zowel de wachtrijtabel als <code className="font-mono text-xs">untold_reign_story_ideas</code> aan, strikt gescheiden van <code className="font-mono text-xs">explainer_videos</code> (Unspoken_Standard).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopySql()}
                    className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSql ? 'SQL gekopieerd' : 'Kopieer SQL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSql((prev) => !prev)}
                    className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium"
                  >
                    {showSql ? 'Verberg SQL' : 'Bekijk SQL'}
                  </button>
                </div>
              </div>
              {showSql && (
                <pre className="rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-64 font-mono">
                  {UNTOLD_REIGN_SETUP_SQL}
                </pre>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-slate-500 shrink-0" />
                    GitHub Actions (handmatig alternatief)
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Wil je een losse video zonder Colab testen? Gebruik <code className="font-mono text-xs">workflow_dispatch</code> met een gedownloade <code className="font-mono text-xs">story.json</code> via <code className="font-mono text-xs">story_path</code>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyWorkflowPath}
                  className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  {copiedWorkflowPath ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedWorkflowPath ? 'Pad gekopieerd' : 'Kopieer workflow-pad'}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'detail' && selectedVideo && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {selectedVideo.status === 'rendering'
                      ? 'Bezig met renderen…'
                      : selectedVideo.status === 'queued'
                        ? `In wachtrij (#${selectedVideo.queueOrder ?? 1})`
                        : selectedVideo.status === 'ready'
                          ? 'Klaar'
                          : selectedVideo.status === 'failed'
                            ? 'Mislukt'
                            : selectedVideo.status === 'draft'
                              ? 'Concept'
                              : selectedVideo.label || 'Historisch verhaal'}
                  </span>
                  <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                    {selectedVideo.title}
                  </h1>
                  {selectedVideo.historicalBasis && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {selectedVideo.historicalBasis}
                    </p>
                  )}
                </div>
                <div className="flex flex-col sm:items-end gap-2">
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {selectedVideo.format} · {selectedVideo.durationSec}s
                    {selectedVideo.fileSizeBytes ? ` · ${formatBytesNl(selectedVideo.fileSizeBytes)}` : ''}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadStoryJson(selectedVideo)}
                      className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download story.json</span>
                    </button>
                    {selectedVideo.status === 'ready' && signedDownloadUrl && (
                      <a
                        href={signedDownloadUrl}
                        download={`${slugifyStoryFilename(selectedVideo.title).replace(/\.json$/, '')}.mp4`}
                        className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download MP4</span>
                      </a>
                    )}
                    {selectedVideo.status === 'queued' && (
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void handleRemoveFromQueue(selectedVideo)}
                        className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Uit wachtrij halen</span>
                      </button>
                    )}
                    {(selectedVideo.status === 'draft' || selectedVideo.status === 'failed') && (
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void handleQueueConcept(selectedVideo)}
                        className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>
                          {selectedVideo.status === 'failed'
                            ? 'Opnieuw in wachtrij zetten'
                            : 'Zet in wachtrij'}
                        </span>
                      </button>
                    )}
                    {selectedVideo.status === 'test' &&
                      (queuedBuiltInMap.has(selectedVideo.id) ? (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => {
                            const existing = queuedBuiltInMap.get(selectedVideo.id);
                            if (existing) void handleRemoveFromQueue(existing);
                          }}
                          className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Uit wachtrij halen</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void handleQueueBuiltIn(selectedVideo)}
                          className="min-h-[36px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Zet in wachtrij</span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>

              {selectedVideo.status === 'failed' && selectedVideo.errorMessage && (
                <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{selectedVideo.errorMessage}</span>
                </div>
              )}

              {selectedVideo.status === 'ready' && signedVideoUrl && (
                <div className="space-y-2">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Gerenderde video
                  </h2>
                  <video
                    src={signedVideoUrl}
                    controls
                    playsInline
                    className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-black"
                  />
                </div>
              )}

              {selectedVideo.sources && selectedVideo.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedVideo.sources.map((src, i) => (
                    <a
                      key={src}
                      href={src}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Bron {i + 1}</span>
                      <ExternalLink className="h-3 w-3 text-slate-400" />
                    </a>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Volledig script
                </h2>
                <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  {selectedVideo.script}
                </p>
              </div>
            </div>

            {selectedVideo.scenes && selectedVideo.scenes.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <span>Scènes ({selectedVideo.scenes.length})</span>
                  <span>Beeldprompts &amp; overgangen</span>
                </div>
                {selectedVideo.scenes.map((sc, idx) => {
                  const isCopied = copiedPromptId === sc.id;
                  const prevLoc =
                    idx > 0 ? selectedVideo.scenes![idx - 1].location : sc.location;
                  const trans =
                    idx === 0 ? 'start' : prevLoc !== sc.location ? '0.4s dissolve' : 'hard cut';
                  return (
                    <div key={sc.id} className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          Scène {sc.id} · {sc.location}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {sc.duration.toFixed(1)}s · {sc.motion} · {trans}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-100">
                        “{sc.narration}”
                      </p>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 flex-1">
                          {sc.image_prompt}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleCopyPrompt(sc.id, sc.image_prompt)}
                          className="min-h-[34px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{isCopied ? 'Gekopieerd' : 'Kopieer prompt'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
